import { siteEdit } from './quick-actions.js';
import { FOCUS_ALARM, settleFocus } from '../shared/focus.js';
import { SCHEDULE_ALARM, activeUntil } from '../shared/blocking.js';
import { notifyFocus, syncWakes } from './focus.js';
import { PAUSE_ALARM, reminderDue } from '../shared/schedule.js';
import { fileEnabled, isLocalFile, localFileKey } from '../shared/local-files.js';
import { recordRules } from './history.js';
import { approveRetention, cancelReview, previewRetention, retentionDue, sweep } from './retention.js';
import { HEARTBEAT_ALARM_NAME, LIMIT_ALARM_NAME } from '../shared/constants.js';
import { getState } from '../shared/storage.js';
import { addDays, formatDuration, getDayKey, isDomainExcluded, normalizeUrl } from '../shared/utils.js';
import { applyCommand, commit, fullRead, prepare, readWorkingSet, writes } from './database.js';
import { activate, anomalies, checkpoint, endVisit, prune } from './records.js';
import { BREAK_ALARM, blockAction, enforce, evaluate, forgetAfterNavigation, forgetBlock, logIssue, purgeBlocks, schedule, websiteHit } from './limits.js';
const session = chrome.storage.session;
let ready = false;
let queue = Promise.resolve();
let invalidateClock = false;
let pendingAlarmError = false;

// One queue for events AND all page-originated writes. Rejections never poison later work.
function serialize(work) {
  const next = queue.then(work);
  queue = next.catch(() => {});
  return next;
}

async function ensureHeartbeat() {
  try {
    if ((await chrome.alarms.get(HEARTBEAT_ALARM_NAME))?.periodInMinutes !== 0.5) {
      await chrome.alarms.create(HEARTBEAT_ALARM_NAME, {
        periodInMinutes: 0.5
      });
    }
    pendingAlarmError = false;
  } catch {
    pendingAlarmError = true;
  }
}

async function initialize() {
  if (ready) return;
  await prepare();
  const {
    started,
    fault
  } = await session.get(['started', 'fault']);
  invalidateClock = !started || Boolean(fault);
  await session.set({
    started: true
  });
  await ensureHeartbeat();
  ready = true;
}

async function failure(error) {
  invalidateClock = true;
  ready = false;
  const reason = String(error?.message || '');
  let message = 'Tracking interrupted. Check storage space and browser permissions in Fix Problems.';
  if (/legacy/i.test(reason)) {
    message = 'Upgrade paused. The saved data could not be migrated safely. Keep the original profile and check your backup before retrying.';
  } else if (/newer/i.test(reason)) {
    message = 'Newer data detected. Update SitePulse before continuing.';
  } else if (/quota/i.test(reason)) {
    message = 'Storage is full. Export a backup in Settings and free space before trying again.';
  }
  // This must still work when storage.local is completely full.
  await Promise.allSettled([session.set({
    fault: message
  }), chrome.action.setBadgeText({
    text: '!'
  }), chrome.action.setBadgeBackgroundColor({
    color: '#A52B28'
  })]);
  return {
    ok: false,
    error: message
  };
}

async function context(state, now) {
  const canBlock = state.blocking.rules.some(rule => activeUntil(rule, state.focus.active, now));
  let inactive = 'off';
  if (state.settings.trackingEnabled) {
    try {
      chrome.idle.setDetectionInterval(state.settings.idleThresholdSeconds);
      const idle = await chrome.idle.queryState(state.settings.idleThresholdSeconds);
      inactive = idle === 'active' ? null : idle;
    } catch {
      logIssue(state, 'idle', 'Idle state unavailable. Tracking paused until the next check.');
      inactive = 'unknown';
    }
  }
  if (inactive && !canBlock) return {reason:inactive};
  try {
    const win = await chrome.windows.getLastFocused({
      populate: false
    });
    if (!win || win.incognito) return {
      reason: inactive || 'private'
    };
    const [tab] = await chrome.tabs.query({
      active: true,
      windowId: win.id
    });
    if (!tab?.active || tab.windowId !== win.id || tab.incognito || tab.discarded || tab.pendingUrl && tab.pendingUrl !== tab.url) return {
      reason: inactive || 'unavailable'
    };
    if (!win.focused && !(state.settings.trackAudibleUnfocused && tab.audible && !tab.mutedInfo?.muted)) {
      return {
        reason: inactive || 'unfocused'
      };
    }
    // Explicit blocks work independently of tracking. Never pass an
    // untracked tab into the visit recorder or ordinary usage limits.
    const norm = normalizeUrl(tab.url);
    if (canBlock && norm.isTrackable && win.focused) {
      const hit = await websiteHit(state, norm.domain, now);
      if (hit) return {tab, norm, hit, reason:inactive};
    }
    if (inactive) return {reason:inactive};
    if (tab.url?.startsWith('file:')) {
      const key = state.settings.trackLocalFiles && localFileKey(tab.url);
      if (!fileEnabled(state.settings, key)) return { reason: 'ignored' };
      // Drop the raw tab at the classification boundary.
      return { tab: { id: tab.id, windowId: tab.windowId }, norm: { domain: key } };
    }
    if (!norm.isTrackable || isDomainExcluded(norm.domain, state.settings.excludedDomains)) return {
      reason: 'ignored'
    };
    return {
      tab,
      norm
    };
  } catch {
    logIssue(state, 'tabs', 'Active tab unavailable. Waiting for a focused window.');
    return {
      reason: 'unknown'
    };
  }
}

async function badge(s) {
  try {
    const day = s.days[getDayKey()];
    const mode = s.settings.badgeMode;
    const ms = mode === 'total' ? day?.totalMs : day?.sites?.[s.activeSession?.domain]?.ms;
    const text = mode === 'off' ? '' : !s.settings.trackingEnabled ? 'OFF' : ms >= 1000 ? formatDuration(ms, 'badge') : '';
    await chrome.action.setBadgeText({
      text
    });
    await chrome.action.setBadgeBackgroundColor({
      color: s.settings.trackingEnabled ? '#4F378B' : '#692320'
    });
  } catch {/* Optional toolbar decoration has no effect on accounting. */}
}

// Alarms only wake the worker. The persisted deadline is authoritative even
// after a restart, a delayed alarm, or a manual cancellation on another page.
async function syncPauseAlarm(paused) {
  try {
    const alarm = await chrome.alarms.get(PAUSE_ALARM);
    if (paused && alarm?.scheduledTime !== paused.until) {
      await chrome.alarms.create(PAUSE_ALARM, { when: paused.until });
    } else if (!paused && alarm) await chrome.alarms.clear(PAUSE_ALARM);
  } catch {
    // The regular heartbeat and the next browser event also check the deadline.
  }
}

async function notifyBackup() {
  try {
    if (await chrome.notifications.getPermissionLevel() === 'granted') {
      await chrome.notifications.create('sitepulse-backup', {
        type: 'basic', iconUrl: chrome.runtime.getURL('icons/icon128.png'),
        title: 'SitePulse backup reminder',
        message: 'Open SitePulse to export a private JSON backup of your history and settings.'
      });
    }
  } catch {
    // The dashboard reminder stays available when OS notifications are disabled.
  }
}

async function sync(reason, now, msg = null) {
  const categoryEdit = ['ASSIGN', 'RESET_ASSIGNMENTS', 'DELETE_CATEGORY'].includes(msg?.type);
  let all = fullRead.has(msg?.type);
  let state = all ? await getState() : await readWorkingSet(now);
  if (!all && retentionDue(state, now)) {
    state = await getState();
    all = true;
  }
  const previousRevision = state.blockRevision;
  const previousStats = state.focus.today;
  const hadTimer = Boolean(state.focus.active);
  const finished = settleFocus(state.focus, now);
  const focusChanged = (hadTimer && !state.focus.active) || previousStats !== state.focus.today;
  const previousKeys = all ? Object.keys(state.days) : [];
  const previousHistory = all ? Object.keys(state.limitHistory) : [];
  const partial = categoryEdit || msg?.type === 'RETENTION_APPLY' || !fullRead.has(msg?.type);
  const touched = all && partial ? new Set([getDayKey(now)]) : null;
  const fresh = reason === 'startup' || reason === 'installed' || invalidateClock;
  const expired = state.paused && now >= state.paused.until;
  if (expired) {
    state.paused = null;
    state.settings.trackingEnabled = true;
  }
  if (fresh || expired) {
    state.activeSession = null;
    state.resume = {};
  }
  if (reason === 'heartbeat') state.diagnostics.lastHeartbeatAt = now;
  else state.diagnostics.lastEventAt = now;

  // A scheduled wake can arrive without an idle transition after system sleep.
  // Do not infer activity for a gap when the first observation is locked or unknown.
  let current = await context(state, now);
  const missedIdle = ['idle','locked','unknown'].includes(current.reason) && !reason.startsWith('idle-');
  if (missedIdle || !state.settings.trackingEnabled) state.activeSession = null;
  // Recovery and destructive actions must remain available even with a broken active record.
  const discard = ['CLEAR_HISTORY', 'RESET_ALL', 'REPAIR_DATA', 'RESET_ACTIVE_SESSION'].includes(msg?.type)
    || (msg?.type === 'RESTORE' && msg.mode === 'replace');
  if (discard) state.activeSession = null;
  const clearingFiles = msg?.type === 'CLEAR_FILES';
  if (clearingFiles && isLocalFile(state.activeSession?.domain)) state.activeSession = null;
  const priorUsage = Boolean(state.days[getDayKey(now)]?.totalMs);
  const startedAt = state.activeSession?.lastCheckpointTime;
  const credited = checkpoint(state, now);
  if (credited && getDayKey(startedAt) !== getDayKey(now)) {
    // A single interval can update both sides of local midnight.
    touched?.add(getDayKey(startedAt));
    recordRules(state, startedAt);
  }
  const ruleEdit = ['LIMIT', 'ENABLE_LIMIT', 'DELETE_LIMIT'].includes(msg?.type) ||
    (msg?.type === 'QUICK_SITE' && msg.action === 'limit');
  // Categories change historical day totals, but only checkpoint dates
  // can receive new or updated rule snapshots.
  const touchedHistory = categoryEdit ? new Set(touched) : touched;
  const recategorized = categoryEdit || msg?.type === 'RESTORE';
  if (!discard && !clearingFiles && msg?.type !== 'FORGET_SITE') recordRules(state, now, { priorUsage });
  let result = {};
  if (msg) {
    try {
      if (msg.type === 'QUICK_SITE') msg = await siteEdit(state,msg);
      result = msg.type === 'RETENTION_APPLY'
        ? await approveRetention(state, msg, now)
        : applyCommand(state, msg, now, touched);
      if (['CLEAR_FILES', 'CLEAR_HISTORY', 'RESET_ALL', 'RESTORE', 'FORGET_SITE'].includes(msg.type)) {
        await session.remove('retentionReview');
      }
      if (!discard && !clearingFiles && msg.type !== 'FORGET_SITE') {
        recordRules(state, now, {
          edit: ruleEdit, recategorized,
          priorUsage: Boolean(state.days[getDayKey(now)]?.totalMs)
        });
      }
    } catch (err) {
      return {
        ok: false,
        error: err.message
      };
    }
    current = await context(state, now);
  }
  if (pendingAlarmError) {
    logIssue(state, 'alarms', 'Heartbeat unavailable. Check extension permissions and reload.');
    await ensureHeartbeat();
  }
  prune(state, now);
  if (all && retentionDue(state, now)) sweep(state, now);
  const {
    tab,
    norm
  } = current;
  const today = getDayKey(now);
  const reminder = state.backupReminder;
  const notify = reminderDue(reminder, today) &&
    (!reminder.notifiedOn || addDays(reminder.notifiedOn, 30) <= today);
  // Commit before notifying. A second wake or tab cannot send the same alert.
  if (notify) reminder.notifiedOn = today;
  const policyChanged = previousRevision !== state.blockRevision;
  const commitOptions = {
    all,
    configuration: Boolean(msg || expired || notify || focusChanged),
    policyChanged,
    previousKeys,
    previousHistory,
    touched,
    touchedHistory
  };
  const disabledFile = key => isLocalFile(key) && !fileEnabled(state.settings, key);
  if (disabledFile(state.activeSession?.domain)) state.activeSession = null;
  for (const key of Object.keys(state.resume)) if (disabledFile(key)) delete state.resume[key];
  if (current.hit) {
    endVisit(state);
    if (!state.settings.trackingEnabled) state.resume = {};
    await commit(state, commitOptions);
    // Existing limits keep their own snooze and notification policy.
    const redirected = await enforce(state, tab, norm, now, {violations:[current.hit], warnings:[], next:Infinity});
    if (!redirected) await chrome.storage.local.set({ diagnostics:state.diagnostics });
  } else if (!tab) {
    endVisit(state);
    if (current.reason === 'off') state.resume = {};
    await schedule(state);
    await commit(state, commitOptions);
  } else if (isLocalFile(norm.domain)) {
    // Only websites can create a pause-page return URL or limit notification.
    activate(state, tab, norm.domain, now);
    await schedule(state);
    await commit(state, commitOptions);
  } else {
    activate(state, tab, norm.domain, now);
    const decision = evaluate(state, norm.domain, now);
    const over = decision.violations.length > 0;
    // A failed quota write must never redirect a tab based on a rule that was not saved.
    if (over) await commit(state, commitOptions);
    const blocked = await enforce(state, tab, norm, now, decision);
    if (blocked) endVisit(state);
    if (over) {
      await chrome.storage.local.set({
        activeSession: state.activeSession,
        resume: state.resume,
        diagnostics: state.diagnostics,
        notifiedToday: state.notifiedToday
      });
    } else await commit(state, commitOptions);
  }
  if (fresh || msg || expired || reason === 'flush' || reason === 'heartbeat' || reason === 'resume') {
    await syncPauseAlarm(state.paused);
  }
  const cleared = ['CLEAR_HISTORY', 'RESET_ALL'].includes(msg?.type) ||
    (msg?.type === 'RESTORE' && msg.mode === 'replace');
  if (fresh || msg || focusChanged || ['heartbeat','flush','schedule','focus-end'].includes(reason)) {
    if (!await syncWakes(state, now)) {
      logIssue(state, 'alarms', 'Focus or blocking alarm unavailable. The heartbeat will retry.');
      await chrome.storage.local.set({diagnostics:state.diagnostics}).catch(() => {});
    }
  }
  if (!cleared && finished && state.settings.notificationsEnabled) await notifyFocus(finished, now);
  if (notify) await notifyBackup();
  if (fresh || reason === 'heartbeat' || reason === 'break-end' || all) {
    await purgeBlocks(now, cleared, msg?.type === 'FORGET_SITE' ? msg.domain : null, current.hit && tab?.id);
  }
  if (invalidateClock) await session.remove('fault');
  invalidateClock = false;
  await badge(state);
  return {
    ok: true,
    credited,
    ...result
  };
}

async function diagnostics() {
  const s = await getState();
  const [heartbeat, limitAlarm, perms, bytesInUse, {
    fault
  }] = await Promise.all([chrome.alarms.get(HEARTBEAT_ALARM_NAME), chrome.alarms.get(LIMIT_ALARM_NAME), chrome.permissions.getAll(), chrome.storage.local.getBytesInUse(null), session.get('fault')]);
  const idleState = await chrome.idle.queryState(s.settings.idleThresholdSeconds).catch(() => 'unknown');
  const notifications = await chrome.notifications.getPermissionLevel().catch(() => 'unknown');
  return {
    ok: true,
    fault,
    notifications,
    trackingEnabled: s.settings.trackingEnabled,
    idleState,
    idleThresholdSeconds: s.settings.idleThresholdSeconds,
    heartbeatAlarmActive: Boolean(heartbeat),
    heartbeatNextScheduled: heartbeat?.scheduledTime || 0,
    limitAlarmActive: Boolean(limitAlarm),
    activeSession: s.activeSession,
    permissions: perms.permissions || [],
    bytesInUse,
    quotaBytes: chrome.storage.local.QUOTA_BYTES || 10485760,
    dayCount: Object.keys(s.days).length,
    limitCount: s.limits.length,
    recentSessionCount: s.recentSessions.length,
    anomalyCount: anomalies(s.days),
    diagnostics: s.diagnostics
  };
}

async function handle(m, sender, now) {
  if (sender.id !== chrome.runtime.id || !sender.url?.startsWith(chrome.runtime.getURL('src/'))) {
    return {
      ok: false,
      error: 'Unexpected message source.'
    };
  }
  await initialize();
  if (['GET_BLOCK', 'SNOOZE_LIMIT', 'RETURN_TO_SITE'].includes(m?.type)) {
    const s = await readWorkingSet(now);
    prune(s, now);
    try {
      return await blockAction(s, m, sender, now);
    } catch {
      return {
        ok: false,
        error: 'This page expired or a rule changed. Reopen the website to check again.'
      };
    }
  }
  if (writes.has(m?.type)) {
    if (m.type === 'REPAIR_DATA') await ensureHeartbeat();
    const reply = await sync('edit', now, m);
    if (m.type === 'REPAIR_DATA' && pendingAlarmError) return {
      ok: false,
      error: 'Heartbeat could not be restored.'
    };
    return reply;
  }
  switch (m?.type) {
    case 'RETENTION_PREVIEW':
      try {
        return await previewRetention(await getState(), m.days, now);
      } catch (error) {
        return { ok: false, error: error.message };
      }
    case 'RETENTION_CANCEL':
      await cancelReview(m.token);
      return { ok: true };
    case 'FLUSH_NOW':
      // A popup or dashboard can open while this worker is still warm but
      // its alarm has disappeared. Repair without resetting the active visit.
      await ensureHeartbeat();
      return sync('flush', now);
    case 'RUN_DIAGNOSTICS':
      return diagnostics();
    case 'TEST_NOTIFICATION':
      try {
        if ((await chrome.notifications.getPermissionLevel()) !== 'granted') throw new Error();
        await chrome.notifications.create('sitepulse-test-' + now, {
          type: 'basic',
          iconUrl: chrome.runtime.getURL('icons/icon128.png'),
          title: 'SitePulse test',
          message: 'Test notification from SitePulse.'
        });
        return {
          ok: true
        };
      } catch {
        return {
          ok: false,
          error: 'Notifications unavailable.'
        };
      }
    default:
      return {
        ok: false,
        error: 'Unsupported action. Reload SitePulse.'
      };
  }
}

// MV3 requires listeners to be registered during initial script evaluation.
function event(reason, affectedTabId) {
  const now = Date.now();
  return serialize(async () => {
    try {
      await initialize();
      if (affectedTabId !== undefined) {
        if (reason === 'tab-update') await forgetAfterNavigation(affectedTabId);
        else await forgetBlock(affectedTabId);
      }
      if (reason === 'startup' || reason === 'installed') await ensureHeartbeat();
      return await sync(reason, now);
    } catch (error) {
      return failure(error);
    }
  });
}
chrome.runtime.onInstalled.addListener(async details => {
  const result = await event('installed');
  if (details?.reason !== 'install' || !result?.ok) return;
  // Only the local welcome page opens, once. Closing it leaves tracking off.
  try {
    await chrome.tabs.create({ url: chrome.runtime.getURL('src/welcome/welcome.html') });
  } catch {
    // Users can also start from the popup or dashboard.
  }
});
chrome.runtime.onStartup.addListener(() => event('startup'));
chrome.tabs.onActivated.addListener(() => event('activation'));
chrome.tabs.onRemoved.addListener(id => event('removed', id));
chrome.tabs.onReplaced.addListener((_added, removed) => event('replaced', removed));
chrome.tabs.onUpdated.addListener((id, change, tab) => {
  const leftBlock = change.url && !change.url.startsWith(chrome.runtime.getURL('src/blocked/blocked.html'));
  if (tab.active && ['url', 'audible', 'mutedInfo', 'discarded', 'status'].some(k => Object.hasOwn(change, k))) {
    return event('tab-update', leftBlock ? id : undefined);
  }
  if (leftBlock) return serialize(() => forgetAfterNavigation(id)).catch(() => {});
});
chrome.windows.onFocusChanged.addListener(() => event('focus'));
chrome.idle.onStateChanged.addListener(state => event('idle-' + state));
chrome.alarms.onAlarm.addListener(({
  name
}) => {
  if (name === BREAK_ALARM) return event('break-end');
  if (name === FOCUS_ALARM) return event('focus-end');
  if (name === SCHEDULE_ALARM) return event('schedule');
  if (name === PAUSE_ALARM) return event('resume');
  if (name === HEARTBEAT_ALARM_NAME) return event('heartbeat');
  if (name === LIMIT_ALARM_NAME) return event('limit');
});
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  const now = Date.now();
  serialize(async () => {
    try {
      return await handle(message, sender, now);
    } catch (error) {
      return failure(error);
    }
  }).then(respond, () => respond({
    ok: false,
    error: 'Background action failed.'
  }));
  return true;
});

// Re-check the alarm even when a worker wakes for a non-tracking event.
void serialize(ensureHeartbeat);

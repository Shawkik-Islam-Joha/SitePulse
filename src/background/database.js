import { checkDashboard, sameDashboard } from '../shared/dashboard.js';
import { startFocus } from '../shared/focus.js';
import { checkBlocking } from '../shared/blocking.js';
import { FILE_KEYS, isLocalFile } from '../shared/local-files.js';
import { pauseDeadline, updateReminder } from '../shared/schedule.js';
import { forgetRuleHistory } from './history.js';
import { cutoffFor } from './retention.js';
import { SCHEMA_VERSION, MAX_RECENT_SESSIONS } from '../shared/constants.js';
import { createDefaultState, dayKey, DAY_PREFIX, historyKey, HISTORY_PREFIX, normalizeState } from '../shared/storage.js';
import { claimSchedule, checkSettings, checkCategory, checkLimit, readBackup, validHost, validActivity, object } from '../shared/validation.js';
import { getDayKey, isDomainExcluded, normalizeDomainInput, recapYear, validDay } from '../shared/utils.js';
import { idsOf, rebuild, reclassify } from './records.js';
const runtime = ['activeSession', 'resume', 'diagnostics', 'recentSessions', 'notifiedToday', 'snoozes'];
const config = ['dashboard', 'focus', 'paused', 'backupReminder', 'dismissedRecapYear', 'retention', 'settings', 'categories', 'limits', 'domainCategories'];
export const writes = new Set(['QUICK_SITE', 'QUICK_RESUME', 'SET_DASHBOARD', 'START_FOCUS', 'STOP_FOCUS', 'SET_BLOCKING', 'PAUSE_TRACKING', 'END_PAUSE', 'BACKUP_REMINDER', 'FILE_TYPE', 'CLEAR_FILES',
  'DISMISS_RECAP', 'RETENTION_APPLY', 'SETTINGS', 'TOGGLE_TRACKING', 'EXCLUSION', 'LIMIT', 'DELETE_LIMIT', 'ENABLE_LIMIT', 'CATEGORY', 'DELETE_CATEGORY', 'ASSIGN', 'RESET_ASSIGNMENTS', 'RESTORE', 'FORGET_SITE', 'CLEAR_HISTORY', 'RESET_ALL', 'RESET_ACTIVE_SESSION', 'REPAIR_DATA']);
export const fullRead = new Set(['CLEAR_FILES', 'RETENTION_APPLY', 'RESTORE', 'FORGET_SITE', 'CLEAR_HISTORY', 'RESET_ALL', 'REPAIR_DATA', 'ASSIGN', 'RESET_ASSIGNMENTS', 'DELETE_CATEGORY']);

// The worker is the sole writer. The policy and its revision are replaced
// together so a failed write never activates uncommitted rules. Never mutate
// the cached policy. The small revision travels with every working set.
let cache;
// Shard by local day so an alarm's read and write volume is independent of archive length.
export async function readWorkingSet(now) {
  const raw = await chrome.storage.local.get([...runtime, ...config, 'schemaVersion', 'blockRevision', dayKey(getDayKey(now)), historyKey(getDayKey(now))]);
  const last = raw.activeSession?.lastCheckpointTime;
  if (Number.isFinite(last) && getDayKey(last) !== getDayKey(now)) {
    Object.assign(raw, await chrome.storage.local.get([dayKey(getDayKey(last)), historyKey(getDayKey(last))]));
  }
  const state = normalizeState(raw);
  if (state.blockRevision) {
    if (cache?.revision !== state.blockRevision || cache.area !== chrome.storage.local) {
      const { blocking } = await chrome.storage.local.get('blocking');
      try {
        const policy = checkBlocking(blocking, idsOf(state));
        cache = { revision:state.blockRevision, area:chrome.storage.local, policy };
      } catch {
        state.blockError = true;
        return state;
      }
    }
    state.blocking = cache.policy;
  }
  return state;
}

export async function commit(state, {
  all = false,
  configuration = false,
  policyChanged = false,
  previousKeys = [],
  previousHistory = [],
  touched = null,
  touchedHistory = touched
} = {}) {
  const patch = {};
  for (const k of runtime) patch[k] = state[k];
  if (policyChanged) {
    patch.blocking = state.blocking;
    patch.blockRevision = state.blockRevision;
  }
  if (configuration || all) for (const k of config) patch[k] = state[k];
  if (all) {
    Object.assign(patch, {
      schemaVersion: SCHEMA_VERSION,
      days: {},
      lastDomainEnd: {},
      domainMeta: {}
    });
    // Null obsolete shards in the SAME set as the replacement. Physical cleanup can be retried.
    for (const key of previousKeys) if (!state.days[key]) patch[dayKey(key)] = null;
    for (const key of previousHistory) if (!state.limitHistory[key]) patch[historyKey(key)] = null;
  }
  // Partial archive operations only write changed dates and tombstones.
  for (const [key, value] of Object.entries(state.days)) {
    if (!touched || touched.has(key)) patch[dayKey(key)] = value;
  }
  for (const [key, value] of Object.entries(state.limitHistory)) {
    if (!touchedHistory || touchedHistory.has(key)) patch[historyKey(key)] = value;
  }
  await chrome.storage.local.set(patch);
  const obsolete = Object.keys(patch).filter(k => (k.startsWith(DAY_PREFIX) || k.startsWith(HISTORY_PREFIX)) && patch[k] === null);
  if (obsolete.length) await chrome.storage.local.remove(obsolete).catch(() => {});
}

export async function prepare() {
  const {
    schemaVersion
  } = await chrome.storage.local.get('schemaVersion');
  if (schemaVersion > SCHEMA_VERSION) throw new Error('Newer SitePulse data detected. Update the extension.');
  if (schemaVersion === SCHEMA_VERSION) return;
  // Never interpret a corrupt version marker as an empty v1 installation.
  if (schemaVersion !== undefined && schemaVersion !== 1 && schemaVersion !== 2) {
    throw new Error('Invalid legacy schema marker.');
  }
  if (schemaVersion === 2) {
    // 1.1 already uses day shards. Never advance the marker over a
    // leftover monolithic archive or preferences we cannot read.
    const { days, settings } = await chrome.storage.local.get(['days', 'settings']);
    if (days !== undefined && (!object(days) || Object.keys(days).length)) {
      throw new Error('Conflicting legacy archive.');
    }
    if (settings !== undefined) checkSettings(settings);
    await chrome.storage.local.set({
      schemaVersion: SCHEMA_VERSION,
      retention: createDefaultState().retention,
      activeSession: null,
      resume: {}
    });
    return;
  }
  const raw = await chrome.storage.local.get(null);
  if (raw.days !== undefined && !object(raw.days)) throw new Error('Invalid legacy archive.');
  if (raw.settings !== undefined && !object(raw.settings)) throw new Error('Invalid legacy settings.');
  // Silently dropping an exclusion could resume tracking a private site.
  if (raw.settings?.excludedDomains !== undefined) {
    const list = raw.settings.excludedDomains;
    if (!Array.isArray(list)) throw new Error('Invalid legacy exclusion list.');
    const normalized = list.map(normalizeDomainInput);
    if (normalized.some(host => !host)) throw new Error('Invalid legacy exclusion.');
    raw.settings.excludedDomains = normalized;
  }
  // A normal v1 upgrade must not silently discard a site with a noncanonical name.
  // Normalize unambiguous legacy names, but leave conflicting records untouched on disk.
  for (const [date, day] of Object.entries(raw.days || {})) {
    if (raw[dayKey(date)] != null) throw new Error('Conflicting legacy day records.');
    if (!validDay(date) || !object(day?.sites)) throw new Error('Invalid legacy history.');
    for (const [oldName, entry] of Object.entries(day.sites)) {
      const host = normalizeDomainInput(oldName);
      if (!host || !object(entry) || !Number.isSafeInteger(entry.ms) || !Number.isSafeInteger(entry.sessions)
          || entry.ms < 0 || entry.sessions < 0) throw new Error('Invalid legacy site record.');
      if (host === oldName) continue;
      if (Object.hasOwn(day.sites, host)) throw new Error('Ambiguous legacy site records.');
      day.sites[host] = entry;
      delete day.sites[oldName];
    }
  }
  if (Array.isArray(raw.recentSessions)) {
    for (const r of raw.recentSessions) if (object(r)) r.domain = normalizeDomainInput(r.domain);
  }
  const state = normalizeState(raw);
  // An update must never replay the previous browser's checkpoint.
  state.activeSession = null;
  state.resume = {};
  const ids = idsOf(state);
  state.domainCategories = Object.fromEntries(Object.entries(state.domainCategories)
    .map(([domain, id]) => [normalizeDomainInput(domain), id])
    .filter(([domain, id]) => domain && ids.has(id)));
  for (const rule of state.limits) {
    if (rule.type === 'site') rule.target = normalizeDomainInput(rule.target);
  }
  state.limits = state.limits.filter(l => l.type === 'category' ? ids.has(l.target) : validHost(l.target));
  rebuild(state);
  await commit(state, {
    all: true
  });
}

function restore(state, msg, now) {
  const source = readBackup(msg.payload);
  if (msg.mode === 'replace') {
    // Dismissal belongs to this browser, independently of imported history.
    const { dismissedRecapYear, backupReminder } = state;
    // A backup can pause tracking, but cannot opt a paused browser back in.
    if (!state.settings.trackingEnabled) source.settings.trackingEnabled = false;
    source.settings.trackLocalFiles = state.settings.trackLocalFiles;
    source.settings.excludedFileTypes = state.settings.excludedFileTypes;
    source.settings.includeFilesInGoal = state.settings.includeFilesInGoal;
    // A replace while paused stays off indefinitely. Never import a restart timer.
    Object.assign(state, createDefaultState(), source, { dismissedRecapYear, backupReminder });
    state.blockRevision = crypto.randomUUID();
    rebuild(state);
    return {
      skipped: 0
    };
  }
  if (msg.mode !== 'merge') throw new Error('Unknown import mode.');
  // Site/day aggregates do not carry event IDs. Preserve the entire local bucket on
  // overlap instead of summing snapshots or silently guessing how visits overlap.
  const categoryIds = idsOf(state);
  for (const c of source.categories) if (!categoryIds.has(c.id)) state.categories.push(c);
  const limitIds = new Set(state.limits.map(l => l.id));
  const schedules = new Map();
  for (const l of state.limits) claimSchedule(schedules, l);
  for (const l of source.limits) {
    if (!limitIds.has(l.id) && claimSchedule(schedules, l)) state.limits.push(l);
  }
  state.domainCategories = {
    ...source.domainCategories,
    ...state.domainCategories
  };
  const cutoff = cutoffFor(state.retention.days, now);
  const localDates = new Set([...Object.keys(state.days), ...Object.keys(state.limitHistory)]);
  const partialDates = new Set();
  const accepted = new Set();
  let skipped = 0;
  for (const [date, day] of Object.entries(source.days)) {
    if (date < cutoff) {
      skipped += Object.keys(day.sites).length;
      continue;
    }
    const local = state.days[date] ??= {
      sites: {}
    };
    for (const [host, value] of Object.entries(day.sites)) {
      if (Object.hasOwn(local.sites, host) || isDomainExcluded(host, state.settings.excludedDomains)) {
        partialDates.add(date);
        skipped++;
        continue;
      }
      local.sites[host] = value;
      accepted.add(date + '/' + host);
    }
  }
  // Keep local records intact on overlap. Never graft a different profile's
  // historical totals onto a partial day or reintroduce an excluded hostname.
  for (const [date, revisions] of Object.entries(source.limitHistory)) {
    if (date < cutoff || localDates.has(date) || partialDates.has(date)) continue;
    if (revisions.some(rev => rev.rules.some(r =>
      r.type === 'site' && isDomainExcluded(r.target, state.settings.excludedDomains)))) continue;
    state.limitHistory[date] = revisions;
  }
  const ids = new Set(state.recentSessions.map(r => r.id));
  state.recentSessions.push(...source.recentSessions.filter(r => accepted.has(r.dayKey + '/' + r.domain) && !ids.has(r.id)));
  state.recentSessions.sort((a, b) => a.endTime - b.endTime);
  state.recentSessions = state.recentSessions.slice(-MAX_RECENT_SESSIONS);
  rebuild(state);
  return {
    skipped
  };
}

function resetRuleState(s, id) {
  delete s.snoozes[id];
  for (const sent of Object.values(s.notifiedToday)) {
    delete sent['warn_' + id];
    delete sent['hit_' + id];
  }
}
const stale = () => {
  throw new Error('This item has changed. Reopen it and try again.');
};
// Compare validated fields in a stable order, not raw storage key order.
// Independent changes to the enabled switch survive a form save.
function checkOriginal(current, expected, validate, preserveToggle = false) {
  if (expected === undefined) return; // Commands from earlier extension pages.
  if (!current || !object(expected)) stale();
  const before = validate(expected);
  const live = validate(current);
  if (preserveToggle) before.enabled = live.enabled;
  if (JSON.stringify(before) !== JSON.stringify(live)) stale();
}

export function applyCommand(s, m, now = Date.now(), changedDays = null) {
  const ids = idsOf(s);
  switch (m.type) {
    case 'SET_DASHBOARD': {
      // The layout and the existing Settings chart preference are one edit.
      // Do not overwrite another dashboard's changes or unrelated settings.
      if (s.settings.defaultChartType !== m.expected?.chart ||
          !sameDashboard(s.dashboard,checkDashboard(m.expected.dashboard))) stale();
      s.dashboard = checkDashboard(m.dashboard);
      s.settings = checkSettings({...s.settings,defaultChartType:m.chart});
      break;
    }
    case 'START_FOCUS':
      startFocus(s.focus, m.minutes, m.block, now);
      break;
    case 'STOP_FOCUS':
      if (!s.focus.active || s.focus.active.id !== m.id) stale();
      s.focus.active = null;
      break;
    case 'SET_BLOCKING':
      if (m.revision !== s.blockRevision) stale();
      s.blocking = checkBlocking(m.blocking, ids);
      s.blockRevision = crypto.randomUUID();
      break;
    case 'PAUSE_TRACKING': {
      if (!s.settings.trackingEnabled) throw new Error('Tracking is already paused.');
      const until = pauseDeadline(m.option, now);
      s.paused = until ? { startedAt: now, until } : null;
      s.settings.trackingEnabled = false;
      s.activeSession = null;
      s.resume = {};
      break;
    }
    case 'QUICK_RESUME':
      if (s.settings.trackingEnabled || s.paused) stale();
      s.settings.trackingEnabled = true;
      break;
    case 'END_PAUSE':
      // An old popup must never resume an indefinite pause from another tab.
      if (!s.paused || s.paused.until !== m.until || typeof m.resume !== 'boolean') stale();
      s.paused = null;
      s.settings.trackingEnabled = m.resume;
      break;
    case 'BACKUP_REMINDER':
      s.backupReminder = updateReminder(s.backupReminder, m.action, getDayKey(now));
      break;
    case 'FILE_TYPE': {
      if (!isLocalFile(m.key) || typeof m.enabled !== 'boolean') throw new Error('Invalid file type choice.');
      // Apply just the selected change so two settings tabs cannot overwrite each other.
      const excluded = new Set(s.settings.excludedFileTypes);
      if (m.enabled) excluded.delete(m.key);
      else excluded.add(m.key);
      s.settings.excludedFileTypes = [...excluded];
      break;
    }
    case 'CLEAR_FILES':
      for (const key of FILE_KEYS) {
        forgetRuleHistory(s, key);
        for (const day of Object.values(s.days)) if (day?.sites) delete day.sites[key];
        delete s.resume[key];
      }
      if (isLocalFile(s.activeSession?.domain)) s.activeSession = null;
      s.recentSessions = s.recentSessions.filter(r => !isLocalFile(r.domain));
      rebuild(s);
      break;
    case 'DISMISS_RECAP':
      if (!Number.isInteger(m.year) || m.year !== recapYear(now)) {
        throw new Error('The recap season has changed. Refresh the dashboard.');
      }
      s.dismissedRecapYear = m.year;
      break;
    case 'TOGGLE_TRACKING':
    case 'SETTINGS':
      {
        const patch = m.type === 'TOGGLE_TRACKING' ? {
          trackingEnabled: m.enabled
        } : m.patch;
        if (!object(patch)) throw new Error('Invalid settings.');
        s.settings = checkSettings({
          ...s.settings,
          ...patch
        });
        if (Object.hasOwn(patch, 'trackingEnabled')) s.paused = null;
        if (!s.settings.trackingEnabled) s.resume = {};
        return {
          enabled: s.settings.trackingEnabled
        };
      }
    case 'EXCLUSION':
      {
        if (!validHost(m.domain)) throw new Error('Enter a valid website domain.');
        const list = new Set(s.settings.excludedDomains);
        if (m.enabled) list.add(m.domain);
        else list.delete(m.domain);
        s.settings.excludedDomains = [...list];
        break;
      }
    case 'LIMIT':
      {
        const item = checkLimit(m.limit, ids);
        const i = s.limits.findIndex(l => l.id === item.id);
        if (i >= 0 !== Boolean(m.editing)) stale();
        if (i >= 0) checkOriginal(s.limits[i], m.expected, l => checkLimit(l, ids), true);
        const schedules = new Map();
        for (const l of s.limits) if (l.id !== item.id) claimSchedule(schedules, l);
        if (!claimSchedule(schedules, item)) {
          throw new Error('That target already has a limit on one or more selected days. Edit it or choose different days.');
        }
        if (i < 0) s.limits.push(item);
        else {
          // A different page might have paused the rule while this editor was open.
          item.enabled = s.limits[i].enabled;
          s.limits[i] = item;
          resetRuleState(s, item.id);
        }
        break;
      }
    case 'ENABLE_LIMIT':
    case 'DELETE_LIMIT':
      {
        const l = s.limits.find(l => l.id === m.id);
        if (!l) stale();
        checkOriginal(l, m.expected, item => checkLimit(item, ids));
        if (m.type === 'DELETE_LIMIT') {
          s.limits = s.limits.filter(item => item !== l);
          resetRuleState(s, m.id);
        } else {
          if (typeof m.enabled !== 'boolean') throw new Error('Invalid limit switch value.');
          l.enabled = m.enabled;
          delete s.snoozes[m.id];
        }
        break;
      }
    case 'CATEGORY':
      {
        const cat = checkCategory(m.category);
        const i = s.categories.findIndex(c => c.id === cat.id);
        if (i >= 0 !== Boolean(m.editing)) stale();
        if (i >= 0) checkOriginal(s.categories[i], m.expected, checkCategory);
        if (i >= 0) s.categories[i] = cat;
        else s.categories.push(cat);
        break;
      }
    case 'DELETE_CATEGORY':
      {
        const category = s.categories.find(c => c.id === m.id && !c.builtin);
        if (!category) stale();
        checkOriginal(category, m.expected, checkCategory);
        s.categories = s.categories.filter(c => c.id !== m.id);
        if (s.blocking.rules.some(r => r.category === m.id)) {
          s.blocking = {...s.blocking, rules:s.blocking.rules.filter(r => r.category !== m.id)};
          s.blockRevision = crypto.randomUUID();
        }
        for (const [key, id] of Object.entries(s.domainCategories)) if (id === m.id) delete s.domainCategories[key];
        s.limits = s.limits.filter(l => {
          if (l.type !== 'category' || l.target !== m.id) return true;
          resetRuleState(s, l.id);
          return false;
        });
        reclassify(s, changedDays);
        break;
      }
    case 'ASSIGN':
      if (!validHost(m.domain)) throw new Error('Invalid site.');
      if (m.categoryId === '__auto__') delete s.domainCategories[m.domain];
      else if (ids.has(m.categoryId)) s.domainCategories[m.domain] = m.categoryId;else stale();
      reclassify(s, changedDays);
      break;
    case 'RESET_ASSIGNMENTS':
      s.domainCategories = {};
      reclassify(s, changedDays);
      break;
    case 'RESTORE':
      return restore(s, m, now);
    case 'FORGET_SITE':
      if (!validActivity(m.domain)) throw new Error('Invalid history item.');
      forgetRuleHistory(s, m.domain);
      for (const day of Object.values(s.days)) {
        if (day?.sites) delete day.sites[m.domain];
      }
      s.recentSessions = s.recentSessions.filter(r => r.domain !== m.domain);
      if (s.activeSession?.domain === m.domain) s.activeSession = null;
      delete s.resume[m.domain];
      for (const rule of s.limits) {
        if (rule.type === 'site' && rule.target === m.domain) resetRuleState(s, rule.id);
      }
      rebuild(s);
      break;
    case 'CLEAR_HISTORY':
      Object.assign(s, {
        focus: createDefaultState().focus,
        days: {},
        limitHistory: {},
        domainMeta: {},
        recentSessions: [],
        activeSession: null,
        resume: {},
        snoozes: {},
        notifiedToday: {},
        diagnostics: createDefaultState().diagnostics
      });
      break;
    case 'RESET_ALL':
      Object.assign(s, createDefaultState());
      s.blockRevision = crypto.randomUUID();
      break;
    case 'RESET_ACTIVE_SESSION':
      s.activeSession = null;
      s.resume = {};
      break;
    case 'REPAIR_DATA':
      return {
        repairedCount: rebuild(s)
      };
    default:
      throw new Error('Unknown action.');
  }
  return {};
}

import { reviewExpired } from './retention.js';
import { LIMIT_ALARM_NAME, MAX_DIAGNOSTIC_ERRORS } from '../shared/constants.js';
import { formatDuration, getDayKey, getFriendlyName, getLimitUsedMs, isDomainExcluded, isLimitActiveOnDate, normalizeUrl, resolveCategoryId } from '../shared/utils.js';
import { idsOf } from './records.js';
const pausePage = chrome.runtime.getURL('src/blocked/blocked.html');
const blockKey = id => 'block:' + id;
export const forgetBlock = id => chrome.storage.session.remove(blockKey(id));
export function logIssue(s, scope, message) {
  // Stable, non-sensitive error summaries only. Avoid logging tab objects, URLs or file contents.
  s.diagnostics.errors = [...s.diagnostics.errors, {
    ts: Date.now(),
    scope,
    message
  }].slice(-MAX_DIAGNOSTIC_ERRORS);
}

export async function purgeBlocks(now, all = false, domain = null) {
  const values = await chrome.storage.session.get(null);
  const remove = Object.keys(values).filter(k => k.startsWith('block:') && (all || values[k]?.day !== getDayKey(now) || domain && values[k]?.domain === domain));
  // A dashboard can close without a cancel message. Expire its list of dates too.
  if (values.retentionReview && (all || reviewExpired(values.retentionReview, now))) {
    remove.push('retentionReview');
  }
  if (remove.length) await chrome.storage.session.remove(remove);
}

async function notify(s, key, title, message) {
  const sent = s.notifiedToday[getDayKey()];
  if (!s.settings.notificationsEnabled || !sent || sent[key]) return;
  try {
    if ((await chrome.notifications.getPermissionLevel()) !== 'granted') throw new Error();
    await chrome.notifications.create('sitepulse-' + key + '-' + Date.now(), {
      type: 'basic',
      iconUrl: chrome.runtime.getURL('icons/icon128.png'),
      title,
      message,
      priority: 1
    });
    sent[key] = true;
  } catch {
    // Back off for the day to avoid a retry storm. Never mark a failed delivery as sent.
    sent[key] = 'unavailable';
    logIssue(s, 'notifications', 'Browser notification unavailable. Check site and OS notification settings.');
  }
}

export function evaluate(s, domain, now) {
  const ids = idsOf(s),
    categoryId = resolveCategoryId(domain, s.domainCategories, ids);
  const day = s.days[getDayKey(now)];
  const violations = [],
    warnings = [];
  let next = Infinity;
  if (!s.settings.trackingEnabled || isDomainExcluded(domain, s.settings.excludedDomains)) return {
    next,
    warnings,
    violations
  };
  for (const l of s.limits) {
    if (!isLimitActiveOnDate(l, new Date(now))) continue;
    if (l.type === 'site' ? l.target !== domain : l.target !== categoryId) continue;
    const until = s.snoozes[l.id];
    if (!l.strict && until > now) {
      next = Math.min(next, until);
      continue;
    }
    const usedMs = getLimitUsedMs(l, day, s.domainCategories, ids);
    const limitMs = Math.max(60000, Number(l.limitMs));
    const name = l.type === 'site' ? getFriendlyName(domain) : s.categories.find(c => c.id === l.target)?.name || 'Category';
    const record = {
      limitId: l.id,
      name,
      reason: l.type,
      categoryId,
      domain,
      usedMs,
      limitMs,
      strict: Boolean(l.strict)
    };
    if (usedMs >= limitMs) {
      violations.push(record);
      continue;
    }
    next = Math.min(next, now + limitMs - usedMs);
    if (s.settings.notificationsEnabled && l.warnPercent > 0 && l.warnPercent < 100) {
      const at = Math.ceil(limitMs * l.warnPercent / 100);
      if (usedMs >= at) warnings.push(record);
      else next = Math.min(next, now + at - usedMs);
    }
  }
  violations.sort((a, b) => Number(b.strict) - Number(a.strict));
  return {
    violations,
    warnings,
    next
  };
}

export async function schedule(s, at = Infinity) {
  try {
    const old = await chrome.alarms.get(LIMIT_ALARM_NAME);
    if (!Number.isFinite(at)) {
      if (old) await chrome.alarms.clear(LIMIT_ALARM_NAME);
      return;
    }
    // Alarms may be delayed. Do not repeatedly postpone an earlier scheduled wake.
    if (old && old.scheduledTime > Date.now() && old.scheduledTime <= at + 500) return;
    await chrome.alarms.create(LIMIT_ALARM_NAME, {
      when: Math.max(Date.now() + 30000, at)
    });
  } catch {
    logIssue(s, 'limits', 'Could not schedule a limit check. The heartbeat will retry.');
  }
}

export async function enforce(s, tab, norm, now, decision) {
  const {
    violations,
    warnings,
    next
  } = decision;
  const hit = violations[0];
  if (!hit) {
    for (const w of warnings) {
      await notify(s, 'warn_' + w.limitId, w.name + ' nearing daily limit', formatDuration(w.usedMs, 'compact') + ' used of ' + formatDuration(w.limitMs, 'compact') + '.');
    }
    await schedule(s, next);
    return false;
  }
  await schedule(s);
  try {
    // The original destination is ephemeral. The pause URL contains only a random receipt.
    const token = crypto.randomUUID();
    const key = blockKey(tab.id);
    await chrome.storage.session.set({
      [key]: {
        token,
        day: getDayKey(now),
        target: norm.url,
        domain: norm.domain,
        limitId: hit.limitId
      }
    });
    const win = await chrome.windows.get(tab.windowId);
    const fresh = await chrome.tabs.get(tab.id);
    if (!fresh.active || fresh.incognito || fresh.discarded || fresh.url !== tab.url || fresh.windowId !== tab.windowId || fresh.pendingUrl || (!win.focused && !(s.settings.trackAudibleUnfocused && fresh.audible && !fresh.mutedInfo?.muted))) {
      await forgetBlock(tab.id);
      return false;
    }
    await chrome.tabs.update(tab.id, {
      url: pausePage + '#' + token
    });
    await notify(s, 'hit_' + hit.limitId, 'Daily limit reached: ' + hit.name, 'You reached your ' + formatDuration(hit.limitMs, 'compact') + ' limit for today.');
    return true;
  } catch {
    await forgetBlock(tab.id).catch(() => {});
    logIssue(s, 'limits', 'Pause screen unavailable for the current tab. Will retry.');
    return false;
  }
}

export async function blockAction(s, m, sender, now) {
  const tabId = sender.tab?.id;
  if (!Number.isInteger(tabId) || sender.url?.split('#')[0] !== pausePage) throw new Error('Open the current pause page.');
  const key = blockKey(tabId);
  const rec = (await chrome.storage.session.get(key))[key];
  if (!rec || rec.token !== m.token || normalizeUrl(rec.target).domain !== rec.domain || (await chrome.tabs.get(tabId)).url !== pausePage + '#' + rec.token) throw new Error('Pause expired. Reopen the website.');
  const hit = evaluate(s, rec.domain, now).violations[0];
  if (m.type === 'GET_BLOCK') return {
    ok: true,
    domain: rec.domain,
    expired: !hit,
    ...hit
  };
  if (hit) {
    if (hit.strict || rec.limitId !== hit.limitId || rec.day !== getDayKey(now) || m.type !== 'SNOOZE_LIMIT') {
      throw new Error('The limit changed or is strict. Reload this page.');
    }
    const midnight = new Date(now);
    midnight.setHours(24, 0, 0, 0);
    s.snoozes[hit.limitId] = Math.min(now + 300000, +midnight);
    try {
      await chrome.storage.local.set({snoozes:s.snoozes});
    } catch {
      return {ok:false,error:'Could not save the snooze. Check storage space and retry.'};
    }
  }
  await forgetBlock(tabId);
  // The validated page uses location.replace only after a successful write.
  return {
    ok: true,
    target: rec.target
  };
}

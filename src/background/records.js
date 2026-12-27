import { fileEnabled, isLocalFile } from '../shared/local-files.js';
import { MAX_RECENT_SESSIONS, MAX_CHECKPOINT_GAP_MS } from '../shared/constants.js';
import { createEmptyDay } from '../shared/storage.js';
import { generateId, getDayKey, resolveCategoryId, splitDurationByHour, validDay } from '../shared/utils.js';
import { object, validActivity } from '../shared/validation.js';
export const idsOf = s => new Set(s.categories.map(c => c.id));
const zero = () => new Array(24).fill(0);
const amount = n => Number.isSafeInteger(n) && n >= 0 ? n : 0;
const sum = m => Object.values(m).reduce((a, b) => a + b, 0);
function cleanBuckets(input) {
  const out = {};
  for (const [h, v] of Object.entries(input || {})) {
    if (/^(?:[0-9]|1[0-9]|2[0-3])$/.test(h) && amount(v)) out[h] = v;
  }
  return out;
}

// A classification edit changes category totals, never the recorded visits,
// hourly counts or past limit snapshots. Parent overrides can affect subdomains.
export function reclassify(state, changedDays) {
  const ids = idsOf(state);
  for (const [date, day] of Object.entries(state.days)) {
    const totals = {};
    for (const [host, site] of Object.entries(day.sites || {})) {
      const id = resolveCategoryId(host, state.domainCategories, ids);
      totals[id] = (totals[id] || 0) + amount(site?.ms);
    }
    if (Object.keys(totals).length === Object.keys(day.categories || {}).length &&
        Object.keys(totals).every(id => day.categories?.[id] === totals[id])) continue;
    day.categories = totals;
    changedDays?.add(date);
  }
}

// Preserve a known duration even when its hourly breakdown is incomplete.
// Diagnostics flags residual gaps. Unknown time must not be invented at midnight.
export function rebuild(state) {
  const ids = idsOf(state);
  let changed = 0;
  for (const [key, old] of Object.entries(state.days)) {
    if (!validDay(key) || !object(old)) {
      delete state.days[key];
      changed++;
      continue;
    }
    const day = createEmptyDay();
    for (const [host, site] of Object.entries(old.sites || {})) {
      if (!validActivity(host) || !object(site)) continue;
      const hours = cleanBuckets(site.hours);
      const sessionHours = cleanBuckets(site.sessionHours);
      const ms = Math.max(amount(site.ms), sum(hours));
      const sessions = Math.max(amount(site.sessions), sum(sessionHours));
      if (!(ms || sessions)) continue;
      const clean = {
        ms,
        sessions,
        longestMs: Math.min(ms, amount(site.longestMs)),
        hours
      };
      if (Object.keys(sessionHours).length) clean.sessionHours = sessionHours;
      day.sites[host] = clean;
      day.totalMs += ms;
      day.totalSessions += sessions;
      for (const [h, n] of Object.entries(hours)) day.hours[Number(h)] += n;
      const id = resolveCategoryId(host, state.domainCategories, ids);
      day.categories[id] = (day.categories[id] || 0) + ms;
    }
    if (JSON.stringify(old) !== JSON.stringify(day)) changed++;
    if (Object.keys(day.sites).length) state.days[key] = day;
    else delete state.days[key];
  }
  state.recentSessions = state.recentSessions.filter(r => state.days[r.dayKey]?.sites?.[r.domain] && Number.isSafeInteger(r.durationMs) && r.durationMs >= 0 && Number.isFinite(r.startTime) && Number.isFinite(r.endTime)).slice(-MAX_RECENT_SESSIONS);
  return changed;
}

export function anomalies(days) {
  let count = 0;
  for (const [key, d] of Object.entries(days)) {
    if (!validDay(key) || !object(d?.sites) || !Array.isArray(d.hours) || d.hours.length !== 24) {
      count++;
      continue;
    }
    const hours = zero();
    let ms = 0,
      sessions = 0,
      bad = false;
    for (const [host, r] of Object.entries(d.sites)) {
      if (!object(r) || !validActivity(host)) {
        bad = true;
        continue;
      }
      const clean = cleanBuckets(r.hours);
      if (amount(r.ms) !== r.ms || amount(r.sessions) !== r.sessions || r.longestMs > r.ms || sum(clean) !== r.ms || sum(cleanBuckets(r.sessionHours)) > r.sessions) bad = true;
      for (const [h, n] of Object.entries(clean)) hours[h] += n;
      ms += r.ms;
      sessions += r.sessions;
    }
    if (bad || ms !== d.totalMs || sessions !== d.totalSessions || hours.some((n, i) => n !== d.hours[i])) count++;
  }
  return count;
}

function newVisit(tab, domain, now) {
  return {
    tabId: tab.id,
    windowId: tab.windowId,
    domain,
    sessionId: generateId('sess'),
    sessionStart: now,
    dayKey: getDayKey(now),
    sessionAccumMs: 0,
    lastCheckpointTime: now
  };
}

export function endVisit(state) {
  const a = state.activeSession;
  if (a?.sessionAccumMs && state.settings.sessionGapSeconds > 0) state.resume[a.domain] = a;
  state.activeSession = null;
}

export function activate(state, tab, domain, now) {
  const a = state.activeSession;
  const gap = state.settings.sessionGapSeconds * 1000;
  if (a?.domain === domain && (gap > 0 || a.tabId === tab.id)) {
    a.tabId = tab.id;
    a.windowId = tab.windowId;
    return;
  }
  endVisit(state);
  const prev = state.resume[domain];
  delete state.resume[domain];
  const dt = now - prev?.lastCheckpointTime;
  state.activeSession = gap > 0 && prev?.dayKey === getDayKey(now) && dt >= 0 && dt <= gap ? {
    ...prev,
    tabId: tab.id,
    windowId: tab.windowId,
    lastCheckpointTime: now
  } : newVisit(tab, domain, now);
}

// Commit a session's first count only after a positive duration. Split the visit at local
// midnight so each day's longest duration and session history agree with its own usage.
export function checkpoint(state, now) {
  const a = state.activeSession;
  if (!a || (isLocalFile(a.domain) && !fileEnabled(state.settings, a.domain))) return 0;
  const delta = now - a.lastCheckpointTime;
  if (delta < 0 || delta > MAX_CHECKPOINT_GAP_MS || a.pausedReason) {
    state.diagnostics.lastGapCappedAt = now;
    state.diagnostics.lastGapCappedMs = Math.abs(delta);
    state.activeSession = null;
    state.resume = {};
    return 0;
  }
  if (!delta) return 0;
  const categoryId = resolveCategoryId(a.domain, state.domainCategories, idsOf(state));
  for (const seg of splitDurationByHour(a.lastCheckpointTime, now)) {
    if (seg.dayKey !== a.dayKey) Object.assign(a, newVisit({
      id: a.tabId,
      windowId: a.windowId
    }, a.domain, a.lastCheckpointTime));
    const day = state.days[seg.dayKey] ??= createEmptyDay();
    const site = day.sites[a.domain] ??= {
      ms: 0,
      sessions: 0,
      longestMs: 0,
      hours: {},
      sessionHours: {}
    };
    if (a.sessionAccumMs === 0) {
      site.sessions++;
      day.totalSessions++;
      site.sessionHours ??= {};
      site.sessionHours[seg.hour] = (site.sessionHours[seg.hour] || 0) + 1;
    }
    const ms = seg.ms;
    day.totalMs += ms;
    site.ms += ms;
    site.hours[seg.hour] = (site.hours[seg.hour] || 0) + ms;
    day.hours[seg.hour] += ms;
    day.categories[categoryId] = (day.categories[categoryId] || 0) + ms;
    a.lastCheckpointTime += ms;
    a.sessionAccumMs += ms;
    site.longestMs = Math.max(site.longestMs || 0, a.sessionAccumMs);
    const record = {
      id: a.sessionId,
      domain: a.domain,
      categoryId,
      startTime: a.sessionStart,
      endTime: a.lastCheckpointTime,
      durationMs: a.sessionAccumMs,
      dayKey: seg.dayKey
    };
    const i = state.recentSessions.findIndex(r => r.id === record.id);
    if (i >= 0) state.recentSessions.splice(i, 1);
    state.recentSessions.push(record);
    if (state.recentSessions.length > MAX_RECENT_SESSIONS) state.recentSessions.shift();
  }
  state.diagnostics.totalCheckpoints++;
  return delta;
}

export function prune(state, now) {
  const today = getDayKey(now);
  state.notifiedToday = {
    [today]: state.notifiedToday[today] || {}
  };
  for (const [id, until] of Object.entries(state.snoozes)) {
    if (!(until > now && until - now <= 300000 && getDayKey(until - 1) === today) || !state.limits.some(l => l.id === id && l.enabled && !l.strict)) delete state.snoozes[id];
  }
  state.resume = Object.fromEntries(Object.entries(state.resume).filter(([, a]) => a?.dayKey === today && now - a.lastCheckpointTime >= 0 && now - a.lastCheckpointTime <= state.settings.sessionGapSeconds * 1000).sort(([, a], [, b]) => b.lastCheckpointTime - a.lastCheckpointTime).slice(0, 128));
}

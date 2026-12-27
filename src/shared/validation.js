import { checkDashboard, defaultDashboard } from './dashboard.js';
import { checkBlocking } from './blocking.js';
import { isLocalFile, LOCAL_FILES } from './local-files.js';
import { DEFAULT_SETTINGS, MATERIAL_SEED_PRESETS, DEFAULT_CATEGORIES, MAX_RECENT_SESSIONS, SCHEMA_VERSION } from './constants.js';
import { normalizeDomainInput, validDay } from './utils.js';
export const MAX_BACKUP_BYTES = 32 * 1024 * 1024;
export const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const allowedSeeds = [...MATERIAL_SEED_PRESETS.map(s => s.id), 'custom'];
const builtin = new Set(DEFAULT_CATEGORIES.map(c => c.id));
const safeId = v => typeof v === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(v) && !Object.hasOwn(Object.prototype, v);
const integer = v => Number.isSafeInteger(v) && v >= 0;
const hex = v => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
export const validHost = d => typeof d === 'string' && d !== '' && normalizeDomainInput(d) === d;
// Keep web-only validators strict even when history includes file type groups.
export const validActivity = key => isLocalFile(key) || validHost(key);
function requireValue(ok, msg) {
  if (!ok) throw new Error(msg);
}

// Checkpoints are transient. If incomplete, start a new visit instead of
// letting an invalid counter or session ID contaminate permanent history.
export function readVisit(value) {
  if (!object(value) || value.pausedReason) return null;
  const { tabId, windowId, domain, sessionId, dayKey, sessionStart,
    sessionAccumMs, lastCheckpointTime } = value;
  if (!integer(tabId) || !integer(windowId) || !validActivity(domain) ||
      !safeId(sessionId) || !validDay(dayKey) || !integer(sessionStart) ||
      !integer(sessionAccumMs) || !integer(lastCheckpointTime) ||
      lastCheckpointTime > 8640000000000000 ||
      sessionAccumMs > lastCheckpointTime - sessionStart) return null;
  return { tabId, windowId, domain, sessionId, sessionStart, dayKey, sessionAccumMs, lastCheckpointTime };
}

export function checkSettings(input) {
  requireValue(object(input), 'Missing settings.');
  const settings = {};
  for (const [k, def] of Object.entries(DEFAULT_SETTINGS)) {
    const value = Object.hasOwn(input, k) ? input[k] : def;
    requireValue(typeof value === typeof def, 'Invalid setting ' + k);
    settings[k] = value;
  }
  const s = settings;
  requireValue(['light', 'dark', 'system'].includes(s.themeMode) && allowedSeeds.includes(s.seedColor) && hex(s.customSeedHex) && ['site', 'total', 'off'].includes(s.badgeMode) && ['bar', 'line'].includes(s.defaultChartType), 'Invalid theme or display setting.');
  requireValue(integer(s.idleThresholdSeconds) && s.idleThresholdSeconds >= 15 && s.idleThresholdSeconds <= 3600 && integer(s.sessionGapSeconds) && s.sessionGapSeconds <= 3600 && integer(s.dailyGoalMs) && s.dailyGoalMs >= 60000 && s.dailyGoalMs <= 86400000, 'Invalid tracking preferences.');
  requireValue(Array.isArray(s.excludedDomains) && s.excludedDomains.every(validHost), 'Invalid exclusion list.');
  requireValue(Array.isArray(s.excludedFileTypes) && s.excludedFileTypes.every(isLocalFile), 'Invalid file type.');
  s.excludedFileTypes = [...new Set(s.excludedFileTypes)];
  s.excludedDomains = [...new Set(s.excludedDomains)];
  return s;
}

export function checkCategory(c) {
  requireValue(object(c) && safeId(c.id) && !['all', '__auto__'].includes(c.id) && typeof c.name === 'string' && c.name.trim().length > 0 && c.name.length <= 32 && hex(c.color) && safeId(c.icon), 'Invalid category. Check its name, icon and color.');
  return {
    id: c.id,
    name: c.name.trim(),
    color: c.color,
    icon: c.icon,
    builtin: builtin.has(c.id)
  };
}

export function checkLimit(l, categoryIds) {
  requireValue(object(l) && safeId(l.id) && ['site', 'category'].includes(l.type) && (l.type === 'site' ? validHost(l.target) : categoryIds.has(l.target)), 'Invalid limit or missing target.');
  requireValue(integer(l.limitMs) && l.limitMs >= 60000 && l.limitMs < 86400000 && l.limitMs % 60000 === 0, 'Use whole minutes from 1 minute through 23 hours 59 minutes.');
  requireValue(typeof l.enabled === 'boolean' && typeof l.strict === 'boolean' && [0, 75, 80, 90].includes(l.warnPercent) && Array.isArray(l.daysOfWeek) && l.daysOfWeek.length <= 7 && l.daysOfWeek.every(d => integer(d) && d < 7), 'Invalid limit schedule or warning.');
  return {
    id: l.id,
    type: l.type,
    target: l.target,
    limitMs: l.limitMs,
    enabled: l.enabled,
    strict: l.strict,
    warnPercent: l.warnPercent,
    daysOfWeek: [...new Set(l.daysOfWeek)].sort()
  };
}

// An empty schedule means every day. Use the same rule for edits and
// imports, including disabled limits that could later be turned back on.
export function claimSchedule(taken, limit) {
  const key = limit.type + ':' + limit.target;
  const mask = limit.daysOfWeek?.length
    ? limit.daysOfWeek.reduce((bits, day) => bits | (1 << day), 0) : 0b1111111;
  const prior = taken.get(key) || 0;
  taken.set(key, prior | mask);
  return (prior & mask) === 0;
}

function buckets(input) {
  requireValue(object(input) && Object.entries(input).every(([h, n]) => /^(?:[0-9]|1[0-9]|2[0-3])$/.test(h) && integer(n)), 'Invalid hourly record.');
  return {
    ...input
  };
}
const sum = m => Object.values(m).reduce((a, b) => a + b, 0);

// Historical targets may refer to categories that have since been deleted.
// Never add these to current settings or use them for enforcement.
function readHistory(input) {
  requireValue(object(input), 'Missing limit history.');
  const result = {};
  for (const [date, revisions] of Object.entries(input)) {
    requireValue(validDay(date) && Array.isArray(revisions) && revisions.length, 'Invalid limit history date.');
    result[date] = revisions.map(revision => {
      requireValue(object(revision) && Array.isArray(revision.rules) &&
        typeof revision.tracking === 'boolean' && typeof revision.time === 'string' &&
        (!Object.hasOwn(revision, 'partial') || typeof revision.partial === 'boolean') &&
        /^(?:[01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9]$/.test(revision.time), 'Invalid limit revision.');
      const ids = new Set();
      const rules = revision.rules.map(r => {
        requireValue(object(r) && !ids.has(r.id) &&
          (!Object.hasOwn(r, 'excluded') || (r.type === 'site' && typeof r.excluded === 'boolean')) &&
          (r.type === 'site' ? r.label === r.target : safeId(r.target) &&
            typeof r.label === 'string' && r.label.trim() && r.label.length <= 32) &&
          (r.usedMs === null || integer(r.usedMs)), 'Invalid historical limit.');
        ids.add(r.id);
        const rule = { ...checkLimit(r, new Set([r.target])), label: r.label, usedMs: r.usedMs };
        if (r.excluded) rule.excluded = true;
        return rule;
      });
      const clean = { time: revision.time, tracking: revision.tracking, rules };
      if (revision.partial) clean.partial = true;
      return clean;
    });
  }
  return result;
}

// Only copy documented fields. No active tab, icon URL, arbitrary metadata or transient lock is imported.
export function readBackup(input) {
  requireValue(object(input) && input.app === 'SitePulse' && [1, 2, SCHEMA_VERSION].includes(input.schemaVersion), 'Choose a SitePulse backup with schema 1, 2 or 3.');
  requireValue(object(input.days) && object(input.domainCategories) && Array.isArray(input.recentSessions) && Array.isArray(input.limits) && Array.isArray(input.categories) && input.recentSessions.length <= MAX_RECENT_SESSIONS, 'Incomplete backup.');
  requireValue(object(input.settings) && typeof input.settings.trackingEnabled === 'boolean'
    && Array.isArray(input.settings.excludedDomains), 'Backup is missing tracking or privacy preferences.');
  const settings = checkSettings(input.settings);
  const categories = input.categories.map(checkCategory);
  const ids = new Set(categories.map(c => c.id));
  requireValue(ids.size === categories.length && [...builtin].every(id => ids.has(id)), 'Missing or duplicate categories.');
  const limits = input.limits.map(l => checkLimit(l, ids));
  requireValue(new Set(limits.map(l => l.id)).size === limits.length, 'Duplicate limit IDs.');
  const schedules = new Map();
  for (const limit of limits) {
    requireValue(claimSchedule(schedules, limit), 'Backup contains overlapping limits for the same target.');
  }
  const domainCategories = {};
  for (const [host, id] of Object.entries(input.domainCategories)) {
    requireValue(validHost(host) && ids.has(id), 'Invalid website assignment.');
    domainCategories[host] = id;
  }
  const days = {};
  for (const [key, day] of Object.entries(input.days)) {
    requireValue(validDay(key) && object(day) && object(day.sites), 'Invalid date or day record.');
    const sites = {};
    let total = 0,
      count = 0;
    for (const [domain, site] of Object.entries(day.sites)) {
      requireValue(validActivity(domain) && object(site) && integer(site.ms) && integer(site.sessions) && integer(site.longestMs), 'Invalid website usage record.');
      const hours = buckets(site.hours),
        sessionHours = buckets(site.sessionHours ?? {});
      requireValue(sum(hours) <= site.ms && sum(sessionHours) <= site.sessions, 'Hourly totals exceed daily totals.');
      sites[domain] = {
        ms: site.ms,
        sessions: site.sessions,
        longestMs: Math.min(site.ms, site.longestMs),
        hours,
        sessionHours
      };
      total += site.ms;
      count += site.sessions;
    }
    requireValue(Number.isSafeInteger(total) && Number.isSafeInteger(count) && day.totalMs === total && day.totalSessions === count, 'Day totals disagree with site records.');
    days[key] = {
      sites
    };
  }
  const recentSessions = input.recentSessions.map(r => {
    requireValue(object(r) && safeId(r.id) && validActivity(r.domain) && validDay(r.dayKey) && integer(r.durationMs) && integer(r.startTime) && integer(r.endTime) && r.endTime >= r.startTime && r.endTime <= 8640000000000000 && days[r.dayKey]?.sites[r.domain], 'Invalid recent session.');
    requireValue(r.durationMs <= r.endTime - r.startTime, 'Session duration exceeds its elapsed time.');
    return {
      id: r.id,
      domain: r.domain,
      dayKey: r.dayKey,
      startTime: r.startTime,
      endTime: r.endTime,
      durationMs: r.durationMs,
      categoryId: isLocalFile(r.domain) ? LOCAL_FILES.id :
        (ids.has(r.categoryId) ? r.categoryId : 'uncategorized')
    };
  });
  requireValue(new Set(recentSessions.map(r => r.id)).size === recentSessions.length, 'Duplicate session IDs.');
  return {
    settings,
    categories,
    domainCategories,
    limits,
    dashboard: input.dashboard === undefined ? defaultDashboard() : checkDashboard(input.dashboard),
    blocking: input.blocking === undefined ? {rules:[], allow:[]} : checkBlocking(input.blocking, ids),
    limitHistory: input.schemaVersion >= 3 ? readHistory(input.limitHistory) : {},
    days,
    recentSessions
  };
}

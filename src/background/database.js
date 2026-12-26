import { FILE_KEYS, isLocalFile } from '../shared/local-files.js';
import { pauseDeadline, updateReminder } from '../shared/schedule.js';
import { forgetRuleHistory } from './history.js';
import { cutoffFor } from './retention.js';
import { SCHEMA_VERSION, MAX_RECENT_SESSIONS } from '../shared/constants.js';
import { createDefaultState, dayKey, DAY_PREFIX, historyKey, HISTORY_PREFIX, normalizeState } from '../shared/storage.js';
import { checkSettings, checkCategory, checkLimit, readBackup, validHost, validActivity, object } from '../shared/validation.js';
import { getDayKey, isDomainExcluded, normalizeDomainInput, recapYear, validDay } from '../shared/utils.js';
import { idsOf, rebuild } from './records.js';
const runtime = ['activeSession', 'resume', 'diagnostics', 'recentSessions', 'notifiedToday', 'snoozes'];
const config = ['paused', 'backupReminder', 'dismissedRecapYear', 'retention', 'settings', 'categories', 'limits', 'domainCategories'];
export const writes = new Set(['PAUSE_TRACKING', 'END_PAUSE', 'BACKUP_REMINDER', 'FILE_TYPE', 'CLEAR_FILES',
  'DISMISS_RECAP', 'RETENTION_APPLY', 'SETTINGS', 'TOGGLE_TRACKING', 'EXCLUSION', 'LIMIT', 'DELETE_LIMIT', 'ENABLE_LIMIT', 'CATEGORY', 'DELETE_CATEGORY', 'ASSIGN', 'RESET_ASSIGNMENTS', 'RESTORE', 'FORGET_SITE', 'CLEAR_HISTORY', 'RESET_ALL', 'RESET_ACTIVE_SESSION', 'REPAIR_DATA']);
export const fullRead = new Set(['CLEAR_FILES', 'RETENTION_APPLY', 'RESTORE', 'FORGET_SITE', 'CLEAR_HISTORY', 'RESET_ALL', 'REPAIR_DATA', 'ASSIGN', 'RESET_ASSIGNMENTS', 'DELETE_CATEGORY']);

// Shard by local day so an alarm's read and write volume is independent of archive length.
export async function readWorkingSet(now) {
  const raw = await chrome.storage.local.get([...runtime, ...config, 'schemaVersion', dayKey(getDayKey(now)), historyKey(getDayKey(now))]);
  const last = raw.activeSession?.lastCheckpointTime;
  if (Number.isFinite(last) && getDayKey(last) !== getDayKey(now)) {
    Object.assign(raw, await chrome.storage.local.get([dayKey(getDayKey(last)), historyKey(getDayKey(last))]));
  }
  return normalizeState(raw);
}

export async function commit(state, {
  all = false,
  configuration = false,
  previousKeys = [],
  previousHistory = [],
  touched = null
} = {}) {
  const patch = {};
  for (const k of runtime) patch[k] = state[k];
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
  // A daily retention scan only needs to write changed days and tombstones.
  for (const [key, value] of Object.entries(state.days)) {
    if (!touched || touched.has(key)) patch[dayKey(key)] = value;
  }
  for (const [key, value] of Object.entries(state.limitHistory)) {
    if (!touched || touched.has(key)) patch[historyKey(key)] = value;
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
  if (schemaVersion === 2) {
    // 1.1 already uses day shards. Leave them in place. No retention or backfill.
    await chrome.storage.local.set({
      schemaVersion: SCHEMA_VERSION,
      retention: createDefaultState().retention,
      activeSession: null,
      resume: {}
    });
    return;
  }
  const raw = await chrome.storage.local.get(null);
  if (object(raw.settings)) {
    raw.settings.excludedDomains = Array.isArray(raw.settings.excludedDomains) ? raw.settings.excludedDomains.map(normalizeDomainInput).filter(Boolean) : [];
  }
  // A normal v1 upgrade must not silently discard a site with a noncanonical name.
  // Normalize unambiguous legacy names, but leave conflicting records untouched on disk.
  for (const [date, day] of Object.entries(raw.days || {})) {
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
  for (const l of source.limits) {
    if (!limitIds.has(l.id) && !state.limits.some(t => t.type === l.type && t.target === l.target && (!t.daysOfWeek?.length || !l.daysOfWeek.length || t.daysOfWeek.some(d => l.daysOfWeek.includes(d))))) state.limits.push(l);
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
export function applyCommand(s, m, now = Date.now()) {
  const ids = idsOf(s);
  switch (m.type) {
    case 'PAUSE_TRACKING': {
      if (!s.settings.trackingEnabled && !s.paused) throw new Error('Tracking is already off.');
      const until = pauseDeadline(m.option, now);
      s.paused = until ? { startedAt: now, until } : null;
      s.settings.trackingEnabled = false;
      s.activeSession = null;
      s.resume = {};
      break;
    }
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
        if (s.limits.some(l => l.id !== item.id && l.type === item.type && l.target === item.target && (!item.daysOfWeek.length || !l.daysOfWeek?.length || item.daysOfWeek.some(d => l.daysOfWeek.includes(d))))) {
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
        if (m.type === 'DELETE_LIMIT') {
          s.limits = s.limits.filter(item => item !== l);
          resetRuleState(s, m.id);
        } else {
          l.enabled = Boolean(m.enabled);
          delete s.snoozes[m.id];
        }
        break;
      }
    case 'CATEGORY':
      {
        const cat = checkCategory(m.category);
        const i = s.categories.findIndex(c => c.id === cat.id);
        if (i >= 0 !== Boolean(m.editing)) stale();
        if (i >= 0) s.categories[i] = cat;
        else s.categories.push(cat);
        break;
      }
    case 'DELETE_CATEGORY':
      {
        if (!s.categories.some(c => c.id === m.id && !c.builtin)) stale();
        s.categories = s.categories.filter(c => c.id !== m.id);
        for (const [key, id] of Object.entries(s.domainCategories)) if (id === m.id) delete s.domainCategories[key];
        s.limits = s.limits.filter(l => {
          if (l.type !== 'category' || l.target !== m.id) return true;
          resetRuleState(s, l.id);
          return false;
        });
        rebuild(s);
        break;
      }
    case 'ASSIGN':
      if (!validHost(m.domain)) throw new Error('Invalid site.');
      if (m.categoryId === '__auto__') delete s.domainCategories[m.domain];
      else if (ids.has(m.categoryId)) s.domainCategories[m.domain] = m.categoryId;else stale();
      rebuild(s);
      break;
    case 'RESET_ASSIGNMENTS':
      s.domainCategories = {};
      rebuild(s);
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

import { checkDashboard, defaultDashboard, sameDashboard } from './dashboard.js';
import { readFocus } from './focus.js';
import { checkBlocking } from './blocking.js';
import { readPause, readReminder } from './schedule.js';
import { DEFAULT_CATEGORIES, DEFAULT_SETTINGS, RETENTION_OPTIONS, SCHEMA_VERSION } from './constants.js';
import { validDay } from './utils.js';
import { checkSettings, object, readVisit, validActivity } from './validation.js';
export const HISTORY_PREFIX = 'rules:';
export const historyKey = key => HISTORY_PREFIX + key;
export const DAY_PREFIX = 'day:';
export const dayKey = key => DAY_PREFIX + key;
export function createEmptyDay() {
  return {
    totalMs: 0,
    totalSessions: 0,
    hours: new Array(24).fill(0),
    sites: {},
    categories: {}
  };
}

export function createDefaultDiagnostics() {
  return {
    lastHeartbeatAt: 0,
    lastEventAt: 0,
    lastGapCappedAt: 0,
    lastGapCappedMs: 0,
    totalCheckpoints: 0,
    errors: []
  };
}

export function createDefaultState() {
  return {
    schemaVersion: SCHEMA_VERSION,
    settings: {
      ...DEFAULT_SETTINGS,
      excludedFileTypes: [],
      excludedDomains: []
    },
    categories: DEFAULT_CATEGORIES.map(c => ({
      ...c
    })),
    domainCategories: {},
    domainMeta: {},
    days: {},
    limitHistory: {},
    dashboard: defaultDashboard(),
    focus: readFocus(),
    blocking: { rules: [], allow: [] },
    blockRevision: '',
    paused: null,
    backupReminder: readReminder(),
    dismissedRecapYear: null,
    retention: { days: 0, checkedOn: '' },
    recentSessions: [],
    limits: [],
    snoozes: {},
    notifiedToday: {},
    activeSession: null,
    resume: {},
    diagnostics: createDefaultDiagnostics()
  };
}

// Present one logical model to views. A cold migration can still read the v1 monolithic map.
export function normalizeState(raw) {
  const state = createDefaultState();
  if (raw.schemaVersion > SCHEMA_VERSION) throw new Error('This data needs a newer version of SitePulse.');
  if (Number.isInteger(raw.dismissedRecapYear)) state.dismissedRecapYear = raw.dismissedRecapYear;
  // Enable cleanup only for a recognized, locally confirmed policy.
  if (raw.schemaVersion === SCHEMA_VERSION && RETENTION_OPTIONS.includes(raw.retention?.days)
      && validDay(raw.retention.checkedOn)) {
    state.retention = { days: raw.retention.days, checkedOn: raw.retention.checkedOn };
  }
  if (object(raw.settings)) state.settings = checkSettings(raw.settings);
  if (raw.schemaVersion === SCHEMA_VERSION && raw.settings?.trackingEnabled === false) {
    state.paused = readPause(raw.paused);
  }
  // A damaged display preference must never interrupt time tracking.
  if (raw.dashboard !== undefined) {
    try { state.dashboard = checkDashboard(raw.dashboard); }
    catch { state.dashboard = defaultDashboard(); }
  }
  state.focus = readFocus(raw.focus);
  state.blockRevision = typeof raw.blockRevision === 'string' ? raw.blockRevision : '';
  state.backupReminder = readReminder(raw.backupReminder);
  if (Array.isArray(raw.categories) && raw.categories.length) state.categories = raw.categories.filter(c => object(c) && c.id && typeof c.name === 'string');
  if (!state.categories.some(c => c.id === 'uncategorized')) state.categories.push({
    ...DEFAULT_CATEGORIES.at(-1)
  });
  if (raw.blocking !== undefined) {
    try {
      state.blocking = checkBlocking(raw.blocking, new Set(state.categories.map(c => c.id)));
    } catch {
      // A damaged list must not prevent tracking, recovery or factory reset.
      state.blockError = true;
    }
  }
  for (const name of ['domainCategories', 'snoozes', 'notifiedToday']) {
    if (object(raw[name])) state[name] = raw[name];
  }
  state.days = object(raw.days) ? {
    ...raw.days
  } : {};
  for (const [key, value] of Object.entries(raw)) {
    if (key.startsWith(HISTORY_PREFIX) && Array.isArray(value) && value.length &&
        validDay(key.slice(HISTORY_PREFIX.length))) {
      state.limitHistory[key.slice(HISTORY_PREFIX.length)] = value;
    }
    if (key.startsWith(DAY_PREFIX) && object(value) && validDay(key.slice(DAY_PREFIX.length))) {
      state.days[key.slice(DAY_PREFIX.length)] = value;
    }
  }
  if (Array.isArray(raw.recentSessions)) state.recentSessions = raw.recentSessions.filter(r => object(r) && validActivity(r.domain));
  if (Array.isArray(raw.limits)) state.limits = raw.limits.filter(l => object(l) && l.id && l.target);
  state.activeSession = readVisit(raw.activeSession);
  if (object(raw.resume)) {
    for (const [key, value] of Object.entries(raw.resume)) {
      const visit = readVisit(value);
      if (visit?.domain === key) state.resume[key] = visit;
    }
  }
  if (object(raw.diagnostics)) Object.assign(state.diagnostics, raw.diagnostics);
  if (!Array.isArray(state.diagnostics.errors)) state.diagnostics.errors = [];
  return state;
}

export async function getState(previous) {
  const raw = await chrome.storage.local.get(null);
  // An open dashboard refreshes on every active visit. Its immutable policy
  // is safe to reuse only for the same committed revision. Worker reads and
  // exports pass no previous state and always validate the stored data.
  if (raw.blockRevision && raw.blockRevision === previous?.blockRevision &&
      raw.blocking && !previous.blockError) {
    delete raw.blocking;
    return {...normalizeState(raw), blocking:previous.blocking};
  }
  return normalizeState(raw);
}

export async function getDayState(keys) {
  const fields = ['focus', 'paused', 'schemaVersion', 'settings', 'categories', 'domainCategories', 'limits', 'snoozes', 'activeSession', 'diagnostics'];
  const raw = await chrome.storage.local.get([...fields, ...keys.map(dayKey), ...keys.map(historyKey)]);
  if (raw.schemaVersion !== SCHEMA_VERSION) return getState();
  return normalizeState(raw);
}

export async function exportAllData() {
  const {
    settings,
    categories,
    domainCategories,
    days,
    recentSessions,
    limitHistory,
    dashboard,
    blocking,
    blockError,
    limits
  } = await getState();
  // File tracking consent belongs to this profile. Only the history travels.
  const backupSettings = { ...settings };
  delete backupSettings.trackLocalFiles;
  delete backupSettings.excludedFileTypes;
  delete backupSettings.includeFilesInGoal;
  return {
    app: 'SitePulse',
    exportedAt: new Date().toISOString(),
    schemaVersion: SCHEMA_VERSION,
    settings: backupSettings,
    ...(!sameDashboard(dashboard,defaultDashboard()) ? {dashboard} : {}),
    // Focus sessions and temporary exceptions are local to this browser.
    ...(!blockError && (blocking.rules.length || blocking.allow.length) ? { blocking } : {}),
    categories,
    domainCategories,
    days,
    recentSessions,
    limitHistory,
    limits
  };
}

export function onStorageChanged(callback) {
  const listener = (changes, area) => {
    if (area === 'local') callback(changes);
  };
  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}

export async function sendBgMessage(message) {
  try {
    return (await chrome.runtime.sendMessage(message)) ?? {
      ok: false,
      error: 'Tracking engine did not respond.'
    };
  } catch {
    return {
      ok: false,
      error: 'Tracking engine unavailable. Reload SitePulse and retry.'
    };
  }
}

// Every UI writer goes through the service worker. Never race a heartbeat with a page-local lock.
async function change(type, fields = {}) {
  const result = await sendBgMessage({
    type,
    ...fields
  });
  if (!result.ok) throw new Error(result.error || 'Change could not be saved.');
  return result;
}
export const quickSite = (site, action, options = {}) => change('QUICK_SITE', {
  site, action, minutes:options.minutes, mode:options.mode, strict:options.strict
});
export const quickResume = () => change('QUICK_RESUME');
export const saveDashboard = (dashboard, chart, expected) =>
  change('SET_DASHBOARD', {dashboard,chart,expected});
export const startSession = (minutes, block) => change('START_FOCUS', { minutes, block });
export const stopSession = id => change('STOP_FOCUS', { id });
export const saveBlocking = (blocking, revision) => change('SET_BLOCKING', { blocking, revision });
export const pauseTracking = option => change('PAUSE_TRACKING', { option });
export const endPause = (until, resume) => change('END_PAUSE', { until, resume });
export const setFileType = (key, enabled) => change('FILE_TYPE', { key, enabled });
export const clearFileHistory = () => change('CLEAR_FILES');
export const setReminder = action => change('BACKUP_REMINDER', { action });
export const dismissRecap = year => change('DISMISS_RECAP', { year });
export const previewRetention = days => change('RETENTION_PREVIEW', { days });
export const applyRetention = token => change('RETENTION_APPLY', { token });
export const cancelRetention = token => change('RETENTION_CANCEL', { token });
export const updateSettings = patch => change('SETTINGS', {
  patch
});
export const setExclusion = (domain, enabled) => change('EXCLUSION', {
  domain,
  enabled
});
export const upsertCategory = (category, editing, expected) => change('CATEGORY', {
  category, editing, expected
});
export const deleteCategory = (id, expected) => change('DELETE_CATEGORY', { id, expected });
export const setDomainCategory = (domain, categoryId) => change('ASSIGN', {
  domain,
  categoryId
});
export const resetDomainCategories = () => change('RESET_ASSIGNMENTS');
export const upsertLimit = (limit, editing = false, expected) => change('LIMIT', {
  limit, editing, expected
});
export const toggleLimit = (id, enabled, expected) => change('ENABLE_LIMIT', { id, enabled, expected });
export const deleteLimit = (id, expected) => change('DELETE_LIMIT', { id, expected });
export const importAllData = (payload, mode = 'merge') => change('RESTORE', {
  payload,
  mode
});
export const forgetSite = domain => change('FORGET_SITE', {
  domain
});
export const clearUsageData = () => change('CLEAR_HISTORY');
export const clearAllData = () => change('RESET_ALL');

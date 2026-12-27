import { normalizeDomainInput, resolveCategoryId } from './utils.js';

export const SCHEDULE_ALARM = 'sitepulse-website-schedule';
export const MAX_DOMAINS = 50000;
export const MAX_LIST_BYTES = 4 * 1024 * 1024;
export const WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const time = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const indexes = new WeakMap();

function requireRule(ok, msg) {
  if (!ok) throw new Error(msg);
}

// Lists are hostnames, not URLs or substring patterns. Never silently turn a
// path-specific entry into a block for an entire site.
export function domains(input) {
  requireRule(Array.isArray(input) && input.length <= MAX_DOMAINS, 'Choose a list of up to 50,000 domains.');
  const unique = new Set();
  for (const [i, value] of input.entries()) {
    const host = typeof value === 'string' ? value.trim() : '';
    const parsed = !/[\s\\/@?#%*]/.test(host) && (!host.includes(':') || /^\[[0-9a-f:]+\]$/i.test(host))
      ? normalizeDomainInput(host) : '';
    requireRule(parsed && normalizeDomainInput(parsed) === parsed,
      'Invalid domain at entry ' + (i + 1) + '. Use a hostname without a path, wildcard or port.');
    unique.add(parsed);
  }
  return [...unique];
}

export function parseDomainFile(text) {
  let data;
  try { data = JSON.parse(text); }
  catch { throw new Error('Choose a valid JSON domain list.'); }
  const list = Array.isArray(data) ? data : data?.domains;
  requireRule(Array.isArray(list) && list.length, 'Expected a JSON array of domains or an object with a domains array.');
  return domains(list);
}

export function checkBlocking(input, categoryIds) {
  requireRule(Array.isArray(input?.rules) && input.rules.length <= 250 && Array.isArray(input.allow),
    'Choose up to 250 blocking rules and a valid allowlist.');
  const allow = domains(input.allow);
  let total = allow.length;
  const ids = new Set();
  const rules = input.rules.map(rule => {
    requireRule(typeof rule?.id === 'string' && /^[a-z0-9_-]{1,80}$/i.test(rule.id) &&
      !ids.has(rule.id) && typeof rule.enabled === 'boolean' && typeof rule.strict === 'boolean' &&
      ['always','focus','schedule'].includes(rule.mode), 'Invalid or duplicate website blocking rule.');
    ids.add(rule.id);
    const clean = {id:rule.id, enabled:rule.enabled, strict:rule.strict, mode:rule.mode};
    if (rule.category !== undefined) {
      requireRule(categoryIds.has(rule.category) && rule.domains === undefined, 'Choose an existing website category.');
      clean.category = rule.category;
    } else {
      clean.domains = domains(rule.domains);
      requireRule(clean.domains.length, 'Enter at least one domain.');
      total += clean.domains.length;
      requireRule(total <= MAX_DOMAINS, 'Website Blocking supports 50,000 domains in total.');
    }
    if (rule.mode === 'schedule') {
      const {days, start, end} = rule;
      requireRule(typeof start === 'string' && typeof end === 'string' && time.test(start) &&
        time.test(end) && start !== end, 'Choose different start and end times.');
      requireRule(Array.isArray(days) && days.length && days.length <= 7 &&
        days.every(d => Number.isInteger(d) && d >= 0 && d < 7), 'Choose at least one start day.');
      Object.assign(clean, {days:[...new Set(days)].sort(), start, end});
    }
    return clean;
  });
  return {rules, allow};
}

// Match complete DNS labels, including subdomains. Large JSON lists are
// indexed once per policy and never scanned for each tab update.
export function matchesHostList(host, list) {
  if (!list.length) return false;
  if (!indexes.has(list)) indexes.set(list, new Set(list));
  const names = indexes.get(list);
  for (;;) {
    if (names.has(host)) return true;
    const dot = host.indexOf('.');
    if (dot < 0) return false;
    host = host.slice(dot + 1);
  }
}

function localTime(date, offset, value) {
  const [h, m] = value.split(':').map(Number);
  return +new Date(date.getFullYear(), date.getMonth(), date.getDate()+offset, h, m);
}

// A Friday 22:00–02:00 rule continues on Saturday. Compute local boundaries
// as calendar times rather than adding 24 hours through a DST transition.
export function windowFor(rule, now) {
  const date = new Date(now);
  for (let offset = -1; offset <= 7; offset++) {
    if (!rule.days.includes((date.getDay()+offset+7)%7)) continue;
    const start = localTime(date, offset, rule.start);
    const end = localTime(date, offset + Number(rule.end < rule.start), rule.end);
    if (end <= start || end <= now) continue;
    return start <= now ? {active:true, next:end} : {active:false, next:start};
  }
  return {active:false, next:Infinity};
}

export function nextSchedule(rules, now) {
  let next = Infinity;
  for (const rule of rules) {
    if (rule.enabled && rule.mode === 'schedule') next = Math.min(next, windowFor(rule, now).next);
  }
  return next;
}

export function activeUntil(rule, active, now) {
  if (!rule.enabled) return 0;
  if (rule.mode === 'always') return Infinity;
  if (rule.mode === 'focus') return active?.block && active.start <= now && active.until > now ? active.until : 0;
  const window = windowFor(rule, now);
  return window.active ? window.next : 0;
}

export function websiteMatch(state, host, now) {
  const {rules, allow} = state.blocking;
  if (!rules.length || matchesHostList(host, allow)) return null;
  let category, selected, focusId;
  const ids = [];
  let until = 0;
  for (const rule of rules) {
    const end = activeUntil(rule, state.focus.active, now);
    if (!end) continue;
    if (rule.category) {
      category ??= resolveCategoryId(host, state.domainCategories, new Set(state.categories.map(c=>c.id)));
      if (category !== rule.category) continue;
    } else if (!matchesHostList(host, rule.domains)) continue;
    ids.push(rule.id);
    if (rule.mode === 'focus') focusId = state.focus.active.id;
    if (!selected || (rule.strict && !selected.strict) ||
        (rule.strict === selected.strict && end > selected.end)) selected = {...rule, end};
    until = Math.max(until, end);
  }
  if (!selected) return null;
  // Do not expose the domain list to the redirect page.
  const {id, mode, strict} = selected;
  return {reason:'website', mode, strict, limitId:id, domain:host, count:ids.length,
    categoryName:state.categories.find(c=>c.id === selected.category)?.name || '',
    until:Number.isFinite(until) ? until : null,
    scope:JSON.stringify([state.blockRevision, ids, focusId])};
}

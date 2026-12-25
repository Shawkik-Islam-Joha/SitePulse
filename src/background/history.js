import { isLocalFile } from '../shared/local-files.js';
import { getDayKey, isDomainExcluded } from '../shared/utils.js';

// Store the rule and cumulative usage as they appeared at the last observation.
// A later reassignment must never change yesterday's category usage.
function currentRules(state, date) {
  const day = state.days[date];
  const labels = new Map(state.categories.map(c => [c.id, c.name]));
  return state.limits.map(l => ({
    id: l.id,
    type: l.type,
    target: l.target,
    limitMs: l.limitMs,
    enabled: l.enabled,
    strict: l.strict,
    warnPercent: l.warnPercent,
    daysOfWeek: Array.isArray(l.daysOfWeek) ? [...l.daysOfWeek] : [],
    ...(l.type === 'site' && isDomainExcluded(l.target, state.settings.excludedDomains)
      ? { excluded: true } : {}),
    label: l.type === 'site' ? l.target : labels.get(l.target),
    usedMs: (l.type === 'site' ? day?.sites?.[l.target]?.ms : day?.categories?.[l.target]) || 0
  }));
}

function sameRule(a, b) {
  return a.id === b.id && a.type === b.type && a.target === b.target &&
    a.limitMs === b.limitMs && a.enabled === b.enabled && a.strict === b.strict &&
    a.warnPercent === b.warnPercent && a.label === b.label && a.excluded === b.excluded &&
    a.daysOfWeek.join() === b.daysOfWeek.join();
}

export function recordRules(state, now, { edit = false, recategorized = false, priorUsage = false } = {}) {
  const date = getDayKey(now);
  const previous = state.limitHistory[date]?.at(-1);
  if (!previous && !edit && (!state.settings.trackingEnabled ||
      (!state.days[date] && !state.limits.length))) return;
  const rules = currentRules(state, date);
  const tracking = state.settings.trackingEnabled;
  if (previous && previous.tracking === tracking && previous.rules.length === rules.length &&
      rules.every((r, i) => sameRule(r, previous.rules[i]) &&
        (!recategorized || r.usedMs === previous.rules[i].usedMs))) {
    previous.rules = rules;
    return;
  }
  // Preserve local wall time even if the backup is read in a different time zone.
  const d = new Date(now);
  const time = [d.getHours(), d.getMinutes(), d.getSeconds()].map(n => String(n).padStart(2, '0')).join(':');
  const revision = { time, tracking, rules };
  if (!previous && priorUsage) revision.partial = true;
  (state.limitHistory[date] ??= []).push(revision);
}

export function forgetRuleHistory(state, host) {
  for (const [date, revisions] of Object.entries(state.limitHistory)) {
    const affected = Boolean(state.days[date]?.sites?.[host]);
    let removedRule = false;
    for (const revision of revisions) {
      const count = revision.rules.length;
      revision.rules = revision.rules.filter(r => r.type !== 'site' || r.target !== host);
      if (count !== revision.rules.length) removedRule = true;
      // We deliberately do not store per-host membership for past categories.
      // Hide totals that could still contain the forgotten site's activity.
      if (affected && !isLocalFile(host)) for (const r of revision.rules) if (r.type === 'category') r.usedMs = null;
    }
    const otherSites = Object.keys(state.days[date]?.sites || {}).some(d => d !== host);
    if ((affected || removedRule) && !otherSites && revisions.every(rev => !rev.rules.length)) {
      delete state.limitHistory[date];
    }
  }
}

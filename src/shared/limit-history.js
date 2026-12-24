import {
  el, formatDayLabel, formatDuration, getLimitUsedMs, isLimitActiveOnDate, parseDayKey
} from './utils.js';

const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function ruleCard(rule, date, tracking) {
  const schedule = rule.daysOfWeek?.length && rule.daysOfWeek.length < 7
    ? rule.daysOfWeek.map(i => weekdays[i]).join(', ') : 'Every day';
  const active = isLimitActiveOnDate(rule, parseDayKey(date));
  let status = 'Within limit';
  if (!tracking) status = 'Tracking off';
  else if (rule.excluded) status = 'Excluded';
  else if (!rule.enabled) status = 'Paused';
  else if (!active) status = 'Off schedule';
  else if (rule.usedMs === null) status = 'Usage unavailable';
  else if (rule.usedMs >= rule.limitMs) status = 'Limit reached';
  const usage = rule.usedMs === null ? '—' : formatDuration(rule.usedMs, 'full');
  return el('article', { className: 'history-rule' },
    el('strong', null, rule.label),
    el('span', { className: 'history-usage tabular' },
      usage + ' / ' + formatDuration(rule.limitMs, 'compact') + ' · ' + status),
    el('span', null, (rule.type === 'site' ? 'Website' : 'Category') + ' · ' + schedule),
    el('span', null, (rule.strict ? 'Strict' : 'Snooze allowed') +
      (rule.warnPercent ? ' · Warning at ' + rule.warnPercent + '%' : ' · No warning')));
}

// Both interfaces display the same read-only records. Historical limits never
// participate in blocking or notifications.
export function historyView(state, date) {
  const list = el('div', { className: 'rule-history' });
  const revisions = state.limitHistory[date];
  const day = state.days[date];
  list.append(el('strong', null, formatDayLabel(date, 'full')));
  if (!revisions?.length) {
    if (!day) {
      list.append(el('span', null, 'No records for this date.'));
      return list;
    }
    list.append(el('span', null, 'Estimate only. No rules were recorded for this date. These figures use current limits and category assignments.'));
    const ids = new Set(state.categories.map(c => c.id));
    for (const rule of state.limits) {
      const label = rule.type === 'site' ? rule.target : state.categories.find(c => c.id === rule.target)?.name;
      const usedMs = getLimitUsedMs(rule, day, state.domainCategories, ids);
      list.append(ruleCard({ ...rule, label, usedMs }, date, true));
    }
    return list;
  }
  const cards = el('div', { className: 'history-cards', 'aria-live': 'polite' });
  function display(index) {
    const { tracking, rules } = revisions[index];
    cards.replaceChildren();
    if (!rules.length) cards.append(el('span', null, 'No limits configured at this time.'));
    for (const rule of rules) cards.append(ruleCard(rule, date, tracking));
  }

  if (revisions[0].partial) {
    list.append(el('span', null, 'Partial history. Earlier usage is included, but the rules before the first record are unknown.'));
  }
  list.append(el('span', null, 'First recorded at ' + revisions[0].time +
    ' local time. Usage is the daily total at the end of each revision or the last check.'));
  if (revisions.length > 1) {
    const select = el('select', { className: 'm3-select m3-select-sm', 'aria-label': 'Limit revision' });
    for (let i = revisions.length - 1; i >= 0; i--) {
      const prefix = i === revisions.length - 1 ? 'Latest' : 'Revision ' + (i + 1);
      select.append(el('option', { value: String(i) }, prefix + ' · from ' + revisions[i].time));
    }
    select.addEventListener('change', () => display(Number(select.value)));
    list.append(select);
  }
  display(revisions.length - 1);
  list.append(cards);
  return list;
}

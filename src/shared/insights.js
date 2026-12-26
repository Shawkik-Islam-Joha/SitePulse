import { LOCAL_FILES } from './local-files.js';
import { addDays, aggregateRange, formatDuration, formatHourLabel, getDateRange, getDayKey } from './utils.js';

const minute = 60000;
const time = ms => formatDuration(ms, 'hm');

// Goals use the whole day, regardless of the dashboard's current search/filter.
export function goalUsage(day, settings) {
  const total = day?.totalMs || 0;
  return settings.includeFilesInGoal ? total : Math.max(0, total - (day?.categories?.[LOCAL_FILES.id] || 0));
}

function strongestChange(before, after, key) {
  const baseline = new Map(before.map(row => [row[key], row.ms]));
  let best = null;
  for (const row of after) {
    const prior = baseline.get(row[key]);
    // Exclude tiny denominators, newly seen items and trivial changes.
    if (!(prior >= 15 * minute) || !row.ms) continue;
    const delta = row.ms - prior;
    const size = Math.abs(delta);
    if (size < 15 * minute || size / prior < 0.15 || size <= (best?.size || 0)) continue;
    const up = delta > 0;
    best = {
      kind: key === 'domain' ? 'activity' : 'category',
      icon: up ? 'trend_up' : 'trend_down',
      title: row.name + (up ? ' up ' : ' down ') + Math.round(size * 100 / prior) + '%',
      detail: time(row.ms) + ' recorded, ' + time(size) + (up ? ' more' : ' less') + ' than the prior week.',
      size
    };
  }
  return best;
}

// Today's partial totals never compete with a completed day. Trends compare
// adjacent seven-day windows only when each date has usable observations.
export function smartInsights(state, today = getDayKey()) {
  const range = getDateRange('7d', addDays(today, -1));
  const usable = date => state.days[date]?.totalMs > 0 &&
    !state.limitHistory[date]?.some(revision => revision.partial || !revision.tracking);
  const observed = range.dayKeys.filter(date => state.days[date]?.totalMs > 0);
  const comparable = range.dayKeys.every(usable) && range.prevDayKeys.every(usable);
  const summary = { range, days: observed.length, comparable, items: [] };
  if (!observed.length) return summary;

  const agg = aggregateRange({
    daysMap: state.days, dayKeys: range.dayKeys,
    prevDayKeys: comparable ? range.prevDayKeys : [],
    categories: state.categories, domainCategories: state.domainCategories
  });
  const items = summary.items;
  if (comparable) {
    const site = strongestChange(agg.previous.siteList, agg.siteList, 'domain');
    const category = strongestChange(agg.previous.categoryList, agg.categoryList, 'id');
    if (site) items.push(site);
    if (category && category.size !== site?.size) items.push(category);
    items.sort((a, b) => b.size - a.size);
  }
  const night = agg.hourlyMs.slice(0, 5).reduce((sum, ms) => sum + ms, 0);
  if (night >= 30 * minute && night >= agg.totalMs * 0.1) {
    items.push({ kind: 'night', icon: 'moon', title: time(night) + ' after midnight',
      detail: Math.round(night * 100 / agg.totalMs) + '% of recorded time fell between midnight and 5 AM.' });
  }
  const days = observed.filter(date => usable(date) && goalUsage(state.days[date], state.settings) > 0);
  if (days.length >= 3) {
    const met = days.filter(date => goalUsage(state.days[date], state.settings) <= state.settings.dailyGoalMs);
    items.push({ kind: 'goal', icon: 'check_circle', title: met.length + ' of ' + days.length + ' days within goal',
      detail: 'Compared with your current ' + time(state.settings.dailyGoalMs) + ' daily goal' +
        (state.settings.includeFilesInGoal ? '.' : ' for websites only.') });
  }
  if (items.length < 2 && agg.peakHour.ms >= 10 * minute) {
    const hour = agg.peakHour.hour;
    items.push({ kind: 'peak', icon: 'clock', title: 'Busiest hour',
      detail: time(agg.peakHour.ms) + ' recorded from ' + formatHourLabel(hour) + ' to ' + formatHourLabel(hour + 1) + '.' });
  }
  const top = agg.categoryList[0];
  if (!items.length && top) {
    items.push({ kind: 'top', icon: 'category', title: top.name, detail: 'Your leading category with ' + time(top.ms) + ' recorded.' });
  }
  return summary;
}

import { RETENTION_OPTIONS } from '../shared/constants.js';
import { addDays, getDayKey } from '../shared/utils.js';

// Today counts as day one. Calendar arithmetic also works for 23- and 25-hour days.
export function cutoffFor(days, now) {
  if (!RETENTION_OPTIONS.includes(days)) throw new Error('Choose a supported retention period.');
  return days ? addDays(getDayKey(now), 1 - days) : '';
}

export function retentionDue(state, now) {
  return state.retention.days > 0 && state.retention.checkedOn !== getDayKey(now);
}

function plan(state, days, now) {
  const cutoff = cutoffFor(days, now);
  const dates = new Set([...Object.keys(state.days), ...Object.keys(state.limitHistory)]);
  const visits = state.recentSessions.filter(r => r.dayKey < cutoff);
  for (const visit of visits) dates.add(visit.dayKey);
  const expired = [...dates].filter(d => d < cutoff).sort();
  return {
    days,
    previous: state.retention.days,
    today: getDayKey(now),
    cutoff,
    dates: expired,
    sites: expired.reduce((n, d) => n + Object.keys(state.days[d]?.sites || {}).length, 0),
    revisions: expired.reduce((n, d) => n + (state.limitHistory[d]?.length || 0), 0),
    visits: visits.length
  };
}

// Only one pending review per profile. A new review supersedes any older open dialog.
// Session storage survives worker restarts and never travels with a JSON backup.
export async function previewRetention(state, days, now) {
  const review = plan(state, days, now);
  const token = crypto.randomUUID();
  await chrome.storage.session.set({ retentionReview: { token, at: now, review } });
  return { ok: true, token, ...review };
}

export async function cancelReview(token) {
  const { retentionReview } = await chrome.storage.session.get('retentionReview');
  if (retentionReview?.token === token) await chrome.storage.session.remove('retentionReview');
}

export function reviewExpired(pending, now) {
  return now < pending.at || now - pending.at > 600000 || pending.review.today !== getDayKey(now);
}

export async function approveRetention(state, msg, now) {
  const { retentionReview: pending } = await chrome.storage.session.get('retentionReview');
  const stale = 'The retention preview expired or changed. Review it again.';
  if (!pending || pending.token !== msg.token) throw new Error(stale);
  await chrome.storage.session.remove('retentionReview');
  const review = plan(state, pending.review.days, now);
  if (reviewExpired(pending, now) ||
      Object.keys(review).some(k => k === 'dates'
        ? review.dates.join() !== pending.review.dates.join()
        : review[k] !== pending.review[k])) throw new Error(stale);
  state.retention = { days: review.days, checkedOn: '' };
  return { removedDates: review.dates.length };
}

// Called only with the entire archive loaded. The worker commits the cleanup,
// retained session list and sweep marker together, so a failed write is retried.
export function sweep(state, now) {
  const cutoff = cutoffFor(state.retention.days, now);
  if (!cutoff) return;
  for (const map of [state.days, state.limitHistory]) {
    for (const date of Object.keys(map)) if (date < cutoff) delete map[date];
  }
  state.recentSessions = state.recentSessions.filter(r => r.dayKey >= cutoff);
  state.retention.checkedOn = getDayKey(now);
}

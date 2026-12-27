import { getDayKey, validDay } from './utils.js';

export const FOCUS_ALARM = 'sitepulse-focus';
export const MAX_MINUTES = 240;
const minute = 60000;
const natural = n => Number.isSafeInteger(n) && n >= 0;

export function readFocus(raw) {
  let active = null;
  const a = raw?.active;
  if (a && typeof a.id === 'string' && /^[a-z0-9-]{1,64}$/i.test(a.id) &&
      natural(a.start) && natural(a.until) && a.until <= 8640000000000000 &&
      a.until > a.start && a.until - a.start <= MAX_MINUTES * minute &&
      (a.until - a.start) % minute === 0 && typeof a.block === 'boolean') {
    active = { id:a.id, start:a.start, until:a.until, block:a.block };
  }
  const d = raw?.today;
  const today = d && validDay(d.date) && natural(d.count) && natural(d.minutes)
    ? { date:d.date, count:d.count, minutes:d.minutes } : null;
  return { active, today };
}

// Count only finished timers on their local finish date. No browsing events,
// intervening sleep time estimates or long-term focus log are needed.
export function settleFocus(focus, now) {
  const today = getDayKey(now);
  if (focus.today && focus.today.date !== today) focus.today = null;
  const a = focus.active;
  if (!a) return null;
  if (now < a.start) {
    focus.active = null; // A clock rollback cannot extend a session.
    return null;
  }
  if (now < a.until) return null;
  focus.active = null;
  if (getDayKey(a.until) === today) {
    const stats = focus.today ??= {date:today, count:0, minutes:0};
    stats.count++;
    stats.minutes += (a.until - a.start) / minute;
  }
  return a;
}

export function startFocus(focus, minutes, block, now) {
  if (focus.active) throw new Error('A focus session is already running.');
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > MAX_MINUTES ||
      typeof block !== 'boolean') throw new Error('Choose 1 to 240 whole minutes.');
  focus.active = {id:crypto.randomUUID(), start:now, until:now + minutes * minute, block};
}

export function focusTime(ms) {
  const seconds = Math.ceil(Math.max(0, ms) / 1000);
  const pad = n => String(n).padStart(2, '0');
  return pad(Math.floor(seconds / 60)) + ':' + pad(seconds % 60);
}

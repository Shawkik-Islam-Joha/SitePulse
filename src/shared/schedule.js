import { addDays, getDayKey, validDay } from './utils.js';

export const PAUSE_ALARM = 'sitepulse-resume';
export const PAUSE_OPTIONS = [
  ['5', '5 minutes'], ['15', '15 minutes'], ['30', '30 minutes'],
  ['60', '1 hour'], ['tomorrow', 'Until midnight'], ['off', 'Until I turn it back on']
];

export function pauseDeadline(option, now) {
  if (!PAUSE_OPTIONS.some(([key]) => key === option)) throw new Error('Choose a pause duration.');
  if (option === 'off') return 0;
  if (option === 'tomorrow') {
    const midnight = new Date(now);
    return midnight.setHours(24, 0, 0, 0);
  }
  return now + Number(option) * 60000;
}

// Corrupt or incomplete timer metadata must never turn tracking on.
export function readPause(value) {
  const { startedAt, until } = value || {};
  return Number.isSafeInteger(startedAt) && startedAt > 0 && Number.isSafeInteger(until) &&
    until > startedAt && until - startedAt <= 26 * 3600000 ? { startedAt, until } : null;
}

export function readReminder(value) {
  const date = key => validDay(value?.[key]) ? value[key] : '';
  return { nextOn: date('nextOn'), requestedOn: date('requestedOn'), notifiedOn: date('notifiedOn') };
}

export function reminderDue(reminder, today = getDayKey()) {
  return Boolean(reminder?.nextOn && reminder.nextOn <= today);
}

export function updateReminder(reminder, action, today) {
  const next = { ...reminder, notifiedOn: '' };
  switch (action) {
    case 'on':
      next.nextOn = addDays(reminder.requestedOn || today, 30);
      break;
    case 'off':
      next.nextOn = '';
      break;
    case 'later':
      if (!reminderDue(reminder, today)) throw new Error('This reminder has already changed.');
      next.nextOn = addDays(today, 7);
      break;
    case 'export':
      next.requestedOn = today;
      if (reminder.nextOn) next.nextOn = addDays(today, 30);
      break;
    default:
      throw new Error('Unknown backup reminder action.');
  }
  return next;
}

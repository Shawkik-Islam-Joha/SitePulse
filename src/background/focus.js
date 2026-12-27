import { FOCUS_ALARM } from '../shared/focus.js';
import { SCHEDULE_ALARM, nextSchedule } from '../shared/blocking.js';

async function setWake(name, when) {
  const previous = await chrome.alarms.get(name);
  if (!Number.isFinite(when)) {
    if (previous) await chrome.alarms.clear(name);
  } else if (previous?.scheduledTime !== when) {
    await chrome.alarms.create(name, {when});
  }
}

// The heartbeat also evaluates saved times, even if an alarm was delayed.
// Only arm timers for policies that have been committed successfully.
export async function syncWakes(state, now) {
  const result = await Promise.allSettled([
    setWake(FOCUS_ALARM, state.focus.active?.until),
    setWake(SCHEDULE_ALARM, nextSchedule(state.blocking.rules, now))
  ]);
  return result.every(r => r.status === 'fulfilled');
}

export async function notifyFocus(finished, now) {
  if (now - finished.until > 5 * 60000) return;
  try {
    if (await chrome.notifications.getPermissionLevel() !== 'granted') return;
    const minutes = (finished.until - finished.start) / 60000;
    await chrome.notifications.create('sitepulse-focus-' + finished.id, {
      type:'basic', iconUrl:chrome.runtime.getURL('icons/icon128.png'),
      title:'Focus session complete', message:'You finished a ' + minutes + '-minute session. Time for a break.'
    });
  } catch {
    // Focus totals have already been saved. Never replay an undelivered notice.
  }
}

import { changeTracking } from '../shared/pause-control.js';
import { sendBgMessage } from '../shared/storage.js';

const start = document.querySelector('#start');
const stop = document.querySelector('#stop');
const status = document.querySelector('#status');
const error = document.querySelector('#error');
let saving = false;
let tracking = false;

function show({settings, paused}) {
  const enabled = settings?.trackingEnabled === true;
  tracking = enabled;
  status.textContent = enabled
    ? 'Tracking is on. Change your choice at any time.'
    : paused?.until ? 'Tracking is paused until ' + new Date(paused.until).toLocaleString() + '. Choose Keep tracking off to cancel the timer.'
    : 'Tracking is off. Closing this page leaves it off.';
  start.textContent = enabled ? 'Keep tracking on' : 'Enable tracking';
  stop.textContent = enabled ? 'Pause tracking' : 'Keep tracking off';
  start.disabled = stop.disabled = saving;
}

async function choose(enabled) {
  if (saving) return;
  // Declining at first run is immediate and must never schedule tracking.
  if (!enabled && tracking) {
    try {
      if (await changeTracking(false)) location.replace('../dashboard/dashboard.html#overview');
    } catch (err) {
      error.textContent = err.message;
    }
    return;
  }
  saving = true;
  start.disabled = stop.disabled = true;
  error.textContent = '';
  const result = await sendBgMessage({ type: 'TOGGLE_TRACKING', enabled });
  if (result.ok && result.enabled === enabled) {
    location.replace('../dashboard/dashboard.html#overview');
    return;
  }
  saving = false;
  start.disabled = stop.disabled = false;
  error.textContent = result.error || 'Could not save your choice. Please try again.';
}

start.addEventListener('click', () => choose(true));
stop.addEventListener('click', () => choose(false));
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && (changes.settings || changes.paused)) void load();
});
async function load() {
  try {
    show(await chrome.storage.local.get(['settings', 'paused']));
  } catch {
    status.textContent = 'Unable to read settings. Reload this page to retry.';
  }
}
await load();

import { sendBgMessage } from '../shared/storage.js';

const start = document.querySelector('#start');
const stop = document.querySelector('#stop');
const status = document.querySelector('#status');
const error = document.querySelector('#error');
let saving = false;

function show(settings) {
  const enabled = settings?.trackingEnabled === true;
  status.textContent = enabled
    ? 'Tracking is on. Change your choice at any time.'
    : 'Tracking is off. Closing this page leaves it off.';
  start.textContent = enabled ? 'Keep tracking on' : 'Enable tracking';
  stop.textContent = enabled ? 'Pause tracking' : 'Keep tracking off';
  start.disabled = stop.disabled = saving;
}

async function choose(enabled) {
  if (saving) return;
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
  if (area === 'local' && changes.settings) show(changes.settings.newValue);
});
try {
  show((await chrome.storage.local.get('settings')).settings);
} catch {
  status.textContent = 'Unable to read settings. Reload this page to retry.';
}

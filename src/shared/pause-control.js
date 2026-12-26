import { PAUSE_OPTIONS } from './schedule.js';
import { endPause, pauseTracking, sendBgMessage } from './storage.js';
import { el, showFailure } from './utils.js';

// Keep the native selector mounted through storage updates so the keyboard
// selection is not interrupted by a checkpoint in a different tab.
export function pauseControl(root, refresh) {
  const menu = el('select', {
    className: 'm3-select m3-select-sm', 'aria-label': 'Pause tracking',
    title: 'Pause tracking and limit enforcement'
  }, el('option', { value: '', disabled: true, selected: true }, 'Pause for…'),
  ...PAUSE_OPTIONS.map(([key, label]) => el('option', { value: key }, label)));

  const countdown = el('span', { className: 'tabular', role: 'timer' });
  const resume = el('button', {
    className: 'm3-btn m3-btn-tonal m3-btn-sm',
    onClick: () => change(() => endPause(deadline, true))
  }, 'Resume now');
  const stop = el('button', {
    className: 'm3-btn m3-btn-text m3-btn-sm',
    title: 'Cancel automatic resumption and stay paused',
    onClick: () => change(() => endPause(deadline, false))
  }, 'Stay paused');
  const timer = el('div', { className: 'pause-timer' }, countdown, resume, stop);
  root.append(menu, timer);

  async function change(action) {
    menu.disabled = resume.disabled = stop.disabled = true;
    try {
      await action();
      await refresh();
    } catch (error) {
      showFailure(error);
    } finally {
      menu.disabled = resume.disabled = stop.disabled = false;
    }
  }
  menu.addEventListener('change', () => {
    const option = menu.value;
    menu.value = '';
    if (option) void change(() => pauseTracking(option));
  });

  let deadline = 0;
  let interval;
  function tick() {
    const seconds = Math.ceil((deadline - Date.now()) / 1000);
    if (seconds <= 0) {
      clearInterval(interval);
      countdown.textContent = 'Checking timer…';
      // Only the worker can resume a saved pause. A stale page cannot opt in.
      void sendBgMessage({ type: 'FLUSH_NOW' }).then(reply => {
        if (!reply.ok) showFailure(new Error(reply.error));
        else return refresh();
      });
      return;
    }
    const minutes = Math.floor(seconds / 60);
    const h = Math.floor(minutes / 60);
    const pad = n => String(n).padStart(2, '0');
    countdown.textContent = 'Paused · ' + (h ? h + ':' : '') + pad(minutes % 60) + ':' + pad(seconds % 60);
  }
  return state => {
    const until = state.paused?.until || 0;
    root.classList.toggle('hidden', !until && !state.settings.trackingEnabled);
    menu.classList.toggle('hidden', Boolean(until));
    timer.classList.toggle('hidden', !until);
    if (deadline === until) return;
    clearInterval(interval);
    deadline = until;
    if (until) {
      countdown.title = 'Resumes ' + new Date(until).toLocaleString();
      interval = setInterval(tick, 1000);
      tick();
    }
  };
}

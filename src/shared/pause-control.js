import { PAUSE_OPTIONS } from './schedule.js';
import { createIcon } from './icons.js';
import { endPause, onStorageChanged, pauseTracking, sendBgMessage, updateSettings } from './storage.js';
import { el, showFailure } from './utils.js';

// The switch stays on until a duration is chosen. Native modality keeps focus
// in the prompt even if a background checkpoint redraws the view underneath.
function choosePause() {
  if (document.querySelector('.pause-dialog')) return Promise.resolve(null);
  return new Promise(resolve => {
    const cancel = el('button', {
      type: 'button', className: 'pause-dismiss', autofocus: true, onClick: () => finish(null)
    }, 'Cancel');
    const dialog = el('dialog', {
      className: 'pause-dialog', 'aria-labelledby': 'pause-title', 'aria-describedby': 'pause-description'
    },
      el('div', { className: 'pause-heading' },
        el('span', { className: 'pause-symbol', 'aria-hidden': 'true' }, createIcon('pause', 20)),
        el('h2', { id: 'pause-title' }, 'Pause tracking?')),
      el('p', { id: 'pause-description' }, 'How long should SitePulse pause tracking and usage limits? Focus timers and website blocks continue.'),
      el('div', { className: 'pause-choices' }, ...PAUSE_OPTIONS.map(([key, label]) =>
        el('button', {
          type: 'button', className: 'pause-option', dataset: { duration: key },
          onClick: () => finish(key)
        }, label))),
      cancel);

    function finish(option) {
      if (!dialog.open) return;
      unsubscribe();
      window.removeEventListener('hashchange', dismiss);
      dialog.close();
      dialog.remove();
      resolve(option);
    }
    const dismiss = () => finish(null);
    dialog.addEventListener('cancel', event => {
      event.preventDefault();
      dismiss();
    });
    dialog.addEventListener('click', event => {
      if (event.target !== dialog) return;
      const box = dialog.getBoundingClientRect();
      if (event.clientX < box.left || event.clientX > box.right ||
          event.clientY < box.top || event.clientY > box.bottom) dismiss();
    });
    document.body.appendChild(dialog);
    try {
      dialog.showModal();
    } catch (error) {
      dialog.remove();
      throw error;
    }
    // If another window has already paused, discard this outdated choice.
    const unsubscribe = onStorageChanged(changes => {
      if (changes.settings && !changes.settings.newValue?.trackingEnabled) dismiss();
    });
    window.addEventListener('hashchange', dismiss);
  });
}

export async function changeTracking(enabled, paused) {
  if (!enabled) {
    const option = await choosePause();
    if (!option) return false;
    await pauseTracking(option);
  } else if (paused) {
    await endPause(paused.until, true);
  } else {
    await updateSettings({ trackingEnabled: true });
  }
  return true;
}

export function bindTrackingSwitch(button, readState, refresh) {
  let busy = false;
  button.addEventListener('click', async () => {
    const state = readState();
    if (!state || busy) return;
    const enabled = !state.settings.trackingEnabled;
    busy = true;
    try {
      if (await changeTracking(enabled, state.paused)) await refresh(enabled);
    } catch (error) {
      showFailure(error);
    } finally {
      busy = false;
    }
  });
}

export function pauseControl(root, refresh) {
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
  root.append(el('div', { className: 'pause-timer' }, countdown, resume, stop));

  async function change(action) {
    resume.disabled = stop.disabled = true;
    try {
      await action();
      await refresh();
    } catch (error) {
      showFailure(error);
    } finally {
      resume.disabled = stop.disabled = false;
    }
  }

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
    root.classList.toggle('hidden', !until);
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

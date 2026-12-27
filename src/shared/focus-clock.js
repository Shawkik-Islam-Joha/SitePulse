import { focusTime } from './focus.js';
import { sendBgMessage } from './storage.js';
import { showFailure } from './utils.js';

// One clock per page. Replace the rendered nodes freely without leaving
// intervals behind or writing once a second to extension storage.
export function watchFocus() {
  let pending = false;
  let retryAfter = 0;
  function tick() {
    const now = Date.now();
    let expired = false;
    for (const clock of document.querySelectorAll('[data-focus-until]')) {
      const left = Number(clock.dataset.focusUntil) - now;
      const text = focusTime(left);
      if (clock.textContent !== text) clock.textContent = text;
      if (clock.dataset.duration) {
        clock.closest('.focus-dial').style.setProperty('--remaining',
          Math.min(100, Math.max(0, left / Number(clock.dataset.duration) * 100)) + '%');
      }
      expired ||= left <= 0;
    }
    if (!expired || pending || now < retryAfter) return;
    pending = true;
    void sendBgMessage({type:'FLUSH_NOW'}).then(reply => {
      pending = false;
      retryAfter = Date.now() + 5000;
      if (!reply.ok) showFailure(new Error(reply.error));
    });
  }
  window.setInterval(tick, 1000);
  document.addEventListener('visibilitychange', tick);
}

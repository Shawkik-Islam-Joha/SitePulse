import { createBrandMark, createIcon, createSiteAvatar } from '../shared/icons.js';
import { getDayState, sendBgMessage } from '../shared/storage.js';
import { applyTheme } from '../shared/theme.js';
import { el, formatDuration, getDayKey, getFriendlyName, normalizeUrl } from '../shared/utils.js';
const byId = id => document.getElementById(id);
const token = location.hash.slice(1);
const action = byId('snoozeBtn');
const title = byId('blockedTitle');
const subtitle = byId('blockedSubtitle');
let busy = false;
function unavailable() {
  title.textContent = 'This pause page has expired';
  subtitle.textContent = 'Reopen the website to check today’s limit. You can also review your limits in SitePulse.';
  document.querySelector('.blocked-stats').style.display = 'none';
  action.classList.add('hidden');
}

async function init() {
  byId('brandMark').appendChild(createBrandMark(26));
  byId('openDashboardBtn').onclick = () => location.replace(chrome.runtime.getURL('src/dashboard/dashboard.html#overview'));
  byId('manageLimitsBtn').onclick = () => location.replace(chrome.runtime.getURL('src/dashboard/dashboard.html#limits'));
  const state = await getDayState([getDayKey()]);
  applyTheme(state.settings);
  const info = await sendBgMessage({
    type: 'GET_BLOCK',
    token
  });
  if (!info.ok) return unavailable();
  const {
    domain,
    reason,
    strict,
    expired
  } = info;
  const name = getFriendlyName(domain);
  byId('siteBadge').replaceChildren(createSiteAvatar(domain, '', name, 56), el('span', {
    className: 'blocked-domain-name'
  }, domain));
  if (expired) {
    title.textContent = 'You can return to ' + name;
    subtitle.textContent = 'This limit is no longer active.';
    document.querySelector('.blocked-stats').style.display = 'none';
    action.textContent = 'Return to website';
  } else {
    title.textContent = info.name + ' limit reached';
    subtitle.textContent = 'You’ve used today’s allowance. Your time resets at local midnight.';
    byId('reasonTag').textContent = reason === 'category' ? 'Category limit' : 'Daily site limit';
    byId('usedLabel').textContent = formatDuration(info.usedMs, 'full');
    byId('limitLabel').textContent = 'Limit ' + formatDuration(info.limitMs, 'compact');
  }
  if (strict) {
    const note = byId('strictNote');
    note.classList.remove('hidden');
    note.append(createIcon('lock', 15), 'Strict mode is active. Snooze is unavailable.');
    return;
  }
  action.classList.remove('hidden');
  action.onclick = async () => {
    if (busy) return;
    busy = true;
    action.disabled = true;
    const reply = await sendBgMessage({
      type: expired ? 'RETURN_TO_SITE' : 'SNOOZE_LIMIT',
      token
    });
    if (reply.ok && normalizeUrl(reply.target).domain === domain) {
      location.replace(reply.target);
      return;
    }
    subtitle.textContent = reply.error || 'Could not resume. Reload and try again.';
    busy = false;
    action.disabled = false;
  };
}
void init().catch(unavailable);

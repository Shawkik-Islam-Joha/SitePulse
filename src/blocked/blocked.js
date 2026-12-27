import { createBrandMark, createIcon, createSiteAvatar } from '../shared/icons.js';
import { getDayState, onStorageChanged, sendBgMessage } from '../shared/storage.js';
import { applyTheme } from '../shared/theme.js';
import { el, formatDuration, getDayKey, getFriendlyName, normalizeUrl } from '../shared/utils.js';

const byId = id => document.getElementById(id);
const token = location.hash.slice(1);
const action = byId('snoozeBtn');
const title = byId('blockedTitle');
const subtitle = byId('blockedSubtitle');
const manage = byId('manageLimitsBtn');
const note = byId('strictNote');
const stats = document.querySelector('.blocked-stats');
const dashboard = route => chrome.tabs.create({url:chrome.runtime.getURL('src/dashboard/dashboard.html#' + route)});
let busy = false;
let request = 0;
let wake;

function unavailable() {
  title.textContent = 'This pause page has expired';
  subtitle.textContent = 'Reopen the website to check the current rules. You can also review them in SitePulse.';
  stats.style.display = 'none';
  note.classList.add('hidden');
  action.classList.add('hidden');
}

function explain(info) {
  const reasons = {focus:'Focus Mode is active', schedule:'Scheduled website block', always:'Website blocked'};
  title.textContent = reasons[info.mode];
  const group = info.categoryName ? 'Category · ' + info.categoryName + '. ' : '';
  const count = info.count > 1 ? info.count + ' blocking rules apply. ' : '';
  const when = info.until
    ? 'Blocked until ' + new Date(info.until).toLocaleString([], {
        weekday:'short',hour:'numeric',minute:'2-digit'
      }) + ' local time.'
    : 'An always-on rule applies. Edit the rule or add an exception to restore access.';
  subtitle.textContent = group + count + when;
}

async function refresh() {
  if (busy) return;
  const ticket = ++request;
  const info = await sendBgMessage({type:'GET_BLOCK', token});
  if (ticket !== request || busy) return;
  clearTimeout(wake);
  if (!info.ok) return unavailable();
  const {domain, reason, strict, expired, originOnly} = info;
  const web = reason === 'website';
  const name = getFriendlyName(domain);
  byId('siteBadge').replaceChildren(createSiteAvatar(domain, '', name, 56),
    el('span', {className:'blocked-domain-name'}, domain));
  manage.textContent = web || (expired && originOnly) ? 'Manage blocks' : 'Manage Limits';
  manage.onclick = () => dashboard(web || (expired && originOnly) ? 'blocking' : 'limits');
  const main = byId('openDashboardBtn');
  main.textContent = info.mode === 'focus' ? 'Open Focus Mode' : 'Open Dashboard';
  main.onclick = () => dashboard(info.mode === 'focus' ? 'focus' : 'overview');
  stats.style.display = expired || web ? 'none' : '';
  if (expired) {
    title.textContent = 'You can return to ' + name;
    subtitle.textContent = 'This restriction is no longer active.';
    action.textContent = originOnly ? 'Open site homepage' : 'Return to website';
  } else if (web) {
    explain(info);
    action.textContent = 'Allow 5 minutes';
    if (info.until) wake = setTimeout(refresh, Math.max(250, info.until - Date.now() + 100));
  } else {
    title.textContent = info.name + ' limit reached';
    subtitle.textContent = 'You’ve used today’s allowance. Your time resets at local midnight.';
    byId('reasonTag').textContent = reason === 'category' ? 'Category limit' : 'Daily site limit';
    byId('usedLabel').textContent = formatDuration(info.usedMs, 'full');
    byId('limitLabel').textContent = 'Limit ' + formatDuration(info.limitMs, 'compact');
    action.textContent = 'Allow 5 more minutes';
  }
  document.title = (expired ? 'Site available' : web ? 'Website blocked' : 'Limit reached') + ' · SitePulse';
  const restriction = info.concurrent ? 'A daily limit also applies. Snooze is unavailable.' :
    strict ? 'Strict mode is active. Snooze is unavailable.' :
    info.changed ? 'The rules changed. Reopen the site to check again.' : '';
  note.classList.toggle('hidden', !restriction);
  action.classList.toggle('hidden', Boolean(restriction));
  if (restriction) {
    note.replaceChildren(createIcon('lock',15), restriction);
    return;
  }
  if (originOnly) subtitle.textContent += ' Returning opens the site homepage.';
  action.onclick = async () => {
    if (busy) return;
    busy = true;
    action.disabled = true;
    const reply = await sendBgMessage({type:expired ? 'RETURN_TO_SITE' : 'SNOOZE_LIMIT', token});
    if (reply.ok && normalizeUrl(reply.target).domain === domain) {
      location.replace(reply.target);
      return;
    }
    busy = false;
    action.disabled = false;
    subtitle.textContent = reply.error || 'Could not resume. Reload and try again.';
  };
}

async function init() {
  byId('brandMark').appendChild(createBrandMark(26));
  byId('openDashboardBtn').onclick = () => dashboard('overview');
  manage.onclick = () => dashboard('blocking');
  const state = await getDayState([getDayKey()]);
  applyTheme(state.settings);
  onStorageChanged(changes => {
    if (changes.settings?.newValue) applyTheme(changes.settings.newValue);
    if (['blockRevision','focus','settings','limits','domainCategories','categories','snoozes'].some(k=>changes[k])) {
      void refresh();
    }
  });
  window.addEventListener('focus', refresh);
  await refresh();
}
void init().catch(unavailable);

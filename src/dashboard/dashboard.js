import { renderFocusView } from './views/focus.js';
import { renderBlockingView } from './views/blocking.js';
import { watchFocus } from '../shared/focus-clock.js';
import { focusTime } from '../shared/focus.js';
import { FILE_KEYS } from '../shared/local-files.js';
import { bindTrackingSwitch, pauseControl } from '../shared/pause-control.js';
import { createBrandMark, createIcon } from '../shared/icons.js';
import { dismissRecap, getState, onStorageChanged, sendBgMessage } from '../shared/storage.js';
import { applyTheme, getActiveScheme } from '../shared/theme.js';
import { disposeCharts } from '../shared/charts.js';
import { clearEl, el, getFriendlyName, installErrorFeedback, showFailure, getDayKey, recapYear } from '../shared/utils.js';
import { renderCategoriesView } from './views/categories.js';
import { renderDiagnosticsView } from './views/diagnostics.js';
import { renderLimitsView } from './views/limits.js';
import { renderOverviewView } from './views/overview.js';
import { renderRecapView } from './views/recap.js';
import { renderSettingsView } from './views/settings.js';

const NAV_ITEMS = [
  { id: 'overview', label: 'Dashboard', icon: 'dashboard' },
  { id: 'focus', label: 'Focus Mode', icon: 'timer' },
  { id: 'blocking', label: 'Website Blocking', icon: 'shield' },
  { id: 'limits', label: 'Usage Limits', icon: 'speed' },
  { id: 'categories', label: 'Categories', icon: 'category' },
  { id: 'recap', label: 'Recap', icon: 'sparkles' },
  { id: 'diagnostics', label: 'Fix Problems', icon: 'health', dangerAccent: true },
];

let state = null;
let currentRoute = 'overview';
let routeParams = new URLSearchParams();
let renderToken=0;
let refreshedDay=getDayKey();
let readToken=0;

const dom = {
  brandMark: document.getElementById('sidebarBrandMark'),
  trackingToggle: document.getElementById('sidebarTrackingToggle'),
  recapPromo: document.getElementById('recapPromo'),
  dismissRecapBtn: document.getElementById('dismissRecapBtn'),
  recapPromoBtn: document.getElementById('recapPromoBtn'),
  recapPromoIcon: document.getElementById('recapPromoIcon'),
  recapPromoTitle: document.getElementById('recapPromoTitle'),
  nav: document.getElementById('sidebarNav'),
  liveStatus: document.getElementById('sidebarLiveStatus'),
  settingsBtn: document.getElementById('sidebarSettingsBtn'),
  viewContainer: document.getElementById('viewContainer'),
  modalRoot: document.getElementById('modalRoot'),
  snackbarContainer: document.getElementById('snackbarContainer'),
};

function parseHash() {
  const raw = (window.location.hash || '#overview').slice(1);
  const [routePart, queryPart] = raw.split('?');
  const valid = [...NAV_ITEMS.map(item => item.id), 'settings'];
  const route = valid.includes(routePart) ? routePart : 'overview';
  return { route, params: new URLSearchParams(queryPart || '') };
}

export function navigate(route, paramsObj = null) {
  const qs = paramsObj ? new URLSearchParams(paramsObj).toString() : '';
  const target = `#${route}${qs ? `?${qs}` : ''}`;
  if (window.location.hash === target) {
    handleRouteChange();
  } else {
    window.location.hash = target;
  }
}

export function showToast(message) {
  const node = el('div', { className: 'snackbar' }, createIcon('check_circle', 17), message);
  dom.snackbarContainer.appendChild(node);
  setTimeout(() => {
    node.style.opacity = '0';
    node.style.transition = 'opacity 180ms ease';
    setTimeout(() => node.remove(), 200);
  }, 2800);
}

export function openModal({ title, body, footer = null, wide = false, onClose = null }) {
  closeModal();
  const trigger=document.activeElement;
  const close=()=>closeModal();

  const backdrop = el(
    'div',
    {
      className: 'modal-backdrop',
      onClick: (e) => {
        if (e.target === backdrop) close();
      },
    },
    el(
      'div',
      { className: `modal-dialog${wide ? ' modal-dialog-wide' : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-labelledby':'modal-title', tabindex:-1 },
      el(
        'div',
        { className: 'modal-header' },
        el('h2', { className: 'modal-title',id:'modal-title' }, title),
        el('button', { className: 'm3-icon-btn m3-icon-btn-sm', 'aria-label': 'Close', onClick: close }, createIcon('close', 20))
      ),
      el('div', { className: 'modal-body' }, body),
      footer ? el('div', { className: 'modal-footer' }, footer) : null
    )
  );

  dom.modalRoot.appendChild(backdrop);

  const shell=document.querySelector('.app-shell');
  shell.inert=true;
  const focusable=()=>[...backdrop.querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex="0"]')]
    .filter(node=>node.getClientRects().length);
  const onKey=e=>{
    if (e.key==='Escape') {e.preventDefault();close();return}
    if (e.key!=='Tab') return;
    const nodes=focusable();
    const first=nodes[0],last=nodes.at(-1);
    if (e.shiftKey && document.activeElement===first) {e.preventDefault();last?.focus()}
    else if (!e.shiftKey && document.activeElement===last) {e.preventDefault();first?.focus()}
  };
  document.addEventListener('keydown',onKey);
  backdrop._escCleanup=()=>{
    document.removeEventListener('keydown',onKey);
    shell.inert=false;
    if (trigger?.isConnected) trigger.focus();
    else dom.viewContainer.focus();
    onClose?.();
  };
  (backdrop.querySelector('input:not([type=file]),select') || focusable()[0] || backdrop.querySelector('[role=dialog]')).focus();

  return { close };
}

export function closeModal() {
  const existing = dom.modalRoot.querySelector('.modal-backdrop');
  if (existing && existing._escCleanup) existing._escCleanup();
  disposeCharts(dom.modalRoot);
  clearEl(dom.modalRoot);
}

export function confirmDialog({ title, message, content, confirmLabel = 'Confirm', danger = false }) {
  return new Promise((resolve) => {
    let resolved = false;
    const finish = (val) => {
      if (resolved) return;
      resolved = true;
      closeModal();
      resolve(val);
    };
    openModal({
      title,
      body: content ?? el('p', { style: { margin: '0', fontSize: '14px', lineHeight: '1.5', color: 'var(--md-sys-color-on-surface-variant)' } }, message),
      footer: [
        el('button', { className: 'm3-btn m3-btn-text', onClick: () => finish(false) }, 'Cancel'),
        el('button', { className: `m3-btn ${danger ? 'm3-btn-danger' : 'm3-btn-filled'}`, onClick: () => finish(true) }, confirmLabel),
      ],
      onClose: () => {
        if (!resolved) {
          resolved = true;
          resolve(false);
        }
      },
    });
  });
}

function updateRecapBanner() {
  const now = new Date();
  const year = recapYear(now);
  const hidden = !state || year === null || state.dismissedRecapYear === year;
  const hadFocus = [dom.dismissRecapBtn, dom.recapPromoBtn].includes(document.activeElement);
  dom.recapPromo.hidden = hidden;
  if (hidden) {
    if (hadFocus) dom.recapNav.focus();
    return;
  }
  const title = (now.getMonth() === 0 ? 'Revisit your ' : 'Check out your ') + year + ' recap';
  if (dom.recapPromoTitle.textContent !== title) dom.recapPromoTitle.textContent = title;
  dom.recapPromo.dataset.year = String(year);
}

// Recheck local time on midnight and on return from sleep or a suspended tab.
function watchRecapSeason() {
  let timer;
  function refresh() {
    window.clearTimeout(timer);
    updateRecapBanner();
    const now = new Date();
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    timer = window.setTimeout(refresh, midnight - now + 50);
  }
  window.addEventListener('focus', refresh);
  window.addEventListener('pageshow', refresh);
  document.addEventListener('visibilitychange', refresh);
  refresh();
}

function buildSidebarChrome() {
  document.addEventListener('click',()=>{
    dom.viewContainer.querySelector('.dropdown-menu')?.classList.add('hidden');
  });
  dom.brandMark.appendChild(createBrandMark(32));
  dom.recapPromoIcon.appendChild(createIcon('sparkles', 19));
  dom.dismissRecapBtn.appendChild(createIcon('close', 17));
  dom.recapPromoBtn.addEventListener('click', () => {
    updateRecapBanner();
    if (!dom.recapPromo.hidden) navigate('recap', { year: dom.recapPromo.dataset.year });
  });
  dom.dismissRecapBtn.addEventListener('click', async () => {
    if (dom.recapPromo.hidden || dom.dismissRecapBtn.getAttribute('aria-busy') === 'true') return;
    const year = Number(dom.recapPromo.dataset.year);
    dom.dismissRecapBtn.setAttribute('aria-busy', 'true');
    try {
      await dismissRecap(year);
      state.dismissedRecapYear = year;
      updateRecapBanner();
      showToast('Banner hidden. You can still open Recap from the sidebar.');
    } catch (error) {
      updateRecapBanner();
      showFailure(error);
    } finally {
      dom.dismissRecapBtn.removeAttribute('aria-busy');
    }
  });

  clearEl(dom.nav);
  for (const item of NAV_ITEMS) {
    const btn = el(
      'button',
      {
        type: 'button',
        className: `m3-nav-item${item.dangerAccent ? ' danger-accent' : ''}`,
        dataset: { route: item.id },
        onClick: () => navigate(item.id),
      },
      createIcon(item.icon, 20),
      el('span', null, item.label)
    );
    if (item.id === 'focus') {
      dom.focusBadge = el('span', {className:'m3-nav-badge tabular hidden', 'aria-hidden':'true'});
      btn.appendChild(dom.focusBadge);
    }
    if (item.id === 'recap') dom.recapNav = btn;
    dom.nav.appendChild(btn);
  }

  clearEl(dom.settingsBtn);
  dom.settingsBtn.appendChild(createIcon('settings', 20));
  dom.settingsBtn.appendChild(el('span', null, 'Settings'));
  dom.settingsBtn.dataset.route = 'settings';
  dom.settingsBtn.addEventListener('click', () => navigate('settings'));

  bindTrackingSwitch(dom.trackingToggle, () => state, async enabled => {
    showToast(enabled ? 'Tracking resumed' : 'Tracking paused');
    await refreshStateAndView(false);
  });
}

function updateActiveNav() {
  dom.nav.querySelectorAll('.m3-nav-item').forEach((btn) => {
    if (btn.dataset.route===currentRoute) btn.setAttribute('aria-current','page');
    else btn.removeAttribute('aria-current');
    btn.classList.toggle('active', btn.dataset.route === currentRoute);
  });
  if (currentRoute==='settings') dom.settingsBtn.setAttribute('aria-current','page');
  else dom.settingsBtn.removeAttribute('aria-current');
  dom.settingsBtn.classList.toggle('active', currentRoute === 'settings');
}

const showPause = pauseControl(document.getElementById('pauseControl'), () => refreshStateAndView(false));

function updateSidebarStatus() {
  if (!state) return;
  updateRecapBanner();
  dom.trackingToggle.setAttribute('aria-checked', String(Boolean(state.settings.trackingEnabled)));
  dom.trackingToggle.setAttribute('aria-haspopup', state.settings.trackingEnabled ? 'dialog' : 'false');
  dom.trackingToggle.title = state.settings.trackingEnabled ? 'Choose how long to pause tracking' : 'Resume tracking';
  const until = state.focus.active?.until;
  dom.focusBadge.classList.toggle('hidden', !until);
  if (until) {
    dom.focusBadge.dataset.focusUntil = until;
    dom.focusBadge.textContent = focusTime(until - Date.now());
  } else delete dom.focusBadge.dataset.focusUntil;
  showPause(state);
  dom.liveStatus.classList.toggle('hidden', Boolean(state.paused));
  clearEl(dom.liveStatus);

  if (!state.settings.trackingEnabled) {
    dom.liveStatus.appendChild(el('span', { className: 'status-dot paused' }));
    dom.liveStatus.appendChild(document.createTextNode('Tracking paused'));
    return;
  }

  if (state.activeSession?.domain && !state.activeSession.pausedReason) {
    dom.liveStatus.appendChild(el('span', { className: 'status-dot' }));
    dom.liveStatus.appendChild(
      document.createTextNode(`Active: ${getFriendlyName(state.activeSession.domain, state.domainMeta)}`)
    );
  } else {
    dom.liveStatus.appendChild(el('span', { className: 'status-dot' }));
    dom.liveStatus.appendChild(document.createTextNode('Tracking ready'));
  }
}

async function renderCurrentView(scrollTop = false) {
  if (!state) return;
  const myToken = ++renderToken;
  const scheme = getActiveScheme(state.settings);
  const ctx = {
    state,
    scheme,
    params: routeParams,
    isCurrent:()=>renderToken===myToken,
    navigate,
    showToast,
    openModal,
    closeModal,
    confirmDialog,
    refresh: async (reRender = true) => {
      if (myToken!==renderToken) return;
      const ticket=++readToken;
      const latest=await getState(state);
      if (ticket!==readToken || myToken!==renderToken) return;
      state=latest;
      applyTheme(state.settings);
      updateSidebarStatus();
      if (reRender && myToken === renderToken) {
        await renderCurrentView(false);
      }
    },
    setLiveState: (nextState) => {
      state = nextState;
      applyTheme(state.settings);
      updateSidebarStatus();
    },
  };

  if (scrollTop) window.scrollTo(0,0);

  // Keep canvas smooth on live background refresh by letting each view render cleanly
  const fragmentParent = dom.viewContainer;
  disposeCharts(fragmentParent);
  clearEl(fragmentParent);

  switch (currentRoute) {
    case 'focus':
      renderFocusView(fragmentParent, ctx);
      break;
    case 'blocking':
      renderBlockingView(fragmentParent, ctx);
      if (routeParams.has('add')) {
        routeParams.delete('add');
        history.replaceState(null, '', '#blocking');
      }
      break;
    case 'limits':
      await renderLimitsView(fragmentParent, ctx);
      break;
    case 'categories':
      await renderCategoriesView(fragmentParent, ctx);
      break;
    case 'recap':
      await renderRecapView(fragmentParent, ctx);
      break;
    case 'diagnostics':
      await renderDiagnosticsView(fragmentParent, ctx);
      break;
    case 'settings':
      await renderSettingsView(fragmentParent, ctx);
      break;
    case 'overview':
    default:
      await renderOverviewView(fragmentParent, ctx);
      break;
  }

  if (myToken!==renderToken) return;
  if (currentRoute==='overview') routeParams.delete('day');
  // Clear one-shot query params after opening site detail
  if (currentRoute === 'overview' && routeParams.has('site')) {
    routeParams.delete('site');
  }
}

async function refreshStateAndView(scrollTop = false, render = true) {
  const ticket=++readToken;
  const latest=await getState(state);
  if (ticket!==readToken) return;
  state=latest;
  applyTheme(state.settings);
  updateSidebarStatus();
  if (render) await renderCurrentView(scrollTop);
}

function handleRouteChange() {
  closeModal();
  // A fast navigation must flush a queued storage update, especially after deletion.
  const pendingRefresh = storageDebounce !== null;
  clearTimeout(storageDebounce);
  storageDebounce = null;
  needsRender = false;
  const { route, params } = parseHash();
  currentRoute = route;
  routeParams = params;
  updateActiveNav();
  const render = pendingRefresh ? refreshStateAndView(true) : renderCurrentView(true);
  void render.then(()=>{ if (!dom.modalRoot.childElementCount) dom.viewContainer.focus({preventScroll:true}); });
}

let storageDebounce = null;
let needsRender = false;

// Time ticks should leave open settings controls alone. Adding the first file
// record or deleting the last one changes which actions must be available.
function fileHistoryChanged(keys, changes) {
  const hasFiles = day => FILE_KEYS.some(key => day?.sites?.[key]);
  return keys.some(key => key.startsWith('day:') &&
    hasFiles(changes[key].oldValue) !== hasFiles(changes[key].newValue));
}

async function boot() {
  installErrorFeedback();
  watchFocus();
  buildSidebarChrome();
  watchRecapSeason();
  const reply=await sendBgMessage({type:'FLUSH_NOW'});
  if (!reply.ok) showFailure(new Error(reply.error));
  state = await getState();
  applyTheme(state.settings);
  updateSidebarStatus();

  const parsed = parseHash();
  currentRoute = parsed.route;
  routeParams = parsed.params;
  updateActiveNav();
  await renderCurrentView(true);

  window.addEventListener('hashchange', handleRouteChange);

  window.addEventListener('sitepulse:themechange', () => {
    void renderCurrentView(false);
  });

  onStorageChanged((changes) => {
    if (changes.dismissedRecapYear) {
      state.dismissedRecapYear = changes.dismissedRecapYear.newValue ?? null;
      updateRecapBanner();
    }
    const keys=Object.keys(changes).filter(k => k !== 'dismissedRecapYear');
    if (!keys.length) return;
    const dateChanged=getDayKey()!==refreshedDay;
    refreshedDay=getDayKey();
    const onlyRuntime=keys.every(k=>k.startsWith('day:') || k.startsWith('rules:') ||
      ['activeSession','resume','recentSessions','notifiedToday','diagnostics','snoozes'].includes(k));
    if (onlyRuntime && currentRoute!=='diagnostics' && !dateChanged &&
        keys.every(k=>['diagnostics','resume','recentSessions','notifiedToday'].includes(k))) return;
    // A later heartbeat in the same debounce period must not swallow an edit.
    needsRender ||= !onlyRuntime || dateChanged ||
      (currentRoute === 'settings' && fileHistoryChanged(keys, changes));
    clearTimeout(storageDebounce);
    storageDebounce=setTimeout(()=>{
      storageDebounce = null;
      const editing=dom.modalRoot.childElementCount>0 || dom.viewContainer.querySelector('input:focus,select:focus');
      const keepView=!needsRender && (editing || ['settings','categories','focus','blocking'].includes(currentRoute));
      needsRender = false;
      void refreshStateAndView(false,!keepView);
    },180);
  });
}

void boot();

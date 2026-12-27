import { focusTime } from '../shared/focus.js';
import { watchFocus } from '../shared/focus-clock.js';
import { startSession } from '../shared/storage.js';
import { bindTrackingSwitch, pauseControl } from '../shared/pause-control.js';
import { isLocalFile } from '../shared/local-files.js';
import { historyView } from '../shared/limit-history.js';
import { createBrandMark, createIcon, createSiteAvatar } from '../shared/icons.js';
import {
  getDayState,
  toggleLimit,
  onStorageChanged,
  sendBgMessage,
  upsertLimit,
} from '../shared/storage.js';
import { applyTheme } from '../shared/theme.js';
import {
  actionKeys, installErrorFeedback, showFailure,
  addDays,
  aggregateRange,
  clearEl,
  el,
  formatDayLabel,
  formatDuration,
  formatPercent,
  generateId,
  getDayKey,
  getFriendlyName,
  getLimitUsedMs,
  isLimitActiveOnDate,
  normalizeUrl,
  parseDayKey,
} from '../shared/utils.js';

let state = null;
let revision = 0;
let pageSize = 60;
let liveDay = getDayKey();
let activeTab = 'stats'; // 'stats' | 'limits'
let selectedDayKey = getDayKey();
let currentBrowserDomain = '';

const dom = {
  focusBar: document.getElementById('focusBar'),
  focusView: document.getElementById('focusView'),
  focusClock: document.getElementById('focusClock'),
  focusAction: document.getElementById('focusAction'),
  brandMark: document.getElementById('brandMark'),
  trackingToggle: document.getElementById('trackingToggle'),
  openDashboardBtn: document.getElementById('openDashboardBtn'),
  openSettingsBtn: document.getElementById('openSettingsBtn'),
  liveBanner: document.getElementById('liveBanner'),
  tabStats: document.getElementById('tabStats'),
  tabLimits: document.getElementById('tabLimits'),
  tabIndicator: document.getElementById('tabIndicator'),
  content: document.getElementById('popupContent'),
  prevWeekBtn: document.getElementById('prevWeekBtn'),
  prevDayBtn: document.getElementById('prevDayBtn'),
  footerDate: document.getElementById('footerDate'),
  footerTotal: document.getElementById('footerTotal'),
  nextDayBtn: document.getElementById('nextDayBtn'),
  todayBtn: document.getElementById('todayBtn'),
};

function setupStaticChrome() {
  dom.brandMark.appendChild(createBrandMark(28));
  dom.openSettingsBtn.appendChild(createIcon('settings', 18));
  dom.prevWeekBtn.appendChild(createIcon('chevrons_left', 18));
  dom.prevDayBtn.appendChild(createIcon('chevron_left', 18));
  dom.nextDayBtn.appendChild(createIcon('chevron_right', 18));
  dom.todayBtn.appendChild(createIcon('chevrons_right', 18));

  watchFocus();
  dom.focusView.prepend(createIcon('timer', 16));
  dom.focusView.onclick = () => openDashboard('focus');
  dom.focusAction.onclick = async () => {
    if (state?.focus.active) return openDashboard('focus');
    dom.focusAction.disabled = true;
    try {
      await startSession(25, true);
      await refresh();
    } catch (error) {
      showFailure(error);
    } finally {
      dom.focusAction.disabled = false;
    }
  };
  bindTrackingSwitch(dom.trackingToggle, () => state, refresh);

  dom.openDashboardBtn.addEventListener('click', () => {
    openDashboard('overview');
  });

  dom.openSettingsBtn.addEventListener('click', () => {
    openDashboard('settings');
  });

  for (const control of [dom.tabStats,dom.tabLimits]) {
    control.addEventListener('keydown',e=>{
      if (!['ArrowLeft','ArrowRight','Home','End'].includes(e.key)) return;
      e.preventDefault();
      const stats=e.key==='Home' || (e.key!=='End' && control===dom.tabLimits);
      switchTab(stats?'stats':'limits');
      (stats?dom.tabStats:dom.tabLimits).focus();
    });
  }
  dom.tabStats.addEventListener('click', () => switchTab('stats'));
  dom.tabLimits.addEventListener('click', () => switchTab('limits'));

  dom.prevWeekBtn.addEventListener('click', () => {
    selectedDayKey = addDays(selectedDayKey, -7);
    pageSize=60;
    void refresh();
  });
  dom.prevDayBtn.addEventListener('click', () => {
    selectedDayKey = addDays(selectedDayKey, -1);
    pageSize=60;
    void refresh();
  });
  dom.nextDayBtn.addEventListener('click', () => {
    const today = getDayKey();
    if (selectedDayKey < today) {
      selectedDayKey = addDays(selectedDayKey, 1);
      if (selectedDayKey > today) selectedDayKey = today;
      pageSize = 60;
      void refresh();
    }
  });
  dom.todayBtn.addEventListener('click', () => {
    selectedDayKey = getDayKey();
    pageSize=60;
    void refresh();
  });
}

function openDashboard(hash = 'overview') {
  void chrome.tabs.create({
    url: chrome.runtime.getURL(`src/dashboard/dashboard.html#${hash}`),
  }).then(() => window.close()).catch(() => showFailure(new Error('Could not open the dashboard. Please retry.')));
}

function switchTab(tab) {
  activeTab = tab;
  const isStats = tab === 'stats';
  dom.tabStats.classList.toggle('active', isStats);
  dom.tabLimits.classList.toggle('active', !isStats);
  dom.tabStats.setAttribute('aria-selected', String(isStats));
  dom.tabLimits.setAttribute('aria-selected', String(!isStats));
  dom.tabStats.tabIndex=isStats?0:-1;
  dom.tabLimits.tabIndex=isStats?-1:0;
  dom.content.setAttribute('aria-labelledby',isStats?'tabStats':'tabLimits');
  dom.tabIndicator.classList.toggle('limits', !isStats);
  renderContent();
}

const showPause = pauseControl(document.getElementById('pauseControl'), refresh);

function renderLiveBanner() {
  clearEl(dom.liveBanner);
  if (!state || state.paused) {
    dom.liveBanner.classList.add('hidden');
    return;
  }

  if (!state.settings.trackingEnabled) {
    dom.liveBanner.classList.remove('hidden');
    dom.liveBanner.classList.add('paused');
    dom.liveBanner.appendChild(
      el('div', { className: 'live-banner-left' }, el('span', { className: 'live-dot' }), 'Tracking paused')
    );
    return;
  }

  const active = state.activeSession;
  if (active?.domain && !active.pausedReason) {
    dom.liveBanner.classList.remove('hidden', 'paused');
    const name = getFriendlyName(active.domain, state.domainMeta);
    const todayMs = state.days?.[getDayKey()]?.sites?.[active.domain]?.ms || 0;
    dom.liveBanner.appendChild(
      el('div', { className: 'live-banner-left' }, el('span', { className: 'live-dot' }), `Tracking ${name}`)
    );
    dom.liveBanner.appendChild(el('span', { className: 'tabular' }, formatDuration(todayMs, 'compact')));
    return;
  }

  dom.liveBanner.classList.add('hidden');
}

function renderStatsTab(agg) {
  if (agg.siteList.length === 0) {
    dom.content.appendChild(
      el(
        'div',
        { className: 'empty-state' },
        el('div', { className: 'empty-state-icon' }, createIcon('clock', 26)),
        el('h3', { className: 'empty-state-title' }, 'No activity yet'),
        el(
          'p',
          { className: 'empty-state-desc' },
          selectedDayKey === getDayKey()
            ? state.settings.trackingEnabled
              ? 'Browse normally and SitePulse will record your time automatically.'
              : 'Turn on the switch above to save website names, visits and time in this browser.'
            : 'No activity was recorded on this day.'
        )
      )
    );
    return;
  }

  for (const site of agg.siteList.slice(0,pageSize)) {
    const row = el(
      'div',
      {
        className: 'site-row', role:'button', tabindex:0, onKeydown:actionKeys,
        title: `${isLocalFile(site.domain) ? site.name : site.domain} · Click to inspect in Dashboard`,
        onClick: () =>
          openDashboard(`overview?site=${encodeURIComponent(site.domain)}&day=${selectedDayKey}`),
      },
      createSiteAvatar(site.domain, site.iconUrl, site.name, 38),
      el(
        'div',
        { className: 'site-row-body' },
        el(
          'div',
          { className: 'site-row-top' },
          el('span', { className: 'site-row-name' }, site.name),
          el('span', { className: 'site-row-duration' }, formatDuration(site.ms, 'compact'))
        ),
        el(
          'div',
          { className: 'progress-track' },
          el('div', {
            className: 'progress-fill',
            style: { width: `${Math.max(site.ms > 0 ? 3 : 0, Math.min(100, site.share))}%` },
          })
        ),
        el(
          'div',
          { className: 'site-row-meta' },
          el(
            'span',
            { className: 'site-row-meta-left' },
            `${site.sessions} session${site.sessions === 1 ? '' : 's'}`,
            '•',
            el('span', {
              className: 'cat-dot',
              style: { backgroundColor: site.category?.color || '#938F99' },
            }),
            site.category?.name || 'Uncategorized'
          ),
          el('span', { className: 'site-row-pct' }, formatPercent(site.share, 0))
        )
      )
    );
    dom.content.appendChild(row);
  }
  if (agg.siteList.length>pageSize) dom.content.appendChild(el('button',{
    className:'m3-btn m3-btn-tonal',onClick:()=>{pageSize+=60;renderContent()}
  },agg.hasLocalFiles ? 'Show more' : 'Show more sites'));
}

function renderLimitsTab() {
  if (selectedDayKey !== getDayKey()) {
    dom.content.appendChild(historyView(state, selectedDayKey));
    return;
  }
  const limits = state.limits || [];
  const dayData = state.days?.[selectedDayKey];
  const validCatIds = new Set(state.categories.map((c) => c.id));
  const selectedDate = parseDayKey(selectedDayKey);
  const now = Date.now();

  if (limits.length === 0) {
    dom.content.appendChild(
      el(
        'div',
        { className: 'empty-state' },
        el('div', { className: 'empty-state-icon' }, createIcon('speed', 26)),
        el('h3', { className: 'empty-state-title' }, 'No usage limits yet'),
        el(
          'p',
          { className: 'empty-state-desc' },
          'Set daily limits for distracting sites or whole categories to stay focused.'
        )
      )
    );
  } else {
    for (const limit of limits) {
      const usedMs = getLimitUsedMs(limit, dayData, state.domainCategories, validCatIds);
      const limitMs = Math.max(60_000, limit.limitMs || 0);
      const pct = Math.min(100, (usedMs / limitMs) * 100);
      const isActiveDay = isLimitActiveOnDate(limit, selectedDate);
      const isSnoozed = selectedDayKey === getDayKey() && Number(state.snoozes?.[limit.id] || 0) > now;
      const fillClass = pct >= 100 ? 'danger' : pct >= 80 ? 'warn' : '';

      let avatar;
      let label;
      if (limit.type === 'site') {
        label = getFriendlyName(limit.target, state.domainMeta);
        avatar = createSiteAvatar(limit.target, state.domainMeta?.[limit.target]?.iconUrl || '', label, 32);
      } else {
        const cat = state.categories.find((c) => c.id === limit.target);
        label = cat ? cat.name : limit.target;
        avatar = el(
          'div',
          {
            className: 'limit-mini-cat-icon',
            style: { backgroundColor: `${cat?.color || '#938F99'}30`, color: cat?.color || '#938F99' },
          },
          createIcon(cat?.icon || 'category', 18)
        );
      }

      const toggle = el(
        'button',
        {
          className: 'm3-switch m3-switch-sm',
          role: 'switch',
          'aria-checked': String(Boolean(limit.enabled)),
          'aria-label': `Toggle limit for ${label}`,
          onClick: async () => {
            await toggleLimit(limit.id, !limit.enabled, limit);
            await refresh();
          },
        },
        el('span', { className: 'm3-switch-thumb' })
      );

      const statusText = !limit.enabled
        ? 'Paused'
        : isSnoozed
          ? 'Snoozed'
          : !isActiveDay
            ? 'Off today'
            : pct >= 100
              ? 'Limit reached'
              : `${formatDuration(Math.max(0, limitMs - usedMs), 'compact')} left`;

      dom.content.appendChild(
        el(
          'div',
          { className: 'limit-mini-card' },
          el(
            'div',
            { className: 'limit-mini-head' },
            el('div', { className: 'limit-mini-title' }, avatar, el('span', null, label)),
            toggle
          ),
          el(
            'div',
            { className: 'progress-track' },
            el('div', { className: `progress-fill ${fillClass}`, style: { width: `${pct}%` } })
          ),
          el(
            'div',
            { className: 'limit-mini-meta' },
            el('span', { className: 'tabular' }, `${formatDuration(usedMs, 'compact')} / ${formatDuration(limitMs, 'compact')}`),
            el('span', { className: 'tabular' }, statusText)
          )
        )
      );
    }
  }

  const actionsBar = el('div', { className: 'limit-actions-bar' });
  if (currentBrowserDomain && !limits.some((l) => l.type === 'site' && l.target === currentBrowserDomain)) {
    actionsBar.appendChild(
      el(
        'button',
        {
          className: 'm3-btn m3-btn-primary-tonal m3-btn-sm',
          onClick: async () => {
            await upsertLimit({
              id: generateId('lim'),
              type: 'site',
              target: currentBrowserDomain,
              limitMs: 30 * 60_000,
              enabled: true,
              strict: false,
              warnPercent: 80,
              daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
            });
            await refresh();
          },
        },
        createIcon('plus', 16),
        `Add 30m limit for ${getFriendlyName(currentBrowserDomain, state.domainMeta)}`
      )
    );
  }
  actionsBar.appendChild(
    el(
      'button',
      {
        className: 'm3-btn m3-btn-tonal m3-btn-sm',
        onClick: () => openDashboard('limits'),
      },
      'Manage all limits'
    )
  );
  dom.content.appendChild(actionsBar);
}

function renderContent() {
  if (!state) return;
  clearEl(dom.content);

  const agg = aggregateRange({
    daysMap: state.days,
    dayKeys: [selectedDayKey],
    categories: state.categories,
    domainCategories: state.domainCategories,
    domainMeta: state.domainMeta,
  });

  if (activeTab === 'stats') {
    renderStatsTab(agg);
  } else {
    renderLimitsTab();
  }

  const today = getDayKey();
  dom.footerDate.textContent = formatDayLabel(selectedDayKey, 'relative');
  dom.footerTotal.textContent = formatDuration(agg.totalMs, 'short');
  dom.nextDayBtn.disabled = selectedDayKey >= today;
  dom.todayBtn.disabled = selectedDayKey >= today;
}

function render() {
  if (!state) return;
  applyTheme(state.settings);
  dom.trackingToggle.setAttribute('aria-checked', String(Boolean(state.settings.trackingEnabled)));
  dom.trackingToggle.setAttribute('aria-haspopup', state.settings.trackingEnabled ? 'dialog' : 'false');
  dom.trackingToggle.title = state.settings.trackingEnabled ? 'Choose how long to pause tracking' : 'Resume tracking';
  dom.focusBar.classList.remove('hidden');
  const timer = state.focus.active;
  dom.focusAction.textContent = timer ? 'Manage' : 'Start 25 min';
  dom.focusAction.title = timer ? 'Open this focus session' : 'Start 25 minutes with enabled focus rules';
  dom.focusClock.textContent = timer ? focusTime(timer.until - Date.now()) : '';
  if (timer) dom.focusClock.dataset.focusUntil = timer.until;
  else delete dom.focusClock.dataset.focusUntil;
  showPause(state);
  renderLiveBanner();
  renderContent();
}

async function detectCurrentTabDomain() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const norm = normalizeUrl(tab?.url);
    currentBrowserDomain = norm.isTrackable && !tab.incognito ? norm.domain : '';
  } catch {
    currentBrowserDomain = '';
  }
}

async function refresh() {
  const current=++revision;
  const today=getDayKey();
  if (selectedDayKey===liveDay) selectedDayKey=today;
  liveDay=today;
  const next=await getDayState([...new Set([selectedDayKey,today])]);
  if (revision!==current) return;
  if (next.settings.trackingEnabled && !state?.settings.trackingEnabled) {
    await detectCurrentTabDomain();
    if (revision!==current) return;
  }
  if (!next.settings.trackingEnabled) currentBrowserDomain = '';
  state=next;
  render();
}

async function boot() {
  installErrorFeedback();
  setupStaticChrome();
  const check=await sendBgMessage({ type: 'FLUSH_NOW' });
  if (!check.ok) showFailure(new Error(check.error));
  await refresh();

  onStorageChanged(changes => {
    // Do not reset the selected past revision on unrelated live checkpoints.
    if (activeTab === 'limits' && selectedDayKey !== getDayKey() &&
        !Object.keys(changes).some(k => ['day:' + selectedDayKey, 'rules:' + selectedDayKey,
          'focus', 'paused', 'settings', 'categories', 'domainCategories', 'limits'].includes(k))) return;
    void refresh();
  });

  // Gentle live tick while popup stays open
  setInterval(async () => {
    if (liveDay!==getDayKey()) await refresh();
    if (state?.settings?.trackingEnabled && selectedDayKey === getDayKey()) {
      const result=await sendBgMessage({ type:'FLUSH_NOW' });
      if (!result.ok) showFailure(new Error(result.error));
    }
  }, 5000);
}

void boot();

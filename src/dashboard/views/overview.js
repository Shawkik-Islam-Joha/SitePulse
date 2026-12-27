import { editLayout, placeWidgets } from './layout.js';
import { goalUsage } from '../../shared/insights.js';
import { backupBanner, filePanel, insightPanel } from './highlights.js';
import { isLocalFile, LOCAL_FILES } from '../../shared/local-files.js';
import { CHART_SERIES_COLORS_DARK, CHART_SERIES_COLORS_LIGHT } from '../../shared/constants.js';
import { disposeCharts, renderMiniBarChart, renderPieChart, renderUsageChart } from '../../shared/charts.js';
import { createIcon, createSiteAvatar } from '../../shared/icons.js';
import { setDomainCategory, setExclusion, upsertLimit, forgetSite } from '../../shared/storage.js';
import {
  addDays, actionKeys, validDay, diffDays, showFailure, isDomainExcluded,
  aggregateRange,
  buildCsvFromRange,
  clearEl,
  downloadTextFile,
  el,
  formatDayLabel,
  formatDuration,
  formatHourLabel,
  formatPercent,
  generateId,
  getDateRange,
  getDayKey,
  getFriendlyName,
} from '../../shared/utils.js';

// Persistent UI filter state across background re-renders
const ui = {
  pageSize:60,
  today:getDayKey(),
  preset: 'day', // 'day' | '7d' | '30d' | 'month' | 'year' | 'custom'
  anchorKey: getDayKey(),
  customStart: addDays(getDayKey(), -6),
  customEnd: getDayKey(),
  filterCategory: 'all',
  metric: 'time', // 'time' | 'sessions'
  chartType: null,
  defaultChart:null,
  defaultRange:null,
  searchQuery: '',
  sortBy: 'time', // 'time' | 'sessions' | 'name'
};

function stepAnchor(delta) {
  const today = getDayKey();
  if (ui.preset === 'day') {
    const next = addDays(ui.anchorKey, delta);
    if (next <= today) ui.anchorKey = next;
  } else if (ui.preset === '7d') {
    const next = addDays(ui.anchorKey, delta * 7);
    ui.anchorKey = next <= today ? next : today;
  } else if (ui.preset === '30d') {
    const next = addDays(ui.anchorKey, delta * 30);
    ui.anchorKey = next <= today ? next : today;
  } else if (ui.preset === 'month') {
    const d = new Date(ui.anchorKey + 'T00:00:00');
    d.setDate(1);
    d.setMonth(d.getMonth() + delta);
    const key = getDayKey(d);
    ui.anchorKey = key <= today ? key : today;
  } else if (ui.preset === 'year') {
    const d = new Date(ui.anchorKey + 'T00:00:00');
    d.setFullYear(d.getFullYear() + delta);
    const key = getDayKey(d);
    ui.anchorKey = key <= today ? key : today;
  }
}

function buildDeltaBadge(delta, noun = 'vs prev period') {
  if (!delta.hasBaseline) {
    return el('span', { className: 'kpi-sub' }, 'No prior baseline');
  }
  const dirClass = delta.direction === 'down' ? 'down' : delta.direction === 'up' ? 'up' : 'flat';
  const arrowIcon =
    delta.direction === 'down' ? 'trend_down' : delta.direction === 'up' ? 'trend_up' : null;
  return el(
    'span',
    { className: `kpi-delta ${dirClass}`, title: noun },
    arrowIcon ? createIcon(arrowIcon, 15) : null,
    `${delta.percent.toFixed(1)}%`
  );
}

function openSessionsModal(ctx, range, agg) {
  const visible=new Set(agg.siteList.map(site=>site.domain));
  const sessions = (ctx.state.recentSessions || [])
    .filter(s=>visible.has(s.domain))
    .filter((s) => s.dayKey >= range.startKey && s.dayKey <= range.endKey)
    .sort((a, b) => (b.startTime || 0) - (a.startTime || 0))
    .slice(0, 80);

  const listWrap = el('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px' } });
  if (sessions.length === 0) {
    listWrap.appendChild(
      el(
        'div',
        { className: 'empty-state' },
        el('div', { className: 'empty-state-icon' }, createIcon('clock', 24)),
        el('h3', { className: 'empty-state-title' }, 'No individual sessions logged'),
        el('p', { className: 'empty-state-desc' }, 'Recent sessions appear here automatically as you browse.')
      )
    );
  } else {
    for (const s of sessions) {
      const name = getFriendlyName(s.domain, ctx.state.domainMeta);
      const startDate = new Date(s.startTime || Date.now());
      const timeStr = startDate.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      const dateStr = formatDayLabel(s.dayKey, 'compact');
      listWrap.appendChild(
        el(
          'div',
          { className: 'session-history-item' },
          el(
            'div',
            { className: 'session-history-left' },
            createSiteAvatar(s.domain, ctx.state.domainMeta?.[s.domain]?.iconUrl || '', name, 32),
            el(
              'div',
              { className: 'domain-cell-text' },
              el('span', { className: 'domain-cell-name' }, name),
              el('span', { className: 'domain-cell-sub' }, `${dateStr} · ${timeStr}`)
            )
          ),
          el('span', { className: 'site-row-duration tabular' }, formatDuration(s.durationMs, 'full'))
        )
      );
    }
  }

  ctx.openModal({
    title: `Session History · ${agg.totalSessions} total`,
    wide: true,
    body: [
      el(
        'div',
        { style: { fontSize: '12.5px', color: 'var(--md-sys-color-on-surface-variant)' } },
        `Showing up to 80 matches from the last 500 saved visits for ${range.label}. Longest single session: ${formatDuration(agg.longestSessionMs, 'full')}.`
      ),
      listWrap,
    ],
    footer: el('button', { className: 'm3-btn m3-btn-tonal', onClick: () => ctx.closeModal() }, 'Close'),
  });
}

function openSiteDetailModal(ctx, site, range) {
  const local = isLocalFile(site.domain);
  const existingLimit = (ctx.state.limits || []).find(
    (l) => l.type === 'site' && l.target === site.domain
  );

  const catSelect = local ? null : el(
    'select',
    { className:'m3-select m3-select-sm','aria-label':'Website category' },
    el('option', { value: '__auto__' }, 'Auto-detect category'),
    ...ctx.state.categories.map((c) =>
      el('option', { value: c.id, selected: c.id === ctx.state.domainCategories[site.domain] }, c.name)
    )
  );
  catSelect?.addEventListener('change', async () => {
    await setDomainCategory(site.domain, catSelect.value);
    ctx.showToast(`Category updated for ${site.name}`);
    await ctx.refresh(true);
  });

  const miniCanvas = el('canvas');
  const miniBox = el('div', { className: 'mini-chart-box' }, miniCanvas);

  const chartItems = range.isSingleDay
    ? site.hourlyMs.map((ms, h) => ({
        label: h % 3 === 0 ? formatHourLabel(h, true) : '',
        value: ms,
      }))
    : range.dayKeys.map((dk) => ({
        label: formatDayLabel(dk, 'compact'),
        value: site.dailyMs[dk] || 0,
      }));

  const isExcluded=isDomainExcluded(site.domain,ctx.state.settings.excludedDomains);

  const body = el(
    'div',
    { style: { display: 'flex', flexDirection: 'column', gap: '16px' } },
    el(
      'div',
      { style: { display: 'flex', alignItems: 'center', gap: '14px' } },
      createSiteAvatar(site.domain, site.iconUrl, site.name, 48),
      el(
        'div',
        { className: 'domain-cell-text', style: { flex: '1' } },
        el('div', { style: { fontSize: '18px', fontWeight: '700' } }, site.name),
        el('div', { className: 'domain-cell-sub' }, local ? 'All sessions for this file type. No filenames or paths saved.' : site.domain)
      ),
      catSelect
    ),
    el(
      'div',
      { className: 'kpi-grid', style: { gridTemplateColumns: 'repeat(3, 1fr)' } },
      el(
        'div',
        { className: 'm3-card-high', style: { padding: '14px', borderRadius: '18px' } },
        el('div', { className: 'kpi-title' }, 'Total Time'),
        el('div', { className: 'kpi-value', style: { fontSize: '19px', marginTop: '6px' } }, formatDuration(site.ms, 'full'))
      ),
      el(
        'div',
        { className: 'm3-card-high', style: { padding: '14px', borderRadius: '18px' } },
        el('div', { className: 'kpi-title' }, 'Sessions'),
        el('div', { className: 'kpi-value', style: { fontSize: '19px', marginTop: '6px' } }, String(site.sessions))
      ),
      el(
        'div',
        { className: 'm3-card-high', style: { padding: '14px', borderRadius: '18px' } },
        el('div', { className: 'kpi-title' }, 'Longest'),
        el('div', { className: 'kpi-value', style: { fontSize: '19px', marginTop: '6px' } }, formatDuration(site.longestMs, 'compact'))
      )
    ),
    el(
      'div',
      null,
      el('div', { className: 'field-label', style: { marginBottom: '6px' } }, range.isSingleDay ? 'Hourly Activity' : 'Daily Activity'),
      miniBox
    )
  );

  const footer = local ? [
    el('button', {
      className: 'm3-btn m3-btn-text',
      onClick: () => { ctx.closeModal(); ctx.navigate('settings'); }
    }, 'Tracking settings')
  ] : [
    el(
      'button',
      {
        className: 'm3-btn m3-btn-text',
        onClick: async () => {
          if (isExcluded && !ctx.state.settings.excludedDomains.includes(site.domain)) {
            ctx.closeModal();
            ctx.navigate('settings');
            return;
          }
          await setExclusion(site.domain,!isExcluded);
          ctx.closeModal();
          ctx.showToast(isExcluded ? `Resumed tracking ${site.domain}` : `Excluded ${site.domain} from tracking`);
          await ctx.refresh(true);
        },
      },
      isExcluded ? (ctx.state.settings.excludedDomains.includes(site.domain) ? 'Resume tracking' : 'Review exclusion') : 'Ignore site'
    ),
    el(
      'button',
      {
        className: 'm3-btn m3-btn-tonal',
        onClick: async () => {
          if (existingLimit) {
            ctx.closeModal();
            ctx.navigate('limits');
            return;
          }
          await upsertLimit({
            id: generateId('lim'),
            type: 'site',
            target: site.domain,
            limitMs: 30 * 60_000,
            enabled: true,
            strict: false,
            warnPercent: 80,
            daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
          });
          ctx.closeModal();
          ctx.showToast(`Added 30m daily limit for ${site.name}`);
          ctx.navigate('limits');
        },
      },
      existingLimit ? 'Edit Limit' : 'Set 30m Limit'
    ),
  ];
  footer.push(
    el('button',{
      className:'m3-btn m3-btn-text',
      onClick:async()=>{
        const confirmed=await ctx.confirmDialog({
          title:'Delete history for '+(local ? site.name : site.domain)+'?',
          message: local
            ? 'Remove all time and sessions for this file type across every date. This leaves your files and tracking preference unchanged.'
            : 'Remove all recorded time and sessions for this exact domain across every date. Saved rules stay in place. Future visits can still be recorded.',
          confirmLabel:'Delete history',
          danger:true,
        });
        if (!confirmed) return;
        await forgetSite(site.domain);
        ctx.showToast(local ? 'File type history deleted' : 'Website history deleted');
        await ctx.refresh(true);
      }
    },'Delete history'),
    el('button', { className: 'm3-btn m3-btn-filled', onClick: () => ctx.closeModal() }, 'Done'),
  );

  ctx.openModal({ title: local ? 'Local Files' : 'Website Details', body, footer, wide: true });
  requestAnimationFrame(() => miniCanvas.isConnected && renderMiniBarChart(miniCanvas, chartItems, { scheme: ctx.scheme, height: 136 }));
}

function openCustomRangeModal(ctx) {
  const startInput = el('input', { type: 'date', className: 'm3-input', value: ui.customStart, 'aria-label':'Start date', min:'1970-01-01', max: getDayKey() });
  const endInput = el('input', { type: 'date', className: 'm3-input', value: ui.customEnd, 'aria-label':'End date', min:'1970-01-01', max: getDayKey() });

  ctx.openModal({
    title: 'Custom Date Range',
    body: el(
      'div',
      { className: 'field-row' },
      el('div', { className: 'field-group' }, el('label', { className: 'field-label' }, 'Start date'), startInput),
      el('div', { className: 'field-group' }, el('label', { className: 'field-label' }, 'End date'), endInput)
    ),
    footer: [
      el('button', { className: 'm3-btn m3-btn-text', onClick: () => ctx.closeModal() }, 'Cancel'),
      el(
        'button',
        {
          className: 'm3-btn m3-btn-filled',
          onClick: () => {
            if (!startInput.value || !endInput.value || !startInput.checkValidity() || !endInput.checkValidity()
                || Math.abs(diffDays(startInput.value,endInput.value))>=1500) {
              showFailure(new Error('Choose dates from 1970 through today, up to 1,500 days apart including both dates.'));
              return;
            }
            if (startInput.value && endInput.value) {
              ui.preset = 'custom';
              ui.customStart = startInput.value;
              ui.customEnd = endInput.value;
              ctx.closeModal();
              void ctx.refresh(true);
            }
          },
        },
        'Apply Range'
      ),
    ],
  });
}

export async function renderOverviewView(root, ctx) {
  if (ui.anchorKey===ui.today) ui.anchorKey=getDayKey();
  ui.today=getDayKey();
  const filters = [...ctx.state.categories];
  if (ctx.state.settings.trackLocalFiles ||
      Object.values(ctx.state.days).some(day => day.categories?.[LOCAL_FILES.id])) {
    filters.push(LOCAL_FILES);
  }
  if (ui.filterCategory !== 'all' && !filters.some(c => c.id === ui.filterCategory)) ui.filterCategory = 'all';
  const layout = ctx.state.dashboard;
  const visible = id => !layout.hidden.includes(id);
  const {defaultChartType} = ctx.state.settings;
  if (ui.defaultRange !== layout.range) {
    ui.defaultRange = ui.preset = layout.range;
    ui.anchorKey = getDayKey();
    ui.pageSize = 60;
  }
  if (ui.defaultChart !== defaultChartType) ui.defaultChart = ui.chartType = defaultChartType;
  // A hidden search field must never keep filtering the other widgets.
  if (!visible('sites')) ui.searchQuery = '';
  const customize = () => editLayout(ctx,(next, chartType) => {
    ui.chartType = ui.defaultChart = chartType;
    ui.defaultRange = ui.preset = next.range;
    ui.anchorKey = getDayKey();
    ui.pageSize = 60;
  });
  if (ctx.params?.has('day')) {
    const d = ctx.params.get('day');
    if (validDay(d) && d>='1970-01-01' && d<=getDayKey()) {
      ui.preset = 'day';
      ui.anchorKey = d;
      ui.searchQuery = '';
      ui.filterCategory = 'all';
    }
  }

  const range = getDateRange(ui.preset, ui.anchorKey, ui.customStart, ui.customEnd);
  const agg = aggregateRange({
    daysMap: ctx.state.days,
    dayKeys: range.dayKeys,
    prevDayKeys: range.prevDayKeys,
    categories: ctx.state.categories,
    domainCategories: ctx.state.domainCategories,
    domainMeta: ctx.state.domainMeta,
    filterCategory: ui.filterCategory,
    filterQuery: ui.searchQuery,
  });

  // Also compute unfiltered category pie so clicking slices stays intuitive
  const unfilteredAgg = !ui.searchQuery && ui.filterCategory==='all' ? agg : aggregateRange({
    daysMap: ctx.state.days,
    dayKeys: range.dayKeys,
    prevDayKeys: range.prevDayKeys,
    categories: ctx.state.categories,
    domainCategories: ctx.state.domainCategories,
    domainMeta: ctx.state.domainMeta,
  });

  // Auto-open site modal if redirected from popup
  const pendingSiteDomain = ctx.params?.get('site');

  // --- Header & Toolbar ---
  const presetSelect = el(
    'select',
    { className: 'm3-select m3-select-sm', 'aria-label': 'Date range preset' },
    el('option', { value: 'day', selected: ui.preset === 'day' }, 'Single Day'),
    el('option', { value: '7d', selected: ui.preset === '7d' }, 'Last 7 Days'),
    el('option', { value: '30d', selected: ui.preset === '30d' }, 'Last 30 Days'),
    el('option', { value: 'month', selected: ui.preset === 'month' }, 'This Month'),
    el('option', { value: 'year', selected: ui.preset === 'year' }, 'This Year'),
    el('option', { value: 'custom', selected: ui.preset === 'custom' }, 'Custom Range…')
  );
  presetSelect.addEventListener('change', () => {
    if (presetSelect.value === 'custom') {
      presetSelect.value=ui.preset;
      openCustomRangeModal(ctx);
      return;
    }
    ui.pageSize=60;
    ui.preset = presetSelect.value;
    ui.anchorKey = getDayKey();
    void renderView();
  });

  const catFilterSelect = el(
    'select',
    { className: 'm3-select m3-select-sm', 'aria-label': 'Filter by category' },
    el('option', { value: 'all', selected: ui.filterCategory === 'all' }, 'All Categories'),
    ...filters.map((c) =>
      el('option', { value: c.id, selected: ui.filterCategory === c.id }, c.name)
    )
  );
  catFilterSelect.addEventListener('change', () => {
    ui.filterCategory = catFilterSelect.value;
    void renderView();
  });

  const metricSelect = el(
    'select',
    { className: 'm3-select m3-select-sm', 'aria-label': 'Chart metric' },
    el('option', { value: 'time', selected: ui.metric === 'time' }, 'Usage Time'),
    el('option', { value: 'sessions', selected: ui.metric === 'sessions' }, 'Sessions')
  );
  metricSelect.addEventListener('change', () => {
    ui.metric = metricSelect.value;
    void renderView();
  });

  const menuEl = el(
    'div',
    { className: 'dropdown-menu hidden' },
    el(
      'button',
      {
        className: 'dropdown-item',
        onClick: () => {
          const allowed=new Set(agg.siteList.map(site=>site.domain));
          const visible=Object.fromEntries(range.dayKeys.map(date=>[date,{
            sites:Object.fromEntries(Object.entries(ctx.state.days[date]?.sites||{}).filter(([host])=>allowed.has(host)))
          }]));
          const csv = buildCsvFromRange(
            visible,
            range.dayKeys,
            ctx.state.categories,
            ctx.state.domainCategories,
            ctx.state.domainMeta
          );
          downloadTextFile(`sitepulse-${range.startKey}-to-${range.endKey}.csv`, csv, 'text/csv;charset=utf-8');
          menuEl.classList.add('hidden');
          ctx.showToast('Filtered CSV download requested');
        },
      },
      createIcon('download', 17),
      agg.hasLocalFiles ? 'Export visible activity as CSV' : 'Export visible sites as CSV'
    ),
    el(
      'button',
      {
        className: 'dropdown-item',
        onClick: () => {
          menuEl.classList.add('hidden');
          ctx.navigate('settings');
        },
      },
      createIcon('palette', 17),
      'Customize Material You'
    ),
    el(
      'button',
      {
        className: 'dropdown-item',
        onClick: () => {
          menuEl.classList.add('hidden');
          ctx.navigate('recap');
        },
      },
      createIcon('sparkles', 17),
      'Open Recap'
    )
  );

  const menuWrap = el(
    'div',
    { className: 'overflow-menu-wrap' },
    el(
      'button',
      {
        className: 'm3-icon-btn m3-icon-btn-tonal m3-icon-btn-sm',
        'aria-label': 'More actions',
        onClick: (e) => {
          e.stopPropagation();
          menuEl.classList.toggle('hidden');
        },
      },
      createIcon('more_vert', 18)
    ),
    menuEl
  );
  const todayKey = getDayKey();
  const canStepForward = range.endKey < todayKey;

  const header = el(
    'header',
    { className: 'page-header' },
    el('div', { className: 'toolbar-controls' }, el('h1', { className: 'page-title' }, 'Dashboard'),
      el('button',{type:'button',className:'m3-btn m3-btn-sm m3-btn-text layout-button',
        'aria-label':'Customize dashboard',onClick:customize},createIcon('tune',17),'Customize')),
    el(
      'div',
      { className: 'toolbar-controls' },
      ui.preset !== 'custom'
        ? el(
            'div',
            { className: 'date-stepper' },
            el(
              'button',
              {
                className: 'm3-icon-btn m3-icon-btn-sm',
                'aria-label': 'Previous period',
                onClick: () => {
                  stepAnchor(-1);
                  void renderView();
                },
              },
              createIcon('chevron_left', 18)
            ),
            el('span', { className: 'date-stepper-label' }, createIcon('calendar', 15), range.label),
            el(
              'button',
              {
                className: 'm3-icon-btn m3-icon-btn-sm',
                'aria-label': 'Next period',
                disabled: !canStepForward,
                onClick: () => {
                  stepAnchor(1);
                  void renderView();
                },
              },
              createIcon('chevron_right', 18)
            )
          )
        : el('button', { className: 'm3-chip active', onClick: () => openCustomRangeModal(ctx) }, createIcon('calendar', 15), range.label),
      presetSelect,
      catFilterSelect,
      visible('chart') ? metricSelect : null,
      menuWrap
    )
  );

  // --- Usage Chart Card (Screenshot 2 left) ---
  const usageCanvas = el('canvas');
  const chartStage = el('div', { className: 'chart-stage' }, usageCanvas);
  const granularityLabel = range.isSingleDay ? 'Hourly' : 'Daily';

  const chartCard = el(
    'section',
    { className: 'm3-card usage-chart-card' },
    el(
      'div',
      { className: 'card-head' },
      el(
        'h2',
        { className: 'card-title' },
        ui.metric === 'sessions' ? 'Sessions: ' : 'Usage Time: ',
        el(
          'strong',
          null,
          ui.metric === 'sessions'
            ? String(agg.totalSessions)
            : formatDuration(agg.totalMs, 'short')
        )
      ),
      el(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '8px' } },
        el('span', { className: 'badge-pill badge-neutral' }, granularityLabel),
        el(
          'div',
          { className: 'segmented' },
          el(
            'button',
            {
              className: `segmented-btn${ui.chartType === 'line' ? ' active' : ''}`,
              onClick: () => {
                ui.chartType = 'line';
                void renderView();
              },
            },
            createIcon('line_chart', 15),
            'Line'
          ),
          el(
            'button',
            {
              className: `segmented-btn${ui.chartType === 'bar' ? ' active' : ''}`,
              onClick: () => {
                ui.chartType = 'bar';
                void renderView();
              },
            },
            createIcon('bar_chart', 15),
            'Bar'
          )
        )
      )
    ),
    chartStage
  );

  // --- Total Usage Stats 2x2 KPI Grid (Screenshot 2 right) ---
  const goalMs = Math.max(60_000, Number(ctx.state.settings.dailyGoalMs || 4 * 3600_000));
  const { settings, days } = ctx.state;
  const goalTotal = range.dayKeys.reduce((sum, date) => sum + goalUsage(days[date], settings), 0);
  const goalPct = Math.round(goalTotal / Math.max(range.dayKeys.length, 1) / goalMs * 100);
  const goalScope = settings.includeFilesInGoal ? 'Goal' : 'Web goal';

  const metrics = [
      el(
        'div',
        { className: 'kpi-card' },
        el('div', { className: 'kpi-card-head' }, el('span', { className: 'kpi-title' }, 'Total Usage')),
        el('div', { className: 'kpi-value' }, formatDuration(agg.totalMs, 'full')),
        el('div', { className: 'kpi-foot' }, buildDeltaBadge(agg.deltas.usage))
      ),
      el(
        'div',
        { className: 'kpi-card' },
        el('div', { className: 'kpi-card-head' }, el('span', { className: 'kpi-title' }, 'Total Sessions')),
        el('div', { className: 'kpi-value' }, String(agg.totalSessions)),
        el(
          'div',
          { className: 'kpi-foot' },
          buildDeltaBadge(agg.deltas.sessions),
          el(
            'button',
            { className: 'kpi-link', onClick: () => openSessionsModal(ctx, range, agg) },
            'Details',
            createIcon('arrow_right', 14)
          )
        )
      ),
      el(
        'div',
        { className: 'kpi-card' },
        el('div', { className: 'kpi-card-head' }, el('span', { className: 'kpi-title' }, 'Average Daily Usage')),
        el('div', { className: 'kpi-value' }, formatDuration(agg.avgDailyMs, 'full')),
        el('div', { className: 'kpi-foot' }, buildDeltaBadge(agg.deltas.avgDaily))
      ),
      el(
        'div',
        { className: 'kpi-card' },
        el('div', { className: 'kpi-card-head' }, el('span', { className: 'kpi-title' }, range.isSingleDay ? 'Peak Hour' : 'Daily Goal')),
        el(
          'div',
          { className: 'kpi-value' },
          range.isSingleDay
            ? agg.peakHour.ms > 0
              ? formatHourLabel(agg.peakHour.hour)
              : '—'
            : `${Math.min(999, goalPct)}%`
        ),
        el(
          'div',
          { className: 'kpi-foot', style: { flexDirection: 'column', alignItems: 'stretch', gap: '6px' } },
          range.isSingleDay
            ? el(
                'span',
                { className: 'kpi-sub' },
                agg.peakHour.ms > 0
                  ? `${formatDuration(agg.peakHour.ms, 'compact')} · ${goalScope} ${goalPct}%`
                  : `${goalScope} ${formatDuration(goalMs, 'compact')}`
              )
            : [
                el(
                  'div',
                  { className: 'progress-track' },
                  el('div', {
                    className: `progress-fill${goalPct > 100 ? ' warn' : ' success'}`,
                    style: { width: `${Math.min(100, goalPct)}%` },
                  })
                ),
                el('span', { className: 'kpi-sub' }, `${goalScope} ${formatDuration(goalMs, 'compact')} / day`),
              ]
        )
      )
  ];

  // Skip avatar lookups and list construction when the list is hidden.
  function buildUsageList() {
    const searchInput = el('input', {
      type: 'search',
      className: 'm3-input m3-input-sm',
      'aria-label': unfilteredAgg.hasLocalFiles ? 'Search websites and file types' : 'Search websites',
      placeholder: unfilteredAgg.hasLocalFiles ? 'Search activity…' : 'Search websites…',
      value: ui.searchQuery,
    });
    let searchTimer = null;
    searchInput.addEventListener('input', () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        if (!searchInput.isConnected) return;
        ui.pageSize=60;
        ui.searchQuery = searchInput.value;
        void renderView(true);
      }, 150);
    });

    const sortSelect = el(
      'select',
      { className: 'm3-select m3-select-sm', 'aria-label': unfilteredAgg.hasLocalFiles ? 'Sort activity' : 'Sort websites' },
      el('option', { value: 'time', selected: ui.sortBy === 'time' }, 'Sort: Time'),
      el('option', { value: 'sessions', selected: ui.sortBy === 'sessions' }, 'Sort: Sessions'),
      el('option', { value: 'name', selected: ui.sortBy === 'name' }, 'Sort: Name')
    );
    sortSelect.addEventListener('change', () => {
      ui.sortBy = sortSelect.value;
      void renderView();
    });

    const sortedSites = [...agg.siteList].sort((a, b) => {
      if (ui.sortBy === 'sessions') return b.sessions - a.sessions || b.ms - a.ms;
      if (ui.sortBy === 'name') return a.name.localeCompare(b.name);
      return b.ms - a.ms;
    });

    const siteListEl = el('div', { className: 'site-list-scroll' });
    if (sortedSites.length === 0) {
      siteListEl.appendChild(
        el(
          'div',
          { className: 'empty-state' },
          el('div', { className: 'empty-state-icon' }, createIcon('globe', 26)),
          el('h3', { className: 'empty-state-title' }, ctx.state.settings.trackLocalFiles ? 'No activity recorded yet' : 'No websites recorded yet'),
          el(
            'p',
            { className: 'empty-state-desc' },
            ui.filterCategory !== 'all' || ui.searchQuery
              ? 'Try clearing your search or category filter.'
              : ctx.state.settings.trackingEnabled
                ? ctx.state.settings.trackLocalFiles ? 'Visit a website or open a local file in this browser.' : 'Visit a website to start recording time.'
                : 'Turn on the SitePulse switch to save website names, visits and time in this browser.'
          )
        )
      );
    } else {
      for (const site of sortedSites.slice(0,ui.pageSize)) {
        siteListEl.appendChild(
          el(
            'div',
            {
              className:'site-row',role:'button',tabindex:0,onKeydown:actionKeys,
              onClick: () => openSiteDetailModal(ctx, site, range),
            },
            createSiteAvatar(site.domain, site.iconUrl, site.name, 40),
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
                  style: { width: `${Math.max(site.ms > 0 ? 2.5 : 0, Math.min(100, site.share))}%` },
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
                  el('span', { className: 'cat-dot', style: { backgroundColor: site.category?.color || '#938F99' } }),
                  site.category?.name || 'Uncategorized'
                ),
                el('span', { className: 'tabular' }, formatPercent(site.share, 0))
              )
            )
          )
        );
      }
    }

    if (sortedSites.length>ui.pageSize) siteListEl.appendChild(el('button',{
      className:'m3-btn m3-btn-tonal',onClick:()=>{ui.pageSize+=60;void renderView()}
    },agg.hasLocalFiles ? 'Show more' : 'Show more sites'));
    return el(
      'section',
      { className: 'm3-card usage-list-card' },
      el(
        'div',
        { className: 'card-head' },
        el('h3', { className: 'card-title' }, 'Your Usage'),
        el('span', { className: 'badge-pill badge-neutral tabular' }, agg.activityCount)
      ),
      el(
        'div',
        { className: 'usage-list-controls' },
        el('div', { className: 'search-box' }, createIcon('search', 17), searchInput),
        sortSelect
      ),
      siteListEl
    );

  }

  // Website and category charts are independently configurable.
  const sitePieCanvas = el('canvas');
  const sitePieLegend = el('div', { className: 'pie-legend' });
  const catPieCanvas = el('canvas');
  const catPieLegend = el('div', { className: 'pie-legend' });

  const pies = [
    el(
      'div',
      { className: 'm3-card pie-card' },
      el('h4', { className: 'card-title', style: { textAlign: 'center' } }, agg.hasLocalFiles ? 'Activity by site or file type' : 'Website Usage'),
      el(
        'div',
        { className: 'pie-card-body' },
        sitePieLegend,
        el('div', { className: 'pie-canvas-wrap' }, sitePieCanvas)
      )
    ),
    el(
      'div',
      { className: 'm3-card pie-card' },
      el('h4', { className: 'card-title', style: { textAlign: 'center' } }, 'Category Usage'),
      el(
        'div',
        { className: 'pie-card-body' },
        catPieLegend,
        el('div', { className: 'pie-canvas-wrap' }, catPieCanvas)
      )
    )
  ];

  root.appendChild(header);
  const reminder = backupBanner(ctx);
  if (reminder) root.appendChild(reminder);
  const widgets = {
    chart:chartCard, time:metrics[0], sessions:metrics[1], average:metrics[2], goal:metrics[3],
    sites:visible('sites') ? buildUsageList() : null, siteShare:pies[0], categories:pies[1]
  };
  if (visible('insights') && !ui.searchQuery && ui.filterCategory === 'all' && range.endKey === todayKey &&
      (ui.preset === 'day' || ui.preset === '7d')) {
    widgets.insights = insightPanel(ctx.state);
  }
  if (visible('files') && !ui.searchQuery && (ui.filterCategory === 'all' || ui.filterCategory === LOCAL_FILES.id)) {
    widgets.files = filePanel(unfilteredAgg, range, row => openSiteDetailModal(ctx, row, range));
  }
  placeWidgets(root,layout,widgets,customize);

  // Helper to re-render cleanly when local filters change (preserving search focus)
  const renderView = async (restoreSearch = false) => {
    if (!header.isConnected) return;
    disposeCharts(root);
    const caret = restoreSearch ? root.querySelector('input[type="search"]')?.selectionStart : null;
    clearEl(root);
    await renderOverviewView(root, ctx);
    if (restoreSearch) {
      const nextInput = root.querySelector('input[type="search"]');
      if (nextInput) {
        nextInput.focus();
        if (caret !== null) {
          try { nextInput.setSelectionRange(caret, caret); } catch { /* noop */ }
        }
      }
    }
  };

  // Draw canvases after DOM layout
  requestAnimationFrame(() => {
    if (!header.isConnected) return;
    if (usageCanvas.isConnected) drawUsage();
    if (sitePieCanvas.isConnected) drawSites();
    if (catPieCanvas.isConnected) drawCategories();
    if (pendingSiteDomain) {
      const targetSite = agg.siteList.find(s => s.domain === pendingSiteDomain);
      if (targetSite) openSiteDetailModal(ctx, targetSite, range);
    }
  });

  function drawUsage() {
    let labels = [];
    let fullLabels = [];
    let values = [];

    if (range.isSingleDay) {
      const nowHour = range.endKey === todayKey ? new Date().getHours() : 23;
      const lastActiveHour = agg.hourlyMs.reduce((max, ms, idx) => (ms > 0 ? idx : max), 0);
      const endHour = range.endKey === todayKey ? Math.max(nowHour, lastActiveHour) : 23;
      const startHour = 0;
      for (let h = startHour; h <= endHour; h++) {
        labels.push(formatHourLabel(h, false));
        fullLabels.push(`${formatDayLabel(range.startKey, 'compact')} · ${formatHourLabel(h)}`);
        values.push(ui.metric === 'sessions' ? agg.hourlySessions[h] : agg.hourlyMs[h]);
      }
      if (ui.metric === 'sessions') {
        // Never manufacture a full hourly series from the bounded recent-history list.
        const known=values.reduce((sum,n)=>sum+n,0);
        if (known<agg.totalSessions) chartCard.appendChild(el('p',{className:'field-hint'},
          'Hourly detail is unavailable for '+(agg.totalSessions-known)+' older sessions. Daily totals include them.'));
      }
    } else {
      labels = agg.dailySeries.map((d) => formatDayLabel(d.dayKey, 'compact'));
      fullLabels = agg.dailySeries.map((d) => formatDayLabel(d.dayKey, 'full'));
      values = agg.dailySeries.map((d) => (ui.metric === 'sessions' ? d.sessions : d.ms));
    }

    renderUsageChart(usageCanvas, {
      labels,
      fullLabels,
      values,
      type: ui.chartType,
      metric: ui.metric,
      scheme: ctx.scheme,
    });

  }

  function drawSites() {
    const palette =
      ctx.scheme.mode === 'light' ? CHART_SERIES_COLORS_LIGHT : CHART_SERIES_COLORS_DARK;
    const topSites = agg.siteList.slice(0, 5);
    const othersMs = agg.siteList.slice(5).reduce((sum, s) => sum + s.ms, 0);
    const siteSlices = topSites.map((s, i) => ({
      label: s.name,
      value: s.ms,
      color: palette[i % palette.length],
      site: s,
    }));
    if (othersMs > 0) {
      siteSlices.push({
        label: 'Others',
        value: othersMs,
        color: palette[5 % palette.length],
        site: null,
      });
    }

    renderPieChart(sitePieCanvas, sitePieLegend, siteSlices, {
      scheme: ctx.scheme,
      donutRatio: 0,
      emptyText: 'No activity yet',
      onSliceClick: (slice) => {
        if (slice.site) openSiteDetailModal(ctx, slice.site, range);
      },
    });

  }

  function drawCategories() {
    const catSlices = unfilteredAgg.categoryList.map((c) => ({
      label: c.name,
      value: c.ms,
      color: c.color,
      catId: c.id,
    }));

    renderPieChart(catPieCanvas, catPieLegend, catSlices, {
      scheme: ctx.scheme,
      donutRatio: 0.42,
      emptyText: 'No categories yet',
      onSliceClick: (slice) => {
        ui.filterCategory = ui.filterCategory === slice.catId ? 'all' : slice.catId;
        void renderView();
      },
    });
  }
}

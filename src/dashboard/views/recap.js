import { renderMiniBarChart } from '../../shared/charts.js';
import { createIcon, createSiteAvatar } from '../../shared/icons.js';
import {
  aggregateRange,
  computeStreak,
  el,
  formatDayLabel,
  formatDuration,
  formatHourLabel,
  formatPercent,
  getDateRange,
  getDayKey,
} from '../../shared/utils.js';

let recapPreset = 'year'; // 'day' | '7d' | 'month' | 'year'

function exportRecapPng(ctx, range, agg, streak, masked=false) {
  const w = 1080;
  const h = 620;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  const s = ctx.scheme;

  // Background gradient
  const grad = g.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, s.primaryContainer);
  grad.addColorStop(0.55, s.surfaceContainerHigh);
  grad.addColorStop(1, s.tertiaryContainer);
  g.fillStyle = grad;
  g.fillRect(0, 0, w, h);

  // Soft decorative orbs
  g.fillStyle = s.primary;
  g.globalAlpha = 0.14;
  g.beginPath();
  g.arc(w - 120, 110, 220, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = s.tertiary;
  g.beginPath();
  g.arc(140, h - 80, 180, 0, Math.PI * 2);
  g.fill();
  g.globalAlpha = 1;

  g.fillStyle = s.primary;
  g.font = '700 22px "Segoe UI", system-ui, sans-serif';
  g.fillText(`SITEPULSE · ${range.label.toUpperCase()} RECAP`, 64, 82);

  g.fillStyle = s.onSurface;
  g.font = '800 84px "Segoe UI", system-ui, sans-serif';
  g.fillText(formatDuration(agg.totalMs, 'compact'), 64, 184);

  g.fillStyle = s.onSurfaceVariant;
  g.font = '500 24px "Segoe UI", system-ui, sans-serif';
  g.fillText(
    `${agg.totalSessions} sessions across ${agg.siteList.length} websites · ${streak}-day active streak`,
    64,
    228
  );

  // Top 3 websites cards
  const top3 = agg.siteList.slice(0, 3);
  top3.forEach((site, i) => {
    const x = 64 + i * 326;
    const y = 285;
    g.fillStyle = s.surfaceContainer;
    roundRectPath(g, x, y, 300, 148, 24);
    g.fill();

    g.fillStyle = s.primary;
    g.font = '700 18px "Segoe UI", system-ui, sans-serif';
    g.fillText(`#${i + 1}`, x + 26, y + 40);

    g.fillStyle = s.onSurface;
    g.font = '700 25px "Segoe UI", system-ui, sans-serif';
    const displayName = masked ? 'Website '+(i+1) : site.name.length > 16 ? site.name.slice(0, 15) + '…' : site.name;
    g.fillText(displayName, x + 26, y + 84,248);

    g.fillStyle = s.onSurfaceVariant;
    g.font = '600 19px "Segoe UI", system-ui, sans-serif';
    g.fillText(`${formatDuration(site.ms, 'compact')} · ${formatPercent(site.share, 0)}`, x + 26, y + 120);
  });

  // Footer highlight stats
  const topCat = masked ? null : agg.categoryList[0];
  g.fillStyle = s.onSurfaceVariant;
  g.font = '600 20px "Segoe UI", system-ui, sans-serif';
  g.fillText(
    `${masked ? 'Names hidden' : 'Top category · '+(topCat?.name || '—')}   •   Peak Hour: ${agg.peakHour.ms > 0 ? formatHourLabel(agg.peakHour.hour) : '—'}   •   Longest Session: ${formatDuration(agg.longestSessionMs, 'compact')}`,
    64,
    512, 952
  );

  g.fillStyle = s.onSurfaceVariant;
  g.globalAlpha = 0.7;
  g.font = '500 16px "Segoe UI", system-ui, sans-serif';
  g.fillText('Generated locally by SitePulse', 64, 566);

  const link = document.createElement('a');
  link.download = `sitepulse-recap-${range.startKey}-to-${range.endKey}.png`;
  link.href = c.toDataURL('image/png');
  link.click();
  ctx.showToast('PNG download requested');
}

function roundRectPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export async function renderRecapView(root, ctx) {
  const range = getDateRange(recapPreset, getDayKey());
  const agg = aggregateRange({
    daysMap: ctx.state.days,
    dayKeys: range.dayKeys,
    prevDayKeys: range.prevDayKeys,
    categories: ctx.state.categories,
    domainCategories: ctx.state.domainCategories,
    domainMeta: ctx.state.domainMeta,
  });
  const streak = computeStreak(ctx.state.days);
  const topCat = agg.categoryList[0] || null;

  const seg = el(
    'div',
    { className: 'segmented' },
    ...[
      { id: 'day', label: 'Today' },
      { id: '7d', label: 'Week' },
      { id: 'month', label: 'Month' },
      { id: 'year', label: String(new Date().getFullYear()) },
    ].map((opt) =>
      el(
        'button',
        {
          className: `segmented-btn${recapPreset === opt.id ? ' active' : ''}`,
          onClick: () => {
            recapPreset = opt.id;
            void ctx.refresh(true);
          },
        },
        opt.label
      )
    )
  );

  root.appendChild(
    el(
      'header',
      { className: 'page-header' },
      el(
        'div',
        { className: 'page-title-group' },
        el('h1', { className: 'page-title' }, 'Your Recap'),
        el('p', { className: 'page-subtitle' }, 'These figures come from SitePulse records. For sharing, you can hide site and category names.')
      ),
      el(
        'div',
        { className: 'toolbar-controls' },
        seg,
        el(
          'button',
          {
            className: 'm3-btn m3-btn-primary-tonal m3-btn-sm',
            disabled: agg.totalMs === 0,
            onClick: () => exportRecapPng(ctx, range, agg, streak),
          },
          createIcon('image', 16),
          'Save PNG Card'
        ),
        el('button',{
          className:'m3-btn m3-btn-outlined m3-btn-sm',
          title:'Omit website and category names. Usage times and counts remain visible.',
          disabled:agg.totalMs===0,
          onClick:()=>exportRecapPng(ctx,range,agg,streak,true),
        },'Save PNG without names')
      )
    )
  );

  // Hero Card
  root.appendChild(
    el(
      'section',
      { className: 'recap-hero' },
      el('div', { className: 'recap-hero-eyebrow' }, `${range.label} · SitePulse Snapshot`),
      el('div', { className: 'recap-hero-stat' }, formatDuration(agg.totalMs, 'short')),
      el(
        'p',
        { className: 'recap-hero-summary' },
        agg.totalMs > 0
          ? `You logged ${agg.totalSessions} session${agg.totalSessions === 1 ? '' : 's'} across ${agg.siteList.length} website${agg.siteList.length === 1 ? '' : 's'}${topCat ? `, spending the most time in ${topCat.name} (${formatPercent(topCat.share, 0)})` : ''}.`
          : 'No usage data recorded for this period yet. Keep browsing and check back soon!'
      ),
      el(
        'div',
        { style: { display: 'flex', flexWrap: 'wrap', gap: '8px' } },
        el('span', { className: 'badge-pill badge-primary' }, createIcon('flame', 14), `${streak}-day streak`),
        agg.activeDays > 0
          ? el('span', { className: 'badge-pill badge-neutral' }, `${agg.activeDays} active day${agg.activeDays === 1 ? '' : 's'}`)
          : null,
        topCat
          ? el(
              'span',
              { className: 'badge-pill badge-neutral' },
              el('span', { className: 'cat-dot', style: { backgroundColor: topCat.color } }),
              `Top: ${topCat.name}`
            )
          : null
      )
    )
  );

  // Highlight Cards
  root.appendChild(
    el(
      'div',
      { className: 'recap-stats-grid' },
      el(
        'div',
        { className: 'kpi-card' },
        el('span', { className: 'kpi-title' }, 'Peak Hour'),
        el('div', { className: 'kpi-value' }, agg.peakHour.ms > 0 ? formatHourLabel(agg.peakHour.hour) : '—'),
        el('span', { className: 'kpi-sub' }, agg.peakHour.ms > 0 ? `${formatDuration(agg.peakHour.ms, 'compact')} total` : 'No peak yet')
      ),
      el(
        'div',
        { className: 'kpi-card' },
        el('span', { className: 'kpi-title' }, 'Busiest Day'),
        el('div', { className: 'kpi-value', style: { fontSize: '21px' } }, agg.busiestDay ? formatDayLabel(agg.busiestDay.dayKey, 'weekday') : '—'),
        el('span', { className: 'kpi-sub' }, agg.busiestDay ? formatDuration(agg.busiestDay.ms, 'compact') : 'No activity yet')
      ),
      el(
        'div',
        { className: 'kpi-card' },
        el('span', { className: 'kpi-title' }, 'Longest Session'),
        el('div', { className: 'kpi-value' }, agg.longestSessionMs > 0 ? formatDuration(agg.longestSessionMs, 'compact') : '—'),
        el('span', { className: 'kpi-sub' }, 'Single uninterrupted visit')
      ),
      el(
        'div',
        { className: 'kpi-card' },
        el('span', { className: 'kpi-title' }, 'Daily Average'),
        el('div', { className: 'kpi-value' }, formatDuration(agg.avgDailyMs, 'compact')),
        el('span', { className: 'kpi-sub' }, `Across ${range.dayKeys.length} day${range.dayKeys.length === 1 ? '' : 's'}`)
      )
    )
  );

  // Top 3 Podium
  const top3 = agg.siteList.slice(0, 3);
  if (top3.length > 0) {
    const podium = el(
      'div',
      { className: 'recap-top-sites' },
      ...top3.map((site, idx) =>
        el(
          'div',
          { className: 'podium-card' },
          el('span', { className: 'podium-rank' }, String(idx + 1)),
          createSiteAvatar(site.domain, site.iconUrl, site.name, 40),
          el(
            'div',
            { className: 'domain-cell-text', style: { flex: '1' } },
            el('span', { className: 'domain-cell-name' }, site.name),
            el('span', { className: 'domain-cell-sub tabular' }, `${formatDuration(site.ms, 'compact')} · ${formatPercent(site.share, 0)}`)
          )
        )
      )
    );
    root.appendChild(el('section', null, el('h2', { className: 'section-label' }, 'Top Websites'), podium));
  }

  // Hourly Rhythm Chart
  const rhythmCanvas = el('canvas');
  root.appendChild(
    el(
      'section',
      { className: 'm3-card' },
      el(
        'div',
        { className: 'card-head', style: { marginBottom: '12px' } },
        el('h2', { className: 'card-title' }, 'Hourly Rhythm'),
        el('span', { className: 'badge-pill badge-neutral' }, '24h distribution')
      ),
      el('div', { className: 'mini-chart-box', style: { height: '160px' } }, rhythmCanvas)
    )
  );

  requestAnimationFrame(() => {
    if (!rhythmCanvas.isConnected) return;
    const peakH = agg.peakHour.ms > 0 ? agg.peakHour.hour : -1;
    renderMiniBarChart(
      rhythmCanvas,
      agg.hourlyMs.map((ms, h) => ({
        label: h % 3 === 0 ? formatHourLabel(h, true) : '',
        value: ms,
        highlight: h === peakH,
      })),
      { scheme: ctx.scheme, height: 160 }
    );
  });
}

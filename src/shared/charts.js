import { actionKeys, formatDuration, formatPercent, el, clearEl } from './utils.js';

function getOrCreateTooltip(container) {
  let tip = container.querySelector('.chart-tooltip');
  if (!tip) {
    tip = el('div', { className: 'chart-tooltip hidden' });
    container.appendChild(tip);
  }
  return tip;
}

function positionTooltip(tip, container, x, y) {
  const cw = container.clientWidth;
  const ch = container.clientHeight;
  tip.classList.remove('hidden');
  const tw = tip.offsetWidth || 120;
  const th = tip.offsetHeight || 48;
  let left = x + 14;
  if (left + tw > cw - 8) left = x - tw - 14;
  left = Math.max(8, left);
  let top = y - th / 2;
  top = Math.max(8, Math.min(ch - th - 8, top));
  tip.style.left = `${Math.round(left)}px`;
  tip.style.top = `${Math.round(top)}px`;
}

function hideTooltip(tip) {
  if (tip) tip.classList.add('hidden');
}

function niceUpperBound(maxMs) {
  if (maxMs <= 0) return 3600_000;
  const minute = 60_000;
  const hour = 3600_000;
  const candidates = [
    1 * minute,
    2 * minute,
    5 * minute,
    10 * minute,
    15 * minute,
    20 * minute,
    30 * minute,
    45 * minute,
    1 * hour,
    1.5 * hour,
    2 * hour,
    3 * hour,
    4 * hour,
    6 * hour,
    8 * hour,
    12 * hour,
    16 * hour,
    24 * hour,
  ];
  for (const c of candidates) {
    if (maxMs <= c) return c;
  }
  return Math.ceil(maxMs / hour) * hour;
}

function drawSmoothLinePath(ctx, pts, baselineY, closeArea = false) {
  if (pts.length === 0) return;
  ctx.beginPath();
  if (closeArea) {
    ctx.moveTo(pts[0].x, baselineY);
    ctx.lineTo(pts[0].x, pts[0].y);
  } else {
    ctx.moveTo(pts[0].x, pts[0].y);
  }

  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i];
    const p1 = pts[i + 1];
    const cpX = (p0.x + p1.x) / 2;
    ctx.bezierCurveTo(cpX, p0.y, cpX, p1.y, p1.x, p1.y);
  }

  if (closeArea) {
    ctx.lineTo(pts[pts.length - 1].x, baselineY);
    ctx.closePath();
  }
}

function drawRoundedTopBar(ctx, x, y, w, h, r) {
  if (h <= 0) return;
  const rad = Math.min(r, w / 2, h);
  ctx.beginPath();
  ctx.moveTo(x, y + h);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h);
  ctx.closePath();
}

const cleanupMap = new WeakMap();

export function disposeCharts(root) {
  for (const canvas of root.querySelectorAll('canvas')) {
    cleanupMap.get(canvas)?.();
    cleanupMap.delete(canvas);
  }
}

function registerCleanup(canvas, fn) {
  const prev = cleanupMap.get(canvas);
  if (prev) prev();
  cleanupMap.set(canvas, fn);
}

/**
 * Interactive DPR-scaled Line/Area or Bar Chart.
 */
export function renderUsageChart(canvas, {
  labels = [],
  fullLabels = [],
  values = [],
  type = 'line',
  metric = 'time', // 'time' | 'sessions'
  scheme,
  emptyText = 'No usage recorded for this period yet.',
}) {
  const container = canvas.parentElement;
  if (!container) return;
  canvas.setAttribute('role','img');
  canvas.setAttribute('aria-label',values.map((v,i)=>(fullLabels[i]||labels[i])+' '+(metric==='time'?formatDuration(v,'full'):v)).join(', ')||emptyText);
  const tip = getOrCreateTooltip(container);
  let hoverIdx = -1;
  let lastW = 0;
  let lastH = 0;

  const draw = () => {
    const width = Math.max(240, Math.floor(container.clientWidth));
    const height = Math.max(210, Math.floor(container.clientHeight));
    lastW = width;
    lastH = height;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    canvas.width = width * dpr;
    canvas.height = height * dpr;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;

    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const padLeft = 52;
    const padRight = 18;
    const padTop = 18;
    const padBottom = 46;
    const chartW = Math.max(40, width - padLeft - padRight);
    const chartH = Math.max(40, height - padTop - padBottom);
    const baselineY = padTop + chartH;

    const rawMax = values.length ? Math.max(...values, 0) : 0;
    const yMax = metric === 'sessions'
      ? Math.max(4, Math.ceil(rawMax / 4) * 4)
      : niceUpperBound(rawMax);

    // Gridlines
    const ticks = 4;
    ctx.font = '500 11px "Segoe UI", system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    for (let i = 0; i <= ticks; i++) {
      const ratio = i / ticks;
      const y = baselineY - ratio * chartH;
      const val = yMax * ratio;

      ctx.beginPath();
      ctx.strokeStyle = scheme.chartGrid;
      ctx.lineWidth = 1;
      if (i > 0) ctx.setLineDash([3, 4]);
      else ctx.setLineDash([]);
      ctx.moveTo(padLeft, y);
      ctx.lineTo(padLeft + chartW, y);
      ctx.stroke();

      ctx.setLineDash([]);
      ctx.fillStyle = scheme.onSurfaceVariant;
      ctx.textAlign = 'right';
      const labelText = metric === 'sessions'
        ? String(Math.round(val))
        : formatDuration(val, 'axis');
      ctx.fillText(labelText, padLeft - 8, y);
    }

    if (values.length === 0) {
      ctx.fillStyle = scheme.onSurfaceVariant;
      ctx.textAlign = 'center';
      ctx.font = '500 13px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(emptyText, padLeft + chartW / 2, padTop + chartH / 2);
      return;
    }

    const count = values.length;
    const stepX = count > 1 ? chartW / (count - 1) : chartW;
    const barSlot = chartW / count;

    // Subtle vertical guides
    const maxLabels = Math.max(4, Math.floor(chartW / 48));
    const labelStride = Math.max(1, Math.ceil(count / maxLabels));

    ctx.textAlign = 'center';
    for (let i = 0; i < count; i++) {
      const x = type === 'bar'
        ? padLeft + i * barSlot + barSlot / 2
        : count === 1 ? padLeft + chartW / 2 : padLeft + i * stepX;

      const rem = (count - 1) % labelStride;
      if (i % labelStride === 0 || i === count - 1) {
        if (i !== count - 1 || rem === 0 || rem >= Math.ceil(labelStride / 2) || i === 0) {
          ctx.save();
          ctx.translate(x, baselineY + 12);
          ctx.rotate(-Math.PI / 5);
          ctx.fillStyle = i === hoverIdx ? scheme.primary : scheme.onSurfaceVariant;
          ctx.textAlign = 'right';
          ctx.font = `${i === hoverIdx ? '600' : '500'} 10.5px "Segoe UI", system-ui, sans-serif`;
          ctx.fillText(labels[i] || '', 4, 4);
          ctx.restore();
        }
      }
    }

    if (type === 'bar') {
      const barW = Math.max(4, Math.min(34, barSlot * 0.62));
      for (let i = 0; i < count; i++) {
        const val = values[i] || 0;
        const h = (val / yMax) * chartH;
        const x = padLeft + i * barSlot + (barSlot - barW) / 2;
        const y = baselineY - h;

        // Subtle track
        if (i === hoverIdx) {
          ctx.fillStyle = scheme.stateHover;
          ctx.fillRect(padLeft + i * barSlot + 1, padTop, barSlot - 2, chartH);
        }

        const grad = ctx.createLinearGradient(0, y, 0, baselineY);
        grad.addColorStop(0, i === hoverIdx ? scheme.primary : scheme.chartLine);
        grad.addColorStop(1, i === hoverIdx ? scheme.primaryContainer : scheme.chartFillTop);
        ctx.fillStyle = grad;
        drawRoundedTopBar(ctx, x, y, barW, h, 8);
        ctx.fill();
      }
    } else {
      const pts = values.map((v, i) => ({
        x: count === 1 ? padLeft + chartW / 2 : padLeft + i * stepX,
        y: baselineY - ((v || 0) / yMax) * chartH,
        v: v || 0,
      }));

      // Vertical hover line
      if (hoverIdx >= 0 && hoverIdx < pts.length) {
        const hp = pts[hoverIdx];
        ctx.beginPath();
        ctx.strokeStyle = scheme.outlineVariant;
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 3]);
        ctx.moveTo(hp.x, padTop);
        ctx.lineTo(hp.x, baselineY);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Area fill
      if (pts.length > 1) {
        const areaGrad = ctx.createLinearGradient(0, padTop, 0, baselineY);
        areaGrad.addColorStop(0, scheme.chartFillTop);
        areaGrad.addColorStop(1, scheme.chartFillBottom);
        drawSmoothLinePath(ctx, pts, baselineY, true);
        ctx.fillStyle = areaGrad;
        ctx.fill();

        // Stroke line
        drawSmoothLinePath(ctx, pts, baselineY, false);
        ctx.strokeStyle = scheme.chartLine;
        ctx.lineWidth = 2.6;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.stroke();
      }

      // Points
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i];
        const isHover = i === hoverIdx;
        if (p.v > 0 || isHover || count <= 24) {
          ctx.beginPath();
          ctx.arc(p.x, p.y, isHover ? 6 : count <= 24 ? 3.2 : 2.5, 0, Math.PI * 2);
          ctx.fillStyle = isHover ? scheme.primary : p.v > 0 ? scheme.chartLine : scheme.outline;
          ctx.fill();
          if (isHover || p.v > 0) {
            ctx.strokeStyle = scheme.surfaceContainer;
            ctx.lineWidth = 2;
            ctx.stroke();
          }
        }
      }
    }

    if (rawMax === 0) {
      ctx.fillStyle = scheme.onSurfaceVariant;
      ctx.textAlign = 'center';
      ctx.font = '500 12.5px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(emptyText, padLeft + chartW / 2, padTop + chartH * 0.45);
    }

    // Store layout geometry for pointer interaction
    canvas._chartMeta = { padLeft, padRight, padTop, chartW, chartH, count, stepX, barSlot, type };
  };

  const onMove = (e) => {
    const meta = canvas._chartMeta;
    if (!meta || meta.count === 0) return;
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;

    if (mx < meta.padLeft - 8 || mx > meta.padLeft + meta.chartW + 8 || my < meta.padTop - 8 || my > meta.padTop + meta.chartH + 14) {
      if (hoverIdx !== -1) {
        hoverIdx = -1;
        hideTooltip(tip);
        draw();
      }
      return;
    }

    let idx;
    if (meta.type === 'bar') {
      idx = Math.floor((mx - meta.padLeft) / meta.barSlot);
    } else {
      idx = meta.count === 1 ? 0 : Math.round((mx - meta.padLeft) / meta.stepX);
    }
    idx = Math.max(0, Math.min(meta.count - 1, idx));

    const val = values[idx] || 0;
    clearEl(tip);
    tip.appendChild(el('div', { className: 'chart-tooltip-title' }, fullLabels[idx] || labels[idx] || ''));
    tip.appendChild(
      el(
        'div',
        { className: 'chart-tooltip-value' },
        metric === 'sessions'
          ? `${Math.round(val)} session${Math.round(val) === 1 ? '' : 's'}`
          : formatDuration(val, 'full')
      )
    );
    positionTooltip(tip, container, mx, Math.max(24, my));

    if (idx !== hoverIdx) {
      hoverIdx = idx;
      draw();
    }
  };

  const onLeave = () => {
    if (hoverIdx !== -1) {
      hoverIdx = -1;
      draw();
    }
    hideTooltip(tip);
  };

  canvas.addEventListener('mousemove', onMove);
  canvas.addEventListener('mouseleave', onLeave);

  const ro = new ResizeObserver(() => {
    if (!canvas.isConnected) {
      ro.disconnect();
      return;
    }
    const w = Math.floor(container.clientWidth);
    const h = Math.floor(container.clientHeight);
    if (w > 0 && h > 0 && (w !== lastW || h !== lastH)) {
      draw();
    }
  });
  ro.observe(container);

  registerCleanup(canvas, () => {
    canvas.removeEventListener('mousemove', onMove);
    canvas.removeEventListener('mouseleave', onLeave);
    ro.disconnect();
    hideTooltip(tip);
  });

  draw();
}

/**
 * Interactive Pie / Donut chart with synchronized legend.
 */
export function renderPieChart(canvas, legendEl, slices = [], {
  scheme,
  donutRatio = 0, // 0 for full pie (like screenshot), 0.52 for donut
  emptyText = 'No data yet',
  onSliceClick = null,
}) {
  const container = canvas.parentElement;
  if (!container) return;
  const tip = getOrCreateTooltip(container);
  let hoverIdx = -1;

  canvas.setAttribute('aria-hidden','true'); // legend exposes the same data
  const total = slices.reduce((sum, s) => sum + (s.value || 0), 0);
  let lastSize = 0;

  const buildLegend = () => {
    if (!legendEl) return;
    clearEl(legendEl);
    if (slices.length === 0 || total <= 0) {
      legendEl.appendChild(el('div', { className: 'pie-empty-legend' }, emptyText));
      return;
    }

    slices.forEach((s, idx) => {
      const pct = total > 0 ? (s.value / total) * 100 : 0;
      const item = el(
        'div',
        {
          role:onSliceClick && s.site!==null ? 'button':null,
          tabindex:onSliceClick && s.site!==null ? 0:null,
          onKeydown:onSliceClick && s.site!==null ? actionKeys:null,
          className: `pie-legend-item${hoverIdx === idx ? ' active' : ''}`,
          onMouseenter: () => {
            hoverIdx = idx;
            updateLegendActive();
            draw();
          },
          onMouseleave: () => {
            hoverIdx = -1;
            updateLegendActive();
            hideTooltip(tip);
            draw();
          },
          onClick: onSliceClick ? () => onSliceClick(s) : null,
        },
        el('span', { className: 'pie-legend-dot', style: { backgroundColor: s.color } }),
        el('span', { className: 'pie-legend-label', title: s.label }, s.label),
        el('span', { className: 'pie-legend-pct' }, formatPercent(pct, 1))
      );
      legendEl.appendChild(item);
    });
  };

  const updateLegendActive = () => {
    if (!legendEl) return;
    const nodes = legendEl.querySelectorAll('.pie-legend-item');
    nodes.forEach((n, i) => n.classList.toggle('active', i === hoverIdx));
  };

  let arcs = [];

  const draw = () => {
    const size = Math.max(150, Math.min(210, Math.floor(container.clientWidth || 210)));
    lastSize = size;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    canvas.style.width = `${size}px`;
    canvas.style.height = `${size}px`;

    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);

    const cx = size / 2;
    const cy = size / 2;
    const baseR = size / 2 - 12;
    const innerR = baseR * donutRatio;

    if (total <= 0 || slices.length === 0) {
      ctx.beginPath();
      ctx.arc(cx, cy, baseR, 0, Math.PI * 2);
      ctx.fillStyle = scheme.surfaceContainerHigh;
      ctx.fill();
      if (innerR > 0) {
        ctx.beginPath();
        ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
        ctx.fillStyle = scheme.surfaceContainer;
        ctx.fill();
      }
      ctx.fillStyle = scheme.onSurfaceVariant;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '500 12px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(emptyText, cx, cy);
      arcs = [];
      return;
    }

    let angle = -Math.PI / 2;
    arcs = [];

    slices.forEach((s, idx) => {
      const val = s.value || 0;
      if (val <= 0) return;
      const sweep = (val / total) * Math.PI * 2;
      const mid = angle + sweep / 2;
      const isHover = idx === hoverIdx;
      const offset = isHover ? 6 : 0;
      const ox = Math.cos(mid) * offset;
      const oy = Math.sin(mid) * offset;
      const r = baseR + (isHover ? 2 : 0);

      ctx.beginPath();
      ctx.moveTo(cx + ox + Math.cos(angle) * innerR, cy + oy + Math.sin(angle) * innerR);
      ctx.arc(cx + ox, cy + oy, r, angle, angle + sweep);
      if (innerR > 0) {
        ctx.arc(cx + ox, cy + oy, innerR, angle + sweep, angle, true);
      } else {
        ctx.lineTo(cx + ox, cy + oy);
      }
      ctx.closePath();
      ctx.fillStyle = s.color;
      ctx.fill();

      // Subtle crisp divider matching surface
      if (slices.length > 1) {
        ctx.strokeStyle = scheme.surfaceContainer;
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      arcs.push({ idx, s, start: angle, end: angle + sweep, mid, pct: (val / total) * 100 });
      angle += sweep;
    });

    // Percentage labels on visible slices
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const a of arcs) {
      if (a.pct < 5.5) continue;
      const labelR = innerR > 0 ? (innerR + baseR) / 2 : baseR * 0.62;
      const lx = cx + Math.cos(a.mid) * labelR;
      const ly = cy + Math.sin(a.mid) * labelR;
      ctx.font = '700 11px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = pickContrastText(a.s.color);
      ctx.fillText(formatPercent(a.pct, 1), lx, ly);
    }

    if (innerR > 0) {
      ctx.fillStyle = scheme.onSurface;
      ctx.font = '700 14px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(formatDuration(total, 'compact'), cx, cy - 6);
      ctx.fillStyle = scheme.onSurfaceVariant;
      ctx.font = '500 10.5px "Segoe UI", system-ui, sans-serif';
      ctx.fillText('Total', cx, cy + 11);
    }
  };

  const hitTest = (mx, my) => {
    const size = parseFloat(canvas.style.width) || 210;
    const cx = size / 2;
    const cy = size / 2;
    const baseR = size / 2 - 12;
    const innerR = baseR * donutRatio;
    const dx = mx - cx;
    const dy = my - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > baseR + 8 || dist < innerR - 2) return null;

    let ang = Math.atan2(dy, dx);
    if (ang < -Math.PI / 2) ang += Math.PI * 2;
    return arcs.find((a) => ang >= a.start && ang <= a.end) || null;
  };

  const onMove = (e) => {
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const hit = hitTest(mx, my);
    const nextIdx = hit ? hit.idx : -1;

    if (hit) {
      canvas.style.cursor = onSliceClick ? 'pointer' : 'default';
      clearEl(tip);
      tip.appendChild(el('div', { className: 'chart-tooltip-title' }, hit.s.label));
      tip.appendChild(
        el(
          'div',
          { className: 'chart-tooltip-value' },
          `${formatDuration(hit.s.value, 'full')} · ${formatPercent(hit.pct, 1)}`
        )
      );
      positionTooltip(tip, container, mx, my);
    } else {
      canvas.style.cursor = 'default';
      hideTooltip(tip);
    }

    if (nextIdx !== hoverIdx) {
      hoverIdx = nextIdx;
      updateLegendActive();
      draw();
    }
  };

  const onLeave = () => {
    hoverIdx = -1;
    updateLegendActive();
    hideTooltip(tip);
    draw();
  };

  const onClick = (e) => {
    if (!onSliceClick) return;
    const rect = canvas.getBoundingClientRect();
    const hit = hitTest(e.clientX - rect.left, e.clientY - rect.top);
    if (hit) onSliceClick(hit.s);
  };

  canvas.addEventListener('mousemove', onMove);
  canvas.addEventListener('mouseleave', onLeave);
  canvas.addEventListener('click', onClick);

  const ro = new ResizeObserver(() => {
    if (!canvas.isConnected) {
      ro.disconnect();
      return;
    }
    const nextSize = Math.max(150, Math.min(210, Math.floor(container.clientWidth || 210)));
    if (nextSize !== lastSize) draw();
  });
  ro.observe(container);

  registerCleanup(canvas, () => {
    canvas.removeEventListener('mousemove', onMove);
    canvas.removeEventListener('mouseleave', onLeave);
    canvas.removeEventListener('click', onClick);
    ro.disconnect();
    hideTooltip(tip);
  });

  buildLegend();
  draw();
}

/**
 * Compact rounded bar chart for Site Details and Recap views.
 */
export function renderMiniBarChart(canvas, items = [], { scheme, height = 130 }) {
  const container = canvas.parentElement;
  if (!container) return;
  canvas.setAttribute('role','img');
  canvas.setAttribute('aria-label',items.map((v,i)=>(v.label||String(i))+' '+formatDuration(v.value,'full')).join(', '));
  let lastW = 0;

  const draw = () => {
    const width = Math.max(200, Math.floor(container.clientWidth || 320));
    lastW = width;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;

    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const padX = 8;
    const padTop = 10;
    const padBottom = 22;
    const chartW = width - padX * 2;
    const chartH = height - padTop - padBottom;
    const baselineY = padTop + chartH;

    const maxVal = Math.max(...items.map((i) => i.value || 0), 1);
    const slot = chartW / Math.max(1, items.length);
    const barW = Math.max(4, Math.min(24, slot * 0.64));
    const stride = Math.max(1, Math.ceil(items.length / 8));

    items.forEach((item, i) => {
      const h = ((item.value || 0) / maxVal) * chartH;
      const x = padX + i * slot + (slot - barW) / 2;
      const y = baselineY - h;

      // Track
      ctx.fillStyle = scheme.surfaceContainerHighest;
      drawRoundedTopBar(ctx, x, padTop, barW, chartH, 6);
      ctx.fill();

      if (h > 0) {
        ctx.fillStyle = item.highlight ? scheme.tertiary : scheme.primary;
        drawRoundedTopBar(ctx, x, y, barW, Math.max(3, h), 6);
        ctx.fill();
      }

      if (i % stride === 0 || i === items.length - 1) {
        ctx.fillStyle = scheme.onSurfaceVariant;
        ctx.font = '500 10px "Segoe UI", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(item.label || '', padX + i * slot + slot / 2, height - 6);
      }
    });
  };

  const ro = new ResizeObserver(() => {
    if (!canvas.isConnected) {
      ro.disconnect();
      return;
    }
    const w = Math.floor(container.clientWidth || 320);
    if (w !== lastW) draw();
  });
  ro.observe(container);
  registerCleanup(canvas, () => ro.disconnect());
  draw();
}

function pickContrastText(hex) {
  if (!hex || typeof hex !== 'string') return '#1C1B1F';
  const cleaned = hex.replace('#', '');
  if (cleaned.length !== 6) return '#1C1B1F';
  const r = parseInt(cleaned.slice(0, 2), 16);
  const g = parseInt(cleaned.slice(2, 4), 16);
  const b = parseInt(cleaned.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.58 ? '#1B1922' : '#FFFFFF';
}

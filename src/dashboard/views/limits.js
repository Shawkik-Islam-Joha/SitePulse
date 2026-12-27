import { isLocalFile } from '../../shared/local-files.js';
import { historyView } from '../../shared/limit-history.js';
import { createIcon, createSiteAvatar } from '../../shared/icons.js';
import { getDayState, deleteLimit, toggleLimit, upsertLimit } from '../../shared/storage.js';
import {
  el,
  formatDuration,
  generateId,
  getDayKey,
  getFriendlyName,
  getLimitUsedMs,
  isLimitActiveOnDate,
  normalizeDomainInput, validDay, showFailure,
} from '../../shared/utils.js';

const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function openLimitModal(ctx, existing = null) {
  let type = existing?.type || 'site';
  const initialMins = Math.round((existing?.limitMs || 30 * 60_000) / 60_000);
  const selectedDays = new Set(existing?.daysOfWeek?.length ? existing.daysOfWeek : [0, 1, 2, 3, 4, 5, 6]);

  const knownDomains = [...new Set(Object.values(ctx.state.days).flatMap(day=>Object.keys(day?.sites||{})))].filter(key => !isLocalFile(key)).sort().slice(0,1000);
  const domainInput = el('input', {
    type: 'text',
    className: 'm3-input',
    placeholder: 'e.g. reddit.com or youtube.com',
    value: type === 'site' ? existing?.target || '' : '',
    'aria-label':'Website domain', list: 'sitepulse-domains-list',
  });
  const datalist = el(
    'datalist',
    { id: 'sitepulse-domains-list' },
    ...knownDomains.map((d) => el('option', { value: d }))
  );

  const catSelect = el(
    'select',
    { className: 'm3-select', 'aria-label':'Category' },
    ...ctx.state.categories
      .filter((c) => c.id !== 'uncategorized')
      .map((c) => el('option', { value: c.id, selected: type === 'category' && existing?.target === c.id }, c.name))
  );

  const hoursInput = el('input', {
    type: 'number',
    className: 'm3-input',
    min: '0',
    max:'23', 'aria-label':'Hours', step:'1', required:true,
    value: String(Math.floor(initialMins / 60)),
  });
  const minsInput = el('input', {
    type: 'number',
    className: 'm3-input',
    min: '0',
    max:'59', 'aria-label':'Minutes', step:'1', required:true,
    value: String(initialMins % 60),
  });

  const warnSelect = el(
    'select',
    { className: 'm3-select', 'aria-label':'Warning notification' },
    el('option', { value: '0', selected: existing?.warnPercent === 0 }, 'No warning notification'),
    el('option', { value: '75', selected: existing?.warnPercent === 75 }, 'Warn at 75%'),
    el('option', { value: '80', selected: (existing?.warnPercent ?? 80) === 80 }, 'Warn at 80%'),
    el('option', { value: '90', selected: existing?.warnPercent === 90 }, 'Warn at 90%')
  );

  let strict = Boolean(existing?.strict);
  const strictBtn = el(
    'button',
    {
      type: 'button',
      className: 'm3-switch m3-switch-sm',
      role: 'switch',
      'aria-checked': String(strict), 'aria-label':'Strict mode',
      onClick: () => {
        strict = !strict;
        strictBtn.setAttribute('aria-checked', String(strict));
      },
    },
    el('span', { className: 'm3-switch-thumb' })
  );

  const targetContainer = el('div', { className: 'field-group' });
  const renderTargetInput = () => {
    typeSiteBtn.setAttribute('aria-pressed', String(type === 'site'));
    typeCatBtn.setAttribute('aria-pressed', String(type === 'category'));
    while (targetContainer.firstChild) targetContainer.firstChild.remove();
    if (type === 'site') {
      targetContainer.appendChild(el('label', { className: 'field-label' }, 'Website domain'));
      targetContainer.appendChild(domainInput);
      targetContainer.appendChild(datalist);
    } else {
      targetContainer.appendChild(el('label', { className: 'field-label' }, 'Category'));
      targetContainer.appendChild(catSelect);
    }
  };

  const typeSiteBtn = el(
    'button',
    {
      type: 'button',
      className: `segmented-btn${type === 'site' ? ' active' : ''}`,
      onClick: () => {
        type = 'site';
        typeSiteBtn.classList.add('active');
        typeCatBtn.classList.remove('active');
        renderTargetInput();
      },
    },
    'Website'
  );
  const typeCatBtn = el(
    'button',
    {
      type: 'button',
      className: `segmented-btn${type === 'category' ? ' active' : ''}`,
      onClick: () => {
        type = 'category';
        typeCatBtn.classList.add('active');
        typeSiteBtn.classList.remove('active');
        renderTargetInput();
      },
    },
    'Category'
  );

  renderTargetInput();

  const dayRow = el('div', { className: 'day-toggle-row' });
  DAY_LABELS.forEach((lbl, idx) => {
    const btn = el(
      'button',
      {
        type: 'button',
        'aria-pressed':String(selectedDays.has(idx)),
        className: `day-toggle${selectedDays.has(idx) ? ' active' : ''}`,
        onClick: () => {
          if (selectedDays.has(idx)) {
            if (selectedDays.size > 1) {
              selectedDays.delete(idx);
              btn.classList.remove('active');
            }
          } else {
            selectedDays.add(idx);
            btn.classList.add('active');
          }
          btn.setAttribute('aria-pressed',String(selectedDays.has(idx)));
        },
      },
      lbl
    );
    dayRow.appendChild(btn);
  });

  const errorText = el('div', {
    className:'field-hint hidden', role:'alert',
    style: { color: 'var(--md-sys-color-error)', fontWeight: '600' },
  });

  const body = el(
    'div',
    { style: { display: 'flex', flexDirection: 'column', gap: '16px' } },
    el('div', { className: 'field-group' }, el('label', { className: 'field-label' }, 'Limit type'), el('div', { className: 'segmented' }, typeSiteBtn, typeCatBtn)),
    targetContainer,
    el(
      'div',
      { className: 'field-row' },
      el('div', { className: 'field-group' }, el('label', { className: 'field-label' }, 'Hours'), hoursInput),
      el('div', { className: 'field-group' }, el('label', { className: 'field-label' }, 'Minutes'), minsInput)
    ),
    el('div', { className: 'field-group' }, el('label', { className: 'field-label' }, 'Active days'), dayRow),
    el('div', { className: 'field-group' }, el('label', { className: 'field-label' }, 'Warning notification'), warnSelect),
    el(
      'div',
      { className: 'settings-row', style: { padding: '4px 0 0', border: 'none' } },
      el(
        'div',
        { className: 'settings-row-text' },
        el('span', { className: 'settings-row-title', style: { fontSize: '13.5px' } }, 'Strict mode'),
        el('span', { className: 'settings-row-desc' }, 'Disable the 5-minute snooze for this limit')
      ),
      strictBtn
    ),
    errorText
  );

  const onSave = async () => {
    const target = type === 'site' ? normalizeDomainInput(domainInput.value) : catSelect.value;
    if (!target) {
      errorText.textContent = 'Please enter a valid website domain (e.g. reddit.com).';
      errorText.classList.remove('hidden');
      return;
    }
    if (!hoursInput.checkValidity() || !minsInput.checkValidity()) {
      errorText.textContent='Enter whole hours (0–23) and minutes (0–59).';
      errorText.classList.remove('hidden');
      return;
    }
    const hrs=Number(hoursInput.value);
    const mins=Number(minsInput.value);
    const totalMs = (hrs * 60 + mins) * 60_000;
    if (totalMs < 60_000) {
      errorText.textContent = 'Daily limit must be at least 1 minute.';
      errorText.classList.remove('hidden');
      return;
    }

    try {
      await upsertLimit({
        id: existing?.id || generateId('lim'),
        type,
        target,
        limitMs: totalMs,
        enabled: existing ? existing.enabled : true,
        strict,
        warnPercent: Number(warnSelect.value),
        daysOfWeek: Array.from(selectedDays).sort((a, b) => a - b),
      }, Boolean(existing), existing);
    } catch (error) {
      if (!errorText.isConnected) throw error;
      errorText.textContent = error.message;
      errorText.classList.remove('hidden');
      return;
    }

    ctx.closeModal();
    ctx.showToast(existing ? 'Limit updated' : 'Daily limit added');
    await ctx.refresh(true);
  };

  ctx.openModal({
    title: existing ? 'Edit Usage Limit' : 'New Usage Limit',
    body,
    footer: [
      el('button', { className: 'm3-btn m3-btn-text', onClick: () => ctx.closeModal() }, 'Cancel'),
      el('button', { className: 'm3-btn m3-btn-filled', onClick: onSave }, existing ? 'Save Changes' : 'Add Limit'),
    ],
  });
}

function openHistory(ctx) {
  const today = getDayKey();
  const input = el('input', {
    type: 'date', className: 'm3-input m3-input-sm',
    'aria-label': 'Limit history date', max: today, value: today
  });
  const records = el('div', null, historyView(ctx.state, today));
  let request = 0;
  input.addEventListener('change', async () => {
    const ticket = ++request;
    const date = input.value;
    if (!validDay(date) || date > today) {
      records.textContent = 'Choose today or a previous date.';
      return;
    }
    records.textContent = 'Loading…';
    try {
      const state = await getDayState([date]);
      if (ticket === request) records.replaceChildren(historyView(state, date));
    } catch (error) {
      if (ticket !== request) return;
      records.textContent = 'Could not read this date.';
      showFailure(error);
    }
  });
  ctx.openModal({
    title: 'Limit history',
    body: el('div', null, el('label', { className: 'settings-row' }, 'Review date', input), records)
  });
}

export async function renderLimitsView(root, ctx) {
  const limits = ctx.state.limits || [];
  const todayKey = getDayKey();
  const todayData = ctx.state.days?.[todayKey];
  const validCatIds = new Set(ctx.state.categories.map((c) => c.id));
  const nowDate = new Date();
  const now = nowDate.getTime();

  const header = el(
    'header',
    { className: 'page-header' },
    el(
      'div',
      { className: 'page-title-group' },
      el('h1', { className: 'page-title' }, 'Usage Limits'),
      el('p', { className: 'page-subtitle' }, 'Set daily budgets for individual sites or entire categories. Website limits match the exact host, ignoring www. Resets at midnight.')
    ),
    el(
      'div',
      { className: 'toolbar-controls' },
      el('button', { type: 'button', className: 'm3-btn m3-btn-outlined', onClick: () => openHistory(ctx) },
        'Limit history'),
      el(
        'button',
        { className: 'm3-btn m3-btn-filled', onClick: () => openLimitModal(ctx, null) },
        createIcon('plus', 18),
        'Add Limit'
      )
    )
  );
  root.appendChild(header);

  if (limits.length === 0) {
    root.appendChild(
      el(
        'section',
        { className: 'm3-card' },
        el(
          'div',
          { className: 'empty-state' },
          el('div', { className: 'empty-state-icon' }, createIcon('speed', 28)),
          el('h3', { className: 'empty-state-title' }, 'No usage limits configured'),
          el(
            'p',
            { className: 'empty-state-desc' },
            'Create a daily cap for distracting sites like Social Media or Entertainment to get gentle reminders and automatic pause screens.'
          ),
          el(
            'button',
            {
              className: 'm3-btn m3-btn-primary-tonal',
              style: { marginTop: '6px' },
              onClick: () => openLimitModal(ctx, null),
            },
            createIcon('plus', 17),
            'Create your first limit'
          )
        )
      )
    );
    return;
  }

  const grid = el('div', { className: 'limits-grid' });
  for (const limit of limits) {
    const usedMs = getLimitUsedMs(limit, todayData, ctx.state.domainCategories, validCatIds);
    const limitMs = Math.max(60_000, limit.limitMs || 0);
    const pct = Math.min(100, (usedMs / limitMs) * 100);
    const activeToday = isLimitActiveOnDate(limit, nowDate);
    const snoozed = Number(ctx.state.snoozes?.[limit.id] || 0) > now;
    const fillClass = pct >= 100 ? 'danger' : pct >= 80 ? 'warn' : '';

    let avatar;
    let displayName;
    let metaLine;

    if (limit.type === 'site') {
      displayName = getFriendlyName(limit.target, ctx.state.domainMeta);
      avatar = createSiteAvatar(limit.target, ctx.state.domainMeta?.[limit.target]?.iconUrl || '', displayName, 40);
      metaLine = `Site · ${limit.target}`;
    } else {
      const cat = ctx.state.categories.find((c) => c.id === limit.target);
      displayName = cat?.name || limit.target;
      avatar = el(
        'div',
        {
          className: 'cat-icon-badge',
          style: { backgroundColor: `${cat?.color || '#938F99'}30`, color: cat?.color || '#938F99' },
        },
        createIcon(cat?.icon || 'category', 20)
      );
      metaLine = 'Category limit';
    }

    const toggle = el(
      'button',
      {
        className: 'm3-switch m3-switch-sm',
        role: 'switch',
        'aria-checked': String(Boolean(limit.enabled)),
        'aria-label': `Toggle ${displayName} limit`,
        onClick: async () => {
          await toggleLimit(limit.id, !limit.enabled, limit);
          ctx.showToast(!limit.enabled ? `Enabled limit for ${displayName}` : `Paused limit for ${displayName}`);
          await ctx.refresh(true);
        },
      },
      el('span', { className: 'm3-switch-thumb' })
    );

    const statusBadge = !limit.enabled
      ? el('span', { className: 'badge-pill badge-neutral' }, 'Paused')
      : snoozed
        ? el('span', { className: 'badge-pill badge-warning' }, 'Snoozed')
        : !activeToday
          ? el('span', { className: 'badge-pill badge-neutral' }, 'Off today')
          : pct >= 100
            ? el('span', { className: 'badge-pill badge-error' }, 'Reached')
            : el('span', { className: 'badge-pill badge-success' }, `${formatDuration(Math.max(0, limitMs - usedMs), 'compact')} left`);

    const dayPills = el(
      'div',
      { className: 'limit-card-days' },
      ...DAY_LABELS.map((lbl, idx) =>
        el(
          'span',
          {
            className: `day-pill${!limit.daysOfWeek?.length || limit.daysOfWeek.includes(idx) ? ' on' : ''}`,
          },
          lbl[0]
        )
      ),
      limit.strict ? el('span', { className: 'badge-pill badge-error' }, createIcon('lock', 12), 'Strict') : null
    );

    grid.appendChild(
      el(
        'article',
        { className: 'm3-card limit-card' },
        el(
          'div',
          { className: 'limit-card-top' },
          el(
            'div',
            { className: 'limit-card-identity' },
            avatar,
            el(
              'div',
              { className: 'limit-card-titles' },
              el('span', { className: 'limit-card-name' }, displayName),
              el('span', { className: 'limit-card-meta' }, metaLine)
            )
          ),
          toggle
        ),
        el(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: '8px' } },
          el(
            'div',
            { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '13px' } },
            el('span', { className: 'tabular', style: { fontWeight: '700' } }, `${formatDuration(usedMs, 'compact')} / ${formatDuration(limitMs, 'compact')}`),
            statusBadge
          ),
          el(
            'div',
            { className: 'progress-track', style: { height: '7px' } },
            el('div', { className: `progress-fill ${fillClass}`, style: { width: `${pct}%` } })
          )
        ),
        dayPills,
        el(
          'div',
          { className: 'limit-card-foot' },
          el('span', { className: 'limit-card-meta' }, limit.warnPercent ? `Notify at ${limit.warnPercent}%` : 'No warning'),
          el(
            'div',
            { style: { display: 'flex', gap: '6px' } },
            el(
              'button',
              {
                className: 'm3-icon-btn m3-icon-btn-sm',
                title: 'Edit limit', 'aria-label': `Edit limit for ${displayName}`,
                onClick: () => openLimitModal(ctx, limit),
              },
              createIcon('edit', 17)
            ),
            el(
              'button',
              {
                className: 'm3-icon-btn m3-icon-btn-sm',
                title: 'Delete limit', 'aria-label': `Delete limit for ${displayName}`,
                onClick: async () => {
                  const ok = await ctx.confirmDialog({
                    title: 'Delete usage limit?',
                    message: `Remove the daily limit for ${displayName}?`,
                    confirmLabel: 'Delete',
                    danger: true,
                  });
                  if (ok) {
                    await deleteLimit(limit.id, limit);
                    ctx.showToast('Limit deleted');
                    await ctx.refresh(true);
                  }
                },
              },
              createIcon('trash', 17)
            )
          )
        )
      )
    );
  }

  root.appendChild(grid);
}

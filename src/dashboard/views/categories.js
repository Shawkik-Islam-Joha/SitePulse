import { isLocalFile } from '../../shared/local-files.js';
import { createIcon, createSiteAvatar } from '../../shared/icons.js';
import {
  resetDomainCategories,
  upsertCategory, deleteCategory,
  setDomainCategory,
} from '../../shared/storage.js';
import {
  aggregateRange,
  el,
  formatDuration,
  generateId,
  getDateRange,
  getDayKey,
  getFriendlyName,
  resolveCategoryId,
} from '../../shared/utils.js';

const COLOR_OPTIONS = [
  '#D0BCFF',
  '#A8C7FA',
  '#80D8D0',
  '#A6D4A0',
  '#F6C87A',
  '#F2B8B5',
  '#FFB2C1',
  '#B5C7FF',
  '#9EE3BD',
  '#CBC4CF',
];

const ICON_OPTIONS = [
  'work',
  'code',
  'forum',
  'play_circle',
  'chat',
  'newspaper',
  'shopping_bag',
  'school',
  'account_balance',
  'search',
  'globe',
  'bolt',
  'category',
];

let searchText = '';
let pageSize=60;
let filterCatId = 'all';

function openCategoryModal(ctx, existing = null) {
  let color = existing?.color || COLOR_OPTIONS[0];
  let iconName = existing?.icon || 'category';

  const nameInput = el('input', {
    type: 'text',
    className: 'm3-input',
    'aria-label':'Category name', placeholder: 'e.g. Research, Gaming, Design',
    value: existing?.name || '',
    maxLength: 32,
  });

  const colorRow = el('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '8px' } });
  const renderColors = () => {
    while (colorRow.firstChild) colorRow.firstChild.remove();
    for (const hex of COLOR_OPTIONS) {
      colorRow.appendChild(
        el('button', {
          type: 'button',
          'aria-label': hex, 'aria-pressed':String(hex===color),
          style: {
            width: '30px',
            height: '30px',
            borderRadius: '50%',
            backgroundColor: hex,
            border: hex === color ? '3px solid var(--md-sys-color-on-surface)' : '2px solid transparent',
            cursor: 'pointer',
          },
          onClick: () => {
            color = hex;
            renderColors();
            colorRow.querySelector('[aria-pressed=true]')?.focus();
          },
        })
      );
    }
  };
  renderColors();

  const iconRow = el('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '6px' } });
  const renderIcons = () => {
    while (iconRow.firstChild) iconRow.firstChild.remove();
    for (const ic of ICON_OPTIONS) {
      iconRow.appendChild(
        el(
          'button',
          {
            type: 'button',
            'aria-label':ic.replaceAll('_',' '), 'aria-pressed':String(ic===iconName),
            className: `m3-icon-btn m3-icon-btn-sm${ic === iconName ? ' m3-icon-btn-tonal' : ''}`,
            style: ic === iconName ? { border: '2px solid var(--md-sys-color-primary)' } : {},
            onClick: () => {
              iconName = ic;
              renderIcons();
              iconRow.querySelector('[aria-pressed=true]')?.focus();
            },
          },
          createIcon(ic, 18)
        )
      );
    }
  };
  renderIcons();

  const errorText = el('div', {
    id: 'category-error', className: 'field-hint hidden', role: 'alert',
    style: { color: 'var(--md-sys-color-error)' }
  });
  const body = el(
    'div',
    { style: { display: 'flex', flexDirection: 'column', gap: '16px' } },
    el('div', { className: 'field-group' }, el('label', { className: 'field-label' }, 'Category name'), nameInput),
    el('div', { className: 'field-group' }, el('label', { className: 'field-label' }, 'Accent color'), colorRow),
    el('div', { className: 'field-group' }, el('label', { className: 'field-label' }, 'Icon'), iconRow),
    errorText
  );

  const onSave = async () => {
    const cleanName = nameInput.value.trim();
    if (!cleanName) {
      errorText.textContent = 'Enter a category name.';
      errorText.classList.remove('hidden');
      nameInput.setAttribute('aria-invalid', 'true');
      nameInput.setAttribute('aria-describedby', 'category-error');
      nameInput.focus();
      return;
    }
    nameInput.removeAttribute('aria-invalid');
    nameInput.removeAttribute('aria-describedby');
    try {
      await upsertCategory({
        id: existing?.id || generateId('cat'), name: cleanName, color, icon: iconName
      }, Boolean(existing), existing);
    } catch (error) {
      if (!errorText.isConnected) throw error;
      errorText.textContent = error.message;
      errorText.classList.remove('hidden');
      return;
    }
    ctx.closeModal();
    ctx.showToast(existing ? 'Category updated' : 'Category created');
    await ctx.refresh(true);
  };

  ctx.openModal({
    title: existing ? 'Edit Category' : 'New Category',
    body,
    footer: [
      el('button', { className: 'm3-btn m3-btn-text', onClick: () => ctx.closeModal() }, 'Cancel'),
      el('button', { className: 'm3-btn m3-btn-filled', onClick: onSave }, existing ? 'Save' : 'Create'),
    ],
  });
}

export async function renderCategoriesView(root, ctx) {
  const range7 = getDateRange('7d', getDayKey());
  const agg7 = aggregateRange({
    daysMap: ctx.state.days,
    dayKeys: range7.dayKeys,
    categories: ctx.state.categories,
    domainCategories: ctx.state.domainCategories,
    domainMeta: ctx.state.domainMeta,
  });

  if (!ctx.state.categories.some(c=>c.id===filterCatId)) filterCatId='all';
  const msByDomain=new Map(agg7.siteList.map(site=>[site.domain,site.ms]));
  const catTotals = new Map(agg7.categoryList.map((c) => [c.id, c.ms]));
  const validCatIds = new Set(ctx.state.categories.map((c) => c.id));

  // Collect all known domains across meta, days, and overrides
  const allDomainSet = new Set([
    ...Object.keys(ctx.state.domainMeta || {}),
    ...Object.keys(ctx.state.domainCategories || {}),
    ...agg7.siteList.map((s) => s.domain),
  ]);
  for (const day of Object.values(ctx.state.days || {})) {
    for (const d of Object.keys(day.sites || {})) allDomainSet.add(d);
  }

  const domainRows = Array.from(allDomainSet)
    .filter(domain => !isLocalFile(domain))
    .map((domain) => {
      const catId = resolveCategoryId(domain, ctx.state.domainCategories, validCatIds);
      const ms7 = msByDomain.get(domain) || 0;
      const isManual = Boolean(ctx.state.domainCategories?.[domain]);
      return {
        domain,
        name: getFriendlyName(domain, ctx.state.domainMeta),
        iconUrl: ctx.state.domainMeta?.[domain]?.iconUrl || '',
        catId,
        ms7,
        isManual,
      };
    })
    .sort((a, b) => b.ms7 - a.ms7 || a.domain.localeCompare(b.domain));

  const header = el(
    'header',
    { className: 'page-header' },
    el(
      'div',
      { className: 'page-title-group' },
      el('h1', { className: 'page-title' }, 'Categories'),
      el('p', { className: 'page-subtitle' }, 'Organize websites into custom groups for cleaner charts and category limits.')
    ),
    el(
      'div',
      { className: 'toolbar-controls' },
      el(
        'button',
        {
          className: 'm3-btn m3-btn-outlined m3-btn-sm',
          onClick: async () => {
            const ok = await ctx.confirmDialog({
              title: 'Reset manual assignments?',
              message: 'This clears custom website-to-category overrides and restores built-in auto-categorization.',
              confirmLabel: 'Reset',
            });
            if (ok) {
              await resetDomainCategories();
              ctx.showToast('Restored automatic categories');
              await ctx.refresh(true);
            }
          },
        },
        createIcon('refresh', 16),
        'Reset Rules'
      ),
      el(
        'button',
        { className: 'm3-btn m3-btn-filled', onClick: () => openCategoryModal(ctx, null) },
        createIcon('plus', 18),
        'New Category'
      )
    )
  );
  root.appendChild(header);

  // Category Cards Grid
  const cardsGrid = el('div', { className: 'categories-chip-grid' });
  for (const cat of ctx.state.categories) {
    const ms7 = catTotals.get(cat.id) || 0;
    const count = domainRows.filter((d) => d.catId === cat.id).length;

    const actions = el('div', { style: { display: 'flex', gap: '2px' } });
    if (cat.id !== 'uncategorized') {
      actions.appendChild(
        el(
          'button',
          {
            className: 'm3-icon-btn m3-icon-btn-sm',
            title: 'Edit category', 'aria-label': `Edit category for ${cat.name}`,
            onClick: (e) => {
              e.stopPropagation();
              openCategoryModal(ctx, cat);
            },
          },
          createIcon('edit', 15)
        )
      );
      if (!cat.builtin) {
        actions.appendChild(
          el(
            'button',
            {
              className: 'm3-icon-btn m3-icon-btn-sm',
              title: 'Delete category', 'aria-label': `Delete category for ${cat.name}`,
              onClick: async (e) => {
                e.stopPropagation();
                const ok = await ctx.confirmDialog({
                  title: `Delete "${cat.name}"?`,
                  message: 'This also removes its website assignments, category limits and blocking rules. Recorded time is preserved.',
                  confirmLabel: 'Delete',
                  danger: true,
                });
                if (ok) {
                  await deleteCategory(cat.id, cat);
                  if (filterCatId === cat.id) filterCatId = 'all';
                  ctx.showToast('Category removed');
                  await ctx.refresh(true);
                }
              },
            },
            createIcon('trash', 15)
          )
        );
      }
    }

    cardsGrid.appendChild(
      el(
        'article',
        {
          className:'m3-card m3-card-interactive cat-summary-card',
          style: filterCatId === cat.id ? { outline: '2px solid var(--md-sys-color-primary)' } : {},
          onClick: () => {
            filterCatId = filterCatId === cat.id ? 'all' : cat.id;
            void ctx.refresh(true);
          },
        },
        el(
          'div',
          { className: 'cat-summary-head' },
          el(
            'div',
            {
              className: 'cat-icon-badge',
              style: { backgroundColor: `${cat.color}2e`, color: cat.color },
            },
            createIcon(cat.icon || 'category', 20)
          ),
          actions
        ),
        el('button',{type:'button',className:'category-filter','aria-pressed':String(filterCatId===cat.id)},cat.name),
        el(
          'div',
          { style: { display: 'flex', justifyContent: 'space-between', fontSize: '12px', color: 'var(--md-sys-color-on-surface-variant)' } },
          el('span', null, `${count} site${count === 1 ? '' : 's'}`),
          el('span', { className: 'tabular', style: { fontWeight: '600' } }, `${formatDuration(ms7, 'compact')} · 7d`)
        )
      )
    );
  }
  root.appendChild(cardsGrid);

  // Domain Assignment Table
  const searchInput = el('input', {
    type: 'search',
    className: 'm3-input m3-input-sm',
    'aria-label':'Search tracked domains', placeholder:'Search tracked domains…',
    value: searchText,
  });
  let sTimer = null;
  searchInput.addEventListener('input', () => {
    clearTimeout(sTimer);
    sTimer = setTimeout(async () => {
      if (!searchInput.isConnected) return;
      pageSize=60;
      const caret = searchInput.selectionStart;
      searchText = searchInput.value;
      await ctx.refresh(true);
      const nextInput = root.querySelector('input[type="search"]');
      if (nextInput) {
        nextInput.focus();
        if (caret !== null) {
          try { nextInput.setSelectionRange(caret, caret); } catch { /* noop */ }
        }
      }
    }, 150);
  });

  const filtered = domainRows.filter((row) => {
    if (filterCatId !== 'all' && row.catId !== filterCatId) return false;
    if (searchText.trim()) {
      const q = searchText.trim().toLowerCase();
      if (!row.domain.includes(q) && !row.name.toLowerCase().includes(q)) return false;
    }
    return true;
  });

  const tableBody = el('tbody');
  for (const row of filtered.slice(0,pageSize)) {
    const sel = el(
      'select',
      { className: 'm3-select m3-select-sm', 'aria-label':'Category override for '+row.domain },
      el('option', { value: '__auto__', selected: !row.isManual }, 'Auto'),
      ...ctx.state.categories.map((c) =>
        el('option', { value: c.id, selected: row.isManual && row.catId === c.id }, c.name)
      )
    );
    sel.addEventListener('change', async () => {
      await setDomainCategory(row.domain, sel.value);
      ctx.showToast(`Updated ${row.name}`);
      await ctx.refresh(true);
    });

    const catObj = ctx.state.categories.find((c) => c.id === row.catId);
    tableBody.appendChild(
      el(
        'tr',
        null,
        el(
          'td',
          null,
          el(
            'div',
            { className: 'domain-cell' },
            createSiteAvatar(row.domain, row.iconUrl, row.name, 32),
            el(
              'div',
              { className: 'domain-cell-text' },
              el('span', { className: 'domain-cell-name' }, row.name),
              el('span', { className: 'domain-cell-sub' }, row.domain)
            )
          )
        ),
        el(
          'td',
          null,
          el(
            'span',
            { className: 'badge-pill badge-neutral' },
            el('span', { className: 'cat-dot', style: { backgroundColor: catObj?.color || '#938F99' } }),
            catObj?.name || 'Uncategorized'
          )
        ),
        el('td', { className: 'tabular' }, formatDuration(row.ms7, 'compact')),
        el('td', { style: { width: '210px' } }, sel)
      )
    );
  }

  root.appendChild(
    el(
      'section',
      { className: 'm3-card' },
      el(
        'div',
        { className: 'card-head', style: { marginBottom: '14px' } },
        el(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: '10px' } },
          el('h2', { className: 'card-title' }, 'Website Rules'),
          filterCatId !== 'all'
            ? el(
                'button',
                {
                  className: 'm3-chip active',
                  onClick: () => {
                    filterCatId = 'all';
                    void ctx.refresh(true);
                  },
                },
                `Filtered: ${ctx.state.categories.find((c) => c.id === filterCatId)?.name || ''}`,
                createIcon('close', 14)
              )
            : null
        ),
        el('div', { className: 'search-box', style: { width: '260px' } }, createIcon('search', 16), searchInput)
      ),
      filtered.length === 0
        ? el(
            'div',
            { className: 'empty-state' },
            el('div', { className: 'empty-state-icon' }, createIcon('category', 24)),
            el('h3', { className: 'empty-state-title' }, 'No matching websites'),
            el('p', { className: 'empty-state-desc' }, 'Websites you visit will automatically appear here for easy categorization.')
          )
        : el(
            'div',
            { style: { overflowX: 'auto' } },
            el(
              'table',
              { className: 'cat-table' },
              el(
                'thead',
                null,
                el(
                  'tr',
                  null,
                  el('th', null, 'Website'),
                  el('th', null, 'Current Category'),
                  el('th', null, 'Last 7 Days'),
                  el('th', null, 'Override Rule')
                )
              ),
              tableBody
            )
          )
    )
  );
  if (filtered.length>pageSize) root.appendChild(el('button',{
    className:'m3-btn m3-btn-tonal',onClick:()=>{pageSize+=60;void ctx.refresh(true)}
  },'Show more websites ('+pageSize+' of '+filtered.length+')'));
}

import { changeTracking } from '../../shared/pause-control.js';
import { requestBackup } from './highlights.js';
import { FILE_KEYS, fileLabel, isLocalFile } from '../../shared/local-files.js';
import { retentionCard } from './retention.js';
import { MAX_BACKUP_BYTES, readBackup } from '../../shared/validation.js';
import { MATERIAL_SEED_PRESETS } from '../../shared/constants.js';
import { createIcon } from '../../shared/icons.js';
import {
  clearAllData,
  clearUsageData,
  clearFileHistory, setFileType, setReminder,
  importAllData,
  updateSettings,
  setExclusion,
} from '../../shared/storage.js';
import {
  buildCsvFromRange,
  downloadTextFile,
  el,
  normalizeDomainInput, getDayKey, formatDayLabel, showFailure,
} from '../../shared/utils.js';

function createSwitchRow({ title, desc, checked, onChange, prompts = false }) {
  const sw = el(
    'button',
    {
      type: 'button',
      className: 'm3-switch',
      role: 'switch',
      'aria-checked': String(Boolean(checked)),
      'aria-label': title,
      'aria-haspopup': prompts && checked ? 'dialog' : null,
      onClick: async () => {
        const next = sw.getAttribute('aria-checked') !== 'true';
        // Keep keyboard focus on the switch while a modal is open.
        if (!prompts || next) sw.disabled = true;
        try {
          if (await onChange(next) === false) return;
          sw.setAttribute('aria-checked',String(next));
        } finally {sw.disabled=false;}
      },
    },
    el('span', { className: 'm3-switch-thumb' })
  );

  return el(
    'div',
    { className: 'settings-row' },
    el(
      'div',
      { className: 'settings-row-text' },
      el('span', { className: 'settings-row-title' }, title),
      el('span', { className: 'settings-row-desc' }, desc)
    ),
    sw
  );
}

function fileOptions(ctx) {
  const { settings, days } = ctx.state;
  const hasFiles = Object.values(days).some(day => Object.keys(day.sites || {}).some(isLocalFile));
  const choices = FILE_KEYS.map(key => {
    const input = el('input', { type: 'checkbox', checked: !settings.excludedFileTypes.includes(key) });
    input.addEventListener('change', async () => {
      input.disabled = true;
      try {
        await setFileType(key, input.checked);
      } catch (error) {
        input.checked = !input.checked;
        showFailure(error);
      } finally {
        input.disabled = false;
      }
    });
    return el('label', { className: 'file-choice' }, input, fileLabel(key));
  });
  return el('div', { className: 'file-options' },
    el('fieldset', null, el('legend', null, 'File types to track'),
      el('div', { className: 'file-choices' }, ...choices)),
    el('p', { className: 'settings-row-desc' },
      !settings.trackLocalFiles ? 'Your choices take effect when local file tracking is on.'
        : settings.excludedFileTypes.length === FILE_KEYS.length ? 'No file types selected. Local tabs will be skipped.'
        : 'Changing file types affects future sessions only.'),
    createSwitchRow({
      title: 'Include local files in daily goal',
      desc: 'Your usage totals always include recorded file time.',
      checked: settings.includeFilesInGoal,
      onChange: next => updateSettings({ includeFilesInGoal: next })
    }),
    hasFiles ? el('button', {
      className: 'm3-btn m3-btn-outlined m3-btn-sm',
      onClick: async () => {
        if (!await ctx.confirmDialog({
          title: 'Delete all local file history?',
          message: 'Remove time and sessions for every file type across all dates. This keeps website records, settings and the files on your device. Future sessions can still be recorded.',
          confirmLabel: 'Delete file history', danger: true
        })) return;
        await clearFileHistory();
        ctx.showToast('Local file history deleted');
        await ctx.refresh(true);
      }
    }, 'Delete all local file history') : null);
}

export async function renderSettingsView(root, ctx) {
  const s = ctx.state.settings;

  root.appendChild(
    el(
      'header',
      { className: 'page-header' },
      el(
        'div',
        { className: 'page-title-group' },
        el('h1', { className: 'page-title' }, 'Settings'),
        el('p', { className: 'page-subtitle' }, 'Customize your Material You theme, tracking accuracy, exclusions, and local backups.')
      )
    )
  );

  const stack = el('div', { className: 'settings-stack' });

  // --- 1. Material You Theme Studio ---
  const themeModeSeg = el(
    'div',
    { className: 'segmented' },
    ...[
      { id: 'dark', label: 'Dark', icon: 'moon' },
      { id: 'light', label: 'Light', icon: 'sun' },
      { id: 'system', label: 'System', icon: null },
    ].map((m) =>
      el(
        'button',
        {
          type: 'button',
          className: `segmented-btn${s.themeMode === m.id ? ' active' : ''}`,
          onClick: async () => {
            await updateSettings({ themeMode: m.id });
            ctx.showToast(`Theme set to ${m.label}`);
            await ctx.refresh(true);
          },
        },
        m.icon ? createIcon(m.icon, 15) : null,
        m.label
      )
    )
  );

  const customHexInput = el('input', {
    type: 'color',
    value: s.customSeedHex || '#6750A4',
    'aria-label': 'Custom Material You seed color',
  });
  customHexInput.addEventListener('change', async () => {
    await updateSettings({ seedColor: 'custom', customSeedHex: customHexInput.value.toUpperCase() });
    ctx.showToast('Applied custom Material You palette');
    await ctx.refresh(true);
  });

  const swatches = el(
    'div',
    { className: 'swatch-grid' },
    ...MATERIAL_SEED_PRESETS.map((p) =>
      el(
        'button',
        {
          type: 'button',
          className: `seed-swatch${s.seedColor === p.id ? ' active' : ''}`,
          onClick: async () => {
            await updateSettings({ seedColor: p.id });
            ctx.showToast(`Switched palette to ${p.name}`);
            await ctx.refresh(true);
          },
        },
        el('span', { className: 'seed-dot', style: { backgroundColor: p.hex } }),
        p.name
      )
    ),
    el(
      'label',
      { className: `color-picker-pill${s.seedColor === 'custom' ? ' active' : ''}` },
      customHexInput,
      'Custom'
    )
  );

  stack.appendChild(
    el(
      'section',
      { className: 'm3-card' },
      el('h2', { className: 'card-title', style: { marginBottom: '12px' } }, 'Material You Theme'),
      el(
        'div',
        { className: 'settings-row' },
        el(
          'div',
          { className: 'settings-row-text' },
          el('span', { className: 'settings-row-title' }, 'Appearance'),
          el('span', { className: 'settings-row-desc' }, 'Choose dark, light, or follow your operating system')
        ),
        themeModeSeg
      ),
      el(
        'div',
        { className: 'settings-row', style: { flexDirection: 'column', alignItems: 'flex-start', gap: '12px' } },
        el(
          'div',
          { className: 'settings-row-text' },
          el('span', { className: 'settings-row-title' }, 'Dynamic Seed Color'),
          el('span', { className: 'settings-row-desc' }, 'Generates tonal surfaces, accents, buttons, and charts from one color')
        ),
        swatches
      )
    )
  );

  // --- 2. Tracking Preferences ---
  const idleSelect = el(
    'select',
    { className: 'm3-select m3-select-sm', 'aria-label':'Idle timeout' },
    ...[30, 60, 120, 300, 600].map((sec) =>
      el('option', { value: String(sec), selected: Number(s.idleThresholdSeconds) === sec }, sec < 60 ? `${sec} sec` : `${sec / 60} min`)
    )
  );
  idleSelect.addEventListener('change', async () => {
    await updateSettings({ idleThresholdSeconds: Number(idleSelect.value) });
    ctx.showToast('Idle timeout updated');
    await ctx.refresh(false);
  });

  const gapSelect = el(
    'select',
    { className: 'm3-select m3-select-sm', 'aria-label':'New session threshold' },
    ...[0, 15, 30, 60, 300].map((sec) =>
      el(
        'option',
        { value: String(sec), selected: Number(s.sessionGapSeconds) === sec },
        sec === 0 ? 'Every tab switch' : sec < 60 ? `${sec} sec gap` : `${sec / 60} min gap`
      )
    )
  );
  gapSelect.addEventListener('change', async () => {
    await updateSettings({ sessionGapSeconds: Number(gapSelect.value) });
    ctx.showToast('Session counting updated');
    await ctx.refresh(false);
  });

  const goalSelect = el(
    'select',
    { className: 'm3-select m3-select-sm', 'aria-label':'Daily usage goal' },
    ...[1, 2, 3, 4, 5, 6, 8, 10].map((h) =>
      el('option', { value: String(h * 3600_000), selected: Number(s.dailyGoalMs) === h * 3600_000 }, `${h} hour${h === 1 ? '' : 's'} / day`)
    )
  );
  goalSelect.addEventListener('change', async () => {
    await updateSettings({ dailyGoalMs: Number(goalSelect.value) });
    ctx.showToast('Daily goal saved');
    await ctx.refresh(false);
  });

  const badgeSelect = el(
    'select',
    { className: 'm3-select m3-select-sm', 'aria-label':'Toolbar badge' },
    el('option', { value: 'site', selected: s.badgeMode === 'site' }, 'Active site time'),
    el('option', { value: 'total', selected: s.badgeMode === 'total' }, 'Total today time'),
    el('option', { value: 'off', selected: s.badgeMode === 'off' }, 'Hidden')
  );
  badgeSelect.addEventListener('change', async () => {
    await updateSettings({ badgeMode: badgeSelect.value });
    ctx.showToast('Toolbar badge updated');
    await ctx.refresh(false);
  });

  const chartSelect = el(
    'select',
    { className: 'm3-select m3-select-sm', 'aria-label':'Default chart' },
    el('option', { value: 'line', selected: s.defaultChartType === 'line' }, 'Line Chart'),
    el('option', { value: 'bar', selected: s.defaultChartType === 'bar' }, 'Bar Chart')
  );
  chartSelect.addEventListener('change', async () => {
    await updateSettings({ defaultChartType: chartSelect.value });
    ctx.showToast('Default chart preference saved');
    await ctx.refresh(false);
  });

  stack.appendChild(
    el(
      'section',
      { className: 'm3-card' },
      el('h2', { className: 'card-title', style: { marginBottom: '12px' } }, 'Tracking & Display'),
      createSwitchRow({
        title: 'Website tracking',
        desc: 'Turn off to pause tracking and daily limits. Focus timers and website blocks continue.',
        checked: s.trackingEnabled,
        prompts: true,
        onChange: async (next) => {
          if (!await changeTracking(next, ctx.state.paused)) return false;
          ctx.showToast(next ? 'Tracking enabled' : 'Tracking paused');
          await ctx.refresh(false);
        },
      }),
      createSwitchRow({
        title: 'Track local files',
        desc: 'Group time in local tabs by file type, such as PDF or video. Requires website tracking. Filenames, paths and titles are never saved. Turning this off keeps past totals.',
        checked: s.trackLocalFiles,
        onChange: async (next) => {
          await updateSettings({ trackLocalFiles: next });
          ctx.showToast(!next ? 'Local file tracking off' : s.trackingEnabled
            ? 'Local file tracking on' : 'Local files will count when tracking resumes');
          await ctx.refresh(false);
        },
      }),
      fileOptions(ctx),
      el(
        'div',
        { className: 'settings-row' },
        el('div', { className: 'settings-row-text' }, el('span', { className: 'settings-row-title' }, 'Idle timeout'), el('span', { className: 'settings-row-desc' }, 'Mark browser idle after this period of inactivity')),
        idleSelect
      ),
      createSwitchRow({
        title: 'Track audible background tabs',
        desc: 'Keep counting time on an active video or music tab even when another app is focused',
        checked: s.trackAudibleUnfocused,
        onChange: async (next) => {
          await updateSettings({ trackAudibleUnfocused: next });
          await ctx.refresh(false);
        },
      }),
      el(
        'div',
        { className: 'settings-row' },
        el('div', { className: 'settings-row-text' }, el('span', { className: 'settings-row-title' }, 'New session threshold'), el('span', { className: 'settings-row-desc' }, 'Minimum gap before returning to a site counts as a new session')),
        gapSelect
      ),
      el(
        'div',
        { className: 'settings-row' },
        el('div', { className: 'settings-row-text' }, el('span', { className: 'settings-row-title' }, 'Daily usage goal'), el('span', { className: 'settings-row-desc' }, 'Displayed in the Dashboard Daily Goal card')),
        goalSelect
      ),
      el(
        'div',
        { className: 'settings-row' },
        el('div', { className: 'settings-row-text' }, el('span', { className: 'settings-row-title' }, 'Toolbar icon badge'), el('span', { className: 'settings-row-desc' }, 'Shows a quick live timer directly on the SitePulse icon')),
        badgeSelect
      ),
      el(
        'div',
        { className: 'settings-row' },
        el('div', { className: 'settings-row-text' }, el('span', { className: 'settings-row-title' }, 'Default chart type'), el('span', { className: 'settings-row-desc' }, 'Initial chart view when opening Dashboard')),
        chartSelect
      ),
      createSwitchRow({
        title: 'Limit and focus notifications',
        desc: 'Show notifications for daily usage limits and completed focus sessions.',
        checked: s.notificationsEnabled,
        onChange: async (next) => {
          await updateSettings({ notificationsEnabled: next });
          await ctx.refresh(false);
        },
      })
    )
  );

  // --- 3. Excluded Domains ---
  const excludeInput = el('input', {
    type: 'text',
    className: 'm3-input m3-input-sm',
    'aria-label':'Exclude website', placeholder: 'e.g. localhost or internal.company.com',
    style: { flex: '1' },
  });
  const addExclude = async () => {
    const clean = normalizeDomainInput(excludeInput.value);
    if (!clean) return showFailure(new Error('Enter a valid domain or web URL.'));
    if (s.excludedDomains.includes(clean)) return ctx.showToast('Already excluded');
    const list = s.excludedDomains || [];
    if (!list.includes(clean)) {
      await setExclusion(clean,true);
      ctx.showToast(`Excluded ${clean}`);
      await ctx.refresh(true);
    }
  };
  excludeInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') void addExclude();
  });

  const excludedChips = el('div', { className: 'chip-list' });
  if ((s.excludedDomains || []).length === 0) {
    excludedChips.appendChild(
      el('span', { className: 'settings-row-desc' }, 'No excluded domains yet. Browser internal pages (chrome://, edge://, newtab) are always ignored.')
    );
  } else {
    for (const domain of s.excludedDomains) {
      excludedChips.appendChild(
        el(
          'span',
          { className: 'removable-chip' },
          domain,
          el(
            'button',
            {
              type: 'button',
              'aria-label': `Remove ${domain}`,
              onClick: async () => {
                await setExclusion(domain,false);
                ctx.showToast(`Resumed tracking ${domain}`);
                await ctx.refresh(true);
              },
            },
            createIcon('close', 13)
          )
        )
      );
    }
  }

  stack.appendChild(
    el(
      'section',
      { className: 'm3-card' },
      el('h2', { className: 'card-title', style: { marginBottom: '6px' } }, 'Excluded Websites'),
      el('p', { className: 'settings-row-desc', style: { margin: '0 0 14px' } }, 'Exclusions stop future tracking and limits for a domain and its subdomains. Existing history and website blocks stay in place.'),
      el(
        'div',
        { style: { display: 'flex', gap: '8px', marginBottom: '14px' } },
        excludeInput,
        el('button', { type: 'button', className: 'm3-btn m3-btn-tonal m3-btn-sm', onClick: addExclude }, 'Exclude')
      ),
      excludedChips
    )
  );

  // --- 4. Data & Privacy ---
  const exportBackup = () => requestBackup(ctx);
  const { nextOn, requestedOn } = ctx.state.backupReminder;
  const due = nextOn && nextOn <= getDayKey();
  const lastRequest = requestedOn ? 'Last JSON export requested on ' + formatDayLabel(requestedOn) + '.' : '';
  const nextReminder = !nextOn ? '' : due ? 'Backup due now.' : 'Next reminder on ' + formatDayLabel(nextOn) + '.';
  stack.appendChild(retentionCard(ctx, exportBackup));

  const restoreMode=el('select',{className:'m3-select m3-select-sm','aria-label':'Backup import mode'},
    el('option',{value:'merge'},'Merge missing history'),
    el('option',{value:'replace'},'Replace everything')
  );
  const fileInput = el('input', {
    type: 'file',
    accept: '.json,application/json',
    className: 'hidden',
  });
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    try {
      if (file.size > MAX_BACKUP_BYTES) throw new Error('Choose a backup under 32 MiB.');
      const text = await file.text();
      const parsed = JSON.parse(text);
      const preview=readBackup(parsed);
      const replace=restoreMode.value==='replace';
      const approved=await ctx.confirmDialog({
        title:replace?'Replace all SitePulse data?':'Merge SitePulse backup?',
        message:Object.keys(preview.days).length+' days and '+preview.limits.length+' limits. '+
          Object.keys(preview.limitHistory).length+' dates with limit history. '+
          (replace?'This replaces all website blocks with '+preview.blocking.rules.length+' rules and '+preview.blocking.allow.length+' exceptions. It clears focus sessions and replaces history, limits, exclusions, dashboard layout and preferences. Automatic deletion will turn off. Paused tracking stays off and its timer is cancelled. File preferences and backup reminders stay unchanged. Export your current data first.'
          :'Current settings and matching daily activity records win. Website blocks, dashboard layout and focus sessions stay unchanged. Excluded sites and dates outside your retention period are skipped. Limit history is imported only for complete new dates. New categories and limits may be added.'),
        confirmLabel:replace?'Replace Everything':'Merge Backup',
        danger:replace,
      });
      if (approved) {
        const result=await importAllData(parsed,replace?'replace':'merge');
        ctx.showToast(replace?'Restored backup':'Backup merged. Skipped '+result.skipped+' daily activity records.');
        await ctx.refresh(true);
      }
    } catch (err) {
      showFailure(err instanceof SyntaxError ? new Error('Invalid JSON backup file.') : err);
    } finally {
      fileInput.value = '';
    }
  });

  stack.appendChild(
    el(
      'section',
      { className: 'm3-card' },
      el('h2', { className: 'card-title', style: { marginBottom: '6px' } }, 'Data & Privacy'),
      el('p', { className: 'settings-row-desc', style: { margin: '0 0 14px' } }, 'History stays in this browser. Backups include site names, local file types, usage times, limit settings, dashboard layout, blocking rules and exceptions. Focus timers and stats stay out of backups. Keep them private.'),
      createSwitchRow({
        title: 'Backup reminder',
        desc: 'Remind me every 30 days on the dashboard and by browser notification when available. JSON export requests restart the timer. Backups are always manual.',
        checked: Boolean(nextOn),
        onChange: async next => {
          await setReminder(next ? 'on' : 'off');
          ctx.showToast(next ? 'Backup reminder enabled' : 'Backup reminder off');
        }
      }),
      lastRequest || nextReminder ? el('p', { className: 'settings-row-desc' }, [lastRequest, nextReminder].filter(Boolean).join(' ')) : null,
      el('a', { href: '../welcome/welcome.html', target: '_blank', rel: 'noopener noreferrer',
        style: { display: 'inline-block', marginBottom: '16px', color: 'var(--md-sys-color-primary)' } },
        'Review privacy and tracking choices'),
      el(
        'div',
        { style: { display: 'flex', flexWrap: 'wrap', gap: '10px', marginBottom: '16px' } },
        el(
          'button',
          {
            type: 'button',
            className: 'm3-btn m3-btn-primary-tonal m3-btn-sm',
            onClick: exportBackup,
          },
          createIcon('download', 16),
          'Export JSON Backup'
        ),
        el(
          'button',
          {
            type: 'button',
            className: 'm3-btn m3-btn-tonal m3-btn-sm',
            onClick: () => {
              const allDays = Object.keys(ctx.state.days || {}).sort();
              const csv = buildCsvFromRange(ctx.state.days, allDays, ctx.state.categories, ctx.state.domainCategories, ctx.state.domainMeta);
              downloadTextFile(`sitepulse-all-history-${getDayKey()}.csv`, csv, 'text/csv;charset=utf-8');
              ctx.showToast('CSV download requested');
            },
          },
          createIcon('download', 16),
          'Export All CSV'
        ),
        el(
          'button',
          {
            type: 'button',
            className: 'm3-btn m3-btn-outlined m3-btn-sm',
            onClick: () => fileInput.click(),
          },
          createIcon('upload', 16),
          'Import JSON Backup'
        ),
        restoreMode, fileInput
      ),
      el(
        'div',
        { style: { display: 'flex', flexWrap: 'wrap', gap: '10px', paddingTop: '14px', borderTop: '1px solid var(--md-sys-color-outline-variant)' } },
        el(
          'button',
          {
            type: 'button',
            className: 'm3-btn m3-btn-outlined m3-btn-sm',
            onClick: async () => {
              const ok = await ctx.confirmDialog({
                title: 'Clear usage history?',
                message: 'This removes usage, past limit revisions, sessions, focus timers and stats, pause links and visit metadata. Saved rules, exclusions, categories, limits and preferences remain.',
                confirmLabel: 'Clear History',
                danger: true,
              });
              if (ok) {
                await clearUsageData();
                ctx.showToast('Usage history cleared');
                await ctx.refresh(true);
              }
            },
          },
          createIcon('trash', 15),
          'Clear Usage History'
        ),
        el(
          'button',
          {
            type: 'button',
            className: 'm3-btn m3-btn-danger m3-btn-sm',
            onClick: async () => {
              const ok = await ctx.confirmDialog({
                title: 'Reset SitePulse completely?',
                message: 'This erases history, focus timers, categories, usage limits, website blocks, exceptions and settings. Tracking will turn off.',
                confirmLabel: 'Reset Everything',
                danger: true,
              });
              if (ok) {
                await clearAllData();
                ctx.showToast('SitePulse reset to defaults');
                await ctx.refresh(true);
              }
            },
          },
          createIcon('trash', 15),
          'Factory Reset'
        )
      )
    )
  );

  root.appendChild(stack);
}

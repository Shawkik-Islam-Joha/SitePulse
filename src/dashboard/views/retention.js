import { RETENTION_OPTIONS } from '../../shared/constants.js';
import { applyRetention, cancelRetention, previewRetention } from '../../shared/storage.js';
import { el, formatDayLabel } from '../../shared/utils.js';

const period = days => days ? 'Last ' + days + ' days' : 'Keep everything';

function reviewContent(plan, exportBackup) {
  const { days, dates, cutoff, sites, visits, revisions } = plan;
  if (!days) return el('p', null,
    'SitePulse will keep all remaining history. Previously deleted records can only be recovered from a backup.');
  const summary = dates.length
    ? 'This will permanently delete records for ' + dates.length + ' date' + (dates.length === 1 ? '' : 's') +
      ' from ' + dates[0] + ' through ' + dates.at(-1) + '.'
    : 'No saved records will be deleted today.';
  return el('div', { className: 'retention-review' },
    el('p', null, 'Keep the last ' + days + ' local calendar days, including today. Keep records from ' +
      formatDayLabel(cutoff) + ' onward. Older records will be deleted automatically each day or when SitePulse next runs.'),
    el('strong', null, summary),
    dates.length ? el('div', null,
      el('p', null, sites + ' daily activity record' + (sites === 1 ? '' : 's') + ' · ' + visits + ' recent visits · ' + revisions + ' limit revisions'),
      el('details', null,
        el('summary', null, 'Show affected dates'),
        el('p', { className: 'retention-dates', tabindex: 0 }, dates.join(' · ')))) : null,
    el('p', null, 'Saved settings and current limits stay in place. Export a backup before continuing.'),
    el('button', { type: 'button', className: 'm3-btn m3-btn-tonal m3-btn-sm', onClick: exportBackup },
      'Export JSON Backup'));
}

export function retentionCard(ctx, exportBackup) {
  const current = ctx.state.retention.days;
  const select = el('select', { className: 'm3-select m3-select-sm', 'aria-label': 'History retention' },
    ...RETENTION_OPTIONS.map(n => el('option', { value: String(n), selected: n === current }, period(n))));
  const review = el('button', {
    type: 'button', className: 'm3-btn m3-btn-outlined m3-btn-sm', disabled: true,
    onClick: async () => {
      const plan = await previewRetention(Number(select.value));
      if (!review.isConnected || plan.previous !== current) {
        await cancelRetention(plan.token);
        await ctx.refresh(true);
        return ctx.showToast('Settings changed. Review the current retention period.');
      }
      const approved = await ctx.confirmDialog({
        title: plan.days ? 'Enable automatic deletion?' : 'Stop automatic deletion?',
        content: reviewContent(plan, exportBackup),
        confirmLabel: plan.days ? (plan.dates.length ? 'Delete and enable' : 'Enable deletion') : 'Keep everything',
        danger: Boolean(plan.days)
      });
      if (!approved) return cancelRetention(plan.token);
      await applyRetention(plan.token);
      ctx.showToast(plan.days ? 'Keeping the last ' + plan.days + ' days' : 'Automatic deletion is off');
      await ctx.refresh(true);
    }
  }, 'Review change');
  select.addEventListener('change', () => { review.disabled = Number(select.value) === current; });

  return el('section', { className: 'm3-card' },
    el('h2', { className: 'card-title' }, 'History retention'),
    el('div', { className: 'settings-row' },
      el('div', { className: 'settings-row-text' },
        el('span', { className: 'settings-row-title' },
          current ? 'Keeping the last ' + current + ' days' : 'Automatic deletion is off'),
        el('span', { className: 'settings-row-desc' },
          'Choose how long to keep usage, visits and limit history on this browser. Review the dates before saving.')),
      el('div', { className: 'toolbar-controls' }, select, review)));
}

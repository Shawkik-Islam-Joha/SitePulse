import { createIcon } from '../../shared/icons.js';
import { smartInsights } from '../../shared/insights.js';
import { isLocalFile } from '../../shared/local-files.js';
import { reminderDue } from '../../shared/schedule.js';
import { exportAllData, setReminder } from '../../shared/storage.js';
import { downloadTextFile, el, formatDayLabel, formatDuration, getDayKey } from '../../shared/utils.js';

export async function requestBackup(ctx) {
  const data = await exportAllData();
  downloadTextFile('sitepulse-backup-' + getDayKey() + '.json', JSON.stringify(data), 'application/json');
  // A download request is observable. Saving the file successfully is not.
  try {
    await setReminder('export');
    ctx.showToast('JSON download requested');
  } catch {
    ctx.showToast('Download requested. Could not update the backup reminder.');
  }
}

export function backupBanner(ctx) {
  if (!reminderDue(ctx.state.backupReminder)) return null;
  return el('section', { className: 'backup-banner', 'aria-label': 'Backup reminder' },
    createIcon('download', 22),
    el('div', { className: 'backup-copy' },
      el('strong', null, 'Time for a backup'),
      el('span', null, 'Save a private copy of your history and settings on this device.')),
    el('button', { className: 'm3-btn m3-btn-filled m3-btn-sm', onClick: () => requestBackup(ctx) }, 'Export JSON Backup'),
    el('button', { className: 'm3-btn m3-btn-text m3-btn-sm', onClick: async () => {
      await setReminder('later');
      ctx.showToast('Reminder postponed for 7 days');
    } }, 'Remind me in 7 days'));
}

export function insightPanel(state) {
  const { range, days, comparable, items } = smartInsights(state);
  const dates = formatDayLabel(range.startKey, 'compact') + ' – ' + formatDayLabel(range.endKey, 'compact');
  return el('section', { className: 'm3-card insights', 'aria-label': 'Smart Insights' },
    el('div', { className: 'card-head' },
      el('h2', { className: 'card-title' }, createIcon('sparkles', 19), 'Smart Insights'),
      el('span', { className: 'settings-row-desc' }, dates + ' · ' + days + ' of 7 days with records')),
    items.length ? el('div', { className: 'insight-grid' }, ...items.map(item =>
      el('article', { className: 'insight' }, createIcon(item.icon, 20),
        el('div', null, el('strong', null, item.title), el('span', null, item.detail))))) : null,
    !comparable ? el('p', { className: 'settings-row-desc' }, !days
      ? 'Insights use the last seven days through yesterday. Your first insights appear after a day with recorded activity.'
      : 'Week-to-week trends need 14 days with records. Missing days and known pauses are excluded from comparisons.') : null);
}

export function filePanel(agg, range, open) {
  const rows = agg.siteList.filter(row => isLocalFile(row.domain));
  if (!rows.length) return null;
  const total = rows.reduce((sum, row) => sum + row.ms, 0);
  const sessions = rows.reduce((sum, row) => sum + row.sessions, 0);
  return el('section', { className: 'm3-card local-stats', 'aria-label': 'Local file statistics' },
    el('div', { className: 'card-head' },
      el('h2', { className: 'card-title' }, createIcon('folder', 19), 'Local Files'),
      el('span', { className: 'settings-row-desc' }, range.label + ' · ' + sessions + (sessions === 1 ? ' session' : ' sessions'))),
    el('div', { className: 'file-totals' },
      el('strong', null, formatDuration(total, 'compact'), ' in files'),
      el('span', null, formatDuration(agg.totalMs - total, 'compact'), ' on websites')),
    el('div', { className: 'file-types' }, ...rows.map(row =>
      el('button', { className: 'file-stat', onClick: () => open(row) },
        el('span', null, row.name), el('strong', null, formatDuration(row.ms, 'compact')),
        el('span', { className: 'progress-track' }, el('span', { className: 'progress-fill',
          style: { width: (total ? 100 * row.ms / total : 0) + '%' } }))))));
}

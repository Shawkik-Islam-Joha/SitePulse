import { createIcon } from '../../shared/icons.js';
import { sendBgMessage } from '../../shared/storage.js';
import { el, formatBytes, formatDuration, getFriendlyName } from '../../shared/utils.js';

function statusPill(level, text) {
  const cls = level === 'ok' ? 'badge-success' : level === 'warn' ? 'badge-warning' : 'badge-error';
  return el('span', { className: `badge-pill ${cls}` }, text);
}

export async function renderDiagnosticsView(root, ctx) {
  const rawReport = await sendBgMessage({ type: 'RUN_DIAGNOSTICS' });
  if (ctx.isCurrent && !ctx.isCurrent()) return;
  if (!rawReport?.ok) {
    root.appendChild(el('section',{className:'m3-card',role:'alert'},
      el('h1',{className:'page-title'},'Unable to verify tracking'),
      el('p',null,rawReport?.error || 'The worker did not respond. Check extension permissions and reload.'),
      el('button',{className:'m3-btn m3-btn-filled',onClick:()=>ctx.refresh(true)},'Retry')));
    return;
  }
  const report=rawReport;
  const missing=chrome.runtime.getManifest().permissions.filter(p=>!report.permissions.includes(p));
  const now = Date.now();
  const heartbeatAgeMs = report.diagnostics?.lastHeartbeatAt
    ? now - report.diagnostics.lastHeartbeatAt
    : Infinity;
  const storagePct = report.quotaBytes > 0 ? (report.bytesInUse / report.quotaBytes) * 100 : 0;

  const checks = [
    {
      title: 'Tracking Engine',
      level: report.fault ? 'error' : report.trackingEnabled ? 'ok' : 'warn',
      badge: report.fault ? 'Interrupted' : report.trackingEnabled ? 'Enabled' : 'Paused',
      desc: report.fault || (report.trackingEnabled
        ? report.activeSession?.domain
          ? `Currently tracking ${getFriendlyName(report.activeSession.domain)}${report.activeSession.pausedReason ? ` (paused: ${report.activeSession.pausedReason})` : ''}.`
          : 'Listening for active browser tabs.'
        : 'Tracking is off. Use the SitePulse switch to start recording website time.'),
    },
    {
      title: 'Heartbeat Alarm',
      level: !report.heartbeatAlarmActive ? 'error' : Number.isFinite(heartbeatAgeMs) && heartbeatAgeMs > 120000 ? 'warn' : 'ok',
      badge: !report.heartbeatAlarmActive ? 'Missing' : Number.isFinite(heartbeatAgeMs) && heartbeatAgeMs > 120000 ? 'Delayed' : 'Scheduled',
      desc: report.heartbeatAlarmActive
        ? `Last heartbeat: ${Number.isFinite(heartbeatAgeMs) ? `${formatDuration(heartbeatAgeMs, 'compact')} ago` : 'pending first tick'}. Total checkpoints: ${report.diagnostics?.totalCheckpoints || 0}.`
        : 'Background alarm is missing. Click "Repair & Rebuild" to restore it.',
    },
    {
      title: 'Idle Detection',
      level: report.idleState === 'active' ? 'ok' : 'warn',
      badge: report.idleState || 'unknown',
      desc: `Pauses tracking automatically after ${report.idleThresholdSeconds || 60}s of keyboard/mouse inactivity.`,
    },
    {
      title: 'Local Storage Quota',
      level: storagePct < 75 ? 'ok' : storagePct < 90 ? 'warn' : 'error',
      badge: `${storagePct.toFixed(1)}% used`,
      desc: `${formatBytes(report.bytesInUse || 0)} of ${formatBytes(report.quotaBytes || 10_485_760)} across ${report.dayCount || 0} day(s) and ${report.recentSessionCount || 0} recent session(s).`,
    },
    {
      title: 'Data Integrity',
      level: (report.anomalyCount || 0) === 0 ? 'ok' : 'warn',
      badge: (report.anomalyCount || 0) === 0 ? 'Healthy' : `${report.anomalyCount} issue${report.anomalyCount === 1 ? '' : 's'}`,
      desc:
        (report.anomalyCount || 0) === 0
          ? 'Checked daily site, time and session totals against available buckets.'
          : 'Missing or inconsistent totals. Back up before repair. Missing hourly detail cannot be reconstructed.',
    },
    {
      title: 'Permissions',
      level: missing.length ? 'error' : report.notifications==='denied' ? 'warn' : 'ok',
      badge: `${(report.permissions || []).length} granted`,
      desc: missing.length?'Missing permissions — '+missing.join(', '):report.notifications==='denied'?'Browser notifications are disabled.':`Active permissions: ${(report.permissions || []).join(', ') || 'none'}.`,
    },
  ];

  const hasErrors = checks.some((c) => c.level === 'error');
  const hasWarns = checks.some((c) => c.level === 'warn');

  root.appendChild(
    el(
      'header',
      { className: 'page-header' },
      el(
        'div',
        { className: 'page-title-group' },
        el('h1', { className: 'page-title' }, 'Fix Problems'),
        el('p', { className: 'page-subtitle' }, 'Local health diagnostics, alarm checks, and one-click data repair.')
      ),
      el(
        'div',
        { className: 'toolbar-controls' },
        el(
          'button',
          {
            className: 'm3-btn m3-btn-outlined m3-btn-sm',
            onClick: () => void ctx.refresh(true),
          },
          createIcon('refresh', 16),
          'Re-check'
        ),
        el(
          'button',
          {
            className: 'm3-btn m3-btn-filled m3-btn-sm',
            onClick: async () => {
              const approved=await ctx.confirmDialog({
                title:'Rebuild daily totals?',
                message:'Repair rebuilds totals from site records and drops malformed entries. Export a JSON backup in Settings first.',
                confirmLabel:'Rebuild',
              });
              if (!approved) return;
              const res = await sendBgMessage({ type: 'REPAIR_DATA' });
              if (!res.ok) throw new Error(res.error);
              ctx.showToast(
                res.ok
                  ? `Repaired ${res.repairedCount || 0} record(s) and verified alarms`
                  : 'Repair failed'
              );
              await ctx.refresh(true);
            },
          },
          createIcon('shield', 16),
          'Repair & Rebuild'
        )
      )
    )
  );

  // Summary Banner
  root.appendChild(
    el(
      'section',
      {
        className: 'm3-card diag-summary-banner',
        style: {
          background: hasErrors
            ? 'var(--md-sys-color-error-container)'
            : hasWarns
              ? 'var(--md-sys-color-warning-container)'
              : 'var(--md-sys-color-success-container)',
          color: hasErrors
            ? 'var(--md-sys-color-on-error-container)'
            : hasWarns
              ? 'var(--md-sys-color-on-warning-container)'
              : 'var(--md-sys-color-on-success-container)',
        },
      },
      el(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '14px' } },
        createIcon(hasErrors || hasWarns ? 'warning' : 'check_circle', 32),
        el(
          'div',
          null,
          el(
            'div',
            { style: { fontSize: '18px', fontWeight: '700' } },
            hasErrors
              ? 'Attention needed'
              : hasWarns
                ? 'Everything runs, with minor notes'
                : 'SitePulse is healthy'
          ),
          el(
            'div',
            { style: { fontSize: '13px', opacity: '0.88' } },
            hasErrors
              ? 'One or more tracking checks reported an issue.'
              : hasWarns ? 'Review the flagged checks below.' : 'The checks below passed.'
          )
        )
      ),
      el(
        'div',
        { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
        el(
          'button',
          {
            className: 'm3-btn m3-btn-tonal m3-btn-sm',
            onClick: async () => {
              const reply=await sendBgMessage({ type:'RESET_ACTIVE_SESSION' });
              if (!reply.ok) throw new Error(reply.error);
              ctx.showToast('Active session reset and resynced');
              await ctx.refresh(true);
            },
          },
          'Reset Session Lock'
        ),
        el(
          'button',
          {
            className: 'm3-btn m3-btn-tonal m3-btn-sm',
            onClick: async () => {
              const res = await sendBgMessage({ type: 'TEST_NOTIFICATION' });
              if (!res.ok) throw new Error(res.error);
              ctx.showToast('Browser accepted the test notification');
            },
          },
          createIcon('bell', 15),
          'Test Notification'
        )
      )
    )
  );

  // Check Cards Grid
  root.appendChild(
    el(
      'div',
      { className: 'diag-grid' },
      ...checks.map((c) =>
        el(
          'article',
          { className: 'm3-card diag-check-card' },
          el(
            'div',
            { className: 'diag-check-head' },
            el('span', { className: 'diag-check-title' }, c.title),
            statusPill(c.level, c.badge)
          ),
          el('div', { className: 'diag-check-desc' }, c.desc)
        )
      )
    )
  );

  // Sleep Gap Guard Notice + Error Log
  const errors = report.diagnostics?.errors || [];
  const gapInfo = report.diagnostics?.lastGapCappedAt
    ? `Last sleep/freeze gap guard triggered on ${new Date(report.diagnostics.lastGapCappedAt).toLocaleString()} (skipped abnormal ${formatDuration(report.diagnostics.lastGapCappedMs, 'full')} jump).`
    : 'No sleep/freeze jumps detected yet.';

  root.appendChild(
    el(
      'section',
      { className: 'm3-card' },
      el('h2', { className: 'card-title', style: { marginBottom: '8px' } }, 'Recent Diagnostics Log'),
      el('p', { className: 'diag-check-desc', style: { margin: '0 0 14px' } }, gapInfo),
      errors.length === 0
        ? el(
            'div',
            { className: 'log-item' },
            el('span', { style: { color: 'var(--md-sys-color-success)', fontWeight: '600' } }, 'No recorded background errors.'),
            el('span', { style: { color: 'var(--md-sys-color-on-surface-variant)' } }, 'Clean')
          )
        : el(
            'div',
            { className: 'log-list' },
            ...[...errors].reverse().map((err) =>
              el(
                'div',
                { className: 'log-item' },
                el('span', null, `[${err.scope}] ${err.message}`),
                el('span', { style: { color: 'var(--md-sys-color-on-surface-variant)', whiteSpace: 'nowrap' } }, new Date(err.ts).toLocaleTimeString())
              )
            )
          )
    )
  );
}

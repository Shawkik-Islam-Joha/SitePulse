import { MAX_MINUTES, focusTime } from '../../shared/focus.js';
import { createIcon } from '../../shared/icons.js';
import { startSession, stopSession } from '../../shared/storage.js';
import { el, getDayKey } from '../../shared/utils.js';

const button = (style, label, onClick, icon) => el('button', {
  type:'button', className:'m3-btn m3-btn-' + style, onClick
}, icon ? createIcon(icon,18) : null, label);

export function renderFocusView(root, ctx) {
  const {focus, blocking, settings} = ctx.state;
  const {active} = focus;
  const stats = focus.today?.date === getDayKey() ? focus.today : {count:0, minutes:0};
  const focusRules = blocking.rules.filter(r => r.enabled && r.mode === 'focus');
  const showBlocking = () => ctx.navigate('blocking');
  const makeRule = () => ctx.navigate('blocking', {add:'focus'});
  const until = active?.until;
  const duration = active ? active.until - active.start : 25 * 60000;
  const clock = el('strong', {
    className:'focus-digits tabular', role:'timer', 'aria-label':'Focus time remaining',
    dataset: active ? {focusUntil:until, duration} : {}
  }, focusTime(active ? until - Date.now() : duration));
  const dial = el('div', {className:'focus-dial'},
    el('div', {className:'focus-center'},
      createIcon('timer',24), clock,
      el('span', {className:'focus-caption'}, active ? 'Remaining' : 'Minutes')));
  if (active) dial.style.setProperty('--remaining', Math.max(0,(until - Date.now())*100/duration)+'%');

  const card = el('section', {className:'m3-card focus-main', 'aria-label':'Focus timer'}, dial);
  if (active) {
    const end = new Date(until).toLocaleTimeString([], {hour:'numeric',minute:'2-digit'});
    card.append(el('h2', {className:'focus-title'}, 'Focusing until ' + end),
      el('p', {className:'focus-copy'}, active.block && focusRules.length
        ? 'Focus rules apply until the timer ends.' : 'Focus rules are off for this session.'),
      button('tonal','End session', async () => {
        if (!await ctx.confirmDialog({title:'End this session early?',
          message:'This session won’t count toward today’s completed timers. Always-on and scheduled rules will stay in effect.',
          confirmLabel:'End session'})) return;
        await stopSession(active.id);
        ctx.showToast('Session ended');
        await ctx.refresh();
      }, 'close'));
  } else {
    const presets = el('div', {className:'focus-presets', role:'group', 'aria-label':'Focus duration'});
    const input = el('input', {type:'number', className:'m3-input', min:'1', max:String(MAX_MINUTES),
      required:true, step:'1', value:'25', 'aria-label':'Custom minutes'});
    function preview() {
      const value = input.checkValidity() ? input.valueAsNumber : 0;
      clock.textContent = value ? focusTime(value * 60000) : '–:––';
      for (const b of presets.children) {
        const selected = Number(b.dataset.minutes) === value;
        b.setAttribute('aria-pressed', String(selected));
        b.classList.toggle('active', selected);
      }
    }
    for (const minutes of [15,25,45,60]) {
      presets.append(el('button', {type:'button', className:'m3-chip', dataset:{minutes},
        onClick:() => { input.value = String(minutes); preview(); }}, minutes + ' min'));
    }
    input.addEventListener('input', preview);
    preview();
    const block = el('input', {type:'checkbox', checked:focusRules.length > 0});
    card.append(presets, el('label', {className:'focus-inline'}, 'Custom minutes', input),
      focusRules.length ? el('label', {className:'focus-inline'}, block,'Apply focus-only rules') :
        button('text','Add a focus-only rule', makeRule, 'plus'),
      button('filled','Start focus', async () => {
        if (!input.reportValidity()) return;
        await startSession(input.valueAsNumber, block.checked);
        await ctx.refresh();
      }, 'play'));
  }
  const detail = (label, value) => el('div', null, el('strong', {className:'tabular'}, String(value)),
    el('span', {className:'focus-copy'}, label));
  const rulesText = focusRules.length
    ? focusRules.length + (focusRules.length === 1 ? ' focus rule enabled' : ' focus rules enabled')
    : 'No focus rules enabled';
  const summary = el('div', {className:'focus-side'},
    el('section', {className:'m3-card focus-panel'},
      el('h2', {className:'focus-title'}, createIcon('check_circle',21),'Completed today'),
      el('div', {className:'focus-stats'}, detail('Sessions',stats.count), detail('Minutes',stats.minutes)),
      el('p', {className:'focus-copy'}, 'Full timers count on the day they finish, even if you close the browser.')),
    el('section', {className:'m3-card focus-panel'},
      el('h2', {className:'focus-title'}, createIcon('shield',21),'Distractions'),
      el('strong', null, rulesText),
      el('p', {className:'focus-copy'}, 'Choose sites or categories to block while focusing. Always-on and scheduled rules work independently.'),
      button('tonal','Manage blocks',showBlocking,'arrow_right')),
    el('p', {className:'focus-copy focus-tip'},createIcon('bell',18),
      settings.notificationsEnabled ? 'Completion alerts use your browser’s notification settings.' :
        'Notifications are off. You can enable them in Settings.'));
  root.append(el('header',{className:'page-header'},el('div',{className:'page-title-group'},
    el('h1',{className:'page-title'},'Focus Mode'),
    el('p',{className:'page-subtitle'},'Choose a timer and give one task your attention.'))),
    el('div',{className:'focus-layout'},card,summary));
}

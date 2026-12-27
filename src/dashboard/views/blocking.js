import { WEEK, activeUntil, nextSchedule, domains, parseDomainFile, MAX_LIST_BYTES } from '../../shared/blocking.js';
import { createIcon } from '../../shared/icons.js';
import { saveBlocking } from '../../shared/storage.js';
import { el, downloadTextFile } from '../../shared/utils.js';

let scheduleWake;
const modes = {always:'Always', focus:'During focus', schedule:'Scheduled'};
const button = (style, label, onClick, icon) => el('button', {
  type:'button', className:'m3-btn m3-btn-sm m3-btn-' + style, onClick
}, icon ? createIcon(icon,17) : null, label);
const field = (label, input) => el('label',{className:'field-group'},el('span',{className:'field-label'},label),input);
const hint = text => el('p',{className:'focus-copy'},text);
const options = (values, selected) => el('select',{className:'m3-select'},
  ...Object.entries(values).map(([value,name]) => el('option',{value,selected:value === selected},name)));
const readList = input => domains(input.value.split(/[\r\n,;]+/).map(s=>s.trim()).filter(Boolean));
const exportList = (name, list) => downloadTextFile('sitepulse-' + name + '.json',
  JSON.stringify(list, null, 2), 'application/json');

async function save(ctx, policy, message) {
  await saveBlocking(policy, ctx.state.blockRevision);
  ctx.showToast(message);
  await ctx.refresh();
}

function edit(ctx, {rule, exceptions = false, mode = 'always'} = {}) {
  const {blocking, categories} = ctx.state;
  const current = exceptions ? blocking.allow : rule?.domains || [];
  const target = options({sites:'Websites', category:'Category'}, rule?.category ? 'category' : 'sites');
  const category = options(Object.fromEntries(categories.map(c => [c.id,c.name])), rule?.category);
  const when = options(modes, rule?.mode || mode);
  const start = el('input', {type:'time', className:'m3-input', value:rule?.start || '09:00'});
  const end = el('input', {type:'time', className:'m3-input', value:rule?.end || '17:00'});
  const strict = el('input', {type:'checkbox', checked:rule?.strict});
  const entries = el('textarea', {className:'m3-input', rows:4, spellcheck:'false',
    autocomplete:'off', autocapitalize:'none', placeholder:'example.com\nnews.example.org', value:current.join('\n')});
  const error = el('div', {className:'blocking-error hidden',role:'alert',tabindex:-1});
  const feedback = el('span', {className:'field-hint',role:'status'});
  const showError = e => {
    error.classList.remove('hidden');
    error.textContent = e.message;
    error.focus();
  };
  const upload = el('input', {type:'file',className:'hidden',accept:'application/json,.json'});
  const load = button('tonal','Import JSON',()=>upload.click(),'upload');
  upload.onchange = async () => {
    const file = upload.files?.[0];
    if (!file) return;
    load.disabled = submit.disabled = true;
    try {
      if (file.size > MAX_LIST_BYTES) throw new Error('Choose a JSON file up to 4 MiB.');
      const added = parseDomainFile(await file.text());
      const previous = readList(entries);
      const combined = domains([...new Set([...previous, ...added])]);
      entries.value = combined.join('\n');
      feedback.textContent = (combined.length - previous.length) + ' new · ' + combined.length + ' total. Save to apply.';
      error.classList.add('hidden');
    } catch (e) {
      showError(e);
    } finally {
      upload.value = '';
      load.disabled = submit.disabled = false;
    }
  };
  entries.oninput = () => { feedback.textContent = ''; };
  const sites = el('div', {className:'blocking-fields'},
    field(exceptions ? 'Allowed domains' : 'Domains', entries),
    hint('Enter one domain per line. Each entry covers its subdomains. Import a JSON array of domain names up to 4 MiB.'),
    el('div',{className:'toolbar-controls'}, load, upload, feedback));
  const selected = new Set(rule?.days || [1,2,3,4,5]);
  const days = el('div', {className:'day-toggle-row', role:'group','aria-label':'Start days'});
  WEEK.forEach((label, i) => {
    const btn = el('button',{type:'button',className:'day-toggle',onClick:()=>{
      if (selected.has(i)) selected.delete(i);
      else selected.add(i);
      update();
    }},label);
    function update() {
      btn.classList.toggle('active',selected.has(i));
      btn.setAttribute('aria-pressed',String(selected.has(i)));
    }
    update();
    days.append(btn);
  });
  const schedule = el('div',{className:'blocking-fields'},
    el('div',{className:'field-row'},field('Start time',start),field('End time',end)),
    el('span',{className:'field-label'},'Start days'), days,
    hint('Local time. An earlier end time continues into the following day.'));
  const categoryField = el('div',{className:'blocking-fields'}, field('Category',category),
    hint('Category rules follow your assignments. Uncategorized can block most websites you visit.'));
  const update = () => {
    sites.classList.toggle('hidden', !exceptions && target.value !== 'sites');
    categoryField.classList.toggle('hidden', target.value !== 'category');
    schedule.classList.toggle('hidden', when.value !== 'schedule');
    error.classList.add('hidden');
  };
  when.onchange = target.onchange = update;
  update();
  const body = el('div', {className:'blocking-fields'},
    exceptions ? hint('These domains bypass website blocks, including strict rules. Daily usage limits still apply.') :
      el('div',{className:'field-row'},field('Block',target),field('When',when)),
    sites, exceptions ? null : [
      categoryField, schedule,
      el('label',{className:'focus-inline'},strict,'Strict mode · Disable the five-minute snooze'),
      hint('Blocking works while tracking is off. You can still edit or disable a strict rule.')
    ], error);
  const submit = button('filled',exceptions ? 'Save allowlist' : 'Save rule',async()=>{
    try {
      let next;
      if (exceptions) {
        next = {...blocking, allow:readList(entries)};
      } else {
        const changed = {
          id:rule?.id || crypto.randomUUID(), enabled:rule?.enabled ?? true,
          mode:when.value, strict:strict.checked,
          ...(target.value === 'sites' ? {domains:readList(entries)} : {category:category.value}),
          ...(when.value === 'schedule' ? {days:[...selected], start:start.value, end:end.value} : {})
        };
        if (changed.domains?.length === 0) throw new Error('Enter a domain or choose a category.');
        const rules = rule ? blocking.rules.map(r => r.id === rule.id ? changed : r) : [...blocking.rules,changed];
        next = {...blocking, rules};
      }
      await saveBlocking(next, ctx.state.blockRevision);
    } catch (e) {
      if (!error.isConnected) throw e;
      return showError(e);
    }
    if (body.isConnected) ctx.closeModal();
    ctx.showToast(exceptions ? 'Allowlist updated' : 'Blocking rule saved');
    await ctx.refresh();
  });
  ctx.openModal({title:exceptions ? 'Edit allowlist' : rule ? 'Edit blocking rule' : 'New blocking rule',
    body, footer:[button('text','Cancel',ctx.closeModal),submit]});
  if (exceptions || target.value === 'sites') entries.focus();
}

function ruleRow(ctx, rule) {
  const {blocking, categories, focus} = ctx.state;
  const name = rule.category ? categories.find(c=>c.id === rule.category)?.name :
    rule.domains[0] + (rule.domains.length > 1 ? ' +' + (rule.domains.length - 1) : '');
  const label = rule.mode === 'schedule'
    ? (rule.days.length === 7 ? 'Every day' : rule.days.map(d=>WEEK[d]).join(', ')) +
      ' · ' + rule.start + '–' + rule.end + (rule.end < rule.start ? ' the next day' : '')
    : modes[rule.mode];
  const action = (icon, title, onClick) => el('button', {type:'button',
    className:'m3-icon-btn m3-icon-btn-sm',title,'aria-label':title + ' for ' + name,onClick},createIcon(icon,17));
  const toggle = el('button', {type:'button',className:'m3-switch m3-switch-sm',role:'switch',
    'aria-label':'Block ' + name,'aria-checked':String(rule.enabled),
    onClick:() => save(ctx,{...blocking,rules:blocking.rules.map(r=>
      r.id === rule.id ? {...rule,enabled:!rule.enabled} : r)},rule.enabled ? 'Rule disabled' : 'Rule enabled')
  }, el('span',{className:'m3-switch-thumb'}));
  const active = activeUntil(rule, focus.active, Date.now());
  return el('article',{className:'blocking-row'},
    el('span',{className:'block-symbol'},createIcon(rule.category ? 'category' : 'globe',20)),
    el('div',{className:'blocking-info'},el('strong',null,name),
      hint([label, rule.strict && 'Strict', rule.category && 'Category'].filter(Boolean).join(' · '))),
    el('div',{className:'blocking-actions'},
      el('span',{dataset:rule.mode === 'schedule' && rule.enabled ? {schedule:rule.id} : {},
        className:'badge-pill ' + (active ? 'badge-primary' : 'badge-neutral')},
        !rule.enabled ? 'Off' : active ? 'Active' : 'Waiting'),
      rule.domains ? action('download','Export domains',()=>exportList('domains',rule.domains)) : null,
      action('edit','Edit rule',()=>edit(ctx,{rule})),
      action('trash','Delete rule',async()=>{
        if (!await ctx.confirmDialog({title:'Delete blocking rule?',message:'Remove the rule for ' + name + '?',
          confirmLabel:'Delete',danger:true})) return;
        await save(ctx,{...blocking,rules:blocking.rules.filter(r=>r.id !== rule.id)},'Rule deleted');
      }), toggle));
}

export function renderBlockingView(root, ctx) {
  clearTimeout(scheduleWake);
  const {blocking,blockError} = ctx.state;
  const {rules, allow} = blocking;
  const add = () => edit(ctx);
  const list = el('section',{className:'m3-card blocking-list','aria-label':'Blocking rules'});
  const search = el('input',{className:'m3-input m3-input-sm', type:'search',
    'aria-label':'Search blocking rules',placeholder:'Search sites or categories'});
  function renderRows() {
    const q = search.value.trim().toLowerCase();
    const matches = rules.filter(rule => !q || (rule.domains ? rule.domains.some(d=>d.includes(q)) :
      ctx.state.categories.find(c=>c.id===rule.category)?.name.toLowerCase().includes(q)));
    list.replaceChildren(...matches.map(rule=>ruleRow(ctx,rule)));
    if (!matches.length && rules.length) list.append(hint('No matching rules.'));
  }
  search.oninput = renderRows;
  root.append(el('header',{className:'page-header'},
    el('div',{className:'page-title-group'},el('h1',{className:'page-title'},'Website Blocking'),
      el('p',{className:'page-subtitle'},'Choose which websites to set aside and when.')),
    button('filled','Add rule',add,'plus')));
  if (blockError) root.append(el('div',{className:'blocking-error',role:'alert'},
    'Saved rules could not be read. Saving a new list will replace them. Restore a valid backup to recover them.'));
  if (!rules.length) {
    list.append(el('div',{className:'blocking-empty'},
      el('span',{className:'block-symbol'},createIcon('shield',30)),
      el('h2',{className:'focus-title'},'Choose your first distraction'),
      hint('Block a site, import a JSON domain list, or pause a whole category.'),
      el('div',{className:'toolbar-controls'},button('tonal','Add websites',add,'globe'),
        button('outlined','During focus',()=>edit(ctx,{mode:'focus'}),'timer'))));
  } else {
    root.append(el('div',{className:'page-header'},
      el('h2',{className:'focus-title'},rules.length + (rules.length === 1 ? ' rule' : ' rules')),search));
    renderRows();
    // Refresh scheduled labels at local boundaries without interrupting an
    // open editor or losing the current filter.
    function refreshBadges() {
      if (!ctx.isCurrent()) return;
      for (const node of list.querySelectorAll('[data-schedule]')) {
        const rule = rules.find(r=>r.id === node.dataset.schedule);
        const active = Boolean(activeUntil(rule, null, Date.now()));
        node.textContent = active ? 'Active' : 'Waiting';
        node.classList.toggle('badge-primary', active);
        node.classList.toggle('badge-neutral', !active);
      }
      const next = nextSchedule(rules, Date.now());
      if (Number.isFinite(next)) scheduleWake = setTimeout(refreshBadges, Math.max(100, next-Date.now()+50));
    }
    refreshBadges();
  }
  root.append(list,el('section',{className:'m3-card blocking-row'},
    el('span',{className:'block-symbol'},createIcon('check_circle',20)),
    el('div',{className:'blocking-info'},el('strong',null,'Allowlist · ' + allow.length),
      hint('Exceptions override website blocks. Daily limits still apply.')),
    el('div',{className:'toolbar-controls'},
      allow.length ? button('text','Export JSON',()=>exportList('allowlist',allow)) : null,
      button('tonal','Edit allowlist',()=>edit(ctx,{exceptions:true})))),
    hint('SitePulse redirects the active tab after navigation, so a page may appear briefly. Website blocks work even when time tracking is paused or a site is excluded from tracking. Local files and private windows are ignored.'));
  if (ctx.params.get('add') === 'focus') edit(ctx,{mode:'focus'});
}

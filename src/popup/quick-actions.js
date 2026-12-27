import { createIcon } from '../shared/icons.js';
import { quickSite } from '../shared/storage.js';
import { el, getDayKey, isDomainExcluded, showFailure } from '../shared/utils.js';

const button = (style, label, onClick) => el('button',{
  type:'button',className:'m3-btn m3-btn-sm m3-btn-' + style,onClick
},label);

function siteDialog(site, action, state, openDashboard, saved) {
  const previous = document.querySelector('.quick-dialog');
  if (previous?.open) return;
  previous?.remove();
  const config = {
    limit:['Set a daily limit','Save limit','limits','All limits'],
    block:['Block website','Save block','blocking','All rules'],
    exclude:['Exclude from tracking','Exclude website','settings','Settings'],
    include:['Remove exclusion','Remove exclusion','settings','Settings']
  };
  const [title,label,route,link] = config[action];
  const details = el('div',{className:'quick-details'});
  const hint = text => el('p',null,text);
  let options = () => ({});
  if (action === 'limit') {
    const minutes = el('input',{type:'number',min:1,max:1439,step:1,required:true,
      value:30,className:'m3-input','aria-label':'Daily minutes'});
    details.append(el('label',{className:'quick-field'},'Daily minutes',minutes),
      hint('Applies every day to this website. You’ll get a warning at 80% if notifications are on.'),
      !state.settings.trackingEnabled ? hint('The limit will apply when you resume tracking.') : '');
    options = () => ({minutes:minutes.valueAsNumber});
  } else if (action === 'block') {
    const mode = el('select',{className:'m3-select','aria-label':'Block when'},
      el('option',{value:'always'},'Always'),el('option',{value:'focus'},'During focus'));
    const strict = el('input',{type:'checkbox'});
    details.append(el('label',{className:'quick-field'},'Block when',mode),
      el('label',{className:'quick-strict'},strict,'Strict mode · No five-minute snooze'),
      hint('Covers this site and its subdomains, even while tracking is paused. An active rule redirects this tab immediately.'));
    options = () => ({mode:mode.value,strict:strict.checked});
  } else {
    details.append(hint(action === 'exclude'
      ? 'Stop tracking and daily limits for this site and its subdomains. Saved history and website blocks stay in place.'
      : 'Allow tracking and daily limits for this site and its subdomains when tracking is on. Website blocks stay in place.'));
  }
  const error = el('div',{role:'alert',className:'quick-error hidden',tabindex:-1});
  const review = button('text',link,()=>openDashboard(route));
  const cancel = button('tonal','Cancel',dismiss);
  const submit = el('button',{type:'submit',className:'m3-btn m3-btn-filled m3-btn-sm'},label);
  const form = el('form',null,el('h2',{id:'quick-title'},title),
    el('strong',{className:'quick-domain'},site.domain),details,error,
    el('div',{className:'quick-buttons'},review,cancel,submit));
  const dialog = el('dialog',{className:'quick-dialog','aria-labelledby':'quick-title'},form);
  form.onsubmit = async event => {
    event.preventDefault();
    if (submit.disabled) return;
    const values = options();
    submit.disabled = cancel.disabled = review.disabled = true;
    try {
      await quickSite(site,action,values);
    } catch (err) {
      submit.disabled = cancel.disabled = review.disabled = false;
      error.classList.remove('hidden');
      error.textContent = err.message;
      error.focus();
      return;
    }
    dismiss();
    const messages = {limit:'Daily limit saved', block:'Blocking rule saved',
      exclude:'Tracking exclusion added',include:'Tracking exclusion removed'};
    try { await saved(messages[action]); }
    catch { showFailure(new Error('Saved. Reopen the popup to refresh.')); }
  };
  // The browser queues the close event. A second action can arrive before it fires.
  function dismiss() {
    dialog.close();
    dialog.remove();
  }
  dialog.oncancel = event => {
    event.preventDefault();
    if (!submit.disabled) dismiss();
  };
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  try { dialog.showModal(); }
  catch (err) { dialog.remove(); throw err; }
}

function row(icon, name, onClick, description) {
  return el('button',{type:'button',className:'quick-row','aria-label':name,onClick},
    el('span',{className:'quick-symbol'},createIcon(icon,18)),
    el('span',null,el('strong',null,name),description ? el('small',null,description) : null),
    createIcon('chevron_right',18));
}

export function renderActions(root, site, state, openDashboard, saved) {
  const today = row('calendar','Today’s stats',()=>openDashboard('overview?day=' + getDayKey()),
    'Open today in the dashboard');
  if (!site) {
    root.append(el('div',{className:'quick-empty'},
      createIcon('globe',24), el('strong',null,site === undefined ? 'Checking this tab…' : 'Open a website for site actions'),
      site === undefined ? null : el('p',null,'Site actions are available on regular HTTP and HTTPS pages.')),today);
    return;
  }
  const {domain} = site;
  const list = state.settings.excludedDomains;
  const excluded = isDomainExcluded(domain,list);
  const parent = isDomainExcluded(domain,list.filter(d=>d!==domain));
  const hasLimit = state.limits.some(l=>l.type === 'site' && l.target === domain);
  const edit = action=>()=>siteDialog(site,action,state,openDashboard,saved);
  root.append(el('div',{className:'quick-heading'},
    el('span',null,'Current website'),el('strong',{title:domain},domain)),
    hasLimit ? row('speed','Manage site limits',()=>openDashboard('limits'),'A limit already exists') :
      !excluded ? row('speed','Set daily limit',edit('limit')) : '',
    row('block','Block website',edit('block')),
    parent ? row('settings','Review exclusions',()=>openDashboard('settings'),'A parent domain is excluded') :
      excluded ? row('refresh','Remove exclusion',edit('include')) :
        row('shield','Exclude from tracking',edit('exclude')), today);
}

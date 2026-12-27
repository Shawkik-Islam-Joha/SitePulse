import { matchesHostList } from '../shared/blocking.js';
import { websiteTarget } from '../shared/quick-actions.js';
import { isDomainExcluded } from '../shared/utils.js';
import { validHost } from '../shared/validation.js';

// Run inside the worker's existing write queue. Re-check the tab after storage
// reads so a stale popup cannot apply a rule to the next website or window.
export async function siteEdit(state, message) {
  const {site, action} = message;
  if (!validHost(site?.domain)) throw new Error('Choose a website to use this action.');
  let current;
  try {
    const win = await chrome.windows.getLastFocused({populate:false});
    if (win.focused && !win.incognito && win.id === site.windowId) {
      const [tab] = await chrome.tabs.query({active:true,windowId:win.id});
      current = websiteTarget(tab);
    }
  } catch { /* Browser focus or the tab can disappear while the popup is open. */ }
  if (!current || current.domain !== site.domain || current.tabId !== site.tabId || current.windowId !== site.windowId) {
    throw new Error('The active website changed. Reopen Quick Actions and try again.');
  }
  const {domain} = current;
  const exclusions = state.settings.excludedDomains;
  const excluded = isDomainExcluded(domain,exclusions);
  if (action === 'limit') {
    const {minutes} = message;
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1439) {
      throw new Error('Choose 1 to 1,439 whole minutes.');
    }
    if (excluded) throw new Error('Remove the tracking exclusion before adding a limit.');
    return {type:'LIMIT',limit:{id:crypto.randomUUID(),type:'site',target:domain,
      limitMs:minutes*60000,enabled:true,strict:false,warnPercent:80,daysOfWeek:[0,1,2,3,4,5,6]}};
  }
  if (action === 'exclude' || action === 'include') {
    const enabled = action === 'exclude';
    if (enabled === excluded || (!enabled && isDomainExcluded(domain,exclusions.filter(d=>d!==domain)))) {
      throw new Error('This site’s exclusion changed or comes from a parent domain. Review exclusions in Settings.');
    }
    return {type:'EXCLUSION',domain,enabled};
  }
  if (action === 'block') {
    const {mode, strict} = message;
    if (!['always','focus'].includes(mode) || typeof strict !== 'boolean') throw new Error('Choose a valid blocking mode.');
    if (state.blockError) throw new Error('Repair saved rules in Website Blocking before adding a rule.');
    const {allow,rules} = state.blocking;
    if (matchesHostList(domain,allow)) {
      throw new Error('The allowlist covers this site. Review exceptions in Website Blocking first.');
    }
    if (rules.some(r=>r.domains && matchesHostList(domain,r.domains) &&
        (r.mode === mode || (r.enabled && r.mode === 'always')))) {
      throw new Error('A rule already covers this site. Review it in Website Blocking.');
    }
    const rule = {id:crypto.randomUUID(),enabled:true,strict,mode,domains:[domain]};
    // Append to the latest list. The normal blocking validator checks all
    // size bounds and category references before the rule can take effect.
    return {type:'SET_BLOCKING',blocking:{rules:[...rules,rule],allow},revision:state.blockRevision};
  }
  throw new Error('Unknown website action.');
}

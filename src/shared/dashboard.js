// IDs are part of the backup format. Labels can change without losing a layout.
export const WIDGETS = Object.freeze({
  chart: 'Usage chart',
  time: 'Total usage',
  sessions: 'Total sessions',
  average: 'Average daily usage',
  goal: 'Peak hour / daily goal',
  insights: 'Smart Insights',
  files: 'Local Files',
  sites: 'Your Usage',
  siteShare: 'Website usage chart',
  categories: 'Category usage chart'
});
export const RANGES = Object.freeze({
  day:'Today', '7d':'Last 7 days', '30d':'Last 30 days', month:'This month', year:'This year'
});
const keys = Object.keys(WIDGETS);

export function defaultDashboard() {
  return {order:[...keys], hidden:[], range:'day', density:'comfortable'};
}

function validList(list) {
  return Array.isArray(list) && list.length <= keys.length &&
    new Set(list).size === list.length && list.every(key => keys.includes(key));
}

export function checkDashboard(input) {
  if (!validList(input?.order) || input.order.length !== keys.length ||
      !validList(input.hidden) || !Object.keys(RANGES).includes(input.range) ||
      !['comfortable','compact'].includes(input.density)) {
    throw new Error('Invalid dashboard layout. Reset the layout or choose a valid backup.');
  }
  if (input.hidden.length === keys.length) throw new Error('Keep at least one widget visible.');
  const {order, hidden, range, density} = input;
  return {order:[...order], hidden:keys.filter(k=>hidden.includes(k)), range, density};
}

export function sameDashboard(a,b) {
  return a.range === b.range && a.density === b.density &&
    a.order.every((k,i)=>k === b.order[i]) && a.hidden.length === b.hidden.length &&
    a.hidden.every((k,i)=>k === b.hidden[i]);
}

// Consecutive metrics and pies can share space. Group only adjacent widgets,
// so visual order, keyboard navigation and screen reader order always agree.
const metrics = new Set(['time','sessions','average','goal']);
function family(id) {
  if (metrics.has(id)) return 'metrics';
  if (id === 'siteShare' || id === 'categories') return 'pies';
  return id;
}

export function dashboardRows(ids) {
  const groups = [];
  for (const id of ids) {
    const kind = family(id);
    const last = groups.at(-1);
    if (last?.kind === kind) last.ids.push(id);
    else groups.push({kind,ids:[id]});
  }
  const rows = [];
  for (let i=0; i<groups.length; i++) {
    const a = groups[i], b = groups[i+1];
    const pair = b && [a.kind,b.kind].sort().join('+');
    const row = [a];
    if (pair === 'pies+sites' || (pair === 'chart+metrics' && Math.max(a.ids.length,b.ids.length) >= 3)) {
      row.push(b);
      i++;
    }
    rows.push(row);
  }
  return rows;
}

import { WIDGETS, RANGES, checkDashboard, defaultDashboard, dashboardRows } from '../../shared/dashboard.js';
import { createIcon } from '../../shared/icons.js';
import { saveDashboard } from '../../shared/storage.js';
import { el } from '../../shared/utils.js';

const button = (kind, name, onClick) => el('button', {
  type:'button', className:'m3-btn m3-btn-sm m3-btn-' + kind, onClick
}, name);

function picker(label, values, value) {
  const select = el('select', {className:'m3-select m3-select-sm','aria-label':label},
    ...Object.entries(values).map(([id,text]) => el('option',{value:id,selected:id===value},text)));
  return {select, field:el('label',{className:'field-group'},el('span',{className:'field-label'},label),select)};
}

export function editLayout(ctx, onSave) {
  const expected = {dashboard:ctx.state.dashboard, chart:ctx.state.settings.defaultChartType};
  // Only the Save button writes. Moving a row or cancelling never changes the live page.
  const draft = checkDashboard(expected.dashboard);
  const range = picker('Default date range', RANGES, draft.range);
  const chart = picker('Default chart', {line:'Line',bar:'Bar'}, expected.chart);
  const density = picker('Layout', {comfortable:'Comfortable',compact:'Compact'},draft.density);
  const count = el('span',{className:'badge-pill badge-primary'});
  const message = el('span',{role:'status', className:'sr-only'});
  const error = el('div',{className:'layout-error hidden',role:'alert',tabindex:-1});
  const list = el('ol',{className:'widget-list','aria-label':'Dashboard widget order'});
  let dragged;
  function updateCount() {
    count.textContent = (draft.order.length-draft.hidden.length) + ' of ' + draft.order.length + ' visible';
    error.classList.add('hidden');
  }
  function move(id, to, control) {
    const from = draft.order.indexOf(id);
    if (from < 0 || from === to || to < 0 || to >= draft.order.length) return;
    draft.order.splice(from,1);
    draft.order.splice(to,0,id);
    redraw();
    const row = list.children[to];
    const target = control && row.querySelector('.' + control);
    (target && !target.disabled ? target : row.querySelector('input')).focus({preventScroll:true});
    row.scrollIntoView({block:'nearest'});
    message.textContent = WIDGETS[id] + ' moved to position ' + (to+1) + ' of ' + draft.order.length;
  }
  function redraw() {
    updateCount();
    list.replaceChildren(...draft.order.map((id, index)=>{
      const label = WIDGETS[id];
      const visible = el('input',{type:'checkbox',checked:!draft.hidden.includes(id),'aria-label':label});
      const handle = el('span',{className:'widget-grip',draggable:'true','aria-hidden':'true',
        title:'Drag to reorder'},createIcon('grip',18));
      const arrow = (direction, offset) => el('button',{
        type:'button',className:'m3-icon-btn m3-icon-btn-sm move-' + direction,
        disabled:index + offset < 0 || index + offset >= draft.order.length,
        'aria-label':'Move ' + label + ' ' + direction, title:'Move ' + direction,
        onClick:()=>move(id,index+offset,'move-' + direction)
      },createIcon('arrow_' + direction,17));
      const row = el('li',{className:'widget-row',dataset:{id}},handle,
        el('label',null,visible,el('span',null,label)),arrow('up',-1),arrow('down',1));
      visible.onchange = () => {
        draft.hidden = visible.checked ? draft.hidden.filter(k=>k!==id) : [...draft.hidden,id];
        updateCount();
      };
      handle.ondragstart = event => {
        dragged = id;
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain',label);
      };
      handle.ondragend = () => {
        dragged = null;
        list.querySelectorAll('.drop-target').forEach(n=>n.classList.remove('drop-target'));
      };
      row.ondragover = event => {
        if (!dragged || dragged === id) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        row.classList.add('drop-target');
      };
      row.ondragleave = event => {
        if (!row.contains(event.relatedTarget)) row.classList.remove('drop-target');
      };
      row.ondrop = event => {
        event.preventDefault();
        if (dragged) move(dragged,index);
        dragged = null;
      };
      return row;
    }));
  }
  redraw();
  const body = el('div',{className:'layout-editor'},
    el('div',{className:'layout-pickers'},range.field,chart.field,density.field),
    el('div',{className:'card-head'},el('h3',{className:'card-title'},'Widgets'),count),
    el('p',{className:'field-hint'},'Drag the handles or use the arrows to reorder. Hide a widget without deleting its data.'),
    list, message,
    el('p',{className:'field-hint'},'Smart Insights appears for today or the latest week. Local Files appears when the range includes file activity.'),
    error);
  const reset = button('text','Reset layout',()=>{
    Object.assign(draft,defaultDashboard());
    range.select.value = draft.range;
    chart.select.value = 'line';
    density.select.value = draft.density;
    redraw();
    message.textContent = 'Defaults restored. Save to apply.';
    body.closest('.modal-body').scrollTop = 0;
  });
  reset.classList.add('layout-reset');
  const save = button('filled','Save layout', async()=>{
    let next;
    const chartType = chart.select.value;
    try {
      next = checkDashboard({...draft, range:range.select.value, density:density.select.value});
      await saveDashboard(next,chartType,expected);
    } catch (err) {
      if (!body.isConnected) throw err;
      error.textContent = err.message;
      error.classList.remove('hidden');
      error.focus();
      return;
    }
    if (body.isConnected) ctx.closeModal();
    onSave(next,chartType);
    ctx.showToast('Dashboard layout saved');
    await ctx.refresh();
  });
  ctx.openModal({title:'Customize dashboard',wide:true,body,
    footer:[reset,button('text','Cancel',ctx.closeModal),save]});
}

export function placeWidgets(root, layout, widgets, customize) {
  const panel = el('div',{className:'dashboard-widgets ' + layout.density});
  const ids = layout.order.filter(id=>!layout.hidden.includes(id) && widgets[id]);
  const column = ({kind, ids}, paired) => {
    const nodes = ids.map(id=>{
      const node = widgets[id];
      node.dataset.widget = id;
      return node;
    });
    if (kind === 'metrics') return el('section',{className:'kpi-column'},
      el('h3',{className:'section-label'},'Total Usage Stats'),
      el('div',{className:'kpi-grid' + (paired ? '' : ' metrics-row')},nodes));
    if (kind === 'pies') return el('section',{className:paired ? 'charts-stack' : 'pie-row'},nodes);
    return nodes[0];
  };
  for (const row of dashboardRows(ids)) {
    if (row.length === 1) panel.append(column(row[0],false));
    else {
      const top = row.some(c=>c.kind==='chart');
      const reverse = row[0].kind !== (top ? 'chart' : 'sites');
      const grid = top ? 'overview-top-grid' : 'overview-bottom-grid';
      panel.append(el('div',{className:grid + (reverse ? ' reverse' : '')},row.map(c=>column(c,true))));
    }
  }
  if (!ids.length) panel.append(el('section',{className:'m3-card empty-state'},
    el('h2',{className:'empty-state-title'},'No widgets for this selection'),
    el('p',{className:'empty-state-desc'},'Try another date range, clear the filters or show more widgets.'),
    button('tonal','Choose widgets',customize)));
  root.append(panel);
}

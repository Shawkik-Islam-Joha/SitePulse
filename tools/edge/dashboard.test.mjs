import assert from 'node:assert/strict';
import test from 'node:test';
import { checkDashboard, dashboardRows, defaultDashboard, WIDGETS } from '../../src/shared/dashboard.js';
import { normalizeState } from '../../src/shared/storage.js';
import { websiteTarget } from '../../src/shared/quick-actions.js';

test('Old profiles keep the original widgets, chart preference and date defaults', () => {
  const old = normalizeState({settings:{defaultChartType:'bar'}});
  assert.deepEqual(old.dashboard,defaultDashboard());
  assert.equal(old.dashboard.range,'day');
  assert.equal(old.settings.defaultChartType,'bar');
  old.dashboard.order.reverse();
  assert.deepEqual(defaultDashboard().order,Object.keys(WIDGETS));
});

test('Missing, duplicate, unknown and completely hidden widgets cannot blank a profile', () => {
  const d = defaultDashboard();
  for (const patch of [{order:d.order.slice(1)}, {order:[...d.order.slice(1),'goal']},
    {hidden:['chart','chart']},{hidden:['other']},{hidden:d.order},{range:'custom'},
    {order:null},{density:false},{density:'mini'},{range:'__proto__'}]) {
    const dashboard = {...d,...patch};
    assert.throws(()=>checkDashboard(dashboard));
    assert.deepEqual(normalizeState({dashboard}).dashboard,d);
  }
  assert.deepEqual(checkDashboard({...d, extra:123}),d);
});

test('Every widget subset preserves its exact order, including reversed and split groups', () => {
  const ids = defaultDashboard().order;
  for (let mask=1; mask<(1<<ids.length); mask++) {
    const visible = ids.filter((_,i)=>mask & (1<<i));
    for (const order of [visible,[...visible].reverse(),[...visible.slice(2),...visible.slice(0,2)]]) {
      const rows = dashboardRows(order);
      assert.ok(rows.every(r=>r.length===1 || r.length===2));
      assert.deepEqual(rows.flatMap(row=>row.flatMap(column=>column.ids)),order);
    }
  }
});

test('A quick action can identify an active website without keeping sensitive address data', () => {
  const tab = {active:true,id:42,windowId:5,url:'https://user:password@www.Example.test/a?q=secret#token',title:'Private'};
  assert.deepEqual(websiteTarget(tab),{tabId:42,windowId:5,domain:'example.test'});
  for (const patch of [{active:false},{incognito:true},{discarded:true},{pendingUrl:'https://other.test'},
    {url:'file:///secret/file.pdf'},{url:'edge://settings'},{url:'chrome://history'},{url:'about:blank'},
    {url:'chrome-extension://fixture/src/blocked/blocked.html#token'},{url:null},{id:-1},{windowId:null}]) {
    assert.equal(websiteTarget({...tab,...patch}),null);
  }
});

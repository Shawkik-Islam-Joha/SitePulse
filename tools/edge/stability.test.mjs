// Exercise the real worker queue with disposable storage and a deterministic clock.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { HEARTBEAT_ALARM_NAME, SCHEMA_VERSION } from '../../src/shared/constants.js';
import { FOCUS_ALARM } from '../../src/shared/focus.js';
import { SCHEDULE_ALARM } from '../../src/shared/blocking.js';
import { PAUSE_ALARM } from '../../src/shared/schedule.js';
import { createDefaultState, createEmptyDay, dayKey, exportAllData, getState, historyKey,
  importAllData, upsertLimit, upsertCategory, deleteCategory, deleteLimit, toggleLimit } from '../../src/shared/storage.js';
import { addDays, getDayKey } from '../../src/shared/utils.js';
import { readBackup } from '../../src/shared/validation.js';

const noon = +new Date(2026, 11, 27, 12);
const today = getDayKey(noon);
const yesterday = addDays(today, -1);
const host = 'sample.test';
const limit = { id: 'limit_a', type: 'site', target: host, limitMs: 60000,
  enabled: true, strict: false, daysOfWeek: [], warnPercent: 80 };
const category = { id: 'notes', name: 'Notes', icon: 'work', color: '#112233', builtin: false };
function day(ms = 5000) {
  const d = createEmptyDay();
  d.totalMs = d.hours[12] = d.categories.uncategorized = ms;
  d.totalSessions = 1;
  d.sites[host] = { ms, sessions: 1, longestMs: ms, hours: {12:ms}, sessionHours: {12:1} };
  return d;
}

let instance = 0;
async function profile(t, initial = createDefaultState()) {
  const local = structuredClone(initial);
  const session = {};
  const notices = [];
  const tab = {id:1, windowId:1, active:true, url:'https://'+host+'/'};
  const block = (type='GET_BLOCK', token=tab.url.split('#')[1]) =>
    new Promise(resolve => chrome.runtime.onMessage.fire({type, token},
      {id:'fixture',url:tab.url,tab:structuredClone(tab)},resolve));
  const alarms = new Map();
  const reads = [], writes = [];
  let now = noon;
  t.mock.method(Date, 'now', () => now);
  const area = data => ({
    async get(keys) {
      if (data === local) reads.push(keys);
      return structuredClone(keys == null ? data :
        Object.fromEntries([].concat(keys).filter(k => Object.hasOwn(data, k)).map(k => [k, data[k]])));
    },
    async set(patch) {
      if (data === local) writes.push(Object.keys(patch));
      Object.assign(data, structuredClone(patch));
    },
    async remove(keys) { for (const k of [].concat(keys)) delete data[k]; }
  });
  const event = () => ({ addListener(fn) { this.fire = fn; } });
  const noop = async () => {};
  const send = message => new Promise(resolve => chrome.runtime.onMessage.fire(structuredClone(message),
    {id:'fixture', url:chrome.runtime.getURL('src/dashboard/dashboard.html')}, resolve));
  async function wake() {
    globalThis.chrome = {
      runtime: { id:'fixture', getURL:p=>'chrome-extension://fixture/'+p, sendMessage:send,
        onMessage:event(), onInstalled:event(), onStartup:event() },
      storage: {local:area(local), session:area(session)},
      action: {setBadgeText:noop, setBadgeBackgroundColor:noop},
      notifications: {getPermissionLevel:async()=>'granted', create:async (id,record)=>notices.push({id,...record})},
      windows: {get:async()=>({id:1,focused:true}), onFocusChanged:event(), getLastFocused:async()=>({id:1, focused:true})},
      tabs: {onUpdated:event(), onActivated:event(), onRemoved:event(), onReplaced:event(),
        query:async()=>[structuredClone(tab)], get:async()=>structuredClone(tab),
        update:async(id, patch)=>{ assert.equal(id,tab.id); Object.assign(tab,patch); }},
      idle: {onStateChanged:event(), setDetectionInterval:noop, queryState:async()=>'active'},
      alarms: {onAlarm:event(), get:async k=>alarms.get(k), clear:async k=>alarms.delete(k),
        create:async (k,v)=>alarms.set(k,{...v, scheduledTime:v.when ?? now+v.periodInMinutes*60000})}
    };
    await import('../../src/background/service-worker.js?test=' + ++instance);
  }
  t.after(() => { delete globalThis.chrome; });
  await wake();
  return { tab, block, notices, local, session, alarms, reads, writes, wake, send, advance(ms) { now += ms; },
    flush: () => send({type:'FLUSH_NOW'}) };
}

test('The v1.4 permission set and backup schema stay unchanged', () => {
  const manifest = JSON.parse(readFileSync(new URL('../../manifest.json', import.meta.url)));
  assert.deepEqual(manifest.permissions.slice().sort(), ['alarms','favicon','idle','notifications','storage','tabs']);
  for (const field of ['host_permissions','optional_host_permissions','optional_permissions','content_scripts']) {
    assert.equal(manifest[field]?.length ?? 0, 0);
  }
  assert.equal(manifest.incognito, 'not_allowed');
  assert.match(manifest.content_security_policy.extension_pages, /connect-src 'none'/);
  assert.equal(SCHEMA_VERSION, 3);
});

test('Updating an existing v1.4 profile preserves paused tracking, history, limits and local choices', async t => {
  const data = createDefaultState();
  data[dayKey(yesterday)] = day();
  data.settings.trackLocalFiles = true;
  data.settings.excludedFileTypes = ['local:pdf'];
  data.settings.excludedDomains = ['private.test'];
  data.limits = [limit];
  data.paused = {startedAt:noon-1000, until:noon+299000};
  data.retention = {days:90, checkedOn:today};
  data.backupReminder.nextOn = addDays(today, 15);
  const p = await profile(t, data);
  await chrome.runtime.onInstalled.fire({reason:'update', previousVersion:'1.4.0'});
  for (const k of [dayKey(yesterday),'settings','limits','paused','retention','backupReminder']) {
    assert.deepEqual(p.local[k], data[k], k);
  }
  assert.equal(p.alarms.get(PAUSE_ALARM).scheduledTime, data.paused.until);
  assert.equal(p.local.activeSession, null);
  const backup = await exportAllData();
  assert.equal(Object.hasOwn(backup.settings,'trackLocalFiles'), false);
  assert.deepEqual(readBackup(backup).days[yesterday].sites, day().sites);
});

for (const [name, data] of Object.entries({
  'unexpected schema': {schemaVersion:'3', days:{[today]:day()}},
  'future schema': {schemaVersion:4},
  'mixed schema 2 layout': {schemaVersion:2, days:{[today]:day()}},
  'malformed schema 2 settings': {schemaVersion:2, settings:{trackingEnabled:'true'}},
  'malformed legacy archive': {schemaVersion:1, days:[]},
  'clashing legacy and daily records': {schemaVersion:1, days:{[today]:day()}, [dayKey(today)]:day(6000)},
  'unreadable legacy exclusions': {schemaVersion:1, settings:{trackingEnabled:true, excludedDomains:['bad host']}}
})) {
  test('Upgrade stops without writes on ' + name, async t => {
    const p = await profile(t, data);
    assert.equal((await p.flush()).ok, false);
    assert.deepEqual(p.writes, []);
    assert.deepEqual(p.local, data);
    assert.ok(p.session.fault);
  });
}

test('An invalid checkpoint cannot corrupt the next visit or inject extra fields', async t => {
  const p = await profile(t);
  p.local.settings.trackingEnabled = true;
  await p.flush();
  p.advance(5000);
  await p.flush();
  delete p.local.activeSession.sessionAccumMs;
  p.local.activeSession.title = 'unexpected';
  p.advance(1000);
  assert.equal((await p.flush()).credited, 0);
  p.advance(2000);
  await p.flush();
  assert.equal(p.local[dayKey(today)].totalMs, 7000);
  assert.equal(p.local[dayKey(today)].totalSessions, 2);
  assert.ok(!JSON.stringify(p.local).includes('unexpected'));
  readBackup(await exportAllData());
});

test('The next flush recovers missing clocks even if the worker is still running', async t => {
  const p = await profile(t);
  p.local.settings.trackingEnabled = true;
  await p.flush();
  await p.send({type:'PAUSE_TRACKING', option:'5'});
  p.alarms.clear();
  await p.flush();
  assert.equal(p.alarms.get(HEARTBEAT_ALARM_NAME)?.periodInMinutes, 0.5);
  assert.equal(p.alarms.get(PAUSE_ALARM)?.scheduledTime, noon + 300000);
  p.advance(301000);
  await p.wake();
  await p.flush();
  assert.equal(p.local.settings.trackingEnabled, true);
  assert.equal(p.local[dayKey(today)], undefined);
  assert.equal(p.alarms.has(PAUSE_ALARM), false);
});

test('A failed quota write preserves data and a restarted worker never charges the gap', async t => {
  const p = await profile(t);
  p.local.settings.trackingEnabled = true;
  await p.flush();
  p.advance(6000);
  await p.flush();
  const before = structuredClone(p.local);
  chrome.storage.local.set = async () => { throw Error('QUOTA_BYTES exceeded'); };
  p.advance(10000);
  assert.match((await p.send({type:'CLEAR_HISTORY'})).error, /storage is full/i);
  assert.deepEqual(p.local, before);
  await p.wake();
  p.advance(10000);
  assert.equal((await p.flush()).credited, 0);
  assert.equal(p.session.fault, undefined);
  p.advance(2000);
  await p.flush();
  assert.equal(p.local[dayKey(today)].totalMs, 8000);
});

test('Concurrent limit edits reject stale saves and deletes but preserve a separate toggle', async t => {
  const p = await profile(t);
  await upsertLimit(limit);
  const first = {...limit, limitMs:120000};
  const second = {...limit, strict:true};
  const results = await Promise.allSettled([upsertLimit(first,true,limit), upsertLimit(second,true,limit)]);
  assert.equal(results[0].status, 'fulfilled');
  assert.match(results[1].reason?.message ?? '', /changed/i);
  await assert.rejects(deleteLimit(limit.id, limit), /changed/i);
  await assert.rejects(toggleLimit(limit.id, false, limit), /changed/i);
  await toggleLimit(first.id, false, first);
  await upsertLimit({...first, strict:true}, true, first);
  assert.deepEqual(p.local.limits, [{...first, enabled:false, strict:true}]);
});

test('A stale category editor cannot overwrite or delete another tab’s change', async t => {
  const p = await profile(t);
  await upsertCategory(category, false);
  const next = {...category, name:'Updated'};
  await upsertCategory(next, true, category);
  await assert.rejects(upsertCategory({...category, name:'Other'}, true, category), /changed/i);
  await assert.rejects(deleteCategory(category.id, category), /changed/i);
  assert.deepEqual(p.local.categories.at(-1), next);
});

test('Backup conflicts are rejected before any write in both restore modes', async t => {
  const p = await profile(t);
  p.local[dayKey(yesterday)] = day();
  const backup = await exportAllData();
  backup.limits = [{...limit, daysOfWeek:[1]}, {...limit, id:'second', daysOfWeek:[2]}];
  assert.equal(readBackup(backup).limits.length, 2);
  for (const daysOfWeek of [[1,3], []]) {
    backup.limits[1].daysOfWeek = daysOfWeek;
    for (const mode of ['replace','merge']) {
      await assert.rejects(importAllData(backup,mode), /overlap/i);
    }
  }
  assert.deepEqual(p.writes, []);
  assert.deepEqual(p.local[dayKey(yesterday)], day());
});

test('Impossible recent-session durations are rejected before replace', async t => {
  const p = await profile(t);
  p.local.settings.trackingEnabled = true;
  await p.flush();
  p.advance(4000);
  await p.flush();
  const backup = await exportAllData();
  const before = structuredClone(p.local);
  backup.recentSessions[0].durationMs++;
  await assert.rejects(importAllData(backup,'replace'), /duration/i);
  assert.deepEqual(p.local, before);
});

test('Routine tracking and a single assignment avoid rewriting unrelated dates', async t => {
  const p = await profile(t);
  p.local.settings.trackingEnabled = true;
  for (let i = 1; i <= 1000; i++) {
    const date = addDays(today, -i);
    p.local[dayKey(date)] = day();
    p.local[historyKey(date)] = [{time:'12:00:00',tracking:true,rules:[]}];
  }
  await p.flush();
  p.advance(1500);
  await p.flush();
  assert.ok(p.reads.every(keys => keys !== null));
  const old = dayKey(yesterday);
  assert.deepEqual(p.local[old], day());
  await p.send({type:'ASSIGN',domain:'another.test',categoryId:'work'});
  assert.ok(!p.writes.at(-1).includes(old));
  assert.ok(!p.writes.at(-1).includes(historyKey(yesterday)));
  await p.send({type:'ASSIGN',domain:host,categoryId:'work'});
  assert.equal(p.local[old].categories.work, 5000);
  assert.ok(!p.writes.at(-1).includes(historyKey(yesterday)));
});

const start = (minutes=25, block=true) => ({type:'START_FOCUS',minutes,block});
const rule = {id:'rule', enabled:true, strict:false, mode:'always', domains:[host]};
const policy = (rules, revision='', allow=[]) => ({type:'SET_BLOCKING',revision,blocking:{rules,allow}});
const interstitial = /\/src\/blocked\/blocked\.html#[a-f0-9-]+$/;

test('Concurrent sessions, stale stops and service worker restarts do not change the deadline', async t => {
  const p = await profile(t);
  const replies = await Promise.all([p.send(start()), p.send(start(10))]);
  assert.deepEqual(replies.map(r=>r.ok), [true,false]);
  const session = structuredClone(p.local.focus.active);
  assert.equal(session.until,noon+25*60000);
  assert.equal(p.alarms.get(FOCUS_ALARM).scheduledTime,session.until);
  p.advance(10*60000);
  p.alarms.clear();
  await p.wake();
  await chrome.runtime.onStartup.fire();
  assert.deepEqual(p.local.focus.active,session);
  assert.equal(p.alarms.get(FOCUS_ALARM).scheduledTime,session.until);
  assert.equal((await p.send({type:'STOP_FOCUS',id:'stale'})).ok,false);
  p.advance(15*60000);
  await Promise.all([chrome.alarms.onAlarm.fire({name:FOCUS_ALARM}), p.flush()]);
  assert.deepEqual(p.local.focus,{active:null,today:{date:today,count:1,minutes:25}});
  assert.equal(p.alarms.has(FOCUS_ALARM),false);
  assert.equal(p.notices.length,1);
  assert.match(p.notices[0].id,/^sitepulse-focus-/);
  assert.equal(p.local.activeSession,null);
  assert.equal(p.local[dayKey(today)],undefined);
});

test('Cancelled, delayed and notification-denied sessions never replay an alert', async t => {
  const p = await profile(t);
  await p.send(start(1));
  const {id} = p.local.focus.active;
  assert.ok((await p.send({type:'STOP_FOCUS',id})).ok);
  assert.equal(p.alarms.has(FOCUS_ALARM),false);
  assert.equal(p.local.focus.today,null);
  await p.send(start(1));
  assert.equal((await p.send({type:'STOP_FOCUS',id})).ok,false);
  p.advance(7*60000);
  await p.flush();
  await p.send(start(2));
  chrome.notifications.getPermissionLevel = async ()=>'denied';
  p.advance(120000);
  await p.flush();
  assert.equal(p.local.focus.today.minutes,3);
  assert.equal(p.local.focus.today.count,2);
  assert.deepEqual(p.notices,[]);
  await p.send(start(2));
  p.advance(-1000);
  await p.flush();
  assert.equal(p.local.focus.active,null);
  assert.equal(p.local.focus.today.count,2);
});

test('Focus blocks respect opt-out, tracking pause, strict mode and early termination', async t => {
  const p = await profile(t);
  const url = 'https://user:password@sample.test/private/path?search=secret#token';
  p.tab.url = url;
  assert.ok((await p.send(policy([{...rule,mode:'focus',strict:true}]))).ok);
  await p.send(start(15,false));
  assert.equal(p.tab.url,url);
  await p.send({type:'STOP_FOCUS',id:p.local.focus.active.id});
  await p.send(start());
  assert.match(p.tab.url,interstitial);
  const info = await p.block();
  assert.equal(info.mode,'focus');
  assert.equal(info.strict,true);
  assert.equal(info.until,noon+25*60000);
  assert.equal((await p.block('GET_BLOCK','wrong')).ok,false);
  assert.equal((await p.block('SNOOZE_LIMIT')).ok,false);
  assert.equal((await p.block('RETURN_TO_SITE')).ok,false);
  assert.doesNotMatch(JSON.stringify([p.session,p.local,info]),/private\/path|password|search=secret/);
  assert.equal(p.local.activeSession,null);
  await p.send({type:'STOP_FOCUS',id:p.local.focus.active.id});
  assert.ok((await p.block()).expired);
  assert.deepEqual(await p.block('RETURN_TO_SITE'),{ok:true,target:'https://sample.test/'});
  assert.equal((await p.block()).ok,false);
});

test('Snooze applies for five minutes to the same domain and rule set only', async t => {
  const p = await profile(t);
  await p.send(policy([rule]));
  const url = (await p.block('SNOOZE_LIMIT')).target;
  assert.equal(url,'https://sample.test/');
  p.tab.url = url;
  await p.send(start(15)); // An unrelated timer does not cancel the exception.
  p.advance(299999);
  await p.flush();
  assert.equal(p.tab.url,url);
  p.advance(1);
  await p.flush();
  assert.match(p.tab.url,interstitial);
  p.tab.url = (await p.block('SNOOZE_LIMIT')).target;
  await p.send(policy([{...rule,strict:true}],p.local.blockRevision));
  assert.match(p.tab.url,interstitial);
  assert.equal((await p.block()).strict,true);
});

test('Overlapping daily limit and website rule cannot grant each other a snooze', async t => {
  const data = createDefaultState();
  data.settings.trackingEnabled = true;
  data[dayKey(today)] = day(70000);
  data.limits = [limit];
  const p = await profile(t,data);
  await p.send(policy([rule]));
  assert.equal((await p.block()).concurrent,true);
  assert.equal((await p.block('SNOOZE_LIMIT')).ok,false);
  await p.send(policy([],p.local.blockRevision));
  const info = await p.block();
  assert.equal(info.reason,'site');
  assert.equal(info.changed,true);
  assert.equal((await p.block('SNOOZE_LIMIT')).ok,false);
  assert.deepEqual(p.local.snoozes,{});
});

test('A scheduled block wakes on both boundaries and works on a tracking exclusion', async t => {
  const data = createDefaultState();
  data.settings.trackingEnabled = true;
  data.settings.excludedDomains = [host];
  const p = await profile(t,data);
  await p.send(policy([{...rule,mode:'schedule',start:'12:01',end:'12:03',days:[new Date(noon).getDay()]}]));
  assert.equal(p.local.activeSession,null);
  assert.equal(p.alarms.get(SCHEDULE_ALARM).scheduledTime,noon+60000);
  p.advance(60000);
  await chrome.alarms.onAlarm.fire({name:SCHEDULE_ALARM});
  assert.match(p.tab.url,interstitial);
  assert.equal((await p.block()).until,noon+180000);
  assert.equal(p.alarms.get(SCHEDULE_ALARM).scheduledTime,noon+180000);
  p.advance(120000);
  await chrome.alarms.onAlarm.fire({name:SCHEDULE_ALARM});
  assert.ok((await p.block()).expired);
  assert.equal(p.local[dayKey(today)],undefined);
});

test('Private, pending, file, unrelated and background tabs are never redirected', async t => {
  const p = await profile(t);
  const normal = structuredClone(p.tab);
  p.tab.incognito = true;
  await p.send(policy([rule]));
  assert.equal(p.tab.url,normal.url);
  for (const patch of [{url:'file:///private/sample.test'}, {active:false}, {discarded:true},
    {url:'https://unrelatedsample.test/'}, {pendingUrl:'https://other.test/'}]) {
    Object.assign(p.tab,normal,{incognito:false,pendingUrl:undefined,discarded:false},patch);
    const url = p.tab.url;
    await p.flush();
    assert.equal(p.tab.url,url);
  }
  assert.doesNotMatch(JSON.stringify([p.session,p.local]),/file:|private\//);
  assert.equal(p.session['block:1'],undefined);
});

test('Rule revisions reject concurrent writes and a failed save never redirects the tab', async t => {
  const p = await profile(t);
  const replies = await Promise.all([p.send(policy([rule],'',[host])),p.send(policy([]))]);
  assert.deepEqual(replies.map(r=>r.ok),[true,false]);
  const before = structuredClone(p.local.blocking);
  const revision = p.local.blockRevision;
  await p.flush();
  await p.flush();
  assert.equal(p.reads.filter(k=>k==='blocking').length,1);
  assert.equal(p.writes.filter(keys=>keys.includes('blocking')).length,1);
  chrome.storage.local.set = async()=>{throw Error('QUOTA_BYTES exceeded');};
  assert.equal((await p.send(policy([rule],revision))).ok,false);
  assert.deepEqual(p.local.blocking,before);
  await p.wake();
  await p.flush();
  assert.equal(p.tab.url,'https://sample.test/');
  assert.deepEqual(p.local.blocking,before);
});

test('Backup modes, clearing history and reset preserve only intended blocking and focus state', async t => {
  const p = await profile(t);
  await p.send(policy([rule],'',[host]));
  const copy = await exportAllData();
  assert.deepEqual(copy.blocking,p.local.blocking);
  assert.ok(!Object.hasOwn(copy,'focus'));
  await p.send(policy([],p.local.blockRevision));
  await p.send(start());
  await importAllData(copy,'merge');
  assert.equal(p.local.blocking.rules.length,0);
  assert.ok(p.local.focus.active);
  await importAllData(copy,'replace');
  assert.deepEqual(p.local.blocking,copy.blocking);
  assert.equal(p.local.focus.active,null);
  await p.send(start());
  await p.send({type:'CLEAR_HISTORY'});
  assert.deepEqual(p.local.blocking,copy.blocking);
  assert.deepEqual(p.local.focus,{active:null,today:null});
  const broken = {...copy,blocking:{rules:[{...rule,domains:['site.test/path']}],allow:[]}};
  await assert.rejects(importAllData(broken,'replace'),/invalid domain/i);
  assert.deepEqual(p.local.blocking,copy.blocking);
  await p.send({type:'RESET_ALL'});
  assert.deepEqual(p.local.blocking,{rules:[],allow:[]});
  assert.equal(p.alarms.has(FOCUS_ALARM),false);
});

test('Category blocking follows assignment changes and cleans up on category deletion', async t => {
  const p = await profile(t);
  await upsertCategory(category);
  const cat = {...rule,category:category.id};
  delete cat.domains;
  assert.ok((await p.send(policy([cat]))).ok);
  await p.send({type:'ASSIGN',domain:host,categoryId:category.id});
  assert.match(p.tab.url,interstitial);
  assert.equal((await p.block()).categoryName,category.name);
  await deleteCategory(category.id,category);
  assert.ok((await p.block()).expired);
  assert.equal(p.local.blocking.rules.length,0);
});

test('Queued URL updates cannot erase a newer block page in the same tab', async t => {
  const p = await profile(t);
  p.tab.url = 'https://allowed.test/';
  await p.send(policy([rule]));
  p.tab.url = 'https://sample.test/landing';
  const active = structuredClone(p.tab);
  // Two committed URLs from a redirect chain may arrive before the worker
  // finishes its first storage write. The latest page owns the receipt.
  await Promise.all(['https://sample.test/first',active.url].map(url=>
    chrome.tabs.onUpdated.fire(p.tab.id,{url},active)));
  assert.match(p.tab.url,interstitial);
  assert.equal((await p.block()).ok,true);
  p.tab.url = 'https://allowed.test/';
  await chrome.tabs.onUpdated.fire(p.tab.id,{url:p.tab.url},p.tab);
  assert.equal(p.session['block:1'],undefined);
});

test('The dashboard reuses a large list only until its revision changes', async t => {
  const p = await profile(t);
  await p.send(policy([rule],'',[host]));
  const first = await getState();
  await p.send(start());
  const second = await getState(first);
  assert.equal(second.blocking,first.blocking);
  assert.ok(second.focus.active);
  await p.send(policy([],p.local.blockRevision));
  const latest = await getState(second);
  assert.notEqual(latest.blocking,second.blocking);
  assert.deepEqual(latest.blocking,{rules:[],allow:[]});
});

test('One alarm ends website breaks in order even when the active tab never changes', async t => {
  const p = await profile(t);
  const alarm = 'sitepulse-website-break';
  await p.send(policy([{...rule,domains:[host,'second.test']}]));
  const first = await p.block('SNOOZE_LIMIT');
  assert.equal(p.alarms.get(alarm).scheduledTime,noon+300000);
  p.advance(60000);
  p.tab.url = 'https://second.test/';
  await p.flush();
  const second = await p.block('SNOOZE_LIMIT');
  assert.equal(p.alarms.get(alarm).scheduledTime,noon+300000);
  p.tab.url = first.target;
  p.advance(240000);
  await chrome.alarms.onAlarm.fire({name:alarm});
  assert.match(p.tab.url,interstitial);
  assert.equal(p.alarms.get(alarm).scheduledTime,noon+360000);
  p.tab.url = second.target;
  p.advance(60000);
  await chrome.alarms.onAlarm.fire({name:alarm});
  assert.match(p.tab.url,interstitial);
  assert.equal(p.alarms.has(alarm),false);
  assert.equal(Object.keys(p.session).filter(k=>k.startsWith('web-break:')).length,0);
});

const draft = () => ({...createDefaultState().dashboard,range:'7d',density:'compact',hidden:['files'],
  order:createDefaultState().dashboard.order.reverse()});
const saveLayout = (dashboard,chart,original=createDefaultState()) => ({
  type:'SET_DASHBOARD',dashboard,chart,
  expected:{dashboard:original.dashboard,chart:original.settings.defaultChartType}
});
const here = {domain:host,tabId:1,windowId:1};
const shortcut = (action,fields={}) => ({type:'QUICK_SITE',site:here,action,...fields});

test('Concurrent layout edits preserve the winning order, chart and unrelated settings', async t => {
  const p = await profile(t);
  await p.send({type:'SETTINGS',patch:{themeMode:'light'}});
  const [first,other] = await Promise.all([
    p.send(saveLayout(draft(),'bar')),p.send(saveLayout({...draft(),range:'year'},'line'))
  ]);
  assert.ok(first.ok);
  assert.match(other.error,/changed/);
  assert.deepEqual(p.local.dashboard,draft());
  assert.equal(p.local.settings.defaultChartType,'bar');
  assert.equal(p.local.settings.themeMode,'light');
  const old = await getState();
  await p.send({type:'SETTINGS',patch:{defaultChartType:'line'}});
  assert.equal((await p.send(saveLayout(createDefaultState().dashboard,'bar',old))).ok,false);
  await p.wake();
  await p.flush();
  assert.deepEqual(p.local.dashboard,draft());
  assert.equal(p.local.settings.defaultChartType,'line');
});

test('Custom layouts round-trip with backups and merge, clear and reset follow existing preferences', async t => {
  const p = await profile(t);
  const original = await exportAllData();
  assert.ok(!Object.hasOwn(original,'dashboard'));
  assert.ok((await p.send(saveLayout(draft(),'bar'))).ok);
  const backup = await exportAllData();
  assert.deepEqual(readBackup(backup).dashboard,draft());
  await p.send({type:'CLEAR_HISTORY'});
  assert.deepEqual(p.local.dashboard,draft());
  await p.send({type:'RESET_ALL'});
  assert.deepEqual(p.local.dashboard,createDefaultState().dashboard);
  await importAllData(backup,'merge');
  assert.deepEqual(p.local.dashboard,createDefaultState().dashboard);
  assert.equal(p.local.settings.defaultChartType,'line');
  await importAllData(backup,'replace');
  assert.deepEqual(p.local.dashboard,draft());
  assert.equal(p.local.settings.defaultChartType,'bar');
  await assert.rejects(importAllData({...backup,dashboard:{...draft(),order:[]}},'replace'),/layout/i);
  assert.deepEqual(p.local.dashboard,draft());
  await importAllData(original,'replace');
  assert.deepEqual(p.local.dashboard,createDefaultState().dashboard);
});

test('Invalid layouts or storage pressure cannot partially save display preferences', async t => {
  const p = await profile(t);
  const before = structuredClone(p.local);
  assert.equal((await p.send(saveLayout({...draft(),range:'yesterday'},'bar'))).ok,false);
  assert.equal((await p.send(saveLayout(draft(),'other'))).ok,false);
  chrome.storage.local.set = async()=>{throw Error('QUOTA_BYTES exceeded');};
  assert.equal((await p.send(saveLayout(draft(),'bar'))).ok,false);
  assert.deepEqual(p.local,before);
});

test('Quick actions reject a changed host, tab, private page, pending load or unfocused window', async t => {
  const p = await profile(t);
  const before = structuredClone(p.local);
  const good = structuredClone(p.tab);
  for (const patch of [{id:4},{windowId:2},{url:'https://elsewhere.test/'},{incognito:true},
    {url:'file:///example/f.pdf'},{pendingUrl:'https://new.test/'},{discarded:true}]) {
    Object.assign(p.tab,good,{pendingUrl:'',incognito:false,discarded:false},patch);
    for (const action of ['limit','block','exclude']) {
      assert.match((await p.send(shortcut(action,{mode:'always',strict:false,minutes:5}))).error,/changed/);
    }
  }
  Object.assign(p.tab,good,{discarded:false});
  chrome.windows.getLastFocused = async()=>({id:1,focused:false});
  assert.equal((await p.send(shortcut('exclude'))).ok,false);
  assert.deepEqual(p.local,before);
});

test('Quick limits validate whole minutes, reject duplicates and never resume tracking', async t => {
  const p = await profile(t);
  p.tab.url='https://user:pass@sample.test/a/path?q=secret';
  for (const minutes of [null,0,1.25,1440,'30']) {
    assert.equal((await p.send(shortcut('limit',{minutes}))).ok,false);
  }
  const result = await Promise.all([p.send(shortcut('limit',{minutes:21})),p.send(shortcut('limit',{minutes:90}))]);
  assert.deepEqual(result.map(r=>r.ok),[true,false]);
  assert.equal(p.local.limits.length,1);
  assert.equal(p.local.limits[0].limitMs,21*60000);
  assert.equal(p.local.limits[0].target,host);
  assert.equal(p.local.settings.trackingEnabled,false);
  assert.equal(p.local.activeSession,null);
  assert.doesNotMatch(JSON.stringify([p.local,p.session]),/secret|user:pass|\/a\/path/);
});

test('Quick exclusions respect parent rules, preserve old history and keep blocking independent', async t => {
  const data = createDefaultState();
  data[dayKey(yesterday)] = day();
  const p = await profile(t,data);
  assert.ok((await p.send(shortcut('exclude'))).ok);
  assert.equal((await p.send(shortcut('limit',{minutes:10}))).ok,false);
  assert.ok((await p.send(shortcut('include'))).ok);
  await p.send({type:'EXCLUSION',domain:host,enabled:true});
  p.tab.url='https://child.sample.test/';
  assert.equal((await p.send(shortcut('include',{site:{...here,domain:'child.sample.test'}}))).ok,false);
  assert.deepEqual(p.local.settings.excludedDomains,[host]);
  p.tab.url='https://sample.test/';
  assert.ok((await p.send(shortcut('block',{mode:'always',strict:false}))).ok);
  assert.match(p.tab.url,interstitial);
  assert.deepEqual(p.local[dayKey(yesterday)],data[dayKey(yesterday)]);
});

test('Quick blocks append to the latest list, honor exceptions and apply strict focus rules only while focusing', async t => {
  const p = await profile(t);
  const other = {...rule,domains:['other.test']};
  await p.send(policy([other],'',[host]));
  const block = shortcut('block',{mode:'focus',strict:true});
  assert.match((await p.send(block)).error,/allowlist/);
  await p.send(policy([other],p.local.blockRevision));
  assert.equal((await p.send(shortcut('block',{mode:'schedule',strict:false}))).ok,false);
  assert.ok((await p.send(block)).ok);
  assert.equal((await p.send(block)).ok,false);
  assert.deepEqual(p.local.blocking.rules[0],other);
  assert.equal(p.local.blocking.rules.length,2);
  assert.equal(p.tab.url,'https://sample.test/');
  await p.send(start());
  assert.match(p.tab.url,interstitial);
  assert.ok((await p.block()).strict);
});

test('Quick resume cannot override a newer timed pause', async t => {
  const p = await profile(t);
  assert.ok((await p.send({type:'QUICK_RESUME'})).ok);
  await p.send({type:'PAUSE_TRACKING',option:'5'});
  assert.equal((await p.send({type:'QUICK_RESUME'})).ok,false);
  assert.equal(p.local.settings.trackingEnabled,false);
  assert.equal(p.local.paused.until,noon+300000);
});

test('A lost focus alarm is repaired and a delayed wake never double-counts a completed session', async t => {
  const p = await profile(t);
  const create = chrome.alarms.create;
  chrome.alarms.create = async (name,opts) => {
    if (name === FOCUS_ALARM) throw Error('Alarm creation failed');
    return create(name,opts);
  };
  assert.ok((await p.send(start(1))).ok);
  assert.equal(p.alarms.has(FOCUS_ALARM),false);
  assert.ok(p.local.diagnostics.errors.some(e=>e.scope === 'alarms'));
  chrome.alarms.create = create;
  p.advance(30000);
  await chrome.alarms.onAlarm.fire({name:HEARTBEAT_ALARM_NAME});
  assert.equal(p.alarms.get(FOCUS_ALARM).scheduledTime,noon+60000);
  p.advance(31000);
  assert.ok((await p.send(start(15))).ok);
  const next = p.local.focus.active;
  await chrome.alarms.onAlarm.fire({name:FOCUS_ALARM});
  assert.deepEqual(p.local.focus.active,next);
  assert.equal(p.alarms.get(FOCUS_ALARM).scheduledTime,next.until);
  assert.deepEqual(p.local.focus.today,{date:today,count:1,minutes:1});
  assert.equal(p.notices.length,1);
});

test('A five-minute exception ends with its focus session and cannot carry into a new timer', async t => {
  const p = await profile(t);
  await p.send(policy([{...rule,mode:'focus'}]));
  await p.send(start(2));
  assert.match(p.tab.url,interstitial);
  const snooze = await p.block('SNOOZE_LIMIT');
  assert.ok(snooze.ok);
  assert.equal(p.session['web-break:'+host].until,noon+120000);
  p.tab.url = snooze.target;
  await p.flush();
  assert.equal(p.tab.url,snooze.target);
  await p.send({type:'STOP_FOCUS',id:p.local.focus.active.id});
  await p.send(start(1));
  assert.match(p.tab.url,interstitial);
  p.advance(60000);
  await chrome.alarms.onAlarm.fire({name:FOCUS_ALARM});
  assert.equal((await p.block()).expired,true);
  assert.equal((await p.block('RETURN_TO_SITE')).target,snooze.target);
  assert.deepEqual(p.local.focus.today,{date:today,count:1,minutes:1});
});

// Exercise the real worker queue with disposable storage and a deterministic clock.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { HEARTBEAT_ALARM_NAME, SCHEMA_VERSION } from '../../src/shared/constants.js';
import { PAUSE_ALARM } from '../../src/shared/schedule.js';
import { createDefaultState, createEmptyDay, dayKey, exportAllData, historyKey,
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
      windows: {onFocusChanged:event(), getLastFocused:async()=>({id:1, focused:true})},
      tabs: {onUpdated:event(), onActivated:event(), onRemoved:event(), onReplaced:event(),
        query:async()=>[{id:1, windowId:1, active:true, url:'https://'+host+'/'}]},
      idle: {onStateChanged:event(), setDetectionInterval:noop, queryState:async()=>'active'},
      alarms: {onAlarm:event(), get:async k=>alarms.get(k), clear:async k=>alarms.delete(k),
        create:async (k,v)=>alarms.set(k,{...v, scheduledTime:v.when ?? now+v.periodInMinutes*60000})}
    };
    await import('../../src/background/service-worker.js?test=' + ++instance);
  }
  t.after(() => { delete globalThis.chrome; });
  await wake();
  return { local, session, alarms, reads, writes, wake, send, advance(ms) { now += ms; },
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

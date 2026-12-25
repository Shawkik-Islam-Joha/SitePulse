// Run with Node 22+ using node --test tools/edge/local-files.test.mjs.
import assert from 'node:assert/strict';
import test from 'node:test';
import { localFileKey, LOCAL_FILES } from '../../src/shared/local-files.js';
import { aggregateRange, buildCsvFromRange, getDayKey, normalizeUrl } from '../../src/shared/utils.js';
import { checkSettings, readBackup, validHost } from '../../src/shared/validation.js';
import { createDefaultState, exportAllData, getState } from '../../src/shared/storage.js';
import { anomalies } from '../../src/background/records.js';

const privateData = /file:|privateFolder|privateName|privateTitle|privateQuery|privateHash|privateSuffix/i;
const file = 'file:///C:/privateFolder/privateName%20One.PDF?privateQuery#privateHash';
const clean = data => assert.doesNotMatch(JSON.stringify(data), privateData);

test('File types are a closed set and never valid web domains', () => {
  for (const [leaf, type] of [
    ['one.PdF#p=2', 'pdf'], ['a%2Ehtm?f=.jpg', 'html'], ['%E2%9C%93.jpeg', 'image'],
    ['movie.webm', 'video'], ['a.mp3', 'audio'], ['notes.TXT', 'text'],
    ['noSuffix', 'other'], ['a.privateSuffix', 'other'], ['one.pdf.backup', 'other']
  ]) {
    const key = localFileKey('file:///home/privateFolder/' + leaf);
    assert.equal(key, 'local:' + type);
    assert.equal(validHost(key), false);
  }
  for (const url of [null, '', 'file://server/share/a.pdf', 'file:////server/share/a.pdf',
    'file:///home/folder.pdf/', 'file:///a%2Fb', 'file:///a%FF', 'file:///', 'data:text/plain,a',
    'edge://settings', 'blob:file:///a.pdf', 'https://example.test/a.pdf']) {
    assert.equal(localFileKey(url), '');
  }
  assert.equal(normalizeUrl(file).isTrackable, false);
  assert.equal(normalizeUrl('https://example.test/one.pdf').domain, 'example.test');
  assert.equal(checkSettings({trackingEnabled:true}).trackLocalFiles, false);
  assert.throws(() => checkSettings({trackLocalFiles:'true'}));
});

test('Worker never writes local identifiers, even temporarily, and keeps consent local', async t => {
  let now = +new Date(2026, 11, 26, 23, 59, 50);
  t.mock.method(Date, 'now', () => now);
  const local = createDefaultState();
  local.settings.trackingEnabled = true;
  delete local.settings.trackLocalFiles; // Upgrading a v1.2.2 profile.
  const session = {};
  const tab = {active:true, id:6, windowId:1, url:file, title:'privateTitle', favIconUrl:file};
  const writes = [];
  const area = data => ({
    async get(keys) {
      if (keys == null) return structuredClone(data);
      return structuredClone(Object.fromEntries([].concat(keys).filter(k => k in data).map(k => [k, data[k]])));
    },
    async set(patch) {
      writes.push(structuredClone(patch));
      Object.assign(data, structuredClone(patch));
    },
    async remove(keys) { for (const k of [].concat(keys)) delete data[k]; },
    async getBytesInUse() { return JSON.stringify(data).length; }
  });
  const event = () => ({addListener(fn) { this.fire = fn; }});
  const noop = async () => {};
  const alarms = new Map();
  let focused = true;
  let idle = 'active';
  const runtime = { id:'test', getURL:p=>'chrome-extension://test/'+p, onInstalled:event(),
    onMessage:event(), onStartup:event() };
  globalThis.chrome = {
    runtime, storage:{local:area(local), session:area(session)},
    alarms:{onAlarm:event(), get:async k=>alarms.get(k), create:async (k,v)=>alarms.set(k,v),
      clear:async k=>alarms.delete(k)},
    windows:{onFocusChanged:event(), getLastFocused:async ()=>({id:1, focused})},
    tabs:{onUpdated:event(), onRemoved:event(), onActivated:event(), onReplaced:event(),
      query:async ()=>[structuredClone(tab)]},
    idle:{setDetectionInterval:noop, queryState:async ()=>idle, onStateChanged:event()},
    action:{setBadgeText:noop, setBadgeBackgroundColor:noop},
    permissions:{getAll:async ()=>({permissions:[]})},
    notifications:{getPermissionLevel:async ()=>'granted'}
  };
  t.after(() => { delete globalThis.chrome; });
  await import('../../src/background/service-worker.js');
  const send = msg => new Promise(resolve => runtime.onMessage.fire(msg,
    {id:'test', url:runtime.getURL('src/dashboard/dashboard.html')}, resolve));
  const run = async (type, props={}) => {
    const result = await send({type,...props});
    assert.equal(result.ok, true, result.error);
    clean(result);
    return result;
  };
  const flush = async ms => { now += ms; return run('FLUSH_NOW'); };
  const setFiles = trackLocalFiles => run('SETTINGS',{patch:{trackLocalFiles}});
  const before = getDayKey(now);
  await runtime.onInstalled.fire({reason:'update'});
  await flush(5000);
  assert.equal(local.activeSession, null);
  assert.deepEqual((await getState()).days, {});
  await setFiles(true);
  assert.equal(local.activeSession.domain, 'local:pdf');
  await flush(8000);
  const after = getDayKey(now);
  assert.notEqual(before, after);
  assert.equal(local['day:'+before].sites['local:pdf'].ms, 5000);
  assert.equal(local['day:'+after].categories[LOCAL_FILES.id], 3000);
  tab.url = 'file:///privateFolder/another.pdf';
  await flush(1000);
  tab.url = 'file:///privateFolder/privateName.mp4';
  await flush(1500);
  assert.equal(local.activeSession.domain, 'local:video');
  await flush(2000);
  await setFiles(false);
  assert.equal(local.activeSession,null);
  assert.deepEqual(local.resume,{});
  await flush(10000);
  const state = await getState();
  assert.equal(state.days[after].sites['local:pdf'].ms, 5500);
  assert.equal(state.days[after].sites['local:video'].ms, 2000);
  assert.equal(anomalies(state.days), 0);
  const args = {daysMap:state.days, dayKeys:[before,after], categories:state.categories};
  const report = aggregateRange({...args,filterCategory:LOCAL_FILES.id});
  assert.deepEqual(report.siteList.map(s=>s.name), ['Local PDFs','Local videos']);
  assert.equal(report.categoryList[0].name, 'Local Files');
  assert.equal(report.totalMs, 12500);
  assert.equal(aggregateRange({...args,filterQuery:'pdf'}).totalMs, 10500);
  const csv = buildCsvFromRange(state.days, args.dayKeys, state.categories, {}, {});
  assert.match(csv, /Local PDFs/);
  assert.match(csv, /Local Files/);
  assert.doesNotMatch(csv, /local:/);
  clean(csv);
  await setFiles(true);
  const backup = await exportAllData();
  clean(backup);
  assert.equal(Object.hasOwn(backup.settings,'trackLocalFiles'),false);
  const bad = structuredClone(backup);
  bad.days[after].sites['local:privateName'] = bad.days[after].sites['local:pdf'];
  assert.throws(()=>readBackup(bad), /usage record/);
  await setFiles(false);
  backup.settings.trackLocalFiles = true;
  for (const mode of ['replace','merge']) {
    await run('CLEAR_HISTORY');
    await run('RESTORE',{mode, payload:backup});
    assert.equal(local.settings.trackLocalFiles,false);
    assert.equal(local.activeSession,null);
    assert.equal(local['day:'+after].totalMs,7500);
  }
  await run('REPAIR_DATA');
  assert.equal((await run('RUN_DIAGNOSTICS')).anomalyCount, 0);
  await run('FORGET_SITE',{domain:'local:pdf'});
  assert.equal(local['day:'+after].totalMs,2000);
  assert.equal(local['day:'+after].sites['local:pdf'],undefined);
  assert.equal(local.recentSessions.some(s=>s.domain==='local:pdf'),false);
  await run('TOGGLE_TRACKING',{enabled:false});
  await setFiles(true);
  await flush(5000);
  assert.equal(local.activeSession,null);
  tab.incognito=true;
  await run('TOGGLE_TRACKING',{enabled:true});
  assert.equal(local.activeSession,null);
  tab.incognito=false;
  focused=false;
  await flush(2000);
  assert.equal(local.activeSession,null);
  focused=true;
  idle='locked';
  await flush(2000);
  assert.equal(local.activeSession,null);
  idle='active';
  tab.url=file;
  await flush(0);
  await run('LIMIT',{limit:{type:'category',id:'test',target:'uncategorized',enabled:true,
    strict:true,limitMs:60000,warnPercent:0,daysOfWeek:[]}});
  await flush(65000);
  assert.equal(local.activeSession.domain,'local:pdf');
  assert.equal(Object.keys(session).some(k=>k.startsWith('block:')),false);
  assert.equal((await getState()).limitHistory[after].at(-1).rules[0].usedMs,0);
  tab.url='https://example.test/report.pdf';
  await flush(0);
  assert.equal(local.activeSession.domain,'example.test');
  await flush(500);
  await Promise.all([setFiles(false), setFiles(true), setFiles(false)]);
  tab.url=file;
  await flush(500);
  assert.equal(local.activeSession,null);
  assert.equal(local['day:'+after].sites['example.test'].ms,1000);
  clean([writes,local,session,await exportAllData()]);
  await run('RESET_ALL');
  assert.equal(local.settings.trackLocalFiles,false);
  assert.deepEqual((await getState()).days,{});
});

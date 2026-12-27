import assert from 'node:assert/strict';
import test from 'node:test';
import { focusTime, readFocus, settleFocus, startFocus } from '../../src/shared/focus.js';
import { activeUntil, checkBlocking, domains, MAX_DOMAINS, nextSchedule, parseDomainFile,
  websiteMatch, windowFor } from '../../src/shared/blocking.js';
import { createDefaultState } from '../../src/shared/storage.js';
import { getDayKey } from '../../src/shared/utils.js';

const rule = {id:'sites', enabled:true, mode:'always', strict:false, domains:['social.test']};
const friday = +new Date(2026,11,25,22);
const saturday = +new Date(2026,11,26,2);
const scheduled = {...rule, mode:'schedule', start:'22:00', end:'02:00', days:[5]};
const checked = (rules, allow=[])=>checkBlocking({rules,allow},new Set(['work']));

test('Only whole minutes in range can start a timer, and malformed deadlines fail closed', () => {
  for (const minutes of [NaN,0,Infinity,-1,241,1.5,'25']) {
    assert.throws(()=>startFocus({},minutes,true,friday),/whole minutes/);
  }
  const focus = readFocus();
  startFocus(focus,240,false,friday);
  assert.equal(focusTime(focus.active.until-friday),'240:00');
  assert.equal(focusTime(1),'00:01');
  assert.equal(focusTime(-100),'00:00');
  assert.deepEqual(readFocus(focus),focus);
  focus.active.until++;
  assert.equal(readFocus(focus).active,null);
});

test('Only completed sessions count, on the local day they end', () => {
  const focus = readFocus();
  startFocus(focus,120,true,friday);
  assert.equal(settleFocus(focus,friday+3600000),null);
  assert.ok(settleFocus(focus,saturday));
  assert.deepEqual(focus.today,{date:getDayKey(saturday),count:1,minutes:120});
  assert.equal(settleFocus(focus,saturday),null);
  settleFocus(focus,+new Date(2026,11,27));
  assert.equal(focus.today,null);
});

test('JSON imports canonicalize and deduplicate domains without broadening bad entries', () => {
  assert.deepEqual(parseDomainFile('["WWW.Example.com.", "example.com","BÜCHER.de"]'),
    ['example.com','xn--bcher-kva.de']);
  assert.deepEqual(parseDomainFile('{"domains":["intranet","[::1]"]}'),['intranet','[::1]']);
  for (const bad of ['[]','{}','not json','[{}]','[false]','[null]','["valid.test",""]']) {
    assert.throws(()=>parseDomainFile(bad));
  }
  for (const bad of ['x.test/pay','a b','x.test:8000','foo@site','*','javascript:abc',
    'https://host','file:///tmp/example','__proto__','x..test','abc?token','abc#id','%61.test']) {
    assert.throws(()=>domains([bad]),/Invalid domain/);
  }
});

test('Imported policy size, IDs, categories, times and day sets are validated', () => {
  assert.throws(()=>checked([rule,rule]),/duplicate/i);
  assert.throws(()=>checked([{...rule,category:'work'}]));
  assert.throws(()=>checked([{...rule,domains:undefined,category:'deleted'}]));
  assert.throws(()=>checked([{...rule,domains:[]}]));
  assert.throws(()=>checked(Array(251).fill(rule)));
  for (const patch of [{days:[]},{days:[7]},{days:['1']},{end:'24:00'},{start:'02:00'},{end:'6:00'}]) {
    assert.throws(()=>checked([{...scheduled,...patch}]));
  }
  const list = Array.from({length:MAX_DOMAINS},(_,i)=>'site'+i+'.test');
  const state = createDefaultState();
  state.blocking = checked([{...rule,domains:list}]);
  assert.equal(state.blocking.rules[0].domains.length,MAX_DOMAINS);
  for (let i=0; i<500; i++) assert.ok(websiteMatch(state,'m.site49999.test',friday));
  assert.throws(()=>checked([{...rule,domains:list}],['safe.test']),/50,000/);
});

test('Overnight rules include the start and exclude the end, across weekdays', () => {
  assert.deepEqual(windowFor(scheduled,friday-1),{active:false,next:friday});
  assert.deepEqual(windowFor(scheduled,friday),{active:true,next:saturday});
  assert.equal(activeUntil(scheduled,null,saturday-1),saturday);
  assert.equal(activeUntil(scheduled,null,saturday),0);
  assert.equal(nextSchedule([scheduled],saturday),+new Date(2027,0,1,22));
  assert.equal(nextSchedule([{...scheduled,enabled:false}],friday),Infinity);
});

test('Scheduled times follow the local calendar over spring and autumn clock changes', () => {
  const r = {...scheduled,days:[6],end:'04:00'};
  for (const [month,d] of [[2,7],[9,31]]) {
    const from = +new Date(2026,month,d,22);
    const end = +new Date(2026,month,d+1,4);
    assert.deepEqual(windowFor(r,from),{active:true,next:end});
    assert.equal(activeUntil(r,null,end),0);
  }
});

test('Subdomain exceptions override all blocks, strict wins and disabled rules are ignored', () => {
  const state = createDefaultState();
  state.blocking = checked([rule, {...scheduled,id:'night',strict:true},
    {...rule,id:'off',enabled:false}],['school.social.test']);
  for (const host of ['social.test.fake','not-social.test','school.social.test','m.school.social.test']) {
    assert.equal(websiteMatch(state,host,friday),null);
  }
  const hit = websiteMatch(state,'m.social.test',friday);
  assert.equal(hit.count,2);
  assert.equal(hit.strict,true);
  assert.equal(hit.until,null);
  assert.equal(websiteMatch(state,'social.test',saturday).strict,false);
  assert.equal(websiteMatch(state,'social.test',saturday).count,1);
});

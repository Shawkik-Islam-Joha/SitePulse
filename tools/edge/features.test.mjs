import assert from 'node:assert/strict';
import test from 'node:test';
import { goalUsage, smartInsights } from '../../src/shared/insights.js';
import { pauseDeadline, readPause, readReminder, updateReminder } from '../../src/shared/schedule.js';
import { createDefaultState, normalizeState } from '../../src/shared/storage.js';
import { addDays } from '../../src/shared/utils.js';

test('Timed pauses use local midnight and ignore invalid or orphaned deadlines', () => {
  for (const start of [new Date(2026, 2, 8), new Date(2026, 10, 1), new Date(2026, 11, 31, 23, 59)]) {
    const midnight = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1);
    const until = pauseDeadline('tomorrow', +start);
    assert.equal(until, +midnight);
    const paused = {startedAt:+start, until};
    assert.deepEqual(readPause(paused), paused);
    assert.equal(normalizeState({paused}).paused, null);
    assert.equal(normalizeState({...createDefaultState(), paused, settings:{}}).paused, null);
    for (const n of [5, 15, 30, 60]) assert.equal(pauseDeadline(String(n), +start), +start+n*60000);
  }
  assert.equal(pauseDeadline('off', 10), 0);
  assert.throws(() => pauseDeadline('-1', 10));
  assert.equal(readPause({startedAt:500, until:400}), null);
  assert.equal(readPause({startedAt:500, until:900000000}), null);
});

test('Reminders use local calendar dates and an export never opts in', () => {
  const off = readReminder({nextOn:'2026-02-29'});
  assert.equal(off.nextOn, '');
  const exported = updateReminder(off, 'export', '2026-12-23');
  assert.equal(exported.nextOn, '');
  const on = updateReminder(exported, 'on', '2026-12-26');
  assert.equal(on.nextOn, '2027-01-22');
  assert.throws(() => updateReminder(on, 'later', '2026-12-27'));
  assert.equal(updateReminder(on, 'later', '2027-01-22').nextOn, '2027-01-29');
});

test('Insights exclude today and suppress trends with missing, partial or paused records', () => {
  const today = '2026-12-26';
  const state = createDefaultState();
  assert.deepEqual(smartInsights(state, today).items, []);
  for (let i = 0; i <= 14; i++) {
    const ms = (i === 0 ? 500 : i <= 7 ? 20 : 10) * 60000;
    state.days[addDays(today, -i)] = {totalMs:ms, categories:{uncategorized:ms},
      sites:{'one.test':{ms, sessions:1, hours:{1:ms}}}};
  }
  const report = smartInsights(state, today);
  assert.equal(report.range.endKey, '2026-12-25');
  assert.equal(report.comparable, true);
  assert.match(report.items.find(i=>i.kind==='activity').title, /up 100%/);
  assert.ok(report.items.some(i=>i.kind==='night'));
  assert.ok(report.items.some(i=>i.kind==='goal'));
  const key = addDays(today, -10);
  for (const revision of [{tracking:false}, {tracking:true, partial:true}]) {
    state.limitHistory[key] = [revision];
    assert.equal(smartInsights(state, today).comparable, false);
  }
  delete state.limitHistory[key];
  delete state.days[key];
  assert.equal(smartInsights(state, today).items.some(i=>i.kind==='activity'), false);
});

test('Daily goal can exclude local files without changing recorded totals', () => {
  const day = {totalMs:8000, categories:{'local:files':5000}};
  assert.equal(goalUsage(day, createDefaultState().settings), 8000);
  assert.equal(goalUsage(day, {includeFilesInGoal:false}), 3000);
  assert.equal(day.totalMs, 8000);
});

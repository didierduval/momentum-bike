// Progress per exercise (2.5.0; UX_SPEC §7.48): "Next time" and Use next time, the pace against last time, and the
// strength records per exercise (js/train/strength-progress.js). Fixtures use the name "Sam". Run: npm test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PROGRESS_RULES, applyNext, exerciseHistory, nextTimes, paceAhead, paceOf, strengthRecords, strengthWeeks,
} from '../js/train/strength-progress.js';
import { validateStrengthWorkout } from '../js/core/strength.js';

const set = (ex, i, { reps = 12, target = 12, status = 'done', mode = 'reps', sec = 0, tsec = null, side = null,
  t1 = 30 * (i + 1), away = false } = {}) => ({
  i, ex, mode, side, status, away, t0: t1 - 20, t1,
  reps: mode === 'reps' ? reps : null, sec: mode === 'time' ? sec : 0,
  target: mode === 'reps' ? { reps: target } : { sec: tsec },
});
const record = (sets, extra = {}) => ({ id: 's1', kind: 'strength', startedAt: 1_000_000, summary: { movingSec: 600 },
  strength: { workout: { id: 'sw-sam1', name: "Sam's core" }, sets }, ...extra });

test('Next time: every set at its target goes up one rep a set; a miss, a partial or a skip stays the same', () => {
  const up = nextTimes(record([set('push-up', 0), set('push-up', 2), set('push-up', 4)]));
  assert.deepEqual(up, [{ ex: 'push-up', mode: 'reps', sets: 3, value: 12, next: 13, up: true }]);
  const miss = nextTimes(record([set('push-up', 0), set('push-up', 2, { reps: 10 }), set('push-up', 4)]));
  assert.equal(miss[0].up, false);
  assert.equal(miss[0].next, 12);
  assert.equal(nextTimes(record([set('push-up', 0), set('push-up', 2, { status: 'partial' })]))[0].up, false);
  assert.equal(nextTimes(record([set('push-up', 0), set('push-up', 2, { status: 'skipped' })]))[0].up, false);
  assert.equal(nextTimes(record([set('push-up', 0, { away: true })]))[0].up, false, 'a set ended away');
  assert.deepEqual(nextTimes(null), []);
});

test('Next time: a hold goes up 5 s; a stretch never; both sides count once; exercises in the order done', () => {
  const list = nextTimes(record([
    set('plank', 0, { mode: 'time', sec: 40, tsec: 40 }), set('plank', 2, { mode: 'time', sec: 41, tsec: 40 }),
    set('cat-cow-stretch', 4, { mode: 'time', sec: 30, tsec: 30 }),
    set('push-up', 6, { side: 'L' }), set('push-up', 7, { side: 'R' }),
  ]));
  assert.deepEqual(list.map((d) => [d.ex, d.sets, d.value, d.next, d.up]), [
    ['plank', 2, 40, 45, true], ['cat-cow-stretch', 1, 30, 30, false], ['push-up', 1, 12, 13, true]]);
  assert.equal(nextTimes(record([set('push-up', 6, { side: 'L' }), set('push-up', 7, { side: 'R', reps: 3 })]))[0].up, false,
    '4.18.0: both sides must reach it');
  const top = nextTimes(record([set('push-up', 0, { reps: 100, target: 100 })]));
  assert.equal(top[0].next, 100, 'capped at 100 reps');
});

test('Use next time: an own workout\'s items of the exercises that went up, one rep or 5 s more', () => {
  const w = validateStrengthWorkout({ id: 'sw-sam1', name: "Sam's core", blocks: [{ kind: 'main', format: 'sets', items: [
    { ex: 'push-up', mode: 'reps', reps: 12, sets: 3 }, { ex: 'plank', mode: 'time', sec: 40, sets: 2 },
    { ex: 'push-up', mode: 'reps', reps: 8, sets: 1 }] }] });
  assert.ok(w);
  const doses = [{ ex: 'push-up', up: true }, { ex: 'plank', up: false }];
  const next = applyNext(w, doses);
  assert.deepEqual(next.blocks[0].items.map((x) => x.reps ?? x.sec), [13, 40, 9]);
  assert.equal(w.blocks[0].items[0].reps, 12, 'the workout given is not changed');
  assert.equal(applyNext(w, [{ ex: 'push-up', up: false }]), null);
  assert.equal(applyNext(null, doses), null);
});

test('pace: last time of the same workout, set by set — ahead, behind, nothing to compare', () => {
  const old = record([set('push-up', 1, { t1: 40 }), set('push-up', 3, { t1: 90 })], { id: 's0', startedAt: 500_000 });
  const last = record([set('push-up', 1, { t1: 50 }), set('push-up', 3, { t1: 100 })], { id: 's1', startedAt: 900_000 });
  const demo = record([set('push-up', 1, { t1: 10 })], { id: 's9', startedAt: 950_000, source: 'sim' });
  const other = record([set('push-up', 1, { t1: 5 })], { id: 's8', startedAt: 960_000,
    strength: { workout: { id: 'st-core-10' }, sets: [set('push-up', 1, { t1: 5 })] } });
  const pace = paceOf([old, last, demo, other], 'sw-sam1', { before: 1_000_000 });
  assert.deepEqual(pace, { recordId: 's1', at: 900_000, ends: { 1: 50, 3: 100 }, sets: { 1: 'push-up|', 3: 'push-up|' } });
  assert.equal(paceAhead(pace, { i: 1, t1: 38, status: 'done' }), 12, '12 s ahead');
  assert.equal(paceAhead(pace, { i: 3, t1: 105, status: 'done' }), -5, '5 s behind');
  assert.equal(paceAhead(pace, { i: 5, t1: 120, status: 'done' }), null, 'no such set last time');
  assert.equal(paceAhead(pace, { i: 1, t1: 38, status: 'skipped' }), null);
  assert.equal(paceAhead(null, { i: 1, t1: 38, status: 'done' }), null);
  assert.equal(paceOf([old, last], 'sw-sam1', { before: 600_000 }).recordId, 's0', 'only earlier workouts');
  assert.equal(paceOf([last], null), null);
  assert.ok(PROGRESS_RULES.levelSec >= 1);
});

test("strength records: each exercise's bests from its sets, newest exercise first; demo and away sets never", () => {
  const a = record([set('push-up', 0, { reps: 12 }), set('plank', 2, { mode: 'time', sec: 40, tsec: 40 })],
    { id: 'a', startedAt: 1000 });
  const b = record([set('push-up', 0, { reps: 15 }), { ...set('push-up', 2, { reps: 6 }), kg: 8 },
    set('plank', 4, { mode: 'time', sec: 90, tsec: 40, away: true })], { id: 'b', startedAt: 2000 });
  const c = record([set('plank', 0, { mode: 'time', sec: 99, tsec: 40 })], { id: 'c', startedAt: 3000, source: 'sim' });
  const d = record([set('push-up', 0, { reps: 15 })], { id: 'd', startedAt: 4000 });
  const recs = strengthRecords([d, c, b, a]);
  assert.deepEqual(recs.map((r) => [r.ex, r.recordId, r.bests]), [
    ['push-up', 'b', [{ measure: 'reps', value: 15 }, { measure: 'kg', value: 8, reps: 6 }]],
    ['plank', 'a', [{ measure: 'hold', value: 40 }]],
  ], 'a tie keeps the earlier workout');
  assert.equal(strengthRecords([a, b], { limit: 1 }).length, 1);
  assert.deepEqual(strengthRecords(null), []);
});

test("an exercise's history: its last workouts newest first, values in order, both sides once, the heaviest weight", () => {
  const a = record([set('push-up', 0, { reps: 10 }), set('push-up', 2, { reps: 9 })], { id: 'a', startedAt: 1000 });
  const b = record([{ ...set('push-up', 0, { reps: 12 }), kg: 8 }, set('push-up', 2, { reps: 3, status: 'skipped' }),
    set('plank', 4, { mode: 'time', sec: 40, tsec: 40 })], { id: 'b', startedAt: 2000 });
  const c = record([set('push-up', 0, { reps: 30 })], { id: 'c', startedAt: 3000, source: 'sim' });
  const d = record([set('push-up', 0, { side: 'L', reps: 8 }), set('push-up', 1, { side: 'R', reps: 7 })],
    { id: 'd', startedAt: 4000 });
  assert.deepEqual(exerciseHistory([a, b, c, d], 'push-up').map((e) => [e.recordId, e.values, e.kg]),
    [['d', [8], null], ['b', [12], 8], ['a', [10, 9], null]]);
  assert.deepEqual(exerciseHistory([a, b], 'plank').map((e) => [e.mode, e.values]), [['time', [40]]]);
  assert.equal(exerciseHistory([a, b, d], 'push-up', { limit: 2 }).length, 2);
  assert.deepEqual(exerciseHistory([a], null), []);
});

test('strength per week: 8 weeks oldest first; sets, reps and volume (a pair counts twice); away and demo never', () => {
  const now = new Date(2026, 11, 3, 18).getTime();   // Thursday 3 Dec 2026
  const at = (y, m, d) => new Date(y, m, d, 9).getTime();
  const pairSet = { ...set('db-row', 0, { reps: 10 }), kg: 8, pair: true };
  const thisWeek = record([set('push-up', 0, { reps: 12 }), pairSet, set('push-up', 2, { reps: 5, away: true }),
    set('plank', 4, { mode: 'time', sec: 40, tsec: 40 })], { id: 'w', startedAt: at(2026, 11, 1) });
  const lastWeek = record([set('push-up', 0, { reps: 10 })], { id: 'v', startedAt: at(2026, 10, 24) });
  const old = record([set('push-up', 0, { reps: 10 })], { id: 'o', startedAt: at(2026, 8, 1) });
  const demo = record([set('push-up', 0, { reps: 50 })], { id: 'x', startedAt: at(2026, 11, 2), source: 'sim' });
  const weeks = strengthWeeks([thisWeek, lastWeek, old, demo], { now });
  assert.equal(weeks.length, PROGRESS_RULES.weeks);
  assert.equal(new Date(weeks[7].monday).getDate(), 30, 'this week began Monday 30 Nov');
  assert.deepEqual(weeks[7], { monday: weeks[7].monday, sets: 3, reps: 22, volume: 160 });
  assert.deepEqual([weeks[6].sets, weeks[6].reps], [1, 10]);
  assert.equal(weeks.slice(0, 6).reduce((n, w) => n + w.sets, 0), 0, 'older than 8 weeks: left out');
  assert.deepEqual(strengthWeeks([], {}), []);
});

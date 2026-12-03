// 2.9.1: the "beat last time" clock (PLAN §1.6 item 23, UX §7.48): js/train/strength-progress.js paceShape,
// pacedWorkout, paceOf with the workout itself and paceAhead's same-step check; the player's header line
// (js/ui/strength-live.js playerModel) in each format — Sets, Circuit, Intervals, Superset, ladders, EMOM (never) and
// AMRAP (after its round and time left) — and never the first time; an end-to-end run on the strength rig.
// Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../js/core/strength.js';
import { strengthWorkoutById } from '../js/core/strength-library.js';
import { applyNext, paceAhead, paceOf, paceShape, pacedWorkout } from '../js/train/strength-progress.js';
import { playerModel } from '../js/ui/strength-live.js';
import { rig } from './strength-rig.mjs';

const it = (ex, o = {}) => ({ ex, mode: o.sec ? 'time' : 'reps', reps: o.sec ? null : o.reps ?? 10, sec: o.sec ?? null,
  sets: o.sets ?? 1, restSec: o.restSec ?? 0, ...(o.ladder ? { ladder: o.ladder } : {}) });
const workout = (blocks, id = 'sw-sam1') => S.validateStrengthWorkout({ id, name: "Sam's mix", blocks });
const record = (w, sets, extra = {}) => ({ id: 'r1', kind: 'strength', source: 'timer', startedAt: 1_000_000,
  summary: { movingSec: 600 }, strength: { workout: w, sets }, ...extra });
const set = (ex, i, t1, o = {}) => ({ i, ex, mode: 'reps', side: o.side ?? null, status: o.status ?? 'done', away: false,
  t0: t1 - 20, t1, reps: 10, sec: 0, target: { reps: 10 } });

const SETS = workout([{ format: 'sets', items: [it('push-up', { sets: 3, restSec: 30 }), it('plank', { sec: 30, sets: 2 })] }]);

test('paceShape: the same steps in the same order — reps and times may change, rounds, items and ladders may not', () => {
  assert.equal(paceShape(SETS), paceShape(SETS));
  const raised = applyNext(SETS, [{ ex: 'push-up', up: true }]);
  assert.equal(paceShape(raised), paceShape(SETS), '"Use next time" keeps the shape');
  assert.notEqual(paceShape(S.oneMoreRound(SETS)), paceShape(SETS), 'a plan\'s extra round is another shape');
  const more = workout([{ format: 'sets', items: [it('push-up', { sets: 3 }), it('plank', { sec: 30, sets: 2 }),
    it('squat', { sets: 2 })] }]);
  assert.notEqual(paceShape(more), paceShape(SETS), 'an added exercise');
  const l1 = workout([{ format: 'sets', items: [it('push-up', { ladder: [10, 8, 6, 4], sets: 4 })] }]);
  const l2 = workout([{ format: 'sets', items: [it('push-up', { ladder: [12, 10, 8, 6], sets: 4 })] }]);
  const l3 = workout([{ format: 'sets', items: [it('push-up', { ladder: [10, 8, 6], sets: 3 })] }]);
  assert.equal(paceShape(l1), paceShape(l2), 'a ladder with other reps');
  assert.notEqual(paceShape(l1), paceShape(l3), 'a shorter ladder');
  assert.equal(paceShape(null), '');
});

test('pacedWorkout: only where the rider sets the pace — a rep set he ends, outside an EMOM, not under auto rep sets', () => {
  assert.equal(pacedWorkout(SETS), true, 'Sets');
  assert.equal(pacedWorkout(strengthWorkoutById('st-full-body')), true, 'Circuit with rep sets');
  assert.equal(pacedWorkout(strengthWorkoutById('st-legs')), true, 'Sets of rep exercises and holds');
  assert.equal(pacedWorkout(strengthWorkoutById('st-7min')), false, 'the 7-minute circuit is timed throughout');
  assert.equal(pacedWorkout(strengthWorkoutById('st-core-10')), false, 'a circuit of holds runs to the same clock');
  const intervals = workout([{ format: 'intervals', rounds: 8, items: [it('jumping-jack', { sec: 20, restSec: 10 })] }]);
  assert.equal(pacedWorkout(intervals), false, 'timed intervals');
  const repIntervals = workout([{ format: 'intervals', rounds: 5, items: [it('burpee', { reps: 8, restSec: 30 })] }]);
  assert.equal(pacedWorkout(repIntervals), true, 'intervals of rep sets');
  const superset = workout([{ format: 'superset', rounds: 3, items: [it('push-up'), it('squat')] }]);
  assert.equal(pacedWorkout(superset), true, 'Superset');
  const emom = workout([{ format: 'emom', rounds: 10, items: [it('push-up'), it('squat')] }]);
  assert.equal(pacedWorkout(emom), false, 'an EMOM\'s minutes fix the clock');
  const amrap = workout([{ format: 'amrap', capSec: 600, items: [it('push-up'), it('squat')] }]);
  assert.equal(pacedWorkout(amrap), true, 'AMRAP: sooner is more rounds');
  assert.equal(pacedWorkout(SETS, { repSets: 'auto' }), false, 'auto rep sets end on their own');
  assert.equal(pacedWorkout(null), false);
});

test('paceOf with the workout: never the first time, never against another shape, never where it means nothing', () => {
  const last = record(SETS, [set('push-up', 1, 50), set('push-up', 3, 100)]);
  const pace = paceOf([last], SETS, { before: 2_000_000 });
  assert.deepEqual(pace.ends, { 1: 50, 3: 100 });
  assert.equal(paceOf([], SETS), null, 'the first time');
  assert.equal(paceOf([last], SETS, { before: 1_000_000 }), null, 'only earlier workouts');
  assert.equal(paceOf([last], SETS, { before: 2_000_000, repSets: 'auto' }), null);
  const edited = record({ ...S.oneMoreRound(SETS) }, [set('push-up', 1, 50)], { id: 'r2', startedAt: 1_500_000 });
  assert.equal(paceOf([last, edited], SETS, { before: 2_000_000 }), null, 'last time ran another shape: no older one');
  assert.equal(paceOf([last, edited], S.oneMoreRound(SETS), { before: 2_000_000 }).recordId, 'r2',
    'a plan\'s extra round races its own last time');
  const demo = record(SETS, [set('push-up', 1, 10)], { id: 'r3', startedAt: 1_600_000, source: 'sim' });
  assert.equal(paceOf([last, demo], SETS, { before: 2_000_000 }).recordId, 'r1', 'never a demo');
  // the same step index but another exercise or side (an older record without a shape check): nothing to compare
  assert.equal(paceAhead(pace, { i: 1, t1: 40, status: 'done', ex: 'push-up', side: null }), 10);
  assert.equal(paceAhead(pace, { i: 1, t1: 40, status: 'done', ex: 'squat', side: null }), null);
  assert.equal(paceAhead({ ends: { 1: 50 }, sets: { 1: 'lunge|L' } }, { i: 1, t1: 40, status: 'done', ex: 'lunge',
    side: 'R' }), null);
  assert.equal(paceAhead({ ends: { 1: 50 } }, { i: 1, t1: 45, status: 'done' }), 5, 'a 2.5 pace still reads');
});

// ---- the player's header ----------------------------------------------------------------------------------------

const stats = (o = {}) => ({ state: 'running', phase: 'work', leadInSec: 0, exNo: 1, exCount: 2, leftSec: 600,
  clockSec: 60, step: { ex: 'push-up', mode: 'reps', round: 1, ...o.step }, last: o.last ?? null, ...o.extra });
const PACE = { ends: { 1: 50, 3: 100 }, sets: { 1: 'push-up|', 3: 'push-up|' } };
const sub = (s, pace, opts = {}) => playerModel(s, { pace, width: 412, height: 860, ...opts }).header.sub;

test('the header: "Exercise 1 of 2 · 0:12 ahead" once a set is logged; the time left before, and the first time', () => {
  assert.equal(sub(stats(), null), 'Exercise 1 of 2 · about 10 min left');
  assert.equal(sub(stats({ last: { i: 1, t1: 38, status: 'done', ex: 'push-up' } }), null),
    'Exercise 1 of 2 · about 10 min left', 'the first time: never');
  assert.equal(sub(stats({ last: { i: 1, t1: 38, status: 'done', ex: 'push-up' } }), PACE), 'Exercise 1 of 2 · 0:12 ahead');
  assert.equal(sub(stats({ last: { i: 3, t1: 109, status: 'done', ex: 'push-up' } }), PACE), 'Exercise 1 of 2 · 0:09 behind');
  assert.equal(sub(stats({ last: { i: 3, t1: 102, status: 'done', ex: 'push-up' } }), PACE),
    'Exercise 1 of 2 · level with last time');
  assert.equal(sub(stats({ last: { i: 1, t1: 38, status: 'done', ex: 'squat' } }), PACE),
    'Exercise 1 of 2 · about 10 min left', 'another exercise at that step: nothing to compare');
});

test('the header in an EMOM never races; an AMRAP adds the gap after its round and time left, quietly', () => {
  const last = { i: 1, t1: 38, status: 'done', ex: 'push-up' };
  assert.equal(sub(stats({ step: { slotNo: 3, slotCount: 10 }, last }), PACE), 'Minute 3 of 10');
  assert.equal(sub(stats({ step: { round: 2 }, last, extra: { capLeftSec: 40 } }), PACE), 'Round 2 · 0:40 left · 0:12 ahead');
  assert.equal(sub(stats({ step: { round: 2 }, last: { ...last, t1: 49 }, extra: { capLeftSec: 40 } }), PACE),
    'Round 2 · 0:40 left', 'level: the line stays short');
  assert.equal(sub(stats({ step: { round: 2 }, last, extra: { capLeftSec: 40 } }), null), 'Round 2 · 0:40 left');
  // after an EMOM, the Sets block that follows races again
  assert.equal(sub(stats({ last }), PACE), 'Exercise 1 of 2 · 0:12 ahead');
});

test('end to end on the rig: the same workout twice, faster the second time, reads ahead', () => {
  const w = workout([{ format: 'sets', items: [it('push-up', { sets: 3, reps: 5, restSec: 10 })] }]);
  // the rider taps Done after `repSec` seconds of each rep set; rests and the rest run on their own
  const runOnce = (repSec) => {
    const r = rig({ workout: w, steps: S.expandSteps(w, { defaults: { prepSec: 0 } }), defaults: { prepSec: 0 } });
    assert.equal(r.rec.start(), true);
    r.run(120, { rider: (rec, st) => {
      if (st.phase === 'work' && st.step?.mode === 'reps' && st.phaseElapsedSec >= repSec) rec.completeSet();
    } });
    return r.rec.sets.filter((e) => e.status === 'done');
  };
  const slow = runOnce(12);
  const fast = runOnce(5);
  assert.equal(slow.length, 3);
  assert.equal(fast.length, 3);
  const pace = paceOf([record(w, slow, { startedAt: 1 })], w, { before: Infinity });
  assert.equal(paceAhead(pace, { ...fast[0], status: 'done' }), 7, 'the first set 7 s sooner');
  assert.equal(paceAhead(pace, { ...fast[2], status: 'done' }), 21, 'three sets, 21 s sooner');
  assert.equal(paceAhead(paceOf([record(w, fast, { startedAt: 1 })], w), { ...slow[1], status: 'done' }), -14,
    'and the other way round, behind');
});

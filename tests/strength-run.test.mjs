// Unit tests for js/train/strength-run.js (2.0 F3; ARCHITECTURE §10 D35, PLAN §3.12, UX_SPEC §7.37, CONTRACT_CHANGES
// §5.13): the clock and phases, rep sets (Wait for Done and End on their own), timed sets, rests and ±15 s, Skip and its
// Undo, Skip this exercise, Back, Pause, the rep idle rule, the 60-minute auto-finish, THE AWAY RULE in the three hidden
// regimes (throttled ticks, a strap's ticks, none) and on a visible stall, catch-up, "what you did", snapshot and
// restore, finish and discard, heart rate, and a 200-seed property test with random jitter and random hidden spells.
// The rig: tests/strength-rig.mjs. Run: node --test tests/strength-run.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import {
  STRENGTH_RULES, STRENGTH_EVENTS, STRENGTH_PHASES, STRENGTH_SNAPSHOT_KIND, STRENGTH_SNAPSHOT_VERSION, StrengthRecorder,
  normalizeSteps,
} from '../js/train/strength-run.js';
import { expandSteps } from '../js/core/strength.js';
import { T0, rig, drive, workoutOf, makeRider, rng, assertClean, eventLog, expandWorkout } from './strength-rig.mjs';

// ---- step builders (a queue played as it is) ----------------------------------------------------------------------

const P = (sec) => ({ kind: 'prep', sec });
const W = (ex, reps, o = {}) => ({ kind: 'work', ex, mode: 'reps', sec: o.auto ?? null,
  target: { reps, sec: null, kg: o.kg ?? null, band: o.band ?? null }, set: o.set ?? 1, sets: o.sets ?? 1,
  round: o.round ?? 1, rounds: o.rounds ?? 1, side: o.side ?? null, block: o.block ?? 0, blockKind: 'main' });
const T = (ex, sec, o = {}) => ({ kind: 'work', ex, mode: 'time', sec, target: { reps: null, sec, kg: null, band: null },
  set: o.set ?? 1, sets: o.sets ?? 1, round: o.round ?? 1, rounds: o.rounds ?? 1, side: o.side ?? null,
  block: o.block ?? 0, blockKind: 'main' });
const REST = (sec, restKind = 'set') => ({ kind: 'rest', sec, restKind, block: 0 });
const SW = () => ({ kind: 'switch', sec: 5, block: 0 });

/** A recorder on a fixed queue, started at T0 (no get-ready unless the defaults ask for one). */
function started(steps, defaults = {}, opts = {}) {
  const r = rig({ steps, defaults: { prepSec: 0, ...defaults }, ...opts });
  assert.equal(r.rec.start(), true);
  return r;
}

const startedEvents = (r) => r.of('step').filter((p) => p.started);
const sec = (r, at) => (at - r.rec.startedAt) / 1000;

// ---- the rules and the module boundary ------------------------------------------------------------------------------

test('STRENGTH_RULES: the plan\'s numbers (PLAN §3.12) and the engine\'s additions', () => {
  assert.deepEqual(
    { ...STRENGTH_RULES, hrGate: [...STRENGTH_RULES.hrGate] },
    { lateSec: 2.5, switchSec: 5, leadInSec: 3, restExtraSec: 60, repIdleSec: 300, repIdleCountSec: 120,
      repAutoExtraSec: 5, awayToastSec: 10, stillThereSec: 600, autoFinishPausedSec: 3600, hrGate: [30, 240],
      undoSec: 6, restartAfterSec: 3, countdownMinSec: 5, restMaxSec: 600, repSecDefault: 3, hrFreshSec: 5,
      repsMax: 200 });
  assert.ok(Object.isFrozen(STRENGTH_RULES) && Object.isFrozen(STRENGTH_RULES.hrGate));
  assert.deepEqual([...STRENGTH_EVENTS], ['state', 'step', 'set', 'away', 'complete', 'long-pause', 'idle']);
  assert.deepEqual([...STRENGTH_PHASES], ['prep', 'work', 'rest', 'switch', 'await', 'complete']);
  assert.equal(STRENGTH_SNAPSHOT_KIND, 'momentum-strength');
  assert.equal(STRENGTH_SNAPSHOT_VERSION, 1);
});

test('the engine is pure: no DOM, no timers, no storage, no copy (it emits ids and numbers)', async () => {
  const { readFileSync } = await import('node:fs');
  for (const f of ['strength-run.js', 'strength-cues.js', 'run-cursor.js']) {
    const src = readFileSync(new URL(`../js/train/${f}`, import.meta.url), 'utf8')
      .split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*\*)/.test(l)).join('\n');
    assert.doesNotMatch(src, /\b(document|window|navigator|localStorage|indexedDB|setTimeout|setInterval|requestAnimationFrame)\b/, f);
    assert.doesNotMatch(src, /\bIntl\b|toLocale/, f);
    assert.doesNotMatch(src, /from '\.\.\/ui\//, `${f} imports no browser module`);
  }
});

// ---- the queue -------------------------------------------------------------------------------------------------------

test('normalizeSteps: a get-ready first, 0:00 rests dropped, a switch between the sides of a set, items numbered', () => {
  const steps = normalizeSteps([
    W('push-up', 10, { sets: 2 }), REST(0), W('push-up', 10, { set: 2, sets: 2 }), REST(30, 'next'),
    W('lunge', 8, { side: 'L' }), W('lunge', 8, { side: 'R' }), REST(20, 'next'),
    T('side-plank', 15, { side: 'L' }), SW(), T('side-plank', 15, { side: 'R' }),
    { kind: 'bogus' }, null, { kind: 'work' }, SW(),
  ]);
  assert.deepEqual(steps.map((s) => s.kind),
    ['prep', 'work', 'work', 'rest', 'work', 'switch', 'work', 'rest', 'work', 'switch', 'work']);
  assert.deepEqual(steps.map((s) => s.i), steps.map((_, i) => i));
  assert.equal(steps[0].sec, 0, 'an inserted get-ready takes the run\'s prepSec (0 here: none)');
  assert.equal(steps[5].repPair, true, 'the switch between rep sides plays only while rep sets end on their own');
  assert.equal(steps[9].repPair, false, 'a timed set\'s switch always plays');
  assert.equal(steps[5].sec, 5);
  assert.deepEqual(steps.filter((s) => s.kind === 'work').map((s) => [s.ex, s.item, s.exNo]),
    [['push-up', 0, 1], ['push-up', 0, 1], ['lunge', 1, 2], ['lunge', 1, 2], ['side-plank', 2, 3], ['side-plank', 2, 3]]);
  // a circuit: the items of each round counted again, the first step of round 2 marked
  const circuit = normalizeSteps(expandWorkout(workoutOf([{ ex: 'a', mode: 'reps', reps: 5, restSec: 10 },
    { ex: 'b', mode: 'time', sec: 20, restSec: 10 }], { rounds: 2 }), { defaults: { prepSec: 10 } }));
  const work = circuit.filter((s) => s.kind === 'work');
  assert.deepEqual(work.map((s) => [s.ex, s.round, s.exNo, s.roundStart]),
    [['a', 1, 1, false], ['b', 1, 2, false], ['a', 2, 1, true], ['b', 2, 2, false]]);
});

test('load: expands with the injected expander, refuses while a workout runs or with nothing to play', () => {
  const r = rig({ load: false });
  assert.equal(r.rec.load(null), false);
  assert.equal(r.rec.load({ blocks: [] }), false, 'no work step');
  assert.equal(r.rec.load(workoutOf([{ ex: 'squat', mode: 'reps', reps: 10, sets: 1 }]), { defaults: { prepSec: 5 } }), true);
  assert.equal(r.rec.state, 'idle');
  assert.equal(r.rec.steps.length, 2);
  assert.deepEqual(r.rec.options, { prepSec: 5, autoNext: true, repSets: 'tap', switchSec: 5 });   // 3.4 switchSec
  const idle = r.stats();
  assert.equal(idle.phase, null);
  assert.equal(idle.next.ex, 'squat');
  assert.equal(idle.leftSec, 5 + 30, 'get-ready + 10 reps × 3 s');
  assert.equal(r.rec.start(), true);
  assert.equal(r.rec.start(), false, 'once');
  assert.equal(r.rec.load(workoutOf([{ ex: 'squat', mode: 'reps', reps: 10 }])), false, 'not while running');
  const broken = new StrengthRecorder({ expand: () => { throw new Error('boom'); } });
  const err = console.error;
  console.error = () => {};
  try {
    assert.equal(broken.load({ blocks: [] }), false);
  } finally {
    console.error = err;
  }
});

// ---- get-ready, rep sets, rests ----------------------------------------------------------------------------------------

test('get-ready counts down, then a rep set opens; Done logs the target reps and its seconds and the rest begins', () => {
  const r = started([P(10), W('push-up', 12, { sets: 2 }), REST(30), W('push-up', 12, { set: 2, sets: 2 })],
    { prepSec: 10 });
  assert.equal(r.stats().phase, 'prep');
  assert.equal(r.stats().remainingSec, 10);
  r.run(4);
  assert.equal(r.stats().remainingSec, 6);
  r.run(6);
  let s = r.stats();
  assert.equal(s.phase, 'work');
  assert.equal(s.step.ex, 'push-up');
  assert.equal(s.remainingSec, null, 'a rep set counts up');
  r.run(14.5);
  assert.equal(r.stats().phaseElapsedSec, 14);
  assert.equal(r.rec.completeSet(), true);
  s = r.stats();
  assert.equal(s.phase, 'rest');
  assert.equal(s.remainingSec, 30);
  assert.equal(s.doneSets, 1);
  const [set] = r.rec.sets;
  assert.deepEqual({ ex: set.ex, status: set.status, reps: set.reps, sec: set.sec, t0: set.t0, t1: set.t1, away: set.away },
    { ex: 'push-up', status: 'done', reps: 12, sec: 14, t0: 10, t1: 24, away: false });
  r.run(30);
  assert.equal(r.stats().phase, 'work', 'the rest ends by itself and the next rep set opens');
  assert.equal(r.stats().step.set, 2);
  r.run(10.2);
  assert.equal(r.rec.completeSet({ reps: 9 }), true);
  s = r.stats();
  assert.equal(s.phase, 'complete');
  assert.equal(r.rec.sets[1].reps, 9);
  assert.equal(r.rec.sets[0].rest, 30, 'the rest taken after a set');
  assert.equal(r.rec.sets[0].restPlan, 30);
  assert.equal(r.of('complete').length, 1);
  assert.equal(s.clockSec, 64);
  assert.equal(s.workSec, 24);
  assert.equal(s.restSec, 30);
});

test('a rep set with 0 reps is skipped; per side (Wait for Done): Done on the left goes to the right at once', () => {
  const r = started([W('lunge', 8, { side: 'L' }), W('lunge', 8, { side: 'R' }), REST(20, 'next'), W('squat', 10)]);
  assert.equal(r.stats().step.side, 'L');
  r.run(9.4);
  r.rec.completeSet();
  let s = r.stats();
  assert.equal(s.phase, 'work', 'no switch between rep sides (it plays only when rep sets end on their own)');
  assert.equal(s.step.side, 'R');
  r.run(7.6);
  r.rec.completeSet({ reps: 0 });
  assert.deepEqual(r.rec.sets.map((e) => [e.side, e.status, e.reps]), [['L', 'done', 8], ['R', 'skipped', 0]]);
  s = r.stats();
  assert.equal(s.phase, 'rest');
  assert.equal(s.doneSets, 1);
});

test('a timed set counts down and moves on; a 3 s lead-in unless a rest of 5 s or more came first; Done early logs what was held', () => {
  const r = started([P(0), T('plank', 30), REST(4), T('wall-sit', 20), REST(10), T('hollow', 20)]);
  let s = r.stats();
  assert.equal(s.phase, 'work');
  assert.equal(s.leadInSec, 3, 'no get-ready: a 3-2-1 inside the step');
  assert.equal(s.remainingSec, 30);
  r.run(3);
  s = r.stats();
  assert.equal(s.leadInSec, 0);
  assert.equal(s.remainingSec, 30, 'the set\'s own time begins after the lead-in');
  r.run(30);
  assert.equal(r.stats().phase, 'rest');
  assert.deepEqual(r.rec.sets.map((e) => [e.ex, e.status, e.sec, e.t0, e.t1]), [['plank', 'done', 30, 3, 33]]);
  r.run(4);
  s = r.stats();
  assert.equal(s.leadInSec, 3, 'after a rest under 5 s: a lead-in');
  r.run(3 + 12.3);
  assert.equal(r.rec.completeSet(), true, 'Done early');
  assert.deepEqual(r.rec.sets[1], { ...r.rec.sets[1], status: 'partial', sec: 12 });
  r.run(10);
  s = r.stats();
  assert.equal(s.phase, 'work');
  assert.equal(s.leadInSec, 0, 'after a rest of 5 s or more the rest\'s last 3 s are the 3-2-1');
  assert.equal(s.remainingSec, 20);
  r.run(0.5);
  r.rec.completeSet({ sec: 0 });
  assert.equal(r.rec.sets[2].status, 'skipped', 'Done early at once: nothing held');
});

test('"Move on by itself" off: a timed set waits at 0:00 for Done, and one after a rest waits for Start (with a 3-2-1)', () => {
  const r = started([P(0), T('plank', 20), REST(15), T('plank', 20, { set: 2, sets: 2 })], { autoNext: false });
  r.run(3 + 20);
  let s = r.stats();
  assert.equal(s.phase, 'await');
  assert.equal(s.wait, 'done', '"Time · tap Done"');
  assert.equal(r.rec.sets[0].status, 'done', 'the set ran its full time');
  r.run(7);
  assert.equal(r.stats().phase, 'await', 'it waits');
  assert.equal(r.rec.completeSet(), true);
  assert.equal(r.stats().phase, 'rest');
  r.run(15);
  s = r.stats();
  assert.equal(s.phase, 'await');
  assert.equal(s.wait, 'start');
  assert.equal(s.waitCause, 'autoNext');
  assert.equal(s.remainingSec, 20, 'it shows its full time');
  r.run(5);
  assert.equal(r.rec.sets[0].rest, 7 + 15 + 5, 'waiting counts as rest');
  assert.equal(r.rec.go(), true);
  s = r.stats();
  assert.equal(s.phase, 'work');
  assert.equal(s.leadInSec, 3, 'Start gives a 3-2-1');
  assert.equal(r.rec.go(), false, 'nothing waits now');
  assert.equal(r.rec.sets[0].rest, 27);
});

test('setOptions: "Move on by itself" back on starts a set that only waited for it; prepSec during the get-ready', () => {
  const r = started([P(10), T('plank', 20), REST(15), T('plank', 20, { set: 2, sets: 2 })], { autoNext: false, prepSec: 10 });
  r.run(4);
  assert.equal(r.rec.setOptions({ prepSec: 5 }), true);
  assert.equal(r.stats().remainingSec, 1);
  r.run(1);
  // 2.0 I1: Move on by itself off waits after a rest only — after the get-ready the first timed set starts by itself
  assert.equal(r.stats().phase, 'work', 'after the get-ready the first timed set starts by itself');
  r.run(20);
  assert.equal(r.stats().wait, 'done', 'it waits at 0:00 for Done');
  r.rec.completeSet();
  r.run(15);
  assert.equal(r.stats().phase, 'await', 'after the rest the next timed set waits for Start');
  assert.equal(r.stats().waitCause, 'autoNext');
  assert.equal(r.rec.setOptions({ autoNext: true }), true);
  assert.equal(r.stats().phase, 'work');
  assert.equal(r.stats().leadInSec, 3);
  const r2 = started([P(10), W('a', 5)], { prepSec: 10 });
  r2.run(4);
  r2.rec.setOptions({ prepSec: 0 });
  assert.equal(r2.stats().phase, 'work', 'Get ready turned off ends it now');
});

// ---- rep sets that end on their own ------------------------------------------------------------------------------------

test('Rep sets: End on their own — a 3-2-1, then reps × tempo + 5 s, logging the target reps; per side with a 5 s switch', () => {
  const r = started([P(0), W('row', 10, { side: 'L' }), W('row', 10, { side: 'R' }), REST(30, 'next'), W('curl', 12)],
    { repSets: 'auto' });
  let s = r.stats();
  assert.equal(s.step.auto, true);
  assert.equal(s.leadInSec, 3);
  assert.equal(s.remainingSec, 35, '10 reps × 3 s + 5 s');
  r.run(3 + 35);
  s = r.stats();
  assert.equal(s.phase, 'switch', 'the switch between rep sides plays when they end on their own');
  assert.equal(s.remainingSec, 5);
  r.run(5);
  s = r.stats();
  assert.equal(s.step.side, 'R');
  assert.equal(s.leadInSec, 0, 'a 5 s switch ends in its own 3-2-1');
  r.run(20.4);
  assert.equal(r.rec.completeSet(), true, '"tap to end now"');
  assert.deepEqual(r.rec.sets.map((e) => [e.side, e.status, e.reps, e.sec]), [['L', 'done', 10, 35], ['R', 'done', 10, 20]]);
  r.run(30);
  s = r.stats();
  assert.equal(s.step.ex, 'curl');
  assert.equal(s.remainingSec, 41, '12 × 3 + 5');
});

test('Rep sets can change mid-workout: from the next rep set on (one already running keeps its way)', () => {
  const r = started([W('a', 10), REST(20), W('b', 10), REST(20), W('c', 10)], { repSets: 'tap' });
  assert.equal(r.stats().step.auto, false);
  r.run(5);
  r.rec.setOptions({ repSets: 'auto' });
  assert.equal(r.stats().step.auto, false, 'the open set keeps its way');
  r.run(5);
  r.rec.completeSet();
  r.run(20);
  let s = r.stats();
  assert.equal(s.step.ex, 'b');
  assert.equal(s.step.auto, true);
  assert.equal(s.remainingSec, 35);
  r.run(35);
  assert.equal(r.stats().phase, 'rest', 'it ended on its own');
  r.rec.setOptions({ repSets: 'tap' });
  r.run(20);
  s = r.stats();
  assert.equal(s.step.ex, 'c');
  assert.equal(s.step.auto, false);
  assert.equal(s.remainingSec, null);
});

// ---- rests and ±15 s ----------------------------------------------------------------------------------------------------

test('±15 s on a rest: its time left changes (kept to 0…600 s), −15 with 15 s or less left ends it; Skip ends it', () => {
  const r = started([W('a', 5), REST(60), W('b', 5), REST(20), W('c', 5), REST(590), W('d', 5)]);
  assert.equal(r.rec.addRest(15), false, 'rests only');
  r.run(5);
  r.rec.completeSet();
  r.run(10);
  assert.equal(r.rec.addRest(15), true);
  let s = r.stats();
  assert.equal(s.remainingSec, 65);
  assert.equal(s.phaseSec, 75, 'the ring\'s whole: planned + added');
  r.rec.addRest(-15);
  r.rec.addRest(-15);
  assert.equal(r.stats().remainingSec, 35);
  r.run(25);
  assert.equal(r.stats().remainingSec, 10);
  r.rec.addRest(-15);
  s = r.stats();
  assert.equal(s.phase, 'work', '−15 with 15 s or less left ends the rest');
  assert.equal(s.step.ex, 'b');
  assert.equal(r.rec.sets[0].rest, 35);
  assert.equal(r.rec.sets[0].restPlan, 45, 'the plan follows ±15 s');
  r.run(5);
  r.rec.completeSet();
  r.run(2);
  assert.equal(r.rec.skip(), true, 'Skip rest');
  assert.equal(r.stats().step.ex, 'c');
  r.run(5);
  r.rec.completeSet();
  r.rec.addRest(15);
  assert.equal(r.stats().remainingSec, 600, 'at most 10:00 left');
});

test('active time counts each rest up to its plan + 60 s; waiting counts as rest; pauses never count', () => {
  const r = started([W('a', 5), REST(30), W('b', 5)]);
  r.run(10);
  r.rec.completeSet();
  r.run(30);
  assert.equal(r.stats().phase, 'work');
  // the rider forgets the phone for a while on an open rep set, then a long rest-like wait: model with a hidden spell
  r.rec.setHidden(true);
  r.run(5);
  r.rec.setHidden(false);
  r.run(5);
  r.rec.completeSet();
  let s = r.stats();
  assert.equal(s.clockSec, 50);
  assert.equal(s.workSec, 10 + 10);
  assert.equal(s.activeSec, 50);
  const r2 = started([W('a', 5), REST(30), T('b', 20)]);
  r2.run(10);
  r2.rec.completeSet();
  r2.rec.setHidden(true);
  r2.run(200);   // the rest ends at 30 s; the timed set waits; 170 s of waiting
  r2.rec.setHidden(false);
  s = r2.stats();
  assert.equal(s.phase, 'await');
  assert.equal(s.restSec, 200, 'rest taken: the rest and the wait');
  assert.equal(s.activeSec, 10 + 30 + 60, 'the rest counts up to its plan + 60 s');
  r2.rec.go();
  r2.rec.pause();
  r2.run(100);
  s = r2.stats();
  assert.equal(s.clockSec, 210, 'the clock stops while paused');
  assert.equal(s.pausedSec, 100);
  assert.equal(s.elapsedSec, 310);
  assert.equal(s.activeSec, 100);
});

// ---- Skip and its Undo -------------------------------------------------------------------------------------------------

test('Skip on a work set: logged skipped, its own rest dropped (a round rest stays), Undo within 6 s brings it back as it was', () => {
  const steps = [W('a', 10, { round: 1, rounds: 2 }), REST(15, 'next'), W('b', 10, { round: 1, rounds: 2 }),
    REST(60, 'round'), W('a', 10, { round: 2, rounds: 2 }), REST(15, 'next'), W('b', 10, { round: 2, rounds: 2 })];
  const r = started(steps);
  r.run(4.5);
  assert.equal(r.rec.skip(), true);
  let s = r.stats();
  assert.equal(s.phase, 'work', 'its rest is dropped: straight to the next set');
  assert.equal(s.step.ex, 'b');
  assert.deepEqual(r.rec.sets.map((e) => [e.ex, e.status, e.reps, e.sec]), [['a', 'skipped', 0, 0]]);
  assert.ok(s.undo && s.undo.until === r.now + 6000);
  r.run(3);
  assert.equal(r.rec.undoSkip(), true);
  s = r.stats();
  assert.equal(s.step.ex, 'a');
  assert.equal(s.phaseElapsedSec, 4, 'the set as it was');
  assert.deepEqual(r.rec.sets, []);
  assert.equal(s.undo, null);
  assert.ok(r.of('set').some((p) => p.removed && p.set.ex === 'a'), 'the skipped entry is reported removed');
  r.run(6);
  r.rec.completeSet();
  r.run(15);
  r.run(2);
  r.rec.skip();   // b skipped: the round rest still comes
  s = r.stats();
  assert.equal(s.phase, 'rest');
  assert.equal(s.step.restKind, 'round');
  r.run(7);
  assert.equal(r.rec.undoSkip(), false, 'after 6 s it is too late');
  assert.equal(r.rec.sets.at(-1).status, 'skipped');
});

test('Undo restores a timed set\'s time left with a 3-2-1; another tap ends the Undo', () => {
  const r = started([P(0), T('plank', 40), REST(20), T('plank', 40, { set: 2, sets: 2 })]);
  r.run(3 + 15);
  assert.equal(r.stats().remainingSec, 25);
  r.rec.skip();
  assert.equal(r.stats().phase, 'work', 'its rest dropped: the next plank, after a lead-in');
  r.run(2);
  r.rec.undoSkip();
  let s = r.stats();
  assert.equal(s.step.set, 1);
  assert.equal(s.remainingSec, 25);
  assert.equal(s.leadInSec, 3);
  r.run(3);
  assert.equal(r.stats().remainingSec, 25);
  const cont = startedEvents(r).at(-1);
  assert.equal(cont.cont, true, 'the set goes on (no new start)');
  r.run(25);
  assert.deepEqual(r.rec.sets.map((e) => [e.set, e.status, e.sec, e.t0]), [[1, 'done', 40, 3]]);
  r.run(20);
  r.rec.skip();
  r.rec.back();   // another tap
  assert.equal(r.rec.undoSkip(), false);
  s = r.stats();
  assert.equal(s.undo, null);
});

test('Skip during the get-ready starts now ("Start now"); Skip on a set that waits is a skip too', () => {
  const r = started([P(10), W('a', 5), REST(10), T('b', 20)], { prepSec: 10 });
  r.run(3);
  r.rec.skip();
  assert.equal(r.stats().phase, 'work');
  r.run(5);
  r.rec.completeSet();
  r.rec.setHidden(true);
  r.run(30);
  r.rec.setHidden(false);
  assert.equal(r.stats().phase, 'await');
  r.rec.skip();
  assert.equal(r.stats().phase, 'complete');
  assert.deepEqual(r.rec.sets.map((e) => [e.ex, e.status]), [['a', 'done'], ['b', 'skipped']]);
  assert.equal(r.rec.sets[0].rest, 30, 'the rest before it (10 s, then 20 s waiting) is closed');
});

test('Skip this exercise: its remaining sets in the block (every round), their own rests dropped, the count of sets; Undo', () => {
  const steps = normalizeSteps(expandWorkout(workoutOf([
    { ex: 'a', mode: 'reps', reps: 10, sets: 3, restSec: 30 },
    { ex: 'b', mode: 'reps', reps: 10, sets: 2, restSec: 30, perSide: true },
    { ex: 'c', mode: 'time', sec: 20, sets: 1, restSec: 30 },
  ]), { defaults: { prepSec: 0 } }));
  const r = started(steps);
  r.run(5);
  r.rec.completeSet();
  assert.equal(r.stats().exerciseLeft, 2, 'during the rest: the next sets of the same exercise');
  assert.equal(r.rec.skipExercise(), 2);
  let s = r.stats();
  assert.equal(s.phase, 'rest', 'the rest after the set just done stays');
  r.run(30);
  s = r.stats();
  assert.equal(s.step.ex, 'b');
  assert.equal(s.exerciseLeft, 2, 'a per-side set counts once');
  r.run(3);
  assert.equal(r.rec.skipExercise(), 2);
  s = r.stats();
  assert.equal(s.step.ex, 'c', 'straight on: the skipped sets\' rests are dropped');
  assert.deepEqual(r.rec.sets.map((e) => [e.ex, e.set, e.side, e.status]), [
    ['a', 1, null, 'done'], ['a', 2, null, 'skipped'], ['a', 3, null, 'skipped'],
    ['b', 1, 'L', 'skipped'], ['b', 1, 'R', 'skipped'], ['b', 2, 'L', 'skipped'], ['b', 2, 'R', 'skipped']]);
  assert.equal(r.rec.undoSkip(), true);
  s = r.stats();
  assert.equal(s.step.ex, 'b');
  assert.equal(r.rec.sets.length, 3);
  // while paused (the paused sheet): the position moves on and stays paused
  r.rec.pause();
  assert.equal(r.rec.skipExercise(), 2);
  s = r.stats();
  assert.equal(s.state, 'paused');
  assert.equal(s.step.ex, 'c');
  r.rec.resume();
  assert.equal(r.stats().leadInSec, 3);
});

test('Skip this exercise during a rest (2.0 F3 check): the "what you did" row still edits the set just done', () => {
  const r = started([W('a', 12, { sets: 3 }), REST(30), W('a', 12, { set: 2, sets: 3 }), REST(30),
    W('a', 12, { set: 3, sets: 3 }), REST(30, 'next'), W('b', 10)]);
  r.run(10);
  r.rec.completeSet();
  r.rec.pause();
  assert.equal(r.rec.skipExercise(), 2);
  r.rec.resume();
  assert.equal(r.stats().phase, 'rest');
  assert.deepEqual([r.stats().last.set, r.stats().last.status], [1, 'done'], 'not set 3, skipped ahead of time');
  const fixed = r.rec.fixLast({ reps: 10 });
  assert.deepEqual([fixed.set, fixed.status, fixed.reps], [1, 'done', 10]);
  assert.deepEqual(r.rec.sets.map((e) => [e.set, e.status, e.reps]), [[1, 'done', 10], [2, 'skipped', 0], [3, 'skipped', 0]],
    'the skipped sets stay skipped');
  // during a work step it is that set's row (as Skip): the current set skipped, never a later one
  const r2 = started([W('a', 12, { sets: 2 }), REST(30), W('a', 12, { set: 2, sets: 2 }), REST(30, 'next'), W('b', 10)]);
  r2.run(4);
  r2.rec.skipExercise();
  assert.deepEqual([r2.stats().last.set, r2.stats().last.status], [1, 'skipped']);
  // and a snapshot keeps it so
  const back = StrengthRecorder.restore(JSON.parse(JSON.stringify(r.rec.snapshot())), { now: () => r.now });
  assert.equal(back.stats().last.set, 1);
});

// ---- Back ----------------------------------------------------------------------------------------------------------------

test('Back: a rest → the set just done (logged again, its rest again); a work set → the previous one; disabled on the first set', () => {
  const r = started([W('a', 10, { sets: 2 }), REST(30), W('a', 10, { set: 2, sets: 2 }), REST(20, 'next'), W('b', 8)]);
  assert.equal(r.stats().canBack, false);
  assert.equal(r.rec.back(), false, 'the first set');
  r.run(8);
  r.rec.completeSet();
  r.run(5);
  assert.equal(r.stats().canBack, true);
  assert.equal(r.rec.back(), true);
  let s = r.stats();
  assert.equal(s.phase, 'work');
  assert.equal(s.step.set, 1);
  assert.equal(s.phaseElapsedSec, 0, 'redone from the start');
  assert.deepEqual(r.rec.sets, [], 'the entry is gone until Done logs it again');
  r.run(9);
  r.rec.completeSet();
  s = r.stats();
  assert.equal(s.phase, 'rest');
  assert.equal(s.remainingSec, 30, 'its rest comes again');
  r.run(30);
  r.run(4);
  r.rec.back();
  s = r.stats();
  assert.equal(s.step.set, 1, 'from a work set: the previous set');
  assert.equal(r.rec.sets.length, 0);
});

test('Back in a timed set more than 3 s in restarts it (a 3-2-1 first); 3 s in or less goes to the previous set', () => {
  const r = started([W('a', 5), REST(10, 'next'), T('plank', 30)]);
  r.run(5);
  r.rec.completeSet();
  r.run(10 + 2);
  assert.equal(r.stats().remainingSec, 28);
  r.rec.back();
  assert.equal(r.stats().step.ex, 'a', '2 s in: the previous set');
  r.run(5);
  r.rec.completeSet();
  r.run(10 + 8);
  r.rec.back();
  const s = r.stats();
  assert.equal(s.step.ex, 'plank');
  assert.equal(s.remainingSec, 30);
  assert.equal(s.leadInSec, 3);
  // waiting after its time ("Move on by itself" off): Back redoes it
  const r2 = started([P(0), T('plank', 10)], { autoNext: false });
  r2.run(13);
  assert.equal(r2.stats().wait, 'done');
  r2.rec.back();
  assert.equal(r2.stats().phase, 'work');
  assert.deepEqual(r2.rec.sets, []);
});

// ---- pause ---------------------------------------------------------------------------------------------------------------

test('Pause freezes the clock and the step; Resume goes on (a timed set gets a 3-2-1 and keeps its time)', () => {
  const r = started([P(0), T('plank', 30), REST(20), W('a', 5)]);
  r.run(3 + 10.5);
  assert.equal(r.rec.pause(), true);
  assert.equal(r.rec.pause(), false);
  r.run(40);
  let s = r.stats();
  assert.equal(s.state, 'paused');
  assert.equal(s.reason, 'manual');
  assert.equal(s.remainingSec, 20, 'frozen');
  assert.equal(s.clockSec, 13);
  assert.equal(s.pausedSec, 40);
  assert.equal(r.rec.completeSet(), false, 'no Done while paused');
  assert.equal(r.rec.resume(), true);
  assert.equal(r.rec.resume(), false);
  s = r.stats();
  assert.equal(s.leadInSec, 3);
  r.run(3 + 20);
  assert.deepEqual(r.rec.sets.map((e) => [e.status, e.sec, e.t0]), [['done', 30, 3]]);
  r.run(5);
  r.rec.pause();
  r.run(5);
  r.rec.resume();
  s = r.stats();
  assert.equal(s.phase, 'rest');
  assert.equal(s.leadInSec, 0);
  assert.equal(s.remainingSec, 15, 'a rest goes on');
  const states = r.of('state').map((p) => `${p.prev}>${p.state}:${p.reason}`);
  assert.deepEqual(states, ['idle>running:start', 'running>paused:manual', 'paused>running:manual',
    'running>paused:manual', 'paused>running:manual']);
});

// ---- the rep idle rule and the 60-minute rule ------------------------------------------------------------------------

test('rep idle: 300 s on an open rep set without a tap pauses the workout (\'idle\') and the set counts 120 s', () => {
  const r = started([W('a', 10), REST(30), W('b', 10)]);
  r.run(299);
  assert.equal(r.stats().state, 'running');
  r.run(1);
  let s = r.stats();
  assert.equal(s.state, 'paused');
  assert.equal(s.reason, 'idle');
  assert.equal(s.phaseElapsedSec, 300);
  assert.equal(s.workSec, 120, 'the set counts 120 s of work');
  assert.equal(s.activeSec, 120, 'the 180 s left out are not active time either');
  assert.equal(r.of('idle').length, 1);
  r.rec.resume();
  r.run(10);
  r.rec.completeSet();
  assert.equal(r.rec.sets[0].sec, 130);
  // a resume is a tap: the next 300 s start from it
  r.run(30);
  r.run(200);
  r.rec.pause();
  r.rec.resume();
  r.run(299);
  assert.equal(r.stats().state, 'running');
  r.run(1);
  s = r.stats();
  assert.equal(s.state, 'paused');
  assert.equal(r.rec.sets.length, 1);
});

test('300 s waiting in \'await\' pauses the workout too, so a forgotten workout still ends by the 60-minute rule', () => {
  const r = started([W('a', 5), REST(30), T('b', 30)]);
  r.run(5);
  r.rec.completeSet();
  r.rec.setHidden(true);
  r.run(30 + 299);
  let s = r.stats();
  assert.equal(s.state, 'running');
  assert.equal(s.phase, 'await');
  r.run(1);
  s = r.stats();
  assert.equal(s.state, 'paused');
  assert.equal(s.reason, 'idle');
  assert.equal(r.of('idle')[0].phase, 'await');
  r.run(3600);
  assert.deepEqual(r.of('long-pause').map((p) => p.sec), [600, 3600]);
  r.rec.setHidden(false);
  const done = r.rec.finish({ autoFinished: true });
  assert.equal(done.record.autoFinished, true);
  assert.equal(done.record.endedAt, r.rec.startedAt + (5 + 30 + 300) * 1000, 'saved as it was when it paused');
  assert.equal(r.of('state').at(-1).reason, 'auto-finish');
});

test('the 60-minute auto-finish: \'long-pause\' at 600 s and 3600 s (once each), a frozen page catches it up; the trailing pause is not saved', () => {
  const r = started([W('a', 5), REST(30), W('b', 5)]);
  r.run(20.5);
  r.rec.completeSet();
  r.run(9.6);
  r.rec.pause();
  r.run(599);
  assert.equal(r.of('long-pause').length, 0);
  r.run(1);
  assert.deepEqual(r.of('long-pause'), [{ sec: 600, at: r.rec.startedAt + 30_000 + 600_000 }]);
  r.wait(3_100_000);   // frozen: no tick at all
  r.rec.tick();
  assert.deepEqual(r.of('long-pause').map((p) => p.sec), [600, 3600]);
  r.run(600);
  assert.equal(r.of('long-pause').length, 2, 'once each');
  const result = r.rec.finish({ autoFinished: true });
  const { record } = result;
  assert.equal(record.endedAt, r.rec.startedAt + 30_000, 'endedAt = the pause\'s start');
  assert.equal(result.run.pausedSec, 0, 'the trailing pause is not part of the workout');
  assert.equal(result.run.clockSec, 30);
  assert.equal(record.autoFinished, true);
  assert.equal(r.rec.state, 'finished');
});

// ---- the away rule -------------------------------------------------------------------------------------------------------

test('away during a rest: the rest runs on, the next rep set waits, and starts from the return (its time counted from there)', () => {
  const r = started([W('a', 10), REST(30), W('b', 10), REST(30), W('c', 10)]);
  r.run(10);
  r.rec.completeSet();
  r.run(5);
  r.rec.setHidden(true);
  r.run(60);
  let s = r.stats();
  assert.equal(s.phase, 'await', 'nothing starts while hidden');
  assert.equal(s.hidden, true);
  assert.equal(startedEvents(r).filter((p) => p.hidden).length, 0);
  r.rec.setHidden(false);
  s = r.stats();
  assert.equal(s.phase, 'work');
  assert.equal(s.step.ex, 'b');
  assert.equal(s.phaseElapsedSec, 0, 'its time counted from the return');
  const away = r.of('away');
  assert.equal(away.length, 1);
  assert.deepEqual({ ...away[0], at: undefined }, { gapSec: 60, hidden: true, restsDone: 1, setsEnded: 0, waiting: false,
    at: undefined });
  assert.deepEqual(s.away, { gapSec: 60, waiting: false, setsEnded: 0, restsDone: 1, at: r.now });
  assert.equal(startedEvents(r).at(-1).by, 'return');
  r.run(12);
  r.rec.completeSet();
  assert.equal(r.stats().away, null, 'the waiting screen\'s info goes with the next tap');
  assert.equal(r.rec.sets[0].rest, 65, 'the rest and the wait');
});

test('away during a rest before a timed set: it waits for Start after the return (a 3-2-1 on Start)', () => {
  const r = started([W('a', 10), REST(30), T('plank', 30)]);
  r.run(10);
  r.rec.completeSet();
  r.rec.setHidden(true);
  r.run(100);
  r.rec.setHidden(false);
  let s = r.stats();
  assert.equal(s.phase, 'await');
  assert.equal(s.wait, 'start');
  assert.equal(s.waitCause, 'away');
  assert.equal(s.away.waiting, true);
  r.run(20);
  assert.equal(r.stats().phase, 'await', 'it waits for the rider');
  r.rec.go();
  s = r.stats();
  assert.equal(s.leadInSec, 3);
  r.run(33);
  assert.deepEqual(r.rec.sets.map((e) => [e.ex, e.status, e.away]), [['a', 'done', false], ['plank', 'done', false]]);
});

test('away during a timed set: it ends at its planned end, logged with its planned time and away: true; the next set waits', () => {
  const r = started([P(0), T('plank', 30), REST(20), T('plank', 30, { set: 2, sets: 2 })]);
  r.run(3 + 5);
  r.rec.setHidden(true);
  r.run(120);
  let s = r.stats();
  assert.equal(s.phase, 'await');
  assert.deepEqual(r.rec.sets.map((e) => [e.sec, e.status, e.away, e.t0, e.t1]), [[30, 'done', true, 3, 33]]);
  r.rec.setHidden(false);
  const away = r.of('away')[0];
  assert.equal(away.setsEnded, 1);
  assert.equal(away.restsDone, 1);
  assert.equal(away.waiting, true);
  s = r.stats();
  assert.equal(s.last.away, true, 'the waiting screen shows its "what you did" row');
  assert.deepEqual(r.rec.fixLast({ sec: 18 }), { ...r.rec.sets[0], sec: 18, status: 'partial', away: true });
  assert.equal(r.stats().phase, 'await', 'fixing it is not a Start');
});

test('away during a lead-in, or with "Move on by itself" off: nothing new starts, a running timed set still ends', () => {
  const r = started([W('a', 5), T('plank', 30)]);
  r.run(5);
  r.rec.completeSet();
  assert.equal(r.stats().leadInSec, 3);
  r.run(1);
  r.rec.setHidden(true);
  r.run(10);
  let s = r.stats();
  assert.equal(s.phase, 'await', 'the lead-in ended while away: the set waits');
  assert.equal(s.waitCause, 'away');
  const r2 = started([P(0), T('plank', 20), REST(10), T('plank', 20, { set: 2, sets: 2 })], { autoNext: false });
  r2.run(5);
  r2.rec.setHidden(true);
  r2.run(60);
  s = r2.stats();
  assert.equal(r2.rec.sets[0].away, true);
  assert.equal(r2.rec.sets[0].status, 'done');
  assert.equal(s.phase, 'await');
  assert.equal(s.wait, 'start', 'it did not stop at "Time · tap Done" while away: the rest ran on');
});

test('the away rule holds for every way into a set: Back, Done in a lead-in, Undo, Resume while hidden all leave it waiting', () => {
  const r = started([W('a', 5), REST(20), T('plank', 30)]);
  r.run(5);
  r.rec.completeSet();
  r.rec.setHidden(true);
  assert.equal(r.rec.back(), true);
  let s = r.stats();
  assert.equal(s.phase, 'await', 'Back while hidden: the set waits');
  assert.equal(s.waitCause, 'away');
  r.rec.setHidden(false);
  assert.equal(r.stats().phase, 'work', 'a rep set waiting for Done starts on the return');
  r.run(5);
  r.rec.completeSet();
  r.run(20);
  assert.equal(r.stats().leadInSec, 0);
  // Done during a lead-in while hidden
  const r2 = started([W('a', 5), T('plank', 30)]);
  r2.run(5);
  r2.rec.completeSet();
  assert.equal(r2.stats().leadInSec, 3);
  r2.rec.setHidden(true);
  r2.rec.completeSet();
  s = r2.stats();
  assert.equal(s.phase, 'await');
  // Resume while hidden in a timed set
  const r3 = started([P(0), T('plank', 30)]);
  r3.run(8);
  r3.rec.pause();
  r3.rec.setHidden(true);
  r3.rec.resume();
  s = r3.stats();
  assert.equal(s.phase, 'await');
  assert.equal(r3.of('step').filter((p) => p.started && p.hidden).length, 0);
});

test('Resume after "Move on by itself" came back on starts a set that waited for it; a complete workout cannot pause', () => {
  const r = started([P(0), T('plank', 10), REST(10), T('plank', 10, { set: 2, sets: 2 })], { autoNext: false });
  r.run(13);
  r.rec.completeSet();
  r.run(10);
  assert.equal(r.stats().waitCause, 'autoNext');
  r.rec.pause();
  r.rec.setOptions({ autoNext: true });
  assert.equal(r.stats().phase, 'await', 'not while paused');
  r.rec.resume();
  assert.equal(r.stats().phase, 'work');
  assert.equal(r.stats().leadInSec, 3);
  r.run(13);
  assert.equal(r.stats().phase, 'complete');
  assert.equal(r.rec.pause(), false, 'nothing to pause');
  r.run(30);
  assert.equal(r.stats().clockSec, 36, 'the clock stopped with the last set');
  const { record } = r.rec.finish();
  assert.equal(record.endedAt, r.rec.startedAt + 36_000, 'it ended when it was complete (3 + 10, 10 rest, 3 + 10)');
  // Back, or an Undo, from the end: complete again later, and it ends then
  const r2 = started([W('a', 5), REST(10), W('b', 5)]);
  r2.run(5);
  r2.rec.completeSet();
  r2.run(10 + 5);
  r2.rec.skip();
  assert.equal(r2.stats().phase, 'complete');
  r2.run(2);
  assert.equal(r2.rec.undoSkip(), true);
  r2.run(4);
  r2.rec.completeSet();
  assert.equal(r2.stats().phase, 'complete');
  r2.run(1);
  r2.rec.back();
  assert.equal(r2.stats().step.ex, 'b');
  r2.run(6);
  r2.rec.completeSet();
  r2.run(20);
  const done = r2.rec.finish();
  assert.equal(done.record.endedAt, r2.rec.startedAt + (5 + 10 + 5 + 2 + 4 + 1 + 6) * 1000);
  assert.deepEqual(done.record.strength.sets.map((e) => [e.ex, e.status, e.sec]), [['a', 'done', 5], ['b', 'done', 6]]);
});

test('time adds up when the end comes during a pause or Back leaves it (2.0 F3 check): clock + paused = elapsed', () => {
  const total = (s) => s.clockSec + s.pausedSec;
  // Skip this exercise on the paused sheet skips the last one: complete while paused
  const r = started([W('a', 10), REST(20, 'next'), W('b', 10, { sets: 2 }), REST(20), W('b', 10, { set: 2, sets: 2 })]);
  r.run(10);
  r.rec.completeSet();
  r.run(25);
  r.rec.pause();
  r.run(40);
  assert.equal(r.rec.skipExercise(), 2);
  let s = r.stats();
  assert.equal(s.phase, 'complete');
  assert.equal(s.state, 'paused');
  assert.equal(total(s), s.elapsedSec, 'the pause up to the end is part of the workout');
  r.run(30);
  s = r.stats();
  assert.equal(s.pausedSec, 40, 'not the pause after the end');
  assert.equal(total(s), s.elapsedSec);
  const saved = r.rec.finish();
  assert.equal(saved.run.pausedSec, 40);
  assert.equal(saved.run.clockSec + saved.run.pausedSec, saved.run.elapsedSec, 'the saved record adds up too');
  // the same, resumed before the save
  const r2 = started([W('a', 10), REST(20, 'next'), W('b', 10)]);
  r2.run(10);
  r2.rec.completeSet();
  r2.run(25);
  r2.rec.pause();
  r2.run(12);
  r2.rec.skipExercise();
  assert.equal(r2.stats().phase, 'complete');
  r2.run(8);
  r2.rec.resume();
  s = r2.stats();
  assert.equal(s.pausedSec, 12, 'paused from 35 s to the end at 47 s');
  assert.equal(total(s), s.elapsedSec);
  // Back (or an Undo) from the end: the time the clock stood still since then counts as paused
  const r3 = started([W('a', 5), REST(10), W('b', 5)]);
  r3.run(5);
  r3.rec.completeSet();
  r3.run(15);
  r3.rec.skip();
  assert.equal(r3.stats().phase, 'complete');
  r3.run(4);
  r3.rec.undoSkip();
  s = r3.stats();
  assert.equal(s.pausedSec, 4);
  assert.equal(total(s), s.elapsedSec);
  r3.run(3);
  r3.rec.completeSet();
  r3.run(9);
  r3.rec.back();
  s = r3.stats();
  assert.equal(s.pausedSec, 13);
  assert.equal(total(s), s.elapsedSec);
  r3.run(6);
  r3.rec.completeSet();
  const done = r3.rec.finish();
  assert.equal(done.run.clockSec + done.run.pausedSec, done.run.elapsedSec);
  // a workout restored complete: the pause after its end is not part of it
  const r4 = started([W('a', 5)]);
  r4.run(5);
  r4.rec.completeSet();
  r4.run(20);
  const rec = StrengthRecorder.restore(JSON.parse(JSON.stringify(r4.rec.snapshot())), { now: () => r4.now + 60_000,
    summarize: () => ({}) });
  rec.resume();
  assert.equal(rec.stats().pausedSec, 0);
  assert.equal(rec.finish().record.endedAt, r4.rec.startedAt + 5000);
});

test('a rep set already open stays open while away; the rep idle rule applies', () => {
  const r = started([W('a', 10), REST(30), W('b', 10)]);
  r.run(20);
  r.rec.setHidden(true);
  r.run(400);
  r.rec.setHidden(false);
  const s = r.stats();
  assert.equal(s.state, 'paused');
  assert.equal(s.reason, 'idle');
  assert.equal(s.phase, 'work');
  assert.equal(s.workSec, 120);
  assert.equal(r.of('away')[0].waiting, false);
});

test('setHidden(true) first processes the seconds before it as visible; setHidden(false) first processes them as hidden', () => {
  // the rest ends 0.6 s before hiding, but the last tick was 1.2 s earlier: the set still starts (it ended visible)
  const r = started([W('a', 10), REST(10), W('b', 10)]);
  r.run(10);
  r.rec.completeSet();
  r.run(8.8);
  r.wait(1800);
  r.rec.setHidden(true);
  assert.equal(r.stats().phase, 'work', 'the second that ended before the page hid was processed visible');
  // the other way round: frozen through the rest's end, nothing ticked; the return processes it hidden
  const r2 = started([W('a', 10), REST(10), W('b', 10)]);
  r2.run(10);
  r2.rec.completeSet();
  r2.rec.setHidden(true);
  r2.wait(30_000);
  r2.rec.setHidden(false);
  const s = r2.stats();
  assert.equal(s.phase, 'work');
  assert.equal(startedEvents(r2).at(-1).by, 'return');
  assert.equal(sec(r2, startedEvents(r2).at(-1).at), 40, 'it started from the return, not at the rest\'s end');
});

test('the three hidden regimes give the same sets, state and events, and no work step starts while hidden', () => {
  const workout = workoutOf([
    { ex: 'push-up', mode: 'reps', reps: 10, sets: 3, restSec: 45 },
    { ex: 'plank', mode: 'time', sec: 30, sets: 2, restSec: 20 },
    { ex: 'side-plank', mode: 'time', sec: 15, sets: 1, restSec: 15, perSide: true },
    { ex: 'reverse-lunge', mode: 'reps', reps: 8, sets: 2, restSec: 30, perSide: true },
  ], { rounds: 2, roundRestSec: 60 });
  // a rest ends while away (50–140), a plank ends while away (262–292), a rep set left open idles into a pause (420–900)
  const hidden = (regime) => [{ from: 50, to: 140, regime }, { from: 262, to: 292, regime },
    { from: 420, to: 900, regime }];
  const runs = [['throttled', 80], ['strap', 80], ['frozen', 80], ['throttled', 0]].map(([regime, jitterMs], k) => {
    const r = rig({ workout, defaults: { prepSec: 10 } });
    r.rec.start();
    r.run(1200, { jitterMs, rand: rng(k + 1), rider: makeRider({ repSec: 14 }), hidden: hidden(regime),
      strap: regime === 'strap' ? { bpm: 118 } : null });
    return { regime, r, sets: r.rec.sets, log: eventLog(r.events), stats: r.stats() };
  });
  const pick = (s) => ({ state: s.state, phase: s.phase, index: s.index, reason: s.reason, clockSec: s.clockSec,
    workSec: s.workSec, restSec: s.restSec, activeSec: s.activeSec, pausedSec: s.pausedSec, doneSets: s.doneSets,
    wait: s.wait });
  for (const x of runs.slice(1)) {
    assert.deepEqual(x.sets, runs[0].sets, `${x.regime}: the same sets`);
    assert.deepEqual(pick(x.stats), pick(runs[0].stats), `${x.regime}: the same state`);
    assert.ok(isDeepStrictEqual(x.log, runs[0].log), `${x.regime}: the same events`);
  }
  for (const x of runs) {
    const starts = x.r.of('step').filter((p) => p.started);
    assert.ok(starts.length > 5);
    assert.equal(starts.filter((p) => p.hidden).length, 0, `${x.regime}: no work step started while hidden`);
    for (const h of hidden(x.regime)) {
      const from = x.r.rec.startedAt + h.from * 1000;
      const to = x.r.rec.startedAt + h.to * 1000;
      assert.equal(starts.filter((p) => p.by === 'auto' && p.at > from && p.at <= to).length, 0, x.regime);
    }
  }
  assert.ok(runs[0].r.of('idle').length >= 1, 'the last, long spell ends in an idle pause (the rider resumes it)');
  assert.ok(runs[0].r.of('away').every((p) => p.hidden), 'one report per spell');
  assert.deepEqual(runs[0].r.of('away').map((p) => [p.gapSec, p.restsDone, p.setsEnded, p.waiting]),
    [[90, 1, 0, false], [30, 0, 1, false], [480, 0, 0, false]]);
  assert.deepEqual(runs[0].sets.filter((e) => e.away).map((e) => [e.ex, e.sec, e.status]), [['plank', 30, 'done']],
    'the plank that ended while away');
  const lunge = runs[0].sets.find((e) => e.ex === 'reverse-lunge');
  assert.equal(lunge.sec, 120, 'the open set idled into a pause and counts 120 s (the rider taps Done once he resumes)');
  // the strap's readings were kept while hidden (and only there do they differ)
  const strap = runs[1].r.rec.finish();
  assert.ok(strap.streams.t.length > 300);
  assert.ok(strap.streams.hr.every((v) => v === 118));
  assert.equal(runs[0].r.rec.finish().streams, null, 'no strap, no streams');
});

test('a visible stall: a rest that ends while the page is stuck leaves the next set waiting (the late rule); \'away\' says so', () => {
  const r = started([W('a', 10), REST(10), T('plank', 30), REST(10), W('b', 10)]);
  r.run(10);
  r.rec.completeSet();
  r.run(5);
  r.wait(12_000);   // stuck: no tick for 12 s; the rest ended 7 s ago
  r.rec.tick();
  let s = r.stats();
  assert.equal(s.phase, 'await', 'not started on a second processed more than 2.5 s late');
  assert.equal(s.waitCause, 'away');
  const away = r.of('away')[0];
  assert.equal(away.hidden, false);
  assert.equal(away.restsDone, 1);
  assert.equal(away.waiting, true);
  assert.equal(away.gapSec, 12);
  r.rec.go();
  r.run(33);
  r.run(5);
  r.wait(9000);   // a rep set after a stall starts on the first second the rider can see
  r.rec.tick();
  s = r.stats();
  assert.equal(s.phase, 'work');
  assert.equal(s.step.ex, 'b');
  assert.equal(startedEvents(r).at(-1).by, 'return');
  // small hiccups (≤ 2.5 s) change nothing
  const r2 = started([W('a', 10), REST(10), W('b', 10)]);
  r2.run(10);
  r2.rec.completeSet();
  r2.run(9);
  r2.wait(2400);
  r2.rec.tick();
  assert.equal(startedEvents(r2).at(-1).by, 'auto');
  assert.equal(r2.of('away').length, 0);
});

test('catch-up: a throttled page gets every second exactly once (the clock equals the wall time running)', () => {
  const r = started([W('a', 10), REST(45), W('b', 10), REST(45), W('c', 10)]);
  r.run(10);
  r.rec.completeSet();
  r.rec.setHidden(true);
  r.run(40, { hidden: [{ from: 0, to: 40, regime: 'throttled' }], jitterMs: 400, rand: rng(9) });
  assert.equal(r.stats().clockSec, 50);
  assert.equal(r.stats().remainingSec, 5);
  r.rec.setHidden(false);
  r.wait(3700);
  r.rec.tick();
  assert.equal(r.stats().clockSec, 53);
  const n = r.rec.tick(r.now + 0.4);
  assert.equal(n, 0, 'nothing twice');
});

// ---- what you did --------------------------------------------------------------------------------------------------------

test('fixLast: reps, 0 or done: false = skipped, seconds of a timed set, and a weight or band carried to the later sets', () => {
  const steps = [W('row', 12, { sets: 3, kg: 8 }), REST(30), W('row', 12, { set: 2, sets: 3, kg: 8 }), REST(30),
    W('row', 12, { set: 3, sets: 3, kg: 8 }), REST(20, 'next'), T('plank', 30), REST(20, 'next'), W('row', 12, { kg: 8 })];
  const r = started(steps);
  assert.equal(r.rec.fixLast({ reps: 5 }), null, 'nothing logged yet');
  r.run(10);
  r.rec.completeSet();
  assert.equal(r.rec.fixLast({ reps: 10 }).reps, 10);
  assert.equal(r.rec.fixLast({ reps: 0 }).status, 'skipped');
  assert.equal(r.rec.fixLast({ done: true }).reps, 12, 'done again: the target');
  assert.equal(r.rec.fixLast({ done: false }).status, 'skipped');
  assert.equal(r.rec.fixLast({ reps: 250 }).reps, 200, 'kept to 0…200');
  const fixed = r.rec.fixLast({ reps: 12, kg: 10 });
  assert.equal(fixed.kg, 10);
  assert.equal(fixed.status, 'done');
  assert.equal(r.stats().next.target.kg, 10, 'the next sets of that exercise carry it');
  assert.ok(r.of('set').at(-1).fixed);
  r.run(30 + 10);
  r.rec.completeSet({ band: { level: 3, colour: 'red' } });
  assert.deepEqual(r.stats().next.target.band, { level: 3, colour: 'red' });
  assert.deepEqual(r.rec.steps.at(-1).target, { reps: 12, sec: null, kg: 10, band: { level: 3, colour: 'red' } },
    'every later set of that exercise in this workout');
  r.run(30 + 10);
  r.rec.completeSet();
  r.run(20 + 30);
  assert.equal(r.rec.fixLast({ sec: 25 }).status, 'partial');
  assert.equal(r.rec.fixLast({ sec: 35 }).status, 'done');
  assert.equal(r.rec.fixLast({ sec: 0 }).status, 'skipped');
});

// ---- finish, discard -----------------------------------------------------------------------------------------------------

test('finish: null with no done set (the workout goes on); the record of PLAN §3.1; an open set is not logged', () => {
  const r = started([W('a', 10), REST(30), W('b', 10), REST(30), W('c', 10)], {},
    { profile: { weightKg: 75, maxHr: 180 } });
  r.run(5);
  r.rec.skip();
  assert.equal(r.rec.finish(), null, '"Nothing to save yet"');
  assert.equal(r.rec.state, 'running');
  r.run(10);
  r.rec.completeSet();
  r.run(30 + 7);
  const result = r.rec.finish();
  const { record } = result;
  assert.deepEqual(Object.keys(record).sort(), ['achievements', 'autoFinished', 'combo', 'device', 'endedAt', 'goal', 'id',
    'kind', 'laps', 'name', 'notes', 'plan', 'rpe', 'schema', 'source', 'sources', 'startedAt', 'strength', 'summary']);
  assert.equal(record.id, `s${T0}`);
  assert.equal(record.kind, 'strength');
  assert.equal(record.schema, 3);
  assert.equal(record.name, null);
  assert.equal(record.source, 'timer');
  assert.deepEqual(record.sources, { hr: null, kcal: 'met' });
  assert.equal(record.endedAt, T0 + 52_000);
  assert.equal(record.strength.v, 1);
  assert.deepEqual(record.strength.sets.map((e) => [e.ex, e.status]), [['a', 'skipped'], ['b', 'done']],
    'the open set c is not logged');
  assert.equal(record.strength.sets[1].rest, 30);
  assert.equal(record.goal, null);
  assert.equal(record.combo, null);
  assert.deepEqual(record.achievements, []);
  assert.equal(result.streams, null);
  assert.equal(result.snapshot.kind, 'momentum-strength');
  assert.deepEqual(r.summaries[0].steps.length, 6, 'summarizeStrength gets the run: steps, sets, totals');
  // 2.0 I1: the open set is not logged, but its 7 s counted are work, as the player showed them (live = saved)
  assert.equal(r.summaries[0].workSec, 10 + 7);
  assert.equal(r.summaries[0].openWorkSec, 7);
  assert.equal(r.summaries[0].clockSec, 52);
  assert.equal(record.summary.workSec, 17);
  assert.equal(record.strength.totals.workSec, 17);
  assert.equal(r.rec.state, 'finished');
  assert.equal(r.rec.snapshot(), null);
  assert.equal(r.rec.finish(), null);
  assert.equal(r.rec.load(workoutOf([{ ex: 'x', mode: 'reps', reps: 5 }])), true, 'a new workout can load');
});

test('finish: a summary that fails (or gives nothing) falls back to the engine\'s totals', () => {
  for (const summarize of [() => { throw new Error('boom'); }, () => null]) {
    const r = started([W('a', 10), REST(30), W('b', 10)], {}, { summarize });
    r.run(8);
    r.rec.completeSet({ reps: 9 });
    r.run(30 + 6);
    r.rec.completeSet();
    const err = console.error;
    console.error = () => {};
    let result;
    try {
      result = r.rec.finish();
    } finally {
      console.error = err;
    }
    assert.deepEqual(result.record.summary, {
      elapsedSec: 44, movingSec: 44, pausedSec: 0, workSec: 14, restSec: 30, sets: 2, reps: 19, volumeKg: null,
      kcal: null, avgHr: null, maxHr: null, hrCoverage: null, hrZoneSecs: null, load: null, loadSource: null,
      weightKg: null, profileMaxHr: null, distanceM: null });
  }
});

test('a pair of dumbbells stays a pair (2.0 F3 check): the step views, the sets and a restore keep target.pair', () => {
  const pairW = (set) => ({ ...W('row', 10, { set, sets: 2, kg: 8 }), target: { reps: 10, sec: null, kg: 8, band: null,
    pair: true } });
  const steps = [pairW(1), REST(30), pairW(2), REST(20, 'next'), W('squat', 10)];
  assert.equal(normalizeSteps(steps)[1].target.pair, true);
  assert.equal('pair' in normalizeSteps(steps)[5].target, false, 'only when the expansion says so');
  const r = started(steps);
  assert.equal(r.stats().step.target.pair, true, 'the player shows "2 × 8 kg" (fmtLoad with pair)');
  r.run(10);
  r.rec.completeSet({ kg: 10 });
  assert.deepEqual(r.rec.sets[0].target, { reps: 10, sec: null, kg: 8, band: null, pair: true });
  assert.deepEqual(r.stats().next.target, { reps: 10, sec: null, kg: 10, band: null, pair: true },
    'a changed weight carries on, still a pair');
  const back = StrengthRecorder.restore(JSON.parse(JSON.stringify(r.rec.snapshot())), { now: () => r.now });
  assert.equal(back.stats().next.target.pair, true);
  assert.equal(back.sets[0].target.pair, true);
});

test('record.sources.kcal follows the summary\'s kcalSource when it gives one (2.0 F3 check)', () => {
  const kcalOf = (summary, strap) => {
    const r = started([W('a', 10)], {}, { summarize: () => summary });
    if (strap) r.run(10, { strap: { bpm: 120 } });
    else r.run(10);
    r.rec.completeSet();
    return r.rec.finish().record.sources;
  };
  assert.deepEqual(kcalOf({ kcal: 40, avgHr: 120, kcalSource: 'met' }, true), { hr: 'strap', kcal: 'met' },
    'a strap with too little coverage: the summary used MET');
  assert.deepEqual(kcalOf({ kcal: 40, avgHr: 120, kcalSource: 'hr' }, true), { hr: 'strap', kcal: 'hr' });
  assert.deepEqual(kcalOf({ kcal: 40, avgHr: 120 }, true), { hr: 'strap', kcal: 'hr' }, 'no word from the summary');
  assert.deepEqual(kcalOf({ kcal: 40, kcalSource: 'met' }, false), { hr: null, kcal: 'met' });
  assert.deepEqual(kcalOf({ kcal: null, kcalSource: null }, false), { hr: null, kcal: 'met' });
});

test('discard: idle, the snapshot before it is returned and loads back (Undo)', () => {
  const r = started([W('a', 10), REST(30), W('b', 10)]);
  r.run(10);
  r.rec.completeSet();
  r.run(12);
  const snap = r.rec.discard();
  assert.equal(r.rec.state, 'idle');
  assert.equal(r.rec.discard(), null);
  assert.equal(r.of('state').at(-1).reason, 'discard');
  assert.equal(r.rec.loadSnapshot(JSON.parse(JSON.stringify(snap)), { now: r.now }), true);
  const s = r.stats();
  assert.equal(s.state, 'paused');
  assert.equal(s.reason, 'restore');
  assert.equal(s.remainingSec, 18);
  assert.equal(r.rec.sets.length, 1);
});

// ---- snapshot and restore ------------------------------------------------------------------------------------------------

test('snapshot: JSON-safe, the fields of PLAN §3.9; null when no workout runs', () => {
  const r = rig({ steps: [W('a', 10)] });
  assert.equal(r.rec.snapshot(), null, 'loaded, not started');
  r.rec.start();
  r.run(3);
  const snap = r.rec.snapshot();
  assert.deepEqual(JSON.parse(JSON.stringify(snap)), snap);
  for (const k of ['kind', 'v', 'savedAt', 'startedAt', 'workout', 'steps', 'index', 'phase', 'phaseElapsedSec',
    'remainingSec', 'clockSec', 'cursorSec', 'hidden', 'awaySince', 'pausedAt', 'pauseReason', 'pausedSec', 'sets', 'hr',
    'autoNext', 'repSets']) assert.ok(k in snap, k);
  assert.equal(snap.cursorSec, 3);
  assert.equal(snap.clockSec, 3);
  r.rec.setHidden(true);
  assert.equal(r.rec.snapshot().hidden, true);
  assert.equal(r.rec.snapshot().awaySince, r.now);
});

test('restore: always paused (\'restore\'); a rest keeps its time left, a timed set is redone, an open rep set stays open', () => {
  const steps = [W('a', 10), REST(60), T('plank', 30), REST(20), W('b', 10)];
  // a rest
  let r = started(steps);
  r.run(10);
  r.rec.completeSet();
  r.run(25);
  let snap = JSON.parse(JSON.stringify(r.rec.snapshot()));
  let rec = StrengthRecorder.restore(snap, { now: () => r.now + 120_000, expand: () => steps });
  let s = rec.stats();
  assert.equal(s.state, 'paused');
  assert.equal(s.reason, 'restore');
  assert.equal(s.phase, 'rest');
  assert.equal(s.remainingSec, 35);
  assert.deepEqual(rec.sets, r.rec.sets);
  // a timed set
  r = started(steps);
  r.run(10);
  r.rec.completeSet();
  r.run(60 + 12);
  snap = JSON.parse(JSON.stringify(r.rec.snapshot()));
  rec = StrengthRecorder.restore(snap, { now: () => r.now });
  s = rec.stats();
  assert.equal(s.phase, 'await');
  assert.equal(s.wait, 'start');
  assert.equal(s.waitCause, 'restore');
  assert.equal(s.remainingSec, 30, 'its full time');
  // an open rep set
  r = started(steps);
  r.run(7);
  snap = JSON.parse(JSON.stringify(r.rec.snapshot()));
  rec = StrengthRecorder.restore(snap, { now: () => r.now });
  s = rec.stats();
  assert.equal(s.phase, 'work');
  assert.equal(s.phaseElapsedSec, 7);
  assert.equal(s.step.ex, 'a');
});

test('restore then resume: the gap is part of the pause, the pause clock restarts, and the workout goes on as it would have', () => {
  const steps = normalizeSteps(expandWorkout(workoutOf([{ ex: 'a', mode: 'reps', reps: 10, sets: 2, restSec: 45 },
    { ex: 'b', mode: 'time', sec: 30, sets: 2, restSec: 20 }]), { defaults: { prepSec: 10 } }));
  // reference: paused at 40 s for 300 s, then resumed
  const ref = started(steps, { prepSec: 10 });
  const rider = makeRider({ repSec: 12 });
  ref.run(40, { rider });
  ref.rec.pause();
  ref.run(300);
  ref.rec.resume();
  ref.run(200, { rider });
  // crash at 40 s, reopened 300 s later
  const a = started(steps, { prepSec: 10 });
  a.run(40, { rider: makeRider({ repSec: 12 }) });
  const snap = JSON.parse(JSON.stringify(a.rec.snapshot()));
  const clock = { now: a.now + 300_000 };
  const b = StrengthRecorder.restore(snap, { now: () => clock.now, expand: () => steps });
  const events = [];
  b.on('long-pause', (p) => events.push(p));
  b.resume();
  const br = { rec: b, clock, events: [], of: () => [] };
  drive(br, 200, { rider: makeRider({ repSec: 12 }) });
  assert.deepEqual(b.sets, ref.rec.sets);
  const pick = (s) => ({ phase: s.phase, index: s.index, clockSec: s.clockSec, pausedSec: s.pausedSec, workSec: s.workSec,
    elapsedSec: s.elapsedSec, remainingSec: s.remainingSec });
  assert.deepEqual(pick(b.stats()), pick(ref.stats()));
  // Save at once instead: the trailing pause (the gap) is not saved
  const c = StrengthRecorder.restore(snap, { now: () => a.now + 300_000, expand: () => steps,
    summarize: () => ({}) });
  const saved = c.finish();
  assert.equal(saved.record.endedAt, a.rec.startedAt + 40_000);
  // the pause clock restarts at the restore
  const d = StrengthRecorder.restore(snap, { now: () => clock.now });
  const marks = [];
  d.on('long-pause', (p) => marks.push(p.sec));
  d.tick(clock.now + 599_000);
  assert.deepEqual(marks, []);
  d.tick(clock.now + 600_000);
  assert.deepEqual(marks, [600]);
  assert.deepEqual(events, []);
});

test('restore refuses what is not a usable snapshot', () => {
  const r = started([W('a', 10), REST(30), W('b', 10)]);
  r.run(5);
  const good = JSON.parse(JSON.stringify(r.rec.snapshot()));
  const bad = [null, 'x', {}, { ...good, kind: 'momentum-ride' }, { ...good, v: 2 }, { ...good, startedAt: 'x' },
    { ...good, steps: [] }, { ...good, steps: [{ kind: 'rest', sec: 10 }] }, { ...good, index: 99 },
    { ...good, phase: 'nap' }, { ...good, phase: 'rest' }];
  for (const snap of bad) assert.equal(StrengthRecorder.restore(snap), null, JSON.stringify(snap)?.slice(0, 60));
  const rec = new StrengthRecorder();
  assert.equal(rec.loadSnapshot(undefined), false);
  assert.equal(rec.state, 'idle');
  // junk inside a good snapshot is cleaned, not trusted
  const dirty = { ...good, sets: [{ i: 1, status: 'weird', reps: -3, sec: 'x' }, { i: 0, ex: 'nope' }, null],
    dropped: [-1, 99, 'x'], time: { clockSec: -5 } };
  const ok = StrengthRecorder.restore(dirty);
  assert.ok(ok);
  assert.deepEqual(ok.sets.map((e) => [e.i, e.status, e.reps, e.sec]), [[1, 'done', null, 0]]);
  assertClean(assert, ok.stats());
});

// ---- heart rate ----------------------------------------------------------------------------------------------------------

test('heart rate: gated 30–240 bpm, 1 Hz on the session clock (not while paused), shown with its zone, stale after 5 s', () => {
  const r = started([W('a', 10), REST(30), W('b', 10)], {}, { profile: { maxHr: 180 } });
  for (const bpm of [20, 250, NaN, 'x']) r.rec.ingestHr(bpm, r.now);
  assert.equal(r.stats().hr, null);
  r.run(10, { strap: { bpm: 150 } });
  assert.deepEqual(r.stats().hr, { bpm: 150, zone: 4 }, '150 of 180 = 83 %: zone 4');
  r.rec.pause();
  r.run(10, { strap: { bpm: 150 } });
  r.rec.resume();
  r.run(5);
  assert.ok(r.stats().hr, 'a reading 5 s old is still shown');
  r.run(1);
  assert.equal(r.stats().hr, null, 'older than 5 s');
  r.rec.completeSet();
  const { streams, record } = r.rec.finish();
  assert.equal(record.sources.hr, 'strap');
  // seconds 1–9 (the first reading came at 1 s), then the last reading of the pause serves 5 s more: 10–14
  assert.deepEqual(streams.t, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14], 'session-clock seconds: no pause in it');
  assert.ok(streams.hr.every((v) => v === 150));
});

// ---- stats -----------------------------------------------------------------------------------------------------------------

test('stats: clean in every phase, the header numbers (exercise n of m, time left, planned work done)', () => {
  const workout = workoutOf([
    { ex: 'a', mode: 'reps', reps: 10, sets: 2, restSec: 30 },
    { ex: 'b', mode: 'time', sec: 20, sets: 1, restSec: 15, perSide: true },
    { ex: 'c', mode: 'reps', reps: 5, sets: 1, restSec: 0 },
  ]);
  const r = rig({ workout, defaults: { prepSec: 10 } });
  assertClean(assert, r.stats());
  // get-ready, a (10 reps × 3 s), its set rest, a again, the rest before b, b left, the switch, b right, the rest, c
  assert.equal(r.stats().leftSec, 10 + 30 + 30 + 30 + 30 + 20 + 5 + 20 + 15 + 15);
  r.rec.start();
  const seen = new Set();
  let lastLeft = Infinity;
  const check = (rec, s) => {
    assertClean(assert, s);
    seen.add(s.phase);
    assert.ok(s.leftSec <= lastLeft + 3, 'time left only grows by a lead-in');
    lastLeft = s.leftSec;
    assert.ok(s.doneWorkSec <= s.plannedWorkSec);
    assert.equal(s.exCount, 3);
  };
  const rider = makeRider({ repSec: 8 });
  r.run(200, { rider: (rec, s) => { check(rec, s); rider(rec, s); } });
  assert.deepEqual([...seen].sort(), ['complete', 'prep', 'rest', 'switch', 'work']);
  const s = r.stats();
  assert.equal(s.plannedWorkSec, 30 + 30 + 20 + 20 + 15);
  assert.equal(s.doneWorkSec, s.plannedWorkSec);
  assert.equal(s.workCount, 5);
  assert.equal(s.doneSets, 5);
  assert.equal(s.leftSec, 0);
  r.rec.back();
  assert.equal(r.stats().exNo, 3);
});

// ---- the property test ----------------------------------------------------------------------------------------------------

/** A random scenario: a workout, options, a rider, hidden spells and visible stalls. */
function scenario(seed) {
  const rand = rng(seed);
  const pick = (list) => list[Math.floor(rand() * list.length)];
  const int = (lo, hi) => lo + Math.floor(rand() * (hi - lo + 1));
  const blocks = [];
  for (let b = 0; b < int(1, 2); b += 1) {
    const items = [];
    for (let k = 0; k < int(1, 4); k += 1) {
      const mode = rand() < 0.5 ? 'reps' : 'time';
      items.push({ ex: `x${b}${k}`, mode, reps: int(3, 15), sec: pick([5, 10, 20, 30, 45]), sets: int(1, 3),
        restSec: pick([0, 3, 10, 20, 45]), perSide: rand() < 0.25 });
    }
    blocks.push({ kind: 'main', rounds: int(1, 3), roundRestSec: pick([0, 15, 60]), items });
  }
  const defaults = { prepSec: pick([0, 5, 10]), autoNext: rand() < 0.75, repSets: rand() < 0.3 ? 'auto' : 'tap' };
  const rider = { repSec: int(3, 20), awaitSec: int(1, 6), doneSec: int(1, 4), resumeSec: int(1, 5),
    earlySec: rand() < 0.2 ? int(2, 8) : null };
  const spells = [];
  let t = int(5, 60);
  for (let k = 0; k < int(1, 3); k += 1) {
    const len = pick([2, 8, 30, 90, 200, 420]);
    spells.push({ from: t, to: t + len });
    t += len + int(10, 120);
  }
  const stalls = [];
  for (let k = 0; k < int(0, 2); k += 1) {
    const from = int(5, 400) + 0.37;
    if (spells.some((h) => from + 10 > h.from && from < h.to + 2)) continue;
    stalls.push({ from, to: from + pick([3.6, 5, 8]) });
  }
  return { workout: { id: 'st-prop', blocks }, defaults, rider, spells, stalls, total: t + 200 };
}

test('property (200 seeds): random jitter and random hidden spells in all three regimes give the same sets and state; nothing starts while away', () => {
  const pickStats = (s) => ({ state: s.state, phase: s.phase, index: s.index, reason: s.reason, wait: s.wait,
    clockSec: s.clockSec, workSec: s.workSec, restSec: s.restSec, activeSec: s.activeSec, pausedSec: s.pausedSec,
    doneSets: s.doneSets, elapsedSec: s.elapsedSec });
  for (let seed = 1; seed <= 200; seed += 1) {
    const sc = scenario(seed);
    const variants = [['throttled', 90], ['strap', 120], ['frozen', 60], ['throttled', 0]];
    const runs = variants.map(([regime, jitterMs], k) => {
      const r = rig({ workout: sc.workout, defaults: sc.defaults });
      r.rec.start();
      r.run(sc.total, { jitterMs, rand: rng(seed * 7 + k), rider: makeRider(sc.rider), stalls: sc.stalls,
        hidden: sc.spells.map((h) => ({ ...h, regime })), strap: regime === 'strap' ? { bpm: 101 } : null });
      return { regime, r, sets: r.rec.sets, stats: r.stats(), log: eventLog(r.events) };
    });
    const base = runs[0];
    for (const x of runs.slice(1)) {
      assert.deepEqual(x.sets, base.sets, `seed ${seed}, ${x.regime}: sets`);
      assert.deepEqual(pickStats(x.stats), pickStats(base.stats), `seed ${seed}, ${x.regime}: state`);
      assert.ok(isDeepStrictEqual(x.log, base.log), `seed ${seed}, ${x.regime}: events`);
    }
    const { r, stats } = base;
    assertClean(assert, stats);
    const at0 = r.rec.startedAt;
    const starts = r.of('step').filter((p) => p.started);
    for (const p of starts) {
      assert.equal(p.hidden, false, `seed ${seed}: a start while hidden`);
      if (p.by !== 'auto') continue;
      for (const h of sc.spells) {
        assert.ok(!(p.at > at0 + h.from * 1000 && p.at <= at0 + h.to * 1000), `seed ${seed}: started by itself while away`);
      }
      for (const st of sc.stalls) {
        assert.ok(!(p.at > at0 + st.from * 1000 && p.at <= at0 + st.to * 1000 - 2500), `seed ${seed}: started late`);
      }
    }
    assert.ok(stats.workSec <= stats.activeSec && stats.activeSec <= stats.clockSec, `seed ${seed}: work ≤ active ≤ clock`);
    assert.ok(stats.clockSec + stats.pausedSec <= sc.total + 1, `seed ${seed}: the clock never runs ahead`);
    for (const e of base.sets) {
      if (e.mode === 'time' && e.status !== 'skipped') assert.ok(e.sec <= e.target.sec, `seed ${seed}: a timed set ran over`);
      if (e.away) assert.notEqual(e.status, 'skipped', `seed ${seed}: an away set ran`);
    }
  }
});

// ---- with the real expansion (F2's strength.expandSteps; skipped while it is the S0 stub) -------------------------------

const sample = {
  id: 'st-sample', name: null, note: '', lang: 'en', source: 'library', intensity: 'steady', exercises: [],
  blocks: [{ kind: 'main', format: 'circuit', rounds: 2, roundRestSec: 60, items: [
    { ex: 'push-up', mode: 'reps', reps: 10, sec: null, sets: 1, restSec: 15, load: null, perSide: false },
    { ex: 'plank', mode: 'time', reps: null, sec: 30, sets: 1, restSec: 15, load: null, perSide: false },
    { ex: 'reverse-lunge', mode: 'reps', reps: 8, sec: null, sets: 1, restSec: 15, load: null, perSide: true },
  ] }],
};
const stub = expandSteps(sample, { defaults: { prepSec: 10, autoNext: true, repSets: 'tap' } }).length === 0;

test('with strength.expandSteps: the engine plays the real queue to the end, one entry per work step', { skip: stub
  ? 'strength.expandSteps is still the S0 stub (F2 merges before F3)' : false }, () => {
  for (const repSets of ['tap', 'auto']) {
    const rec = new StrengthRecorder({ now: () => clock.now });
    const clock = { now: T0 };
    assert.equal(rec.load(sample, { defaults: { prepSec: 10, autoNext: true, repSets } }), true);
    rec.start();
    const r = { rec, clock, events: [], of: () => [] };
    drive(r, 600, { rider: makeRider({ repSec: 10 }) });
    assert.equal(rec.stats().phase, 'complete', repSets);
    const work = rec.steps.filter((s) => s.kind === 'work');
    assert.equal(rec.sets.length, work.length);
    assert.ok(rec.sets.every((e) => e.status === 'done'));
    assertClean(assert, rec.stats());
  }
});

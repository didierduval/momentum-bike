// 1.3 guided workouts — the live engine (js/ride/workout-run.js and its recorder hooks; UX §7.24, ARCHITECTURE §10
// D20): the lap plan of a workout, the run (steps on moving time, done, the lap after the end), and the recorder
// following a workout goal — resolved against the usual level at the start, a step's knob level set at its start
// (a manual −/+ wins until the next step), pauses holding the step, the laps of the steps, the end, a restored ride
// continuing where it was.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as W from '../js/core/workouts.js';
import { WORKOUT_RUN_RULES, advanceRun, createRun, runView, workoutLapStarts } from '../js/ride/workout-run.js';
import { RideRecorder } from '../js/ride/recorder.js';
import { t } from '../js/ui/strings.js';
import { rig, assertClean } from './recorder-rig.mjs';

const lib = (id) => W.libraryWorkout(id, t);
const st = (kind, sec, extra = {}) => ({ kind, sec, level: null, offset: null, cadence: null, ...extra });

/** 3 minutes: a 1-minute warm-up, a 1-minute block of 20 / 10 s intervals, a 1-minute cool-down (offsets). */
const SHORT = Object.freeze({
  id: 'w-short', name: 'Short test', note: '', intensity: 'hard', source: 'custom', steps: [
    st('warmup', 60, { offset: -2, cadence: [80, 90] }),
    st('work', 20, { offset: 3, cadence: [100, 110] }),
    st('rest', 10, { offset: -1 }),
    st('work', 20, { offset: 3, cadence: [100, 110] }),
    st('rest', 10, { offset: -1 }),
    st('cooldown', 60, { offset: -2, cadence: [70, 80] }),
  ],
});

const workoutRig = (workout = SHORT, settings = {}) => rig({ settings: { goals: { ride: W.workoutGoal(workout) }, ...settings } });
const PEDAL = { cadence: 85 };
const STOP = { cadence: 0 };

// ---- the lap plan --------------------------------------------------------------------------------------------------

test('workoutLapStarts: a lap per step of 60 s or more; short steps share one; a short run joins the next lap', () => {
  assert.deepEqual(workoutLapStarts(SHORT), [1, 5], 'the 20 / 10 s block (60 s) is one lap');
  const pyramid = lib('pyramid');
  assert.deepEqual(workoutLapStarts(pyramid), Array.from({ length: 14 }, (_, i) => i + 1), 'every step ≥ 60 s');
  const tabata = lib('tabata');
  assert.deepEqual(workoutLapStarts(tabata), [1, 17, 18, 34], 'warm-up · block · rest · block · cool-down');
  const sprints = lib('sprints');
  assert.deepEqual(workoutLapStarts(sprints), [1, 3, 5, 7, 9, 11, 13, 15, 17], 'each 15 s sprint shares its rest\'s lap');
  assert.deepEqual(workoutLapStarts({ steps: [st('work', 20), st('rest', 20), st('work', 300)] }), [],
    'a short run at the start joins lap 1 with the step after it');
  assert.deepEqual(workoutLapStarts({ steps: [st('work', 300), st('rest', 20), st('work', 15)] }), [],
    'a short run at the end joins the lap before it');
  assert.deepEqual(workoutLapStarts({ steps: [st('work', 30), st('rest', 30), st('work', 30)] }), [],
    'a workout of short steps only: one lap');
  assert.deepEqual(workoutLapStarts(null), []);
  assert.equal(WORKOUT_RUN_RULES.lapSec, 60);
});

test('every library workout: the laps table reads as the workout (no lap shorter than a minute)', () => {
  for (const id of W.LIBRARY_IDS) {
    const w = lib(id);
    const starts = [0, ...workoutLapStarts(w), w.steps.length];
    for (let k = 0; k + 1 < starts.length; k += 1) {
      const sec = w.steps.slice(starts[k], starts[k + 1]).reduce((a, s) => a + s.sec, 0);
      assert.ok(sec >= 60, `${id}: lap ${k + 1} is ${sec} s`);
    }
  }
});

// ---- the run -------------------------------------------------------------------------------------------------------

test('run: steps follow moving seconds only; a step change says whether it starts a lap; done; the after-lap', () => {
  const w = W.resolveWorkout(SHORT, { base: 8 });
  const run = createRun(w);
  assert.deepEqual([run.index, run.done, run.moving], [0, false, 0]);
  const seen = [];
  for (let s = 1; s <= 59; s += 1) assert.deepEqual(advanceRun(run, true), { step: null, lap: false, done: false, split: false });
  assert.deepEqual(advanceRun(run, false), { step: null, lap: false, done: false, split: false }, 'a still second');
  assert.equal(run.moving, 59);
  let ev = advanceRun(run, true);
  assert.deepEqual(ev, { step: 1, lap: true, done: false, split: false }, 'second 60 ends the warm-up');
  for (let s = 0; s < 119; s += 1) {
    ev = advanceRun(run, true);
    if (ev.step !== null) seen.push([ev.step, ev.lap]);
  }
  assert.deepEqual(seen, [[2, false], [3, false], [4, false], [5, true]]);
  ev = advanceRun(run, true);
  assert.deepEqual(ev, { step: null, lap: false, done: true, split: false }, 'second 180: done');
  assert.equal(runView(run).done, true);
  for (let s = 1; s < 60; s += 1) assert.equal(advanceRun(run, true).split, false);
  assert.equal(advanceRun(run, true).split, true, 'a minute past the end');
  assert.equal(advanceRun(run, true).split, false, 'once');
  assert.equal(advanceRun(null, true).step, null);
});

test('runView: step, countdown and next on the run\'s moving time; a restored run starts where it was', () => {
  const w = W.resolveWorkout(SHORT, { base: 8 });
  const v0 = runView(createRun(w));
  assert.equal(v0.index, 0);
  assert.equal(v0.count, 6);
  assert.equal(v0.remainingSec, 60);
  assert.equal(v0.step.level, 6);
  assert.equal(v0.next.kind, 'work');
  assert.equal(v0.totalSec, 180);
  const mid = createRun(w, { moving: 75 });
  assert.deepEqual([mid.index, runView(mid).remainingSec, runView(mid).sec], [1, 5, 75]);
  const past = createRun(w, { moving: 250 });
  assert.deepEqual([past.done, past.after, past.split, runView(past).sec], [true, 70, true, 180]);
  assert.equal(createRun(w, { moving: 200 }).split, false);
  assert.equal(runView(null), null);
  assertClean(assert, runView(createRun(w, { moving: 90 })));
});

// ---- the recorder --------------------------------------------------------------------------------------------------

test('recorder: a workout ride resolves its workout against the usual level and starts the first step', () => {
  const r = workoutRig(SHORT, { bike: { level: 8 } });
  r.run(2, PEDAL);
  assert.equal(r.rec.state, 'riding');
  const steps = r.of('workout-step');
  assert.equal(steps.length, 1);
  assert.deepEqual([steps[0].index, steps[0].count, steps[0].step.kind, steps[0].step.level, steps[0].next.kind],
    [0, 6, 'warmup', 6, 'work']);
  assert.equal(r.rec.level, 6, 'the knob level the estimate uses is the warm-up\'s');
  const goal = r.rec.goal;
  assert.ok(goal.workout.steps.every((s) => s.offset === null && Number.isInteger(s.level)), 'stored resolved');
  assert.deepEqual(goal.workout.steps.map((s) => s.level), [6, 11, 7, 11, 7, 6]);
  const types = r.types();
  assert.ok(types.indexOf('workout-step') > types.indexOf('state'), 'after the riding state');
  const view = r.rec.stats().workout;
  assert.equal(view.index, 0);
  assert.equal(view.remainingSec, 58);
  assert.equal(view.name, 'Short test');
  assertClean(assert, view);
});

test('recorder: each step starts on moving time, sets its level and closes its lap', () => {
  const r = workoutRig(SHORT, { ride: { autoLapMin: 5 } });
  r.run(60, PEDAL);
  assert.equal(r.rec.stats().movingSec, 60);
  let steps = r.of('workout-step');
  assert.deepEqual(steps.map((s) => s.index), [0, 1]);
  assert.equal(r.rec.level, 11, 'the work step\'s level');
  assert.equal(r.rec.laps.length, 2, 'the warm-up is lap 1');
  const lap1 = r.of('lap')[0];
  assert.equal(lap1.workout, true);
  assert.equal(lap1.stats.movingSec, 60);
  r.run(60, PEDAL);
  steps = r.of('workout-step');
  assert.deepEqual(steps.map((s) => s.index), [0, 1, 2, 3, 4, 5]);
  assert.equal(r.rec.laps.length, 3, 'the 20 / 10 s block is one lap');
  assert.equal(r.rec.level, 6);
  const levels = r.rec.streams.resistance;
  assert.equal(levels[60], 11, 'the first second of the work step uses its level');
  assert.equal(levels[59], 6, 'the last warm-up second keeps the warm-up level');
  assert.equal(levels[80], 7, 'the rest step');
  r.run(30, PEDAL);
  assert.equal(r.rec.laps.length, 3, 'no 5-minute mark yet');
  assert.deepEqual(r.rec.laps.map((l) => l.trigger ?? null), [null, 'step', 'step']);
});

test('recorder: a manual −/+ wins until the next step', () => {
  const r = workoutRig();
  r.run(62, PEDAL);
  assert.equal(r.rec.level, 11);
  r.rec.setLevel(9);
  r.run(10, PEDAL);
  assert.equal(r.rec.level, 9, 'the step does not fight the rider');
  assert.equal(r.rec.streams.resistance.at(-1), 9);
  r.run(10, PEDAL);   // second 82: the rest step started at 80
  assert.equal(r.rec.level, 7, 'the next step sets its own level');
});

test('recorder: a pause holds the step and its countdown; pedalling on continues it', () => {
  const r = workoutRig();
  r.run(70, PEDAL);
  const before = r.rec.stats().workout;
  assert.deepEqual([before.index, before.remainingSec], [1, 10]);
  r.run(20, STOP);
  assert.equal(r.rec.state, 'paused');
  const paused = r.rec.stats().workout;
  assert.deepEqual([paused.index, paused.remainingSec], [1, 10], 'stopped seconds are not workout time');
  r.run(5, PEDAL);
  assert.equal(r.rec.state, 'riding');
  const after = r.rec.stats().workout;
  assert.deepEqual([after.index, after.remainingSec], [1, 5], 'two back-filled seconds and three more');
  r.rec.pause('manual');
  r.run(15, PEDAL);
  assert.equal(r.rec.stats().workout.remainingSec, 5, 'a manual pause holds it too');
});

test('recorder: the end fires workout-done; the ride goes on; a minute later the rest is a lap of its own', () => {
  const r = workoutRig();
  r.run(180, PEDAL);
  const done = r.of('workout-done');
  assert.equal(done.length, 1);
  assert.deepEqual([done[0].count, done[0].totalSec], [6, 180]);
  assert.equal(r.rec.stats().workout.done, true);
  assert.equal(r.rec.stats().goal.done, true);
  assert.equal(r.rec.state, 'riding', 'the ride goes on as a free ride');
  assert.equal(r.rec.laps.length, 3);
  r.run(30, PEDAL);
  assert.equal(r.rec.laps.length, 3, 'a short tail stays in the cool-down lap');
  r.run(30, PEDAL);
  assert.equal(r.rec.laps.length, 4);
  const lastLap = r.rec.laps[2];
  assert.equal(lastLap.endIdx, 180, 'the cool-down lap ends where the workout ended');
  assert.equal(r.rec.laps[3].startIdx, 180);
  assert.equal(r.rec.lapStats()[3].movingSec, 60);
  r.run(5, PEDAL);
  assert.equal(r.of('workout-done').length, 1, 'once');
  const { ride } = r.rec.finish();
  assert.deepEqual(ride.laps.map((l) => l.summary.movingSec), [60, 60, 60, 65]);
  assert.equal(ride.goal.type, 'workout');
  assert.equal(ride.name, 'Short test');
  assert.ok(ride.achievements.length === 0, 'achievements are the app\'s');
});

test('recorder: a ride finished soon after the end keeps the tail in the cool-down lap', () => {
  const r = workoutRig();
  r.run(185, PEDAL);
  r.run(5, STOP);
  const { ride } = r.rec.finish();
  assert.deepEqual(ride.laps.map((l) => l.summary.movingSec), [60, 60, 65]);
});

test('recorder: a restored ride continues in its step, with its level, without starting the step again', () => {
  const r = workoutRig();
  r.run(70, PEDAL);
  r.rec.setLevel(10);                                   // the rider's own choice for this work step
  r.run(2, PEDAL);
  const snap = JSON.parse(JSON.stringify(r.rec.snapshot()));
  const events = [];
  const rec2 = RideRecorder.restore(snap, { now: () => r.clock.now, getSettings: r.getSettings });
  for (const type of ['workout-step', 'workout-done', 'lap']) rec2.on(type, (p) => events.push({ type, p }));
  rec2.setCapabilities({ cadence: true, power: true, speed: true, heartRate: true }, { name: 'Toputure TEB6', protocol: 'ftms' });
  rec2.setBikeConnected(true);
  const v = rec2.stats().workout;
  assert.deepEqual([v.index, v.remainingSec, rec2.level], [1, 8, 10], 'step, countdown and the rider\'s level kept');
  assert.equal(events.length, 0, 'nothing replayed');
  rec2.resume();
  const clock = r.clock;
  for (let k = 0; k < 4 * 20; k += 1) {
    clock.now += 250;
    if (clock.now % 1000 === 500) rec2.ingest({ source: 'bike', at: clock.now, cadence: 85 });
    rec2.tick();
  }
  const steps = events.filter((e) => e.type === 'workout-step').map((e) => e.p.index);
  assert.deepEqual(steps, [2, 3], 'the next steps start at their moving time (80 s, 90 s)');
  assert.ok(rec2.stats().movingSec >= 90 && rec2.stats().movingSec < 100);
  assert.equal(rec2.level, 11);
  assert.equal(rec2.goal.workout.steps[1].level, 11, 'the restored goal is the resolved workout');
});

test('recorder: a ride restored past the end of its workout knows it ended (and when)', () => {
  const r = workoutRig();
  r.run(190, PEDAL);
  const snap = JSON.parse(JSON.stringify(r.rec.snapshot()));
  const rec2 = RideRecorder.restore(snap, { now: () => r.clock.now, getSettings: r.getSettings });
  const v = rec2.stats().workout;
  assert.equal(v.done, true);
  assert.equal(v.afterSec, 10);
  const events = [];
  rec2.on('lap', (p) => events.push(p));
  rec2.on('workout-done', (p) => events.push(p));
  rec2.setCapabilities({ cadence: true, power: true }, null);
  rec2.setBikeConnected(true);
  rec2.resume();
  const clock = r.clock;
  for (let k = 0; k < 4 * 52; k += 1) {
    clock.now += 250;
    if (clock.now % 1000 === 500) rec2.ingest({ source: 'bike', at: clock.now, cadence: 85 });
    rec2.tick();
  }
  assert.equal(events.length, 1, 'no second "done"; the after-lap once');
  assert.equal(events[0].workout, true);
  assert.equal(rec2.laps.at(-1).startIdx, 180, 'the after-lap starts at the end of the workout');
});

test('recorder: a workout chosen while paused follows the moving time so far; another goal ends it', () => {
  const r = rig();
  r.run(70, PEDAL);
  r.rec.pause('manual');
  assert.equal(r.rec.setGoal(W.workoutGoal(SHORT)), true);
  const steps = r.of('workout-step');
  assert.deepEqual(steps.map((s) => s.index), [1], 'its current step starts now');
  assert.equal(r.rec.level, 11);
  assert.equal(r.rec.stats().workout.remainingSec, 10);
  r.rec.setGoal(W.workoutGoal(SHORT));
  assert.equal(r.of('workout-step').length, 1, 'the same workout again: nothing restarts');
  r.rec.setGoal({ type: 'time', value: 1800 });
  assert.equal(r.rec.stats().workout, null, 'the workout ends');
  r.rec.resume();
  r.run(20, PEDAL);
  assert.equal(r.of('workout-step').length, 1);
});

test('recorder: a 24-level bike keeps the levels above 16 through a snapshot (cleanGoal)', () => {
  const r = workoutRig(lib('hill-repeats'), { bike: { levels: 24, level: 20 } });
  r.run(2, PEDAL);
  assert.equal(r.rec.goal.workout.steps[1].level, 24, 'hill +4 on 20 → 24');
  const snap = JSON.parse(JSON.stringify(r.rec.snapshot()));
  const rec2 = RideRecorder.restore(snap, { now: () => r.clock.now, getSettings: r.getSettings });
  assert.equal(rec2.goal.workout.steps[1].level, 24);
});

test('recorder: a workout goal\'s value is always its workout\'s length, so the ring and the steps end together', () => {
  const r = rig();
  r.rec.setGoal({ type: 'workout', value: 30, zone: null, workout: SHORT });
  assert.equal(r.rec.goal.value, 180, 'a wrong value is replaced by the workout\'s 3 minutes');
  r.rec.setGoal({ type: 'workout', zone: null, workout: SHORT });
  assert.equal(r.rec.goal.value, 180, 'a missing value too');
  r.run(40, PEDAL);
  const st = r.rec.stats();
  assert.equal(st.goal.done, false, 'not reached at 40 s of a 3-minute workout');
  assert.ok(Math.abs(st.goal.pct - (st.workout.sec / 180) * 100) < 1e-9, 'the ring is the workout\'s share');
  r.run(141, PEDAL);
  assert.deepEqual([r.rec.stats().goal.done, r.rec.stats().workout.done], [true, true], 'both at the end');
});

test('recorder: free and zone rides have no workout (stats().workout null, no events)', () => {
  const r = rig({ settings: { goals: { ride: { type: 'time', value: 1800 } } } });
  r.run(70, PEDAL);
  assert.equal(r.rec.stats().workout, null);
  assert.equal(r.of('workout-step').length, 0);
  assert.equal(rig().rec.stats().workout, null, 'idle');
});

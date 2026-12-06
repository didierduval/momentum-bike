// 2.14.2 a saved bike workout keeps its own laps (Workout.lap { km, min }): kept by validateWorkout, the editor's draft
// and a shared link; a ride of that workout uses them unless the ride has its own (Ride home); else the setting.
// Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as W from '../js/core/workouts.js';
import { draftOf, isDirty, toWorkout } from '../js/core/workout-draft.js';
import { bikeEnvelope, sharedBikeWorkout } from '../js/core/share-model.js';
import { baseLapRule, nextLapRule } from '../js/core/lap-rule.js';
import { makeSettings, rig } from './recorder-rig.mjs';

const FAST = { cadence: 85, speed: 36 };   // 10 m per second
const steps = [{ kind: 'work', sec: 1800, level: 8, offset: null, cadence: null }];
const MINE = Object.freeze({ id: 'my-laps1', name: 'Endurance', note: '', intensity: 'steady', source: 'custom', steps,
  lap: { km: 2, min: 0 } });

test('workout: its laps are kept and cleaned; none stays none', () => {
  assert.deepEqual(W.validateWorkout(MINE).lap, { km: 2, min: 0 });
  assert.deepEqual(W.validateWorkout({ ...MINE, lap: { km: 2, min: 5 } }).lap, { km: 2, min: 0 });
  assert.equal(Object.hasOwn(W.validateWorkout({ ...MINE, lap: undefined }), 'lap'), false);
  assert.equal(Object.hasOwn(W.validateWorkout({ ...MINE, lap: 'x' }), 'lap'), false);
  assert.deepEqual(W.workoutGoal(W.validateWorkout(MINE)).workout.lap, { km: 2, min: 0 }, 'a goal of it carries them');
});

test('editor: the draft keeps the laps, a change makes it dirty, Save stores them, removing them drops them', () => {
  const d = draftOf(MINE, { base: 8, levels: 16 });
  assert.deepEqual(d.lap, { km: 2, min: 0 });
  const start = structuredClone(d);
  assert.equal(isDirty(d, start), false);
  d.lap = { km: 0, min: 10 };
  assert.equal(isDirty(d, start), true);
  assert.deepEqual(toWorkout(d, { id: MINE.id, levels: 16 }).lap, { km: 0, min: 10 });
  delete d.lap;
  assert.equal(Object.hasOwn(toWorkout(d, { id: MINE.id, levels: 16 }), 'lap'), false);
});

test('sharing: a shared workout brings its laps', () => {
  const env = bikeEnvelope(MINE, { appVersion: '2.14.2' });
  assert.deepEqual(env.d.lp, [2, 0]);
  const got = sharedBikeWorkout({ lib: null, d: env.d }, { custom: [], now: Date.UTC(2026, 11, 6) });
  assert.deepEqual(got.lap, { km: 2, min: 0 });
  assert.equal(Object.hasOwn(bikeEnvelope({ ...MINE, lap: undefined }).d, 'lp'), false);
});

test('order: the ride\'s own laps › the workout\'s › the setting', () => {
  const goal = W.workoutGoal(W.validateWorkout(MINE));
  const s = makeSettings({ ride: { autoLapKm: 5 } });
  assert.deepEqual(nextLapRule(s, goal), { km: 2, min: 0, own: false, from: 'workout' });
  assert.deepEqual(nextLapRule(makeSettings({ ride: { autoLapKm: 5, lapNext: { min: 3 } } }), goal),
    { km: 0, min: 3, own: true, from: 'ride' });
  assert.deepEqual(baseLapRule(s, goal), { rule: { km: 2, min: 0 }, kind: 'workout' });
  assert.deepEqual(baseLapRule(s, null), { rule: { km: 5, min: 0 }, kind: 'setting' });
});

test('recorder: a ride of the workout laps every 2 km (not the 5 km setting); the ride\'s own still wins', () => {
  const goal = W.workoutGoal(W.validateWorkout(MINE));
  const a = rig({ settings: { goals: { ride: goal }, ride: { autoLapKm: 5 } } });
  a.run(450, FAST);
  assert.deepEqual(a.of('lap').map((l) => l.endIdx), [200, 400]);
  assert.deepEqual(a.rec.autoLap, { km: 2, min: 0 });
  const b = rig({ settings: { goals: { ride: goal }, ride: { autoLapKm: 5, lapNext: { km: 3, min: 0 } } } });
  b.run(450, FAST);
  assert.deepEqual(b.of('lap').map((l) => l.endIdx), [300]);
});

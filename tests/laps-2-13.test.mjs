// 2.13.6 laps: the auto lap on a workout ride (a rider's 60-minute one-step workout with a 5 km auto lap and a lap
// tapped by mistake early on never got its 5 km laps), the marks from the ride start that a tapped lap never moves,
// what started each lap (kept through a snapshot and in the saved ride) and Race each lap on a workout ride.
// Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as W from '../js/core/workouts.js';
import { LAP_TRIGGERS, RideRecorder } from '../js/ride/recorder.js';
import { rig } from './recorder-rig.mjs';

const FAST = { cadence: 85, speed: 36 };   // 10 m per second: 5 km every 500 s
const ONE_STEP = Object.freeze({ id: 'w-one', name: 'Endurance', note: '', intensity: 'steady', source: 'custom',
  steps: [{ kind: 'work', sec: 1800, level: 8, offset: null, cadence: [85, 95] }] });

test('2.13.6: a one-step workout with a 5 km auto lap and a lap tapped at 97 s gets its laps at 5, 10, 15 km', () => {
  const r = rig({ settings: { goals: { ride: W.workoutGoal(ONE_STEP) }, ride: { autoLapKm: 5 } } });
  r.run(97, FAST);
  assert.equal(r.rec.lap().endIdx, 97, 'the mistaken tap');
  r.run(1600, FAST);   // 16.97 km
  const ends = r.of('lap').map((l) => l.endIdx);
  assert.deepEqual(ends, [97, 500, 1000, 1500], 'the auto laps land on 5, 10, 15 km of the ride, not 5 km after the tap');
  assert.deepEqual(r.rec.laps.map((l) => l.trigger ?? null), [null, 'manual', 'distance', 'distance', 'distance']);
  assert.ok(r.of('lap').slice(1).every((l) => l.auto && !l.workout), 'auto laps, not step laps (they get the lap toast)');
});

test('2.13.6: on a plain ride a tapped lap never moves the auto lap marks; none a few seconds after another', () => {
  const r = rig({ settings: { ride: { autoLapKm: 5 } } });
  r.run(53, FAST);
  r.rec.lap();
  r.run(445, FAST);   // 498 s: 4.98 km
  r.rec.lap();        // a tap 2 s before the 5 km mark: the mark makes no second lap
  r.run(600, FAST);
  assert.deepEqual(r.of('lap').map((l) => l.endIdx), [53, 498, 1000]);
  assert.deepEqual(r.rec.laps.map((l) => l.trigger ?? null), [null, 'manual', 'manual', 'distance']);
});

test('2.13.6: a time alert that makes laps also runs on a workout ride, marked "alert"', () => {
  const r = rig({ settings: { goals: { ride: W.workoutGoal(ONE_STEP) },
    alerts: { timeOn: true, timeMin: 5, timeLap: true } } });
  r.run(610, FAST);
  assert.deepEqual(r.of('lap').map((l) => l.endIdx), [300, 600]);
  assert.deepEqual(r.rec.laps.map((l) => l.trigger ?? null), [null, 'alert', 'alert']);
});

test('2.13.6: what started a lap survives a snapshot and is in the saved ride', () => {
  const r = rig({ settings: { ride: { autoLapKm: 5 } } });
  r.run(40, FAST);
  r.rec.lap();
  r.run(520, FAST);
  const snap = JSON.parse(JSON.stringify(r.rec.snapshot()));
  assert.deepEqual(snap.laps.map((l) => l.trigger ?? null), [null, 'manual', 'distance']);
  assert.deepEqual(r.rec.lapStats().map((l) => l.trigger), [null, 'manual', 'distance']);
  const { ride } = r.rec.finish();
  assert.deepEqual(ride.laps.map((l) => l.trigger ?? null), [null, 'manual', 'distance']);
  assert.deepEqual([...LAP_TRIGGERS], ['manual', 'distance', 'time', 'alert', 'step']);
  assert.equal(typeof RideRecorder, 'function');
});

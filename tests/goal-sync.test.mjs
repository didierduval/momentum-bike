// 1.3 plumbing fix (ARCHITECTURE §10 D20, D23; js/app.js saveSettings), run: node --test tests/goal-sync.test.mjs.
// Every 1.3 feature starts a workout by saving goals.ride straight into settings. A Today chip or the goal sheet goes
// through setGoal(), which also gives the recorder a next-ride goal of its own, and that one won at the next ride
// start: after "20 min" was tapped, a workout started from a card or a list was never ridden. saveSettings() now hands
// a goals.ride patch to the recorder while no ride is active (patchSetsNextGoal), so the next ride takes it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as app from '../js/app.js';
import { rig } from './recorder-rig.mjs';
import { libraryWorkout, workoutGoal } from '../js/core/workouts.js';
import { t } from '../js/ui/strings.js';

const pyramid = () => workoutGoal(libraryWorkout('pyramid', t));

test('patchSetsNextGoal: a patch holding goals.ride while no ride is riding or paused', () => {
  assert.equal(app.patchSetsNextGoal({ goals: { ride: pyramid() } }, false), true);
  assert.equal(app.patchSetsNextGoal({ goals: { ride: null } }, false), true, 'back to a free ride counts too');
  assert.equal(app.patchSetsNextGoal({ goals: { ride: pyramid(), weeklyMinutes: 200 } }, false), true);
  assert.equal(app.patchSetsNextGoal({ goals: { ride: pyramid() } }, true), false,
    'a paused ride changes only by setGoal()');
  assert.equal(app.patchSetsNextGoal({ goals: { weeklyMinutes: 200 } }, false), false);
  assert.equal(app.patchSetsNextGoal({ display: { theme: 'light' } }, false), false);
  assert.equal(app.patchSetsNextGoal({ goals: null }, false), false);
  assert.equal(app.patchSetsNextGoal(null, false), false);
  assert.equal(app.patchSetsNextGoal(undefined, false), false);
});

test('a workout saved after a Today chip: the recorder kept the chip\'s goal; handed over, the ride takes it', () => {
  const chip = { type: 'time', value: 1200, zone: null };      // the "20 min" chip, through app.js setGoal()
  const before = rig();
  before.rec.setGoal(chip);
  before.patch({ goals: { ride: before.rec.goal } });
  before.patch({ goals: { ride: pyramid() } });                 // ctx.saveSettings({ goals: { ride: workoutGoal(w) } })
  assert.equal(before.getSettings().goals.ride.type, 'workout');
  assert.equal(before.rec.goal.type, 'time', 'the bug: the recorder\'s own next-ride goal won');

  const after = rig();
  after.rec.setGoal(chip);
  after.patch({ goals: { ride: after.rec.goal } });
  const patch = { goals: { ride: pyramid() } };
  after.patch(patch);
  if (app.patchSetsNextGoal(patch, false)) after.rec.setGoal(after.getSettings().goals.ride);   // what saveSettings does
  assert.equal(after.rec.goal.workout.id, 'pyramid');
  after.run(6, { cadence: 85 });
  assert.equal(after.rec.state, 'riding');
  assert.equal(after.rec.goal.type, 'workout');
  assert.equal(after.rec.goal.workout.id, 'pyramid');
  assert.equal(after.rec.goal.workout.steps.length, 15);
});

test('app.js saveSettings hands a goals.ride patch to the recorder before the settings event', () => {
  const src = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const body = src.slice(src.indexOf('function saveSettings(patch) {'), src.indexOf('function applySettings('));
  const hook = body.indexOf("if (idleGoalFollows(patch, rideActive())) safe(() => recorder?.setGoal(next.goals.ride), 'idle goal');");
  assert.ok(hook > 0, 'the hook is in saveSettings');
  assert.ok(hook < body.indexOf("ctx.events.emit('settings'"), 'views re-render with the recorder already updated');
});

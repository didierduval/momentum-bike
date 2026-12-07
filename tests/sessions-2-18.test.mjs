// 2.18.0 (UX_SPEC §7.47): a session part opens the editor the Workouts tab has for it. A plain ride ("Ride 60 min")
// opens the bike workout editor on a new workout of yours (js/core/workout-draft.js rideDraft: its time as work steps
// of at most an hour, the usual knob level, no cadence target), which takes the part's place once saved
// (combo.setPart from { type: 'ride' } to { type: 'bike', id }). Fixtures use the name "Sam". Run: npm test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { EDITOR, rideDraft, toWorkout, totals } from '../js/core/workout-draft.js';
import { WORKOUT_LIMITS, workoutGoal, workoutSec } from '../js/core/workouts.js';
import { comboStatus, runDef, setPart, validateCombo } from '../js/core/combo.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('rideDraft: the ride\'s time as work steps of at most an hour, at the usual level, no cadence target', () => {
  const d = rideDraft(3600, { name: '  Ride ·  Sam\'s mix ', base: 8, levels: 16 });
  assert.equal(d.id, null, 'a new workout');
  assert.equal(d.name, "Ride · Sam's mix");
  assert.deepEqual(d.steps, [{ kind: 'work', sec: 3600, level: 8, offset: null, cadence: null }]);
  assert.deepEqual(rideDraft(5400, { base: 8 }).steps.map((s) => s.sec), [3600, 1800], '90 min: an hour, then 30 min');
  assert.deepEqual(rideDraft(4 * 3600).steps.map((s) => s.sec), [3600, 3600, 3600, 3600]);
  assert.equal(rideDraft(2700, { levels: 16 }).steps[0].level, 8, 'no usual level: the middle of the knob');
  assert.equal(rideDraft(2700, { base: 30, levels: 16 }).steps[0].level, 16, 'on the knob');
  assert.deepEqual(totals(rideDraft(5400).steps), { sec: 5400, count: 2 }, "the editor's total is the ride's time");
  assert.ok(WORKOUT_LIMITS.stepSec.max === 3600 && EDITOR.step.kind === 'work');
});

test('rideDraft saves as a bike workout of yours that rides as long as the ride did', () => {
  const w = toWorkout(rideDraft(2700, { name: 'Ride · Sam', base: 6 }), { id: 'cx-sam1', levels: 16 });
  assert.ok(w, 'a valid workout');
  assert.equal(w.source, 'custom');
  assert.equal(workoutSec(w), 2700);
  assert.equal(workoutGoal(w).type, 'workout');
});

test('the saved workout takes the ride\'s place in the session; the session then runs it as a bike workout', () => {
  const c = validateCombo({ id: 'cm-sam', name: "Sam's mix", parts: [{ type: 'ride', sec: 3600 },
    { type: 'strength', id: 'st-core-10' }], createdAt: 1, updatedAt: 1 });
  const r = setPart(c, 0, { type: 'bike', id: 'cx-sam1' }, { only: { type: 'ride', sec: 3600 } });
  assert.equal(r.changed, true);
  assert.deepEqual(r.combo.parts[0], { type: 'bike', id: 'cx-sam1' });
  const w = toWorkout(rideDraft(2700, { name: 'Ride · Sam' }), { id: 'cx-sam1', levels: 16 });
  const lookups = { strength: (id) => (id === 'st-core-10' ? { id, blocks: [] } : null), bike: (id) => (id === w.id ? w : null),
    bikeOn: true };
  const status = comboStatus(r.combo, lookups);
  assert.equal(status.parts[0].sec, 2700, '45 min now');
  const def = runDef(r.combo, lookups);
  assert.equal(def.parts[0].goal.type, 'workout');
});

test('the session page: a part opens its editor, the row\'s ⋯ holds the rest (sources)', () => {
  const src = read('js/ui/views/combo.js');
  assert.match(src, /onClick: \(\) => this\.editPart\(i\)/);
  assert.match(src, /dataset: \{ fk: `combo-more-\$\{i\}` \}/);
  for (const fk of ['combo-menu-edit', 'combo-menu-up', 'combo-menu-down', 'combo-menu-replace', 'combo-menu-remove']) {
    assert.ok(src.includes(`'${fk}'`), fk);
  }
  assert.match(src, /openMyWorkouts\(ctx, \{ draft, onSaved:/, 'a ride or a library bike workout: a new workout of yours');
  assert.match(src, /openMyWorkouts\(ctx, \{ editId: p\.id, onSaved:/, 'your bike workout as it is');
  const ed = read('js/ui/workout-editor.js');
  assert.match(ed, /if \(typeof onSaved === 'function'\) \{   \/\/ 2\.18\.0: a session part's editor hands the workout over/);
  assert.match(ed, /if \(typeof onSaved === 'function'\) \{   \/\/ 2\.18\.0: a session part's editor: Back is back to the session/);
});

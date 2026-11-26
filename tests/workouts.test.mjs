// 1.3 workouts — the shared model (js/core/workouts.js; UX §7.24, §9.15; ARCHITECTURE §10 D20): steps with a target
// cadence and knob level, validation, resolving library offsets against the usual level, where a ride is in a
// workout, the library, and the settings / goal / recorder plumbing every 1.3 feature builds on.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as W from '../js/core/workouts.js';
import { mergeSettings, patchSettings, validateRideGoal, validateTraining, validatePlanState, OPTIONS } from '../js/core/settings.js';
import { goalProgress } from '../js/ride/insights.js';
import { rideName } from '../js/core/format.js';
import { t, STRINGS } from '../js/ui/strings.js';
import { rig } from './recorder-rig.mjs';

const pyramid = () => W.libraryWorkout('pyramid', t);

test('validateStep: kinds, seconds, levels over offsets, cadence ranges', () => {
  assert.deepEqual(W.validateStep({ kind: 'work', sec: 90.4, offset: 3, cadence: [95, 85] }),
    { kind: 'work', sec: 90, level: null, offset: 3, cadence: [85, 95] });
  assert.deepEqual(W.validateStep({ kind: 'rest', sec: 5, level: 40, offset: 2, cadence: [10, 300] }, 16),
    { kind: 'rest', sec: 10, level: 16, offset: null, cadence: [30, 160] }, 'clamped; a level wins over an offset');
  assert.equal(W.validateStep({ kind: 'sprint', sec: 60 }), null);
  assert.equal(W.validateStep({ kind: 'work' }), null);
  assert.equal(W.validateStep(null), null);
  assert.equal(W.validateStep({ kind: 'work', sec: 60, cadence: [80] }).cadence, null);
  assert.equal(W.validateStep({ kind: 'work', sec: 60, offset: -40 }).offset, -10);
});

test('validateWorkout: id, name, note, steps, the 4-hour cap', () => {
  const w = W.validateWorkout({ id: 'my-x', name: '  Sam   hills ', note: 'n', intensity: 'hard',
    steps: [{ kind: 'work', sec: 60, level: 9 }, { kind: 'nope' }] });
  assert.equal(w.name, 'Sam hills');
  assert.equal(w.steps.length, 1, 'invalid steps dropped');
  assert.equal(w.source, 'custom');
  assert.equal(W.validateWorkout({ id: 'Bad Id', name: 'x', steps: [{ kind: 'work', sec: 60 }] }), null);
  assert.equal(W.validateWorkout({ id: 'ok', name: '   ', steps: [{ kind: 'work', sec: 60 }] }), null);
  assert.equal(W.validateWorkout({ id: 'ok', name: 'x', steps: [] }), null);
  const long = W.validateWorkout({ id: 'long', name: 'x', steps: Array(10).fill({ kind: 'work', sec: 3600 }) });
  assert.equal(W.workoutSec(long), 4 * 3600, 'at most 4 hours');
  assert.equal(W.validateWorkout({ id: 'n', name: 'x'.repeat(80), steps: [{ kind: 'work', sec: 60 }] }).name.length, 40);
});

test('resolveWorkout: offsets become knob levels around the usual level, clamped to the knob', () => {
  const r = W.resolveWorkout(pyramid(), { base: 8, levels: 16 });
  assert.ok(r.steps.every((s) => s.offset === null && Number.isInteger(s.level)));
  assert.deepEqual([...new Set(r.steps.map((s) => s.level))].sort((a, b) => a - b), [6, 7, 9, 10, 11, 12]);
  const low = W.resolveWorkout(W.libraryWorkout('hill-repeats', t), { base: 2, levels: 16 });
  assert.ok(low.steps.every((s) => s.level >= 1), 'never below 1');
  const high = W.resolveWorkout(W.libraryWorkout('hill-repeats', t), { base: 15, levels: 16 });
  assert.ok(high.steps.every((s) => s.level <= 16), 'never above the top level');
  const free = W.resolveWorkout({ id: 'f', name: 'f', steps: [{ kind: 'work', sec: 60, level: null, offset: null }] });
  assert.equal(free.steps[0].level, null, 'no target stays "your choice"');
  assert.equal(pyramid().steps[1].offset, 1, 'the input is not changed');
});

test('stepAt: the current step, its countdown, what comes next, done at the end', () => {
  const w = { id: 'w', name: 'w', steps: [
    { kind: 'warmup', sec: 60, level: 6, offset: null, cadence: null },
    { kind: 'work', sec: 30, level: 10, offset: null, cadence: [90, 100] },
    { kind: 'cooldown', sec: 60, level: 5, offset: null, cadence: null }] };
  assert.deepEqual(pick(W.stepAt(w, 0)), { index: 0, remainingSec: 60, next: 'work', done: false });
  assert.deepEqual(pick(W.stepAt(w, 59.5)), { index: 0, remainingSec: 0.5, next: 'work', done: false });
  assert.deepEqual(pick(W.stepAt(w, 60)), { index: 1, remainingSec: 30, next: 'cooldown', done: false });
  assert.deepEqual(pick(W.stepAt(w, 149)), { index: 2, remainingSec: 1, next: null, done: false });
  assert.deepEqual(pick(W.stepAt(w, 150)), { index: 2, remainingSec: 0, next: null, done: true });
  assert.deepEqual(pick(W.stepAt(w, 9999)), { index: 2, remainingSec: 0, next: null, done: true });
  assert.equal(W.stepAt(w, -5).index, 0);
  assert.equal(W.stepAt(w, 70).totalSec, 150);
  assert.equal(W.stepAt({ steps: [] }, 10).step, null);
});

function pick(s) {
  return { index: s.index, remainingSec: s.remainingSec, next: s.next?.kind ?? null, done: s.done };
}

test('the library: 11 valid workouts, unique ids, names and notes in strings.js, minutes as the notes say', () => {
  const lib = W.library(t);
  assert.equal(lib.length, 11);
  assert.deepEqual(lib.map((w) => w.id), [...W.LIBRARY_IDS]);
  assert.equal(new Set(W.LIBRARY_IDS).size, W.LIBRARY_IDS.length);
  for (const w of lib) {
    assert.deepEqual(W.validateWorkout(w), w, `${w.id} validates unchanged`);
    assert.equal(w.source, 'library');
    assert.ok(Object.hasOwn(STRINGS, `wo.${w.id}.name`) && Object.hasOwn(STRINGS, `wo.${w.id}.note`), w.id);
    assert.ok(W.INTENSITIES.includes(w.intensity));
    const minutes = Math.round(W.workoutSec(w) / 60);
    const said = w.note.match(/(\d+) minutes\.$/);   // the total, said at the end of the note
    if (said) assert.equal(minutes, Number(said[1]), `${w.id}: the note says ${said[1]} min`);
    assert.ok(w.steps.every((s) => s.offset !== null && s.level === null), `${w.id}: offsets, not absolute levels`);
    assert.equal(w.steps[0].kind, 'warmup', `${w.id} starts with a warm-up`);
    assert.equal(w.steps.at(-1).kind, 'cooldown', `${w.id} ends with a cool-down`);
  }
  assert.deepEqual(lib.map((w) => w.intensity).filter((x, i, a) => a.indexOf(x) === i).sort(), ['easy', 'hard', 'steady']);
  assert.equal(W.libraryWorkout('nope', t), null);
  assert.equal(t('wo.tabata.name'), 'Tabata');
});

test('builders: steady rides for plans, repeats, new ids, ranges for lists', () => {
  const s45 = W.steadyWorkout({ id: 'plan-45', name: 'Ride 45', minutes: 45 });
  assert.equal(W.workoutSec(s45), 45 * 60);
  assert.deepEqual(s45.steps.map((s) => s.kind), ['warmup', 'work', 'cooldown']);
  assert.equal(W.steadyWorkout({ id: 's', name: 's', minutes: 12 }).steps.length, 1, 'short: one steady step');
  assert.equal(W.validateWorkout(s45).source, 'plan');
  assert.equal(W.repeat(3, W.step('work', 1, 2, [90, 100]), W.step('rest', 0.5, -1, null)).length, 6);
  assert.equal(W.newWorkoutId(36 ** 3), 'my-1000');
  assert.equal(W.newWorkoutId(36 ** 3, ['my-1000', 'my-1000-2']), 'my-1000-3');
  assert.deepEqual(W.workoutRange(pyramid(), { base: 8 }), { level: [6, 12], cadence: [75, 100] });
});

test('settings: training holds your workouts (≤ 30, unique, custom) and the plan you follow', () => {
  const mine = { id: 'my-a', name: 'Mine', steps: [{ kind: 'work', sec: 600, level: 9 }] };
  const tr = validateTraining({ custom: [mine, mine, { id: 'bad' }, ...Array(40).fill(0).map((_, i) => ({ ...mine, id: `my-${i}` }))] });
  assert.equal(tr.custom.length, 30);
  assert.equal(tr.custom[0].id, 'my-a');
  assert.ok(tr.custom.every((w) => w.source === 'custom'));
  assert.deepEqual(validateTraining(null), { custom: [], plan: null });
  const plan = validatePlanState({ id: 'ride-45', startedAt: Date.UTC(2026, 10, 30), days: ['FR', 'MO', 'XX', 'MO'],
    done: ['w1s1', 'w1s1', 'x'], skipped: ['w1s2'] });
  assert.deepEqual(plan, { id: 'ride-45', startedAt: Date.UTC(2026, 10, 30), days: ['MO', 'FR'], done: ['w1s1'], skipped: ['w1s2'] });
  assert.equal(validatePlanState({ id: 'p', startedAt: 1, days: [] }), null, 'at least one day');
  assert.equal(validatePlanState({ id: 'P!', startedAt: 1, days: ['MO'] }), null);
  const s = patchSettings(mergeSettings({}), { training: { plan: { id: 'a', startedAt: 5, days: ['TU'], done: ['w1s1'] } } });
  const next = patchSettings(s, { training: { plan: { id: 'b', startedAt: 9, days: ['WE'] } } });
  assert.deepEqual(next.training.plan, { id: 'b', startedAt: 9, days: ['WE'], done: [], skipped: [] }, 'a plan is replaced whole');
  assert.equal(patchSettings(next, { training: { plan: null } }).training.plan, null);
});

test('the workout ride goal: validated with its steps; goal progress; the ride is named after it', () => {
  assert.ok(OPTIONS.goalType.includes('workout'));
  const goal = validateRideGoal(W.workoutGoal(pyramid()));
  assert.equal(goal.type, 'workout');
  assert.equal(goal.value, 32 * 60);
  assert.equal(goal.workout.steps.length, 15);
  assert.deepEqual(validateRideGoal({ type: 'workout', workout: { id: 'x' } }), { type: 'free', value: null, zone: null });
  const p = goalProgress(goal, { movingSec: 16 * 60 });
  assert.equal(Math.round(p.pct), 50);
  assert.equal(p.unit, 's');
  assert.equal(rideName(Date.UTC(2026, 10, 26, 18), goal), 'Pyramid');
  assert.equal(rideName(new Date(2026, 10, 26, 18).getTime(), { type: 'free' }), 'Evening ride');
  const kept = mergeSettings({ goals: { ride: W.workoutGoal(pyramid()) } });
  assert.equal(kept.goals.ride.workout.id, 'pyramid', 'settings keep the chosen workout');
});

test('recorder: the next ride takes a workout goal with its steps; a snapshot keeps it', () => {
  const r = rig({ settings: { goals: { ride: W.workoutGoal(pyramid()) } } });
  assert.equal(r.rec.goal.type, 'workout');
  assert.equal(r.rec.goal.workout.steps.length, 15);
  r.run(10, { cadence: 85 });
  const snap = JSON.parse(JSON.stringify(r.rec.snapshot()));
  assert.equal(snap.goal.workout.id, 'pyramid');
  r.rec.setGoal({ type: 'workout', value: 60, zone: null, workout: { id: 'broken' } });
  assert.notEqual(r.rec.goal?.workout?.id, 'broken', 'an unusable workout is not taken');
});

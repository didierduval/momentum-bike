// 1.3 your own workouts (js/core/workout-draft.js and the text helpers of js/ui/workout-editor.js; UX §7.25, §9.16;
// ARCHITECTURE §10 D21): the editor's pure model — the duration, cadence and knob steppers, drafts, step edits (add,
// change, move, duplicate, delete + Undo, repeat a run), totals, what Save checks, copies of library workouts, the
// list of your workouts (ids, names, the 30 cap) — and the two fixes to the shared workout model it needed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../js/core/workout-draft.js';
import * as W from '../js/core/workouts.js';
import { mergeSettings, patchSettings, validateRideGoal } from '../js/core/settings.js';
import { t } from '../js/ui/strings.js';
import * as E from '../js/ui/workout-editor.js';
import { setsRideGoal } from '../js/app.js';
import { rig } from './recorder-rig.mjs';

const RIDER = Object.freeze({ base: 8, levels: 16 });
const st = (kind, sec, level = 9, cadence = [80, 90]) => ({ kind, sec, level, offset: null, cadence });
const kinds = (steps) => steps.map((s) => s.kind).join(' ');
const mine = (id, name, steps = [st('work', 600)]) => ({ id, name, note: '', intensity: 'steady', source: 'custom',
  steps });
const frozen = (steps) => Object.freeze(steps.map((s) => Object.freeze({ ...s,
  cadence: s.cadence && Object.freeze([...s.cadence]) })));

// ---- the steppers ------------------------------------------------------------------------------------------------

test('durationStep: 10 s steps below 2 min, 30 s below 10 min, 1 min from there; 10 s … 60 min', () => {
  const up = (sec) => D.durationStep(sec, 1);
  const down = (sec) => D.durationStep(sec, -1);
  assert.deepEqual([10, 60, 110, 115, 120, 150, 570, 590, 600, 605, 660, 3540, 3600].map(up),
    [20, 70, 120, 120, 150, 180, 600, 600, 660, 660, 720, 3600, 3600]);
  assert.deepEqual([10, 20, 120, 125, 150, 600, 605, 660, 3600].map(down), [10, 10, 110, 120, 120, 570, 600, 600, 3540]);
  assert.equal(up(15), 20, 'a library 0:15 moves to the next grid point up');
  assert.equal(down(15), 10, '… and down');
  assert.equal(up(105), 110, 'a library 1:45');
  assert.equal(down(105), 100);
  assert.equal(up(5), 20, 'below the range: from 10 s');
  assert.equal(up(9999), 3600, 'above the range: kept at 60 min');
  assert.equal(up(null), 150, 'no value: from the 2:00 default');
  // stepping all the way up and down passes the same points both ways
  const ups = [10];
  while (ups.at(-1) < 3600) ups.push(up(ups.at(-1)));
  const downs = [3600];
  while (downs.at(-1) > 10) downs.push(down(downs.at(-1)));
  assert.deepEqual(downs.reverse(), ups);
  assert.equal(ups.length, 11 + 16 + 51, '0:10 … 2:00 by 10 s, … 10:00 by 30 s, … 60:00 by 1 min');
});

test('parseDuration: m:ss, h:mm:ss or minutes; kept in 10 s … 60 min with the field message', () => {
  const p = (s) => D.parseDuration(s);
  assert.deepEqual(p('2:30'), { sec: 150, message: null });
  assert.deepEqual(p(' 0:45 '), { sec: 45, message: null });
  assert.deepEqual(p('1:00:00'), { sec: 3600, message: null }, 'how 60 minutes shows');
  assert.deepEqual(p('2'), { sec: 120, message: null }, 'a number is minutes');
  assert.deepEqual(p('1.5'), { sec: 90, message: null });
  assert.deepEqual(p('1,5'), { sec: 90, message: null }, 'decimal comma');
  assert.deepEqual(p('70:00'), { sec: 3600, message: 'valid.high' });
  assert.deepEqual(p('0:05'), { sec: 10, message: 'valid.low' });
  assert.deepEqual(p('0'), { sec: 10, message: 'valid.low' });
  for (const bad of ['', 'abc', '2:75', '1:75:00', '-3', '2:3:4:5', null, 42]) {
    assert.deepEqual(p(bad), { sec: null, message: null }, String(bad));
  }
});

test('cadenceStep / typedCadence: 5 rpm steps within 30–160; the other end follows (low ≤ high)', () => {
  assert.deepEqual(D.cadenceStep([80, 90], 'low', 1), [85, 90]);
  assert.deepEqual(D.cadenceStep([90, 90], 'low', 1), [95, 95], 'low pushes high up');
  assert.deepEqual(D.cadenceStep([80, 80], 'high', -1), [75, 75], 'high pushes low down');
  assert.deepEqual(D.cadenceStep([30, 40], 'low', -1), [30, 40], 'not below 30');
  assert.deepEqual(D.cadenceStep([150, 160], 'high', 1), [150, 160], 'not above 160');
  assert.deepEqual(D.cadenceStep([82, 90], 'low', 1), [85, 90], 'off the grid: the next grid point up');
  assert.deepEqual(D.cadenceStep([82, 90], 'low', -1), [80, 90]);
  assert.deepEqual(D.cadenceStep(null, 'high', 1), [80, 95], 'no range yet: from 80–90');
  assert.deepEqual(D.typedCadence([80, 90], 'low', '100'), { cadence: [100, 100], message: null });
  assert.deepEqual(D.typedCadence([80, 90], 'high', '70'), { cadence: [70, 70], message: null });
  assert.deepEqual(D.typedCadence([80, 90], 'high', '250'), { cadence: [80, 160], message: 'valid.high' });
  assert.deepEqual(D.typedCadence([80, 90], 'low', '12'), { cadence: [30, 90], message: 'valid.low' });
  assert.deepEqual(D.typedCadence([80, 90], 'low', 'fast'), { cadence: [80, 90], message: null });
});

test('levelStep / knobLevel: 1 … the rider\'s knob (any size from 4 to 32 levels)', () => {
  assert.equal(D.levelStep(8, 1, 16), 9);
  assert.equal(D.levelStep(16, 1, 16), 16);
  assert.equal(D.levelStep(1, -1, 16), 1);
  assert.equal(D.levelStep(19, 1, 20), 20, 'a 20-level knob goes past 16');
  assert.equal(D.levelStep(12, 1, 10), 10, 'a level beyond a smaller knob comes back onto it');
  assert.equal(D.knobLevel(24, 16), 16);
  assert.equal(D.knobLevel(null, 16), null, 'your choice stays your choice');
  assert.equal(D.knobLevel(7.6, 16), 8);
});

// ---- drafts and step edits -----------------------------------------------------------------------------------

test('newStep: work · 2:00 · the usual knob level · 80–90 rpm', () => {
  assert.deepEqual(D.newStep(RIDER), { kind: 'work', sec: 120, level: 8, offset: null, cadence: [80, 90] });
  assert.equal(D.newStep({ base: 20, levels: 16 }).level, 16, 'the usual level stays on the knob');
  assert.equal(D.newStep({ base: 18, levels: 24 }).level, 18);
  assert.equal(D.newStep({}).level, 8, 'no settings: the middle of a 16-level knob');
  assert.deepEqual(D.blankDraft(), { id: null, name: '', note: '', intensity: 'steady', steps: [] });
});

test('step edits: add, change, move, duplicate, delete and Undo — never changing their input', () => {
  const s0 = frozen([st('warmup', 300, 6), st('work', 120, 10, [90, 100]), st('cooldown', 300, 5, null)]);
  // add
  const added = D.addStep(s0, D.newStep(RIDER));
  assert.equal(kinds(added), 'warmup work cooldown work');
  assert.equal(added.at(-1).level, 8);
  // change: kind, seconds (whole, 10 s … 60 min), level (null = your choice), cadence (null = your choice)
  let s = D.setStep(s0, 1, { kind: 'rest', sec: 44.6, level: null, cadence: [100, 95], offset: 3, junk: 1 });
  assert.deepEqual(s[1], { kind: 'rest', sec: 45, level: null, offset: null, cadence: [95, 100] });
  assert.equal(D.setStep(s0, 1, { sec: 5 })[1].sec, 10);
  assert.equal(D.setStep(s0, 1, { sec: 99999 })[1].sec, 3600);
  assert.equal(D.setStep(s0, 1, { kind: 'sprint' })[1].kind, 'work', 'unknown kinds are ignored');
  assert.equal(D.setStep(s0, 2, { cadence: [80, 85] })[2].cadence.join('–'), '80–85', 'a free cadence gets a range');
  assert.deepEqual(D.setStep(s0, 7, { sec: 60 }), [...s0], 'no such step: unchanged');
  // move
  s = D.moveStep(s0, 2, -1);
  assert.equal(kinds(s.steps), 'warmup cooldown work');
  assert.equal(s.index, 1);
  assert.equal(D.moveStep(s0, 0, -1).index, 0, 'the first step cannot move up');
  assert.equal(kinds(D.moveStep(s0, 2, 1).steps), 'warmup work cooldown', 'the last step cannot move down');
  assert.equal(kinds(D.moveStep(s0, 0, 1).steps), 'work warmup cooldown');
  // duplicate: a copy right after it, its own object
  s = D.duplicateStep(s0, 1);
  assert.equal(kinds(s.steps), 'warmup work work cooldown');
  assert.equal(s.index, 2);
  assert.deepEqual(s.steps[2], s.steps[1]);
  assert.notEqual(s.steps[2], s.steps[1]);
  assert.notEqual(s.steps[2].cadence, s.steps[1].cadence);
  // delete and put back where it was
  const del = D.deleteStep(s0, 1);
  assert.equal(kinds(del.steps), 'warmup cooldown');
  assert.equal(del.removed.kind, 'work');
  assert.deepEqual(D.restoreStep(del.steps, del.removed, del.index), [...s0]);
  assert.equal(kinds(D.restoreStep([], del.removed, 5)), 'work', 'a shorter list: at the end');
  assert.equal(D.deleteStep(s0, 9).removed, null);
  // the input is never changed (frozen above), and the results never share step objects with it
  assert.equal(kinds(s0), 'warmup work cooldown');
  assert.ok(D.setStep(s0, 0, { sec: 60 }).every((x, i) => i === 0 || x === s0[i]), 'untouched steps may be shared');
});

test('the 60-step limit: add, duplicate and Undo stop there', () => {
  const full = Array.from({ length: W.WORKOUT_LIMITS.steps }, () => st('work', 30));
  assert.equal(D.addStep(full, D.newStep(RIDER)).length, 60);
  assert.equal(D.duplicateStep(full, 3).index, null);
  assert.equal(D.restoreStep(full, st('rest', 30), 0), null);
});

test('repeatSteps: a run of steps ridden n times in all, the copies right after it; 60 steps and 4 hours at most', () => {
  const s0 = frozen([st('warmup', 300), st('work', 120), st('rest', 60), st('cooldown', 300)]);
  let r = D.repeatSteps(s0, { from: 1, to: 2, times: 3 });
  assert.equal(kinds(r.steps), 'warmup work rest work rest work rest cooldown');
  assert.deepEqual([r.from, r.to, r.times, r.added, r.count, r.sec, r.error], [1, 2, 3, 4, 8, 300 + 3 * 180 + 300, null]);
  assert.notEqual(r.steps[3], r.steps[1], 'copies are steps of their own');
  r = D.repeatSteps(s0, { from: 2, to: 1, times: 2 });
  assert.equal(kinds(r.steps), 'warmup work rest work rest cooldown', 'from and to in any order');
  r = D.repeatSteps(s0, { from: 3, to: 3, times: 99 });
  assert.equal(r.times, 20, 'at most 20 times');
  assert.equal(r.added, 19);
  assert.equal(D.repeatSteps(s0, { from: 0, to: 0, times: 1 }).times, 2, 'at least twice');
  assert.equal(D.repeatSteps(s0, { from: -5, to: 99, times: 2 }).count, 8, 'clamped to the list: the whole workout');
  // over the limits: refused, the steps unchanged
  r = D.repeatSteps(s0, { from: 0, to: 3, times: 20 });
  assert.equal(r.error, 'wo.my.err.tooMany');
  assert.equal(r.count, 80);
  assert.deepEqual(r.steps, [...s0]);
  assert.equal(r.added, 0);
  const long = [st('work', 3600), st('rest', 600)];
  r = D.repeatSteps(long, { from: 0, to: 1, times: 4 });
  assert.equal(r.error, 'wo.my.err.tooLong');
  assert.equal(D.repeatSteps([], { from: 0, to: 0, times: 2 }).error, 'wo.my.err.steps');
  assert.equal(kinds(s0), 'warmup work rest cooldown', 'the input is never changed');
});

test('totals and isDirty: the live total; a draft is changed only when the rider changed something', () => {
  const steps = [st('warmup', 300), st('work', 125), st('cooldown', 300)];
  assert.deepEqual(D.totals(steps), { sec: 725, count: 3 });
  assert.deepEqual(D.totals([]), { sec: 0, count: 0 });
  assert.deepEqual(D.totals(null), { sec: 0, count: 0 });
  const start = { ...D.blankDraft(), name: 'Sam hills', note: 'n', steps };
  const same = { ...start, name: '  Sam   hills ', note: 'n ', steps: steps.map((s) => ({ ...s })) };
  assert.equal(D.isDirty(same, start), false, 'the name and note as Save stores them');
  assert.equal(D.isDirty({ ...start, name: 'Sam hill' }, start), true);
  assert.equal(D.isDirty({ ...start, steps: D.setStep(steps, 1, { sec: 130 }) }, start), true);
  assert.equal(D.isDirty({ ...start, steps: D.setStep(steps, 1, { level: null }) }, start), true);
  assert.equal(D.isDirty({ ...start, steps: D.setStep(steps, 1, { cadence: null }) }, start), true);
  assert.equal(D.isDirty({ ...start, steps: D.moveStep(steps, 0, 1).steps }, start), true);
  assert.equal(D.isDirty(D.blankDraft(), D.blankDraft()), false, 'a blank new workout is not changed yet');
});

// ---- saving ------------------------------------------------------------------------------------------------------

test('saveErrors: a name, at least one step, ≤ 60 steps and 4 hours, and room for a new workout', () => {
  const ok = { ...D.blankDraft(), name: 'Sam hills', steps: [st('work', 600)] };
  assert.deepEqual(D.saveErrors(ok), { name: null, steps: null, full: null, ok: true });
  assert.equal(D.saveErrors({ ...ok, name: '   ' }).name, 'wo.my.err.name');
  assert.equal(D.saveErrors({ ...ok, steps: [] }).steps, 'wo.my.err.steps');
  assert.equal(D.saveErrors({ ...ok, steps: Array(61).fill(st('work', 10)) }).steps, 'wo.my.err.tooMany');
  assert.equal(D.saveErrors({ ...ok, steps: Array(5).fill(st('work', 3600)) }).steps, 'wo.my.err.tooLong');
  assert.equal(D.saveErrors(ok, { isNew: true, count: 30 }).full, 'wo.my.full', 'a new one needs a free place');
  assert.equal(D.saveErrors(ok, { isNew: false, count: 30 }).ok, true, 'an edit of one of the 30 saves');
  assert.equal(D.saveErrors(ok, { isNew: true, count: 29 }).ok, true);
  const all = D.saveErrors({ name: '', steps: [] }, { isNew: true, count: 30 });
  assert.deepEqual(all, { name: 'wo.my.err.name', steps: 'wo.my.err.steps', full: 'wo.my.full', ok: false });
  for (const key of ['wo.my.err.name', 'wo.my.err.steps', 'wo.my.err.tooMany', 'wo.my.err.tooLong', 'wo.my.full']) {
    assert.doesNotMatch(t(key, E.errorParams(key)), /\{|--/, key);
  }
  assert.equal(t('wo.my.err.tooLong', E.errorParams('wo.my.err.tooLong')), 'A workout lasts up to 4 hours.');
  assert.equal(t('wo.my.err.tooMany', E.errorParams('wo.my.err.tooMany')), 'A workout holds up to 60 steps.');
});

test('toWorkout and idFor: validated with the rider\'s knob, source custom, new ids unique in the list', () => {
  const draft = { ...D.blankDraft(), name: '  Sam   hills ', note: ' Legs! ',
    steps: [st('warmup', 300, 6), st('work', 120, 20, [100, 90]), st('rest', 60, null, null)] };
  const w = D.toWorkout(draft, { id: 'my-a', levels: 16 });
  assert.equal(w.name, 'Sam hills');
  assert.equal(w.note, 'Legs!');
  assert.equal(w.source, 'custom');
  assert.equal(w.intensity, 'steady');
  assert.deepEqual(w.steps.map((s) => s.level), [6, 16, null], 'clamped to a 16-level knob; your choice kept');
  assert.deepEqual(w.steps[1].cadence, [90, 100]);
  assert.equal(D.toWorkout(draft, { id: 'my-a', levels: 24 }).steps[1].level, 20, 'a 24-level knob keeps 20');
  assert.deepEqual(W.validateWorkout(w), w, 'what Save stores validates unchanged');
  assert.equal(D.toWorkout({ ...draft, name: '' }, { id: 'my-a', levels: 16 }), null);
  // ids: a new workout gets one unique in the list, an edit keeps its own
  const now = 36 ** 3;
  const list = [mine('my-1000', 'A'), mine('my-1000-2', 'B')];
  assert.equal(D.idFor({ ...draft, id: null }, list, now), 'my-1000-3');
  assert.equal(D.idFor({ ...draft, id: 'my-xyz' }, list, now), 'my-xyz');
  const ids = new Set();
  let l = [];
  for (let i = 0; i < 30; i += 1) {   // thirty saves in the same millisecond still get thirty ids
    const id = D.idFor({ ...draft, id: null }, l, now);
    l = D.putWorkout(l, D.toWorkout(draft, { id, levels: 16 }));
    ids.add(id);
  }
  assert.equal(ids.size, 30);
  assert.equal(l.length, 30);
});

// ---- library copies ------------------------------------------------------------------------------------------

test('libraryCopy: "Copy of Pyramid", absolute knob levels worked out from the usual level, note and intensity kept', () => {
  const d = D.libraryCopy('pyramid', t, { base: 8, levels: 16 });
  const lib = W.libraryWorkout('pyramid', t);
  assert.equal(d.id, null, 'a new workout until Save');
  assert.equal(d.name, 'Copy of Pyramid');
  assert.equal(d.note, lib.note);
  assert.equal(d.intensity, 'hard');
  assert.equal(d.steps.length, lib.steps.length);
  assert.ok(d.steps.every((s) => s.offset === null && Number.isInteger(s.level)), 'levels, not offsets');
  assert.deepEqual(d.steps.map((s) => s.level), lib.steps.map((s) => 8 + s.offset));
  assert.deepEqual(d.steps.map((s) => s.sec), lib.steps.map((s) => s.sec));
  assert.equal(W.workoutSec(d), 32 * 60);
  const high = D.libraryCopy('hill-repeats', t, { base: 15, levels: 16 });
  assert.ok(high.steps.every((s) => s.level >= 1 && s.level <= 16), 'kept on the knob');
  assert.equal(Math.max(...high.steps.map((s) => s.level)), 16);
  const low = D.libraryCopy('recovery-15', t, { base: 2, levels: 16 });
  assert.equal(Math.min(...low.steps.map((s) => s.level)), 1);
  const big = D.libraryCopy('hill-repeats', t, { base: 18, levels: 24 });
  assert.equal(Math.max(...big.steps.map((s) => s.level)), 22, 'a 24-level knob: 18 + 4');
  // a name already in the list gets a number
  assert.equal(D.libraryCopy('pyramid', t, { ...RIDER, taken: ['Copy of Pyramid'] }).name, 'Copy of Pyramid 2');
  assert.equal(D.libraryCopy('pyramid', t, { ...RIDER, taken: ['copy of pyramid', 'Copy of Pyramid 2'] }).name,
    'Copy of Pyramid 3', 'names compare without case');
  assert.equal(D.libraryCopy('nope', t, RIDER), null);
  // every library workout copies into a draft Save accepts
  for (const id of W.LIBRARY_IDS) {
    const c = D.libraryCopy(id, t, RIDER);
    assert.equal(D.saveErrors(c, { isNew: true, count: 0 }).ok, true, id);
    assert.ok(D.toWorkout(c, { id: 'my-x', levels: 16 }), id);
    assert.equal(D.isDirty(c, c), false, `${id}: a fresh copy is not changed yet`);
  }
});

test('draftOf: a saved workout to edit — offsets worked out, levels kept on the knob, a copy of its own', () => {
  const w = mine('my-a', 'Sam hills', [st('warmup', 300, 6), st('work', 120, 20), { kind: 'rest', sec: 60, level: null,
    offset: -2, cadence: null }]);
  const d = D.draftOf(w, { base: 8, levels: 16 });
  assert.equal(d.id, 'my-a');
  assert.deepEqual(d.steps.map((s) => s.level), [6, 16, 6]);
  assert.ok(d.steps.every((s) => s.offset === null));
  d.steps[0].cadence[0] = 50;
  assert.equal(w.steps[0].cadence[0], 80, 'editing the draft never touches the saved workout');
});

// ---- the list of your workouts -----------------------------------------------------------------------------------

test('the list: save in place or at the end, delete + Undo in place, duplicate right after with a new id and name', () => {
  const a = mine('my-a', 'Sam hills');
  const b = mine('my-b', 'Tempo');
  const c = mine('my-c', 'Spin');
  let list = [a, b];
  list = D.putWorkout(list, c);
  assert.deepEqual(list.map((w) => w.id), ['my-a', 'my-b', 'my-c']);
  list = D.putWorkout(list, { ...b, name: 'Tempo 2' });
  assert.deepEqual(list.map((w) => w.name), ['Sam hills', 'Tempo 2', 'Spin'], 'an edit keeps its place');
  const del = D.removeWorkout(list, 'my-b');
  assert.deepEqual(del.list.map((w) => w.id), ['my-a', 'my-c']);
  assert.equal(del.index, 1);
  assert.deepEqual(D.restoreWorkout(del.list, del.removed, del.index).map((w) => w.id), ['my-a', 'my-b', 'my-c']);
  assert.equal(D.restoreWorkout(list, del.removed, 1), null, 'its id is back already');
  assert.equal(D.removeWorkout(list, 'nope').removed, null);
  const dup = D.duplicateWorkout(list, 'my-a', { now: 36 ** 3, t });
  assert.deepEqual(dup.list.map((w) => w.name), ['Sam hills', 'Copy of Sam hills', 'Tempo 2', 'Spin']);
  assert.equal(dup.workout.id, 'my-1000');
  assert.notEqual(dup.workout.steps, a.steps);
  const again = D.duplicateWorkout(dup.list, 'my-a', { now: 36 ** 3, t });
  assert.equal(again.workout.name, 'Copy of Sam hills 2');
  assert.equal(again.workout.id, 'my-1000-2', 'unique id in the same millisecond');
  assert.equal(D.duplicateWorkout(list, 'nope', { now: 1, t }), null);
  assert.equal(new Set(again.list.map((w) => w.id)).size, again.list.length);
});

test('check fix: Duplicate copies a stored workout step for step — an offset stays an offset', () => {
  // the editor stores absolute levels only, but settings accept a custom workout with offsets (validateTraining)
  const lib = W.libraryWorkout('pyramid', t);
  const stored = W.validateWorkout({ ...lib, id: 'my-lib', name: 'Sam pyramid', source: 'custom' });
  const s = patchSettings(mergeSettings({}), { training: { custom: [stored] } });
  assert.equal(s.training.custom[0].steps[1].offset, 1, 'settings keep it');
  const dup = D.duplicateWorkout(s.training.custom, 'my-lib', { now: 36 ** 3, t });
  assert.deepEqual(dup.workout.steps, stored.steps, 'the same steps: offsets, levels and cadences');
  assert.ok(dup.workout.steps.every((x, i) => x !== stored.steps[i] && x.cadence !== stored.steps[i].cadence),
    'copies, not shared objects');
  assert.ok(dup.workout.steps.every((x) => x.level === null && Number.isInteger(x.offset)), 'never "your choice"');
  assert.deepEqual(W.validateWorkout(dup.workout), dup.workout, 'the copy is a valid workout as it is');
  // an absolute level stays one, a free target stays free
  const own = mine('my-a', 'Sam hills', [st('work', 120, 9), st('rest', 60, null, null)]);
  assert.deepEqual(D.duplicateWorkout([own], 'my-a', { now: 1, t }).workout.steps, own.steps);
});

test('the 30 cap: no new workout, no duplicate, no Undo into a full list; settings keep the first 30', () => {
  const full = Array.from({ length: 30 }, (_, i) => mine(`my-${i}`, `W${i}`));
  assert.equal(D.isFull(full), true);
  assert.equal(D.isFull(full.slice(1)), false);
  assert.equal(D.putWorkout(full, mine('my-new', 'New')).length, 30, 'a new one is not added');
  assert.equal(D.putWorkout(full, { ...full[4], name: 'Renamed' })[4].name, 'Renamed', 'an edit still saves');
  assert.equal(D.duplicateWorkout(full, 'my-3', { now: 5, t }), null);
  assert.equal(D.restoreWorkout(full, mine('my-x', 'X'), 0), null);
  const s = patchSettings(mergeSettings({}), { training: { custom: [...full, mine('my-31', 'Extra')] } });
  assert.equal(s.training.custom.length, 30);
});

test('uniqueName / cleanName: as Save stores names (40 characters), a number when taken, never half a character', () => {
  assert.equal(D.cleanName('  Sam   hills  '), 'Sam hills');
  assert.equal(D.cleanName(null), '');
  assert.equal(D.cleanName('x'.repeat(50)).length, 40);
  assert.equal(D.uniqueName('Sam hills', ['Tempo']), 'Sam hills');
  assert.equal(D.uniqueName('Sam hills', ['SAM HILLS']), 'Sam hills 2');
  const long = `Copy of ${'Hill repeats on a Sunday morning'}`;   // 40 characters
  assert.equal(long.length, 40);
  const n2 = D.uniqueName(long, [long]);
  assert.equal(n2.length, 40);
  assert.ok(n2.endsWith(' 2'));
  const emoji = `${'a'.repeat(38)}🚲`;   // 40 UTF-16 units
  assert.equal(D.uniqueName(emoji, [emoji]), `${'a'.repeat(38)} 2`, 'the bike is dropped whole');
  assert.equal(D.cleanName(`${'a'.repeat(39)}🚲`), 'a'.repeat(39), 'cut before a character that does not fit');
});

// ---- text helpers of js/ui/workout-editor.js -----------------------------------------------------------------

test('texts: the Settings value, list rows, step lines, accessible names and the live total', () => {
  assert.equal(E.workoutsValueText([]), 'None yet');
  assert.equal(E.workoutsValueText(null), 'None yet');
  assert.equal(E.workoutsValueText([mine('my-a', 'A')]), '1 workout');
  assert.equal(E.workoutsValueText([mine('my-a', 'A'), mine('my-b', 'B'), mine('my-c', 'C')]), '3 workouts');
  assert.equal(E.durationText(32 * 60), '32 min');
  assert.equal(E.durationText(32 * 60 + 40), '33 min', 'minutes rounded');
  assert.equal(E.durationText(40), '0:40', 'the clock under a minute');
  assert.equal(E.workoutMetaText(W.libraryWorkout('pyramid', t)), '32 min · 15 steps');
  assert.equal(E.workoutMetaText(mine('my-a', 'A')), '10 min · 1 step');
  assert.equal(E.kindText('cooldown'), 'Cool-down');
  assert.equal(E.stepLineText(st('work', 120, 9, [80, 90])), '2:00 · level 9 · 80–90 rpm');
  assert.equal(E.stepLineText(st('rest', 45, null, null)), '0:45 · level: your choice · cadence: your choice');
  assert.equal(E.stepAriaText(st('work', 120, 9, [80, 90]), 3), 'Step 3, Work, 2:00, level 9, 80 to 90 rpm');
  assert.equal(E.stepAriaText(st('warmup', 300, null, null), 1),
    'Step 1, Warm-up, 5:00, level: your choice, cadence: your choice');
  assert.equal(E.totalText([st('work', 1800), st('rest', 120)]), 'Total 32:00 · 2 steps');
  assert.equal(E.totalText([st('work', 3600), st('work', 1200)]), 'Total 1:20:00 · 2 steps');
  assert.equal(E.totalText([st('work', 60)]), 'Total 1:00 · 1 step');
  assert.equal(t('wo.my.copyName', { name: 'Pyramid' }), 'Copy of Pyramid');
  assert.equal(t('wo.my.next', { name: 'Sam hills' }), 'Sam hills is your next ride.');
  assert.equal(t('wo.my.repeat.done', { n: 1 }), 'Added 1 step.');
  assert.equal(t('wo.my.repeat.run', { n: 2, time: '3:00' }), '2 steps, 3:00 each time');
});

// ---- the shared model: two fixes this feature needed ---------------------------------------------------------

test('fix: a knob level above 16 survives settings, the ride goal and the recorder (a 20-level knob)', () => {
  const w = mine('my-a', 'Sam hills', [st('warmup', 300, 12), st('work', 120, 18), st('cooldown', 300, 12)]);
  const s = patchSettings(mergeSettings({ bike: { levels: 20 } }), { training: { custom: [w] } });
  assert.deepEqual(s.training.custom[0].steps.map((x) => x.level), [12, 18, 12], 'was clamped to 16 on save');
  assert.equal(validateRideGoal(W.workoutGoal(w)).workout.steps[1].level, 18);
  const r = rig({ settings: { bike: { levels: 20 }, goals: { ride: W.workoutGoal(w) } } });
  assert.equal(r.rec.goal.workout.steps[1].level, 18, 'the recorder keeps it for the live engine');
  assert.equal(W.validateWorkout(w).steps[1].level, 18);
  assert.equal(W.validateWorkout({ ...w, steps: [st('work', 60, 40)] }).steps[0].level, 32, 'at most the top knob size');
  assert.equal(W.WORKOUT_LIMITS.levels, 32);
  // a ride fits the workout to the rider's knob
  assert.deepEqual(W.resolveWorkout(w, { base: 8, levels: 16 }).steps.map((x) => x.level), [12, 16, 12]);
});

test('fix: a ride goal saved into settings becomes the next ride\'s, even after a Today chip (js/app.js)', () => {
  assert.equal(setsRideGoal({ goals: { ride: { type: 'free' } } }), true);
  assert.equal(setsRideGoal({ goals: { ride: null } }), true);
  for (const p of [{ goals: { weeklyMinutes: 150 } }, { bike: { level: 9 } }, null, undefined, 'goals', { goals: null }]) {
    assert.equal(setsRideGoal(p), false, JSON.stringify(p));
  }
  const goal = W.workoutGoal(mine('my-a', 'Sam hills'));
  // a Today chip went through ctx.setGoal (the recorder's idle goal + settings) …
  const r = rig({});
  r.rec.setGoal({ type: 'time', value: 1800, zone: null });
  r.patch({ goals: { ride: { type: 'time', value: 1800, zone: null } } });
  // … then "Ride" in My workouts (or a plan, the coach pick) saves the workout goal into settings
  const patch = { goals: { ride: goal } };
  r.patch(patch);
  assert.equal(r.rec.goal.type, 'time', 'without the hook the chip would win');
  if (setsRideGoal(patch)) r.rec.setGoal(r.getSettings().goals.ride);   // what saveSettings() does now
  assert.equal(r.rec.goal.type, 'workout');
  assert.equal(r.rec.goal.workout.name, 'Sam hills');
  r.run(10, { cadence: 85 });
  assert.equal(r.rec.state, 'riding');
  assert.equal(r.rec.goal.workout.id, 'my-a', 'the next ride takes it');
});

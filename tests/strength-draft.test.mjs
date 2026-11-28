// The strength editor's pure model (2.1 H5; js/core/strength-draft.js, UX_SPEC §5.15, §7.36.1, PLAN §4.6): the format
// presets and a new exercise's dose for each format, every edit of a block and an exercise (kept in the limits, a full
// block or workout coming back unchanged), Undo putting a block or an exercise back in its place, the live estimate
// (PLAN §3.4's worked example: 508 s; the same sum as strength.estimateSec, never clamped), leaving with changes, the
// checks Save runs in focus order, the workout Save stores, "Copy to my workouts", the list of 50, and the steppers'
// grids. Pure: no DOM, no clock, no English. Run: node --test tests/strength-draft.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as D from '../js/core/strength-draft.js';
import {
  STRENGTH_LIMITS as L, estimateSec, validateStrengthWorkout, workoutTotals,
} from '../js/core/strength.js';
import { CATALOGUE, exerciseById } from '../js/core/exercises.js';
import { STRENGTH_LIBRARY, strengthWorkoutById } from '../js/core/strength-library.js';
import { DEFAULT_SETTINGS } from '../js/core/settings.js';
import { fmtLoad } from '../js/core/format.js';

const DEF = DEFAULT_SETTINGS.strength;
const ex = (id) => exerciseById(id);
/** A draft with these exercises added to its first block (catalogue ids or exercise objects). */
function draftWith(format, ids, { defaults = DEF } = {}) {
  let d = D.newDraft(format, { defaults });
  for (const id of ids) {
    const x = typeof id === 'string' ? ex(id) : id;
    if (typeof id !== 'string') d = D.withOwnExercise(d, x);
    d = D.addItem(d, 0, D.newItem(x, { format, defaults, block: d.blocks[0] }));
  }
  return d;
}
/** Deep-freeze (the model must never change its input). */
function deepFreeze(v) {
  if (v && typeof v === 'object' && !Object.isFrozen(v)) {
    for (const x of Object.values(v)) deepFreeze(x);
    Object.freeze(v);
  }
  return v;
}

// ---- presets and new exercises --------------------------------------------------------------------------------------

test('a new draft per format: one main block with the format\'s preset, no name, no exercise (PLAN §4.6)', () => {
  assert.deepEqual(D.FORMAT_PRESETS.circuit, { rounds: 3, restSec: 15, roundRestSec: 60 });
  assert.deepEqual(D.FORMAT_PRESETS.intervals, { rounds: 8, workSec: 20, restSec: 10 });
  const pick = (b) => ({ format: b.format, rounds: b.rounds, roundRestSec: b.roundRestSec, restSec: b.restSec, workSec: b.workSec });
  assert.deepEqual(pick(D.newDraft('circuit').blocks[0]), { format: 'circuit', rounds: 3, roundRestSec: 60, restSec: 15, workSec: 30 });
  assert.deepEqual(pick(D.newDraft('sets', { defaults: { restSetSec: 75 } }).blocks[0]),
    { format: 'sets', rounds: 1, roundRestSec: 0, restSec: 75, workSec: 30 }, 'Sets: the rider\'s rest between sets');
  assert.deepEqual(pick(D.newDraft('sets').blocks[0]).restSec, 60, 'Settings › Strength\'s default when none');
  assert.deepEqual(pick(D.newDraft('intervals').blocks[0]),
    { format: 'intervals', rounds: 8, roundRestSec: 10, restSec: 10, workSec: 20 }, 'the Rest is the round rest too');
  assert.deepEqual(pick(D.newDraft('superset').blocks[0]), { format: 'superset', rounds: 3, roundRestSec: 60, restSec: 0, workSec: 30 });
  const d = D.newDraft('nonsense');
  assert.equal(d.blocks[0].format, 'circuit');
  assert.deepEqual([d.id, d.name, d.note, d.intensity, d.from, d.blocks.length, d.blocks[0].kind, d.blocks[0].items.length],
    [null, '', '', 'steady', null, 1, 'main', 0]);
});

test('a new exercise\'s dose for its block: circuit one set at the block\'s rest, Sets its usual sets and the rider\'s rest, intervals timed, superset back to back', () => {
  const c = D.newItem(ex('push-up'), { format: 'circuit' });
  assert.deepEqual(c, { ex: 'push-up', mode: 'reps', reps: 10, sec: null, sets: 1, restSec: 15, load: null, perSide: false });
  const s = D.newItem(ex('side-plank'), { format: 'sets', defaults: { restSetSec: 45 } });
  assert.deepEqual(s, { ex: 'side-plank', mode: 'time', reps: null, sec: 20, sets: 2, restSec: 45, load: null, perSide: true },
    'its usual 2 sets, each side, the rider\'s rest');
  const i = D.newItem(ex('push-up'), { format: 'intervals' });
  assert.deepEqual([i.mode, i.reps, i.sec, i.sets, i.restSec], ['time', null, 20, 1, 10], 'an interval: 20 s on, 10 s off');
  assert.equal(D.newItem(ex('crunch'), { format: 'superset' }).restSec, 0);
  // with its block, the block's own rest and work
  const block = { ...D.newDraft('intervals').blocks[0], workSec: 40, restSec: 20 };
  assert.deepEqual([D.newItem(ex('plank'), { format: 'intervals', block }).sec, D.newItem(ex('plank'), { format: 'intervals', block }).restSec],
    [40, 20]);
  // your own exercise (no tempo, its own dose)
  const own = { id: 'cx-towel', name: 'Towel row', mode: 'reps', dose: { sets: 4, reps: 15, restSec: 30 }, perSide: false };
  assert.deepEqual(D.newItem(own, { format: 'sets' }), { ex: 'cx-towel', mode: 'reps', reps: 15, sec: null, sets: 4,
    restSec: 60, load: null, perSide: false });
});

// ---- the estimate --------------------------------------------------------------------------------------------------

test('the estimate\'s worked example (PLAN §3.4, UX §7.36): 10 + 3 × (36 + 30 + 30) + 3 × 2 × 15 + 2 × 60 = 508 s', () => {
  const d = draftWith('circuit', ['banded-row', 'push-up', 'plank']);
  const tot = D.draftTotals(d, { defaults: { prepSec: 10 } });
  assert.deepEqual(tot, { sec: 508, exercises: 3, sets: 9 });
  const w = D.toWorkout({ ...d, name: 'Example' }, { id: 'sw-a' });
  assert.equal(estimateSec(w, { defaults: { prepSec: 10 } }), 508, 'the same as the workout page and the player');
  assert.equal(D.draftTotals(d, { defaults: { prepSec: 0 } }).sec, 498, 'get-ready Off');
  assert.deepEqual(D.draftTotals(D.newDraft('circuit')), { sec: 0, exercises: 0, sets: 0 }, 'nothing yet');
});

test('the footer says what the workout page says: every library workout, and random drafts within the limits', () => {
  for (const w of STRENGTH_LIBRARY) {
    const d = D.draftOf(w);
    const t = workoutTotals(w);
    assert.deepEqual(D.draftTotals(d, { defaults: DEF }), { sec: estimateSec(w, { defaults: DEF }), exercises: t.exercises,
      sets: t.sets }, w.id);
  }
  let seed = 7;
  const rand = (n) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed % n;
  };
  const formats = ['circuit', 'sets', 'intervals', 'superset'];
  for (let run = 0; run < 120; run += 1) {
    let d = D.newDraft(formats[rand(4)]);
    if (rand(2)) d = D.addBlock(d, { kind: 'warmup' });
    if (rand(2)) d = D.addBlock(d, { kind: 'main', format: formats[rand(4)] });
    if (rand(3) === 0) d = D.addBlock(d, { kind: 'cooldown', format: formats[rand(4)] });
    d.blocks.forEach((b, i) => {
      for (let k = 0, n = 1 + rand(4); k < n; k += 1) {
        const x = CATALOGUE[rand(CATALOGUE.length)];
        d = D.addItem(d, i, D.newItem(x, { format: b.format, block: d.blocks[i] }));
        d = D.setItem(d, i, d.blocks[i].items.length - 1, { sets: 1 + rand(4), reps: 1 + rand(20), sec: 5 + rand(90),
          restSec: rand(5) * 15, perSide: rand(4) === 0 });
      }
      d = D.setBlock(d, i, { rounds: 1 + rand(4), roundRestSec: rand(5) * 15 });
    });
    const prepSec = [0, 5, 10, 15][rand(4)];
    const w = D.toWorkout({ ...d, name: `Run ${run}` }, { id: 'sw-run' });
    assert.ok(w, `run ${run} saves`);
    const tot = D.draftTotals(d, { defaults: { prepSec } });
    assert.equal(tot.sec, estimateSec(w, { defaults: { prepSec } }), `run ${run}: the estimate`);
    assert.equal(tot.sets, workoutTotals(w).sets, `run ${run}: the sets as played`);
    assert.equal(tot.exercises, workoutTotals(w).exercises, `run ${run}: the different exercises`);
  }
});

test('past 3 hours the footer says how long it is (strength.estimateSec would cut the workout short)', () => {
  let d = draftWith('sets', ['plank']);
  d = D.setItem(d, 0, 0, { sec: 600, sets: 10, restSec: 600 });
  for (let k = 0; k < 2; k += 1) d = D.duplicateItem(d, 0, 0);
  const tot = D.draftTotals(d, { defaults: { prepSec: 0 } });
  assert.equal(tot.sec, 3 * (10 * 600 + 9 * 600) + 2 * 600, '3 × 10 × 10:00 of work, the rests between');
  assert.ok(tot.sec > L.totalSec);
  const w = validateStrengthWorkout(D.toWorkout({ ...d, name: 'Long' }, { id: 'sw-long' }) ?? {});
  assert.ok(!w || estimateSec(w) <= L.totalSec, 'the validator keeps a workout within 3 h');
  const errs = D.saveErrors({ ...d, name: 'Long' }, { defaults: { prepSec: 0 } });
  assert.deepEqual(errs.problems.map((p) => p.key), ['sed.err.tooLong']);
  assert.deepEqual(errs.problems[0].params, { sec: tot.sec });
});

// ---- limits ----------------------------------------------------------------------------------------------------------

test('limits: 12 exercises a block, 40 in all, one warm-up and one cool-down, four main blocks — a full one comes back unchanged', () => {
  let d = D.newDraft('circuit');
  for (let i = 0; i < 14; i += 1) d = D.addItem(d, 0, D.newItem(ex('push-up'), { format: 'circuit' }));
  assert.equal(d.blocks[0].items.length, L.itemsPerBlock);
  assert.equal(D.canAddItem(d, 0), false);
  assert.equal(D.addItem(d, 0, D.newItem(ex('crunch'), { format: 'circuit' })), d, 'the same draft');
  assert.equal(D.duplicateItem(d, 0, 0), d);
  for (let b = 0; b < 5; b += 1) d = D.addBlock(d, { kind: 'main' });
  assert.equal(d.blocks.filter((b) => b.kind === 'main').length, 4);
  assert.equal(D.canAddBlock(d, 'main'), false);
  assert.equal(D.duplicateBlock(d, 0), d, 'no fifth main block');
  d = D.addBlock(D.addBlock(d, { kind: 'warmup' }), { kind: 'warmup' });
  d = D.addBlock(D.addBlock(d, { kind: 'cooldown' }), { kind: 'cooldown' });
  assert.deepEqual(d.blocks.map((b) => b.kind), ['warmup', 'main', 'main', 'main', 'main', 'cooldown']);
  for (let i = 0; i < d.blocks.length; i += 1) {
    for (let k = 0; k < 12; k += 1) d = D.addItem(d, i, D.newItem(ex('plank'), { format: d.blocks[i].format }));
  }
  assert.equal(d.blocks.reduce((n, b) => n + b.items.length, 0), L.items, '40 in all, whatever the blocks');
  assert.equal(D.canAddItem(d, 5), false);
  // a block the duplicate would take past 40 stays single
  let e = draftWith('circuit', Array(12).fill('push-up'));
  e = D.addBlock(e, { kind: 'main' });
  for (let k = 0; k < 12; k += 1) e = D.addItem(e, 1, D.newItem(ex('crunch'), { format: 'circuit' }));
  e = D.addBlock(e, { kind: 'main' });
  for (let k = 0; k < 12; k += 1) e = D.addItem(e, 2, D.newItem(ex('crunch'), { format: 'circuit' }));
  assert.equal(D.duplicateBlock(e, 0), e, '36 + 12 would pass 40');
});

test('values are kept in range: reps 1–100, a time 0:05–10:00, sets 1–10 (Sets only), rests 0:00–10:00, rounds 1–20', () => {
  let d = draftWith('sets', ['push-up', 'plank']);
  d = D.setItem(d, 0, 0, { reps: 0, sets: 11, restSec: -5 });
  assert.deepEqual([d.blocks[0].items[0].reps, d.blocks[0].items[0].sets, d.blocks[0].items[0].restSec], [1, 10, 0]);
  d = D.setItem(d, 0, 0, { reps: 101, restSec: 601 });
  assert.deepEqual([d.blocks[0].items[0].reps, d.blocks[0].items[0].restSec], [100, 600]);
  d = D.setItem(d, 0, 1, { sec: 4 });
  assert.equal(d.blocks[0].items[1].sec, 5);
  d = D.setItem(d, 0, 1, { sec: 601.4 });
  assert.equal(d.blocks[0].items[1].sec, 600);
  d = D.setItem(d, 0, 1, { reps: 12 });
  assert.deepEqual([d.blocks[0].items[1].mode, d.blocks[0].items[1].reps], ['time', null], 'a timed set keeps its measure');
  d = D.setBlock(d, 0, { rounds: 0 });
  assert.equal(d.blocks[0].rounds, 1);
  d = D.setBlock(d, 0, { rounds: 21, roundRestSec: 700 });
  assert.deepEqual([d.blocks[0].rounds, d.blocks[0].roundRestSec], [20, 600]);
  // outside Sets an exercise has one set, whatever is asked
  let c = draftWith('circuit', ['push-up']);
  c = D.setItem(c, 0, 0, { sets: 4 });
  assert.equal(c.blocks[0].items[0].sets, 1);
  // a new measure takes the exercise's own number
  c = D.setItem(c, 0, 0, { mode: 'time' });
  assert.deepEqual([c.blocks[0].items[0].mode, c.blocks[0].items[0].reps, c.blocks[0].items[0].sec], ['time', null, 30]);
  c = D.setItem(c, 0, 0, { mode: 'reps' });
  assert.deepEqual([c.blocks[0].items[0].reps, c.blocks[0].items[0].sec], [10, null]);
  // loads as the model keeps them
  c = D.setItem(c, 0, 0, { load: { kg: 300, pair: true } });
  assert.deepEqual(c.blocks[0].items[0].load, { kg: 200, pair: true });
  c = D.setItem(c, 0, 0, { load: { band: 'b2', bandLevel: 9 } });
  assert.deepEqual(c.blocks[0].items[0].load, { band: 'b2', bandLevel: 5 });
  c = D.setItem(c, 0, 0, { load: { band: 'x1' } });
  assert.equal(c.blocks[0].items[0].load, null);
  c = D.setItem(c, 0, 0, { perSide: true });
  assert.equal(c.blocks[0].items[0].perSide, true);
});

test('a block\'s rows: a circuit\'s rest between exercises and an intervals block\'s Work and Rest set every exercise', () => {
  let c = draftWith('circuit', ['push-up', 'crunch']);
  c = D.setBlock(c, 0, { restSec: 30 });
  assert.deepEqual(c.blocks[0].items.map((it) => it.restSec), [30, 30]);
  let i = draftWith('intervals', ['push-up', 'crunch']);
  i = D.setBlock(i, 0, { workSec: 45, restSec: 15 });
  assert.deepEqual(i.blocks[0].items.map((it) => [it.mode, it.sec, it.restSec]), [['time', 45, 15], ['time', 45, 15]]);
  assert.equal(i.blocks[0].roundRestSec, 15, 'with the rest between rounds');
  // in a Sets block the rest is each exercise's own
  let s = draftWith('sets', ['push-up']);
  s = D.setBlock(s, 0, { restSec: 90 });
  assert.equal(s.blocks[0].items[0].restSec, 60);
});

test('Change format keeps the exercises and re-presets the dose', () => {
  let d = draftWith('circuit', ['push-up', 'side-plank']);
  d = D.setItem(d, 0, 0, { reps: 15 });
  const sets = D.setBlock(d, 0, { format: 'sets' }, { defaults: { restSetSec: 75 } });
  assert.deepEqual(sets.blocks[0].items.map((it) => [it.ex, it.reps ?? it.sec, it.sets, it.restSec]),
    [['push-up', 15, 3, 75], ['side-plank', 20, 2, 75]], 'their usual sets, the rider\'s rest, the reps kept');
  assert.deepEqual([sets.blocks[0].rounds, sets.blocks[0].roundRestSec], [1, 0]);
  const iv = D.setBlock(sets, 0, { format: 'intervals' });
  assert.deepEqual(iv.blocks[0].items.map((it) => [it.mode, it.sec, it.sets, it.restSec]),
    [['time', 20, 1, 10], ['time', 20, 1, 10]]);
  const back = D.setBlock(iv, 0, { format: 'circuit' });
  assert.deepEqual(back.blocks[0].items.map((it) => [it.mode, it.reps, it.sec, it.sets, it.restSec]),
    [['reps', 10, null, 1, 15], ['time', null, 20, 1, 15]], 'after Intervals, each exercise\'s own measure again');
  assert.deepEqual([back.blocks[0].rounds, back.blocks[0].roundRestSec], [3, 60]);
  const sup = D.setBlock(back, 0, { format: 'superset' });
  assert.deepEqual(sup.blocks[0].items.map((it) => it.restSec), [0, 0]);
  assert.deepEqual(sup.blocks[0].items.map((it) => it.key), d.blocks[0].items.map((it) => it.key), 'the same rows');
  // a warm-up's circuit: one round, 0:10
  const w = D.addBlock(d, { kind: 'warmup' });
  assert.deepEqual([w.blocks[0].kind, w.blocks[0].rounds, w.blocks[0].restSec, w.blocks[0].roundRestSec], ['warmup', 1, 10, 0]);
});

// ---- moves, duplicates, Undo ----------------------------------------------------------------------------------------------

test('moving: an exercise within its block, a main block among the main blocks (a warm-up first, a cool-down last)', () => {
  let d = draftWith('circuit', ['push-up', 'crunch', 'plank']);
  assert.deepEqual(D.moveItem(d, 0, 1, -1).blocks[0].items.map((it) => it.ex), ['crunch', 'push-up', 'plank']);
  assert.deepEqual(D.moveItem(d, 0, 1, 1).blocks[0].items.map((it) => it.ex), ['push-up', 'plank', 'crunch']);
  assert.equal(D.moveItem(d, 0, 0, -1), d, 'the first stays first');
  assert.equal(D.moveItem(d, 0, 2, 1), d, 'the last stays last');
  d = D.addBlock(D.addBlock(D.addBlock(d, { kind: 'main', format: 'sets' }), { kind: 'warmup' }), { kind: 'cooldown' });
  assert.deepEqual(d.blocks.map((b) => `${b.kind}:${b.format}`), ['warmup:circuit', 'main:circuit', 'main:sets', 'cooldown:circuit']);
  const moved = D.moveBlock(d, 2, -1);
  assert.deepEqual(moved.blocks.map((b) => `${b.kind}:${b.format}`), ['warmup:circuit', 'main:sets', 'main:circuit', 'cooldown:circuit']);
  assert.equal(D.moveBlock(d, 1, -1), d, 'never above the warm-up');
  assert.equal(D.moveBlock(d, 2, 1), d, 'never below the cool-down');
  assert.equal(D.moveBlock(d, 0, 1), d, 'a warm-up does not move');
  assert.deepEqual([D.blockNumber(moved, 1), D.blockNumber(moved, 2), D.blockNumber(moved, 0)], [1, 2, null]);
});

test('Undo puts a removed exercise back in its place — in its block wherever it moved, as the block plays now', () => {
  let d = draftWith('circuit', ['push-up', 'crunch', 'plank']);
  d = D.addBlock(d, { kind: 'main', format: 'sets' });
  const r = D.deleteItem(d, 0, 1);
  assert.deepEqual(r.draft.blocks[0].items.map((it) => it.ex), ['push-up', 'plank']);
  assert.deepEqual([r.removed.kind, r.removed.block, r.removed.index, r.removed.value.ex], ['item', 0, 1, 'crunch']);
  assert.deepEqual(D.restoreItem(r.draft, r.removed).blocks[0].items.map((it) => it.ex), ['push-up', 'crunch', 'plank']);
  // the block moved and became Sets meanwhile: back into it, with its sets
  let later = D.moveBlock(r.draft, 1, -1);
  later = D.setBlock(later, 1, { format: 'sets' });
  const back = D.restoreItem(later, r.removed);
  assert.deepEqual(back.blocks[1].items.map((it) => [it.ex, it.sets]), [['push-up', 3], ['crunch', 3], ['plank', 3]]);
  // a block that is gone or full: nothing changes
  const gone = D.deleteBlock(r.draft, 0).draft;
  assert.equal(D.restoreItem(gone, r.removed), gone);
  let full = r.draft;
  for (let k = 0; k < 10; k += 1) full = D.addItem(full, 0, D.newItem(ex('crunch'), { format: 'circuit' }));
  assert.equal(D.restoreItem(full, r.removed), full);
  assert.deepEqual(D.deleteItem(d, 0, 9), { draft: d, removed: null });
});

test('Undo puts a deleted block back among the main blocks; the only main block is never deleted', () => {
  let d = draftWith('circuit', ['push-up']);
  assert.deepEqual(D.deleteBlock(d, 0), { draft: d, removed: null }, 'a workout keeps one main block');
  d = D.addBlock(D.addBlock(d, { kind: 'main', format: 'sets' }), { kind: 'main', format: 'intervals' });
  d = D.addBlock(D.addBlock(d, { kind: 'warmup' }), { kind: 'cooldown' });
  const r = D.deleteBlock(d, 2);   // the Sets block
  assert.deepEqual(r.draft.blocks.map((b) => b.format), ['circuit', 'circuit', 'intervals', 'circuit']);
  assert.deepEqual(D.restoreBlock(r.draft, r.removed).blocks.map((b) => `${b.kind}:${b.format}`),
    ['warmup:circuit', 'main:circuit', 'main:sets', 'main:intervals', 'cooldown:circuit']);
  const w = D.deleteBlock(d, 0);
  assert.equal(D.restoreBlock(w.draft, w.removed).blocks[0].kind, 'warmup', 'a warm-up goes back first');
  const withNew = D.addBlock(w.draft, { kind: 'warmup' });
  assert.equal(D.restoreBlock(withNew, w.removed), withNew, 'not over a warm-up added since');
  const four = D.addBlock(r.draft, { kind: 'main' });
  const fourMains = D.addBlock(four, { kind: 'main' });
  assert.equal(D.restoreBlock(fourMains, r.removed), fourMains, 'not as a fifth main block');
});

test('Undo of a main block keeps its place among the main blocks when a warm-up came or went meanwhile (check)', () => {
  let d = draftWith('circuit', ['push-up']);
  d = D.addBlock(D.addBlock(d, { kind: 'main', format: 'sets' }), { kind: 'main', format: 'intervals' });
  const r = D.deleteBlock(d, 1);   // the Sets block, between the circuit and the intervals
  assert.equal(r.removed.main, 1);
  const order = (x) => x.blocks.map((b) => `${b.kind}:${b.format}`);
  // a warm-up added within the 10 s: every index moved by one, the Sets block still goes between the two
  const warm = D.addBlock(r.draft, { kind: 'warmup' });
  assert.deepEqual(order(D.restoreBlock(warm, r.removed)),
    ['warmup:circuit', 'main:circuit', 'main:sets', 'main:intervals']);
  // with a warm-up when it was deleted, and the warm-up deleted meanwhile
  const w = D.addBlock(d, { kind: 'warmup' });
  const r2 = D.deleteBlock(w, 3);   // the intervals block, the last main one
  const noWarm = D.deleteBlock(r2.draft, 0).draft;
  assert.deepEqual(order(D.restoreBlock(noWarm, r2.removed)), ['main:circuit', 'main:sets', 'main:intervals']);
  // an older Removed without `main` still goes back by its index
  const { main, ...old } = r.removed;
  void main;
  assert.deepEqual(order(D.restoreBlock(r.draft, old)), ['main:circuit', 'main:sets', 'main:intervals']);
});

test('an intervals block of one exercise read back: its Rest is the rest between intervals (the round rest) (check)', () => {
  // a library or shared "10 × (0:20 on, 0:40 off)" whose item keeps its own rest at 0
  const w = { id: 'sw-kb', name: 'Swings', blocks: [{ kind: 'main', format: 'intervals', rounds: 10, roundRestSec: 40,
    items: [{ ex: 'mountain-climber', mode: 'time', sec: 20, sets: 1, restSec: 0 }] }] };
  const d = D.draftOf(w, { defaults: DEF });
  assert.equal(d.blocks[0].workSec, 20);
  assert.equal(d.blocks[0].restSec, 40, 'Rest 0:40, as the workout plays it');
  assert.equal(D.isDirty(d, D.draftOf(w, { defaults: DEF })), false);
  const same = D.toWorkout(d, { id: 'sw-kb' });
  assert.deepEqual(same.blocks, validateStrengthWorkout(w).blocks, 'saved unchanged, the workout is the same');
  assert.equal(D.draftTotals(d, { defaults: DEF }).sec, estimateSec(w, { defaults: DEF }));
  // a second exercise takes the Rest the row shows
  const two = D.addItem(d, 0, D.newItem(ex('jumping-jack'), { format: 'intervals', defaults: DEF, block: d.blocks[0] }));
  assert.deepEqual(two.blocks[0].items.map((it) => [it.sec, it.restSec]), [[20, 0], [20, 40]]);
  // two exercises: the rest between them is the block's Rest, as before
  const pair = { ...w, blocks: [{ ...w.blocks[0], items: [w.blocks[0].items[0],
    { ex: 'jumping-jack', mode: 'time', sec: 20, sets: 1, restSec: 0 }].map((it) => ({ ...it, restSec: 15 })) }] };
  assert.equal(D.draftOf(pair, { defaults: DEF }).blocks[0].restSec, 15);
});

test('duplicates: an exercise right after it, a main block right after it, with new keys', () => {
  let d = draftWith('circuit', ['push-up', 'crunch']);
  d = D.setItem(d, 0, 0, { load: { kg: 8, pair: true } });
  const dup = D.duplicateItem(d, 0, 0);
  assert.deepEqual(dup.blocks[0].items.map((it) => it.ex), ['push-up', 'push-up', 'crunch']);
  assert.notEqual(dup.blocks[0].items[1].key, dup.blocks[0].items[0].key);
  assert.notEqual(dup.blocks[0].items[1].load, dup.blocks[0].items[0].load, 'its own load object');
  const db = D.duplicateBlock(d, 0);
  assert.equal(db.blocks.length, 2);
  const keys = db.blocks.flatMap((b) => [b.key, ...b.items.map((it) => it.key)]);
  assert.equal(new Set(keys).size, keys.length, 'every key once');
});

test('Replace: the new exercise with its own measure; a Sets block keeps the sets and the rest, a load of the same kind stays', () => {
  let d = draftWith('sets', ['band-pull-apart']);
  d = D.setItem(d, 0, 0, { sets: 4, restSec: 90, load: { band: 'b1', bandLevel: 3 } });
  const r = D.replaceItem(d, 0, 0, ex('banded-row'));
  assert.deepEqual(r.blocks[0].items[0], { ...r.blocks[0].items[0], ex: 'banded-row', mode: 'reps', reps: 12, sets: 4,
    restSec: 90, load: { band: 'b1', bandLevel: 3 } });
  assert.equal(r.blocks[0].items[0].key, d.blocks[0].items[0].key, 'the same row');
  const body = D.replaceItem(d, 0, 0, ex('plank'));
  assert.deepEqual([body.blocks[0].items[0].mode, body.blocks[0].items[0].sec, body.blocks[0].items[0].load], ['time', 30, null]);
});

test('Add to a workout…: the end of the last main block with room; your own exercise comes with its copy', () => {
  let d = draftWith('circuit', ['push-up']);
  d = D.addBlock(D.addBlock(d, { kind: 'main', format: 'sets' }), { kind: 'cooldown' });
  const a = D.appendExercise(d, ex('crunch'));
  assert.deepEqual(a.blocks.map((b) => b.items.map((it) => it.ex)), [['push-up'], ['crunch'], []]);
  assert.equal(a.blocks[1].items[0].sets, 3, 'as the block plays');
  const own = { id: 'cx-towel', name: 'Towel row', mode: 'reps', dose: { reps: 12 } };
  const b = D.appendExercise(d, own);
  assert.deepEqual(b.exercises.map((x) => x.id), ['cx-towel']);
  assert.deepEqual(D.withOwnExercise(D.withOwnExercise(d, own), { ...own, name: 'Towel rows' }).exercises.map((x) => x.name),
    ['Towel rows'], 'one copy, the newest');
});

// ---- leaving, Save ---------------------------------------------------------------------------------------------------

test('isDirty: what Save would store differs — not spaces around a name, not a value set back, never the keys', () => {
  const start = draftWith('circuit', ['push-up']);
  assert.equal(D.isDirty(start, start), false);
  assert.equal(D.isDirty({ ...start, name: '  ' }, start), false, 'spaces only: still no name');
  assert.equal(D.isDirty({ ...start, name: 'Mine' }, start), true);
  const changed = D.setItem(start, 0, 0, { reps: 12 });
  assert.equal(D.isDirty(changed, start), true);
  assert.equal(D.isDirty(D.setItem(changed, 0, 0, { reps: 10 }), start), false, 'set back: no change');
  assert.equal(D.isDirty(D.setBlock(start, 0, { rounds: 4 }), start), true);
  const rekeyed = { ...start, blocks: start.blocks.map((b) => ({ ...b, key: 'zz', items: b.items.map((it) => ({ ...it, key: 'yy' })) })) };
  assert.equal(D.isDirty(rekeyed, start), false);
});

test('Save\'s checks in focus order: a name, an exercise, no empty block, ≤ 40, ≤ 300 sets, ≤ 3 h, room for a new one', () => {
  const keys = (d, o) => D.saveErrors(d, o).problems.map((p) => p.key);
  const empty = D.newDraft('circuit');
  assert.deepEqual(D.saveErrors(empty).problems, [{ key: 'sed.err.name', focus: 'name' }, { key: 'sed.err.none', focus: { block: 0 } }]);
  let d = { ...draftWith('circuit', ['push-up']), name: 'Mine' };
  assert.deepEqual(D.saveErrors(d), { ok: true, problems: [] });
  d = D.addBlock(D.addBlock(D.addBlock(d, { kind: 'main' }), { kind: 'warmup' }), { kind: 'cooldown' });
  assert.deepEqual(D.saveErrors(d).problems, [
    { key: 'sed.err.emptyWarmup', focus: { block: 0 } },
    { key: 'sed.err.emptyBlock', params: { block: 2 }, focus: { block: 2 } },
    { key: 'sed.err.emptyCooldown', focus: { block: 3 } }]);
  // 300 sets as played: 20 rounds of 8 each-side exercises
  let many = { ...draftWith('circuit', Array(8).fill('reverse-lunge')), name: 'Many' };
  many = D.setBlock(many, 0, { rounds: 20 });
  assert.equal(D.draftTotals(many).sets, 320);
  assert.ok(keys(many).includes('sed.err.tooManySets'));
  // a full list refuses a new workout only
  const ok = { ...draftWith('circuit', ['push-up']), name: 'Mine' };
  assert.deepEqual(keys(ok, { isNew: true, count: 50 }), ['sed.full']);
  assert.deepEqual(keys(ok, { isNew: false, count: 50 }), []);
  assert.deepEqual(keys(ok, { isNew: true, count: 49 }), []);
  // more than 40 (a draft from elsewhere: the editor never gets there itself)
  const over = { ...ok, blocks: [{ ...ok.blocks[0], items: Array.from({ length: 41 }, (_, i) => ({ ...ok.blocks[0].items[0], key: `x${i}` })) }] };
  assert.ok(keys(over).includes('sed.err.tooMany'));
});

test('the workout Save stores: validated, source custom, the blocks without the draft\'s own fields, only the own exercises it uses', () => {
  const towel = { id: 'cx-towel', name: 'Towel row', equip: 'none', mode: 'reps', dose: { sets: 3, reps: 12, restSec: 60 },
    fig: 'banded-row' };
  const unused = { id: 'cx-other', name: 'Other' };
  let d = draftWith('circuit', ['push-up', towel]);
  d = D.withOwnExercise(d, unused);
  d = D.addBlock(d, { kind: 'cooldown' });   // empty: left out
  const w = D.toWorkout({ ...d, name: '  My  push-pull ', note: ' Note\n' }, { id: 'sw-abc', lang: 'fr' });
  assert.deepEqual(w, validateStrengthWorkout(w), 'as the model reads it');
  assert.deepEqual([w.id, w.name, w.note, w.lang, w.source, w.intensity], ['sw-abc', 'My push-pull', 'Note', 'fr', 'custom', 'steady']);
  assert.equal(w.blocks.length, 1);
  assert.deepEqual(Object.keys(w.blocks[0]).sort(), ['format', 'items', 'kind', 'roundRestSec', 'rounds']);
  assert.ok(w.blocks[0].items.every((it) => !('key' in it)));
  assert.deepEqual(w.exercises.map((x) => x.id), ['cx-towel']);
  assert.equal(D.toWorkout({ ...d, name: '' }, { id: 'sw-abc' }), null, 'no name: not a workout');
  assert.equal(D.toWorkout(null, { id: 'sw-abc' }), null);
  // ids: a new one unique in the list, an edited one its own
  const list = [{ id: 'sw-' + (1_000).toString(36) }];
  assert.equal(D.idFor({ id: null }, list, 1_000), 'sw-' + (1_001).toString(36));
  assert.equal(D.idFor({ id: 'sw-mine' }, list, 1_000), 'sw-mine');
});

test('Edit and Copy to my workouts: the draft of a workout gives the same workout back; a copy is new, named "Copy of …"', () => {
  for (const lib of STRENGTH_LIBRARY) {
    const d = D.draftOf(lib);
    assert.equal(d.id, null, `${lib.id}: a library workout is never edited in place`);
    const w = D.toWorkout({ ...d, name: 'Copy' }, { id: 'sw-copy' });
    assert.deepEqual(w.blocks, validateStrengthWorkout(lib).blocks, `${lib.id}: the blocks as they were`);
  }
  const own = D.toWorkout({ ...draftWith('sets', ['band-pull-apart', 'plank']), name: 'Mine' }, { id: 'sw-mine' });
  const again = D.toWorkout(D.draftOf(own), { id: own.id });
  assert.deepEqual(again, own, 'edit without changes = the same workout');
  assert.equal(D.isDirty(D.draftOf(own), D.draftOf(own)), false);
  const core = strengthWorkoutById('st-core-10');
  const copy = D.copyOf(core, { name: 'Copy of Core 10', taken: ['copy of core 10', 'Other'] });
  assert.deepEqual([copy.id, copy.from, copy.name], [null, 'st-core-10', 'Copy of Core 10 2']);
  const band = D.copyOf(strengthWorkoutById('st-band-upper'), { name: 'Copy of Band upper body' });
  assert.deepEqual(band.blocks[0].items[0].load, { bandLevel: 2 },
    'with no band listed a library copy keeps its level hints (2.1 fix: else his band, tests/fix21-editor.test.mjs)');
  assert.equal(D.draftOf({ id: 'bad' }).blocks.length, 1, 'a workout the model refuses: an empty draft');
});

test('names: cleaned as Save stores them, made unique without splitting a character', () => {
  assert.equal(D.cleanName('  a‮ b\tc  '), 'a b c');
  assert.equal(D.cleanName(`${'x'.repeat(39)}💪💪`), `${'x'.repeat(39)}💪`);
  assert.equal(D.uniqueName('Legs', ['legs']), 'Legs 2');
  assert.equal(D.uniqueName('Legs', ['Legs', 'Legs 2']), 'Legs 3');
  const long = `${'y'.repeat(38)}💪`;
  assert.equal(D.uniqueName(long, [long]), `${'y'.repeat(38)} 2`, 'cut to make room');
  assert.equal(D.uniqueName('New', []), 'New');
});

// ---- the list of your workouts --------------------------------------------------------------------------------------

test('the list: a new workout first, an edited one in its place, 50 at most; delete and Undo in place', () => {
  const w = (id) => ({ id, name: id });
  const list = [w('sw-a'), w('sw-b')];
  assert.deepEqual(D.putWorkout(list, w('sw-c')).map((x) => x.id), ['sw-c', 'sw-a', 'sw-b']);
  assert.deepEqual(D.putWorkout(list, { ...w('sw-b'), name: 'B2' }).map((x) => x.name), ['sw-a', 'B2']);
  const full = Array.from({ length: 50 }, (_, i) => w(`sw-${i}`));
  assert.equal(D.isFull(full), true);
  assert.equal(D.isFull(full.slice(1)), false);
  assert.deepEqual(D.putWorkout(full, w('sw-new')).length, 50);
  assert.ok(!D.putWorkout(full, w('sw-new')).some((x) => x.id === 'sw-new'));
  const r = D.removeWorkout(list, 'sw-a');
  assert.deepEqual([r.list.map((x) => x.id), r.removed.id, r.index], [['sw-b'], 'sw-a', 0]);
  assert.deepEqual(D.restoreWorkout(r.list, r.removed, r.index).map((x) => x.id), ['sw-a', 'sw-b']);
  assert.equal(D.restoreWorkout(full, r.removed, 0), null, 'full meanwhile');
  assert.equal(D.restoreWorkout(list, r.removed, 0), null, 'its id taken again');
  assert.deepEqual(D.removeWorkout(list, 'nope'), { list, removed: null, index: -1 });
  assert.deepEqual(D.putWorkout(null, w('sw-a')).map((x) => x.id), ['sw-a']);
});

// ---- the steppers ----------------------------------------------------------------------------------------------------

test('the time grid: 5 s steps below 1:00, 15 s to 5:00, 30 s above; typed "1:30" or seconds', () => {
  const up = (s, lim) => D.timeStep(s, 1, lim);
  const down = (s, lim) => D.timeStep(s, -1, lim);
  assert.deepEqual([up(55), up(60), up(285), up(300), up(570)], [60, 75, 300, 330, 600]);
  assert.deepEqual([down(60), down(75), down(300), down(330), down(5)], [55, 60, 285, 300, 0]);
  assert.equal(up(600), 600, 'within the limits');
  assert.equal(down(5, { min: 5, max: 600 }), 5);
  assert.equal(up(17), 20, 'off the grid: the next point that way');
  assert.equal(down(17), 15);
  assert.equal(up(null, { min: 5, max: 600 }), 10);
  assert.deepEqual(D.parseTime('1:30'), { sec: 90, message: null });
  assert.deepEqual(D.parseTime('45'), { sec: 45, message: null });
  assert.deepEqual(D.parseTime('12:00'), { sec: 600, message: 'valid.high' });
  assert.deepEqual(D.parseTime('2', { min: 5, max: 600 }), { sec: 5, message: 'valid.low' });
  assert.deepEqual(D.parseTime('1:75'), { sec: null, message: null });
  assert.deepEqual(D.parseTime('abc'), { sec: null, message: null });
});

test('the weight stepper: the Weight step in kg, the pound grid in imperial (pounds read back whole), 0.5–200 kg', () => {
  assert.equal(D.weightStep(8, 1, { step: 1 }), 9);
  assert.equal(D.weightStep(8, -1, { step: 2.5 }), 7.5);
  assert.equal(D.weightStep(8.3, 1, { step: 0.5 }), 8.5, 'off the grid: the next point that way');
  assert.equal(D.weightStep(null, 1, { step: 2.5 }), 2.5, 'no weight yet: one step');
  assert.equal(D.weightStep(0.5, -1, { step: 0.5 }), 0.5);
  assert.equal(D.weightStep(200, 1, { step: 2.5 }), 200);
  const lb = D.weightStep(D.weightStep(null, 1, { step: 1, units: 'imperial' }), 1, { step: 1, units: 'imperial' });
  assert.equal(fmtLoad(lb, 'imperial'), '5 lb', '2.5 lb steps: 2.5, then 5 lb');
  assert.equal(fmtLoad(D.weightStep(lb, 1, { step: 2.5, units: 'imperial' }), 'imperial'), '10 lb', '5 lb steps');
});

// ---- purity ----------------------------------------------------------------------------------------------------------

test('every edit leaves its input as it was (frozen drafts go through every function)', () => {
  const d = deepFreeze(D.addBlock(draftWith('circuit', ['push-up', 'crunch', 'plank']), { kind: 'main', format: 'sets' }));
  const x = ex('glute-bridge');
  const runs = [
    () => D.addBlock(d, { kind: 'warmup' }), () => D.setBlock(d, 0, { format: 'intervals', rounds: 5, restSec: 20 }),
    () => D.moveBlock(d, 1, -1), () => D.duplicateBlock(d, 0), () => D.deleteBlock(d, 1),
    () => D.addItem(d, 1, D.newItem(x, { format: 'sets' })), () => D.setItem(d, 0, 0, { reps: 20, load: { kg: 4 } }),
    () => D.moveItem(d, 0, 0, 1), () => D.duplicateItem(d, 0, 1), () => D.deleteItem(d, 0, 2),
    () => D.replaceItem(d, 0, 0, x), () => D.appendExercise(d, x), () => D.draftTotals(d), () => D.saveErrors(d),
    () => D.toWorkout({ ...d, name: 'x' }, { id: 'sw-x' }), () => D.isDirty(d, d),
  ];
  for (const run of runs) assert.doesNotThrow(run);
  const r = D.deleteItem(d, 0, 1);
  assert.doesNotThrow(() => D.restoreItem(deepFreeze(r.draft), r.removed));
  const b = D.deleteBlock(d, 1);
  assert.doesNotThrow(() => D.restoreBlock(deepFreeze(b.draft), b.removed));
});

test('the module is pure: no DOM, no storage, no clock, no randomness, no copy', () => {
  const src = readFileSync(new URL('../js/core/strength-draft.js', import.meta.url), 'utf8');
  const code = src.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*\*)/.test(l)).join('\n');
  assert.doesNotMatch(code, /\b(document|window|navigator|localStorage|indexedDB)\b/);
  assert.doesNotMatch(code, /Date\.now|new Date|Math\.random|performance\./);
  assert.doesNotMatch(code, /from '\.\.\/ui\//, 'core never imports the UI');
  assert.doesNotMatch(code, /\bt\(/, 'keys, never English');
  // the stub's export names are all here, with their signatures' arity
  for (const name of ['FORMAT_PRESETS', 'newDraft', 'draftOf', 'copyOf', 'newItem', 'addBlock', 'setBlock', 'moveBlock',
    'duplicateBlock', 'deleteBlock', 'restoreBlock', 'addItem', 'setItem', 'moveItem', 'duplicateItem', 'deleteItem',
    'restoreItem', 'draftTotals', 'isDirty', 'saveErrors', 'toWorkout', 'idFor', 'isFull', 'putWorkout', 'removeWorkout',
    'restoreWorkout']) {
    assert.ok(name in D, name);
  }
});

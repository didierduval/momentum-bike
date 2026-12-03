// 2.10.1 strength: change an exercise's time or reps before starting (adjustKind, adjustStep, adjustWorkout,
// adjustCount — the workout page's − / + for this run) and Change format › Ladder (ladderFrom, toLadder,
// isLadderBlock); the editor's route asking for Change format. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  adjustCount, adjustKind, adjustStep, adjustWorkout, copyOf, draftOf, isLadderBlock, ladderFrom, toLadder, toWorkout,
} from '../js/core/strength-draft.js';
import { estimateSec, validateStrengthWorkout } from '../js/core/strength.js';
import { strengthWorkoutById } from '../js/core/strength-library.js';
import { editRoute } from '../js/ui/views/edit.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';

const item = (over) => ({ ex: 'plank', mode: 'time', reps: null, sec: 30, sets: 1, restSec: 15, load: null,
  perSide: false, ...over });
const SAM = validateStrengthWorkout({
  id: 'sw-sam1', name: 'Sam core', note: '', lang: 'en', source: 'custom', intensity: 'steady', exercises: [],
  blocks: [
    { kind: 'main', format: 'circuit', rounds: 2, roundRestSec: 60, items: [
      item({ ex: 'plank', sec: 30 }),
      item({ ex: 'push-up', mode: 'reps', reps: 10, sec: null }),
      item({ ex: 'side-plank', sec: 20, perSide: true }),
    ] },
    { kind: 'main', format: 'sets', rounds: 1, roundRestSec: 0, items: [
      item({ ex: 'squat', mode: 'reps', reps: 10, sec: null, sets: 4, ladder: [10, 8, 6, 4] }),
    ] },
  ],
});

test('adjustKind: a time or reps, never a ladder', () => {
  assert.ok(SAM, 'the fixture is a valid workout');
  assert.equal(adjustKind(SAM.blocks[0].items[0]), 'time');
  assert.equal(adjustKind(SAM.blocks[0].items[1]), 'reps');
  assert.equal(adjustKind(SAM.blocks[1].items[0]), null, 'a ladder only changes in the editor');
  assert.equal(adjustKind(null), null);
});

test('adjustStep: the editor\'s time grid, reps by one, the limits', () => {
  const [plank, push, side] = SAM.blocks[0].items;
  assert.equal(adjustStep(plank, SAM.blocks[0], 1), 35, '0:30 → 0:35 (5 s below 1:00)');
  assert.equal(adjustStep({ ...plank, sec: 60 }, SAM.blocks[0], 1), 75, '1:00 → 1:15');
  assert.equal(adjustStep({ ...plank, sec: 5 }, SAM.blocks[0], -1), null, 'never under 0:05');
  assert.equal(adjustStep({ ...plank, sec: 600 }, SAM.blocks[0], 1), null, 'never over 10:00');
  assert.equal(adjustStep(push, SAM.blocks[0], -1), 9);
  assert.equal(adjustStep({ ...push, reps: 1 }, SAM.blocks[0], -1), null);
  const emom = { format: 'emom' };
  assert.equal(adjustStep({ ...plank, sec: 55 }, emom, 1), null, 'an EMOM exercise stays inside its minute');
  assert.equal(adjustStep({ ...side, sec: 25 }, emom, 1), null, 'two sides and the switch too');
});

test('adjustWorkout: this run\'s values, the same id, the estimate follows; nothing → the workout itself', () => {
  assert.equal(adjustWorkout(SAM, {}), SAM);
  assert.equal(adjustWorkout(SAM, { '0.0': 30 }), SAM, 'the same value is no change');
  const run = adjustWorkout(SAM, { '0.0': 45, '0.1': 12, '1.0': 20, '9.9': 5 });
  assert.equal(run.id, SAM.id);
  assert.equal(run.blocks[0].items[0].sec, 45, 'the plank 0:30 → 0:45');
  assert.equal(run.blocks[0].items[1].reps, 12);
  assert.equal(run.blocks[1].items[0], SAM.blocks[1].items[0], 'a ladder is left as it is');
  assert.equal(run.blocks[0].items[2], SAM.blocks[0].items[2], 'untouched exercises are the same objects');
  assert.ok(estimateSec(run) > estimateSec(SAM), 'longer: the estimate grows');
  assert.ok(validateStrengthWorkout(run), 'still a valid workout');
  assert.equal(adjustWorkout(SAM, { '0.0': 5000 }).blocks[0].items[0].sec, 600, 'kept in its limits');
  assert.equal(adjustCount(SAM, { '0.0': 45, '0.1': 12, '1.0': 20 }), 2);
  assert.equal(adjustCount(SAM, {}), 0);
});

test('keep: your workout keeps its id; a built-in one becomes your copy with the new value', () => {
  const lib = strengthWorkoutById('st-core-10');
  assert.ok(lib, 'a built-in workout');
  const k = lib.blocks.findIndex((b) => b.items.some((it) => adjustKind(it) === 'time'));
  const i = lib.blocks[k].items.findIndex((it) => adjustKind(it) === 'time');
  const run = adjustWorkout(lib, { [`${k}.${i}`]: lib.blocks[k].items[i].sec + 15 });
  const copy = toWorkout(copyOf(run, { name: 'Copy of Core 10', taken: [] }), { id: 'sw-copy1', lang: 'en' });
  assert.equal(copy.source, 'custom');
  assert.equal(copy.name, 'Copy of Core 10');
  assert.equal(copy.blocks[k].items[i].sec, lib.blocks[k].items[i].sec + 15);
});

test('Ladder: ladderFrom, toLadder keeps timed exercises, isLadderBlock', () => {
  assert.deepEqual(ladderFrom(10), [10, 8, 6, 4]);
  assert.deepEqual(ladderFrom(12), [12, 10, 8, 6]);
  assert.deepEqual(ladderFrom(5), [5, 4, 3, 2]);
  assert.deepEqual(ladderFrom(2), [2, 1, 1, 1]);
  const d = draftOf(SAM);
  assert.equal(isLadderBlock(d.blocks[0]), false);
  assert.equal(isLadderBlock(d.blocks[1]), true);
  const l = toLadder(d, 0);
  const b = l.blocks[0];
  assert.equal(b.format, 'sets');
  assert.deepEqual(b.items[1].ladder, [10, 8, 6, 4], 'the push-ups go down from their 10 reps');
  assert.equal(b.items[1].sets, 4);
  assert.equal(b.items[0].ladder, undefined, 'the plank keeps its sets');
  assert.equal(isLadderBlock(b), true);
  assert.equal(b.items.length, 3, 'the exercises are kept');
  assert.equal(toLadder(d, 9), d);
  assert.ok(toWorkout(l, { id: 'sw-sam1' }), 'saves');
});

test('editor route: ⋯ › Change format asks the editor to open on it', () => {
  assert.equal(editRoute('sw-sam1', { change: 'format' }).change, 'format');
  assert.equal(editRoute('new', { kind: 'strength', from: 'st-core-10', change: 'format' }).from, 'st-core-10');
  assert.equal(editRoute('sw-sam1', {}).change, null);
  assert.equal(editRoute('sw-sam1', { change: 'x' }).change, null);
});

test('2.10.1 strings exist in English, French and German', () => {
  const keys = Object.keys(EN).filter((k) => /^(wp\.adj\.|sed\.format\.ladder\.|rel\.r2101\.)/.test(k));
  assert.ok(keys.length >= 16);
  for (const k of keys) {
    assert.equal(typeof FR[k], 'string', `fr ${k}`);
    assert.equal(typeof DE[k], 'string', `de ${k}`);
  }
});

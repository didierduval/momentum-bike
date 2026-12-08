// js/core/library.js (2.0 F2; ARCHITECTURE §10 D33, PLAN §3.3, §3.7): the kv 'library' record — validation that never
// throws (caps 50 / 50 / 20 / 40, the first item of each id, workouts validated as strength workouts, the other lists
// kept as plain data, unknown keys and __proto__ dropped, a newer `v` read but marked read-only), My equipment
// (kinds, props, bands and mini-bands by id and level, weights), the Merge rule (by id, the phone wins; equipment field
// by field), nearestBand / nearestWeight and the record's size. Run: npm test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as Lib from '../js/core/library.js';
import { EQUIPMENT, PROPS } from '../js/core/exercises.js';

const wk = (id, name = `Workout ${id}`, extra = {}) => ({ id, name, source: 'custom', intensity: 'steady',
  blocks: [{ kind: 'main', format: 'sets', rounds: 1, roundRestSec: 0,
    items: [{ ex: 'push-up', mode: 'reps', reps: 10, sets: 3, restSec: 60 }] }], ...extra });
const own = (id, name = 'Towel row') => ({ id, name, lang: 'en', equip: 'none', props: ['towel'], area: ['back'],
  pattern: 'pull', mode: 'reps', perSide: false, load: 'body', dose: { sets: 3, reps: 12, sec: null, restSec: 60 },
  fig: 'banded-row', tips: ['', '', ''], note: '' });
// 2.4.2: a session (js/core/combo.js validateCombo): its parts are WHATs as My plans has them
const combo = (id) => ({ id, name: `Combo ${id}`, parts: [{ type: 'ride', sec: 1800 }, { type: 'strength', id: 'st-core-10' }],
  createdAt: null, updatedAt: null });
const entry = (id) => ({ def: { id, n: 'Plank week', x: 'hold', mv: 'plank', v: 600 }, pid: 'p-8k2m4q9x', own: true,
  joinedAt: 1764252000000, friends: [], hidden: false });
const band = (id, level, colour = 'red', label = '') => ({ id, level, colour, label });

// ---- shapes -----------------------------------------------------------------------------------------------------------

test('constants: version, kv key, caps (D33) and the band lists', () => {
  assert.equal(Lib.LIBRARY_VERSION, 1);
  assert.equal(Lib.LIBRARY_KV, 'library');
  const L = Lib.LIBRARY_LIMITS;
  assert.deepEqual([L.exercises, L.workouts, L.combos, L.challenges], [50, 50, 20, 40]);
  assert.deepEqual([L.bands, L.minibands, L.dumbbells, L.kettlebells], [8, 6, 12, 8]);
  assert.equal(L.bytes, 512 * 1024);
  assert.deepEqual(L.dumbbellKg, { min: 0.5, max: 50 });
  assert.deepEqual(L.kettlebellKg, { min: 2, max: 48 });
  assert.ok(Object.isFrozen(L));
  assert.deepEqual(Lib.BAND_COLOURS, ['yellow', 'red', 'green', 'blue', 'black', 'purple', 'orange', 'grey', 'pink']);
  assert.deepEqual(Lib.BAND_LEVELS, [1, 2, 3, 4, 5]);
});

test('emptyLibrary and emptyEquipment: the shape, fresh each time', () => {
  const lib = Lib.emptyLibrary();
  assert.deepEqual(lib, { v: 1, exercises: [], workouts: [], combos: [], challenges: [], plans: [], outdoor: [],
    rideplans: [],   // 3.3 your training plans (D49)
    equipment: { kinds: [], props: [], bands: [], minibands: [], dumbbells: [], pairs: true, kettlebells: [] },
    updatedAt: null });
  assert.equal(Lib.emptyLibrary(1764252000000).updatedAt, 1764252000000);
  assert.equal(Lib.emptyLibrary(NaN).updatedAt, null);
  assert.notEqual(Lib.emptyLibrary().workouts, Lib.emptyLibrary().workouts);
  assert.notEqual(Lib.emptyLibrary().equipment, Lib.emptyLibrary().equipment);
  assert.deepEqual(Lib.emptyEquipment(), lib.equipment);
});

// ---- validateLibrary --------------------------------------------------------------------------------------------------

test('validateLibrary: absent or garbage → an empty library; never throws', () => {
  for (const raw of [null, undefined, 'library', 7, [], true, () => {}]) assert.deepEqual(Lib.validateLibrary(raw), Lib.emptyLibrary());
  const angry = new Proxy({}, { get() { throw new Error('boom'); }, ownKeys() { throw new Error('boom'); },
    getPrototypeOf() { throw new Error('boom'); } });
  assert.deepEqual(Lib.validateLibrary(angry), Lib.emptyLibrary());
  assert.deepEqual(Lib.validateLibrary({ get workouts() { throw new Error('boom'); } }), Lib.emptyLibrary());
  assert.deepEqual(Lib.validateLibrary({ v: 1, workouts: 'x', exercises: {}, combos: 5, challenges: null, equipment: [] }),
    Lib.emptyLibrary());
});

test('validateLibrary: each list keeps its valid items, the first of each id, up to its cap', () => {
  const lib = Lib.validateLibrary({
    v: 1, updatedAt: 1764252000000,
    workouts: [wk('sw-a'), wk('sw-b'), wk('sw-a', 'Again'), { id: 'sw-c' }, { name: 'No id' }, wk('BAD'), null,
      ...Array.from({ length: 60 }, (_, i) => wk(`sw-n${i}`))],
    exercises: [own('cx-a'), own('cx-a', 'Twice'), own('push-up'), own('cx-b', '   '), own('cx-c', ' Band‮ pull ')],
    combos: [combo('cm-a'), combo('cm-a'), { name: 'no id' }, ...Array.from({ length: 25 }, (_, i) => combo(`cm-n${i}`))],
    challenges: [entry('c-4f9k2m8q1z'), entry('c-4f9k2m8q1z'), { pid: 'p-x' },
      ...Array.from({ length: 45 }, (_, i) => entry(`c-n${i}`))],
    equipment: { kinds: ['band'] },
    extra: 'dropped',
  });
  assert.deepEqual(Object.keys(lib), ['v', 'exercises', 'workouts', 'combos', 'challenges', 'plans', 'outdoor',
    'rideplans', 'equipment', 'updatedAt']);   // 3.1: your outdoor workouts; 3.3 your training plans
  assert.equal(lib.workouts.length, 50);
  assert.deepEqual(lib.workouts.slice(0, 3).map((w) => [w.id, w.name]), [['sw-a', 'Workout sw-a'], ['sw-b', 'Workout sw-b'],
    ['sw-n0', 'Workout sw-n0']], 'a repeated id, a workout without blocks or name, a bad id: dropped');
  assert.deepEqual(Object.keys(lib.workouts[0]), ['id', 'name', 'note', 'lang', 'source', 'intensity', 'blocks', 'exercises'],
    'workouts are validated strength workouts');
  assert.deepEqual(lib.exercises.map((x) => [x.id, x.name]), [['cx-a', 'Towel row'], ['cx-c', 'Band pull']],
    'own exercises: a cx- id and a name');
  assert.deepEqual(lib.exercises[0], own('cx-a'), 'kept as plain data');
  assert.equal(lib.combos.length, 20);
  assert.equal(lib.combos[0].id, 'cm-a');
  assert.deepEqual(lib.combos[0], combo('cm-a'));
  assert.equal(lib.challenges.length, 40);
  assert.deepEqual(lib.challenges[0], entry('c-4f9k2m8q1z'), 'a challenge entry by its def.id');
  assert.deepEqual(lib.equipment.kinds, ['band']);
  assert.equal(lib.updatedAt, 1764252000000);
  assert.equal(Lib.validateLibrary({ updatedAt: -5 }).updatedAt, null);
  assert.equal(lib.readOnly, undefined);
  assert.deepEqual(Lib.validateLibrary(lib), lib, 'validating a valid library changes nothing');
});

test('validateLibrary: fresh objects; __proto__ and other unsafe keys dropped at any depth', () => {
  const raw = { workouts: [wk('sw-a')], combos: [combo('cm-a')], equipment: { dumbbells: [8] } };
  const lib = Lib.validateLibrary(raw);
  raw.workouts[0].name = 'Changed';
  raw.combos[0].parts[0].sec = 1;
  raw.equipment.dumbbells.push(10);
  assert.equal(lib.workouts[0].name, 'Workout sw-a');
  assert.equal(lib.combos[0].parts[0].sec, 1800);
  assert.deepEqual(lib.equipment.dumbbells, [8]);
  const evil = Lib.validateLibrary(JSON.parse(`{"__proto__":{"polluted":1},"combos":[{"id":"cm-a","constructor":{"x":1},
    "parts":[{"__proto__":{"polluted":2},"type":"ride","sec":600}]}],"exercises":[{"id":"cx-a","name":"A","__proto__":{"p":3}}]}`));
  assert.equal(evil.polluted, undefined);
  assert.equal(Object.hasOwn(evil.combos[0], 'constructor'), false);
  assert.equal(Object.hasOwn(evil.combos[0].parts[0], '__proto__'), false);
  assert.equal(Object.hasOwn(evil.exercises[0], '__proto__'), false);
  assert.equal({}.polluted, undefined);
  // non-JSON values inside plain data become null
  const odd = Lib.validateLibrary({ challenges: [{ def: { id: 'c-a' }, n: NaN, f: () => 1, d: new Date(0), list: [Infinity, 1] }] });
  assert.deepEqual(odd.challenges[0], { def: { id: 'c-a' }, n: null, f: null, d: null, list: [null, 1] });
});

test('validateLibrary: a newer v is read with this app\'s rules, keeps its v and says readOnly', () => {
  const newer = Lib.validateLibrary({ v: 2, workouts: [wk('sw-a')], equipment: { kinds: ['dumbbell'], dumbbells: [8] },
    futureList: [1, 2] });
  assert.equal(newer.v, 2);
  assert.equal(newer.readOnly, true);
  assert.deepEqual(newer.workouts.map((w) => w.id), ['sw-a']);
  assert.deepEqual(newer.equipment.dumbbells, [8]);
  assert.equal(newer.futureList, undefined);
  for (const v of [1, 0, 0.5, '2', null, undefined, NaN, -3]) {
    const lib = Lib.validateLibrary({ v, workouts: [wk('sw-a')] });
    assert.equal(lib.v, 1, String(v));
    assert.equal(lib.readOnly, undefined, String(v));
  }
});

// ---- My equipment -------------------------------------------------------------------------------------------------------

test('validateEquipment: kinds and props from their lists, once each, in the lists\' order', () => {
  assert.deepEqual(EQUIPMENT, ['none', 'band', 'miniband', 'dumbbell', 'kettlebell']);
  assert.deepEqual(PROPS, ['mat', 'chair', 'wall', 'door', 'bench', 'towel']);
  const e = Lib.validateEquipment({ kinds: ['kettlebell', 'band', 'band', 'rowing', 5, 'dumbbell'],
    props: ['door', 'mat', 'sofa', 'mat', null] });
  assert.deepEqual(e.kinds, ['band', 'dumbbell', 'kettlebell']);
  assert.deepEqual(e.props, ['mat', 'door']);
  assert.deepEqual(Lib.validateEquipment({ kinds: ['none'] }).kinds, ['none'], 'body weight only');
  assert.deepEqual(Lib.validateEquipment({ kinds: ['none', 'band'] }).kinds, ['band'], '"none" beside a real kind: dropped');
  assert.deepEqual(Lib.validateEquipment({ kinds: 'band' }).kinds, []);
  for (const raw of [null, undefined, 'x', [], 3]) assert.deepEqual(Lib.validateEquipment(raw), Lib.emptyEquipment());
});

test('validateEquipment: bands and mini-bands by id and level, in the rider\'s order', () => {
  const e = Lib.validateEquipment({
    bands: [band('b3', 3, 'green', '  15–35 lb '), band('b1', 0, 'yellow'), band('b2', 9, 'purple'), band('b3', 2),
      band('b9', 2), band('m1', 2), { id: 'b4', colour: 'red' }, band('b5', 2.6, 'turquoise'),
      band('b6', 4, 'black', 'A very long label that goes on and on'), band('b7', 1, 'grey', 'Loop‮\u0007 one'),
      band('b8', 5, 'pink'), null, 'b1'],
    minibands: [band('m1', 2, 'green'), band('b1', 2), band('m6', 1, 'orange'), band('m7', 3)],
  });
  assert.deepEqual(e.bands, [
    { id: 'b3', level: 3, colour: 'green', label: '15–35 lb' },
    { id: 'b1', level: 1, colour: 'yellow', label: '' },
    { id: 'b2', level: 5, colour: 'purple', label: '' },
    { id: 'b5', level: 3, colour: null, label: '' },
    { id: 'b6', level: 4, colour: 'black', label: 'A very long label that g' },
    { id: 'b7', level: 1, colour: 'grey', label: 'Loop one' },
    { id: 'b8', level: 5, colour: 'pink', label: '' },
  ], 'a repeated id, a bad id or a band without a level: dropped; levels clamped; labels cleaned, ≤ 24');
  assert.deepEqual(e.minibands.map((b) => b.id), ['m1', 'm6']);
  const many = Lib.validateEquipment({ bands: Array.from({ length: 8 }, (_, i) => band(`b${i + 1}`, 3)),
    minibands: Array.from({ length: 6 }, (_, i) => band(`m${i + 1}`, 2)) });
  assert.equal(many.bands.length, 8);
  assert.equal(many.minibands.length, 6);
});

test('validateEquipment: weights clamped, to 0.01 kg, once each, lightest first, capped; pairs', () => {
  const e = Lib.validateEquipment({ dumbbells: [8, 4, 4, 6, 0.2, 60, NaN, -1, '5', 4.5359237, 4.54],
    kettlebells: [16, 1, 50, 12, 12], pairs: false });
  assert.deepEqual(e.dumbbells, [0.5, 4, 4.54, 6, 8, 50]);
  assert.deepEqual(e.kettlebells, [2, 12, 16, 48]);
  assert.equal(e.pairs, false);
  assert.equal(Lib.validateEquipment({ pairs: 'yes' }).pairs, true);
  assert.equal(Lib.validateEquipment({ dumbbells: Array.from({ length: 20 }, (_, i) => i + 1) }).dumbbells.length, 12);
  assert.deepEqual(Lib.validateEquipment({ kettlebells: Array.from({ length: 20 }, (_, i) => 4 + 2 * i) }).kettlebells,
    [4, 6, 8, 10, 12, 14, 16, 18]);
  assert.deepEqual(Object.keys(Lib.validateEquipment({ dumbbells: [8], extra: 1 })),
    ['kinds', 'props', 'bands', 'minibands', 'dumbbells', 'pairs', 'kettlebells']);
});

// ---- merge ---------------------------------------------------------------------------------------------------------------

test('mergeLibrary: by id, the phone\'s items first and kept as they are, then the backup\'s new ids, up to the caps', () => {
  const phone = { workouts: [wk('sw-a', 'Phone A'), wk('sw-b')], exercises: [own('cx-a', 'Phone row')],
    challenges: [entry('c-1')], updatedAt: 100 };
  const file = { workouts: [wk('sw-a', 'File A'), wk('sw-c')], exercises: [own('cx-a', 'File row'), own('cx-b')],
    combos: [combo('cm-a')], challenges: [entry('c-1'), entry('c-2')], updatedAt: 200 };
  const m = Lib.mergeLibrary(phone, file);
  assert.deepEqual(m.workouts.map((w) => `${w.id}:${w.name}`), ['sw-a:Phone A', 'sw-b:Workout sw-b', 'sw-c:Workout sw-c']);
  assert.deepEqual(m.exercises.map((x) => `${x.id}:${x.name}`), ['cx-a:Phone row', 'cx-b:Towel row']);
  assert.deepEqual(m.combos.map((x) => x.id), ['cm-a']);
  assert.deepEqual(m.challenges.map((x) => x.def.id), ['c-1', 'c-2']);
  assert.equal(m.updatedAt, 200);
  assert.equal(m.v, 1);
  // caps: the phone's items always stay
  const full = { workouts: Array.from({ length: 50 }, (_, i) => wk(`sw-p${i}`)) };
  const capped = Lib.mergeLibrary(full, { workouts: [wk('sw-new')] });
  assert.equal(capped.workouts.length, 50);
  assert.ok(capped.workouts.every((w) => w.id.startsWith('sw-p')));
  const some = Lib.mergeLibrary({ workouts: Array.from({ length: 48 }, (_, i) => wk(`sw-p${i}`)) },
    { workouts: Array.from({ length: 5 }, (_, i) => wk(`sw-f${i}`)) });
  assert.deepEqual(some.workouts.slice(-2).map((w) => w.id), ['sw-f0', 'sw-f1']);
  // nothing on one side
  assert.deepEqual(Lib.mergeLibrary(null, file).workouts.map((w) => w.id), ['sw-a', 'sw-c']);
  assert.deepEqual(Lib.mergeLibrary(phone, null).workouts.map((w) => w.id), ['sw-a', 'sw-b']);
  assert.deepEqual(Lib.mergeLibrary(null, undefined), Lib.emptyLibrary());
});

test('mergeLibrary: equipment field by field — kinds, props and weights joined, bands by id (the phone\'s first)', () => {
  const m = Lib.mergeLibrary(
    { equipment: { kinds: ['band'], props: ['door'], bands: [band('b1', 2, 'yellow'), band('b2', 4, 'red')],
      minibands: [band('m1', 2, 'green')], dumbbells: [4, 8], pairs: false, kettlebells: [] } },
    { equipment: { kinds: ['dumbbell', 'none'], props: ['mat', 'door'], bands: [band('b2', 1, 'black'), band('b3', 3, 'blue')],
      minibands: [band('m1', 5, 'pink'), band('m2', 1, 'grey')], dumbbells: [6, 8], pairs: true, kettlebells: [12] } },
  );
  assert.deepEqual(m.equipment, {
    kinds: ['band', 'dumbbell'], props: ['mat', 'door'],
    bands: [band('b1', 2, 'yellow'), band('b2', 4, 'red'), band('b3', 3, 'blue')],
    minibands: [band('m1', 2, 'green'), band('m2', 1, 'grey')],
    dumbbells: [4, 6, 8], pairs: false, kettlebells: [12],
  });
  // a phone that lists no dumbbells takes the backup's pairs
  assert.equal(Lib.mergeLibrary({ equipment: { pairs: true } }, { equipment: { dumbbells: [8], pairs: false } }).equipment.pairs,
    false);
  assert.equal(Lib.mergeLibrary({ equipment: { dumbbells: [4], pairs: true } }, { equipment: { dumbbells: [8], pairs: false } })
    .equipment.pairs, true);
  // the caps hold after the join
  const many = Lib.mergeLibrary({ equipment: { dumbbells: Array.from({ length: 10 }, (_, i) => i + 1) } },
    { equipment: { dumbbells: [20, 22, 24, 26] } });
  assert.equal(many.equipment.dumbbells.length, 12);
  // … and a full list keeps the phone's weights: lighter ones from the backup never push the phone's heavy ones out
  const rack = Array.from({ length: 12 }, (_, i) => 10 + 2 * i);                 // 10 … 32 kg
  assert.deepEqual(Lib.mergeLibrary({ equipment: { dumbbells: rack } }, { equipment: { dumbbells: [2, 4] } })
    .equipment.dumbbells, rack);
  const almost = Lib.mergeLibrary({ equipment: { dumbbells: rack.slice(1) } }, { equipment: { dumbbells: [2, 4, 10] } });
  assert.deepEqual(almost.equipment.dumbbells, [2, ...rack.slice(1)], 'the room left takes the backup\'s first');
  const bells = [8, 12, 16, 20, 24, 28, 32, 36];
  assert.deepEqual(Lib.mergeLibrary({ equipment: { kettlebells: bells } }, { equipment: { kettlebells: [4, 6] } })
    .equipment.kettlebells, bells);
});

test('mergeLibrary: a newer library on either side is not merged: the phone\'s comes back as it is', () => {
  const phone = { workouts: [wk('sw-a')] };
  const newer = { v: 3, workouts: [wk('sw-z')] };
  assert.deepEqual(Lib.mergeLibrary(phone, newer), Lib.validateLibrary(phone));
  const ro = Lib.mergeLibrary(newer, phone);
  assert.equal(ro.readOnly, true);
  assert.equal(ro.v, 3);
  assert.deepEqual(ro.workouts.map((w) => w.id), ['sw-z']);
});

// ---- nearest band / weight ----------------------------------------------------------------------------------------------

test('nearestBand: the same level, else the closest, the lighter on a tie, the first among equals; a copy', () => {
  const eq = Lib.validateEquipment({ bands: [band('b1', 2, 'yellow'), band('b2', 4, 'red'), band('b3', 4, 'blue')],
    minibands: [band('m1', 3, 'green')] });
  assert.deepEqual(Lib.nearestBand(eq, 2), { id: 'b1', level: 2, colour: 'yellow', label: '' });
  assert.equal(Lib.nearestBand(eq, 4).id, 'b2', 'the first listed of a level');
  assert.equal(Lib.nearestBand(eq, 3).id, 'b1', 'a tie: the lighter');
  assert.equal(Lib.nearestBand(eq, 5).id, 'b2');
  assert.equal(Lib.nearestBand(eq, 1).id, 'b1');
  assert.equal(Lib.nearestBand(eq, 1, { mini: true }).id, 'm1');
  assert.notEqual(Lib.nearestBand(eq, 2), eq.bands[0]);
  assert.equal(Lib.nearestBand(Lib.emptyEquipment(), 3), null);
  assert.equal(Lib.nearestBand(eq, 3, { mini: false }).id, 'b1');
  assert.equal(Lib.nearestBand(null, 3), null);
  assert.equal(Lib.nearestBand(eq, NaN), null);
  assert.equal(Lib.nearestBand({ bands: [null, { id: 'b1' }, band('b2', 3)] }, 3).id, 'b2', 'raw lists are read safely');
});

test('nearestWeight: the closest of his dumbbells (or kettlebells), the lighter on a tie; null with none', () => {
  const eq = Lib.validateEquipment({ dumbbells: [4, 6, 8, 12], kettlebells: [12, 16] });
  assert.equal(Lib.nearestWeight(eq, 8), 8);
  assert.equal(Lib.nearestWeight(eq, 7), 6, 'a tie: the lighter');
  assert.equal(Lib.nearestWeight(eq, 7.2), 8);
  assert.equal(Lib.nearestWeight(eq, 30), 12);
  assert.equal(Lib.nearestWeight(eq, 1), 4);
  assert.equal(Lib.nearestWeight(eq, 14, { kind: 'kettlebell' }), 12);
  assert.equal(Lib.nearestWeight(eq, 15, { kind: 'kettlebell' }), 16);
  assert.equal(Lib.nearestWeight(Lib.emptyEquipment(), 8), null);
  assert.equal(Lib.nearestWeight(null, 8), null);
  assert.equal(Lib.nearestWeight(eq, NaN), null);
  assert.equal(Lib.nearestWeight({ dumbbells: ['8', -2, 10] }, 8), 10);
});

// ---- size -------------------------------------------------------------------------------------------------------------------

test('libraryBytes: the UTF-8 bytes of the JSON; a full library of 50 large workouts stays under 512 KB', () => {
  const lib = Lib.emptyLibrary();
  assert.equal(Lib.libraryBytes(lib), JSON.stringify(lib).length);
  assert.equal(Lib.libraryBytes({ n: 'é' }), JSON.stringify({ n: 'é' }).length + 1);
  const cyclic = {};
  cyclic.self = cyclic;
  assert.equal(Lib.libraryBytes(cyclic), Infinity);
  assert.equal(Lib.libraryBytes(undefined), 4);
  const big = (i) => wk(`sw-${i}`, `Workout number ${i} with a long name`.slice(0, 40), {
    note: 'n'.repeat(200),
    blocks: Array.from({ length: 4 }, (_, b) => ({ kind: 'main', format: 'circuit', rounds: 3, roundRestSec: 60,
      items: Array.from({ length: 10 }, (_, k) => ({ ex: `exercise-${b}-${k}`, mode: 'reps', reps: 12, sets: 1,
        restSec: 30, load: { kg: 12.5, pair: true }, perSide: true })) })),
  });
  const full = Lib.validateLibrary({ workouts: Array.from({ length: 50 }, (_, i) => big(i)),
    exercises: Array.from({ length: 50 }, (_, i) => own(`cx-${i}`)) });
  assert.equal(full.workouts.length, 50);
  assert.equal(full.workouts[0].blocks.reduce((n, b) => n + b.items.length, 0), 40);
  assert.ok(Lib.libraryBytes(full) < Lib.LIBRARY_LIMITS.bytes, String(Lib.libraryBytes(full)));
});

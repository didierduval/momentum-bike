// The strength editor's views, your own exercises and My equipment (2.1 H5; UX_SPEC §5.15, §7.36.1, §9.22, PLAN §4.2,
// §4.4, §4.6): the editor's address, the sheets' pure rules (a band's words, "Last time", the weights a dose sheet
// offers), My equipment's rules (the switches as kinds and props, bands with Undo, the weight chips in kg and pounds,
// the Settings row's value), your own exercises (Looks like, the Equipment choices, Save through
// exercises.validateOwnExercise, "Used in …", the copies workouts carry), "Only what I have" and the "needs …" tag, the
// views' wiring read from their sources, the copy (every key the H5 modules name exists; UX §9.22 lists the H5 block word
// for word) and the stylesheet. The DOM itself is checked in headless Chrome (the report). Run:
// node --test tests/editor-ui.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STRINGS, t } from '../js/ui/strings.js';
import { CATALOGUE, PATTERNS, exerciseById, validateOwnExercise } from '../js/core/exercises.js';
import { BAND_COLOURS, LIBRARY_LIMITS, validateEquipment } from '../js/core/library.js';
import { strengthWorkoutById } from '../js/core/strength-library.js';
import { fmtLoad } from '../js/core/format.js';
import * as M from '../js/ui/workouts-model.js';
import { EDIT_GUARD_KEY, editRoute } from '../js/ui/views/edit.js';
import { NEW_STRENGTH, onlyMineOn } from '../js/ui/views/workouts.js';
import { bandWords, formatKeys, lastTimeValue, loadKind, weightChoices, BUILT_KEYS } from '../js/ui/strength-editor.js';
import {
  WEIGHT_CHIPS, chipKg, equipmentRowValue, freeColour, hasProp, nextBandId, putBand, removeBand, restoreBand, setKind,
  setProp, toggleWeight, weightChips,
} from '../js/ui/equipment-sheet.js';
import {
  EQUIP_CHOICES, LOOKS_LIKE, MYEX_LIMITS, equipChoiceOf, exerciseFromForm, formOf, looksLikeOptions, namesValue, newOwnId,
  refreshCopies, workoutsUsing,
} from '../js/ui/my-exercise-sheet.js';
import { createLibraryStore } from '../js/app.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const text = (v) => (typeof v === 'string' ? v : v?.key ? t(v.key, v.params ?? {}) : '');
const NOW = new Date(2026, 10, 27, 18, 0, 0).getTime();   // Friday 27 Nov 2026, 18:00 local
const DAY = 86_400_000;
const CATALOGUE_2_0 = CATALOGUE.filter((x) => x.since === '2.0');

/** A kv store in memory (the library store's storage). */
function memoryKv() {
  const data = new Map();
  return { get: async (k, d = null) => (data.has(k) ? structuredClone(data.get(k)) : d), set: async (k, v) => { data.set(k, structuredClone(v)); } };
}

// ---- the editor's address -------------------------------------------------------------------------------------------

test('#/edit addresses: a new workout (its format, a copy\'s source, an exercise to add) or one of yours; a library id is a copy', () => {
  assert.deepEqual(editRoute('new', { kind: 'strength' }), { isNew: true, id: null, format: null, from: null, add: null,
    change: null, combo: null, key: 'new::' }, 'no format yet: "How should it run?" first');
  assert.deepEqual(editRoute('new', { kind: 'strength', t: 'sets', add: 'push-up' }),
    { isNew: true, id: null, format: 'sets', from: null, add: 'push-up', change: null, combo: null, key: 'new::sets' });
  assert.equal(editRoute('new', { t: 'tabata' }).format, null, 'an unknown format asks');
  assert.deepEqual(editRoute('new', { from: 'st-core-10' }).from, 'st-core-10');
  assert.deepEqual(editRoute('sw-abc', {}), { isNew: false, id: 'sw-abc', format: null, from: null, add: null, change: null,
    combo: null, key: 'edit:sw-abc' });
  assert.deepEqual(editRoute('st-7min', {}), { isNew: true, id: null, format: null, from: 'st-7min', add: null, change: null,
    combo: null, key: 'new:st-7min:' });
  assert.equal(editRoute(null, null).isNew, true);
  assert.equal(EDIT_GUARD_KEY, 'editGuard');
  assert.equal(NEW_STRENGTH, '#/edit/new?kind=strength');
});

// ---- the sheets' words -----------------------------------------------------------------------------------------------

test('a band reads "Red · Medium" (never the colour alone), its label after; a level alone "Medium band"', () => {
  assert.equal(text(bandWords({ level: 3, colour: 'red' })), 'Red · Medium');
  assert.equal(text(bandWords({ level: 3, colour: 'red', label: 'heavy pull' }, { label: true })), 'Red · Medium · heavy pull');
  assert.equal(text(bandWords({ level: 3, colour: 'red', label: 'heavy pull' })), 'Red · Medium', 'the label only where asked');
  assert.equal(text(bandWords({ level: 1 })), 'Extra light band');
  assert.equal(bandWords(null), null);
  assert.deepEqual(formatKeys('intervals'), { title: 'sed.format.intervals', sub: 'sed.format.intervalsSub' });
  assert.deepEqual(formatKeys('x'), { title: 'sed.format.circuit', sub: 'sed.format.circuitSub' });
});

test('"Last time: 3 × 12 · 8 kg · Tue 24 Nov" from lastSets(): equal sets once, else each; the first set\'s load; the day', () => {
  const at = new Date(2026, 10, 24, 21, 40).getTime();
  const set = (extra) => ({ at, mode: 'reps', reps: 12, sec: null, kg: null, band: null, pair: false, ...extra });
  assert.equal(text(lastTimeValue([set({ kg: 8 }), set({ kg: 8 }), set({ kg: 8 })], { now: NOW })),
    'Last time: 3 × 12 · 8 kg · Tue 24 Nov');
  assert.equal(text(lastTimeValue([set({ kg: 8, pair: true }), set({ reps: 10, kg: 8, pair: true })], { now: NOW })),
    'Last time: 12 · 10 reps · 2 × 8 kg · Tue 24 Nov');
  assert.equal(text(lastTimeValue([set({ band: { level: 3, colour: 'red' } })], { now: NOW, units: 'metric' })),
    'Last time: 1 × 12 · Red · Medium · Tue 24 Nov');
  assert.equal(text(lastTimeValue([set({ mode: 'time', reps: null, sec: 30, at: NOW - DAY })], { now: NOW })),
    'Last time: 1 × 0:30 · yesterday');
  assert.equal(text(lastTimeValue([set({ kg: 8 })], { now: NOW, units: 'imperial' })), 'Last time: 1 × 12 · 17.6 lb · Tue 24 Nov');
  assert.equal(lastTimeValue(null), null);
  assert.equal(lastTimeValue([]), null);
});

test('the dose sheet\'s load: weights for dumbbells and kettlebells (both for either), bands, mini-bands, none for body weight', () => {
  const eq = validateEquipment({ dumbbells: [8, 4, 6], kettlebells: [12], bands: [{ id: 'b1', level: 3 }] });
  assert.deepEqual(weightChoices({ equip: 'dumbbell', equipAlt: [] }, eq), [4, 6, 8]);
  assert.deepEqual(weightChoices({ equip: 'kettlebell', equipAlt: ['dumbbell'] }, eq), [4, 6, 8, 12]);
  assert.deepEqual(weightChoices({ equip: 'none' }, eq), []);
  assert.deepEqual(weightChoices({ equip: 'dumbbell' }, null), []);
  assert.equal(loadKind(exerciseById('banded-row')), 'band');
  assert.equal(loadKind(exerciseById('push-up')), null);
  assert.equal(loadKind({ equip: 'miniband', load: 'band' }), 'miniband');
  assert.equal(loadKind({ equip: 'dumbbell', load: 'weight' }), 'weight');
});

// ---- My equipment ------------------------------------------------------------------------------------------------

test('My equipment\'s switches are its kinds and props: none left is "body weight only", a list stays while its kind is off', () => {
  const eq = validateEquipment({ kinds: ['band'], props: ['wall'], bands: [{ id: 'b1', level: 2, colour: 'red' }] });
  const off = validateEquipment(setKind(eq, 'band', false));
  assert.deepEqual(off.kinds, ['none'], 'still an answer: the first-visit card never comes back');
  assert.equal(off.bands.length, 1, 'the bands are kept');
  const on = validateEquipment(setKind(off, 'dumbbell', true));
  assert.deepEqual(on.kinds, ['dumbbell']);
  assert.deepEqual(validateEquipment(setKind(on, 'kettlebell', true)).kinds, ['dumbbell', 'kettlebell']);
  const chair = validateEquipment(setProp(eq, 'chair', true));
  assert.deepEqual(chair.props, ['chair', 'wall', 'bench'].filter((p) => chair.props.includes(p)));
  assert.ok(chair.props.includes('chair') && chair.props.includes('bench') && chair.props.includes('wall'));
  assert.equal(hasProp(chair, 'chair'), true);
  assert.equal(hasProp(validateEquipment({ props: ['bench'] }), 'chair'), true, '"Chair or bench": either');
  assert.deepEqual(validateEquipment(setProp(chair, 'chair', false)).props, ['wall']);
  assert.deepEqual(validateEquipment(setProp({}, 'mat', true)).kinds, ['none'], 'a first answer: body weight only');
});

test('bands: the first free id (8 bands, 6 mini-bands), saved in place or at the end, removed with Undo in place', () => {
  assert.equal(nextBandId([]), 'b1');
  assert.equal(nextBandId([{ id: 'b1' }, { id: 'b3' }]), 'b2');
  assert.equal(nextBandId(Array.from({ length: 8 }, (_, i) => ({ id: `b${i + 1}` }))), null);
  assert.equal(nextBandId([{ id: 'm1' }], { mini: true }), 'm2');
  assert.equal(nextBandId(Array.from({ length: 6 }, (_, i) => ({ id: `m${i + 1}` })), { mini: true }), null);
  let eq = putBand({}, { id: 'b1', level: 3, colour: 'red', label: '  my long band label here!  ' });
  eq = validateEquipment(eq);
  assert.deepEqual(eq.bands, [{ id: 'b1', level: 3, colour: 'red', label: 'my long band label h' }], 'a label ≤ 20');
  assert.deepEqual(eq.kinds, ['band'], 'a band says you have bands');
  eq = validateEquipment(putBand(eq, { id: 'b2', level: 5, colour: 'black' }));
  eq = validateEquipment(putBand(eq, { id: 'b1', level: 4, colour: 'red' }));
  assert.deepEqual(eq.bands.map((b) => [b.id, b.level]), [['b1', 4], ['b2', 5]]);
  const r = removeBand(eq, 'b1');
  assert.deepEqual(r.equipment.bands.map((b) => b.id), ['b2']);
  assert.deepEqual(validateEquipment(restoreBand(r.equipment, r.removed, r.index)).bands.map((b) => b.id), ['b1', 'b2']);
  assert.equal(restoreBand(eq, r.removed, 0), null, 'its id taken again');
  assert.equal(removeBand(eq, 'b9').removed, null);
  const mini = validateEquipment(putBand({}, { id: 'm1', level: 2, colour: 'green' }, { mini: true }));
  assert.deepEqual([mini.minibands.length, mini.kinds], [1, ['miniband']]);
  assert.equal(freeColour([{ colour: 'yellow' }, { colour: 'red' }]), 'green');
  assert.equal(freeColour(BAND_COLOURS.map((c) => ({ colour: c }))), 'yellow');
});

test('weights: the chips in the units shown (pounds stored in kg read back whole), toggles within the cap', () => {
  assert.equal(WEIGHT_CHIPS.dumbbells.metric.length, 9);
  for (const lb of [...WEIGHT_CHIPS.dumbbells.imperial, ...WEIGHT_CHIPS.kettlebells.imperial]) {
    assert.equal(fmtLoad(chipKg(lb, 'imperial'), 'imperial'), `${lb} lb`, `${lb} lb`);
  }
  const chips = weightChips([8, 7.5], 'dumbbells', 'metric');
  assert.deepEqual(chips.filter((c) => c.pressed).map((c) => c.kg), [7.5, 8], 'an Other… weight joins the chips');
  assert.equal(chips.length, 10);
  assert.deepEqual(weightChips([], 'kettlebells', 'metric').map((c) => c.kg), [4, 6, 8, 12, 16, 20, 24, 32]);
  assert.deepEqual(toggleWeight([4, 8], 6, 12), [4, 6, 8]);
  assert.deepEqual(toggleWeight([4, 6, 8], 6, 12), [4, 8]);
  assert.deepEqual(toggleWeight([4, 6], 8, 2), [4, 6], 'a full list takes no more');
  assert.deepEqual(toggleWeight([2.27], chipKg(5, 'imperial'), 12), [], 'the same pound weight goes');
});

test('the My equipment row (Settings › Strength): "1 band · 4 dumbbells", a kind without a list says its word, else "Body weight only"', () => {
  assert.equal(equipmentRowValue(null), 'Body weight only');
  assert.equal(equipmentRowValue({ kinds: ['none'] }), 'Body weight only');
  assert.equal(equipmentRowValue({ kinds: ['band', 'dumbbell'], bands: [{ id: 'b1', level: 3 }], dumbbells: [4, 6, 8, 10] }),
    '1 band · 4 dumbbells');
  assert.equal(equipmentRowValue({ kinds: ['band', 'miniband', 'kettlebell'],
    bands: [{ id: 'b1', level: 3 }, { id: 'b2', level: 2 }], minibands: [{ id: 'm1', level: 1 }], kettlebells: [12] }),
  '2 bands · 1 mini-band · 1 kettlebell');
  // 2.1 fix (A-editor): the 2.0 chips' answer with nothing listed yet starts the line capitalised, as a row value does
  assert.equal(equipmentRowValue({ kinds: ['dumbbell'] }), 'Dumbbells', 'the 2.0 chips\' answer, nothing listed yet');
  assert.equal(equipmentRowValue({ kinds: ['band', 'dumbbell'], dumbbells: [4] }), 'Bands · 1 dumbbell');
  assert.equal(equipmentRowValue({ kinds: ['band', 'dumbbell'], bands: [{ id: 'b1', level: 3 }] }),
    '1 band · dumbbells');
});

test('My equipment saves through ctx.library.update (the real store): validated, a newer library refused', async () => {
  const library = createLibraryStore({ kv: memoryKv(), now: () => NOW });
  await library.update((lib) => { lib.equipment = putBand(setProp(lib.equipment, 'door', true), { id: 'b1', level: 3, colour: 'red' }); });
  const eq = library.get().equipment;
  assert.deepEqual([eq.kinds, eq.props, eq.bands[0].colour], [['band'], ['door'], 'red']);
  const src = read('js/ui/equipment-sheet.js');
  assert.match(src, /await ctx\.library\.update\(\(lib\) => \{\n\s+lib\.equipment = change\(validateEquipment\(lib\.equipment\)\);/);
  assert.match(src, /err\?\.code === 'readonly' \? 'wt\.kit\.readonly' : err\?\.code === 'too-big' \? 'wt\.kit\.full'/);
});

// ---- your own exercises ------------------------------------------------------------------------------------------

test('Looks like: one drawn catalogue figure per movement, in the suggested order; a jump looks like timed cardio until there is one', () => {
  assert.deepEqual(LOOKS_LIKE, ['squat', 'hinge', 'lunge', 'push', 'pull', 'press', 'plank', 'carry', 'jump', 'stretch']);
  for (const p of LOOKS_LIKE) assert.ok(PATTERNS.includes(p), p);
  const all = () => true;
  const opts = looksLikeOptions(CATALOGUE_2_0, all);
  assert.deepEqual(opts.map((o) => o.pattern), ['squat', 'hinge', 'lunge', 'push', 'pull', 'press', 'plank', 'jump'],
    '2.0 has no carry and no stretch yet');
  assert.deepEqual(opts.map((o) => o.ex), ['bodyweight-squat', 'glute-bridge', 'reverse-lunge', 'push-up', 'banded-row',
    'band-overhead-press', 'plank', 'jumping-jack'], 'a row says Pull, a jumping jack Jump');
  assert.equal(new Set(opts.map((o) => o.fig)).size, opts.length, 'each figure once');
  const noPlank = looksLikeOptions(CATALOGUE_2_0, (fig) => fig !== 'plank');
  assert.equal(noPlank.find((o) => o.pattern === 'plank').ex, 'side-plank', 'the preferred figure not drawn: the next of its kind');
  assert.ok(!noPlank.some((o) => o.ex === 'plank'), 'a figure not drawn yet is never offered');
  const noRow = looksLikeOptions(CATALOGUE_2_0, (fig) => fig !== 'banded-row');
  assert.equal(noRow.find((o) => o.pattern === 'pull').ex, 'band-pull-apart');
  for (const o of looksLikeOptions()) assert.equal(typeof STRINGS[o.label], 'string', o.label);
});

test('the Equipment choices and back: a kind, a chair, "Other" (a towel), body weight', () => {
  assert.deepEqual(EQUIP_CHOICES.map((c) => t(c.label)), ['Body weight', 'Band', 'Mini-band', 'Dumbbells', 'Kettlebell', 'Chair',
    'Other']);
  assert.equal(equipChoiceOf({ equip: 'band', props: [] }), 'band');
  assert.equal(equipChoiceOf({ equip: 'none', props: ['chair'] }), 'chair');
  assert.equal(equipChoiceOf({ equip: 'none', props: ['towel'] }), 'other');
  assert.equal(equipChoiceOf(null), 'none');
  assert.equal(newOwnId(1_000, []), `cx-${(1_000).toString(36)}`);
  assert.equal(newOwnId(1_000, [`cx-${(1_000).toString(36)}`]), `cx-${(1_001).toString(36)}`);
});

test('"Towel row" looks like Band row: saved through exercises.validateOwnExercise, its pattern the figure\'s', () => {
  const form = { ...formOf(null, { looksLike: looksLikeOptions(CATALOGUE_2_0, () => true) }), name: '  Towel   row ',
    equip: 'other', fig: 'banded-row', area: ['back', 'arms'], tips: ['Pull your elbows back.', '', ''] };
  assert.equal(formOf(null, { looksLike: looksLikeOptions(CATALOGUE_2_0, () => true) }).fig, 'bodyweight-squat', 'a new one: the first');
  const x = exerciseFromForm(form, { id: 'cx-towel', lang: 'en' });
  assert.deepEqual(x, validateOwnExercise(x), 'what validateOwnExercise keeps');
  assert.deepEqual([x.name, x.equip, x.props, x.pattern, x.fig, x.mode, x.load], ['Towel row', 'none', ['towel'], 'pull',
    'banded-row', 'reps', 'body']);
  assert.deepEqual(x.dose, { sets: 3, reps: 10, sec: null, restSec: 60 });
  assert.deepEqual(x.tips, ['Pull your elbows back.', '', '']);
  // edited: its dose stays for the same measure, other props kept, the name may change
  const edited = exerciseFromForm({ ...formOf({ ...x, dose: { sets: 4, reps: 15, restSec: 45 }, props: ['towel', 'mat'] }),
    name: 'Towel rows', equip: 'chair' }, { id: x.id, prev: { ...x, dose: { sets: 4, reps: 15, restSec: 45 }, props: ['towel', 'mat'] } });
  assert.deepEqual([edited.name, edited.props, edited.dose.reps, edited.dose.sets], ['Towel rows', ['mat', 'chair'], 15, 4]);
  assert.equal(exerciseFromForm({ ...form, name: '   ' }, { id: 'cx-towel' }), null, 'a name is needed');
  assert.equal(MYEX_LIMITS.exercises, LIBRARY_LIMITS.exercises);
});

test('an exercise in use: the workouts that use it, named "A and B" / "A, B and C"; a save refreshes the copies they carry', () => {
  const towel = { id: 'cx-towel', name: 'Towel row' };
  const uses = (name, ex) => ({ id: `sw-${name}`, name, blocks: [{ kind: 'main', items: [{ ex }] }], exercises: [towel] });
  const list = [uses('Upper body 20', 'cx-towel'), uses('Legs 15', 'push-up'), uses('Legs 15', 'cx-towel')];
  assert.deepEqual(workoutsUsing(list, 'cx-towel').map((w) => w.name), ['Upper body 20', 'Legs 15']);
  assert.equal(text(namesValue(['Upper body 20', 'Legs 15'])), 'Upper body 20 and Legs 15');
  assert.equal(text(namesValue(['A', 'B', 'C'])), 'A, B and C');
  assert.equal(namesValue(['A']), 'A');
  assert.equal(namesValue([]), null);
  assert.equal(t('myex.inUse', { names: namesValue(['Upper body 20', 'Legs 15']) }),
    'Used in Upper body 20 and Legs 15. Remove it there first.');
  const fresh = refreshCopies(list, { ...towel, name: 'Towel rows' });
  assert.deepEqual(fresh.map((w) => w.exercises[0].name), ['Towel rows', 'Towel rows', 'Towel rows']);
  assert.equal(list[0].exercises[0].name, 'Towel row', 'the input untouched');
});

// ---- "Only what I have" and "needs …" -------------------------------------------------------------------------------

test('Only what I have: an exercise whose kind (or alternative) the rider has; a workout whose every kind he has; props never hide', () => {
  assert.equal(M.equipmentAnswered(null), false);
  assert.equal(M.equipmentAnswered({ kinds: ['none'] }), true);
  assert.deepEqual([...M.ownedKinds({ kinds: ['band', 'bogus'] })], ['none', 'band']);
  const bands = validateEquipment({ kinds: ['band'] });
  assert.equal(M.exerciseFits(exerciseById('banded-row'), bands), true, 'no door anchor ticked: still shown');
  assert.equal(M.exerciseFits(exerciseById('push-up'), bands), true, 'body weight always');
  assert.equal(M.exerciseFits({ equip: 'dumbbell', equipAlt: ['kettlebell'] }, validateEquipment({ kinds: ['kettlebell'] })), true);
  assert.equal(M.exerciseFits({ equip: 'dumbbell', equipAlt: [] }, bands), false);
  assert.equal(M.exerciseFits({ equip: 'dumbbell' }, null), true, 'before any answer: everything');
  const row = (id) => M.strengthRow(strengthWorkoutById(id), { equipment: validateEquipment({ kinds: ['none'] }) });
  assert.equal(M.workoutFits(row('st-band-upper').equipment, { kinds: ['none'] }), false);
  assert.equal(M.workoutFits(row('st-band-upper').equipment, bands), true);
  assert.equal(M.workoutFits(row('st-7min').equipment, { kinds: ['none'] }), true, 'a chair never hides it');
  assert.equal(onlyMineOn({}, null), false, 'off until the rider says what he has');
  assert.equal(onlyMineOn({}, { kinds: ['band'] }), true, 'then on by default');
  assert.equal(onlyMineOn({ onlyMine: false }, { kinds: ['band'] }), false, 'his choice on this phone');
});

test('a workout with an exercise that takes either kind (a goblet squat: dumbbell or kettlebell) fits either (check)', () => {
  // fixtures, as 2.1's Kettlebell 15 (swings, then goblet squats with the kettlebell) and any catalogue entry with equipAlt
  const swing = { id: 'cx-swing', name: 'Swing', equip: 'kettlebell', equipAlt: [] };
  const goblet = { id: 'cx-goblet', name: 'Goblet', equip: 'dumbbell', equipAlt: ['kettlebell'] };
  const rep = (ex) => ({ ex, mode: 'reps', reps: 10, sets: 3, restSec: 60 });
  const workout = (exercises) => ({ id: 'sw-kb', name: 'KB', exercises,
    blocks: [{ kind: 'main', format: 'sets', items: exercises.map((x) => rep(x.id)) }] });
  const kb = M.strengthRow(workout([swing, goblet]), { equipment: validateEquipment({ kinds: ['kettlebell'] }) });
  assert.deepEqual(kb.equipment.kinds, ['kettlebell'], 'the kettlebell does both');
  assert.equal(text(kb.meta), '8 min · 2 exercises · kettlebell');
  assert.equal(kb.needs, null, 'no "needs dumbbells"');
  assert.equal(M.workoutFits(kb.equipment, validateEquipment({ kinds: ['kettlebell'] })), true);
  assert.equal(M.workoutFits(kb.equipment, validateEquipment({ kinds: ['dumbbell'] })), false, 'the swings need one');
  assert.equal(text(M.needsTag(kb.equipment, validateEquipment({ kinds: ['dumbbell'] }))), 'needs kettlebell');
  // goblet squats alone: a dumbbell by default, a kettlebell does too
  const g = M.strengthRow(workout([goblet]), { equipment: validateEquipment({ kinds: ['kettlebell'] }) });
  assert.deepEqual(g.equipment.kinds, ['dumbbell']);
  assert.equal(g.needs, null);
  assert.equal(M.workoutFits(g.equipment, validateEquipment({ kinds: ['kettlebell'] })), true);
  assert.equal(M.workoutFits(g.equipment, validateEquipment({ kinds: ['band'] })), false);
  assert.equal(text(M.needsTag(g.equipment, validateEquipment({ kinds: ['none'] }))), 'needs dumbbells');
  assert.equal(text(M.workoutPage(workout([goblet]), { equipment: validateEquipment({ kinds: ['kettlebell'] }) }).needs ?? ''), '');
  // body weight among the choices: nothing needed; 2.0's content reads as before
  const free = M.strengthRow(workout([{ id: 'cx-free', name: 'Free', equip: 'none', equipAlt: ['band'] }]),
    { equipment: validateEquipment({ kinds: ['none'] }) });
  assert.deepEqual([free.equipment.kinds, free.needs], [[], null]);
  assert.deepEqual(M.strengthRow(strengthWorkoutById('st-band-upper')).equipment.needs, [['band']]);
});

test('"needs dumbbells" on a row (text, not colour); your own exercises read through validateOwnExercise; a chair or bench either way', () => {
  const eq = validateEquipment({ kinds: ['none'] });
  assert.equal(text(M.strengthRow(strengthWorkoutById('st-band-upper'), { equipment: eq }).needs), 'needs band, door anchor');
  assert.equal(M.strengthRow(strengthWorkoutById('st-band-upper')).needs, null, 'nothing said yet: no tag');
  assert.equal(M.strengthRow(strengthWorkoutById('st-core-10'), { equipment: eq }).needs, null);
  assert.equal(M.strengthRow(strengthWorkoutById('st-core-10')).own, false);
  assert.equal(M.strengthRow({ id: 'sw-a', name: 'A', blocks: [{ kind: 'main', items: [{ ex: 'push-up', reps: 5 }] }] }).own, true);
  assert.deepEqual(M.missingEquipment({ kinds: [], props: ['chair'] }, validateEquipment({ props: ['bench'] })), [],
    'a bench stands in for a chair');
  const lib = { exercises: [{ id: 'cx-a', name: 'Towel row', fig: 'banded-row' }, { id: 'cx-b', name: '' }, { id: 'nope', name: 'X' }] };
  assert.deepEqual(M.ownExerciseList(lib).map((x) => [x.id, x.pattern]), [['cx-a', 'pull']]);
  assert.deepEqual(M.ownExerciseList(null), []);
  // your own exercises in the catalogue's tiles: "Yours"
  const tiles = M.exerciseTiles([...CATALOGUE_2_0, ...M.ownExerciseList(lib)], { nameOf: (x) => x.name ?? t(`ex.${x.id}.name`),
    query: 'towel' });
  assert.deepEqual(tiles.map((x) => [x.id, x.own, text(x.meta)]), [['cx-a', true, 'Body weight · 3 × 10']]);
});

// ---- the views' wiring (read from their sources) --------------------------------------------------------------------

test('the editor saves through the library store and toWorkout, leaves through its guard, asks with a sheet without history', () => {
  const src = read('js/ui/views/edit.js');
  // 2.17.0: the same write also puts a session part's copy in its part (one library update)
  assert.match(src, /await ctx\.library\.update\(\(l\) => \{\s+l\.workouts = D\.putWorkout\(l\.workouts, w\);/);
  assert.match(src, /const w = D\.toWorkout\(draft, \{ id, lang: uiLang\(ctx\) \}\);/);
  assert.match(src, /D\.saveErrors\(draft, \{ isNew: !draft\.id, count: mine\.length, defaults: this\.defaults \}\)/);
  assert.match(src, /createBackGuard\(\{ key: EDIT_GUARD_KEY, onBack: \(\) => this\.onBack\(\) \}\)/);
  assert.match(src, /history: false, cls: 'sheet--sed-leave'/);
  assert.match(src, /t\('wo\.my\.leave\.title'\)/);
  assert.match(src, /if \(this\.ctx\.dom\?\.closeTopOverlay\?\.\(\)\) return;/, 'a sheet open first closes');
  // a new workout (or one an exercise was added to from the catalogue) goes to its page in the editor's place; an
  // edited one steps back (2.1 fix A-editor: Add to a workout… no longer steps back to the catalogue)
  // 2.17.0: a session part's "Edit a copy" steps back to the session
  assert.match(src, /const toPage = !forPart && \(!draft\.id \|\| !!this\.route\.add\);/);
  assert.match(src, /const page = `#\/workout\/\$\{encodeURIComponent\(w\.id\)\}`;/);
  assert.match(src, /toPage \? ctx\.router\.go\(page, \{ replace: true \}\) : ctx\.router\.back\(\)/);
});

test('your own exercises are saved and read through exercises.validateOwnExercise; My equipment replaces the 2.0 chips sheet', () => {
  const myex = read('js/ui/my-exercise-sheet.js');
  assert.match(myex, /return validateOwnExercise\(\{/);
  assert.match(myex, /l\.workouts = refreshCopies\(l\.workouts, x\);/);
  assert.match(read('js/ui/workouts-model.js'), /list\(library\?\.exercises\)\.map\(\(x\) => validateOwnExercise\(x\)\)\.filter\(Boolean\)/);
  const tab = read('js/ui/views/workouts.js');
  assert.match(tab, /row\('menu-equipment', 'dumbbell', 'wt\.menu\.equipment', \(\) => this\.track\(openEquipmentSheet\(ctx\)\)\)/);
  assert.doesNotMatch(tab, /openKitSheet/, 'the 2.0 chips stay the first-visit card only');
  assert.match(tab, /row\('menu-own', 'edit', 'myex\.menu', \(\) => this\.track\(openMyExercises\(ctx\)\)\)/);
  // "How workouts count": the weekly goal's sheet until H7's explain.counting is in (the integrator switches it then)
  assert.match(tab, /row\('menu-counting', 'info', 'wt\.menu\.counting', \(\) => this\.track\(ctx\.ui\?\.explain\?\.\('(weeklyGoal|counting)'\)\)\)/);
  assert.match(tab, /ctx\.router\.go\(NEW_STRENGTH\)/);
  const page = read('js/ui/views/workout.js');
  assert.match(page, /`#\/edit\/new\?kind=strength&from=\$\{encodeURIComponent\(w\.id\)\}`/);
  assert.match(page, /ctx\.router\.go\(`#\/edit\/\$\{encodeURIComponent\(w\.id\)\}`\)/);
  const sheet = read('js/ui/exercise-sheet.js');
  assert.match(sheet, /context === 'picker' && typeof onAdd === 'function'/);
  assert.match(sheet, /context === 'catalogue' && typeof onAddTo === 'function'/);
});

test('the independent check\'s fixes stay wired (sources; the behaviour was driven in headless Chrome) (check)', () => {
  // the picker's ⓘ: Add to workout adds the exercise shown, also after an Easier / Harder hop
  assert.match(read('js/ui/strength-editor.js'), /onAdd: \(shown\) => pick\(byId\(shown\) \? shown : tile\.id\)/);
  // a deep-linked exercise sheet keeps its address while "Add to a workout…" is open (a strip remounts the tab)
  const tab = read('js/ui/views/workouts.js');
  assert.match(tab, /onAddTo: \(exId\) => this\.openAddTo\(exId, \{ onDismiss: strip \}\)/);
  assert.match(tab, /if \(reason !== 'add'\) strip\(\);/);
  assert.match(read('js/ui/add-to-workout.js'), /if \(reason !== 'done'\) onDismiss\?\.\(\);/);   // 4.6: the search opens it too
  // the block rows say when a typed value was kept in range; after a failed Save the checks follow every change
  const edit = read('js/ui/views/edit.js');
  assert.equal([...edit.matchAll(/onChange: \(v\) => set\(\{ (?:rounds: v|\[key\]: v) \}\), onMessage \}\)/g)].length, 2);
  assert.match(edit, /this\.checked = !errs\.ok;/);
  assert.match(edit, /renderBlocks\(focus = null\) \{\n {4}if \(!this\.blocksEl \|\| !this\.draft\) return;\n {4}this\.recheck\(\);/);
  // the landscape picker is a side sheet from top to bottom
  assert.match(read('css/editor.css'),
    /@media \(orientation: landscape\) and \(max-height: 520px\) and \(min-width: 700px\) \{[^}]*\.sheet\.sheet--picker \{ height: auto; \}/);
});

test('the editor\'s sheets import their form controls from js/ui/controls.js (H6 moves them there)', () => {
  for (const f of ['js/ui/strength-editor.js', 'js/ui/equipment-sheet.js', 'js/ui/my-exercise-sheet.js']) {
    const src = read(f);
    assert.match(src, /from '\.\/controls\.js';/, f);
    assert.doesNotMatch(src, /views\/settings\.js/, `${f}: never the Settings view`);
  }
});

// ---- copy and styles -------------------------------------------------------------------------------------------------

const H5_FILES = ['js/ui/views/edit.js', 'js/ui/strength-editor.js', 'js/ui/equipment-sheet.js', 'js/ui/my-exercise-sheet.js',
  'js/ui/views/workouts.js', 'js/ui/views/workout.js', 'js/ui/exercise-sheet.js', 'js/ui/workouts-model.js',
  'js/core/strength-draft.js'];

test('every copy key the H5 modules name exists, and the keys built from data', () => {
  const keys = new Set();
  for (const f of H5_FILES) {
    const src = read(f);
    for (const m of src.matchAll(/\bt\('([a-zA-Z][\w-]*\.[\w.-]+)'/g)) keys.add(m[1]);
    for (const m of src.matchAll(/\bkey: '([a-zA-Z][\w-]*\.[\w.-]+)'/g)) keys.add(m[1]);
    for (const m of src.matchAll(/'((?:sed|picker|blockmenu|myex|equipSheet)\.[\w.]+)'/g)) keys.add(m[1]);
  }
  assert.ok(keys.size > 120, `found only ${keys.size} keys`);
  assert.deepEqual([...keys].filter((k) => typeof STRINGS[k] !== 'string'), []);
  for (const k of BUILT_KEYS) assert.equal(typeof STRINGS[k], 'string', k);
  for (const p of LOOKS_LIKE) assert.equal(typeof STRINGS[`myex.pattern.${p}`], 'string', p);
  for (const k of ['bands', 'minibands', 'dumbbells', 'kettlebells']) {
    assert.equal(typeof STRINGS[`equipSheet.sum.${k}`], 'string');
    assert.equal(typeof STRINGS[`equipSheet.sum.${k}.one`], 'string');
    assert.equal(typeof STRINGS[`equipSheet.${k}`], 'string');
  }
  for (const c of BAND_COLOURS) assert.equal(typeof STRINGS[`band.color.${c}`], 'string', c);
});

/** The H5 block of js/i18n/en.js: its keys in order. */
function blockKeys() {
  const lines = read('js/i18n/en.js').split('\n');
  const from = lines.findIndex((l) => /^\s*\/\/ ── 2\.1 · H5 .*──\s*$/.test(l));
  const to = lines.findIndex((l) => /^\s*\/\/ ── end 2\.1 · H5 ──\s*$/.test(l));
  assert.ok(from > 0 && to > from, 'the H5 block');
  return lines.slice(from + 1, to).map((l) => /^\s*'([^']+)'\s*:/.exec(l)?.[1]).filter(Boolean);
}

test('the H5 block of en.js and UX §9.22 list the same keys, word for word, in the same order', () => {
  const keys = blockKeys();
  assert.equal(new Set(keys).size, keys.length);
  const ux = read('docs/UX_SPEC.md');
  const a = ux.indexOf('\n### 9.22 ');
  const b = ux.indexOf('\n### 9.23 ', a + 1);
  const rows = [...ux.slice(a, b).matchAll(/^\| `([^`]+)` \| (.*) \|$/gm)].map((m) => [m[1], m[2]]);
  assert.deepEqual(rows.map(([k]) => k), keys, 'UX §9.22 = the H5 block');
  for (const [k, v] of rows) assert.equal(v, STRINGS[k], `${k}: UX §9.22 word for word`);
  assert.ok(keys.every((k) => /^(sed|picker|blockmenu|myex|equipSheet)\./.test(k)), 'H5 namespaces only');
});

test('css/editor.css: tokens only but the nine band swatches; every still on --c-stage; no fixed row widths that clip', () => {
  const css = read('css/editor.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const hexRules = [...css.matchAll(/([^{}]+)\{[^}]*#[0-9a-f]{3,8}\b[^}]*\}/gi)].map((m) => m[1].trim());
  assert.equal(hexRules.length, BAND_COLOURS.length, 'one literal colour per band colour, nothing else');
  for (const c of BAND_COLOURS) assert.ok(hexRules.includes(`.sed-dot[data-colour="${c}"]`), c);
  assert.doesNotMatch(css, /rgba?\(\s*\d/, 'no rgb() literal');
  assert.doesNotMatch(css, /hsla?\(/);
  assert.match(css, /\.sed-thumb \{[^}]*background: var\(--c-stage\)/);
  assert.match(css, /html\[data-route="edit"\] \.toast-root \{/, 'toasts above the sticky footer');
  assert.match(css, /:is\(\.sed-chips, \.eqs-chips, \.myex\) \.chip \{[^}]*white-space: normal/, 'chips wrap their words');
});

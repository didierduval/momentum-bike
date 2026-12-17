// 2.1 integration fixes, group A-editor (the editor, My equipment and loads; UX_SPEC §5.15, §7.36.1, §9.22): a
// weight is one weight unless the exercise is done with a dumbbell in each hand; "Copy to my workouts" keeps the
// loads the library page showed; "Last time" counts an each-side set once; the picker says when Only what I have
// hides every match; a kind switched off in My equipment counts nowhere (the row's line, the dose sheet's chips, the
// loads a workout resolves); the row's line starts capitalised; an own exercise that looks like Jump is a jump; an
// unsaved draft survives a reload in the tab; and the editor's view wiring (Save's line in view, a refused write's own
// message, the Undo toasts going with the editor, Add to a workout… saving to the workout page). The DOM itself was
// driven in headless Chrome (the fix report). Run: node --test tests/fix21-editor.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STRINGS, t } from '../js/ui/strings.js';
import * as D from '../js/core/strength-draft.js';
import {
  STRENGTH_LIMITS as L, itemTarget, kindOn, resolveLoads, validateStrengthWorkout,
} from '../js/core/strength.js';
import { STRENGTH_LIBRARY, strengthWorkoutById } from '../js/core/strength-library.js';
import { CATALOGUE, exerciseById } from '../js/core/exercises.js';
import { validateEquipment } from '../js/core/library.js';
import { NON_STRENGTH_PATTERNS, patternOf } from '../js/core/activity.js';
import { DEFAULT_SETTINGS } from '../js/core/settings.js';
import { bandChoices, lastTimeValue, pairDefault, pickerRows, weightChoices } from '../js/ui/strength-editor.js';
import { equipmentRowValue, setKind } from '../js/ui/equipment-sheet.js';
import { exerciseFromForm, formOf, looksLikeOptions } from '../js/ui/my-exercise-sheet.js';
import { DRAFT_STORE_KEY, keepDraft, keptDraft } from '../js/ui/views/edit.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const text = (v) => (typeof v === 'string' ? v : v?.key ? t(v.key, v.params ?? {}) : '');
/** Whether `src` holds `code` with any indentation after each line break (a source pin). */
const has = (src, code) => src.replace(/\n\s+/g, '\n').includes(code.replace(/\n\s+/g, '\n'));
const count = (src, code) => src.split(code).length - 1;
const ex = (id) => exerciseById(id);
const DEF = DEFAULT_SETTINGS.strength;
const NOW = new Date(2026, 10, 27, 18, 0, 0).getTime();   // Friday 27 Nov 2026, 18:00 local
const HOUR = 3_600_000;
const kindsOf = (eq) => JSON.stringify(eq?.kinds ?? null);

/** The kit of the integration check (E1, E2): dumbbells 4 / 8 / 12, a 12 kg kettlebell, in pairs. */
const KIT = Object.freeze(validateEquipment({ kinds: ['dumbbell', 'kettlebell'], dumbbells: [4, 8, 12],
  kettlebells: [12], pairs: true }));
const BANDS = Object.freeze(validateEquipment({ kinds: ['band', 'miniband'], props: ['door'],
  bands: [{ id: 'b1', level: 2, colour: 'yellow' }, { id: 'b2', level: 4, colour: 'black' }],
  minibands: [{ id: 'm1', level: 3, colour: 'green' }] }));
const EVERYTHING = Object.freeze(validateEquipment({ kinds: ['band', 'miniband', 'dumbbell', 'kettlebell'],
  props: ['door', 'mat', 'chair'], bands: BANDS.bands, minibands: BANDS.minibands, dumbbells: KIT.dumbbells,
  kettlebells: KIT.kettlebells, pairs: true }));

/** A sessionStorage in memory; `fail` makes every access throw (a blocked storage). */
function fakeStore({ fail = false } = {}) {
  const map = new Map();
  const guard = () => { if (fail) throw new Error('SecurityError'); };
  return {
    map,
    getItem: (k) => { guard(); return map.has(k) ? map.get(k) : null; },
    setItem: (k, v) => { guard(); map.set(k, String(v)); },
    removeItem: (k) => { guard(); map.delete(k); },
  };
}

/** A draft with these exercises added to its first block. */
function draftWith(format, ids, { defaults = DEF } = {}) {
  let d = D.newDraft(format, { defaults });
  for (const id of ids) d = D.addItem(d, 0, D.newItem(ex(id), { format, defaults, block: d.blocks[0] }));
  return d;
}

// ---- E1, R2, UPG-2: a weight is one weight unless the exercise is done with a dumbbell in each hand --------------

test('E1: the dose sheet\'s weight is a pair by default only for an exercise done with a dumbbell in each hand', () => {
  const pairs = (id, item = null, equipment = KIT) => pairDefault(ex(id), item ?? { perSide: ex(id).perSide },
    equipment);
  // the goblet squat holds one weight (a dumbbell or the kettlebell), the one-arm row works one side at a time
  assert.equal(pairs('goblet-squat'), false, 'the goblet squat: one weight, never "2 × 12 kg"');
  assert.equal(pairs('one-arm-dumbbell-row'), false, 'the one-arm row: one dumbbell');
  assert.equal(pairs('kettlebell-swing'), false, 'a kettlebell is one');
  for (const id of ['dumbbell-floor-press', 'dumbbell-romanian-deadlift', 'standing-dumbbell-press', 'bicep-curl']) {
    assert.equal(pairs(id), true, `${id}: a dumbbell in each hand`);
    assert.equal(pairs(id, null, { ...KIT, pairs: false }), false, `${id}: "I have them in pairs" off`);
  }
  // the dose's Each side decides, as the rider set it: a curl one arm at a time, a row with both arms
  assert.equal(pairs('bicep-curl', { perSide: true }), false);
  assert.equal(pairs('one-arm-dumbbell-row', { perSide: false }), true);
  // the library doses them the same way (F1's hints): single for the goblet squat and the row, pairs for the rest
  for (const w of STRENGTH_LIBRARY) {
    for (const it of w.blocks.flatMap((b) => b.items).filter((x) => typeof x.load?.kg === 'number')) {
      assert.equal(pairs(it.ex, it), it.load.pair === true, `${w.id} ${it.ex}: the library's own hint`);
    }
  }
  // your own dumbbell exercise: both sides at once is a pair, each side one
  assert.equal(D.defaultPair({ id: 'cx-a', equip: 'dumbbell', perSide: false }), true);
  assert.equal(D.defaultPair({ id: 'cx-a', equip: 'dumbbell', perSide: true }), false);
  assert.equal(D.defaultPair({ id: 'cx-a', equip: 'kettlebell', equipAlt: ['dumbbell'] }), false);
  assert.equal(D.defaultPair(null), false);
  // the sheet reads it for its chips, its stepper and its Two dumbbells switch (before a weight is picked)
  assert.ok(has(read('js/ui/strength-editor.js'), 'const pairNow = () => (isNum(cur()?.load?.kg) '
    + '? cur().load.pair === true\n: pairDefault(exercise, cur(), equipment));'));
});

test('E1: Replace keeps the weight, as a pair only when the new exercise is done with a dumbbell in each hand', () => {
  let d = draftWith('sets', ['bicep-curl']);
  d = D.setItem(d, 0, 0, { load: { kg: 8, pair: true } });
  const swap = (draft, id) => D.replaceItem(draft, 0, 0, ex(id)).blocks[0].items[0].load;
  assert.deepEqual(swap(d, 'goblet-squat'), { kg: 8, pair: false }, 'a curl\'s "2 × 8 kg": the goblet squat\'s 8 kg');
  assert.deepEqual(swap(d, 'one-arm-dumbbell-row'), { kg: 8, pair: false });
  assert.deepEqual(swap(d, 'dumbbell-floor-press'), { kg: 8, pair: true });
  const one = D.setItem(d, 0, 0, { load: { kg: 8, pair: false } });
  assert.deepEqual(swap(one, 'standing-dumbbell-press'), { kg: 8, pair: false }, 'a single weight stays single');
  assert.equal(swap(d, 'kettlebell-swing'), null, 'another kind: no load');
});

// ---- E2: "Copy to my workouts" keeps the loads the library page showed -----------------------------------------

test('E2: a library copy plays the loads its page showed (the rider\'s nearest weights and bands), any kit', () => {
  const kits = [KIT, BANDS, EVERYTHING, validateEquipment({ kinds: ['kettlebell'], kettlebells: [16] }),
    validateEquipment({ kinds: ['band'], dumbbells: [4, 8, 12] }), validateEquipment({ kinds: ['none'] }), null];
  for (const lib of STRENGTH_LIBRARY) {
    for (const kit of kits) {
      const copy = D.copyOf(lib, { name: 'Copy', defaults: DEF, equipment: kit });
      const saved = D.toWorkout(copy, { id: 'sw-copy' });
      assert.equal(saved.source, 'custom');
      lib.blocks.forEach((b, bi) => b.items.forEach((it, ii) => {
        const shown = itemTarget(it, { equipment: kit, workout: lib });
        const played = itemTarget(saved.blocks[bi].items[ii], { equipment: kit, workout: saved });
        assert.deepEqual(played, shown, `${lib.id} ${it.ex} with ${kindsOf(kit)}`);
      }));
    }
  }
  // the integration check's numbers: 8 kg · 2 × 8 kg · 2 × 4 kg · 2 × 4 kg, the goblet squat on the 12 kg
  const loads = D.copyOf(strengthWorkoutById('st-dumbbell'), { name: 'Copy', equipment: KIT }).blocks[0].items
    .map((it) => [it.ex, it.load]);
  assert.deepEqual(loads, [['goblet-squat', { kg: 12, pair: false }], ['one-arm-dumbbell-row', { kg: 8, pair: false }],
    ['dumbbell-floor-press', { kg: 8, pair: true }], ['dumbbell-romanian-deadlift', { kg: 8, pair: true }],
    ['standing-dumbbell-press', { kg: 4, pair: true }], ['bicep-curl', { kg: 4, pair: true }]]);
  // a band level becomes his band, so the dose sheet presses its chip; with none listed the level stays
  const band = D.copyOf(strengthWorkoutById('st-band-upper'), { name: 'Copy', equipment: BANDS });
  assert.deepEqual(band.blocks[0].items[0].load, { band: 'b1', bandLevel: 2 });
  assert.deepEqual(D.copyOf(strengthWorkoutById('st-band-upper'), { name: 'Copy' }).blocks[0].items[0].load,
    { bandLevel: 2 });
  // one of yours (Duplicate) keeps its loads as they are
  const curl = D.setItem(draftWith('sets', ['bicep-curl']), 0, 0, { load: { kg: 7, pair: true } });
  const mine = D.toWorkout({ ...curl, name: 'Mine' }, { id: 'sw-mine' });
  assert.deepEqual(D.copyOf(mine, { name: 'Copy', equipment: KIT }).blocks[0].items[0].load, { kg: 7, pair: true });
  // the editor passes My equipment
  assert.ok(has(read('js/ui/views/edit.js'), "draft = D.copyOf(src, { name: t('wo.my.copyName', "
    + '{ name: workoutText(src) }), taken, defaults,\nequipment: lib?.equipment ?? null, used: this.ctx.train?.lastLoads?.(src.id) ?? null });'));
});

// ---- E4, R5: "Last time" counts an each-side set once ------------------------------------------------------------

test('E4: "Last time" of an each-side exercise counts each set once: "3 × 8 each side"', () => {
  const at = NOW - HOUR;
  const set = (n, side, extra = {}) => ({ at, mode: 'reps', reps: 8, sec: null, kg: null, band: null, pair: false,
    set: n, round: 1, side, ...extra });
  const last = (sets) => text(lastTimeValue(sets, { now: NOW }));
  const lunge = [set(1, 'L'), set(1, 'R'), set(2, 'L'), set(2, 'R'), set(3, 'L'), set(3, 'R')];
  assert.equal(last(lunge), 'Last time: 3 × 8 each side · today');
  assert.equal(last(lunge.map((s) => ({ ...s, reps: 10, kg: 10 }))), 'Last time: 3 × 10 each side · 10 kg · today');
  const fewer = [set(1, 'L'), set(1, 'R'), set(2, 'L', { reps: 6 }), set(2, 'R', { reps: 6 })];
  assert.equal(last(fewer), 'Last time: 8 · 6 reps each side · today');
  // a circuit's rounds, a side done alone, the same exercise in a second block: each set once all the same
  const rounds = [1, 2, 3].flatMap((r) => [set(1, 'L', { round: r }), set(1, 'R', { round: r })]);
  assert.equal(last(rounds), 'Last time: 3 × 8 each side · today');
  assert.equal(last([set(1, 'L'), set(1, 'R'), set(2, 'R'), set(3, 'L'), set(3, 'R')]),
    'Last time: 3 × 8 each side · today', 'a left side not done: its right side is the set');
  assert.equal(last([...lunge, set(1, 'L'), set(1, 'R')]), 'Last time: 4 × 8 each side · today');
  const hold = (side) => set(1, side, { mode: 'time', reps: null, sec: 40 });
  assert.equal(last([hold('L'), hold('R')]), 'Last time: 1 × 0:40 each side · today');
  // an exercise done on both sides at once reads as before
  assert.equal(last([set(1, null), set(2, null)]), 'Last time: 2 × 8 · today');
});

// ---- E8: the picker says when Only what I have hides every match --------------------------------------------------

test('E8: the picker says equipSheet.noneFits when Only what I have hides every match (not when none match)', () => {
  const bandsOnly = validateEquipment({ kinds: ['band'] });
  const nameOf = (x) => t(`ex.${x.id}.name`);
  const rows = (o) => pickerRows(CATALOGUE, { equipment: bandsOnly, nameOf, ...o });
  const goblet = rows({ mine: true, query: 'goblet' });
  assert.deepEqual([goblet.tiles.length, goblet.hidden], [0, true], 'the switch hides the goblet squat');
  assert.deepEqual(rows({ mine: false, query: 'goblet' }).tiles.map((x) => x.id), ['goblet-squat']);
  assert.equal(rows({ mine: false, query: 'goblet' }).hidden, false);
  const none = rows({ mine: true, query: 'zzzz' });
  assert.deepEqual([none.tiles.length, none.hidden], [0, false], 'nothing matches anyway: the count says it');
  const chips = rows({ mine: true, equip: ['kettlebell'] });
  assert.deepEqual([chips.tiles.length, chips.hidden], [0, true], 'the Kettlebell chip with no kettlebell');
  assert.ok(rows({ mine: true, query: 'band' }).tiles.length > 0);
  // nothing said yet: the switch counts body weight only, as the Library does (fitsBasis; W8 at the integration)
  assert.equal(pickerRows(CATALOGUE, { mine: true, equipment: null, query: 'goblet', nameOf }).hidden, true);
  assert.equal(pickerRows(CATALOGUE, { mine: true, equipment: null, query: 'squat', nameOf }).tiles
    .every((x) => (CATALOGUE.find((e) => e.id === x.id)?.equip ?? 'none') === 'none'), true);
  const src = read('js/ui/strength-editor.js');
  assert.ok(has(src, "const none = h('p', { class: 'dq picker-none', hidden: true }, icon('info'),\n"
    + "h('span', null, t('equipSheet.noneFits')));"));
  assert.ok(has(src, 'none.hidden = !hidden;'));
  assert.ok(has(src, 'count,\nnone,\nmissed,\nrows), {'), 'under the count');
});

// ---- W2, settings-2, R3: a kind switched off keeps its list and counts nowhere --------------------------------------

test('W2: a kind switched off counts nowhere: not in the row\'s line, the dose sheet\'s chips or the loads', () => {
  // the row's line (Settings › Strength and the hub): Kettlebells off keeps its 12 kg for later, unsaid
  const kbOff = validateEquipment(setKind(EVERYTHING, 'kettlebell', false));
  assert.deepEqual(kbOff.kettlebells, [12], 'the list is kept');
  assert.equal(equipmentRowValue(kbOff), '2 bands · 1 mini-band · 3 dumbbells');
  let off = EVERYTHING;
  for (const k of ['band', 'miniband', 'dumbbell', 'kettlebell']) off = setKind(off, k, false);
  assert.deepEqual(validateEquipment(off).kinds, ['none']);
  assert.equal(equipmentRowValue(off), 'Body weight only', 'all kinds off: body weight only');
  // kindOn: the switch, or every list while no kind is said at all
  assert.equal(kindOn(kbOff, 'kettlebell'), false);
  assert.equal(kindOn(kbOff, 'dumbbell'), true);
  assert.equal(kindOn({ dumbbells: [4] }, 'dumbbell'), true, 'never answered: the lists as they are');
  assert.equal(kindOn(null, 'band'), true);
  assert.equal(kindOn({ kinds: ['none'], bands: [{ id: 'b1', level: 2 }] }, 'band'), false);
  // the dose sheet offers none of its weights or bands
  assert.deepEqual(weightChoices(ex('goblet-squat'), kbOff), [4, 8, 12], 'the goblet squat: the dumbbells only');
  assert.deepEqual(weightChoices(ex('kettlebell-swing'), kbOff), []);
  assert.deepEqual(weightChoices(ex('kettlebell-swing'), EVERYTHING), [12]);
  assert.deepEqual(bandChoices(validateEquipment(setKind(BANDS, 'band', false))), []);
  assert.deepEqual(bandChoices(BANDS).map((b) => b.id), ['b1', 'b2']);
  assert.deepEqual(bandChoices(validateEquipment(setKind(BANDS, 'miniband', false)), { mini: true }), []);
  assert.deepEqual(bandChoices(BANDS, { mini: true }).map((b) => b.id), ['m1']);
  // the loads: a library weight hint stays the hint (as with nothing listed), a band level a level alone
  const dumbbell = strengthWorkoutById('st-dumbbell');
  const row = dumbbell.blocks[0].items.find((it) => it.ex === 'one-arm-dumbbell-row');
  const dbOff = validateEquipment(setKind(KIT, 'dumbbell', false));
  assert.equal(itemTarget(row, { equipment: KIT, workout: dumbbell }).kg, 8, 'on: his nearest dumbbell');
  assert.equal(itemTarget(row, { equipment: dbOff, workout: dumbbell }).kg, 10, 'off: the hint, not his 8 kg');
  const kb15 = strengthWorkoutById('st-kettlebell');
  const goblet = kb15.blocks.flatMap((b) => b.items).find((it) => it.ex === 'goblet-squat');
  assert.equal(itemTarget(goblet, { equipment: KIT, workout: kb15 }).kg, 12);
  const bellsOff = { ...KIT, kettlebells: [16], kinds: ['dumbbell'] };
  assert.equal(itemTarget(goblet, { equipment: bellsOff, workout: kb15 }).kg, 12,
    'kettlebells off: the goblet squat holds his nearest dumbbell, not his 16 kg kettlebell');
  const upper = strengthWorkoutById('st-band-upper');
  const pull = upper.blocks[0].items[0];
  const bandsOff = validateEquipment(setKind(BANDS, 'band', false));
  assert.deepEqual(itemTarget(pull, { equipment: BANDS, workout: upper }).band, { level: 2, colour: 'yellow' });
  assert.deepEqual(itemTarget(pull, { equipment: bandsOff, workout: upper }).band, { level: 2, colour: null },
    'bands off: "Light band", as the Needs line says he needs a band');
  const own = { ex: 'banded-row', mode: 'reps', reps: 12, sets: 3, restSec: 60, load: { band: 'b2', bandLevel: 4 } };
  assert.deepEqual(itemTarget(own, { equipment: bandsOff, workout: { source: 'custom' } }).band,
    { level: 4, colour: null }, 'his own workout\'s band, switched off: its level alone');
  const lower = strengthWorkoutById('st-band-lower');
  const walk = lower.blocks[0].items.find((it) => it.ex === 'banded-lateral-walk');
  assert.deepEqual(itemTarget(walk, { equipment: BANDS, workout: lower }).band, { level: 3, colour: 'green' });
  const minisOff = validateEquipment(setKind(BANDS, 'miniband', false));
  assert.deepEqual(itemTarget(walk, { equipment: minisOff, workout: lower }).band, { level: 2, colour: null },
    'mini-bands off');
  // the plan as run (record.strength.workout) the same way
  assert.deepEqual(resolveLoads(upper, { equipment: bandsOff }).blocks[0].items[0].load, { bandLevel: 2 });
  assert.deepEqual(resolveLoads(dumbbell, { equipment: dbOff }).blocks[0].items[1].load, { kg: 10, pair: false });
  // the dose sheet draws its chips from them
  const src = read('js/ui/strength-editor.js');
  assert.ok(has(src, 'const bands = bandChoices(equipment, { mini });'));
  assert.ok(has(src, 'const choices = weightChoices(exercise, equipment);'));
});

// ---- settings-5: the row's line starts capitalised ---------------------------------------------------------------

test('settings-5: a kind with nothing listed starts the row\'s line capitalised ("Bands"), lower case after', () => {
  assert.equal(equipmentRowValue({ kinds: ['band'] }), 'Bands');
  assert.equal(equipmentRowValue({ kinds: ['band', 'dumbbell'] }), 'Bands · dumbbells');
  assert.equal(equipmentRowValue({ kinds: ['miniband', 'kettlebell'] }), 'Mini-bands · kettlebells');
  assert.equal(equipmentRowValue({ kinds: ['kettlebell'] }), 'Kettlebells');
  assert.equal(equipmentRowValue({ kinds: ['band', 'dumbbell'], bands: [{ id: 'b1', level: 2 }] }),
    '1 band · dumbbells');
  for (const [kind, key] of [['band', 'bands'], ['miniband', 'minibands'], ['dumbbell', 'dumbbells'],
    ['kettlebell', 'kettlebells']]) {
    assert.equal(STRINGS[`equipSheet.${key}`], t(`wt.kinds.${kind}`).replace(/^./, (c) => c.toUpperCase()), kind);
  }
});

// ---- R7: an own exercise that looks like Jump is a jump (a strength day counts it) ----------------------------------

test('R7: an own exercise that looks like Jump saves the pattern jump, which counts toward a strength day', () => {
  const options = looksLikeOptions();
  const jump = options.find((o) => o.pattern === 'jump');
  assert.ok(jump, 'Jump is offered');
  assert.equal(ex(jump.ex).pattern, 'cardio', 'drawn by a cardio exercise\'s figure (a jumping jack)');
  const form = { ...formOf(null, { looksLike: options }), name: 'Jump squat', fig: jump.fig, pattern: jump.pattern };
  const x = exerciseFromForm(form, { id: 'cx-jump', looksLike: options });
  assert.deepEqual([x.pattern, x.fig], ['jump', jump.fig]);
  const record = { strength: { workout: { exercises: [x] } } };
  assert.ok(!NON_STRENGTH_PATTERNS.includes(patternOf('cx-jump', record)), 'its sets count toward a strength day');
  // edited later without touching Looks like: still a jump
  const edited = { ...formOf(x, { looksLike: options }), name: 'Jump squats' };
  assert.equal(exerciseFromForm(edited, { id: x.id, prev: x, looksLike: options }).pattern, 'jump');
  // every suggestion saves its own movement; a figure picked under More… its exercise's
  for (const o of options) {
    const picked = exerciseFromForm({ ...form, fig: o.fig, pattern: o.pattern }, { id: 'cx-a', looksLike: options });
    assert.equal(picked.pattern, o.pattern, o.pattern);
  }
  const cardio = CATALOGUE.find((e) => e.id === jump.ex);
  const more = exerciseFromForm({ ...form, fig: cardio.fig, pattern: cardio.pattern },
    { id: 'cx-a', looksLike: options });
  assert.equal(more.pattern, 'cardio', 'Jumping jack under More…: cardio');
  // a figure changed without its movement (an older caller): the figure's exercise's, as before
  assert.equal(exerciseFromForm({ ...form, fig: 'banded-row' }, { id: 'cx-a', looksLike: options }).pattern, 'pull');
  const src = read('js/ui/my-exercise-sheet.js');
  assert.ok(has(src, 'form.fig = tile.fig;\nform.pattern = tile.pattern ?? null;'));
  assert.ok(has(src, 'exerciseFromForm(form, { id: exId, lang: prev?.lang ?? uiLang(ctx), prev, '
    + 'looksLike: options })'));
});

// ---- E7: an unsaved draft survives a reload in the tab -------------------------------------------------------------

test('E7: the tab keeps an unsaved draft per editor address, for 6 hours, and reads it back as it was', () => {
  const store = fakeStore();
  const start = D.draftOf(strengthWorkoutById('st-dumbbell'), { defaults: DEF });
  let draft = D.setItem(D.setBlock(start, 0, { rounds: 2 }), 0, 1, { reps: 12, load: { kg: 8, pair: false } });
  draft = { ...draft, name: 'My dumbbells', note: 'Slow\nand steady' };
  keepDraft(store, 'edit:sw-a', { draft, start }, NOW);
  const back = keptDraft(store, 'edit:sw-a', NOW + HOUR);
  assert.deepEqual(back, { draft, start, added: null }, 'exactly as it was');
  assert.equal(D.isDirty(back.draft, back.start), true);
  assert.equal(keptDraft(store, 'edit:sw-b', NOW), null, 'per editor address');
  assert.equal(keptDraft(store, 'edit:sw-a', NOW + 6 * HOUR), null, '6 hours at most');
  // dropped on Save, Discard or a draft changed back; the record goes with its last entry
  keepDraft(store, 'edit:sw-a', null, NOW);
  assert.equal(keptDraft(store, 'edit:sw-a', NOW), null);
  assert.equal(store.map.has(DRAFT_STORE_KEY), false);
  // at most four addresses, the newest; stale ones go at the next write
  const keys = () => Object.keys(JSON.parse(store.map.get(DRAFT_STORE_KEY))).sort();
  for (let i = 0; i < 6; i += 1) keepDraft(store, `new:st-${i}:`, { draft, start }, NOW + i);
  assert.deepEqual(keys(), ['new:st-2:', 'new:st-3:', 'new:st-4:', 'new:st-5:']);
  keepDraft(store, 'new::', { draft, start }, NOW + 7 * HOUR);
  assert.deepEqual(keys(), ['new::']);
  // another version, damaged text, a blocked storage: nothing comes back and nothing throws
  store.map.set(DRAFT_STORE_KEY, JSON.stringify({ 'new::': { v: 2, at: NOW, draft, start } }));
  assert.equal(keptDraft(store, 'new::', NOW), null);
  store.map.set(DRAFT_STORE_KEY, '{nope');
  assert.equal(keptDraft(store, 'new::', NOW), null);
  keepDraft(store, 'new::', { draft, start }, NOW);
  assert.deepEqual(keptDraft(store, 'new::', NOW), { draft, start, added: null }, 'a damaged record is written afresh');
  const blocked = fakeStore({ fail: true });
  assert.doesNotThrow(() => keepDraft(blocked, 'new::', { draft, start }, NOW));
  assert.equal(keptDraft(blocked, 'new::', NOW), null);
  assert.doesNotThrow(() => keepDraft(null, 'new::', { draft, start }, NOW));
  assert.equal(keptDraft(null, 'new::', NOW), null);
});

test('E7: reviveDraft gives back every draft the model makes, and refuses what is not one', () => {
  const round = (d) => D.reviveDraft(JSON.parse(JSON.stringify(d)));
  for (const w of STRENGTH_LIBRARY) {
    const d = D.draftOf(w, { defaults: DEF });
    assert.deepEqual(round(d), d, `${w.id}: edit`);
    const c = D.copyOf(w, { name: 'Copy', equipment: EVERYTHING });
    assert.deepEqual(round(c), c, `${w.id}: a copy`);
  }
  let seed = 11;
  const rand = (n) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed % n;
  };
  const formats = ['circuit', 'sets', 'intervals', 'superset'];
  for (let run = 0; run < 60; run += 1) {
    let d = D.newDraft(formats[rand(4)], { defaults: DEF });
    if (rand(2)) d = D.addBlock(d, { kind: 'warmup' });
    if (rand(2)) d = D.addBlock(d, { kind: 'main', format: formats[rand(4)] });
    if (rand(3) === 0) d = D.addBlock(d, { kind: 'cooldown' });
    d.blocks.forEach((b, i) => {
      for (let k = 0, n = rand(5); k < n; k += 1) {
        d = D.addItem(d, i, D.newItem(CATALOGUE[rand(CATALOGUE.length)], { format: b.format, block: d.blocks[i] }));
      }
    });
    if (rand(2) && d.blocks[0].items.length) d = D.deleteItem(d, 0, 0).draft;
    d = { ...d, name: rand(2) ? `Run ${run}` : '', note: rand(2) ? 'Note' : '' };
    assert.deepEqual(round(d), d, `run ${run}`);
  }
  // your own exercises come back through validateOwnExercise
  const towel = { id: 'cx-towel', name: 'Towel row', fig: 'banded-row', equip: 'none' };
  const item = { ex: 'cx-towel', mode: 'reps', reps: 10 };
  const own = D.withOwnExercise(D.addItem(D.newDraft('circuit'), 0, item), towel);
  assert.equal(round(own).exercises[0].pattern, 'pull');
  // not a draft
  const good = draftWith('circuit', ['push-up', 'plank']);
  const bad = (change) => D.reviveDraft(change(JSON.parse(JSON.stringify(good))));
  assert.equal(D.reviveDraft(null), null);
  assert.equal(D.reviveDraft({ blocks: [] }), null, 'no block');
  assert.equal(bad((d) => { d.blocks[0].format = 'tabata'; return d; }), null, 'an unknown format');
  assert.equal(bad((d) => { d.blocks[0].items[1].key = d.blocks[0].items[0].key; return d; }), null, 'a key twice');
  assert.equal(bad((d) => { d.blocks[0].items[0].key = 7; return d; }), null, 'a key that is not one');
  assert.equal(bad((d) => { d.blocks[0].items[0].ex = '../x'; return d; }), null, 'an id that is not one');
  const cool = (d) => ({ ...d.blocks[0], key: 'k90', kind: 'cooldown', items: [] });
  assert.equal(bad((d) => { d.blocks.unshift(cool(d)); return d; }), null, 'a cool-down first');
  assert.equal(bad((d) => {
    d.blocks = Array.from({ length: 5 }, (_, i) => ({ ...d.blocks[0], key: `k${50 + i}`, items: [] }));
    return d;
  }), null, 'five main blocks');
  assert.equal(bad((d) => {
    d.blocks[0].items = Array.from({ length: 13 }, (_, i) => ({ ...d.blocks[0].items[0], key: `k${60 + i}` }));
    return d;
  }), null, '13 exercises in a block');
  // numbers kept in their limits, text as typed (within its length)
  const odd = bad((d) => ({ ...d, name: 'x'.repeat(90), intensity: 'max', blocks: [{ ...d.blocks[0], rounds: 99,
    roundRestSec: -4, items: d.blocks[0].items.map((it) => ({ ...it, reps: 400, load: { kg: 900, pair: 1 } })) }] }));
  assert.deepEqual([odd.name.length, odd.intensity, odd.blocks[0].rounds, odd.blocks[0].roundRestSec],
    [L.nameLength, 'steady', L.rounds.max, 0]);
  assert.deepEqual([odd.blocks[0].items[0].reps, odd.blocks[0].items[0].load],
    [L.reps.max, { kg: L.kg.max, pair: false }]);
  const saved = D.toWorkout({ ...odd, name: 'Odd' }, { id: 'sw-odd' });
  assert.ok(saved && validateStrengthWorkout(saved), 'what comes back saves');
});

test('E7: the editor keeps its draft in the tab while it differs and drops it on Save, Discard and when clean', () => {
  const src = read('js/ui/views/edit.js');
  assert.ok(has(src, "export const DRAFT_STORE_KEY = 'momentum.editDraft';"));
  assert.ok(has(src, 'const entry = this.dirty() ? { draft: this.draft, start: this.start, added: this.added } '
    + ': null;\nkeepDraft(tabStore(), this.route.key, entry, Date.now());'));
  // every change: the block and exercise edits (setDraft), the name, the note, an exercise the address adds
  assert.ok(has(src, 'setDraft(next) {\nif (!next || next === this.draft) return false;\nthis.draft = next;\n'
    + 'this.keep();'));
  assert.ok(has(src, 'this.draft = { ...this.draft, name: this.nameInput.value };\nthis.keep();'));
  assert.ok(has(src, 'this.draft = { ...this.draft, note: this.noteInput.value };\nthis.keep();'));
  assert.ok(has(src, 'if (x) {\nthis.draft = D.appendExercise(this.draft, x, { defaults: this.defaults });\n'
    + 'this.added = add;\n}\nthis.keep();'));
  // read back first (a reload skips begin(): no second &add=), dropped when the rider leaves
  assert.ok(has(src, 'const kept = inMemory ? parked : keptDraft(tabStore(), r.key, now);'));
  assert.ok(has(src, 'this.exiting = true;\nthis.dropUndo();\n'
    + 'keepDraft(tabStore(), this.route.key, null, Date.now());'));
  // sessionStorage only through the guarded helpers
  assert.equal(count(src, 'globalThis.sessionStorage'), 1, 'tabStore() alone');
  assert.doesNotMatch(src, /sessionStorage\??\.(?:getItem|setItem|removeItem)/);
  assert.ok(has(src, 'function tabStore() {\ntry {\nreturn globalThis.sessionStorage ?? null;\n} catch {'));
});

test('E7 (check): a kept draft remembers the exercise Add to a workout… put in it (a reload adds it once)', () => {
  const store = fakeStore();
  const start = D.draftOf(strengthWorkoutById('st-core-10'), { defaults: DEF });
  const draft = D.appendExercise(start, ex('glute-bridge'), { defaults: DEF });
  keepDraft(store, 'edit:sw-a', { draft, start, added: 'glute-bridge' }, NOW);
  assert.deepEqual(keptDraft(store, 'edit:sw-a', NOW), { draft, start, added: 'glute-bridge' });
  keepDraft(store, 'edit:sw-a', { draft, start, added: null }, NOW);
  assert.equal(keptDraft(store, 'edit:sw-a', NOW).added, null, 'a plain edit');
  assert.equal(Object.hasOwn(JSON.parse(store.map.get(DRAFT_STORE_KEY))['edit:sw-a'], 'added'), false);
  store.map.set(DRAFT_STORE_KEY, JSON.stringify({ 'edit:sw-a': { v: 1, at: NOW, draft, start, added: '../x' } }));
  assert.deepEqual(keptDraft(store, 'edit:sw-a', NOW), { draft, start, added: null }, 'not an exercise id: none');
  // the view: a kept (or parked) draft takes the address's exercise unless it is the one already in it — a reload of
  // an Add to a workout… adds nothing twice; Add to a workout… on a draft kept from a plain edit adds its exercise
  const src = read('js/ui/views/edit.js');
  assert.ok(has(src, "this.added = typeof kept.added === 'string' ? kept.added : null;\n"
    + 'if (r.add && r.add !== this.added) this.addFromRoute();\nreturn;'));
  assert.ok(has(src, 'this.added = null;\nif (this.route.add) this.addFromRoute();\nelse this.keep();'));
  assert.ok(has(src, 'parked = { key: this.route.key, draft: this.draft, start: this.start, added: this.added, '
    + 'at: Date.now() };'));
});

// ---- E3, R4, E5/R8, E12: the editor's view wiring (driven in headless Chrome) ------------------------------------

test('E3, R4, E5, E12: Save\'s line in view, a refused write\'s own message, Undo toasts go with the editor', () => {
  const src = read('js/ui/views/edit.js');
  // E3: the workout's own line (3 hours, 300 sets, 50 workouts) is brought into view above the sticky footer
  assert.ok(has(src, "this.saveBtn.focus();\nthis.listErr.scrollIntoView?.({ block: 'center' });"));
  // R4: a refused write says why, and "You have 50 strength workouts" never replaces it
  assert.ok(has(src, '} catch (err) {\nrefused = true;'));
  assert.ok(has(src, 'if (refused || !this.listErr.hidden) return;\n'
    + "ctx.ui?.toast?.(t('sed.full'), { kind: 'warn' });"));
  // E5, R8: both Undo toasts through undoToast(), whose dismiss goes on exit and on unmount
  assert.equal(count(src, "this.undoToast(t('sed.blockRemoved')"), 1);
  assert.equal(count(src, "this.undoToast(t('sed.removed'"), 1);
  assert.doesNotMatch(src, /this\.ctx\.ui\?\.toast\?\.\(t\('sed\.(?:blockRemoved|removed)'/);
  assert.ok(has(src, "this.dismissUndo = typeof dismiss === 'function' ? dismiss : null;"));
  assert.equal(count(src, 'this.dropUndo();'), 3, 'a new toast, exit(), destroy()');
  // E12: Add to a workout… saves to the workout page, in the editor's place
  assert.ok(has(src, 'const toPage = !forPart && (!draft.id || !!this.route.add);'));   // 2.17.0 a session part's copy
});

// ---- R9, decision 5: the copy and the comments -------------------------------------------------------------------

test('R9: Only what I have says what it hides (bands and weights; props never hide anything)', () => {
  const line = 'Hides what needs bands or weights that aren\'t in My equipment.';
  assert.equal(t('equipSheet.onlyMineSub'), line);
  assert.ok(read('docs/UX_SPEC.md').includes(`| \`equipSheet.onlyMineSub\` | ${line} |`));
});

test('decision 5: the editor reads Settings › Strength\'s rest between sets only (restMoveSec is not used)', () => {
  const src = read('js/core/strength-draft.js');
  assert.doesNotMatch(src, /restMoveSec/);
  assert.ok(src.includes('Sets takes its rest from Settings › Strength (settings.strength.restSetSec).'));
});

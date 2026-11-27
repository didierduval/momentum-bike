// The exercise content of 2.0 (F1; ARCHITECTURE §10 D34, PLAN §3.2, §3.5, §8.4, UX_SPEC §9.20): js/core/exercises.js
// (the catalogue, its lookups and search) and js/core/strength-library.js (the ready-made workouts). Frozen ids per
// release; every exercise's shape, dose, tempo, figure id and MET (with its 2011 Compendium code); the copy of the F1
// block of js/i18n/en.js against UX_SPEC §9.20 word for word, both ways; the four workouts as PLAN §3.5 lists them, and
// their minutes from the estimate of PLAN §3.4 — written out here, and compared with strength.estimateSec as soon as
// F2's body replaces the S0 stub. Run: npm test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  CATALOGUE, EQUIPMENT, PROPS, AREAS, PATTERNS, exerciseById, searchExercises, validateOwnExercise,
} from '../js/core/exercises.js';
import { STRENGTH_LIBRARY, strengthWorkoutById } from '../js/core/strength-library.js';
import {
  STRENGTH_LIMITS, BLOCK_KINDS, BLOCK_FORMATS, ITEM_MODES, INTENSITIES, STRENGTH_ID_RE, estimateSec,
  validateStrengthWorkout,
} from '../js/core/strength.js';
import { NON_STRENGTH_PATTERNS, strengthSetCount } from '../js/core/activity.js';
import { DEFAULT_SETTINGS } from '../js/core/settings.js';
import { STRINGS } from '../js/i18n/en.js';
import { figureIds, figureById } from '../js/figure/poses.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

// ---- PLAN §8.4 -------------------------------------------------------------------------------------------------------

/** The 58 ids of PLAN §8.4 with their release: stable forever (records, PR keys, links, dictionaries, figures). */
const PLAN_IDS = Object.freeze([
  ['bodyweight-squat', '2.0'], ['reverse-lunge', '2.0'], ['glute-bridge', '2.0'], ['wall-sit', '2.0'],
  ['calf-raise', '2.1'], ['push-up', '2.0'], ['knee-push-up', '2.0'], ['bench-dip', '2.0'], ['plank', '2.0'],
  ['side-plank', '2.0'], ['dead-bug', '2.0'], ['bird-dog', '2.0'], ['crunch', '2.0'], ['mountain-climber', '2.0'],
  ['jumping-jack', '2.0'], ['high-knees', '2.0'], ['burpee', '2.1'], ['cat-cow-stretch', '2.1'],
  ['worlds-greatest-stretch', '2.1'], ['kneeling-hip-flexor-stretch', '2.1'], ['hamstring-stretch', '2.1'],
  ['band-pull-apart', '2.0'], ['banded-row', '2.0'], ['band-chest-press', '2.0'], ['band-overhead-press', '2.0'],
  ['band-bicep-curl', '2.0'], ['banded-squat', '2.1'], ['banded-glute-bridge', '2.1'], ['banded-lateral-walk', '2.1'],
  ['goblet-squat', '2.1'], ['dumbbell-romanian-deadlift', '2.1'], ['one-arm-dumbbell-row', '2.1'],
  ['dumbbell-floor-press', '2.1'], ['standing-dumbbell-press', '2.1'], ['bicep-curl', '2.1'], ['kettlebell-swing', '2.1'],
  ['superman', '2.2'], ['prone-y-raise', '2.2'], ['lateral-lunge', '2.2'], ['single-leg-glute-bridge', '2.2'],
  ['jump-squat', '2.2'], ['incline-push-up', '2.2'], ['pike-push-up', '2.2'], ['bicycle-crunch', '2.2'],
  ['russian-twist', '2.2'], ['lying-leg-raise', '2.2'], ['banded-face-pull', '2.2'], ['band-triceps-extension', '2.2'],
  ['donkey-kick', '2.5'], ['banded-lat-pulldown', '2.5'], ['banded-pallof-press', '2.5'], ['split-squat', '2.5'],
  ['single-leg-romanian-deadlift', '2.5'], ['lateral-raise', '2.5'], ['dumbbell-overhead-tricep-extension', '2.5'],
  ['farmer-carry', '2.5'], ['kettlebell-deadlift', '2.5'], ['dumbbell-thruster', '2.5'],
]);
const ALL_IDS = new Set(PLAN_IDS.map(([id]) => id));

/** The 2.0 rows of PLAN §8.4: English name, equipment, mode, each side, view, and the usual dose
 * [sets or [min, max], [low, high] reps or seconds, rest or [min, max]]. */
const PLAN_2_0 = Object.freeze({
  'bodyweight-squat': ['Bodyweight squat', 'none', 'reps', false, 'side', [3, [12, 15], 60]],
  'reverse-lunge': ['Reverse lunge', 'none', 'reps', true, 'side', [3, [8, 10], 60]],
  'glute-bridge': ['Glute bridge', 'none', 'reps', false, 'side', [3, [12, 15], 45]],
  'wall-sit': ['Wall sit', 'wall', 'time', false, 'side', [3, [30, 45], 45]],
  'push-up': ['Push-up', 'none', 'reps', false, 'side', [3, [6, 12], [60, 90]]],
  'knee-push-up': ['Knee push-up', 'none', 'reps', false, 'side', [3, [8, 15], 60]],
  'bench-dip': ['Chair dip', 'chair', 'reps', false, 'side', [3, [8, 12], 60]],
  plank: ['Plank', 'none', 'time', false, 'side', [3, [20, 45], [30, 45]]],
  'side-plank': ['Side plank', 'none', 'time', true, 'front', [[2, 3], [20, 30], 30]],
  'dead-bug': ['Dead bug', 'none', 'reps', true, 'side', [3, [8, 8], 45]],
  'bird-dog': ['Bird dog', 'none', 'reps', true, 'side', [3, [8, 8], 45]],
  crunch: ['Crunch', 'none', 'reps', false, 'side', [3, [12, 20], 45]],
  'mountain-climber': ['Mountain climber', 'none', 'time', false, 'side', [[3, 4], [20, 40], [20, 30]]],
  'jumping-jack': ['Jumping jack', 'none', 'time', false, 'front', [[3, 4], [30, 45], [15, 30]]],
  'high-knees': ['High knees', 'none', 'time', false, 'side', [4, [20, 30], 30]],
  'band-pull-apart': ['Band pull-apart', 'band', 'reps', false, 'front', [3, [15, 20], 45]],
  'banded-row': ['Band row', 'band', 'reps', false, 'side', [3, [12, 15], 60]],
  'band-chest-press': ['Band chest press', 'band', 'reps', false, 'side', [3, [10, 15], 60]],
  'band-overhead-press': ['Band overhead press', 'band', 'reps', false, 'side', [3, [10, 12], 60]],
  'band-bicep-curl': ['Band biceps curl', 'band', 'reps', false, 'side', [3, [12, 15], 45]],
});
const IDS_2_0 = Object.freeze(PLAN_IDS.filter(([, rel]) => rel === '2.0').map(([id]) => id));

/** The 2011 Compendium of Physical Activities (Ainsworth et al.), the codes the catalogue uses, with their METs. */
const COMPENDIUM_2011 = Object.freeze({
  '02020': 8.0,   // calisthenics (e.g., push ups, sit ups, pull-ups, jumping jacks), vigorous effort
  '02022': 3.8,   // calisthenics (e.g., push ups, sit ups, pull-ups, lunges), moderate effort
  '02024': 2.8,   // calisthenics (e.g., situps, abdominal crunches), light effort
  '02030': 3.5,   // calisthenics, light or moderate effort, general (e.g., back exercises), going up & down from floor
  '02054': 3.5,   // resistance (weight) training, multiple exercises, 8-15 repetitions at varied resistance
  '12025': 8.0,   // running: jogging, in place
});
const MET_CODE = Object.freeze({
  'bodyweight-squat': '02022', 'reverse-lunge': '02022', 'glute-bridge': '02030', 'wall-sit': '02030',
  'push-up': '02022', 'knee-push-up': '02030', 'bench-dip': '02022', plank: '02030', 'side-plank': '02030',
  'dead-bug': '02024', 'bird-dog': '02030', crunch: '02024', 'mountain-climber': '02020', 'jumping-jack': '02020',
  'high-knees': '12025', 'band-pull-apart': '02054', 'banded-row': '02054', 'band-chest-press': '02054',
  'band-overhead-press': '02054', 'band-bicep-curl': '02054',
});

// ---- the catalogue ---------------------------------------------------------------------------------------------------

test('PLAN §8.4 lists 58 unique ids; the catalogue holds the 20 of 2.0 in its order, then an empty 2.1 block', () => {
  assert.equal(PLAN_IDS.length, 58);
  assert.equal(ALL_IDS.size, 58);
  assert.equal(IDS_2_0.length, 20);
  assert.deepEqual(Object.keys(PLAN_2_0).sort(), [...IDS_2_0].sort());
  // frozen: removing, renaming or reordering an id of a shipped release fails here
  assert.deepEqual(CATALOGUE.filter((x) => x.since === '2.0').map((x) => x.id), IDS_2_0);
  assert.deepEqual(CATALOGUE.map((x) => x.id), IDS_2_0, 'the 2.1 block is still empty in 2.0');
  assert.equal(new Set(CATALOGUE.map((x) => x.id)).size, CATALOGUE.length, 'ids are unique');
  for (const x of CATALOGUE) {
    assert.ok(ALL_IDS.has(x.id), `${x.id} is a PLAN §8.4 id`);
    assert.match(x.id, STRENGTH_ID_RE, x.id);
    assert.equal(x.since, PLAN_IDS.find(([id]) => id === x.id)[1], `${x.id} ships in its §8.4 release`);
  }
  const src = read('js/core/exercises.js');
  assert.match(src, /\/\/ ── 2\.0 \(F1\) ──\n[^]*\/\/ ── 2\.1 ──\n\]\);/, 'the 2.0 block, then the (empty) 2.1 block');
});

test('every exercise: a valid shape, frozen, with the equipment, mode, each-side flag and view of PLAN §8.4', () => {
  const FIELDS = ['id', 'equip', 'equipAlt', 'props', 'area', 'pattern', 'mode', 'perSide', 'load', 'dose', 'tempo', 'met',
    'easier', 'harder', 'fig', 'view', 'since'];
  assert.ok(Object.isFrozen(CATALOGUE));
  for (const x of CATALOGUE) {
    const [, kit, mode, perSide, view] = PLAN_2_0[x.id];
    assert.deepEqual(Object.keys(x), FIELDS, `${x.id}: the fields of PLAN §3.2, in order`);
    for (const v of [x, x.equipAlt, x.props, x.area, x.dose, x.dose.range, x.tempo]) assert.ok(Object.isFrozen(v), x.id);
    assert.ok(EQUIPMENT.includes(x.equip), `${x.id} equip`);
    assert.ok(x.equipAlt.every((e) => EQUIPMENT.includes(e) && e !== x.equip), `${x.id} equipAlt`);
    assert.ok(x.props.every((p) => PROPS.includes(p)) && new Set(x.props).size === x.props.length, `${x.id} props`);
    assert.ok(x.area.length >= 1 && x.area.every((a) => AREAS.includes(a)) && new Set(x.area).size === x.area.length,
      `${x.id} area`);
    assert.ok(PATTERNS.includes(x.pattern), `${x.id} pattern`);
    assert.ok(ITEM_MODES.includes(x.mode), `${x.id} mode`);
    assert.equal(typeof x.perSide, 'boolean');
    assert.ok(['body', 'band', 'weight'].includes(x.load), `${x.id} load`);
    // PLAN §8.4: equipment ("wall" and "chair" are props of a body-weight exercise), mode, each side, view
    if (kit === 'band') assert.deepEqual([x.equip, x.load], ['band', 'band'], x.id);
    else {
      assert.deepEqual([x.equip, x.load], ['none', 'body'], x.id);
      if (kit !== 'none') assert.ok(x.props.includes(kit), `${x.id} needs a ${kit}`);
    }
    assert.equal(x.mode, mode, `${x.id} mode`);
    assert.equal(x.perSide, perSide, `${x.id} each side`);
    assert.equal(x.view, view, `${x.id} view`);
  }
  // anchored band exercises name the door anchor; the others stand on the band or hold it
  assert.deepEqual(CATALOGUE.filter((x) => x.props.includes('door')).map((x) => x.id), ['banded-row', 'band-chest-press']);
});

test('doses within the strength limits and PLAN §8.4: sets, reps or seconds, rest, and the usual range', () => {
  const L = STRENGTH_LIMITS;
  const within = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  const span = (v) => (Array.isArray(v) ? v : [v, v]);
  for (const x of CATALOGUE) {
    const { sets, reps, sec, restSec, range } = x.dose;
    const [planSets, planRange, planRest] = PLAN_2_0[x.id][5];
    assert.deepEqual(Object.keys(x.dose), ['sets', 'reps', 'sec', 'restSec', 'range'], x.id);
    assert.ok(within(sets, L.sets.min, L.sets.max), `${x.id} sets`);
    assert.ok(within(restSec, L.restSec.min, L.restSec.max), `${x.id} rest`);
    if (x.mode === 'reps') {
      assert.ok(within(reps, L.reps.min, L.reps.max) && sec === null, `${x.id}: reps, no seconds`);
    } else {
      assert.ok(within(sec, L.sec.min, L.sec.max) && reps === null, `${x.id}: seconds, no reps`);
    }
    const [lo, hi] = range;
    const lim = x.mode === 'reps' ? L.reps : L.sec;
    assert.ok(within(lo, lim.min, lim.max) && within(hi, lo, lim.max), `${x.id} range`);
    assert.ok((x.mode === 'reps' ? reps : sec) >= lo && (x.mode === 'reps' ? reps : sec) <= hi, `${x.id}: default in range`);
    // as PLAN §8.4 says
    assert.deepEqual(range, planRange, `${x.id}: the usual range of §8.4`);
    assert.ok(sets >= span(planSets)[0] && sets <= span(planSets)[1], `${x.id}: the sets of §8.4`);
    assert.ok(restSec >= span(planRest)[0] && restSec <= span(planRest)[1], `${x.id}: the rest of §8.4`);
  }
  // PLAN §3.2's example entry, field for field
  const pushUp = exerciseById('push-up');
  assert.deepEqual(JSON.parse(JSON.stringify(pushUp)), {
    id: 'push-up', equip: 'none', equipAlt: [], props: ['mat'], area: ['chest', 'arms'], pattern: 'push', mode: 'reps',
    perSide: false, load: 'body', dose: { sets: 3, reps: 10, sec: null, restSec: 60, range: [6, 12] },
    tempo: { down: 2, up: 1, hold: 0 }, met: 3.8, easier: 'knee-push-up', harder: 'pike-push-up', fig: 'push-up',
    view: 'side', since: '2.0' });
});

test('a figure id each — the exercise\'s own id, the figure helpers\' pose id — and a tempo each', () => {
  for (const x of CATALOGUE) {
    assert.equal(x.fig, x.id, `${x.id}: figure id`);
    assert.ok(['side', 'front'].includes(x.view), x.id);
    const { down, up, hold } = x.tempo;
    assert.deepEqual(Object.keys(x.tempo), ['down', 'up', 'hold'], x.id);
    for (const v of [down, up, hold]) assert.ok(Number.isFinite(v) && v >= 0 && v <= 5, `${x.id} tempo`);
    assert.ok(down + up + hold > 0, `${x.id}: a cycle longer than 0 s`);
  }
  // holds hold still; timed cardio loops at about 1 Hz; a rep exercise takes 3–4 s a rep
  const cycle = (id) => { const { down, up, hold } = exerciseById(id).tempo; return [down, up, hold]; };
  for (const id of ['plank', 'side-plank', 'wall-sit']) assert.deepEqual(cycle(id), [0, 0, 3], id);
  for (const id of ['mountain-climber', 'jumping-jack', 'high-knees']) assert.deepEqual(cycle(id), [0.5, 0.5, 0], id);
  for (const x of CATALOGUE.filter((e) => e.mode === 'reps')) {
    const s = x.tempo.down + x.tempo.up + x.tempo.hold;
    assert.ok(s >= 3 && s <= 4 && x.tempo.up > 0 && x.tempo.down > 0, `${x.id}: ${s} s a rep`);
  }
  assert.deepEqual(cycle('bodyweight-squat'), [2, 1, 0], 'PLAN §8.1: a squat is 2 s down, 1 s up');
  assert.deepEqual(cycle('bird-dog'), [1, 1, 2], 'research: a 2 s hold');
});

test('a MET each, from the 2011 Compendium of Physical Activities (the code of each is listed here)', () => {
  assert.deepEqual(Object.keys(MET_CODE).sort(), [...IDS_2_0].sort());
  for (const x of CATALOGUE) {
    const code = MET_CODE[x.id];
    assert.ok(Object.hasOwn(COMPENDIUM_2011, code), `${x.id}: code ${code}`);
    assert.equal(x.met, COMPENDIUM_2011[code], `${x.id}: MET of ${code}`);
  }
  // the vigorous ones are the cardio exercises; bands are resistance training; crunches and dead bugs are light
  assert.deepEqual(CATALOGUE.filter((x) => x.met >= 6).map((x) => x.id), ['mountain-climber', 'jumping-jack', 'high-knees']);
  assert.ok(CATALOGUE.filter((x) => x.load === 'band').every((x) => MET_CODE[x.id] === '02054'));
  const src = read('js/core/exercises.js');
  for (const x of CATALOGUE) {
    assert.match(src, new RegExp(`id: '${x.id}'[^]*?met: ${x.met.toFixed(1)},\\s*// ${MET_CODE[x.id]} `),
      `${x.id}: the source names its Compendium code`);
  }
});

test('patterns feed the counting policy: the cardio exercises never make a strength day (js/core/activity.js)', () => {
  assert.deepEqual(CATALOGUE.filter((x) => NON_STRENGTH_PATTERNS.includes(x.pattern)).map((x) => x.id),
    ['mountain-climber', 'jumping-jack', 'high-knees']);
  const sets = ['jumping-jack', 'wall-sit', 'push-up', 'high-knees', 'mountain-climber', 'plank']
    .map((ex) => ({ ex, status: 'done' }));
  const record = { id: 's1764090000000', kind: 'strength', schema: 3, startedAt: 1764090000000, source: 'timer',
    strength: { v: 1, workout: { exercises: [] }, sets } };
  assert.equal(strengthSetCount(record), 3, 'wall sit, push-up and plank count; the three cardio sets do not');
  const expected = { 'bodyweight-squat': 'squat', 'reverse-lunge': 'lunge', 'glute-bridge': 'hinge', 'wall-sit': 'squat',
    'push-up': 'push', 'knee-push-up': 'push', 'bench-dip': 'push', plank: 'plank', 'side-plank': 'plank',
    'dead-bug': 'core', 'bird-dog': 'core', crunch: 'core', 'band-pull-apart': 'pull', 'banded-row': 'pull',
    'band-chest-press': 'push', 'band-overhead-press': 'press', 'band-bicep-curl': 'pull' };
  for (const [id, pattern] of Object.entries(expected)) assert.equal(exerciseById(id).pattern, pattern, id);
});

test('easier and harder point to PLAN §8.4 ids (a later release\'s once it ships), never to themselves', () => {
  for (const x of CATALOGUE) {
    for (const link of [x.easier, x.harder]) {
      if (link === null) continue;
      assert.ok(ALL_IDS.has(link), `${x.id} → ${link}`);
      assert.notEqual(link, x.id);
    }
    assert.ok(x.easier === null || x.easier !== x.harder, x.id);
  }
  // PLAN §8.4's example, and the pairs within 2.0 agree both ways
  assert.deepEqual([exerciseById('push-up').easier, exerciseById('push-up').harder], ['knee-push-up', 'pike-push-up']);
  assert.equal(exerciseById('knee-push-up').harder, 'push-up');
  assert.deepEqual([exerciseById('plank').harder, exerciseById('mountain-climber').easier], ['mountain-climber', 'plank']);
  // a band exercise's harder version is its dumbbell twin (2.1)
  assert.deepEqual(['banded-row', 'band-chest-press', 'band-overhead-press', 'band-bicep-curl'].map((id) => exerciseById(id).harder),
    ['one-arm-dumbbell-row', 'dumbbell-floor-press', 'standing-dumbbell-press', 'bicep-curl']);
});

// ---- lookups ---------------------------------------------------------------------------------------------------------

test('exerciseById: the frozen entry of an id, else null', () => {
  assert.equal(exerciseById('push-up'), CATALOGUE[4]);
  assert.equal(exerciseById('bench-dip').fig, 'bench-dip');
  for (const bad of ['kettlebell-swing', 'Push-up', 'push-up ', '', null, undefined, 42, {}, '__proto__', 'constructor',
    'toString']) {
    assert.equal(exerciseById(bad), null, String(bad));
  }
});

test('validateOwnExercise: your own exercise, clamped and dropped, never thrown (2.1; PLAN §3.2, §4.4)', () => {
  const towel = validateOwnExercise({ id: 'cx-l3k9q2', name: '  Towel   row ', lang: 'fr', equip: 'none',
    props: ['towel', 'towel', 'sofa'], area: ['back', 'wings'], pattern: 'pull', mode: 'reps', perSide: false,
    dose: { sets: 3, reps: 12, restSec: 60 }, fig: 'banded-row', tips: ['Pull your elbows back'], note: 'Under the door',
    extra: 'dropped' });
  assert.deepEqual(towel, { id: 'cx-l3k9q2', name: 'Towel row', lang: 'fr', equip: 'none', props: ['towel'],
    area: ['back'], pattern: 'pull', mode: 'reps', perSide: false, load: 'body',
    dose: { sets: 3, reps: 12, sec: null, restSec: 60 }, fig: 'banded-row', tips: ['Pull your elbows back', '', ''],
    note: 'Under the door' });
  for (const bad of [null, undefined, 42, 'cx-1', [], {}, { id: 'cx-1' }, { id: 'cx-1', name: '   ' },
    { id: 'sw-1', name: 'Row' }, { id: 'CX-1', name: 'Row' }, { name: 'Row' }, { id: 'cx-1', name: 7 }]) {
    assert.equal(validateOwnExercise(bad), null, JSON.stringify(bad));
  }
  // defaults and clamps; load follows the equipment
  const hold = validateOwnExercise({ id: 'cx-2', name: 'Wall hold', mode: 'time', equip: 'kettlebell', pattern: 'squat',
    dose: { sets: 99, sec: 2, reps: 12, restSec: -5 }, perSide: 'yes', lang: 'not a tag!', fig: 'nope' });
  assert.deepEqual(hold.dose, { sets: 10, reps: null, sec: 5, restSec: 0 });
  assert.equal(hold.load, 'weight');
  assert.equal(hold.perSide, false);
  assert.equal(hold.lang, 'en');
  assert.equal(hold.fig, 'bodyweight-squat', 'the first catalogue figure of its pattern');
  assert.deepEqual([hold.tips, hold.note], [['', '', ''], '']);
  assert.deepEqual(validateOwnExercise({ id: 'cx-2', name: 'R', dose: { sets: 2.6, reps: '12', restSec: 45.4 } }).dose,
    { sets: 3, reps: 10, sec: null, restSec: 45 });
  assert.deepEqual(['none', 'band', 'miniband', 'dumbbell', 'kettlebell', 'barbell']
    .map((equip) => validateOwnExercise({ id: 'cx-2', name: 'R', equip }).load),
  ['body', 'band', 'band', 'weight', 'weight', 'body']);
  // the name: bidi marks and controls stripped, 40 characters, an emoji never split
  assert.equal(validateOwnExercise({ id: 'cx-3', name: 'A‮b\u0007c' }).name, 'Abc');
  assert.equal(validateOwnExercise({ id: 'cx-3', name: `${'x'.repeat(39)}💪💪` }).name, `${'x'.repeat(39)}💪`);
  // "Looks like" only from the catalogue; the pattern from the figure when not given
  const door = validateOwnExercise({ id: 'cx-4', name: 'Door row', fig: 'banded-row' });
  assert.deepEqual([door.pattern, door.fig, door.load], ['pull', 'banded-row', 'body']);
  const thing = validateOwnExercise({ id: 'cx-5', name: 'Thing' });
  assert.deepEqual([thing.pattern, thing.fig], ['core', 'dead-bug']);
  // tips and the note
  const notes = validateOwnExercise({ id: 'cx-6', name: 'N', tips: ['a'.repeat(90), 7, ' b ', 'd'],
    note: `line 1\r\n\r\n\r\nline 2  ${'z'.repeat(300)}` });
  assert.deepEqual(notes.tips, ['a'.repeat(80), '', 'b']);
  assert.equal(notes.note.length, 200);
  assert.ok(notes.note.startsWith('line 1\n\nline 2 z'), notes.note.slice(0, 20));
  // a hostile object never throws
  assert.equal(validateOwnExercise({ id: 'cx-7', get name() { throw new Error('boom'); } }), null);
  assert.equal(validateOwnExercise(new Proxy({}, { get() { throw new Error('boom'); } })), null);
});

test('searchExercises: every word, case- and accent-blind, spaces and dashes ignored, sorted by name', () => {
  const nameOf = (x) => STRINGS[`ex.${x.id}.name`];
  const ids = (q, opts = {}) => searchExercises(q, { nameOf, ...opts }).map((x) => x.id);
  const all = searchExercises('', { nameOf });
  assert.equal(all.length, 20);
  assert.notEqual(all, CATALOGUE, 'a new array');
  assert.ok(all.every((x) => CATALOGUE.includes(x)), 'the same entries');
  assert.deepEqual(all.map(nameOf).slice(0, 3), ['Band biceps curl', 'Band chest press', 'Band overhead press']);
  assert.equal(nameOf(all.at(-1)), 'Wall sit');
  assert.deepEqual(ids('PUSH'), ['knee-push-up', 'push-up']);
  assert.deepEqual(ids('pushup'), ['knee-push-up', 'push-up']);
  assert.deepEqual(ids('  push   up '), ['knee-push-up', 'push-up']);
  assert.deepEqual(ids('band press'), ['band-chest-press', 'band-overhead-press']);
  assert.deepEqual(ids('press band'), ['band-chest-press', 'band-overhead-press'], 'words in any order');
  // a word typed without its space or dash ("pushup") matches in any order too (checker fix: these found nothing)
  assert.deepEqual(ids('pushup knee'), ['knee-push-up']);
  assert.deepEqual(ids('knee pushup'), ['knee-push-up']);
  assert.deepEqual(ids('pullapart band'), ['band-pull-apart']);
  assert.deepEqual(ids('plank side'), ['side-plank']);
  assert.deepEqual(ids('plank'), ['plank', 'side-plank']);
  assert.deepEqual(ids('chair'), ['bench-dip'], 'the name, not the id');
  assert.deepEqual(ids('nothing like this'), []);
  // without nameOf: an own exercise's typed name, else the id
  assert.deepEqual(searchExercises('bodyweight squat').map((x) => x.id), ['bodyweight-squat']);
  // accent-blind in the UI language (UX §4.1: "epaule" finds "Élévation… épaules"), sorted by that language
  const own = [
    { id: 'cx-b', name: 'Pompes inclinées' }, { id: 'cx-a', name: 'Élévation des épaules' },
    { id: 'cx-c', name: 'Écarté à l\'élastique' }, { id: 'cx-d', name: 'Core 10' }, { id: 'cx-e', name: 'Core 9' },
  ];
  const mine = (q, locale = 'fr') => searchExercises(q, { exercises: own, locale }).map((x) => x.id);
  assert.deepEqual(mine('epaule'), ['cx-a']);
  assert.deepEqual(mine('ÉPAULES'), ['cx-a']);
  assert.deepEqual(mine('inclinees'), ['cx-b']);
  assert.deepEqual(mine('ecarte a l elastique'), ['cx-c']);
  assert.deepEqual(mine(''), ['cx-e', 'cx-d', 'cx-c', 'cx-a', 'cx-b'], 'Intl.Collator: numbers as numbers, É as E');
  // never throws — also with null or odd options (checker fix: null options threw a TypeError)
  for (const q of [null, undefined, 42, {}, '%%%']) assert.ok(Array.isArray(searchExercises(q)), String(q));
  for (const opts of [null, undefined, 0, 'opts', true]) {
    assert.deepEqual(searchExercises('push', opts).map((x) => x.id), ['knee-push-up', 'push-up'], String(opts));
  }
  assert.deepEqual(searchExercises('a', { exercises: 'nope' }), []);
  assert.deepEqual(searchExercises('', { exercises: [null, 1, { name: 'no id' }, { id: 'cx-1', name: 'Row' }] })
    .map((x) => x.id), ['cx-1']);
  assert.deepEqual(searchExercises('row', { exercises: [{ id: 'cx-1', name: 'Row' }], nameOf: () => { throw new Error('x'); } })
    .map((x) => x.id), ['cx-1'], 'a failing nameOf falls back to the typed name');
  assert.equal(searchExercises('', { locale: 'not a locale!' }).length, 20);
});

test('pure data modules: no import, no DOM, no copy, no Intl object made at import time', () => {
  for (const path of ['js/core/exercises.js', 'js/core/strength-library.js']) {
    const src = read(path);
    const code = src.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*\*)/.test(l)).join('\n');
    assert.doesNotMatch(code, /^\s*import\b/m, path);
    assert.doesNotMatch(code, /\b(document|window|navigator|localStorage|indexedDB|fetch)\b/, path);
    assert.deepEqual(code.split('\n').filter((l) => /^\S/.test(l) && /\bIntl\b/.test(l)), [], `${path}: Intl only in calls`);
    assert.doesNotMatch(code, /\bt\(|STRINGS/, `${path}: names are keys, never text`);
  }
});

// ---- the copy (UX_SPEC §9.20) ----------------------------------------------------------------------------------------

const BAND_COLOURS = Object.freeze(['yellow', 'red', 'green', 'blue', 'black', 'purple', 'orange', 'grey', 'pink']);

/** Every key the F1 block must hold, in its order. */
function f1Keys() {
  return [
    ...CATALOGUE.flatMap((x) => ['name', 'cue.1', 'cue.2', 'cue.3', 'voice'].map((k) => `ex.${x.id}.${k}`)),
    ...STRENGTH_LIBRARY.flatMap((w) => [`sw.${w.id}.name`, `sw.${w.id}.note`]),
    ...[...EQUIPMENT, ...PROPS].map((k) => `equip.${k}`),
    ...[...EQUIPMENT, ...PROPS].map((k) => `equip.short.${k}`),
    ...BAND_COLOURS.map((c) => `band.color.${c}`),
    ...[1, 2, 3, 4, 5].map((n) => `band.level.${n}`),
    ...AREAS.map((a) => `exc.area.${a}`),
  ];
}

/** The keys written in the F1 block of js/i18n/en.js, in order. */
function blockKeys() {
  const lines = read('js/i18n/en.js').split('\n');
  const from = lines.findIndex((l) => /^\s*\/\/ ── 2\.0 · F1 .*──\s*$/.test(l));
  const to = lines.findIndex((l) => /^\s*\/\/ ── end F1 ──\s*$/.test(l));
  assert.ok(from > 0 && to > from, 'the F1 block');
  return lines.slice(from + 1, to).map((l) => /^\s*'([^']+)'\s*:/.exec(l)?.[1]).filter(Boolean);
}

/** UX_SPEC §9.20's copy: two-column key rows, and the library rows (workout id · name · note). */
function uxCopy() {
  const ux = read('docs/UX_SPEC.md');
  const a = ux.indexOf('\n### 9.20 ');
  const b = ux.indexOf('\n### 9.21 ', a);
  assert.ok(a > 0 && b > a, 'UX_SPEC §9.20');
  const end = ux.indexOf('\n#### 9.20.1 ', a);
  const section = ux.slice(a, end > a && end < b ? end : b);
  const copy = new Map();
  for (const line of section.split('\n')) {
    const key = /^\| `([^`]+)` \| (.*) \|$/.exec(line);
    if (key) {
      assert.ok(!copy.has(key[1]), `${key[1]} listed twice in §9.20`);
      copy.set(key[1], key[2]);
      continue;
    }
    const lib = /^\| (st-[a-z0-9-]+) \| ([^|]+) \| ([^|]+) \|$/.exec(line);
    if (lib) {
      copy.set(`sw.${lib[1]}.name`, lib[2]);
      copy.set(`sw.${lib[1]}.note`, lib[3]);
    }
  }
  return copy;
}

test('the F1 block of en.js holds exactly its keys, and UX_SPEC §9.20 lists each word for word (both ways)', () => {
  const want = f1Keys();
  assert.equal(new Set(want).size, want.length);
  assert.deepEqual(blockKeys(), want, 'the F1 block: every key, in catalogue and library order');
  const ux = uxCopy();
  assert.deepEqual([...ux.keys()].sort(), [...want].sort(), 'UX §9.20 lists the same keys');
  for (const key of want) assert.equal(STRINGS[key], ux.get(key), `${key}: UX §9.20 word for word`);
  // nothing of F1's namespaces outside the block
  const outside = Object.keys(STRINGS).filter((k) => /^(ex|sw|equip)\.|^band\.(color|level)\.|^exc\.area\./.test(k)
    && !want.includes(k));
  assert.deepEqual(outside, []);
});

test('copy per exercise: the name of PLAN §8.4, three tips of at most 70 characters (one sentence each), a spoken form', () => {
  for (const x of CATALOGUE) {
    assert.equal(STRINGS[`ex.${x.id}.name`], PLAN_2_0[x.id][0], `${x.id} name`);
    const tips = [1, 2, 3].map((n) => STRINGS[`ex.${x.id}.cue.${n}`]);
    for (const tip of tips) {
      assert.equal(typeof tip, 'string', x.id);
      assert.ok(tip.length <= 70, `${x.id}: "${tip}" has ${tip.length} characters`);
      assert.match(tip, /^[A-Z][^.!?{}[\]*]*\.$/, `${x.id}: "${tip}" is one sentence with a full stop`);
    }
    assert.equal(new Set(tips).size, 3, `${x.id}: three different tips`);
    assert.equal(STRINGS[`ex.${x.id}.cue.4`], undefined);
    const voice = STRINGS[`ex.${x.id}.voice`];
    assert.match(voice, /^[a-z][a-z -]*[a-z]$/, `${x.id}: the spoken form "${voice}"`);
  }
  // the spoken plural people say (UX §9.24 lines: "Next: push-ups, 12."); a hold is one, so it stays singular
  assert.deepEqual(['push-up', 'bodyweight-squat', 'plank', 'bench-dip'].map((id) => STRINGS[`ex.${id}.voice`]),
    ['push-ups', 'squats', 'plank', 'chair dips']);
  const holds = CATALOGUE.filter((x) => x.mode === 'time' && x.tempo.down === 0 && x.tempo.up === 0).map((x) => x.id);
  assert.deepEqual(holds, ['wall-sit', 'plank', 'side-plank']);
  for (const x of CATALOGUE) {
    const voice = STRINGS[`ex.${x.id}.voice`];
    if (holds.includes(x.id)) assert.doesNotMatch(voice, /s$/, `${x.id}: a hold is spoken in the singular`);
    else assert.match(voice, /s$/, `${x.id}: "${voice}" is the spoken plural`);
  }
  assert.deepEqual(['band-chest-press', 'band-overhead-press'].map((id) => STRINGS[`ex.${id}.voice`]),
    ['band chest presses', 'band overhead presses'], 'checker fix: these two were singular');
  // UX §4.2's example tips for the push-up, word for word
  assert.deepEqual([1, 2, 3].map((n) => STRINGS[`ex.push-up.cue.${n}`]),
    ['Hands under the shoulders.', 'Body in one line, glutes tight.', 'Chest close to the floor, elbows about 45 degrees.']);
});

test('copy of the library, the equipment, the bands and the areas', () => {
  const names = { 'st-7min': '7-minute circuit', 'st-full-body': 'Full body circuit', 'st-core-10': 'Core 10',
    'st-band-upper': 'Band upper body' };
  for (const w of STRENGTH_LIBRARY) {
    assert.equal(STRINGS[`sw.${w.id}.name`], names[w.id], w.id);
    assert.ok(STRINGS[`sw.${w.id}.name`].length <= STRENGTH_LIMITS.nameLength, w.id);
    const note = STRINGS[`sw.${w.id}.note`];
    assert.ok(note.length <= STRENGTH_LIMITS.noteLength && /^[A-Z].*\.$/.test(note), `${w.id} note`);
    assert.doesNotMatch(note, /\bmin(ute)?s?\b|\d+ min/, `${w.id}: minutes come from the estimate, never the note`);
  }
  for (const k of [...EQUIPMENT, ...PROPS]) {
    assert.match(STRINGS[`equip.${k}`], /^[A-Z]/, k);
    assert.equal(STRINGS[`equip.short.${k}`], STRINGS[`equip.${k}`].toLowerCase(), `${k}: the same word inside a line`);
  }
  assert.deepEqual([STRINGS['equip.none'], STRINGS['equip.door'], STRINGS['equip.dumbbell']],
    ['Body weight', 'Door anchor', 'Dumbbells']);
  assert.deepEqual(BAND_COLOURS.map((c) => STRINGS[`band.color.${c}`]),
    ['Yellow', 'Red', 'Green', 'Blue', 'Black', 'Purple', 'Orange', 'Grey', 'Pink']);
  assert.deepEqual([1, 2, 3, 4, 5].map((n) => STRINGS[`band.level.${n}`]),
    ['Extra light', 'Light', 'Medium', 'Heavy', 'Extra heavy']);
  assert.deepEqual(AREAS.map((a) => STRINGS[`exc.area.${a}`]),
    ['Legs', 'Glutes', 'Chest', 'Back', 'Shoulders', 'Arms', 'Core', 'Full body', 'Cardio', 'Stretch']);
});

// ---- the library (PLAN §3.5) -----------------------------------------------------------------------------------------

const mmss = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
/** An item as PLAN §3.5 writes it: "push-up 10", "plank 0:30", "reverse-lunge 8 each side", "band-row 3 × 12". */
const itemText = (it) => `${it.ex} ${it.sets > 1 ? `${it.sets} × ` : ''}${it.mode === 'time' ? mmss(it.sec) : it.reps}`
  + `${it.perSide ? ' each side' : ''}`;

/** PLAN §3.5's 2.0 rows: format, rounds, rest between exercises, between rounds, items, equipment, minutes, intensity. */
const PLAN_3_5 = Object.freeze({
  'st-7min': { format: 'circuit', rounds: 1, between: 10, roundRest: null, intensity: 'hard', minutes: 8,
    equipment: ['chair', 'wall'],
    items: 'jumping-jack 0:30 · wall-sit 0:30 · push-up 0:30 · crunch 0:30 · reverse-lunge 0:30 · bodyweight-squat 0:30 · '
      + 'bench-dip 0:30 · plank 0:30 · high-knees 0:30 · glute-bridge 0:30 · knee-push-up 0:30 · side-plank 0:15 each side' },
  'st-full-body': { format: 'circuit', rounds: 3, between: 15, roundRest: 60, intensity: 'steady', minutes: 16,
    equipment: ['mat'],
    items: 'bodyweight-squat 12 · push-up 10 · reverse-lunge 8 each side · glute-bridge 12 · plank 0:30 · '
      + 'mountain-climber 0:30' },
  'st-core-10': { format: 'circuit', rounds: 2, between: 15, roundRest: 60, intensity: 'steady', minutes: 10,
    equipment: ['mat'],
    items: 'dead-bug 0:40 · plank 0:40 · bird-dog 0:40 · side-plank 0:20 each side · mountain-climber 0:30' },
  'st-band-upper': { format: 'sets', rounds: 1, between: null, roundRest: null, intensity: 'steady', minutes: 23,
    equipment: ['band', 'door'],
    items: 'band-pull-apart 3 × 15 · banded-row 3 × 12 · band-chest-press 3 × 12 · band-overhead-press 3 × 10 · '
      + 'band-bicep-curl 2 × 12 · plank 2 × 0:30' },
});

test('STRENGTH_LIBRARY: the four workouts of 2.0 exactly as PLAN §3.5 lists them', () => {
  assert.deepEqual(STRENGTH_LIBRARY.map((w) => w.id), ['st-7min', 'st-full-body', 'st-core-10', 'st-band-upper']);
  for (const w of STRENGTH_LIBRARY) {
    const plan = PLAN_3_5[w.id];
    assert.equal(w.intensity, plan.intensity, w.id);
    assert.equal(w.blocks.length, 1, `${w.id}: one main block`);
    const [block] = w.blocks;
    assert.deepEqual([block.kind, block.format, block.rounds], ['main', plan.format, plan.rounds], w.id);
    assert.equal(block.items.map(itemText).join(' · '), plan.items, `${w.id}: the exercises and doses of §3.5`);
    if (plan.format === 'circuit') {
      assert.ok(block.items.every((it) => it.sets === 1 && it.restSec === plan.between), `${w.id}: ${plan.between} s between`);
      if (plan.roundRest !== null) assert.equal(block.roundRestSec, plan.roundRest, `${w.id}: between rounds`);
    } else {
      // §3.5 gives no rests for Band upper body: each exercise keeps its usual rest
      assert.ok(block.items.every((it) => it.restSec === exerciseById(it.ex).dose.restSec), `${w.id}: usual rests`);
    }
    // what §3.5's Equipment column names is among the exercises' equipment and props
    const kit = new Set(block.items.flatMap((it) => {
      const x = exerciseById(it.ex);
      return [...(x.equip === 'none' ? [] : [x.equip]), ...x.props];
    }));
    for (const k of plan.equipment) assert.ok(kit.has(k), `${w.id} uses a ${k}`);
  }
  // timed items run alternating sides (no "each side"), except the side plank
  assert.deepEqual(STRENGTH_LIBRARY.flatMap((w) => w.blocks[0].items).filter((it) => it.perSide)
    .map((it) => `${it.ex} ${it.mode}`), ['side-plank time', 'reverse-lunge reps', 'side-plank time']);
  // band levels are hints: light for pull-aparts, presses overhead and curls; medium for rows and chest presses
  assert.deepEqual(strengthWorkoutById('st-band-upper').blocks[0].items.map((it) => it.load),
    [{ bandLevel: 2 }, { bandLevel: 3 }, { bandLevel: 3 }, { bandLevel: 2 }, { bandLevel: 2 }, null]);
});

test('every library workout is a valid StrengthWorkout by the model\'s enums and limits, built only from the catalogue', () => {
  const L = STRENGTH_LIMITS;
  const within = (v, { min, max }) => Number.isInteger(v) && v >= min && v <= max;
  assert.ok(Object.isFrozen(STRENGTH_LIBRARY));
  for (const w of STRENGTH_LIBRARY) {
    assert.deepEqual(Object.keys(w), ['id', 'name', 'note', 'lang', 'source', 'intensity', 'blocks', 'exercises'], w.id);
    assert.match(w.id, STRENGTH_ID_RE);
    assert.ok(w.id.startsWith('st-'), w.id);
    assert.deepEqual([w.name, w.note, w.lang, w.source, w.exercises], [null, '', 'en', 'library', []], w.id);
    assert.ok(INTENSITIES.includes(w.intensity), w.id);
    assert.ok(Object.isFrozen(w) && Object.isFrozen(w.blocks[0].items[0]), `${w.id} is frozen`);
    let items = 0;
    let workSteps = 0;
    for (const b of w.blocks) {
      assert.deepEqual(Object.keys(b), ['kind', 'format', 'rounds', 'roundRestSec', 'items'], w.id);
      assert.ok(BLOCK_KINDS.includes(b.kind) && BLOCK_FORMATS.includes(b.format), w.id);
      assert.ok(within(b.rounds, L.rounds) && within(b.roundRestSec, L.roundRestSec), w.id);
      assert.ok(b.items.length >= 1 && b.items.length <= L.itemsPerBlock, w.id);
      items += b.items.length;
      for (const it of b.items) {
        const x = exerciseById(it.ex);
        assert.ok(x, `${w.id}: ${it.ex} is in the catalogue`);
        assert.deepEqual(Object.keys(it), ['ex', 'mode', 'reps', 'sec', 'sets', 'restSec', 'load', 'perSide'], it.ex);
        assert.ok(ITEM_MODES.includes(it.mode), it.ex);
        if (it.mode === 'reps') assert.ok(within(it.reps, L.reps) && it.sec === null, it.ex);
        else assert.ok(within(it.sec, L.sec) && it.reps === null, it.ex);
        assert.ok(within(it.sets, L.sets) && within(it.restSec, L.restSec), it.ex);
        assert.equal(typeof it.perSide, 'boolean');
        if (it.load !== null) {
          assert.equal(x.load, 'band', `${it.ex}: only band exercises carry a load hint`);
          assert.deepEqual(Object.keys(it.load), ['bandLevel'], it.ex);
          assert.ok(within(it.load.bandLevel, { min: 1, max: 5 }), it.ex);
        } else assert.notEqual(x.load, 'band', `${it.ex}: a band exercise names its band level`);
        workSteps += b.rounds * it.sets * (it.perSide ? 2 : 1);
      }
    }
    assert.ok(items <= L.items && workSteps <= L.workSteps, w.id);
    assert.ok(planEstimateSec(w) <= L.totalSec, w.id);
  }
  assert.equal(strengthWorkoutById('st-core-10'), STRENGTH_LIBRARY[2]);
  for (const bad of ['st-legs', 'core-10', '', null, undefined, '__proto__']) assert.equal(strengthWorkoutById(bad), null);
});

// ---- minutes: the estimate of PLAN §3.4 --------------------------------------------------------------------------

/**
 * PLAN §3.4's estimate, written out here so the minute figures are checked before strength.js has a body: get-ready
 * + Σ work (reps × the tempo's seconds, 3 s a rep when unknown, or seconds; each side twice) + Σ rests (the item's
 * rest after each set; the last of a round becomes the round rest; none after a block's last work step; 15 s between
 * blocks) + 5 s per timed side switch.
 */
function planEstimateSec(workout, { prepSec = DEFAULT_SETTINGS.strength.prepSec, tempoOf = (id) => exerciseById(id)?.tempo }
  = {}) {
  let sec = prepSec;
  workout.blocks.forEach((block, b) => {
    const lastItem = block.items.length - 1;
    for (let round = 1; round <= block.rounds; round += 1) {
      block.items.forEach((it, i) => {
        const tempo = tempoOf(it.ex);
        const perRep = tempo ? tempo.down + tempo.up + tempo.hold : 0;
        const work = it.mode === 'time' ? it.sec : it.reps * (perRep > 0 ? perRep : 3);
        for (let set = 1; set <= it.sets; set += 1) {
          sec += it.perSide ? 2 * work : work;
          if (it.perSide && it.mode === 'time') sec += STRENGTH_LIMITS.switchSec;
          const endOfRound = i === lastItem && set === it.sets;
          if (!endOfRound) sec += it.restSec;
          else if (round < block.rounds) sec += block.roundRestSec;
        }
      });
    }
    if (b < workout.blocks.length - 1) sec += STRENGTH_LIMITS.blockRestSec;
  });
  return sec;
}

/** The seconds behind each minute figure (PLAN §3.5's About column). */
const ESTIMATE = Object.freeze({ 'st-7min': 485, 'st-full-body': 985, 'st-core-10': 580, 'st-band-upper': 1378 });

test('the estimate (PLAN §3.4): its worked example is 508 s; the four workouts are about 8, 16, 10 and 23 min', () => {
  // UX §5.2's worked example: band row 12 reps (3 s) · push-up 10 reps (3 s) · plank 0:30, 3 rounds, 0:15 between
  // exercises, 1:00 between rounds, get-ready 0:10 → 10 + 3 × (36 + 30 + 30) + 3 × 2 × 15 + 2 × 60 = 508 s
  const example = { blocks: [{ kind: 'main', format: 'circuit', rounds: 3, roundRestSec: 60, items: [
    { ex: 'banded-row', mode: 'reps', reps: 12, sec: null, sets: 1, restSec: 15, load: null, perSide: false },
    { ex: 'push-up', mode: 'reps', reps: 10, sec: null, sets: 1, restSec: 15, load: null, perSide: false },
    { ex: 'plank', mode: 'time', reps: null, sec: 30, sets: 1, restSec: 15, load: null, perSide: false },
  ] }] };
  assert.equal(planEstimateSec(example), 508);
  assert.equal(Math.round(planEstimateSec(example) / 60), 8, '"About 8 min"');
  assert.equal(planEstimateSec(example, { tempoOf: () => null }), 508, '3 s a rep when the tempo is unknown');
  for (const w of STRENGTH_LIBRARY) {
    assert.equal(planEstimateSec(w), ESTIMATE[w.id], w.id);
    assert.equal(Math.round(ESTIMATE[w.id] / 60), PLAN_3_5[w.id].minutes, `${w.id}: the minute figure of PLAN §3.5`);
  }
});

/**
 * Whether js/core/strength.js still holds the S0 stub body of a function. The guard reads the source, not the result,
 * so a body that returns nothing useful fails here instead of skipping as if it were the stub (checker fix).
 */
function s0Stub(name) {
  const bodies = {
    estimateSec: /export function estimateSec\([^\n]*\) \{\n {2}void workout; void defaults;\n {2}return 0;\n\}/,
    validateStrengthWorkout: /export function validateStrengthWorkout\(raw\) \{\n {2}void raw;\n {2}return null;\n\}/,
  };
  return bodies[name].test(read('js/core/strength.js'));
}

test('strength.estimateSec gives the same minutes (runs once F2 has written it; skipped while it is the S0 stub)', (t) => {
  if (s0Stub('estimateSec')) {
    t.skip('strength.estimateSec is still the S0 stub');
    return;
  }
  const opts = { defaults: { ...DEFAULT_SETTINGS.strength }, tempoOf: (id) => exerciseById(id)?.tempo ?? null };
  const got = STRENGTH_LIBRARY.map((w) => estimateSec(w, opts));
  STRENGTH_LIBRARY.forEach((w, i) => {
    assert.ok(Number.isFinite(got[i]) && got[i] > 0, w.id);
    assert.equal(Math.round(got[i] / 60), PLAN_3_5[w.id].minutes, `${w.id}: estimateSec ${got[i]} s`);
    if (got[i] !== ESTIMATE[w.id]) t.diagnostic(`${w.id}: estimateSec ${got[i]} s, PLAN §3.4 ${ESTIMATE[w.id]} s`);
  });
});

test('strength.validateStrengthWorkout keeps every library workout as it is (skipped while it is the S0 stub)', (t) => {
  if (s0Stub('validateStrengthWorkout')) {
    t.skip('strength.validateStrengthWorkout is still the S0 stub');
    return;
  }
  const content = (w) => ({ id: w.id, name: w.name, source: w.source, intensity: w.intensity,
    blocks: w.blocks.map((b) => ({ kind: b.kind, format: b.format, rounds: b.rounds, roundRestSec: b.roundRestSec,
      items: b.items.map((it) => ({ ex: it.ex, mode: it.mode, reps: it.reps, sec: it.sec, sets: it.sets,
        restSec: it.restSec, load: it.load, perSide: it.perSide })) })) });
  for (const w of STRENGTH_LIBRARY) {
    const v = validateStrengthWorkout(w);
    assert.ok(v, `${w.id} passes validation`);
    assert.deepEqual(JSON.parse(JSON.stringify(content(v))), JSON.parse(JSON.stringify(content(w))), w.id);
  }
});

/**
 * The body rows of one of F1's tables in CONTRACT_CHANGES §5.11, found by the start of its header line, so F2's
 * tables in the same section (merged beside F1's) are never read as F1's.
 */
function ccTable(header) {
  const cc = read('docs/CONTRACT_CHANGES.md');
  const a = cc.indexOf('\n### 5.11 ');
  const lines = cc.slice(a, cc.indexOf('\n### 5.12 ', a)).split('\n');
  const head = lines.findIndex((l) => l.startsWith(header));
  assert.ok(a > 0 && head > 0, `CONTRACT_CHANGES §5.11: the table "${header} …"`);
  const rows = [];
  for (let i = head + 2; i < lines.length && lines[i].startsWith('|'); i += 1) rows.push(lines[i]);
  return rows;
}

test('CONTRACT_CHANGES §5.11 states the same minute figures', () => {
  const rows = ccTable('| Id | Name | Block | Items (rest after each) | Estimate |');
  assert.equal(rows.length, STRENGTH_LIBRARY.length);
  for (const w of STRENGTH_LIBRARY) {
    const row = rows.find((l) => l.startsWith(`| \`${w.id}\` |`));
    assert.ok(row, `${w.id}: a row in CONTRACT_CHANGES §5.11`);
    assert.match(row, new RegExp(`\\| ${ESTIMATE[w.id].toLocaleString('en')} s → ${PLAN_3_5[w.id].minutes} min \\|$`), w.id);
  }
});

test('the docs state what the code holds: CONTRACT_CHANGES §5.11 row per exercise, the minutes of UX §9.20 and D34', () => {
  // checker addition: the exercise table of CONTRACT_CHANGES §5.11 was not compared with the catalogue
  const rows = ccTable('| Id | Kit (equip · props) |');
  assert.deepEqual(rows.map((l) => l.split(' | ')[0].slice(2)), CATALOGUE.map((x) => x.id), 'one row per exercise, in order');
  for (const x of CATALOGUE) {
    const { sets, reps, sec, restSec, range: [lo, hi] } = x.dose;
    const dose = `${x.mode}${x.perSide ? ' each side' : ''} · ${sets} × ${x.mode === 'reps' ? reps : `${sec} s`}`
      + `${lo === hi ? '' : ` (${lo}–${hi})`}, ${restSec} s`;
    const cells = [x.id, `${x.equip}${x.props.length ? ` · ${x.props.join(', ')}` : ''}`,
      `${x.area.join(', ')} · ${x.pattern}`, dose, `${x.tempo.down}-${x.tempo.up}-${x.tempo.hold}`,
      `${x.met.toFixed(1)} · ${MET_CODE[x.id]}`, `${x.easier ?? '—'} · ${x.harder ?? '—'}`, x.view];
    assert.equal(rows.find((l) => l.startsWith(`| ${x.id} |`)), `| ${cells.join(' | ')} |`, `${x.id}: CONTRACT_CHANGES §5.11`);
  }
  // the minute figures in prose: UX §9.20's intro and ARCHITECTURE D34
  const ux = read('docs/UX_SPEC.md');
  const s920 = ux.slice(ux.indexOf('\n### 9.20 '), ux.indexOf('\n### 9.21 '));
  for (const w of STRENGTH_LIBRARY) {
    assert.ok(s920.replace(/\s+/g, ' ').includes(`${STRINGS[`sw.${w.id}.name`]} about ${PLAN_3_5[w.id].minutes} min`), w.id);
  }
  const d34 = /each minute figure the model's estimate \((\d+), (\d+), (\d+) and (\d+) min\)/.exec(read('docs/ARCHITECTURE.md')
    .replace(/\s+/g, ' '));
  assert.ok(d34, 'ARCHITECTURE D34 names the minutes');
  assert.deepEqual(d34.slice(1).map(Number), STRENGTH_LIBRARY.map((w) => PLAN_3_5[w.id].minutes));
});

// ---- figures ---------------------------------------------------------------------------------------------------------

/** The release the code is (sw.js VERSION, which equals APP_VERSION), as [major, minor]. */
function shippedRelease() {
  const m = /const VERSION = '(\d+)\.(\d+)\.\d+/.exec(read('sw.js'));
  assert.ok(m, 'sw.js VERSION');
  return [Number(m[1]), Number(m[2])];
}
const releaseOf = (since) => since.split('.').map(Number);
const notAfter = ([a, b], [c, d]) => a < c || (a === c && b <= d);

test('every exercise has its figure in js/figure/poses.js, in its view, once its release ships', (t) => {
  const shipped = shippedRelease();
  const ids = new Set(figureIds());
  const missing = CATALOGUE.filter((x) => !ids.has(x.fig));
  const due = missing.filter((x) => notAfter(releaseOf(x.since), shipped));
  assert.deepEqual(due.map((x) => x.id), [], `figures missing from a shipped release (${shipped.join('.')})`);
  for (const x of CATALOGUE.filter((e) => ids.has(e.fig))) {
    assert.equal(figureById(x.fig).view ?? 'side', x.view, `${x.id}: the figure's view is the catalogue's`);
  }
  if (missing.length) t.skip(`figures not drawn yet (due when ${missing[0].since} ships): ${missing.map((x) => x.id).join(', ')}`);
});

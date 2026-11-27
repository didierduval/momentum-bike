// The exercise catalogue (2.0 F1; ARCHITECTURE §10 D34, PLAN §3.2, §8.4): stable ids (frozen per release by
// tests/exercises.test.mjs), equipment, props, areas, pattern, default mode and dose, tempo, MET, easier and harder ids
// and the figure that draws each. Names, tips and voice forms are copy keys (`ex.<id>.name`, `.cue.1–3`, `.voice`,
// js/i18n/en.js block F1, UX_SPEC §9.20), never stored or shared as text. Pure data + lookups: no DOM, no copy, and the
// one Intl object (the search's collator) is made on first use, never at import time.
// Sources: names, doses and tips from the exercises research (PLAN §8.4); METs from the 2011 Compendium of Physical
// Activities (Ainsworth et al., Med Sci Sports Exerc 43:1575), the code beside each value; every kcal from them is "est.".

/**
 * @typedef {'none'|'band'|'miniband'|'dumbbell'|'kettlebell'} EquipKind
 * @typedef {{ sets: number, reps: number|null, sec: number|null, restSec: number, range?: [number, number] }} Dose
 *   the default for a new item: `reps` (mode 'reps') or `sec` (mode 'time'), the other null; `range` is the usual
 *   [low, high] of reps — or of seconds for a timed exercise — per set (and per side), equal ends for a single value
 * @typedef {{ down: number, up: number, hold: number }} Tempo  seconds per rep phase (figure cycle, estimate, auto sets):
 *   `down` the lowering or return, `up` the lift, pull or press, `hold` the pause or squeeze; a hold exercise is
 *   { 0, 0, 3 } (its figure holds still), timed cardio loops at about 1 Hz ({ 0.5, 0.5, 0 })
 * @typedef {{
 *   id: string,                  // stable forever (records, PR keys, links, dictionaries)
 *   equip: EquipKind, equipAlt: EquipKind[],
 *   props: ('mat'|'chair'|'wall'|'door'|'bench'|'towel')[],
 *   area: string[],              // AREAS, the main one first
 *   pattern: string,             // PATTERNS
 *   mode: 'reps'|'time', perSide: boolean,
 *   load: 'body'|'band'|'weight',
 *   dose: Dose, tempo: Tempo, met: number,
 *   easier: string|null, harder: string|null,   // ids (a later release's id is allowed; shown once present)
 *   fig: string, view: 'side'|'front',          // the figure (js/figure/poses*.js, the same id) and its projection
 *   since: string,               // the release that added it ('2.0')
 * }} Exercise
 * @typedef {{
 *   id: string, name: string, lang: string,     // 'cx-…'; 1–40 typed characters; the UI language when typed
 *   equip: EquipKind, props: string[], area: string[], pattern: string, mode: 'reps'|'time', perSide: boolean,
 *   load: 'body'|'band'|'weight', dose: Dose, fig: string, tips: string[], note: string,
 * }} OwnExercise  your own exercise (kv 'library'.exercises, from 2.1; typed text, never translated)
 */

/** Equipment kinds, in the order the filters show them. */
export const EQUIPMENT = Object.freeze(['none', 'band', 'miniband', 'dumbbell', 'kettlebell']);

/** Props an exercise may need. */
export const PROPS = Object.freeze(['mat', 'chair', 'wall', 'door', 'bench', 'towel']);

/** Body areas (the catalogue's area chips). */
export const AREAS = Object.freeze(['legs', 'glutes', 'chest', 'back', 'shoulders', 'arms', 'core', 'full', 'cardio',
  'mobility']);

/** Movement patterns ('stretch' and 'cardio' never make a strength day: js/core/activity.js). */
export const PATTERNS = Object.freeze(['squat', 'hinge', 'lunge', 'push', 'pull', 'press', 'plank', 'carry', 'jump',
  'core', 'stretch', 'cardio']);

/** Plain data frozen all the way down (catalogue entries are shared by every caller). */
function frozen(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const v of Object.values(value)) frozen(v);
    Object.freeze(value);
  }
  return value;
}

const REP = Object.freeze({ down: 2, up: 1, hold: 0 });        // 2 s lowering, 1 s up: the usual rep (PLAN §8.1)
const HOLD = Object.freeze({ down: 0, up: 0, hold: 3 });       // a hold: the figure holds still
const LOOP = Object.freeze({ down: 0.5, up: 0.5, hold: 0 });   // timed cardio, about 1 Hz

/** Every catalogue exercise, frozen: the 2.0 block (F1), then the 2.1 block. @type {readonly Exercise[]} */
export const CATALOGUE = frozen([
  // ── 2.0 (F1) ──
  // the 15 body-weight exercises of the three circuits, in PLAN §8.4 order
  { id: 'bodyweight-squat', equip: 'none', equipAlt: [], props: [], area: ['legs', 'glutes'], pattern: 'squat',
    mode: 'reps', perSide: false, load: 'body', dose: { sets: 3, reps: 12, sec: null, restSec: 60, range: [12, 15] },
    tempo: { ...REP }, met: 3.8,                                    // 02022 calisthenics, moderate effort
    easier: null, harder: 'jump-squat', fig: 'bodyweight-squat', view: 'side', since: '2.0' },
  { id: 'reverse-lunge', equip: 'none', equipAlt: [], props: [], area: ['legs', 'glutes'], pattern: 'lunge',
    mode: 'reps', perSide: true, load: 'body', dose: { sets: 3, reps: 8, sec: null, restSec: 60, range: [8, 10] },
    tempo: { ...REP }, met: 3.8,                                    // 02022 calisthenics (lunges), moderate effort
    easier: 'bodyweight-squat', harder: 'split-squat', fig: 'reverse-lunge', view: 'side', since: '2.0' },
  { id: 'glute-bridge', equip: 'none', equipAlt: [], props: ['mat'], area: ['glutes', 'legs'], pattern: 'hinge',
    mode: 'reps', perSide: false, load: 'body', dose: { sets: 3, reps: 12, sec: null, restSec: 45, range: [12, 15] },
    tempo: { down: 1, up: 1, hold: 1 }, met: 3.5,                   // 02030 calisthenics, light or moderate, floor
    easier: null, harder: 'single-leg-glute-bridge', fig: 'glute-bridge', view: 'side', since: '2.0' },
  { id: 'wall-sit', equip: 'none', equipAlt: [], props: ['wall'], area: ['legs', 'glutes'], pattern: 'squat',
    mode: 'time', perSide: false, load: 'body', dose: { sets: 3, reps: null, sec: 30, restSec: 45, range: [30, 45] },
    tempo: { ...HOLD }, met: 3.5,                                   // 02030 calisthenics, light or moderate
    easier: null, harder: null, fig: 'wall-sit', view: 'side', since: '2.0' },
  { id: 'push-up', equip: 'none', equipAlt: [], props: ['mat'], area: ['chest', 'arms'], pattern: 'push',
    mode: 'reps', perSide: false, load: 'body', dose: { sets: 3, reps: 10, sec: null, restSec: 60, range: [6, 12] },
    tempo: { ...REP }, met: 3.8,                                    // 02022 calisthenics (push ups), moderate effort
    easier: 'knee-push-up', harder: 'pike-push-up', fig: 'push-up', view: 'side', since: '2.0' },
  { id: 'knee-push-up', equip: 'none', equipAlt: [], props: ['mat'], area: ['chest', 'arms'], pattern: 'push',
    mode: 'reps', perSide: false, load: 'body', dose: { sets: 3, reps: 10, sec: null, restSec: 60, range: [8, 15] },
    tempo: { ...REP }, met: 3.5,                                    // 02030 calisthenics, light or moderate, floor
    easier: 'incline-push-up', harder: 'push-up', fig: 'knee-push-up', view: 'side', since: '2.0' },
  { id: 'bench-dip', equip: 'none', equipAlt: [], props: ['chair'], area: ['arms'], pattern: 'push',
    mode: 'reps', perSide: false, load: 'body', dose: { sets: 3, reps: 10, sec: null, restSec: 60, range: [8, 12] },
    tempo: { ...REP }, met: 3.8,                                    // 02022 calisthenics, moderate effort
    easier: null, harder: null, fig: 'bench-dip', view: 'side', since: '2.0' },
  { id: 'plank', equip: 'none', equipAlt: [], props: ['mat'], area: ['core'], pattern: 'plank',
    mode: 'time', perSide: false, load: 'body', dose: { sets: 3, reps: null, sec: 30, restSec: 30, range: [20, 45] },
    tempo: { ...HOLD }, met: 3.5,                                   // 02030 calisthenics, light or moderate, floor
    easier: 'dead-bug', harder: 'mountain-climber', fig: 'plank', view: 'side', since: '2.0' },
  { id: 'side-plank', equip: 'none', equipAlt: [], props: ['mat'], area: ['core'], pattern: 'plank',
    mode: 'time', perSide: true, load: 'body', dose: { sets: 2, reps: null, sec: 20, restSec: 30, range: [20, 30] },
    tempo: { ...HOLD }, met: 3.5,                                   // 02030 calisthenics, light or moderate, floor
    easier: 'plank', harder: null, fig: 'side-plank', view: 'front', since: '2.0' },
  { id: 'dead-bug', equip: 'none', equipAlt: [], props: ['mat'], area: ['core'], pattern: 'core',
    mode: 'reps', perSide: true, load: 'body', dose: { sets: 3, reps: 8, sec: null, restSec: 45, range: [8, 8] },
    tempo: { down: 2, up: 2, hold: 0 }, met: 2.8,                   // 02024 calisthenics (crunches), light effort
    easier: null, harder: 'plank', fig: 'dead-bug', view: 'side', since: '2.0' },
  { id: 'bird-dog', equip: 'none', equipAlt: [], props: ['mat'], area: ['core', 'back'], pattern: 'core',
    mode: 'reps', perSide: true, load: 'body', dose: { sets: 3, reps: 8, sec: null, restSec: 45, range: [8, 8] },
    tempo: { down: 1, up: 1, hold: 2 }, met: 3.5,                   // 02030 calisthenics (back exercises)
    easier: null, harder: 'plank', fig: 'bird-dog', view: 'side', since: '2.0' },
  { id: 'crunch', equip: 'none', equipAlt: [], props: ['mat'], area: ['core'], pattern: 'core',
    mode: 'reps', perSide: false, load: 'body', dose: { sets: 3, reps: 15, sec: null, restSec: 45, range: [12, 20] },
    tempo: { ...REP }, met: 2.8,                                    // 02024 calisthenics (abdominal crunches), light
    easier: null, harder: 'bicycle-crunch', fig: 'crunch', view: 'side', since: '2.0' },
  { id: 'mountain-climber', equip: 'none', equipAlt: [], props: ['mat'], area: ['core', 'cardio'], pattern: 'cardio',
    mode: 'time', perSide: false, load: 'body', dose: { sets: 3, reps: null, sec: 30, restSec: 20, range: [20, 40] },
    tempo: { ...LOOP }, met: 8.0,                                   // 02020 calisthenics, vigorous effort
    easier: 'plank', harder: 'burpee', fig: 'mountain-climber', view: 'side', since: '2.0' },
  { id: 'jumping-jack', equip: 'none', equipAlt: [], props: [], area: ['full', 'cardio'], pattern: 'cardio',
    mode: 'time', perSide: false, load: 'body', dose: { sets: 3, reps: null, sec: 30, restSec: 15, range: [30, 45] },
    tempo: { ...LOOP }, met: 8.0,                                   // 02020 calisthenics (jumping jacks), vigorous
    easier: null, harder: 'burpee', fig: 'jumping-jack', view: 'front', since: '2.0' },
  { id: 'high-knees', equip: 'none', equipAlt: [], props: [], area: ['cardio'], pattern: 'cardio',
    mode: 'time', perSide: false, load: 'body', dose: { sets: 4, reps: null, sec: 20, restSec: 30, range: [20, 30] },
    tempo: { ...LOOP }, met: 8.0,                                   // 12025 jogging, in place
    easier: null, harder: 'burpee', fig: 'high-knees', view: 'side', since: '2.0' },
  // the 5 band exercises of Band upper body (the rider's 4th workout, R3)
  { id: 'band-pull-apart', equip: 'band', equipAlt: [], props: [], area: ['back', 'shoulders'], pattern: 'pull',
    mode: 'reps', perSide: false, load: 'band', dose: { sets: 3, reps: 15, sec: null, restSec: 45, range: [15, 20] },
    tempo: { ...REP }, met: 3.5,                                    // 02054 resistance training, 8-15 repetitions
    easier: null, harder: null, fig: 'band-pull-apart', view: 'front', since: '2.0' },
  { id: 'banded-row', equip: 'band', equipAlt: [], props: ['door'], area: ['back'], pattern: 'pull',
    mode: 'reps', perSide: false, load: 'band', dose: { sets: 3, reps: 12, sec: null, restSec: 60, range: [12, 15] },
    tempo: { ...REP }, met: 3.5,                                    // 02054 resistance training, 8-15 repetitions
    easier: null, harder: 'one-arm-dumbbell-row', fig: 'banded-row', view: 'side', since: '2.0' },
  { id: 'band-chest-press', equip: 'band', equipAlt: [], props: ['door'], area: ['chest'], pattern: 'push',
    mode: 'reps', perSide: false, load: 'band', dose: { sets: 3, reps: 12, sec: null, restSec: 60, range: [10, 15] },
    tempo: { ...REP }, met: 3.5,                                    // 02054 resistance training, 8-15 repetitions
    easier: null, harder: 'dumbbell-floor-press', fig: 'band-chest-press', view: 'side', since: '2.0' },
  { id: 'band-overhead-press', equip: 'band', equipAlt: [], props: [], area: ['shoulders'], pattern: 'press',
    mode: 'reps', perSide: false, load: 'band', dose: { sets: 3, reps: 10, sec: null, restSec: 60, range: [10, 12] },
    tempo: { ...REP }, met: 3.5,                                    // 02054 resistance training, 8-15 repetitions
    easier: null, harder: 'standing-dumbbell-press', fig: 'band-overhead-press', view: 'side', since: '2.0' },
  { id: 'band-bicep-curl', equip: 'band', equipAlt: [], props: [], area: ['arms'], pattern: 'pull',
    mode: 'reps', perSide: false, load: 'band', dose: { sets: 3, reps: 12, sec: null, restSec: 45, range: [12, 15] },
    tempo: { ...REP }, met: 3.5,                                    // 02054 resistance training, 8-15 repetitions
    easier: null, harder: 'bicep-curl', fig: 'band-bicep-curl', view: 'side', since: '2.0' },
  // ── 2.1 ──
]);

/**
 * The catalogue entry of an id, or null.
 * @param {unknown} id
 * @returns {Exercise|null}
 */
export function exerciseById(id) {
  return CATALOGUE.find((x) => x.id === id) ?? null;
}

/**
 * Validate your own exercise (from 2.1): clamp and drop, never throw; null when nothing valid is left.
 * S0 STUB until 2.1 (2.0 has no own exercises).
 * @param {unknown} raw
 * @returns {OwnExercise|null}
 */
export function validateOwnExercise(raw) {
  void raw;
  return null;
}

/** Text folded for matching: accents and marks removed, lower case, every run of non-letters one space. */
function fold(text) {
  return String(text ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

/** One collator per locale, made on first use (never at import time). */
const collators = new Map();

function collatorFor(locale) {
  const tag = typeof locale === 'string' && locale ? locale : 'en';
  let c = collators.get(tag);
  if (!c) {
    try {
      c = new Intl.Collator(tag, { sensitivity: 'base', numeric: true });
    } catch {
      c = new Intl.Collator('en', { sensitivity: 'base', numeric: true });
    }
    collators.set(tag, c);
  }
  return c;
}

/** Without nameOf: an own exercise's typed name, else the id ("bodyweight-squat" reads "bodyweight squat"). */
function plainName(x) {
  return typeof x.name === 'string' && x.name ? x.name : x.id;
}

/**
 * Exercises matching a search, case- and accent-blind in the UI language, sorted by name (Intl.Collator; ties by id).
 * Every word of the query must appear in the name, in any order ("band press" finds Band chest press and Band overhead
 * press; "epaule" finds « Élévation … épaules »); spaces and dashes don't matter, inside a word or between words
 * ("pushup", "push up", "pushup knee" find Push-up or Knee push-up). An empty query keeps every exercise. Returns a
 * new array of the same entries; never throws (also with null or missing options).
 * @param {string} query
 * @param {{ exercises?: readonly (Exercise|OwnExercise)[], nameOf?: (x: Exercise|OwnExercise) => string,
 *   locale?: string }} [opts] nameOf: the displayed name (t(`ex.${id}.name`) for a catalogue entry)
 * @returns {(Exercise|OwnExercise)[]}
 */
export function searchExercises(query, opts = {}) {
  const { exercises = CATALOGUE, nameOf = plainName, locale = 'en' } = opts !== null && typeof opts === 'object'
    ? opts : {};
  const list = Array.isArray(exercises) ? exercises.filter((x) => x && typeof x === 'object' && typeof x.id === 'string')
    : [];
  const nameFn = typeof nameOf === 'function' ? nameOf : plainName;
  const named = list.map((x) => {
    let name;
    try {
      name = String(nameFn(x) ?? '');
    } catch {
      name = plainName(x);
    }
    // the folded name without its spaces: a word of the query matches across the name's spaces and dashes
    return { x, name, compact: fold(name).replace(/ /g, '') };
  });
  const words = fold(query).split(' ').filter(Boolean);
  const hits = named.filter(({ compact }) => words.every((w) => compact.includes(w)));
  const collator = collatorFor(locale);
  return hits
    .sort((a, b) => collator.compare(a.name, b.name) || (a.x.id < b.x.id ? -1 : a.x.id > b.x.id ? 1 : 0))
    .map(({ x }) => x);
}

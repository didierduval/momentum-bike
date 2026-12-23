// The Workouts tab's model (2.0 H9; UX_SPEC §5.13–5.14, PLAN §4.2–4.5, ARCHITECTURE §10 D39): pure lists, filters
// and search for the tab, its sub-lists, the exercise catalogue, the workout page and the exercise sheet — rows with
// their meta ("8 min · 12 exercises · chair, wall"), the equipment and area chips (OR within a row, rows AND), the
// accent-blind search in the UI language through exercises.searchExercises (the one matcher, shared with the 2.1
// picker), the workout page's blocks with each item's itemTarget() dose, and "last done" / an exercise's records from
// the stored records. Everything it says is a copy key with typed params ({ key, params }, { sec }); names typed by
// the rider stay as typed. Views (views/workouts.js, views/workout.js, exercise-sheet.js) draw it. Pure: no DOM, no
// clock (callers pass `now`), no copy and no Intl formatter at import time.

import {
  CATALOGUE, EQUIPMENT, STYLES, exerciseById, searchExercises, styleOf, styleOfWorkout, validateOwnExercise,
} from '../core/exercises.js';
import {
  estimateMinutes, estimateSec, itemTarget, validateStrengthWorkout, workoutTotals,
} from '../core/strength.js';
import { STRENGTH_LIBRARY } from '../core/strength-library.js';
import { figureOf } from '../figure/move.js';   // 4.4 your own exercise as you filmed it (D67)
import { workoutRange, workoutSec } from '../core/workouts.js';
import { DATE_LOCALE, EN_DASH, dateFormat, fmtDuration, fmtLoad, isNum } from '../core/format.js';
import { DONE_STATUSES, counted, isStrength } from '../core/activity.js';
import { lastSets } from '../train/strength-records.js';
import { pairOf } from '../train/strength-summary.js';

/** The catalogue's area chips in the UX order (UX §5.14; AREAS of js/core/exercises.js is the data order); 2.12 adds
 * the knees, ankles, hips and neck beside their neighbours. */
export const AREA_ORDER = Object.freeze(['legs', 'knees', 'ankles', 'hips', 'glutes', 'core', 'chest', 'back',
  'shoulders', 'neck', 'arms', 'full', 'cardio', 'mobility']);

/** How many of the rider's own workouts the tab shows before "See all (n)" (PLAN §4.2). */
export const MINE_SHOWN = 5;

/**
 * The props a workout's equipment words name, most needed first: a chair, a wall or a door anchor decide whether it
 * can be done at all, a mat only makes the floor kinder — so a row's two words for the 7-minute circuit are "chair,
 * wall" and for Band upper body "band, door anchor" (PLAN §3.5).
 */
export const PROP_ORDER = Object.freeze(['chair', 'wall', 'door', 'bench', 'towel', 'mat']);

/** The props the one-time "What do you have at home?" chips ask about (the others are always at hand, or 2.1's). */
const ASKED_PROPS = Object.freeze(['chair', 'door']);

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const list = (v) => (Array.isArray(v) ? v : []);

/**
 * Text folded for matching: lower case, accents and marks removed ("Pompes inclinées" → "pompes inclinees"). Kept for
 * the S0 interface; the catalogue search goes through exercises.searchExercises, never a second matcher.
 * @param {unknown} text
 * @returns {string}
 */
export function foldText(text) {
  return String(text ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

// ---- typed values ----------------------------------------------------------------------------------------------------

/** A count as a typed value: { key, params: { n } } (the key has its `.one` twin). */
export function countValue(key, n) {
  return { key, params: { n } };
}

/**
 * An estimate as a typed value: "8 min", "1 h 5 min", or "Under 1 min" below a minute (estimateMinutes()).
 * @param {number} sec
 * @returns {{ key: string, params?: object }}
 */
export function timeValue(sec) {
  const min = estimateMinutes(sec);
  if (min <= 0) return { key: 'wt.under1' };
  if (min < 60) return countValue('wt.min', min);
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? { key: 'wt.hoursMin', params: { hours: countValue('wt.hours', h), min: countValue('wt.min', m) } }
    : countValue('wt.hours', h);
}

/**
 * Words joined two by two ("band, door anchor"; three or more nest): a typed value, or null for none.
 * @param {string[]} keys copy keys of the words
 * @returns {object|null}
 */
export function wordsValue(keys) {
  const words = list(keys).filter((k) => typeof k === 'string' && k);
  if (!words.length) return null;
  return words.slice(1).reduce((acc, k) => ({ key: 'wt.equip.two', params: { a: acc, b: { key: k } } }), { key: words[0] });
}

/** A clock range of seconds: "0:30", or "0:20–0:45" for unequal ends. */
function clockRange(lo, hi) {
  return lo === hi ? fmtDuration(lo) : `${fmtDuration(lo)}${EN_DASH}${fmtDuration(hi)}`;
}

// ---- exercises -------------------------------------------------------------------------------------------------------

/** An exercise's kinds of equipment: its own, then those it takes instead (a goblet squat: dumbbell, kettlebell). */
function kindsOf(x) {
  return [...new Set([x?.equip ?? 'none', ...list(x?.equipAlt).filter((k) => EQUIPMENT.includes(k))])];
}

/** An exercise's equipment in a tile's line: its kind, or "Dumbbells or kettlebell" for one that takes either (2.1;
 * the first word as a line starts it, the others as inside a line). */
function equipWords(x) {
  const [first, ...others] = kindsOf(x);
  return others.reduce((acc, k) => ({ key: 'exc.equipOr', params: { a: acc, b: { key: `equip.short.${k}` } } }),
    { key: `equip.${first}` });
}

/**
 * An exercise of a workout: the catalogue's entry, else the workout's own exercise (`cx-…`, copied in), else null.
 * @param {string} id
 * @param {object|null} [workout]
 * @returns {object|null}
 */
export function exerciseOf(id, workout = null) {
  return exerciseById(id) ?? list(workout?.exercises).find((x) => isObj(x) && x.id === id) ?? null;
}

/**
 * How to name an exercise: its copy key (`ex.<id>.name`) for a catalogue entry, else its typed name, else its id.
 * @param {string} id
 * @param {object|null} [workout]
 * @returns {{ key: string }|string}
 */
export function exerciseName(id, workout = null) {
  if (exerciseById(id)) return { key: `ex.${id}.name` };
  const own = exerciseOf(id, workout);
  return typeof own?.name === 'string' && own.name ? own.name : String(id ?? '');
}

/**
 * The equipment kinds of a catalogue (EQUIPMENT order): the equipment chips of the catalogue (UX §5.14) show only the
 * kinds some exercise has.
 * @param {readonly object[]} [exercises]
 * @returns {string[]}
 */
export function catalogueKinds(exercises = CATALOGUE) {
  const have = new Set(list(exercises).flatMap((x) => [x?.equip, ...list(x?.equipAlt)]));
  return EQUIPMENT.filter((k) => have.has(k));
}

/**
 * The body areas of a catalogue in the UX order (Legs · Knees · Ankles · Hips · Glutes · Core · Chest · Back ·
 * Shoulders · Neck · Arms · Full body · Cardio): the area chips show only the areas some exercise has. 2.12: no
 * "Stretch" area chip — the Kind row's Stretch finds the stretches.
 * @param {readonly object[]} [exercises]
 * @returns {string[]}
 */
export function catalogueAreas(exercises = CATALOGUE) {
  const have = new Set(list(exercises).flatMap((x) => list(x?.area)));
  return AREA_ORDER.filter((a) => a !== 'mobility' && have.has(a));
}

/**
 * The kinds of a catalogue (2.12; STYLES order: Strength · Stretch · Mobility · Yoga · Pilates): the Kind chips show only the
 * kinds some exercise is (exercises.styleOf).
 * @param {readonly object[]} [exercises]
 * @returns {string[]}
 */
export function catalogueStyles(exercises = CATALOGUE) {
  const have = new Set(list(exercises).filter(isObj).map(styleOf));
  return STYLES.filter((k) => have.has(k));
}

/**
 * A tile's dose: "3 × 12" or "3 × 0:30" (the default sets and reps or seconds).
 * @param {object} x an exercise
 * @returns {{ key: string, params: object }}
 */
export function tileDose(x) {
  const d = isObj(x?.dose) ? x.dose : {};
  const sets = isNum(d.sets) ? d.sets : 1;
  return x?.mode === 'time' ? { key: 'exc.dose.time', params: { sets, time: { sec: isNum(d.sec) ? d.sec : null } } }
    : { key: 'exc.dose.reps', params: { sets, reps: isNum(d.reps) ? d.reps : null } };
}

/**
 * The catalogue's tiles after the filters and the search (UX §5.14): kind chips (2.12), equipment chips OR within their
 * row (an exercise's equipment or its alternative), area chips OR within theirs, the rows AND; then the search — case- and
 * accent-blind in the UI language, sorted by name with Intl.Collator — through exercises.searchExercises. A tile's
 * line names every kind an exercise takes ("Dumbbells or kettlebell · 3 × 10", the goblet squat). 4.6 (D69): a search
 * lists the best first, and with `wordsOf` finds an exercise by what it trains and needs too ("legs", "band").
 * @param {readonly object[]} exercises
 * @param {{ query?: string, styles?: string[], equip?: string[], areas?: string[], nameOf?: (x: object) => string,
 *   locale?: string, wordsOf?: ((x: object) => object)|null }} [opts] nameOf: the displayed name (t(`ex.${id}.name`)
 *   for a catalogue entry); wordsOf: its other words (exercise-words.js)
 * @returns {{ id: string, fig: string|null, name: string, perSide: boolean, own: boolean,
 *   meta: { key: string, params: object } }[]}
 */
export function exerciseTiles(exercises, opts = {}) {
  const { query = '', styles = [], equip = [], areas = [], nameOf = (x) => x.name ?? x.id, locale = 'en', wordsOf = null } = isObj(opts)
    ? opts : {};
  const ki = new Set(list(styles));
  const eq = new Set(list(equip));
  const ar = new Set(list(areas));
  const filtered = list(exercises).filter((x) => isObj(x) && typeof x.id === 'string'
    && (!ki.size || ki.has(styleOf(x)))
    && (!eq.size || [x.equip, ...list(x.equipAlt)].some((k) => eq.has(k)))
    && (!ar.size || list(x.area).some((a) => ar.has(a))));
  return searchExercises(String(query ?? ''), { exercises: filtered, nameOf, locale, wordsOf }).map((x) => ({
    id: x.id,
    fig: figureOf(x),
    name: String(nameOf(x) ?? x.id),
    perSide: x.perSide === true,
    own: x.id.startsWith('cx-'),
    meta: { key: 'exc.tile', params: { equipment: equipWords(x), dose: tileDose(x) } },
  }));
}

/**
 * The exercise sheet's USUAL line (UX §5.14): the default sets × the usual range of reps (or of seconds), one number
 * when its ends are equal (dead bug "3 × 8 reps each side"), "each side" for each-side exercises, and the single
 * default rest ("rest 1:00"; no rest ranges in 2.0).
 * @param {object} x an exercise
 * @returns {{ key: string, params: object }}
 */
export function usualDose(x) {
  const d = isObj(x?.dose) ? x.dose : {};
  const own = x?.mode === 'time' ? d.sec : d.reps;
  const [lo, hi] = Array.isArray(d.range) && d.range.length === 2 && d.range.every(isNum) ? d.range : [own, own];
  const params = {
    sets: isNum(d.sets) ? d.sets : 1,
    side: x?.perSide === true,
    rest: isNum(d.restSec) && d.restSec > 0 ? { sec: d.restSec } : null,
  };
  if (x?.mode === 'time') return { key: 'exc.usual.time', params: { ...params, time: isNum(lo) ? clockRange(lo, hi) : null } };
  return { key: 'exc.usual.reps',
    params: { ...params, reps: isNum(lo) ? countValue('wt.count.reps', lo === hi ? lo : `${lo}${EN_DASH}${hi}`) : null } };
}

/**
 * The tags of the exercise sheet (UX §5.14): its equipment ("Body weight", "Band"; both kinds for one that takes
 * either, "Dumbbells", "Kettlebell"), the props it needs ("Mat", "Chair", "Door anchor"), its body areas, and
 * "Each side".
 * @param {object} x an exercise
 * @returns {string[]} copy keys
 */
export function exerciseTags(x) {
  const props = PROP_ORDER.filter((p) => list(x?.props).includes(p));
  // 2.13: a yoga pose or a Pilates move (4.20: a mobility move) says so, where a stretch says "Stretch"
  const style = isObj(x) ? styleOf(x) : 'strength';
  const kind = ['mobility', 'yoga', 'pilates'].includes(style) ? [`exc.style.${style}`] : [];
  const areas = AREA_ORDER.filter((a) => list(x?.area).includes(a) && !(kind.length && a === 'mobility'));
  return [...kindsOf(x).map((k) => `equip.${k}`), ...props.map((p) => `equip.${p}`), ...kind,
    ...areas.map((a) => `exc.area.${a}`), ...(x?.perSide === true ? ['exc.eachSide'] : [])];
}

/**
 * The easier and harder exercises of the sheet: only those the catalogue holds (a later release's id waits).
 * @param {object} x an exercise
 * @returns {{ which: 'easier'|'harder', id: string }[]}
 */
export function variants(x) {
  return ['easier', 'harder'].filter((w) => typeof x?.[w] === 'string' && exerciseById(x[w])).map((w) => ({ which: w, id: x[w] }));
}

// ---- workouts --------------------------------------------------------------------------------------------------------

/**
 * The equipment a strength workout uses: its kinds (EQUIPMENT order; 'none' left out) and its props (PROP_ORDER).
 * 2.1 (H5): an exercise that takes one kind or another (`equipAlt`: a goblet squat with a dumbbell or a kettlebell)
 * adds no kind when the workout needs one of its choices anyway, else its own (first) kind; `needs` lists what each
 * exercise needs as choices ([kind] or [kind, …alternatives]), so "Only what I have" and the "needs …" tag accept
 * either one (Kettlebell 15 needs only a kettlebell).
 * @param {object} workout a validated StrengthWorkout
 * @returns {{ kinds: string[], props: string[], needs: string[][] }}
 */
export function workoutEquipment(workout) {
  const props = new Set();
  const needs = new Map();   // one entry per different choice
  for (const b of list(workout?.blocks)) {
    for (const it of list(b?.items)) {
      const x = exerciseOf(it?.ex, workout);
      if (!x) continue;
      const main = typeof x.equip === 'string' ? x.equip : 'none';
      const choice = [...new Set([main, ...list(x.equipAlt)])].filter((k) => EQUIPMENT.includes(k));
      // body weight among the choices: it needs nothing
      if (choice.length && !choice.includes('none')) needs.set(choice.join('|'), choice);
      for (const p of list(x.props)) props.add(p);
    }
  }
  const choices = [...needs.values()];
  const kinds = coverKinds(choices);
  return { kinds: EQUIPMENT.filter((k) => k !== 'none' && kinds.has(k)), props: PROP_ORDER.filter((p) => props.has(p)),
    needs: choices };
}

/** What a workout needs as choices: workoutEquipment().needs, else each of its kinds alone (an `eq` without them). */
function choicesOf(eq) {
  return Array.isArray(eq?.needs) ? eq.needs.filter((c) => Array.isArray(c) && c.length) : list(eq?.kinds).map((k) => [k]);
}

/**
 * The kinds that name a list of choices: each choice of one kind, then the first kind of a choice that none of those
 * covers — a goblet squat beside the swings' kettlebell adds nothing (Kettlebell 15 is "kettlebell"), alone it is
 * "dumbbells". The one rule of a workout's words and of what it lacks (2.1, UX §5.15).
 * @param {string[][]} choices
 * @returns {Set<string>}
 */
function coverKinds(choices) {
  const kinds = new Set(choices.filter((c) => c.length === 1).map((c) => c[0]));
  for (const c of choices) if (!c.some((k) => kinds.has(k))) kinds.add(c[0]);
  return kinds;
}

/**
 * The words of that equipment, as `equip.short.*` keys (inside a line), most needed first; body weight alone when the
 * workout needs nothing.
 * @param {{ kinds: string[], props: string[] }} eq
 * @param {number} [max]
 * @returns {string[]}
 */
export function equipmentWords(eq, max = Infinity) {
  const words = [...list(eq?.kinds), ...list(eq?.props)].map((k) => `equip.short.${k}`);
  return (words.length ? words : ['equip.short.none']).slice(0, max);
}

/**
 * What a workout needs that My equipment does not list (PLAN §4.5): once the rider has said what he has (the 2.0
 * chips), the kinds he lacks and the chair or door anchor he did not tick. Never blocks the workout.
 * @param {{ kinds: string[], props: string[] }} eq workoutEquipment()
 * @param {object|null} equipment kv 'library'.equipment
 * @returns {string[]} `equip.short.*` keys ([] when nothing is missing or he has not answered yet)
 */
export function missingEquipment(eq, equipment) {
  if (!equipmentAnswered(equipment)) return [];
  const kinds = ownedKinds(equipment);
  const props = ownedProps(equipment);   // 2.1: "Chair or bench" — either stands in for the other
  // 2.1: an exercise with a choice lacks something only when the rider has none of its kinds; the unmet choices are
  // named as the workout's words are (coverKinds): Kettlebell 15 without a kettlebell or dumbbells "needs kettlebell"
  const lacking = coverKinds(choicesOf(eq).filter((c) => !c.some((k) => kinds.has(k))));
  return [...EQUIPMENT.filter((k) => lacking.has(k)),
    ...list(eq?.props).filter((p) => ASKED_PROPS.includes(p) && !props.has(p))].map((k) => `equip.short.${k}`);
}

// ---- My equipment (2.1): what the rider has, "Only what I have", the "needs dumbbells" tag ------------------------

/**
 * Whether the rider has said what he has (the 2.0 chips, or 2.1's My equipment): a kind (Nothing is one: body weight
 * only) or a prop.
 * @param {object|null} equipment kv 'library'.equipment
 * @returns {boolean}
 */
export function equipmentAnswered(equipment) {
  return list(equipment?.kinds).length > 0 || list(equipment?.props).length > 0;
}

/**
 * The kinds of equipment the rider has: body weight always, then each kind My equipment says (its `kinds`: the 2.0
 * chips' answer, kept, and 2.1's switches).
 * @param {object|null} equipment
 * @returns {Set<string>}
 */
export function ownedKinds(equipment) {
  return new Set(['none', ...list(equipment?.kinds).filter((k) => EQUIPMENT.includes(k))]);
}

/** The props the rider has; a chair and a bench stand in for each other ("Chair or bench"). */
function ownedProps(equipment) {
  const props = new Set(list(equipment?.props));
  if (props.has('chair') || props.has('bench')) for (const p of ['chair', 'bench']) props.add(p);
  return props;
}

/**
 * Whether the rider has what an exercise needs ("Only what I have", UX §5.15): its kind of equipment, or its
 * alternative, is his (body weight always is). Props (a chair, a door anchor) never hide an exercise — the workout page
 * and the rows' "needs …" say them. Before he has said anything, every exercise fits.
 * @param {object} x a catalogue entry or your own exercise
 * @param {object|null} equipment
 * @returns {boolean}
 */
export function exerciseFits(x, equipment) {
  if (!equipmentAnswered(equipment)) return true;
  const kinds = ownedKinds(equipment);
  return [x?.equip ?? 'none', ...list(x?.equipAlt)].some((k) => kinds.has(k));
}

/**
 * Whether a workout fits what the rider has ("Only what I have"): every kind of equipment it uses is his — for an
 * exercise with a choice, one of its kinds (props never hide it; its "needs …" tag says them). Before he has said
 * anything, every workout fits.
 * @param {{ kinds: string[], props: string[], needs?: string[][] }} eq workoutEquipment()
 * @param {object|null} equipment
 * @returns {boolean}
 */
export function workoutFits(eq, equipment) {
  if (!equipmentAnswered(equipment)) return true;
  const kinds = ownedKinds(equipment);
  return choicesOf(eq).every((c) => c.some((k) => kinds.has(k)));
}

/**
 * What "Only what I have" filters by (2.1, UX §5.15): My equipment once the rider has said what he has, else body
 * weight only — the switch is off until he answers, so on before that he turned it on himself, and it hides what
 * needs equipment, as its line says. The "needs …" tags still wait for his answer (missingEquipment()).
 * @param {object|null} equipment kv 'library'.equipment
 * @returns {object} the equipment to pass to exerciseFits() and workoutFits()
 */
export function fitsBasis(equipment) {
  return equipmentAnswered(equipment) ? equipment : { kinds: ['none'], props: [] };
}

/**
 * A row's tag "needs dumbbells" (text, not colour; PLAN §4.2): the kinds and props it needs that My equipment does not
 * list, or null.
 * @param {{ kinds: string[], props: string[] }} eq workoutEquipment()
 * @param {object|null} equipment
 * @returns {{ key: string, params: object }|null}
 */
export function needsTag(eq, equipment) {
  const missing = missingEquipment(eq, equipment);
  return missing.length ? { key: 'equipSheet.needs', params: { equipment: wordsValue(missing) } } : null;
}

/**
 * Your own exercises as the library holds them, each read through exercises.validateOwnExercise (the one rule for
 * their fields, CONTRACT_CHANGES §5.11): a record it refuses is left out.
 * @param {object|null} library kv 'library' (ctx.library.get())
 * @returns {object[]}
 */
export function ownExerciseList(library) {
  return list(library?.exercises).map((x) => validateOwnExercise(x)).filter(Boolean);
}

/** The figures to try for a workout's thumbnail: its main exercises' figures in order (the view draws the first one
 * drawn yet, else the dumbbell icon). */
function thumbFig(w) {
  const items = list(w.blocks).filter((b) => b.kind === 'main').flatMap((b) => b.items);
  return items.map((it) => figureOf(exerciseOf(it.ex, w))).filter(Boolean);
}

/** A library workout's name and note are copy keys; an own workout's are typed. */
function nameOf(w) {
  return typeof w.name === 'string' && w.name ? w.name : { key: `sw.${w.id}.name` };
}

/**
 * A strength workout's row (UX §5.13): its name, the figures to try for the 48 px thumbnail, the meta line — the
 * estimate, "12 exercises" and up to two equipment words — and its intensity.
 * 2.1: with My equipment, the tag "needs dumbbells" (`needs`) when the workout needs what it does not list.
 * @param {object} workout StrengthWorkout
 * @param {{ defaults?: object, equipment?: object|null }} [opts] defaults: settings.strength (the get-ready time
 *   counts in the estimate); equipment: kv 'library'.equipment
 * @returns {object|null} null for a workout the model refuses
 */
export function strengthRow(workout, { defaults = {}, equipment = null } = {}) {
  const w = validateStrengthWorkout(workout);
  if (!w) return null;
  const sec = estimateSec(w, { defaults });
  const totals = workoutTotals(w);
  const eq = workoutEquipment(w);
  return {
    id: w.id, kind: 'strength', name: nameOf(w), intensity: w.intensity, figs: thumbFig(w), sec,
    minutes: estimateMinutes(sec), exercises: totals.exercises, sets: totals.sets, equipment: eq,
    needs: needsTag(eq, equipment), own: w.source !== 'library',
    meta: { key: 'wt.meta.strength', params: { time: timeValue(sec),
      exercises: countValue('wt.count.exercises', totals.exercises), equipment: wordsValue(equipmentWords(eq, 2)) } },
  };
}

/**
 * The rider's usual knob level and the knob's scale (settings.bike), what bike workouts' offsets resolve against.
 * @param {object|null} settings
 * @returns {{ base: number, levels: number }}
 */
export function usualKnob(settings) {
  const levels = Number.isInteger(settings?.bike?.levels) ? settings.bike.levels : 16;
  const base = isNum(settings?.bike?.level) ? Math.min(levels, Math.max(1, Math.round(settings.bike.level))) : 8;
  return { base, levels };
}

/**
 * A bike workout's row: "32 min · bike · knob 6–12" (the knob range against the usual level; one number when it
 * never changes; none without levels).
 * @param {object} w a D20 Workout (library or own)
 * @param {{ base?: number, levels?: number }} [knob]
 * @returns {object|null}
 */
export function bikeRow(w, knob = {}) {
  if (!isObj(w) || typeof w.id !== 'string' || !Array.isArray(w.steps) || !w.steps.length) return null;
  const r = workoutRange(w, { base: knob.base ?? 8, levels: knob.levels ?? 16 });
  const lv = Array.isArray(r?.level) ? r.level : null;
  return {
    id: w.id, kind: 'bike', name: typeof w.name === 'string' ? w.name : w.id, intensity: w.intensity ?? 'steady',
    meta: { key: 'wt.meta.bike', params: { time: timeValue(workoutSec(w)),
      knob: lv ? (lv[0] === lv[1] ? String(lv[0]) : `${lv[0]}${EN_DASH}${lv[1]}`) : null } },
  };
}

/**
 * The tab's sections (UX §5.13, PLAN §4.2): My workouts — the rider's own (2.0: his bike workouts, in their stored
 * order; own strength workouts first from 2.1), the first five and how many in all; the Library — the strength
 * workouts, each a row, and how many bike workouts; the Exercises — how many, three figures, the kinds of equipment;
 * the Plans (the view words them). A section without content is left out.
 * @param {{ settings?: object|null, library?: object|null, bikeLibrary?: object[],
 *   strengthLibrary?: readonly object[], exercises?: readonly object[] }} [input] bikeLibrary: the 11 bike workouts
 *   (core/workouts.js library(t)); library: kv 'library' (ctx.library.get())
 * @returns {{ sections: object[] }}
 */
export function workoutsModel(input = {}) {
  const { settings = null, library = null, bikeLibrary = [], strengthLibrary = STRENGTH_LIBRARY,
    exercises = CATALOGUE } = isObj(input) ? input : {};
  const knob = usualKnob(settings);
  const defaults = isObj(settings?.strength) ? settings.strength : {};
  const equipment = isObj(library?.equipment) ? library.equipment : null;   // 2.1: the rows' "needs …" tag
  const mine = [
    ...list(library?.workouts).map((w) => strengthRow(w, { defaults, equipment })),
    ...list(settings?.training?.custom).map((w) => bikeRow(w, knob)),
  ].filter(Boolean);
  const strength = list(strengthLibrary).map((w) => strengthRow(w, { defaults, equipment })).filter(Boolean);
  const bike = list(bikeLibrary).filter((w) => isObj(w) && Array.isArray(w.steps));
  const kinds = catalogueKinds(exercises);
  const sections = [
    { id: 'mine', rows: mine.slice(0, MINE_SHOWN), total: mine.length },
    { id: 'library', rows: strength, bikeCount: bike.length },
    { id: 'exercises', count: list(exercises).length,
      figs: list(exercises).slice(0, 12).map((x) => figureOf(x)).filter(Boolean).slice(0, 6),
      kinds: kinds.map((k) => `wt.kinds.${k}`) },
    { id: 'plans', following: typeof settings?.training?.plan?.id === 'string' },
  ];
  return { sections: sections.filter((s) => (s.id === 'mine' ? s.total > 0 : s.id === 'library'
    ? s.rows.length > 0 || s.bikeCount > 0 : s.id === 'exercises' ? s.count > 0 : true)) };
}

/**
 * 3.0 (D46, UX §7.59): the workouts of one kind — Strength, Stretch, Mobility, Yoga or Pilates (exercises.styleOfWorkout: the
 * kind most of its exercises have) — for that kind's page on Train: yours in their stored order, then the ready-made
 * ones in library order.
 * @param {'strength'|'stretch'|'mobility'|'yoga'|'pilates'} kind
 * @param {{ library?: object|null, strengthLibrary?: object[] }} [input] library: kv 'library'
 * @returns {{ own: object[], ready: object[] }}
 */
export function workoutsOfKind(kind, { library = null, strengthLibrary = STRENGTH_LIBRARY } = {}) {
  const of = (w) => isObj(w) && Array.isArray(w.blocks) && styleOfWorkout(w) === kind;
  return { own: list(library?.workouts).filter(of), ready: list(strengthLibrary).filter(of) };
}

/**
 * 3.0: how many workouts each kind has (yours and the ready-made ones), for Train's tiles.
 * @param {{ library?: object|null, strengthLibrary?: object[] }} [input]
 * @returns {Record<'strength'|'stretch'|'mobility'|'yoga'|'pilates', number>}
 */
export function kindCounts(input = {}) {
  const out = {};
  for (const k of STYLES) {
    const { own, ready } = workoutsOfKind(k, input);
    out[k] = own.length + ready.length;
  }
  return out;
}

/**
 * The Library sub-list's strength rows under its equipment chip (UX §5.13): 'all', 'none' (body weight only: no kind
 * of equipment), or a kind the workout uses.
 * @param {object[]} rows strengthRow()s
 * @param {string} chip
 * @returns {object[]}
 */
export function filterByKind(rows, chip) {
  if (!chip || chip === 'all') return list(rows);
  return list(rows).filter((r) => (chip === 'none' ? !r.equipment.kinds.length : r.equipment.kinds.includes(chip)));
}

/**
 * The Library's equipment chips: All, then Body weight (when a workout needs no equipment), then each kind a workout
 * uses (EQUIPMENT order).
 * @param {object[]} rows strengthRow()s
 * @returns {string[]} 'all' | 'none' | kinds
 */
export function libraryChips(rows) {
  const rs = list(rows);
  const used = new Set(rs.flatMap((r) => r.equipment.kinds));
  const out = ['all'];
  if (rs.some((r) => !r.equipment.kinds.length)) out.push('none');
  return [...out, ...EQUIPMENT.filter((k) => k !== 'none' && used.has(k))];
}

// ---- the workout page ------------------------------------------------------------------------------------------------

/** A band as words: "Red · Medium", or "Medium band" for a level with no band of the rider's listed yet. */
function bandValue(band) {
  if (!isObj(band) || !isNum(band.level)) return null;
  const level = { key: `band.level.${band.level}` };
  return band.colour ? { key: 'wp.band', params: { colour: { key: `band.color.${band.colour}` }, level } }
    : { key: 'wp.bandLevel', params: { level } };
}

/**
 * The dose of an item on the workout page (UX §5.13), from itemTarget(): "12 reps", "0:30", "3 × 12 reps · Light
 * band · rest 0:45", "0:20 each side"; a load through format.fmtLoad, a band by its colour and level.
 * @param {object} item StrengthItem
 * @param {object} block StrengthBlock
 * @param {{ equipment?: object|null, workout?: object|null, units?: string, perItemRest?: boolean }} [opts]
 * @returns {{ key: string, params: object }}
 */
export function itemDose(item, block, { equipment = null, workout = null, units = 'metric', perItemRest = false } = {}) {
  const target = itemTarget(item, { equipment, workout });
  const load = isNum(target.kg) ? fmtLoad(target.kg, units, { pair: target.pair }) : bandValue(target.band);
  const sets = isNum(item?.sets) ? item.sets : 1;
  const params = {
    sets,
    side: item?.perSide === true,
    load,
    rest: (sets > 1 || perItemRest) && isNum(item?.restSec) && item.restSec > 0 ? { sec: item.restSec } : null,
  };
  if (item?.mode === 'time') {
    return { key: sets > 1 ? 'wp.dose.setsTime' : 'wp.dose.time', params: { ...params, time: { sec: target.sec } } };
  }
  if (Array.isArray(item?.ladder)) {   // 2.6.0: "10-8-6-4 reps · rest 1:00"
    return { key: 'fmt.dose.ladder', params: { ...params, list: item.ladder.join('-') } };
  }
  return { key: sets > 1 ? 'wp.dose.setsReps' : 'wp.dose.reps',
    params: { ...params, reps: isNum(target.reps) ? countValue('wt.count.reps', target.reps) : null } };
}

/** The rest a circuit-like block's items share between exercises (the last item's rest never plays), or null. */
function sharedRest(block) {
  const items = list(block?.items);
  if (items.length < 2 || items.some((it) => (isNum(it.sets) ? it.sets : 1) > 1)) return null;
  const rests = items.slice(0, -1).map((it) => it.restSec);
  return rests.every((r) => r === rests[0]) && isNum(rests[0]) && rests[0] > 0 ? rests[0] : null;
}

/** A block's estimate on its own (no get-ready), for the warm-up's and cool-down's "about 3 min". */
function blockMinutes(block, w) {
  const sec = estimateSec({ ...w, blocks: [{ ...block, kind: 'main' }] }, { defaults: { prepSec: 0 } });
  return Math.max(1, estimateMinutes(sec) || 1);
}

/**
 * A block's overline (UX §5.13): "Warm-up · about 3 min", "Circuit · 3 rounds · rest 1:00 between rounds", "Sets",
 * "Intervals · 10 rounds · rest 0:40 between rounds" (2.1: an interval exercise's rest is the round rest, which no
 * row says), "Superset · 3 rounds · rest 1:00 after each round".
 * @param {object} block
 * @param {object} w the validated workout
 * @returns {{ key: string, params?: object }}
 */
export function blockLine(block, w) {
  if (block.kind === 'warmup' || block.kind === 'cooldown') {
    return { key: `wp.block.${block.kind}`, params: { time: countValue('wt.min', blockMinutes(block, w)) } };
  }
  const rounds = countValue('wt.count.rounds', block.rounds);
  const rest = block.rounds > 1 && block.roundRestSec > 0 ? { sec: block.roundRestSec } : null;
  if (block.format === 'sets') return { key: 'wp.block.sets' };
  // 2.6.0: "EMOM · 10 minutes", "AMRAP · 10 min"
  if (block.format === 'emom') return { key: 'fmt.line.emom', params: { n: block.rounds * block.items.length } };
  if (block.format === 'amrap') return { key: 'fmt.line.amrap', params: { n: Math.round((block.capSec ?? 600) / 60) } };
  if (block.format === 'intervals') return { key: 'wp.block.intervals', params: { rounds, rest } };
  if (block.format === 'superset') return { key: 'wp.block.superset', params: { rounds, rest } };
  return { key: 'wp.block.circuit', params: { rounds, rest } };
}

/**
 * The newest time a workout was done: the latest counted (non-demo) strength record that ran it, or null.
 * @param {object[]} records every stored record
 * @param {string} id the workout's id
 * @returns {number|null} its start (epoch ms)
 */
export function lastDone(records, id) {
  let best = null;
  for (const r of list(records)) {
    if (!counted(r) || !isStrength(r) || r.strength?.workout?.id !== id) continue;
    if (best === null || r.startedAt > best) best = r.startedAt;
  }
  return best;
}

/**
 * A day in words for "Last done …" and the sheet's records: "today", "yesterday", else "Tue 24 Nov" in the app's
 * day-first words (DATE_LOCALE; a year added for another year).
 * @param {number} ms
 * @param {number} now
 * @returns {{ key: string }|string}
 */
export function dayValue(ms, now) {
  if (!isNum(ms)) return null;
  const day = (t) => {
    const d = new Date(t);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  };
  const diff = isNum(now) ? Math.round((day(now) - day(ms)) / 86_400_000) : NaN;
  if (diff === 0) return { key: 'wp.day.today' };
  if (diff === 1) return { key: 'wp.day.yesterday' };
  const opts = { weekday: 'short', day: 'numeric', month: 'short' };
  if (isNum(now) && new Date(ms).getFullYear() !== new Date(now).getFullYear()) opts.year = 'numeric';
  return dateFormat(DATE_LOCALE, opts).format(new Date(ms));
}

/**
 * The workout page's model (UX §5.13, PLAN §4.5): the head "About 8 min · 12 exercises · 13 sets" (estimateSec with
 * the rider's get-ready, workoutTotals), the intensity and equipment tags, the note, what My equipment lacks, and one
 * overline per block with one row per item (its figure, its name, its itemTarget() dose) and, for a circuit whose
 * exercises share one rest, "0:10 rest between exercises".
 * @param {object} workout StrengthWorkout
 * @param {{ equipment?: object|null, defaults?: object, units?: string }} [opts]
 * @returns {object|null} null for a workout the model refuses
 */
export function workoutPage(workout, { equipment = null, defaults = {}, units = 'metric' } = {}) {
  const w = validateStrengthWorkout(workout);
  if (!w) return null;
  const sec = estimateSec(w, { defaults });
  const totals = workoutTotals(w);
  const eq = workoutEquipment(w);
  const minutes = estimateMinutes(sec);
  const missing = missingEquipment(eq, equipment);
  return {
    id: w.id, workout: w, name: nameOf(w), intensity: w.intensity, minutes, sec,
    note: w.source === 'library' ? { key: `sw.${w.id}.note` } : w.note || null,
    head: { key: 'wp.head', params: {
      time: minutes > 0 ? { key: 'wp.about', params: { time: timeValue(sec) } } : { key: 'wt.under1' },
      exercises: countValue('wt.count.exercises', totals.exercises), sets: countValue('wt.count.sets', totals.sets) } },
    tags: [...eq.kinds, ...eq.props].map((k) => `equip.${k}`),
    needs: missing.length ? { key: 'wp.needs', params: { equipment: wordsValue(missing) } } : null,
    blocks: w.blocks.map((b, i) => {
      const shared = b.format === 'sets' ? null : sharedRest(b);
      return {
        i, kind: b.kind, format: b.format, line: blockLine(b, w),
        rest: shared ? { key: 'wp.restBetween', params: { time: { sec: shared } } } : null,
        items: b.items.map((it, k) => ({
          i: k, ex: it.ex, fig: figureOf(exerciseOf(it.ex, w)), name: exerciseName(it.ex, w),
          dose: itemDose(it, b, { equipment, workout: w, units, perItemRest: b.format !== 'sets' && !shared
            && k < b.items.length - 1 }),
        })),
      };
    }),
  };
}

// ---- an exercise's records (the sheet's YOUR RECORDS) ----------------------------------------------------------------

/** The done sets of an exercise that count for records: done or partial, not ended while away (D35: never a PR). */
function recordSets(r, id) {
  return list(r.strength?.sets).filter((s) => isObj(s) && s.ex === id && DONE_STATUSES.includes(s.status)
    && s.away !== true);
}

/** A set's own value, else its target's when the set leaves it out (as strength-records.js reads a set): a set
 * logged without a weight (null) lifted none, whatever its target said. */
const own = (s, key) => (s[key] !== undefined ? s[key] : s.target?.[key]);

/**
 * An exercise's records from the stored workouts (UX §5.14; worked out, nothing stored, never demo records): the best
 * set (most reps), the longest hold and the heaviest weight (for ≥ 1 rep) — never from a set that ended while away
 * (D35) — and the last time: the done sets of the newest workout that has it, as the player's "Last time" shows them
 * (strength-records.js lastSets(), the one reader of "last time"). Null when the exercise was never done.
 * @param {object[]} records every stored record
 * @param {string} id the exercise's id
 * @returns {null|{ best: { reps: number, at: number }|null, hold: { sec: number, at: number }|null,
 *   heaviest: { kg: number, pair: boolean, at: number }|null,
 *   last: { at: number, mode: string, values: number[] }|null }}
 */
export function exerciseRecords(records, id) {
  const rs = list(records).filter((r) => counted(r) && isStrength(r) && Array.isArray(r.strength?.sets))
    .sort((a, b) => b.startedAt - a.startedAt);
  let best = null;
  let hold = null;
  let heaviest = null;
  for (const r of rs) {
    for (const s of recordSets(r, id)) {
      const reps = own(s, 'reps');
      const sec = own(s, 'sec');
      const kg = own(s, 'kg');
      if (s.mode === 'time') {
        if (isNum(sec) && sec > 0 && (!hold || sec > hold.sec)) hold = { sec: Math.round(sec), at: r.startedAt };
      } else if (isNum(reps) && reps > 0) {
        if (!best || reps > best.reps) best = { reps: Math.round(reps), at: r.startedAt };
        if (isNum(kg) && kg > 0 && (!heaviest || kg > heaviest.kg)) {
          heaviest = { kg, pair: pairOf(s, r.strength.workout), at: r.startedAt };
        }
      }
    }
  }
  const sets = typeof id === 'string' ? lastSets(rs, [id])[id] ?? [] : [];
  const mode = sets[0]?.mode === 'time' ? 'time' : 'reps';
  const values = sets.map((s) => (mode === 'time' ? s.sec : s.reps)).filter((v) => isNum(v) && v > 0);
  const last = values.length ? { at: sets[0].at, mode, values } : null;
  return best || hold || heaviest || last ? { best, hold, heaviest, last } : null;
}

/**
 * The last time's values as a typed value: "12 · 12 · 10 reps" (a single set "12 reps"), "0:30 · 0:30".
 * @param {{ mode: string, values: number[] }} last
 * @returns {object|null}
 */
export function lastValue(last) {
  const values = list(last?.values);
  if (!values.length) return null;
  if (last.mode === 'time') return values.map((v) => fmtDuration(v)).join(' · ');
  if (values.length === 1) return countValue('wt.count.reps', values[0]);
  return { key: 'exc.rec.repsList', params: { list: values.map((v) => String(Math.round(v))).join(' · ') } };
}

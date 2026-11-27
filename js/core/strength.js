// The strength workout model (2.0 F2; ARCHITECTURE §10 D34, PLAN §3.4, §2-A #27, #28, #32): items, blocks (kind
// warm-up / main / cool-down, format circuit / sets / intervals / superset — one expansion rule for all four), the
// limits, clamp-and-drop validation (never throws; a fresh object; unknown keys and __proto__ dropped; null when
// nothing valid is left), expandSteps() into the prep / work / rest / switch queue the engine plays, the estimate
// and the totals. Pure: no DOM, no clock (ids take `now`). Copy is never here: views turn ids into keys.
// S0 STUB: the final export names, shapes and limits; F2 writes the bodies and tests/strength-model.test.mjs.

/**
 * @typedef {{ kg: number, pair?: boolean } | { band: string } | { bandLevel: number } | null} ItemLoad
 *   null = body weight · { kg, pair } dumbbells or a kettlebell · { band: 'b2' } one of My equipment's bands ·
 *   { bandLevel: 3 } a band level (shared and library workouts)
 * @typedef {{
 *   ex: string,                 // catalogue id or 'cx-…'
 *   mode: 'reps'|'time',
 *   reps: number|null,          // 1–100
 *   sec: number|null,           // 5–600
 *   sets: number,               // 1–10 (Sets format); 1 in Circuit, Intervals and Superset
 *   restSec: number,            // 0–600: after each set (Sets) or before the next exercise (Circuit)
 *   load: ItemLoad,
 *   perSide: boolean,
 * }} StrengthItem
 * @typedef {{
 *   kind: 'warmup'|'main'|'cooldown',
 *   format: 'circuit'|'sets'|'intervals'|'superset',
 *   rounds: number,             // 1–20
 *   roundRestSec: number,       // 0–600
 *   items: StrengthItem[],      // 1–12
 * }} StrengthBlock
 * @typedef {{
 *   id: string,                 // own 'sw-' + base-36 time; library 'st-…'; STRENGTH_ID_RE
 *   name: string|null,          // own: 1–40 typed characters; library: null (t(`sw.${id}.name`) at display)
 *   note: string, lang: string,
 *   source: 'library'|'custom'|'shared'|'plan',
 *   intensity: 'easy'|'steady'|'hard',
 *   blocks: StrengthBlock[],    // an optional warm-up, 1–4 main, an optional cool-down
 *   exercises: object[],        // own exercises it uses, copied in (js/core/exercises.js OwnExercise)
 * }} StrengthWorkout
 * @typedef {{ reps: number|null, sec: number|null, kg: number|null, band: { level: number, colour: string }|null }} SetTarget
 * @typedef {{
 *   i: number, kind: 'prep'|'work'|'rest'|'switch',
 *   sec: number|null,           // timed phases (and rep sets under repSets 'auto'); null for an open rep set
 *   ex: string|null, mode: 'reps'|'time'|null, target: SetTarget|null,
 *   set: number, sets: number, round: number, rounds: number, side: null|'L'|'R',
 *   block: number, blockKind: 'warmup'|'main'|'cooldown', restKind: null|'set'|'next'|'round'|'block',
 *   leadInSec: number,          // the 3 s lead-in inside a timed work step not preceded by a rest of ≥ 5 s
 *   prev: object|null,          // "Last time" (strength-records.lastSets)
 *   last: boolean,
 * }} StrengthStep
 * @typedef {{ prepSec: number, autoNext: boolean, repSets: 'tap'|'auto' }} StepDefaults  settings.strength
 */

/** The limits of PLAN §2-A #28 (seconds where a time). */
export const STRENGTH_LIMITS = Object.freeze({
  mainBlocks: Object.freeze({ min: 1, max: 4 }),
  itemsPerBlock: 12,
  items: 40,
  sets: Object.freeze({ min: 1, max: 10 }),
  reps: Object.freeze({ min: 1, max: 100 }),
  sec: Object.freeze({ min: 5, max: 600 }),
  restSec: Object.freeze({ min: 0, max: 600 }),
  rounds: Object.freeze({ min: 1, max: 20 }),
  roundRestSec: Object.freeze({ min: 0, max: 600 }),
  blockRestSec: 15,           // between blocks
  switchSec: 5,               // a timed per-side set's "Switch sides"
  leadInSec: 3,
  workSteps: 300,
  totalSec: 10_800,           // ≤ 3 h
  nameLength: 40,
  noteLength: 200,
});

export const BLOCK_KINDS = Object.freeze(['warmup', 'main', 'cooldown']);
export const BLOCK_FORMATS = Object.freeze(['circuit', 'sets', 'intervals', 'superset']);
export const ITEM_MODES = Object.freeze(['reps', 'time']);
export const INTENSITIES = Object.freeze(['easy', 'steady', 'hard']);
export const WORKOUT_SOURCES = Object.freeze(['library', 'custom', 'shared', 'plan']);
/** Ids of workouts and exercises (PLAN §3.14). */
export const STRENGTH_ID_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;

/**
 * Validate one item. @param {unknown} raw @returns {StrengthItem|null}
 */
export function validateItem(raw) {
  void raw;
  return null;
}

/**
 * Validate one block (its items validated, ≤ 12 kept). @param {unknown} raw @returns {StrengthBlock|null}
 */
export function validateBlock(raw) {
  void raw;
  return null;
}

/**
 * Validate a strength workout: clamp and drop, never throw; null when no main block with an item is left.
 * @param {unknown} raw
 * @returns {StrengthWorkout|null}
 */
export function validateStrengthWorkout(raw) {
  void raw;
  return null;
}

/**
 * The queue the engine plays (PLAN §3.4 expansion rule): `prep` first, then per block, round, item, set (and side) a
 * `work` step and its rest; loads resolved against My equipment; `prev` fills "Last time".
 * @param {StrengthWorkout} workout
 * @param {{ equipment?: object|null, defaults?: Partial<StepDefaults>, prev?: Record<string, object[]> }} [opts]
 * @returns {StrengthStep[]}
 */
export function expandSteps(workout, { equipment = null, defaults = {}, prev = {} } = {}) {
  void workout; void equipment; void defaults; void prev;
  return [];
}

/**
 * The estimate in seconds (PLAN §3.4): get-ready + Σ work (reps × tempo, 3 s a rep when unknown, or seconds, per
 * side) + Σ rests + 5 s per timed side switch. Shown as whole minutes ("under 1 min" below 60 s).
 * @param {StrengthWorkout} workout
 * @param {{ defaults?: Partial<StepDefaults>, tempoOf?: (ex: string) => { down: number, up: number, hold: number }|null }} [opts]
 * @returns {number}
 */
export function estimateSec(workout, { defaults = {} } = {}) {
  void workout; void defaults;
  return 0;
}

/**
 * Totals of a workout as planned: exercises (distinct ids), work sets, planned work and rest seconds.
 * @param {StrengthWorkout} workout
 * @returns {{ exercises: number, sets: number, workSec: number, restSec: number }}
 */
export function workoutTotals(workout) {
  void workout;
  return { exercises: 0, sets: 0, workSec: 0, restSec: 0 };
}

/**
 * A new own-workout id: 'sw-' + base-36 of `now`, unique among `taken` (+1 ms until free).
 * @param {number} now epoch ms
 * @param {Iterable<string>} [taken]
 * @returns {string}
 */
export function newStrengthId(now, taken = []) {
  const used = new Set(taken);
  let t = Math.max(0, Math.floor(Number(now) || 0));
  while (used.has(`sw-${t.toString(36)}`)) t += 1;
  return `sw-${t.toString(36)}`;
}

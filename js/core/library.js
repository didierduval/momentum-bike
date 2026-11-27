// Your library (2.0 F2; ARCHITECTURE §10 D33, PLAN §3.3, §3.7): one kv record 'library' — own exercises and strength
// workouts (2.1), sessions (2.4), challenges (2.3) and My equipment — never in settings (an older app's mergeSettings
// would drop it). Validation never throws (caps 50 / 50 / 20 / 40; a newer `v` is kept untouched and read-only),
// merging is by id with the phone winning, and the equipment helpers pick the rider's nearest band or weight.
// Writes go through ctx.library.update(fn) in js/app.js (serialized read-modify-write, ≤ 512 KB, emits 'library').
// Pure: no DOM, no storage. S0 STUB: the final export names and shapes; F2 writes the bodies and tests/library.test.mjs.

/**
 * @typedef {{ id: string, level: number, colour: string, label: string }} Band   'b1'…'b8' / 'm1'…'m6'; level 1–5
 * @typedef {{
 *   kinds: string[],            // 2.0: what the one-time "What do you have at home?" chips said
 *   props: string[],            // mat, chair or bench, door anchor
 *   bands: Band[], minibands: Band[],   // 2.1: ≤ 8, ≤ 6
 *   dumbbells: number[], pairs: boolean,   // kg per dumbbell (0.5–50, 0.5 steps), ≤ 12 values
 *   kettlebells: number[],      // kg, 2–48, ≤ 8 values
 * }} Equipment
 * @typedef {{
 *   v: number, exercises: object[], workouts: object[], combos: object[], challenges: object[],
 *   equipment: Equipment, updatedAt: number|null, readOnly?: boolean,
 * }} Library
 * @typedef {{ get(): Library, update(fn: (lib: Library) => Library|void): Promise<Library> }} LibraryStore  ctx.library
 */

/** The schema this app writes. */
export const LIBRARY_VERSION = 1;

/** The kv key of the record. */
export const LIBRARY_KV = 'library';

/** Caps (D33) and the record's size limit. */
export const LIBRARY_LIMITS = Object.freeze({
  exercises: 50, workouts: 50, combos: 20, challenges: 40,
  bands: 8, minibands: 6, dumbbells: 12, kettlebells: 8,
  bytes: 512 * 1024,
});

/**
 * An empty library (created lazily at the first write).
 * @param {number|null} [now]
 * @returns {Library}
 */
export function emptyLibrary(now = null) {
  return {
    v: LIBRARY_VERSION, exercises: [], workouts: [], combos: [], challenges: [],
    equipment: emptyEquipment(), updatedAt: Number.isFinite(now) ? now : null,
  };
}

/**
 * Validate a stored or restored library: never throws; absent or garbage → empty; a newer `v` → kept as it is with
 * `readOnly: true` ("Your library was saved by a newer Momentum").
 * @param {unknown} raw
 * @returns {Library}
 */
export function validateLibrary(raw) {
  void raw;
  return emptyLibrary();
}

/**
 * Merge a backup's library into the phone's: by id, the phone's item wins; caps kept.
 * @param {Library} phone
 * @param {Library} incoming
 * @returns {Library}
 */
export function mergeLibrary(phone, incoming) {
  void incoming;
  return validateLibrary(phone);
}

/**
 * Validate My equipment. @param {unknown} raw @returns {Equipment}
 */
export function validateEquipment(raw) {
  void raw;
  return emptyEquipment();
}

/**
 * The rider's band nearest to a level (PLAN §3.3), or null (the exercise then runs as body weight with a note).
 * @param {Equipment|null} equipment
 * @param {number} level 1–5
 * @param {{ mini?: boolean }} [opts]
 * @returns {Band|null}
 */
export function nearestBand(equipment, level, { mini = false } = {}) {
  void equipment; void level; void mini;
  return null;
}

/**
 * The rider's weight nearest to a kg hint, or null.
 * @param {Equipment|null} equipment
 * @param {number} kg
 * @param {{ kind?: 'dumbbell'|'kettlebell' }} [opts]
 * @returns {number|null}
 */
export function nearestWeight(equipment, kg, { kind = 'dumbbell' } = {}) {
  void equipment; void kg; void kind;
  return null;
}

function emptyEquipment() {
  return { kinds: [], props: [], bands: [], minibands: [], dumbbells: [], pairs: true, kettlebells: [] };
}

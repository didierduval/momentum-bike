// The exercise catalogue (2.0 F1; ARCHITECTURE §10 D34, PLAN §3.2, §8.4): stable ids (frozen per release by
// tests/exercises.test.mjs), equipment, props, areas, pattern, default mode and dose, tempo, MET, easier and harder ids
// and the figure that draws each. Names, tips and voice forms are copy keys (`ex.<id>.name`, `.cue.1–3`, `.voice`,
// js/i18n/en.js block F1), never stored or shared as text. Pure data + lookups: no DOM, nothing built at import time.
// S0 STUB: the final export names and shapes; F1 fills the 2.0 block (20 exercises) and leaves an empty 2.1 block.

/**
 * @typedef {'none'|'band'|'miniband'|'dumbbell'|'kettlebell'} EquipKind
 * @typedef {{ sets: number, reps: number|null, sec: number|null, restSec: number, range?: [number, number] }} Dose
 * @typedef {{ down: number, up: number, hold: number }} Tempo  seconds per rep phase (figure cycle, estimate, auto sets)
 * @typedef {{
 *   id: string,                  // stable forever (records, PR keys, links, dictionaries)
 *   equip: EquipKind, equipAlt: EquipKind[],
 *   props: ('mat'|'chair'|'wall'|'door'|'bench'|'towel')[],
 *   area: string[],              // AREAS
 *   pattern: string,             // PATTERNS
 *   mode: 'reps'|'time', perSide: boolean,
 *   load: 'body'|'band'|'weight',
 *   dose: Dose, tempo: Tempo, met: number,
 *   easier: string|null, harder: string|null,   // ids (a later release's id is allowed; shown once present)
 *   fig: string, view: 'side'|'front',          // the figure (js/figure/poses*.js) and its projection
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

/** Every catalogue exercise, frozen: the 2.0 block (F1), then the 2.1 block. @type {readonly Exercise[]} */
export const CATALOGUE = Object.freeze([
  // ── 2.0 (F1) ──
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
 * @param {unknown} raw
 * @returns {OwnExercise|null}
 */
export function validateOwnExercise(raw) {
  void raw;
  return null;
}

/**
 * Exercises matching a search, case- and accent-blind in the UI language, sorted by name (Intl.Collator).
 * @param {string} query
 * @param {{ exercises?: readonly (Exercise|OwnExercise)[], nameOf?: (x: Exercise|OwnExercise) => string,
 *   locale?: string }} [opts] nameOf: the displayed name (t(`ex.${id}.name`) for a catalogue entry)
 * @returns {(Exercise|OwnExercise)[]}
 */
export function searchExercises(query, { exercises = CATALOGUE } = {}) {
  void query;
  return [...exercises];
}

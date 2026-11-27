// The ready-made strength workouts (2.0 F1, 2.1; ARCHITECTURE §10 D34, PLAN §3.5): `st-*` ids, built only from the
// catalogue (js/core/exercises.js), names and notes as copy keys (`sw.<id>.name` / `.note`, js/i18n/en.js block F1),
// each minute figure checked against strength.estimateSec. Pure data: no DOM, nothing built at import time.
// S0 STUB: the final export names; F1 fills the four of 2.0 (st-7min, st-full-body, st-core-10, st-band-upper — or the
// fourth the integrator picks after R3) and later the six of 2.1.

/** Every library workout (StrengthWorkout, source 'library', name null). @type {readonly object[]} */
export const STRENGTH_LIBRARY = Object.freeze([
  // ── 2.0 (F1) ──
  // ── 2.1 ──
]);

/**
 * The library workout of an id ('st-…'), or null.
 * @param {unknown} id
 * @returns {object|null} a StrengthWorkout (js/core/strength.js)
 */
export function strengthWorkoutById(id) {
  return STRENGTH_LIBRARY.find((w) => w.id === id) ?? null;
}

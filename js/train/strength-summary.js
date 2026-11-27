// The strength record's summary (2.0 F2; ARCHITECTURE §10 D38, PLAN §3.1, §2-A #30): derived from the sets, never
// typed in — elapsed, active (work + get-ready + switches + each rest up to its plan + 60 s), paused, work and rest
// seconds; done sets and reps; volume (pairs count twice; null without weights); calories (MET × weight × active
// hours, or Keytel from a strap, always "est."); load (session-RPE 100 × h × (RPE/10)² once rated, else estimated from
// the workout's intensity: loadSource 'est'); heart rate. `needsRepair()` spots a summary an older app's "Recalculate
// all rides" rewrote (js/data/strength-repair.js rebuilds it). Pure: no DOM, no clock.
// S0 STUB: the final export names and shapes; F2 writes the bodies and tests/strength-summary.test.mjs.

/**
 * @typedef {{
 *   elapsedSec: number, movingSec: number, pausedSec: number, workSec: number, restSec: number,
 *   sets: number, reps: number, volumeKg: number|null,
 *   kcal: number|null, avgHr: number|null, maxHr: number|null, hrCoverage: number|null, hrZoneSecs: number[]|null,
 *   load: number|null, loadSource: 'rpe'|'est'|null,
 *   weightKg: number|null, profileMaxHr: number|null, distanceM: null,
 * }} StrengthSummary  `summary` of a strength record (movingSec = ACTIVE time, workSec = work steps only)
 */

/**
 * The summary of a finished (or restored) workout.
 * @param {{ startedAt: number, endedAt: number, pausedSec?: number, workout: object, steps?: object[],
 *   sets: object[], hr?: { t: number[], hr: number[] }|null }} run the engine's result (strength-run.js finish())
 * @param {{ profile?: object|null, rpe?: number|null, metOf?: (ex: string) => number|null }} [opts]
 * @returns {StrengthSummary}
 */
export function summarizeStrength(run, { profile = null, rpe = null } = {}) {
  void run; void profile; void rpe;
  return {
    elapsedSec: 0, movingSec: 0, pausedSec: 0, workSec: 0, restSec: 0, sets: 0, reps: 0, volumeKg: null,
    kcal: null, avgHr: null, maxHr: null, hrCoverage: null, hrZoneSecs: null, load: null, loadSource: null,
    weightKg: null, profileMaxHr: null, distanceM: null,
  };
}

/**
 * Calories from a MET value: MET × weight (kg) × hours (the 2011 Compendium's rule).
 * @param {number} met @param {number} weightKg @param {number} sec
 * @returns {number|null}
 */
export function metKcal(met, weightKg, sec) {
  void met; void weightKg; void sec;
  return null;
}

/**
 * Calories from heart rate (Keytel et al. 2005), needing age and sex; null without them.
 * @param {{ avgHr: number, weightKg: number, age: number|null, sex: 'male'|'female'|null, sec: number }} input
 * @returns {number|null}
 */
export function keytelKcal(input) {
  void input;
  return null;
}

/**
 * Whether a strength record's summary was rewritten by an older app (its sets disagree with it).
 * @param {object} record
 * @returns {boolean}
 */
export function needsRepair(record) {
  void record;
  return false;
}

// Exercise personal bests and "last time" (2.0 F2; ARCHITECTURE §10 D38, PLAN §2-A #33, §3.1): PR keys
// 'ex:<exerciseId>:<reps|hold|kg|band>' — reps (most in one set, at the same or a heavier weight / the same or a
// stronger band), hold (longest timed set), kg (heaviest for ≥ 1 rep), band (strongest band at its target); strictly
// greater, ties keep the earlier, demo and away sets never. Achievements are attached at save; lastSets() gives the
// player, the editor and the summary their "Last time". Pure: no DOM, no clock.
// S0 STUB: the final export names and shapes; F2 writes the bodies and tests/strength-records.test.mjs.

/** PR measures, in celebration order. */
export const PR_MEASURES = Object.freeze(['reps', 'hold', 'kg', 'band']);

/**
 * A PR key. @param {string} exerciseId @param {'reps'|'hold'|'kg'|'band'} measure @returns {string}
 */
export function prKey(exerciseId, measure) {
  return `ex:${exerciseId}:${measure}`;
}

/**
 * The parts of a PR key, or null when it is not one.
 * @param {unknown} key
 * @returns {{ ex: string, measure: string }|null}
 */
export function parsePrKey(key) {
  const m = typeof key === 'string' ? /^ex:([a-z0-9][a-z0-9-]{0,39}):(reps|hold|kg|band)$/.exec(key) : null;
  return m ? { ex: m[1], measure: m[2] } : null;
}

/**
 * The exercise PRs a new strength record sets against the earlier ones: `{ type: 'pr', key, value, prev }` each.
 * (The `week` and `streak` achievements come from js/ride/insights.js, counted as PLAN §3.10 says.)
 * @param {object} record
 * @param {object[]} earlier
 * @returns {{ type: 'pr', key: string, value: number, prev: number|null }[]}
 */
export function strengthAchievements(record, earlier) {
  void record; void earlier;
  return [];
}

/**
 * "Last time": for each exercise id, the done sets of the newest earlier counted strength record that has it.
 * @param {object[]} records
 * @param {Iterable<string>} exerciseIds
 * @param {{ before?: number }} [opts] only records started before this (epoch ms)
 * @returns {Record<string, object[]>}
 */
export function lastSets(records, exerciseIds, { before = Infinity } = {}) {
  void records; void exerciseIds; void before;
  return {};
}

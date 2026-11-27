// Strength days (2.1 H7; ARCHITECTURE §10 D38, PLAN §2-A #31, §3.10, §4.8, UX_SPEC §7.38): the strength-days goal
// (settings.goals.strengthDays, 0–7, default 2, 0 = off) and the week it counts in. A **strength day** is a local day
// with ≥ 3 done sets of strength exercises — patterns other than stretch and cardio, so a 7-minute circuit or a Tabata
// counts and a stretch routine does not (WHO's advice is muscle-strengthening) — summed over the day's non-demo
// strength records (js/core/activity.js strengthDayKeys holds the rule's numbers). The week runs Monday to Sunday,
// local. Read by the week card's line (js/ui/home-cards.js), the Progress goal card's (js/ui/views/progress.js), the
// summary's STRENGTH GOAL header (js/ui/views/strength-detail.js) and Settings › Goals (2.1 H6: the row shows only once
// a strength workout exists). Pure: no DOM, no clock (`now` is passed in), no copy.
// S0 STUB: the final export names and shapes; H7 writes the bodies and tests/strength-week.test.mjs.

import { COUNTING, NON_STRENGTH_PATTERNS } from '../core/activity.js';

/** The strength-day rule (PLAN §2-A #31): at least `minSets` done sets of patterns other than `notPatterns`. */
export const STRENGTH_DAY_RULE = Object.freeze({
  minSets: COUNTING.strengthDaySets,
  notPatterns: NON_STRENGTH_PATTERNS,
});

/**
 * @typedef {(exerciseId: string, record: object) => string|null} PatternOf  an exercise's pattern (a catalogue id,
 *   or one of your own exercises copied into the record's workout); activity.patternOf by default
 * @typedef {{ days: number, goal: number, met: boolean, dayKeys: string[] }} StrengthWeek  the week holding `now`:
 *   its strength days (dayKeys 'YYYY-MM-DD', for the day strip's marks), the goal, whether it is met
 */

/**
 * The strength-day rule on one local day: whether that day's records make it a strength day.
 * @param {readonly object[]} records the records of one local day (any kinds; only non-demo strength records count)
 * @param {{ patternOf?: PatternOf }} [opts]
 * @returns {boolean}
 */
export function isStrengthDay(records, { patternOf } = {}) {
  void records; void patternOf;
  return false;
}

/**
 * The strength days of the week holding `now` (Monday to Sunday, local).
 * @param {readonly object[]} records every record (the history; records started after `now` are left out)
 * @param {{ now: number, goal?: number, patternOf?: PatternOf }} opts goal: settings.goals.strengthDays
 * @returns {StrengthWeek}
 */
export function strengthDaysThisWeek(records, { now, goal = 2, patternOf } = {}) {
  void records; void now; void patternOf;
  return { days: 0, goal: Number.isInteger(goal) ? goal : 2, met: false, dayKeys: [] };
}

/**
 * Whether the strength-days goal shows (D38) on the week card, in Progress and in the summary: a goal above 0 and at
 * least one strength workout on this phone (not a demo) — a rider who never does strength sees nothing new. (Settings
 * › Goals' Strength days row is another rule: it shows once a strength workout exists whatever the goal, since its
 * Off must stay reachable — PLAN §5.)
 * @param {readonly object[]} records
 * @param {number} goal settings.goals.strengthDays
 * @returns {boolean}
 */
export function strengthGoalShown(records, goal) {
  void records; void goal;
  return false;
}

/**
 * Whether `record` is the workout that reached the week's goal (the summary's STRENGTH GOAL header, "2 of 2 days"):
 * the week had fewer strength days without it and has `goal` with it. Null when it did not.
 * @param {readonly object[]} records every record, `record` included
 * @param {object} record the strength record just saved
 * @param {{ goal?: number, patternOf?: PatternOf }} [opts]
 * @returns {StrengthWeek|null}
 */
export function reachedStrengthGoal(records, record, { goal = 2, patternOf } = {}) {
  void records; void record; void goal; void patternOf;
  return null;
}

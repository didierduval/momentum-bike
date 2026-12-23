// Strength days (2.1 H7; ARCHITECTURE §10 D38, PLAN §2-A #31, §3.10, §4.8, UX_SPEC §7.38, §9.25.1): the strength-days
// goal (settings.goals.strengthDays, 0–7, default 2, 0 = off) and the week it counts in. A **strength day** is a local
// day with ≥ 3 done sets of strength exercises — patterns other than stretch and cardio, so a 7-minute circuit or a
// Tabata counts and a stretch routine does not (WHO's advice is muscle-strengthening) — summed over the day's non-demo
// strength records (js/core/activity.js strengthDayKeys holds the rule and its numbers; this module never counts sets
// itself). The week is the ride week: Monday to Sunday, local time (insights.isoWeekStart, as the weekly ring). Read by
// the week card's line (js/ui/views/ride-home.js weekModel), the Progress goal card's (js/ui/views/progress.js), the
// summary's STRENGTH GOAL header and its card in the achievements strip (js/ui/views/strength-detail.js) and Settings ›
// Goals (2.1 H6: that row shows once a strength workout exists, whatever the goal). Pure: no DOM, no clock (`now` is
// passed in), no copy.

import { COUNTING, NON_STRENGTH_PATTERNS, counted, dayKeyOf, handSport, isStrength, strengthDayKeys } from '../core/activity.js';
import { DEFAULT_SETTINGS, LIMITS } from '../core/settings.js';
import { isoWeekStart } from '../ride/metrics.js';

/** The strength-day rule (PLAN §2-A #31): at least `minSets` done sets of patterns other than `notPatterns`. */
export const STRENGTH_DAY_RULE = Object.freeze({
  minSets: COUNTING.strengthDaySets,
  notPatterns: NON_STRENGTH_PATTERNS,
});

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const DEFAULT_GOAL = DEFAULT_SETTINGS.goals.strengthDays;

/**
 * The goal as Settings keeps it (js/core/settings.js): a whole number of days 0–7 (a number is rounded; 0 = off),
 * anything else the default 2.
 * @param {unknown} goal
 * @returns {number}
 */
function goalOf(goal) {
  if (!isNum(goal)) return DEFAULT_GOAL;
  const n = Math.round(goal);
  return n >= LIMITS.strengthDays.min && n <= LIMITS.strengthDays.max ? n : DEFAULT_GOAL;
}

/**
 * The week holding `now`: Monday 00:00 to the next Monday 00:00, local (DST-safe: calendar days, never 7 × 24 h), and
 * its seven day keys ('YYYY-MM-DD'), Monday first; null without a time.
 * @param {number} now
 * @returns {{ from: number, to: number, keys: string[] }|null}
 */
function weekOf(now) {
  const monday = isNum(now) ? isoWeekStart(now) : null;
  if (monday === null) return null;
  const d = new Date(monday);
  const day = (i) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + i).getTime();
  return { from: monday, to: day(7), keys: Array.from({ length: 7 }, (_, i) => dayKeyOf(day(i))) };
}

/** activity.strengthDayKeys' options: its own patternOf unless one is given. */
const dayOpts = (now, patternOf) => (typeof patternOf === 'function' ? { now, patternOf } : { now });

/**
 * @typedef {(exerciseId: string, record: object) => string|null} PatternOf  an exercise's pattern (a catalogue id,
 *   or one of your own exercises copied into the record's workout); activity.patternOf by default
 * @typedef {{ days: number, goal: number, met: boolean, dayKeys: string[] }} StrengthWeek  the week holding `now`:
 *   its strength days (dayKeys 'YYYY-MM-DD', Monday first, for the day strip's marks), the goal, whether it is met
 *   (never with the goal off)
 */

/**
 * The strength-day rule on one local day: whether that day's records make it a strength day.
 * @param {readonly object[]} records the records of one local day (any kinds; only non-demo strength records count)
 * @param {{ patternOf?: PatternOf }} [opts]
 * @returns {boolean}
 */
export function isStrengthDay(records, { patternOf } = {}) {
  return strengthDayKeys(records, dayOpts(Infinity, patternOf)).size > 0;
}

/**
 * The strength days of the week holding `now` (Monday to Sunday, local).
 * @param {readonly object[]} records every record (the history; records started after `now` are left out)
 * @param {{ now: number, goal?: number, patternOf?: PatternOf }} opts goal: settings.goals.strengthDays
 * @returns {StrengthWeek}
 */
export function strengthDaysThisWeek(records, { now, goal = DEFAULT_GOAL, patternOf } = {}) {
  const g = goalOf(goal);
  const week = weekOf(now);
  if (!week) return { days: 0, goal: g, met: false, dayKeys: [] };
  // only the week's records go through the rule (a long history is not walked set by set)
  const inWeek = (Array.isArray(records) ? records : [])
    .filter((r) => isNum(r?.startedAt) && r.startedAt >= week.from && r.startedAt < week.to);
  const strong = strengthDayKeys(inWeek, dayOpts(now, patternOf));
  const dayKeys = week.keys.filter((key) => strong.has(key));
  return { days: dayKeys.length, goal: g, met: g > 0 && dayKeys.length >= g, dayKeys };
}

/**
 * Whether the strength-days goal shows (D38) on the week card, in Progress and in the summary: a goal above 0 and at
 * least one strength workout on this phone (not a demo) — a rider who never does strength sees nothing new. (Settings
 * › Goals' Strength days row is another rule: it shows once a strength workout exists whatever the goal, since its
 * Off must stay reachable — PLAN §5.) 4.19.0 (D84): strength added by hand shows it as well, however short, as a
 * workout of one set does: who adds strength does strength, and a strength day by hand would count unseen without it.
 * @param {readonly object[]} records
 * @param {number} goal settings.goals.strengthDays
 * @returns {boolean}
 */
export function strengthGoalShown(records, goal) {
  return goalOf(goal) > 0 && Array.isArray(records)
    && records.some((r) => counted(r) && (isStrength(r) || handSport(r) === 'strength'));
}

/**
 * Whether `record` is the workout that reached the week's goal (the summary's STRENGTH GOAL header, "2 of 2 days"):
 * the week had fewer strength days without it and has `goal` with it. Null when it did not.
 * The week is the record's own, counted as it stood when the record started — the records started before it (a tie
 * on the start goes to the smaller id) and the record itself, as passed (a copy of it in `records`, the same id, is
 * left out: the set editor's changes count) — so the header comes once a week, on the workout that made it, and
 * opening that summary again later says the same. A demo, another kind or the goal off: null.
 * @param {readonly object[]} records every record, `record` included
 * @param {object} record the strength record just saved
 * @param {{ goal?: number, patternOf?: PatternOf }} [opts]
 * @returns {StrengthWeek|null}
 */
export function reachedStrengthGoal(records, record, { goal = DEFAULT_GOAL, patternOf } = {}) {
  const g = goalOf(goal);
  if (g === 0 || !counted(record) || !isStrength(record)) return null;
  const at = record.startedAt;
  const id = typeof record.id === 'string' ? record.id : null;
  const before = (Array.isArray(records) ? records : []).filter((r) => r !== record && counted(r)
    && !(id !== null && r.id === id)
    && (r.startedAt < at || (r.startedAt === at && id !== null && typeof r.id === 'string' && r.id < id)));
  const opts = { now: at, goal: g, patternOf };
  const without = strengthDaysThisWeek(before, opts);
  const withIt = strengthDaysThisWeek([...before, record], opts);
  return withIt.met && !without.met ? withIt : null;
}

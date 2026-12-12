// A week of health at a glance (4.0, ARCHITECTURE §10 D61): for each tracker the rider used that week, its seven days —
// reached, partly, nothing, not due, still ahead — for the Progress page's card (js/ui/health-week.js), so habits that
// go together can be seen together. Food counts the days logged: a day with more calories than the goal is no failure.
// Pure: no DOM, no storage, no clock.

import { dayKey, keyParts, ofDay, shiftDay } from './day.js';
import { fastHours } from './fasting.js';
import { dosesOn } from './supplements.js';
import { totalMl, waterGoal } from './water.js';

/** The rows, in the order of Today's tiles; ids of js/core/feature-map.js. */
export const HEALTH_WEEK_ROWS = Object.freeze(['food', 'water', 'fasting', 'supplements', 'weight']);

/** The Monday of a day's week. @param {string} key 'YYYY-MM-DD' @returns {string|null} */
export function mondayOf(key) {
  const p = keyParts(key);
  return p ? shiftDay(key, -((new Date(p[0], p[1] - 1, p[2]).getDay() + 6) % 7)) : null;
}

/** What a day of each tracker says: 'met', 'some' (started, not reached), 'none' or 'off' (nothing due). */
const DAY_STATE = Object.freeze({
  food: (key, { logs }) => (ofDay(logs.food, key).length ? 'met' : 'none'),
  water(key, { logs, settings }) {
    const ml = totalMl(ofDay(logs.water, key));
    return ml >= waterGoal(settings) ? 'met' : ml > 0 ? 'some' : 'none';
  },
  // a fast belongs to the day it ended
  fasting(key, { logs, now }) {
    const ended = (logs.fasts ?? []).filter((f) => f.end !== null && dayKey(f.end) === key);
    if (!ended.length) return 'none';
    return ended.some((f) => fastHours(f, now) >= f.goalH) ? 'met' : 'some';
  },
  // a supplement counts from the day it was added to the list
  supplements(key, { logs }) {
    const due = dosesOn((logs.supplements ?? []).filter((s) => dayKey(s.at) <= key), logs.doses, key);
    if (!due.length) return 'off';
    const taken = due.filter((x) => x.dose && !x.dose.skipped).length;
    return taken === due.length ? 'met' : taken > 0 ? 'some' : 'none';
  },
  weight: (key, { weights }) => (ofDay(weights, key).length ? 'met' : 'none'),
});

/**
 * One week's rows: only the trackers with something in it.
 * @param {{ settings: object, logs: Record<string, object[]>, weights: object[], week: string, now: number }} o
 *   logs: water, food, fasts, supplements, doses (entries); week: the key of its Monday
 * @returns {{ id: string, days: { key: string, state: 'met'|'some'|'none'|'off'|'ahead' }[], met: number, of: number }[]}
 *   of: the days that count so far (not ahead, something due)
 */
export function healthWeek(o) {
  const today = dayKey(o.now);
  const keys = Array.from({ length: 7 }, (_, i) => shiftDay(o.week, i));
  const env = { ...o, logs: o.logs ?? {}, weights: o.weights ?? [] };
  return HEALTH_WEEK_ROWS.map((id) => {
    const days = keys.map((key) => ({ key, state: key > today ? 'ahead' : DAY_STATE[id](key, env) }));
    return { id, days, met: days.filter((d) => d.state === 'met').length,
      of: days.filter((d) => d.state !== 'ahead' && d.state !== 'off').length };
  }).filter((r) => r.days.some((d) => d.state === 'met' || d.state === 'some'));
}

/** The Monday of the first week with an entry (the card goes back to it), or null without any. */
export function firstHealthWeek({ logs = {}, weights = [] }) {
  const first = [logs.food, logs.water, logs.fasts, logs.doses, weights].map((list) => list?.[0]?.at)
    .filter((at) => typeof at === 'number');
  return first.length ? mondayOf(dayKey(Math.min(...first))) : null;
}

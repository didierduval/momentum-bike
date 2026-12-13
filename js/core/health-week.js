// A week of health at a glance (4.0, ARCHITECTURE §10 D61): for each tracker the rider used that week, its seven days —
// reached, partly, nothing, not due, still ahead — for the Progress page's card (js/ui/health-week.js), so habits that
// go together can be seen together. Food counts the days logged: a day with more calories than the goal is no failure.
// Pure: no DOM, no storage, no clock.

import { dayKey, keyParts, ofDay, shiftDay } from './day.js';
import { fastsByDay, plannedDay } from './fasting.js';
import { countDay, dosesOn } from './supplements.js';
import { goalReached, totalMl, waterGoal, workoutSecByDay } from './water.js';

/** The rows, in the order of Today's tiles; ids of js/core/feature-map.js. */
export const HEALTH_WEEK_ROWS = Object.freeze(['food', 'water', 'fasting', 'supplements', 'weight']);

/** The Monday of a day's week. @param {string} key 'YYYY-MM-DD' @returns {string|null} */
export function mondayOf(key) {
  const p = keyParts(key);
  return p ? shiftDay(key, -((new Date(p[0], p[1] - 1, p[2]).getDay() + 6) % 7)) : null;
}

/** What a day of each tracker says: 'met', 'some' (started, not reached), 'none' or 'off' (nothing due); as on its page. */
const DAY_STATE = Object.freeze({
  food: (key, { logs }) => (ofDay(logs.food, key).length ? 'met' : 'none'),
  water(key, { logs, settings, now, secs }) {
    const ml = totalMl(ofDay(logs.water, key));
    return ml <= 0 ? 'none' : goalReached(ml, waterGoal(settings, { now, sec: secs.get(key) ?? 0 })) ? 'met' : 'some';
  },
  // a fast belongs to the day it ends on; a day without an eating window has none due
  fasting(key, { fasts, settings }) {
    const day = fasts.get(key);
    if (day) return day.met ? 'met' : 'some';
    return plannedDay(settings.health.fasting, key) ? 'none' : 'off';
  },
  // the day a supplement was added counts only what was answered: its morning may have been over
  supplements(key, { logs }) {
    const { due, taken } = countDay(dosesOn(logs.supplements, logs.doses, key).filter((x) => x.dose || key !== dayKey(x.sup.at)));
    return !due ? 'off' : taken === due ? 'met' : taken > 0 ? 'some' : 'none';
  },
  weight: (key, { weights }) => (ofDay(weights, key).length ? 'met' : 'none'),
});

/**
 * One week's rows: only the trackers with something in it.
 * @param {{ settings: object, logs: Record<string, object[]>, weights: object[], records?: object[], week: string, now: number }} o
 *   logs: water, food, fasts, supplements, doses (entries); records: the workouts (they raise a day's water goal); week: the
 *   key of its Monday
 * @returns {{ id: string, days: { key: string, state: 'met'|'some'|'none'|'off'|'ahead' }[], met: number, of: number }[]}
 *   of: the days that count so far (not ahead, something due)
 */
export function healthWeek(o) {
  const today = dayKey(o.now);
  const keys = Array.from({ length: 7 }, (_, i) => shiftDay(o.week, i));
  const logs = o.logs ?? {};
  const env = { ...o, logs, weights: o.weights ?? [], secs: workoutSecByDay(o.records), fasts: fastsByDay(logs.fasts ?? [], o.now) };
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

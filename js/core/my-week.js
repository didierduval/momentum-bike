// My week and Up next (2.4; PLAN §1.5 "Added 3 Dec 2026" and H3, UX_SPEC §7.46, §9.35, CONTRACT_CHANGES §1.8): the
// rider's own week — for each weekday nothing, a strength workout (built-in or his own), a ride goal or a bike workout
// (settings.goals.week, validated by settings.validateWeek) — and the one thing the Up next card shows: today's item
// while it is not done, else the next planned day ("Thursday: Legs"), else one gentle suggestion (no strength workout
// yet this week by Thursday → Core 10), else an invitation to plan the week. A missed day moves nothing; a workout
// deleted later just drops out (the lookups no longer find it); without the bike (settings.activities.bike false) the
// ride and bike-workout days drop out too. "Done" means a matching activity saved today. Days are local calendar days,
// Monday first, as the week card's. Pure: no DOM, no storage, no clock (`now` is passed in), no copy.

import { counted, dayKeyOf, isCountedWorkout, isRide, strengthDayKeys } from './activity.js';
import { workoutSec } from './workouts.js';

/** The suggestion when the week is empty and no strength workout has been done by Thursday. */
export const SUGGESTION_ID = 'st-core-10';

/** Monday 0 … Sunday 6: the suggestion comes from Thursday on. */
export const SUGGEST_FROM_DAY = 3;

/** The ride goals the My week sheet offers, in minutes. */
export const RIDE_MINUTES = Object.freeze([20, 30, 45, 60]);

/** A ride or a bike workout is done at 90 % of its time (as a plan's ride, PLAN_RULES.donePct). */
export const DONE_PCT = 0.9;

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/**
 * The weekday of a time, local, Monday 0 … Sunday 6; null without a time.
 * @param {number} ms
 * @returns {number|null}
 */
export function weekdayOf(ms) {
  return isNum(ms) ? (new Date(ms).getDay() + 6) % 7 : null;
}

/**
 * Local Monday 00:00 of the week holding `ms` (calendar days: DST-safe).
 * @param {number} ms
 * @returns {number|null}
 */
export function mondayOf(ms) {
  if (!isNum(ms)) return null;
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - weekdayOf(ms)).getTime();
}

/**
 * @typedef {{ type: 'strength'|'bike', id: string }|{ type: 'ride', sec: number }} WeekItem
 * @typedef {{
 *   strength?: (id: string) => object|null,   // a strength workout by id: the built-in ones and your own
 *   bike?: (id: string) => object|null,       // a bike workout by id: the library's and your own
 *   bikeOn?: boolean,                         // settings.activities.bike !== false
 * }} Lookups
 * @typedef {WeekItem & { workout: object|null }} LiveItem  an item that still stands, with its workout (null for a ride)
 */

/**
 * One planned day as it stands now: null when nothing is planned, its workout is gone, or it needs the bike and the
 * rider has none.
 * @param {WeekItem|null} item
 * @param {Lookups} lookups
 * @returns {LiveItem|null}
 */
export function liveItem(item, { strength, bike, bikeOn = true } = {}) {
  if (!item || typeof item !== 'object') return null;
  if (item.type === 'strength') {
    const w = typeof strength === 'function' ? strength(item.id) : null;
    return w ? { type: 'strength', id: item.id, workout: w } : null;
  }
  if (!bikeOn) return null;
  if (item.type === 'ride') return isNum(item.sec) && item.sec > 0 ? { type: 'ride', sec: item.sec, workout: null } : null;
  if (item.type === 'bike') {
    const w = typeof bike === 'function' ? bike(item.id) : null;
    return w ? { type: 'bike', id: item.id, workout: w } : null;
  }
  return null;
}

/**
 * The week as it stands: seven days, Monday first, each a LiveItem or null.
 * @param {unknown} week settings.goals.week
 * @param {Lookups} lookups
 * @returns {(LiveItem|null)[]}
 */
export function liveWeek(week, lookups) {
  const src = Array.isArray(week) ? week : [];
  return Array.from({ length: 7 }, (_, i) => liveItem(src[i] ?? null, lookups));
}

/** Whether the week has anything planned that still stands. */
export function weekPlanned(week, lookups) {
  return liveWeek(week, lookups).some(Boolean);
}

/**
 * Whether a planned item was done on the local day of `now`: a strength workout by a counted workout of that id
 * (≥ 3 done sets, not a demo); a ride goal by rides adding up to 90 % of its time; a bike workout by a ride with that
 * workout as its goal and 90 % of its time ridden. Records started after `now` are left out.
 * @param {LiveItem|null} item
 * @param {readonly object[]} records every record (rides and workouts)
 * @param {number} now
 * @returns {boolean}
 */
export function itemDone(item, records, now) {
  if (!item || !isNum(now)) return false;
  const day = dayKeyOf(now);
  const today = (Array.isArray(records) ? records : [])
    .filter((r) => counted(r) && r.startedAt <= now && dayKeyOf(r.startedAt) === day);
  const moving = (r) => (isNum(r.summary?.movingSec) && r.summary.movingSec > 0 ? r.summary.movingSec : 0);
  if (item.type === 'strength') {
    return today.some((r) => isCountedWorkout(r) && r.strength?.workout?.id === item.id);
  }
  if (item.type === 'ride') {
    const sec = today.filter(isRide).reduce((sum, r) => sum + moving(r), 0);
    return sec + 1e-6 >= item.sec * DONE_PCT;
  }
  if (item.type === 'bike') {
    return today.some((r) => {
      if (!isRide(r) || r.goal?.type !== 'workout' || r.goal.workout?.id !== item.id) return false;
      const total = workoutSec(r.goal.workout);
      return !(total > 0) || moving(r) + 1e-6 >= total * DONE_PCT;
    });
  }
  return false;
}

/**
 * Whether the week holding `now` has a strength day so far (activity.strengthDayKeys: ≥ 3 done sets of strength
 * exercises on one local day).
 * @param {readonly object[]} records
 * @param {number} now
 * @param {{ patternOf?: Function }} [opts]
 * @returns {boolean}
 */
export function strengthThisWeek(records, now, { patternOf } = {}) {
  const from = mondayOf(now);
  if (from === null) return false;
  const inWeek = (Array.isArray(records) ? records : []).filter((r) => isNum(r?.startedAt) && r.startedAt >= from);
  return strengthDayKeys(inWeek, patternOf ? { now, patternOf } : { now }).size > 0;
}

/**
 * @typedef {{ kind: 'today', day: number, item: LiveItem }
 *   | { kind: 'next', day: number, ahead: number, item: LiveItem, doneToday: boolean }
 *   | { kind: 'suggest', day: number, item: LiveItem }
 *   | { kind: 'plan', day: number }
 *   | { kind: 'none' }} UpNext  day: the weekday shown (Monday 0); ahead: days from today (1–7)
 */

/**
 * What Up next shows (UX §7.46): today's planned item while it is not done; else the next planned day, up to the same
 * weekday next week (`doneToday` when today's item is done); with nothing planned, Core 10 from Thursday on when the
 * week has no strength day yet (and Core 10 is there to start); else 'plan' (an invitation to plan the week).
 * @param {{ week: unknown, records: readonly object[], now: number, lookups: Lookups, patternOf?: Function }} input
 * @returns {UpNext}
 */
export function upNext({ week, records, now, lookups = {}, patternOf } = {}) {
  const day = weekdayOf(now);
  if (day === null) return { kind: 'none' };
  const live = liveWeek(week, lookups);
  const today = live[day];
  const doneToday = !!today && itemDone(today, records, now);
  if (today && !doneToday) return { kind: 'today', day, item: today };
  for (let ahead = 1; ahead <= 7; ahead += 1) {
    const d = (day + ahead) % 7;
    if (live[d]) return { kind: 'next', day: d, ahead, item: live[d], doneToday };
  }
  if (day >= SUGGEST_FROM_DAY && !strengthThisWeek(records, now, { patternOf })) {
    const item = liveItem({ type: 'strength', id: SUGGESTION_ID }, lookups);
    if (item) return { kind: 'suggest', day, item };
  }
  return { kind: 'plan', day };
}

/**
 * The week with one day changed (a new array; `item` null clears the day).
 * @param {unknown} week settings.goals.week
 * @param {number} day Monday 0 … Sunday 6
 * @param {WeekItem|null} item
 * @returns {(WeekItem|null)[]}
 */
export function withDay(week, day, item) {
  const src = Array.isArray(week) ? week : [];
  return Array.from({ length: 7 }, (_, i) => (i === day ? item ?? null : src[i] ?? null));
}

/**
 * A week item as one string (the sheet's select values): 's:<id>', 'b:<id>', 'r:<sec>'; '' for nothing.
 * @param {WeekItem|null} item
 * @returns {string}
 */
export function itemValue(item) {
  if (!item || typeof item !== 'object') return '';
  if (item.type === 'strength') return `s:${item.id}`;
  if (item.type === 'bike') return `b:${item.id}`;
  if (item.type === 'ride' && isNum(item.sec)) return `r:${item.sec}`;
  return '';
}

/**
 * The item of a select value (itemValue's inverse); null for '' or anything else.
 * @param {string} value
 * @returns {WeekItem|null}
 */
export function itemOfValue(value) {
  const m = /^([sbr]):(.+)$/.exec(typeof value === 'string' ? value : '');
  if (!m) return null;
  if (m[1] === 's') return { type: 'strength', id: m[2] };
  if (m[1] === 'b') return { type: 'bike', id: m[2] };
  const sec = Number(m[2]);
  return Number.isInteger(sec) && sec > 0 ? { type: 'ride', sec } : null;
}

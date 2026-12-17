// Year in review (1.4, UX §7.31, ARCHITECTURE §10 D27) — pure, no DOM, no copy: one calendar year of non-demo rides
// in local time — rides, distance, moving time and kcal, the twelve months, the best month, the longest ride and the
// longest ride streak inside the year — plus the years that have rides and the year the Progress card shows. The sums
// are Progress's own: rideTotals() (the Totals table's "This year" column) and records() (Records' Longest ride and
// the §7.14 ride-streak rule, days with ≥ 10 min moving). A ride belongs to the year, the month and the day it
// started in. js/ui/views/year.js writes the words.
// 2.0 (PLAN §3.10, UX §7.38): time and calories count every kind of record (a workout's active time), the longest
// streak follows the day streak (workouts' work time and counted workouts keep a day); the ride count, distance, the
// best month and the longest ride count rides only.
// 4.17.0: every counted activity gives a year its review, a walk or a workout as much as a ride (until then only a ride).
// 2.7.0 (D27, UX §7.50): yearStrength() — the year's counted workouts, sets, reps, weight lifted and longest hold, by
// the strength badges' rules (badges.strengthMeasures), for a Strength card on the page.

import { counted as countedRecord, isRide } from '../core/activity.js';
import { isDemoRide, localDayKey, records, rideTotals } from './metrics.js';
import { strengthMeasures } from './badges.js';   // 2.7.0 the year's strength card (D27, UX §7.50)

/** Years a review can cover: epoch-ms dates (new Date(y, …) would read 0–99 as 1900–1999, so those are refused). */
export const YEAR_RANGE = Object.freeze({ min: 1970, max: 9999 });

/** During this month (0 = January) the Progress card shows last year "in review" when it has rides (UX §7.31). */
export const REVIEW_MONTH = 0;

/** Best month: distances within the same 10 m tie (Records compare Farthest ride so), then whole moving seconds. */
export const TIE_METRES = 10;

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const posNum = (v) => (isNum(v) && v > 0 ? v : null);

/** Local midnight `n` calendar days after the day of `ms` (DST-safe: calendar steps, never 86 400 s). */
function addDays(ms, n) {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n).getTime();
}

/** 'YYYY-MM-DD' → local midnight (epoch ms), or null. */
function keyToMs(key) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key ?? ''));
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime() : null;
}

/**
 * True for a whole year the review can cover (YEAR_RANGE).
 * @param {unknown} year
 * @returns {year is number}
 */
export function isReviewYear(year) {
  return Number.isInteger(year) && year >= YEAR_RANGE.min && year <= YEAR_RANGE.max;
}

/**
 * The year as [from, to): local midnight of 1 January and of 1 January of the next year (epoch ms). A ride started
 * on 31 December at 23:59 is in it; one started on 1 January at 00:00 is in the next.
 * @param {number} year
 * @returns {{ from: number, to: number } | null} null for anything but a review year
 */
export function yearBounds(year) {
  if (!isReviewYear(year)) return null;
  return { from: new Date(year, 0, 1).getTime(), to: new Date(year + 1, 0, 1).getTime() };
}

/**
 * Local calendar year of an epoch-ms time.
 * @param {number|null} ms
 * @returns {number|null}
 */
export function yearOf(ms) {
  if (!isNum(ms)) return null;
  const y = new Date(ms).getFullYear();
  return Number.isNaN(y) ? null : y;
}

/** Whether the year has ended at `now` (its title turns from "so far" to "in review" on 1 January). */
export function yearIsOver(year, now = Date.now()) {
  const b = yearBounds(year);
  return !!b && isNum(now) && now >= b.to;
}

/** Non-demo records of every kind with a start time, oldest first (UX §7.16; the review picks per number). */
function counted(rides) {
  return (Array.isArray(rides) ? rides : [])
    .filter(countedRecord)
    .sort((a, b) => a.startedAt - b.startedAt);
}

/**
 * The non-demo records of every kind started in `year` (local time), oldest first: what the year's time, calories
 * and longest streak count.
 * @param {object[]} records
 * @param {number} year
 * @returns {object[]}
 */
export function yearRecords(records, year) {
  const b = yearBounds(year);
  if (!b) return [];
  return counted(records).filter((r) => r.startedAt >= b.from && r.startedAt < b.to);
}

/**
 * The non-demo rides started in `year` (local time), oldest first.
 * @param {object[]} rides every saved record, any kind
 * @param {number} year
 * @returns {object[]}
 */
export function yearRides(rides, year) {
  return yearRecords(rides, year).filter(isRide);
}

/**
 * Years with at least one non-demo record of any kind (4.17.0; until then a ride), newest first, never later than the
 * year of `now` (a ride dated in the future by a wrong clock has no review).
 * @param {object[]} rides every saved record, any kind
 * @param {{ now?: number }} [opts]
 * @returns {number[]}
 */
export function reviewYears(rides, { now = Date.now() } = {}) {
  const last = yearOf(now);
  const years = new Set();
  for (const r of counted(rides)) {
    const y = yearOf(r.startedAt);
    if (isReviewYear(y) && (last === null || y <= last)) years.add(y);
  }
  return [...years].sort((a, b) => b - a);
}

/**
 * The year the Progress card shows (UX §7.31): during January last year, "in review", when it has an activity;
 * otherwise the newest year with one — this year once it has one, else the latest earlier year; null without any
 * non-demo record (no card).
 * @param {object[]} rides
 * @param {{ now?: number }} [opts]
 * @returns {number|null}
 */
export function cardYear(rides, { now = Date.now() } = {}) {
  const years = reviewYears(rides, { now });
  if (!years.length) return null;
  const year = yearOf(now);
  if (year !== null && new Date(now).getMonth() === REVIEW_MONTH && years.includes(year - 1)) return year - 1;
  return years[0];
}

const tieMetres = (m) => Math.round((isNum(m) ? m : 0) / TIE_METRES);
const wholeSec = (s) => Math.floor(isNum(s) ? s : 0);
/** A month's riding time: its rides' moving time (`rideSec`, 2.0), else `movingSec` (a list of rides only). */
const rideSecOf = (m) => (isNum(m.rideSec) ? m.rideSec : m.movingSec);

/**
 * The best month: the most distance (to the 10 m), then the most moving time of its rides (whole seconds), then the
 * earlier month; only months with a ride compete, so a year with rides always has one. Rides only (2.0): the moving
 * time it returns is its rides'.
 * @param {{ month: number, rides: number, distanceM: number, movingSec: number, rideSec?: number }[]} months January
 *   first; rideSec: the rides' moving time when movingSec counts every kind
 * @returns {{ month: number, rides: number, distanceM: number, movingSec: number } | null}
 */
export function bestMonth(months) {
  let best = null;
  for (const m of Array.isArray(months) ? months : []) {
    if (!m || !(m.rides > 0)) continue;
    const more = !best || tieMetres(m.distanceM) > tieMetres(best.distanceM)
      || (tieMetres(m.distanceM) === tieMetres(best.distanceM) && wholeSec(rideSecOf(m)) > wholeSec(rideSecOf(best)));
    if (more) best = m;
  }
  return best && { month: best.month, rides: best.rides, distanceM: best.distanceM, movingSec: rideSecOf(best) };
}

/**
 * One calendar year in numbers (UX §7.31): totals as Progress › Totals "This year" (rideTotals), twelve months
 * (January first; `future` = not begun at `now`, `current` = holds `now`), the best month, the longest ride (Records'
 * rule: the most moving time, ties → the earlier ride) and the longest day streak inside the year (§7.14, 2.0 §7.38:
 * days with ≥ 10 min of weekly-goal time or a counted workout; days outside the year never count, ties → the earlier
 * run). Demo rides only add to `demoRides`. 2.0: `movingSec` and `kcal` count every kind of record (a workout's active
 * time), `rideSec` is the rides' moving time; rides, distance, the best month and the longest ride count rides only;
 * 4.17.0: `activities` every record (a session once) and `distanceAllM` every kind's distance, for a year without rides.
 * @param {object[]} rides saved records, any kind, any order
 * @param {number} year
 * @param {{ now?: number }} [opts]
 * @returns {{ year: number, from: number, to: number, final: boolean, current: boolean, rides: number,
 *   activities: number, distanceAllM: number, distanceM: number, movingSec: number, rideSec: number, kcal: number,
 *   months: { month: number, from: number, to: number, rides: number, distanceM: number, movingSec: number,
 *     rideSec: number, kcal: number, future: boolean, current: boolean }[],
 *   bestMonth: { month: number, rides: number, distanceM: number, movingSec: number } | null,
 *   longestRide: { rideId: string, startedAt: number, movingSec: number, distanceM: number|null } | null,
 *   longestStreak: { days: number, from: string, to: string } | null, demoRides: number } | null}
 *   null for anything but a review year; streak dates are 'YYYY-MM-DD'
 */
export function yearReview(rides, year, { now = Date.now() } = {}) {
  const b = yearBounds(year);
  if (!b) return null;
  const all = Array.isArray(rides) ? rides : [];
  const list = yearRecords(all, year);
  const totals = rideTotals(list, b);
  const months = Array.from({ length: 12 }, (_, month) => {
    const from = new Date(year, month, 1).getTime();
    const to = new Date(year, month + 1, 1).getTime();
    const m = rideTotals(list, { from, to });
    return { month, from, to, rides: m.rides, distanceM: m.distance, movingSec: m.seconds, rideSec: m.rideSec,
      kcal: m.kcal, future: isNum(now) && from > now, current: isNum(now) && from <= now && now < to };
  });
  const rec = records(list, { scope: 'all', now });
  const lr = rec.longestRide;
  const ride = lr ? list.find((r) => r.id === lr.rideId && r.startedAt === lr.date) : null;
  const ls = rec.longestStreak;
  const end = ls ? keyToMs(ls.endDate) : null;
  const demoRides = all.filter((r) => r && isDemoRide(r) && isNum(r.startedAt) && r.startedAt >= b.from
    && r.startedAt < b.to).length;
  return {
    year, from: b.from, to: b.to, final: isNum(now) && now >= b.to, current: isNum(now) && now >= b.from && now < b.to,
    rides: totals.rides, activities: totals.activities, distanceAllM: totals.distanceAll, distanceM: totals.distance, movingSec: totals.seconds, rideSec: totals.rideSec,
    kcal: totals.kcal,
    months,
    bestMonth: bestMonth(months),
    longestRide: lr ? { rideId: lr.rideId, startedAt: lr.date, movingSec: lr.sec,
      distanceM: posNum(ride?.summary?.distanceM) } : null,
    longestStreak: ls && end !== null
      ? { days: ls.days, from: localDayKey(addDays(end, -(ls.days - 1))), to: ls.endDate } : null,
    demoRides,
  };
}

/**
 * 2.7.0 (D27): the year's strength in numbers — counted workouts (never demo), their done sets and reps, the weight
 * lifted in kg and the longest hold in seconds, by the strength badges' rules (sets ended away never count).
 * @param {object[]} records every saved record
 * @param {number} year
 * @returns {{ workouts: number, sets: number, reps: number, kg: number, holdSec: number }}
 */
export function yearStrength(records, year) {
  const out = { workouts: 0, sets: 0, reps: 0, kg: 0, holdSec: 0 };
  for (const r of yearRecords(records, year)) {
    const m = strengthMeasures(r);
    out.workouts += m.workouts;
    out.sets += m.sets;
    out.reps += m.reps;
    out.kg += m.kg;
    out.holdSec = Math.max(out.holdSec, m.holdSec);
  }
  out.kg = Math.round(out.kg);
  return out;
}

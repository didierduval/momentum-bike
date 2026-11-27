// Badges (UX §7.30, ARCHITECTURE §10 D26): milestones worked out from the ride history — rides, distance, moving
// time, days in a row (the §7.14 streak rule) and the longest ride — each earned by the ride that crossed it, with
// that ride's date, plus the next one to aim for. Pure (no DOM, no copy: js/ui/badges.js writes the words) and
// nothing is stored: every call reads the history as it is now, so a deleted, restored or recalculated ride moves the
// badges with it. Demo rides never count. Distances count in the rider's unit: the same numbers in km or mi.
// 2.0 (PLAN §3.10, UX §7.38): the history holds every kind of record. The rides, distance, time and longest-ride
// badges count rides only; the streak badges follow the day streak — a day with 10 min of weekly-goal time (rides'
// moving time and workouts' work time, summed) or a counted workout — so a workout can earn one.

import { KM_PER_MI, isNum } from '../core/format.js';
import { WEEKLY_RULE, counted, goalSec, isCountedWorkout, isRide } from '../core/activity.js';
import { localDayKey, streak } from './metrics.js';

/**
 * Badge groups in page order (UX §7.30): id, what the thresholds count and the thresholds, smallest first. Distance
 * thresholds are km for metric riders and mi for imperial riders.
 */
export const BADGE_GROUPS = Object.freeze([
  Object.freeze({ id: 'rides', counts: 'rides', thresholds: Object.freeze([10, 25, 50, 100, 250, 500, 1000]) }),
  Object.freeze({ id: 'distance', counts: 'distance',
    thresholds: Object.freeze([100, 250, 500, 1000, 2500, 5000, 10000]) }),
  Object.freeze({ id: 'time', counts: 'hours', thresholds: Object.freeze([10, 25, 50, 100, 250, 500]) }),
  Object.freeze({ id: 'streak', counts: 'days', thresholds: Object.freeze([3, 7, 14, 30, 60, 100]) }),
  Object.freeze({ id: 'longest', counts: 'minutes', thresholds: Object.freeze([30, 60, 90, 120]) }),
]);

/** Group ids in page order. */
export const BADGE_GROUP_IDS = Object.freeze(BADGE_GROUPS.map((g) => g.id));

/** Every badge there is (30). */
export const BADGE_TOTAL = BADGE_GROUPS.reduce((n, g) => n + g.thresholds.length, 0);

/**
 * A day counts toward a streak with this much weekly-goal time, its records summed (UX §7.14: 10 min; 2.0: rides'
 * moving time and workouts' work time, activity.COUNTING.streakDaySec), or with a counted workout.
 */
export const STREAK_DAY_SEC = 600;

const EPSILON = 1e-6;
const posNum = (v) => (isNum(v) && v > 0 ? v : 0);

/** Metres in one distance unit of the rider's setting. */
const unitMetres = (units) => (units === 'imperial' ? KM_PER_MI * 1000 : 1000);

/** The day before the day of `ms`, as 'YYYY-MM-DD' (local calendar, DST-safe). */
function dayBefore(ms) {
  const d = new Date(ms);
  return localDayKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1).getTime());
}

/**
 * Non-demo records of every kind with a start time, oldest first (the id breaks a tie, so the order never depends on
 * the input).
 */
function countedRides(rides) {
  return (Array.isArray(rides) ? rides : [])
    .filter(counted)
    .sort((a, b) => a.startedAt - b.startedAt || String(a.id).localeCompare(String(b.id)));
}

/**
 * Walk the history once, oldest record first, and note which record crossed each threshold. Rides, distance and time
 * are running totals of rides; a streak day counts once its records reach 10 min of weekly-goal time or with a
 * counted workout (the day streak of PLAN §3.10), and the record that took it there extends the run of the day before;
 * the longest ride is the best single moving time so far.
 * @returns {{ crossed: Record<string, { threshold: number, rideId: string, date: number }[]>,
 *   totals: { rides: number, metres: number, seconds: number, bestRun: number, longestSec: number } }}
 */
function walk(list, units, rule = WEEKLY_RULE) {
  const crossed = Object.fromEntries(BADGE_GROUP_IDS.map((id) => [id, []]));
  const thresholds = Object.fromEntries(BADGE_GROUPS.map((g) => [g.id, g.thresholds]));
  const totals = { rides: 0, metres: 0, seconds: 0, bestRun: 0, longestSec: 0 };
  const perUnit = unitMetres(units);
  const daySec = new Map();     // 'YYYY-MM-DD' → weekly-goal seconds of that day's records so far
  const streakDays = new Set(); // the days already counted toward a streak
  const runOf = new Map();      // a streak day → the length of the run it ends
  // Every threshold the measure has reached and that is not taken yet goes to this ride (one ride can take several);
  // EPSILON absorbs float noise in sums such as 100 mi = 160 934.4 m.
  const reach = (id, value, scale, ride) => {
    const got = crossed[id];
    const th = thresholds[id];
    while (got.length < th.length && value >= th[got.length] * scale - EPSILON) {
      got.push({ threshold: th[got.length], rideId: ride.id, date: ride.startedAt });
    }
  };
  for (const ride of list) {
    const bike = isRide(ride);
    if (bike) {
      const s = ride.summary ?? {};
      const moving = posNum(s.movingSec);
      totals.rides += 1;
      totals.metres += posNum(s.distanceM);
      totals.seconds += moving;
      reach('rides', totals.rides, 1, ride);
      reach('distance', totals.metres, perUnit, ride);
      reach('time', totals.seconds, 3600, ride);
      totals.longestSec = Math.max(totals.longestSec, moving);
    }
    const day = localDayKey(ride.startedAt);
    const sec = (daySec.get(day) ?? 0) + goalSec(ride, { rule });
    daySec.set(day, sec);
    if (!streakDays.has(day) && (sec >= STREAK_DAY_SEC || (rule !== 'rides' && isCountedWorkout(ride)))) {
      streakDays.add(day);
      const run = (runOf.get(dayBefore(ride.startedAt)) ?? 0) + 1;
      runOf.set(day, run);
      totals.bestRun = Math.max(totals.bestRun, run);
      reach('streak', totals.bestRun, 1, ride);
    }
    if (bike) reach('longest', totals.longestSec, 60, ride);
  }
  return { crossed, totals };
}

/**
 * Every badge group as it stands (UX §7.30): the badges earned (each with the ride that crossed it and that ride's
 * start time), the next one with the rider's progress toward it, and the latest badge. Non-demo records only: rides
 * for every group but the streak, whose day may come from a workout (its id then stands in `rideId`).
 * Progress values: rides; distance in km (mi for imperial); hours of moving time; the current day streak in days
 * (metrics.streak(): a streak ending yesterday still counts, so the run the rider can extend today); the longest
 * single ride in minutes.
 * @param {object[]} rides saved records, any kind, any order
 * @param {{ units?: 'metric'|'imperial', now?: number }} [opts]
 * @returns {{ groups: { id: string, thresholds: readonly number[], value: number,
 *     earned: { threshold: number, rideId: string, date: number }[],
 *     next: { threshold: number, value: number, fraction: number } | null }[],
 *   earned: number, total: number,
 *   latest: { group: string, threshold: number, rideId: string, date: number } | null }}
 */
export function badgeBoard(rides, { units = 'metric', now = Date.now() } = {}) {
  const list = countedRides(rides);
  const { crossed, totals } = walk(list, units);
  const values = {
    rides: totals.rides,
    distance: totals.metres / unitMetres(units),
    time: totals.seconds / 3600,
    streak: streak(list, now).days,
    longest: totals.longestSec / 60,
  };
  const groups = BADGE_GROUPS.map((g) => {
    const earned = crossed[g.id];
    const threshold = g.thresholds[earned.length];
    const value = values[g.id];
    const next = threshold === undefined ? null
      : { threshold, value, fraction: Math.min(1, Math.max(0, value / threshold)) };
    return { id: g.id, thresholds: g.thresholds, value, earned, next };
  });
  let latest = null;
  for (const g of groups) {
    for (const b of g.earned) {
      // the newest ride wins; one ride's badges: the first group in page order, then the biggest threshold
      if (!latest || b.date > latest.date || (b.date === latest.date && g.id === latest.group
        && b.threshold > latest.threshold)) latest = { group: g.id, ...b };
    }
  }
  return { groups, earned: groups.reduce((n, g) => n + g.earned.length, 0), total: BADGE_TOTAL, latest };
}

/**
 * The badges one ride earned (UX §7.30: the summary's celebration and the ride's achievement cards), one entry per
 * group in page order: the thresholds it crossed, the biggest of them, the group's next threshold after it (null when
 * it was the last) and whether a later ride has earned that one since (an older ride's detail then leaves it out). A
 * demo ride, or a ride not in `rides`, earned none.
 * @param {object[]} rides the history (the ride itself included)
 * @param {string} rideId
 * @param {{ units?: 'metric'|'imperial' }} [opts]
 * @returns {{ group: string, thresholds: number[], threshold: number, next: number|null, nextEarned: boolean,
 *   date: number }[]}
 */
export function badgesOfRide(rides, rideId, { units = 'metric' } = {}) {
  const { crossed } = walk(countedRides(rides), units);
  const out = [];
  for (const g of BADGE_GROUPS) {
    const mine = crossed[g.id].filter((b) => b.rideId === rideId);
    if (!mine.length) continue;
    const top = mine[mine.length - 1].threshold;
    const next = g.thresholds[g.thresholds.indexOf(top) + 1] ?? null;
    out.push({ group: g.id, thresholds: mine.map((b) => b.threshold), threshold: top, next,
      nextEarned: next !== null && crossed[g.id].some((b) => b.threshold === next), date: mine[0].date });
  }
  return out;
}

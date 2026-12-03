// Badges (UX §7.30, ARCHITECTURE §10 D26): milestones worked out from the ride history — rides, distance, moving
// time, days in a row (the §7.14 streak rule) and the longest ride — each earned by the ride that crossed it, with
// that ride's date, plus the next one to aim for. Pure (no DOM, no copy: js/ui/badges.js writes the words) and
// nothing is stored: every call reads the history as it is now, so a deleted, restored or recalculated ride moves the
// badges with it. Demo rides never count. Distances count in the rider's unit: the same numbers in km or mi.
// 2.0 (PLAN §3.10, UX §7.38): the history holds every kind of record. The rides, distance, time and longest-ride
// badges count rides only; the streak badges follow the day streak — a day with 10 min of weekly-goal time (rides'
// moving time and workouts' work time, summed) or a counted workout — so a workout can earn one.
// 2.7.0 (PLAN §1.6 item 21, D26; UX §7.50): four strength groups after the ride groups — Workouts, Reps, Weight
// lifted, Longest hold — counted from counted workouts only (activity.isCountedWorkout), never demo or away sets; each
// group is shown only once it can be earned (STRENGTH_SHOWN), and the count's total is the shown groups' badges.

import { KM_PER_MI, isNum } from '../core/format.js';
import {
  DONE_STATUSES, NON_STRENGTH_PATTERNS, WEEKLY_RULE, counted, goalSec, isCountedWorkout, isRide, isStrength, patternOf,
} from '../core/activity.js';
import { pairOf } from '../train/strength-summary.js';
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

/** Every ride badge there is (30). */
export const BADGE_TOTAL = BADGE_GROUPS.reduce((n, g) => n + g.thresholds.length, 0);

/**
 * 2.7.0 strength groups (D26), after the ride groups: counted workouts; reps of done rep sets; weight lifted (kg ×
 * reps, a pair of dumbbells twice) in tonnes — US tons (2000 lb) for imperial riders, the same numbers; the longest
 * single timed set of a strength exercise (stretch and cardio holds never), in seconds.
 */
export const STRENGTH_BADGE_GROUPS = Object.freeze([
  Object.freeze({ id: 'workouts', counts: 'workouts', thresholds: Object.freeze([1, 10, 25, 50, 100, 250, 500]) }),
  Object.freeze({ id: 'reps', counts: 'reps',
    thresholds: Object.freeze([1000, 2500, 5000, 10000, 25000, 50000, 100000]) }),
  Object.freeze({ id: 'lifted', counts: 'tonnes', thresholds: Object.freeze([1, 5, 10, 25, 50, 100]) }),
  Object.freeze({ id: 'hold', counts: 'seconds', thresholds: Object.freeze([60, 120, 180, 300]) }),
]);

/** Strength group ids in page order. */
export const STRENGTH_GROUP_IDS = Object.freeze(STRENGTH_BADGE_GROUPS.map((g) => g.id));

/** Every strength badge there is (24). */
export const STRENGTH_BADGE_TOTAL = STRENGTH_BADGE_GROUPS.reduce((n, g) => n + g.thresholds.length, 0);

/** Kilograms in one weight-lifted unit: a tonne, or a US ton of 2000 lb for imperial riders. */
export const LIFT_UNIT_KG = Object.freeze({ metric: 1000, imperial: 907.18474 });

/**
 * When a strength group can be earned, so the page shows it (D26): Workouts and Reps once a non-demo strength record
 * exists or the rider has no bike (settings.activities.bike false); Weight lifted once a weighted rep set counts;
 * Longest hold once a timed strength set counts.
 */
export const STRENGTH_SHOWN = Object.freeze({ workouts: 'strength', reps: 'strength', lifted: 'lifted', hold: 'hold' });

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
 * What one record adds to the strength groups (2.7.0): a counted workout's 1, its reps (done rep sets: the logged reps,
 * else the target's), weight lifted in kg (reps × kg, a pair of dumbbells twice) and its longest timed set of a
 * strength exercise in seconds; sets ended away never count. Anything that is not a counted workout adds nothing.
 * @param {unknown} r
 * @returns {{ workouts: number, sets: number, reps: number, kg: number, holdSec: number }}
 */
export function strengthMeasures(r) {
  const out = { workouts: 0, sets: 0, reps: 0, kg: 0, holdSec: 0 };
  if (!isCountedWorkout(r) || !Array.isArray(r.strength?.sets)) return out;
  out.workouts = 1;
  for (const x of r.strength.sets) {
    if (!x || typeof x !== 'object' || !DONE_STATUSES.includes(x.status) || x.away === true) continue;
    out.sets += 1;
    const own = (key) => (x[key] !== undefined && x[key] !== null ? x[key] : x.target?.[key]);
    const timed = x.mode === 'time' || (x.mode !== 'reps' && isNum(own('sec')) && !isNum(own('reps')));
    if (timed) {   // the PR rule of strength-records.js: a timed set holds its seconds
      const sec = own('sec');
      if (isNum(sec) && sec > out.holdSec && !NON_STRENGTH_PATTERNS.includes(patternOf(x.ex, r))) out.holdSec = sec;
      continue;
    }
    const reps = Math.max(0, Math.round(isNum(own('reps')) ? own('reps') : 0));
    out.reps += reps;
    const kg = own('kg');
    if (isNum(kg) && kg > 0 && reps > 0) out.kg += kg * reps * (pairOf(x, r.strength.workout) ? 2 : 1);
  }
  out.holdSec = Math.floor(out.holdSec);
  return out;
}

/**
 * The strength groups that can be earned (STRENGTH_SHOWN), in page order.
 * @param {object[]} list counted records (countedRides)
 * @param {{ bike?: boolean }} [opts] bike: settings.activities.bike !== false
 * @returns {string[]}
 */
export function shownStrengthGroups(list, { bike = true } = {}) {
  const any = list.some(isStrength);
  let lifted = false;
  let hold = false;
  for (const r of list) {
    const m = strengthMeasures(r);
    lifted ||= m.kg > 0;
    hold ||= m.holdSec > 0;
  }
  const can = { strength: any || !bike, lifted, hold };
  return STRENGTH_GROUP_IDS.filter((id) => can[STRENGTH_SHOWN[id]]);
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
  const all = [...BADGE_GROUPS, ...STRENGTH_BADGE_GROUPS];
  const crossed = Object.fromEntries(all.map((g) => [g.id, []]));
  const thresholds = Object.fromEntries(all.map((g) => [g.id, g.thresholds]));
  const totals = { rides: 0, metres: 0, seconds: 0, bestRun: 0, longestSec: 0, workouts: 0, reps: 0, kg: 0, holdSec: 0 };
  const liftKg = LIFT_UNIT_KG[units === 'imperial' ? 'imperial' : 'metric'];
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
    const m = strengthMeasures(ride);   // 2.7.0: counted workouts only
    if (m.workouts) {
      totals.workouts += 1;
      totals.reps += m.reps;
      totals.kg += m.kg;
      totals.holdSec = Math.max(totals.holdSec, m.holdSec);
      reach('workouts', totals.workouts, 1, ride);
      reach('reps', totals.reps, 1, ride);
      reach('lifted', totals.kg, liftKg, ride);
      reach('hold', totals.holdSec, 1, ride);
    }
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
 * 2.7.0: then the strength groups that can be earned (shownStrengthGroups): workouts, reps, weight lifted in t (US
 * tons for imperial) and the longest hold in seconds; `total` counts the shown groups' badges.
 * @param {object[]} rides saved records, any kind, any order
 * @param {{ units?: 'metric'|'imperial', now?: number, bike?: boolean }} [opts] bike: whether the rider uses one
 * @returns {{ groups: { id: string, thresholds: readonly number[], value: number,
 *     earned: { threshold: number, rideId: string, date: number }[],
 *     next: { threshold: number, value: number, fraction: number } | null }[],
 *   earned: number, total: number,
 *   latest: { group: string, threshold: number, rideId: string, date: number } | null }}
 */
export function badgeBoard(rides, { units = 'metric', now = Date.now(), bike = true } = {}) {
  const list = countedRides(rides);
  const { crossed, totals } = walk(list, units);
  const values = {
    rides: totals.rides,
    distance: totals.metres / unitMetres(units),
    time: totals.seconds / 3600,
    streak: streak(list, now).days,
    longest: totals.longestSec / 60,
    workouts: totals.workouts,
    reps: totals.reps,
    lifted: totals.kg / LIFT_UNIT_KG[units === 'imperial' ? 'imperial' : 'metric'],
    hold: totals.holdSec,
  };
  const shown = new Set(shownStrengthGroups(list, { bike }));
  const groups = [...BADGE_GROUPS, ...STRENGTH_BADGE_GROUPS.filter((g) => shown.has(g.id))].map((g) => {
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
  return { groups, earned: groups.reduce((n, g) => n + g.earned.length, 0),
    total: groups.reduce((n, g) => n + g.thresholds.length, 0), latest };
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
  for (const g of [...BADGE_GROUPS, ...STRENGTH_BADGE_GROUPS]) {   // 2.7.0: a workout's strength badges too
    const mine = crossed[g.id].filter((b) => b.rideId === rideId);
    if (!mine.length) continue;
    const top = mine[mine.length - 1].threshold;
    const next = g.thresholds[g.thresholds.indexOf(top) + 1] ?? null;
    out.push({ group: g.id, thresholds: mine.map((b) => b.threshold), threshold: top, next,
      nextEarned: next !== null && crossed[g.id].some((b) => b.threshold === next), date: mine[0].date });
  }
  return out;
}

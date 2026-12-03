// Monthly challenge maths (1.4, UX_SPEC §7.29, ARCHITECTURE §10 D25), pure: every calendar month (local time) has a
// distance challenge with bronze, silver and gold, worked out from the ride history alone — nothing is stored. Gold is
// the average distance of the three months before (whole months with Momentum only) × 1.25, rounded up to a round
// number in the rider's unit; silver and bronze are 75 % and 50 % of it, rounded to 5. Demo rides (source 'sim', as
// metrics.isDemoRide) never count. Returns numbers and level codes; js/ui/challenge.js writes the English.
// 2.0 (PLAN §3.10): a km challenge counts rides only — the month of the first ride starts it, and a workout (or any
// other kind of record) neither adds distance nor moves that first month.
// 2.7.0 (PLAN §1.6 item 21, D25; UX §7.50): a monthly **workouts** challenge beside it, the same maths on counted
// workouts (activity.isCountedWorkout: ≥ 3 done sets, never demo) — gold = the average of the three whole months
// before × 1.25 rounded up to a whole workout, never below 4; silver and bronze 75 % and 50 % of it, rounded; a starter
// challenge of 4 / 8 / 12. The month of the first counted workout starts it; rides never count.

import { KM_PER_MI, isNum } from './format.js';
import { counted, isCountedWorkout, isRide } from './activity.js';

/** The rules of UX §7.29 (also read by the tests). */
export const CHALLENGE_RULES = Object.freeze({
  months: 3,             // months averaged before the challenge month
  factor: 1.25,          // gold = that average × 1.25, rounded up
  silver: 0.75,          // of gold, rounded to 5
  bronze: 0.5,           // of gold, rounded to 5
  roundTo: 5,
  /** Gold is rounded up to `step` while the raw value is at most `upTo`. */
  steps: Object.freeze([Object.freeze({ upTo: 100, step: 10 }), Object.freeze({ upTo: 500, step: 25 }),
    Object.freeze({ upTo: Infinity, step: 50 })]),
  minGold: 20,           // the smallest gold that keeps bronze < silver < gold apart (10 would make silver 10)
  history: 6,            // past months shown on the Progress card
  /** Without any distance in the months before: a starter challenge. */
  fallback: Object.freeze({
    metric: Object.freeze({ bronze: 50, silver: 100, gold: 150 }),
    imperial: Object.freeze({ bronze: 30, silver: 60, gold: 90 }),
  }),
});

/** Medal levels, lowest first. "No medal" is null. */
export const LEVELS = Object.freeze(['bronze', 'silver', 'gold']);

/** A millimetre in km (or mi): float noise from summing and converting never decides a level. */
const EPS = 1e-6;
const M_PER_MI = KM_PER_MI * 1000;
const pad2 = (n) => String(n).padStart(2, '0');

/** A ride that counts: not demo, a finite start, kind ride (activity.js). */
const countedRide = (r) => counted(r) && isRide(r);
const metresOf = (ride) => {
  const m = ride?.summary?.distanceM;
  return isNum(m) && m > 0 ? m : 0;
};

// ---- calendar (local time, DST-safe: months are built from dates, never by adding milliseconds) ---------------

/**
 * Local midnight of the 1st of the month containing `ms`, moved by `n` months.
 * @param {number} ms epoch ms
 * @param {number} [n]
 * @returns {number}
 */
export function monthStart(ms, n = 0) {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth() + n, 1).getTime();
}

/**
 * The local month of `ms` as 'YYYY-MM'; null for an invalid time.
 * @param {number} ms
 * @returns {string|null}
 */
export function monthKey(ms) {
  if (!isNum(ms)) return null;
  const d = new Date(ms);
  return Number.isNaN(d.getTime()) ? null : `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
}

/**
 * Days left in the month of `now`, today included: 5 on the 26th of a 30-day month, 1 on the last day.
 * @param {number} now
 * @returns {number}
 */
export function daysLeft(now) {
  const d = new Date(now);
  return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate() - d.getDate() + 1;
}

// ---- units and rounding -----------------------------------------------------------------------------------------

/**
 * Metres in the rider's unit: km, or mi for imperial (1 mi = 1.609344 km).
 * @param {number} m
 * @param {'metric'|'imperial'} [units]
 * @returns {number}
 */
export function toUnit(m, units = 'metric') {
  return m / (units === 'imperial' ? M_PER_MI : 1000);
}

/**
 * Gold from its raw value (average × 1.25, in km or mi): rounded up to 10 up to 100, to 25 up to 500, to 50 above;
 * never below 20.
 * @param {number} raw
 * @returns {number}
 */
export function roundGold(raw) {
  if (!isNum(raw) || raw <= 0) return CHALLENGE_RULES.minGold;
  const { step } = CHALLENGE_RULES.steps.find((s) => raw <= s.upTo + EPS);
  return Math.max(CHALLENGE_RULES.minGold, Math.ceil(raw / step - EPS) * step);
}

/**
 * Nearest multiple of 5, halves up (gold 30 → silver 22.5 → 25).
 * @param {number} x
 * @returns {number}
 */
export function roundTo5(x) {
  const r = CHALLENGE_RULES.roundTo;
  return Math.round(x / r) * r;
}

/**
 * The three levels of a month from its base — the average distance of the months before, in the rider's unit. No
 * base (null, 0) gives the starter challenge: 50 / 100 / 150 km, or 30 / 60 / 90 mi.
 * @param {number|null} base
 * @param {'metric'|'imperial'} [units]
 * @returns {{ bronze: number, silver: number, gold: number, fallback: boolean }}
 */
export function challengeTargets(base, units = 'metric') {
  if (!isNum(base) || base <= 0) {
    return { ...CHALLENGE_RULES.fallback[units === 'imperial' ? 'imperial' : 'metric'], fallback: true };
  }
  const gold = roundGold(base * CHALLENGE_RULES.factor);
  return { bronze: roundTo5(gold * CHALLENGE_RULES.bronze), silver: roundTo5(gold * CHALLENGE_RULES.silver), gold,
    fallback: false };
}

/**
 * The highest level a distance (km or mi) reaches; null for none.
 * @param {number} distance
 * @param {{ bronze: number, silver: number, gold: number }} targets
 * @returns {'bronze'|'silver'|'gold'|null}
 */
export function levelOf(distance, targets) {
  let out = null;
  for (const level of LEVELS) if (isNum(distance) && distance + EPS >= targets[level]) out = level;
  return out;
}

/**
 * The level after `level` (null = no medal yet → bronze); null after gold.
 * @param {'bronze'|'silver'|'gold'|null} level
 * @returns {'bronze'|'silver'|'gold'|null}
 */
export function nextLevel(level) {
  return LEVELS[LEVELS.indexOf(level) + 1] ?? null;
}

// ---- months -----------------------------------------------------------------------------------------------------

/**
 * Non-demo distance per local month (a ride counts in the month it started) and the 1st of the month of the first
 * non-demo ride (null without one). Rides only: every other kind of record is left out.
 * @param {object[]} rides every saved record, any kind
 * @returns {{ byMonth: Map<string, number>, firstMonth: number|null }} metres per 'YYYY-MM'
 */
export function monthDistances(rides) {
  const byMonth = new Map();
  let first = null;
  for (const r of Array.isArray(rides) ? rides : []) {
    if (!countedRide(r)) continue;
    const key = monthKey(r.startedAt);
    if (key === null) continue;
    if (first === null || r.startedAt < first) first = r.startedAt;
    byMonth.set(key, (byMonth.get(key) ?? 0) + metresOf(r));
  }
  return { byMonth, firstMonth: first === null ? null : monthStart(first) };
}

/**
 * One month's challenge. The base is the average over the three months before it, counting only whole months with
 * Momentum: the month of the first non-demo ride holds only part of a month's riding and the months before it none,
 * so both are left out. No month left, or no distance in them → the starter challenge. `distance` is the month's
 * distance so far (rides started that month).
 * @param {object[]} rides
 * @param {number} monthMs any time in the month
 * @param {{ units?: 'metric'|'imperial', totals?: ReturnType<typeof monthDistances> }} [opts] totals: precomputed
 * @returns {{ start: number, end: number, key: string, units: string, months: number, base: number|null,
 *   targets: { bronze: number, silver: number, gold: number, fallback: boolean }, distanceM: number,
 *   distance: number, level: 'bronze'|'silver'|'gold'|null }}
 */
export function monthChallenge(rides, monthMs, { units = 'metric', totals = null } = {}) {
  const t = totals ?? monthDistances(rides);
  const start = monthStart(monthMs);
  let sum = 0;
  let months = 0;
  for (let i = 1; i <= CHALLENGE_RULES.months; i += 1) {
    const s = monthStart(start, -i);
    if (t.firstMonth === null || s <= t.firstMonth) continue;   // a partial first month would make gold far too easy
    months += 1;
    sum += t.byMonth.get(monthKey(s)) ?? 0;
  }
  const base = months > 0 && sum > 0 ? toUnit(sum / months, units) : null;
  const targets = challengeTargets(base, units);
  const key = monthKey(start);
  const distanceM = t.byMonth.get(key) ?? 0;
  const distance = toUnit(distanceM, units);
  return { start, end: monthStart(start, 1), key, units: units === 'imperial' ? 'imperial' : 'metric', months, base,
    targets, distanceM, distance, level: levelOf(distance, targets) };
}

/**
 * The Progress card's challenges: this month (with its days left) and up to `history` months before it, oldest
 * first — only months from the month of the first non-demo ride on.
 * @param {object[]} rides
 * @param {{ now?: number, units?: 'metric'|'imperial', history?: number }} [opts]
 * @returns {{ current: object, past: object[] }} monthChallenge() results; current also has daysLeft
 */
export function challengeOverview(rides, opts = {}) {
  const { now = Date.now(), units = 'metric', history = CHALLENGE_RULES.history } = opts;
  const totals = monthDistances(rides);
  const current = { ...monthChallenge(rides, now, { units, totals }), daysLeft: daysLeft(now) };
  const past = [];
  for (let i = history; i >= 1; i -= 1) {
    const s = monthStart(now, -i);
    if (totals.firstMonth !== null && s >= totals.firstMonth) past.push(monthChallenge(rides, s, { units, totals }));
  }
  return { current, past };
}

/**
 * What a ride did for the challenge of the month it started in: the month's non-demo distance before it (rides of
 * that month started earlier) and with it, and the levels it crossed. Null for a demo ride, a ride without distance,
 * any other kind of record, or one that reached no new level. Deterministic, so the summary and the ride detail
 * agree at any later time.
 * @param {object} ride
 * @param {object[]} rides the history (this ride in it or not; rides started later and other kinds are ignored)
 * @param {{ units?: 'metric'|'imperial' }} [opts]
 * @returns {{ start: number, key: string, units: string, targets: object, before: number, after: number,
 *   from: string|null, to: string, crossed: string[] } | null} before / after in km or mi
 */
export function rideChallenge(ride, rides, { units = 'metric' } = {}) {
  if (!countedRide(ride) || metresOf(ride) <= 0) return null;
  const others = (Array.isArray(rides) ? rides : []).filter((r) => r && r.id !== ride.id);
  const month = monthChallenge([...others, ride], ride.startedAt, { units });
  let beforeM = 0;
  for (const r of others) {
    if (countedRide(r) && r.startedAt < ride.startedAt && monthKey(r.startedAt) === month.key) {
      beforeM += metresOf(r);
    }
  }
  const before = toUnit(beforeM, units);
  const after = toUnit(beforeM + metresOf(ride), units);
  const from = levelOf(before, month.targets);
  const to = levelOf(after, month.targets);
  const crossed = LEVELS.slice(LEVELS.indexOf(from) + 1, LEVELS.indexOf(to) + 1);
  if (!crossed.length) return null;
  return { start: month.start, key: month.key, units: month.units, targets: month.targets, before, after, from, to,
    crossed };
}

// ---- 2.7.0: the monthly workouts challenge (D25 maths on counted workouts) ---------------------------------------

/** The workouts challenge's rules (UX §7.50; also read by the tests). */
export const WORKOUT_RULES = Object.freeze({
  months: 3,             // months averaged before the challenge month (whole months with workouts only)
  factor: 1.25,          // gold = that average × 1.25, rounded up to a whole workout
  silver: 0.75,          // of gold, rounded
  bronze: 0.5,           // of gold, rounded
  minGold: 4,            // the smallest gold that keeps bronze < silver < gold apart (2 / 3 / 4)
  history: 6,
  /** Without any workout in the months before: one, two, three a week. */
  fallback: Object.freeze({ bronze: 4, silver: 8, gold: 12 }),
});

/**
 * The three levels of a workouts month from its base (the average count of the months before). No base: the starter.
 * @param {number|null} base
 * @returns {{ bronze: number, silver: number, gold: number, fallback: boolean }}
 */
export function workoutTargets(base) {
  if (!isNum(base) || base <= 0) return { ...WORKOUT_RULES.fallback, fallback: true };
  const gold = Math.max(WORKOUT_RULES.minGold, Math.ceil(base * WORKOUT_RULES.factor - EPS));
  return { bronze: Math.round(gold * WORKOUT_RULES.bronze), silver: Math.round(gold * WORKOUT_RULES.silver), gold,
    fallback: false };
}

/**
 * Counted workouts per local month and the 1st of the month of the first one (null without any).
 * @param {object[]} records every saved record, any kind
 * @returns {{ byMonth: Map<string, number>, firstMonth: number|null }}
 */
export function monthWorkouts(records) {
  const byMonth = new Map();
  let first = null;
  for (const r of Array.isArray(records) ? records : []) {
    if (!isCountedWorkout(r)) continue;
    const key = monthKey(r.startedAt);
    if (key === null) continue;
    if (first === null || r.startedAt < first) first = r.startedAt;
    byMonth.set(key, (byMonth.get(key) ?? 0) + 1);
  }
  return { byMonth, firstMonth: first === null ? null : monthStart(first) };
}

/**
 * One month's workouts challenge: as monthChallenge(), the month of the first counted workout and the months before it
 * left out of the base. `count` is the month's counted workouts so far.
 * @param {object[]} records
 * @param {number} monthMs any time in the month
 * @param {{ totals?: ReturnType<typeof monthWorkouts> }} [opts]
 * @returns {{ start: number, end: number, key: string, months: number, base: number|null,
 *   targets: { bronze: number, silver: number, gold: number, fallback: boolean }, count: number,
 *   level: 'bronze'|'silver'|'gold'|null }}
 */
export function workoutMonthChallenge(records, monthMs, { totals = null } = {}) {
  const t = totals ?? monthWorkouts(records);
  const start = monthStart(monthMs);
  let sum = 0;
  let months = 0;
  for (let i = 1; i <= WORKOUT_RULES.months; i += 1) {
    const s = monthStart(start, -i);
    if (t.firstMonth === null || s <= t.firstMonth) continue;
    months += 1;
    sum += t.byMonth.get(monthKey(s)) ?? 0;
  }
  const base = months > 0 && sum > 0 ? sum / months : null;
  const targets = workoutTargets(base);
  const key = monthKey(start);
  const count = t.byMonth.get(key) ?? 0;
  return { start, end: monthStart(start, 1), key, months, base, targets, count, level: levelOf(count, targets) };
}

/**
 * The workouts card's challenges: this month (with its days left) and up to six months before it, oldest first, from
 * the month of the first counted workout on.
 * @param {object[]} records
 * @param {{ now?: number, history?: number }} [opts]
 * @returns {{ current: object, past: object[] }}
 */
export function workoutChallengeOverview(records, { now = Date.now(), history = WORKOUT_RULES.history } = {}) {
  const totals = monthWorkouts(records);
  const current = { ...workoutMonthChallenge(records, now, { totals }), daysLeft: daysLeft(now) };
  const past = [];
  for (let i = history; i >= 1; i -= 1) {
    const s = monthStart(now, -i);
    if (totals.firstMonth !== null && s >= totals.firstMonth) past.push(workoutMonthChallenge(records, s, { totals }));
  }
  return { current, past };
}

/**
 * What a workout did for its month's workouts challenge: the count before it (counted workouts of that month started
 * earlier) and with it, and the levels it crossed; null for anything but a counted workout, or one that reached no new
 * level. Deterministic, so the summary and the detail agree later.
 * @param {object} record
 * @param {object[]} records the history (the record in it or not)
 * @returns {{ start: number, key: string, targets: object, before: number, after: number, from: string|null,
 *   to: string, crossed: string[] } | null}
 */
export function workoutChallenge(record, records) {
  if (!isCountedWorkout(record)) return null;
  const others = (Array.isArray(records) ? records : []).filter((r) => r && r.id !== record.id);
  const month = workoutMonthChallenge([...others, record], record.startedAt);
  const before = others.filter((r) => isCountedWorkout(r) && r.startedAt < record.startedAt
    && monthKey(r.startedAt) === month.key).length;
  const after = before + 1;
  const from = levelOf(before, month.targets);
  const to = levelOf(after, month.targets);
  const crossed = LEVELS.slice(LEVELS.indexOf(from) + 1, LEVELS.indexOf(to) + 1);
  if (!crossed.length) return null;
  return { start: month.start, key: month.key, targets: month.targets, before, after, from, to, crossed };
}

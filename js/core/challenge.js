// Monthly challenge maths (1.4, UX_SPEC §7.29, ARCHITECTURE §10 D25), pure: every calendar month (local time) has a
// challenge with bronze, silver and gold, worked out from the history alone — nothing is stored. Gold is the average of
// the three months before (whole months with Momentum only) × 1.25, rounded up to a round number; silver and bronze are
// 75 % and 50 % of it, rounded to 5. Demo records (source 'sim') never count. Returns numbers and level codes;
// js/ui/challenge.js writes the words.
// 4.0.2: it counts the **active minutes of every activity**, by the weekly goal's rule (activity.goalSec: the moving time
// of a ride, a walk, a run or a machine session, the work time of a workout — never its rests). Until 4.0.1 it counted
// the kilometres of bike rides only, so a rider without a bike had a challenge nothing could fill.
// 2.7.0 (PLAN §1.6 item 21, D25; UX §7.50): a monthly **workouts** challenge beside it, the same maths on counted
// workouts (activity.isCountedWorkout: ≥ 3 done sets, never demo) — gold = the average of the three whole months
// before × 1.25 rounded up to a whole workout, never below 4; silver and bronze 75 % and 50 % of it, rounded; a starter
// challenge of 4 / 8 / 12. The month of the first counted workout starts it; rides never count.

import { isNum } from './format.js';
import { goalSec, isCountedWorkout } from './activity.js';

/** The rules of UX §7.29, in minutes (also read by the tests). */
export const CHALLENGE_RULES = Object.freeze({
  months: 3,             // months averaged before the challenge month
  factor: 1.25,          // gold = that average × 1.25, rounded up
  silver: 0.75,          // of gold, rounded to 5
  bronze: 0.5,           // of gold, rounded to 5
  roundTo: 5,
  /** Gold is rounded up to `step` while the raw value is at most `upTo`. */
  steps: Object.freeze([Object.freeze({ upTo: 100, step: 10 }), Object.freeze({ upTo: 500, step: 25 }),
    Object.freeze({ upTo: Infinity, step: 50 })]),
  minGold: 60,           // an hour a month: the smallest gold
  history: 6,            // past months shown on the Progress card
  /** Without any activity in the months before: a starter challenge, 50, 100 and 150 minutes a week. */
  fallback: Object.freeze({ bronze: 200, silver: 400, gold: 600 }),
});

/** Medal levels, lowest first. "No medal" is null. */
export const LEVELS = Object.freeze(['bronze', 'silver', 'gold']);

/** Float noise from summing seconds and turning them into minutes never decides a level. */
const EPS = 1e-6;
const pad2 = (n) => String(n).padStart(2, '0');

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

// ---- rounding ---------------------------------------------------------------------------------------------------

/**
 * Gold from its raw value (average × 1.25, in minutes): rounded up to 10 up to 100, to 25 up to 500, to 50 above; never
 * below 60.
 * @param {number} raw
 * @returns {number}
 */
export function roundGold(raw) {
  if (!isNum(raw) || raw <= 0) return CHALLENGE_RULES.minGold;
  const { step } = CHALLENGE_RULES.steps.find((s) => raw <= s.upTo + EPS);
  return Math.max(CHALLENGE_RULES.minGold, Math.ceil(raw / step - EPS) * step);
}

/**
 * Nearest multiple of 5, halves up (gold 70 → silver 52.5 → 55).
 * @param {number} x
 * @returns {number}
 */
export function roundTo5(x) {
  const r = CHALLENGE_RULES.roundTo;
  return Math.round(x / r) * r;
}

/**
 * The three levels of a month from its base — the average minutes of the months before. No base (null, 0) gives the
 * starter challenge: 200 / 400 / 600 minutes.
 * @param {number|null} base
 * @returns {{ bronze: number, silver: number, gold: number, fallback: boolean }}
 */
export function challengeTargets(base) {
  if (!isNum(base) || base <= 0) return { ...CHALLENGE_RULES.fallback, fallback: true };
  const gold = roundGold(base * CHALLENGE_RULES.factor);
  return { bronze: roundTo5(gold * CHALLENGE_RULES.bronze), silver: roundTo5(gold * CHALLENGE_RULES.silver), gold,
    fallback: false };
}

/**
 * The highest level a value (minutes, or workouts) reaches; null for none.
 * @param {number} value
 * @param {{ bronze: number, silver: number, gold: number }} targets
 * @returns {'bronze'|'silver'|'gold'|null}
 */
export function levelOf(value, targets) {
  let out = null;
  for (const level of LEVELS) if (isNum(value) && value + EPS >= targets[level]) out = level;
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
 * Active seconds per local month (an activity counts in the month it started) and the 1st of the month of the first
 * activity (null without one): every kind, as the weekly goal counts it (activity.goalSec — demos, unknown kinds and a
 * workout's rests add nothing, and a record that adds nothing never starts the first month).
 * @param {object[]} records every saved record, any kind
 * @returns {{ byMonth: Map<string, number>, firstMonth: number|null }} seconds per 'YYYY-MM'
 */
export function monthSeconds(records) {
  const byMonth = new Map();
  let first = null;
  for (const r of Array.isArray(records) ? records : []) {
    const sec = goalSec(r);
    if (!(sec > 0)) continue;
    const key = monthKey(r.startedAt);
    if (key === null) continue;
    if (first === null || r.startedAt < first) first = r.startedAt;
    byMonth.set(key, (byMonth.get(key) ?? 0) + sec);
  }
  return { byMonth, firstMonth: first === null ? null : monthStart(first) };
}

/**
 * One month's challenge. The base is the average over the three months before it, counting only whole months with
 * Momentum: the month of the first activity holds only part of a month and the months before it none, so both are left
 * out. No month left, or no activity in them → the starter challenge. Each month adds its whole minutes, the number the
 * card shows for it, so the average can be checked by hand and a few odd seconds never lift gold a step. `minutes` are
 * the month's so far (activities started that month), not rounded.
 * @param {object[]} records every saved record, any kind
 * @param {number} monthMs any time in the month
 * @param {{ totals?: ReturnType<typeof monthSeconds> }} [opts] totals: precomputed
 * @returns {{ start: number, end: number, key: string, months: number, base: number|null,
 *   targets: { bronze: number, silver: number, gold: number, fallback: boolean }, minutes: number,
 *   level: 'bronze'|'silver'|'gold'|null }}
 */
export function monthChallenge(records, monthMs, { totals = null } = {}) {
  const t = totals ?? monthSeconds(records);
  const start = monthStart(monthMs);
  let sum = 0;
  let months = 0;
  for (let i = 1; i <= CHALLENGE_RULES.months; i += 1) {
    const s = monthStart(start, -i);
    if (t.firstMonth === null || s <= t.firstMonth) continue;   // a partial first month would make gold far too easy
    months += 1;
    sum += Math.floor((t.byMonth.get(monthKey(s)) ?? 0) / 60 + EPS);
  }
  const base = months > 0 && sum > 0 ? sum / months : null;
  const targets = challengeTargets(base);
  const key = monthKey(start);
  const minutes = (t.byMonth.get(key) ?? 0) / 60;
  return { start, end: monthStart(start, 1), key, months, base, targets, minutes, level: levelOf(minutes, targets) };
}

/**
 * The Progress card's challenges: this month (with its days left) and up to `history` months before it, oldest
 * first — only months from the month of the first activity on.
 * @param {object[]} records
 * @param {{ now?: number, history?: number }} [opts]
 * @returns {{ current: object, past: object[] }} monthChallenge() results; current also has daysLeft
 */
export function challengeOverview(records, { now = Date.now(), history = CHALLENGE_RULES.history } = {}) {
  const totals = monthSeconds(records);
  const current = { ...monthChallenge(records, now, { totals }), daysLeft: daysLeft(now) };
  const past = [];
  for (let i = history; i >= 1; i -= 1) {
    const s = monthStart(now, -i);
    if (totals.firstMonth !== null && s >= totals.firstMonth) past.push(monthChallenge(records, s, { totals }));
  }
  return { current, past };
}

/**
 * What an activity did for the challenge of the month it started in: the month's minutes before it (activities of that
 * month started earlier) and with it, and the levels it crossed. Null for a demo, a record that adds no minutes, or one
 * that reached no new level. Deterministic, so the summary and the detail agree at any later time.
 * @param {object} record any kind
 * @param {object[]} records the history (this record in it or not; records started later are ignored)
 * @returns {{ start: number, key: string, targets: object, before: number, after: number, from: string|null,
 *   to: string, crossed: string[] } | null} before / after in minutes, not rounded
 */
export function activityChallenge(record, records) {
  const sec = goalSec(record);
  if (!(sec > 0)) return null;
  const others = (Array.isArray(records) ? records : []).filter((r) => r && r.id !== record.id);
  const month = monthChallenge([...others, record], record.startedAt);
  let beforeSec = 0;
  for (const r of others) {
    if (r.startedAt < record.startedAt && monthKey(r.startedAt) === month.key) beforeSec += goalSec(r);
  }
  const before = beforeSec / 60;
  const after = (beforeSec + sec) / 60;
  const from = levelOf(before, month.targets);
  const to = levelOf(after, month.targets);
  const crossed = LEVELS.slice(LEVELS.indexOf(from) + 1, LEVELS.indexOf(to) + 1);
  if (!crossed.length) return null;
  return { start: month.start, key: month.key, targets: month.targets, before, after, from, to, crossed };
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

// Water (4.0, docs/health/water.md): what a drink entry is, the day's goal and where it comes from, the days against it,
// the streak, when a gentle "that is a lot" is due, and the times of the reminders. Pure: no DOM, no storage, no clock.
// Amounts are millilitres; the rider's units are js/ui's business (js/ui/water-words.js).

import { activeSec, counted, isHand } from './activity.js';
import { byDay, dayKey, dayStreak } from './day.js';
import { entryBase } from './log-entry.js';
import { ageOn } from './settings.js';
import { adultBmi } from './weight.js';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const to50 = (ml) => Math.round(ml / 50) * 50;

/** What was drunk; every drink counts in full towards the day (EFSA 2010: "beverages of all kind"). */
export const DRINKS = Object.freeze(['water', 'tea', 'coffee', 'juice', 'milk', 'soda', 'sport', 'other']);
export const WATER_LIMITS = Object.freeze({ ml: Object.freeze({ min: 10, max: 3000 }) });

/** A day's drinks without a goal of the rider's own: 30 ml per kg of body weight, within these. */
export const WATER_PER_KG = 30;
export const WATER_GOAL = Object.freeze({ min: 1500, max: 3500 });
/** The share of a day's water that comes from drinks; food brings the rest. */
export const DRINK_SHARE = 0.8;
/** EFSA's adequate intake of water by age, drinks and food together (ml a day): up to `to` years. */
export const CHILD_WATER = Object.freeze([
  Object.freeze({ to: 3, male: 1300, female: 1300 }),
  Object.freeze({ to: 8, male: 1600, female: 1600 }),
  Object.freeze({ to: 13, male: 2100, female: 1900 }),
  Object.freeze({ to: 17, male: 2500, female: 2000 }),
]);
/** A workout's extra: 500 ml an hour, at most `extra` a day; a goal with it never passes `total` (ml). */
export const WORKOUT_ML_PER_H = 500;
export const WORKOUT_CAP = Object.freeze({ adult: Object.freeze({ extra: 1500, total: 4000 }),
  minor: Object.freeze({ extra: 1000, total: 3000 }) });
/** A goal counts as reached this much before it (ml): amounts in fluid ounces are rounded, 64 of 64 is all of it. */
export const REACHED_WITHIN = 20;
/** Whether a day's drinks reach its goal, the same everywhere. @param {number} ml @param {number} goal */
export const goalReached = (ml, goal) => ml > 0 && ml >= goal - REACHED_WITHIN;

/** Where the page says "that is a lot": in a day (adult, under 18) and within an hour (ml). */
export const A_LOT = Object.freeze({ adult: 4000, minor: 3000, hour: 1000 });

/** An entry as stored: { id, at, ml, drink }, or null. @param {unknown} e */
export function cleanWater(e) {
  const base = entryBase(e);
  if (!base || typeof e.ml !== 'number' || !(e.ml >= WATER_LIMITS.ml.min && e.ml <= WATER_LIMITS.ml.max)) return null;
  return { ...base, ml: Math.round(e.ml), drink: DRINKS.includes(e.drink) ? e.drink : 'water' };
}

/** The sum of some entries (ml). @param {{ ml: number }[]} entries */
export const totalMl = (entries) => (Array.isArray(entries) ? entries : []).reduce((sum, e) => sum + e.ml, 0);

/** A child's or a teenager's goal for drinks (ml): EFSA's intake for the age, less what food brings. */
export function childGoal(age, sex = null) {
  const row = CHILD_WATER.find((r) => age <= r.to) ?? CHILD_WATER.at(-1);
  const total = sex === 'male' ? row.male : sex === 'female' ? row.female : (row.male + row.female) / 2;
  return to50(total * DRINK_SHARE);
}

/**
 * A day's goal and where it comes from.
 * @param {object|null} settings @param {{ now?: number|null, sec?: number }} [day] now: the age counts at this time
 *   (without it an adult's goal); sec: the day's active time in workouts
 * An own goal under 18 stops at WORKOUT_CAP.minor.total, where the page starts to say that it is a lot.
 * @returns {{ base: number, from: 'own'|'age'|'weight', kg: number, age: number|null, minor: boolean, minutes: number,
 *   extra: number, total: number }} ml; kg: the weight it was worked out from
 */
export function goalParts(settings, { now = null, sec = 0 } = {}) {
  const w = settings?.health?.water;
  const p = settings?.profile;
  const age = isNum(now) ? ageOn(p, now) : null;
  const minor = age !== null && !adultBmi(p, now);
  const kg = isNum(p?.weightKg) ? p.weightKg : 70;
  const own = isNum(w?.goalMl);
  const from = own ? 'own' : minor ? 'age' : 'weight';
  const cap = minor ? WORKOUT_CAP.minor : WORKOUT_CAP.adult;
  const base = own ? (minor ? Math.min(w.goalMl, cap.total) : w.goalMl) : minor ? childGoal(age, p?.sex)
    : Math.min(WATER_GOAL.max, Math.max(WATER_GOAL.min, to50(kg * WATER_PER_KG)));
  const minutes = w?.workouts !== false && isNum(sec) && sec > 0 ? Math.round(sec / 60) : 0;
  const raw = Math.min(cap.extra, to50((minutes / 60) * WORKOUT_ML_PER_H));
  const total = Math.max(base, Math.min(cap.total, base + raw));
  return { base, from, kg, age, minor, minutes, extra: total - base, total };
}

/** The day's goal (ml): goalParts().total. @param {object|null} settings @param {{ now?: number, sec?: number }} [day] */
export const waterGoal = (settings, day = {}) => goalParts(settings, day).total;

/**
 * Active seconds of the workouts of each local day. 4.19.0 (D84): without what was added by hand, which would raise the
 * goal of a day afterwards and so take back a day already reached, and the days in a row; `hand: true` counts it too
 * (how often somebody trains, js/core/setup.js).
 * @param {object[]} records @param {{ hand?: boolean }} [opts] @returns {Map<string, number>}
 */
export function workoutSecByDay(records, { hand = false } = {}) {
  const out = new Map();
  for (const r of Array.isArray(records) ? records : []) {
    if (!counted(r) || (!hand && isHand(r))) continue;
    const key = dayKey(r.startedAt);
    if (key !== null) out.set(key, (out.get(key) ?? 0) + activeSec(r));
  }
  return out;
}

/**
 * Some days against their goals. @param {object[]} entries the log @param {string[]} keys
 * @param {(key: string) => number} goalOf @returns {{ key: string, ml: number, goal: number, met: boolean }[]}
 */
export function waterDays(entries, keys, goalOf) {
  const days = byDay(entries);
  return keys.map((key) => {
    const ml = totalMl(days.get(key));
    const goal = goalOf(key);
    return { key, ml, goal, met: goalReached(ml, goal) };
  });
}

/** Days in a row at the goal, up to today (today still open does not break it). */
export function waterStreak(entries, today, goalOf) {
  const days = byDay(entries);
  return dayStreak((key) => days.has(key) && goalReached(totalMl(days.get(key)), goalOf(key)), today);
}

/** The average of the days with something logged (ml), or null. @param {{ ml: number }[]} days */
export function averageMl(days) {
  const some = days.filter((d) => d.ml > 0);
  return some.length ? Math.round(totalMl(some) / some.length) : null;
}

/** The most drunk within any 60 minutes (ml). @param {{ at: number, ml: number }[]} entries oldest first */
export function fastestHour(entries) {
  let top = 0;
  let sum = 0;
  let from = 0;
  for (const e of Array.isArray(entries) ? entries : []) {
    sum += e.ml;
    while (entries[from].at <= e.at - 3_600_000) {
      sum -= entries[from].ml;
      from += 1;
    }
    top = Math.max(top, sum);
  }
  return top;
}

/** Whether a day's drinks ask for a gentle note: 'hour' (fast), 'day' (much), or null. */
export function tooMuch(entries, { minor = false } = {}) {
  if (totalMl(entries) > (minor ? A_LOT.minor : A_LOT.adult)) return 'day';
  return fastestHour(entries) > A_LOT.hour ? 'hour' : null;
}

/**
 * The reminders' times: from, then every so many minutes, up to `to` (an end before the start: the start alone).
 * @param {{ from: string, to: string, every: number }|null} remind @returns {string[]} 'HH:MM'
 */
export function remindTimes(remind) {
  if (!remind || !(remind.every > 0)) return [];
  const min = (x) => Number(x.slice(0, 2)) * 60 + Number(x.slice(3));
  const two = (n) => String(n).padStart(2, '0');
  const [first, last] = [min(remind.from), min(remind.to)];
  const out = [];
  for (let m = first; m === first || m <= last; m += remind.every) out.push(`${two(Math.floor(m / 60))}:${two(m % 60)}`);
  return out;
}

// Food and calories (4.0): what a food entry is, a food of the rider's own, and the sums of a day. Pure: no DOM, no
// storage, no clock. Energy in kcal, nutrients in grams.

import { entryBase } from './log-entry.js';
import { DAY_MS, dayKey, momentOn, ofDay, shiftDay } from './day.js';

export const MEALS = Object.freeze(['breakfast', 'lunch', 'dinner', 'snack']);
/** What an amount counts: grams, millilitres, pieces or portions. */
export const FOOD_UNITS = Object.freeze(['g', 'ml', 'piece', 'portion']);
/** Where the numbers come from: the built-in list, the rider's own, Open Food Facts, an AI estimate, typed in. */
export const FOOD_SOURCES = Object.freeze(['list', 'own', 'off', 'ai', 'quick']);
/** The nutrients an entry keeps besides kcal (g; null: not known). */
export const NUTRIENTS = Object.freeze(['protein', 'carbs', 'fat', 'fiber', 'sugar', 'salt']);
export const FOOD_LIMITS = Object.freeze({ kcal: 10_000, grams: 2000, amount: 10_000, name: 80 });

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const num = (v, max, digits = 1) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max
  ? Math.round(v * 10 ** digits) / 10 ** digits : null);
const nameOf = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, FOOD_LIMITS.name) : '');

/** Energy and nutrients, cleaned: { kcal, protein, carbs, fat, fiber, sugar, salt } (null: not known), or null without kcal. */
export function cleanNutrition(n) {
  const kcal = num(isObj(n) ? n.kcal : null, FOOD_LIMITS.kcal, 0);
  if (kcal === null) return null;
  return { kcal, ...Object.fromEntries(NUTRIENTS.map((k) => [k, num(n[k], FOOD_LIMITS.grams)])) };
}

/**
 * A food entry as stored, or null: { id, at, meal, name, amount, unit, n, src, ref } — `n` for the whole entry, `ref`
 * the food it came from (a list id, an own food's id, a barcode) or null. @param {unknown} e
 */
export function cleanFood(e) {
  const base = entryBase(e);
  const n = base ? cleanNutrition(e.n) : null;
  const name = base ? nameOf(e.name) : '';
  if (!n || !name) return null;
  return {
    ...base,
    meal: MEALS.includes(e.meal) ? e.meal : 'snack',
    name,
    amount: num(e.amount, FOOD_LIMITS.amount, 2),
    unit: FOOD_UNITS.includes(e.unit) ? e.unit : 'portion',
    n,
    src: FOOD_SOURCES.includes(e.src) ? e.src : 'quick',
    ref: typeof e.ref === 'string' && e.ref.length > 0 && e.ref.length <= 60 ? e.ref : null,
  };
}

/** A saved meal names at most this many foods. */
export const PARTS_MAX = 30;

/**
 * A food of the rider's own as stored, or null: { id, at, name, per, unit, n, code, parts } — `n` for `per` of `unit`
 * (100 g, 1 piece…), `code` its barcode or null, `parts` the names of the foods a saved meal was made of (else []).
 * @param {unknown} e
 */
export function cleanMyFood(e) {
  const base = entryBase(e);
  const n = base ? cleanNutrition(e.n) : null;
  const name = base ? nameOf(e.name) : '';
  if (!n || !name) return null;
  const per = num(e.per, FOOD_LIMITS.amount, 2);
  return { ...base, name, per: per ? per : 100, unit: FOOD_UNITS.includes(e.unit) ? e.unit : 'g', n,
    code: typeof e.code === 'string' && /^\d{6,14}$/.test(e.code) ? e.code : null,
    parts: Array.isArray(e.parts) ? e.parts.map(nameOf).filter(Boolean).slice(0, PARTS_MAX) : [] };
}

/** The sums of some entries: kcal and each nutrient (not known counts as 0). @param {{ n: object }[]} entries */
export function sumFood(entries) {
  const out = { kcal: 0, ...Object.fromEntries(NUTRIENTS.map((k) => [k, 0])) };
  for (const e of Array.isArray(entries) ? entries : []) {
    out.kcal += e.n.kcal;
    for (const k of NUTRIENTS) out[k] += e.n[k] ?? 0;
  }
  return out;
}

// ---- an amount of a food ------------------------------------------------------------------------------------------

/**
 * A food that can be eaten, whatever it comes from (the built-in list, an own food, Open Food Facts, an entry):
 * `n` is for `per` of `unit` (100 g, 100 ml, 1 piece…); `each`: what one piece or portion weighs, when that is known;
 * `usual`: the amount offered first; `est`: the numbers are worked out, not measured.
 * @typedef {{ src: string, ref: string|null, name: string, brand?: string, per: number, unit: string, n: object,
 *   each: { unit: 'piece'|'portion', amount: number }|null, usual: { amount: number, unit: string }, code?: string|null,
 *   est?: boolean }} Food
 */

/** Energy and nutrients times a factor (null stays null). @param {object} n @param {number} factor */
export function scaleNutrition(n, factor) {
  const f = typeof factor === 'number' && Number.isFinite(factor) && factor > 0 ? factor : 0;
  return { kcal: n.kcal * f, ...Object.fromEntries(NUTRIENTS.map((k) => [k, n[k] === null || n[k] === undefined ? null : n[k] * f])) };
}

/** The units a food can be counted in: its own, and its piece or portion when that one's weight is known. @param {Food} food */
export const unitsOfFood = (food) => (food.each && food.each.unit !== food.unit ? [food.unit, food.each.unit] : [food.unit]);

/** An amount in the food's own unit (2 pieces of 150 g → 300), or null. @param {Food} food @param {number} amount @param {string} unit */
export function baseAmount(food, amount, unit) {
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) return null;
  if (unit === food.unit) return amount;
  return food.each?.unit === unit ? amount * food.each.amount : null;
}

/** Energy and nutrients of an amount of a food, cleaned, or null. @param {Food} food @param {number} amount @param {string} unit */
export function nutritionOf(food, amount, unit) {
  const base = baseAmount(food, amount, unit);
  return base === null ? null : cleanNutrition(scaleNutrition(food.n, base / food.per));
}

/** kcal of 100 g or 100 ml (null when the food is counted in pieces or portions). @param {Food} food */
export const kcalPer100 = (food) => (food.unit === 'g' || food.unit === 'ml' ? Math.round((food.n.kcal * 100) / food.per) : null);

/** An own food as a Food. @param {object} my cleanMyFood's shape @returns {Food} */
export function foodOfMine(my) {
  return { src: 'own', ref: my.id, name: my.name, per: my.per, unit: my.unit, n: my.n, each: null,
    usual: { amount: my.per, unit: my.unit }, code: my.code };
}

/** An entry as a Food: its own amount is the measure, so changing the amount scales it. @param {object} e @returns {Food} */
export function foodOfEntry(e) {
  const amount = e.amount && e.amount > 0 ? e.amount : 1;
  return { src: e.src, ref: e.ref, name: e.name, per: amount, unit: e.unit, n: e.n, each: null, usual: { amount, unit: e.unit } };
}

// ---- the day's meals ----------------------------------------------------------------------------------------------

/** The meal a time belongs to: breakfast 4:00–10:30, lunch 11–15, dinner 18–23, else a snack. @param {number} at ms */
export function mealAt(at) {
  const d = new Date(at);
  const h = d.getHours() + d.getMinutes() / 60;
  if (h >= 4 && h < 10.5) return 'breakfast';
  if (h >= 11 && h < 15) return 'lunch';
  return h >= 18 && h < 23 ? 'dinner' : 'snack';
}

/** The usual hour of a meal, for a food added to another day or meal. */
const MEAL_HOURS = Object.freeze({ breakfast: 8, lunch: 12.5, dinner: 19, snack: 16 });

/**
 * The time a new entry starts with: now when that is the day and the meal's time, else the day at the meal's usual
 * hour, never later than now. @param {{ day: string, meal: string|null, now: number }} o
 */
export function mealMoment({ day, meal, now }) {
  const today = day === dayKey(now);
  if (today && (!meal || mealAt(now) === meal)) return now;
  if (!meal) return momentOn(day, now);
  const d = new Date(momentOn(day, now));
  const hour = MEAL_HOURS[meal] ?? 12;
  // the seconds stay, so foods added one after the other keep their order
  d.setHours(Math.floor(hour), Math.round((hour % 1) * 60));
  return Math.min(now, d.getTime());
}

/** A day's entries of one meal, oldest first. @param {object[]} entries @param {string} day @param {string} meal */
export const mealOf = (entries, day, meal) => ofDay(entries, day).filter((e) => e.meal === meal);

/**
 * The latest earlier day (at most `back` days before) on which a meal was logged: { key, list }, or null.
 * @param {object[]} entries @param {{ day: string, meal: string, back?: number }} o
 */
export function lastMeal(entries, { day, meal, back = 7 }) {
  for (let i = 1; i <= back; i += 1) {
    const key = shiftDay(day, -i);
    const list = mealOf(entries, key, meal);
    if (list.length) return { key, list };
  }
  return null;
}

/**
 * Copies of entries for another day (without ids): same food, amount and meal, the same time of day, never later than
 * now. @param {object[]} list @param {{ day: string, now: number }} o
 */
export function copyEntries(list, { day, now }) {
  return list.map((e) => {
    const from = new Date(e.at);
    const to = new Date(momentOn(day, now));
    to.setHours(from.getHours(), from.getMinutes(), 0, 0);
    const { id, ...rest } = e;
    return { ...rest, at: Math.min(now, to.getTime()) };
  });
}

/**
 * Some foods of a meal as one own food: one portion, their sums, their names. A nutrient counts as known when it is for
 * nearly all of the meal's energy; else it stays unknown: a sum that is too low would read as a fact.
 * @param {object[]} list @param {string} name
 */
export function mealAsFood(list, name) {
  const n = sumFood(list);
  for (const k of NUTRIENTS) {
    const without = list.filter((e) => e.n[k] === null);
    if (without.length && (n.kcal <= 0 || sumFood(without).kcal > 0.1 * n.kcal)) n[k] = null;
  }
  return { name, per: 1, unit: 'portion', n, code: null, parts: list.map((e) => e.name) };
}

// ---- what was eaten often -----------------------------------------------------------------------------------------

const keyOf = (e) => (e.ref ? `${e.src}:${e.ref}` : `${e.unit}:${e.name.toLowerCase()}`);

/**
 * The foods logged most, lately and at this meal first: a time counts less the longer ago it is (half after 30 days)
 * and double at the meal being filled. @param {object[]} entries
 * @param {{ now: number, meal?: string|null, limit?: number, days?: number }} o
 * @returns {{ key: string, entry: object, count: number, score: number }[]} entry: the latest one (its amount is the usual one)
 */
export function frequentFoods(entries, { now, meal = null, limit = 30, days = 180 }) {
  const out = new Map();
  for (const e of Array.isArray(entries) ? entries : []) {
    const age = (now - e.at) / DAY_MS;
    if (age > days || age < -1) continue;
    const key = keyOf(e);
    const x = out.get(key) ?? { key, entry: e, count: 0, score: 0 };
    x.count += 1;
    x.score += 0.5 ** (Math.max(0, age) / 30) * (meal && e.meal === meal ? 2 : 1);
    if (e.at >= x.entry.at) x.entry = e;
    out.set(key, x);
  }
  return [...out.values()].sort((a, b) => b.score - a.score || b.entry.at - a.entry.at).slice(0, limit);
}

// ---- looking back -------------------------------------------------------------------------------------------------

/** Each day's sums, null for a day without food. @param {object[]} entries @param {string[]} keys */
export function foodDays(entries, keys) {
  return keys.map((key) => {
    const list = ofDay(entries, key);
    return { key, sum: list.length ? sumFood(list) : null, count: list.length };
  });
}

/**
 * The average kcal of the days with food among the 30 before `today` (today is not over yet, a day without food was not
 * logged): { kcal, days }, or null. @param {object[]} entries @param {string} today
 */
export function averageKcal(entries, today, days = 30) {
  const keys = Array.from({ length: days }, (_, i) => shiftDay(today, -(i + 1)));
  const full = foodDays(entries, keys).filter((d) => d.sum);
  return full.length ? { kcal: Math.round(full.reduce((s, d) => s + d.sum.kcal, 0) / full.length), days: full.length } : null;
}

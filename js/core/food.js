// Food and calories (4.0): what a food entry is, a food of the rider's own, and the sums of a day. Pure: no DOM, no
// storage, no clock. Energy in kcal, nutrients in grams.

import { entryBase } from './log-entry.js';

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

/**
 * A food of the rider's own as stored, or null: { id, at, name, per, unit, n, code } — `n` for `per` of `unit`
 * (100 g, 1 piece…), `code` its barcode or null. @param {unknown} e
 */
export function cleanMyFood(e) {
  const base = entryBase(e);
  const n = base ? cleanNutrition(e.n) : null;
  const name = base ? nameOf(e.name) : '';
  if (!n || !name) return null;
  const per = num(e.per, FOOD_LIMITS.amount, 2);
  return { ...base, name, per: per ? per : 100, unit: FOOD_UNITS.includes(e.unit) ? e.unit : 'g', n,
    code: typeof e.code === 'string' && /^\d{6,14}$/.test(e.code) ? e.code : null };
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

// Water (4.0): what a drink entry is, and the day's total against the goal. Pure: no DOM, no storage, no clock.
// Amounts are millilitres; the rider's units are js/ui's business.

import { entryBase } from './log-entry.js';

/** What was drunk; every drink counts in full towards the day. */
export const DRINKS = Object.freeze(['water', 'tea', 'coffee', 'juice', 'milk', 'soda', 'sport', 'other']);
export const WATER_LIMITS = Object.freeze({ ml: Object.freeze({ min: 10, max: 3000 }) });
/** A day's drinks without a goal of the rider's own: 30 ml per kg of body weight, within these. */
export const WATER_PER_KG = 30;
export const WATER_GOAL = Object.freeze({ min: 1500, max: 3500 });

/** An entry as stored: { id, at, ml, drink }, or null. @param {unknown} e */
export function cleanWater(e) {
  const base = entryBase(e);
  if (!base || typeof e.ml !== 'number' || !(e.ml >= WATER_LIMITS.ml.min && e.ml <= WATER_LIMITS.ml.max)) return null;
  return { ...base, ml: Math.round(e.ml), drink: DRINKS.includes(e.drink) ? e.drink : 'water' };
}

/** The sum of some entries (ml). @param {{ ml: number }[]} entries */
export const totalMl = (entries) => (Array.isArray(entries) ? entries : []).reduce((sum, e) => sum + e.ml, 0);

/** The day's goal (ml): the rider's own, else from the weight, to the next 50 ml. @param {object|null} settings */
export function waterGoal(settings) {
  const own = settings?.health?.water?.goalMl;
  if (typeof own === 'number') return own;
  const kg = settings?.profile?.weightKg;
  const raw = (typeof kg === 'number' ? kg : 70) * WATER_PER_KG;
  return Math.min(WATER_GOAL.max, Math.max(WATER_GOAL.min, Math.round(raw / 50) * 50));
}

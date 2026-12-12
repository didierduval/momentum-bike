// Settings of the food tracker (4.0): settings.health.food, one value (one cloud doc). Pure and import-free, so
// js/core/settings.js can read it while it loads.

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const inRange = (v, min, max) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;

export const FOOD_DEFAULTS = Object.freeze({
  goalKcal: null,   // a goal of the rider's own (1000–6000 kcal a day); null: worked out from the profile
});

/** @param {unknown} raw @returns {typeof FOOD_DEFAULTS} */
export function validateFoodSettings(raw) {
  const s = isObj(raw) ? raw : {};
  return { goalKcal: inRange(s.goalKcal, 1000, 6000) ? Math.round(s.goalKcal) : null };
}

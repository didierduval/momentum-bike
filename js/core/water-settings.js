// Settings of the water tracker (4.0): settings.health.water, one value (one cloud doc). Pure and import-free, so
// js/core/settings.js can read it while it loads.

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const inRange = (v, min, max) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;

export const WATER_DEFAULTS = Object.freeze({
  goalMl: null,     // a goal of the rider's own (500–6000 ml); null: worked out from the weight and the day's workouts
  glassMl: 250,     // what one tap on + adds (50–1500 ml)
});

/** @param {unknown} raw @returns {typeof WATER_DEFAULTS} */
export function validateWaterSettings(raw) {
  const s = isObj(raw) ? raw : {};
  return {
    goalMl: inRange(s.goalMl, 500, 6000) ? Math.round(s.goalMl) : null,
    glassMl: inRange(s.glassMl, 50, 1500) ? Math.round(s.glassMl) : WATER_DEFAULTS.glassMl,
  };
}

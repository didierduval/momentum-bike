// Settings of the water tracker (4.0): settings.health.water, one value (one cloud doc). Pure and import-free, so
// js/core/settings.js can read it while it loads.

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const inRange = (v, min, max) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** What the settings take (ml). */
export const WATER_SETTING_LIMITS = Object.freeze({ goalMl: Object.freeze({ min: 500, max: 6000 }),
  glassMl: Object.freeze({ min: 50, max: 1500 }) });
/** Minutes between two reminders. */
export const REMIND_EVERY = Object.freeze([60, 90, 120, 180, 240]);
/** The reminders a new sheet starts with. */
export const REMIND_START = Object.freeze({ from: '09:00', to: '19:00', every: 120 });

export const WATER_DEFAULTS = Object.freeze({
  goalMl: null,     // a goal of the rider's own (500–6000 ml); null: worked out from the weight (or the age)
  glassMl: 250,     // what one tap on + adds (50–1500 ml)
  quickMl: null,    // the two other quick amounts [ml, ml]; null: a small glass and a bottle (js/ui/water-words.js)
  workouts: true,   // a day's workouts raise its goal
  remind: null,     // the reminders handed to a calendar last, or (4.1) kept by the phone: { from, to, every }; null: none
});

function remindOf(v) {
  if (!isObj(v) || !TIME_RE.test(v.from ?? '') || !TIME_RE.test(v.to ?? '') || !REMIND_EVERY.includes(v.every)) return null;
  return { from: v.from, to: v.to, every: v.every };
}

/** @param {unknown} raw @returns {typeof WATER_DEFAULTS} */
export function validateWaterSettings(raw) {
  const s = isObj(raw) ? raw : {};
  const { goalMl, glassMl } = WATER_SETTING_LIMITS;
  const quick = Array.isArray(s.quickMl) && s.quickMl.length === 2
    && s.quickMl.every((v) => inRange(v, glassMl.min, glassMl.max)) ? s.quickMl.map(Math.round) : null;
  return {
    goalMl: inRange(s.goalMl, goalMl.min, goalMl.max) ? Math.round(s.goalMl) : null,
    glassMl: inRange(s.glassMl, glassMl.min, glassMl.max) ? Math.round(s.glassMl) : WATER_DEFAULTS.glassMl,
    quickMl: quick,
    workouts: typeof s.workouts === 'boolean' ? s.workouts : WATER_DEFAULTS.workouts,
    remind: remindOf(s.remind),
  };
}

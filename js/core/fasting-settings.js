// Settings of the fasting tracker (4.0): settings.health.fasting, one value (one cloud doc). Pure and import-free, so
// js/core/settings.js can read it while it loads.

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** The ready-made plans: hours without food : hours to eat. */
export const FAST_PLANS = Object.freeze(['12:12', '13:11', '14:10', '16:8', '18:6', '20:4']);

export const FASTING_DEFAULTS = Object.freeze({
  plan: '14:10',    // a FAST_PLANS key (gentle to start with), or 'own' with ownHours
  ownHours: null,   // hours without food of a plan of the rider's own (10–23)
});

/** @param {unknown} raw @returns {typeof FASTING_DEFAULTS} */
export function validateFastingSettings(raw) {
  const s = isObj(raw) ? raw : {};
  const ownHours = typeof s.ownHours === 'number' && s.ownHours >= 10 && s.ownHours <= 23 ? Math.round(s.ownHours * 2) / 2
    : null;
  const plan = FAST_PLANS.includes(s.plan) || (s.plan === 'own' && ownHours !== null) ? s.plan : FASTING_DEFAULTS.plan;
  return { plan, ownHours };
}

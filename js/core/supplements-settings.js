// Settings of the vitamin and supplement tracker (4.0): settings.health.supplements, one value (one cloud doc). The
// rider's list itself is a log of its own (ctx.health.supplements). Pure and import-free, so js/core/settings.js can
// read it while it loads.

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** How many days ahead "running low" can be said. */
export const LOW_DAYS = Object.freeze([3, 7, 14, 30]);

export const SUPPLEMENTS_DEFAULTS = Object.freeze({
  lowStock: true,   // say when a pack runs low
  lowDays: 7,       // … this many days before it is empty
});

/** @param {unknown} raw @returns {typeof SUPPLEMENTS_DEFAULTS} */
export function validateSupplementsSettings(raw) {
  const s = isObj(raw) ? raw : {};
  return { lowStock: typeof s.lowStock === 'boolean' ? s.lowStock : SUPPLEMENTS_DEFAULTS.lowStock,
    lowDays: LOW_DAYS.includes(s.lowDays) ? s.lowDays : SUPPLEMENTS_DEFAULTS.lowDays };
}

// Settings of the height tracker (4.0): settings.health.height, one value (one cloud doc). The people measured and
// their heights are logs of their own (ctx.health.people, ctx.health.heights). Pure and import-free, so
// js/core/settings.js can read it while it loads.

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

export const HEIGHT_DEFAULTS = Object.freeze({
  person: null,   // the person the page opens with (a ctx.health.people id); null: the rider
});

/** @param {unknown} raw @returns {typeof HEIGHT_DEFAULTS} */
export function validateHeightSettings(raw) {
  const s = isObj(raw) ? raw : {};
  return { person: typeof s.person === 'string' && s.person.length > 0 && s.person.length <= 40 ? s.person : null };
}

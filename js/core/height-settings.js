// Settings of the height tracker (4.0): settings.health.height, one value (one cloud doc). The people measured and
// their heights are logs of their own (ctx.health.people, ctx.health.heights). Pure and import-free, so
// js/core/settings.js can read it while it loads.

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** A parent's height, and the profile's: 120–230 cm, kept to a tenth. */
export const PARENT_CM = Object.freeze({ min: 120, max: 230 });

/** A parent's height as stored (cm, a tenth), or null. @param {unknown} v */
export function parentCm(v) {
  return typeof v === 'number' && v >= PARENT_CM.min && v <= PARENT_CM.max ? Math.round(v * 10) / 10 : null;
}

export const HEIGHT_DEFAULTS = Object.freeze({
  person: null,   // the person the page opens with (a ctx.health.people id); null: the rider
  motherCm: null, // the rider's own parents, for "how tall might I be": null until asked
  fatherCm: null,
  kept: null,     // the profile's height before the rider's first own one in the log: { cm, set }, given back when that goes
});

/** @param {unknown} raw @returns {typeof HEIGHT_DEFAULTS} */
export function validateHeightSettings(raw) {
  const s = isObj(raw) ? raw : {};
  return { person: typeof s.person === 'string' && s.person.length > 0 && s.person.length <= 40 ? s.person : null,
    motherCm: parentCm(s.motherCm), fatherCm: parentCm(s.fatherCm),
    kept: isObj(s.kept) && parentCm(s.kept.cm) !== null ? { cm: parentCm(s.kept.cm), set: s.kept.set === true } : null };
}

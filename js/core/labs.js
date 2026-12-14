// Blood results (4.9, ARCHITECTURE §10 D72, docs/health/setup.md): what stands on the rider's own paper from the
// laboratory — a test, its value and unit, the laboratory's own range, the day — typed by hand and kept as a log (D59).
// The app says only whether a value lies inside, below or above that range, and to talk about it with a doctor: no
// meaning, no dose, no other range than the paper's, and no line from one laboratory to another, because their ranges
// differ (MedlinePlus). For adults only. Pure: no DOM, no storage, no clock.

import { entryBase } from './log-entry.js';

/** The tests with a name of their own here, and the units laboratories print them in. 'own': any other, named by the rider. */
export const LAB_TESTS = Object.freeze(['vitD', 'b12', 'ferritin', 'folate', 'own']);
export const LAB_UNITS = Object.freeze({
  vitD: Object.freeze(['ng/mL', 'nmol/L', 'µg/L']),
  b12: Object.freeze(['pg/mL', 'pmol/L', 'ng/L']),
  ferritin: Object.freeze(['ng/mL', 'µg/L']),
  folate: Object.freeze(['ng/mL', 'nmol/L', 'µg/L']),
  own: Object.freeze([]),
});
export const LAB_LIMITS = Object.freeze({ value: 1_000_000, name: 40, unit: 12 });

const textOf = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
/** A number of the paper: zero or more, four decimals; null when there is none. */
const numberOf = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= LAB_LIMITS.value ? Math.round(v * 1e4) / 1e4 : null);

/**
 * A result as stored, or null: { id, at, test, name, value, unit, low, high } — `name` only for 'own'; `low` and `high` the
 * laboratory's range, each null where the paper gives none (a low end that is not below the high one drops both).
 * @param {unknown} e
 */
export function cleanLab(e) {
  const base = entryBase(e);
  const value = base ? numberOf(e.value) : null;
  if (value === null) return null;
  const name = textOf(e.name, LAB_LIMITS.name);
  const test = LAB_TESTS.includes(e.test) && e.test !== 'own' ? e.test : name ? 'own' : null;
  if (!test) return null;
  const [low, high] = [numberOf(e.low), numberOf(e.high)];
  const wrong = low !== null && high !== null && low >= high;
  return { ...base, test, name: test === 'own' ? name : '', value, unit: textOf(e.unit, LAB_LIMITS.unit),
    low: wrong ? null : low, high: wrong ? null : high };
}

/** Where a value lies against the laboratory's own range; null when the paper gave none. @returns {'below'|'inside'|'above'|null} */
export function labState(e) {
  if (!e || (e.low === null && e.high === null)) return null;
  if (e.low !== null && e.value < e.low) return 'below';
  return e.high !== null && e.value > e.high ? 'above' : 'inside';
}

/** The newest result of each test, in LAB_TESTS order, the rider's own ones after them by name. @param {object[]} entries oldest first */
export function latestLabs(entries) {
  const last = new Map();
  for (const e of Array.isArray(entries) ? entries : []) last.set(e.test === 'own' ? `own:${e.name.toLowerCase()}` : e.test, e);
  return [...last.values()].sort((a, b) => LAB_TESTS.indexOf(a.test) - LAB_TESTS.indexOf(b.test) || a.name.localeCompare(b.name));
}

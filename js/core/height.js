// Height (4.0): the people measured and their heights. Pure: no DOM, no storage, no clock. Heights in cm.

import { entryBase } from './log-entry.js';
import { LIMITS, parseIsoDate } from './settings.js';

export const HEIGHT_LIMITS = Object.freeze({ cm: Object.freeze({ min: 40, max: 230 }) });
/** The person a height without one belongs to: the rider. */
export const ME = 'me';

/**
 * A person as stored, or null: { id, at, name, sex, birthDate } — the growing people of the family besides the rider,
 * whose name, sex and date of birth are the profile's. @param {unknown} e
 */
export function cleanPerson(e) {
  const base = entryBase(e);
  const name = base && typeof e.name === 'string' ? e.name.replace(/\s+/g, ' ').trim().slice(0, 30) : '';
  if (!name) return null;
  return { ...base, name, sex: e.sex === 'f' || e.sex === 'm' ? e.sex : null,
    birthDate: parseIsoDate(e.birthDate) ? e.birthDate : null };
}

/** A height as stored, or null: { id, at, who, cm } — `who` a person's id or 'me'. @param {unknown} e */
export function cleanHeight(e) {
  const base = entryBase(e);
  const { min, max } = HEIGHT_LIMITS.cm;
  if (!base || typeof e.cm !== 'number' || !(e.cm >= min && e.cm <= max)) return null;
  return { ...base, who: typeof e.who === 'string' && e.who && e.who.length <= 40 ? e.who : ME, cm: Math.round(e.cm * 10) / 10 };
}

/**
 * The profile height the rider's own latest height asks for (cm, a tenth), or null when it is the one the profile has or
 * there is none: js/app.js saves it on the 'heights' event, so BMI and calories follow.
 * @param {object[]} entries @param {number|null|undefined} profileCm
 */
export function profileHeightFromLog(entries, profileCm) {
  const last = heightsOf(entries, ME).at(-1);
  const { min, max } = LIMITS.heightCm;
  return last && last.cm >= min && last.cm <= max && last.cm !== profileCm ? last.cm : null;
}

/** One person's heights, oldest first. @param {object[]} entries @param {string} [who] */
export const heightsOf = (entries, who = ME) => (Array.isArray(entries) ? entries : []).filter((e) => e.who === who);

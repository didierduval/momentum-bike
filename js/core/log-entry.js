// What every entry of a health log has (4.0, ARCHITECTURE §10 D59): an id and a time, checked the same way for every
// tracker, and how an id is made. Each tracker's `clean(entry)` starts with entryBase(). Pure.

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
/** Entry times end before 1 Jan 2200 (as the weight log's). */
export const ENTRY_TIME_MAX = Date.UTC(2200, 0, 1);
/** Entry ids: 1–40 characters. */
export const ID_MAX = 40;

/**
 * What every entry has: a string id (1–40) and a time in (0, ENTRY_TIME_MAX), rounded to the ms; null without them.
 * @param {unknown} e @returns {{ id: string, at: number }|null}
 */
export function entryBase(e) {
  if (!isObj(e) || typeof e.id !== 'string' || !e.id || e.id.length > ID_MAX) return null;
  if (!isNum(e.at) || e.at <= 0 || e.at >= ENTRY_TIME_MAX) return null;
  return { id: e.id, at: Math.round(e.at) };
}

/**
 * A new entry's id: a letter, its time and four random characters (base 36) — unique enough for one person's log and
 * the same on every device. @param {string} letter @param {number} at @param {() => number} [rnd]
 */
export function newEntryId(letter, at, rnd = Math.random) {
  const tail = Math.floor(Math.min(0.999999, Math.max(0, rnd())) * 36 ** 4).toString(36).padStart(4, '0');
  return `${letter}${Math.round(isNum(at) ? Math.abs(at) : 0).toString(36)}${tail}`;
}

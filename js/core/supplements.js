// Vitamins and supplements (4.0): the rider's list, the doses taken, and what is due today. Pure: no DOM, no storage,
// no clock.

import { entryBase } from './log-entry.js';
import { dayKey } from './day.js';

export const DOSE_UNITS = Object.freeze(['tablet', 'capsule', 'drop', 'ml', 'g', 'mg', 'µg', 'IU', 'scoop', 'spray']);
const nameOf = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 60) : '');
const num = (v, max) => (typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= max ? Math.round(v * 100) / 100 : null);
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * A supplement of the rider's list as stored, or null: { id, at, name, dose, unit, times, days, off } — `times` the
 * times of day to take it ('08:00'; none: once, any time), `days` weekdays 0 (Sunday) – 6, null every day, `off` put
 * aside. @param {unknown} e
 */
export function cleanSupplement(e) {
  const base = entryBase(e);
  const name = base ? nameOf(e.name) : '';
  if (!name) return null;
  const times = [...new Set((Array.isArray(e.times) ? e.times : []).filter((x) => typeof x === 'string' && TIME_RE.test(x)))]
    .sort().slice(0, 6);
  const days = Array.isArray(e.days) ? [...new Set(e.days.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort() : [];
  return { ...base, name, dose: num(e.dose, 100_000), unit: DOSE_UNITS.includes(e.unit) ? e.unit : 'tablet', times,
    days: days.length && days.length < 7 ? days : null, off: e.off === true };
}

/**
 * A dose as stored, or null: { id, at, sid, day, time, skipped } — `sid` the supplement, `day` and `time` the dose of the
 * plan it answers (time '' without one), `skipped` left out on purpose. @param {unknown} e
 */
export function cleanDose(e) {
  const base = entryBase(e);
  if (!base || typeof e.sid !== 'string' || !e.sid || e.sid.length > 40) return null;
  return { ...base, sid: e.sid, day: /^\d{4}-\d{2}-\d{2}$/.test(e.day ?? '') ? e.day : dayKey(base.at),
    time: typeof e.time === 'string' && TIME_RE.test(e.time) ? e.time : '', skipped: e.skipped === true };
}

/**
 * A day's doses, by time: { sup, time, dose } — `dose` the one taken (or skipped), else null.
 * @param {object[]} list the supplements @param {object[]} doses @param {string} day 'YYYY-MM-DD'
 */
export function dosesOn(list, doses, day) {
  const [y, m, d] = day.split('-').map(Number);
  const weekday = new Date(y, m - 1, d).getDay();
  const mine = (Array.isArray(doses) ? doses : []).filter((x) => x.day === day);
  return (Array.isArray(list) ? list : []).filter((s) => !s.off && (s.days === null || s.days.includes(weekday)))
    .flatMap((sup) => (sup.times.length ? sup.times : ['']).map((time) => ({ sup, time,
      dose: mine.find((x) => x.sid === sup.id && x.time === time) ?? null })))
    .sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : a.sup.at - b.sup.at));
}

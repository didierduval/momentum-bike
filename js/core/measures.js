// Body measurements (4.7, ARCHITECTURE §10 D70, docs/health/measures.md): the tape measure's log — a time and one to
// seven places of the body, in cm. A waist lives in two logs and is read as one: those typed in a weigh-in stay in the
// weight log, where older versions of Momentum look for them, and valuesOf() puts both in the order of time; nothing is
// copied. Also what a place did in the last 90 days, the log's rows, and which places the sheet shows at once. Pure: no
// DOM, no storage, no clock (callers pass times); the rider's units and all words are js/ui's business.

import { DAY_MS } from './day.js';
import { entryBase } from './log-entry.js';
import { LIMITS } from './settings.js';

/** The places a tape goes round, in the order of the page and the sheet. */
export const PLACES = Object.freeze(['waist', 'chest', 'arm', 'hips', 'thigh', 'calf', 'neck']);
/** The places the sheet shows at once; the others stand under "More places" until they are measured. */
export const OPEN_PLACES = Object.freeze(['waist', 'chest', 'arm']);
/** Changes are told over this many days (body fat's too). */
export const CHANGE_DAYS = 90;

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const tenth = (v) => Math.round(v * 10) / 10;
/** A place's field in an entry and its range in LIMITS: 'waist' → 'waistCm'. @param {string} place */
export const fieldOf = (place) => `${place}Cm`;

/**
 * A measuring as stored, or null: { id, at, waistCm, chestCm, armCm, hipsCm, thighCm, calfCm, neckCm } — cm to the
 * millimetre, null where no tape went; at least one place. @param {unknown} e
 */
export function cleanMeasure(e) {
  const out = entryBase(e);
  if (!out) return null;
  for (const key of PLACES.map(fieldOf)) {
    const v = e[key];
    out[key] = isNum(v) && v >= LIMITS[key].min && v <= LIMITS[key].max ? tenth(v) : null;
  }
  return PLACES.some((p) => out[fieldOf(p)] !== null) ? out : null;
}

/**
 * Every value of a place, oldest first: the measurings', and for the waist those typed in a weigh-in too.
 * @param {string} place @param {{ entries?: object[] }|null|undefined} weights the weight log
 * @param {object[]} measures the entries of the `measures` log
 * @returns {{ id: string, at: number, cm: number, log: 'weights'|'measures' }[]}
 */
export function valuesOf(place, weights, measures) {
  const key = fieldOf(place);
  const of = (list, log) => (Array.isArray(list) ? list : []).filter((e) => isNum(e?.[key]))
    .map((e) => ({ id: e.id, at: e.at, cm: e[key], log }));
  return [...(place === 'waist' ? of(weights?.entries, 'weights') : []), ...of(measures, 'measures')]
    .sort((a, b) => a.at - b.at);   // at the same moment the measuring is the newer one
}

/** Every waist, oldest first, from both logs: whatever reads a waist asks here. */
export const waistsOf = (weights, measures) => valuesOf('waist', weights, measures);

/** The places that were measured at least once, in the page's order. */
export const placesOf = (weights, measures) => PLACES.filter((p) => valuesOf(p, weights, measures).length > 0);

/**
 * What changed since the first value of the last 90 days: { cm, since }; null with fewer than two values in them.
 * @param {{ at: number, cm: number }[]} values oldest first @param {number} now
 */
export function changeOf(values, now) {
  const recent = values.filter((x) => x.at >= now - CHANGE_DAYS * DAY_MS);
  return recent.length < 2 ? null : { cm: tenth(recent.at(-1).cm - recent[0].cm), since: recent[0].at };
}

/**
 * The log's rows, newest first: every measuring, and every weigh-in with a waist (its row holds the waist alone).
 * @returns {{ id: string, at: number, log: 'weights'|'measures', entry: object, values: { place: string, cm: number }[] }[]}
 */
export function measureRows(weights, measures) {
  const of = (list, log, places) => (Array.isArray(list) ? list : []).map((entry) => ({ id: entry.id, at: entry.at, log, entry,
    values: places.filter((p) => isNum(entry[fieldOf(p)])).map((place) => ({ place, cm: entry[fieldOf(place)] })) }));
  return [...of(weights?.entries, 'weights', ['waist']), ...of(measures, 'measures', PLACES)]
    .filter((r) => r.values.length).sort((a, b) => a.at - b.at).reverse();
}

/** The places the sheet shows at once: the usual three, and what this measuring (or the last one) holds. @param {object|null} entry */
export const openPlaces = (entry) => PLACES.filter((p) => OPEN_PLACES.includes(p) || isNum(entry?.[fieldOf(p)]));

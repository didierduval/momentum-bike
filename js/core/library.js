// Your library (2.0 F2; ARCHITECTURE §10 D33, PLAN §3.3, §3.7): one kv record 'library' — own exercises and strength
// workouts (2.1), sessions (2.4), challenges (2.3), My plans (2.4.1), outdoor workouts (3.1), training plans (3.3, `rideplans`)
// and My equipment — never in settings (an older app's mergeSettings
// would drop it). Validation never throws (caps 50 / 50 / 20 / 40; a newer `v` is kept untouched and read-only),
// merging is by id with the phone winning, and the equipment helpers pick the rider's nearest band or weight.
// Writes go through ctx.library.update(fn) in js/app.js (serialized read-modify-write, ≤ 512 KB, emits 'library').
// Pure: no DOM, no storage, no clock.
//
// Imports js/core/strength.js (validateStrengthWorkout), which imports this module back for nearestBand and
// nearestWeight: neither uses the other's exports at import time, only inside functions.

import { EQUIPMENT, PROPS } from './exercises.js';
import { validateStrengthWorkout } from './strength.js';
import { validatePlan } from './my-plans.js';
import { validateCombo } from './combo.js';
import { validateOutdoorWorkout } from './outdoor-workouts.js';   // 3.1 your outdoor workouts (D47)
import { validateRidePlan } from './plans.js';   // 3.3 your training plans (D49)

/**
 * @typedef {{ id: string, level: number, colour: string|null, label: string }} Band   'b1'…'b8' / 'm1'…'m6'; level 1–5
 * @typedef {{
 *   kinds: string[],            // 2.0: what the one-time "What do you have at home?" chips said (EQUIPMENT values)
 *   props: string[],            // mat, chair or bench, door anchor (PROPS values)
 *   bands: Band[], minibands: Band[],   // 2.1: ≤ 8, ≤ 6, in the rider's order
 *   dumbbells: number[], pairs: boolean,   // kg per dumbbell (0.5–50), ≤ 12 values, lightest first
 *   kettlebells: number[],      // kg, 2–48, ≤ 8 values, lightest first
 * }} Equipment
 * @typedef {{
 *   v: number, exercises: object[], workouts: object[], combos: object[], challenges: object[], plans: object[],
 *   outdoor: object[], rideplans: object[], equipment: Equipment, updatedAt: number|null, readOnly?: boolean,
 * }} Library
 * @typedef {{ get(): Library, update(fn: (lib: Library) => Library|void): Promise<Library> }} LibraryStore  ctx.library
 */

/** The schema this app writes. */
export const LIBRARY_VERSION = 1;

/** The kv key of the record. */
export const LIBRARY_KV = 'library';

/** Caps (D33), equipment ranges and the record's size limit. */
export const LIBRARY_LIMITS = Object.freeze({
  exercises: 50, workouts: 50, combos: 20, challenges: 40, plans: 20,   // plans: 2.4.1 My plans
  outdoor: 30,   // 3.1 your outdoor workouts (js/core/outdoor-workouts.js)
  rideplans: 20,   // 3.3 your training plans (js/core/plans.js OWN_PLAN_LIMITS.plans)
  bands: 8, minibands: 6, dumbbells: 12, kettlebells: 8,
  bytes: 512 * 1024,
  labelLength: 24,                                   // a band's own label ("15–35 lb")
  bandLevel: Object.freeze({ min: 1, max: 5 }),      // extra light, light, medium, heavy, extra heavy
  dumbbellKg: Object.freeze({ min: 0.5, max: 50 }),
  kettlebellKg: Object.freeze({ min: 2, max: 48 }),
});

/** Band colours (copy keys `band.color.<colour>`, js/i18n/en.js block F1); a band always reads with its level too. */
export const BAND_COLOURS = Object.freeze(['yellow', 'red', 'green', 'blue', 'black', 'purple', 'orange', 'grey',
  'pink']);

/** Band levels (copy keys `band.level.<n>`): 1 extra light · 2 light · 3 medium · 4 heavy · 5 extra heavy. */
export const BAND_LEVELS = Object.freeze([1, 2, 3, 4, 5]);

/** The library's lists, merged by id. */
const COLLECTIONS = Object.freeze(['exercises', 'workouts', 'combos', 'challenges', 'plans', 'outdoor', 'rideplans']);
const ID_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
const OWN_ID_RE = /^cx-[a-z0-9][a-z0-9-]{0,36}$/;
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const LIM = LIBRARY_LIMITS;

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const round2 = (v) => Math.round(v * 100) / 100;

/**
 * An empty library (created lazily at the first write).
 * @param {number|null} [now]
 * @returns {Library}
 */
export function emptyLibrary(now = null) {
  return {
    v: LIBRARY_VERSION, exercises: [], workouts: [], combos: [], challenges: [], plans: [], outdoor: [], rideplans: [],
    equipment: emptyEquipment(), updatedAt: Number.isFinite(now) ? now : null,
  };
}

/**
 * Empty equipment: nothing listed yet (dumbbells assumed in pairs).
 * @returns {Equipment}
 */
export function emptyEquipment() {
  return { kinds: [], props: [], bands: [], minibands: [], dumbbells: [], pairs: true, kettlebells: [] };
}

/**
 * Validate a stored or restored library, never throwing (a fresh object; unknown keys and `__proto__` dropped):
 * absent or garbage → an empty library; each list keeps the first item of each id and its cap (exercises 50,
 * workouts 50, combos 20, challenges 40) — workouts validated as strength workouts (js/core/strength.js), sessions
 * (2.4.2) by js/core/combo.js, own exercises (`cx-…`) and challenges (whose id is `def.id`) kept as plain data;
 * equipment validated. A newer `v` than this app knows: the stored record must stay untouched — the
 * object returned is this app's read of it (the same rules), keeps its `v` and says `readOnly: true`, so writes are
 * refused ("Your library was saved by a newer Momentum") and a backup copies the stored record, not this.
 * @param {unknown} raw
 * @returns {Library}
 */
export function validateLibrary(raw) {
  try {
    if (!isObj(raw)) return emptyLibrary();
    const lib = emptyLibrary(isNum(raw.updatedAt) && raw.updatedAt > 0 ? raw.updatedAt : null);
    lib.exercises = uniqueById(raw.exercises, ownExercise, 'exercises');
    lib.workouts = uniqueById(raw.workouts, (w) => validateStrengthWorkout(w), 'workouts');
    lib.combos = uniqueById(raw.combos, validateCombo, 'combos');   // 2.4.2 Sessions (js/core/combo.js)
    lib.challenges = uniqueById(raw.challenges, keyedPlain, 'challenges');
    lib.plans = uniqueById(raw.plans, validatePlan, 'plans');   // 2.4.1 My plans (js/core/my-plans.js)
    lib.outdoor = uniqueById(raw.outdoor, validateOutdoorWorkout, 'outdoor');   // 3.1 (D47)
    lib.rideplans = uniqueById(raw.rideplans, validateRidePlan, 'rideplans');   // 3.3 (D49)
    lib.equipment = validateEquipment(raw.equipment);
    if (isNum(raw.v) && raw.v > LIBRARY_VERSION) {
      lib.v = raw.v;
      lib.readOnly = true;
    }
    return lib;
  } catch {
    return emptyLibrary();
  }
}

/** The id an item is merged by: a challenge entry's `def.id`, every other item's `id`. */
function idOf(collection, item) {
  const id = collection === 'challenges' ? item?.def?.id ?? item?.id : item?.id;
  return typeof id === 'string' && ID_RE.test(id) ? id : null;
}

/** The list's valid items, the first of each id, at most its cap. */
function uniqueById(list, check, collection) {
  const out = [];
  const seen = new Set();
  for (const raw of Array.isArray(list) ? list.slice(0, 4 * LIM[collection]) : []) {
    if (out.length >= LIM[collection]) break;
    const item = isObj(raw) ? check(raw) : null;
    const id = item ? idOf(collection, item) : null;
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(item);
  }
  return out;
}

/** An own exercise as plain data: a `cx-…` id and a name (controls and bidi overrides stripped, ≤ 40 characters). */
function ownExercise(raw) {
  if (typeof raw.id !== 'string' || !OWN_ID_RE.test(raw.id)) return null;
  const copy = plainData(raw, 0);
  const name = cleanLine(copy?.name, 40);
  return copy && name ? { ...copy, name } : null;
}

/** A challenge entry as plain data. */
function keyedPlain(raw) {
  const copy = plainData(raw, 0);
  return isObj(copy) ? copy : null;
}

/** A JSON-safe copy (plain objects, arrays, strings, finite numbers, booleans, null), unsafe keys dropped. */
function plainData(v, depth) {
  if (v === null || typeof v === 'boolean') return v;
  if (typeof v === 'string') return v.slice(0, 4000);
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (depth > 10) return null;
  if (Array.isArray(v)) return v.slice(0, 500).map((x) => plainData(x, depth + 1) ?? null);
  if (!isObj(v)) return null;
  const proto = Object.getPrototypeOf(v);
  if (proto !== Object.prototype && proto !== null) return null;
  const out = {};
  for (const key of Object.keys(v).slice(0, 200)) {
    if (UNSAFE_KEYS.has(key)) continue;
    const x = plainData(v[key], depth + 1);
    if (x !== undefined) out[key] = x;
  }
  return out;
}

/**
 * Merge a backup's library into the phone's (Restore › Merge): each list by id — the phone's items first and kept as
 * they are, then the backup's items of new ids, up to the cap; equipment field by field (kinds, props and weights
 * joined — a full list keeps the phone's weights; bands by id, the phone's first; the phone's pairs unless it lists
 * no dumbbells). A newer library on either side cannot be merged item by item: the phone's is returned as it is.
 * (Replace takes the file's library only when the file has one: js/data, not here.)
 * @param {Library} phone
 * @param {Library} incoming
 * @returns {Library}
 */
export function mergeLibrary(phone, incoming) {
  const a = validateLibrary(phone);
  const b = validateLibrary(incoming);
  if (a.readOnly || b.readOnly) return a;
  const out = emptyLibrary(maxOf(a.updatedAt, b.updatedAt));
  for (const key of COLLECTIONS) {
    const seen = new Set(a[key].map((x) => idOf(key, x)));
    const added = b[key].filter((x) => !seen.has(idOf(key, x)));
    out[key] = [...a[key], ...added].slice(0, LIM[key]);
  }
  out.equipment = mergeEquipment(a.equipment, b.equipment);
  return out;
}

function maxOf(x, y) {
  const list = [x, y].filter(isNum);
  return list.length ? Math.max(...list) : null;
}

function mergeEquipment(a, b) {
  const ids = (list) => new Set(list.map((x) => x.id));
  const haveBands = ids(a.bands);
  const haveMinis = ids(a.minibands);
  return validateEquipment({
    kinds: [...a.kinds, ...b.kinds],
    props: [...a.props, ...b.props],
    bands: [...a.bands, ...b.bands.filter((x) => !haveBands.has(x.id))],
    minibands: [...a.minibands, ...b.minibands.filter((x) => !haveMinis.has(x.id))],
    dumbbells: joinWeights(a.dumbbells, b.dumbbells, LIM.dumbbells),
    pairs: a.dumbbells.length || !b.dumbbells.length ? a.pairs : b.pairs,
    kettlebells: joinWeights(a.kettlebells, b.kettlebells, LIM.kettlebells),
  });
}

/** The phone's weights, then the backup's other weights while the cap has room (never pushing the phone's out). */
function joinWeights(mine, theirs, cap) {
  const have = new Set(mine);
  return [...mine, ...theirs.filter((v) => !have.has(v)).slice(0, Math.max(0, cap - mine.length))];
}

/**
 * Validate My equipment (a fresh object, never throwing): kinds and props from their lists (EQUIPMENT, PROPS of
 * js/core/exercises.js), once each in the lists' order, 'none' dropped beside a real kind; bands ('b1'…'b8', ≤ 8) and
 * mini-bands ('m1'…'m6', ≤ 6) with a level 1–5 (rounded and clamped), a colour of BAND_COLOURS or null and a label
 * (≤ 24 characters), in the rider's order — a band without a valid id or level, or with an id seen before, is
 * dropped; dumbbells (0.5–50 kg, ≤ 12) and kettlebells (2–48 kg, ≤ 8) clamped, kept to 0.01 kg (pound values
 * survive), once each, lightest first; pairs a boolean (default true).
 * @param {unknown} raw
 * @returns {Equipment}
 */
export function validateEquipment(raw) {
  const out = emptyEquipment();
  if (!isObj(raw)) return out;
  try {
    const kinds = fromList(raw.kinds, EQUIPMENT);
    out.kinds = kinds.length > 1 ? kinds.filter((k) => k !== 'none') : kinds;
    out.props = fromList(raw.props, PROPS);
    out.bands = bandList(raw.bands, 'b', LIM.bands);
    out.minibands = bandList(raw.minibands, 'm', LIM.minibands);
    out.dumbbells = weightList(raw.dumbbells, LIM.dumbbellKg, LIM.dumbbells);
    out.kettlebells = weightList(raw.kettlebells, LIM.kettlebellKg, LIM.kettlebells);
    out.pairs = typeof raw.pairs === 'boolean' ? raw.pairs : true;
  } catch {
    return emptyEquipment();
  }
  return out;
}

/** The values of `allowed` that `list` holds, in `allowed`'s order. */
function fromList(list, allowed) {
  const have = new Set(Array.isArray(list) ? list.slice(0, 50).filter((v) => typeof v === 'string') : []);
  return allowed.filter((v) => have.has(v));
}

function bandList(list, prefix, cap) {
  const out = [];
  const seen = new Set();
  const idRe = prefix === 'b' ? /^b[1-8]$/ : /^m[1-6]$/;
  for (const b of Array.isArray(list) ? list.slice(0, 4 * cap) : []) {
    if (out.length >= cap) break;
    if (!isObj(b) || typeof b.id !== 'string' || !idRe.test(b.id) || seen.has(b.id) || !isNum(b.level)) continue;
    seen.add(b.id);
    out.push({
      id: b.id,
      level: clamp(Math.round(b.level), LIM.bandLevel.min, LIM.bandLevel.max),
      colour: BAND_COLOURS.includes(b.colour) ? b.colour : null,
      label: cleanLine(b.label, LIM.labelLength),
    });
  }
  return out;
}

/** One line of typed text: controls and bidi overrides stripped, spaces collapsed, ≤ `max` characters (code points). */
function cleanLine(v, max) {
  if (typeof v !== 'string') return '';
  const s = v.replace(/[‪-‮⁦-⁩‎‏؜]/g, '').replace(/\s+/g, ' ')
    .replace(/[\u0000-\u001F\u007F-\u009F]/g, '').trim();
  return Array.from(s).slice(0, max).join('').trim();
}

function weightList(list, { min, max }, cap) {
  const vals = (Array.isArray(list) ? list.slice(0, 200) : []).filter((v) => isNum(v) && v > 0)
    .map((v) => round2(clamp(v, min, max)));
  return [...new Set(vals)].sort((x, y) => x - y).slice(0, cap);
}

/**
 * The rider's band nearest to a level (PLAN §3.3): the same level, else the closest, the lighter on a tie (start
 * light), the first listed among equals; or null (the exercise then runs as body weight with a note).
 * @param {Equipment|null} equipment
 * @param {number} level 1–5
 * @param {{ mini?: boolean }} [opts] mini: from the mini-bands
 * @returns {Band|null} a copy
 */
export function nearestBand(equipment, level, { mini = false } = {}) {
  if (!isNum(level)) return null;
  const list = Array.isArray(equipment?.[mini ? 'minibands' : 'bands']) ? equipment[mini ? 'minibands' : 'bands'] : [];
  let best = null;
  for (const b of list) {
    if (!isObj(b) || !isNum(b.level)) continue;
    const d = Math.abs(b.level - level);
    const bd = best ? Math.abs(best.level - level) : Infinity;
    if (d < bd || (d === bd && b.level < best.level)) best = b;
  }
  return best ? { id: best.id, level: best.level, colour: best.colour ?? null, label: best.label ?? '' } : null;
}

/**
 * The rider's weight nearest to a kg hint: from his dumbbells (or kettlebells), the lighter on a tie; or null when he
 * lists none of that kind (or the hint is not a number).
 * @param {Equipment|null} equipment
 * @param {number} kg
 * @param {{ kind?: 'dumbbell'|'kettlebell' }} [opts]
 * @returns {number|null}
 */
export function nearestWeight(equipment, kg, { kind = 'dumbbell' } = {}) {
  if (!isNum(kg)) return null;
  const key = kind === 'kettlebell' ? 'kettlebells' : 'dumbbells';
  const list = (Array.isArray(equipment?.[key]) ? equipment[key] : []).filter((v) => isNum(v) && v > 0);
  let best = null;
  for (const v of list) {
    const d = Math.abs(v - kg);
    const bd = best === null ? Infinity : Math.abs(best - kg);
    if (d < bd || (d === bd && v < best)) best = v;
  }
  return best;
}

/**
 * The record's size as stored (UTF-8 bytes of its JSON), checked against LIBRARY_LIMITS.bytes before a write;
 * Infinity when it cannot be written as JSON.
 * @param {unknown} lib
 * @returns {number}
 */
export function libraryBytes(lib) {
  try {
    const json = JSON.stringify(lib ?? null);
    return typeof json === 'string' ? new TextEncoder().encode(json).length : Infinity;
  } catch {
    return Infinity;
  }
}

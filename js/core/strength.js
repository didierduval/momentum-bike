// The strength workout model (2.0 F2; ARCHITECTURE §10 D34, PLAN §3.4, §2-A #27, #28, #32): items, blocks (kind
// warm-up / main / cool-down, format circuit / sets / intervals / superset — one expansion rule for all four), the
// limits, clamp-and-drop validation (never throws; a fresh object; unknown keys and __proto__ dropped; null when
// nothing valid is left), expandSteps() into the prep / work / rest / switch queue the engine plays, the estimate
// and the totals. Pure: no DOM, no clock (ids take `now`). Copy is never here: views turn ids into keys.
//
// Imports: js/core/exercises.js (tempo, equipment kind) and js/core/library.js (nearestBand, nearestWeight), which
// imports this module back for validateStrengthWorkout — so neither module uses the other's exports at import time,
// only inside functions (ES modules resolve such a cycle in either load order).

import { exerciseById, repsEndAlone } from './exercises.js';
import { nearestBand, nearestWeight } from './library.js';

/**
 * @typedef {{ kg: number, pair?: boolean } | { band: string, bandLevel?: number } | { bandLevel: number } | null}
 *   ItemLoad
 *   null = body weight · { kg, pair } dumbbells or a kettlebell (kg per dumbbell) · { band: 'b2' } one of My
 *   equipment's bands (with an optional level hint, used when that band is gone) · { bandLevel: 3 } a band level
 *   (shared and library workouts)
 * @typedef {{
 *   ex: string,                 // catalogue id or 'cx-…'
 *   mode: 'reps'|'time',
 *   reps: number|null,          // 1–100 (mode 'reps')
 *   sec: number|null,           // 5–600 (mode 'time')
 *   sets: number,               // 1–10 (Sets format); 1 in Circuit, Intervals, Superset, EMOM and AMRAP
 *   restSec: number,            // 0–600: after each set (Sets) or before the next exercise (Circuit)
 *   load: ItemLoad,
 *   perSide: boolean,
 *   ladder?: number[],          // 2.6.0: a ladder's reps, set by set (2–10 values, Sets only; sets = its length)
 * }} StrengthItem
 * @typedef {{
 *   kind: 'warmup'|'main'|'cooldown',
 *   format: 'circuit'|'sets'|'intervals'|'superset'|'emom'|'amrap',
 *   rounds: number,             // 1–20 (EMOM: rounds of its exercises, one a minute; AMRAP: as many as fit, set here)
 *   roundRestSec: number,       // 0–600
 *   capSec?: number,            // 2.6.0 AMRAP: its time, 60–3600 s
 *   items: StrengthItem[],      // 1–12
 * }} StrengthBlock
 * @typedef {{
 *   id: string,                 // own 'sw-' + base-36 time; library 'st-…'; STRENGTH_ID_RE
 *   name: string|null,          // own: 1–40 typed characters; library: null (t(`sw.${id}.name`) at display)
 *   note: string, lang: string,
 *   source: 'library'|'custom'|'shared'|'plan',
 *   intensity: 'easy'|'steady'|'hard',
 *   blocks: StrengthBlock[],    // an optional warm-up, 1–4 main, an optional cool-down
 *   exercises: object[],        // own exercises it uses, copied in (js/core/exercises.js OwnExercise)
 * }} StrengthWorkout
 * @typedef {{ reps: number|null, sec: number|null, kg: number|null, band: { level: number, colour: string|null }|null,
 *   pair: boolean }} SetTarget   kg per dumbbell; pair: two dumbbells ("2 × 8 kg", volume counts both)
 * @typedef {{
 *   i: number, kind: 'prep'|'work'|'rest'|'switch',
 *   sec: number|null,           // timed phases (and rep sets under repSets 'auto'); null for an open rep set
 *   ex: string|null, mode: 'reps'|'time'|null, target: SetTarget|null,   // work and switch steps; null otherwise
 *   set: number, sets: number, round: number, rounds: number, side: null|'L'|'R',
 *   block: number, blockKind: 'warmup'|'main'|'cooldown', item: number,  // item: its index in the block
 *   restKind: null|'set'|'next'|'round'|'block',
 *   auto: boolean,              // a rep set that ends on its own (repSets 'auto', or `alone`)
 *   alone?: true,               // 4.17.0 a rep set that always does: a stretch, a yoga pose, a Pilates move
 *   flow?: true,                // 4.17.0 a rest between two of those, however each is done (reps or time)
 *   leadInSec: number,          // the 3 s lead-in inside a timed work step not preceded by a rest of ≥ 5 s
 *   prev: object|null,          // "Last time" (strength-records.lastSets)
 *   last: boolean,              // the workout's last work step
 * }} StrengthStep
 * @typedef {{ prepSec: number, autoNext: boolean, repSets: 'tap'|'auto', switchSec?: number }} StepDefaults
 *   settings.strength (3.4 switchSec: the pause between two sides, 5 s when not given)
 */

/** The limits of PLAN §2-A #28 (seconds where a time) and the expansion's fixed times (§3.4). */
export const STRENGTH_LIMITS = Object.freeze({
  mainBlocks: Object.freeze({ min: 1, max: 4 }),
  itemsPerBlock: 12,
  items: 40,
  sets: Object.freeze({ min: 1, max: 10 }),
  reps: Object.freeze({ min: 1, max: 100 }),
  sec: Object.freeze({ min: 5, max: 600 }),
  restSec: Object.freeze({ min: 0, max: 600 }),
  rounds: Object.freeze({ min: 1, max: 20 }),
  roundRestSec: Object.freeze({ min: 0, max: 600 }),
  blockRestSec: 15,           // between blocks
  switchSec: 5,               // a timed per-side set's "Switch sides" (and a rep set's under repSets 'auto')
  leadInSec: 3,
  workSteps: 300,
  totalSec: 10_800,           // ≤ 3 h
  nameLength: 40,
  noteLength: 200,
  kg: Object.freeze({ min: 0.5, max: 200 }),       // a load per dumbbell, kept to 0.01 kg (pounds survive)
  bandLevel: Object.freeze({ min: 1, max: 5 }),    // extra light, light, medium, heavy, extra heavy
  tempoSec: 3,                // seconds per rep when an exercise's tempo is unknown
  repAutoExtraSec: 5,         // a rep set that ends on its own lasts reps × tempo + 5 s (per side)
  leadInAfterSec: 5,          // a rest (or get-ready) this long ends with the 3-2-1 itself: no lead-in after it
  // 2.6.0 formats (UX §7.49): EMOM's minute, AMRAP's time (default 10 min) and how many rounds it plays at most
  slotSec: 60,
  capSec: Object.freeze({ min: 60, max: 3600 }),
  capDefaultSec: 600,
  amrapSteps: 120,
  amrapRounds: 40,
  ladder: Object.freeze({ min: 2, max: 10 }),
});

export const BLOCK_KINDS = Object.freeze(['warmup', 'main', 'cooldown']);
export const BLOCK_FORMATS = Object.freeze(['circuit', 'sets', 'intervals', 'superset', 'emom', 'amrap']);   // 2.6.0 +2
export const ITEM_MODES = Object.freeze(['reps', 'time']);
export const INTENSITIES = Object.freeze(['easy', 'steady', 'hard']);
export const WORKOUT_SOURCES = Object.freeze(['library', 'custom', 'shared', 'plan']);
/** Expanded step kinds and rest kinds (PLAN §3.4). */
export const STEP_KINDS = Object.freeze(['prep', 'work', 'rest', 'switch']);
export const REST_KINDS = Object.freeze(['set', 'next', 'round', 'block', 'minute']);   // 2.6.0: EMOM's rest
/** Ids of workouts and exercises (PLAN §3.14). */
export const STRENGTH_ID_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;

/** The step defaults when settings.strength gives none (DEFAULT_SETTINGS.strength; pinned equal by the tests). */
export const STEP_DEFAULTS = Object.freeze({ prepSec: 10, autoNext: true, repSets: 'tap' });

const BAND_ID_RE = /^(b[1-8]|m[1-6])$/;
const OWN_ID_RE = /^cx-[a-z0-9][a-z0-9-]{0,36}$/;
const LANG_RE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8}){0,3}$/;
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const L = STRENGTH_LIMITS;

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const intIn = (v, { min, max }) => clamp(Math.round(v), min, max);
const round2 = (v) => Math.round(v * 100) / 100;

// ---- validation -------------------------------------------------------------------------------------------------

/**
 * Validate one item: an exercise id (catalogue or own, by its form: a newer app's exercise is kept), a mode (inferred
 * from reps / sec when missing), its dose clamped to the limits (a missing reps or seconds drops the item), sets 1–10
 * (default 1), rest 0–600 s (default 0), a load and the each-side flag. Never throws.
 * @param {unknown} raw
 * @returns {StrengthItem|null}
 */
export function validateItem(raw) {
  try {
    return validateItemInner(raw);
  } catch {
    return null;   // a getter or a proxy that throws: nothing valid
  }
}

function validateItemInner(raw) {
  if (!isObj(raw)) return null;
  const ex = typeof raw.ex === 'string' && STRENGTH_ID_RE.test(raw.ex) ? raw.ex : null;
  if (!ex) return null;
  const mode = ITEM_MODES.includes(raw.mode) ? raw.mode
    : isNum(raw.reps) ? 'reps' : isNum(raw.sec) ? 'time' : null;
  if (mode === 'reps' && !isNum(raw.reps)) return null;
  if (mode === 'time' && !isNum(raw.sec)) return null;
  if (!mode) return null;
  const item = {
    ex,
    mode,
    reps: mode === 'reps' ? intIn(raw.reps, L.reps) : null,
    sec: mode === 'time' ? intIn(raw.sec, L.sec) : null,
    sets: isNum(raw.sets) ? intIn(raw.sets, L.sets) : 1,
    restSec: isNum(raw.restSec) ? intIn(raw.restSec, L.restSec) : 0,
    load: validateLoad(raw.load),
    perSide: raw.perSide === true,
  };
  // 2.6.0: a ladder (10-8-6-4): its reps set by set; an older app reads its first reps and its number of sets
  const ladder = mode === 'reps' && Array.isArray(raw.ladder)
    ? raw.ladder.slice(0, L.ladder.max).filter(isNum).map((v) => intIn(v, L.reps)) : [];
  if (ladder.length >= L.ladder.min) Object.assign(item, { ladder, sets: ladder.length, reps: ladder[0] });
  return item;
}

/** The reps of one set of an item (a ladder's set by set). */
export function setReps(item, set = 1) {
  return Array.isArray(item?.ladder) && isNum(item.ladder[set - 1]) ? item.ladder[set - 1] : item?.reps ?? null;
}

/** A load: kg (> 0; 0.5–200, to 0.01 kg) with pair, else a band id and / or a band level, else null (body weight). */
function validateLoad(raw) {
  if (!isObj(raw)) return null;
  if (isNum(raw.kg)) {
    return raw.kg > 0 ? { kg: round2(clamp(raw.kg, L.kg.min, L.kg.max)), pair: raw.pair === true } : null;
  }
  const band = typeof raw.band === 'string' && BAND_ID_RE.test(raw.band) ? raw.band : null;
  const level = isNum(raw.bandLevel) ? intIn(raw.bandLevel, L.bandLevel) : null;
  if (band && level !== null) return { band, bandLevel: level };
  if (band) return { band };
  if (level !== null) return { bandLevel: level };
  return null;
}

/**
 * Validate one block: kind (else 'main'), format (else 'circuit' with rounds > 1, 'sets' otherwise), rounds 1–20
 * (default 1), round rest 0–600 s (default 0), its items validated and the first 12 kept; null without an item.
 * Never throws.
 * @param {unknown} raw
 * @returns {StrengthBlock|null}
 */
export function validateBlock(raw) {
  try {
    return validateBlockInner(raw);
  } catch {
    return null;
  }
}

function validateBlockInner(raw) {
  if (!isObj(raw)) return null;
  const items = (Array.isArray(raw.items) ? raw.items : []).slice(0, 4 * L.itemsPerBlock).map(validateItem)
    .filter(Boolean).slice(0, L.itemsPerBlock);
  if (!items.length) return null;
  const rounds = isNum(raw.rounds) ? intIn(raw.rounds, L.rounds) : 1;
  const format = BLOCK_FORMATS.includes(raw.format) ? raw.format : rounds > 1 ? 'circuit' : 'sets';
  const block = {
    kind: BLOCK_KINDS.includes(raw.kind) ? raw.kind : 'main',
    format,
    rounds,
    roundRestSec: isNum(raw.roundRestSec) ? intIn(raw.roundRestSec, L.roundRestSec) : 0,
    items,
  };
  if (format !== 'sets') block.items = items.map(({ ladder, ...it }) => it);   // a ladder is a Sets exercise's
  if (format === 'emom' || format === 'amrap') {
    // 2.6.0 (UX §7.49): one set of each exercise a time, no rests of their own (EMOM rests what is left of each
    // minute; AMRAP goes round after round until its time is up)
    block.items = block.items.map((it) => ({ ...it, sets: 1, restSec: 0 }));
    block.roundRestSec = 0;
  }
  if (format === 'amrap') {
    block.capSec = isNum(raw.capSec) ? Math.round(clamp(raw.capSec, L.capSec.min, L.capSec.max) / 60) * 60
      : L.capDefaultSec;
    block.rounds = clamp(Math.floor(L.amrapSteps / block.items.length), 1, L.amrapRounds);
  }
  return block;
}

/**
 * Validate a strength workout: clamp and drop, never throw; null when no main block with an item is left.
 * - id (STRENGTH_ID_RE) required; a name (controls and bidi overrides stripped, spaces collapsed, ≤ 40 characters)
 *   required except for a library workout (`st-…`), whose name is always null (its copy key names it);
 * - note ≤ 200, lang (a language tag, default 'en'), source (default 'library' for `st-…`, else 'custom'; 'library'
 *   only with an `st-…` id), intensity (default 'steady');
 * - blocks: the first warm-up, the first four main blocks and the first cool-down, in that order (other blocks
 *   dropped); ≤ 40 items in all (later items dropped); then ≤ 300 work steps and ≤ 3 h of blocks (the estimate without
 *   get-ready): the block that crosses a limit keeps the rounds, then the items, then the sets that fit, later blocks
 *   are dropped;
 * - exercises: the own exercises (`cx-…`) the items use, as plain data (a later release validates their fields).
 * An exercise this app does not know keeps its place unless `exerciseKnown` is given (then such items are dropped).
 * @param {unknown} raw
 * @param {{ exerciseKnown?: ((id: string, workout: object) => boolean)|null,
 *   tempoOf?: ((ex: string) => { down: number, up: number, hold: number }|null)|null }} [opts]
 * @returns {StrengthWorkout|null}
 */
export function validateStrengthWorkout(raw, { exerciseKnown = null, tempoOf = null } = {}) {
  try {
    return validateWorkoutInner(raw, { exerciseKnown, tempoOf });
  } catch {
    return null;   // never throws, whatever a getter or a proxy does
  }
}

function validateWorkoutInner(raw, { exerciseKnown, tempoOf }) {
  if (!isObj(raw)) return null;
  const id = typeof raw.id === 'string' && STRENGTH_ID_RE.test(raw.id) ? raw.id : null;
  if (!id) return null;
  const library = id.startsWith('st-');
  // 'library' only for a library id (its name is a copy key); any other id that says so is the rider's own
  const source = WORKOUT_SOURCES.includes(raw.source) && (raw.source !== 'library' || library) ? raw.source
    : library ? 'library' : 'custom';
  const typed = cleanText(raw.name, L.nameLength);
  const name = source === 'library' ? null : typed || null;
  if (name === null && source !== 'library' && !library) return null;
  const own = ownExercises(raw.exercises);
  const known = typeof exerciseKnown === 'function'
    ? (item) => own.has(item.ex) || exerciseKnown(item.ex, raw) === true : () => true;
  const all = (Array.isArray(raw.blocks) ? raw.blocks : []).slice(0, 24).map(validateBlock).filter(Boolean)
    .map((b) => ({ ...b, items: b.items.filter(known) })).filter((b) => b.items.length);
  const warmup = all.find((b) => b.kind === 'warmup');
  const mains = all.filter((b) => b.kind === 'main').slice(0, L.mainBlocks.max);
  const cooldown = all.find((b) => b.kind === 'cooldown');
  if (!mains.length) return null;
  const ordered = [warmup, ...mains, cooldown].filter(Boolean);
  const blocks = fitBlocks(capItems(ordered), { tempoOf, own });
  if (!blocks.some((b) => b.kind === 'main')) return null;
  const used = new Set(blocks.flatMap((b) => b.items.map((it) => it.ex)));
  return {
    id,
    name,
    note: cleanText(raw.note, L.noteLength, { multiline: true }),
    lang: typeof raw.lang === 'string' && raw.lang.length <= 35 && LANG_RE.test(raw.lang) ? raw.lang : 'en',
    source,
    intensity: INTENSITIES.includes(raw.intensity) ? raw.intensity : 'steady',
    blocks,
    exercises: [...own.values()].filter((x) => used.has(x.id)).slice(0, L.items),
  };
}

/** The first 40 items of the workout, in order; blocks left empty are dropped. */
function capItems(blocks) {
  let left = L.items;
  const out = [];
  for (const b of blocks) {
    if (left <= 0) break;
    const items = b.items.slice(0, left);
    left -= items.length;
    out.push(items.length === b.items.length ? b : { ...b, items });
  }
  return out;
}

/**
 * Keeps blocks while the work steps (≤ 300) and the blocks' estimate (≤ 3 h, block rests included) fit; the first
 * block that does not fit keeps as many rounds as fit, else its first items (one round), else its first item's sets;
 * the blocks after it are dropped.
 */
function fitBlocks(blocks, ctx) {
  const out = [];
  let steps = 0;
  let sec = 0;
  for (const block of blocks) {
    const gap = out.length ? L.blockRestSec : 0;
    const fits = (b) => {
      const f = blockFigures(b, ctx);
      return steps + f.steps <= L.workSteps && sec + gap + f.sec <= L.totalSec ? f : null;
    };
    let kept = block;
    let got = fits(kept);
    if (got) {
      out.push(kept);
      steps += got.steps;
      sec += gap + got.sec;
      continue;
    }
    for (let r = block.rounds - 1; r >= 1 && !got; r -= 1) got = fits(kept = { ...block, rounds: r });
    for (let n = block.items.length - 1; n >= 1 && !got; n -= 1) {
      got = fits(kept = { ...block, rounds: 1, items: block.items.slice(0, n) });
    }
    for (let s = block.items[0].sets - 1; s >= 1 && !got; s -= 1) {
      got = fits(kept = { ...block, rounds: 1, items: [{ ...block.items[0], sets: s }] });
    }
    if (got) out.push(kept);
    break;
  }
  return out;
}

/** Work steps and estimated seconds of one block (rests inside it; no rest after its last set; no switch times
 * for rep sets that wait for Done — the estimate's rule). */
function blockFigures(block, ctx) {
  let steps = 0;
  let round = 0;
  block.items.forEach((it, k) => {
    const sides = it.perSide ? 2 : 1;
    steps += it.sets * sides;
    for (let s = 1; s <= it.sets; s += 1) round += sides * workSecOf(it, ctx, s);
    round += (it.perSide && (it.mode === 'time' || endsAlone(it, ctx.own)) ? it.sets * L.switchSec : 0);
    round += (it.sets - 1) * it.restSec + (k < block.items.length - 1 ? it.restSec : 0);
  });
  // 2.6.0: an EMOM lasts its minutes; an AMRAP its time
  if (block.format === 'emom') return { steps: steps * block.rounds, sec: block.rounds * block.items.length * L.slotSec };
  if (block.format === 'amrap') return { steps: steps * block.rounds, sec: block.capSec ?? L.capDefaultSec };
  return { steps: steps * block.rounds, sec: round * block.rounds + (block.rounds - 1) * block.roundRestSec };
}

/** Own exercises copied into a workout: plain data under a `cx-…` id (first one of an id kept). */
function ownExercises(list) {
  const out = new Map();
  for (const x of Array.isArray(list) ? list.slice(0, 4 * L.items) : []) {
    if (!isObj(x) || typeof x.id !== 'string' || !OWN_ID_RE.test(x.id) || out.has(x.id)) continue;
    const copy = plainData(x, 0);
    if (copy) out.set(x.id, copy);
  }
  return out;
}

/** A JSON-safe copy (plain objects, arrays, strings, finite numbers, booleans, null), unsafe keys dropped. */
function plainData(v, depth) {
  if (v === null || typeof v === 'boolean') return v;
  if (typeof v === 'string') return v.slice(0, 4000);
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (depth > 6) return null;
  if (Array.isArray(v)) return v.slice(0, 100).map((x) => plainData(x, depth + 1) ?? null);
  if (!isObj(v)) return null;
  const proto = Object.getPrototypeOf(v);
  if (proto !== Object.prototype && proto !== null) return null;
  const out = {};
  for (const key of Object.keys(v).slice(0, 100)) {
    if (UNSAFE_KEYS.has(key)) continue;
    const x = plainData(v[key], depth + 1);
    if (x !== undefined) out[key] = x;
  }
  return out;
}

/** Typed text: controls and bidi overrides stripped, trimmed, at most `max` characters (code points). One line
 * (spaces collapsed) unless `multiline` (line breaks kept). */
function cleanText(v, max, { multiline = false } = {}) {
  if (typeof v !== 'string') return '';
  let s = v.replace(/[‪-‮⁦-⁩‎‏؜]/g, '').replace(/\r\n?/g, '\n');
  s = multiline
    ? s.replace(/[\t\v\f]/g, ' ').replace(/[\u0000-\u0009\u000B-\u001F\u007F-\u009F]/g, '')
    : s.replace(/\s+/g, ' ').replace(/[\u0000-\u001F\u007F-\u009F]/g, '');
  return Array.from(s.trim()).slice(0, max).join('').trim();
}

// ---- the queue ----------------------------------------------------------------------------------------------------

/** settings.strength → the step defaults: prepSec 0–60 s (0 = no get-ready), autoNext, repSets. */
function stepDefaults(d) {
  const src = isObj(d) ? d : {};
  return {
    prepSec: isNum(src.prepSec) ? clamp(Math.round(src.prepSec), 0, 60) : STEP_DEFAULTS.prepSec,
    autoNext: typeof src.autoNext === 'boolean' ? src.autoNext : STEP_DEFAULTS.autoNext,
    repSets: src.repSets === 'auto' ? 'auto' : 'tap',
    switchSec: isNum(src.switchSec) ? clamp(Math.round(src.switchSec), 3, 30) : L.switchSec,   // 3.4
  };
}

/**
 * The rest after one set (PLAN §3.4), or null when none follows: 'set' (more sets of this item: its restSec),
 * 'next' (the next item of the round: its restSec), 'round' (another round follows: the block's round rest),
 * 'block' (another block follows: 15 s), nothing after the workout's last set or after a left side. A rest of 0 s is
 * no rest.
 * @param {StrengthWorkout} workout a validated workout
 * @param {{ block: number, round: number, item: number, set: number, side?: null|'L'|'R' }} at
 * @returns {{ kind: 'set'|'next'|'round'|'block', sec: number }|null}
 */
export function restAfter(workout, { block: b, round: r, item: k, set: s, side = null }) {
  const blocks = workout?.blocks;
  const block = blocks?.[b];
  const item = block?.items?.[k];
  if (!item || side === 'L') return null;
  let rest;
  if (s < item.sets) rest = { kind: 'set', sec: item.restSec };
  else if (k < block.items.length - 1) rest = { kind: 'next', sec: item.restSec };
  else if (r < block.rounds) rest = { kind: 'round', sec: block.roundRestSec };
  else if (b < blocks.length - 1) rest = { kind: 'block', sec: L.blockRestSec };
  else return null;
  return isNum(rest.sec) && rest.sec > 0 ? rest : null;
}

/** The skeleton of the queue: prep, then per block, round, item, set and side a work step, the switch between two
 * sides (timed sets, rep sets under repSets 'auto' and those that always end alone) and the rest after the set. */
function skeleton(w, { prepSec, repSets, switchSec = L.switchSec }) {
  const out = [];
  const own = ownMap(w);
  if (prepSec > 0) out.push({ kind: 'prep', sec: prepSec, b: 0, r: 1, k: 0, s: 1 });
  w.blocks.forEach((block, b) => {
    for (let r = 1; r <= block.rounds; r += 1) {
      block.items.forEach((item, k) => {
        const timed = item.mode === 'time' || endsAlone(item, own);
        for (let s = 1; s <= item.sets; s += 1) {
          const at = { b, r, k, s };
          if (item.perSide) {
            out.push({ kind: 'work', ...at, side: 'L' });
            if (timed || repSets === 'auto') {
              out.push({ kind: 'switch', sec: switchSec, ...at, side: 'R' });
            }
            out.push({ kind: 'work', ...at, side: 'R' });
          } else {
            out.push({ kind: 'work', ...at, side: null });
          }
          if (block.format === 'emom') {   // 2.6.0: the rest of the minute (its length is decided as it begins)
            const work = (item.perSide ? 2 : 1) * workSecOf(item, { own }, s) + (item.perSide && timed ? switchSec : 0);
            out.push({ kind: 'rest', sec: Math.max(1, L.slotSec - work), restKind: 'minute', fill: L.slotSec, ...at,
              side: null });
            continue;
          }
          const rest = restAfter(w, { block: b, round: r, item: k, set: s });
          if (rest) out.push({ kind: 'rest', sec: rest.sec, restKind: rest.kind, ...at, side: null });
        }
      });
    }
  });
  return out;
}

/**
 * The queue the engine plays (PLAN §3.4 expansion rule): `prep` first (the get-ready setting; none at 0), then per
 * block, round, item, set (and side) a `work` step, then a `rest` of the item's restSec — the rest after the last
 * item of a round is the round rest, the last set of a block is followed by a 15 s `block` rest when another block
 * follows and by nothing at the end; a rest of 0 s is left out. Each side: `work L`, then `work R` — with a 5 s
 * `switch` between them for a timed set (and for a rep set under repSets 'auto'). A rep set under repSets 'auto'
 * lasts reps × tempo + 5 s (`auto: true`); a stretch's, a yoga pose's and a Pilates move's does so whatever repSets
 * says (`alone: true`, 4.17.0). A timed work step (or an auto-ending rep set) gets a 3 s lead-in unless a
 * rest or a get-ready of ≥ 5 s comes right before it (its last 3 s are the 3-2-1). Loads resolve against My
 * equipment (`itemTarget`); `prev` (strength-records.lastSets) fills "Last time": the earlier set with the same
 * place among that exercise's sets (per side), else the last one. Not a valid workout → [].
 * @param {StrengthWorkout} workout
 * @param {{ equipment?: object|null, defaults?: Partial<StepDefaults>, prev?: Record<string, object[]>,
 *   tempoOf?: ((ex: string) => { down: number, up: number, hold: number }|null)|null }} [opts]
 * @returns {StrengthStep[]}
 */
export function expandSteps(workout, { equipment = null, defaults = {}, prev = {}, tempoOf = null } = {}) {
  const w = validateStrengthWorkout(workout, { tempoOf });
  if (!w) return [];
  const d = stepDefaults(defaults);
  const ctx = { tempoOf, own: ownMap(w) };
  const raw = skeleton(w, d);
  let lastWork = -1;
  raw.forEach((x, i) => { if (x.kind === 'work') lastWork = i; });
  const firstWork = raw.find((x) => x.kind === 'work');
  const seen = new Map();
  const targets = new Map();
  return raw.map((x, i) => {
    const at = x.kind === 'prep' ? firstWork : x;
    const block = w.blocks[at.b];
    const item = block.items[at.k];
    const base = {
      i, kind: x.kind, sec: null, ex: null, mode: null, target: null,
      set: at.s, sets: item.sets, round: at.r, rounds: block.rounds, side: x.kind === 'rest' ? null : x.side ?? null,
      block: at.b, blockKind: block.kind, item: at.k, restKind: null, auto: false, leadInSec: 0, prev: null,
      last: i === lastWork,
    };
    if (x.kind === 'prep') return { ...base, side: null, sec: x.sec };
    if (x.kind === 'rest') {
      const calm = (y) => !!y && styled(w.blocks[y.b].items[y.k].ex, ctx.own);
      return { ...base, sec: x.sec, restKind: x.restKind, ...(x.fill ? { fill: x.fill } : {}),
        ...(calm(x) && calm(raw[i + 1]) ? { flow: true } : {}) };
    }
    const key = `${at.b}:${at.k}`;
    if (!targets.has(key)) targets.set(key, itemTarget(item, { equipment, workout: w }));
    const target = { ...targets.get(key), band: targets.get(key).band ? { ...targets.get(key).band } : null };
    if (item.ladder) target.reps = setReps(item, at.s);   // 2.6.0: a ladder's reps of this set
    // 2.6.0: an EMOM's minute (its number) and an AMRAP's time ride on its work steps
    const minutes = block.format === 'emom' ? block.rounds * block.items.length : 0;
    const formatOf = block.format === 'emom'
      ? { slot: true, slotNo: (at.r - 1) * block.items.length + at.k + 1, slotCount: minutes }
      : block.format === 'amrap' ? { cap: block.capSec ?? L.capDefaultSec } : {};
    if (x.kind === 'switch') return { ...base, sec: x.sec, ex: item.ex, mode: item.mode, target, ...formatOf };
    const alone = endsAlone(item, ctx.own);
    const auto = alone || (item.mode === 'reps' && d.repSets === 'auto');
    const timed = item.mode === 'time' || auto;
    const before = raw[i - 1];
    const countdown = before && (before.kind === 'rest' || before.kind === 'prep') && before.sec >= L.leadInAfterSec;
    const n = seen.get(`${item.ex}|${x.side}`) ?? 0;
    seen.set(`${item.ex}|${x.side}`, n + 1);
    return {
      ...base, ex: item.ex, mode: item.mode, target, auto, ...(alone ? { alone } : {}), ...formatOf,
      sec: item.mode === 'time' ? item.sec : auto ? target.reps * repSecOf(item.ex, ctx) + L.repAutoExtraSec : null,
      leadInSec: timed && !countdown ? L.leadInSec : 0,
      prev: lastTimeFor(prev?.[item.ex], x.side, n),
    };
  });
}

/** "Last time" for the n-th set (0-based) of an exercise on a side: the earlier sets on that side (all of them when
 * none was on that side), the same place when it exists, else the last one. */
function lastTimeFor(list, side, n) {
  if (!Array.isArray(list) || !list.length) return null;
  const valid = list.filter(isObj);
  const same = valid.filter((e) => (e.side ?? null) === (side ?? null));
  const pool = same.length ? same : valid;
  return pool[n] ?? pool[pool.length - 1] ?? null;
}

/**
 * Whether My equipment's list of a kind counts: its switch is on (2.1: a kind switched off keeps its list for later
 * and counts nowhere — not in loads, the row's line or Only what I have). Equipment that names no kind at all (never
 * answered, or an older caller's) uses its lists as they are.
 * @param {object|null} equipment kv 'library'.equipment
 * @param {'band'|'miniband'|'dumbbell'|'kettlebell'} kind
 * @returns {boolean}
 */
export function kindOn(equipment, kind) {
  const kinds = equipment?.kinds;
  return !Array.isArray(kinds) || !kinds.length || kinds.includes(kind);
}

/**
 * The target of an item's sets: reps or seconds, the load resolved against My equipment. A weight hint of a library
 * or plan workout snaps to the rider's nearest dumbbell (or kettlebell, by the exercise's equipment) when he lists
 * any, else stays as it is; an own or shared workout's weight is kept as typed. A band: the rider's band of that id,
 * else his band nearest to the level hint, else the level alone (`colour: null`: no band of his listed yet). A kind
 * switched off in My equipment lists nothing here (kindOn).
 * @param {StrengthItem} item
 * @param {{ equipment?: object|null, workout?: StrengthWorkout|null }} [opts]
 * @returns {SetTarget}
 */
export function itemTarget(item, { equipment = null, workout = null } = {}) {
  const out = {
    reps: item?.mode === 'reps' && isNum(item.reps) ? item.reps : null,
    sec: item?.mode === 'time' && isNum(item.sec) ? item.sec : null,
    kg: null, band: null, pair: false,
  };
  const load = item?.load;
  if (!isObj(load)) return out;
  if (isNum(load.kg) && load.kg > 0) {
    out.pair = load.pair === true;
    out.kg = resolveKg(item, load.kg, equipment, workout);
    return out;
  }
  const band = resolveBand(item, load, equipment, workout);
  if (band) out.band = { level: band.level, colour: band.colour };
  return out;
}

/** Whether a workout is ready-made: its weights and bands are hints, and it starts with what was used last (4.18.0). */
export const isReadyMade = (workout) => workout?.source === 'library' || workout?.source === 'plan';

/**
 * The kinds of weight an exercise takes, in the order they are tried: one that takes either tries first the one the
 * workout's other exercises use (2.1: Kettlebell 15's goblet squat holds the kettlebell of its swings), then its own
 * order. Never empty.
 * @param {string} ex
 * @param {object|null} workout
 * @returns {('dumbbell'|'kettlebell')[]}
 */
export function weightKinds(ex, workout) {
  const info = exerciseInfo(ex, workout);
  const own = [info.equip, ...info.equipAlt].filter((k) => k === 'dumbbell' || k === 'kettlebell');
  const others = new Set((Array.isArray(workout?.blocks) ? workout.blocks : [])
    .flatMap((b) => (Array.isArray(b?.items) ? b.items : []))
    .filter((it) => isObj(it) && it.ex !== ex).map((it) => exerciseInfo(it.ex, workout).equip));
  const kinds = [...own.filter((k) => others.has(k)), ...own.filter((k) => !others.has(k))];
  return kinds.length ? kinds : ['dumbbell'];
}

/**
 * A library or plan workout's weight: one the rider owns of any kind the exercise takes stays (4.18.0: the kettlebell he
 * used, also beside dumbbells; so a weight worked out once comes out the same again); else, and for a built-in `hint`,
 * his nearest of the first kind he lists any of. His own and shared workouts: as it is.
 */
export function resolveKg(item, kg, equipment, workout, { hint = false } = {}) {
  if (!isReadyMade(workout)) return kg;
  if (!hint && weightKinds(item.ex, workout).some((kind) => kindOn(equipment, kind)
    && Math.abs((nearestWeight(equipment, kg, { kind }) ?? Infinity) - kg) < 0.01)) return kg;
  for (const kind of weightKinds(item.ex, workout)) {
    const mine = kindOn(equipment, kind) ? nearestWeight(equipment, kg, { kind }) : null;
    if (mine !== null) return mine;
  }
  return kg;
}

/** The rider's weights of a kind (kg above 0), whatever its switch says. */
const weightsOf = (equipment, kind) => {
  const list = equipment?.[kind === 'kettlebell' ? 'kettlebells' : 'dumbbells'];
  return Array.isArray(list) ? list.filter((v) => isNum(v) && v > 0) : [];
};

/**
 * 4.19.0: the kind of weight that `kg` is one of: of the kinds the exercise takes that are switched on in My equipment,
 * the first whose list holds it (pounds are kept to 0.01 kg); null when none does. One rule for the next heavier weight
 * and for the chips of the rest (strength-live.loadChoices).
 * @param {string} ex
 * @param {number} kg
 * @param {{ equipment?: object|null, workout?: object|null }} [opts]
 * @returns {'dumbbell'|'kettlebell'|null}
 */
export function kindOfWeight(ex, kg, { equipment = null, workout = null } = {}) {
  return weightKinds(ex, workout).find((k) => kindOn(equipment, k)
    && weightsOf(equipment, k).some((v) => Math.abs(v - kg) < 0.01)) ?? null;
}

/**
 * 4.18.0: the rider's next heavier weight for an exercise, from the list that holds `kg` (else the first kind he lists
 * any of); null without one, and when it would be more than half as heavy again.
 * @param {string} ex
 * @param {number} kg
 * @param {{ equipment?: object|null, workout?: object|null }} [opts]
 * @returns {number|null}
 */
export function heavierWeight(ex, kg, { equipment = null, workout = null } = {}) {
  const held = kindOfWeight(ex, kg, { equipment, workout });
  const list = held ? weightsOf(equipment, held) : weightKinds(ex, workout).filter((k) => kindOn(equipment, k))
    .map((k) => weightsOf(equipment, k)).find((l) => l.length) ?? [];
  const next = Math.min(...list.filter((v) => v > kg + 0.01));   // pounds are kept to 0.01 kg
  return next <= kg * 1.5 + 0.01 ? next : null;
}

/** A band: the rider's band of that id, else his nearest to the level hint, else the level alone (id null, colour
 * null); null when nothing is known. Mini-bands for an 'm…' id or a mini-band exercise; none while that kind is
 * switched off in My equipment (kindOn). `was` (4.18.0): the band used last time, { level, colour }, in place of the hint. */
function resolveBand(item, load, equipment, workout, was = null) {
  const mini = typeof load.band === 'string' ? load.band.startsWith('m')
    : exerciseInfo(item.ex, workout).equip === 'miniband';
  const on = kindOn(equipment, mini ? 'miniband' : 'band');
  const key = mini ? 'minibands' : 'bands';
  const list = on && Array.isArray(equipment?.[key]) ? equipment[key] : [];
  const mine = was ? list.find((b) => isObj(b) && b.level === was.level && (b.colour ?? null) === (was.colour ?? null))
    : typeof load.band === 'string' ? list.find((b) => isObj(b) && b.id === load.band && isNum(b.level)) : null;
  const level = was ? was.level : isNum(load.bandLevel) ? load.bandLevel : null;
  const band = mine ?? (level !== null && on ? nearestBand(equipment, level, { mini }) : null);
  if (band) return { id: band.id, level: band.level, colour: typeof band.colour === 'string' ? band.colour : null };
  return level !== null ? { id: null, level, colour: null } : null;
}

/**
 * The workout as it is run (record.strength.workout, "the plan as run"): a validated copy whose loads are the ones
 * the rider uses — a library or plan weight hint snapped as itemTarget() does, a band level (or a band that is gone)
 * turned into his nearest band `{ band: id, bandLevel: its level }`; a level with no band listed stays a level, a band
 * that is gone without a level becomes body weight. Not a valid workout → null.
 * 4.18.0: in a library or plan workout `used` (strength-progress.lastLoads: what the rider used in it last time, per
 * exercise) takes the hint's place: kept when he owns it, of whichever kind, else snapped the same way; his own and shared workouts keep their weights.
 * @param {StrengthWorkout} workout
 * @param {{ equipment?: object|null, used?: Record<string, { kg?: number, band?: object }>|null }} [opts]
 * @returns {StrengthWorkout|null}
 */
export function resolveLoads(workout, { equipment = null, used = null } = {}) {
  const w = validateStrengthWorkout(workout);
  if (!w) return null;
  const loadOf = (it) => {
    const load = it.load;
    if (!load) return null;
    const was = isReadyMade(w) ? used?.[it.ex] : null;
    if (isNum(load.kg)) return { kg: resolveKg(it, was?.kg ?? load.kg, equipment, w, { hint: !was?.kg }), pair: load.pair === true };
    const band = resolveBand(it, load, equipment, w, was?.band ?? null);
    if (!band) return null;
    return band.id ? { band: band.id, bandLevel: band.level } : { bandLevel: band.level };
  };
  return { ...w, blocks: w.blocks.map((b) => ({ ...b, items: b.items.map((it) => ({ ...it, load: loadOf(it) })) })) };
}

/** The equipment and tempo an exercise id has: the catalogue's, else the workout's own exercise, else none. */
function exerciseInfo(ex, workout) {
  const cat = exerciseById(ex);
  const own = cat ? null : (Array.isArray(workout?.exercises) ? workout.exercises : []).find((x) => x?.id === ex);
  const src = cat ?? own ?? {};
  return {
    equip: typeof src.equip === 'string' ? src.equip : 'none',
    equipAlt: Array.isArray(src.equipAlt) ? src.equipAlt : [],
    tempo: isObj(src.tempo) ? src.tempo : null,
  };
}

function ownMap(w) {
  return new Map((w.exercises ?? []).map((x) => [x.id, x]));
}

/** Seconds a rep takes: `tempoOf(ex)` when given, else the catalogue's tempo (down + up + hold), else 3 s. */
function repSecOf(ex, { tempoOf, own } = {}) {
  const fromOpt = typeof tempoOf === 'function' ? tempoOf(ex) : null;
  const tempo = isObj(fromOpt) ? fromOpt : exerciseById(ex)?.tempo ?? own?.get?.(ex)?.tempo ?? null;
  if (isObj(tempo)) {
    const sum = [tempo.down, tempo.up, tempo.hold].reduce((a, v) => a + (isNum(v) && v > 0 ? v : 0), 0);
    if (sum > 0) return sum;
  }
  return L.tempoSec;
}

/** A work set's estimated seconds: reps × seconds per rep (a ladder's of that set; 4.17.0 and the 5 s of one that always
 * ends alone), or its seconds (one side). */
function workSecOf(item, ctx, set = 1) {
  if (item.mode === 'time') return item.sec;
  return setReps(item, set) * repSecOf(item.ex, ctx) + (endsAlone(item, ctx.own) ? L.repAutoExtraSec : 0);
}

/** 4.17.0: whether an item's rep sets end on their own whatever repSets says (exercises.repsEndAlone). */
function endsAlone(item, own) {
  return item.mode === 'reps' && styled(item.ex, own);
}

/** 4.17.0: whether an exercise of a workout is a stretch, a yoga pose or a Pilates move (a catalogue one, or its own). */
function styled(ex, own) {
  return repsEndAlone(exerciseById(ex) ?? own?.get?.(ex));
}

// ---- estimate and totals ------------------------------------------------------------------------------------------

/** Sums of a validated workout's plan: work (reps × tempo or seconds, per side), rests, timed side switches. */
function planSums(w, { prepSec, tempoOf }) {
  const ctx = { tempoOf, own: ownMap(w) };
  const sums = { prepSec, workSec: 0, restSec: 0, switchSec: 0, sets: 0 };
  const amrap = new Set();
  for (const x of skeleton(w, { prepSec, repSets: 'tap' })) {
    const block = w.blocks[x.b];
    if (block?.format === 'amrap') {   // 2.6.0: an AMRAP is its time (work), its sets unknown until it is done
      if (!amrap.has(x.b)) sums.workSec += block.capSec ?? L.capDefaultSec;
      amrap.add(x.b);
      if (x.kind === 'rest') sums.restSec += x.sec;
      continue;
    }
    if (x.kind === 'rest') sums.restSec += x.sec;
    else if (x.kind === 'switch') sums.switchSec += x.sec;
    else if (x.kind === 'work') {
      sums.sets += 1;
      sums.workSec += workSecOf(block.items[x.k], ctx, x.s);
    }
  }
  return sums;
}

/**
 * The estimate in seconds (PLAN §3.4): get-ready + Σ work (reps × tempo — the catalogue's down + up + hold, 3 s a rep
 * when unknown, 5 s more for a rep set that always ends alone — or seconds, per side) + Σ rests (as expandSteps
 * places them) + 5 s per timed side switch. The same whatever repSets says. Shown as whole minutes (estimateMinutes).
 * Not a valid workout → 0.
 * @param {StrengthWorkout} workout
 * @param {{ defaults?: Partial<StepDefaults>,
 *   tempoOf?: (ex: string) => { down: number, up: number, hold: number }|null }} [opts]
 * @returns {number}
 */
export function estimateSec(workout, { defaults = {}, tempoOf = null } = {}) {
  const w = validateStrengthWorkout(workout, { tempoOf });
  if (!w) return 0;
  const s = planSums(w, { prepSec: stepDefaults(defaults).prepSec, tempoOf });
  return s.prepSec + s.workSec + s.restSec + s.switchSec;
}

/**
 * The estimate as whole minutes, rounded to the nearest (508 s → 8); 0 below 60 s, which views show as "under 1 min".
 * @param {number} sec
 * @returns {number}
 */
export function estimateMinutes(sec) {
  return isNum(sec) && sec >= 60 ? Math.round(sec / 60) : 0;
}

/**
 * Totals of a workout as planned: exercises (its rows, 4.17.1: one that comes twice counts twice, as the player numbers
 * them and the page lists them), work sets (each side counts, as each is logged), planned
 * work, rest and timed-switch seconds (without get-ready). Not a valid workout → zeros.
 * @param {StrengthWorkout} workout
 * @param {{ tempoOf?: (ex: string) => { down: number, up: number, hold: number }|null }} [opts]
 * @returns {{ exercises: number, sets: number, workSec: number, restSec: number, switchSec: number }}
 */
export function workoutTotals(workout, { tempoOf = null } = {}) {
  const w = validateStrengthWorkout(workout, { tempoOf });
  if (!w) return { exercises: 0, sets: 0, workSec: 0, restSec: 0, switchSec: 0 };
  const s = planSums(w, { prepSec: 0, tempoOf });
  const exercises = w.blocks.reduce((n, b) => n + b.items.length, 0);
  return { exercises, sets: s.sets, workSec: s.workSec, restSec: s.restSec, switchSec: s.switchSec };
}

/**
 * A new own-workout id: 'sw-' + base-36 of `now`, unique among `taken` (+1 ms until free).
 * @param {number} now epoch ms
 * @param {Iterable<string>} [taken]
 * @returns {string}
 */
export function newStrengthId(now, taken = []) {
  const used = new Set(taken);
  let t = Math.max(0, Math.floor(Number(now) || 0));
  while (used.has(`sw-${t.toString(36)}`)) t += 1;
  return `sw-${t.toString(36)}`;
}

/**
 * 2.9.0: a workout made a little harder for a plan's later weeks ("one more round", PLAN §3.5 Strength basics): each
 * main block gets `n` more rounds (Circuit, Intervals, Superset, EMOM; at most 20), a Sets block `n` more sets of each
 * exercise (at most 10; a ladder keeps its own sets). AMRAP blocks, the warm-up and the cool-down stay as they are.
 * The same id, so the plan's day and "Last time" still name the workout. A fresh object; `n` < 1 returns the workout.
 * @param {StrengthWorkout} workout
 * @param {number} [n]
 * @returns {StrengthWorkout}
 */
export function oneMoreRound(workout, n = 1) {
  const more = Number.isInteger(n) && n > 0 ? n : 0;
  if (!more || !Array.isArray(workout?.blocks)) return workout;
  const { rounds, sets } = STRENGTH_LIMITS;
  return {
    ...workout,
    blocks: workout.blocks.map((b) => {
      if (b?.kind !== 'main' || b.format === 'amrap') return b;
      if (b.format === 'sets') {
        return { ...b, items: (b.items ?? []).map((it) => (Array.isArray(it?.ladder) ? it
          : { ...it, sets: Math.min(sets.max, (Number.isInteger(it?.sets) ? it.sets : 1) + more) })) };
      }
      return { ...b, rounds: Math.min(rounds.max, (Number.isInteger(b.rounds) ? b.rounds : 1) + more) };
    }),
  };
}

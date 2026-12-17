// Your own strength workouts (2.1 H5; UX_SPEC §5.15, §7.36.1, PLAN §4.6, ARCHITECTURE §10 D34): the strength editor's
// pure model. A draft (name, note, blocks of exercises) and every edit on it — a block's format, rounds and rests; add,
// change, move, duplicate, delete (and put back: the 10 s Undo) a block or an exercise — the default dose of a new
// exercise for its block's format, the sticky footer's live totals ("About 24 min · 8 exercises · 18 sets": the same
// sums as strength.estimateSec and workoutTotals, without their clamp, so a draft past 3 hours says how long it is),
// the checks Save runs (copy keys with typed params, no copy), "Copy to my workouts" of a library workout, and the list
// of your workouts in kv 'library'.workouts (at most 50, library.LIBRARY_LIMITS). Pure: no DOM, no clock (`now` is
// passed in), no English. Its views: js/ui/views/edit.js and js/ui/strength-editor.js. The pattern is the 1.3 bike
// editor's model, js/core/workout-draft.js.
//
// A draft's blocks and items are the StrengthBlock / StrengthItem shapes of js/core/strength.js with a few draft-only
// fields that toWorkout() leaves out: each block and item has a `key` (stable while it moves: focus and Undo find it
// again), and a block keeps the rest and work time its rows show (`restSec`: a circuit's "Rest between exercises", an
// intervals block's "Rest"; `workSec`: an intervals block's "Work"), so a block without exercises still has them and a
// new exercise takes them.

import {
  BLOCK_FORMATS, BLOCK_KINDS, INTENSITIES, ITEM_MODES, STRENGTH_ID_RE, STRENGTH_LIMITS, newStrengthId, resolveLoads,
  validateStrengthWorkout,
} from './strength.js';
import { exerciseById, gatherStretches, repsEndAlone, stretchesAfter, validateOwnExercise } from './exercises.js';
import { LIBRARY_LIMITS } from './library.js';
import { kgToLb, lbToKg } from './format.js';
import { OPTIONS } from './settings.js';

/**
 * @typedef {import('./strength.js').StrengthWorkout} StrengthWorkout
 * @typedef {import('./strength.js').StrengthBlock} StrengthBlock
 * @typedef {import('./strength.js').StrengthItem} StrengthItem
 * @typedef {StrengthItem & { key: string }} DraftItem
 * @typedef {{ key: string, kind: 'warmup'|'main'|'cooldown', format: 'circuit'|'sets'|'intervals'|'superset',
 *   rounds: number, roundRestSec: number, restSec: number, workSec: number, items: DraftItem[] }} DraftBlock
 * @typedef {{
 *   id: string|null,            // the workout being edited ('sw-…'); null until a new one is saved
 *   name: string, note: string, // as typed (Save trims and checks them)
 *   intensity: 'easy'|'steady'|'hard',
 *   blocks: DraftBlock[],       // in page order: an optional warm-up, 1–4 main blocks, an optional cool-down
 *   exercises: object[],        // your own exercises it uses (OwnExercise, copied in at Save)
 *   from: string|null,          // "Copy to my workouts": the workout the copy started from ('st-…'), else null
 *   seq?: number,               // the last key handed out
 * }} StrengthDraft
 * @typedef {{ kind: 'block'|'item', block: number, index: number, value: object, key?: string|null,
 *   format?: string, main?: number|null }} Removed  what a delete took out, for its Undo (restoreBlock / restoreItem
 *   put it back in its place); `key` and `format`: the block's, when an exercise was removed; `main`: a deleted main
 *   block's place among the main blocks
 * @typedef {{ key: string, params?: object, focus: 'name'|'list'|'save'|{ block: number } }} SaveProblem  a Save
 *   check: its copy key (`sed.*`), typed params, and where the focus moves
 * @typedef {{ prepSec?: number, restSetSec?: number }} EditorDefaults  settings.strength
 */

const L = STRENGTH_LIMITS;

/**
 * What a new block of each format starts with (PLAN §4.6; the expansion of PLAN §3.4 plays them all). Seconds.
 * Sets takes its rest from Settings › Strength (settings.strength.restSetSec).
 */
export const FORMAT_PRESETS = Object.freeze({
  circuit: Object.freeze({ rounds: 3, restSec: 15, roundRestSec: 60 }),   // every exercise once, round after round
  sets: Object.freeze({ rounds: 1, sets: 3 }),                             // all sets of one exercise, then the next
  intervals: Object.freeze({ rounds: 8, workSec: 20, restSec: 10 }),       // Tabata: 20 s on, 10 s off, 8 times
  superset: Object.freeze({ rounds: 3, roundRestSec: 60 }),                // two exercises back to back, then a rest
  emom: Object.freeze({ rounds: 2 }),            // 2.6.0: each exercise at the start of a minute, twice round
  amrap: Object.freeze({ capSec: 600 }),         // 2.6.0: as many rounds as possible in 10 minutes
});

/** A warm-up's or cool-down's circuit (UX §5.15): one round, 0:10 between its exercises, usually timed. */
export const EASY_BLOCK_PRESET = Object.freeze({ rounds: 1, restSec: 10, roundRestSec: 0 });

/** The editor's own numbers (UX §7.36.1). */
export const EDITOR_LIMITS = Object.freeze({
  workouts: LIBRARY_LIMITS.workouts,     // 50 of your own
  defaultRestSec: 60,                    // a Sets exercise's rest when Settings › Strength gives none
  defaultWorkSec: 30,                    // the work time a block keeps until it becomes an intervals block
  // the time stepper (a timed set, a rest): 5 s steps below 1:00, 15 s to 5:00, 30 s above
  timeGrid: Object.freeze([Object.freeze({ below: 60, step: 5 }), Object.freeze({ below: 300, step: 15 }),
    Object.freeze({ below: Infinity, step: 30 })]),
});

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const list = (v) => (Array.isArray(v) ? v : []);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const intIn = (v, { min, max }, fallback) => (isNum(v) ? clamp(Math.round(v), min, max) : fallback);
const round2 = (v) => Math.round(v * 100) / 100;

// ---- text -------------------------------------------------------------------------------------------------------

const BIDI_RE = /[‪-‮⁦-⁩‎‏؜]/g;

/**
 * A name as Save stores it (strength.validateStrengthWorkout): bidi marks and controls stripped, spaces collapsed,
 * trimmed, at most 40 characters (code points: an emoji is never split).
 * @param {unknown} v
 * @returns {string}
 */
export function cleanName(v) {
  if (typeof v !== 'string') return '';
  const s = v.replace(BIDI_RE, '').replace(/\s+/g, ' ').replace(/[\u0000-\u001F\u007F-\u009F]/g, '').trim();
  return Array.from(s).slice(0, L.nameLength).join('').trim();
}

/** A note as Save stores it: line breaks kept, at most 200 characters. */
function cleanNote(v) {
  if (typeof v !== 'string') return '';
  const s = v.replace(BIDI_RE, '').replace(/\r\n?/g, '\n').replace(/[\t\v\f]/g, ' ')
    .replace(/[\u0000-\u0009\u000B-\u001F\u007F-\u009F]/g, '').trim();
  return Array.from(s).slice(0, L.noteLength).join('').trim();
}

/**
 * `name` cleaned as Save stores it, with " 2", " 3" … added while it is already in `taken` (compared without case); a
 * name cut to make room never ends in half a character ("Copy of Band upper body 2").
 * @param {string} name
 * @param {Iterable<string>} [taken]
 * @returns {string}
 */
export function uniqueName(name, taken = []) {
  const used = new Set([...(taken ?? [])].map((n) => cleanName(n).toLowerCase()));
  const base = cleanName(name);
  if (!used.has(base.toLowerCase())) return base;
  for (let n = 2; n < 1000; n += 1) {
    const suffix = ` ${n}`;
    const candidate = `${Array.from(base).slice(0, L.nameLength - suffix.length).join('').trimEnd()}${suffix}`;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
  return base;
}

// ---- exercises ----------------------------------------------------------------------------------------------------

/** A catalogue exercise, else one of the draft's own exercises, else null. */
function exerciseOf(id, draft) {
  return exerciseById(id) ?? list(draft?.exercises).find((x) => isObj(x) && x.id === id) ?? null;
}

/** An exercise's default dose (its catalogue or own `dose`), kept in the limits. */
function doseOf(x) {
  const d = isObj(x?.dose) ? x.dose : {};
  const mode = x?.mode === 'time' ? 'time' : 'reps';
  return {
    mode,
    reps: mode === 'reps' ? intIn(d.reps, L.reps, 10) : null,
    sec: mode === 'time' ? intIn(d.sec, L.sec, EDITOR_LIMITS.defaultWorkSec) : null,
    sets: intIn(d.sets, L.sets, FORMAT_PRESETS.sets.sets),
    perSide: x?.perSide === true,
  };
}

/**
 * Whether an exercise's weight is a pair by default ("2 × 8 kg", the dose sheet's Two dumbbells on before a weight is
 * picked): only one done with a dumbbell in each hand — a dumbbell exercise for both sides at once that takes no
 * kettlebell instead (2.1: the floor press, the Romanian deadlift, the standing press, the curl), while My equipment
 * says the dumbbells come in pairs. A goblet squat holds one weight at the chest (a dumbbell or the kettlebell), a
 * one-arm row works one side at a time, a kettlebell is one: a single weight until the rider switches Two on.
 * @param {object|null} exercise a catalogue entry or your own exercise
 * @param {{ perSide?: boolean|null, pairs?: boolean }} [opts] perSide: the dose's Each side (else the exercise's own);
 *   pairs: My equipment's "I have them in pairs" (equipment.pairs)
 * @returns {boolean}
 */
export function defaultPair(exercise, { perSide = null, pairs = true } = {}) {
  const sided = typeof perSide === 'boolean' ? perSide : exercise?.perSide === true;
  const bell = list(exercise?.equipAlt).includes('kettlebell');
  return pairs !== false && exercise?.equip === 'dumbbell' && !bell && !sided;
}

/** Settings › Strength's rests (0–600 s), with their defaults. */
function restDefaults(defaults) {
  const d = isObj(defaults) ? defaults : {};
  return { set: intIn(d.restSetSec, L.restSec, EDITOR_LIMITS.defaultRestSec) };
}

// ---- blocks and items ----------------------------------------------------------------------------------------------

/** The rows a new block of `format` starts with (a warm-up's or cool-down's circuit: one round, 0:10). */
function blockPreset(kind, format, defaults) {
  if (format === 'sets') {
    return { rounds: FORMAT_PRESETS.sets.rounds, roundRestSec: 0, restSec: restDefaults(defaults).set,
      workSec: EDITOR_LIMITS.defaultWorkSec };
  }
  if (format === 'intervals') {
    const p = FORMAT_PRESETS.intervals;
    // with one exercise the rest between intervals is the rest between rounds (UX §7.36): both the block's Rest
    return { rounds: p.rounds, roundRestSec: p.restSec, restSec: p.restSec, workSec: p.workSec };
  }
  if (format === 'superset') {
    const p = FORMAT_PRESETS.superset;
    return { rounds: p.rounds, roundRestSec: p.roundRestSec, restSec: 0, workSec: EDITOR_LIMITS.defaultWorkSec };
  }
  if (format === 'emom') {   // 2.6.0
    return { rounds: FORMAT_PRESETS.emom.rounds, roundRestSec: 0, restSec: 0, workSec: EDITOR_LIMITS.defaultWorkSec };
  }
  if (format === 'amrap') {
    return { rounds: 1, roundRestSec: 0, restSec: 0, workSec: EDITOR_LIMITS.defaultWorkSec,
      capSec: FORMAT_PRESETS.amrap.capSec };
  }
  const p = kind === 'main' ? FORMAT_PRESETS.circuit : EASY_BLOCK_PRESET;
  return { rounds: p.rounds, roundRestSec: p.roundRestSec, restSec: p.restSec, workSec: EDITOR_LIMITS.defaultWorkSec };
}

/** The next key of a draft (k1, k2 …) and the draft's new counter. */
function keyer(draft) {
  let seq = isNum(draft?.seq) ? draft.seq : 0;
  for (const b of list(draft?.blocks)) {
    for (const k of [b?.key, ...list(b?.items).map((it) => it?.key)]) {
      const n = typeof k === 'string' && /^k\d+$/.test(k) ? Number(k.slice(1)) : 0;
      if (n > seq) seq = n;
    }
  }
  return { next: () => `k${++seq}`, get seq() { return seq; } };
}

/** A load as the model keeps it (strength.validateItem's rule): kg with pair, a band id and / or a level, or null. */
function copyLoad(raw) {
  if (!isObj(raw)) return null;
  if (isNum(raw.kg)) return raw.kg > 0 ? { kg: round2(clamp(raw.kg, L.kg.min, L.kg.max)), pair: raw.pair === true } : null;
  const band = typeof raw.band === 'string' && /^(b[1-8]|m[1-6])$/.test(raw.band) ? raw.band : null;
  const level = isNum(raw.bandLevel) ? clamp(Math.round(raw.bandLevel), L.bandLevel.min, L.bandLevel.max) : null;
  if (band && level !== null) return { band, bandLevel: level };
  if (band) return { band };
  if (level !== null) return { bandLevel: level };
  return null;
}

/** An item kept in the limits (a missing reps or time takes the default). */
function cleanItem(raw, key) {
  const mode = ITEM_MODES.includes(raw?.mode) ? raw.mode : 'reps';
  const ladder = ladderOf(mode === 'reps' ? raw?.ladder : null);
  return {
    ...(ladder ? { ladder } : {}),   // 2.6.0: a ladder's reps, set by set
    key,
    ex: typeof raw?.ex === 'string' ? raw.ex : '',
    mode,
    reps: mode === 'reps' ? intIn(raw?.reps, L.reps, 10) : null,
    sec: mode === 'time' ? intIn(raw?.sec, L.sec, EDITOR_LIMITS.defaultWorkSec) : null,
    sets: intIn(raw?.sets, L.sets, 1),
    restSec: intIn(raw?.restSec, L.restSec, 0),
    load: copyLoad(raw?.load),
    perSide: raw?.perSide === true,
  };
}

/** A ladder as typed or stored: 2–10 reps values in their limits, else null (2.6.0). */
export function ladderOf(raw) {
  const values = (Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(/[^0-9]+/) : [])
    .map((v) => (typeof v === 'string' && v !== '' ? Number(v) : v)).filter((v) => isNum(v) && v > 0)
    .slice(0, L.ladder.max).map((v) => intIn(v, L.reps, 1));
  return values.length >= L.ladder.min ? values : null;
}

/** An item as its block's format plays it: one set outside Sets; a circuit's items share the block's rest; a
 * superset's go back to back; an intervals block's are timed by its Work and Rest; 2.6.0: an EMOM's and an AMRAP's
 * have no rest of their own; a ladder only in Sets (its length is the sets). */
function fitItem(item, block) {
  const out = { ...item };
  if (block.format !== 'sets' || out.mode !== 'reps') delete out.ladder;
  if (out.ladder) Object.assign(out, { sets: out.ladder.length, reps: out.ladder[0] });
  if (block.format === 'emom' || block.format === 'amrap') out.restSec = 0;
  if (block.format !== 'sets') out.sets = 1;
  if (block.format === 'circuit') out.restSec = block.restSec;
  else if (block.format === 'superset') out.restSec = 0;
  else if (block.format === 'intervals') {
    out.mode = 'time';
    out.reps = null;
    out.sec = block.workSec;
    out.restSec = block.restSec;
  }
  return out;
}

/** An item moved from a block of `fromFormat` into `block` (Change format, or Undo into a block that changed since):
 * the exercise's own measure back after Intervals, its usual sets and the block's rest in Sets, then fitted. */
function refitItem(item, fromFormat, block, draft) {
  let out = { ...item };
  if (fromFormat === block.format) return fitItem(out, block);
  const x = exerciseOf(item.ex, draft);
  if (fromFormat === 'intervals') {
    const d = doseOf(x ?? { mode: item.mode, dose: {} });
    out = { ...out, mode: d.mode, reps: d.reps, sec: d.sec };
  }
  if (block.format === 'sets') out = { ...out, sets: doseOf(x).sets, restSec: block.restSec };
  return fitItem(out, block);
}

/** The rest a block's rows show, read from a stored block: a circuit's shared rest between exercises, an intervals
 * block's rest, a Sets block's first rest (new exercises take it). */
function blockRestOf(block, defaults) {
  const items = list(block?.items);
  if (block?.format === 'superset') return 0;
  if (block?.format === 'sets') return items.length ? items[0].restSec : restDefaults(defaults).set;
  if (!items.length) return blockPreset(block?.kind ?? 'main', block?.format ?? 'circuit', defaults).restSec;
  // one interval exercise never rests after itself: the rest between its intervals is the round rest (a library or
  // shared "10 × (0:20 on, 0:40 off)" may keep its item's own rest at 0)
  if (block?.format === 'intervals' && items.length === 1 && isNum(block.roundRestSec)) return block.roundRestSec;
  return items[0].restSec;   // a circuit's last exercise never rests (the round rest follows): the first one says it
}

/** A draft block from a stored (validated) block. */
function draftBlock(b, keys, defaults) {
  const format = BLOCK_FORMATS.includes(b.format) ? b.format : 'circuit';
  const work = format === 'intervals' && isNum(b.items?.[0]?.sec) ? b.items[0].sec : EDITOR_LIMITS.defaultWorkSec;
  return {
    key: keys.next(), kind: b.kind, format,
    rounds: format === 'amrap' ? 1 : intIn(b.rounds, L.rounds, 1), roundRestSec: intIn(b.roundRestSec, L.roundRestSec, 0),
    restSec: intIn(blockRestOf({ ...b, format }, defaults), L.restSec, 0), workSec: intIn(work, L.sec, 30),
    ...(format === 'amrap' ? { capSec: capOf(b.capSec) } : {}),
    items: list(b.items).map((it) => cleanItem(it, keys.next())),
  };
}

/** An AMRAP's time in whole minutes, 1–60 (2.6.0). */
function capOf(v) {
  return isNum(v) ? Math.round(clamp(v, L.capSec.min, L.capSec.max) / 60) * 60 : L.capDefaultSec;
}

/** The main blocks' indexes in draft.blocks. */
function mainIndexes(draft) {
  return list(draft?.blocks).map((b, i) => (b.kind === 'main' ? i : -1)).filter((i) => i >= 0);
}

function itemCount(draft) {
  return list(draft?.blocks).reduce((n, b) => n + list(b?.items).length, 0);
}

/** A draft with `blocks` (and the key counter) replaced. */
function withBlocks(draft, blocks, keys = null) {
  return { ...draft, blocks, seq: keys ? keys.seq : draft.seq };
}

// ---- drafts --------------------------------------------------------------------------------------------------

/**
 * A new workout's draft ("How should it run?" answered): no name, one main block of `format`, no exercise yet.
 * @param {'circuit'|'sets'|'intervals'|'superset'} format
 * @param {{ defaults?: EditorDefaults }} [opts]
 * @returns {StrengthDraft}
 */
export function newDraft(format, { defaults = {} } = {}) {
  const f = Object.hasOwn(FORMAT_PRESETS, format) ? format : 'circuit';
  return { id: null, name: '', note: '', intensity: 'steady',
    blocks: [{ key: 'k1', kind: 'main', format: f, ...blockPreset('main', f, defaults), items: [] }],
    exercises: [], from: null, seq: 1 };
}

/**
 * The draft of one of your workouts (Edit): a copy, so editing never touches the saved workout. A workout the model
 * refuses gives an empty circuit draft.
 * @param {StrengthWorkout} workout
 * @param {{ defaults?: EditorDefaults }} [opts]
 * @returns {StrengthDraft}
 */
export function draftOf(workout, { defaults = {} } = {}) {
  const w = validateStrengthWorkout(workout);
  if (!w) return newDraft('circuit', { defaults });
  const keys = keyer(null);
  const blocks = w.blocks.map((b) => draftBlock(b, keys, defaults));
  return {
    id: w.source === 'library' ? null : w.id,
    name: typeof w.name === 'string' ? w.name : '',
    note: w.note ?? '',
    intensity: INTENSITIES.includes(w.intensity) ? w.intensity : 'steady',
    blocks,
    exercises: list(w.exercises).map((x) => structuredClone(x)),
    from: null,
    seq: keys.seq,
  };
}

/**
 * "Copy to my workouts": a workout (a library one, or one of yours for Duplicate) as a new draft — id null, `from` its
 * id, named `name` (the view's "Copy of {name}", made unique against the list's names). A library or plan workout's
 * loads become the ones its page showed the rider (strength.resolveLoads against My equipment: a weight hint his
 * nearest weight, a band level his nearest band), since a copy is his own and plays its loads as they are; with no
 * weight or band of that kind listed (or that kind switched off in My equipment), the hint stays; `used` (4.18.0), what
 * he used in it last time, takes the hint's place there as on the page. One of yours keeps its loads.
 * @param {StrengthWorkout} workout
 * @param {{ name: string, taken?: Iterable<string>, defaults?: EditorDefaults, equipment?: object|null,
 *   used?: object|null }} opts
 *   taken: names already in the list; equipment: kv 'library'.equipment; used: ctx.train.lastLoads(id)
 * @returns {StrengthDraft}
 */
export function copyOf(workout, { name, taken = [], defaults = {}, equipment = null, used = null } = {}) {
  const w = validateStrengthWorkout(workout);
  const ready = w?.source === 'library' || w?.source === 'plan';
  const d = draftOf(ready ? resolveLoads(w, { equipment, used }) ?? w : workout, { defaults });
  return { ...d, id: null, from: typeof workout?.id === 'string' ? workout.id : null, name: uniqueName(name, taken) };
}

/**
 * A draft read back from the editor's copy in the tab (2.1: views/edit.js keeps an unsaved draft in sessionStorage, so
 * a reload, or Android discarding the page in the background, does not lose it): its blocks and exercises as the edits
 * keep them — known kinds and formats in the page's order (a warm-up first, 1–4 main blocks, a cool-down last), 12
 * exercises a block and 40 in all, every number in its limits, each with its own key — and your own exercises read
 * through exercises.validateOwnExercise. Null when it is not such a draft (damaged, or an older app's): the editor then
 * starts afresh.
 * @param {unknown} raw
 * @returns {StrengthDraft|null}
 */
export function reviveDraft(raw) {
  if (!isObj(raw) || !Array.isArray(raw.blocks) || !raw.blocks.length || raw.blocks.length > L.mainBlocks.max + 2) {
    return null;
  }
  const used = new Set();
  const fresh = (k) => typeof k === 'string' && /^k\d{1,6}$/.test(k) && !used.has(k) && !!used.add(k);
  const blocks = [];
  for (const b of raw.blocks) {
    if (!isObj(b) || !BLOCK_KINDS.includes(b.kind) || !BLOCK_FORMATS.includes(b.format) || !fresh(b.key)
      || !Array.isArray(b.items) || b.items.length > L.itemsPerBlock) return null;
    const items = [];
    for (const it of b.items) {
      if (!isObj(it) || !fresh(it.key) || typeof it.ex !== 'string' || !STRENGTH_ID_RE.test(it.ex)) return null;
      items.push(cleanItem(it, it.key));
    }
    blocks.push({ key: b.key, kind: b.kind, format: b.format, rounds: intIn(b.rounds, L.rounds, 1),
      roundRestSec: intIn(b.roundRestSec, L.roundRestSec, 0), restSec: intIn(b.restSec, L.restSec, 0),
      workSec: intIn(b.workSec, L.sec, EDITOR_LIMITS.defaultWorkSec), items,
      ...(b.format === 'amrap' ? { capSec: capOf(b.capSec) } : {}) });
  }
  const order = blocks.map((b) => `${b.kind};`).join('');
  if (!/^(warmup;)?(main;){1,4}(cooldown;)?$/.test(order) || itemCount({ blocks }) > L.items) return null;
  const typed = (v, max) => (typeof v === 'string' ? Array.from(v).slice(0, max).join('') : '');
  const draft = {
    id: typeof raw.id === 'string' && raw.id.startsWith('sw-') && STRENGTH_ID_RE.test(raw.id) ? raw.id : null,
    name: typed(raw.name, L.nameLength), note: typed(raw.note, L.noteLength),
    intensity: INTENSITIES.includes(raw.intensity) ? raw.intensity : 'steady',
    blocks,
    exercises: list(raw.exercises).slice(0, L.items).map((x) => validateOwnExercise(x)).filter(Boolean),
    from: typeof raw.from === 'string' && STRENGTH_ID_RE.test(raw.from) ? raw.from : null,
    seq: isNum(raw.seq) && raw.seq >= 0 && raw.seq < 1e6 ? Math.floor(raw.seq) : 0,
  };
  return { ...draft, seq: keyer(draft).seq };
}

/**
 * The item the picker adds: the exercise's default dose for its block's format (PLAN §4.6) — a circuit, intervals or
 * superset item one set; Sets its default sets with the rider's rest; Intervals timed. With `block` (a draft block)
 * the item takes that block's rest and work time; addItem() fits it to its block anyway.
 * @param {object} exercise a catalogue entry or your own exercise
 * @param {{ format: 'circuit'|'sets'|'intervals'|'superset', defaults?: EditorDefaults, block?: DraftBlock|null }} opts
 * @returns {StrengthItem}
 */
export function newItem(exercise, { format, defaults = {}, block = null } = {}) {
  const f = BLOCK_FORMATS.includes(format) ? format : 'circuit';
  const d = doseOf(exercise);
  const shape = block && block.format === f ? block : { kind: 'main', format: f, ...blockPreset('main', f, defaults) };
  const item = { ex: typeof exercise?.id === 'string' ? exercise.id : '', mode: d.mode, reps: d.reps, sec: d.sec,
    sets: f === 'sets' ? d.sets : 1, restSec: f === 'sets' ? shape.restSec : 0, load: null, perSide: d.perSide };
  const { key, ...out } = fitItem(cleanItem(item, ''), shape);
  void key;
  return out;
}

// ---- block and exercise edits (each returns a new draft; the input is never changed) -------------------------

/**
 * Whether a block of `kind` can be added: one warm-up, one cool-down, at most four main blocks.
 * @param {StrengthDraft} draft
 * @param {'warmup'|'main'|'cooldown'} kind
 * @returns {boolean}
 */
export function canAddBlock(draft, kind) {
  const blocks = list(draft?.blocks);
  if (kind === 'main') return mainIndexes(draft).length < L.mainBlocks.max;
  return (kind === 'warmup' || kind === 'cooldown') && !blocks.some((b) => b.kind === kind);
}

/**
 * Add a block: a warm-up (first), a main block (after the last main one) or a cool-down (last), with its preset; a
 * block that cannot be added leaves the draft as it is (the same object).
 * @param {StrengthDraft} draft
 * @param {{ kind?: 'warmup'|'main'|'cooldown', format?: string, defaults?: EditorDefaults }} [opts]
 * @returns {StrengthDraft}
 */
export function addBlock(draft, { kind = 'main', format = 'circuit', defaults = {} } = {}) {
  if (!canAddBlock(draft, kind)) return draft;
  const f = BLOCK_FORMATS.includes(format) ? format : 'circuit';
  const keys = keyer(draft);
  const block = { key: keys.next(), kind, format: f, ...blockPreset(kind, f, defaults), items: [] };
  const blocks = draft.blocks.slice();
  if (kind === 'warmup') blocks.unshift(block);
  else if (kind === 'cooldown') blocks.push(block);
  else {
    const mains = mainIndexes(draft);
    blocks.splice(mains.length ? mains[mains.length - 1] + 1 : blocks.length, 0, block);
  }
  return withBlocks(draft, blocks, keys);
}

/**
 * Change a block: its format (Change format keeps the exercises and re-presets the dose: one set outside Sets, the
 * exercise's own sets and the rider's rest in Sets, the exercise's own measure back after Intervals, the timed
 * Work and Rest in Intervals; the rounds and rests of the new format), rounds (1–20), rests (0:00–10:00; a circuit's
 * "Rest between exercises" and an intervals block's Rest set every exercise's rest, the latter the rest between
 * rounds too) and an intervals block's Work (0:05–10:00, every exercise's time).
 * @param {StrengthDraft} draft
 * @param {number} block its index in draft.blocks
 * @param {Partial<DraftBlock>} patch
 * @param {{ defaults?: EditorDefaults }} [opts]
 * @returns {StrengthDraft}
 */
export function setBlock(draft, block, patch, { defaults = {} } = {}) {
  const b = draft?.blocks?.[block];
  if (!b || !isObj(patch)) return draft;
  let next = { ...b, items: b.items.slice() };
  if (BLOCK_FORMATS.includes(patch.format) && patch.format !== b.format) {
    next = { ...next, format: patch.format, ...blockPreset(b.kind, patch.format, defaults) };
    next.items = b.items.map((it) => refitItem(it, b.format, next, draft));
  }
  if (isNum(patch.rounds)) next.rounds = intIn(patch.rounds, L.rounds, next.rounds);
  if (isNum(patch.capSec) && next.format === 'amrap') next.capSec = capOf(patch.capSec);   // 2.6.0
  if (isNum(patch.roundRestSec)) next.roundRestSec = intIn(patch.roundRestSec, L.roundRestSec, next.roundRestSec);
  if (isNum(patch.restSec)) {
    next.restSec = intIn(patch.restSec, L.restSec, next.restSec);
    if (next.format === 'circuit' || next.format === 'intervals') {
      next.items = next.items.map((it) => ({ ...it, restSec: next.restSec }));
    }
    if (next.format === 'intervals') next.roundRestSec = next.restSec;
  }
  if (isNum(patch.workSec)) {
    next.workSec = intIn(patch.workSec, L.sec, next.workSec);
    if (next.format === 'intervals') next.items = next.items.map((it) => ({ ...it, mode: 'time', reps: null, sec: next.workSec }));
  }
  const blocks = draft.blocks.slice();
  blocks[block] = next;
  return withBlocks(draft, blocks);
}

/**
 * Move a main block up (−1) or down (+1) among the main blocks (a warm-up stays first, a cool-down last); at either
 * end the draft comes back as it is.
 * @param {StrengthDraft} draft
 * @param {number} block
 * @param {-1|1} dir
 * @returns {StrengthDraft}
 */
export function moveBlock(draft, block, dir) {
  const mains = mainIndexes(draft);
  const at = mains.indexOf(block);
  const to = mains[at + (dir > 0 ? 1 : -1)];
  if (at < 0 || to === undefined) return draft;
  const blocks = draft.blocks.slice();
  [blocks[block], blocks[to]] = [blocks[to], blocks[block]];
  return withBlocks(draft, blocks);
}

/** A copy of a block or an item with new keys. */
function copyBlock(b, keys) {
  return { ...b, key: keys.next(), items: b.items.map((it) => ({ ...it, load: copyLoad(it.load), key: keys.next() })) };
}

/**
 * Duplicate a main block (after it; within the limits: a full workout comes back unchanged).
 * @param {StrengthDraft} draft
 * @param {number} block
 * @returns {StrengthDraft}
 */
export function duplicateBlock(draft, block) {
  const b = draft?.blocks?.[block];
  if (!b || b.kind !== 'main' || !canAddBlock(draft, 'main') || itemCount(draft) + b.items.length > L.items) return draft;
  const keys = keyer(draft);
  const blocks = draft.blocks.slice();
  blocks.splice(block + 1, 0, copyBlock(b, keys));
  return withBlocks(draft, blocks, keys);
}

/**
 * Delete a block; `removed` puts it back (Undo). The last main block stays (a workout has at least one): nothing is
 * removed then.
 * @param {StrengthDraft} draft
 * @param {number} block
 * @returns {{ draft: StrengthDraft, removed: Removed|null }}
 */
export function deleteBlock(draft, block) {
  const b = draft?.blocks?.[block];
  if (!b || (b.kind === 'main' && mainIndexes(draft).length <= L.mainBlocks.min)) return { draft, removed: null };
  const blocks = draft.blocks.slice();
  blocks.splice(block, 1);
  // a main block's place among the main blocks: a warm-up added before the Undo moves every index, not that place
  const main = b.kind === 'main' ? mainIndexes(draft).indexOf(block) : null;
  return { draft: withBlocks(draft, blocks), removed: { kind: 'block', block, index: block, value: b, key: b.key, main } };
}

/**
 * Put a deleted block back in its place: a warm-up first, a cool-down last, a main block where it was among the main
 * blocks (before the main block that took its place, else after the last one, whatever warm-up came or went). When it
 * cannot go back (a warm-up or cool-down added since, four main blocks, the workout full) the draft comes back as it
 * is (the same object).
 * @param {StrengthDraft} draft
 * @param {Removed} removed
 * @returns {StrengthDraft}
 */
export function restoreBlock(draft, removed) {
  const b = removed?.kind === 'block' && isObj(removed.value) ? removed.value : null;
  if (!b || !canAddBlock(draft, b.kind) || itemCount(draft) + list(b.items).length > L.items) return draft;
  const keys = keyer(draft);
  const used = new Set(list(draft.blocks).flatMap((x) => [x.key, ...x.items.map((it) => it.key)]));
  const value = used.has(b.key) || b.items.some((it) => used.has(it.key)) ? copyBlock(b, keys) : b;
  const blocks = draft.blocks.slice();
  if (b.kind === 'warmup') blocks.unshift(value);
  else if (b.kind === 'cooldown') blocks.push(value);
  else {
    const first = blocks[0]?.kind === 'warmup' ? 1 : 0;
    const last = blocks[blocks.length - 1]?.kind === 'cooldown' ? blocks.length - 1 : blocks.length;
    const mains = mainIndexes(draft);
    let at = isNum(removed.block) ? removed.block : last;
    if (isNum(removed.main) && removed.main >= 0) {
      at = removed.main < mains.length ? mains[removed.main] : mains.length ? mains[mains.length - 1] + 1 : first;
    }
    blocks.splice(clamp(at, first, last), 0, value);
  }
  return withBlocks(draft, blocks, keys);
}

/**
 * Append an exercise to a block (at most 12 a block and 40 in all: a full block comes back unchanged), fitted to the
 * block's format.
 * @param {StrengthDraft} draft
 * @param {number} block
 * @param {StrengthItem} item newItem()
 * @returns {StrengthDraft}
 */
export function addItem(draft, block, item) {
  const b = draft?.blocks?.[block];
  if (!b || !isObj(item) || b.items.length >= L.itemsPerBlock || itemCount(draft) >= L.items) return draft;
  const keys = keyer(draft);
  const blocks = draft.blocks.slice();
  blocks[block] = { ...b, items: [...b.items, fitItem(cleanItem(item, keys.next()), b)] };
  return withBlocks(draft, blocks, keys);
}

/**
 * Whether a block can take one more exercise (12 a block, 40 in all).
 * @param {StrengthDraft} draft
 * @param {number} block
 * @returns {boolean}
 */
export function canAddItem(draft, block) {
  const b = draft?.blocks?.[block];
  return !!b && b.items.length < L.itemsPerBlock && itemCount(draft) < L.items;
}

/**
 * Change an exercise's dose (the dose sheet: measure, sets, reps or time, each side, load, rest); values are kept in
 * range (STRENGTH_LIMITS). A new measure without its number takes the exercise's own (else 10 reps or 0:30). Sets stay
 * 1 outside a Sets block; an intervals block's exercises keep its Work and Rest.
 * @param {StrengthDraft} draft
 * @param {number} block
 * @param {number} index
 * @param {Partial<StrengthItem>} patch
 * @returns {StrengthDraft}
 */
export function setItem(draft, block, index, patch) {
  const b = draft?.blocks?.[block];
  const it = b?.items?.[index];
  if (!it || !isObj(patch)) return draft;
  const next = { ...it };
  if (ITEM_MODES.includes(patch.mode) && patch.mode !== it.mode) {
    const own = doseOf({ ...(exerciseOf(it.ex, draft) ?? {}), mode: patch.mode });
    next.mode = patch.mode;
    next.reps = patch.mode === 'reps' ? own.reps ?? 10 : null;
    next.sec = patch.mode === 'time' ? own.sec ?? EDITOR_LIMITS.defaultWorkSec : null;
  }
  if (isNum(patch.reps) && next.mode === 'reps') {
    next.reps = intIn(patch.reps, L.reps, next.reps);
    delete next.ladder;   // 2.6.0: the same reps every set again
  }
  if ('ladder' in patch) {   // 2.6.0: a ladder (10-8-6-4) or none
    const ladder = next.mode === 'reps' ? ladderOf(patch.ladder) : null;
    if (ladder) next.ladder = ladder;
    else delete next.ladder;
  }
  if (isNum(patch.sets) && next.ladder) delete next.ladder;
  if (isNum(patch.sec) && next.mode === 'time') next.sec = intIn(patch.sec, L.sec, next.sec);
  if (isNum(patch.sets)) next.sets = intIn(patch.sets, L.sets, next.sets);
  if (isNum(patch.restSec)) next.restSec = intIn(patch.restSec, L.restSec, next.restSec);
  if ('load' in patch) next.load = copyLoad(patch.load);
  if (typeof patch.perSide === 'boolean') next.perSide = patch.perSide;
  const blocks = draft.blocks.slice();
  const items = b.items.slice();
  items[index] = fitItem(next, b);
  blocks[block] = { ...b, items };
  return withBlocks(draft, blocks);
}

/**
 * Replace an exercise (the dose sheet's Replace): the new exercise with its own measure, number and each side for the
 * block's format; a Sets block keeps the sets and the rest, a load stays when the new exercise takes the same kind —
 * two dumbbells only when the new one is done with a dumbbell in each hand (defaultPair: a goblet squat holds one).
 * @param {StrengthDraft} draft
 * @param {number} block
 * @param {number} index
 * @param {object} exercise a catalogue entry or your own exercise
 * @param {{ defaults?: EditorDefaults }} [opts]
 * @returns {StrengthDraft}
 */
export function replaceItem(draft, block, index, exercise, { defaults = {} } = {}) {
  const b = draft?.blocks?.[block];
  const it = b?.items?.[index];
  if (!it || typeof exercise?.id !== 'string') return draft;
  const fresh = newItem(exercise, { format: b.format, defaults, block: b });
  const before = exerciseOf(it.ex, draft);
  const sameLoad = (before?.load ?? 'body') === (exercise.load ?? 'body') && (before?.equip ?? 'none') === exercise.equip;
  const kept = sameLoad ? copyLoad(it.load) : null;
  const single = kept?.pair === true && !defaultPair(exercise, { perSide: fresh.perSide });
  const load = single ? { ...kept, pair: false } : kept;
  const next = { ...fresh, key: it.key, load,
    ...(b.format === 'sets' ? { sets: it.sets, restSec: it.restSec } : {}) };
  const blocks = draft.blocks.slice();
  const items = b.items.slice();
  items[index] = fitItem(next, b);
  blocks[block] = { ...b, items };
  return withBlocks(draft, blocks);
}

/**
 * Move an exercise up (−1) or down (+1) within its block; at either end the draft comes back as it is.
 * @param {StrengthDraft} draft
 * @param {number} block
 * @param {number} index
 * @param {-1|1} dir
 * @returns {StrengthDraft}
 */
export function moveItem(draft, block, index, dir) {
  const b = draft?.blocks?.[block];
  const j = index + (dir > 0 ? 1 : -1);
  if (!b?.items?.[index] || j < 0 || j >= b.items.length) return draft;
  const items = b.items.slice();
  [items[index], items[j]] = [items[j], items[index]];
  const blocks = draft.blocks.slice();
  blocks[block] = { ...b, items };
  return withBlocks(draft, blocks);
}

/**
 * Duplicate an exercise (after it; within the limits).
 * @param {StrengthDraft} draft
 * @param {number} block
 * @param {number} index
 * @returns {StrengthDraft}
 */
export function duplicateItem(draft, block, index) {
  const b = draft?.blocks?.[block];
  const it = b?.items?.[index];
  if (!it || !canAddItem(draft, block)) return draft;
  const keys = keyer(draft);
  const items = b.items.slice();
  items.splice(index + 1, 0, { ...it, load: copyLoad(it.load), key: keys.next() });
  const blocks = draft.blocks.slice();
  blocks[block] = { ...b, items };
  return withBlocks(draft, blocks, keys);
}

/**
 * Remove an exercise; `removed` puts it back (the toast's Undo, 10 s).
 * @param {StrengthDraft} draft
 * @param {number} block
 * @param {number} index
 * @returns {{ draft: StrengthDraft, removed: Removed|null }}
 */
export function deleteItem(draft, block, index) {
  const b = draft?.blocks?.[block];
  const it = b?.items?.[index];
  if (!it) return { draft, removed: null };
  const items = b.items.slice();
  items.splice(index, 1);
  const blocks = draft.blocks.slice();
  blocks[block] = { ...b, items };
  return { draft: withBlocks(draft, blocks),
    removed: { kind: 'item', block, index, value: it, key: b.key, format: b.format } };
}

/**
 * Put a removed exercise back in its place — in its block (found by its key, wherever the block moved meanwhile),
 * fitted to the block's format as it is now. When the block is gone or full, or the workout full, the draft comes back
 * as it is (the same object).
 * @param {StrengthDraft} draft
 * @param {Removed} removed
 * @returns {StrengthDraft}
 */
export function restoreItem(draft, removed) {
  if (removed?.kind !== 'item' || !isObj(removed.value)) return draft;
  const blocks = list(draft?.blocks);
  const at = typeof removed.key === 'string' ? blocks.findIndex((b) => b.key === removed.key) : removed.block;
  const b = blocks[at];
  if (!b || !canAddItem(draft, at)) return draft;
  const keys = keyer(draft);
  const taken = blocks.some((x) => x.items.some((it) => it.key === removed.value.key));
  const from = BLOCK_FORMATS.includes(removed.format) ? removed.format : b.format;
  const value = refitItem({ ...removed.value, key: taken ? keys.next() : removed.value.key }, from, b, draft);
  const items = b.items.slice();
  items.splice(clamp(isNum(removed.index) ? removed.index : items.length, 0, items.length), 0, value);
  const out = blocks.slice();
  out[at] = { ...b, items };
  return withBlocks(draft, out, keys);
}

/**
 * Add an exercise at the end of the last main block with room ("Add to a workout…" from the catalogue's exercise
 * sheet); a full workout comes back as it is (the same object).
 * @param {StrengthDraft} draft
 * @param {object} exercise
 * @param {{ defaults?: EditorDefaults }} [opts]
 * @returns {StrengthDraft}
 */
export function appendExercise(draft, exercise, { defaults = {} } = {}) {
  const mains = mainIndexes(draft).reverse();
  const at = mains.find((i) => canAddItem(draft, i));
  if (at === undefined || typeof exercise?.id !== 'string') return draft;
  const b = draft.blocks[at];
  const out = addItem(draft, at, newItem(exercise, { format: b.format, defaults, block: b }));
  return exercise.id.startsWith('cx-') ? withOwnExercise(out, exercise) : out;
}

/**
 * The stretches to suggest after a draft (2.12.1, "Stretch afterwards"): those its exercises recommend
 * (exercises.stretchesAfter), gathered legs first (gatherStretches), at most `max` — minus those it already holds, so
 * "Add all" leaves none.
 * @param {StrengthDraft} draft
 * @param {{ max?: number }} [opts]
 * @returns {string[]} stretch ids
 */
export function stretchSuggestions(draft, { max = 8 } = {}) {
  const items = list(draft?.blocks).flatMap((b) => list(b?.items));
  const groups = items.map((it) => stretchesAfter(exerciseOf(it?.ex, draft)));
  const have = new Set(items.map((it) => it?.ex));
  return gatherStretches(groups, { max }).filter((id) => !have.has(id));
}

/**
 * The draft with stretches at its end (2.12.1): in its cool-down block, which is added (a circuit) when there is none;
 * each stretch once, with its own dose (0:30 each side for a one-sided hold), as many as the limits take. Unknown ids
 * and stretches the cool-down already holds are skipped; nothing to add leaves the draft as it is (the same object).
 * @param {StrengthDraft} draft
 * @param {string[]} ids catalogue stretches
 * @param {{ defaults?: EditorDefaults }} [opts]
 * @returns {StrengthDraft}
 */
export function addStretches(draft, ids, { defaults = {} } = {}) {
  const xs = list(ids).map((id) => exerciseById(id)).filter((x) => x && x.pattern === 'stretch');
  if (!isObj(draft) || !xs.length) return draft;
  let out = list(draft.blocks).some((b) => b?.kind === 'cooldown') ? draft
    : addBlock(draft, { kind: 'cooldown', format: 'circuit', defaults });
  const at = out.blocks.findIndex((b) => b.kind === 'cooldown');
  if (at < 0) return draft;
  let added = 0;
  for (const x of xs) {
    const b = out.blocks[at];
    if (b.items.some((it) => it.ex === x.id)) continue;
    if (!canAddItem(out, at)) break;
    out = addItem(out, at, newItem(x, { format: b.format, defaults, block: b }));
    added += 1;
  }
  return added ? out : draft;
}

/**
 * The draft carrying a copy of one of your own exercises (the picker adds it, or its sheet changed it), so the editor
 * can name and draw it and Save copies it into the workout.
 * @param {StrengthDraft} draft
 * @param {object} exercise an OwnExercise ('cx-…')
 * @returns {StrengthDraft}
 */
export function withOwnExercise(draft, exercise) {
  if (!isObj(exercise) || typeof exercise.id !== 'string' || !exercise.id.startsWith('cx-')) return draft;
  const copy = structuredClone(exercise);
  const rest = list(draft?.exercises).filter((x) => x?.id !== exercise.id);
  return { ...draft, exercises: [...rest, copy] };
}

// ---- totals and checks ---------------------------------------------------------------------------------------

/** Seconds a rep takes: tempoOf(ex), else the catalogue's or your exercise's tempo (down + up + hold), else 3 s. */
function repSec(ex, draft, tempoOf) {
  const fromOpt = typeof tempoOf === 'function' ? tempoOf(ex) : null;
  const tempo = isObj(fromOpt) ? fromOpt : exerciseOf(ex, draft)?.tempo ?? null;
  if (isObj(tempo)) {
    const sum = [tempo.down, tempo.up, tempo.hold].reduce((a, v) => a + (isNum(v) && v > 0 ? v : 0), 0);
    if (sum > 0) return sum;
  }
  return L.tempoSec;
}

/** One block's played sets and estimated seconds — strength.js blockFigures(): every set's work (each side), the
 * timed side switches, the rests between its sets and before the round's next exercise, the rests between rounds. */
function blockFigures(b, draft, tempoOf) {
  let round = 0;
  let sets = 0;
  b.items.forEach((it, k) => {
    const sides = it.perSide ? 2 : 1;
    const reps = Array.isArray(it.ladder) ? it.ladder.reduce((a, v) => a + v, 0) : it.reps * it.sets;   // 2.6.0
    const alone = it.mode === 'reps' && repsEndAlone(exerciseOf(it.ex, draft));   // 4.17.0: 5 s more, and Switch sides
    const work = it.mode === 'time' ? it.sec * it.sets
      : reps * repSec(it.ex, draft, tempoOf) + (alone ? it.sets * L.repAutoExtraSec : 0);
    sets += it.sets * sides;
    round += sides * work + (it.perSide && (it.mode === 'time' || alone) ? it.sets * L.switchSec : 0);
    round += (it.sets - 1) * it.restSec + (k < b.items.length - 1 ? it.restSec : 0);
  });
  // 2.6.0: an EMOM lasts its minutes, an AMRAP its time (its sets are what fits)
  if (b.format === 'emom') return { sets: sets * b.rounds, sec: b.rounds * b.items.length * L.slotSec };
  if (b.format === 'amrap') return { sets: 0, sec: capOf(b.capSec) };
  return { sets: sets * b.rounds, sec: round * b.rounds + (b.rounds - 1) * b.roundRestSec };
}

/** settings.strength.prepSec (0–60 s; 10 when not set). */
function prepOf(defaults) {
  return isNum(defaults?.prepSec) ? clamp(Math.round(defaults.prepSec), 0, 60) : 10;
}

/**
 * The sticky footer's numbers: the estimate in seconds (strength.estimateSec's sum with the rider's get-ready: the
 * get-ready, every set's work, the rests as played, 5 s per timed side switch, 0:15 between blocks — never clamped,
 * so a draft past 3 hours says how long it is), the exercises (its rows) and the sets as played (a set done each side
 * counts twice). Blocks without exercises count nothing.
 * @param {StrengthDraft} draft
 * @param {{ defaults?: EditorDefaults, tempoOf?: (id: string) => object|null }} [opts]
 * @returns {{ sec: number, exercises: number, sets: number }}
 */
export function draftTotals(draft, { defaults = {}, tempoOf = null } = {}) {
  const blocks = list(draft?.blocks).filter((b) => list(b?.items).length);
  if (!blocks.length) return { sec: 0, exercises: 0, sets: 0 };
  let sec = prepOf(defaults);
  let sets = 0;
  blocks.forEach((b, i) => {
    const f = blockFigures(b, draft, tempoOf);
    sec += f.sec + (i ? L.blockRestSec : 0);
    sets += f.sets;
  });
  return { sec, exercises: blocks.reduce((n, b) => n + b.items.length, 0), sets };
}

/** The draft as Save would read it (cleaned text, the blocks' numbers), for isDirty. */
function draftKey(d) {
  const load = (l) => (l ? [l.kg ?? null, l.pair ?? null, l.band ?? null, l.bandLevel ?? null] : null);
  return JSON.stringify({
    name: cleanName(d?.name), note: cleanNote(d?.note), intensity: d?.intensity ?? 'steady',
    blocks: list(d?.blocks).map((b) => [b.kind, b.format, b.rounds, b.roundRestSec, b.restSec, b.workSec,
      list(b.items).map((it) => [it.ex, it.mode, it.reps, it.sec, it.sets, it.restSec, load(it.load), it.perSide])]),
  });
}

/**
 * Whether a draft differs from where its editing started (leaving with a difference asks first): the name and note
 * as Save would store them, the blocks' numbers and every exercise's dose — never the draft-only keys.
 * @param {StrengthDraft} draft
 * @param {StrengthDraft} start
 * @returns {boolean}
 */
export function isDirty(draft, start) {
  return draftKey(draft) !== draftKey(start);
}

/**
 * A main block's number on the page ("Block 2"), or null for a warm-up or cool-down.
 * @param {StrengthDraft} draft
 * @param {number} block
 * @returns {number|null}
 */
export function blockNumber(draft, block) {
  const n = mainIndexes(draft).indexOf(block);
  return n < 0 ? null : n + 1;
}

/**
 * The checks Save runs, in focus order (PLAN §4.6): at least one exercise; no empty block; ≤ 40 exercises;
 * ≤ 300 sets once played; ≤ 3 hours (params.sec: the estimate, for "This one takes about {time}"); a full list (50)
 * for a new workout.
 * @param {StrengthDraft} draft
 * @param {{ isNew?: boolean, count?: number, defaults?: EditorDefaults }} [opts] count: workouts in the list now
 * @returns {{ ok: boolean, problems: SaveProblem[] }}
 */
export function saveErrors(draft, { isNew = false, count = 0, defaults = {} } = {}) {
  const problems = [];
  const blocks = list(draft?.blocks);
  const items = itemCount(draft);
  if (!items) {
    const first = blocks.findIndex((b) => b.kind === 'main');
    problems.push({ key: 'sed.err.none', focus: { block: first < 0 ? 0 : first } });
  } else {
    blocks.forEach((b, i) => {
      if (list(b.items).length) return;
      if (b.kind === 'main') problems.push({ key: 'sed.err.emptyBlock', params: { block: blockNumber(draft, i) }, focus: { block: i } });
      else problems.push({ key: b.kind === 'warmup' ? 'sed.err.emptyWarmup' : 'sed.err.emptyCooldown', focus: { block: i } });
    });
  }
  if (items > L.items) problems.push({ key: 'sed.err.tooMany', focus: 'list' });
  const totals = draftTotals(draft, { defaults });
  if (totals.sets > L.workSteps) problems.push({ key: 'sed.err.tooManySets', focus: 'list' });
  if (totals.sec > L.totalSec) problems.push({ key: 'sed.err.tooLong', params: { sec: totals.sec }, focus: 'list' });
  if (isNew && count >= EDITOR_LIMITS.workouts) problems.push({ key: 'sed.full', focus: 'save' });
  return { ok: problems.length === 0, problems };
}

/**
 * The workout Save stores: the draft through strength.validateStrengthWorkout, source 'custom', its own exercises
 * copied in (those it uses), and `id` (the draft's own, or a new one: idFor). Blocks without exercises are left out.
 * @param {StrengthDraft} draft
 * @param {{ id: string, lang?: string }} opts lang: the UI language when typed
 * @returns {StrengthWorkout|null} null when the draft is not a valid workout (check saveErrors first)
 */
export function toWorkout(draft, { id, lang = 'en' } = {}) {
  if (!isObj(draft)) return null;
  const blocks = list(draft.blocks).filter((b) => list(b?.items).length).map((b) => ({
    kind: b.kind, format: b.format, rounds: b.rounds, roundRestSec: b.roundRestSec,
    ...(b.format === 'amrap' ? { capSec: capOf(b.capSec) } : {}),   // 2.6.0
    items: b.items.map(({ key, ...it }) => (void key, { ...it, load: copyLoad(it.load) })),
  }));
  const w = validateStrengthWorkout({ id, name: draft.name, note: draft.note, lang, source: 'custom',
    intensity: draft.intensity, blocks, exercises: list(draft.exercises) });
  return w && w.source === 'custom' ? w : null;
}

/**
 * The id of a workout being saved: a new one gets 'sw-' + base-36 time, unique in the list (strength.newStrengthId);
 * an edited one keeps its own.
 * @param {StrengthDraft} draft
 * @param {StrengthWorkout[]} list kv 'library'.workouts
 * @param {number} now epoch ms
 * @returns {string}
 */
export function idFor(draft, list, now) {
  if (typeof draft?.id === 'string' && draft.id) return draft.id;
  return newStrengthId(now, (Array.isArray(list) ? list : []).map((w) => w?.id));
}

// ---- the list of your workouts (kv 'library'.workouts) ---------------------------------------------------------

/** Whether the list holds the most strength workouts Momentum keeps (50). @param {StrengthWorkout[]} list */
export function isFull(list) {
  return (Array.isArray(list) ? list.length : 0) >= EDITOR_LIMITS.workouts;
}

/**
 * The list with `workout` saved: in its own place when its id is there, else first (the newest leads My workouts); a
 * full list comes back unchanged for a new workout.
 * @param {StrengthWorkout[]} list
 * @param {StrengthWorkout} workout
 * @returns {StrengthWorkout[]}
 */
export function putWorkout(list, workout) {
  const out = Array.isArray(list) ? list.slice() : [];
  if (!isObj(workout) || typeof workout.id !== 'string') return out;
  const i = out.findIndex((w) => w?.id === workout.id);
  if (i !== -1) out[i] = workout;
  else if (!isFull(out)) out.unshift(workout);
  return out;
}

/**
 * The list without one workout, and what Undo needs to put it back.
 * @param {StrengthWorkout[]} list
 * @param {string} id
 * @returns {{ list: StrengthWorkout[], removed: StrengthWorkout|null, index: number }}
 */
export function removeWorkout(list, id) {
  const out = Array.isArray(list) ? list.slice() : [];
  const index = out.findIndex((w) => w?.id === id);
  if (index === -1) return { list: out, removed: null, index: -1 };
  const [removed] = out.splice(index, 1);
  return { list: out, removed, index };
}

/**
 * Put a removed workout back at its place (the Delete toast's Undo, 10 s); null when it cannot go back (the list
 * is full meanwhile, or its id was taken again).
 * @param {StrengthWorkout[]} list
 * @param {StrengthWorkout} removed
 * @param {number} index
 * @returns {StrengthWorkout[]|null}
 */
export function restoreWorkout(list, removed, index) {
  const out = Array.isArray(list) ? list.slice() : [];
  if (!isObj(removed) || isFull(out) || out.some((w) => w?.id === removed.id)) return null;
  out.splice(clamp(isNum(index) ? Math.round(index) : out.length, 0, out.length), 0, removed);
  return out;
}

// ---- the steppers -------------------------------------------------------------------------------------------------

/**
 * The time stepper's next value (a timed set, a rest, an intervals block's Work and Rest): 5 s steps below 1:00, 15 s
 * to 5:00, 30 s above, within `min`…`max`; a value off the grid moves to the next grid point that way.
 * @param {number} sec
 * @param {number} dir +1 or −1
 * @param {{ min?: number, max?: number }} [limits] default 0:00–10:00
 * @returns {number}
 */
export function timeStep(sec, dir, { min = 0, max = L.restSec.max } = {}) {
  const s = isNum(sec) ? clamp(Math.round(sec), min, max) : min;
  // going up, a boundary belongs to the coarser step above it (1:00 → 1:15); going down, to the finer one (1:00 → 0:55)
  const step = EDITOR_LIMITS.timeGrid.find((g) => (dir > 0 ? s < g.below : s <= g.below)).step;
  const next = dir > 0 ? (Math.floor(s / step) + 1) * step : (Math.ceil(s / step) - 1) * step;
  return clamp(next, min, max);
}

/**
 * A typed time: "1:30" (min:s) or whole seconds ("45"), kept within `min`…`max`; a value outside reports the field's
 * message key ('valid.high' / 'valid.low', UX §4.4). Unreadable text → sec null.
 * @param {unknown} text
 * @param {{ min?: number, max?: number }} [limits]
 * @returns {{ sec: number|null, message: 'valid.high'|'valid.low'|null }}
 */
export function parseTime(text, { min = 0, max = L.restSec.max } = {}) {
  const s = typeof text === 'string' ? text.trim() : '';
  let sec = null;
  const clock = /^(\d{1,3}):(\d{1,2})$/.exec(s);
  if (clock && Number(clock[2]) < 60) sec = Number(clock[1]) * 60 + Number(clock[2]);
  else if (/^\d{1,4}$/.test(s)) sec = Number(s);
  if (sec === null) return { sec: null, message: null };
  return { sec: clamp(sec, min, max), message: sec > max ? 'valid.high' : sec < min ? 'valid.low' : null };
}

/**
 * The weight stepper's next value, in kg: ± one Weight step (settings.strength.weightStep: 0.5, 1 or 2.5 kg; imperial
 * steps 1, 2.5 or 5 lb on the pound grid, OPTIONS.weightStepLb), kept within 0.5–200 kg and to 0.01 kg (pounds
 * survive). No weight yet starts at one step.
 * @param {number|null} kg
 * @param {number} dir +1 or −1
 * @param {{ step?: number, units?: 'metric'|'imperial' }} [opts] step: settings.strength.weightStep (kg)
 * @returns {number}
 */
export function weightStep(kg, dir, { step = 1, units = 'metric' } = {}) {
  const i = OPTIONS.weightStep.indexOf(step);
  const imperial = units === 'imperial';
  const unitStep = imperial ? OPTIONS.weightStepLb[i < 0 ? 1 : i] : OPTIONS.weightStep[i < 0 ? 1 : i];
  const toUnit = (v) => (imperial ? kgToLb(v) : v);
  const fromUnit = (v) => (imperial ? lbToKg(v) : v);
  const lo = toUnit(L.kg.min);
  const hi = toUnit(L.kg.max);
  if (!isNum(kg) || kg <= 0) return round2(fromUnit(clamp(unitStep, lo, hi)));
  const v = toUnit(kg);
  const q = v / unitStep;
  // kept to 0.01 kg, a pound value is a little off its grid point (2.5 lb = 1.13 kg = 2.49 lb): still on it
  const onGrid = Math.abs(q - Math.round(q)) < 0.02;
  let next;
  if (dir > 0) next = (onGrid ? Math.round(q) + 1 : Math.ceil(q)) * unitStep;
  else next = (onGrid ? Math.round(q) - 1 : Math.floor(q)) * unitStep;
  return round2(fromUnit(clamp(next, lo, hi)));
}

// ---- 2.10.1 change a time or reps before starting (the workout page's Adjust) -------------------------------------

/**
 * What the workout page's − / + change on an exercise: 'time' (its seconds), 'reps', or null (a ladder: its reps go set
 * by set, so only the editor changes them).
 * @param {StrengthItem|null} item
 * @returns {'time'|'reps'|null}
 */
export function adjustKind(item) {
  if (!isObj(item)) return null;
  if (item.mode === 'time' && isNum(item.sec)) return 'time';
  if (item.mode === 'reps' && isNum(item.reps) && !Array.isArray(item.ladder)) return 'reps';
  return null;
}

/**
 * The longest time an exercise of `block` may take: 10:00, or inside an EMOM's minute (with 5 s left to rest, and
 * the 5 s switch between two sides).
 * @param {StrengthItem} item
 * @param {StrengthBlock|null} block
 */
function adjustMaxSec(item, block) {
  if (block?.format !== 'emom') return L.sec.max;
  const room = L.slotSec - 5;
  return item?.perSide ? Math.floor((room - L.switchSec) / 2) : room;
}

/**
 * The value one − / + tap gives an exercise, or null at its end: a time on the editor's grid (5 s below 1:00, 15 s
 * to 5:00, 30 s above; 0:05–10:00, an EMOM's within its minute), reps by one (1–100).
 * @param {StrengthItem} item
 * @param {StrengthBlock|null} block
 * @param {number} dir −1 or +1
 * @returns {number|null}
 */
export function adjustStep(item, block, dir) {
  const kind = adjustKind(item);
  const cur = kind === 'time' ? item.sec : kind === 'reps' ? item.reps : null;
  if (cur === null) return null;
  const next = kind === 'time'
    ? timeStep(cur, dir, { min: L.sec.min, max: adjustMaxSec(item, block) })
    : clamp(cur + (dir < 0 ? -1 : 1), L.reps.min, L.reps.max);
  return next === cur ? null : next;
}

/**
 * The workout as this run plays it: each changed exercise's time or reps (`adj`: { 'block.item': value }), the rest
 * as it is — the same id, so the run counts for this workout. Values are kept in their limits; a key that names no
 * adjustable exercise is ignored. The workout itself when nothing changes.
 * @param {StrengthWorkout} workout
 * @param {Record<string, number>|null} adj
 * @returns {StrengthWorkout}
 */
export function adjustWorkout(workout, adj) {
  const keys = isObj(adj) ? Object.keys(adj) : [];
  if (!isObj(workout) || !keys.length) return workout;
  let changed = false;
  const blocks = list(workout.blocks).map((b, i) => ({ ...b, items: list(b?.items).map((it, k) => {
    const v = adj[`${i}.${k}`];
    const kind = adjustKind(it);
    if (!isNum(v) || !kind) return it;
    const value = kind === 'time' ? intIn(v, { min: L.sec.min, max: adjustMaxSec(it, b) }, it.sec) : intIn(v, L.reps, it.reps);
    if (value === (kind === 'time' ? it.sec : it.reps)) return it;
    changed = true;
    return { ...it, [kind === 'time' ? 'sec' : 'reps']: value };
  }) }));
  return changed ? { ...workout, blocks } : workout;
}

/**
 * How many exercises a run's changes touch (the page's "2 changes for this run").
 * @param {StrengthWorkout} workout
 * @param {Record<string, number>|null} adj
 */
export function adjustCount(workout, adj) {
  const a = adjustWorkout(workout, adj);
  if (a === workout) return 0;
  let n = 0;
  list(workout.blocks).forEach((b, i) => list(b?.items).forEach((it, k) => {
    if (a.blocks[i].items[k] !== it) n += 1;
  }));
  return n;
}

// ---- 2.10.1 Change format › Ladder -------------------------------------------------------------------------------

/**
 * A ladder from an exercise's reps: four sets going down, by 2 from 7 reps up (10-8-6-4), else by 1 (5-4-3-2), never
 * under 1 rep.
 * @param {number} reps
 * @returns {number[]}
 */
export function ladderFrom(reps) {
  const r = intIn(reps, L.reps, 10);
  const step = r >= 7 ? 2 : 1;
  return [0, 1, 2, 3].map((k) => Math.max(1, r - k * step));
}

/** Whether a block is a ladder: Sets, every rep exercise with its ladder (and at least one). @param {object} block */
export function isLadderBlock(block) {
  const reps = list(block?.items).filter((it) => it?.mode === 'reps');
  return block?.format === 'sets' && reps.length > 0 && reps.every((it) => Array.isArray(it.ladder));
}

/**
 * Change format › Ladder: the block becomes Sets (as setBlock does it) and each rep exercise a ladder from its reps
 * (ladderFrom); a timed exercise keeps its sets. Rep exercises already in a ladder keep theirs.
 * @param {StrengthDraft} draft
 * @param {number} block
 * @param {{ defaults?: EditorDefaults }} [opts]
 * @returns {StrengthDraft}
 */
export function toLadder(draft, block, { defaults = {} } = {}) {
  if (!isNum(block) || !draft?.blocks?.[block]) return draft;
  let d = setBlock(draft, block, { format: 'sets' }, { defaults });
  d.blocks[block].items.forEach((it, i) => {
    if (it.mode === 'reps' && !Array.isArray(it.ladder)) d = setItem(d, block, i, { ladder: ladderFrom(it.reps) });
  });
  return d;
}

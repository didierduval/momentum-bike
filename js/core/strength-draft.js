// Your own strength workouts (2.1 H5; UX_SPEC §5.15, §7.36.1, PLAN §4.6, ARCHITECTURE §10 D34): the strength editor's
// pure model. A draft (name, note, blocks of exercises) and every edit on it — a block's format, rounds and rests; add,
// change, move, duplicate, delete (and put back: the 10 s Undo) a block or an exercise — the default dose of a new
// exercise for its block's format, the sticky footer's live totals ("About 24 min · 8 exercises · 18 sets", through
// strength.estimateSec and workoutTotals), the checks Save runs (copy keys with typed params, no copy), "Copy to my
// workouts" of a library workout, and the list of your workouts in kv 'library'.workouts (at most 50,
// library.LIBRARY_LIMITS). Pure: no DOM, no clock (`now` is passed in), no English. Its views: js/ui/views/edit.js and
// js/ui/strength-editor.js. The pattern is the 1.3 bike editor's model, js/core/workout-draft.js.
// S0 STUB: the final export names and shapes; H5 writes the bodies and tests/strength-draft.test.mjs.

/**
 * @typedef {import('./strength.js').StrengthWorkout} StrengthWorkout
 * @typedef {import('./strength.js').StrengthBlock} StrengthBlock
 * @typedef {import('./strength.js').StrengthItem} StrengthItem
 * @typedef {{
 *   id: string|null,            // the workout being edited ('sw-…'); null until a new one is saved
 *   name: string, note: string, // as typed (Save trims and checks them)
 *   intensity: 'easy'|'steady'|'hard',
 *   blocks: StrengthBlock[],    // in page order: an optional warm-up, 1–4 main blocks, an optional cool-down
 *   exercises: object[],        // your own exercises it uses (OwnExercise, copied in at Save)
 *   from: string|null,          // "Copy to my workouts": the workout the copy started from ('st-…'), else null
 * }} StrengthDraft
 * @typedef {{ kind: 'block'|'item', block: number, index: number, value: object }} Removed  what a delete took
 *   out, for its Undo (restoreBlock / restoreItem put it back in its place)
 * @typedef {{ key: string, params?: object, focus: 'name'|'list'|{ block: number } }} SaveProblem  a Save check:
 *   its copy key (`sed.*`), typed params, and where the focus moves
 * @typedef {{ prepSec?: number, restSetSec?: number, restMoveSec?: number }} EditorDefaults  settings.strength
 */

/**
 * What a new block of each format starts with (PLAN §4.6; the expansion of PLAN §3.4 plays them all). Seconds.
 * Sets takes its rests from Settings › Strength (settings.strength.restSetSec, restMoveSec).
 */
export const FORMAT_PRESETS = Object.freeze({
  circuit: Object.freeze({ rounds: 3, restSec: 15, roundRestSec: 60 }),   // every exercise once, round after round
  sets: Object.freeze({ rounds: 1, sets: 3 }),                             // all sets of one exercise, then the next
  intervals: Object.freeze({ rounds: 8, workSec: 20, restSec: 10 }),       // Tabata: 20 s on, 10 s off, 8 times
  superset: Object.freeze({ rounds: 3, roundRestSec: 60 }),                // two exercises back to back, then a rest
});

// ---- drafts --------------------------------------------------------------------------------------------------

/**
 * A new workout's draft ("How should it run?" answered): no name, one main block of `format`, no exercise yet.
 * @param {'circuit'|'sets'|'intervals'|'superset'} format
 * @param {{ defaults?: EditorDefaults }} [opts]
 * @returns {StrengthDraft}
 */
export function newDraft(format, { defaults = {} } = {}) {
  void defaults;
  const f = Object.hasOwn(FORMAT_PRESETS, format) ? format : 'circuit';
  const p = FORMAT_PRESETS[f];
  return { id: null, name: '', note: '', intensity: 'steady',
    blocks: [{ kind: 'main', format: f, rounds: p.rounds, roundRestSec: p.roundRestSec ?? 0, items: [] }],
    exercises: [], from: null };
}

/**
 * The draft of one of your workouts (Edit): a copy, so editing never touches the saved workout.
 * @param {StrengthWorkout} workout
 * @returns {StrengthDraft}
 */
export function draftOf(workout) {
  void workout;
  return newDraft('circuit');
}

/**
 * "Copy to my workouts": a workout (a library one, or one of yours for Duplicate) as a new draft — id null, `from` its
 * id, named `name` (the view's "Copy of {name}", made unique against the list's names).
 * @param {StrengthWorkout} workout
 * @param {{ name: string, taken?: Iterable<string> }} opts taken: names already in the list
 * @returns {StrengthDraft}
 */
export function copyOf(workout, { name, taken = [] } = {}) {
  void workout; void name; void taken;
  return newDraft('circuit');
}

/**
 * The item the picker adds: the exercise's default dose for its block's format (PLAN §4.6) — a circuit, intervals or
 * superset item one set; Sets its default sets with the rider's rest; Intervals timed.
 * @param {object} exercise a catalogue entry or your own exercise
 * @param {{ format: 'circuit'|'sets'|'intervals'|'superset', defaults?: EditorDefaults }} opts
 * @returns {StrengthItem}
 */
export function newItem(exercise, { format, defaults = {} } = {}) {
  void format; void defaults;
  return { ex: exercise?.id ?? '', mode: 'reps', reps: 10, sec: null, sets: 1, restSec: 0, load: null, perSide: false };
}

// ---- block and exercise edits (each returns a new draft; the input is never changed) -------------------------

/**
 * Add a block: a warm-up (first), a main block (after the last main one) or a cool-down (last), with its preset.
 * @param {StrengthDraft} draft
 * @param {{ kind?: 'warmup'|'main'|'cooldown', format?: string, defaults?: EditorDefaults }} [opts]
 * @returns {StrengthDraft}
 */
export function addBlock(draft, { kind = 'main', format = 'circuit', defaults = {} } = {}) {
  void kind; void format; void defaults;
  return draft;
}

/**
 * Change a block: its format (Change format keeps the exercises and re-presets the dose), rounds, rests.
 * @param {StrengthDraft} draft
 * @param {number} block its index in draft.blocks
 * @param {Partial<StrengthBlock>} patch
 * @returns {StrengthDraft}
 */
export function setBlock(draft, block, patch) {
  void block; void patch;
  return draft;
}

/**
 * Move a main block up (−1) or down (+1) among the main blocks (a warm-up stays first, a cool-down last).
 * @param {StrengthDraft} draft
 * @param {number} block
 * @param {-1|1} dir
 * @returns {StrengthDraft}
 */
export function moveBlock(draft, block, dir) {
  void block; void dir;
  return draft;
}

/**
 * Duplicate a main block (after it; within the limits: a full workout comes back unchanged).
 * @param {StrengthDraft} draft
 * @param {number} block
 * @returns {StrengthDraft}
 */
export function duplicateBlock(draft, block) {
  void block;
  return draft;
}

/**
 * Delete a block; `removed` puts it back (Undo).
 * @param {StrengthDraft} draft
 * @param {number} block
 * @returns {{ draft: StrengthDraft, removed: Removed|null }}
 */
export function deleteBlock(draft, block) {
  void block;
  return { draft, removed: null };
}

/**
 * Put a deleted block back in its place.
 * @param {StrengthDraft} draft
 * @param {Removed} removed
 * @returns {StrengthDraft}
 */
export function restoreBlock(draft, removed) {
  void removed;
  return draft;
}

/**
 * Append an exercise to a block (at most 12 a block and 40 in all: a full block comes back unchanged).
 * @param {StrengthDraft} draft
 * @param {number} block
 * @param {StrengthItem} item newItem()
 * @returns {StrengthDraft}
 */
export function addItem(draft, block, item) {
  void block; void item;
  return draft;
}

/**
 * Change an exercise's dose (the dose sheet: measure, sets, reps or time, each side, load, rest); values are kept in
 * range (STRENGTH_LIMITS).
 * @param {StrengthDraft} draft
 * @param {number} block
 * @param {number} index
 * @param {Partial<StrengthItem>} patch
 * @returns {StrengthDraft}
 */
export function setItem(draft, block, index, patch) {
  void block; void index; void patch;
  return draft;
}

/**
 * Move an exercise up (−1) or down (+1) within its block.
 * @param {StrengthDraft} draft
 * @param {number} block
 * @param {number} index
 * @param {-1|1} dir
 * @returns {StrengthDraft}
 */
export function moveItem(draft, block, index, dir) {
  void block; void index; void dir;
  return draft;
}

/**
 * Duplicate an exercise (after it; within the limits).
 * @param {StrengthDraft} draft
 * @param {number} block
 * @param {number} index
 * @returns {StrengthDraft}
 */
export function duplicateItem(draft, block, index) {
  void block; void index;
  return draft;
}

/**
 * Remove an exercise; `removed` puts it back (the toast's Undo, 10 s).
 * @param {StrengthDraft} draft
 * @param {number} block
 * @param {number} index
 * @returns {{ draft: StrengthDraft, removed: Removed|null }}
 */
export function deleteItem(draft, block, index) {
  void block; void index;
  return { draft, removed: null };
}

/**
 * Put a removed exercise back in its place.
 * @param {StrengthDraft} draft
 * @param {Removed} removed
 * @returns {StrengthDraft}
 */
export function restoreItem(draft, removed) {
  void removed;
  return draft;
}

// ---- totals and checks ---------------------------------------------------------------------------------------

/**
 * The sticky footer's numbers: the estimate in seconds (strength.estimateSec with the rider's get-ready), the
 * different exercises and the sets as played (a set done each side counts twice).
 * @param {StrengthDraft} draft
 * @param {{ defaults?: EditorDefaults, tempoOf?: (id: string) => object|null }} [opts]
 * @returns {{ sec: number, exercises: number, sets: number }}
 */
export function draftTotals(draft, { defaults = {}, tempoOf = null } = {}) {
  void draft; void defaults; void tempoOf;
  return { sec: 0, exercises: 0, sets: 0 };
}

/**
 * Whether a draft differs from where its editing started (leaving with a difference asks first).
 * @param {StrengthDraft} draft
 * @param {StrengthDraft} start
 * @returns {boolean}
 */
export function isDirty(draft, start) {
  void draft; void start;
  return false;
}

/**
 * The checks Save runs, in focus order (PLAN §4.6): a name; at least one exercise; no empty block; ≤ 40 exercises;
 * ≤ 3 hours; a full list (50) for a new workout.
 * @param {StrengthDraft} draft
 * @param {{ isNew?: boolean, count?: number, defaults?: EditorDefaults }} [opts] count: workouts in the list now
 * @returns {{ ok: boolean, problems: SaveProblem[] }}
 */
export function saveErrors(draft, { isNew = false, count = 0, defaults = {} } = {}) {
  void draft; void isNew; void count; void defaults;
  return { ok: false, problems: [] };
}

/**
 * The workout Save stores: the draft through strength.validateStrengthWorkout, source 'custom', its own exercises
 * copied in, and `id` (the draft's own, or a new one: idFor).
 * @param {StrengthDraft} draft
 * @param {{ id: string, lang?: string }} opts lang: the UI language when typed
 * @returns {StrengthWorkout|null} null when the draft is not a valid workout (check saveErrors first)
 */
export function toWorkout(draft, { id, lang = 'en' } = {}) {
  void draft; void id; void lang;
  return null;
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
  void list; void now;
  return draft?.id ?? '';
}

// ---- the list of your workouts (kv 'library'.workouts) ---------------------------------------------------------

/** Whether the list holds the most strength workouts Momentum keeps (50). @param {StrengthWorkout[]} list */
export function isFull(list) {
  void list;
  return false;
}

/**
 * The list with `workout` saved: in its own place when its id is there, else first (the newest leads My workouts).
 * @param {StrengthWorkout[]} list
 * @param {StrengthWorkout} workout
 * @returns {StrengthWorkout[]}
 */
export function putWorkout(list, workout) {
  void workout;
  return Array.isArray(list) ? list.slice() : [];
}

/**
 * The list without one workout, and what Undo needs to put it back.
 * @param {StrengthWorkout[]} list
 * @param {string} id
 * @returns {{ list: StrengthWorkout[], removed: StrengthWorkout|null, index: number }}
 */
export function removeWorkout(list, id) {
  void id;
  return { list: Array.isArray(list) ? list.slice() : [], removed: null, index: -1 };
}

/**
 * Put a removed workout back at its place (the Delete toast's Undo, 10 s).
 * @param {StrengthWorkout[]} list
 * @param {StrengthWorkout} removed
 * @param {number} index
 * @returns {StrengthWorkout[]}
 */
export function restoreWorkout(list, removed, index) {
  void removed; void index;
  return Array.isArray(list) ? list.slice() : [];
}

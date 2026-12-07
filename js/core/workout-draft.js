// Your own workouts (1.3, UX §7.25, ARCHITECTURE §10 D21): the editor's pure model. A draft (name, note, steps) and
// every edit on it — add, change, move, duplicate, delete (and put back), repeat a run of steps — the duration grid of
// the step stepper, the cadence and knob steps, totals, the checks Save runs (strings.js keys, no copy), copies of
// library workouts with their knob levels worked out for this rider, and the list of saved workouts in
// settings.training.custom (at most 30). Pure: no DOM, no clock (`now` is passed in), no English (names come from the
// `t` passed in, as in workouts.js). The sheets that use it: js/ui/workout-editor.js.

import {
  STEP_KINDS, WORKOUT_LIMITS, libraryWorkout, newWorkoutId, resolveWorkout, validateWorkout, workoutSec,
} from './workouts.js';

/** The editor's own numbers (UX §7.25). */
export const EDITOR = Object.freeze({
  // a new step: work · 2:00 · the rider's usual knob level · 80–90 rpm
  step: Object.freeze({ kind: 'work', sec: 120, cadence: Object.freeze([80, 90]) }),
  cadenceStep: 5,                                    // rpm per − / + tap
  repeat: Object.freeze({ min: 2, max: 20 }),        // times a run of steps is ridden, the first time included
  // the duration stepper: 10 s steps below 2 min, 30 s below 10 min, 1 min from there (10 s … 60 min)
  grid: Object.freeze([Object.freeze({ below: 120, step: 10 }), Object.freeze({ below: 600, step: 30 }),
    Object.freeze({ below: Infinity, step: 60 })]),
});

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const knobTop = (levels) => (Number.isInteger(levels) && levels > 0 ? levels : 16);

/**
 * @typedef {import('./workouts.js').Workout} Workout
 * @typedef {import('./workouts.js').WorkoutStep} WorkoutStep
 * @typedef {{ id: string|null, name: string, note: string, intensity: 'easy'|'steady'|'hard',
 *   steps: WorkoutStep[] }} Draft  a workout being edited; id null until a new one is saved
 */

// ---- the steppers --------------------------------------------------------------------------------------------

/**
 * The duration stepper's next value (UX §7.25): 10 s steps below 2 min, 30 s below 10 min, 1 min from there, within
 * 10 s … 60 min. A value off the grid (a library sprint of 15 s) moves to the next grid point in that direction.
 * @param {number} sec current seconds
 * @param {number} dir +1 (longer) or −1 (shorter)
 * @returns {number}
 */
export function durationStep(sec, dir) {
  const { min, max } = WORKOUT_LIMITS.stepSec;
  const s = isNum(sec) ? clamp(Math.round(sec), min, max) : EDITOR.step.sec;
  // going up, a boundary belongs to the coarser step above it (2:00 → 2:30); going down, to the finer one below
  const step = EDITOR.grid.find((g) => (dir > 0 ? s < g.below : s <= g.below)).step;
  const next = dir > 0 ? (Math.floor(s / step) + 1) * step : (Math.ceil(s / step) - 1) * step;
  return clamp(next, min, max);
}

/**
 * A typed step duration: "2:30" (min:s), "1:00:00" (h:mm:ss, as 60 minutes shows) or a number of minutes ("2",
 * "1.5", "1,5"). Rounded to whole seconds and kept within 10 s … 60 min; a value outside reports the field's message
 * key ('valid.high' / 'valid.low', UX §4.4). Unreadable text → sec null.
 * @param {unknown} text
 * @returns {{ sec: number|null, message: 'valid.high'|'valid.low'|null }}
 */
export function parseDuration(text) {
  const s = typeof text === 'string' ? text.trim() : '';
  let sec = null;
  const clock = /^(?:(\d{1,2}):)?(\d{1,3}):(\d{1,2})$/.exec(s);
  if (clock) {
    const [h, m, r] = [Number(clock[1] ?? 0), Number(clock[2]), Number(clock[3])];
    if (r < 60 && (!clock[1] || m < 60)) sec = h * 3600 + m * 60 + r;
  } else if (/^\d{1,3}(?:[.,]\d+)?$/.test(s)) {
    sec = Math.round(Number(s.replace(',', '.')) * 60);
  }
  if (sec === null) return { sec: null, message: null };
  const { min, max } = WORKOUT_LIMITS.stepSec;
  const message = sec > max ? 'valid.high' : sec < min ? 'valid.low' : null;
  return { sec: clamp(sec, min, max), message };
}

/**
 * One end of a cadence range ± 5 rpm (UX §7.25) within 30–160 rpm; the other end follows so that low ≤ high. A value
 * off the 5-rpm grid moves to the next grid point in that direction.
 * @param {[number, number]|null} range current range (null: the default 80–90)
 * @param {'low'|'high'} end
 * @param {number} dir +1 or −1
 * @returns {[number, number]}
 */
export function cadenceStep(range, end, dir) {
  let [lo, hi] = cadenceOf(range);
  if (end === 'high') {
    hi = gridStep(hi, dir, EDITOR.cadenceStep, WORKOUT_LIMITS.cadence);
    lo = Math.min(lo, hi);
  } else {
    lo = gridStep(lo, dir, EDITOR.cadenceStep, WORKOUT_LIMITS.cadence);
    hi = Math.max(lo, hi);
  }
  return [lo, hi];
}

/**
 * A typed cadence for one end of the range: whole rpm within 30–160 (the other end follows, low ≤ high), with the
 * field's message key when it had to be kept in range. Unreadable → the range unchanged and no message.
 * @param {[number, number]|null} range
 * @param {'low'|'high'} end
 * @param {unknown} text
 * @returns {{ cadence: [number, number], message: 'valid.high'|'valid.low'|null }}
 */
export function typedCadence(range, end, text) {
  const cur = cadenceOf(range);
  const s = typeof text === 'string' ? text.trim().replace(',', '.') : '';
  if (!/^\d{1,3}(?:\.\d+)?$/.test(s)) return { cadence: cur, message: null };
  const { min, max } = WORKOUT_LIMITS.cadence;
  const v = Math.round(Number(s));
  const message = v > max ? 'valid.high' : v < min ? 'valid.low' : null;
  const rpm = clamp(v, min, max);
  const cadence = end === 'high' ? [Math.min(cur[0], rpm), rpm] : [rpm, Math.max(cur[1], rpm)];
  return { cadence, message };
}

/**
 * The knob level ± 1 within 1…levels (the rider's knob, settings.bike.levels).
 * @param {number|null} level
 * @param {number} dir
 * @param {number} levels
 * @returns {number}
 */
export function levelStep(level, dir, levels) {
  const top = knobTop(levels);
  const v = isNum(level) ? Math.round(level) : Math.round(top / 2);
  return clamp(v + (dir > 0 ? 1 : -1), 1, top);
}

/** A knob level kept on the rider's knob (1…levels); null stays null ("your choice"). */
export function knobLevel(level, levels) {
  return isNum(level) ? clamp(Math.round(level), 1, knobTop(levels)) : null;
}

function cadenceOf(range) {
  const { min, max } = WORKOUT_LIMITS.cadence;
  const [a, b] = Array.isArray(range) && isNum(range[0]) && isNum(range[1]) ? range : EDITOR.step.cadence;
  const lo = clamp(Math.round(Math.min(a, b)), min, max);
  return [lo, clamp(Math.round(Math.max(a, b)), lo, max)];
}

function gridStep(v, dir, step, { min, max }) {
  const q = v / step;
  const onGrid = Math.abs(q - Math.round(q)) < 1e-9;
  let next;
  if (dir > 0) next = (onGrid ? Math.round(q) + 1 : Math.ceil(q)) * step;
  else next = (onGrid ? Math.round(q) - 1 : Math.floor(q)) * step;
  return clamp(next, min, max);
}

// ---- drafts --------------------------------------------------------------------------------------------------

/** A blank draft (New workout): no name, no note, no step yet. @returns {Draft} */
export function blankDraft() {
  return { id: null, name: '', note: '', intensity: 'steady', steps: [] };
}

/**
 * The step "Add step" appends (UX §7.25): work · 2:00 · the usual knob level · 80–90 rpm.
 * @param {{ base?: number, levels?: number }} rider base: settings.bike.level; levels: settings.bike.levels
 * @returns {WorkoutStep}
 */
export function newStep({ base, levels } = {}) {
  const top = knobTop(levels);
  return { kind: EDITOR.step.kind, sec: EDITOR.step.sec, level: knobLevel(isNum(base) ? base : Math.round(top / 2), top),
    offset: null, cadence: [...EDITOR.step.cadence] };
}

/**
 * The draft of a saved workout (Edit): a copy whose knob levels sit on the rider's knob — an offset becomes the level
 * it means against the usual level, a level beyond the knob its top level (what a ride would use).
 * @param {Workout} w
 * @param {{ base?: number, levels?: number }} rider
 * @returns {Draft}
 */
export function draftOf(w, { base, levels } = {}) {
  const r = resolveWorkout({ ...w, steps: Array.isArray(w?.steps) ? w.steps : [] },
    { base: isNum(base) ? base : undefined, levels: knobTop(levels) });
  return {
    id: typeof w?.id === 'string' ? w.id : null,
    name: typeof w?.name === 'string' ? w.name : '',
    note: typeof w?.note === 'string' ? w.note : '',
    intensity: ['easy', 'steady', 'hard'].includes(w?.intensity) ? w.intensity : 'steady',
    steps: r.steps.map(stepCopy),
    ...(w?.lap ? { lap: { ...w.lap } } : {}),   // 2.14.2 its own laps
  };
}

/**
 * A new draft made from a session's plain ride (2.18.0, tapping "Ride 60 min" opens the bike workout editor on it): its
 * name, and its time as work steps of at most an hour each (a step's longest) at the usual knob level with no cadence
 * target, so it rides as the plain ride did until the rider changes it.
 * @param {number} sec the ride's seconds (a session ride: 5 min to 4 h)
 * @param {{ name?: string, base?: number, levels?: number }} [opts] base: settings.bike.level; levels: settings.bike.levels
 * @returns {Draft}
 */
export function rideDraft(sec, { name = '', base, levels } = {}) {
  const top = knobTop(levels);
  const level = knobLevel(isNum(base) ? base : Math.round(top / 2), top);
  const { min, max } = WORKOUT_LIMITS.stepSec;
  const total = Math.max(min, Math.round(isNum(sec) ? sec : 0));
  const steps = [];
  for (let left = total; left > 0 && steps.length < 8; left -= max) {
    steps.push({ kind: 'work', sec: Math.max(min, Math.min(left, max)), level, offset: null, cadence: null });
  }
  return { ...blankDraft(), name: cleanName(name), steps };
}

/**
 * A new draft copied from a library workout ("Start from a library workout", UX §7.25): named "Copy of Pyramid" (a
 * number added when that name is taken: "Copy of Pyramid 2"), its note and intensity kept, and its knob levels
 * worked out from the usual level, so the copy holds absolute levels the rider can change.
 * @param {string} id library workout id (LIBRARY_IDS)
 * @param {(key: string, params?: object) => string} t strings.js t()
 * @param {{ base?: number, levels?: number, taken?: Iterable<string> }} [opts] taken: names already in the list
 * @returns {Draft|null} null for an unknown id
 */
export function libraryCopy(id, t, { base, levels, taken = [] } = {}) {
  const w = libraryWorkout(id, t);
  if (!w) return null;
  const d = draftOf(w, { base, levels });
  return { ...d, id: null, name: uniqueName(t('wo.my.copyName', { name: w.name }), taken) };
}

/** Total seconds and number of steps (the editor's live total). @param {WorkoutStep[]} steps */
export function totals(steps) {
  const list = Array.isArray(steps) ? steps : [];
  return { sec: workoutSec({ steps: list }), count: list.length };
}

/**
 * Whether a draft differs from where its editing started: the name and note as Save would store them, and every
 * step's kind, seconds, level and cadence. Leaving with a difference asks first (UX §7.25).
 * @param {Draft} draft
 * @param {Draft} start
 */
export function isDirty(draft, start) {
  return draftKey(draft) !== draftKey(start);
}

function draftKey(d) {
  return JSON.stringify({
    name: cleanName(d?.name), note: typeof d?.note === 'string' ? d.note.trim() : '', lap: d?.lap ?? null,
    steps: (d?.steps ?? []).map((s) => [s.kind, s.sec, s.level ?? null, s.cadence ? [...s.cadence] : null]),
  });
}

function stepCopy(s) {
  return { kind: s.kind, sec: s.sec, level: isNum(s.level) ? s.level : null, offset: null,
    cadence: Array.isArray(s.cadence) ? [s.cadence[0], s.cadence[1]] : null };
}

// ---- step edits (each returns a new array; the input is never changed) ---------------------------------------

/**
 * Append a step (at most WORKOUT_LIMITS.steps: a full list comes back unchanged).
 * @param {WorkoutStep[]} steps
 * @param {WorkoutStep} step
 * @returns {WorkoutStep[]}
 */
export function addStep(steps, step) {
  return steps.length >= WORKOUT_LIMITS.steps ? steps.slice() : [...steps, stepCopy(step)];
}

/**
 * Change step `i`: kind, seconds (whole, 10 s … 60 min), knob level (null = your choice) and / or cadence (null = your
 * choice); anything else in `patch` is ignored.
 * @param {WorkoutStep[]} steps
 * @param {number} i
 * @param {Partial<WorkoutStep>} patch
 * @returns {WorkoutStep[]}
 */
export function setStep(steps, i, patch) {
  if (!steps[i] || !patch || typeof patch !== 'object') return steps.slice();
  const s = stepCopy(steps[i]);
  if (STEP_KINDS.includes(patch.kind)) s.kind = patch.kind;
  if (isNum(patch.sec)) s.sec = clamp(Math.round(patch.sec), WORKOUT_LIMITS.stepSec.min, WORKOUT_LIMITS.stepSec.max);
  if ('level' in patch) s.level = isNum(patch.level) ? clamp(Math.round(patch.level), 1, WORKOUT_LIMITS.levels) : null;
  if ('cadence' in patch) s.cadence = patch.cadence === null ? null : cadenceOf(patch.cadence);
  const out = steps.slice();
  out[i] = s;
  return out;
}

/**
 * Move step `i` one place up (dir −1) or down (+1); at either end nothing moves.
 * @param {WorkoutStep[]} steps
 * @param {number} i
 * @param {number} dir
 * @returns {{ steps: WorkoutStep[], index: number }} index: where the step is now
 */
export function moveStep(steps, i, dir) {
  const j = i + (dir > 0 ? 1 : -1);
  if (!steps[i] || j < 0 || j >= steps.length) return { steps: steps.slice(), index: i };
  const out = steps.slice();
  [out[i], out[j]] = [out[j], out[i]];
  return { steps: out, index: j };
}

/**
 * A copy of step `i` right after it (unless the workout already has WORKOUT_LIMITS.steps).
 * @param {WorkoutStep[]} steps
 * @param {number} i
 * @returns {{ steps: WorkoutStep[], index: number|null }} index: the copy's place, null when nothing was added
 */
export function duplicateStep(steps, i) {
  if (!steps[i] || steps.length >= WORKOUT_LIMITS.steps) return { steps: steps.slice(), index: null };
  const out = steps.slice();
  out.splice(i + 1, 0, stepCopy(steps[i]));
  return { steps: out, index: i + 1 };
}

/**
 * Remove step `i`; `removed` and `index` let Undo put it back (restoreStep).
 * @param {WorkoutStep[]} steps
 * @param {number} i
 * @returns {{ steps: WorkoutStep[], removed: WorkoutStep|null, index: number }}
 */
export function deleteStep(steps, i) {
  if (!steps[i]) return { steps: steps.slice(), removed: null, index: i };
  const out = steps.slice();
  const [removed] = out.splice(i, 1);
  return { steps: out, removed, index: i };
}

/**
 * Undo of deleteStep: the step back at its place (or at the end when the list got shorter meanwhile), unless the
 * workout is full.
 * @param {WorkoutStep[]} steps
 * @param {WorkoutStep} removed
 * @param {number} index
 * @returns {WorkoutStep[]|null} null when it could not go back
 */
export function restoreStep(steps, removed, index) {
  if (!removed || steps.length >= WORKOUT_LIMITS.steps) return null;
  const out = steps.slice();
  out.splice(clamp(isNum(index) ? Math.round(index) : out.length, 0, out.length), 0, stepCopy(removed));
  return out;
}

/**
 * "Repeat steps" (UX §7.25): the run of steps `from`…`to` (0-based, in any order, clamped to the list) ridden `times`
 * times in all (2–20), the copies right after the run — [A, B, C] with B…C × 3 → [A, B, C, B, C, B, C]. The result
 * is refused (`error`, a strings.js key) when it would hold more than 60 steps or last more than 4 hours.
 * @param {WorkoutStep[]} steps
 * @param {{ from: number, to: number, times: number }} pick
 * @returns {{ steps: WorkoutStep[], from: number, to: number, times: number, added: number, count: number,
 *   sec: number, error: string|null }} steps: the result (the input itself when refused)
 */
export function repeatSteps(steps, { from, to, times }) {
  const last = steps.length - 1;
  const a = clamp(Math.round(isNum(from) ? from : 0), 0, Math.max(0, last));
  const b = clamp(Math.round(isNum(to) ? to : last), 0, Math.max(0, last));
  const [lo, hi] = a <= b ? [a, b] : [b, a];
  const n = clamp(Math.round(isNum(times) ? times : EDITOR.repeat.min), EDITOR.repeat.min, EDITOR.repeat.max);
  const run = steps.slice(lo, hi + 1);
  const copies = Array.from({ length: n - 1 }, () => run.map(stepCopy)).flat();
  const out = [...steps.slice(0, hi + 1), ...copies, ...steps.slice(hi + 1)].map(stepCopy);
  const { sec, count } = totals(out);
  let error = null;
  if (!run.length) error = 'wo.my.err.steps';
  else if (count > WORKOUT_LIMITS.steps) error = 'wo.my.err.tooMany';
  else if (sec > WORKOUT_LIMITS.totalSec) error = 'wo.my.err.tooLong';
  return { steps: error ? steps.slice() : out, from: lo, to: hi, times: n, added: error ? 0 : copies.length,
    count, sec, error };
}

// ---- saving --------------------------------------------------------------------------------------------------

/**
 * What stops Save (UX §7.25), as strings.js keys (null = fine): no name; no step, more than 60 steps or more than
 * 4 hours (the editor never gets there itself); and for a new workout a list that already holds 30.
 * @param {Draft} draft
 * @param {{ isNew?: boolean, count?: number }} [opts] count: workouts in the list now
 * @returns {{ name: string|null, steps: string|null, full: string|null, ok: boolean }}
 */
export function saveErrors(draft, { isNew = false, count = 0 } = {}) {
  const t = totals(draft?.steps);
  const name = cleanName(draft?.name) ? null : 'wo.my.err.name';
  let steps = null;
  if (!t.count) steps = 'wo.my.err.steps';
  else if (t.count > WORKOUT_LIMITS.steps) steps = 'wo.my.err.tooMany';
  else if (t.sec > WORKOUT_LIMITS.totalSec) steps = 'wo.my.err.tooLong';
  const full = isNew && count >= WORKOUT_LIMITS.custom ? 'wo.my.full' : null;
  return { name, steps, full, ok: !name && !steps && !full };
}

/**
 * The workout Save stores: the draft through validateWorkout with the rider's knob (levels clamped to 1…levels,
 * seconds and cadences checked), source 'custom', and `id` — the draft's own, or a new one for a new workout.
 * @param {Draft} draft
 * @param {{ id: string, levels?: number }} opts
 * @returns {Workout|null} null when the draft is not a valid workout (check saveErrors first)
 */
export function toWorkout(draft, { id, levels }) {
  const w = validateWorkout({ id, name: draft?.name, note: draft?.note, intensity: draft?.intensity, source: 'custom',
    steps: draft?.steps, lap: draft?.lap }, { levels: knobTop(levels) });
  return w ? { ...w, source: 'custom' } : null;
}

/**
 * The id for a workout being saved: a new workout gets a fresh one (newWorkoutId, unique among the list's ids), an
 * edited one keeps its own.
 * @param {Draft} draft
 * @param {Workout[]} list settings.training.custom
 * @param {number} now epoch ms
 * @returns {string}
 */
export function idFor(draft, list, now) {
  return draft?.id ?? newWorkoutId(now, (list ?? []).map((w) => w.id));
}

// ---- the list of your workouts (settings.training.custom) ----------------------------------------------------

/** Whether the list holds the most workouts Momentum keeps (WORKOUT_LIMITS.custom, 30). @param {Workout[]} list */
export function isFull(list) {
  return (list?.length ?? 0) >= WORKOUT_LIMITS.custom;
}

/**
 * The list with `w` saved: in its own place when its id is there, else at the end (a full list comes back
 * unchanged for a new workout).
 * @param {Workout[]} list
 * @param {Workout} w
 * @returns {Workout[]}
 */
export function putWorkout(list, w) {
  const out = (list ?? []).slice();
  const i = out.findIndex((x) => x.id === w.id);
  if (i !== -1) out[i] = w;
  else if (!isFull(out)) out.push(w);
  return out;
}

/**
 * The list without workout `id`; `removed` and `index` let Undo put it back (restoreWorkout).
 * @param {Workout[]} list
 * @param {string} id
 * @returns {{ list: Workout[], removed: Workout|null, index: number }}
 */
export function removeWorkout(list, id) {
  const out = (list ?? []).slice();
  const index = out.findIndex((w) => w.id === id);
  if (index === -1) return { list: out, removed: null, index: -1 };
  const [removed] = out.splice(index, 1);
  return { list: out, removed, index };
}

/**
 * Undo of a delete: the workout back at its place (or at the end), unless the list is full meanwhile or its id was
 * taken again.
 * @param {Workout[]} list
 * @param {Workout} removed
 * @param {number} index
 * @returns {Workout[]|null}
 */
export function restoreWorkout(list, removed, index) {
  const out = (list ?? []).slice();
  if (!removed || isFull(out) || out.some((w) => w.id === removed.id)) return null;
  out.splice(clamp(isNum(index) ? Math.round(index) : out.length, 0, out.length), 0, removed);
  return out;
}

/**
 * Duplicate workout `id` (UX §7.25): a copy right after it, with a new id, the name "Copy of …" (made unique) and its
 * steps exactly as stored, unless the list is full.
 * @param {Workout[]} list
 * @param {string} id
 * @param {{ now: number, t: (key: string, params?: object) => string }} opts
 * @returns {{ list: Workout[], workout: Workout }|null}
 */
export function duplicateWorkout(list, id, { now, t }) {
  const src = list ?? [];
  const i = src.findIndex((w) => w.id === id);
  if (i === -1 || isFull(src)) return null;
  const orig = src[i];
  const workout = {
    ...orig,
    id: newWorkoutId(now, src.map((w) => w.id)),
    name: uniqueName(t('wo.my.copyName', { name: orig.name }), src.map((w) => w.name)),
    // step for step as stored: stepCopy() would drop an offset (the editor never stores one, but settings accept a
    // custom workout with offsets, and its copy must not turn them into "your choice")
    steps: orig.steps.map((s) => ({ ...stepCopy(s), offset: isNum(s.offset) ? s.offset : null })),
  };
  const out = src.slice();
  out.splice(i + 1, 0, workout);
  return { list: out, workout };
}

/**
 * `name` cleaned as Save stores it (trimmed, spaces collapsed, at most 40 characters), with " 2", " 3" … added when it
 * is already in `taken` (compared without case); a name cut to make room never ends in half a character.
 * @param {string} name
 * @param {Iterable<string>} [taken]
 * @returns {string}
 */
export function uniqueName(name, taken = []) {
  const used = new Set([...taken].map((n) => cleanName(n).toLowerCase()));
  const base = cleanName(name);
  if (!used.has(base.toLowerCase())) return base;
  for (let n = 2; ; n += 1) {
    const suffix = ` ${n}`;
    const candidate = `${clip(base, WORKOUT_LIMITS.name - suffix.length).trimEnd()}${suffix}`;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
}

/** A name as validateWorkout() stores it: trimmed, inner spaces collapsed, at most 40 UTF-16 units. */
export function cleanName(v) {
  return typeof v === 'string' ? clip(v.trim().replace(/\s+/g, ' '), WORKOUT_LIMITS.name).trim() : '';
}

/** At most `max` UTF-16 units, cut between characters (an emoji is never split). */
function clip(s, max) {
  let out = '';
  for (const ch of s) {
    if (out.length + ch.length > max) break;
    out += ch;
  }
  return out;
}

// Workouts (1.3; UX §7.24, §9.15; ARCHITECTURE §10 D20): the shared model of guided workouts — rides in steps, each
// with a target cadence range and a knob level, a countdown and what comes next. Pure: no DOM, no clock, no copy (the
// library's names and notes are strings.js keys, resolved with the `t` passed in). Used by the live engine (guided
// workouts), the editor (your own workouts), training plans and the coach pick.
//
// Knob levels: the TEB6's knob can't be read or set, so a step only tells the rider where to put it. Library steps
// say how far from the rider's usual level (`offset`, e.g. +3), so one workout suits every rider; your own workouts
// may also use absolute levels (`level`). resolveWorkout() turns offsets into levels when a ride starts.

import { cleanLapRule } from './lap-rule.js';   // 2.14.2 a workout's own laps

export const STEP_KINDS = Object.freeze(['warmup', 'work', 'rest', 'cooldown']);
export const INTENSITIES = Object.freeze(['easy', 'steady', 'hard']);
export const WORKOUT_SOURCES = Object.freeze(['library', 'custom', 'plan']);

export const WORKOUT_LIMITS = Object.freeze({
  stepSec: Object.freeze({ min: 10, max: 3600 }),
  steps: 60,                                         // most steps in one workout
  totalSec: 4 * 3600,                                // longest workout
  cadence: Object.freeze({ min: 30, max: 160 }),     // rpm of a target range
  offset: Object.freeze({ min: -10, max: 10 }),      // knob levels from the usual level
  // 1.3 (UX §7.25): validating without the rider's knob keeps every level a knob can have (Settings › Knob levels
  // goes up to 32), so a stored workout never loses a level 18 of a 20-level knob; a ride clamps to the knob
  levels: 32,
  name: 40,                                          // characters
  note: 200,
  custom: 30,                                        // your own workouts kept in settings
});

const ID_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;

/**
 * @typedef {{ kind: 'warmup'|'work'|'rest'|'cooldown', sec: number,
 *   level: number|null,              // an absolute knob level, 1…levels (your own workouts)
 *   offset: number|null,             // or levels away from your usual level, −10…+10 (library workouts)
 *   cadence: [number, number]|null,  // the target range in rpm, low ≤ high; null = your choice
 * }} WorkoutStep
 * @typedef {{ id: string, name: string, note: string, intensity: 'easy'|'steady'|'hard',
 *   source: 'library'|'custom'|'plan', steps: WorkoutStep[] }} Workout
 */

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * A valid step or null. Seconds are rounded and clamped; a level is clamped to 1…levels; an offset to ±10; a level
 * wins over an offset; a cadence range is ordered and clamped (null when unusable).
 * @param {unknown} step
 * @param {number} [levels] the knob's top level (16 on the TEB6); without it, the largest knob Momentum supports
 * @returns {WorkoutStep|null}
 */
export function validateStep(step, levels = WORKOUT_LIMITS.levels) {
  if (!step || typeof step !== 'object') return null;
  const kind = STEP_KINDS.includes(step.kind) ? step.kind : null;
  if (!kind || !isNum(step.sec)) return null;
  const sec = clamp(Math.round(step.sec), WORKOUT_LIMITS.stepSec.min, WORKOUT_LIMITS.stepSec.max);
  const top = Number.isInteger(levels) && levels > 0 ? levels : 16;
  const level = isNum(step.level) ? clamp(Math.round(step.level), 1, top) : null;
  const offset = level === null && isNum(step.offset)
    ? clamp(Math.round(step.offset), WORKOUT_LIMITS.offset.min, WORKOUT_LIMITS.offset.max) : null;
  return { kind, sec, level, offset, cadence: cadenceRange(step.cadence) };
}

function cadenceRange(c) {
  if (!Array.isArray(c) || c.length !== 2 || !isNum(c[0]) || !isNum(c[1])) return null;
  const { min, max } = WORKOUT_LIMITS.cadence;
  const lo = clamp(Math.round(Math.min(c[0], c[1])), min, max);
  const hi = clamp(Math.round(Math.max(c[0], c[1])), min, max);
  return [lo, hi];
}

/**
 * A valid workout or null: an id (a–z, 0–9, '-', ≤ 40), a name (trimmed, ≤ 40 characters, not empty), a note
 * (≤ 200), 1–60 valid steps and at most 4 hours in all. Steps that are not valid are dropped. Without `levels`
 * (settings, the recorder) a knob level is kept up to WORKOUT_LIMITS.levels; resolveWorkout() fits it to the knob.
 * @param {unknown} w
 * @param {{ levels?: number }} [opts]
 * @returns {Workout|null}
 */
export function validateWorkout(w, { levels = WORKOUT_LIMITS.levels } = {}) {
  if (!w || typeof w !== 'object') return null;
  const id = typeof w.id === 'string' && ID_RE.test(w.id) ? w.id : null;
  const name = typeof w.name === 'string' ? w.name.trim().replace(/\s+/g, ' ').slice(0, WORKOUT_LIMITS.name) : '';
  if (!id || !name) return null;
  const steps = (Array.isArray(w.steps) ? w.steps : []).map((s) => validateStep(s, levels)).filter(Boolean)
    .slice(0, WORKOUT_LIMITS.steps);
  if (!steps.length) return null;
  let total = 0;
  const kept = [];
  for (const s of steps) {
    if (total + s.sec > WORKOUT_LIMITS.totalSec) break;
    total += s.sec;
    kept.push(s);
  }
  return {
    id,
    name,
    note: typeof w.note === 'string' ? w.note.trim().slice(0, WORKOUT_LIMITS.note) : '',
    intensity: INTENSITIES.includes(w.intensity) ? w.intensity : 'steady',
    source: WORKOUT_SOURCES.includes(w.source) ? w.source : 'custom',
    steps: kept,
    ...(cleanLapRule(w.lap) ? { lap: cleanLapRule(w.lap) } : {}),   // 2.14.2: its own laps (Ride home may still override)
  };
}

/** Total seconds of a workout's steps. @param {Workout|null} w */
export function workoutSec(w) {
  return (w?.steps ?? []).reduce((sum, s) => sum + (isNum(s?.sec) ? s.sec : 0), 0);
}

/**
 * The workout as ridden today: every step gets an absolute knob level (an offset applied to `base`, clamped to
 * 1…levels; a step without either keeps null = "your choice"). The result has no offsets left.
 * @param {Workout} w
 * @param {{ base?: number, levels?: number }} [opts] base: the rider's usual level (settings.bike.level)
 * @returns {Workout}
 */
export function resolveWorkout(w, { base = 8, levels = 16 } = {}) {
  const top = Number.isInteger(levels) && levels > 0 ? levels : 16;
  const from = isNum(base) ? clamp(Math.round(base), 1, top) : Math.round(top / 2);
  return {
    ...w,
    steps: (w?.steps ?? []).map((s) => ({
      ...s,
      level: isNum(s.level) ? clamp(s.level, 1, top) : isNum(s.offset) ? clamp(from + s.offset, 1, top) : null,
      offset: null,
      cadence: s.cadence ? [...s.cadence] : null,
    })),
  };
}

/**
 * Where a workout is after `sec` seconds of moving time: the current step, its countdown and what comes next.
 * Past the end: done, with the last step as `step` and no time left.
 * @param {Workout} w
 * @param {number} sec moving seconds since the workout started
 * @returns {{ index: number, step: WorkoutStep|null, startSec: number, endSec: number, remainingSec: number,
 *   next: WorkoutStep|null, done: boolean, totalSec: number, count: number }}
 */
export function stepAt(w, sec) {
  const steps = w?.steps ?? [];
  const totalSec = workoutSec(w);
  const t = isNum(sec) ? Math.max(0, sec) : 0;
  let start = 0;
  for (let i = 0; i < steps.length; i += 1) {
    const end = start + steps[i].sec;
    if (t < end) {
      return { index: i, step: steps[i], startSec: start, endSec: end, remainingSec: end - t,
        next: steps[i + 1] ?? null, done: false, totalSec, count: steps.length };
    }
    start = end;
  }
  const last = steps.length - 1;
  return { index: last, step: steps[last] ?? null, startSec: Math.max(0, totalSec - (steps[last]?.sec ?? 0)),
    endSec: totalSec, remainingSec: 0, next: null, done: true, totalSec, count: steps.length };
}

/**
 * The lowest and highest knob level and cadence of a workout (for lists: "knob 7–12 · 80–95 rpm"), after
 * resolving offsets against `base`.
 * @param {Workout} w
 * @param {{ base?: number, levels?: number }} [opts]
 * @returns {{ level: [number, number]|null, cadence: [number, number]|null }}
 */
export function workoutRange(w, opts) {
  const r = resolveWorkout(w, opts);
  const levels = r.steps.map((s) => s.level).filter(isNum);
  const cad = r.steps.flatMap((s) => s.cadence ?? []);
  return {
    level: levels.length ? [Math.min(...levels), Math.max(...levels)] : null,
    cadence: cad.length ? [Math.min(...cad), Math.max(...cad)] : null,
  };
}

/**
 * The ride goal that starts this workout (UX §7.24): `{ type: 'workout', value: total seconds, zone: null, workout }`.
 * @param {Workout} w (resolved or not; the live engine resolves offsets against the usual level at the start)
 */
export function workoutGoal(w) {
  return { type: 'workout', value: workoutSec(w), zone: null, workout: w };
}

/**
 * A new id for your own workout, unique among `taken`: 'my-' + base-36 time (+ a counter if needed).
 * @param {number} now epoch ms
 * @param {Iterable<string>} [taken]
 */
export function newWorkoutId(now, taken = []) {
  const used = new Set(taken);
  const base = `my-${Math.max(0, Math.floor(isNum(now) ? now : 0)).toString(36)}`;
  let id = base;
  for (let n = 2; used.has(id); n += 1) id = `${base}-${n}`;
  return id;
}

// ---- builders (plans and the library use them) ---------------------------------------------------------------

/** A step. @param {string} kind @param {number} min minutes (may be fractional) @param {number|null} offset
 * @param {[number, number]|null} cadence */
export const step = (kind, min, offset, cadence) => ({ kind, sec: Math.round(min * 60), level: null, offset, cadence });

/** `n` repeats of the steps given. @param {number} n @param {...WorkoutStep} steps */
export const repeat = (n, ...steps) => Array.from({ length: n }, () => steps.map((s) => ({ ...s }))).flat();

/**
 * A steady ride of `minutes` (plans use it: "ride 45 minutes non-stop"): 5 min warm-up and 5 min cool-down around a
 * steady part when the ride is 20 minutes or longer, else one steady step.
 * @param {{ id: string, name: string, minutes: number, offset?: number, cadence?: [number, number], note?: string,
 *   intensity?: 'easy'|'steady'|'hard', source?: 'library'|'custom'|'plan' }} o
 * @returns {Workout}
 */
export function steadyWorkout({ id, name, minutes, offset = 0, cadence = [80, 90], note = '', intensity = 'steady',
  source = 'plan' }) {
  const m = Math.max(1, Math.round(minutes));
  // 3.3: a main part over an hour (your own plans ride up to 120 minutes) comes in equal parts of an hour at most,
  // the longest step a workout keeps (WORKOUT_LIMITS.stepSec)
  const parts = Math.max(1, Math.ceil((m - 10) / 60));
  const steps = m >= 20
    ? [step('warmup', 5, offset - 2, [75, 85]),
      ...Array.from({ length: parts }, () => step('work', (m - 10) / parts, offset, cadence ? [...cadence] : null)),
      step('cooldown', 5, offset - 2, [70, 80])]
    : [step('work', m, offset, cadence)];
  return { id, name, note, intensity, source, steps };
}

// ---- the library (UX §7.24, §9.15) ---------------------------------------------------------------------------

const WARM = [75, 85];
const COOL = [70, 80];

/** Library definitions: id, intensity and steps; names and notes are the strings.js keys `wo.<id>.name|note`. */
export const LIBRARY = Object.freeze([
  { id: 'recovery-15', intensity: 'easy', steps: [
    step('warmup', 3, -3, COOL), step('work', 9, -2, WARM), step('cooldown', 3, -3, COOL)] },
  { id: 'easy-20', intensity: 'easy', steps: [
    step('warmup', 3, -2, WARM), step('work', 14, -1, [80, 90]), step('cooldown', 3, -3, COOL)] },
  { id: 'steady-30', intensity: 'steady', steps: [
    step('warmup', 5, -2, WARM), step('work', 20, 0, [85, 95]), step('cooldown', 5, -2, WARM)] },
  { id: 'endurance-45', intensity: 'steady', steps: [
    step('warmup', 5, -2, WARM), step('work', 35, 0, [80, 90]), step('cooldown', 5, -2, WARM)] },
  { id: 'cadence-builder', intensity: 'steady', steps: [
    step('warmup', 5, -1, [80, 90]),
    ...repeat(5, step('work', 2, -1, [85, 95]), step('work', 1, -1, [100, 110])),
    step('cooldown', 5, -2, WARM)] },
  { id: 'pyramid', intensity: 'hard', steps: [
    step('warmup', 5, -1, [80, 90]),
    step('work', 1, 1, [85, 95]), step('rest', 1, -1, [80, 90]),
    step('work', 2, 2, [85, 95]), step('rest', 1, -1, [80, 90]),
    step('work', 3, 3, [80, 90]), step('rest', 1, -1, [80, 90]),
    step('work', 4, 4, [75, 85]), step('rest', 2, -1, [80, 90]),
    step('work', 3, 3, [80, 90]), step('rest', 1, -1, [80, 90]),
    step('work', 2, 2, [85, 95]), step('rest', 1, -1, [80, 90]),
    step('work', 1, 1, [90, 100]),
    step('cooldown', 4, -2, WARM)] },
  { id: 'hill-repeats', intensity: 'hard', steps: [
    step('warmup', 6, -1, [80, 90]),
    ...repeat(6, step('work', 2, 4, [60, 70]), step('rest', 2, -1, [85, 95])),
    step('cooldown', 4, -2, WARM)] },
  { id: 'tabata', intensity: 'hard', steps: [
    step('warmup', 6, -1, [80, 95]),
    ...repeat(8, step('work', 20 / 60, 3, [105, 115]), step('rest', 10 / 60, -2, COOL)),
    step('rest', 4, -2, WARM),
    ...repeat(8, step('work', 20 / 60, 3, [105, 115]), step('rest', 10 / 60, -2, COOL)),
    step('cooldown', 4, -2, COOL)] },
  { id: 'sweet-spot', intensity: 'hard', steps: [
    step('warmup', 8, -1, [80, 90]),
    step('work', 10, 2, [85, 95]), step('rest', 4, -1, [85, 90]), step('work', 10, 2, [85, 95]),
    step('cooldown', 3, -2, WARM)] },
  { id: 'over-unders', intensity: 'hard', steps: [
    step('warmup', 6, -1, [80, 90]),
    ...repeat(3, step('work', 2, 1, [85, 95]), step('work', 1, 3, [85, 95]), step('work', 2, 1, [85, 95]),
      step('work', 1, 3, [85, 95]), step('rest', 2, -1, [80, 90])),
    step('cooldown', 4, -2, WARM)] },
  { id: 'sprints', intensity: 'hard', steps: [
    step('warmup', 8, -1, [80, 90]),
    ...repeat(8, step('work', 0.25, 2, [110, 120]), step('rest', 1.75, -1, [80, 90])),
    step('cooldown', 5, -2, WARM)] },
]);

/** The ids of the library, in list order. */
export const LIBRARY_IDS = Object.freeze(LIBRARY.map((d) => d.id));

/**
 * One library workout with its name and note in the rider's language, or null for an unknown id.
 * @param {string} id
 * @param {(key: string, params?: object) => string} t strings.js t()
 * @returns {Workout|null}
 */
export function libraryWorkout(id, t) {
  const d = LIBRARY.find((x) => x.id === id);
  if (!d) return null;
  return {
    id: d.id, name: t(`wo.${d.id}.name`), note: t(`wo.${d.id}.note`), intensity: d.intensity, source: 'library',
    steps: d.steps.map((s) => ({ ...s, cadence: s.cadence ? [...s.cadence] : null })),
  };
}

/** Every library workout, in list order. @param {(key: string) => string} t */
export function library(t) {
  return LIBRARY_IDS.map((id) => libraryWorkout(id, t));
}

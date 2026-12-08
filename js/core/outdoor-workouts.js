// Outdoor workouts (3.1, ARCHITECTURE §10 D47; UX_SPEC §7.60, §9.54): a walk, run or ride outside in steps, as a bike
// workout is a ride in steps. A step lasts a time or a distance, says how hard (an effort, worded by sport: a run's
// "recover" is a walk, a ride's a spin) and may aim at a heart-rate zone or a pace (a speed on a ride). Yours live in
// kv 'library'.outdoor (≤ 30, js/core/library.js); the ready-made ones are READY_OUTDOOR (names: `ow.<id>.name`).
// Pure: no DOM, no clock, no copy.
//
// A run follows its steps with advanceSteps() (js/ui/outdoor-run.js): the workout clock is the recorder's activeSec
// (every second not paused, standing still included) and its distance. A time step ends when its seconds have passed,
// a distance step when its metres are covered (what goes past is the next step's); each step that ends leaves a log
// line { i, sec, m } (its time and distance). After the last step the run goes on until Finish.

import { SPORTS, sportOf } from '../outdoor/geo.js';

/** How hard a step is, from easiest; the words are per sport (`ow.effort.<sport>.<effort>`). */
export const EFFORTS = Object.freeze(['recover', 'easy', 'steady', 'fast', 'sprint']);

export const OUTDOOR_WORKOUT_LIMITS = Object.freeze({
  steps: 60,
  stepSec: Object.freeze({ min: 10, max: 3 * 3600 }),
  stepM: Object.freeze({ min: 50, max: 50_000 }),
  totalSec: 6 * 3600,
  name: 40,
  own: 30,
  paceSec: Object.freeze({ min: 150, max: 1200 }),   // seconds per km: 2:30 … 20:00
  kmh: Object.freeze({ min: 5, max: 60 }),
});

/** Off target when the pace is this many seconds per km away (a walk's pace wanders more), or the speed 2 km/h. */
export const TARGET_TOLERANCE = Object.freeze({ paceSec: 15, walkPaceSec: 25, kmh: 2 });

/** A rough pace per effort and sport (seconds per km) for a distance step's time in a workout's estimate. */
const GUESS_SEC_KM = Object.freeze({
  walk: Object.freeze({ recover: 780, easy: 720, steady: 630, fast: 570, sprint: 540 }),
  run: Object.freeze({ recover: 720, easy: 400, steady: 340, fast: 300, sprint: 270 }),
  ride: Object.freeze({ recover: 240, easy: 200, steady: 165, fast: 140, sprint: 125 }),
});

const ID_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const LIM = OUTDOOR_WORKOUT_LIMITS;

/**
 * @typedef {{ effort: 'recover'|'easy'|'steady'|'fast'|'sprint', sec: number|null, m: number|null,
 *   hr: number|null, pace: number|null, kmh: number|null }} OutdoorStep  one of sec / m; one target at most
 * @typedef {{ id: string, name: string, sport: 'walk'|'run'|'ride', source: 'library'|'custom',
 *   steps: OutdoorStep[] }} OutdoorWorkout
 */

/**
 * A valid step or null: an effort, a time (10 s – 3 h) or else a distance (50 m – 50 km), and at most one target — a
 * heart-rate zone 1–5, else a pace (walk, run: 2:30–20:00 a km) or a speed (ride: 5–60 km/h).
 * @param {unknown} step
 * @param {'walk'|'run'|'ride'} [sport]
 * @returns {OutdoorStep|null}
 */
export function validateOutdoorStep(step, sport = 'run') {
  if (!isObj(step)) return null;
  const effort = EFFORTS.includes(step.effort) ? step.effort : 'steady';
  let sec = null;
  let m = null;
  if (isNum(step.sec)) sec = clamp(Math.round(step.sec), LIM.stepSec.min, LIM.stepSec.max);
  else if (isNum(step.m)) m = clamp(Math.round(step.m), LIM.stepM.min, LIM.stepM.max);
  else return null;
  const hr = isNum(step.hr) ? clamp(Math.round(step.hr), 1, 5) : null;
  const pace = hr === null && sport !== 'ride' && isNum(step.pace)
    ? clamp(Math.round(step.pace), LIM.paceSec.min, LIM.paceSec.max) : null;
  const kmh = hr === null && sport === 'ride' && isNum(step.kmh)
    ? clamp(Math.round(step.kmh * 2) / 2, LIM.kmh.min, LIM.kmh.max) : null;
  return { effort, sec, m, hr, pace, kmh };
}

/**
 * A valid outdoor workout or null: an id (a–z, 0–9, '-', ≤ 40), a name (≤ 40 characters, not empty), a sport, and
 * 1–60 valid steps of at most 6 hours of time steps.
 * @param {unknown} w
 * @returns {OutdoorWorkout|null}
 */
export function validateOutdoorWorkout(w) {
  if (!isObj(w)) return null;
  const id = typeof w.id === 'string' && ID_RE.test(w.id) ? w.id : null;
  const name = typeof w.name === 'string' ? w.name.trim().replace(/\s+/g, ' ').slice(0, LIM.name) : '';
  if (!id || !name) return null;
  const sport = sportOf(w.sport);
  const steps = [];
  let total = 0;
  for (const raw of Array.isArray(w.steps) ? w.steps.slice(0, LIM.steps * 2) : []) {
    const s = validateOutdoorStep(raw, sport);
    if (!s) continue;
    if (s.sec !== null && total + s.sec > LIM.totalSec) break;
    total += s.sec ?? 0;
    steps.push(s);
    if (steps.length >= LIM.steps) break;
  }
  if (!steps.length) return null;
  return { id, name, sport, source: w.source === 'library' ? 'library' : 'custom', steps };
}

// ---- the ready-made workouts ---------------------------------------------------------------------------------------

const T = (effort, min, target = {}) => ({ effort, sec: Math.round(min * 60), m: null, hr: null, pace: null, kmh: null, ...target });
const D = (effort, km, target = {}) => ({ effort, sec: null, m: Math.round(km * 1000), hr: null, pace: null, kmh: null, ...target });
const times = (n, steps) => Array.from({ length: n }, () => steps).flat();
const ready = (id, sport, steps) => Object.freeze({ id, name: `ow.${id}.name`, sport, source: 'library',
  steps: Object.freeze(steps.map((s) => Object.freeze(s))) });

/** The ready-made outdoor workouts (their names are copy keys: `ow.<id>.name`, resolved by the caller). */
export const READY_OUTDOOR = Object.freeze([
  ready('ow-walk-run', 'run', [T('recover', 5), ...times(8, [T('easy', 1), T('recover', 2)]), T('recover', 5)]),
  ready('ow-brisk-walk', 'walk', [T('easy', 5), ...times(5, [T('steady', 3), T('easy', 2)]), T('easy', 5)]),
  ready('ow-easy-run', 'run', [T('recover', 5), T('easy', 20, { hr: 2 }), T('recover', 5)]),
  ready('ow-run-intervals', 'run', [T('easy', 10), ...times(6, [T('fast', 1), T('recover', 2)]), T('easy', 5)]),
  ready('ow-tempo', 'run', [T('easy', 10), T('steady', 20, { hr: 3 }), T('easy', 5)]),
  ready('ow-km-repeats', 'run', [T('easy', 10), ...times(4, [D('fast', 1), T('recover', 2)]), T('easy', 5)]),
  ready('ow-ride-intervals', 'ride', [T('easy', 10), ...times(3, [T('fast', 5), T('recover', 3)]), T('easy', 6)]),
]);

/** The ready-made workout of an id, else null. */
export function readyOutdoorById(id) {
  return READY_OUTDOOR.find((w) => w.id === id) ?? null;
}

/**
 * An outdoor workout by id: yours (kv 'library'.outdoor) first, else a ready-made one; null when neither has it.
 * @param {string} id
 * @param {object|null} [library] kv 'library'
 */
export function outdoorWorkoutById(id, library = null) {
  if (typeof id !== 'string' || !id) return null;
  const own = Array.isArray(library?.outdoor) ? library.outdoor.find((w) => w?.id === id) : null;
  return own ?? readyOutdoorById(id);
}

/** Every outdoor workout: yours, then the ready-made ones. @param {object|null} [library] */
export function outdoorWorkoutList(library = null) {
  return [...(Array.isArray(library?.outdoor) ? library.outdoor : []), ...READY_OUTDOOR];
}

/** A new id for one of your outdoor workouts ('myo-' + base 36 time, and a letter when taken). */
export function newOutdoorId(taken = [], now = Date.now()) {
  const base = `myo-${Math.max(0, Math.floor(now)).toString(36)}`;
  const used = new Set(taken);
  if (!used.has(base)) return base;
  for (const c of 'abcdefghijklmnopqrstuvwxyz') if (!used.has(`${base}${c}`)) return `${base}${c}`;
  return `${base}-${used.size}`;
}

/**
 * A workout's size: the seconds of its time steps, the metres of its distance steps, and an estimate of its whole
 * time (a distance step at a rough pace for its effort and sport).
 * @param {OutdoorWorkout|null} w
 * @returns {{ sec: number, m: number, estSec: number, count: number }}
 */
export function outdoorWorkoutTotals(w) {
  let sec = 0;
  let m = 0;
  let est = 0;
  const sport = sportOf(w?.sport);
  for (const s of Array.isArray(w?.steps) ? w.steps : []) {
    if (isNum(s?.sec)) {
      sec += s.sec;
      est += s.sec;
    } else if (isNum(s?.m)) {
      m += s.m;
      est += (s.m / 1000) * (GUESS_SEC_KM[sport][s.effort] ?? GUESS_SEC_KM[sport].steady);
    }
  }
  return { sec, m, estSec: Math.round(est), count: Array.isArray(w?.steps) ? w.steps.length : 0 };
}

// ---- following the steps -------------------------------------------------------------------------------------------

/**
 * Where a run starts: the first step, at the workout clock's 0 and 0 m.
 * @returns {{ i: number, startSec: number, startM: number, done: boolean, log: { i: number, sec: number, m: number }[] }}
 */
export function startSteps() {
  return { i: 0, startSec: 0, startM: 0, done: false, log: [] };
}

/**
 * Move a run's steps to the workout clock and distance: every step whose end has passed ends (a log line each); the
 * last one ends the workout. A time step ends at its own second (startSec + sec) with the distance covered by then; a
 * distance step at its own metre (startM + m) and the clock now. Never goes back.
 * @param {OutdoorWorkout} workout
 * @param {ReturnType<typeof startSteps>} state
 * @param {{ sec: number, m: number }} at the workout clock (s) and distance (m)
 * @returns {{ state: ReturnType<typeof startSteps>, ended: number[] }} ended: the steps that ended now
 */
export function advanceSteps(workout, state, { sec, m }) {
  const steps = Array.isArray(workout?.steps) ? workout.steps : [];
  const st = { ...state, log: [...(state?.log ?? [])] };
  const ended = [];
  const nowSec = isNum(sec) ? sec : st.startSec;
  const nowM = isNum(m) ? m : st.startM;
  while (!st.done) {
    const step = steps[st.i];
    if (!step) {
      st.done = true;
      break;
    }
    const timed = isNum(step.sec);
    const over = timed ? nowSec >= st.startSec + step.sec : nowM >= st.startM + step.m;
    if (!over) break;
    const endSec = timed ? st.startSec + step.sec : nowSec;
    const endM = timed ? Math.max(st.startM, nowM) : st.startM + step.m;
    st.log.push({ i: st.i, sec: Math.max(0, endSec - st.startSec), m: Math.max(0, Math.round(endM - st.startM)) });
    ended.push(st.i);
    st.i += 1;
    st.startSec = endSec;
    st.startM = endM;
    if (st.i >= steps.length) st.done = true;
  }
  return { state: st, ended };
}

/**
 * What the live screen shows of the steps now: the step (1-based n of count), what is left of it (seconds or metres),
 * and the next one; done once the last step ended.
 * @param {OutdoorWorkout} workout
 * @param {ReturnType<typeof startSteps>} state
 * @param {{ sec: number, m: number }} at
 */
export function stepNow(workout, state, { sec, m }) {
  const steps = Array.isArray(workout?.steps) ? workout.steps : [];
  const count = steps.length;
  if (!state || state.done || state.i >= count) return { done: true, n: count, count, step: null, next: null };
  const step = steps[state.i];
  const leftSec = isNum(step.sec) ? Math.max(0, state.startSec + step.sec - (isNum(sec) ? sec : 0)) : null;
  const leftM = isNum(step.m) ? Math.max(0, state.startM + step.m - (isNum(m) ? m : 0)) : null;
  return { done: false, n: state.i + 1, count, step, next: steps[state.i + 1] ?? null, leftSec, leftM };
}

/**
 * Whether the rider is on a step's target: 'ok', 'below' (speed up, or push a little: the heart rate is low) or
 * 'above' (ease off); null without a target or without a reading. The pace is seconds per km of the last 30 s.
 * @param {OutdoorStep|null} step
 * @param {'walk'|'run'|'ride'} sport
 * @param {{ paceSecKm?: number|null, kmh?: number|null, hr?: number|null, zones?: { zone: number, min: number,
 *   max: number }[]|null }} now
 * @returns {'ok'|'below'|'above'|null}
 */
export function targetState(step, sport, { paceSecKm = null, kmh = null, hr = null, zones = null } = {}) {
  if (!step) return null;
  if (isNum(step.hr)) {
    const z = Array.isArray(zones) ? zones.find((x) => x.zone === step.hr) : null;
    if (!z || !isNum(hr)) return null;
    if (hr < z.min) return 'below';
    if (isNum(z.max) && hr >= z.max) return 'above';
    return 'ok';
  }
  if (isNum(step.pace)) {
    if (!isNum(paceSecKm)) return null;
    const tol = sport === 'walk' ? TARGET_TOLERANCE.walkPaceSec : TARGET_TOLERANCE.paceSec;
    if (paceSecKm > step.pace + tol) return 'below';
    if (paceSecKm < step.pace - tol) return 'above';
    return 'ok';
  }
  if (isNum(step.kmh)) {
    if (!isNum(kmh)) return null;
    if (kmh < step.kmh - TARGET_TOLERANCE.kmh) return 'below';
    if (kmh > step.kmh + TARGET_TOLERANCE.kmh) return 'above';
    return 'ok';
  }
  return null;
}

/** Whether the sport is one of SPORTS (re-exported for the editor). */
export const OUTDOOR_SPORTS = SPORTS;

// Guided workouts — the live engine (1.3, UX §7.24, ARCHITECTURE §10 D20). The pure bookkeeping the recorder keeps
// for a ride whose goal is a workout: which step the ride is in by its moving time (pauses stop it), where the
// workout's laps start, when it is done and when the rest of the ride becomes a lap of its own. No clock, no DOM, no
// copy: the recorder feeds it one recorded second at a time and acts on what comes back (it sets the knob level,
// closes laps and emits 'workout-step' / 'workout-done'). A restored ride rebuilds its run from its moving time.

import { stepAt, workoutSec } from '../core/workouts.js';

/** Lap rules of a workout ride (UX §7.24; tests assert them). */
export const WORKOUT_RUN_RULES = Object.freeze({
  lapSec: 60,          // a step this long gets a lap of its own; shorter steps in a row share one (Tabata's blocks)
  afterLapSec: 60,     // moving time after the end before the rest of the ride becomes a lap of its own
});

const R = WORKOUT_RUN_RULES;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const secOf = (s) => (isNum(s?.sec) ? s.sec : 0);

/**
 * Where the laps of a workout start, so the laps table reads as the workout: step indices (> 0, ascending; lap 1
 * starts with the ride). A step of at least 60 s starts a lap. Shorter steps in a row make one lap together when they
 * add up to 60 s or more (Tabata's 4-minute blocks); a shorter run joins the lap of the step after it (a 15-second
 * sprint and its rest), or at the very end the lap before it.
 * @param {{ steps?: { sec: number }[] }|null} workout
 * @returns {number[]}
 */
export function workoutLapStarts(workout) {
  const steps = Array.isArray(workout?.steps) ? workout.steps : [];
  const starts = [];
  let joined = false;   // a short run before this step already started the lap this step belongs to
  let i = 0;
  while (i < steps.length) {
    if (secOf(steps[i]) >= R.lapSec) {
      if (i > 0 && !joined) starts.push(i);
      joined = false;
      i += 1;
      continue;
    }
    let j = i;
    let total = 0;
    while (j < steps.length && secOf(steps[j]) < R.lapSec) {
      total += secOf(steps[j]);
      j += 1;
    }
    const ownLap = total >= R.lapSec;
    const intoNext = !ownLap && j < steps.length;
    if (i > 0 && (ownLap || intoNext)) starts.push(i);
    joined = intoNext;
    i = j;
  }
  return starts;
}

/**
 * The run of one ride's workout at `moving` seconds of moving time (0 when the ride starts; a restored ride passes the
 * moving time it has, so it continues in the step it was in without starting it again).
 * @param {import('../core/workouts.js').Workout} workout the resolved workout (knob levels, no offsets)
 * @param {{ moving?: number }} [opts]
 * @returns {{ workout: object, total: number, laps: Set<number>, moving: number, index: number, done: boolean,
 *   after: number, split: boolean, endIdx: number|null, lastAt: number|null }}
 */
export function createRun(workout, { moving = 0 } = {}) {
  const m = isNum(moving) && moving > 0 ? Math.floor(moving) : 0;
  const total = workoutSec(workout);
  const at = stepAt(workout, m);
  const after = at.done ? Math.max(0, m - total) : 0;
  return {
    workout,
    total,
    laps: new Set(workoutLapStarts(workout)),
    moving: m,
    index: Math.max(0, at.index),
    done: at.done,
    after,
    split: at.done && after >= R.afterLapSec,   // a restored ride this far past the end already has that lap
    endIdx: null,                                // streams length when it ended (the recorder sets it)
    lastAt: null,                                // epoch ms at the end of the last recorded second (cue freshness)
  };
}

/**
 * One recorded second. Only moving seconds count (D6: cadence ≥ 1 rpm), so a stop or a pause holds the step.
 * @param {ReturnType<typeof createRun>} run mutated
 * @param {boolean} moving
 * @returns {{ step: number|null, lap: boolean, done: boolean, split: boolean }} step: the index of the step that
 *   starts with the next second; lap: close the lap now (that step starts a lap); done: the workout just ended;
 *   split: the rest of the ride becomes a lap of its own, from the end of the workout
 */
export function advanceRun(run, moving) {
  const out = { step: null, lap: false, done: false, split: false };
  if (!run || moving !== true) return out;
  run.moving += 1;
  if (run.done) {
    run.after += 1;
    if (!run.split && run.after >= R.afterLapSec) {
      run.split = true;
      out.split = true;
    }
    return out;
  }
  const at = stepAt(run.workout, run.moving);
  if (at.done) {
    run.done = true;
    run.after = 0;
    out.done = true;
    return out;
  }
  if (at.index !== run.index) {
    run.index = at.index;
    out.step = at.index;
    out.lap = run.laps.has(at.index);
  }
  return out;
}

/**
 * What the live view shows of a run (LiveStats.workout): the step, its countdown and what comes next, all on the
 * run's own moving time (the same seconds as the header clock).
 * @param {ReturnType<typeof createRun>|null} run
 * @returns {{ id: string, name: string, steps: object[], index: number, count: number, step: object|null,
 *   next: object|null, sec: number, totalSec: number, startSec: number, stepSec: number, remainingSec: number,
 *   done: boolean, afterSec: number, at: number|null } | null}
 */
export function runView(run) {
  if (!run?.workout) return null;
  const w = run.workout;
  const at = stepAt(w, run.moving);
  return {
    id: w.id,
    name: w.name,
    steps: w.steps,
    index: Math.max(0, at.index),
    count: at.count,
    step: at.step,
    next: at.next,
    sec: Math.min(run.moving, run.total),
    totalSec: run.total,
    startSec: at.startSec,
    stepSec: secOf(at.step),
    remainingSec: at.remainingSec,
    done: run.done,
    afterSec: run.after,
    at: run.lastAt,
  };
}

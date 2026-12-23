// The ready-made strength workouts (2.0 F1, 2.1; ARCHITECTURE §10 D34, PLAN §3.5): `st-*` ids, built only from the
// catalogue (js/core/exercises.js), names and notes as copy keys (`sw.<id>.name` / `.note`, js/i18n/en.js blocks F1 of
// 2.0 and 2.1, UX_SPEC §9.20 and §9.20.2), each minute figure the estimate's (strength.estimateSec, PLAN §3.4: get-ready
// 0:10 + work + rests + 0:05 per timed side switch; tests/exercises.test.mjs checks both). Pure data: no DOM, no copy.
// 2.0: the four of the rider's first release (R3: the fourth stays Band upper body). 2.1 adds six, 2.12 a long stretch.

/** Plain data frozen all the way down (the library is shared by every caller and copied into records as run). */
function frozen(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const v of Object.values(value)) frozen(v);
    Object.freeze(value);
  }
  return value;
}

/**
 * A timed item: `sec` of work (each side when perSide), then `restSec`.
 * @returns {object} a StrengthItem (js/core/strength.js)
 */
function timed(ex, sec, restSec, { sets = 1, perSide = false, load = null } = {}) {
  return { ex, mode: 'time', reps: null, sec, sets, restSec, load, perSide };
}

/**
 * A rep item: `reps` (each side when perSide), then `restSec`.
 * @returns {object} a StrengthItem (js/core/strength.js)
 */
function reps(ex, n, restSec, { sets = 1, perSide = false, load = null } = {}) {
  return { ex, mode: 'reps', reps: n, sec: null, sets, restSec, load, perSide };
}

/** A library workout's envelope: name and note come from the dictionary at display. */
function workout(id, intensity, blocks) {
  return { id, name: null, note: '', lang: 'en', source: 'library', intensity, blocks, exercises: [] };
}

/** Every library workout (StrengthWorkout, source 'library', name null). @type {readonly object[]} */
export const STRENGTH_LIBRARY = frozen([
  // ── 2.0 (F1) ──
  // 7-minute circuit: 12 exercises × 0:30, 0:10 between, 1 round; the side plank 0:15 each side. About 8 min (485 s).
  workout('st-7min', 'hard', [{
    kind: 'main', format: 'circuit', rounds: 1, roundRestSec: 0, items: [
      timed('jumping-jack', 30, 10),
      timed('wall-sit', 30, 10),
      timed('push-up', 30, 10),
      timed('crunch', 30, 10),
      timed('reverse-lunge', 30, 10),        // alternating legs, so one timed set (not each side)
      timed('bodyweight-squat', 30, 10),
      timed('bench-dip', 30, 10),
      timed('plank', 30, 10),
      timed('high-knees', 30, 10),
      timed('glute-bridge', 30, 10),
      timed('knee-push-up', 30, 10),
      timed('side-plank', 15, 10, { perSide: true }),
    ],
  }]),
  // Full body circuit: 3 rounds, 0:15 between exercises, 1:00 between rounds. About 16 min (985 s).
  workout('st-full-body', 'steady', [{
    kind: 'main', format: 'circuit', rounds: 3, roundRestSec: 60, items: [
      reps('bodyweight-squat', 12, 15),
      reps('push-up', 10, 15),
      reps('reverse-lunge', 8, 15, { perSide: true }),
      reps('glute-bridge', 12, 15),
      timed('plank', 30, 15),
      timed('mountain-climber', 30, 15),
    ],
  }]),
  // Core 10: 2 rounds, 0:15 between exercises, 1:00 between rounds. About 10 min (580 s).
  workout('st-core-10', 'steady', [{
    kind: 'main', format: 'circuit', rounds: 2, roundRestSec: 60, items: [
      timed('dead-bug', 40, 15),             // alternating sides within the 0:40
      timed('plank', 40, 15),
      timed('bird-dog', 40, 15),             // alternating sides within the 0:40
      timed('side-plank', 20, 15, { perSide: true }),
      timed('mountain-climber', 30, 15),
    ],
  }]),
  // Band upper body: straight sets, each exercise's usual rest after every set (the last set's rest leads to the next
  // exercise); band levels are hints (2 light, 3 medium) that My equipment's bands resolve. About 23 min (1,378 s).
  workout('st-band-upper', 'steady', [{
    kind: 'main', format: 'sets', rounds: 1, roundRestSec: 0, items: [
      reps('band-pull-apart', 15, 45, { sets: 3, load: { bandLevel: 2 } }),
      reps('banded-row', 12, 60, { sets: 3, load: { bandLevel: 3 } }),
      reps('band-chest-press', 12, 60, { sets: 3, load: { bandLevel: 3 } }),
      reps('band-overhead-press', 10, 60, { sets: 3, load: { bandLevel: 2 } }),
      reps('band-bicep-curl', 12, 45, { sets: 2, load: { bandLevel: 2 } }),
      timed('plank', 30, 30, { sets: 2 }),
    ],
  }]),
  // ── 2.1 ──
  // The six of 2.1, in PLAN §3.5 order (frozen in tests/exercises-2-1.mjs). An item has one rest: after each set, the
  // last set's leading to the next exercise. Band levels and kg hints (per dumbbell; pair = one in each hand) snap to
  // the rider's own (My equipment); without any listed, the hint is shown as it is.
  // Legs and glutes: straight sets, 0:45 after each set of the three 3-set exercises, 0:30 after the wall sit and the
  // calf raises (PLAN's "1:00 between exercises" has no field of its own). About 19 min (1,159 s).
  workout('st-legs', 'steady', [{
    kind: 'main', format: 'sets', rounds: 1, roundRestSec: 0, items: [
      reps('bodyweight-squat', 15, 45, { sets: 3 }),
      reps('reverse-lunge', 8, 45, { sets: 3, perSide: true }),
      reps('glute-bridge', 15, 45, { sets: 3 }),
      timed('wall-sit', 40, 30, { sets: 2 }),
      reps('calf-raise', 20, 30, { sets: 2 }),
    ],
  }]),
  // Band lower body: straight sets, each exercise's usual rest; a heavy band for the squats, a medium mini-band for
  // the bridges and a light one for the side steps. About 22 min (1,342 s).
  workout('st-band-lower', 'steady', [{
    kind: 'main', format: 'sets', rounds: 1, roundRestSec: 0, items: [
      reps('banded-squat', 12, 60, { sets: 3, load: { bandLevel: 4 } }),
      reps('banded-glute-bridge', 15, 45, { sets: 3, load: { bandLevel: 3 } }),
      reps('banded-lateral-walk', 10, 45, { sets: 3, perSide: true, load: { bandLevel: 2 } }),
      reps('reverse-lunge', 8, 60, { sets: 3, perSide: true }),
      reps('calf-raise', 15, 30, { sets: 2 }),
    ],
  }]),
  // Dumbbell full body: straight sets, 1:15 after every set. About 30 min (1,804 s).
  workout('st-dumbbell', 'hard', [{
    kind: 'main', format: 'sets', rounds: 1, roundRestSec: 0, items: [
      reps('goblet-squat', 10, 75, { sets: 3, load: { kg: 12, pair: false } }),
      reps('one-arm-dumbbell-row', 10, 75, { sets: 3, perSide: true, load: { kg: 10, pair: false } }),
      reps('dumbbell-floor-press', 10, 75, { sets: 3, load: { kg: 8, pair: true } }),
      reps('dumbbell-romanian-deadlift', 10, 75, { sets: 3, load: { kg: 10, pair: true } }),
      reps('standing-dumbbell-press', 8, 75, { sets: 3, load: { kg: 6, pair: true } }),
      reps('bicep-curl', 12, 75, { sets: 2, load: { kg: 6, pair: true } }),
    ],
  }]),
  // Kettlebell 15: 10 rounds of a 0:20 swing and a 0:40 rest (the round rest), then the goblet squat with the same
  // kettlebell, 3 × 10 with 1:15 after each set (as in Dumbbell full body). About 14 min (825 s).
  workout('st-kettlebell', 'hard', [{
    kind: 'main', format: 'intervals', rounds: 10, roundRestSec: 40, items: [
      timed('kettlebell-swing', 20, 40, { load: { kg: 12, pair: false } }),
    ],
  }, {
    kind: 'main', format: 'sets', rounds: 1, roundRestSec: 0, items: [
      reps('goblet-squat', 10, 75, { sets: 3, load: { kg: 12, pair: false } }),
    ],
  }]),
  // Warm-up before riding: a circuit of 1 round, 0:10 between exercises. About 4 min (233 s).
  workout('st-warmup', 'easy', [{
    kind: 'main', format: 'circuit', rounds: 1, roundRestSec: 0, items: [
      timed('jumping-jack', 30, 10),
      timed('cat-cow-stretch', 45, 10),
      reps('worlds-greatest-stretch', 4, 10, { perSide: true }),
      reps('glute-bridge', 10, 10),
      reps('bodyweight-squat', 10, 10),
    ],
  }]),
  // Stretch after riding: a circuit of 1 round, 0:10 between exercises; the holds each side, then slow bridges.
  // About 6 min (370 s).
  workout('st-stretch', 'easy', [{
    kind: 'main', format: 'circuit', rounds: 1, roundRestSec: 0, items: [
      timed('cat-cow-stretch', 60, 10),
      timed('kneeling-hip-flexor-stretch', 40, 10, { perSide: true }),
      timed('hamstring-stretch', 40, 10, { perSide: true }),
      reps('worlds-greatest-stretch', 5, 10, { perSide: true }),
      reps('glute-bridge', 10, 10),
    ],
  }]),
  // ── 2.12 ──
  // Full stretch after a ride: a circuit of 1 round, 0:10 between holds, 0:30 each side (the neck 0:20), the legs
  // first, then the back, the chest and the neck. About 13 min (785 s).
  workout('st-stretch-ride', 'easy', [{
    kind: 'main', format: 'circuit', rounds: 1, roundRestSec: 0, items: [
      timed('standing-quad-stretch', 30, 10, { perSide: true }),
      timed('kneeling-hip-flexor-stretch', 30, 10, { perSide: true }),
      timed('seated-hamstring-stretch', 30, 10, { perSide: true }),
      timed('wall-calf-stretch', 30, 10, { perSide: true }),
      timed('bent-knee-calf-stretch', 30, 10, { perSide: true }),
      timed('it-band-stretch', 30, 10, { perSide: true }),
      timed('figure-four-stretch', 30, 10, { perSide: true }),
      timed('knees-to-chest', 45, 10),
      timed('lying-spinal-twist', 30, 10, { perSide: true }),
      timed('wall-chest-stretch', 30, 10, { perSide: true }),
      timed('neck-side-stretch', 20, 10, { perSide: true }),
    ],
  }]),
  // ── 2.13 ──
  // Yoga flow: one round of the 8 poses with cat-cow first, 0:05 between (a flow, not a rest), the standing poses each
  // side, child's pose to finish. About 15 min (880 s).
  workout('st-yoga-flow', 'easy', [{
    kind: 'main', format: 'circuit', rounds: 1, roundRestSec: 0, items: [
      reps('cat-cow-stretch', 10, 5),
      timed('childs-pose', 60, 5),
      timed('downward-dog', 60, 5),
      timed('cobra', 45, 5),
      timed('chair-pose', 45, 5),
      timed('warrior-two', 60, 5, { perSide: true }),
      timed('triangle-pose', 60, 5, { perSide: true }),
      timed('tree-pose', 60, 5, { perSide: true }),
      timed('seated-forward-fold', 90, 5),
      timed('childs-pose', 90, 5),
    ],
  }]),
  // Pilates core: two rounds of the mat moves, 0:15 between, 1:00 between rounds; the spine stretch ends each round.
  // About 15 min (892 s).
  workout('st-pilates-core', 'steady', [{
    kind: 'main', format: 'circuit', rounds: 2, roundRestSec: 60, items: [
      timed('the-hundred', 50, 15),
      reps('roll-up', 6, 15),
      reps('single-leg-stretch', 8, 15, { perSide: true }),
      reps('double-leg-stretch', 8, 15),
      timed('swimming', 30, 15),
      reps('side-lying-leg-lift', 10, 15, { perSide: true }),
      timed('teaser', 20, 15),
      timed('spine-stretch-forward', 30, 15),
    ],
  }]),
  // ── 4.20 ──
  // Morning mobility: one round of nine moves on the feet, 0:30 each and 0:05 to change over, from small to big, then
  // easy marching. No mat. About 5 min (320 s).
  workout('st-morning-mobility', 'easy', [{
    kind: 'main', format: 'circuit', rounds: 1, roundRestSec: 0, items: [
      timed('body-bounce', 30, 5),
      timed('neck-roll', 30, 5),
      timed('arm-swing', 30, 5),
      timed('loose-arm-twist', 30, 5),
      timed('golf-swing', 30, 5),
      timed('body-wave', 30, 5),
      timed('squat-arm-circle', 30, 5),
      timed('side-lunge-sweep', 30, 5),
      timed('march-and-clap', 30, 5),
    ],
  }]),
]);

/**
 * The library workout of an id ('st-…'), or null.
 * @param {unknown} id
 * @returns {object|null} a StrengthWorkout (js/core/strength.js)
 */
export function strengthWorkoutById(id) {
  return STRENGTH_LIBRARY.find((w) => w.id === id) ?? null;
}

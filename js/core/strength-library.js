// The ready-made strength workouts (2.0 F1, 2.1; ARCHITECTURE §10 D34, PLAN §3.5): `st-*` ids, built only from the
// catalogue (js/core/exercises.js), names and notes as copy keys (`sw.<id>.name` / `.note`, js/i18n/en.js block F1,
// UX_SPEC §9.20), each minute figure the estimate's (strength.estimateSec, PLAN §3.4: get-ready 0:10 + work + rests +
// 0:05 per timed side switch; tests/exercises.test.mjs checks both). Pure data: no DOM, no copy.
// 2.0: the four of the rider's first release (R3: the fourth stays Band upper body). 2.1 adds six.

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
]);

/**
 * The library workout of an id ('st-…'), or null.
 * @param {unknown} id
 * @returns {object|null} a StrengthWorkout (js/core/strength.js)
 */
export function strengthWorkoutById(id) {
  return STRENGTH_LIBRARY.find((w) => w.id === id) ?? null;
}

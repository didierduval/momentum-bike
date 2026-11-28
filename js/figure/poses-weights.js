// Pose definitions (2.1 H3; ARCHITECTURE §10 D37, PLAN §1.2, §8.1, §8.4): mini-band and dumbbell figures —
// banded-lateral-walk (front view), goblet-squat, dumbbell-romanian-deadlift, one-arm-dumbbell-row (on a chair, each
// side: a new figure, not the prototype's two-handed row). Each entry is a PoseDef of js/figure/rig.js (the frozen
// format; figure id = exercise id), no copy and no form checks (those live in tests/figure-checks-weights.mjs).
// js/figure/poses.js registers them; the frozen list is tests/exercises-2-1.mjs. u = 0 starts the held start pose and
// the end pose is held mid-loop; the keys pause at most 0.1 of the loop at either end (the player re-times a loop to
// the exercise's tempo and adds the tempo's hold at the end pose). The walk and the row move one side; the player
// mirrors them for the other.
//   banded-lateral-walk         front view, a half squat (thighs and shins tilted toward and away from the viewer)
//                               with the knees pushed out a little past the feet and the hands on the hips; a mini-band
//                               around both knees, taut at the start and stretched by the step. The leading foot (the
//                               figure's right, image left) lifts and steps out 11 units (u 0.06–0.3) while the pelvis
//                               moves over to the middle of the wider stance, then steps back in (u 0.4–1), so the loop
//                               closes in place; the trailing foot never moves.
//   goblet-squat                one dumbbell held upright at the chest: the far hand carries it with its forearm level
//                               (hidden behind the near arm and the bell), the near hand cups its top plate, the elbows
//                               point down; heels down, the hips sink between the heels to below the knees, the chest
//                               up (trunk 70°), the knees forward over the toes. Down in 0.42 of the loop, up in 0.4.
//   dumbbell-romanian-deadlift  a hip hinge with a dumbbell in each hand at the sides (neutral grip): soft knees (9°
//                               to 26°), shins near vertical, the hips back 12, the back flat and the neck in line,
//                               the trunk to 35°; the arms hang long and the dumbbells slide down the thighs to the
//                               knees; standing tall at the top (hips straight).
//   one-arm-dumbbell-row        the far knee just inside the seat's back edge and the far hand over its front edge: a
//                               chair seat is shorter than that reach plus the shin, so the kneeling shin reaches back
//                               past the seat, held level (drawn without a backrest, which it would cut through); the
//                               near foot on the floor, the back flat (trunk 16°) and still, no twist; the near arm
//                               hangs, then the elbow drives back along the body to above the back while the forearm
//                               stays near plumb, the dumbbell to the hip. The far side is shifted sideways only, so
//                               the knee and the hand sit on the seat as drawn.

import { ankleFromHeel } from './rig.js';

const freeze = (o) => {
  for (const v of Object.values(o)) if (v && typeof v === 'object') freeze(v);
  return Object.freeze(o);
};

// the walk: narrow (start), the leading foot half way and lifted, wide (end); the knees 2 outside the ankles
const LW_NARROW = { x: 0, y: 41.147, hip: 20.49, knee: 25.439 };
const LW_MID = { x: -2.75, y: 39.794, hip: 31.891, kneeN: 37.306, kneeF: 36.84, fwd: { kneeN: 78.002 } };
const LW_WIDE = { x: -5.5, y: 37.613, hip: 44.956, knee: 49.905 };
// the goblet squat: standing, the bottom; the arms keyed so the dumbbell stays upright at every phase
const GS_TOP = { x: 1.4, y: 51.55, trunk: 90, neck: 0, shN: 16, elN: 125.75, shF: 44.9, elF: 45.1,
  fwd: { elN: 32.6, shF: 39.6, elF: 30.4 } };
const GS_LOW = { x: -7, y: 19, trunk: 70, neck: -6, shN: 35, elN: 129, shF: 62.2, elF: 47.8,
  fwd: { elN: 28, shF: 38.2, elF: 31.8 } };
// the deadlift: standing tall, the hinge
const RDL_TOP = { x: 0.6, y: 51.45, trunk: 90, abs: { uarm: -90, farm: -90 } };
const RDL_LOW = { x: -11.5, y: 48.6, trunk: 35, abs: { uarm: -100, farm: -100 } };
// the row: kneeling on the seat (far knee pinned on it, far hand on its front edge); the near arm low, half way, up
const ROW = { pin: ['kneeF', -28, 29.2], trunk: 16, hipF: 99, kneeF: 112, handsF: 'flat',
  abs: { footN: 0, footF: -132, handF: -60 }, ik: { legN: ankleFromHeel(-38, 0), armF: [-5.2, 27.6] } };
const ROW_LOW = { abs: { uarmN: -90, farmN: -78 } }, ROW_MID = { abs: { uarmN: -140, farmN: -78 } };
const ROW_UP = { abs: { uarmN: -188, farmN: -90 } };

/** @type {readonly import('./rig.js').PoseDef[]} */
export const POSES = freeze([
  {
    id: 'banded-lateral-walk', view: 'front', dur: 3000, focus: ['pelvis'],
    props: [{ type: 'floor' }, { type: 'shadow', at: -5.5, rx: 18 },
      { type: 'band', from: 'kneeN', to: 'kneeF', rest: 18, z: 'mid' }],
    base: { abs: { foot: 0 }, sh: 45, el: -84, fwd: { hip: 50, knee: 65, el: 23 } },
    keys: [[0, LW_NARROW], [0.06, LW_NARROW], [0.18, LW_MID], [0.3, LW_WIDE], [0.4, LW_WIDE], [0.7, LW_MID]],
  },
  {
    id: 'goblet-squat', dur: 3000, focus: ['thigh', 'pelvis'], farArm: [0, 0],
    order: ['back', 'farLeg', 'farArm', 'torso', 'head', 'mid', 'nearArm', 'nearLeg', 'front'],
    props: [{ type: 'floor' }, { type: 'shadow', at: 5 }, { type: 'dumbbell', hand: 'fistF', z: 'mid' }],
    base: { ik: { leg: ankleFromHeel(0, 0) }, abs: { foot: 0 } },
    keys: [[0, GS_TOP], [0.08, GS_TOP], [0.5, GS_LOW], [0.6, GS_LOW]],
    mass: { dumbbells: 0.15 },
  },
  {
    id: 'dumbbell-romanian-deadlift', dur: 3000, focus: ['pelvis', 'thigh'],
    props: [{ type: 'floor' }, { type: 'shadow', at: 5 }, { type: 'dumbbell', hand: 'fistF', far: true, z: 'back' },
      { type: 'dumbbell', hand: 'fistN', z: 'mid' }],
    base: { ik: { leg: ankleFromHeel(0, 0) }, abs: { foot: 0 }, neck: 0 },
    keys: [[0, RDL_TOP], [0.08, RDL_TOP], [0.5, RDL_LOW], [0.6, RDL_LOW]],
    mass: { dumbbells: 0.2 },
  },
  {
    id: 'one-arm-dumbbell-row', dur: 3000, focus: ['uarmN'], far: [4, 0], farArm: [4, 0],
    props: [{ type: 'floor' }, { type: 'shadow', at: -33.5, rx: 9 }, { type: 'chair', x: 0, d: 26, back: 0 },
      { type: 'dumbbell', hand: 'fistN', z: 'mid' }],
    base: ROW,
    keys: [[0, ROW_LOW], [0.06, ROW_LOW], [0.2, ROW_MID], [0.36, ROW_UP], [0.44, ROW_UP], [0.72, ROW_MID]],
  },
]);

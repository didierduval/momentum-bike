// Pose definitions (2.12.0, group B; ARCHITECTURE §10 D37): the stretches for the calves and ankles — wall calf
// stretch, bent-knee calf stretch, knee-to-wall ankle stretch, kneeling shin stretch. PoseDefs of js/figure/rig.js
// (figure id = exercise id), registered by js/figure/poses.js, checked in tests/figure-checks-2-12.mjs. Holds (one
// key); the player mirrors the each-side ones, whose stretched side is named in js/ui/strength-live.js DRAWN_SIDES.
//   wall-calf-stretch       side view, facing a wall, hands on it at shoulder height; the far foot forward with its
//                           knee bent, the near leg long behind, its heel down.
//   bent-knee-calf-stretch  the same with the feet closer and both knees bent, the back heel down (the lower calf
//                           and the Achilles tendon).
//   knee-to-wall-stretch    half-kneeling on a mat facing a wall, the far knee down; the near foot flat a hand's
//                           width from the wall, its knee pressed forward to the wall, the heel down; hands on the wall.
//   kneeling-shin-stretch   kneeling, sitting back on the heels, the tops of the feet flat on the mat, the hands on
//                           the thighs.

import { ankleFromHeel } from './rig.js';

const MAT = 1.6;

const freeze = (o) => {
  for (const v of Object.values(o)) if (v && typeof v === 'object') freeze(v);
  return Object.freeze(o);
};

// hands flat on the wall, fingers up
const ON_WALL = { hands: 'flat', abs: { foot: 0, hand: 90 } };

/** @type {readonly import('./rig.js').PoseDef[]} */
export const POSES = freeze([
  {
    id: 'wall-calf-stretch', focus: ['shinN'],
    props: [{ type: 'floor' }, { type: 'shadow', at: -6, rx: 24 }, { type: 'wall', x: 42, side: 1 }],
    keys: [[0, { ...ON_WALL, x: 0, y: 43.3, trunk: 66, neck: -12,
      ik: { legN: ankleFromHeel(-28, 0), legF: ankleFromHeel(14, 0), arm: [39.4, 70] } }]],
  },
  {
    id: 'bent-knee-calf-stretch', focus: ['shinN'],
    props: [{ type: 'floor' }, { type: 'shadow', at: -2, rx: 18 }, { type: 'wall', x: 40, side: 1 }],
    keys: [[0, { ...ON_WALL, x: -1, y: 44.5, trunk: 74, neck: -8,
      ik: { legN: ankleFromHeel(-15, 0), legF: ankleFromHeel(12, 0), arm: [37.4, 71] } }]],
  },
  {
    id: 'knee-to-wall-stretch', focus: ['shinN'],
    props: [{ type: 'floor' }, { type: 'mat', x0: -46, x1: 22, h: MAT }, { type: 'wall', x: 23, side: 1 }],
    keys: [[0, { ...ON_WALL, pin: ['kneeF', -12, MAT + 4.2], trunk: 84, neck: -4, hipF: -10, kneeF: 75,
      abs: { footN: 0, footF: 198, hand: 90 }, ik: { legN: ankleFromHeel(5, MAT), arm: [19.4, 57] } }]],
  },
  {
    id: 'kneeling-shin-stretch', focus: ['shinN'],
    props: [{ type: 'floor' }, { type: 'mat', x0: -30, x1: 26, h: MAT }],
    keys: [[0, { pin: ['kneeN', 10, MAT + 4.2], trunk: 92, neck: 0, hands: 'flat',
      abs: { thigh: -12, shin: 183, foot: 198, hand: -10 }, ik: { arm: [2, 18] } }]],
  },
]);

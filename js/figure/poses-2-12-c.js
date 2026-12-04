// Pose definitions (2.12.0, group C; ARCHITECTURE §10 D37): the stretches for the back, the neck and the chest —
// knees-to-chest, lying spinal twist, upper-back stretch, neck side stretch (front view), wall chest stretch.
// PoseDefs of js/figure/rig.js (figure id = exercise id), registered by js/figure/poses.js, checked in
// tests/figure-checks-2-12.mjs. Holds (one key); the player mirrors the each-side ones, whose side is named in
// js/ui/strength-live.js DRAWN_SIDES.
//   knees-to-chest      side view, lying on the back, the head resting, both knees hugged to the chest.
//   lying-spinal-twist  side view, lying on the back, the knees bent and dropped toward the viewer (the figure's
//                       right), the feet down beyond them, the shoulders flat, the arms out.
//   upper-back-stretch  side view, standing, the arms straight out in front with the hands together, the upper back
//                       rounded and the head down between the arms.
//   neck-side-stretch   front view, standing tall, the head tilted toward the right shoulder, the right hand resting
//                       on the head, the left arm long with the shoulder down.
//   wall-chest-stretch  side view, standing beside a wall behind, the near arm straight back at shoulder height, the
//                       palm on the wall; the chest turns away from it.

import { ankleFromHeel } from './rig.js';

const MAT = 1.6;

const freeze = (o) => {
  for (const v of Object.values(o)) if (v && typeof v === 'object') freeze(v);
  return Object.freeze(o);
};

// lying on the back: the rib cage on the mat, the head resting
const SUPINE = { pin: ['chestLow', -30, MAT], headRest: MAT };
// standing tall, feet flat
const STAND = { x: 1.4, y: 51.5, trunk: 90, ik: { leg: ankleFromHeel(0, 0) } };

/** @type {readonly import('./rig.js').PoseDef[]} */
export const POSES = freeze([
  {
    id: 'knees-to-chest', focus: ['pelvis', 'waist'],
    props: [{ type: 'floor' }, { type: 'mat', x0: -62, x1: 24, h: MAT }],
    keys: [[0, { ...SUPINE, trunk: 188, hip: 128, knee: 125, ankle: 10, ik: { arm: [-8, 22] } }]],
  },
  {
    id: 'lying-spinal-twist', focus: ['pelvis', 'waist'],
    props: [{ type: 'floor' }, { type: 'mat', x0: -62, x1: 34, h: MAT }],
    keys: [[0, { ...SUPINE, trunk: 184.5, hip: 90, hands: 'flat',
      abs: { shin: -26, foot: 40, uarm: -4, farm: -4, hand: -4 }, fwd: { hip: 74, knee: 74, shN: 80, shF: -80 } }]],
  },
  {
    id: 'upper-back-stretch', focus: ['chest'], farArm: [0, 0],
    props: [{ type: 'floor' }, { type: 'shadow', at: 5, rx: 12 }],
    keys: [[0, { ...STAND, y: 51.2, trunk: 94, spine: 26, neck: 24, abs: { foot: 0, uarm: -4, farm: -4 } }]],
  },
  {
    id: 'neck-side-stretch', view: 'front', focus: ['head'],
    props: [{ type: 'floor' }, { type: 'shadow', at: 0, rx: 16 }],
    keys: [[0, { y: 51.48, hip: 4, neck: -32, abs: { foot: 0 }, shF: 8, elF: 2, ik: { armN: [2.4, 95] } }]],
  },
  {
    id: 'wall-chest-stretch', focus: ['chest'],
    props: [{ type: 'floor' }, { type: 'shadow', at: 5, rx: 12 }, { type: 'wall', x: -30, side: -1 }],
    keys: [[0, { ...STAND, neck: 0, twist: 20, handsN: 'flat',
      abs: { foot: 0, handN: 90, uarmF: -88, farmF: -84 }, ik: { leg: ankleFromHeel(0, 0), armN: [-27.4, 82] } }]],
  },
]);

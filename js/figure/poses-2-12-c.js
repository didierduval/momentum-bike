// Pose definitions (2.12.0, group C; ARCHITECTURE §10 D37): the stretches for the back, the neck and the chest —
// knees-to-chest, lying spinal twist, upper-back stretch, neck side stretch (front view), wall chest stretch.
// PoseDefs of js/figure/rig.js (figure id = exercise id), registered by js/figure/poses.js, checked in
// tests/figure-checks-2-12.mjs. Holds: since 2.13.4 each moves from where you begin into the held pose (the base);
// the player gets in once and holds, the sheet loops. The player mirrors the each-side ones, whose side is named in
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

// into the pose (2.13.4): the start (held a moment), the move, the hold (the base), back out
const INTO = (start, mid = null) => (mid ? [[0, start], [0.1, start], [0.25, mid], [0.4, {}], [0.85, {}], [0.93, mid]]
  : [[0, start], [0.1, start], [0.4, {}], [0.85, {}]]);

// lying on the back: the rib cage on the mat, the head resting
const SUPINE = { pin: ['chestLow', -30, MAT], headRest: MAT };
// standing tall, feet flat
const STAND = { x: 1.4, y: 51.5, trunk: 90, ik: { leg: ankleFromHeel(0, 0) } };
// on the back, knees bent and feet flat: where the two lying stretches start
const BENT = { hip: 45, knee: 118, ankle: 0 };

/** @type {readonly import('./rig.js').PoseDef[]} */
export const POSES = freeze([
  {
    id: 'knees-to-chest', dur: 6000, focus: ['pelvis', 'waist'],
    props: [{ type: 'floor' }, { type: 'mat', x0: -62, x1: 24, h: MAT }],
    base: { ...SUPINE, trunk: 188, hip: 128, knee: 125, ankle: 10, abs: { uarm: 21.9, farm: 34.9 } },
    keys: INTO({ ...BENT, trunk: 184.5, abs: { uarm: -2.5, farm: -2.5 } }),
  },
  {
    id: 'lying-spinal-twist', dur: 6000, focus: ['pelvis', 'waist'],
    props: [{ type: 'floor' }, { type: 'mat', x0: -62, x1: 34, h: MAT }],
    base: { ...SUPINE, trunk: 184.5, hip: 90, hands: 'flat',
      abs: { shin: -26, foot: 40, uarm: -4, farm: -4, hand: -4 }, fwd: { hip: 74, knee: 74, shN: 80, shF: -80 } },
    keys: INTO({ hip: 45, abs: { shin: -73.5, foot: 0 }, fwd: { hip: 0, knee: 0 } }),
  },
  {
    id: 'upper-back-stretch', dur: 6000, focus: ['chest'], farArm: [0, 0],
    props: [{ type: 'floor' }, { type: 'shadow', at: 5, rx: 12 }],
    base: { ...STAND, y: 51.2, trunk: 94, spine: 26, neck: 24, abs: { foot: 0, uarm: -4, farm: -4 } },
    keys: INTO({ y: 51.5, trunk: 90, spine: 0, neck: 0 }),
  },
  {
    id: 'neck-side-stretch', view: 'front', dur: 6000, focus: ['head'],
    props: [{ type: 'floor' }, { type: 'shadow', at: 0, rx: 16 }],
    base: { y: 51.48, hip: 4, neck: -32, abs: { foot: 0 }, shF: 8, elF: 2, ik: { armN: [2.4, 95] } },
    keys: INTO({ neck: 0, ik: { armN: [-12, 52] } }, { neck: -14, ik: { armN: [-20, 86] } }),
  },
  {
    id: 'wall-chest-stretch', dur: 6000, focus: ['chest'],
    props: [{ type: 'floor' }, { type: 'shadow', at: 5, rx: 12 }, { type: 'wall', x: -30, side: -1 }],
    base: { ...STAND, neck: 0, twist: 20, handsN: 'flat',
      abs: { foot: 0, handN: 90, uarmF: -88, farmF: -84 }, ik: { leg: ankleFromHeel(0, 0), armN: [-27.4, 82] } },
    keys: INTO({ twist: 0, abs: { handN: 270 }, ik: { armN: [0, 50] } }, { twist: 4, abs: { handN: 200 }, ik: { armN: [-22, 66] } }),
  },
]);

// Pose definitions (2.13.2, group D; ARCHITECTURE §10 D37): the yoga poses — downward dog, child's pose, cobra, chair
// pose, warrior II (front view), triangle pose (front view), tree pose (front view), seated forward fold. PoseDefs of
// js/figure/rig.js (figure id = exercise id), registered by js/figure/poses.js, checked in tests/figure-checks-2-12.mjs.
// Holds (one key); the player mirrors the each-side ones, whose side is named in js/ui/strength-live.js DRAWN_SIDES.
//   downward-dog         side view, hands and feet on the mat, the hips high in an upside-down V, legs straight and
//                        heels down, the arms in line with the back, the head between them.
//   childs-pose          kneeling, sitting back on the heels, the chest folded over the thighs, the forehead and the
//                        long arms on the mat.
//   cobra                lying face down, the hips and legs on the mat, the chest lifted on the hands, elbows soft.
//   chair-pose           standing, knees bent as if sitting on a chair, the arms up beside the ears.
//   warrior-two          front view, feet wide, the right knee bent over its ankle, the left leg straight, the arms
//                        straight out at shoulder height.
//   triangle-pose        front view, feet wide and legs straight, the trunk leaning over the right leg, the right hand
//                        to the shin and the left arm straight up.
//   tree-pose            front view, standing on the left leg, the right foot against the left thigh, the knee out,
//                        the hands together over the head.
//   seated-forward-fold  side view, sitting with both legs long, folding forward from the hips, hands to the feet.

import { ankleFromHeel } from './rig.js';

const MAT = 1.6;

const freeze = (o) => {
  for (const v of Object.values(o)) if (v && typeof v === 'object') freeze(v);
  return Object.freeze(o);
};

/** @type {readonly import('./rig.js').PoseDef[]} */
export const POSES = freeze([
  {
    id: 'downward-dog', focus: ['thigh', 'shin'],
    props: [{ type: 'floor' }, { type: 'mat', x0: -50, x1: 46, h: MAT }],
    keys: [[0, { pin: ['heelN', -40, MAT], trunk: -40, knee: 0, hip: 92, neck: 0, hands: 'flat',
      abs: { foot: 0, hand: 0, uarm: -38.4, farm: -38.4 } }]],
  },
  {
    id: 'childs-pose', focus: ['waist', 'chest'],
    props: [{ type: 'floor' }, { type: 'mat', x0: -32, x1: 56, h: MAT }],
    keys: [[0, { pin: ['kneeN', 6, MAT + 4.2], trunk: 22, spine: 24, neck: 30, hands: 'flat',
      abs: { thigh: -14, shin: 183, foot: 198, uarm: 0, farm: 0, hand: 0 } }]],
  },
  {
    id: 'cobra', focus: ['chest', 'waist'],
    props: [{ type: 'floor' }, { type: 'mat', x0: -56, x1: 50, h: MAT }],
    keys: [[0, { pin: ['pelvisC', 0, MAT + 7.3], trunk: 24, spine: -30, neck: -14, hands: 'flat',
      abs: { thigh: 181.5, shin: 181.5, foot: 205, hand: 0 }, ik: { arm: [24, 4.2] } }]],
  },
  {
    id: 'chair-pose', focus: ['thigh'],
    props: [{ type: 'floor' }, { type: 'shadow', at: 5, rx: 12 }],
    keys: [[0, { x: -8, y: 38, trunk: 62, neck: -10, abs: { foot: 0, uarm: 60, farm: 62 },
      ik: { leg: ankleFromHeel(0, 0) } }]],
  },
  {
    id: 'warrior-two', view: 'front', focus: ['thighN'],
    props: [{ type: 'floor' }, { type: 'shadow', at: -9, rx: 34 }],
    keys: [[0, { x: -18, y: 29.52, hipN: 74.357, kneeN: 96.098, hipF: 57.317, kneeF: 0, abs: { foot: 0 },
      sh: 90, el: 0, fwd: { hipN: 55, kneeN: 50 } }]],
  },
  {
    id: 'triangle-pose', view: 'front', focus: ['waist', 'thighN'],
    props: [{ type: 'floor' }, { type: 'shadow', at: 0, rx: 34 }],
    keys: [[0, { x: 0, y: 46, trunk: 90, spine: -40, neck: -10, abs: { foot: 0, uarmN: -112, farmN: -112, uarmF: 68,
      farmF: 68 }, ik: { legN: [-27, 3.6], legF: [27, 3.6] } }]],
  },
  {
    id: 'tree-pose', view: 'front', focus: ['thighN', 'pelvis'],
    props: [{ type: 'floor' }, { type: 'shadow', at: 4, rx: 12 }],
    keys: [[0, { x: 0, y: 51.48, hipF: 0, kneeF: 0, hipN: 50, kneeN: 133, abs: { foot: 0 }, sh: 168, el: 24 }]],
  },
  {
    id: 'seated-forward-fold', focus: ['thigh', 'waist'],
    props: [{ type: 'floor' }, { type: 'mat', x0: -30, x1: 62, h: MAT }],
    keys: [[0, { pin: ['pelvisC', 0, MAT + 7.3], trunk: 34, spine: 18, neck: 10, ankle: 0,
      abs: { thigh: -2.6, shin: -2.6 }, ik: { arm: [46, 15] } }]],
  },
]);

// Pose definitions (2.8.0, group C; ARCHITECTURE §10 D37, PLAN §1.1 H9, §8.4 #44, #45, #47, #48): the core and the
// band — bicycle crunch (side view with the torso twist), Russian twist (side view with the twist), band face pull, band
// triceps extension. Each entry is a PoseDef of js/figure/rig.js, the frozen format (figure id = exercise id): no copy
// and no form checks (they live in tests/figure-checks-2-8.mjs). js/figure/poses.js registers them. u = 0 starts the
// held start pose; the player re-times a loop to the exercise's tempo (tests/figure-checks-2-8.mjs LOOP).
//   bicycle-crunch            on the back, the shoulders curled off the mat, hands behind the head, legs in a
//                             tabletop; the right (near) knee drives in while the left leg straightens long above the
//                             mat and the chest turns (twist −35°) so the left elbow comes across toward that knee;
//                             back to the middle. One side a loop (DRAWN_SIDES 'R': the right knee comes in); the
//                             player mirrors it for the other.
//   russian-twist             seated on the mat, knees bent and heels down, the trunk leaned back 45° (its line
//                             straight), the hands together in front of the chest; the chest turns to the right (twist
//                             −50°, the near side), the hands swinging toward the viewer with it; back to the middle.
//                             One side a loop (DRAWN_SIDES 'R').
//   banded-face-pull          standing, a band tied to a door post in front at face height; from straight arms the
//                             hands pull back to beside the ears, the elbows high and out to the sides (the upper arms
//                             turned 80° toward the viewer, the forearms upright); two strands, never slack.
//   band-triceps-extension    standing facing a door, the band tied high above (a pushdown); the elbows stay at the
//                             sides, only the forearms move, from the hands at the chest to straight arms by the thighs.

import { ankleFromHeel } from './rig.js';

const MAT = 1.6;

const freeze = (o) => {
  for (const v of Object.values(o)) if (v && typeof v === 'object') freeze(v);
  return Object.freeze(o);
};

// the bicycle: tabletop in the middle; the near knee in, the far leg long, the chest turned
const BC_MID = { twist: 0, abs: { thigh: 90, shin: 0 } };
const BC_SIDE = { twist: -35, abs: { thighN: 118, shinN: 28, thighF: 30, shinF: 24 } };
// the Russian twist: the middle, turned to the right (near) side
const RT_MID = { twist: 0, fwd: { sh: 0, el: 0 } }, RT_SIDE = { twist: -50, fwd: { sh: 55, el: 0 } };
// the face pull: arms long toward the post, half way, hands by the ears
const FP_OUT = { abs: { uarm: 4, farm: 4 }, fwd: { sh: 0, el: 0 } };
const FP_HALF = { abs: { uarm: 2, farm: 40 }, fwd: { sh: 45, el: -45 } };
const FP_IN = { abs: { uarm: 0, farm: 88 }, fwd: { sh: 80, el: -80 } };
// the pushdown: hands at the chest, arms long
const TE_UP = { abs: { farm: 28 } }, TE_DOWN = { abs: { farm: -84 } };

/** @type {readonly import('./rig.js').PoseDef[]} */
export const POSES = freeze([
  {
    id: 'bicycle-crunch', dur: 3000, focus: ['chest', 'thighN'],
    props: [{ type: 'floor' }, { type: 'mat', x0: -60, x1: 48, h: MAT }],
    base: { trunk: 185, pin: ['butt', -4, MAT + 0.12], spine: 30, neck: 17, sh: 160, el: 150, fwd: { shN: 40 } },
    keys: [[0, BC_MID], [0.06, BC_MID], [0.36, BC_SIDE], [0.44, BC_SIDE]],
  },
  {
    id: 'russian-twist', dur: 3000, focus: ['chest'], farArm: [0, 0],
    props: [{ type: 'floor' }, { type: 'mat', x0: -44, x1: 46, h: MAT }],
    base: { trunk: 130, pin: ['pelvisC', 0, MAT + 7.3], neck: -15, abs: { foot: 0, uarm: -12, farm: 40 },
      ik: { leg: ankleFromHeel(30, MAT) } },
    keys: [[0, RT_MID], [0.06, RT_MID], [0.36, RT_SIDE], [0.44, RT_SIDE]],
  },
  {
    id: 'banded-face-pull', dur: 3000, focus: ['uarm'], farArm: [3.5, 3.6],
    props: [{ type: 'floor' }, { type: 'shadow', at: 5 },
      { type: 'band', from: [73.5, 82], to: 'fistF', rest: 37, far: true, z: 'back' },
      { type: 'post', x: 76, y: 82 },
      { type: 'band', from: [73.5, 82], to: 'fistN', rest: 37, z: 'mid' }],
    base: { pin: ['heelN', 0, 0], trunk: 90, hip: 6, knee: 10, abs: { foot: 0 } },
    keys: [[0, FP_OUT], [0.06, FP_OUT], [0.2, FP_HALF], [0.36, FP_IN], [0.44, FP_IN], [0.72, FP_HALF]],
  },
  {
    id: 'band-triceps-extension', dur: 3000, focus: ['uarm'],
    props: [{ type: 'floor' }, { type: 'shadow', at: 5 },
      { type: 'band', from: [28.5, 104], to: 'fistF', rest: 31, far: true, z: 'back' },
      { type: 'post', x: 31, y: 104 },
      { type: 'band', from: [28.5, 104], to: 'fistN', rest: 31, z: 'mid' }],
    base: { pin: ['heelN', 0, 0], trunk: 86, hip: 4, knee: 6, abs: { foot: 0, uarm: -84 } },
    keys: [[0, TE_UP], [0.06, TE_UP], [0.36, TE_DOWN], [0.44, TE_DOWN]],
  },
]);

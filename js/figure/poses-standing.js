// Pose definitions (2.1 H2; ARCHITECTURE §10 D37, PLAN §1.2, §8.4): standing and mini-band figures — calf-raise,
// burpee (4 phases), banded-squat, banded-glute-bridge. Each entry is a PoseDef of js/figure/rig.js (the frozen format;
// figure id = exercise id), no copy and no form checks (those live in tests/figure-checks-standing.mjs).
// js/figure/poses.js registers them. The frozen list: tests/exercises-2-1.mjs. Side views; u = 0 starts the held
// start pose, the end pose is held at most 0.2 of the loop (the player re-times a loop to the tempo and adds its hold).
//   calf-raise           the toes pinned on the floor; the feet roll up onto their balls (heels 7 up, the body 6), the
//                        body leaning 4° from the ankles so its weight stays over the forefoot; up in 0.25 of the loop,
//                        a pause, down in 0.57. The calves in the gradient.
//   burpee               on a mat: squat with the hands flat in front of the feet, heels up; the feet jump back (off
//                        the mat) to a high plank, hands under the shoulders, heels to shoulders in one line; back in
//                        to the same squat, then up into a jump, arms overhead, and a soft landing. 2.1 polish: the
//                        shoulder is pinned and the arms are posed in world directions, so the squat and both hops,
//                        which share them, keep the palms exactly planted, and the hips pike up above the shoulders
//                        mid-hop (the knees pass 8+ above the mat, never kneeling); the jump leaves from a push-off,
//                        the legs straight with the toes still on the mat. Stand → plank (the end pose, the key
//                        farthest from standing) is the tempo's "down".
//   banded-squat         2.0's hips-back squat (thighs level, trunk 40° at the bottom), the fists held at the front of
//                        the shoulders; a band from under the middle of the feet to each fist, the near strand over the
//                        legs, taut at the bottom and twice its length standing. Only the glutes in the gradient, so
//                        the band shows over the thighs.
//   banded-glute-bridge  2.0's glute bridge (the upper back rolling on the mat, heels pinned, the hips up 8 to one line
//                        with the shoulders and knees) with a mini-band around the thighs just above the knees: a cuff
//                        across the near thigh a fifth of the way from the knee to the hip, its ends just past the
//                        thigh's outline (the rig's part-way band ends, 2.1 polish; the far thigh is behind it), drawn
//                        in front and taut at every phase; the top is held, the tempo adds its 2 s squeeze.

import { ankleFromHeel } from './rig.js';

const MAT = 1.6;

const freeze = (o) => {
  for (const v of Object.values(o)) if (v && typeof v === 'object') freeze(v);
  return Object.freeze(o);
};

const CALF_TOP = { trunk: 86, abs: { foot: -42 } };
// The burpee: `pin` places the shoulder, the arms' world directions (abs uarm, farm, hand) put the wrist on the mat at
// (38, 4.2), the palm flat, in the squat (the base) and the plank; the hop (thigh −122°, knee 61°) keeps the squat's
// shoulder and arms, its trunk at −12° lifting the hips 6 above the shoulder, its feet 12 above the mat so the toes
// leave the squat and land back in it without dragging along the mat (2.1 polish check). Its ankle targets keep the
// toe circle on the mat at x 11 (heels up) in the squat and the push-off, legs straight on the toes before the flight.
const STAND = { pin: ['sho', 1.4, 83.1], trunk: 90, abs: { uarm: -102, farm: -72, hand: -72, foot: 0 },
  ik: { leg: ankleFromHeel(0, MAT) } };
const HOP = { trunk: -12, abs: { foot: -120 }, ik: { leg: [-28, 23] } };
const PLANK = { pin: ['sho', 44.9, 35.4], trunk: 17.7, neck: 10, abs: { uarm: -104.7, farm: -99.7, foot: -48 },
  ik: { leg: [-29.4, 11.7] } };
const PUSH = { pin: ['sho', 4.7, 88.4], trunk: 86, abs: { uarm: 40, farm: 55, hand: 55, foot: -45 },
  ik: { leg: [5.6, 11.4] } };
const AIR = { pin: ['sho', 1.4, 91.8], trunk: 90, abs: { uarm: 70, farm: 85, hand: 85, foot: -40 },
  ik: { leg: [3.4, 14.2] } };
const SQ_TOP = { x: 1.4, y: 51.55, trunk: 90 }, SQ_LOW = { x: -10.6, y: 23.6, trunk: 50, neck: -14 };
const BR_LOW = { trunk: 184.5 }, BR_TOP = { trunk: 205, abs: { uarm: -2.6 } };

/** @type {readonly import('./rig.js').PoseDef[]} */
export const POSES = freeze([
  {
    id: 'calf-raise', dur: 4000, focus: ['shin'],
    props: [{ type: 'floor' }, { type: 'shadow', at: 6, rx: 13 }],
    base: { pin: ['toeCN', 11, 1.7], sh: 6, el: 12, abs: { foot: 0 } },
    keys: [[0, {}], [0.06, {}], [0.31, CALF_TOP], [0.43, CALF_TOP]],
  },
  {
    id: 'burpee', dur: 3000, focus: ['thigh', 'chest'],
    props: [{ type: 'floor' }, { type: 'mat', x0: -44, x1: 54, h: MAT }],
    base: { pin: ['sho', 37.9, 36.1], trunk: 4, hands: 'flat', abs: { uarm: -94, farm: -85, hand: 0, foot: -36 },
      ik: { leg: [4.4, 10.5] } },
    keys: [[0, STAND], [0.05, STAND], [0.18, {}], [0.235, HOP], [0.31, PLANK], [0.41, PLANK], [0.47, HOP], [0.53, {}],
      [0.665, PUSH], [0.72, AIR], [0.87, { ...STAND, pin: ['sho', 1.4, 79] }]],
  },
  {
    id: 'banded-squat', dur: 3000, focus: ['pelvis'],
    props: [{ type: 'floor' }, { type: 'shadow', at: 5 },
      { type: 'band', from: [4.4, 0.4], to: 'fistF', rest: 40, far: true, z: 'back' },
      { type: 'band', from: [4.4, 0.4], to: 'fistN', rest: 40, z: 'mid' }],
    base: { ik: { leg: ankleFromHeel(0, 0) }, abs: { foot: 0 }, sh: 36.9, el: 143.1 },
    keys: [[0, SQ_TOP], [0.08, SQ_TOP], [0.62, SQ_LOW], [0.72, SQ_LOW]],
  },
  {
    id: 'banded-glute-bridge', dur: 4000, focus: ['pelvis'], box: [-60, -7, 100, 75],
    props: [{ type: 'floor' }, { type: 'mat', x0: -57, x1: 37, h: MAT },
      { type: 'band', from: ['kneeN', 'hipN', 0.2, -4.2], to: ['kneeN', 'hipN', 0.2, 4.2], rest: 6.8, w: 3.4,
        z: 'front' }],
    base: { pin: ['chestLow', -30, MAT], headRest: MAT, hands: 'flat', abs: { foot: 0, hand: 0, uarm: -9.6, farm: -2 },
      ik: { leg: ankleFromHeel(20, MAT) } },
    keys: [[0, BR_LOW], [0.06, BR_LOW], [0.37, BR_TOP], [0.56, BR_TOP], [0.9, BR_LOW]],
  },
]);

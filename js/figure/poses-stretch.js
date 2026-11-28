// Pose definitions (2.1 H1; ARCHITECTURE §10 D37, PLAN §1.2, §8.1, §8.4): the stretches — cat-cow, world's greatest
// stretch (side view with the torso twist), kneeling hip flexor stretch (a hold), hamstring stretch (a hold). Each
// entry is a PoseDef of js/figure/rig.js, the frozen format (figure id = exercise id): no copy (names and tips are
// ex.<id>.* keys) and no form checks (they live in tests/figure-checks-stretch.mjs). js/figure/poses.js registers
// them; the frozen list is tests/exercises-2-1.mjs. Side views on a mat (the hip flexor stretch on its cushion); the
// player mirrors the each-side ones for the second side. Moving figures: u = 0 starts the held start pose, the end
// pose is held at 0.5–0.6; out in 0.4 of the loop, back in 0.4 (one slow cycle a loop; the player re-times it to the
// catalogue's tempo).
//   cat-cow-stretch              on all fours, hands under the shoulders and knees under the hips, all planted (IK
//                                arms, soft elbows); the start is the cat — back rounded up (spine +40), pelvis
//                                tucked, head dropped — and the end the cow — belly down (spine −28), pelvis tipped,
//                                head up; through a flat back both ways (the shoulders stay at arm's length).
//   worlds-greatest-stretch      a long lunge, the near leg in front (shin upright, foot flat) and the far one long
//                                behind on the ball of the foot, both hands on the mat beside the front foot; the
//                                chest turns open (twist −80) as the near arm turns with it: it comes toward the
//                                viewer (foreshortened along its own line, so it never swings out in front), turns
//                                up while it points at the viewer and rises to the ceiling, the head following; the
//                                far hand stays planted, the torso rising to keep that arm long. The near arm is
//                                drawn behind the near leg: the hands are inside the front foot.
//   kneeling-hip-flexor-stretch  a hold: half-kneeling, the back (near) knee, shin and foot on a cushion (a thick
//                                mat), the front foot flat on the floor, its knee at about 90°; the pelvis tucked,
//                                the back hip opened 20° past straight, the hips shifted ahead of the back knee, the
//                                torso upright, the hands on the hips.
//   hamstring-stretch            a hold: lying on the back, the head resting; the near leg up with the knee almost
//                                straight, a towel round the ball of the foot held taut in both hands, elbows soft;
//                                the far leg long on the mat.

import { ankleFromHeel } from './rig.js';

const MAT = 1.6;

const freeze = (o) => {
  for (const v of Object.values(o)) if (v && typeof v === 'object') freeze(v);
  return Object.freeze(o);
};

const CAT = { trunk: 35.78, spine: 40, neck: 45 }, FLAT = { trunk: 12.27, spine: 0, neck: 2 };
const COW = { trunk: -3.26, spine: -28, neck: -40 };
// World's greatest stretch: its base is the start; the arm turns while it points at the viewer (TOWARD, TURNED). Each
// trunk keeps the planted far arm long as the twist lowers that shoulder.
const TOWARD = { trunk: 37.4, neck: -8, twist: -34, fwd: { shN: 88 } };
const TURNED = { trunk: 39.9, neck: -12, twist: -46, abs: { uarmN: 98, farmN: 98, handN: 98 }, fwd: { shN: 88 } };
const UP = { trunk: 43.97, neck: -20, twist: -80, abs: { uarmN: 100, farmN: 100, handN: 100 } };

/** @type {readonly import('./rig.js').PoseDef[]} */
export const POSES = freeze([
  {
    id: 'cat-cow-stretch', dur: 6000, focus: ['pelvis', 'chest'],
    props: [{ type: 'floor' }, { type: 'mat', x0: -37, x1: 42, h: MAT }],
    base: { x: 0, y: MAT + 28.2, hands: 'flat', abs: { hand: -4.53, thigh: -90, shin: 183.1, foot: 198 },
      ik: { arm: [28.9, 4.25] } },
    keys: [[0, CAT], [0.1, CAT], [0.3, FLAT], [0.5, COW], [0.6, COW], [0.8, FLAT]],
  },
  {
    id: 'worlds-greatest-stretch', dur: 6000, focus: ['chest'], farArm: [3, 1],
    order: ['back', 'farArm', 'farLeg', 'torso', 'head', 'nearArm', 'nearLeg', 'mid', 'front'],
    props: [{ type: 'floor' }, { type: 'mat', x0: -56, x1: 38, h: MAT }],
    base: { x: -2, y: 22, spine: 0, hands: 'flat', trunk: 27.84, neck: 0, twist: 0, fwd: { shN: 0 },
      abs: { foot: 0, footF: -50, handF: -4, uarmN: -86.69, farmN: -80.22, handN: -4 },
      ik: { legN: ankleFromHeel(20, MAT), legF: [-48.65, 11.875], armF: [28, 4.25] } },
    keys: [[0, {}], [0.1, {}], [0.27, TOWARD], [0.33, TURNED], [0.5, UP], [0.6, UP], [0.77, TURNED], [0.83, TOWARD]],
  },
  {
    id: 'kneeling-hip-flexor-stretch', focus: ['thighN', 'pelvis'],
    props: [{ type: 'floor' }, { type: 'mat', x0: -38, x1: 6, h: 4 }],
    keys: [[0, { pin: ['kneeN', 0, 8.2], trunk: 95, spine: 5, neck: 0, abs: { thighN: -105, shinN: 183.1, footN: 198,
      footF: 0 }, ik: { legF: ankleFromHeel(26.2, 0), arm: [2.5, 40] } }]],
  },
  {
    id: 'hamstring-stretch', focus: ['thighN'],
    props: [{ type: 'floor' }, { type: 'mat', x0: -56, x1: 50, h: MAT },
      { type: 'band', from: 'fistF', to: 'ballN', rest: 29.3, far: true, z: 'back' },
      { type: 'band', from: 'fistN', to: 'ballN', rest: 30.8, z: 'front' }],
    keys: [[0, { pin: ['chestLow', -30, MAT], headRest: MAT, trunk: 184.5, hipN: 85, kneeN: 10, ankleN: 0,
      abs: { thighF: -4.96, shinF: -4.96, footF: 75 }, ik: { arm: [-13.2, 28.75] } }]],
  },
]);

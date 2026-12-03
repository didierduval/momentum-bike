// Pose definitions (2.8.0, group A; ARCHITECTURE §10 D37, PLAN §1.1 H7, §8.4 #37, #38, #40, #46): the floor figures —
// superman, prone Y raise, lying leg raise, single-leg glute bridge. Each entry is a PoseDef of js/figure/rig.js, the
// frozen format (figure id = exercise id): no copy (names and tips are ex.<id>.* keys) and no form checks (they live
// in tests/figure-checks-2-8.mjs). js/figure/poses.js registers them. Side views on a mat; u = 0 starts the held start
// pose and the end pose is held mid-loop, the keys pausing at most 0.1 of the loop at either end (the player re-times
// a loop to the exercise's tempo and adds the tempo's hold at the end pose).
//   superman                 lying face down (trunk 7.5°: the chest and the pelvis both rest on the mat, pinned at the
//                            pelvis), arms long in front, forehead down; the chest, the arms and the straight legs
//                            lift a little off the mat together (the spine extends 18°), the eyes still on the mat.
//   prone-y-raise            the same lying start, the arms overhead in a Y (each tilted 35° out of the picture, the
//                            near one toward the viewer, the far one away, so both show foreshortened); the arms lift
//                            off the mat, the chest a touch, the legs and the forehead stay down.
//   lying-leg-raise          on the back, the head resting, hands flat by the hips; straight legs from hovering just
//                            above the mat to pointing at the ceiling; the pelvis tilts 4° at the top (the low back
//                            pressed down), so the hips rise a little and the lift is the tempo's "up".
//   single-leg-glute-bridge  2.0's glute bridge on the near foot alone (heel pinned, IK): the far leg straight, in line
//                            with the near thigh at the bottom and the top; the hips rise to one line with the shoulders
//                            and the knee. The near leg works (strength-live DRAWN_SIDES 'R'); the player mirrors it.

import { ankleFromHeel } from './rig.js';

const MAT = 1.6;

const freeze = (o) => {
  for (const v of Object.values(o)) if (v && typeof v === 'object') freeze(v);
  return Object.freeze(o);
};

// face down: the pelvis pinned on the mat; flat (start) and lifted (end)
// face down the head is drawn over the near arm, which lies beside it
const HEAD_UP = ['back', 'farArm', 'farLeg', 'torso', 'nearLeg', 'mid', 'nearArm', 'head', 'front'];
const PRONE = { trunk: 7.5, pin: ['pelvisC', 0, MAT + 7.3], hands: 'flat' };
const SM_FLAT = { spine: 0, neck: 22, hip: -2.7, knee: 4.8, abs: { uarm: -13.6, farm: -13.6, hand: -4.5, foot: 205 } };
const SM_UP = { spine: -18, neck: 4, hip: -14, knee: 0, abs: { uarm: 6, farm: 6, hand: 6, foot: 192 } };
const Y_DOWN = { spine: 0, neck: 22, abs: { uarm: -16.7, farm: -16.7, hand: -4.5 } };
const Y_UP = { spine: -6, neck: 18, abs: { uarm: 9, farm: 9, hand: 9 } };
// on the back: legs hovering (start), legs up (end)
const LR_LOW = { trunk: 185, abs: { thigh: -2, shin: -2 } }, LR_UP = { trunk: 189, abs: { thigh: 88, shin: 88 } };
// the bridge: the far leg straight, in line with the near thigh
const SB_LOW = { trunk: 184.5, hipF: 39.8 }, SB_TOP = { trunk: 205, hipF: -0.9, abs: { uarm: -2.6 } };

/** @type {readonly import('./rig.js').PoseDef[]} */
export const POSES = freeze([
  {
    id: 'superman', dur: 3000, focus: ['chest', 'pelvis'], order: HEAD_UP,
    props: [{ type: 'floor' }, { type: 'mat', x0: -56, x1: 66, h: MAT }],
    base: PRONE,
    keys: [[0, SM_FLAT], [0.06, SM_FLAT], [0.36, SM_UP], [0.44, SM_UP]],
  },
  {
    id: 'prone-y-raise', dur: 3000, focus: ['uarm'], order: HEAD_UP,
    props: [{ type: 'floor' }, { type: 'mat', x0: -56, x1: 62, h: MAT }],
    base: { ...PRONE, hip: -2.7, knee: 4.8, abs: { foot: 205 }, fwd: { shN: 35, shF: -35 } },
    keys: [[0, Y_DOWN], [0.06, Y_DOWN], [0.36, Y_UP], [0.44, Y_UP]],
  },
  {
    id: 'lying-leg-raise', dur: 3000, focus: ['pelvis', 'thigh'],
    props: [{ type: 'floor' }, { type: 'mat', x0: -62, x1: 54, h: MAT }],
    base: { pin: ['chestLow', -30, MAT], headRest: MAT, hands: 'flat', knee: 0, ankle: 0,
      abs: { uarm: -6, farm: -2, hand: 0 } },
    keys: [[0, LR_LOW], [0.06, LR_LOW], [0.36, LR_UP], [0.44, LR_UP]],
  },
  {
    id: 'single-leg-glute-bridge', dur: 3600, focus: ['pelvis', 'thighN'],
    props: [{ type: 'floor' }, { type: 'mat', x0: -57, x1: 37, h: MAT }],
    base: { pin: ['chestLow', -30, MAT], headRest: MAT, hands: 'flat', kneeF: 0,
      abs: { footN: 0, hand: 0, uarm: -9.6, farm: -2 }, ik: { legN: ankleFromHeel(20, MAT) } },
    keys: [[0, SB_LOW], [0.08, SB_LOW], [0.42, SB_TOP], [0.52, SB_TOP]],
  },
]);

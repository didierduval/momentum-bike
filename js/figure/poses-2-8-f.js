// Pose definitions (2.8.1, group F; ARCHITECTURE §10 D37, PLAN §1.6 item 22, §8.4 #56–#58): farmer's carry, kettlebell
// deadlift, dumbbell thruster. Each entry is a PoseDef of js/figure/rig.js, the frozen format (figure id = exercise
// id): no copy and no form checks (they live in tests/figure-checks-2-8.mjs). js/figure/poses.js registers them.
// u = 0 starts the held start pose; the player re-times a loop to the exercise's tempo (tests/figure-checks-2-8.mjs
// LOOP) and adds the tempo's hold at the end pose.
//   farmer-carry        side view, walking on the spot at about two steps a second (a timed exercise loops like the
//                       cardio ones), tall, a dumbbell hanging in each hand; each foot lands on its heel in front,
//                       rolls flat under the hip and pushes off its toes behind while the other swings through (IK to
//                       the feet; u 0 the near heel lands, 0.5 the far one).
//   kettlebell-deadlift side view, a kettlebell between the feet, both hands on its handle (the bell drawn behind the
//                       near leg): from the hinge with the bell on the floor (hips back, back flat, shins near upright,
//                       arms long) to standing tall, the bell hanging at the hips; lowered back to the floor.
//   dumbbell-thruster   side view, the dumbbells at the shoulders (forearms upright, in front of them, as the standing
//                       press holds them): from the bottom of a squat, one drive up into a press overhead; lowered back
//                       to the shoulders and down into the squat.

import { ankleFromHeel } from './rig.js';

const freeze = (o) => {
  for (const v of Object.values(o)) if (v && typeof v === 'object') freeze(v);
  return Object.freeze(o);
};

// the carry: near heel lands (far toes push off), near foot flat under the hip (far swings), and the mirror images
const FC_A = { y: 50, ik: { legN: [12, 3.93], legF: [-12, 9.33] }, abs: { footN: 15, footF: -40 } };
const FC_B = { y: 51.3, ik: { legN: [0.5, 3.6], legF: [-3, 14] }, abs: { footN: 0, footF: -25 } };
const FC_C = { y: 50, ik: { legN: [-12, 9.33], legF: [12, 3.93] }, abs: { footN: -40, footF: 15 } };
const FC_D = { y: 51.3, ik: { legN: [-3, 14], legF: [0.5, 3.6] }, abs: { footN: -25, footF: 0 } };
// heel off: the stance foot rolls onto its toes behind (the toes kept on the floor), the other swings through
const FC_BC = { y: 50.8, ik: { legN: [-6, 7.1], legF: [5, 9] }, abs: { footN: -20, footF: 0 } };
const FC_DA = { y: 50.8, ik: { legN: [5, 9], legF: [-6, 7.1] }, abs: { footN: 0, footF: -20 } };
// the deadlift: the bell on the floor, standing tall
const KD_LOW = { x: -15.5, y: 45, trunk: 42 }, KD_TOP = { x: 1.4, y: 51.5, trunk: 90 };
// the thruster: the squat, standing; dumbbells at the shoulders, half way up, overhead
const TH_SQ = { x: -10.6, y: 23.6, trunk: 50, neck: -14 }; // standing tall is the base
const RACK = { abs: { uarm: -47.8, farm: 90 }, fwd: { sh: 17.4, el: -17.4 } };
const HALF = { abs: { uarm: 0, farm: 90 }, fwd: { sh: 55, el: -55 } };
const OVER = { abs: { uarm: 88, farm: 91 }, fwd: { sh: 0, el: 0 } };

/** @type {readonly import('./rig.js').PoseDef[]} */
export const POSES = freeze([
  {
    id: 'farmer-carry', dur: 1000, focus: ['chest', 'farm'],
    props: [{ type: 'floor' }, { type: 'shadow', at: 0, rx: 16 }, { type: 'dumbbell', hand: 'fistF', far: true, z: 'back' },
      { type: 'dumbbell', hand: 'fistN', z: 'mid' }],
    base: { x: 0, trunk: 89, neck: 0, abs: { uarm: -91, farm: -90 } },
    keys: [[0, FC_A], [0.25, FC_B], [0.375, FC_BC], [0.5, FC_C], [0.75, FC_D], [0.875, FC_DA]],
    mass: { dumbbells: 0.25 },
  },
  {
    id: 'kettlebell-deadlift', dur: 3000, focus: ['pelvis', 'thigh'], farArm: [0, 0],
    order: ['back', 'farLeg', 'farArm', 'torso', 'head', 'mid', 'nearArm', 'nearLeg', 'front'],
    props: [{ type: 'floor' }, { type: 'shadow', at: 5 }, { type: 'kettlebell', hand: 'fistN', z: 'mid' }],
    base: { ik: { leg: ankleFromHeel(0, 0) }, neck: 0, abs: { foot: 0, uarm: -90, farm: -90 } },
    keys: [[0, KD_LOW], [0.06, KD_LOW], [0.36, KD_TOP], [0.44, KD_TOP]],
    mass: { kettlebell: 0.21 },
  },
  {
    id: 'dumbbell-thruster', dur: 3000, focus: ['thigh', 'uarm'], farArm: [0, 0], mass: { dumbbells: 0.16 },
    props: [{ type: 'floor' }, { type: 'shadow', at: 5 }, { type: 'dumbbell', hand: 'fistN', z: 'mid' }],
    base: { x: 1.4, y: 51.55, trunk: 90, neck: 0, ik: { leg: ankleFromHeel(0, 0) }, abs: { foot: 0 } },
    keys: [[0, { ...TH_SQ, ...RACK }], [0.06, { ...TH_SQ, ...RACK }], [0.2, RACK], [0.28, HALF], [0.36, OVER],
      [0.44, OVER], [0.6, HALF], [0.72, RACK]],
  },
]);

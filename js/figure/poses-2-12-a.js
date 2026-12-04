// Pose definitions (2.12.0, group A; ARCHITECTURE §10 D37): the stretches for the knees and thighs — standing quad
// stretch, seated hamstring stretch, IT-band stretch (front view), side lunge stretch (front view), figure-four
// stretch. Each entry is a PoseDef of js/figure/rig.js (figure id = exercise id): no copy and no form checks (they
// live in tests/figure-checks-2-12.mjs). js/figure/poses.js registers them. Every one is a hold (one key: the
// figure stays still); the player mirrors each for the other side. The side each one stretches is named in
// js/ui/strength-live.js DRAWN_SIDES (the near limbs are the figure's right).
//   standing-quad-stretch     side view, standing tall on the far leg, the near heel pulled to the glute by the near
//                             hand, the knees side by side; the far arm out in front for balance.
//   seated-hamstring-stretch  side view, sitting on a mat, the near leg long, the far foot against the near thigh;
//                             the trunk folds forward from the hips, both hands toward the near shin.
//   it-band-stretch           front view, the near (right) leg crossed behind the far one, the hips pushed to the
//                             right, the trunk leaning left with the right arm over the head.
//   side-lunge-stretch        front view, feet wide, sitting into the far (left) hip, the near leg long: its inner
//                             thigh stretches; the hands rest on the bent thigh.
//   figure-four-stretch       side view, lying on the back, the far knee bent and its foot flat on the mat, the near
//                             ankle crossed over the far knee (the near knee out toward the viewer), the arms long.

import { ankleFromHeel } from './rig.js';

const MAT = 1.6;

const freeze = (o) => {
  for (const v of Object.values(o)) if (v && typeof v === 'object') freeze(v);
  return Object.freeze(o);
};

/** @type {readonly import('./rig.js').PoseDef[]} */
export const POSES = freeze([
  {
    id: 'standing-quad-stretch', focus: ['thighN'],
    props: [{ type: 'floor' }, { type: 'shadow', at: 5, rx: 12 }],
    keys: [[0, { x: 1.4, y: 51.5, trunk: 90, neck: 0, hipN: -6, kneeN: 150, ankleN: -40, shF: 75, elF: 5,
      abs: { footF: 0 }, ik: { legF: ankleFromHeel(0, 0), armN: [-8, 52] } }]],
  },
  {
    id: 'seated-hamstring-stretch', focus: ['thighN'],
    props: [{ type: 'floor' }, { type: 'mat', x0: -30, x1: 60, h: MAT }],
    keys: [[0, { pin: ['pelvisC', 0, MAT + 7.3], trunk: 40, spine: 14, neck: 8, ankleN: 0,
      abs: { thighN: -2.6, shinN: -2.6, thighF: 1, shinF: 178, footF: 92 }, fwd: { hipF: -40 }, ik: { arm: [40, 9] } }]],
  },
  {
    id: 'it-band-stretch', view: 'front', focus: ['thighN'],
    order: ['back', 'nearLeg', 'farLeg', 'torso', 'head', 'mid', 'farArm', 'nearArm', 'front'],
    props: [{ type: 'floor' }, { type: 'shadow', at: 0, rx: 14 }],
    keys: [[0, { x: -6, y: 48.3, trunk: 90, spine: 18, neck: 6, abs: { foot: 0 }, sh: 10, el: 6, shN: 176, elN: 40,
      ik: { legN: [6.5, 3.6], legF: [-2.5, 3.6] } }]],
  },
  {
    id: 'side-lunge-stretch', view: 'front', focus: ['thighN'],
    props: [{ type: 'floor' }, { type: 'shadow', at: 9, rx: 34 }],
    keys: [[0, { x: 18, y: 29.52, hipF: 74.357, kneeF: 96.098, hipN: 57.317, kneeN: 0, abs: { foot: 0 },
      sh: 45, el: -84, fwd: { hipF: 55, kneeF: 50, el: 23 } }]],
  },
  {
    id: 'figure-four-stretch', focus: ['pelvis', 'thighN'],
    props: [{ type: 'floor' }, { type: 'mat', x0: -62, x1: 34, h: MAT }],
    keys: [[0, { pin: ['chestLow', -30, MAT], headRest: MAT, trunk: 184.5, hands: 'flat',
      abs: { thighN: 35, shinN: 67, footN: 160, footF: 0, uarm: -6, farm: -2, hand: 0 }, fwd: { hipN: 55, kneeN: 122 },
      ik: { legF: ankleFromHeel(16, MAT) } }]],
  },
]);

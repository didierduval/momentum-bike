// Pose definitions (2.12.0, group A; ARCHITECTURE §10 D37): the stretches for the knees and thighs — standing quad
// stretch, seated hamstring stretch, IT-band stretch (front view), side lunge stretch (front view), figure-four
// stretch. Each entry is a PoseDef of js/figure/rig.js (figure id = exercise id): no copy and no form checks (they
// live in tests/figure-checks-2-12.mjs). js/figure/poses.js registers them. Every one is a hold: since 2.13.4 the
// figure starts from where you begin (u = 0) and moves into the held pose (the base: 0.4–0.85 of the loop); the player
// gets into it once and holds it for the set, the exercise sheet loops in, hold, out (js/ui/figure.js repTimeline).
// The player mirrors each for the other side; the side each one stretches is named in js/ui/strength-live.js
// DRAWN_SIDES (the near limbs are the figure's right).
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

// into the pose: the start (held a moment), the move, the hold, back out
const INTO = (start, mid = null) => (mid ? [[0, start], [0.1, start], [0.25, mid], [0.4, {}], [0.85, {}], [0.93, mid]]
  : [[0, start], [0.1, start], [0.4, {}], [0.85, {}]]);
// the side lunge: standing wide, half way, sitting into the far hip (2.8's lateral lunge, mirrored)
const SL_MID = { x: 0, y: 46.053, hipF: 27.818, kneeF: 0, hipN: 27.818, fwd: { hipF: 0, kneeF: 0 } };
const SL_HALF = { x: 5, y: 43.011, hipF: 38.879, kneeF: 28.264, hipN: 34.808, fwd: { hipF: 30, kneeF: 20 } };

const freeze = (o) => {
  for (const v of Object.values(o)) if (v && typeof v === 'object') freeze(v);
  return Object.freeze(o);
};

/** @type {readonly import('./rig.js').PoseDef[]} */
export const POSES = freeze([
  {
    id: 'standing-quad-stretch', dur: 6000, focus: ['thighN'],
    props: [{ type: 'floor' }, { type: 'shadow', at: 5, rx: 12 }],
    base: { x: 1.4, y: 51.5, trunk: 90, neck: 0, hipN: -6, kneeN: 150, ankleN: -40, shF: 75, elF: 5,
      abs: { footF: 0 }, ik: { legF: ankleFromHeel(0, 0), armN: [-8, 52] } },
    keys: INTO({ hipN: 0, kneeN: 0, ankleN: 0, shF: 8, ik: { armN: [0, 50] } },
      { hipN: 34, kneeN: 80, ankleN: 10, shF: 40, ik: { armN: [-2, 54] } }),
  },
  {
    id: 'seated-hamstring-stretch', dur: 6000, focus: ['thighN'],
    props: [{ type: 'floor' }, { type: 'mat', x0: -30, x1: 60, h: MAT }],
    base: { pin: ['pelvisC', 0, MAT + 7.3], trunk: 40, spine: 14, neck: 8, ankleN: 0,
      abs: { thighN: -2.6, shinN: -2.6, thighF: 1, shinF: 178, footF: 92 }, fwd: { hipF: -40 }, ik: { arm: [40, 9] } },
    keys: INTO({ trunk: 90, spine: 0, neck: 0, ik: { arm: [12, 13] } }),
  },
  {
    id: 'it-band-stretch', view: 'front', dur: 6000, focus: ['thighN'],
    order: ['back', 'nearLeg', 'farLeg', 'torso', 'head', 'mid', 'farArm', 'nearArm', 'front'],
    props: [{ type: 'floor' }, { type: 'shadow', at: 0, rx: 14 }],
    base: { x: -6, y: 48.3, trunk: 90, spine: 18, neck: 6, abs: { foot: 0 }, sh: 10, el: 6, shN: 176, elN: 40,
      ik: { legN: [6.5, 3.6], legF: [-2.5, 3.6] } },
    keys: INTO({ x: -1, spine: 0, neck: 0, shN: 10, elN: 6 }),
  },
  {
    id: 'side-lunge-stretch', view: 'front', dur: 6000, focus: ['thighN'],
    props: [{ type: 'floor' }, { type: 'shadow', at: 9, rx: 34 }],
    base: { x: 18, y: 29.52, hipF: 74.357, kneeF: 96.098, hipN: 57.317, kneeN: 0, abs: { foot: 0 },
      sh: 45, el: -84, fwd: { hipF: 55, kneeF: 50, el: 23 } },
    keys: INTO(SL_MID, SL_HALF),
  },
  {
    id: 'figure-four-stretch', dur: 6000, focus: ['pelvis', 'thighN'],
    props: [{ type: 'floor' }, { type: 'mat', x0: -62, x1: 34, h: MAT }],
    base: { pin: ['chestLow', -30, MAT], headRest: MAT, trunk: 184.5, hands: 'flat',
      abs: { thighN: 35, shinN: 67, footN: 160, footF: 0, uarm: -6, farm: -2, hand: 0 }, fwd: { hipN: 55, kneeN: 122 },
      ik: { legF: ankleFromHeel(16, MAT) } },
    keys: INTO({ abs: { thighN: 48.2, shinN: -71, footN: 0 }, fwd: { hipN: 0, kneeN: 0 } }),
  },
]);

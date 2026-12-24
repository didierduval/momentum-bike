// Pose definitions (4.20, group D; ARCHITECTURE §10 D37, D85): the other strength moves on the mat — crab hip lift, seated
// knee tuck, plank hip dip, lying toe taps, kneeling sit-back. PoseDefs of js/figure/rig.js (figure id = exercise id),
// registered by js/figure/poses.js, checked in tests/figure-checks-4-20.mjs; the player mirrors the each-side one
// (DRAWN_SIDES, js/ui/strength-live.js).
//   crab-hip-lift        sitting with the hands behind and the feet flat; the hips lift until the body is a table top.
//   seated-knee-tuck     leaning back on the hands, both feet off the mat: the legs go out long, the knees come in.
//   plank-hip-dip        a plank on straight arms: the hips sink a little below the line and lift a little above it.
//   lying-toe-taps       on the back, both knees over the hips: one foot goes down until the toes tap the mat.
//   kneeling-sit-back    tall on the knees, the hips forward and the arms a little behind them: sit right down on the heels while
//                        the arms swing forward to shoulder height, and come up again.

import { ankleFromHeel } from './rig.js';

const MAT = 1.6;

const freeze = (o) => {
  for (const v of Object.values(o)) if (v && typeof v === 'object') freeze(v);
  return Object.freeze(o);
};
/** There and back, a moment at both ends. */
const rep = (a, b) => [[0, a], [0.06, a], [0.42, b], [0.5, b]];
const MATTED = (x0, x1) => [{ type: 'floor' }, { type: 'mat', x0, x1, h: MAT }];

// crab hip lift: sitting; half way (the hands and feet stay put); the table top
const CH_SIT = { pin: ['pelvisC', 0, MAT + 7.3], trunk: 118, neck: 22 }, CH_MID = { pin: ['pelvisC', 3.5, 19.6], trunk: 147, neck: 18 };
const CH_TOP = { pin: ['pelvisC', 6, 32.4], trunk: 175, neck: 14 };

/** @type {readonly import('./rig.js').PoseDef[]} */
export const POSES = freeze([
  {
    id: 'crab-hip-lift', dur: 3000, focus: ['pelvis', 'thigh'], props: MATTED(-40, 46),
    base: { hands: 'flat', abs: { foot: 0, hand: 0 }, ik: { leg: ankleFromHeel(24, MAT), arm: [-20, 4.2] } },
    keys: [[0, CH_SIT], [0.06, CH_SIT], [0.24, CH_MID], [0.42, CH_TOP], [0.5, CH_TOP], [0.75, CH_MID]],
  },
  {
    id: 'seated-knee-tuck', dur: 3000, focus: ['waist', 'pelvis'], props: MATTED(-42, 60),
    base: { pin: ['pelvisC', 0, MAT + 7.3], spine: 0, neck: 16, hands: 'flat', abs: { hand: 180 }, ik: { arm: [-27, 4.2] } },
    keys: rep({ trunk: 124, abs: { thigh: 66, shin: -26, foot: 48 } }, { trunk: 132, abs: { thigh: 14, shin: 4, foot: 74 } }),
  },
  {
    id: 'plank-hip-dip', dur: 3000, focus: ['waist', 'pelvis'], props: MATTED(-64, 50),
    base: { pin: ['toeCN', -46, 3.3], knee: 0, hands: 'flat', abs: { foot: -48, hand: 0 }, ik: { arm: [17.4, 4.2] } },
    keys: rep({ trunk: 6, hip: 20, neck: -2 }, { trunk: 26.5, hip: -14, neck: -12 }),
  },
  {
    id: 'lying-toe-taps', dur: 3000, focus: ['waist', 'pelvis'], props: MATTED(-62, 46),
    base: { trunk: 185, pin: ['chestLow', -30, MAT], headRest: MAT, hands: 'flat',
      abs: { uarm: -9, farm: 0.6, hand: 0, thigh: 90, shin: 0, foot: 78 } },
    keys: rep({}, { abs: { thighN: 38.5, shinN: -48, footN: -10.5 } }),
  },
  {
    id: 'kneeling-sit-back', dur: 3000, focus: ['thigh', 'pelvis'], props: MATTED(-40, 44),
    base: { pin: ['kneeN', 0, MAT + 4.2], abs: { shin: 183, foot: 198 } },
    keys: rep({ trunk: 91, neck: 0, abs: { thigh: -93, uarm: -112, farm: -102 } }, { trunk: 76, neck: -6, abs: { thigh: -20, uarm: 2, farm: 6 } }),
  },
]);

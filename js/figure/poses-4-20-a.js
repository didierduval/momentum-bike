// Pose definitions (4.20, group A; ARCHITECTURE §10 D37, D85): the standing mobility moves drawn from the side — body
// bounce, body wave, arm swings, deep squat reach. PoseDefs of js/figure/rig.js (figure id = exercise id), registered by
// js/figure/poses.js, checked in tests/figure-checks-4-20.mjs (LOOP pins each moving figure to its tempo).
//   body-bounce        two small, quick bounces with soft knees, the feet off the floor for a moment; both loose arms swing
//                      forward in the first and back in the second. It starts on the balls of the feet, about to leave the floor.
//   body-wave          from tall with the arms overhead down into a hinge, hips back and the arms swung behind; then up
//                      again as a wave: hips forward first, the back still round, the chest and the arms last.
//   arm-swing          one straight arm swings up beside the ear while the other swings back, in turn, the knees giving.
//   deep-squat-reach   low in a deep squat, heels down: one hand to the floor inside the foot, the other arm up to the
//                      ceiling, the chest turning after it; then the other way round.

import { ankleFromHeel } from './rig.js';

const freeze = (o) => {
  for (const v of Object.values(o)) if (v && typeof v === 'object') freeze(v);
  return Object.freeze(o);
};

// body bounce, each with its arms: on the balls of the feet; in the air; landing, heels down and knees soft
const bb = (y, knee, foot, sh, el) => ({ pin: ['toeCN', 11, y], hip: knee / 2, knee, abs: { foot }, sh, el });
const BB_OFF = [1.7, 10, -20], BB_AIR = [4.6, 7, -26], BB_LAND = [1.7, 22, 0];
// body wave: tall; hips back, arms behind; hips forward with a round back
const BW_TALL = { x: 1.4, y: 51.4, trunk: 91, spine: -4, neck: -6, abs: { uarm: 84, farm: 88 } };
const BW_LOW = { x: -13, y: 43.5, trunk: 28, spine: 12, neck: -4, abs: { uarm: -168, farm: -164 } };
const BW_ROLL = { x: 5, y: 43, trunk: 84, spine: 44, neck: 26, abs: { uarm: -20, farm: 14 } };
// arm swings: the near arm up, the far one back; half way
const AS_N = { y: 51, abs: { uarmN: 78, farmN: 82, uarmF: -128, farmF: -118 } };
const AS_F = { y: 51, abs: { uarmN: -128, farmN: -118, uarmF: 78, farmF: 82 } };
const AS_MID = { y: 48.6, abs: { uarmN: -40, farmN: -30, uarmF: -40, farmF: -30 } };
// deep squat: the near arm up, the far hand down; and the other way round
const DS_N = { twist: -40, abs: { uarmN: 94, farmN: 94, handN: 94, uarmF: -70, farmF: -74, handF: 0 } };
const DS_F = { twist: 40, abs: { uarmN: -70, farmN: -74, handN: 0, uarmF: 94, farmF: 94, handF: 94 } };

/** @type {readonly import('./rig.js').PoseDef[]} */
export const POSES = freeze([
  {
    id: 'body-bounce', dur: 1000, focus: ['shin'],
    props: [{ type: 'floor' }, { type: 'shadow', at: 6, rx: 13 }],
    base: { trunk: 89 },
    keys: [[0, bb(...BB_OFF, -26, 10)], [0.1, bb(...BB_AIR, -18, 12)], [0.2, bb(...BB_OFF, 0, 16)], [0.35, bb(...BB_LAND, 24, 24)],
      [0.5, bb(...BB_OFF, 34, 26)], [0.6, bb(...BB_AIR, 28, 24)], [0.7, bb(...BB_OFF, 10, 18)], [0.85, bb(...BB_LAND, -16, 10)]],
  },
  {
    id: 'body-wave', dur: 4000, focus: ['chest', 'waist', 'pelvis'], farArm: [2.5, 1],
    props: [{ type: 'floor' }, { type: 'shadow', at: 5 }],
    base: { ik: { leg: ankleFromHeel(0, 0) }, abs: { foot: 0 } },
    keys: [[0, BW_TALL], [0.06, BW_TALL], [0.4, BW_LOW], [0.5, BW_LOW], [0.74, BW_ROLL]],
  },
  {
    id: 'arm-swing', dur: 2000, focus: ['uarm'],
    props: [{ type: 'floor' }, { type: 'shadow', at: 5 }],
    base: { x: 1, trunk: 89, ik: { leg: ankleFromHeel(0, 0) }, abs: { foot: 0 } },
    keys: [[0, AS_N], [0.25, AS_MID], [0.5, AS_F], [0.75, AS_MID]],
  },
  {
    id: 'deep-squat-reach', dur: 4000, focus: ['chest', 'pelvis'], farArm: [0, 0],
    props: [{ type: 'floor' }, { type: 'shadow', at: 4 }],
    base: { x: -9, y: 14, trunk: 52, spine: 4, neck: -14, hands: 'flat', ik: { leg: ankleFromHeel(0, 0) }, abs: { foot: 0 } },
    keys: [[0, DS_N], [0.1, DS_N], [0.5, DS_F], [0.6, DS_F]],
  },
]);

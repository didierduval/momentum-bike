// Pose definitions (2.13.3, group E; ARCHITECTURE §10 D37): the Pilates moves — the hundred, roll-up, single-leg
// stretch, double-leg stretch, teaser, swimming, side-lying leg lift (front view), spine stretch forward. PoseDefs of
// js/figure/rig.js (figure id = exercise id), registered by js/figure/poses.js, checked in tests/figure-checks-2-12.mjs
// (LOOP pins each moving figure to its tempo). u = 0 starts the held start pose; the player re-times a loop to the
// exercise's tempo and mirrors the each-side ones (DRAWN_SIDES, js/ui/strength-live.js).
//   the-hundred           side view, on the back, head and shoulders curled up, legs long at about 45°, the straight
//                         arms pumping just above the mat (timed, about one pump a second).
//   roll-up               lying long with the arms overhead, then rolling up through a round back to fold over the
//                         legs, the hands past the toes; and slowly back down.
//   single-leg-stretch    curled up on the back, both knees in; the far leg reaches out long while the hands hold the
//                         near knee to the chest (the near leg is the side named).
//   double-leg-stretch    curled up hugging both knees; arms reach overhead and legs long at once, then back in.
//   teaser                a hold: balanced on the sit bones in a V, legs long and the arms reaching beside them.
//   swimming              face down, arms and legs long and lifted, fluttering: the near arm and the far leg up, then
//                         the other two (timed, about two a second).
//   side-lying-leg-lift   front view, lying on the left side, the head on the long bottom arm; the top (right) leg
//                         lifts and lowers slowly.
//   spine-stretch-forward a hold: sitting tall, legs long and apart, arms forward at shoulder height, the back
//                         rounding forward, head down.

const MAT = 1.6;

const freeze = (o) => {
  for (const v of Object.values(o)) if (v && typeof v === 'object') freeze(v);
  return Object.freeze(o);
};

// on the back, head and shoulders curled up off the mat (the pelvis on it)
const CURL = { pin: ['pelvisC', 0, MAT + 7.3], trunk: 182, spine: 38, neck: 18 };
// the hundred: arms low, arms a little up
const HU_LOW = { abs: { uarm: -16, farm: -16 } }, HU_HIGH = { abs: { uarm: -4, farm: -4 } };
// roll-up: long on the mat, half way up, folded over the legs
const RU_FLAT = { trunk: 181.5, spine: 0, neck: 0, abs: { uarm: 182, farm: 182 } };
const RU_HALF = { trunk: 120, spine: 46, neck: 22, abs: { uarm: 40, farm: 40 } };
const RU_FOLD = { trunk: 58, spine: 30, neck: 16, abs: { uarm: -6, farm: -6 } };
// single-leg stretch: both knees in, the far leg long
const SL_IN = { hipF: 115, kneeF: 105 }, SL_OUT = { hipF: 38, kneeF: 0 };
// double-leg stretch: hugging both knees; arms back and legs long
const DL_IN = { hip: 118, knee: 110, abs: { uarm: -20, farm: 10 } }, DL_OUT = { hip: 38, knee: 0, abs: { uarm: 165, farm: 165 } };
// swimming: the near arm and the far leg up, then the other two
const SW_A = { abs: { uarmN: 16, farmN: 16, uarmF: 2, farmF: 2 }, hipN: -6, hipF: -18 };
const SW_B = { abs: { uarmN: 2, farmN: 2, uarmF: 16, farmF: 16 }, hipN: -18, hipF: -6 };
// side-lying leg lift: the top leg down, up
const SLL_DOWN = { hipN: 0 }, SLL_UP = { hipN: 36 };

/** @type {readonly import('./rig.js').PoseDef[]} */
export const POSES = freeze([
  {
    id: 'the-hundred', dur: 1000, focus: ['waist', 'chest'],
    props: [{ type: 'floor' }, { type: 'mat', x0: -58, x1: 44, h: MAT }],
    base: { ...CURL, hands: 'flat', knee: 0, abs: { thigh: 42, shin: 42, hand: -6 } },
    keys: [[0, HU_LOW], [0.5, HU_HIGH]],
  },
  {
    id: 'roll-up', dur: 6000, focus: ['waist', 'chest'],
    props: [{ type: 'floor' }, { type: 'mat', x0: -76, x1: 58, h: MAT }],
    base: { pin: ['pelvisC', 0, MAT + 7.3], knee: 0, ankle: 0, abs: { thigh: -1.5, shin: -1.5 } },
    keys: [[0, RU_FLAT], [0.06, RU_FLAT], [0.24, RU_HALF], [0.42, RU_FOLD], [0.52, RU_FOLD], [0.76, RU_HALF]],
  },
  {
    id: 'single-leg-stretch', dur: 3000, focus: ['waist', 'thighF'],
    props: [{ type: 'floor' }, { type: 'mat', x0: -58, x1: 44, h: MAT }],
    base: { ...CURL, hipN: 115, kneeN: 105, ankle: 10, ik: { arm: [-1, 21] } },
    keys: [[0, SL_IN], [0.06, SL_IN], [0.36, SL_OUT], [0.44, SL_OUT]],
  },
  {
    id: 'double-leg-stretch', dur: 3000, focus: ['waist', 'thigh'],
    props: [{ type: 'floor' }, { type: 'mat', x0: -70, x1: 46, h: MAT }],
    base: { ...CURL, ankle: 10 },
    keys: [[0, DL_IN], [0.06, DL_IN], [0.36, DL_OUT], [0.44, DL_OUT]],
  },
  {
    id: 'teaser', focus: ['waist', 'thigh'],
    props: [{ type: 'floor' }, { type: 'mat', x0: -40, x1: 50, h: MAT }],
    keys: [[0, { pin: ['pelvisC', 0, MAT + 7.3], trunk: 118, spine: 8, neck: 0, knee: 0, ankle: 0,
      abs: { thigh: 52, shin: 52, uarm: 46, farm: 46 } }]],
  },
  {
    id: 'swimming', dur: 1000, focus: ['chest', 'pelvis'],
    order: ['back', 'farArm', 'farLeg', 'torso', 'nearLeg', 'mid', 'nearArm', 'head', 'front'],
    props: [{ type: 'floor' }, { type: 'mat', x0: -56, x1: 66, h: MAT }],
    base: { trunk: 7.5, pin: ['pelvisC', 0, MAT + 7.3], hands: 'flat', spine: -16, neck: 6, knee: 0,
      abs: { hand: 6, foot: 192 } },
    keys: [[0, SW_A], [0.5, SW_B]],
  },
  {
    id: 'side-lying-leg-lift', view: 'front', dur: 3000, focus: ['thighN', 'pelvis'],
    props: [{ type: 'floor' }, { type: 'mat', x0: -56, x1: 52, h: MAT }],
    base: { trunk: 0, pin: ['hipF', 0, MAT + 8.9], hipF: 0, kneeN: 0, kneeF: 0, neck: 0, hands: 'flat',
      abs: { foot: 180, uarmF: 0, farmF: 0, handF: 0, uarmN: 178, farmN: 178 } },
    keys: [[0, SLL_DOWN], [0.06, SLL_DOWN], [0.36, SLL_UP], [0.44, SLL_UP]],
  },
  {
    id: 'spine-stretch-forward', focus: ['waist', 'chest'],
    props: [{ type: 'floor' }, { type: 'mat', x0: -30, x1: 60, h: MAT }],
    keys: [[0, { pin: ['pelvisC', 0, MAT + 7.3], trunk: 74, spine: 36, neck: 26, ankle: 0,
      abs: { thigh: -2.6, shin: -2.6, uarm: -4, farm: -4 } }]],
  },
]);

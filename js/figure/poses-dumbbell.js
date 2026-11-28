// Pose definitions (2.1 H4; ARCHITECTURE §10 D37, PLAN §1.2, §8.4): the dumbbell figures — dumbbell floor press,
// standing dumbbell shoulder press, dumbbell biceps curl. Each entry is a PoseDef of js/figure/rig.js, the frozen
// format (figure id = exercise id): no copy (names and tips are ex.<id>.* keys) and no form checks (they live in
// tests/figure-checks-dumbbell.mjs). js/figure/poses.js registers them; the frozen list is tests/exercises-2-1.mjs.
// Side views, a dumbbell in each fist: the presses' drawn side-on (the handle across the fist: a neutral grip, palms
// facing), the curl's end-on (grip 'end', 2.1 polish: palms up, the handle points at the viewer, so each hand shows
// a plate's disc). u = 0 starts the held start pose, the end pose is held at 0.36–0.44: up in 0.3 of the loop, down in
// 0.56 (≈ 1 s and 2 s at the reference tempo, 2 s down and 1 s up). The presses keep the far arm right behind the near
// one (farArm 0, 0), so its dumbbell would sit exactly behind the near one and is left out: two vertical forearms side
// by side would draw four plates in a row. The curl shows both dumbbells (the far arm keeps the rig's usual shift): the
// near plate over the near hand, the far one over the far hand and under the far leg and the body (its own layer).

import { ankleFromHeel } from './rig.js';

const MAT = 1.6;
const STAND = { x: 1.4, y: 51.5, trunk: 90, ik: { leg: ankleFromHeel(0, 0) } }; // standing tall on flat feet
// The presses turn the upper arm through the shoulder, the forearm kept vertical (its tilt undone: fwd.el = −fwd.sh).
// On the floor the arm turns in one plane, 46° out from the body's line (the elbows about 45° out), the in-between key
// half way up. Standing, the press starts as a neutral grip does: the elbows in front, 25° out, 45° below the
// shoulders, the dumbbells in front of the shoulders at chin height, clear of the face (elbows out at the sides would
// put the near dumbbell over the face in a side view); the elbows open to 55° out as they pass the shoulders and come
// in overhead, so the dumbbells travel up and a little back instead of swinging forward. Keys spaced by the arm's
// elevation (−45°, 0°, 45°, 88°): an even pace.
const arm = (uarm, sh, farm) => ({ abs: farm === undefined ? { uarm } : { uarm, farm }, fwd: { sh, el: -sh } });
const FP_MID = arm(50.6, 33.1), FP_TOP = arm(90, 0);
const SP_LOW = arm(0, 55), SP_HIGH = arm(60.2, 35.4), SP_TOP = arm(88, 0, 91);

const freeze = (o) => {
  for (const v of Object.values(o)) if (v && typeof v === 'object') freeze(v);
  return Object.freeze(o);
};

/** @type {readonly import('./rig.js').PoseDef[]} */
export const POSES = freeze([
  // Lying on the back on a mat, knees bent, feet flat, the head resting. Start at the bottom: the upper arms on the
  // floor about 45° out from the body (tilted toward the viewer, so foreshortened), the forearms vertical, the
  // dumbbells over the chest; pressed up to straight arms over the shoulders, the wrists over the elbows all the way.
  {
    id: 'dumbbell-floor-press', dur: 3000, focus: ['chest'], farArm: [0, 0],
    props: [{ type: 'floor' }, { type: 'mat', x0: -58, x1: 38, h: MAT }, { type: 'dumbbell', hand: 'fistN', z: 'mid' }],
    base: { trunk: 185, pin: ['chestLow', -30, MAT], headRest: MAT, abs: { foot: 0, uarm: -13.3, farm: 90 },
      fwd: { sh: 45, el: -45 }, ik: { leg: ankleFromHeel(22, MAT) } },
    keys: [[0, {}], [0.06, {}], [0.21, FP_MID], [0.36, FP_TOP], [0.44, FP_TOP], [0.72, FP_MID]],
  },
  // Standing tall, glutes tight, ribs down: the dumbbells at the shoulders, in front of them at chin height (the
  // elbows below and in front, the forearms vertical), pressed up until the arms are straight overhead, by the ears;
  // the trunk upright and still.
  {
    id: 'standing-dumbbell-press', dur: 3000, focus: ['uarm'], farArm: [0, 0], mass: { dumbbells: 0.16 },
    props: [{ type: 'floor' }, { type: 'shadow', at: 5 }, { type: 'dumbbell', hand: 'fistN', z: 'mid' }],
    base: { ...STAND, abs: { foot: 0, uarm: -47.8, farm: 90 }, fwd: { sh: 17.4, el: -17.4 } },
    keys: [[0, {}], [0.06, {}], [0.162, SP_LOW], [0.263, SP_HIGH], [0.36, SP_TOP], [0.44, SP_TOP], [0.621, SP_HIGH],
      [0.81, SP_LOW]],
  },
  // Standing tall, the upper arms still at the sides of the waist; only the elbows bend, from the arms long by the
  // thighs to the dumbbells at the shoulders, the wrists straight, palms up (the plates seen end-on); lowered in about
  // twice the time.
  {
    id: 'bicep-curl', dur: 3000, focus: ['uarm'], mass: { dumbbells: 0.16 },
    order: ['back', 'farArm', 'farPlate', 'farLeg', 'torso', 'head', 'nearLeg', 'mid', 'nearArm', 'front'],
    props: [{ type: 'floor' }, { type: 'shadow', at: 5 },
      { type: 'dumbbell', hand: 'fistF', far: true, grip: 'end', z: 'farPlate' },
      { type: 'dumbbell', hand: 'fistN', grip: 'end', z: 'front' }],
    base: { ...STAND, el: 8, abs: { foot: 0, uarm: -88 } },
    keys: [[0, {}], [0.06, {}], [0.36, { el: 138 }], [0.44, { el: 138 }]],
  },
]);

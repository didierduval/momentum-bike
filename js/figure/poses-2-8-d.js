// Pose definitions (2.8.1, group D; ARCHITECTURE §10 D37, PLAN §1.6 item 22, §8.4 #49–#52): donkey kick, band lat
// pulldown (front view), Pallof press (front view), dumbbell split squat. Each entry is a PoseDef of js/figure/rig.js,
// the frozen format (figure id = exercise id): no copy and no form checks (they live in tests/figure-checks-2-8.mjs).
// js/figure/poses.js registers them. u = 0 starts the held start pose; the player re-times a loop to the exercise's
// tempo (tests/figure-checks-2-8.mjs LOOP) and adds the tempo's hold at the end pose.
//   donkey-kick          2.0's bird dog start on all fours (hands under the shoulders, knees under the hips); the near
//                        knee stays bent at 90° and the near thigh lifts back to level with the back, the sole facing
//                        the ceiling; the trunk and the hips still. The near leg works (DRAWN_SIDES 'R').
//   banded-lat-pulldown  front view, a band tied high above the head (a door's top): from the hands up in a V, the
//                        elbows pull down and out to the sides until the hands are at the shoulders, forearms upright.
//   banded-pallof-press  front view, a band tied to the figure's right at chest height (a post on the image's left);
//                        from the hands at the chest, just apart, the arms press straight out toward the viewer (the
//                        hands meeting in the middle), hold, and come back; the trunk never turns. The band pulls from
//                        the right (DRAWN_SIDES 'R'); the player mirrors it.
//   split-squat          side view, a dumbbell in each hand at the sides (the far one hidden behind the near one,
//                        and left out: it would cost the frame's path budget); a split stance that never moves (the near
//                        foot flat in front, the far one on its toes behind): the hips go straight down until the back
//                        knee is just above the floor, the front shin near upright, the trunk tall. The front (near)
//                        leg works (DRAWN_SIDES 'R').

import { ankleFromHeel } from './rig.js';

const MAT = 1.6;

const freeze = (o) => {
  for (const v of Object.values(o)) if (v && typeof v === 'object') freeze(v);
  return Object.freeze(o);
};

// the kick: kneeling (bird dog's), the near thigh lifted back level
const DK_DOWN = { abs: { thighN: -90, shinN: 183.1, footN: 198 } };
const DK_UP = { abs: { thighN: -185, shinN: 88.1, footN: 178 } };
// the pulldown: arms up in a V, elbows down at the sides
const LP_UP = { abs: { uarmN: 115, farmN: 115, uarmF: 65, farmF: 65 } };
const LP_HALF = { abs: { uarmN: 160, farmN: 120, uarmF: 20, farmF: 60 } };
const LP_DOWN = { abs: { uarmN: 210, farmN: 90, uarmF: -30, farmF: 90 } };
// the Pallof press: hands at the chest, arms pressed out toward the viewer (both hands at the middle)
const PP_IN = { abs: { uarmN: -94.9, farmN: 44.6, uarmF: -85.1, farmF: 135.4 }, fwd: { sh: 0, el: 39 } };
const PP_OUT = { abs: { uarmN: -30, farmN: -30, uarmF: -150, farmF: 210 }, fwd: { sh: 69.9, el: 0 } };
// the split squat: tall, the bottom
const SS_TOP = { x: -21, y: 45, trunk: 88 }, SS_LOW = { x: -22.4, y: 30.5, trunk: 86 };

/** @type {readonly import('./rig.js').PoseDef[]} */
export const POSES = freeze([
  {
    id: 'donkey-kick', dur: 3000, focus: ['pelvis', 'thighN'],
    props: [{ type: 'floor' }, { type: 'mat', x0: -50, x1: 50, h: MAT }],
    base: { x: 0, y: MAT + 28.2, trunk: 12.32, neck: 8, hands: 'flat',
      abs: { uarm: -90, farm: -90, hand: -4.53, thighF: -90, shinF: 183.1, footF: 198 } },
    keys: [[0, DK_DOWN], [0.06, DK_DOWN], [0.36, DK_UP], [0.44, DK_UP]],
  },
  {
    id: 'banded-lat-pulldown', view: 'front', dur: 3000, focus: ['uarm'],
    props: [{ type: 'floor' }, { type: 'shadow', at: 0, rx: 16 }, { type: 'post', x: 0, y: 118, z: 'back' },
      { type: 'band', from: [0, 118], to: 'fistN', rest: 22, z: 'back' },
      { type: 'band', from: [0, 118], to: 'fistF', rest: 22, z: 'back' }],
    base: { y: 51.48, hip: 4, abs: { foot: 0 } },
    keys: [[0, LP_UP], [0.06, LP_UP], [0.2, LP_HALF], [0.36, LP_DOWN], [0.44, LP_DOWN], [0.72, LP_HALF]],
  },
  {
    id: 'banded-pallof-press', view: 'front', dur: 3000, focus: ['chest'],
    props: [{ type: 'floor' }, { type: 'shadow', at: 0, rx: 16 }, { type: 'post', x: -62, y: 74 },
      { type: 'band', from: [-59.5, 74], to: 'fistN', rest: 50, z: 'front' }],
    base: { y: 51.33, hip: 6, abs: { foot: 0 } },
    keys: [[0, PP_IN], [0.06, PP_IN], [0.36, PP_OUT], [0.44, PP_OUT]],
  },
  {
    id: 'split-squat', dur: 3000, focus: ['thighN', 'pelvis'],
    props: [{ type: 'floor' }, { type: 'shadow', at: -20, rx: 30 }, { type: 'dumbbell', hand: 'fistN', z: 'mid' }],
    base: { ik: { legN: ankleFromHeel(0, 0), legF: [-45.5, 11.37] }, abs: { footN: 0, footF: -70, uarm: -90, farm: -90 } },
    keys: [[0, SS_TOP], [0.06, SS_TOP], [0.36, SS_LOW], [0.44, SS_LOW]],
    mass: { dumbbells: 0.2 },
  },
]);

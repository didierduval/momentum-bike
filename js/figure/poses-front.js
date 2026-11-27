// Pose definitions (2.0 H6, wave 2; ARCHITECTURE §10 D37, PLAN §1.1, §8.4): the front view and the new props — jumping
// jack, side plank (a hold), band pull-apart, chair dip, wall sit (a hold). Each entry is a PoseDef of
// js/figure/rig.js, the frozen format: no copy (names and tips are ex.<id>.* keys) and no form checks (they live in
// tests/figure-checks-front.mjs). js/figure/poses.js registers them. Figure ids and views are the catalogue's.
// Moving figures: u = 0 starts the held start pose and the end pose is held mid-loop; the keys pause at most 0.16 of
// the loop at either end (the player re-times a loop to the tempo and adds the tempo's hold at the end pose).
//   jumping-jack     front view, about 1 Hz: lands on the balls of the feet, heels up and knees soft (bent toward the
//                    viewer), feet together and arms down at u 0, feet wide and hands overhead at u 0.5 (elbows soft,
//                    the upper arms clear of the head); in the air between (3 units up mid-jump). Arms and legs
//                    keyed in step: at every key the hip angle and the elbow are the same affine function of the
//                    shoulder angle, which the rig's monotone cubic preserves at every phase.
//   side-plank       front view, a hold on the left forearm (F, the elbow under the shoulder, the forearm toward the
//                    viewer), feet stacked; ankles, hips, shoulders and head in one straight line; the top arm up.
//   band-pull-apart  front view: straight arms at shoulder height (fists 3 below the shoulder joints at every phase)
//                    swing from forward (tilted 70° toward the viewer, so they show short) out to the sides until
//                    the band lies across the chest (5° in front of the shoulder line, at the arms' full span: the
//                    squeezed shoulder blades take them there); out in 0.3 of the loop, back in 0.56. No focus: the
//                    band is the only gradient.
//   bench-dip        side view, chair behind: hands on the seat's front edge, fingers over it; the trunk upright and
//                    close to the edge goes down until the elbows reach 90° (pointing back, below the shoulders),
//                    feet planted; down in 0.54 of the loop, up in 0.28. The far arm is drawn behind the near one.
//   wall-sit         side view, a hold: pelvis, upper back and head against the wall, thighs level, knees at 90°
//                    over the ankles, arms hanging.

import { ankleFromHeel } from './rig.js';

const freeze = (o) => {
  for (const v of Object.values(o)) if (v && typeof v === 'object') freeze(v);
  return Object.freeze(o);
};

const JJ_TOGETHER = { y: 53.41, hip: -1.5, knee: 0, sh: 10, el: 8, abs: { foot: -18 }, fwd: { hip: 12, knee: 24 } };
const JJ_AIR = { y: 59.27, hip: 8.25, knee: 0, sh: 88.5, el: 22, abs: { foot: -35 }, fwd: { hip: 0, knee: 0 } };
const JJ_WIDE = { y: 51.67, hip: 18, knee: 5, sh: 167, el: 36, abs: { foot: -18 }, fwd: { hip: 12, knee: 24 } };
const PA_FORWARD = { sh: 75.22, fwd: { sh: 70 } }, PA_HALF = { sh: 83.81, fwd: { sh: 36 } };
const PA_OPEN = { sh: 84.97, fwd: { sh: 5 } };
const DIP_TOP = { x: 6.6, y: 26.3 }, DIP_LOW = { x: 4.3, y: 17 };

/** @type {readonly import('./rig.js').PoseDef[]} */
export const POSES = freeze([
  {
    id: 'jumping-jack', view: 'front', dur: 1000, focus: ['uarm', 'thigh'],
    props: [{ type: 'floor' }, { type: 'shadow', at: 0, rx: 16 }],
    keys: [[0, JJ_TOGETHER], [0.08, JJ_TOGETHER], [0.25, JJ_AIR], [0.42, JJ_WIDE], [0.58, JJ_WIDE], [0.75, JJ_AIR],
      [0.92, JJ_TOGETHER]],
  },
  {
    id: 'side-plank', view: 'front', focus: ['pelvis', 'chest'],
    props: [{ type: 'floor' }, { type: 'mat', x0: -92, x1: 16, h: 1.6 }],
    keys: [[0, { trunk: 16.6, pin: ['elbowF', 0, 4.7], hip: -2,
      abs: { foot: 0, uarmF: -90, farmF: 3, uarmN: 90, farmN: 90 }, fwd: { elF: 75 } }]],
  },
  {
    id: 'band-pull-apart', view: 'front', dur: 3000, focus: [],
    props: [{ type: 'floor' }, { type: 'shadow', at: 0, rx: 16 },
      { type: 'band', from: 'fistN', to: 'fistF', rest: 39, z: 'front' }],
    base: { y: 51.48, hip: 4, el: 0, abs: { foot: 0 } },
    keys: [[0, PA_FORWARD], [0.06, PA_FORWARD], [0.2, PA_HALF], [0.36, PA_OPEN], [0.44, PA_OPEN], [0.72, PA_HALF]],
  },
  {
    id: 'bench-dip', dur: 3000, focus: ['uarm'], farArm: [0, 0],
    props: [{ type: 'floor' }, { type: 'shadow', at: 41.5, rx: 10 }, { type: 'chair', x: -6 }],
    base: { trunk: 90, hands: 'flat', abs: { foot: 0, hand: -60 }, ik: { arm: [-7.5, 27.6], leg: ankleFromHeel(36.5, 0) } },
    keys: [[0, DIP_TOP], [0.08, DIP_TOP], [0.62, DIP_LOW], [0.72, DIP_LOW]],
  },
  {
    id: 'wall-sit', focus: ['thigh'],
    props: [{ type: 'floor' }, { type: 'shadow', at: 5, rx: 12 }, { type: 'wall', x: -31, side: -1 }],
    keys: [[0, { pin: ['heelN', 0, 0], trunk: 94, hip: 86, knee: 90, neck: 8, sh: 8, el: 10, abs: { foot: 0 } }]],
  },
]);

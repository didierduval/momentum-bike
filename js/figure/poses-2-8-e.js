// Pose definitions (2.8.1, group E; ARCHITECTURE §10 D37, PLAN §1.6 item 22, §8.4 #53–#55): single-leg Romanian
// deadlift, lateral raise (front view), overhead triceps extension. Each entry is a PoseDef of js/figure/rig.js, the
// frozen format (figure id = exercise id): no copy and no form checks (they live in tests/figure-checks-2-8.mjs).
// js/figure/poses.js registers them. u = 0 starts the held start pose; the player re-times a loop to the exercise's
// tempo (tests/figure-checks-2-8.mjs LOOP) and adds the tempo's hold at the end pose.
//   single-leg-romanian-deadlift  side view, standing on the near leg (heel pinned, IK, the knee soft), a dumbbell in
//                                 the near hand, the far foot just off the floor behind; the hips hinge until the
//                                 trunk is near level while the far leg, straight, rises behind in one line with it,
//                                 the arms hanging. The standing (near) leg works (DRAWN_SIDES 'R').
//   lateral-raise                 front view, a dumbbell in each hand seen end-on (palms down); the straight arms
//                                 (elbows soft) rise out to the sides to shoulder height, then lower slowly.
//   dumbbell-overhead-tricep-extension  side view, standing, one dumbbell held overhead in both hands; the upper arms
//                                 stay up by the ears and only the elbows bend, the dumbbell going down behind the
//                                 head, then the arms straighten.

import { ankleFromHeel } from './rig.js';

const freeze = (o) => {
  for (const v of Object.values(o)) if (v && typeof v === 'object') freeze(v);
  return Object.freeze(o);
};

// the one-leg hinge: tall (the far foot hovering behind), the hinge (the far leg in line with the trunk)
const SR_TOP = { x: 1.4, y: 51.3, trunk: 90, hipF: -6, kneeF: 35 };
const SR_LOW = { x: -4, y: 50, trunk: 8, hipF: 0, kneeF: 0 };
// the raise: arms down, out at shoulder height
const LR_DOWN = { sh: 10, el: 8 }, LR_UP = { sh: 86, el: 12 };
// the overhead extension: arms straight up, the dumbbell behind the head
const OT_UP = { abs: { farm: 89 } }, OT_DOWN = { abs: { farm: 226 } };

/** @type {readonly import('./rig.js').PoseDef[]} */
export const POSES = freeze([
  {
    id: 'single-leg-romanian-deadlift', dur: 3000, focus: ['pelvis', 'thighN'],
    props: [{ type: 'floor' }, { type: 'shadow', at: 5, rx: 12 }, { type: 'dumbbell', hand: 'fistN', z: 'mid' }],
    base: { ik: { legN: ankleFromHeel(0, 0) }, neck: 0, abs: { footN: 0, uarm: -90, farm: -90 } },
    keys: [[0, SR_TOP], [0.06, SR_TOP], [0.36, SR_LOW], [0.44, SR_LOW]],
    mass: { dumbbells: 0.1 },
  },
  {
    id: 'lateral-raise', view: 'front', dur: 3000, focus: ['uarm'],
    props: [{ type: 'floor' }, { type: 'shadow', at: 0, rx: 16 }, { type: 'dumbbell', hand: 'fistN', grip: 'end', z: 'front' },
      { type: 'dumbbell', hand: 'fistF', grip: 'end', z: 'front' }],
    base: { y: 51.48, hip: 4, abs: { foot: 0 } },
    keys: [[0, LR_DOWN], [0.06, LR_DOWN], [0.36, LR_UP], [0.44, LR_UP]],
  },
  {
    id: 'dumbbell-overhead-tricep-extension', dur: 3000, focus: ['uarm'], farArm: [0, 0],
    props: [{ type: 'floor' }, { type: 'shadow', at: 5 }, { type: 'dumbbell', hand: 'fistN', z: 'front' }],
    base: { x: 1.4, y: 51.5, trunk: 90, ik: { leg: ankleFromHeel(0, 0) }, abs: { foot: 0, uarm: 89 } },
    keys: [[0, OT_UP], [0.06, OT_UP], [0.36, OT_DOWN], [0.44, OT_DOWN]],
    mass: { dumbbells: 0.12 },
  },
]);

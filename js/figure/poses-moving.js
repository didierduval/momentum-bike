// Pose definitions (2.0 H2; ARCHITECTURE §10 D37, PLAN §1.1, §8.4): the moving figures — mountain climber, knee
// push-up, reverse lunge, high knees. Each entry is a PoseDef of js/figure/rig.js, the frozen format: no copy (names
// and tips are ex.<id>.* keys) and no form checks (they live in tests/figure-checks-moving.mjs). js/figure/poses.js
// registers them. Side views with the prototype's props; u = 0 is the start pose and u = 0.5 the end pose (the other
// side's knee for the two alternating cardio moves, which loop at about 1 Hz).
//   mountain-climber  high plank, the shoulders pinned over the flat hands (IK); the knees drive in turn under the chest
//                     (u 0 near, 0.5 far, each held 0.08 with the back toes planted on the mat); the legs cross under
//                     the hips at u 0.26 / 0.76, thighs vertical, where the hips rise 3.5 so the knees pass 1.5 above
//                     the mat (a knee on it would read as kneeling on all fours); a 3° pike at most.
//   knee-push-up      the near knee pinned on the mat, one straight line from the knees to the head turning about it,
//                     shins up at 45°; flat hands (IK) under the shoulders at the top, beside the rib cage at the bottom.
//   reverse-lunge     the near (front) foot flat and fixed (IK); the far leg steps back with a slight lean, lands on its
//                     toes at u 0.3 and stays planted to u 0.8; the bottom (u 0.5–0.6): front shin vertical, back knee
//                     under the hip just above the floor, torso tall; arms hang. The player mirrors it for the other side.
//   high-knees        running on the spot on the balls of the feet (IK to fixed stance spots): each knee rises to hip
//                     height in turn (u 0 near, 0.5 far) with the opposite arm forward; the hips bob 1.2.

/** Deep freeze: a pose file's definitions are read-only data. */
function freeze(o) {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    for (const v of Object.values(o)) freeze(v);
    Object.freeze(o);
  }
  return o;
}

/** @type {readonly import('./rig.js').PoseDef[]} */
export const POSES = freeze([
  {
    id: 'mountain-climber', dur: 1000, focus: ['thigh', 'pelvis'],
    props: [{ type: 'floor' }, { type: 'mat', x0: -62, x1: 34, h: 1.6 }],
    base: { pin: ['sho', 20, 36.04], trunk: 15.92, hip: 3, hands: 'flat', abs: { hand: 0, foot: -55 }, ik: { arm: [18, 4.2] } },
    keys: [
      [0, { hipN: 133, kneeN: 145, abs: { footN: -100 } }],
      [0.08, { hipN: 133, kneeN: 145, abs: { footN: -100 } }],
      [0.26, { trunk: 9.1, hip: 80.9, kneeN: 110, kneeF: 125, abs: { footN: -140, footF: -155 } }],
      [0.4, { trunk: 14.8, hipN: 0, kneeN: 25, hipF: 122, kneeF: 141, abs: { footN: -95, footF: -110 } }],
      [0.5, { hipF: 133, kneeF: 145, abs: { footF: -100 } }],
      [0.58, { hipF: 133, kneeF: 145, abs: { footF: -100 } }],
      [0.76, { trunk: 9.1, hip: 80.9, kneeF: 110, kneeN: 125, abs: { footF: -140, footN: -155 } }],
      [0.9, { trunk: 14.8, hipF: 0, kneeF: 25, hipN: 122, kneeN: 141, abs: { footF: -95, footN: -110 } }],
    ],
  },
  {
    id: 'knee-push-up', dur: 3200, focus: ['uarm', 'chest'],
    props: [{ type: 'floor' }, { type: 'mat', x0: -30, x1: 66, h: 1.6 }],
    base: { hands: 'flat', abs: { shin: 135, foot: 190, hand: 0 }, pin: ['kneeN', 0, 5.8], ik: { arm: [43, 4.2] } },
    keys: [[0, { trunk: 34 }], [0.12, { trunk: 34 }], [0.5, { trunk: 11.4 }], [0.6, { trunk: 11.4 }]],
  },
  {
    id: 'reverse-lunge', dur: 3600, focus: ['thighN', 'pelvis'],
    props: [{ type: 'floor' }, { type: 'shadow', at: 5, rx: 12 }, { type: 'shadow', at: 'toeCF', rx: 8 }],
    base: { x: 1.4, y: 51.55, trunk: 90, sh: 5, el: 14, ik: { leg: [1.4, 3.6] }, abs: { foot: 0 } },
    keys: [
      [0, {}],
      [0.08, {}],
      [0.2, { x: 1.2, y: 47, trunk: 76, ik: { legF: [-20, 13] }, abs: { footF: -35 } }],
      [0.3, { x: -8, y: 38, trunk: 76, ik: { legF: [-45.5, 11.37] }, abs: { footF: -70 } }],
      [0.5, { x: -22.4, y: 30.5, trunk: 86, ik: { legF: [-45.5, 11.37] }, abs: { footF: -70 } }],
      [0.6, { x: -22.4, y: 30.5, trunk: 86, ik: { legF: [-45.5, 11.37] }, abs: { footF: -70 } }],
      [0.8, { x: -8, y: 38, trunk: 76, ik: { legF: [-45.5, 11.37] }, abs: { footF: -70 } }],
      [0.9, { x: 1.2, y: 47, trunk: 76, ik: { legF: [-20, 13] }, abs: { footF: -35 } }],
    ],
  },
  {
    id: 'high-knees', dur: 1000, focus: ['thigh'],
    props: [{ type: 'floor' }, { type: 'shadow', at: 3, rx: 13 }],
    base: { x: 0, y: 53.3, trunk: 87, sh: -5, el: 70, ik: { leg: [-3.37, 6.77] }, abs: { foot: -20 } },
    keys: [
      [0, { y: 54.5, ik: { legN: [19.82, 30.03] }, abs: { footN: -15 }, shN: -50, elN: 60, shF: 40, elF: 80 }],
      [0.25, {}],
      [0.5, { y: 54.5, ik: { legF: [19.82, 30.03] }, abs: { footF: -15 }, shF: -50, elF: 60, shN: 40, elN: 80 }],
      [0.75, {}],
    ],
  },
]);

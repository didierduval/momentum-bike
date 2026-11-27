// Pose definitions (2.0 F4; ARCHITECTURE §10 D37, PLAN §1.1, §8.4): the figures prototyped in figure-proto/ —
// squat, push-up, glute bridge, band row, kettlebell swing (its two-handed dumbbell row is not the catalogue's one-arm
// row and is dropped). Each entry is a PoseDef of js/figure/rig.js, the frozen format: no copy (names and tips are
// ex.<id>.* keys) and no form checks (they live in tests/figure-checks.mjs). js/figure/poses.js registers them.
// Figure ids are the catalogue's exercise ids. Changes from the prototype: the glute bridge lifts its hips higher
// (8.3 units instead of 6.9: heels nearer the glutes, shoulders-hips-knees in one line at the top) in a tighter view
// box, and the kettlebell swing starts from the backswing hinge (key 0 is the start pose a rest shows).

import { ankleFromHeel } from './rig.js';

const MAT = 1.6;

/** @type {readonly import('./rig.js').PoseDef[]} */
export const POSES = Object.freeze([
  // Heels pinned (feet flat, IK legs); the hips travel down and back, the torso leans to about parallel with the
  // shins, the arms rise forward as a counterweight. Bottom: thighs parallel, knees just over the toes.
  Object.freeze({
    id: 'bodyweight-squat', dur: 3600, focus: ['thigh', 'pelvis'],
    props: [{ type: 'floor' }, { type: 'shadow', at: 5 }],
    base: { ik: { leg: ankleFromHeel(0, 0) }, abs: { foot: 0, uarm: -86, farm: -84 }, neck: 0 },
    keys: [
      [0.00, { x: 1.4, y: 51.55, trunk: 90 }],
      [0.10, { x: 1.4, y: 51.55, trunk: 90 }],
      [0.48, { x: -10.6, y: 23.6, trunk: 50, neck: -14, abs: { uarmN: 0, farmN: 3, uarmF: -7, farmF: -4 } }],
      [0.60, { x: -10.6, y: 23.6, trunk: 50, neck: -14, abs: { uarmN: 0, farmN: 3, uarmF: -7, farmF: -4 } }],
    ],
  }),
  // Toes tucked and pinned on the mat, the body a rigid line from heels to head turning about the ankle; hands flat
  // a little behind the shoulders (IK), so the forearms stand near vertical at the bottom: chest a fist above the mat.
  Object.freeze({
    id: 'push-up', dur: 3200, focus: ['uarm', 'chest'],
    props: [{ type: 'floor' }, { type: 'mat', x0: -64, x1: 50, h: MAT }],
    base: { hip: 0, knee: 0, hands: 'flat', abs: { foot: -48, hand: 0 }, pin: ['toeCN', -46, 3.3], ik: { arm: [16.4, 4.2] } },
    keys: [
      [0.00, { trunk: 17.7 }],
      [0.12, { trunk: 17.7 }],
      [0.50, { trunk: 3.6 }],
      [0.60, { trunk: 3.6 }],
    ],
  }),
  // Lying on the back, head left: the rib cage rolls on the mat (pin chestLow), the head rests on it, heels fixed
  // near the glutes (IK legs, feet flat), arms long on the mat, palms down. Bottom: the glutes on the mat. Top:
  // shoulders, hips and knees in one line, knees about 95°, the hips 8 units up (the view box is cropped to the body
  // so the lift reads at a glance).
  Object.freeze({
    id: 'glute-bridge', dur: 3600, focus: ['pelvis', 'thigh'], box: [-60, -7, 100, 75],
    props: [{ type: 'floor' }, { type: 'mat', x0: -57, x1: 37, h: MAT }],
    base: { pin: ['chestLow', -30, MAT], headRest: MAT, hands: 'flat', abs: { foot: 0, hand: 0, uarm: -9.6, farm: -2 },
      ik: { leg: ankleFromHeel(20, MAT) } },
    keys: [
      [0.00, { trunk: 184.5 }],
      [0.08, { trunk: 184.5 }],
      [0.42, { trunk: 205, abs: { uarm: -2.6 } }],
      [0.62, { trunk: 205, abs: { uarm: -2.6 } }],
    ],
  }),
  // Standing band row: the band tied to a door post in front at lower-chest height; soft knees, tall torso; the
  // hands travel straight back to the ribs while the elbows drive behind the body (IK arms), then return under
  // control. The band stays taut and thins as it stretches. The far arm sits a little higher, so both arms read.
  Object.freeze({
    id: 'banded-row', dur: 3200, focus: [], farArm: [3.5, 3.6],
    props: [{ type: 'floor' }, { type: 'shadow', at: 5 },
      { type: 'band', from: [73.5, 75], to: 'fistF', rest: 36, far: true, z: 'back' },
      { type: 'post', x: 76, y: 75 },
      { type: 'band', from: [73.5, 75], to: 'fistN', rest: 36, z: 'mid' }],
    base: { pin: ['heelN', 0, 0], trunk: 90, hip: 6, knee: 10, abs: { foot: 0 }, ik: { arm: [32.0, 76.0] } },
    keys: [
      [0.00, { ik: { arm: [32.0, 76.0] } }],
      [0.08, { ik: { arm: [32.0, 76.0] } }],
      [0.42, { ik: { arm: [4.8, 72] } }],
      [0.56, { ik: { arm: [4.8, 72] } }],
    ],
  }),
  // Kettlebell swing (Russian, to chest height): a hinge, not a squat — shins near vertical, knees soft, hips back,
  // back flat; the bell passes high between the legs (drawn behind the near leg), then the hips snap through and
  // the bell floats to chest height on straight arms. Pendulum timing: keys at the two extremes and the two passes.
  // Key 0 is the backswing hinge (the start pose), the top is at 0.5.
  Object.freeze({
    id: 'kettlebell-swing', dur: 2200, focus: [], farArm: [0, 0], // both hands on one handle
    order: ['back', 'farLeg', 'farArm', 'torso', 'head', 'mid', 'nearArm', 'nearLeg', 'front'],
    props: [{ type: 'floor' }, { type: 'shadow', at: 5 }, { type: 'kettlebell', hand: 'fistN', z: 'mid' }],
    base: { ik: { leg: ankleFromHeel(0, 0) }, abs: { foot: 0, uarm: -10, farm: -8 } },
    keys: [
      [0.00, { x: -7.4, y: 49.9, trunk: 36, abs: { uarm: -132, farm: -134 } }],
      [0.25, { x: 1.2, y: 51.5, trunk: 88, abs: { uarm: -74, farm: -74 } }],
      [0.50, { x: 1.4, y: 51.55, trunk: 90 }],
      [0.75, { x: 0.9, y: 51.4, trunk: 85, abs: { uarm: -74, farm: -74 } }],
    ],
    mass: { kettlebell: 0.21 },
  }),
]);

// Form checks for the figures of 2.12 and 2.13 (stretches, yoga, Pilates): js/figure/poses-2-12-*.js, in the shared harness's
// vocabulary (tests/figure-checks.mjs checkFigure: floorY, ground, fixed, balance, spine, ranges, measures and phase
// blocks), run by tests/figure.test.mjs with every other figure. Most are holds — one key, the figure stays still —
// so a phase block at 0 checks the pose. Ranges past the view's defaults are a figure's own: a leg turned out toward
// the viewer (figure-four, spinal twist) reads joint angles in the picture, and kneeling folds the knee past 150°.
// Two more rules, as node:test cases registered on import (as tests/figure-checks-2-8.mjs):
//   loop    each figure against its exercise's tempo: a hold shows [0, 3, 0] and is still; a moving one LOOP's seconds.
//   sides   an each-side exercise's figure works the side js/ui/strength-live.js DRAWN_SIDES names (the near limbs
//           are the figure's right): WORKING reads it from the drawing.
// Alone: node --test tests/figure-checks-2-12.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keyPhases, util } from '../js/figure/rig.js';
import { figureById } from '../js/figure/poses.js';
import { CATALOGUE, exerciseById } from '../js/core/exercises.js';
import { DRAWN_SIDES } from '../js/ui/strength-live.js';

const { dist } = util;
const MAT = 1.6;
/** The sole's lowest point above a surface: the heel circle (radius 2.6) under the heel point's ankle. */
const heelGap = (s, k, floor) => s.P[`heelC${k}`][1] - 2.6 - floor;

/** The figures of 2.12 and their checks (figure id = exercise id). */
export const CHECKS = Object.freeze({
  // ── 2.12.0 group A: knees and thighs ──
  'standing-quad-stretch': { floorY: 0, balance: true, spine: [-1, 1],
    measures: { heelToGlute: (s) => dist(s.P.heelN, s.P.butt), handOnFoot: (s) => dist(s.P.fistN, s.P.ankleN) },
    hold: { at: 0, kneeN: [140, 150], hipN: [-10, 0], kneeF: [0, 10], heelToGlute: [0, 12], handOnFoot: [0, 4] } },
  'seated-hamstring-stretch': { floorY: MAT, ranges: { hip: [-30, 145], knee: [-180, 180], ankle: [-180, 45] },
    measures: { heelOnMat: (s) => heelGap(s, 'N', MAT), handsAtShin: (s) => s.P.ankleN[0] - s.P.fistN[0] },
    hold: { at: 0, kneeN: [-1, 1], heelOnMat: [-0.4, 0.4], spine: [10, 20], trunk: [35, 50], handsAtShin: [0, 8] } },
  'it-band-stretch': { floorY: 0, ranges: { knee: [-20, 60] },
    measures: { crossed: (s) => s.P.ankleN[0] - s.P.ankleF[0], hipsOut: (s) => s.P.ankleF[0] - s.P.hip[0] },
    hold: { at: 0, crossed: [6, 12], hipsOut: [2, 8], spine: [12, 24], shN: [160, 185] } },
  'side-lunge-stretch': { floorY: 0, ranges: { knee: [-20, 100], el: [-90, 160] },
    measures: { feetWide: (s) => s.P.ankleF[0] - s.P.ankleN[0] },
    hold: { at: 0, kneeN: [-1, 1], kneeF: [85, 100], feetWide: [50, 58] } },
  'figure-four-stretch': { floorY: MAT, ranges: { knee: [-150, 150], ankle: [-150, 45], hipFwd: [-45, 60] },
    measures: { ankleOnKnee: (s) => dist(s.P.ankleN, s.P.kneeF), footFlat: (s) => heelGap(s, 'F', MAT) },
    hold: { at: 0, ankleOnKnee: [0, 4], footFlat: [-0.4, 0.4], hipFwdN: [50, 60] } },
  // ── 2.12.0 group B: calves and ankles ──
  'wall-calf-stretch': { floorY: 0, ranges: { wr: [-90, 100] },
    measures: { backHeel: (s) => heelGap(s, 'N', 0), handsOnWall: (s) => 42 - s.P.wristN[0] },
    hold: { at: 0, kneeN: [-1, 15], kneeF: [40, 70], backHeel: [-0.4, 0.4], handsOnWall: [2, 3] } },
  'bent-knee-calf-stretch': { floorY: 0,
    measures: { backHeel: (s) => heelGap(s, 'N', 0), handsOnWall: (s) => 40 - s.P.wristN[0] },
    hold: { at: 0, kneeN: [50, 75], backHeel: [-0.4, 0.4], handsOnWall: [2, 3] } },
  'knee-to-wall-stretch': { floorY: MAT, ranges: { ankle: [-90, 45] },
    measures: { kneeToWall: (s) => 23 - s.P.kneeN[0] - 4.2, frontHeel: (s) => heelGap(s, 'N', MAT),
      backKnee: (s) => s.P.kneeF[1] - 4.2 - MAT },
    hold: { at: 0, kneeToWall: [-0.5, 1], frontHeel: [-0.4, 0.4], backKnee: [-0.4, 0.4], ankleN: [25, 45] } },
  'kneeling-shin-stretch': { floorY: MAT, ranges: { knee: [-2, 170], ankle: [-90, 45] },
    measures: { onHeels: (s) => s.P.butt[1] - s.P.heelN[1] },
    hold: { at: 0, kneeN: [155, 170], ankleN: [-80, -60], trunk: [85, 95], onHeels: [0, 6] } },
  // ── 2.12.0 group C: back, neck and chest ──
  'knees-to-chest': { floorY: MAT, measures: { handsOnShins: (s) => dist(s.P.wristN, s.P.kneeN) },
    hold: { at: 0, hipN: [120, 135], kneeN: [115, 135], handsOnShins: [5, 20] } },
  'lying-spinal-twist': { floorY: MAT, ranges: { hipFwd: [-45, 80], knee: [-2, 150], sh: [-60, 185] },
    measures: { kneesLow: (s) => s.P.kneeN[1] - s.P.hip[1] },
    hold: { at: 0, hipFwdN: [70, 80], kneesLow: [3, 10], shFwdN: [75, 90] } },
  'upper-back-stretch': { floorY: 0, measures: { armsForward: (s) => s.P.fistN[1] - s.P.sho[1] },
    hold: { at: 0, spine: [20, 30], neck: [15, 30], armsForward: [-6, 2] } },
  'neck-side-stretch': { floorY: 0, measures: { handOnHead: (s) => dist(s.P.fistN, s.P.head) },
    hold: { at: 0, neck: [-40, -25], handOnHead: [0, 12], shF: [0, 15] } },
  'wall-chest-stretch': { floorY: 0, ranges: { sh: [-95, 185] },
    measures: { palmOnWall: (s) => s.P.wristN[0] + 30, armLevel: (s) => s.P.wristN[1] - s.P.sho[1] },
    hold: { at: 0, palmOnWall: [2, 3.5], armLevel: [-3, 3], twist: [15, 25] } },
  // ── 2.13.2 group D: yoga ──
  'downward-dog': { floorY: MAT, ranges: { sh: [-180, 185] }, spine: [-1, 1],
    measures: { heelsDown: (s) => heelGap(s, 'N', MAT), hipsHigh: (s) => s.P.hip[1] - s.P.sho[1],
      armsInLine: (s) => Math.abs(s.A.uarmN - s.A.up) },
    hold: { at: 0, kneeN: [-1, 1], hipN: [85, 100], heelsDown: [-0.4, 0.4], hipsHigh: [15, 25], armsInLine: [0, 3] } },
  'childs-pose': { floorY: MAT, ranges: { hip: [-30, 150], knee: [-2, 170], ankle: [-90, 45], sh: [-185, 185] },
    measures: { onHeels: (s) => s.P.pelvisC[1] - 7.3 - s.P.heelN[1], headDown: (s) => s.P.crown[1] - MAT },
    hold: { at: 0, kneeN: [155, 170], hipN: [135, 150], onHeels: [-4, 3], headDown: [0, 12] } },
  cobra: { floorY: MAT, ranges: { ankle: [-90, 45] },
    measures: { chestUp: (s) => s.P.sho[1] - MAT, pelvisDown: (s) => s.P.pelvisC[1] - 7.3 - MAT },
    hold: { at: 0, spine: [-30, -25], chestUp: [20, 30], pelvisDown: [-0.4, 0.4], kneeN: [-1, 1] } },
  'chair-pose': { floorY: 0, balance: true, spine: [-1, 1],
    hold: { at: 0, kneeN: [50, 90], hipN: [55, 95], shN: [170, 185] } },
  'warrior-two': { floorY: 0, ranges: { knee: [-20, 100] },
    hold: { at: 0, kneeN: [85, 100], kneeF: [-1, 1], shN: [85, 95], shF: [85, 95], elN: [-1, 1] } },
  'triangle-pose': { floorY: 0,
    measures: { lowHandDown: (s) => s.P.fistN[1], highHandUp: (s) => s.P.fistF[1] - s.P.crown[1] },
    hold: { at: 0, spine: [-40, -32], kneeN: [-1, 6], kneeF: [-1, 6], lowHandDown: [15, 40], highHandUp: [0, 40] } },
  'tree-pose': { floorY: 0, ranges: { knee: [-20, 140] },
    measures: { footAtThigh: (s) => dist(s.P.ankleN, s.P.kneeF) },
    hold: { at: 0, kneeF: [-1, 1], kneeN: [125, 140], hipN: [40, 60], footAtThigh: [0, 12], shN: [160, 180] } },
  'seated-forward-fold': { floorY: MAT, ranges: { hip: [-30, 150] },
    measures: { heelsOnMat: (s) => heelGap(s, 'N', MAT), handsToFeet: (s) => s.P.ankleN[0] - s.P.fistN[0] },
    hold: { at: 0, kneeN: [-1, 1], kneeF: [-1, 1], trunk: [28, 40], heelsOnMat: [-0.4, 0.4], handsToFeet: [-4, 6] } },
});

/** Seconds each moving figure shows: [start → end, held at the end, end → start]; a hold shows [0, 3, 0]. */
export const LOOP = Object.freeze({});

/** The limb whose stretch names an each-side figure's side: 'N' (its right) or 'F' (its left), read from the drawing. */
export const WORKING = Object.freeze({
  // the heel pulled up behind
  'standing-quad-stretch': (at) => (at(0).P.ankleN[1] > at(0).P.ankleF[1] + 30 ? 'N' : 'F'),
  // the long leg (the other knee bent)
  'seated-hamstring-stretch': (at) => (Math.abs(at(0).J.kneeN) < 2 ? 'N' : 'F'),
  // the leg crossed behind: its foot on the other side of the far foot
  'it-band-stretch': (at) => (at(0).P.ankleN[0] > at(0).P.ankleF[0] ? 'N' : 'F'),
  // the long leg: its inner thigh stretches
  'side-lunge-stretch': (at) => (Math.abs(at(0).J.kneeN) < 2 && at(0).J.kneeF > 60 ? 'N' : 'F'),
  // the ankle crossed over the other knee
  'figure-four-stretch': (at) => (dist(at(0).P.ankleN, at(0).P.kneeF) < 6 ? 'N' : 'F'),
  // the leg behind, its heel down
  'wall-calf-stretch': (at) => (at(0).P.ankleN[0] < at(0).P.ankleF[0] ? 'N' : 'F'),
  'bent-knee-calf-stretch': (at) => (at(0).P.ankleN[0] < at(0).P.ankleF[0] ? 'N' : 'F'),
  // the front foot, its knee to the wall
  'knee-to-wall-stretch': (at) => (at(0).P.kneeN[0] > at(0).P.kneeF[0] ? 'N' : 'F'),
  // the knees drop toward the viewer: to the figure's right
  'lying-spinal-twist': (at) => (at(0).J.hipFwdN > 30 ? 'N' : 'F'),
  // the head tilts to the near (right) side, the image's left
  'neck-side-stretch': (at) => (at(0).P.head[0] < at(0).P.sho[0] ? 'N' : 'F'),
  // the arm back on the wall
  'wall-chest-stretch': (at) => (at(0).P.wristN[0] < at(0).P.sho[0] - 20 ? 'N' : 'F'),
  // 2.13.2 yoga: the bent front knee; the leg the trunk leans over; the standing leg (the other foot on its thigh)
  'warrior-two': (at) => (at(0).J.kneeN > 60 && Math.abs(at(0).J.kneeF) < 2 ? 'N' : 'F'),
  'triangle-pose': (at) => (at(0).P.fistN[1] < at(0).P.fistF[1] ? 'N' : 'F'),
  'tree-pose': (at) => (Math.abs(at(0).J.kneeN) < 2 ? 'N' : 'F'),
});

const ids = Object.keys(CHECKS);

test('2.12 figures: each one the catalogue holds is drawn, in its view, with checks', () => {
  for (const x of CATALOGUE.filter((e) => ids.includes(e.id))) {
    assert.ok(figureById(x.fig), `${x.id} is drawn`);
    assert.equal(figureById(x.fig).view ?? 'side', x.view, x.id);
  }
  for (const id of ids) assert.ok(figureById(id), `${id}: checks for a figure no pose file draws`);
});

test('2.12 figures: a hold stays still at the tempo { 0, 0, 3 }; a moving figure shows its LOOP', () => {
  for (const id of ids) {
    const x = exerciseById(id);
    if (!x) continue;
    const ph = keyPhases(figureById(x.fig)), { down, up, hold } = x.tempo;
    if (ph.hold) {
      assert.deepEqual([down, up, hold, x.mode], [0, 0, 3, 'time'], `${id}: a held stretch is a timed hold`);
      assert.ok(!Object.hasOwn(LOOP, id), id);
      continue;
    }
    const shown = ph.first === 'up' ? [up, hold, down] : [down, hold, up];
    assert.deepEqual(shown, LOOP[id], `${id}: start → end is the tempo's "${ph.first}"`);
  }
});

test('2.12 figures: an each-side exercise works the side DRAWN_SIDES names (the near limbs are its right)', () => {
  for (const x of CATALOGUE.filter((e) => ids.includes(e.id) && e.perSide)) {
    assert.ok(WORKING[x.id], `${x.id}: the limb that works is read from its drawing`);
    const limb = WORKING[x.id]((u) => figureById(x.fig).solve(u));
    assert.equal(DRAWN_SIDES[x.fig], limb === 'N' ? 'R' : 'L', x.id);
  }
  for (const id of Object.keys(WORKING)) assert.ok(exerciseById(id)?.perSide !== false, `${id} is done each side`);
});

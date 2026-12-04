// Form checks for the figures of 2.12 and 2.13 (stretches, yoga, Pilates): js/figure/poses-2-12-*.js, in the shared harness's
// vocabulary (tests/figure-checks.mjs checkFigure: floorY, ground, fixed, balance, spine, ranges, measures and phase
// blocks), run by tests/figure.test.mjs with every other figure. Most are holds,
// so a phase block checks the pose: since 2.13.4 the held pose of a stretch or yoga pose is 0.4–0.85 of its loop (at
// 0.6), the way into it before. Ranges past the view's defaults are a figure's own: a leg turned out toward
// the viewer (figure-four, spinal twist) reads joint angles in the picture, and kneeling folds the knee past 150°.
// Two more rules, as node:test cases registered on import (as tests/figure-checks-2-8.mjs):
//   loop    each figure against its exercise's tempo: a hold (2.13.4) moves from where you begin into its pose — the
//           player gets in once and holds, its checks read the pose at 0.6 — or stays still; a moving one LOOP's seconds.
//   sides   an each-side exercise's figure works the side js/ui/strength-live.js DRAWN_SIDES names (the near limbs
//           are the figure's right): WORKING reads it from the drawing.
// Alone: node --test tests/figure-checks-2-12.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keyPhases, util } from '../js/figure/rig.js';
import { figureById } from '../js/figure/poses.js';
import { CATALOGUE, exerciseById } from '../js/core/exercises.js';
import { DRAWN_SIDES } from '../js/ui/strength-live.js';
import { repTimeline } from '../js/ui/figure.js';

const { dist } = util;
const MAT = 1.6;
/** The sole's lowest point above a surface: the heel circle (radius 2.6) under the heel point's ankle. */
const heelGap = (s, k, floor) => s.P[`heelC${k}`][1] - 2.6 - floor;

/** The figures of 2.12 and their checks (figure id = exercise id). */
export const CHECKS = Object.freeze({
  // ── 2.12.0 group A: knees and thighs ──
  'standing-quad-stretch': { floorY: 0, balance: true, spine: [-1, 1],
    measures: { heelToGlute: (s) => dist(s.P.heelN, s.P.butt), handOnFoot: (s) => dist(s.P.fistN, s.P.ankleN) },
    hold: { at: 0.6, kneeN: [140, 150], hipN: [-10, 0], kneeF: [0, 10], heelToGlute: [0, 12], handOnFoot: [0, 4] } },
  'seated-hamstring-stretch': { floorY: MAT, ranges: { hip: [-30, 145], knee: [-180, 180], ankle: [-180, 45] },
    measures: { heelOnMat: (s) => heelGap(s, 'N', MAT), handsAtShin: (s) => s.P.ankleN[0] - s.P.fistN[0] },
    hold: { at: 0.6, kneeN: [-1, 1], heelOnMat: [-0.4, 0.4], spine: [10, 20], trunk: [35, 50], handsAtShin: [0, 8] } },
  'it-band-stretch': { floorY: 0, ranges: { knee: [-20, 60] },
    measures: { crossed: (s) => s.P.ankleN[0] - s.P.ankleF[0], hipsOut: (s) => s.P.ankleF[0] - s.P.hip[0] },
    hold: { at: 0.6, crossed: [6, 12], hipsOut: [2, 8], spine: [12, 24], shN: [160, 185] } },
  // as 2.8's lateral lunge: front-view legs with tilts let the feet stray under a unit between keys
  'side-lunge-stretch': { floorY: 0, ground: false, ranges: { knee: [-20, 100], el: [-90, 160] },
    measures: { feetWide: (s) => s.P.ankleF[0] - s.P.ankleN[0],
      feetPut: (s) => Math.max(dist(s.P.ankleN, [-27, 3.6]), dist(s.P.ankleF, [27, 3.6])) },
    all: { feetPut: [0, 1], lowest: [-0.9, 0.4] },
    hold: { at: 0.6, kneeN: [-1, 1], kneeF: [85, 100], feetWide: [50, 58] } },
  'figure-four-stretch': { floorY: MAT, ranges: { knee: [-150, 150], ankle: [-150, 45], hipFwd: [-45, 60] },
    measures: { ankleOnKnee: (s) => dist(s.P.ankleN, s.P.kneeF), footFlat: (s) => heelGap(s, 'F', MAT) },
    hold: { at: 0.6, ankleOnKnee: [0, 4], footFlat: [-0.4, 0.4], hipFwdN: [50, 60] } },
  // ── 2.12.0 group B: calves and ankles ──
  'wall-calf-stretch': { floorY: 0, ranges: { wr: [-90, 100] },
    measures: { backHeel: (s) => heelGap(s, 'N', 0), handsOnWall: (s) => 42 - s.P.wristN[0] },
    hold: { at: 0.6, kneeN: [-1, 15], kneeF: [40, 70], backHeel: [-0.4, 0.4], handsOnWall: [2, 3] } },
  'bent-knee-calf-stretch': { floorY: 0,
    measures: { backHeel: (s) => heelGap(s, 'N', 0), handsOnWall: (s) => 40 - s.P.wristN[0] },
    hold: { at: 0.6, kneeN: [50, 75], backHeel: [-0.4, 0.4], handsOnWall: [2, 3] } },
  'knee-to-wall-stretch': { floorY: MAT, ranges: { ankle: [-90, 45] },
    measures: { kneeToWall: (s) => 23 - s.P.kneeN[0] - 4.2, frontHeel: (s) => heelGap(s, 'N', MAT),
      backKnee: (s) => s.P.kneeF[1] - 4.2 - MAT },
    hold: { at: 0.6, kneeToWall: [-0.5, 1], frontHeel: [-0.4, 0.4], backKnee: [-0.4, 0.4], ankleN: [25, 45] } },
  'kneeling-shin-stretch': { floorY: MAT, ranges: { knee: [-2, 170], ankle: [-90, 45] },
    measures: { onHeels: (s) => s.P.butt[1] - s.P.heelN[1] },
    hold: { at: 0.6, kneeN: [155, 170], ankleN: [-80, -60], trunk: [85, 95], onHeels: [0, 6] } },
  // ── 2.12.0 group C: back, neck and chest ──
  'knees-to-chest': { floorY: MAT, measures: { handsOnShins: (s) => dist(s.P.wristN, s.P.kneeN) },
    hold: { at: 0.6, hipN: [120, 135], kneeN: [115, 135], handsOnShins: [5, 20] } },
  'lying-spinal-twist': { floorY: MAT, ranges: { hipFwd: [-45, 80], knee: [-2, 150], sh: [-60, 185] },
    measures: { kneesLow: (s) => s.P.kneeN[1] - s.P.hip[1] },
    hold: { at: 0.6, hipFwdN: [70, 80], kneesLow: [3, 10], shFwdN: [75, 90] } },
  'upper-back-stretch': { floorY: 0, measures: { armsForward: (s) => s.P.fistN[1] - s.P.sho[1] },
    hold: { at: 0.6, spine: [20, 30], neck: [15, 30], armsForward: [-6, 2] } },
  'neck-side-stretch': { floorY: 0, ranges: { sh: [-40, 185] }, measures: { handOnHead: (s) => dist(s.P.fistN, s.P.head) },
    hold: { at: 0.6, neck: [-40, -25], handOnHead: [0, 12], shF: [0, 15] } },
  'wall-chest-stretch': { floorY: 0, ranges: { sh: [-105, 185], wr: [-100, 100] },
    measures: { palmOnWall: (s) => s.P.wristN[0] + 30, armLevel: (s) => s.P.wristN[1] - s.P.sho[1] },
    hold: { at: 0.6, palmOnWall: [2, 3.5], armLevel: [-3, 3], twist: [15, 25] } },
  // ── 2.13.2 group D: yoga ──
  'downward-dog': { floorY: MAT, ranges: { sh: [-180, 185] }, spine: [-1, 1],
    measures: { heelsDown: (s) => heelGap(s, 'N', MAT), hipsHigh: (s) => s.P.hip[1] - s.P.sho[1],
      armsInLine: (s) => Math.abs(s.A.uarmN - s.A.up) },
    hold: { at: 0.6, kneeN: [-1, 1], hipN: [85, 100], heelsDown: [-0.4, 0.4], hipsHigh: [15, 25], armsInLine: [0, 6] } },
  'childs-pose': { floorY: MAT, ranges: { hip: [-30, 150], knee: [-2, 170], ankle: [-90, 45], sh: [-185, 185] },
    measures: { onHeels: (s) => s.P.pelvisC[1] - 7.3 - s.P.heelN[1], headDown: (s) => s.P.crown[1] - MAT },
    hold: { at: 0.6, kneeN: [155, 170], hipN: [135, 150], onHeels: [-4, 3], headDown: [0, 12] } },
  cobra: { floorY: MAT, ranges: { ankle: [-90, 45] },
    measures: { chestUp: (s) => s.P.sho[1] - MAT, pelvisDown: (s) => s.P.pelvisC[1] - 7.3 - MAT },
    hold: { at: 0.6, spine: [-30, -25], chestUp: [20, 30], pelvisDown: [-0.4, 0.4], kneeN: [-1, 1] } },
  'chair-pose': { floorY: 0, balance: true, spine: [-1, 1],
    hold: { at: 0.6, kneeN: [50, 90], hipN: [55, 95], shN: [170, 185] } },
  'warrior-two': { floorY: 0, ground: false, ranges: { knee: [-20, 100] },
    measures: { feetPut: (s) => Math.max(dist(s.P.ankleN, [-27, 3.6]), dist(s.P.ankleF, [27, 3.6])) },
    all: { feetPut: [0, 1], lowest: [-0.9, 0.4] },
    hold: { at: 0.6, kneeN: [85, 100], kneeF: [-1, 1], shN: [85, 95], shF: [85, 95], elN: [-1, 1] } },
  'triangle-pose': { floorY: 0,
    measures: { lowHandDown: (s) => s.P.fistN[1], highHandUp: (s) => s.P.fistF[1] - s.P.crown[1] },
    hold: { at: 0.6, spine: [-40, -32], kneeN: [-1, 6], kneeF: [-1, 6], lowHandDown: [15, 40], highHandUp: [0, 40] } },
  'tree-pose': { floorY: 0, ranges: { knee: [-20, 140] },
    measures: { footAtThigh: (s) => dist(s.P.ankleN, s.P.kneeF) },
    hold: { at: 0.6, kneeF: [-1, 1], kneeN: [125, 140], hipN: [40, 60], footAtThigh: [0, 12], shN: [160, 180] } },
  'seated-forward-fold': { floorY: MAT, ranges: { hip: [-30, 150] },
    measures: { heelsOnMat: (s) => heelGap(s, 'N', MAT), handsToFeet: (s) => s.P.ankleN[0] - s.P.fistN[0] },
    hold: { at: 0.6, kneeN: [-1, 1], kneeF: [-1, 1], trunk: [28, 40], heelsOnMat: [-0.4, 0.4], handsToFeet: [-4, 6] } },
  // ── 2.13.3 group E: Pilates ──
  'the-hundred': { floorY: MAT, fixed: ['pelvisC'], measures: { handsUp: (s) => s.P.wristN[1] - MAT },
    all: { spine: [36, 40], kneeN: [-1, 1], hipN: [35, 45], handsUp: [2, 25] },
    low: { at: 0.03, shN: [15, 25] }, high: { at: 0.53, shN: [25, 35] } },
  'roll-up': { floorY: MAT, fixed: ['pelvisC'], ranges: { sh: [-185, 185] },
    measures: { handsPastKnees: (s) => s.P.fistN[0] - s.P.kneeN[0], headOnMat: (s) => s.P.crown[1] - MAT },
    all: { kneeN: [-1, 1] }, flat: { at: 0.03, spine: [-1, 1], headOnMat: [0, 10] },
    fold: { at: 0.47, spine: [25, 35], handsPastKnees: [5, 40] } },
  'single-leg-stretch': { floorY: MAT, fixed: ['pelvisC'],
    all: { spine: [36, 40], hipN: [110, 120], kneeN: [100, 110] },
    in: { at: 0.03, kneeF: [100, 110] }, out: { at: 0.4, kneeF: [-1, 1], hipF: [30, 45] } },
  'double-leg-stretch': { floorY: MAT, fixed: ['pelvisC'], ranges: { sh: [-185, 185] },
    measures: { armsBack: (s) => s.P.sho[0] - s.P.fistN[0] },
    all: { spine: [36, 40] }, in: { at: 0.03, kneeN: [100, 120], armsBack: [-40, 0] },
    out: { at: 0.4, kneeN: [-1, 1], hipN: [30, 45], armsBack: [20, 40] } },
  teaser: { floorY: MAT, measures: { feetUp: (s) => s.P.ankleN[1] - MAT, armsAlongLegs: (s) => Math.abs(s.A.uarmN - s.A.thighN) },
    hold: { at: 0, spine: [5, 10], kneeN: [-1, 1], hipN: [105, 125], feetUp: [30, 50], armsAlongLegs: [0, 10] } },
  swimming: { floorY: MAT, fixed: ['pelvisC'], spine: [-17, -15], ranges: { ankle: [-90, 45] },
    a: { at: 0, hipF: [-19, -16], hipN: [-7, -5] }, b: { at: 0.5, hipN: [-19, -16], hipF: [-7, -5] } },
  // lying on its side in a front view: the foot's pitch and the bottom arm read past the standing ranges
  'side-lying-leg-lift': { floorY: MAT, fixed: ['hipF'], ranges: { ankle: [-180, 180], sh: [-185, 185] },
    all: { kneeN: [-1, 1], hipF: [-1, 1], spine: [-1, 1] },
    down: { at: 0.03, hipN: [-1, 1] }, up: { at: 0.4, hipN: [34, 38] } },
  'spine-stretch-forward': { floorY: MAT,
    measures: { armsLevel: (s) => s.P.fistN[1] - s.P.sho[1], heelsOnMat: (s) => heelGap(s, 'N', MAT) },
    hold: { at: 0, spine: [30, 40], kneeN: [-1, 1], armsLevel: [-8, 4], heelsOnMat: [-0.4, 0.4] } },
});

/** Seconds each moving figure shows: [start → end, held at the end, end → start]; a hold shows [0, 3, 0]. */
export const LOOP = Object.freeze({
  'the-hundred': [0.5, 0, 0.5],          // a pump a second (timed: it loops like the cardio moves)
  'roll-up': [3, 0, 3],                  // roll up slowly, roll down slowly
  'single-leg-stretch': [1, 1, 1],       // reach the leg out, hold, back in
  'double-leg-stretch': [1, 1, 2],       // stretch out long, hold, hug back in slowly
  swimming: [0.5, 0, 0.5],               // a flutter each half second (timed)
  'side-lying-leg-lift': [1.5, 0, 1.5],  // lift and lower as slowly
});

/** The limb whose stretch names an each-side figure's side: 'N' (its right) or 'F' (its left), read from the drawing
 * (a stretch's or pose's held pose, at 0.6). */
export const WORKING = Object.freeze({
  // the heel pulled up behind
  'standing-quad-stretch': (at) => (at(0.6).P.ankleN[1] > at(0.6).P.ankleF[1] + 30 ? 'N' : 'F'),
  // the long leg (the other knee bent)
  'seated-hamstring-stretch': (at) => (Math.abs(at(0.6).J.kneeN) < 2 ? 'N' : 'F'),
  // the leg crossed behind: its foot on the other side of the far foot
  'it-band-stretch': (at) => (at(0.6).P.ankleN[0] > at(0.6).P.ankleF[0] ? 'N' : 'F'),
  // the long leg: its inner thigh stretches
  'side-lunge-stretch': (at) => (Math.abs(at(0.6).J.kneeN) < 2 && at(0.6).J.kneeF > 60 ? 'N' : 'F'),
  // the ankle crossed over the other knee
  'figure-four-stretch': (at) => (dist(at(0.6).P.ankleN, at(0.6).P.kneeF) < 6 ? 'N' : 'F'),
  // the leg behind, its heel down
  'wall-calf-stretch': (at) => (at(0.6).P.ankleN[0] < at(0.6).P.ankleF[0] ? 'N' : 'F'),
  'bent-knee-calf-stretch': (at) => (at(0.6).P.ankleN[0] < at(0.6).P.ankleF[0] ? 'N' : 'F'),
  // the front foot, its knee to the wall
  'knee-to-wall-stretch': (at) => (at(0.6).P.kneeN[0] > at(0.6).P.kneeF[0] ? 'N' : 'F'),
  // the knees drop toward the viewer: to the figure's right
  'lying-spinal-twist': (at) => (at(0.6).J.hipFwdN > 30 ? 'N' : 'F'),
  // the head tilts to the near (right) side, the image's left
  'neck-side-stretch': (at) => (at(0.6).P.head[0] < at(0.6).P.sho[0] ? 'N' : 'F'),
  // the arm back on the wall
  'wall-chest-stretch': (at) => (at(0.6).P.wristN[0] < at(0.6).P.sho[0] - 20 ? 'N' : 'F'),
  // 2.13.2 yoga: the bent front knee; the leg the trunk leans over; the standing leg (the other foot on its thigh)
  'warrior-two': (at) => (at(0.6).J.kneeN > 60 && Math.abs(at(0.6).J.kneeF) < 2 ? 'N' : 'F'),
  'triangle-pose': (at) => (at(0.6).P.fistN[1] < at(0.6).P.fistF[1] ? 'N' : 'F'),
  'tree-pose': (at) => (Math.abs(at(0.6).J.kneeN) < 2 ? 'N' : 'F'),
  // 2.13.3 Pilates: the knee held in while the other leg reaches; the top leg that lifts
  'single-leg-stretch': (at) => (at(0.4).J.kneeN > 90 && at(0.4).J.kneeF < 5 ? 'N' : 'F'),
  'side-lying-leg-lift': (at) => (at(0.4).P.ankleN[1] > at(0.4).P.ankleF[1] + 10 ? 'N' : 'F'),
});

const ids = Object.keys(CHECKS);

test('2.12 figures: each one the catalogue holds is drawn, in its view, with checks', () => {
  for (const x of CATALOGUE.filter((e) => ids.includes(e.id))) {
    assert.ok(figureById(x.fig), `${x.id} is drawn`);
    assert.equal(figureById(x.fig).view ?? 'side', x.view, x.id);
  }
  for (const id of ids) assert.ok(figureById(id), `${id}: checks for a figure no pose file draws`);
});

test('2.12 figures: a hold (tempo { 0, 0, 3 }) gets into its pose once, then holds it; a moving one shows its LOOP', () => {
  for (const id of ids) {
    const x = exerciseById(id);
    if (!x) continue;
    const fig = figureById(x.fig), ph = keyPhases(fig), { down, up, hold } = x.tempo;
    if (ph.hold || (down === 0 && up === 0)) {
      assert.deepEqual([down, up, hold, x.mode], [0, 0, 3, 'time'], `${id}: a held stretch is a timed hold`);
      assert.ok(!Object.hasOwn(LOOP, id), id);
      if (ph.hold) continue;   // a still hold (the teaser, the spine stretch forward)
      // 2.13.4: from where you begin into the pose — the player gets in once (1–2.5 s) and holds the pose all set long
      const tl = repTimeline(fig, x.tempo), held = fig.solve(tl.uAt(30));
      assert.ok(tl.once && tl.periodMs >= 1000 && tl.periodMs <= 2500, `${id}: gets in in ${tl.periodMs} ms`);
      assert.ok(ph.e1 - ph.e0 >= 0.4, `${id}: the pose holds most of the sheet's loop`);
      assert.ok(Math.max(...Object.keys(held.P).map((k) => dist(held.P[k], fig.solve(0.6).P[k]))) < 0.05,
        `${id}: the held pose is the one checked at 0.6`);
      assert.ok(Math.abs(tl.uAt(0) - ph.s1) < 1e-9, `${id}: it starts from the start pose`);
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

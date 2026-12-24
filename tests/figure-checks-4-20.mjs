// Form checks for the figures of 4.20 (mobility, two yoga flows, strength on the knees and the mat): js/figure/
// poses-4-20-*.js, in the shared harness's vocabulary (tests/figure-checks.mjs checkFigure: floorY, ground, fixed, ranges,
// measures and phase blocks), run by tests/figure.test.mjs with every other figure. Ranges past the view's defaults are a
// figure's own: an arm or a leg drawn toward the viewer reads joint angles in the picture, a wide squat's knees point out,
// and kneeling folds the knee and the foot past the standing ranges.
// Two more rules, as node:test cases registered on import (as tests/figure-checks-2-12.mjs):
//   loop    each figure against its exercise's tempo: the horse stance gets into its hold once; the others show LOOP's seconds
//           from start to end, held there, and back.
//   sides   the each-side exercise works the side js/ui/strength-live.js DRAWN_SIDES names; a loop that works both sides in
//           turn (SWAPS) is its own mirror image half a loop later, so neither side is short-changed.
// Alone: node --test tests/figure-checks-4-20.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { B, keyPhases, util } from '../js/figure/rig.js';
import { figureById } from '../js/figure/poses.js';
import { CATALOGUE, exerciseById } from '../js/core/exercises.js';
import { DRAWN_SIDES } from '../js/ui/strength-live.js';
import { repTimeline } from '../js/ui/figure.js';

const { dist } = util;
const MAT = 1.6;
/** The sole's lowest point above a surface: the heel circle (radius 2.6) under the heel point's ankle. */
const heelGap = (s, k, floor) => s.P[`heelC${k}`][1] - 2.6 - floor;
/** How far the ankles stray from where they were put, a wide stance of ±w. */
const feetPut = (w) => (s) => Math.max(dist(s.P.ankleN, [-w, 3.6]), dist(s.P.ankleF, [w, 3.6]));
/** An arm that comes toward the viewer: the picture's angles tell nothing about the joint, its tilt does. */
const FREE = Object.freeze({ sh: [-185, 185], el: [-185, 185], elFwd: [-120, 150] });
/** How far the near hand is out to the side of its shoulder (side view): what the tilts of the two arm bones add up to. */
const handOut = (s) => B.uarm * util.sn(s.T.uarmN) + B.farm * util.sn(s.T.farmN);
/** On the knees with the tops of the feet down. */
const KNEEL = Object.freeze({ ankle: [-90, 45] });

/** The figures of 4.20 and their checks (figure id = exercise id). */
export const CHECKS = Object.freeze({
  // ── group A: mobility from the side ──
  // two bounces, the feet off the floor in each; the arms forward in one, back in the other
  'body-bounce': { floorY: 0, ground: 'once',
    measures: { heel: (s) => heelGap(s, 'N', 0), toes: (s) => s.P.toeCN[1] - B.rToe }, all: { kneeN: [0, 25] },
    off: { at: 0, toes: [-0.1, 0.1], heel: [2, 8], shN: [-40, -15] }, air: { at: 0.1, toes: [1.5, 4], kneeN: [0, 12] },
    land: { at: 0.35, toes: [-0.1, 0.1], heel: [-0.4, 0.4], kneeN: [15, 25] },
    off2: { at: 0.5, toes: [-0.1, 0.1], heel: [2, 8], shN: [20, 45] }, air2: { at: 0.6, toes: [1.5, 4] },
    land2: { at: 0.85, toes: [-0.1, 0.1], heel: [-0.4, 0.4] } },
  'body-wave': { floorY: 0, fixed: ['ankleN', 'ankleF'],
    tall: { at: 0.03, spine: [-10, 0], shN: [165, 185], kneeN: [0, 12] },
    low: { at: 0.45, trunk: [15, 40], hipN: [60, 115], kneeN: [30, 80] },
    roll: { at: 0.74, spine: [30, 50], neck: [15, 35], trunk: [75, 95] } },
  'arm-swing': { floorY: 0, fixed: ['ankleN', 'ankleF'],
    measures: { nearUp: (s) => s.P.fistN[1] - s.P.crown[1], farUp: (s) => s.P.fistF[1] - s.P.crown[1] },
    all: { kneeN: [0, 45] }, a: { at: 0, nearUp: [5, 30], shF: [-60, -20] }, b: { at: 0.5, farUp: [5, 30], shN: [-60, -20] } },
  'deep-squat-reach': { floorY: 0, fixed: ['ankleN', 'ankleF', 'hip'], ranges: { hip: [-30, 165], ...FREE },
    measures: { heel: (s) => heelGap(s, 'N', 0), hipsLow: (s) => s.P.hip[1] - s.P.kneeN[1],
      nearDown: (s) => s.P.wristN[1], farDown: (s) => s.P.wristF[1], nearUp: (s) => s.P.wristN[1] - s.P.crown[1],
      farUp: (s) => s.P.wristF[1] - s.P.crown[1] },
    all: { heel: [-0.4, 0.4], hipsLow: [-20, -4] },
    a: { at: 0.05, nearUp: [5, 40], farDown: [0, 7] }, b: { at: 0.55, farUp: [5, 40], nearDown: [0, 7] } },
  // ── group B: mobility from the front ──
  'loose-arm-twist': { floorY: 0, ranges: FREE, all: { spine: [-1, 1] },
    a: { at: 0, twist: [-60, -45] }, b: { at: 0.5, twist: [45, 60] } },
  'trunk-twist': { floorY: 0, ranges: FREE,
    measures: { fistsHigh: (s) => Math.max(...['N', 'F'].map((k) => Math.abs(s.P[`fist${k}`][1] - s.P.sho[1]))),
      hipsStill: (s) => Math.abs(s.P.hip[0]) },
    all: { fistsHigh: [0, 12], hipsStill: [0, 0.3], spine: [-1, 1] }, a: { at: 0, twist: [-50, -40] }, b: { at: 0.5, twist: [40, 50] } },
  // the hands never together: one arm long and high, the other across the belly; the back heel up
  'golf-swing': { floorY: 0, ranges: FREE,
    measures: { hands: (s) => dist(s.P.fistN, s.P.fistF), handsY: (s) => Math.max(s.P.fistN[1], s.P.fistF[1]),
      heelN: (s) => heelGap(s, 'N', 0), heelF: (s) => heelGap(s, 'F', 0) },
    all: { hands: [14, 60] },
    a: { at: 0, twist: [40, 50], trunk: [80, 88], 'x.fistF': [30, 50], 'y.fistF': [95, 115], elF: [-1, 15], 'x.fistN': [10, 30], 'y.fistN': [55, 72],
      heelN: [3, 8], heelF: [-0.4, 0.4] },
    low: { at: 0.25, handsY: [35, 46], heelN: [-0.4, 0.4], heelF: [-0.4, 0.4] },
    b: { at: 0.5, twist: [-50, -40], trunk: [92, 100], 'x.fistN': [-50, -30], 'y.fistN': [95, 115], elN: [-1, 15], 'x.fistF': [-30, -10],
      'y.fistF': [55, 72], heelF: [3, 8], heelN: [-0.4, 0.4] } },
  'march-and-clap': { floorY: 0, ranges: FREE,
    measures: { hands: (s) => dist(s.P.fistN, s.P.fistF), kneeUp: (s) => Math.max(s.P.kneeN[1], s.P.kneeF[1]) - s.P.hip[1] },
    open: { at: 0, hands: [70, 100] }, a: { at: 0.25, hands: [0, 6], hipFwdN: [75, 95], hipFwdF: [-1, 1], kneeUp: [-6, 4] },
    b: { at: 0.75, hands: [0, 6], hipFwdF: [75, 95], hipFwdN: [-1, 1], kneeUp: [-6, 4] } },
  'squat-arm-circle': { floorY: 0, ranges: { knee: [-20, 105] },
    measures: { feetPut: feetPut(21), kneesOut: (s) => Math.abs(s.P.kneeN[0]) - Math.abs(s.P.ankleN[0]) },
    all: { feetPut: [0, 0.4], spine: [-1, 1], trunk: [89, 91] }, up: { at: 0.03, kneeN: [10, 30], shN: [160, 180] },
    low: { at: 0.46, kneeN: [85, 105], shN: [-25, -10], kneesOut: [0, 10] } },
  'side-lunge-sweep': { floorY: 0, ranges: { knee: [-20, 105], ...FREE },
    measures: { feetPut: feetPut(27), handsX: (s) => (s.P.fistN[0] + s.P.fistF[0]) / 2, handsY: (s) => (s.P.fistN[1] + s.P.fistF[1]) / 2 },
    all: { feetPut: [0, 0.4] }, up: { at: 0, handsY: [100, 125], handsX: [-1, 1] },
    a: { at: 0.25, kneeN: [70, 105], kneeF: [0, 50], handsX: [15, 45], handsY: [15, 50] },
    b: { at: 0.75, kneeF: [70, 105], kneeN: [0, 50], handsX: [-45, -15], handsY: [15, 50] } },
  'horse-stance': { floorY: 0, ranges: { knee: [-20, 105], ...FREE },
    measures: { feetPut: feetPut(23), palms: (s) => dist(s.P.fistN, s.P.fistF), kneesOut: (s) => Math.abs(s.P.kneeN[0]) - Math.abs(s.P.ankleN[0]) },
    all: { feetPut: [0, 0.4], trunk: [89, 91] },
    hold: { at: 0.6, kneeN: [85, 105], palms: [0, 6], kneesOut: [0, 10], spine: [-1, 1] } },
  'neck-roll': { floorY: 0, fixed: ['sho'],
    measures: { side: (s) => s.P.head[0] - s.P.sho[0], bowed: (s) => B.neck - (s.P.head[1] - s.P.sho[1]) },
    // never thrown back: where the head is not to a side it is bowed toward the viewer
    a: { at: 0.03, side: [4, 9] }, chest: { at: 0.28, side: [-1.5, 1.5], bowed: [4, 8] }, b: { at: 0.53, side: [-9, -4] },
    back: { at: 0.78, side: [-1.5, 1.5], bowed: [4, 8] } },
  'knee-opener': { floorY: MAT, fixed: ['pelvisC'], ground: false, ranges: { hip: [-30, 185], knee: [-185, 185], ankle: [-185, 185] },
    measures: { feet: (s) => dist(s.P.ankleN, s.P.ankleF), kneesApart: (s) => dist(s.P.kneeN, s.P.kneeF), kneeLow: (s) => s.P.kneeN[1] - s.P.hip[1] },
    all: { feet: [0, 11], lowest: [-1, 2], trunk: [89, 91] }, in: { at: 0.04, kneesApart: [2, 14], kneeLow: [15, 24] },
    open: { at: 0.5, kneesApart: [40, 54], kneeLow: [0, 8] } },
  // ── group C: on the knees, and the yoga flows ──
  'close-knee-push-up': { floorY: MAT, fixed: ['kneeN', 'wristN'], ranges: { wr: [-90, 105] },
    measures: { elbowAtRibs: (s) => s.P.elbowN[0] - s.P.wristN[0], feetUp: (s) => heelGap(s, 'N', MAT) },
    all: { hipOffLine: [0, 1.5], neck: [-1, 1], feetUp: [10, 30] },
    top: { at: 0.03, elN: [0, 20] }, low: { at: 0.46, elN: [90, 130], elbowAtRibs: [-20, -4], chestGap: [1, 12] } },
  // the hips stay over the knees and only the elbows go down to the mat, the hands below the face
  'kneeling-triceps-press': { floorY: MAT, fixed: ['kneeN', 'wristN', 'hip', 'heelN'], ranges: KNEEL,
    measures: { elbowUp: (s) => s.P.elbowN[1] - B.rUarm[1] - MAT, hipsOverKnees: (s) => Math.abs(s.P.hip[0] - s.P.kneeN[0]),
      handsBelowFace: (s) => s.P.head[0] - s.P.fistN[0] },
    all: { hipsOverKnees: [0, 1], handsBelowFace: [-9, 3] },
    top: { at: 0.03, elN: [0, 15], elbowUp: [8, 22] }, low: { at: 0.46, elbowUp: [-0.4, 1] } },
  // the arms go out to the sides, so the picture's angles are not the joints': the elbow bends over an upright forearm, in the air
  'knee-pike-push-up': { floorY: MAT, fixed: ['kneeN', 'wristN', 'hip'], ranges: { ...KNEEL, ...FREE },
    measures: { headLow: (s) => s.P.head[1] - B.headR - MAT, hipsOverKnees: (s) => Math.abs(s.P.hip[0] - s.P.kneeN[0]),
      elbowUp: (s) => s.P.elbowN[1] - MAT, forearm: (s) => Math.abs(s.A.farmN + 90), wide: (s) => handOut(s),
      handsAhead: (s) => s.P.wristN[0] - s.P.sho[0] },
    all: { hipsOverKnees: [0, 1], elbowUp: [12, 20], forearm: [0, 15], wide: [11, 13] },
    top: { at: 0.03, handsAhead: [5, 15] }, low: { at: 0.46, forearm: [0, 1], headLow: [0, 4] } },
  'knee-dive-push-up': { floorY: MAT, fixed: ['kneeN', 'wristN'], ranges: { ...KNEEL, hip: [-30, 150], sh: [-185, 185] },
    back: { at: 0.03, elN: [0, 20], hipN: [120, 150] }, low: { at: 0.475, elN: [80, 140], chestGap: [1, 12] }, up: { at: 0.7, elN: [0, 30] } },
  'childs-pose-to-cobra': { floorY: MAT, fixed: ['kneeN', 'wristN'], ranges: { ...KNEEL, hip: [-35, 155], spine: [-46, 70], sh: [-185, 185] },
    // on straight arms all the way: over the hands and knees, the hips down, the chest high, the feet in the air
    measures: { chestUp: (s) => s.P.sho[1] - MAT, pelvisDown: (s) => s.P.pelvisC[1] - 7.3 - MAT, feetUp: (s) => heelGap(s, 'N', MAT) },
    all: { elN: [0, 20] }, child: { at: 0.03, hipN: [130, 155], kneeN: [130, 160], chestUp: [8, 16] },
    fours: { at: 0.2, thighAbs: [-100, -85], chestUp: [28, 36] },
    cobra: { at: 0.48, spine: [-46, -35], chestUp: [30, 38], pelvisDown: [-0.4, 3.5], feetUp: [15, 35] } },
  'down-dog-to-up-dog': { floorY: MAT, fixed: ['toeCN', 'wristN'], ranges: { spine: [-46, 70], sh: [-185, 185], ankle: [-50, 45] },
    measures: { hipsHigh: (s) => s.P.hip[1] - s.P.sho[1], chestUp: (s) => s.P.sho[1] - MAT },
    all: { kneeN: [-1, 1] }, down: { at: 0.03, hipsHigh: [15, 25], elN: [0, 15], spine: [-1, 1] },
    up: { at: 0.485, elN: [0, 15], spine: [-46, -35], chestUp: [30, 40], hipHeight: [8, 18] } },
  // ── group D: strength on the mat ──
  'crab-hip-lift': { floorY: MAT, fixed: ['ankleN', 'wristN'], ranges: { sh: [-120, 185], wr: [-90, 110] },
    down: { at: 0.03, buttGap: [-0.4, 5] },
    top: { at: 0.46, trunk: [170, 182], hipOffLine: [0, 4], shinFromVertical: [0, 15], elN: [0, 20] } },
  'seated-knee-tuck': { floorY: MAT, fixed: ['pelvisC', 'wristN'], ranges: { sh: [-120, 185], wr: [-110, 110] },
    measures: { feetUp: (s) => heelGap(s, 'N', MAT) },
    all: { feetUp: [3, 40] }, in: { at: 0.03, kneeN: [80, 110] }, out: { at: 0.46, kneeN: [0, 20] } },
  'plank-hip-dip': { floorY: MAT, fixed: ['toeCN', 'wristN'], ranges: { wr: [-90, 105] },
    measures: { offLine: (s) => s.P.hip[1] - (s.P.sho[1] + ((s.P.hip[0] - s.P.sho[0]) * (s.P.ankleN[1] - s.P.sho[1])) / (s.P.ankleN[0] - s.P.sho[0])) },
    all: { kneeN: [-1, 1], elN: [0, 22] }, up: { at: 0.03, offLine: [3, 10] }, dip: { at: 0.46, offLine: [-8, -2] } },
  'lying-toe-taps': { floorY: MAT, fixed: ['hip', 'sho', 'kneeF'], ranges: { ankle: [-55, 45] },
    measures: { toe: (s) => s.P.toeCN[1] - 1.7 - MAT },
    up: { at: 0.03, hipN: [85, 95], kneeN: [85, 95] }, tap: { at: 0.46, toe: [-0.4, 0.6], kneeN: [80, 95], hipF: [85, 95] } },
  'kneeling-sit-back': { floorY: MAT, fixed: ['kneeN'], ranges: { ...KNEEL, knee: [-2, 170] },
    // the seat on the heels: how far the pelvis stays above the heel's circle
    measures: { onHeels: (s) => s.P.pelvisC[1] - B.rPelvis - s.P.heelCN[1] - B.rHeel, handBehind: (s) => s.P.hip[0] - s.P.fistN[0],
      handLevel: (s) => Math.abs(s.P.fistN[1] - s.P.sho[1]) },
    tall: { at: 0.03, trunk: [88, 93], hipN: [-8, 0], handBehind: [4, 14] },
    sit: { at: 0.46, kneeN: [150, 170], onHeels: [-3, 1], trunk: [70, 85], handLevel: [0, 4] } },
});

/** Seconds each moving figure shows: [start → end, held at the end, end → start]. */
export const LOOP = Object.freeze({
  'body-bounce': [0.5, 0, 0.5], 'body-wave': [2, 0, 2], 'arm-swing': [1, 0, 1], 'deep-squat-reach': [2, 0, 2],
  'loose-arm-twist': [1, 0, 1], 'trunk-twist': [1, 0, 1], 'golf-swing': [1, 0, 1], 'march-and-clap': [0.5, 0, 0.5],
  'squat-arm-circle': [2, 0, 2], 'side-lunge-sweep': [1.5, 0, 1.5], 'neck-roll': [2.5, 0, 2.5], 'knee-opener': [1.5, 0, 1.5],
  'close-knee-push-up': [2, 0, 1], 'kneeling-triceps-press': [2, 0, 1], 'knee-pike-push-up': [2, 0, 1],
  'knee-dive-push-up': [2, 0, 2], 'childs-pose-to-cobra': [3, 0, 3], 'down-dog-to-up-dog': [3, 0, 3],
  'crab-hip-lift': [1, 1, 1],            // up, held as a table top, down
  'seated-knee-tuck': [2, 0, 1], 'plank-hip-dip': [2, 0, 1], 'lying-toe-taps': [2, 0, 1], 'kneeling-sit-back': [2, 0, 1],
});

/** The figures that work both sides in turn: the second half of the loop is the first one, mirrored. */
const SWAPS = Object.freeze(['arm-swing', 'deep-squat-reach', 'loose-arm-twist', 'trunk-twist', 'golf-swing', 'march-and-clap',
  'side-lunge-sweep', 'neck-roll']);

const ids = Object.keys(CHECKS);

test('4.20 figures: every exercise of the release is drawn, in its view, with checks', () => {
  assert.deepEqual(CATALOGUE.filter((x) => x.since === '4.20').map((x) => x.id).sort(), [...ids].sort());
  for (const id of ids) {
    const x = exerciseById(id);
    assert.equal(x.fig, id);
    assert.ok(figureById(id), `${id} is drawn`);
    assert.equal(figureById(id).view ?? 'side', x.view, id);
  }
});

test('4.20 figures: the horse stance gets into its hold once; every other one shows its LOOP', () => {
  for (const id of ids) {
    const x = exerciseById(id), fig = figureById(id), ph = keyPhases(fig), { down, up, hold } = x.tempo;
    if (down === 0 && up === 0) {
      assert.equal(id, 'horse-stance');
      const tl = repTimeline(fig, x.tempo), held = fig.solve(tl.uAt(30));
      assert.ok(tl.once && tl.periodMs >= 1000 && tl.periodMs <= 2500, `${id}: gets in in ${tl.periodMs} ms`);
      assert.ok(Math.max(...Object.keys(held.P).map((k) => dist(held.P[k], fig.solve(0.6).P[k]))) < 0.05, id);
      continue;
    }
    const shown = ph.first === 'up' ? [up, hold, down] : [down, hold, up];
    assert.deepEqual(shown, LOOP[id], `${id}: start → end is the tempo's "${ph.first}"`);
  }
});

test('4.20 figures: lying toe taps work the near leg, its right; what works both sides in turn is even', () => {
  assert.deepEqual(CATALOGUE.filter((x) => x.since === '4.20' && x.perSide).map((x) => x.id), ['lying-toe-taps']);
  const taps = figureById('lying-toe-taps').solve(0.46);
  assert.equal(DRAWN_SIDES['lying-toe-taps'], taps.P.toeCN[1] < taps.P.toeCF[1] ? 'R' : 'L');
  for (const id of SWAPS) {
    const fig = figureById(id), front = fig.view === 'front';
    for (const u of [0, 0.1, 0.2, 0.3, 0.4]) {
      const a = fig.solve(u), b = fig.solve(u + 0.5);
      for (const k of ['fist', 'elbow', 'knee', 'ankle']) for (const [n, f] of [['N', 'F'], ['F', 'N']]) {
        const p = a.P[k + n], q = b.P[k + f];
        assert.ok(dist(p, front ? [-q[0], q[1]] : q) < 1.5, `${id} ${k}${n} at ${u}: ${p.map(Math.round)} against ${q.map(Math.round)}`);
      }
    }
  }
});

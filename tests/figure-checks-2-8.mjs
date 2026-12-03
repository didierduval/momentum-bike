// Form checks for the figures of 2.8 (PLAN §1.1 H7–H9, §1.6 item 22, §8.4 #37–#58): js/figure/poses-2-8-*.js, in the
// shared harness's vocabulary (tests/figure-checks.mjs checkFigure: floorY, fixed, feetFixed, balance, spine, rise,
// ranges, measures and phase blocks), run by tests/figure.test.mjs with every other figure. Two more rules, as
// node:test cases registered on import:
//   loop    each figure's move against its exercise's tempo (js/core/exercises.js): the player times start → end with
//           tempo.up when the body or the hands rise or a band stretches (rig.js keyPhases `first`), else tempo.down,
//           then holds tempo.hold at the end pose; LOOP lists the seconds each figure must show — start → end, the
//           hold, end → start — so a figure whose lift reads as a lowering (or the other way) fails here.
//   sides   an each-side exercise's figure works one side, named in js/ui/strength-live.js DRAWN_SIDES (the near
//           limbs are the figure's right): the limb that works is read from the drawing.
// Alone: node --test tests/figure-checks-2-8.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keyPhases, util } from '../js/figure/rig.js';
import { figureById } from '../js/figure/poses.js';
import { CATALOGUE, exerciseById } from '../js/core/exercises.js';
import { DRAWN_SIDES } from '../js/ui/strength-live.js';

const { dist, wrap } = util;
const MAT = 1.6;

/** The figures of 2.8 and their checks (figure id = exercise id). */
export const CHECKS = Object.freeze({
  // ── 2.8.0 group A: the floor ──
  superman: { floorY: MAT, fixed: ['pelvisC'], ranges: { ankle: [-90, 45] },
    rise: { sho: [0.03, 0.4, 3, 12], wristN: [0.03, 0.4, 6, 20], ankleN: [0.03, 0.4, 4, 14] },
    flat: { at: 0.03, spine: [-1, 1] }, top: { at: 0.4, spine: [-25, -12], kneeN: [-1, 1] } },
  'prone-y-raise': { floorY: MAT, fixed: ['pelvisC', 'ankleN', 'ankleF'], ranges: { ankle: [-90, 45] },
    rise: { wristN: [0.03, 0.4, 5, 18] }, all: { shFwdN: [34, 36], shFwdF: [-36, -34], spine: [-8, 0.5] } },
  'lying-leg-raise': { floorY: MAT, fixed: ['chestLow'],
    measures: { heelGap: (s) => s.P.heelCN[1] - 2.6 - MAT },
    all: { kneeN: [-1, 1], kneeF: [-1, 1] }, low: { at: 0.03, heelGap: [0.5, 4] }, top: { at: 0.4, hipN: [75, 90] },
    rise: { hip: [0.03, 0.4, 0.3, 3] } },
  'single-leg-glute-bridge': { floorY: MAT, fixed: ['heelN', 'chestLow'], rise: { hip: [0.04, 0.47, 7, 12] },
    measures: { freeLeg: (s) => Math.abs(wrap(s.A.thighF - s.A.thighN)) },
    all: { kneeF: [-1, 1] }, top: { at: 0.47, hipN: [-6, 6], hipOffLine: [0, 1.5], freeLeg: [0, 2] },
    bottom: { at: 0.04, buttGap: [0, 1.5], freeLeg: [0, 2] } },
  // ── 2.8.0 group B: legs and push-ups ──
  'lateral-lunge': { ground: false, ranges: { knee: [-20, 100], el: [-90, 160] },
    measures: { feetPut: (s) => Math.max(dist(s.P.ankleN, [-27, 3.6]), dist(s.P.ankleF, [27, 3.6])) },
    all: { feetPut: [0, 1], lowest: [-0.9, 0.4], kneeF: [-1, 1], hipFwdF: [-1, 1] },
    middle: { at: 0.03, kneeN: [-1, 1], hipN: [27, 29] }, side: { at: 0.4, kneeN: [85, 100], hipFwdN: [54, 56], 'x.hip': [-19, -17] } },
  'jump-squat': { ground: 'once', spine: [-3, 3],
    squat: { at: 0.03, thighAbs: [-10, 10], kneeN: [100, 135], lowest: [-0.4, 0.4] },
    air: { at: 0.36, kneeN: [0, 8], lowest: [5, 12], 'y.wristN': [95, 130] }, sink: { at: 0.72, lowest: [-0.4, 0.4] } },
  'incline-push-up': { floorY: 0, fixed: ['toeCN', 'wristN'], bodyLine: 1.5, spine: [-1, 1],
    measures: { onBench: (s) => s.P.wristN[1] - 2.6 - 24, chestToBench: (s) => s.P.chestLow[1] - 24 },
    all: { onBench: [-0.1, 0.1] }, top: { at: 0.03, elN: [0, 15] }, bottom: { at: 0.4, elN: [80, 125], chestToBench: [1, 8] } },
  'pike-push-up': { floorY: MAT, fixed: ['toeCN', 'wristN'], spine: [-1, 1],
    measures: { headGap: (s) => s.P.crown[1] - 7 * 0 - MAT },
    all: { kneeN: [-1, 1], hipN: [90, 130] }, top: { at: 0.03, elN: [0, 20] }, bottom: { at: 0.4, elN: [60, 125], headGap: [0, 12] } },
  // ── 2.8.0 group C: the core and the band ──
  'bicycle-crunch': { floorY: MAT, fixed: ['butt'], all: { spine: [29, 31] },
    measures: { kneeToElbow: (s) => dist(s.P.kneeN, s.P.elbowF) },
    mid: { at: 0.03, twist: [-1, 1], kneeToElbow: [35, 50] },
    side: { at: 0.4, twist: [-36, -34], hipN: [100, 135], kneeF: [-10, 15], kneeToElbow: [0, 30] } },
  'russian-twist': { floorY: MAT, fixed: ['pelvisC', 'heelN', 'heelF'], all: { trunk: [129, 131], spine: [-1, 1] },
    mid: { at: 0.03, twist: [-1, 1], shFwdN: [-1, 1] }, side: { at: 0.4, twist: [-51, -49], shFwdN: [54, 56] } },
  'banded-face-pull': { feetFixed: true, balance: true, bandTaut: true, ranges: { elFwd: [-90, 150] },
    measures: { elbowHigh: (s) => s.P.elbowN[1] - s.P.sho[1], handByEar: (s) => Math.abs(s.P.fistN[1] - s.P.head[1]) },
    start: { at: 0.03, elN: [0, 10] }, end: { at: 0.4, elbowHigh: [-3, 3], handByEar: [0, 8], shFwdN: [79, 81] } },
  'band-triceps-extension': { feetFixed: true, balance: true, bandTaut: true, all: { uarmN: [-86, -82] },
    start: { at: 0.03, elN: [100, 125] }, end: { at: 0.4, elN: [-2, 8] } },
});

/** Seconds each figure shows: [start → end, held at the end, end → start] (the tips' and the research's pace). */
export const LOOP = Object.freeze({
  superman: [1, 2, 1],                   // lift, hold two seconds, lower
  'prone-y-raise': [1, 1, 2],            // lift, squeeze, lower slowly
  'lying-leg-raise': [1, 0, 2],          // legs up, lowered slowly
  'single-leg-glute-bridge': [1, 1, 1],  // as 2.0's glute bridge
  'lateral-lunge': [2, 0, 1],            // sit into the hip, push back up
  'jump-squat': [1, 0, 2],               // jump from the squat, land and sink back into it
  'incline-push-up': [2, 0, 1],          // as the push-up
  'pike-push-up': [2, 0, 1],
  'bicycle-crunch': [1, 1, 1],           // turn, squeeze, back to the middle
  'russian-twist': [1, 1, 1],
  'banded-face-pull': [1, 1, 2],         // pull, squeeze the shoulder blades, return slowly
  'band-triceps-extension': [1, 0, 2],   // push down, return slowly
});

/** The limb whose move names an each-side figure's side: 'N' (its right) or 'F' (its left), read from the drawing. */
export const WORKING = Object.freeze({
  // the planted foot works: the free (far) leg rides along with the hips
  'single-leg-glute-bridge': (at) => (dist(at(0.04).P.ankleF, at(0.47).P.ankleF) > 5
    && dist(at(0.04).P.ankleN, at(0.47).P.ankleN) < 0.5 ? 'N' : 'F'),
  // the knee that bends (the other leg stays straight)
  'lateral-lunge': (at) => (at(0.4).J.kneeN > 60 && Math.abs(at(0.4).J.kneeF) < 1 ? 'N' : 'F'),
  // the knee that comes in (the chest turns toward it: a twist below 0 turns toward the near side)
  'bicycle-crunch': (at) => (at(0.4).J.hipN > at(0.4).J.hipF + 40 && at(0.4).J.twist < -10 ? 'N' : 'F'),
  // the side the chest turns to
  'russian-twist': (at) => (at(0.4).J.twist < -10 ? 'N' : 'F'),
});

const ids = Object.keys(CHECKS);

test('2.8 figures: each one the catalogue holds is drawn, in its view, with checks; the rest wait for their release', () => {
  for (const x of CATALOGUE.filter((e) => ids.includes(e.id))) {
    assert.ok(figureById(x.fig), `${x.id} is drawn`);
    assert.equal(figureById(x.fig).view ?? 'side', x.view, x.id);
  }
  for (const id of ids) assert.ok(figureById(id), `${id}: checks for a figure no pose file draws`);
});

test('2.8 figures: the loop at the exercise\'s tempo — start → end, the hold, end → start (LOOP)', () => {
  assert.deepEqual(Object.keys(LOOP).sort(), [...ids].sort());
  for (const id of ids) {
    const x = exerciseById(id);
    if (!x) continue;
    const { first } = keyPhases(figureById(x.fig)), { down, up, hold } = x.tempo;
    const shown = first === 'up' ? [up, hold, down] : [down, hold, up];
    assert.deepEqual(shown, LOOP[id], `${id}: start → end is the tempo's "${first}"`);
  }
});

test('2.8 figures: an each-side exercise works the side DRAWN_SIDES names (the near limbs are its right)', () => {
  for (const x of CATALOGUE.filter((e) => ids.includes(e.id) && e.perSide)) {
    assert.ok(WORKING[x.id], `${x.id}: the limb that works is read from its drawing`);
    const limb = WORKING[x.id]((u) => figureById(x.fig).solve(u));
    assert.equal(DRAWN_SIDES[x.fig], limb === 'N' ? 'R' : 'L', x.id);
  }
});

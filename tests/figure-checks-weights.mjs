// Mini-band and dumbbell figures' checks (2.1 H3; ARCHITECTURE §10 D37, PLAN §1.2, §8.1, §8.4):
// js/figure/poses-weights.js — band lateral walk (front view), goblet squat, dumbbell Romanian deadlift, one-arm
// dumbbell row (a new figure: hand and knee on a chair, mirrored for the other side) — through the rig
// (js/figure/rig.js define + solve), sampled 240 times a loop, in the drawing's own geometry (front view: both sides
// unshifted; side view: the far limbs shifted as drawn). In order:
//   bar     the frozen pose format (≤ 1 KB, deep-frozen, no copy); the frozen 2.1 list's figure id, view and file and,
//           once F1's entry is in, the catalogue's id, view and kit (the exercise's equipment or one of its
//           alternatives, its chair or mat); constant bones; nothing NaN; ≤ 2 KB of drawn path data a frame; every
//           drawn point and dumbbell inside the view box; on the floor, every dumbbell clear of it; joint ranges; a
//           seamless loop without jumps; a held start pose at u = 0 and a held end pose, the key farthest from it;
//           authored pauses ≤ 0.2 of the loop (the player adds the tempo's hold); the loop at the catalogue's tempo
//           (until it is in, the usual rep's).
//   CHECKS  this pack's entries in the shared harness's vocabulary (tests/figure-checks.mjs checkFigure: floorY,
//           ground, fixed, feetFixed, balance, bandTaut, spine, rise, ranges, measures and phase blocks), run here by
//           checkFigure itself and by tests/figure.test.mjs; dev/figure-lab.html shows them live.
//   tips    each figure against its exercise's three tips (the exercises research behind PLAN §8.4, which F1 words
//           as ex.<id>.cue.1–3; a row group is named by F1's sentence once it is in en.js, else by the research's):
//     banded-lateral-walk         Band above the knees or ankles · Half squat, toes forward · Small steps, keep the
//                                 band tight
//     goblet-squat                Hold the weight at the chest, elbows down · Sit down between your heels · Chest
//                                 up, knees out
//     dumbbell-romanian-deadlift  Soft knees, hinge at the hips · Dumbbells slide down the thighs · Flat back, stand
//                                 tall by squeezing the glutes
//     one-arm-dumbbell-row        Hand and knee on a chair, back flat · Pull the dumbbell to the hip · Do not twist
//                                 the torso
// How the rig's props are used here, and why some checks widen the shared defaults:
// - The goblet squat holds ONE dumbbell upright at the chest with both hands. The rig draws a dumbbell across a
//   fist's forearm, so the far hand carries it with its forearm level (hidden behind the near arm and the bell) while
//   the near hand cups the top plate; the dumbbell stays upright at every phase (the keyed arm angles change in step).
// - The walk keeps both hands on the hips: seen from the front the forearm turns back in toward the body, about −85°
//   in the front view's elbow sign, so its spec widens that range to −90 (the shared −30 is an arms-out range). Its
//   loop steps out and back in place, so it closes without a jump; the trailing foot never moves.
// - The row kneels on a chair seat drawn as a stool: the far knee just inside its back edge, the far hand over its
//   front edge. A chair seat is shorter than that reach plus the shin, so the shin reaches back past the seat, held
//   level (a backrest would cut through it). The far side is shifted sideways only ([4, 0]), so the far knee and hand
//   sit on the seat as drawn. Hanging at the start, the dumbbell is beside the chair (drawn in front of it), as in a
//   side view.
// Pure checks (`genericChecks`, `tipChecks`, `specChecks`, `report` return rows, so a browser page can show them).
// Under Node the file also registers its node:test tests; tests/figure.test.mjs imports every
// tests/figure-checks-<pack>.mjs, so they run in the suite. Alone: node --test tests/figure-checks-weights.mjs
// (`node tests/figure-checks-weights.mjs --table` prints every row).
import { define, checkPoseDef, keyPhases, fit, frame, B, FOOT, FRONT, util, ex } from '../js/figure/rig.js';
import { POSES } from '../js/figure/poses-weights.js';
import { CATALOGUE } from '../js/core/exercises.js';
import { STRINGS } from '../js/i18n/en.js';
import { MEASURES as SHARED, RANGES, boneError, checkFigure, lineDev, lowest, pathChars } from './figure-checks.mjs';
import { EXERCISES_2_1 } from './exercises-2-1.mjs';

const { dist, wrap } = util;

/** The figure ids of this file: the catalogue's exercise ids (PLAN §8.4 #29–32), in tests/exercises-2-1.mjs order. */
export const FIGURE_IDS = Object.freeze(['banded-lateral-walk', 'goblet-squat', 'dumbbell-romanian-deadlift',
  'one-arm-dumbbell-row']);
/** Samples a loop. */
export const SAMPLES = 240;
/** Phases inside the held start and end poses (what a rest and the still pair show), and the walk's two mid-steps. */
export const PHASES = Object.freeze({
  'banded-lateral-walk': Object.freeze({ start: 0.03, end: 0.35, out: 0.18, back: 0.7 }),
  'goblet-squat': Object.freeze({ start: 0.04, end: 0.55 }),
  'dumbbell-romanian-deadlift': Object.freeze({ start: 0.04, end: 0.55 }),
  'one-arm-dumbbell-row': Object.freeze({ start: 0.03, end: 0.4 }),
});
/**
 * Each exercise's three tips as the exercises research gives them (PLAN §8.4) and the words F1's wording
 * (ex.<id>.cue.1–3) must keep for these rows to still check it: a tip that changes its meaning fails the tips test,
 * and its figure is looked at again.
 */
export const TIP_SOURCES = Object.freeze({
  'banded-lateral-walk': [['Band above the knees or ankles', ['band', 'knee']],
    ['Half squat, toes forward', ['squat', 'toe']], ['Small steps, keep the band tight', ['step', 'band']]],
  'goblet-squat': [['Hold the weight at the chest, elbows down', ['chest', 'elbow']],
    ['Sit down between your heels', ['heel']], ['Chest up, knees out', ['chest', 'knee']]],
  'dumbbell-romanian-deadlift': [['Soft knees, hinge at the hips', ['knee', 'hip']],
    ['Dumbbells slide down the thighs', ['thigh']], ['Flat back, stand tall by squeezing the glutes', ['back', 'glute']]],
  'one-arm-dumbbell-row': [['Hand and knee on a chair, back flat', ['knee', 'chair']],
    ['Pull the dumbbell to the hip', ['hip']], ['Do not twist the torso', ['twist']]],
});
/** The usual rep (PLAN §8.1: 2 s down, 1 s up), the loop's length until the catalogue's tempo is in (F1, 2.1). */
export const USUAL_REP = Object.freeze({ down: 2, up: 1, hold: 0 });
/** Each figure's first move from its start pose (the tempo phase it takes): the step out against the band and the
 * pull are the "up" (1 s), the lowering of the squat and the hinge the "down" (2 s). */
export const FIRST_MOVE = Object.freeze({ 'banded-lateral-walk': 'up', 'goblet-squat': 'down',
  'dumbbell-romanian-deadlift': 'down', 'one-arm-dumbbell-row': 'up' });
/** The kit PLAN §8.4 gives each exercise (equipment or its alternatives, props), checked until the catalogue has it. */
const PLAN_KIT = Object.freeze({
  'banded-lateral-walk': { equip: ['miniband'], props: [] },
  'goblet-squat': { equip: ['dumbbell', 'kettlebell'], props: [] },
  'dumbbell-romanian-deadlift': { equip: ['dumbbell'], props: [] },
  'one-arm-dumbbell-row': { equip: ['dumbbell'], props: ['chair'] },
});

const SIDES = ['N', 'F'];
const STAND = B.thigh + B.shin - FOOT.heel[1]; // the hip height standing on straight legs: 51.6
const PROP_TYPES = ['floor', 'shadow', 'mat', 'band', 'chair', 'dumbbell', 'kettlebell'];
const PARTS = ['uarm', 'farm', 'hand', 'thigh', 'shin', 'foot', 'pelvis', 'chest', 'neck', 'head'];
const EQUIP_PROP = { band: 'band', miniband: 'band', dumbbell: 'dumbbell', kettlebell: 'kettlebell' };
const NEEDS = { mat: ['mat'], chair: ['chair'], wall: ['wall'] }; // a catalogue prop → the rig props that draw it
const FEET = ['heelN', 'toeCN', 'heelF', 'toeCF'];

// ── geometry ──────────────────────────────────────────────────────────────────────────────────────────────────────
const f2 = (v) => (typeof v === 'number' ? (Math.round(v * 100) / 100).toString() : String(v));
const sample = (fig) => Array.from({ length: SAMPLES }, (_, i) => fig.solve(i / SAMPLES));
const within = (S, a, b) => S.filter((_, i) => i / SAMPLES >= a - 1e-9 && i / SAMPLES <= b + 1e-9);
const moveBetween = (a, b) => Math.max(...Object.keys(a.P).map((k) => dist(a.P[k], b.P[k])));
const driftOf = (S, k) => Math.max(...S.map((s) => dist(s.P[k], S[0].P[k])));
const maxDrift = (S, keys) => Math.max(...keys.map((k) => driftOf(S, k)));
const monotonic = (vals, dir = 1) => vals.every((v, i) => i === 0 || dir * (v - vals[i - 1]) >= -1e-6);
const propsOf = (fig, type) => (fig.props || []).filter((p) => p.type === type);
const propOf = (fig, type) => propsOf(fig, type)[0];
const exerciseOf = (id) => CATALOGUE.find((x) => x.fig === id) || null;
const frozenOf = (id) => EXERCISES_2_1.find((x) => x.id === id) || null;
const isDeepFrozen = (o) => !o || typeof o !== 'object' || (Object.isFrozen(o) && Object.values(o).every(isDeepFrozen));
/** The share of the loop in which a value rises and in which it falls (steps under `eps` count as still). */
function riseFall(vals, eps = 1e-3) {
  let up = 0, down = 0;
  vals.forEach((v, i) => {
    const d = vals[(i + 1) % vals.length] - v;
    if (d > eps) up += 1; else if (d < -eps) down += 1;
  });
  return { up: up / vals.length, down: down / vals.length };
}
/** The share of the loop the keys hold a pose still (consecutive keys, cyclically, that both solve to it). */
function pauseShare(fig, pose) {
  const ts = fig.keys.map(([t]) => t), same = (u) => moveBetween(fig.solve(u), pose) < 0.05;
  let share = 0;
  ts.forEach((t, i) => {
    const next = i + 1 < ts.length ? ts[i + 1] : ts[0] + 1;
    if (same(t) && same(next % 1)) share += next - t;
  });
  return share;
}
/** A body point as drawn: in the side view the far limbs are shifted (rig.js farLegOff / farArmOff, no twist here). */
function drawn(s, fig, k) {
  if (fig.view === 'front') return s.P[k];
  const leg = fig.far || [4.5, 1.4], arm = fig.farArm || leg;
  const o = /^(sho|elbow|wrist|fist|fingers)F$/.test(k) ? arm : /F$/.test(k) ? leg : [0, 0];
  return [s.P[k][0] + o[0], s.P[k][1] + o[1]];
}
const PLATE = [[-2.4, -5.3], [2.4, -5.3], [2.4, 5.3], [-2.4, 5.3], [0, 5.3], [0, -5.3]]; // a plate's outline points
/** A dumbbell prop as drawn (rig.js PROPS.dumbbell): the handle across the fist's forearm, the plates at ±7.6 along
 * it, each 4.8 along the handle by 10.6 across. */
function dumbbellOf(s, fig, pr) {
  const side = /F$/.test(pr.hand || 'fistN') ? 'F' : 'N', c = drawn(s, fig, pr.hand || 'fistN');
  const a = ((s.A['farm' + side] + 90) * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
  const loc = (x, y) => [c[0] + ca * x - sa * y, c[1] + sa * x + ca * y];
  const corners = [];
  for (const px of [-7.6, 7.6]) for (const [dx, dy] of PLATE) corners.push(loc(px + dx, dy));
  return { c, top: loc(7.6, 0), bottom: loc(-7.6, 0), corners };
}
/** Distance from p to the segment a–b, and where along it (0..1). */
function segDist(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)));
  return [Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy), t];
}
/** The gap from a point to a tapered capsule (centre a radius ra to centre b radius rb); negative inside. */
function capsuleGap(p, a, ra, b, rb) {
  const [d, t] = segDist(p, a, b);
  return d - (ra + (rb - ra) * t);
}
/** The torso's side-view hull: pelvis to waist to chest (rig.js parts). */
const torsoGap = (s, p) => Math.min(capsuleGap(p, s.P.pelvisC, B.rPelvis, s.P.waistC, B.rWaist),
  capsuleGap(p, s.P.waistC, B.rWaist, s.P.chestC, B.rChest));
/** The leg's centre line at height y (thigh, then shin), x; null when y is outside it. */
function legXAt(s, k, y) {
  for (const [a, b] of [[s.P.hip, s.P['knee' + k]], [s.P['knee' + k], s.P['ankle' + k]]]) {
    if ((y - a[1]) * (y - b[1]) <= 0 && a[1] !== b[1]) return a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]);
  }
  return null;
}
/** The chair's seat (rig.js PROPS.chair): [x0, x1], its top y and its backrest side. */
function seatOf(fig) {
  const c = propOf(fig, 'chair');
  if (!c) return null;
  const y = c.y ?? 25, d = c.d ?? 24, dir = (c.back ?? -1) || -1, x1 = c.x + dir * d;
  return { x0: Math.min(c.x, x1), x1: Math.max(c.x, x1), y, back: c.back ?? -1 };
}
const footLow = (s, k) => Math.min(s.P['heelC' + k][1] - B.rHeel, s.P['toeC' + k][1] - B.rToe);
const bell = (s, fig) => dumbbellOf(s, fig, propOf(fig, 'dumbbell'));

// ── measures (sol, fig, ctx) → number | boolean, for CHECKS and the tips ────────────────────────────────────────────
/** Measures of this pack's phase checks (the shared harness reads them from each spec's `measures`). */
export const MEASURES = Object.freeze({
  // the walk (front view; N is the figure's right, image left): the band at the knees, the knees over the feet
  bandStretch: (s, fig) => { const b = propOf(fig, 'band'); return dist(s.P[b.from], s.P[b.to]) / b.rest; },
  // ≥ 0: each knee over or outside its foot
  kneesOut: (s) => Math.min(s.P.ankleN[0] - s.P.kneeN[0], s.P.kneeF[0] - s.P.ankleF[0]),
  squatDepth: (s) => STAND - s.P.hip[1],
  footLiftN: (s, fig, c) => footLow(s, 'N') - c.floorY,
  footLiftF: (s, fig, c) => footLow(s, 'F') - c.floorY,
  feetFlat: (s) => Math.max(...SIDES.map((k) => Math.abs(wrap(s.A['foot' + k])))),
  pelvisLevel: (s) => Math.abs(s.P.hipN[1] - s.P.hipF[1]),
  handsOnHips: (s) => Math.max(Math.abs(s.P.fistN[0] - (s.P.hipN[0] - FRONT.rHip)),
    Math.abs(s.P.fistF[0] - (s.P.hipF[0] + FRONT.rHip))),
  handsAtWaist: (s) => (s.P.fistN[1] + s.P.fistF[1]) / 2 - s.P.hip[1],
  // the goblet squat: one dumbbell upright at the chest, carried by the far hand, the near hand on its top plate
  bellTilt: (s) => Math.abs(wrap(s.A.farmF)), // the far forearm level: the dumbbell upright
  topPlateToShoulder: (s, fig) => bell(s, fig).top[1] - s.P.sho[1],
  bellAboveWaist: (s, fig) => bell(s, fig).c[1] - s.P.waist[1],
  handOnTopPlate: (s, fig) => dist(s.P.fistN, bell(s, fig).top),
  bellClearOfTorso: (s, fig) => Math.min(...bell(s, fig).corners.map((p) => torsoGap(s, p))),
  // the dumbbell's lowest corner vs the near thigh (it may rest on it: it sits between the knees)
  bellOverThigh: (s, fig) => Math.min(...bell(s, fig).corners.map((p) => capsuleGap(p, s.P.hip, B.rThigh[0], s.P.kneeN,
    B.rThigh[1]))),
  elbowBelowHands: (s) => s.P.fistN[1] - s.P.elbowN[1],
  upperArmDown: (s) => wrap(s.A.uarmN),
  hipBelowKnee: (s) => s.P.kneeN[1] - s.P.hip[1],
  // the Romanian deadlift: the dumbbells close to the legs, the arms long
  bellsOnLegs: (s) => { const x = legXAt(s, 'N', s.P.fistN[1]); return x === null ? 99 : Math.abs(s.P.fistN[0] - x); },
  fistOverKnee: (s) => s.P.fistN[1] - s.P.kneeN[1],
  armsVertical: (s) => Math.max(...SIDES.map((k) => Math.abs(wrap(s.A['uarm' + k] + 90)))),
  // the row: hand and knee on the seat (as drawn), the dumbbell to the hip, the trunk still and square
  kneeOnSeat: (s, fig) => drawn(s, fig, 'kneeF')[1] - B.rThigh[1] - seatOf(fig).y,
  palmOnSeat: (s, fig) => drawn(s, fig, 'wristF')[1] - B.rPalm - seatOf(fig).y,
  kneeOverSeat: (s, fig) => { const z = seatOf(fig), x = drawn(s, fig, 'kneeF')[0]; return Math.min(x - z.x0, z.x1 - x); },
  palmOverSeat: (s, fig) => { const z = seatOf(fig), x = drawn(s, fig, 'wristF')[0]; return Math.min(x - z.x0, z.x1 - x); },
  shinAlongSeat: (s) => Math.abs(wrap(s.A.shinF - 180)),
  supportArmPlumb: (s) => Math.abs(wrap(s.A.uarmF + 90)),
  bellToHipX: (s) => s.P.fistN[0] - s.P.hip[0],
  bellToHipY: (s) => s.P.fistN[1] - s.P.hip[1],
  forearmPlumb: (s) => Math.abs(wrap(s.A.farmN + 90)),
  elbowAboveBackBy: (s) => -lineDev(s.P.elbowN, s.P.hip, s.P.sho) - B.rChest,
  upperArmAboveBack: (s) => -wrap(s.A.uarmN - s.A.trunk - 180), // + the upper arm points back above the back line
  shouldersSquare: (s) => dist(s.P.shoN, s.P.shoF),
});

const freezeSpec = (o) => {
  for (const v of Object.values(o)) if (v && typeof v === 'object' && v !== MEASURES) freezeSpec(v);
  return Object.freeze(o);
};
const LW = PHASES['banded-lateral-walk'], GS = PHASES['goblet-squat'], RDL = PHASES['dumbbell-romanian-deadlift'];
const ROW = PHASES['one-arm-dumbbell-row'];

/** Per figure, in the shared harness's vocabulary (tests/figure-checks.mjs). */
export const CHECKS = freezeSpec({
  'banded-lateral-walk': { bandTaut: true, fixed: ['heelF', 'toeCF'], spine: [-1, 1], ranges: { el: [-90, 160] },
    measures: MEASURES,
    narrow: { at: LW.start, bandStretch: [1.05, 1.3], feetApart: [13, 18], footLiftN: [-0.4, 0.4] },
    stepping: { at: LW.out, footLiftN: [1.2, 3.5], footLiftF: [-0.4, 0.4] },
    wide: { at: LW.end, bandStretch: [1.5, 2.2], feetApart: [24, 32], footLiftN: [-0.4, 0.4] },
    all: { kneesOut: [-0.5, 3], squatDepth: [6, 16], kneeFwdN: [50, 80], kneeFwdF: [50, 80], hipFwdN: [35, 55],
      hipFwdF: [35, 55], feetFlat: [0, 1], pelvisLevel: [0, 0.01], neck: [-1, 1], twist: [-1, 1] } },
  'goblet-squat': { feetFixed: true, balance: true, spine: [-1, 1], measures: MEASURES,
    top: { at: GS.start, kneeN: [0, 12], hipN: [-5, 8], trunk: [88, 92] },
    bottom: { at: GS.end, hipBelowKnee: [0, 8], trunk: [64, 76], kneePastToe: [-2, 6], kneeN: [120, 145] },
    all: { bellTilt: [0, 2], handOnTopPlate: [0, 4.5], topPlateToShoulder: [-6, 2], bellClearOfTorso: [0, 9],
      elbowBelowHands: [6, 20], upperArmDown: [-115, -60], neck: [-15, 5] } },
  'dumbbell-romanian-deadlift': { feetFixed: true, balance: true, spine: [-1, 1], measures: MEASURES,
    top: { at: RDL.start, hipN: [0, 6], kneeN: [3, 12], trunk: [89, 91] },
    bottom: { at: RDL.end, hipN: [75, 100], kneeN: [15, 30], trunk: [30, 42], fistOverKnee: [0, 8] },
    all: { kneeN: [3, 30], shinFromVertical: [0, 8], elN: [-1, 1], elF: [-1, 1], armsVertical: [0, 15],
      bellsOnLegs: [0, 10], neck: [-1, 1] } },
  'one-arm-dumbbell-row': { fixed: ['heelN', 'toeCN', 'kneeF', 'wristF', 'hip', 'sho', 'head'], spine: [-1, 1],
    measures: MEASURES,
    start: { at: ROW.start, elN: [0, 15] },
    end: { at: ROW.end, elN: [80, 100], elbowAboveBack: true, forearmPlumb: [0, 5], bellToHipX: [0, 16] },
    all: { kneeOnSeat: [-0.4, 0.4], palmOnSeat: [-0.4, 0.4], kneeOverSeat: [0, 30], palmOverSeat: [0, 30],
      trunk: [10, 25], neck: [-1, 1], twist: [0, 0], elF: [0, 15], shinAlongSeat: [0, 8] } },
});

// ── rows ──────────────────────────────────────────────────────────────────────────────────────────────────────────
/** @typedef {{ group: string, check: string, value: string, want: string, ok: boolean }} CheckRow */
function rowsFor() {
  /** @type {CheckRow[]} */
  const rows = [];
  const range = (group, check, v, lo, hi) => rows.push({ group, check, value: f2(v), want: `[${lo}, ${hi}]`,
    ok: Number.isFinite(v) && v >= lo && v <= hi });
  const span = (group, check, vals, lo, hi) => {
    const a = Math.min(...vals), b = Math.max(...vals);
    rows.push({ group, check, value: `${f2(a)}..${f2(b)}`, want: `[${lo}, ${hi}]`, ok: a >= lo && b <= hi });
  };
  const truth = (group, check, v, detail = '') => rows.push({ group, check, value: detail || String(!!v),
    want: 'true', ok: !!v });
  return { rows, range, span, truth };
}

/** The catalogue's tempo for a figure, else the usual rep (until F1's 2.1 entries are in). */
const tempoOf = (id) => exerciseOf(id)?.tempo ?? USUAL_REP;

/**
 * The bar every figure of this pack meets (PLAN §8.1): format, catalogue, size, numbers, path data, view box,
 * surface, joint ranges, the loop, held start and end poses, and the tempo.
 * @param {import('../js/figure/rig.js').PoseDef} def
 * @returns {CheckRow[]}
 */
export function genericChecks(def) {
  const { rows, range, span, truth } = rowsFor();
  const G = 'bar';
  const problems = checkPoseDef(def);
  truth(G, 'a sound PoseDef (rig.checkPoseDef)', problems.length === 0, problems.join('; ') || 'true');
  truth(G, 'a figure id of this pack (an exercise id of PLAN §8.4)', FIGURE_IDS.includes(def.id), def.id);
  const x = exerciseOf(def.id), fr = frozenOf(def.id), view = def.view ?? 'side';
  // the frozen 2.1 list (S0) holds every id, view and pose file; the catalogue entry follows with F1
  truth(G, 'the frozen 2.1 list draws this exercise with this figure, in this file', fr?.fig === def.id &&
    fr?.file === 'js/figure/poses-weights.js', fr ? `${fr.fig} · ${fr.file}` : 'none');
  truth(G, 'in the frozen view', fr?.view === view, `${view} (frozen ${fr?.view})`);
  if (x) {
    truth(G, 'the catalogue draws this exercise with this figure (fig = id)', x.id === def.id, x.id);
    truth(G, 'in the catalogue\'s view', x.view === view, `${view} (catalogue ${x.view})`);
  }
  const kinds = (def.props || []).map((p) => p.type);
  const kit = x ? { equip: [x.equip, ...(x.equipAlt || [])], props: x.props || [] } : PLAN_KIT[def.id];
  truth(G, 'props: a floor, and only a shadow, a mat, a band, a chair or weights', kinds.includes('floor') &&
    kinds.every((k) => PROP_TYPES.includes(k)), kinds.join(' '));
  const gear = kit.equip.map((k) => EQUIP_PROP[k]).filter(Boolean);
  truth(G, `the exercise's equipment drawn (${x ? 'catalogue' : 'PLAN §8.4'}: ${kit.equip.join(' or ')})`,
    !gear.length || gear.some((k) => kinds.includes(k)), kinds.join(' '));
  const needs = kit.props.filter((k) => NEEDS[k]);
  truth(G, `its props drawn (${needs.join(' ') || 'none'})`, needs.every((k) => NEEDS[k].some((p) => kinds.includes(p))),
    kinds.join(' '));
  truth(G, 'focus names the rig\'s parts', (def.focus || []).every((p) => PARTS.includes(p.replace(/[NF]$/, ''))),
    (def.focus || []).join(' ') || 'none');
  truth(G, 'no copy in a pose (names and tips are ex.<id>.* keys)',
    ['name', 'kit', 'dose', 'cues', 'check', 'label'].every((k) => !(k in def)));
  range(G, 'pose definition, characters of JSON (≤ 1 KB raw)', JSON.stringify(def).length, 1, 1024);
  truth(G, 'deep-frozen', isDeepFrozen(def));

  const fig = define(def), S = sample(fig), ph = keyPhases(fig), tempo = tempoOf(def.id);
  truth(G, 'every point finite',
    S.every((s) => Object.values(s.P).every((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]))));
  range(G, 'constant bones, each limb foreshortened by its tilt (max error)', Math.max(...S.map(boneError)), 0, 1e-6);
  let reach = 0;
  for (const s of S) {
    for (const [l, t] of Object.entries(s.q.ik)) {
      reach = Math.max(reach, dist(s.P[(l.startsWith('arm') ? 'wrist' : 'ankle') + l.slice(-1)], t));
    }
  }
  range(G, 'IK targets reached (max miss)', reach, 0, 0.01);
  const vb = fit(fig);
  let chars = 0, bad = false, outside = 0;
  for (let i = 0; i < 24; i += 1) {
    const els = frame(fig, i / 24, 'fgx', vb);
    chars = Math.max(chars, pathChars(els));
    if (els.some((e) => /NaN|Infinity|undefined/.test(Object.values(e.a).join(' ')))) bad = true;
  }
  truth(G, 'no NaN, Infinity or undefined in a frame', !bad);
  range(G, 'drawn path data a frame, chars (knockout copies aside)', chars, 1, 2048);
  const inBox = (p) => Math.max(vb[0] - p[0], p[0] - (vb[0] + vb[2]), vb[1] - p[1], p[1] - (vb[1] + vb[3]));
  for (const s of S) {
    for (const k of Object.keys(s.P)) outside = Math.max(outside, inBox(drawn(s, fig, k)));
    for (const pr of propsOf(fig, 'dumbbell')) {
      for (const p of dumbbellOf(s, fig, pr).corners) outside = Math.max(outside, inBox(p));
    }
  }
  range(G, 'every drawn point and dumbbell inside the view box (max overshoot)', Math.max(0, outside), 0, 0);
  span(G, 'lowest point vs the floor, every phase', S.map((s) => lowest(s, fig)), -0.4, 0.4);
  const bells = propsOf(fig, 'dumbbell');
  if (bells.length) {
    range(G, 'every dumbbell clear of the floor, every phase (its lowest plate corner)', Math.min(...S.flatMap((s) =>
      bells.map((pr) => Math.min(...dumbbellOf(s, fig, pr).corners.map((p) => p[1]))))), 0, 99);
  }
  const ranges = { ...RANGES[view], ...(CHECKS[def.id]?.ranges || {}) };
  for (const [j, [lo, hi]] of Object.entries(ranges)) {
    for (const k of ['spine', 'neck', 'twist'].includes(j) ? [j] : SIDES.map((s) => j + s)) {
      if (Object.hasOwn(S[0].J, k)) span(G, `${k} range`, S.map((s) => s.J[k]), lo, hi);
    }
  }
  range(G, 'seamless loop: u = 0 vs u → 1 (max distance)', moveBetween(fig.solve(0), fig.solve(1 - 1e-9)), 0, 1e-3);
  range(G, `no jumps: max move between samples (1/${SAMPLES} loop)`,
    Math.max(...S.map((s, i) => moveBetween(s, S[(i + 1) % SAMPLES]))), 0, 3);
  const P = PHASES[def.id];
  truth(G, 'a moving figure: start and end phases here (PHASES), not a hold', !!P && !ph.hold);
  if (!P || ph.hold) return rows;
  range(G, 'the start phase lies in the held start pose (its plateau)', ((P.start - ph.s0 + 1) % 1), 0.005,
    ph.s1 - ph.s0 - 0.005);
  range(G, 'the end phase lies in the held end pose (its plateau)', P.end - ph.e0, 0.005, ph.e1 - ph.e0 - 0.005);
  range(G, 'u = 0 is in the held start pose (max move to the start phase)',
    moveBetween(fig.solve(0), fig.solve(P.start)), 0, 0.05);
  const far = fig.keys.map(([u]) => moveBetween(fig.solve(u), S[0])), endMove = moveBetween(fig.solve(P.end), S[0]);
  range(G, 'the end pose is the key farthest from the start (max other key − end)', Math.max(...far) - endMove, -99, 1e-6);
  range(G, 'no frame strays farther than the end pose (max frame − end)',
    Math.max(...S.map((s) => moveBetween(s, S[0]))) - endMove, -99, 1e-6);
  range(G, 'authored pause at the start pose (share of the loop)', pauseShare(fig, fig.solve(P.start)), 0.04, 0.2);
  range(G, 'authored pause at the end pose (share of the loop)', pauseShare(fig, fig.solve(P.end)), 0.04, 0.2);
  const cycle = (tempo.down + tempo.up + tempo.hold) * 1000, whose = exerciseOf(def.id) ? 'catalogue\'s' : 'usual rep\'s';
  range(G, `loop at the ${whose} tempo, ms (down + up + hold)`, def.dur, cycle, cycle);
  truth(G, `the first move is the tempo's "${FIRST_MOVE[def.id]}" (rig.keyPhases)`, ph.first === FIRST_MOVE[def.id],
    ph.first);
  return rows;
}

// ── the tips, figure by figure ──────────────────────────────────────────────────────────────────────────────────────
/** F1's tip n of an exercise without its full stop, or null while en.js does not have it. */
const cueOf = (id, n) => {
  const v = STRINGS[`ex.${id}.cue.${n}`];
  return typeof v === 'string' && v.endsWith('.') ? v.slice(0, -1) : null;
};
/** The name of the rows that check tip n of an exercise: F1's sentence once it is in en.js, else the research's. */
export const tipLabel = (id, n) => cueOf(id, n) ?? TIP_SOURCES[id][n - 1][0];

const M = MEASURES;
const ON_FLOOR = { floorY: 0 };
const TIPS = {
  'banded-lateral-walk'(fig, S, t) {
    const [BAND, SQUAT, STEPS] = [1, 2, 3].map((n) => tipLabel('banded-lateral-walk', n));
    const a = fig.solve(LW.start), z = fig.solve(LW.end), out = fig.solve(LW.out), back = fig.solve(LW.back);
    const band = propOf(fig, 'band'), st = S.map((s) => M.bandStretch(s, fig)), ph = keyPhases(fig);
    t.truth(BAND, 'a mini-band around both legs at the knees', band?.from === 'kneeN' && band?.to === 'kneeF',
      `${band?.from}–${band?.to}`);
    t.range(BAND, 'never slack (min stretch)', Math.min(...st), 1.05, 9);
    t.range(BAND, 'start: taut already (stretch)', M.bandStretch(a, fig), 1.05, 1.3);
    t.range(BAND, 'end: stretched by the step (stretch)', M.bandStretch(z, fig), 1.5, 2.2);
    t.range(BAND, 'still visible at full stretch (drawn width)', (band?.w || 2.8) * Math.sqrt(1 / Math.max(...st)), 1.6, 3);
    t.span(SQUAT, 'the hips low all the way: a half squat (hips below standing)', S.map(M.squatDepth), 6, 16);
    for (const k of SIDES) {
      t.span(SQUAT, `knee ${k} bent toward the viewer, every phase (deg)`, S.map((s) => s.J['kneeFwd' + k]), 50, 80);
      t.span(SQUAT, `hip ${k} flexed toward the viewer, every phase (deg)`, S.map((s) => s.J['hipFwd' + k]), 35, 55);
    }
    t.span(SQUAT, 'knees out: each knee over or outside its foot, every phase', S.map(M.kneesOut), -0.5, 3);
    t.span(SQUAT, 'toes forward: the feet flat and square (foot angle), every phase', S.map(M.feetFlat), 0, 1);
    t.range(SQUAT, 'toes forward: no more than the rig\'s natural turn-out (deg)', FRONT.toeOut, 0, 20);
    t.span(SQUAT, 'the trunk tall: no side bend, no twist, the head level', S.map((s) => Math.max(Math.abs(s.J.spine),
      Math.abs(s.J.twist), Math.abs(s.J.neck))), 0, 1);
    t.span(SQUAT, 'the pelvis level (hip joints at one height)', S.map(M.pelvisLevel), 0, 0.01);
    t.span(SQUAT, 'hands on the hips (fist at the pelvis\'s side)', S.map(M.handsOnHips), 0, 2);
    t.span(SQUAT, 'hands at the hips\' height (above the hip joints)', S.map(M.handsAtWaist), 0, 10);
    const stepW = dist(z.P.ankleN, z.P.ankleF) - dist(a.P.ankleN, a.P.ankleF);
    t.range(STEPS, 'a small step: the feet spread by about a foot\'s length (units)', stepW, 8, 16);
    t.range(STEPS, 'start: feet a little wider than the hips (ankles ÷ hip joints apart)',
      dist(a.P.ankleN, a.P.ankleF) / (2 * FRONT.hipW), 1.3, 2);
    t.range(STEPS, 'the trailing foot stays planted (max drift of heel and toes)', maxDrift(S, ['heelF', 'toeCF']), 0, 0.05);
    t.range(STEPS, 'the leading foot lifts off a little to step out (gap at mid-step)', M.footLiftN(out, fig, ON_FLOOR),
      1.2, 3.5);
    t.range(STEPS, 'and to step back (gap at mid-step)', M.footLiftN(back, fig, ON_FLOOR), 1.2, 3.5);
    t.range(STEPS, 'it lands at both ends (gap at the start and end)', Math.max(Math.abs(M.footLiftN(a, fig, ON_FLOOR)),
      Math.abs(M.footLiftN(z, fig, ON_FLOOR))), 0, 0.4);
    t.range(STEPS, 'the body moves over the step (pelvis shift ÷ step)', (a.P.hip[0] - z.P.hip[0]) / stepW, 0.4, 0.6);
    t.truth(STEPS, 'the band stretches all the way out',
      monotonic(within(S, ph.s1, ph.e0).map((s) => M.bandStretch(s, fig))));
    t.truth(STEPS, 'and eases all the way back, never slack',
      monotonic(within(S, ph.e1, 1).map((s) => M.bandStretch(s, fig)), -1));
    const rf = riseFall(st);
    t.range(STEPS, 'the step back takes longer than the step out (ratio)', rf.down / rf.up, 1.5, 3.5);
    t.truth(STEPS, 'the step out is the tempo\'s "up", the controlled step back its "down"', ph.first === 'up', ph.first);
  },
  'goblet-squat'(fig, S, t) {
    const [HOLD, SIT, CHEST] = [1, 2, 3].map((n) => tipLabel('goblet-squat', n));
    const a = fig.solve(GS.start), z = fig.solve(GS.end), db = propOf(fig, 'dumbbell'), ph = keyPhases(fig);
    t.truth(HOLD, 'one dumbbell, held in front (not a far-side one)', propsOf(fig, 'dumbbell').length === 1 && !db.far,
      String(propsOf(fig, 'dumbbell').length));
    t.span(HOLD, 'the dumbbell upright, every phase (tilt, deg)', S.map(M.bellTilt), 0, 2);
    t.span(HOLD, 'at the chest: its top plate at shoulder height, every phase',
      S.map((s) => M.topPlateToShoulder(s, fig)), -6, 2);
    t.span(HOLD, 'at the chest: its middle above the waist, every phase', S.map((s) => M.bellAboveWaist(s, fig)), 2, 20);
    t.span(HOLD, 'both hands on it: the near hand cups the top plate, every phase',
      S.map((s) => M.handOnTopPlate(s, fig)), 0, 4.5);
    t.span(HOLD, 'close in front of the chest, never through it (gap)', S.map((s) => M.bellClearOfTorso(s, fig)), 0, 9);
    t.span(HOLD, 'elbows down: below the hands, every phase', S.map(M.elbowBelowHands), 6, 20);
    t.span(HOLD, 'elbows down: the upper arm hangs (world angle), every phase', S.map(M.upperArmDown), -115, -60);
    t.range(HOLD, 'bottom: the dumbbell rests above the thighs at most (gap to the near thigh)', M.bellOverThigh(z, fig),
      -1.5, 9);
    t.range(SIT, 'deep: the hips below the knees at the bottom', M.hipBelowKnee(z), 0, 8);
    t.range(SIT, 'the hips sink a long way (drop)', a.P.hip[1] - z.P.hip[1], 28, 40);
    t.range(SIT, 'down between the heels, not back: hips drop ÷ hips back',
      (a.P.hip[1] - z.P.hip[1]) / (a.P.hip[0] - z.P.hip[0]), 3, 9);
    t.range(SIT, 'the hips end close behind the heels (hip joint behind the heel)', -z.P.hip[0], 0, 9);
    t.range(SIT, 'whole feet down, heels planted (max drift)', maxDrift(S, FEET), 0, 1e-6);
    t.span(SIT, 'feet flat, every phase (foot angle)', S.map((s) => Math.abs(wrap(s.A.footN))), 0, 1);
    t.range(SIT, 'top: standing tall (knee)', a.J.kneeN, 0, 12);
    t.truth(SIT, 'the lowering is the tempo\'s "down" (2 s), standing up its "up" (1 s)', ph.first === 'down', ph.first);
    const rf = riseFall(S.map((s) => s.P.hip[1]));
    t.range(SIT, 'lowering slower than standing up (ratio)', rf.down / rf.up, 1, 2);
    t.range(CHEST, 'chest up at the bottom: the trunk leans 25° at most (trunk, deg)', z.A.trunk, 65, 76);
    t.span(CHEST, 'chest up all the way: the back straight (spine)', S.map((s) => s.J.spine), -1, 1);
    t.span(CHEST, 'the head up and in line (neck)', S.map((s) => s.J.neck), -15, 5);
    t.range(CHEST, 'knees out: forward over the toes at the bottom (knee past the toe tip)', SHARED.kneePastToe(z), -2, 6);
    t.range(CHEST, 'the knees bend deep at the bottom (knee)', z.J.kneeN, 120, 145);
  },
  'dumbbell-romanian-deadlift'(fig, S, t) {
    const [HINGE, SLIDE, BACK] = [1, 2, 3].map((n) => tipLabel('dumbbell-romanian-deadlift', n));
    const a = fig.solve(RDL.start), z = fig.solve(RDL.end), ph = keyPhases(fig), bells = propsOf(fig, 'dumbbell');
    t.range(HINGE, 'a hinge: the hips flex to about 90° at the bottom (hip)', z.J.hipN, 75, 100);
    t.span(HINGE, 'soft knees, every phase (knee, never a squat)', S.map((s) => s.J.kneeN), 3, 30);
    t.span(HINGE, 'the shins stay near vertical (deg off vertical), every phase', S.map(SHARED.shinFromVertical), 0, 8);
    t.range(HINGE, 'the hips go back (travel)', a.P.hip[0] - z.P.hip[0], 8, 16);
    t.range(HINGE, 'and barely down (drop)', a.P.hip[1] - z.P.hip[1], 0, 5);
    t.range(HINGE, 'the trunk tips well forward at the bottom (trunk, deg)', z.A.trunk, 30, 42);
    t.range(HINGE, 'whole feet down, planted (max drift)', maxDrift(S, FEET), 0, 1e-6);
    t.truth(HINGE, 'the hinge down is the tempo\'s "down" (2 s), standing up its "up" (1 s)', ph.first === 'down',
      ph.first);
    t.truth(SLIDE, 'a dumbbell in each hand, the far one behind', bells.length === 2 &&
      bells.some((p) => p.hand === 'fistF' && p.far) && bells.some((p) => p.hand === 'fistN' && !p.far));
    t.span(SLIDE, 'close to the legs all the way (fist to the leg line, the bell\'s half length at most)',
      S.map(M.bellsOnLegs), 0, 10);
    t.range(SLIDE, 'start: at the thighs (fist between the knee and the hip)',
      (a.P.fistN[1] - a.P.kneeN[1]) / (a.P.hip[1] - a.P.kneeN[1]), 0.5, 1);
    t.range(SLIDE, 'bottom: down to the knees (fist over the knee)', M.fistOverKnee(z), 0, 8);
    t.truth(SLIDE, 'down all the way while hinging (fist height falls)',
      monotonic(within(S, ph.s1, ph.e0).map((s) => s.P.fistN[1]), -1));
    t.span(SLIDE, 'the arms long and hanging (elbow), every phase',
      S.map((s) => Math.max(Math.abs(s.J.elN), Math.abs(s.J.elF))), 0, 1);
    t.span(SLIDE, 'the arms near vertical (deg off vertical), every phase', S.map(M.armsVertical), 0, 15);
    t.span(BACK, 'a flat back, every phase (spine)', S.map((s) => s.J.spine), -1, 1);
    t.span(BACK, 'the neck in line with the back, every phase', S.map((s) => s.J.neck), -1, 1);
    t.range(BACK, 'stand tall at the top: hips straight (hip)', a.J.hipN, 0, 6);
    t.range(BACK, 'stand tall at the top: the trunk upright (deg)', a.A.trunk, 89, 91);
    t.range(BACK, 'stand tall at the top: knees nearly straight (knee)', a.J.kneeN, 3, 12);
    t.range(BACK, 'the hips come all the way through (hip at the top − bottom, deg)', z.J.hipN - a.J.hipN, 70, 100);
  },
  'one-arm-dumbbell-row'(fig, S, t) {
    const [SUPPORT, PULL, TWIST] = [1, 2, 3].map((n) => tipLabel('one-arm-dumbbell-row', n));
    const a = fig.solve(ROW.start), z = fig.solve(ROW.end), seat = seatOf(fig), ph = keyPhases(fig);
    t.truth(SUPPORT, 'a chair seat to kneel on (no backrest drawn: the shin reaches back past it)', !!seat && seat.back === 0,
      seat ? `seat ${f2(seat.x0)}..${f2(seat.x1)} at ${seat.y}` : 'none');
    if (!seat) return;
    t.span(SUPPORT, 'the far knee on the seat (gap, as drawn), every phase', S.map((s) => M.kneeOnSeat(s, fig)), -0.4, 0.4);
    t.span(SUPPORT, 'over the seat (inside its edges)', S.map((s) => M.kneeOverSeat(s, fig)), 0, 30);
    t.span(SUPPORT, 'the far hand on the seat, fingers over its front edge (gap, as drawn), every phase',
      S.map((s) => M.palmOnSeat(s, fig)), -0.4, 0.4);
    t.span(SUPPORT, 'over the seat (inside its edges)', S.map((s) => M.palmOverSeat(s, fig)), 0, 30);
    t.truth(SUPPORT, 'a flat hand', a.q.handsF === 'flat' || a.q.hands === 'flat');
    t.range(SUPPORT, 'the supporting arm long (elbow)', a.J.elF, 0, 15);
    t.range(SUPPORT, 'and about plumb under the shoulder (deg off vertical)', M.supportArmPlumb(a), 0, 12);
    t.range(SUPPORT, 'the kneeling shin held level (deg off level)', M.shinAlongSeat(a), 0, 8);
    t.range(SUPPORT, 'the kneeling hip at about 90° (hip)', a.J.hipF, 80, 110);
    t.range(SUPPORT, 'the other foot on the floor, planted (max drift)', maxDrift(S, ['heelN', 'toeCN']), 0, 1e-6);
    t.range(SUPPORT, 'the standing foot flat (foot angle)', Math.abs(wrap(a.A.footN)), 0, 1);
    t.span(SUPPORT, 'back flat: the spine straight, every phase', S.map((s) => s.J.spine), -1, 1);
    t.range(SUPPORT, 'back flat: the trunk near level, the shoulders a little higher (deg)', a.A.trunk, 10, 25);
    t.span(SUPPORT, 'the neck in line, every phase', S.map((s) => s.J.neck), -1, 1);
    t.range(PULL, 'start: the arm long under the shoulder (elbow)', a.J.elN, 0, 15);
    t.range(PULL, 'start: the dumbbell hangs low (fist below the seat top + 3)', a.P.fistN[1] - seat.y, -10, 3);
    t.range(PULL, 'end: the dumbbell at the hip (fist ahead of the hip joint)', M.bellToHipX(z), 0, 16);
    t.range(PULL, 'end: at the hip\'s height (fist below the hip joint)', M.bellToHipY(z), -12, 2);
    t.range(PULL, 'end: pulled up a long way (fist rise)', z.P.fistN[1] - a.P.fistN[1], 15, 30);
    t.truth(PULL, 'end: the elbow driven above the back (rig: elbowAboveBack)', SHARED.elbowAboveBack(z),
      f2(M.elbowAboveBackBy(z)));
    t.range(PULL, 'end: the elbow bent about 90° (elbow)', z.J.elN, 80, 100);
    t.range(PULL, 'end: the forearm hangs plumb under the elbow (deg off vertical)', M.forearmPlumb(z), 0, 5);
    t.range(PULL, 'end: the elbow driven back along the body, a little above the back line (upper arm, deg)',
      M.upperArmAboveBack(z), 0, 40);
    t.span(PULL, 'the forearm near plumb all the way: a row, not a curl (deg off vertical)', S.map(M.forearmPlumb), 0, 15);
    t.truth(PULL, 'the dumbbell rises all the way up', monotonic(within(S, ph.s1, ph.e0).map((s) => s.P.fistN[1])));
    t.truth(PULL, 'and lowers all the way down', monotonic(within(S, ph.e1, 1).map((s) => s.P.fistN[1]), -1));
    const rf = riseFall(S.map((s) => s.P.fistN[1]));
    t.range(PULL, 'lowered slower than pulled (ratio)', rf.down / rf.up, 1.5, 3.5);
    t.truth(PULL, 'the pull is the tempo\'s "up" (1 s), the lowering its "down" (2 s)', ph.first === 'up', ph.first);
    t.span(TWIST, 'no twist, every phase (rig twist)', S.map((s) => s.J.twist), 0, 0);
    t.span(TWIST, 'the shoulders square (both shoulder points one)', S.map(M.shouldersSquare), 0, 1e-9);
    t.range(TWIST, 'the trunk and head still while the arm rows (max drift of hip, waist, shoulders, head)',
      maxDrift(S, ['hip', 'waist', 'sho', 'head']), 0, 1e-9);
    t.range(TWIST, 'the support still (max drift of the far knee and hand)', maxDrift(S, ['kneeF', 'wristF']), 0, 1e-6);
    t.span(TWIST, 'the trunk keeps its angle, every phase (deg)', S.map((s) => s.A.trunk), a.A.trunk - 1e-9,
      a.A.trunk + 1e-9);
  },
};

/**
 * One figure against its exercise's tips (TIPS); [] for an id this file does not know.
 * @param {import('../js/figure/rig.js').PoseDef} def
 * @returns {CheckRow[]}
 */
export function tipChecks(def) {
  const tips = TIPS[def.id];
  if (!tips) return [];
  const fig = define(def);
  const { rows, range, span, truth } = rowsFor();
  tips(fig, sample(fig), { range, span, truth });
  return rows;
}

/**
 * The figure's CHECKS entry run through the shared harness (tests/figure-checks.mjs checkFigure), as rows.
 * @param {import('../js/figure/rig.js').PoseDef} def
 * @returns {CheckRow[]}
 */
export function specChecks(def) {
  const spec = CHECKS[def.id];
  if (!spec) return [];
  return checkFigure(define(def), spec).map((r) => ({ group: 'CHECKS', check: r.name, value: f2(r.value), want: r.want,
    ok: r.ok }));
}

/**
 * Every check of one figure: the bar, its CHECKS through the shared harness, and its exercise's tips.
 * @param {import('../js/figure/rig.js').PoseDef} def
 * @returns {CheckRow[]}
 */
export function report(def) {
  return [...genericChecks(def), ...specChecks(def), ...tipChecks(def)];
}

/** The spec keys that are not phase checks (the shared harness's vocabulary). */
const SPEC_KEYS = Object.freeze(['floorY', 'ground', 'fixed', 'feetFixed', 'balance', 'spine', 'bodyLine', 'bandTaut',
  'rise', 'ranges', 'measures']);

// ── node:test (Node only; a browser page imports the checks above) ────────────────────────────────────────────────
if (globalThis.process?.versions?.node) {
  const { test } = await import('node:test');
  const { default: assert } = await import('node:assert/strict');
  const failing = (rows) => rows.filter((r) => !r.ok).map((r) => `${r.group} · ${r.check}: ${r.value} not in ${r.want}`);

  test('poses-weights: the four figures of the frozen 2.1 list, one sound deep-frozen PoseDef each, checks for each', () => {
    assert.ok(Object.isFrozen(POSES));
    assert.deepEqual(POSES.map((d) => d.id), FIGURE_IDS);
    assert.deepEqual(EXERCISES_2_1.filter((x) => x.file === 'js/figure/poses-weights.js').map((x) => x.id), FIGURE_IDS);
    for (const d of POSES) {
      assert.deepEqual(checkPoseDef(d), [], d.id);
      assert.ok(isDeepFrozen(d), `${d.id} deep-frozen`);
      assert.equal(d.view ?? 'side', frozenOf(d.id).view, `${d.id}: the frozen view`);
    }
    assert.deepEqual(Object.keys(CHECKS), FIGURE_IDS);
    assert.deepEqual(Object.keys(TIP_SOURCES), FIGURE_IDS);
    assert.deepEqual(POSES.filter((d) => keyPhases(define(d)).hold).map((d) => d.id), [], 'four moving figures');
  });
  test('CHECKS: a spec for each figure in the shared harness\'s vocabulary (tests/figure.test.mjs reads it)', () => {
    assert.ok(isDeepFrozen(CHECKS));
    for (const [id, spec] of Object.entries(CHECKS)) {
      const phases = Object.keys(spec).filter((k) => !SPEC_KEYS.includes(k));
      assert.ok(phases.length >= 2, `${id}: form checks`);
      const fig = define(POSES.find((d) => d.id === id)), s = fig.solve(0);
      for (const k of phases) {
        const block = spec[k];
        assert.ok(block && typeof block === 'object' && !Array.isArray(block), `${id}.${k}: a phase block`);
        assert.ok(k === 'all' || (block.at >= 0 && block.at < 1), `${id}.${k}: a phase in [0, 1)`);
        for (const m of Object.keys(block).filter((x) => x !== 'at')) {
          assert.ok(spec.measures?.[m] || SHARED[m] || m in s.J || /^[xy]\.\w+$/.test(m),
            `${id}.${k}.${m}: a measure or a joint`);
        }
      }
    }
  });
  for (const def of POSES) {
    test(`${def.id}: the figure bar — format, catalogue, bones, path data, view box, floor, ranges, loop, tempo`,
      () => assert.deepEqual(failing(genericChecks(def)), []));
    test(`${def.id}: CHECKS through the shared harness (checkFigure)`, () => assert.deepEqual(failing(specChecks(def)), []));
    const rows = tipChecks(def);
    for (const group of new Set(rows.map((r) => r.group))) {
      test(`${def.id}: ${group}`, () => assert.deepEqual(failing(rows.filter((r) => r.group === group)), []));
    }
  }
  test('bad form fails: a mutant of each figure fails the rows of the tip it breaks', () => {
    const byId = Object.fromEntries(POSES.map((d) => [d.id, d]));
    const deep = (o) => {
      for (const v of Object.values(o)) if (v && typeof v === 'object') deep(v);
      return Object.freeze(o);
    };
    const mutant = (id, edit) => { const d = structuredClone(byId[id]); edit(d); return deep(d); };
    const setKeys = (d, at, pose) => {
      for (const i of at) d.keys[i][1] = typeof pose === 'function' ? pose(d.keys[i][1]) : pose;
    };
    const bad = (def) => new Set(report(def).filter((r) => !r.ok).map((r) => `${r.group} · ${r.check}`));
    const T = (id, n) => tipLabel(id, n);
    const [LWK, GSQ, RDLF, ROWF] = FIGURE_IDS;
    const cases = [
      ['the walk with a slack band', mutant(LWK, (d) => {
        d.props = d.props.map((p) => (p.type === 'band' ? { ...p, rest: 24 } : p));
      }), [`${T(LWK, 1)} · never slack (min stretch)`, 'CHECKS · band never slack (min stretch)']],
      ['the walk standing up straight', mutant(LWK, (d) => {
        d.base.fwd = { ...d.base.fwd, hip: 10, knee: 15 };
        setKeys(d, [0, 1, 2, 3, 4, 5], (k) => ({ ...k, y: k.y + 7.5 }));
      }), [`${T(LWK, 2)} · the hips low all the way: a half squat (hips below standing)`, 'CHECKS · all: squatDepth']],
      ['the walk with the knees caving in', mutant(LWK, (d) => setKeys(d, [0, 1], (k) => ({ ...k, knee: -5 }))),
        [`${T(LWK, 2)} · knees out: each knee over or outside its foot, every phase`, 'CHECKS · all: kneesOut']],
      ['the walk taking a big step', mutant(LWK, (d) => setKeys(d, [3, 4], (k) => ({ ...k, x: -11, hip: 75, knee: 80 }))),
        [`${T(LWK, 3)} · a small step: the feet spread by about a foot's length (units)`]],
      ['the goblet held low at the belly', mutant(GSQ, (d) => setKeys(d, [0, 1], (k) => ({ ...k, shN: 5, shF: 20 }))),
        [`${T(GSQ, 1)} · at the chest: its top plate at shoulder height, every phase`]],
      ['the goblet squat with the elbows lifted', mutant(GSQ, (d) => setKeys(d, [2, 3], (k) => ({ ...k, shN: 95, elN: 60 }))),
        [`${T(GSQ, 1)} · elbows down: the upper arm hangs (world angle), every phase`, 'CHECKS · all: upperArmDown']],
      ['a shallow goblet squat', mutant(GSQ, (d) => setKeys(d, [2, 3], (k) => ({ ...k, x: -6, y: 30 }))),
        [`${T(GSQ, 2)} · deep: the hips below the knees at the bottom`, 'CHECKS · bottom@0.55: hipBelowKnee']],
      ['the goblet squat with the chest dropped', mutant(GSQ, (d) => setKeys(d, [2, 3], (k) => ({ ...k, trunk: 48 }))),
        [`${T(GSQ, 3)} · chest up at the bottom: the trunk leans 25° at most (trunk, deg)`]],
      ['a deadlift squatted, not hinged', mutant(RDLF, (d) => setKeys(d, [2, 3], (k) => ({ ...k, x: -6, y: 36, trunk: 50 }))),
        [`${T(RDLF, 1)} · soft knees, every phase (knee, never a squat)`, 'CHECKS · all: kneeN']],
      ['a deadlift with the dumbbells swinging out in front', mutant(RDLF, (d) => setKeys(d, [2, 3],
        (k) => ({ ...k, abs: { uarm: -60, farm: -60 } }))),
      [`${T(RDLF, 2)} · close to the legs all the way (fist to the leg line, the bell's half length at most)`]],
      ['a deadlift so low the dumbbells go through the floor', mutant(RDLF, (d) => setKeys(d, [2, 3],
        (k) => ({ ...k, y: 24, trunk: 20 }))),
      ['bar · every dumbbell clear of the floor, every phase (its lowest plate corner)']],
      ['a deadlift with a rounded back', mutant(RDLF, (d) => setKeys(d, [2, 3], (k) => ({ ...k, spine: 20 }))),
        [`${T(RDLF, 3)} · a flat back, every phase (spine)`, 'CHECKS · spine flexion']],
      ['a deadlift that never stands tall', mutant(RDLF, (d) => setKeys(d, [0, 1], (k) => ({ ...k, trunk: 75 }))),
        [`${T(RDLF, 3)} · stand tall at the top: hips straight (hip)`]],
      ['a row with the knee off the chair', mutant(ROWF, (d) => { d.base.pin = ['kneeF', -28, 33]; }),
        [`${T(ROWF, 1)} · the far knee on the seat (gap, as drawn), every phase`, 'CHECKS · all: kneeOnSeat']],
      ['a row with a rounded back', mutant(ROWF, (d) => { d.base.spine = 15; }),
        [`${T(ROWF, 1)} · back flat: the spine straight, every phase`, 'CHECKS · spine flexion']],
      ['a row pulled to the chest', mutant(ROWF, (d) => setKeys(d, [3, 4], { abs: { uarmN: -150, farmN: -50 } })),
        [`${T(ROWF, 2)} · end: the dumbbell at the hip (fist ahead of the hip joint)`]],
      ['a row curled, not pulled', mutant(ROWF, (d) => setKeys(d, [2, 5], { abs: { uarmN: -110, farmN: -30 } })),
        [`${T(ROWF, 2)} · the forearm near plumb all the way: a row, not a curl (deg off vertical)`]],
      ['a row twisting the torso open', mutant(ROWF, (d) => setKeys(d, [3, 4], (k) => ({ ...k, twist: 30 }))),
        [`${T(ROWF, 3)} · no twist, every phase (rig twist)`, 'CHECKS · all: twist']],
    ];
    try {
      for (const [name, def, want] of cases) {
        const got = bad(def);
        for (const w of want) assert.ok(got.has(w), `${name}: no failing row "${w}" (failing: ${[...got].join('; ')})`);
      }
    } finally {
      for (const d of POSES) define(d); // define() registers by id in the rig's `ex`: put the real figures back
    }
  });
  test('after those mutants the rig\'s registry (ex) holds the real figures again', () => {
    for (const d of POSES) assert.equal(ex[d.id]?.keys, d.keys, d.id);
  });
  test('the still pair and the catalogue tile: each figure shows its start and its end (no holds here)', () => {
    for (const d of POSES) {
      const ph = keyPhases(define(d));
      assert.equal(ph.hold, false, d.id);
      assert.ok(Math.abs(ph.start - PHASES[d.id].start) < 0.02 && Math.abs(ph.end - PHASES[d.id].end) < 0.02, d.id);
      assert.equal(ph.clear, ph.end, `${d.id}: the tile shows the end pose`);
    }
  });
  // The tip rows are named by the exercise's own words: once the exercise is in the catalogue (2.1 F1, with its
  // ex.<id>.cue.1–3 in en.js), each tip must be a sentence that keeps the words its rows check (TIP_SOURCES), and rows
  // must check it word for word. Until then (H3 builds beside F1) the rows check the research's tips and this test
  // waits; a catalogue entry without its three tips fails here.
  for (const id of FIGURE_IDS) {
    const pending = !exerciseOf(id) && [1, 2, 3].some((n) => typeof STRINGS[`ex.${id}.cue.${n}`] !== 'string');
    test(`tips of ${id}: rows check each of its three tips, word for word (en.js ex.${id}.cue.1–3)`,
      { skip: pending ? `${id} and its tips are not in the catalogue and en.js yet (2.1 F1 adds them)` : false }, () => {
        const groups = new Set(tipChecks(POSES.find((d) => d.id === id)).map((r) => r.group));
        for (const n of [1, 2, 3]) {
          const cue = STRINGS[`ex.${id}.cue.${n}`];
          assert.ok(typeof cue === 'string' && cue.endsWith('.'), `ex.${id}.cue.${n} is a sentence`);
          for (const w of TIP_SOURCES[id][n - 1][1]) {
            assert.ok(cue.toLowerCase().includes(w),
              `ex.${id}.cue.${n} "${cue}" no longer says "${w}": look at the figure again`);
          }
          assert.ok(groups.has(cue.slice(0, -1)),
            `${id}: no rows check tip ${n}, "${cue}" (rows: ${[...groups].join(' | ')})`);
        }
      });
  }
  // js/figure/* is pure (CONTRACT_CHANGES §5.14); tests/figure.test.mjs checks every pose file's imports, and this
  // pack's file is read here word by word as 2.0's front pack does.
  test('poses-weights.js is pure like the rest of js/figure/: no DOM, no copy, no Intl, imports only the rig',
    async () => {
      const { readFileSync } = await import('node:fs');
      const code = readFileSync(new URL('../js/figure/poses-weights.js', import.meta.url), 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
      assert.doesNotMatch(code,
        /\bdocument\b|\bwindow\b|\blocalStorage\b|requestAnimationFrame|\bfetch\(|\bt\(|Intl\.|strings\.js|i18n\//);
      assert.doesNotMatch(code, /\bimport\(/, 'no dynamic import');
      assert.deepEqual([...code.matchAll(/\bfrom\s+'([^']+)'/g)].map((m) => m[1]), ['./rig.js']);
      const words = [...code.replace(/\bfrom\s+'[^']+'/g, '').matchAll(/'([^']*)'/g)].map((m) => m[1]);
      assert.ok(words.length > 10, 'the ids, props and points are read');
      assert.deepEqual(words.filter((w) => !/^[a-z][A-Za-z0-9-]*$/.test(w)), [],
        'only ids and the names of points, props, views and layers: no text');
    });
  if (globalThis.process.argv.includes('--table')) {
    for (const def of POSES) {
      console.log(`\n${def.id}`);
      for (const r of report(def)) {
        const name = `${r.group} · ${r.check}`.padEnd(110);
        console.log(`  ${r.ok ? 'ok  ' : 'FAIL'} ${name} ${String(r.value).padStart(14)}  ${r.want}`);
      }
    }
  }
}

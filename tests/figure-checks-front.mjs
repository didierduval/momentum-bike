// Front-view and new-prop figures' checks (2.0 H6; ARCHITECTURE §10 D37, PLAN §8.1, §8.4): js/figure/poses-front.js —
// jumping jack, side plank (a hold), band pull-apart, chair dip, wall sit (a hold) — through the rig (js/figure/rig.js
// define + solve), sampled 240 times a loop, in the drawing's own geometry (front view: both sides unshifted, limbs
// foreshortened by their tilt toward the viewer; side view: the far limbs shifted as drawn). In order:
//   bar     the frozen pose format (≤ 1 KB, deep-frozen, no copy); the catalogue's figure id, view and props (its mat,
//           chair or wall, a band for a band exercise); constant bones; nothing NaN; ≤ 2 KB of drawn path data a
//           frame; every drawn point inside the view box; on its surface (the jump touches it only when landing);
//           joint ranges; a seamless loop without jumps; a held start pose at u = 0 and a held end pose, the key
//           farthest from it; authored pauses ≤ 0.2 of the loop (the player adds the tempo's hold); the loop and the
//           first move at the catalogue's tempo; a hold is one still pose with a hold tempo.
//   CHECKS  this pack's entries in the shared harness's vocabulary (tests/figure-checks.mjs checkFigure, F4: floorY,
//           ground, fixed, feetFixed, balance, bandTaut, spine, rise, ranges, measures and phase blocks), run here by
//           checkFigure itself and by tests/figure.test.mjs; dev/figure-lab.html shows them live.
//   tips    each figure against its exercise's three tips (F1's ex.<id>.cue.1–3, from the exercises research):
//     jumping-jack     Jump the feet wide and the arms overhead · Land softly on the balls of the feet · Keep a
//                      steady rhythm
//     side-plank       Elbow under the shoulder · Hips lifted, body in one line · Feet stacked or staggered
//     band-pull-apart  Arms straight at shoulder height · Pull the band to your chest by squeezing the shoulder
//                      blades · Control the return
//     bench-dip        Hands on a stable chair edge, fingers forward · Lower until the elbows are at about 90
//                      degrees · Shoulders down, back close to the chair
//     wall-sit         Back flat against the wall · Knees at about 90 degrees, above the ankles · Breathe steadily
// The chair dip takes the shoulder to about 70° of extension at the bottom (elbows at 90°, pointing back, the back
// close to the seat): the exercise's own range and the reason its tip stops at 90°, so its spec widens the side
// view's shoulder range to −72 (the generic −60 is an active range).
// Pure checks (`genericChecks`, `tipChecks`, `report` return rows, so a browser page can show them). Under Node the
// file also registers its node:test tests; tests/figure.test.mjs imports every tests/figure-checks-<pack>.mjs, so
// they run in the suite. Alone: node --test tests/figure-checks-front.mjs (`node tests/figure-checks-front.mjs --table`
// prints every row).
import { define, checkPoseDef, keyPhases, fit, frame, outline, B, FRONT, util, ex } from '../js/figure/rig.js';
import { POSES } from '../js/figure/poses-front.js';
import { CATALOGUE } from '../js/core/exercises.js';
import { MEASURES as SHARED, RANGES, boneError, checkFigure, lineDev, lowest, pathChars } from './figure-checks.mjs';

const { dist, wrap } = util;

/** The figure ids of this file: the catalogue's exercise ids (PLAN §8.4 #15, #10, #22, #8, #4). */
export const FIGURE_IDS = Object.freeze(['jumping-jack', 'side-plank', 'band-pull-apart', 'bench-dip', 'wall-sit']);
/** Samples a loop. */
export const SAMPLES = 240;
/** Phases inside the held start and end poses of the moving figures (what a rest and the still pair show). */
export const PHASES = Object.freeze({
  'jumping-jack': Object.freeze({ start: 0, end: 0.5, air: 0.25 }),
  'band-pull-apart': Object.freeze({ start: 0.03, end: 0.4 }),
  'bench-dip': Object.freeze({ start: 0.04, end: 0.67 }),
});
/** The surfaces: the mat's top (the side plank) and the chair's seat (rig.js chair default height). */
export const MAT_TOP = 1.6;
const SEAT_Y = 25;

const SIDES = ['N', 'F'];
const PROP_TYPES = ['floor', 'shadow', 'mat', 'band', 'chair', 'wall'];
const PARTS = ['uarm', 'farm', 'hand', 'thigh', 'shin', 'foot', 'pelvis', 'chest', 'neck', 'head'];
const NEEDS = { mat: 'mat', chair: 'chair', wall: 'wall', band: 'band' }; // catalogue prop or equipment → rig prop

// ── geometry ──────────────────────────────────────────────────────────────────────────────────────────────────────
const f2 = (v) => (typeof v === 'number' ? (Math.round(v * 100) / 100).toString() : String(v));
const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
const spanOf = (vals) => Math.max(...vals) - Math.min(...vals);
const sample = (fig) => Array.from({ length: SAMPLES }, (_, i) => fig.solve(i / SAMPLES));
const within = (S, a, b) => S.filter((_, i) => i / SAMPLES >= a - 1e-9 && i / SAMPLES <= b + 1e-9);
const moveBetween = (a, b) => Math.max(...Object.keys(a.P).map((k) => dist(a.P[k], b.P[k])));
const driftOf = (S, k) => Math.max(...S.map((s) => dist(s.P[k], S[0].P[k])));
const monotonic = (vals, dir = 1) => vals.every((v, i) => i === 0 || dir * (v - vals[i - 1]) >= -1e-6);
const propOf = (fig, type) => (fig.props || []).find((p) => p.type === type);
const exerciseOf = (id) => CATALOGUE.find((x) => x.fig === id) || null;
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
/** A body point as drawn: in the side view the far limbs are shifted (rig.js farLegOff / farArmOff). */
function drawn(s, fig, k) {
  if (fig.view === 'front') return s.P[k];
  const leg = fig.far || [4.5, 1.4], arm = fig.farArm || leg;
  const o = /^(sho|elbow|wrist|fist|fingers)F$/.test(k) ? arm : /F$/.test(k) ? leg : [0, 0];
  return [s.P[k][0] + o[0], s.P[k][1] + o[1]];
}
const segDist = (p, a, b) => { // distance from p to the segment a-b
  const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
};
const lowOf = (s, fig, re) => Math.min(...outline(s, fig).filter((c) => re.test(c[3])).map(([, y, r]) => y - r));
/** Two extreme poses of a figure (u = 0 and its end), cached: the jumping jack's progress measures. */
const extremes = new WeakMap();
function ends(fig) {
  let e = extremes.get(fig);
  if (!e) extremes.set(fig, (e = { a: fig.solve(0), b: fig.solve(keyPhases(fig).end) }));
  return e;
}
const progress = (s, fig, j) => { const { a, b } = ends(fig); return (s.J[j] - a.J[j]) / (b.J[j] - a.J[j]); };

// ── measures (sol, fig, ctx) → number | boolean, for CHECKS and the tips ────────────────────────────────────────────
/** Measures of this pack's phase checks (the shared harness reads them from each spec's `measures`). */
export const MEASURES = Object.freeze({
  // both sides mirrored (front view): the largest left–right difference of any joint, degrees
  symmetric: (s) => Math.max(...['sh', 'el', 'hip', 'knee', 'ankle', 'hipFwd', 'kneeFwd', 'shFwd', 'elFwd']
    .map((j) => Math.abs(s.J[j + 'N'] - s.J[j + 'F']))),
  // jumping jack: the arms' rise and the legs' spread, each from together (0) to wide (1), apart at most this much
  inStep: (s, fig) => Math.abs(progress(s, fig, 'shN') - progress(s, fig, 'hipN')),
  heelLift: (s, fig) => Math.min(s.P.heelCN[1], s.P.heelCF[1]) - B.rHeel - lowest(s, fig), // heels over the lowest point
  fistAboveCrown: (s) => Math.min(s.P.fistN[1], s.P.fistF[1]) - s.P.crown[1],
  fistByHip: (s) => s.P.fistN[1] - s.P.hip[1],
  // side plank (lying on its left side, F down): the ankles–shoulders line, the stack, the contacts
  elbowUnderShoulder: (s) => s.P.elbowF[0] - s.P.shoF[0],
  upperArmDown: (s) => s.A.uarmF,
  topArmUp: (s) => s.A.uarmN,
  hipToLine: (s) => lineDev(s.P.hip, mid(s.P.ankleN, s.P.ankleF), s.P.sho),
  headToLine: (s) => lineDev(s.P.head, mid(s.P.ankleN, s.P.ankleF), s.P.sho),
  pelvisOffMat: (s, fig, c) => lowOf(s, fig, /^pelvis$/) - c.floorY,
  kneesOffMat: (s, fig, c) => lowOf(s, fig, /^thigh[NF]$/) - c.floorY,
  footOnMat: (s, fig, c) => lowOf(s, fig, /^footF$/) - c.floorY,
  elbowOnMat: (s, fig, c) => s.P.elbowF[1] - B.rFarm[0] - c.floorY,
  fistOnMat: (s, fig, c) => s.P.fistF[1] - B.fist - c.floorY,
  feetStacked: (s) => { // the top ankle's offset from the bottom one along the body line
    const t = (s.A.trunk * Math.PI) / 180;
    return (s.P.ankleN[0] - s.P.ankleF[0]) * Math.cos(t) + (s.P.ankleN[1] - s.P.ankleF[1]) * Math.sin(t);
  },
  anklesTouch: (s) => dist(s.P.ankleN, s.P.ankleF) - 2 * B.rShin[1],
  // band pull-apart: the fists' height under the shoulder joints, the band across the chest, its stretch
  fistsAtShoulder: (s) => (s.P.fistN[1] + s.P.fistF[1]) / 2 - (s.P.shoN[1] + s.P.shoF[1]) / 2,
  bandUnderShoulders: (s) => s.P.sho[1] - (s.P.fistN[1] + s.P.fistF[1]) / 2, // the band's height at the chest's middle
  bandStretch: (s, fig) => { const b = propOf(fig, 'band'); return dist(s.P[b.from], s.P[b.to]) / b.rest; },
  fullSpan: (s) => { // the hands' spread ÷ the widest that straight arms reach (shoulders plus both arms, untilted)
    const arm = dist(s.P.fistF, s.P.shoF) / Math.cos((s.J.shFwdF * Math.PI) / 180);
    return dist(s.P.fistN, s.P.fistF) / (2 * (FRONT.shoW + arm));
  },
  // chair dip (the chair behind the rider, its seat's front edge at chair.x): the trunk's gap to that front
  backToChair: (s, fig) => {
    const c = propOf(fig, 'chair'), front = [[c.x, 0], [c.x, c.y ?? SEAT_Y]];
    return Math.min(...[[s.P.pelvisC, B.rPelvis], [s.P.waistC, B.rWaist], [s.P.chestC, B.rChest]]
      .map(([p, r]) => segDist(p, ...front) - r));
  },
  palmOnSeat: (s, fig) => s.P.wristN[1] - B.rPalm - (propOf(fig, 'chair').y ?? SEAT_Y),
  wristBehindEdge: (s, fig) => propOf(fig, 'chair').x - s.P.wristN[0],
  fingersPastEdge: (s, fig) => s.P.fingersN[0] - propOf(fig, 'chair').x,
  handAngle: (s) => s.A.handN,
  elbowBehindWrist: (s) => s.P.wristN[0] - s.P.elbowN[0],
  shoulderAboveElbow: (s) => s.P.sho[1] - s.P.elbowN[1],
  // wall sit (the wall behind the rider, its face at wall.x)
  pelvisToWall: (s, fig) => s.P.pelvisC[0] - B.rPelvis - propOf(fig, 'wall').x,
  backToWall: (s, fig) => s.P.chestC[0] - B.rChest - propOf(fig, 'wall').x,
  headToWall: (s, fig) => s.P.head[0] - B.headR - propOf(fig, 'wall').x,
  thighLevel: (s) => Math.max(Math.abs(wrap(s.A.thighN)), Math.abs(wrap(s.A.thighF))),
  kneeOverAnkle: (s) => s.P.kneeN[0] - s.P.ankleN[0],
  shinFromVertical: (s) => Math.max(Math.abs(wrap(s.A.shinN + 90)), Math.abs(wrap(s.A.shinF + 90))),
  armsHang: (s) => wrap(s.A.uarmN),
});

const freezeSpec = (o) => {
  for (const v of Object.values(o)) if (v && typeof v === 'object' && v !== MEASURES) freezeSpec(v);
  return Object.freeze(o);
};
const JJ = PHASES['jumping-jack'], PA = PHASES['band-pull-apart'], DIP = PHASES['bench-dip'];

/** Per figure, in the shared harness's vocabulary (tests/figure-checks.mjs). */
export const CHECKS = freezeSpec({
  'jumping-jack': { ground: 'once', spine: [-1, 1], measures: MEASURES,
    together: { at: JJ.start, lowest: [-0.4, 0.4], heelLift: [1.5, 5], kneeFwdN: [15, 35], kneeFwdF: [15, 35],
      feetApart: [5.5, 9], fistByHip: [-12, 2] },
    air: { at: JJ.air, lowest: [1.5, 4], shN: [80, 100], feetApart: [18, 28] },
    wide: { at: JJ.end, lowest: [-0.4, 0.4], heelLift: [1.5, 5], kneeFwdN: [15, 35], kneeFwdF: [15, 35],
      feetApart: [30, 40], fistAboveCrown: [10, 25], handsApart: [6, 20] },
    all: { inStep: [0, 0.01], symmetric: [0, 0.01], neck: [-1, 1] } },
  'side-plank': { floorY: MAT_TOP, spine: [-1, 1], measures: MEASURES,
    hold: { at: 0, elbowUnderShoulder: [-1, 1], upperArmDown: [-91, -89], elbowOnMat: [-0.4, 0.4], fistOnMat: [-0.4, 0.4],
      hipToLine: [-1, 1], headToLine: [-1.5, 1.5], neck: [-1, 1], kneeN: [-1, 1], kneeF: [-1, 1], hipFwdN: [-1, 1],
      hipFwdF: [-1, 1], pelvisOffMat: [6, 20], kneesOffMat: [3, 20], footOnMat: [-0.4, 0.4], feetStacked: [-1, 1],
      anklesTouch: [-1, 0.6], topArmUp: [85, 95], elN: [-1, 1] } },
  'band-pull-apart': { feetFixed: true, balance: true, bandTaut: true, spine: [-1, 1],
    fixed: ['hip', 'sho', 'shoN', 'shoF', 'head'], measures: MEASURES,
    start: { at: PA.start, shFwdN: [65, 75], shFwdF: [65, 75], handsApart: [36, 48], bandStretch: [1.05, 1.2] },
    end: { at: PA.end, shFwdN: [0, 8], shFwdF: [0, 8], fullSpan: [0.98, 1.01], handsApart: [86, 92],
      bandUnderShoulders: [1, 6], bandStretch: [2, 2.5] },
    all: { elN: [-1, 1], elF: [-1, 1], elFwdN: [-1, 1], elFwdF: [-1, 1], fistsAtShoulder: [-4.5, -1.5], symmetric: [0, 0.01],
      bandStretch: [1.05, 2.5], neck: [-1, 1] } },
  'bench-dip': { feetFixed: true, spine: [-1, 1], fixed: ['wristN', 'wristF', 'fingersN'], ranges: { sh: [-72, 185] },
    rise: { hip: [DIP.start, DIP.end, -12, -8] }, measures: MEASURES,
    top: { at: DIP.start, elN: [0, 10], elF: [0, 10], backToChair: [3.5, 5.5] },
    bottom: { at: DIP.end, elN: [85, 95], elF: [85, 95], elbowBehindWrist: [3, 8], shoulderAboveElbow: [3, 9],
      backToChair: [1, 3] },
    all: { trunk: [89, 91], neck: [-1, 1], elN: [0, 95], palmOnSeat: [-0.4, 0.4], wristBehindEdge: [0, 3],
      fingersPastEdge: [0, 4], handAngle: [-70, -45], shoulderAboveElbow: [3, 20], backToChair: [1, 5.5] } },
  'wall-sit': { feetFixed: true, spine: [-1, 1], measures: MEASURES,
    hold: { at: 0, pelvisToWall: [0, 0.6], backToWall: [0, 1.2], headToWall: [0, 1.5], thighLevel: [0, 3],
      kneeN: [85, 95], kneeF: [85, 95], kneeOverAnkle: [-1.5, 1.5], shinFromVertical: [0, 3], armsHang: [-100, -75] } },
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

/**
 * The bar every figure of this pack meets (PLAN §8.1): format, catalogue, size, numbers, path data, view box,
 * surface, joint ranges, the loop, held start and end poses, and the catalogue's tempo.
 * @param {import('../js/figure/rig.js').PoseDef} def
 * @returns {CheckRow[]}
 */
export function genericChecks(def) {
  const { rows, range, span, truth } = rowsFor();
  const G = 'bar';
  const problems = checkPoseDef(def);
  truth(G, 'a sound PoseDef (rig.checkPoseDef)', problems.length === 0, problems.join('; ') || 'true');
  truth(G, 'a figure id of this pack (an exercise id of PLAN §8.4)', FIGURE_IDS.includes(def.id), def.id);
  const x = exerciseOf(def.id), view = def.view ?? 'side';
  truth(G, 'the catalogue draws this exercise with this figure (fig = id)', x?.id === def.id, x?.id ?? 'none');
  truth(G, 'in the catalogue\'s view', x?.view === view, `${view} (catalogue ${x?.view})`);
  const kinds = (def.props || []).map((p) => p.type), needs = [...(x?.props || []), x?.equip].filter((k) => NEEDS[k]);
  truth(G, 'props: a floor, and only a shadow, a mat, a band, a chair or a wall', kinds.includes('floor') &&
    kinds.every((k) => PROP_TYPES.includes(k)), kinds.join(' '));
  truth(G, 'the exercise\'s own kit drawn (its mat, chair, wall or band)', needs.every((k) => kinds.includes(NEEDS[k])),
    needs.join(' ') || 'none');
  truth(G, 'focus names the rig\'s parts', (def.focus || []).every((p) => PARTS.includes(p.replace(/[NF]$/, ''))),
    (def.focus || []).join(' ') || 'none');
  truth(G, 'no copy in a pose (names and tips are ex.<id>.* keys)',
    ['name', 'kit', 'dose', 'cues', 'check', 'label'].every((k) => !(k in def)));
  range(G, 'pose definition, characters of JSON (≤ 1 KB raw)', JSON.stringify(def).length, 1, 1024);
  truth(G, 'deep-frozen', isDeepFrozen(def));

  const fig = define(def), S = sample(fig), ph = keyPhases(fig), tempo = x?.tempo;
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
  for (const s of S) {
    for (const k of Object.keys(s.P)) {
      const p = drawn(s, fig, k);
      outside = Math.max(outside, vb[0] - p[0], p[0] - (vb[0] + vb[2]), vb[1] - p[1], p[1] - (vb[1] + vb[3]));
    }
  }
  range(G, 'every drawn point inside the view box (max overshoot)', Math.max(0, outside), 0, 0);

  const floorY = CHECKS[def.id]?.floorY ?? 0, lows = S.map((s) => lowest(s, fig) - floorY);
  if (CHECKS[def.id]?.ground === 'once') {
    range(G, 'never below the surface (min gap)', Math.min(...lows), -0.4, 99);
    span(G, 'touches it while landing (the start and end plateaus)', [...within(S, ph.s0, ph.s1), ...within(S, ph.e0, ph.e1),
      ...within(S, ph.s0 + 1, 1)].map((s) => lowest(s, fig) - floorY), -0.4, 0.4);
  } else span(G, 'lowest point vs the surface, every phase', lows, -0.4, 0.4);
  const ranges = { ...RANGES[view], ...(CHECKS[def.id]?.ranges || {}) };
  for (const [j, [lo, hi]] of Object.entries(ranges)) {
    for (const k of ['spine', 'neck', 'twist'].includes(j) ? [j] : SIDES.map((s) => j + s)) {
      if (Object.hasOwn(S[0].J, k)) span(G, `${k} range`, S.map((s) => s.J[k]), lo, hi);
    }
  }
  range(G, 'seamless loop: u = 0 vs u → 1 (max distance)', moveBetween(fig.solve(0), fig.solve(1 - 1e-9)), 0, 1e-3);
  range(G, `no jumps: max move between samples (1/${SAMPLES} loop)`,
    Math.max(...S.map((s, i) => moveBetween(s, S[(i + 1) % SAMPLES]))), 0, 3);

  if (ph.hold) {
    truth(G, 'a hold: one pose (rig.keyPhases)', ph.hold && def.keys.length === 1, `${def.keys.length} key`);
    truth(G, 'the catalogue times it as a hold (mode time, tempo 0 · 0 · hold)', x?.mode === 'time' && tempo?.down === 0 &&
      tempo?.up === 0 && tempo?.hold > 0, JSON.stringify(tempo));
    range(G, 'it stays still (max move over the loop)', Math.max(...S.map((s) => moveBetween(s, S[0]))), 0, 1e-9);
    return rows;
  }
  const P = PHASES[def.id];
  truth(G, 'moving figures have start and end phases here (PHASES)', !!P);
  if (!P) return rows;
  range(G, 'the start phase lies in the held start pose (its plateau)', ((P.start - ph.s0 + 1) % 1), 0.005, ph.s1 - ph.s0 - 0.005);
  range(G, 'the end phase lies in the held end pose (its plateau)', P.end - ph.e0, 0.005, ph.e1 - ph.e0 - 0.005);
  range(G, 'u = 0 is in the held start pose (max move to the start phase)', moveBetween(fig.solve(0), fig.solve(P.start)), 0, 0.05);
  const far = fig.keys.map(([u]) => moveBetween(fig.solve(u), S[0])), endMove = moveBetween(fig.solve(P.end), S[0]);
  range(G, 'the end pose is the key farthest from the start (max other key − end)', Math.max(...far) - endMove, -99, 1e-6);
  range(G, 'no frame strays much farther (max frame − end; a jump peaks just before it lands)',
    Math.max(...S.map((s) => moveBetween(s, S[0]))) - endMove, -99, 1);
  const startPause = pauseShare(fig, fig.solve(P.start)), endPause = pauseShare(fig, fig.solve(P.end));
  range(G, 'authored pause at the start pose (share of the loop)', startPause, 0.04, 0.2);
  range(G, 'authored pause at the end pose (share of the loop)', endPause, 0.04, 0.2);
  const cycle = tempo ? (tempo.down + tempo.up + tempo.hold) * 1000 : NaN;
  range(G, 'loop at the catalogue\'s tempo, ms (down + up + hold)', def.dur, cycle, cycle);
  return rows;
}

// ── the tips, figure by figure ──────────────────────────────────────────────────────────────────────────────────────
const M = MEASURES;
const TIPS = {
  'jumping-jack'(fig, S, t) {
    const [WIDE, SOFT, RHYTHM] = ['Jump the feet wide and the arms overhead', 'Land softly on the balls of the feet',
      'Keep a steady rhythm'];
    const ph = keyPhases(fig), a = fig.solve(JJ.start), z = fig.solve(JJ.end), air = fig.solve(JJ.air);
    t.range(WIDE, 'together: the feet together (ankles apart)', dist(a.P.ankleN, a.P.ankleF), 5.5, 9);
    t.range(WIDE, 'together: the hands down by the hips (fist to hip height)', M.fistByHip(a), -12, 2);
    t.range(WIDE, 'wide: the feet wide (ankles apart ÷ the shoulder joints apart)',
      dist(z.P.ankleN, z.P.ankleF) / (2 * FRONT.shoW), 1.6, 2.1);
    t.range(WIDE, 'wide: the hands overhead (fists above the crown)', M.fistAboveCrown(z), 10, 25);
    t.range(WIDE, 'wide: the hands close together overhead (fists apart)', dist(z.P.fistN, z.P.fistF), 6, 20);
    for (const k of SIDES) t.range(WIDE, `wide: arm ${k} up overhead, the elbow soft (elbow)`, z.J['el' + k], 10, 40);
    t.range(WIDE, 'wide: the upper arms clear of the head (inner edge vs head, at its centre height)',
      Math.min(...SIDES.map((k) => { const p = z.P['sho' + k], e = z.P['elbow' + k], f = (z.P.head[1] - p[1]) / (e[1] - p[1]);
        return Math.abs(p[0] + (e[0] - p[0]) * f) - B.rUarm[0] - B.headR; })), 1, 6);
    t.range(WIDE, 'arms and legs in step, every phase (progress apart)', Math.max(...S.map((s) => M.inStep(s, fig))), 0, 0.01);
    t.range(WIDE, 'mid-jump: the arms at shoulder height as the legs open half way', air.J.shN, 80, 100);
    t.range(WIDE, 'both sides mirrored, every phase (largest joint difference, deg)', Math.max(...S.map(M.symmetric)), 0, 0.01);
    const lows = S.map((s) => lowest(s, fig));
    t.range(SOFT, 'the feet never go through the floor (min gap)', Math.min(...lows), -0.4, 99);
    t.range(SOFT, 'a jump: off the floor mid-air (gap at u 0.25)', lowest(air, fig), 1.5, 4);
    for (const [name, s] of [['together', a], ['wide', z]]) {
      t.range(SOFT, `${name}: lands on the floor (lowest point)`, lowest(s, fig), -0.4, 0.4);
      t.range(SOFT, `${name}: on the balls of the feet (heels over the lowest point)`, M.heelLift(s, fig), 1.5, 5);
      t.range(SOFT, `${name}: the toes the lowest point (a toe circle, not a heel)`,
        Math.min(s.P.toeCN[1], s.P.toeCF[1]) - B.rToe - lowest(s, fig), -0.01, 0.01);
      for (const k of SIDES) t.range(SOFT, `${name}: knee ${k} soft (bent toward the viewer, deg)`, s.J['kneeFwd' + k], 15, 35);
    }
    t.range(SOFT, 'the hips sink on landing (air − landing hip height)', air.P.hip[1] - z.P.hip[1], 3, 10);
    for (const k of SIDES) t.range(SOFT, `mid-air: the toes pointed (foot pitch ${k}, deg)`, air.J['ankle' + k], -45, -25);
    t.range(RHYTHM, 'one jack a second (the loop, ms)', fig.dur, 1000, 1000);
    t.range(RHYTHM, 'the jump back mirrors the jump out (max |pose(u) − pose(1 − u)|)',
      Math.max(...S.map((s, i) => moveBetween(s, fig.solve((SAMPLES - i) % SAMPLES / SAMPLES)))), 0, 1e-6);
    t.range(RHYTHM, 'both landings held alike (start − end plateau, share of the loop)', (ph.s1 - ph.s0) - (ph.e1 - ph.e0), -1e-9, 1e-9);
    const still = S.filter((s, i) => moveBetween(s, S[(i + 1) % SAMPLES]) < 1e-6).length / SAMPLES;
    t.range(RHYTHM, 'moving all the time but the two landings (still share of the loop)', still, 0.25, 0.35);
  },
  'side-plank'(fig, S, t) {
    const [ELBOW, LINE, FEET] = ['Elbow under the shoulder', 'Hips lifted, body in one line', 'Feet stacked or staggered'];
    const s = S[0], c = { floorY: MAT_TOP };
    t.range('hold', 'a hold: the pose stays still (max move)', Math.max(...S.map((x) => moveBetween(x, s))), 0, 1e-9);
    t.range(ELBOW, 'the bottom elbow under its shoulder (x offset)', M.elbowUnderShoulder(s), -1, 1);
    t.range(ELBOW, 'the upper arm vertical (world angle)', M.upperArmDown(s), -91, -89);
    t.range(ELBOW, 'the elbow on the mat', M.elbowOnMat(s, fig, c), -0.4, 0.4);
    t.range(ELBOW, 'the forearm on the mat toward the viewer (its tilt, deg)', s.J.elFwdF, 60, 90);
    t.range(ELBOW, 'the fist on the mat', M.fistOnMat(s, fig, c), -0.4, 0.4);
    t.range(LINE, 'the hips on the ankles–shoulders line (off it)', M.hipToLine(s), -1, 1);
    t.range(LINE, 'the head on that line (off it)', M.headToLine(s), -1.5, 1.5);
    t.range(LINE, 'no sag or hitch at the waist (lateral spine bend)', s.J.spine, -1, 1);
    t.range(LINE, 'the neck in line', s.J.neck, -1, 1);
    for (const k of SIDES) {
      t.range(LINE, `knee ${k} straight`, s.J['knee' + k], -1, 1);
      t.range(LINE, `hip ${k} straight, no pike (bend toward the viewer)`, s.J['hipFwd' + k], -1, 1);
    }
    t.range(LINE, 'the hips lifted: the pelvis off the mat', M.pelvisOffMat(s, fig, c), 6, 20);
    t.range(LINE, 'the knees off the mat', M.kneesOffMat(s, fig, c), 3, 20);
    t.range(LINE, 'the line rises from the feet to the head (its angle, deg)', s.A.trunk, 12, 22);
    t.range(FEET, 'the bottom foot on the mat', M.footOnMat(s, fig, c), -0.4, 0.4);
    t.range(FEET, 'stacked: the top ankle over the bottom one (offset along the body)', M.feetStacked(s), -1, 1);
    t.range(FEET, 'stacked: the ankles touch (gap between them)', M.anklesTouch(s), -1, 0.6);
    t.truth(FEET, 'stacked: the top foot above the bottom one', s.P.ankleN[1] > s.P.ankleF[1] + 4,
      `${f2(s.P.ankleN[1])} > ${f2(s.P.ankleF[1])} + 4`);
    t.range('top arm', 'the top arm straight up (world angle)', M.topArmUp(s), 85, 95);
    t.range('top arm', 'and straight (elbow)', s.J.elN, -1, 1);
  },
  'band-pull-apart'(fig, S, t) {
    const [ARMS, CHEST, RETURN] = ['Arms straight at shoulder height',
      'Pull the band to your chest by squeezing the shoulder blades', 'Control the return'];
    const a = fig.solve(PA.start), z = fig.solve(PA.end), ph = keyPhases(fig), band = propOf(fig, 'band');
    for (const k of SIDES) {
      t.span(ARMS, `arm ${k} straight, every phase (elbow)`, S.map((s) => s.J['el' + k]), -1, 1);
      t.span(ARMS, `forearm ${k} in line with the upper arm, every phase (tilt)`, S.map((s) => s.J['elFwd' + k]), -1, 1);
    }
    t.span(ARMS, 'the fists at shoulder height, every phase (below the shoulder joints)', S.map(M.fistsAtShoulder), -4.5, -1.5);
    t.range(ARMS, 'level all the way (the fists\' height span)', spanOf(S.map(M.fistsAtShoulder)), 0, 1);
    t.range(ARMS, 'start: the arms pointing forward (tilt toward the viewer, deg)', a.J.shFwdN, 65, 75);
    t.span(ARMS, 'both arms in step, every phase (largest joint difference, deg)', S.map(M.symmetric), 0, 0.01);
    t.range(ARMS, 'the trunk and shoulders still (max drift of hip, shoulders, head)',
      Math.max(...['hip', 'sho', 'shoN', 'shoF', 'head'].map((k) => driftOf(S, k))), 0, 1e-9);
    t.truth(CHEST, 'the band runs from fist to fist, in front of the body', band?.from === 'fistN' && band?.to === 'fistF' &&
      band?.z === 'front');
    t.range(CHEST, 'start: a short band in front of the chest (fists apart)', dist(a.P.fistN, a.P.fistF), 36, 48);
    t.range(CHEST, 'end: the band across the chest, under the shoulder line', M.bandUnderShoulders(z), 1, 6);
    t.range(CHEST, 'end: the arms out to the full span (spread ÷ straight arms\' span)', M.fullSpan(z), 0.98, 1.01);
    for (const k of SIDES) {
      t.range(CHEST, `end: arm ${k} out in line with the shoulders, the band against the chest (tilt toward the viewer)`,
        z.J['shFwd' + k], 0, 8);
    }
    t.range(CHEST, 'end: the arms opened all the way (tilt start − end, deg; the shoulder blades squeezed)',
      a.J.shFwdN - z.J.shFwdN, 60, 75);
    const st = S.map((s) => M.bandStretch(s, fig));
    t.range(CHEST, 'the band never slack (min stretch)', Math.min(...st), 1.05, 9);
    t.range(CHEST, 'stretched at the end, within a band\'s reach (stretch)', M.bandStretch(z, fig), 2, 2.5);
    t.range(CHEST, 'still visible at full stretch (drawn width)', (band?.w || 2.8) * Math.sqrt(1 / Math.max(...st)), 1.6, 3);
    const len = S.map((s) => dist(s.P.fistN, s.P.fistF));
    t.truth(RETURN, 'the band lengthens all the way out', monotonic(within(S, ph.s1, ph.e0).map((s) => dist(s.P.fistN, s.P.fistF))));
    t.truth(RETURN, 'and shortens all the way back', monotonic(within(S, ph.e1, 1).map((s) => dist(s.P.fistN, s.P.fistF)), -1));
    const rf = riseFall(len);
    t.range(RETURN, 'the pull, s at the reference tempo', (rf.up * fig.dur) / 1000, 0.8, 1.2);
    t.range(RETURN, 'the return, s at the reference tempo', (rf.down * fig.dur) / 1000, 1.5, 2.2);
    t.range(RETURN, 'the return slower than the pull (ratio)', rf.down / rf.up, 1.5, 3);
    t.truth(RETURN, 'the pull is the tempo\'s "up" (1 s), the return its "down" (2 s)', ph.first === 'up', ph.first);
  },
  'bench-dip'(fig, S, t) {
    const [HANDS, LOWER, BACK] = ['Hands on a stable chair edge, fingers forward',
      'Lower until the elbows are at about 90 degrees', 'Shoulders down, back close to the chair'];
    const a = fig.solve(DIP.start), z = fig.solve(DIP.end), chair = propOf(fig, 'chair'), ph = keyPhases(fig);
    t.truth(HANDS, 'a chair behind the rider, facing the same way', !!chair && (chair.back ?? -1) === -1 && chair.x < a.P.hip[0]);
    if (!chair) return;
    t.range(HANDS, 'the hands stay put (max drift of wrists and fingers)',
      Math.max(...['wristN', 'wristF', 'fingersN', 'fingersF'].map((k) => driftOf(S, k))), 0, 1e-6);
    t.range(HANDS, 'the palm on the seat', M.palmOnSeat(a, fig), -0.4, 0.4);
    t.range(HANDS, 'at its front edge (wrist behind the edge)', M.wristBehindEdge(a, fig), 0, 3);
    t.range(HANDS, 'the fingers forward, over the edge (past it)', M.fingersPastEdge(a, fig), 0, 4);
    t.range(HANDS, 'the fingers point forward and down (hand\'s world angle)', M.handAngle(a), -70, -45);
    t.truth(HANDS, 'flat hands (palms on the seat)', a.q.hands === 'flat');
    t.range(HANDS, 'both hands together (the far arm drawn behind the near one)', Math.max(...S.map((s) =>
      dist(drawn(s, fig, 'wristF'), s.P.wristN))), 0, 1e-6);
    for (const k of SIDES) t.range(LOWER, `top: arm ${k} straight (elbow)`, a.J['el' + k], 0, 10);
    for (const k of SIDES) t.range(LOWER, `bottom: elbow ${k} at about 90°`, z.J['el' + k], 85, 95);
    t.range(LOWER, 'never deeper than that (largest elbow bend)', Math.max(...S.map((s) => s.J.elN)), 85, 95);
    t.range(LOWER, 'the hips go down (from the top to the bottom)', a.P.hip[1] - z.P.hip[1], 8, 12);
    t.truth(LOWER, 'the lowering is the tempo\'s "down" (2 s), the push back up its "up" (1 s)', ph.first === 'down', ph.first);
    const rf = riseFall(S.map((s) => s.P.hip[1]));
    t.range(LOWER, 'lowering, s at the reference tempo', (rf.down * fig.dur) / 1000, 1.5, 2.2);
    t.range(LOWER, 'pushing up, s at the reference tempo', (rf.up * fig.dur) / 1000, 0.7, 1.2);
    t.span(BACK, 'shoulders down: the shoulders above the elbows, every phase', S.map(M.shoulderAboveElbow), 3, 20);
    t.range(BACK, 'bottom: the elbows point back (behind the wrists)', M.elbowBehindWrist(z), 3, 8);
    t.range(BACK, 'bottom: the upper arm at most level, never above the shoulder (world angle, deg)', wrap(z.A.uarmN), -180, -150);
    t.span(BACK, 'the trunk upright, every phase (deg)', S.map((s) => s.A.trunk), 89, 91);
    t.span(BACK, 'the head in line (neck), every phase', S.map((s) => s.J.neck), -1, 1);
    t.span(BACK, 'the back close to the chair, never touching it (gap to its front), every phase',
      S.map((s) => M.backToChair(s, fig)), 1, 5.5);
    t.range(BACK, 'closer still at the bottom (gap)', M.backToChair(z, fig), 1, 3);
    for (const k of ['heelN', 'toeCN', 'heelF', 'toeCF']) t.range('feet', `${k} planted (max drift)`, driftOf(S, k), 0, 1e-6);
    t.span('feet', 'feet flat, every phase (foot angle)', S.map((s) => wrap(s.A.footN)), -1, 1);
    t.range('feet', 'bottom: the knees bent about 90° (knee)', z.J.kneeN, 80, 100);
  },
  'wall-sit'(fig, S, t) {
    const [BACK, KNEES, BREATHE] = ['Back flat against the wall', 'Knees at about 90 degrees, above the ankles',
      'Breathe steadily'];
    const s = S[0], wall = propOf(fig, 'wall');
    t.truth(BACK, 'a wall behind the rider', !!wall && (wall.side ?? -1) === -1 && wall.x < s.P.hip[0]);
    if (!wall) return;
    t.range(BACK, 'the pelvis against the wall (gap)', M.pelvisToWall(s, fig), 0, 0.6);
    t.range(BACK, 'the upper back against it (gap)', M.backToWall(s, fig), 0, 1.2);
    t.range(BACK, 'the head against it or just off it (gap)', M.headToWall(s, fig), 0, 1.5);
    t.range(BACK, 'nothing through the wall (the body\'s hindmost point vs the wall)',
      Math.min(...outline(s, fig).map(([x, , r]) => x - r)) - wall.x, -0.05, 0.6);
    t.range(BACK, 'the back straight (spine)', s.J.spine, -1, 1);
    t.range(BACK, 'the trunk upright along the wall (deg)', s.A.trunk, 90, 96);
    t.range(KNEES, 'thighs level, both (largest angle off level, deg)', M.thighLevel(s), 0, 3);
    for (const k of SIDES) t.range(KNEES, `knee ${k} at about 90°`, s.J['knee' + k], 85, 95);
    t.range(KNEES, 'the knee over the ankle (x offset)', M.kneeOverAnkle(s), -1.5, 1.5);
    t.range(KNEES, 'the shins vertical (largest angle off vertical, deg)', M.shinFromVertical(s), 0, 3);
    t.range(KNEES, 'the feet flat (foot angle)', Math.abs(wrap(s.A.footN)), 0, 1);
    t.range(KNEES, 'the heels on the floor', s.P.heelCN[1] - B.rHeel, -0.4, 0.4);
    t.range(BREATHE, 'a steady hold: the pose stays still (max move)', Math.max(...S.map((x) => moveBetween(x, s))), 0, 1e-9);
    t.range(BREATHE, 'the arms relaxed, hanging (upper arm\'s world angle)', M.armsHang(s), -100, -75);
    t.range(BREATHE, 'the hands free, not pushing on the knees (fist behind the knee)', s.P.kneeN[0] - s.P.fistN[0], 10, 40);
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
  return checkFigure(define(def), spec).map((r) => ({ group: 'CHECKS', check: r.name, value: f2(r.value), want: r.want, ok: r.ok }));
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

  test('poses-front: the five figures of the catalogue, one sound deep-frozen PoseDef each, checks for each', () => {
    assert.ok(Object.isFrozen(POSES));
    assert.deepEqual(POSES.map((d) => d.id), FIGURE_IDS);
    for (const d of POSES) {
      assert.deepEqual(checkPoseDef(d), [], d.id);
      assert.ok(isDeepFrozen(d), `${d.id} deep-frozen`);
    }
    assert.deepEqual(Object.keys(CHECKS), FIGURE_IDS);
    assert.deepEqual(POSES.filter((d) => keyPhases(define(d)).hold).map((d) => d.id), ['side-plank', 'wall-sit'], 'two holds');
    assert.deepEqual(POSES.filter((d) => d.view === 'front').map((d) => d.id), ['jumping-jack', 'side-plank', 'band-pull-apart']);
  });
  test('CHECKS: a spec for each figure in the shared harness\'s vocabulary (tests/figure.test.mjs reads it)', () => {
    assert.ok(isDeepFrozen(CHECKS));
    for (const [id, spec] of Object.entries(CHECKS)) {
      const phases = Object.keys(spec).filter((k) => !SPEC_KEYS.includes(k));
      assert.ok(phases.length >= 1, `${id}: form checks`);
      const fig = define(POSES.find((d) => d.id === id)), s = fig.solve(0);
      for (const k of phases) {
        const block = spec[k];
        assert.ok(block && typeof block === 'object' && !Array.isArray(block), `${id}.${k}: a phase block`);
        assert.ok(k === 'all' || (block.at >= 0 && block.at < 1), `${id}.${k}: a phase in [0, 1)`);
        for (const m of Object.keys(block).filter((x) => x !== 'at')) {
          assert.ok(spec.measures?.[m] || SHARED[m] || m in s.J || /^[xy]\.\w+$/.test(m), `${id}.${k}.${m}: a measure or a joint`);
        }
      }
    }
  });
  for (const def of POSES) {
    test(`${def.id}: the figure bar — format, catalogue, bones, path data, view box, surface, ranges, loop, tempo`,
      () => assert.deepEqual(failing(genericChecks(def)), []));
    test(`${def.id}: CHECKS through the shared harness (checkFigure)`, () => assert.deepEqual(failing(specChecks(def)), []));
    const rows = tipChecks(def);
    for (const group of new Set(rows.map((r) => r.group))) {
      test(`${def.id}: ${group}`, () => assert.deepEqual(failing(rows.filter((r) => r.group === group)), []));
    }
  }
  test('bad form fails: a sagging side plank, arms out of step, bent arms, too deep a dip, a wall sit too high', () => {
    const byId = Object.fromEntries(POSES.map((d) => [d.id, d]));
    const deep = (o) => {
      for (const v of Object.values(o)) if (v && typeof v === 'object') deep(v);
      return Object.freeze(o);
    };
    const mutant = (id, edit) => { const d = structuredClone(byId[id]); edit(d); return deep(d); };
    const setKeys = (d, at, pose) => { for (const i of at) d.keys[i][1] = typeof pose === 'function' ? pose(d.keys[i][1]) : pose; };
    const bad = (def) => new Set(report(def).filter((r) => !r.ok).map((r) => `${r.group} · ${r.check}`));
    const [JUMP, SOFT, ARMS, CHEST, LOWER, BACK, KNEES, WALL, LINE, ELBOW] = ['Jump the feet wide and the arms overhead',
      'Land softly on the balls of the feet', 'Arms straight at shoulder height',
      'Pull the band to your chest by squeezing the shoulder blades', 'Lower until the elbows are at about 90 degrees',
      'Shoulders down, back close to the chair', 'Knees at about 90 degrees, above the ankles', 'Back flat against the wall',
      'Hips lifted, body in one line', 'Elbow under the shoulder'];
    const cases = [
      ['the side plank\'s hips sag', mutant('side-plank', (d) => { d.keys[0][1].spine = -12; }),
        [`${LINE} · no sag or hitch at the waist (lateral spine bend)`, 'CHECKS · spine flexion']],
      ['the side plank\'s elbow out past the shoulder', mutant('side-plank', (d) => { d.keys[0][1].abs.uarmF = -75; }),
        [`${ELBOW} · the bottom elbow under its shoulder (x offset)`, 'CHECKS · hold@0: elbowUnderShoulder']],
      ['the jack\'s arms ahead of its legs', mutant('jumping-jack', (d) => setKeys(d, [2, 5], (k) => ({ ...k, sh: 140 }))),
        [`${JUMP} · arms and legs in step, every phase (progress apart)`, 'CHECKS · all: inStep']],
      ['the jack lands on its heels', mutant('jumping-jack', (d) => setKeys(d, [0, 1, 6], (k) => ({ ...k, abs: { foot: 0 } }))),
        [`${SOFT} · together: on the balls of the feet (heels over the lowest point)`]],
      ['the pull-apart with bent elbows', mutant('band-pull-apart', (d) => { d.base.el = 30; }),
        [`${ARMS} · arm N straight, every phase (elbow)`, 'CHECKS · all: elN']],
      ['the pull-apart stopping short of the chest', mutant('band-pull-apart', (d) => setKeys(d, [3, 4], { sh: 84.6, fwd: { sh: 30 } })),
        [`${CHEST} · end: arm N out in line with the shoulders, the band against the chest (tilt toward the viewer)`,
          'CHECKS · end@0.4: shFwdN']],
      ['the dip too deep', mutant('bench-dip', (d) => setKeys(d, [2, 3], { x: 4.3, y: 12 })),
        [`${LOWER} · bottom: elbow N at about 90°`, 'CHECKS · bottom@0.67: elN']],
      ['the dip with the back away from the chair', mutant('bench-dip', (d) => setKeys(d, [0, 1], { x: 12, y: 24 })),
        [`${BACK} · the back close to the chair, never touching it (gap to its front), every phase`]],
      ['the wall sit with the hips high', mutant('wall-sit', (d) => setKeys(d, [0], (k) => ({ ...k, hip: 60, knee: 64 }))),
        [`${KNEES} · thighs level, both (largest angle off level, deg)`]],
      ['the wall sit off the wall', mutant('wall-sit', (d) => { d.props = d.props.map((p) => (p.type === 'wall' ? { ...p, x: -36 } : p)); }),
        [`${WALL} · the pelvis against the wall (gap)`, 'CHECKS · hold@0: pelvisToWall']],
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
  test('the still pair and the catalogue tile: the holds show one pose, the moves their start and end', () => {
    for (const d of POSES) {
      const ph = keyPhases(define(d));
      if (ph.hold) assert.deepEqual([ph.start, ph.end, ph.clear], [0, 0, 0], d.id);
      else assert.ok(Math.abs(ph.start - PHASES[d.id].start) < 0.02 && Math.abs(ph.end - PHASES[d.id].end) < 0.02, d.id);
    }
  });
  // (H6 check) The tip rows are labelled with the tips' words, typed here: tie them to the app's copy, so a reworded
  // tip (F1's en.js block) fails here and its figure is looked at again instead of keeping stale labels (as the floor
  // pack's dead bug did).
  test('tips: the rows check each exercise\'s own three tips, word for word (en.js ex.<id>.cue.1–3)', async () => {
    const { STRINGS } = await import('../js/ui/strings.js');
    for (const d of POSES) {
      const groups = new Set(tipChecks(d).map((r) => r.group));
      for (const n of [1, 2, 3]) {
        const cue = STRINGS[`ex.${d.id}.cue.${n}`];
        assert.ok(typeof cue === 'string' && cue.endsWith('.'), `${d.id}: ex.${d.id}.cue.${n} is a sentence`);
        assert.ok(groups.has(cue.slice(0, -1)),
          `${d.id}: no rows check tip ${n}, "${cue}" (rows: ${[...groups].join(' | ')})`);
      }
    }
  });
  // (H6 check) js/figure/* is pure (CONTRACT_CHANGES §5.14); tests/figure.test.mjs reads only the rig, the registry and
  // the prototype's file for it, so this pack's file is read here.
  test('poses-front.js is pure like the rest of js/figure/: no DOM, no copy, no Intl, imports only the rig',
    async () => {
      const { readFileSync } = await import('node:fs');
      const code = readFileSync(new URL('../js/figure/poses-front.js', import.meta.url), 'utf8')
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
        const name = `${r.group} · ${r.check}`.padEnd(104);
        console.log(`  ${r.ok ? 'ok  ' : 'FAIL'} ${name} ${String(r.value).padStart(14)}  ${r.want}`);
      }
    }
  }
}

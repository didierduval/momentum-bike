// Floor figures' checks (2.0 H1; ARCHITECTURE §10 D37, PLAN §8.1, §8.4): js/figure/poses-floor.js through the rig
// (js/figure/rig.js define + solve), sampled 240 times a loop, in the true side-view geometry (the far limbs' drawing
// shift left out). First the bar every figure meets: the frozen pose format, a side view on a floor and a mat only,
// ≤ 1 KB raw; constant bones; nothing NaN; drawn path data ≤ 2 KB a frame; resting on the mat (lowest point ±0.4);
// planted contacts (≤ 0.3 drift); joint ranges; a seamless loop with no jumps; u = 0 and u = 0.5 inside held poses;
// short authored pauses (≤ 0.2 of the loop at either end: the player adds the tempo's hold at the end pose).
// Then each figure against its exercise's three tips (the exercises research behind PLAN §8.4; F1 words them as
// ex.<id>.cue.1–3):
//   plank    — Elbows under the shoulders · Straight line from head to heels · Squeeze the glutes and keep breathing
//   crunch   — Knees bent, fingertips by the ears · Curl the shoulders off the floor · Breathe out on the way up,
//              lower slowly
//   dead-bug — Lower back pressed to the floor · Extend the opposite arm and leg slowly · Breathe out as you reach
//   bird-dog — Hands under the shoulders, knees under the hips · Reach the opposite arm and leg long · Keep the hips
//              level
// `CHECKS` gives the same figures to the shared harness (tests/figure-checks.mjs `checkFigure`, F4) in its vocabulary
// (the prototype's check blocks): tests/figure.test.mjs and dev/figure-lab.html read `CHECKS` from every
// tests/figure-checks-<pack>.mjs, and `specChecks` runs those specs here too.
// Pure checks (`genericChecks`, `tipChecks`, `specChecks`, `floorChecks` return rows; the lab page can import them).
// Under Node the file also registers its node:test tests, so tests/figure.test.mjs (F4), which imports it, runs them
// in the suite; alone: node --test tests/figure-checks-floor.mjs (`node tests/figure-checks-floor.mjs --table` also
// prints every row).
import { define, checkPoseDef, B, FOOT, util, fit, frame } from '../js/figure/rig.js';
import { POSES } from '../js/figure/poses-floor.js';

const { dist, wrap } = util;

/** The figure ids of this file: the catalogue's exercise ids (PLAN §8.4 #9, #13, #11, #12). */
export const FLOOR_IDS = Object.freeze(['plank', 'crunch', 'dead-bug', 'bird-dog']);
/** The surface every floor figure rests on: the top of its mat. */
export const MAT_TOP = 1.6;
const N = 240;                       // samples a loop
const START = 0.02, END = 0.5;       // phases inside the held start and end poses

// Anatomical joint ranges in the rig's signs (the prototype's check.mjs, plus the wrist, the spine and the neck).
// A flat palm under a vertical forearm bends the wrist ≈ 85–90° (as in the prototype's push-up), hence ±95. Kneeling
// on the tops of the feet needs ≈ 75° of plantar flexion in the rig's one-piece foot (ankle and midfoot together), so
// the bird dog's ankles may go to −80.
const RANGES = Object.freeze({ knee: [-2, 150], el: [-2, 150], hip: [-30, 140], sh: [-60, 185], ankle: [-50, 45],
  wr: [-95, 95] });
const OWN_RANGES = Object.freeze({ 'bird-dog': { ankle: [-80, 45] } });

// Points that stay put over the loop (≤ 0.3): what rests on the mat, and what the tips say stays still.
const PLANTED = Object.freeze({
  plank: ['toeCN', 'toeCF', 'elbowN', 'elbowF', 'wristN', 'wristF', 'fingersN', 'fingersF'],
  crunch: ['heelN', 'toeCN', 'heelF', 'toeCF', 'hip', 'butt', 'waist'],
  'dead-bug': ['hip', 'waist', 'sho', 'chestLow', 'butt', 'head'],
  'bird-dog': ['wristN', 'fingersN', 'kneeF', 'ankleF', 'toeCF', 'hip', 'sho'],
});

// ── geometry ──────────────────────────────────────────────────────────────────────────────────────────────────────
const f2 = (v) => (typeof v === 'number' ? (Math.round(v * 100) / 100).toString() : String(v));
const gap = (c, r) => c[1] - r - MAT_TOP; // a capsule end's lowest point above the mat
const flat = (s, k) => s.q.hands === 'flat' || s.q['hands' + k] === 'flat';
function ends(s) { // every capsule end and circle of the drawn body, [centre, radius]
  const P = s.P, c = [[P.pelvisC, B.rPelvis], [P.waistC, B.rWaist], [P.chestC, B.rChest], [P.head, B.headR],
    [P.sho, B.rUarm[0]], [P.hip, B.rThigh[0]]];
  for (const k of ['N', 'F']) {
    c.push([P['knee' + k], B.rThigh[1]], [P['ankle' + k], B.rShin[1]], [P['heelC' + k], B.rHeel],
      [P['toeC' + k], B.rToe], [P['elbow' + k], B.rUarm[1]], [P['wrist' + k], B.rFarm[1]]);
    c.push(...(flat(s, k) ? [[P['wrist' + k], B.rPalm], [P['fingers' + k], B.rFingers]] : [[P['fist' + k], B.fist]]));
  }
  return c;
}
const lowest = (s) => Math.min(...ends(s).map(([p, r]) => gap(p, r)));
const lineDev = (p, a, b) => { // signed distance of p from the line a-b
  const dx = b[0] - a[0], dy = b[1] - a[1];
  return ((p[0] - a[0]) * dy - (p[1] - a[1]) * dx) / Math.hypot(dx, dy);
};
const footLen = (k) => Math.hypot(FOOT[k][0], FOOT[k][1]);
const BONES = [['hip', 'waist', B.lumbar], ['waist', 'sho', B.thorax], ['sho', 'head', B.neck],
  ['head', 'crown', B.headR]];
for (const s of ['N', 'F']) {
  BONES.push(['hip', 'knee' + s, B.thigh], ['knee' + s, 'ankle' + s, B.shin], ['sho', 'elbow' + s, B.uarm],
    ['elbow' + s, 'wrist' + s, B.farm], ['wrist' + s, 'fist' + s, B.fist], ['wrist' + s, 'fingers' + s, B.palm],
    ['ankle' + s, 'heel' + s, footLen('heel')], ['ankle' + s, 'tip' + s, footLen('tip')],
    ['heel' + s, 'tip' + s, Math.hypot(FOOT.tip[0] - FOOT.heel[0], FOOT.tip[1] - FOOT.heel[1])]);
}
// the share of the loop in which a value rises and in which it falls (steps under `eps` count as still)
function riseFall(vals, eps = 1e-3) {
  let up = 0, down = 0;
  vals.forEach((v, i) => {
    const d = vals[(i + 1) % vals.length] - v;
    if (d > eps) up += 1; else if (d < -eps) down += 1;
  });
  return { up: up / vals.length, down: down / vals.length };
}
const spanOf = (vals) => Math.max(...vals) - Math.min(...vals);
const sample = (fig) => Array.from({ length: N }, (_, i) => fig.solve(i / N));
const maxMove = (a, b) => Math.max(...Object.keys(a.P).map((k) => dist(a.P[k], b.P[k])));
// the share of the loop the keys hold a pose still: consecutive keys (cyclically) that both solve to it — between
// two equal keys the rig's monotone cubic stays put, so this is the authored pause (1 for a one-pose hold)
function pauseShare(fig, pose) {
  const ts = fig.keys.map(([t]) => t), same = (u) => maxMove(fig.solve(u), pose) < 0.05;
  let share = 0;
  ts.forEach((t, i) => {
    const next = i + 1 < ts.length ? ts[i + 1] : ts[0] + 1;
    if (same(t) && same(next % 1)) share += next - t;
  });
  return share;
}
const deepFrozen = (o) => !o || typeof o !== 'object' || (Object.isFrozen(o) && Object.values(o).every(deepFrozen));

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
 * The bar every floor figure meets (PLAN §8.1): format, bones, numbers, path data, mat contact, planted contacts,
 * joint ranges and the loop.
 * @param {import('../js/figure/rig.js').PoseDef} def
 * @returns {CheckRow[]}
 */
export function genericChecks(def) {
  const { rows, range, span, truth } = rowsFor();
  const G = 'bar';
  const problems = checkPoseDef(def);
  truth(G, 'a sound PoseDef (rig.checkPoseDef)', problems.length === 0, problems.join('; ') || 'true');
  truth(G, 'a catalogue figure id', FLOOR_IDS.includes(def.id), def.id);
  truth(G, 'side view', def.view === undefined || def.view === 'side', String(def.view ?? 'side'));
  const kinds = (def.props || []).map((p) => p.type);
  truth(G, 'props: the floor and a mat only', kinds.includes('floor') && kinds.includes('mat') &&
    kinds.every((k) => k === 'floor' || k === 'mat'), kinds.join(' '));
  truth(G, 'the mat is the surface of the checks', (def.props || []).some((p) => p.type === 'mat' && p.h === MAT_TOP));
  range(G, 'pose definition, bytes of JSON (≤ 1 KB raw)', JSON.stringify(def).length, 1, 1024);
  truth(G, 'frozen, every nested object too', deepFrozen(def));

  const fig = define(def), S = sample(fig);
  truth(G, 'every point finite',
    S.every((s) => Object.values(s.P).every((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]))));
  let bone = 0;
  for (const s of S) for (const [a, b, l] of BONES) bone = Math.max(bone, Math.abs(dist(s.P[a], s.P[b]) - l));
  range(G, 'constant bone lengths (max error)', bone, 0, 1e-6);

  const vb = fit(fig);
  let drawn = 0, bad = false, outside = 0;
  for (let i = 0; i < 24; i += 1) {
    const els = frame(fig, i / 24, 'fgx', vb);
    drawn = Math.max(drawn, els.filter((e) => !String(e.a.class).split(' ').includes('ko'))
      .reduce((a, e) => a + String(e.a.d ?? '').length, 0));
    if (els.some((e) => /NaN|Infinity|undefined/.test(Object.values(e.a).join(' ')))) bad = true;
  }
  truth(G, 'no NaN, Infinity or undefined in a frame', !bad);
  range(G, 'drawn path data a frame, chars (knockout copy aside)', drawn, 1, 2048);
  for (const s of S) for (const p of Object.values(s.P)) {
    outside = Math.max(outside, vb[0] - p[0], p[0] - (vb[0] + vb[2]), vb[1] - p[1], p[1] - (vb[1] + vb[3]));
  }
  range(G, 'every point inside the view box (max overshoot)', Math.max(0, outside), 0, 0);

  span(G, 'lowest point vs the mat, every phase', S.map(lowest), -0.4, 0.4);
  for (const k of PLANTED[def.id] || []) {
    range(G, `${k} stays put (max drift)`, Math.max(...S.map((s) => dist(s.P[k], S[0].P[k]))), 0, 0.3);
  }
  const rng = { ...RANGES, ...(OWN_RANGES[def.id] || {}) };
  for (const [j, [lo, hi]] of Object.entries(rng)) {
    for (const k of ['N', 'F']) span(G, `${j}${k} range`, S.map((s) => s.J[j + k]), lo, hi);
  }
  span(G, 'spine range', S.map((s) => s.J.spine), -5, 40);
  span(G, 'neck range', S.map((s) => s.J.neck), -15, 25);

  const moveBetween = (u, v) => {
    const p = fig.solve(u).P, q = fig.solve(v).P;
    return Math.max(...Object.keys(p).map((k) => dist(p[k], q[k])));
  };
  range(G, 'seamless loop: u = 0 vs u → 1 (max distance)', moveBetween(0, 1 - 1e-9), 0, 1e-3);
  let step = 0;
  S.forEach((s, i) => { for (const k in s.P) step = Math.max(step, dist(s.P[k], S[(i + 1) % N].P[k])); });
  range(G, 'no jumps: max move between samples (1/240 loop)', step, 0, 3);
  range(G, 'u = 0 is a held start pose (max move to u = 0.02)', moveBetween(0, START), 0, 0.05);
  range(G, 'u = 0.5 is a held end pose (max move, u = 0.48 to 0.52)',
    Math.max(moveBetween(0.48, END), moveBetween(END, 0.52)), 0, 0.05);
  // The player re-times a loop to the exercise's tempo (js/ui/figure.js repTimeline, F4): the moves out and back take
  // the tempo's down and up, the tempo's hold is spent at the end pose, and the keys' own pauses keep their share of
  // the moving time. So the keys pause only briefly at either end, as the prototype's figures do (0.08–0.20), and the
  // hold stays the tempo's: a 0.4 pause made the bird dog reach in 0.56 s and hold 2.8 s at its 1 s / 2 s tempo.
  const startPause = pauseShare(fig, fig.solve(0));
  if (startPause < 1) {
    range(G, 'authored pause at the start pose (share of the loop)', startPause, 0, 0.2);
    range(G, 'authored pause at the end pose (share of the loop)', pauseShare(fig, fig.solve(END)), 0.04, 0.2);
  }
  return rows;
}

// ── the tips, figure by figure ──────────────────────────────────────────────────────────────────────────────────────
const moved = (S, k) => spanOf(S.map((s) => s.A[k]));
const TIPS = {
  plank(fig, S, t) {
    const [ELBOWS, LINE, GLUTES] = ['Elbows under the shoulders', 'Straight line from head to heels',
      'Squeeze the glutes and keep breathing'];
    const s = fig.solve(END), P = s.P, A = s.A;
    let still = 0;
    for (const x of S) for (const k in x.P) still = Math.max(still, dist(x.P[k], S[0].P[k]));
    t.range('hold', 'a hold: the pose stays still (max move)', still, 0, 0.01);
    for (const k of ['N', 'F']) {
      t.range(ELBOWS, `elbow${k} under the shoulder (x offset)`, P['elbow' + k][0] - P.sho[0], -2, 2);
      t.range(ELBOWS, `upper arm ${k} vertical (world angle)`, A['uarm' + k], -95, -85);
      t.range(ELBOWS, `forearm ${k} on the mat (elbow end)`, gap(P['elbow' + k], B.rFarm[0]), -0.4, 0.4);
      t.range(ELBOWS, `forearm ${k} on the mat (wrist end)`, gap(P['wrist' + k], B.rFarm[1]), -0.4, 0.4);
      t.range(ELBOWS, `palm ${k} flat on the mat (fingers)`, gap(P['fingers' + k], B.rFingers), -0.4, 0.4);
      t.range(ELBOWS, `forearm ${k} points forward (world angle)`, A['farm' + k], -8, 8);
    }
    t.range(LINE, 'hip off the ankle–shoulder line', lineDev(P.hip, P.ankleN, P.sho), -1.5, 1.5);
    t.range(LINE, 'knee off the ankle–shoulder line', lineDev(P.kneeN, P.ankleN, P.sho), -1.5, 1.5);
    t.range(LINE, 'head centre off that line, extended', lineDev(P.head, P.ankleN, P.sho), -2.5, 2.5);
    t.range(LINE, 'neck neutral', s.J.neck, -5, 5);
    t.range(LINE, 'spine straight', s.J.spine, -2, 2);
    t.range(LINE, 'knees straight', s.J.kneeN, -1, 3);
    t.range(LINE, 'body rises gently to the shoulders (trunk angle)', A.trunk, 4, 15);
    t.range(GLUTES, 'hips neither sag nor pike (hip angle)', s.J.hipN, -3, 3);
    t.range(GLUTES, 'pelvis held off the mat', gap(P.pelvisC, B.rPelvis), 5, 99);
    t.range('feet', 'toes tucked on the mat', gap(P.toeCN, B.rToe), -0.4, 0.4);
    t.range('feet', 'heels up, above the toes', P.heelCN[1] - P.toeCN[1], 3, 99);
  },
  crunch(fig, S, t) {
    const [KNEES, CURL, SLOW, NECK] = ['Knees bent, fingertips by the ears', 'Curl the shoulders off the floor',
      'Breathe out on the way up, lower slowly', 'no neck pull'];
    const a = fig.solve(START), z = fig.solve(END);
    const spine = S.map((s) => s.J.spine), neck = S.map((s) => s.J.neck);
    const handFromHead = (s) => [s.P.fistN[0] - s.P.head[0], s.P.fistN[1] - s.P.head[1]];
    t.span(KNEES, 'knees bent, every phase', S.map((s) => s.J.kneeN), 80, 115);
    t.span(KNEES, 'feet flat (world angle), every phase', S.map((s) => s.A.footN), -2, 2);
    t.range(KNEES, 'heels on the mat', gap(a.P.heelCN, B.rHeel), -0.4, 0.4);
    t.range(KNEES, 'toes on the mat', gap(a.P.toeCN, B.rToe), -0.4, 0.4);
    for (const k of ['N', 'F']) {
      t.span(KNEES, `hand ${k} at the ear (fist to head centre)`,
        S.map((s) => dist(s.P['fist' + k], s.P.head)), 0, 2.5);
    }
    t.range(KNEES, 'hands ride with the head, never pull it (max move vs the head)',
      Math.max(...S.map((s) => dist(handFromHead(s), handFromHead(S[0])))), 0, 0.5);
    t.range(CURL, 'start: lying flat (spine)', a.J.spine, -2, 2);
    t.range(CURL, 'start: upper back on the mat', gap(a.P.chestC, B.rChest), -0.4, 0.4);
    t.range(CURL, 'start: head resting on the mat', gap(a.P.head, B.headR), -0.4, 0.4);
    t.range(CURL, 'top: upper spine curled', z.J.spine, 25, 40);
    t.range(CURL, 'top: shoulder blades off the mat (upper back gap)', gap(z.P.chestC, B.rChest), 3, 15);
    t.range(CURL, 'top: shoulders lifted (rise of the shoulder joint)', z.P.sho[1] - a.P.sho[1], 6, 15);
    t.span(CURL, 'low back stays on the mat, every phase', S.map((s) => gap(s.P.waistC, B.rWaist)), -0.4, 0.4);
    t.span(CURL, 'pelvis stays on the mat, every phase', S.map((s) => gap(s.P.pelvisC, B.rPelvis)), -0.4, 0.4);
    t.range(CURL, 'pelvis does not rock (trunk angle span)', spanOf(S.map((s) => s.A.trunk)), 0, 0.5);
    t.span(NECK, 'neck flexion, every phase', neck, 5, 20);
    t.range(NECK, 'head follows the thorax (neck span)', spanOf(neck), 0, 8);
    t.range(NECK, 'while the spine curls (spine span)', spanOf(spine), 25, 40);
    t.range(NECK, 'top: elbows up, not drawn toward the knees (upper arm world angle)', z.A.uarmN, 70, 135);
    const rf = riseFall(spine);
    t.range(SLOW, 'curl up, share of the loop', rf.up, 0.2, 0.45);
    t.range(SLOW, 'lowering takes longer than the curl (ratio)', rf.down / rf.up, 1.3, 3);
  },
  'dead-bug'(fig, S, t) {
    const [BACK, REACH] = ['Lower back pressed to the floor', 'Extend the opposite arm and leg slowly'];
    const a = fig.solve(START), z = fig.solve(END);
    for (const [name, c, r] of [['low back', 'waistC', B.rWaist], ['pelvis', 'pelvisC', B.rPelvis],
      ['upper back', 'chestC', B.rChest], ['head', 'head', B.headR]]) {
      t.span(BACK, `${name} on the mat, every phase`, S.map((s) => gap(s.P[c], r)), -0.4, 0.4);
    }
    t.span(BACK, 'spine flat, every phase', S.map((s) => s.J.spine), -2, 2);
    for (const k of ['N', 'F']) {
      t.range('start', `arm ${k} up to the ceiling (world angle)`, a.A['uarm' + k], 85, 95);
      t.range('start', `arm ${k} straight`, a.J['el' + k], -2, 5);
      t.range('start', `hip ${k} at 90 (tabletop)`, a.J['hip' + k], 80, 95);
      t.range('start', `knee ${k} at 90 (tabletop)`, a.J['knee' + k], 80, 95);
      t.range('start', `shin ${k} level (world angle)`, a.A['shin' + k], -8, 8);
    }
    t.range(REACH, 'the far arm moves (span, deg)', moved(S, 'uarmF'), 60, 120);
    t.range(REACH, 'the near arm stays up (span, deg)', moved(S, 'uarmN'), 0, 1);
    t.range(REACH, 'the near leg moves (thigh span, deg)', moved(S, 'thighN'), 60, 120);
    t.range(REACH, 'the far leg stays in tabletop (thigh span, deg)', moved(S, 'thighF'), 0, 1);
    t.range(REACH, 'reach: far arm overhead (world angle)', z.A.uarmF, 155, 185);
    t.range(REACH, 'reach: far arm straight', z.J.elF, -2, 5);
    t.truth(REACH, 'reach: far hand past the crown', z.P.fistF[0] < z.P.crown[0],
      `${f2(z.P.fistF[0])} < ${f2(z.P.crown[0])}`);
    t.range(REACH, 'reach: near knee straight', z.J.kneeN, -2, 5);
    t.range(REACH, 'reach: near leg low (thigh world angle)', z.A.thighN, 0, 20);
    t.range(REACH, 'reach: near leg hovers over the mat (lowest point)',
      Math.min(gap(z.P.ankleN, B.rShin[1]), gap(z.P.heelCN, B.rHeel), gap(z.P.toeCN, B.rToe)), 2, 15);
    t.range(REACH, 'reach: far leg still in tabletop (knee)', z.J.kneeF, 80, 95);
    const rf = riseFall(S.map((s) => s.A.uarmF));
    t.range(REACH, 'loop at the reference tempo, ms', fig.dur, 3000, 6000);
    t.range(REACH, 'extending, share of the loop', rf.up, 0.25, 0.5);
    t.range(REACH, 'coming back, share of the loop', rf.down, 0.25, 0.6);
  },
  'bird-dog'(fig, S, t) {
    const [UNDER, LONG, LEVEL] = ['Hands under the shoulders, knees under the hips',
      'Reach the opposite arm and leg long', 'Keep the hips level'];
    const a = fig.solve(START), z = fig.solve(END), P = a.P;
    for (const k of ['N', 'F']) {
      t.range(UNDER, `start: hand ${k} under the shoulder (x offset)`, P['wrist' + k][0] - P.sho[0], -2, 2);
      t.range(UNDER, `start: arm ${k} vertical (world angle)`, a.A['uarm' + k], -95, -85);
      t.range(UNDER, `start: arm ${k} straight`, a.J['el' + k], -2, 5);
      t.range(UNDER, `start: palm ${k} on the mat (wrist end)`, gap(P['wrist' + k], B.rPalm), -0.4, 0.4);
      t.range(UNDER, `start: palm ${k} on the mat (fingers)`, gap(P['fingers' + k], B.rFingers), -0.4, 0.4);
      t.range(UNDER, `start: knee ${k} under the hip (x offset)`, P['knee' + k][0] - P.hip[0], -2, 2);
      t.range(UNDER, `start: thigh ${k} vertical (world angle)`, a.A['thigh' + k], -95, -85);
      t.range(UNDER, `start: knee ${k} on the mat`, gap(P['knee' + k], B.rThigh[1]), -0.4, 0.4);
      t.range(UNDER, `start: shin ${k} along the mat (ankle end)`, gap(P['ankle' + k], B.rShin[1]), -0.4, 0.4);
    }
    t.range(LONG, 'the far arm moves (span, deg)', moved(S, 'uarmF'), 60, 120);
    t.range(LONG, 'the near arm stays planted (span, deg)', moved(S, 'uarmN'), 0, 1);
    t.range(LONG, 'the near leg moves (thigh span, deg)', moved(S, 'thighN'), 60, 120);
    t.range(LONG, 'the far leg stays planted (thigh span, deg)', moved(S, 'thighF'), 0, 1);
    t.range(LONG, 'reach: far arm straight', z.J.elF, -2, 5);
    t.range(LONG, 'reach: far arm level (world angle)', z.A.uarmF, -10, 15);
    t.range(LONG, 'reach: far hand at shoulder height', z.P.wristF[1] - z.P.sho[1], -5, 5);
    t.truth(LONG, 'reach: far hand out past the head', z.P.wristF[0] > z.P.crown[0],
      `${f2(z.P.wristF[0])} > ${f2(z.P.crown[0])}`);
    t.range(LONG, 'reach: near knee straight', z.J.kneeN, -2, 5);
    t.range(LONG, 'reach: near leg level (thigh off horizontal, deg)', wrap(z.A.thighN - 180), -10, 10);
    t.range(LONG, 'reach: near ankle at hip height', z.P.ankleN[1] - z.P.hip[1], -5, 5);
    t.range(LONG, 'reach: near ankle a leg behind the hip', z.P.hip[0] - z.P.ankleN[0], 45, 49);
    const held = S.filter((s) => Math.abs(s.A.uarmF - z.A.uarmF) < 0.5 && Math.abs(s.A.thighN - z.A.thighN) < 0.5);
    t.range(LONG, 'the reach settles before the way back (share of the loop; the 2 s hold is the tempo\'s)',
      held.length / N, 0.12, 0.25);
    t.range(LEVEL, 'trunk angle span, every phase', spanOf(S.map((s) => s.A.trunk)), 0, 0.01);
    t.span(LEVEL, 'back flat (spine), every phase', S.map((s) => s.J.spine), -2, 2);
    t.range(LEVEL, 'hip height span, every phase', spanOf(S.map((s) => s.P.hip[1])), 0, 0.01);
    t.range(LEVEL, 'head steady (neck span)', spanOf(S.map((s) => s.J.neck)), 0, 0.01);
  },
};

/**
 * One floor figure against its exercise's tips (TIPS); [] for an id this file does not know.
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

// ── the shared harness's specs ──────────────────────────────────────────────────────────────────────────────────────
// A measure is (sol, fig, ctx) → number | boolean, ctx.floorY the spec's surface (here the mat's top).
const onSurface = (k, r) => (s, f, c) => s.P[k][1] - r - c.floorY;
const offShoulder = (k) => (s) => s.P[k][0] - s.P.sho[0];
const freezeSpec = (o) => {
  for (const v of Object.values(o)) if (v && typeof v === 'object') freezeSpec(v);
  return Object.freeze(o);
};

/**
 * The floor figures' specs for the shared check harness (tests/figure-checks.mjs `checkFigure`, F4), in its
 * vocabulary — the prototype's check blocks: `floorY` (the surface), `fixed` (planted points), `spine`, `bodyLine`,
 * `rise`, `ranges` (joint ranges replacing the defaults), `measures` and phase checks `{ at, <measure>: [lo, hi] |
 * true }` (`all`: every phase). tests/figure.test.mjs requires a `CHECKS` entry for every figure of the registry and
 * dev/figure-lab.html shows the rows live; the tips' own rows above stay this file's.
 * @type {Readonly<Record<string, object>>}
 */
export const CHECKS = freezeSpec({
  plank: {
    floorY: MAT_TOP, fixed: PLANTED.plank, spine: [-2, 2], bodyLine: 1.5,
    measures: { elbowAheadN: offShoulder('elbowN'), elbowAheadF: offShoulder('elbowF'),
      forearmOnMatN: onSurface('wristN', B.rFarm[1]), forearmOnMatF: onSurface('wristF', B.rFarm[1]),
      headOffLine: (s) => lineDev(s.P.head, s.P.ankleN, s.P.sho), pelvisOffMat: onSurface('pelvisC', B.rPelvis),
      toesOnMat: onSurface('toeCN', B.rToe), heelsOverToes: (s) => s.P.heelCN[1] - s.P.toeCN[1] },
    hold: { at: 0, elbowAheadN: [-2, 2], elbowAheadF: [-2, 2], forearmOnMatN: [-0.4, 0.4], forearmOnMatF: [-0.4, 0.4],
      hipN: [-3, 3], kneeN: [-1, 3], neck: [-5, 5], headOffLine: [-2.5, 2.5], pelvisOffMat: [5, 99],
      toesOnMat: [-0.4, 0.4], heelsOverToes: [3, 99] },
  },
  crunch: {
    floorY: MAT_TOP, fixed: PLANTED.crunch, rise: { sho: [START, END, 6, 15] },
    measures: { footAngleN: (s) => s.A.footN, fistToHeadN: (s) => dist(s.P.fistN, s.P.head),
      fistToHeadF: (s) => dist(s.P.fistF, s.P.head), lowBackOnMat: onSurface('waistC', B.rWaist),
      pelvisOnMat: onSurface('pelvisC', B.rPelvis), upperBackOffMat: onSurface('chestC', B.rChest),
      headOffMat: onSurface('head', B.headR), upperArmAngleN: (s) => s.A.uarmN },
    all: { kneeN: [80, 115], footAngleN: [-2, 2], fistToHeadN: [0, 2.5], fistToHeadF: [0, 2.5],
      lowBackOnMat: [-0.4, 0.4], pelvisOnMat: [-0.4, 0.4], neck: [5, 20] },
    start: { at: START, spine: [-2, 2], upperBackOffMat: [-0.4, 0.4], headOffMat: [-0.4, 0.4] },
    top: { at: END, spine: [25, 40], upperBackOffMat: [3, 15], upperArmAngleN: [70, 135] },
  },
  'dead-bug': {
    floorY: MAT_TOP, fixed: PLANTED['dead-bug'], spine: [-2, 2],
    measures: { lowBackOnMat: onSurface('waistC', B.rWaist), pelvisOnMat: onSurface('pelvisC', B.rPelvis),
      upperBackOnMat: onSurface('chestC', B.rChest), headOnMat: onSurface('head', B.headR),
      upperArmAngleN: (s) => s.A.uarmN, upperArmAngleF: (s) => s.A.uarmF, shinAngleN: (s) => s.A.shinN,
      shinAngleF: (s) => s.A.shinF, thighAngleN: (s) => s.A.thighN,
      legOverMat: (s, f, c) => Math.min(s.P.ankleN[1] - B.rShin[1], s.P.heelCN[1] - B.rHeel, s.P.toeCN[1] - B.rToe) -
        c.floorY,
      handPastCrownF: (s) => s.P.fistF[0] < s.P.crown[0] },
    all: { lowBackOnMat: [-0.4, 0.4], pelvisOnMat: [-0.4, 0.4], upperBackOnMat: [-0.4, 0.4], headOnMat: [-0.4, 0.4] },
    start: { at: START, upperArmAngleN: [85, 95], upperArmAngleF: [85, 95], elN: [-2, 5], elF: [-2, 5],
      hipN: [80, 95], hipF: [80, 95], kneeN: [80, 95], kneeF: [80, 95], shinAngleN: [-8, 8], shinAngleF: [-8, 8] },
    reach: { at: END, upperArmAngleF: [155, 185], elF: [-2, 5], handPastCrownF: true, kneeN: [-2, 5],
      thighAngleN: [0, 20], legOverMat: [2, 15], kneeF: [80, 95] },
  },
  'bird-dog': {
    floorY: MAT_TOP, fixed: PLANTED['bird-dog'], spine: [-2, 2], ranges: OWN_RANGES['bird-dog'],
    measures: { handUnderShoN: offShoulder('wristN'), handUnderShoF: offShoulder('wristF'),
      kneeUnderHipN: (s) => s.P.kneeN[0] - s.P.hip[0], kneeUnderHipF: (s) => s.P.kneeF[0] - s.P.hip[0],
      kneeOnMatN: onSurface('kneeN', B.rThigh[1]), kneeOnMatF: onSurface('kneeF', B.rThigh[1]),
      upperArmAngleF: (s) => s.A.uarmF, handAtShoulderF: (s) => s.P.wristF[1] - s.P.sho[1],
      handPastHeadF: (s) => s.P.wristF[0] > s.P.crown[0], legOffLevelN: (s) => wrap(s.A.thighN - 180),
      ankleAtHipN: (s) => s.P.ankleN[1] - s.P.hip[1] },
    start: { at: START, handUnderShoN: [-2, 2], handUnderShoF: [-2, 2], elN: [-2, 5], elF: [-2, 5],
      kneeUnderHipN: [-2, 2], kneeUnderHipF: [-2, 2], kneeOnMatN: [-0.4, 0.4], kneeOnMatF: [-0.4, 0.4] },
    reach: { at: END, elF: [-2, 5], upperArmAngleF: [-10, 15], handAtShoulderF: [-5, 5], handPastHeadF: true,
      kneeN: [-2, 5], legOffLevelN: [-10, 10], ankleAtHipN: [-5, 5] },
  },
});

/** The spec keys that are not phase checks (the shared harness's vocabulary). */
const SPEC_KEYS = Object.freeze(['floorY', 'ground', 'fixed', 'feetFixed', 'balance', 'spine', 'bodyLine', 'bandTaut',
  'rise', 'ranges', 'measures']);

/**
 * One floor figure against its CHECKS spec, read as the shared harness reads it (a phase check's measure is the
 * spec's own or a joint); [] for an id without a spec.
 * @param {import('../js/figure/rig.js').PoseDef} def
 * @returns {CheckRow[]}
 */
export function specChecks(def) {
  const spec = CHECKS[def.id];
  if (!spec) return [];
  const { rows, range, span, truth } = rowsFor();
  const G = 'shared spec (CHECKS)', fig = define(def), S = sample(fig), ctx = { floorY: spec.floorY ?? 0 };
  span(G, 'floorY: lowest point vs the surface, every phase', S.map((s) => lowest(s) + MAT_TOP - ctx.floorY),
    -0.4, 0.4);
  for (const k of spec.fixed || []) {
    range(G, `fixed: ${k} (max drift)`, Math.max(...S.map((s) => dist(s.P[k], S[0].P[k]))), 0, 0.3);
  }
  if (spec.spine) span(G, 'spine, every phase', S.map((s) => s.J.spine), spec.spine[0], spec.spine[1]);
  if (spec.bodyLine) {
    range(G, 'bodyLine: hip off the ankle–shoulder line (max)',
      Math.max(...S.map((s) => Math.abs(lineDev(s.P.hip, s.P.ankleN, s.P.sho)))), 0, spec.bodyLine);
  }
  for (const [k, [u0, u1, lo, hi]] of Object.entries(spec.rise || {})) {
    range(G, `rise: ${k} from u = ${u0} to ${u1}`, fig.solve(u1).P[k][1] - fig.solve(u0).P[k][1], lo, hi);
  }
  for (const [j, [lo, hi]] of Object.entries(spec.ranges || {})) {
    for (const k of ['N', 'F']) span(G, `ranges: ${j}${k}`, S.map((s) => s.J[j + k]), lo, hi);
  }
  for (const [name, phase] of Object.entries(spec)) {
    if (SPEC_KEYS.includes(name)) continue;
    const sols = name === 'all' ? S : [fig.solve(phase.at)];
    truth(G, `${name}: a phase in [0, 1)`, name === 'all' || (phase.at >= 0 && phase.at < 1),
      name === 'all' ? 'every phase' : String(phase.at));
    for (const [k, want] of Object.entries(phase)) {
      if (k === 'at') continue;
      const fn = spec.measures?.[k];
      if (!fn && !(k in S[0].J)) { truth(G, `${name}: ${k}`, false, 'no such measure or joint'); continue; }
      const vals = sols.map((s) => (fn ? fn(s, fig, ctx) : s.J[k]));
      if (Array.isArray(want)) span(G, `${name}: ${k}`, vals, want[0], want[1]);
      else truth(G, `${name}: ${k}`, vals.every((v) => v === want), String(vals.every((v) => v === want)));
    }
  }
  return rows;
}

/**
 * Every check of one floor figure: the bar, its exercise's tips, then its shared spec (CHECKS).
 * @param {import('../js/figure/rig.js').PoseDef} def
 * @returns {CheckRow[]}
 */
export function floorChecks(def) {
  return [...genericChecks(def), ...tipChecks(def), ...specChecks(def)];
}

// ── node:test (Node only; a browser page imports the checks above) ────────────────────────────────────────────────
if (globalThis.process?.versions?.node) {
  const { test } = await import('node:test');
  const { default: assert } = await import('node:assert/strict');
  const failing = (rows) => rows.filter((r) => !r.ok)
    .map((r) => `${r.group} · ${r.check}: ${r.value} not in ${r.want}`);

  test('poses-floor: the four floor figures of the catalogue, one sound PoseDef each, frozen', () => {
    assert.ok(Object.isFrozen(POSES));
    assert.deepEqual(POSES.map((d) => d.id), FLOOR_IDS);
    for (const d of POSES) assert.deepEqual(checkPoseDef(d), [], d.id);
  });
  test('CHECKS: a spec for each floor figure in the shared harness\'s vocabulary (tests/figure.test.mjs reads it)',
    () => {
      assert.deepEqual(Object.keys(CHECKS), FLOOR_IDS);
      assert.ok(deepFrozen(CHECKS));
      for (const [id, spec] of Object.entries(CHECKS)) {
        assert.equal(spec.floorY, MAT_TOP, `${id}: the checks' surface is the mat`);
        assert.ok(spec.fixed?.length, `${id}: planted points`);
        const phases = Object.keys(spec).filter((k) => !SPEC_KEYS.includes(k));
        assert.ok(phases.length >= 1, `${id}: form checks`);
        for (const k of phases) {
          assert.ok(spec[k] && typeof spec[k] === 'object' && !Array.isArray(spec[k]), `${id}.${k}: a phase check`);
        }
        for (const [m, fn] of Object.entries(spec.measures || {})) assert.equal(typeof fn, 'function', `${id}: ${m}`);
      }
      assert.deepEqual(CHECKS['bird-dog'].ranges, { ankle: [-80, 45] }, 'kneeling on the tops of the feet');
    });
  for (const def of POSES) {
    test(`${def.id}: the figure bar — format, bones, path data, on the mat, planted contacts, joint ranges, loop`,
      () => assert.deepEqual(failing(genericChecks(def)), []));
    const rows = tipChecks(def);
    for (const group of new Set(rows.map((r) => r.group))) {
      test(`${def.id}: ${group}`, () => assert.deepEqual(failing(rows.filter((r) => r.group === group)), []));
    }
    test(`${def.id}: its shared spec (CHECKS) holds`, () => assert.deepEqual(failing(specChecks(def)), []));
  }
  if (globalThis.process.argv.includes('--table')) {
    for (const def of POSES) {
      console.log(`\n${def.id}`);
      for (const r of floorChecks(def)) {
        const name = `${r.group} · ${r.check}`.padEnd(96);
        console.log(`  ${r.ok ? 'ok  ' : 'FAIL'} ${name} ${r.value.padStart(14)}  ${r.want}`);
      }
    }
  }
}

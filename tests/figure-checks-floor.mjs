// Floor figures' checks (2.0 H1; ARCHITECTURE §10 D37, PLAN §8.1, §8.4): js/figure/poses-floor.js through the rig
// (js/figure/rig.js define + solve), sampled 240 times a loop, in the true side-view geometry (the far limbs' drawing
// shift left out). First the bar every figure meets: the frozen pose format, a side view on a floor and a mat only,
// ≤ 1 KB raw; constant bones; nothing NaN; drawn path data ≤ 2 KB a frame; resting on the mat (lowest point ±0.4);
// planted contacts (≤ 0.3 drift); joint ranges; a seamless loop with no jumps; u = 0 and u = 0.5 inside held poses.
// Then each figure against its exercise's three tips (the exercises research behind PLAN §8.4; F1 words them as
// ex.<id>.cue.1–3):
//   plank    — Elbows under the shoulders · Straight line from head to heels · Squeeze the glutes and keep breathing
//   crunch   — Knees bent, fingertips by the ears · Curl the shoulders off the floor · Breathe out on the way up,
//              lower slowly
//   dead-bug — Lower back pressed to the floor · Extend the opposite arm and leg slowly · Breathe out as you reach
//   bird-dog — Hands under the shoulders, knees under the hips · Reach the opposite arm and leg long · Keep the hips
//              level
// Pure checks (`genericChecks`, `tipChecks`, `floorChecks` return rows; the lab page can import them). Under Node the
// file also registers its node:test tests, so tests/figure.test.mjs (F4) can import it into the suite; alone:
// node --test tests/figure-checks-floor.mjs (`node tests/figure-checks-floor.mjs --table` also prints every row).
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
  truth(G, 'frozen', Object.isFrozen(def) && Object.isFrozen(def.keys) && Object.isFrozen(def.base ?? {}));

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
    t.range(LONG, 'the reach is held, s at the reference tempo (2 s)', (held.length / N) * fig.dur / 1000, 1.8, 2.5);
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

/**
 * Every check of one floor figure: the bar, then its exercise's tips.
 * @param {import('../js/figure/rig.js').PoseDef} def
 * @returns {CheckRow[]}
 */
export function floorChecks(def) {
  return [...genericChecks(def), ...tipChecks(def)];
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
  for (const def of POSES) {
    test(`${def.id}: the figure bar — format, bones, path data, on the mat, planted contacts, joint ranges, loop`,
      () => assert.deepEqual(failing(genericChecks(def)), []));
    const rows = tipChecks(def);
    for (const group of new Set(rows.map((r) => r.group))) {
      test(`${def.id}: ${group}`, () => assert.deepEqual(failing(rows.filter((r) => r.group === group)), []));
    }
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

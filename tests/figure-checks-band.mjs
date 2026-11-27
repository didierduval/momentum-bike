// Band figures' checks (2.0 H3; ARCHITECTURE §10 D37, PLAN §8.1, §8.4): js/figure/poses-band.js — band chest press,
// band overhead press, band biceps curl — through the rig (js/figure/rig.js define + solve), sampled 240 times a loop,
// in the true side-view geometry; the band's ends sit where the drawing puts them (a far strand and its hand shifted
// like the far limbs). In order:
//   bar     the frozen pose format (≤ 1 KB, deep-frozen, no copy), a side view with only a floor, a shadow, the band
//           and a door post; constant bones; nothing NaN; ≤ 2 KB of path data a frame; everything inside the view box;
//           standing on the floor, both feet planted and flat; joint ranges; a seamless loop without jumps; a held
//           start pose at u = 0 and a held end pose, the farthest from it; the move out in ≈ 1 s and back in ≈ 2 s
//           at the reference tempo (F1's REP: 2 s down, 1 s up, no hold).
//   band    two strands, one to each fist; both taut at every phase (stretch ≥ 1.05, so the rig never draws a sag),
//           stretching all the way out and easing all the way back, and still a visible width at full stretch.
//   CHECKS  this pack's entries in the shared harness's vocabulary (tests/figure-checks.mjs, F4: feetFixed, balance,
//           bandTaut, spine, fixed, phase blocks of joints and `measures`), run here by `runChecks` so the file
//           stands alone, and by tests/figure.test.mjs with the harness itself.
//   tips    each figure against its exercise's three tips (the exercises research behind PLAN §8.4; F1 words them
//           as ex.<id>.cue.1–3), elbows and wrists on both sides (both hands hold the band: the far arm in step):
//     band-chest-press     Anchor the band behind you at chest height · Press the hands forward until the arms are
//                          straight · Staggered stance, core tight
//     band-overhead-press  Stand on the band, hands at the shoulders · Press straight up · Ribs down, don't arch
//                          your back
//     band-bicep-curl      Stand on the band, elbows by your sides · Curl up with the palms facing forward · Lower
//                          slowly
// Pure checks (`report(def)` returns the rows, so a browser page can show them). Under Node the file also registers its
// node:test tests, so tests/figure.test.mjs can import it into the suite; alone: node --test
// tests/figure-checks-band.mjs (`node tests/figure-checks-band.mjs --table` also prints every row).
import { define, checkPoseDef, B, FOOT, util, fit, frame, ex } from '../js/figure/rig.js';
import { POSES } from '../js/figure/poses-band.js';

const { dist, wrap } = util;

/** The figure ids of this file: the catalogue's exercise ids (PLAN §8.4 #24, #25, #26). */
export const FIGURE_IDS = Object.freeze(['band-chest-press', 'band-overhead-press', 'band-bicep-curl']);
/** Samples a loop. */
export const SAMPLES = 240;
/** Phases inside the held start pose (key 0's plateau) and the held end pose: what a rest and the stills show. */
export const START = 0.03;
export const END = 0.4;
/** The reference tempo of all three (F1's REP): one rep = 2 s back + 1 s out, no hold, so `dur` is 3000 ms. */
export const TEMPO = Object.freeze({ down: 2, up: 1, hold: 0 });

const SIDES = ['N', 'F'];
const FAR = [4.5, 1.4];                                   // the rig's far-side shift in a side view (rig.js farLegOff)
const farLeg = (fig) => fig.far || FAR;
const farArm = (fig) => fig.farArm || farLeg(fig);
const add = (p, o) => [p[0] + o[0], p[1] + o[1]];
const PROP_TYPES = ['floor', 'shadow', 'band', 'post'];
const PARTS = ['uarm', 'farm', 'hand', 'thigh', 'shin', 'foot', 'pelvis', 'chest', 'neck', 'head'];
// Anatomical joint ranges in the rig's signs (the shared harness's side-view set).
const RANGES = Object.freeze({ hip: [-30, 140], knee: [-2, 150], ankle: [-50, 45], sh: [-60, 185], el: [-2, 150],
  wr: [-90, 100] });

// ── geometry ──────────────────────────────────────────────────────────────────────────────────────────────────────
const f2 = (v) => (typeof v === 'number' ? (Math.round(v * 100) / 100).toString() : String(v));
const flat = (s, k) => s.q.hands === 'flat' || s.q['hands' + k] === 'flat';
function ends(s) { // every capsule end and circle of the drawn body, [centre, radius]
  const P = s.P, c = [[P.pelvisC, B.rPelvis], [P.waistC, B.rWaist], [P.chestC, B.rChest], [P.head, B.headR],
    [P.sho, B.rUarm[0]], [P.hip, B.rThigh[0]]];
  for (const k of SIDES) {
    c.push([P['knee' + k], B.rThigh[1]], [P['ankle' + k], B.rShin[1]], [P['heelC' + k], B.rHeel],
      [P['toeC' + k], B.rToe], [P['elbow' + k], B.rUarm[1]], [P['wrist' + k], B.rFarm[1]]);
    c.push(...(flat(s, k) ? [[P['wrist' + k], B.rPalm], [P['fingers' + k], B.rFingers]] : [[P['fist' + k], B.fist]]));
  }
  return c;
}
const lowest = (s) => Math.min(...ends(s).map(([p, r]) => p[1] - r));
/** Whole-body centre of mass, x (Dempster / Winter segment fractions, as the prototype's and the harness's checks). */
function comX(s) {
  const P = s.P, mix = (a, b, f) => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
  const parts = [[0.081, P.head], [0.497, mix(P.hip, P.sho, 0.5)]];
  for (const k of SIDES) {
    parts.push([0.028, mix(P.sho, P['elbow' + k], 0.436)], [0.016, mix(P['elbow' + k], P['wrist' + k], 0.43)],
      [0.006, P['fist' + k]], [0.1, mix(P.hip, P['knee' + k], 0.433)], [0.0465, mix(P['knee' + k], P['ankle' + k], 0.433)],
      [0.0145, mix(P['heelC' + k], P['toeC' + k], 0.5)]);
  }
  return parts.reduce((a, [w, p]) => a + w * p[0], 0) / parts.reduce((a, [w]) => a + w, 0);
}
const footLen = (k) => Math.hypot(FOOT[k][0], FOOT[k][1]);
const BONES = [['hip', 'waist', B.lumbar], ['waist', 'sho', B.thorax], ['sho', 'head', B.neck], ['head', 'crown', B.headR]];
for (const s of SIDES) {
  BONES.push(['hip', 'knee' + s, B.thigh], ['knee' + s, 'ankle' + s, B.shin], ['sho', 'elbow' + s, B.uarm],
    ['elbow' + s, 'wrist' + s, B.farm], ['wrist' + s, 'fist' + s, B.fist], ['wrist' + s, 'fingers' + s, B.palm],
    ['ankle' + s, 'heel' + s, footLen('heel')], ['ankle' + s, 'tip' + s, footLen('tip')]);
}
/** A drawn body point: far-side points shifted like the far limbs (arms by farArm, legs by far). */
function drawn(s, fig, k) {
  const o = /^(elbow|wrist|fist|fingers)F$/.test(k) ? farArm(fig) : /F$/.test(k) ? farLeg(fig) : [0, 0];
  return add(s.P[k], o);
}
/**
 * A band strand as the rig draws it (rig.js PROPS.band): the anchor `a` (a world point, shifted like the far arm on a
 * far strand; or a body point), the hand end `b`, the length and the stretch (length / rest; ≥ 1 is taut, no sag).
 * @param {{ P: object }} s a solved pose @param {object} fig its figure @param {object} pr a band prop
 * @returns {{ a: number[], b: number[], len: number, stretch: number }}
 */
export function strand(s, fig, pr) {
  const end = (k, anchor) => (Array.isArray(k) ? (anchor && pr.far ? add(k, farArm(fig)) : k) : drawn(s, fig, k));
  const a = end(pr.from, true), b = end(pr.to, false), len = dist(a, b);
  return { a, b, len, stretch: len / pr.rest };
}
const bandsOf = (fig) => (fig.props || []).filter((p) => p.type === 'band');
const nearBand = (fig) => bandsOf(fig).find((p) => !p.far);
const farBand = (fig) => bandsOf(fig).find((p) => p.far);
const postOf = (fig) => (fig.props || []).find((p) => p.type === 'post');
const spanOf = (vals) => Math.max(...vals) - Math.min(...vals);
const driftOf = (S, k) => Math.max(...S.map((s) => dist(s.P[k], S[0].P[k])));
const sample = (fig) => Array.from({ length: SAMPLES }, (_, i) => fig.solve(i / SAMPLES));
/** The samples whose phase lies in [a, b]. */
const within = (S, a, b) => S.filter((_, i) => i / SAMPLES >= a - 1e-9 && i / SAMPLES <= b + 1e-9);
/** True when the values never fall (or never rise, `dir` −1), within a hair. */
const monotonic = (vals, dir = 1) => vals.every((v, i) => i === 0 || dir * (v - vals[i - 1]) >= -1e-6);
/** The share of the loop in which a value rises and in which it falls (steps under `eps` count as still). */
function riseFall(vals, eps = 1e-3) {
  let up = 0, down = 0;
  vals.forEach((v, i) => {
    const d = vals[(i + 1) % vals.length] - v;
    if (d > eps) up += 1; else if (d < -eps) down += 1;
  });
  return { up: up / vals.length, down: down / vals.length };
}
const moveBetween = (fig, u, v) => {
  const p = fig.solve(u).P, q = fig.solve(v).P;
  return Math.max(...Object.keys(p).map((k) => dist(p[k], q[k])));
};
/**
 * The plateaus of a figure's keys: the start pose held over [0, s1] (key 0 and the keys that repeat it) and the end
 * pose — the key farthest from the start — held over [e0, e1] (as js/figure/rig.js keyPhases reads them, F4).
 * @param {object} fig @returns {{ s1: number, e0: number, e1: number }}
 */
export function plateaus(fig) {
  const ts = fig.keys.map(([t]) => t), S = ts.map((t) => fig.solve(t));
  const gap = (a, b) => Math.max(...Object.keys(a.P).map((k) => dist(a.P[k], b.P[k])));
  let s1 = 0;
  for (let i = 1; i < ts.length && gap(S[i], S[0]) < 0.05; i += 1) s1 = ts[i];
  const far = S.map((s) => gap(s, S[0])), j = far.indexOf(Math.max(...far));
  let e0 = ts[j], e1 = ts[j];
  for (let i = j - 1; i > 0 && gap(S[i], S[j]) < 0.05; i -= 1) e0 = ts[i];
  for (let i = j + 1; i < ts.length && gap(S[i], S[j]) < 0.05; i += 1) e1 = ts[i];
  return { s1, e0, e1 };
}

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
const isDeepFrozen = (o) => !o || typeof o !== 'object' || (Object.isFrozen(o) && Object.values(o).every(isDeepFrozen));

/**
 * The bar every band figure meets (PLAN §8.1): format, size, numbers, path data, view box, floor and feet, joint
 * ranges, the loop, held start and end poses, and the reference tempo.
 * @param {import('../js/figure/rig.js').PoseDef} def
 * @returns {CheckRow[]}
 */
export function genericChecks(def) {
  const { rows, range, span, truth } = rowsFor();
  const G = 'bar';
  const problems = checkPoseDef(def);
  truth(G, 'a sound PoseDef (rig.checkPoseDef)', problems.length === 0, problems.join('; ') || 'true');
  truth(G, 'a figure id of this pack (an exercise id of PLAN §8.4)', FIGURE_IDS.includes(def.id), def.id);
  truth(G, 'side view', def.view === undefined || def.view === 'side', String(def.view ?? 'side'));
  const kinds = (def.props || []).map((p) => p.type);
  truth(G, 'props: a floor, a shadow, the band and a door post only', kinds.includes('floor') &&
    kinds.every((k) => PROP_TYPES.includes(k)), kinds.join(' '));
  truth(G, 'focus names the rig\'s parts', (def.focus || []).every((p) => PARTS.includes(p.replace(/[NF]$/, ''))),
    (def.focus || []).join(' ') || 'none');
  truth(G, 'no copy in a pose (names and tips are ex.<id>.* keys)',
    ['name', 'kit', 'dose', 'cues', 'check', 'label'].every((k) => !(k in def)));
  range(G, 'pose definition, characters of JSON (≤ 1 KB raw)', JSON.stringify(def).length, 1, 1024);
  truth(G, 'deep-frozen', isDeepFrozen(def));
  range(G, 'loop at the reference tempo, ms (down + up + hold)', def.dur,
    (TEMPO.down + TEMPO.up + TEMPO.hold) * 1000, (TEMPO.down + TEMPO.up + TEMPO.hold) * 1000);

  const fig = define(def), S = sample(fig);
  truth(G, 'every point finite',
    S.every((s) => Object.values(s.P).every((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]))));
  let bone = 0;
  for (const s of S) for (const [a, b, l] of BONES) bone = Math.max(bone, Math.abs(dist(s.P[a], s.P[b]) - l));
  range(G, 'constant bone lengths (max error)', bone, 0, 1e-6);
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
    chars = Math.max(chars, els.filter((e) => !String(e.a.class).split(' ').includes('ko'))
      .reduce((a, e) => a + String(e.a.d ?? '').length, 0));
    if (els.some((e) => /NaN|Infinity|undefined/.test(Object.values(e.a).join(' ')))) bad = true;
  }
  truth(G, 'no NaN, Infinity or undefined in a frame', !bad);
  range(G, 'drawn path data a frame, chars (knockout copies aside)', chars, 1, 2048);
  const post = postOf(fig);
  for (const s of S) {
    const pts = [...Object.keys(s.P).map((k) => drawn(s, fig, k)), ...bandsOf(fig).map((pr) => strand(s, fig, pr).a),
      ...(post ? [[post.x - 4.6, post.y], [post.x + 2.6, post.y]] : [])];
    for (const p of pts) {
      outside = Math.max(outside, vb[0] - p[0], p[0] - (vb[0] + vb[2]), vb[1] - p[1], p[1] - (vb[1] + vb[3]));
    }
  }
  range(G, 'every drawn point inside the view box (max overshoot)', Math.max(0, outside), 0, 0);

  span(G, 'lowest point vs the floor, every phase', S.map(lowest), -0.4, 0.4);
  for (const k of ['heelN', 'toeCN', 'heelF', 'toeCF']) range(G, `${k} planted (max drift)`, driftOf(S, k), 0, 0.3);
  for (const k of SIDES) span(G, `foot ${k} flat (world angle)`, S.map((s) => wrap(s.A['foot' + k])), -1, 1);
  for (const [j, [lo, hi]] of Object.entries(RANGES)) {
    for (const k of SIDES) span(G, `${j}${k} range`, S.map((s) => s.J[j + k]), lo, hi);
  }
  span(G, 'spine range', S.map((s) => s.J.spine), -30, 70);
  span(G, 'neck range', S.map((s) => s.J.neck), -50, 50);

  range(G, 'seamless loop: u = 0 vs u → 1 (max distance)', moveBetween(fig, 0, 1 - 1e-9), 0, 1e-3);
  let step = 0;
  S.forEach((s, i) => { for (const k in s.P) step = Math.max(step, dist(s.P[k], S[(i + 1) % SAMPLES].P[k])); });
  range(G, `no jumps: max move between samples (1/${SAMPLES} loop)`, step, 0, 3);
  const { s1, e0, e1 } = plateaus(fig);
  range(G, 'u = 0 starts a held start pose (its plateau, share of the loop)', s1, 0.04, 0.12);
  range(G, 'the start phase lies in that plateau (START)', START, 0.01, s1 - 0.01);
  range(G, 'the end pose is held (its plateau, share of the loop)', e1 - e0, 0.04, 0.15);
  range(G, 'the end phase lies in that plateau (END)', END, e0 + 0.01, e1 - 0.01);
  const farthest = S.map((s) => Math.max(...Object.keys(s.P).map((k) => dist(s.P[k], S[0].P[k]))));
  const elsewhere = farthest.filter((_, i) => i / SAMPLES < e0 - 1e-9 || i / SAMPLES > e1 + 1e-9);
  range(G, 'the end pose is the farthest from the start (max move, outside it vs it)',
    Math.max(...elsewhere) - moveBetween(fig, 0, END), -99, 1e-6);
  const rf = riseFall(S.map((s) => strand(s, fig, nearBand(fig)).len));
  range(G, 'out (the band stretching), s at the reference tempo', (rf.up * def.dur) / 1000, 0.8, 1.2);
  range(G, 'back (the band easing), s at the reference tempo', (rf.down * def.dur) / 1000, 1.5, 2.2);
  return rows;
}

/**
 * The band: two strands, one to each fist, taut at every phase, stretching all the way out and easing all the way
 * back, and still a visible width at full stretch.
 * @param {import('../js/figure/rig.js').PoseDef} def
 * @returns {CheckRow[]}
 */
export function bandChecks(def) {
  const { rows, range, truth } = rowsFor();
  const G = 'band', fig = define(def), S = sample(fig), near = nearBand(fig), far = farBand(fig);
  truth(G, 'two strands: the near to fistN over the body, the far to fistF behind it', bandsOf(fig).length === 2 &&
    near?.to === 'fistN' && near?.z === 'mid' && far?.to === 'fistF' && far?.z === 'back');
  if (!near || !far) return rows;
  for (const [name, pr] of [['near', near], ['far', far]]) {
    const st = S.map((s) => strand(s, fig, pr).stretch);
    range(G, `${name} strand never slack (min stretch; ≥ 1 draws no sag)`, Math.min(...st), 1.05, 9);
    range(G, `${name} strand within a band's reach (max stretch)`, Math.max(...st), 1.05, 2.5);
    range(G, `${name} strand still visible at full stretch (drawn width)`,
      (pr.w || 2.8) * Math.sqrt(1 / Math.max(...st)), 1.6, 3);
  }
  const { s1, e0, e1 } = plateaus(fig);
  const len = (list) => list.map((s) => strand(s, fig, near).len);
  range(G, 'the band stretches with the move (end − start stretch)',
    strand(fig.solve(END), fig, near).stretch - strand(fig.solve(START), fig, near).stretch, 0.35, 2);
  truth(G, 'it lengthens all the way out (never shorter on the way)', monotonic(len(within(S, s1, e0))));
  truth(G, 'it shortens all the way back (never longer on the way)', monotonic(len(within(S, e1, 1)), -1));
  return rows;
}

// ── CHECKS: this pack's entries for the shared harness (tests/figure-checks.mjs, F4) ─────────────────────────────────
/** Measures of the phase blocks below: (sol, fig, ctx) → number | boolean. */
const MEASURES = Object.freeze({
  trunk: (s) => s.A.trunk,
  uarmWorld: (s) => wrap(s.A.uarmN),                                  // the near upper arm's world direction
  farmFromVertical: (s) => wrap(s.A.farmN - 90),                     // 0: the wrist stacked over the elbow
  fistAheadOfShoulder: (s) => s.P.fistN[0] - s.P.sho[0],
  fistAboveShoulder: (s) => s.P.fistN[1] - s.P.sho[1],
  fistAboveCrown: (s) => s.P.fistN[1] - s.P.crown[1],
  fistAboveHip: (s) => s.P.fistN[1] - s.P.hip[1],
  fistToChest: (s) => dist(s.P.fistN, s.P.chest),                    // the front of the rib cage
  elbowBehindBack: (s) => s.P.back[0] - s.P.elbowN[0],               // > 0: the elbow behind the back line
  elbowBelowShoulder: (s) => s.P.sho[1] - s.P.elbowN[1],
  elbowToWaist: (s) => dist(s.P.elbowN, s.P.waistC),                 // the elbow at the side of the waist
  bandStretch: (s, fig) => Math.min(...bandsOf(fig).map((pr) => strand(s, fig, pr).stretch)),
  armsInStep: (s) => Math.max(...['sh', 'el', 'wr'].map((j) => Math.abs(wrap(s.J[j + 'N'] - s.J[j + 'F'])))), // deg
});

const freezeSpec = (o) => {
  for (const v of Object.values(o)) if (v && typeof v === 'object' && v !== MEASURES) freezeSpec(v);
  return Object.freeze(o);
};

/** Per figure, in the shared harness's vocabulary: planted feet, balance, the near band taut, the spine, fixed points
 * and phase blocks (`start` and `end` at START / END, `all` at every phase) of joints and MEASURES. */
export const CHECKS = freezeSpec({
  'band-chest-press': { feetFixed: true, balance: true, bandTaut: true, spine: [-1, 1],
    fixed: ['hip', 'sho', 'head'], measures: MEASURES,
    start: { at: START, elN: [130, 150], elF: [130, 150], elbowBehindBack: [0.5, 10], fistToChest: [0, 4] },
    end: { at: END, elN: [0, 10], elF: [0, 10], fistAheadOfShoulder: [30, 40], fistAboveShoulder: [-10, 0] },
    all: { trunk: [78, 88], neck: [-3, 3], wrN: [-5, 5], wrF: [-5, 5], elbowBelowShoulder: [0, 25],
      bandStretch: [1.05, 2.5], armsInStep: [0, 1] } },
  'band-overhead-press': { feetFixed: true, balance: true, bandTaut: true, spine: [-1, 1],
    fixed: ['hip', 'sho', 'head'], measures: MEASURES,
    start: { at: START, elN: [125, 150], elF: [125, 150], fistAboveShoulder: [-2, 8], fistAheadOfShoulder: [5, 14] },
    end: { at: END, elN: [0, 10], elF: [0, 10], uarmWorld: [75, 95], fistAboveCrown: [10, 30],
      fistAheadOfShoulder: [-5, 5] },
    all: { trunk: [89, 91], neck: [-3, 3], farmFromVertical: [-5, 5], uarmWorld: [-60, 95], wrN: [-5, 5], wrF: [-5, 5],
      bandStretch: [1.05, 2.5], armsInStep: [0, 1] } },
  'band-bicep-curl': { feetFixed: true, balance: true, bandTaut: true, spine: [-1, 1],
    fixed: ['hip', 'sho', 'head', 'elbowN', 'elbowF'], measures: MEASURES,
    start: { at: START, elN: [0, 15], elF: [0, 15], fistAboveHip: [-15, 0] },
    end: { at: END, elN: [125, 145], elF: [125, 145], fistAboveShoulder: [-10, 0], fistAheadOfShoulder: [6, 16] },
    all: { trunk: [89, 91], neck: [-3, 3], uarmWorld: [-95, -82], elbowToWaist: [0, 3], wrN: [-5, 5], wrF: [-5, 5],
      bandStretch: [1.05, 2.5], armsInStep: [0, 1] } },
});

/**
 * One CHECKS entry run the way the shared harness runs it (tests/figure-checks.mjs checkFigure: fixed points and
 * planted feet ≤ 0.3, heels down, the centre of mass ≥ 1 inside the feet, the spine's range, the near band's least
 * stretch in [1, 9], then the phase blocks), so this file needs nothing but the rig.
 * @param {import('../js/figure/rig.js').PoseDef} def
 * @param {object} [spec]
 * @returns {CheckRow[]}
 */
export function runChecks(def, spec = CHECKS[def.id]) {
  const { rows, range, span } = rowsFor();
  const G = 'CHECKS';
  if (!spec) return rows;
  const fig = define(def), S = sample(fig);
  const fixed = [...(spec.fixed || []), ...(spec.feetFixed ? ['heelN', 'toeCN', 'heelF', 'toeCF'] : [])];
  for (const k of fixed) range(G, `${k} stays put (max drift)`, driftOf(S, k), 0, 0.3);
  if (spec.feetFixed) range(G, 'heels down (foot angle)', Math.max(...S.map((s) => Math.abs(wrap(s.A.footN)))), 0, 1);
  if (spec.balance) {
    const lo = Math.min(S[0].P.heelCN[0] - B.rHeel, S[0].P.heelCF[0] - B.rHeel);
    const hi = Math.max(S[0].P.tipN[0], S[0].P.tipF[0]), xs = S.map(comX);
    range(G, 'centre of mass over the feet (min margin)', Math.min(Math.min(...xs) - lo, hi - Math.max(...xs)), 1, 99);
  }
  if (spec.spine) span(G, 'spine flexion', S.map((s) => s.J.spine), spec.spine[0], spec.spine[1]);
  if (spec.bandTaut) {
    const pr = nearBand(fig), pnt = (s, k) => (Array.isArray(k) ? k : s.P[k]);
    const stretch = S.map((s) => dist(pnt(s, pr.from), pnt(s, pr.to)) / pr.rest);
    range(G, 'band never slack (min stretch)', Math.min(...stretch), 1, 9);
  }
  const SKIP = new Set(['floorY', 'ground', 'fixed', 'feetFixed', 'balance', 'spine', 'bodyLine', 'bandTaut', 'rise',
    'ranges', 'measures']);
  for (const [name, phase] of Object.entries(spec)) {
    if (SKIP.has(name) || !phase || typeof phase !== 'object' || Array.isArray(phase)) continue;
    const us = name === 'all' ? S.map((_, i) => i / SAMPLES) : [phase.at];
    for (const [k, want] of Object.entries(phase)) {
      if (k === 'at') continue;
      const fn = spec.measures?.[k] ?? ((s) => s.J[k]);
      const vals = us.map((u) => fn(fig.solve(u), fig, { floorY: 0 }));
      const label = `${name}${phase.at !== undefined ? '@' + phase.at : ''}: ${k}`;
      if (Array.isArray(want)) span(G, label, vals, want[0], want[1]);
      else rows.push({ group: G, check: label, value: String(vals.every((v) => v === want)), want: String(want),
        ok: vals.every((v) => v === want) });
    }
  }
  return rows;
}

// ── the tips, figure by figure ──────────────────────────────────────────────────────────────────────────────────────
/** The band runs from under a foot: its anchor between the heel and the ball of that foot's sole, at the floor. */
function underFoot(t, group, fig, s, side) {
  const pr = side === 'N' ? nearBand(fig) : farBand(fig), a = strand(s, fig, pr).a;
  const heel = drawn(s, fig, 'heel' + side), ball = drawn(s, fig, 'ball' + side);
  t.range(group, `the ${side === 'N' ? 'near' : 'far'} strand starts under its foot (along the sole, heel 0 → ball 1)`,
    (a[0] - heel[0]) / (ball[0] - heel[0]), 0.25, 0.75);
  t.range(group, `the ${side === 'N' ? 'near' : 'far'} strand starts at the sole (height above it)`, a[1] - heel[1], 0, 1);
}
function standingTall(t, group, S) {
  for (const k of SIDES) {
    t.span(group, `knee ${k} soft, nearly straight`, S.map((s) => s.J['knee' + k]), 0, 10);
    t.span(group, `hip ${k} nearly straight`, S.map((s) => s.J['hip' + k]), -5, 8);
  }
}
function still(t, group, S, keys) {
  t.range(group, `${keys.join(', ')} still (max drift)`, Math.max(...keys.map((k) => driftOf(S, k))), 0, 0.01);
}
/** Both hands hold the band: the far arm (shoulder, elbow, wrist) moves with the near one at every phase. */
function inStep(t, group, S) {
  t.range(group, 'both hands on the band: the far arm in step with the near one (max joint difference, deg)',
    Math.max(...S.map((s) => MEASURES.armsInStep(s))), 0, 1);
}
const TIPS = {
  'band-chest-press'(fig, S, t) {
    const [ANCHOR, PRESS, STANCE] = ['Anchor the band behind you at chest height',
      'Press the hands forward until the arms are straight', 'Staggered stance, core tight'];
    const a = fig.solve(START), z = fig.solve(END), post = postOf(fig), near = nearBand(fig), far = farBand(fig);
    const { s1, e0 } = plateaus(fig), out = within(S, s1, e0);
    t.truth(ANCHOR, 'a door post holds the band', !!post);
    if (!post) return;
    const body = Math.min(...S.map((s) => Math.min(...ends(s).map(([p, r]) => p[0] - r))));
    t.range(ANCHOR, 'the post stands behind the rider (gap to the hindmost body point)', body - (post.x + 2.2), 12, 40);
    const knot = strand(a, fig, near).a;
    t.range(ANCHOR, 'the band leaves the knot on the post (anchor to the knot\'s core)',
      Math.hypot(Math.max(0, Math.abs(knot[0] - (post.x - 1)) - 1.5), knot[1] - post.y), 0, 2.1);
    t.range(ANCHOR, 'both strands leave the same knot (drawn anchors apart)', dist(knot, strand(a, fig, far).a), 0, 0.05);
    t.range(ANCHOR, 'the knot at chest height (from the waist 0 to the shoulders 1)',
      (post.y - a.P.waist[1]) / (a.P.sho[1] - a.P.waist[1]), 0.3, 0.7);
    const [p, q] = [strand(a, fig, near).a, strand(a, fig, near).b];
    t.range(ANCHOR, 'at the start the band pulls straight back (its angle from level, deg)',
      (Math.atan2(q[1] - p[1], q[0] - p[0]) * 180) / Math.PI, -10, 10);
    t.range(PRESS, 'start: hands at the chest (fist to the front of the rib cage)', dist(a.P.fistN, a.P.chest), 0, 4);
    for (const k of SIDES) t.range(PRESS, `start: elbow ${k} bent`, a.J['el' + k], 130, 150);
    t.range(PRESS, 'start: the elbows drawn back behind the back line', a.P.back[0] - a.P.elbowN[0], 0.5, 10);
    for (const k of SIDES) t.range(PRESS, `end: arm ${k} straight`, z.J['el' + k], 0, 10);
    t.range(PRESS, 'end: the hands an arm\'s length in front of the shoulders', z.P.fistN[0] - z.P.sho[0], 30, 40);
    t.range(PRESS, 'end: the hands at chest height (from the waist 0 to the shoulders 1)',
      (z.P.fistN[1] - z.P.waist[1]) / (z.P.sho[1] - z.P.waist[1]), 0.3, 1);
    t.truth(PRESS, 'the hands only go forward on the way out', monotonic(out.map((s) => s.P.fistN[0])));
    const fx = out.map((s) => s.P.fistN[0]), fy = out.map((s) => s.P.fistN[1]);
    t.range(PRESS, 'a forward press: forward travel ÷ the path\'s height range', spanOf(fx) / spanOf(fy), 3, 99);
    t.span(PRESS, 'the elbows stay below the shoulders, every phase', S.map((s) => s.P.sho[1] - s.P.elbowN[1]), 0, 25);
    for (const k of SIDES) t.span(PRESS, `wrist ${k} straight, every phase`, S.map((s) => s.J['wr' + k]), -5, 5);
    inStep(t, PRESS, S);
    t.range(STANCE, 'staggered: the front heel ahead of the back foot\'s toes', a.P.heelN[0] - a.P.tipF[0], 5, 20);
    t.range(STANCE, 'a short stride, heel to heel', a.P.heelN[0] - a.P.heelF[0], 15, 30);
    t.range(STANCE, 'front knee soft', a.J.kneeN, 5, 25);
    t.range(STANCE, 'back knee nearly straight', a.J.kneeF, 0, 12);
    t.span(STANCE, 'core tight: the spine straight, every phase', S.map((s) => s.J.spine), -1, 1);
    t.span(STANCE, 'core tight: the trunk leans a little into the press', S.map((s) => s.A.trunk), 78, 88);
    t.range(STANCE, 'core tight: the trunk never rocks (its angle\'s span)', spanOf(S.map((s) => s.A.trunk)), 0, 0.01);
    still(t, STANCE, S, ['hip', 'sho', 'head']);
    t.span(STANCE, 'the head in line with the trunk (neck)', S.map((s) => s.J.neck), -3, 3);
  },
  'band-overhead-press'(fig, S, t) {
    const [STAND, UP, RIBS] = ['Stand on the band, hands at the shoulders', 'Press straight up',
      'Ribs down, don\'t arch your back'];
    const a = fig.solve(START), z = fig.solve(END), { s1, e0 } = plateaus(fig), out = within(S, s1, e0);
    underFoot(t, STAND, fig, a, 'N');
    underFoot(t, STAND, fig, a, 'F');
    standingTall(t, STAND, S);
    t.range(STAND, 'start: the hands at shoulder height (fist above the shoulder joint)', a.P.fistN[1] - a.P.sho[1], -2, 8);
    t.range(STAND, 'start: just in front of the shoulders', a.P.fistN[0] - a.P.sho[0], 5, 14);
    for (const k of SIDES) t.range(STAND, `start: elbow ${k} bent`, a.J['el' + k], 125, 150);
    t.range(STAND, 'start: the elbows under the hands (wrist above the elbow)', a.P.wristN[1] - a.P.elbowN[1], 12, 15);
    for (const k of SIDES) {
      t.span(UP, `wrist ${k} stacked over the elbow, every phase (forearm from vertical, deg)`,
        S.map((s) => wrap(s.A['farm' + k] - 90)), -5, 5);
      t.span(UP, `wrist ${k} straight, every phase`, S.map((s) => s.J['wr' + k]), -5, 5);
    }
    inStep(t, UP, S);
    t.truth(UP, 'the hands only go up on the way out', monotonic(out.map((s) => s.P.fistN[1])));
    t.range(UP, 'they rise well over a forearm', z.P.fistN[1] - a.P.fistN[1], 25, 40);
    // A side view draws no foreshortening, so the upper arm sweeps forward and the hands arc out a little mid-press
    // (a straight hand path would tip the forearms back over the face instead): bounded here.
    t.range(UP, 'the hands drift forward of their start by a hand at most (mid-press)',
      Math.max(...out.map((s) => s.P.fistN[0])) - a.P.fistN[0], 0, 8);
    for (const k of SIDES) t.range(UP, `end: arm ${k} straight`, z.J['el' + k], 0, 10);
    t.range(UP, 'end: the arms overhead (upper arm\'s world angle)', wrap(z.A.uarmN), 75, 95);
    t.range(UP, 'end: the hands above the head', z.P.fistN[1] - z.P.crown[1], 10, 30);
    t.range(UP, 'end: the hands over the shoulders', z.P.fistN[0] - z.P.sho[0], -5, 5);
    t.span(RIBS, 'no arch: the spine straight, every phase', S.map((s) => s.J.spine), -1, 1);
    t.span(RIBS, 'no lean back: the trunk upright, every phase', S.map((s) => s.A.trunk), 89, 91);
    t.range(RIBS, 'the trunk never rocks (its angle\'s span)', spanOf(S.map((s) => s.A.trunk)), 0, 0.01);
    still(t, RIBS, S, ['hip', 'sho', 'head']);
    t.span(RIBS, 'the head neutral (neck)', S.map((s) => s.J.neck), -3, 3);
    t.span(RIBS, 'the arms never pass vertical (upper arm\'s world angle)', S.map((s) => wrap(s.A.uarmN)), -60, 95);
  },
  'band-bicep-curl'(fig, S, t) {
    const [STAND, CURL, SLOW] = ['Stand on the band, elbows by your sides', 'Curl up with the palms facing forward',
      'Lower slowly'];
    const a = fig.solve(START), z = fig.solve(END);
    underFoot(t, STAND, fig, a, 'N');
    underFoot(t, STAND, fig, a, 'F');
    standingTall(t, STAND, S);
    for (const k of SIDES) {
      t.span(STAND, `upper arm ${k} hangs straight down, every phase (world angle)`,
        S.map((s) => wrap(s.A['uarm' + k])), -95, -82);
    }
    t.span(STAND, 'the elbow at the side of the waist, every phase', S.map((s) => dist(s.P.elbowN, s.P.waistC)), 0, 3);
    t.range(STAND, 'the upper arms never move (their angle\'s span)',
      Math.max(spanOf(S.map((s) => s.A.uarmN)), spanOf(S.map((s) => s.A.uarmF))), 0, 0.01);
    still(t, STAND, S, ['elbowN', 'elbowF', 'sho', 'hip', 'head']);
    for (const k of SIDES) t.range(CURL, `start: arm ${k} long`, a.J['el' + k], 0, 15);
    t.range(CURL, 'start: the hands by the thighs (below the hips)', a.P.fistN[1] - a.P.hip[1], -15, 0);
    for (const k of SIDES) t.range(CURL, `end: arm ${k} curled`, z.J['el' + k], 125, 145);
    t.range(CURL, 'end: the hands up at the shoulders (fist below the shoulder joint)', z.P.fistN[1] - z.P.sho[1], -10, 0);
    t.range(CURL, 'end: in front of the shoulders', z.P.fistN[0] - z.P.sho[0], 6, 16);
    for (const k of SIDES) {
      t.span(CURL, `wrist ${k} straight, every phase (no wrist curl)`, S.map((s) => s.J['wr' + k]), -5, 5);
    }
    inStep(t, CURL, S);
    t.span(CURL, 'the trunk upright and still, every phase', S.map((s) => s.A.trunk), 89, 91);
    const rf = riseFall(S.map((s) => s.J.elN));
    t.range(SLOW, 'curl up, s at the reference tempo', (rf.up * fig.dur) / 1000, 0.8, 1.2);
    t.range(SLOW, 'lower, s at the reference tempo', (rf.down * fig.dur) / 1000, 1.5, 2.2);
    t.range(SLOW, 'lowering takes longer than the curl (ratio)', rf.down / rf.up, 1.5, 3);
  },
};

/**
 * One band figure against its exercise's tips (TIPS); [] for an id this file does not know.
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
 * Every check of one band figure: the bar, the band, CHECKS and its exercise's tips.
 * @param {import('../js/figure/rig.js').PoseDef} def
 * @returns {CheckRow[]}
 */
export function report(def) {
  return [...genericChecks(def), ...bandChecks(def), ...runChecks(def), ...tipChecks(def)];
}

// ── node:test (Node only; a browser page imports the checks above) ────────────────────────────────────────────────
if (globalThis.process?.versions?.node) {
  const { test } = await import('node:test');
  const { default: assert } = await import('node:assert/strict');
  const failing = (rows) => rows.filter((r) => !r.ok).map((r) => `${r.group} · ${r.check}: ${r.value} not in ${r.want}`);

  test('poses-band: the three band figures of the catalogue, one sound deep-frozen PoseDef each, checks for each', () => {
    assert.ok(Object.isFrozen(POSES));
    assert.deepEqual(POSES.map((d) => d.id), FIGURE_IDS);
    for (const d of POSES) assert.deepEqual(checkPoseDef(d), [], d.id);
    assert.deepEqual(Object.keys(CHECKS), FIGURE_IDS);
    for (const d of POSES) {
      const { s1, e0, e1 } = plateaus(define(d));
      assert.ok(START < s1 && END > e0 && END < e1, `${d.id}: START and END lie in the held poses`);
    }
  });
  for (const def of POSES) {
    test(`${def.id}: the figure bar — format, bones, path data, view box, on the floor, joint ranges, loop, tempo`,
      () => assert.deepEqual(failing(genericChecks(def)), []));
    test(`${def.id}: the band — two taut strands, stretching out and easing back`,
      () => assert.deepEqual(failing(bandChecks(def)), []));
    test(`${def.id}: CHECKS, run as the shared harness runs them`, () => assert.deepEqual(failing(runChecks(def)), []));
    const rows = tipChecks(def);
    for (const group of new Set(rows.map((r) => r.group))) {
      test(`${def.id}: ${group}`, () => assert.deepEqual(failing(rows.filter((r) => r.group === group)), []));
    }
  }
  test('both hands hold the band: a far arm out of step with the near one fails the tips and CHECKS', () => {
    const byId = Object.fromEntries(POSES.map((d) => [d.id, d]));
    const deep = (o) => {
      for (const v of Object.values(o)) if (v && typeof v === 'object') deep(v);
      return Object.freeze(o);
    };
    const mutant = (id, edit) => { const d = structuredClone(byId[id]); edit(d); return deep(d); };
    const bad = (def) => new Set(report(def).filter((r) => !r.ok).map((r) => `${r.group} · ${r.check}`));
    const IN_STEP = 'both hands on the band: the far arm in step with the near one (max joint difference, deg)';
    const cases = [
      ['the far wrist bent in the overhead press', mutant('band-overhead-press', (d) => { d.base.wrF = 30; }),
        ['CHECKS · all: wrF', 'CHECKS · all: armsInStep', 'Press straight up · wrist F straight, every phase',
          `Press straight up · ${IN_STEP}`]],
      ['the far elbow opened at the overhead press\'s start', mutant('band-overhead-press', (d) => {
        d.base.elF = 110;
        for (const i of [2, 3]) d.keys[i][1].elF = 7;
      }), ['CHECKS · start@0.03: elF', 'Stand on the band, hands at the shoulders · start: elbow F bent']],
      ['the far arm bent at the curl\'s start', mutant('band-bicep-curl', (d) => {
        d.base.elF = 60;
        for (const i of [2, 3]) d.keys[i][1].elF = 138;
      }), ['CHECKS · start@0.03: elF', 'Curl up with the palms facing forward · start: arm F long']],
      ['the far upper arm away from the side in the curl', mutant('band-bicep-curl', (d) => { d.base.abs.uarmF = -70; }),
        ['CHECKS · all: armsInStep', `Curl up with the palms facing forward · ${IN_STEP}`]],
      ['the far wrist bent in the chest press', mutant('band-chest-press', (d) => { d.base.wrF = 20; }),
        ['CHECKS · all: wrF', 'CHECKS · all: armsInStep',
          `Press the hands forward until the arms are straight · ${IN_STEP}`]],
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
  test('after those mutants the rig\'s registry (ex) holds the real band figures again', () => {
    for (const d of POSES) assert.equal(ex[d.id]?.keys, d.keys, d.id);
  });
  if (globalThis.process.argv.includes('--table')) {
    for (const def of POSES) {
      console.log(`\n${def.id}`);
      for (const r of report(def)) {
        const name = `${r.group} · ${r.check}`.padEnd(100);
        console.log(`  ${r.ok ? 'ok  ' : 'FAIL'} ${name} ${r.value.padStart(14)}  ${r.want}`);
      }
    }
  }
}

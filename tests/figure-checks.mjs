// The figure check harness (2.0 F4; ARCHITECTURE §10 D37, PLAN §8.1 "quality bar per figure"): one function every
// figure helper uses, checkFigure(fig, spec), returning rows { name, value, ok, want }. It samples a compiled figure's
// loop (120 phases) and checks the generic bar for every figure — the pose format, constant bone lengths, IK targets
// reached, joint ranges (per view), floor contact, a seamless loop, no NaN, ≤ 2,048 characters of path data per frame
// — plus the figure's own form checks from its spec (the prototype's `check` blocks, same keys):
//   floorY       the surface the figure stands or lies on (0 the floor, 1.6 a mat)
//   ground       'always' (default: the lowest point touches the surface at every phase, ±0.4), 'once' (a jump:
//                never below it, touching it at some phase) or false
//   fixed        body points that must stay put (planted contacts: drift ≤ 0.3)
//   feetFixed    both feet planted and flat (heelN toeCN heelF toeCF fixed, heels down)
//   balance      the centre of mass stays over the feet (with `mass` from the definition)
//   spine        [lo, hi] of the spine's flexion at every phase (a flat back: [-3, 3])
//   bodyLine     the hip's largest distance from the ankle–shoulder line (a plank, a push-up)
//   bandTaut     the near band is never slack (stretch ≥ 1)
//   rise         { point: [u0, u1, lo, hi] }: how far the point rises from phase u0 to u1 (a bridge's hips)
//   ranges       joint ranges replacing the view's defaults (RANGES)
//   measures     extra measures by name: (sol, fig, ctx) => number | boolean
//   <name>       { at: u, <measure>: [lo, hi] | true }: a phase check; `all` checks every sampled phase
// A measure is a MEASURES entry, a joint (hipN, kneeN, elF, spine, twist …), 'x.<point>' or 'y.<point>'.
// The figure helpers' check files (tests/figure-checks-<pack>.mjs) export `CHECKS`, { [figure id]: spec }; this file
// exports the prototyped figures' CHECKS and the rig's own test poses (front view, twist, chair, wall, bench).
// tests/figure.test.mjs runs them all; dev/figure-lab.html shows the same rows live. Pure ES module: Node and the
// browser.

import { B, FOOT, FRONT, checkPoseDef, frame, outline, util } from '../js/figure/rig.js';

const { at, dist, wrap } = util;

/** Phases sampled per loop. */
export const SAMPLES = 120;

/** Tolerances (world units; a standing figure is about 99 tall) and the per-frame path budget (characters). */
export const TOL = Object.freeze({ bone: 0.05, drift: 0.3, floor: 0.4, reach: 0.3, pathChars: 2048 });

/** Joint ranges in degrees, per view (front view: frontal-plane angles, and the tilts toward the viewer). */
export const RANGES = Object.freeze({
  side: Object.freeze({ hip: [-30, 140], knee: [-2, 150], ankle: [-50, 45], sh: [-60, 185], el: [-2, 150], wr: [-90, 100],
    spine: [-30, 70], neck: [-50, 50], twist: [-90, 90], hipFwd: [-45, 45], kneeFwd: [-2, 150], shFwd: [-90, 185],
    elFwd: [-2, 150] }),
  front: Object.freeze({ hip: [-30, 90], knee: [-20, 90], ankle: [-50, 45], sh: [-20, 185], el: [-30, 160], wr: [-90, 100],
    spine: [-40, 40], neck: [-45, 45], twist: [-90, 90], hipFwd: [-30, 140], kneeFwd: [-2, 150], shFwd: [-60, 185],
    elFwd: [-2, 150] }),
});

const SIDES = ['N', 'F'];
const r2 = (v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : v);

/** Signed distance of p from the line a–b. */
export function lineDev(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  return ((p[0] - a[0]) * dy - (p[1] - a[1]) * dx) / Math.hypot(dx, dy);
}

/** The lowest point of the body's surface (y), from the circles its shapes are hulls of. */
export function lowest(sol, fig) {
  return Math.min(...outline(sol, fig).map(([, y, r]) => y - r));
}

/** The body's centre of mass, x (Dempster / Winter segment fractions, plus a carried kettlebell or dumbbells). */
export function centreOfMass(sol, fig) {
  const P = sol.P, A = sol.A, mix = (a, b, f) => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
  const parts = [[0.081, P.head], [0.497, mix(P.hip, P.sho, 0.5)]];
  for (const s of SIDES) {
    parts.push([0.028, mix(P['sho' + s], P['elbow' + s], 0.436)], [0.016, mix(P['elbow' + s], P['wrist' + s], 0.43)],
      [0.006, P['fist' + s]], [0.1, mix(P['hip' + s], P['knee' + s], 0.433)], [0.0465, mix(P['knee' + s], P['ankle' + s], 0.433)],
      [0.0145, mix(P['heelC' + s], P['toeC' + s], 0.5)]);
  }
  if (fig.mass?.kettlebell) parts.push([fig.mass.kettlebell, at(P.fistN, A.farmN, 15.7)]);
  if (fig.mass?.dumbbells) parts.push([fig.mass.dumbbells / 2, P.fistN], [fig.mass.dumbbells / 2, P.fistF]);
  const m = parts.reduce((a, [w]) => a + w, 0);
  return parts.reduce((a, [w, p]) => a + w * p[0], 0) / m;
}

/** The largest error of a bone's length (each limb foreshortened by its tilt out of the picture, `fwd`). */
export function boneError(sol) {
  const P = sol.P, T = sol.T || {}, front = sol.view === 'front', tw = sol.q.twist || 0;
  const k = (seg) => Math.cos(((T[seg] || 0) * Math.PI) / 180);
  const bones = [['hip', 'waist', B.lumbar], ['waist', 'sho', B.thorax], ['sho', 'head', B.neck * k('head')], ['head', 'crown', B.headR],
    ['shoN', 'shoF', 2 * FRONT.shoW * Math.abs(front ? Math.cos((tw * Math.PI) / 180) : Math.sin((tw * Math.PI) / 180))],
    ['hipN', 'hipF', front ? 2 * FRONT.hipW : 0]];
  for (const s of SIDES) {
    bones.push(['hip' + s, 'knee' + s, B.thigh * k('thigh' + s)], ['knee' + s, 'ankle' + s, B.shin * k('shin' + s)],
      ['sho' + s, 'elbow' + s, B.uarm * k('uarm' + s)], ['elbow' + s, 'wrist' + s, B.farm * k('farm' + s)]);
  }
  return Math.max(...bones.map(([a, b, l]) => Math.abs(dist(P[a], P[b]) - l)));
}

/** Path data of a frame, in characters, without the knockout paths (they repeat their layer's shapes). */
export function pathChars(els) {
  return els.reduce((n, e) => n + (typeof e.a.d === 'string' && !/^ko\b/.test(e.a.class || '') ? e.a.d.length : 0), 0);
}

/** The largest distance any body point moves between two solved poses. */
const moved = (a, b) => Math.max(...Object.keys(a.P).map((k) => dist(a.P[k], b.P[k])));

/** Named measures for phase checks: (sol, fig, ctx) → number | boolean; ctx.floorY is the spec's surface. */
export const MEASURES = Object.freeze({
  thighAbs: (s) => wrap(s.A.thighN),
  trunkLean: (s) => 90 - s.A.trunk,
  trunk: (s) => s.A.trunk,
  kneePastToe: (s) => s.P.kneeN[0] - s.P.tipN[0],
  chestGap: (s, f, c) => s.P.chest[1] - c.floorY,
  buttGap: (s, f, c) => s.P.butt[1] - c.floorY,
  hipHeight: (s, f, c) => s.P.hip[1] - c.floorY,
  lowest: (s, f, c) => lowest(s, f) - c.floorY,
  hipOffLine: (s) => Math.abs(lineDev(s.P.hip, s.P.sho, s.P.kneeN)),
  wristBehindSho: (s) => s.P.sho[0] - s.P.wristN[0],
  shinFromVertical: (s) => Math.abs(wrap(s.A.shinN + 90)),
  uarmN: (s) => wrap(s.A.uarmN),
  elbowBehindBack: (s) => s.P.elbowN[0] < s.P.back[0],
  elbowAboveBack: (s) => -lineDev(s.P.elbowN, s.P.hip, s.P.sho) > B.rChest - 1.4,
  bellBehindKnee: (s) => at(s.P.fistN, s.A.farmN, 15.7)[0] < s.P.kneeN[0],
  handsApart: (s) => dist(s.P.fistN, s.P.fistF),
  feetApart: (s) => dist(s.P.ankleN, s.P.ankleF),
  shoulderLine: (s) => dist(s.P.shoN, s.P.shoF),
});

function measureOf(name, extra) {
  if (extra?.[name]) return extra[name];
  if (MEASURES[name]) return MEASURES[name];
  const m = /^([xy])\.(\w+)$/.exec(name);
  if (m) return (s) => s.P[m[2]]?.[m[1] === 'x' ? 0 : 1];
  return (s) => s.J[name];
}

/**
 * Check a compiled figure (js/figure/poses.js figureById, or rig.define): the generic quality bar and its spec.
 * @param {object} fig
 * @param {object} [spec] see the header
 * @returns {{ name: string, value: unknown, ok: boolean, want: string }[]}
 */
export function checkFigure(fig, spec = {}) {
  const rows = [];
  const row = (name, value, ok, want = '') => rows.push({ name, value: r2(value), ok: !!ok, want });
  const inRange = (name, v, [lo, hi]) => row(name, v, Number.isFinite(v) && v >= lo && v <= hi, `[${lo}, ${hi}]`);
  const floorY = spec.floorY ?? 0, ctx = { floorY };
  const { pose: _p, solve: _s, ...def } = fig;
  const S = Array.from({ length: SAMPLES }, (_, i) => fig.solve(i / SAMPLES));

  // the pose format and the numbers
  const fmt = checkPoseDef(def);
  row('pose format', fmt.join('; ') || 'sound', fmt.length === 0);
  const finite = S.every((s) => Object.values(s.P).every((p) => Number.isFinite(p[0]) && Number.isFinite(p[1])));
  row('every point finite', finite, finite);
  const frames = S.filter((_, i) => i % 4 === 0).map((s, i) => frame(fig, (i * 4) / SAMPLES, 'k', [-100, -7, 200, 150]));
  const nan = frames.some((els) => els.some((e) => Object.values(e.a).some((v) => /NaN|Infinity|undefined/.test(String(v)))));
  row('no NaN in the drawing', !nan, !nan);
  const chars = Math.max(...frames.map(pathChars));
  row('path data per frame (characters)', chars, chars <= TOL.pathChars, `≤ ${TOL.pathChars}`);

  // bones, reach, ranges
  inRange('bone lengths constant (max error)', Math.max(...S.map(boneError)), [0, TOL.bone]);
  let reach = 0;
  for (const s of S) {
    for (const [l, tgt] of Object.entries(s.q.ik)) {
      reach = Math.max(reach, dist(l.startsWith('arm') ? s.P['wrist' + l.slice(-1)] : s.P['ankle' + l.slice(-1)], tgt));
    }
  }
  inRange('IK targets reached (max miss)', reach, [0, TOL.reach]);
  const view = fig.view === 'front' ? 'front' : 'side', ranges = { ...RANGES[view], ...(spec.ranges || {}) };
  for (const [j, lim] of Object.entries(ranges)) {
    for (const k of ['spine', 'neck', 'twist'].includes(j) ? [j] : SIDES.map((s) => j + s)) {
      if (!Object.hasOwn(S[0].J, k)) continue;
      const vs = S.map((s) => s.J[k]), lo = Math.min(...vs), hi = Math.max(...vs);
      row(`${k} range`, `${r2(lo)}..${r2(hi)}`, lo >= lim[0] && hi <= lim[1], `[${lim}]`);
    }
  }

  // the floor and the loop
  const lows = S.map((s) => lowest(s, fig) - floorY), ground = spec.ground ?? 'always';
  if (ground === 'always') inRange('touches the surface at every phase (max |gap|)', Math.max(...lows.map(Math.abs)), [0, TOL.floor]);
  if (ground === 'once') {
    inRange('never below the surface (min gap)', Math.min(...lows), [-TOL.floor, Infinity]);
    inRange('touches the surface (min |gap|)', Math.min(...lows.map(Math.abs)), [0, TOL.floor]);
  }
  const steps = S.map((s, i) => moved(s, S[(i + 1) % SAMPLES]));
  const inner = Math.max(...steps.slice(0, -1)), wrapStep = steps[SAMPLES - 1];
  row('seamless loop (last step vs the largest other)', `${r2(wrapStep)} / ${r2(inner)}`, wrapStep <= Math.max(inner * 1.25, 0.05));
  const closes = moved(fig.solve(0), fig.solve(1)) < 1e-9;
  row('the loop closes (u = 1 is u = 0)', closes, closes);

  // the figure's own form checks
  const fixed = [...(spec.fixed || []), ...(spec.feetFixed ? ['heelN', 'toeCN', 'heelF', 'toeCF'] : [])];
  for (const k of fixed) inRange(`${k} stays put (max drift)`, Math.max(...S.map((s) => dist(s.P[k], S[0].P[k]))), [0, TOL.drift]);
  if (spec.feetFixed) inRange('heels down (foot angle)', Math.max(...S.map((s) => Math.abs(wrap(s.A.footN)))), [0, 1]);
  if (spec.balance) {
    const lo = Math.min(S[0].P.heelCN[0] - B.rHeel, S[0].P.heelCF[0] - B.rHeel), hi = Math.max(S[0].P.tipN[0], S[0].P.tipF[0]);
    const xs = S.map((s) => centreOfMass(s, fig));
    inRange('centre of mass over the feet (min margin)', Math.min(Math.min(...xs) - lo, hi - Math.max(...xs)), [1, 99]);
  }
  if (spec.spine) {
    const vs = S.map((s) => s.J.spine);
    row('spine flexion', `${r2(Math.min(...vs))}..${r2(Math.max(...vs))}`, Math.min(...vs) >= spec.spine[0] && Math.max(...vs) <= spec.spine[1], `[${spec.spine}]`);
  }
  if (spec.bodyLine) inRange('hips in line, heel-shoulder (max dev)', Math.max(...S.map((s) => Math.abs(lineDev(s.P.hip, s.P.ankleN, s.P.sho)))), [0, spec.bodyLine]);
  if (spec.bandTaut) {
    const band = (fig.props || []).find((p) => p.type === 'band' && !p.far);
    const pnt = (s, k) => (Array.isArray(k) ? k : s.P[k]);
    inRange('band never slack (min stretch)', band ? Math.min(...S.map((s) => dist(pnt(s, band.from), pnt(s, band.to)) / band.rest)) : NaN, [1, 9]);
  }
  for (const [k, [u0, u1, lo, hi]] of Object.entries(spec.rise || {})) {
    inRange(`${k} rises from ${u0} to ${u1}`, fig.solve(u1).P[k][1] - fig.solve(u0).P[k][1], [lo, hi]);
  }
  const SKIP = new Set(['floorY', 'ground', 'fixed', 'feetFixed', 'balance', 'spine', 'bodyLine', 'bandTaut', 'rise', 'ranges', 'measures']);
  for (const [name, phase] of Object.entries(spec)) {
    if (SKIP.has(name) || !phase || typeof phase !== 'object' || Array.isArray(phase)) continue;
    const us = name === 'all' ? S.map((_, i) => i / SAMPLES) : [phase.at];
    for (const [k, want] of Object.entries(phase)) {
      if (k === 'at') continue;
      const fn = measureOf(k, spec.measures), vals = us.map((u) => fn(fig.solve(u), fig, ctx));
      const label = `${name}${phase.at !== undefined ? '@' + phase.at : ''}: ${k}`;
      if (Array.isArray(want)) {
        const lo = Math.min(...vals), hi = Math.max(...vals);
        row(label, vals.length > 1 ? `${r2(lo)}..${r2(hi)}` : lo, lo >= want[0] && hi <= want[1], `[${want}]`);
      } else row(label, vals.every((v) => v === want), vals.every((v) => v === want), String(want));
    }
  }
  return rows;
}

/** The rows that failed. */
export const failures = (rows) => rows.filter((r) => !r.ok);

/** The prototyped figures' form checks (js/figure/poses-proto.js), from the prototype's `check` blocks. */
export const CHECKS = Object.freeze({
  'bodyweight-squat': { feetFixed: true, balance: true, spine: [-3, 3],
    bottom: { at: 0.54, thighAbs: [-8, 8], trunkLean: [30, 45], kneePastToe: [-4, 4], kneeN: [100, 135] },
    top: { at: 0.05, kneeN: [0, 10], hipN: [-5, 8] } },
  'push-up': { floorY: 1.6, fixed: ['toeCN', 'wristN'], bodyLine: 1.5,
    bottom: { at: 0.55, elN: [95, 125], chestGap: [3, 7] },
    top: { at: 0.06, elN: [0, 15], wristBehindSho: [0, 11] } },
  'glute-bridge': { floorY: 1.6, fixed: ['heelN', 'chestLow'], rise: { hip: [0.04, 0.52, 8, 12] },
    top: { at: 0.52, hipN: [-6, 6], kneeN: [80, 100], hipOffLine: [0, 1.5] },
    bottom: { at: 0.04, buttGap: [0, 1.5] } },
  'banded-row': { feetFixed: true, balance: true, bandTaut: true,
    start: { at: 0.04, elN: [0, 20], shN: [70, 95] },
    end: { at: 0.5, elN: [110, 150], elbowBehindBack: true } },
  'kettlebell-swing': { feetFixed: true, balance: true, spine: [-3, 3],
    back: { at: 0, hipN: [60, 95], kneeN: [12, 35], shinFromVertical: [0, 12], bellBehindKnee: true },
    top: { at: 0.5, hipN: [-4, 6], kneeN: [0, 8], trunk: [87, 92], uarmN: [-20, 5] } },
});

// ── the rig's own test poses: the front view, the twist and the new props on known poses (not catalogue figures) ──
const STAND = B.thigh + B.shin - FOOT.heel[1]; // the hip height of a figure standing on straight legs: 51.6
const legsOpen = (deg) => STAND - 48 * (1 - Math.cos((deg * Math.PI) / 180)); // hip height with both legs out by deg

/** Pose definitions that exercise the rig (front view, twist, chair, wall, bench): ids start with 'rig-'. */
export const RIG_TEST_POSES = Object.freeze([
  { id: 'rig-front-stand', view: 'front', focus: ['chest'],
    props: [{ type: 'floor' }, { type: 'shadow', at: 0, rx: 16 }],
    keys: [[0, { y: legsOpen(3), hip: 3, sh: 8, el: 8 }]] },
  { id: 'rig-front-jack', view: 'front', dur: 1000, focus: ['uarm', 'thigh'],
    props: [{ type: 'floor' }, { type: 'shadow', at: 0, rx: 16 }],
    base: { el: 8 },
    keys: [[0, { y: legsOpen(3), hip: 3, sh: 10 }], [0.25, { y: legsOpen(10) + 3, hip: 10, sh: 90, el: 12 }],
      [0.5, { y: legsOpen(17), hip: 17, sh: 165, el: 16 }], [0.75, { y: legsOpen(10) + 3, hip: 10, sh: 90, el: 12 }]] },
  { id: 'rig-front-pull-apart', view: 'front', dur: 3000, focus: ['uarm'],
    props: [{ type: 'floor' }, { type: 'shadow', at: 0, rx: 16 }, { type: 'band', from: 'fistN', to: 'fistF', rest: 34, z: 'front' }],
    base: { y: legsOpen(4), hip: 4, sh: 84, fwd: { sh: 75 } },
    keys: [[0, {}], [0.1, {}], [0.45, { fwd: { sh: 2 } }], [0.6, { fwd: { sh: 2 } }]] },
  { id: 'rig-front-side-plank', view: 'front', focus: ['pelvis', 'chest'],
    props: [{ type: 'floor' }, { type: 'mat', x0: -66, x1: 26, h: 0.01 }],
    keys: [[0, { trunk: 15.4, pin: ['elbowF', 0, 3.3], abs: { uarmF: -90, farmF: 0, uarmN: 90, farmN: 90 }, fwd: { elF: 70 } }]] },
  { id: 'rig-side-twist', dur: 3000, focus: ['chest'],
    props: [{ type: 'floor' }, { type: 'shadow', at: 5 }],
    base: { pin: ['heelN', 0, 0], abs: { foot: 0 }, sh: 70, el: 40 },
    keys: [[0, { twist: -70 }], [0.5, { twist: 70 }]] },
  { id: 'rig-front-twist', view: 'front', dur: 3000, focus: ['chest'],
    props: [{ type: 'floor' }, { type: 'shadow', at: 0, rx: 16 }],
    base: { y: legsOpen(5), hip: 5, sh: 40, el: 70, fwd: { sh: 50 } },
    keys: [[0, { twist: 0 }], [0.5, { twist: 60 }]] },
  { id: 'rig-chair-sit',
    props: [{ type: 'floor' }, { type: 'chair', x: -14, y: 21 }],
    keys: [[0, { pin: ['heelN', 0, 0], trunk: 95, hip: 85, knee: 90, abs: { foot: 0 }, sh: 20, el: 40 }]] },
  { id: 'rig-wall-sit', focus: ['thigh'],
    props: [{ type: 'floor' }, { type: 'wall', x: -31.3, side: -1 }],
    keys: [[0, { pin: ['heelN', 0, 0], trunk: 92, hip: 88, knee: 90, abs: { foot: 0 }, sh: 5, el: 5 }]] },
  { id: 'rig-bench-push-up', dur: 3000, focus: ['uarm', 'chest'],
    props: [{ type: 'floor' }, { type: 'bench', x0: 8, x1: 40, y: 20 }],
    base: { pin: ['toeCN', -40, B.rToe], hip: 0, knee: 0, hands: 'flat', abs: { foot: -40, hand: 0 }, ik: { arm: [20, 22.6] } },
    keys: [[0, { trunk: 34 }], [0.12, { trunk: 34 }], [0.5, { trunk: 24 }], [0.6, { trunk: 24 }]] },
].map((d) => Object.freeze(d)));

/** The test poses' checks: what each must show of the rig. */
export const RIG_TEST_CHECKS = Object.freeze({
  'rig-front-stand': { all: { hipN: [2.9, 3.1], hipF: [2.9, 3.1], shoulderLine: [18.9, 19.1], feetApart: [14, 14.5] } },
  'rig-front-jack': { ground: 'once', all: { shN: [9.9, 165.1], shF: [9.9, 165.1] },
    open: { at: 0.5, hipN: [16.9, 17.1], feetApart: [36, 39] }, closed: { at: 0, feetApart: [13.5, 15] } },
  'rig-front-pull-apart': { bandTaut: true, fixed: ['heelN', 'heelF'],
    start: { at: 0.05, handsApart: [34, 40], shFwdN: [74.9, 75.1] }, end: { at: 0.52, handsApart: [80, 90], shFwdN: [1.9, 2.1] } },
  'rig-front-side-plank': { all: { hipN: [-1, 1], kneeN: [-1, 1], elFwdF: [69.9, 70.1] } },
  'rig-side-twist': { feetFixed: true, start: { at: 0, twist: [-70.1, -69.9], shoulderLine: [17.7, 18.0] },
    middle: { at: 0.25, shoulderLine: [0, 0.1] }, end: { at: 0.5, twist: [69.9, 70.1] } },
  'rig-front-twist': { start: { at: 0, shoulderLine: [18.9, 19.1] }, end: { at: 0.5, twist: [59.9, 60.1], shoulderLine: [9.4, 9.6] } },
  'rig-chair-sit': { measures: { onSeat: (s) => s.P.pelvisC[1] - B.rPelvis - 21 }, all: { onSeat: [-0.3, 0.3] } },
  'rig-wall-sit': { measures: { toWall: (s, f) => Math.min(...outline(s, f).filter((c) => /pelvis|chest/.test(c[3])).map((c) => c[0] - c[2])) + 31.3 },
    all: { toWall: [0, 0.6], kneeN: [89, 91] } },
  'rig-bench-push-up': { fixed: ['toeCN', 'wristN'], bodyLine: 1.5, measures: { onBench: (s) => s.P.wristN[1] - B.rPalm - 20 },
    all: { onBench: [-0.1, 0.1] } },
});

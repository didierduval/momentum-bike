// Form checks for the moving figures (2.0 H2; ARCHITECTURE §10 D37, PLAN §1.1, §8.1, §8.4): mountain climber, knee
// push-up, reverse lunge and high knees of js/figure/poses-moving.js. Each figure is sampled over its loop and held to
// the quality bar of PLAN §8.1 (the frozen format, constant bones, planted contacts, floor contact ±0.4, IK reach,
// joint ranges, a seamless and smooth loop, no NaN, ≤ 2 KB of path data a frame, ≤ 1 KB a definition) and to its
// exercise's three tips (research rows of PLAN §8.4):
//   mountain-climber  High plank, hands under the shoulders · Drive the knees to the chest, alternating · Hips low and steady
//   knee-push-up      Knees down, hips in line with the shoulders · Lower the chest between the hands · Push the floor away
//   reverse-lunge     Step back, lower the back knee towards the floor · Front knee over mid-foot · Push up through the front heel
//   high-knees        Run on the spot · Knees up to hip height · Pump the arms, stay tall
// A pure module (it imports only the rig and the pose file), so a browser page such as dev/figure-lab.html can show
// the rows live: `report(def)` returns them. Under Node it also registers its node:test cases on import, so the suite
// runs them once a *.test.mjs file imports it (F4's tests/figure.test.mjs); `node --test tests/figure-checks-moving.mjs`
// runs it alone. `CHECKS` holds the checks the prototype's vocabulary can say (figure-proto/check.mjs: floorY, fixed,
// spine, phase blocks of joint angles and named measures); `FORM` the rest, as functions of the sampled loop.

import { POSES } from '../js/figure/poses-moving.js';
import { B, checkPoseDef, define, ex, fit, frame, util } from '../js/figure/rig.js';

const { dist, wrap } = util;

/** The figures of this file: H2's four of PLAN §8.4 (figure id = exercise id). */
export const FIGURE_IDS = Object.freeze(['mountain-climber', 'knee-push-up', 'reverse-lunge', 'high-knees']);
/** Samples per loop. */
export const SAMPLES = 240;
const MAT = 1.6; // the mat's top: the floor of the two floor figures

// ── measures ────────────────────────────────────────────────────────────────────────────────────────────────
const SIDES = ['N', 'F'];
const other = (s) => (s === 'N' ? 'F' : 'N');
/** Signed distance of p from the line a-b (+ = left of a→b). */
const lineDev = (p, a, b) => ((p[0] - a[0]) * (b[1] - a[1]) - (p[1] - a[1]) * (b[0] - a[0])) / dist(a, b);
/** Lowest body surface point (capsule centres minus radii), as figure-proto/check.mjs. */
function lowest(s) {
  const P = s.P, c = [[P.pelvisC, B.rPelvis], [P.waistC, B.rWaist], [P.chestC, B.rChest], [P.head, B.headR]];
  for (const k of SIDES) {
    c.push([P['knee' + k], B.rThigh[1]], [P['ankle' + k], B.rShin[1]], [P['heelC' + k], B.rHeel],
      [P['toeC' + k], B.rToe], [P['elbow' + k], B.rUarm[1]], [P['wrist' + k], B.rFarm[1]]);
    const flat = s.q.hands === 'flat' || s.q['hands' + k] === 'flat';
    c.push(flat ? [P['fingers' + k], B.rFingers] : [P['fist' + k], B.fist]);
  }
  return Math.min(...c.map(([p, r]) => p[1] - r));
}
/** Whole-body centre of mass x (Dempster / Winter fractions), as figure-proto/check.mjs. */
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
/** Gap between a foot's toe circle and the floor y. */
const toeGap = (s, k, y = 0) => s.P['toeC' + k][1] - B.rToe - y;
/** Gap between a knee's capsule and the floor y. */
const kneeGap = (s, k, y = 0) => s.P['knee' + k][1] - B.rThigh[1] - y;
/** Samples of u in [a, b] (b may pass 1: the loop wraps). */
const span = (S, a, b) => S.filter((_, i) => { const u = i / S.length; return (u >= a && u <= b) || (u + 1 >= a && u + 1 <= b); });
const drift = (list, key) => Math.max(...list.map((s) => dist(s.P[key], list[0].P[key])));
const range = (vs) => Math.max(...vs) - Math.min(...vs);
/** How far the second half of the loop is from the first with the sides swapped (alternating moves). */
function mirrorGap(S) {
  let worst = 0;
  const h = S.length / 2;
  for (let i = 0; i < h; i += 1) {
    const a = S[i], b = S[i + h];
    for (const j of ['hip', 'knee', 'ankle', 'sh', 'el']) for (const k of SIDES) {
      worst = Math.max(worst, Math.abs(wrap(a.J[j + k] - b.J[j + other(k)])));
    }
    worst = Math.max(worst, dist(a.P.hip, b.P.hip) * 10, dist(a.P.sho, b.P.sho) * 10); // 0.1 unit counts as 1°
  }
  return worst;
}

// ── the checks the prototype's vocabulary can say (figure-proto/check.mjs) ──────────────────────────────────────
/**
 * Per figure: floorY (the surface the body rests on), fixed (body points that stay put for the whole loop), spine
 * (|spine flexion| bound), and phase blocks `{ at: u | all, <measure>: [lo, hi] }`: a joint angle of `solve().J`
 * (hipN, kneeF, elN …) or a named measure (MEASURES).
 */
export const CHECKS = Object.freeze({
  'mountain-climber': { floorY: MAT, fixed: ['wristN', 'wristF', 'sho'], spine: [-3, 3],
    all: { elN: [0, 12], wristBehindSho: [0, 6] },
    nearIn: { at: 0.05, hipN: [110, 140], kneeN: [110, 150], hipF: [-5, 8], kneeF: [0, 10] },
    farIn: { at: 0.55, hipF: [110, 140], kneeF: [110, 150], hipN: [-5, 8], kneeN: [0, 10] } },
  'knee-push-up': { floorY: MAT, fixed: ['kneeN', 'wristN'], spine: [-3, 3],
    all: { hipN: [-2, 2], neck: [-3, 3] },
    top: { at: 0.06, elN: [0, 15], wristBehindSho: [0, 8] },
    bottom: { at: 0.55, elN: [95, 125], chestGap: [3, 7] } },
  'reverse-lunge': { floorY: 0, fixed: ['heelN', 'toeCN'], spine: [-3, 3],
    all: { trunk: [74, 92] },
    top: { at: 0.04, kneeN: [0, 10], kneeF: [0, 10], hipN: [-5, 8] },
    bottom: { at: 0.55, kneeN: [80, 110], kneeF: [80, 115], shinFromVertical: [0, 10] } },
  'high-knees': { floorY: 0, spine: [-3, 3],
    all: { trunk: [85, 92] },
    nearUp: { at: 0, thighAbs: [-10, 10] } },
});

/** Named measures of a phase block (the prototype's, plus `neck`). */
const MEASURES = {
  thighAbs: (s) => wrap(s.A.thighN),
  trunk: (s) => s.A.trunk,
  chestGap: (s, c) => s.P.chest[1] - (c.floorY ?? 0),
  wristBehindSho: (s) => s.P.sho[0] - s.P.wristN[0],
  shinFromVertical: (s) => Math.abs(wrap(s.A.shinN + 90)),
  neck: (s) => s.J.neck,
};

// ── the rest, as functions of the sampled loop S (S[i] = fig.solve(i / SAMPLES)) ──────────────────────────────
const sampleAt = (S, u) => S[Math.round(u * S.length) % S.length];
/** Per figure: [name, want [lo, hi], value(S, fig) → number]. */
export const FORM = Object.freeze({
  'mountain-climber': [
    ['tip 1: shoulders over the hands (|x gap|)', [0, 6], (S) => Math.max(...S.map((s) => Math.abs(s.P.sho[0] - s.P.wristN[0])))],
    // a knee on the mat as the legs cross reads as kneeling on all fours: the knees pass above it, never on it
    ['tip 1: high plank: only the hands and toes touch the mat (knee gap, min)', [1, 99], (S) => Math.min(...S.map((s) => Math.min(kneeGap(s, 'N', MAT), kneeGap(s, 'F', MAT))))],
    ['tip 2: the near knee driven under the chest (knee ahead of the hip)', [18, 30], (S) => { const s = sampleAt(S, 0.05); return s.P.kneeN[0] - s.P.hip[0]; }],
    ['tip 2: the far knee driven under the chest (knee ahead of the hip)', [18, 30], (S) => { const s = sampleAt(S, 0.55); return s.P.kneeF[0] - s.P.hip[0]; }],
    ['tip 2: alternating (2nd half = 1st with sides swapped, worst °)', [0, 0.5], (S) => mirrorGap(S)],
    ['tip 3: hips steady (hip height range; the knees need ≈ 3.5 to pass 1.5 above the mat)', [0, 3.6], (S) => range(S.map((s) => s.P.hip[1]))],
    ['tip 3: hips low: in the plank line at the drive (|dev|)', [0, 1.5], (S) => Math.max(...[[0.05, 'F'], [0.55, 'N']].map(([u, k]) => {
      const s = sampleAt(S, u); return Math.abs(lineDev(s.P.hip, s.P['ankle' + k], s.P.sho));
    }))],
    ['tip 3: hips never above the shoulders (sho y − hip y, min)', [4, 20], (S) => Math.min(...S.map((s) => s.P.sho[1] - s.P.hip[1]))],
    ['the back foot planted during the drive (toe drift)', [0, 0.3], (S) => Math.max(drift(span(S, 0, 0.08), 'toeCF'), drift(span(S, 0.5, 0.58), 'toeCN'))],
    ['the back foot on the mat during the drive (toe gap)', [-0.4, 0.4], (S) => Math.max(...[[0.05, 'F'], [0.55, 'N']].map(([u, k]) => Math.abs(toeGap(sampleAt(S, u), k, MAT))))],
  ],
  'knee-push-up': [
    ['tip 1: knees down (knee gap to the mat)', [-0.4, 0.4], (S) => Math.max(...S.map((s) => Math.abs(kneeGap(s, 'N', MAT))))],
    ['tip 1: one straight line knees to head (worst |dev|)', [0, 1], (S) => Math.max(...S.map((s) => Math.max(
      ...['hip', 'waist', 'sho', 'head'].map((k) => Math.abs(lineDev(s.P[k], s.P.kneeN, s.P.crown)))))) ],
    ['tip 2: the chest lowers between the hands (|rib cage centre x − wrist x| at the bottom)', [0, 5], (S) => { const s = sampleAt(S, 0.55); return Math.abs(s.P.chestC[0] - s.P.wristN[0]); }],
    ['tip 3: the arms push all the way up (elbow at the top)', [0, 15], (S) => sampleAt(S, 0.06).J.elN],
    ['the feet stay off the mat (toe gap, min)', [2, 99], (S) => Math.min(...S.map((s) => Math.min(toeGap(s, 'N', MAT), toeGap(s, 'F', MAT))))],
  ],
  'reverse-lunge': [
    ['tip 1: the back knee lowers towards the floor (knee gap at the bottom)', [0.5, 6], (S) => kneeGap(sampleAt(S, 0.55), 'F')],
    ['tip 1: the back knee under the hip at the bottom (|x gap|)', [0, 4], (S) => { const s = sampleAt(S, 0.55); return Math.abs(s.P.kneeF[0] - s.P.hip[0]); }],
    ['tip 1: the back foot planted from touch-down to lift-off, u 0.3–0.8 (toe drift)', [0, 0.3], (S) => drift(span(S, 0.3, 0.8), 'toeCF')],
    ['tip 1: the back foot on its toes at the bottom (toe gap)', [-0.4, 0.4], (S) => toeGap(sampleAt(S, 0.55), 'F')],
    ['tip 2: the front knee over the ankle / mid-foot at the bottom (knee x − ankle x)', [-2, 5], (S) => { const s = sampleAt(S, 0.55); return s.P.kneeN[0] - s.P.ankleN[0]; }],
    ['tip 3: the front heel stays down (heel gap, worst)', [0, 0.4], (S) => Math.max(...S.map((s) => Math.abs(s.P.heelN[1])))],
    // the back foot counts as down within 1 unit (≈ 2 cm) of the floor: the touch-down and the lift-off
    ['balance: centre of mass over the feet on the floor (worst margin)', [0.5, 99], (S) => Math.min(...S.map((s) => {
      const x = comX(s), back = toeGap(s, 'F') < 1 ? Math.min(s.P.toeCF[0] - B.rToe, s.P.heelCF[0] - B.rHeel) : s.P.heelCN[0] - B.rHeel;
      return Math.min(x - back, s.P.tipN[0] - x);
    }))],
  ],
  'high-knees': [
    ['tip 1: run on the spot: the near foot planted in its stance (toe drift)', [0, 0.3], (S) => drift(span(S, 0.25, 0.75), 'toeCN')],
    ['tip 1: run on the spot: the far foot planted in its stance (toe drift)', [0, 0.3], (S) => drift(span(S, 0.75, 1.25), 'toeCF')],
    ['tip 1: on the balls of the feet (heel gap in stance, min)', [1, 8], (S) => Math.min(...span(S, 0.25, 0.75).map((s) => s.P.heelCN[1] - B.rHeel))],
    ['tip 2: the near knee up to hip height (hip y − knee y)', [-4, 3], (S) => { const s = sampleAt(S, 0); return s.P.hip[1] - s.P.kneeN[1]; }],
    ['tip 2: the far knee up to hip height (hip y − knee y)', [-4, 3], (S) => { const s = sampleAt(S, 0.5); return s.P.hip[1] - s.P.kneeF[1]; }],
    ['tip 2: alternating (2nd half = 1st with sides swapped, worst °)', [0, 0.5], (S) => mirrorGap(S)],
    ['tip 3: pump the arms: the far arm forward as the near knee rises (shF − shN)', [60, 120], (S) => { const s = sampleAt(S, 0); return s.J.shF - s.J.shN; }],
    ['tip 3: stay tall: the head over the hips (|x gap|, worst)', [0, 5], (S) => Math.max(...S.map((s) => Math.abs(s.P.head[0] - s.P.hip[0])))],
    // on the balls of the feet the base of support is the forefoot: from 2 units behind the ball to the tip
    ['balance: centre of mass over the forefoot on the floor (worst margin)', [0, 99], (S) => Math.min(...S.map((s) => {
      const down = SIDES.filter((k) => toeGap(s, k) < 1), x = comX(s);
      const lo = Math.min(...down.map((k) => s.P['ball' + k][0] - 2)), hi = Math.max(...down.map((k) => s.P['tip' + k][0]));
      return Math.min(x - lo, hi - x);
    }))],
  ],
});

// ── the quality bar (PLAN §8.1) and the report ─────────────────────────────────────────────────────────────
const BONES = [['hip', 'waist', B.lumbar], ['waist', 'sho', B.thorax], ['sho', 'head', B.neck]];
for (const k of SIDES) {
  BONES.push(['hip', 'knee' + k, B.thigh], ['knee' + k, 'ankle' + k, B.shin], ['sho', 'elbow' + k, B.uarm],
    ['elbow' + k, 'wrist' + k, B.farm]);
}
const RANGES = { knee: [-2, 150], el: [-2, 150], hip: [-30, 140], sh: [-60, 185], ankle: [-50, 45] };

/**
 * Every check of one pose definition: the frozen format, the quality bar, CHECKS and FORM. It leaves the rig's
 * registry (`ex`, which svg(id) draws from) as it found it, so a draft or a broken variant never replaces a figure there.
 * @param {object} def a PoseDef of js/figure/poses-moving.js (or a draft of one)
 * @returns {{ id: string, rows: { name: string, value: number|string, pass: boolean, want: string }[] }}
 */
export function report(def) {
  const rows = [];
  const row = (name, value, pass, want = '') => rows.push({ name, value, pass: !!pass, want });
  const ok = (name, v, [lo, hi]) => row(name, v, Number.isFinite(v) && v >= lo && v <= hi, `[${lo}, ${hi}]`);
  const fmt = checkPoseDef(def);
  row('format: rig.checkPoseDef', fmt.join('; ') || 'sound', fmt.length === 0);
  ok('format: definition size (JSON bytes)', JSON.stringify(def).length, [1, 1024]);
  if (fmt.length) return { id: def?.id, rows };
  const had = Object.prototype.hasOwnProperty.call(ex, def.id), prev = ex[def.id];
  const fig = define(def), c = CHECKS[def.id] || {}, floorY = c.floorY ?? 0;
  if (had) ex[def.id] = prev; else delete ex[def.id];
  const S = Array.from({ length: SAMPLES }, (_, i) => fig.solve(i / SAMPLES));
  // no NaN, constant bones
  ok('no NaN in any point (count)', S.reduce((n, s) => n + Object.values(s.P).filter((p) => !p.every(Number.isFinite)).length, 0), [0, 0]);
  ok('bones keep their length (worst error)', Math.max(...S.map((s) => Math.max(...BONES.map(([a, b, l]) => Math.abs(dist(s.P[a], s.P[b]) - l))))), [0, 0.01]);
  // floor: nothing below it, always touching it
  const lows = S.map((s) => lowest(s) - floorY);
  ok('nothing below the floor (lowest point, min)', Math.min(...lows), [-0.4, 0.4]);
  ok('always on the floor (lowest point, max)', Math.max(...lows), [-0.4, 0.4]);
  // IK targets reached
  let miss = 0;
  for (const s of S) for (const [l, t] of Object.entries(s.q.ik)) miss = Math.max(miss, dist(s.P[(l.startsWith('arm') ? 'wrist' : 'ankle') + l.slice(-1)], t));
  ok('IK targets reached (worst miss)', miss, [0, 0.3]);
  // joint ranges
  for (const [j, want] of Object.entries(RANGES)) for (const k of SIDES) {
    const vs = S.map((s) => s.J[j + k]);
    row(`${j}${k} range`, `${Math.min(...vs).toFixed(1)}..${Math.max(...vs).toFixed(1)}`, Math.min(...vs) >= want[0] && Math.max(...vs) <= want[1], `[${want}]`);
  }
  // a seamless, smooth loop
  const end = fig.solve(1 - 1e-9);
  ok('seamless loop (u → 1 vs u = 0, worst point gap)', Math.max(...Object.keys(S[0].P).map((k) => dist(S[0].P[k], end.P[k]))), [0, 0.01]);
  ok('smooth loop (worst point step per 1/240 loop)', Math.max(...S.map((s, i) => Math.max(...Object.keys(s.P).map((k) => dist(s.P[k], S[(i + 1) % SAMPLES].P[k]))))), [0, 2.5]);
  // frames: path data (the knockouts repeat the body's paths, so they are not counted: the prototype's six figures
  // measure 1.26–2.02 KB this way), no NaN
  const vb = fit(fig);
  const paths = S.filter((_, i) => i % 8 === 0).map((_, i) => frame(fig, (i * 8) / SAMPLES, 'u', vb)
    .filter((e) => !/\bko\b/.test(e.a.class)).reduce((n, e) => n + String(e.a.d ?? '').length, 0));
  ok('path data per frame (chars without the knockout copies, worst)', Math.max(...paths), [1, 2048]);
  ok('frames free of NaN / Infinity', frame(fig, 0.37, 'u', vb).filter((e) => /NaN|Infinity/.test(JSON.stringify(e.a))).length, [0, 0]);
  // CHECKS (the prototype's vocabulary)
  if (c.spine) ok('spine flexion (|max|)', Math.max(...S.map((s) => Math.abs(s.J.spine))), [0, c.spine[1]]);
  for (const k of c.fixed || []) ok(`${k} stays put (drift)`, drift(S, k), [0, 0.3]);
  for (const [name, spec] of Object.entries(c)) {
    if (!spec || typeof spec !== 'object' || Array.isArray(spec)) continue;
    const list = name === 'all' ? S : [fig.solve(spec.at)];
    for (const [k, want] of Object.entries(spec)) {
      if (k === 'at') continue;
      const vs = list.map((s) => (MEASURES[k] ? MEASURES[k](s, c) : s.J[k]));
      const lo = Math.min(...vs), hi = Math.max(...vs);
      row(`${name}${spec.at !== undefined ? '@' + spec.at : ''}: ${k}`, list.length > 1 ? `${lo.toFixed(1)}..${hi.toFixed(1)}` : lo,
        lo >= want[0] && hi <= want[1], `[${want}]`);
    }
  }
  // FORM
  for (const [name, want, fn] of FORM[def.id] || []) ok(name, fn(S, fig), want);
  return { id: def.id, rows };
}
function deepFrozen(o) {
  if (!o || typeof o !== 'object') return true;
  return Object.isFrozen(o) && Object.values(o).every(deepFrozen);
}

// ── node:test (Node only: the module stays importable in a browser) ───────────────────────────────────────────
if (globalThis.process?.versions?.node) {
  const { test } = await import('node:test');
  const assert = (await import('node:assert/strict')).default;
  const show = (rows) => rows.map((r) => `${r.name}: ${typeof r.value === 'number' ? r.value.toFixed(2) : r.value} ${r.want}`).join('\n');
  test('poses-moving: a deep-frozen list of H2\'s four figures, ids of PLAN §8.4, each with its checks', () => {
    assert.ok(deepFrozen(POSES), 'POSES and every definition in it are frozen');
    assert.deepEqual(POSES.map((d) => d.id), [...FIGURE_IDS]);
    for (const id of FIGURE_IDS) {
      assert.ok(CHECKS[id] && FORM[id]?.length >= 4, id);
    }
  });
  for (const def of POSES) {
    test(`figure ${def.id}: format, quality bar and form (${SAMPLES} samples of the loop)`, () => {
      const { rows } = report(def);
      assert.ok(rows.length > 30, 'every check ran');
      const bad = rows.filter((r) => !r.pass);
      assert.equal(bad.length, 0, `failing checks:\n${show(bad)}`);
    });
  }
  test('figure checks have teeth: a broken variant of each figure fails the row meant for it', () => {
    const copy = (id) => JSON.parse(JSON.stringify(POSES.find((d) => d.id === id)));
    const at = (d, us, patch) => { for (const [u, k] of d.keys) if (us.includes(u)) Object.assign(k, patch); return d; };
    const cases = [
      // 2.0 H2 check: the first draft raised the hips only 2 as the legs crossed, so both knees touched the mat
      ['mountain-climber', 'the knees on the mat as the legs cross', (d) => at(d, [0.26, 0.76], { trunk: 12, hip: 78 }),
        /only the hands and toes touch the mat/],
      ['mountain-climber', 'piked hips', (d) => { d.base.hip = 20; return d; }, /hips low: in the plank line/],
      ['mountain-climber', 'hips bouncing as the legs cross', (d) => at(d, [0.26, 0.76], { trunk: 5, hip: 85 }), /hips steady/],
      ['mountain-climber', 'no alternation', (d) => { d.keys = d.keys.map(([u, k]) => [u, u >= 0.5 ? {} : k]); return d; },
        /alternating/],
      ['knee-push-up', 'sagging hips', (d) => { d.base.hip = -15; return d; }, /one straight line knees to head/],
      ['knee-push-up', 'a shallow rep', (d) => at(d, [0.5, 0.6], { trunk: 22 }), /bottom@0\.55: chestGap/],
      ['reverse-lunge', 'the front knee past the toes', (d) => at(d, [0.5, 0.6], { x: -14.4 }), /front knee over the ankle/],
      ['reverse-lunge', 'a shallow lunge', (d) => at(d, [0.5, 0.6], { y: 40 }), /back knee lowers towards the floor/],
      ['high-knees', 'a low knee', (d) => { d.keys[0][1].ik.legN = [12, 18]; d.keys[2][1].ik.legF = [12, 18]; return d; },
        /near knee up to hip height/],
      ['high-knees', 'the same-side arm forward', (d) => {
        Object.assign(d.keys[0][1], { shN: 40, shF: -50 }); Object.assign(d.keys[2][1], { shF: 40, shN: -50 }); return d;
      }, /pump the arms/],
      ['high-knees', 'copy in the definition', (d) => { d.name = 'High knees'; return d; }, /format: rig\.checkPoseDef/],
    ];
    if (!ex['mountain-climber']) define(POSES.find((d) => d.id === 'mountain-climber')); // as js/figure/poses.js would
    const registered = ex['mountain-climber'];
    for (const [id, what, edit, want] of cases) {
      const failing = report(edit(copy(id))).rows.filter((r) => !r.pass).map((r) => r.name);
      assert.ok(failing.some((n) => want.test(n)), `${id}, ${what}: no failing row matches ${want}; failing: ${failing.join(' | ') || 'none'}`);
    }
    assert.equal(ex['mountain-climber'], registered, 'report() never replaces a registered figure (svg(id) draws from it)');
  });
}

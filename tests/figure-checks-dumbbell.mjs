// Dumbbell figures' checks (2.1 H4; ARCHITECTURE §10 D37, PLAN §8.1, §8.4): js/figure/poses-dumbbell.js — dumbbell
// floor press, standing dumbbell shoulder press, dumbbell biceps curl — through the rig (js/figure/rig.js define +
// solve), sampled 240 times a loop, in the drawing's own geometry (the far limbs shifted as drawn; a limb tilted
// toward the viewer foreshortened, its true 3D direction rebuilt from its picture angle and tilt). In order:
//   bar        the frozen pose format (≤ 1 KB, deep-frozen, no copy); the frozen 2.1 list's figure id and view
//              (tests/exercises-2-1.mjs) and the catalogue's once F1's 2.1 entry is in; a floor, the dumbbells, the
//              floor press's mat; constant bones; nothing NaN; ≤ 2 KB of drawn path data a frame; every drawn point
//              inside the view box, the dumbbells' plates too; on the floor or the mat at every phase; joint ranges;
//              a seamless loop without jumps; a held start pose at u = 0 and a held end pose, the key farthest from
//              it; short authored pauses (the player adds the tempo's hold); the loop at the tempo — the catalogue's,
//              or the usual rep (2 s down, 1 s up, PLAN §8.1) until F1's entry is in — the lift first, in ≈ 1 s, the
//              lowering in ≈ 2 s; the head in view in the still pictures (what a rest, the next card and the tile
//              show): the near arm, fist and dumbbell, knockout outline included, leave at least half of it visible
//              at the start and most of it at the end — except where the tip puts the arms (by the ears).
//   dumbbells  a dumbbell in each working fist, drawn where the hand holds it; the presses' far arm right behind the
//              near one (its dumbbell would be hidden, so it is left out), the curl's shown; never through the floor
//              or the mat; the weight in the balance of the standing figures.
//   CHECKS     this pack's entries in the shared harness's vocabulary (tests/figure-checks.mjs checkFigure, F4),
//              run here by checkFigure itself and by tests/figure.test.mjs; dev/figure-lab.html shows them live.
//   tips       each figure against its exercise's three tips, F1's ex.<id>.cue.1–3 (2.1 block of js/i18n/en.js); the
//              rows carry the tips' own words, and until F1's block is merged the exercises research's (PLAN §8.4):
//     dumbbell-floor-press     Lie on the floor, knees bent · Lower until the upper arms touch the floor · Press up,
//                              wrists over the elbows
//     standing-dumbbell-press  Dumbbells at the shoulders · Press overhead, arms by the ears · Squeeze the glutes,
//                              ribs down
//     bicep-curl               Elbows pinned to your sides · Curl up, palms up · No swinging, lower slowly
// The rig draws a dumbbell side-on (the handle across the fist, a neutral grip) or, with grip 'end' (2.1 polish),
// end-on: the handle points at the viewer, so one plate shows as a disc over the fist — a curl with the palms up. The
// curl's "palms up" rows read the grip from the drawn outline (pathPoints, bellShape): a round plate the size of one,
// its bore a hole, nothing of the handle past its rim; a side-on dumbbell, a hammer curl, fails them. The standing
// press stays the neutral-grip press the side-on drawing shows: the elbows in front at the start, the dumbbells in
// front of the shoulders, clear of the face (elbows out at the sides, as palms forward has them, put the near plate
// over the face, end-on or side-on). The presses keep the forearm vertical while the upper arm turns toward the viewer;
// the forearm's tilt is undone, so J.elFwd = −(the upper arm's tilt) — a straight 3D hinge, not a bend the wrong way —
// and their specs widen the side view's elFwd range to −70 (the 3D elbow angle stays in 0–150).
// Pure checks (`genericChecks`, `dumbbellChecks`, `specChecks`, `tipChecks`, `report` return rows, so a browser page can
// show them). Under Node the file also registers its node:test tests; tests/figure.test.mjs imports every
// tests/figure-checks-<pack>.mjs, so they run in the suite. Alone: node --test tests/figure-checks-dumbbell.mjs
// (`node tests/figure-checks-dumbbell.mjs --table` prints every row).
import { define, checkPoseDef, keyPhases, fit, frame, outline, B, util, ex, PROPS } from '../js/figure/rig.js';
import { POSES } from '../js/figure/poses-dumbbell.js';
import { CATALOGUE } from '../js/core/exercises.js';
import { STRINGS } from '../js/ui/strings.js';
import { EXERCISES_2_1 } from './exercises-2-1.mjs';
import { MEASURES as SHARED, RANGES, boneError, centreOfMass, checkFigure, lowest, pathChars } from './figure-checks.mjs';

const { dist, wrap, loc } = util;

/** The figure ids of this file: the catalogue's exercise ids (PLAN §8.4 #33, #34, #35). */
export const FIGURE_IDS = Object.freeze(['dumbbell-floor-press', 'standing-dumbbell-press', 'bicep-curl']);
/** Samples a loop. */
export const SAMPLES = 240;
/** Phases inside the held start and end poses (what a rest and the still pair show). */
export const PHASES = Object.freeze(Object.fromEntries(FIGURE_IDS.map((id) => [id, Object.freeze({ start: 0.03, end: 0.4 })])));
/** The floor press lies on a mat: the surface is its top. */
export const MAT_TOP = 1.6;
/** The usual rep (PLAN §8.1, F1's REP): the reference tempo until the catalogue holds the exercise. */
export const REP = Object.freeze({ down: 2, up: 1, hold: 0 });
/**
 * The exercises research's tips (PLAN §8.4; F1 words them as ex.<id>.cue.1–3): the rows' labels until F1's 2.1 block
 * is merged, and what each tip must keep saying (`TIP_ANCHORS`) for the rows under it to stay right.
 */
export const TIP_WORDS = Object.freeze({
  'dumbbell-floor-press': Object.freeze(['Lie on the floor, knees bent', 'Lower until the upper arms touch the floor',
    'Press up, wrists over the elbows']),
  'standing-dumbbell-press': Object.freeze(['Dumbbells at the shoulders', 'Press overhead, arms by the ears',
    'Squeeze the glutes, ribs down']),
  'bicep-curl': Object.freeze(['Elbows pinned to your sides', 'Curl up, palms up', 'No swinging, lower slowly']),
});
/** The words each tip's rows rest on (every pattern must match the tip, however F1 words it). */
export const TIP_ANCHORS = Object.freeze({
  'dumbbell-floor-press': [[/\b(lie|lying|floor|back|mat)\b/i, /\bknees?\b/i, /\b(bent|bend)\b/i],
    [/\blower/i, /\b(arms?|elbows?)\b/i, /\b(floor|mat|ground)\b/i], [/\bpress/i, /\bwrists?\b/i, /\belbows?\b/i]],
  'standing-dumbbell-press': [[/\bshoulders?\b/i], [/\b(overhead|up)\b/i, /\bears?\b/i], [/\bglutes?\b/i, /\bribs?\b/i]],
  'bicep-curl': [[/\belbows?\b/i, /\bsides?\b/i], [/\bcurl/i, /\bpalms?\b/i], [/\bswing/i, /\bslow/i]],
});

const SIDES = ['N', 'F'];
const PROP_TYPES = ['floor', 'shadow', 'mat', 'dumbbell'];
const PARTS = ['uarm', 'farm', 'hand', 'thigh', 'shin', 'foot', 'pelvis', 'chest', 'neck', 'head'];
const R_ELBOW = Math.max(B.rUarm[1], B.rFarm[0]);          // the elbow's circle (the capsules' shared end)
// rig.js PROPS.dumbbell: a plate at each end; seen end-on (grip 'end') a disc of the plate's half height, its bore 1.5
const PLATE = Object.freeze({ at: 7.6, w: 4.8, h: 10.6, r: 1.7, end: 5.3, bore: 1.5 });
const endOn = (pr) => pr?.grip === 'end';
const KO = 1.6; // the knockout outline's outer half: css/figure.css .fig .ko, stroke-width 3.2px in drawing units
/**
 * The least share of the head in view (headInView): at the start, and at the end — where an arm by the ear crosses the
 * head in a side view (the standing press, like 2.0's band overhead press), only some of it.
 */
export const HEAD_IN_VIEW = Object.freeze({ start: 0.5, end: 0.8, endByTheEars: 0.1,
  byTheEars: Object.freeze(['standing-dumbbell-press']) });

// ── geometry ──────────────────────────────────────────────────────────────────────────────────────────────────────
const f2 = (v) => (typeof v === 'number' ? (Math.round(v * 100) / 100).toString() : String(v));
const D = Math.PI / 180;
const spanOf = (vals) => Math.max(...vals) - Math.min(...vals);
const sample = (fig) => Array.from({ length: SAMPLES }, (_, i) => fig.solve(i / SAMPLES));
const within = (S, a, b) => S.filter((_, i) => i / SAMPLES >= a - 1e-9 && i / SAMPLES <= b + 1e-9);
const moveBetween = (a, b) => Math.max(...Object.keys(a.P).map((k) => dist(a.P[k], b.P[k])));
const driftOf = (S, k) => Math.max(...S.map((s) => dist(s.P[k], S[0].P[k])));
const monotonic = (vals, dir = 1) => vals.every((v, i) => i === 0 || dir * (v - vals[i - 1]) >= -1e-6);
const propsOf = (fig, type) => (fig.props || []).filter((p) => p.type === type);
const exerciseOf = (id) => CATALOGUE.find((x) => x.id === id) || null;
const listedOf = (id) => EXERCISES_2_1.find((x) => x.id === id) || null;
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
/** A body point as drawn: the far limbs shifted (rig.js farLegOff / farArmOff; no twist in this pack). */
function drawn(s, fig, k) {
  const leg = fig.far || [4.5, 1.4], arm = fig.farArm || leg;
  const o = /^(sho|elbow|wrist|fist|fingers)F$/.test(k) ? arm : /F$/.test(k) ? leg : [0, 0];
  return [s.P[k][0] + o[0], s.P[k][1] + o[1]];
}
/** A segment's true direction: its picture angle and its tilt toward the viewer, as a unit 3D vector. */
const v3 = (a, t = 0) => [Math.cos(a * D) * Math.cos(t * D), Math.sin(a * D) * Math.cos(t * D), Math.sin(t * D)];
const angle3 = (p, q) => Math.acos(Math.max(-1, Math.min(1, p[0] * q[0] + p[1] * q[1] + p[2] * q[2]))) / D;
/** The elbow's true bend (deg): 0 straight, between the upper arm's and the forearm's 3D directions. */
const flex3 = (s, k) => angle3(v3(s.A['uarm' + k], s.T['uarm' + k]), v3(s.A['farm' + k], s.T['farm' + k]));
/**
 * The drawn dumbbell's plates as the rig draws them (rig.js PROPS.dumbbell): eight corner circles [x, y, r] of the two
 * rounded plates, around the hand's drawn point, square to its forearm; seen end-on, the one disc.
 * @param {object} s a solved pose @param {object} fig its figure @param {object} pr a dumbbell prop
 * @returns {[number, number, number][]}
 */
export function plateCircles(s, fig, pr) {
  const k = pr.hand || 'fistN', h = drawn(s, fig, k), a = s.A['farm' + (/F$/.test(k) ? 'F' : 'N')] + 90;
  if (endOn(pr)) return [[...h, PLATE.end]];
  const dx = PLATE.w / 2 - PLATE.r, dy = PLATE.h / 2 - PLATE.r, out = [];
  for (const c of [-PLATE.at, PLATE.at]) {
    for (const x of [c - dx, c + dx]) for (const y of [-dy, dy]) out.push([...loc(h, a, x, y), PLATE.r]);
  }
  return out;
}
const plateLow = (s, fig, pr) => Math.min(...plateCircles(s, fig, pr).map(([, y, r]) => y - r));
/** Signed distance from p to a tapered capsule's outline (negative inside). */
function capsuleGap(p, a, ra, b, rb) {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy) - (ra + (rb - ra) * t);
}
/** Signed distance from p to a dumbbell plate centred on c, its width along the handle's angle a (rig.js rrect). */
function plateGap(p, c, a) {
  const ca = Math.cos(a * D), sa = Math.sin(a * D), dx = p[0] - c[0], dy = p[1] - c[1];
  const qx = Math.abs(dx * ca + dy * sa) - (PLATE.w / 2 - PLATE.r), qy = Math.abs(dy * ca - dx * sa) - (PLATE.h / 2 - PLATE.r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - PLATE.r;
}
/**
 * The share of the head's disc in view: not under the near upper arm, forearm, fist or the near dumbbell (drawn over
 * the head, rig.js DEFAULT_ORDER), each with its knockout outline. The far arm and its dumbbell are drawn behind.
 * @param {object} s a solved pose @param {object} fig its figure @returns {number} 0–1
 */
export function headInView(s, fig) {
  const P = s.P, h = P.head, R = B.headR, f = P.fistN, a = s.A.farmN + 90;
  const bell = propsOf(fig, 'dumbbell').find((p) => p.hand === 'fistN');
  let all = 0, seen = 0;
  for (let i = -16; i <= 16; i += 1) {
    for (let j = -16; j <= 16; j += 1) {
      const p = [h[0] + (i * R) / 16, h[1] + (j * R) / 16];
      if (dist(p, h) > R) continue;
      all += 1;
      const gaps = [capsuleGap(p, P.shoN, B.rUarm[0], P.elbowN, B.rUarm[1]),
        capsuleGap(p, P.elbowN, B.rFarm[0], P.wristN, B.rFarm[1]), dist(p, f) - B.fist];
      if (endOn(bell)) gaps.push(dist(p, f) - PLATE.end); // the plate seen end-on: a disc over the fist
      else if (bell) {
        gaps.push(capsuleGap(p, loc(f, a, -6, 0), 1.5, loc(f, a, 6, 0), 1.5), plateGap(p, loc(f, a, -PLATE.at, 0), a),
          plateGap(p, loc(f, a, PLATE.at, 0), a));
      }
      if (Math.min(...gaps) > KO) seen += 1;
    }
  }
  return seen / all;
}

/** An SVG arc of a circle from a to b (screen coordinates), as points every 10° at most (SVG's arc rules, F.6.5). */
function arcPoints(a, b, r, large, sweep) {
  const hx = (a[0] - b[0]) / 2, hy = (a[1] - b[1]) / 2, d2 = hx * hx + hy * hy;
  if (d2 < 1e-12) return [b];
  const R = Math.max(r, Math.sqrt(d2)), k = (large !== sweep ? 1 : -1) * Math.sqrt(Math.max(0, (R * R - d2) / d2));
  const cx = k * hy + (a[0] + b[0]) / 2, cy = -k * hx + (a[1] + b[1]) / 2, t0 = Math.atan2(a[1] - cy, a[0] - cx);
  let dt = Math.atan2(b[1] - cy, b[0] - cx) - t0;
  if (sweep && dt < 0) dt += 2 * Math.PI;
  if (!sweep && dt > 0) dt -= 2 * Math.PI;
  const n = Math.max(2, Math.ceil(Math.abs(dt) / (Math.PI / 18)));
  return Array.from({ length: n }, (_, j) => {
    const t = t0 + (dt * (j + 1)) / n;
    return [cx + R * Math.cos(t), cy + R * Math.sin(t)];
  });
}
/**
 * The outline of a path as the rig writes it (M, L, H, V, A, a, Z): each subpath's points in the world (y up), the
 * arcs sampled.
 * @param {string} d @returns {[number, number][][]}
 */
export function pathPoints(d) {
  const tok = d.match(/[MLHVAaZ]|-?(?:\d+\.?\d*|\.\d+)/g) || [], subs = [], num = () => Number(tok[i++]);
  let i = 0, cmd = '', p = [0, 0], start = p, cur = null;
  while (i < tok.length) {
    if (/^[A-Za-z]$/.test(tok[i])) cmd = tok[i++];
    else if (!cmd) throw new Error(`path: a number without a command at ${i}`);
    if (cmd === 'M') { p = start = [num(), num()]; subs.push(cur = [p]); cmd = 'L'; }
    else if (cmd === 'L') cur.push(p = [num(), num()]);
    else if (cmd === 'H') cur.push(p = [num(), p[1]]);
    else if (cmd === 'V') cur.push(p = [p[0], num()]);
    else if (cmd === 'A' || cmd === 'a') {
      const r = num(); i += 2;
      const large = num(), sweep = num(), q = [num(), num()], b = cmd === 'a' ? [p[0] + q[0], p[1] + q[1]] : q;
      cur.push(...arcPoints(p, b, r, large, sweep));
      p = b;
    } else if (cmd === 'Z') { p = start; cmd = ''; } else throw new Error(`path: command ${cmd}`);
  }
  return subs.map((s) => s.map(([x, y]) => [x, -y]));
}
/**
 * The dumbbell of a prop as drawn at a solved pose (rig.js PROPS.dumbbell's outline, read back from its path data),
 * in its forearm's frame around the drawn fist: its extents along the forearm and across it (the handle's way,
 * side-on), the farthest drawn point, its centre's offset from the fist, its subpaths, and whether one winds the other
 * way (a hole: the plate's bore).
 * @param {object} s a solved pose @param {object} fig its figure @param {object} pr a dumbbell prop
 * @returns {{ along: number, across: number, reach: number, offset: number, parts: number, hole: boolean }}
 */
export function bellShape(s, fig, pr) {
  const k = pr.hand || 'fistN', h = drawn(s, fig, k), a = s.A['farm' + (/F$/.test(k) ? 'F' : 'N')] * D;
  const subs = pathPoints(PROPS.dumbbell(pr, s, fig, [0, 0, 1, 1], 'x')[1].a.d), pts = subs.flat();
  const along = pts.map(([x, y]) => (x - h[0]) * Math.cos(a) + (y - h[1]) * Math.sin(a));
  const across = pts.map(([x, y]) => (y - h[1]) * Math.cos(a) - (x - h[0]) * Math.sin(a));
  const mid = (v) => (Math.max(...v) + Math.min(...v)) / 2;
  const area = (q) => q.reduce((t, p, j) => t + p[0] * q[(j + 1) % q.length][1] - q[(j + 1) % q.length][0] * p[1], 0);
  const turns = subs.map((q) => Math.sign(area(q)));
  return { along: spanOf(along), across: spanOf(across), reach: Math.max(...pts.map((p) => dist(p, h))),
    offset: Math.hypot(mid(along), mid(across)), parts: subs.length, hole: turns.some((x) => x !== turns[0]) };
}
/** The near dumbbell's drawn outline, as wide across its forearm as along it: 1 for a round plate seen end-on. */
const plateRound = (s, fig) => {
  const pr = propsOf(fig, 'dumbbell').find((p) => p.hand === 'fistN');
  if (!pr) return NaN;
  const b = bellShape(s, fig, pr);
  return b.across / b.along;
};

// ── measures (sol, fig, ctx) → number | boolean, for CHECKS and the tips ────────────────────────────────────────────
/** Measures of this pack's phase checks (the shared harness reads them from each spec's `measures`). */
export const MEASURES = Object.freeze({
  elbowFlex3D: (s) => flex3(s, 'N'),                                     // the near elbow's true bend, deg
  elbowOut: (s) => angle3(v3(s.A.uarmN, s.T.uarmN), v3(s.A.trunk + 180)), // upper arm from the trunk's line, deg
  forearmFromVertical: (s) => wrap(s.A.farmN - 90),                    // 0: the wrist straight over the elbow
  forearmTilt: (s) => s.T.farmN,                                       // and not leaning toward the viewer
  upperArmTilt: (s) => s.T.uarmN,                                      // the elbow out to the side (toward the viewer)
  uarmWorld: (s) => wrap(s.A.uarmN),                                   // the near upper arm's picture angle
  elbowOnMat: (s, fig, c) => s.P.elbowN[1] - R_ELBOW - c.floorY,
  fistOverShoulder: (s) => s.P.fistN[0] - s.P.sho[0],
  fistAboveShoulder: (s) => s.P.fistN[1] - s.P.sho[1],
  fistAboveCrown: (s) => s.P.fistN[1] - s.P.crown[1],
  fistAboveHip: (s) => s.P.fistN[1] - s.P.hip[1],
  elbowToWaist: (s) => dist(s.P.elbowN, s.P.waistC),
  elbowBelowShoulder: (s) => s.P.sho[1] - s.P.elbowN[1],
  // by the ears: the upper arm's line, at the height of the head's centre (the ear), that far from it
  armByEar: (s) => {
    const p = s.P.sho, e = s.P.elbowN, h = s.P.head;
    return e[1] <= h[1] ? Infinity : p[0] + ((h[1] - p[1]) / (e[1] - p[1])) * (e[0] - p[0]) - h[0];
  },
  headInView: (s, fig) => headInView(s, fig),                           // share of the head in view, 0–1
  plateRound,                                                           // the near dumbbell as drawn: 1 seen end-on
  // both hands hold a dumbbell and move together: the largest joint difference of the two arms, deg
  armsInStep: (s) => Math.max(...['sh', 'el', 'wr', 'shFwd', 'elFwd'].map((j) => Math.abs(wrap(s.J[j + 'N'] - s.J[j + 'F'])))),
});

const freezeSpec = (o) => {
  for (const v of Object.values(o)) if (v && typeof v === 'object' && v !== MEASURES) freezeSpec(v);
  return Object.freeze(o);
};
const FP = PHASES['dumbbell-floor-press'], SP = PHASES['standing-dumbbell-press'], BC = PHASES['bicep-curl'];

/** Per figure, in the shared harness's vocabulary (tests/figure-checks.mjs). */
export const CHECKS = freezeSpec({
  'dumbbell-floor-press': { floorY: MAT_TOP, feetFixed: true, spine: [-1, 1], ranges: { elFwd: [-70, 150] },
    fixed: ['hip', 'sho', 'head', 'chestLow', 'butt'], measures: MEASURES,
    bottom: { at: FP.start, elbowOnMat: [-0.4, 0.4], elbowFlex3D: [85, 110], elbowOut: [35, 60], fistOverShoulder: [9, 15],
      headInView: [HEAD_IN_VIEW.start, 1] },
    top: { at: FP.end, elbowFlex3D: [0, 3], uarmWorld: [87, 93], fistOverShoulder: [-2, 2], fistAboveShoulder: [33, 37],
      headInView: [HEAD_IN_VIEW.end, 1] },
    all: { forearmFromVertical: [-3, 3], forearmTilt: [-1, 1], wrN: [-5, 5], wrF: [-5, 5], kneeN: [90, 115], neck: [0, 20],
      elbowOnMat: [-0.4, 25], armsInStep: [0, 1e-6] } },
  'standing-dumbbell-press': { feetFixed: true, balance: true, spine: [-1, 1], ranges: { elFwd: [-70, 150] },
    fixed: ['hip', 'sho', 'head'], measures: MEASURES,
    start: { at: SP.start, fistAboveShoulder: [3, 9], fistOverShoulder: [7, 14], upperArmTilt: [0, 35],
      elbowBelowShoulder: [8, 16], elbowFlex3D: [120, 145], headInView: [HEAD_IN_VIEW.start, 1] },
    end: { at: SP.end, elbowFlex3D: [0, 6], uarmWorld: [85, 92], armByEar: [-3, 3], fistOverShoulder: [-3, 3],
      fistAboveCrown: [10, 25], headInView: [HEAD_IN_VIEW.endByTheEars, 1] },
    all: { trunk: [89.9, 90.1], neck: [-1, 1], hipN: [0, 5], kneeN: [0, 10], forearmFromVertical: [-3, 3], forearmTilt: [-1, 1],
      wrN: [-5, 5], wrF: [-5, 5], uarmWorld: [-60, 92], armsInStep: [0, 1e-6] } },
  'bicep-curl': { feetFixed: true, balance: true, spine: [-1, 1], fixed: ['hip', 'sho', 'head', 'elbowN', 'elbowF'],
    measures: MEASURES,
    start: { at: BC.start, elN: [0, 15], elF: [0, 15], fistAboveHip: [-15, 0], headInView: [HEAD_IN_VIEW.start, 1] },
    end: { at: BC.end, elN: [125, 145], elF: [125, 145], fistAboveShoulder: [-10, 0], fistOverShoulder: [6, 16],
      headInView: [HEAD_IN_VIEW.end, 1] },
    all: { trunk: [89.9, 90.1], neck: [-1, 1], hipN: [0, 5], kneeN: [0, 10], uarmWorld: [-95, -82], elbowToWaist: [0, 3],
      wrN: [-5, 5], wrF: [-5, 5], armsInStep: [0, 1e-6], plateRound: [0.97, 1.03] } },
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

/** The tempo a figure's loop follows: the catalogue's (F1), or the usual rep until F1's 2.1 entry is in. */
const tempoOf = (id) => exerciseOf(id)?.tempo ?? REP;

/**
 * The bar every figure of this pack meets (PLAN §8.1): format, the frozen list and the catalogue, size, numbers, path
 * data, view box, surface, joint ranges, the loop, held start and end poses, and the tempo.
 * @param {import('../js/figure/rig.js').PoseDef} def
 * @returns {CheckRow[]}
 */
export function genericChecks(def) {
  const { rows, range, span, truth } = rowsFor();
  const G = 'bar';
  const problems = checkPoseDef(def);
  truth(G, 'a sound PoseDef (rig.checkPoseDef)', problems.length === 0, problems.join('; ') || 'true');
  truth(G, 'a figure id of this pack (an exercise id of PLAN §8.4)', FIGURE_IDS.includes(def.id), def.id);
  const row = listedOf(def.id), x = exerciseOf(def.id), view = def.view ?? 'side';
  truth(G, 'the frozen 2.1 list draws it here, in its view (tests/exercises-2-1.mjs)', row?.fig === def.id &&
    row?.file === 'js/figure/poses-dumbbell.js' && row?.view === view, `${row?.file} ${row?.view}`);
  truth(G, 'the catalogue draws this exercise with this figure, in its view (once F1\'s 2.1 entry is in)',
    !x || (x.fig === def.id && x.view === view), x ? `${x.fig} ${x.view}` : 'not in the catalogue yet');
  truth(G, 'both arms at once: not a per-side exercise, so never mirrored (catalogue, else PLAN §8.4 "R")',
    !x || x.perSide === false, x ? String(x.perSide) : 'R');
  const kinds = (def.props || []).map((p) => p.type), needs = [...(x?.props || []).filter((k) => k === 'mat'), 'dumbbell'];
  truth(G, 'props: a floor, and only a shadow, a mat or dumbbells', kinds.includes('floor') &&
    kinds.every((k) => PROP_TYPES.includes(k)), kinds.join(' '));
  truth(G, 'the exercise\'s own kit drawn: dumbbells (and its mat once the catalogue lists one)',
    needs.every((k) => kinds.includes(k)) && (!x || x.equip === 'dumbbell'),
    `${needs.join(' ')} (equip ${x?.equip ?? 'dumbbells'})`);
  truth(G, 'focus names the rig\'s parts', (def.focus || []).every((p) => PARTS.includes(p.replace(/[NF]$/, ''))),
    (def.focus || []).join(' ') || 'none');
  truth(G, 'no copy in a pose (names and tips are ex.<id>.* keys)',
    ['name', 'kit', 'dose', 'cues', 'check', 'label'].every((k) => !(k in def)));
  range(G, 'pose definition, characters of JSON (≤ 1 KB raw)', JSON.stringify(def).length, 1, 1024);
  truth(G, 'deep-frozen', isDeepFrozen(def));

  const fig = define(def), S = sample(fig), ph = keyPhases(fig), spec = CHECKS[def.id] || {};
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
  for (let i = 0; i < SAMPLES; i += 2) { // every other sample: the curl's longest frame (≈ 2,026) falls between 24ths
    const els = frame(fig, i / SAMPLES, 'fgx', vb);
    chars = Math.max(chars, pathChars(els));
    if (els.some((e) => /NaN|Infinity|undefined/.test(Object.values(e.a).join(' ')))) bad = true;
  }
  truth(G, 'no NaN, Infinity or undefined in a frame', !bad);
  range(G, 'drawn path data a frame, chars (knockout copies aside)', chars, 1, 2048);
  for (const s of S) {
    const pts = [...Object.keys(s.P).map((k) => [...drawn(s, fig, k), 0]),
      ...propsOf(fig, 'dumbbell').flatMap((pr) => plateCircles(s, fig, pr))];
    for (const [px, py, r] of pts) {
      outside = Math.max(outside, vb[0] - (px - r), px + r - (vb[0] + vb[2]), vb[1] - (py - r), py + r - (vb[1] + vb[3]));
    }
  }
  range(G, 'every drawn point inside the view box, the dumbbells\' plates too (max overshoot)', Math.max(0, outside), 0, 0);
  const floorY = spec.floorY ?? 0;
  span(G, `lowest point vs its surface (${floorY ? 'the mat' : 'the floor'}), every phase`,
    S.map((s) => lowest(s, fig) - floorY), -0.4, 0.4);
  const ranges = { ...RANGES[view], ...(spec.ranges || {}) };
  for (const [j, [lo, hi]] of Object.entries(ranges)) {
    for (const k of ['spine', 'neck', 'twist'].includes(j) ? [j] : SIDES.map((s) => j + s)) {
      if (Object.hasOwn(S[0].J, k)) span(G, `${k} range`, S.map((s) => s.J[k]), lo, hi);
    }
  }
  for (const k of SIDES) span(G, `elbow ${k}: the true (3D) bend within the joint's range`, S.map((s) => flex3(s, k)), 0, 150);
  range(G, 'seamless loop: u = 0 vs u → 1 (max distance)', moveBetween(fig.solve(0), fig.solve(1 - 1e-9)), 0, 1e-3);
  range(G, `no jumps: max move between samples (1/${SAMPLES} loop)`,
    Math.max(...S.map((s, i) => moveBetween(s, S[(i + 1) % SAMPLES]))), 0, 3);

  const P = PHASES[def.id];
  truth(G, 'a moving figure, with start and end phases here (PHASES)', !ph.hold && !!P);
  if (ph.hold || !P) return rows;
  range(G, 'the start phase lies in the held start pose (its plateau)', ((P.start - ph.s0 + 1) % 1), 0.005, ph.s1 - ph.s0 - 0.005);
  range(G, 'the end phase lies in the held end pose (its plateau)', P.end - ph.e0, 0.005, ph.e1 - ph.e0 - 0.005);
  range(G, 'u = 0 is in the held start pose (max move to the start phase)', moveBetween(fig.solve(0), fig.solve(P.start)), 0, 0.05);
  const far = fig.keys.map(([u]) => moveBetween(fig.solve(u), S[0])), endMove = moveBetween(fig.solve(P.end), S[0]);
  range(G, 'the end pose is the key farthest from the start (max other key − end)', Math.max(...far) - endMove, -99, 1e-6);
  range(G, 'no frame strays farther than it (max frame − end)',
    Math.max(...S.map((s) => moveBetween(s, S[0]))) - endMove, -99, 1e-6);
  range(G, 'authored pause at the start pose (share of the loop)', pauseShare(fig, fig.solve(P.start)), 0.04, 0.2);
  range(G, 'authored pause at the end pose (share of the loop)', pauseShare(fig, fig.solve(P.end)), 0.04, 0.2);
  range(G, 'the head in view at the start, what a rest and the next card show (share the near arm, fist and dumbbell ' +
    'leave)', headInView(fig.solve(P.start), fig), HEAD_IN_VIEW.start, 1);
  const byEars = HEAD_IN_VIEW.byTheEars.includes(def.id);
  range(G, `and at the end, the tile's picture${byEars ? ' (some of it: the arms end by the ears, across it)' : ''}`,
    headInView(fig.solve(P.end), fig), byEars ? HEAD_IN_VIEW.endByTheEars : HEAD_IN_VIEW.end, 1);
  const tempo = tempoOf(def.id), cycle = (tempo.down + tempo.up + tempo.hold) * 1000;
  const whose = exerciseOf(def.id) ? 'the catalogue\'s' : 'the usual rep until F1\'s entry is in';
  range(G, `loop at the tempo, ms (down + up + hold; ${whose})`, def.dur, cycle, cycle);
  truth(G, 'the lift is the first move from the start pose, the tempo\'s "up" (rig.keyPhases)', ph.first === 'up', ph.first);
  const rf = riseFall(S.map((s) => s.P.fistN[1]));
  range(G, 'the lift, s at the reference tempo (the hands rising)', (rf.up * def.dur) / 1000, 0.8 * tempo.up, 1.2 * tempo.up);
  range(G, 'the lowering, s at the reference tempo (the hands sinking)', (rf.down * def.dur) / 1000, 0.75 * tempo.down,
    1.1 * tempo.down);
  return rows;
}

/**
 * The dumbbells: one in each working fist, drawn where the hand holds it, the far one shown or exactly hidden, never
 * through the floor or the mat, and their weight in the standing figures' balance.
 * @param {import('../js/figure/rig.js').PoseDef} def
 * @returns {CheckRow[]}
 */
export function dumbbellChecks(def) {
  const { rows, range, span, truth } = rowsFor();
  const G = 'dumbbells', fig = define(def), S = sample(fig), bells = propsOf(fig, 'dumbbell');
  const near = bells.find((p) => p.hand === 'fistN'), farBell = bells.find((p) => p.hand === 'fistF');
  const layer = (pr) => fig.order.indexOf(pr.z || 'back'), at = (name) => fig.order.indexOf(name);
  if (endOn(near)) { // seen end-on, the near plate is nearer the viewer than the hand that holds its handle
    truth(G, 'the near dumbbell in the near fist, seen end-on: its plate over the near hand (drawn after the near arm)',
      !near.far && layer(near) > at('nearArm'), `${near.z} in ${fig.order.join(' ')}`);
  } else {
    truth(G, 'the near dumbbell in the near fist, over the body and under the near arm (the fist wraps the handle)',
      !!near && near.z === 'mid' && !near.far);
  }
  const apart = S.map((s) => dist(drawn(s, fig, 'fistF'), s.P.fistN)); // the far fist as drawn, from the near one
  if (endOn(farBell)) {
    truth(G, 'the far dumbbell in the far fist, in the far tone, seen end-on: its plate over the far hand, under the ' +
      'far leg and the body (drawn after the far arm, before the far leg and the torso)', farBell.far === true &&
      layer(farBell) > at('farArm') && layer(farBell) < Math.min(at('farLeg'), at('torso')), `${farBell.z}`);
    range(G, 'and it shows: the far fist drawn apart from the near one (least distance)', Math.min(...apart), 4, 12);
  } else if (farBell) {
    truth(G, 'the far dumbbell in the far fist, behind the body, in the far tone', farBell.far === true && farBell.z === 'back');
    range(G, 'and it shows: the far fist drawn apart from the near one (least distance)', Math.min(...apart), 4, 12);
  } else {
    range(G, 'no far dumbbell drawn: the far fist sits exactly behind the near one, so its dumbbell would be hidden ' +
      '(max distance)', Math.max(...apart), 0, 1e-6);
  }
  truth(G, 'nothing else held: a dumbbell only on a fist', bells.every((p) => p.hand === 'fistN' || p.hand === 'fistF') &&
    bells.length <= 2);
  const floorY = CHECKS[def.id]?.floorY ?? 0;
  for (const pr of bells) {
    const which = pr === near ? 'near' : 'far', surface = floorY ? 'the mat' : 'the floor';
    range(G, `the ${which} dumbbell never through ${surface} (its lowest point above it)`,
      Math.min(...S.map((s) => plateLow(s, fig, pr))) - floorY, 0, 999);
  }
  if (floorY === 0) { // standing: the pair's weight counts in the balance (rig.js PoseDef `mass`)
    range(G, 'the dumbbells weigh in the balance (the pair\'s mass, a share of the body\'s)', def.mass?.dumbbells ?? 0, 0.1, 0.3);
    const lo = Math.min(S[0].P.heelCN[0] - B.rHeel, S[0].P.heelCF[0] - B.rHeel), hi = Math.max(S[0].P.tipN[0], S[0].P.tipF[0]);
    const xs = S.map((s) => centreOfMass(s, fig));
    range(G, 'the body and the dumbbells balanced over the feet, every phase (least margin)',
      Math.min(Math.min(...xs) - lo, hi - Math.max(...xs)), 1, 99);
  }
  span(G, 'the dumbbells stay in the picture\'s plane: no forearm leans out toward the viewer (tilt, deg)',
    S.flatMap((s) => SIDES.map((k) => s.T['farm' + k])), -1, 1);
  return rows;
}

// ── the tips, figure by figure ──────────────────────────────────────────────────────────────────────────────────────
/**
 * A tip's words as the rows carry them: F1's ex.<id>.cue.<n> without its full stop, else the research's (TIP_WORDS).
 * @param {string} id @param {1|2|3} n @returns {string}
 */
export function tipText(id, n) {
  const cue = STRINGS[`ex.${id}.cue.${n}`];
  return typeof cue === 'string' && cue.trim() ? cue.trim().replace(/\.$/, '') : TIP_WORDS[id][n - 1];
}
const M = MEASURES;
/** Both hands move together, every phase. */
function inStep(t, group, S) {
  t.range(group, 'both arms together, every phase (largest joint difference of the two arms, deg)',
    Math.max(...S.map((s) => M.armsInStep(s))), 0, 1e-6);
}
function still(t, group, S, keys, what) {
  t.range(group, `${what} (max drift of ${keys.join(', ')})`, Math.max(...keys.map((k) => driftOf(S, k))), 0, 0.01);
}
const TIPS = {
  'dumbbell-floor-press'(fig, S, t) {
    const [LIE, LOWER, PRESS] = [1, 2, 3].map((n) => tipText(fig.id, n));
    const a = fig.solve(FP.start), z = fig.solve(FP.end), ph = keyPhases(fig), c = { floorY: MAT_TOP };
    const lowOf = (s, re) => Math.min(...outline(s, fig).filter((p) => re.test(p[3])).map(([, y, r]) => y - r)) - MAT_TOP;
    t.truth(LIE, 'on a mat on the floor', propsOf(fig, 'mat').length === 1);
    t.span(LIE, 'lying flat on the back, head to one end (the trunk\'s angle, deg), every phase',
      S.map((s) => s.A.trunk), 175, 195);
    t.truth(LIE, 'face up: the chest above the back', S.every((s) => s.P.chest[1] > s.P.back[1] + 10));
    t.range(LIE, 'the upper back on the mat (the rib cage\'s lowest point)', a.P.chestLow[1] - MAT_TOP, -0.4, 0.4);
    t.range(LIE, 'the hips on the mat (the pelvis\'s lowest point)', lowOf(a, /^pelvis$/), -0.4, 0.4);
    t.range(LIE, 'the head resting on the mat (its lowest point)', lowOf(a, /^head$/), -0.4, 0.4);
    t.span(LIE, 'the neck relaxed, the head resting (neck, deg), every phase', S.map((s) => s.J.neck), 0, 20);
    still(t, LIE, S, ['hip', 'sho', 'head', 'chestLow'], 'the body still on the mat');
    for (const k of SIDES) t.span(LIE, `knee ${k} bent (about 90–110°), every phase`, S.map((s) => s.J['knee' + k]), 90, 115);
    t.range(LIE, 'the knees up, over the hips (knee above the hip)', a.P.kneeN[1] - a.P.hip[1], 10, 25);
    for (const k of SIDES) {
      t.span(LIE, `foot ${k} flat on the mat, every phase (foot angle)`, S.map((s) => wrap(s.A['foot' + k])), -1, 1);
    }
    t.range(LIE, 'the heels on the mat', a.P.heelCN[1] - B.rHeel - MAT_TOP, -0.4, 0.4);
    still(t, LIE, S, ['heelN', 'toeCN', 'heelF', 'toeCF'], 'the feet planted');

    t.range(LOWER, 'bottom: the near elbow on the mat (its lowest point)', M.elbowOnMat(a, fig, c), -0.4, 0.4);
    t.range(LOWER, 'bottom: the far elbow on the mat too (its lowest point)', a.P.elbowF[1] - R_ELBOW - MAT_TOP, -0.4, 0.4);
    t.range(LOWER, 'never through the mat: the elbows\' lowest point, every phase',
      Math.min(...S.map((s) => Math.min(s.P.elbowN[1], s.P.elbowF[1]) - R_ELBOW - MAT_TOP)), -0.4, 0.4);
    t.range(LOWER, 'bottom: the upper arms about 45° out from the body (their true angle to the trunk\'s line, deg)',
      M.elbowOut(a), 35, 60);
    t.range(LOWER, 'bottom: the elbows bent about 90° (their true bend, deg)', M.elbowFlex3D(a), 85, 110);
    t.range(LOWER, 'bottom: the dumbbells over the chest (fist ahead of the shoulder, toward the hips)',
      M.fistOverShoulder(a), 9, 15);
    t.range(LOWER, 'the hands come down a long way (top − bottom fist height)', z.P.fistN[1] - a.P.fistN[1], 15, 25);
    t.truth(LOWER, 'they only go down on the way down', monotonic(within(S, ph.e1, 1).map((s) => s.P.fistN[1]), -1));
    const rf = riseFall(S.map((s) => s.P.fistN[1]));
    t.range(LOWER, 'the lowering takes about twice the press (ratio)', rf.down / rf.up, 1.5, 3);

    for (const k of SIDES) {
      t.span(PRESS, `wrist ${k} over the elbow, every phase: the forearm vertical (from vertical, deg)`,
        S.map((s) => wrap(s.A['farm' + k] - 90)), -3, 3);
      t.span(PRESS, `and not leaning out toward the viewer (forearm ${k}'s tilt, deg)`, S.map((s) => s.T['farm' + k]), -1, 1);
      t.span(PRESS, `wrist ${k} straight, every phase`, S.map((s) => s.J['wr' + k]), -5, 5);
    }
    inStep(t, PRESS, S);
    t.range(PRESS, 'top: the arms straight (the elbows\' true bend, deg)', M.elbowFlex3D(z), 0, 3);
    t.range(PRESS, 'top: the arms vertical (upper arm\'s picture angle, deg)', M.uarmWorld(z), 87, 93);
    t.range(PRESS, 'top: the dumbbells over the shoulders (fist to the shoulder, along the body)', M.fistOverShoulder(z), -2, 2);
    const up = within(S, ph.s1, ph.e0);
    t.truth(PRESS, 'the hands only go up on the way up', monotonic(up.map((s) => s.P.fistN[1])));
    t.range(PRESS, 'straight up, no swing out and back: the hands drift toward the hips by a little at most (beyond ' +
      'their start)', Math.max(...up.map((s) => M.fistOverShoulder(s))) - M.fistOverShoulder(a), 0, 1.5);
    t.truth(PRESS, 'the press is the tempo\'s "up" (1 s), the lowering its "down" (2 s)', ph.first === 'up', ph.first);
  },
  'standing-dumbbell-press'(fig, S, t) {
    const [SHOULDERS, OVERHEAD, GLUTES] = [1, 2, 3].map((n) => tipText(fig.id, n));
    const a = fig.solve(SP.start), z = fig.solve(SP.end), ph = keyPhases(fig);
    t.span(SHOULDERS, 'standing tall: the trunk upright (deg), every phase', S.map((s) => s.A.trunk), 89.9, 90.1);
    t.range(SHOULDERS, 'start: the dumbbells at the shoulders, the hands at chin height (fist above the shoulder joint)',
      M.fistAboveShoulder(a), 3, 9);
    t.range(SHOULDERS, 'start: just in front of the shoulders (fist ahead of the shoulder joint)', M.fistOverShoulder(a), 7, 14);
    t.range(SHOULDERS, 'start: the elbows in front, a little out at most, as a neutral grip has them (upper arm\'s tilt ' +
      'toward the viewer, deg)', M.upperArmTilt(a), 0, 35);
    t.range(SHOULDERS, 'start: the elbows below the shoulders', M.elbowBelowShoulder(a), 8, 16);
    t.range(SHOULDERS, 'start: the elbows bent, the forearms under the dumbbells (true bend, deg)', M.elbowFlex3D(a), 120, 145);
    t.range(SHOULDERS, 'start: the dumbbells clear of the face (share of the head in view)', M.headInView(a, fig),
      HEAD_IN_VIEW.start, 1);
    for (const k of SIDES) {
      t.span(OVERHEAD, `wrist ${k} stacked over the elbow, every phase (forearm from vertical, deg)`,
        S.map((s) => wrap(s.A['farm' + k] - 90)), -3, 3);
      t.span(OVERHEAD, `and not leaning out toward the viewer (forearm ${k}'s tilt, deg)`, S.map((s) => s.T['farm' + k]), -1, 1);
      t.span(OVERHEAD, `wrist ${k} straight, every phase`, S.map((s) => s.J['wr' + k]), -5, 5);
    }
    inStep(t, OVERHEAD, S);
    const up = within(S, ph.s1, ph.e0);
    t.truth(OVERHEAD, 'the hands only go up on the way up', monotonic(up.map((s) => s.P.fistN[1])));
    t.range(OVERHEAD, 'they rise well over a forearm\'s length', z.P.fistN[1] - a.P.fistN[1], 20, 32);
    t.range(OVERHEAD, 'straight up, no swing out and back: the hands drift forward of their start by a little at most',
      Math.max(...up.map((s) => M.fistOverShoulder(s))) - M.fistOverShoulder(a), 0, 2);
    t.range(OVERHEAD, 'end: the arms straight (true bend, deg)', M.elbowFlex3D(z), 0, 6);
    t.range(OVERHEAD, 'end: the arms overhead, vertical (upper arm\'s picture angle, deg)', M.uarmWorld(z), 85, 92);
    t.range(OVERHEAD, 'end: by the ears (the upper arm\'s line to the head\'s centre, at its height)', M.armByEar(z), -3, 3);
    t.range(OVERHEAD, 'end: the dumbbells over the shoulders (fist to the shoulder joint, front to back)',
      M.fistOverShoulder(z), -3, 3);
    t.range(OVERHEAD, 'end: the dumbbells above the head (fist over the crown)', M.fistAboveCrown(z), 10, 25);
    t.span(OVERHEAD, 'the arms never pass vertical (upper arm\'s picture angle, deg), every phase',
      S.map((s) => M.uarmWorld(s)), -60, 92);
    for (const k of SIDES) {
      t.span(GLUTES, `glutes tight: hip ${k} straight, never bent or arched (deg), every phase`,
        S.map((s) => s.J['hip' + k]), 0, 5);
      t.span(GLUTES, `knee ${k} soft, nearly straight, every phase`, S.map((s) => s.J['knee' + k]), 0, 10);
    }
    t.span(GLUTES, 'ribs down: the spine straight, no arch, every phase', S.map((s) => s.J.spine), -1, 1);
    t.span(GLUTES, 'no lean back as the arms rise: the trunk upright (deg), every phase', S.map((s) => s.A.trunk), 89.9, 90.1);
    t.range(GLUTES, 'the trunk never rocks (its angle\'s span)', spanOf(S.map((s) => s.A.trunk)), 0, 0.01);
    still(t, GLUTES, S, ['hip', 'sho', 'head'], 'the body still');
    t.span(GLUTES, 'the head neutral (neck), every phase', S.map((s) => s.J.neck), -1, 1);
    still(t, GLUTES, S, ['heelN', 'toeCN', 'heelF', 'toeCF'], 'the feet planted');
    for (const k of SIDES) t.span(GLUTES, `foot ${k} flat, every phase (foot angle)`, S.map((s) => wrap(s.A['foot' + k])), -1, 1);
  },
  'bicep-curl'(fig, S, t) {
    const [ELBOWS, CURL, SLOW] = [1, 2, 3].map((n) => tipText(fig.id, n));
    const a = fig.solve(BC.start), z = fig.solve(BC.end), ph = keyPhases(fig);
    for (const k of SIDES) {
      t.span(ELBOWS, `upper arm ${k} hangs straight down, every phase (picture angle, deg)`,
        S.map((s) => wrap(s.A['uarm' + k])), -95, -82);
      t.span(ELBOWS, `and stays at the side, not out toward the viewer (its tilt, deg), every phase`,
        S.map((s) => s.T['uarm' + k]), -1, 1);
    }
    t.range(ELBOWS, 'the upper arms never move (their angle\'s span)',
      Math.max(spanOf(S.map((s) => s.A.uarmN)), spanOf(S.map((s) => s.A.uarmF))), 0, 0.01);
    t.span(ELBOWS, 'the elbow at the side of the waist, every phase', S.map((s) => M.elbowToWaist(s)), 0, 3);
    still(t, ELBOWS, S, ['elbowN', 'elbowF'], 'the elbows pinned');
    for (const k of SIDES) t.range(CURL, `start: arm ${k} long`, a.J['el' + k], 0, 15);
    t.range(CURL, 'start: the dumbbells by the thighs (fist below the hips)', M.fistAboveHip(a), -15, 0);
    for (const k of SIDES) t.range(CURL, `end: arm ${k} curled`, z.J['el' + k], 125, 145);
    t.range(CURL, 'end: the dumbbells up at the shoulders (fist below the shoulder joint)', M.fistAboveShoulder(z), -10, 0);
    t.range(CURL, 'end: in front of the shoulders', M.fistOverShoulder(z), 6, 16);
    t.truth(CURL, 'only the elbows bend, all the way up and all the way down',
      monotonic(within(S, ph.s1, ph.e0).map((s) => s.J.elN)) && monotonic(within(S, ph.e1, 1).map((s) => s.J.elN), -1));
    for (const k of SIDES) t.span(CURL, `wrist ${k} straight, every phase (no wrist curl)`, S.map((s) => s.J['wr' + k]), -5, 5);
    inStep(t, CURL, S);
    t.truth(CURL, 'a dumbbell in each hand, both shown', propsOf(fig, 'dumbbell').length === 2);
    // palms up: in a side view the handle points at the viewer, so each hand shows a plate end-on (rig.js grip 'end');
    // a dumbbell drawn side-on is a neutral grip, a hammer curl. Read back from the drawn outline, every phase.
    const bells = propsOf(fig, 'dumbbell'), shapes = S.flatMap((s) => bells.map((pr) => bellShape(s, fig, pr)));
    t.truth(CURL, 'palms up: each dumbbell held end-on, its handle pointing at the viewer (grip)',
      bells.length === 2 && bells.every(endOn), bells.map((p) => p.grip ?? 'side-on').join(' '));
    t.span(CURL, 'as drawn, every phase: one round plate in each hand, as wide across the forearm as along it (ratio)',
      shapes.map((b) => b.across / b.along), 0.97, 1.03);
    t.span(CURL, 'a plate\'s size (its drawn diameter)', shapes.map((b) => Math.max(b.across, b.along)), 10, 11.2);
    t.span(CURL, 'centred on the fist (offset)', shapes.map((b) => b.offset), 0, 0.1);
    t.span(CURL, 'the handle hidden: nothing drawn past the plate\'s rim (farthest point from the fist)',
      shapes.map((b) => b.reach), 0, 5.5);
    t.truth(CURL, 'a plate, not a ball: its bore drawn, a hole in the middle',
      shapes.every((b) => b.parts === 2 && b.hole));
    t.span(SLOW, 'no swinging: the trunk upright (deg), every phase', S.map((s) => s.A.trunk), 89.9, 90.1);
    t.range(SLOW, 'no swinging: the trunk never rocks (its angle\'s span)', spanOf(S.map((s) => s.A.trunk)), 0, 0.01);
    still(t, SLOW, S, ['hip', 'sho', 'head'], 'no swinging: the body still');
    for (const k of SIDES) {
      t.range(SLOW, `no swinging: knee ${k} still (its angle's span)`, spanOf(S.map((s) => s.J['knee' + k])), 0, 0.01);
      t.range(SLOW, `no swinging: hip ${k} still (its angle's span)`, spanOf(S.map((s) => s.J['hip' + k])), 0, 0.01);
    }
    const rf = riseFall(S.map((s) => s.J.elN)), tempo = tempoOf(fig.id);
    t.range(SLOW, 'the curl, s at the reference tempo', (rf.up * fig.dur) / 1000, 0.8 * tempo.up, 1.2 * tempo.up);
    t.range(SLOW, 'lowering slowly, s at the reference tempo', (rf.down * fig.dur) / 1000, 0.75 * tempo.down, 1.1 * tempo.down);
    t.range(SLOW, 'lowering takes longer than the curl (ratio)', rf.down / rf.up, 1.5, 3);
    t.truth(SLOW, 'the curl is the tempo\'s "up" (1 s), the lowering its "down" (2 s)', ph.first === 'up', ph.first);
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
  return checkFigure(define(def), spec)
    .map((r) => ({ group: 'CHECKS', check: r.name, value: f2(r.value), want: r.want, ok: r.ok }));
}

/**
 * Every check of one figure: the bar, the dumbbells, its CHECKS through the shared harness, and its exercise's tips.
 * @param {import('../js/figure/rig.js').PoseDef} def
 * @returns {CheckRow[]}
 */
export function report(def) {
  return [...genericChecks(def), ...dumbbellChecks(def), ...specChecks(def), ...tipChecks(def)];
}

/** The spec keys that are not phase checks (the shared harness's vocabulary). */
const SPEC_KEYS = Object.freeze(['floorY', 'ground', 'fixed', 'feetFixed', 'balance', 'spine', 'bodyLine', 'bandTaut',
  'rise', 'ranges', 'measures']);

// ── node:test (Node only; a browser page imports the checks above) ────────────────────────────────────────────────
if (globalThis.process?.versions?.node) {
  const { test } = await import('node:test');
  const { default: assert } = await import('node:assert/strict');
  const failing = (rows) => rows.filter((r) => !r.ok).map((r) => `${r.group} · ${r.check}: ${r.value} not in ${r.want}`);

  test('poses-dumbbell: the three dumbbell figures of 2.1, one sound deep-frozen PoseDef each, checks for each', () => {
    assert.ok(Object.isFrozen(POSES));
    assert.deepEqual(POSES.map((d) => d.id), FIGURE_IDS);
    assert.deepEqual(EXERCISES_2_1.filter((x) => x.file === 'js/figure/poses-dumbbell.js').map((x) => x.fig), FIGURE_IDS);
    for (const d of POSES) {
      assert.deepEqual(checkPoseDef(d), [], d.id);
      assert.ok(isDeepFrozen(d), `${d.id} deep-frozen`);
      assert.equal(d.view ?? 'side', 'side', d.id);
    }
    assert.deepEqual(Object.keys(CHECKS), FIGURE_IDS);
    assert.deepEqual(Object.keys(TIP_WORDS), FIGURE_IDS);
    assert.deepEqual(POSES.filter((d) => keyPhases(define(d)).hold).map((d) => d.id), [], 'no holds: three moves');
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
          assert.ok(spec.measures?.[m] || SHARED[m] || m in s.J || /^[xy]\.\w+$/.test(m), `${id}.${k}.${m}: a measure or a joint`);
        }
      }
    }
  });
  for (const def of POSES) {
    test(`${def.id}: the figure bar — format, list, bones, path data, view box, surface, ranges, loop, tempo`,
      () => assert.deepEqual(failing(genericChecks(def)), []));
    test(`${def.id}: the dumbbells — in the fists, shown or exactly hidden, clear of the surface, in the balance`,
      () => assert.deepEqual(failing(dumbbellChecks(def)), []));
    test(`${def.id}: CHECKS through the shared harness (checkFigure)`, () => assert.deepEqual(failing(specChecks(def)), []));
    const rows = tipChecks(def);
    for (const group of new Set(rows.map((r) => r.group))) {
      test(`${def.id}: ${group}`, () => assert.deepEqual(failing(rows.filter((r) => r.group === group)), []));
    }
  }
  test('bad form fails: sixteen wrong poses (elbows short of the floor, an arched back, swinging elbows, a dumbbell ' +
    'over the face, a hammer curl …), each by its tip and its CHECKS', () => {
    const byId = Object.fromEntries(POSES.map((d) => [d.id, d]));
    const deep = (o) => {
      for (const v of Object.values(o)) if (v && typeof v === 'object') deep(v);
      return Object.freeze(o);
    };
    const mutant = (id, edit) => { const d = structuredClone(byId[id]); edit(d); return deep(d); };
    const bad = (def) => new Set(report(def).filter((r) => !r.ok).map((r) => `${r.group} · ${r.check}`));
    const [LIE, LOWER, PRESS] = [1, 2, 3].map((n) => tipText('dumbbell-floor-press', n));
    const [SHOULDERS, OVERHEAD, GLUTES] = [1, 2, 3].map((n) => tipText('standing-dumbbell-press', n));
    const [ELBOWS, CURL, SLOW] = [1, 2, 3].map((n) => tipText('bicep-curl', n));
    const setKeys = (d, at, pose) => { for (const i of at) d.keys[i][1] = typeof pose === 'function' ? pose(d.keys[i][1]) : pose; };
    const cases = [
      ['the floor press stopping short of the floor', mutant('dumbbell-floor-press', (d) => { d.base.abs.uarm = 2; }),
        [`${LOWER} · bottom: the near elbow on the mat (its lowest point)`, 'CHECKS · bottom@0.03: elbowOnMat']],
      ['the floor press with the forearms leaning (wrists not over the elbows)',
        mutant('dumbbell-floor-press', (d) => { d.base.abs.farm = 75; }),
        [`${PRESS} · wrist N over the elbow, every phase: the forearm vertical (from vertical, deg)`,
          'CHECKS · all: forearmFromVertical']],
      ['the floor press with the elbows flared out to the sides', mutant('dumbbell-floor-press', (d) => {
        d.base.abs.uarm = -4.4; d.base.fwd = { sh: 75, el: -75 };
      }), [`${LOWER} · bottom: the upper arms about 45° out from the body (their true angle to the trunk's line, deg)`,
        'CHECKS · bottom@0.03: elbowOut']],
      ['the floor press with the legs out straight', mutant('dumbbell-floor-press', (d) => { d.base.ik.leg = [40, 5.2]; }),
        [`${LIE} · knee N bent (about 90–110°), every phase`, 'CHECKS · all: kneeN']],
      ['the standing press arching the back', mutant('standing-dumbbell-press', (d) => { d.base.spine = -10; }),
        [`${GLUTES} · ribs down: the spine straight, no arch, every phase`, 'CHECKS · spine flexion']],
      ['the standing press leaning back as the arms rise', mutant('standing-dumbbell-press', (d) => {
        setKeys(d, [3, 4, 5, 6], (k) => ({ ...k, trunk: 84 }));
      }), [`${GLUTES} · no lean back as the arms rise: the trunk upright (deg), every phase`, 'CHECKS · all: trunk']],
      ['the standing press ending with the arms forward, not by the ears', mutant('standing-dumbbell-press', (d) => {
        setKeys(d, [4, 5], (k) => ({ ...k, abs: { uarm: 70, farm: 90 } }));
      }), [`${OVERHEAD} · end: by the ears (the upper arm's line to the head's centre, at its height)`,
        'CHECKS · end@0.4: armByEar']],
      ['the standing press starting with the dumbbells at the chest', mutant('standing-dumbbell-press', (d) => {
        d.base.abs.uarm = -80; d.base.fwd = { sh: 0, el: 0 };
      }), [`${SHOULDERS} · start: the dumbbells at the shoulders, the hands at chin height (fist above the shoulder joint)`,
        'CHECKS · start@0.03: fistAboveShoulder']],
      ['the standing press starting with the elbows out at the sides: the near dumbbell over the face',
        mutant('standing-dumbbell-press', (d) => { d.base.abs.uarm = -55.7; d.base.fwd = { sh: 52.5, el: -52.5 }; }),
        [`${SHOULDERS} · start: the dumbbells clear of the face (share of the head in view)`, 'CHECKS · start@0.03: headInView',
          'bar · the head in view at the start, what a rest and the next card show (share the near arm, fist and dumbbell leave)']],
      ['the floor press pressing over the face', mutant('dumbbell-floor-press', (d) => {
        setKeys(d, [3, 4], (k) => ({ ...k, abs: { uarm: 125 } }));
      }), [`${PRESS} · top: the dumbbells over the shoulders (fist to the shoulder, along the body)`,
        'CHECKS · top@0.4: headInView', 'bar · and at the end, the tile\'s picture']],
      ['the curl with the elbows swinging forward',
        mutant('bicep-curl', (d) => setKeys(d, [2, 3], { el: 138, abs: { uarm: -65 } })),
        [`${ELBOWS} · upper arm N hangs straight down, every phase (picture angle, deg)`, 'CHECKS · elbowN stays put (max drift)']],
      ['the curl swinging the trunk back', mutant('bicep-curl', (d) => setKeys(d, [2, 3], { el: 138, trunk: 82 })),
        [`${SLOW} · no swinging: the trunk upright (deg), every phase`, 'CHECKS · all: trunk']],
      ['the curl dropping the dumbbells as fast as it lifts them', mutant('bicep-curl', (d) => {
        d.keys = [[0, {}], [0.06, {}], [0.48, { el: 138 }], [0.56, { el: 138 }]];
      }), [`${SLOW} · lowering takes longer than the curl (ratio)`]],
      ['a half curl', mutant('bicep-curl', (d) => setKeys(d, [2, 3], { el: 90 })),
        [`${CURL} · end: arm N curled`, 'CHECKS · end@0.4: elN']],
      // (2.1 polish) the curl as H4 drew it, before the rig could hold a dumbbell end-on: the palms facing in
      ['the curl with side-on dumbbells: a hammer curl', mutant('bicep-curl', (d) => {
        delete d.order;
        d.props = [{ type: 'floor' }, { type: 'shadow', at: 5 },
          { type: 'dumbbell', hand: 'fistF', far: true, z: 'back' }, { type: 'dumbbell', hand: 'fistN', z: 'mid' }];
      }), [`${CURL} · palms up: each dumbbell held end-on, its handle pointing at the viewer (grip)`,
        `${CURL} · as drawn, every phase: one round plate in each hand, as wide across the forearm as along it (ratio)`,
        `${CURL} · the handle hidden: nothing drawn past the plate's rim (farthest point from the fist)`,
        `${CURL} · a plate, not a ball: its bore drawn, a hole in the middle`, 'CHECKS · all: plateRound']],
      ['the curl\'s near plate under the hand, the fist drawn over it', mutant('bicep-curl', (d) => {
        d.props = d.props.map((p) => (p.type === 'dumbbell' && p.hand === 'fistN' ? { ...p, z: 'mid' } : p));
      }), ['dumbbells · the near dumbbell in the near fist, seen end-on: its plate over the near hand (drawn after ' +
        'the near arm)']],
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
  test('the still pair and the catalogue tile: each shows its start and end, the tile the end (rig.keyPhases)', () => {
    for (const d of POSES) {
      const ph = keyPhases(define(d));
      assert.ok(!ph.hold && Math.abs(ph.start - PHASES[d.id].start) < 0.02 && Math.abs(ph.end - PHASES[d.id].end) < 0.02, d.id);
      assert.equal(ph.clear, ph.end, d.id);
    }
  });
  // The tip rows are labelled with the tips' own words: F1's en.js block once it is merged (F1 merges before H4), the
  // research's until then. Each tip must keep the words its rows rest on (TIP_ANCHORS), so a reworded tip that says
  // something else fails here and its figure is looked at again.
  test('tips: the rows check each exercise\'s three tips, and each tip still says what its rows check', () => {
    for (const d of POSES) {
      const groups = new Set(tipChecks(d).map((r) => r.group));
      for (const n of [1, 2, 3]) {
        const words = tipText(d.id, n);
        assert.ok(groups.has(words), `${d.id}: no rows check tip ${n}, "${words}" (rows: ${[...groups].join(' | ')})`);
        for (const re of TIP_ANCHORS[d.id][n - 1]) assert.match(words, re, `${d.id}: tip ${n} "${words}" no longer says ${re}`);
      }
      assert.equal(groups.size, 3, `${d.id}: rows under its three tips only`);
    }
  });
  const missing = POSES.flatMap((d) => [1, 2, 3].map((n) => `ex.${d.id}.cue.${n}`)).filter((k) => typeof STRINGS[k] !== 'string');
  test('tips: F1\'s 2.1 block words each figure\'s three tips (en.js ex.<id>.cue.1–3), the rows\' labels',
    { skip: missing.length ? `F1's 2.1 tips are not in this tree yet (${missing.length} keys); F1 merges first` : false }, () => {
      for (const d of POSES) {
        for (const n of [1, 2, 3]) {
          const cue = STRINGS[`ex.${d.id}.cue.${n}`];
          assert.ok(typeof cue === 'string' && /^\S.*\.$/.test(cue), `${d.id}: ex.${d.id}.cue.${n} is a sentence`);
          assert.equal(tipText(d.id, n), cue.slice(0, -1), `${d.id}: the rows of tip ${n} carry its words`);
        }
      }
    });
  // js/figure/* is pure (CONTRACT_CHANGES §5.14); tests/figure.test.mjs checks every pose file's imports and words for
  // DOM, copy and Intl; this pack's own reading adds that its only strings are ids and the names of points and props.
  test('poses-dumbbell.js is pure like the rest of js/figure/: no DOM, no copy, no Intl, imports only the rig', async () => {
    const { readFileSync } = await import('node:fs');
    const code = readFileSync(new URL('../js/figure/poses-dumbbell.js', import.meta.url), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    assert.doesNotMatch(code,
      /\bdocument\b|\bwindow\b|\blocalStorage\b|requestAnimationFrame|\bfetch\(|\bt\(|Intl\.|strings\.js|i18n\//);
    assert.doesNotMatch(code, /\bimport\(/, 'no dynamic import');
    assert.deepEqual([...code.matchAll(/\bfrom\s+'([^']+)'/g)].map((m) => m[1]), ['./rig.js']);
    const words = [...code.replace(/\bfrom\s+'[^']+'/g, '').matchAll(/'([^']*)'/g)].map((m) => m[1]);
    assert.ok(words.length > 10, 'the ids, props and points are read');
    assert.deepEqual(words.filter((w) => !/^[a-z][A-Za-z0-9-]*$/.test(w)), [], 'only ids and the names of points and props');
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

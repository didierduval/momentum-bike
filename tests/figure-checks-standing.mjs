// Standing and mini-band figures' checks (2.1 H2; ARCHITECTURE §10 D37, PLAN §8.1, §8.4): js/figure/poses-standing.js —
// calf raise, burpee (squat, plank, back up, jump), band squat (band under the feet), mini-band glute bridge (band at
// the knees) — through the rig (js/figure/rig.js define + solve), sampled 240 times a loop, in the side view's own
// geometry (the far limbs shifted as drawn where a check looks at the drawing). In order:
//   bar     the frozen pose format (≤ 1 KB, deep-frozen, no copy); the frozen 2.1 list (tests/exercises-2-1.mjs: this
//           file draws the figure, fig = id, its view) and, once F1's 2.1 block is merged, the catalogue's figure id
//           and view; the exercise's kit drawn (PLAN §8.4 and the catalogue: a band or mini-band, a mat); constant
//           bones; nothing NaN; ≤ 2 KB of drawn path data a frame; every drawn point inside the view box; on its
//           surface (the burpee's jumps touch it only at the stand, the squat and plank, and the landing); joint
//           ranges; a seamless loop without jumps; a held start pose at u = 0 and a held end pose, the key farthest
//           from it; authored pauses of 0.04–0.2 of the loop (the player adds the tempo's hold); `dur` = one rep at
//           the tempo each figure is timed for (TEMPO) and the first move its phase.
//   CHECKS  this pack's entries in the shared harness's vocabulary (tests/figure-checks.mjs checkFigure, F4), run here
//           and by tests/figure.test.mjs; dev/figure-lab.html shows them live.
//   tips    each figure against its exercise's three tips. The rows are grouped by tip and labelled with the app's own
//           words, read by key (F1's ex.<id>.cue.1–3 in js/i18n/en.js); F1 writes them in parallel with this pack, so
//           each tip is matched by meaning (TIP_GISTS) and, while a key is missing, the row keeps the research's words
//           (PLAN §8.4, the exercises research):
//     calf-raise           Rise high onto the balls of the feet · Pause at the top · Lower slowly
//     burpee               Squat, hands down, jump the feet back · Chest to the floor or hold a plank · Jump the feet
//                          in, then jump up
//     banded-squat         Stand on the band, hands at the shoulders · Hips back and down · Push the knees out
//     banded-glute-bridge  Band just above the knees · Press the knees out against the band · Lift the hips and
//                          squeeze for 2 s
// A side view cannot draw a push across the picture: "Push the knees out" is checked by what the side shows (the knees
// track forward over the toes, both legs in step), "Press the knees out against the band" by a band that stays taut and
// steady at every phase. The mini-band sits around the thighs just above the knees: a band's end may lie part-way along
// a limb and across it (rig.js, 2.1 polish), so it is a cuff across the near thigh a fifth of the way up from the knee,
// the far thigh behind it. Its rows read it as drawn (the rig's own path): square across the thigh, centred on it, as
// wide as the thigh there, just above the knee; a band from knee to knee lies along the thigh (a patch) and fails them.
// The burpee's squat folds the hips to about 138°, near the side view's 140° (the hands reach the mat only with the
// trunk near level, as in a real burpee); its hop keeps the squat's shoulder and arms, so the palms stay planted while
// the legs swing back and in.
// The burpee after the 2.1 polish: H2's hops kept the hips at the squat's height, so the knees passed 4.2 above the
// mat with the shins up (kneeling for an instant), and its jump lifted the feet gradually from the squat (1 above the
// mat with the knees still at 99°). Now the shoulder is pinned and the arms posed in world directions, so the hips can
// pike up mid-hop (above the shoulders) while the palms stay put, the knees passing 8+ above the mat, and the jump
// leaves from a push-off, the legs straight on the toes. That takes about 1,250 characters, so the burpee alone may
// have 1,400 (MAX_CHARS; tests/figure.test.mjs allows it the same). The polish's check raised the hop's feet to 12
// above the mat: with them at 6, the toes dragged 13–16 along the mat as each hop left and landed (toeSlide).
// Pure checks (`genericChecks`, `tipChecks`, `specChecks`, `report` return rows, so a browser page can show them). Under
// Node the file also registers its node:test tests; tests/figure.test.mjs imports every tests/figure-checks-<pack>.mjs,
// so they run in the suite. Alone: node --test tests/figure-checks-standing.mjs (`node tests/figure-checks-standing.mjs
// --table` prints every row).
import { define, checkPoseDef, keyPhases, fit, frame, B, util, ex, PROPS } from '../js/figure/rig.js';
import { POSES } from '../js/figure/poses-standing.js';
import { CATALOGUE } from '../js/core/exercises.js';
import { STRINGS } from '../js/i18n/en.js';
import { EXERCISES_2_1 } from './exercises-2-1.mjs';
import { MEASURES as SHARED, RANGES, boneError, centreOfMass, checkFigure, lineDev, lowest, pathChars }
  from './figure-checks.mjs';

const { dist, wrap, angTo } = util;

/** The figure ids of this file: the frozen 2.1 list's H2 rows (PLAN §8.4 #5, #17, #27, #28). */
export const FIGURE_IDS = Object.freeze(['calf-raise', 'burpee', 'banded-squat', 'banded-glute-bridge']);
/** Samples a loop. */
export const SAMPLES = 240;
/** Phases inside the held start and end poses (what a rest and the still pair show), and the burpee's other phases. */
export const PHASES = Object.freeze({
  'calf-raise': Object.freeze({ start: 0.03, end: 0.37 }),
  burpee: Object.freeze({ start: 0.02, squat: 0.18, hop: 0.235, end: 0.36, back: 0.53, push: 0.67, air: 0.72,
    land: 0.87 }),
  'banded-squat': Object.freeze({ start: 0.04, end: 0.67 }),
  'banded-glute-bridge': Object.freeze({ start: 0.02, end: 0.46 }),
});
/** The kit each exercise needs (PLAN §8.4's equipment; the mats are drawn for the floor work). */
export const KIT = Object.freeze({ 'calf-raise': Object.freeze([]), burpee: Object.freeze(['mat']),
  'banded-squat': Object.freeze(['band']), 'banded-glute-bridge': Object.freeze(['miniband', 'mat']) });
/**
 * The tempo each figure's `dur` is timed for (seconds per rep phase: js/core/exercises.js Tempo), as asked of F1's
 * catalogue: a calf raise up in 1 s, a pause, down in 2; a burpee down to the plank in 1 s and back up through the jump
 * in 2; the usual squat rep; a bridge with its 2 s squeeze. The player and the exercise sheet re-time a figure to the
 * catalogue's tempo; `dur` times it where there is none (the lab, your own exercise drawn like it). Once F1's entries
 * are in, the catalogue test below says (a diagnostic, tempoSeconds) where the catalogue's tempo is another one and
 * how long the player then takes to the end pose and back.
 */
export const TEMPO = Object.freeze({
  'calf-raise': Object.freeze({ down: 2, up: 1, hold: 1 }),
  burpee: Object.freeze({ down: 1, up: 2, hold: 0 }),
  'banded-squat': Object.freeze({ down: 2, up: 1, hold: 0 }),
  'banded-glute-bridge': Object.freeze({ down: 1, up: 1, hold: 2 }),
});
/**
 * Each figure's three tips as checked: the research's words (PLAN §8.4) and what the app's tip must say to be the same
 * tip (F1 words them; a tip that says something else fails the tips test: look at the figure again).
 * @type {Readonly<Record<string, readonly (readonly [string, RegExp])[]>>}
 */
const gists = (...g) => Object.freeze(g.map((x) => Object.freeze(x)));
export const TIP_GISTS = Object.freeze({
  'calf-raise': gists(['Rise high onto the balls of the feet', /\bballs?\b|\btoes?\b/i],
    ['Pause at the top', /\bpause|\bhold/i],
    ['Lower slowly', /\b(lower|down)\b.*\b(slow|control)/i]),
  burpee: gists(['Squat, hands down, jump the feet back', /\bsquat/i],
    ['Chest to the floor or hold a plank', /\bplank|\bchest/i],
    ['Jump the feet in, then jump up', /\bjump\b.*\bup\b/i]),
  'banded-squat': gists(['Stand on the band, hands at the shoulders', /\bshoulders?\b|\bstand on\b/i],
    ['Hips back and down', /\bhips?\b/i],
    ['Push the knees out', /\bknees?\b.*\b(out|apart)\b/i]),
  'banded-glute-bridge': gists(['Band just above the knees', /\babove\b|\baround\b/i],
    ['Press the knees out against the band', /\b(out|apart)\b/i],
    ['Lift the hips and squeeze for 2 s', /\bhips?\b|\bsqueeze/i]),
});
/** The surface of the mat figures: the top of the mat (rig.js mat h). */
export const MAT_TOP = 1.6;
/**
 * The bar's largest move of any point between two samples (world units; 3 elsewhere): the burpee's hands sweep from
 * the mat to overhead in a fifth of the loop as it jumps, the fastest move of the catalogue, and nothing else.
 */
const MAX_STEP = Object.freeze({ burpee: 6 });
/**
 * A pose definition's largest JSON (characters; 1 KB elsewhere): the burpee's eleven keys, the shoulder pinned and the
 * arms posed in world directions so its hips can pike up mid-hop, need about 1,250 (2.1 polish; tests/figure.test.mjs).
 */
const MAX_CHARS = Object.freeze({ burpee: 1400 });

const SIDES = ['N', 'F'];
const PROP_TYPES = ['floor', 'shadow', 'mat', 'band'];
const PARTS = ['uarm', 'farm', 'hand', 'thigh', 'shin', 'foot', 'pelvis', 'chest', 'neck', 'head'];
const NEEDS = { mat: 'mat', band: 'band', miniband: 'band', chair: 'chair', wall: 'wall' }; // kit → rig prop
const PERMS = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];

// ── geometry ──────────────────────────────────────────────────────────────────────────────────────────────────────
const f2 = (v) => (typeof v === 'number' ? (Math.round(v * 100) / 100).toString() : String(v));
const spanOf = (vals) => Math.max(...vals) - Math.min(...vals);
const sample = (fig) => Array.from({ length: SAMPLES }, (_, i) => fig.solve(i / SAMPLES));
const within = (S, a, b) => S.filter((_, i) => i / SAMPLES >= a - 1e-9 && i / SAMPLES <= b + 1e-9);
const moveBetween = (a, b) => Math.max(...Object.keys(a.P).map((k) => dist(a.P[k], b.P[k])));
const driftOf = (S, k) => Math.max(...S.map((s) => dist(s.P[k], S[0].P[k])));
const monotonic = (vals, dir = 1) => vals.every((v, i) => i === 0 || dir * (v - vals[i - 1]) >= -1e-6);
const bandOf = (fig, far) => (fig.props || []).find((p) => p.type === 'band' && !!p.far === far);
const exerciseOf = (id) => CATALOGUE.find((x) => x.id === id) || null;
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
/** A band's end part-way (rig.js, 2.1 polish): [a, b, f, y?], f of the way from point a to point b, y to its left. */
const isAlong = (k) => Array.isArray(k) && typeof k[0] === 'string';
/** A body point as drawn: in the side view the far limbs are shifted (rig.js farLegOff / farArmOff); or part-way. */
function drawn(s, fig, k) {
  if (isAlong(k)) {
    const a = drawn(s, fig, k[0]), b = drawn(s, fig, k[1]), f = k[2], y = k[3] || 0, L = dist(a, b);
    return [a[0] + (b[0] - a[0]) * f - ((b[1] - a[1]) / L) * y, a[1] + (b[1] - a[1]) * f + ((b[0] - a[0]) / L) * y];
  }
  if (Array.isArray(k)) return k;
  const leg = fig.far || [4.5, 1.4], arm = fig.farArm || leg;
  const o = /^(sho|elbow|wrist|fist|fingers)F$/.test(k) ? arm : /F$/.test(k) ? leg : [0, 0];
  return [s.P[k][0] + o[0], s.P[k][1] + o[1]];
}
/** A band's stretch as drawn (length ÷ rest; the far strand's anchor shifted like the far arm, as the rig draws it). */
function stretchOf(s, fig, band) {
  const anchor = band.far && Array.isArray(band.from) && !isAlong(band.from); // a world point: shifted with the far arm
  const o = anchor ? (fig.farArm || fig.far || [4.5, 1.4]) : [0, 0];
  const a = drawn(s, fig, band.from);
  return dist([a[0] + o[0], a[1] + o[1]], drawn(s, fig, band.to)) / band.rest;
}
/** The ball of the foot lies this far behind the toe circle's centre (rig.js FOOT: toeC.x 9.6 − ball.x 7.4). */
const TOE_TO_BALL = 2.2;
/** A fist's offset from the shoulder in the thorax's frame: [ahead of the chest, up along the spine]. */
function fistFrame(s) {
  const a = (s.A.up * Math.PI) / 180, dx = s.P.fistN[0] - s.P.sho[0], dy = s.P.fistN[1] - s.P.sho[1];
  return [dx * Math.sin(a) - dy * Math.cos(a), dx * Math.cos(a) + dy * Math.sin(a)];
}
/**
 * (2.1 polish check) How far the near toe circle slides along the surface as the foot leaves it (dir +1: from phase u
 * on) or lands on it (dir −1: from u back in time): its x travel while it touches (within 0.4), in steps of 1/2400 of
 * the loop, until it lifts; 0 when it does not touch at u. A hop lifts the toes about where they stand.
 */
function toeSlide(fig, u, dir, floorY) {
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i <= 240; i += 1) {
    const s = fig.solve((((u + (dir * i) / 2400) % 1) + 1) % 1);
    if (Math.abs(s.P.toeCN[1] - B.rToe - floorY) > 0.4) break;
    lo = Math.min(lo, s.P.toeCN[0]);
    hi = Math.max(hi, s.P.toeCN[0]);
  }
  return hi >= lo ? hi - lo : 0;
}

// ── measures (sol, fig, ctx) → number | boolean, for CHECKS and the tips ────────────────────────────────────────────
/** Measures of this pack's phase checks (the shared harness reads them from each spec's `measures`). */
export const MEASURES = Object.freeze({
  heelLift: (s, f, c) => Math.min(s.P.heelCN[1], s.P.heelCF[1]) - B.rHeel - c.floorY,     // the heels' lowest point
  toeOnSurface: (s, f, c) => s.P.toeCN[1] - B.rToe - c.floorY,                           // the toe circle's lowest point
  footClear: (s, f, c) => Math.min(...SIDES.flatMap((k) => [s.P['heelC' + k][1] - B.rHeel, s.P['toeC' + k][1] - B.rToe]))
    - c.floorY,
  kneesClear: (s, f, c) => Math.min(s.P.kneeN[1], s.P.kneeF[1]) - B.rThigh[1] - c.floorY,
  hipsOverShoulders: (s) => s.P.hip[1] - s.P.sho[1],                                    // a pike: the hips the higher
  // (2.1 polish check) the burpee's toes sliding on the mat as a hop leaves the squat or the plank and lands in the
  // other: the largest x travel while touching (a property of the loop, the same at any phase)
  toesHop: (s, f, c) => Math.max(toeSlide(f, BP.squat, 1, c.floorY), toeSlide(f, BP.end, -1, c.floorY),
    toeSlide(f, BP.end, 1, c.floorY), toeSlide(f, BP.back, -1, c.floorY)),
  // the centre of mass over the forefoot: how far it lies ahead of a point 1.5 behind the ball (where the ball rests
  // with the foot flat; the toes stay put)
  comOverBall: (s, f) => centreOfMass(s, f) - (s.P.toeCN[0] - TOE_TO_BALL - 1.5),
  bodyLine: (s) => Math.abs(lineDev(s.P.hip, s.P.ankleN, s.P.sho)),                       // the hip off heel–shoulder
  palmOnSurface: (s, f, c) => s.P.wristN[1] - B.rPalm - c.floorY,
  handAngle: (s) => wrap(s.A.handN),
  fistsOverhead: (s) => Math.min(s.P.fistN[1], s.P.fistF[1]) - s.P.crown[1],
  fistToShoulder: (s) => dist(s.P.fistN, s.P.sho),
  fistAhead: (s) => fistFrame(s)[0],
  fistAlong: (s) => fistFrame(s)[1],
  hipsBehindHeels: (s) => s.P.heelN[0] - s.P.hip[0],
  // NaN (a failing row) when the figure lost its near band, rather than an exception that also stops the lab's sheet
  bandStretch: (s, f) => { const b = bandOf(f, false); return b ? stretchOf(s, f, b) : NaN; },
  // (2.1 polish) the near band's angle to the near thigh as drawn, deg: 90 square across it (around the thigh), 0 along
  bandAcross: (s, f) => {
    const b = bandOf(f, false);
    if (!b) return NaN;
    const a = Math.abs(wrap(angTo(drawn(s, f, b.from), drawn(s, f, b.to)) - angTo(s.P.hipN, s.P.kneeN))) % 180;
    return a > 90 ? 180 - a : a;
  },
  shinFromVertical: (s) => Math.max(Math.abs(wrap(s.A.shinN + 90)), Math.abs(wrap(s.A.shinF + 90))),
  symmetric: (s) => Math.max(...['hip', 'knee', 'ankle', 'sh', 'el'].map((j) => Math.abs(s.J[j + 'N'] - s.J[j + 'F']))),
});

const freezeSpec = (o) => {
  for (const v of Object.values(o)) if (v && typeof v === 'object' && v !== MEASURES) freezeSpec(v);
  return Object.freeze(o);
};
const CR = PHASES['calf-raise'], BP = PHASES.burpee, SQ = PHASES['banded-squat'], BR = PHASES['banded-glute-bridge'];

/** Per figure, in the shared harness's vocabulary (tests/figure-checks.mjs). */
export const CHECKS = freezeSpec({
  'calf-raise': { fixed: ['toeCN', 'toeCF'], balance: true, spine: [-1, 1], measures: MEASURES,
    start: { at: CR.start, heelLift: [-0.4, 0.4], ankleN: [-1, 1] },
    top: { at: CR.end, heelLift: [5, 9], ankleN: [-45, -30], comOverBall: [0, 5] },
    all: { kneeN: [-1, 5], kneeF: [-1, 5], hipN: [-3, 3], bodyLine: [0, 1], neck: [-1, 1] } },
  burpee: { floorY: MAT_TOP, ground: 'once', spine: [-1, 1], measures: MEASURES,
    squat: { at: BP.squat, kneeN: [100, 140], hipN: [110, 140], palmOnSurface: [-0.4, 0.4], handAngle: [-3, 3] },
    hop: { at: BP.hop, footClear: [4, 20], kneesClear: [7, 20], hipsOverShoulders: [3, 12], toesHop: [0, 6],
      palmOnSurface: [-0.4, 0.4] },
    plank: { at: BP.end, bodyLine: [0, 1.5], kneeN: [-1, 6], hipN: [-4, 4], elN: [0, 10], wristBehindSho: [0, 11],
      toeOnSurface: [-0.4, 0.4], palmOnSurface: [-0.4, 0.4], chestGap: [15, 30] },
    back: { at: BP.back, palmOnSurface: [-0.4, 0.4], kneeN: [100, 140] },
    push: { at: BP.push, kneeN: [0, 20], toeOnSurface: [-0.4, 0.4] },
    air: { at: BP.air, lowest: [2, 8], hipN: [-2, 10], kneeN: [0, 15], fistsOverhead: [5, 30] },
    land: { at: BP.land, kneeN: [25, 70], toeOnSurface: [-0.4, 0.4] } },
  'banded-squat': { feetFixed: true, balance: true, bandTaut: true, spine: [-1, 1], measures: MEASURES,
    rise: { hip: [SQ.end, SQ.start, 24, 32] },
    top: { at: SQ.start, kneeN: [0, 10], hipN: [-5, 8] },
    bottom: { at: SQ.end, thighAbs: [-8, 8], trunkLean: [30, 45], kneePastToe: [-4, 4], kneeN: [100, 135],
      hipsBehindHeels: [5, 20] },
    all: { fistToShoulder: [8, 13], fistAhead: [7, 13], fistAlong: [-2, 6] } },
  'banded-glute-bridge': { floorY: MAT_TOP, fixed: ['heelN', 'heelF', 'chestLow'], spine: [-1, 1], measures: MEASURES,
    rise: { hip: [BR.start, BR.end, 8, 12] },
    bottom: { at: BR.start, buttGap: [0, 1.5] },
    top: { at: BR.end, hipN: [-6, 6], kneeN: [85, 105], hipOffLine: [0, 1.5] },
    all: { bandStretch: [1.1, 1.5], symmetric: [0, 0.01], bandAcross: [80, 90] } },
});

// ── the app's tips, by key ────────────────────────────────────────────────────────────────────────────────────────
/** The keys of an exercise's three tips (F1's 2.1 block of js/i18n/en.js). */
export const tipKeys = (id) => [1, 2, 3].map((n) => `ex.${id}.cue.${n}`);
/** The app's three tips of an exercise, or null while F1's block lacks one. */
export function appTips(id) {
  const tips = tipKeys(id).map((k) => STRINGS[k]);
  return tips.every((t) => typeof t === 'string') ? tips : null;
}
/**
 * Which of three tips says each checked tip of a figure (TIP_GISTS order → index into `tips`), the given order first;
 * null when one of them says something else.
 * @param {string} id @param {readonly string[]} tips
 * @returns {number[]|null}
 */
export function matchTips(id, tips) {
  const gists = TIP_GISTS[id];
  if (!gists || tips?.length !== 3) return null;
  return PERMS.find((p) => p.every((n, i) => gists[i][1].test(tips[n]))) || null;
}
/** Which app tip (ex.<id>.cue.1–3) says each checked tip; null while they are missing or one says something else. */
export function tipOrder(id) {
  const tips = appTips(id);
  return tips ? matchTips(id, tips) : null;
}
/** The labels of a figure's tip rows: the app's words without the full stop, else the research's (PLAN §8.4). */
export function tipGroups(id) {
  const tips = appTips(id), order = tipOrder(id);
  return (TIP_GISTS[id] || []).map(([text], i) => (order ? tips[order[i]].replace(/\.$/, '') : text));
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

/**
 * The bar every figure of this pack meets (PLAN §8.1): format, the frozen list and the catalogue, kit, size, numbers,
 * path data, view box, surface, joint ranges, the loop, held start and end poses, and the tempo it is timed for.
 * @param {import('../js/figure/rig.js').PoseDef} def
 * @returns {CheckRow[]}
 */
export function genericChecks(def) {
  const { rows, range, span, truth } = rowsFor();
  const G = 'bar';
  const problems = checkPoseDef(def);
  truth(G, 'a sound PoseDef (rig.checkPoseDef)', problems.length === 0, problems.join('; ') || 'true');
  truth(G, 'a figure id of this pack (an exercise id of PLAN §8.4)', FIGURE_IDS.includes(def.id), def.id);
  const row = EXERCISES_2_1.find((x) => x.id === def.id), view = def.view ?? 'side';
  truth(G, 'the frozen 2.1 list draws this exercise here, with its own id (tests/exercises-2-1.mjs)',
    row?.file === 'js/figure/poses-standing.js' && row.fig === def.id && row.pkg === 'H2', row?.file ?? 'none');
  truth(G, 'in the frozen list\'s view', row?.view === view && !row.twist, `${view} (list ${row?.view})`);
  const x = exerciseOf(def.id);
  if (x) { // F1's catalogue entry (the 2.1 block of js/core/exercises.js), once it is merged
    truth(G, 'the catalogue draws this exercise with this figure (fig = id)', x.fig === def.id, x.fig);
    truth(G, 'in the catalogue\'s view', x.view === view, `${view} (catalogue ${x.view})`);
  }
  const kinds = (def.props || []).map((p) => p.type);
  const needs = [...new Set([...(KIT[def.id] || []), ...(x ? [x.equip, ...x.props] : [])])].filter((k) => NEEDS[k]);
  truth(G, 'props: a floor, and only a shadow, a mat or a band', kinds.includes('floor') &&
    kinds.every((k) => PROP_TYPES.includes(k)), kinds.join(' '));
  truth(G, 'the exercise\'s own kit drawn (PLAN §8.4 and the catalogue: its band or mini-band, its mat)',
    needs.every((k) => kinds.includes(NEEDS[k])), needs.join(' ') || 'none');
  truth(G, 'focus names the rig\'s parts', (def.focus || []).every((p) => PARTS.includes(p.replace(/[NF]$/, ''))),
    (def.focus || []).join(' ') || 'none');
  truth(G, 'no copy in a pose (names and tips are ex.<id>.* keys)',
    ['name', 'kit', 'dose', 'cues', 'check', 'label'].every((k) => !(k in def)));
  const most = MAX_CHARS[def.id] ?? 1024;
  range(G, `pose definition, characters of JSON (≤ ${most === 1024 ? '1 KB' : most} raw)`, JSON.stringify(def).length,
    1, most);
  truth(G, 'deep-frozen', isDeepFrozen(def));

  const fig = define(def), S = sample(fig), ph = keyPhases(fig), spec = CHECKS[def.id] || {};
  truth(G, 'every point finite',
    S.every((s) => Object.values(s.P).every((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]))));
  range(G, 'constant bones (max error)', Math.max(...S.map(boneError)), 0, 1e-6);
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

  const floorY = spec.floorY ?? 0, lows = S.map((s) => lowest(s, fig) - floorY);
  if (spec.ground === 'once') {
    range(G, 'never below the surface (min gap)', Math.min(...lows), -0.4, 99);
    span(G, 'on it while standing (the start plateau)', within(S, 0, ph.s1).map((s) => lowest(s, fig) - floorY),
      -0.4, 0.4);
  } else span(G, 'lowest point vs the surface, every phase', lows, -0.4, 0.4);
  const ranges = { ...RANGES.side, ...(spec.ranges || {}) };
  for (const [j, [lo, hi]] of Object.entries(ranges)) {
    for (const k of ['spine', 'neck', 'twist'].includes(j) ? [j] : SIDES.map((s) => j + s)) {
      if (Object.hasOwn(S[0].J, k)) span(G, `${k} range`, S.map((s) => s.J[k]), lo, hi);
    }
  }
  range(G, 'seamless loop: u = 0 vs u → 1 (max distance)', moveBetween(fig.solve(0), fig.solve(1 - 1e-9)), 0, 1e-3);
  range(G, `no jumps: max move between samples (1/${SAMPLES} loop)`,
    Math.max(...S.map((s, i) => moveBetween(s, S[(i + 1) % SAMPLES]))), 0, MAX_STEP[def.id] ?? 3);

  truth(G, 'a moving figure (rig.keyPhases: no hold)', !ph.hold);
  const P = PHASES[def.id];
  truth(G, 'start and end phases here (PHASES)', !!P);
  if (!P || ph.hold) return rows;
  range(G, 'the start phase lies in the held start pose (its plateau)', ((P.start - ph.s0 + 1) % 1), 0.005,
    ph.s1 - ph.s0 - 0.005);
  range(G, 'the end phase lies in the held end pose (its plateau)', P.end - ph.e0, 0.005, ph.e1 - ph.e0 - 0.005);
  range(G, 'u = 0 is in the held start pose (max move to the start phase)', moveBetween(fig.solve(0), fig.solve(P.start)),
    0, 0.05);
  const far = fig.keys.map(([u]) => moveBetween(fig.solve(u), S[0])), endMove = moveBetween(fig.solve(P.end), S[0]);
  range(G, 'the end pose is the key farthest from the start (max other key − end)', Math.max(...far) - endMove, -99, 1e-6);
  range(G, 'no frame strays farther than the end pose (max frame − end)',
    Math.max(...S.map((s) => moveBetween(s, S[0]))) - endMove, -99, 1e-6);
  range(G, 'authored pause at the start pose (share of the loop)', pauseShare(fig, fig.solve(P.start)), 0.04, 0.2);
  range(G, 'authored pause at the end pose (share of the loop)', pauseShare(fig, fig.solve(P.end)), 0.04, 0.2);
  const tempo = TEMPO[def.id], cycle = tempo ? (tempo.down + tempo.up + tempo.hold) * 1000 : NaN;
  range(G, 'the loop is one rep at the tempo it is timed for, ms (TEMPO: down + up + hold)', def.dur, cycle, cycle);
  const want = def.id === 'calf-raise' || def.id === 'banded-glute-bridge' ? 'up' : 'down';
  truth(G, `the move to the end pose is the tempo's "${want}" (the lift, or the way down)`, ph.first === want, ph.first);
  return rows;
}

// ── the tips, figure by figure ──────────────────────────────────────────────────────────────────────────────────────
const M = MEASURES;
const TIPS = {
  'calf-raise'(fig, S, t, [RISE, PAUSE, LOWER]) {
    const a = fig.solve(CR.start), z = fig.solve(CR.end), ph = keyPhases(fig), c = { floorY: 0 };
    t.range(RISE, 'start: feet flat, the heels on the floor (their lowest point)', M.heelLift(a, fig, c), -0.4, 0.4);
    t.range(RISE, 'top: the heels high off the floor (their lowest point)', M.heelLift(z, fig, c), 5, 9);
    t.range(RISE, 'top: the body rises with them (hip, top − start)', z.P.hip[1] - a.P.hip[1], 4, 8);
    for (const k of SIDES) {
      t.range(RISE, `top: ankle ${k} pointed, up on the balls of the feet (deg)`, z.J['ankle' + k], -45, -30);
    }
    t.span(RISE, 'the toes stay on the floor, every phase (toe circle\'s lowest point)',
      S.map((s) => M.toeOnSurface(s, fig, c)), -0.4, 0.4);
    t.range(RISE, 'the toes stay put (max drift, both feet)', Math.max(driftOf(S, 'toeCN'), driftOf(S, 'toeCF')), 0, 0.3);
    t.range(RISE, 'top: balanced over the balls of the feet (centre of mass ahead of the ball)', M.comOverBall(z, fig),
      0, 5);
    t.range(RISE, 'start: balanced over the whole foot (centre of mass ahead of the heel)',
      centreOfMass(a, fig) - a.P.heelN[0], 0, 6);
    for (const k of SIDES) t.span(RISE, `knee ${k} straight, every phase`, S.map((s) => s.J['knee' + k]), -1, 5);
    t.span(RISE, 'one line from the ankles to the shoulders, every phase (hip off it)', S.map(M.bodyLine), 0, 1);
    t.span(RISE, 'standing tall: at most a slight lean from the ankles (deg off vertical)',
      S.map((s) => 90 - s.A.trunk), 0, 6);
    t.span(RISE, 'both feet in step, every phase (largest joint difference, deg)', S.map(M.symmetric), 0, 0.01);
    t.truth(RISE, 'the rise is the tempo\'s "up"', ph.first === 'up', ph.first);
    t.range(PAUSE, 'held at the top (authored pause, share of the loop; the tempo adds its hold)', pauseShare(fig, z),
      0.1, 0.2);
    t.range(PAUSE, 'held still there (max move across the top plateau)',
      Math.max(...within(S, ph.e0, ph.e1).map((s) => moveBetween(s, z))), 0, 1e-6);
    const rf = riseFall(S.map((s) => s.P.hip[1]));
    t.range(LOWER, 'the rise, s at the reference tempo', (rf.up * fig.dur) / 1000, 0.8, 1.2);
    t.range(LOWER, 'the lowering, s at the reference tempo', (rf.down * fig.dur) / 1000, 1.8, 2.6);
    t.range(LOWER, 'lowered about twice as slowly as the rise (ratio)', rf.down / rf.up, 1.8, 3);
    t.truth(LOWER, 'the heels come down all the way, without a bounce',
      monotonic(within(S, ph.e1, 1).map((s) => M.heelLift(s, fig, c)), -1));
    t.truth(LOWER, 'and rise all the way, without a dip',
      monotonic(within(S, ph.s1, ph.e0).map((s) => M.heelLift(s, fig, c))));
  },
  burpee(fig, S, t, [DOWN, PLANK, UP]) {
    const c = { floorY: MAT_TOP }, ph = keyPhases(fig);
    const [a, sq, hop, pl, bk, air, land] = ['start', 'squat', 'hop', 'end', 'back', 'air', 'land']
      .map((k) => fig.solve(BP[k]));
    const floor = within(S, BP.squat, BP.back); // hands down
    t.range(DOWN, 'squat: the knees deeply bent', sq.J.kneeN, 100, 140);
    t.range(DOWN, 'squat: the hips folded (hip flexion)', sq.J.hipN, 110, 140);
    t.range(DOWN, 'squat: the hips down near knee height (above the mat)', sq.P.hip[1] - MAT_TOP, 20, 36);
    t.range(DOWN, 'squat: hands down: the palm on the mat (its lowest point)', M.palmOnSurface(sq, fig, c), -0.4, 0.4);
    t.range(DOWN, 'squat: the hands in front of the feet (wrist ahead of the toe tips)', sq.P.wristN[0] - sq.P.tipN[0],
      10, 40);
    t.range(DOWN, 'squat: the arms straight down to the mat (elbow)', sq.J.elN, 0, 20);
    t.range(DOWN, 'squat: the feet still where they stood (toes, offset from the start)', dist(sq.P.toeCN, a.P.toeCN),
      0, 0.5);
    t.range(DOWN, 'the hands stay planted from the squat through the plank and back (max drift: wrist, fingers)',
      Math.max(driftOf(floor, 'wristN'), driftOf(floor, 'fingersN')), 0, 0.3);
    t.span(DOWN, 'the palms flat on the mat all the while (hand angle, deg)', floor.map(M.handAngle), -3, 3);
    t.range(DOWN, 'the feet jump back: off the mat on the way (lowest foot point mid-jump)', M.footClear(hop, fig, c),
      4, 20);
    // (2.1 polish check) a hop, not a drag: the toes lift about where they stand and touch down where they land
    t.range(DOWN, 'and they hop: the toes slide at most a little on the mat as they leave the squat and reach the ' +
      'plank (x travel while touching)', Math.max(toeSlide(fig, BP.squat, 1, MAT_TOP), toeSlide(fig, BP.end, -1,
      MAT_TOP)), 0, 6);
    t.range(DOWN, 'the feet land far back (toes behind their standing spot)', a.P.toeCN[0] - pl.P.toeCN[0], 30, 45);
    t.span(DOWN, 'the knees well off the mat while the hands are down, never kneeling in the hops (their lowest point)',
      floor.map((s) => M.kneesClear(s, fig, c)), 7, 99);
    t.range(DOWN, 'mid-hop the hips pike up above the shoulders, so the knees clear the mat (hip − shoulder height)',
      M.hipsOverShoulders(hop), 3, 12);
    t.truth(DOWN, 'the way down (stand → plank) is the tempo\'s "down"', ph.first === 'down', ph.first);
    t.range(DOWN, 'the way down takes about a third of the moving time (the tempo\'s 1 s of 3)',
      (ph.e0 - ph.s1) / (1 - (ph.s1 - ph.s0) - (ph.e1 - ph.e0)), 0.25, 0.45);
    t.range(PLANK, 'plank: one straight line from the heels to the shoulders (hip off it)', M.bodyLine(pl), 0, 1.5);
    for (const k of SIDES) t.range(PLANK, `plank: knee ${k} straight`, pl.J['knee' + k], -1, 6);
    t.range(PLANK, 'plank: the hips neither piked nor sagging (hip)', pl.J.hipN, -4, 4);
    t.range(PLANK, 'plank: a flat back (spine)', pl.J.spine, -1, 1);
    t.range(PLANK, 'plank: the arms straight (elbow)', pl.J.elN, 0, 10);
    t.range(PLANK, 'plank: the hands under the shoulders (wrist behind the shoulder)', SHARED.wristBehindSho(pl),
      0, 11);
    t.range(PLANK, 'plank: up on the toes (toe circle on the mat)', M.toeOnSurface(pl, fig, c), -0.4, 0.4);
    t.range(PLANK, 'plank: the chest held off the floor (a plank, not lying down)', pl.P.chest[1] - MAT_TOP, 15, 30);
    t.range(PLANK, 'plank: the head in line with the body (neck)', pl.J.neck, -2, 12);
    t.range(PLANK, 'plank: held (authored pause, share of the loop)', pauseShare(fig, pl), 0.08, 0.2);
    t.range(UP, 'the feet jump back in: the toes on their standing spot again (offset)', dist(bk.P.toeCN, a.P.toeCN),
      0, 0.5);
    t.range(UP, 'back in the squat with the hands still down (the same pose as on the way down)', moveBetween(bk, sq),
      0, 1e-6);
    t.range(UP, 'the feet jump in: off the mat on the way (lowest foot point mid-jump)',
      M.footClear(fig.solve(BP.end + (BP.back - BP.end) * 0.6), fig, c), 4, 20);
    t.range(UP, 'and they hop: the toes slide at most a little on the mat as they leave the plank and reach the ' +
      'squat (x travel while touching)', Math.max(toeSlide(fig, BP.end, 1, MAT_TOP), toeSlide(fig, BP.back, -1,
      MAT_TOP)), 0, 6);
    t.truth(UP, 'then the jump: after the feet are back in', BP.back < BP.air && BP.air < BP.land,
      `${BP.back} < ${BP.air}`);
    // (2.1 polish) the jump leaves from full extension: the legs straighten while the toes still push on the mat
    const rise = within(S, BP.back, BP.air), offMat = (s) => M.footClear(s, fig, c) > 0.4;
    const lifted = rise.filter(offMat).map((s) => s.J.kneeN);
    t.range(UP, 'a push-off: the legs straight with the toes still on the mat (least knee angle before the feet lift)',
      Math.min(...rise.filter((s) => !offMat(s)).map((s) => s.J.kneeN)), 0, 20);
    t.span(UP, 'the feet leave the mat only at full extension: the knees nearly straight whenever they are off it on ' +
      'the way up (knee, deg)', lifted.length ? lifted : [NaN], 0, 20);
    t.range(UP, 'jump up: the whole body off the mat (lowest point)', lowest(air, fig) - MAT_TOP, 2, 8);
    t.range(UP, 'jump up, tall: the hips straight (hip)', air.J.hipN, -2, 10);
    t.range(UP, 'jump up, tall: the knees straight (knee)', air.J.kneeN, 0, 15);
    t.range(UP, 'jump up: the hands reach above the head (fists above the crown)', M.fistsOverhead(air), 5, 30);
    t.range(UP, 'jump up: the toes pointed (ankle, deg)', air.J.ankleN, -45, -20);
    t.range(UP, 'a soft landing: the knees bend as the feet touch down (knee)', land.J.kneeN, 25, 70);
    t.range(UP, 'landing on the same spot (toes, offset from the start)', dist(land.P.toeCN, a.P.toeCN), 0, 0.5);
    t.range(UP, 'standing tall again to finish the rep (max move to the start pose at u → 1)',
      moveBetween(fig.solve(1 - 1e-9), a), 0, 0.05);
  },
  'banded-squat'(fig, S, t, [BAND, HIPS, KNEES]) {
    const a = fig.solve(SQ.start), z = fig.solve(SQ.end), ph = keyPhases(fig);
    const near = bandOf(fig, false), far = bandOf(fig, true);
    t.truth(BAND, 'two strands from under the feet to the hands (the near one in front of the body, the far one behind)',
      near?.to === 'fistN' && far?.to === 'fistF' && near.z === 'mid' && far.z === 'back' &&
      String(near.from) === String(far.from), `${near?.to} ${far?.to}`);
    if (!near || !far || !Array.isArray(near.from)) return;
    t.range(BAND, 'standing on the band: its anchor under the middle of the feet (from the heel)',
      near.from[0] - a.P.heelN[0], 2, 9);
    t.range(BAND, 'the anchor on the floor (its height)', near.from[1], 0, 1);
    t.span(BAND, 'hands at the shoulders, every phase (fist to shoulder)', S.map(M.fistToShoulder), 8, 13);
    t.span(BAND, 'the fists in front of the shoulders, every phase (ahead of the chest)', S.map(M.fistAhead), 7, 13);
    t.span(BAND, 'and at their height (up along the trunk)', S.map(M.fistAlong), -2, 6);
    t.range(BAND, 'the arms hold still (elbow span, deg)', spanOf(S.map((s) => s.J.elN)), 0, 0.5);
    const st = S.map((s) => stretchOf(s, fig, near));
    t.range(BAND, 'the band never slack (min stretch)', Math.min(...st), 1.05, 9);
    t.range(BAND, 'stretched most standing up (top − bottom stretch)', stretchOf(a, fig, near) - stretchOf(z, fig, near),
      0.5, 1.5);
    t.range(BAND, 'within a band\'s reach (max stretch)', Math.max(...st), 1.5, 2.5);
    t.range(BAND, 'still visible at full stretch (drawn width)', (near.w || 2.8) * Math.sqrt(1 / Math.max(...st)),
      1.6, 3);
    t.range(BAND, 'the far strand taut too (min stretch)', Math.min(...S.map((s) => stretchOf(s, fig, far))),
      1.05, 9);
    t.range(HIPS, 'bottom: the hips back, behind the heels', M.hipsBehindHeels(z), 5, 20);
    t.range(HIPS, 'bottom: the hips down until the thighs are about level (deg off level)', SHARED.thighAbs(z), -8, 8);
    t.range(HIPS, 'the hips travel down (top − bottom hip height)', a.P.hip[1] - z.P.hip[1], 24, 32);
    t.range(HIPS, 'bottom: the chest up, the trunk leaning 30–45° (deg)', SHARED.trunkLean(z), 30, 45);
    t.span(HIPS, 'a flat back, every phase (spine)', S.map((s) => s.J.spine), -1, 1);
    t.range(HIPS, 'top: standing tall (knee)', a.J.kneeN, 0, 10);
    t.range(HIPS, 'top: the hips open (hip)', a.J.hipN, -5, 8);
    t.range(HIPS, 'the feet planted (max drift of heels and toes)',
      Math.max(...['heelN', 'toeCN', 'heelF', 'toeCF'].map((k) => driftOf(S, k))), 0, 1e-6);
    t.span(HIPS, 'the heels down, feet flat, every phase (foot angle)', S.map((s) => wrap(s.A.footN)), -1, 1);
    const lo = Math.min(a.P.heelCN[0], a.P.heelCF[0]) - B.rHeel, hi = Math.max(a.P.tipN[0], a.P.tipF[0]);
    const com = S.map((s) => centreOfMass(s, fig));
    t.range(HIPS, 'balanced over the feet all the way (centre of mass, min margin to heel or toes)',
      Math.min(Math.min(...com) - lo, hi - Math.max(...com)), 1, 99);
    t.truth(HIPS, 'the way down is the tempo\'s "down"', ph.first === 'down', ph.first);
    const rf = riseFall(S.map((s) => s.P.hip[1]));
    t.range(HIPS, 'down, s at the reference tempo', (rf.down * fig.dur) / 1000, 1.4, 2.2);
    t.range(HIPS, 'up, s at the reference tempo', (rf.up * fig.dur) / 1000, 0.7, 1.2);
    t.range(KNEES, 'bottom, side view: the knees track forward over the toes, no farther (knee past the toe tip)',
      SHARED.kneePastToe(z), -4, 4);
    t.range(KNEES, 'bottom: the knees bent 100–135°', z.J.kneeN, 100, 135);
    t.span(KNEES, 'both legs in step, every phase (largest joint difference, deg)', S.map(M.symmetric), 0, 0.01);
    t.span(KNEES, 'the knees over the feet all the way: never past the toe tips by more than 4',
      S.map(SHARED.kneePastToe), -12, 4);
    t.span(KNEES, 'and never behind the ankles (knee ahead of the ankle)', S.map((s) => s.P.kneeN[0] - s.P.ankleN[0]),
      -1, 20);
  },
  'banded-glute-bridge'(fig, S, t, [BAND, OUT, LIFT]) {
    const a = fig.solve(BR.start), z = fig.solve(BR.end), ph = keyPhases(fig), c = { floorY: MAT_TOP };
    const band = bandOf(fig, false), onThigh = (k) => isAlong(k) && k[0] === 'kneeN' && k[1] === 'hipN';
    t.truth(BAND, 'a mini-band around the thighs: both ends on the near thigh, part-way from the knee to the hip ' +
      '(the far thigh behind it)', onThigh(band?.from) && onThigh(band?.to),
    `${JSON.stringify(band?.from)} ${JSON.stringify(band?.to)}`);
    if (!band) return;
    t.truth(BAND, 'drawn over the legs, so it shows (layer: front)', band.z === 'front', band.z);
    // (2.1 polish) as drawn: the rig's own path, then where the band crosses the near thigh and how
    const path = (s) => PROPS.band(band, s, fig, [0, 0, 1, 1], 'k')[0].a.d.match(/-?[\d.]+/g).map(Number);
    const miss = S.map((s) => {
      const d = path(s), a = drawn(s, fig, band.from), b = drawn(s, fig, band.to);
      return Math.max(dist([d[0], -d[1]], a), dist([d[4], -d[5]], b));
    });
    t.range(BAND, 'drawn where its ends lie (the path\'s ends vs the part-way points, max miss)', Math.max(...miss),
      0, 0.1);
    const st = S.map((s) => M.bandStretch(s, fig)), wide = (band.w || 2.8) * Math.sqrt(1 / Math.max(...st));
    const geo = S.map((s) => {
      const a = drawn(s, fig, band.from), b = drawn(s, fig, band.to), k = s.P.kneeN, L = dist(k, s.P.hipN);
      const u = [(s.P.hipN[0] - k[0]) / L, (s.P.hipN[1] - k[1]) / L];
      const m = [(a[0] + b[0]) / 2 - k[0], (a[1] + b[1]) / 2 - k[1]];
      const up = (m[0] * u[0] + m[1] * u[1]) / L, thigh = 2 * (B.rThigh[1] + up * (B.rThigh[0] - B.rThigh[1]));
      return { up, off: Math.abs(m[0] * u[1] - m[1] * u[0]), span: (dist(a, b) + wide) / thigh };
    });
    t.span(BAND, 'just above the knees, every phase: where it crosses the thigh (share of the way from the knee to ' +
      'the hip)', geo.map((g) => g.up), 0.1, 0.3);
    t.span(BAND, 'around the thigh: square across it, every phase (its angle to the thigh, deg; 90 square)',
      S.map((s) => M.bandAcross(s, fig)), 80, 90);
    t.span(BAND, 'centred on the thigh, every phase (its middle off the thigh\'s line)', geo.map((g) => g.off), 0, 1);
    t.span(BAND, 'as wide as the thigh there, its round ends just past the outline (drawn length with its ends ÷ the ' +
      'thigh\'s width)', geo.map((g) => g.span), 1, 1.4);
    t.range(BAND, 'visible: its drawn width', wide, 2.4, 4);
    // (H2 check) F1's first wording of this tip also sets the feet ("…, feet flat."): the set-up rows sit with it
    t.span(BAND, 'set-up: the feet flat on the mat, every phase (foot angle, deg)', S.map((s) => wrap(s.A.footN)),
      -1, 1);
    t.span(BAND, 'set-up: the heels on the mat, every phase (heel circles\' lowest point)',
      S.map((s) => M.heelLift(s, fig, c)), -0.4, 0.4);
    t.span(OUT, 'pressed out against the band: taut at every phase (stretch)', st, 1.1, 1.5);
    t.range(OUT, 'the push held through the lift (stretch span)', spanOf(st), 0, 0.02);
    t.span(OUT, 'both legs in step, every phase (largest joint difference, deg)', S.map(M.symmetric), 0, 0.01);
    t.span(OUT, 'the knees over the feet: the shins near vertical, every phase (deg off vertical)',
      S.map(M.shinFromVertical), 0, 30);
    t.range(LIFT, 'start: the glutes on the mat (gap)', a.P.butt[1] - MAT_TOP, 0, 1.5);
    t.range(LIFT, 'top: the hips lift 8–12', z.P.hip[1] - a.P.hip[1], 8, 12);
    t.range(LIFT, 'top: shoulders, hips and knees in one line (hip off it)', SHARED.hipOffLine(z), 0, 1.5);
    t.range(LIFT, 'top: the hips extended, never arched past the line (hip)', z.J.hipN, -6, 6);
    t.range(LIFT, 'top: the knees bent about 90–100°', z.J.kneeN, 85, 105);
    t.span(LIFT, 'no arch in the back, every phase (spine)', S.map((s) => s.J.spine), -1, 1);
    t.range(LIFT, 'the upper back and the feet stay down (max drift: chestLow, heels)',
      Math.max(...['chestLow', 'heelN', 'heelF'].map((k) => driftOf(S, k))), 0, 0.3);
    t.range(LIFT, 'the feet flat on the mat (heel circles\' lowest point)', M.heelLift(a, fig, c), -0.4, 0.4);
    t.range(LIFT, 'squeeze at the top: held (authored pause; the tempo adds its 2 s)', pauseShare(fig, z), 0.15, 0.2);
    t.truth(LIFT, 'the lift is the tempo\'s "up"', ph.first === 'up', ph.first);
    t.truth(LIFT, 'the hips rise all the way, then come down all the way',
      monotonic(within(S, ph.s1, ph.e0).map((s) => s.P.hip[1])) &&
      monotonic(within(S, ph.e1, ph.s0 + 1).map((s) => s.P.hip[1]), -1));
  },
};

/**
 * One figure against its exercise's tips (TIPS), the rows grouped by tip (tipGroups); [] for an id this file does not
 * know.
 * @param {import('../js/figure/rig.js').PoseDef} def
 * @returns {CheckRow[]}
 */
export function tipChecks(def) {
  const tips = TIPS[def.id];
  if (!tips) return [];
  const fig = define(def);
  const { rows, range, span, truth } = rowsFor();
  tips(fig, sample(fig), { range, span, truth }, tipGroups(def.id));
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
 * Every check of one figure: the bar, its CHECKS through the shared harness, and its exercise's tips.
 * @param {import('../js/figure/rig.js').PoseDef} def
 * @returns {CheckRow[]}
 */
export function report(def) {
  return [...genericChecks(def), ...specChecks(def), ...tipChecks(def)];
}

/**
 * How long the player spends on each part of a figure's rep at a tempo (js/ui/figure.js repTimeline): the move to the
 * end pose (the tempo phase keyPhases names), the end pose (its authored pause's share plus the tempo's hold), the way
 * back and the start pose, in seconds (rounded to 0.01).
 * @param {import('../js/figure/rig.js').PoseDef} def
 * @param {{ down: number, up: number, hold?: number }} tempo
 * @returns {{ toEnd: number, atEnd: number, back: number, atStart: number }}
 */
export function tempoSeconds(def, tempo) {
  const ph = keyPhases(define(def)), fS = ph.s1 - ph.s0, fE = ph.e1 - ph.e0, k = 1 - fS - fE;
  const a = ph.first === 'up' ? tempo.up : tempo.down, b = ph.first === 'up' ? tempo.down : tempo.up;
  const hold = Number.isFinite(tempo.hold) && tempo.hold > 0 ? tempo.hold : 0, r = (v) => Math.round(v * 100) / 100;
  return { toEnd: r(k * a), atEnd: r(fE * (a + b) + hold), back: r(k * b), atStart: r(fS * (a + b)) };
}

/** The spec keys that are not phase checks (the shared harness's vocabulary). */
const SPEC_KEYS = Object.freeze(['floorY', 'ground', 'fixed', 'feetFixed', 'balance', 'spine', 'bodyLine', 'bandTaut',
  'rise', 'ranges', 'measures']);

// ── node:test (Node only; a browser page imports the checks above) ────────────────────────────────────────────────
if (globalThis.process?.versions?.node) {
  const { test } = await import('node:test');
  const { default: assert } = await import('node:assert/strict');
  const { readFileSync } = await import('node:fs');
  const failing = (rows) => rows.filter((r) => !r.ok).map((r) => `${r.group} · ${r.check}: ${r.value} not in ${r.want}`);
  /** Whether the code is a release before 2.1 (sw.js VERSION): F1's content may still be pending in this worktree. */
  const before21 = () => {
    const m = /const VERSION = '(\d+)\.(\d+)\.\d+/.exec(readFileSync(new URL('../sw.js', import.meta.url), 'utf8'));
    assert.ok(m, 'sw.js VERSION');
    return Number(m[1]) < 2 || (Number(m[1]) === 2 && Number(m[2]) < 1);
  };

  test('poses-standing: the four figures of the frozen 2.1 list, one sound deep-frozen PoseDef each, checks for each', () => {
    assert.ok(Object.isFrozen(POSES));
    assert.deepEqual(POSES.map((d) => d.id), FIGURE_IDS);
    const own = EXERCISES_2_1.filter((x) => x.file === 'js/figure/poses-standing.js').map((x) => x.fig);
    assert.deepEqual(own, FIGURE_IDS, 'the frozen list\'s H2 figures, in its order');
    for (const d of POSES) {
      assert.deepEqual(checkPoseDef(d), [], d.id);
      assert.ok(isDeepFrozen(d), `${d.id} deep-frozen`);
      assert.equal(d.view ?? 'side', 'side', `${d.id}: side view`);
    }
    assert.deepEqual(Object.keys(CHECKS), FIGURE_IDS);
    assert.deepEqual(Object.keys(TIP_GISTS), FIGURE_IDS);
    assert.deepEqual(POSES.filter((d) => keyPhases(define(d)).hold).map((d) => d.id), [], 'four moving figures, no hold');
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
    test(`${def.id}: the figure bar — format, frozen list, kit, bones, path data, view box, surface, ranges, loop, tempo`,
      () => assert.deepEqual(failing(genericChecks(def)), []));
    test(`${def.id}: CHECKS through the shared harness (checkFigure)`,
      () => assert.deepEqual(failing(specChecks(def)), []));
    const rows = tipChecks(def);
    for (const group of new Set(rows.map((r) => r.group))) {
      test(`${def.id}: ${group}`, () => assert.deepEqual(failing(rows.filter((r) => r.group === group)), []));
    }
  }
  test('bad form fails: heels down, no lean, a quick drop, a sagging plank, no jump, hands lifting, kneeling hops, a ' +
    'jump from bent knees, toes dragging, arms down, a shallow squat, a slack band, a low bridge, an arched bridge, ' +
    'a band off the knees, a bridge on its toes, no mini-band, a mini-band along the thigh', () => {
    const byId = Object.fromEntries(POSES.map((d) => [d.id, d]));
    const deep = (o) => {
      for (const v of Object.values(o)) if (v && typeof v === 'object') deep(v);
      return Object.freeze(o);
    };
    const mutant = (id, edit) => { const d = structuredClone(byId[id]); edit(d); return deep(d); };
    const setKeys = (d, at, edit) => { for (const i of at) d.keys[i][1] = edit(d.keys[i][1]); };
    const bands = (d, edit) => { d.props = d.props.map((p) => (p.type === 'band' ? { ...p, ...edit } : p)); };
    const bad = (def) => new Set(report(def).filter((r) => !r.ok).map((r) => `${r.group} · ${r.check}`));
    const [RISE, , LOWER] = tipGroups('calf-raise');
    const [DOWN, PLANK, UP] = tipGroups('burpee');
    const [BAND, HIPS] = tipGroups('banded-squat');
    const [MINI, , LIFT] = tipGroups('banded-glute-bridge');
    const MINI_ON = `${MINI} · a mini-band around the thighs: both ends on the near thigh, part-way from the knee to ` +
      'the hip (the far thigh behind it)';
    const MINI_ACROSS = `${MINI} · around the thigh: square across it, every phase (its angle to the thigh, deg; 90 ` +
      'square)';
    const cases = [
      ['the calf raise\'s heels stay down',
        mutant('calf-raise', (d) => setKeys(d, [2, 3], (k) => ({ ...k, abs: { foot: 0 } }))),
        [`${RISE} · top: the heels high off the floor (their lowest point)`, `CHECKS · top@${CR.end}: heelLift`]],
      ['the calf raise rises without leaning onto the balls of the feet',
        mutant('calf-raise', (d) => setKeys(d, [2, 3], (k) => ({ ...k, trunk: 90 }))),
        [`${RISE} · top: balanced over the balls of the feet (centre of mass ahead of the ball)`,
          `CHECKS · top@${CR.end}: comOverBall`]],
      ['the calf raise drops as fast as it rises', mutant('calf-raise', (d) => { d.keys.push([0.68, d.keys[0][1]]); }),
        [`${LOWER} · lowered about twice as slowly as the rise (ratio)`]],
      // (2.1 polish) the burpee's shoulder is pinned: a pose moves by its pin, its arms by their world directions
      ['the burpee\'s plank sags', mutant('burpee', (d) => setKeys(d, [4, 5], (k) => ({ ...k, trunk: k.trunk + 7 }))),
        [`${PLANK} · plank: one straight line from the heels to the shoulders (hip off it)`,
          `CHECKS · plank@${BP.end}: bodyLine`]],
      ['the burpee never leaves the mat', mutant('burpee', (d) => setKeys(d, [8, 9], (k) => ({ ...k,
        pin: ['sho', 1.4, 83.1], abs: { ...k.abs, foot: 0 }, ik: { leg: [1.4, 5.2] } }))),
      [`${UP} · jump up: the whole body off the mat (lowest point)`, `CHECKS · air@${BP.air}: lowest`]],
      ['the burpee\'s hands lift off the mat as the feet jump back',
        mutant('burpee', (d) => setKeys(d, [3, 6], (k) => ({ ...k, abs: { ...k.abs, uarm: -82, farm: -73 } }))),
        [`${DOWN} · the hands stay planted from the squat through the plank and back (max drift: wrist, fingers)`,
          `CHECKS · hop@${BP.hop}: palmOnSurface`]],
      ['the burpee\'s hops at the squat\'s hip height, as H2 drew them: kneeling for an instant',
        mutant('burpee', (d) => setKeys(d, [3, 6], (k) => ({ ...k, trunk: 4 }))),
        [`${DOWN} · the knees well off the mat while the hands are down, never kneeling in the hops (their lowest ` +
          'point)', `${DOWN} · mid-hop the hips pike up above the shoulders, so the knees clear the mat (hip − ` +
          'shoulder height)', `CHECKS · hop@${BP.hop}: hipsOverShoulders`]],
      ['the burpee jumping straight from the squat, as H2 drew it: the feet off the mat with the knees bent',
        mutant('burpee', (d) => { d.keys = d.keys.filter(([t]) => t !== 0.665); }),
        [`${UP} · a push-off: the legs straight with the toes still on the mat (least knee angle before the feet ` +
          'lift)', `${UP} · the feet leave the mat only at full extension: the knees nearly straight whenever they ` +
          'are off it on the way up (knee, deg)']],
      // (2.1 polish check) the polish's first hop, the feet 6 above the mat mid-hop: the toes dragged 13 along the mat
      // as they left the squat and 16 as they came back into it
      ['the burpee\'s toes dragging along the mat as the feet jump back and in',
        mutant('burpee', (d) => setKeys(d, [3, 6], (k) => ({ ...k, ik: { leg: [-20.8, 16.9] } }))),
        [`${DOWN} · and they hop: the toes slide at most a little on the mat as they leave the squat and reach the ` +
          'plank (x travel while touching)', `${UP} · and they hop: the toes slide at most a little on the mat as ` +
          'they leave the plank and reach the squat (x travel while touching)', `CHECKS · hop@${BP.hop}: toesHop`]],
      ['the band squat with the arms hanging', mutant('banded-squat', (d) => { d.base.sh = -8; d.base.el = 12; }),
        [`${BAND} · hands at the shoulders, every phase (fist to shoulder)`, 'CHECKS · all: fistToShoulder']],
      ['a shallow band squat', mutant('banded-squat', (d) => setKeys(d, [2, 3], (k) => ({ ...k, y: 33, trunk: 62 }))),
        [`${HIPS} · bottom: the hips down until the thighs are about level (deg off level)`,
          `CHECKS · bottom@${SQ.end}: thighAbs`]],
      ['a slack band in the squat', mutant('banded-squat', (d) => bands(d, { rest: 52 })),
        [`${BAND} · the band never slack (min stretch)`, 'CHECKS · band never slack (min stretch)']],
      ['the bridge barely lifts', mutant('banded-glute-bridge', (d) => setKeys(d, [2, 3], (k) => ({ ...k, trunk: 194 }))),
        [`${LIFT} · top: the hips lift 8–12`, `CHECKS · hip rises from ${BR.start} to ${BR.end}`]],
      ['the bridge arches past the line',
        mutant('banded-glute-bridge', (d) => setKeys(d, [2, 3], (k) => ({ ...k, trunk: 214 }))),
        [`${LIFT} · top: the hips extended, never arched past the line (hip)`, `CHECKS · top@${BR.end}: hipN`]],
      ['the mini-band slips to the ankles', mutant('banded-glute-bridge', (d) => bands(d, { from: 'ankleN', to: 'ankleF' })),
        [MINI_ON]],
      // (H2 check) the set-up rows of the band's tip, and a figure without its band: failing rows, never an exception
      ['the bridge on its toes', mutant('banded-glute-bridge', (d) => { d.base.abs.foot = -20; }),
        [`${MINI} · set-up: the feet flat on the mat, every phase (foot angle, deg)`,
          `${MINI} · set-up: the heels on the mat, every phase (heel circles' lowest point)`]],
      ['the bridge without its mini-band',
        mutant('banded-glute-bridge', (d) => { d.props = d.props.filter((p) => p.type !== 'band'); }),
        [MINI_ON, 'CHECKS · all: bandStretch', 'CHECKS · all: bandAcross']],
      // (2.1 polish) the mini-band as H2 drew it, knee to knee: along the thigh, a patch at the knee; and 20% up both
      // thighs, which only slides that patch up the leg
      ['the mini-band from knee to knee again',
        mutant('banded-glute-bridge', (d) => bands(d, { from: 'kneeN', to: 'kneeF', rest: 4 })),
        [MINI_ON, MINI_ACROSS, 'CHECKS · all: bandAcross']],
      ['the mini-band a fifth of the way up both thighs, along them', mutant('banded-glute-bridge', (d) => bands(d,
        { from: ['kneeN', 'hipN', 0.2], to: ['kneeF', 'hipF', 0.2], rest: 4 })),
      [MINI_ACROSS, 'CHECKS · all: bandAcross']],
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
  test('the still pair and the catalogue tile: each figure\'s start and end (no holds), at the phases checked here', () => {
    for (const d of POSES) {
      const ph = keyPhases(define(d));
      assert.equal(ph.hold, false, d.id);
      assert.equal(ph.clear, ph.end, `${d.id}: the tile shows the end pose`);
      const near = (u, v) => Math.min(Math.abs(u - v), 1 - Math.abs(u - v)) < 0.05;
      assert.ok(near(ph.start, PHASES[d.id].start) && near(ph.end, PHASES[d.id].end), `${d.id}: ${ph.start} ${ph.end}`);
    }
  });
  // F1 writes the 2.1 tips in parallel (merge order F1 → H1–H4): the rows are labelled with the app's own words, read
  // by key; a tip that says something else fails, so the figure is looked at again. Until F1's block is in, the keys
  // may be missing while the release is before 2.1 (like tests/figure.test.mjs PENDING_2_1_FIGURES); 2.1 ships strict.
  test('tips: the rows check each exercise\'s own three tips, word for word (en.js ex.<id>.cue.1–3)', (t) => {
    const pending = [];
    for (const d of POSES) {
      const tips = appTips(d.id);
      if (!tips) {
        assert.ok(before21(), `${d.id}: ${tipKeys(d.id).join(', ')} are missing at 2.1 (F1's 2.1 block of js/i18n/en.js)`);
        pending.push(d.id);
        continue;
      }
      const groups = new Set(tipChecks(d).map((r) => r.group));
      assert.ok(tipOrder(d.id), `${d.id}: the tips (${tips.join(' | ')}) no longer say what the figure was checked ` +
        `against (${TIP_GISTS[d.id].map(([w]) => w).join(' | ')}): look at the figure again, then update TIP_GISTS and TIPS`);
      for (const [n, cue] of tips.entries()) {
        assert.ok(cue.endsWith('.'), `${d.id}: ex.${d.id}.cue.${n + 1} is a sentence`);
        assert.ok(groups.has(cue.slice(0, -1)),
          `${d.id}: no rows check tip ${n + 1}, "${cue}" (rows: ${[...groups].join(' | ')})`);
      }
    }
    if (pending.length) t.diagnostic(`tips pending F1 (labelled with the research's words): ${pending.join(', ')}`);
  });
  test('the catalogue draws each figure with its own id and view once F1\'s 2.1 block is in (pending before 2.1)', (t) => {
    const pending = FIGURE_IDS.filter((id) => !exerciseOf(id));
    if (pending.length) {
      assert.ok(before21(), `missing from the catalogue at 2.1: ${pending.join(', ')}`);
      t.diagnostic(`catalogue entries pending F1: ${pending.join(', ')}`);
    }
    for (const id of FIGURE_IDS.filter((x) => exerciseOf(x))) {
      const x = exerciseOf(id);
      assert.equal(x.fig, id);
      assert.equal(x.view, 'side');
      // (H2 check) the player times each rep with the catalogue's tempo, not TEMPO: say what it does when they differ
      const own = TEMPO[id], cat = x.tempo;
      if (cat && !['down', 'up', 'hold'].every((k) => (own[k] || 0) === (cat[k] || 0))) {
        const def = POSES.find((d) => d.id === id), s = tempoSeconds(def, cat), o = tempoSeconds(def, own);
        t.diagnostic(`${id}: timed for ${JSON.stringify(own)} (TEMPO), the catalogue says ${JSON.stringify(cat)}: ` +
          `the player takes ${s.toEnd} s to the end pose and ${s.back} s back (${o.toEnd} s and ${o.back} s at TEMPO)`);
      }
    }
  });
  test('tempoSeconds: the parts of a rep add up to the tempo, as the player times them (repTimeline)', async () => {
    const { repTimeline } = await import('../js/ui/figure.js');
    const near = (u, v) => { const d = Math.abs(u - v) % 1; return Math.min(d, 1 - d) < 0.01; };
    for (const d of POSES) {
      const ph = keyPhases(define(d));
      for (const tempo of [TEMPO[d.id], { down: 2, up: 2, hold: 0 }, { down: 1, up: 1, hold: 3 }]) {
        const s = tempoSeconds(d, tempo), T = tempo.down + tempo.up + tempo.hold, tl = repTimeline(define(d), tempo);
        assert.ok(Math.abs(s.toEnd + s.atEnd + s.back + s.atStart - T) < 0.03, `${d.id} ${JSON.stringify(tempo)}`);
        assert.ok(near(tl.uAt(s.toEnd / T), ph.e0) && near(tl.uAt((s.toEnd + s.atEnd) / T), ph.e1) &&
          near(tl.uAt((s.toEnd + s.atEnd + s.back) / T), ph.s0), `${d.id} ${JSON.stringify(tempo)}: the player's`);
      }
    }
    assert.deepEqual(tempoSeconds(POSES.find((d) => d.id === 'burpee'), TEMPO.burpee),
      { toEnd: 0.85, atEnd: 0.3, back: 1.7, atStart: 0.15 }, 'the burpee at its own tempo');
  });
  test('the tips are matched by meaning: each research tip finds its own words, and a tip about something else does not',
    () => {
      for (const id of FIGURE_IDS) {
        const words = TIP_GISTS[id].map(([w]) => w);
        assert.deepEqual(matchTips(id, words), [0, 1, 2], `${id}: the research's tips in their order`);
        assert.deepEqual(matchTips(id, [words[1], words[2], words[0]]), [2, 0, 1], `${id}: reordered, still matched`);
      }
      assert.deepEqual(matchTips('calf-raise', ['Rise up onto your toes.', 'Hold the top for a moment.',
        'Lower your heels slowly.']), [0, 1, 2], 'reworded with the same meaning');
      assert.equal(matchTips('calf-raise', ['Keep your knees soft.', 'Pause at the top.', 'Lower slowly.']), null,
        'a tip about something else fails');
      assert.equal(matchTips('burpee', ['Squat down.', 'Hold a plank.']), null, 'two tips are not three');
    });
  // (as 2.0 H6's check asked of poses-front.js) js/figure/* is pure (CONTRACT_CHANGES §5.14); tests/figure.test.mjs
  // reads only the rig, the registry and the prototype's file for it, so this pack's file is read here.
  test('poses-standing.js is pure like the rest of js/figure/: no DOM, no copy, no Intl, imports only the rig', () => {
    const code = readFileSync(new URL('../js/figure/poses-standing.js', import.meta.url), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    assert.doesNotMatch(code,
      /\bdocument\b|\bwindow\b|\blocalStorage\b|requestAnimationFrame|\bfetch\(|\bt\(|Intl\.|strings\.js|i18n\//);
    assert.doesNotMatch(code, /\bimport\(/, 'no dynamic import');
    assert.deepEqual([...code.matchAll(/\bfrom\s+'([^']+)'/g)].map((m) => m[1]), ['./rig.js']);
    const words = [...code.replace(/\bfrom\s+'[^']+'/g, '').matchAll(/'([^']*)'/g)].map((m) => m[1]);
    assert.ok(words.length > 10, 'the ids, props and points are read');
    assert.deepEqual(words.filter((w) => !/^[a-z][A-Za-z0-9-]*$/.test(w)), [],
      'only ids and the names of points, props and layers: no text');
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

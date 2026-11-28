// Stretch figures' checks (2.1 H1; ARCHITECTURE §10 D37, PLAN §1.2, §8.1, §8.4): js/figure/poses-stretch.js — cat-cow,
// world's greatest stretch (the torso twist), kneeling hip flexor stretch (a hold) and hamstring stretch (a hold) —
// through the rig (js/figure/rig.js define + solve), sampled 240 times a loop, in the drawing's own geometry for the
// view box and the strap (the far limbs shifted as drawn, the far arm's shift shrinking with the twist) and the true
// geometry for contacts, angles and distances. In order:
//   bar        the frozen pose format (≤ 1 KB, deep-frozen, no copy); the frozen 2.1 list's figure id, view and twist
//              (tests/exercises-2-1.mjs); its kit drawn (a mat or the cushion, the strap); constant bones; nothing NaN;
//              IK reached; ≤ 2 KB of drawn path data a frame; every drawn point inside the view box; on its surface
//              at every phase, that surface a mat's top and all that rests on a mat over its flat top; the far side
//              shifted as a slight 3/4 view; joint ranges; a seamless loop without jumps; a 48 px thumbnail that
//              reads; a moving figure's held start and end poses (the end the key farthest from the start), its
//              authored pauses ≤ 0.2 of the loop and one slow cycle a loop; a hold is one still pose.
//   CHECKS     this pack's entries in the shared harness's vocabulary (tests/figure-checks.mjs checkFigure: floorY,
//              fixed, spine, ranges, measures and phase blocks), run here by checkFigure itself and by
//              tests/figure.test.mjs; dev/figure-lab.html shows them live.
//   tips       each figure against its exercise's three tips: the keys ex.<id>.cue.1–3, which 2.1 F1 writes from the
//              exercises research behind PLAN §8.4 (the research's words below label the rows; TIPS_OF names what
//              F1's sentence must keep saying for these rows to check it):
//     cat-cow-stretch              On all fours · Round the back up, then let the belly drop and look up · Move
//                                  with the breath
//     worlds-greatest-stretch      Long lunge, hands inside the front foot · Rotate and reach the top arm to the
//                                  ceiling · Back knee down if needed
//     kneeling-hip-flexor-stretch  Half-kneel with a cushion under the back knee · Tuck the pelvis, squeeze the back
//                                  glute · Shift forward gently
//     hamstring-stretch            Lying down, one leg up with a towel or band · Knee almost straight · Gentle pull,
//                                  never pain
//   catalogue  F1's entry of each exercise against its figure and PLAN §8.4 (fig = id, the view, reps or time, each
//              side, a hold's tempo, a slow rep, the cat-cow's even tempo, the kit drawn).
// F1 builds its 2.1 block of js/core/exercises.js and js/i18n/en.js beside this one and merges first (PLAN §1.2), so
// until its entries and tips are in, the two node tests that read them say so and skip; they lapse when sw.js VERSION
// reaches 2.1, as tests/figure.test.mjs's PENDING_2_1_FIGURES does, so 2.1 never ships without them.
// Three joint ranges are widened, each for a reason the side view cannot draw: kneeling on the tops of the feet bends
// the rig's one-piece foot about 75° (cat-cow, hip flexor stretch; as 2.0's bird dog); the world's greatest stretch's
// front hip folds to about 170° in the picture (the chest low beside the front thigh, which is out to the side and
// turned out, so the angle between thigh and trunk passes the sagittal 140°); and its top arm swings round in the
// chest's turned plane, so its side-view shoulder angle wraps past ±180° — that arm is held by its world angles in the
// tips, and the planted arm keeps the usual range.
// Pure checks (`genericChecks`, `catalogueChecks`, `specChecks`, `tipChecks`, `report` return rows, so a browser page
// can show them). Under Node the file also registers its node:test tests; tests/figure.test.mjs imports every
// tests/figure-checks-<pack>.mjs, so they run in the suite. Alone: node --test tests/figure-checks-stretch.mjs
// (`node tests/figure-checks-stretch.mjs --table` prints every row).
import { define, checkPoseDef, keyPhases, fit, frame, outline, B, util, ex } from '../js/figure/rig.js';
import { POSES } from '../js/figure/poses-stretch.js';
import { CATALOGUE } from '../js/core/exercises.js';
import { MEASURES as SHARED, RANGES, boneError, checkFigure, lineDev, lowest, pathChars } from './figure-checks.mjs';
import { EXERCISES_2_1 } from './exercises-2-1.mjs';

const { dist, wrap } = util;

/** The figure ids of this file: H1's four exercises of PLAN §8.4 (#18–#21), in its order. */
export const FIGURE_IDS = Object.freeze(['cat-cow-stretch', 'worlds-greatest-stretch', 'kneeling-hip-flexor-stretch',
  'hamstring-stretch']);
/** Samples a loop. */
export const SAMPLES = 240;
/** Phases inside the held start and end poses of the moving figures (what a rest and the still pair show). */
export const PHASES = Object.freeze({
  'cat-cow-stretch': Object.freeze({ start: 0.05, end: 0.55 }),
  'worlds-greatest-stretch': Object.freeze({ start: 0.05, end: 0.55 }),
});
/** The mat's top: the surface of every figure but the hip flexor stretch, whose front foot stands on the floor. */
export const MAT_TOP = 1.6;

/**
 * What PLAN §8.4 says of each exercise, which F1's catalogue entry follows: reps or time, each side, the kit the
 * figure draws ('mat': a mat or the hip flexor stretch's cushion; 'band': the hamstring stretch's towel or band) and,
 * for a move, how long one slow rep may take at the catalogue's tempo (s). `even`: the tempo's down and up alike —
 * the cat-cow moves with the breath, and its figure's first move neither clearly rises nor falls (the shoulders stay
 * at arm's length over the planted hands, so rig.keyPhases calls it 'up' by a hair), so the player must give both
 * halves the same time (2.1 H1 check).
 */
export const PLAN_8_4 = Object.freeze({
  'cat-cow-stretch': Object.freeze({ mode: 'reps', perSide: false, kit: Object.freeze(['mat']),
    rep: Object.freeze([4, 10]), even: true }),
  'worlds-greatest-stretch': Object.freeze({ mode: 'reps', perSide: true, kit: Object.freeze(['mat']),
    rep: Object.freeze([3, 10]) }),
  'kneeling-hip-flexor-stretch': Object.freeze({ mode: 'time', perSide: true, kit: Object.freeze(['mat']) }),
  'hamstring-stretch': Object.freeze({ mode: 'time', perSide: true, kit: Object.freeze(['mat', 'band']) }),
});

/**
 * The three tips of each exercise: the research's words (PLAN §8.4) that label the rows, and what F1's sentence
 * (ex.<id>.cue.<n>) must keep saying for the rows to check it — loose enough for a rewording ("Start on all fours.",
 * "Hands under the shoulders, knees under the hips."), so a tip that comes to mean something else fails the tips test
 * and its figure is looked at again.
 */
export const TIPS_OF = Object.freeze({
  'cat-cow-stretch': Object.freeze([
    Object.freeze({ says: 'On all fours', keeps: Object.freeze([/fours|hands and knees|(hands|knees) under/i]) }),
    Object.freeze({ says: 'Round the back up, then let the belly drop and look up',
      keeps: Object.freeze([/round|arch|curl/i, /belly|drop|sink|sag|dip/i]) }),
    Object.freeze({ says: 'Move with the breath', keeps: Object.freeze([/breath|inhale|exhale/i]) }),
  ]),
  'worlds-greatest-stretch': Object.freeze([
    Object.freeze({ says: 'Long lunge, hands inside the front foot', keeps: Object.freeze([/lunge/i, /hand|palm/i]) }),
    Object.freeze({ says: 'Rotate and reach the top arm to the ceiling',
      keeps: Object.freeze([/rotat|twist|turn|open/i, /ceiling|\bup\b|sky|overhead/i]) }),
    Object.freeze({ says: 'Back knee down if needed', keeps: Object.freeze([/knee/i]) }),
  ]),
  'kneeling-hip-flexor-stretch': Object.freeze([
    Object.freeze({ says: 'Half-kneel with a cushion under the back knee', keeps: Object.freeze([/kneel/i]) }),
    Object.freeze({ says: 'Tuck the pelvis, squeeze the back glute',
      keeps: Object.freeze([/pelvis|hips?\b|tailbone|tuck/i, /glute|bottom|buttock|squeeze/i]) }),
    Object.freeze({ says: 'Shift forward gently', keeps: Object.freeze([/forward/i]) }),
  ]),
  'hamstring-stretch': Object.freeze([
    Object.freeze({ says: 'Lying down, one leg up with a towel or band',
      keeps: Object.freeze([/\blie\b|\blying\b|on your back/i, /towel|band|strap/i]) }),
    Object.freeze({ says: 'Knee almost straight', keeps: Object.freeze([/knee/i, /straight/i]) }),
    Object.freeze({ says: 'Gentle pull, never pain', keeps: Object.freeze([/gentl|pain|eas[ey]/i]) }),
  ]),
});
/** The row group of tip n (1–3) of a figure: its number and the research's words. */
export const tipGroup = (id, n) => `tip ${n} · ${TIPS_OF[id][n - 1].says}`;

const SIDES = ['N', 'F'];
const PROP_TYPES = ['floor', 'shadow', 'mat', 'band'];
const PARTS = ['uarm', 'farm', 'hand', 'thigh', 'shin', 'foot', 'pelvis', 'chest', 'neck', 'head'];

// ── geometry ──────────────────────────────────────────────────────────────────────────────────────────────────────
const f2 = (v) => (typeof v === 'number' ? (Math.round(v * 100) / 100).toString() : String(v));
const spanOf = (vals) => Math.max(...vals) - Math.min(...vals);
const sample = (fig) => Array.from({ length: SAMPLES }, (_, i) => fig.solve(i / SAMPLES));
const within = (S, a, b) => S.filter((_, i) => i / SAMPLES >= a - 1e-9 && i / SAMPLES <= b + 1e-9);
const moveBetween = (a, b) => Math.max(...Object.keys(a.P).map((k) => dist(a.P[k], b.P[k])));
const driftOf = (S, k) => Math.max(...S.map((s) => dist(s.P[k], S[0].P[k])));
const monotonic = (vals, dir = 1) => vals.every((v, i) => i === 0 || dir * (v - vals[i - 1]) >= -1e-6);
const propsOf = (fig, type) => (fig.props || []).filter((p) => p.type === type);
const isDeepFrozen = (o) => !o || typeof o !== 'object' || (Object.isFrozen(o) && Object.values(o).every(isDeepFrozen));
const lowOf = (s, fig, re) => Math.min(...outline(s, fig).filter((c) => re.test(c[3])).map(([, y, r]) => y - r));
const gap = (s, k, r, y) => s.P[k][1] - r - y;
/** The hip flexor stretch's cushion: its mat (the thickest one). */
const cushionOf = (fig) => propsOf(fig, 'mat').sort((a, b) => b.h - a.h)[0] || null;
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
/** A body point as drawn: the far limbs shifted (rig.js farLegOff, farArmOff; the arms' shift shrinks in a twist). */
function drawn(s, fig, k) {
  const leg = fig.far || [4.5, 1.4], arm = fig.farArm || leg;
  const c = s.q.twist ? Math.cos((s.q.twist * Math.PI) / 180) : 1;
  const o = /^(sho|elbow|wrist|fist|fingers)F$/.test(k) ? [arm[0] * c, arm[1] * c] : /F$/.test(k) ? leg : [0, 0];
  return [s.P[k][0] + o[0], s.P[k][1] + o[1]];
}
/** The share of the view box the body's outline spans at phase u: [of its width, of its height]. */
function fill(fig, u) {
  const vb = fit(fig), c = outline(fig.solve(u), fig);
  const xs = c.flatMap(([x, , r]) => [x - r, x + r]), ys = c.flatMap(([, y, r]) => [y - r, y + r]);
  return [spanOf(xs) / vb[2], spanOf(ys) / vb[3]];
}
/** A strap's stretch as drawn (its length ÷ its rest), each band of the figure. */
const straps = (s, fig) => propsOf(fig, 'band').map((b) => dist(drawn(s, fig, b.from), drawn(s, fig, b.to)) / b.rest);

// ── measures (sol, fig, ctx) → number, for CHECKS and the tips ──────────────────────────────────────────────────────
/** Measures of this pack's phase checks (the shared harness reads them from each spec's `measures`). */
export const MEASURES = Object.freeze({
  // on all fours (cat-cow): the hands under the shoulders, the knees under the hips, everything on the mat
  handUnderSho: (s) => s.P.wristN[0] - s.P.sho[0],
  kneeUnderHip: (s) => s.P.kneeN[0] - s.P.hip[0],
  palmOnMat: (s, fig, c) => gap(s, 'wristN', B.rPalm, c.floorY),
  fingersOnMat: (s, fig, c) => gap(s, 'fingersN', B.rFingers, c.floorY),
  kneeOnMat: (s, fig, c) => gap(s, 'kneeN', B.rThigh[1], c.floorY),
  shinOnMat: (s, fig, c) => gap(s, 'ankleN', B.rShin[1], c.floorY),
  footOnMat: (s, fig, c) => lowOf(s, fig, /^footN$/) - c.floorY,
  // the mid-back's height over the hip–shoulder line: + rounded up (the cat), − the belly dropped (the cow)
  backRound: (s) => -lineDev(s.P.waist, s.P.hip, s.P.sho),
  headBelowSho: (s) => s.P.sho[1] - s.P.head[1],
  headAboveSho: (s) => s.P.head[1] - s.P.sho[1],
  // the lunge (world's greatest stretch): the front leg near, the back leg far, the far hand planted
  frontShin: (s) => wrap(s.A.shinN + 90), // the front shin off vertical, + with the knee ahead of the ankle
  frontHeelOn: (s, fig, c) => gap(s, 'heelCN', B.rHeel, c.floorY),
  frontToeOn: (s, fig, c) => gap(s, 'toeCN', B.rToe, c.floorY),
  backToeOn: (s, fig, c) => gap(s, 'toeCF', B.rToe, c.floorY),
  backHeelUp: (s, fig, c) => gap(s, 'heelCF', B.rHeel, c.floorY),
  backKneeGap: (s, fig, c) => gap(s, 'kneeF', B.rThigh[1], c.floorY),
  lungeLength: (s) => (s.P.ankleN[0] - s.P.ankleF[0]) / (B.thigh + B.shin), // the feet apart, in legs
  // a planted hand's wrist beside the front foot: how far outside the foot's heel-to-toe span (0 inside)
  handOffFootF: (s) => Math.max(0, s.P.heelCN[0] - B.rHeel - s.P.wristF[0], s.P.wristF[0] - s.P.tipN[0]),
  farPalmOn: (s, fig, c) => gap(s, 'wristF', B.rPalm, c.floorY),
  nearPalmOn: (s, fig, c) => gap(s, 'wristN', B.rPalm, c.floorY),
  farFingersOn: (s, fig, c) => gap(s, 'fingersF', B.rFingers, c.floorY), // flat palms: the fingers down too
  nearFingersOn: (s, fig, c) => gap(s, 'fingersN', B.rFingers, c.floorY),
  handsTogether: (s) => dist(s.P.wristN, s.P.wristF),
  chestOpen: (s) => s.P.shoN[1] - s.P.shoF[1], // the near shoulder over the far one
  armAngleN: (s) => wrap(s.A.uarmN),
  // the turning arm comes toward the viewer and rises (its drawing shrinks and grows along its own line): its hand is
  // never far ahead of its shoulder, as an arm swung forward in the picture would be (2.1 H1 check)
  handAheadOfSho: (s) => s.P.wristN[0] - s.P.shoN[0],
  handOverHead: (s) => s.P.fingersN[1] - s.P.crown[1],
  chestOverKnee: (s) => s.P.sho[1] - s.P.kneeN[1],
  // half-kneeling (hip flexor stretch): the back knee on the cushion, the front foot on the floor
  kneeOnCushion: (s, fig) => gap(s, 'kneeN', B.rThigh[1], cushionOf(fig).h),
  kneeOnTop: (s, fig) => { // the knee's distance inside the cushion's flat top (its ends are rounded)
    const c = cushionOf(fig);
    return Math.min(s.P.kneeN[0] - (c.x0 + c.h / 2), c.x1 - c.h / 2 - s.P.kneeN[0]);
  },
  backLegOnCushion: (s, fig) => lowOf(s, fig, /^(shin|foot)N$/) - cushionOf(fig).h,
  // the back shin and foot lie along it, not lifted off it or hanging past its end (2.1 H1 check)
  backShinOnCushion: (s, fig) => gap(s, 'ankleN', B.rShin[1], cushionOf(fig).h),
  backFootOnCushion: (s, fig) => lowOf(s, fig, /^footN$/) - cushionOf(fig).h,
  backToesOverCushion: (s, fig) => s.P.tipN[0] - (cushionOf(fig).x0 + cushionOf(fig).h / 2),
  frontFootFlat: (s) => wrap(s.A.footF),
  frontHeelOnFloor: (s, fig, c) => gap(s, 'heelCF', B.rHeel, c.floorY),
  frontToeOnFloor: (s, fig, c) => gap(s, 'toeCF', B.rToe, c.floorY),
  frontKneeAhead: (s) => s.P.kneeF[0] - s.P.ankleF[0],
  hipAheadOfKnee: (s) => s.P.hip[0] - s.P.kneeN[0],
  thorax: (s) => s.A.up,
  shoOverHip: (s) => s.P.sho[0] - s.P.hip[0],
  handOnHip: (s) => dist(s.P.fistN, s.P.hip),
  // lying on the back (hamstring stretch)
  headOnMat: (s, fig, c) => gap(s, 'head', B.headR, c.floorY),
  ribsOnMat: (s, fig, c) => s.P.chestLow[1] - c.floorY,
  pelvisOnMat: (s, fig, c) => s.P.butt[1] - c.floorY,
  legUpN: (s) => s.A.thighN,
  otherKneeLow: (s, fig, c) => gap(s, 'kneeF', B.rThigh[1], c.floorY), // a long leg lies on its heel, the knee just up
  otherHeelOnMat: (s, fig, c) => gap(s, 'heelCF', B.rHeel, c.floorY),
  strapStretch: (s, fig) => Math.min(...straps(s, fig)),
  strapStretchMax: (s, fig) => Math.max(...straps(s, fig)),
  fistsTogether: (s) => dist(s.P.fistN, s.P.fistF),
  footOverHip: (s) => s.P.ankleN[0] - s.P.hip[0],
});

const freezeSpec = (o) => {
  for (const v of Object.values(o)) if (v && typeof v === 'object' && v !== MEASURES) freezeSpec(v);
  return Object.freeze(o);
};
const CC = PHASES['cat-cow-stretch'], WG = PHASES['worlds-greatest-stretch'];
const KNEELING = Object.freeze({ ankle: [-80, 45] }); // the tops of the feet on the mat (as 2.0's bird dog)
// The lunge: the front hip folds past the sagittal 140° in the picture (the chest low beside the front thigh), and
// under the twist the top arm swings round in the chest's turned plane, so the side view's shoulder angle wraps past
// ±180°: that arm is held by its world angles in the tips (at the floor, toward the viewer, at the ceiling) and the
// planted arm keeps the usual shoulder range in its `all` block.
const LUNGE = Object.freeze({ hip: [-30, 172], sh: [-180, 180] });

/** Per figure, in the shared harness's vocabulary (tests/figure-checks.mjs). */
export const CHECKS = freezeSpec({
  'cat-cow-stretch': { floorY: MAT_TOP, spine: [-30, 45], ranges: KNEELING, measures: MEASURES,
    fixed: ['wristN', 'wristF', 'fingersN', 'kneeN', 'kneeF', 'ankleN', 'ankleF', 'toeCN', 'hip'],
    cat: { at: CC.start, spine: [35, 45], neck: [35, 50], backRound: [3, 9], headBelowSho: [4, 14] },
    cow: { at: CC.end, spine: [-30, -20], neck: [-45, -30], backRound: [-6, -1], headAboveSho: [6, 14] },
    all: { handUnderSho: [-2, 2], kneeUnderHip: [-0.5, 0.5], elN: [-2, 12], elF: [-2, 12], palmOnMat: [-0.4, 0.4],
      fingersOnMat: [-0.4, 0.4], kneeOnMat: [-0.4, 0.4], shinOnMat: [-0.4, 0.4], footOnMat: [-0.4, 0.4] } },
  'worlds-greatest-stretch': { floorY: MAT_TOP, spine: [-5, 5], ranges: LUNGE, measures: MEASURES,
    fixed: ['heelN', 'toeCN', 'toeCF', 'wristF', 'hip', 'kneeN', 'kneeF'],
    start: { at: WG.start, twist: [-1, 1], handsTogether: [0, 1], nearPalmOn: [-0.4, 0.4],
      nearFingersOn: [-0.4, 0.4], neck: [-5, 5], chestOverKnee: [0, 10] },
    reach: { at: WG.end, twist: [-90, -70], chestOpen: [12, 19], elN: [-2, 8], armAngleN: [80, 110],
      handOverHead: [15, 40], neck: [-30, -10] },
    all: { lungeLength: [1.3, 1.6], frontShin: [-3, 8], kneeN: [90, 115], kneeF: [0, 20], frontHeelOn: [-0.4, 0.4],
      frontToeOn: [-0.4, 0.4], backToeOn: [-0.4, 0.4], backHeelUp: [4, 15], backKneeGap: [3, 15],
      farPalmOn: [-0.4, 0.4], farFingersOn: [-0.4, 0.4], handOffFootF: [0, 0], elF: [-2, 20],
      shF: [...RANGES.side.sh], handAheadOfSho: [-10, 6] } },
  'kneeling-hip-flexor-stretch': { spine: [0, 10], ranges: KNEELING, measures: MEASURES,
    hold: { at: 0, kneeOnCushion: [-0.4, 0.4], kneeOnTop: [0, 99], backLegOnCushion: [-0.4, 0.4],
      backShinOnCushion: [-0.4, 0.4], backFootOnCushion: [-0.4, 0.4], backToesOverCushion: [0, 99],
      frontFootFlat: [-1, 1], frontHeelOnFloor: [-0.4, 0.4], frontToeOnFloor: [-0.4, 0.4], kneeF: [80, 105],
      frontKneeAhead: [0, 5], hipN: [-25, -10], hipAheadOfKnee: [3, 9], trunk: [90, 100], thorax: [85, 95],
      shoOverHip: [-3, 3], neck: [-5, 5], handOnHip: [0, 12] } },
  'hamstring-stretch': { floorY: MAT_TOP, measures: MEASURES,
    hold: { at: 0, headOnMat: [-0.4, 0.4], ribsOnMat: [-0.4, 0.4], pelvisOnMat: [-0.4, 0.4], legUpN: [75, 95],
      hipN: [75, 92], kneeN: [5, 20], kneeF: [-1, 5], otherKneeLow: [-0.4, 3], otherHeelOnMat: [-0.4, 0.4],
      strapStretch: [1, 1.04], strapStretchMax: [1, 1.04], fistsTogether: [0, 1], elN: [5, 40], ankleN: [-10, 15],
      footOverHip: [-12, 12] } },
});

// ── rows ──────────────────────────────────────────────────────────────────────────────────────────────────────────
/** @typedef {{ group: string, check: string, value: string, want: string, ok: boolean }} CheckRow */
function rowsFor() {
  /** @type {CheckRow[]} */
  const rows = [];
  const want = (lo, hi) => `[${Number(lo.toPrecision(6))}, ${Number(hi.toPrecision(6))}]`;
  const range = (group, check, v, lo, hi) => rows.push({ group, check, value: f2(v), want: want(lo, hi),
    ok: Number.isFinite(v) && v >= lo && v <= hi });
  const span = (group, check, vals, lo, hi) => {
    const a = Math.min(...vals), b = Math.max(...vals);
    rows.push({ group, check, value: `${f2(a)}..${f2(b)}`, want: want(lo, hi), ok: a >= lo && b <= hi });
  };
  const truth = (group, check, v, detail = '') => rows.push({ group, check, value: detail || String(!!v),
    want: 'true', ok: !!v });
  return { rows, range, span, truth };
}

/**
 * The bar every figure of this pack meets (PLAN §8.1): format, the frozen list, kit, size, numbers, path data, view
 * box, surface, joint ranges, the loop, a thumbnail that reads, and held start and end poses or one still pose.
 * @param {import('../js/figure/rig.js').PoseDef} def
 * @returns {CheckRow[]}
 */
export function genericChecks(def) {
  const { rows, range, span, truth } = rowsFor();
  const G = 'bar';
  const problems = checkPoseDef(def);
  truth(G, 'a sound PoseDef (rig.checkPoseDef)', problems.length === 0, problems.join('; ') || 'true');
  truth(G, 'a figure id of this pack (an exercise id of PLAN §8.4)', FIGURE_IDS.includes(def.id), def.id);
  const row = EXERCISES_2_1.find((x) => x.fig === def.id), plan = PLAN_8_4[def.id], view = def.view ?? 'side';
  truth(G, 'the frozen 2.1 list draws it here (tests/exercises-2-1.mjs: H1, poses-stretch.js)',
    row?.pkg === 'H1' && row?.file === 'js/figure/poses-stretch.js', row ? `${row.pkg} ${row.file}` : 'none');
  truth(G, 'in the frozen list\'s view', row?.view === view, `${view} (list ${row?.view})`);
  const twists = def.keys.some(([, k]) => (k.twist ?? def.base?.twist ?? 0) !== 0);
  truth(G, 'a torso twist exactly when the list says so (world\'s greatest stretch)', twists === !!row?.twist,
    `${twists} (list ${row?.twist})`);
  const kinds = (def.props || []).map((p) => p.type);
  truth(G, 'props: a floor, and only a shadow, a mat or a band', kinds.includes('floor') &&
    kinds.every((k) => PROP_TYPES.includes(k)), kinds.join(' '));
  truth(G, 'the exercise\'s kit drawn (PLAN §8.4: a mat or cushion; the towel or band as a strap)',
    !!plan && plan.kit.every((k) => kinds.includes(k)), plan?.kit.join(' ') ?? 'none');
  truth(G, 'focus names the rig\'s parts', (def.focus || []).every((p) => PARTS.includes(p.replace(/[NF]$/, ''))),
    (def.focus || []).join(' ') || 'none');
  truth(G, 'no copy in a pose (names and tips are ex.<id>.* keys)',
    ['name', 'kit', 'dose', 'cues', 'check', 'label'].every((k) => !(k in def)));
  range(G, 'pose definition, characters of JSON (≤ 1 KB raw)', JSON.stringify(def).length, 1, 1024);
  truth(G, 'deep-frozen', isDeepFrozen(def));

  const fig = define(def), S = sample(fig), ph = keyPhases(fig);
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
  const floorY = CHECKS[def.id]?.floorY ?? 0;
  span(G, 'lowest point vs the surface, every phase', S.map((s) => lowest(s, fig) - floorY), -0.4, 0.4);
  // the kit as drawn (2.1 H1 check): the surface is the mat's top, all that rests on a mat (or the cushion) lies over
  // its flat top rather than past its end, and the far side is shifted only as a slight 3/4 view
  const mats = propsOf(def, 'mat');
  truth(G, 'the surface it rests on is a mat\'s top (or the floor)', floorY === 0 || mats.some((m) => m.h === floorY),
    `surface ${floorY}, mats ${mats.map((m) => m.h).join(' ') || 'none'}`);
  let onMat = Infinity;
  for (const s of S) {
    for (const [x, y, r] of outline(s, fig)) {
      for (const m of mats) {
        const resting = y - r >= 0.4 && Math.abs(y - r - m.h) <= 0.4; // on this mat, not on the floor
        if (resting) onMat = Math.min(onMat, x - m.x0 - m.h / 2, m.x1 - m.h / 2 - x);
      }
    }
  }
  range(G, 'all that rests on a mat lies over its flat top (inside it by, least)', Number.isFinite(onMat) ? onMat : 0,
    0, 99);
  const farLeg = def.far || [4.5, 1.4], farArm = def.farArm || farLeg;
  range(G, 'the far side shifted only a little, a slight 3/4 view (far, farArm, units)',
    Math.max(Math.hypot(...farLeg), Math.hypot(...farArm)), 0, 5);
  const ranges = { ...RANGES[view], ...(CHECKS[def.id]?.ranges || {}) };
  for (const [j, [lo, hi]] of Object.entries(ranges)) {
    for (const k of ['spine', 'neck', 'twist'].includes(j) ? [j] : SIDES.map((s) => j + s)) {
      if (Object.hasOwn(S[0].J, k)) span(G, `${k} range`, S.map((s) => s.J[k]), lo, hi);
    }
  }
  range(G, 'seamless loop: u = 0 vs u → 1 (max distance)', moveBetween(fig.solve(0), fig.solve(1 - 1e-9)), 0, 1e-3);
  range(G, `no jumps: max move between samples (1/${SAMPLES} loop)`,
    Math.max(...S.map((s, i) => moveBetween(s, S[(i + 1) % SAMPLES]))), 0, 3);
  // a row's 48 px still (the clearest pose) is about a ninth of the stage's 400 px: the body fills the tile and its
  // thinnest limb stays over a pixel wide, so it still reads
  const [wide, tall] = fill(fig, ph.clear);
  range(G, 'a 48 px thumbnail reads: the body fills the tile (largest share of its width or height)',
    Math.max(wide, tall), 0.6, 1);
  range(G, 'and its thinnest limb stays over a pixel wide at 48 px (forearm, px)', (2 * B.rFarm[1] * 48) / vb[2],
    1.2, 99);

  if (plan?.mode === 'time') {
    truth(G, 'timed (PLAN §8.4): a hold, one pose (rig.keyPhases)', ph.hold && def.keys.length === 1,
      `${def.keys.length} key${def.keys.length === 1 ? '' : 's'}`);
    range(G, 'it stays still (max move over the loop)', Math.max(...S.map((s) => moveBetween(s, S[0]))), 0, 1e-9);
    return rows;
  }
  truth(G, 'counted in reps (PLAN §8.4): it moves', !ph.hold);
  const P = PHASES[def.id];
  truth(G, 'moving figures have start and end phases here (PHASES)', !!P);
  if (!P || ph.hold) return rows;
  range(G, 'the start phase lies in the held start pose (its plateau)', ((P.start - ph.s0 + 1) % 1), 0.005,
    ph.s1 - ph.s0 - 0.005);
  range(G, 'the end phase lies in the held end pose (its plateau)', P.end - ph.e0, 0.005, ph.e1 - ph.e0 - 0.005);
  range(G, 'u = 0 is in the held start pose (max move to the start phase)',
    moveBetween(fig.solve(0), fig.solve(P.start)), 0, 0.05);
  const far = fig.keys.map(([u]) => moveBetween(fig.solve(u), S[0])), endMove = moveBetween(fig.solve(P.end), S[0]);
  range(G, 'the end pose is the key farthest from the start (max other key − end)', Math.max(...far) - endMove,
    -99, 1e-6);
  range(G, 'no frame strays farther (max frame − end)', Math.max(...S.map((s) => moveBetween(s, S[0]))) - endMove,
    -99, 1e-6);
  range(G, 'the start and end poses tell apart (largest move between them)', endMove, 10, 99);
  range(G, 'authored pause at the start pose (share of the loop)', pauseShare(fig, fig.solve(P.start)), 0.04, 0.2);
  range(G, 'authored pause at the end pose (share of the loop)', pauseShare(fig, fig.solve(P.end)), 0.04, 0.2);
  // the player times a rep with the catalogue's tempo (js/ui/figure.js repTimeline); `dur` times a figure shown
  // without one (your own exercise that looks like it): one slow cycle (8–10 cat-cows in about a minute)
  range(G, 'one slow rep a loop without a tempo (dur, ms)', def.dur, 5000, 8000);
  return rows;
}

/**
 * F1's catalogue entry of the figure's exercise against the figure and PLAN §8.4 (js/core/exercises.js).
 * @param {import('../js/figure/rig.js').PoseDef} def
 * @param {readonly object[]} [catalogue]
 * @returns {CheckRow[]}
 */
export function catalogueChecks(def, catalogue = CATALOGUE) {
  const { rows, range, truth } = rowsFor();
  const G = 'catalogue', x = catalogue.find((e) => e.id === def.id) ?? null, plan = PLAN_8_4[def.id];
  truth(G, 'the exercise is in the catalogue (2.1 F1\'s block of js/core/exercises.js)', !!x, x ? x.id : 'none');
  if (!x || !plan) return rows;
  truth(G, 'drawn by this figure (fig = id)', x.fig === def.id, x.fig);
  truth(G, 'in this figure\'s view', x.view === (def.view ?? 'side'), x.view);
  truth(G, 'an exercise of 2.1', x.since === '2.1', x.since);
  const sides = plan.perSide ? 'each side (the player mirrors the second)' : 'both sides at once';
  truth(G, `counted in ${plan.mode}, ${sides} (PLAN §8.4)`, x.mode === plan.mode && x.perSide === plan.perSide,
    `${x.mode}, perSide ${x.perSide}`);
  const t = x.tempo || {}, cycle = (t.down ?? 0) + (t.up ?? 0) + (t.hold ?? 0), hold = keyPhases(define(def)).hold;
  if (hold) {
    truth(G, 'timed as a hold, as the figure holds still (tempo 0 · 0 · hold)',
      t.down === 0 && t.up === 0 && t.hold > 0, JSON.stringify(t));
  } else {
    truth(G, 'a tempo that moves (down + up > 0), as the figure does', t.down + t.up > 0, JSON.stringify(t));
    range(G, 'a slow rep at that tempo, s (down + up + hold)', cycle, plan.rep[0], plan.rep[1]);
    if (plan.even) {
      truth(G, 'with the breath: as long one way as the other (tempo down = up)', t.down === t.up, JSON.stringify(t));
    }
  }
  const kit = new Set((def.props || []).map((p) => p.type));
  const needs = [...(x.props || []), x.equip, ...(x.equipAlt || [])]
    .filter((k) => ['mat', 'towel', 'band'].includes(k));
  const drawnAs = { mat: 'mat', band: 'band', towel: def.id === 'hamstring-stretch' ? 'band' : 'mat' };
  truth(G, 'its kit drawn (a mat or cushion; a towel or band: the strap)', needs.every((k) => kit.has(drawnAs[k])),
    needs.join(' ') || 'none');
  return rows;
}

// ── the tips, figure by figure ──────────────────────────────────────────────────────────────────────────────────────
const M = MEASURES;
const TIPS = {
  'cat-cow-stretch'(fig, S, t, [FOURS, ROUND, BREATH]) {
    const a = fig.solve(CC.start), z = fig.solve(CC.end), c = { floorY: MAT_TOP };
    const every = (fn) => S.map((s) => fn(s, fig, c));
    for (const k of SIDES) {
      t.span(FOURS, `hand ${k} under the shoulder, every phase (wrist x − shoulder x)`,
        S.map((s) => s.P['wrist' + k][0] - s.P.sho[0]), -2, 2);
      t.span(FOURS, `knee ${k} under the hip, every phase (x)`, S.map((s) => s.P['knee' + k][0] - s.P.hip[0]),
        -0.5, 0.5);
      t.span(FOURS, `arm ${k} long: the elbow straight or soft, every phase`, S.map((s) => s.J['el' + k]), -2, 12);
    }
    t.span(FOURS, 'the palms flat on the mat, every phase (wrist end)', every(M.palmOnMat), -0.4, 0.4);
    t.span(FOURS, 'the palms flat on the mat, every phase (fingers)', every(M.fingersOnMat), -0.4, 0.4);
    t.span(FOURS, 'the knees on the mat, every phase', every(M.kneeOnMat), -0.4, 0.4);
    t.span(FOURS, 'the shins along the mat, every phase (ankle end)', every(M.shinOnMat), -0.4, 0.4);
    t.span(FOURS, 'the tops of the feet on the mat, every phase', every(M.footOnMat), -0.4, 0.4);
    const planted = ['wristN', 'wristF', 'fingersN', 'fingersF', 'kneeN', 'kneeF', 'toeCN', 'toeCF'];
    t.range(FOURS, 'hands and knees stay put (max drift of wrists, fingers, knees, feet)',
      Math.max(...planted.map((k) => driftOf(S, k))), 0, 1e-6);
    t.truth(ROUND, 'first the back rounds (the cat), then the belly drops (the cow)',
      a.J.spine > 20 && z.J.spine < -15, `spine ${f2(a.J.spine)} then ${f2(z.J.spine)}`);
    t.range(ROUND, 'cat: the back rounded up (spine flexion, deg)', a.J.spine, 35, 45);
    t.range(ROUND, 'cat: the mid-back highest, above the hip–shoulder line', M.backRound(a), 3, 9);
    t.range(ROUND, 'cat: the pelvis tucked under (the low back\'s angle, deg)', a.A.trunk, 28, 45);
    t.range(ROUND, 'cat: the head drops, chin to chest (neck flexion, deg)', a.J.neck, 35, 50);
    t.range(ROUND, 'cat: the head below the shoulders', M.headBelowSho(a), 4, 14);
    t.range(ROUND, 'cow: the belly dropped, the back arched (spine extension, deg)', z.J.spine, -30, -20);
    t.range(ROUND, 'cow: the mid-back below the hip–shoulder line', M.backRound(z), -6, -1);
    t.range(ROUND, 'cow: the belly lower than in the cat (mid-back drop)', a.P.waist[1] - z.P.waist[1], 6, 12);
    t.range(ROUND, 'cow: the pelvis tipped forward (the low back\'s angle, deg)', z.A.trunk, -10, 0);
    t.range(ROUND, 'cow: look up (neck extension, deg)', z.J.neck, -45, -30);
    t.range(ROUND, 'cow: the head above the shoulders', M.headAboveSho(z), 6, 14);
    t.range(BREATH, 'one slow breath a loop (dur, ms)', fig.dur, 5000, 8000);
    const rf = riseFall(S.map((s) => s.J.spine));
    t.range(BREATH, 'breathing in as long as out: to the cow and back to the cat alike (ratio)', rf.down / rf.up,
      0.95, 1.05);
    const still = S.filter((s, i) => moveBetween(s, S[(i + 1) % SAMPLES]) < 1e-6).length / SAMPLES;
    t.range(BREATH, 'flowing: still only briefly at the cat and the cow (share of the loop)', still, 0.1, 0.25);
    const steps = S.map((s, i) => [S[(i + 1) % SAMPLES].J.spine - s.J.spine, S[(i + 1) % SAMPLES].J.neck - s.J.neck]);
    t.truth(BREATH, 'the head moves with the spine, never against it (every step)',
      steps.every(([ds, dn]) => Math.abs(ds) < 1e-3 || Math.abs(dn) < 1e-3 || ds * dn > 0));
    t.range(BREATH, 'smooth: no sudden bend (largest spine step per 1/240 loop, deg)',
      Math.max(...steps.map(([ds]) => Math.abs(ds))), 0, 1.5);
  },
  'worlds-greatest-stretch'(fig, S, t, [LUNGE, REACH, KNEE]) {
    const a = fig.solve(WG.start), z = fig.solve(WG.end), c = { floorY: MAT_TOP }, ph = keyPhases(fig);
    t.range(LUNGE, 'a long lunge: the feet apart (ankle to ankle, in leg lengths)', M.lungeLength(a), 1.3, 1.6);
    t.range(LUNGE, 'the front shin upright, the knee over the ankle (off vertical, deg)', M.frontShin(a), -3, 8);
    t.range(LUNGE, 'the front knee bent about 90–110° (knee)', a.J.kneeN, 90, 115);
    t.range(LUNGE, 'the front foot flat: the heel on the mat', M.frontHeelOn(a, fig, c), -0.4, 0.4);
    t.range(LUNGE, 'the front foot flat: the toes on the mat', M.frontToeOn(a, fig, c), -0.4, 0.4);
    t.range(LUNGE, 'the back leg long (knee)', a.J.kneeF, 0, 20);
    t.range(LUNGE, 'the back hip open (extension, deg)', a.J.hipF, -20, 0);
    t.range(LUNGE, 'on the ball of the back foot: the toes on the mat', M.backToeOn(a, fig, c), -0.4, 0.4);
    t.range(LUNGE, 'on the ball of the back foot: the heel up', M.backHeelUp(a, fig, c), 4, 15);
    t.range(LUNGE, 'the lunge stays put: feet, hips and knees (max drift)',
      Math.max(...['heelN', 'toeCN', 'heelF', 'toeCF', 'hip', 'kneeN', 'kneeF'].map((k) => driftOf(S, k))), 0, 1e-6);
    t.range(LUNGE, 'start: the near palm on the mat', M.nearPalmOn(a, fig, c), -0.4, 0.4);
    t.range(LUNGE, 'start: the far palm on the mat', M.farPalmOn(a, fig, c), -0.4, 0.4);
    t.range(LUNGE, 'start: the near palm flat (its fingers on the mat too)', M.nearFingersOn(a, fig, c), -0.4, 0.4);
    t.range(LUNGE, 'start: both hands together (wrists apart)', M.handsTogether(a), 0, 1);
    t.range(LUNGE, 'start: the hands beside the front foot, between its heel and its toes (outside it by)',
      M.handOffFootF(a), 0, 0);
    t.truth(LUNGE, 'start: the hands inside the front foot: the near arm drawn behind the near leg',
      fig.order.indexOf('nearArm') < fig.order.indexOf('nearLeg'), fig.order.join(' '));
    t.range(LUNGE, 'start: the chest low, beside the front knee (shoulders above the knee by)', M.chestOverKnee(a),
      0, 10);
    t.range(LUNGE, 'start: the back long and flat (spine)', a.J.spine, -5, 5);
    t.range(LUNGE, 'start: the head in line with the back (neck)', a.J.neck, -5, 5);
    t.range(REACH, 'start: square to the floor, no twist (deg)', a.J.twist, -1, 1);
    t.range(REACH, 'start: the top arm reaches down to the mat (world angle, deg)', M.armAngleN(a), -95, -75);
    t.range(REACH, 'end: the chest turned open to the side (twist, deg)', z.J.twist, -90, -70);
    t.range(REACH, 'end: the top shoulder stacked over the bottom one (rise)', M.chestOpen(z), 12, 19);
    t.range(REACH, 'end: the top arm straight (elbow)', z.J.elN, -2, 8);
    t.range(REACH, 'end: the top arm points at the ceiling (world angle, deg)', M.armAngleN(z), 80, 110);
    t.range(REACH, 'end: the hand high over the head (fingers above the crown)', M.handOverHead(z), 15, 40);
    t.range(REACH, 'end: the eyes follow the hand, the head turns up (neck extension, deg)', z.J.neck, -30, -10);
    t.range(REACH, 'the other hand stays planted inside the front foot (max drift)', driftOf(S, 'wristF'), 0, 1e-6);
    t.span(REACH, 'the planted palm stays flat, its fingers on the mat, every phase',
      S.map((s) => M.farFingersOn(s, fig, c)), -0.4, 0.4);
    t.span(REACH, 'the planted arm stays long, the elbow soft at most, every phase (elbow)', S.map((s) => s.J.elF),
      -2, 20);
    t.truth(REACH, 'the chest turns open all the way out, and back all the way', monotonic(within(S, ph.s1, ph.e0)
      .map((s) => s.J.twist), -1) && monotonic(within(S, ph.e1, 1).map((s) => s.J.twist)));
    t.truth(REACH, 'the reach is the tempo\'s "up" (the hand rises)', ph.first === 'up', ph.first);
    t.range(REACH, 'mid-turn the arm swings out toward the viewer, the side the chest opens to (largest tilt, deg)',
      Math.max(...S.map((s) => s.J.shFwdN)), 60, 89);
    t.range(REACH, 'it turns toward the viewer, never swinging out in front (hand ahead of the shoulder, every phase)',
      Math.max(...S.map((s) => M.handAheadOfSho(s))), 0, 6);
    t.span(KNEE, 'the back knee off the mat, every phase (gap)', S.map((s) => M.backKneeGap(s, fig, c)), 3, 15);
    t.range(KNEE, 'low enough to set down: the back knee under the hip (drop)', a.P.hip[1] - a.P.kneeF[1], 4, 14);
    t.range(KNEE, 'the back toes the only support behind (heel up, every phase)',
      Math.min(...S.map((s) => M.backHeelUp(s, fig, c))), 4, 15);
  },
  'kneeling-hip-flexor-stretch'(fig, S, t, [KNEEL, TUCK, SHIFT]) {
    const s = S[0], cu = cushionOf(fig), c = { floorY: 0 };
    t.range('hold', 'a hold: the pose stays still (max move)', Math.max(...S.map((x) => moveBetween(x, s))), 0, 1e-9);
    t.truth(KNEEL, 'a cushion under the back knee (a pad thicker than a mat, under the back leg only)',
      !!cu && cu.h >= 3 && cu.x1 < s.P.ankleF[0] - 6, cu ? `h ${cu.h}, x ${cu.x0}..${cu.x1}` : 'none');
    if (!cu) return;
    t.range(KNEEL, 'the back knee on the cushion (gap)', M.kneeOnCushion(s, fig), -0.4, 0.4);
    t.range(KNEEL, 'on its flat top, not its rounded end (inside it by)', M.kneeOnTop(s, fig), 0, 99);
    t.range(KNEEL, 'the back shin and the top of the foot resting on it, never through it (lowest point)',
      M.backLegOnCushion(s, fig), -0.4, 0.4);
    t.range(KNEEL, 'the back shin along the cushion (ankle end)', M.backShinOnCushion(s, fig), -0.4, 0.4);
    t.range(KNEEL, 'the top of the back foot on the cushion', M.backFootOnCushion(s, fig), -0.4, 0.4);
    t.range(KNEEL, 'the back toes over its flat top, not past its end (inside it by)', M.backToesOverCushion(s, fig),
      0, 99);
    t.range(KNEEL, 'the front foot flat (foot angle)', M.frontFootFlat(s), -1, 1);
    t.range(KNEEL, 'the front heel on the floor', M.frontHeelOnFloor(s, fig, c), -0.4, 0.4);
    t.range(KNEEL, 'the front toes on the floor', M.frontToeOnFloor(s, fig, c), -0.4, 0.4);
    t.range(KNEEL, 'the front knee at about 90° (knee)', s.J.kneeF, 80, 105);
    t.range(KNEEL, 'the front thigh about level (world angle, deg)', wrap(s.A.thighF), -15, 5);
    t.range(TUCK, 'the pelvis tucked: tilted back, not tipped forward (the low back\'s angle, deg)', s.A.trunk,
      90, 100);
    t.range(TUCK, 'no arch in the low back (spine)', s.J.spine, 0, 10);
    t.range(TUCK, 'the chest upright over the pelvis (thorax angle, deg)', M.thorax(s), 85, 95);
    t.range(TUCK, 'the shoulders over the hips (x)', M.shoOverHip(s), -3, 3);
    t.range(TUCK, 'the back glute squeezed: the back hip open past straight (extension, deg)', s.J.hipN, -25, -10);
    t.range(TUCK, 'the head level, the neck long (neck)', s.J.neck, -5, 5);
    t.range(TUCK, 'the hands on the hips (fist to the hip joint)', M.handOnHip(s), 0, 12);
    t.range(SHIFT, 'the hips shifted ahead of the back knee (x)', M.hipAheadOfKnee(s), 3, 9);
    t.range(SHIFT, 'gently: the front knee only just past the ankle (x)', M.frontKneeAhead(s), 0, 5);
    t.range(SHIFT, 'gently: the back hip short of its end (extension, deg)', -s.J.hipN, 10, 25);
  },
  'hamstring-stretch'(fig, S, t, [LIE, KNEE, GENTLE]) {
    const s = S[0], c = { floorY: MAT_TOP }, bands = propsOf(fig, 'band');
    t.range('hold', 'a hold: the pose stays still (max move)', Math.max(...S.map((x) => moveBetween(x, s))), 0, 1e-9);
    t.range(LIE, 'lying on the back: the head resting on the mat', M.headOnMat(s, fig, c), -0.4, 0.4);
    t.range(LIE, 'the upper back on the mat (rib cage)', M.ribsOnMat(s, fig, c), -0.4, 0.4);
    t.range(LIE, 'the pelvis on the mat', M.pelvisOnMat(s, fig, c), -0.4, 0.4);
    t.range(LIE, 'one leg up (thigh, world angle, deg)', M.legUpN(s), 75, 95);
    t.range(LIE, 'the other leg long on the mat: the heel down', M.otherHeelOnMat(s, fig, c), -0.4, 0.4);
    t.range(LIE, 'the other leg long on the mat: the knee just above it', M.otherKneeLow(s, fig, c), -0.4, 3);
    t.range(LIE, 'the other knee straight, never bent back', s.J.kneeF, -1, 5);
    t.truth(LIE, 'a strap round the raised foot: one band from each hand to the ball of that foot',
      bands.length === 2 && ['fistN', 'fistF'].every((k) => bands.some((b) => b.from === k && b.to === 'ballN')),
      bands.map((b) => `${b.from}→${b.to}`).join(' ') || 'none');
    if (bands.length !== 2) return;
    t.range(LIE, 'held taut: no slack (least stretch)', M.strapStretch(s, fig), 1, 1.04);
    t.range(LIE, 'both hands together on it (fists apart)', M.fistsTogether(s), 0, 1);
    t.range(LIE, 'the strap over the sole: the foot flexed (ankle, deg)', s.J.ankleN, -10, 15);
    t.range(LIE, 'the hands below the foot, holding the strap low (fist under the ball of the foot by)',
      s.P.ballN[1] - s.P.fistN[1], 15, 45);
    t.range(KNEE, 'the knee almost straight (knee, deg)', s.J.kneeN, 5, 20);
    t.range(KNEE, 'the leg up over the hip, not out to the feet (ankle x − hip x)', M.footOverHip(s), -12, 12);
    t.range(GENTLE, 'gentle: the hip bends to about 90°, never pulled past (hip, deg)', s.J.hipN, 75, 92);
    t.range(GENTLE, 'gentle: the elbows soft, the arms not hauling (elbow, deg)', s.J.elN, 5, 40);
    t.range(GENTLE, 'gentle: a towel only taut, not stretched (largest stretch)', M.strapStretchMax(s, fig), 1, 1.04);
    t.range(GENTLE, 'relaxed: the head down, the neck easy (neck, deg)', s.J.neck, -20, 20);
    t.range(GENTLE, 'relaxed: the shoulders down on the mat (shoulder height)', s.P.sho[1] - MAT_TOP, 4, 9);
  },
};

/**
 * One figure against its exercise's tips (TIPS), its rows grouped by tip; [] for an id this file does not know.
 * @param {import('../js/figure/rig.js').PoseDef} def
 * @returns {CheckRow[]}
 */
export function tipChecks(def) {
  const tips = TIPS[def.id];
  if (!tips) return [];
  const fig = define(def);
  const { rows, range, span, truth } = rowsFor();
  tips(fig, sample(fig), { range, span, truth }, [1, 2, 3].map((n) => tipGroup(def.id, n)));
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
  return checkFigure(define(def), spec).map((r) => ({ group: 'CHECKS', check: r.name, value: f2(r.value),
    want: r.want, ok: r.ok }));
}

/**
 * Every check of one figure that needs nothing of F1's: the bar, its CHECKS through the shared harness, and its
 * exercise's tips (catalogueChecks reads F1's entries).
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
  const { readFileSync } = await import('node:fs');
  const { STRINGS } = await import('../js/ui/strings.js');
  const failing = (rows) => rows.filter((r) => !r.ok)
    .map((r) => `${r.group} · ${r.check}: ${r.value} not in ${r.want}`);
  // F1's entries and tips are pending only before 2.1 ships (sw.js VERSION, which equals APP_VERSION)
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  const version = /const VERSION = '(\d+)\.(\d+)\.\d+/.exec(sw);
  const before21 = !!version && (Number(version[1]) < 2 || (Number(version[1]) === 2 && Number(version[2]) < 1));
  const cueKeys = FIGURE_IDS.flatMap((id) => [1, 2, 3].map((n) => `ex.${id}.cue.${n}`));
  const F1_ENTRIES = FIGURE_IDS.every((id) => CATALOGUE.some((x) => x.id === id));
  const F1_TIPS = cueKeys.every((k) => typeof STRINGS[k] === 'string');
  const PENDING = 'until 2.1 F1 is merged (its 2.1 block of js/core/exercises.js and js/i18n/en.js); lapses at 2.1';

  test('poses-stretch: the four figures of PLAN §8.4 (H1), one sound deep-frozen PoseDef each, checks for each', () => {
    assert.ok(Object.isFrozen(POSES));
    assert.deepEqual(POSES.map((d) => d.id), FIGURE_IDS);
    for (const d of POSES) {
      assert.deepEqual(checkPoseDef(d), [], d.id);
      assert.ok(isDeepFrozen(d), `${d.id} deep-frozen`);
      assert.equal(d.view ?? 'side', 'side', `${d.id}: a side view`);
    }
    assert.deepEqual(Object.keys(CHECKS), FIGURE_IDS);
    assert.deepEqual(Object.keys(TIPS), FIGURE_IDS);
    assert.deepEqual(POSES.filter((d) => keyPhases(define(d)).hold).map((d) => d.id),
      ['kneeling-hip-flexor-stretch', 'hamstring-stretch'], 'the two timed stretches hold still');
    assert.deepEqual(FIGURE_IDS, EXERCISES_2_1.filter((x) => x.pkg === 'H1').map((x) => x.fig),
      'the frozen list\'s H1 rows');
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
          assert.ok(spec.measures?.[m] || SHARED[m] || m in s.J || /^[xy]\.\w+$/.test(m),
            `${id}.${k}.${m}: a measure or a joint`);
        }
      }
    }
  });
  for (const def of POSES) {
    test(`${def.id}: the figure bar — format, frozen list, kit, bones, path data, view box, surface, ranges, loop`,
      () => assert.deepEqual(failing(genericChecks(def)), []));
    test(`${def.id}: CHECKS through the shared harness (checkFigure)`,
      () => assert.deepEqual(failing(specChecks(def)), []));
    const rows = tipChecks(def);
    for (const group of new Set(rows.map((r) => r.group))) {
      test(`${def.id}: ${group}`, () => assert.deepEqual(failing(rows.filter((r) => r.group === group)), []));
    }
  }
  test('the catalogue (2.1 F1): each exercise drawn by its figure, in its view, counted and timed as PLAN §8.4 says',
    { skip: !F1_ENTRIES && before21 ? `F1's catalogue entries are pending ${PENDING}` : false }, () => {
      for (const def of POSES) assert.deepEqual(failing(catalogueChecks(def)), [], def.id);
    });
  test('tips: the rows check each exercise\'s own three tips (en.js ex.<id>.cue.1–3, F1\'s words)',
    { skip: !F1_TIPS && before21 ? `F1's tips are pending ${PENDING}` : false }, () => {
      for (const d of POSES) {
        const groups = new Set(tipChecks(d).map((r) => r.group));
        for (const n of [1, 2, 3]) {
          const key = `ex.${d.id}.cue.${n}`, cue = STRINGS[key];
          assert.ok(typeof cue === 'string' && cue.endsWith('.'), `${key} is a sentence`);
          for (const re of TIPS_OF[d.id][n - 1].keeps) {
            assert.match(cue, re, `${key} "${cue}" no longer says what the rows of "${tipGroup(d.id, n)}" check`);
          }
          assert.ok(groups.has(tipGroup(d.id, n)), `${d.id}: rows check tip ${n}`);
        }
      }
    });
  test('bad form fails: each figure\'s mutants trip the rows meant for them', () => {
    const byId = Object.fromEntries(POSES.map((d) => [d.id, d]));
    const deep = (o) => {
      for (const v of Object.values(o)) if (v && typeof v === 'object') deep(v);
      return Object.freeze(o);
    };
    const mutant = (id, edit) => { const d = structuredClone(byId[id]); edit(d); return deep(d); };
    const at = (d, idx, patch) => { for (const i of idx) d.keys[i][1] = { ...d.keys[i][1], ...patch }; };
    const absOf = (d, patch) => { d.keys[0][1] = { ...d.keys[0][1], abs: { ...d.keys[0][1].abs, ...patch } }; };
    const matOf = (d, patch) => { d.props = d.props.map((p) => (p.type === 'mat' ? { ...p, ...patch } : p)); };
    const bad = (def) => new Set([...report(def), ...catalogueChecks(def)].filter((r) => !r.ok)
      .map((r) => `${r.group} · ${r.check}`));
    const [CC1, CC2, CC3] = [1, 2, 3].map((n) => tipGroup('cat-cow-stretch', n));
    const [WG1, WG2, WG3] = [1, 2, 3].map((n) => tipGroup('worlds-greatest-stretch', n));
    const [HF1, HF2, HF3] = [1, 2, 3].map((n) => tipGroup('kneeling-hip-flexor-stretch', n));
    const [HS1, HS2, HS3] = [1, 2, 3].map((n) => tipGroup('hamstring-stretch', n));
    const cases = [
      ['the cat with a flat back', mutant('cat-cow-stretch', (d) => at(d, [0, 1], { trunk: 12.27, spine: 0 })),
        [`${CC2} · cat: the back rounded up (spine flexion, deg)`, 'CHECKS · cat@0.05: spine']],
      ['the cow looking down', mutant('cat-cow-stretch', (d) => at(d, [3, 4], { neck: 10 })),
        [`${CC2} · cow: look up (neck extension, deg)`, `${CC2} · cow: the head above the shoulders`]],
      ['cat-cow with the hands out in front', mutant('cat-cow-stretch', (d) => { d.base.ik.arm = [38, 4.25]; }),
        [`${CC1} · hand N under the shoulder, every phase (wrist x − shoulder x)`, 'CHECKS · all: handUnderSho']],
      ['cat-cow rushed', mutant('cat-cow-stretch', (d) => { d.dur = 1500; }),
        [`${CC3} · one slow breath a loop (dur, ms)`, 'bar · one slow rep a loop without a tempo (dur, ms)']],
      ['cat-cow breathing in faster than out', mutant('cat-cow-stretch', (d) => {
        [[2, 0.2], [3, 0.3], [4, 0.4], [5, 0.7]].forEach(([i, u]) => { d.keys[i][0] = u; });
      }), [`${CC3} · breathing in as long as out: to the cow and back to the cat alike (ratio)`]],
      ['the stretch without its twist',
        mutant('worlds-greatest-stretch', (d) => at(d, [2, 3, 4, 5, 6, 7], { twist: 0 })),
        [`${WG2} · end: the chest turned open to the side (twist, deg)`, 'CHECKS · reach@0.55: twist',
          'bar · a torso twist exactly when the list says so (world\'s greatest stretch)']],
      ['the top arm out in front, not to the ceiling', mutant('worlds-greatest-stretch',
        (d) => at(d, [4, 5], { abs: { uarmN: 10, farmN: 10, handN: 10 } })),
      [`${WG2} · end: the top arm points at the ceiling (world angle, deg)`, 'CHECKS · reach@0.55: armAngleN']],
      // 2.1 H1 check: the arm that swung forward in the picture and across the face on its way up
      ['the top arm swinging out in front on its way up', mutant('worlds-greatest-stretch',
        (d) => at(d, [2, 7], { abs: { uarmN: 0, farmN: 0, handN: 0 }, fwd: { shN: 45 } })),
      [`${WG2} · it turns toward the viewer, never swinging out in front (hand ahead of the shoulder, every phase)`]],
      ['a short lunge', mutant('worlds-greatest-stretch', (d) => { d.base.ik.legF = [-30, 11.9]; }),
        [`${WG1} · a long lunge: the feet apart (ankle to ankle, in leg lengths)`, 'CHECKS · all: lungeLength']],
      ['the hands planted ahead of the front foot', mutant('worlds-greatest-stretch',
        (d) => { d.base.ik.armF = [42, 4.25]; }),
      [`${WG1} · start: the hands beside the front foot, between its heel and its toes (outside it by)`]],
      ['the hands drawn in front of the front shin', mutant('worlds-greatest-stretch', (d) => { delete d.order; }),
        [`${WG1} · start: the hands inside the front foot: the near arm drawn behind the near leg`]],
      ['the back knee through the mat', mutant('worlds-greatest-stretch', (d) => { d.base.ik.legF = [-44, 2]; }),
        [`${WG3} · the back knee off the mat, every phase (gap)`, 'bar · lowest point vs the surface, every phase']],
      ['the hip flexor stretch leaning forward', mutant('kneeling-hip-flexor-stretch',
        (d) => at(d, [0], { trunk: 70, spine: 0 })),
      [`${HF2} · the chest upright over the pelvis (thorax angle, deg)`, 'CHECKS · hold@0: thorax']],
      ['the hip flexor stretch with an arched low back', mutant('kneeling-hip-flexor-stretch',
        (d) => at(d, [0], { trunk: 84, spine: -6 })),
      [`${HF2} · the pelvis tucked: tilted back, not tipped forward (the low back's angle, deg)`,
        `${HF2} · no arch in the low back (spine)`]],
      ['the back thigh in front of the hip (no stretch)', mutant('kneeling-hip-flexor-stretch',
        (d) => absOf(d, { thighN: -80 })),
      [`${HF2} · the back glute squeezed: the back hip open past straight (extension, deg)`,
        `${HF3} · the hips shifted ahead of the back knee (x)`]],
      ['the hips thrown far forward', mutant('kneeling-hip-flexor-stretch', (d) => absOf(d, { thighN: -128 })),
        [`${HF3} · gently: the back hip short of its end (extension, deg)`, 'CHECKS · hold@0: hipAheadOfKnee']],
      ['the back knee off its cushion', mutant('kneeling-hip-flexor-stretch', (d) => {
        const k = d.keys[0][1];
        d.keys[0][1] = { ...k, pin: ['kneeN', k.pin[1], k.pin[2] + 4] };
      }), [`${HF1} · the back knee on the cushion (gap)`, 'CHECKS · hold@0: kneeOnCushion']],
      ['the hamstring stretch with a bent knee', mutant('hamstring-stretch', (d) => at(d, [0], { kneeN: 60 })),
        [`${HS2} · the knee almost straight (knee, deg)`, 'CHECKS · hold@0: kneeN']],
      ['the leg hauled past vertical', mutant('hamstring-stretch', (d) => at(d, [0], { hipN: 125 })),
        [`${HS3} · gentle: the hip bends to about 90°, never pulled past (hip, deg)`, 'CHECKS · hold@0: hipN']],
      ['the head lifted off the mat', mutant('hamstring-stretch', (d) => {
        const k = { ...d.keys[0][1], neck: 35 };
        delete k.headRest;
        d.keys[0][1] = k;
      }), [`${HS1} · lying on the back: the head resting on the mat`,
        `${HS3} · relaxed: the head down, the neck easy (neck, deg)`]],
      ['a slack strap', mutant('hamstring-stretch', (d) => {
        d.props = d.props.map((p) => (p.type === 'band' ? { ...p, rest: p.rest * 1.3 } : p));
      }), [`${HS1} · held taut: no slack (least stretch)`, 'CHECKS · hold@0: strapStretch']],
      ['no strap at all', mutant('hamstring-stretch', (d) => { d.props = d.props.filter((p) => p.type !== 'band'); }),
        [`${HS1} · a strap round the raised foot: one band from each hand to the ball of that foot`,
          'bar · the exercise\'s kit drawn (PLAN §8.4: a mat or cushion; the towel or band as a strap)']],
      // 2.1 H1 check: the kit as drawn, the far side's shift, flat palms, the back leg along its cushion
      ['a mat thicker than the surface the figure kneels on', mutant('cat-cow-stretch', (d) => { matOf(d, { h: 4 }); }),
        ['bar · the surface it rests on is a mat\'s top (or the floor)']],
      ['the mat ending under the hands', mutant('cat-cow-stretch', (d) => { matOf(d, { x1: 30 }); }),
        ['bar · all that rests on a mat lies over its flat top (inside it by, least)']],
      ['the far arm drawn off the body', mutant('worlds-greatest-stretch', (d) => { d.farArm = [12, 1]; }),
        ['bar · the far side shifted only a little, a slight 3/4 view (far, farArm, units)']],
      ['the planted fingers lifted off the mat', mutant('worlds-greatest-stretch', (d) => { d.base.abs.handF = 10; }),
        [`${WG2} · the planted palm stays flat, its fingers on the mat, every phase`, 'CHECKS · all: farFingersOn']],
      ['the back foot lifted off its cushion', mutant('kneeling-hip-flexor-stretch', (d) => absOf(d, { shinN: 173.1 })),
        [`${HF1} · the back shin along the cushion (ankle end)`, 'CHECKS · hold@0: backShinOnCushion']],
      ['a cushion too short for the back foot',
        mutant('kneeling-hip-flexor-stretch', (d) => { matOf(d, { x0: -26 }); }),
        [`${HF1} · the back toes over its flat top, not past its end (inside it by)`,
          'bar · all that rests on a mat lies over its flat top (inside it by, least)']],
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
      const ph = keyPhases(define(d)), P = PHASES[d.id];
      if (ph.hold) assert.deepEqual([ph.start, ph.end, ph.clear], [0, 0, 0], d.id);
      else assert.ok(Math.abs(ph.start - P.start) < 0.02 && Math.abs(ph.end - P.end) < 0.02, d.id);
    }
  });
  test('the pending checks are honest: F1\'s entries and tips are all in or all pending, and never after 2.1', () => {
    if (!before21) assert.ok(F1_ENTRIES && F1_TIPS, '2.1 ships with F1\'s entries and tips');
    const some = FIGURE_IDS.some((id) => CATALOGUE.some((x) => x.id === id));
    assert.equal(some, F1_ENTRIES, 'either every stretch is in the catalogue or none is');
    const tips = cueKeys.some((k) => typeof STRINGS[k] === 'string');
    assert.equal(tips, F1_TIPS, 'either every tip of the four is in en.js or none is');
    // the catalogue checks bite on a stand-in entry, so the skipped test is a real one once F1 is in
    const stand = (id, patch = {}) => ({ id, fig: id, view: 'side', since: '2.1', props: ['mat'], equip: 'none',
      equipAlt: [], perSide: PLAN_8_4[id].perSide, ...(PLAN_8_4[id].mode === 'time'
        ? { mode: 'time', tempo: { down: 0, up: 0, hold: 3 } } : { mode: 'reps', tempo: { down: 3, up: 3, hold: 0 } }),
      ...patch });
    for (const d of POSES) {
      assert.deepEqual(failing(catalogueChecks(d, [stand(d.id)])), [], `${d.id}: a sound stand-in passes`);
    }
    const byId = Object.fromEntries(POSES.map((d) => [d.id, d]));
    const fails = (id, patch) => failing(catalogueChecks(byId[id], [stand(id, patch)])).length > 0;
    assert.ok(fails('cat-cow-stretch', { tempo: { down: 0.5, up: 0.5, hold: 0 } }), 'a rushed cat-cow');
    assert.ok(fails('cat-cow-stretch', { tempo: { down: 2, up: 4, hold: 0 } }), 'a cat-cow faster one way');
    assert.ok(fails('hamstring-stretch', { mode: 'reps', tempo: { down: 2, up: 1, hold: 0 } }),
      'a hold counted in reps');
    assert.ok(fails('worlds-greatest-stretch', { perSide: false }), 'a one-sided move not mirrored');
    assert.ok(fails('kneeling-hip-flexor-stretch', { view: 'front' }), 'another view');
    assert.ok(fails('hamstring-stretch', { fig: 'glute-bridge' }), 'another figure');
    assert.equal(fails('hamstring-stretch', { props: ['mat', 'towel'] }), false, 'a towel is the strap');
    assert.equal(fails('kneeling-hip-flexor-stretch', { props: ['mat', 'towel'] }), false, 'a towel is the cushion');
    assert.equal(failing(catalogueChecks(byId['cat-cow-stretch'], [])).length, 1, 'a missing entry is one failing row');
  });
  test('TIPS_OF bites: the research\'s words and a rewording keep what the rows check, another tip does not', () => {
    const keeps = (id, n, text) => TIPS_OF[id][n - 1].keeps.every((re) => re.test(text));
    for (const id of FIGURE_IDS) {
      for (const n of [1, 2, 3]) assert.ok(keeps(id, n, `${TIPS_OF[id][n - 1].says}.`), `${id} ${n}`);
    }
    const reworded = [['cat-cow-stretch', 1, 'Hands under the shoulders, knees under the hips.'],
      ['cat-cow-stretch', 2, 'Round your back up, then let your belly drop and look up.'],
      ['cat-cow-stretch', 3, 'Breathe out as you round, in as you look up.'],
      ['worlds-greatest-stretch', 1, 'Step into a long lunge, both hands inside the front foot.'],
      ['worlds-greatest-stretch', 2, 'Turn and reach your top arm up to the ceiling.'],
      ['worlds-greatest-stretch', 3, 'Lower the back knee to the floor if you need to.'],
      ['kneeling-hip-flexor-stretch', 1, 'Kneel on one knee, a cushion under it.'],
      ['kneeling-hip-flexor-stretch', 2, 'Tuck your hips under and squeeze your back glute.'],
      ['kneeling-hip-flexor-stretch', 3, 'Shift your weight forward gently.'],
      ['hamstring-stretch', 1, 'Lie on your back with a towel round one foot.'],
      ['hamstring-stretch', 2, 'Keep the knee almost straight.'],
      ['hamstring-stretch', 3, 'Pull gently: a stretch, never pain.']];
    for (const [id, n, text] of reworded) assert.ok(keeps(id, n, text), `${id} ${n}: "${text}"`);
    for (const id of FIGURE_IDS) {
      for (const n of [1, 2, 3]) {
        for (const m of [1, 2, 3].filter((x) => x !== n)) {
          const other = TIPS_OF[id][m - 1].says;
          assert.ok(!keeps(id, n, other), `${id}: tip ${m} ("${other}") passes for tip ${n}: the patterns blur them`);
        }
      }
    }
  });
  // js/figure/* is pure (CONTRACT_CHANGES §5.14); tests/figure.test.mjs reads every pose file for it too
  test('poses-stretch.js is pure like the rest of js/figure/: no DOM, no copy, no Intl, imports only the rig', () => {
    const code = readFileSync(new URL('../js/figure/poses-stretch.js', import.meta.url), 'utf8')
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
      for (const r of [...report(def), ...catalogueChecks(def)]) {
        const name = `${r.group} · ${r.check}`.padEnd(110);
        console.log(`  ${r.ok ? 'ok  ' : 'FAIL'} ${name} ${String(r.value).padStart(14)}  ${r.want}`);
      }
    }
  }
}

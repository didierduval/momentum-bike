// The exercise figures (2.0 F4; ARCHITECTURE §10 D37, PLAN §8.1, CONTRACT_CHANGES §5.14): the rig (js/figure/rig.js)
// — side view unchanged, the front view, the twist, the chair, wall and bench, keyPhases — the registry and its pose
// files, every figure through the shared check harness (tests/figure-checks.mjs plus each helper's
// tests/figure-checks-<pack>.mjs, found here), and the screen side (js/ui/figure.js): the rep timeline, the frame
// clock (≤ 30 fps, stopped when hidden or off-screen), one moving figure at a time, mountFigure and stillFigure on a
// small fake DOM. Run: node --test tests/figure.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import * as rig from '../js/figure/rig.js';
import { POSE_DEFS, figureById, figureIds } from '../js/figure/poses.js';
import { POSES as PROTO } from '../js/figure/poses-proto.js';
import { CATALOGUE } from '../js/core/exercises.js';
import { FIGURE_RULES, createFigureLoop, figureInfo, figureMotion, mountFigure, repTimeline, stillFigure } from '../js/ui/figure.js';
import { STRINGS } from '../js/ui/strings.js';
import { CHECKS, RIG_TEST_CHECKS, RIG_TEST_POSES, TOL, boneError, checkFigure, failures, lowest, pathChars } from './figure-checks.mjs';
import { EXERCISES_2_1, NEW_FIGURES_2_1 } from './exercises-2-1.mjs';

const { define, keyPhases, frame, fit, markup, solve, norm, checkPoseDef, ankleFromHeel, B, FRONT } = rig;
const close = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;
const near = (p, q, eps = 1e-6) => close(p[0], q[0], eps) && close(p[1], q[1], eps);
const fnv = (s) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i += 1) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
};
let n = 0;
const def = (d) => define({ ...d, id: `t-${++n}` });

// ---- every figure, through the shared harness -------------------------------------------------------------------

const packFiles = readdirSync(new URL('.', import.meta.url)).filter((f) => /^figure-checks-[a-z0-9-]+\.mjs$/.test(f)).sort();
const SPECS = { ...CHECKS };
for (const f of packFiles) {
  const m = await import(new URL(f, import.meta.url));
  assert.ok(m.CHECKS && typeof m.CHECKS === 'object', `tests/${f} exports CHECKS: { [figure id]: spec }`);
  for (const id of Object.keys(m.CHECKS)) assert.ok(!(id in SPECS), `${id} is checked in one file only`);
  Object.assign(SPECS, m.CHECKS);
}

test('registry: every pose file\'s definitions, unique ids, sound and small (≤ 1 KB each), compiled once', () => {
  assert.ok(Object.isFrozen(POSE_DEFS));
  const ids = POSE_DEFS.map((d) => d.id);
  assert.equal(new Set(ids).size, ids.length, 'figure ids are unique across the pose files');
  assert.deepEqual(figureIds(), ids);
  for (const d of POSE_DEFS) {
    assert.deepEqual(checkPoseDef(d), [], d.id);
    const most = d.id === 'burpee' ? 1400 : 1024; // the burpee's pinned shoulder lets its hops pike (2.1 polish)
    assert.ok(JSON.stringify(d).length <= most, `${d.id}: ${JSON.stringify(d).length} characters`);
    for (const k of ['name', 'kit', 'dose', 'cues', 'check']) assert.ok(!(k in d), `${d.id} carries no ${k}`);
  }
  assert.equal(figureById('push-up'), figureById('push-up'), 'compiled once');
  for (const bad of ['nope', '', null, undefined, 3]) assert.equal(figureById(bad), null);
});

test('poses-proto: the five prototyped figures under the catalogue\'s ids, frozen; the two-handed dumbbell row is gone', () => {
  assert.deepEqual(PROTO.map((d) => d.id), ['bodyweight-squat', 'push-up', 'glute-bridge', 'banded-row', 'kettlebell-swing']);
  assert.ok(Object.isFrozen(PROTO) && PROTO.every((d) => Object.isFrozen(d)));
  // 2.1 (S0 check): the catalogue's one-arm-dumbbell-row is a new figure of its own (2.1 H3, poses-weights.js, checked
  // with the 2.1 figures below), not the prototype's two-handed row ('dbrow'), which stays out under any other id
  const rows = figureIds().filter((id) => /dbrow|dumbbell-row/.test(id));
  assert.deepEqual(rows.filter((id) => id !== 'one-arm-dumbbell-row'), [], 'the two-handed row is gone');
  for (const d of PROTO) assert.equal(d.view ?? 'side', 'side');
});

test('every figure passes the quality bar and its form checks (tests/figure-checks*.mjs)', () => {
  for (const id of figureIds()) {
    assert.ok(SPECS[id], `${id} has form checks (a CHECKS entry in tests/figure-checks*.mjs)`);
    const bad = failures(checkFigure(figureById(id), SPECS[id]));
    assert.deepEqual(bad.map((r) => `${r.name}: ${r.value} not in ${r.want}`), [], id);
  }
  for (const id of Object.keys(SPECS)) assert.ok(figureById(id), `checks for ${id}, which no pose file defines`);
});

test('catalogue: every exercise\'s figure is drawn, in the catalogue\'s view', () => {
  assert.ok(CATALOGUE.length >= 36, 'the 20 exercises of 2.0 and the 16 of 2.1 at least');
  for (const x of CATALOGUE) {
    const fig = figureById(x.fig);
    assert.ok(fig, `${x.id}: figure ${x.fig} is not drawn`);
    assert.equal(fig.view ?? 'side', x.view, `${x.id}: the figure's view is the catalogue's`);
  }
});

test('2.1: the 15 new figures are drawn, each only in its own helper\'s pose file', async () => {
  assert.equal(EXERCISES_2_1.length, 16);
  assert.equal(NEW_FIGURES_2_1.length, 15);
  assert.ok(!NEW_FIGURES_2_1.includes('kettlebell-swing') && figureById('kettlebell-swing'), 'the swing is 2.0\'s');
  for (const x of EXERCISES_2_1) assert.equal(x.fig, x.id, `${x.id}: a figure's id is its exercise's`);
  // one pose file per figure helper (merge rule 2): a 2.1 file holds only its own figures, registered by poses.js
  const files = [...new Set(EXERCISES_2_1.filter((x) => x.fig !== 'kettlebell-swing').map((x) => x.file))];
  assert.deepEqual(files, ['js/figure/poses-standing.js', 'js/figure/poses-stretch.js', 'js/figure/poses-weights.js',
    'js/figure/poses-dumbbell.js']);
  const drawn = new Map();
  for (const file of files) {
    const { POSES } = await import(new URL(`../${file}`, import.meta.url));
    const own = EXERCISES_2_1.filter((x) => x.file === file).map((x) => x.fig);
    for (const d of POSES) {
      assert.ok(own.includes(d.id), `${file} draws ${d.id}, which is not its figure (${own.join(', ')})`);
      assert.equal(figureById(d.id)?.view ?? 'side', EXERCISES_2_1.find((x) => x.fig === d.id).view, d.id);
      assert.ok(POSE_DEFS.includes(d), `${d.id}: registered by js/figure/poses.js`);
    }
    drawn.set(file, POSES.map((d) => d.id));
  }
  // and the other way round (S0 check): every 2.1 figure is drawn in its helper's file, never in a 2.0 one
  for (const x of EXERCISES_2_1.filter((e) => NEW_FIGURES_2_1.includes(e.fig))) {
    assert.ok(figureById(x.fig), `${x.fig} is drawn`);
    assert.ok(drawn.get(x.file).includes(x.fig), `${x.fig} is drawn in ${x.file} (${x.pkg})`);
  }
});

test('the glute bridge lifts its hips clearly: 8+ units, the line shoulders-hips-knees straight at the top', () => {
  const f = figureById('glute-bridge'), ph = keyPhases(f), lo = f.solve(ph.start), hi = f.solve(ph.end);
  assert.ok(hi.P.hip[1] - lo.P.hip[1] >= 8, `the hips rise ${hi.P.hip[1] - lo.P.hip[1]}`);
  assert.ok(lo.P.butt[1] - 1.6 <= 0.5, 'the glutes rest on the mat at the start');
  assert.ok(Math.abs(hi.J.hipN) <= 3, 'hips in line at the top');
  const [, , w, h] = fit(f);
  assert.ok((hi.P.hip[1] - lo.P.hip[1]) / h >= 0.1, 'the lift is at least a tenth of the picture\'s height');
  assert.equal(keyPhases(f).first, 'up');
});

// ---- the rig: side view unchanged ------------------------------------------------------------------------------

test('side view: a figure without a twist draws exactly what the 2.0 scaffold\'s rig drew (pinned bytes)', () => {
  const A = ankleFromHeel;
  const defs = [
    { id: 'pin-squat', dur: 3600, focus: ['thigh', 'pelvis'], props: [{ type: 'floor' }, { type: 'shadow', at: 5 }],
      base: { ik: { leg: A(0, 0) }, abs: { foot: 0, uarm: -86, farm: -84 }, neck: 0 },
      keys: [[0, { x: 1.4, y: 51.55, trunk: 90 }], [0.1, { x: 1.4, y: 51.55, trunk: 90 }],
        [0.48, { x: -10.6, y: 23.6, trunk: 50, neck: -14, abs: { uarmN: 0, farmN: 3, uarmF: -7, farmF: -4 } }],
        [0.6, { x: -10.6, y: 23.6, trunk: 50, neck: -14, abs: { uarmN: 0, farmN: 3, uarmF: -7, farmF: -4 } }]] },
    { id: 'pin-row', dur: 3200, farArm: [3.5, 3.6],
      props: [{ type: 'floor' }, { type: 'band', from: [73.5, 75], to: 'fistF', rest: 36, far: true }, { type: 'post', x: 76, y: 75 },
        { type: 'band', from: [73.5, 75], to: 'fistN', rest: 36, z: 'mid' }],
      base: { pin: ['heelN', 0, 0], hip: 6, knee: 10, abs: { foot: 0 }, ik: { arm: [32, 76] } },
      keys: [[0, {}], [0.42, { ik: { arm: [4.8, 72] } }]] },
    { id: 'pin-bridge', props: [{ type: 'mat', x0: -60, x1: 40, h: 1.6 }],
      base: { pin: ['chestLow', -30, 1.6], headRest: 1.6, hands: 'flat', abs: { foot: 0, hand: 0, uarm: -9.4, farm: -2 }, ik: { leg: A(25.4, 1.6) } },
      keys: [[0, { trunk: 185 }], [0.42, { trunk: 202 }]] },
  ];
  let all = '';
  for (const d of defs) {
    const fig = define(d), vb = fit(fig);
    for (let i = 0; i < 8; i += 1) all += markup(frame(fig, i / 8, 'p', vb));
    all += JSON.stringify(vb);
  }
  assert.equal(all.length, 74053);
  assert.equal(fnv(all), 'a4468eed', 'byte for byte what js/figure/rig.js drew at the scaffold (b3120bd)');
  // an explicit twist of 0 is the same figure
  const a = def({ keys: [[0, { sh: 30 }], [0.5, { sh: 80 }]] }), b = def({ keys: [[0, { sh: 30, twist: 0 }], [0.5, { sh: 80, twist: 0 }]] });
  assert.equal(markup(frame(a, 0.3, 'z', fit(a))), markup(frame(b, 0.3, 'z', fit(b))));
});

test('norm: the new channels — twist defaults to 0, fwd expands like abs, the old shorthands unchanged', () => {
  const q = norm({ hip: 10, fwd: { sh: 30, elF: 5 }, abs: { foot: 0 } });
  assert.equal(q.twist, 0);
  assert.deepEqual(q.fwd, { shN: 30, shF: 30, elF: 5 });
  assert.deepEqual([q.hipN, q.hipF, q.abs.footN, q.abs.footF], [10, 10, 0, 0]);
  assert.ok(!('hip' in q));
  assert.deepEqual(norm({}).fwd, {});
  assert.equal(norm({ twist: 20 }).twist, 20);
});

test('solve: every view has hipN / hipF and shoN / shoF; the side view keeps one hip and one shoulder point', () => {
  const s = solve(norm({ x: 3, y: 50 }));
  for (const k of ['hipN', 'hipF']) assert.ok(near(s.P[k], s.P.hip), k);
  for (const k of ['shoN', 'shoF']) assert.ok(near(s.P[k], s.P.sho), k);
  assert.equal(s.view, 'side');
  assert.ok(boneError(s) < 1e-9);
  const sf = solve(norm({ sh: 90, fwd: { shN: 60 } })); // side view: fwd swings a limb sideways, toward the viewer
  assert.ok(close(rig.util.dist(sf.P.shoN, sf.P.elbowN), B.uarm / 2, 1e-9) && close(rig.util.dist(sf.P.shoF, sf.P.elbowF), B.uarm, 1e-9));
  assert.ok(close(sf.J.shFwdN, 60, 1e-9) && boneError(sf) < 1e-9);
});

// ---- the front view --------------------------------------------------------------------------------------------

test('front view: hips and shoulders apart, sides mirrored, both drawn in the body tone, legs behind the pelvis', () => {
  const f = def({ view: 'front', props: [{ type: 'floor' }], keys: [[0, { y: 51.55, hip: 10, sh: 30, el: 20, knee: 15 }]] });
  const s = f.solve(0), P = s.P;
  assert.ok(near(P.hipN, [-FRONT.hipW, 51.55]) && near(P.hipF, [FRONT.hipW, 51.55]), 'hip joints 2 × 4.6 apart');
  assert.ok(close(P.shoF[0] - P.shoN[0], 2 * FRONT.shoW, 1e-9), 'shoulders 2 × 9.5 apart');
  for (const k of ['knee', 'ankle', 'elbow', 'wrist', 'fist', 'heel', 'toeC']) {
    assert.ok(close(P[k + 'N'][0], -P[k + 'F'][0], 1e-9) && close(P[k + 'N'][1], P[k + 'F'][1], 1e-9), `${k} mirrored`);
  }
  assert.ok(P.kneeF[0] > P.hipF[0] && P.kneeN[0] < P.hipN[0], '+ hip abducts, away from the midline');
  assert.ok(P.elbowF[0] > P.shoF[0] && P.elbowN[0] < P.shoN[0], '+ sh raises the arm out to the side');
  assert.ok(close(P.ankleF[0], P.kneeF[0] + 24 * Math.sin(-5 * Math.PI / 180), 1e-9), '+ knee turns the shin back in (knee out)');
  for (const k of ['hipN', 'hipF']) assert.ok(close(s.J[k], 10, 1e-9), `J.${k} reads the abduction back`);
  assert.ok(close(s.J.shN, 30, 1e-9) && close(s.J.kneeF, 15, 1e-9) && close(s.J.elN, 20, 1e-9));
  assert.deepEqual(f.order, [...rig.FRONT_ORDER]);
  const classes = frame(f, 0, 'u', fit(f)).map((e) => e.a.class);
  assert.ok(!classes.includes('far') && !classes.includes('brf'), 'no receding far side in the front view');
  assert.ok(boneError(s) < 1e-9);
});

test('front view: fwd tilts a segment toward the viewer, drawn foreshortened; IK bends knees and elbows outward', () => {
  const at = (fwd) => def({ view: 'front', keys: [[0, { sh: 90, fwd: { sh: fwd } }]] }).solve(0);
  for (const fwd of [0, 30, 60, 89]) {
    const s = at(fwd);
    assert.ok(close(rig.util.dist(s.P.shoF, s.P.elbowF), B.uarm * Math.cos(fwd * Math.PI / 180), 1e-9), `upper arm at ${fwd}°`);
    assert.ok(close(s.J.shFwdF, fwd, 1e-9));
    assert.ok(boneError(s) < 1e-9);
  }
  const knee = def({ view: 'front', keys: [[0, { y: 40, ik: { legN: [-14, 0], legF: [14, 0] } }]] }).solve(0);
  assert.ok(knee.P.kneeF[0] > (knee.P.hipF[0] + knee.P.ankleF[0]) / 2 && knee.P.kneeN[0] < (knee.P.hipN[0] + knee.P.ankleN[0]) / 2, 'knees out');
  const elbow = def({ view: 'front', keys: [[0, { ik: { armN: [-22, 100], armF: [22, 100] } }]] }).solve(0);
  assert.ok(elbow.P.elbowF[0] > elbow.P.shoF[0] && elbow.P.elbowN[0] < elbow.P.shoN[0], 'elbows out');
});

test('fwd foreshortens the hand with its forearm in both views (a flat palm on a forearm turned toward the viewer)', () => {
  for (const view of ['side', 'front']) {
    const s = def({ view, keys: [[0, { y: 51.55, sh: 0, el: 90, fwd: { elN: 60 }, hands: 'flat' }]] }).solve(0);
    assert.ok(close(rig.util.dist(s.P.elbowN, s.P.wristN), B.farm / 2, 1e-9), `${view}: the forearm at half length`);
    assert.ok(close(rig.util.dist(s.P.wristN, s.P.fingersN), B.palm / 2, 1e-9), `${view}: the palm at half length too`);
    assert.ok(close(rig.util.dist(s.P.wristN, s.P.fistN), B.fist / 2, 1e-9), `${view}: the fist point`);
    assert.ok(close(rig.util.dist(s.P.wristF, s.P.fingersF), B.palm, 1e-9), `${view}: the other hand at full length`);
  }
});

test('front view: the feet stand on their soles, toes turned out; the foot frame follows the body (a side plank)', () => {
  const s = def({ view: 'front', keys: [[0, { y: 51.6 }]] }).solve(0);
  for (const k of ['heelN', 'ballN', 'heelF', 'ballF']) assert.ok(close(s.P[k][1], 0, 1e-9), `${k} on the floor`);
  assert.ok(s.P.toeCF[0] > s.P.ankleF[0] && s.P.toeCN[0] < s.P.ankleN[0], 'toes out');
  const p = def({ view: 'front', keys: [[0, { trunk: 15.4, pin: ['elbowF', 0, 3.3], abs: { uarmF: -90 } }]] }).solve(0);
  assert.ok(close(rig.util.angTo(p.P.heelF, p.P.ballF), 15.4 - 90, 1e-6), 'the sole is square to the body line');
  assert.ok(close(rig.util.angTo(p.P.heelN, p.P.ballN), 15.4 + 90, 1e-6), 'the top foot mirrored');
});

test('front view and props: the rig\'s test poses (stand, jumping jack, pull-apart, side plank) pass their checks', () => {
  for (const d of RIG_TEST_POSES) {
    const bad = failures(checkFigure(define(d), RIG_TEST_CHECKS[d.id] || {}));
    assert.deepEqual(bad.map((r) => `${r.name}: ${r.value} not in ${r.want}`), [], d.id);
  }
  assert.ok(RIG_TEST_POSES.filter((d) => d.view === 'front').length >= 5);
});

// ---- the twist --------------------------------------------------------------------------------------------------

test('twist, side view: the shoulder line foreshortens toward the chest\'s facing; the far arm loses its shift', () => {
  const s = (tw) => def({ keys: [[0, { y: 51.55, twist: tw }]] }).solve(0);
  const z = s(0), q = s(90), m = s(-40);
  assert.ok(near(q.P.shoN, [z.P.sho[0] + FRONT.shoW, z.P.sho[1]], 1e-9), '+90: the near shoulder forward by 9.5');
  assert.ok(near(q.P.shoF, [z.P.sho[0] - FRONT.shoW, z.P.sho[1]], 1e-9));
  assert.ok(m.P.shoN[0] < m.P.sho[0], 'negative: the near shoulder back');
  assert.ok(close(rig.util.dist(m.P.shoN, m.P.shoF), 2 * FRONT.shoW * Math.sin(40 * Math.PI / 180), 1e-9));
  const lying = def({ keys: [[0, { trunk: 180, y: 10, twist: 30 }]] }).solve(0);
  assert.ok(lying.P.shoN[1] > lying.P.sho[1], 'lying on the back, + lifts the near shoulder toward the ceiling');
  assert.ok(q.J.twist === 90 && boneError(q) < 1e-9);
  // drawing: the shoulder line joins the chest; the far arm's shift scales with cos(twist)
  const f = def({ farArm: [4, 2], keys: [[0, { y: 51.55, twist: 0 }], [0.5, { y: 51.55, twist: 90 }]] });
  const torso = (u) => frame(f, u, 'u', fit(f))[6]; // after the far arm's and the far leg's three paths
  assert.equal(torso(0).a.class, 'ko');
  assert.ok(torso(0.5).a.d.length > torso(0).a.d.length, 'a turned thorax draws its shoulder line');
  const elbowF = (u) => { const sol = f.solve(u); return sol.P.elbowF; };
  assert.ok(elbowF(0.5)[0] < elbowF(0)[0], 'the far arm hangs from the far shoulder, behind');
});

test('twist, front view: the shoulders close in by its cosine', () => {
  for (const tw of [0, 30, 60, 85]) {
    const s = def({ view: 'front', keys: [[0, { twist: tw }]] }).solve(0);
    assert.ok(close(rig.util.dist(s.P.shoN, s.P.shoF), 2 * FRONT.shoW * Math.cos(tw * Math.PI / 180), 1e-9), `${tw}°`);
  }
});

// ---- props -----------------------------------------------------------------------------------------------------

test('props: chair (with and without a back), wall and bench draw in their classes and fit the view; unknown ones are refused', () => {
  const f = def({ props: [{ type: 'floor' }, { type: 'chair', x: -14, y: 21 }, { type: 'wall', x: -60 }, { type: 'bench', x0: 20, x1: 60, y: 18 }],
    keys: [[0, { pin: ['heelN', 0, 0] }]] });
  const els = frame(f, 0, 'u', fit(f)), cls = els.map((e) => e.a.class);
  assert.equal(cls.filter((c) => c === 'chair').length, 2, 'chair and bench');
  assert.equal(cls.filter((c) => c === 'wall').length, 1);
  const [x0, , w] = fit(f);
  assert.ok(x0 <= -63 && x0 + w >= 60, 'the wall and the bench are in view');
  const stool = def({ props: [{ type: 'chair', x: 0, back: 0 }], keys: [[0, {}]] });
  const tall = def({ props: [{ type: 'chair', x: 0 }], keys: [[0, {}]] });
  const d = (fig) => frame(fig, 0, 'u', fit(fig)).find((e) => e.a.class === 'chair').a.d;
  assert.notEqual(d(stool), d(tall));
  assert.ok(!/NaN|undefined/.test(d(stool) + d(tall)));
  assert.deepEqual(checkPoseDef({ id: 'x', keys: [[0, {}]], props: [{ type: 'chair' }, { type: 'wall' }, { type: 'bench' }] }), []);
  assert.deepEqual(checkPoseDef({ id: 'x', keys: [[0, {}]], props: [{ type: 'trampoline' }] }), ['prop trampoline']);
});

// ---- key phases ------------------------------------------------------------------------------------------------

test('keyPhases: start and end plateaus, the clearest pose, holds, and which tempo phase the first move is', () => {
  const ph = (id) => keyPhases(figureById(id));
  const r = (v) => Math.round(v * 1000) / 1000;
  const sq = ph('bodyweight-squat');
  assert.deepEqual([r(sq.start), r(sq.end), sq.first, sq.s0, sq.s1, sq.e0, sq.e1], [0.05, 0.54, 'down', 0, 0.1, 0.48, 0.6]);
  assert.deepEqual([r(ph('push-up').start), r(ph('push-up').end), ph('push-up').first], [0.06, 0.55, 'down']);
  assert.deepEqual([r(ph('glute-bridge').start), r(ph('glute-bridge').end), ph('glute-bridge').first], [0.04, 0.52, 'up']);
  assert.deepEqual([r(ph('banded-row').start), r(ph('banded-row').end), ph('banded-row').first], [0.04, 0.49, 'up'], 'the band stretches');
  assert.deepEqual([ph('kettlebell-swing').start, ph('kettlebell-swing').end, ph('kettlebell-swing').first], [0, 0.5, 'up'], 'from the hinge');
  for (const id of figureIds()) assert.equal(ph(id).clear, ph(id).end);
  const hold = keyPhases(def({ keys: [[0, { hip: 90 }]] }));
  assert.deepEqual([hold.hold, hold.start, hold.end, hold.clear], [true, 0, 0, 0]);
  const wrapAround = keyPhases(def({ keys: [[0, { sh: 0 }], [0.4, { sh: 90 }], [0.9, { sh: 0 }]] }));
  assert.deepEqual([r(wrapAround.s0), wrapAround.s1, r(wrapAround.start)], [-0.1, 0, 0.95], 'a start plateau across the loop\'s end');
});

// ---- the rep timeline ------------------------------------------------------------------------------------------

test('repTimeline: without a tempo the authored loop over dur, starting as the movement leaves the start pose', () => {
  const f = figureById('bodyweight-squat'), tl = repTimeline(f);
  assert.equal(tl.periodMs, 3600);
  assert.ok(close(tl.uAt(0), 0.1) && close(tl.uAt(0.38), 0.48) && close(tl.uAt(0.5), 0.6) && close(tl.uAt(0.95), 0.05));
  assert.equal(repTimeline(def({ keys: [[0, {}], [0.5, { sh: 40 }]] })).periodMs, FIGURE_RULES.defaultMs);
  assert.deepEqual([repTimeline(def({ keys: [[0, {}]] })).hold, repTimeline(def({ keys: [[0, {}]] })).uAt(0.7)], [true, 0]);
});

test('repTimeline: one cycle per rep at the tempo — down 2 s, up 1 s, the hold at the end pose', () => {
  const cw = (a, b) => Math.min(Math.abs(a - b), 1 - Math.abs(a - b)) < 1e-6; // close on the loop
  const sq = repTimeline(figureById('bodyweight-squat'), { down: 2, up: 1, hold: 0 });
  assert.equal(sq.periodMs, 3000);
  // down: 0.78 × 2 s of 3 s, then the bottom pause (0.12 × 3 s), up 0.78 × 1 s, the top pause (0.1 × 3 s)
  assert.ok(cw(sq.uAt(0), 0.1) && cw(sq.uAt(0.52), 0.48) && cw(sq.uAt(0.64), 0.6) && cw(sq.uAt(0.9), 0));
  assert.ok(cw(sq.uAt(0.26), 0.29), 'half way down at a quarter of the rep');
  const br = repTimeline(figureById('glute-bridge'), { down: 2, up: 1, hold: 1 });
  assert.equal(br.periodMs, 4000);
  assert.ok(cw(br.uAt(0.18), 0.42), 'the lift is the "up" phase: 0.72 s of 4 s');
  assert.ok(cw(br.uAt(0.58), 0.62), 'then 1.6 s at the top (the hold and its pause)');
  assert.ok(cw(br.uAt(0.94), 0), 'the lowering takes 1.44 s');
  for (const bad of [null, {}, { down: 0, up: 0 }, { down: -1, up: 1 }, { down: 'x', up: 1 }]) {
    assert.equal(repTimeline(figureById('bodyweight-squat'), bad).periodMs, 3600, JSON.stringify(bad));
  }
  for (let w = 0; w < 1; w += 0.01) { const u = sq.uAt(w); assert.ok(u >= 0 && u < 1, `u ${u}`); }
});

// 4.5: a loop of two reps, the second with the arms exchanged (a filmed movement whose arms take turns)
const inTurn = (more = {}) => def({ view: 'front', dur: 2000, reps: 2, higherOver: true, props: [{ type: 'floor' }], ...more,
  keys: [[0, {}], [0.05, {}], [0.25, { shN: 90, shF: 20 }], [0.5, {}], [0.55, {}], [0.75, { shN: 20, shF: 90 }]] });

test('a loop of two reps: the phases are the first one’s, and every other rep is the second one', () => {
  const f = inTurn(), ph = keyPhases(f), one = { down: 1, up: 1, hold: 0 };
  assert.deepEqual([ph.s0, ph.s1, ph.e0, ph.e1, ph.hold], [0, 0.05, 0.25, 0.25, false]);
  for (const [tempo, ms] of [[null, 2000], [one, 2000], [{ down: 2, up: 1, hold: 1 }, 4000]]) {
    const tl = repTimeline(f, tempo);
    assert.deepEqual([tl.reps, tl.periodMs], [2, ms], 'the time is one rep’s');
    for (let w = 0; w < 1; w += 0.05) {
      const [a, b, c] = [w, w + 1, w + 2].map((v) => tl.uAt(v));
      assert.ok([a, b].every((u) => u >= 0 && u < 1));
      assert.ok(close((b - a + 1) % 1, 0.5), `the second rep half a loop later: ${a} ${b}`);
      assert.ok(close(a, c), 'the third is the first again');
    }
    assert.ok(close(tl.uAt(0), 0.05) && close(tl.uAt(1), 0.55));
  }
  assert.equal(repTimeline(figureById('bodyweight-squat')).reps, 1);
  // the clock goes on into the second rep; another tempo in the middle of it stays in that rep
  const c = fakeFrames(60), draws = [], loop = createFigureLoop({ timeline: repTimeline(f, one), draw: (u) => draws.push(u), now: c.now, raf: c.raf, caf: c.caf });
  loop.setPhase(0);
  loop.set('playing', true);
  c.run(1000);
  assert.ok(draws[draws.length - 1] < 0.5);
  c.run(2000);
  const u = draws[draws.length - 1];
  assert.ok(u > 0.6 && u < 0.95, `half way through the second rep: ${u}`);
  loop.setTimeline(repTimeline(f, { down: 2, up: 2, hold: 0 }));
  assert.ok(close(draws[draws.length - 1], u, 0.03), 'no jump into the other rep');
  loop.setPhase(0);
  assert.ok(close(draws[draws.length - 1], 0.05), 'a new set starts with the first one');
  loop.stop();
});

test('of two arms that cross, the one with the higher hand is drawn over the other, where the figure says so', () => {
  const layers = (fig, u) => {   // the arms as they are drawn, the upper one last
    const els = frame(fig, u, 'x', fit(fig)), n = els.length;
    return [els.slice(n - 6, n - 3), els.slice(n - 3)].map((l) => l.map((e) => e.a.d).join('|'));
  };
  const f = inTurn(), plain = inTurn({ higherOver: false });
  assert.deepEqual(layers(f, 0), layers(plain, 0), 'level: as ever');
  assert.deepEqual(layers(f, 0.25), layers(plain, 0.25), 'the near one is higher and is the upper one anyway');
  assert.deepEqual(layers(f, 0.75), layers(plain, 0.75).reverse(), 'the far one is higher: it goes over');
  assert.equal(frame(f, 0, 'x', fit(f)).length, frame(f, 0.75, 'x', fit(f)).length, 'the same elements, for a player that changes them in place');
  // the catalogue's figures: none needs the higher arm on top; 4.20's that work one side, then the other, hold two reps
  assert.deepEqual(POSE_DEFS.filter((d) => 'higherOver' in d).map((d) => d.id), []);
  assert.deepEqual(POSE_DEFS.filter((d) => 'reps' in d).map((d) => [d.id, d.reps]),
    [['golf-swing', 2], ['march-and-clap', 2], ['side-lunge-sweep', 2]]);
});

// ---- the frame clock -------------------------------------------------------------------------------------------

function fakeFrames(hz, jitter = 0) {
  let t = 1000, id = 0, q = [], seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  return {
    now: () => t,
    raf: (cb) => { id += 1; q.push({ id, cb }); return id; },
    caf: (i) => { q = q.filter((x) => x.id !== i); },
    get pending() { return q.length; },
    run(ms) { const end = t + ms; while (t < end) { t += 1000 / hz + jitter * (rnd() * 2 - 1); const due = q; q = []; for (const x of due) x.cb(t); } },
  };
}
const squatLoop = (clock, draws) => createFigureLoop({ timeline: repTimeline(figureById('bodyweight-squat')), draw: (u) => draws.push([clock.now(), u]),
  now: clock.now, raf: clock.raf, caf: clock.caf });

test('frame clock: at most 30 drawings a second on 60, 90, 120 and 144 Hz screens, with jitter', () => {
  for (const [hz, jitter] of [[60, 0], [60, 1.2], [90, 0.5], [120, 0.5], [144, 0.3], [30, 0]]) {
    const c = fakeFrames(hz, jitter), draws = [], loop = squatLoop(c, draws);
    loop.set('playing', true);
    c.run(10000);
    const perSec = ((draws.length - 1) * 1000) / (draws[draws.length - 1][0] - draws[0][0]);
    assert.ok(perSec <= 30.0001 && perSec >= 24, `${hz} Hz: ${perSec} fps`);
    const gaps = draws.slice(1).map(([t], i) => t - draws[i][0]);
    assert.ok(Math.min(...gaps) >= 1000 / 30 - FIGURE_RULES.slackMs - 1e-9, `${hz} Hz: min gap ${Math.min(...gaps)}`);
  }
});

test('frame clock: stops when the page is hidden or the figure off-screen, resumes where it was; still and holds never run', () => {
  for (const key of ['visible', 'onScreen', 'suspended', 'still']) {
    const c = fakeFrames(60), draws = [], loop = squatLoop(c, draws);
    loop.set('playing', true);
    c.run(1000);
    assert.ok(loop.running);
    loop.set(key, key === 'suspended' || key === 'still');
    assert.equal(c.pending, 0, `${key}: no frame requested`);
    const frozen = loop.phase, before = draws.length;
    c.run(5000);
    assert.equal(draws.length, before, `${key}: nothing drawn while stopped`);
    assert.ok(close(loop.phase, frozen), `${key}: the phase stays`);
    loop.set(key, !(key === 'suspended' || key === 'still'));
    assert.ok(loop.running);
    c.run(100);
    assert.ok(draws.length > before && Math.abs(loop.phase - frozen - 100 / 3600) < 0.02, `${key}: resumes from where it stopped`);
  }
  const c = fakeFrames(60), draws = [];
  const hold = createFigureLoop({ timeline: repTimeline(def({ keys: [[0, {}]] })), draw: (u) => draws.push(u), now: c.now, raf: c.raf, caf: c.caf });
  hold.set('playing', true);
  assert.equal(c.pending, 0, 'a one-pose figure never animates');
  hold.redraw();
  assert.deepEqual(draws, [0]);
});

test('frame clock: setPhase draws at once, a new tempo keeps the rep phase, stop() is final', () => {
  const c = fakeFrames(60), draws = [], loop = squatLoop(c, draws);
  loop.setPhase(0.5);
  assert.equal(draws.length, 1);
  assert.ok(close(draws[0][1], repTimeline(figureById('bodyweight-squat')).uAt(0.5)));
  loop.set('playing', true);
  c.run(700);
  const p = loop.phase;
  loop.setTimeline(repTimeline(figureById('bodyweight-squat'), { down: 2, up: 1, hold: 0 }));
  assert.ok(close(loop.phase, p, 1e-9));
  loop.stop();
  assert.equal(c.pending, 0);
  loop.set('playing', true);
  assert.equal(c.pending, 0, 'stopped for good');
});

test('one moving figure at a time: the newest playing figure moves, the one under it waits and moves again after', () => {
  const c = fakeFrames(60), loops = [0, 1, 2].map(() => squatLoop(c, []));
  for (const l of loops) { figureMotion.claim(l); l.set('playing', true); }
  assert.deepEqual(loops.map((l) => l.running), [false, false, true], 'the sheet over the player moves alone');
  loops[2].set('playing', false);
  figureMotion.release(loops[2]);
  assert.deepEqual(loops.map((l) => l.running), [false, true, false], 'it closes: the one under it moves again');
  figureMotion.release(loops[0]);
  assert.deepEqual(loops.map((l) => l.running), [false, true, false], 'releasing a waiting figure changes nothing');
  figureMotion.claim(loops[0]);
  loops[0].set('playing', true);
  assert.deepEqual(loops.map((l) => l.running), [true, false, false]);
  for (const l of loops) figureMotion.release(l);
  assert.equal(figureMotion.size, 0);
});

test('one moving figure at a time: the figure drawn on top moves (a sheet over the player), whichever asked last', () => {
  const c = fakeFrames(60), order = [];
  const place = () => { const e = { isConnected: true, compareDocumentPosition: (o) => (order.indexOf(o) > order.indexOf(e) ? 4 : 2) }; order.push(e); return e; };
  const stageEl = place(), sheetEl = place(); // the player's stage in #view, then a sheet's stage in #overlay-root
  const player = squatLoop(c, []), sheet = squatLoop(c, []), next = squatLoop(c, []);
  figureMotion.claim(player, stageEl);
  player.set('playing', true);
  figureMotion.claim(sheet, sheetEl);
  sheet.set('playing', true);
  assert.deepEqual([player.running, sheet.running], [false, true], 'the sheet over the player moves');
  figureMotion.claim(player, stageEl); // a set starts under the open sheet: the player's figure plays again
  assert.deepEqual([player.running, sheet.running], [false, true], 'the covered figure still waits');
  figureMotion.release(player);
  player.set('playing', false);
  figureMotion.claim(next, stageEl); // the next exercise's figure, mounted under the sheet
  next.set('playing', true);
  assert.deepEqual([next.running, sheet.running], [false, true], 'a figure mounted under the sheet waits too');
  figureMotion.release(sheet); // the sheet closes
  sheet.set('playing', false);
  assert.ok(next.running, 'the player\'s figure moves again');
  const loose = squatLoop(c, []); // an element outside the document: the last to ask moves
  figureMotion.claim(loose, { isConnected: false });
  loose.set('playing', true);
  assert.deepEqual([next.running, loose.running], [false, true]);
  for (const l of [next, loose]) figureMotion.release(l);
  assert.equal(figureMotion.size, 0);
});

// ---- mountFigure and stillFigure on a small fake DOM -------------------------------------------------------------

function fakeDom({ reduced = false } = {}) {
  const listeners = new Map(), observers = [], mqlListeners = [], media = { reduced }, order = [];
  const parse = (html) => [...html.matchAll(/<(path|circle)\b([^>]*?)\/>/g)].map(([, tag, attrs]) => node(tag, attrs));
  function node(tag, attrs = '') {
    const a = Object.fromEntries([...attrs.matchAll(/([\w:-]+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));
    const cls = new Set((a.class || '').split(/\s+/).filter(Boolean));
    return { tag, getAttribute: (k) => a[k] ?? null, setAttribute: (k, v) => { a[k] = String(v); }, attrs: a,
      classList: { add: (c) => cls.add(c), remove: (c) => cls.delete(c), contains: (c) => cls.has(c), toggle: (c, on) => (on ? cls.add(c) : cls.delete(c)) } };
  }
  const doc = {
    hidden: false,
    addEventListener: (t, f) => listeners.set(t, f),
    removeEventListener: (t) => listeners.delete(t),
    fire(t) { listeners.get(t)?.(); },
    listeners,
    createElement: () => {
      const tpl = { set innerHTML(h) { tpl.html = h; const svg = node('svg', /<svg\b([^>]*)>/.exec(h)[1]); svg.html = h; tpl.content.firstElementChild = svg; }, content: {} };
      return tpl;
    },
  };
  doc.defaultView = {
    matchMedia: () => ({ get matches() { return media.reduced; }, addEventListener: (t, f) => mqlListeners.push(f),
      removeEventListener: (t, f) => { if (mqlListeners.includes(f)) mqlListeners.splice(mqlListeners.indexOf(f), 1); } }),
    IntersectionObserver: class { constructor(cb) { this.cb = cb; observers.push(this); } observe() {} disconnect() { this.gone = true; } },
  };
  /** The phone's reduced-motion setting changes. */
  const setReduced = (on) => { media.reduced = on; for (const f of [...mqlListeners]) f(); };
  /** An element; `placed` puts it in the document after every placed one so far (a sheet follows the player). */
  function element({ placed = false } = {}) {
    let html = '', g = null, svgs = [];
    const cls = new Set();
    const at = placed ? { isConnected: true, compareDocumentPosition: (o) => (order.indexOf(o) > order.indexOf(me) ? 4 : 2) } : {};
    const me = {
      ...at,
      ownerDocument: doc,
      classList: { add: (c) => cls.add(c), remove: (c) => cls.delete(c), contains: (c) => cls.has(c) },
      get innerHTML() { return html; },
      set innerHTML(h) {
        html = h;
        svgs = [...h.matchAll(/<svg\b([^>]*)>/g)].map((m) => node('svg', m[1])).filter((s) => s.classList.contains('fig'));
        g = { children: [], set innerHTML(m) { this.children = parse(m); } };
      },
      querySelector: (sel) => (sel === 'svg.fig > g' && /<g><\/g><\/svg>$/.test(html) ? g : null),
      querySelectorAll: (sel) => (sel === 'svg.fig' || sel === '.fig' ? svgs : []),
      replaceChildren() { html = ''; svgs = []; g = null; },
      get g() { return g; },
      get svgs() { return svgs; },
    };
    if (placed) order.push(me);
    return me;
  }
  return { doc, element, observers, mqlListeners, setReduced };
}

test('mountFigure: draws the start pose, plays at most 30 fps, stops when hidden or off-screen, cleans up', () => {
  const c = fakeFrames(60), dom = fakeDom(), el = dom.element();
  const keep = [globalThis.requestAnimationFrame, globalThis.cancelAnimationFrame];
  globalThis.requestAnimationFrame = c.raf;
  Object.defineProperty(globalThis.performance, 'now', { value: c.now, configurable: true, writable: true });
  globalThis.cancelAnimationFrame = c.caf;
  try {
    const h = mountFigure(el, 'push-up', { name: 'Push-up' });
    assert.ok(el.classList.contains('fig-host'));
    assert.match(el.innerHTML, /^<svg [^>]*class="fig"[^>]*role="img" aria-label="Push-up: a figure shows the movement\."/);
    assert.equal(STRINGS['fig.aria'], '{name}: a figure shows the movement.');
    const start = el.g.children.map((k) => k.getAttribute('d')).join('');
    assert.ok(start.length > 500, 'the start pose is drawn');
    assert.equal(c.pending, 0, 'not moving before play()');
    h.play();
    assert.ok(h.playing && h.moving && c.pending === 1);
    c.run(1000);
    assert.notEqual(el.g.children.map((k) => k.getAttribute('d')).join(''), start, 'it moves');
    dom.doc.hidden = true;
    dom.doc.fire('visibilitychange');
    assert.equal(c.pending, 0, 'a hidden page stops it');
    dom.doc.hidden = false;
    dom.doc.fire('visibilitychange');
    assert.equal(c.pending, 1);
    dom.observers[0].cb([{ isIntersecting: false }]);
    assert.ok(!h.moving && c.pending === 0, 'off-screen stops it');
    dom.observers[0].cb([{ isIntersecting: true }]);
    assert.ok(h.moving);
    h.mirror(true);
    assert.ok(el.svgs[0].classList.contains('is-mirrored'));
    h.pause();
    assert.ok(!h.moving && !h.playing);
    h.destroy();
    assert.ok(!el.classList.contains('fig-host') && el.innerHTML === '' && dom.observers[0].gone && !dom.doc.listeners.size);
    const none = mountFigure(dom.element(), 'no-such-figure', {});
    none.play();
    assert.equal(none.moving, false);
  } finally {
    [globalThis.requestAnimationFrame, globalThis.cancelAnimationFrame] = keep;
    delete globalThis.performance.now;   // back to the prototype's now()
  }
});

test('mountFigure: a set that starts, or a figure mounted, under an open sheet waits; the sheet\'s figure keeps moving', () => {
  const c = fakeFrames(60), dom = fakeDom();
  const keep = [globalThis.requestAnimationFrame, globalThis.cancelAnimationFrame];
  globalThis.requestAnimationFrame = c.raf;
  Object.defineProperty(globalThis.performance, 'now', { value: c.now, configurable: true, writable: true });
  globalThis.cancelAnimationFrame = c.caf;
  try {
    const stage = dom.element({ placed: true }), sheetStage = dom.element({ placed: true });
    const player = mountFigure(stage, 'bodyweight-squat', { name: 'Bodyweight squat', tempo: { down: 2, up: 1, hold: 0 } });
    player.play();
    assert.ok(player.moving);
    const sheet = mountFigure(sheetStage, 'push-up', { name: 'Push-up', playing: true }); // "How to do this exercise"
    assert.deepEqual([player.moving, sheet.moving], [false, true], 'the sheet over the player moves');
    player.pause(); // a rest, then the next set starts while the sheet is still open
    player.setPhase(0);
    player.play();
    assert.deepEqual([player.moving, sheet.moving], [false, true], 'the covered player waits');
    player.setTempo({ down: 1, up: 1, hold: 0 });
    assert.deepEqual([player.moving, sheet.moving], [false, true], 'a new tempo does not take the motion either');
    player.destroy();
    const next = mountFigure(stage, 'glute-bridge', { name: 'Glute bridge', playing: true }); // the next exercise
    assert.deepEqual([next.moving, sheet.moving], [false, true], 'a figure mounted under the sheet waits');
    sheet.destroy();
    assert.ok(next.moving, 'the sheet closes: the player\'s figure moves');
    next.destroy();
    assert.equal(figureMotion.size, 0);
  } finally {
    [globalThis.requestAnimationFrame, globalThis.cancelAnimationFrame] = keep;
    delete globalThis.performance.now;   // back to the prototype's now()
  }
});

test('mountFigure: the phone\'s reduced motion comes and goes, and the app\'s own Still or Moving choice stands', () => {
  const dom = fakeDom(), el = dom.element();
  const h = mountFigure(el, 'bodyweight-squat', { mode: 'still', name: 'Bodyweight squat' });
  h.still(false); // the rider turns Moving pictures back on
  assert.match(el.innerHTML, /^<svg [^>]*class="fig"/);
  dom.setReduced(true);
  assert.match(el.innerHTML, /^<div class="fig-still"/, 'the phone asks for less motion: still');
  dom.setReduced(false);
  assert.match(el.innerHTML, /^<svg [^>]*class="fig"/, 'it stops asking: moving again, as the app asked');
  h.still(true); // the rider chooses Still
  dom.setReduced(true);
  dom.setReduced(false);
  assert.match(el.innerHTML, /^<div class="fig-still"/, 'the app\'s Still stays');
  h.destroy();
  assert.equal(dom.mqlListeners.length, 0, 'destroy removes its listener');
});

test('mountFigure: still pictures — start and end captioned, a hold captioned Hold; reduced motion forces them; no name hides it', () => {
  const dom = fakeDom(), el = dom.element();
  const h = mountFigure(el, 'bodyweight-squat', { mode: 'still' });
  assert.match(el.innerHTML, /^<div class="fig-still" aria-hidden="true">/);
  assert.deepEqual([...el.innerHTML.matchAll(/fig-still__cap">([^<]*)</g)].map((m) => m[1]), [STRINGS['fig.start'], STRINGS['fig.end']]);
  assert.equal(el.svgs.length, 2);
  assert.match(el.innerHTML, /class="fig-still__chev"/);
  h.still(false);
  assert.match(el.innerHTML, /^<svg [^>]*class="fig"/);
  h.destroy();
  for (const id of figureIds()) { // a one-pose figure (a hold, from the figure helpers) shows one pose, captioned Hold
    const e = fakeDom().element(), x = mountFigure(e, id, { mode: 'still' });
    const caps = [...e.innerHTML.matchAll(/fig-still__cap">([^<]*)</g)].map((m) => m[1]);
    assert.deepEqual(caps, figureInfo(id).hold ? ['Hold'] : ['Start', 'End'], id);
    x.destroy();
  }
  const reduced = fakeDom({ reduced: true }), r = reduced.element();
  const rh = mountFigure(r, 'push-up', { label: 'Push-up' });
  assert.match(r.innerHTML, /^<div class="fig-still" role="img" aria-label="Push-up">/, 'the phone asks for less motion');
  rh.play();
  assert.equal(rh.moving, false);
  rh.destroy();
  assert.deepEqual(['fig.start', 'fig.end', 'fig.hold'].map((k) => STRINGS[k]), ['Start', 'End', 'Hold']);
});

test('stillFigure: a cached picture with its own gradient ids each time; hidden unless labelled; null without a document', () => {
  assert.equal(stillFigure('push-up'), null, 'Node has no document');
  const dom = fakeDom();
  globalThis.document = dom.doc;
  try {
    const a = stillFigure('push-up'), b = stillFigure('push-up', { size: 72 }), c = stillFigure('push-up', { pose: 'start', label: 'Push-up', mirror: true });
    assert.equal(a.getAttribute('aria-hidden'), 'true');
    assert.equal(c.getAttribute('role'), 'img');
    assert.equal(c.getAttribute('aria-label'), 'Push-up');
    assert.ok(c.classList.contains('is-mirrored'));
    assert.deepEqual([b.getAttribute('width'), b.getAttribute('height')], ['72', '72']);
    const ids = (s) => [...s.html.matchAll(/id="([^"]+)"/g)].map((m) => m[1]);
    assert.notDeepEqual(ids(a), ids(b), 'fresh gradient ids');
    assert.equal(a.html.replace(/fgu\d+/g, 'X'), b.html.replace(/fgu\d+/g, 'X'), 'same picture');
    assert.notEqual(a.html.replace(/fgu\d+/g, 'X'), c.html.replace(/fgu\d+/g, 'X'), 'the start pose differs from the clearest one');
    assert.equal(stillFigure('nope'), null);
    assert.deepEqual(Object.keys(figureInfo('glute-bridge')).sort(), ['clear', 'e0', 'e1', 'end', 'first', 'hold', 's0', 's1', 'start', 'vb']);
    assert.equal(figureInfo('nope'), null);
  } finally {
    delete globalThis.document;
  }
});

// ---- the module rules ----------------------------------------------------------------------------------------------

test('modules: the rig and pose files are pure (no DOM, no copy); the screen module builds copy only when mounting', () => {
  const src = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
  // the rig, the registry and every pose file (H6's need: each poses-*.js, also the ones a later release adds)
  const poseFiles = readdirSync(new URL('../js/figure/', import.meta.url)).filter((f) => /^poses-[a-z0-9-]+\.js$/.test(f));
  assert.ok(poseFiles.length >= 5, `the pose files: ${poseFiles.join(', ')}`);
  for (const p of ['../js/figure/rig.js', '../js/figure/poses.js', '../js/figure/move.js', '../js/figure/mo.js', ...poseFiles.map((f) => `../js/figure/${f}`)]) {
    const code = src(p).replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
    assert.doesNotMatch(code, /\bdocument\b|\bwindow\b|requestAnimationFrame|\bt\('|strings\.js|i18n\/|Intl\./, p);
    for (const m of code.matchAll(/from '([^']+)'/g)) {
      if (p === '../js/figure/move.js' && m[1] === '../core/moves.js') continue;   // 4.4: what a filmed movement may hold
      assert.match(m[1], /^\.\/(rig|move|poses-[a-z0-9-]+)\.js$/, `${p} imports only the figure layer`);
    }
  }
  const ui = src('../js/ui/figure.js');
  assert.match(ui, /import \{ t \} from '\.\/strings\.js';/);
  assert.ok(!/^const .*\bt\(/m.test(ui), 'no copy at import time');
  assert.equal(FIGURE_RULES.maxFps, 30);
});

test('budget (PLAN §8.1): rig ≤ 15 KB gzip, the screen module ≤ 8.5 KB (4.22: with the person), a pose file ≤ 0.5 KB + 0.6 KB per figure', async () => {
  const gz = (p) => gzipSync(readFileSync(new URL(p, import.meta.url))).length;
  assert.ok(gz('../js/figure/rig.js') <= 15 * 1024, `rig.js ${gz('../js/figure/rig.js')} bytes gzip`);
  assert.ok(gz('../js/ui/figure.js') <= 8.5 * 1024, `ui/figure.js ${gz('../js/ui/figure.js')} bytes gzip`);
  for (const f of readdirSync(new URL('../js/figure/', import.meta.url)).filter((x) => /^poses-[a-z0-9-]+\.js$/.test(x))) {
    const { POSES } = await import(new URL(`../js/figure/${f}`, import.meta.url));
    assert.ok(gz(`../js/figure/${f}`) <= 512 + 600 * POSES.length, `${f}: ${gz(`../js/figure/${f}`)} bytes gzip for ${POSES.length} figures`);
  }
  assert.ok(TOL.pathChars === 2048 && typeof lowest === 'function' && typeof pathChars === 'function' && B.thigh === 24);
});

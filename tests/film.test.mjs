// "Film it" (4.4, ARCHITECTURE §10 D67): the maths from a film's points to a figure, measured without any film. The 112
// figures of the catalogue become made-up films (dev/film-mock.js: distance, trembling, missing points, several reps,
// walking in and out), go through js/film/ and are compared with the figure that went in.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filmOf } from '../dev/film-mock.js';
import { understand, WHY } from '../js/film/index.js';
import { cleanTrack, pixelsPerMetre } from '../js/film/track.js';
import { cleanRep, findReps } from '../js/film/reps.js';
import { bodyFrames, overOf, viewOf } from '../js/film/body.js';
import { checkMove, MOVE_RULES } from '../js/core/moves.js';
import { figureOf, figureOfMove, focusFor, moveFigure, moveId, moveSide } from '../js/figure/move.js';
import { figureById, figureIds } from '../js/figure/poses.js';
import { ankleFromHeel, define, keyPhases, outline } from '../js/figure/rig.js';
import { CATALOGUE, exerciseById } from '../js/core/exercises.js';
import { DRAWN_SIDES } from '../js/ui/strength-live.js';

const JOINTS = ['hip', 'sho', 'head', 'kneeN', 'kneeF', 'ankleN', 'ankleF', 'elbowN', 'elbowF', 'wristN', 'wristF'];
const other = (j) => (j.endsWith('N') ? `${j.slice(0, -1)}F` : j.endsWith('F') ? `${j.slice(0, -1)}N` : j);

/** How far two figures' movements are apart: every pose of one against the pose of the other it stands for (the loops
 * laid over one another, whatever their pace), the joints' mean distance in the figure's units (1 is 1.8 cm). */
function apart(a, b, usA, usB) {
  const A = usA.map((u) => a.solve(u).P);
  const B = usB.map((u) => b.solve(u).P);
  const [n, m] = [A.length, B.length];
  const middle = (L) => L.reduce((s, P) => s + JOINTS.reduce((q, j) => q + P[j][0], 0), 0) / (L.length * JOINTS.length);
  let best = Infinity;
  for (const name of [(j) => j, other]) {
    let dx = middle(A) - middle(B);
    for (let pass = 0; pass < 2; pass += 1) {
      const D = A.map((P) => B.map((Q) => JOINTS.reduce((s, j) => s + Math.hypot(P[j][0] - Q[name(j)][0] - dx, P[j][1] - Q[name(j)][1]), 0) / JOINTS.length));
      let top = { c: Infinity };
      for (let shift = 0; shift < m; shift += 1) {
        const C = new Float64Array((n + 1) * (m + 1)).fill(Infinity);
        C[0] = 0;
        for (let i = 1; i <= n; i += 1) {
          for (let j = 1; j <= m; j += 1) {
            C[i * (m + 1) + j] = D[i - 1][(j - 1 + shift) % m] + Math.min(C[(i - 1) * (m + 1) + j - 1], C[(i - 1) * (m + 1) + j], C[i * (m + 1) + j - 1]);
          }
        }
        if (C[n * (m + 1) + m] < top.c) top = { c: C[n * (m + 1) + m], shift, C };
      }
      // back along the way to the pairs that belong together
      let [i, j, count, sum, off] = [n, m, 0, 0, 0];
      while (i > 0 && j > 0) {
        const J = (j - 1 + top.shift) % m;
        count += 1;
        sum += D[i - 1][J];
        off += JOINTS.reduce((s, p) => s + A[i - 1][p][0] - B[J][name(p)][0], 0) / JOINTS.length;
        const at = (x, y) => top.C[x * (m + 1) + y];
        if (at(i - 1, j - 1) <= at(i - 1, j) && at(i - 1, j - 1) <= at(i, j - 1)) { i -= 1; j -= 1; } else if (at(i - 1, j) <= at(i, j - 1)) i -= 1; else j -= 1;
      }
      best = Math.min(best, sum / count);
      dx = off / count;
    }
  }
  return best;
}
const at = (list, q) => [...list].sort((a, b) => a - b)[Math.round((list.length - 1) * q)];
const phases = (fig, held) => { const p = keyPhases(fig); return p.hold ? [0] : held ? [p.end] : Array.from({ length: 24 }, (_, k) => k / 24); };

/** A film through the whole chain, with what the numbers say about it. */
function tried(x, o, film = filmOf(x.id, o)) {
  const r = understand(film, { drawn: DRAWN_SIDES });
  if (!r.ok) return { x, why: r.why };
  const held = !x.tempo.down && !x.tempo.up;
  const fig = moveFigure(figureOfMove(r.move));
  const orig = figureById(x.fig);
  const ground = r.move.mat ? 1.6 : 0;
  let floor = Infinity;
  for (let k = 0; k < 24; k += 1) for (const [, y, q] of outline(fig.solve(k / 24), fig)) floor = Math.min(floor, y - q - ground);
  return { x, r, held, floor, view: r.move.view === x.view, d: r.move.view === x.view ? apart(orig, fig, phases(orig, held), phases(fig, r.held)) : NaN };
}

/** 4.20: a lunge to one side and then the other (two reps in one loop) is one side at a time to the film: it makes an
 * each-side exercise of it. Everything else about it holds. */
const IN_TURN = ['side-lunge-sweep'];

test('all 112 figures: filmed four times over, walking in and out, each comes back as itself', () => {
  const all = CATALOGUE.map((x) => tried(x, { walk: true }));
  assert.deepEqual(all.filter((t) => t.why).map((t) => `${t.x.id}: ${t.why}`), [], 'every film gives a figure');
  assert.deepEqual(all.filter((t) => !t.view).map((t) => t.x.id), [], 'in the view the catalogue draws');
  assert.deepEqual(all.filter((t) => t.r.held !== t.held).map((t) => t.x.id), [], 'a hold is a hold, reps are reps');
  const one = all.filter((t) => !IN_TURN.includes(t.x.id));
  assert.equal(one.length, all.length - 1);
  const d = one.map((t) => t.d);
  assert.ok(at(d, 0.5) < 0.9, `half of them within 0.9 units (1.6 cm): ${at(d, 0.5).toFixed(2)}`);
  assert.ok(at(d, 0.9) < 2, `nine of ten within 2 units: ${at(d, 0.9).toFixed(2)}`);
  assert.ok(at(d, 1) < 4, `none further than 4 units: ${at(d, 1).toFixed(2)} ${one[d.indexOf(at(d, 1))].x.id}`);
  const low = all.filter((t) => t.floor < -1.5).map((t) => `${t.x.id} ${t.floor.toFixed(1)}`);
  assert.deepEqual(low, [], 'nobody sinks into the floor');
  // what the sheet starts with
  const same = all.filter((t) => t.r.like[0].id === t.x.id).length;
  assert.ok(same >= 108, `the nearest exercise is the one that was filmed: ${same} of 112 (the others are twins with other equipment)`);
  for (const t of all) assert.ok(t.r.like.slice(0, 2).some((l) => l.id === t.x.id), `${t.x.id} is among the first two`);
  assert.deepEqual(all.filter((t) => t.r.perSide !== t.x.perSide).map((t) => t.x.id), IN_TURN, 'each side or not');
  assert.deepEqual(all.filter((t) => t.x.perSide && t.r.move.sd !== DRAWN_SIDES[t.x.fig]).map((t) => t.x.id), [], 'and which side works');
  assert.deepEqual(one.filter((t) => t.r.mode !== t.x.mode).map((t) => t.x.id), [], 'reps or seconds');
  // a band or a weight shows only in the film, not in the points: which way is "up" may differ there
  const pace = all.filter((t) => !t.held && t.x.load === 'body' && ['down', 'up', 'hold'].some((k) => Math.abs(t.r.tempo[k] - t.x.tempo[k]) > 0.5));
  // 4.20: with a hold where a slow move turns, or right and left as one
  const slow = pace.filter((t) => t.x.since === '4.20');
  assert.ok(pace.length - slow.length <= 4 && slow.length <= 5, `the tempo within half a second: not ${pace.map((t) => t.x.id)}`);
  const whole = (p) => p.down + p.up + p.hold;
  const off = all.filter((t) => !t.held).map((t) => Math.abs(whole(t.r.tempo) - whole(t.x.tempo))).sort((a, b) => a - b);
  assert.ok(off[off.length >> 1] <= 0.25, `a whole rep's length, in the middle: ${off[off.length >> 1]} s off`);
  assert.ok(Math.max(...all.map((t) => JSON.stringify(t.r.move).length)) < MOVE_RULES.chars * 0.7, 'small enough to travel');
});

const SOME = ['bodyweight-squat', 'push-up', 'reverse-lunge', 'glute-bridge', 'crunch', 'plank', 'bird-dog', 'jumping-jack', 'high-knees', 'cobra',
  'lateral-lunge', 'band-bicep-curl', 'single-leg-romanian-deadlift', 'tree-pose', 'downward-dog', 'roll-up'];
for (const [name, o, half, most] of [
  ['35° from side on', { walk: true, seed: 4, yaw: -35 }, 1.3, 4.5],
  ['from the other side, three reps, more points missing', { walk: true, seed: 9, reps: 3, yaw: -15, flip: true, missing: 0.08 }, 1.2, 4.5],
  ['twice the trembling and no rest between the reps', { walk: true, seed: 22, noise: 1.2, depth: 4, jitter: 0.15, pause: 0.1 }, 1.6, 5],
  ['ten pictures a second, close up, without walking in', { walk: false, seed: 31, fps: 10, reps: 6, distance: 2.6 }, 1.4, 5],
]) {
  test(`harder films: ${name}`, () => {
    const all = SOME.map((id) => tried(exerciseById(id), o));
    assert.deepEqual(all.filter((t) => t.why || !t.view).map((t) => `${t.x.id} ${t.why ?? 'view'}`), []);
    const d = all.map((t) => t.d);
    assert.ok(at(d, 0.5) < half, `half of them within ${half}: ${at(d, 0.5).toFixed(2)}`);
    assert.ok(at(d, 1) < most, `none further than ${most}: ${at(d, 1).toFixed(2)} ${all[d.indexOf(at(d, 1))].x.id}`);
    assert.ok(all.filter((t) => t.r.like[0].id === t.x.id).length >= SOME.length - 1, 'and they still look like themselves');
  });
}

test('a film that cannot work says why', () => {
  const why = (o, change = (f) => f) => { const r = understand(change(filmOf('bodyweight-squat', { walk: true, ...o }))); return r.ok ? 'ok' : r.why; };
  const unseen = (every) => (f) => { f.frames.forEach((p, i) => { if (!every || i % every) Object.assign(p, { people: 0, points: null, world: null }); }); return f; };
  assert.equal(why({}), 'ok');
  assert.equal(why({}, unseen(0)), 'nobody');
  assert.equal(why({ light: 0.05 }, unseen(6)), 'dark');
  assert.equal(why({ people: 2 }), 'two');
  assert.equal(why({ cut: 'feet' }), 'feet');
  assert.equal(why({ cut: 'head' }), 'head');
  assert.equal(why({ reps: 1 }), 'norep');
  assert.equal(why({ reps: 0 }), 'norep', 'only walking in and out');
  assert.equal(why({}, (f) => ({ ...f, frames: f.frames.slice(0, 35) })), 'short');
  for (const bad of [null, undefined, {}, { frames: 'x' }, { frames: [{ t: 0 }] }, { frames: [null, 4] }]) assert.equal(understand(bad).why, 'short');
  for (const w of ['nobody', 'two', 'dark', 'short', 'feet', 'head', 'norep']) assert.ok(WHY.includes(w));
});

test('right and left in turn are one loop with both sides', () => {
  const r = understand(filmOf('high-knees', { walk: true, reps: 6 }));
  assert.equal(r.ok, true);
  assert.equal(r.perSide, false);
  assert.equal(r.move.sd, undefined);
  const fig = moveFigure(figureOfMove(r.move));
  const high = (s) => Math.max(...Array.from({ length: 24 }, (_, k) => fig.solve(k / 24).P[`knee${s}`][1]));
  assert.ok(Math.abs(high('N') - high('F')) < 4, 'both knees come up');
});

test('an arm that goes all the way round does so in the figure; one that points at the camera does not spin', () => {
  const base = { x: 0, y: 51.2, shN: 0, shF: 0, el: 10, hipN: 0, kneeN: 6, hipF: 0, kneeF: 6 };
  for (const r of [12, 30]) {
    const round = Array.from({ length: 8 }, (_, i) => [r * Math.sin((i * Math.PI) / 4), 81.2 - r * Math.cos((i * Math.PI) / 4)]);
    define({ id: `mv-round-${r}`, dur: 2400, focus: [], props: [{ type: 'floor' }], keys: round.map((at, i) => [i / 8, { ...base, ik: { armN: at, armF: at } }]) });
    const found = understand(filmOf(`mv-round-${r}`, { pause: 0, tempo: { down: 1.2, up: 1.2, hold: 0 } }));
    assert.ok(found.ok, found.why);
    const fig = moveFigure(figureOfMove(found.move));
    const way = Array.from({ length: 49 }, (_, k) => { const { wristN: w, shoN: s } = fig.solve((k % 48) / 48).P; return Math.atan2(w[1] - s[1], w[0] - s[0]) * (180 / Math.PI); });
    const turned = way.slice(1).reduce((sum, a, i) => sum + (((a - way[i] + 540) % 360) - 180), 0);
    assert.equal(Math.round(Math.abs(turned)), 360, `a circle of ${r}`);
  }
  // lying with the arms out to the sides, filmed side on: the forearms point at the camera and away from it
  const rough = understand(filmOf('lying-spinal-twist', { seed: 3, noise: 1.2, missing: 0.06 }));
  assert.ok(rough.ok, rough.why);
});

/** A made-up exercise: both arms swing from crossed in front of the body out to the sides and back, with soft elbows. over: the
 * arm that goes over, 'R' or 'L', 'turns' for one after the other, null for both level; open: it starts with the arms out. */
function armSwing(id, over, open = false) {
  const pose = (tilt, up = 0) => ({ x: 0, y: 51.4, trunk: 90, abs: { thighN: -91, shinN: -92, thighF: -89, shinF: -88, foot: 0,
    uarmN: 180 - up, farmN: 180 - up, uarmF: -up, farmF: -up }, fwd: { shN: tilt - 7, elN: 14, shF: tilt - 7, elF: 14 } });
  const crossed = (right) => pose(128, right ? -13 : over ? 13 : 0);   // past the viewer, what turns an arm up takes its hand down
  const rep = (right) => (open ? [[0, pose(10)], [0.05, pose(10)], [0.3, pose(90)], [0.5, crossed(right)], [0.7, pose(90)]]
    : [[0, crossed(right)], [0.2, pose(90)], [0.45, pose(10)], [0.55, pose(10)], [0.8, pose(90)]]);
  const keys = over === 'turns' ? [true, false].flatMap((right, i) => rep(right).map(([u, q]) => [(i + u) / 2, q])) : rep(over === 'R');
  define({ id, view: 'front', dur: 1400, ...(over === 'turns' ? { reps: 2 } : {}), focus: [], props: [{ type: 'floor' }], keys });
  return id;
}
/** Every time the arms cross in a figure's loop: the arm that is over, 'R', 'L' or '=' when both are level. */
function crossings(fig) {
  const n = 96 * (fig.reps ?? 1);
  const all = Array.from({ length: n }, (_, k) => {
    const { wristN: a, wristF: b } = fig.solve(k / n).P;
    return a[0] - b[0] > 8 ? a[1] - b[1] : null;
  });
  const start = all.indexOf(null);
  const out = [];
  [...all.slice(start), ...all.slice(0, start)].forEach((v, k, ring) => {
    if (v === null) return;
    const name = Math.abs(v) < 1 ? '=' : v > 0 ? 'R' : 'L';
    if (ring[k - 1] === null) out.push(name); else if (!out[out.length - 1].includes(name)) out[out.length - 1] += name;
  });
  return out;
}
const LOW_AND_CLOSE = { upright: true, distance: 2.4, height: 0.6, deep: 0.45 };   // a phone at hip height; the depth half seen
const elbows = (fig) => Array.from({ length: 48 }, (_, k) => { const { J } = fig.solve(k / 48); return Math.max(...['elN', 'elF', 'elFwdN', 'elFwdF'].map((j) => Math.abs(J[j]))); });

test('arms that stay straight are drawn straight, though they look short and bent where they point at the camera (4.5)', () => {
  const id = armSwing('mv-swing-level', null);
  for (const o of [{}, LOW_AND_CLOSE, { ...LOW_AND_CLOSE, seed: 7, distance: 2.2 }]) {
    const r = understand(filmOf(id, { pause: 0, tempo: { down: 0.7, up: 0.7, hold: 0 }, ...o }));
    assert.ok(r.ok, r.why);
    assert.equal(r.move.view, 'front');
    const fig = moveFigure(figureOfMove(r.move));
    assert.ok(Math.max(...elbows(fig)) < 2, 'one line from the shoulder to the hand, all the time');
    for (let k = 0; k < 48; k += 1) {
      const { wristN: w, shoN: s } = fig.solve(k / 48).P;
      assert.ok(Math.abs(w[1] - s[1]) < 6, `the hands stay about level with the shoulders: ${(w[1] - s[1]).toFixed(1)}`);
    }
    assert.deepEqual(crossings(fig), ['='], 'both level: neither is made to go over');
    assert.equal(r.reps, 4);
    assert.ok(Math.abs(r.tempo.down + r.tempo.up - 1.4) < 0.3, `one rep follows the other, so they keep their time: ${r.tempo.down} + ${r.tempo.up} s`);
  }
});

test('arms that bend stay bent, also where an elbow comes toward the camera', () => {
  for (const id of ['russian-twist', 'banded-face-pull', 'goblet-squat', 'dumbbell-floor-press']) {
    const x = exerciseById(id);
    for (const o of [{}, { deep: 0.5 }]) {
      const r = understand(filmOf(id, o), { drawn: DRAWN_SIDES });
      const most = (fig) => Math.max(...Array.from({ length: 48 }, (_, k) => Math.abs(fig.solve(k / 48).J.elN)));
      const [was, is] = [most(figureById(x.fig)), most(moveFigure(figureOfMove(r.move)))];
      assert.ok(was < 30 || is > was / 2, `${id}: ${was.toFixed(0)}° in the figure, ${is.toFixed(0)}° from its film`);
    }
  }
});

test('where the arms cross, the one that goes over in the film goes over in the figure, and they take turns when they do (4.5)', () => {
  for (const o of [{}, LOW_AND_CLOSE, { ...LOW_AND_CLOSE, seed: 7, distance: 2.2 }]) {
    const seen = (id, more = {}) => {
      const r = understand(filmOf(id, { pause: 0, tempo: { down: 0.7, up: 0.7, hold: 0 }, ...o, ...more }));
      assert.ok(r.ok, r.why);
      return { r, fig: moveFigure(figureOfMove(r.move)) };
    };
    const turns = seen(armSwing('mv-swing-turns', 'turns'));
    assert.equal(turns.r.move.alt, 1);
    assert.equal(turns.fig.reps, 2, 'the loop is two reps');
    assert.deepEqual(crossings(turns.fig).sort(), ['L', 'R'], 'right over left, then left over right');
    assert.ok(Math.max(...elbows(turns.fig)) < 2, 'and the arms stay straight');
    assert.ok(Math.abs(turns.r.tempo.down + turns.r.tempo.up - 1.4) < 0.3, 'the tempo is one rep’s');
    assert.equal(turns.r.reps, 4);
    const open = seen(armSwing('mv-swing-open', 'turns', true), { reps: 5, pause: 0.1 });
    assert.equal(open.r.move.alt, 1);
    assert.deepEqual(crossings(open.fig).sort(), ['L', 'R'], 'also when a rep starts with the arms out');
    for (const side of ['R', 'L']) {
      const one = seen(armSwing(`mv-swing-${side}`, side));
      assert.equal(one.r.move.alt, undefined);
      assert.deepEqual(crossings(one.fig), [side], 'always the same one');
    }
  }
  // no exercise of the catalogue crosses the arms in turn
  for (const x of CATALOGUE.filter((c) => c.view === 'front')) {
    const r = understand(filmOf(x.id, { noise: 1, deep: 0.5, seed: 3 }), { drawn: DRAWN_SIDES });
    assert.ok(!r.ok || r.move.alt === undefined, x.id);
  }
});

test('which arm goes over is told from the reps that are used, whichever those are', () => {
  for (const open of [true, false]) {   // a rep starts with the arms out, or crossed
    const track = cleanTrack(filmOf(armSwing('mv-swing-some', 'turns', open), { reps: 5, pause: open ? 0.1 : 0, tempo: { down: 0.7, up: 0.7, hold: 0 } }));
    const found = findReps(track);
    const rep = cleanRep(track, found.reps);
    const frames = bodyFrames(rep.R, rep.K, viewOf(rep.R, rep.K));
    const at = (list) => overOf(track, found, { ...rep, each: list }, frames);
    const nth = (x) => found.all.findIndex((r) => r[0] === x.rep[0]);
    assert.equal(at(rep.each).turns, true);
    // a rep that takes much longer than the others is left out of the clean one: that can be the first one, or every other one
    assert.equal(at(rep.each.filter((x) => nth(x) > 0)).turns, true);
    const [even, odd] = [0, 1].map((i) => at(rep.each.filter((x) => nth(x) % 2 === i)));
    assert.deepEqual([even.turns, odd.turns], [false, false], 'nothing to compare with');
    const top = (o) => o.lift.reduce((p, v) => (Math.abs(v) > Math.abs(p) ? v : p), 0);
    if (open) assert.ok(top(even) * top(odd) < 0 && Math.min(Math.abs(top(even)), Math.abs(top(odd))) > 1, 'the arm that is seen over stays over');
    else for (const o of [even, odd]) assert.ok(Math.abs(o.lift[0] - o.lift[rep.K]) < 0.01, 'the loop closes, whatever it begins and ends with');
  }
});

test('a stored movement whose arms take turns: only where that can be, and without the word it is the same rep over and over', () => {
  const { move } = understand(filmOf(armSwing('mv-swing-store', 'turns'), { pause: 0, tempo: { down: 0.7, up: 0.7, hold: 0 } }));
  assert.deepEqual(checkMove(JSON.parse(JSON.stringify(move))), move);
  const { alt, ...single } = move;
  assert.equal(alt, 1);
  for (const bad of [true, '1', 2, 0, null]) assert.deepEqual(checkMove({ ...move, alt: bad }), single);
  // 4.4.0 knows nothing of it and drops it: the figure is whole, one rep long
  const fig = moveFigure(figureOfMove(single));
  assert.ok(fig);
  assert.equal(fig.reps, undefined);
  assert.notEqual(figureOfMove(single), figureOfMove(move));
  const two = moveFigure(figureOfMove(move));
  const ph = keyPhases(two);
  assert.ok(ph.start < 0.5 && ph.end < 0.5 && ph.clear < 0.5, 'its still pictures are of the first rep');
  const side = understand(filmOf('bodyweight-squat')).move;
  assert.equal(checkMove({ ...side, alt: 1 }).alt, undefined, 'seen from the side both arms are behind one another');
  const held = understand(filmOf('tree-pose')).move;
  assert.equal(checkMove({ ...held, alt: 1 }).alt, undefined, 'a pose has no next rep');
});

test('a movement of several parts is one rep, all of it, and keeps the time of its parts', () => {
  // arms up, bow down, squat, bow, arms up, stand: from "arms up" to "arms up" is the larger movement, but only a part
  const stand = { x: 1.4, y: 51.5, trunk: 90, abs: { uarm: -86, farm: -84 } };
  const high = { ...stand, abs: { uarm: 84, farm: 88 } };
  const bow = { x: -7, y: 50, trunk: -25, abs: { uarm: -80, farm: -82 } };
  const squat = { x: -10.6, y: 23.6, trunk: 50, abs: { uarm: 2, farm: 5 } };
  define({ id: 'mv-test-flow', dur: 8000, focus: [], props: [{ type: 'floor' }], base: { ik: { leg: ankleFromHeel(0, 0) }, abs: { foot: 0 } },
    keys: [[0, stand], [0.05, stand], [0.2, high], [0.38, bow], [0.52, squat], [0.66, bow], [0.84, high]] });
  for (const sec of [4, 8]) {
    const r = understand(filmOf('mv-test-flow', { reps: 3, seed: 3, tempo: { down: sec / 2, up: sec / 2, hold: 0 } }));
    assert.ok(r.ok, r.why);
    assert.equal(r.reps, 3);
    const fig = moveFigure(figureOfMove(r.move));
    const way = Array.from({ length: 24 }, (_, k) => fig.solve(k / 24).P);
    const [hip, hand, heel] = ['hip', 'wristN', 'heelN'].map((p) => way.map((P) => P[p][1]));
    const tops = hand.filter((y, k) => y > 95 && !(hand[k - 1] > 95)).length;
    assert.ok(tops === 2 && hand[0] < 85 && Math.min(...hand) < 20, `${sec} s: the arms go up, down to the feet and up again: ${hand.map(Math.round)}`);
    assert.ok(Math.min(...hip) < 33 && Math.max(...heel) < 2, `${sec} s: the squat is in it, the feet stay on the floor`);
    const { down, up, hold } = r.tempo;
    assert.ok(Math.abs(down + up + hold - sec) <= sec * 0.2 && hold === 0, `${sec} s: ${JSON.stringify(r.tempo)}`);
  }
  // a burpee goes down, out, in and up: what lies between is no wait at the far end
  const t = understand(filmOf('burpee', { seed: 3 })).tempo;
  assert.ok(t.hold === 0 && Math.abs(t.down - 1) <= 0.2 && Math.abs(t.up - 2) <= 0.5, JSON.stringify(t));
  // a small movement in a shaky film keeps its wait: trembling is no other pose
  for (const id of ['superman', 'calf-raise']) {
    const { tempo } = understand(filmOf(id, { seed: 5, noise: 1.2, depth: 4 }));
    assert.ok(Math.abs(tempo.hold - exerciseById(id).tempo.hold) <= 0.5, `${id}: ${JSON.stringify(tempo)}`);
  }
});

test('what the real tracker gets wrong is put right: hidden limbs it guesses, left and right exchanged for a while', () => {
  const HAND = [15, 17, 19, 21];   // the body's left is the side behind it, seen from its right
  const LEFT = [13, ...HAND, 25, 27, 29, 31];
  const LEGS = [[25, 26], [27, 28], [29, 30], [31, 32]];
  const within = (id, most, o, change) => {
    const film = filmOf(id, { seed: 2, walk: true, ...o });
    film.frames.filter((f) => f.points).forEach((f, k) => change(f, k, film));
    const t = tried(exerciseById(id), {}, film);
    assert.ok(!t.why && t.d < most, `${id}: ${t.why ?? t.d.toFixed(1)}`);
  };
  // unsure nearly all the time: its guess counts, not a straight line between two sure moments far apart
  const hidden = (f, k) => LEFT.forEach((i) => { f.points[i].v = k % 40 ? 0.15 : 0.7; });
  for (const id of ['push-up', 'mountain-climber', 'glute-bridge']) within(id, 2, {}, hidden);
  // a hidden hand guessed 20 cm too low is not the floor, and not planted on it
  const low = (f, k, film) => HAND.forEach((i) => { f.points[i].v = 0.15; f.points[i].y += (0.2 * pixelsPerMetre(f, film.width, film.height)) / film.height; });
  for (const id of ['side-plank', 'single-leg-glute-bridge']) within(id, 2, {}, low);
  // the legs exchanged for half a second now and then, with one picture halfway at each change
  const mixed = (f, k) => {
    const at = k % 45;
    if (at < 20 || at > 28) return;
    const part = at === 20 || at === 28 ? 0.5 : 1;
    for (const list of [f.points, f.world]) {
      for (const [a, b] of LEGS) {
        const [l, r] = [list[a], list[b]];
        const put = (p, q) => ({ ...p, ...Object.fromEntries(['x', 'y', 'z'].filter((c) => Number.isFinite(p[c])).map((c) => [c, p[c] + (q[c] - p[c]) * part])) });
        [list[a], list[b]] = [put(l, r), put(r, l)];
      }
    }
  };
  for (const id of ['reverse-lunge', 'split-squat', 'bird-dog']) within(id, 3, {}, mixed);
  // quick legs that pass each other are no mistake
  for (const seed of [2, 6, 8, 11, 12]) within('mountain-climber', 2.5, { seed }, () => {});
});

test('a hand that would dip into the floor between two poses lifts the body a little; the film is not refused', () => {
  const r = understand(filmOf('burpee', { seed: 1, noise: 1.2, missing: 0.06, depth: 4 }));
  assert.ok(r.ok, r.why);
  assert.equal(r.like[0].id, 'burpee');
});

test('a steady track: units of the figure, gaps closed', () => {
  const t = cleanTrack(filmOf('bodyweight-squat', { walk: true, missing: 0.1 }));
  assert.equal(t.ok, true);
  assert.equal(t.fps, 20);
  assert.ok(t.P.every(Number.isFinite));
  assert.ok(t.noise > 0 && t.noise < 3, String(t.noise));
});

const GOOD = understand(filmOf('reverse-lunge', { walk: true, seed: 2 })).move;

test('a stored movement is checked strictly', () => {
  assert.deepEqual(checkMove(JSON.parse(JSON.stringify(GOOD))), GOOD, 'a good one stays as it is');
  assert.deepEqual(checkMove({ ...GOOD, extra: 'x', c: { ...GOOD.c, zz: 4 } }), GOOD, 'unknown fields go');
  const bad = (change) => { const m = JSON.parse(JSON.stringify(GOOD)); change(m); return checkMove(m); };
  const first = Object.keys(GOOD.c).find((k) => Array.isArray(GOOD.c[k]));
  assert.equal(checkMove(null), null);
  assert.equal(checkMove([]), null);
  assert.equal(checkMove('mv-1'), null);
  assert.equal(bad((m) => { m.v = 2; }), null);
  assert.equal(bad((m) => { m.view = 'top'; }), null);
  assert.equal(bad((m) => { m.d = 10; }), null);
  assert.equal(bad((m) => { m.d = 1e9; }), null);
  assert.equal(bad((m) => { m.t = []; }), null);
  assert.equal(bad((m) => { m.t[1] = 1.2; }), null);
  assert.equal(bad((m) => { m.t.reverse(); }), null);
  assert.equal(bad((m) => { m.t = Array.from({ length: 40 }, (_, i) => i / 40); }), null);
  assert.equal(bad((m) => { m.c[first][0] = '12'; }), null);
  assert.equal(bad((m) => { m.c[first][0] = NaN; }), null);
  assert.equal(bad((m) => { m.c[first][0] = 1e6; }), null);
  assert.equal(bad((m) => { m.c[first].pop(); }), null);
  assert.equal(bad((m) => { delete m.c.tr; }), null);
  const low = bad((m) => { m.c.y = -60; });
  assert.ok(low, 'the numbers of a body under the floor are in their ranges');
  assert.equal(figureOfMove(low), null, 'but it is never drawn');
  assert.equal(bad((m) => { m.fo = ['<img>', 'thigh', 'thigh']; })?.fo?.join(), 'thigh', 'only known parts are coloured');
  assert.equal(bad((m) => { m.p = 'nose'; }) === null || !bad((m) => { m.p = 'nose'; }).p, true);
});

test('a figure is named by its numbers: filmed again is another one, a copy the same', () => {
  const id = figureOfMove(GOOD);
  assert.match(id, /^mv-[a-z0-9]+$/);
  assert.equal(id, moveId(GOOD));
  assert.equal(figureOfMove(JSON.parse(JSON.stringify(GOOD))), id);
  assert.ok(moveFigure(id));
  assert.equal(moveSide(id), GOOD.sd);
  const again = understand(filmOf('reverse-lunge', { walk: true, seed: 3 })).move;
  assert.notEqual(figureOfMove(again), id);
  assert.equal(moveFigure('reverse-lunge'), null);
  assert.equal(moveFigure('mv-nothing'), null);
  assert.equal(figureOf({ fig: 'plank', move: GOOD }), id);
  assert.equal(figureOf({ fig: 'plank', move: { v: 1 } }), 'plank', 'a broken one falls back to the catalogue figure');
  assert.equal(figureOf({ fig: 'plank' }), 'plank');
  assert.equal(figureOf(null), null);
  assert.equal(figureIds().includes(id), false, 'the catalogue stays the catalogue');
});

test('the parts in colour follow the areas', () => {
  assert.deepEqual(focusFor(['legs', 'glutes']), ['thigh', 'shin', 'pelvis']);
  assert.deepEqual(focusFor(['legs'], 'R'), ['thighN', 'shinN']);
  assert.deepEqual(focusFor(['arms'], 'L'), ['uarmF', 'farmF']);
  assert.deepEqual(focusFor([]), []);
  assert.deepEqual(focusFor(null), []);
});

// From the clean rep's points to a body the figure rig understands (4.4, ARCHITECTURE §10 D67): which way the body is turned
// to the phone, the side or the front view, the film turned until the body stands exactly side on or front on, and every
// point under the rig's names: N the side nearer to the viewer, F the one behind it (front view: N its right). A film taken
// from the other side is mirrored, so a figure always faces right, like the catalogue's. And how the arms point as a whole
// (4.5): an arm that points at the phone looks short, its hand looks big and far up or down, and a little bend of the
// elbow looks like a lot. And which arm goes over where they cross (4.5). Pure maths.

import { B } from '../figure/rig.js';
import { POINT, at3, nearer } from './track.js';

const RAD = Math.PI / 180;
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const half = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const unit = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

const SIDES = { L: ['shoL', 'elbowL', 'wristL', 'pinkyL', 'indexL', 'hipL', 'kneeL', 'ankleL', 'heelL', 'toeL'],
  R: ['shoR', 'elbowR', 'wristR', 'pinkyR', 'indexR', 'hipR', 'kneeR', 'ankleR', 'heelR', 'toeR'] };

/** A body's own directions in a frame: up the trunk, to its right, forward. */
function axes(R, k) {
  const p = (name) => [0, 1, 2].map((d) => R[at3(k, POINT[name], d)]);
  // the hips tell more than the wider shoulders, which a twist turns away
  const right = add(sub(p('shoR'), p('shoL')).map((v) => v * 0.35), sub(p('hipR'), p('hipL')));
  const up = sub(half(p('shoL'), p('shoR')), half(p('hipL'), p('hipR')));
  return { right, up };
}

/**
 * How the body is turned to the camera and which view shows the movement.
 * @param {Float64Array} R (K + 1) × 33 × 3 @param {number} K the last phase (0: one held pose)
 * @returns {{ view: 'side'|'front', turn: number, mirror: boolean, off: number }} turn: degrees about the vertical that
 *   bring the body exactly side on (or front on); off: how far the film was from that
 */
export function viewOf(R, K) {
  let right = [0, 0, 0];
  let up = [0, 0, 0];
  for (let k = 0; k <= K; k += 1) {
    const a = axes(R, k);
    right = add(right, a.right);
    up = add(up, a.up);
  }
  const r = unit(right);
  const f = unit(cross(unit(up), r));
  // side on: the body's right points at the viewer (or away: then the picture is mirrored)
  const flat = Math.hypot(r[0], r[2]);
  const side = { turn: Math.atan2(r[0] * Math.sign(r[2] || 1), Math.abs(r[2])) / RAD, mirror: r[2] < 0 };
  side.off = Math.abs(side.turn);
  // front on: the body looks at the viewer; somebody lying on their side has no level right, so forward decides
  const level = Math.hypot(f[0], f[2]);
  const front = { turn: (flat > 0.5 ? Math.atan2(r[2], -r[0]) : Math.atan2(f[0], f[2])) / RAD, mirror: false };
  front.off = Math.min(Math.abs(front.turn), 180 - Math.abs(front.turn));
  // what moves (or, held still, what sticks out) forward and sideways
  const t = side.turn * RAD;
  const names = ['elbowL', 'elbowR', 'wristL', 'wristR', 'kneeL', 'kneeR', 'ankleL', 'ankleR', 'nose'];
  const way = [0, 0, 0];
  for (const name of names) {
    const all = [[], [], []];
    for (let k = 0; k <= K; k += 1) {
      const hip = half(...['hipL', 'hipR'].map((h) => [0, 1, 2].map((d) => R[at3(k, POINT[h], d)])));
      const v = sub([0, 1, 2].map((d) => R[at3(k, POINT[name], d)]), hip);
      [v[0] * Math.cos(t) - v[2] * Math.sin(t), v[1], v[0] * Math.sin(t) + v[2] * Math.cos(t)].forEach((x, d) => all[d].push(x));
    }
    const wide = /^(elbow|wrist)/.test(name) ? 12 : /^(knee|ankle)/.test(name) ? 6 : 0;
    all.forEach((vs, d) => {
      const mean = K ? vs.reduce((s, x) => s + x, 0) / vs.length : d === 2 ? Math.sign(vs[0]) * Math.min(wide, Math.abs(vs[0])) : d === 1 ? vs[0] : 0;
      way[d] += vs.reduce((s, x) => s + (x - mean) ** 2, 0) / vs.length;
    });
  }
  const worth = (off) => 0.05 + 0.95 * Math.cos(off * RAD) ** 2;   // the tracker sees across the picture, it guesses the depth
  const lying = Math.abs(r[1]) > 0.72;
  const asSide = lying ? 0 : flat ** 2 * (way[0] + 0.5 * way[1] + 4) * worth(side.off);
  // from the front a trunk that leans far forward or back is seen end on: the steeper the worse
  const asFront = level ** 5 * (way[2] + 0.5 * way[1] + 4) * worth(front.off);
  // a pose that is held sticks out to the front by what the tracker guesses wrong, so there the phone's place counts more
  return asFront > asSide * (K ? 0.7 : 0.2) ? { view: 'front', ...front } : { view: 'side', ...side };
}

/**
 * The body in the rig's view, frame by frame.
 * @param {Float64Array} R @param {number} K @param {{ view: string, turn: number, mirror: boolean }} v viewOf()
 * @param {ArrayLike<number>} [sure] how well each of the 33 points was seen, 0–1
 * @returns {{ hip: number[], sho: number[], ear: number[], nose: number[], N: object, F: object }[]} each point
 *   [x, y, z]; N and F: sho, elbow, wrist, hand, hip, knee, ankle, heel, toe, with how well it was seen as a fourth number
 */
export function bodyFrames(R, K, v, sure) {
  const c = Math.cos(v.turn * RAD);
  const s = Math.sin(v.turn * RAD);
  const out = [];
  for (let k = 0; k <= K; k += 1) {
    const p = (name) => {
      const [x, y, z] = [0, 1, 2].map((d) => R[at3(k, POINT[name], d)]);
      return [(x * c - z * s) * (v.mirror ? -1 : 1), y, x * s + z * c, sure?.[POINT[name]] ?? 1];
    };
    const limb = (S) => {
      const [sho, elbow, wrist, pinky, index, hip, knee, ankle, heel, toe] = SIDES[S].map(p);
      return { sho, elbow, wrist, hand: half(pinky, index), hip, knee, ankle, heel, toe };
    };
    const [N, F] = v.mirror ? [limb('L'), limb('R')] : [limb('R'), limb('L')];
    out.push({ hip: half(N.hip, F.hip), sho: half(N.sho, F.sho), ear: half(p('earL'), p('earR')), nose: p('nose'), N, F });
  }
  return out;
}

// ── the arms as a whole ─────────────────────────────────────────────────────────────────────────────────────────────

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const quantile = (list, q) => [...list].sort((a, b) => a - b)[Math.round((list.length - 1) * q)];
/** The angle between two directions, degrees. */
const angle = (a, b) => Math.acos(clamp((a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (len(a) * len(b) || 1), -1, 1)) / RAD;

/**
 * Where a bone of a known length ends: the tracker's guess of the depth is far too small for a hand that points at the
 * phone, but the hand is somewhere on the line from the phone through its place in the picture, and as far from the
 * shoulder as the arm is long.
 * @param {number[]} a where the bone starts @param {number[]} p its end, as track.js placed it @param {number} size
 * @param {number} away the body's distance from the phone @returns {number[][]} the two places: toward the phone, away from it
 */
function onSight(a, p, size, away) {
  const n = nearer(p[2], away);
  const x = p[0] / n / away;
  const y = p[1] / n / away;   // the line: (x u, y u, away - u)
  const deep = away - a[2];
  const A = x * x + y * y + 1;
  const half = (x * a[0] + y * a[1] + deep) / A;
  const open = Math.sqrt(Math.max(0, half * half - (a[0] ** 2 + a[1] ** 2 + deep * deep - size * size) / A));
  return [half - open, half + open].map((u) => [x * u, y * u, away - u]);
}

/**
 * How the arms point in every phase, from the shoulder to the hand, and how straight they are.
 * @param {Float64Array} R the clean rep @param {number} K its last phase (0: one held pose)
 * @param {{ turn: number, mirror: boolean }} v viewOf() @param {number} away cleanTrack().away
 * @returns {Record<'N'|'F', { way: number[][], bend: number, most: number, lean: number }>} way: directions of length 1 in
 *   the rig's view, one for each phase; bend: how far the elbow is bent on the whole (degrees; what is seen clearly counts
 *   more), most: in nine tenths of the loop; lean: how far the arm points out of the picture in a seventh of it
 */
export function armsOf(R, K, v, away) {
  const P = (k, name) => [0, 1, 2].map((d) => R[at3(k, POINT[name], d)]);
  const phases = Array.from({ length: K + 1 }, (_, k) => k);
  const size = (a, b, rig) => clamp(quantile(['L', 'R'].flatMap((s) => phases.map((k) => {
    const d = sub(P(k, b + s), P(k, a + s));
    return Math.hypot(d[0], d[1], 0.7 * d[2]);
  })), 0.9), 0.82 * rig, 1.15 * rig);
  const [upper, fore, whole] = [size('sho', 'elbow', B.uarm), size('elbow', 'wrist', B.farm), size('sho', 'wrist', B.uarm + B.farm)];
  const c = Math.cos(v.turn * RAD);
  const s = Math.sin(v.turn * RAD);
  const one = (S) => {
    const bends = [];
    const seen = [];
    const leans = [];
    const way = phases.map((k) => {
      const [a, e, w] = ['sho', 'elbow', 'wrist'].map((n) => P(k, n + S));
      // the elbow: of the places it can be in, the ones that go with the tracker's depth and bend the arm the least
      let best = [Infinity, 0];
      for (const p of onSight(a, e, upper, away)) {
        for (const q of onSight(p, w, fore, away)) {
          const bend = angle(sub(p, a), sub(q, p));
          const price = bend + 2 * (Math.max(0, Math.abs(p[2] - e[2]) - 4) + Math.max(0, Math.abs(q[2] - w[2]) - 4));
          if (price < best[0]) best = [price, bend];
        }
      }
      // the whole arm: how short it looks says how far it points out of the picture, as long as the tracker sees at least
      // some of it (a quick arm looks short too); where it hardly points out at all, the tracker's depth helps
      const guess = Math.asin(clamp((w[2] - a[2]) / whole, -1, 1)) / RAD;
      const at = onSight(a, w, whole, away)[guess < 0 ? 1 : 0];
      const short = Math.min(Math.asin(clamp(Math.abs(at[2] - a[2]) / whole, 0, 1)) / RAD, 8 + 2.6 * Math.abs(guess));
      const sure = clamp((short - 25) / 20, 0, 1);
      const lean = (guess < 0 ? -1 : 1) * (sure * short + (1 - sure) * Math.min(short, Math.abs(guess)));
      const z = a[2] + whole * Math.sin(lean * RAD);
      const n = (away - z) / away / nearer(w[2], away);
      const [x, y] = [w[0] * n - a[0], w[1] * n - a[1]];
      const flat = Math.cos(lean * RAD) / (Math.hypot(x, y) || 1);
      bends.push(best[1]);
      seen.push(Math.max(0.2, Math.cos(lean * RAD)));
      leans.push(Math.abs(lean));
      const d = [x * flat, y * flat, Math.sin(lean * RAD)];
      return [(d[0] * c - d[2] * s) * (v.mirror ? -1 : 1), d[1], d[0] * s + d[2] * c];
    });
    const sum = seen.reduce((q, x) => q + x, 0);
    return { way, bend: bends.reduce((q, b, i) => q + b * seen[i], 0) / sum, most: quantile(bends, 0.9), lean: quantile(leans, 0.85) };
  };
  const [N, F] = v.mirror ? ['L', 'R'] : ['R', 'L'];
  return { N: one(N), F: one(F) };
}

/** Arms cross when the hands are so far past each other (units). The hand that goes over is higher: by at least so many
 * units above the middle of both, by so many times the film's trembling, and by so many times what is the same in every
 * rep (or, for an arm that always goes over, what is not). */
const CROSS = Object.freeze({ past: 4, least: 1.3, noise: 2.5, clear: 1.5 });

/**
 * Which arm goes over where the arms cross in front of the body, in the front view, and whether they take turns: the right
 * one over the left one, in the next rep the left one over the right one. The clean rep cannot tell: the middle of reps
 * that take turns has both arms level. Nor can the tracker's depth; but two arms cannot be in one place, so the one that
 * goes over has its hand higher.
 * @param {object} track cleanTrack() @param {{ reps: [number, number][], all: [number, number][] }} found findReps()
 * @param {ReturnType<typeof import('./reps.js').cleanRep>} rep @param {object[]} frames bodyFrames() of that clean rep
 * @returns {{ lift: number[], turns: boolean }|null} lift: how far the near arm's hand is above the middle of both, phase by
 *   phase (units; the far one's is as far below it); turns: the next rep is the other way round
 */
export function overOf(track, found, rep, frames) {
  const crossed = frames.map((f) => f.N.wrist[0] - f.F.wrist[0]);
  if (!(Math.max(...crossed) > CROSS.past)) return null;
  const height = (name, f) => {
    const lo = Math.min(track.n - 1, Math.floor(f));
    const hi = Math.min(track.n - 1, lo + 1);
    return track.P[at3(lo, POINT[name], 1)] + (track.P[at3(hi, POINT[name], 1)] - track.P[at3(lo, POINT[name], 1)]) * (f - lo);
  };
  const turn = (r) => found.all.findIndex((x) => x[0] === r[0] && x[1] === r[1]) % 2;
  const mid = (odd) => {
    const some = rep.each.filter((x) => turn(x.rep) === odd);
    return some.length ? crossed.map((_, k) => some.reduce((s, x) => s + (height('wristR', x.at[k]) - height('wristL', x.at[k])) / 2, 0) / some.length) : null;
  };
  // what every rep does alike, and what goes the other way in every other one (a rep with a long wait in it is not used)
  const [one, two] = [0, 1].map((i) => mid((turn(found.reps[0]) + i) % 2));
  const own = one ?? two;
  const next = one && two;
  const same = own.map((v, k) => (next ? (v + next[k]) / 2 : v));
  const other = own.map((v, k) => (next ? (v - next[k]) / 2 : 0));
  const size = (list) => list.reduce((s, v, k) => s + (crossed[k] > 0 ? Math.abs(v) : 0), 0) / crossed.filter((c) => c > 0).length;
  const enough = (a, b) => size(a) > Math.max(CROSS.least, CROSS.noise * track.noise) && size(a) > CROSS.clear * size(b);
  const turns = enough(other, same);
  if (!turns && !enough(same, other)) return null;
  // the loop closes: the next rep starts as this one ends, with the arms exchanged when they take turns
  const K = frames.length - 1;
  const lift = turns ? other : same;
  const miss = lift[K] + (turns ? lift[0] : -lift[0]);
  return { lift: lift.map((v, k) => v - miss * (turns ? 0.5 : k / K - 0.5)), turns };
}

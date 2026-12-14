// The reps in a film, or the pose that is held (4.4, ARCHITECTURE §10 D67). A rep is found as what it is for the eye: the
// body leaves a pose, goes somewhere and comes back to that pose, and does so again in the same way. Nothing is assumed
// about speed, breaks between the reps or which way the movement goes, and walking into the picture, lying down before
// and getting up after are left out by themselves: they never come back, or not in the same way. The reps that are alike
// are laid over one another (each stretched in time until its poses meet: dynamic time warping) and the middle of them is
// the clean rep. Pure maths on js/film/track.js's points.

import { POINTS, at3, median, smooth } from './track.js';

/** Rules in samples of `hz`; distances are over the whole body: eleven points, so 12 is about 3 units a point (6 cm). */
export const REPS = Object.freeze({ hz: 10, least: 2, minSec: 0.4, maxSec: 20, holdSec: 5, still: 13, small: 12, phases: 64, most: 8 });

// the points that tell a pose, and how much each counts: head, shoulders, elbows, wrists, hips, knees, ankles, feet
const PARTS = [[[7, 8], 1.3], [[11], 1], [[12], 1], [[13], 1], [[14], 1], [[15], 1], [[16], 1], [[23, 24], 1.4], [[25], 1], [[26], 1],
  [[27], 1], [[28], 1], [[31], 0.7], [[32], 0.7]];
const DEPTH = 0.35;   // the model guesses the depth: it counts less

/** A pose as a row of numbers whose distances are the body's: frames × (parts × 3). */
function features(track, step) {
  const m = Math.floor((track.n - 1) / step) + 1;
  const dim = PARTS.length * 3;
  const F = new Float32Array(m * dim);
  for (let f = 0; f < m; f += 1) {
    PARTS.forEach(([points, w], i) => {
      for (let d = 0; d < 3; d += 1) {
        let s = 0;
        for (const p of points) s += track.P[at3(f * step, p, d)];
        F[f * dim + i * 3 + d] = (s / points.length) * w * (d === 2 ? DEPTH : 1);
      }
    });
  }
  return { F, m, dim };
}
const gap2 = (A, i, B, j, dim) => {
  let s = 0;
  for (let k = 0; k < dim; k += 1) s += (A[i * dim + k] - B[j * dim + k]) ** 2;
  return s;
};

/**
 * Lay series b over series a: for every step of a the steps of b that show the same pose.
 * @param {(i: number, j: number) => number} cost @param {number} n @param {number} m
 * @returns {{ mean: number, at: Float64Array }} mean: the cost a step; at: b's (fractional) step for each of a's
 */
export function warp(cost, n, m) {
  const D = new Float64Array(n * m);
  for (let i = 0; i < n; i += 1) {
    for (let j = 0; j < m; j += 1) {
      const c = cost(i, j);
      const up = i ? D[(i - 1) * m + j] + c * 0.15 : Infinity;   // standing still on one side costs a little more
      const left = j ? D[i * m + j - 1] + c * 0.15 : Infinity;
      const both = i && j ? D[(i - 1) * m + j - 1] : i || j ? Infinity : 0;
      D[i * m + j] = c + Math.min(up, left, both);
    }
  }
  const sum = new Float64Array(n);
  const count = new Float64Array(n);
  let i = n - 1;
  let j = m - 1;
  let steps = 0;
  for (;;) {
    sum[i] += j;
    count[i] += 1;
    steps += 1;
    if (!i && !j) break;
    const up = i ? D[(i - 1) * m + j] : Infinity;
    const left = j ? D[i * m + j - 1] : Infinity;
    const both = i && j ? D[(i - 1) * m + j - 1] : Infinity;
    if (both <= up && both <= left) { i -= 1; j -= 1; } else if (up <= left) i -= 1; else j -= 1;
  }
  const at = new Float64Array(n);
  for (let k = 0; k < n; k += 1) at[k] = sum[k] / count[k];
  return { mean: D[n * m - 1] / steps, at };
}

/**
 * The reps of a cleaned film, or its held pose.
 * @param {object} track cleanTrack()
 * @returns {{ kind: 'reps', reps: [number, number][], all: [number, number][], size: number, turns: boolean }|{ kind: 'hold',
 *   from: number, to: number }|{ kind: 'none' }} frames of the track; all: every movement of that size from the same pose
 *   (the other side's reps too); size: how far the body goes, over the whole body; turns: right and left take turns, and
 *   one rep here is both
 */
export function findReps(track) {
  const step = Math.max(1, Math.round(track.fps / REPS.hz));
  const { F, m, dim } = features(track, step);
  const D = new Float32Array(m * m);
  for (let i = 0; i < m; i += 1) {
    for (let j = i + 1; j < m; j += 1) {
      const d = gap2(F, i, F, j, dim);
      D[i * m + j] = d;
      D[j * m + i] = d;
    }
  }
  // what two pictures of the same pose differ by: the trembling that is left
  const least = [];
  for (let i = 0; i < m; i += 1) {
    let best = Infinity;
    for (let j = 0; j < m; j += 1) if (Math.abs(i - j) >= REPS.hz && D[i * m + j] < best) best = D[i * m + j];
    if (Number.isFinite(best)) least.push(best);
  }
  least.sort((a, b) => a - b);
  const floor = least.length ? least[Math.floor(least.length * 0.1)] : 0;
  for (let i = 0; i < D.length; i += 1) D[i] = Math.sqrt(Math.max(0, D[i] - floor));

  // how much a body holding still seems to move: a shaky film asks for a larger movement before it is one
  const still = Math.max(REPS.still, 30 * track.noise);
  const held = longestStill(D, m, track, step, still);
  const found = inTurns(bestReps(D, m), D, m);
  const frames = ([x, y]) => [x * step, Math.min(track.n - 1, y * step)];
  if (found) {
    const reps = found.reps.map(frames);
    // a small movement is one only when some part of the body really goes somewhere: the sway of a held pose does not
    if (found.size > still * 3 || reach(cleanRep(track, reps)) > 3 + 7 * track.noise) {
      return { kind: 'reps', reps, all: found.all.map(frames), size: found.size, turns: found.turns === true };
    }
  }
  return held ? { kind: 'hold', from: held.from * step, to: Math.min(track.n - 1, held.to * step) } : { kind: 'none' };
}

/** How far the part that moves the most goes from where it starts (units). */
export function reach({ R, K }) {
  let far = 0;
  for (const i of [0, 7, 8, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32]) {
    for (let k = 0; k <= K; k += 1) far = Math.max(far, Math.hypot(R[at3(k, i, 0)] - R[at3(0, i, 0)], R[at3(k, i, 1)] - R[at3(0, i, 1)]));
  }
  return far;
}

/** The longest time the body stays in one pose that is not just standing there. */
function longestStill(D, m, track, step, still) {
  const runs = [];
  let a = 0;
  for (let b = 1; b <= m; b += 1) {
    // the run [a, b) grows while its newest pose is near its middle and its start
    const mid = (a + b) >> 1;
    if (b < m && D[mid * m + b] < still && D[a * m + b] < still * 1.5) continue;
    if (b - a >= REPS.holdSec * REPS.hz) runs.push([a, b - 1]);
    while (a < b && (b >= m || D[((a + b) >> 1) * m + b] >= still || D[a * m + b] >= still * 1.5)) a += 1;
  }
  runs.sort((x, y) => (y[1] - y[0]) - (x[1] - x[0]));
  for (const [from, to] of runs) {
    if (standsThere(track, ((from + to) >> 1) * step)) continue;
    let sway = 0;
    for (let i = from; i <= to; i += 1) sway = Math.max(sway, D[((from + to) >> 1) * m + i]);
    return { from, to, sway };
  }
  return null;
}

/** Whether somebody just stands there: upright, legs straight, arms hanging. */
function standsThere(track, f) {
  const P = track.P;
  const dir = (a, b) => {
    const v = [0, 1, 2].map((d) => P[at3(f, b, d)] - P[at3(f, a, d)]);
    return Math.acos(Math.max(-1, Math.min(1, -v[1] / (Math.hypot(...v) || 1)))) / (Math.PI / 180);   // from straight down
  };
  const legs = [[23, 25], [24, 26], [25, 27], [26, 28]].every(([a, b]) => dir(a, b) < 16);
  const trunk = [[11, 23], [12, 24]].every(([a, b]) => dir(a, b) < 16);
  const arms = [[11, 13], [12, 14]].every(([a, b]) => dir(a, b) < 28) && [[13, 15], [14, 16]].every(([a, b]) => dir(a, b) < 40);
  const ears = [0, 1].map((d) => (P[at3(f, 7, d)] + P[at3(f, 8, d)] - P[at3(f, 11, d)] - P[at3(f, 12, d)]) / 2);
  return legs && trunk && arms && Math.abs(Math.atan2(ears[0], ears[1])) / (Math.PI / 180) < 20;
}

/** The movement that comes back most clearly: from which pose, how far, and the times it is done alike. */
function bestReps(D, m) {
  const cands = [];
  for (let a = 0; a < m; a += 2) {
    const row = a * m;
    for (let size = REPS.small; size < 520; size *= 1.3) {
      const out = leaves(D, row, m, size);
      if (out.length < REPS.least) continue;
      cands.push({ a, size, out, score: Math.sqrt(size) * Math.min(out.length, 5) * told(D, row, out, size, out[0][0], out[out.length - 1][1]) });
    }
  }
  cands.sort((x, y) => y.score - x.score);
  let best = null;
  for (const c of cands.slice(0, 160)) {
    if (best && c.score * 1.6 < best.score) break;
    const g = alike(D, m, c.out, c.size);
    if (g.length < REPS.least) continue;
    const first = g[0][0];
    const last = g[g.length - 1][1];
    let dwell = 0;
    for (let f = Math.max(0, first - 10); f <= Math.min(m - 1, last + 10); f += 1) if (D[c.a * m + f] < c.size * 0.14) dwell += 1;
    const spent = g.reduce((s, [x, y]) => s + y - x, 0);
    const long = spent / g.length / REPS.hz;
    const score = Math.sqrt(c.size) * Math.min(g.length, 5) * (1 + 0.02 * Math.min(g.length, 20)) * (1 + 0.25 * (dwell / (last - first + 20)))
      * (g.length === 2 && long > 8 ? 0.7 : 1) * (0.8 + 0.2 * (spent / Math.max(1, last - first))) * told(D, c.a * m, c.out, c.size, first, last);
    if (!best || score > best.score) best = { ...c, reps: g, score };
  }
  if (!best) return null;
  // the start pose itself: what the body looks like between the reps, not just near it
  const rests = [];
  best.reps.forEach(([x, y], i) => {
    const next = best.reps[i + 1]?.[0] ?? y + 5;
    if (next - y < 4 * REPS.hz) for (let f = y; f <= Math.min(m - 1, next); f += 1) rests.push(f);
    if (!i) for (let f = Math.max(0, x - 4); f <= x; f += 1) rests.push(f);
  });
  const cost = (f) => rests.reduce((s, g) => s + D[f * m + g], 0);
  const home = rests.reduce((p, f) => (cost(f) < cost(p) ? f : p), rests[0]);
  let size = median(best.reps.map(([x, y]) => peak(D, home * m, x, y)));
  let out = leaves(D, home * m, m, size);
  let reps = alike(D, m, out, size);
  let row = home * m;
  if (reps.length < best.reps.length) { ({ out, reps } = best); row = best.a * m; size = median(reps.map(([x, y]) => peak(D, row, x, y))); }
  const all = out.map((r, i) => edges(D, row, m, r, size, out[i - 1]?.[1] ?? 0, out[i + 1]?.[0] ?? m - 1));
  return { reps: reps.map((r) => all[out.indexOf(r)]), all, size, off: reps.off };
}
/** The share of the time from the first rep to the last that such movements tell: the body does one of them (the other
 * side's too) or waits in the start pose. When it does something else in between, this is only a part of the rep. */
function told(D, row, out, size, first, last) {
  let n = out.reduce((s, [x, y]) => s + (x >= first && y <= last ? y - x - 1 : 0), 0);
  for (let f = first; f <= last; f += 1) if (D[row + f] < size * 0.3) n += 1;
  return Math.min(1, n / Math.max(1, last - first + 1));
}
const peak = (D, row, x, y) => {
  let p = 0;
  for (let f = x; f <= y; f += 1) p = Math.max(p, D[row + f]);
  return p;
};

/** Two movements that take turns (right, left, right, left) are one rep together: the figure shows both sides. */
function inTurns(found, D, m) {
  if (!found) return null;
  const { all, reps, size } = found;
  const first = all.indexOf(reps[0]);
  const last = all.indexOf(reps[reps.length - 1]);
  const pairs = [];
  for (let i = first; i <= last; i += 1) {
    const own = reps.includes(all[i]);
    if (own !== ((i - first) % 2 === 0)) return found;
    if (own && all[i + 1]) pairs.push([all[i], all[i + 1]]);
  }
  const other = pairs.map(([, b]) => b);
  const long = (list) => median(list.map(([x, y]) => y - x));
  if (pairs.length < REPS.least || pairs.some(([a, b]) => b[0] - a[1] > 1.5 * REPS.hz)) return found;
  if (alike(D, m, other, size).length < Math.max(2, other.length * 0.6) || Math.abs(Math.log(long(other) / long(reps))) > 1.05) return found;
  return { ...found, reps: pairs.map(([a, b]) => [a[0], b[1]]), turns: true };
}

/** The times the body leaves a pose by about `size` and comes back to it. */
function leaves(D, row, m, size) {
  const near = size * 0.3;
  const far = size * 0.78;
  const out = [];
  let from = -1;
  let top = 0;
  for (let f = 0; f < m; f += 1) {
    const d = D[row + f];
    if (d < near) {
      if (from >= 0 && top > far) {
        const sec = (f - from) / REPS.hz;
        if (top < size * 1.42 && sec >= REPS.minSec && sec <= REPS.maxSec) out.push([from, f]);
      }
      from = f;
      top = 0;
    } else top = Math.max(top, d);
  }
  return out;
}

/** The largest group of movements that look the same. */
function alike(D, m, out, size) {
  const few = out.length > 24 ? out.slice(0, 24) : out;
  const n = few.length;
  const same = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let i = 0; i < n; i += 1) {
    for (let j = i + 1; j < n; j += 1) {
      const [a, b] = few[i];
      const [c, d] = few[j];
      const ratio = (b - a) / (d - c);
      const cost = ratio > 2.6 || ratio < 0.38 ? Infinity : warp((x, y) => D[(a + x) * m + c + y], b - a + 1, d - c + 1).mean;
      same[i][j] = cost;
      same[j][i] = cost;
    }
  }
  const limit = size * 0.2 + 4;
  let best = [];
  let bestCost = Infinity;
  for (let i = 0; i < n; i += 1) {
    const group = few.filter((_, j) => same[i][j] < limit);
    const cost = same[i].reduce((s, v) => s + (v < limit ? v : 0), 0) / Math.max(1, group.length - 1);
    if (group.length > best.length || (group.length === best.length && cost < bestCost)) {
      best = group;
      bestCost = cost;
    }
  }
  best.off = bestCost / size;   // how unlike they are, as a share of the movement
  return best;
}

/** A movement's own start and end inside the rests beside it: the last moment in the pose before, the first one after. */
function edges(D, row, m, [x, y], size, before, after) {
  const low = Math.max(size * 0.08, 2.5);
  const rest = (a, b) => {
    let d = Infinity;
    for (let f = a; f <= b; f += 1) d = Math.min(d, (D[row + Math.max(a, f - 1)] + D[row + f] + D[row + Math.min(b, f + 1)]) / 3);
    return d + low;
  };
  const a0 = Math.max(0, before, x - 2 * REPS.hz);
  const b1 = Math.min(m - 1, after, y + 2 * REPS.hz);
  let a = x;
  for (const limit = rest(a0, x); a > a0 && D[row + a] > limit;) a -= 1;
  let b = y;
  for (const limit = rest(y, b1); b < b1 && D[row + b] > limit;) b += 1;
  // a moment of the rest itself on either side, so the loop starts and ends in the pose
  return [Math.max(0, a - Math.min(2, (a - before) >> 1)), Math.min(m - 1, b + Math.min(2, (after - b) >> 1))];
}

/**
 * The clean rep: the reps laid over one another, the middle of them point by point, closed to a loop.
 * @param {object} track @param {[number, number][]} reps
 * @returns {{ R: Float64Array, K: number, ms: number, spread: number, each: { rep: [number, number], at: Float64Array }[] }}
 *   R: K + 1 phases × 33 × 3, the last one the first again; ms: how long one takes; spread: how far the reps lie apart
 *   (units); each: the reps it was made from, and the film's frame (with its fraction) for every phase
 */
export function cleanRep(track, reps) {
  const { F, dim } = features(track, 1);
  const lens = reps.map(([a, b]) => b - a);
  const usual = median(lens);
  // the rep that is most like the others in length leads; more than `most` add nothing
  const near = reps.filter((_, i) => Math.abs(Math.log(lens[i] / usual)) < 0.45);   // one with a long wait in it says nothing about the pace
  const order = (near.length >= 2 ? near : reps).map((r) => [r, Math.abs(r[1] - r[0] - usual)]).sort((p, q) => p[1] - q[1])
    .map(([r]) => r).slice(0, REPS.most);
  const [a, b] = order[0];
  const n = b - a + 1;
  const maps = order.map(([c, d], i) => {
    if (!i) return { c, at: Float64Array.from({ length: n }, (_, k) => k), long: n - 1 };
    const { at } = warp((x, y) => Math.sqrt(gap2(F, a + x, F, c + y, dim)), n, d - c + 1);
    const even = smooth(at, 2);
    even[0] = 0;
    even[n - 1] = d - c;
    for (let k = 1; k < n; k += 1) even[k] = Math.max(even[k], even[k - 1]);
    return { c, at: even, long: d - c };
  });
  const phase = new Float64Array(n);
  for (let k = 0; k < n; k += 1) phase[k] = maps.reduce((s, mp) => s + mp.at[k] / Math.max(1, mp.long), 0) / maps.length;
  const pick = (f, i, d) => {
    const lo = Math.min(track.n - 1, Math.floor(f));
    const hi = Math.min(track.n - 1, lo + 1);
    return track.P[at3(lo, i, d)] + (track.P[at3(hi, i, d)] - track.P[at3(lo, i, d)]) * (f - lo);
  };
  // where each rep is done in the room: a step aside between two reps must not blur them
  const off = maps.map((mp) => [0, 2].map((d) => {
    const all = [];
    for (let k = 0; k < n; k += 3) for (const i of [11, 12, 23, 24, 25, 26, 27, 28]) all.push(pick(mp.c + mp.at[k], i, d) - pick(a + k, i, d));
    return median(all);
  }));
  const mid = new Float64Array(n * POINTS * 3);
  let spread = 0;
  for (let k = 0; k < n; k += 1) {
    for (let i = 0; i < POINTS; i += 1) {
      for (let d = 0; d < 3; d += 1) {
        const vs = maps.map((mp, r) => pick(mp.c + mp.at[k], i, d) - (d === 1 ? 0 : off[r][d === 0 ? 0 : 1])).sort((p, q) => p - q);
        const cut = vs.length >= 4 ? Math.floor(vs.length / 4) : 0;   // the middle half, so one odd rep does not pull
        const kept = vs.slice(cut, vs.length - cut);
        mid[at3(k, i, d)] = kept.reduce((s, v) => s + v, 0) / kept.length;
        if (d < 2 && i >= 11) spread += Math.abs(vs[vs.length - 1] - vs[0]);
      }
    }
  }
  const K = REPS.phases;
  const R = new Float64Array((K + 1) * POINTS * 3);
  const each = order.map((r) => ({ rep: r, at: new Float64Array(K + 1) }));
  let j = 0;
  for (let k = 0; k <= K; k += 1) {
    const want = phase[0] + ((phase[n - 1] - phase[0]) * k) / K;
    while (j < n - 2 && phase[j + 1] < want) j += 1;
    const s = phase[j + 1] > phase[j] ? Math.max(0, Math.min(1, (want - phase[j]) / (phase[j + 1] - phase[j]))) : 0;
    for (let i = 0; i < POINTS; i += 1) {
      for (let d = 0; d < 3; d += 1) R[at3(k, i, d)] = mid[at3(j, i, d)] + (mid[at3(j + 1, i, d)] - mid[at3(j, i, d)]) * s;
    }
    maps.forEach((mp, r) => { each[r].at[k] = mp.c + mp.at[j] + (mp.at[j + 1] - mp.at[j]) * s; });
  }
  // the loop closes: what start and end still differ by is spread over the rep
  for (let i = 0; i < POINTS; i += 1) {
    for (let d = 0; d < 3; d += 1) {
      const miss = R[at3(K, i, d)] - R[at3(0, i, d)];
      for (let k = 0; k <= K; k += 1) R[at3(k, i, d)] -= miss * (k / K - 0.5);
    }
  }
  return { R, K, ms: (median(lens) * 1000) / track.fps, spread: spread / (n * 22 * 2), each };
}

/** The held pose: the middle of every point over the still time. @returns {Float64Array} 33 × 3 */
export function heldPose(track, from, to) {
  const cut = Math.floor((to - from) * 0.15);
  const out = new Float64Array(POINTS * 3);
  for (let i = 0; i < POINTS; i += 1) {
    for (let d = 0; d < 3; d += 1) {
      const all = [];
      for (let f = from + cut; f <= to - cut; f += 1) all.push(track.P[at3(f, i, d)]);
      out[i * 3 + d] = median(all);
    }
  }
  return out;
}

// The clean rep as a movement of the figure (4.4, ARCHITECTURE §10 D67): the directions of every limb, what touches the
// floor and what stays on its spot, the mannequin fitted to both (js/film/solve.js), and from its many phases the few
// poses that tell the movement (js/core/moves.js has the format). Pure maths, phase by phase.

import { B, FOOT, FRONT, norm, outline, solve, util } from '../figure/rig.js';
import { armsExchanged, MAT_H, poseAt } from '../figure/move.js';
import { TRACK, smooth } from './track.js';
import { PADS, least, points, wrap } from './solve.js';

const RAD = Math.PI / 180;
const S = ['N', 'F'];
const SEG = Object.freeze({ th: ['hip', 'knee', B.thigh], sh: ['knee', 'ankle', B.shin], ua: ['sho', 'elbow', B.uarm], fa: ['elbow', 'wrist', B.farm] });
const LEG = ['th', 'sh', 't1', 't2'];
const ARM = ['ua', 'fa', 'u1', 'u2'];
const FOOT_LIES = 4.05;   // the foot's points heel → toe tip lean by this when the sole is flat
const EAR_FORWARD = 7;    // the ears sit in front of the shoulders
const THORAX = 0.567;     // the share of a bent spine that the line from the hips to the shoulders turns by
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const mean = (list) => list.reduce((s, v) => s + v, 0) / (list.length || 1);
const spanOf = (list) => Math.max(...list) - Math.min(...list);
const quantile = (list, q) => {
  const a = [...list].sort((x, y) => x - y);
  return a[Math.min(a.length - 1, Math.max(0, Math.round((a.length - 1) * q)))];
};
/** 0 below `lo`, the value itself above `hi`, a straight way between. */
const soft = (v, lo, hi) => Math.sign(v) * (Math.abs(v) <= lo ? 0 : Math.abs(v) >= hi ? Math.abs(v) : (hi * (Math.abs(v) - lo)) / (hi - lo));
/** How far a knee or an elbow is bent, -90 to 270: a fully folded one stays positive. */
const bent = (a) => ((((a + 90) % 360) + 360) % 360) - 90;
const share = (list) => list.filter(Boolean).length / list.length;

/** A loop of numbers smoothed over its neighbours. */
function ring(list, sigma) {
  const n = list.length;
  if (n < 5) return [...list];
  const wide = smooth(Float64Array.from({ length: 3 * n }, (_, i) => list[i % n]), sigma);
  return Array.from({ length: n }, (_, i) => wide[n + i]);
}
/** Directions over a loop, without jumps of 360; `winds`: whole turns from one end to the other. */
function unroll(list) {
  const out = [list[0]];
  for (let i = 1; i < list.length; i += 1) out.push(out[i - 1] + wrap(list[i] - out[i - 1]));
  const winds = Math.round((out[out.length - 1] + wrap(list[0] - out[out.length - 1]) - out[0]) / 360);
  return { out, winds };
}
/** Whether a loop of numbers leaps from one phase to the next. */
const jumps = (list) => list.some((v, k) => Math.abs(v - list[(k + 1) % list.length]) > 120);
/** Directions over a loop in which the ones that are not clear lie between the clear ones around them, the short way. */
function across(list, clear) {
  const n = list.length;
  return list.map((v, k) => {
    if (clear[k]) return v;
    let a = 1;
    let b = 1;
    while (!clear[(k - a + n) % n]) a += 1;
    while (!clear[(k + b) % n]) b += 1;
    const from = list[(k - a + n) % n];
    return from + (wrap(list[(k + b) % n] - from) * a) / (a + b);
  });
}

/** An arm is drawn straight that bends less than `bend` degrees on the whole and `most` at times, and points out of the
 * picture by `lean` or more for a while: there a little bend looks like a lot (js/film/body.js armsOf()). Less than `like`
 * is enough when the nearest exercise of the catalogue keeps its arms straight, and nothing when the film shows an exercise
 * that bends them: an elbow that comes toward the viewer looks straight too. */
const STRAIGHT = Object.freeze({ bend: 33, most: 80, lean: 45, like: 45 });

/**
 * A straight arm's way as the rig says it: an angle in the picture and a tilt out of it. An arm that swings past the point
 * where it points right at the viewer goes on to the other side: its angle stays as it is and the tilt goes on past 90,
 * instead of the angle turning round in a moment.
 * @param {number[][]} way directions of length 1, phase by phase
 * @returns {{ a: number[], tilt: number[], share: number[] }}
 */
function swing(way) {
  const n = way.length;
  const v = [0, 1, 2].map((d) => ring(way.map((x) => x[d]), 1));
  const flat = v[0].map((x, k) => Math.hypot(x, v[1][k]));
  const dir = v[0].map((x, k) => Math.atan2(v[1][k], x) / RAD);
  let a = unroll(dir).out;
  const clear = flat.map((f, k) => f > 0.4 * Math.hypot(f, v[2][k]));
  if (n > 4 && clear.includes(true) && runs(clear.map((c) => !c)).every(([from, to]) => to - from < 0.35 * n)) {
    // each time it passes the viewer the angle is kept; once round the loop it has to be back on its own side
    const first = clear.indexOf(true);
    let over = 0;
    const kept = [...dir];
    for (let i = 1, last = first; i <= n; i += 1) {
      const k = (first + i) % n;
      if (!clear[k]) continue;
      if (!clear[(k + n - 1) % n] && Math.abs(wrap(dir[k] - dir[last])) > 110) over = 180 - over;
      if (i < n) kept[k] = dir[k] + over;
      last = k;
    }
    if (!over) a = unroll(across(kept, clear)).out;
  }
  // the side on which the arm is seen at its longest is the one it belongs to
  const long = flat.indexOf(Math.max(...flat));
  if (Math.abs(wrap(a[long] - dir[long])) > 90) a = a.map((x) => x + 180);
  const tilt = a.map((x, k) => Math.atan2(v[2][k], v[0][k] * Math.cos(x * RAD) + v[1][k] * Math.sin(x * RAD)) / RAD);
  return { a, tilt, share: tilt.map((t) => Math.max(0.12, Math.abs(Math.cos(t * RAD)))) };
}

// ── what the film shows ─────────────────────────────────────────────────────────────────────────────────────────────

/** The directions of the body's parts in every phase: a the angle, flat the length seen, tilt out of the picture. */
function measure(frames, front, trunkLen) {
  const n = frames.length;
  const dir = (a, b, size = 0) => {
    const raw = [0, 1, 2].map((d) => frames.map((f) => b(f)[d] - a(f)[d]));
    const v = raw.map((list) => ring(list, 0.8));
    const far = raw.map((list) => ring(list, 3));
    const flat = v[0].map((x, k) => Math.hypot(x, v[1][k]));
    // a limb that points at the viewer has no clear direction in the picture: its neighbours tell it
    const pick = (d, k) => (size && n > 4 && flat[k] < 0.35 * size ? far : v)[d][k];
    let { out, winds } = unroll(flat.map((_, k) => Math.atan2(pick(1, k), pick(0, k)) / RAD));
    // a whole turn (a big arm circle) is seen all the way round: a limb that points at the viewer spins with every tremble
    if (winds && Math.min(...flat) < 0.12 * size) {
      const clear = flat.map((f) => f > 0.45 * size);
      const one = Math.atan2(mean(v[1]), mean(v[0])) / RAD;
      ({ out, winds } = unroll(clear.includes(true) ? across(out, clear) : flat.map(() => one)));
    }
    return { a: out, flat, z: v[2], winds, long: flat.map((f, k) => Math.hypot(f, 0.7 * v[2][k])) };
  };
  const m = { trunk: dir((f) => f.hip, (f) => f.sho), head: dir((f) => f.sho, (f) => f.ear), hips: dir((f) => f.N.hip, (f) => f.F.hip),
    shos: dir((f) => f.N.sho, (f) => f.F.sho) };
  for (const s of S) {
    const at = (name) => (f) => (!front && name === 'hip' ? f.hip : f[s][name]);
    m[s] = { ft: dir(at('heel'), at('toe')), ha: dir(at('wrist'), at('hand')) };
    for (const [k, [a, b, size]] of Object.entries(SEG)) m[s][k] = dir(at(a), at(b), size);
  }
  for (const [k, [, , size]] of Object.entries(SEG)) {
    const real = clamp(quantile([...m.N[k].long, ...m.F[k].long], n > 4 ? 0.85 : 1), 0.87 * size, 1.15 * size);
    for (const s of S) {
      // how far it points out of the picture: its length in the picture says how much, the depth says which way
      m[s][k].tilt = m[s][k].flat.map((f, i) => {
        const short = Math.acos(clamp(f / real, 0, 1)) / RAD;
        const deep = Math.asin(clamp(m[s][k].z[i] / real, -1, 1)) / RAD;
        return Math.sign(deep) * Math.min(0.5 * (short + Math.abs(deep)), short + 8, Math.abs(deep) + 20);
      });
      m[s][k].share = m[s][k].flat.map((f) => clamp(f / real, 0.12, 1));
    }
  }
  m.long = Math.max(26, trunkLen || 0, quantile(m.trunk.flat, 0.95));
  return m;
}

/** How much the far side's directions count beside the near one's, 0 to 1, where both do the same: a hidden limb is only guessed. */
function farShare(frames, parts) {
  const [N, F] = S.map((s) => Math.max(0.1, mean(parts.map((p) => frames[0][s][p][3] ?? 1))) ** 2);
  return F / (N + F);
}

/** Whether both sides do the same at the same time. */
function alikeSides(m, keys, front, limit) {
  let off = 0;
  let n = 0;
  for (const k of keys) {
    m.N[k].a.forEach((a, i) => {
      const w = Math.min(m.N[k].share[i], m.F[k].share[i]) ** 2;
      off += Math.abs(wrap(a - (front ? -180 - m.F[k].a[i] : m.F[k].a[i]))) * w;
      n += w;
    });
  }
  return off / Math.max(1e-6, n) < limit;
}

// ── what touches ────────────────────────────────────────────────────────────────────────────────────────────────────

// how high the body's points sit when their part lies on the floor, and from what height on it clearly does not
const LOW = Object.freeze({ heel: 2.4, toe: 1.4, knee: 3.9, wrist: 2.8, elbow: 3.2, hip: 6.6, sho: 5.8, ear: 7.8 });
const NEAR = Object.freeze({ heel: 2.6, toe: 2.6, knee: 2.2, wrist: 2.6, elbow: 2.2, hip: 2.6, sho: 2.6, ear: 2.4 });

/**
 * What is on the floor in every phase, and how high the floor lies in the film.
 * @param {{ legs: boolean, arms: boolean }} same both sides alike: then both touch or neither
 * @param {(part: string, s: string, k: number) => boolean} can whether a part can carry there at all
 */
function contacts(frames, front, lying, same, can) {
  const n = frames.length;
  const pick = {};
  for (const s of S) for (const p of ['heel', 'toe', 'knee', 'wrist', 'elbow']) pick[p + s] = [p, (f) => f[s][p]];
  if (front && lying) {
    const low = mean(frames.map((f) => f.N.hip[1] - f.F.hip[1])) < 0 ? 'N' : 'F';
    pick[`hip${low}`] = ['hip', (f) => f[low].hip];
    pick[`sho${low}`] = ['sho', (f) => [f[low].sho[0], f[low].sho[1] + 2]];
  } else if (!front) {
    pick.pelvis = ['hip', (f) => f.hip];
    pick.chest = ['sho', (f) => f.sho];
  }
  pick.head = ['ear', (f) => f.ear];
  const gap = {};
  for (const [name, [kind, at]] of Object.entries(pick)) gap[name] = ring(frames.map((f) => at(f)[1] - LOW[kind]), 0.6);
  for (const [p, alike] of [['heel', same.legs], ['toe', same.legs], ['knee', same.legs], ['wrist', same.arms], ['elbow', same.arms]]) {
    if (alike) gap[`${p}N`] = gap[`${p}F`] = gap[`${p}N`].map((g, k) => (g + gap[`${p}F`][k]) / 2);
  }
  // the floor: first by what is lowest, then by everything that is about that low. Only what the tracker saw well tells
  // it: where an arm behind the body is, it guesses, and one guessed too low would lift the whole body off the mat
  const sure = (name) => pick[name][1](frames[0])[3] ?? 1;
  const told = Object.keys(pick).filter((name) => sure(name) >= 0.5).map((name) => gap[name]);
  const all = told.flat();
  let floor = quantile(Array.from({ length: n }, (_, k) => Math.min(...told.map((g) => g[k]))), 0.35) + 0.6;
  for (let i = 0; i < 3; i += 1) floor = mean(all.filter((g) => g - floor > -3 && g - floor < 2.2));
  const on = {};
  for (const [name, [kind]] of Object.entries(pick)) {
    const near = gap[name].filter((g) => g - floor < NEAR[kind]);
    // a hand the tracker hardly saw is not taken for planted, unless the other one does the same
    const guessed = /^(wrist|elbow)/.test(name) && !same.arms && sure(name) < TRACK.sure;
    if (guessed || near.length < n * 0.04) { on[name] = new Array(n).fill(false); continue; }
    const own = clamp(quantile(near, 0.2), floor - 2.6, floor + NEAR[kind]);
    on[name] = mend(gap[name].map((g, k) => g - own < 1.8 && g - floor < NEAR[kind] + 0.8 && can(kind, name.slice(-1), k)), Math.max(1, Math.round(n / 20)));
  }
  return { on, floor };
}

/** Short gaps and short touches out of a loop of yes and no. */
function mend(list, least) {
  const n = list.length;
  if (n < 5 || list.every((v) => v === list[0])) return list;
  const out = [...list];
  for (const want of [true, false]) {
    for (const [a, b] of runs(out.map((v) => v !== want))) if (b - a + 1 <= least) for (let k = a; k <= b; k += 1) out[k % n] = want;
  }
  return out;
}

/** The stretches of a loop where `list` is true, as [first, last] with last possibly past the end. */
function runs(list) {
  const n = list.length;
  if (list.every(Boolean)) return [[0, n - 1]];
  const out = [];
  for (let k = 0; k < n; k += 1) {
    if (!list[k] || list[(k + n - 1) % n]) continue;
    let e = k;
    while (list[(e + 1) % n]) e += 1;
    out.push([k, e]);
  }
  return out;
}
/** A list's values over a run. */
const over = (list, from, to) => Array.from({ length: to - from + 1 }, (_, i) => list[(from + i) % list.length]);

// ── the back, the feet and the hands ────────────────────────────────────────────────────────────────────────────────

/** How much the back bends and the chest turns in every phase, and the direction of the trunk at the hips. */
function backOf(m, front, lying, on) {
  const n = m.trunk.a.length;
  const chord = m.trunk.a;
  if (front) {
    // the hips' line, the shoulders' line and the line between them have to agree on one trunk and one side bend
    const sp = [];
    for (let k = 0; k < n; k += 1) {
      const hips = wrap(m.hips.a[k] + 90 - chord[k]);
      const shos = wrap(m.shos.a[k] + 90 - chord[k]);
      // least squares of a = hips (weight 1), a - sp = shos (2), a - 0.567 sp = 0 (6)
      const [w1, w2, w3] = [1, 2, 6];
      const A = w1 + w2 + w3;
      const C = -(w2 + w3 * THORAX);
      const D = w2 + w3 * THORAX * THORAX;
      sp.push((A * (-w2 * shos) - C * (w1 * hips + w2 * shos)) / (A * D - C * C));
    }
    const even = ring(sp, 1.2).map((v) => clamp(soft(v, 9, 18), -40, 40));
    const turned = m.shos.flat.map((f, k) => Math.atan2(m.shos.z[k], Math.max(0.1, f)) / RAD);
    return { sp: even, tw: ring(turned, 1.2).map((v) => clamp(soft(v, 24, 38), -80, 80)), tr: chord.map((a, k) => a + THORAX * even[k]) };
  }
  const sp = new Array(n).fill(0);
  const hips = share(on.pelvis) > 0.75;
  const supine = lying && Math.cos(mean(chord) * RAD) < 0;
  const thigh = (k) => (Math.abs(wrap(m.N.th.a[k] - chord[k])) + Math.abs(wrap(m.F.th.a[k] - chord[k]))) / 2;   // 180: in line
  for (let k = 0; k < n; k += 1) {
    const a = wrap(chord[k]);
    const rise = supine ? 184 - ((a + 360) % 360) : a;
    const head = wrap(chord[k] - (m.head.a[k] + EAR_FORWARD));   // + the head hangs forward of the trunk's line
    if (hips && lying && !supine && thigh(k) > 120) {
      sp[k] = rise > 3 ? -Math.min(28, 1.5 * (rise - 1)) : 0;   // on the belly: it arches
      continue;
    }
    // no point lies on the back itself: the head hanging forward tells a round back, hips and shoulders coming closer
    // confirm it. A wrong guess changes the curve of the back only, hips and shoulders stay where the film shows them
    const round = soft(Math.min(0.72 * head, 42), 12, 20) * clamp((m.long - m.trunk.flat[k] + 0.8) / 1.6, 0, 1);
    // on the back, the hips down: what lifts the shoulders first is a curl, further up the back gets straight
    const curl = hips && supine && rise > 4 && rise < 100
      ? Math.min(42, 1.7 * (rise - 2)) * (rise > 45 ? Math.max(0.15, 1 - (rise - 45) / 50) : 1) * clamp(0.4 + head / 30, 0.4, 1) : 0;
    // and a hip does not fold further than this: the rest comes from the back
    const fold = (Math.max(...S.map((s) => (m[s].th.share[k] > 0.7 ? wrap(m[s].th.a[k] - chord[k] + 180) : 0))) - 140) / THORAX;
    sp[k] = clamp(Math.max(round, curl, fold), 0, 46);
  }
  const even = ring(sp, 1.2);
  const tr = chord.map((a, k) => a + THORAX * even[k]);
  // the near shoulder before the far one: the chest is turned
  const turned = m.shos.flat.map((f, k) => {
    const ahead = -f * Math.cos((m.shos.a[k] - (tr[k] - even[k] - 90)) * RAD);
    return Math.asin(clamp(ahead / (2 * FRONT.shoW), -1, 1)) / RAD;
  });
  return { sp: even, tw: ring(turned, 1.2).map((v) => clamp(soft(v, 11, 20), -80, 80)), tr };
}

/** The part of a foot that touches first when it comes down at an angle: the heel, the toes or (the foot's back down) the ankle. */
const PAD_OF = Object.freeze({ heel: FOOT.heelC, toe: FOOT.toeC, ankle: [0, 0] });
const HEEL_TO_TOE = FOOT.toeC[0] - FOOT.heelC[0];
function padOf(a) {
  let best = 'toe';
  let low = Infinity;
  for (const pad of ['toe', 'heel', 'ankle']) {
    const y = util.loc([0, 0], a, ...PAD_OF[pad])[1] - PADS[pad];
    if (y < low - 0.01) { low = y; best = pad; }
  }
  return best;
}

/** One foot over the loop: its direction, and the spots it stands on. */
function footOf(frames, m, on, s, front) {
  const n = frames.length;
  const heel = on[`heel${s}`];
  const toe = on[`toe${s}`];
  const raw = m[s].ft.a.map((a) => a + FOOT_LIES);
  const flat = raw.map((a, k) => heel[k] && toe[k] && (front || Math.abs(wrap(a)) < 24));
  const a = raw.map((v, k) => (front ? (toe[k] && !heel[k] ? -22 : 0) : flat[k] ? v - wrap(v) : v));
  // from lying flat to lifted without a step; on the toes alone the heel is up, on the heel alone the toes are
  const even = ring(a, 0.9).map((v, k) => {
    if (flat[k]) return a[k];
    const down = Math.sin(v * RAD);
    return front || toe[k] === heel[k] || (toe[k] ? down <= 0 : down >= 0) ? v : v - wrap(Math.cos(v * RAD) > 0 ? v : v - 180);
  });
  const list = [];
  for (const [from, to] of runs(heel.map((v, k) => v || toe[k]))) {
    // a foot rolls from the heel to the toes: in every phase the part that is down carries, and all share one spot
    const x = Array.from({ length: to - from + 1 }, (_, i) => { const k = (from + i) % n; return toe[k] ? frames[k][s].toe[0] : frames[k][s].heel[0] + FOOT.tip[0] - FOOT.heelC[0]; });
    list.push({ from, to, slides: spanOf(x) > 6 });
  }
  return { a: even, runs: list, touches: list.length > 0, flatAll: flat.every(Boolean) };
}

/** One hand: where it is planted, on the floor or on something higher. */
function handOf(frames, on, s, floor) {
  const n = frames.length;
  const at = frames.map((f) => f[s].wrist);
  const x = at.map((p) => p[0]);
  const y = at.map((p) => p[1]);
  const list = runs(on[`wrist${s}`]).map(([from, to]) => ({ from, to, y: 0, slides: spanOf(over(x, from, to)) > 5 }));
  if (!list.length && n > 1) {
    const moves = Math.max(...['sho', 'hip'].flatMap((p) => [0, 1].map((d) => spanOf(frames.map((f) => f[p][d])))));
    if (moves > 6 && spanOf(x) < 4 && spanOf(y) < 4 && y[0] - floor > 10) return { runs: [{ from: 0, to: n - 1, y: null, slides: false }], held: true, down: false };
  }
  return { runs: list, held: list.some((r) => !r.slides && r.to - r.from + 1 > n * 0.3), down: share(on[`wrist${s}`]) > 0.06 };
}

// ── the mannequin fitted ────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Fit the rig to the frames.
 * @param {object[]} frames bodyFrames(): one for each phase of a loop, or a single held pose
 * @param {{ view: 'side'|'front', trunkLen?: number, arms?: ReturnType<typeof import('./body.js').armsOf>|null,
 *   likely?: 'straight'|'bent'|null, cross?: ReturnType<typeof import('./body.js').overOf> }} o trunkLen: the trunk's
 *   length when it was seen straight; arms: how they point as a whole; likely: what the nearest exercise does with its
 *   arms; cross: which arm goes over where they cross
 * @returns {{ n: number, front: boolean, c: Record<string, number[]>, pin: string|null, flat: string|null, mat: boolean,
 *   same: { legs: boolean, arms: boolean }, bench: number[]|null, spots: object[], turns: boolean }} c: every channel of
 *   js/core/moves.js, phase by phase, the floor at 0; turns: the next rep has the arms exchanged
 */
export function fitBody(frames, { view, trunkLen = 0, arms = null, likely = null, cross = null }) {
  const front = view === 'front';
  const n = frames.length;
  const m = measure(frames, front, trunkLen);
  const lying = mean(m.trunk.a.map((a) => Math.abs(Math.sin(a * RAD)))) < 0.55;
  const same = { legs: alikeSides(m, ['th', 'sh'], front, 13), arms: alikeSides(m, ['ua', 'fa'], front, 17) };
  // limbs that point at the viewer: their end is not where the picture plane could hold it
  const steep = (s) => !front && quantile([...m[s].th.tilt, ...m[s].sh.tilt].map(Math.abs), 0.8) > 42;
  const aside = (s) => !front && quantile(m[s].ua.z.map((z, k) => Math.abs(z + m[s].fa.z[k])), 0.8) > 0.55 * (B.uarm + B.farm);
  const points3 = { legs: Object.fromEntries(S.map((s) => [s, steep(s)])), arms: Object.fromEntries(S.map((s) => [s, aside(s)])) };
  const { on, floor } = contacts(frames, front, lying, same, (part, s, k) => {
    if (part === 'wrist' || part === 'elbow') return !points3.arms[s];
    if (part !== 'knee') return !(part === 'heel' || part === 'toe') || !points3.legs[s];
    // somebody kneels on the front of the knee: a leg stretched out on the floor rests on its heel
    return !points3.legs[s] && (front || Math.min(Math.cos(m[s].th.a[k] * RAD), Math.cos(m[s].sh.a[k] * RAD)) < -0.3);
  });
  const back = backOf(m, front, lying, on);
  const even = front && same.legs && same.arms && mean(back.tr.map((a) => Math.abs(a - 90))) < 5 && back.sp.every((v) => !v);   // its own mirror image
  const feet = {};
  const hands = {};
  for (const s of S) {
    feet[s] = footOf(frames, m, on, s, front);
    hands[s] = handOf(frames, on, s, floor);
  }

  // which limbs are led by their end (held in place, or on a path) and which by their directions
  const legEnd = {};
  const armEnd = {};
  const stays = {};
  for (const s of S) {
    const knee = share(on[`knee${s}`]);
    legEnd[s] = !front && feet[s].touches && knee <= 0.4 && !(lying && knee > 0) && !points3.legs[s];
    stays[s] = !front && hands[s].held && !points3.arms[s] && share(on[`elbow${s}`]) < 0.5;
    armEnd[s] = stays[s] || m[s].ua.winds !== 0 || m[s].fa.winds !== 0;
  }
  if (same.legs) legEnd.N = legEnd.F = legEnd.N && legEnd.F;
  if (same.arms) {
    stays.N = stays.F = stays.N || stays.F;
    armEnd.N = armEnd.F = armEnd.N || armEnd.F;
  }

  // an arm that stays straight is one line, whatever its elbow looks like while it points at the viewer; its two bones
  // may seem to turn all the way round there, the arm as a whole tells whether it does (then its hand leads it)
  const line = {};
  for (const s of S) {
    if (!arms || stays[s] || likely === 'bent') continue;
    const of = (name) => mean((same.arms ? S : [s]).map((q) => arms[q][name]));
    if (of('bend') >= (likely === 'straight' ? STRAIGHT.like : STRAIGHT.bend) || of('most') >= STRAIGHT.most || of('lean') <= STRAIGHT.lean) continue;
    const one = swing(arms[s].way.slice(0, n));
    if (!jumps(one.a) && !jumps(one.tilt)) line[s] = one;
  }
  const straight = S.filter((s) => (same.arms ? line.N && line.F : line[s]));
  for (const s of straight) {
    const one = line[s];
    armEnd[s] = false;
    // both arms alike: the far one's way is told from the same side as the near one's
    if (s === 'F' && same.arms && mean(one.a.map((a, k) => Math.abs(wrap((front ? -180 - a : a) - m.N.ua.a[k])))) > 90) {
      one.a = one.a.map((a) => a + 180);
      one.tilt = one.tilt.map((t) => (t < 0 ? -180 : 180) - t);
    }
    for (const k of ['ua', 'fa']) Object.assign(m[s][k], one);
  }

  const tilt = (s, k, i) => {
    if (LEG.includes(k) ? legEnd[s] : armEnd[s]) return 0;
    const t = m[s][k].tilt[i];
    const [lo, hi] = front ? [13, 24] : [22, 34];
    return Math.abs(t) > 90 ? Math.sign(t) * 180 - soft(Math.sign(t) * 180 - t, lo, hi) : soft(t, lo, hi);
  };
  const start = Array.from({ length: n }, (_, k) => {
    const st = { x: frames[k].hip[0], y: frames[k].hip[1] - floor, tr: back.tr[k], sp: back.sp[k], nk: 0, tw: back.tw[k] };
    for (const s of S) {
      st[s] = { th: m[s].th.a[k], sh: m[s].sh.a[k], ua: m[s].ua.a[k], fa: m[s].fa.a[k], ft: feet[s].a[k],
        t1: tilt(s, 'th', k), t2: tilt(s, 'sh', k), u1: tilt(s, 'ua', k), u2: tilt(s, 'fa', k) };
    }
    const one = (keys, far) => {
      for (const i of [0, 1]) {
        st.N[keys[i]] += wrap((front ? -180 - st.F[keys[i]] : st.F[keys[i]]) - st.N[keys[i]]) * far;
        const [a, b] = [st.N[keys[i + 2]], st.F[keys[i + 2]]];
        const way = a * b >= 0 ? 1 : -1;   // both out of the picture the same way, or one to the front and one to the back
        st.N[keys[i + 2]] = a + (way * b - a) * far;
        st.F[keys[i + 2]] = way * st.N[keys[i + 2]];
      }
      copySide(st, keys, front);
    };
    if (same.legs) one(LEG, farShare(frames, ['knee', 'ankle']));
    if (same.arms) one(ARM, farShare(frames, ['elbow', 'wrist']));
    if (even) Object.assign(st, { tr: 90, x: 0 });
    return st;
  });

  // the numbers that may give way: place and trunk, and the directions of the limbs (one set when both sides are alike)
  const slots = [...(even ? [] : [['x', null, 0.05]]), ['y', null, 0.05], ...(even ? [] : [['tr', null, 0.2]])];
  for (const s of S) {
    if (s === 'N' || !same.legs) slots.push(['th', s, 0.2], ['sh', s, 0.2], ...(front ? [['t1', s, 0.2], ['t2', s, 0.2]] : []));
    if (s === 'N' || !same.arms) slots.push(['ua', s, 0.2], ['fa', s, 0.2]);
  }
  const read = (st) => slots.map(([k, s]) => (s ? st[s][k] : st[k]));
  const write = (base, v) => {
    const st = { ...base, N: { ...base.N }, F: { ...base.F } };
    slots.forEach(([k, s], i) => { if (s) st[s][k] = v[i]; else st[k] = v[i]; });
    if (same.legs) copySide(st, LEG, front);
    if (same.arms) copySide(st, ARM, front);
    return st;
  };

  // what has to stay where: [pad, phases, spot], the spots themselves come from the first round
  const spots = [];
  for (const s of S) {
    for (const r of feet[s].runs) spots.push({ ...r, pad: `foot${s}`, s, y: 0, part: 'foot' });
    if (hands[s].held || hands[s].down) for (const r of hands[s].runs) spots.push({ ...r, pad: `wrist${s}`, s, y: r.y === null ? null : PADS.wrist, part: 'hand' });
    for (const p of ['knee', 'elbow']) {
      for (const [from, to] of runs(on[p + s])) {
        spots.push({ pad: p + s, s, from, to, y: PADS[p], part: p, slides: spanOf(over(frames.map((f) => f[s][p][0]), from, to)) > 6 });
      }
    }
  }
  const rests = Object.keys(on).filter((k) => /^(pelvis|chest|hip|sho)/.test(k) && on[k].some(Boolean));
  const isIn = (r, k) => (k >= r.from && k <= r.to) || k + n <= r.to;
  /** Where a spot's part is in a phase and how high it belongs; a foot's spot is told by its toes. */
  const padAt = (r, k, P) => {
    if (r.part !== 'foot') return [P[r.pad][0], P[r.pad][1], r.y ?? r.Y];
    const pad = padOf(feet[r.s].a[k]);
    return [pad === 'heel' && !front ? P[`heel${r.s}`][0] + HEEL_TO_TOE : P[`toe${r.s}`][0], P[pad + r.s][1], PADS[pad]];
  };
  const handAt = (s, k) => spots.find((r) => r.part === 'hand' && r.s === s && r.y !== null && isIn(r, k));

  let lift = 0;
  let fitted = start;
  for (let round = 0; round < 2; round += 1) {
    const next = start.map((base, k) => {
      const held = spots.filter((r) => isIn(r, k));
      const lies = rests.filter((r) => on[r][k]);
      const free = !held.some((r) => r.y !== null) && !lies.length;
      const palm = Object.fromEntries(S.map((s) => [s, !!handAt(s, k)]));
      const low = floorParts(front, palm);
      const errors = (v) => {
        const st = write(base, v);
        const P = points(st, front);
        const e = [(st.x - base.x) / 5, (st.y - (base.y + lift)) / (free ? 0.6 : 14), wrap(st.tr - base.tr) / 4];
        for (const s of S) {
          const sure = s === 'N' ? 1 : 0.75;
          for (const a of ['th', 'sh', 'ua', 'fa']) e.push((wrap(st[s][a] - base[s][a]) / 5) * (m[s][a].share[k] ** 1.5) * sure);
          if (front) e.push((st[s].t1 - base[s].t1) / 7, (st[s].t2 - base[s].t2) / 7, Math.min(0, st[s].t1 - st[s].t2 + 1) / 2);
          else {
            // knees and elbows bend one way only, as far as they can; a limb that points at the viewer may look otherwise
            const [leg, arm] = [bent(st[s].th - st[s].sh), bent(st[s].fa - st[s].ua)];
            const clear = (a, b) => (Math.max(Math.abs(a), Math.abs(b)) > 35 ? 0.1 : 1);
            const [cl, ca] = [clear(st[s].t1, st[s].t2), clear(st[s].u1, st[s].u2)];
            e.push((Math.min(0, leg - 0.5) / 1.5) * cl, (Math.max(0, leg - 162) / 2) * cl, (Math.min(0, arm - 0.5) / 1.5) * ca);
            e.push((Math.max(0, wrap(st[s].th - st.tr + 180) - 142) / 2) * cl);
          }
        }
        for (const [name, r] of low) e.push(Math.min(0, P[name][1] - r) / 0.15);
        for (const r of held) {
          const [x, y, want] = padAt(r, k, P);
          e.push(want === undefined ? 0 : (y - want) / 0.12, round && !r.slides ? (x - r.X) / 0.2 : 0);
        }
        for (const r of lies) e.push((P[r][1] - PADS[r.replace(/[NF]$/, '')]) / 0.8);
        return e;
      };
      return write(base, least(read(base), slots.map(([, , d]) => d), errors, round ? 10 : 14).v);
    });
    fitted = next;
    if (round) break;
    // the first round says where in the figure's room each spot is, and how the film's heights fit the figure's
    const P = next.map((st) => points(st, front));
    for (const r of spots) {
      r.X = mean(Array.from({ length: r.to - r.from + 1 }, (_, i) => padAt(r, (r.from + i) % n, P[(r.from + i) % n])[0]));
      if (r.y === null) r.Y = mean(over(P.map((p) => p[r.pad][1]), r.from, r.to));
    }
    if (!front) {
      if (same.legs) tie(spots, 'foot');
      if (same.arms) tie(spots, 'hand');
    }
    const down = next.flatMap((st, k) => (spots.some((r) => isIn(r, k) && r.y !== null) ? [st.y - start[k].y] : []));
    lift = down.length ? mean(down) : 0;
    // a foot's direction stays within what an ankle can do
    if (!front) {
      for (const s of S) {
        feet[s].a = feet[s].a.map((a, k) => {
          const ankle = wrap(a - next[k][s].sh - 90);
          const free = (on[`heel${s}`][k] && on[`toe${s}`][k]) || Math.abs(next[k][s].t2) > 30 || m[s].sh.share[k] < 0.6;
          return free ? a : a + (clamp(ankle, -62, 42) - ankle);
        });
        start.forEach((st, k) => { st[s].ft = feet[s].a[k]; });
      }
    }
  }

  // a touch-down is no jump: what the contacts pulled straight is evened out over the phases beside it
  if (n > 4) fitted = evenOut(fitted);
  const turns = cross?.turns === true && front && !armEnd.N && !armEnd.F;
  if (turns || (cross && front && same.arms && !armEnd.N)) overCross(fitted, cross, straight);

  // every channel, phase by phase
  const P = fitted.map((st) => points(st, front));
  const c = { tr: fitted.map((st) => st.tr), sp: fitted.map((st) => st.sp), tw: fitted.map((st) => st.tw) };
  const all = (pad) => spots.find((r) => r.pad === pad && r.to - r.from + 1 >= n && !r.slides);
  let pin = null;
  for (const s of S) if (!pin && !legEnd[s] && all(`knee${s}`)) pin = `knee${s}`;
  for (const s of S) if (!pin && !armEnd[s] && all(`elbow${s}`)) pin = `elbow${s}`;
  if (!pin && front && !even && !lying) for (const s of S) if (!pin && feet[s].flatAll && all(`foot${s}`)) pin = `heel${s}`;
  if (pin) {
    c.px = new Array(n).fill(pin.startsWith('heel') ? mean(P.map((p) => p[pin][0])) : all(pin).X);
    c.py = new Array(n).fill(pin.startsWith('heel') ? 0 : all(pin).y);
  } else {
    c.x = fitted.map((st) => st.x);
    c.y = fitted.map((st) => st.y);
  }
  for (const s of S) {
    c[`ft${s}`] = [...feet[s].a];
    if (legEnd[s]) {
      const at = fitted.map((_, k) => {
        const r = spots.find((q) => q.part === 'foot' && q.s === s && isIn(q, k));
        if (!r) return P[k][`ankle${s}`];
        const pad = padOf(feet[s].a[k]);
        const x = r.slides ? padAt(r, k, P[k])[0] : r.X;
        return [x - (pad === 'heel' ? HEEL_TO_TOE : 0) - util.loc([0, 0], feet[s].a[k], ...PAD_OF[pad === 'heel' ? 'heel' : 'toe'])[0],
          PADS[pad] - util.loc([0, 0], feet[s].a[k], ...PAD_OF[pad])[1]];
      });
      c[`lx${s}`] = at.map((p) => p[0]);
      c[`ly${s}`] = at.map((p) => p[1]);
    } else {
      c[`th${s}`] = fitted.map((st) => st[s].th);
      c[`sh${s}`] = fitted.map((st) => st[s].sh);
      putTilts(c, `t1${s}`, `t2${s}`, fitted.map((st) => st[s].t1), fitted.map((st) => st[s].t1 - st[s].t2));
    }
    if (armEnd[s]) {
      const at = fitted.map((_, k) => {
        const r = spots.find((q) => q.part === 'hand' && q.s === s && isIn(q, k));
        return r && !r.slides ? [r.X, r.y ?? r.Y] : P[k][`wrist${s}`];
      });
      c[`ax${s}`] = at.map((p) => p[0]);
      c[`ay${s}`] = at.map((p) => p[1]);
    } else {
      c[`ua${s}`] = fitted.map((st) => st[s].ua);
      c[`fa${s}`] = fitted.map((st) => st[s].fa);
      putTilts(c, `u1${s}`, `u2${s}`, fitted.map((st) => st[s].u1), fitted.map((st) => st[s].u2 - st[s].u1));
    }
    if (hands[s].held || hands[s].down) {
      c[`ha${s}`] = palms(m, fitted, s, P.map((p) => p[`wrist${s}`][1]), (k) => !!spots.find((r) => r.part === 'hand' && r.s === s && isIn(r, k)));
    }
  }
  headOf(c, m, on, fitted, P, front);
  const matted = Object.keys(on).some((k) => !/^(heel|toe|head)/.test(k) && share(on[k]) > 0.04);
  const high = spots.find((r) => r.part === 'hand' && r.y === null && r.Y > 12 && r.Y < 50);
  const flats = S.filter((s) => c[`ha${s}`]);
  return { n, front, c, pin, flat: flats.length === 2 ? 'flat' : flats.length ? `flat${flats[0]}` : null, mat: matted, same, even,
    bench: high ? [high.X, high.Y - PADS.wrist] : null, on, spots, floor, fitted, lying, turns };
}

/** A hand less far across than this (units) is hardly moved: a small turn of the arm would not lift it. */
const ACROSS = 4;
/**
 * Where the arms cross, one goes over the other: its hand up, the other one's down, by a turn of the whole arm when it is
 * straight and of the forearm when it is bent. Out to their own side both stay as they are.
 * @param {object[]} fitted changed here @param {{ lift: number[], turns: boolean }} cross @param {string[]} straight
 */
function overCross(fitted, cross, straight) {
  const n = fitted.length;
  const one = cross.lift.slice(0, n);
  const lift = ring([...one, ...one.map((v) => (cross.turns ? -v : v))], 1.5);
  fitted.forEach((st, k) => {
    const P = points(st, true);
    for (const s of S) {
      const whole = straight.includes(s);
      const x = P[`wrist${s}`][0] - P[(whole ? 'sho' : 'elbow') + s][0];
      if (s === 'N' ? x <= 0 : x >= 0) continue;
      const turn = ((s === 'N' ? lift[k] : -lift[k]) * x) / (x * x + ACROSS * ACROSS) / RAD;
      st[s].fa += turn;
      if (whole) st[s].ua += turn;
    }
  });
}

/** The fitted loop, its numbers smoothed a little over their neighbours. */
function evenOut(list) {
  const out = list.map((st) => ({ ...st, N: { ...st.N }, F: { ...st.F } }));
  for (const k of ['x', 'y', 'tr']) ring(list.map((st) => st[k]), 0.8).forEach((v, i) => { out[i][k] = v; });
  for (const s of S) for (const k of [...LEG, ...ARM]) {
    if (k.length === 2 && /[tu]\d/.test(k)) ring(list.map((st) => st[s][k]), 0.8).forEach((v, i) => { out[i][s][k] = v; });
    else {
      const { out: turn, winds } = unroll(list.map((st) => st[s][k]));
      if (!winds) ring(turn, 0.8).forEach((v, i) => { out[i][s][k] = v; });
    }
  }
  return out;
}
/** The parts that must not sink into the floor, with their thickness there. */
function floorParts(front, palm) {
  const out = [['pelvis', front ? FRONT.rHip : B.rPelvis], ['waist', front ? FRONT.rWaist : B.rWaist], ['chest', front ? FRONT.rChest : B.rChest]];
  for (const s of S) {
    for (const p of ['knee', 'ankle', 'heel', 'toe', 'elbow', 'wrist']) out.push([p + s, PADS[p]]);
    if (!palm[s]) out.push([`fist${s}`, B.fist]);
    out.push([`sho${s}`, front ? FRONT.rSho : B.rUarm[0]], ...(front ? [[`hip${s}`, FRONT.rHip]] : []));
  }
  return out;
}
/** The far side takes the near side's numbers (front view: mirrored), each tilt its own way. */
function copySide(st, keys, front) {
  const [a, b, t, u] = keys;
  for (const k of [a, b]) st.F[k] = front ? -180 - st.N[k] : st.N[k];
  for (const k of [t, u]) st.F[k] = st.F[k] * st.N[k] < 0 ? -st.N[k] : st.N[k];
}
/** Both feet (or hands) alike: the same spots for both. */
function tie(spots, part) {
  for (const a of spots.filter((r) => r.part === part && r.s === 'N')) {
    const b = spots.find((r) => r.part === part && r.s === 'F' && r.pad.slice(0, -1) === a.pad.slice(0, -1) && Math.abs(r.from - a.from) < 8);
    if (!b) continue;
    for (const k of ['X', 'Y']) if (a[k] !== undefined && b[k] !== undefined) { a[k] = (a[k] + b[k]) / 2; b[k] = a[k]; }
  }
}
function putTilts(c, one, two, a, b) {
  if (a.some((v) => Math.abs(v) > 3) || b.some((v) => Math.abs(v) > 3)) { c[one] = a; c[two] = b; }
}
/** A planted hand lies flat, its fingers the way the film shows them; in the air it goes on from the forearm, above the floor. */
function palms(m, fitted, s, high, down) {
  const n = fitted.length;
  const on = fitted.map((_, k) => down(k));
  const ahead = mean(m[s].ha.a.filter((_, k) => on[k]).map((a) => Math.cos(a * RAD))) >= -0.15;
  const flat = ahead ? -4.5 : 184.5;
  if (on.every(Boolean)) return new Array(n).fill(flat);
  const { out } = unroll(fitted.map((st, k) => (on[k] ? flat : st[s].fa)));
  return ring(out, 0.8).map((v, k) => {
    if (on[k]) return out[k];
    const least = (B.rFingers - high[k]) / B.palm;   // the fingers end above the floor
    if (least < -1 || Math.sin(v * RAD) >= least) return v;
    const low = Math.asin(Math.min(1, least)) / RAD;
    return v + wrap((Math.cos(v * RAD) >= 0 ? low : 180 - low) - v);
  });
}
/** The head: on the floor where it lies, else with the trunk unless it clearly does something of its own. */
function headOf(c, m, on, fitted, P, front) {
  const n = fitted.length;
  const up = fitted.map((st) => st.tr - st.sp);
  if (!front && on.head.every(Boolean) && P.every((p) => Math.abs(B.headR - p.sho[1]) < B.neck - 0.3)) c.hr = new Array(n).fill(0);
  const least = (v, k, lies) => {
    const sin = (B.headR - P[k].sho[1]) / B.neck;   // where the head would touch the floor
    if (Math.abs(sin) > 1 || (P[k].sho[1] + B.neck * Math.sin((up[k] - v) * RAD) >= B.headR && !lies)) return v;
    const low = Math.asin(sin) / RAD;
    return [low, 180 - low].map((a) => wrap(up[k] - a)).sort((a, b) => Math.abs(a - v) - Math.abs(b - v))[0];
  };
  const own = up.map((a, k) => clamp(soft(wrap(a - m.head.a[k] - (front ? 0 : EAR_FORWARD)), 7, 15), -50, 50));
  c.nk = ring(own.map((v, k) => clamp(least(v, k, on.head[k]), -55, 55)), 1).map((v, k) => clamp(least(v, k, false), -55, 55));
}

// ── few poses ───────────────────────────────────────────────────────────────────────────────────────────────────────

const JOINTS = ['hip', 'sho', 'head', ...S.flatMap((s) => [`knee${s}`, `ankle${s}`, `elbow${s}`, `wrist${s}`, `tip${s}`])];

/**
 * The few poses of a fitted loop: the start, the far end, and as many between as the movement needs.
 * @param {ReturnType<typeof fitBody>} f @param {{ ms: number, rest?: number, wait?: number, most?: number, fine?: number }} o
 *   rest: the share of the loop the start pose is kept for; wait: the most the far end is: a longer hold there is the
 *   tempo's, which the player adds itself
 * @returns {{ move: object, off: number }} move: not checked yet; off: the largest miss against the fitted loop (units)
 */
export function fewPoses(f, { ms, rest = 0.05, wait = 0.06, most = 12, fine = 1.3 }) {
  const { n } = f;
  const meta = { ...(f.pin ? { p: f.pin } : {}), ...(f.flat ? { h: f.flat } : {}) };
  const c = {};
  for (const [k, list] of Object.entries(f.c)) {
    const still = spanOf(list) < (/^([xy]|p[xy]|[la][xy][NF])$/.test(k) ? 0.6 : /^(th|sh|tr)/.test(k) ? 1.2 : 3);
    if ((k === 'sp' || k === 'tw' || k === 'nk') && list.every((v) => Math.abs(v) < 2.5)) continue;
    c[k] = still ? new Array(n).fill(mean(list)) : list;
  }
  const ground = f.mat ? MAT_H : 0;
  if (ground) for (const k of ['y', 'py', 'hr', 'lyN', 'lyF', 'ayN', 'ayF']) if (c[k]) c[k] = c[k].map((v) => v + ground);
  const view = f.front ? 'front' : 'side';
  const names = Object.keys(c);
  const solveAt = (value) => solve(norm(poseAt({ c: Object.fromEntries(names.map((name, i) => [name, value(name, i)])), ...meta }, 0)), view);
  const bare = { view, focus: [] };
  const gap = (a, b) => Math.max(...JOINTS.map((j) => Math.hypot(a.P[j][0] - b.P[j][0], a.P[j][1] - b.P[j][1])));
  const all = () => Array.from({ length: n }, (_, k) => solveAt((name) => c[name][k]));
  const under = (sol) => Math.max(0, ...outline(sol, bare).map(([, y, r]) => ground + r - y));
  let want = all();
  // the far end: one moment, or a pose that is kept for a while and then is one pose
  let end = null;
  if (n > 1) {
    const far = want.map((w) => gap(w, want[0]));
    const top = Math.max(...far);
    if (top > 0.5) {
      const [a, b] = runs(far.map((d) => d > top - Math.max(1, top * 0.03))).sort((x, y) => (y[1] - y[0]) - (x[1] - x[0]))[0];
      end = b - a >= n * 0.08 && b < n ? [a, b] : [Math.round((a + b) / 2) % n, Math.round((a + b) / 2) % n];
      if (end[1] > end[0]) {
        for (const name of names) {
          const v = mean(c[name].slice(a, b + 1));
          c[name] = c[name].map((x, k) => (k >= a && k <= b ? v : x));
        }
        want = all();
      }
    }
  }
  const deep = want.map(under);
  const result = (idx, step = 1) => {
    const t = idx.map((k) => k / n);
    const own = Object.fromEntries(names.map((name) => [name, idx.map((k) => c[name][k])]));
    const next = f.turns ? armsExchanged({ c: own }).c : own;   // the rep after this one
    const tracks = names.map((name) => util.track([...t, ...t.map((u) => 1 + u)].map((u) => u / 2), [...own[name], ...next[name]]));
    let worst = 0;
    let at = 0;
    let sum = 0;
    for (let k = 0; k < n; k += step) {
      const sol = solveAt((name, i) => tracks[i](k / n / 2));
      const d = Math.max(gap(want[k], sol), 3 * (under(sol) - deep[k]));   // sinking into the floor shows more than a wrong angle
      sum += d * d;
      if (d > worst) { worst = d; at = k; }
    }
    return { worst, at, cost: worst + (sum * step) / n };
  };
  let idx = [0];
  let off = 0;
  if (n > 1) {
    if (end) idx = [...new Set([0, ...end])].sort((x, y) => x - y);
    const stay = end && end[1] > end[0] ? end : [];
    // every pose but the first may move a little if the whole gets closer (looked at in every third phase)
    const settle = (from, to) => {
      let r = result(idx, 3);
      for (let i = Math.max(1, from); i <= Math.min(idx.length - 1, to); i += 1) {
        for (const d of stay.includes(idx[i]) ? [] : [-3, -1, 1, 3]) {
          const k = idx[i] + d;
          if (k <= idx[i - 1] || k >= (idx[i + 1] ?? n)) continue;
          const next = [...idx];
          next[i] = k;
          const q = result(next, 3);
          if (q.cost < r.cost - 1e-3) { idx = next; r = q; }
        }
      }
    };
    let r = result(idx);
    let best = { idx, r };
    while (r.worst > fine && idx.length < most && !idx.includes(r.at)) {
      const add = r.at;
      idx = [...idx, add].sort((x, y) => x - y);
      settle(idx.indexOf(add) - 1, idx.indexOf(add) + 1);
      settle(1, idx.length);
      r = result(idx);
      if (r.cost < best.r.cost) best = { idx, r };
    }
    ({ idx, r } = best);
    off = r.worst;
  }
  const pause = n > 1 ? rest : 0;
  // a long wait at the far end is cut down to a moment, the rest of the loop keeps its pace
  const long = end ? end[1] - end[0] : 0;
  const moves = n - long;
  const kept = Math.min(long / n, wait);
  const when = (k) => (k <= (end?.[0] ?? n) ? (k / moves) * (1 - kept)
    : k >= end[1] ? ((k - long) / moves) * (1 - kept) + kept : (end[0] / moves) * (1 - kept) + (kept * (k - end[0])) / long);
  const t = idx.map((k) => pause + (1 - pause) * when(k));
  const taken = [...idx];
  if (pause > 0) { t.unshift(0); taken.unshift(0); }
  const round = (v) => Math.round(v * 10) / 10 + 0;
  const channels = {};
  for (const name of names) {
    const own = taken.map((k) => c[name][k]);
    // a limb's angle is the same a whole turn further: around zero, inside the range a movement may hold
    const turns = /^(th|sh|ft|ua|fa|ha)[NF]$/.test(name) ? 360 * Math.round((Math.min(...own) + Math.max(...own)) / 720) : 0;
    const list = own.map((v) => round(v - turns));
    channels[name] = list.every((v) => v === list[0]) ? list[0] : list;
  }
  const move = { v: 1, view, d: Math.round(clamp((ms * (moves / n)) / (1 - kept) / (1 - pause), 400, 20000)), t: t.map((v) => Math.round(v * 1000) / 1000), c: channels, ...meta };
  if (f.mat) move.mat = 1;
  if (f.bench) move.bx = [round(f.bench[0]), round(f.bench[1])];
  if (f.turns) move.alt = 1;
  return { move, off };
}

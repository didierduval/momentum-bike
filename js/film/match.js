// Which catalogue exercise a filmed movement looks like (4.4, ARCHITECTURE §10 D67). The joints of both are compared in
// the body's own room, forward, up and to its right, so a squat filmed from the front still finds the squat drawn from
// the side. Both loops are laid over one another pose by pose, whatever their pace and wherever they start, and once
// more with left and right exchanged. The nearest one gives a new exercise its first words and numbers, and the figure
// that older versions of the app draw. Pure maths, no AI.

import { B, FRONT, keyPhases } from '../figure/rig.js';
import { figureById } from '../figure/poses.js';
import { CATALOGUE } from '../core/exercises.js';

/** Poses of a loop that are compared; a distance is the joints' mean in the figure's units (1 is 1.8 cm); close: it looks
 * like that exercise; kin: it has something of it. */
export const MATCH = Object.freeze({ phases: 24, close: 5.5, kin: 9, twin: 1 });

const JOINTS = Object.freeze(['sho', 'elbow', 'wrist', 'knee', 'ankle']);
const DEEP = 0.25;   // the tracker guesses how far something is from the phone, often 10 to 20 cm off: that direction counts a quarter
const RAD = Math.PI / 180;
const isHeld = (tempo) => !tempo.down && !tempo.up;

/** One pose as numbers: the near then the far joints seen from the middle of the hips, then the head. */
function row(hip, near, far, head, front) {
  // the rig's side view looks along the body's right, its front view at the body's face
  const own = ([x, y, z]) => (front ? [z - hip[2], y - hip[1], hip[0] - x] : [x - hip[0], y - hip[1], z - hip[2]]);
  return [...near.map(own), ...far.map(own), own(head)].flat();
}

/** The poses of a film: bodyFrames() of js/film/body.js, thinned to `n`. */
function filmRows(frames, front, n) {
  const last = frames.length - 1;   // the loop's end is its start again
  return Array.from({ length: n }, (_, k) => {
    const f = frames[last > 0 ? Math.round((k * last) / n) : 0];
    return row(f.hip, JOINTS.map((j) => f.N[j]), JOINTS.map((j) => f.F[j]), f.ear, front);
  });
}

/** A solved figure's joints in the room: the rig draws flat, its tilts say how far a limb comes out of the picture. */
function figureRow(sol, front) {
  const { P, T } = sol;
  const tw = (sol.q.twist || 0) * RAD;
  const out = (a, size) => size * Math.sin((T[a] ?? 0) * RAD);
  const side = (s) => {
    const way = s === 'N' ? 1 : -1;
    const hipZ = front ? 0 : way * FRONT.hipW;
    const shoZ = front ? way * FRONT.shoW * Math.sin(tw) : way * FRONT.shoW * Math.cos(tw);
    const knee = hipZ + out(`thigh${s}`, B.thigh);
    const elbow = shoZ + out(`uarm${s}`, B.uarm);
    const z = { sho: shoZ, elbow, wrist: elbow + out(`farm${s}`, B.farm), knee, ankle: knee + out(`shin${s}`, B.shin) };
    return JOINTS.map((j) => [P[j + s][0], P[j + s][1], z[j]]);
  };
  return row([P.hip[0], P.hip[1], 0], side('N'), side('F'), [P.head[0], P.head[1], front ? 1 : 0], front);
}

let known = null;
/** The catalogue's figures as poses, made once. */
function catalogueRows() {
  known ??= CATALOGUE.map((x) => {
    const fig = figureById(x.fig);
    if (!fig) return null;
    const front = fig.view === 'front';
    const ph = keyPhases(fig);
    const held = isHeld(x.tempo);
    const n = held || ph.hold ? 1 : MATCH.phases;
    const rows = Array.from({ length: n }, (_, k) => figureRow(fig.solve(n === 1 ? (ph.hold ? 0 : ph.end) : k / n), front));
    return { x, held, rows };
  }).filter(Boolean);
  return known;
}

/**
 * The most an elbow bends in an exercise of the catalogue, degrees: 0 is an arm that stays straight.
 * @param {string} id @returns {number}
 */
export function elbowOf(id) {
  const of = (r) => [0, 1].map((side) => {
    const at = (j) => r.slice((side * JOINTS.length + JOINTS.indexOf(j)) * 3).slice(0, 3);
    const [a, b, c] = ['sho', 'elbow', 'wrist'].map(at);
    const [u, v] = [b.map((x, i) => x - a[i]), c.map((x, i) => x - b[i])];
    return Math.acos(Math.max(-1, Math.min(1, (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (Math.hypot(...u) * Math.hypot(...v))))) / RAD;
  });
  return Math.max(...(catalogueRows().find((c) => c.x.id === id)?.rows ?? []).flatMap(of), 0);
}

/** Left and right exchanged. */
function mirrored(list) {
  const half = JOINTS.length * 3;
  const other = (v, i) => (i % 3 === 2 ? -v : v);
  return list.map((r) => [...r.slice(half, 2 * half), ...r.slice(0, half), ...r.slice(2 * half)].map(other));
}

/** The joints' mean distance between two poses; `deep`: which direction the film only guesses. */
function between(a, b, deep) {
  let s = 0;
  for (let i = 0; i < a.length; i += 3) {
    let d = 0;
    for (let k = 0; k < 3; k += 1) d += ((a[i + k] - b[i + k]) * (k === deep ? DEEP : 1)) ** 2;
    s += Math.sqrt(d);
  }
  return s / (a.length / 3);
}

/** Two loops laid over one another: the mean distance at the best start. */
function loops(a, b, deep) {
  const n = a.length;
  const m = b.length;
  const D = a.map((p) => b.map((q) => between(p, q, deep)));
  if (n === 1 && m === 1) return D[0][0];
  let best = Infinity;
  const C = new Float64Array((n + 1) * (m + 1));
  for (let shift = 0; shift < m; shift += 2) {
    C.fill(Infinity);
    C[0] = 0;
    for (let i = 1; i <= n; i += 1) {
      for (let j = 1; j <= m; j += 1) {
        const c = D[i - 1][(j - 1 + shift) % m];
        C[i * (m + 1) + j] = c + Math.min(C[(i - 1) * (m + 1) + j - 1], C[(i - 1) * (m + 1) + j] + 0.15 * c, C[i * (m + 1) + j - 1] + 0.15 * c);
      }
    }
    best = Math.min(best, C[n * (m + 1) + m] / Math.max(n, m));
  }
  return best;
}

/**
 * How far the body's two sides are from doing the same, at the same time and half a loop later.
 * @param {object[]} frames bodyFrames() @param {'side'|'front'} view
 * @returns {{ now: number, later: number }} the joint that differs the most, its mean distance over the loop (units)
 */
export function sidesOf(frames, view) {
  const front = view === 'front';
  const n = frames.length > 1 ? MATCH.phases : 1;
  const a = filmRows(frames, front, n);
  const b = mirrored(a);
  const deep = front ? 0 : 2;
  const worst = (shift) => Math.max(...JOINTS.map((_, j) => {
    let s = 0;
    for (let k = 0; k < n; k += 1) s += between(a[k].slice(3 * j, 3 * j + 3), b[(k + shift) % n].slice(3 * j, 3 * j + 3), deep);
    return s / n;
  }));
  return { now: worst(0), later: n > 1 ? Math.min(...[-2, -1, 0, 1, 2].map((d) => worst(n / 2 + d))) : Infinity };
}

/**
 * The catalogue's exercises nearest to a filmed movement.
 * @param {object[]} frames bodyFrames(): a loop (its last one the first again) or one held pose
 * @param {{ view: 'side'|'front', held: boolean, not?: string|null }} o not: an exercise to leave out (the tests)
 * @returns {{ id: string, d: number, swap: boolean }[]} the nearest three, the nearest first; swap: it does with its
 *   right what the film does with the left
 */
export function nearest(frames, { view, held, not = null }) {
  const front = view === 'front';
  const film = filmRows(frames, front, held ? 1 : MATCH.phases);
  const deep = front ? 0 : 2;
  const turned = mirrored(film);
  const all = catalogueRows().filter((c) => c.held === held && c.x.id !== not).map((c) => {
    const a = loops(film, c.rows, deep);
    const b = loops(turned, c.rows, deep);
    return { id: c.x.id, d: Math.min(a, b), swap: b < a - 0.05, bare: c.x.equip === 'none' };
  }).sort((p, q) => p.d - q.d);
  // a film does not show a band or a weight for certain: one that moves the same without any comes first
  const top = all[0];
  if (top && !top.bare) {
    const i = all.findIndex((c) => c.bare && c.d < top.d + MATCH.twin);
    if (i > 0) all.unshift(...all.splice(i, 1));
  }
  return all.slice(0, 3).map(({ id, d, swap }) => ({ id, d, swap }));
}

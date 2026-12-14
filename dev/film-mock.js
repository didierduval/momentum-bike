// Made-up films (4.4, ARCHITECTURE §10 D67): a catalogue figure as a body in the room, seen by a phone's camera, as the 33
// points a pose model would find in each picture. The tests turn the 88 figures into such films, run them through
// js/film/ and compare what comes out with the figure that went in, so nobody has to be filmed for a test and no film is
// ever in this folder; `?film=<exercise id>` on localhost gives the "Film it" sheet the same points instead of a camera.
// In dev/, so not in the service worker's list: the released app never loads it.
//
// The room: x to the right of the picture, y up, z toward the camera, in metres; the figure's own units (a standing one
// is 99 tall) are 1.75 m / 99. The points and their axes are the pose model's: picture points 0–1 with y down, `world`
// points in metres from the middle of the hips, y down, z smaller when nearer to the camera.

import { B, FOOT, FRONT, norm, solve } from '../js/figure/rig.js';
import { figureById } from '../js/figure/poses.js';
import { exerciseById } from '../js/core/exercises.js';
import { repTimeline } from '../js/ui/figure.js';

export const UNIT_M = 1.75 / 99;
const RAD = Math.PI / 180;
const cos = (a) => Math.cos(a * RAD);
const sin = (a) => Math.sin(a * RAD);

/** The pose model's points, by name (its own numbers). */
export const POINT = Object.freeze({ nose: 0, earL: 7, earR: 8, mouthL: 9, mouthR: 10, shoL: 11, shoR: 12, elbowL: 13, elbowR: 14,
  wristL: 15, wristR: 16, pinkyL: 17, pinkyR: 18, indexL: 19, indexR: 20, thumbL: 21, thumbR: 22, hipL: 23, hipR: 24,
  kneeL: 25, kneeR: 26, ankleL: 27, ankleR: 28, heelL: 29, heelR: 30, toeL: 31, toeR: 32 });

/** A seeded random number in [0, 1). */
export function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const normal = (rnd) => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());

/**
 * The 33 points of a solved figure in its own units, z toward the viewer (the rig's near side is the body's right).
 * @param {object} sol fig.solve(u) @param {{ ear?: number }} [o] ear: how far the ears sit in front of the shoulders (degrees)
 * @returns {[number, number, number][]}
 */
export function bodyPoints(sol, { ear = 6 } = {}) {
  const { P, A, T } = sol;
  const front = sol.view === 'front';
  const tw = sol.q.twist || 0;
  const out = Array.from({ length: 33 }, () => [0, 0, 0]);
  const put = (name, x, y, z) => { out[POINT[name]] = [x, y, z]; };
  // the head: its middle, the ears beside it, the nose before it
  const a = A.head - (front ? 0 : ear);
  const c = [P.sho[0] + B.neck * cos(a), P.sho[1] + B.neck * sin(a)];
  if (front) {
    const across = [cos(a - 90), sin(a - 90)];
    put('nose', c[0], c[1] - 0.5, 7 + B.neck * sin(ear));
    put('earL', c[0] + across[0] * 4.4, c[1] + across[1] * 4.4, B.neck * sin(ear));
    put('earR', c[0] - across[0] * 4.4, c[1] - across[1] * 4.4, B.neck * sin(ear));
    put('mouthL', c[0] + across[0] * 1.6, c[1] - 3, 6.4);
    put('mouthR', c[0] - across[0] * 1.6, c[1] - 3, 6.4);
  } else {
    const face = [cos(a - 90), sin(a - 90)];
    put('nose', c[0] + face[0] * 7, c[1] + face[1] * 7, 0);
    put('earL', c[0], c[1], -4.4);
    put('earR', c[0], c[1], 4.4);
    put('mouthL', c[0] + face[0] * 6.4 - cos(a) * 3, c[1] + face[1] * 6.4 - sin(a) * 3, -1.6);
    put('mouthR', c[0] + face[0] * 6.4 - cos(a) * 3, c[1] + face[1] * 6.4 - sin(a) * 3, 1.6);
  }
  for (let i = 1; i <= 6; i += 1) out[i] = out[POINT.nose].slice();
  for (const [s, side] of [['N', 'R'], ['F', 'L']]) {
    const near = s === 'N' ? 1 : -1;
    const hipZ = front ? 0 : near * FRONT.hipW;
    const shoZ = front ? near * FRONT.shoW * sin(tw) : near * FRONT.shoW * cos(tw);
    put(`hip${side}`, ...P[`hip${s}`], hipZ);
    put(`sho${side}`, ...P[`sho${s}`], shoZ);
    const kneeZ = hipZ + B.thigh * sin(T[`thigh${s}`]);
    const ankleZ = kneeZ + B.shin * sin(T[`shin${s}`]);
    const elbowZ = shoZ + B.uarm * sin(T[`uarm${s}`]);
    const wristZ = elbowZ + B.farm * sin(T[`farm${s}`]);
    put(`knee${side}`, ...P[`knee${s}`], kneeZ);
    put(`ankle${side}`, ...P[`ankle${s}`], ankleZ);
    put(`elbow${side}`, ...P[`elbow${s}`], elbowZ);
    put(`wrist${side}`, ...P[`wrist${s}`], wristZ);
    const tipZ = wristZ + B.palm * sin(T[`farm${s}`]);
    const f = P[`fingers${s}`];
    put(`index${side}`, f[0], f[1], tipZ + (front ? 0 : near * 0.8));
    put(`pinky${side}`, f[0], f[1], tipZ - (front ? 0 : near * 0.8));
    put(`thumb${side}`, (f[0] + P[`wrist${s}`][0]) / 2, (f[1] + P[`wrist${s}`][1]) / 2, (tipZ + wristZ) / 2);
    const foot = A[`foot${s}`];
    put(`heel${side}`, ...P[`heelC${s}`], ankleZ + (front ? FOOT.heelC[0] * cos(foot) : 0));
    put(`toe${side}`, ...P[`tip${s}`], ankleZ + (front ? FOOT.tip[0] * cos(foot) : 0));
  }
  return out;
}

const mix = (a, b, k) => a.map((p, i) => p.map((v, j) => v + (b[i][j] - v) * k));

/** Somebody standing, or walking with the legs and arms swinging (`phase` 0–1 is two steps), facing +x. */
function standing(phase = null) {
  const s = phase === null ? 0 : Math.sin(2 * Math.PI * phase);
  return solve(norm({ x: 0, y: 51.2, hipN: 24 * s, hipF: -24 * s, kneeN: 8 + 20 * Math.max(0, -s), kneeF: 8 + 20 * Math.max(0, s),
    shN: -18 * s, shF: 18 * s, el: 12 }));
}

/**
 * A made-up film with pictures, as js/film/camera.js keeps them of a real one: the body drawn plainly, a person in a room.
 * @param {ReturnType<typeof filmOf>} film @param {{ w?: number, h?: number, every?: number }} [o] every: one of so many has one
 */
export function withStills(film, { w = 960, h = 540, every = 2 } = {}) {
  const drawn = (f) => {
    const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
    const g = canvas.getContext('2d');
    g.fillStyle = '#b9c2cc';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#7a6a58';
    g.fillRect(0, h * 0.86, w, h * 0.14);
    const P = (i) => [f.points[i].x * w, f.points[i].y * h];
    const line = (a, b, wide, colour) => {
      g.strokeStyle = colour;
      g.lineWidth = wide * (h / 360);
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(...P(a));
      g.lineTo(...P(b));
      g.stroke();
    };
    for (const [a, b, wide, colour] of [[23, 25, 26, '#2d3748'], [25, 27, 20, '#2d3748'], [24, 26, 26, '#2d3748'], [26, 28, 20, '#2d3748'],
      [27, 31, 12, '#111'], [28, 32, 12, '#111'], [11, 23, 40, '#2b6cb0'], [12, 24, 40, '#2b6cb0'], [11, 13, 18, '#2b6cb0'],
      [13, 15, 14, '#d9a679'], [12, 14, 18, '#2b6cb0'], [14, 16, 14, '#d9a679']]) line(a, b, wide, colour);
    g.fillStyle = '#d9a679';
    g.beginPath();
    g.arc((P(7)[0] + P(8)[0]) / 2, (P(7)[1] + P(8)[1]) / 2, 22 * (h / 360), 0, 7);
    g.fill();
    g.fillStyle = '#c53030';   // a face, so that an uncovered one is seen at once
    g.beginPath();
    g.arc(...P(0), 5 * (h / 360), 0, 7);
    g.fill();
    return canvas;
  };
  return { ...film, frames: film.frames.map((f, i) => (i % every ? f : { ...f, still: async () => drawn(f) })) };
}

/**
 * A film of a catalogue figure.
 * @param {string} id an exercise of the catalogue
 * @param {{ reps?: number, yaw?: number, flip?: boolean, distance?: number, height?: number, fps?: number, noise?: number,
 *   depth?: number, bias?: number, missing?: number, jitter?: number, pause?: number, walk?: boolean, hold?: number,
 *   people?: number, light?: number, seed?: number, ear?: number, scale?: number, cut?: string|null, tempo?: object|null,
 *   deep?: number, upright?: boolean }} [o]
 *   yaw: how far from side on (or front on) the phone stands, degrees; flip: filmed from the other side; noise, depth,
 *   bias: the points' trembling in and out of the picture and their constant error (the figure's units: 1 is 1.8 cm);
 *   missing: the share of unseen points; jitter: how unevenly the reps are done; walk: comes into the picture before and
 *   leaves it after; hold: seconds a held pose is filmed; cut: 'feet' | 'head' outside the picture; deep: how much the
 *   pose model sees of what an arm or a leg points out of the picture (the real one hardly half of an arm's); upright: the
 *   phone stands on its short side
 * @returns {{ fps: number, width: number, height: number, frames: { t: number, people: number, light: number,
 *   points: { x: number, y: number, z: number, v: number }[], world: { x: number, y: number, z: number, v: number }[] }[],
 *   truth: { id: string, tempo: object|null, reps: number } }}
 */
export function filmOf(id, { reps = 4, yaw = 0, flip = false, distance = 3.4, height = 0.8, fps = 15, noise = 0.6, depth = 2,
  bias = 0.8, missing = 0.03, jitter = 0.08, pause = 0.35, walk = false, hold = 12, people = 1, light = 0.5, seed = 1, ear = 6,
  scale = 1, cut = null, tempo = null, deep = 1, upright = false } = {}) {
  const x = exerciseById(id);
  const fig = figureById(x?.fig ?? id);
  const rnd = seeded(seed * 7919 + id.length * 131 + id.charCodeAt(0));
  const tp = tempo ?? x?.tempo ?? { down: 2, up: 1, hold: 0 };
  const held = tp.down === 0 && tp.up === 0;
  const line = repTimeline(fig, held ? null : tp);
  const at = (u) => bodyPoints(fig.solve(u), { ear });
  // the moments of the film: [seconds, points]
  const shots = [];
  let t = 0;
  const step = 1 / fps;
  const add = (pts) => { shots.push([t, pts]); t += step; };
  const start = held && !line.hold ? at(line.uAt(0)) : at(line.hold ? 0 : line.uAt(0));
  const stand = bodyPoints(standing(), { ear });   // walking in is along the picture, whatever comes after
  if (walk) {
    for (let k = 0, n = Math.round(2.6 * fps); k < n; k += 1) {
      const gone = 1 - k / n;
      add(bodyPoints(standing((k / fps) * 0.95), { ear }).map((p) => [p[0] - 190 * gone, p[1], p[2]]));
    }
    for (let k = 0, n = Math.round(1.1 * fps); k < n; k += 1) add(mix(stand, start, k / n));
  }
  if (held) {
    const into = line.hold ? null : repTimeline(fig, { down: 0, up: 0, hold: 3 });
    if (into) for (let k = 0, n = Math.round(1.4 * fps); k < n; k += 1) add(at(into.uAt(k / n)));
    const still = at(into ? into.uAt(1) : 0);
    for (let k = 0, n = Math.round(hold * fps); k < n; k += 1) add(still);
  } else {
    for (let k = 0, n = Math.round(1.2 * fps); k < n; k += 1) add(start);
    let rest = start;
    for (let r = 0; r < reps; r += 1) {
      const long = (line.periodMs / 1000) * (1 + jitter * normal(rnd));
      for (let s = 0; s < long; s += step) add(at(line.uAt(r + Math.min(0.9999, s / long))));
      rest = at(line.uAt(r + 1));   // a loop of two reps (4.5): the arms are the other way round now
      for (let s = 0; s < pause * (0.6 + 0.8 * rnd()); s += step) add(rest);
    }
    for (let k = 0, n = Math.round(0.9 * fps); k < n; k += 1) add(rest);
  }
  if (walk) {
    const last = shots[shots.length - 1][1];
    for (let k = 0, n = Math.round(1.1 * fps); k < n; k += 1) add(mix(last, stand, k / n));
    for (let k = 0, n = Math.round(2.2 * fps); k < n; k += 1) {
      add(bodyPoints(standing((k / fps) * 0.95), { ear }).map((p) => [p[0] + 190 * (k / n), p[1], p[2]]));
    }
  }
  // the camera: in front of the body's middle, 16:9, 45° high, or 67° when it stands upright
  const turn = yaw + (flip ? 180 : 0);
  const [W, H] = upright ? [720, 1280] : [1280, 720];
  const focal = H / 2 / Math.tan((upright ? 33.7 : 22.5) * RAD);
  const all = start;
  const mid = (Math.max(...all.map((p) => p[0])) + Math.min(...all.map((p) => p[0]))) / 2;
  const u = UNIT_M * scale;
  const off = Array.from({ length: 33 }, () => [0, 1, 2].map(() => (rnd() * 2 - 1) * bias));
  const drift = Array.from({ length: 33 }, () => [0, 0, 0]);
  const frames = shots.map(([time, pts]) => {
    const room = pts.map(([a, b, c], i) => {
      const rx = a - mid;
      for (let k = 0; k < 3; k += 1) drift[i][k] = 0.6 * drift[i][k] + 0.8 * normal(rnd);
      const turned = [rx * cos(turn) + c * sin(turn), b, -rx * sin(turn) + c * cos(turn)];
      const far = turned[2] < -2 ? 1.7 : 1;   // the side away from the phone is seen less well
      const root = pts[i < 13 ? i : i < 23 ? 11 + ((i + 1) % 2) : 23 + ((i + 1) % 2)];   // its shoulder or its hip
      const from = -(root[0] - mid) * sin(turn) + root[2] * cos(turn);
      return [(turned[0] + off[i][0] + drift[i][0] * noise * far) * u, (turned[1] + off[i][1] + drift[i][1] * noise * far) * u,
        turned[2] * u, (from + (turned[2] - from) * deep + 1.5 * off[i][2] + drift[i][2] * depth * far) * u, far];
    });
    const hip = [0, 1, 3].map((k) => (room[POINT.hipL][k] + room[POINT.hipR][k]) / 2);
    const seen = (i, far) => (rnd() < missing * far ? 0.05 + 0.2 * rnd() : far > 1 ? 0.45 + 0.4 * rnd() : 0.85 + 0.15 * rnd());
    const points = room.map(([a, b, c, , far], i) => {
      const away = Math.max(0.4, distance - c);
      const px = { x: (W / 2 + (focal * a) / away) / W, y: (H / 2 - (focal * (b - height)) / away) / H, z: 0, v: seen(i, far) };
      if (cut === 'feet' && i >= 27) px.y = 1.08 + 0.01 * rnd();
      if (cut === 'head' && i <= 10) px.y = -0.08;
      if (px.v < 0.3) { px.x += 0.06 * (rnd() - 0.5); px.y += 0.06 * (rnd() - 0.5); }
      if (px.x < 0 || px.x > 1 || px.y < 0 || px.y > 1) px.v = Math.min(px.v, 0.08);
      return px;
    });
    const world = room.map(([a, b, , c], i) => ({ x: a - hip[0], y: -(b - hip[1]), z: -(c - hip[2]), v: points[i].v }));
    for (let i = 0; i < 33; i += 1) points[i].z = (world[i].z * focal) / distance / W;
    return { t: Math.round(time * 1000), people, light, points, world };
  });
  return { fps, width: W, height: H, frames, truth: { id, tempo: held ? null : tp, reps: held ? 0 : reps } };
}

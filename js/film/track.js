// A film as points (4.4, ARCHITECTURE §10 D67): the 33 body points a pose model finds in each picture become one steady
// body in the room. Picture points are exact across the picture, the model's own points in metres only tell the depth, so
// both are joined: x and y from the picture, z from the model, all in the figure's units (a standing body is 99 tall;
// js/figure/rig.js). Then gaps are closed, single wrong points dropped, left and right limbs the model swapped put back
// and the trembling taken out. Pure maths: no DOM, no model, no picture; tests/film.test.mjs feeds it made-up films.

/** The pose model's points by name: the body has 33, left and right are the body's own. */
export const POINT = Object.freeze({ nose: 0, earL: 7, earR: 8, shoL: 11, shoR: 12, elbowL: 13, elbowR: 14, wristL: 15,
  wristR: 16, pinkyL: 17, pinkyR: 18, indexL: 19, indexR: 20, hipL: 23, hipR: 24, kneeL: 25, kneeR: 26, ankleL: 27, ankleR: 28,
  heelL: 29, heelR: 30, toeL: 31, toeR: 32 });
export const POINTS = 33;

/** Pictures a second after cleaning, and how sure the model must be of a point. */
export const TRACK = Object.freeze({ fps: 20, sure: 0.3, gapSec: 0.8, minSec: 3, maxSec: 90, focal: 0.75, height: 99 });

/** Index of a coordinate in a track's array. */
export const at3 = (frame, point, k) => (frame * POINTS + point) * 3 + k;

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
export const median = (list) => {
  const a = Array.from(list).filter(Number.isFinite).sort((x, y) => x - y);
  return a.length ? (a[(a.length - 1) >> 1] + a[a.length >> 1]) / 2 : NaN;
};

/** A series smoothed by a bell curve of `sigma` samples, its ends kept. @param {Float64Array} v @param {number} sigma */
export function smooth(v, sigma) {
  if (!(sigma > 0.2)) return v.slice();
  const r = Math.ceil(sigma * 2.5);
  const w = Array.from({ length: r + 1 }, (_, k) => Math.exp(-(k * k) / (2 * sigma * sigma)));
  const out = new Float64Array(v.length);
  for (let i = 0; i < v.length; i += 1) {
    let s = 0;
    let n = 0;
    for (let k = -r; k <= r; k += 1) {
      const j = i + k;
      if (j < 0 || j >= v.length) continue;
      s += v[j] * w[Math.abs(k)];
      n += w[Math.abs(k)];
    }
    out[i] = s / n;
  }
  return out;
}

/**
 * How many of the picture's pixels a metre is where the body stands: the points in the picture against the same ones in metres.
 * @param {{ points: object[], world: object[] }} f a frame of a film @param {number} W @param {number} H
 * @returns {number} NaN when it cannot be told
 */
export function pixelsPerMetre(f, W, H) {
  let a = 0;
  let b = 0;
  const hx = (f.points[23].x + f.points[24].x) / 2;
  const hy = (f.points[23].y + f.points[24].y) / 2;
  for (let i = 11; i < POINTS; i += 1) {
    if ((f.points[i].v ?? 1) < TRACK.sure) continue;
    a += (f.points[i].x - hx) * W * f.world[i].x + (f.points[i].y - hy) * H * f.world[i].y;
    b += f.world[i].x ** 2 + f.world[i].y ** 2;
  }
  return b > 0 && a > 0 ? a / b : NaN;
}

/** Left and right points that a model may take for each other, limb by limb. */
const LIMBS = Object.freeze([[[25, 26], [27, 28], [29, 30], [31, 32]], [[13, 14], [15, 16], [17, 18], [19, 20], [21, 22]]]);

/**
 * Clean a film's points.
 * @param {{ width: number, height: number, frames: { t: number, people: number, light?: number,
 *   points?: { x: number, y: number, v?: number }[]|null, world?: { x: number, y: number, z: number }[]|null }[] }} film
 *   t in ms, ascending; points: 0–1 of the picture, y down; world: metres from the middle of the hips, y down, z smaller
 *   when nearer to the camera
 * @returns {{ ok: true, fps: number, t0: number, n: number, P: Float64Array, V: Float32Array, inside: Uint8Array,
 *   noise: number, tall: number }|{ ok: false, why: 'nobody'|'two'|'dark'|'short' }}
 *   t0: the film's time of the first frame, ms; P: n × 33 × [x right, y up, z toward the camera], figure units; V: how
 *   sure, n × 33; inside: per frame, bit 1 the feet
 *   and bit 2 the head are in the picture; noise: the points' trembling that was taken out (figure units); tall: the
 *   body's height as a share of the picture's
 */
export function cleanTrack(film) {
  const frames = (Array.isArray(film?.frames) ? film.frames : []).filter((f) => isNum(f?.t));
  const W = film?.width > 0 ? film.width : 1280;
  const H = film?.height > 0 ? film.height : 720;
  if (frames.length < 8 || frames[frames.length - 1].t - frames[0].t < TRACK.minSec * 1000) return { ok: false, why: 'short' };
  const seen = frames.filter((f) => f.people > 0 && f.points?.length === POINTS && f.world?.length === POINTS);
  const dark = median(frames.map((f) => f.light ?? 0.5)) < 0.12;
  if (seen.length < Math.max(8, frames.length * 0.25)) return { ok: false, why: dark ? 'dark' : 'nobody' };
  if (seen.filter((f) => f.people > 1).length > seen.length * 0.3) return { ok: false, why: 'two' };

  // metres → picture: how many pixels a metre is, per picture, steadied over a second
  const scales = seen.map((f) => pixelsPerMetre(f, W, H));
  const usual = median(scales);
  if (!(usual > 0)) return { ok: false, why: 'nobody' };
  const scaleAt = scales.map((_, i) => median(scales.slice(Math.max(0, i - 12), i + 13)) || usual);

  // an even 20 pictures a second, unsure points as gaps
  const t0 = seen[0].t;
  const t1 = Math.min(seen[seen.length - 1].t, t0 + TRACK.maxSec * 1000);
  const n = Math.max(2, Math.floor(((t1 - t0) / 1000) * TRACK.fps) + 1);
  const focal = TRACK.focal * Math.max(W, H);
  const raw = seen.map((f, k) => {
    const s = scaleAt[k];
    const away = focal / s;   // how far the body is from the phone, metres
    return f.points.map((p, i) => {
      const z = -f.world[i].z;
      const near = Math.max(0.5, Math.min(1.5, 1 - z / away));   // a hand held toward the phone looks bigger than it is
      return [((p.x - 0.5) * W * near) / s, ((0.5 - p.y) * H * near) / s, z, p.v ?? 1];
    });
  });
  const P = new Float64Array(n * POINTS * 3);
  const V = new Float32Array(n * POINTS);
  const inside = new Uint8Array(n);
  const gap = TRACK.gapSec * 1000;
  const inPicture = (p) => p.x > 0 && p.x < 1 && p.y > 0 && p.y < 1;
  for (let i = 0; i < POINTS; i += 1) {
    const good = [];
    seen.forEach((f, k) => { if (raw[k][i][3] >= TRACK.sure) good.push(k); });
    const keys = good.length >= 3 ? good : seen.map((_, k) => k);
    let j = 0;
    for (let f = 0; f < n; f += 1) {
      const t = t0 + (f * 1000) / TRACK.fps;
      while (j < keys.length - 2 && seen[keys[j + 1]].t <= t) j += 1;
      const a = keys[j];
      const b = keys[Math.min(keys.length - 1, j + 1)];
      const span = seen[b].t - seen[a].t;
      const k = span > 0 ? Math.max(0, Math.min(1, (t - seen[a].t) / span)) : 0;
      for (let d = 0; d < 3; d += 1) P[at3(f, i, d)] = raw[a][i][d] + (raw[b][i][d] - raw[a][i][d]) * k;
      V[f * POINTS + i] = good.length >= 3 && span <= gap ? Math.min(raw[a][i][3], raw[b][i][3]) : 0.1;
    }
  }
  {
    let j = 0;
    for (let f = 0; f < n; f += 1) {
      const t = t0 + (f * 1000) / TRACK.fps;
      while (j < seen.length - 1 && Math.abs(seen[j + 1].t - t) <= Math.abs(seen[j].t - t)) j += 1;
      const p = seen[j].points;
      inside[f] = ([27, 28].every((i) => inPicture(p[i])) && [31, 32].some((i) => inPicture(p[i])) ? 1 : 0)
        | ([0, 7, 8].some((i) => inPicture(p[i])) ? 2 : 0);
    }
  }

  unswap(P, n);

  // single wrong points out (the middle of three), then the trembling
  const column = new Float64Array(n);
  let rough = 0;
  let count = 0;
  for (let i = 0; i < POINTS; i += 1) {
    for (let d = 0; d < 3; d += 1) {
      for (let f = 0; f < n; f += 1) column[f] = P[at3(f, i, d)];
      const mid = column.slice();
      for (let f = 1; f < n - 1; f += 1) {
        const a = column[f - 1];
        const b = column[f];
        const c = column[f + 1];
        mid[f] = Math.max(Math.min(a, b), Math.min(Math.max(a, b), c));
      }
      const even = smooth(mid, d === 2 ? 1.6 : 0.8);
      for (let f = 0; f < n; f += 1) P[at3(f, i, d)] = even[f];
      if (d < 2 && i >= 11 && (i < 17 || i > 22)) {
        for (let f = 1; f < n - 1; f += 1) {
          rough += (column[f] - (column[f - 1] + column[f + 1]) / 2) ** 2 / 1.5;
          count += 1;
        }
      }
    }
  }

  // to the figure's size: the trunk, the thigh and the shin of a standing figure are 78 of its 99 units
  const len = (f, a, b) => Math.hypot(P[at3(f, a, 0)] - P[at3(f, b, 0)], P[at3(f, a, 1)] - P[at3(f, b, 1)], 0.6 * (P[at3(f, a, 2)] - P[at3(f, b, 2)]));
  const bone = (pairs) => {
    const all = [];
    for (let f = 0; f < n; f += 1) for (const [a, b] of pairs) all.push(len(f, a, b));
    all.sort((x, y) => x - y);
    return all[Math.floor(all.length * 0.8)];
  };
  const body = bone([[11, 23], [12, 24]]) + bone([[23, 25], [24, 26]]) + bone([[25, 27], [26, 28]]);
  const unit = 78 / body;
  for (let i = 0; i < P.length; i += 1) P[i] *= unit;
  return { ok: true, fps: TRACK.fps, t0, n, P, V, inside, noise: Math.sqrt(rough / Math.max(1, count)) * unit,
    tall: ((TRACK.height / unit) * usual) / H };
}

/** Put back limbs whose left and right the model exchanged for a while: the way that moves the points least is kept. */
function unswap(P, n) {
  for (const limb of LIMBS) {
    const prev = limb.map(([a, b]) => [a, b].map((i) => [0, 1].map((d) => P[at3(0, i, d)])));
    let swapped = false;
    for (let f = 1; f < n; f += 1) {
      let stay = 0;
      let cross = 0;
      limb.forEach(([a, b], k) => {
        const A = [0, 1].map((d) => P[at3(f, a, d)]);
        const B = [0, 1].map((d) => P[at3(f, b, d)]);
        const d = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
        stay += d(A, prev[k][0]) + d(B, prev[k][1]);
        cross += d(B, prev[k][0]) + d(A, prev[k][1]);
      });
      // a change of sides has to be a jump, not two limbs passing each other
      if (cross < stay * 0.5 && stay - cross > 0.12 * limb.length) swapped = !swapped;
      limb.forEach(([a, b], k) => {
        if (swapped) {
          for (let d = 0; d < 3; d += 1) {
            const x = P[at3(f, a, d)];
            P[at3(f, a, d)] = P[at3(f, b, d)];
            P[at3(f, b, d)] = x;
          }
        }
        prev[k] = [a, b].map((i) => [0, 1].map((d) => P[at3(f, i, d)]));
      });
    }
  }
}

/** The middle of two points in a frame. @returns {[number, number, number]} */
export const midOf = (P, f, a, b) => [0, 1, 2].map((k) => (P[at3(f, a, k)] + P[at3(f, b, k)]) / 2);

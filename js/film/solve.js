// Fit the figure's body to what the film showed (4.4, ARCHITECTURE §10 D67). The film gives directions (this thigh points
// there) and contacts (this heel stays on the floor, at one spot); the rider's arms and legs are not as long as the
// mannequin's, so the mannequin takes the directions and keeps the contacts: for every phase the least of both errors,
// found by a small damped Gauss-Newton. Pure maths with the rig's own sizes (js/figure/rig.js).

import { B, FOOT, FRONT } from '../figure/rig.js';

const RAD = Math.PI / 180;
const cs = (a) => Math.cos(a * RAD);
const sn = (a) => Math.sin(a * RAD);
const go = (p, a, l) => [p[0] + cs(a) * l, p[1] + sn(a) * l];
const loc = (p, a, x, y) => [p[0] + cs(a) * x - sn(a) * y, p[1] + sn(a) * x + cs(a) * y];
/** An angle brought to (-180, 180]. */
export const wrap = (a) => ((((a + 180) % 360) + 360) % 360) - 180;

/** What a pad of the body is: how far its middle is from the surface it lies on. */
export const PADS = Object.freeze({ heel: 2.6, toe: 1.7, knee: B.rShin[0], ankle: B.rShin[1], elbow: B.rUarm[1], wrist: B.rPalm, pelvis: B.rPelvis,
  chest: B.rChest, head: B.headR, hip: FRONT.rHip, sho: FRONT.rSho });

/**
 * The body's points for a state, the rig's forward kinematics without its drawing.
 * @param {object} st x y tr sp nk tw, N and F: { th, sh, t1, t2, ft, ua, fa, u1, u2 } (degrees; t and u: tilts out of the
 *   picture) @param {boolean} front
 */
export function points(st, front) {
  const up = st.tr - st.sp;
  const hip = [st.x, st.y];
  const waist = go(hip, st.tr, B.lumbar);
  const sho = go(waist, up, B.thorax);
  const P = { hip, waist, sho, pelvis: front ? hip : loc(hip, st.tr, 0.8, 1), chest: front ? go(waist, up, 10.6) : loc(waist, up, 10.6, -1.4) };
  for (const s of ['N', 'F']) {
    const m = s === 'F' ? 1 : -1;
    const l = st[s];
    const h = front ? go(hip, st.tr - 90, m * FRONT.hipW) : hip;
    const o = front ? go(sho, up - 90, m * FRONT.shoW * cs(st.tw)) : st.tw ? go(sho, up - 90, -m * FRONT.shoW * sn(st.tw)) : sho;
    const knee = go(h, l.th, B.thigh * cs(l.t1));
    const ankle = go(knee, l.sh, B.shin * cs(l.t2));
    const elbow = go(o, l.ua, B.uarm * cs(l.u1));
    const wrist = go(elbow, l.fa, B.farm * cs(l.u2));
    const fist = go(wrist, l.fa, B.fist * cs(l.u2));
    const pad = ([fx, fy]) => {
      if (!front) return loc(ankle, l.ft, fx, fy);
      const a = fx * sn(l.ft) + fy * cs(l.ft);
      const b = m * fx * cs(l.ft) * sn(FRONT.toeOut);
      return [ankle[0] + cs(st.tr) * a + cs(st.tr - 90) * b, ankle[1] + sn(st.tr) * a + sn(st.tr - 90) * b];
    };
    Object.assign(P, { [`hip${s}`]: h, [`sho${s}`]: o, [`knee${s}`]: knee, [`ankle${s}`]: ankle, [`elbow${s}`]: elbow, [`wrist${s}`]: wrist, [`fist${s}`]: fist,
      [`heel${s}`]: pad(FOOT.heelC), [`toe${s}`]: pad(FOOT.toeC) });
  }
  return P;
}

/**
 * The least of a list of errors (a damped Gauss-Newton with numeric slopes).
 * @param {number[]} start @param {number[]} step a small step for each number @param {(v: number[]) => number[]} errors
 * @returns {{ v: number[], cost: number }}
 */
export function least(start, step, errors, rounds = 14) {
  const n = start.length;
  let v = start.slice();
  let r = errors(v);
  let cost = r.reduce((s, e) => s + e * e, 0);
  let damp = 1e-3;
  for (let round = 0; round < rounds; round += 1) {
    const J = v.map((_, j) => {
      const w = v.slice();
      w[j] += step[j];
      return errors(w).map((e, i) => (e - r[i]) / step[j]);
    });
    const A = J.map((a) => J.map((b) => a.reduce((s, x, i) => s + x * b[i], 0)));
    const g = J.map((a) => a.reduce((s, x, i) => s + x * r[i], 0));
    let better = false;
    for (let tries = 0; tries < 6 && !better; tries += 1) {
      const d = solveLinear(A.map((row, i) => row.map((x, j) => (i === j ? x * (1 + damp) + 1e-9 : x))), g.map((x) => -x));
      const w = v.map((x, i) => x + d[i]);
      const e = errors(w);
      const c = e.reduce((s, x) => s + x * x, 0);
      if (c < cost) {
        better = cost - c > cost * 1e-5;
        v = w;
        r = e;
        cost = c;
        damp = Math.max(1e-6, damp / 6);
        if (!better) return { v, cost };
      } else damp *= 9;
    }
    if (!better) break;
  }
  return { v, cost };
}

/** A small system of linear equations, by elimination with pivots. */
function solveLinear(A, b) {
  const n = b.length;
  for (let c = 0; c < n; c += 1) {
    let p = c;
    for (let r = c + 1; r < n; r += 1) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]];
    [b[c], b[p]] = [b[p], b[c]];
    const d = A[c][c] || 1e-12;
    for (let r = c + 1; r < n; r += 1) {
      const f = A[r][c] / d;
      if (!f) continue;
      for (let k = c; k < n; k += 1) A[r][k] -= f * A[c][k];
      b[r] -= f * b[c];
    }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r -= 1) {
    let s = b[r];
    for (let k = r + 1; k < n; k += 1) s -= A[r][k] * x[k];
    x[r] = s / (A[r][r] || 1e-12);
  }
  return x;
}

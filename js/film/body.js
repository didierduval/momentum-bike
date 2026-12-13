// From the clean rep's points to a body the figure rig understands (4.4, ARCHITECTURE §10 D67): which way the body is turned
// to the phone, the side or the front view, the film turned until the body stands exactly side on or front on, and every
// point under the rig's names: N the side nearer to the viewer, F the one behind it (front view: N its right). A film taken
// from the other side is mirrored, so a figure always faces right, like the catalogue's. Pure maths.

import { POINT, at3 } from './track.js';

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

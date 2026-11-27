// Pose definitions (2.0 H3; ARCHITECTURE §10 D37, PLAN §1.1, §8.4): the band figures — band chest press, band overhead
// press, band biceps curl. Each entry is a PoseDef of js/figure/rig.js, the frozen format: no copy (names and tips
// are ex.<id>.* keys) and no form checks (they live in tests/figure-checks-band.mjs). js/figure/poses.js registers
// them. Side views: u = 0 starts the held start pose, the end pose is held at 0.36–0.44; out in 0.3 of the loop, back
// in 0.56 (≈ 1 s and 2 s at the reference tempo). Two strands, the near one over the body and under the near arm, the
// far one behind; both stay stretched (never a sag).

import { ankleFromHeel } from './rig.js';

const freeze = (o) => {
  for (const v of Object.values(o)) if (v && typeof v === 'object') freeze(v);
  return Object.freeze(o);
};

/** @type {readonly import('./rig.js').PoseDef[]} */
export const POSES = freeze([
  // Door post behind at chest height (the far anchor sits 4.5, 1.4 short: the rig shifts it onto the same knot);
  // staggered stance, trunk 7° into the press; hands from the chest, elbows back, to straight arms. No focus: the band
  // crosses the chest and runs under the arms.
  {
    id: 'band-chest-press', dur: 3000, focus: [],
    props: [{ type: 'floor' }, { type: 'shadow', at: 3, rx: 24 },
      { type: 'band', from: [-39, 69.1], to: 'fistF', rest: 40, far: true, z: 'back' },
      { type: 'post', x: -36, y: 70.5 },
      { type: 'band', from: [-34.5, 70.5], to: 'fistN', rest: 40, z: 'mid' }],
    base: { x: 0, y: 50, trunk: 83, abs: { foot: 0 },
      ik: { legN: ankleFromHeel(9.2, 0), legF: ankleFromHeel(-13.5, 0), arm: [7.9, 70] } },
    keys: [[0, {}], [0.06, {}], [0.2, { ik: { arm: [21.7, 68.3] } }], [0.36, { ik: { arm: [35.3, 75.3] } }],
      [0.44, { ik: { arm: [35.3, 75.3] } }], [0.72, { ik: { arm: [21.7, 68.3] } }]],
  },
  // Band under the middle of each foot; hands at the shoulders, pressed straight up to straight arms, the forearms
  // vertical all the way (wrists over the elbows); trunk upright and still: no arch.
  {
    id: 'band-overhead-press', dur: 3000, focus: ['uarm'],
    props: [{ type: 'floor' }, { type: 'shadow', at: 5 },
      { type: 'band', from: [4.4, 0.4], to: 'fistF', rest: 74, far: true, z: 'back' },
      { type: 'band', from: [4.4, 0.4], to: 'fistN', rest: 74, z: 'mid' }],
    base: { x: 1.4, y: 51.5, trunk: 90, el: 143.1, abs: { foot: 0, uarm: -53.1 }, ik: { leg: ankleFromHeel(0, 0) } },
    keys: [[0, {}], [0.06, {}], [0.36, { el: 7, abs: { uarm: 81.4 } }], [0.44, { el: 7, abs: { uarm: 81.4 } }]],
  },
  // Band under the feet; upper arms still, elbows at the sides of the waist; only the elbows bend, from arms long to
  // the hands at the shoulders, wrists straight; lowered in about twice the time.
  {
    id: 'band-bicep-curl', dur: 3000, focus: ['uarm'],
    props: [{ type: 'floor' }, { type: 'shadow', at: 5 },
      { type: 'band', from: [4.4, 0.4], to: 'fistF', rest: 40, far: true, z: 'back' },
      { type: 'band', from: [4.4, 0.4], to: 'fistN', rest: 40, z: 'mid' }],
    base: { x: 1.4, y: 51.5, trunk: 90, el: 8, abs: { foot: 0, uarm: -88 }, ik: { leg: ankleFromHeel(0, 0) } },
    keys: [[0, {}], [0.06, {}], [0.36, { el: 138 }], [0.44, { el: 138 }]],
  },
]);

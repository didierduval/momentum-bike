// Pose definitions (2.0 F4; ARCHITECTURE §10 D37, PLAN §1.1, §8.4): the figures prototyped in figure-proto/ —
// squat, push-up, glute bridge, band row, kettlebell swing (its two-handed dumbbell row is not the catalogue's one-arm
// row and is dropped). Each entry is a PoseDef of js/figure/rig.js, the frozen format: no copy (names and tips are
// ex.<id>.* keys) and no form checks (they live in tests/figure-checks*.mjs). js/figure/poses.js registers them.
// S0 STUB: empty until F4 fills it.

/** @type {readonly import('./rig.js').PoseDef[]} */
export const POSES = Object.freeze([]);

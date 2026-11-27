// Pose definitions (2.0 H2; ARCHITECTURE §10 D37, PLAN §1.1): the moving figures — mountain climber, knee push-up,
// reverse lunge, high knees. Each entry is a PoseDef of js/figure/rig.js, the frozen format: no copy (names and tips
// are ex.<id>.* keys) and no form checks (they live in tests/figure-checks-moving.mjs). js/figure/poses.js registers
// them. S0 STUB: empty until H2 fills it.

/** @type {readonly import('./rig.js').PoseDef[]} */
export const POSES = Object.freeze([]);

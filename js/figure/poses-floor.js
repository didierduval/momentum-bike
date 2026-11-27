// Pose definitions (2.0 H1; ARCHITECTURE §10 D37, PLAN §1.1): the floor figures — plank (a hold), crunch, dead bug,
// bird dog. Each entry is a PoseDef of js/figure/rig.js, the frozen format: no copy (names and tips are ex.<id>.*
// keys) and no form checks (they live in tests/figure-checks-floor.mjs). js/figure/poses.js registers them.
// Side views on a mat (props floor and mat only). u = 0 is the start pose and u = 0.5 lies in the held end pose, so a
// still pair can take those two phases. The keys pause only briefly at either end (≤ 0.2 of the loop): the player
// re-times a loop to the exercise's tempo and adds the tempo's hold at the end pose. The dead bug and the bird dog
// move one diagonal — the far arm with the near leg, so the head never hides the arm in front of it; the player
// mirrors the figure for the other side.

const MAT = 1.6; // the mat's thickness: the floor figures lie, kneel or rest on its top

const freeze = (o) => {
  for (const v of Object.values(o)) if (v && typeof v === 'object') freeze(v);
  return Object.freeze(o);
};

// Bird dog's reach: far arm forward and near leg back, both level and long, the near foot flexed.
const REACH = { abs: { uarmF: 5, farmF: 5, handF: 5, thighN: -180, shinN: 180, footN: 270 } };

/** @type {readonly import('./rig.js').PoseDef[]} */
export const POSES = freeze([
  // Forearm plank, held: toes tucked, elbows under the shoulders, forearms and palms on the mat, heels to head in line.
  {
    id: 'plank', dur: 4000, focus: ['pelvis', 'chest'],
    props: [{ type: 'floor' }, { type: 'mat', x0: -58, x1: 56, h: MAT }],
    base: { trunk: 7.49, hip: 0, knee: 0, neck: 0, hands: 'flat', pin: ['toeCN', -46, MAT + 1.7],
      abs: { foot: -52, uarm: -90, farm: -2.37, hand: -3.77 } },
    keys: [[0, {}]],
  },
  // Crunch: feet flat, knees bent; the upper back curls off the mat about the waist while the low back and the pelvis
  // stay down; fists by the ears, the arms turning with the head (sh + neck constant), so they never pull it; the head
  // follows the thorax (neck 11 -> 17). Up in 0.32 of the loop, lowered in 0.52.
  {
    id: 'crunch', dur: 3000, focus: ['pelvis', 'chest'],
    props: [{ type: 'floor' }, { type: 'mat', x0: -60, x1: 46, h: MAT }],
    base: { trunk: 185, pin: ['butt', -4, MAT + 0.12], el: 132.2, wr: 69.8,
      abs: { foot: 0 }, ik: { leg: [26, MAT + 3.6] } },
    keys: [
      [0.00, { spine: 0, neck: 11.3, sh: 105 }],
      [0.04, { spine: 0, neck: 11.3, sh: 105 }],
      [0.36, { spine: 30, neck: 17, sh: 99.3 }],
      [0.52, { spine: 30, neck: 17, sh: 99.3 }],
    ],
  },
  // Dead bug: back flat on the mat, head resting, arms up, hips and knees at 90 degrees; the far arm reaches overhead
  // and the near leg straightens to hover above the mat, then both come back.
  {
    id: 'dead-bug', dur: 4000, focus: ['pelvis', 'chest'],
    props: [{ type: 'floor' }, { type: 'mat', x0: -62, x1: 46, h: MAT }],
    base: { trunk: 185, pin: ['chestLow', -30, MAT], headRest: MAT, abs: { uarm: 90, farm: 90, thigh: 90, shin: 0 } },
    keys: [
      [0.00, {}],
      [0.06, {}],
      [0.40, { abs: { uarmF: 164, farmF: 164, thighN: 5, shinN: 5 } }],
      [0.56, { abs: { uarmF: 164, farmF: 164, thighN: 5, shinN: 5 } }],
    ],
  },
  // Bird dog: hands under the shoulders, knees under the hips, tops of the feet on the mat; the far arm and the near
  // leg reach out level and long and settle there, the trunk and hips still. The 2 s hold is the tempo's (the player
  // spends tempo.hold at the end pose, on top of the keys' own pauses), so the keys pause only briefly at the reach.
  // The in-between keys flex the near foot only once its knee is off the mat.
  {
    id: 'bird-dog', dur: 4000, focus: ['pelvis', 'chest'],
    props: [{ type: 'floor' }, { type: 'mat', x0: -44, x1: 50, h: MAT }],
    base: { x: 0, y: MAT + 28.2, trunk: 12.32, neck: 8, hands: 'flat',
      abs: { uarm: -90, farm: -90, hand: -4.53, thigh: -90, shin: 183.1, foot: 198 } },
    keys: [
      [0.00, {}],
      [0.04, {}],
      [0.157, { abs: { uarmF: -68.5, farmF: -68.5, handF: -2.4, thighN: -110.3, shinN: 182.4, footN: 203 } }],
      [0.42, REACH],
      [0.58, REACH],
      [0.86, { abs: { uarmF: -65.4, farmF: -65.4, handF: -2.1, thighN: -113.3, shinN: 182.3, footN: 205 } }],
    ],
  },
]);

// Pose definitions (4.20, group C; ARCHITECTURE §10 D37, D85): push-ups and presses on the knees and the two yoga flows —
// close knee push-up, kneeling triceps press, knee pike push-up, knee dive push-up, child's pose to cobra, downward to
// upward dog. PoseDefs of js/figure/rig.js (figure id = exercise id), registered by js/figure/poses.js, checked in
// tests/figure-checks-4-20.mjs. The hands stay put (IK) while the body moves over them.
//   close-knee-push-up       a straight line from the knees to the shoulders, the hands close below the breastbone, the
//                            elbows along the ribs.
//   kneeling-triceps-press   the same line, the hands clasped far in front: the elbows sink to the mat and press up again.
//   knee-pike-push-up        hips high over the knees: the head sinks between the hands and comes up again.
//   knee-dive-push-up        from the hips far back the chest glides low over the hands, then presses up and back.
//   childs-pose-to-cobra     sitting back with the arms long, forward low over the mat into the cobra, and back.
//   down-dog-to-up-dog       hips high, through the plank into an upward dog, and back.

const MAT = 1.6;

const freeze = (o) => {
  for (const v of Object.values(o)) if (v && typeof v === 'object') freeze(v);
  return Object.freeze(o);
};
/** There and back, a moment at both ends. */
const rep = (a, b) => [[0, a], [0.06, a], [0.42, b], [0.5, b]];
const MATTED = (x0, x1) => [{ type: 'floor' }, { type: 'mat', x0, x1, h: MAT }];
// on the knees: the shins on the mat (or crossed up behind, as in the knee push-up), the near knee pinned
const KNEES = { pin: ['kneeN', 0, MAT + 4.2], hands: 'flat' };
const UPSHIN = { shin: 135, foot: 190, hand: 0 }, DOWNSHIN = { shin: 183, foot: 198, hand: 0 };

// knee dive push-up: hips back, gliding low, chest low past the hands, pressed up
const KD_BACK = { trunk: -12, neck: -4, abs: { thigh: -48 } }, KD_GLIDE = { trunk: -12, neck: -12, abs: { thigh: -97 } };
const KD_LOW = { trunk: 11, neck: -16, abs: { thigh: -169 } }, KD_TOP = { trunk: 33, neck: -6, abs: { thigh: -147 } };
const KD_FOURS = { trunk: 6, neck: -5, abs: { thigh: -104 } };
// child's pose to cobra: sitting back, gliding low, the cobra, on hands and knees
const CC_CHILD = { trunk: 2, spine: 4, neck: 24, abs: { thigh: -36 } }, CC_GLIDE = { trunk: -10, spine: -4, neck: -8, abs: { thigh: -95 } };
const CC_COBRA = { trunk: 24, spine: -30, neck: -14, abs: { thigh: -175 } }, CC_FOURS = { trunk: 5, spine: 2, neck: 4, abs: { thigh: -90 } };
// downward dog; through the plank; upward dog
const DD_DOWN = { trunk: -40, spine: 0, hip: 92, neck: 0, abs: { foot: 0 } }, DD_PLANK = { trunk: 17.5, spine: 0, hip: 0, neck: -6, abs: { foot: -30 } };
const DD_UP = { trunk: 21.2, spine: -44, hip: -17.1, neck: -12, abs: { foot: -58 } };

/** @type {readonly import('./rig.js').PoseDef[]} */
export const POSES = freeze([
  {
    id: 'close-knee-push-up', dur: 3000, focus: ['uarm'], props: MATTED(-26, 66),
    base: { ...KNEES, abs: UPSHIN, ik: { arm: [41, 4.2] } },
    keys: rep({ trunk: 34 }, { trunk: 11.4 }),
  },
  {
    id: 'kneeling-triceps-press', dur: 3000, focus: ['uarm'], props: MATTED(-26, 74),
    base: { ...KNEES, hands: 'fist', abs: UPSHIN, ik: { arm: [60, 5] } },
    keys: rep({ trunk: 30 }, { trunk: 16.5 }),
  },
  {
    id: 'knee-pike-push-up', dur: 3000, focus: ['uarm'], props: MATTED(-30, 52),
    base: { ...KNEES, abs: DOWNSHIN, ik: { arm: [40, 4.2] } },
    keys: rep({ trunk: 6, neck: 0, abs: { thigh: -80 } }, { trunk: -16, neck: 14, abs: { thigh: -92 } }),
  },
  {
    id: 'knee-dive-push-up', dur: 4000, focus: ['uarm', 'chest'], props: MATTED(-30, 72),
    base: { ...KNEES, abs: DOWNSHIN, ik: { arm: [42, 4.2] } },
    keys: [[0, KD_BACK], [0.06, KD_BACK], [0.27, KD_GLIDE], [0.45, KD_LOW], [0.5, KD_LOW], [0.7, KD_TOP], [0.8, KD_FOURS]],
  },
  {
    id: 'childs-pose-to-cobra', dur: 6000, focus: ['waist', 'chest'], props: MATTED(-34, 60),
    base: { ...KNEES, abs: DOWNSHIN, ik: { arm: [38, 4.2] } },
    keys: [[0, CC_CHILD], [0.06, CC_CHILD], [0.26, CC_GLIDE], [0.44, CC_COBRA], [0.52, CC_COBRA], [0.76, CC_FOURS]],
  },
  {
    id: 'down-dog-to-up-dog', dur: 6000, focus: ['chest', 'thigh'], props: MATTED(-50, 50),
    base: { pin: ['toeCN', -29, 3.3], knee: 0, hands: 'flat', abs: { hand: 0 }, ik: { arm: [39, 4.2] } },
    keys: [[0, DD_DOWN], [0.06, DD_DOWN], [0.27, DD_PLANK], [0.45, DD_UP], [0.52, DD_UP], [0.76, DD_PLANK]],
  },
]);

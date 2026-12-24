// Pose definitions (4.20, group C; ARCHITECTURE §10 D37, D85): push-ups and presses on the knees and the two yoga flows —
// close knee push-up, kneeling triceps press, knee pike push-up, knee dive push-up, child's pose to cobra, downward to
// upward dog. PoseDefs of js/figure/rig.js (figure id = exercise id), registered by js/figure/poses.js, checked in
// tests/figure-checks-4-20.mjs. The hands stay put (IK) while the body moves over them.
//   close-knee-push-up       a straight line from the knees to the head, the lower legs in the air, the hands side by side
//                            below the breastbone, the elbows along the ribs.
//   kneeling-triceps-press   on hands and knees, the thighs upright all the time, the hands clasped on the mat below the face:
//                            only the elbows sink to the mat and press up again.
//   knee-pike-push-up        hips high over the knees, the hands wide: the elbows bend out over upright forearms and stay in the
//                            air, the head sinks between the hands and comes up again.
//   knee-dive-push-up        from the hips far back the chest glides low over the hands, then presses up and back.
//   childs-pose-to-cobra     sitting back with the arms long; on straight arms over the hands and knees, then the hips sink, the
//                            chest lifts into a high arch and the feet come off the mat; and back the same way.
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
// knee pike push-up: up; two moments on the way; down. The arms are drawn out to the sides (`fwd`): joint for joint they put the
// hand on the same spot, for the hand has no target here
const kp = (trunk, neck, uarm, farm, sh, el) => ({ trunk, neck, abs: { uarm, farm }, fwd: { sh, el } });
const KP_UP = kp(2.8, 12, -60.7, -77.1, 28.9, -14.8), KP_BEND = kp(-3.4, 16, -43.7, -86.7, 39.2, -35.4);
const KP_SINK = kp(-14.3, 26, -17.3, -91.3, 44.8, -46.1), KP_DOWN = kp(-22, 32, 0.6, -89.9, 43.2, -43.1);
// child's pose to cobra: sitting back, rising, on hands and knees, the hips sinking, the cobra. Each trunk leaves the shoulder an
// arm's length from the hand, so the arms stay straight all the way
const cc = (trunk, spine, neck, thigh, shin = 183) => ({ trunk, spine, neck, abs: { thigh, shin } });
const CC_CHILD = cc(-6.4, 6, 18, -34), CC_RISE = cc(3.4, 5.8, 8, -55.4), CC_FOURS = cc(9.4, -0.4, 6, -93.9);
const CC_SINK = cc(10.8, -22.9, 26, -130.4, 178), CC_COBRA = cc(42.2, -44, -6, -170, 126);
// downward dog; through the plank; upward dog
const DD_DOWN = { trunk: -40, spine: 0, hip: 92, neck: 0, abs: { foot: 0 } }, DD_PLANK = { trunk: 17.5, spine: 0, hip: 0, neck: -6, abs: { foot: -30 } };
const DD_UP = { trunk: 21.2, spine: -44, hip: -17.1, neck: -12, abs: { foot: -58 } };

/** @type {readonly import('./rig.js').PoseDef[]} */
export const POSES = freeze([
  {
    id: 'close-knee-push-up', dur: 3000, focus: ['uarm'], props: MATTED(-26, 66),
    farArm: [3.1, 1], base: { ...KNEES, abs: UPSHIN, ik: { arm: [41, 4.2] } },
    keys: rep({ trunk: 34 }, { trunk: 11.4 }),
  },
  {
    id: 'kneeling-triceps-press', dur: 3000, focus: ['uarm'], props: MATTED(-34, 58),
    farArm: [0, 0], base: { ...KNEES, hands: 'fist', neck: 8, abs: { ...DOWNSHIN, thigh: -90 }, ik: { arm: [43.5, 4.9] } },
    keys: rep({ trunk: 7.2 }, { trunk: -14.7 }),
  },
  {
    id: 'knee-pike-push-up', dur: 3000, focus: ['uarm'], props: MATTED(-34, 56),
    farArm: [7, 2.2], base: { ...KNEES, abs: { ...DOWNSHIN, thigh: -90 } },
    keys: [[0, KP_UP], [0.06, KP_UP], [0.16, KP_BEND], [0.31, KP_SINK], [0.42, KP_DOWN], [0.5, KP_DOWN], [0.67, KP_SINK], [0.86, KP_BEND]],
  },
  {
    id: 'knee-dive-push-up', dur: 4000, focus: ['uarm', 'chest'], props: MATTED(-30, 72),
    base: { ...KNEES, abs: DOWNSHIN, ik: { arm: [42, 4.2] } },
    keys: [[0, KD_BACK], [0.06, KD_BACK], [0.27, KD_GLIDE], [0.45, KD_LOW], [0.5, KD_LOW], [0.7, KD_TOP], [0.8, KD_FOURS]],
  },
  {
    id: 'childs-pose-to-cobra', dur: 6000, focus: ['waist', 'chest'], props: MATTED(-34, 60),
    base: { ...KNEES, abs: DOWNSHIN, ik: { arm: [40, 4.2] } },
    keys: [[0, CC_CHILD], [0.06, CC_CHILD], [0.13, CC_RISE], [0.2, CC_FOURS], [0.27, CC_SINK], [0.44, CC_COBRA], [0.52, CC_COBRA],
      [0.71, CC_SINK], [0.79, CC_FOURS], [0.88, CC_RISE]],
  },
  {
    id: 'down-dog-to-up-dog', dur: 6000, focus: ['chest', 'thigh'], props: MATTED(-50, 50),
    base: { pin: ['toeCN', -29, 3.3], knee: 0, hands: 'flat', abs: { hand: 0 }, ik: { arm: [39, 4.2] } },
    keys: [[0, DD_DOWN], [0.06, DD_DOWN], [0.27, DD_PLANK], [0.45, DD_UP], [0.52, DD_UP], [0.76, DD_PLANK]],
  },
]);

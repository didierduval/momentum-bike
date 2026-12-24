// Pose definitions (4.20, group B; ARCHITECTURE §10 D37, D85): the mobility moves drawn from the front — loose-arm twists,
// trunk twists, golf swings, march and clap, wide squat with arm circles, side lunge sweeps, horse stance, neck rolls, seated
// knee openers. PoseDefs of js/figure/rig.js (figure id = exercise id), registered by js/figure/poses.js, checked in
// tests/figure-checks-4-20.mjs. N is the figure's right, on the image's left. An arm or a leg that comes toward the viewer
// is a direction in the picture (`abs`) and a tilt out of it (`fwd`).
//   loose-arm-twist    feet apart, the trunk turns from side to side and the loose arms fly round the body after it.
//   trunk-twist        elbows out and the fists before the chest, the trunk turns from side to side over quiet hips.
//   golf-swing         both arms swing low past the knees and up to one side, apart: one flies long and high, the other bends
//                      across the belly; the trunk turns and leans along, the back heel lifts. Then to the other side.
//   march-and-clap     a knee comes up to hip height and the hands clap over it, the arms open wide between two knees.
//   squat-arm-circle   feet wide, knees out: down with the arms crossed low, up with the arms opening wide and overhead.
//   side-lunge-sweep   feet wide: tall with the arms overhead, then into one knee while the arms sweep to the other foot.
//   horse-stance       a hold: a wide, low squat with the back upright, the palms together before the chest.
//   neck-roll          the head hangs to one shoulder, bows and rolls over the chest to the other; never backward.
//   knee-opener        sitting tall, feet together, the hands on the shins: the knees sink open and come up again.

import { FRONT } from './rig.js';

const MAT = 1.6;

const freeze = (o) => {
  for (const v of Object.values(o)) if (v && typeof v === 'object') freeze(v);
  return Object.freeze(o);
};
/** Both feet planted: the ankles so far apart from the middle. */
const feet = (w) => ({ legN: [-w, 3.6], legF: [w, 3.6] });
/** Both arms: their directions, upper arm and forearm of the right, then of the left, and the same four tilts. */
const arms = (uN, fN, uF, fF, ...tilt) => ({ abs: { uarmN: uN, farmN: fN, uarmF: uF, farmF: fF },
  ...(tilt.length ? { fwd: { shN: tilt[0], elN: tilt[1], shF: tilt[2], elF: tilt[3] } } : {}) });
/** The other way round: right and left change places. */
const flip = (a) => Math.round((-180 - a) * 10) / 10;
const mirrored = ({ abs: a, fwd: f }) => arms(flip(a.uarmF), flip(a.farmF), flip(a.uarmN), flip(a.farmN), ...(f ? [f.shF, f.elF, f.shN, f.elN] : []));

// loose-arm twists: turned to its right, the left arm across the front, the right one trailing; half way
const LT = arms(-122, -108, -128, -132, -20, 10, 12, 3), LT_MID = arms(-128, -95, -52, -85, 8, 2, 8, 2);
// trunk twists: turned to its right; facing the viewer
const TT = arms(-169.5, 0.3, -149.3, 179.7, 17, 27, 70, -116), TT_L = arms(-30.7, 0.3, -10.5, 179.7, 70, -116, 17, 27), TT_MID = arms(-159, 0.2, -21, 179.8, 60.7, -61.7, 60.7, -61.7);
// golf swings: up on its left (the image's right), its left arm long and high, its right one across the belly; and low
const GS = arms(-97, 2, 40, 48, 14, -4, 12, 0), GS_LOW = arms(-94, -88, -86, -92, 14, 6, 14, 6);
const GS_L = { x: 6, trunk: 85, spine: 8, twist: 45, ankleN: -24, ik: { legN: [-15, 7.3] }, ...GS };
const GS_R = { x: -6, trunk: 95, spine: -8, twist: -45, ankleF: -24, ik: { legF: [15, 7.3] }, ...mirrored(GS) };
// march and clap: arms wide; the right knee up, the hands over it
const MC_OPEN = arms(-182, -202, 2, 22, 10, 4, 10, 4);
const MC_CLAP = arms(-100, -43, -123, -128, 43, 7, 44, 0);
const MC_N = { abs: MC_CLAP.abs, fwd: { ...MC_CLAP.fwd, hipN: 84, kneeN: 84, hipF: 0, kneeF: 0 } };
const MC_F = { abs: mirrored(MC_CLAP).abs, fwd: { ...mirrored(MC_CLAP).fwd, hipN: 0, kneeN: 0, hipF: 84, kneeF: 84 } };
// wide squat: up with the arms overhead; down with the arms crossed
const SA_UP = { y: 48.1, sh: 168, el: 6 }, SA_LOW = { y: 30, sh: -18, el: -6 };
// side lunge sweeps: tall; sunk into the right knee, the arms to the left foot
const SL_UP = { x: 0, y: 45, spine: 0, neck: 0, ...arms(-262, -266, 82, 86) };
const SL_N = { x: -13, y: 34.6, spine: 34, neck: 8, ...arms(-48, -44, -40, -38) };
const SL_F = { x: 13, y: 34.6, spine: -34, neck: -8, ...mirrored(arms(-48, -44, -40, -38)) };
// horse stance: standing wide, the arms hanging
const HS_UP = { y: 47, ...arms(-100, -95, -80, -85, 4, 2, 4, 2) };
// knee opener: knees together; half open; open
const legs = (th, sh, t, k) => ({ abs: { thighN: 180 - th, shinN: -180 - sh, thighF: th, shinF: sh }, fwd: { hip: t, knee: k } });
const KO_IN = legs(86.6, -97.8, 30.3, 8.6), KO_MID = legs(50.8, -130.5, 32.2, 12.2), KO_OUT = legs(14.6, -163.1, 31.8, 11.5);

const FLOOR = (rx = 16) => [{ type: 'floor' }, { type: 'shadow', at: 0, rx }];

/** @type {readonly import('./rig.js').PoseDef[]} */
export const POSES = freeze([
  {
    id: 'loose-arm-twist', view: 'front', dur: 2000, focus: ['chest', 'waist'], props: FLOOR(18),
    base: { y: 50.3, ik: feet(12) },
    keys: [[0, { x: -2.5, twist: -52, ...LT }], [0.25, { x: 0, ...LT_MID }], [0.5, { x: 2.5, twist: 52, ...mirrored(LT) }], [0.75, { x: 0, ...LT_MID }]],
  },
  {
    id: 'trunk-twist', view: 'front', dur: 2000, focus: ['chest', 'waist'], props: FLOOR(18),
    base: { y: 50.5, ik: feet(12) },
    keys: [[0, { twist: -45, ...TT }], [0.25, TT_MID], [0.5, { twist: 45, ...TT_L }], [0.75, TT_MID]],
  },
  {
    id: 'golf-swing', view: 'front', dur: 2000, reps: 2, focus: ['uarm', 'chest'], props: FLOOR(20),
    base: { y: 50, ik: feet(15), fwd: { neck: 0 } },
    keys: [[0, GS_L], [0.25, { y: 47, ...GS_LOW, fwd: { ...GS_LOW.fwd, neck: 38 } }], [0.5, GS_R],
      [0.75, { y: 47, ...GS_LOW, fwd: { ...GS_LOW.fwd, neck: 38 } }]],
  },
  {
    id: 'march-and-clap', view: 'front', dur: 1000, reps: 2, focus: ['thigh', 'pelvis'], props: FLOOR(14),
    base: { y: 51.4, hip: 5, abs: {}, fwd: { hip: 0, knee: 0 } },
    keys: [[0, MC_OPEN], [0.25, MC_N], [0.5, MC_OPEN], [0.75, MC_F]],
    order: ['back', 'torso', 'head', 'farLeg', 'nearLeg', 'mid', 'farArm', 'nearArm', 'front'],
  },
  {
    id: 'squat-arm-circle', view: 'front', dur: 4000, focus: ['thigh', 'pelvis'], props: FLOOR(28),
    base: { ik: feet(21) },
    keys: [[0, SA_UP], [0.06, SA_UP], [0.42, SA_LOW], [0.5, SA_LOW]],
  },
  {
    id: 'side-lunge-sweep', view: 'front', dur: 3000, reps: 2, focus: ['thigh', 'pelvis'], props: FLOOR(34),
    base: { ik: feet(27) },
    keys: [[0, SL_UP], [0.22, SL_N], [0.28, SL_N], [0.5, SL_UP], [0.72, SL_F], [0.78, SL_F]],
  },
  {
    id: 'horse-stance', view: 'front', dur: 6000, focus: ['thigh', 'pelvis'], props: FLOOR(30),
    base: { y: 28.5, ik: feet(23), ...arms(-109.3, 24.2, -70.7, -204.2, 30, -17, 30, -17) },
    keys: [[0, HS_UP], [0.1, HS_UP], [0.4, {}], [0.85, {}]],
  },
  {
    id: 'neck-roll', view: 'front', dur: 5000, focus: ['neck'], props: FLOOR(18), box: [-50, 40, 100, 75],
    base: { y: 49.8, sh: 10, el: 10, ik: feet(12), fwd: { neck: 0 } },
    keys: [[0, { neck: 36 }], [0.06, { neck: 36 }], [0.28, { fwd: { neck: 62 } }], [0.5, { neck: -36 }], [0.56, { neck: -36 }], [0.78, { fwd: { neck: 62 } }]],
  },
  {
    id: 'knee-opener', view: 'front', dur: 3000, focus: ['thigh', 'pelvis'],
    props: [{ type: 'floor' }, { type: 'mat', x0: -40, x1: 40, h: MAT }],
    base: { y: MAT + FRONT.rHip, ...arms(-84.6, -79.5, -95.4, -100.5, 37, 0.5, 37, 0.5) },
    keys: [[0, KO_IN], [0.08, KO_IN], [0.27, KO_MID], [0.44, KO_OUT], [0.56, KO_OUT], [0.77, KO_MID]],
    order: ['back', 'torso', 'head', 'farLeg', 'nearLeg', 'mid', 'farArm', 'nearArm', 'front'],
  },
]);

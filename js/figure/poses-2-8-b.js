// Pose definitions (2.8.0, group B; ARCHITECTURE §10 D37, PLAN §1.1 H8, §8.4 #39, #41, #42, #43): legs and push-ups —
// lateral lunge (front view), jump squat, incline push-up, pike push-up. Each entry is a PoseDef of js/figure/rig.js,
// the frozen format (figure id = exercise id): no copy and no form checks (they live in tests/figure-checks-2-8.mjs).
// js/figure/poses.js registers them. u = 0 starts the held start pose; the player re-times a loop to the exercise's
// tempo (tests/figure-checks-2-8.mjs LOOP) and adds the tempo's hold at the end pose.
//   lateral-lunge    front view, a wide stance (ankles 54 apart), the hands on the hips; the hips sit over to the
//                    figure's right (N, the image's left): that knee bends forward over the toes (the thigh tilted 55°
//                    toward the viewer), the left leg stays straight, both feet flat and still; then back to the
//                    middle. Keys solved so the straight leg keeps its length and both ankles sit on their spots (in
//                    between, the channels' curves let them stray under 1 unit: tighter needs twice the keys). The right leg
//                    works (strength-live DRAWN_SIDES 'R'); the player mirrors it for the left.
//   jump-squat       side view; the start is the squat (hips back, thighs near level, arms swung back), the end the
//                    top of the jump: off the toes, legs long, arms up, the feet 10 off the floor; it lands on the
//                    balls of the feet and sinks back into the squat. The jump is the tempo's quick "up", the landing
//                    and the sink its slow "down".
//   incline-push-up  side view, the hands flat on a bench (prop 'bench'), the toes pinned on the floor, one straight
//                    line from heels to head turning about them; down until the chest is just above the bench edge.
//   pike-push-up     side view on a mat, hips high in an upside-down V (legs straight, the toes pinned), the arms in
//                    line with the trunk at the top; the elbows bend and the head comes down just in front of the
//                    hands, the hips staying high.

const MAT = 1.6;

const freeze = (o) => {
  for (const v of Object.values(o)) if (v && typeof v === 'object') freeze(v);
  return Object.freeze(o);
};

// the lunge: in the middle, half way, over the right foot (tests: the ankles stay put)
const LL_MID0 = { x: 0, y: 46.053, hipN: 27.818, kneeN: 0, hipF: 27.818, fwd: { hipN: 0, kneeN: 0 } };
const LL_HALF = { x: -5, y: 43.011, hipN: 38.879, kneeN: 28.264, hipF: 34.808, fwd: { hipN: 30, kneeN: 20 } };
const LL_SIDE = { x: -18, y: 29.52, hipN: 74.357, kneeN: 96.098, hipF: 57.317, fwd: { hipN: 55, kneeN: 50 } };
// the jump squat: the toes pinned (lifted 10 in the air), so the feet roll up without digging in; the squat,
// the take-off on the toes, the top of the jump, half way down
const JS_SQUAT = { pin: ['toeCN', 11, 1.7], trunk: 50, hip: 131.9, knee: 121.9, neck: -14,
  abs: { foot: 0, uarm: -128, farm: -122 } };
const JS_TOES = { pin: ['toeCN', 11, 1.7], trunk: 86, hip: 4, knee: 6, neck: 0, abs: { foot: -40, uarm: 55, farm: 65 } };
const JS_AIR = { pin: ['toeCN', 11, 11.7], trunk: 88, hip: 2, knee: 4, neck: 0, abs: { foot: -45, uarm: 78, farm: 84 } };
const JS_SINK = { pin: ['toeCN', 11, 1.7], trunk: 70, hip: 70, knee: 70, neck: -6, abs: { foot: 0, uarm: -60, farm: -55 } };
// the pike: arms in line with the trunk (top); the shoulders over the hands, the head down in front of them (bottom)
const PK_TOP = { trunk: -54.5, hip: 123, neck: 0 }, PK_LOW = { trunk: -50.5, hip: 96.5, neck: 15 };

/** @type {readonly import('./rig.js').PoseDef[]} */
export const POSES = freeze([
  {
    id: 'lateral-lunge', view: 'front', dur: 3000, focus: ['thighN', 'pelvis'],
    props: [{ type: 'floor' }, { type: 'shadow', at: -9, rx: 34 }],
    base: { kneeF: 0, abs: { foot: 0 }, sh: 45, el: -84, fwd: { el: 23, hipF: 0, kneeF: 0 } },
    keys: [[0, LL_MID0], [0.06, LL_MID0], [0.21, LL_HALF], [0.36, LL_SIDE], [0.44, LL_SIDE], [0.72, LL_HALF]],
  },
  {
    id: 'jump-squat', dur: 3000, focus: ['thigh', 'pelvis'],
    props: [{ type: 'floor' }, { type: 'shadow', at: 5 }],
    keys: [[0, JS_SQUAT], [0.06, JS_SQUAT], [0.22, JS_TOES], [0.36, JS_AIR], [0.5, JS_TOES], [0.72, JS_SINK]],
  },
  {
    id: 'incline-push-up', dur: 3000, focus: ['uarm', 'chest'],
    props: [{ type: 'floor' }, { type: 'bench', x0: 14, x1: 46, y: 24 }],
    base: { pin: ['toeCN', -40, 1.7], hip: 0, knee: 0, hands: 'flat', abs: { foot: -40, hand: 0 }, ik: { arm: [20, 26.6] } },
    keys: [[0, { trunk: 38.6 }], [0.06, { trunk: 38.6 }], [0.36, { trunk: 24 }], [0.44, { trunk: 24 }]],
  },
  {
    id: 'pike-push-up', dur: 3000, focus: ['uarm'],
    props: [{ type: 'floor' }, { type: 'mat', x0: -50, x1: 30, h: MAT }],
    base: { pin: ['toeCN', -40, MAT + 1.7], knee: 0, hands: 'flat', abs: { foot: -30, hand: 0 }, ik: { arm: [6, 4.2] } },
    keys: [[0, PK_TOP], [0.06, PK_TOP], [0.36, PK_LOW], [0.44, PK_LOW]],
  },
]);

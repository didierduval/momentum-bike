// The exercise content of 2.0 and 2.1 (F1; ARCHITECTURE §10 D34, PLAN §3.2, §3.5, §8.4, UX_SPEC §9.20, §9.20.2):
// js/core/exercises.js (the catalogue, its lookups and search) and js/core/strength-library.js (the ready-made
// workouts). Frozen ids per release (2.1's also in tests/exercises-2-1.mjs); every exercise's shape, dose, tempo,
// figure id and MET (with its 2011 Compendium code); the copy of the two F1 blocks of js/i18n/en.js against UX_SPEC
// §9.20 and §9.20.2 word for word, both ways; the ten workouts as PLAN §3.5 lists them, and their minutes from the
// estimate of PLAN §3.4 — written out here, and compared with strength.estimateSec. Run: npm test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  CATALOGUE, EQUIPMENT, PROPS, AREAS, PATTERNS, exerciseById, searchExercises, validateOwnExercise,
} from '../js/core/exercises.js';
import { STRENGTH_LIBRARY, strengthWorkoutById } from '../js/core/strength-library.js';
import {
  STRENGTH_LIMITS, BLOCK_KINDS, BLOCK_FORMATS, ITEM_MODES, INTENSITIES, STRENGTH_ID_RE, estimateSec, expandSteps,
  validateStrengthWorkout, workoutTotals,
} from '../js/core/strength.js';
import { COUNTING, NON_STRENGTH_PATTERNS, strengthSetCount } from '../js/core/activity.js';
import { DEFAULT_SETTINGS } from '../js/core/settings.js';
import { STRINGS } from '../js/i18n/en.js';
import { speech } from '../js/ui/strings.js';
import { figureIds, figureById } from '../js/figure/poses.js';
import { EXERCISES_2_1, WORKOUTS_2_1 } from './exercises-2-1.mjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

// ---- PLAN §8.4 -------------------------------------------------------------------------------------------------------

/** The 58 ids of PLAN §8.4 with their release: stable forever (records, PR keys, links, dictionaries, figures). */
const PLAN_IDS = Object.freeze([
  ['bodyweight-squat', '2.0'], ['reverse-lunge', '2.0'], ['glute-bridge', '2.0'], ['wall-sit', '2.0'],
  ['calf-raise', '2.1'], ['push-up', '2.0'], ['knee-push-up', '2.0'], ['bench-dip', '2.0'], ['plank', '2.0'],
  ['side-plank', '2.0'], ['dead-bug', '2.0'], ['bird-dog', '2.0'], ['crunch', '2.0'], ['mountain-climber', '2.0'],
  ['jumping-jack', '2.0'], ['high-knees', '2.0'], ['burpee', '2.1'], ['cat-cow-stretch', '2.1'],
  ['worlds-greatest-stretch', '2.1'], ['kneeling-hip-flexor-stretch', '2.1'], ['hamstring-stretch', '2.1'],
  ['band-pull-apart', '2.0'], ['banded-row', '2.0'], ['band-chest-press', '2.0'], ['band-overhead-press', '2.0'],
  ['band-bicep-curl', '2.0'], ['banded-squat', '2.1'], ['banded-glute-bridge', '2.1'], ['banded-lateral-walk', '2.1'],
  ['goblet-squat', '2.1'], ['dumbbell-romanian-deadlift', '2.1'], ['one-arm-dumbbell-row', '2.1'],
  ['dumbbell-floor-press', '2.1'], ['standing-dumbbell-press', '2.1'], ['bicep-curl', '2.1'], ['kettlebell-swing', '2.1'],
  ['superman', '2.8'], ['prone-y-raise', '2.8'], ['lateral-lunge', '2.8'], ['single-leg-glute-bridge', '2.8'],
  ['jump-squat', '2.8'], ['incline-push-up', '2.8'], ['pike-push-up', '2.8'], ['bicycle-crunch', '2.8'],
  ['russian-twist', '2.8'], ['lying-leg-raise', '2.8'], ['banded-face-pull', '2.8'], ['band-triceps-extension', '2.8'],
  ['donkey-kick', '2.8'], ['banded-lat-pulldown', '2.8'], ['banded-pallof-press', '2.8'], ['split-squat', '2.8'],
  ['single-leg-romanian-deadlift', '2.8'], ['lateral-raise', '2.8'], ['dumbbell-overhead-tricep-extension', '2.8'],
  ['farmer-carry', '2.8'], ['kettlebell-deadlift', '2.8'], ['dumbbell-thruster', '2.8'],
]);
// 2.8: §8.4's release column said 2.2 (#37–#48) and 2.5 (#49–#58); both batches ship in 2.8 (2.8.0, 2.8.1)
const ALL_IDS = new Set(PLAN_IDS.map(([id]) => id));

/** The 2.0 rows of PLAN §8.4: English name, equipment, mode, each side, view, and the usual dose
 * [sets or [min, max], [low, high] reps or seconds, rest or [min, max]]. */
const PLAN_2_0 = Object.freeze({
  'bodyweight-squat': ['Bodyweight squat', 'none', 'reps', false, 'side', [3, [12, 15], 60]],
  'reverse-lunge': ['Reverse lunge', 'none', 'reps', true, 'side', [3, [8, 10], 60]],
  'glute-bridge': ['Glute bridge', 'none', 'reps', false, 'side', [3, [12, 15], 45]],
  'wall-sit': ['Wall sit', 'wall', 'time', false, 'side', [3, [30, 45], 45]],
  'push-up': ['Push-up', 'none', 'reps', false, 'side', [3, [6, 12], [60, 90]]],
  'knee-push-up': ['Knee push-up', 'none', 'reps', false, 'side', [3, [8, 15], 60]],
  'bench-dip': ['Chair dip', 'chair', 'reps', false, 'side', [3, [8, 12], 60]],
  plank: ['Plank', 'none', 'time', false, 'side', [3, [20, 45], [30, 45]]],
  'side-plank': ['Side plank', 'none', 'time', true, 'front', [[2, 3], [20, 30], 30]],
  'dead-bug': ['Dead bug', 'none', 'reps', true, 'side', [3, [8, 8], 45]],
  'bird-dog': ['Bird dog', 'none', 'reps', true, 'side', [3, [8, 8], 45]],
  crunch: ['Crunch', 'none', 'reps', false, 'side', [3, [12, 20], 45]],
  'mountain-climber': ['Mountain climber', 'none', 'time', false, 'side', [[3, 4], [20, 40], [20, 30]]],
  'jumping-jack': ['Jumping jack', 'none', 'time', false, 'front', [[3, 4], [30, 45], [15, 30]]],
  'high-knees': ['High knees', 'none', 'time', false, 'side', [4, [20, 30], 30]],
  'band-pull-apart': ['Band pull-apart', 'band', 'reps', false, 'front', [3, [15, 20], 45]],
  'banded-row': ['Band row', 'band', 'reps', false, 'side', [3, [12, 15], 60]],
  'band-chest-press': ['Band chest press', 'band', 'reps', false, 'side', [3, [10, 15], 60]],
  'band-overhead-press': ['Band overhead press', 'band', 'reps', false, 'side', [3, [10, 12], 60]],
  'band-bicep-curl': ['Band biceps curl', 'band', 'reps', false, 'side', [3, [12, 15], 45]],
});
const IDS_2_0 = Object.freeze(PLAN_IDS.filter(([, rel]) => rel === '2.0').map(([id]) => id));
const IDS_2_1 = Object.freeze(PLAN_IDS.filter(([, rel]) => rel === '2.1').map(([id]) => id));

/** The 2.1 rows of PLAN §8.4, as PLAN_2_0's; an equipment cell may name an alternative ("dumbbell or kettlebell") or a
 * prop the exercise needs ("dumbbell + chair"; the hamstring stretch's "towel or band" is in its tip, not needed). §8.4
 * gives the four stretches no sets or rest: the catalogue's are 1 set of the slow mobility reps, 2 of a hold, 0:15. */
const PLAN_2_1 = Object.freeze({
  'calf-raise': ['Calf raise', 'none', 'reps', false, 'side', [3, [15, 20], 30]],
  burpee: ['Burpee', 'none', 'reps', false, 'side', [3, [6, 10], 60]],
  'cat-cow-stretch': ['Cat-cow', 'none', 'reps', false, 'side', [1, [8, 10], 15]],
  'worlds-greatest-stretch': ["World's greatest stretch", 'none', 'reps', true, 'side', [1, [4, 5], 15]],
  'kneeling-hip-flexor-stretch': ['Kneeling hip flexor stretch', 'none', 'time', true, 'side', [2, [30, 45], 15]],
  'hamstring-stretch': ['Hamstring stretch', 'none', 'time', true, 'side', [2, [30, 45], 15]],
  'banded-squat': ['Band squat', 'band', 'reps', false, 'side', [3, [12, 15], 60]],
  'banded-glute-bridge': ['Mini-band glute bridge', 'miniband', 'reps', false, 'side', [3, [15, 15], 45]],
  'banded-lateral-walk': ['Band lateral walk', 'miniband', 'reps', true, 'front', [[2, 3], [10, 12], 45]],
  'goblet-squat': ['Goblet squat', 'dumbbell or kettlebell', 'reps', false, 'side', [3, [8, 12], [60, 90]]],
  'dumbbell-romanian-deadlift': ['Dumbbell Romanian deadlift', 'dumbbell', 'reps', false, 'side', [3, [8, 12], 90]],
  'one-arm-dumbbell-row': ['One-arm dumbbell row', 'dumbbell + chair', 'reps', true, 'side', [3, [8, 12], 60]],
  'dumbbell-floor-press': ['Dumbbell floor press', 'dumbbell', 'reps', false, 'side', [3, [8, 12], [60, 90]]],
  'standing-dumbbell-press': ['Standing dumbbell shoulder press', 'dumbbell', 'reps', false, 'side',
    [3, [8, 10], [60, 90]]],
  'bicep-curl': ['Dumbbell biceps curl', 'dumbbell', 'reps', false, 'side', [3, [10, 12], 45]],
  'kettlebell-swing': ['Kettlebell swing', 'kettlebell', 'reps', false, 'side', [5, [10, 15], [45, 60]]],
});
/** The 2.8 rows of PLAN §8.4, as PLAN_2_1's, in §8.4 order. Kits as the catalogue reads §8.4's cells: the incline
 * push-up's "table or bench" is the bench prop, the face pull's "band (anchored)" the door anchor, the Russian twist's
 * optional weight is in no field; the band triceps extension is a pushdown from the door anchor (its overhead twin is
 * the dumbbell's). */
const PLAN_2_8 = Object.freeze({
  superman: ['Superman', 'none', 'reps', false, 'side', [3, [10, 10], 45]],
  'prone-y-raise': ['Prone Y raise', 'none', 'reps', false, 'side', [[2, 3], [10, 10], 45]],
  'lateral-lunge': ['Lateral lunge', 'none', 'reps', true, 'front', [[2, 3], [8, 8], 45]],
  'single-leg-glute-bridge': ['Single-leg glute bridge', 'none', 'reps', true, 'side', [3, [8, 10], 45]],
  'jump-squat': ['Jump squat', 'none', 'reps', false, 'side', [3, [8, 10], 60]],
  'incline-push-up': ['Incline push-up', 'bench', 'reps', false, 'side', [3, [8, 15], 60]],
  'pike-push-up': ['Pike push-up', 'none', 'reps', false, 'side', [3, [6, 10], [60, 90]]],
  'bicycle-crunch': ['Bicycle crunch', 'none', 'reps', true, 'side', [3, [10, 15], 45]],
  'russian-twist': ['Russian twist', 'none', 'reps', true, 'side', [3, [10, 15], 45]],
  'lying-leg-raise': ['Lying leg raise', 'none', 'reps', false, 'side', [3, [8, 12], 45]],
  'banded-face-pull': ['Band face pull', 'band + door', 'reps', false, 'side', [3, [12, 15], 45]],
  'band-triceps-extension': ['Band triceps extension', 'band + door', 'reps', false, 'side', [3, [12, 15], 45]],
  // 2.8.1: the Pallof press and the pulldown tie the band to the door anchor; the carry takes either weight
  'donkey-kick': ['Donkey kick', 'none', 'reps', true, 'side', [[2, 3], [12, 12], 30]],
  'banded-lat-pulldown': ['Band lat pulldown', 'band + door', 'reps', false, 'front', [3, [12, 15], 60]],
  'banded-pallof-press': ['Pallof press', 'band + door', 'reps', true, 'front', [3, [10, 10], 45]],
  'split-squat': ['Dumbbell split squat', 'dumbbell', 'reps', true, 'side', [3, [8, 10], 60]],
  'single-leg-romanian-deadlift': ['Single-leg Romanian deadlift', 'dumbbell or kettlebell', 'reps', true, 'side',
    [3, [6, 8], 60]],
  'lateral-raise': ['Lateral raise', 'dumbbell', 'reps', false, 'front', [3, [10, 15], 45]],
  'dumbbell-overhead-tricep-extension': ['Overhead triceps extension', 'dumbbell', 'reps', false, 'side',
    [3, [10, 12], 45]],
  'farmer-carry': ["Farmer's carry", 'dumbbell or kettlebell', 'time', false, 'side', [3, [30, 45], 60]],
  'kettlebell-deadlift': ['Kettlebell deadlift', 'kettlebell', 'reps', false, 'side', [3, [10, 12], 60]],
  'dumbbell-thruster': ['Dumbbell thruster', 'dumbbell', 'reps', false, 'side', [3, [8, 10], [60, 90]]],
});
/** The 2.8 ids in §8.4 order; the catalogue holds the first 12 (2.8.0), then all 22 (2.8.1). */
const IDS_2_8 = Object.freeze(PLAN_IDS.filter(([, rel]) => rel === '2.8').map(([id]) => id));
const SHIPPED_2_8 = Object.freeze(Object.keys(PLAN_2_8));
/** 2.12 (the rider's stretches, yoga and Pilates; UX §9.47): rows of their own, as PLAN §8.4's — no §8.4 row. A held
 * stretch is 2 × 0:30 (30–45 s), each side for a one-sided one, 0:15 between; "wall" or "mat" the prop it needs. */
const ROWS_2_12 = Object.freeze({
  'standing-quad-stretch': ['Standing quad stretch', 'none', 'time', true, 'side', [2, [30, 45], 15]],
  'seated-hamstring-stretch': ['Seated hamstring stretch', 'mat', 'time', true, 'side', [2, [30, 45], 15]],
  'it-band-stretch': ['IT band stretch', 'none', 'time', true, 'front', [2, [30, 45], 15]],
  'side-lunge-stretch': ['Side lunge stretch', 'none', 'time', true, 'front', [2, [30, 45], 15]],
  'figure-four-stretch': ['Figure-four stretch', 'mat', 'time', true, 'side', [2, [30, 45], 15]],
  'wall-calf-stretch': ['Wall calf stretch', 'wall', 'time', true, 'side', [2, [30, 45], 15]],
  'bent-knee-calf-stretch': ['Bent-knee calf stretch', 'wall', 'time', true, 'side', [2, [30, 45], 15]],
  'knee-to-wall-stretch': ['Knee-to-wall ankle stretch', 'wall', 'time', true, 'side', [2, [30, 45], 15]],
  'kneeling-shin-stretch': ['Kneeling shin stretch', 'mat', 'time', false, 'side', [2, [30, 45], 15]],
  'knees-to-chest': ['Knees-to-chest stretch', 'mat', 'time', false, 'side', [2, [30, 45], 15]],
  'lying-spinal-twist': ['Lying spinal twist', 'mat', 'time', true, 'side', [2, [30, 45], 15]],
  'upper-back-stretch': ['Upper-back stretch', 'none', 'time', false, 'side', [2, [30, 45], 15]],
  'neck-side-stretch': ['Neck side stretch', 'none', 'time', true, 'front', [2, [30, 45], 15]],
  'wall-chest-stretch': ['Wall chest stretch', 'wall', 'time', true, 'side', [2, [30, 45], 15]],
});
const IDS_2_12 = Object.freeze(Object.keys(ROWS_2_12));
/** 2.13.2 (UX §9.50): the yoga poses, held 2 × 0:30 (30–60 s), as the stretches. */
const ROWS_2_13 = Object.freeze({
  'downward-dog': ['Downward dog', 'mat', 'time', false, 'side', [2, [30, 60], 15]],
  'childs-pose': ["Child's pose", 'mat', 'time', false, 'side', [2, [30, 60], 15]],
  'cobra': ['Cobra', 'mat', 'time', false, 'side', [2, [30, 60], 15]],
  'chair-pose': ['Chair pose', 'none', 'time', false, 'side', [2, [30, 60], 15]],
  'warrior-two': ['Warrior II', 'none', 'time', true, 'front', [2, [30, 60], 15]],
  'triangle-pose': ['Triangle pose', 'none', 'time', true, 'front', [2, [30, 60], 15]],
  'tree-pose': ['Tree pose', 'none', 'time', true, 'front', [2, [30, 60], 15]],
  'seated-forward-fold': ['Seated forward fold', 'mat', 'time', false, 'side', [2, [30, 60], 15]],
});
/** 2.13.3 (UX §9.51): the Pilates moves — timed loops, slow reps and holds. */
const PILATES_2_13 = Object.freeze({
  'the-hundred': ['The hundred', 'mat', 'time', false, 'side', [1, [30, 100], 30]],
  'roll-up': ['Roll-up', 'mat', 'reps', false, 'side', [2, [5, 8], 30]],
  'single-leg-stretch': ['Single-leg stretch', 'mat', 'reps', true, 'side', [2, [8, 10], 30]],
  'double-leg-stretch': ['Double-leg stretch', 'mat', 'reps', false, 'side', [2, [6, 10], 30]],
  teaser: ['Teaser', 'mat', 'time', false, 'side', [3, [10, 30], 30]],
  swimming: ['Swimming', 'mat', 'time', false, 'side', [2, [20, 40], 30]],
  'side-lying-leg-lift': ['Side-lying leg lift', 'mat', 'reps', true, 'front', [2, [10, 15], 30]],
  'spine-stretch-forward': ['Spine stretch forward', 'mat', 'time', false, 'side', [2, [30, 45], 15]],
});
const IDS_PILATES = Object.freeze(Object.keys(PILATES_2_13));
const IDS_YOGA = Object.freeze(Object.keys(ROWS_2_13));
const IDS_2_13 = Object.freeze([...IDS_YOGA, ...IDS_PILATES]);
/** 4.20 (UX §9.87): the mobility moves, one set of 0:30 (30–60 s), both sides in it. */
const MOBILITY_4_20 = Object.freeze({
  'body-bounce': ['Body bounce', 'none', 'time', false, 'side', [1, [30, 60], 15]],
  'body-wave': ['Body wave', 'none', 'time', false, 'side', [1, [30, 60], 15]],
  'arm-swing': ['Arm swings', 'none', 'time', false, 'side', [1, [30, 60], 15]],
  'loose-arm-twist': ['Loose-arm twists', 'none', 'time', false, 'front', [1, [30, 60], 15]],
  'trunk-twist': ['Trunk twists', 'none', 'time', false, 'front', [1, [30, 60], 15]],
  'golf-swing': ['Golf swings', 'none', 'time', false, 'front', [1, [30, 60], 15]],
  'march-and-clap': ['March and clap', 'none', 'time', false, 'front', [1, [30, 60], 15]],
  'squat-arm-circle': ['Wide squat with arm circles', 'none', 'time', false, 'front', [1, [30, 60], 15]],
  'side-lunge-sweep': ['Side lunge sweeps', 'none', 'time', false, 'front', [1, [30, 60], 15]],
  'horse-stance': ['Horse stance', 'none', 'time', false, 'front', [1, [30, 60], 15]],
  'deep-squat-reach': ['Deep squat reach', 'none', 'time', false, 'side', [1, [30, 60], 15]],
  'neck-roll': ['Neck rolls', 'none', 'time', false, 'front', [1, [30, 60], 15]],
  'knee-opener': ['Seated knee openers', 'mat', 'time', false, 'front', [1, [30, 60], 15]],
});
/** 4.20: two yoga flows (slow reps), then nine strength moves on the knees and the mat. */
const YOGA_4_20 = Object.freeze({
  'childs-pose-to-cobra': ["Child's pose to cobra", 'mat', 'reps', false, 'side', [1, [5, 8], 15]],
  'down-dog-to-up-dog': ['Downward to upward dog', 'mat', 'reps', false, 'side', [1, [5, 8], 15]],
});
const STRENGTH_4_20 = Object.freeze({
  'close-knee-push-up': ['Close knee push-up', 'mat', 'reps', false, 'side', [3, [6, 12], 60]],
  'kneeling-triceps-press': ['Kneeling triceps press', 'mat', 'reps', false, 'side', [3, [6, 12], 60]],
  'knee-pike-push-up': ['Knee pike push-up', 'mat', 'reps', false, 'side', [3, [6, 12], 60]],
  'knee-dive-push-up': ['Knee dive push-up', 'mat', 'reps', false, 'side', [3, [5, 10], 60]],
  'crab-hip-lift': ['Crab hip lift', 'mat', 'reps', false, 'side', [3, [8, 15], 45]],
  'kneeling-sit-back': ['Kneeling sit-back', 'mat', 'reps', false, 'side', [3, [8, 15], 45]],
  'seated-knee-tuck': ['Seated knee tuck', 'mat', 'reps', false, 'side', [3, [8, 15], 45]],
  'plank-hip-dip': ['Plank hip dip', 'mat', 'reps', false, 'side', [3, [8, 15], 45]],
  'lying-toe-taps': ['Lying toe taps', 'mat', 'reps', true, 'side', [3, [8, 12], 45]],
});
const IDS_MOBILITY = Object.freeze(Object.keys(MOBILITY_4_20));
const IDS_4_20 = Object.freeze([...IDS_MOBILITY, ...Object.keys(YOGA_4_20), ...Object.keys(STRENGTH_4_20)]);
/** Every catalogue row of PLAN §8.4 so far, and 2.12's, 2.13's and 4.20's. */
const PLAN_ROWS = Object.freeze({ ...PLAN_2_0, ...PLAN_2_1, ...PLAN_2_8, ...ROWS_2_12, ...ROWS_2_13, ...PILATES_2_13,
  ...MOBILITY_4_20, ...YOGA_4_20, ...STRENGTH_4_20 });

/** The 2011 Compendium of Physical Activities (Ainsworth et al.), the codes the catalogue uses, with their METs. */
const COMPENDIUM_2011 = Object.freeze({
  '02020': 8.0,   // calisthenics (e.g., push ups, sit ups, pull-ups, jumping jacks), vigorous effort
  '02022': 3.8,   // calisthenics (e.g., push ups, sit ups, pull-ups, lunges), moderate effort
  '02024': 2.8,   // calisthenics (e.g., situps, abdominal crunches), light effort
  '02030': 3.5,   // calisthenics, light or moderate effort, general (e.g., back exercises), going up & down from floor
  '02040': 8.0,   // circuit training, including kettlebells, some aerobic movement with minimal rest, general, vigorous
  '02052': 5.0,   // resistance (weight) training, squats, slow or explosive effort
  '02054': 3.5,   // resistance (weight) training, multiple exercises, 8-15 repetitions at varied resistance
  '02101': 2.3,   // stretching, mild
  '02150': 2.5,   // yoga, Hatha
  '02105': 3.0,   // pilates, general
  '12025': 8.0,   // running: jogging, in place
});
const MET_CODE = Object.freeze({
  'bodyweight-squat': '02022', 'reverse-lunge': '02022', 'glute-bridge': '02030', 'wall-sit': '02030',
  'push-up': '02022', 'knee-push-up': '02030', 'bench-dip': '02022', plank: '02030', 'side-plank': '02030',
  'dead-bug': '02024', 'bird-dog': '02030', crunch: '02024', 'mountain-climber': '02020', 'jumping-jack': '02020',
  'high-knees': '12025', 'band-pull-apart': '02054', 'banded-row': '02054', 'band-chest-press': '02054',
  'band-overhead-press': '02054', 'band-bicep-curl': '02054',
  // 2.1
  'calf-raise': '02030', burpee: '02020', 'cat-cow-stretch': '02101', 'worlds-greatest-stretch': '02101',
  'kneeling-hip-flexor-stretch': '02101', 'hamstring-stretch': '02101', 'banded-squat': '02054',
  'banded-glute-bridge': '02054', 'banded-lateral-walk': '02054', 'goblet-squat': '02052',
  'dumbbell-romanian-deadlift': '02054', 'one-arm-dumbbell-row': '02054', 'dumbbell-floor-press': '02054',
  'standing-dumbbell-press': '02054', 'bicep-curl': '02054', 'kettlebell-swing': '02040',
  // 2.8: back extensions and floor work are light calisthenics, the crunch family light, lunges and push-ups
  // moderate, jumping vigorous, bands resistance training
  superman: '02030', 'prone-y-raise': '02030', 'lateral-lunge': '02022', 'single-leg-glute-bridge': '02030',
  'jump-squat': '02020', 'incline-push-up': '02030', 'pike-push-up': '02022', 'bicycle-crunch': '02024',
  'russian-twist': '02024', 'lying-leg-raise': '02024', 'banded-face-pull': '02054', 'band-triceps-extension': '02054',
  // 2.8.1: the donkey kick is floor work; weights and bands resistance training, the thruster a loaded squat
  'donkey-kick': '02030', 'banded-lat-pulldown': '02054', 'banded-pallof-press': '02054', 'split-squat': '02054',
  'single-leg-romanian-deadlift': '02054', 'lateral-raise': '02054', 'dumbbell-overhead-tricep-extension': '02054',
  'farmer-carry': '02054', 'kettlebell-deadlift': '02054', 'dumbbell-thruster': '02052',
  // 2.12: the held stretches are mild stretching
  ...Object.fromEntries(Object.keys(ROWS_2_12).map((id) => [id, '02101'])),
  // 2.13.2: the yoga poses are Hatha yoga
  ...Object.fromEntries(Object.keys(ROWS_2_13).map((id) => [id, '02150'])),
  // 2.13.3: the Pilates moves
  ...Object.fromEntries(Object.keys(PILATES_2_13).map((id) => [id, '02105'])),
  // 4.20: loosening a joint is mild stretching, moving the whole body light calisthenics, with the legs working moderate;
  // on the mat as the crunches (light) and the push-ups on the knees (moderate)
  ...Object.fromEntries(['arm-swing', 'loose-arm-twist', 'trunk-twist', 'deep-squat-reach', 'neck-roll', 'knee-opener'].map((id) => [id, '02101'])),
  ...Object.fromEntries(['body-bounce', 'body-wave', 'golf-swing', 'seated-knee-tuck', 'lying-toe-taps'].map((id) => [id, '02024'])),
  ...Object.fromEntries(['march-and-clap', 'squat-arm-circle', 'side-lunge-sweep', 'horse-stance', 'close-knee-push-up', 'kneeling-triceps-press',
    'knee-pike-push-up', 'knee-dive-push-up', 'crab-hip-lift', 'kneeling-sit-back', 'plank-hip-dip'].map((id) => [id, '02030'])),
  ...Object.fromEntries(Object.keys(YOGA_4_20).map((id) => [id, '02150'])),
});

/** The load kind each equipment kind gives (PLAN §3.2). */
const LOAD_OF = Object.freeze({ none: 'body', band: 'band', miniband: 'band', dumbbell: 'weight',
  kettlebell: 'weight' });

/** A PLAN §8.4 equipment cell: a prop of a body-weight exercise ("wall", "chair"), else a kind with an alternative
 * ("dumbbell or kettlebell") and a prop it needs ("dumbbell + chair"). */
function kitOf(kit) {
  const [main, prop = null] = kit.split(' + ');
  const [equip, alt = null] = main.split(' or ');
  if (PROPS.includes(equip)) return { equip: 'none', alt: [], prop: equip };
  return { equip, alt: alt ? [alt] : [], prop };
}

// ---- the catalogue ---------------------------------------------------------------------------------------------------

test('PLAN §8.4 lists 58 unique ids; the catalogue holds the 20 of 2.0, the 16 of 2.1, then 2.8\'s, each in §8.4 order',
  () => {
  assert.equal(PLAN_IDS.length, 58);
  assert.equal(ALL_IDS.size, 58);
  assert.equal(IDS_2_0.length, 20);
  assert.equal(IDS_2_1.length, 16);
  assert.deepEqual(Object.keys(PLAN_2_0).sort(), [...IDS_2_0].sort());
  assert.deepEqual(Object.keys(PLAN_2_1).sort(), [...IDS_2_1].sort());
  // the 2.1 scaffold froze the same 16 in the same order (tests/exercises-2-1.mjs)
  assert.deepEqual(EXERCISES_2_1.map((x) => x.id), IDS_2_1);
  // frozen: removing, renaming or reordering an id of a shipped release fails here
  assert.deepEqual(CATALOGUE.filter((x) => x.since === '2.0').map((x) => x.id), IDS_2_0);
  assert.deepEqual(CATALOGUE.filter((x) => x.since === '2.1').map((x) => x.id), IDS_2_1);
  assert.equal(IDS_2_8.length, 22);
  assert.deepEqual(SHIPPED_2_8, IDS_2_8.slice(0, SHIPPED_2_8.length), '2.8 ships §8.4\'s rows in order');
  assert.deepEqual(CATALOGUE.filter((x) => x.since === '2.8').map((x) => x.id), SHIPPED_2_8);
  assert.deepEqual(CATALOGUE.map((x) => x.id), [...IDS_2_0, ...IDS_2_1, ...SHIPPED_2_8, ...IDS_2_12, ...IDS_2_13, ...IDS_4_20],
    'the 2.0 block, the 2.1 block, the 2.8 block, then 2.12\'s, 2.13\'s and 4.20\'s');
  assert.equal(new Set(CATALOGUE.map((x) => x.id)).size, CATALOGUE.length, 'ids are unique');
  assert.deepEqual(CATALOGUE.filter((x) => x.since === '2.12').map((x) => x.id), IDS_2_12);
  assert.deepEqual(CATALOGUE.filter((x) => x.since === '2.13').map((x) => x.id), IDS_2_13);
  assert.deepEqual(CATALOGUE.filter((x) => x.since === '4.20').map((x) => x.id), IDS_4_20);
  for (const x of CATALOGUE.filter((e) => !['2.12', '2.13', '4.20'].includes(e.since))) {
    assert.ok(ALL_IDS.has(x.id), `${x.id} is a PLAN §8.4 id`);
    assert.match(x.id, STRENGTH_ID_RE, x.id);
    assert.equal(x.since, PLAN_IDS.find(([id]) => id === x.id)[1], `${x.id} ships in its §8.4 release`);
  }
  const src = read('js/core/exercises.js');
  assert.match(src, /\/\/ ── 2\.0 \(F1\) ──\n[^]*\/\/ ── 2\.1 ──\n[^]*\/\/ ── 2\.8 ──\n[^]*\/\/ ── 2\.12 ──\n[^]*\/\/ ── 2\.13 ──\n[^]*\/\/ ── 4\.20 ──\n[^]*\n\]\);/,
    'the 2.0 block, the 2.1 block, the 2.8 block, the 2.12 block, the 2.13 block, then the 4.20 block');
  const marker = src.indexOf('// ── 2.1 ──'), marker28 = src.indexOf('// ── 2.8 ──'), marker212 = src.indexOf('// ── 2.12 ──'),
    marker213 = src.indexOf('// ── 2.13 ──'), marker420 = src.indexOf('// ── 4.20 ──');
  for (const x of CATALOGUE) {
    const at = src.indexOf(`{ id: '${x.id}',`);
    const inBlock = { '2.0': at < marker, '2.1': at > marker && at < marker28, '2.8': at > marker28 && at < marker212,
      '2.12': at > marker212 && at < marker213, '2.13': at > marker213 && at < marker420, '4.20': at > marker420 }[x.since];
    assert.ok(at > 0 && inBlock, `${x.id} is written in the ${x.since} block`);
  }
});

test('every exercise: a valid shape, frozen, with the equipment, mode, each-side flag and view of PLAN §8.4', () => {
  const FIELDS = ['id', 'equip', 'equipAlt', 'props', 'area', 'pattern', 'mode', 'perSide', 'load', 'dose', 'tempo', 'met',
    'easier', 'harder', 'fig', 'view', 'since'];
  assert.ok(Object.isFrozen(CATALOGUE));
  for (const x of CATALOGUE) {
    const [, kit, mode, perSide, view] = PLAN_ROWS[x.id];
    assert.deepEqual(Object.keys(x), FIELDS, `${x.id}: the fields of PLAN §3.2, in order`);
    for (const v of [x, x.equipAlt, x.props, x.area, x.dose, x.dose.range, x.tempo]) assert.ok(Object.isFrozen(v), x.id);
    assert.ok(EQUIPMENT.includes(x.equip), `${x.id} equip`);
    assert.ok(x.equipAlt.every((e) => EQUIPMENT.includes(e) && e !== x.equip), `${x.id} equipAlt`);
    assert.ok(x.props.every((p) => PROPS.includes(p)) && new Set(x.props).size === x.props.length, `${x.id} props`);
    assert.ok(x.area.length >= 1 && x.area.every((a) => AREAS.includes(a)) && new Set(x.area).size === x.area.length,
      `${x.id} area`);
    assert.ok(PATTERNS.includes(x.pattern), `${x.id} pattern`);
    assert.ok(ITEM_MODES.includes(x.mode), `${x.id} mode`);
    assert.equal(typeof x.perSide, 'boolean');
    assert.ok(['body', 'band', 'weight'].includes(x.load), `${x.id} load`);
    // PLAN §8.4: equipment ("wall" and "chair" are props of a body-weight exercise, "or" an alternative kind, "+" a
    // prop it needs) and the load it gives, mode, each side, view
    const k = kitOf(kit);
    assert.deepEqual([x.equip, x.equipAlt, x.load], [k.equip, k.alt, LOAD_OF[k.equip]], `${x.id}: the kit of §8.4`);
    if (k.prop) assert.ok(x.props.includes(k.prop), `${x.id} needs a ${k.prop}`);
    assert.equal(x.mode, mode, `${x.id} mode`);
    assert.equal(x.perSide, perSide, `${x.id} each side`);
    assert.equal(x.view, view, `${x.id} view`);
  }
  // anchored band exercises name the door anchor; the others stand on the band or hold it
  assert.deepEqual(CATALOGUE.filter((x) => x.props.includes('door')).map((x) => x.id), ['banded-row', 'band-chest-press',
    'banded-face-pull', 'band-triceps-extension', 'banded-lat-pulldown', 'banded-pallof-press']);
  // 2.1 brings the mini-band, dumbbells and the kettlebell (the goblet squat takes either weight)
  assert.deepEqual(CATALOGUE.filter((x) => x.equip === 'miniband').map((x) => x.id),
    ['banded-glute-bridge', 'banded-lateral-walk']);
  assert.deepEqual(CATALOGUE.filter((x) => [x.equip, ...x.equipAlt].includes('kettlebell')).map((x) => x.id),
    ['goblet-squat', 'kettlebell-swing', 'single-leg-romanian-deadlift', 'farmer-carry', 'kettlebell-deadlift']);
  assert.deepEqual(EQUIPMENT.filter((k) => CATALOGUE.some((x) => [x.equip, ...x.equipAlt].includes(k))), EQUIPMENT,
    'every kind of EQUIPMENT has an exercise');
  // the figure and the view the 2.1 scaffold froze (tests/exercises-2-1.mjs; the twist is the figure's own)
  for (const row of EXERCISES_2_1) {
    const x = exerciseById(row.id);
    assert.deepEqual([x.fig, x.view], [row.fig, row.view], `${row.id}: the figure and view of tests/exercises-2-1.mjs`);
  }
});

test('doses within the strength limits and PLAN §8.4: sets, reps or seconds, rest, and the usual range', () => {
  const L = STRENGTH_LIMITS;
  const within = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  const span = (v) => (Array.isArray(v) ? v : [v, v]);
  for (const x of CATALOGUE) {
    const { sets, reps, sec, restSec, range } = x.dose;
    const [planSets, planRange, planRest] = PLAN_ROWS[x.id][5];
    assert.deepEqual(Object.keys(x.dose), ['sets', 'reps', 'sec', 'restSec', 'range'], x.id);
    assert.ok(within(sets, L.sets.min, L.sets.max), `${x.id} sets`);
    assert.ok(within(restSec, L.restSec.min, L.restSec.max), `${x.id} rest`);
    if (x.mode === 'reps') {
      assert.ok(within(reps, L.reps.min, L.reps.max) && sec === null, `${x.id}: reps, no seconds`);
    } else {
      assert.ok(within(sec, L.sec.min, L.sec.max) && reps === null, `${x.id}: seconds, no reps`);
    }
    const [lo, hi] = range;
    const lim = x.mode === 'reps' ? L.reps : L.sec;
    assert.ok(within(lo, lim.min, lim.max) && within(hi, lo, lim.max), `${x.id} range`);
    assert.ok((x.mode === 'reps' ? reps : sec) >= lo && (x.mode === 'reps' ? reps : sec) <= hi, `${x.id}: default in range`);
    // as PLAN §8.4 says
    assert.deepEqual(range, planRange, `${x.id}: the usual range of §8.4`);
    assert.ok(sets >= span(planSets)[0] && sets <= span(planSets)[1], `${x.id}: the sets of §8.4`);
    assert.ok(restSec >= span(planRest)[0] && restSec <= span(planRest)[1], `${x.id}: the rest of §8.4`);
    // the usual line shows one rest, so every exercise has one (workouts-model.usualDose leaves a 0 s rest out)
    assert.ok(restSec > 0, `${x.id}: a rest after its sets`);
  }
  // PLAN §3.2's example entry, field for field
  const pushUp = exerciseById('push-up');
  assert.deepEqual(JSON.parse(JSON.stringify(pushUp)), {
    id: 'push-up', equip: 'none', equipAlt: [], props: ['mat'], area: ['chest', 'arms'], pattern: 'push', mode: 'reps',
    perSide: false, load: 'body', dose: { sets: 3, reps: 10, sec: null, restSec: 60, range: [6, 12] },
    tempo: { down: 2, up: 1, hold: 0 }, met: 3.8, easier: 'knee-push-up', harder: 'pike-push-up', fig: 'push-up',
    view: 'side', since: '2.0' });
});

test('a figure id each — the exercise\'s own id, the figure helpers\' pose id — and a tempo each', () => {
  for (const x of CATALOGUE) {
    assert.equal(x.fig, x.id, `${x.id}: figure id`);
    assert.ok(['side', 'front'].includes(x.view), x.id);
    const { down, up, hold } = x.tempo;
    assert.deepEqual(Object.keys(x.tempo), ['down', 'up', 'hold'], x.id);
    for (const v of [down, up, hold]) assert.ok(Number.isFinite(v) && v >= 0 && v <= 5, `${x.id} tempo`);
    assert.ok(down + up + hold > 0, `${x.id}: a cycle longer than 0 s`);
  }
  // holds hold still (2.1: the two static stretches too); timed cardio loops at about 1 Hz; a rep exercise takes
  // 3–4 s a rep — but a kettlebell swing and a side step take 2 s, and the slow mobility reps 6 s
  const cycle = (id) => { const { down, up, hold } = exerciseById(id).tempo; return [down, up, hold]; };
  const HOLDS = ['wall-sit', 'plank', 'side-plank', 'kneeling-hip-flexor-stretch', 'hamstring-stretch', ...IDS_2_12,
    ...IDS_YOGA, 'teaser', 'spine-stretch-forward', 'horse-stance'];
  // 2.8.1: a carry walks at ~2 steps/s; 2.13.3: the hundred pumps and swimming flutters
  const LOOPS = ['mountain-climber', 'jumping-jack', 'high-knees', 'farmer-carry', 'the-hundred', 'swimming', 'body-bounce', 'march-and-clap'];
  // 4.20: the other mobility moves are timed and slow, 2 to 5 s there and back
  const SLOW = IDS_MOBILITY.filter((id) => !HOLDS.includes(id) && !LOOPS.includes(id));
  assert.equal(SLOW.length, 10);
  for (const id of SLOW) {
    const [down, up, hold] = cycle(id);
    assert.ok(down === up && hold === 0 && down + up >= 2 && down + up <= 5, `${id}: ${down} + ${up} s`);
  }
  for (const id of HOLDS) assert.deepEqual(cycle(id), [0, 0, 3], id);
  for (const id of LOOPS) assert.deepEqual(cycle(id), [0.5, 0.5, 0], id);
  assert.deepEqual(CATALOGUE.filter((x) => x.mode === 'time').map((x) => x.id).sort(), [...HOLDS, ...LOOPS, ...SLOW].sort(),
    'a timed exercise is a hold, a cardio loop or a slow mobility move');
  const OWN_PACE = Object.freeze({ 'kettlebell-swing': 2, 'banded-lateral-walk': 2, 'cat-cow-stretch': 6,
    'worlds-greatest-stretch': 6, 'roll-up': 6, 'childs-pose-to-cobra': 6, 'down-dog-to-up-dog': 6 });
  for (const x of CATALOGUE.filter((e) => e.mode === 'reps')) {
    const s = x.tempo.down + x.tempo.up + x.tempo.hold;
    const [lo, hi] = Object.hasOwn(OWN_PACE, x.id) ? [OWN_PACE[x.id], OWN_PACE[x.id]] : [3, 4];
    assert.ok(s >= lo && s <= hi && x.tempo.up > 0 && x.tempo.down > 0, `${x.id}: ${s} s a rep`);
  }
  assert.ok(Object.keys(OWN_PACE).every((id) => ['2.1', '2.13', '4.20'].includes(exerciseById(id).since)), 'every 2.0 rep takes 3–4 s');
  assert.deepEqual(cycle('bodyweight-squat'), [2, 1, 0], 'PLAN §8.1: a squat is 2 s down, 1 s up');
  assert.deepEqual(cycle('bird-dog'), [1, 1, 2], 'research: a 2 s hold');
  // 2.1, as the tips say: a pause at the top of a calf raise, the two-second squeeze of the mini-band bridge, 8–10
  // cat-cows in about a minute (the research's dose), a stretch that turns, holds and comes back, a swing a second up
  // and a second back
  assert.deepEqual(cycle('calf-raise'), [2, 1, 1]);
  assert.deepEqual(cycle('banded-glute-bridge'), [1, 1, 2]);
  assert.deepEqual(cycle('cat-cow-stretch'), [3, 3, 0]);
  assert.deepEqual(cycle('worlds-greatest-stretch'), [2, 2, 2]);
  assert.deepEqual(cycle('kettlebell-swing'), [1, 1, 0]);
  assert.deepEqual(cycle('burpee'), [1, 2, 0], 'down to the plank in 1 s, up through the jump in 2 s: every 3 s');
});

test('a MET each, from the 2011 Compendium of Physical Activities (the code of each is listed here)', () => {
  assert.deepEqual(Object.keys(MET_CODE).sort(), [...IDS_2_0, ...IDS_2_1, ...SHIPPED_2_8, ...IDS_2_12,
    ...IDS_2_13, ...IDS_4_20].sort());
  for (const x of CATALOGUE) {
    const code = MET_CODE[x.id];
    assert.ok(Object.hasOwn(COMPENDIUM_2011, code), `${x.id}: code ${code}`);
    assert.equal(x.met, COMPENDIUM_2011[code], `${x.id}: MET of ${code}`);
  }
  // the vigorous ones are the cardio exercises and the kettlebell swing (the Compendium's kettlebell circuit); bands
  // and mini-bands are resistance training; crunches and dead bugs are light; the stretches are mild stretching;
  // weights are resistance training too, and a squat with a weight has its own code
  assert.deepEqual(CATALOGUE.filter((x) => x.met >= 6).map((x) => x.id),
    ['mountain-climber', 'jumping-jack', 'high-knees', 'burpee', 'kettlebell-swing', 'jump-squat']);
  assert.ok(CATALOGUE.filter((x) => x.load === 'band').every((x) => MET_CODE[x.id] === '02054'));
  assert.deepEqual(CATALOGUE.filter((x) => x.pattern === 'stretch' && !IDS_2_13.includes(x.id) && !IDS_4_20.includes(x.id)).map((x) => MET_CODE[x.id]),
    Array(18).fill('02101'), 'the stretches; the yoga poses are yoga, the spine stretch Pilates');
  assert.deepEqual(CATALOGUE.filter((x) => x.load === 'weight').map((x) => `${x.id} ${MET_CODE[x.id]}`), [
    'goblet-squat 02052', 'dumbbell-romanian-deadlift 02054', 'one-arm-dumbbell-row 02054',
    'dumbbell-floor-press 02054', 'standing-dumbbell-press 02054', 'bicep-curl 02054', 'kettlebell-swing 02040',
    'split-squat 02054', 'single-leg-romanian-deadlift 02054', 'lateral-raise 02054',
    'dumbbell-overhead-tricep-extension 02054', 'farmer-carry 02054', 'kettlebell-deadlift 02054',
    'dumbbell-thruster 02052']);
  const src = read('js/core/exercises.js');
  for (const x of CATALOGUE) {
    assert.match(src, new RegExp(`id: '${x.id}'[^]*?met: ${x.met.toFixed(1)},\\s*// ${MET_CODE[x.id]} `),
      `${x.id}: the source names its Compendium code`);
  }
});

test('patterns feed the counting policy: cardio and stretches never make a strength day (js/core/activity.js)', () => {
  assert.deepEqual(CATALOGUE.filter((x) => NON_STRENGTH_PATTERNS.includes(x.pattern)).map((x) => x.id),
    ['mountain-climber', 'jumping-jack', 'high-knees', 'burpee', 'cat-cow-stretch', 'worlds-greatest-stretch',
      'kneeling-hip-flexor-stretch', 'hamstring-stretch', ...IDS_2_12, ...IDS_YOGA, 'spine-stretch-forward', ...IDS_MOBILITY, ...Object.keys(YOGA_4_20)]);
  const sets = ['jumping-jack', 'wall-sit', 'push-up', 'high-knees', 'mountain-climber', 'plank']
    .map((ex) => ({ ex, status: 'done' }));
  const record = { id: 's1764090000000', kind: 'strength', schema: 3, startedAt: 1764090000000, source: 'timer',
    strength: { v: 1, workout: { exercises: [] }, sets } };
  assert.equal(strengthSetCount(record), 3, 'wall sit, push-up and plank count; the three cardio sets do not');
  const expected = { 'bodyweight-squat': 'squat', 'reverse-lunge': 'lunge', 'glute-bridge': 'hinge', 'wall-sit': 'squat',
    'push-up': 'push', 'knee-push-up': 'push', 'bench-dip': 'push', plank: 'plank', 'side-plank': 'plank',
    'dead-bug': 'core', 'bird-dog': 'core', crunch: 'core', 'band-pull-apart': 'pull', 'banded-row': 'pull',
    'band-chest-press': 'push', 'band-overhead-press': 'press', 'band-bicep-curl': 'pull',
    // 2.1: the calf raise and the side steps are squat-stance leg work, the swing a hinge like the deadlift
    'calf-raise': 'squat', 'banded-squat': 'squat', 'banded-glute-bridge': 'hinge', 'banded-lateral-walk': 'squat',
    'goblet-squat': 'squat', 'dumbbell-romanian-deadlift': 'hinge', 'one-arm-dumbbell-row': 'pull',
    'dumbbell-floor-press': 'push', 'standing-dumbbell-press': 'press', 'bicep-curl': 'pull',
    'kettlebell-swing': 'hinge',
    // 2.8: back extensions and twists are core work, the Y raise and the face pull pulls, the pike push-up a press,
    // the band pushdown a push; the jump squat is a strength day's jump, never cardio
    superman: 'core', 'prone-y-raise': 'pull', 'lateral-lunge': 'lunge', 'single-leg-glute-bridge': 'hinge',
    'jump-squat': 'jump', 'incline-push-up': 'push', 'pike-push-up': 'press', 'bicycle-crunch': 'core',
    'russian-twist': 'core', 'lying-leg-raise': 'core', 'banded-face-pull': 'pull', 'band-triceps-extension': 'push',
    // 2.8.1: the Pallof press is anti-rotation core work, the lateral raise a shoulder press-day move, the carry a carry
    'donkey-kick': 'hinge', 'banded-lat-pulldown': 'pull', 'banded-pallof-press': 'core', 'split-squat': 'lunge',
    'single-leg-romanian-deadlift': 'hinge', 'lateral-raise': 'press', 'dumbbell-overhead-tricep-extension': 'push',
    'farmer-carry': 'carry', 'kettlebell-deadlift': 'hinge', 'dumbbell-thruster': 'squat',
    // 4.20: on the knees and the mat; hands and head down as the pike push-up, the hips lifted as the bridge
    'close-knee-push-up': 'push', 'kneeling-triceps-press': 'push', 'knee-pike-push-up': 'press', 'knee-dive-push-up': 'push',
    'crab-hip-lift': 'hinge', 'kneeling-sit-back': 'squat', 'seated-knee-tuck': 'core', 'plank-hip-dip': 'plank', 'lying-toe-taps': 'core' };
  for (const [id, pattern] of Object.entries(expected)) assert.equal(exerciseById(id).pattern, pattern, id);
  // the stretches are the Stretch chip's (area 'mobility', first) and nothing else is
  assert.deepEqual(CATALOGUE.filter((x) => x.area.includes('mobility')).map((x) => x.id),
    CATALOGUE.filter((x) => x.pattern === 'stretch').map((x) => x.id));
  for (const x of CATALOGUE.filter((e) => e.pattern === 'stretch')) assert.equal(x.area[0], 'mobility', x.id);
});

test('easier and harder point to PLAN §8.4 ids (a later release\'s once it ships), never to themselves', () => {
  for (const x of CATALOGUE) {
    for (const link of [x.easier, x.harder]) {
      if (link === null) continue;
      assert.ok(ALL_IDS.has(link) || (x.since === '4.20' && IDS_4_20.includes(link)), `${x.id} → ${link}`);
      assert.notEqual(link, x.id);
    }
    assert.ok(x.easier === null || x.easier !== x.harder, x.id);
  }
  // PLAN §8.4's example, and the pairs within 2.0 agree both ways
  assert.deepEqual([exerciseById('push-up').easier, exerciseById('push-up').harder], ['knee-push-up', 'pike-push-up']);
  assert.equal(exerciseById('knee-push-up').harder, 'push-up');
  assert.deepEqual([exerciseById('plank').harder, exerciseById('mountain-climber').easier], ['mountain-climber', 'plank']);
  // a band exercise's harder version is its dumbbell twin (2.1)
  assert.deepEqual(['banded-row', 'band-chest-press', 'band-overhead-press', 'band-bicep-curl'].map((id) => exerciseById(id).harder),
    ['one-arm-dumbbell-row', 'dumbbell-floor-press', 'standing-dumbbell-press', 'bicep-curl']);
});

test('2.1: the new block links only to exercises the catalogue holds; 2.0\'s links to 2.1 resolve, both ways', () => {
  for (const x of CATALOGUE.filter((e) => e.since === '2.1')) {
    for (const link of [x.easier, x.harder]) if (link !== null) assert.ok(exerciseById(link), `${x.id} → ${link}`);
  }
  const to21 = CATALOGUE.filter((x) => x.since === '2.0')
    .flatMap((x) => [x.easier, x.harder].filter((l) => IDS_2_1.includes(l)).map((l) => `${x.id} → ${l}`));
  assert.deepEqual(to21, ['mountain-climber → burpee', 'jumping-jack → burpee', 'high-knees → burpee',
    'banded-row → one-arm-dumbbell-row', 'band-chest-press → dumbbell-floor-press',
    'band-overhead-press → standing-dumbbell-press', 'band-bicep-curl → bicep-curl']);
  // pairs that agree both ways: the harder one names the easier one back
  for (const [easy, hard] of [['mountain-climber', 'burpee'], ['banded-row', 'one-arm-dumbbell-row'],
    ['band-chest-press', 'dumbbell-floor-press'], ['band-overhead-press', 'standing-dumbbell-press'],
    ['band-bicep-curl', 'bicep-curl'], ['banded-squat', 'goblet-squat'],
    ['kneeling-hip-flexor-stretch', 'worlds-greatest-stretch'], ['dumbbell-romanian-deadlift', 'kettlebell-swing']]) {
    assert.deepEqual([exerciseById(easy).harder, exerciseById(hard).easier], [hard, easy], `${easy} ⇄ ${hard}`);
  }
  // the body-weight exercise under the band ones; the bridge under the deadlift
  assert.deepEqual(['banded-squat', 'banded-glute-bridge', 'dumbbell-romanian-deadlift']
    .map((id) => exerciseById(id).easier), ['bodyweight-squat', 'glute-bridge', 'glute-bridge']);
});

/** The body areas of the 2.1 exercises, the main one first: the exercises research's (its words beside each), read as
 * 2.0's were — hips and hamstrings are legs, the spine and the upper back are back (2.0's band pull-apart, "upper
 * back/shoulders", is back and shoulders), and "chest/arms" is chest and arms, as for the push-up. */
const AREAS_2_1 = Object.freeze({
  'calf-raise': ['legs', 'ankles'],                          // legs (calves); 2.12: the Ankles chip finds it
  burpee: ['full', 'cardio'],                                // full body/cardio
  'cat-cow-stretch': ['mobility', 'back'],                   // mobility (spine)
  'worlds-greatest-stretch': ['mobility', 'legs', 'back', 'hips'],   // mobility (hips/upper back); 2.12: Hips
  'kneeling-hip-flexor-stretch': ['mobility', 'legs', 'hips'],       // mobility (hip flexors); 2.12: Hips
  'hamstring-stretch': ['mobility', 'legs'],                 // mobility (hamstrings)
  'banded-squat': ['legs', 'glutes'],                        // legs/glutes
  'banded-glute-bridge': ['glutes', 'legs'],                 // glutes (as the glute bridge, glutes first)
  'banded-lateral-walk': ['glutes', 'legs'],                 // glutes/hips
  'goblet-squat': ['legs', 'glutes'],                        // legs/glutes
  'dumbbell-romanian-deadlift': ['legs', 'glutes'],          // hamstrings/glutes
  'one-arm-dumbbell-row': ['back'],                          // back
  'dumbbell-floor-press': ['chest', 'arms'],                 // chest/arms
  'standing-dumbbell-press': ['shoulders'],                  // shoulders
  'bicep-curl': ['arms'],                                    // arms (biceps)
  'kettlebell-swing': ['glutes', 'legs', 'cardio'],          // glutes/hamstrings/cardio
});

test('2.1: the body areas are the research\'s (checker fix: the floor press works the arms, the world\'s greatest '
  + 'stretch the upper back)', () => {
  assert.deepEqual(Object.keys(AREAS_2_1), IDS_2_1);
  for (const id of IDS_2_1) assert.deepEqual(exerciseById(id).area, AREAS_2_1[id], id);
  // read as 2.0 read the same words
  assert.deepEqual([exerciseById('push-up').area, exerciseById('band-pull-apart').area],
    [['chest', 'arms'], ['back', 'shoulders']]);
  // so the Arms chip finds the floor press beside the push-up, and the Back chip the world's greatest stretch
  const withArea = (a) => CATALOGUE.filter((x) => x.area.includes(a)).map((x) => x.id);
  assert.deepEqual(withArea('arms'), ['push-up', 'knee-push-up', 'bench-dip', 'band-bicep-curl', 'dumbbell-floor-press',
    'bicep-curl', 'incline-push-up', 'pike-push-up', 'band-triceps-extension', 'dumbbell-overhead-tricep-extension',
    'close-knee-push-up', 'kneeling-triceps-press', 'knee-pike-push-up', 'knee-dive-push-up']);
  assert.deepEqual(withArea('back'), ['bird-dog', 'band-pull-apart', 'banded-row', 'cat-cow-stretch',
    'worlds-greatest-stretch', 'one-arm-dumbbell-row', 'superman', 'prone-y-raise', 'banded-face-pull',
    'banded-lat-pulldown', 'knees-to-chest', 'lying-spinal-twist', 'upper-back-stretch', 'childs-pose', 'cobra',
    'seated-forward-fold', 'roll-up', 'swimming', 'spine-stretch-forward', 'body-wave', 'loose-arm-twist', 'trunk-twist',
    'golf-swing', 'deep-squat-reach', 'childs-pose-to-cobra', 'down-dog-to-up-dog']);
});

// ---- lookups ---------------------------------------------------------------------------------------------------------

test('exerciseById: the frozen entry of an id, else null', () => {
  assert.equal(exerciseById('push-up'), CATALOGUE[4]);
  assert.equal(exerciseById('bench-dip').fig, 'bench-dip');
  assert.equal(exerciseById('calf-raise'), CATALOGUE[20], '2.1: the first of the 2.1 block');
  assert.equal(exerciseById('kettlebell-swing'), CATALOGUE[35], 'the last of the 36');
  for (const bad of ['not-an-exercise', 'Push-up', 'push-up ', '', null, undefined, 42, {}, '__proto__', 'constructor',
    'toString']) {
    assert.equal(exerciseById(bad), null, String(bad));
  }
});

test('validateOwnExercise: your own exercise, clamped and dropped, never thrown (2.1; PLAN §3.2, §4.4)', () => {
  const towel = validateOwnExercise({ id: 'cx-l3k9q2', name: '  Towel   row ', lang: 'fr', equip: 'none',
    props: ['towel', 'towel', 'sofa'], area: ['back', 'wings'], pattern: 'pull', mode: 'reps', perSide: false,
    dose: { sets: 3, reps: 12, restSec: 60 }, fig: 'banded-row', tips: ['Pull your elbows back'], note: 'Under the door',
    extra: 'dropped' });
  assert.deepEqual(towel, { id: 'cx-l3k9q2', name: 'Towel row', lang: 'fr', equip: 'none', props: ['towel'],
    area: ['back'], pattern: 'pull', mode: 'reps', perSide: false, load: 'body',
    dose: { sets: 3, reps: 12, sec: null, restSec: 60 }, fig: 'banded-row', tips: ['Pull your elbows back', '', ''],
    note: 'Under the door' });
  for (const bad of [null, undefined, 42, 'cx-1', [], {}, { id: 'cx-1' }, { id: 'cx-1', name: '   ' },
    { id: 'sw-1', name: 'Row' }, { id: 'CX-1', name: 'Row' }, { name: 'Row' }, { id: 'cx-1', name: 7 }]) {
    assert.equal(validateOwnExercise(bad), null, JSON.stringify(bad));
  }
  // defaults and clamps; load follows the equipment
  const hold = validateOwnExercise({ id: 'cx-2', name: 'Wall hold', mode: 'time', equip: 'kettlebell', pattern: 'squat',
    dose: { sets: 99, sec: 2, reps: 12, restSec: -5 }, perSide: 'yes', lang: 'not a tag!', fig: 'nope' });
  assert.deepEqual(hold.dose, { sets: 10, reps: null, sec: 5, restSec: 0 });
  assert.equal(hold.load, 'weight');
  assert.equal(hold.perSide, false);
  assert.equal(hold.lang, 'en');
  assert.equal(hold.fig, 'bodyweight-squat', 'the first catalogue figure of its pattern');
  assert.deepEqual([hold.tips, hold.note], [['', '', ''], '']);
  assert.deepEqual(validateOwnExercise({ id: 'cx-2', name: 'R', dose: { sets: 2.6, reps: '12', restSec: 45.4 } }).dose,
    { sets: 3, reps: 10, sec: null, restSec: 45 });
  assert.deepEqual(['none', 'band', 'miniband', 'dumbbell', 'kettlebell', 'barbell']
    .map((equip) => validateOwnExercise({ id: 'cx-2', name: 'R', equip }).load),
  ['body', 'band', 'band', 'weight', 'weight', 'body']);
  // the name: bidi marks and controls stripped, 40 characters, an emoji never split
  assert.equal(validateOwnExercise({ id: 'cx-3', name: 'A‮b\u0007c' }).name, 'Abc');
  assert.equal(validateOwnExercise({ id: 'cx-3', name: `${'x'.repeat(39)}💪💪` }).name, `${'x'.repeat(39)}💪`);
  // "Looks like" only from the catalogue; the pattern from the figure when not given
  const door = validateOwnExercise({ id: 'cx-4', name: 'Door row', fig: 'banded-row' });
  assert.deepEqual([door.pattern, door.fig, door.load], ['pull', 'banded-row', 'body']);
  const thing = validateOwnExercise({ id: 'cx-5', name: 'Thing' });
  assert.deepEqual([thing.pattern, thing.fig], ['core', 'dead-bug']);
  // tips and the note
  const notes = validateOwnExercise({ id: 'cx-6', name: 'N', tips: ['a'.repeat(90), 7, ' b ', 'd'],
    note: `line 1\r\n\r\n\r\nline 2  ${'z'.repeat(300)}` });
  assert.deepEqual(notes.tips, ['a'.repeat(80), '', 'b']);
  assert.equal(notes.note.length, 200);
  assert.ok(notes.note.startsWith('line 1\n\nline 2 z'), notes.note.slice(0, 20));
  // a hostile object never throws
  assert.equal(validateOwnExercise({ id: 'cx-7', get name() { throw new Error('boom'); } }), null);
  assert.equal(validateOwnExercise(new Proxy({}, { get() { throw new Error('boom'); } })), null);
});

test('your own exercise with 2.1\'s catalogue: a stretch looks like the cat-cow; 2.0\'s patterns keep theirs', () => {
  assert.equal(validateOwnExercise({ id: 'cx-8', name: 'Neck roll', pattern: 'stretch' }).fig, 'cat-cow-stretch',
    'the first stretch of the catalogue');
  const curl = validateOwnExercise({ id: 'cx-9', name: 'Towel curl', fig: 'bicep-curl' });
  assert.deepEqual([curl.pattern, curl.fig], ['pull', 'bicep-curl'], 'a 2.1 figure as "Looks like"');
  for (const [pattern, fig] of [['squat', 'bodyweight-squat'], ['hinge', 'glute-bridge'], ['pull', 'band-pull-apart'],
    ['press', 'band-overhead-press'], ['push', 'push-up'], ['cardio', 'mountain-climber']]) {
    assert.equal(validateOwnExercise({ id: 'cx-8', name: 'N', pattern }).fig, fig, `${pattern}: the 2.0 block first`);
  }
});

test('searchExercises: every word, case- and accent-blind, spaces and dashes ignored, best first (4.6), then by name', () => {
  const nameOf = (x) => STRINGS[`ex.${x.id}.name`];
  const ids = (q, opts = {}) => searchExercises(q, { nameOf, ...opts }).map((x) => x.id);
  const all = searchExercises('', { nameOf });
  assert.equal(all.length, CATALOGUE.length);
  assert.notEqual(all, CATALOGUE, 'a new array');
  assert.ok(all.every((x) => CATALOGUE.includes(x)), 'the same entries');
  assert.deepEqual(all.map(nameOf).slice(0, 3), ['Arm swings', 'Band biceps curl', 'Band chest press']);
  assert.equal(nameOf(all.at(-1)), "World's greatest stretch");
  // 2.1's names: a kind of weight, a word in the middle, a capital, words in any order, the apostrophe no letter
  assert.deepEqual(ids('dumbbell'), ['bicep-curl', 'dumbbell-floor-press', 'dumbbell-romanian-deadlift', 'split-squat',
    'dumbbell-thruster', 'one-arm-dumbbell-row', 'standing-dumbbell-press']);
  assert.deepEqual(ids('squat'), ['banded-squat', 'bodyweight-squat', 'deep-squat-reach', 'split-squat',
    'goblet-squat', 'jump-squat', 'squat-arm-circle']);
  assert.deepEqual(ids('romanian'), ['dumbbell-romanian-deadlift', 'single-leg-romanian-deadlift']);
  assert.deepEqual(ids('bridge mini band'), ['banded-glute-bridge']);
  assert.deepEqual(ids('worlds'), ['worlds-greatest-stretch']);
  assert.deepEqual(ids('stretch'), ['bent-knee-calf-stretch', 'double-leg-stretch', 'figure-four-stretch',
    'hamstring-stretch', 'it-band-stretch', 'knee-to-wall-stretch', 'kneeling-hip-flexor-stretch', 'kneeling-shin-stretch',
    'knees-to-chest', 'neck-side-stretch', 'seated-hamstring-stretch', 'side-lunge-stretch', 'single-leg-stretch',
    'spine-stretch-forward', 'standing-quad-stretch', 'upper-back-stretch', 'wall-calf-stretch', 'wall-chest-stretch',
    'worlds-greatest-stretch']);
  const PUSH_UPS = ['push-up', 'close-knee-push-up', 'incline-push-up', 'knee-dive-push-up', 'knee-pike-push-up', 'knee-push-up',
    'pike-push-up'];   // 4.6: the one that begins with it first
  assert.deepEqual(ids('PUSH'), PUSH_UPS);
  assert.deepEqual(ids('pushup'), PUSH_UPS);
  assert.deepEqual(ids('  push   up '), PUSH_UPS);
  assert.deepEqual(ids('band press'), ['band-chest-press', 'band-overhead-press']);
  assert.deepEqual(ids('press band'), ['band-chest-press', 'band-overhead-press'], 'words in any order');
  // a word typed without its space or dash ("pushup") matches in any order too (checker fix: these found nothing)
  assert.deepEqual(ids('pushup knee'), ['knee-dive-push-up', 'knee-pike-push-up', 'knee-push-up', 'close-knee-push-up']);
  assert.deepEqual(ids('knee pushup'), ['knee-push-up', 'knee-dive-push-up', 'knee-pike-push-up', 'close-knee-push-up'],
    'the words as they stand in a name first');
  assert.deepEqual(ids('pullapart band'), ['band-pull-apart']);
  assert.deepEqual(ids('plank side'), ['side-plank']);
  assert.deepEqual(ids('plank'), ['plank', 'plank-hip-dip', 'side-plank']);
  assert.deepEqual(ids('chair'), ['bench-dip', 'chair-pose'], 'the name ("Chair dip"), not the id; 2.13.2 Chair pose');
  assert.deepEqual(ids('nothing like this'), []);
  // without nameOf: an own exercise's typed name, else the id
  assert.deepEqual(searchExercises('bodyweight squat').map((x) => x.id), ['bodyweight-squat']);
  // accent-blind in the UI language (UX §4.1: "epaule" finds "Élévation… épaules"), sorted by that language
  const own = [
    { id: 'cx-b', name: 'Pompes inclinées' }, { id: 'cx-a', name: 'Élévation des épaules' },
    { id: 'cx-c', name: 'Écarté à l\'élastique' }, { id: 'cx-d', name: 'Core 10' }, { id: 'cx-e', name: 'Core 9' },
  ];
  const mine = (q, locale = 'fr') => searchExercises(q, { exercises: own, locale }).map((x) => x.id);
  assert.deepEqual(mine('epaule'), ['cx-a']);
  assert.deepEqual(mine('ÉPAULES'), ['cx-a']);
  assert.deepEqual(mine('inclinees'), ['cx-b']);
  assert.deepEqual(mine('ecarte a l elastique'), ['cx-c']);
  assert.deepEqual(mine(''), ['cx-e', 'cx-d', 'cx-c', 'cx-a', 'cx-b'], 'Intl.Collator: numbers as numbers, É as E');
  // never throws — also with null or odd options (checker fix: null options threw a TypeError)
  for (const q of [null, undefined, 42, {}, '%%%']) assert.ok(Array.isArray(searchExercises(q)), String(q));
  for (const opts of [null, undefined, 0, 'opts', true]) {
    assert.deepEqual(searchExercises('push', opts).map((x) => x.id), PUSH_UPS, String(opts));
  }
  assert.deepEqual(searchExercises('a', { exercises: 'nope' }), []);
  assert.deepEqual(searchExercises('', { exercises: [null, 1, { name: 'no id' }, { id: 'cx-1', name: 'Row' }] })
    .map((x) => x.id), ['cx-1']);
  assert.deepEqual(searchExercises('row', { exercises: [{ id: 'cx-1', name: 'Row' }], nameOf: () => { throw new Error('x'); } })
    .map((x) => x.id), ['cx-1'], 'a failing nameOf falls back to the typed name');
  assert.equal(searchExercises('', { locale: 'not a locale!' }).length, CATALOGUE.length);
});

test('pure data modules: no import, no DOM, no copy, no Intl object made at import time', () => {
  // 4.4: the rules for a filmed movement are a file of their own, which the own exercise's check reads; 4.6: so are the
  // rules of every search
  const allowed = { 'js/core/exercises.js': ["import { checkMove } from './moves.js';",
    "import { fold, search } from './search.js';   // 4.6: the search of the whole app (D69)"] };
  for (const path of ['js/core/exercises.js', 'js/core/strength-library.js', 'js/core/moves.js']) {
    const src = read(path);
    const code = src.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*\*)/.test(l)).join('\n');
    assert.deepEqual((code.match(/^\s*import\b.*$/gm) ?? []).map((l) => l.trim()), allowed[path] ?? [], path);
    assert.doesNotMatch(code, /\b(document|window|navigator|localStorage|indexedDB|fetch)\b/, path);
    assert.deepEqual(code.split('\n').filter((l) => /^\S/.test(l) && /\bIntl\b/.test(l)), [], `${path}: Intl only in calls`);
    assert.doesNotMatch(code, /\bt\(|STRINGS/, `${path}: names are keys, never text`);
  }
});

// ---- the copy (UX_SPEC §9.20, §9.20.2) ---------------------------------------------------------------------------

const BAND_COLOURS = Object.freeze(['yellow', 'red', 'green', 'blue', 'black', 'purple', 'orange', 'grey', 'pink']);
const EX_KEYS = Object.freeze(['name', 'cue.1', 'cue.2', 'cue.3', 'voice']);
/** The library of 2.0, in its order (2.1's: tests/exercises-2-1.mjs WORKOUTS_2_1), and 2.12's. */
const LIBRARY_2_0 = Object.freeze(['st-7min', 'st-full-body', 'st-core-10', 'st-band-upper']);
const LIBRARY_2_12 = Object.freeze(['st-stretch-ride']);
const LIBRARY_2_13 = Object.freeze(['st-yoga-flow', 'st-pilates-core']);
const LIBRARY_4_20 = Object.freeze(['st-morning-mobility']);

/** Every key the 2.0 F1 block must hold, in its order. */
function f1Keys() {
  return [
    ...IDS_2_0.flatMap((id) => EX_KEYS.map((k) => `ex.${id}.${k}`)),
    ...LIBRARY_2_0.flatMap((id) => [`sw.${id}.name`, `sw.${id}.note`]),
    ...[...EQUIPMENT, ...PROPS].map((k) => `equip.${k}`),
    ...[...EQUIPMENT, ...PROPS].map((k) => `equip.short.${k}`),
    ...BAND_COLOURS.map((c) => `band.color.${c}`),
    ...[1, 2, 3, 4, 5].map((n) => `band.level.${n}`),
    ...AREAS.map((a) => `exc.area.${a}`),
  ];
}

/** Every key the 2.1 F1 block must hold, in its order: the 16 exercises, then the 6 workouts (exercises-2-1.mjs). */
function f1Keys21() {
  return [
    ...EXERCISES_2_1.flatMap((x) => EX_KEYS.map((k) => `ex.${x.id}.${k}`)),
    ...WORKOUTS_2_1.flatMap((id) => [`sw.${id}.name`, `sw.${id}.note`]),
  ];
}

/** The keys written in an F1 block of js/i18n/en.js ('2.0' or '2.1'), in order. */
function blockKeys(release = '2.0') {
  const lines = read('js/i18n/en.js').split('\n');
  const open = release === '2.0' ? /^\s*\/\/ ── 2\.0 · F1 .*──\s*$/ : /^\s*\/\/ ── 2\.1 · F1 .*──\s*$/;
  const close = release === '2.0' ? /^\s*\/\/ ── end F1 ──\s*$/ : /^\s*\/\/ ── end 2\.1 · F1 ──\s*$/;
  const from = lines.findIndex((l) => open.test(l));
  const to = lines.findIndex((l) => close.test(l));
  assert.ok(from > 0 && to > from, `the ${release} F1 block`);
  return lines.slice(from + 1, to).map((l) => /^\s*'([^']+)'\s*:/.exec(l)?.[1]).filter(Boolean);
}

/** UX_SPEC's copy of an F1 block — §9.20 up to §9.20.1 (2.0) or §9.20.2 up to §9.21 (2.1): two-column key rows, and
 * the library rows (workout id · name · note). */
function uxCopy(release = '2.0') {
  const ux = read('docs/UX_SPEC.md');
  const [head, next] = release === '2.0' ? ['\n### 9.20 ', '\n#### 9.20.1 '] : ['\n#### 9.20.2 ', '\n### 9.21 '];
  const a = ux.indexOf(head);
  const b = ux.indexOf(next, a);
  const sec = release === '2.0' ? '§9.20' : '§9.20.2';
  assert.ok(a > 0 && b > a, `UX_SPEC ${sec}`);
  const copy = new Map();
  for (const line of ux.slice(a, b).split('\n')) {
    const key = /^\| `([^`]+)` \| (.*) \|$/.exec(line);
    if (key) {
      assert.ok(!copy.has(key[1]), `${key[1]} listed twice in ${sec}`);
      copy.set(key[1], key[2]);
      continue;
    }
    const lib = /^\| (st-[a-z0-9-]+) \| ([^|]+) \| ([^|]+) \|$/.exec(line);
    if (lib) {
      copy.set(`sw.${lib[1]}.name`, lib[2]);
      copy.set(`sw.${lib[1]}.note`, lib[3]);
    }
  }
  return copy;
}

test('the F1 block of en.js holds exactly its keys, and UX_SPEC §9.20 lists each word for word (both ways)', () => {
  const want = f1Keys();
  assert.equal(want.length, 158, '2.0\'s block keeps its 154 keys, and 2.12\'s four area chips');
  assert.equal(new Set(want).size, want.length);
  assert.deepEqual(blockKeys('2.0'), want, 'the F1 block: every key, in catalogue and library order');
  const ux = uxCopy('2.0');
  assert.deepEqual([...ux.keys()].sort(), [...want].sort(), 'UX §9.20 lists the same keys');
  for (const key of want) assert.equal(STRINGS[key], ux.get(key), `${key}: UX §9.20 word for word`);
  // nothing of F1's namespaces outside its two blocks
  const in21 = f1Keys21(), in28 = SHIPPED_2_8.flatMap((id) => EX_KEYS.map((k) => `ex.${id}.${k}`));
  const in212 = [...[...IDS_2_12, ...IDS_2_13, ...IDS_4_20].flatMap((id) => EX_KEYS.map((k) => `ex.${id}.${k}`)),
    ...[...LIBRARY_2_12, ...LIBRARY_2_13, ...LIBRARY_4_20].flatMap((id) => [`sw.${id}.name`, `sw.${id}.note`])];
  const outside = Object.keys(STRINGS).filter((k) => /^(ex|sw|equip)\.|^band\.(color|level)\.|^exc\.area\./.test(k)
    && !want.includes(k) && !in21.includes(k) && !in28.includes(k) && !in212.includes(k));
  assert.deepEqual(outside, []);
});

test('the 2.1 F1 block holds the 16 exercises and 6 workouts of 2.1; UX §9.20.2 lists each word for word (both ways)',
  () => {
    const want = f1Keys21();
    assert.equal(want.length, 16 * EX_KEYS.length + 6 * 2);
    assert.equal(new Set(want).size, want.length);
    assert.deepEqual(blockKeys('2.1'), want, 'the 2.1 F1 block: every key, in the frozen order');
    const ux = uxCopy('2.1');
    assert.deepEqual([...ux.keys()].sort(), [...want].sort(), 'UX §9.20.2 lists the same keys');
    for (const key of want) assert.equal(STRINGS[key], ux.get(key), `${key}: UX §9.20.2 word for word`);
    // the catalogue and the library name every key of the block, and only those
    assert.deepEqual(CATALOGUE.filter((x) => x.since === '2.1').map((x) => x.id), EXERCISES_2_1.map((x) => x.id));
    assert.deepEqual(STRENGTH_LIBRARY.map((w) => w.id).filter((id) => !LIBRARY_2_0.includes(id) && !LIBRARY_2_12.includes(id)
      && !LIBRARY_2_13.includes(id) && !LIBRARY_4_20.includes(id)),
      [...WORKOUTS_2_1]);
  });

/** The 2.8 block of en.js (2.8 · H1) and UX §9.40's key rows, both in order: every key of the 2.8 exercises. */
test('the 2.8 block of en.js holds exactly the 2.8 exercises\' keys; UX §9.40 lists each word for word (both ways)', () => {
  const want = SHIPPED_2_8.flatMap((id) => EX_KEYS.map((k) => `ex.${id}.${k}`));
  const lines = read('js/i18n/en.js').split('\n');
  const from = lines.findIndex((l) => /^\s*\/\/ ── 2\.8 · H1 .*──\s*$/.test(l));
  const to = lines.findIndex((l) => /^\s*\/\/ ── end 2\.8 · H1 ──\s*$/.test(l));
  assert.ok(from > 0 && to > from, 'the 2.8 H1 block');
  assert.deepEqual(lines.slice(from + 1, to).map((l) => /^\s*'([^']+)'\s*:/.exec(l)?.[1]).filter(Boolean), want);
  const ux = read('docs/UX_SPEC.md');
  const a = ux.indexOf('\n### 9.40 '), b = ux.indexOf('\n## 10. ', a);
  assert.ok(a > 0 && b > a, 'UX_SPEC §9.40');
  const rows = [...ux.slice(a, b).matchAll(/^\| `([^`]+)` \| (.*) \|$/gm)].map((m) => [m[1], m[2]]);
  assert.deepEqual(rows.map(([k]) => k), want, 'UX §9.40 lists the same keys, in order');
  for (const [key, text] of rows) assert.equal(STRINGS[key], text, `${key}: UX §9.40 word for word`);
});

/** Proper names keep their capital inside a spoken form ("Next: Romanian deadlifts, 10."). */
const PROPER = Object.freeze(['Romanian', 'Russian', 'Pallof', 'Y']);

test('copy per exercise: the name of PLAN §8.4, three tips of at most 70 characters (one sentence each), a spoken form', () => {
  for (const x of CATALOGUE) {
    const name = STRINGS[`ex.${x.id}.name`];
    assert.equal(name, PLAN_ROWS[x.id][0], `${x.id} name`);
    assert.ok(name.length <= STRENGTH_LIMITS.nameLength, `${x.id}: a name of at most 40 characters (it wraps)`);
    const tips = [1, 2, 3].map((n) => STRINGS[`ex.${x.id}.cue.${n}`]);
    for (const tip of tips) {
      assert.equal(typeof tip, 'string', x.id);
      assert.ok(tip.length <= 70, `${x.id}: "${tip}" has ${tip.length} characters`);
      assert.match(tip, /^[A-Z][^.!?{}[\]*]*\.$/, `${x.id}: "${tip}" is one sentence with a full stop`);
    }
    assert.equal(new Set(tips).size, 3, `${x.id}: three different tips`);
    assert.equal(STRINGS[`ex.${x.id}.cue.4`], undefined);
    const voice = STRINGS[`ex.${x.id}.voice`];
    // 2.0's are lower-case words; 2.1's may hold an apostrophe ("world's") and a proper name's capital
    const spoken = x.since === '2.0' ? voice : PROPER.reduce((s, p) => s.replaceAll(p, p.toLowerCase()), voice);
    assert.match(spoken, x.since === '2.0' ? /^[a-z][a-z -]*[a-z]$/ : /^[a-z][a-z' -]*[a-z]$/,
      `${x.id}: the spoken form "${voice}"`);
  }
  // the spoken plural people say (UX §9.24 lines: "Next: push-ups, 12."); a hold is one, so it stays singular
  assert.deepEqual(['push-up', 'bodyweight-squat', 'plank', 'bench-dip'].map((id) => STRINGS[`ex.${id}.voice`]),
    ['push-ups', 'squats', 'plank', 'chair dips']);
  const holds = CATALOGUE.filter((x) => x.mode === 'time' && x.tempo.down === 0 && x.tempo.up === 0).map((x) => x.id);
  assert.deepEqual(holds, ['wall-sit', 'plank', 'side-plank', 'kneeling-hip-flexor-stretch', 'hamstring-stretch',
    ...IDS_2_12, ...IDS_YOGA, 'teaser', 'spine-stretch-forward', 'horse-stance']);
  for (const x of CATALOGUE) {
    const voice = STRINGS[`ex.${x.id}.voice`];
    if (holds.includes(x.id)) assert.doesNotMatch(voice, /s$/, `${x.id}: a hold is spoken in the singular`);
    else assert.match(voice, /s$/, `${x.id}: "${voice}" is the spoken plural`);
  }
  assert.deepEqual(['band-chest-press', 'band-overhead-press'].map((id) => STRINGS[`ex.${id}.voice`]),
    ['band chest presses', 'band overhead presses'], 'checker fix: these two were singular');
  // 2.1: short spoken forms, as 2.0's "squats" and "band curls" (the screen shows the full name)
  assert.deepEqual(['kneeling-hip-flexor-stretch', 'one-arm-dumbbell-row', 'standing-dumbbell-press', 'bicep-curl',
    'dumbbell-romanian-deadlift', 'cat-cow-stretch'].map((id) => STRINGS[`ex.${id}.voice`]),
  ['hip flexor stretch', 'one-arm rows', 'shoulder presses', 'dumbbell curls', 'Romanian deadlifts', 'cat-cows']);
  // UX §4.2's example tips for the push-up, word for word
  assert.deepEqual([1, 2, 3].map((n) => STRINGS[`ex.push-up.cue.${n}`]),
    ['Hands under the shoulders.', 'Body in one line, glutes tight.', 'Chest close to the floor, elbows about 45 degrees.']);
});

test('the spoken forms of 2.1 read in the player\'s voice lines (a set\'s start, a timed set, a rest)', () => {
  const reps = (n) => ({ key: 'sp.say.count.reps', params: { n } });
  for (const x of CATALOGUE.filter((e) => e.since !== '2.0')) {
    const name = { key: `ex.${x.id}.voice` };
    const voice = STRINGS[name.key];
    assert.equal(speech('sp.say.repsFirst', { lead: null, name, reps: reps(10) }), `${voice}, 10 reps.`, x.id);
    assert.equal(speech('sp.say.time', { lead: null, name, time: { sec: 30 } }), `${voice}, 30 seconds. Go.`, x.id);
    assert.equal(speech('sp.say.rest', { time: { sec: 45 }, name, target: reps(10) }),
      `Rest, 45 seconds. Next: ${voice}, 10 reps.`, x.id);
  }
});

test('copy of the library, the equipment, the bands and the areas', () => {
  const names = { 'st-7min': '7-minute circuit', 'st-full-body': 'Full body circuit', 'st-core-10': 'Core 10',
    'st-band-upper': 'Band upper body', 'st-legs': 'Legs and glutes', 'st-band-lower': 'Band lower body',
    'st-dumbbell': 'Dumbbell full body', 'st-kettlebell': 'Kettlebell 15', 'st-warmup': 'Warm-up before riding',
    'st-stretch': 'Stretch after riding', 'st-stretch-ride': 'Full stretch after a ride',
    'st-yoga-flow': 'Yoga flow', 'st-pilates-core': 'Pilates core', 'st-morning-mobility': 'Morning mobility' };
  assert.deepEqual(STRENGTH_LIBRARY.map((w) => w.id), Object.keys(names));
  for (const w of STRENGTH_LIBRARY) {
    assert.equal(STRINGS[`sw.${w.id}.name`], names[w.id], w.id);
    assert.ok(STRINGS[`sw.${w.id}.name`].length <= STRENGTH_LIMITS.nameLength, w.id);
    const note = STRINGS[`sw.${w.id}.note`];
    assert.ok(note.length <= STRENGTH_LIMITS.noteLength && /^[A-Z].*\.$/.test(note), `${w.id} note`);
    assert.doesNotMatch(note, /\bmin(ute)?s?\b|\d+ min/, `${w.id}: minutes come from the estimate, never the note`);
  }
  for (const k of [...EQUIPMENT, ...PROPS]) {
    assert.match(STRINGS[`equip.${k}`], /^[A-Z]/, k);
    assert.equal(STRINGS[`equip.short.${k}`], STRINGS[`equip.${k}`].toLowerCase(), `${k}: the same word inside a line`);
  }
  assert.deepEqual([STRINGS['equip.none'], STRINGS['equip.door'], STRINGS['equip.dumbbell']],
    ['Body weight', 'Door anchor', 'Dumbbells']);
  assert.deepEqual(BAND_COLOURS.map((c) => STRINGS[`band.color.${c}`]),
    ['Yellow', 'Red', 'Green', 'Blue', 'Black', 'Purple', 'Orange', 'Grey', 'Pink']);
  assert.deepEqual([1, 2, 3, 4, 5].map((n) => STRINGS[`band.level.${n}`]),
    ['Extra light', 'Light', 'Medium', 'Heavy', 'Extra heavy']);
  assert.deepEqual(AREAS.map((a) => STRINGS[`exc.area.${a}`]),
    ['Legs', 'Glutes', 'Chest', 'Back', 'Shoulders', 'Arms', 'Core', 'Full body', 'Cardio', 'Stretch', 'Neck', 'Hips',
      'Knees', 'Ankles']);
});

// ---- the library (PLAN §3.5) -----------------------------------------------------------------------------------------

const mmss = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
/** An item as PLAN §3.5 writes it: "push-up 10", "plank 0:30", "reverse-lunge 8 each side", "band-row 3 × 12". */
const itemText = (it) => `${it.ex} ${it.sets > 1 ? `${it.sets} × ` : ''}${it.mode === 'time' ? mmss(it.sec) : it.reps}`
  + `${it.perSide ? ' each side' : ''}`;

/**
 * PLAN §3.5's rows: the intensity, the minute figure (the estimate's, below), the Equipment column and the blocks — a
 * circuit's or intervals' rounds, rest between exercises and between rounds; a sets block's rest after each set, by
 * exercise (null: §3.5 gives none, so each exercise keeps its usual rest) — with their items.
 * 2.1: §3.5 asks for the computed minutes ("the helper checks each against estimateSec and adjusts the table … to the
 * computed value"), so 19, 22, 30, 14, 4 and 6 stand where it wrote 20, 20, 25, 14, 5 and 8. Legs and glutes rests
 * "0:45 / 0:30, 1:00 between exercises": an item has one rest (after each set, the last one leading to the next
 * exercise), so 0:45 for the 3-set exercises and 0:30 for the 2-set ones. Kettlebell 15's goblet squat rests 1:15,
 * as in Dumbbell full body.
 */
const PLAN_3_5 = Object.freeze({
  'st-7min': { intensity: 'hard', minutes: 8, equipment: ['chair', 'wall'], blocks: [{ format: 'circuit', rounds: 1,
    between: 10, roundRest: null,
    items: 'jumping-jack 0:30 · wall-sit 0:30 · push-up 0:30 · crunch 0:30 · reverse-lunge 0:30 · bodyweight-squat 0:30 · '
      + 'bench-dip 0:30 · plank 0:30 · high-knees 0:30 · glute-bridge 0:30 · knee-push-up 0:30 · '
      + 'side-plank 0:15 each side' }] },
  'st-full-body': { intensity: 'steady', minutes: 16, equipment: ['mat'], blocks: [{ format: 'circuit', rounds: 3,
    between: 15, roundRest: 60,
    items: 'bodyweight-squat 12 · push-up 10 · reverse-lunge 8 each side · glute-bridge 12 · plank 0:30 · '
      + 'mountain-climber 0:30' }] },
  'st-core-10': { intensity: 'steady', minutes: 10, equipment: ['mat'], blocks: [{ format: 'circuit', rounds: 2,
    between: 15, roundRest: 60,
    items: 'dead-bug 0:40 · plank 0:40 · bird-dog 0:40 · side-plank 0:20 each side · mountain-climber 0:30' }] },
  'st-band-upper': { intensity: 'steady', minutes: 23, equipment: ['band', 'door'], blocks: [{ format: 'sets',
    rounds: 1, rests: null,
    items: 'band-pull-apart 3 × 15 · banded-row 3 × 12 · band-chest-press 3 × 12 · band-overhead-press 3 × 10 · '
      + 'band-bicep-curl 2 × 12 · plank 2 × 0:30' }] },
  // 2.1
  'st-legs': { intensity: 'steady', minutes: 19, equipment: ['wall'], blocks: [{ format: 'sets', rounds: 1,
    rests: [45, 45, 45, 30, 30],
    items: 'bodyweight-squat 3 × 15 · reverse-lunge 3 × 8 each side · glute-bridge 3 × 15 · wall-sit 2 × 0:40 · '
      + 'calf-raise 2 × 20' }] },
  'st-band-lower': { intensity: 'steady', minutes: 22, equipment: ['band', 'miniband'], blocks: [{ format: 'sets',
    rounds: 1, rests: null,
    items: 'banded-squat 3 × 12 · banded-glute-bridge 3 × 15 · banded-lateral-walk 3 × 10 each side · '
      + 'reverse-lunge 3 × 8 each side · calf-raise 2 × 15' }] },
  'st-dumbbell': { intensity: 'hard', minutes: 30, equipment: ['dumbbell', 'chair'], blocks: [{ format: 'sets',
    rounds: 1, rests: [75, 75, 75, 75, 75, 75],
    items: 'goblet-squat 3 × 10 · one-arm-dumbbell-row 3 × 10 each side · dumbbell-floor-press 3 × 10 · '
      + 'dumbbell-romanian-deadlift 3 × 10 · standing-dumbbell-press 3 × 8 · bicep-curl 2 × 12' }] },
  'st-kettlebell': { intensity: 'hard', minutes: 14, equipment: ['kettlebell'], blocks: [
    { format: 'intervals', rounds: 10, between: 40, roundRest: 40, items: 'kettlebell-swing 0:20' },
    { format: 'sets', rounds: 1, rests: [75], items: 'goblet-squat 3 × 10' }] },
  'st-warmup': { intensity: 'easy', minutes: 4, equipment: ['mat'], blocks: [{ format: 'circuit', rounds: 1,
    between: 10, roundRest: null,
    items: 'jumping-jack 0:30 · cat-cow-stretch 0:45 · worlds-greatest-stretch 4 each side · glute-bridge 10 · '
      + 'bodyweight-squat 10' }] },
  'st-stretch': { intensity: 'easy', minutes: 6, equipment: ['mat'], blocks: [{ format: 'circuit', rounds: 1,
    between: 10, roundRest: null,
    items: 'cat-cow-stretch 1:00 · kneeling-hip-flexor-stretch 0:40 each side · hamstring-stretch 0:40 each side · '
      + 'worlds-greatest-stretch 5 each side · glute-bridge 10' }] },
  // 2.12: Full stretch after a ride, the legs first, then the back, the chest and the neck
  'st-stretch-ride': { intensity: 'easy', minutes: 13, equipment: ['wall', 'mat'], blocks: [{ format: 'circuit',
    rounds: 1, between: 10, roundRest: null,
    items: 'standing-quad-stretch 0:30 each side · kneeling-hip-flexor-stretch 0:30 each side · '
      + 'seated-hamstring-stretch 0:30 each side · wall-calf-stretch 0:30 each side · bent-knee-calf-stretch 0:30 each side · '
      + 'it-band-stretch 0:30 each side · figure-four-stretch 0:30 each side · knees-to-chest 0:45 · '
      + 'lying-spinal-twist 0:30 each side · wall-chest-stretch 0:30 each side · neck-side-stretch 0:20 each side' }] },
  // 2.13.2: Yoga flow, a flow with 0:05 between the poses
  'st-yoga-flow': { intensity: 'easy', minutes: 15, equipment: ['mat'], blocks: [{ format: 'circuit', rounds: 1,
    between: 5, roundRest: null,
    items: 'cat-cow-stretch 10 · childs-pose 1:00 · downward-dog 1:00 · cobra 0:45 · chair-pose 0:45 · '
      + 'warrior-two 1:00 each side · triangle-pose 1:00 each side · tree-pose 1:00 each side · '
      + 'seated-forward-fold 1:30 · childs-pose 1:30' }] },
  // 2.13.3: Pilates core, two rounds of the mat moves
  'st-pilates-core': { intensity: 'steady', minutes: 15, equipment: ['mat'], blocks: [{ format: 'circuit', rounds: 2,
    between: 15, roundRest: 60,
    items: 'the-hundred 0:50 · roll-up 6 · single-leg-stretch 8 each side · double-leg-stretch 8 · swimming 0:30 · '
      + 'side-lying-leg-lift 10 each side · teaser 0:20 · spine-stretch-forward 0:30' }] },
  // 4.20: Morning mobility, nine moves on the feet, 0:05 to change over
  'st-morning-mobility': { intensity: 'easy', minutes: 5, equipment: [], blocks: [{ format: 'circuit', rounds: 1,
    between: 5, roundRest: null,
    items: 'body-bounce 0:30 · neck-roll 0:30 · arm-swing 0:30 · loose-arm-twist 0:30 · golf-swing 0:30 · body-wave 0:30 · '
      + 'squat-arm-circle 0:30 · side-lunge-sweep 0:30 · march-and-clap 0:30' }] },
});

test('STRENGTH_LIBRARY: the ten workouts — 2.0\'s four, then 2.1\'s six — exactly as PLAN §3.5 lists them', () => {
  assert.deepEqual(STRENGTH_LIBRARY.map((w) => w.id), [...LIBRARY_2_0, ...WORKOUTS_2_1, ...LIBRARY_2_12,
    ...LIBRARY_2_13, ...LIBRARY_4_20]);
  assert.deepEqual(Object.keys(PLAN_3_5), STRENGTH_LIBRARY.map((w) => w.id));
  for (const w of STRENGTH_LIBRARY) {
    const plan = PLAN_3_5[w.id];
    assert.equal(w.intensity, plan.intensity, w.id);
    assert.equal(w.blocks.length, plan.blocks.length, `${w.id}: ${plan.blocks.length} main block(s)`);
    w.blocks.forEach((block, b) => {
      const p = plan.blocks[b];
      const at = `${w.id} block ${b + 1}`;
      assert.deepEqual([block.kind, block.format, block.rounds], ['main', p.format, p.rounds], at);
      assert.equal(block.items.map(itemText).join(' · '), p.items, `${at}: the exercises and doses of §3.5`);
      if (p.format === 'circuit' || p.format === 'intervals') {
        assert.ok(block.items.every((it) => it.sets === 1 && it.restSec === p.between), `${at}: ${p.between} s apart`);
        assert.equal(block.roundRestSec, p.roundRest ?? 0, `${at}: between rounds`);
      } else {
        // a sets block: the rests §3.5 gives, else (Band upper body, Band lower body) each exercise's usual rest
        const rests = p.rests ?? block.items.map((it) => exerciseById(it.ex).dose.restSec);
        assert.deepEqual(block.items.map((it) => it.restSec), rests, `${at}: the rest after each set`);
        assert.equal(block.roundRestSec, 0, at);
      }
    });
    // what §3.5's Equipment column names is among the exercises' equipment and props
    const kit = new Set(w.blocks.flatMap((b) => b.items).flatMap((it) => {
      const x = exerciseById(it.ex);
      return [...(x.equip === 'none' ? [] : [x.equip]), ...x.props];
    }));
    for (const k of plan.equipment) assert.ok(kit.has(k), `${w.id} uses a ${k}`);
  }
  // 2.0: timed items run alternating sides (no "each side"), except the side plank
  assert.deepEqual(LIBRARY_2_0.flatMap((id) => strengthWorkoutById(id).blocks[0].items).filter((it) => it.perSide)
    .map((it) => `${it.ex} ${it.mode}`), ['side-plank time', 'reverse-lunge reps', 'side-plank time']);
  // 2.1: each side whenever the exercise is done each side
  for (const id of WORKOUTS_2_1) {
    for (const it of strengthWorkoutById(id).blocks.flatMap((b) => b.items)) {
      assert.equal(it.perSide, exerciseById(it.ex).perSide, `${id}: ${it.ex}`);
    }
  }
  // band levels are hints: light for pull-aparts, presses overhead and curls; medium for rows and chest presses
  assert.deepEqual(strengthWorkoutById('st-band-upper').blocks[0].items.map((it) => it.load),
    [{ bandLevel: 2 }, { bandLevel: 3 }, { bandLevel: 3 }, { bandLevel: 2 }, { bandLevel: 2 }, null]);
  // 2.1: a heavy band for the squats, a medium mini-band for the bridges and a light one for the side steps
  assert.deepEqual(strengthWorkoutById('st-band-lower').blocks[0].items.map((it) => it.load),
    [{ bandLevel: 4 }, { bandLevel: 3 }, { bandLevel: 2 }, null, null]);
  // weights are kg hints per dumbbell or kettlebell (a pair when each hand holds one), snapped to the rider's own
  assert.deepEqual(strengthWorkoutById('st-dumbbell').blocks[0].items.map((it) => it.load), [{ kg: 12, pair: false },
    { kg: 10, pair: false }, { kg: 8, pair: true }, { kg: 10, pair: true }, { kg: 6, pair: true },
    { kg: 6, pair: true }]);
  assert.deepEqual(strengthWorkoutById('st-kettlebell').blocks.map((b) => b.items[0].load),
    [{ kg: 12, pair: false }, { kg: 12, pair: false }], 'the same kettlebell for the swings and the squats');
});

test('Warm-up before riding and Stretch after riding make no strength day alone; the other four of 2.1 do', () => {
  const done = (id) => {
    const sets = expandSteps(strengthWorkoutById(id), { defaults: DEFAULT_SETTINGS.strength })
      .filter((s) => s.kind === 'work').map((s) => ({ ex: s.ex, status: 'done' }));
    return strengthSetCount({ id: 's1764090000000', kind: 'strength', schema: 3, startedAt: 1764090000000,
      source: 'timer', strength: { v: 1, workout: { exercises: [] }, sets } });
  };
  // PLAN §1.2 (H7): "a stretch routine is not a strength day" — the bridges and squats there are fewer than 3 sets;
  // 2.12's long stretch holds none at all
  assert.deepEqual(['st-warmup', 'st-stretch', 'st-stretch-ride', 'st-yoga-flow'].map(done), [2, 1, 0, 0]);
  for (const id of ['st-warmup', 'st-stretch', 'st-stretch-ride', 'st-yoga-flow']) assert.ok(done(id) < COUNTING.strengthDaySets, id);
  for (const id of ['st-legs', 'st-band-lower', 'st-dumbbell', 'st-kettlebell']) {
    assert.ok(done(id) >= COUNTING.strengthDaySets, `${id}: ${done(id)} strength sets`);
  }
});

test('the six of 2.1 expand into the queue the player plays: every set and side, prep first, a set last', () => {
  for (const id of WORKOUTS_2_1) {
    const w = strengthWorkoutById(id);
    for (const repSets of ['tap', 'auto']) {
      const steps = expandSteps(w, { defaults: { ...DEFAULT_SETTINGS.strength, repSets } });
      const work = steps.filter((s) => s.kind === 'work');
      assert.equal(work.length, workoutTotals(w).sets, `${id}/${repSets}: a work step per set and side`);
      assert.equal(steps[0].kind, 'prep', id);
      assert.ok(steps.at(-1).kind === 'work' && steps.at(-1).last, `${id}: no rest after the last set`);
      for (const s of work) {
        if (s.mode === 'time') assert.ok(s.sec >= STRENGTH_LIMITS.sec.min, `${id}: ${s.ex} is timed`);
        else assert.equal(s.sec === null, repSets === 'tap' && !s.alone,   // 4.17.0: a stretch always ends alone
           `${id}: ${s.ex} waits for Done (tap) or ends (auto)`);
      }
      // every side of a per-side set, left then right
      const sides = work.filter((s) => s.side).map((s) => s.side).join('');
      assert.match(sides, /^(LR)*$/, `${id}: left, then right`);
    }
  }
  // Kettlebell 15: ten swings of 0:20, each after a 0:40 rest but the first (after get-ready), then a 15 s block rest
  const kb = expandSteps(strengthWorkoutById('st-kettlebell'), { defaults: DEFAULT_SETTINGS.strength });
  assert.deepEqual(kb.filter((s) => s.kind === 'rest').map((s) => `${s.restKind} ${s.sec}`),
    [...Array(9).fill('round 40'), 'block 15', 'set 75', 'set 75']);
  assert.ok(kb.filter((s) => s.ex === 'kettlebell-swing').every((s) => s.sec === 20 && s.leadInSec === 0),
    'each swing follows a rest or the get-ready of 5 s or more: its 3-2-1 is that one\'s');
});

/** My equipment's weight chips (PLAN §4.4), kg: a library hint is one of them, so it reads as the rider's own would. */
const DUMBBELL_CHIPS = Object.freeze([2, 4, 6, 8, 10, 12, 15, 20, 24]);
const KETTLEBELL_CHIPS = Object.freeze([4, 6, 8, 12, 16, 20, 24, 32]);
/** The weight exercises done with a dumbbell in each hand (the volume counts both). */
const PAIRED = Object.freeze(['dumbbell-romanian-deadlift', 'dumbbell-floor-press', 'standing-dumbbell-press',
  'bicep-curl']);

test('every library workout is a valid StrengthWorkout by the model\'s enums and limits, built only from the catalogue', () => {
  const L = STRENGTH_LIMITS;
  const within = (v, { min, max }) => Number.isInteger(v) && v >= min && v <= max;
  assert.ok(Object.isFrozen(STRENGTH_LIBRARY));
  for (const w of STRENGTH_LIBRARY) {
    assert.deepEqual(Object.keys(w), ['id', 'name', 'note', 'lang', 'source', 'intensity', 'blocks', 'exercises'], w.id);
    assert.match(w.id, STRENGTH_ID_RE);
    assert.ok(w.id.startsWith('st-'), w.id);
    assert.deepEqual([w.name, w.note, w.lang, w.source, w.exercises], [null, '', 'en', 'library', []], w.id);
    assert.ok(INTENSITIES.includes(w.intensity), w.id);
    assert.ok(Object.isFrozen(w) && Object.isFrozen(w.blocks[0].items[0]), `${w.id} is frozen`);
    let items = 0;
    let workSteps = 0;
    for (const b of w.blocks) {
      assert.deepEqual(Object.keys(b), ['kind', 'format', 'rounds', 'roundRestSec', 'items'], w.id);
      assert.ok(BLOCK_KINDS.includes(b.kind) && BLOCK_FORMATS.includes(b.format), w.id);
      assert.ok(within(b.rounds, L.rounds) && within(b.roundRestSec, L.roundRestSec), w.id);
      assert.ok(b.items.length >= 1 && b.items.length <= L.itemsPerBlock, w.id);
      items += b.items.length;
      for (const it of b.items) {
        const x = exerciseById(it.ex);
        assert.ok(x, `${w.id}: ${it.ex} is in the catalogue`);
        assert.deepEqual(Object.keys(it), ['ex', 'mode', 'reps', 'sec', 'sets', 'restSec', 'load', 'perSide'], it.ex);
        assert.ok(ITEM_MODES.includes(it.mode), it.ex);
        if (it.mode === 'reps') assert.ok(within(it.reps, L.reps) && it.sec === null, it.ex);
        else assert.ok(within(it.sec, L.sec) && it.reps === null, it.ex);
        assert.ok(within(it.sets, L.sets) && within(it.restSec, L.restSec), it.ex);
        assert.equal(typeof it.perSide, 'boolean');
        // a load hint by the exercise's load: a band level (1–5); a weight in kg per dumbbell or kettlebell, one of My
        // equipment's chips (PLAN §4.4), a pair when each hand holds one; nothing for body weight
        if (x.load === 'band') {
          assert.deepEqual(Object.keys(it.load ?? {}), ['bandLevel'], `${it.ex}: a band exercise names its band level`);
          assert.ok(within(it.load.bandLevel, L.bandLevel), it.ex);
        } else if (x.load === 'weight') {
          assert.deepEqual(Object.keys(it.load ?? {}), ['kg', 'pair'], `${it.ex}: a weight exercise names a weight`);
          const chips = x.equip === 'kettlebell' || w.id === 'st-kettlebell' ? KETTLEBELL_CHIPS : DUMBBELL_CHIPS;
          assert.ok(chips.includes(it.load.kg), `${w.id}: ${it.ex} ${it.load.kg} kg`);
          assert.equal(it.load.pair, PAIRED.includes(it.ex), `${it.ex}: a pair only when each hand holds a dumbbell`);
        } else assert.equal(it.load, null, `${it.ex}: body weight carries no load`);
        workSteps += b.rounds * it.sets * (it.perSide ? 2 : 1);
      }
    }
    assert.ok(items <= L.items && workSteps <= L.workSteps, w.id);
    assert.ok(planEstimateSec(w) <= L.totalSec, w.id);
  }
  assert.equal(strengthWorkoutById('st-core-10'), STRENGTH_LIBRARY[2]);
  assert.equal(strengthWorkoutById('st-legs'), STRENGTH_LIBRARY[4], '2.1: the first of the 2.1 block');
  for (const bad of ['st-tabata', 'legs', 'core-10', '', null, undefined, '__proto__']) {
    assert.equal(strengthWorkoutById(bad), null, String(bad));
  }
});

// ---- minutes: the estimate of PLAN §3.4 --------------------------------------------------------------------------

/**
 * PLAN §3.4's estimate, written out here so the minute figures are checked before strength.js has a body: get-ready
 * + Σ work (reps × the tempo's seconds, 3 s a rep when unknown, or seconds; each side twice) + Σ rests (the item's
 * rest after each set; the last of a round becomes the round rest; none after a block's last work step; 15 s between
 * blocks) + 5 s per timed side switch.
 */
function planEstimateSec(workout, { prepSec = DEFAULT_SETTINGS.strength.prepSec, tempoOf = (id) => exerciseById(id)?.tempo }
  = {}) {
  let sec = prepSec;
  workout.blocks.forEach((block, b) => {
    const lastItem = block.items.length - 1;
    for (let round = 1; round <= block.rounds; round += 1) {
      block.items.forEach((it, i) => {
        const tempo = tempoOf(it.ex);
        const perRep = tempo ? tempo.down + tempo.up + tempo.hold : 0;
        const work = it.mode === 'time' ? it.sec : it.reps * (perRep > 0 ? perRep : 3);
        for (let set = 1; set <= it.sets; set += 1) {
          sec += it.perSide ? 2 * work : work;
          if (it.perSide && it.mode === 'time') sec += STRENGTH_LIMITS.switchSec;
          const endOfRound = i === lastItem && set === it.sets;
          if (!endOfRound) sec += it.restSec;
          else if (round < block.rounds) sec += block.roundRestSec;
        }
      });
    }
    if (b < workout.blocks.length - 1) sec += STRENGTH_LIMITS.blockRestSec;
  });
  return sec;
}

/** The seconds behind each minute figure (PLAN §3.5's About column; 2.1's as computed, see PLAN_3_5). */
const ESTIMATE = Object.freeze({ 'st-7min': 485, 'st-full-body': 985, 'st-core-10': 580, 'st-band-upper': 1378,
  'st-legs': 1159, 'st-band-lower': 1342, 'st-dumbbell': 1804, 'st-kettlebell': 825, 'st-warmup': 233,
  'st-stretch': 370, 'st-stretch-ride': 785, 'st-yoga-flow': 880, 'st-pilates-core': 892, 'st-morning-mobility': 320 });

test('the estimate (PLAN §3.4): its worked example is 508 s; the ten workouts are about 8, 16, 10, 23, 19, 22, 30, 14, '
  + '4 and 6 min', () => {
  assert.deepEqual(Object.keys(ESTIMATE), STRENGTH_LIBRARY.map((w) => w.id));
  // UX §5.2's worked example: band row 12 reps (3 s) · push-up 10 reps (3 s) · plank 0:30, 3 rounds, 0:15 between
  // exercises, 1:00 between rounds, get-ready 0:10 → 10 + 3 × (36 + 30 + 30) + 3 × 2 × 15 + 2 × 60 = 508 s
  const example = { blocks: [{ kind: 'main', format: 'circuit', rounds: 3, roundRestSec: 60, items: [
    { ex: 'banded-row', mode: 'reps', reps: 12, sec: null, sets: 1, restSec: 15, load: null, perSide: false },
    { ex: 'push-up', mode: 'reps', reps: 10, sec: null, sets: 1, restSec: 15, load: null, perSide: false },
    { ex: 'plank', mode: 'time', reps: null, sec: 30, sets: 1, restSec: 15, load: null, perSide: false },
  ] }] };
  assert.equal(planEstimateSec(example), 508);
  assert.equal(Math.round(planEstimateSec(example) / 60), 8, '"About 8 min"');
  assert.equal(planEstimateSec(example, { tempoOf: () => null }), 508, '3 s a rep when the tempo is unknown');
  for (const w of STRENGTH_LIBRARY) {
    assert.equal(planEstimateSec(w), ESTIMATE[w.id], w.id);
    assert.equal(Math.round(ESTIMATE[w.id] / 60), PLAN_3_5[w.id].minutes, `${w.id}: the minute figure of PLAN §3.5`);
  }
});

/**
 * Whether js/core/strength.js still holds the S0 stub body of a function. The guard reads the source, not the result,
 * so a body that returns nothing useful fails here instead of skipping as if it were the stub (checker fix).
 */
function s0Stub(name) {
  const bodies = {
    estimateSec: /export function estimateSec\([^\n]*\) \{\n {2}void workout; void defaults;\n {2}return 0;\n\}/,
    validateStrengthWorkout: /export function validateStrengthWorkout\(raw\) \{\n {2}void raw;\n {2}return null;\n\}/,
  };
  return bodies[name].test(read('js/core/strength.js'));
}

test('strength.estimateSec gives the same minutes (runs once F2 has written it; skipped while it is the S0 stub)', (t) => {
  if (s0Stub('estimateSec')) {
    t.skip('strength.estimateSec is still the S0 stub');
    return;
  }
  const opts = { defaults: { ...DEFAULT_SETTINGS.strength }, tempoOf: (id) => exerciseById(id)?.tempo ?? null };
  const got = STRENGTH_LIBRARY.map((w) => estimateSec(w, opts));
  STRENGTH_LIBRARY.forEach((w, i) => {
    assert.ok(Number.isFinite(got[i]) && got[i] > 0, w.id);
    // 4.17.0: Pilates core's rep sets end alone, 5 s and the side switches more than the plan counted: 16 min
    assert.equal(Math.round(got[i] / 60), w.id === 'st-pilates-core' ? 16 : PLAN_3_5[w.id].minutes, `${w.id}: estimateSec ${got[i]} s`);
    if (got[i] !== ESTIMATE[w.id]) t.diagnostic(`${w.id}: estimateSec ${got[i]} s, PLAN §3.4 ${ESTIMATE[w.id]} s`);
  });
});

test('strength.validateStrengthWorkout keeps every library workout as it is (skipped while it is the S0 stub)', (t) => {
  if (s0Stub('validateStrengthWorkout')) {
    t.skip('strength.validateStrengthWorkout is still the S0 stub');
    return;
  }
  const content = (w) => ({ id: w.id, name: w.name, source: w.source, intensity: w.intensity,
    blocks: w.blocks.map((b) => ({ kind: b.kind, format: b.format, rounds: b.rounds, roundRestSec: b.roundRestSec,
      items: b.items.map((it) => ({ ex: it.ex, mode: it.mode, reps: it.reps, sec: it.sec, sets: it.sets,
        restSec: it.restSec, load: it.load, perSide: it.perSide })) })) });
  for (const w of STRENGTH_LIBRARY) {
    const v = validateStrengthWorkout(w);
    assert.ok(v, `${w.id} passes validation`);
    assert.deepEqual(JSON.parse(JSON.stringify(content(v))), JSON.parse(JSON.stringify(content(w))), w.id);
  }
});

/**
 * The body rows of one of F1's tables in CONTRACT_CHANGES §5.11, found by the start of its header line, so F2's
 * tables in the same section (merged beside F1's) are never read as F1's.
 */
function ccTable(header) {
  const cc = read('docs/CONTRACT_CHANGES.md');
  const a = cc.indexOf('\n### 5.11 ');
  const lines = cc.slice(a, cc.indexOf('\n### 5.12 ', a)).split('\n');
  const head = lines.findIndex((l) => l.startsWith(header));
  assert.ok(a > 0 && head > 0, `CONTRACT_CHANGES §5.11: the table "${header} …"`);
  const rows = [];
  for (let i = head + 2; i < lines.length && lines[i].startsWith('|'); i += 1) rows.push(lines[i]);
  return rows;
}

// CONTRACT_CHANGES §5.11 and ARCHITECTURE D34 hold a row (a minute figure) for every exercise and library workout, in
// order, each the code's (2.1 integration: the 2.1 rows are in, so these checks now require them all).

test('CONTRACT_CHANGES §5.11 states the same minute figures (every library workout, in library order)', () => {
  const rows = ccTable('| Id | Name | Block | Items (rest after each) | Estimate |');
  const listed = rows.map((l) => /^\| `([^`]+)` \|/.exec(l)?.[1]);
  assert.deepEqual(listed, STRENGTH_LIBRARY.map((w) => w.id), 'every workout, in the library\'s order');
  for (const [i, row] of rows.entries()) {
    const w = STRENGTH_LIBRARY[i];
    assert.match(row, new RegExp(`\\| ${ESTIMATE[w.id].toLocaleString('en')} s → ${PLAN_3_5[w.id].minutes} min \\|$`), w.id);
  }
});

test('the docs state what the code holds: CONTRACT_CHANGES §5.11 row per exercise, the minutes of UX §9.20 and D34', () => {
  // checker addition: the exercise table of CONTRACT_CHANGES §5.11 was not compared with the catalogue
  const rows = ccTable('| Id | Kit (equip · props) |');
  const listed = rows.map((l) => l.split(' | ')[0].slice(2));
  assert.deepEqual(listed, CATALOGUE.map((x) => x.id), 'one row per exercise, in order');
  for (const x of CATALOGUE) {
    const { sets, reps, sec, restSec, range: [lo, hi] } = x.dose;
    const dose = `${x.mode}${x.perSide ? ' each side' : ''} · ${sets} × ${x.mode === 'reps' ? reps : `${sec} s`}`
      + `${lo === hi ? '' : ` (${lo}–${hi})`}, ${restSec} s`;
    const cells = [x.id, `${[x.equip, ...x.equipAlt].join(' or ')}${x.props.length ? ` · ${x.props.join(', ')}` : ''}`,
      `${x.area.join(', ')} · ${x.pattern}`, dose, `${x.tempo.down}-${x.tempo.up}-${x.tempo.hold}`,
      `${x.met.toFixed(1)} · ${MET_CODE[x.id]}`, `${x.easier ?? '—'} · ${x.harder ?? '—'}`, x.view];
    assert.equal(rows.find((l) => l.startsWith(`| ${x.id} |`)), `| ${cells.join(' | ')} |`, `${x.id}: CONTRACT_CHANGES §5.11`);
  }
  // the minute figures in prose: UX §9.20's intro (2.0) and §9.20.2's (2.1), and ARCHITECTURE D34
  const ux = read('docs/UX_SPEC.md');
  const s920 = ux.slice(ux.indexOf('\n### 9.20 '), ux.indexOf('\n### 9.21 '));
  for (const w of STRENGTH_LIBRARY) {
    assert.ok(s920.replace(/\s+/g, ' ').includes(`${STRINGS[`sw.${w.id}.name`]} about ${PLAN_3_5[w.id].minutes} min`), w.id);
  }
  const d34 = /each minute figure the model's estimate \(((?:\d+, )*\d+ and \d+) min\)/
    .exec(read('docs/ARCHITECTURE.md').replace(/\s+/g, ' '));
  assert.ok(d34, 'ARCHITECTURE D34 names the minutes');
  const minutes = d34[1].split(/, | and /).map(Number);
  assert.deepEqual(minutes, STRENGTH_LIBRARY.map((w) => PLAN_3_5[w.id].minutes), 'D34: every workout\'s minutes');
});

// ---- figures ---------------------------------------------------------------------------------------------------------

/** The release the code is (sw.js VERSION, which equals APP_VERSION), as [major, minor]. */
function shippedRelease() {
  const m = /const VERSION = '(\d+)\.(\d+)\.\d+/.exec(read('sw.js'));
  assert.ok(m, 'sw.js VERSION');
  return [Number(m[1]), Number(m[2])];
}
const releaseOf = (since) => since.split('.').map(Number);
const notAfter = ([a, b], [c, d]) => a < c || (a === c && b <= d);

test('every exercise has its figure in js/figure/poses.js, in its view, once its release ships', (t) => {
  const shipped = shippedRelease();
  const ids = new Set(figureIds());
  const missing = CATALOGUE.filter((x) => !ids.has(x.fig));
  const due = missing.filter((x) => notAfter(releaseOf(x.since), shipped));
  assert.deepEqual(due.map((x) => x.id), [], `figures missing from a shipped release (${shipped.join('.')})`);
  for (const x of CATALOGUE.filter((e) => ids.has(e.fig))) {
    assert.equal(figureById(x.fig).view ?? 'side', x.view, `${x.id}: the figure's view is the catalogue's`);
  }
  if (missing.length) t.skip(`figures not drawn yet (due when ${missing[0].since} ships): ${missing.map((x) => x.id).join(', ')}`);
});

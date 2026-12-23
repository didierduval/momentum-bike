// The first training week of the setup (4.9, ARCHITECTURE §10 D72, docs/health/setup.md): which kind of workout stands on
// which of the rider's days, and the workouts themselves — strength from the app's own exercises that fit the equipment at
// hand and leave out what hurts, walks, runs and rides of the length asked for, the exercise bike, stretching, yoga and
// Pilates — all laid out as one plan of the rider's own (js/core/my-plans.js). Rules only: it works offline and without
// AI, and the same limits hold for a week an AI suggests. Pure: no DOM, no storage, no clock (`now` is given), no copy
// (names come from the caller).

import { JUMPING, fitMinutes } from './ai-workout.js';
import { dayKeyOf } from './activity.js';
import { CATALOGUE, exerciseById, gatherStretches, stretchesAfter } from './exercises.js';
import { DAY_CODES, addDays, newPlan, validatePlan, validateRule, weekdayOfKey } from './my-plans.js';
import { newOutdoorId, outdoorWorkoutById, outdoorWorkoutTotals, validateOutdoorWorkout } from './outdoor-workouts.js';
import { strengthWorkoutById } from './strength-library.js';
import { estimateSec, newStrengthId, validateStrengthWorkout, workoutTotals } from './strength.js';
import { LIBRARY, workoutSec } from './workouts.js';

/** Every kind a day of the week can hold, in the chooser's order. */
export const WEEK_KINDS = Object.freeze(['strength', 'walk', 'run', 'ride', 'bike', 'stretch', 'mobility', 'yoga', 'pilates']);
const CARDIO = Object.freeze(['walk', 'run', 'ride', 'bike']);
const CALM = Object.freeze(['stretch', 'mobility', 'yoga', 'pilates']);

/** Where it may hurt: the chips under "Pain". */
export const PAIN_AREAS = Object.freeze(['knees', 'back', 'shoulders', 'neck', 'wrists', 'hips', 'ankles']);

/**
 * The exercises each area carries: left out when the rider says that it hurts. Momentum's own list, on the careful side
 * (docs/health/setup.md): the rider can put any exercise back in the editor.
 */
const LOADS = Object.freeze({
  knees: ['bodyweight-squat', 'reverse-lunge', 'lateral-lunge', 'split-squat', 'wall-sit', 'goblet-squat', 'banded-squat',
    'dumbbell-thruster', 'banded-lateral-walk', 'knee-push-up', 'bird-dog', 'donkey-kick', 'cat-cow-stretch', 'childs-pose',
    'kneeling-hip-flexor-stretch', 'kneeling-shin-stretch', 'knee-to-wall-stretch', 'worlds-greatest-stretch',
    'standing-quad-stretch', 'chair-pose', 'warrior-two', 'side-lunge-stretch', 'tree-pose',
    // 4.20
    'squat-arm-circle', 'side-lunge-sweep', 'horse-stance', 'deep-squat-reach', 'close-knee-push-up', 'kneeling-triceps-press',
    'knee-pike-push-up', 'knee-dive-push-up', 'kneeling-sit-back', 'childs-pose-to-cobra'],
  back: ['dumbbell-romanian-deadlift', 'single-leg-romanian-deadlift', 'kettlebell-deadlift', 'kettlebell-swing', 'goblet-squat',
    'dumbbell-thruster', 'farmer-carry', 'crunch', 'bicycle-crunch', 'russian-twist', 'lying-leg-raise', 'superman', 'roll-up',
    'the-hundred', 'single-leg-stretch', 'double-leg-stretch', 'teaser', 'swimming', 'seated-forward-fold',
    'spine-stretch-forward', 'cobra', 'triangle-pose', 'standing-dumbbell-press',
    'body-wave', 'loose-arm-twist', 'trunk-twist', 'golf-swing', 'side-lunge-sweep', 'deep-squat-reach', 'knee-dive-push-up',
    'plank-hip-dip', 'seated-knee-tuck', 'childs-pose-to-cobra', 'down-dog-to-up-dog'],
  shoulders: ['push-up', 'knee-push-up', 'incline-push-up', 'pike-push-up', 'bench-dip', 'plank', 'side-plank', 'dumbbell-floor-press',
    'band-chest-press', 'band-overhead-press', 'standing-dumbbell-press', 'lateral-raise', 'dumbbell-thruster',
    'dumbbell-overhead-tricep-extension', 'banded-lat-pulldown', 'prone-y-raise', 'downward-dog', 'wall-chest-stretch',
    'worlds-greatest-stretch', 'warrior-two', 'triangle-pose', 'body-wave', 'arm-swing', 'golf-swing', 'squat-arm-circle',
    'side-lunge-sweep', 'deep-squat-reach', 'close-knee-push-up', 'kneeling-triceps-press', 'knee-pike-push-up',
    'knee-dive-push-up', 'crab-hip-lift', 'plank-hip-dip', 'down-dog-to-up-dog'],
  neck: ['crunch', 'bicycle-crunch', 'russian-twist', 'lying-leg-raise', 'superman', 'prone-y-raise', 'pike-push-up',
    'band-overhead-press', 'standing-dumbbell-press', 'lateral-raise', 'dumbbell-thruster', 'farmer-carry', 'the-hundred', 'roll-up',
    'single-leg-stretch', 'double-leg-stretch', 'teaser', 'swimming', 'cobra', 'triangle-pose', 'neck-side-stretch',
    'neck-roll', 'body-wave', 'knee-pike-push-up', 'knee-dive-push-up', 'childs-pose-to-cobra', 'down-dog-to-up-dog'],
  wrists: ['push-up', 'knee-push-up', 'incline-push-up', 'pike-push-up', 'bench-dip', 'plank', 'side-plank', 'bird-dog', 'donkey-kick',
    'cat-cow-stretch', 'downward-dog', 'cobra', 'worlds-greatest-stretch', 'farmer-carry', 'kettlebell-swing',
    'close-knee-push-up', 'kneeling-triceps-press', 'knee-pike-push-up', 'knee-dive-push-up', 'crab-hip-lift', 'seated-knee-tuck',
    'plank-hip-dip', 'childs-pose-to-cobra', 'down-dog-to-up-dog'],
  hips: ['bodyweight-squat', 'reverse-lunge', 'lateral-lunge', 'split-squat', 'goblet-squat', 'banded-squat', 'dumbbell-thruster',
    'banded-lateral-walk', 'side-lying-leg-lift', 'single-leg-glute-bridge', 'single-leg-romanian-deadlift', 'kettlebell-swing',
    'donkey-kick', 'worlds-greatest-stretch', 'side-lunge-stretch', 'figure-four-stretch', 'it-band-stretch', 'warrior-two',
    'triangle-pose', 'chair-pose', 'lying-leg-raise', 'body-wave', 'march-and-clap', 'squat-arm-circle', 'side-lunge-sweep',
    'horse-stance', 'deep-squat-reach', 'knee-opener', 'seated-knee-tuck'],
  ankles: ['reverse-lunge', 'lateral-lunge', 'split-squat', 'calf-raise', 'single-leg-romanian-deadlift', 'banded-lateral-walk',
    'farmer-carry', 'kneeling-shin-stretch', 'knee-to-wall-stretch', 'downward-dog', 'tree-pose', 'side-lunge-stretch', 'childs-pose', 'body-bounce', 'side-lunge-sweep', 'horse-stance', 'deep-squat-reach',
    'knee-pike-push-up', 'knee-dive-push-up', 'kneeling-sit-back', 'childs-pose-to-cobra'],
});
/** Any of these hurts: no jumps and no running. */
const IMPACT_AREAS = Object.freeze(['knees', 'back', 'hips', 'ankles']);
const IMPACT = Object.freeze([...JUMPING, 'mountain-climber']);
/** Lying flat, twisting deeply or easy to fall from: left out in pregnancy (NHS: not flat on your back, no risk of falling). */
const PREGNANT = Object.freeze(['worlds-greatest-stretch', 'triangle-pose', 'tree-pose', 'russian-twist', 'glute-bridge', 'single-leg-glute-bridge', 'banded-glute-bridge', 'dead-bug', 'crunch', 'bicycle-crunch',
  'lying-leg-raise', 'dumbbell-floor-press', 'the-hundred', 'roll-up', 'single-leg-stretch', 'double-leg-stretch', 'teaser', 'superman',
  'prone-y-raise', 'swimming', 'cobra', 'knees-to-chest', 'lying-spinal-twist', 'hamstring-stretch', 'figure-four-stretch',
  'loose-arm-twist', 'trunk-twist', 'golf-swing', 'deep-squat-reach', 'knee-dive-push-up', 'plank-hip-dip', 'seated-knee-tuck', 'lying-toe-taps',
  'childs-pose-to-cobra', 'down-dog-to-up-dog']);
/** Left out of a gentle plan: fast, heavy or all-out moves. */
const HARD = Object.freeze([...IMPACT, 'kettlebell-swing', 'dumbbell-thruster', 'pike-push-up', 'push-up', 'teaser', 'single-leg-romanian-deadlift',
  'russian-twist', 'lying-leg-raise', 'bicycle-crunch', 'knee-dive-push-up', 'plank-hip-dip', 'seated-knee-tuck']);

const list = (v) => (Array.isArray(v) ? v : []);

/**
 * What a plan may not hold for a person: the exercises left out, whether running is, and whether only walks are left.
 * @param {{ areas?: string[], pregnant?: boolean, gentle?: boolean, walkOnly?: boolean, noRun?: boolean }} o
 * @returns {{ out: Set<string>, noRun: boolean, walkOnly: boolean, gentle: boolean, impact: boolean }} impact: a part that
 *   carries the body hurts, so riding comes before walking
 */
export function limitsOf({ areas = [], pregnant = false, gentle = false, walkOnly = false, noRun = false } = {}) {
  const known = list(areas).filter((a) => PAIN_AREAS.includes(a));
  const impact = known.some((a) => IMPACT_AREAS.includes(a));
  return {
    out: new Set([...known.flatMap((a) => LOADS[a]), ...(impact || gentle ? IMPACT : []), ...(pregnant ? PREGNANT : []), ...(gentle ? HARD : [])]),
    noRun: noRun || gentle || impact, walkOnly, gentle, impact,
  };
}

/** The exercises a person's plan may use: their equipment, nothing left out; body weight and bands only under 18 and in a gentle plan. */
export function allowedExercises({ kinds = [], limits, minor = false }) {
  const own = new Set(['none', ...list(kinds).filter((k) => (!minor && !limits.gentle) || k === 'band' || k === 'miniband')]);
  return CATALOGUE.filter((x) => !limits.out.has(x.id) && [x.equip, ...x.equipAlt].some((k) => own.has(k)));
}

/** Whether a plan holds nothing that these limits leave out: no such exercise, and no run or ride where only walks are left. */
export function planSpares(plan, { library = null, limits }) {
  const own = (key, id) => list(library?.[key]).find((x) => x?.id === id) ?? null;
  const fine = (what) => {
    if (what.type === 'session') return list(own('combos', what.id)?.parts).every(fine);
    if (what.type === 'outdoor') {
      const sport = what.sport ?? outdoorWorkoutById(what.id, library)?.sport ?? 'walk';
      return sport === 'walk' || (!limits.walkOnly && !(sport === 'run' && limits.noRun));
    }
    if (limits.walkOnly) return false;
    const w = what.type === 'strength' ? own('workouts', what.id) ?? strengthWorkoutById(what.id) : null;
    return !w || w.blocks.every((b) => b.items.every((it) => !limits.out.has(it.ex)));
  };
  return plan.entries.every((e) => fine(e.what));
}

/** Of these, the ones whose chair, bench or door is there; a floor does where a mat is missing. @param {object[]} exercises @param {string[]|null} props */
export const withProps = (exercises, props) => exercises.filter((x) => x.props.every((p) => p === 'mat' || p === 'wall' || list(props).includes(p)));

// ---- which kind on which day ----------------------------------------------------------------------------------------

/** A week by main goal and number of days: S strength, C walking, running or riding, M stretching, mobility, yoga or Pilates. */
const MIX = Object.freeze({
  lose: ['C', 'SC', 'SCS', 'SCSC', 'SCSCC', 'SCSCCM', 'SCSCCMM'],
  muscle: ['S', 'SS', 'SSS', 'SSSC', 'SSSCM', 'SSSCCM', 'SSSCCMM'],
  gain: ['S', 'SS', 'SSS', 'SSSC', 'SSSCM', 'SSSCCM', 'SSSCCMM'],
  shape: ['S', 'SC', 'SCS', 'SCSC', 'SCSCM', 'SCSCCM', 'SCSCCMM'],
  restart: ['C', 'SC', 'CSC', 'CSCM', 'SCSCM', 'SCSCCM', 'SCSCCMM'],
  endurance: ['C', 'CC', 'CSC', 'CSCC', 'CSCSC', 'CSCSCC', 'CSCSCCM'],
  move: ['C', 'CC', 'CSC', 'CSCM', 'SCSCM', 'SCSCCM', 'SCSCCMM'],
  flex: ['M', 'MS', 'MSM', 'MSMC', 'MSMCM', 'MSMSCM', 'MSMSCMC'],
});

/** Two weekdays next to each other, Sunday and Monday too (the week comes again). */
const nextTo = (a, b) => Math.abs(a - b) === 1 || Math.abs(a - b) === 6;

/** The most strength days these days allow with a day between any two of them. @param {number[]} days Monday 0 */
function mostApart(days) {
  let best = 0;
  for (let mask = 0; mask < 2 ** days.length; mask += 1) {
    const set = days.filter((_, i) => mask & (2 ** i));
    if (set.length > best && set.every((a, i) => set.every((b, j) => j <= i || !nextTo(a, b)))) best = set.length;
  }
  return best;
}

/** How many of each a week gets: the goal's mix, then the other goals, what the rider likes, their age and their limits. */
function countsFor({ goals, n, likes, limits, apart, strengthOk, older, minor }) {
  const mix = (MIX[goals[0]] ?? MIX.shape)[n - 1];
  const c = { S: 0, C: 0, M: 0 };
  for (const k of mix) c[k] += 1;
  const move = (from, to, k = 1) => {
    const d = Math.max(0, Math.min(k, c[from]));
    c[from] -= d;
    c[to] += d;
  };
  for (const g of goals.slice(1)) {
    if ((g === 'muscle' || g === 'gain') && c.S < 3 && c.C > 1) move('C', 'S');
    if (g === 'shape' && c.S < 2 && c.C > 1) move('C', 'S');
    if ((g === 'endurance' || g === 'lose') && c.C < 2 && c.M > 0) move('M', 'C');
    if (['endurance', 'lose', 'move', 'shape'].includes(g) && c.C === 0 && c.S > 1) move('S', 'C');
    if (g === 'flex' && c.M === 0 && c.C > 1) move('C', 'M');
  }
  if (older && n >= 3 && c.S < 2 && c.C > 1) move('C', 'S');   // strength on two days or more (CDC, older adults)
  if (minor && c.C === 0 && c.S > 1) move('S', 'C');   // under 18 most of the moving is for the heart (WHO, CDC)
  if (likes.length) {
    const cardio = likes.some((x) => CARDIO.includes(x));
    const calm = likes.some((x) => CALM.includes(x));
    const keep = likes.includes('strength') || ['muscle', 'gain'].includes(goals[0]) ? 7 : n >= 3 ? 1 : 0;
    if (c.S > keep) move('S', cardio || !calm ? 'C' : 'M', c.S - keep);   // not their thing: one day of it, in a week of three or more
    if (!cardio && calm) move('C', 'M', n >= 3 ? c.C - 1 : c.C);
    if (!cardio && !calm && c.C > 1) move('C', 'S', c.C - 1);   // strength alone: as much of it as its rest days allow
    if (!calm && n < 6) move('M', 'C', c.M);
    if (calm && c.M === 0 && c.C > 1) move('C', 'M');
    if (cardio && c.C === 0 && c.S > 2) move('S', 'C');   // what they like has its day where two are left for strength
  }
  if (limits.gentle && c.S > 2) move('S', 'C', c.S - 2);
  if (c.S > apart) move('S', 'C', c.S - apart);
  if (!strengthOk) move('S', 'C', c.S);
  if (limits.walkOnly) {
    move('S', 'C', c.S);
    move('M', 'C', c.M);
  }
  return c;
}

/** Every different order of the counts, strength first. */
function orders({ S, C, M }) {
  if (S + C + M === 0) return [''];
  return [['S', S, C, M], ['C', C], ['M', M]].flatMap(([k]) => {
    const left = { S, C, M };
    if (!left[k]) return [];
    left[k] -= 1;
    return orders(left).map((rest) => k + rest);
  });
}

/** The order that keeps strength days apart, mixes the others, and does not start with the calm day. */
function arrange(days, counts, first) {
  const cost = (order) => {
    let sum = order[first] === 'M' ? 2 : 0;
    for (let i = 0; i < days.length; i += 1) {
      for (let j = i + 1; j < days.length; j += 1) {
        if (nextTo(days[i], days[j]) && order[i] === order[j]) sum += { S: 100, C: 3, M: 5 }[order[i]];
      }
    }
    return sum;
  };
  let best = null;
  for (const order of orders(counts)) {
    const sum = cost(order);
    if (best === null || sum < best.sum) best = { order, sum };
  }
  return best.order;
}

/**
 * The kind of workout of each chosen day.
 * @param {{ goals: string[], days: string[], likes?: string[], limits: ReturnType<typeof limitsOf>, level: 1|2|3,
 *   today: string, strengthOk?: boolean, older?: boolean, minor?: boolean }} o goals: the main one first; days: DAY_CODES; today: 'YYYY-MM-DD'
 * @returns {Record<string, string>} by day code, WEEK_KINDS
 */
export function weekKinds({ goals, days, likes = [], limits, level, today, strengthOk = true, older = false, minor = false }) {
  const codes = DAY_CODES.filter((d) => days.includes(d));
  if (!codes.length) return {};
  const nums = codes.map((d) => DAY_CODES.indexOf(d));
  const counts = countsFor({ goals: goals.length ? goals : ['shape'], n: codes.length, likes, limits, apart: mostApart(nums), strengthOk, older, minor });
  const start = weekdayOfKey(today) ?? 0;
  const first = nums.map((d) => (d - start + 7) % 7).reduce((best, d, i, all) => (d < all[best] ? i : best), 0);
  const order = arrange(nums, counts, first);

  const easyFirst = level === 1 || ['restart', 'move'].includes(goals[0]);
  let cardio = (limits.impact ? ['bike', 'ride', 'walk'] : easyFirst ? CARDIO : ['run', 'ride', 'bike', 'walk']).filter((k) => likes.includes(k) && !(k === 'run' && limits.noRun));
  if (!cardio.length || limits.walkOnly) cardio = ['walk'];
  let calm = CALM.filter((k) => likes.includes(k));
  if (!calm.length) calm = ['stretch'];
  const turn = { C: 0, M: 0 };
  const out = {};
  codes.forEach((d, i) => {
    if (order[i] === 'S') out[d] = 'strength';
    else {
      const from = order[i] === 'C' ? cardio : calm;
      out[d] = from[turn[order[i]] % from.length];
      turn[order[i]] += 1;
    }
  });
  return out;
}

// ---- the strength workouts ------------------------------------------------------------------------------------------

/** The moves of the two full-body workouts: each slot takes its first exercise that is allowed; [id, from this level on]. */
const SLOTS = Object.freeze({
  A: Object.freeze([
    [['goblet-squat', 1], ['banded-squat', 1], ['bodyweight-squat', 1], ['wall-sit', 1], ['calf-raise', 1]],
    [['dumbbell-floor-press', 1], ['push-up', 3], ['band-chest-press', 1, 'door'], ['incline-push-up', 1, 'bench'], ['knee-push-up', 1], ['bench-dip', 2, 'chair']],
    [['dumbbell-romanian-deadlift', 2], ['kettlebell-deadlift', 2], ['banded-glute-bridge', 1], ['glute-bridge', 1], ['donkey-kick', 1], ['side-lying-leg-lift', 1]],
    [['one-arm-dumbbell-row', 1, 'chair'], ['banded-row', 1, 'door'], ['band-pull-apart', 1], ['prone-y-raise', 1], ['bird-dog', 1]],
    [['plank', 2], ['dead-bug', 1], ['bird-dog', 1], ['side-plank', 2], ['banded-pallof-press', 1, 'door']],
  ]),
  B: Object.freeze([
    [['split-squat', 3], ['reverse-lunge', 2], ['lateral-lunge', 2], ['wall-sit', 1], ['bodyweight-squat', 1], ['calf-raise', 1]],
    [['standing-dumbbell-press', 1], ['band-overhead-press', 1], ['pike-push-up', 3], ['push-up', 3], ['bench-dip', 2, 'chair'], ['knee-push-up', 1], ['lateral-raise', 1]],
    [['single-leg-glute-bridge', 2], ['glute-bridge', 1], ['side-lying-leg-lift', 1], ['donkey-kick', 1], ['banded-lateral-walk', 1]],
    [['banded-lat-pulldown', 1, 'door'], ['bicep-curl', 1], ['band-bicep-curl', 1], ['superman', 1], ['prone-y-raise', 1], ['band-pull-apart', 1]],
    [['side-plank', 2], ['bird-dog', 1], ['dead-bug', 1], ['crunch', 1], ['banded-pallof-press', 1, 'door']],
  ]),
});
/** A little more where there is time for it. */
const EXTRAS = Object.freeze({
  heart: Object.freeze({ A: ['mountain-climber', 'jumping-jack'], B: ['jumping-jack', 'high-knees'] }),   // to lose weight or for endurance, from level 2
  strong: Object.freeze({ A: ['farmer-carry', 'dumbbell-overhead-tricep-extension', 'calf-raise', 'band-bicep-curl'],
    B: ['lateral-raise', 'calf-raise', 'band-bicep-curl', 'bicep-curl'] }),
});
/** One move after the other where there is time left and the rounds are as many as they should be: [id, from this level on]. */
const MORE = Object.freeze({
  A: Object.freeze([['calf-raise', 1], ['side-lying-leg-lift', 1], ['band-bicep-curl', 1], ['lateral-raise', 1], ['crunch', 1], ['superman', 1], ['donkey-kick', 1], ['side-plank', 2]]),
  B: Object.freeze([['calf-raise', 1], ['dumbbell-overhead-tricep-extension', 1], ['crunch', 1], ['band-pull-apart', 1], ['glute-bridge', 1], ['prone-y-raise', 1], ['donkey-kick', 1], ['plank', 2]]),
});
const WARM_UP = Object.freeze(['cat-cow-stretch', 'worlds-greatest-stretch', 'jumping-jack', 'standing-quad-stretch', 'upper-back-stretch', 'tree-pose']);
/** The longest strength workout, minutes: by level, for muscle, and a gentle one; and the most moves in its main part. */
const STRENGTH_MAX = Object.freeze({ 1: 30, 2: 40, 3: 45 });
const STRONG_MAX = 60;
const GENTLE_MAX = 20;
const MOVES_MAX = 8;
/**
 * The most rounds of a circuit, and sets of one exercise, by level — one set helps, two or three help more (CDC, What Counts
 * as Physical Activity for Adults) — and in a gentle plan, where a stretching, yoga or Pilates routine comes twice at most too.
 */
const ROUNDS_MAX = Object.freeze({ 1: 3, 2: 4, 3: 5 });
const GENTLE_ROUNDS = 2;
const CALM_ROUNDS = 3;
export const roundsMax = ({ level, gentle = false }) => (gentle ? GENTLE_ROUNDS : ROUNDS_MAX[level]);
/** A workout may take this much longer than asked. */
const OVER = 1.1;

/** The same workout with other rounds, or other sets in a "sets" block, in the blocks of `which`. */
const withRounds = (w, f, which = () => true) => ({ ...w, blocks: w.blocks.map((b) => (!which(b) ? b
  : b.format === 'sets' ? { ...b, items: b.items.map((it) => ({ ...it, sets: f(it.sets) })) } : { ...b, rounds: f(b.rounds) })) });
/** No more rounds or sets than that. @param {object} w @param {number} most roundsMax() */
export const capRounds = (w, most) => withRounds(w, (n) => Math.min(most, n));
const isMain = (b) => b.kind === 'main';
/** One round (or one set of each exercise) less in the main blocks: the first two weeks of someone who starts. */
export const oneRoundLess = (w) => withRounds(w, (n) => Math.max(1, n - 1), isMain);
const mostRounds = (w) => Math.max(...w.blocks.filter(isMain).flatMap((b) => (b.format === 'sets' ? b.items.map((it) => it.sets) : [b.rounds])));

function doseOf(x, { level, sets, restSec }) {
  const [low, high] = x.dose.range ?? [x.dose.reps ?? x.dose.sec, x.dose.reps ?? x.dose.sec];
  const n = level === 1 ? low : level === 3 ? high : x.dose[x.mode === 'time' ? 'sec' : 'reps'];
  const time = x.mode === 'time';
  return { ex: x.id, mode: x.mode, reps: time ? null : n, sec: time ? n : null, sets, restSec, perSide: x.perSide === true,
    load: x.load === 'band' ? { bandLevel: level === 1 ? 2 : 3 } : null };   // a weight is the rider's to choose, as for an AI's
}

/**
 * One full-body workout from the allowed exercises, near the minutes asked for: a short warm-up, four to eight moves, and
 * stretches at the end. Time left over goes into more moves, not into more rounds than the level should have; with none
 * left to add it is shorter. Null when too little is left to make one.
 * @param {'A'|'B'} which
 * @param {{ allowed: object[], props?: string[]|null, level: 1|2|3, minutes: number, goals: string[], limits: object, older?: boolean,
 *   id: string, name: string, note?: string, lang: string, defaults?: object, not?: string[] }} o props: what is at hand
 *   (null: not said); not: the other workout's exercises, taken only when nothing else is left
 * @returns {import('./strength.js').StrengthWorkout|null}
 */
export function strengthWorkout(which, { allowed, props = null, level, minutes, goals, limits, older = false, id, name, note = '', lang,
  defaults = {}, not = [] }) {
  const ok = new Map(allowed.map((x) => [x.id, x]));
  const fits = ([ex, from = 1, prop = null]) => ok.has(ex) && level >= from && (!prop || props?.includes(prop));
  const used = [];
  for (const slot of SLOTS[which]) {
    const can = slot.filter((s) => fits(s) && !used.includes(s[0])).map((s) => s[0]);
    const pick = can.find((ex) => !not.includes(ex)) ?? can[0];
    if (pick) used.push(pick);
  }
  if (used.length < 3) return null;
  const wants = goals.includes('muscle') || goals.includes('gain') ? 'strong'
    : goals.some((g) => g === 'lose' || g === 'endurance') && level > 1 && !limits.gentle ? 'heart' : null;
  const most = Math.min(minutes, limits.gentle ? GENTLE_MAX : wants === 'strong' && level > 1 ? STRONG_MAX : STRENGTH_MAX[level]);
  if (older && ok.has('tree-pose')) used.push('tree-pose');   // balance, once a workout (CDC, older adults)
  const extras = most >= 30 && wants ? EXTRAS[wants][which].filter((ex) => ok.has(ex) && !used.includes(ex)).slice(0, most >= 45 ? 2 : 1) : [];
  const strong = wants === 'strong' && level > 1 && most >= 20;
  const cap = roundsMax({ level, gentle: limits.gentle });
  const hold = (ex) => {
    const x = exerciseById(ex);
    const time = x.mode === 'time';
    return { ex, mode: x.mode, reps: time ? null : x.dose.reps, sec: time ? 30 : null, sets: 1, restSec: 10, perSide: x.perSide === true, load: null };
  };
  const build = (moves) => {
    const items = moves.map((ex) => doseOf(exerciseById(ex), { level, sets: strong ? 3 : 1, restSec: strong ? 60 : 15 }));
    const warm = WARM_UP.filter((ex) => ok.has(ex) && !moves.includes(ex) && (ex !== 'jumping-jack' || level > 1)).slice(0, most >= 20 ? 2 : 1);
    const ends = gatherStretches(moves.map((ex) => stretchesAfter(exerciseById(ex))), { max: most >= 40 ? 4 : most >= 20 ? 3 : 2,
      exclude: [...limits.out, ...warm] }).filter((ex) => ok.has(ex));
    const w = validateStrengthWorkout({ id, name, note, lang, source: 'custom', intensity: level === 1 || limits.gentle ? 'easy' : 'steady',
      blocks: [
        warm.length > 0 && { kind: 'warmup', format: 'circuit', rounds: 1, roundRestSec: 0, items: warm.map(hold) },
        { kind: 'main', format: strong ? 'sets' : 'circuit', rounds: strong ? 1 : 2, roundRestSec: strong ? 0 : 60, items },
        ends.length > 0 && { kind: 'cooldown', format: 'circuit', rounds: 1, roundRestSec: 0, items: ends.map(hold) },
      ].filter(Boolean), exercises: [] });
    return validateStrengthWorkout(capRounds(fitMinutes(w, most, { defaults }), cap));
  };
  const tooLong = (w) => estimateSec(w, { defaults }) > most * 60 * OVER;
  // the extras first, then the last moves go while it takes too long
  let moves = [...used, ...extras];
  let best = build(moves);
  while (moves.length > 4 && tooLong(best)) {
    moves = moves.slice(0, -1);
    best = build(moves);
  }
  // all the rounds there should be, and time left: more moves, those the other workout has not got first
  const more = MORE[which].filter((x) => fits(x) && !moves.includes(x[0])).map(([ex]) => ex);
  for (const ex of [...more.filter((x) => !not.includes(x)), ...more.filter((x) => not.includes(x))]) {
    const next = moves.length < MOVES_MAX && mostRounds(best) === cap ? build([...moves, ex]) : null;
    if (!next || mostRounds(next) < cap || tooLong(next)) break;
    moves.push(ex);
    best = next;
  }
  return best;
}

/**
 * A ready-made routine as it stands, or the rider's own copy of it: without what hurts, and as often as comes nearest to the
 * minutes asked for — three rounds at most, two in a gentle plan. Stretching when too little is left of it; null: nothing.
 */
function calmWorkout(kind, o) {
  const { limits, minutes, id, nameOf, lang, defaults = {} } = o;
  const ready = strengthWorkoutById({ stretch: 'st-stretch-ride', mobility: 'st-morning-mobility', yoga: 'st-yoga-flow', pilates: 'st-pilates-core' }[kind]);
  const [block] = ready.blocks;
  const items = block.items.filter((it) => !limits.out.has(it.ex));
  if (items.length < 4) return kind === 'stretch' ? null : calmWorkout('stretch', o);
  const made = (rounds) => (items.length === block.items.length && rounds === block.rounds ? ready
    : validateStrengthWorkout({ ...structuredClone(ready), id, name: nameOf(kind), note: '', lang, source: 'custom', blocks: [{ ...structuredClone(block), rounds, items: structuredClone(items) }] }));
  const sec = (w) => estimateSec(w, { defaults });
  let w = made(1);
  for (let n = 2; n <= (limits.gentle ? GENTLE_ROUNDS : CALM_ROUNDS) && sec(made(n)) <= minutes * 60 * OVER; n += 1) w = made(n);
  return { kind, w };
}

// ---- outside and on the bike ----------------------------------------------------------------------------------------

const times = (n, steps) => Array.from({ length: Math.max(1, n) }, () => steps).flat();
/** Steps [effort, minutes] with a warm-up and a cool-down around the main part. */
const around = (minutes, ends, main) => [[ends[0], ends[1]], ...main, [ends[0], Math.max(1, minutes - ends[1] - main.reduce((s, x) => s + x[1], 0))]];

/** A walk, a run or a ride of so many minutes: easier on its first day, with faster parts on the second where that fits. */
function outdoorSteps(kind, minutes, { level, limits, nth }) {
  const m = Math.max(10, minutes);
  const end = m >= 20 ? 5 : 2;
  const room = m - 2 * end;
  if (kind === 'walk') {
    if (limits.gentle) return { key: 'easyWalk', steps: [['easy', m]] };
    if (level > 1 && nth > 0 && room >= 10) return { key: 'briskWalk', steps: around(m, ['easy', end], times(Math.floor(room / 5), [['steady', 3], ['easy', 2]])) };
    return { key: 'walk', steps: around(m, ['easy', end], [['steady', room]]) };
  }
  if (kind === 'run') {
    if (level === 1 || room < 10) return { key: 'walkRun', steps: around(m, ['recover', end], times(Math.floor(room / 3), [['easy', 1], ['recover', 2]])) };
    if (nth > 0) return { key: 'fastRun', steps: around(m, ['easy', end], times(Math.floor(room / 3), [['fast', 1], ['recover', 2]])) };
    return { key: 'easyRun', steps: around(m, ['recover', end], [['easy', room]]) };
  }
  if (level > 1 && nth > 0 && room >= 16) return { key: 'fastRide', steps: around(m, ['easy', end], times(Math.floor(room / 8), [['fast', 5], ['recover', 3]])) };
  return { key: 'easyRide', steps: around(m, ['easy', end], [[level === 1 || limits.gentle ? 'easy' : 'steady', room]]) };
}

/** The exercise bike: a ride of that time, or from the second day on a ready-made bike workout of about that length. */
function bikeWhat(minutes, { level, limits, nth }) {
  const hard = level === 3 && !limits.gentle;
  const near = nth === 0 || level === 1 || limits.gentle ? null : LIBRARY.filter((w) => hard || w.intensity !== 'hard')
    .map((w) => ({ id: w.id, off: Math.abs(workoutSec(w) / 60 - minutes) })).filter((x) => x.off <= 5).sort((a, b) => a.off - b.off)[0];
  if (near) return { what: { type: 'bike', id: near.id }, sec: workoutSec(LIBRARY.find((w) => w.id === near.id)) };
  const sec = Math.max(300, Math.round(minutes / 5) * 300);
  return { what: { type: 'ride', sec }, sec };
}

// ---- the week -------------------------------------------------------------------------------------------------------

const sameBlocks = (a, b) => JSON.stringify(a.blocks) === JSON.stringify(b.blocks);
const sameSteps = (a, b) => a.sport === b.sport && JSON.stringify(a.steps) === JSON.stringify(b.steps);
/** The weeks a starting rider does one round less. */
export const EASY_WEEKS = 2;

/**
 * The training week: each day with its workout, the workouts to add to the rider's own, and the plan that holds them from
 * today on. A workout the rider already has as it stands is used again instead of copied.
 * @param {{ kinds: Record<string, string>, minutes: number, level: 1|2|3, goals: string[], limits: ReturnType<typeof limitsOf>,
 *   gear?: { kinds?: string[], props?: string[]|null }, minor?: boolean, older?: boolean, progress?: boolean, now: number, lang: string,
 *   planName: string, nameOf: (key: string, params?: object) => string, library?: object|null, defaults?: object,
 *   own?: { A?: object, B?: object }|null, minutesOf?: Record<string, number>|null }} o kinds: weekKinds() or the rider's own choice;
 *   progress: start with one round less; own: strength workouts an AI made, already checked (ai-week.js); minutesOf: its minutes by day
 * @returns {{ days: { day: string, kind: string, key: string|null, id: string|null, name: string|null, sec: number, what: object, workout: object|null }[],
 *   plan: object|null, workouts: object[], outdoor: object[], goalMinutes: number, rests: boolean, strengthDays: number, easyStart: boolean }}
 *   workout: the day's exercises, whether it is new, the app's own or one the rider has already; null outside and on the bike;
 *   workouts, outdoor: only the new ones; key: the copy key of a workout without a name of its own; goalMinutes: what the week
 *   counts for the weekly goal; rests: less than the workouts take, because a strength workout counts without its rests
 */
export function buildWeek({ kinds, minutes, level, goals, limits, gear = {}, minor = false, older = false, progress = false, now, lang,
  planName, nameOf, library = null, defaults = {}, own = null, minutesOf = null }) {
  const codes = DAY_CODES.filter((d) => WEEK_KINDS.includes(kinds[d]));
  const allowed = allowedExercises({ kinds: gear.kinds, limits, minor });
  const mine = list(library?.workouts);
  const mineOut = list(library?.outdoor);
  const taken = mine.map((w) => w.id);
  const takenOut = mineOut.map((w) => w.id);
  const workouts = [];
  const outdoor = [];
  const keepStrength = (w) => {
    const have = [...mine, ...workouts].find((x) => sameBlocks(x, w));
    if (have) return have;
    taken.push(w.id);
    workouts.push(w);
    return w;
  };
  const keepOutdoor = (w) => {
    const have = [...mineOut, ...outdoor].find((x) => sameSteps(x, w));
    if (have) return have;
    takenOut.push(w.id);
    outdoor.push(w);
    return w;
  };
  const props = gear.props ?? null;
  const base = { allowed, props, level, minutes, goals, limits, older, lang, defaults };
  let easyStart = false;
  const full = {};
  const strength = (nth) => {
    const which = nth % 2 ? 'B' : 'A';
    if (!full[which]) {
      let w = own?.[which] ?? own?.A ?? strengthWorkout(which, { ...base, id: newStrengthId(now, taken), name: nameOf(`full${which}`),
        not: which === 'B' && full.A ? full.A.blocks.filter((b) => b.kind === 'main').flatMap((b) => b.items.map((it) => it.ex)) : [] });
      if (!w) return null;
      if (progress && mostRounds(w) >= 3) {
        w = oneRoundLess(w);
        easyStart = true;
      }
      full[which] = keepStrength(w);
    }
    return full[which];
  };
  const nth = {};
  const days = codes.map((day) => {
    let kind = kinds[day];
    const min = minutesOf?.[day] ?? minutes;
    const n = nth[kind] ?? 0;
    nth[kind] = n + 1;
    if (kind === 'strength') {
      const w = strength(n);
      if (w) return { day, kind, key: null, id: w.id, name: w.name, sec: estimateSec(w, { defaults }), what: { type: 'strength', id: w.id }, workout: w, count: workoutTotals(w).workSec };
      kind = 'walk';   // too little is left for a strength workout
    }
    if (kind === 'bike') {
      const b = bikeWhat(min, { level, limits, nth: n });
      return { day, kind, key: b.what.type === 'bike' ? `wo.${b.what.id}.name` : null, id: b.what.id ?? null, name: null, sec: b.sec, what: b.what, workout: null, count: b.sec };
    }
    if (CALM.includes(kind)) {
      const calm = calmWorkout(kind, { limits, minutes: min, id: newStrengthId(now, taken), nameOf, lang, defaults });
      if (calm) {
        const kept = calm.w.source === 'library' ? calm.w : keepStrength(calm.w);
        return { day, kind: calm.kind, key: kept.source === 'library' ? `sw.${kept.id}.name` : null, id: kept.id, name: kept.name, sec: estimateSec(kept, { defaults }),
          what: { type: 'strength', id: kept.id }, workout: kept, count: workoutTotals(kept).workSec };
      }
      kind = 'walk';
    }
    const { key, steps } = outdoorSteps(kind, min, { level, limits, nth: n });
    const total = steps.reduce((s, x) => s + x[1], 0);
    const w = keepOutdoor(validateOutdoorWorkout({ id: newOutdoorId(takenOut, now), name: nameOf(key, { n: total }), sport: kind, source: 'custom',
      steps: steps.map(([effort, x]) => ({ effort, sec: x * 60 })) }));
    const { estSec } = outdoorWorkoutTotals(w);
    return { day, kind, key: null, id: w.id, name: w.name, sec: estSec, what: { type: 'outdoor', id: w.id }, workout: null, count: estSec };
  });

  // rounded down: who does the whole week reaches its goal
  const goalMinutes = Math.min(1200, Math.max(30, Math.floor(days.reduce((s, d) => s + d.count, 0) / 600) * 10));
  return { days: days.map(({ count, ...d }) => d), plan: layOut(days, { now, name: planName, plans: list(library?.plans), easyStart }),
    workouts, outdoor, goalMinutes, rests: days.some((d) => d.count < d.sec), strengthDays: days.filter((d) => d.kind === 'strength' && d.what.type === 'strength').length, easyStart };
}

/** The week as a plan from today on: one weekly entry per workout; after the easy weeks the strength ones get a round more. */
function layOut(days, { now, name, plans, easyStart }) {
  if (!days.length) return null;
  const start = dayKeyOf(now);
  const groups = new Map();
  for (const d of days) {
    const key = JSON.stringify(d.what);
    if (!groups.has(key)) groups.set(key, { what: d.what, days: [], grows: easyStart && d.kind === 'strength' });
    groups.get(key).days.push(d.day);
  }
  const plan = newPlan({ now, name, taken: plans.map((p) => p.id), names: plans.map((p) => p.name) });
  const weekly = (from, codes, end = {}) => validateRule({ start: from, freq: 'week', every: 1, days: codes, end: 'never', ...end });
  for (const g of groups.values()) {
    if (!g.grows) plan.entries.push({ what: g.what, rule: weekly(start, g.days) });
    else {
      plan.entries.push({ what: g.what, rule: weekly(start, g.days, { end: 'after', count: EASY_WEEKS * g.days.length }) });
      plan.entries.push({ what: g.what, rule: weekly(addDays(start, EASY_WEEKS * 7), g.days), more: 1 });
    }
  }
  plan.entries = plan.entries.map((e, i) => ({ id: `e${i + 1}`, ...e }));
  return validatePlan(plan);
}

/** The kinds this person's week may hold: what a day can be changed to, and what an AI may choose from. */
export const kindsFor = ({ limits, strengthOk = true }) => (limits.walkOnly ? ['walk']
  : WEEK_KINDS.filter((k) => !(k === 'run' && limits.noRun) && !(k === 'strength' && !strengthOk)));

/** Whether a first strength workout can be made at all for these limits and this equipment. */
export const strengthPossible = ({ limits, gear = {}, level, minor = false }) => strengthWorkout('A', { limits, level, goals: ['shape'], minutes: 30,
  allowed: allowedExercises({ kinds: gear.kinds, limits, minor }), props: gear.props ?? null, id: 'sw-try', name: 'x', lang: 'en' }) !== null;

// The calorie goal of a day and what it means in protein, carbs and fat (4.0, docs/health/food.md names every source):
// resting energy (Mifflin–St Jeor) × everyday life, the day's workouts on top, less or more for the weight goal — never
// faster than the weight page's safe pace, never under a floor. Under 18 there is no goal: the formula is made for adults
// and asks too little of a body that grows (ARCHITECTURE §10 D60). Nothing is worked out from a height nobody gave. Pure:
// `now` is given.

import { isDemo } from './activity.js';
import { dayKey } from './day.js';
import { isMinor } from './health-age.js';
import { ageOn, knownHeight } from './settings.js';
import { KCAL_PER_KG, energyEstimate, goalStatus, healthyRange, latestWeighIn } from './weight.js';

/** The lowest goal the app gives, kcal a day: women; men and when the sex is not given (docs/health/README.md §5). */
export const KCAL_FLOOR = Object.freeze({ female: 1200, other: 1500 });
/** The most a weight goal takes off a day (the guideline's 500–750 kcal), and the most it adds. */
export const GAP_MAX = Object.freeze({ lose: 750, gain: 500 });
/** Protein, g per kg a day: the default, and while losing weight. */
export const PROTEIN_PER_KG = Object.freeze({ normal: 1.4, losing: 1.6 });
const KCAL_PER_G = Object.freeze({ protein: 4, carbs: 4, fat: 9 });

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const to10 = (v) => Math.round(v / 10) * 10;

/** The lowest calorie goal for a rider. @param {object|null|undefined} profile */
export const kcalFloor = (profile) => (profile?.sex === 'female' ? KCAL_FLOOR.female : KCAL_FLOOR.other);

/** The calories of a day's workouts (every kind, demo rides left out). @param {object[]} records @param {string} day */
export function workoutKcalOn(records, day) {
  let kcal = 0;
  for (const r of Array.isArray(records) ? records : []) {
    if (!r || isDemo(r) || dayKey(r.startedAt) !== day) continue;
    const k = r.summary?.kcal;
    if (isNum(k) && k > 0) kcal += k;
  }
  return Math.round(kcal);
}

/**
 * What the weight goal takes off (negative) or adds, kcal a day, and why it is less than asked:
 * 'held' (faster than the safe pace or than GAP_MAX), 'under' (the goal is under a healthy weight), 'late' (its date has
 * passed), null. A goal that was passed — lighter than a weight to lose to, heavier than one to gain — is reached: it
 * never turns round. @param {object} settings @param {object|null} weights the weight log @param {number} now
 */
export function weightGap(settings, weights, now) {
  const st = goalStatus(settings?.goals?.weight, weights, now);
  if (!st || st.dir === 'reached') return { kcal: 0, dir: st?.dir ?? null, why: null };
  const asked = st.fromKg - st.kg;   // > 0: the goal was set to lose, < 0: to gain
  if ((asked > 0 && st.dir === 'gain') || (asked < 0 && st.dir === 'lose')) return { kcal: 0, dir: 'reached', why: null };
  if (st.late || st.perWeek === null) return { kcal: 0, dir: st.dir, why: 'late' };
  const low = healthyRange(knownHeight(settings.profile))?.minKg ?? null;
  if (st.dir === 'lose' && low !== null && st.kg < low) return { kcal: 0, dir: st.dir, why: 'under' };
  const safe = (Math.min(st.perWeek, st.safeKg) * KCAL_PER_KG) / 7;
  const kcal = Math.min(safe, GAP_MAX[st.dir]);
  return { kcal: to10(kcal) * (st.dir === 'lose' ? -1 : 1), dir: st.dir, why: st.kcalPerDay > kcal + 1 ? 'held' : null };
}

/**
 * The calorie goal of a day.
 * kind: 'own' (the rider's number), 'worked' (worked out) or 'none' (kcal null: `missing` says what the rider has not
 * told yet — 'born', 'height' —, or `minor`, or 4.9 `off`: the rider wants none).
 * @param {{ settings: object, weights?: object|null, records?: object[], now: number, day?: string }} o
 * @returns {{ kind: 'own'|'worked'|'none', kcal: number|null, base: number|null, rest: number|null, everyday: number|null,
 *   workouts: number, gap: { kcal: number, dir: string|null, why: string|null }, floor: number, floored: boolean,
 *   kg: number|null, minor: boolean, losing: boolean, off: boolean, missing: ('born'|'height')[] }} base: the goal without the day's
 *   workouts
 */
export function dayGoal({ settings, weights = null, records = [], now, day = dayKey(now) }) {
  const food = settings?.health?.food ?? {};
  const profile = settings?.profile ?? {};
  const minor = isMinor(settings, now);
  const floor = kcalFloor(profile);
  const kg = latestWeighIn(weights)?.kg ?? (isNum(profile.weightKg) ? profile.weightKg : null);
  const est = energyEstimate({ profile, kg, now });
  const rest = est ? Math.round(est.bmr) : null;
  const everyday = est ? Math.round(est.everyday) : null;
  const gap = food.weightGoal === false ? { kcal: 0, dir: null, why: null } : weightGap(settings, weights, now);
  const out = { kind: 'none', kcal: null, base: null, rest, everyday, workouts: 0, gap, floor, floored: false, kg, minor,
    losing: gap.dir === 'lose' && gap.kcal < 0, off: food.goalOff === true && !minor,
    missing: [ageOn(profile, now) === null && 'born', knownHeight(profile) === null && 'height'].filter(Boolean) };
  if (minor) return { ...out, rest: null, everyday: null, gap: { kcal: 0, dir: null, why: null }, losing: false };
  if (out.off) return { ...out, missing: [] };
  if (isNum(food.goalKcal)) {
    const kcal = Math.max(floor, food.goalKcal);
    return { ...out, kind: 'own', kcal, base: kcal, floored: kcal > food.goalKcal };
  }
  if (everyday === null) return out;
  const workouts = food.addWorkouts === false ? 0 : workoutKcalOn(records, day);
  const wanted = to10(everyday + gap.kcal);
  const base = Math.max(floor, wanted);
  return { ...out, kind: 'worked', kcal: to10(base + workouts), base, workouts, floored: base > wanted };
}

/** Protein per kg as used: the rider's own, else the default for them. @param {object} food settings.health.food @param {object} goal */
export const proteinPerKg = (food, goal) => food?.proteinPerKg
  ?? (goal.losing ? PROTEIN_PER_KG.losing : PROTEIN_PER_KG.normal);

/**
 * The day's protein, carbs and fat in grams for a calorie goal: protein by body weight (a weight above BMI 30 counts as
 * that of BMI 30, and at most 35 % of the energy), fat as a share of the energy, carbs the rest. Null without a goal or a
 * weight. @param {{ goal: ReturnType<typeof dayGoal>, settings: object }} o
 * @returns {{ protein: number, carbs: number, fat: number, perKg: number, fatPct: number }|null}
 */
export function macroTargets({ goal, settings }) {
  if (!isNum(goal?.kcal) || !isNum(goal.kg)) return null;
  const food = settings?.health?.food ?? {};
  const m = (knownHeight(settings?.profile) ?? 0) / 100;
  const kg = m > 0 ? Math.min(goal.kg, 30 * m * m) : goal.kg;
  const perKg = proteinPerKg(food, goal);
  const fatPct = food.fatPct ?? 30;
  const protein = Math.min(perKg * kg, (0.35 * goal.kcal) / KCAL_PER_G.protein);
  const fat = (goal.kcal * fatPct) / 100 / KCAL_PER_G.fat;
  const carbs = Math.max(0, (goal.kcal - protein * KCAL_PER_G.protein - fat * KCAL_PER_G.fat) / KCAL_PER_G.carbs);
  return { protein: Math.round(protein), carbs: Math.round(carbs), fat: Math.round(fat), perKg, fatPct };
}

// A calorie number from the log (4.21.0, docs/health/food.md decision 9a): what a person ate on the days they logged and
// how their weight moved in the same 4 weeks say what the body really used a day; the formula (js/core/food-goal.js) only
// estimates it. The calorie goal sheet offers that number, and it becomes the person's own number only by their tap.
//
// It is a number about how much somebody eats, so every doubt ends in no answer at all: adults only, never when the setup
// noted a condition, never with the goal switched off, never under a healthy weight, only from 20 days of food and 8 days
// with a weigh-in over 3 weeks, never more than 15 % from the formula's own number, never under the floor, and silent when
// the log and the formula are too far apart to believe the log. Pure: `now` is given, nothing given is changed.

import { dayKey, keyStart, shiftDay } from './day.js';
import { foodDays } from './food.js';
import { dayGoal, workoutKcalOn } from './food-goal.js';
import { knownHeight } from './settings.js';
import { KCAL_PER_KG, healthyRange, weighIns, weightPace } from './weight.js';

/**
 * The numbers of the rule: the days looked at (the 28 before today), the days of food it takes at least, from which
 * share of the middle day a day counts as logged to its end, the days with a weigh-in and the days they must span, how
 * far from the formula's number the answer may lie (the band), from where the log is not believed at all (far), what the
 * answer is rounded to, and how far from the goal in use it must be to be worth a word.
 */
export const LOG_GOAL = Object.freeze({ days: 28, foodDays: 20, half: 0.5, weighDays: 8, spanDays: 21,
  band: 0.15, far: 0.30, step: 50, apart: 100 });
/** The most a number of one's own can be (js/core/food-settings.js). */
const KCAL_MAX = 6000;

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;
/** The middle value; of an even count, the mean of the two middle ones. */
function median(list) {
  const s = [...list].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * The calorie number the log suggests for a day, workouts in it, or null: no number to give.
 * `held`: the log asked for less ('less') or more ('more') than the answer, which stays in the band or at a limit.
 * @param {{ settings: object, weights?: unknown, entries?: object[], records?: object[], now: number }} o the settings,
 *   the weight log, the food log's entries, every activity record, and the moment
 * @returns {null | { kcal: number, held: null|'less'|'more', need: number, food: { kcal: number, days: number },
 *   weigh: { days: number, span: number }, perWeek: number, formula: number, inUse: number, floor: number }}
 */
export function logGoal({ settings, weights, entries, records = [], now }) {
  if (!isNum(now)) return null;
  const food = settings?.health?.food ?? {};

  // 1. as the person has it: an adult, a goal that is not switched off, no condition noted by the setup
  const goal = dayGoal({ settings, weights, records: [], now });
  if (goal.minor || goal.off || settings?.health?.setup?.gentle === true) return null;

  // 2. the formula's own answer, whatever is chosen in the sheet: it needs an age, a height and a weight
  const worked = dayGoal({ settings: { ...settings, health: { ...settings?.health, food: { ...food, goalKcal: null, goalOff: false } } },
    weights, records: [], now });
  if (worked.kind !== 'worked') return null;
  const { base, floor, kg } = worked;
  const gap = worked.gap.kcal;

  // 3. under a healthy weight: no number from the app
  const low = healthyRange(knownHeight(settings?.profile))?.minKg;
  if (!isNum(kg) || !isNum(low) || kg < low) return null;

  // 4. the food of the 28 days before today (today is not over); a day far under the others was not logged to its end
  const today = dayKey(now);
  const days = Array.from({ length: LOG_GOAL.days }, (_, i) => shiftDay(today, i - LOG_GOAL.days));
  const eaten = foodDays(entries, days).filter((d) => d.sum).map((d) => d.sum.kcal);
  if (!eaten.length) return null;
  const mid = median(eaten);
  const whole = eaten.filter((kcal) => kcal >= LOG_GOAL.half * mid);
  if (whole.length < LOG_GOAL.foodDays) return null;
  const intake = mean(whole);

  // 5. the weigh-ins of the same days and of today up to now, one a day: the first of that day
  const from = keyStart(days[0]);
  const seen = new Set();
  const first = weighIns(weights).filter((e) => e.at >= from && e.at <= now).sort((a, b) => a.at - b.at).filter((e) => {
    const day = dayKey(e.at);
    return seen.has(day) ? false : !!seen.add(day);
  });
  const pace = weightPace({ entries: first });
  if (!pace || pace.n < LOG_GOAL.weighDays || pace.days < LOG_GOAL.spanDays) return null;

  // 6. what the body used a day: what was eaten, less what went into the weight (the workouts are in it)
  const need = intake - pace.perDay * KCAL_PER_KG;
  // 7. an average day's workouts of the same days
  const avgW = days.reduce((sum, day) => sum + workoutKcalOn(records, day), 0) / LOG_GOAL.days;
  // 8. the formula's day, and the day the log asks for: the weight goal as the formula takes it (switch, safe pace, caps)
  const formula = base + avgW;
  const wanted = need + gap;
  if (!isNum(formula) || !isNum(wanted)) return null;

  // 9. too far to believe: a log that misses half of the food, a weight moved by water
  if (wanted < formula * (1 - LOG_GOAL.far) || wanted > formula * (1 + LOG_GOAL.far)) return null;

  // 10. the band around the formula's day
  const lo = formula * (1 - LOG_GOAL.band);
  const hi = formula * (1 + LOG_GOAL.band);
  let held = wanted < lo ? 'less' : wanted > hi ? 'more' : null;
  const x = Math.min(hi, Math.max(lo, wanted));

  // 11. rounded to 50, never out of the band
  const { step } = LOG_GOAL;
  let kcal = Math.round(x / step) * step;
  if (kcal < lo) kcal = Math.ceil(lo / step) * step;
  if (kcal > hi) kcal = Math.floor(hi / step) * step;

  // 12. never under the floor, never over what a number of one's own can be
  if (kcal < floor) {
    kcal = floor;
    held = 'less';
  }
  if (kcal > KCAL_MAX) {
    kcal = KCAL_MAX;
    held = 'more';
  }

  // 13. already there: the goal in use is this number, near enough
  const inUse = goal.kind === 'own' ? goal.kcal : base + (food.addWorkouts === false ? 0 : avgW);
  if (Math.abs(kcal - inUse) < LOG_GOAL.apart) return null;

  // 14. the answer, with what it was made of
  return { kcal, held, need: Math.round(need), food: { kcal: Math.round(intake), days: whole.length },
    weigh: { days: pace.n, span: pace.days }, perWeek: pace.perWeek, formula: Math.round(formula), inUse: Math.round(inUse), floor };
}

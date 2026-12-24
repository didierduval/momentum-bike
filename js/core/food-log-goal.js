// A calorie number from the log (4.21.0, docs/health/food.md decision 9a): what a person ate on the days they logged and
// how their weight moved in the same 4 weeks say what the body really used a day; the formula (js/core/food-goal.js) only
// estimates it. The calorie goal sheet offers that number, and it becomes the person's own number only by their tap.
//
// It is a number about how much somebody eats, so every doubt ends in no answer at all: adults only, never when the setup
// noted a condition, never with the goal switched off, never under a healthy weight, only from 20 days of food and 8 days
// with a weigh-in over 3 weeks, never against one of the two ways to read the days with little food, never when the 4
// weeks that ended two weeks earlier said something else, never more than 15 % from the formula's own number, never
// under the floor with an average day's workouts on top, and silent when the log and the formula are too far apart to
// believe the log. Pure: `now` is given, nothing given is changed.
//
// 4.23.0 (decision 9b): logStatus() says what the sheet may tell from the first day, and counts with the rule's own
// reader, so that the counts and the rule can never differ. logGoal() answers exactly as it did.

import { DAY_MS, dayKey, keyStart, shiftDay } from './day.js';
import { foodDays } from './food.js';
import { dayGoal, workoutKcalOn } from './food-goal.js';
import { knownHeight } from './settings.js';
import { KCAL_PER_KG, healthyRange, weighIns, weightPace } from './weight.js';

/**
 * The numbers of the rule: the days looked at (the 28 before today), the days of food it takes at least, from which
 * share of the middle day a day counts as logged to its end, the days with a weigh-in and the days they must span, how
 * far from the formula's number the answer may lie (the band), from where the log is not believed at all (far), what the
 * answer is rounded to, how far from the goal in use it must be to be worth a word (apart), how many days earlier the
 * same sum is made once more (back), and how far from the goal in use that earlier sum must lie, on the same side
 * (backApart).
 */
export const LOG_GOAL = Object.freeze({ days: 28, foodDays: 20, half: 0.5, weighDays: 8, spanDays: 21,
  band: 0.15, far: 0.30, step: 50, apart: 200, back: 14, backApart: 100 });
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
 * What the 28 days before the day `end` hold (steps 4 and 5), whether or not it is enough. 4.23.0: the same reading
 * for the rule and for the counts that the goal sheet shows, so that the two can never differ.
 * @returns {{ days: string[], eaten: number[], whole: number[], first: object[], pace: ReturnType<typeof weightPace> }}
 */
function read({ weights, entries }, end) {
  // 4. the food: every day with food, and the days logged to their end
  const days = Array.from({ length: LOG_GOAL.days }, (_, i) => shiftDay(end, i - LOG_GOAL.days));
  const eaten = foodDays(entries, days).filter((d) => d.sum).map((d) => d.sum.kcal);
  const mid = eaten.length ? median(eaten) : 0;
  const whole = eaten.filter((kcal) => kcal >= LOG_GOAL.half * mid);

  // 5. the weigh-ins of the same days, one a day: the first of that day
  const from = keyStart(days[0]);
  const to = keyStart(end);
  const seen = new Set();
  const first = weighIns(weights).filter((e) => e.at >= from && e.at < to).sort((a, b) => a.at - b.at).filter((e) => {
    const day = dayKey(e.at);
    return seen.has(day) ? false : !!seen.add(day);
  });
  return { days, eaten, whole, first, pace: weightPace({ entries: first }) };
}

/** Whether that is enough for the rule: 20 days of food, 8 days with a weigh-in, 21 days from the first to the last. */
const enough = ({ whole, pace }) => whole.length >= LOG_GOAL.foodDays && !!pace && pace.n >= LOG_GOAL.weighDays && pace.days >= LOG_GOAL.spanDays;

/**
 * What the 28 days before the day `end` say (steps 4 to 6), or null when they say too little. `end` itself is not in
 * it: neither its food nor its weigh-ins.
 * @param {{ weights?: unknown, entries?: object[], records?: object[] }} log
 * @param {string} end a day key
 * @returns {null | { whole: { kcal: number, days: number }, all: { kcal: number, days: number },
 *   pace: NonNullable<ReturnType<typeof weightPace>>, went: number, workouts: number }}
 */
function monthBefore(log, end) {
  const got = read(log, end);
  if (!enough(got)) return null;
  const { days, eaten, whole, pace } = got;
  const { records } = log;

  // 6. what went into the weight a day, and an average day's workouts of the same days
  const workouts = days.reduce((sum, day) => sum + workoutKcalOn(records, day), 0) / LOG_GOAL.days;
  return { whole: { kcal: mean(whole), days: whole.length }, all: { kcal: mean(eaten), days: eaten.length },
    pace, went: pace.perDay * KCAL_PER_KG, workouts };
}

/**
 * Steps 1 to 3: the person as the rule takes them, or null: nobody to give a number, a count or a word to.
 * @returns {null | { food: object, goal: ReturnType<typeof dayGoal>, base: number, floor: number, gap: number }}
 */
function asked({ settings, weights, now }) {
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
  return { food, goal, base, floor, gap };
}

/**
 * The calorie number the log suggests for a day, workouts in it, or null: no number to give.
 * `held`: null when the number is what the log asks for, to the 50; 'less' or 'more' when the log asks for less or for
 * more than the number, which then is the furthest the rule goes: a step down ('less') or up ('more') from the goal in use.
 * @param {{ settings: object, weights?: unknown, entries?: object[], records?: object[], now: number }} o the settings,
 *   the weight log, the food log's entries, every activity record, and the moment
 * @returns {null | { kcal: number, held: null|'less'|'more', need: number, food: { kcal: number, days: number },
 *   weigh: { days: number, span: number }, perWeek: number, formula: number, inUse: number, floor: number }}
 */
export function logGoal({ settings, weights, entries, records = [], now }) {
  // 1 to 3. who is spoken to at all
  const who = asked({ settings, weights, now });
  if (!who) return null;
  const { food, goal, base, floor, gap } = who;

  // 4 to 6. the 28 days before today (today is not over)
  const today = dayKey(now);
  const log = { weights, entries, records };
  const month = monthBefore(log, today);
  if (!month) return null;

  // 7. the formula's day and the day in use, both with an average day's workouts
  const formula = base + month.workouts;
  const inUse = goal.kind === 'own' ? goal.kcal : base + (food.addWorkouts === false ? 0 : month.workouts);
  if (!isNum(formula) || !isNum(inUse)) return null;

  // 8. the day the log asks for: what was eaten, less what went into the weight, with the weight goal as the formula takes
  //    it. A day far under the others was not logged to its end, or little was eaten: nobody can tell, so there are two
  //    answers, and the one that asks for the smaller change counts. With the goal in use between them: nothing to say.
  const asks = (m, part) => m[part].kcal - m.went + gap;
  const down = inUse > asks(month, 'whole');
  const up = inUse < asks(month, 'all');
  if (!down && !up) return null;
  const part = down ? 'whole' : 'all';
  const wanted = asks(month, part);
  if (!isNum(wanted)) return null;

  // 9. the 28 days that ended two weeks earlier, when they say enough: they must have asked for the same side, with
  //    today's workouts. A new scale, a weigh-in at another time of day, water that comes and goes do not last that long.
  const earlier = monthBefore(log, shiftDay(today, -LOG_GOAL.back));
  if (earlier) {
    const then = asks(earlier, part) - earlier.workouts + month.workouts;
    if (down ? !(then <= inUse - LOG_GOAL.backApart) : !(then >= inUse + LOG_GOAL.backApart)) return null;
  }

  // 10. too far to believe: a log that misses half of the food, a weight moved by water
  if (wanted < formula * (1 - LOG_GOAL.far) || wanted > formula * (1 + LOG_GOAL.far)) return null;

  // 11. the band around the formula's day
  const lo = formula * (1 - LOG_GOAL.band);
  const hi = formula * (1 + LOG_GOAL.band);
  const x = Math.min(hi, Math.max(lo, wanted));

  // 12. rounded to 50, never out of the band
  const { step } = LOG_GOAL;
  let kcal = Math.round(x / step) * step;
  if (kcal < lo) kcal = Math.ceil(lo / step) * step;
  if (kcal > hi) kcal = Math.floor(hi / step) * step;

  // 13. never under the floor with an average day's workouts on top (the formula holds its day there too), never over
  //     what a number of one's own can be
  kcal = Math.min(KCAL_MAX, Math.max(kcal, Math.ceil((floor + month.workouts) / step) * step));

  // 14. the words: "about" when the number is what the log asks for, to the 50; else the log asks for less or for more
  //     than the rule gives, and the number is a step from the goal in use towards it, never away from it
  const held = Math.abs(wanted - kcal) < step ? null : wanted < kcal ? 'less' : 'more';
  if ((held === 'less' && kcal >= inUse) || (held === 'more' && kcal <= inUse)) return null;

  // 15. already there: the goal in use is this number, near enough
  if (Math.abs(kcal - inUse) < LOG_GOAL.apart) return null;

  // 16. the answer, with what it was made of
  return { kcal, held, need: Math.round(wanted - gap), food: { kcal: Math.round(month[part].kcal), days: month[part].days },
    weigh: { days: month.pace.n, span: month.pace.days }, perWeek: month.pace.perWeek, formula: Math.round(formula),
    inUse: Math.round(inUse), floor };
}

/**
 * Whether the log can ever answer this person: steps 1 to 3 of the rule, and nothing of the food log (4.23.0, decision
 * 9b). The Food page asks it for its one line about the 4 weeks.
 * @param {{ settings: object, weights?: unknown, now: number }} o
 * @returns {boolean}
 */
export const logAsked = ({ settings, weights, now }) => asked({ settings, weights, now }) !== null;

/**
 * What the calorie goal sheet says about the log from the first day (4.23.0, decision 9b). Null: nobody to speak to
 * (steps 1 to 3 of the rule), or the 4 weeks hold enough and the rides and workouts are not known (`records` is not a
 * list): then nothing can be said.
 *   'count'  the 28 days before today hold too little: the rule's own counts, as they are
 *   'offer'  logGoal()'s answer, and only then
 *   'fits'   no offer, and the goal in use is less than LOG_GOAL.apart from what the log asks for in both of its
 *            readings (step 8), both of which the rule believes (step 10). With the goal between two readings that lie
 *            further apart, nobody can tell: 'none'
 *   'none'   the 4 weeks hold enough and there is nothing to say about the goal
 * @param {{ settings: object, weights?: unknown, entries?: object[], records?: object[]|null, now: number }} o
 * @returns {null | { kind: 'count', own: boolean, food: { days: number, short: number }, weigh: { days: number, span: number } }
 *   | { kind: 'offer', own: boolean, goal: NonNullable<ReturnType<typeof logGoal>> }
 *   | { kind: 'fits', own: boolean, food: { days: number }, weigh: { days: number } } | { kind: 'none', own: boolean }}
 */
export function logStatus({ settings, weights, entries, records, now }) {
  const who = asked({ settings, weights, now });
  if (!who) return null;
  const own = who.goal.kind === 'own';
  const today = dayKey(now);
  const got = read({ weights, entries }, today);
  if (!enough(got)) {
    // the rule's own numbers where it has them (weightPace()), else what there is
    const { first, pace } = got;
    const span = first.length > 1 ? Math.round((first[first.length - 1].at - first[0].at) / DAY_MS) : 0;
    return { kind: 'count', own, food: { days: got.whole.length, short: got.eaten.length - got.whole.length },
      weigh: { days: pace ? pace.n : first.length, span: pace ? pace.days : span } };
  }
  if (!Array.isArray(records)) return null;
  const log = { settings, weights, entries, records, now };
  const goal = logGoal(log);
  if (goal) return { kind: 'offer', own, goal };
  const month = monthBefore(log, today);
  const formula = who.base + month.workouts;
  const inUse = own ? who.goal.kcal : who.base + (who.food.addWorkouts === false ? 0 : month.workouts);
  const low = month.all.kcal - month.went + who.gap;
  const high = month.whole.kcal - month.went + who.gap;
  const believed = low >= formula * (1 - LOG_GOAL.far) && high <= formula * (1 + LOG_GOAL.far);
  const near = Math.abs(inUse - low) < LOG_GOAL.apart && Math.abs(inUse - high) < LOG_GOAL.apart;
  if (believed && near) return { kind: 'fits', own, food: { days: month.whole.days }, weigh: { days: month.pace.n } };
  return { kind: 'none', own };
}

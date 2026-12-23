// Food, looking back (4.21.0, ARCHITECTURE §10 D86, docs/health/food.md decisions 26 and 26a): what the last row of the
// Food page's card "Last 7 days" says. Two facts about the same 4 weeks and no advice: the average kcal of the days with
// food, and beside it the weight's pace, the very number the weight page shows, but only for an adult with a calorie goal
// and only while the weigh-ins span two weeks and are a week old at most. Pure: `now` is given, nothing given is changed.

import { DAY_MS, dayKey } from './day.js';
import { averageKcal } from './food.js';
import { isMinor } from './health-age.js';
import { weightPace } from './weight.js';

/**
 * The window in days (the 28 local days before today: today is not over yet), the least days between the first and the
 * last weigh-in of a pace, and how many days old its latest weigh-in may be.
 */
export const BACK = Object.freeze({ days: 28, paceSpanDays: 14, paceFreshDays: 7 });

/**
 * The card's two facts.
 * `average`: the days with food among the BACK.days before today, { kcal, days }, or null when none has any.
 * `pace`: weightPace() of the weight log, or null unless there is an average, the profile is an adult's (under 18 the
 * card never puts weight beside food), the calorie goal is not switched off (who wants no goal, and whom the setup gave
 * none, gets the average alone), the pace spans at least BACK.paceSpanDays days (one of fewer days is too unsure to
 * stand beside food) and its latest weigh-in is at most BACK.paceFreshDays days old (so both facts are about the same
 * weeks).
 * @param {{ entries: object[], weights: unknown, settings: object|null|undefined, now: number }} input
 * @returns {{ average: { kcal: number, days: number }|null, pace: ReturnType<typeof weightPace> }}
 */
export function lookBack({ entries, weights, settings, now }) {
  const average = averageKcal(entries, dayKey(now), BACK.days);
  if (!average || isMinor(settings, now) || settings?.health?.food?.goalOff === true) return { average, pace: null };
  const pace = weightPace(weights);
  const shown = pace !== null && pace.days >= BACK.paceSpanDays && now - pace.at <= BACK.paceFreshDays * DAY_MS;
  return { average, pace: shown ? pace : null };
}

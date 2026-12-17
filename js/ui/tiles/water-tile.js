// Water on the Today page (4.0): what was drunk today against the goal; + adds the rider's usual glass, with Undo.

import { t } from '../strings.js';
import { dayKey, ofDay } from '../../core/day.js';
import { goalReached, totalMl, waterGoal, workoutSecByDay } from '../../core/water.js';
import { fluidNum, fluidText, fluidUnit, glassMl, logDrink } from '../water-words.js';

/** The workouts per day, worked out once per list of records (the tile updates every half minute). */
let last = { records: null, days: new Map() };
const secOf = (records, day) => {
  if (last.records !== records) last = { records, days: workoutSecByDay(records) };
  return last.days.get(day) ?? 0;
};

/** @type {import('../tile.js').TileSpec} */
export default {
  id: 'water', group: 'eat', icon: 'drop', title: 'today.feat.water', href: '#/water', events: ['water', 'settings'],
  guardMs: 300,   // 4.17.0: several glasses in a row all count
  data(ctx, { now, records }) {
    const { units } = ctx.settings;
    const day = dayKey(now);
    const ml = totalMl(ofDay(ctx.health.water.entries(), day));
    const goal = waterGoal(ctx.settings, { now, sec: secOf(records, day) });
    const glass = glassMl(ctx.settings);
    return { value: fluidNum(ml, units), unit: fluidUnit(units), sub: t('today.of', { goal: fluidText(goal, units) }),
      share: ml / goal, done: goalReached(ml, goal),
      action: { icon: 'plus', label: t('water.quick.say', { amount: fluidText(glass, units) }),
        run: () => logDrink(ctx, { ml: glass }) } };
  },
};

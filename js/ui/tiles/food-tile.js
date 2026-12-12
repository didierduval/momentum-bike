// Food on the Today page (4.0): the calories of the day and what is left of the goal; + opens the add sheet.

import { t } from '../strings.js';
import { fmtInt } from '../../core/format.js';
import { dayKey, ofDay } from '../../core/day.js';
import { sumFood } from '../../core/food.js';
import { dayGoal } from '../../core/food-goal.js';

/** @type {import('../tile.js').TileSpec} */
export default {
  id: 'food', group: 'eat', icon: 'food', title: 'today.feat.food', href: '#/food', events: ['food', 'settings', 'weights'],
  data(ctx, { now, records }) {
    const { kcal } = sumFood(ofDay(ctx.health.food.entries(), dayKey(now)));
    const goal = dayGoal({ settings: ctx.settings, weights: ctx.weights?.get?.(), records, now }).kcal;
    const left = goal === null ? null : goal - kcal;
    const sub = left === null ? t('today.food.sub')
      : left >= 0 ? t('food.tile.left', { n: fmtInt(left), goal: fmtInt(goal) }) : t('food.tile.over', { n: fmtInt(-left), goal: fmtInt(goal) });
    return { value: fmtInt(kcal), unit: t('unit.kcal'), sub, share: goal ? kcal / goal : null,
      action: { icon: 'plus', label: t('today.food.add'), run: () => ctx.router.go('#/food?add=1') } };
  },
};

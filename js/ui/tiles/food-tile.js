// Food on the Today page (4.0): the calories of the day; + opens the add sheet.

import { t } from '../strings.js';
import { fmtInt } from '../../core/format.js';
import { dayKey, ofDay } from '../../core/day.js';
import { sumFood } from '../../core/food.js';

/** @type {import('../tile.js').TileSpec} */
export default {
  id: 'food', group: 'eat', icon: 'food', title: 'today.feat.food', href: '#/food', events: ['food', 'settings'],
  data(ctx, { now }) {
    const { kcal } = sumFood(ofDay(ctx.health.food.entries(), dayKey(now)));
    const goal = ctx.settings.health.food.goalKcal;
    return { value: fmtInt(kcal), unit: t('unit.kcal'),
      sub: goal ? t('today.of', { goal: `${fmtInt(goal)} ${t('unit.kcal')}` }) : t('today.food.sub'),
      share: goal ? kcal / goal : null,
      action: { icon: 'plus', label: t('today.food.add'), run: () => ctx.router.go('#/food?add=1') } };
  },
};

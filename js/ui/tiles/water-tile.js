// Water on the Today page (4.0): what was drunk today against the goal; + adds the rider's usual glass.

import { t } from '../strings.js';
import { fmtInt } from '../../core/format.js';
import { dayKey, ofDay } from '../../core/day.js';
import { totalMl, waterGoal } from '../../core/water.js';

/** @type {import('../tile.js').TileSpec} */
export default {
  id: 'water', group: 'eat', icon: 'drop', title: 'today.feat.water', href: '#/water', events: ['water', 'settings'],
  data(ctx, { now }) {
    const ml = totalMl(ofDay(ctx.health.water.entries(), dayKey(now)));
    const goal = waterGoal(ctx.settings);
    const glass = ctx.settings.health.water.glassMl;
    return { value: fmtInt(ml), unit: t('unit.ml'), sub: t('today.of', { goal: `${fmtInt(goal)} ${t('unit.ml')}` }),
      share: ml / goal, done: ml >= goal,
      action: { icon: 'plus', label: t('today.water.add', { ml: fmtInt(glass) }), run: async () => {
        const e = await ctx.health.water.put({ ml: glass, drink: 'water' });
        ctx.ui.toast(t('today.water.added', { ml: fmtInt(glass) }), { icon: 'drop',
          action: { label: t('common.undo'), onClick: () => ctx.health.water.remove(e.id) } });
      } } };
  },
};

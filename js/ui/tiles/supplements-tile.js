// Vitamins and supplements on the Today page (4.0): how many of today's are taken; the button takes the next one.

import { t } from '../strings.js';
import { dayKey } from '../../core/day.js';
import { dosesOn } from '../../core/supplements.js';

/** @type {import('../tile.js').TileSpec} */
export default {
  id: 'supplements', group: 'eat', icon: 'pill', title: 'today.feat.supplements', href: '#/supplements',
  events: ['supplements', 'doses', 'settings'],
  data(ctx, { now }) {
    const day = dayKey(now);
    const due = dosesOn(ctx.health.supplements.entries(), ctx.health.doses.entries(), day);
    if (!due.length) {
      return { value: t('common.dash'), sub: t('today.supp.none'), action: { icon: 'plus', label: t('today.supp.add'),
        run: () => ctx.router.go('#/supplements?add=1') } };
    }
    const done = due.filter((d) => d.dose).length;
    const next = due.find((d) => !d.dose) ?? null;
    return { value: `${done}/${due.length}`, sub: next ? t('today.supp.next', { name: next.sup.name }) : t('today.supp.done'),
      share: done / due.length, done: !next,
      action: next ? { icon: 'check', label: t('today.supp.take', { name: next.sup.name }),
        run: () => ctx.health.doses.put({ sid: next.sup.id, day, time: next.time, skipped: false }) } : null };
  },
};

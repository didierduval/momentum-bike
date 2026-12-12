// Vitamins and supplements on the Today page (4.0): how many of today's doses are taken and the next one's name; the
// button takes it, with Undo.

import { t } from '../strings.js';
import { dayKey } from '../../core/day.js';
import { countDay, dosesOn } from '../../core/supplements.js';
import { answerDose } from '../supplements-words.js';

/** @type {import('../tile.js').TileSpec} */
export default {
  id: 'supplements', group: 'eat', icon: 'pill', title: 'today.feat.supplements', href: '#/supplements',
  events: ['supplements', 'doses', 'settings'],
  data(ctx, { now }) {
    const day = dayKey(now);
    const list = ctx.health.supplements.entries();
    const due = dosesOn(list, ctx.health.doses.entries(), day);
    if (!due.length) {
      return { value: t('common.dash'), sub: t(list.length ? 'supp.day.none' : 'today.supp.none'), action: list.length ? null
        : { icon: 'plus', label: t('today.supp.add'), run: () => ctx.router.go('#/supplements?add=1') } };
    }
    const { taken, open } = countDay(due);
    const next = due.find((d) => !d.dose) ?? null;
    return { value: `${taken}/${due.length}`, unit: t('supp.taken'),
      sub: next ? t('today.supp.next', { name: next.sup.name }) : t(taken === due.length ? 'today.supp.done' : 'supp.day.done'),
      share: (due.length - open) / due.length, done: !next,
      action: next ? { icon: 'check', label: t('today.supp.take', { name: next.sup.name }), run: () => answerDose(ctx, next, day) } : null };
  },
};

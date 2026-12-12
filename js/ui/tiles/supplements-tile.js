// Vitamins and supplements on the Today page (4.0): how many of today's doses are taken and the next one's name; the
// button takes the one whose time has come, with Undo (doseNow: never a missed one, nor one for later).

import { t } from '../strings.js';
import { countDay, doseNow } from '../../core/supplements.js';
import { timeText } from '../tracker-reminders.js';
import { answerDose } from '../supplements-words.js';

/** @type {import('../tile.js').TileSpec} */
export default {
  id: 'supplements', group: 'eat', icon: 'pill', title: 'today.feat.supplements', href: '#/supplements',
  events: ['supplements', 'doses', 'settings'],
  data(ctx, { now }) {
    const list = ctx.health.supplements.entries();
    const { day, due, next, later } = doseNow(list, ctx.health.doses.entries(), now);
    if (!due.length) {
      return { value: t('common.dash'), sub: t(list.length ? 'supp.day.none' : 'today.supp.none'), action: list.length ? null
        : { icon: 'plus', label: t('today.supp.add'), run: () => ctx.router.go('#/supplements?add=1') } };
    }
    const { taken, open } = countDay(due);
    return { value: `${taken}/${due.length}`, unit: t('supp.taken'),
      sub: next ? t('today.supp.next', { name: next.sup.name }) : later ? t('today.supp.later', { name: later.sup.name, time: timeText(later.time) })
        : open ? t(due.some((d) => !d.dose && !d.time) ? 'supp.day.open' : 'supp.day.notLogged', { n: open })
          : t(taken === due.length ? 'today.supp.done' : 'supp.day.done'),
      share: (due.length - open) / due.length, done: open === 0,
      action: next ? { icon: 'check', label: t('today.supp.take', { name: next.sup.name }), run: () => answerDose(ctx, next, day) } : null };
  },
};

// Fasting on the Today page (4.0, docs/health/fasting.md): the running fast's time against its goal, its button to the
// end sheet; else the plan with the next fast, its button starts one at once (with Undo). Before a plan was chosen, the
// button opens the page, where the plans are.

import { t } from '../strings.js';
import { fastingNow } from '../../core/fasting.js';
import { isMinor } from '../../core/health-age.js';
import { hoursClock, hoursText, momentText, planName, startFast } from '../fasting-sheets.js';

/** @type {import('../tile.js').TileSpec} */
export default {
  id: 'fasting', group: 'eat', icon: 'fasting', title: 'today.feat.fasting', href: '#/fasting', events: ['fasts', 'settings'],
  data(ctx, { now }) {
    const s = ctx.settings.health.fasting;
    const st = fastingNow(ctx.health.fasts.entries(), s, { now, minor: isMinor(ctx.settings, now) });
    if (st.run) {
      const forgotten = st.kind === 'forgotten';
      return { value: hoursClock(st.hours), unit: t('unit.h'),
        sub: forgotten ? t('fast.forgot.title') : t('today.of', { goal: hoursText(st.goalH) }),
        share: st.hours / st.goalH, done: !forgotten && now >= st.goalAt,
        action: { icon: 'stop', label: t('today.fast.end'), run: () => ctx.router.go('#/fasting?end=1') } };
    }
    const value = planName(st.plan);
    if (!s.noted) {
      return { value, sub: t('fast.choose'), action: { icon: 'play', label: t('fast.choose'), run: () => ctx.router.go('#/fasting') } };
    }
    const sub = st.kind === 'due' ? t('fast.dueSince', { when: momentText(st.start, now) })
      : st.start === null ? t('fast.free') : t('fast.next', { when: momentText(st.start, now) });
    return { value, sub, action: { icon: 'play', label: t('today.fast.start'), run: () => startFast(ctx) } };
  },
};

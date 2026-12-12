// Fasting on the Today page (4.0): the running fast's time against its goal, or the plan; the button starts and ends it.

import { t } from '../strings.js';
import { fastHours, planHours, runningFast } from '../../core/fasting.js';

const clock = (hours) => `${Math.floor(hours)}:${String(Math.floor((hours % 1) * 60)).padStart(2, '0')}`;

/** @type {import('../tile.js').TileSpec} */
export default {
  id: 'fasting', group: 'eat', icon: 'fasting', title: 'today.feat.fasting', href: '#/fasting', events: ['fasts', 'settings'],
  data(ctx, { now }) {
    const s = ctx.settings.health.fasting;
    const run = runningFast(ctx.health.fasts.entries());
    if (!run) {
      return { value: s.plan === 'own' ? `${s.ownHours} h` : s.plan, sub: t('today.fast.idle'), action: { icon: 'play',
        label: t('today.fast.start'),
        run: () => ctx.health.fasts.put({ end: null, goalH: planHours(s.plan, s.ownHours) ?? 14 }) } };
    }
    const hours = fastHours(run, now);
    return { value: clock(hours), unit: t('unit.h'), sub: t('today.of', { goal: `${run.goalH} ${t('unit.h')}` }),
      share: hours / run.goalH, done: hours >= run.goalH,
      action: { icon: 'stop', label: t('today.fast.end'), run: () => ctx.router.go('#/fasting?end=1') } };
  },
};

// Fasting on the Today page (4.0, docs/health/fasting.md): the running fast's time and the hour it reaches its goal, its
// button to the end sheet; else the plan with the next fast, its button starts one at once (with Undo). 4.17.0: a fast due
// for more than 3 hours was forgotten, so the button asks for its start. Before a plan was chosen, it opens the page, where
// the plans are.

import { t } from '../strings.js';
import { fmtClock } from '../../core/format.js';
import { fastingNow } from '../../core/fasting.js';
import { isMinor } from '../../core/health-age.js';
import { hoursClock, hoursText, momentText, openStartSheet, planName, startFast } from '../fasting-sheets.js';

/** A planned start this long ago was forgotten: "now" would be a guess. */
const LATE_MS = 3 * 3_600_000;

/** @type {import('../tile.js').TileSpec} */
export default {
  id: 'fasting', group: 'eat', icon: 'fasting', title: 'today.feat.fasting', href: '#/fasting', events: ['fasts', 'settings'],
  data(ctx, { now }) {
    const s = ctx.settings.health.fasting;
    const st = fastingNow(ctx.health.fasts.entries(), s, { now, minor: isMinor(ctx.settings, now) });
    if (st.run) {
      const forgotten = st.kind === 'forgotten';
      // the hour alone: less than a day away it needs no "tomorrow", and a widget drawn before midnight stays right
      const line = now < st.goalAt ? t('fast.until', { when: fmtClock(st.goalAt) }) : t('today.of', { goal: hoursText(st.goalH) });
      return { value: hoursClock(st.hours), unit: t('unit.h'),
        sub: forgotten ? t('fast.forgot.title') : line,
        share: st.hours / st.goalH, done: !forgotten && now >= st.goalAt,
        action: { icon: 'stop', label: t('today.fast.end'), run: () => ctx.router.go('#/fasting?end=1') } };
    }
    const value = planName(st.plan);
    if (!s.noted) {
      return { value, sub: t('fast.choose'), action: { icon: 'play', label: t('fast.choose'), run: () => ctx.router.go('#/fasting') } };
    }
    const late = st.kind === 'due' && now - st.start > LATE_MS;
    const sub = st.kind === 'due' ? t('fast.dueSince', { when: momentText(st.start, now) })
      : st.start === null ? t('fast.free') : t('fast.next', { when: momentText(st.start, now) });
    return { value, sub, action: { icon: 'play', label: t('today.fast.start'), run: () => (late ? openStartSheet(ctx) : startFast(ctx)) } };
  },
};

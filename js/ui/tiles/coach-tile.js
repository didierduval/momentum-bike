// The AI coach on the Today page (4.0): one wide line with a question that fits the hour, or the way to set the coach up.
// Adults only (js/core/health-age.js). Nothing is asked from here: the question waits on the coach's page for a tap.

import { t } from '../strings.js';
import { readyQuestions } from '../../core/ai-questions.js';
import { isMinor } from '../../core/health-age.js';

/** @type {import('../tile.js').TileSpec} */
export default {
  id: 'coach', group: 'coach', icon: 'sparkle', title: 'today.feat.coach', href: '#/coach', events: ['settings', 'ai'], wide: true,
  shown: (ctx, { now }) => !isMinor(ctx.settings, now),
  data: (ctx, { now }) => (ctx.ai?.ready?.() ? { value: t(`ai.q.${readyQuestions(now)[0]}`), sub: t('today.coach.sub'),
    label: `${t('today.coach.ask')}. ${t(`ai.q.${readyQuestions(now)[0]}`)}` }
    : { value: t('today.coach.setup'), sub: t('today.coach.setupSub'), href: '#/coach?open=settings' }),
};

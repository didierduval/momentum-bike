// The AI coach on the Today page (4.0): one wide line to ask a question or set it up. Adults only (js/core/health-age.js).

import { t } from '../strings.js';
import { isMinor } from '../../core/health-age.js';

/** @type {import('../tile.js').TileSpec} */
export default {
  id: 'coach', group: 'coach', icon: 'sparkle', title: 'today.feat.coach', href: '#/coach', events: ['settings', 'ai'], wide: true,
  shown: (ctx, { now }) => !isMinor(ctx.settings, now),
  data: (ctx) => (ctx.ai?.ready?.() ? { value: t('today.coach.ask'), sub: t('today.coach.sub') }
    : { value: t('today.coach.setup'), sub: t('today.coach.setupSub') }),
};

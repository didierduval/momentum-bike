// Height on the Today page (4.0): for someone still growing — the rider under 21, or a family member with heights.

import { t } from '../strings.js';
import { decimal, fmtDayLabel } from '../../core/format.js';
import { heightsOf } from '../../core/height.js';
import { ageOn } from '../../core/settings.js';

/** @type {import('../tile.js').TileSpec} */
export default {
  id: 'height', group: 'body', icon: 'height', title: 'today.feat.height', href: '#/height',
  events: ['heights', 'people', 'settings'],
  shown(ctx, { now }) {
    const age = ageOn(ctx.settings?.profile, now);
    return (age !== null && age < 21) || ctx.health.people.entries().length > 0 || ctx.health.heights.entries().length > 0;
  },
  data(ctx, { now }) {
    const who = ctx.settings.health.height.person ?? 'me';
    const last = heightsOf(ctx.health.heights.entries(), who).at(-1) ?? null;
    const action = { icon: 'plus', label: t('today.height.add'), run: () => ctx.router.go('#/height?add=1') };
    if (!last) return { value: t('common.dash'), sub: t('today.height.none'), action };
    return { value: decimal(last.cm.toFixed(1)), unit: t('unit.cm'), sub: fmtDayLabel(last.at, now), action };
  },
};

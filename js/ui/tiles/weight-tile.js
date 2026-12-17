// Weight on the Today page (4.0): the latest weigh-in and how far the goal is (4.17.0: in words too, not under 18); + opens
// the weigh-in sheet.

import { t } from '../strings.js';
import { decimal, fmtDayLabel } from '../../core/format.js';
import { goalStatus, latestWeighIn } from '../../core/weight.js';
import { isMinor } from '../../core/health-age.js';
import { massText, massUnit, openWeighInSheet, toMass } from '../weight-sheets.js';

/** @type {import('../tile.js').TileSpec} */
export default {
  id: 'weight', group: 'body', icon: 'weight', title: 'today.feat.weight', href: '#/weight', events: ['weights', 'settings'],
  data(ctx, { now }) {
    const rec = ctx.weights.get();
    const last = latestWeighIn(rec);
    const units = ctx.settings.units;
    const action = { icon: 'plus', label: t('wgt.add'), run: () => openWeighInSheet(ctx, {}) };
    if (!last) return { value: t('common.dash'), sub: t('today.weight.none'), action };
    const st = goalStatus(ctx.settings.goals?.weight, rec, now);
    const toGo = st !== null && st.dir !== 'reached' && !isMinor(ctx.settings, now);
    return { value: decimal(toMass(last.kg, units).toFixed(1)), unit: massUnit(units),
      sub: toGo ? t('today.weight.left', { left: massText(st.leftKg, units) }) : fmtDayLabel(last.at, now),
      share: typeof st?.progress === 'number' ? st.progress : null, action };
  },
};

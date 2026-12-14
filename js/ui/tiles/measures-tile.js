// Measurements on the Today page (4.7): body fat when there is an estimate, else the newest waist (or the first place that
// was measured), and its day; + opens the sheet. It shows once something was measured, a waist of a weigh-in too.

import { t } from '../strings.js';
import { fmtDayLabel } from '../../core/format.js';
import { placesOf, valuesOf } from '../../core/measures.js';
import { fatOfRider, openMeasureSheet, pctText } from '../measures-sheets.js';
import { unitsOf } from '../height-sheets.js';
import { lenNumber, lenUnit } from '../weight-sheets.js';

const logs = (ctx) => [ctx.weights.get(), ctx.health.measures.entries()];

/** @type {import('../tile.js').TileSpec} */
export default {
  id: 'measures', group: 'body', icon: 'tape', title: 'today.feat.measures', href: '#/measures', events: ['measures', 'weights', 'settings'],
  shown: (ctx) => placesOf(...logs(ctx)).length > 0,
  data(ctx, { now }) {
    const action = { icon: 'plus', label: t('msr.add'), run: () => openMeasureSheet(ctx) };
    const { latest } = fatOfRider(ctx, now);
    if (latest) {
      const pct = pctText(latest.pct);
      const day = fmtDayLabel(latest.at, now);
      return { value: `≈ ${pct}`, sub: `${t('msr.fat.title')} · ${day}`, label: `${t('msr.fat.title')} ${t('msr.about', { v: pct })}, ${day}`, action };
    }
    const [place] = placesOf(...logs(ctx));
    if (!place) return { value: t('common.dash'), action };
    const last = valuesOf(place, ...logs(ctx)).at(-1);
    const units = unitsOf(ctx);
    return { value: lenNumber(last.cm, units), unit: t(`wgt.unit.${lenUnit(units)}`), sub: `${t(`msr.place.${place}`)} · ${fmtDayLabel(last.at, now)}`, action };
  },
};

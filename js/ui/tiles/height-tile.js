// Height on the Today page (4.0): for someone still growing — the rider under 21, or a family member with heights. It shows
// the person the Height page shows; + opens the add sheet for them without leaving Today.

import { t } from '../strings.js';
import { decimal, fmtDayLabel } from '../../core/format.js';
import { heightsOf, sinceLast } from '../../core/height.js';
import { ageOn } from '../../core/settings.js';
import { heightText, openHeightSheet, shownPerson, sinceText, unitsOf } from '../height-sheets.js';

/** @type {import('../tile.js').TileSpec} */
export default {
  id: 'height', group: 'body', icon: 'height', title: 'today.feat.height', href: '#/height',
  events: ['heights', 'people', 'settings'],
  shown(ctx, { now }) {
    const age = ageOn(ctx.settings?.profile, now);
    return (age !== null && age < 21) || ctx.health.people.entries().length > 0 || ctx.health.heights.entries().length > 0;
  },
  data(ctx, { now }) {
    const person = shownPerson(ctx);
    const units = unitsOf(ctx);
    const list = heightsOf(ctx.health.heights.entries(), person.id);
    const last = list.at(-1) ?? null;
    const action = { icon: 'plus', label: t('today.height.add'), run: () => openHeightSheet(ctx) };
    const named = (text) => [person.name, text].filter(Boolean).join(' · ');
    if (!last) return { value: t('common.dash'), sub: named(t('today.height.none')), action };
    const since = sinceLast(list);
    const value = units === 'imperial' ? { value: heightText(last.cm, units) } : { value: decimal(last.cm.toFixed(1)), unit: t('unit.cm') };
    return { ...value, sub: named(since ? sinceText(since.cm, since.from, units, now) : fmtDayLabel(last.at, now)), action };
  },
};

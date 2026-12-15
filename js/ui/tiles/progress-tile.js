// Progress on the Today page (4.15, ARCHITECTURE §10 D79): since Friends took Progress's tab, this tile is its door, with
// what the week card above it does not show: the month's minutes towards its medals. A tap opens Progress.

import { t } from '../strings.js';
import { fmtInt } from '../../core/format.js';
import { challengeCardModel } from '../challenge.js';

/** @type {import('../tile.js').TileSpec} */
export default {
  id: 'progress', group: 'move', icon: 'progress', title: 'tab.progress', href: '#/progress', events: ['settings'],
  data(ctx, { now, records }) {
    const m = challengeCardModel(records ?? [], { now });
    return { value: fmtInt(m.value), unit: t('unit.min'), sub: m.next, share: m.p, done: m.level === 'gold',
      label: `${m.title}, ${m.sub}. ${m.next}` };   // the tile says its own name first
  },
};

// Friends on the Today page (4.12, ARCHITECTURE §10 D76): the faces of the friends who train now, else the last thing one of
// them shared, or who asks to be a friend. Only for who takes part; nobody else sees a tile. It is asked for at most once a
// minute, while the page is open (ctx.social.glance()).

import { t } from '../strings.js';
import { faceEmoji } from '../../core/social.js';
import { ago, cardWords } from '../social-parts.js';

/** @type {import('../tile.js').TileSpec} */
export default {
  id: 'friends', group: 'friends', icon: 'users', title: 'soc.tab.feed', href: '#/friends', events: ['social', 'settings'],
  shown: (ctx) => Boolean(ctx.social?.shown) && ctx.social.mode !== 'off',
  data: (ctx, { now }) => {
    const { live, last } = ctx.social?.glance() ?? { live: [], last: null };
    const asks = ctx.social?.me?.asks ?? 0;
    const ask = asks > 0 ? t('soc.asks.n', { n: asks }) : null;
    if (live.length) return { value: live.slice(0, 4).map((l) => faceEmoji(l.who.face)).join(' '), sub: ask ?? t('soc.live'), label: `${live.map((l) => l.who.name).join(', ')}: ${t('soc.live')}` };
    if (!last) return { value: ask ?? t('soc.tile.none') };
    const words = cardWords(last, ctx);
    return { value: `${faceEmoji(last.who.face)} ${words.title}`, sub: ask ?? `${last.who.name ?? t('soc.somebody')} · ${ago(last.at, now)}` };
  },
};

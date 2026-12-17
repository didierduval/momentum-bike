// Doing what an action link asks (4.16, js/core/app-links.js), once its page shows: a tile's + exactly as on Today (the
// tile's own action: a glass with Undo, the fast's start or its end sheet, the next vitamin, the weigh-in sheet…), or
// the search. In a browser a link starts no fast and ticks no vitamin (4.17.1): it opens their page. The link has already put its page in the address (app.js captureLink); loaded only when a link comes.

import { TILES } from './tiles/index.js';
import { PAGE_ONLY, linkLogs } from '../core/app-links.js';

/**
 * Run a link on the page it landed on.
 * @param {object} ctx
 * @param {{ action: string, at: number|null }} link
 * @param {{ openFind?: () => void, now?: number }} [opts]
 * @returns {Promise<'search'|'done'|'opened'|'late'|'none'>} what happened (tests, the console)
 */
export async function runLink(ctx, link, { openFind = null, now = Date.now() } = {}) {
  if (link?.action === 'search') {
    openFind?.();
    return 'search';
  }
  const spec = TILES[link?.action];
  if (!spec) return 'none';
  if (!ctx.native && PAGE_ONLY.includes(link.action)) {   // 4.17.1: in a browser the fast and the vitamins wait for their button
    ctx.router?.go?.(spec.href);
    return 'opened';
  }
  if (!linkLogs(link, now)) return 'late';   // tapped long ago: its page only
  const list = await Promise.resolve(ctx.db?.rides?.list?.()).catch(() => null);
  const env = { now, records: Array.isArray(list) ? list : [] };
  const data = !spec.shown || spec.shown(ctx, env) ? spec.data(ctx, env) : null;
  const act = data?.action;
  if (typeof act?.run !== 'function') {   // nothing to do in one tap (every vitamin taken): the tracker's page
    ctx.router?.go?.(spec.href);
    return 'opened';
  }
  await act.run(ctx, null);
  return 'done';
}

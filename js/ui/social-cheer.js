// Cheers in the running workout (4.12.0, ARCHITECTURE §10 D76, UX §7.84). While an activity runs, and only for who takes part:
// friends who may see it are told "on the bike, 12 min" once a minute (never a place), and their cheers are asked for every 20
// seconds — there is no push service yet. A cheer is a small bubble at the top for five seconds, with the app's own buzz and
// sound as the rider set them; it takes no tap and no focus, covers no button, and waits while another one shows. The same
// page runs in the Android app, so a cheer buzzes there with the screen off too.

import { h } from './dom.js';
import { t } from './strings.js';
import { CHEERS, SOCIAL_LIMITS } from '../core/social.js';
import { shareByItself } from './social-share.js';
import { face, nameOf } from './social-parts.js';

const STEP_MS = 1000;

/**
 * @param {object} ctx
 * @param {{ what: () => { what: string, sec: number }|null, now?: () => number, doc?: Document }} o what: the activity that runs now
 * @returns {{ stop: () => void, show: (cheer: object) => void, step: () => Promise<void> }}
 */
export function startCheers(ctx, { what, now = Date.now, doc = globalThis.document }) {
  const soc = ctx.social;
  let told = 0;      // when friends were told last
  let asked = 0;     // when cheers were asked for last
  let on = false;
  let busy = false;
  let until = 0;     // the bubble that shows goes then
  let el = null;
  const queue = [];

  function show(cheer) {
    queue.push(cheer);
    next();
  }
  function next() {
    if (!queue.length || now() < until) return;
    const c = queue.shift();
    until = now() + SOCIAL_LIMITS.cheerShowSec * 1000;
    el?.remove();
    const words = t(`soc.cheer.${c.kind}`);
    el = h('div', { class: 'scheer', role: 'status' }, face(c.who, { size: 's' }), h('span', { class: 'scheer__name' }, nameOf(c.who)),
      h('span', { class: 'scheer__big', 'aria-hidden': 'true' }, CHEERS[c.kind] ?? '👏'), h('b', null, words));
    doc.body.append(el);
    ctx.feedback?.vibrate?.([40, 60, 40]);
    ctx.feedback?.play?.('nudge');
  }

  async function step() {
    if (el && now() >= until) { el.remove(); el = null; }
    next();
    if (busy || soc.mode === 'off') return;
    const live = what();
    if (!live && !on) return;
    busy = true;
    try {
      if (!live) {
        on = false;
        queue.length = 0;
        if (soc.me?.live) await soc.liveSet(null);
        return;
      }
      if (!on) { on = true; told = 0; asked = now(); }
      if (soc.me?.live && now() - told >= SOCIAL_LIMITS.liveEverySec * 1000) {
        told = now();
        await soc.liveSet(live.what, Math.round(live.sec ?? 0));
      }
      const every = soc.mode === 'demo' ? 5 : SOCIAL_LIMITS.cheerEverySec;
      if (soc.me?.live && soc.prefs().cheers && now() - asked >= every * 1000) {
        asked = now();
        const list = await soc.cheers(soc.lastCheer);
        if (list.length) soc.sawCheer(list.at(-1).id);
        for (const c of list.slice(-3)) show(c);
      }
    } catch (err) {
      if (err?.code !== 'offline') console.warn('[social] cheers', err);   // outside without a signal: the next round asks again
    } finally {
      busy = false;
    }
  }

  const timer = setInterval(step, STEP_MS);
  const offs = [ctx.events.on('ride-saved', (p) => { if (p?.ride && !p.restored) shareByItself(ctx, p.ride); })];
  return { show, step, stop() { clearInterval(timer); for (const off of offs) off(); el?.remove(); } };
}

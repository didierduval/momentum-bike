// The weekly review (4.0, docs/health/coach.md): one tap sends the summary of the seven days up to yesterday and brings back
// what went well and one thing to try. Kept on this device; never made or sent by itself.

import { h, icon } from './dom.js';
import { t } from './strings.js';
import { DATE_LOCALE } from '../core/format.js';
import { dayKey, keyStart, shiftDay } from '../core/day.js';
import { hasLog } from '../core/ai-summary.js';
import { reviewOfToday } from '../core/ai-chat.js';
import { summaryText } from '../ai/summary-text.js';
import { failed, linesOf, logSummary, working } from './ai-parts.js';

/** "30 Nov – 6 Dec": the seven days before a day. @param {string} day */
export function weekText(day) {
  const f = new Intl.DateTimeFormat(DATE_LOCALE, { day: 'numeric', month: 'short' });
  const noon = (k) => new Date(keyStart(k) + 43_200_000);
  return `${f.format(noon(shiftDay(day, -7)))} – ${f.format(noon(shiftDay(day, -1)))}`;
}

const card = (ctx, r, onGone) => h('article', { class: 'ai-review' },
  h('div', { class: 'ai-review__head' }, h('h3', null, weekText(r.day)),
    h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('ai.rev.remove', { week: weekText(r.day) }), dataset: { fk: `rev-${r.at}` },
      onClick: onGone }, icon('trash'))),
  h('ul', { class: 'ai-review__good' }, r.good.map((s) => h('li', null, icon('check'), h('span', null, s)))),
  h('p', { class: 'ai-review__try' }, icon('sparkle'), h('span', null, h('b', null, t('ai.rev.try')), ' ', r.try)));

/** @param {object} ctx @param {{ start?: boolean, onSettings: () => void }} o start: make it at once (the Monday card's tap) */
export function openReviews(ctx, { start = false, onSettings }) {
  const box = h('div', { class: 'ai-reviews' });
  const foot = h('div', { class: 'ai-maker__foot' });
  const state = { ctrl: null, err: null, empty: false };
  const remember = (change) => ctx.ai.remember(change).then(() => { ctx.events.emit('ai', {}); return true; })
    .catch(() => { ctx.ui.toast(t('err.generic'), { kind: 'error' }); return false; });

  const make = async () => {
    const ctrl = new AbortController();
    Object.assign(state, { ctrl, err: null, empty: false });
    draw();
    try {
      const s = await logSummary(ctx, { review: true });
      if (!hasLog(s)) state.empty = true;
      else {
        const r = await ctx.ai.review({ summary: summaryText(linesOf(ctx, s)), signal: ctrl.signal });
        await remember((m) => ({ reviews: [{ day: dayKey(Date.now()), at: Date.now(), ...r }, ...m.reviews] }));
      }
    } catch (err) {
      state.err = err.code === 'aborted' ? null : err;
    }
    if (state.ctrl !== ctrl) return;
    state.ctrl = null;
    draw();
  };
  const drop = async (r) => {
    if (!await remember((m) => ({ reviews: m.reviews.filter((x) => x.at !== r.at) }))) return;
    draw();
    ctx.ui.toast(t('ai.rev.removed'), { icon: 'trash', action: { label: t('common.undo'), onClick: async () => {
      await remember((m) => ({ reviews: [...m.reviews, r] }));
      draw();
    } } });
  };
  const draw = () => {
    const { reviews } = ctx.ai.memory();
    const today = reviewOfToday(reviews, Date.now());
    box.replaceChildren(...[
      !reviews.length && !state.ctrl && h('p', { class: 'sheet__lead' }, t('ai.rev.lead')),
      state.ctrl && working(t('ai.rev.busy'), () => { const { ctrl } = state; state.ctrl = null; ctrl.abort(); draw(); }),
      state.empty && h('p', { class: 'dq' }, icon('info'), h('span', null, t('ai.rev.empty'))),
      state.err && failed(ctx, state.err, { onSettings }),
      ...reviews.map((r) => card(ctx, r, () => drop(r))),
      reviews.length > 0 && h('p', { class: 'field__hint' }, t('ai.keep')),
    ].filter(Boolean));
    foot.replaceChildren(...(today || state.ctrl ? [] : [h('button', { class: 'btn btn--primary', type: 'button', dataset: { fk: 'ai-rev-make' },
      onClick: make }, icon('sparkle'), t('ai.rev.make'))]));
    foot.hidden = !foot.children.length;
  };
  draw();
  ctx.ui.sheet(box, { title: t('ai.rev.title'), sub: null, cls: 'sheet--ai', actions: foot,
    onClose: () => { const { ctrl } = state; state.ctrl = null; ctrl?.abort(); } });
  if (start && !reviewOfToday(ctx.ai.memory().reviews, Date.now())) make();
}

// "What I send" (4.0, docs/health/coach.md): the summary that goes along with a question to the coach, word for word, and
// a switch for each part of it.

import { h, icon } from './dom.js';
import { t } from './strings.js';
import { EARLIER_ASKED } from '../core/ai-chat.js';
import { AI_PARTS } from '../core/ai-settings.js';
import { switchControl } from './controls.js';
import { linesOf, logSummary, saveAi } from './ai-parts.js';

/** @param {object} ctx @returns {Promise<void>} */
export async function openSendSheet(ctx) {
  const full = linesOf(ctx, await logSummary(ctx, { off: [] }));
  const list = h('div', { class: 'ai-sent' });
  const draw = () => {
    const { off } = ctx.settings.health.ai;
    list.replaceChildren(...AI_PARTS.map((id) => {
      const part = full.parts.find((p) => p.id === id);
      const on = !off.includes(id);
      const sw = switchControl({ label: t('ai.send.switch', { part: t(`ai.part.${id}`) }), checked: on, onToggle: async (yes) => {
        const now = ctx.settings.health.ai.off;
        await saveAi(ctx, { off: yes ? now.filter((x) => x !== id) : [...now, id] });
        draw();
        list.querySelector(`[data-fk="send-${id}"]`)?.focus({ preventScroll: true });
      } });
      sw.el.dataset.fk = `send-${id}`;
      return h('div', { class: ['ai-sent__part', !on && 'is-off'] },
        h('div', { class: 'ai-sent__head' }, h('h3', null, t(`ai.part.${id}`)), sw.el),
        on ? part ? h('ul', null, part.lines.map((l) => h('li', null, l))) : h('p', null, t('ai.send.none')) : h('p', null, t('ai.send.off')));
    }));
  };
  draw();
  ctx.ui.sheet([
    h('p', { class: 'sheet__lead' }, t('ai.send.lead', { who: t(`ai.who.${ctx.ai.info().provider}`), n: EARLIER_ASKED })),
    h('p', { class: 'ai-sent__day' }, full.head), list,
    h('p', { class: 'dq' }, icon('shield'), h('span', null, t('ai.send.never'))),
  ], { title: t('ai.send.title'), cls: 'sheet--ai' });
}

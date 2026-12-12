// The AI's settings (#/coach?open=settings, 4.0, docs/health/coach.md): who answers, the rider's own key, the model with its
// price in plain words, this month's estimate and limit, and what to know before. The key goes from the field into this
// device's kv record and is never shown again but for its last four characters.

import { h, icon } from './dom.js';
import { t } from './strings.js';
import { modelsOf } from '../core/ai-models.js';
import { AI_LIMITS, AI_PROVIDERS } from '../core/ai-settings.js';
import { choiceGroup, switchControl, uid } from './controls.js';
import { note } from './tracker-parts.js';
import { priceText, saveAi, usdText } from './ai-parts.js';

/** Where a key comes from. */
export const KEY_PAGES = Object.freeze({ claude: 'https://platform.claude.com/settings/keys', gemini: 'https://aistudio.google.com/apikey' });

const link = (href, text, fk) => h('a', { class: 'btn btn--ghost ai-link', href, target: '_blank', rel: 'noopener noreferrer', dataset: { fk } },
  h('span', null, text), icon('external'));
const part = (title, ...content) => {
  const id = uid('ai');
  return h('section', { class: 'ai-set', 'aria-labelledby': id }, h('h3', { class: 'overline', id }, title), content);
};

/** @param {object} ctx @returns {(reason?: string) => void} close */
export function openAiSettings(ctx) {
  const box = h('div', { class: 'ai-sets' });
  let problem = null;       // the key field's error
  let tested = null;        // null | 'busy' | 'ok' | an error
  let ctrl = null;
  const input = h('input', { class: 'input', type: 'password', id: uid('key'), autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false',
    dataset: { fk: 'ai-key' }, onInput: () => { if (problem) { problem = null; draw(); } },
    onKeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } } });

  const test = async () => {
    ctrl?.abort();
    ctrl = new AbortController();
    const mine = ctrl;
    tested = 'busy';
    draw();
    let result = 'ok';
    try {
      await ctx.ai.test({ signal: mine.signal });
    } catch (err) {
      result = err;
    }
    if (mine !== ctrl || mine.signal.aborted) return;
    tested = result;
    draw();
  };
  const save = async () => {
    const { provider } = ctx.ai.info();
    try {
      problem = await ctx.ai.saveKey(provider, input.value);
    } catch {
      console.error('[coach] key not saved');   // never the error: it could hold the record
      ctx.ui.toast(t('err.generic'), { kind: 'error' });
      return;
    }
    if (problem) {
      draw();
      input.focus();
      return;
    }
    input.value = '';
    if (ctx.ai.ready()) test();
    else draw();
  };
  /** A change of this device's AI record, or a toast that it was not saved (never the error: it could hold the record). */
  const trying = async (change) => {
    try {
      await change();
      return true;
    } catch {
      console.error('[coach] not saved');
      ctx.ui.toast(t('err.generic'), { kind: 'error' });
      return false;
    }
  };
  const remove = async (provider) => {
    ctrl?.abort();
    tested = null;
    if (await trying(() => ctx.ai.removeKey(provider))) ctx.ui.toast(t('ai.key.removed'), { icon: 'trash' });
    draw();
  };

  const keyPart = (info) => {
    const { provider } = info;
    const tail = info.tails[provider];
    if (tail === null) {
      const errId = uid('keyerr');
      input.setAttribute('aria-invalid', String(problem !== null));
      input.setAttribute('aria-describedby', errId);
      return part(t('ai.key.title', { who: t(`ai.who.${provider}`) }),
        h('div', { class: 'field' }, h('label', { class: 'field__label', for: input.id }, t('ai.key.label')), input,
          h('p', { class: problem ? 'field__error' : 'field__hint', id: errId }, problem && icon('warning'),
            h('span', null, t(problem ? `ai.key.bad.${problem}` : 'ai.key.hint')))),
        h('button', { class: 'btn btn--primary btn--block', type: 'button', dataset: { fk: 'ai-key-save' }, onClick: save }, t('ai.key.save')),
        link(KEY_PAGES[provider], t(`ai.key.get.${provider}`), 'ai-key-get'));
    }
    const state = tested === 'busy' ? t('ai.test.busy') : tested === 'ok' ? t('ai.test.ok') : tested ? ctx.ai.errorText(tested)
      : t(ctx.ai.ready() ? 'ai.key.here' : 'ai.adult.need');
    return part(t('ai.key.title', { who: t(`ai.who.${provider}`) }),
      h('div', { class: ['ai-key', tested === 'ok' && 'is-ok', tested !== null && typeof tested === 'object' && 'is-bad'] },
        icon(tested === 'ok' ? 'check' : tested !== null && typeof tested === 'object' ? 'warning' : 'key'),
        h('div', { class: 'ai-key__main' }, h('b', { class: 'u-num' }, t('ai.key.ends', { tail })), h('span', { role: 'status' }, state))),
      h('div', { class: 'ai-two' },
        h('button', { class: 'btn', type: 'button', disabled: tested === 'busy' || !ctx.ai.ready(), dataset: { fk: 'ai-test' }, onClick: test }, t('ai.test')),
        h('button', { class: 'btn btn--danger', type: 'button', dataset: { fk: 'ai-key-remove' }, onClick: () => remove(provider) }, t('ai.key.remove'))));
  };

  const draw = () => {
    const info = ctx.ai.info();
    const fk = box.contains(document.activeElement) ? document.activeElement.dataset?.fk ?? null : null;
    const models = choiceGroup({ label: t('ai.model.title'), value: info.model.id,
      options: modelsOf(info.provider).map((m) => ({ value: m.id, title: m.name, sub: `${t(`ai.model.${m.size}`)} ${priceText(m)}` })),
      onPick: async (id) => { await saveAi(ctx, { model: id }); draw(); } });
    const limit = choiceGroup({ label: t('ai.limit.title'), value: info.limitUsd,
      options: AI_LIMITS.map((v) => ({ value: v, title: v === null ? t('ai.limit.none') : t('ai.limit.usd', { usd: v }) })),
      onPick: async (v) => { await saveAi(ctx, { limitUsd: v }); draw(); } });
    limit.el.classList.add('ai-limits');
    const provider = choiceGroup({ label: t('ai.who.title'), value: info.provider,
      options: AI_PROVIDERS.map((p) => ({ value: p, title: t(`ai.who.${p}`), sub: t(`ai.who.${p}.sub`) })),
      onPick: async (p) => { ctrl?.abort(); tested = null; problem = null; input.value = ''; await saveAi(ctx, { provider: p, model: null }); draw(); } });
    const adult = info.adult === 'yes' && ctx.settings.profile?.birthYear ? null : switchControl({ label: t('ai.adult'), checked: info.adult === 'yes',
      onToggle: async (on) => { await trying(() => ctx.ai.setAdult(on)); draw(); } });
    if (adult) adult.el.dataset.fk = 'ai-adult';
    box.replaceChildren(...[
      h('p', { class: 'sheet__lead' }, t('ai.set.lead')),
      part(t('ai.who.title'), provider.el),
      adult && h('div', { class: 'ai-switch' }, h('span', { 'aria-hidden': 'true' }, t('ai.adult')), adult.el),
      keyPart(info),
      part(t('ai.model.title'), models.el, h('p', { class: 'field__hint' }, t('ai.model.note'))),
      part(t('ai.limit.title'), h('p', { class: 'ai-use u-num' }, t('ai.use', { usd: usdText(info.use.usd), n: info.use.calls })),
        limit.el, h('p', { class: 'field__hint' }, t('ai.limit.note'))),
      part(t('ai.know.title'), h('ul', { class: 'ai-know' },
        ['sub', 'cost', 'sent', 'key', info.provider === 'gemini' ? 'gemini' : 'claude'].map((k) => h('li', null, t(`ai.know.${k}`))))),
      info.mock && note('Mock answers (?ai=mock)'),
    ].filter(Boolean));
    if (fk) box.querySelector(`[data-fk="${CSS.escape(fk)}"]`)?.focus?.({ preventScroll: true });
  };
  draw();
  const off = ctx.events.on('settings', () => { if (tested !== 'busy') draw(); });
  return ctx.ui.sheet(box, { title: t('ai.settings'), cls: 'sheet--ai', onClose: () => { off(); ctrl?.abort(); input.value = ''; } });
}

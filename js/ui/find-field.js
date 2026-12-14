// The search field (4.6, ARCHITECTURE §10 D69, UX §7.78): one field for every search of the app's own things — the search
// sheet (./search.js), Settings (views/settings.js), the pages with exercises (views/workouts.js) and the exercise picker
// (./strength-editor.js). A module of its own, so that a page which only has the field does not load the index. Styles:
// css/search.css.

import * as pageDom from './dom.js';
import { t } from './strings.js';

/** Longer than anything one looks for. */
const TEXT_MAX = 60;

/**
 * The field: a magnifier, what is typed, a button that empties it. Enter opens the first result with a keyboard (onEnter);
 * on a phone, where the key is "Search", it closes the keyboard and the results have the room.
 * @param {{ label: string, placeholder?: string, value?: string, fk: string, onInput: (text: string) => void,
 *   onEnter?: (() => void)|null, dom?: { h: Function, icon: Function } }} o dom: the page's own (ctx.dom)
 * @returns {{ el: HTMLElement, input: HTMLInputElement, set: (text: string) => void }} set: another text, as if typed
 */
export function findField({ label, placeholder = label, value = '', fk, onInput, onEnter = null, dom = pageDom }) {
  const { h, icon } = dom;
  const input = h('input', { class: 'input find-field__input', type: 'search', value, placeholder, 'aria-label': label,
    maxlength: String(TEXT_MAX), autocomplete: 'off', autocapitalize: 'off', enterkeyhint: 'search', spellcheck: 'false', dataset: { fk } });
  const wipe = h('button', { class: 'icon-btn find-field__clear', type: 'button', 'aria-label': t('find.empty'), hidden: !value,
    dataset: { fk: `${fk}-clear` }, onClick: () => {
      set('');
      input.focus();
    } }, icon('close'));
  const changed = () => {
    wipe.hidden = !input.value;
    onInput(input.value);
  };
  const set = (text) => {
    input.value = text;
    changed();
  };
  input.addEventListener('input', changed);
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault();
    if (globalThis.matchMedia?.('(pointer: coarse)').matches) input.blur();
    else onEnter?.();
  });
  return { el: h('div', { class: 'find-field' }, icon('search', 'find-field__ic'), input, wipe), input, set };
}

/** What is said when nothing fits. @param {string} text as typed @param {{ h: Function }} [dom] the page's own (ctx.dom) */
export function nothingFound(text, { h } = pageDom) {
  return h('div', { class: 'find-none' }, h('p', { class: 'find-none__title' }, t('find.none', { query: text.trim() })), h('p', null, t('find.none.tip')));
}

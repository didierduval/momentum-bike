// The head of a tab's first page (4.0, ARCHITECTURE §10 D61): its title (an optional line above it), the page's own
// buttons, the magnifier that opens the search (4.6, D69) and the gear that opens Settings — at the same place on Today,
// Train, Nutrition, Body and Progress, since Settings left the tab bar. A sub-page keeps the app's .topbar (back · title ·
// actions), where the magnifier stands before the page's own buttons.

import { h, icon } from './dom.js';
import { t } from './strings.js';

/** The gear: Settings, from any tab. */
export function settingsButton(ctx) {
  return h('button', { class: 'icon-btn head-gear', type: 'button', 'aria-label': t('set.title'), dataset: { fk: 'settings' },
    onClick: () => ctx.router.go('#/settings') }, icon('settings'));
}

/** The magnifier: the search of the whole app, from any page (js/app.js openFind()). */
export function searchButton(ctx) {
  const make = ctx.dom ?? { h, icon };   // the views build with ctx.dom
  return make.h('button', { class: 'icon-btn head-find', type: 'button', 'aria-label': t('find.title'), 'aria-haspopup': 'dialog',
    'aria-keyshortcuts': '/ Control+K', dataset: { fk: 'find' }, onClick: () => ctx.ui.search() }, make.icon('search'));
}

/** The right end of a sub-page's .topbar: the magnifier, then the page's own buttons. @param {...(Node|null|false)} buttons */
export function barActions(ctx, ...buttons) {
  return (ctx.dom ?? { h }).h('div', { class: 'topbar__actions' }, searchButton(ctx), buttons);
}

/**
 * @param {object} ctx app context
 * @param {{ title: string, over?: Node|string|null, actions?: (Node|null|false)[] }} o title and the line above it
 *   (a date); actions: the page's own icon buttons, before the magnifier and the gear
 * @returns {HTMLElement} a .page__head
 */
export function pageHead(ctx, { title, over = null, actions = [] }) {
  return h('header', { class: 'page__head health-head' },
    h('div', { class: 'health-head__text' },
      over && h('div', { class: 'health-head__over' }, over),
      h('h1', { class: 'page__title', tabindex: '-1' }, title)),
    h('div', { class: 'page__actions' }, actions, searchButton(ctx), settingsButton(ctx)));
}

/** A head's own button: an icon with its name. @param {string} name icon @param {string} label @param {() => void} onClick */
export function headButton(name, label, onClick, fk = null) {
  return h('button', { class: 'icon-btn', type: 'button', 'aria-label': label, dataset: fk ? { fk } : {}, onClick }, icon(name));
}

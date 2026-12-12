// The head of a tab's first page (4.0, ARCHITECTURE §10 D61): its title (an optional line above it), the page's own
// buttons, and the gear that opens Settings — at the same place on Today, Train, Nutrition, Body and Progress, since
// Settings left the tab bar. A sub-page keeps the app's .topbar (back · title · actions).

import { h, icon } from './dom.js';
import { t } from './strings.js';

/** The gear: Settings, from any tab. */
export function settingsButton(ctx) {
  return h('button', { class: 'icon-btn head-gear', type: 'button', 'aria-label': t('set.title'), dataset: { fk: 'settings' },
    onClick: () => ctx.router.go('#/settings') }, icon('settings'));
}

/**
 * @param {object} ctx app context
 * @param {{ title: string, over?: Node|string|null, actions?: (Node|null|false)[] }} o title and the line above it
 *   (a date); actions: the page's own icon buttons, before the gear
 * @returns {HTMLElement} a .page__head
 */
export function pageHead(ctx, { title, over = null, actions = [] }) {
  return h('header', { class: 'page__head health-head' },
    h('div', { class: 'health-head__text' },
      over && h('div', { class: 'health-head__over' }, over),
      h('h1', { class: 'page__title', tabindex: '-1' }, title)),
    h('div', { class: 'page__actions' }, actions, settingsButton(ctx)));
}

/** A head's own button: an icon with its name. @param {string} name icon @param {string} label @param {() => void} onClick */
export function headButton(name, label, onClick, fk = null) {
  return h('button', { class: 'icon-btn', type: 'button', 'aria-label': label, dataset: fk ? { fk } : {}, onClick }, icon(name));
}

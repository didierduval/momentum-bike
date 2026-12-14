// The pages of one tab side by side (4.0, ARCHITECTURE §10 D61): a row of links under the page's head — Nutrition: Food,
// Water, Fasting, Supplements; Body: Weight, Measurements, Height — so every tracker is one tap from its neighbours and
// two from anywhere. The pages are ordinary routes; the row marks the one shown.

import { h, icon } from './dom.js';
import { t } from './strings.js';
import { featuresOf } from '../core/feature-map.js';

/**
 * @param {object} ctx app context
 * @param {'eat'|'body'} group the tab's group in the feature map
 * @param {string} current the id of the page shown
 * @returns {HTMLElement}
 */
export function subTabs(ctx, group, current) {
  return h('nav', { class: 'subtabs', 'aria-label': t(`today.group.${group}`) },
    featuresOf(group, ctx.settings).filter((f) => f.sub).map((f) => h('a', { class: ['subtab', `fam-${f.id}`], href: f.href,
      'aria-current': f.id === current ? 'page' : null, dataset: { fk: `sub-${f.id}` },
      // the same page again: back to its top, as a tap on the current tab
      onClick: (e) => {
        if (f.id !== current) return;
        e.preventDefault();
        e.currentTarget.closest('.page')?.scrollTo?.({ top: 0, behavior: 'smooth' });
      } },
    h('span', { class: 'subtab__ic', 'aria-hidden': 'true' }, icon(f.icon)),
    h('span', { class: 'subtab__label' }, t(f.label)))));
}

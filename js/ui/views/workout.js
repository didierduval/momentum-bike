// The workout page (#/workout/<id>, 2.0 H9; UX_SPEC §5.13, PLAN §4.5): the "whiteboard" before you start — the
// estimate, the equipment, the note, "Last done", one overline per block and one row per exercise (a tap opens the
// exercise sheet), and the sticky primary Start workout (ctx.train.start({ workout, from })). Its parent is
// #/workouts (app.js parentHash); styles css/workouts.css.
// S0 STUB: a top bar with Back and an empty body; H9 builds the page.

import { t } from '../strings.js';

let current = null;

/** View module (CONTRACT_CHANGES §8.6). */
export default {
  id: 'workout',
  /**
   * @param {HTMLElement} root the #view outlet
   * @param {object} ctx app context
   * @param {{ id?: string|null, query?: Record<string, string> }} [params] id: a strength workout id ('st-…', 'sw-…')
   */
  mount(root, ctx, params = {}) {
    void params;
    current?.destroy();
    const { h, icon } = ctx.dom;
    root.replaceChildren(h('div', { class: 'page workout' },
      h('header', { class: 'topbar' },
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('common.back'), onClick: () => ctx.router.back() },
          icon('arrow-left')),
        h('h1', { class: 'topbar__title' }),
        h('div', { class: 'topbar__actions' })),
      h('div', { class: 'page__body' })));
    current = { destroy() {} };
  },
  unmount() {
    current?.destroy();
    current = null;
  },
};

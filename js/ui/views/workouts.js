// The Workouts tab (#/workouts, 2.0 H9; UX_SPEC §5.13, PLAN §4.2, ARCHITECTURE §10 D39): the ready-made strength
// workouts and the exercises, the bike library, My bike workouts and the training plans; sub-lists through
// `?section=mine | library | exercises | plans` (+ combos 2.4, challenges 2.3), `?ex=<id>` opens the exercise sheet.
// Lists and filters are js/ui/workouts-model.js (pure); styles css/workouts.css. The view reaches the app only
// through `ctx` (ctx.train.start({ workout, from }), ctx.library.get(), ctx.router).
// S0 STUB: the placeholder page (the title and an empty state); H9 builds the tab.

import { t } from '../strings.js';

let current = null;

/** View module (CONTRACT_CHANGES §8.6). */
export default {
  id: 'workouts',
  /**
   * @param {HTMLElement} root the #view outlet
   * @param {object} ctx app context
   * @param {{ id?: string|null, query?: Record<string, string> }} [params] query.section, query.ex
   */
  mount(root, ctx, params = {}) {
    void params;
    current?.destroy();
    const { h, icon } = ctx.dom;
    root.replaceChildren(h('div', { class: 'page workouts' },
      h('header', { class: 'page__head' }, h('h1', { class: 'page__title' }, t('tab.workouts'))),
      h('div', { class: 'page__body' },
        h('div', { class: 'empty' }, h('div', { class: 'empty__art' }, icon('dumbbell', 'ic--lg'))))));
    current = { destroy() {} };
  },
  unmount() {
    current?.destroy();
    current = null;
  },
};

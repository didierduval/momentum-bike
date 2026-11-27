// The strength editor (#/edit/<id>, 2.1 H5; UX_SPEC §5.15, PLAN §4.6, ARCHITECTURE §10 D34): a new workout first asks
// "How should it run?" (Circuit · Sets · Intervals · Superset, js/ui/strength-editor.js), then the page — Name, Note,
// "+ Add warm-up", one block per format with its rows and exercises (move-up and move-down buttons, no drag), "+ Add
// block", "+ Add cool-down" and a sticky footer with the estimate and Save. `#/edit/new?kind=strength&t=<format>`
// starts a new workout (`&from=<id>`: "Copy to my workouts" of a library workout), `#/edit/<id>` edits one of yours.
// No tab is current and the tab bar is hidden (js/app.js TAB_OF, css/app.css data-route="edit"); Back without history
// goes to its workout page, a new workout's to #/workouts (app.js parentHash). The model is js/core/strength-draft.js;
// styles css/editor.css. 2.4 (D45) adds the session builder here (?kind=combo).
// S0 STUB: a top bar with Back and an empty body; H5 builds the editor.

import { t } from '../strings.js';

let current = null;

/** View module (CONTRACT_CHANGES §8.6). */
export default {
  id: 'edit',
  /**
   * @param {HTMLElement} root the #view outlet
   * @param {object} ctx app context (ctx.library, ctx.settings, ctx.router)
   * @param {{ id?: string|null, query?: Record<string, string> }} [params] id: 'new' or one of your workouts ('sw-…');
   *   query: kind ('strength'; 2.4 'combo'), t (the format a new workout starts with: circuit | sets | intervals |
   *   superset), from (the library workout a copy starts from, 'st-…')
   */
  mount(root, ctx, params = {}) {
    void params;
    current?.destroy();
    const { h, icon } = ctx.dom;
    root.replaceChildren(h('div', { class: 'page sed' },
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

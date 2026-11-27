// The player (#/train, 2.0 H7; UX_SPEC §5.16, PLAN §4.7, ARCHITECTURE §10 D36): everything the rider sees during a
// workout — get ready, a rep set (Done: the 144 px block and the whole stage), a rep set ending on its own, a timed
// set, switch sides, rest (−15 s · +15 s · Skip), the waiting screen after an away, the paused sheet, done; the Back
// sheet; portrait, landscape, short windows. Pinned while a workout runs (app.js pinRoute → '#/train'); the tab bar
// hides (<html data-player="active">, route train). The model is js/ui/strength-live.js (H8); styles css/player.css.
// S0 STUB: a top bar with Back and an empty body; H7 builds the player.

import { t } from '../strings.js';

let current = null;

/** View module (CONTRACT_CHANGES §8.6). */
export default {
  id: 'train',
  /**
   * @param {HTMLElement} root the #view outlet
   * @param {object} ctx app context (ctx.strength, ctx.train from js/app.js)
   * @param {{ id?: string|null, query?: Record<string, string> }} [params]
   */
  mount(root, ctx, params = {}) {
    void params;
    current?.destroy();
    const { h, icon } = ctx.dom;
    root.replaceChildren(h('div', { class: 'page player' },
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

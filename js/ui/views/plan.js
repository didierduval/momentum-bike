// The Plan page (#/plan, 4.11, ARCHITECTURE §10 D75, UX §7.83): where somebody stands, the levels, and today the test: be Free,
// Plus, Pro, a family, in a trial or after one, with a promotion or without. Until one of them is chosen everything is on.
// Links #/plan?code=…&ref=… fill in the code and remember the partner.

import { clear, h, icon } from '../dom.js';
import { t } from '../strings.js';
import { switchControl } from '../controls.js';
import { barActions } from '../page-head.js';
import { LANG, fmtDate } from '../../core/format.js';
import { isMinor } from '../../core/health-age.js';
import { TEST_AS, codeDeal, newIn, levelsInOrder, rankOf, stepDown, textOf } from '../../core/levels.js';
import { crown, levelName, openLevels, testTag } from '../level-sheets.js';

const AS_ICONS = Object.freeze({ free: 'home', plus: 'calendar', pro: 'sparkle', family: 'user', trial: 'clock', over: 'lock' });
const asName = (plans, as) => (as === 'trial' || as === 'over' ? t(`lvl.as.${as}`) : levelName(plans, as));
const picture = (f) => h('li', null, icon(f.icon), h('span', null, textOf(f.name, LANG)));

class PlanView {
  constructor(root, ctx) {
    this.ctx = ctx;
    this.alive = true;
    this.body = h('div', { class: 'page__body lvl-page' });
    this.page = h('div', { class: 'page' }, h('header', { class: 'topbar' },
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('common.back'), onClick: () => ctx.router.back() }, icon('arrow-left')),
      h('h1', { class: 'topbar__title' }, t('lvl.title')), barActions(ctx)), this.body);
    clear(root).append(this.page);
    ctx.levels.take(ctx.router.current?.query);
    this.off = ctx.events.on('levels', () => this.load());
    this.load();
  }

  async load() {
    try {
      await this.ctx.levels.ready();
    } catch (err) {
      console.warn('[plan]', err);
      if (this.alive) this.body.replaceChildren(h('div', { class: 'card' }, h('p', null, t('lvl.offline'))));
      return;
    }
    if (this.alive) this.draw();
  }

  draw() {
    const { ctx } = this;
    const { levels } = ctx;
    const { plans } = levels;
    const focus = this.page.contains(document.activeElement) ? document.activeElement.dataset?.fk : null;
    const st = levels.standing();
    const minor = isMinor(ctx.settings, Date.now());
    const until = st.until ? fmtDate(st.until) : null;
    const sub = st.kind === 'trial' ? t('lvl.daysLeft', { n: st.days }) : st.kind === 'paid' ? t(st.cancelled ? 'lvl.ends' : 'lvl.renews', { date: until })
      : st.kind === 'over' ? t('lvl.as.over') : null;
    const deal = codeDeal(plans, levels.code, Date.now());
    const waits = st.kind === 'over' ? stepDown(plans, plans.trial?.level ?? 'pro', 'free').filter((f) => !(minor && f.adult)) : [];
    const has = st.level ? levelsInOrder(plans).filter((l) => l.rank > 0 && l.rank <= rankOf(plans, st.level)).reverse().flatMap((l) => newIn(plans, l.id, { minor })).filter((f) => !f.soon) : [];
    this.body.replaceChildren(...[
      h('section', { class: 'card card--accent lvl-now' }, h('span', { class: 'lvl-now__ic' }, st.kind === 'open' ? icon('check') : crown()),
        h('div', { class: 'lvl-now__text' }, h('h2', null, st.kind === 'open' ? t('lvl.open') : levelName(plans, st.level)), sub && h('p', null, sub)),
        st.kind !== 'open' && testTag()),
      deal && h('p', { class: 'lvl-code' }, icon('tag'), h('b', null, levels.code), h('span', null, textOf(deal.item.banner, LANG) || deal.item.name),
        deal.item.percent && h('span', { class: 'tag' }, new Intl.NumberFormat(LANG, { style: 'percent' }).format(-deal.item.percent / 100))),
      h('button', { class: ['btn btn--xl', st.kind === 'open' ? 'btn--ghost' : 'btn--primary'], type: 'button', dataset: { fk: 'lvl-compare' }, onClick: () => openLevels(ctx) }, crown(), t('lvl.compare')),
      waits.length > 0 && h('section', { class: 'card' }, h('p', { class: 'lvl-keep' }, icon('shield'), t('lvl.keep')), h('ul', { class: 'lvl-pics lvl-pics--off' }, waits.slice(0, 9).map(picture))),
      has.length > 0 && h('section', { class: 'card' }, h('ul', { class: 'lvl-pics' }, has.slice(0, 9).map(picture))),
      st.kind === 'paid' && h('button', { class: 'btn btn--text btn--block', type: 'button', dataset: { fk: 'lvl-cancel' },
        onClick: () => (st.cancelled ? levels.shop.restore() : levels.shop.cancel()) }, t(st.cancelled ? 'lvl.again' : 'lvl.cancel')),
      this.testCard(plans),
    ].filter(Boolean));
    if (focus) this.body.querySelector(`[data-fk="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
  }

  testCard(plans) {
    const { levels } = this.ctx;
    const st = levels.standing();
    const as = !levels.on ? null : st.kind === 'paid' ? st.level : st.kind;
    const promo = switchControl({ label: t('lvl.promo'), checked: levels.promoOn, onToggle: (on) => levels.setPromo(on) });
    promo.el.dataset.fk = 'lvl-promo';
    return h('section', { class: 'card lvl-try', 'aria-labelledby': 'lvl-try' },
      h('header', { class: 'card__head' }, h('h2', { class: 'card__title', id: 'lvl-try' }, t('lvl.tryTitle')), levels.trying && h('span', { class: 'tag' }, 'admin')),
      h('div', { class: 'lvl-as', role: 'group', 'aria-labelledby': 'lvl-try' }, TEST_AS.map((x) => h('button', { class: 'lvl-as__btn', type: 'button', 'aria-pressed': String(x === as),
        dataset: { fk: `lvl-as-${x}` }, onClick: () => levels.test(x) }, icon(AS_ICONS[x]), h('span', null, asName(plans, x))))),
      levels.on && h('div', { class: 'lvl-switch' }, h('span', { 'aria-hidden': 'true' }, icon('tag'), t('lvl.promo')), promo.el),
      h('p', { class: 'lvl-hint' }, t('lvl.noMoney')),
      h('a', { class: 'btn btn--text btn--block', href: 'admin/', dataset: { fk: 'lvl-admin' } }, icon('settings'), t('lvl.admin')),
      levels.on && h('button', { class: 'btn btn--block', type: 'button', dataset: { fk: 'lvl-end' }, onClick: () => this.ctx.endLevelTest() }, icon('close'), t('lvl.end')));
  }

  destroy() {
    this.alive = false;
    this.off();
  }
}

let current = null;

/** View module (CONTRACT_CHANGES §8.6). */
export default {
  id: 'plan',
  /** @param {HTMLElement} root the #view outlet @param {object} ctx app context */
  mount(root, ctx) {
    current?.destroy();
    current = new PlanView(root, ctx);
  },
  unmount() {
    current?.destroy();
    current = null;
  },
};

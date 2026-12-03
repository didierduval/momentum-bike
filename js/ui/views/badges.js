// Badges page (#/badges, UX §5.6.1 and §7.30, ARCHITECTURE §10 D26): a sub-page of Progress with a back button (the
// tab bar stays, Progress current). The count and a one-line lead, then one card per badge group: the badges earned —
// medal, name, the date of the ride that earned it; a tap opens that ride, and Back from it returns to the same place
// on the page — and the next badge with a progress bar, or the line that every badge of the group is earned. Words
// from js/ui/badges.js, maths from js/ride/badges.js; the view reaches the app only through `ctx` and redraws when a
// ride is saved, deleted or updated, or the units change.

import { isNum } from '../../core/format.js';
import { badgePageModel, medal } from '../badges.js';
import { t } from '../strings.js';

/**
 * Back from a ride opened from a badge within this long → the page opens where it was, not at the top (UX §5.6.1;
 * the same 10 minutes as History's return from a ride).
 */
export const BADGES_RETURN_MS = 10 * 60 * 1000;

// Where the page was when one of its badges opened a ride; the next Badges page uses it once.
const memory = { top: 0, at: null };

/**
 * Scroll position a new Badges page starts at (UX §5.6.1): where the page was when one of its badges opened a ride,
 * when that was less than BADGES_RETURN_MS ago (the rider came Back from that ride), else the top.
 * @param {{ top?: number, at?: number|null }|null} mem
 * @param {number} now epoch ms
 * @returns {number}
 */
export function badgesStartTop(mem, now) {
  const age = isNum(mem?.at) && isNum(now) ? now - mem.at : NaN;
  return isNum(mem?.top) && mem.top > 0 && age >= 0 && age < BADGES_RETURN_MS ? mem.top : 0;
}

class BadgesView {
  constructor(root, ctx) {
    this.root = root;
    this.ctx = ctx;
    this.alive = true;
    this.rides = [];
    this.loaded = false;
    this.offs = [];
    this.restoreTop = badgesStartTop(memory, Date.now());
    memory.at = null;   // used once: the visit after it starts at the top again
    this.build();
    const ev = ctx.events;
    if (ev?.on) {
      for (const type of ['ride-saved', 'ride-deleted', 'ride-updated']) this.offs.push(ev.on(type, () => this.load()));
      this.offs.push(ev.on('settings', () => { if (this.loaded) this.render(); }));
    }
    this.load();
  }

  get h() { return this.ctx.dom.h; }

  build() {
    const { h } = this;
    this.body = h('div', { class: 'page__body' });
    const back = () => this.ctx.router.back();   // the router falls back to the parent route (#/progress)
    // A third, empty grid cell keeps the title centred between the back button and the right edge (as Diagnostics).
    this.page = h('div', { class: 'page' },
      h('header', { class: 'topbar' },
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('common.back'), onClick: back },
          this.ctx.dom.icon('arrow-left')),
        h('h1', { class: 'topbar__title' }, t('badge.title')),
        h('div', { class: 'topbar__actions' })),
      this.body);
    this.ctx.dom.clear(this.root);
    this.root.append(this.page);
  }

  async load() {
    let rides = [];
    try {
      rides = await this.ctx.db.rides.list();
    } catch (err) {
      console.warn('[badges]', err);
    }
    if (!this.alive) return;
    this.rides = Array.isArray(rides) ? rides : [];
    this.loaded = true;
    this.render();
  }

  render() {
    const { h } = this;
    const top = this.restoreTop || this.page.scrollTop;   // the first render after Back from a badge's ride: that place
    this.restoreTop = 0;
    const units = this.ctx.settings?.units === 'imperial' ? 'imperial' : 'metric';
    const bike = this.ctx.settings?.activities?.bike !== false;   // 2.7.0: Workouts and Reps show without a bike
    const m = badgePageModel(this.rides, { units, now: Date.now(), bike });
    this.ctx.dom.clear(this.body);
    this.body.append(
      h('div', { class: 'badges-lead' }, h('p', { class: 'badges-lead__count' }, m.count),
        h('p', { class: 'badges-lead__text' }, t('badge.lead'))),
      ...m.groups.map((g) => this.group(g)));
    this.page.scrollTop = top;
  }

  group(g) {
    const { h } = this;
    const dom = this.ctx.dom;
    const titleId = `badges-${g.id}`;
    const grid = g.earned.length > 0 && h('ul', { class: 'badges-group__grid' }, g.earned.map((b) => h('li', null,
      h('button', { class: 'badges-tile', type: 'button', 'aria-label': b.aria,
        onClick: () => this.openRide(b.rideId) },
        medal(dom, g.icon),
        h('span', { class: 'badges-tile__label' }, b.label),
        h('span', { class: 'badges-tile__date' }, b.date)))));
    const next = g.next && h('div', { class: 'badges-next' },
      medal(dom, g.icon, true),
      h('div', { class: 'badges-next__main' },
        h('span', { class: 'overline' }, t('badge.next')),
        h('span', { class: 'badges-next__label' }, g.next.label),
        h('div', { class: 'goalbar__track', 'aria-hidden': 'true' },
          h('div', { class: 'goalbar__fill', style: { '--p': g.next.fraction.toFixed(3) } })),
        h('span', { class: 'badges-next__progress' }, g.next.progress)));
    const done = g.done && h('p', { class: 'dq badges-group__done' }, dom.icon('check'), h('span', null, g.done));
    return h('section', { class: 'card badges-group', 'aria-labelledby': titleId },
      h('header', { class: 'card__head' }, h('h2', { class: 'card__title', id: titleId }, g.title),
        h('span', { class: 'badges-group__count' }, g.count)),
      grid, next, done);
  }

  openRide(id) {
    if (!id) return;
    memory.top = this.page.scrollTop;
    memory.at = Date.now();
    this.ctx.router.go(`#/ride/${encodeURIComponent(id)}`);
  }

  destroy() {
    if (!this.alive) return;
    this.alive = false;
    for (const off of this.offs.splice(0)) {
      try { off?.(); } catch { /* already gone */ }
    }
    this.page.remove();
  }
}

let active = null;

export default {
  id: 'badges',
  /**
   * @param {HTMLElement} root view outlet
   * @param {object} ctx app context
   */
  mount(root, ctx) {
    active?.destroy();
    active = new BadgesView(root, ctx);
  },
  unmount() {
    active?.destroy();
    active = null;
  },
};

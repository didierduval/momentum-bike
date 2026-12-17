// The Today page (#/today, 4.0, ARCHITECTURE §10 D61, docs/health/README.md): the app's start page. The day at a glance
// in groups — Move (Up next with its Start, the week), Eat & drink (Food, Water, Fasting, Supplements), Body (Weight,
// Measurements, Height) and the AI coach — each tracker a tile (js/ui/tile.js) that opens its page and logs with one tap; then All
// features, every place of the app by group (js/core/feature-map.js). "Edit" chooses the tiles and their order
// (settings.health.tiles): the groups stand in the order of their first tile. Everything redraws in place on the
// tiles' events, every half minute and at midnight.

import { clear, h, icon } from '../dom.js';
import { t } from '../strings.js';
import { FEATURE_GROUPS, featuresOf } from '../../core/feature-map.js';
import { machinesPlace } from '../machine-tabs.js';   // 4.0.1 (D63)
import { TODAY_TILES, todayTiles } from '../../core/health-settings.js';
import { isMinor } from '../../core/health-age.js';
import { createHubCards } from '../hub-cards.js';
import { headButton, pageHead } from '../page-head.js';
import { listEditor } from '../screen-sheets.js';
import { createTile } from '../tile.js';
import { TILES } from '../tiles/index.js';
import { createUpNext } from '../up-next.js';
import { greetDate, greetDateShort } from './ride-home.js';

/** The tiles' clock: a running fast, a new day. */
const CLOCK_MS = 30_000;
/** A tile's group; 'week' is Today's own Move block. */
const groupOf = (id) => (id === 'week' ? 'move' : TILES[id].group);

/**
 * The groups Today shows, in the order of their first tile, with the tiles that have something for this rider.
 * @param {object} ctx @param {{ now: number, records: object[] }} env
 * @returns {{ group: string, tiles: string[] }[]}
 */
export function todayGroups(ctx, env) {
  const out = [];
  for (const { id, on } of todayTiles(ctx.settings)) {
    if (!on || (id !== 'week' && TILES[id].shown && !TILES[id].shown(ctx, env))) continue;
    const group = groupOf(id);
    const have = out.find((g) => g.group === group);
    if (have) have.tiles.push(id);
    else out.push({ group, tiles: [id] });
  }
  return out;
}

/** "Edit": which tiles Today shows, and their order. @param {object} ctx */
export function openTilesSheet(ctx) {
  const S = () => ctx.settings;
  const list = listEditor({ known: TODAY_TILES.filter((id) => (id !== 'coach' || !isMinor(S(), Date.now()))
    && (id !== 'friends' || TILES.friends.shown(ctx))),   // 4.12 (D76)
    get: () => todayTiles(S()).filter((x) => x.on).map((x) => x.id),
    set: (on) => {
      const all = todayTiles(S()).map((x) => x.id);
      return ctx.saveSettings({ health: { tiles: { order: [...on, ...all.filter((id) => !on.includes(id))],
        off: all.filter((id) => !on.includes(id)) } } });
    },
    name: (id) => t(id === 'week' ? 'today.tile.week' : TILES[id].title), min: 1, label: t('today.edit'), fk: 'tiles' });
  return ctx.ui.sheet(h('div', { class: 'scr-sheet' }, h('p', { class: 'sheet__lead' }, t('today.edit.lead')), list.el),
    { title: t('today.edit') });
}

let current = null;

class TodayView {
  constructor(root, ctx) {
    this.root = root;
    this.ctx = ctx;
    this.alive = true;
    this.offs = [];
    this.tiles = new Map();
    this.env = { now: Date.now(), records: [] };
    this.layout = '';
    this.hub = createHubCards(ctx, { place: 'today' });   // one notice at a time, the week in one row
    this.upNext = createUpNext(ctx, { where: 'today' });
    this.dateEl = h('span', { class: 'greet__date', dataset: { short: greetDateShort(this.env.now) } }, greetDate(this.env.now));
    this.body = h('div', { class: 'page__body dayp' });
    this.page = h('div', { class: 'page' },
      pageHead(ctx, { title: t('today.pageTitle'), over: this.dateEl,
        actions: [headButton('edit', t('today.edit'), () => openTilesSheet(ctx), 'tiles-edit')] }),
      this.body);
    clear(root).append(this.page);
    const types = new Set(['settings', 'library', 'day', ...Object.values(TILES).flatMap((x) => x.events)]);
    for (const type of types) this.offs.push(ctx.events.on(type, () => this.refresh()));
    for (const type of ['ride-saved', 'ride-deleted', 'ride-updated']) this.offs.push(ctx.events.on(type, () => this.loadRecords()));
    const clock = setInterval(() => this.refresh(), CLOCK_MS);
    this.offs.push(() => clearInterval(clock));
    // 4.16.1: back on the page after hours: right at once, not with the clock's next look
    const shown = () => { if (document.visibilityState === 'visible') this.refresh(); };
    document.addEventListener('visibilitychange', shown);
    this.offs.push(() => document.removeEventListener('visibilitychange', shown));
    this.refresh();
    this.loadRecords();
  }

  async loadRecords() {
    let list = [];
    try {
      list = await this.ctx.db?.rides?.list?.() ?? [];
    } catch (err) {
      console.warn('[today] records', err);
    }
    if (!this.alive) return;
    this.env.records = Array.isArray(list) ? list : [];
    this.hub.update(this.env.records);
    this.refresh();
  }

  /** Everything at this moment: the page is built again only when its groups or tiles changed. */
  refresh() {
    if (!this.alive) return;
    this.env = { ...this.env, now: Date.now() };
    const date = greetDate(this.env.now);
    if (this.dateEl.textContent !== date) {
      this.dateEl.textContent = date;
      this.dateEl.dataset.short = greetDateShort(this.env.now);
    }
    this.hub.tick();
    const groups = todayGroups(this.ctx, this.env);
    const layout = JSON.stringify([groups, FEATURE_GROUPS.map((g) => this.places(g))]);
    if (layout !== this.layout) {
      this.layout = layout;
      this.draw(groups);
    }
    for (const tile of this.tiles.values()) tile.update(this.env);
  }

  draw(groups) {
    const fk = this.page.contains(document.activeElement) ? document.activeElement.dataset?.fk : null;
    const top = this.page.scrollTop;
    this.tiles.clear();
    this.body.replaceChildren(this.hub.cards, ...groups.map((g) => this.group(g)), this.launcher());
    this.page.scrollTop = top;
    if (fk) this.page.querySelector(`[data-fk="${CSS.escape(fk)}"]`)?.focus?.({ preventScroll: true });
  }

  group({ group, tiles }) {
    const id = `today-${group}`;
    const made = tiles.filter((x) => x !== 'week').map((x) => {
      const tile = createTile(this.ctx, TILES[x]);
      this.tiles.set(x, tile);
      return tile.el;
    });
    return h('section', { class: ['dayp__group', `dayp__group--${group}`], 'aria-labelledby': id },
      h('h2', { class: 'overline dayp__title', id }, t(`today.group.${group}`)),
      tiles.includes('week') && [this.upNext.el, this.hub.week],
      made.length > 0 && h('div', { class: 'dtiles' }, made));
  }

  /** A group's places as All features shows them (4.0.1: Machines opens the machine shown last, with its icon). */
  places(group) {
    return featuresOf(group, this.ctx.settings).filter((f) => f.id !== 'coach' || !isMinor(this.ctx.settings, this.env.now))
      .map((f) => ({ id: f.id, icon: f.icon, href: f.href, name: t(f.label),
        ...(f.id === 'machines' ? machinesPlace(this.ctx.settings) : null) }));
  }

  /** All features: every place of the app the rider uses, by group. */
  launcher() {
    return h('section', { class: 'dayp__group launch', 'aria-labelledby': 'today-all' },
      h('h2', { class: 'overline dayp__title', id: 'today-all' }, t('today.all')),
      h('div', { class: 'card launch__card' }, FEATURE_GROUPS.map((g) => {
        const places = this.places(g);
        return places.length > 0 && h('div', { class: 'launch__group', role: 'group', 'aria-label': t(`today.group.${g}`) },
          h('p', { class: 'launch__name', 'aria-hidden': 'true' }, t(`today.group.${g}`)),
          h('div', { class: 'launch__grid' }, places.map((f) => h('a', { class: ['launch__item', `fam-${f.id}`], href: f.href,
            dataset: { fk: `go-${f.id}` } },
          h('span', { class: 'launch__ic', 'aria-hidden': 'true' }, icon(f.icon)),
          h('span', { class: 'launch__label' }, f.name)))));
      })));
  }

  destroy() {
    this.alive = false;
    for (const off of this.offs.splice(0)) off();
    this.upNext.destroy();
    this.hub.destroy();
  }
}

/** View module (CONTRACT_CHANGES §8.6). */
export default {
  id: 'today',
  /** @param {HTMLElement} root the #view outlet @param {object} ctx app context */
  mount(root, ctx) {
    current?.destroy();
    current = new TodayView(root, ctx);
  },
  unmount() {
    current?.destroy();
    current = null;
  },
};

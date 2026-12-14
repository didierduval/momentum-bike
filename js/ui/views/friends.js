// Friends (#/friends, 4.12.0, ARCHITECTURE §10 D76, UX §7.84): four pages side by side — the feed, the people, the challenges,
// the groups (?tab=people|challenges|groups). Before anybody took part it shows one thing to try and one door. On top of the
// feed stand the friends who train now: a tap cheers them on. Everything comes from ctx.social, the demo or the server; while
// the page is open it asks again now and then (no push service). The sheets: js/ui/social-sheets.js, the pieces: social-parts.js.

import { clear, h, icon } from '../dom.js';
import { t } from '../strings.js';
import { barActions, headButton } from '../page-head.js';
import { subTabs } from '../sub-tabs.js';
import { segControl } from '../controls.js';
import { openSignInSheet } from '../account.js';
import { friendChallengeRows } from '../friend-challenge.js';
import { KIND_ICON, METRIC_ICON, REACH_ICON, challengeTime, challengeValue, faceEmoji } from '../../core/social.js';
import { act, face, faces, failed, groupIcon, kindWord, nameOf, shareView, tableView, togetherView } from '../social-parts.js';
import {
  openAddFriend, openAudienceSheet, openChallengeSheet, openCheerSheet, openCommentsSheet, openGroupSheet, openJoinSheet, openMeSheet,
  openNewChallenge, openNewGroup, openPersonSheet, openPickSheet, openShareMenu, personRow, whenWords, yesNo,
} from '../social-sheets.js';
import { shareable } from '../social-share.js';

const TABS = Object.freeze({ feed: 'feed', people: 'friends', challenges: 'public-challenges', groups: 'groups' });
/** While the page is open the server is asked again this often; the demo answers more often (its people react in seconds). */
const ASK_MS = Object.freeze({ demo: 3000, real: 30_000 });

let view = null;

class FriendsView {
  constructor(root, ctx, query) {
    this.ctx = ctx;
    this.soc = ctx.social;
    this.tab = Object.hasOwn(TABS, query.tab) ? query.tab : 'feed';
    this.from = 'people';   // the feed: my people, or everybody
    this.alive = true;
    this.offs = [];
    this.data = {};
    this.told = '';
    this.body = h('div', { class: ['page__body', 'social'] });
    this.page = h('div', { class: 'page' });
    clear(root).append(this.page);
    this.offs.push(ctx.events.on('social', (p) => { if (p?.what !== 'tick' && p?.what !== 'glance') this.load(p?.what === 'all'); }));
    let who = ctx.cloud?.auth?.user()?.id;
    this.offs.push(ctx.events.on('cloud', () => {   // signed in or out meanwhile: another door
      const now = ctx.cloud?.auth?.user()?.id;
      if (now === who) return;
      who = now;
      if (this.soc.mode === 'off') this.load(true);
    }));
    this.load(true);
    this.beat();
  }

  /** Asks again while the page is shown; a sheet or a finger on the page is never disturbed: only what changed is drawn. */
  beat() {
    this.timer = setTimeout(async () => {
      if (!this.alive) return;
      if (document.visibilityState === 'visible' && this.soc.mode !== 'off') {
        this.ctx.events.emit('social', { what: 'tick', mode: this.soc.mode });
        await this.load(false);
      }
      if (this.alive) this.beat();
    }, ASK_MS[this.soc.mode] ?? 5000);
  }

  close() {
    this.alive = false;
    clearTimeout(this.timer);
    for (const off of this.offs.splice(0)) off();
  }

  get mode() { return this.soc.mode; }

  async load(head) {
    if (!this.alive) return;
    if (head || this.drawnFor !== `${this.mode}`) this.frame();
    if (this.mode === 'off') { await this.welcome(); return; }
    const mode = this.mode;
    try {
      const [live, main] = await Promise.all([this.tab === 'feed' || this.tab === 'people' ? this.soc.liveNow() : [], this.fetch(), this.soc.refresh()]);
      if (!this.alive || this.mode !== mode) return;
      this.data = { live, main };
      const told = JSON.stringify([this.data, this.soc.me, this.from]);
      if (told === this.told) return;
      this.told = told;
      this.draw();
    } catch (err) {
      if (!this.alive) return;
      if (!err?.code) console.error('[social] page', err);
      if (!this.told) this.body.replaceChildren(this.wrong(err));
    }
  }

  async fetch() {
    if (this.tab === 'feed') return this.soc.feed({ from: this.from });
    if (this.tab === 'people') return this.soc.circle();
    if (this.tab === 'groups') return this.soc.groups();
    const list = await this.soc.challenges();
    await this.send(list);
    return list;
  }

  /** My own numbers, worked out here, told to the challenges that run. */
  async send(list) {
    const records = await this.ctx.db.rides.list().catch(() => []);
    for (const c of list) {
      if (c.state !== 'in' || challengeTime(c, Date.now()).state !== 'on') continue;
      const v = challengeValue(c, records, Date.now());
      const mine = c.rows.find((r) => r.me);
      if (!mine || Math.abs(mine.v - v) < 0.05) continue;
      c.sum += v - mine.v;
      mine.v = v;
      await this.soc.challengeValue(c.id, v).catch((err) => console.warn('[social] value', err));
    }
  }

  wrong(err) {
    return h('div', { class: 'empty' }, h('p', null, t(err?.code === 'offline' ? 'soc.err.offline' : 'soc.err.failed')),
      h('button', { class: 'btn btn--ghost', type: 'button', onClick: () => this.load(true) }, icon('refresh'), t('common.tryAgain')));
  }

  /** The head, the pages side by side, and the body. */
  frame() {
    const { ctx, soc } = this;
    this.drawnFor = `${this.mode}`;
    this.told = '';
    const on = this.mode !== 'off';
    // 4.11's plans put a crown on what needs one (data-feat); without them it says nothing
    const add = { feed: ['plus', 'soc.share.title', () => this.pick()], people: ['user-plus', 'soc.add', () => openAddFriend(ctx)],
      challenges: ['plus', 'soc.ch.new', () => openNewChallenge(ctx), 'friends.challenges.create'], groups: ['plus', 'soc.group.new', () => openNewGroup(ctx), 'friends.groups.create'] }[this.tab];
    const plus = on && headButton(add[0], t(add[1]), add[2], 'soc-add');
    if (plus && add[3]) plus.dataset.feat = add[3];
    const tag = this.mode === 'demo' && h('div', { class: 'sdemo' }, icon('info'), h('span', null, t('soc.demo.tag')),
      h('button', { class: 'btn btn--ghost btn--sm', type: 'button', dataset: { fk: 'demo-end' }, onClick: () => soc.endDemo() }, t('soc.demo.end')));
    this.page.replaceChildren(h('header', { class: 'topbar' },
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('common.back'), onClick: () => ctx.router.back() }, icon('arrow-left')),
      h('h1', { class: 'topbar__title', tabindex: '-1' }, t('soc.title')), barActions(ctx, plus)),
    on ? subTabs(ctx, 'friends', TABS[this.tab]) : '', tag || '', this.body);
    this.body.replaceChildren(on ? h('span', { class: 'spinner social__wait', 'aria-hidden': 'true' }) : '');
  }

  // ---- nobody took part yet -------------------------------------------------------------------------------------------------

  async welcome() {
    const { ctx, soc } = this;
    const crowd = ['fox-1', 'panda-2', 'lion-3', 'penguin-4', 'rabbit-5', 'unicorn-6', 'turtle-7'].map((f) => h('span', { class: 'sface sface--l', dataset: { c: f.split('-')[1] } }, faceEmoji(f)));
    const demo = (first) => [h('button', { class: `btn ${first ? 'btn--primary btn--xl' : 'btn--ghost btn--block'}`, type: 'button', dataset: { fk: 'demo-start' },
      onClick: (e) => act(ctx, e.currentTarget, () => soc.startDemo()) }, icon('play'), t('soc.demo.try')), h('p', { class: 'swelcome__sub' }, t('soc.demo.sub'))];
    const ways = h('div', { class: 'swelcome__door' }, demo(true));
    this.body.replaceChildren(h('section', { class: 'swelcome' },
      h('div', { class: 'swelcome__crowd', 'aria-hidden': 'true' }, crowd),
      h('p', { class: 'swelcome__lead' }, icon('lock'), h('span', null, t('soc.off.lead'))), ways));
    const state = await soc.door(true).catch(() => 'soon');
    if (!this.alive || this.mode !== 'off') return;
    // real friends first as soon as there can be any; until then the demo, and "soon"
    const real = (fk, ic, word, onClick) => h('button', { class: 'btn btn--primary btn--xl', type: 'button', dataset: { fk }, onClick }, icon(ic), t(word));
    if (state === 'soon') ways.append(h('p', { class: 'swelcome__soon' }, icon('clock'), h('span', null, t('soc.door.soon'))));
    else ways.replaceChildren(state === 'signin' ? real('soc-signin', 'user', 'soc.door.signin', () => openSignInSheet(ctx, { native: ctx.native }))
      : real('soc-join', 'users', 'soc.door.join', () => openJoinSheet(ctx)), ...demo(false));
  }

  // ---- drawing ----------------------------------------------------------------------------------------------------------------

  draw() {
    const active = this.body.contains(document.activeElement) ? document.activeElement.dataset?.fk : null;
    const open = [...this.body.querySelectorAll('.sreact__all:not([hidden])')].map((el) => el.closest('[data-id]')?.dataset.id);
    const playing = [...this.body.querySelectorAll('video')].some((v) => !v.paused);
    if (playing) return;   // a video that plays is not torn away; the next round draws
    const top = this.page.scrollTop;
    this.body.replaceChildren(...[this[this.tab]()].flat(2).filter(Boolean));
    this.page.scrollTop = top;
    for (const id of open) {
      const el = this.body.querySelector(`[data-id="${CSS.escape(id ?? '')}"] .sreact__all`);
      if (el) el.hidden = false;
    }
    if (active) this.body.querySelector(`[data-fk="${CSS.escape(active)}"]`)?.focus({ preventScroll: true });
  }

  /** Me, then my friends who train now: "on the bike, 12 min", never where. */
  strip() {
    const { ctx, soc } = this;
    const asks = soc.me?.asks > 0;
    return h('div', { class: 'slive', role: 'group', 'aria-label': t('soc.live') },
      h('button', { class: 'slive__one', type: 'button', 'aria-label': t('soc.me.title'), dataset: { fk: 'me' }, onClick: () => openMeSheet(ctx) }, face(soc.me, { size: 'l' }), h('span', null, t('soc.me'))),
      asks && h('a', { class: 'slive__one', href: '#/friends?tab=people', 'aria-label': t('soc.asks.n', { n: soc.me.asks }) }, h('span', { class: 'sface sface--l sface--ask', 'aria-hidden': 'true' }, icon('user-plus'), h('b', { class: 'u-num' }, String(soc.me.asks))), h('span', null, t('soc.asks'))),
      this.data.live.map((l) => h('button', { class: 'slive__one', type: 'button', dataset: { fk: `live-${l.who.id}` }, 'aria-label': `${t('soc.cheer.title', { name: nameOf(l.who) })}, ${l.min} ${t('unit.min')}`, onClick: () => openCheerSheet(ctx, l) },
        face(l.who, { size: 'l', live: true }), h('span', null, icon(KIND_ICON[l.what] ?? 'activity'), `${l.min} ${t('unit.min')}`))));
  }

  feed() {
    const { ctx, soc } = this;
    const list = this.data.main;
    return [this.strip(),
      !soc.me?.minor && segControl({ label: t('soc.feed.from'), value: this.from, options: [{ value: 'people', label: t('soc.feed.people') }, { value: 'all', label: t('soc.aud.all') }],
        onPick: (v) => { this.from = v; this.told = ''; this.load(false); } }).el,
      list.length ? h('div', { class: 'sfeed' }, list.map((s) => shareView(ctx, s, {
        onWho: () => (s.mine ? openMeSheet(ctx) : openPersonSheet(ctx, s.who)),
        onMenu: () => openShareMenu(ctx, s),
        onAudience: () => openAudienceSheet(ctx, s),
        onComments: () => openCommentsSheet(ctx, s),
        onReact: async (kind) => { ctx.feedback?.tapBuzz?.(12); if (await act(ctx, null, () => soc.react(s.id, kind))) this.load(false); },
      })), list.length === 20 && h('button', { class: 'btn btn--ghost btn--block', type: 'button', onClick: (e) => this.more(e.currentTarget) }, icon('chevron-down'), t('soc.more')))
        : h('div', { class: 'empty' }, h('p', null, t('soc.feed.none')), h('button', { class: 'btn btn--primary', type: 'button', onClick: () => this.pick() }, icon('plus'), t('soc.share.title')))];
  }

  async more(button) {
    const next = await act(this.ctx, button, () => this.soc.feed({ from: this.from, before: this.data.main.at(-1).at }));
    if (!Array.isArray(next)) return;
    this.data.main = [...this.data.main, ...next];
    this.draw();
  }

  people() {
    const { ctx, soc } = this;
    const c = this.data.main;
    const live = new Map(this.data.live.map((l) => [l.who.id, l]));
    const say = async (fn) => { if (await act(ctx, null, fn)) { this.told = ''; this.load(false); } };
    const fold = (key, list, end = null) => list.length > 0 && h('details', { class: 'sfold', open: list.length < 6 }, h('summary', null, h('span', null, t(key)), h('span', { class: 'u-num' }, String(list.length))),
      h('div', { class: 'list' }, list.map((w) => personRow(ctx, w, { sub: w.wait ? t('soc.asked') : null, end: end?.(w) }))));
    const me = personRow(ctx, soc.me, { onClick: () => openMeSheet(ctx), end: icon('chevron-right', 'list-row__chev') });
    const add = () => h('button', { class: 'btn btn--primary', type: 'button', dataset: { fk: 'add-friend' }, onClick: () => openAddFriend(ctx) }, icon('user-plus'), t('soc.add'));
    return [(c.asks.length > 0 || c.followAsks.length > 0) && h('div', { class: 'list sasks' },
      c.asks.map((w) => personRow(ctx, w, { sub: t('soc.asks.friend'), end: yesNo(() => say(() => soc.friend(w.id, 'yes')), () => say(() => soc.friend(w.id, 'no'))) })),
      c.followAsks.map((w) => personRow(ctx, w, { sub: t('soc.asks.follow'), end: yesNo(() => say(() => soc.follow(w.id, 'yes')), () => say(() => soc.follow(w.id, 'drop'))) }))),
    h('div', { class: 'list' }, me, c.friends.map((w) => {
      const l = live.get(w.id);
      return personRow(ctx, w, { live: Boolean(l), sub: l ? `${kindWord(l.what)}, ${l.min} ${t('unit.min')}` : null,
        end: l && h('button', { class: 'btn btn--ghost btn--sm scheer__go', type: 'button', 'aria-label': t('soc.cheer.title', { name: w.name }), dataset: { feat: 'friends.cheers' },
          onClick: () => openCheerSheet(ctx, l) }, h('span', { 'aria-hidden': 'true' }, '📣')) });
    })),
    !c.friends.length && h('div', { class: 'empty' }, h('p', null, t('soc.friends.none')), add()),
    fold('soc.asked', c.asked), fold('soc.followers', c.followers), fold('soc.following', c.following)];
  }

  groups() {
    const { ctx } = this;
    const list = this.data.main;
    return [list.length ? h('div', { class: 'list' }, list.map((g) => h('button', { class: 'list-row', type: 'button', dataset: { fk: `g-${g.id}` }, onClick: () => openGroupSheet(ctx, g) }, groupIcon(g.icon),
      h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, g.name)), faces(g.people, 4), icon('chevron-right', 'list-row__chev')))) : h('div', { class: 'empty' }, h('p', null, t('soc.groups.none')),
      h('button', { class: 'btn btn--primary', type: 'button', dataset: { fk: 'new-group', feat: 'friends.groups.create' }, onClick: () => openNewGroup(ctx) }, icon('plus'), t('soc.group.new')))];
  }

  challenges() {
    const { ctx, soc } = this;
    const list = this.data.main;
    const say = async (fn) => { if (await act(ctx, null, fn)) { this.told = ''; this.load(false); } };
    const card = (c) => {
      const time = challengeTime(c, Date.now());
      const head = h('button', { class: 'sch__head', type: 'button', dataset: { fk: `c-${c.id}` }, 'aria-haspopup': 'dialog', onClick: () => openChallengeSheet(ctx, c) },
        h('span', { class: 'sch__ic', 'aria-hidden': 'true' }, icon(METRIC_ICON[c.metric])),
        h('span', { class: 'sch__text' }, h('strong', null, c.name), h('span', { class: 'sch__meta' }, icon(REACH_ICON[c.reach]), h('span', null, whenWords(time)))),
        h('span', { class: 'sch__n u-num' }, icon('users'), String(c.n)));
      return h('article', { class: 'card sch', dataset: { id: c.id, reach: c.reach } }, head,
        time.state === 'on' && h('span', { class: 'sch__time', 'aria-hidden': 'true' }, h('span', { style: { width: `${time.part * 100}%` } })),
        c.state === 'asked' && h('div', { class: 'sch__ask' }, face(c.owner, { size: 's' }), h('span', null, t('soc.ch.asked', { name: nameOf(c.owner) })),
          yesNo(() => say(() => soc.challengeJoin(c.id)), () => say(() => soc.challengeLeave(c.id)))),
        togetherView(c), c.state === 'in' && tableView(c, { most: 3 }),
        c.state === 'out' && time.state !== 'over' && h('button', { class: 'btn btn--ghost btn--block', type: 'button', dataset: { fk: `join-${c.id}`, feat: 'friends.challenges' }, onClick: () => say(() => soc.challengeJoin(c.id)) }, icon('plus'), t('soc.ch.join')));
    };
    const links = friendChallengeRows(ctx);   // 2.3.2: those made by link stay what they were
    return [list.map(card), !list.length && h('div', { class: 'empty' }, h('p', null, t('soc.ch.none')),
      h('button', { class: 'btn btn--primary', type: 'button', dataset: { fk: 'new-challenge', feat: 'friends.challenges.create' }, onClick: () => openNewChallenge(ctx) }, icon('plus'), t('soc.ch.new'))),
      links.length > 0 && h('section', { class: 'ssec' }, h('h2', { class: 'overline' }, t('soc.ch.links')), h('div', { class: 'list' }, links))];
  }

  // ---- what can be shared ---------------------------------------------------------------------------------------------------------

  /** The last activities, the newest badges, this week's goal. */
  async pick() {
    const { ctx } = this;
    try { openPickSheet(ctx, await shareable(ctx)); } catch (err) { failed(ctx, err); }
  }
}

export default {
  id: 'friends',
  mount(root, ctx, { query = {} } = {}) {
    view?.close();
    view = new FriendsView(root, ctx, query);
    if (ctx.social.mode === 'off') return;
    if (query.open === 'me') openMeSheet(ctx);   // from the search: cheers
    if (query.open === 'share') view.pick();   // a picture, a video
  },
  unmount() {
    view?.close();
    view = null;
  },
};

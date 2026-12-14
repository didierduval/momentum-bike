// A challenge's page (#/challenge/<id>, 2.3.2 H2; PLAN §7.5, UX_SPEC §9.30): its name, "1–7 Dec · 3 days left",
// what counts and how it works; your card ("You · 42 reps so far", a bar with the 50 / 75 / 100 % medal marks for a
// goal); STANDINGS (you as of today from this phone's own history, then each friend's value as they shared it, "as of
// Wed 2 Dec"; equal values share a rank; a goal row names its medal); "Self-reported: each phone counts its own and
// shares it."; Send my result and Share challenge (js/ui/friend-challenge.js send sheet); the ⋯ holds Leave challenge
// (asked first). `?send=c` (from Create and share) opens the challenge's send sheet over the page. Parent: #/workouts.

import { t } from '../strings.js';
import { challengeProgress, findEntry, leaveChallenge, standings } from '../../core/friend-challenge.js';
import { datesText, dayText, friendName, measureText, modeText, openSendSheet, standingsPicture, stateText,
  valueText } from '../friend-challenge.js';
import { historySettled } from './workout.js';
import { barActions } from '../page-head.js';   // 4.6 (D69): the magnifier

let current = null;

class ChallengeView {
  constructor(root, ctx, params) {
    this.root = root;
    this.ctx = ctx;
    this.id = typeof params?.id === 'string' ? params.id : '';
    this.query = params?.query && typeof params.query === 'object' ? { ...params.query } : {};
    this.alive = true;
    this.records = null;
    this.offs = [];
    this.closers = new Set();
    this.build();
    this.render();
    const ev = ctx.events;
    if (typeof ev?.on === 'function') this.offs.push(ev.on('library', () => this.render()));
    this.load();
  }

  get h() { return this.ctx.dom.h; }

  icon(name, cls) { return this.ctx.dom.icon(name, cls); }

  entry() { return findEntry(this.ctx.library?.get?.()?.challenges ?? [], this.id); }

  build() {
    const { h } = this;
    this.body = h('div', { class: 'page__body fch-body' });
    this.menuBtn = h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('wt.menu'), 'aria-haspopup': 'dialog',
      dataset: { fk: 'fch-menu' }, onClick: () => this.openMenu() }, this.icon('more'));
    this.page = h('div', { class: 'page fch' },
      h('header', { class: 'topbar' },
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('common.back'),
          onClick: () => this.ctx.router.back() }, this.icon('arrow-left')),
        h('span', { class: 'topbar__title', 'aria-hidden': 'true' }),
        barActions(this.ctx, this.menuBtn)),
      this.body);
    this.root.replaceChildren(this.page);
  }

  async load() {
    let rides = [];
    try {
      rides = await this.ctx.db?.rides?.list?.();
    } catch (err) {
      console.warn('[challenge] records not readable', err);
    }
    if (!this.alive) return;
    this.records = Array.isArray(rides) ? rides : [];
    this.render();
    if (this.query.send === 'c') {
      const entry = this.entry();
      if (entry) this.send('c', entry, { deepLink: true });
    }
  }

  progress(entry) {
    return challengeProgress(entry.def, this.records ?? [], { now: Date.now() });
  }

  render() {
    if (!this.alive) return;
    const { h } = this;
    const entry = this.entry();
    this.menuBtn.hidden = !entry;
    if (!entry) {
      this.body.replaceChildren(h('h1', { class: 'fch-title', tabindex: '-1' }, t('fch.title')),
        h('p', { class: 'wt-empty' }, t('fch.missing')));
      return;
    }
    const def = entry.def;
    const p = this.progress(entry);
    const loaded = this.records !== null;
    const parts = [
      h('h1', { class: 'fch-title', tabindex: '-1' }, def.n),
      h('p', { class: 'fch-line u-num' }, `${datesText(def)} · ${stateText(def, p.today)}`),
      h('p', { class: 'fch-line' }, `${measureText(def)} · ${modeText(def)}`),
      this.youCard(def, p, loaded),
      h('h2', { class: 'overline fch-sec' }, t('fch.standings')),
      this.table(entry, p, loaded),
      h('p', { class: 'share-hint fch-self' }, t(entry.friends?.length ? 'fch.self' : 'fch.aloneHint')),
      h('div', { class: 'fch-actions' },
        h('button', { class: 'btn btn--primary btn--block', type: 'button', disabled: !loaded, dataset: { fk: 'fch-result' },
          onClick: () => this.send('r', entry) }, this.icon('share'), t('fch.send')),
        h('button', { class: 'btn btn--ghost btn--block', type: 'button', dataset: { fk: 'fch-share' },
          onClick: () => this.send('c', entry) }, t('fch.share'))),
    ];
    this.body.replaceChildren(...parts);
  }

  youCard(def, p, loaded) {
    const { h } = this;
    const value = loaded ? valueText(def, p.value) : '…';
    const card = h('div', { class: 'card fch-you' },
      h('p', { class: 'fch-you__head u-num' }, h('strong', null, t('fch.you')), ' · ',
        t('fch.youSoFar', { value })));
    if (p.pct !== null) {
      const fill = h('span', { class: 'fch-bar__fill' });
      fill.style.width = `${Math.round((loaded ? p.pct : 0) * 100)}%`;
      const marks = def.md === 'goal' ? [50, 75].map((n) => {
        const m = h('span', { class: 'fch-bar__mark', 'aria-hidden': 'true' });
        m.style.left = `${n}%`;
        return m;
      }) : [];
      card.append(h('div', { class: 'fch-bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100',
        'aria-valuenow': String(Math.round((loaded ? p.pct : 0) * 100)), 'aria-label': t('fch.you') }, fill, ...marks));
    }
    if (loaded && p.medal) card.append(h('p', { class: 'fch-medal' }, this.icon('medal'), t(`fch.medal.${p.medal}`)));
    return card;
  }

  table(entry, p, loaded) {
    const { h } = this;
    const rows = standings(entry, p).map((r) => h('li', { class: ['fch-st', r.you && 'fch-st--you'] },
      h('span', { class: 'fch-st__rank u-num' }, String(r.rank)),
      h('span', { class: 'fch-st__main' },
        h('span', { class: 'fch-st__name' }, r.you ? t('fch.you') : friendName(r.by)),
        h('span', { class: 'fch-st__sub' }, r.d === p.today ? t('fch.today') : t('fch.asOf', { date: dayText(r.d) }),
          r.medal ? ` · ${t(`fch.medal.${r.medal}`)}` : '')),
      h('span', { class: 'fch-st__value u-num' }, r.you && !loaded ? '…' : valueText(entry.def, r.v))));
    return h('ol', { class: 'fch-table' }, rows);
  }

  send(kind, entry, { deepLink = false } = {}) {
    const ctx = this.ctx;
    const value = kind === 'r' ? this.progress(entry).value : 0;
    let close = null;
    close = openSendSheet(ctx, { kind, entry, value, onClose: () => {
      this.closers.delete(close);
      if (deepLink && this.alive) ctx.router.go(`#/challenge/${encodeURIComponent(this.id)}`, { replace: true });
    } });
    if (typeof close === 'function') this.closers.add(close);
  }

  openMenu() {
    const { h } = this;
    const ctx = this.ctx;
    const entry = this.entry();
    if (!entry) return;
    let close = () => {};
    const row = (fk, iconName, label, onClick, danger = false) => h('button', { class: ['list-row', danger && 'list-row--danger'],
      type: 'button', dataset: { fk }, onClick: () => {
        close('done');
        onClick();
      } }, this.icon(iconName, 'list-row__ic'), h('span', { class: 'list-row__main' },
      h('span', { class: 'list-row__title' }, t(label))));
    close = (ctx.ui?.sheet ?? ctx.dom.sheet)(h('div', { class: 'list' },
      row('fch-menu-share', 'share', 'fch.share', () => this.send('c', entry)),
      row('fch-menu-picture', 'image', 'spic.standings', () => this.picture(entry)),
      row('fch-menu-leave', 'trash', 'fch.leave', () => this.leave(entry), true)),
    { title: entry.def.n, cls: 'sheet--wp-menu' });
    if (typeof close === 'function') this.closers.add(close);
  }

  /** 2.3.3: the standings as a picture (shared as a PNG, else downloaded). */
  async picture(entry) {
    const ctx = this.ctx;
    try {
      const [{ shareListPicture }, { standingsPictureModel }] = await Promise.all([import('../ride-picture.js'),
        import('../share-picture-layout.js')]);
      const p = this.progress(entry);
      await shareListPicture(ctx, () => standingsPictureModel(standingsPicture(entry, p, standings(entry, p))));
    } catch (err) {
      console.warn('[challenge] picture not made', err);
      ctx.ui?.toast?.(t('err.generic'), { kind: 'error' });
    }
  }

  async leave(entry) {
    const ctx = this.ctx;
    const ok = await ctx.ui?.confirm?.({ title: t('fch.leaveConfirm', { name: entry.def.n }), body: t('fch.leaveBody'),
      okText: t('fch.leave'), danger: true });
    if (!ok || !this.alive) return;
    try {
      await ctx.library.update((lib) => {
        lib.challenges = leaveChallenge(lib.challenges, entry.def.id);
      });
    } catch (err) {
      console.warn('[challenge] not left', err);
      ctx.ui?.toast?.(t(err?.code === 'readonly' ? 'wt.kit.readonly' : 'err.generic'), { kind: 'error' });
      return;
    }
    ctx.ui?.toast?.(t('fch.left'));
    await historySettled();   // the question's own history step first
    if (this.alive) ctx.router.go('#/workouts', { replace: true });
  }

  destroy() {
    if (!this.alive) return;
    this.alive = false;
    for (const off of this.offs.splice(0)) {
      try { off?.(); } catch { /* gone */ }
    }
    for (const close of [...this.closers]) {
      try { close?.('unmount'); } catch { /* gone */ }
    }
    this.closers.clear();
  }
}

/** View module (CONTRACT_CHANGES §8.6). */
export default {
  id: 'challenge',
  /**
   * @param {HTMLElement} root the #view outlet
   * @param {object} ctx app context
   * @param {{ id?: string|null, query?: Record<string, string> }} [params] id: a challenge id ('c-…')
   */
  mount(root, ctx, params = {}) {
    current?.destroy();
    current = new ChallengeView(root, ctx, params);
  },
  unmount() {
    current?.destroy();
    current = null;
  },
};

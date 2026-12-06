// A session (2.4.2; #/combo/<id>, UX_SPEC §7.47, §9.36): bike and strength in one go. Its name (typed in place),
// "About 34 min · 2 parts", PARTS — each part a row with move up, move down and remove — "+ Add part" (2.16.0: a sheet
// that asks the kind first — Strength · Stretch · Yoga · Pilates · Bike · Outside — then that kind's workouts, a ride
// or bike workout, or a walk, run or ride outside and its time; no Bike without the bike), and Start
// session, which runs the parts in order (../combo-run.js). A session that cannot start says why: fewer than 2 parts,
// a workout no longer there, "Needs the bike", over 4 hours. The ⋯ menu: Share and QR code (2.4.4), Duplicate, Delete
// (with Undo). Rules and
// checks: js/core/combo.js. Writes go through ctx.library.update (kv 'library'.combos).

import { t } from '../strings.js';
import {
  COMBO_LIMITS, COMBO_RIDE_MINUTES, cleanComboName, duplicateCombo, movePart, putCombo, sessionStretches, stretchWorkout,
  validateCombo, validateOutdoorPart, validatePart,
} from '../../core/combo.js';
import { SPORTS, sportOf } from '../../outdoor/geo.js';
import { newStrengthId } from '../../core/strength.js';
import { isFull, putWorkout, uniqueName } from '../../core/strength-draft.js';
import { itemOfValue } from '../../core/my-plans.js';
import { bikeChoices, bikeOn, strengthChoices } from '../up-next.js';
import { combosOf, estimateText, partIcon, partMeta, partName, statusOf } from '../combo-run.js';

let current = null;

const WHY = Object.freeze({ tooFew: 'combo.why.tooFew', gone: 'combo.why.gone', needsBike: 'combo.why.needsBike',
  tooLong: 'combo.why.tooLong' });

/** 2.16.0: the kinds Add part asks for first; the four workout kinds are exercises.STYLES. */
const ADD_KINDS = Object.freeze(['strength', 'stretch', 'yoga', 'pilates', 'bike', 'outdoor']);
const WORKOUT_KINDS = new Set(['strength', 'stretch', 'yoga', 'pilates']);
/** The times an outdoor part offers, in minutes (the default 30). */
const OUTDOOR_MINUTES = Object.freeze([10, 15, 20, 30, 45, 60, 90, 120]);
const OUTDOOR_DEFAULT_MIN = 30;

/** The outdoor sport last used on #/outdoor (views/outdoor.js keeps it), else a walk. */
function lastSport() {
  try { return sportOf(globalThis.localStorage?.getItem('momentum.outdoorSport')); } catch { return 'walk'; }
}

class ComboView {
  constructor(root, ctx, params) {
    this.root = root;
    this.ctx = ctx;
    this.id = typeof params?.id === 'string' ? params.id : '';
    this.alive = true;
    this.offs = [];
    this.closers = new Set();
    this.build();
    this.render();
    const ev = ctx.events;
    if (typeof ev?.on === 'function') {
      this.offs.push(ev.on('library', () => this.render()), ev.on('settings', () => this.render()),
        ev.on('combo', () => this.render()));
    }
  }

  get h() { return this.ctx.dom.h; }

  icon(name, cls) { return this.ctx.dom.icon(name, cls); }

  combo() { return combosOf(this.ctx).find((c) => c?.id === this.id) ?? null; }

  track(close) {
    if (typeof close === 'function') this.closers.add(close);
    return close;
  }

  build() {
    const { h } = this;
    this.title = h('h1', { class: 'topbar__title', tabindex: '-1' }, t('combo.untitled'));
    this.menuBtn = h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('combo.menu'),
      'aria-haspopup': 'dialog', dataset: { fk: 'combo-menu' }, onClick: () => this.openMenu() }, this.icon('more'));
    this.body = h('div', { class: 'page__body wt-body combo' });
    this.nameInput = h('input', { class: 'input', id: 'combo-name', type: 'text', autocomplete: 'off',
      maxlength: String(COMBO_LIMITS.nameLength), dataset: { fk: 'combo-name' } });
    this.nameInput.addEventListener('change', () => this.rename(this.nameInput.value));
    this.page = h('div', { class: 'page wt combo-page' },
      h('header', { class: 'topbar' },
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('common.back'),
          onClick: () => this.ctx.router.back() }, this.icon('arrow-left')),
        this.title,
        h('div', { class: 'topbar__actions' }, this.menuBtn)),
      this.body);
    this.root.replaceChildren(this.page);
  }

  render() {
    if (!this.alive) return;
    const { h } = this;
    const ctx = this.ctx;
    const combo = this.combo();
    if (!combo) {
      this.title.textContent = t('combo.untitled');
      this.menuBtn.hidden = true;
      this.body.replaceChildren(h('p', { class: 'wt-empty' }, t('combo.notFound')));
      return;
    }
    this.menuBtn.hidden = false;
    this.title.textContent = combo.name || t('combo.untitled');
    if (globalThis.document?.activeElement !== this.nameInput) this.nameInput.value = combo.name;
    const status = statusOf(ctx, combo);
    const last = status.parts.length - 1;
    const iconBtn = (fk, name, label, onClick, disabled = false) => h('button', { class: 'icon-btn icon-btn--sm',
      type: 'button', 'aria-label': label, disabled: disabled || null, dataset: { fk }, onClick }, this.icon(name));
    const rows = status.parts.map((p, i) => {
      const name = p.blocked ? partName({ ...p.part, workout: null }) : partName({ item: p.part, workout: p.workout });
      return h('li', { class: 'list-row list-row--static combo-part', dataset: { fk: `combo-part-${i}` } },
        h('span', { class: 'combo-part__n u-num', 'aria-hidden': 'true' }, String(i + 1)),
        this.icon(partIcon(p), 'list-row__ic'),
        h('span', { class: 'list-row__main' },
          h('span', { class: 'list-row__title' }, p.blocked === 'gone' ? t('combo.gone') : name),
          h('span', { class: ['list-row__sub', p.blocked && 'combo-part__warn'] }, partMeta(ctx, p))),
        h('span', { class: 'combo-part__acts' },
          iconBtn(`combo-up-${i}`, 'arrow-up', t('combo.up', { n: i + 1 }), () => this.move(i, -1), i === 0),
          iconBtn(`combo-down-${i}`, 'arrow-down', t('combo.down', { n: i + 1 }), () => this.move(i, 1), i === last),
          iconBtn(`combo-remove-${i}`, 'close', t('combo.remove', { n: i + 1 }), () => this.removePart(i))));
    });
    const full = combo.parts.length >= COMBO_LIMITS.parts;
    const running = ctx.combo?.active === true;
    const canStart = !status.why && !running;
    const why = running ? 'combo.why.running' : status.why ? WHY[status.why] : null;
    this.body.replaceChildren(...[
      h('div', { class: 'field' }, h('label', { class: 'field__label', for: 'combo-name' }, t('combo.f.name')),
        this.nameInput),
      h('p', { class: 'combo-est', dataset: { fk: 'combo-est' } }, status.count
        ? t('combo.sub', { time: estimateText(status.sec), n: status.count }) : t('combo.empty')),
      h('section', { class: 'wt-sec', 'aria-labelledby': 'combo-parts' },
        h('div', { class: 'wt-sec__head' }, h('h2', { class: 'overline wt-sec__title', id: 'combo-parts' },
          t('combo.sec.parts'))),
        rows.length ? h('ol', { class: 'list combo-parts' }, rows)
          : h('p', { class: 'wt-empty' }, t(ctx.settings?.activities?.bike === false ? 'combo.noPartsNoBike'
            : 'combo.noParts')),
        full ? h('p', { class: 'dq' }, this.icon('info'), h('span', null, t('combo.partsFull')))
          : h('button', { class: 'btn btn--ghost btn--block wt-new', type: 'button', dataset: { fk: 'combo-add' },
            onClick: () => this.openAdd() }, this.icon('plus'), t('combo.add'))),
      !full && this.afterEl(status),
      why && h('p', { class: 'dq combo-why', dataset: { fk: 'combo-why' } }, this.icon('info'),
        h('span', null, t(why))),
      h('div', { class: 'sticky-cta' },
        h('button', { class: 'btn btn--primary btn--xl btn--block', type: 'button', disabled: canStart ? null : true,
          'aria-disabled': String(!canStart), dataset: { fk: 'combo-start' }, onClick: () => this.start() },
        this.icon('play', 'ic--fill'), t('combo.start'))),
    ].filter(Boolean));
  }

  /** 2.12.1 "Stretch at the end": the stretches this session's parts recommend, as one workout of yours, last. */
  afterEl(status) {
    const { h } = this;
    const ids = sessionStretches(status);
    if (!ids.length) return null;
    return h('section', { class: 'card combo-after', 'aria-labelledby': 'combo-after-title', dataset: { fk: 'combo-after' } },
      h('h2', { class: 'overline', id: 'combo-after-title' }, t('after.session.title')),
      h('p', { class: 'combo-after__sub' }, t('after.session.sub', { n: ids.length })),
      h('button', { class: 'btn btn--ghost btn--sm', type: 'button', dataset: { fk: 'combo-after-add' },
        onClick: () => this.addStretches(ids) }, this.icon('plus'), t('after.session.add')));
  }

  /** Save the stretches as a workout of yours (My workouts) and add it as the session's last part. */
  async addStretches(ids) {
    const ctx = this.ctx;
    const tag = ctx?.lang?.locale;
    const lang = typeof tag === 'string' && /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(tag) ? tag : 'en';
    let added = null, why = null;
    try {
      await ctx.library.update((lib) => {
        const mine = Array.isArray(lib.workouts) ? lib.workouts : [];
        const c = (lib.combos ?? []).find((x) => x?.id === this.id);
        if (!c || c.parts.length >= COMBO_LIMITS.parts) return;
        if (isFull(mine)) { why = 'after.session.full'; return; }
        const name = uniqueName(t('after.session.name', { name: c.name || t('combo.untitled') }), mine.map((w) => w?.name));
        const w = stretchWorkout(ids, { id: newStrengthId(Date.now(), mine.map((x) => x?.id)), name, lang });
        if (!w) return;
        lib.workouts = putWorkout(mine, w);
        const copy = structuredClone(c);
        copy.parts.push({ type: 'strength', id: w.id });
        copy.updatedAt = Date.now();
        lib.combos = putCombo(lib.combos, copy).list;
        added = w;
      });
    } catch (err) {
      console.warn('[session] stretches not added', err);
      ctx.ui?.toast?.(t(err?.code === 'readonly' ? 'wt.kit.readonly' : 'err.generic'), { kind: 'error' });
      return;
    }
    if (added) ctx.ui?.toast?.(t('after.session.added', { name: added.name }));
    else if (why) ctx.ui?.toast?.(t(why), { kind: 'error' });
  }

  start() {
    const combo = this.combo();
    if (combo) this.ctx.combo?.start?.(combo);
  }

  /** Change the session in the library (validated, updatedAt now). */
  async save(change) {
    const ctx = this.ctx;
    try {
      await ctx.library.update((lib) => {
        const list = lib.combos ?? [];
        const c = list.find((x) => x?.id === this.id);
        if (!c) return;
        const copy = structuredClone(c);
        change(copy);
        copy.updatedAt = Date.now();
        lib.combos = putCombo(list, copy).list;
      });
      return true;
    } catch (err) {
      console.warn('[session] not saved', err);
      ctx.ui?.toast?.(t(err?.code === 'readonly' ? 'wt.kit.readonly' : 'err.generic'), { kind: 'error' });
      return false;
    }
  }

  rename(value) {
    const name = cleanComboName(value);
    if (!name) {
      this.nameInput.value = this.combo()?.name ?? '';
      return;
    }
    this.save((c) => { c.name = name; });
  }

  move(i, by) {
    this.save((c) => { c.parts = movePart(c.parts, i, by); });
  }

  removePart(i) {
    this.save((c) => { c.parts = c.parts.filter((_, j) => j !== i); });
  }

  /**
   * "+ Add part" (2.16.0): the kind first — Strength · Stretch · Yoga · Pilates · Bike · Outside (no Bike without the
   * bike) — then what of that kind: one of its workouts (built-in, then yours), a ride or bike workout, or a walk, run
   * or ride outside and how long. Added at the end; the kind chosen is kept for the next Add part of this page.
   */
  openAdd() {
    const { h } = this;
    const ctx = this.ctx;
    const kinds = ADD_KINDS.filter((k) => k !== 'bike' || bikeOn(ctx));
    if (!kinds.includes(this.addKind)) this.addKind = kinds[0];
    const workouts = strengthChoices(ctx);
    const slot = h('div', { class: 'combo-addslot' });
    const err = h('p', { class: 'field__error', role: 'alert' });
    err.hidden = true;
    let pick = () => null;   // the part the fields say, or null
    const field = (id, labelKey, control) => h('div', { class: 'field' },
      h('label', { class: 'field__label', for: id }, t(labelKey)), control);
    const select = (id, options) => h('select', { class: 'input', id, dataset: { fk: id } }, options);
    const option = (value, label, selected = false) => h('option', { value, selected: selected || null }, label);
    const chips = h('div', { class: 'chips combo-kinds', role: 'group', 'aria-label': t('combo.f.kind') },
      kinds.map((k) => h('button', { class: 'chip', type: 'button', 'aria-pressed': 'false',
        dataset: { fk: `combo-kind-${k}`, kind: k }, onClick: () => show(k) }, t(`combo.k.${k}`))));
    const show = (kind) => {
      this.addKind = kind;
      err.hidden = true;
      for (const b of chips.children) b.setAttribute('aria-pressed', String(b.dataset.kind === kind));
      if (WORKOUT_KINDS.has(kind)) {
        const of = workouts.filter((w) => w.style === kind);
        if (!of.length) {
          pick = () => null;
          slot.replaceChildren(h('p', { class: 'dq', dataset: { fk: 'combo-none' } }, this.icon('info'),
            h('span', null, t('combo.none'))));
          return;
        }
        const sel = select('combo-what', of.map((w) => option(`s:${w.id}`, w.name)));
        pick = () => itemOfValue(sel.value);
        slot.replaceChildren(field('combo-what', 'combo.f.workout', sel));
      } else if (kind === 'bike') {
        const bikes = bikeChoices(ctx);
        const sel = select('combo-what', [
          h('optgroup', { label: t('myplan.group.ride') },
            COMBO_RIDE_MINUTES.map((n) => option(`r:${n * 60}`, t('myplan.ride', { n }), n === 30))),
          bikes.length > 0 && h('optgroup', { label: t('myplan.group.bike') },
            bikes.map((w) => option(`b:${w.id}`, w.name || w.id)))]);
        pick = () => itemOfValue(sel.value);
        slot.replaceChildren(field('combo-what', 'combo.f.ride', sel));
      } else {
        const sport = select('combo-sport', SPORTS.map((sp) => option(sp, t(`combo.out.pick.${sp}`), sp === lastSport())));
        const min = select('combo-min', OUTDOOR_MINUTES.map((n) => option(String(n), t('combo.min', { n }),
          n === OUTDOOR_DEFAULT_MIN)));
        pick = () => validateOutdoorPart({ type: 'outdoor', sport: sport.value, sec: Number(min.value) * 60 });
        slot.replaceChildren(field('combo-sport', 'combo.f.sport', sport), field('combo-min', 'combo.f.minutes', min));
      }
    };
    let close = () => {};
    const add = async () => {
      const item = validatePart(pick());
      if (!item) {
        err.textContent = t('combo.needWhat');
        err.hidden = false;
        return;
      }
      if (await this.save((c) => { if (c.parts.length < COMBO_LIMITS.parts) c.parts.push(item); })) close('done');
    };
    show(this.addKind);
    close = this.track((ctx.ui?.sheet ?? ctx.dom.sheet)(h('div', { class: 'mpe combo-add' },
      h('p', { class: 'field__label', id: 'combo-kind-label' }, t('combo.f.kind')),
      chips,
      slot,
      err),
    { title: t('combo.add'), cls: 'sheet--mpe', actions: [
      h('button', { class: 'btn', type: 'button', onClick: () => close('cancel') }, t('common.cancel')),
      h('button', { class: 'btn btn--primary', type: 'button', dataset: { fk: 'combo-add-save' }, onClick: add },
        t('combo.addOk')),
    ] }));
    return close;
  }

  // ---- the ⋯ menu ----

  openMenu() {
    const { h } = this;
    const ctx = this.ctx;
    const combo = this.combo();
    if (!combo) return null;
    let close = () => {};
    const row = (fk, iconName, label, onClick) => h('button', { class: 'list-row', type: 'button', dataset: { fk },
      onClick: () => {
        close('done');
        onClick();
      } }, this.icon(iconName, 'list-row__ic'), h('span', { class: 'list-row__main' },
      h('span', { class: 'list-row__title' }, label)));
    const share = (qr, file = false) => import('../share.js')
      .then((m) => this.track(m.shareCombo(ctx, combo, { qr, file })))
      .catch((err) => console.warn('[session] share not loaded', err));
    close = this.track((ctx.ui?.sheet ?? ctx.dom.sheet)(h('div', { class: 'list' },
      row('combo-share', 'share', t('share.action'), () => share(false)),   // 2.4.4
      row('combo-qr', 'qr', t('myplan.qr'), () => share(true)),
      row('combo-file', 'download', t('share.file.save'), () => share(false, true)),   // 2.9.2
      row('combo-dup', 'copy', t('combo.duplicate'), () => this.duplicate()),
      row('combo-delete', 'trash', t('combo.delete'), () => this.remove())),
    { title: combo.name || t('combo.untitled'), cls: 'sheet--wt-menu' }));
    return close;
  }

  async duplicate() {
    const ctx = this.ctx;
    let id = null;
    let full = false;
    try {
      await ctx.library.update((lib) => {
        const list = lib.combos ?? [];
        const c = list.find((x) => x?.id === this.id);
        const copy = c && duplicateCombo(c, { now: Date.now(), name: t('myplan.copyOf', { name: c.name }),
          taken: list.map((x) => x.id), names: list.map((x) => x.name) });
        const r = copy ? putCombo(list, copy) : { saved: false };
        full = !r.saved;
        if (r.saved) {
          lib.combos = r.list;
          id = copy.id;
        }
      });
    } catch (err) {
      console.warn('[session] not duplicated', err);
      ctx.ui?.toast?.(t(err?.code === 'readonly' ? 'wt.kit.readonly' : 'err.generic'), { kind: 'error' });
      return;
    }
    if (full) {
      ctx.ui?.toast?.(t('combo.full'), { kind: 'warn' });
      return;
    }
    ctx.ui?.toast?.(t('combo.duplicated'), { icon: 'check' });
    if (id) ctx.router.go(`#/combo/${encodeURIComponent(id)}`);
  }

  async remove() {
    const ctx = this.ctx;
    let removed = null;
    let index = -1;
    try {
      await ctx.library.update((lib) => {
        const list = lib.combos ?? [];
        index = list.findIndex((x) => x?.id === this.id);
        if (index < 0) return;
        removed = list[index];
        lib.combos = list.filter((x) => x?.id !== this.id);
      });
    } catch (err) {
      console.warn('[session] not deleted', err);
      ctx.ui?.toast?.(t(err?.code === 'readonly' ? 'wt.kit.readonly' : 'err.generic'), { kind: 'error' });
      return;
    }
    if (!removed) return;
    ctx.ui?.toast?.(t('combo.deleted'), { action: { label: t('common.undo'), onClick: () => {
      ctx.library.update((lib) => {
        const list = (lib.combos ?? []).filter((x) => x?.id !== removed.id);
        if (list.length >= COMBO_LIMITS.combos || !validateCombo(removed)) return;
        list.splice(Math.min(index, list.length), 0, removed);
        lib.combos = list;
      }).catch((err) => console.warn('[session] not restored', err));
    } } });
    if (this.alive) ctx.router.back();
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
  id: 'combo',
  /**
   * @param {HTMLElement} root the #view outlet
   * @param {object} ctx app context
   * @param {{ id?: string|null }} [params] the session's id
   */
  mount(root, ctx, params = {}) {
    current?.destroy();
    current = new ComboView(root, ctx, params);
  },
  unmount() {
    current?.destroy();
    current = null;
  },
};

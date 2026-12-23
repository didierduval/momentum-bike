// A session (2.4.2; #/combo/<id>, UX_SPEC §7.47, §9.36): bike and strength in one go. Its name (typed in place),
// "About 34 min · 2 parts", PARTS — each part a row with move up, move down and remove — "+ Add part" (2.16.0: a sheet
// that asks the kind first — Strength · Stretch · Yoga · Pilates · Bike · Outside — then that kind's workouts, a ride
// or bike workout, or a walk, run or ride outside and its time; no Bike without the bike), and Start
// session, which runs the parts in order (../combo-run.js). 2.18.0: a part is tapped to open the editor the Workouts
// tab has for it (the rider's ask: "the same window as when I edit the workout from the workouts page", for every
// kind) — your strength, stretch, yoga or Pilates workout in the strength editor (back here on Save or Back); a
// library one in the editor on a copy, which takes the part's place once saved; a ride or a bike workout in the bike
// workout editor (a ride, or a library bike workout, as a new workout of yours that then takes the part's place);
// a walk, run or ride outside in a small sheet (the sport, the time with − / +). Each row's ⋯: Edit, Move up, Move
// down, Replace with something else (the Add part chips and fields, filled in) and Remove this part (with Undo).
// A session that cannot start says why: fewer than 2 parts,
// a workout no longer there, "Needs the bike", over 4 hours. The ⋯ menu: Share and QR code (2.4.4), Duplicate, Delete
// (with Undo). Rules and
// checks: js/core/combo.js. Writes go through ctx.library.update (kv 'library'.combos).

import { t } from '../strings.js';
import {
  COMBO_LIMITS, COMBO_RIDE_MINUTES, cleanComboName, duplicateCombo, movePart, putCombo, sessionStretches, setPart,
  stretchWorkout, validateCombo, validateOutdoorPart, validatePart,
} from '../../core/combo.js';
import { strengthWorkoutById } from '../../core/strength-library.js';
import { SPORTS, sportOf } from '../../outdoor/geo.js';
import { GOAL_LIMITS } from '../../core/settings.js';
import { libraryCopy, rideDraft, uniqueName as uniqueBikeName } from '../../core/workout-draft.js';
import { numStepper, segControl } from '../controls.js';
import { newStrengthId } from '../../core/strength.js';
import { isFull, putWorkout, uniqueName } from '../../core/strength-draft.js';
import { itemOfValue, itemValue } from '../../core/my-plans.js';
import { addToWeek, bikeChoices, bikeOn, strengthChoices } from '../up-next.js';
import { combosOf, estimateText, partIcon, partKind, partMeta, partName, statusOf } from '../combo-run.js';
import { outdoorWorkoutList, outdoorWorkoutTotals } from '../../core/outdoor-workouts.js';   // 3.1 outdoor workouts
import { activityOn } from '../../core/settings.js';   // 3.2 (E8) the activities you do
import { outdoorWorkoutName } from '../outdoor-workout-words.js';
import { barActions } from '../page-head.js';   // 4.6 (D69): the magnifier

let current = null;

const WHY = Object.freeze({ tooFew: 'combo.why.tooFew', gone: 'combo.why.gone', needsBike: 'combo.why.needsBike',
  tooLong: 'combo.why.tooLong' });

/** 2.16.0: the kinds Add part asks for first; the workout kinds are exercises.STYLES. */
const ADD_KINDS = Object.freeze(['strength', 'stretch', 'mobility', 'yoga', 'pilates', 'bike', 'outdoor']);
const WORKOUT_KINDS = new Set(['strength', 'stretch', 'mobility', 'yoga', 'pilates']);
/** The times an outdoor part offers, in minutes (the default 30). */
const OUTDOOR_MINUTES = Object.freeze([10, 15, 20, 30, 45, 60, 90, 120]);
const OUTDOOR_DEFAULT_MIN = 30;

/** 3.2 (E12): an icon in its family's colour (cardio: the bike and outside; body: the strength-engine kinds). */
const famIcon = (el, fam) => {
  if (el?.dataset) el.dataset.fam = fam;
  return el;
};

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
        barActions(this.ctx, this.menuBtn)),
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
    // 2.18.0: the part itself opens its editor; the row's ⋯ holds Edit, Move up, Move down, Replace and Remove
    const rows = status.parts.map((p, i) => h('li', { class: 'list-row list-row--static combo-part',
      dataset: { fk: `combo-part-${i}` } },
    h('button', { class: 'combo-part__open', type: 'button', dataset: { fk: `combo-open-${i}` },
      onClick: () => this.editPart(i) },
    h('span', { class: 'combo-part__n u-num', 'aria-hidden': 'true' }, String(i + 1)),
    famIcon(this.icon(partIcon(p), 'list-row__ic'), p.kind === 'strength' ? 'body' : 'cardio'),   // 3.2 (E12)
    h('span', { class: 'list-row__main' },
      h('span', { class: 'list-row__title' }, p.blocked === 'gone' ? t('combo.gone') : this.nameOf(p)),
      h('span', { class: ['list-row__sub', p.blocked && 'combo-part__warn'] }, partMeta(ctx, p)))),
    h('button', { class: 'icon-btn icon-btn--sm combo-part__more', type: 'button', 'aria-haspopup': 'dialog',
      'aria-label': t('combo.part.menu', { n: i + 1 }), dataset: { fk: `combo-more-${i}` },
      onClick: () => this.openPartMenu(i, last) }, this.icon('more'))));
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
        rows.length > 0 && h('p', { class: 'combo-hint', dataset: { fk: 'combo-hint' } }, t('combo.tapHint')),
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

  /** A part's name on its row and sheet: a "·" in it never starts a line (a no-break space before it). */
  nameOf(live) {
    const name = live?.blocked ? partName({ ...live.part, workout: null })
      : partName({ item: live?.part, workout: live?.workout ?? null });
    return String(name ?? '').replace(/ · /g, ' · ');
  }

  /** Remove part i (2.17.0: from its sheet), with Undo. */
  async removePart(i) {
    const removed = this.combo()?.parts?.[i] ?? null;
    if (!removed || !(await this.save((c) => { c.parts = c.parts.filter((_, j) => j !== i); }))) return;
    this.ctx.ui?.toast?.(t('combo.part.removed'), { action: { label: t('common.undo'), onClick: () => {
      this.save((c) => { if (c.parts.length < COMBO_LIMITS.parts) c.parts.splice(Math.min(i, c.parts.length), 0, removed); });
    } } });
  }

  /** "+ Add part" (2.16.0). */
  openAdd() { return this.openPartSheet(null); }

  /**
   * 2.18.0: tap a part — the editor the Workouts tab has for it. A workout no longer there opens Replace instead.
   * @param {number} index
   */
  editPart(index) {
    const ctx = this.ctx;
    const live = statusOf(ctx, this.combo()).parts[index] ?? null;
    const p = live?.part;
    if (!p) return null;
    if (live.blocked === 'gone') return this.openPartSheet(index);
    if (p.type === 'strength') {
      // a library workout is edited as a copy of yours, which takes this part's place once saved (2.17.0)
      ctx.router.go(strengthWorkoutById(p.id) ? `#/edit/new?kind=strength&from=${encodeURIComponent(p.id)}&combo=${
        encodeURIComponent(this.id)}&part=${index}` : `#/edit/${encodeURIComponent(p.id)}`);
      return null;
    }
    if (p.type === 'outdoor') return this.openOutdoorSheet(index, live);
    return this.openBikeEditor(index, live);
  }

  /**
   * 2.18.0: a ride or a bike workout in the bike workout editor (My bike workouts, its editor alone). Your own bike
   * workout opens as it is; a ride ("Ride 60 min": its time as steps at your usual level) and a library bike workout
   * open as a new workout of yours, which takes the part's place once saved.
   */
  async openBikeEditor(index, live) {
    const ctx = this.ctx;
    const p = live.part;
    const custom = Array.isArray(ctx.settings?.training?.custom) ? ctx.settings.training.custom : [];
    const rider = { base: ctx.settings?.bike?.level, levels: ctx.settings?.bike?.levels };
    let m;
    try {
      m = await import('../workout-editor.js');
    } catch (err) {
      console.warn('[session] bike editor not loaded', err);
      return null;
    }
    if (!this.alive) return null;
    if (p.type === 'bike' && custom.some((w) => w?.id === p.id)) {
      return this.track(m.openMyWorkouts(ctx, { editId: p.id, onSaved: () => {} }));
    }
    const taken = custom.map((w) => w?.name).filter((x) => typeof x === 'string');
    const draft = p.type === 'ride'
      ? rideDraft(p.sec, { ...rider, name: uniqueBikeName(t('combo.part.rideName', { name: this.combo()?.name
        || t('combo.untitled') }), taken) })
      : libraryCopy(p.id, t, { ...rider, taken });
    if (!draft) return null;
    return this.track(m.openMyWorkouts(ctx, { draft, onSaved: (w) => this.usePart(index, p, { type: 'bike', id: w.id },
      w.name) }));
  }

  /** Put `part` in place `index` when that place still holds `was`, and say so ("Part 1 now uses …"). */
  async usePart(index, was, part, name) {
    let changed = false;
    const ok = await this.save((c) => {
      const r = setPart(c, index, part, { only: was });
      if (r.changed) {
        c.parts = r.combo.parts;
        changed = true;
      }
    });
    if (ok && changed) this.ctx.ui?.toast?.(t('combo.part.copied', { n: index + 1, name }), { icon: 'check' });
  }

  /** 2.18.0: a walk, run or ride outside — its sport and its time (− / +, 5 min steps), Save. */
  openOutdoorSheet(index, live) {
    const { h } = this;
    const ctx = this.ctx;
    const was = live.part;
    let sport = sportOf(was.sport);
    let sec = was.sec;
    const lim = GOAL_LIMITS.time;
    const seg = segControl({ label: t('combo.f.sport'), options: SPORTS.map((sp) => ({ value: sp,
      label: t(`combo.out.pick.${sp}`) })), value: sport, onPick: (v) => { sport = v; } });
    seg.el.dataset.fk = 'combo-out-sport';
    const min = numStepper({ value: sec / 60, min: lim.min / 60, max: lim.max / 60, step: lim.step / 60, unit: 'min',
      label: t('combo.f.minutes'), onChange: (v) => { sec = v * 60; } });
    min.el.dataset.fk = 'combo-out-min';
    let close = () => {};
    const save = async () => {
      min.commit?.();
      // 3.1: its outdoor workout stays while the sport does
      const part = validateOutdoorPart({ type: 'outdoor', sport, sec, wid: sport === was.sport ? was.wid : null });
      if (!part) return;
      const ok = await this.save((c) => {
        const r = setPart(c, index, part, { only: was });
        if (r.changed) c.parts = r.combo.parts;
      });
      if (ok) close('done');
    };
    close = this.track((ctx.ui?.sheet ?? ctx.dom.sheet)(h('div', { class: 'mpe combo-add' },
      h('p', { class: 'field__label' }, t('combo.f.sport')), seg.el,
      h('p', { class: 'field__label' }, t('combo.f.minutes')), min.el),
    { title: t('combo.part.title', { n: index + 1 }), cls: 'sheet--mpe', onClose: () => min.destroy?.(), actions: [
      h('button', { class: 'btn', type: 'button', onClick: () => close('cancel') }, t('common.cancel')),
      h('button', { class: 'btn btn--primary', type: 'button', dataset: { fk: 'combo-out-save' }, onClick: save },
        t('common.save')),
    ] }));
    return close;
  }

  /** 2.18.0: a row's ⋯ — Edit, Move up, Move down, Replace with something else, Remove this part (Undo). */
  openPartMenu(index, last) {
    const { h } = this;
    const ctx = this.ctx;
    const live = statusOf(ctx, this.combo()).parts[index] ?? null;
    if (!live) return null;
    let close = () => {};
    const row = (fk, iconName, label, onClick, { disabled = false, danger = false } = {}) => h('button', {
      class: ['list-row', danger && 'list-row--danger'], type: 'button', disabled: disabled || null, dataset: { fk },
      onClick: () => {
        close('done');
        onClick();
      } }, this.icon(iconName, 'list-row__ic'), h('span', { class: 'list-row__main' },
      h('span', { class: 'list-row__title' }, label)));
    close = this.track((ctx.ui?.sheet ?? ctx.dom.sheet)(h('div', { class: 'list' },
      live.blocked !== 'gone' && row('combo-menu-edit', 'edit', t('common.edit'), () => this.editPart(index)),
      row('combo-menu-up', 'arrow-up', t('combo.part.up'), () => this.move(index, -1), { disabled: index === 0 }),
      row('combo-menu-down', 'arrow-down', t('combo.part.down'), () => this.move(index, 1), { disabled: index === last }),
      row('combo-menu-replace', 'refresh', t('combo.part.replace'), () => this.openPartSheet(index)),
      row('combo-menu-remove', 'trash', t('combo.part.remove'), () => this.removePart(index), { danger: true })),
    { title: live.blocked === 'gone' ? t('combo.gone') : this.nameOf(live), cls: 'sheet--wt-menu' }));
    return close;
  }

  /**
   * The part sheet. Add part (index null; 2.16.0): the kind first — Strength · Stretch · Yoga · Pilates · Bike ·
   * Outside (no Bike without the bike) — then what of that kind: one of its workouts (built-in, then yours), a ride or
   * bike workout, or a walk, run or ride outside and how long; added at the end; the kind chosen is kept for the next
   * Add part of this page. Replace (2.17.0, 2.18.0 from the row's ⋯): the part as it is, then the same chips and fields
   * filled in from the part; Save puts the new part in its place.
   * @param {number|null} index
   */
  openPartSheet(index) {
    const { h } = this;
    const ctx = this.ctx;
    const editing = Number.isInteger(index);
    const live = editing ? statusOf(ctx, this.combo()).parts[index] ?? null : null;
    if (editing && !live) return null;
    const now = live?.part ?? null;   // the part as it stands (editing)
    // 3.2 (E8): only the activities you do (and the part's own kind when changing it)
    const kinds = ADD_KINDS.filter((k) => (k !== 'bike' || bikeOn(ctx)) && (activityOn(ctx.settings, k)
      || (live && partKind(live) === k)));
    const nowKind = live && live.blocked !== 'gone' ? partKind(live) : null;
    let kind = nowKind && kinds.includes(nowKind) ? nowKind : kinds.includes(this.addKind) ? this.addKind : kinds[0];
    const workouts = strengthChoices(ctx);
    const slot = h('div', { class: 'combo-addslot' });
    const err = h('p', { class: 'field__error', role: 'alert' });
    err.hidden = true;
    let pick = () => null;   // the part the fields say, or null
    const field = (id, labelKey, control) => h('div', { class: 'field' },
      h('label', { class: 'field__label', for: id }, t(labelKey)), control);
    const select = (id, options) => h('select', { class: 'input', id, dataset: { fk: id } }, options);
    const option = (value, label, selected = false) => h('option', { value, selected: selected || null }, label);
    const withNow = (list, n) => (Number.isFinite(n) && n > 0 && !list.includes(n) ? [...list, n].sort((a, b) => a - b)
      : list);
    const chips = h('div', { class: 'chips combo-kinds', role: 'group', 'aria-label': t('combo.f.kind') },
      kinds.map((k) => h('button', { class: 'chip', type: 'button', 'aria-pressed': 'false',
        dataset: { fk: `combo-kind-${k}`, kind: k }, onClick: () => show(k) }, t(`combo.k.${k}`))));
    const show = (k) => {
      kind = k;
      if (!editing) this.addKind = k;
      err.hidden = true;
      for (const b of chips.children) b.setAttribute('aria-pressed', String(b.dataset.kind === k));
      const nowValue = now ? itemValue(now) : '';
      if (WORKOUT_KINDS.has(k)) {
        const of = workouts.filter((w) => w.style === k);
        if (!of.length) {
          pick = () => null;
          slot.replaceChildren(h('p', { class: 'dq', dataset: { fk: 'combo-none' } }, this.icon('info'),
            h('span', null, t('combo.none'))));
          return;
        }
        const sel = select('combo-what', of.map((w) => option(`s:${w.id}`, w.name, `s:${w.id}` === nowValue)));
        pick = () => itemOfValue(sel.value);
        slot.replaceChildren(field('combo-what', 'combo.f.workout', sel));
      } else if (k === 'bike') {
        const bikes = bikeChoices(ctx);
        const rideNow = now?.type === 'ride' ? now.sec / 60 : null;
        const pickRide = (n) => (now ? `r:${n * 60}` === nowValue : n === 30);
        const sel = select('combo-what', [
          h('optgroup', { label: t('myplan.group.ride') },
            withNow(COMBO_RIDE_MINUTES, rideNow).map((n) => option(`r:${n * 60}`, t('myplan.ride', { n }), pickRide(n)))),
          bikes.length > 0 && h('optgroup', { label: t('myplan.group.bike') },
            bikes.map((w) => option(`b:${w.id}`, w.name || w.id, `b:${w.id}` === nowValue)))]);
        pick = () => itemOfValue(sel.value);
        slot.replaceChildren(field('combo-what', 'combo.f.ride', sel));
      } else {
        const out = now?.type === 'outdoor' ? now : null;
        const minNow = out ? out.sec / 60 : null;
        const sport = select('combo-sport', SPORTS.map((sp) => option(sp, t(`combo.out.pick.${sp}`),
          sp === (out?.sport ?? lastSport()))));
        const min = select('combo-min', withNow(OUTDOOR_MINUTES, minNow).map((n) => option(String(n),
          t('combo.min', { n }), n === (minNow ?? OUTDOOR_DEFAULT_MIN))));
        // 3.1 (D47): or an outdoor workout's steps — its sport, and its time rounded up to 5 min
        const outs = outdoorWorkoutList(ctx.library?.get?.() ?? null);
        const wsel = select('combo-ow', [option('', t('ow.free'), !out?.wid),
          ...outs.map((w) => option(w.id, outdoorWorkoutName(w), w.id === out?.wid))]);
        pick = () => {
          const w = wsel.value ? outs.find((x) => x.id === wsel.value) : null;
          if (w) {
            return validateOutdoorPart({ type: 'outdoor', sport: w.sport,
              sec: Math.ceil(outdoorWorkoutTotals(w).estSec / 300) * 300, wid: w.id });
          }
          return validateOutdoorPart({ type: 'outdoor', sport: sport.value, sec: Number(min.value) * 60 });
        };
        slot.replaceChildren(field('combo-ow', 'ow.f.part', wsel), field('combo-sport', 'combo.f.sport', sport),
          field('combo-min', 'combo.f.minutes', min));
      }
    };
    let close = () => {};
    const apply = async () => {
      const item = validatePart(pick());
      if (!item) {
        err.textContent = t('combo.needWhat');
        err.hidden = false;
        return;
      }
      const ok = editing
        ? await this.save((c) => {
          const r = setPart(c, index, item, { only: now });
          if (r.changed) c.parts = r.combo.parts;
        })
        : await this.save((c) => { if (c.parts.length < COMBO_LIMITS.parts) c.parts.push(item); });
      if (ok) close('done');
    };
    show(kind);
    close = this.track((ctx.ui?.sheet ?? ctx.dom.sheet)(h('div', { class: 'mpe combo-add' },
      ...(editing ? [
        h('div', { class: 'combo-psheet__now', dataset: { fk: 'combo-part-now' } },
          this.icon(partIcon(live), 'list-row__ic'),
          h('span', { class: 'list-row__main' },
            h('span', { class: 'list-row__title' }, live.blocked === 'gone' ? t('combo.gone') : this.nameOf(live)),
            h('span', { class: ['list-row__sub', live.blocked && 'combo-part__warn'] }, partMeta(ctx, live)))),
      ] : []),
      h('p', { class: 'field__label', id: 'combo-kind-label' }, t('combo.f.kind')),
      chips,
      slot,
      err),
    { title: editing ? t('combo.part.replaceTitle', { n: index + 1 }) : t('combo.add'), cls: 'sheet--mpe', actions: [
      h('button', { class: 'btn', type: 'button', onClick: () => close('cancel') }, t('common.cancel')),
      h('button', { class: 'btn btn--primary', type: 'button', dataset: { fk: editing ? 'combo-part-save' : 'combo-add-save' },
        onClick: apply }, t(editing ? 'common.save' : 'combo.addOk')),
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
      row('combo-week', 'calendar', t('myplan.addWeek'), () => addToWeek(ctx, { type: 'session', id: combo.id })),   // 4.17.1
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

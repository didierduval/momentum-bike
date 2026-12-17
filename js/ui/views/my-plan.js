// A plan of your own (2.4.1; #/myplan/<id>, UX_SPEC §7.46, §9.35): its name (typed in place: Rename), "Use this plan"
// (off = paused: Up next leaves it out), WHAT AND WHEN — each entry a workout or a ride with its repeat rule, a tap
// opens the entry sheet — "+ Add to plan", and COMING UP (the next eight planned days). The ⋯ menu: Share, QR code,
// Duplicate, Delete (with Undo). The entry sheet, like a calendar's custom recurrence: What · Starts on · Repeat (does
// not repeat, daily, weekly, monthly, yearly) · Repeat every N · Repeat on (weekdays) · On day 5 / on the first Friday
// · Ends (never, on a day, after N times). Rules and checks: js/core/my-plans.js; shared words: ../up-next.js. Writes
// go through ctx.library.update (kv 'library'.plans).
// 4.17.1: "Add to my week" of a workout or a session opens #/myplan/<id>?add=<its itemValue()>: the entry sheet with it
// filled in (app.js takes the question out of the address); closed without Save it goes back there. #/myplan/new is a
// week that is not in the library yet: its first Save keeps it.

import { t } from '../strings.js';
import { DATE_LOCALE } from '../../core/format.js';
import { dayKeyOf } from '../../core/activity.js';
import {
  DAY_CODES, FREQS, MY_PLAN_LIMITS, addDays, cleanPlanName, comingUp, duplicatePlan, itemOfValue, itemValue,
  newEntryId, newPlan, nthOfMonth, putPlan, validatePlan, validateRule, weekdayOfKey,
} from '../../core/my-plans.js';
import { reminderDays } from '../reminders.js';
import { bikeOn, dayWord, itemName, planLookups, plansOf, ruleText, whatSelect, whatText } from '../up-next.js';
import { barActions } from '../page-head.js';   // 4.6 (D69): the magnifier
import { historySettled } from './workout.js';

let current = null;

class MyPlanView {
  constructor(root, ctx, params) {
    this.root = root;
    this.ctx = ctx;
    this.id = typeof params?.id === 'string' ? params.id : '';
    this.alive = true;
    this.draft = null;   // 4.17.1: a new week, until its first Save
    if (this.id === 'new') {
      const plans = plansOf(ctx);
      this.draft = newPlan({ now: Date.now(), name: t('myplan.weekName'), taken: plans.map((p) => p?.id),
        names: plans.map((p) => p?.name) });
      this.id = this.draft.id;
    }
    this.offs = [];
    this.closers = new Set();
    this.build();
    this.render();
    const ev = ctx.events;
    if (typeof ev?.on === 'function') {
      this.offs.push(ev.on('library', () => this.render()), ev.on('settings', () => this.render()));
    }
    if (itemOfValue(params?.query?.add) && this.plan()) this.openEntry(null, params.query.add);
  }

  get h() { return this.ctx.dom.h; }

  icon(name, cls) { return this.ctx.dom.icon(name, cls); }

  plan() { return plansOf(this.ctx).find((p) => p?.id === this.id) ?? this.draft; }

  track(close) {
    if (typeof close === 'function') this.closers.add(close);
    return close;
  }

  build() {
    const { h } = this;
    this.title = h('h1', { class: 'topbar__title', tabindex: '-1' }, t('myplan.untitled'));
    this.menuBtn = h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('myplan.menu'),
      'aria-haspopup': 'dialog', dataset: { fk: 'myplan-menu' }, onClick: () => this.openMenu() }, this.icon('more'));
    this.body = h('div', { class: 'page__body wt-body myplan' });
    this.nameInput = h('input', { class: 'input', id: 'myplan-name', type: 'text', autocomplete: 'off',
      maxlength: String(MY_PLAN_LIMITS.nameLength), dataset: { fk: 'myplan-name' } });
    this.nameInput.addEventListener('change', () => this.rename(this.nameInput.value));
    this.page = h('div', { class: 'page wt myplan-page' },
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
    const plan = this.plan();
    if (!plan) {
      this.title.textContent = t('myplan.untitled');
      this.menuBtn.hidden = true;
      this.body.replaceChildren(h('p', { class: 'wt-empty' }, t('myplan.notFound')));
      return;
    }
    this.menuBtn.hidden = !!this.draft;
    this.title.textContent = plan.name || t('myplan.untitled');
    if (globalThis.document?.activeElement !== this.nameInput) this.nameInput.value = plan.name;
    const lookups = planLookups(ctx);
    const today = dayKeyOf(Date.now());
    const on = !plan.paused;
    const sw = h('button', { class: 'switch', type: 'button', role: 'switch', 'aria-checked': String(on),
      'aria-label': t('myplan.use'), 'aria-describedby': 'myplan-use-sub', dataset: { fk: 'myplan-use' },
      onClick: () => this.save((p) => { p.paused = on; }) }, h('span', { class: 'switch__thumb' }));
    const useRow = h('div', { class: 'list-row list-row--static sed-switch' },
      h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, t('myplan.use')),
        h('span', { class: 'list-row__sub', id: 'myplan-use-sub' }, t('myplan.useSub'))), sw);
    useRow.addEventListener('click', (e) => { if (!sw.contains(e.target)) sw.click(); });
    const entries = plan.entries.map((e) => h('button', { class: 'list-row wt-nav', type: 'button',
      dataset: { fk: `myplan-entry-${e.id}` }, onClick: () => this.openEntry(e) },
    this.icon(e.what.type === 'strength' ? 'dumbbell' : e.what.type === 'ride' ? 'bike'
      : e.what.type === 'session' ? 'route' : 'workout', 'list-row__ic'),
    h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' },
      whatText(ctx, e.what, lookups, e.more)),
      h('span', { class: 'list-row__sub' }, ruleText(e.rule))),
    this.icon('chevron-right', 'list-row__chev')));
    const coming = comingUp(plan, today, lookups, { limit: 8 });
    const full = plan.entries.length >= MY_PLAN_LIMITS.entries;
    this.body.replaceChildren(
      h('div', { class: 'field' }, h('label', { class: 'field__label', for: 'myplan-name' }, t('myplan.f.name')),
        this.nameInput),
      h('div', { class: 'list' }, useRow),
      h('section', { class: 'wt-sec', 'aria-labelledby': 'myplan-entries' },
        h('div', { class: 'wt-sec__head' }, h('h2', { class: 'overline wt-sec__title', id: 'myplan-entries' },
          t('myplan.sec.entries'))),
        entries.length ? h('div', { class: 'list' }, entries)
          : h('p', { class: 'wt-empty' }, t(bikeOn(ctx) ? 'myplan.noEntries' : 'myplan.noEntriesNoBike')),
        full ? h('p', { class: 'dq' }, this.icon('info'), h('span', null, t('myplan.entriesFull')))
          : h('button', { class: 'btn btn--ghost btn--block wt-new', type: 'button', dataset: { fk: 'myplan-add' },
            onClick: () => this.openEntry(null) }, this.icon('plus'), t('myplan.entry.add'))),
      h('section', { class: 'wt-sec', 'aria-labelledby': 'myplan-coming' },
        h('div', { class: 'wt-sec__head' }, h('h2', { class: 'overline wt-sec__title', id: 'myplan-coming' },
          t('myplan.sec.coming'))),
        plan.paused && h('p', { class: 'wt-empty' }, t('myplan.pausedLine')),
        coming.length ? h('ul', { class: 'list myplan-coming' }, coming.map((c) => h('li', { class: 'list-row list-row--static' },
          h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, itemName(c.item)),
            h('span', { class: 'list-row__sub' }, dayWord(c.key, today))))))
          : plan.entries.length > 0 && h('p', { class: 'wt-empty' }, t('myplan.noComing'))));
  }

  /** Change the plan in the library (validated, updatedAt now). */
  async save(change) {
    const ctx = this.ctx;
    const fresh = this.draft;
    let full = false;
    try {
      await ctx.library.update((lib) => {
        const list = lib.plans ?? [];
        const p = list.find((x) => x?.id === this.id) ?? fresh;
        if (!p) return;
        const copy = structuredClone(p);
        change(copy);
        copy.updatedAt = Date.now();
        const r = putPlan(list, copy);
        full = !r.saved;
        lib.plans = r.list;
      });
      if (full) {
        ctx.ui?.toast?.(t('myplan.full'), { kind: 'warn' });
        return false;
      }
      if (fresh && this.draft) {   // the week has an address of its own now
        this.draft = null;
        ctx.router.go(`#/myplan/${encodeURIComponent(this.id)}`, { replace: true });
      }
      return true;
    } catch (err) {
      console.warn('[my plan] not saved', err);
      ctx.ui?.toast?.(t(err?.code === 'readonly' ? 'wt.kit.readonly' : 'err.generic'), { kind: 'error' });
      return false;
    }
  }

  rename(value) {
    const name = cleanPlanName(value);
    if (!name) {
      this.nameInput.value = this.plan()?.name ?? '';
      return;
    }
    this.save((p) => { p.name = name; });
  }

  // ---- the entry sheet ----

  /** @param {object|null} entry @param {string} [add] 4.17.1: itemValue() of what a new one starts with */
  openEntry(entry, add = '') {
    const { h } = this;
    const ctx = this.ctx;
    const today = dayKeyOf(Date.now());
    const r0 = entry?.rule ?? validateRule({ start: today, freq: 'week', every: 1 });
    const names = reminderDays(DATE_LOCALE);
    const narrow = new Intl.DateTimeFormat(DATE_LOCALE, { weekday: 'narrow', timeZone: 'UTC' });
    const option = (value, label, selected) => h('option', { value, selected: selected || null }, label);
    const field = (id, key, control) => h('div', { class: 'field' },
      h('label', { class: 'field__label', for: id }, t(key)), control);
    const at = globalThis.location?.hash;
    const what = whatSelect(ctx, entry ? itemValue(entry.what) : add, 'mpe-what');
    const start = h('input', { class: 'input', id: 'mpe-start', type: 'date', value: r0.start,
      min: `${MY_PLAN_LIMITS.years.min}-01-01`, max: `${MY_PLAN_LIMITS.years.max}-12-31` });
    const freq = h('select', { class: 'input', id: 'mpe-freq', dataset: { fk: 'mpe-freq' } },
      FREQS.map((f) => option(f, t(`myplan.freq.${f}`), f === r0.freq)));
    const every = h('input', { class: 'input mpe-every', id: 'mpe-every', type: 'number', inputmode: 'numeric',
      min: '1', max: '99', value: String(r0.every), dataset: { fk: 'mpe-every' } });
    const unit = h('span', { class: 'mpe-unit' });
    const everyField = field('mpe-every', 'myplan.f.every', h('div', { class: 'mpe-row' }, every, unit));
    const chosen = new Set(r0.freq === 'week' ? r0.days : [DAY_CODES[weekdayOfKey(r0.start)]]);
    const dayBtns = DAY_CODES.map((code, i) => {
      const b = h('button', { class: 'chip mpe-day', type: 'button', 'aria-pressed': String(chosen.has(code)),
        'aria-label': names[i]?.long ?? code, dataset: { fk: `mpe-day-${code}` }, onClick: () => {
          if (chosen.has(code) && chosen.size > 1) chosen.delete(code);
          else chosen.add(code);
          dayBtns.forEach((x, j) => x.setAttribute('aria-pressed', String(chosen.has(DAY_CODES[j]))));
        } }, narrow.format(new Date(Date.UTC(2024, 0, 1 + i))));   // 1 Jan 2024 was a Monday
      return b;
    });
    const daysField = h('div', { class: 'field' }, h('span', { class: 'field__label' }, t('myplan.f.on')),
      h('div', { class: 'mpe-days', role: 'group', 'aria-label': t('myplan.f.on') }, dayBtns));
    const monthBy = h('select', { class: 'input', id: 'mpe-monthby' });
    const monthField = field('mpe-monthby', 'myplan.f.monthBy', monthBy);
    const end = h('select', { class: 'input', id: 'mpe-end', dataset: { fk: 'mpe-end' } },
      ['never', 'on', 'after'].map((e) => option(e, t(`myplan.end.${e}`), e === r0.end)));
    const until = h('input', { class: 'input', id: 'mpe-until', type: 'date',
      value: r0.until ?? addDays(r0.start, 91) ?? r0.start });
    const count = h('input', { class: 'input mpe-every', id: 'mpe-count', type: 'number', inputmode: 'numeric',
      min: '1', max: String(MY_PLAN_LIMITS.count.max), value: String(r0.count ?? 10) });
    const endsField = field('mpe-end', 'myplan.f.ends', end);
    const untilField = field('mpe-until', 'myplan.f.until', until);
    const countField = field('mpe-count', 'myplan.f.count', count);
    const startLabel = h('label', { class: 'field__label', for: 'mpe-start' });
    const err = h('p', { class: 'field__error', role: 'alert' });
    err.hidden = true;
    const sync = () => {
      const f = freq.value;
      const n = Math.max(1, Math.round(Number(every.value)) || 1);
      startLabel.textContent = t(f === 'once' ? 'myplan.f.day' : 'myplan.f.start');
      everyField.hidden = f === 'once';
      unit.textContent = f === 'once' ? '' : t(`myplan.unit.${f}${n === 1 ? '1' : 'N'}`);
      daysField.hidden = f !== 'week';
      monthField.hidden = f !== 'month';
      endsField.hidden = f === 'once';
      untilField.hidden = f === 'once' || end.value !== 'on';
      countField.hidden = f === 'once' || end.value !== 'after';
      const s = start.value;
      const keep = monthBy.value || r0.monthBy;
      const wd = weekdayOfKey(s);
      monthBy.replaceChildren(
        option('date', t('myplan.monthBy.date', { d: wd === null ? '' : Number(s.slice(8)) }), keep === 'date'),
        option('weekday', wd === null ? '' : t('myplan.monthBy.weekday', { nth: t(`myplan.nth.${nthOfMonth(s)}`),
          day: names[wd]?.long ?? '' }), keep === 'weekday'));
      err.hidden = true;
    };
    [freq, end, start].forEach((el) => el.addEventListener('change', sync));
    every.addEventListener('input', sync);
    sync();
    let close = () => {};
    const done = async (change) => {
      if (await this.save(change)) close('done');
    };
    const saveEntry = () => {
      const w = itemOfValue(what.value);
      if (!w) {
        err.textContent = t('myplan.entry.needWhat');
        err.hidden = false;
        return;
      }
      const rule = validateRule({ start: start.value, freq: freq.value, every: Math.round(Number(every.value)) || 1,
        days: [...chosen], monthBy: monthBy.value, end: end.value, until: until.value,
        count: Math.round(Number(count.value)) || null });
      if (!rule) {
        err.textContent = t('myplan.entry.badStart');
        err.hidden = false;
        return;
      }
      done((p) => {
        const i = p.entries.findIndex((x) => x.id === entry?.id);
        // 2.9.0: a ready-made plan's extra round stays while the entry keeps its workout
        const more = entry?.more && itemValue(entry.what) === itemValue(w) ? { more: entry.more } : {};
        if (i >= 0) p.entries[i] = { id: entry.id, what: w, rule, ...more };
        else p.entries.push({ id: newEntryId(p.entries), what: w, rule });
      });
    };
    const actions = [
      entry && h('button', { class: 'btn btn--danger', type: 'button', dataset: { fk: 'mpe-remove' },
        onClick: () => done((p) => { p.entries = p.entries.filter((x) => x.id !== entry.id); }) },
      t('myplan.entry.remove')),
      h('button', { class: 'btn', type: 'button', onClick: () => close('cancel') }, t('common.cancel')),
      h('button', { class: 'btn btn--primary', type: 'button', dataset: { fk: 'mpe-save' }, onClick: saveEntry },
        t('common.save')),
    ].filter(Boolean);
    close = this.track((ctx.ui?.sheet ?? ctx.dom.sheet)(h('div', { class: 'mpe' },
      field('mpe-what', 'myplan.f.what', what),
      h('div', { class: 'field' }, startLabel, start),
      field('mpe-freq', 'myplan.f.repeat', freq),
      everyField, daysField, monthField, endsField, untilField, countField, err),
    { title: t(entry ? 'myplan.entry.edit' : add ? 'myplan.addWeek' : 'myplan.entry.add'), cls: 'sheet--mpe', actions,
      onClose: (reason) => { if (add && !['done', 'replaced', 'lock'].includes(reason)) this.leave(at); } }));
    return close;
  }

  /**
   * 4.17.1: back to the workout the sheet was opened from, after the sheet's own history step; not when the sheet closed
   * because another address came in (a widget's link): going back would take the rider away from that one.
   * @param {string} at the address the sheet stood on
   */
  async leave(at) {
    if (!this.alive) return;
    await historySettled();
    if (this.alive && globalThis.location?.hash === at) this.ctx.router.back();
  }

  // ---- the ⋯ menu ----

  openMenu() {
    const { h } = this;
    const ctx = this.ctx;
    const plan = this.plan();
    if (!plan) return null;
    let close = () => {};
    const row = (fk, iconName, label, onClick) => h('button', { class: 'list-row', type: 'button', dataset: { fk },
      onClick: () => {
        close('done');
        onClick();
      } }, this.icon(iconName, 'list-row__ic'), h('span', { class: 'list-row__main' },
      h('span', { class: 'list-row__title' }, label)));
    const share = (qr, file = false) => import('../share.js')
      .then((m) => this.track(m.shareMyPlan(ctx, plan, { qr, file })))
      .catch((err) => console.warn('[my plan] share not loaded', err));
    close = this.track((ctx.ui?.sheet ?? ctx.dom.sheet)(h('div', { class: 'list' },
      row('myplan-share', 'share', t('share.action'), () => share(false)),
      row('myplan-qr', 'qr', t('myplan.qr'), () => share(true)),
      row('myplan-file', 'download', t('share.file.save'), () => share(false, true)),   // 2.9.2
      // 2.9.0: its days to the phone's calendar
      row('myplan-calendar', 'calendar', t('pcal.action'), () => import('../plan-calendar.js')
        .then((m) => this.track(m.openPlanCalendar(ctx, this.plan() ?? plan)))
        .catch((err) => console.warn('[my plan] calendar not loaded', err))),
      row('myplan-dup', 'copy', t('myplan.duplicate'), () => this.duplicate()),
      row('myplan-delete', 'trash', t('myplan.delete'), () => this.remove())),
    { title: plan.name || t('myplan.untitled'), cls: 'sheet--wt-menu' }));
    return close;
  }

  async duplicate() {
    const ctx = this.ctx;
    let id = null;
    let full = false;
    try {
      await ctx.library.update((lib) => {
        const list = lib.plans ?? [];
        const p = list.find((x) => x?.id === this.id);
        const copy = p && duplicatePlan(p, { now: Date.now(), name: t('myplan.copyOf', { name: p.name }),
          taken: list.map((x) => x.id), names: list.map((x) => x.name) });
        const r = copy ? putPlan(list, copy) : { saved: false };
        full = !r.saved;
        if (r.saved) {
          lib.plans = r.list;
          id = copy.id;
        }
      });
    } catch (err) {
      console.warn('[my plan] not duplicated', err);
      ctx.ui?.toast?.(t(err?.code === 'readonly' ? 'wt.kit.readonly' : 'err.generic'), { kind: 'error' });
      return;
    }
    if (full) {
      ctx.ui?.toast?.(t('myplan.full'), { kind: 'warn' });
      return;
    }
    ctx.ui?.toast?.(t('myplan.duplicated'), { icon: 'check' });
    if (id) ctx.router.go(`#/myplan/${encodeURIComponent(id)}`);
  }

  async remove() {
    const ctx = this.ctx;
    let removed = null;
    let index = -1;
    try {
      await ctx.library.update((lib) => {
        const list = lib.plans ?? [];
        index = list.findIndex((x) => x?.id === this.id);
        if (index < 0) return;
        removed = list[index];
        lib.plans = list.filter((x) => x?.id !== this.id);
      });
    } catch (err) {
      console.warn('[my plan] not deleted', err);
      ctx.ui?.toast?.(t(err?.code === 'readonly' ? 'wt.kit.readonly' : 'err.generic'), { kind: 'error' });
      return;
    }
    if (!removed) return;
    ctx.ui?.toast?.(t('myplan.deleted'), { action: { label: t('common.undo'), onClick: () => {
      ctx.library.update((lib) => {
        const list = (lib.plans ?? []).filter((x) => x?.id !== removed.id);
        if (list.length >= MY_PLAN_LIMITS.plans || !validatePlan(removed)) return;
        list.splice(Math.min(index, list.length), 0, removed);
        lib.plans = list;
      }).catch((err) => console.warn('[my plan] not restored', err));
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
  id: 'myplan',
  /**
   * @param {HTMLElement} root the #view outlet
   * @param {object} ctx app context
   * @param {{ id?: string|null }} [params] the plan's id
   */
  mount(root, ctx, params = {}) {
    current?.destroy();
    current = new MyPlanView(root, ctx, params);
  },
  unmount() {
    current?.destroy();
    current = null;
  },
};

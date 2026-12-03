// The workout page (#/workout/<id>, 2.0 H9; UX_SPEC §5.13, PLAN §4.5): the "whiteboard" before you start — the name,
// "About 8 min · 12 exercises · 13 sets" (estimateSec with the rider's get-ready, workoutTotals), the intensity and
// equipment tags, the note (three lines, then More), "Last done today · 21:40", what My equipment lacks ("Needs band:
// not in My equipment yet. You can still start it." — never a block), then one overline per block ("Circuit · 3 rounds
// · rest 1:00 between rounds") and one row per exercise (a 56 px still, its name, its itemTarget() dose; a tap opens
// the exercise sheet), and the sticky primary Start workout (ctx.train.start({ workout, from }); refused while another
// activity runs, which a toast says). Its parent is #/workouts (app.js parentHash). The model is ../workouts-model.js
// (pure); styles css/workouts.css. A library workout ('st-…') or one of the rider's own (2.1, kv 'library').
// 2.1 (H5; UX §5.15): the top bar's ⋯ — for your own workout Edit (#/edit/<id>), Duplicate and Delete (confirm, then
// Undo 10 s); for a library workout Copy to my workouts (the editor on "Copy of {name}"); at 50 workouts the cap line.
// 2.3 (H1; UX §9.29): Share first in the ⋯ of every workout, yours and the built-in ones (js/ui/share.js, lazy).

import { t } from '../strings.js';
import { fmtClock } from '../../core/format.js';
import { strengthWorkoutById } from '../../core/strength-library.js';
import { isFull, removeWorkout, restoreWorkout } from '../../core/strength-draft.js';
import { stillFigure } from '../figure.js';
import { dotParts, openExerciseSheet } from '../exercise-sheet.js';
import { dayValue, lastDone, workoutPage } from '../workouts-model.js';

/** A name or a copy key as text. */
const text = (v) => (typeof v === 'string' ? v : v?.key ? t(v.key, v.params ?? {}) : '');

/** How long a navigation waits for a closing overlay's own history step to land. */
const HISTORY_WAIT_MS = 400;

/**
 * Resolves once no overlay's history entry is on top (a closing dialog's or sheet's history.back() has landed), so a
 * router.back() right after it steps back once, not twice.
 * @param {object} [win]
 * @returns {Promise<void>}
 */
export function historySettled(win = globalThis) {
  const started = Date.now();
  return new Promise((resolve) => {
    const poll = () => {
      if (!win.history?.state?.overlay || Date.now() - started >= HISTORY_WAIT_MS) resolve();
      else setTimeout(poll, 16);
    };
    poll();
  });
}

/**
 * The workout an id names: a library workout ('st-…'), else one of the rider's own (kv 'library'.workouts), else null.
 * @param {string|null} id
 * @param {object|null} library ctx.library.get()
 * @returns {object|null}
 */
export function findWorkout(id, library) {
  if (typeof id !== 'string' || !id) return null;
  const own = Array.isArray(library?.workouts) ? library.workouts : [];
  return strengthWorkoutById(id) ?? own.find((w) => w?.id === id) ?? null;
}

let current = null;

class WorkoutView {
  constructor(root, ctx, params) {
    this.root = root;
    this.ctx = ctx;
    this.id = typeof params?.id === 'string' ? params.id : null;
    this.alive = true;
    this.offs = [];
    this.closers = new Set();
    this.records = null;
    this.noteOpen = false;
    this.started = false;   // Start worked: this page is on its way out
    this.build();
    this.render();
    const ev = ctx.events;
    if (typeof ev?.on === 'function') {
      this.offs.push(ev.on('library', () => this.redraw()));
      this.offs.push(ev.on('settings', ({ patch } = {}) => {
        if (!patch || patch.strength || patch.units || patch.display) this.redraw();
      }));
      for (const type of ['ride-saved', 'ride-deleted', 'ride-updated']) this.offs.push(ev.on(type, () => this.load()));
    }
    this.load();
  }

  get h() { return this.ctx.dom.h; }

  icon(name, cls) { return this.ctx.dom.icon(name, cls); }

  build() {
    const { h } = this;
    this.body = h('div', { class: 'page__body wp-body' });
    this.foot = h('div', { class: 'wp-foot' });
    // 2.1: the ⋯ of the workout (Edit · Duplicate · Delete, or Copy to my workouts)
    this.menuBtn = h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('wt.menu'), 'aria-haspopup': 'dialog',
      dataset: { fk: 'wp-menu' }, onClick: () => this.openMenu() }, this.icon('more'));
    // The name is the page's own heading (it wraps, however long); the top bar keeps the back button and the ⋯.
    this.page = h('div', { class: 'page wp' },
      h('header', { class: 'topbar' },
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('common.back'),
          onClick: () => this.ctx.router.back() }, this.icon('arrow-left')),
        h('span', { class: 'topbar__title', 'aria-hidden': 'true' }),
        h('div', { class: 'topbar__actions' }, this.menuBtn)),
      this.body, this.foot);
    this.root.replaceChildren(this.page);
  }

  async load() {
    let rides = [];
    try {
      rides = await this.ctx.db?.rides?.list?.();
    } catch (err) {
      console.warn('[workout] records not readable', err);
    }
    if (!this.alive) return;
    this.records = Array.isArray(rides) ? rides : [];
    this.renderLast();
  }

  redraw() {
    if (!this.alive || this.leaving) return;
    const top = this.page.scrollTop;
    const active = globalThis.document?.activeElement;
    const inside = !!(active && this.page.contains(active));
    const fk = inside ? active.dataset?.fk ?? null : null;
    this.render();
    this.page.scrollTop = top;
    if (!inside) return;
    const again = fk ? this.page.querySelector(`[data-fk="${CSS.escape(fk)}"]`) : null;
    (again ?? this.page.querySelector('h1'))?.focus?.({ preventScroll: true });
  }

  workout() {
    return findWorkout(this.id, this.ctx.library?.get?.() ?? null);
  }

  render() {
    const { h } = this;
    const ctx = this.ctx;
    const workout = this.workout();
    const m = workout ? workoutPage(workout, { equipment: ctx.library?.get?.()?.equipment ?? null,
      defaults: ctx.settings?.strength ?? {}, units: ctx.settings?.units === 'imperial' ? 'imperial' : 'metric' }) : null;
    this.menuBtn.hidden = !m;
    if (!m) {
      this.foot.replaceChildren();
      this.body.replaceChildren(h('div', { class: 'empty wp-missing' },
        h('div', { class: 'empty__art' }, this.icon('dumbbell', 'ic--lg')),
        h('h1', { class: 'empty__title' }, t('wp.missing')),
        h('div', { class: 'empty__actions' }, h('button', { class: 'btn btn--ghost', type: 'button',
          onClick: () => ctx.router.go('#/workouts', { replace: true }) }, t('wp.toWorkouts')))));
      return;
    }
    const name = text(m.name);
    const note = m.note ? text(m.note) : '';
    this.lastEl = h('p', { class: 'wp-last', hidden: true });
    const noteEl = note ? h('p', { class: ['wp-note', !this.noteOpen && 'is-clamped'], id: 'wp-note' }, note) : null;
    const more = note ? h('button', { class: 'btn btn--text wp-more', type: 'button', hidden: true,
      'aria-controls': 'wp-note', 'aria-expanded': String(this.noteOpen), dataset: { fk: 'more' }, onClick: () => {
        this.noteOpen = !this.noteOpen;
        noteEl.classList.toggle('is-clamped', !this.noteOpen);
        more.setAttribute('aria-expanded', String(this.noteOpen));
        more.textContent = t(this.noteOpen ? 'wp.less' : 'wp.more');
      } }, t(this.noteOpen ? 'wp.less' : 'wp.more')) : null;
    this.body.replaceChildren(
      h('header', { class: 'wp-headblock' },
        h('h1', { class: 'wp-title', tabindex: '-1' }, name),
        h('p', { class: 'wp-head u-num' }, dotParts(h, text(m.head))),
        h('div', { class: 'wp-tags' },
          h('span', { class: 'tag wp-tag--intensity' }, t(`wo.intensity.${m.intensity}`)),
          m.tags.map((k) => h('span', { class: 'tag' }, t(k)))),
        noteEl, more,
        this.lastEl,
        m.needs && h('p', { class: 'dq wp-needs' }, this.icon('info'), h('span', null, text(m.needs)))),
      ...m.blocks.map((b) => {
        const titleId = `wp-block-${b.i}`;
        return h('section', { class: 'wp-block', 'aria-labelledby': titleId },
          h('h2', { class: 'overline wp-block__title', id: titleId }, text(b.line)),
          h('div', { class: 'list wp-list' }, b.items.map((it) => {
            const fig = it.fig ? stillFigure(it.fig, { pose: 'clear' }) : null;
            const exName = text(it.name);
            return h('button', { class: 'list-row wp-ex', type: 'button', dataset: { fk: `ex-${b.i}-${it.i}`, ex: it.ex },
              onClick: () => this.openExercise(it.ex) },
            h('span', { class: ['wp-ex__fig', !fig && 'wp-ex__fig--icon'], 'aria-hidden': 'true' },
              fig ?? this.icon('dumbbell')),
            h('span', { class: 'list-row__main' },
              h('span', { class: 'list-row__title wp-ex__name' }, exName),
              h('span', { class: 'list-row__sub wp-ex__dose u-num' }, dotParts(h, text(it.dose)))),
            this.icon('info', 'wp-ex__info'));
          })),
          b.rest && h('p', { class: 'dq wp-rest' }, this.icon('clock'), h('span', null, text(b.rest))));
      }));
    this.foot.replaceChildren(h('button', { class: 'btn btn--primary btn--xl wp-start', type: 'button',
      dataset: { fk: 'start' }, onClick: () => this.start() }, this.icon('play', 'ic--fill'), t('wp.start')));
    this.renderLast();
    if (more) {
      // "More" only for a note longer than its three lines (measured once laid out)
      requestAnimationFrame(() => {
        if (!this.alive || !noteEl.isConnected) return;
        more.hidden = !this.noteOpen && noteEl.scrollHeight <= noteEl.clientHeight + 1;
      });
    }
  }

  renderLast() {
    if (!this.lastEl) return;
    const at = Array.isArray(this.records) ? lastDone(this.records, this.id) : null;
    this.lastEl.hidden = at === null;
    this.lastEl.textContent = at === null ? '' : t('wp.lastDone', { day: dayValue(at, Date.now()), clock: fmtClock(at) });
  }

  openExercise(id) {
    const close = openExerciseSheet(this.ctx, id, { context: 'workout', onClose: () => this.closers.delete(close) });
    if (typeof close === 'function') this.closers.add(close);
  }

  /** The ⋯ (2.1): your own workout's Edit · Duplicate · Delete, a library workout's Copy to my workouts. */
  openMenu() {
    const { h } = this;
    const ctx = this.ctx;
    const w = this.workout();
    if (!w) return;
    const own = !strengthWorkoutById(w.id);
    const full = isFull(ctx.library?.get?.()?.workouts ?? []);
    const copy = `#/edit/new?kind=strength&from=${encodeURIComponent(w.id)}`;
    let close = () => {};
    const row = (fk, iconName, label, onClick, { danger = false, disabled = false } = {}) => h('button', {
      class: ['list-row', danger && 'list-row--danger'], type: 'button', disabled, dataset: { fk },
      onClick: () => {
        close('done');
        onClick();
      } }, this.icon(iconName, 'list-row__ic'), h('span', { class: 'list-row__main' },
      h('span', { class: 'list-row__title' }, t(label))));
    const share = row('wp-share', 'share', 'share.action', () => {
      import('../share.js').then((m) => m.shareWorkout(ctx, w)).catch((err) => {
        console.warn('[workout] share not loaded', err);
        ctx.ui?.toast?.(t('err.generic'), { kind: 'error' });
      });
    });
    const load = (fn) => import('../share.js').then(fn).catch((err) => {   // 2.3.3: QR code and picture
      console.warn('[workout] share not done', err);
      ctx.ui?.toast?.(t('err.generic'), { kind: 'error' });
    });
    const qr = row('wp-qr', 'qr', 'qr.show', () => load((m) => m.showWorkoutQr(ctx, w)));
    const picture = row('wp-picture', 'image', 'picture.share', () => load((m) => m.shareWorkoutPicture(ctx, w)));
    // 2.9.2: the link in a .txt file, for a friend to open with Choose a file
    const file = row('wp-file', 'download', 'share.file.save', () => load((m) => m.shareWorkout(ctx, w, { file: true })));
    const rows = own ? [
      share, qr, picture, file,
      row('wp-edit', 'edit', 'common.edit', () => ctx.router.go(`#/edit/${encodeURIComponent(w.id)}`)),
      row('wp-duplicate', 'copy', 'sed.duplicate', () => ctx.router.go(copy), { disabled: full }),
      row('wp-delete', 'trash', 'wo.my.deleteOk', () => this.remove(w), { danger: true }),
    ] : [share, qr, picture, file, row('wp-copy', 'copy', 'sed.copy', () => ctx.router.go(copy), { disabled: full })];
    close = (ctx.ui?.sheet ?? ctx.dom.sheet)([h('div', { class: 'list' }, rows),
      full && h('p', { class: 'dq wp-full' }, this.icon('info'), h('span', null, t('sed.full')))].filter(Boolean),
    { title: own ? w.name : t(`sw.${w.id}.name`), cls: 'sheet--wp-menu' });
    if (typeof close === 'function') this.closers.add(close);
  }

  /** Delete one of your workouts: asked first, then gone with Undo (10 s); the page goes back. */
  async remove(w) {
    const ctx = this.ctx;
    const ok = await ctx.ui?.confirm?.({ title: t('wo.my.deleteConfirm', { name: w.name }), okText: t('wo.my.deleteOk'),
      danger: true });
    if (!ok || !this.alive) return;
    let r = null;
    this.leaving = true;   // the page goes back: no "isn't on this phone" in between
    try {
      await ctx.library.update((lib) => {
        r = removeWorkout(lib.workouts, w.id);
        lib.workouts = r.list;
      });
    } catch (err) {
      this.leaving = false;
      console.warn('[workout] not deleted', err);
      ctx.ui?.toast?.(t(err?.code === 'readonly' ? 'wt.kit.readonly' : 'err.generic'), { kind: 'error' });
      return;
    }
    if (!r?.removed) {
      this.leaving = false;
      return;
    }
    const removed = r.removed;
    const index = r.index;
    ctx.ui?.toast?.(t('wo.my.deleted'), { action: { label: t('common.undo'), onClick: () => {
      ctx.library.update((lib) => {
        lib.workouts = restoreWorkout(lib.workouts, removed, index) ?? lib.workouts;
      }).catch((err) => console.warn('[workout] not restored', err));
    } } });
    await historySettled();   // the question's own history step first, so Back leaves this page once
    if (this.alive) ctx.router.back();
  }

  start() {
    const ctx = this.ctx;
    // a second tap while the player opens (a double tap, a slow first load of the player): the workout runs already,
    // so no "Another activity is running" over it
    if (this.started) return;
    const workout = this.workout();
    if (!workout) return;
    // inside the tap: the player's get-ready voice and tones may play (ctx.train.start unlocks audio)
    const ok = ctx.train?.start?.({ workout, from: `#/workout/${encodeURIComponent(workout.id)}` }) === true;
    if (ok) this.started = true;
    else {
      let busy = false;
      try { busy = typeof ctx.activity === 'function' && ctx.activity() !== null; } catch { busy = false; }
      ctx.ui?.toast?.(t(busy ? 'wt.busy' : 'err.generic'), { kind: 'warn' });
    }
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
  id: 'workout',
  /**
   * @param {HTMLElement} root the #view outlet
   * @param {object} ctx app context
   * @param {{ id?: string|null, query?: Record<string, string> }} [params] id: a strength workout id ('st-…', 'sw-…')
   */
  mount(root, ctx, params = {}) {
    current?.destroy();
    current = new WorkoutView(root, ctx, params);
  },
  unmount() {
    current?.destroy();
    current = null;
  },
};

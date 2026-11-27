// The workout page (#/workout/<id>, 2.0 H9; UX_SPEC §5.13, PLAN §4.5): the "whiteboard" before you start — the name,
// "About 8 min · 12 exercises · 13 sets" (estimateSec with the rider's get-ready, workoutTotals), the intensity and
// equipment tags, the note (three lines, then More), "Last done today · 21:40", what My equipment lacks ("Needs band:
// not in My equipment yet. You can still start it." — never a block), then one overline per block ("Circuit · 3 rounds
// · rest 1:00 between rounds") and one row per exercise (a 56 px still, its name, its itemTarget() dose; a tap opens
// the exercise sheet), and the sticky primary Start workout (ctx.train.start({ workout, from }); refused while another
// activity runs, which a toast says). Its parent is #/workouts (app.js parentHash). The model is ../workouts-model.js
// (pure); styles css/workouts.css. A library workout ('st-…') or one of the rider's own (2.1, kv 'library').

import { t } from '../strings.js';
import { fmtClock } from '../../core/format.js';
import { strengthWorkoutById } from '../../core/strength-library.js';
import { stillFigure } from '../figure.js';
import { dotParts, openExerciseSheet } from '../exercise-sheet.js';
import { dayValue, lastDone, workoutPage } from '../workouts-model.js';

/** A name or a copy key as text. */
const text = (v) => (typeof v === 'string' ? v : v?.key ? t(v.key, v.params ?? {}) : '');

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
    // The name is the page's own heading (it wraps, however long); the top bar keeps the back button only.
    this.page = h('div', { class: 'page wp' },
      h('header', { class: 'topbar' },
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('common.back'),
          onClick: () => this.ctx.router.back() }, this.icon('arrow-left')),
        h('span', { class: 'topbar__title', 'aria-hidden': 'true' }),
        h('div', { class: 'topbar__actions' })),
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
    if (!this.alive) return;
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

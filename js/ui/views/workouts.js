// The Workouts tab (#/workouts, 2.0 H9; UX_SPEC §5.13–5.14, PLAN §4.2–4.3, ARCHITECTURE §10 D39): the fifth tab, with
// every piece of workout content. The root: the first-visit "What do you have at home?" card (../whats-new.js), MY
// WORKOUTS (the rider's own: in 2.0 his bike workouts, the first five, "See all (n)", and My bike workouts — the D21
// sheet), LIBRARY (the strength workouts, each a row with its play button, and Bike workouts ›), EXERCISES (the
// catalogue ›) and PLANS (the D22 plan sheet). Sub-lists through `?section=`: `mine` (every own workout), `library`
// (`&kind=strength | bike`: a Strength · Bike switch; strength rows by equipment chip with their intensity, the 11
// bike workouts), `exercises` (the catalogue: search, equipment and area chips, the tiles) and `plans` (the root with
// the plan sheet open over it); `?ex=<id>` opens the exercise sheet over the page. A strength row opens its workout
// page (#/workout/<id>); its play button starts the workout at once (ctx.train.start, refused while another activity
// runs); a bike row opens today's Workouts sheet at its steps, and its play button makes it the next ride's goal. The
// Settings rows of My workouts and Training plan stay until 2.1. Lists, filters and words: ../workouts-model.js (pure);
// styles css/workouts.css. The view reaches the app only through `ctx`.

import { t } from '../strings.js';
import { CATALOGUE } from '../../core/exercises.js';
import { strengthWorkoutById } from '../../core/strength-library.js';
import { library as bikeLibraryOf, workoutGoal } from '../../core/workouts.js';
import { PLANS } from '../../core/plans.js';
import { stillFigure } from '../figure.js';
import { dotParts, openExerciseSheet } from '../exercise-sheet.js';
import { dismissKitToast, kitCard, markWhatsNewSeen, openKitSheet } from '../whats-new.js';
import { openWorkoutsSheet } from '../workout-picker.js';
import { openMyWorkouts } from '../workout-editor.js';
import { openPlanSheet, planRowValue } from '../training-plan.js';
import { openWorkoutOptions } from '../workout-options-sheet.js';
import {
  bikeRow, catalogueAreas, catalogueKinds, exerciseName, exerciseOf, exerciseTiles, filterByKind, libraryChips,
  strengthRow, usualKnob, workoutsModel,
} from '../workouts-model.js';

/** The sub-lists of 2.0 (2.3 adds challenges, 2.4 combos). */
export const SECTIONS = Object.freeze(['mine', 'library', 'exercises', 'plans']);

/** The top bar's title of each sub-list page (plans has none: its sheet opens over the tab's root). */
const SECTION_TITLES = Object.freeze({ mine: 'wt.mine', library: 'wt.library', exercises: 'wt.exercises' });

/**
 * What a #/workouts route shows: its sub-list (null for the tab's root), the Library's Strength or Bike side, and the
 * exercise its `ex` asks to open.
 * @param {Record<string, string>|null|undefined} query
 * @returns {{ section: string|null, kind: 'strength'|'bike', ex: string|null }}
 */
export function workoutsRoute(query) {
  const q = query && typeof query === 'object' ? query : {};
  return {
    section: SECTIONS.includes(q.section) ? q.section : null,
    kind: q.kind === 'bike' ? 'bike' : 'strength',
    ex: typeof q.ex === 'string' && q.ex ? q.ex : null,
  };
}

/**
 * The hash of the same page without its `ex` (the exercise sheet that a deep link opened has closed) or without its
 * `section=plans` (the plan sheet over the root has closed).
 * @param {Record<string, string>|null|undefined} query
 * @param {string[]} drop query keys to leave out
 * @returns {string}
 */
export function workoutsHash(query, drop = []) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(query && typeof query === 'object' ? query : {})) {
    if (!drop.includes(k) && typeof v === 'string') q.set(k, v);
  }
  const s = q.toString();
  return s ? `#/workouts?${s}` : '#/workouts';
}

/** A name or a copy key as text. */
const text = (v) => (typeof v === 'string' ? v : v?.key ? t(v.key, v.params ?? {}) : '');

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

let current = null;

class WorkoutsView {
  constructor(root, ctx, params) {
    this.root = root;
    this.ctx = ctx;
    this.query = isObj(params?.query) ? { ...params.query } : {};
    this.route = workoutsRoute(this.query);
    this.alive = true;
    this.offs = [];
    this.closers = new Set();
    this.started = false;   // a play button worked: this page is on its way out
    this.st = { kind: this.route.kind, chip: 'all', search: '', equip: new Set(), areas: new Set() };
    markWhatsNewSeen();   // the tab has been found: Ride home's what's-new card has done its job
    this.build();
    this.render();
    const ev = ctx.events;
    if (typeof ev?.on === 'function') {
      this.offs.push(ev.on('library', () => this.redraw()));
      this.offs.push(ev.on('settings', ({ patch } = {}) => {
        if (!patch || patch.training || patch.strength || patch.units || patch.bike || patch.display) this.redraw();
      }));
    }
    // deep links: the exercise sheet, else the plan sheet (one sheet at a time: a second would replace the first)
    if (this.route.ex) this.openExercise(this.route.ex, { deepLink: true });
    else if (this.route.section === 'plans') this.openPlans({ deepLink: true });
  }

  get h() { return this.ctx.dom.h; }

  icon(name, cls) { return this.ctx.dom.icon(name, cls); }

  // ---- frame ----

  build() {
    const { h } = this;
    this.body = h('div', { class: 'page__body wt-body' });
    const section = this.route.section === 'plans' ? null : this.route.section;
    let head;
    if (section) {
      head = h('header', { class: 'topbar' },
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('common.back'),
          onClick: () => this.ctx.router.back() }, this.icon('arrow-left')),
        h('h1', { class: 'topbar__title', tabindex: '-1' }, t(SECTION_TITLES[section])),
        h('div', { class: 'topbar__actions' }));
    } else {
      head = h('header', { class: 'page__head' },
        h('h1', { class: 'page__title', tabindex: '-1' }, t('tab.workouts')),
        h('div', { class: 'page__actions' },
          h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('wt.menu'), 'aria-haspopup': 'dialog',
            dataset: { fk: 'menu' }, onClick: () => this.openMenu() }, this.icon('more'))));
    }
    this.page = h('div', { class: ['page', 'wt', section && `wt--${section}`] }, head, this.body);
    this.root.replaceChildren(this.page);
  }

  /** Draw again (the library or the settings changed): the scroll place and the focused control stay; a control that
   * went (the answered "What do you have at home?" card) hands the focus to the page's heading. */
  redraw() {
    if (!this.alive) return;
    const active = globalThis.document?.activeElement;
    const inside = !!(active && this.page.contains(active));
    const fk = inside ? active.dataset?.fk ?? null : null;
    const top = this.page.scrollTop;
    this.render();
    this.page.scrollTop = top;
    if (!inside) return;
    const again = fk ? this.page.querySelector(`[data-fk="${CSS.escape(fk)}"]`) : null;
    (again ?? this.page.querySelector('h1'))?.focus?.({ preventScroll: true });
  }

  render() {
    const section = this.route.section;
    if (section === 'mine') this.renderMine();
    else if (section === 'library') this.renderLibrary();
    else if (section === 'exercises') this.renderExercises();
    else this.renderRoot();
  }

  // ---- shared parts ----

  model() {
    return workoutsModel({ settings: this.ctx.settings, library: this.ctx.library?.get?.() ?? null,
      bikeLibrary: bikeLibraryOf(t).filter(Boolean) });
  }

  sectionHead(titleKey, id, action = null) {
    const { h } = this;
    return h('div', { class: 'wt-sec__head' }, h('h2', { class: 'overline wt-sec__title', id }, t(titleKey)), action);
  }

  /** A 48 px thumbnail: the first drawable figure of `figs`, else an icon. */
  thumb(figs, iconName = 'dumbbell', cls = 'wt-thumb') {
    const { h } = this;
    let svg = null;
    for (const f of figs ?? []) {
      svg = stillFigure(f, { pose: 'clear' });
      if (svg) break;
    }
    return h('span', { class: [cls, !svg && `${cls}--icon`], 'aria-hidden': 'true' }, svg ?? this.icon(iconName));
  }

  /** A row with a main button and a play button. */
  playRow({ id, kind, title, meta, tag = null, thumb, onOpen, onPlay, playLabel }) {
    const { h } = this;
    return h('div', { class: 'list-row wt-row', dataset: { kind, id } },
      h('button', { class: 'wt-row__main', type: 'button', dataset: { fk: `open-${kind}-${id}` }, onClick: onOpen },
        thumb,
        h('span', { class: 'list-row__main' },
          h('span', { class: 'list-row__title wt-row__title' }, title),
          h('span', { class: 'list-row__sub wt-row__meta' }, dotParts(h, meta)),
          tag)),
      h('button', { class: 'icon-btn icon-btn--soft wt-row__play', type: 'button', 'aria-label': playLabel,
        dataset: { fk: `play-${kind}-${id}` }, onClick: onPlay }, this.icon('play', 'ic--fill')));
  }

  strengthItem(row, { withTag = false } = {}) {
    const name = text(row.name);
    return this.playRow({
      id: row.id, kind: 'strength', title: name, meta: text(row.meta),
      tag: withTag ? this.h('span', { class: 'tag wt-row__tag' }, t(`wo.intensity.${row.intensity}`)) : null,
      thumb: this.thumb(row.figs),
      onOpen: () => this.ctx.router.go(`#/workout/${encodeURIComponent(row.id)}`),
      onPlay: () => this.startStrength(row.id),
      playLabel: t('wt.startAria', { name }),
    });
  }

  bikeItem(row, w) {
    return this.playRow({
      id: row.id, kind: 'bike', title: row.name, meta: text(row.meta),
      thumb: this.thumb([], 'workout'),
      onOpen: () => this.track(openWorkoutsSheet(this.ctx, { workoutId: row.id })),
      onPlay: () => this.rideBike(w),
      playLabel: t('wt.rideAria', { name: row.name }),
    });
  }

  /** A navigation row: icon or figures · title · sub · value · chevron. */
  navRow({ fk, lead, title, sub = null, value = null, onClick }) {
    const { h } = this;
    return h('button', { class: 'list-row wt-nav', type: 'button', dataset: { fk }, onClick },
      lead,
      h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, title),
        sub && h('span', { class: 'list-row__sub' }, sub)),
      value !== null && h('span', { class: 'list-row__value u-num' }, value),
      this.icon('chevron-right', 'list-row__chev'));
  }

  bikeButton() {
    return this.h('button', { class: 'btn btn--ghost btn--block wt-mybike', type: 'button', dataset: { fk: 'mybike' },
      onClick: () => this.track(openMyWorkouts(this.ctx)) }, this.icon('edit'), t('wt.mine.bike'));
  }

  track(close) {
    if (typeof close === 'function') this.closers.add(close);
    return close;
  }

  // ---- the root ----

  renderRoot() {
    const { h } = this;
    const m = this.model();
    const parts = [];
    const kit = kitCard(this.ctx, { onClose: () => this.page.querySelector('[data-fk="menu"]')?.focus?.() });
    if (kit) parts.push(kit);
    const custom = Array.isArray(this.ctx.settings?.training?.custom) ? this.ctx.settings.training.custom : [];
    for (const s of m.sections) {
      if (s.id === 'mine') {
        const more = s.total > s.rows.length ? h('button', { class: 'btn btn--text wt-sec__more', type: 'button',
          dataset: { fk: 'see-all' }, onClick: () => this.ctx.router.go('#/workouts?section=mine') },
        t('wt.seeAll', { n: s.total })) : null;
        parts.push(h('section', { class: 'wt-sec', 'aria-labelledby': 'wt-mine' },
          this.sectionHead('wt.mine', 'wt-mine', more),
          h('div', { class: 'list' }, s.rows.map((r) => (r.kind === 'strength' ? this.strengthItem(r)
            : this.bikeItem(r, custom.find((w) => w.id === r.id))))),
          this.bikeButton()));
      } else if (s.id === 'library') {
        parts.push(h('section', { class: 'wt-sec', 'aria-labelledby': 'wt-library' },
          this.sectionHead('wt.library', 'wt-library'),
          h('div', { class: 'list' },
            s.rows.map((r) => this.strengthItem(r)),
            s.bikeCount > 0 && this.navRow({ fk: 'bike-library', lead: this.thumb([], 'workout'),
              title: t('wt.lib.bike'), value: String(s.bikeCount),
              onClick: () => this.ctx.router.go('#/workouts?section=library&kind=bike') }))));
      } else if (s.id === 'exercises') {
        const figs = h('span', { class: 'wt-figs', 'aria-hidden': 'true' },
          s.figs.map((f) => stillFigure(f, { pose: 'clear' })).filter(Boolean).slice(0, 3)
            .map((svg) => h('span', { class: 'wt-figs__one' }, svg)));
        parts.push(h('section', { class: 'wt-sec', 'aria-labelledby': 'wt-exercises' },
          this.sectionHead('wt.exercises', 'wt-exercises'),
          h('div', { class: 'list' }, this.navRow({ fk: 'exercises', lead: figs,
            title: t('wt.count.exercises', { n: s.count }),
            sub: s.kinds.reduce((acc, k, i) => (i ? t('wt.equip.two', { a: acc, b: t(k) }) : t(k)), ''),
            onClick: () => this.ctx.router.go('#/workouts?section=exercises') }))));
      } else if (s.id === 'plans') {
        const plan = this.ctx.settings?.training?.plan ?? null;
        parts.push(h('section', { class: 'wt-sec', 'aria-labelledby': 'wt-plans' },
          this.sectionHead('wt.plans', 'wt-plans'),
          h('div', { class: 'list' }, this.navRow({ fk: 'plans', lead: this.thumb([], 'calendar'),
            title: t('wt.plans.title'),
            sub: s.following ? planRowValue(plan) : t('wt.count.plans', { n: PLANS.length }),
            onClick: () => this.openPlans() }))));
      }
    }
    this.body.replaceChildren(...parts);
  }

  // ---- My workouts ----

  renderMine() {
    const { h } = this;
    const settings = this.ctx.settings;
    const custom = Array.isArray(settings?.training?.custom) ? settings.training.custom : [];
    const knob = usualKnob(settings);
    const own = (this.ctx.library?.get?.()?.workouts ?? []).map((w) => strengthRow(w, { defaults: settings?.strength }))
      .filter(Boolean);
    const bike = custom.map((w) => ({ row: bikeRow(w, knob), w })).filter((x) => x.row);
    const rows = [...own.map((r) => this.strengthItem(r)), ...bike.map(({ row, w }) => this.bikeItem(row, w))];
    this.body.replaceChildren(
      h('p', { class: 'wt-lead' }, t('wt.mine.lead')),
      rows.length ? h('div', { class: 'list' }, rows) : h('p', { class: 'wt-empty' }, t('wt.mine.empty')),
      this.bikeButton());
  }

  // ---- Library ----

  renderLibrary() {
    const { h } = this;
    const kind = this.st.kind;
    const seg = h('div', { class: 'seg wt-seg', role: 'group', 'aria-label': t('wt.library') },
      ['strength', 'bike'].map((k) => h('button', { class: 'seg__btn', type: 'button', 'aria-pressed': String(k === kind),
        dataset: { fk: `seg-${k}` }, onClick: () => {
          if (this.st.kind === k) return;
          this.st.kind = k;
          this.render();
          this.page.querySelector(`[data-fk="seg-${k}"]`)?.focus?.({ preventScroll: true });
        } }, t(`wt.seg.${k}`))));
    const parts = [seg];
    if (kind === 'bike') {
      const knob = usualKnob(this.ctx.settings);
      const lib = bikeLibraryOf(t).filter(Boolean);
      parts.push(h('p', { class: 'wt-lead' }, t('wo.sheet.lead')),
        h('div', { class: 'list' }, lib.map((w) => ({ row: bikeRow(w, knob), w })).filter((x) => x.row)
          .map(({ row, w }) => this.bikeItem(row, w))),
        this.bikeButton());
    } else {
      const rows = this.model().sections.find((s) => s.id === 'library')?.rows ?? [];
      const chips = libraryChips(rows);
      if (!chips.includes(this.st.chip)) this.st.chip = 'all';
      parts.push(
        chips.length > 2 && h('div', { class: 'chips wt-chips', role: 'group', 'aria-label': t('exc.filter.equip') },
          chips.map((c) => h('button', { class: 'chip', type: 'button', 'aria-pressed': String(c === this.st.chip),
            dataset: { fk: `chip-${c}` }, onClick: () => {
              this.st.chip = c;
              this.render();
              this.page.querySelector(`[data-fk="chip-${c}"]`)?.focus?.({ preventScroll: true });
            } }, t(c === 'all' ? 'wt.filter.all' : `equip.${c}`)))),
        h('div', { class: 'list' }, filterByKind(rows, this.st.chip).map((r) => this.strengthItem(r, { withTag: true }))));
    }
    this.body.replaceChildren(...parts.filter(Boolean));
  }

  // ---- Exercises (the catalogue) ----

  renderExercises() {
    const { h } = this;
    const kinds = catalogueKinds(CATALOGUE);
    const areas = catalogueAreas(CATALOGUE);
    const input = h('input', { class: 'input wt-search__input', type: 'search', value: this.st.search,
      placeholder: t('exc.search'), 'aria-label': t('exc.search'), autocomplete: 'off', enterkeyhint: 'search',
      spellcheck: 'false', dataset: { fk: 'search' } });
    const count = h('p', { class: 'exc-count', 'aria-live': 'polite' });
    const grid = h('div', { class: 'exc-grid' });
    const chipRow = (label, values, set, keyOf, fk) => h('div', { class: 'chips exc-chips', role: 'group',
      'aria-label': t(label) }, values.map((v) => h('button', { class: 'chip', type: 'button',
      'aria-pressed': String(set.has(v)), dataset: { fk: `${fk}-${v}`, value: v }, onClick: (e) => {
      if (set.has(v)) set.delete(v); else set.add(v);
      e.currentTarget.setAttribute('aria-pressed', String(set.has(v)));
      this.renderGrid(grid, count);
    } }, t(keyOf(v)))));
    input.addEventListener('input', () => {
      this.st.search = input.value;
      this.renderGrid(grid, count);
    });
    this.body.replaceChildren(
      h('div', { class: 'wt-search' }, this.icon('search', 'wt-search__ic'), input),
      kinds.length > 1 && chipRow('exc.filter.equip', kinds, this.st.equip, (k) => `equip.${k}`, 'equip'),
      areas.length > 1 && chipRow('exc.filter.area', areas, this.st.areas, (a) => `exc.area.${a}`, 'area'),
      count,
      grid);
    this.renderGrid(grid, count);
  }

  renderGrid(grid, count) {
    const { h } = this;
    const tiles = exerciseTiles(CATALOGUE, { query: this.st.search, equip: [...this.st.equip], areas: [...this.st.areas],
      nameOf: (x) => text(exerciseName(x.id)), locale: this.ctx.lang?.locale ?? 'en' });
    const text1 = t('wt.count.exercises', { n: tiles.length });
    if (count.textContent !== text1) count.textContent = text1;
    if (!tiles.length) {
      grid.replaceChildren(h('div', { class: 'exc-none' }, h('p', null, t('exc.none')),
        h('button', { class: 'btn btn--text', type: 'button', dataset: { fk: 'clear' }, onClick: () => {
          this.st.search = '';
          this.st.equip.clear();
          this.st.areas.clear();
          this.renderExercises();
          this.page.querySelector('[data-fk="search"]')?.focus?.({ preventScroll: true });
        } }, t('exc.clear'))));
      return;
    }
    grid.replaceChildren(...tiles.map((tile) => {
      const fig = tile.fig ? stillFigure(tile.fig, { pose: 'clear' }) : null;
      return h('button', { class: 'exc-tile', type: 'button', dataset: { fk: `ex-${tile.id}`, ex: tile.id },
        onClick: () => this.openExercise(tile.id) },
      h('span', { class: ['exc-tile__fig', !fig && 'exc-tile__fig--icon'], 'aria-hidden': 'true' },
        fig ?? this.icon('dumbbell', 'ic--lg')),
      h('span', { class: 'exc-tile__name' }, tile.name),
      h('span', { class: 'exc-tile__meta' }, dotParts(h, text(tile.meta))),
      tile.perSide && h('span', { class: 'tag exc-tile__tag' }, t('exc.eachSide')));
    }));
  }

  // ---- sheets ----

  openExercise(id, { deepLink = false } = {}) {
    // a deep link's sheet that closes (or an id this app does not know) leaves the page at its own address again, so
    // Back, a reload and the tab bar agree with what is on screen
    const strip = () => {
      if (deepLink && this.alive) this.ctx.router.go(workoutsHash(this.query, ['ex']), { replace: true });
    };
    const lib = this.ctx.library?.get?.();
    if (!exerciseOf(id, { exercises: Array.isArray(lib?.exercises) ? lib.exercises : [] })) {
      strip();
      return;
    }
    const close = openExerciseSheet(this.ctx, id, {
      context: 'catalogue',
      onClose: () => {
        this.closers.delete(close);
        strip();
      },
    });
    this.track(close);
  }

  openPlans({ deepLink = false } = {}) {
    const ctx = this.ctx;
    let close = null;
    close = openPlanSheet(ctx, {
      openSheet: (content, opts) => (ctx.ui?.sheet ?? ctx.dom.sheet)(content, { ...opts, onClose: (reason) => {
        opts?.onClose?.(reason);
        this.closers.delete(close);
        if (deepLink && this.alive) ctx.router.go(workoutsHash(this.query, ['section']), { replace: true });
      } }),
    });
    this.track(close);
  }

  openMenu() {
    const { h } = this;
    const ctx = this.ctx;
    dismissKitToast();   // "Saved… in the Workouts menu" has been followed: it would cover the My equipment row
    const row = (fk, iconName, label, onClick) => h('button', { class: 'list-row', type: 'button', dataset: { fk },
      onClick }, this.icon(iconName, 'list-row__ic'), h('span', { class: 'list-row__main' },
      h('span', { class: 'list-row__title' }, t(label))));
    const close = this.track((ctx.ui?.sheet ?? ctx.dom.sheet)(h('div', { class: 'list' },
      row('menu-options', 'settings', 'wt.menu.options', () => this.track(openWorkoutOptions(ctx))),
      row('menu-equipment', 'dumbbell', 'wt.menu.equipment', () => this.track(openKitSheet(ctx))),
      row('menu-counting', 'info', 'wt.menu.counting', () => this.track(ctx.ui?.explain?.('weeklyGoal')))),
    { title: t('tab.workouts'), cls: 'sheet--wt-menu' }));
    return close;
  }

  // ---- starting ----

  startStrength(id) {
    const ctx = this.ctx;
    // a second tap while the player opens (a double tap, a slow first load of the player): the workout runs already,
    // so no "Another activity is running" over it
    if (this.started) return;
    const own = ctx.library?.get?.()?.workouts ?? [];
    const workout = strengthWorkoutById(id) ?? own.find((w) => w?.id === id) ?? null;
    if (!workout) return;
    // inside the tap: the player's get-ready voice and tones may play (ctx.train.start unlocks audio)
    const ok = ctx.train?.start?.({ workout, from: '#/workouts' }) === true;
    if (ok) this.started = true;
    else ctx.ui?.toast?.(t(activityOf(ctx) ? 'wt.busy' : 'err.generic'), { kind: 'warn' });
  }

  rideBike(w) {
    const ctx = this.ctx;
    if (!w || this.started) return;
    if (activityOf(ctx)) {
      ctx.ui?.toast?.(t('wt.busy'), { kind: 'warn' });
      return;
    }
    const goal = workoutGoal(w);   // unresolved: the ride resolves it against the usual level when it starts
    try {
      if (typeof ctx.setGoal === 'function') ctx.setGoal(goal);   // the recorder's next ride and settings.goals.ride
      else Promise.resolve(ctx.saveSettings?.({ goals: { ride: goal } })).catch(() => {});
    } catch (err) {
      console.error('[workouts] ride', err);
      ctx.ui?.toast?.(t('err.generic'), { kind: 'error' });
      return;
    }
    this.started = true;   // on the way to Ride home: a second tap neither sets it again nor toasts twice
    ctx.router.go('#/ride');
    ctx.ui?.toast?.(t('wo.my.next', { name: w.name }));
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

/** The live activity's kind (ctx.activity()), or null. */
function activityOf(ctx) {
  try {
    return typeof ctx?.activity === 'function' ? ctx.activity() : null;
  } catch {
    return null;
  }
}

/** View module (CONTRACT_CHANGES §8.6). */
export default {
  id: 'workouts',
  /**
   * @param {HTMLElement} root the #view outlet
   * @param {object} ctx app context
   * @param {{ id?: string|null, query?: Record<string, string> }} [params] query.section, query.kind, query.ex
   */
  mount(root, ctx, params = {}) {
    current?.destroy();
    current = new WorkoutsView(root, ctx, params);
  },
  unmount() {
    current?.destroy();
    current = null;
  },
};

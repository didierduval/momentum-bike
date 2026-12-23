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
// Settings rows of My workouts and Training plan moved here in 2.1. Lists, filters and words: ../workouts-model.js (pure);
// styles css/workouts.css. The view reaches the app only through `ctx`.
// 2.1 (H5; UX §5.15): [+] New (a strength workout in the editor, #/edit/new?kind=strength; a bike workout in the D21
// sheet), "+ New workout" under My workouts, your own strength workouts first in My workouts (the 50 cap said there),
// the ⋯ entries My equipment (its 2.1 sheet, ../equipment-sheet.js) and Your own exercises (../my-exercise-sheet.js),
// "Only what I have" over the Library's strength rows and the catalogue (remembered on this phone), the rows' tag
// "needs dumbbells", your own exercises in the catalogue (tagged Yours) with its ⋯, and the exercise sheet's "Add to
// a workout…". Editor styles: css/editor.css. 2.3.2 (H2): CHALLENGES before the Library (../friend-challenge.js).
// 2.4 (UX §7.46): the Up next card at the top of the root; 2.4.1: your own plans in PLANS (each opens #/myplan/<id>),
// "+ New plan" there and in ⋯ (../up-next.js, ./my-plan.js).
// 3.0 (ARCHITECTURE §10 D46, UX §7.59): the tab is Train, the start page. Its root, top to bottom: the greeting, the
// running session, the app-wide cards (../hub-cards.js: what's new, last week's recap, the backup reminder, install),
// Today (Up next), the week card, PLANS AND CHALLENGES (your plans, the training plans, this month's challenges, your
// challenges with friends; New plan · New challenge), SESSIONS (each with its ▶ Start) and WORKOUTS — Cardio: Bike
// (#/ride, the Bike page) · Outside (#/outdoor); Body: Strength · Stretch · Yoga · Pilates, each a page of its own
// (`?section=<kind>`: kind chips, Workouts | Exercises, yours then the ready-made ones; "What do you have at home?" on
// Strength) — and the row of every exercise (`?section=exercises`). `?section=bike` lists the bike workouts (yours,
// then the ready-made ones). [+] is Create: a plan, a challenge, a session, a workout, a bike workout, an exercise.
// The 2.x sub-lists (`mine`, `library`, `exercises`, `plans`) still open from old links.
// 4.0.1 (D63): the Bike tile is now Machines' (the bike, the treadmill, the rower, the cross-trainer; ../machine-tabs.js).
// 3.5 (ARCHITECTURE §10 D51, UX §7.64): one view, two modes. Train (#/workouts, mode 'do') holds what you start: the
// date, one notice at a time (../hub-cards.js), the week card, Today (the plan's item with its Start), Start (a tile a
// kind you do), your sessions (▶ chips) and Do it again (▶ chips; not on a day with something planned). Create
// (#/create, mode 'make', ./create.js) holds what you make or change: + New and ⋯ in its head, plans and challenges,
// sessions, workouts by kind and exercises. A kind's page follows its mode: on Train ▶ on every row and nothing to
// make; on Create your workouts open in the editor, + New workout, the ready-made ones are models (+ copies one).
// `?section=outdoor` (Create) lists the outdoor workouts: yours (the editor), + New, the ready-made ones (a copy).

import { t } from '../strings.js';
import { CATALOGUE } from '../../core/exercises.js';
import { strengthWorkoutById } from '../../core/strength-library.js';
import { library as bikeLibraryOf, workoutGoal } from '../../core/workouts.js';
import { isFull } from '../../core/strength-draft.js';
import { stillFigure } from '../figure.js';
import { figureOf } from '../../figure/move.js';   // 4.4 your own exercise as you filmed it (D67)
import { dotParts, openExerciseSheet } from '../exercise-sheet.js';
import { exerciseWords } from '../exercise-words.js';   // 4.6 (D69) "legs", "band"
import { findField, nothingFound } from '../find-field.js';
import { dismissKitToast, readUiMemory, writeUiMemory } from '../whats-new.js';
import { equipmentRowValue, openEquipmentSheet } from '../equipment-sheet.js';
import { openMyExerciseSheet, openMyExercises } from '../my-exercise-sheet.js';
import { openWorkoutsSheet } from '../workout-picker.js';
import { NEW_STRENGTH, newStrength, openAddTo } from '../add-to-workout.js';   // 4.6: the search's too
import { openMyWorkouts } from '../workout-editor.js';
import { listedPlans, openPlanSheet, planRowValue } from '../training-plan.js';
import { openWorkoutOptions } from '../workout-options-sheet.js';
import { friendChallengeRows, openCreateSheet as openChallengeSheet } from '../friend-challenge.js';
import { createPlan, createUpNext, planSub } from '../up-next.js';
import { barActions, pageHead, searchButton, tourButton } from '../page-head.js';   // 4.0 (D61), 4.6 (D69), 4.10 (D74)
import { machinesOf, machinesPlace } from '../machine-tabs.js';   // 4.0.1 (D63) the bike is one of the machines
import { combosOf, comboSub, createCombo, createComboCard } from '../combo-run.js';   // 2.4.2 Sessions
import {
  bikeRow, catalogueAreas, catalogueKinds, catalogueStyles, equipmentAnswered, exerciseFits, exerciseName, exerciseOf, exerciseTiles,
  filterByKind, fitsBasis, libraryChips, ownExerciseList, strengthRow, usualKnob, workoutFits, workoutsModel,
  workoutsOfKind,
} from '../workouts-model.js';
import { styleOf } from '../../core/exercises.js';
import { challengeRows } from '../challenge.js';   // 3.0 this month's challenges on Train
import { createHubCards } from '../hub-cards.js';   // 3.0 the app-wide cards, Ride home's until 2.18
import { openOutdoorEditor, ownOutdoor } from '../outdoor-workout-sheets.js';   // 3.5 (D51) Create › Outside
import { OUTDOOR_WORKOUT_LIMITS, READY_OUTDOOR } from '../../core/outdoor-workouts.js';
import { outdoorWorkoutMeta, outdoorWorkoutName } from '../outdoor-workout-words.js';
import { SPORT_ICON } from '../outdoor-format.js';
import { sportOf } from '../../outdoor/geo.js';
import { activityOn } from '../../core/settings.js';   // 3.2 (E8) the activities you do
import { createDoAgain, STYLE_ICON } from '../do-again.js';   // 3.2 (E7) Do it again
import { readySessions } from '../../core/ready-sessions.js';   // 3.2 (E6) ready-made sessions
import { putCombo, newCombo } from '../../core/combo.js';

export { NEW_STRENGTH };

/**
 * Whether "Only what I have" is on: the rider's choice on this phone, else on once he has said what he has.
 * @param {object|null} ui the 'momentum.ui' memory
 * @param {object|null} equipment kv 'library'.equipment
 * @returns {boolean}
 */
export function onlyMineOn(ui, equipment) {
  return typeof ui?.onlyMine === 'boolean' ? ui.onlyMine : equipmentAnswered(equipment);
}

/** 3.0 (D46): the kinds of workout the strength engine plays (4.20: mobility too), each a page of Train (exercises.STYLES). */
export const BODY_KINDS = Object.freeze(['strength', 'stretch', 'mobility', 'yoga', 'pilates']);

/** The sub-lists of 2.0 (2.3 adds challenges, 2.4 combos); 3.0 the bike workouts and the four kinds' pages; 3.5
 * (D51) the outdoor workouts (Create's). */
export const SECTIONS = Object.freeze(['mine', 'library', 'exercises', 'plans', 'bike', 'outdoor', ...BODY_KINDS]);

/** The top bar's title of each sub-list page (plans has none: its sheet opens over the tab's root). */
const SECTION_TITLES = Object.freeze({ mine: 'wt.mine', library: 'wt.library', exercises: 'wt.exercises',
  bike: 'wt.lib.bike', outdoor: 'train.kind.outdoor', strength: 'train.kind.strength', stretch: 'train.kind.stretch',
  mobility: 'train.kind.mobility', yoga: 'train.kind.yoga', pilates: 'train.kind.pilates' });

/** 3.0: each kind's icon (index.html's sprite). */
const KIND_ICONS = Object.freeze({ strength: 'dumbbell', stretch: 'stretch', mobility: 'mobility', yoga: 'yoga', pilates: 'pilates' });

/** How often the greeting, the week and the cards look at the clock (a new day, a new week, a "Later" running out). */
const CLOCK_MS = 30_000;

/**
 * What a #/workouts route shows: its sub-list (null for the tab's root), the Library's Strength or Bike side, the
 * exercise its `ex` asks to open, and (3.0) a kind page's Workouts or Exercises side (`tab=exercises`).
 * @param {Record<string, string>|null|undefined} query
 * @returns {{ section: string|null, kind: 'strength'|'bike', ex: string|null, tab: 'workouts'|'exercises' }}
 */
export function workoutsRoute(query) {
  const q = query && typeof query === 'object' ? query : {};
  return {
    section: SECTIONS.includes(q.section) ? q.section : null,
    kind: q.kind === 'bike' ? 'bike' : 'strength',
    ex: typeof q.ex === 'string' && q.ex ? q.ex : null,
    tab: q.tab === 'exercises' ? 'exercises' : 'workouts',
  };
}

/**
 * The hash of the same page without its `ex` (the exercise sheet that a deep link opened has closed) or without its
 * `section=plans` (the plan sheet over the root has closed).
 * @param {Record<string, string>|null|undefined} query
 * @param {string[]} drop query keys to leave out
 * @param {string} [base] 3.5 (D51): '#/create' for Create's pages
 * @returns {string}
 */
export function workoutsHash(query, drop = [], base = '#/workouts') {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(query && typeof query === 'object' ? query : {})) {
    if (!drop.includes(k) && typeof v === 'string') q.set(k, v);
  }
  const s = q.toString();
  return s ? `${base}?${s}` : base;
}

/** A name or a copy key as text. */
const text = (v) => (typeof v === 'string' ? v : v?.key ? t(v.key, v.params ?? {}) : '');

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * 3.2 (E6): the ready-made sessions — ▶ starts one, + makes it yours (then its page opens). 4.6: the search opens it too.
 * @param {object} ctx app context
 * @returns {(reason?: string) => void} close
 */
export function openReadySessions(ctx) {
  const { h, icon } = ctx.dom;
  let close = () => {};
  const list = readySessions({ bikeOn: activityOn(ctx.settings, 'bike') }).map((s) => ({ ...s, name: t(s.name),
    parts: s.parts.map((p) => ({ ...p })) }));
  const start = (s) => {
    if (activityOf(ctx) && ctx.combo?.active !== true) {
      ctx.ui?.toast?.(t('wt.busy'), { kind: 'warn' });
      return;
    }
    close('done');
    ctx.combo?.start?.(s);
  };
  const copy = async (s) => {
    let made = null;
    try {
      await ctx.library.update((l) => {
        const own = l.combos ?? [];
        made = newCombo({ now: Date.now(), name: s.name, parts: s.parts, taken: own.map((c) => c?.id),
          names: own.map((c) => c?.name).filter((n) => typeof n === 'string') });
        const r = made ? putCombo(own, made) : { saved: false };
        if (!r.saved) throw Object.assign(new Error('full'), { code: 'full' });
        l.combos = r.list;
      });
    } catch (err) {
      console.warn('[train] ready session not copied', err);
      ctx.ui?.toast?.(t(err?.code === 'full' ? 'combo.full' : 'err.generic'), { kind: 'error' });
      return;
    }
    close('done');
    ctx.ui?.toast?.(t('rs.copied', { name: made.name }), { icon: 'check' });
    ctx.router.go(`#/combo/${encodeURIComponent(made.id)}`);
  };
  close = (ctx.ui?.sheet ?? ctx.dom.sheet)(h('div', { class: 'list rs-list' }, list.map((s) => h('div', {
    class: 'list-row wt-row', dataset: { id: s.id } },
  h('div', { class: 'wt-row__main rs-row__main' }, h('span', { class: 'wt-thumb wt-thumb--icon', 'aria-hidden': 'true' }, icon('route')),
    h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title wt-row__title' }, s.name),
      h('span', { class: 'list-row__sub wt-row__meta' }, comboSub(ctx, s)))),
  h('button', { class: 'icon-btn icon-btn--soft', type: 'button', 'aria-label': t('rs.copyAria', { name: s.name }),
    dataset: { fk: `rs-copy-${s.id}` }, onClick: () => copy(s) }, icon('plus')),
  h('button', { class: 'icon-btn icon-btn--soft wt-row__play', type: 'button', 'aria-label': t('train.startSession',
    { name: s.name }), dataset: { fk: `rs-play-${s.id}` }, onClick: () => start(s) }, icon('play', 'ic--fill'))))),
  { title: t('rs.title'), cls: 'sheet--wt-menu' });
  return close;
}

let current = null;

class WorkoutsView {
  /** @param {'do'|'make'} [mode] 3.5 (D51): Train (#/workouts) or Create (#/create) */
  constructor(root, ctx, params, mode = 'do') {
    this.root = root;
    this.ctx = ctx;
    this.mode = mode === 'make' ? 'make' : 'do';
    this.base = this.mode === 'make' ? '#/create' : '#/workouts';
    this.query = isObj(params?.query) ? { ...params.query } : {};
    this.route = workoutsRoute(this.query);
    this.atRoot = !this.route.section || this.route.section === 'plans';
    this.pickKind = null;   // 3.5: what Today shows ('today' hides Do it again)
    this.alive = true;
    this.offs = [];
    this.closers = new Set();
    this.started = false;   // a play button worked: this page is on its way out
    this.st = { kind: this.route.kind, chip: 'all', search: '', styles: new Set(), equip: new Set(), areas: new Set() };
    // 3.0: a kind's page shows that kind's exercises only (its chips switch the page)
    this.fixedStyle = BODY_KINDS.includes(this.route.section) ? this.route.section : null;
    if (this.fixedStyle) this.st.styles.add(this.fixedStyle);
    // 2.4: Up next on Train's root (it reads the records and follows the events itself); 3.5: not on Create
    this.upNext = !this.atRoot || this.mode === 'make' ? null
      : createUpNext(ctx, { where: 'workouts', onPick: (kind) => this.onPick(kind) });
    // 2.4.2: the running session's card, above Up next
    this.comboCard = this.upNext ? createComboCard(ctx, { where: 'workouts' }) : null;
    // 3.0: Train's app-wide cards and the records its week card and challenge rows read
    this.hub = this.upNext ? createHubCards(ctx, { place: 'train' }) : null;
    this.again = this.hub ? createDoAgain(ctx, { chips: true }) : null;   // 3.2 (E7); 3.5 a row of chips
    this.records = null;
    // 2.1: a visit no longer closes Ride home's what's-new card (only its ✕ and Show me do): 2.0's card pointed only
    // to this tab, 2.1's also tells of Settings' nine pages, and an update that lands here would lose it unseen
    this.build();
    this.render();
    const ev = ctx.events;
    if (typeof ev?.on === 'function') {
      for (const type of ['library', 'day']) this.offs.push(ev.on(type, () => this.redraw()));   // 4.16.1: 'day'
      this.offs.push(ev.on('settings', ({ patch } = {}) => {
        if (!patch || patch.training || patch.strength || patch.units || patch.bike || patch.display || patch.activities
          || patch.profile) this.redraw();
      }));
      if (this.atRoot) {   // 3.5: Create's challenge rows read the records too
        for (const type of ['ride-saved', 'ride-deleted', 'ride-updated']) this.offs.push(ev.on(type, () => this.loadRecords()));
      }
    }
    if (this.atRoot) this.loadRecords();
    if (this.hub) {
      const clock = setInterval(() => this.tick(), CLOCK_MS);
      this.offs.push(() => clearInterval(clock));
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
    const make = this.mode === 'make';
    let head;
    if (section) {
      const body = BODY_KINDS.includes(section);
      const newLabel = section === 'bike' ? 'sed.new.bike' : section === 'outdoor' ? 'ow.new' : 'sed.newWorkout';
      head = h('header', { class: 'topbar' },
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('common.back'),
          onClick: () => this.ctx.router.back() }, this.icon('arrow-left')),
        h('h1', { class: 'topbar__title', tabindex: '-1' }, t(SECTION_TITLES[section])),
        barActions(this.ctx,
          // 2.1: the catalogue's ⋯ — My equipment, Your own exercises (3.0: on a kind's page too)
          (section === 'exercises' || body) && h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('wt.menu'),
            'aria-haspopup': 'dialog', dataset: { fk: 'exc-menu' }, onClick: () => this.openCatalogueMenu() },
          this.icon('more')),
          // 3.0: a new workout of the page's kind; 3.5 (D51): Create's pages only (Train's are for starting)
          make && (section === 'bike' || section === 'outdoor' || body) && h('button', { class: 'icon-btn',
            type: 'button', dataset: { fk: 'new-kind' }, 'aria-label': t(newLabel),
            onClick: () => (section === 'bike' ? this.track(openMyWorkouts(this.ctx, { startNew: true }))
              : section === 'outdoor' ? this.track(openOutdoorEditor(this.ctx, { sport: 'run' }))
                : this.newStrength()) }, this.icon('plus'))));
    } else if (make) {
      // 3.5 (D51): Create's head — its title, + New (everything you can make) and ⋯ (Train's until 3.4)
      head = h('header', { class: 'page__head cr-head' },
        h('button', { class: 'icon-btn cr-head__back', type: 'button', 'aria-label': t('common.back'),   // 4.0: under Train
          onClick: () => this.ctx.router.back() }, this.icon('arrow-left')),
        h('h1', { class: 'page__title', tabindex: '-1' }, t('train.create')),
        h('div', { class: 'page__actions' },
          h('button', { class: 'btn btn--primary btn--sm cr-new', type: 'button', 'aria-haspopup': 'dialog',
            dataset: { fk: 'new' }, onClick: () => this.openNew() }, this.icon('plus'),
            h('span', { class: 'cr-new__label' }, t('cr.new'))),
          searchButton(this.ctx), tourButton(this.ctx),
          h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('wt.menu'), 'aria-haspopup': 'dialog',
            dataset: { fk: 'menu' }, onClick: () => this.openMenu() }, this.icon('more'))));
    } else {
      head = pageHead(this.ctx, { title: t('today.tab.train') });   // 4.0 (D61): as every tab; the date is Today's
    }
    // 4.6 (D69, UX §7.78): the pages with exercises (Train, Create, a kind's page, the catalogue) have the field right under
    // their head. It is never drawn again, so the keyboard stays while what it finds changes.
    this.find = this.atRoot || section === 'exercises' || this.fixedStyle ? findField({ dom: this.ctx.dom, label: t('exc.search'),
      fk: 'search', onInput: (words) => this.type(words), onEnter: () => this.list?.grid.querySelector('[data-ex]')?.click() }) : null;
    this.page = h('div', { class: ['page', 'wt', make && 'wt--make', section && `wt--${section}`] }, head,
      this.find && h('div', { class: 'wt-find' }, this.find.el), this.body);
    this.root.replaceChildren(this.page);
  }

  /** Draw again (the library or the settings changed): the scroll place and the focused control stay; a control that
   * went (the answered "What do you have at home?" card) hands the focus to the page's heading. */
  redraw() {
    if (!this.alive) return;
    const active = globalThis.document?.activeElement;
    const inside = !!(active && this.page.contains(active));
    const fk = inside ? active.dataset?.fk ?? null : null;
    this.renderInPlace();
    if (!inside) return;
    const again = fk ? this.page.querySelector(`[data-fk="${CSS.escape(fk)}"]`) : null;
    (again ?? this.page.querySelector('h1'))?.focus?.({ preventScroll: true });
  }

  render() {
    const section = this.route.section;
    let hub = false;
    if (this.typed) this.renderExercises();   // 4.6: what the words find, in the place of the page
    else if (section === 'mine') this.renderMine();
    else if (section === 'library') this.renderLibrary();
    else if (section === 'exercises') this.renderExercises();
    else if (section === 'bike') this.renderBikeWorkouts();
    else if (section === 'outdoor') this.renderOutdoorWorkouts();   // 3.5 (D51)
    else if (BODY_KINDS.includes(section)) this.renderKind(section);
    else {
      this.renderRoot();
      hub = true;
    }
    // 4.13 (D77): Train's and Create's own page has its cards in two columns on a tablet (css/tablet.css)
    this.body.className = hub ? 'page__body wt-body wt-body--hub' : 'page__body wt-body';
  }

  /** 4.6: whether the field has something in it. */
  get typed() { return this.st.search.trim() !== ''; }

  /** 4.6: another letter in the field. The page comes back as it was when the field is empty again. */
  type(words) {
    const before = this.typed;
    this.st.search = words;
    if (before && this.typed) this.renderGrid();
    else this.render();
    this.page.scrollTop = 0;
  }

  /** Draw again where the rider is: the page's scroll place and each chip row's (2.1). A drawing builds the chip rows
   * anew at their start, so the chip he had scrolled to and pressed would slide out of sight. */
  renderInPlace() {
    const top = this.page.scrollTop;
    const lefts = [...this.page.querySelectorAll('.chips')].map((row) => row.scrollLeft);
    this.render();
    this.page.scrollTop = top;
    this.page.querySelectorAll('.chips').forEach((row, i) => { if (lefts[i]) row.scrollLeft = lefts[i]; });
  }

  // ---- shared parts ----

  model() {
    return workoutsModel({ settings: this.ctx.settings, library: this.lib(), bikeLibrary: bikeLibraryOf(t).filter(Boolean),
      exercises: this.catalogue() });
  }

  lib() { return this.ctx.library?.get?.() ?? null; }

  /** The catalogue and your own exercises (2.1; read through exercises.validateOwnExercise). */
  catalogue() { return [...CATALOGUE, ...ownExerciseList(this.lib())]; }

  /** "Only what I have" (2.1): the rider's switch on this phone, else on once he has said what he has. */
  onlyMine() { return onlyMineOn(readUiMemory(), this.lib()?.equipment ?? null); }

  /** The "Only what I have" switch row (built with ctx.dom, as the rest of the tab). */
  onlyMineRow() {
    const { h } = this;
    const on = this.onlyMine();
    const sw = h('button', { class: 'switch', type: 'button', role: 'switch', 'aria-checked': String(on),
      'aria-label': t('equipSheet.onlyMine'), 'aria-describedby': 'wt-only-sub', dataset: { fk: 'only-mine' },
      onClick: () => {
        writeUiMemory({ onlyMine: !this.onlyMine() });
        this.renderInPlace();
        this.page.querySelector('[data-fk="only-mine"]')?.focus?.({ preventScroll: true });
      } }, h('span', { class: 'switch__thumb' }));
    const row = h('div', { class: 'list-row list-row--static sed-switch' },
      h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, t('equipSheet.onlyMine')),
        h('span', { class: 'list-row__sub', id: 'wt-only-sub' }, t('equipSheet.onlyMineSub'))), sw);
    row.addEventListener('click', (e) => { if (!sw.contains(e.target)) sw.click(); });
    return h('div', { class: 'list wt-only' }, row);
  }

  /** "+ New workout" (2.1): the New sheet; at 50 strength workouts the cap line says why there is no more room. */
  newButton() {
    return this.h('button', { class: 'btn btn--ghost btn--block wt-new', type: 'button', dataset: { fk: 'new-workout' },
      onClick: () => this.openNew() }, this.icon('plus'), t('sed.newWorkout'));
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
    const { h } = this;
    // the intensity (the Library's sub-list) and, 2.1, what My equipment lacks: "needs dumbbells" (text, not colour)
    const tags = [withTag && h('span', { class: 'tag wt-row__tag' }, t(`wo.intensity.${row.intensity}`)),
      row.needs && h('span', { class: 'tag wt-row__tag wt-row__needs' }, text(row.needs))].filter(Boolean);
    return this.playRow({
      id: row.id, kind: 'strength', title: name, meta: text(row.meta),
      tag: tags.length ? h('span', { class: 'wt-row__tags' }, tags) : null,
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

  /** 2.13.0 (UX §7.53): Outside — one row to #/outdoor. */
  outdoorSection() {
    const { h } = this;
    return h('section', { class: 'wt-sec', 'aria-labelledby': 'wt-outdoor' },
      this.sectionHead('out.wt.head', 'wt-outdoor'),
      h('div', { class: 'list' }, this.navRow({ fk: 'outdoor', lead: this.thumb([], 'route'),
        title: t('out.wt.title'), sub: t('out.wt.sub'), onClick: () => this.ctx.router.go('#/outdoor') })));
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
    if (this.mode === 'make') this.renderCreate();
    else this.renderTrain();
  }

  /** 3.5 (D51): Train — what you start; on a usual day one screen. */
  renderTrain() {
    const parts = [];
    if (this.comboCard) parts.push(this.comboCard.el);   // a session on its way
    if (this.hub) parts.push(this.hub.week);   // the week card (4.0: the notices are Today's)
    if (this.upNext) parts.push(this.upNext.el);   // Today: the plan's item and its Start
    parts.push(this.startTiles(), this.createRow(), this.sessionChips());
    // 3.2 (E7): the last three things done, each one tap away — 3.5: not on a day with something planned
    if (this.again && this.pickKind !== 'today') {
      if (this.records) this.again.update(this.records);
      parts.push(this.again.el);
    }
    this.body.replaceChildren(...parts.filter(Boolean));
  }

  /** 4.0 (D61): Create left the tab bar; Train opens it (plans, sessions, workouts, exercises, challenges). */
  createRow() {
    return this.h('div', { class: 'list' }, this.navRow({ fk: 'create', lead: this.thumb([], 'edit'), title: t('train.create'),
      sub: t('today.createSub'), onClick: () => this.ctx.router.go('#/create') }));
  }

  /** 3.5 (D51): Create — what you make or change: plans and challenges, sessions, workouts by kind, exercises. */
  renderCreate() {
    this.body.replaceChildren(...[this.plansSection(), this.sessions(), this.createKinds(), this.exercisesSection()]
      .filter(Boolean));
  }

  /** 3.5: Today's pick changed ('today', 'open', 'next', 'suggest' or null): Do it again shows on a day without one. */
  onPick(kind) {
    if (kind === this.pickKind) return;
    this.pickKind = kind;
    if (this.alive && this.atRoot && this.mode === 'do' && this.page) this.renderInPlace();
  }

  /** 3.0: the records the week card and the challenge rows read (every kind, read again when one is saved). */
  async loadRecords() {
    let list = [];
    try {
      list = await this.ctx.db?.rides?.list?.() ?? [];
    } catch (err) {
      console.warn('[train] records', err);
    }
    if (!this.alive) return;
    this.records = Array.isArray(list) ? list : [];
    this.hub?.update(this.records);
    this.again?.update(this.records);
    this.redraw();
  }

  /** 3.0: the clock — a new week, a card's "Later" running out. */
  tick() {
    if (!this.alive) return;
    this.hub?.tick();
  }

  /** 3.0: PLANS AND CHALLENGES — your plans, the training plans, this month's challenges, your challenges with friends. */
  plansSection() {
    const { h } = this;
    const ctx = this.ctx;
    const plan = ctx.settings?.training?.plan ?? null;
    const rows = (this.lib()?.plans ?? []).map((p) => this.navRow({
      fk: `myplan-${p.id}`, lead: this.thumb([], 'calendar'), title: p.name || t('myplan.untitled'),
      sub: planSub(ctx, p), onClick: () => ctx.router.go(`#/myplan/${encodeURIComponent(p.id)}`) }));
    rows.push(this.navRow({ fk: 'plans', lead: this.thumb([], 'calendar'), title: t('wt.plans.title'),
      sub: typeof plan?.id === 'string' ? planRowValue(plan)
        : t('wt.count.plans', { n: listedPlans(ctx.settings?.activities?.bike !== false).length }),
      onClick: () => this.openPlans() }));
    if (this.records) {
      for (const c of challengeRows(this.records, { now: Date.now() })) rows.push(this.challengeRow(c));
    }
    rows.push(...friendChallengeRows(ctx));
    return h('section', { class: 'wt-sec', 'aria-labelledby': 'wt-plans' },
      this.sectionHead('train.plans', 'wt-plans'),
      h('div', { class: 'list' }, rows),
      h('div', { class: 'hub-new' },
        h('button', { class: 'btn btn--ghost wt-new', type: 'button', dataset: { fk: 'new-plan' },
          onClick: () => createPlan(ctx) }, this.icon('plus'), t('myplan.new')),
        h('button', { class: 'btn btn--ghost wt-new', type: 'button', dataset: { fk: 'fch-new' },
          onClick: () => this.track(openChallengeSheet(ctx)) }, this.icon('plus'), t('fch.new'))));
  }

  /** 3.0: a month's challenge as a row — its goal, "so far", a bar — opening its card (#/stats?only=challenges). */
  challengeRow(c) {
    const { h } = this;
    return h('button', { class: 'list-row wt-nav hub-chal', type: 'button', dataset: { fk: `chal-${c.id}` },
      onClick: () => this.ctx.router.go('#/stats?only=challenges') },
    h('span', { class: 'wt-thumb wt-thumb--icon', 'aria-hidden': 'true' }, this.icon('trophy')),
    h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, c.title),
      h('span', { class: 'list-row__sub' }, c.sub),
      h('span', { class: 'hub-chal__bar', role: 'img', 'aria-label': c.bar, style: { '--p': c.p.toFixed(3) } },
        h('span', { class: 'hub-chal__fill' }))),
    this.icon('chevron-right', 'list-row__chev'));
  }

  /**
   * 3.5 (D51): a tile a kind you do (Settings › General › Activities) — one word under its icon, in its family's
   * colours: Train's Start (Machines, Outside, a kind's page to start from) or Create's workouts (a kind's page in
   * Create). The name never breaks inside a word (3.4's "Renforceme/nt"): css/workouts.css hyphenates it. 4.0.1 (D63):
   * the bike is one of the machines — one tile, opening the machine shown last; Create keeps "Bike", its workouts.
   * @param {'do'|'make'} mode
   */
  kindTiles(mode) {
    const { h } = this;
    const ctx = this.ctx;
    const make = mode === 'make';
    const tile = (k, iconName, href, family, name = t(`train.kind.${k}`)) => h('button', {
      class: ['tr-tile', `tr-tile--${family}`], type: 'button',
      dataset: { fk: `${make ? 'make' : 'kind'}-${k}` }, onClick: () => ctx.router.go(href) },
    h('span', { class: 'tr-tile__ic', 'aria-hidden': 'true' }, this.icon(iconName)),
    h('span', { class: 'tr-tile__label' }, name));
    const mach = machinesPlace(ctx.settings);
    return [
      make ? activityOn(ctx.settings, 'bike') && tile('bike', 'bike', '#/create?section=bike', 'cardio')
        : machinesOf(ctx.settings).length > 0 && tile('machines', mach.icon, mach.href, 'cardio', mach.name),
      activityOn(ctx.settings, 'outdoor')
        && tile('outdoor', 'route', make ? '#/create?section=outdoor' : '#/outdoor', 'cardio'),
      ...BODY_KINDS.filter((k) => activityOn(ctx.settings, k)).map((k) => tile(k, KIND_ICONS[k],
        `${make ? '#/create' : '#/workouts'}?section=${k}`, 'body')),
    ].filter(Boolean);
  }

  /** 3.5 (D51): Train's START — the kinds you do, one tap each. */
  startTiles() {
    const tiles = this.kindTiles('do');
    if (!tiles.length) return null;
    return this.h('section', { class: 'wt-sec', 'aria-labelledby': 'tr-start' },
      this.sectionHead('tr.start', 'tr-start'), this.h('div', { class: 'tr-tiles' }, tiles));
  }

  /** 3.5 (D51): Create's WORKOUTS — a kind's page each (yours, + New workout, the ready-made ones to copy). */
  createKinds() {
    const tiles = this.kindTiles('make');
    if (!tiles.length) return null;
    return this.h('section', { class: 'wt-sec', 'aria-labelledby': 'wt-kinds' },
      this.sectionHead('train.workouts', 'wt-kinds'), this.h('div', { class: 'tr-tiles' }, tiles));
  }

  /** 3.5 (D51): Create's EXERCISES — your own (their sheet, with New exercise) and every exercise (the catalogue). */
  exercisesSection() {
    const { h } = this;
    const all = this.catalogue();
    const figs = h('span', { class: 'wt-figs', 'aria-hidden': 'true' },
      all.slice(0, 12).map((x) => figureOf(x)).filter(Boolean).slice(0, 6)
        .map((f) => stillFigure(f, { pose: 'clear' })).filter(Boolean).slice(0, 3)
        .map((svg) => h('span', { class: 'wt-figs__one' }, svg)));
    return h('section', { class: 'wt-sec', 'aria-labelledby': 'wt-exercises' },
      this.sectionHead('wt.exercises', 'wt-exercises'),
      h('div', { class: 'list' },
        this.navRow({ fk: 'own-exercises', lead: this.thumb([], 'edit'), title: t('myex.menu'),
          value: String(ownExerciseList(this.lib()).length), onClick: () => this.track(openMyExercises(this.ctx)) }),
        this.navRow({ fk: 'exercises', lead: figs, title: t('train.allExercises', { n: all.length }),
          sub: t('train.allExercisesSub'), onClick: () => this.ctx.router.go('#/create?section=exercises') })));
  }

  /** 3.5 (D51): Train's sessions as ▶ chips — a tap starts one (a session's page is Create's). */
  sessionChips() {
    const { h } = this;
    const list = combosOf(this.ctx);
    if (!list.length) return null;
    return h('section', { class: 'wt-sec', 'aria-labelledby': 'tr-sessions' },
      this.sectionHead('tr.sessions', 'tr-sessions'),
      h('div', { class: 'tr-chips' }, list.map((c) => {
        const name = c.name || t('combo.untitled');
        return h('button', { class: 'tr-chip', type: 'button', dataset: { fk: `play-combo-${c.id}` },
          'aria-label': t('train.startSession', { name }), onClick: () => this.startCombo(c) },
        h('span', { class: 'tr-chip__ic', 'aria-hidden': 'true' }, this.icon('route')),
        h('span', { class: 'tr-chip__name' }, name),
        h('span', { class: 'tr-chip__play', 'aria-hidden': 'true' }, this.icon('play', 'ic--fill')));
      })));
  }


  /** 2.4.2 (UX §7.47): SESSIONS — your sessions (each opens #/combo/<id>) and "+ New session". */
  sessions() {
    const { h } = this;
    const list = combosOf(this.ctx);
    // 3.0 (E5): each session; 3.5 (D51): Create's — a row to its page (Train's chips start them)
    return h('section', { class: 'wt-sec', 'aria-labelledby': 'wt-combos' },
      this.sectionHead('combo.sec', 'wt-combos'),
      list.length > 0 ? h('div', { class: 'list' }, list.map((c) => this.navRow({ fk: `open-combo-${c.id}`,
        lead: this.thumb([], 'route'), title: c.name || t('combo.untitled'), sub: comboSub(this.ctx, c),
        onClick: () => this.ctx.router.go(`#/combo/${encodeURIComponent(c.id)}`) })))
        : h('p', { class: 'wt-empty' }, t(this.ctx.settings?.activities?.bike === false ? 'combo.emptyListNoBike'
          : 'combo.emptyList')),
      h('button', { class: 'btn btn--ghost btn--block wt-new', type: 'button', dataset: { fk: 'new-combo' },
        onClick: () => createCombo(this.ctx) }, this.icon('plus'), t('combo.new')),
      // 3.2 (E6): the ready-made sessions, started at once or copied into yours
      h('div', { class: 'list' }, this.navRow({ fk: 'ready-sessions', lead: this.thumb([], 'route'),
        title: t('rs.row'), sub: t('rs.rowSub', { n: readySessions({ bikeOn: activityOn(this.ctx.settings, 'bike') }).length }),
        onClick: () => this.track(openReadySessions(this.ctx)) })));
  }

  // ---- 3.0: a kind's page (Strength, Stretch, Yoga, Pilates) ----

  /** The page's head rows: the four kinds as chips, then Workouts | Exercises (n); each switches the address. */
  kindHead(kind) {
    const { h } = this;
    const ctx = this.ctx;
    const tab = this.route.tab;
    const go = (q) => ctx.router.go(`${this.base}?${new URLSearchParams(q).toString()}`, { replace: true });
    const exercises = this.catalogue().filter((x) => styleOf(x) === kind).length;
    return [
      h('div', { class: 'chips wt-chips hub-kinds', role: 'group', 'aria-label': t('train.kindsAria') },
        BODY_KINDS.filter((k) => k === kind || activityOn(ctx.settings, k)).map((k) => h('button', { class: 'chip',
          type: 'button', 'aria-pressed': String(k === kind),
          dataset: { fk: `kind-${k}` }, onClick: () => {
            if (k !== kind) go(tab === 'exercises' ? { section: k, tab } : { section: k });
          } }, t(`train.kind.${k}`)))),
      h('div', { class: 'seg wt-seg', role: 'group', 'aria-label': t(`train.kind.${kind}`) },
        [['workouts', t('train.tab.workouts')], ['exercises', t('train.tab.exercises', { n: exercises })]].map(([id, label]) => h(
          'button', { class: 'seg__btn', type: 'button', 'aria-pressed': String(id === tab), dataset: { fk: `tab-${id}` },
            onClick: () => {
              if (id !== tab) go(id === 'exercises' ? { section: kind, tab: id } : { section: kind });
            } }, label))),
    ];
  }

  renderKind(kind) {
    if (this.route.tab === 'exercises') {
      this.renderExercises(this.kindHead(kind));
      return;
    }
    const { h } = this;
    const ctx = this.ctx;
    const settings = ctx.settings;
    const equipment = this.lib()?.equipment ?? null;
    const { own, ready } = workoutsOfKind(kind, { library: this.lib() });
    const ownRows = own.map((w) => strengthRow(w, { defaults: settings?.strength, equipment })).filter(Boolean);
    const basis = fitsBasis(equipment);
    const readyRows = ready.map((w) => strengthRow(w, { defaults: settings?.strength, equipment })).filter(Boolean)
      .filter((r) => !this.onlyMine() || workoutFits(r.equipment, basis));
    if (this.mode === 'make') {
      // 3.5 (D51): Create — yours open in the editor, + New workout, the ready-made ones as models to copy
      const full = isFull(this.lib()?.workouts ?? []);
      this.body.replaceChildren(...[
        ...this.kindHead(kind),
        kind === 'strength' && this.kitLine(),   // 3.5.1 (K1): My equipment, one line
        h('section', { class: 'wt-sec', 'aria-labelledby': 'wt-yours' },
          this.sectionHead('train.yours', 'wt-yours'),
          ownRows.length > 0 ? h('div', { class: 'list' }, ownRows.map((r) => this.editItem(r)))
            : h('p', { class: 'wt-empty' }, t('train.yoursEmpty')),
          full ? h('p', { class: 'dq wt-full' }, this.icon('info'), h('span', null, t('sed.full')))
            : h('button', { class: 'btn btn--ghost btn--block wt-new', type: 'button', dataset: { fk: 'new-workout' },
              onClick: () => this.newStrength() }, this.icon('plus'), t('sed.newWorkout'))),
        h('section', { class: 'wt-sec', 'aria-labelledby': 'wt-ready' },
          this.sectionHead('cr.models', 'wt-ready', this.onlyMinePill()),
          readyRows.length > 0 ? h('div', { class: 'list' }, readyRows.map((r) => this.modelItem(r, full)))
            : h('p', { class: 'wt-empty' }, t('equipSheet.noneFits'))),
      ].filter(Boolean));
      return;
    }
    // "What do you have at home?" (2.0), on the Strength page since 3.0 (it was the tab's first card); 3.5.1 (K1): one
    // line — My equipment and what it holds, its sheet on a tap
    const kit = kind === 'strength' ? this.kitLine() : null;
    // 3.5 (D51): Train — ▶ on every row; yours only once there are some, nothing to make here (Create's)
    this.body.replaceChildren(...[
      ...this.kindHead(kind),
      kit,
      ownRows.length > 0 && h('section', { class: 'wt-sec', 'aria-labelledby': 'wt-yours' },
        this.sectionHead('train.yours', 'wt-yours'),
        h('div', { class: 'list' }, ownRows.map((r) => this.strengthItem(r)))),
      h('section', { class: 'wt-sec', 'aria-labelledby': 'wt-ready' },
        this.sectionHead('train.ready', 'wt-ready', this.onlyMinePill()),
        readyRows.length > 0 ? h('div', { class: 'list' }, readyRows.map((r) => this.strengthItem(r, { withTag: true })))
          : h('p', { class: 'wt-empty' }, t('equipSheet.noneFits'))),
      // 4.17.0: no dead end for who looks for it here: the same editor as Create's
      !isFull(this.lib()?.workouts ?? []) && h('button', { class: 'btn btn--ghost btn--block wt-new', type: 'button',
        dataset: { fk: 'new-workout' }, onClick: () => this.newStrength() }, this.icon('plus'), t('sed.newWorkout')),
    ].filter(Boolean));
  }

  /**
   * 3.5.1 (K1, UX §7.64): My equipment as one line on the Strength page — what it holds ("Body weight only", "3 bands ·
   * 4 dumbbells"), or "Say what you have" before an answer; a tap opens its sheet (2.0's card asked it in full).
   */
  kitLine() {
    const { h } = this;
    const equipment = this.lib()?.equipment ?? null;
    return h('div', { class: 'list wt-kitline' }, this.navRow({ fk: 'kit-line',
      lead: h('span', { class: 'wt-thumb wt-thumb--icon', 'aria-hidden': 'true', dataset: { fam: 'body' } },
        this.icon('dumbbell')),
      title: t('wt.menu.equipment'), sub: equipmentAnswered(equipment) ? equipmentRowValue(equipment) : t('kit.unset'),
      onClick: () => this.track(openEquipmentSheet(this.ctx)) }));
  }

  /** 3.5.1 (K1): "Only what I have" as a pill beside the ready-made list's title (2.1's row with its lead line). */
  onlyMinePill() {
    const { h } = this;
    const on = this.onlyMine();
    return h('span', { class: 'wt-onlypill' },
      h('button', { class: 'chip wt-onlypill__btn', type: 'button', 'aria-pressed': String(on),
        'aria-describedby': 'wt-only-sub', dataset: { fk: 'only-mine' }, onClick: () => {
          writeUiMemory({ onlyMine: !this.onlyMine() });
          this.renderInPlace();
          this.page.querySelector('[data-fk="only-mine"]')?.focus?.({ preventScroll: true });
        } }, on && this.icon('check'), t('equipSheet.onlyMine')),
      h('span', { class: 'u-sr', id: 'wt-only-sub' }, t('equipSheet.onlyMineSub')));
  }

  /** 3.5 (D51): one of your workouts on Create — it opens in the editor. */
  editItem(row) {
    return this.navRow({ fk: `edit-strength-${row.id}`, lead: this.thumb(row.figs), title: text(row.name),
      sub: text(row.meta), onClick: () => this.ctx.router.go(`#/edit/${encodeURIComponent(row.id)}`) });
  }

  /** 3.5 (D51): a ready-made workout on Create — its page (to look at it), + a copy of yours in the editor. */
  modelItem(row, full) {
    const { h } = this;
    const name = text(row.name);
    const tags = [h('span', { class: 'tag wt-row__tag' }, t(`wo.intensity.${row.intensity}`)),
      row.needs && h('span', { class: 'tag wt-row__tag wt-row__needs' }, text(row.needs))].filter(Boolean);
    return h('div', { class: 'list-row wt-row', dataset: { kind: 'strength', id: row.id } },
      h('button', { class: 'wt-row__main', type: 'button', dataset: { fk: `open-strength-${row.id}` },
        onClick: () => this.ctx.router.go(`#/workout/${encodeURIComponent(row.id)}?from=create`) },
      this.thumb(row.figs),
      h('span', { class: 'list-row__main' },
        h('span', { class: 'list-row__title wt-row__title' }, name),
        h('span', { class: 'list-row__sub wt-row__meta' }, dotParts(h, text(row.meta))),
        h('span', { class: 'wt-row__tags' }, tags))),
      h('button', { class: 'icon-btn icon-btn--soft wt-row__play', type: 'button', disabled: full,
        'aria-label': t('cr.copyAria', { name }), dataset: { fk: `copy-strength-${row.id}` },
        onClick: () => this.ctx.router.go(`${NEW_STRENGTH}&from=${encodeURIComponent(row.id)}`) }, this.icon('plus')));
  }

  /** 3.0: the bike workouts — yours (edit them in My bike workouts), then the ready-made ones; ▶ makes one the next ride.
   * 3.5 (D51): on Train ▶ only (yours once there are some); on Create yours open in the bike editor, the rest as 3.0. */
  renderBikeWorkouts() {
    const { h } = this;
    const settings = this.ctx.settings;
    const custom = Array.isArray(settings?.training?.custom) ? settings.training.custom : [];
    const knob = usualKnob(settings);
    const own = custom.map((w) => ({ row: bikeRow(w, knob), w })).filter((x) => x.row);
    const ready = bikeLibraryOf(t).filter(Boolean).map((w) => ({ row: bikeRow(w, knob), w })).filter((x) => x.row);
    if (this.mode === 'do') {
      this.body.replaceChildren(...[
        own.length > 0 && h('section', { class: 'wt-sec', 'aria-labelledby': 'wt-yours' },
          this.sectionHead('train.yours', 'wt-yours'),
          h('div', { class: 'list' }, own.map(({ row, w }) => this.bikeItem(row, w)))),
        h('section', { class: 'wt-sec', 'aria-labelledby': 'wt-ready' },
          this.sectionHead('train.ready', 'wt-ready'),
          h('p', { class: 'wt-lead' }, t('wo.sheet.lead')),
          h('div', { class: 'list' }, ready.map(({ row, w }) => this.bikeItem(row, w)))),
      ].filter(Boolean));
      return;
    }
    this.body.replaceChildren(
      h('section', { class: 'wt-sec', 'aria-labelledby': 'wt-yours' },
        this.sectionHead('train.yours', 'wt-yours'),
        own.length ? h('div', { class: 'list' }, own.map(({ row, w }) => this.navRow({ fk: `edit-bike-${row.id}`,
          lead: this.thumb([], 'workout'), title: row.name, sub: text(row.meta),
          onClick: () => this.track(openMyWorkouts(this.ctx, { editId: w.id })) })))
          : h('p', { class: 'wt-empty' }, t('wt.mine.empty')),
        h('button', { class: 'btn btn--ghost btn--block wt-new', type: 'button', dataset: { fk: 'new-bike-workout' },
          onClick: () => this.track(openMyWorkouts(this.ctx, { startNew: true })) }, this.icon('plus'), t('train.newBike')),
        this.bikeButton()),
      h('section', { class: 'wt-sec', 'aria-labelledby': 'wt-ready' },
        this.sectionHead('train.ready', 'wt-ready'),
        h('p', { class: 'wt-lead' }, t('wo.sheet.lead')),
        h('div', { class: 'list' }, ready.map(({ row, w }) => this.bikeItem(row, w)))));
  }

  /** 3.5 (D51): Create › Outside — your outdoor workouts (the editor), + New, the ready-made ones (Edit a copy). */
  renderOutdoorWorkouts() {
    const { h } = this;
    const ctx = this.ctx;
    const units = ctx.settings?.units === 'imperial' ? 'imperial' : 'metric';
    const own = ownOutdoor(ctx);
    const full = own.length >= OUTDOOR_WORKOUT_LIMITS.own;
    const row = (w, mine) => this.navRow({ fk: `${mine ? 'edit' : 'copy'}-outdoor-${w.id}`,
      lead: this.thumb([], SPORT_ICON[sportOf(w.sport)] ?? 'route'), title: outdoorWorkoutName(w),
      sub: outdoorWorkoutMeta(w, units), onClick: () => this.track(openOutdoorEditor(ctx, mine ? { workout: w } : { copyOf: w })) });
    this.body.replaceChildren(
      h('section', { class: 'wt-sec', 'aria-labelledby': 'wt-yours' },
        this.sectionHead('train.yours', 'wt-yours'),
        own.length ? h('div', { class: 'list' }, own.map((w) => row(w, true))) : h('p', { class: 'wt-empty' }, t('ow.noneYet')),
        full ? h('p', { class: 'dq wt-full' }, this.icon('info'), h('span', null, t('ow.full')))
          : h('button', { class: 'btn btn--ghost btn--block wt-new', type: 'button', dataset: { fk: 'new-outdoor-workout' },
            onClick: () => this.track(openOutdoorEditor(ctx, { sport: 'run' })) }, this.icon('plus'), t('ow.new'))),
      h('section', { class: 'wt-sec', 'aria-labelledby': 'wt-ready' },
        this.sectionHead('cr.models', 'wt-ready'),
        h('div', { class: 'list' }, READY_OUTDOOR.map((w) => row(w, false)))));
  }

  // ---- My workouts ----

  renderMine() {
    const { h } = this;
    const settings = this.ctx.settings;
    const custom = Array.isArray(settings?.training?.custom) ? settings.training.custom : [];
    const knob = usualKnob(settings);
    const mine = this.lib()?.workouts ?? [];
    const equipment = this.lib()?.equipment ?? null;
    // 2.1: your strength workouts first (the newest first), "+ New workout" and the 50 cap, then your bike workouts
    const own = mine.map((w) => strengthRow(w, { defaults: settings?.strength, equipment })).filter(Boolean);
    const bike = custom.map((w) => ({ row: bikeRow(w, knob), w })).filter((x) => x.row);
    this.body.replaceChildren(...[
      own.length > 0 && h('div', { class: 'list' }, own.map((r) => this.strengthItem(r))),
      isFull(mine) ? h('p', { class: 'dq wt-full' }, this.icon('info'), h('span', null, t('sed.full')))
        : this.newButton(),
      h('p', { class: 'wt-lead' }, t('wt.mine.lead')),
      bike.length ? h('div', { class: 'list' }, bike.map(({ row, w }) => this.bikeItem(row, w)))
        : h('p', { class: 'wt-empty' }, t('wt.mine.empty')),
      this.bikeButton()].filter(Boolean));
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
      // 2.1: "Only what I have" — the workouts My equipment has everything for (body weight only before he says)
      const basis = fitsBasis(this.lib()?.equipment ?? null);
      const shown = filterByKind(rows, this.st.chip).filter((r) => !this.onlyMine() || workoutFits(r.equipment, basis));
      parts.push(
        chips.length > 2 && h('div', { class: 'chips wt-chips', role: 'group', 'aria-label': t('exc.filter.equip') },
          chips.map((c) => h('button', { class: 'chip', type: 'button', 'aria-pressed': String(c === this.st.chip),
            dataset: { fk: `chip-${c}` }, onClick: () => {
              this.st.chip = c;
              this.renderInPlace();   // the row stays where he scrolled it, the chip he pressed in sight
              this.page.querySelector(`[data-fk="chip-${c}"]`)?.focus?.({ preventScroll: true });
            } }, t(c === 'all' ? 'wt.filter.all' : `equip.${c}`)))),
        this.onlyMineRow(),
        shown.length ? h('div', { class: 'list' }, shown.map((r) => this.strengthItem(r, { withTag: true })))
          : h('p', { class: 'wt-empty' }, t('equipSheet.noneFits')));
    }
    this.body.replaceChildren(...parts.filter(Boolean));
  }

  // ---- Exercises (the catalogue) ----

  /**
   * 4.6 (D69): while one types, what is found stands in rows, not tiles, and only the chips that are set stay above it:
   * so several are in sight above the keyboard. The way to the search of the whole app stands below them.
   * @param {HTMLElement[]} [head] 3.0: a kind's page puts its chips and switch first (its style is fixed)
   */
  renderExercises(head = []) {
    const { h, typed } = this;
    const fixed = this.fixedStyle;
    const all = this.catalogue().filter((x) => !fixed || styleOf(x) === fixed);   // 2.1: your own exercises too
    const styles = fixed ? [] : catalogueStyles(all);
    const kinds = catalogueKinds(all);
    const areas = catalogueAreas(all);
    const count = h('p', { class: 'exc-count', 'aria-live': 'polite' });
    const grid = h('div', { class: 'exc-grid' });
    const chipRow = (label, values, set, keyOf, fk) => values.length > 1 && (!typed || set.size > 0) && h('div', {
      class: 'chips exc-chips', role: 'group', 'aria-label': t(label) }, values.map((v) => h('button', { class: 'chip', type: 'button',
      'aria-pressed': String(set.has(v)), dataset: { fk: `${fk}-${v}`, value: v }, onClick: (e) => {
      if (set.has(v)) set.delete(v); else set.add(v);
      e.currentTarget.setAttribute('aria-pressed', String(set.has(v)));
      this.renderGrid();
    } }, t(keyOf(v)))));
    this.list = { grid, count };
    this.body.replaceChildren(...[
      ...head,
      chipRow('exc.style.label', styles, this.st.styles, (k) => `exc.style.${k}`, 'style'),
      chipRow('exc.filter.equip', kinds, this.st.equip, (k) => `equip.${k}`, 'equip'),
      !typed && this.onlyMineRow(),
      chipRow('exc.filter.area', areas, this.st.areas, (a) => `exc.area.${a}`, 'area'),
      count,
      grid,
      typed && h('button', { class: 'btn btn--ghost btn--block', type: 'button', dataset: { fk: 'search-everywhere' },
        onClick: () => this.ctx.ui.search({ text: this.st.search }) }, this.icon('search'), t('find.everywhere'))].filter(Boolean));
    this.renderGrid();
  }

  /** The catalogue's exercises as the filters leave them: "Only what I have" (2.1; body weight only before My
   * equipment says anything; 4.6: not while one types, as each tile names what it needs), then the chips and the search. */
  shownExercises() {
    const all = this.catalogue();
    const basis = fitsBasis(this.lib()?.equipment ?? null);
    return this.onlyMine() && !this.typed ? all.filter((x) => exerciseFits(x, basis)) : all;
  }

  /** The tiles: on a kind's page that kind's; 4.6: words look through every kind, the page's own first. */
  tiles() {
    const own = ownExerciseList(this.lib());
    const every = this.typed && this.fixedStyle;
    const tiles = exerciseTiles(this.shownExercises(), { query: this.st.search, styles: every ? [] : [...this.st.styles],
      equip: [...this.st.equip], areas: [...this.st.areas], nameOf: (x) => text(exerciseName(x.id, { exercises: own })),
      locale: this.ctx.lang?.locale ?? 'en', wordsOf: exerciseWords });
    if (!every) return tiles;
    const here = new Set(this.catalogue().filter((x) => styleOf(x) === this.fixedStyle).map((x) => x.id));
    return [...tiles.filter((x) => here.has(x.id)), ...tiles.filter((x) => !here.has(x.id))];
  }

  renderGrid() {
    const { h } = this;
    const { grid, count } = this.list;
    const tiles = this.tiles();
    const line = t('wt.count.exercises', { n: tiles.length });
    if (count.textContent !== line) count.textContent = line;
    grid.className = this.typed && tiles.length ? 'list' : 'exc-grid';
    if (!tiles.length) {
      const set = this.st.equip.size + this.st.areas.size + (this.fixedStyle ? 0 : this.st.styles.size);
      grid.replaceChildren(this.typed && !set ? nothingFound(this.st.search, this.ctx.dom)
        : h('div', { class: 'exc-none' }, h('p', null, t('exc.none')),
          h('button', { class: 'btn btn--text', type: 'button', dataset: { fk: 'clear' }, onClick: () => {
            this.st.styles.clear();
            if (this.fixedStyle) this.st.styles.add(this.fixedStyle);   // 3.0: a kind's page keeps its kind
            this.st.equip.clear();
            this.st.areas.clear();
            if (!this.typed && this.onlyMine()) writeUiMemory({ onlyMine: false });   // 2.1: every filter, "Only what I have" too
            this.render();
            this.find.input.focus({ preventScroll: true });
          } }, t('exc.clear'))));
      return;
    }
    if (this.typed) {
      grid.replaceChildren(...tiles.map((tile) => {
        const row = this.navRow({ fk: `ex-${tile.id}`, lead: this.thumb([tile.fig]), title: tile.name,
          sub: [text(tile.meta), tile.own && t('myex.tag')].filter(Boolean).join(' · '), onClick: () => this.openExercise(tile.id) });
        row.dataset.ex = tile.id;
        return row;
      }));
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
      (tile.perSide || tile.own) && h('span', { class: 'exc-tile__tags' },
        tile.perSide && h('span', { class: 'tag exc-tile__tag' }, t('exc.eachSide')),
        tile.own && h('span', { class: 'tag exc-tile__tag' }, t('myex.tag'))));
    }));
  }

  // ---- sheets ----

  openExercise(id, { deepLink = false } = {}) {
    // a deep link's sheet that closes (or an id this app does not know) leaves the page at its own address again, so
    // Back, a reload and the tab bar agree with what is on screen
    const strip = () => {
      if (deepLink && this.alive) this.ctx.router.go(workoutsHash(this.query, ['ex'], this.base), { replace: true });
    };
    if (!exerciseOf(id, { exercises: ownExerciseList(this.lib()) })) {
      strip();
      return;
    }
    const close = openExerciseSheet(this.ctx, id, {
      context: 'catalogue',
      // 2.1: "Add to a workout…" — a deep link keeps its address until that sheet is done: stripping it now would
      // mount the tab again, which closes the sheet that just opened
      onAddTo: (exId) => this.openAddTo(exId, { onDismiss: strip }),
      onClose: (reason) => {
        this.closers.delete(close);
        if (reason !== 'add') strip();
      },
    });
    this.track(close);
  }

  /** "Add to a workout…" (2.1, ../add-to-workout.js). @param {{ onDismiss?: (() => void)|null }} [opts] */
  openAddTo(exId, opts) { return this.track(openAddTo(this.ctx, exId, opts)); }

  /** 3.0 (D46): a new strength, stretch, yoga or Pilates workout — the editor asks how it should run. */
  newStrength() { newStrength(this.ctx); }

  /**
   * [+] Create (3.0, D46; 2.1's New): everything you can make, in the order of the page — a plan, a challenge, a
   * session, a workout (strength, stretch, yoga or Pilates: the editor), a bike workout (the D21 sheet, open on its
   * editor with a new one), an exercise of your own.
   */
  openNew() {
    const { h } = this;
    const ctx = this.ctx;
    const full = isFull(this.lib()?.workouts ?? []);
    let close = () => {};
    const row = (fk, iconName, title, sub, onClick, disabled = false) => h('button', { class: 'list-row', type: 'button',
      dataset: { fk }, disabled, onClick: () => {
        close('done');
        onClick();
      } }, this.icon(iconName, 'list-row__ic'), h('span', { class: 'list-row__main' },
      h('span', { class: 'list-row__title' }, t(title)), h('span', { class: 'list-row__sub' }, t(sub))));
    close = this.track((ctx.ui?.sheet ?? ctx.dom.sheet)(h('div', { class: 'list' },
      row('new-plan', 'calendar', 'train.create.plan', 'train.create.planSub', () => createPlan(ctx)),
      row('new-challenge', 'trophy', 'train.create.challenge', 'train.create.challengeSub',
        () => this.track(openChallengeSheet(ctx))),
      row('new-combo', 'route', 'train.create.session', 'train.create.sessionSub', () => createCombo(ctx)),
      BODY_KINDS.some((k) => activityOn(ctx.settings, k)) && row('new-strength', 'dumbbell', 'train.create.workout',
        full ? 'sed.full' : 'train.create.workoutSub', () => ctx.router.go(NEW_STRENGTH), full),
      ctx.settings?.activities?.bike !== false && row('new-bike', 'workout', 'sed.new.bike', 'sed.new.bikeSub',
        () => this.track(openMyWorkouts(ctx, { startNew: true }))),
      // 3.5 (D51): an outdoor workout (3.1's editor, until now only from the Outside page)
      activityOn(ctx.settings, 'outdoor') && row('new-outdoor', 'route', 'cr.newOutdoor', 'cr.newOutdoorSub',
        () => this.track(openOutdoorEditor(ctx, { sport: 'run' }))),
      // 3.5.2 (X1): straight into the editor (your list is Create › Exercises' first row)
      row('new-exercise', 'edit', 'train.create.exercise', 'train.create.exerciseSub',
        () => this.track(openMyExerciseSheet(ctx)))),
    { title: t('train.create'), cls: 'sheet--wt-new' }));
    return close;
  }

  /** The catalogue's ⋯ (2.1): My equipment · Your own exercises. */
  openCatalogueMenu() {
    const { h } = this;
    const ctx = this.ctx;
    dismissKitToast();   // 3.5: the Strength page's "Saved… in My equipment" has been followed (Train has no ⋯ now)
    const row = (fk, iconName, label, onClick) => h('button', { class: 'list-row', type: 'button', dataset: { fk },
      onClick }, this.icon(iconName, 'list-row__ic'), h('span', { class: 'list-row__main' },
      h('span', { class: 'list-row__title' }, t(label))));
    return this.track((ctx.ui?.sheet ?? ctx.dom.sheet)(h('div', { class: 'list' },
      row('menu-equipment', 'dumbbell', 'wt.menu.equipment', () => this.track(openEquipmentSheet(ctx))),
      row('menu-own', 'edit', 'myex.menu', () => this.track(openMyExercises(ctx)))),
    { title: t('wt.exercises'), cls: 'sheet--wt-menu' }));
  }

  openPlans({ deepLink = false } = {}) {
    const ctx = this.ctx;
    let close = null;
    close = openPlanSheet(ctx, {
      openSheet: (content, opts) => (ctx.ui?.sheet ?? ctx.dom.sheet)(content, { ...opts, onClose: (reason) => {
        opts?.onClose?.(reason);
        this.closers.delete(close);
        if (deepLink && this.alive) ctx.router.go(workoutsHash(this.query, ['section'], this.base), { replace: true });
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
    // 3.0: New session and New plan (2.4) are in [+] Create now
    const close = this.track((ctx.ui?.sheet ?? ctx.dom.sheet)(h('div', { class: 'list' },
      row('menu-options', 'settings', 'wt.menu.options', () => this.track(openWorkoutOptions(ctx))),
      // 2.1: My equipment's own sheet (2.0 opened the chips of "What do you have at home?"), your own exercises
      row('menu-equipment', 'dumbbell', 'wt.menu.equipment', () => this.track(openEquipmentSheet(ctx))),
      row('menu-own', 'edit', 'myex.menu', () => this.track(openMyExercises(ctx))),
      row('menu-counting', 'info', 'wt.menu.counting', () => this.track(ctx.ui?.explain?.('counting'))),
      // 2.3 (H1; UX §9.29): a link copied out of WhatsApp
      row('menu-paste', 'download', 'share.paste.title', () => {
        import('../share.js').then((m) => this.track(m.openPasteBox(ctx)))
          .catch((err) => console.warn('[workouts] share not loaded', err));
      })),
    { title: t('train.create'), cls: 'sheet--wt-menu' }));   // 3.5 (D51): Create's ⋯ (Train's until 3.4)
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

  /** 3.0 (E5): a session's ▶ — it starts; one that cannot start opens its page, which says why. */
  startCombo(combo) {
    const ctx = this.ctx;
    if (this.started || !combo) return;
    if (activityOf(ctx) && ctx.combo?.active !== true) {
      ctx.ui?.toast?.(t('wt.busy'), { kind: 'warn' });
      return;
    }
    if (ctx.combo?.active === true) {   // one runs already: the runner says so
      ctx.combo?.start?.(combo);
      return;
    }
    if (ctx.combo?.start?.(combo) === true) this.started = true;
    else ctx.router.go(`#/combo/${encodeURIComponent(combo.id)}`);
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
    this.upNext?.destroy();
    this.comboCard?.destroy();
    this.hub?.destroy();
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

/**
 * A view module (CONTRACT_CHANGES §8.6) of a mode — 3.5 (D51): Train (#/workouts, 'do', this module's default) or
 * Create (#/create, 'make', ./create.js).
 * @param {'do'|'make'} [mode]
 */
export function viewModule(mode = 'do') {
  return {
    id: mode === 'make' ? 'create' : 'workouts',
    /**
     * @param {HTMLElement} root the #view outlet
     * @param {object} ctx app context
     * @param {{ id?: string|null, query?: Record<string, string> }} [params] query.section, query.kind, query.ex
     */
    mount(root, ctx, params = {}) {
      current?.destroy();
      current = new WorkoutsView(root, ctx, params, mode);
    },
    unmount() {
      current?.destroy();
      current = null;
    },
  };
}

export default viewModule('do');

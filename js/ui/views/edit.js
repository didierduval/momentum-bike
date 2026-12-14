// The strength editor (#/edit/<id>, 2.1 H5; UX_SPEC §5.15, PLAN §4.6, ARCHITECTURE §10 D34): a new workout first asks
// "How should it run?" (Circuit · Sets · Intervals · Superset, js/ui/strength-editor.js), then the page — Name, Note,
// "+ Add warm-up", one block per format with its rows and exercises (move-up and move-down buttons, no drag), "+ Add
// block", "+ Add cool-down" and a sticky footer with the estimate and Save. `#/edit/new?kind=strength&t=<format>`
// starts a new workout (`&from=<id>`: "Copy to my workouts" of a library workout, or Duplicate of one of yours),
// `#/edit/<id>` edits one of yours; `&add=<exercise>` adds that exercise at the end of the last main block (the
// catalogue's "Add to a workout…"). No tab is current and the tab bar is hidden (js/app.js TAB_OF, css/app.css
// data-route="edit"); Back without history goes to its workout page, a new workout's to #/workouts (app.js
// parentHash). The model is js/core/strength-draft.js; styles css/editor.css. 2.4 (D45) adds the session builder
// here (?kind=combo). 2.17.0: `&combo=<session id>&part=<index>` with `&from=<library workout>` is a session part's
// "Edit a copy": Save also puts the copy in that part (when the part still is that workout) and steps back to the
// session page.
//
// Leaving: the top bar's Back, Android's Back and the browser's Back go through one question while there are unsaved
// changes ("Discard your changes?", wo.my.leave.*): a back guard (js/ui/back-guard.js, its own history entry, as the
// player's) catches the system Back, and the question is a sheet without a history entry (it may open without a tap).
// Leaving takes the guard entry off first, then goes back. A draft the app takes away (a ride that starts on its own
// pins #/ride) is kept in memory and comes back at the next visit of the same editor address; an unsaved draft is also
// kept in this tab (sessionStorage `momentum.editDraft`, per editor address, every access guarded), so a reload — or
// Android discarding the page in the background — brings it back; Save, Discard and a draft changed back drop it. A
// kept draft carries the exercise Add to a workout… added once: a reload does not add it again, a newer Add to a
// workout… adds its own. Saved: the workout goes first in My workouts (a new one) or stays in its place, "Workout
// saved" to screen readers, and the editor closes to its workout page (an edit opened from the workout page steps
// back to it).

import { t } from '../strings.js';
import { announce } from '../dom.js';
import { createBackGuard } from '../back-guard.js';
import { stillFigure } from '../figure.js';
import { figureOf } from '../../figure/move.js';   // 4.4 your own exercise as you filmed it (D67)
import { dotParts } from '../exercise-sheet.js';
import { BLOCK_FORMATS, STRENGTH_ID_RE, STRENGTH_LIMITS } from '../../core/strength.js';
import { exerciseById } from '../../core/exercises.js';
import { COMBO_ID_RE, putCombo, setPart } from '../../core/combo.js';
import * as D from '../../core/strength-draft.js';
import { lastSets } from '../../train/strength-records.js';
import { readUiMemory, writeUiMemory } from '../whats-new.js';
import { findWorkout, historySettled } from './workout.js';
import {
  countStepper, formatChoices, formatKeys, openBlockMenu, openDoseSheet, openFormatChooser, openPicker, timeStepper,
} from '../strength-editor.js';
import { equipmentAnswered, exerciseName, exerciseOf, itemDose, ownExerciseList, timeValue } from '../workouts-model.js';

const L = STRENGTH_LIMITS;
/** The history-state key of the editor's guard entry (no router mDepth: app.js treats it as foreign). */
export const EDIT_GUARD_KEY = 'editGuard';
/** How long leaving waits for a closing overlay's (or our guard's) history step to land. */
const HISTORY_WAIT_MS = 400;
/** A parked draft comes back for this long. */
const PARK_MS = 6 * 3600 * 1000;
/** The tab's copy of the unsaved drafts (sessionStorage): { [editRoute().key]: { v, at, draft, start, added? } }. */
export const DRAFT_STORE_KEY = 'momentum.editDraft';
const DRAFT_STORE_V = 1;
/** Editor addresses kept at once (the newest). */
const DRAFT_STORE_MAX = 4;

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const list = (v) => (Array.isArray(v) ? v : []);
/** A name or a copy key as text. */
const text = (v) => (typeof v === 'string' ? v : v?.key ? t(v.key, v.params ?? {}) : '');

/**
 * What an #/edit route asks for (pure): a new workout (its format, a copy's source, an exercise to add) or one of
 * yours.
 * @param {string|null} id 'new' or a workout id
 * @param {Record<string, string>|null} query
 * @returns {{ isNew: boolean, id: string|null, format: string|null, from: string|null, add: string|null,
 *   change: 'format'|null, key: string }}
 *   key: the address a parked draft belongs to
 */
export function editRoute(id, query) {
  const q = isObj(query) ? query : {};
  const s = (v) => (typeof v === 'string' && v ? v : null);
  const isNew = id === 'new' || !s(id);
  // a library workout's own address (#/edit/st-…) is "Copy to my workouts" of it
  const from = isNew ? s(q.from) : typeof id === 'string' && id.startsWith('st-') ? id : null;
  const own = !isNew && !from ? id : null;
  const format = BLOCK_FORMATS.includes(q.t) ? q.t : null;
  // 2.17.0: a session part's "Edit a copy" (a copy of a library workout only)
  const combo = from && typeof q.combo === 'string' && COMBO_ID_RE.test(q.combo) && /^\d{1,2}$/.test(String(q.part ?? ''))
    ? { id: q.combo, part: Number(q.part) } : null;
  return { isNew: isNew || !!from, id: own, format, from, add: s(q.add),
    change: q.change === 'format' ? 'format' : null,   // 2.10.1: the workout page's ⋯ › Change format
    combo,
    key: own ? `edit:${own}` : `new:${from ?? ''}:${format ?? ''}` };
}

/** The workout's typed name, else its library name. */
function workoutText(w) {
  return typeof w?.name === 'string' && w.name ? w.name : t(`sw.${w?.id}.name`);
}

/** The UI language for typed text (2.2 sets ctx.lang; English until then). */
function uiLang(ctx) {
  const tag = ctx?.lang?.locale;
  return typeof tag === 'string' && /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(tag) ? tag : 'en';
}

/** This tab's sessionStorage, or null (blocked: the drafts live in memory only). */
function tabStore() {
  try {
    return globalThis.sessionStorage ?? null;
  } catch {
    return null;
  }
}

/** The tab's copy of the drafts as stored ({} when absent or unreadable). */
function readStore(store) {
  try {
    const raw = JSON.parse(store?.getItem?.(DRAFT_STORE_KEY) ?? 'null');
    return isObj(raw) ? raw : {};
  } catch {
    return {};
  }
}

/**
 * The unsaved draft this tab keeps for an editor address (a reload brings it back): `{ draft, start, added }`, the
 * drafts read back through strength-draft.reviveDraft (`added`: the exercise Add to a workout… put in it, else null),
 * or null (none, older than 6 hours, from an older app, or damaged).
 * @param {{ getItem(key: string): string|null }|null} store sessionStorage (a fake in tests)
 * @param {string} key editRoute().key
 * @param {number} now epoch ms
 * @returns {{ draft: object, start: object, added: string|null }|null}
 */
export function keptDraft(store, key, now) {
  try {
    const e = readStore(store)[key];
    if (!isObj(e) || e.v !== DRAFT_STORE_V || !isNum(e.at) || now - e.at >= PARK_MS || e.at > now + 60_000) return null;
    const draft = D.reviveDraft(e.draft);
    const start = D.reviveDraft(e.start);
    const added = typeof e.added === 'string' && STRENGTH_ID_RE.test(e.added) ? e.added : null;
    return draft && start ? { draft, start, added } : null;
  } catch {
    return null;
  }
}

/**
 * Keep the unsaved draft of an editor address in this tab, or drop it (`entry` null); entries older than 6 hours go,
 * and at most four addresses stay, the newest. Never throws (storage blocked or full: the draft lives in memory only).
 * @param {{ getItem(key: string): string|null, setItem(key: string, value: string): void,
 *   removeItem(key: string): void }|null} store
 * @param {string} key editRoute().key
 * @param {{ draft: object, start: object, added?: string|null }|null} entry added: the exercise Add to a workout… put
 *   in the draft (a reload must not add it again)
 * @param {number} now epoch ms
 */
export function keepDraft(store, key, entry, now) {
  try {
    if (!store) return;
    const all = readStore(store);
    if (entry) {
      all[key] = { v: DRAFT_STORE_V, at: now, draft: entry.draft, start: entry.start,
        ...(typeof entry.added === 'string' ? { added: entry.added } : {}) };
    } else delete all[key];
    const keep = Object.entries(all)
      .filter(([, e]) => isObj(e) && isNum(e.at) && now - e.at < PARK_MS && e.at <= now + 60_000)
      .sort((a, b) => b[1].at - a[1].at).slice(0, DRAFT_STORE_MAX);
    if (keep.length) store.setItem(DRAFT_STORE_KEY, JSON.stringify(Object.fromEntries(keep)));
    else store.removeItem(DRAFT_STORE_KEY);
  } catch {
    // storage blocked or full: the draft lives in memory only
  }
}

/** One history step back, resolved when it landed (or after a short wait). */
function stepBack(win = globalThis) {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      win.removeEventListener?.('popstate', finish);
      resolve();
    };
    win.addEventListener?.('popstate', finish);
    setTimeout(finish, HISTORY_WAIT_MS);
    try { win.history.back(); } catch { finish(); }
  });
}

let current = null;
/** A draft the app took away (a ride starting, a redirect): { key, draft, start, added, at }. */
let parked = null;

class EditView {
  constructor(root, ctx, params) {
    this.root = root;
    this.ctx = ctx;
    this.route = editRoute(params?.id ?? null, params?.query ?? null);
    this.alive = true;
    this.exiting = false;
    this.offs = [];
    this.closers = new Set();
    this.records = null;
    this.draft = null;
    this.start = null;
    this.added = null;   // the exercise the address's `&add=` put in the draft (a reload never adds it twice)
    this.missing = false;
    this.problems = [];
    this.setup();
    this.build();
    this.render();
    // 2.10.1: opened by ⋯ › Change format: the first main block's "How should it run?" at once
    const first = this.route.change === 'format' ? this.draft?.blocks?.find((b) => b.kind === 'main') : null;
    if (first) setTimeout(() => { if (this.alive && !this.exiting) this.blockAction(first.key, 'format'); }, 0);
    const ev = ctx.events;
    if (typeof ev?.on === 'function') {
      this.offs.push(ev.on('library', () => this.refresh()));
      this.offs.push(ev.on('settings', ({ patch } = {}) => {
        if (!patch || patch.strength || patch.units || patch.display) this.refresh();
      }));
    }
    this.guard = createBackGuard({ key: EDIT_GUARD_KEY, onBack: () => this.onBack() });
    if (!this.missing) this.guard.arm();
    this.loadRecords();
  }

  get h() { return this.ctx.dom.h; }

  icon(name, cls) { return this.ctx.dom.icon(name, cls); }

  get settings() { return this.ctx.settings ?? {}; }

  get defaults() { return isObj(this.settings.strength) ? this.settings.strength : {}; }

  get units() { return this.settings.units === 'imperial' ? 'imperial' : 'metric'; }

  library() { return this.ctx.library?.get?.() ?? null; }

  /** Your own exercises, as the library holds them now. */
  own() { return ownExerciseList(this.library()); }

  // ---- the draft ----

  setup() {
    const r = this.route;
    const lib = this.library();
    const now = Date.now();
    const mine = r.id ? list(lib?.workouts).find((x) => x?.id === r.id) ?? null : null;
    if (r.id && !mine) {   // one of yours that is gone: nothing to edit (a draft kept for it goes too)
      this.missing = true;
      keepDraft(tabStore(), r.key, null, now);
      return;
    }
    // a draft the app took away (kept in memory), else one a reload interrupted (this tab's copy): back as it was,
    // with the address's exercise once — a reload finds it in already; a newer Add to a workout… (another exercise,
    // or this workout's draft kept from a plain edit) adds its own
    const inMemory = parked && parked.key === r.key && now - parked.at < PARK_MS;
    const kept = inMemory ? parked : keptDraft(tabStore(), r.key, now);
    if (inMemory) parked = null;
    if (kept) {
      this.draft = kept.draft;
      this.start = kept.start;
      this.added = typeof kept.added === 'string' ? kept.added : null;
      if (r.add && r.add !== this.added) this.addFromRoute();
      return;
    }
    const defaults = this.defaults;
    let draft = null;
    if (r.from) {
      const src = findWorkout(r.from, lib);
      if (!src) {
        this.missing = true;
        return;
      }
      const taken = list(lib?.workouts).map((w) => w?.name).filter(Boolean);
      // a library copy takes the loads its page shows the rider (his nearest weights and bands)
      draft = D.copyOf(src, { name: t('wo.my.copyName', { name: workoutText(src) }), taken, defaults,
        equipment: lib?.equipment ?? null });
    } else if (mine) {
      draft = D.draftOf(mine, { defaults });
    } else if (r.format) {
      draft = D.newDraft(r.format, { defaults });
    }
    if (!draft) return;   // a new workout without its format: "How should it run?" first
    this.begin(draft);
  }

  /** Start editing `draft`: what leaving compares with, then the exercise the address asks to add. */
  begin(draft) {
    this.start = draft;
    this.draft = draft;
    this.added = null;
    if (this.route.add) this.addFromRoute();
    else this.keep();
  }

  /** The exercise the address asks to add (Add to a workout…, `&add=`) at the end of the last main block; the tab's
   * copy of the draft remembers it, so a reload does not add it again. */
  addFromRoute() {
    const add = this.route.add;
    const x = exerciseById(add) ?? this.own().find((e) => e.id === add) ?? null;
    if (x) {
      this.draft = D.appendExercise(this.draft, x, { defaults: this.defaults });
      this.added = add;
    }
    this.keep();
    // 2.1 integration: the address forgets &add= once it is in the draft, so Back to this entry later (after Save, a
    // reload having lost the router's depth) never adds the exercise a second time
    try {
      const url = new URL(globalThis.location.href);
      const hash = url.hash.replace(/([?&])add=[^&]*(&|$)/, (m, a, b) => (b ? a : '')).replace(/[?&]$/, '');
      if (hash !== url.hash) globalThis.history.replaceState(globalThis.history.state, '', `${url.pathname}${url.search}${hash}`);
    } catch { /* no history in tests */ }
  }

  setDraft(next) {
    if (!next || next === this.draft) return false;
    this.draft = next;
    this.keep();
    return true;
  }

  /** This tab's copy of the draft: kept while it differs from where its editing started, else dropped. */
  keep() {
    if (!this.draft || !this.start || this.exiting) return;
    const entry = this.dirty() ? { draft: this.draft, start: this.start, added: this.added } : null;
    keepDraft(tabStore(), this.route.key, entry, Date.now());
  }

  dirty() {
    return !!this.draft && !!this.start && D.isDirty(this.draft, this.start);
  }

  /** The draft as a workout for the dose lines and figures: your own exercises it carries, loads as typed. */
  asWorkout() {
    return { source: 'custom', exercises: list(this.draft?.exercises) };
  }

  /** A block and an item by their keys (they move: an index goes stale while a sheet is open). */
  locate(blockKey, itemKey = null) {
    const blocks = list(this.draft?.blocks);
    const b = blocks.findIndex((x) => x.key === blockKey);
    if (b < 0) return null;
    if (itemKey === null) return { b, block: blocks[b] };
    const i = blocks[b].items.findIndex((x) => x.key === itemKey);
    return i < 0 ? null : { b, i, block: blocks[b], item: blocks[b].items[i] };
  }

  // ---- frame ----

  build() {
    const { h } = this;
    this.title = h('h1', { class: 'topbar__title', tabindex: '-1' });
    this.body = h('div', { class: 'page__body sed-body' });
    this.foot = h('div', { class: 'sed-foot' });
    this.page = h('div', { class: 'page sed' },
      h('header', { class: 'topbar' },
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('common.back'), dataset: { fk: 'back' },
          onClick: () => this.requestLeave() }, this.icon('arrow-left')),
        this.title,
        h('div', { class: 'topbar__actions' })),
      this.body, this.foot);
    this.root.replaceChildren(this.page);
  }

  render() {
    this.title.textContent = t(this.route.isNew ? 'sed.titleNew' : 'sed.titleEdit');
    if (this.missing) this.renderMissing();
    else if (!this.draft) this.renderChooser();
    else this.renderEditor();
  }

  renderMissing() {
    const { h } = this;
    this.foot.replaceChildren();
    this.body.replaceChildren(h('div', { class: 'empty wp-missing' },
      h('div', { class: 'empty__art' }, this.icon('dumbbell', 'ic--lg')),
      h('h2', { class: 'empty__title' }, t('wp.missing')),
      h('div', { class: 'empty__actions' }, h('button', { class: 'btn btn--ghost', type: 'button',
        onClick: () => this.ctx.router.go('#/workouts', { replace: true }) }, t('wp.toWorkouts')))));
  }

  /** A new workout without its format: "How should it run?" as the page, then Continue. */
  renderChooser() {
    const { h } = this;
    const head = h('h2', { class: 'sed-how', id: 'sed-how', tabindex: '-1' }, t('sed.howRun'));
    const choices = formatChoices({ value: 'circuit', labelledBy: 'sed-how' });
    this.body.replaceChildren(h('section', { class: 'sed-start' }, head,
      h('p', { class: 'sed-lead' }, t('sed.howRunLead')), choices.el));
    this.foot.replaceChildren(h('button', { class: 'btn btn--primary btn--xl', type: 'button', dataset: { fk: 'continue' },
      onClick: () => {
        this.begin(D.newDraft(choices.value, { defaults: this.defaults }));
        this.render();
        this.page.querySelector('#sed-name')?.focus?.({ preventScroll: true });
      } }, t('sed.continue')));
  }

  renderEditor() {
    const { h } = this;
    if (!this.nameInput) {
      this.nameErr = h('p', { class: 'field__error', id: 'sed-name-err', hidden: true }, this.icon('warning'),
        h('span', null, ''));
      this.nameInput = h('input', { class: 'input', id: 'sed-name', type: 'text', maxlength: String(L.nameLength),
        autocomplete: 'off', enterkeyhint: 'done', dataset: { fk: 'name' },
        'aria-describedby': 'sed-name-hint sed-name-err' });
      this.nameInput.addEventListener('input', () => {
        this.draft = { ...this.draft, name: this.nameInput.value };
        this.keep();
        if (D.cleanName(this.nameInput.value)) this.showNameError(null);
      });
      this.nameInput.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        this.nameInput.blur();
      });
      this.noteInput = h('textarea', { class: 'input sed-note', id: 'sed-note', maxlength: String(L.noteLength),
        rows: '2', dataset: { fk: 'note' }, 'aria-describedby': 'sed-note-hint' });
      this.noteInput.addEventListener('input', () => {
        this.draft = { ...this.draft, note: this.noteInput.value };
        this.keep();
      });
      this.blocksEl = h('div', { class: 'sed-blocks' });
      this.listErr = h('p', { class: 'field__error sed-list-err', id: 'sed-list-err', hidden: true }, this.icon('warning'),
        h('span', null, ''));
      this.totalEl = h('p', { class: 'sed-total u-num', 'aria-live': 'polite' });
      this.saveBtn = h('button', { class: 'btn btn--primary sed-save', type: 'button', dataset: { fk: 'save' },
        'aria-describedby': 'sed-list-err', onClick: () => this.save() }, this.icon('check'), t('common.save'));
      this.body.replaceChildren(
        h('div', { class: 'field' }, h('label', { class: 'field__label', for: 'sed-name' }, t('sed.name')), this.nameInput,
          h('p', { class: 'field__hint', id: 'sed-name-hint' }, t('sed.nameHint')), this.nameErr),
        h('div', { class: 'field' }, h('label', { class: 'field__label', for: 'sed-note' }, t('sed.note')), this.noteInput,
          h('p', { class: 'field__hint', id: 'sed-note-hint' }, t('sed.noteHint'))),
        this.blocksEl, this.listErr);
      this.foot.replaceChildren(h('div', { class: 'sed-foot__in' }, this.totalEl, this.saveBtn));
    }
    this.nameInput.value = this.draft.name;
    this.noteInput.value = this.draft.note;
    this.renderBlocks();
  }

  /** Draw the blocks again (focus: a data-fk to move it to, else the focused control's own when it is still there). */
  renderBlocks(focus = null) {
    if (!this.blocksEl || !this.draft) return;
    this.recheck();
    const active = globalThis.document?.activeElement;
    const keep = focus ?? (active && this.blocksEl.contains(active) ? active.dataset?.fk ?? null : null);
    const { h } = this;
    const d = this.draft;
    const blocks = d.blocks;
    for (const c of this.controls) {
      try { c.destroy?.(); } catch { /* gone */ }
    }
    this.controls.clear();
    this.blocksEl.replaceChildren(...[
      D.canAddBlock(d, 'warmup') && h('button', { class: 'btn btn--ghost btn--sm sed-add sed-add--warmup', type: 'button',
        dataset: { fk: 'add-warmup' }, onClick: () => this.addBlock('warmup') }, this.icon('plus'), t('sed.addWarmup')),
      ...blocks.map((b, i) => this.blockEl(b, i)),
      h('div', { class: 'sed-adds' },
        D.canAddBlock(d, 'main') && h('button', { class: 'btn btn--ghost btn--sm sed-add', type: 'button',
          dataset: { fk: 'add-block' }, onClick: () => this.addBlock('main') }, this.icon('plus'), t('sed.addBlock')),
        D.canAddBlock(d, 'cooldown') && h('button', { class: 'btn btn--ghost btn--sm sed-add', type: 'button',
          dataset: { fk: 'add-cooldown' }, onClick: () => this.addBlock('cooldown') }, this.icon('plus'), t('sed.addCooldown'))),
      this.afterEl()]
      .filter(Boolean));
    this.renderTotals();
    if (keep) {
      const el = this.page.querySelector(`[data-fk="${CSS.escape(keep)}"]`);
      el?.focus?.({ preventScroll: false });
      el?.scrollIntoView?.({ block: 'nearest' });
    }
  }

  /**
   * 2.12.1 "Stretch afterwards": the stretches this workout's exercises recommend (D.stretchSuggestions), each a chip
   * that adds it to the cool-down at the end, and "Add all"; hidden when there is none left to add.
   */
  afterEl() {
    const { h } = this;
    const ids = D.stretchSuggestions(this.draft);
    if (!ids.length) return null;
    const name = (id) => t(`ex.${id}.name`);
    return h('section', { class: 'card sed-after', 'aria-labelledby': 'sed-after-title', dataset: { fk: 'after' } },
      h('h2', { class: 'overline', id: 'sed-after-title' }, t('after.title')),
      h('p', { class: 'sed-after__sub' }, t('after.sub')),
      h('div', { class: 'chips chips--wrap sed-after__chips' }, ids.map((id) => h('button', { class: 'chip', type: 'button',
        'aria-label': t('after.add', { name: name(id) }), dataset: { fk: `after-${id}` },
        onClick: () => this.addAfter([id]) }, this.icon('plus', 'ic--sm'), name(id)))),
      ids.length > 1 && h('button', { class: 'btn btn--ghost btn--sm', type: 'button', dataset: { fk: 'after-all' },
        onClick: () => this.addAfter(ids) }, this.icon('plus'), t('after.addAll')));
  }

  /** Add stretches to the cool-down (made when there is none), then say how many. */
  addAfter(ids) {
    const before = this.draft;
    const next = D.addStretches(before, ids, { defaults: this.defaults });
    if (next === before || !this.setDraft(next)) return;
    const cool = this.draft.blocks.find((b) => b.kind === 'cooldown');
    const n = cool ? cool.items.length - (before.blocks.find((b) => b.kind === 'cooldown')?.items.length ?? 0) : 0;
    this.renderBlocks();
    announce(t('after.added', { n }));
  }

  blockTitle(b, i) {
    if (b.kind === 'warmup') return t('sed.warmup');
    if (b.kind === 'cooldown') return t('sed.cooldown');
    return t('sed.block', { block: D.blockNumber(this.draft, i), format: { key: formatKeys(b.format).title } });
  }

  blockEl(b, i) {
    const { h } = this;
    const titleId = `sed-block-${b.key}`;
    const title = this.blockTitle(b, i);
    // a Save check of this block, until the block has an exercise again
    const problem = b.items.length ? null : this.problems.find((p) => isObj(p.focus) && p.focus.block === i);
    const errId = `${titleId}-err`;
    const addBtn = h('button', { class: 'btn btn--ghost sed-add-ex', type: 'button', dataset: { fk: `add-ex-${b.key}` },
      'aria-describedby': problem ? errId : null, disabled: !D.canAddItem(this.draft, i),
      onClick: () => this.pick(b.key) }, this.icon('plus'), t('sed.addExercise'));
    return h('section', { class: ['sed-block', `sed-block--${b.format}`], 'aria-labelledby': titleId, dataset: { block: b.key } },
      h('header', { class: 'sed-block__head' },
        h('h2', { class: 'overline sed-block__title', id: titleId }, title),
        // 2.10.1: Change format in sight on every main block (also in its ⋯)
        b.kind === 'main' && h('button', { class: 'btn btn--text btn--sm sed-block__format', type: 'button',
          dataset: { fk: `format-${b.key}` }, 'aria-label': `${t('blockmenu.format')}, ${title}`,
          onClick: () => this.blockAction(b.key, 'format') }, t('blockmenu.format')),
        h('button', { class: 'icon-btn sed-block__menu', type: 'button', 'aria-haspopup': 'dialog',
          'aria-label': t('sed.blockMenu', { block: title }), dataset: { fk: `menu-${b.key}` },
          onClick: () => this.blockMenu(b.key) }, this.icon('more'))),
      this.blockRows(b, i),
      b.items.length > 0 && h('div', { class: 'list sed-list', role: 'list', 'aria-labelledby': titleId },
        b.items.map((it, k) => this.itemEl(b, it, k))),
      problem && h('p', { class: 'field__error', id: errId }, this.icon('warning'), h('span', null, this.problemText(problem))),
      addBtn);
  }

  /** The block's rows by format: Rounds, Rest between exercises, Rest between rounds / Rest after each round / Work,
   * Rest; a Sets block's rests are each exercise's own. A typed value kept in range says so (valid.high / valid.low,
   * as the dose sheet does). */
  blockRows(b) {
    const { h } = this;
    const rows = [];
    const msg = h('p', { class: 'field__error sed-rows__msg', hidden: true, 'aria-live': 'polite' }, this.icon('warning'),
      h('span', null, ''));
    const onMessage = (key) => {
      msg.hidden = !key;
      msg.lastElementChild.textContent = key ? t(key) : '';
    };
    const row = (key, labelKey, control) => {
      const id = `sed-${key}-${b.key}`;
      const c = control(id);
      this.controls.add(c);
      rows.push(h('div', { class: 'sed-row' }, h('span', { class: 'sed-row__label', id }, t(labelKey)), c.el));
    };
    const set = (patch) => {
      const at = this.locate(b.key);
      if (!at) return;
      const rerender = 'workSec' in patch || 'restSec' in patch;
      this.setDraft(D.setBlock(this.draft, at.b, patch, { defaults: this.defaults }));
      if (rerender) this.renderItems(b.key);
      this.renderTotals();
    };
    const rounds = (id) => countStepper({ labelledBy: id, value: b.rounds, limits: L.rounds, compact: true,
      onChange: (v) => set({ rounds: v }), onMessage });
    const rest = (key, limits = L.restSec) => (id) => timeStepper({ labelledBy: id, value: b[key], limits, compact: true,
      onChange: (v) => set({ [key]: v }), onMessage });
    const hint = (key) => h('p', { class: 'dq sed-hint' }, this.icon('info'), h('span', null, t(key)));
    if (b.format === 'sets') return hint('sed.setsHint');   // each exercise's sets and rest are its own
    if (b.format === 'emom') {   // 2.6.0 (UX §7.49): rounds of its exercises, one a minute
      row('rounds', 'sed.rounds', rounds);
      return [h('div', { class: 'sed-rows' }, rows), msg,
        h('p', { class: 'dq sed-hint' }, this.icon('info'), h('span', null,
          t('fmt.emomHint', { n: b.rounds * Math.max(1, b.items.length) })))];
    }
    if (b.format === 'amrap') {   // 2.6.0: its time, in minutes
      row('cap', 'fmt.cap', (id) => countStepper({ labelledBy: id, value: Math.round((b.capSec ?? 600) / 60),
        limits: { min: 1, max: 60 }, compact: true, onChange: (v) => set({ capSec: v * 60 }), onMessage }));
      return [h('div', { class: 'sed-rows' }, rows), msg, hint('fmt.amrapHint')];
    }
    if (b.format === 'intervals') {
      row('rounds', 'sed.rounds', rounds);
      row('work', 'sed.work', rest('workSec', L.sec));
      row('rest', 'sed.rest', rest('restSec'));
      return [h('div', { class: 'sed-rows' }, rows), msg, hint('sed.turns')];
    }
    if (b.format === 'superset') {
      row('rounds', 'sed.rounds', rounds);
      row('round-rest', 'sed.restAfterRound', rest('roundRestSec', L.roundRestSec));
    } else {
      row('rounds', 'sed.rounds', rounds);
      row('rest', 'sed.restMoves', rest('restSec'));
      row('round-rest', 'sed.restRounds', rest('roundRestSec', L.roundRestSec));
    }
    return rows.length ? [h('div', { class: 'sed-rows' }, rows), msg] : null;
  }

  /** One block's exercise rows again (an intervals block's Work shows in them). */
  renderItems(blockKey) {
    const at = this.locate(blockKey);
    const listEl = this.blocksEl?.querySelector(`[data-block="${CSS.escape(blockKey)}"] .sed-list`);
    if (!at || !listEl) return;
    listEl.replaceChildren(...at.block.items.map((it, k) => this.itemEl(at.block, it, k)));
  }

  itemEl(b, it, k) {
    const { h } = this;
    const x = exerciseOf(it.ex, this.asWorkout());
    const name = text(exerciseName(it.ex, this.asWorkout()));
    const figId = figureOf(x);
    const fig = figId ? stillFigure(figId, { pose: 'clear' }) : null;
    const dose = itemDose(it, b, { equipment: this.library()?.equipment ?? null, workout: this.asWorkout(),
      units: this.units, perItemRest: b.format === 'sets' });
    const n = b.items.length;
    return h('div', { class: 'list-row list-row--static sed-ex', role: 'listitem', dataset: { item: it.key } },
      h('button', { class: 'sed-ex__main', type: 'button', 'aria-haspopup': 'dialog', dataset: { fk: `ex-${it.key}` },
        'aria-label': t('sed.exAria', { name, dose }), onClick: () => this.openDose(b.key, it.key) },
      h('span', { class: ['sed-thumb', !fig && 'sed-thumb--icon'], 'aria-hidden': 'true' }, fig ?? this.icon('dumbbell')),
      h('span', { class: 'list-row__main', 'aria-hidden': 'true' },
        h('span', { class: 'list-row__title sed-ex__name' }, name),
        h('span', { class: 'list-row__sub sed-ex__dose u-num' }, dotParts(h, text(dose))))),
      h('span', { class: 'sed-ex__moves' },
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('sed.up', { name }),
          'aria-disabled': String(k === 0), dataset: { fk: `up-${it.key}` },
          onClick: () => this.moveItem(b.key, it.key, -1) }, this.icon('arrow-up')),
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('sed.down', { name }),
          'aria-disabled': String(k === n - 1), dataset: { fk: `down-${it.key}` },
          onClick: () => this.moveItem(b.key, it.key, 1) }, this.icon('arrow-down'))));
  }

  /**
   * After a Save that found problems, the checks follow every change: a block's line stays with its block when blocks
   * move and goes once the block has an exercise or is deleted; the workout's own line goes once it is fixed.
   */
  recheck() {
    if (!this.checked || !this.draft) return;
    const errs = D.saveErrors(this.draft, { isNew: !this.draft.id, count: list(this.library()?.workouts).length,
      defaults: this.defaults });
    this.problems = errs.problems;
    const listProblem = errs.problems.find((p) => p.focus === 'list' || p.focus === 'save');
    if (!this.listErr) return;
    this.listErr.hidden = !listProblem;
    this.listErr.lastElementChild.textContent = listProblem ? this.problemText(listProblem) : '';
  }

  renderTotals() {
    if (!this.totalEl || !this.draft) return;
    this.recheck();
    const tot = D.draftTotals(this.draft, { defaults: this.defaults });
    const line = tot.exercises ? t('wp.head', {
      time: tot.sec >= 60 ? { key: 'wp.about', params: { time: timeValue(tot.sec) } } : { key: 'wt.under1' },
      exercises: { key: 'wt.count.exercises', params: { n: tot.exercises } },
      sets: { key: 'wt.count.sets', params: { n: tot.sets } } }) : t('sed.totalNone');
    // a " · " line wraps at its separators (each part stays whole while it fits)
    if (this.totalEl.textContent !== line) this.totalEl.replaceChildren(...dotParts(this.h, line));
  }

  refresh() {
    if (!this.alive || !this.draft || !this.blocksEl) return;
    this.renderBlocks();
  }

  get controls() {
    if (!this._controls) this._controls = new Set();
    return this._controls;
  }

  // ---- edits ----

  addBlock(kind) {
    if (kind === 'main') {
      this.track(openFormatChooser(this.ctx, { value: 'circuit', action: 'continue', title: t('sed.addBlock'),
        onChoose: (format) => this.addBlockNow('main', format) }));
      return;
    }
    this.addBlockNow(kind, 'circuit');
  }

  addBlockNow(kind, format) {
    const before = new Set(this.draft.blocks.map((b) => b.key));
    if (!this.setDraft(D.addBlock(this.draft, { kind, format, defaults: this.defaults }))) return;
    const added = this.draft.blocks.find((b) => !before.has(b.key));
    this.renderBlocks(added ? `add-ex-${added.key}` : null);
  }

  blockMenu(blockKey) {
    const at = this.locate(blockKey);
    if (!at) return;
    const mains = this.draft.blocks.filter((b) => b.kind === 'main');
    const index = mains.indexOf(at.block);
    const canDuplicate = at.block.kind === 'main' && D.duplicateBlock(this.draft, at.b) !== this.draft;
    this.track(openBlockMenu(this.ctx, { index, count: mains.length, kind: at.block.kind, title: this.blockTitle(at.block, at.b),
      canDuplicate, canDelete: at.block.kind !== 'main' || mains.length > 1,
      onAction: (action) => this.blockAction(blockKey, action) }));
  }

  blockAction(blockKey, action) {
    const at = this.locate(blockKey);
    if (!at) return;
    if (action === 'format') {
      // 2.10.1: Ladder too (a Sets block whose rep exercises go down set by set)
      this.track(openFormatChooser(this.ctx, { value: D.isLadderBlock(at.block) ? 'ladder' : at.block.format,
        action: 'done', title: t('blockmenu.format'), ladder: true,
        onChoose: (format) => {
          const now = this.locate(blockKey);
          const next = format === 'ladder' ? D.toLadder(this.draft, now?.b, { defaults: this.defaults })
            : now ? D.setBlock(this.draft, now.b, { format }, { defaults: this.defaults }) : null;
          if (now && this.setDraft(next)) this.renderBlocks(`menu-${blockKey}`);
        } }));
    } else if (action === 'duplicate') {
      const before = new Set(this.draft.blocks.map((b) => b.key));
      if (this.setDraft(D.duplicateBlock(this.draft, at.b))) {
        const added = this.draft.blocks.find((b) => !before.has(b.key));
        this.renderBlocks(added ? `menu-${added.key}` : null);
      }
    } else if (action === 'up' || action === 'down') {
      if (this.setDraft(D.moveBlock(this.draft, at.b, action === 'up' ? -1 : 1))) {
        this.renderBlocks(`menu-${blockKey}`);
        announce(t(action === 'up' ? 'sed.blockUp' : 'sed.blockDown', { block: this.blockTitle(...this.blockAt(blockKey)) }));
      }
    } else if (action === 'delete') {
      const r = D.deleteBlock(this.draft, at.b);
      if (!r.removed) return;
      this.setDraft(r.draft);
      const next = this.draft.blocks[Math.min(at.b, this.draft.blocks.length - 1)];
      this.renderBlocks(next ? `menu-${next.key}` : 'add-block');
      this.undoToast(t('sed.blockRemoved'), () => {
        if (this.setDraft(D.restoreBlock(this.draft, r.removed))) this.renderBlocks(`menu-${r.removed.value.key}`);
      });
    }
  }

  /** A toast with Undo (10 s). It goes when the editor does (Save, Discard, a redirect): its Undo never outlives the
   * draft it would change. */
  undoToast(line, undo) {
    this.dropUndo();
    const dismiss = this.ctx.ui?.toast?.(line, { action: { label: t('common.undo'), onClick: () => {
      if (!this.alive || this.exiting) return;
      undo();
    } } });
    this.dismissUndo = typeof dismiss === 'function' ? dismiss : null;
  }

  dropUndo() {
    const dismiss = this.dismissUndo;
    this.dismissUndo = null;
    try { dismiss?.(); } catch { /* gone already */ }
  }

  blockAt(blockKey) {
    const at = this.locate(blockKey);
    return [at.block, at.b];
  }

  moveItem(blockKey, itemKey, dir) {
    const at = this.locate(blockKey, itemKey);
    if (!at || !this.setDraft(D.moveItem(this.draft, at.b, at.i, dir))) return;
    const to = at.i + dir;
    const last = at.block.items.length - 1;
    // at either end the other arrow keeps the focus (the pressed one is disabled now)
    const fk = dir < 0 ? (to === 0 ? `down-${itemKey}` : `up-${itemKey}`) : (to === last ? `up-${itemKey}` : `down-${itemKey}`);
    this.renderBlocks(fk);
    const name = text(exerciseName(at.item.ex, this.asWorkout()));
    announce(t(dir < 0 ? 'sed.movedUp' : 'sed.movedDown', { name }));
  }

  /** The picker for a block ("+ Add exercise"), or to replace one exercise (the dose sheet's Replace). */
  pick(blockKey, replaceKey = null) {
    const at = this.locate(blockKey);
    if (!at) return;
    const mem = readUiMemory();
    const equipment = this.library()?.equipment ?? null;
    this.track(openPicker(this.ctx, { format: at.block.format, exercises: this.own(), equipment,
      title: replaceKey ? t('sed.replace') : null,
      onlyMine: typeof mem.onlyMine === 'boolean' ? mem.onlyMine : equipmentAnswered(equipment),
      onOnlyMine: (on) => writeUiMemory({ onlyMine: on }),
      onPick: (id, x) => {
        const now = this.locate(blockKey, replaceKey);
        if (!now || !x) return;
        let next = id.startsWith('cx-') ? D.withOwnExercise(this.draft, x) : this.draft;
        const name = text(exerciseName(id, { exercises: [x] }));
        if (replaceKey) {
          next = D.replaceItem(next, now.b, now.i, x, { defaults: this.defaults });
          this.setDraft(next);
          this.renderBlocks(`ex-${replaceKey}`);
          announce(t('sed.replaced', { name }));
          return;
        }
        if (!D.canAddItem(next, now.b)) return;
        const block = next.blocks[now.b];
        next = D.addItem(next, now.b, D.newItem(x, { format: block.format, defaults: this.defaults, block }));
        this.setDraft(next);
        const added = this.draft.blocks[now.b].items.at(-1);
        this.renderBlocks(added ? `ex-${added.key}` : null);
        announce(t('sed.added', { name }));
      } }));
  }

  openDose(blockKey, itemKey) {
    const at = this.locate(blockKey, itemKey);
    if (!at) return;
    const wk = this.asWorkout();
    const x = exerciseOf(at.item.ex, wk);
    const name = text(exerciseName(at.item.ex, wk));
    const prev = Array.isArray(this.records) ? lastSets(this.records, [at.item.ex])[at.item.ex] ?? null : null;
    let after = `ex-${itemKey}`;
    const close = openDoseSheet(this.ctx, {
      item: at.item, format: at.block.format, prev, name, exercise: x, rounds: at.block.rounds,
      equipment: this.library()?.equipment ?? null, units: this.units,
      weightStepKg: this.defaults.weightStep ?? 1, canDuplicate: D.canAddItem(this.draft, at.b),
      getItem: () => this.locate(blockKey, itemKey)?.item ?? null,
      onChange: (patch) => {
        const now = this.locate(blockKey, itemKey);
        if (now && this.setDraft(D.setItem(this.draft, now.b, now.i, patch))) {
          this.renderItems(blockKey);
          this.renderTotals();
        }
      },
      onAction: (action) => {
        const now = this.locate(blockKey, itemKey);
        if (!now) return;
        if (action === 'replace') {
          after = null;
          this.pick(blockKey, itemKey);
        } else if (action === 'duplicate') {
          if (this.setDraft(D.duplicateItem(this.draft, now.b, now.i))) {
            after = `ex-${this.draft.blocks[now.b].items[now.i + 1].key}`;
          }
        } else if (action === 'remove') {
          const r = D.deleteItem(this.draft, now.b, now.i);
          if (!r.removed) return;
          this.setDraft(r.draft);
          const items = this.draft.blocks[now.b].items;
          after = items.length ? `ex-${items[Math.min(now.i, items.length - 1)].key}` : `add-ex-${blockKey}`;
          this.undoToast(t('sed.removed', { name }), () => {
            if (this.setDraft(D.restoreItem(this.draft, r.removed))) this.renderBlocks(`ex-${r.removed.value.key}`);
          });
        }
      },
      onClose: () => {
        this.closers.delete(close);
        if (!this.alive) return;
        this.renderBlocks(after);
      },
    });
    this.track(close);
  }

  // ---- save ----

  showNameError(key) {
    if (!this.nameErr) return;
    this.nameErr.hidden = !key;
    this.nameErr.lastElementChild.textContent = key ? t(key) : '';
    this.nameInput.setAttribute('aria-invalid', String(!!key));
  }

  problemText(p) {
    if (p.key === 'sed.err.tooLong') {
      return t(p.key, { time: timeValue(p.params?.sec ?? 0) });
    }
    return t(p.key, p.params ?? {});
  }

  async save() {
    if (this.saving || !this.draft) return;
    const ctx = this.ctx;
    const lib = this.library();
    if (lib?.readOnly === true) {
      ctx.ui?.toast?.(t('wt.kit.readonly'), { kind: 'error' });
      return;
    }
    for (const c of this.controls) c.commit?.();
    // your own exercises as they are now (one may have been renamed since it was added)
    const own = this.own();
    let draft = this.draft;
    for (const x of list(draft.exercises)) {
      const fresh = own.find((e) => e.id === x.id);
      if (fresh) draft = D.withOwnExercise(draft, fresh);
    }
    this.draft = draft;
    const mine = list(lib?.workouts);
    const errs = D.saveErrors(draft, { isNew: !draft.id, count: mine.length, defaults: this.defaults });
    this.problems = errs.problems;
    this.checked = !errs.ok;   // from now on the checks follow every change (recheck)
    this.showNameError(errs.problems.find((p) => p.focus === 'name')?.key ?? null);
    const listProblem = errs.problems.find((p) => p.focus === 'list' || p.focus === 'save');
    this.listErr.hidden = !listProblem;
    this.listErr.lastElementChild.textContent = listProblem ? this.problemText(listProblem) : '';
    const first = errs.problems[0];
    this.renderBlocks(first && isObj(first.focus) ? `add-ex-${draft.blocks[first.focus.block]?.key}` : null);
    if (!errs.ok) {
      if (first.focus === 'name') this.nameInput.focus();
      else if (!isObj(first.focus)) {
        // the workout's own line sits at the end of the page, under the sticky footer: brought into view above it
        this.saveBtn.focus();
        this.listErr.scrollIntoView?.({ block: 'center' });
      }
      return;
    }
    const id = D.idFor(draft, mine, Date.now());
    const w = D.toWorkout(draft, { id, lang: uiLang(ctx) });
    if (!w) {
      ctx.ui?.toast?.(t('err.generic'), { kind: 'error' });
      return;
    }
    this.saving = true;
    let saved = false;
    let refused = false;
    let partSet = false;
    const forPart = !draft.id ? this.route.combo : null;   // 2.17.0: a session part's "Edit a copy"
    try {
      const next = await ctx.library.update((l) => {
        l.workouts = D.putWorkout(l.workouts, w);
        const c = forPart ? list(l.combos).find((x) => x?.id === forPart.id) : null;
        if (!c) return;
        const r = setPart(c, forPart.part, { type: 'strength', id: w.id },
          { only: { type: 'strength', id: this.route.from } });
        if (!r.changed) return;
        l.combos = putCombo(l.combos, { ...r.combo, updatedAt: Date.now() }).list;
        partSet = true;
      });
      saved = list(next?.workouts).some((x) => x?.id === w.id);
    } catch (err) {
      refused = true;
      console.warn('[editor] not saved', err);
      ctx.ui?.toast?.(t(err?.code === 'readonly' ? 'wt.kit.readonly' : err?.code === 'too-big' ? 'wt.kit.full'
        : 'err.generic'), { kind: 'error' });
    } finally {
      this.saving = false;
    }
    if (!saved) {
      // a refused write has said why (one toast at a time: "50 workouts" would replace it); else the list is full
      if (refused || !this.listErr.hidden) return;
      ctx.ui?.toast?.(t('sed.full'), { kind: 'warn' });
      return;
    }
    this.start = this.draft = { ...draft, id: w.id };
    announce(t('sed.saved'));
    if (partSet) ctx.ui?.toast?.(t('combo.part.copied', { n: forPart.part + 1, name: w.name }), { icon: 'check' });
    // a new workout, or one an exercise was added to from the catalogue (Add to a workout…): its page in the editor's
    // place (Back then returns where the rider came from); an edit opened from its page steps back to it; 2.17.0 a
    // session part's copy steps back to the session
    const toPage = !forPart && (!draft.id || !!this.route.add);
    const page = `#/workout/${encodeURIComponent(w.id)}`;
    this.exit(() => (toPage ? ctx.router.go(page, { replace: true }) : ctx.router.back()));
  }

  // ---- leaving ----

  onBack() {
    if (this.ctx.dom?.closeTopOverlay?.()) return;
    this.requestLeave();
  }

  requestLeave() {
    if (this.exiting) return;
    if (!this.dirty()) {
      this.exit(() => this.ctx.router.back());
      return;
    }
    this.askLeave().then((discard) => {
      if (discard && this.alive) this.exit(() => this.ctx.router.back());
    });
  }

  /** "Discard your changes?" as a sheet without a history entry (it may open from a Back, without a tap). */
  askLeave() {
    if (this.asking) return this.asking;
    const { h } = this;
    this.asking = new Promise((resolve) => {
      let answer = false;
      const keep = h('button', { class: 'btn', type: 'button', dataset: { fk: 'leave-keep' } }, t('wo.my.leave.keep'));
      const discard = h('button', { class: 'btn btn--danger', type: 'button', dataset: { fk: 'leave-discard' } },
        t('wo.my.leave.discard'));
      const close = (this.ctx.ui?.sheet ?? this.ctx.dom.sheet)(h('p', { class: 'sheet__lead' }, t('wo.my.leave.body')), {
        title: t('wo.my.leave.title'), actions: h('div', { class: 'sed-leave' }, keep, discard), initialFocus: keep,
        history: false, cls: 'sheet--sed-leave',
        onClose: () => {
          this.closers.delete(close);
          this.asking = null;
          resolve(answer);
        },
      });
      this.track(close);
      keep.addEventListener('click', () => close('keep'));
      discard.addEventListener('click', () => {
        answer = true;
        close('discard');
      });
    });
    return this.asking;
  }

  /** Leave (saved, discarded or unchanged): the tab's copy of the draft and an Undo toast go, the guard next (its entry
   * off the top, after any closing overlay's own step), then `after()`. */
  async exit(after) {
    if (this.exiting) return;
    this.exiting = true;
    this.dropUndo();
    keepDraft(tabStore(), this.route.key, null, Date.now());
    this.guard?.dispose();
    try {
      await historySettled();
      if (globalThis.history?.state?.[EDIT_GUARD_KEY]) await stepBack();
    } catch (err) {
      console.warn('[editor] history', err);
    }
    try { after(); } catch (err) { console.error('[editor] leave', err); }
  }

  track(close) {
    if (typeof close === 'function') this.closers.add(close);
    return close;
  }

  async loadRecords() {
    try {
      const rides = await this.ctx.db?.rides?.list?.();
      if (this.alive) this.records = Array.isArray(rides) ? rides : [];
    } catch (err) {
      console.warn('[editor] records not readable', err);
    }
  }

  destroy() {
    if (!this.alive) return;
    this.alive = false;
    // a draft the app takes away (not left by the rider) comes back at the next visit of this address (the tab's copy
    // stays too, for a reload in between)
    if (!this.exiting && this.dirty()) {
      parked = { key: this.route.key, draft: this.draft, start: this.start, added: this.added, at: Date.now() };
    }
    this.dropUndo();
    this.guard?.dispose();
    for (const off of this.offs.splice(0)) {
      try { off?.(); } catch { /* gone */ }
    }
    for (const close of [...this.closers]) {
      try { close?.('unmount'); } catch { /* gone */ }
    }
    this.closers.clear();
    for (const c of this.controls) {
      try { c.destroy?.(); } catch { /* gone */ }
    }
  }
}

/** View module (CONTRACT_CHANGES §8.6). */
export default {
  id: 'edit',
  /**
   * @param {HTMLElement} root the #view outlet
   * @param {object} ctx app context (ctx.library, ctx.settings, ctx.router)
   * @param {{ id?: string|null, query?: Record<string, string> }} [params] id: 'new' or one of your workouts ('sw-…');
   *   query: kind ('strength'; 2.4 'combo'), t (the format a new workout starts with: circuit | sets | intervals |
   *   superset), from (the workout a copy starts from, 'st-…' or 'sw-…'), add (an exercise to add)
   */
  mount(root, ctx, params = {}) {
    current?.destroy();
    current = new EditView(root, ctx, params);
  },
  unmount() {
    current?.destroy();
    current = null;
  },
};

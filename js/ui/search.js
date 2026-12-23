// The search of the whole app (4.6, ARCHITECTURE §10 D69, UX §7.78): the magnifier in the head of every page, "/" and Ctrl+K
// on a computer (app.js) open one sheet over the page the rider is on, with the field ready to type. It finds pages,
// exercises, settings and workouts (./search-index.js), best group first, and a tap leads to the thing itself: its page, its
// sheet, or the setting in sight and marked for a moment. Back, Escape and the arrow close it; the page below is as it was.
//
// Nothing leaves the device and nothing typed is kept: only which results were opened last, by their ids, on this device
// (momentum.ui, never synced or backed up), so that they are there before a letter is typed. Settings shows the same field
// and rows on its own page (views/settings.js). Styles: css/search.css.

import { h, icon } from './dom.js';
import { openAddTo, newStrength } from './add-to-workout.js';
import { openExerciseSheet } from './exercise-sheet.js';
import { stillFigure } from './figure.js';
import { findField, nothingFound } from './find-field.js';
import { isFindKey } from './find-key.js';
import { findIn, searchIndex } from './search-index.js';
import { t } from './strings.js';
import { readUiMemory, writeUiMemory } from './whats-new.js';

/** How many results a group shows before "Show all": the first group, the others. */
export const SHOWN = Object.freeze({ first: 5, other: 3 });
/** How many of the last opened results are kept. */
export const LAST_KEPT = 5;
/** The number of results is said once the typing rests (screen readers). */
const SAY_MS = 700;

/**
 * What opens a result that is no page (search-index.js `run`). `page`: it goes to a new page by itself, so the search
 * closes first; a sheet takes the search's place. Each gives back what closes it; keep() takes what it opens later on.
 * @type {Readonly<Record<string, { page?: boolean, open: (ctx: object, arg: string, keep: (close: unknown) => void) => unknown }>>}
 */
export const RUN = Object.freeze({
  // over the results, which are there again when it closes: one looks at several
  exercise: { open: (ctx, id, keep) => openExerciseSheet(ctx, id, { over: true, onAddTo: (exId) => keep(openAddTo(ctx, exId)) }) },
  ownExercises: { open: (ctx) => import('./my-exercise-sheet.js').then((m) => m.openMyExercises(ctx)) },
  tiles: { open: (ctx) => import('./views/today.js').then((m) => m.openTilesSheet(ctx)) },
  addActivity: { open: (ctx) => import('./hand-sheet.js').then((m) => m.openHandSheet(ctx)) },   // 4.19.0 (D84)
  readySessions: { open: (ctx) => import('./views/workouts.js').then((m) => m.openReadySessions(ctx)) },
  newPlan: { page: true, open: (ctx) => import('./up-next.js').then((m) => m.createPlan(ctx)) },
  newChallenge: { open: (ctx) => import('./friend-challenge.js').then((m) => m.openCreateSheet(ctx)) },
  newSession: { page: true, open: (ctx) => import('./combo-run.js').then((m) => m.createCombo(ctx)) },
  newWorkout: { page: true, open: (ctx) => newStrength(ctx) },
  newBikeWorkout: { open: (ctx) => import('./workout-editor.js').then((m) => m.openMyWorkouts(ctx, { startNew: true })) },
  newOutdoorWorkout: { open: (ctx) => import('./outdoor-workout-sheets.js').then((m) => m.openOutdoorEditor(ctx, { sport: 'run' })) },
  newExercise: { open: (ctx) => import('./my-exercise-sheet.js').then((m) => m.openMyExerciseSheet(ctx)) },
  paste: { open: (ctx) => import('./share.js').then((m) => m.openPasteBox(ctx)) },
  bikeWorkout: { open: (ctx, id) => import('./workout-picker.js').then((m) => m.openWorkoutsSheet(ctx, { workoutId: id })) },
  trainingPlan: { open: (ctx, id) => import('./training-plan.js').then((m) => m.openPlanSheet(ctx, { planId: id })) },
});

// ---- pure helpers (tests) ------------------------------------------------------------------------------------------------

/**
 * A group's results to show, and how many more there are (0: all of them; a single one more is shown at once).
 * @template T @param {readonly T[]} items @param {number} max @param {boolean} [all] "Show all" was tapped
 * @returns {{ items: T[], more: number }}
 */
export function shownOf(items, max, all = false) {
  return all || items.length <= max + 1 ? { items: [...items], more: 0 } : { items: items.slice(0, max), more: items.length - max };
}

/**
 * The address to go to. Where the rider is at that very address — the sheet it opened is closed, the setting it marked
 * scrolled away —, the router would do nothing: one that counts as new does it again.
 * @param {string} hash @param {{ route: string, id: string|null, query: Record<string, string> }|null} current ctx.router.current
 * @returns {{ hash: string, again: boolean }} again: it takes the place of the same one in the history
 */
export function freshHash(hash, current) {
  const at = hash.indexOf('?');
  const want = new URLSearchParams(at < 0 ? '' : hash.slice(at + 1));
  if (!current || current.id || hash.slice(2, at) !== current.route || !(want.has('open') || want.has('row'))) return { hash, again: false };
  const { again = '0', ...have } = current.query ?? {};
  const same = [...want].length === Object.keys(have).length && [...want].every(([k, v]) => have[k] === v);
  return same ? { hash: `${hash}&again=${(Number(again) || 0) + 1}`, again: true } : { hash, again: false };
}

/** The last opened results with one more, the newest first. @param {unknown} list @param {string} id @returns {string[]} */
export const withLast = (list, id) => [id, ...(Array.isArray(list) ? list : []).filter((x) => typeof x === 'string' && x !== id)].slice(0, LAST_KEPT);

// ---- the parts Settings shows too ----------------------------------------------------------------------------------------

/** One result: its picture or icon, its name, where it lives. @param {import('./search-index.js').Found} item @param {(item: object) => void} onOpen */
export function foundRow(item, onOpen) {
  const fig = item.fig ? stillFigure(item.fig, { pose: 'clear' }) : null;
  return h('button', { class: ['list-row', 'find-row', item.fam && `fam-${item.fam}`], type: 'button', dataset: { fk: `found-${item.id}`, found: item.id },
    onClick: () => onOpen(item) },
  h('span', { class: ['find-row__ic', fig && 'find-row__ic--fig'], 'aria-hidden': 'true' }, fig ?? icon(item.icon)),
  h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, item.name),
    (item.note || item.path) && h('span', { class: 'list-row__sub' }, item.note || item.path)),
  icon('chevron-right', 'list-row__chev'));
}

/**
 * Go to a result.
 * @param {object} ctx app context @param {import('./search-index.js').Found} item
 * @param {{ close?: () => void, keep?: (close: unknown) => void }} [opts] close: the search closes before the page changes;
 *   keep: takes what closes the sheet the result opened
 */
export function openFound(ctx, item, { close = () => {}, keep = () => {} } = {}) {
  writeUiMemory({ found: withLast(readUiMemory().found, item.id) });
  if (item.hash) {
    const { hash, again } = freshHash(item.hash, ctx.router.current);
    close();
    ctx.router.go(hash, { replace: again });
    return;
  }
  const run = RUN[item.run];
  if (!run) return;
  if (run.page) close();
  try {
    Promise.resolve(run.open(ctx, item.arg, keep)).then((shut) => { if (!run.page) keep(shut); }).catch((err) => failed(ctx, err));
  } catch (err) {
    failed(ctx, err);
  }
}

function failed(ctx, err) {
  console.warn('[search] not opened', err);
  ctx.ui?.toast?.(t('err.generic'), { kind: 'error' });
}

// ---- the sheet -----------------------------------------------------------------------------------------------------------

/**
 * Open the search.
 * @param {object} ctx app context
 * @param {{ text?: string }} [opts] text: what was typed elsewhere already (Settings)
 * @returns {(reason?: string) => void} close: the search, and what was opened from it
 */
export function openSearch(ctx, { text = '' } = {}) {
  const st = { text: '', all: new Set(), index: searchIndex(ctx), alive: true, say: 0, opened: [], gone: false };
  const out = h('div', { class: 'find__out' });
  const said = h('p', { class: 'u-sr', role: 'status' });
  let close = () => {};
  /** A page's sheets go with their page; what is opened from here goes with the search (also what is still loading). */
  const keep = (shut) => {
    if (typeof shut !== 'function') return;
    if (st.gone) shut('done');
    else st.opened.push(shut);
  };
  const go = (item) => openFound(ctx, item, { close: () => close('done'), keep });
  const rows = (items) => h('div', { class: 'list find__list' }, items.map((item) => foundRow(item, go)));

  const say = () => {
    clearTimeout(st.say);
    st.say = setTimeout(() => {
      if (!st.alive) return;
      const n = st.text.trim() ? findIn(st.text, st.index).total : null;
      said.textContent = n === null ? '' : n ? t('find.count', { n }) : t('find.none', { query: st.text.trim() });
    }, SAY_MS);
  };

  /** Before anything is typed: what it finds, what was opened last, three words to try. */
  const start = () => {
    const last = withLast(readUiMemory().found, '').slice(1).map((id) => st.index.find((x) => x.id === id)).filter(Boolean);
    out.replaceChildren(...[
      h('p', { class: 'find__lead' }, t('find.lead')),
      h('div', { class: 'find__try', role: 'group', 'aria-label': t('find.try') },
        h('span', { class: 'find__try-label', 'aria-hidden': 'true' }, t('find.try')),
        ['1', '2', '3'].map((n) => h('button', { class: 'chip', type: 'button', dataset: { fk: `find-try-${n}` },
          onClick: () => field.set(t(`find.try.${n}`)) }, t(`find.try.${n}`)))),
      last.length > 0 && h('section', { class: 'find__group', 'aria-labelledby': 'find-last' },
        h('div', { class: 'find__last' }, h('h2', { class: 'overline', id: 'find-last' }, t('find.last')),
          h('button', { class: 'btn btn--text', type: 'button', dataset: { fk: 'find-forget' }, onClick: () => {
            writeUiMemory({ found: [] });
            start();
            field.input.focus();
          } }, t('find.forget'))),
        rows(last)),
      h('p', { class: 'find__keys' }, t('find.keys')),   // with a mouse (css)
    ].filter(Boolean));
  };

  const draw = () => {
    if (!st.text.trim()) {
      start();
      return;
    }
    const { groups } = findIn(st.text, st.index);
    if (!groups.length) {
      out.replaceChildren(nothingFound(st.text));
      return;
    }
    out.replaceChildren(...groups.map(({ kind, items }, i) => {
      const { items: some, more } = shownOf(items, i ? SHOWN.other : SHOWN.first, st.all.has(kind));
      return h('section', { class: 'find__group', dataset: { kind }, 'aria-labelledby': `find-${kind}` },
        h('h2', { class: 'overline', id: `find-${kind}` }, t(`find.group.${kind}`)), rows(some),
        more > 0 && h('button', { class: 'btn btn--text find__more', type: 'button', dataset: { fk: `find-all-${kind}` }, onClick: () => {
          st.all.add(kind);
          draw();
          out.querySelector(`[data-kind="${kind}"]`)?.querySelectorAll('.find-row')[some.length]?.focus({ preventScroll: true });
        } }, t('find.all', { n: items.length })));
    }));
  };

  const type = (value) => {
    st.text = value;
    st.all.clear();
    draw();
    out.closest('.sheet__body')?.scrollTo?.({ top: 0 });
    say();
  };

  const field = findField({ label: t('find.title'), placeholder: t('find.field'), fk: 'find-field', onInput: type,
    onEnter: () => out.querySelector('.find-row')?.click() });
  const back = h('button', { class: 'icon-btn find__back', type: 'button', 'aria-label': t('common.back'), dataset: { fk: 'find-back' },
    onClick: () => close() }, icon('arrow-left'));
  const content = h('div', { class: 'find' }, h('div', { class: 'find__head' }, back, field.el), said, out);

  // the arrow keys walk through the results, "/" and Ctrl+K go back to the field
  content.addEventListener('keydown', (e) => {
    if (isFindKey(e)) {
      e.preventDefault();
      field.input.focus();
      field.input.select();
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const stops = [field.input, ...out.querySelectorAll('.find-row, .find__more')];
    const at = stops.indexOf(globalThis.document.activeElement);
    const next = stops[at + (e.key === 'ArrowDown' ? 1 : -1)];
    if (at < 0 || !next) return;
    e.preventDefault();
    next.focus();
  });

  close = ctx.ui.sheet(content, { cls: 'sheet--find', label: t('find.title'), initialFocus: field.input, onClose: () => {
    st.alive = false;
    clearTimeout(st.say);
  } });
  if (text) field.set(text);
  else draw();

  // what is recorded decides on a few pages and settings: read once, a moment later
  Promise.resolve().then(() => ctx.db?.rides?.list?.()).then((records) => {
    if (!st.alive || !Array.isArray(records) || !records.length) return;
    st.index = searchIndex(ctx, { records });
    if (!out.contains(globalThis.document.activeElement)) draw();
  }).catch((err) => console.warn('[search] records not read', err));
  return (reason) => {
    st.gone = true;
    for (const shut of st.opened.splice(0).reverse()) shut(reason);   // the top one first
    close(reason);
  };
}

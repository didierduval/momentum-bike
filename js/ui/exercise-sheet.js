// The exercise sheet (2.0 H9; UX_SPEC §5.14, PLAN §4.3): a 280 px stage (240 px under 700 px tall) with the moving
// figure (js/ui/figure.js, in time with the exercise's tempo) and its 48 px pause button, the name, tags for the
// equipment, the props, the body areas and each side, USUAL (the default sets × the usual reps or seconds and the one
// default rest), HOW TO (the three tips; left out for an own exercise without tips), EASIER AND HARDER (they open in
// the same sheet, with a way back), YOUR RECORDS once done (best set, longest hold or, for a moving exercise, longest
// set, heaviest — never demo records or sets that ended while away — and the last time as the player shows it), and
// the safety line "Start light. Stop if anything hurts." Still pictures
// (Settings' Moving pictures off, or the phone's reduced motion): start and end side by side, no pause button. A
// figure not drawn yet shows the dumbbell icon instead. Opened from a catalogue tile, a workout-page row, the player's
// ⋯ "How to do this exercise", the editor's and picker's ⓘ (2.1); deep link #/workouts?ex=<id>. 2.1 (H5): the
// footer by context — the picker's "Add to workout", the catalogue's "Add to a workout…" — and your own exercises
// read through exercises.validateOwnExercise. Styles css/workouts.css.

import { t } from './strings.js';
import { fmtDuration, fmtLoad } from '../core/format.js';
import { figureInfo, isHoldTempo, mountFigure, stillFigure } from './figure.js';
import { exerciseHistory } from '../train/strength-progress.js';   // 2.5.1 an exercise's history (UX §7.48)
import { exerciseById, stretchesAfter } from '../core/exercises.js';   // 2.12.1 the stretches recommended after it
import { paceOf } from '../core/moves.js';
import { figureOf } from '../figure/move.js';   // 4.4 your own exercise as you filmed it (D67)
import {
  dayValue, exerciseName, exerciseOf, exerciseRecords, exerciseTags, lastValue, ownExerciseList, usualDose, variants,
} from './workouts-model.js';

const TIPS = [1, 2, 3];

/** Whether the phone asks for reduced motion (figures then show still). */
function reducedMotion() {
  try { return globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true; } catch { return false; }
}

/** A catalogue exercise, else one of the rider's own (2.1, kv 'library'.exercises, read through
 * validateOwnExercise), else null. */
function findExercise(ctx, id) {
  return exerciseOf(id, { exercises: ownExerciseList(ctx.library?.get?.() ?? null) });
}

/** A name or a copy key as text. */
const text = (v) => (typeof v === 'string' ? v : v?.key ? t(v.key, v.params ?? {}) : '');

/** "today" → "Today" at the start of a row (2.5.1 History). */
const capFirst = (s) => (s ? s[0].toLocaleUpperCase() + s.slice(1) : s);

/**
 * Whether an exercise is a hold (a plank, a wall sit, a held stretch: its tempo says so, else its figure holds still),
 * so its longest timed set is its "Longest hold"; a moving exercise's (jumping jacks, cat-cow) is its "Longest set"
 * (2.1). A figure not drawn yet goes by the tempo (a hold neither lowers nor rises).
 * @param {object} x an exercise
 * @returns {boolean}
 */
export function isHold(x) {
  // 2.13.4: a held stretch's figure moves into its pose, so its tempo (or its figure's exercise's) says it holds
  const fig = figureOf(x);
  if (isHoldTempo(paceOf(x) ?? exerciseById(fig)?.tempo)) return true;
  const info = fig ? figureInfo(fig) : null;
  return info ? info.hold === true : x?.tempo?.down === 0 && x?.tempo?.up === 0;
}

/**
 * A " · " line as nodes that wrap at their separators: each part an inline block ("rest 0:45" never splits from its
 * time; a part wider than the line still wraps inside itself).
 * @param {Function} h ctx.dom.h
 * @param {string} line
 * @returns {Node[]}
 */
export function dotParts(h, line) {
  return String(line ?? '').split(' · ').flatMap((p, i) => [i ? ' · ' : null, h('span', { class: 'wt-part' }, p)])
    .filter((n) => n !== null);
}

/**
 * Open the sheet of one exercise.
 * @param {object} ctx app context
 * @param {string} id a catalogue id or 'cx-…'
 * @param {{ context?: 'catalogue'|'workout'|'player'|'picker'|'editor', onClose?: (reason: string) => void,
 *   onAdd?: ((id: string) => void)|null, onAddTo?: ((id: string) => void)|null, over?: boolean }} [opts]
 *   context decides the footer (2.1, UX §5.15): the picker's primary "Add to workout" (onAdd: the exercise shown, then
 *   the sheet closes), the catalogue's "Add to a workout…" (onAddTo), none elsewhere; onClose: the sheet went away;
 *   over: the sheet below stays open (4.6: the results of the search)
 * @returns {() => void} close
 */
export function openExerciseSheet(ctx, id, { context = 'catalogue', onClose = null, onAdd = null, onAddTo = null, over = false } = {}) {
  const first = findExercise(ctx, id);
  if (!first || !ctx?.dom) return () => {};
  const { h, icon } = ctx.dom;
  const st = { x: first, stack: [], fig: null, playing: true, alive: true, records: null, loading: null };

  const back = h('button', { class: 'btn btn--text exs-back', type: 'button', hidden: true }, icon('chevron-left'), '');
  const figEl = h('div', { class: 'exs-fig' });
  const pause = h('button', { class: 'icon-btn exs-pause', type: 'button' }, icon('pause'));
  const stage = h('div', { class: 'exs-stage' }, figEl, pause);
  const name = h('h2', { class: 'exs-name', tabindex: '-1' });
  const tags = h('div', { class: 'exs-tags' });
  const usual = h('p', { class: 'exs-usual' });
  const tips = h('ol', { class: 'exs-tips' });
  const variantsBox = h('section', { class: 'exs-section' });
  const afterBox = h('section', { class: 'exs-section', dataset: { fk: 'exs-after' } });
  const recordsBox = h('section', { class: 'exs-section', 'aria-live': 'polite' });
  const howTo = h('section', { class: 'exs-section' }, h('h3', { class: 'overline' }, t('exc.howTo')), tips);
  const body = h('div', { class: 'exs' },
    back, stage, name, tags,
    h('section', { class: 'exs-section' }, h('h3', { class: 'overline' }, t('exc.usual')), usual),
    howTo,
    variantsBox, afterBox, recordsBox,
    h('p', { class: 'exs-safety' }, icon('info', 'ic--sm'), h('span', null, t('exc.safety'))));

  const nameText = (x) => text(exerciseName(x.id, { exercises: [x] }));

  const setPauseLabel = () => {
    pause.setAttribute('aria-label', t(st.playing ? 'exc.pause' : 'exc.play'));
    pause.replaceChildren(icon(st.playing ? 'pause' : 'play', st.playing ? '' : 'ic--fill'));
  };
  pause.addEventListener('click', () => {
    st.playing = !st.playing;
    if (st.playing) st.fig?.play();
    else st.fig?.pause();
    setPauseLabel();
  });

  const mount = (x) => {
    st.fig?.destroy();   // before the next figure mounts into the same element (destroy() clears it)
    st.fig = null;
    figEl.replaceChildren();
    const still = ctx.settings?.display?.figures === 'still' || reducedMotion();
    const figId = figureOf(x);   // 4.4: your own exercise as you filmed it
    const tempo = paceOf(x);
    const info = figId ? figureInfo(figId) : null;
    if (!info) {
      // a figure not drawn yet (a later pose pack): the stage still names the exercise
      figEl.append(h('span', { class: 'exs-fig__none', role: 'img', 'aria-label': t('fig.aria', { name: nameText(x) }) },
        icon('dumbbell', 'ic--lg')));
      pause.hidden = true;
      return;
    }
    st.playing = !still;
    // 2.13.4: a hold's figure loops its way into the pose and out again here (the player gets in once and holds)
    st.fig = mountFigure(figEl, figId, { mode: still ? 'still' : 'animated',
      tempo: isHoldTempo(tempo) ? null : tempo, playing: !still,
      name: nameText(x) });
    pause.hidden = still || info.hold;
    setPauseLabel();
  };

  const renderVariants = (x) => {
    const vs = variants(x);
    variantsBox.hidden = !vs.length;
    variantsBox.replaceChildren(...(vs.length ? [h('h3', { class: 'overline' }, t('exc.variants')),
      h('div', { class: 'list exs-variants' }, vs.map((v) => {
        const other = findExercise(ctx, v.id);
        const fig = figureOf(other);
        const thumb = fig ? stillFigure(fig, { pose: 'clear' }) : null;
        return h('button', { class: 'list-row exs-variant', type: 'button', dataset: { ex: v.id },
          onClick: () => show(v.id, { push: true }) },
        h('span', { class: 'exs-variant__thumb', 'aria-hidden': 'true' }, thumb ?? icon('dumbbell')),
        h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' },
          t(`exc.${v.which}`, { name: other ? nameText(other) : v.id }))),
        icon('chevron-right', 'list-row__chev'));
      }))] : []));
  };

  // 2.12.1: the stretches recommended after it, each opening its own sheet (Back returns here)
  const renderAfter = (x) => {
    const ids = stretchesAfter(x).filter((id) => findExercise(ctx, id));
    afterBox.hidden = !ids.length;
    afterBox.replaceChildren(...(ids.length ? [h('h3', { class: 'overline' }, t('after.sheet')),
      h('div', { class: 'list exs-variants' }, ids.map((id) => {
        const other = findExercise(ctx, id);
        const fig = figureOf(other);
        const thumb = fig ? stillFigure(fig, { pose: 'clear' }) : null;
        return h('button', { class: 'list-row exs-variant', type: 'button', dataset: { ex: id },
          onClick: () => show(id, { push: true }) },
        h('span', { class: 'exs-variant__thumb', 'aria-hidden': 'true' }, thumb ?? icon('dumbbell')),
        h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, nameText(other))),
        icon('chevron-right', 'list-row__chev'));
      }))] : []));
  };

  const recordRow = (label, value, at) => h('div', { class: 'exs-rec' },
    h('span', { class: 'exs-rec__label' }, t(label)),
    h('span', { class: 'exs-rec__value u-num' }, dotParts(h, t('exc.rec.line', { value, day: dayValue(at, Date.now()) }))));

  const renderRecords = (x) => {
    const rec = Array.isArray(st.records) ? exerciseRecords(st.records, x.id) : null;
    recordsBox.hidden = !rec;
    if (!rec) {
      recordsBox.replaceChildren();
      return;
    }
    const units = ctx.settings?.units === 'imperial' ? 'imperial' : 'metric';
    recordsBox.replaceChildren(h('h3', { class: 'overline' }, t('exc.records')),
      h('div', { class: 'exs-recs' },
        rec.best && recordRow('exc.best', { key: 'wt.count.reps', params: { n: rec.best.reps } }, rec.best.at),
        rec.hold && recordRow(isHold(x) ? 'exc.longest' : 'exc.longestSet', fmtDuration(rec.hold.sec), rec.hold.at),
        rec.heaviest && recordRow('exc.heaviest', fmtLoad(rec.heaviest.kg, units, { pair: rec.heaviest.pair }),
          rec.heaviest.at),
        rec.last && recordRow('exc.last', lastValue(rec.last), rec.last.at)),
      // 2.5.1: HISTORY — the last 5 workouts with this exercise, newest first
      ...historyRows(x, units));
  };

  const historyRows = (x, units) => {
    const list = exerciseHistory(st.records, x.id);
    if (list.length < 2) return [];   // one workout is "Last time" already
    return [h('h3', { class: 'overline exs-hist__title' }, t('sprog.hist.title')),
      h('ul', { class: 'exs-hist' }, list.map((e) => {
        const value = text(lastValue({ mode: e.mode, values: e.values }));
        const line = e.kg ? `${value} · ${fmtLoad(e.kg, units)}` : value;
        return h('li', { class: 'exs-rec' }, h('span', { class: 'exs-rec__label' }, capFirst(text(dayValue(e.at, Date.now())))),
          h('span', { class: 'exs-rec__value u-num' }, line));
      }))];
  };

  const loadRecords = () => {
    if (st.loading) return st.loading;
    st.loading = Promise.resolve().then(() => ctx.db?.rides?.list?.()).then((rides) => {
      if (!st.alive) return;
      st.records = Array.isArray(rides) ? rides : [];
      renderRecords(st.x);
    }).catch((err) => {
      console.warn('[exercise] records not readable', err);
    });
    return st.loading;
  };

  function show(nextId, { push = false } = {}) {
    const x = findExercise(ctx, nextId);
    if (!x || !st.alive) return;
    if (push && st.x) st.stack.push(st.x.id);
    st.x = x;
    name.textContent = nameText(x);
    tags.replaceChildren(...exerciseTags(x).map((k) => h('span', { class: 'tag' }, t(k))));
    usual.replaceChildren(...dotParts(h, text(usualDose(x))));
    const items = TIPS.map((n) => {
      const key = `ex.${x.id}.cue.${n}`;
      const own = Array.isArray(x.tips) ? x.tips[n - 1] : null;   // an own exercise's typed tips (2.1)
      const tip = typeof own === 'string' ? own : t(key);
      return tip && tip !== key ? h('li', null, tip) : null;
    }).filter(Boolean);
    tips.replaceChildren(...items);
    howTo.hidden = !items.length;   // an own exercise without tips (they are optional): no empty HOW TO
    const prev = st.stack.length ? findExercise(ctx, st.stack[st.stack.length - 1]) : null;
    back.hidden = !prev;
    back.lastChild.textContent = prev ? t('exc.backTo', { name: nameText(prev) }) : '';
    mount(x);
    renderVariants(x);
    renderAfter(x);
    renderRecords(x);
    body.closest('.sheet__body')?.scrollTo?.({ top: 0 });
  }

  back.addEventListener('click', () => {
    const prevId = st.stack.pop();
    if (prevId) show(prevId);
    name.focus({ preventScroll: true });
  });
  variantsBox.addEventListener('click', () => {
    // the swap moved the content: the keyboard focus goes to the new name (UX §5.14)
    queueMicrotask(() => name.focus({ preventScroll: true }));
  });

  show(first.id);
  // the footer by context (2.1): the picker adds the exercise shown (after an easier / harder hop, that one)
  let close = () => {};
  const footer = context === 'picker' && typeof onAdd === 'function'
    ? h('button', { class: 'btn btn--primary btn--xl', type: 'button', dataset: { fk: 'exs-add' }, onClick: () => {
      const shown = st.x?.id ?? id;
      close('add');
      onAdd(shown);
    } }, icon('plus'), t('picker.add'))
    : context === 'catalogue' && typeof onAddTo === 'function'
      ? h('button', { class: 'btn btn--ghost btn--block', type: 'button', dataset: { fk: 'exs-add-to' }, onClick: () => {
        const shown = st.x?.id ?? id;
        close('add');
        onAddTo(shown);
      } }, icon('plus'), t('picker.addTo'))
      : null;
  close = (ctx.ui?.sheet ?? ctx.dom.sheet)(body, {
    cls: 'sheet--exercise',
    over,
    actions: footer ?? undefined,
    initialFocus: name,
    onClose: (reason) => {
      st.alive = false;
      st.fig?.destroy();
      st.fig = null;
      try { onClose?.(reason); } catch (err) { console.error('[exercise] onClose', err); }
    },
  });
  loadRecords();
  return close;
}

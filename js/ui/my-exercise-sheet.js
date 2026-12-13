// Your own exercises (2.1 H5; UX_SPEC §5.15, PLAN §3.2, §4.4): the sheet that makes or edits one (.sheet--myex: Name
// ≤ 40, Equipment, Measure, Each side, "Looks like" — 10 suggested catalogue figures and More… — Areas, Tips 3 × ≤ 80)
// and the list "Your own exercises" from the Workouts tab's ⋯ (at most 50; one used in a workout cannot be deleted:
// "Used in Upper body 20 and Legs 15. Remove it there first."). Saved in kv 'library'.exercises through
// ctx.library.update(fn) and read back through exercises.validateOwnExercise (the one rule for their fields); typed
// text, never translated; an own exercise borrows a catalogue figure. Saving one also refreshes the copies your own
// workouts carry (strength workouts copy the own exercises they use, PLAN §3.4), so a renamed exercise reads the same
// everywhere. Copy: `myex.*` (the H5 block of js/i18n/en.js); styles css/editor.css. The pure rules are exported for
// tests/editor-ui.test.mjs.

import { h, icon } from './dom.js';
import { t } from './strings.js';
import { segControl, switchControl, uid } from './controls.js';
import { CATALOGUE, validateOwnExercise } from '../core/exercises.js';
import { LIBRARY_LIMITS } from '../core/library.js';
import { figureInfo, stillFigure } from './figure.js';
import { figureOf } from '../figure/move.js';   // 4.4 your own exercise as you filmed it (D67)
import { AREA_ORDER, exerciseName, ownExerciseList, tileDose } from './workouts-model.js';

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const list = (v) => (Array.isArray(v) ? v : []);
/** A name or a copy key as text. */
const text = (v) => (typeof v === 'string' ? v : v?.key ? t(v.key, v.params ?? {}) : '');

/** The "Looks like" suggestions of PLAN §4.4, in order: a movement pattern each, drawn by a catalogue figure. */
export const LOOKS_LIKE = Object.freeze(['squat', 'hinge', 'lunge', 'push', 'pull', 'press', 'plank', 'carry', 'jump',
  'stretch']);

/** Where a pattern finds its figure when the catalogue has none of its own yet (a jump looks like timed cardio). */
const PATTERN_FALLBACK = Object.freeze({ jump: 'cardio' });

/** The figure that says a movement best, while it is drawn (a row for Pull, a jumping jack for Jump); else the first
 * catalogue exercise of the movement. */
const PATTERN_FIGURE = Object.freeze({ squat: 'bodyweight-squat', hinge: 'glute-bridge', lunge: 'reverse-lunge',
  push: 'push-up', pull: 'banded-row', press: 'band-overhead-press', plank: 'plank', jump: 'jumping-jack' });

/** The Equipment choices (PLAN §4.4): an equipment kind, or a prop with body weight ("Other": a towel and such). */
export const EQUIP_CHOICES = Object.freeze([
  Object.freeze({ id: 'none', equip: 'none', props: Object.freeze([]), label: 'equip.none' }),
  Object.freeze({ id: 'band', equip: 'band', props: Object.freeze([]), label: 'equip.band' }),
  Object.freeze({ id: 'miniband', equip: 'miniband', props: Object.freeze([]), label: 'equip.miniband' }),
  Object.freeze({ id: 'dumbbell', equip: 'dumbbell', props: Object.freeze([]), label: 'equip.dumbbell' }),
  Object.freeze({ id: 'kettlebell', equip: 'kettlebell', props: Object.freeze([]), label: 'equip.kettlebell' }),
  Object.freeze({ id: 'chair', equip: 'none', props: Object.freeze(['chair']), label: 'equip.chair' }),
  Object.freeze({ id: 'other', equip: 'none', props: Object.freeze(['towel']), label: 'myex.equip.other' }),
]);

/** The cap and the lengths (PLAN §3.2; exercises.validateOwnExercise keeps them too). */
export const MYEX_LIMITS = Object.freeze({ exercises: LIBRARY_LIMITS.exercises, name: 40, tip: 80, tips: 3 });

// ---- pure rules (tests/editor-ui.test.mjs) -----------------------------------------------------------------------

/**
 * The "Looks like" grid: for each suggested pattern its figure — the one that says it best while drawn (a row for
 * Pull), else the first catalogue exercise of it whose figure is drawn (a pattern with none yet is left out) — and the
 * pattern's copy key.
 * @param {readonly object[]} [catalogue]
 * @param {(fig: string) => boolean} [drawn] figure.figureInfo by default
 * @returns {{ pattern: string, ex: string, fig: string, label: string }[]}
 */
export function looksLikeOptions(catalogue = CATALOGUE, drawn = (fig) => figureInfo(fig) !== null) {
  const out = [];
  const pool = list(catalogue).filter((x) => typeof x?.fig === 'string' && drawn(x.fig));
  for (const pattern of LOOKS_LIKE) {
    const x = pool.find((e) => e.id === PATTERN_FIGURE[pattern]) ?? pool.find((e) => e.pattern === pattern)
      ?? (PATTERN_FALLBACK[pattern] ? pool.find((e) => e.pattern === PATTERN_FALLBACK[pattern]) : null);
    if (x && !out.some((o) => o.fig === x.fig)) out.push({ pattern, ex: x.id, fig: x.fig, label: `myex.pattern.${pattern}` });
  }
  return out;
}

/**
 * The Equipment choice an exercise reads as: its kind, else a chair it needs, else "Other" (a towel), else body weight.
 * @param {object|null} x an OwnExercise
 * @returns {string} an EQUIP_CHOICES id
 */
export function equipChoiceOf(x) {
  if (x?.equip && x.equip !== 'none' && EQUIP_CHOICES.some((c) => c.id === x.equip)) return x.equip;
  if (list(x?.props).includes('chair')) return 'chair';
  if (list(x?.props).includes('towel')) return 'other';
  return 'none';
}

/**
 * A new own-exercise id: 'cx-' + base-36 of `now`, unique among `taken` (+1 ms until free).
 * @param {number} now epoch ms
 * @param {Iterable<string>} [taken]
 * @returns {string}
 */
export function newOwnId(now, taken = []) {
  const used = new Set(taken ?? []);
  let n = Math.max(0, Math.floor(Number(now) || 0));
  while (used.has(`cx-${n.toString(36)}`)) n += 1;
  return `cx-${n.toString(36)}`;
}

/**
 * The form's state of an exercise (a new one: body weight, reps, the first suggestion's figure and movement).
 * @param {object|null} x an OwnExercise, or null for a new one
 * @param {{ looksLike?: { fig: string, pattern?: string }[] }} [opts]
 * @returns {{ name: string, equip: string, mode: 'reps'|'time', perSide: boolean, fig: string|null,
 *   pattern: string|null, area: string[], tips: string[], note: string }} pattern: the movement picked in Looks like
 */
export function formOf(x, { looksLike = looksLikeOptions() } = {}) {
  const own = typeof x?.fig === 'string';
  return {
    name: typeof x?.name === 'string' ? x.name : '',
    equip: equipChoiceOf(x),
    mode: x?.mode === 'time' ? 'time' : 'reps',
    perSide: x?.perSide === true,
    fig: own ? x.fig : looksLike[0]?.fig ?? null,
    pattern: own ? (typeof x.pattern === 'string' ? x.pattern : null) : looksLike[0]?.pattern ?? null,
    area: list(x?.area).slice(),
    tips: Array.from({ length: MYEX_LIMITS.tips }, (_, i) => (typeof x?.tips?.[i] === 'string' ? x.tips[i] : '')),
    note: typeof x?.note === 'string' ? x.note : '',
  };
}

/**
 * The exercise Save stores: the form through exercises.validateOwnExercise — its pattern the movement picked in
 * "Looks like" while that suggestion's figure is the one chosen (Jump is a jump, though a jumping jack draws it: a jump
 * counts toward a strength day, cardio does not), else the figure's exercise's; its dose the one it had (a new one:
 * validateOwnExercise's default for its measure), props by its Equipment choice (other props it had kept). Null when
 * no name is left.
 * @param {ReturnType<typeof formOf>} form
 * @param {{ id: string, lang?: string, prev?: object|null, looksLike?: { pattern: string, fig: string }[] }} opts
 *   prev: the exercise being edited; looksLike: the suggestions (looksLikeOptions())
 * @returns {object|null} an OwnExercise
 */
export function exerciseFromForm(form, { id, lang = 'en', prev = null, looksLike = looksLikeOptions() } = {}) {
  const choice = EQUIP_CHOICES.find((c) => c.id === form?.equip) ?? EQUIP_CHOICES[0];
  const like = CATALOGUE.find((x) => x.fig === form?.fig) ?? null;
  const asked = new Set(EQUIP_CHOICES.flatMap((c) => c.props));
  const props = [...list(prev?.props).filter((p) => !asked.has(p)), ...choice.props];
  const dose = isObj(prev?.dose) && prev.mode === form?.mode ? prev.dose : null;
  const picked = list(looksLike).some((o) => o?.pattern === form?.pattern && o?.fig === form?.fig);
  const pattern = picked ? form.pattern : like?.pattern ?? prev?.pattern;
  return validateOwnExercise({
    id, name: form?.name, lang, equip: choice.equip, props, area: form?.area, pattern,
    mode: form?.mode, perSide: form?.perSide === true, dose: dose ?? undefined, fig: form?.fig,
    tips: form?.tips, note: form?.note ?? prev?.note ?? '',
  });
}

/**
 * The rider's workouts that use an exercise (its id in a block).
 * @param {object[]} workouts kv 'library'.workouts
 * @param {string} id
 * @returns {object[]}
 */
export function workoutsUsing(workouts, id) {
  return list(workouts).filter((w) => list(w?.blocks).some((b) => list(b?.items).some((it) => it?.ex === id)));
}

/**
 * Names joined for a sentence: "Upper body 20", "Upper body 20 and Legs 15", "A, B and C" (typed values).
 * @param {string[]} names
 * @returns {object|string|null}
 */
export function namesValue(names) {
  const ns = list(names).filter((n) => typeof n === 'string' && n);
  if (!ns.length) return null;
  if (ns.length === 1) return ns[0];
  const head = ns.slice(0, -1).reduce((a, b) => (a === null ? b : { key: 'myex.list.more', params: { a, b } }), null);
  return { key: 'myex.list.two', params: { a: head, b: ns[ns.length - 1] } };
}

/**
 * The library's workouts with their copy of an own exercise refreshed (a workout copies the own exercises it uses).
 * @param {object[]} workouts
 * @param {object} exercise
 * @returns {object[]}
 */
export function refreshCopies(workouts, exercise) {
  return list(workouts).map((w) => (list(w?.exercises).some((x) => x?.id === exercise.id)
    ? { ...w, exercises: w.exercises.map((x) => (x?.id === exercise.id ? structuredClone(exercise) : x)) } : w));
}

// ---- the sheets --------------------------------------------------------------------------------------------------

/** The UI language for typed text (2.2 sets ctx.lang; English until then). */
function uiLang(ctx) {
  const tag = ctx?.lang?.locale;
  return typeof tag === 'string' && /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(tag) ? tag : 'en';
}

/** A refusal of the library in words. */
function refusal(ctx, err) {
  console.warn('[myex] not saved', err);
  ctx.ui?.toast?.(t(err?.code === 'readonly' ? 'wt.kit.readonly' : err?.code === 'too-big' ? 'wt.kit.full'
    : 'err.generic'), { kind: 'error' });
}

/**
 * Make a new exercise (id null) or edit one of yours.
 * @param {object} ctx app context (ctx.library)
 * @param {{ id?: string|null, onSaved?: (exercise: object) => void }} [opts] id: 'cx-…'; onSaved: the picker adds it
 * @returns {() => void} close
 */
export function openMyExerciseSheet(ctx, { id = null, onSaved } = {}) {
  const lib = () => ctx.library?.get?.() ?? null;
  const prev = id ? ownExerciseList(lib()).find((x) => x.id === id) ?? null : null;
  const options = looksLikeOptions();
  const form = formOf(prev, { looksLike: options });
  const ids = { name: uid('myex-name'), equip: uid('myex-eq'), measure: uid('myex-m'), like: uid('myex-like'),
    area: uid('myex-area'), tips: uid('myex-tips') };
  const nameErr = h('p', { class: 'field__error', id: `${ids.name}-err`, hidden: true }, icon('warning'), h('span', null, ''));
  const showErr = (key) => {
    nameErr.hidden = !key;
    nameErr.lastElementChild.textContent = key ? t(key, { n: MYEX_LIMITS.exercises }) : '';
    nameInput.setAttribute('aria-invalid', String(key === 'myex.err.name'));
  };
  const nameInput = h('input', { class: 'input', id: ids.name, type: 'text', maxlength: String(MYEX_LIMITS.name),
    autocomplete: 'off', enterkeyhint: 'done', value: form.name, dataset: { fk: 'myex-name' },
    'aria-describedby': `${ids.name}-hint ${ids.name}-err` });
  nameInput.addEventListener('input', () => {
    form.name = nameInput.value;
    if (form.name.trim()) showErr(null);
  });

  const chips = (labelledBy, values, isOn, onTap, cls = '') => {
    const buttons = values.map((v) => h('button', { class: 'chip', type: 'button', 'aria-pressed': String(isOn(v.id)),
      dataset: { value: v.id }, onClick: () => {
        onTap(v.id);
        for (const b of buttons) b.setAttribute('aria-pressed', String(isOn(b.dataset.value)));
      } }, t(v.label)));
    return h('div', { class: ['chips chips--wrap', cls], role: 'group', 'aria-labelledby': labelledBy }, buttons);
  };
  const equipChips = chips(ids.equip, EQUIP_CHOICES, (v) => form.equip === v, (v) => { form.equip = v; });
  const measure = segControl({ labelledBy: ids.measure, value: form.mode,
    options: [{ value: 'reps', label: t('sed.dose.reps') }, { value: 'time', label: t('sed.dose.time') }],
    onPick: (v) => { form.mode = v; } });
  const sideSub = uid('myex-side');
  const side = switchControl({ label: t('sed.dose.eachSide'), checked: form.perSide, describedBy: sideSub,
    onToggle: (on) => { form.perSide = on; } });
  const sideRow = h('div', { class: 'list-row list-row--static sed-switch' },
    h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, t('sed.dose.eachSide')),
      h('span', { class: 'list-row__sub', id: sideSub }, t('sed.dose.eachSideSub'))), side.el);
  sideRow.addEventListener('click', (e) => { if (!side.el.contains(e.target)) side.el.click(); });

  // "Looks like": the suggestions, then every catalogue figure (More…)
  let more = !options.some((o) => o.fig === form.fig) && !!form.fig;
  const grid = h('div', { class: 'myex-like', role: 'radiogroup', 'aria-labelledby': ids.like });
  const drawGrid = () => {
    // each tile with its movement: a suggestion's (Jump, drawn by a jumping jack), else the figure's exercise's
    const tiles = more
      ? CATALOGUE.filter((x) => typeof x.fig === 'string' && figureInfo(x.fig))
        .filter((x, i, all) => all.findIndex((y) => y.fig === x.fig) === i)
        .map((x) => ({ fig: x.fig, pattern: x.pattern, label: text(exerciseName(x.id)) }))
      : options.map((o) => ({ fig: o.fig, pattern: o.pattern, label: t(o.label) }));
    const buttons = tiles.map((tile) => {
      const svg = stillFigure(tile.fig, { pose: 'clear' });
      const on = tile.fig === form.fig;
      return h('button', { class: 'myex-like__tile', type: 'button', role: 'radio', 'aria-checked': String(on),
        tabindex: on || (!tiles.some((x) => x.fig === form.fig) && tile === tiles[0]) ? '0' : '-1',
        dataset: { fig: tile.fig }, onClick: () => {
          form.fig = tile.fig;
          form.pattern = tile.pattern ?? null;
          for (const b of grid.querySelectorAll('.myex-like__tile')) {
            b.setAttribute('aria-checked', String(b.dataset.fig === form.fig));
            b.tabIndex = b.dataset.fig === form.fig ? 0 : -1;
          }
        } },
      h('span', { class: ['sed-thumb', !svg && 'sed-thumb--icon'], 'aria-hidden': 'true' }, svg ?? icon('dumbbell')),
      h('span', { class: 'myex-like__name' }, tile.label));
    });
    grid.replaceChildren(...buttons);
    moreBtn.textContent = t(more ? 'myex.less' : 'myex.more');
    moreBtn.setAttribute('aria-expanded', String(more));
  };
  const moreBtn = h('button', { class: 'btn btn--text myex-more', type: 'button', dataset: { fk: 'myex-more' },
    onClick: () => {
      more = !more;
      drawGrid();
    } });
  grid.addEventListener('keydown', (e) => {
    const delta = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!delta) return;
    const all = [...grid.querySelectorAll('.myex-like__tile')];
    const i = all.indexOf(globalThis.document?.activeElement);
    if (i < 0) return;
    e.preventDefault();
    const next = all[(i + delta + all.length) % all.length];
    next.focus();
    next.click();
  });
  drawGrid();

  const areaChips = chips(ids.area, AREA_ORDER.map((a) => ({ id: a, label: `exc.area.${a}` })),
    (a) => form.area.includes(a), (a) => {
      form.area = form.area.includes(a) ? form.area.filter((x) => x !== a) : [...form.area, a];
    });
  const tipInputs = form.tips.map((tip, i) => {
    const input = h('input', { class: 'input', type: 'text', maxlength: String(MYEX_LIMITS.tip), autocomplete: 'off',
      enterkeyhint: i < MYEX_LIMITS.tips - 1 ? 'next' : 'done', value: tip,
      'aria-label': t('myex.tipN', { number: i + 1 }), dataset: { fk: `myex-tip-${i}` } });
    input.addEventListener('input', () => { form.tips[i] = input.value; });
    return input;
  });

  const save = h('button', { class: 'btn btn--primary btn--xl', type: 'button', dataset: { fk: 'myex-save' } },
    icon('check'), t('common.save'));
  let close = () => {};
  let saving = false;
  save.addEventListener('click', async () => {
    if (saving) return;
    form.name = nameInput.value;
    if (!form.name.trim()) {
      showErr('myex.err.name');
      nameInput.focus();
      return;
    }
    const mine = ownExerciseList(lib());
    if (!prev && mine.length >= MYEX_LIMITS.exercises) {
      showErr('myex.full');
      return;
    }
    const exId = prev?.id ?? newOwnId(Date.now(), list(lib()?.exercises).map((x) => x?.id));
    const x = exerciseFromForm(form, { id: exId, lang: prev?.lang ?? uiLang(ctx), prev, looksLike: options });
    if (!x) {
      showErr('myex.err.name');
      return;
    }
    saving = true;
    try {
      await ctx.library.update((l) => {
        const others = list(l.exercises).filter((e) => e?.id !== x.id);
        const at = list(l.exercises).findIndex((e) => e?.id === x.id);
        l.exercises = at >= 0 ? list(l.exercises).map((e) => (e?.id === x.id ? x : e)) : [...others, x];
        l.workouts = refreshCopies(l.workouts, x);
      });
    } catch (err) {
      saving = false;
      refusal(ctx, err);
      return;
    }
    saving = false;
    close('saved');
    try { onSaved?.(x); } catch (err) { console.error('[myex] onSaved', err); }
  });

  const body = h('div', { class: 'myex' },
    h('div', { class: 'field' }, h('label', { class: 'field__label', for: ids.name }, t('myex.name')), nameInput,
      h('p', { class: 'field__hint', id: `${ids.name}-hint` }, t('myex.nameHint')), nameErr),
    h('div', { class: 'field' }, h('span', { class: 'field__label', id: ids.equip }, t('myex.equipment')), equipChips),
    h('div', { class: 'field' }, h('span', { class: 'field__label', id: ids.measure }, t('sed.dose.measure')), measure.el),
    h('div', { class: 'list' }, sideRow),
    h('div', { class: 'field' }, h('span', { class: 'field__label', id: ids.like }, t('myex.looksLike')),
      h('p', { class: 'field__hint' }, t('myex.looksLikeHint')), grid, moreBtn),
    h('div', { class: 'field' }, h('span', { class: 'field__label', id: ids.area }, t('myex.areas')), areaChips),
    h('div', { class: 'field' }, h('span', { class: 'field__label', id: ids.tips }, t('myex.tips')),
      h('div', { class: 'stack myex-tips', role: 'group', 'aria-labelledby': ids.tips, style: { '--gap': '8px' } }, tipInputs)));
  close = (ctx.ui?.sheet ?? ctx.dom.sheet)(body, {
    title: t(prev ? 'myex.editTitle' : 'myex.newTitle'), cls: 'sheet--myex', actions: save,
    initialFocus: prev ? undefined : nameInput,
  });
  return close;
}

/**
 * The list of your own exercises (the Workouts tab's ⋯ "Your own exercises"): edit, delete (when no workout uses
 * it), "+ New exercise".
 * @param {object} ctx
 * @returns {() => void} close
 */
export function openMyExercises(ctx) {
  const lib = () => ctx.library?.get?.() ?? null;
  const body = h('div', { class: 'myex-list' });
  const newBtn = h('button', { class: 'btn btn--primary btn--xl', type: 'button', dataset: { fk: 'myex-new' } },
    icon('plus'), t('myex.new'));
  const st = { offs: [], alive: true };
  const draw = (focus = null) => {
    if (!st.alive) return;
    const active = globalThis.document?.activeElement;
    const fk = focus ?? (active && body.contains(active) ? active.dataset?.fk ?? null : null);
    const mine = ownExerciseList(lib());
    const full = mine.length >= MYEX_LIMITS.exercises;
    newBtn.disabled = full;
    body.replaceChildren(...[
      mine.length ? h('div', { class: 'list' }, mine.map((x) => {
        const svg = stillFigure(figureOf(x), { pose: 'clear' });
        return h('div', { class: 'list-row list-row--static myex-row', dataset: { ex: x.id } },
          h('span', { class: ['sed-thumb', 'sed-thumb--sm', !svg && 'sed-thumb--icon'], 'aria-hidden': 'true' },
            svg ?? icon('dumbbell')),
          h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title myex-row__name' }, x.name),
            h('span', { class: 'list-row__sub' }, t('exc.tile', { equipment: { key: `equip.${x.equip}` }, dose: tileDose(x) }))),
          h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('myex.editAria', { name: x.name }),
            dataset: { fk: `myex-edit-${x.id}` }, onClick: () => openMyExerciseSheet(ctx, { id: x.id }) }, icon('edit')),
          h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('myex.deleteAria', { name: x.name }),
            dataset: { fk: `myex-delete-${x.id}` }, onClick: () => remove(x) }, icon('trash')));
      })) : h('p', { class: 'sheet__lead' }, t('myex.empty')),
      full && h('p', { class: 'dq' }, icon('info'), h('span', null, t('myex.full')))].filter(Boolean));
    if (fk) {
      const el = body.querySelector(`[data-fk="${CSS.escape(fk)}"]`) ?? (fk === 'myex-new' ? newBtn : null);
      el?.focus?.({ preventScroll: true });
    }
  };
  const remove = async (x) => {
    const using = workoutsUsing(lib()?.workouts, x.id);
    if (using.length) {
      const names = using.map((w) => (typeof w.name === 'string' && w.name ? w.name : t(`sw.${w.id}.name`)));
      await ctx.ui?.confirm?.({ title: t('myex.inUseTitle', { name: x.name }),
        body: t('myex.inUse', { names: namesValue(names) }), okText: t('common.gotIt'), cancelText: t('common.close') });
      return;
    }
    const ok = await ctx.ui?.confirm?.({ title: t('myex.deleteConfirm', { name: x.name }), okText: t('myex.deleteOk'),
      danger: true });
    if (!ok) return;
    try {
      await ctx.library.update((l) => { l.exercises = list(l.exercises).filter((e) => e?.id !== x.id); });
    } catch (err) {
      refusal(ctx, err);
      return;
    }
    draw('myex-new');
  };
  newBtn.addEventListener('click', () => {
    if (!newBtn.disabled) openMyExerciseSheet(ctx);
  });
  draw();
  if (typeof ctx.events?.on === 'function') st.offs.push(ctx.events.on('library', () => draw()));
  return (ctx.ui?.sheet ?? ctx.dom.sheet)([h('p', { class: 'sheet__lead' }, t('myex.lead')), body], {
    title: t('myex.listTitle'), cls: 'sheet--myex-list', base: true, actions: newBtn,
    onClose: () => {
      st.alive = false;
      for (const off of st.offs.splice(0)) {
        try { off?.(); } catch { /* gone */ }
      }
    },
  });
}

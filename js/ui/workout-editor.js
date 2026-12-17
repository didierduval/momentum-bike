// Your own workouts (1.3, Settings › Goals › My workouts, UX §7.25, ARCHITECTURE §10 D21): one sheet, three views —
// the list of your workouts (Ride, Edit, Duplicate, Delete with Undo; New workout; Start from a library workout), the
// library to copy from, and the editor (name, note, the steps: add, edit, move up / down, duplicate, delete, repeat a
// run; the live total; Save) — with the step sheet and the repeat sheet above it. Leaving the editor with unsaved
// changes asks first; a sheet the app closes (a ride starting) keeps the draft for the next visit. The rules are the
// pure js/core/workout-draft.js; this module builds the DOM. All copy lives in js/ui/strings.js (D10).

import { h, icon, announce, closeTopOverlay } from './dom.js';
import { t } from './strings.js';
import { fmtDuration, fmtMinutes, isNum } from '../core/format.js';
import { LIBRARY_IDS, STEP_KINDS, WORKOUT_LIMITS, libraryWorkout, validateStep, workoutGoal, workoutSec } from '../core/workouts.js';
import * as D from '../core/workout-draft.js';
import { pressRepeat } from './sheets.js';
import { sameLapRule, settingLapRule } from '../core/lap-rule.js';   // 2.14.2 a workout's own laps
import { lapRuleText, openLapRuleSheet } from './lap-rule-sheet.js';
import { guardForm, keptForm, usedInText } from './form-guard.js';   // 4.17.0 a draft also survives a reload

const ACTIVE = new Set(['riding', 'paused']);
const RIDER_CLOSE = new Set(['back', 'escape', 'scrim', 'drag']);   // the rider closed the sheet (not the app)

/** The {n} of a Save / Repeat message key (most steps, hours, workouts kept). @param {string|null} key */
export function errorParams(key) {
  if (key === 'wo.my.err.tooLong') return { n: WORKOUT_LIMITS.totalSec / 3600 };
  if (key === 'wo.my.full') return { n: WORKOUT_LIMITS.custom };
  return { n: WORKOUT_LIMITS.steps };
}

let idSeq = 0;
const uid = (p) => `wo-${p}-${++idSeq}`;

/** A draft whose sheet the app closed (a ride started, Settings went away): it opens again at the next visit. */
let parked = null;

/**
 * The draft this tab kept (4.17.0: a reload, an update), read back step by step; null when there is none.
 * @param {unknown} raw { draft, start, isNew } @param {{ base?: number, levels?: number }} rider
 */
export function revivedDraft(raw, rider = {}) {
  const read = (d) => (Array.isArray(d?.steps) ? D.draftOf({ ...d, steps: d.steps.map((s) => validateStep(s)).filter(Boolean) }, rider) : null);
  const draft = read(raw?.draft);
  const start = read(raw?.start);
  return draft && start ? { draft, start, isNew: raw.isNew !== false } : null;
}

// ---- pure text helpers (unit-tested) --------------------------------------------------------------------------

/**
 * Settings › Goals › My workouts value (UX §5.7): "None yet", "1 workout", "3 workouts".
 * @param {object[]|null} list settings.training.custom
 * @returns {string}
 */
export function workoutsValueText(list) {
  const n = Array.isArray(list) ? list.length : 0;
  return n ? t('set.goals.workouts.value', { n }) : t('set.goals.workouts.none');
}

/**
 * A workout's length in a list: whole minutes ("32 min", "1 h 05 min" style of format.fmtMinutes, rounded to the
 * nearest minute); under a minute the clock ("0:40").
 * @param {number} sec
 * @returns {string}
 */
export function durationText(sec) {
  if (!isNum(sec) || sec < 60) return fmtDuration(isNum(sec) ? sec : null);
  return fmtMinutes(Math.round(sec / 60) * 60);
}

/** "32 min · 15 steps" (the list row of a workout). @param {{ steps: object[] }} w */
export function workoutMetaText(w) {
  return t('wo.my.meta', { time: durationText(workoutSec(w)), n: w?.steps?.length ?? 0 });
}

/** "Warm-up" / "Work" / "Rest" / "Cool-down". @param {string} kind */
export function kindText(kind) {
  return t(`wo.my.kind.${STEP_KINDS.includes(kind) ? kind : 'work'}`);
}

/**
 * A step's line in the editor: "2:00 · level 9 · 80–90 rpm"; "your choice" for a target left free.
 * @param {{ sec: number, level: number|null, cadence: [number, number]|null }} step
 * @returns {string}
 */
export function stepLineText(step) {
  const level = isNum(step?.level) ? t('wo.my.line.level', { level: step.level }) : t('wo.my.line.levelFree');
  const cad = step?.cadence ? t('wo.my.line.cadence', { low: step.cadence[0], high: step.cadence[1] })
    : t('wo.my.line.cadenceFree');
  return [fmtDuration(step?.sec), level, cad].join(' · ');
}

/**
 * A step row's accessible name: "Step 3, Work, 2:00, level 9, 80 to 90 rpm".
 * @param {object} step
 * @param {number} n 1-based place
 * @returns {string}
 */
export function stepAriaText(step, n) {
  return t('wo.my.sr.step', {
    n, kind: kindText(step?.kind), time: fmtDuration(step?.sec),
    level: isNum(step?.level) ? t('wo.my.line.level', { level: step.level }) : t('wo.my.line.levelFree'),
    cadence: step?.cadence ? t('wo.my.sr.cadence', { low: step.cadence[0], high: step.cadence[1] })
      : t('wo.my.line.cadenceFree'),
  });
}

/** The editor's live total: "Total 32:00 · 15 steps". @param {object[]} steps */
export function totalText(steps) {
  const { sec, count } = D.totals(steps);
  return t('wo.my.total', { time: fmtDuration(sec), n: count });
}

// ---- small controls (UX §4.4 classes) --------------------------------------------------------------------------

/**
 * A `.num-stepper` (− · value · +) whose steps come from `next(value, dir)`; − / + repeat 4 / s after 500 ms
 * (sheets.pressRepeat) and tapping the value turns it into an `.input` for typing (`parse(text)` → { value, message }).
 */
function stepper({ labelledBy, label, value, next, format = String, parse, unit = '', inputmode = 'numeric', onChange,
  onMessage }) {
  let v = value;
  let input = null;
  const text = document.createTextNode('');
  const valueBtn = h('button', { class: 'num-stepper__value', type: 'button', 'aria-live': 'polite' }, text,
    unit ? h('span', { class: 'num-stepper__unit' }, unit) : null);
  const less = h('button', { class: 'num-stepper__btn', type: 'button', 'aria-label': t('stepper.less') }, icon('minus'));
  const more = h('button', { class: 'num-stepper__btn', type: 'button', 'aria-label': t('stepper.more') }, icon('plus'));
  const el = h('div', { class: 'num-stepper', role: 'group', 'aria-labelledby': labelledBy || null,
    'aria-label': labelledBy ? null : label || null }, less, valueBtn, more);
  const render = () => {
    const s = format(v);
    if (text.data !== s) text.data = s;
    less.setAttribute('aria-disabled', String(next(v, -1) === v));
    more.setAttribute('aria-disabled', String(next(v, 1) === v));
  };
  const change = (to) => {
    if (to === v || to === null || to === undefined) return false;
    v = to;
    render();
    onChange?.(v);
    return true;
  };
  const bump = (dir) => {
    onMessage?.(null);
    return change(next(v, dir));
  };
  const finishTyping = (commit) => {
    if (!input) return;
    const field = input;
    input = null;
    if (commit && parse) {
      const res = parse(field.value);
      if (res.value !== null && res.value !== undefined) change(res.value);
      onMessage?.(res.message ?? null);
    }
    const hadFocus = document.activeElement === field;
    field.replaceWith(valueBtn);
    if (hadFocus) valueBtn.focus();
  };
  const startTyping = () => {
    if (input || !parse || valueBtn.disabled) return;
    input = h('input', { class: 'input', type: 'text', inputmode, autocomplete: 'off', enterkeyhint: 'done',
      value: format(v), 'aria-labelledby': labelledBy || null, 'aria-label': labelledBy ? null : label || null });
    const field = input;
    field.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      finishTyping(true);
    });
    field.addEventListener('blur', () => { if (input === field) finishTyping(true); });
    valueBtn.replaceWith(field);
    field.focus();
    field.select();
  };
  valueBtn.addEventListener('click', startTyping);
  const offs = [pressRepeat(less, () => bump(-1)), pressRepeat(more, () => bump(1))];
  render();
  return {
    el,
    get value() { return v; },
    set(to) {
      v = to;
      render();
    },
    setDisabled(off) {
      for (const b of [less, more, valueBtn]) b.disabled = !!off;
    },
    commit: () => finishTyping(true),
    destroy() {
      finishTyping(false);
      for (const off of offs) off();
    },
  };
}

/** `.seg` + `.seg__btn` (aria-pressed). */
function segmented({ labelledBy, options, value, onPick, cls }) {
  let current = value;
  const btns = options.map((o) => {
    const b = h('button', { class: 'seg__btn', type: 'button', 'aria-pressed': String(o.value === current) }, o.label);
    b.addEventListener('click', () => {
      if (o.value === current) return;
      current = o.value;
      for (const [i, x] of btns.entries()) x.setAttribute('aria-pressed', String(options[i].value === current));
      onPick?.(current);
    });
    return b;
  });
  return { el: h('div', { class: ['seg', cls], role: 'group', 'aria-labelledby': labelledBy }, btns) };
}

/** A `.list-row--static` holding a `.switch`; a tap anywhere on the row toggles it (UX §4.4). */
function switchRow({ title, sub, checked, onToggle }) {
  const subId = uid('sub');
  const subEl = h('span', { class: 'list-row__sub', id: subId }, sub(checked));
  const sw = h('button', { class: 'switch', type: 'button', role: 'switch', 'aria-checked': String(checked),
    'aria-label': title, 'aria-describedby': subId }, h('span', { class: 'switch__thumb' }));
  sw.addEventListener('click', () => {
    const on = sw.getAttribute('aria-checked') !== 'true';
    sw.setAttribute('aria-checked', String(on));
    subEl.textContent = sub(on);
    onToggle(on);
  });
  const row = h('div', { class: 'list-row list-row--static' },
    h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, title), subEl), sw);
  row.addEventListener('click', (e) => { if (!sw.contains(e.target)) sw.click(); });
  return { el: h('div', { class: 'list' }, row), sw };
}

/** `.field__error` (icon + text), hidden while empty. */
function errorLine() {
  const text = h('span', null, '');
  const el = h('p', { class: 'field__error', id: uid('err'), hidden: true }, icon('warning'), text);
  return {
    el,
    show(key, params) {
      el.hidden = !key;
      text.textContent = key ? t(key, params) : '';
    },
  };
}

const viewHead = (backLabel, title, onBack) => {
  const back = h('button', { class: 'btn btn--text', type: 'button' }, icon('chevron-left'), backLabel);
  back.addEventListener('click', onBack);
  const heading = h('h3', { class: 'wo-head__title', tabindex: '-1' }, title);
  return { el: h('div', { class: 'wo-head' }, back, heading), back, heading };
};

// ---- the sheet -------------------------------------------------------------------------------------------------

/**
 * Open My bike workouts (UX §7.25; 2.1: from the Workouts tab, titled `wt.mine.bike` as its button). Saves go through
 * `save` (a caller's own, which reports a failed save) or ctx.saveSettings. "Ride" makes the workout the next ride's
 * goal (ctx.setGoal, so the recorder takes it at once) and goes to Ride home.
 * @param {object} ctx app context: settings, saveSettings, setGoal, ui, router, events, recorder
 * @param {{ save?: (patch: object) => any, startNew?: boolean, editId?: string|null, draft?: object|null,
 *   onSaved?: ((w: object) => void)|null }} [deps] startNew (2.1, [+] New › Bike workout): open on the editor with a
 *   new workout, as the list's New workout does — unless a draft the app put aside comes back, or the list is full
 *   (the list then says so); editId (2.17.0, a session part): open on the editor of that workout of yours; draft
 *   (2.18.0, a session's ride or library bike workout): open on the editor with that new workout; onSaved (2.18.0, a
 *   session part): the editor alone — Save hands the saved workout over and closes the sheet, its Back closes it too
 * @returns {() => void} close everything (the Workouts view calls it when it goes; an unsaved draft is kept)
 */
export function openMyWorkouts(ctx, { save: saveWith, startNew = false, editId = null, draft: given = null,
  onSaved = null } = {}) {
  const S = () => ctx.settings ?? {};
  const units = () => (S().units === 'imperial' ? 'imperial' : 'metric');   // 2.14.2 the laps row
  const mine = () => (Array.isArray(S().training?.custom) ? S().training.custom : []);
  const rider = () => ({ base: S().bike?.level, levels: S().bike?.levels });
  const knob = () => (Number.isInteger(S().bike?.levels) ? S().bike.levels : 16);
  const save = (patch) => Promise.resolve().then(() => (saveWith ?? ctx.saveSettings)(patch));
  const toast = (key, params, opts) => ctx.ui?.toast?.(t(key, params), opts);

  const st = {
    alive: true, open: false, view: 'list', close: null, child: null, offs: [],
    draft: null, start: null, isNew: false, token: 0, lastFocus: null, scroll: 0, saving: false, asking: null,
  };

  // ---- views ----
  const listView = h('div', { class: 'wo-list' });
  const libView = h('div', { class: 'wo-lib', hidden: true });
  const edView = h('div', { class: 'wo-ed', hidden: true });
  for (const v of [listView, libView, edView]) {
    v.addEventListener('focusin', (e) => { st.lastFocus = e.target; });
  }

  // list footer: the full note, New workout (the view's primary), Start from a library workout
  const fullNote = h('p', { class: 'dq', hidden: true }, icon('info'), h('span', null, ''));
  const newBtn = h('button', { class: 'btn btn--primary btn--xl', type: 'button', dataset: { act: 'new' } },
    icon('plus'), t('wo.my.new'));
  const libBtn = h('button', { class: 'btn btn--ghost', type: 'button', dataset: { act: 'library' } },
    icon('copy'), t('wo.my.fromLibrary'));
  const listFoot = h('div', { class: 'stack wo-start' }, fullNote, newBtn, libBtn);

  // editor footer: the live total and Save
  const totalEl = h('p', { class: 'wo-save__total', 'aria-live': 'polite' });
  const saveBtn = h('button', { class: 'btn btn--primary', type: 'button' }, icon('check'), t('common.save'));
  const edFoot = h('div', { class: 'wo-save', hidden: true }, totalEl, saveBtn);

  // ---- the list view ----
  const itemRow = (w, full) => {
    const name = w.name;
    const btn = (cls, act, ic, label, aria, disabled = false) => h('button', { class: cls, type: 'button',
      'aria-label': aria, dataset: { act, id: w.id }, disabled }, ic, label);
    return h('div', { class: 'list-row list-row--static list-row--stack wo-item' },
      h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, name),
        h('span', { class: 'list-row__sub' }, workoutMetaText(w))),
      h('div', { class: 'wo-item__actions' },
        btn('btn btn--sm', 'ride', icon('play', 'ic--fill'), t('wo.my.ride'), t('wo.my.rideAria', { name })),
        btn('btn btn--ghost btn--sm', 'edit', icon('edit'), t('common.edit'), t('wo.my.editAria', { name })),
        h('span', { class: 'spacer' }),
        btn('icon-btn', 'duplicate', icon('copy'), null, t('wo.my.duplicateAria', { name }), full),
        btn('icon-btn', 'delete', icon('trash'), null, t('wo.my.deleteAria', { name }))));
  };

  /** Rebuild the list; focus goes to `focus` ({ act, id }), else stays on the same control when it is still there. */
  const renderList = (focus = null) => {
    const keep = focus ?? focusKey(listView);
    const items = mine();
    const full = D.isFull(items);
    listView.replaceChildren(items.length ? h('div', { class: 'list wo-items' }, items.map((w) => itemRow(w, full)))
      : h('p', { class: 'sheet__lead' }, t('wo.my.lead')));
    newBtn.disabled = full;
    libBtn.disabled = full;
    fullNote.hidden = !full;
    fullNote.lastElementChild.textContent = t('wo.my.full', { n: WORKOUT_LIMITS.custom });
    if (keep) refocus(keep);
  };

  const focusKey = (root) => {
    const el = document.activeElement;
    return el && root.contains(el) && el.dataset?.act ? { act: el.dataset.act, id: el.dataset.id ?? null } : null;
  };
  const refocus = ({ act, id }) => {
    const sel = id === null || id === undefined ? `[data-act="${act}"]`
      : `[data-act="${act}"][data-id="${CSS.escape(id)}"]`;
    const el = (st.open ? listView.closest('.sheet') : null)?.querySelector(sel);
    if (el && !el.disabled) el.focus();
  };

  listView.addEventListener('click', (e) => {
    const b = e.target.closest?.('button[data-act]');
    if (!b || b.disabled) return;
    const w = mine().find((x) => x.id === b.dataset.id);
    if (!w) return;
    if (b.dataset.act === 'ride') ride(w);
    else if (b.dataset.act === 'edit') edit(w);
    else if (b.dataset.act === 'duplicate') duplicate(w);
    else if (b.dataset.act === 'delete') remove(w);
  });
  newBtn.addEventListener('click', () => {
    if (D.isFull(mine())) return;
    startDraft(D.blankDraft(), true);
    showEditor(nameInput);
  });
  libBtn.addEventListener('click', () => {
    if (D.isFull(mine())) return;
    showLibrary();
  });

  const ride = (w) => {
    const goal = workoutGoal(w);
    try {
      if (typeof ctx.setGoal === 'function') ctx.setGoal(goal);   // the recorder's next goal and settings.goals.ride
      else save({ goals: { ride: goal } });
    } catch (err) {
      console.error('[workouts] ride', err);
      toast('err.generic', null, { kind: 'error' });
      return;
    }
    st.close?.('ride');
    ctx.router?.go?.('#/ride');
    toast('wo.my.next', { name: w.name });
  };

  const edit = (w) => {
    startDraft(D.draftOf(w, rider()), false);
    showEditor(ed.head.heading);
  };

  const has = (id) => mine().some((x) => x.id === id);   // a save that failed leaves the list as it was

  const duplicate = async (w) => {
    const r = D.duplicateWorkout(mine(), w.id, { now: Date.now(), t });
    if (!r) return;
    await save({ training: { custom: r.list } });
    if (has(r.workout.id) && st.view === 'list') renderList({ act: 'edit', id: r.workout.id });
  };

  const remove = async (w) => {
    const ok = await ask({ title: t('wo.my.deleteConfirm', { name: w.name }), body: usedInText(ctx, 'bike', w.id),
      okText: t('wo.my.deleteOk'), danger: true });
    if (!ok) return;
    const r = D.removeWorkout(mine(), w.id);
    if (!r.removed) return;
    await save({ training: { custom: r.list } });
    if (has(w.id)) return;
    if (st.open && st.view === 'list') {
      const after = mine()[Math.min(r.index, mine().length - 1)];
      renderList(after ? { act: 'edit', id: after.id } : { act: 'new' });
    }
    toast('wo.my.deleted', null, { action: { label: t('common.undo'), onClick: () => undoRemove(r) } });
  };
  const undoRemove = async (r) => {
    const back = D.restoreWorkout(mine(), r.removed, r.index);
    if (!back) {
      toast('wo.my.full', { n: WORKOUT_LIMITS.custom }, { kind: 'warn' });
      return;
    }
    await save({ training: { custom: back } });
    if (has(r.removed.id) && st.open && st.view === 'list') renderList({ act: 'edit', id: r.removed.id });
  };

  // ---- the library view ----
  const lib = viewHead(t('common.back'), t('wo.my.fromLibrary'), () => showList({ act: 'library' }));
  const libLead = h('p', { class: 'sheet__lead' });
  const libList = h('div', { class: 'list wo-libs' });
  libView.append(lib.el, libLead, libList);
  const showLibrary = () => {
    libLead.textContent = t('wo.my.lib.lead', { level: D.knobLevel(rider().base, knob()) ?? '' });
    libList.replaceChildren(...LIBRARY_IDS.map((id) => {
      const w = libraryWorkout(id, t);
      const row = h('button', { class: 'list-row', type: 'button', dataset: { act: 'copy', id } },
        h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, w.name),
          h('span', { class: 'list-row__sub' }, w.note)),
        h('span', { class: 'list-row__value' }, durationText(workoutSec(w))), icon('chevron-right', 'list-row__chev'));
      row.addEventListener('click', () => {
        const d = D.libraryCopy(id, t, { ...rider(), taken: mine().map((x) => x.name) });
        if (!d || D.isFull(mine())) return;
        startDraft(d, true);
        showEditor(ed.head.heading);
      });
      return row;
    }));
    show('library');
    lib.heading.focus();
  };

  // ---- the editor view ----
  const nameId = uid('name');
  const nameHint = h('p', { class: 'field__hint', id: `${nameId}-hint` },
    t('wo.my.nameHint', { n: WORKOUT_LIMITS.name }));
  const nameErr = errorLine();
  const nameInput = h('input', { class: 'input', id: nameId, type: 'text', maxlength: String(WORKOUT_LIMITS.name),
    autocomplete: 'off', enterkeyhint: 'done', 'aria-describedby': `${nameHint.id} ${nameErr.el.id}` });
  const noteId = uid('note');
  const noteInput = h('textarea', { class: 'input wo-ed__note', id: noteId, maxlength: String(WORKOUT_LIMITS.note),
    rows: '2' });
  // 2.14.2: the workout's own laps (none: the rider's setting) — a row that opens the laps sheet
  const lapsId = uid('laps');
  const lapsText = h('span');
  const lapsTag = h('span', { class: 'tag today__lap-own' }, t('lapRule.yours'));
  const lapsBtn = h('button', { class: 'today__lap', type: 'button', id: lapsId, 'aria-haspopup': 'dialog',
    dataset: { act: 'laps' } }, icon('flag'), lapsText, lapsTag);
  const renderLaps = () => {
    const own = st.draft?.lap ?? null;
    lapsText.textContent = lapRuleText(own ?? settingLapRule(ctx.settings), units());
    lapsTag.hidden = !!own;
  };
  lapsBtn.addEventListener('click', () => {
    if (!st.draft) return;
    const setting = settingLapRule(ctx.settings);
    openLapRuleSheet(ctx, { rule: st.draft.lap ?? setting, setting, units: units(), workout: true, onPick: (r) => {
      if (!st.draft) return;
      if (r && !sameLapRule(r, setting)) st.draft.lap = r;
      else delete st.draft.lap;
      renderLaps();
    } });
  });
  const stepsTitleId = uid('steps');
  const stepsList = h('div', { class: 'list wo-steps', role: 'list', 'aria-labelledby': stepsTitleId });
  const noSteps = h('p', { class: 'field__hint' }, t('wo.my.noSteps'));
  const stepsErr = errorLine();
  const addBtn = h('button', { class: 'btn btn--ghost', type: 'button', dataset: { act: 'add' } }, icon('plus'),
    t('wo.my.addStep'));
  const repeatBtn = h('button', { class: 'btn btn--ghost', type: 'button', dataset: { act: 'repeat' } },
    icon('refresh'), t('wo.my.repeat'));
  const ed = { head: viewHead(t('common.back'), '', () => leaveEditor()) };
  edView.append(ed.head.el,
    h('div', { class: 'field' }, h('label', { class: 'field__label', for: nameId }, t('wo.my.name')), nameInput, nameHint,
      nameErr.el),
    h('div', { class: 'field' }, h('label', { class: 'field__label', for: noteId }, t('wo.my.note')), noteInput),
    h('div', { class: 'field' }, h('label', { class: 'field__label', for: lapsId }, t('lapRule.editorLabel')), lapsBtn),
    h('section', { class: 'wo-ed__steps', 'aria-labelledby': stepsTitleId },
      h('h4', { class: 'overline', id: stepsTitleId }, t('wo.my.steps')), noSteps, stepsList, stepsErr.el,
      h('div', { class: 'grid' }, addBtn, repeatBtn)));

  nameInput.addEventListener('input', () => {
    if (!st.draft) return;
    st.draft.name = nameInput.value;
    if (D.cleanName(nameInput.value)) showNameError(null);
  });
  nameInput.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    nameInput.blur();
  });
  noteInput.addEventListener('input', () => { if (st.draft) st.draft.note = noteInput.value; });
  const showNameError = (key) => {
    nameErr.show(key);
    nameInput.setAttribute('aria-invalid', String(!!key));
  };

  const startDraft = (draft, isNew) => {
    st.draft = { ...draft, steps: draft.steps.map((s) => ({ ...s, cadence: s.cadence ? [...s.cadence] : null })) };
    st.start = { ...draft, steps: draft.steps.map((s) => ({ ...s, cadence: s.cadence ? [...s.cadence] : null })) };
    st.isNew = isNew;
    st.token += 1;
  };

  const stepRow = (s, i, n) => h('div', { class: 'list-row list-row--static wo-step', role: 'listitem' },
    h('button', { class: 'wo-step__main', type: 'button', 'aria-haspopup': 'dialog', 'aria-label': stepAriaText(s, i + 1),
      dataset: { act: 'step', id: String(i) } },
    h('span', { class: 'wo-step__n', 'aria-hidden': 'true' }, String(i + 1)),
    h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, kindText(s.kind)),
      h('span', { class: 'list-row__sub' }, stepLineText(s)))),
    h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('wo.my.up', { n: i + 1 }),
      'aria-disabled': String(i === 0), dataset: { act: 'up', id: String(i) } }, icon('arrow-up')),
    h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('wo.my.down', { n: i + 1 }),
      'aria-disabled': String(i === n - 1), dataset: { act: 'down', id: String(i) } }, icon('arrow-down')));

  /** Rebuild the step rows and the total; focus goes to `focus` ({ act, id }) when given. */
  const renderSteps = (focus = null) => {
    const steps = st.draft?.steps ?? [];
    stepsList.replaceChildren(...steps.map((s, i) => stepRow(s, i, steps.length)));
    stepsList.hidden = !steps.length;
    noSteps.hidden = steps.length > 0;
    addBtn.disabled = steps.length >= WORKOUT_LIMITS.steps;
    repeatBtn.disabled = !steps.length;
    totalEl.textContent = totalText(steps);
    if (steps.length) stepsErr.show(null);
    if (focus) {
      const idSel = focus.id === undefined ? '' : `[data-id="${focus.id}"]`;
      const el = edView.querySelector(`[data-act="${focus.act}"]${idSel}`);
      el?.focus();
      el?.scrollIntoView?.({ block: 'nearest' });
    }
  };

  stepsList.addEventListener('click', (e) => {
    const b = e.target.closest?.('button[data-act]');
    if (!b || !st.draft || b.getAttribute('aria-disabled') === 'true') return;
    const i = Number(b.dataset.id);
    if (b.dataset.act === 'step') openStep(i);
    else move(i, b.dataset.act === 'up' ? -1 : 1);
  });
  addBtn.addEventListener('click', () => {
    if (!st.draft || addBtn.disabled) return;
    st.draft.steps = D.addStep(st.draft.steps, D.newStep(rider()));
    renderSteps({ act: 'step', id: String(st.draft.steps.length - 1) });
  });
  repeatBtn.addEventListener('click', () => { if (st.draft?.steps.length) openRepeat(); });
  saveBtn.addEventListener('click', () => doSave());

  const move = (i, dir) => {
    const r = D.moveStep(st.draft.steps, i, dir);
    if (r.index === i) return;
    st.draft.steps = r.steps;
    const act = dir < 0 ? 'up' : 'down';
    const atEnd = dir < 0 ? r.index === 0 : r.index === r.steps.length - 1;
    renderSteps({ act: atEnd ? (dir < 0 ? 'down' : 'up') : act, id: String(r.index) });
    announce(t('wo.my.sr.moved', { from: i + 1, to: r.index + 1 }));
  };

  const showEditor = (focusEl) => {
    const d = st.draft;
    ed.head.heading.textContent = t(st.isNew ? 'wo.my.new' : 'wo.my.edit');
    nameInput.value = d.name;
    noteInput.value = d.note;
    renderLaps();
    showNameError(null);
    stepsErr.show(null);
    renderSteps();
    show('editor');
    focusEl?.focus();
  };

  const doSave = async () => {
    if (!st.draft || st.saving) return;
    st.saving = true;
    try {
      await saveDraft();
    } finally {
      st.saving = false;
    }
  };
  const saveDraft = async () => {
    const items = mine();
    const errs = D.saveErrors(st.draft, { isNew: st.isNew, count: items.length });
    showNameError(errs.name);
    const stepsKey = errs.steps ?? errs.full;
    stepsErr.show(stepsKey, errorParams(stepsKey));
    if (!errs.ok) {
      (errs.name ? nameInput : addBtn).focus();
      return;
    }
    const w = D.toWorkout(st.draft, { id: D.idFor(st.draft, items, Date.now()), levels: knob() });
    if (!w) {
      toast('err.generic', null, { kind: 'error' });
      return;
    }
    const token = st.token;
    await save({ training: { custom: D.putWorkout(items, w) } });
    if (!has(w.id)) return;   // not saved (the Settings view said why)
    // the next ride's goal is this workout: it takes the new version (Settings is never open during a ride)
    const goal = S().goals?.ride;
    if (goal?.type === 'workout' && goal.workout?.id === w.id && !ACTIVE.has(ctx.recorder?.state)) {
      try { ctx.setGoal?.(workoutGoal(w)); } catch (err) { console.error('[workouts] goal', err); }
    }
    // the list with the workout in it says it visually; a toast would cover the sheet's footer, so only #sr-live
    announce(t('wo.my.saved'));
    if (token !== st.token || !st.open) return;
    guard.drop();
    st.draft = null;
    st.start = null;
    if (typeof onSaved === 'function') {   // 2.18.0: a session part's editor hands the workout over and closes
      try { onSaved(w); } catch (err) { console.warn('[workouts] session part', err); }
      closeAll();
      return;
    }
    showList({ act: 'edit', id: w.id });
  };

  /** The editor's Back: asks first when there are unsaved changes. */
  const leaveEditor = async () => {
    if (st.draft && D.isDirty(st.draft, st.start)) {
      const token = st.token;
      const discard = await askLeave();
      if (!discard || token !== st.token || !st.open) return;
    }
    guard.drop();
    const id = st.draft?.id;
    st.draft = null;
    st.start = null;
    if (typeof onSaved === 'function') {   // 2.18.0: a session part's editor: Back is back to the session
      closeAll();
      return;
    }
    showList(id ? { act: 'edit', id } : { act: 'new' });
  };

  /** A question of this sheet (ctx.ui.confirm); st.asking holds its title while it is open. */
  const ask = (opts) => {
    st.asking = opts.title;
    return Promise.resolve(ctx.ui.confirm(opts)).finally(() => { if (st.asking === opts.title) st.asking = null; });
  };
  const askLeave = () => ask({ title: t('wo.my.leave.title'), body: t('wo.my.leave.body'),
    okText: t('wo.my.leave.discard'), cancelText: t('wo.my.leave.keep'), danger: true });
  /** A question still open when the app closes everything (a ride starting): it goes too, as Cancel — the leave
   * question keeps the draft, the delete question keeps the workout. */
  const dropQuestion = () => {
    const top = [...document.querySelectorAll('#overlay-root > .sheet, #overlay-root > .dialog')]
      .filter((el) => !el.classList.contains('is-closing')).pop();
    if (top?.matches('.dialog') && top.querySelector('.dialog__title')?.textContent === st.asking) closeTopOverlay();
  };

  // ---- the step sheet (above the base sheet) ----
  const openStep = (index) => {
    const step = st.draft?.steps[index];
    if (!step || st.child) return;
    const levels = knob();
    const token = st.token;
    let lastLevel = D.knobLevel(step.level ?? rider().base, levels) ?? Math.round(levels / 2);
    let lastCad = step.cadence ? [...step.cadence] : [...D.EDITOR.step.cadence];
    const update = (patch) => {
      if (token !== st.token || !st.draft) return;
      st.draft.steps = D.setStep(st.draft.steps, index, patch);
      renderSteps();
    };
    const kindId = uid('kind');
    const durId = uid('dur');
    const lowId = uid('low');
    const highId = uid('high');
    const kind = segmented({ labelledBy: kindId, cls: 'wo-kind', value: step.kind,
      options: STEP_KINDS.map((k) => ({ value: k, label: kindText(k) })), onPick: (k) => update({ kind: k }) });
    const durErr = errorLine();
    const dur = stepper({ labelledBy: durId, value: step.sec, next: D.durationStep, format: (s) => fmtDuration(s),
      inputmode: 'text', parse: (text) => {
        const r = D.parseDuration(text);
        return { value: r.sec, message: r.message };
      }, onChange: (sec) => update({ sec }), onMessage: (key) => durErr.show(key) });
    const lvlErr = errorLine();
    const lvl = stepper({ label: t('label.level'), value: lastLevel, unit: `/${levels}`,
      next: (v, d) => D.levelStep(v, d, levels), parse: (text) => parseWhole(text, 1, levels),
      onChange: (v) => {
        lastLevel = v;
        update({ level: v });
      }, onMessage: (key) => lvlErr.show(key) });
    const lvlSwitch = switchRow({ title: t('wo.my.step.level'), checked: step.level !== null,
      sub: (on) => t(on ? 'wo.my.step.levelOn' : 'wo.my.step.levelFree'),
      onToggle: (on) => {
        lvl.setDisabled(!on);
        update({ level: on ? lastLevel : null });
      } });
    lvl.setDisabled(step.level === null);
    const cadErr = errorLine();
    const setCad = (cad) => {
      lastCad = cad;
      low.set(cad[0]);
      high.set(cad[1]);
      update({ cadence: [...cad] });
    };
    const cadParse = (end) => (text) => {
      const r = D.typedCadence(lastCad, end, text);
      return { value: r.cadence[end === 'low' ? 0 : 1], message: r.message };
    };
    const low = stepper({ labelledBy: lowId, value: lastCad[0], unit: t('unit.rpm'),
      next: (v, d) => D.cadenceStep([v, lastCad[1]], 'low', d)[0], parse: cadParse('low'),
      onChange: (v) => setCad([v, Math.max(v, lastCad[1])]), onMessage: (key) => cadErr.show(key) });
    const high = stepper({ labelledBy: highId, value: lastCad[1], unit: t('unit.rpm'),
      next: (v, d) => D.cadenceStep([lastCad[0], v], 'high', d)[1], parse: cadParse('high'),
      onChange: (v) => setCad([Math.min(v, lastCad[0]), v]), onMessage: (key) => cadErr.show(key) });
    const cadSwitch = switchRow({ title: t('wo.my.step.cadence'), checked: step.cadence !== null,
      sub: (on) => t(on ? 'wo.my.step.cadenceOn' : 'wo.my.step.cadenceFree'),
      onToggle: (on) => {
        low.setDisabled(!on);
        high.setDisabled(!on);
        update({ cadence: on ? [...lastCad] : null });
      } });
    low.setDisabled(step.cadence === null);
    high.setDisabled(step.cadence === null);
    const dupBtn = h('button', { class: 'btn btn--ghost', type: 'button' }, icon('copy'), t('wo.my.step.duplicate'));
    const delBtn = h('button', { class: 'btn btn--ghost btn--danger', type: 'button' }, icon('trash'),
      t('wo.my.step.delete'));
    dupBtn.disabled = st.draft.steps.length >= WORKOUT_LIMITS.steps;
    const done = h('button', { class: 'btn btn--primary btn--xl', type: 'button' }, t('common.done'));
    const controls = [dur, lvl, low, high];
    let after = null;   // focus after closing: { act, id }
    const content = h('div', { class: 'wo-form' },
      h('div', { class: 'field' }, h('span', { class: 'field__label', id: kindId }, t('wo.my.step.kind')), kind.el),
      h('div', { class: 'field' }, h('span', { class: 'field__label', id: durId }, t('wo.my.step.duration')), dur.el,
        durErr.el),
      h('div', { class: 'field' }, lvlSwitch.el, lvl.el, lvlErr.el),
      h('div', { class: 'field' }, cadSwitch.el,
        h('span', { class: 'field__label', id: lowId }, t('wo.my.step.low')), low.el,
        h('span', { class: 'field__label', id: highId }, t('wo.my.step.high')), high.el, cadErr.el),
      h('div', { class: 'grid' }, dupBtn, delBtn));
    const closeStep = (focus) => {
      after = focus;
      st.child?.('close');
    };
    done.addEventListener('click', () => closeStep({ act: 'step', id: String(index) }));
    // a value still being typed belongs to this step: apply it before the steps move (a click without a blur first —
    // TalkBack, a keyboard — would else apply it on close, by place, to the step after a deleted one)
    const commitTyping = () => { for (const c of controls) c.commit(); };
    dupBtn.addEventListener('click', () => {
      if (token !== st.token || !st.draft) return;
      commitTyping();
      const r = D.duplicateStep(st.draft.steps, index);
      if (r.index === null) return;
      st.draft.steps = r.steps;
      closeStep({ act: 'step', id: String(r.index) });
    });
    delBtn.addEventListener('click', () => {
      if (token !== st.token || !st.draft) return;
      commitTyping();
      const r = D.deleteStep(st.draft.steps, index);
      if (!r.removed) return;
      st.draft.steps = r.steps;
      const n = r.steps.length;
      closeStep(n ? { act: 'step', id: String(Math.min(index, n - 1)) } : { act: 'add' });
      toast('wo.my.step.deleted', null, { action: { label: t('common.undo'), onClick: () => {
        if (token !== st.token || !st.draft) return;
        // the toast stays usable over a step or repeat sheet opened since, which edit steps by their place: close it
        // first (its changes apply where it pointed) so that putting the step back cannot shift its target
        st.child?.('close');
        const back = D.restoreStep(st.draft.steps, r.removed, r.index);
        if (!back) return;
        st.draft.steps = back;
        if (st.open && st.view === 'editor') {
          renderSteps({ act: 'step', id: String(Math.min(r.index, back.length - 1)) });
        }
      } } });
    });
    st.child = ctx.ui.sheet(content, {
      title: t('wo.my.step.title', { n: index + 1 }), cls: 'sheet--wostep', actions: done,
      initialFocus: content.querySelector('.seg__btn[aria-pressed="true"]') ?? undefined,
      onClose: () => {
        for (const c of controls) c.commit();
        for (const c of controls) c.destroy();
        st.child = null;
        if (!st.alive || !st.open) return;
        renderSteps(after ?? { act: 'step', id: String(Math.min(index, (st.draft?.steps.length ?? 1) - 1)) });
      },
    });
  };

  // ---- the repeat sheet (above the base sheet) ----
  const openRepeat = () => {
    const steps = st.draft?.steps ?? [];
    if (!steps.length || st.child) return;
    const n = steps.length;
    const token = st.token;
    const pick = { from: Math.max(0, n - 2), to: n - 1, times: D.EDITOR.repeat.min };
    const ids = { from: uid('from'), to: uid('to'), times: uid('times') };
    const runEl = h('p', { class: 'field__hint' });
    const result = h('p', { class: 'dq' }, icon('info'), h('span', null, ''));
    const err = errorLine();
    const ok = h('button', { class: 'btn btn--primary btn--xl', type: 'button' }, icon('refresh'),
      t('wo.my.repeat.ok'));
    const sync = () => {
      const r = D.repeatSteps(st.draft?.steps ?? [], pick);
      const run = (st.draft?.steps ?? []).slice(r.from, r.to + 1);
      runEl.textContent = t('wo.my.repeat.run', { n: run.length, time: fmtDuration(workoutSec({ steps: run })) });
      result.lastElementChild.textContent = t('wo.my.repeat.result', { n: r.count, time: fmtDuration(r.sec) });
      result.hidden = !!r.error;
      err.show(r.error, errorParams(r.error));
      ok.disabled = !!r.error;
    };
    const place = (v, d) => Math.min(n, Math.max(1, v + d));
    const from = stepper({ labelledBy: ids.from, value: pick.from + 1, next: place,
      parse: (text) => parseWhole(text, 1, n),
      onChange: (v) => {
        pick.from = v - 1;
        if (pick.to < pick.from) {
          pick.to = pick.from;
          to.set(v);
        }
        sync();
      } });
    const to = stepper({ labelledBy: ids.to, value: pick.to + 1, next: place, parse: (text) => parseWhole(text, 1, n),
      onChange: (v) => {
        pick.to = v - 1;
        if (pick.from > pick.to) {
          pick.from = pick.to;
          from.set(v);
        }
        sync();
      } });
    const { min, max } = D.EDITOR.repeat;
    const times = stepper({ labelledBy: ids.times, value: pick.times,
      next: (v, d) => Math.min(max, Math.max(min, v + d)),
      parse: (text) => parseWhole(text, min, max), onChange: (v) => {
        pick.times = v;
        sync();
      } });
    const controls = [from, to, times];
    let after = null;
    ok.addEventListener('click', () => {
      if (token !== st.token || !st.draft) return;
      for (const c of controls) c.commit();   // a number still being typed counts (a click without a blur first)
      const r = D.repeatSteps(st.draft.steps, pick);
      if (r.error) return;
      st.draft.steps = r.steps;
      after = { act: 'step', id: String(r.to + 1) };
      st.child?.('close');
      announce(t('wo.my.repeat.done', { n: r.added }));   // the new rows show it; a toast would cover Save
    });
    const field = (id, key, ctl) => h('div', { class: 'field' },
      h('span', { class: 'field__label', id }, t(key)), ctl.el);
    sync();
    st.child = ctx.ui.sheet([
      h('p', { class: 'sheet__lead' }, t('wo.my.repeat.lead')),
      h('div', { class: 'wo-form' }, field(ids.from, 'wo.my.repeat.from', from), field(ids.to, 'wo.my.repeat.to', to),
        runEl, field(ids.times, 'wo.my.repeat.times', times), result, err.el),
    ], {
      title: t('wo.my.repeat'), cls: 'sheet--worepeat', actions: ok,
      onClose: () => {
        for (const c of controls) c.commit();
        for (const c of controls) c.destroy();
        st.child = null;
        if (!st.alive || !st.open) return;
        renderSteps(after ?? { act: 'repeat' });
      },
    });
  };

  // ---- views and the base sheet ----
  const show = (view) => {
    st.view = view;
    listView.hidden = view !== 'list';
    libView.hidden = view !== 'library';
    edView.hidden = view !== 'editor';
    listFoot.hidden = view !== 'list';
    edFoot.hidden = view !== 'editor';
    const footer = edFoot.parentElement;
    if (footer) footer.hidden = view === 'library';
    const body = listView.parentElement;
    if (body) body.scrollTop = 0;
  };
  const showList = (focus) => {
    renderList();
    show('list');
    if (focus) refocus(focus);
  };

  const openBase = (initialFocus) => {
    st.open = true;
    st.close = ctx.ui.sheet([listView, libView, edView], {
      title: t('wt.mine.bike'), cls: 'sheet--workouts', base: true, actions: [listFoot, edFoot], initialFocus,
      onClose: onBaseClose,
    });
    const footer = edFoot.parentElement;
    if (footer) footer.hidden = st.view === 'library';
    const sub = (emitter, type, fn) => {
      if (typeof emitter?.on === 'function') st.offs.push(emitter.on(type, fn));
    };
    sub(ctx.events, 'settings', () => { if (st.open && st.view === 'list') renderList(); });
    // a ride starting closes everything (the route goes to the live ride); an unsaved draft is kept
    sub(ctx.recorder, 'state', () => { if (ACTIVE.has(ctx.recorder?.state)) closeAll(); });
  };

  function onBaseClose(reason) {
    st.open = false;
    for (const off of st.offs.splice(0)) off?.();
    st.scroll = listView.parentElement?.scrollTop ?? 0;
    st.child?.('close');
    const dirty = st.view === 'editor' && st.draft && D.isDirty(st.draft, st.start);
    if (!dirty) {
      guard.end();
      resetState();
      return;
    }
    if (!RIDER_CLOSE.has(reason) || !st.alive) {
      park();
      return;
    }
    const token = st.token;
    askLeave().then((discard) => {
      if (token !== st.token) return;
      if (discard) {
        guard.end(true);
        resetState();
      }
      else if (!st.alive || ACTIVE.has(ctx.recorder?.state)) park();
      else reopen();
    });
  }

  const park = () => {
    guard.end();
    parked = { draft: st.draft, start: st.start, isNew: st.isNew };
    resetState();
  };
  const resetState = () => {
    st.draft = null;
    st.start = null;
    st.view = 'list';
    st.token += 1;
  };
  const reopen = () => {
    const last = st.lastFocus?.isConnected && edView.contains(st.lastFocus) ? st.lastFocus : null;
    const key = last?.dataset?.act ? `[data-act="${last.dataset.act}"][data-id="${last.dataset.id ?? ''}"]` : null;
    // the toast's step Undo stays usable while the question is open and changes the draft behind the closed sheet:
    // rebuild the rows (focus goes back to the same control in the new rows)
    renderSteps();
    const focus = last?.isConnected ? last : (key && edView.querySelector(key)) || ed.head.back;
    openBase(focus);
    const body = listView.parentElement;
    if (body) requestAnimationFrame(() => { body.scrollTop = st.scroll; });
  };

  const closeAll = () => {
    st.alive = false;
    if (st.asking) dropQuestion();
    st.child?.('close');
    if (st.open) st.close?.('close');
  };

  // ---- open ----
  // 4.17.0: what this tab kept comes back too, but not in place of a workout asked for by name
  const resume = parked ?? (given || editId ? null : revivedDraft(keptForm('bike'), rider()));
  parked = null;
  const guard = guardForm(() => {
    if (st.view !== 'editor' || !st.draft) return undefined;
    return D.isDirty(st.draft, st.start) ? { draft: st.draft, start: st.start, isNew: st.isNew } : null;
  }, onSaved ? null : 'bike');
  if (resume?.draft) {
    st.draft = resume.draft;
    st.start = resume.start;
    st.isNew = resume.isNew;
    st.token += 1;
    st.view = 'editor';
    renderList();
    showEditor(null);
    openBase(ed.head.back);
  } else if (startNew && !D.isFull(mine())) {
    // [+] New › Bike workout (2.1): the editor at once, on a new workout; its Back leads to the list
    renderList();
    startDraft(D.blankDraft(), true);
    showEditor(null);
    openBase(nameInput);
  } else if (given && Array.isArray(given.steps)) {
    // 2.18.0: a session's ride or library bike workout: the editor at once, on that new workout
    renderList();
    startDraft({ ...D.blankDraft(), ...given, id: null }, true);
    showEditor(null);
    openBase(nameInput);
  } else if (editId && mine().some((w) => w.id === editId)) {
    // 2.17.0: a session part's "Edit this workout": the editor at once, on that workout; its Back leads to the list
    renderList();
    startDraft(D.draftOf(mine().find((w) => w.id === editId), rider()), false);
    showEditor(null);
    openBase(ed.head.heading);
  } else {
    renderList();
    show('list');
    openBase(undefined);
  }
  return closeAll;
}

/** A typed whole number within min…max (the field's message when it had to be kept in range); unreadable → null. */
function parseWhole(text, min, max) {
  const s = typeof text === 'string' ? text.trim() : '';
  if (!/^\d{1,4}$/.test(s)) return { value: null, message: null };
  const v = Number(s);
  return { value: Math.min(max, Math.max(min, v)), message: v > max ? 'valid.high' : v < min ? 'valid.low' : null };
}

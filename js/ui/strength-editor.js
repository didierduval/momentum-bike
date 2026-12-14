// The strength editor's sheets (2.1 H5; UX_SPEC §5.15, PLAN §4.6): the format chooser ("How should it run?": Circuit ·
// Sets · Intervals · Superset as radio cards, then Continue), a block's ⋯ menu (Change format · Duplicate · Move up ·
// Move down · Delete block), the dose sheet (titled with the exercise: Measure, Sets, Reps or Time, Each side, Weight
// or Band, Rest after each set, "Last time"; Done, and Replace · Duplicate · Remove) and the picker ("Add exercise",
// full height: the catalogue's search, chips and "Only what I have" — equipSheet.noneFits when it hides every match —
// an ⓘ per row opening the exercise sheet, "Your own exercise" last). Each sheet hands its result back through a
// callback; the draft itself lives in js/ui/views/edit.js (js/core/strength-draft.js). Copy: the H5 block of
// js/i18n/en.js (`sed.*`, `picker.*`, `blockmenu.*`); loads through format.fmtLoad; form controls from
// js/ui/controls.js; styles css/editor.css.
// The dose sheet and the picker are base sheets: the exercise sheet (their ⓘ, "How to") and your own exercise's sheet
// open above them. Also exported: the compact value stepper the editor's block rows use (− · value · +; − / + repeat
// while held, a tap on the value types it) and the pure helpers its tests read (words, "Last time", the chips' weights
// and bands — a kind switched off in My equipment offers none — the weight's default pair, the picker's rows).

import { h, icon, announce } from './dom.js';
import { t } from './strings.js';
import { choiceGroup, segControl, switchControl, uid } from './controls.js';
import { pressRepeat } from './sheets.js';
import { fmtDuration, fmtLoad, isNum } from '../core/format.js';
import { BLOCK_FORMATS, STRENGTH_LIMITS, kindOn } from '../core/strength.js';
import { CATALOGUE, EQUIPMENT } from '../core/exercises.js';
import { EDITOR_LIMITS, defaultPair, parseTime, timeStep, weightStep } from '../core/strength-draft.js';
import { stillFigure } from './figure.js';
import { figureOf } from '../figure/move.js';   // 4.4 your own exercise as you filmed it (D67)
import { openExerciseSheet } from './exercise-sheet.js';
import { exerciseWords } from './exercise-words.js';   // 4.6: "legs", "band" (D69)
import { findField, nothingFound } from './find-field.js';
import { openMyExerciseSheet } from './my-exercise-sheet.js';
import {
  AREA_ORDER, catalogueAreas, catalogueKinds, catalogueStyles, dayValue, exerciseFits, exerciseName, exerciseTiles, fitsBasis,
  lastValue,
} from './workouts-model.js';

const L = STRENGTH_LIMITS;
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const list = (v) => (Array.isArray(v) ? v : []);
/** A name or a copy key as text. */
const text = (v) => (typeof v === 'string' ? v : v?.key ? t(v.key, v.params ?? {}) : '');

// ---- pure text helpers (tests/editor-ui.test.mjs) ----------------------------------------------------------------

/**
 * A format's name and its line ("Circuit" · "Every exercise once, round after round, with short rests.").
 * @param {string} format
 * @returns {{ title: string, sub: string }} copy keys
 */
export function formatKeys(format) {
  // 2.10.1: Change format also offers Ladder (Sets whose reps go down set by set)
  if (format === 'ladder') return { title: 'sed.format.ladder.title', sub: 'sed.format.ladder.sub' };
  const f = BLOCK_FORMATS.includes(format) ? format : 'circuit';
  if (f === 'emom' || f === 'amrap') return { title: `fmt.name.${f}`, sub: `fmt.sub.${f}` };   // 2.6.0
  return { title: `sed.format.${f}`, sub: `sed.format.${f}Sub` };
}

/**
 * A band as words, "Red · Medium" (the colour, then the strength; never the colour alone), with its own label when
 * it has one ("Red · Medium · 15–35 lb"); "Medium band" for a level with no colour.
 * @param {{ level: number, colour?: string|null, label?: string }|null} band
 * @param {{ label?: boolean }} [opts]
 * @returns {{ key: string, params: object }|null}
 */
export function bandWords(band, { label = false } = {}) {
  if (!isObj(band) || !isNum(band.level)) return null;
  const level = { key: `band.level.${band.level}` };
  const words = band.colour ? { key: 'wp.band', params: { colour: { key: `band.color.${band.colour}` }, level } }
    : { key: 'wp.bandLevel', params: { level } };
  return label && typeof band.label === 'string' && band.label
    ? { key: 'equipSheet.bandLabel', params: { band: words, label: band.label } } : words;
}

/**
 * The dose sheet's "Last time: 3 × 12 · 8 kg · Tue 24 Nov" from strength-records.lastSets() of one exercise: the sets
 * (one number when they are equal, else each: "12 · 12 · 10 reps"), the first set's load, the day. An exercise done
 * on each side logs each side apart: one set here, as the Sets stepper counts ("3 × 8 each side").
 * @param {object[]|null} sets lastSets()[id]
 * @param {{ units?: string, now?: number }} [opts]
 * @returns {{ key: string, params: object }|null}
 */
export function lastTimeValue(sets, { units = 'metric', now = Date.now() } = {}) {
  const all = list(sets).filter(isObj);
  const sided = all.some((s) => s.side === 'L' || s.side === 'R');
  // each set once: a right side logged right after the left side of the same set is that set (a side done alone, or
  // the same exercise in another block, still counts)
  const done = all.filter((s, i) => !(s.side === 'R' && all[i - 1]?.side === 'L' && all[i - 1].set === s.set
    && all[i - 1].round === s.round));
  if (!done.length) return null;
  const mode = done[0].mode === 'time' ? 'time' : 'reps';
  const values = done.map((s) => (mode === 'time' ? s.sec : s.reps)).filter((v) => isNum(v) && v > 0);
  if (!values.length) return null;
  const same = values.every((v) => v === values[0]);
  const dose = !same ? lastValue({ mode, values })
    : mode === 'time' ? { key: 'exc.dose.time', params: { sets: values.length, time: { sec: values[0] } } }
      : { key: 'exc.dose.reps', params: { sets: values.length, reps: values[0] } };
  const first = done[0];
  const load = isNum(first.kg) && first.kg > 0 ? fmtLoad(first.kg, units, { pair: first.pair === true })
    : bandWords(first.band);
  return { key: 'sed.dose.last', params: { sets: sided ? { key: 'sp.eachSide', params: { amount: dose } } : dose, load,
    day: dayValue(first.at, now) } };
}

/**
 * The weights a load chip row offers for an exercise: the rider's dumbbells for a dumbbell exercise, his kettlebells
 * for a kettlebell one (and the other list when the exercise takes either), lightest first, each once; a kind
 * switched off in My equipment offers none (strength.kindOn).
 * @param {object|null} exercise
 * @param {object|null} equipment kv 'library'.equipment
 * @returns {number[]} kg
 */
export function weightChoices(exercise, equipment) {
  const kinds = [exercise?.equip, ...list(exercise?.equipAlt)];
  const out = [];
  if (kinds.includes('dumbbell') && kindOn(equipment, 'dumbbell')) out.push(...list(equipment?.dumbbells));
  if (kinds.includes('kettlebell') && kindOn(equipment, 'kettlebell')) out.push(...list(equipment?.kettlebells));
  return [...new Set(out.filter((v) => isNum(v) && v > 0))].sort((a, b) => a - b);
}

/**
 * The bands a band chip row offers: the rider's bands (mini-bands for a mini-band exercise), none while that kind is
 * switched off in My equipment.
 * @param {object|null} equipment
 * @param {{ mini?: boolean }} [opts]
 * @returns {object[]}
 */
export function bandChoices(equipment, { mini = false } = {}) {
  if (!kindOn(equipment, mini ? 'miniband' : 'band')) return [];
  return list(mini ? equipment?.minibands : equipment?.bands).filter((b) => isObj(b) && isNum(b.level));
}

/**
 * Whether the dose sheet's weight starts as a pair before one is picked (its chips "2 × 8 kg", Two dumbbells on):
 * strength-draft.defaultPair for the exercise and the dose's Each side, with My equipment's "I have them in pairs".
 * @param {object|null} exercise
 * @param {{ perSide?: boolean|null }|null} item the dose as it is
 * @param {object|null} equipment
 * @returns {boolean}
 */
export function pairDefault(exercise, item, equipment) {
  return defaultPair(exercise, { perSide: typeof item?.perSide === 'boolean' ? item.perSide : null,
    pairs: equipment?.pairs !== false });
}

/**
 * Which load an exercise takes in the dose sheet: 'weight' (dumbbells, kettlebell), 'band' or 'miniband', else null.
 * @param {object|null} exercise
 * @returns {'weight'|'band'|'miniband'|null}
 */
export function loadKind(exercise) {
  if (exercise?.equip === 'miniband') return 'miniband';
  if (exercise?.load === 'band' || exercise?.equip === 'band') return 'band';
  if (exercise?.load === 'weight' || ['dumbbell', 'kettlebell'].includes(exercise?.equip)) return 'weight';
  return null;
}

// ---- the compact value stepper (block rows, the dose sheet) --------------------------------------------------------

/**
 * A `.num-stepper` (− · value · +) whose steps come from `next(value, dir)` and whose text from `format(value)`;
 * − / + repeat 4 / s after 500 ms (sheets.pressRepeat) and a tap on the value turns it into an `.input`
 * (`parse(text)` → { value, message }: the field's valid.high / valid.low line through onMessage).
 * @param {{ label?: string, labelledBy?: string, value: number|null, next: (v: number|null, dir: number) => number,
 *   format?: (v: number|null) => string, parse?: (text: string) => { value: number|null, message: string|null },
 *   inputmode?: string, compact?: boolean, onChange?: (v: number) => void, onMessage?: (key: string|null) => void }} o
 * @returns {{ el: HTMLElement, readonly value: number|null, set: (v: number|null) => void, commit: () => void,
 *   destroy: () => void }}
 */
export function valueStepper({ label = '', labelledBy = null, value, next, format = (v) => String(v ?? ''), parse = null,
  inputmode = 'numeric', compact = false, onChange, onMessage }) {
  let v = value;
  let input = null;
  const num = document.createTextNode('');
  const valueBtn = h('button', { class: 'num-stepper__value', type: 'button', 'aria-live': 'polite',
    'aria-labelledby': labelledBy || null, 'aria-label': labelledBy ? null : label || null }, num);
  const less = h('button', { class: 'num-stepper__btn', type: 'button', 'aria-label': t('stepper.less') }, icon('minus'));
  const more = h('button', { class: 'num-stepper__btn', type: 'button', 'aria-label': t('stepper.more') }, icon('plus'));
  const el = h('div', { class: ['num-stepper', compact && 'num-stepper--sm'], role: 'group',
    'aria-labelledby': labelledBy || null, 'aria-label': labelledBy ? null : label || null }, less, valueBtn, more);
  const render = () => {
    const s = format(v);
    if (num.data !== s) num.data = s;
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
    if (input || !parse) return;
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
    commit: () => finishTyping(true),
    destroy() {
      finishTyping(false);
      for (const off of offs) off();
    },
  };
}

/** A whole-number stepper's next value within its limits. */
const intNext = ({ min, max }) => (v, dir) => Math.min(max, Math.max(min, (isNum(v) ? Math.round(v) : min) + (dir > 0 ? 1 : -1)));

/** A typed whole number within min…max (the field's message when it had to be kept in range); unreadable → null. */
const intParse = ({ min, max }) => (s) => {
  const raw = typeof s === 'string' ? s.trim() : '';
  if (!/^\d{1,4}$/.test(raw)) return { value: null, message: null };
  const n = Number(raw);
  return { value: Math.min(max, Math.max(min, n)), message: n > max ? 'valid.high' : n < min ? 'valid.low' : null };
};

/**
 * A whole-number stepper (rounds, sets, reps).
 * @param {{ label?: string, labelledBy?: string, value: number, limits: { min: number, max: number },
 *   compact?: boolean, onChange?: (v: number) => void, onMessage?: (key: string|null) => void }} o
 */
export function countStepper({ limits, ...o }) {
  return valueStepper({ ...o, next: intNext(limits), parse: intParse(limits), format: (v) => String(v ?? '') });
}

/**
 * A time stepper (m:ss): 5 s steps below 1:00, 15 s to 5:00, 30 s above (strength-draft.timeStep); typed "1:30" or
 * seconds.
 * @param {{ label?: string, labelledBy?: string, value: number, limits: { min: number, max: number },
 *   compact?: boolean, onChange?: (v: number) => void, onMessage?: (key: string|null) => void }} o
 */
export function timeStepper({ limits, ...o }) {
  return valueStepper({ ...o, inputmode: 'text', format: (v) => fmtDuration(v),
    next: (v, dir) => timeStep(v, dir, limits),
    parse: (s) => {
      const r = parseTime(s, limits);
      return { value: r.sec, message: r.message };
    } });
}

/** A `.field` with its label (an id for the control's aria-labelledby); add() puts the control in. */
function field(labelKey) {
  const id = uid('sed');
  const wrap = h('div', { class: 'field sed-field' }, h('span', { class: 'field__label', id }, t(labelKey)));
  return { id, wrap, add(el) { wrap.append(el); return wrap; } };
}

// ---- "How should it run?" -----------------------------------------------------------------------------------------

/**
 * The four formats as radio cards (`.choice`): Circuit · Sets · Intervals · Superset, each with its line.
 * @param {{ value?: string, labelledBy?: string, onPick?: (format: string) => void }} [opts]
 * @returns {{ el: HTMLElement, readonly value: string }}
 */
export function formatChoices({ value = 'circuit', labelledBy = null, onPick, ladder = false } = {}) {
  const g = choiceGroup({ labelledBy, label: labelledBy ? null : t('sed.howRun'), value,
    options: [...BLOCK_FORMATS, ...(ladder ? ['ladder'] : [])]
      .map((f) => ({ value: f, title: t(formatKeys(f).title), sub: t(formatKeys(f).sub) })),
    onPick: (v) => onPick?.(v) });
  g.el.classList.add('sed-formats');
  return { el: g.el, get value() { return g.value; } };
}

/**
 * "How should it run?" — the format of a new workout (or Change format of a block).
 * @param {object} ctx app context
 * @param {{ value?: 'circuit'|'sets'|'intervals'|'superset', onChoose?: (format: string) => void,
 *   action?: 'continue'|'done', title?: string }} [opts] value: the card checked first; action: the primary's label
 *   (Continue for a new block, Done for Change format)
 * @returns {() => void} close
 */
export function openFormatChooser(ctx, { value = 'circuit', onChoose, action = 'continue', title = null, ladder = false } = {}) {
  const lead = h('p', { class: 'sheet__lead', id: uid('sed-how') }, t('sed.howRunLead'));
  const choices = formatChoices({ value, labelledBy: lead.id, ladder });
  const ok = h('button', { class: 'btn btn--primary btn--xl', type: 'button', dataset: { fk: 'format-ok' } },
    t(action === 'done' ? 'common.done' : 'sed.continue'));
  let close = () => {};
  ok.addEventListener('click', () => {
    const f = choices.value;
    close('done');
    try { onChoose?.(f); } catch (err) { console.error('[editor] format', err); }
  });
  close = (ctx.ui?.sheet ?? ctx.dom.sheet)([lead, choices.el], { title: title ?? t('sed.howRun'), cls: 'sheet--sed-format',
    actions: ok, initialFocus: choices.el.querySelector('[aria-checked="true"]') ?? undefined });
  return close;
}

// ---- a block's ⋯ menu ----------------------------------------------------------------------------------------------

/**
 * A block's ⋯ menu.
 * @param {object} ctx
 * @param {{ index: number, count: number, kind?: 'warmup'|'main'|'cooldown',
 *   onAction?: (action: 'format'|'duplicate'|'up'|'down'|'delete') => void, title?: string,
 *   canDuplicate?: boolean, canDelete?: boolean }} opts index / count: its place among the main blocks (Move up /
 *   Move down show where they can move); canDuplicate: room for one more main block and its exercises; canDelete:
 *   not the only main block
 * @returns {() => void} close
 */
export function openBlockMenu(ctx, { index, count, kind = 'main', onAction, title = '', canDuplicate = true,
  canDelete = true } = {}) {
  const main = kind === 'main';
  let close = () => {};
  const row = (action, iconName, label, { danger = false } = {}) => h('button', {
    class: ['list-row', danger && 'list-row--danger'], type: 'button', dataset: { fk: `block-${action}` },
    onClick: () => {
      close('done');
      try { onAction?.(action); } catch (err) { console.error('[editor] block menu', err); }
    } }, icon(iconName, 'list-row__ic'), h('span', { class: 'list-row__main' },
    h('span', { class: 'list-row__title' }, t(label))));
  const rows = [
    row('format', 'workout', 'blockmenu.format'),
    main && canDuplicate && row('duplicate', 'copy', 'blockmenu.duplicate'),
    main && index > 0 && row('up', 'arrow-up', 'blockmenu.up'),
    main && index < count - 1 && row('down', 'arrow-down', 'blockmenu.down'),
    canDelete && row('delete', 'trash', 'blockmenu.delete', { danger: true }),
  ].filter(Boolean);
  close = (ctx.ui?.sheet ?? ctx.dom.sheet)(h('div', { class: 'list' }, rows), { title, cls: 'sheet--sed-menu' });
  return close;
}

// ---- the dose sheet ----------------------------------------------------------------------------------------------

/**
 * The dose sheet of one exercise in a block; every change applies at once (onChange(patch) → the view's setItem,
 * then the sheet reads the item back through getItem()).
 * @param {object} ctx
 * @param {{ item: import('../core/strength.js').StrengthItem, format: string, prev?: object[]|null,
 *   onChange?: (patch: object) => void, onAction?: (action: 'replace'|'duplicate'|'remove') => void,
 *   getItem?: () => object|null, exercise?: object|null, name?: string, rounds?: number,
 *   equipment?: object|null, units?: string, weightStepKg?: number, canDuplicate?: boolean,
 *   onClose?: (reason: string) => void }} opts
 *   format: its block's (a circuit says "Set by the rounds: 3"); prev: "Last time" (strength-records.lastSets()[id])
 * @returns {() => void} close
 */
export function openDoseSheet(ctx, { item, format, prev = null, onChange, onAction, getItem = null, exercise = null,
  name = '', rounds = 1, equipment = null, units = 'metric', weightStepKg = 1, canDuplicate = true, onClose = null } = {}) {
  const cur = () => (typeof getItem === 'function' ? getItem() : null) ?? item;
  // the load section is drawn again only for a change of measure, side or load from its chips: the weight stepper's
  // own steps leave it in place (a held + keeps repeating) and only press the chips again
  const change = (patch, { redrawLoad = 'load' in patch || 'mode' in patch || 'perSide' in patch } = {}) => {
    try { onChange?.(patch); } catch (err) { console.error('[editor] dose', err); }
    sync({ redrawLoad });
  };
  const sets = format === 'sets';
  const intervals = format === 'intervals';
  const kind = loadKind(exercise);
  const msg = h('p', { class: 'field__error', hidden: true }, icon('warning'), h('span', null, ''));
  const onMessage = (key) => {
    msg.hidden = !key;
    msg.lastElementChild.textContent = key ? t(key) : '';
  };
  const controls = [];
  const parts = [];

  // the picture and "How to"
  const figId = figureOf(exercise);
  const fig = figId ? stillFigure(figId, { pose: 'clear' }) : null;
  const howTo = h('button', { class: 'btn btn--text sed-dose__how', type: 'button', dataset: { fk: 'dose-how' } },
    icon('info'), t('sed.dose.howTo'));
  howTo.addEventListener('click', () => {
    if (exercise?.id) openExerciseSheet(ctx, exercise.id, { context: 'editor' });
  });
  parts.push(h('div', { class: 'sed-dose__head' },
    h('span', { class: ['sed-thumb', !fig && 'sed-thumb--icon'], 'aria-hidden': 'true' }, fig ?? icon('dumbbell')), howTo));

  // Measure (not in Intervals: the block's Work times every exercise)
  let measure = null;
  if (!intervals) {
    const f = field('sed.dose.measure');
    measure = segControl({ labelledBy: f.id, value: cur().mode, options: [
      { value: 'reps', label: t('sed.dose.reps') }, { value: 'time', label: t('sed.dose.time') }],
    onPick: (mode) => change({ mode }) });
    measure.el.classList.add('sed-measure');
    parts.push(f.add(measure.el));
  } else {
    parts.push(h('p', { class: 'dq' }, icon('clock'), h('span', null, t('sed.dose.byBlock'))));
  }

  // Sets (Sets blocks) or "Set by the rounds: 3"
  if (sets) {
    const f = field('sed.dose.sets');
    const s = countStepper({ labelledBy: f.id, value: cur().sets, limits: L.sets, onChange: (v) => change({ sets: v }),
      onMessage });
    controls.push(s);
    parts.push(f.add(s.el));
  } else {
    parts.push(h('p', { class: 'dq sed-dose__rounds' }, icon('refresh'),
      h('span', null, t('sed.dose.setsByRounds', { rounds }))));
  }

  // Reps or Time
  const repsField = field('sed.dose.reps');
  const perSideHint = h('p', { class: 'field__hint' }, t('sed.dose.perSide'));
  const reps = countStepper({ labelledBy: repsField.id, value: cur().reps ?? 10, limits: L.reps,
    onChange: (v) => change({ reps: v }), onMessage });
  repsField.add(reps.el);
  repsField.wrap.append(perSideHint);
  const timeField = field('sed.dose.time');
  const time = timeStepper({ labelledBy: timeField.id, value: cur().sec ?? EDITOR_LIMITS.defaultWorkSec, limits: L.sec,
    onChange: (v) => change({ sec: v }), onMessage });
  timeField.add(time.el);
  controls.push(reps, time);
  if (!intervals) parts.push(repsField.wrap, timeField.wrap);

  // Each side
  const sideRow = switchRowEl('sed.dose.eachSide', 'sed.dose.eachSideSub', cur().perSide === true,
    (on) => change({ perSide: on }));
  parts.push(sideRow.el);

  // Weight or Band
  let loadBox = null;
  if (kind) {
    loadBox = h('div', { class: 'field sed-field' });
    parts.push(loadBox);
  }

  // 2.6.0 (UX §7.49): a ladder in a Sets block — its reps set by set ("10-8-6-4"); empty: the same reps every set
  let ladderInput = null;
  let ladderField = null;
  if (sets) {
    ladderField = field('fmt.ladder');
    ladderInput = h('input', { class: 'input', type: 'text', inputmode: 'numeric', autocomplete: 'off',
      placeholder: '10-8-6-4', 'aria-labelledby': ladderField.id, dataset: { fk: 'dose-ladder' } });
    ladderInput.addEventListener('change', () => {
      const v = ladderInput.value.trim();
      change({ ladder: v ? v : null }, { redrawLoad: false });
    });
    ladderField.add(ladderInput);
    ladderField.wrap.append(h('p', { class: 'field__hint' }, t('fmt.ladderHint')));
    parts.push(ladderField.wrap);
  }

  // Rest after each set (Sets blocks)
  let rest = null;
  if (sets) {
    const f = field('sed.dose.restAfter');
    rest = timeStepper({ labelledBy: f.id, value: cur().restSec ?? 0, limits: L.restSec,
      onChange: (v) => change({ restSec: v }), onMessage });
    controls.push(rest);
    parts.push(f.add(rest.el));
  }
  parts.push(msg);

  const last = lastTimeValue(prev, { units });
  if (last) parts.push(h('p', { class: 'dq sed-dose__last' }, icon('history'), h('span', null, text(last))));

  // the load section, drawn again when the load changes (its chips' pressed state follows the item)
  let loadControls = [];
  const drawLoad = () => {
    if (!loadBox) return;
    for (const c of loadControls) c.destroy();
    loadControls = [];
    const it = cur();
    const id = uid('sed-load');
    if (kind === 'weight') {
      const choices = weightChoices(exercise, equipment);
      const dumbbell = exercise?.equip === 'dumbbell' || list(exercise?.equipAlt).includes('dumbbell');
      // the weight picked keeps its pair; before one is, two dumbbells only for an exercise done with one in each
      // hand (a goblet squat, a one-arm row and a kettlebell are one weight until Two dumbbells is switched on)
      const pairNow = () => (isNum(cur()?.load?.kg) ? cur().load.pair === true
        : pairDefault(exercise, cur(), equipment));
      const pair = pairNow();
      const kg = isNum(it.load?.kg) ? it.load.kg : null;
      const chipEls = [];
      const pressedFor = (v, value) => (value === null ? v === null : v !== null && Math.abs(v - value) < 0.005);
      const chip = (value, label) => {
        const el = h('button', { class: 'chip', type: 'button', 'aria-pressed': String(pressedFor(kg, value)),
          dataset: { fk: `load-${value ?? 'none'}` },
          onClick: () => change({ load: value === null ? null : { kg: value, pair: pairNow() } }) }, label);
        chipEls.push({ value, el });
        return el;
      };
      const stepper = valueStepper({ labelledBy: `${id}-other`, value: kg, compact: true,
        format: (v) => (isNum(v) ? fmtLoad(v, units) : t('sed.dose.noWeight')),
        next: (v, dir) => weightStep(v, dir, { step: weightStepKg, units }),
        onChange: (v) => {
          // a first weight brings the "Two dumbbells" row: drawn again once; later steps keep the stepper held
          const first = !isNum(cur()?.load?.kg);
          change({ load: { kg: v, pair: pairNow() } }, { redrawLoad: first && dumbbell });
          for (const c of chipEls) c.el.setAttribute('aria-pressed', String(pressedFor(v, c.value)));
        } });
      loadControls.push(stepper);
      loadBox.replaceChildren(...[
        h('span', { class: 'field__label', id }, t('sed.dose.weight')),
        h('div', { class: 'chips chips--wrap sed-chips', role: 'group', 'aria-labelledby': id },
          chip(null, t('sed.dose.noWeight')), choices.map((v) => chip(v, fmtLoad(v, units, { pair })))),
        !choices.length && h('p', { class: 'field__hint' }, t('sed.dose.noWeights')),
        h('span', { class: 'field__label sed-field__sub', id: `${id}-other` }, t('sed.dose.otherWeight')),
        stepper.el,
        dumbbell && kg !== null && switchRowEl('sed.dose.pair', 'sed.dose.pairSub', pair,
          (on) => change({ load: { kg: isNum(cur()?.load?.kg) ? cur().load.kg : kg, pair: on } })).el].filter(Boolean));
      return;
    }
    const mini = kind === 'miniband';
    const bands = bandChoices(equipment, { mini });
    const band = typeof it.load?.band === 'string' ? it.load.band : null;
    const level = isNum(it.load?.bandLevel) ? it.load.bandLevel : null;
    const mine = band ? bands.find((b) => b.id === band) : null;
    const chip = (key, pressed, label, load, dot = null) => h('button', { class: 'chip', type: 'button',
      'aria-pressed': String(pressed), dataset: { fk: `band-${key}` }, onClick: () => change({ load }) },
    dot && h('span', { class: 'sed-dot', dataset: { colour: dot }, 'aria-hidden': 'true' }), label);
    loadBox.replaceChildren(...[
      h('span', { class: 'field__label', id }, t(mini ? 'sed.dose.miniband' : 'sed.dose.band')),
      h('div', { class: 'chips chips--wrap sed-chips', role: 'group', 'aria-labelledby': id },
        chip('none', !band && level === null, t('sed.dose.noBand'), null),
        // a level from a library or shared workout that no band of the rider's matches yet: "Medium band"
        !mine && level !== null && chip('level', true, text(bandWords({ level })), { bandLevel: level }),
        bands.map((b) => chip(b.id, b.id === band, text(bandWords(b)), { band: b.id, bandLevel: b.level }, b.colour))),
      !bands.length && h('p', { class: 'field__hint' }, t(mini ? 'sed.dose.noMinibands' : 'sed.dose.noBands'))]
      .filter(Boolean));
  };

  // what follows the item: the measure's stepper, the per-side hint, the load chips
  const sync = ({ redrawLoad = true } = {}) => {
    const it = cur();
    if (!it) return;
    measure?.set(it.mode);
    repsField.wrap.hidden = intervals || it.mode !== 'reps';
    timeField.wrap.hidden = intervals || it.mode !== 'time';
    perSideHint.hidden = it.perSide !== true;
    if (isNum(it.reps)) reps.set(it.reps);
    if (isNum(it.sec)) time.set(it.sec);
    if (ladderField) {   // 2.6.0: a ladder for rep sets; its sets are its length
      ladderField.wrap.hidden = it.mode !== 'reps';
      if (globalThis.document?.activeElement !== ladderInput) {
        ladderInput.value = Array.isArray(it.ladder) ? it.ladder.join('-') : '';
      }
    }
    sideRow.set(it.perSide === true);
    if (!redrawLoad) return;
    const active = globalThis.document?.activeElement;
    const fk = loadBox?.contains(active) ? active.dataset?.fk : null;
    drawLoad();
    if (fk) loadBox.querySelector(`[data-fk="${CSS.escape(fk)}"]`)?.focus?.({ preventScroll: true });
  };
  sync();

  // the footer: Done, and Replace · Duplicate · Remove
  const done = h('button', { class: 'btn btn--primary btn--xl', type: 'button', dataset: { fk: 'dose-done' } },
    t('common.done'));
  const act = (action, iconName, label, { danger = false, disabled = false } = {}) => h('button', {
    class: ['btn btn--ghost btn--sm', danger && 'btn--danger'], type: 'button', disabled, dataset: { fk: `dose-${action}` },
    onClick: () => {
      for (const c of [...controls, ...loadControls]) c.commit();   // a value still being typed belongs to it
      // the action first (Replace opens the picker, which takes this sheet's place), then the sheet goes
      try { onAction?.(action); } catch (err) { console.error('[editor] dose action', err); }
      close('action');
    } }, icon(iconName), t(label));
  let close = () => {};
  done.addEventListener('click', () => close('done'));
  // Replace · Duplicate · Remove close the sheet's content (the sticky footer keeps Done alone, so the sheet's own
  // controls keep the room in a short window or a long language)
  parts.push(h('div', { class: 'sed-dose__acts' },
    act('replace', 'refresh', 'sed.replace'),
    act('duplicate', 'copy', 'sed.duplicate', { disabled: !canDuplicate }),
    act('remove', 'trash', 'sed.remove', { danger: true })));
  close = (ctx.ui?.sheet ?? ctx.dom.sheet)(h('div', { class: 'sed-dose' }, parts), {
    title: name || t('sed.dose.title'), cls: 'sheet--sed-dose', base: true, actions: done,
    initialFocus: done,
    onClose: (reason) => {
      for (const c of [...controls, ...loadControls]) c.commit();
      for (const c of [...controls, ...loadControls]) c.destroy();
      try { onClose?.(reason); } catch (err) { console.error('[editor] dose close', err); }
    },
  });
  return close;
}

/** A `.list-row--static` with a switch (the row's tap toggles it) and a line under its title. */
function switchRowEl(titleKey, subKey, checked, onToggle) {
  const subId = uid('sed-sub');
  const sw = switchControl({ label: t(titleKey), checked, describedBy: subId, onToggle });
  const row = h('div', { class: 'list-row list-row--static sed-switch' },
    h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, t(titleKey)),
      h('span', { class: 'list-row__sub', id: subId }, t(subKey))), sw.el);
  row.addEventListener('click', (e) => { if (!sw.el.contains(e.target)) sw.el.click(); });
  return { el: h('div', { class: 'list' }, row), set: (on) => sw.set(on) };
}

// ---- the picker ------------------------------------------------------------------------------------------------

/**
 * The picker's rows: the exercises the chips and the search leave ("Only what I have" on: only those that fit My
 * equipment, workouts-model.exerciseFits), and whether that switch hides every one of them (the picker then says
 * equipSheet.noneFits, as the Library does).
 * @param {readonly object[]} exercises the catalogue and your own exercises
 * @param {{ mine?: boolean, equipment?: object|null, query?: string, styles?: string[], equip?: string[], areas?: string[],
 *   nameOf?: (x: object) => string, locale?: string, wordsOf?: (x: object) => object }} [opts] mine: the switch; the
 *   rest: workouts-model.exerciseTiles'
 * @returns {{ tiles: ReturnType<typeof exerciseTiles>, hidden: boolean }}
 */
export function pickerRows(exercises, { mine = false, equipment = null, ...opts } = {}) {
  const all = list(exercises);
  // before My equipment says anything, the switch counts body weight only, as the Library does (fitsBasis)
  const tiles = exerciseTiles(mine ? all.filter((x) => exerciseFits(x, fitsBasis(equipment))) : all, opts);
  return { tiles, hidden: mine === true && !tiles.length && exerciseTiles(all, opts).length > 0 };
}

/**
 * The exercise picker ("Add exercise"): a tap adds the exercise (the view announces "Added Push-up." and focuses the
 * new row); an ⓘ opens the exercise sheet above, whose Add to workout does the same; "Your own exercise" makes one and
 * adds it.
 * @param {object} ctx
 * @param {{ format?: string, onPick?: (exerciseId: string, exercise: object) => void, exercises?: object[],
 *   equipment?: object|null, onlyMine?: boolean, onOnlyMine?: (on: boolean) => void, title?: string }} [opts]
 *   format: the block's, for the default dose; exercises: your own (validated); onlyMine: the switch's state
 * @returns {() => void} close
 */
export function openPicker(ctx, { format = 'circuit', onPick, exercises = [], equipment = null, onlyMine = false,
  onOnlyMine = null, title = null } = {}) {
  void format;
  const own = list(exercises).filter((x) => isObj(x) && typeof x.id === 'string');
  const all = [...CATALOGUE, ...own];
  const st = { search: '', styles: new Set(), equip: new Set(), areas: new Set(), mine: onlyMine === true, picked: false };
  const nameOf = (x) => text(exerciseName(x.id, { exercises: own }));
  const byId = (id) => all.find((x) => x.id === id) ?? null;
  let close = () => {};
  const pick = (id) => {
    const x = byId(id);
    if (!x || st.picked) return;
    st.picked = true;
    close('picked');
    try { onPick?.(id, x); } catch (err) { console.error('[editor] pick', err); }
  };

  const field = findField({ label: t('exc.search'), fk: 'picker-search', onInput: (words) => {
    st.search = words;
    draw();
  }, onEnter: () => rows.querySelector('.picker-row__main')?.click() });
  const count = h('p', { class: 'exc-count', 'aria-live': 'polite' });
  // "Only what I have" hides every match: say so (the switch is right above)
  const none = h('p', { class: 'dq picker-none', hidden: true }, icon('info'),
    h('span', null, t('equipSheet.noneFits')));
  const rows = h('div', { class: 'list picker-list' });
  const chipRow = (labelKey, values, set, keyOf) => h('div', { class: 'chips picker-chips', role: 'group',
    'aria-label': t(labelKey) }, values.map((v) => h('button', { class: 'chip', type: 'button',
    'aria-pressed': String(set.has(v)), onClick: (e) => {
      if (set.has(v)) set.delete(v); else set.add(v);
      e.currentTarget.setAttribute('aria-pressed', String(set.has(v)));
      draw();
    } }, t(keyOf(v)))));
  const styles = catalogueStyles(all);
  const kinds = catalogueKinds(all);
  const areas = catalogueAreas(all).filter((a) => AREA_ORDER.includes(a));
  const mineRow = switchRowEl('equipSheet.onlyMine', 'equipSheet.onlyMineSub', st.mine, (on) => {
    st.mine = on;
    try { onOnlyMine?.(on); } catch { /* the remembered switch is a convenience */ }
    draw();
  });

  const filters = [
    { set: st.styles, el: styles.length > 1 && chipRow('exc.style.label', styles, st.styles, (k) => `exc.style.${k}`) },
    { set: st.equip, el: kinds.length > 1 && chipRow('exc.filter.equip', kinds, st.equip, (k) => `equip.${k}`) },
    { set: st.areas, el: areas.length > 1 && chipRow('exc.filter.area', areas, st.areas, (a) => `exc.area.${a}`) },
  ].filter(({ el }) => el);
  const missed = h('div', { hidden: true });   // 4.6: the words fit nothing

  const draw = () => {
    // 4.6 (D69): words look through every exercise (each row names what it needs), and only the chips that are set stay
    // above the rows: what is found is in sight above the keyboard
    const typed = st.search.trim() !== '';
    for (const { set, el } of filters) el.hidden = typed && !set.size;
    mineRow.el.hidden = typed;
    const { tiles, hidden } = pickerRows(all, { mine: st.mine && !typed, equipment, query: st.search, styles: [...st.styles],
      equip: [...st.equip],
      areas: [...st.areas], nameOf, locale: ctx.lang?.locale ?? 'en', wordsOf: exerciseWords });
    missed.hidden = !typed || tiles.length > 0;
    if (!missed.hidden) missed.replaceChildren(nothingFound(st.search));
    const line = t('wt.count.exercises', { n: tiles.length });
    if (count.textContent !== line) count.textContent = line;
    none.hidden = !hidden;
    rows.replaceChildren(...tiles.map((tile) => {
      const figEl = tile.fig ? stillFigure(tile.fig, { pose: 'clear' }) : null;
      return h('div', { class: 'list-row picker-row', dataset: { ex: tile.id } },
        h('button', { class: 'picker-row__main', type: 'button', dataset: { fk: `pick-${tile.id}` },
          onClick: () => pick(tile.id) },
        h('span', { class: ['sed-thumb', 'sed-thumb--sm', !figEl && 'sed-thumb--icon'], 'aria-hidden': 'true' },
          figEl ?? icon('dumbbell')),
        h('span', { class: 'list-row__main' },
          h('span', { class: 'list-row__title picker-row__name' }, tile.name),
          h('span', { class: 'list-row__sub' }, text(tile.meta)),
          tile.own && h('span', { class: 'tag picker-row__tag' }, t('myex.tag')))),
        h('button', { class: 'icon-btn picker-row__info', type: 'button', 'aria-label': t('picker.info', { name: tile.name }),
          dataset: { fk: `info-${tile.id}` }, onClick: () => openExerciseSheet(ctx, tile.id, { context: 'picker',
            // Add to workout adds the exercise shown — after an Easier / Harder hop in the sheet, that one
            onAdd: (shown) => pick(byId(shown) ? shown : tile.id) }) }, icon('info')));
    }),
    h('button', { class: 'list-row picker-own', type: 'button', dataset: { fk: 'picker-own' }, onClick: () => {
      openMyExerciseSheet(ctx, { onSaved: (x) => {
        // the new exercise is the rider's: the picker adds it at once
        if (!st.picked && x?.id) {
          own.push(x);
          all.push(x);
          pick(x.id);
        }
      } });
    } }, icon('plus', 'list-row__ic'), h('span', { class: 'list-row__main' },
      h('span', { class: 'list-row__title' }, t('picker.own')), h('span', { class: 'list-row__sub' }, t('picker.ownSub')))));
  };
  draw();
  close = (ctx.ui?.sheet ?? ctx.dom.sheet)(h('div', { class: 'picker' },
    field.el,
    filters.map(({ el }) => el),
    mineRow.el,
    count,
    none,
    missed,
    rows), { title: title ?? t('picker.title'), cls: 'sheet--picker', base: true, initialFocus: field.input });
  return close;
}

/** Copy keys this module builds from data (tests/editor-ui.test.mjs checks they exist). */
export const BUILT_KEYS = Object.freeze([...BLOCK_FORMATS.flatMap((f) => [formatKeys(f).title, formatKeys(f).sub]),
  ...EQUIPMENT.map((k) => `equip.${k}`)]);

/** Announce an editor event through #sr-live (a toast would cover the sticky Save bar). @param {string} line */
export function say(line) {
  announce(line);
}

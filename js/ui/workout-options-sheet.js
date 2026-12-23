// The Workout options sheet (2.0 H7; UX_SPEC §5.16.10, PLAN §2-A #53, §4.7): Get ready · Switch sides (3.4) · Move on
// by itself · Rep sets · Spoken updates · Moving pictures — settings.strength, feedback.voice and display.figures, saved at once; during a
// workout the engine follows from the next set (ctx.strength.setOptions). Opened from the get-ready screen, the
// player's ⋯ and the Workouts tab's ⋯; from 2.1 its row builders also make Settings › Strength. Copy: the H8 block of
// js/i18n/en.js (`wopt.*`). The specs and patches are pure (no DOM at import time; tests/player-view.test.mjs).

import { t } from './strings.js';
import { LIMITS, OPTIONS } from '../core/settings.js';
import { numStepper } from './controls.js';   // 3.6 the − and + buttons row

/** The options in the order the sheet shows them. */
export const WORKOUT_OPTION_IDS = Object.freeze(['prepSec', 'switchSec', 'adjustSec', 'autoNext', 'repSets', 'voice',
  'figureLook', 'figures']);   // 3.6 adjustSec: the seconds of − and +

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const live = (engine) => engine?.state === 'running' || engine?.state === 'paused';
let seq = 0;
const uid = (p) => `${p}-${Date.now().toString(36)}-${++seq}`;

/**
 * The six values now, from the settings (each with its default when missing).
 * @param {object|null} settings
 * @returns {{ prepSec: number, switchSec: number, autoNext: boolean, repSets: 'tap'|'auto', voice: boolean,
 *   figureLook: 'person'|'simple', figures: 'animated'|'still' }}
 */
export function workoutOptionValues(settings) {
  const s = isObj(settings?.strength) ? settings.strength : {};
  return {
    prepSec: OPTIONS.prepSec.includes(s.prepSec) ? s.prepSec : 10,
    switchSec: OPTIONS.switchSec.includes(s.switchSec) ? s.switchSec : 5,   // 3.4
    adjustSec: adjustValue(s.adjustSec),   // 3.6
    autoNext: s.autoNext !== false,
    repSets: s.repSets === 'auto' ? 'auto' : 'tap',
    voice: settings?.feedback?.voice === true,
    figureLook: settings?.display?.figureLook === 'simple' ? 'simple' : 'person',   // 4.22 (D87)
    figures: settings?.display?.figures === 'still' ? 'still' : 'animated',
  };
}

/**
 * The rows as data (what the sheet and, from 2.1, Settings › Strength draw): segmented rows (Get ready, Moving
 * pictures), switches (Move on by itself, Spoken updates), a radio group (Rep sets) and, 3.6, a stepper (− and +
 * buttons), each with its title, its help line and its value.
 * @param {object|null} settings
 * @returns {{ id: string, kind: 'seg'|'switch'|'choice'|'stepper', title: string, sub: string, value: any,
 *   options?: { value: any, label: string }[], min?: number, max?: number, unit?: string }[]}
 */
export function workoutOptionSpecs(settings) {
  const v = workoutOptionValues(settings);
  return [
    {
      id: 'prepSec', kind: 'seg', title: t('wopt.prep'), sub: t('wopt.prep.help'), value: v.prepSec,
      options: OPTIONS.prepSec.map((sec) => ({ value: sec, label: sec === 0 ? t('wopt.prep.off') : t('wopt.prep.sec', { sec }) })),
    },
    {   // 3.4: the pause between the two sides of an each-side exercise (it was a fixed 5 s)
      id: 'switchSec', kind: 'seg', title: t('play.switch'), sub: t('play.switch.help'), value: v.switchSec,
      options: OPTIONS.switchSec.map((sec) => ({ value: sec, label: t('wopt.prep.sec', { sec }) })),
    },
    {   // 3.6: the seconds the player's − and + take off or give (rests and timed sets), 1–60
      id: 'adjustSec', kind: 'stepper', title: t('play.adjust'), sub: t('play.adjust.help'), value: v.adjustSec,
      min: LIMITS.adjustSec.min, max: LIMITS.adjustSec.max, unit: 's',
    },
    { id: 'autoNext', kind: 'switch', title: t('wopt.autoNext'), sub: t('wopt.autoNext.help'), value: v.autoNext },
    {
      id: 'repSets', kind: 'choice', title: t('wopt.repSets'), sub: t('wopt.repSets.help'), value: v.repSets,
      options: OPTIONS.repSets.map((r) => ({ value: r, label: t(`wopt.repSets.${r}`) })),
    },
    { id: 'voice', kind: 'switch', title: t('wopt.voice'), sub: t('wopt.voice.help'), value: v.voice },
    {
      id: 'figureLook', kind: 'seg', title: t('wopt.figureLook'), sub: t('wopt.figureLook.help'), value: v.figureLook,
      options: OPTIONS.figureLook.map((f) => ({ value: f, label: t(`wopt.figureLook.${f}`) })),   // 4.22 (D87)
    },
    {
      id: 'figures', kind: 'seg', title: t('wopt.figures'), sub: t('wopt.figures.help'), value: v.figures,
      options: OPTIONS.figures.map((f) => ({ value: f, label: t(`wopt.figures.${f}`) })),
    },
  ];
}

/**
 * The settings patch of one option's new value (null for an unknown option or value).
 * @param {string} id one of WORKOUT_OPTION_IDS
 * @param {any} value
 * @returns {object|null}
 */
export function workoutOptionPatch(id, value) {
  switch (id) {
    case 'prepSec': return OPTIONS.prepSec.includes(value) ? { strength: { prepSec: value } } : null;
    case 'switchSec': return OPTIONS.switchSec.includes(value) ? { strength: { switchSec: value } } : null;
    case 'adjustSec': return Number.isInteger(value) && value >= LIMITS.adjustSec.min && value <= LIMITS.adjustSec.max
      ? { strength: { adjustSec: value } } : null;   // 3.6
    case 'autoNext': return typeof value === 'boolean' ? { strength: { autoNext: value } } : null;
    case 'repSets': return OPTIONS.repSets.includes(value) ? { strength: { repSets: value } } : null;
    case 'voice': return typeof value === 'boolean' ? { feedback: { voice: value } } : null;
    case 'figureLook': return OPTIONS.figureLook.includes(value) ? { display: { figureLook: value } } : null;   // 4.22
    case 'figures': return OPTIONS.figures.includes(value) ? { display: { figures: value } } : null;
    default: return null;
  }
}

/**
 * What a running workout's engine takes after a change (StrengthRecorder.setOptions: the four it plays by), or null
 * when the option is not the engine's (the voice, the pictures).
 * @param {string} id
 * @param {object|null} settings the settings after the change
 * @returns {{ autoNext: boolean, repSets: 'tap'|'auto', prepSec: number, switchSec: number }|null}
 */
export function engineOptionsFor(id, settings) {
  if (!['prepSec', 'switchSec', 'autoNext', 'repSets'].includes(id)) return null;
  const v = workoutOptionValues(settings);
  return { autoNext: v.autoNext, repSets: v.repSets, prepSec: v.prepSec, switchSec: v.switchSec };
}

/**
 * Save one option and, during a workout, hand the engine its new options (they apply from the next set).
 * @param {object} ctx app context (saveSettings, settings, strength)
 * @param {string} id
 * @param {any} value
 * @returns {Promise<object|null>} the new settings
 */
export function applyWorkoutOption(ctx, id, value) {
  const patch = workoutOptionPatch(id, value);
  if (!patch || typeof ctx?.saveSettings !== 'function') return Promise.resolve(null);
  const saved = ctx.saveSettings(patch);   // ctx.settings is the new object at once (app.js saveSettings)
  const engine = ctx.strength;
  if (live(engine)) {
    const opts = engineOptionsFor(id, ctx.settings);
    if (opts) {
      try {
        engine.setOptions?.(opts);
      } catch (err) {
        console.error('[workout-options] setOptions failed', err);
      }
    }
  }
  return Promise.resolve(saved).catch(() => null);
}

// ---- the rows (browser) -----------------------------------------------------------------------------------------

function segRow(h, spec, onPick) {
  const titleId = uid('wopt');
  const btns = spec.options.map((o) => {
    const b = h('button', { class: 'seg__btn', type: 'button', aria: { pressed: String(o.value === spec.value) } }, o.label);
    b.addEventListener('click', () => {
      if (b.getAttribute('aria-pressed') === 'true') return;
      for (const x of btns) x.setAttribute('aria-pressed', String(x === b));
      onPick(o.value);
    });
    return b;
  });
  return h('div', { class: 'list-row list-row--static list-row--stack wopt-row', dataset: { option: spec.id } },
    h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title', id: titleId }, spec.title),
      spec.sub ? h('span', { class: 'list-row__sub' }, spec.sub) : null),
    h('div', { class: 'seg', role: 'group', 'aria-labelledby': titleId }, btns));
}

/** 3.6: whole seconds within the option's limits (else 15). */
function adjustValue(v) {
  return Number.isInteger(v) && v >= LIMITS.adjustSec.min && v <= LIMITS.adjustSec.max ? v : 15;
}

/** 3.6: a row with a − · value · + stepper (controls.js numStepper); each step saves. */
function stepperRow(h, spec, onPick) {
  const titleId = uid('wopt');
  const subId = uid('wopt');
  const stepper = numStepper({ value: spec.value, min: spec.min, max: spec.max, step: 1, unit: spec.unit ?? '',
    labelledBy: titleId, describedBy: spec.sub ? subId : null, onChange: (v) => onPick(v) });
  return h('div', { class: 'list-row list-row--static list-row--stack wopt-row', dataset: { option: spec.id } },
    h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title', id: titleId }, spec.title),
      spec.sub ? h('span', { class: 'list-row__sub', id: subId }, spec.sub) : null), stepper.el);   // as a seg row
}

function switchRow(h, spec, onPick) {
  const subId = uid('wopt');
  const sw = h('button', { class: 'switch', type: 'button', role: 'switch', aria: { checked: String(!!spec.value) },
    'aria-label': spec.title, 'aria-describedby': spec.sub ? subId : null }, h('span', { class: 'switch__thumb' }));
  const el = h('div', { class: 'list-row list-row--static wopt-row', dataset: { option: spec.id } },
    h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, spec.title),
      spec.sub ? h('span', { class: 'list-row__sub', id: subId }, spec.sub) : null), sw);
  const toggle = () => {
    const next = sw.getAttribute('aria-checked') !== 'true';
    sw.setAttribute('aria-checked', String(next));
    onPick(next);
  };
  sw.addEventListener('click', toggle);
  el.addEventListener('click', (e) => { if (!sw.contains(e.target)) toggle(); });
  return el;
}

function choiceRow(h, spec, onPick) {
  const titleId = uid('wopt');
  const subId = uid('wopt');
  const items = spec.options.map((o) => {
    const tId = uid('wopt');
    const el = h('div', { class: 'choice', role: 'radio', aria: { checked: String(o.value === spec.value) },
      tabindex: o.value === spec.value ? '0' : '-1', 'aria-labelledby': tId },
    h('span', { class: 'choice__radio', 'aria-hidden': 'true' }), h('span', { class: 'choice__title', id: tId }, o.label));
    return { o, el };
  });
  const pick = (it) => {
    if (it.el.getAttribute('aria-checked') === 'true') return;
    for (const x of items) {
      x.el.setAttribute('aria-checked', String(x === it));
      x.el.tabIndex = x === it ? 0 : -1;
    }
    onPick(it.o.value);
  };
  items.forEach((it, i) => {
    it.el.addEventListener('click', () => pick(it));
    it.el.addEventListener('keydown', (e) => {
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        pick(it);
        return;
      }
      const d = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
      if (!d) return;
      e.preventDefault();
      const next = items[(i + d + items.length) % items.length];
      next.el.focus();
      pick(next);
    });
  });
  return h('div', { class: 'list-row list-row--static list-row--stack wopt-row', dataset: { option: spec.id } },
    h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title', id: titleId }, spec.title),
      spec.sub ? h('span', { class: 'list-row__sub', id: subId }, spec.sub) : null),
    h('div', { class: 'stack wopt-choices', role: 'radiogroup', 'aria-labelledby': titleId,
      'aria-describedby': spec.sub ? subId : null }, items.map((it) => it.el)));
}

/**
 * The sheet's rows as `.list-row` elements (the sheet puts them in a `.list`; Settings › Strength reuses them in 2.1):
 * each change is saved at once (applyWorkoutOption) and then reported to `onChange(id, value)`.
 * @param {object} ctx app context (ctx.dom, ctx.settings, ctx.saveSettings, ctx.strength)
 * @param {{ onChange?: (id: string, value: any) => void, only?: string[] }} [opts] only: a subset of the rows
 * @returns {HTMLElement[]}
 */
export function workoutOptionRows(ctx, { onChange, only } = {}) {
  const h = ctx?.dom?.h;
  if (typeof h !== 'function') return [];
  const specs = workoutOptionSpecs(ctx.settings).filter((s) => !Array.isArray(only) || only.includes(s.id));
  const changed = (id) => (value) => {
    applyWorkoutOption(ctx, id, value);
    try {
      onChange?.(id, value);
    } catch (err) {
      console.error('[workout-options] onChange failed', err);
    }
  };
  return specs.map((spec) => {
    if (spec.kind === 'seg') return segRow(h, spec, changed(spec.id));
    if (spec.kind === 'choice') return choiceRow(h, spec, changed(spec.id));
    if (spec.kind === 'stepper') return stepperRow(h, spec, changed(spec.id));   // 3.6
    return switchRow(h, spec, changed(spec.id));
  });
}

/**
 * Open the sheet (dismissible: Back, the scrim, a drag or Done close it). During a workout a lead line says the
 * changes apply from the next set.
 * @param {object} ctx app context (ctx.dom, ctx.ui.sheet, ctx.settings, ctx.saveSettings, ctx.strength)
 * @param {{ onChange?: (id: string, value: any) => void, onClose?: (reason: string) => void }} [opts]
 * @returns {() => void} close
 */
export function openWorkoutOptions(ctx, { onChange, onClose } = {}) {
  const h = ctx?.dom?.h;
  const sheet = ctx?.ui?.sheet ?? ctx?.dom?.sheet;
  if (typeof h !== 'function' || typeof sheet !== 'function') return () => {};
  const done = h('button', { class: 'btn btn--primary btn--xl', type: 'button' }, t('common.done'));
  const body = [
    live(ctx.strength) ? h('p', { class: 'sheet__lead' }, t('wopt.applies')) : null,
    h('div', { class: 'list wopt' }, workoutOptionRows(ctx, { onChange })),
  ];
  let close = () => {};
  close = sheet(body, { title: t('wopt.title'), cls: 'sheet--wopt', actions: [done], onClose });
  done.addEventListener('click', () => close('done'));
  return (reason = 'close') => close(reason);
}

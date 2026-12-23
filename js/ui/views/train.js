// The player (#/train, 2.0 H7; UX_SPEC §5.16, PLAN §4.7, ARCHITECTURE §10 D36): everything the rider sees during a
// workout — get ready, a rep set (the 144 px Done block and the whole stage are Done targets), a rep set that ends on
// its own, a timed set with its lead-in, switch sides, rest (−15 s · +15 s · Skip rest, the "what you did" row, the
// next-up card — 3.4: its picture moves and a tap shows it large; after −15 s / +15 s "Rest 0:25 instead of 0:10 from now
// on?"), the waiting screen after an away ("Welcome back"), the paused sheet, "Workout done"; the Back sheet; 3.4 the
// side on the card ("Left side", "Right side", "Alternate sides");
// portrait, landscape, short windows and the pop-up view. Pinned while a workout runs (app.js pinRoute → '#/train');
// the tab bar hides (<html data-player="active">). It draws js/ui/strength-live.js's playerModel() (H8: every word and
// number, the actions behind each tap) and calls ctx.strength's methods those actions name — never finish() or
// discard(): finishing and discarding go through ctx.train. Styles css/player.css. The pure helpers are exported for
// tests/player-view.test.mjs: nothing touches window or document at import time.

import * as live from '../strength-live.js';
import { t } from '../strings.js';
import { fmtDuration, isNum } from '../../core/format.js';
import { exerciseById } from '../../core/exercises.js';
import { isDemo, isHand, isWorkout } from '../../core/activity.js';
import { STRENGTH_RULES } from '../../train/strength-run.js';
import { summarizeStrength } from '../../train/strength-summary.js';
import { createBackGuard } from '../back-guard.js';
import { ringSvg } from '../charts.js';
import { figureInfo, isHoldTempo, mountFigure, stillFigure } from '../figure.js';
import { saveMo } from '../mo-clip.js';
import { openExerciseSheet } from '../exercise-sheet.js';
import { workoutName } from '../train-controller.js';
import { openWorkoutOptions } from '../workout-options-sheet.js';

/** The player's timings and breakpoints (PLAN §4.7; css/player.css draws the same layouts). */
export const PLAYER_VIEW_RULES = Object.freeze({
  frameMs: 250,            // the frame loop (strength-live.createPlayerLoop): ≤ 4 updates a second
  tapMs: 600,              // Done, Start, Done early, Pause / Resume, Back, Skip: one action per 600 ms
  adjustTapMs: 300,        // −15 s / +15 s
  ariaMs: 5000,            // the work card's and the rest's accessible names: refreshed at most every 5 s
  keepOnWorkouts: 3,       // "Keep this screen on" for the rider's first three workouts
  holdMs: 1200,            // Hold to finish
  landscapeMinW: 700,      // two columns from 700 × 520 and wider than tall (the live ride's cockpit, app.css §14)
  landscapeMaxH: 520,
  compactMaxH: 560,        // short windows (split screen): a 96 px still beside the name
  popupMaxH: 360,          // the pop-up view: no still, the fix row behind a chip
  tallMinH: 700,           // the 144 px Done from 700 px tall, 120 px under
  labelMinPx: 10,          // 2.10.7: a control's label shrinks this far to keep a word whole
});

/**
 * How many workouts the rider saved before, for the player's first-workout hints ("Keep this screen on" for the first
 * three, the safety line before the first): every record that is no ride and no demo, and (4.19.0, D84) was not added
 * by hand: that says nothing about a workout done with the player.
 * @param {unknown} list every record
 * @returns {number}
 */
export function workoutsBefore(list) {
  return (Array.isArray(list) ? list : []).filter((r) => isWorkout(r) && !isDemo(r) && !isHand(r)).length;
}

/** What a tap may ask of the engine (a PlayerModel action → ctx.strength[action](arg)); finish and discard never. */
export const PLAYER_ACTIONS = Object.freeze(['completeSet', 'go', 'skip', 'back', 'pause', 'resume', 'addRest',
  'undoSkip', 'skipExercise', 'keepRest', 'addWork', 'keepWork']);   // 3.6 a timed set's − / + and its Keep it

/** 4.16.1: how the rider closes the weight sheet without Done (dom.js' reasons): the changed weight is kept. */
const LOAD_KEEPS = ['close', 'scrim', 'escape', 'back', 'drag'];

const V = PLAYER_VIEW_RULES;
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isLive = (state) => state === 'running' || state === 'paused';
const str = (v) => (typeof v === 'string' ? v : '');
const clamp01 = (v) => (isNum(v) ? Math.min(1, Math.max(0, v)) : 0);
/** A 0–1 share as a CSS custom property's value (three decimals: no redraw for a change nobody sees). */
const frac = (v) => String(Math.round(clamp01(v) * 1000) / 1000);

// ---- pure helpers -----------------------------------------------------------------------------------------------

/**
 * The window's layout from the player's own frame (split screen and pop-up views count, not the device): 'popup'
 * under 360 px tall, 'landscape' from 700 × 520 when wider than tall, 'compact' under 560 px tall, else 'portrait'.
 * @param {{ width?: number, height?: number }} [size] CSS px
 * @returns {'portrait'|'landscape'|'compact'|'popup'}
 */
export function frameLayout({ width, height } = {}) {
  const w = isNum(width) && width > 0 ? width : 390;
  const h = isNum(height) && height > 0 ? height : 844;
  if (h < V.popupMaxH) return 'popup';
  if (w >= V.landscapeMinW && h <= V.landscapeMaxH && w > h) return 'landscape';
  if (h < V.compactMaxH) return 'compact';
  return 'portrait';
}

/**
 * What the stage's figure does in a frame (PLAN §8.1): 'play' while a set (4.17.0: or a rest under 10 s between two poses) runs (one
 * cycle per rep at the tempo; a hold holds), 'freeze' when paused mid-rep or when a timed set's time is up, 'start' (the start pose, still) for the
 * get-ready, a lead-in, a switch of sides, a rest and a set waiting for Start — and in the short windows, whose 96 px
 * picture is a still; null when the stage shows no exercise (the end, no workout).
 * @param {object|null} model PlayerModel (strength-live.playerModel)
 * @param {string} [layout] frameLayout()
 * @returns {'start'|'play'|'freeze'|null}
 */
export function figureMode(model, layout = 'portrait') {
  const m = isObj(model) ? model : {};
  if (!m.stage?.ex || m.stage.done === true || !m.phase || m.phase === 'done') return null;
  if (m.phase === 'timeUp') return 'freeze';
  // 4.17.0: in a rest under 10 s between two poses it already moves, as a rest's next-up picture does
  if (m.phase === 'reps' || m.phase === 'auto' || m.phase === 'timed' || m.phase === 'soon') {
    if (m.paused === true || m.state === 'paused') return 'freeze';
    return layout === 'compact' || layout === 'popup' ? 'start' : 'play';
  }
  return 'start';
}

/**
 * Whether a tap on the stage is the Done block's own tap now (PLAN §4.7: rep sets, "Time · tap Done", a set waiting
 * for Start — the model's stage.tap, the block's action, while the workout runs); the view sends it through the Done
 * block's debounce.
 * @param {object|null} model PlayerModel
 * @returns {boolean}
 */
export function stageIsDone(model) {
  const m = isObj(model) ? model : {};
  const tap = m.stage?.tap;
  return typeof tap === 'string' && tap !== '' && m.state === 'running' && tap === m.done?.action
    && m.done?.enabled !== false;
}

/**
 * An alternating item: an each-side exercise played as one set (the 7-minute circuit's reverse lunge, Core 10's dead
 * bug and bird dog). Its figure is mirrored on every other loop.
 * @param {object|null} step StepView
 * @returns {boolean}
 */
export function isAlternating(step) {
  return !!step?.ex && step.kind === 'work' && step.side === null && exerciseById(step.ex)?.perSide === true;
}

/**
 * The bar under the header: one segment per work step — 'done' (done or partly done), 'skipped', 'current' (the
 * work step under way or waiting) or 'next'.
 * @param {object[]} steps the engine's steps (ctx.strength.steps)
 * @param {object[]} sets the set entries (ctx.strength.sets)
 * @param {object|null} st StrengthStats
 * @returns {('done'|'skipped'|'current'|'next')[]}
 */
export function barSegments(steps, sets, st) {
  const status = new Map((Array.isArray(sets) ? sets : []).filter(isObj).map((e) => [e.i, e.status]));
  const current = isObj(st) && (st.phase === 'work' || st.phase === 'await') ? st.index : -1;
  return (Array.isArray(steps) ? steps : []).filter((s) => isObj(s) && s.kind === 'work').map((s) => {
    if (s.i === current) return 'current';
    const done = status.get(s.i);
    if (done === 'done' || done === 'partial') return 'done';
    return done === 'skipped' ? 'skipped' : 'next';
  });
}

/**
 * The question before a save when strength-live.finishModel() is not there: 'nothing' (no set done), 'short' (under a
 * minute of active time) or 'save', with its title, body and buttons — the same keys (H8's sp.*).
 * @param {object|null} st StrengthStats
 * @returns {{ kind: 'nothing'|'short'|'save', title: string, body: string,
 *   buttons: { id: 'keep'|'discard'|'save', label: string, danger: boolean }[] }}
 */
export function finishQuestion(st) {
  const fm = typeof live.finishModel === 'function' ? live.finishModel(st) : null;
  if (isObj(fm) && typeof fm.kind === 'string' && Array.isArray(fm.buttons)) return fm;
  const s = isObj(st) ? st : {};
  const sets = isNum(s.doneSets) ? s.doneSets : 0;
  const time = fmtDuration(isNum(s.clockSec) ? Math.max(0, Math.round(s.clockSec)) : 0);
  const keep = { id: 'keep', label: t('sp.keepGoing'), danger: false };
  if (sets <= 0) {
    return { kind: 'nothing', title: t('sp.nothingTitle'), body: t('sp.nothingBody'),
      buttons: [keep, { id: 'discard', label: t('sp.discard.ok'), danger: true }] };
  }
  if (isNum(s.activeSec) && s.activeSec < 60) {
    return { kind: 'short', title: t('short.title', { time }), body: '',
      buttons: [{ id: 'discard', label: t('short.discard'), danger: true }, { id: 'save', label: t('short.save'), danger: false }] };
  }
  return { kind: 'save', title: t('sp.finishTitle'), body: t('sp.finishBody', { time, n: sets }),
    buttons: [keep, { id: 'save', label: t('sp.finishOk'), danger: false }] };
}

/** The desktop keys and what each does (PLAN §4.7). */
const KEY_ACTIONS = Object.freeze({ ' ': 'pause', Spacebar: 'pause', Enter: 'done', ArrowRight: 'skip', ArrowLeft: 'back' });

/**
 * What a key press does on the player (desktop): Space Pause / Resume, Enter the Done block, → Skip, ← Back; null
 * with a modifier held, in a text field, and on a control the rider reached with Tab (its own Space and Enter stand).
 * A control a pointer pressed keeps the focus but not the keys: else Space on the Done block just clicked would log
 * the next set, and the arrows would do nothing.
 * @param {{ key?: string, target?: { closest?: (sel: string) => any }|null, altKey?: boolean, ctrlKey?: boolean,
 *   metaKey?: boolean, defaultPrevented?: boolean }|null} ev a keydown event
 * @param {{ tabbed?: boolean }} [opts] tabbed: the focus came by Tab (no pointer press since)
 * @returns {'pause'|'done'|'skip'|'back'|null}
 */
export function keyAction(ev, { tabbed = false } = {}) {
  if (!isObj(ev) || ev.defaultPrevented || ev.altKey || ev.ctrlKey || ev.metaKey) return null;
  const action = KEY_ACTIONS[ev.key] ?? null;
  if (!action) return null;
  const target = ev.target;
  if (target?.closest?.('input, select, textarea, [contenteditable="true"]')) return null;
  if (tabbed && target?.closest?.('button, a, [role="switch"], [role="radio"]')) return null;
  return action;
}

/**
 * 4.17.1: where the focus goes when the player draws another moment, for a screen reader and a keyboard: to the first
 * main control that shows (the Done block, Done early, Skip rest) when the button that had it is gone; Skip rest, where it
 * was put and not chosen, hands it on when the rest is over. Null: it stays (always, when it was on no button).
 * @param {{ button: boolean, hidden: boolean, disabled: boolean, put: boolean, moved: boolean }} was the control with
 *   the focus: is it a button of the player, is it hidden or off now, was it given the focus here; moved: another phase
 * @param {{ el: object, on: boolean }[]} mains main controls, the first that is on wins
 * @returns {object|null}
 */
export function nextFocus(was, mains) {
  if (!was.button || !(was.hidden || (was.moved && (was.disabled || was.put)))) return null;
  return mains.find((m) => m.on)?.el ?? null;
}

/**
 * Whether the paused sheet takes a tap yet: the second tap of a double tap on Pause lands where the sheet opens (its
 * last row, "Skip this exercise", lies over the Pause control), so for the Pause debounce (PLAN §4.7: 600 ms) after it
 * opens the sheet takes none.
 * @param {number} openedAt performance.now() when it opened
 * @param {number} now
 * @returns {boolean}
 */
export function sheetSettled(openedAt, now) {
  return isNum(openedAt) && isNum(now) && now - openedAt >= V.tapMs;
}

/**
 * The paused sheet's Hold to finish button (`.btn--hold`, made a hold control by dom.holdButton()). Its label carries
 * its words from the start: holdButton() writes "Keep holding to finish…", the early-release hint and "Saving…" into
 * the label's last text node, and adds a node of its own to an empty label — the label then read "Hold to finishKeep
 * holding to finish…".
 * @param {{ h: Function, icon: Function }} dom ctx.dom (h, icon)
 * @param {string} [label] the model's pausedSheet.hold.label (else "Hold to finish")
 * @returns {HTMLButtonElement}
 */
export function holdFinishButton({ h, icon }, label) {
  return h('button', { class: 'btn btn--hold', type: 'button' }, h('span', { class: 'btn__fill', 'aria-hidden': 'true' }),
    h('span', { class: 'btn__label' }, icon('stop', 'ic--sm ic--fill'), str(label) || t('hold.label')));
}

// ---- the view (browser) -----------------------------------------------------------------------------------------

function createPlayer(root, ctx) {
  const dom = ctx.dom;
  const { h, icon } = dom;
  const engine = ctx.strength;
  const ui = ctx.ui ?? {};
  const toast = (...a) => (ui.toast ?? dom.toast)?.(...a);
  const sheet = (...a) => (ui.sheet ?? dom.sheet)(...a);
  const confirm = (...a) => (ui.confirm ?? dom.confirm)(...a);
  const offs = [];
  const sheets = new Map();   // kind → close() of the sheets this view opened
  const timers = new Set();
  let dead = false;
  const call = (fn, label) => {
    try { return fn(); } catch (err) {
      console.error(`[train] ${label} failed`, err);
      return undefined;
    }
  };
  const listen = (target, type, fn, opts) => {
    if (!target?.addEventListener) return;
    target.addEventListener(type, fn, opts);
    offs.push(() => target.removeEventListener(type, fn, opts));
  };
  const subscribe = (emitter, type, fn) => {
    const off = typeof emitter?.on === 'function' ? emitter.on(type, fn) : null;
    if (typeof off === 'function') offs.push(off);
  };
  const later = (fn, ms) => {
    const id = setTimeout(() => { timers.delete(id); if (!dead) fn(); }, ms);
    timers.add(id);
    return id;
  };
  const cancel = (id) => { if (id) { clearTimeout(id); timers.delete(id); } };
  const track = (kind, close) => {
    if (typeof close === 'function') sheets.set(kind, close);
    return close;
  };
  const untrack = (kind, close) => { if (sheets.get(kind) === close) sheets.delete(kind); };
  const units = () => (ctx.settings?.units === 'imperial' ? 'imperial' : 'metric');
  const stats = () => call(() => engine?.stats?.() ?? null, 'stats') ?? null;
  const reducedMotion = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;

  // the workout as loaded (your own exercises, the paused sheet's name) and its steps (the bar)
  let workout = call(() => engine?.workout, 'workout') ?? null;
  let steps = call(() => engine?.steps, 'steps') ?? [];

  // ---- cached writes ----
  const textCache = new WeakMap();
  const setText = (el, value) => {
    const s = value === null || value === undefined ? '' : String(value);
    if (textCache.get(el) === s) return;
    textCache.set(el, s);
    el.textContent = s;
  };
  const show = (el, on) => {
    if (on) { if (el.hasAttribute('hidden')) el.removeAttribute('hidden'); } else if (!el.hasAttribute('hidden')) el.setAttribute('hidden', '');
  };
  const setData = (el, key, value) => {
    const v = String(value);
    if (el.dataset[key] !== v) el.dataset[key] = v;
  };
  const setVar = (el, name, value) => {
    const v = String(value);
    if (el.style.getPropertyValue(name) !== v) el.style.setProperty(name, v);
  };
  const setAttr = (el, name, value) => {
    if (value === null || value === undefined || value === '') {
      if (el.hasAttribute(name)) el.removeAttribute(name);
    } else if (el.getAttribute(name) !== String(value)) el.setAttribute(name, String(value));
  };
  const setIcon = (svg, name) => {
    const use = svg?.querySelector?.('use');
    const href = dom.iconHref(name);
    if (use && use.getAttribute('href') !== href) use.setAttribute('href', href);
  };
  const setDisabled = (btn, off) => { if (btn.disabled !== !!off) btn.disabled = !!off; };

  // ---- header: the ring of planned work, the clock, "Exercise 3 of 8 · about 11 min left", heart rate, ⋯ ----
  const ring = ringSvg(40, 4);
  const ringEl = h('div', { class: 'sp-head__ring ring', role: 'img' }, ring.el);
  const clockEl = h('span', { class: 'sp-head__clock u-num', 'aria-hidden': 'true' });
  const subEl = h('span', { class: 'sp-head__sub' });
  const timeEl = h('div', { class: 'sp-head__time', role: 'group' }, clockEl, subEl);
  const hrNum = h('b', { class: 'u-num', 'aria-hidden': 'true' });
  const hrEl = h('span', { class: 'sp-head__hr', role: 'img', hidden: true }, icon('heart', 'ic--sm'), hrNum);
  const moreBtn = h('button', { class: 'chip-ic sp-head__more', type: 'button', 'aria-haspopup': 'dialog' }, icon('more'));
  const head = h('header', { class: 'sp-head' }, ringEl, timeEl, hrEl, moreBtn);
  const bar = h('div', { class: 'sp-bar', 'aria-hidden': 'true' });

  // ---- the stage ----
  const figEl = h('div', { class: 'sp-stage__fig' });
  const stageNone = h('div', { class: 'sp-stage__none', 'aria-hidden': 'true', hidden: true }, icon('dumbbell', 'ic--lg'));
  const endText = h('b');
  const endMark = h('div', { class: 'sp-stage__end', hidden: true },
    h('span', { class: 'sp-stage__check', 'aria-hidden': 'true' }, icon('check')), endText);
  const stage = h('div', { class: 'sp-stage' }, figEl, stageNone, endMark);

  // ---- the work card ----
  const overEl = h('p', { class: 'sp-over overline' });
  const nameEl = h('h2', { class: 'sp-name' });
  const sideTagEl = h('p', { class: 'sp-sidetag', hidden: true });   // 3.4 "Left side" · "Right side" · "Alternate sides"
  const targetEl = h('p', { class: 'sp-target' });
  const lastEl = h('p', { class: 'sp-meta' });
  const keepOnText = h('span');
  const keepOnEl = h('p', { class: 'dq sp-note', hidden: true }, icon('info'), keepOnText);
  const safetyText = h('span');
  const safetyEl = h('p', { class: 'dq sp-note', hidden: true }, icon('shield'), safetyText);
  const optionsText = h('span');
  const optionsLink = h('button', { class: 'btn btn--text sp-link', type: 'button', 'aria-haspopup': 'dialog' },
    icon('settings'), optionsText);
  const voiceText = h('span');
  const voiceValue = h('b', { class: 'sp-link__value' });
  const voiceBtn = h('button', { class: 'btn btn--text sp-link', type: 'button', role: 'switch', aria: { checked: 'false' } },
    icon('voice'), voiceText, voiceValue);
  const links = h('div', { class: 'sp-links', hidden: true }, optionsLink, voiceBtn);
  const card = h('div', { class: 'sp-card', role: 'group' }, overEl, nameEl, sideTagEl, targetEl, lastEl);
  // the get-ready's lines: under the card (portrait), over the stage's foot (landscape)
  const notes = h('div', { class: 'sp-notes', hidden: true }, keepOnEl, safetyEl);

  // ---- rest: the ring with −15 s / +15 s ----
  const restRing = ringSvg(200, 12);
  const restNum = h('b', { class: 'sp-rest__num u-num', 'aria-hidden': 'true' });
  const restRingEl = h('div', { class: 'ring sp-rest__ring', role: 'timer' }, restRing.el,
    h('div', { class: 'ring__center' }, restNum));
  const minusBtn = h('button', { class: 'sp-rest__adj', type: 'button' });
  const plusBtn = h('button', { class: 'sp-rest__adj', type: 'button' });
  const restEl = h('div', { class: 'sp-rest', hidden: true }, minusBtn, restRingEl, plusBtn);
  // 3.4: after −15 s / +15 s, "Rest 0:25 instead of 0:10 from now on?" [Yes]
  const keepText = h('span', { class: 'sp-keep__text' });
  const keepBtn = h('button', { class: 'btn btn--sm sp-keep__btn', type: 'button' });
  const keepEl = h('div', { class: 'sp-keep', role: 'group', hidden: true }, keepText, keepBtn);

  // ---- "what you did" ----
  const didTitle = h('span', { class: 'sp-did__title' });
  const didMinus = h('button', { class: 'sp-did__step', type: 'button' }, icon('minus'));
  const didVal = h('b', { class: 'sp-did__val u-num' });
  const didUnit = h('span', { class: 'sp-did__unit' });
  const didPlus = h('button', { class: 'sp-did__step', type: 'button' }, icon('plus'));
  const didLoadText = h('span');
  const didLoad = h('button', { class: 'chip sp-did__load', type: 'button', 'aria-haspopup': 'dialog', hidden: true },
    didLoadText, icon('edit'));
  const didEl = h('div', { class: 'sp-did', role: 'group', hidden: true }, didTitle,
    h('div', { class: 'sp-did__row' }, didMinus, h('span', { class: 'sp-did__value' }, didVal, didUnit), didPlus, didLoad));
  const fixText = h('span');
  const fixChip = h('button', { class: 'chip sp-fix', type: 'button', 'aria-expanded': 'false', hidden: true },
    icon('edit'), fixText);

  // ---- the next-up card ----
  const nextFig = h('button', { class: 'sp-next__fig', type: 'button', 'aria-haspopup': 'dialog' });   // 3.4 a tap: large
  const nextOver = h('span', { class: 'sp-next__over overline' });
  const nextName = h('span', { class: 'sp-next__name' });
  const nextTarget = h('span', { class: 'sp-next__target' });
  const nextLine = h('span', { class: 'sp-next__line' });
  const nextEl = h('div', { class: 'sp-next', hidden: true }, nextFig,
    h('div', { class: 'sp-next__text' }, nextOver, nextName, nextTarget, nextLine));

  // ---- the Done block (one button for every kind but a timed set's), the timer and Done early ----
  const countRing = ringSvg(88, 8);
  const countNum = h('b', { class: 'u-num' });
  const countEl = h('span', { class: 'ring sp-done__ring', 'aria-hidden': 'true' }, countRing.el,
    h('span', { class: 'ring__center' }, countNum));
  const doneCap = h('span', { class: 'sp-done__cap' });
  const doneNum = h('b', { class: 'sp-done__num u-num' });
  const doneUnit = h('span', { class: 'sp-done__unit' });
  const doneSide = h('span', { class: 'sp-done__side', hidden: true });
  const doneFig = h('span', { class: 'sp-done__count', 'aria-hidden': 'true' }, doneNum, doneUnit, doneSide);
  const doneIcon = icon('check', 'sp-done__ic');
  const doneText = h('span', { class: 'sp-done__text' });
  const doneLabel = h('span', { class: 'sp-done__label' }, doneIcon, doneText);
  const doneBar = h('span', { class: 'sp-done__bar', 'aria-hidden': 'true', hidden: true }, h('i'));
  const doneBtn = h('button', { class: 'sp-done', type: 'button' }, countEl,
    h('span', { class: 'sp-done__main' }, doneCap, doneFig), doneLabel, doneBar);
  const timerNum = h('b', { class: 'sp-timer__num u-num', 'aria-hidden': 'true' });
  const timerBar = h('span', { class: 'sp-timer__bar', 'aria-hidden': 'true' }, h('i'));
  const timerLine = h('p', { class: 'sp-timer__line', hidden: true });   // 3.5.2 (P2) "0:30 · last time 0:30"
  // 3.6 (D52): − and + around a timed set's countdown, as around a rest's ring
  const workMinus = h('button', { class: 'sp-timer__adj', type: 'button', dataset: { fk: 'work-minus' } });
  const workPlus = h('button', { class: 'sp-timer__adj', type: 'button', dataset: { fk: 'work-plus' } });
  const timerRow = h('div', { class: 'sp-timer__row' }, workMinus, timerNum, workPlus);
  // 3.6: after − / +, "0:45 instead of 0:30 for the next sets?" [Yes], in the box (landscape keeps Done early beside it)
  const workKeepText = h('span', { class: 'sp-keep__text' });
  const workKeepBtn = h('button', { class: 'btn btn--sm sp-keep__btn', type: 'button', dataset: { fk: 'work-keep' } });
  const workKeepEl = h('div', { class: 'sp-workkeep', role: 'group', hidden: true }, workKeepText, workKeepBtn);
  const timerBox = h('div', { class: 'sp-timer', role: 'timer', hidden: true }, timerRow, timerBar, timerLine, workKeepEl);
  const earlyBtn = h('button', { class: 'btn sp-early', type: 'button', hidden: true });
  const actEl = h('div', { class: 'sp-act' }, doneBtn, timerBox, earlyBtn);

  // ---- controls ----
  const ctlBtn = (id, ic) => {
    const label = h('span', { class: 'sp-ctl__label' });
    const svg = icon(ic, id === 'pause' ? 'ic--fill' : '');
    const btn = h('button', { class: `sp-ctl__btn sp-ctl__btn--${id}`, type: 'button', dataset: { ctl: id } }, svg, label);
    return { btn, label, svg, model: null };
  };
  const backC = ctlBtn('back', 'skip-back');
  const pauseC = ctlBtn('pause', 'pause');
  const skipC = ctlBtn('skip', 'skip-forward');
  const ctl = h('nav', { class: 'sp-ctl' }, backC.btn, pauseC.btn, skipC.btn);

  const h1 = h('h1', { class: 'u-sr' });
  const side = h('div', { class: 'sp-side' }, head, bar, card, notes, links, restEl, keepEl, fixChip, didEl, nextEl, actEl,
    ctl);
  const el = h('div', { class: 'sp', dataset: { layout: 'portrait', screen: 'none', state: 'idle', tall: '1' } }, h1, stage, side);
  root.append(el);
  offs.push(() => el.remove());
  offs.push(() => { ring.destroy(); restRing.destroy(); countRing.destroy(); });

  // ---- layout: the frame's own size ----
  let layout = 'portrait';
  let size = { width: 390, height: 844, sub: 0 };
  function measure() {
    const w = root.clientWidth || globalThis.innerWidth || 390;
    const hgt = root.clientHeight || globalThis.innerHeight || 844;
    size = { width: w, height: hgt, sub: timeEl.clientWidth || 0 };
    setData(el, 'tall', hgt >= V.tallMinH ? '1' : '0');
    const next = frameLayout(size);
    if (next !== layout) {
      layout = next;
      figApplied = null;   // the short windows' still and the stage's play state follow the layout
    }
    setData(el, 'layout', layout);
  }
  if (typeof ResizeObserver === 'function') {
    let frame = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => { if (!dead) { measure(); render(); } });
    });
    ro.observe(root);
    offs.push(() => { ro.disconnect(); cancelAnimationFrame(frame); });
  } else {
    listen(globalThis, 'resize', () => { measure(); render(); });
  }

  // ---- the stage's figure (one moving figure at a time is figure.js's) ----
  let fig = null;           // { id, handle, ok, hold, label }
  let figApplied = null;    // 'start' | 'play' | 'freeze' as last applied
  let figKey = null;        // the step it was applied for (a new set starts at phase 0)
  let altFlip = false;      // an alternating item's every other loop
  let altTimer = 0;
  let mirrored = null;
  const stillMode = () => ctx.settings?.display?.figures === 'still';

  function dropFigure() {
    stopAlternation(true);
    if (fig) call(() => fig.handle.destroy(), 'figure destroy');   // before another mounts into the same element
    fig = null;
    figApplied = null;
    figKey = null;
    mirrored = null;
  }

  function applyMirror(sideR) {
    if (!fig) return;
    const on = !!sideR !== altFlip;
    if (mirrored === on) return;
    mirrored = on;
    call(() => fig.handle.mirror(on), 'figure mirror');
  }

  function stopAlternation(reset) {
    cancel(altTimer);
    altTimer = 0;
    if (reset) altFlip = false;
  }

  function startAlternation(step, sideR, pace = null) {
    stopAlternation(false);
    if (!fig?.ok || fig.hold || !isAlternating(step) || stillMode()) return;
    const tempo = isObj(pace) ? pace : exerciseById(step.ex)?.tempo;
    const periodMs = tempo ? (Number(tempo.down) + Number(tempo.up) + Number(tempo.hold)) * 1000 : 0;
    if (!(periodMs >= 500)) return;
    const loop = () => {
      altTimer = later(() => {
        if (!fig || figApplied !== 'play') return;
        altFlip = !altFlip;
        applyMirror(sideR);
        call(() => fig.handle.setPhase(0), 'figure phase');   // the next loop starts on the other side, in step
        loop();
      }, periodMs);
    };
    loop();
  }

  function syncFigure(st, m) {
    const s = isObj(m.stage) ? m.stage : {};
    const figId = typeof s.fig === 'string' && s.fig ? s.fig : null;
    const mode = figureMode(m, layout);
    if (!figId || mode === null) {
      if (fig) dropFigure();
      figEl.replaceChildren();
      show(stageNone, false);
      return;
    }
    const label = str(s.label) || str(m.stageLabel);
    if (!fig || fig.id !== figId) {
      dropFigure();
      const info = figureInfo(figId);
      const handle = mountFigure(figEl, figId, { mode: stillMode() ? 'still' : 'animated',
        tempo: isObj(s.tempo) ? s.tempo : exerciseById(s.ex)?.tempo ?? null, label });
      fig = { id: figId, handle, ok: !!info, hold: info?.hold === true, label };
      show(stageNone, !info);
    } else if (label && fig.label !== label) {
      fig.label = label;
      figEl.querySelector('[role="img"]')?.setAttribute('aria-label', label);
    }
    const sideR = s.mirror === true;
    const key = `${st?.index ?? 0}`;
    if (mode === 'play') {
      if (figApplied !== 'play' || figKey !== key) {
        // 4.17.0: a pose the figure already moved into during the short rest before it goes on (no jump back)
        if (!(figApplied === 'play' && isHoldTempo(s.tempo)) && (figKey !== key || figApplied !== 'freeze')) {
          // a new set (or after its start pose): from the start
          altFlip = false;
          call(() => fig.handle.setPhase(0), 'figure phase');
        }
        applyMirror(sideR);
        call(() => fig.handle.play(), 'figure play');
        figApplied = 'play';
        figKey = key;
        startAlternation(st?.step, sideR, s.tempo);   // 4.4: your own exercise's pace too
      }
    } else if (mode === 'freeze') {
      if (figApplied !== 'freeze') {
        stopAlternation(false);
        call(() => fig.handle.pause(), 'figure pause');   // mid-rep, as Pause should
        if (figApplied === null || figApplied === 'start') call(() => fig.handle.setPhase(0), 'figure phase');
        figApplied = 'freeze';
        figKey = key;
      }
      applyMirror(sideR);
    } else {
      if (figApplied !== 'start' || figKey !== key) {
        stopAlternation(true);
        call(() => fig.handle.pause(), 'figure pause');
        call(() => fig.handle.setPhase(0), 'figure phase');   // the start pose (get-ready, rests, a lead-in, a wait)
        figApplied = 'start';
        figKey = key;
      }
      applyMirror(sideR);
    }
  }

  // ---- the next-up card's picture: it moves (3.4; a still under "Moving pictures: Still" or reduced motion) ----
  let nextFigKey = null;
  let nextHandle = null;
  function dropNextFig() {
    if (nextHandle) call(() => nextHandle.destroy(), 'next figure destroy');
    nextHandle = null;
    nextFigKey = null;
  }
  function syncNextFig(n) {
    const figId = typeof n?.fig === 'string' && n.fig ? n.fig : null;
    const moving = !!figId && !stillMode() && !reducedMotion();
    const key = figId ? `${figId}|${n.mirror === true}|${moving}` : '';
    if (key === nextFigKey) return;
    dropNextFig();
    nextFigKey = key;
    if (moving) {
      nextHandle = call(() => mountFigure(nextFig, figId, { mode: 'animated', tempo: isObj(n.tempo) ? n.tempo : null,
        mirror: n.mirror === true, playing: true }), 'next figure') ?? null;
      if (nextHandle) return;
    }
    const svg = figId ? stillFigure(figId, { pose: 'start', mirror: n.mirror === true }) : null;
    nextFig.replaceChildren(svg ?? icon('dumbbell'));
  }

  /** 3.4: the next exercise large, moving (a tap on the next-up card's picture); it closes when the rest ends. */
  function openNextZoom() {
    const n = isObj(lastModel?.nextUp) ? lastModel.nextUp : null;
    const figId = typeof n?.fig === 'string' && n.fig ? n.fig : null;
    if (!figId || sheets.has('zoom')) return;
    const host = h('div', { class: 'sp-zoom__fig' });
    const howTo = h('button', { class: 'btn btn--xl', type: 'button' }, t('sp.menu.howTo'));
    let handle = null;
    let close = () => {};
    close = sheet(h('div', { class: 'sp-zoom' }, host,
      str(n.target) ? h('p', { class: 'sp-zoom__target u-num' }, str(n.target)) : null), {
      title: str(n.name), cls: 'sheet--sp-zoom', actions: [howTo],
      onClose: () => {
        if (handle) call(() => handle.destroy(), 'zoom figure destroy');
        handle = null;
        untrack('zoom', close);
      },
    });
    handle = call(() => mountFigure(host, figId, { mode: stillMode() ? 'still' : 'animated',
      tempo: isObj(n.tempo) ? n.tempo : null, mirror: n.mirror === true, playing: true, name: str(n.name) }),
      'zoom figure') ?? null;
    howTo.addEventListener('click', () => {
      close('pick');
      if (n.ex) track('exercise', call(() => openExerciseSheet(ctx, n.ex, { context: 'player' }), 'exercise sheet'));
    });
    track('zoom', close);
  }

  // ---- landscape: a card over the stage's foot (a rest's next-up card, the get-ready's lines, the "what you did" row of
  // a set that ended while away) — the figure stands above it, whole: --sp-foot is the card's height (css/player.css),
  // measured only when the card, its words or the frame change
  let footKey = '';
  function syncFoot() {
    const cards = el.dataset.screen === 'rest' ? [nextEl] : [notes, didEl];   // a rest's did row stays in the column
    const over = layout === 'landscape' ? cards.find((x) => !x.hasAttribute('hidden')) ?? null : null;
    const key = over ? `${size.width}x${size.height}|${over.className}|${over.textContent}` : '';
    if (key === footKey) return;
    footKey = key;
    setVar(el, '--sp-foot', over ? `${Math.ceil(over.offsetHeight || 0)}px` : '0px');
  }

  // ---- the controls' labels: one word never split (2.10.7) ----
  // a word wider than its button ("Überspringen" in a 76 px button at 360 px) shrinks the label until it fits, to
  // V.labelMinPx at least; measured only when a label's words or the frame change
  const labelKeys = new WeakMap();
  function fitLabels() {
    for (const c of [backC, pauseC, skipC]) {
      const label = c.label;
      const key = `${size.width}x${size.height}|${layout}|${label.textContent}`;
      if (labelKeys.get(label) === key) continue;
      labelKeys.set(label, key);
      label.style.removeProperty('font-size');
      label.classList.remove('is-squeezed');
      const room = label.clientWidth;
      const need = label.scrollWidth;
      if (!room || need <= room + 1) continue;
      const base = parseFloat(globalThis.getComputedStyle?.(label)?.fontSize) || 12;
      const px = Math.max(V.labelMinPx, Math.floor((base * room / need) * 10) / 10);
      label.style.fontSize = `${px}px`;
      if (label.scrollWidth > label.clientWidth + 1) label.classList.add('is-squeezed');
    }
  }

  // ---- the bar ----
  let barSegs = [];
  let barSig = '';
  function syncBar(st, m) {
    const work = steps.filter((s) => isObj(s) && s.kind === 'work');
    if (barSegs.length !== work.length) {
      barSegs = work.map(() => h('i', { class: 'sp-bar__seg' }));
      bar.replaceChildren(...barSegs);
      setData(bar, 'many', work.length > 48 ? '1' : '0');
      barSig = '';
    }
    const sig = `${st.seq}|${st.doneSets}|${st.index}|${st.phase}`;
    if (sig !== barSig) {
      barSig = sig;
      const states = barSegments(steps, call(() => engine.sets, 'sets') ?? [], st);
      states.forEach((s, i) => { if (barSegs[i] && barSegs[i].dataset.s !== s) barSegs[i].dataset.s = s; });
    }
    const cur = barSegs.find((x) => x.dataset.s === 'current');
    if (cur) setVar(cur, '--p', frac(m.bar?.fill));
  }

  // ---- render ----
  let lastSt = null;
  let lastModel = null;
  let lastAriaAt = -Infinity;
  let strengthCount = null;   // the rider's saved workouts: "Keep this screen on" for the first three, the safety line
  let fixing = false;         // the pop-up view's Fix chip is open
  let count = null;           // 2.10.6: { index, seq, reps } — the reps set before Done on the rep set showing
  let stillThere = false;     // the engine's 600 s 'long-pause' came during this pause
  let lastAwayAt = null;      // the away whose toast showed (the model's away.at)
  let pausedSheet = null;
  let kcalKey = '';
  let kcal = null;

  function modelOf(st) {
    const paused = st?.state === 'paused';
    let sets = null;
    if (paused) {
      sets = call(() => engine.sets, 'sets') ?? null;
      const key = `${st.seq}|${st.doneSets}`;
      if (key !== kcalKey) {
        kcalKey = key;
        const sum = call(() => summarizeStrength({ workout, sets }, { profile: ctx.settings?.profile ?? null }), 'summary');
        kcal = isNum(sum?.kcal) ? sum.kcal : null;
      }
    }
    const firstFew = isNum(strengthCount) && strengthCount < V.keepOnWorkouts;
    const model = call(() => live.playerModel(st, {
      units: units(), width: size.width, height: size.height, landscape: layout === 'landscape',
      subWidth: size.sub || undefined, workout, workoutName: workoutName(workout),
      figures: ctx.settings?.display?.figures === 'still' ? 'still' : 'animated', reducedMotion: reducedMotion(),
      // 3.5: said once — when the screen lock was refused its toast says it (app.js wakeRefusedToast), not this line
      keepOn: firstFew && ctx.wake?.refused !== true, safety: strengthCount === 0, voice: ctx.settings?.feedback?.voice === true,
      sets, kcal, stillThere, pace: ctx.train?.pace ?? null,   // 2.5.0 "0:12 ahead"
      count,   // 2.10.6: playerModel keeps it only on the rep set it was set on
      keep: st?.phase === 'rest' ? call(() => engine.restKeep?.() ?? null, 'restKeep') ?? null : null,   // 3.4
      // 3.6: a timed set's − / + and its "Keep it"; the seconds of − and + (Settings › Strength › − and + buttons)
      workKeep: st?.phase === 'work' || st?.phase === 'rest'
        ? call(() => engine.workKeep?.() ?? null, 'workKeep') ?? null : null,
      adjustSec: ctx.settings?.strength?.adjustSec,
    }), 'playerModel');
    return isObj(model) ? model : {};
  }

  function render() {
    if (dead) return;
    const st = stats();
    if (!st) return;
    // saved or discarded: the last frame ("Workout done", the paused sheet's "Saving…") stays until the route changes
    if (!isLive(st.state) && isLive(lastSt?.state)) return;
    lastSt = st;
    if (st.count !== steps.length || (isLive(st.state) && !steps.length)) {
      steps = call(() => engine.steps, 'steps') ?? [];
      workout = call(() => engine.workout, 'workout') ?? workout;
    }
    const m = modelOf(st);
    lastModel = m;
    const phase = typeof m.phase === 'string' ? m.phase : 'none';
    const focused = globalThis.document?.activeElement ?? null;   // before it is hidden: the browser drops it then
    const moved = el.dataset.screen !== phase;
    setData(el, 'screen', phase);
    setData(el, 'state', str(m.state) || st.state);
    setText(h1, str(m.h1));
    renderHeader(m);
    syncBar(st, m);
    syncFigure(st, m);
    renderStage(m);
    renderCard(m, phase);
    renderRest(m);
    renderDid(m);
    renderNext(m);
    syncFoot();
    renderAct(m);
    renderControls(m);
    fitLabels();
    keepFocus(focused, moved);
    syncPaused(st, m);
    const now = Date.now();
    if (now - lastAriaAt >= V.ariaMs) {
      lastAriaAt = now;
      setAttr(card, 'aria-label', str(m.cardLabel));
      setAttr(restRingEl, 'aria-label', str(m.restLabel));
    }
    // the away's toast (6 s), once per return: the model's `at` tells one away from the next
    const away = isObj(m.away) ? m.away : null;
    if (away && st.state === 'running' && str(away.notice)) {
      const at = isNum(away.at) && away.at > 0 ? away.at : `${away.gapSec}|${st.index}`;
      if (at !== lastAwayAt) {
        lastAwayAt = at;
        toast(str(away.notice), { duration: 6000 });
      }
    }
  }

  /** 4.17.1 (nextFocus): the focus never falls off the player between a set and its rest. */
  let putOn = null;   // the control it was put on here
  function keepFocus(focused, moved) {
    if (focused !== putOn) putOn = null;
    const gone = (x) => !!x.closest('[hidden]');
    const button = !!focused && el.contains(focused) && focused.tagName === 'BUTTON' && !overlayOpen();
    const to = nextFocus({ button, hidden: button && gone(focused), disabled: button && focused.disabled,
      put: button && focused === putOn, moved }, [doneBtn, earlyBtn, skipC.btn].map((x) => ({ el: x, on: !gone(x) && !x.disabled })));
    if (!to || to === focused) return;
    putOn = to;
    to.focus({ preventScroll: true });
  }

  function renderHeader(m) {
    const hd = isObj(m.header) ? m.header : {};
    setText(clockEl, str(hd.clock));
    setText(subEl, str(hd.sub));
    show(subEl, !!str(hd.sub));
    setAttr(timeEl, 'aria-label', [str(hd.clockLabel), str(hd.sub)].filter(Boolean).join('. '));
    ring.update(clamp01(hd.progress));
    setAttr(ringEl, 'aria-label', str(hd.progressLabel));
    setAttr(moreBtn, 'aria-label', str(hd.menuLabel) || null);
    const hr = isObj(hd.hr) ? hd.hr : null;
    show(hrEl, !!hr);
    if (hr) {
      setText(hrNum, str(hr.text));
      setAttr(hrEl, 'aria-label', str(hr.aria));
      setData(hrEl, 'zone', isNum(hr.zone) ? hr.zone : 0);
    }
  }

  function renderStage(m) {
    const s = isObj(m.stage) ? m.stage : {};
    const done = s.done === true || m.phase === 'done';
    show(stage, done || s.show === true);
    show(endMark, done);
    if (done) setText(endText, str(m.title));
    stage.classList.toggle('is-target', !!s.tap && m.state === 'running');
  }

  function renderCard(m, phase) {
    setText(overEl, str(m.overline));
    show(overEl, !!str(m.overline));
    setText(nameEl, str(m.title));
    show(nameEl, !!str(m.title));   // "Workout done" on the stage where it is large (css/player.css), here elsewhere
    const tag = isObj(m.sideTag) ? m.sideTag : null;   // 3.4
    setText(sideTagEl, str(tag?.text));
    setData(sideTagEl, 'side', str(tag?.kind) || 'none');
    show(sideTagEl, !!str(tag?.text));
    // the Done block says the reps itself, so a rep set says its load alone here (4.16.1); the get-ready and a set
    // waiting for Start say both; 3.5.2 (P2): a timed set counting down says it under its countdown, with its last
    // time (the timer's line)
    const target = ['reps', 'auto'].includes(phase) ? str(m.load) : phase === 'timed' ? '' : str(m.target);
    setText(targetEl, target);
    show(targetEl, !!target);
    setText(lastEl, str(m.last));
    show(lastEl, !!str(m.last) && phase !== 'timed');
    const r = isObj(m.ready) ? m.ready : null;
    setText(keepOnText, str(r?.keepOn));
    show(keepOnEl, !!str(r?.keepOn));
    setText(safetyText, str(r?.safety));
    show(safetyEl, !!str(r?.safety));
    show(notes, !!str(r?.keepOn) || !!str(r?.safety));
    show(links, !!r);
    if (r) {
      setText(optionsText, str(r.options));
      setText(voiceText, str(r.voice?.label));
      setText(voiceValue, str(r.voice?.value));
      voiceBtn.setAttribute('aria-checked', String(r.voice?.on === true));
    }
  }

  function renderRest(m) {
    const r = isObj(m.rest) ? m.rest : null;
    show(restEl, !!r);
    const k = isObj(r?.keep) ? r.keep : null;   // 3.4
    show(keepEl, !!k);
    if (k) {
      setText(keepText, str(k.text));
      setText(keepBtn, str(k.label));
      setAttr(keepBtn, 'aria-label', `${str(k.text)} ${str(k.label)}`);
    }
    if (!r) return;
    setText(restNum, str(m.big) || str(m.countdown?.text));
    restRing.update(clamp01(m.countdown?.frac));
    for (const [btn, b] of [[minusBtn, r.minus], [plusBtn, r.plus]]) {
      setText(btn, str(b?.label));
      setAttr(btn, 'aria-label', str(b?.aria) || str(b?.label));
      setDisabled(btn, b?.enabled === false || !b?.action);
    }
  }

  function renderDid(m) {
    const d = isObj(m.did) ? m.did : null;
    const chip = !!d && !!str(d.fixLabel);
    show(fixChip, chip);
    if (chip) setText(fixText, str(d.fixLabel));
    if (!d && fixing) {
      fixing = false;
      fixChip.setAttribute('aria-expanded', 'false');
    }
    el.classList.toggle('is-fixing', chip && fixing);
    show(didEl, !!d && (!chip || fixing));
    if (!d) return;
    setText(didTitle, str(d.line));
    setText(didVal, str(d.text));
    const unit = d.skipped === true ? str(d.skippedLabel) : str(d.unit);
    setText(didUnit, unit);
    show(didUnit, !!unit);
    setAttr(didMinus, 'aria-label', str(d.less?.aria));
    setAttr(didPlus, 'aria-label', str(d.more?.aria));
    setDisabled(didMinus, d.less?.enabled === false);
    setDisabled(didPlus, d.more?.enabled === false);
    setText(didLoadText, str(d.load));
    show(didLoad, !!str(d.load));
    setAttr(didEl, 'aria-label', str(d.line));
    setData(didEl, 'status', str(d.status) || 'done');
  }

  function renderNext(m) {
    const n = isObj(m.nextUp) ? m.nextUp : null;
    show(nextEl, !!n);
    if (!n) {
      if (nextHandle) dropNextFig();   // 3.4: a moving picture stops with its card…
      if (sheets.has('zoom')) call(() => sheets.get('zoom')('done'), 'zoom close');   // …and its large view
      return;
    }
    syncNextFig(n);
    setAttr(nextFig, 'aria-label', str(n.zoom) || null);
    setText(nextOver, str(n.overline));
    setText(nextName, str(n.name));
    setText(nextTarget, str(n.target));
    show(nextTarget, !!str(n.target));
    // one line ("Next: Push-up · 10 reps") in the short windows and the pop-up view
    const line = call(() => live.nextText(lastSt?.next ?? null, { units: units(), workout }), 'nextText');
    setText(nextLine, str(line) || [str(n.name), str(n.target)].filter(Boolean).join(' · '));
  }

  function renderAct(m) {
    const d = isObj(m.done) ? m.done : null;
    const kind = str(d?.kind);
    const timer = kind === 'doneEarly';
    show(actEl, !!d);
    show(doneBtn, !!d && !timer);
    show(timerBox, timer);
    show(earlyBtn, timer);
    const tb = timer && isObj(m.timed) ? m.timed : null;   // 3.6
    const wk = isObj(tb?.keep) ? tb.keep : null;
    show(workKeepEl, !!wk);
    if (wk) {
      setText(workKeepText, str(wk.text));
      setText(workKeepBtn, str(wk.label));
      setAttr(workKeepBtn, 'aria-label', `${str(wk.text)} ${str(wk.label)}`);
    }
    for (const [btn, b] of [[workMinus, tb?.minus], [workPlus, tb?.plus]]) {
      show(btn, !!b);
      setText(btn, str(b?.label));
      setAttr(btn, 'aria-label', str(b?.aria) || str(b?.label));
      setDisabled(btn, !b || b.enabled === false || !b.action);
    }
    if (!d) return;
    if (timer) {
      setText(timerNum, str(d.value));
      setVar(timerBar, '--p', frac(1 - clamp01(d.countdown?.frac)));
      setText(timerLine, str(m.timerLine));
      show(timerLine, !!str(m.timerLine));
      setText(earlyBtn, str(d.label));
      setAttr(earlyBtn, 'aria-label', str(d.aria) || str(d.label));
      setDisabled(earlyBtn, d.enabled === false || !d.action);
      setAttr(timerBox, 'aria-label', str(d.value));
      return;
    }
    setData(doneBtn, 'kind', kind || 'done');
    doneBtn.classList.toggle('sp-done--primary', d.primary === true);
    const ringKind = kind === 'startNow';
    show(countEl, ringKind);
    if (ringKind) {
      setText(countNum, str(d.value));
      countRing.update(clamp01(d.countdown?.frac));
    }
    setText(doneCap, str(d.caption));
    show(doneCap, !!str(d.caption));
    const value = ringKind ? '' : str(d.value);
    setText(doneNum, value);
    show(doneNum, !!value);
    setText(doneUnit, str(d.unit));
    show(doneUnit, !!str(d.unit));
    setText(doneSide, str(d.side));
    show(doneSide, !!str(d.side));
    show(doneFig, !!value || !!str(d.unit) || !!str(d.side));
    setText(doneText, str(d.label));
    const ic = { done: 'check', endNow: 'check', timeUp: 'check', start: 'play', startNow: 'skip-forward',
      switch: 'skip-forward' }[kind] ?? null;
    show(doneIcon, !!ic);
    if (ic) setIcon(doneIcon, ic);
    doneIcon.classList.toggle('ic--fill', ic === 'play');
    const bar = kind === 'endNow' || kind === 'switch';
    show(doneBar, bar);
    if (bar) setVar(doneBar, '--p', frac(kind === 'switch' ? d.countdown?.frac : 1 - clamp01(d.countdown?.frac)));
    setAttr(doneBtn, 'aria-label', str(d.aria) || str(d.label));
    setDisabled(doneBtn, d.enabled === false || !d.action);
  }

  function renderControls(m) {
    const list = Array.isArray(m.buttons) ? m.buttons.filter(isObj) : [];
    const byId = (ids) => list.find((b) => ids.includes(b.id)) ?? null;
    for (const [c, ids] of [[backC, ['back']], [pauseC, ['pause', 'resume']], [skipC, ['skip']]]) {
      const b = byId(ids);
      c.model = b;
      setText(c.label, str(b?.label));
      setAttr(c.btn, 'aria-label', str(b?.aria) || str(b?.label) || null);
      setDisabled(c.btn, !b || b.enabled === false || !b.action);
    }
    setIcon(pauseC.svg, pauseC.model?.id === 'resume' ? 'play' : 'pause');
  }

  // ---- actions: what the model says a tap does, on ctx.strength ----
  /** Run a PlayerModel action on the engine, then draw at once. */
  function act(action, arg) {
    if (!PLAYER_ACTIONS.includes(action) || typeof engine?.[action] !== 'function') return undefined;
    const out = call(() => (arg === undefined ? engine[action]() : engine[action](arg)), action);
    render();
    return out;
  }

  const tapDone = dom.tapGuard(() => {
    const d = lastModel?.done;
    if (!isObj(d) || d.enabled === false || !d.action) return;
    act(d.action, d.arg);
  }, V.tapMs);
  // the stage is the same Done target behind the same 600 ms debounce: a double tap that lands once on the block and
  // once on the stage logs one set (a tap on a stage that is no target leaves the debounce alone)
  const tapStage = () => { if (stageIsDone(lastModel)) tapDone(); };
  const control = (c) => dom.tapGuard(() => {
    const b = c.model;
    if (!b || b.enabled === false || !b.action) return;
    const before = stats();
    const workSet = c === skipC && ['lead', 'reps', 'auto', 'timed', 'waiting'].includes(lastModel?.phase);
    act(b.action, b.arg);
    if (workSet) offerUndo(before);
  }, V.tapMs);
  const tapBack = control(backC);
  const tapPause = control(pauseC);
  const tapSkip = control(skipC);
  const adjust = (which) => dom.tapGuard(() => {
    const b = lastModel?.rest?.[which];
    if (isObj(b) && b.enabled !== false && b.action) act(b.action, b.arg);
  }, V.adjustTapMs);

  /** The 6 s Undo of a skipped set (the model's undo, after the skip). */
  function offerUndo(before) {
    const u = lastModel?.undo;
    if (!isObj(u) || !isNum(u.until) || u.until === before?.undo?.until) return;
    toast(str(u.text), { duration: Math.max(1500, Math.min(6000, isNum(u.leftMs) ? u.leftMs : 6000)),
      action: { label: str(u.label), onClick: () => act(u.action || 'undoSkip') } });
  }

  function fixDid(delta) {
    const d = lastModel?.did;
    if (!isObj(d) || lastModel?.state !== 'running') return;
    const step = isNum(d.step) && d.step > 0 ? d.step : 1;
    const value = Math.min(isNum(d.max) ? d.max : 200, Math.max(isNum(d.min) ? d.min : 0, (isNum(d.value) ? d.value : 0) + delta * step));
    if (d.now === true) {
      // 2.10.6: a rep set not logged yet — Done logs this number (the model's done.arg)
      const st = lastSt;
      if (isObj(st) && isNum(st.index) && isNum(st.seq)) count = { index: st.index, seq: st.seq, reps: value };
    } else {
      call(() => engine.fixLast(d.mode === 'time' ? { sec: value } : { reps: value }), 'fix');
    }
    render();
  }

  doneBtn.addEventListener('click', tapDone);
  earlyBtn.addEventListener('click', tapDone);
  stage.addEventListener('click', tapStage);
  backC.btn.addEventListener('click', tapBack);
  pauseC.btn.addEventListener('click', tapPause);
  skipC.btn.addEventListener('click', tapSkip);
  minusBtn.addEventListener('click', adjust('minus'));
  plusBtn.addEventListener('click', adjust('plus'));
  // 3.6: a timed set's − / + and its "Keep it"
  const adjustWork = (which) => dom.tapGuard(() => {
    const b = lastModel?.timed?.[which];
    if (isObj(b) && b.enabled !== false && b.action) act(b.action, b.arg);
  }, V.adjustTapMs);
  workMinus.addEventListener('click', adjustWork('minus'));
  workPlus.addEventListener('click', adjustWork('plus'));
  workKeepBtn.addEventListener('click', dom.tapGuard(() => {
    const k = lastModel?.timed?.keep;
    if (!isObj(k) || lastModel?.state !== 'running') return;
    const n = act('keepWork');
    if (isNum(n) && n > 0) toast(str(k.done));
  }, V.tapMs));
  // 3.4: Yes — the later rests take this one's length; 3.6: or the later timed sets the set's just done
  keepBtn.addEventListener('click', dom.tapGuard(() => {
    const k = lastModel?.rest?.keep;
    if (!isObj(k) || lastModel?.state !== 'running') return;
    const n = act(k.action === 'keepWork' ? 'keepWork' : 'keepRest');
    if (isNum(n) && n > 0) toast(str(k.done));
  }, V.tapMs));
  nextFig.addEventListener('click', () => openNextZoom());   // 3.4
  didMinus.addEventListener('click', () => fixDid(-1));
  didPlus.addEventListener('click', () => fixDid(1));
  didLoad.addEventListener('click', () => openLoadPicker());
  fixChip.addEventListener('click', () => {
    fixing = !fixing;
    fixChip.setAttribute('aria-expanded', String(fixing));
    render();
  });
  moreBtn.addEventListener('click', () => openMenu());
  optionsLink.addEventListener('click', () => openOptions());
  voiceBtn.addEventListener('click', () => {
    const on = ctx.settings?.feedback?.voice === true;
    call(() => ctx.saveSettings?.({ feedback: { voice: !on } }), 'voice');
    render();
  });

  // ---- sheets ----
  function openOptions() {
    let close = null;
    close = openWorkoutOptions(ctx, { onClose: () => untrack('options', close) });
    track('options', close);
  }

  /** The ⋯ menu: How to do this exercise · Workout options (· Discard workout, while paused). */
  function openMenu() {
    const m = lastModel ?? {};
    const ex = m.stage?.ex ?? m.ex ?? m.nextUp?.ex ?? null;
    const items = Array.isArray(m.pausedSheet?.menu) ? m.pausedSheet.menu
      : [{ id: 'howTo', label: t('sp.menu.howTo') }, { id: 'options', label: t('wopt.title') }];
    const icons = { howTo: 'info', options: 'settings', discard: 'trash' };
    let close = () => {};
    const rows = items.filter((it) => isObj(it) && (it.id !== 'howTo' || ex)).map((it) => {
      const b = h('button', { class: ['list-row', it.id === 'discard' && 'list-row--danger'], type: 'button' },
        icon(icons[it.id] ?? 'chevron-right', 'list-row__ic'),
        h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, str(it.label))));
      b.addEventListener('click', () => {
        close('pick');
        if (it.id === 'howTo') track('exercise', call(() => openExerciseSheet(ctx, ex, { context: 'player' }), 'exercise sheet'));
        else if (it.id === 'options') openOptions();
        else if (it.id === 'discard') askDiscard();
      });
      return b;
    });
    close = sheet(h('div', { class: 'list' }, rows), { label: str(m.header?.menuLabel) || null, cls: 'sheet--sp-menu',
      onClose: () => untrack('menu', close) });
    track('menu', close);
  }

  /** A sheet of choices: resolves the id picked, or null when it is dismissed (Back, the scrim). */
  function askChoice(q) {
    return new Promise((resolve) => {
      let picked = null;
      let close = () => {};
      const btns = (Array.isArray(q.buttons) ? q.buttons : []).map((b) => {
        const btn = h('button', { class: ['btn btn--xl', b.danger ? 'btn--danger' : b.id !== 'keep' && 'btn--primary'],
          type: 'button' }, str(b.label));
        btn.addEventListener('click', () => {
          picked = b.id;
          close('pick');
        });
        return btn;
      });
      close = sheet(str(q.body) ? h('p', { class: 'sheet__lead' }, str(q.body)) : [], {
        title: str(q.title), actions: btns, cls: 'sheet--sp-ask',
        initialFocus: btns[Math.max(0, q.buttons.findIndex((b) => !b.danger))],
        onClose: () => { untrack('ask', close); resolve(picked); },
      });
      track('ask', close);
    });
  }

  let finishing = false;
  /**
   * Save the workout (Hold to finish, "Finish and save"): `ask` puts the model's question first (nothing done yet:
   * Keep going · Discard; a short one: Discard · Save; else a completed hold saves at once); `answered` is the kind
   * the plain tap's dialog already asked. Saving is ctx.train.finish() (the summary opens), discarding
   * ctx.train.discard(). @returns {Promise<boolean>} the workout was saved or discarded
   */
  async function finishFlow({ answered = null } = {}) {
    if (finishing || !isLive(engine?.state)) return false;
    const q = finishQuestion(stats());
    let choice = answered === q.kind ? (q.kind === 'nothing' ? 'discard' : 'save') : null;
    if (!choice) {
      if (q.kind === 'save') choice = 'save';
      else choice = await askChoice(q);
    }
    if (!isLive(engine?.state)) return false;
    if (choice === 'discard') return (await ctx.train?.discard?.()) === true;
    if (choice !== 'save') return false;
    finishing = true;
    try {
      const id = await ctx.train?.finish?.();
      return typeof id === 'string' && id !== '';
    } catch (err) {
      console.error('[train] finish failed', err);
      return false;
    } finally {
      finishing = false;
    }
  }

  async function askDiscard() {
    const st = stats();
    const ok = await confirm({ title: t('sp.discard.title'), body: t('sp.discard.body', { time: fmtDuration(st?.clockSec ?? 0) }),
      okText: t('sp.discard.ok'), cancelText: t('sp.discard.keep'), danger: true });
    if (ok && isLive(engine?.state)) await ctx.train?.discard?.();
  }

  /** The paused sheet (base, not dismissible): drawn from the model's pausedSheet (strength-live.pausedModel). */
  function openPausedSheet() {
    const icTile = h('span', { class: 'pause__ic' }, icon('pause', 'ic--fill'));
    const title = h('h2', { class: 'pause__title' });
    const line = h('p', { class: 'pause__line' });
    const more = h('button', { class: 'icon-btn pause__more', type: 'button', 'aria-haspopup': 'dialog' }, icon('more'));
    const headEl = h('header', { class: 'pause__head sp-paused__head' }, icTile, h('div', null, title, line), more);
    const note = h('p', { class: 'dq sp-paused__note', hidden: true }, icon('info'), h('span'));
    const statsEl = h('div', { class: 'sofar sp-paused__stats' });
    const stillText = h('p');
    const stillSave = h('button', { class: 'btn btn--sm', type: 'button' });
    const stillCard = h('div', { class: 'card card--accent pause__still sp-paused__still', hidden: true }, stillText, stillSave);
    const resumeText = h('span');
    const resumeBtn = h('button', { class: 'btn btn--primary btn--xl', type: 'button' }, icon('play', 'ic--fill'), resumeText);
    const holdBtn = holdFinishButton(dom, lastModel?.pausedSheet?.hold?.label);
    const skipExBtn = h('button', { class: 'btn btn--text sp-paused__skip', type: 'button', hidden: true });
    const ask = { title: '', body: '', okText: '', cancelText: '', danger: false };
    let askKind = null;
    let cells = '';
    let downAt = -1;
    let askedAt = -1;
    const disposers = [];

    const update = (m) => {
      const p = isObj(m?.pausedSheet) ? m.pausedSheet : null;
      if (!p) return;
      setText(title, str(p.title));
      setText(line, str(p.sub));
      setText(note.lastChild, str(p.note));
      show(note, !!str(p.note));
      const rows = Array.isArray(p.stats) ? p.stats.filter(isObj) : [];
      const sig = rows.map((r) => `${r.id}|${r.label}|${r.value}`).join('/');
      if (sig !== cells) {
        cells = sig;
        statsEl.replaceChildren(...rows.map((r) => h('div', { class: 'stat', dataset: { stat: str(r.id) } },
          h('div', { class: 'stat__val' }, str(r.value)), h('div', { class: 'stat__label' }, str(r.label)))));
      }
      setText(resumeText, str(p.resume?.label));
      const sx = isObj(p.skipExercise) ? p.skipExercise : null;
      show(skipExBtn, !!sx);
      if (sx) {
        setText(skipExBtn, str(sx.label));
        setDisabled(skipExBtn, sx.enabled === false);
      }
      const still = isObj(p.still) ? p.still : null;
      show(stillCard, !!still);
      if (still) {
        setText(stillText, str(still.text));
        setText(stillSave, str(still.save));
      }
      // what a plain tap on Hold to finish asks (a completed hold asks only when nothing or too little is done)
      const q = finishQuestion(lastSt);
      askKind = q.kind;
      const ok = q.buttons.find((b) => b.id !== 'keep' && (q.kind === 'nothing' ? b.id === 'discard' : b.id === 'save'));
      const keep = q.buttons.find((b) => b.id === 'keep');
      Object.assign(ask, { title: str(q.title), body: str(q.body), okText: str(ok?.label), danger: q.kind === 'nothing',
        cancelText: str(keep?.label) || t('sp.keepGoing') });
    };

    resumeBtn.addEventListener('click', () => {
      const r = lastModel?.pausedSheet?.resume;
      if (r?.action) tapResume(r.action);
    });
    more.addEventListener('click', () => openMenu());
    stillSave.addEventListener('click', dom.tapGuard(() => { finishFlow(); }, 1000));
    skipExBtn.addEventListener('click', dom.tapGuard(() => {
      const sx = lastModel?.pausedSheet?.skipExercise;
      if (!isObj(sx) || sx.enabled === false) return;
      const n = act(sx.action || 'skipExercise');
      if (isNum(n) && n > 0) {
        const u = lastModel?.undo;
        toast(t('sp.skippedSets', { n }), { duration: Math.max(1500, Math.min(6000, isNum(u?.leftMs) ? u.leftMs : 6000)),
          action: { label: t('common.undo'), onClick: () => act('undoSkip') } });
      }
    }, V.tapMs));
    // A plain tap (or Enter) reaches holdButton's click and its dialog, which this click marks; a completed hold
    // swallows its click and comes straight to onDone, so it asks its own question when nothing or too little is done.
    holdBtn.addEventListener('pointerdown', () => { downAt = performance.now(); askedAt = -1; });
    holdBtn.addEventListener('click', () => { askedAt = performance.now(); });
    disposers.push(dom.holdButton(holdBtn, {
      ms: V.holdMs,
      confirm: ask,
      onDone: () => finishFlow({ answered: askedAt > downAt ? askKind : null }),
    }));
    update(lastModel);
    let close = () => {};
    close = sheet([headEl, note, statsEl, stillCard], {
      dismissible: false, base: true, cls: 'sheet--pause sheet--sp-paused', actions: [resumeBtn, holdBtn, skipExBtn],
      initialFocus: resumeBtn,
      onClose: () => {
        for (const off of disposers.splice(0)) call(off, 'hold dispose');
        if (pausedSheet?.close === close) pausedSheet = null;
        untrack('paused', close);
        el.classList.remove('is-dim');
      },
    });
    // A double tap on Pause: its second tap lands where this sheet opens ("Skip this exercise" lies over the Pause
    // control, Hold to finish or Resume while it slides in) — the sheet takes no press until it has settled.
    const openedAt = performance.now();
    const early = (ev) => {
      if (sheetSettled(openedAt, performance.now())) return;
      ev.preventDefault();
      ev.stopPropagation();
    };
    const panel = headEl.closest?.('.sheet') ?? null;
    for (const type of ['pointerdown', 'click']) {
      panel?.addEventListener(type, early, { capture: true });
      disposers.push(() => panel?.removeEventListener(type, early, { capture: true }));
    }
    pausedSheet = { close, update };
    track('paused', close);
    el.classList.add('is-dim');
  }
  const tapResume = dom.tapGuard((action) => act(action), V.tapMs);

  function syncPaused(st, m) {
    const want = st.state === 'paused' && isObj(m.pausedSheet);
    if (want && !pausedSheet) openPausedSheet();
    else if (!want && pausedSheet) {
      const { close } = pausedSheet;
      pausedSheet = null;
      close('resumed');
    } else if (want) pausedSheet.update(m);
  }

  /**
   * The weight or band of the set just done (the "what you did" chip): what strength-live's loadChoices() offers —
   * the rider's own of the kind the exercise holds (mini-bands, kettlebells), a band logged as { level, colour }; a
   * change carries to the later sets.
   */
  function openLoadPicker() {
    const st = stats();
    const e = isObj(st?.last) ? st.last : null;
    const d = lastModel?.did;
    if (!e || !isObj(d)) return;
    const lib = call(() => ctx.library?.get?.(), 'library') ?? null;
    const offer = call(() => live.loadChoices(e, { equipment: lib?.equipment ?? null, workout, units: units() }),
      'load choices') ?? null;
    if (!isObj(offer)) return;
    let close = () => {};
    let changed = null;   // 4.16.1: the weight − / + made and nothing picked yet
    const logged = call(() => engine.sets?.length, 'sets');
    const fix = (what) => {
      changed = null;
      call(() => engine.fixLast(what), 'fix load');
    };
    const pick = (what) => {
      fix(what);
      close('pick');
      render();
    };
    const chips = (list, attrs = {}) => {
      const out = (Array.isArray(list) ? list : []).filter(isObj).map((c) => {
        const b = h('button', { class: 'chip', type: 'button', aria: { pressed: String(c.pressed === true) } },
          str(c.label));
        b.addEventListener('click', () => pick(c.what));
        return b;
      });
      return out.length ? h('div', { class: 'chips chips--wrap', ...attrs }, out) : null;
    };
    let body;
    if (offer.kind === 'band' || offer.kind === 'miniband') {
      body = h('div', { class: 'stack sp-load' }, chips(offer.own), chips(offer.levels, { role: 'group' }));
    } else {
      const step = [0.5, 1, 2.5].includes(ctx.settings?.strength?.weightStep) ? ctx.settings.strength.weightStep : 1;
      let kg = isNum(offer.kg) ? offer.kg : 0;
      const pair = offer.pair === true;
      const val = h('b', { class: 'num-stepper__value u-num' });
      const change = (to) => { kg = Math.min(200, Math.max(0, Math.round(to * 100) / 100)); changed = { kg }; paint(); };
      const paint = () => setText(val, live.targetText({ reps: null, sec: null, kg, band: null, pair },
        { units: units() }));
      const minus = h('button', { class: 'num-stepper__btn', type: 'button', 'aria-label': t('sp.sr.lessLoad') },
        icon('minus'));
      const plus = h('button', { class: 'num-stepper__btn', type: 'button', 'aria-label': t('sp.sr.moreLoad') },
        icon('plus'));
      minus.addEventListener('click', () => change(kg - step));
      plus.addEventListener('click', () => change(kg + step));
      paint();
      const save = h('button', { class: 'btn btn--primary btn--xl', type: 'button' }, t('common.done'));
      save.addEventListener('click', () => pick({ kg }));
      body = h('div', { class: 'stack sp-load' }, chips(offer.own),
        h('div', { class: 'num-stepper' }, minus, val, plus), save);
    }
    close = sheet(body, { title: str(d.line), cls: 'sheet--sp-load', onClose: (reason) => {
      untrack('load', close);
      // 4.16.1: Back, a swipe and a tap outside keep the changed weight, as the reps' − / + do at once; not when the
      // page closed the sheet, nor when another set was logged behind it
      if (changed === null || dead || !LOAD_KEEPS.includes(reason)) return;
      if (call(() => engine.sets?.length, 'sets') !== logged) return;
      fix(changed);
      render();
    } });
    track('load', close);
  }

  // ---- Back (UX §7.11): never leaves a live workout ----
  let backSheet = null;
  function onBack() {
    if (dom.closeTopOverlay?.()) return;
    if (engine?.state === 'running') openBackSheet();
    else if (engine?.state === 'paused') toast(t('sp.pausedToast'));
  }
  function openBackSheet() {
    if (backSheet) return;
    const keep = h('button', { class: 'btn', type: 'button' }, t('sp.keepGoing'));
    const pause = h('button', { class: 'btn', type: 'button' }, t('sp.backPause'));
    let close = null;
    // no history entry: it opens without a tap; its buttons, the scrim, Esc and the next Back close it
    close = sheet(h('p', { class: 'sheet__lead' }, t('sp.backBody')), {
      title: t('sp.backTitle'), actions: [keep, pause], initialFocus: keep, history: false, cls: 'sheet--sp-back',
      onClose: () => {
        untrack('back', close);
        backSheet = null;
      },
    });
    backSheet = close;
    track('back', close);
    keep.addEventListener('click', () => close('keep'));
    pause.addEventListener('click', () => {
      close('pause');
      if (engine?.state === 'running') act('pause');
    });
  }
  const guard = createBackGuard({ href: '#/train', onBack });
  if (isLive(engine?.state)) guard.arm();
  offs.push(() => guard.dispose());
  // 4.22 (D87): the clips of the whole workout now, so that a lost connection in the middle of it takes no picture away
  if (isLive(engine?.state) && ctx.settings?.display?.figureLook !== 'simple') {
    void saveMo(steps.map((s) => (s?.ex ? live.exerciseInfo(s.ex, workout).fig : null)).filter(Boolean),
      { still: stillMode() || reducedMotion() });
  }

  // ---- keyboard (desktop): Space Pause / Resume, Enter Done, → Skip, ← Back (keyAction) ----
  const overlayOpen = () => globalThis.document?.getElementById('view')?.inert === true || root.inert === true;
  let tabbed = false;   // the focus came by Tab: a focused control keeps its own Space and Enter
  listen(globalThis.document, 'pointerdown', () => { tabbed = false; }, { capture: true });
  listen(globalThis.document, 'keydown', (ev) => {
    if (ev.key === 'Tab') tabbed = true;
    if (dead || overlayOpen()) return;
    // 4.17.1: a key held down never presses the control the focus has just been put on
    if (ev.repeat && (ev.key === 'Enter' || ev.key === ' ') && ev.target === putOn) {
      ev.preventDefault();
      return;
    }
    const action = keyAction(ev, { tabbed });
    if (!action) return;
    ev.preventDefault();   // a clicked control keeps the focus: its own Space or Enter would press it as well
    ({ pause: tapPause, done: tapDone, skip: tapSkip, back: tapBack })[action]();
  });

  // ---- the engine and the app ----
  subscribe(engine, 'state', (p) => {
    if (isLive(p?.state)) guard.arm();
    else guard.release();   // finished or discarded: the guard entry goes before the summary or Workouts replace it
    if (p?.state === 'running') stillThere = false;
    render();
  });
  subscribe(engine, 'step', () => render());
  subscribe(engine, 'set', () => { barSig = ''; });
  subscribe(engine, 'away', () => render());
  subscribe(engine, 'long-pause', (p) => {
    if (isNum(p?.sec) && p.sec >= STRENGTH_RULES.stillThereSec) stillThere = true;
    render();
  });
  subscribe(ctx.events, 'settings', (p) => {
    if (fig && p?.prev?.display?.figures !== p?.settings?.display?.figures) {
      call(() => fig.handle.still(stillMode()), 'figure still');
      figApplied = null;
    }
    render();
  });
  subscribe(ctx.events, 'wake', () => render());

  // the rider's saved workouts: "Keep this screen on" for the first three, the safety line before the first
  Promise.resolve().then(() => ctx.db?.rides?.list?.()).then((list) => {
    if (dead || !Array.isArray(list)) return;
    strengthCount = workoutsBefore(list);
    render();
  }).catch(() => { /* the lines stay hidden */ });

  measure();
  const loop = call(() => live.createPlayerLoop({ engine, onFrame: () => render(), everyMs: V.frameMs }), 'loop') ?? null;
  call(() => loop?.start?.(), 'loop start');
  offs.push(() => call(() => loop?.stop?.(), 'loop stop'));
  render();

  return {
    destroy() {
      if (dead) return;
      dead = true;
      for (const close of [...sheets.values()]) call(() => close('unmount'), 'sheet close');
      sheets.clear();
      pausedSheet = null;
      for (const id of timers) clearTimeout(id);
      timers.clear();
      dropFigure();
      dropNextFig();   // 3.4
      for (const off of offs.splice(0).reverse()) call(off, 'cleanup');
    },
    get el() { return el; },
    get phase() { return lastModel?.phase ?? null; },
  };
}

let current = null;

/** View module (CONTRACT_CHANGES §8.6). */
export default {
  id: 'train',
  /**
   * @param {HTMLElement} root the #view outlet
   * @param {object} ctx app context (ctx.strength, ctx.train from js/app.js)
   * @param {{ id?: string|null, query?: Record<string, string> }} [params]
   */
  mount(root, ctx, params = {}) {
    void params;
    current?.destroy();
    current = createPlayer(root, ctx);
  },
  unmount() {
    current?.destroy();
    current = null;
  },
};

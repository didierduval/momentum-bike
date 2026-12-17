// Form controls shared by Settings, onboarding and the 2.1 sheets (2.1 H6; UX_SPEC §4.4, §5.7, PLAN §1.2, §3.13): the
// number stepper, the segmented control, the switch, choice cards, the number field and its error line, unique ids,
// the debounced save, and the pure number helpers they use (step, snap, text, range, parse; 2.1 adds the m:ss time
// parse of the rest stepper). Moved here from js/ui/views/settings.js, which re-exports the 13 controls under the
// same names, so its importers (onboarding.js, diagnostics.js) and the tests that import them from there are
// unchanged. New code imports them from here. Browser module: nothing touches the DOM at import time.

import { h, icon } from './dom.js';
import { t } from './strings.js';
import { DASH, decimal, isNum } from '../core/format.js';

const SAVE_MS = 350;              // debounce of stepper / typing saves (flushed when the sheet closes)
const HOLD_DELAY_MS = 500;        // UX §4.4: press-and-hold repeats after 500 ms …
const HOLD_REPEAT_MS = 250;       // … at 4 / s
const CLICK_AFTER_POINTER_MS = 600;

function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}

function fine(x) {
  return Math.round(x * 1e6) / 1e6;
}

const setText = (el, text) => {
  const s = text === null || text === undefined ? '' : String(text);
  if (el.textContent !== s) el.textContent = s;
};

// ---- the pure number helpers of the stepper and the field (tests/settings-view-logic.test.mjs) -------------------

/**
 * Next stepper value: ± one step on the step grid (an off-grid value snaps to the next grid point in that
 * direction), clamped to [min, max]. 75 → 75.5 (step 0.5), 75.3 → 75.5 / 75, 250 + → 250.
 * @param {number|null} value
 * @param {number} dir +1 or −1
 * @param {{ min?: number, max?: number, step?: number }} [limits]
 * @returns {number}
 */
export function stepValue(value, dir, { min = -Infinity, max = Infinity, step = 1 } = {}) {
  const s = isNum(step) && step > 0 ? step : 1;
  if (!isNum(value)) return clamp(dir > 0 ? min : max, min, max);
  const q = value / s;
  const onGrid = Math.abs(q - Math.round(q)) < 1e-7;
  let next;
  if (dir > 0) next = onGrid ? (Math.round(q) + 1) * s : Math.ceil(q) * s;
  else next = onGrid ? (Math.round(q) - 1) * s : Math.floor(q) * s;
  return fine(clamp(next, min, max));
}

/**
 * Value snapped to the step grid and clamped (calibration 5 %, weekly goal 10 min).
 * @param {number} value
 * @param {{ min?: number, max?: number, step?: number }} [limits]
 * @returns {number}
 */
export function snapValue(value, { min = -Infinity, max = Infinity, step = 1 } = {}) {
  if (!isNum(value)) return value;
  const s = isNum(step) && step > 0 ? step : 1;
  return fine(clamp(Math.round(value / s) * s, min, max));
}

/**
 * Stepper / field text: whole numbers without decimals, else up to `decimals` (75 → "75", 75.5 → "75.5").
 * @param {number|null} value
 * @param {number} [decimals]
 * @returns {string}
 */
export function stepperText(value, decimals = 0) {
  if (!isNum(value)) return DASH;
  if (!(decimals > 0)) return String(Math.round(value));
  return String(Number(value.toFixed(decimals)));
}

/**
 * 'valid.high' / 'valid.low' when a value lies outside its hard range (UX §4.4, §5.9), else null.
 * @param {number|null} value
 * @param {{ min?: number, max?: number }} [limits]
 * @returns {'valid.high'|'valid.low'|null}
 */
export function rangeMessageKey(value, { min = -Infinity, max = Infinity } = {}) {
  if (!isNum(value)) return null;
  if (value > max) return 'valid.high';
  if (value < min) return 'valid.low';
  return null;
}

/**
 * Parse a typed number ("75,5" works too, and "1 200"; in a whole-number field "1.200" and "1,200" are 1200) and clamp it
 * to the hard range. Empty or unreadable text → value null.
 * @param {string|null} text
 * @param {{ min?: number, max?: number, decimals?: number }} [opts]
 * @returns {{ value: number|null, raw: number|null, message: 'valid.high'|'valid.low'|null }}
 */
export function parseNumberText(text, { min = -Infinity, max = Infinity, decimals = 0 } = {}) {
  let s = String(text ?? '').trim().replace(/[\s'’]+(?=\d{3}(?!\d))/g, '');
  s = !(decimals > 0) && /^[1-9]\d{0,2}([.,]\d{3})+$/.test(s) ? s.replace(/[.,]/g, '') : s.replace(',', '.');
  if (!/^[+]?(\d+\.?\d*|\.\d+)$/.test(s)) return { value: null, raw: null, message: null };
  const n = Number(s);
  if (!Number.isFinite(n)) return { value: null, raw: null, message: null };
  const raw = decimals > 0 ? Number(n.toFixed(decimals)) : Math.round(n);
  return { value: clamp(raw, min, max), raw, message: rangeMessageKey(raw, { min, max }) };
}

/**
 * 2.1: parse a typed time in seconds, for the m:ss steppers (Settings › Strength's rest): "1:30" → 90, "0:05" → 5,
 * a plain number is seconds ("90" → 90, "45.4" → 45); clamped to the hard range like parseNumberText. Unreadable
 * text, or seconds past :59 ("1:75"), → value null.
 * @param {string|null} text
 * @param {{ min?: number, max?: number }} [opts]
 * @returns {{ value: number|null, raw: number|null, message: 'valid.high'|'valid.low'|null }}
 */
export function parseClockText(text, { min = -Infinity, max = Infinity } = {}) {
  const s = String(text ?? '').trim().replace(/\s+/g, '');
  const clock = /^(\d{1,3}):(\d{2})$/.exec(s);
  let raw = null;
  if (clock && Number(clock[2]) < 60) raw = Number(clock[1]) * 60 + Number(clock[2]);
  else if (!clock && /^\d{1,5}([.,]\d*)?$/.test(s)) raw = Math.round(Number(s.replace(',', '.')));
  if (raw === null || !Number.isFinite(raw)) return { value: null, raw: null, message: null };
  return { value: clamp(raw, min, max), raw, message: rangeMessageKey(raw, { min, max }) };
}

// ---- the controls (browser) ---------------------------------------------------------------------------------------

let uidSeq = 0;

/** Unique element id for label / description wiring. @param {string} prefix */
export function uid(prefix = 'f') {
  uidSeq += 1;
  return `${prefix}-${uidSeq}`;
}

/**
 * Inline validation line (`.field__error`: warning icon + "That looks high — check it?"); 2.1: a message may take
 * params ("Rests go in steps of 0:15.").
 * @param {string} [id]
 * @returns {{ el: HTMLElement, show: (key: string|null, params?: object|null) => void }}
 */
export function fieldError(id = uid('err')) {
  const text = h('span', null, '');
  const el = h('p', { class: 'field__error', id, hidden: true }, icon('warning'), text);
  return {
    el,
    show(key, params = null) {
      el.hidden = !key;
      setText(text, key ? t(key, params ?? undefined) : '');
    },
  };
}

/**
 * Number stepper (`.num-stepper`, UX §4.4): − · value · +. Tapping the value turns it into an `.input` for typing
 * (Enter / blur commits, out-of-range values are clamped and reported through onMessage); press-and-hold on − / +
 * repeats 4 / s after 500 ms. 2.1: `format(v)` draws the value (a time "1:30", "Off" for 0; default the number in
 * `decimals`), and `parse(text, limits)` reads typed text (default parseNumberText; parseClockText for m:ss) — with a
 * `parse`, the field starts from the drawn text, else from the plain number; `parse` gets the stepper's limits and
 * step, and its message may come with `params`, which onMessage passes on. `describedBy` (ids) describes the value
 * and its typing field: a hint, the message line.
 * @param {{ value: number, min: number, max: number, step?: number, decimals?: number, snap?: boolean,
 *   unit?: string, label?: string, labelledBy?: string, describedBy?: string, onChange?: (v: number) => void,
 *   onMessage?: (key: string|null, params?: object|null) => void, format?: (v: number) => string,
 *   parse?: (text: string, limits: { min: number, max: number, decimals: number, step: number }) => {
 *     value: number|null, message: string|null, params?: object|null }, inputmode?: string }} opts
 * @returns {{ el: HTMLElement, valueEl: HTMLElement, get value(): number, set: (v: number) => void,
 *   setUnit: (u: string) => void, setLimits: (l: object) => void, commit: () => void, destroy: () => void }}
 */
export function numStepper(opts) {
  const o = { step: 1, decimals: 0, snap: false, unit: '', label: '', format: null, parse: null, inputmode: null,
    describedBy: null, ...opts };
  let value = clamp(isNum(o.value) ? o.value : o.min, o.min, o.max);
  let input = null;
  const hold = { timer: 0, repeat: 0, pointer: null, upAt: -Infinity };
  const shownText = (v) => (typeof o.format === 'function' ? o.format(v) : stepperText(v, o.decimals));
  const typedText = (v) => (typeof o.parse === 'function' ? shownText(v) : stepperText(v, o.decimals));
  const readTyped = (text) => {
    const limits = { min: o.min, max: o.max, decimals: o.decimals, step: o.step };
    return typeof o.parse === 'function' ? o.parse(text, limits) : parseNumberText(text, limits);
  };
  const numText = document.createTextNode('');
  const unitEl = h('span', { class: 'num-stepper__unit' }, o.unit);
  unitEl.hidden = !o.unit;
  const valueBtn = h('button', { class: 'num-stepper__value', type: 'button', 'aria-live': 'polite',
    'aria-describedby': o.describedBy || null }, numText, unitEl);
  const less = h('button', { class: 'num-stepper__btn', type: 'button', 'aria-label': t('stepper.less') }, icon('minus'));
  const more = h('button', { class: 'num-stepper__btn', type: 'button', 'aria-label': t('stepper.more') }, icon('plus'));
  const el = h('div', {
    class: 'num-stepper', role: 'group',
    'aria-label': o.labelledBy ? null : o.label || null, 'aria-labelledby': o.labelledBy || null,
  }, less, valueBtn, more);

  const render = () => {
    const text = shownText(value);
    if (numText.data !== text) numText.data = text;
    less.setAttribute('aria-disabled', String(value <= o.min));
    more.setAttribute('aria-disabled', String(value >= o.max));
  };
  const change = (next) => {
    if (next === value) return false;
    value = next;
    render();
    o.onChange?.(value);
    return true;
  };
  const bump = (dir) => {
    o.onMessage?.(null);
    return change(stepValue(value, dir, o));
  };
  const stopHold = () => {
    clearTimeout(hold.timer);
    clearInterval(hold.repeat);
    hold.timer = 0;
    hold.repeat = 0;
    hold.pointer = null;
  };
  const onDown = (dir) => (e) => {
    if (!e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
    stopHold();
    hold.pointer = e.pointerId;
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* capture is optional */ }
    if (!bump(dir)) return;
    hold.timer = setTimeout(() => {
      hold.repeat = setInterval(() => { if (!bump(dir)) stopHold(); }, HOLD_REPEAT_MS);
    }, HOLD_DELAY_MS);
  };
  const onUp = (e) => {
    if (e.pointerId !== hold.pointer) return;
    stopHold();
    hold.upAt = performance.now();
  };
  // Keyboard / TalkBack activation arrives as a click without a pointer press; pointer presses stepped already.
  const onClick = (dir) => () => {
    if (performance.now() - hold.upAt < CLICK_AFTER_POINTER_MS) return;
    bump(dir);
  };
  const noMenu = (e) => e.preventDefault();
  const wire = [];
  for (const [btn, dir] of [[less, -1], [more, 1]]) {
    const list = [['pointerdown', onDown(dir)], ['pointerup', onUp], ['pointercancel', onUp],
      ['lostpointercapture', onUp], ['click', onClick(dir)], ['contextmenu', noMenu]];
    for (const [type, fn] of list) btn.addEventListener(type, fn);
    wire.push(() => { for (const [type, fn] of list) btn.removeEventListener(type, fn); });
  }

  const finishTyping = (commit) => {
    if (!input) return;
    const field = input;
    input = null;
    if (commit) {
      const res = readTyped(field.value);
      if (res.value !== null) change(o.snap ? snapValue(res.value, o) : res.value);
      o.onMessage?.(res.message, res.message ? res.params ?? null : null);
    }
    const hadFocus = document.activeElement === field;
    field.replaceWith(valueBtn);
    if (hadFocus) valueBtn.focus();
  };
  const startTyping = () => {
    if (input) return;
    input = h('input', {
      class: 'input', type: 'text', inputmode: o.inputmode || (o.decimals > 0 ? 'decimal' : 'numeric'),
      autocomplete: 'off', enterkeyhint: 'done', value: typedText(value),
      'aria-label': o.labelledBy ? null : o.label || null, 'aria-labelledby': o.labelledBy || null,
      'aria-describedby': o.describedBy || null,
    });
    const field = input;
    field.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        finishTyping(true);
      }
    });
    field.addEventListener('blur', () => { if (input === field) finishTyping(true); });
    valueBtn.replaceWith(field);
    field.focus();
    field.select();
  };
  valueBtn.addEventListener('click', startTyping);
  render();

  return {
    el,
    valueEl: valueBtn,
    get value() { return value; },
    set(v) {
      if (!isNum(v)) return;
      value = clamp(v, o.min, o.max);
      render();
    },
    setUnit(u) {
      o.unit = u ?? '';
      setText(unitEl, o.unit);
      unitEl.hidden = !o.unit;
    },
    setLimits(l) {
      Object.assign(o, l);
      value = clamp(value, o.min, o.max);
      render();
    },
    commit() { finishTyping(true); },
    destroy() {
      stopHold();
      finishTyping(false);
      for (const off of wire) off();
      valueBtn.removeEventListener('click', startTyping);
    },
  };
}

/**
 * Segmented control (`.seg` + `.seg__btn` with aria-pressed).
 * @param {{ label?: string, labelledBy?: string, options: { value: any, label: string, disabled?: boolean }[],
 *   value: any, onPick?: (v: any) => void }} opts
 * @returns {{ el: HTMLElement, set: (v: any) => void, setDisabled: (v: any, off: boolean) => void,
 *   setLabel: (v: any, text: string) => void, get value(): any }}
 */
export function segControl({ label, labelledBy, options, value, onPick }) {
  let current = value;
  const btns = new Map();
  const el = h('div', { class: 'seg', role: 'group', 'aria-label': labelledBy ? null : label || null,
    'aria-labelledby': labelledBy || null });
  const set = (v) => {
    current = v;
    for (const [k, b] of btns) b.setAttribute('aria-pressed', String(k === v));
  };
  for (const opt of options) {
    const b = h('button', { class: 'seg__btn', type: 'button', aria: { pressed: String(opt.value === current) },
      disabled: !!opt.disabled }, opt.label);
    b.addEventListener('click', () => {
      if (b.disabled || opt.value === current) return;
      set(opt.value);
      onPick?.(opt.value);
    });
    btns.set(opt.value, b);
    el.append(b);
  }
  return {
    el,
    set,
    get value() { return current; },
    setDisabled(v, off) {
      const b = btns.get(v);
      if (b) b.disabled = !!off;
    },
    setLabel(v, text) {
      const b = btns.get(v);
      if (b) setText(b, text);
    },
  };
}

/**
 * Switch (`<button class="switch" role="switch" aria-checked>`).
 * @param {{ label: string, checked?: boolean, describedBy?: string, onToggle?: (on: boolean) => void }} opts
 * @returns {{ el: HTMLElement, set: (on: boolean) => void, setDisabled: (off: boolean) => void }}
 */
export function switchControl({ label, checked = false, describedBy, onToggle }) {
  const el = h('button', { class: 'switch', type: 'button', role: 'switch', aria: { checked: String(!!checked) },
    'aria-label': label, 'aria-describedby': describedBy || null }, h('span', { class: 'switch__thumb' }));
  el.addEventListener('click', () => {
    if (el.disabled) return;
    const next = el.getAttribute('aria-checked') !== 'true';
    el.setAttribute('aria-checked', String(next));
    onToggle?.(next);
  });
  return {
    el,
    set(on) { el.setAttribute('aria-checked', String(!!on)); },
    setDisabled(off) { el.disabled = !!off; },
  };
}

/**
 * Choice cards (`.choice`, role="radio" in a role="radiogroup"); a checked card shows its nested `.field`.
 * Arrow keys move the choice, Space / Enter pick it.
 * @param {{ label?: string, labelledBy?: string, value: any, onPick?: (v: any) => void,
 *   options: { value: any, title: string, sub?: string, field?: Node|null }[] }} opts
 * @returns {{ el: HTMLElement, set: (v: any) => void, get value(): any, setTitle: (v: any, s: string) => void }}
 */
export function choiceGroup({ label, labelledBy, options, value, onPick }) {
  const gid = uid('choice');
  let current = value;
  const items = options.map((opt, i) => {
    const titleId = `${gid}-${i}-t`;
    const subId = opt.sub ? `${gid}-${i}-s` : null;
    const title = h('span', { class: 'choice__title', id: titleId }, opt.title);
    const el = h('div', {
      class: 'choice', role: 'radio', aria: { checked: String(opt.value === current) },
      tabindex: opt.value === current ? '0' : '-1', 'aria-labelledby': titleId, 'aria-describedby': subId,
    }, h('span', { class: 'choice__radio', 'aria-hidden': 'true' }), title,
    opt.sub ? h('span', { class: 'choice__sub', id: subId }, opt.sub) : null, opt.field ?? null);
    return { opt, el, title };
  });
  const set = (v) => {
    current = v;
    for (const it of items) {
      const on = it.opt.value === v;
      it.el.setAttribute('aria-checked', String(on));
      it.el.tabIndex = on ? 0 : -1;
    }
  };
  const pick = (v) => {
    if (v === current) return;
    set(v);
    onPick?.(v);
  };
  items.forEach((it, i) => {
    it.el.addEventListener('click', () => pick(it.opt.value));
    it.el.addEventListener('keydown', (e) => {
      if (e.target !== it.el) return;                        // typing in the nested field
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        pick(it.opt.value);
        return;
      }
      const delta = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
      if (!delta) return;
      e.preventDefault();
      const next = items[(i + delta + items.length) % items.length];
      next.el.focus();
      pick(next.opt.value);
    });
  });
  const el = h('div', { class: 'stack', role: 'radiogroup', 'aria-label': labelledBy ? null : label || null,
    'aria-labelledby': labelledBy || null }, items.map((it) => it.el));
  return {
    el,
    set,
    get value() { return current; },
    setTitle(v, text) {
      const it = items.find((x) => x.opt.value === v);
      if (it) setText(it.title, text);
    },
  };
}

/**
 * Typed number field (`.field` > label + `.input` + `.field__error`). In-range input reports through onValid
 * as you type; commit() (blur, Enter) clamps an out-of-range value to the hard range and reports it. 4.16.1: the number
 * is selected when the field gets the focus, so what is typed takes its place (a second tap sets the cursor), and it is
 * written with the language's decimal sign.
 * @param {{ label: string, value?: number|string|null, limits: { min: number, max: number }, decimals?: number,
 *   placeholder?: string, onValid?: (v: number) => void, onMessage?: (key: string|null) => void, onEnter?: () => void }} opts
 *   onEnter (4.16.1): the keyboard's tick, after the range check: the sheet's Save
 * @returns {{ el: HTMLElement, input: HTMLInputElement, commit: () => number|null, focus: () => void,
 *   set: (v: number|null) => void }}
 */
export function numberField({ label, value = null, limits, decimals = 0, placeholder, onValid, onMessage, onEnter, parse = parseNumberText }) {
  const id = uid('num');
  const shown = (v) => decimal(stepperText(v, decimals));
  const err = fieldError(`${id}-err`);
  const input = h('input', {
    class: 'input', id, type: 'text', inputmode: decimals > 0 ? 'decimal' : 'numeric', autocomplete: 'off',
    enterkeyhint: 'done', value: isNum(value) ? shown(value) : (value ?? ''),
    placeholder: placeholder || null, 'aria-describedby': err.el.id,
  });
  const el = h('div', { class: 'field' }, h('label', { class: 'field__label', for: id }, label), input, err.el);
  const show = (key) => {
    err.show(key);
    input.setAttribute('aria-invalid', String(!!key));
    onMessage?.(key);
  };
  const check = (commit) => {
    const res = parse(input.value, { ...limits, decimals });
    show(res.message);
    if (res.value === null) return null;
    if (commit) {
      if (res.message) input.value = shown(res.value);
      onValid?.(res.value);
    } else if (!res.message) {
      onValid?.(res.value);
    }
    return res.value;
  };
  input.addEventListener('input', () => check(false));
  input.addEventListener('change', () => check(true));
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    check(true);
    if (!e.repeat) onEnter?.();   // a key held down must not save what the range check just changed
  });
  let fresh = false;   // focused, and neither typed in nor tapped yet
  input.addEventListener('focus', () => {
    input.select();
    fresh = true;
  });
  input.addEventListener('input', () => { fresh = false; });
  input.addEventListener('click', () => {   // a sheet opens with the focus here: the tap that calls the keyboard keeps the selection
    if (fresh) setTimeout(() => input.select());   // Chrome sets the cursor after the click
    fresh = false;
  });
  return {
    el,
    input,
    commit: () => check(true),
    focus: () => input.focus(),
    set(v) {
      input.value = isNum(v) ? shown(v) : '';
      show(null);
    },
  };
}

/**
 * Debounced call with the latest argument; flush() runs a pending call now, cancel() drops it.
 * @param {(v: any) => any} fn
 * @param {number} [ms] 350 ms when left out
 * @returns {{ push: (v: any) => void, flush: () => void, cancel: () => void, readonly pending: boolean }}
 */
export function debounced(fn, ms = SAVE_MS) {
  let timer = 0;
  let pending = false;
  let last;
  const run = () => {
    clearTimeout(timer);
    if (!pending) return;
    pending = false;
    fn(last);
  };
  return {
    push(v) {
      last = v;
      pending = true;
      clearTimeout(timer);
      timer = setTimeout(run, ms);
    },
    flush: run,
    cancel() {
      clearTimeout(timer);
      pending = false;
    },
    get pending() { return pending; },
  };
}

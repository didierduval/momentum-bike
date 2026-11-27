// Form controls shared by Settings, onboarding and the 2.1 sheets (2.1 H6; UX_SPEC §4.4, §5.7, PLAN §1.2, §3.13): the
// number stepper, the segmented control, the switch, choice cards, the number field and its error line, unique ids,
// the debounced save, and the pure number helpers they use (step, snap, text, range, parse). H6 moves these out of
// js/ui/views/settings.js into this file, and views/settings.js re-exports them under the same names, so its
// importers (onboarding.js, diagnostics.js) and the tests that import them from there are unchanged. New code imports
// them from here. Browser module: nothing touches the DOM at import time.
// S0 STUB: every export forwards to today's implementation in js/ui/views/settings.js, so code written now (2.1 H5's
// sheets) can import from here; H6 moves the code here, makes views/settings.js re-export it (`export { … } from
// '../controls.js'`) and drops this file's import of the view.

import * as view from './views/settings.js';

/** Unique element id for label / description wiring. @param {string} [prefix] @returns {string} */
export function uid(prefix) {
  return view.uid(prefix);
}

/**
 * Inline validation line (`.field__error`: warning icon + "That looks high — check it?").
 * @param {string} [id]
 * @returns {{ el: HTMLElement, show: (key: string|null) => void }}
 */
export function fieldError(id) {
  return view.fieldError(id);
}

/**
 * Number stepper (`.num-stepper`, UX §4.4): − · value · +; a tap on the value types it; press-and-hold repeats.
 * @param {{ value: number, min: number, max: number, step?: number, decimals?: number, snap?: boolean,
 *   unit?: string, label?: string, labelledBy?: string, onChange?: (v: number) => void,
 *   onMessage?: (key: string|null) => void }} opts
 * @returns {{ el: HTMLElement, valueEl: HTMLElement, value: number, set: (v: number) => void,
 *   setUnit: (u: string) => void, setLimits: (l: object) => void, commit: () => void, destroy: () => void }}
 */
export function numStepper(opts) {
  return view.numStepper(opts);
}

/**
 * Segmented control (`.seg` + `.seg__btn` with aria-pressed).
 * @param {{ label?: string, labelledBy?: string, options: { value: any, label: string, disabled?: boolean }[],
 *   value: any, onPick?: (v: any) => void }} opts
 * @returns {{ el: HTMLElement, set: (v: any) => void, setDisabled: (v: any, off: boolean) => void,
 *   setLabel: (v: any, text: string) => void, value: any }}
 */
export function segControl(opts) {
  return view.segControl(opts);
}

/**
 * Switch (`<button class="switch" role="switch" aria-checked>`).
 * @param {{ label: string, checked?: boolean, describedBy?: string, onToggle?: (on: boolean) => void }} opts
 * @returns {{ el: HTMLElement, set: (on: boolean) => void, setDisabled: (off: boolean) => void }}
 */
export function switchControl(opts) {
  return view.switchControl(opts);
}

/**
 * Choice cards (`.choice`, role="radio" in a role="radiogroup"); a checked card shows its nested `.field`.
 * @param {{ label?: string, labelledBy?: string, value: any, onPick?: (v: any) => void,
 *   options: { value: any, title: string, sub?: string, field?: Node|null }[] }} opts
 * @returns {{ el: HTMLElement, set: (v: any) => void, value: any, setTitle: (v: any, s: string) => void }}
 */
export function choiceGroup(opts) {
  return view.choiceGroup(opts);
}

/**
 * Number field (`.field` with an `.input` and its error line): typed text checked against hard limits.
 * @param {{ label: string, value?: number|string|null, limits: { min: number, max: number }, decimals?: number,
 *   placeholder?: string, onValid?: (v: number) => void, onMessage?: (key: string|null) => void }} opts
 * @returns {{ el: HTMLElement, input: HTMLInputElement, commit: () => number|null, focus: () => void,
 *   set: (v: number|null) => void }}
 */
export function numberField(opts) {
  return view.numberField(opts);
}

/**
 * Debounced call with the latest argument; flush() runs a pending call now, cancel() drops it.
 * @param {(v: any) => any} fn
 * @param {number} [ms] 350 ms when left out
 * @returns {{ push: (v: any) => void, flush: () => void, cancel: () => void, pending: boolean }}
 */
export function debounced(fn, ms) {
  return view.debounced(fn, ms);
}

// ---- the pure number helpers of the stepper and the field (tests/settings-view-logic.test.mjs) -------------------

/**
 * Next stepper value: ± one step on the step grid (an off-grid value snaps to the next grid point that way), clamped.
 * @param {number|null} value
 * @param {number} dir +1 or −1
 * @param {{ min?: number, max?: number, step?: number }} [limits]
 * @returns {number}
 */
export function stepValue(value, dir, limits) {
  return view.stepValue(value, dir, limits);
}

/**
 * Value snapped to the step grid and clamped.
 * @param {number} value
 * @param {{ min?: number, max?: number, step?: number }} [limits]
 * @returns {number}
 */
export function snapValue(value, limits) {
  return view.snapValue(value, limits);
}

/**
 * Stepper / field text: whole numbers without decimals, else up to `decimals` (75 → "75", 75.5 → "75.5").
 * @param {number|null} value
 * @param {number} [decimals]
 * @returns {string}
 */
export function stepperText(value, decimals) {
  return view.stepperText(value, decimals);
}

/**
 * 'valid.high' / 'valid.low' when a value lies outside its hard range, else null.
 * @param {number|null} value
 * @param {{ min?: number, max?: number }} [limits]
 * @returns {'valid.high'|'valid.low'|null}
 */
export function rangeMessageKey(value, limits) {
  return view.rangeMessageKey(value, limits);
}

/**
 * Parse a typed number ("75,5" works too) and clamp it to the hard range; empty or unreadable text → value null.
 * @param {string|null} text
 * @param {{ min?: number, max?: number, decimals?: number }} [opts]
 * @returns {{ value: number|null, raw: number|null, message: 'valid.high'|'valid.low'|null }}
 */
export function parseNumberText(text, opts) {
  return view.parseNumberText(text, opts);
}

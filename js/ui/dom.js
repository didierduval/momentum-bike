// DOM toolkit for every Momentum view: h() builder, icons, toasts, confirm dialogs and sheets (one overlay stack: Back,
// Esc and scrim close it, focus is trapped and returned), banners, hold-to-confirm, long-press, the number fit rule,
// focus trap, #sr-live announcements, touch lock and auto-lock idle timer (UX §3.8–3.11, §4, §7.6–7.10).
// Browser module whose only import-time effect is subscribing the overlay popstate / Esc / focus listeners (first, so
// they run before view-level Back guards); Node imports it for the exported maths (tests/dom-logic.test.mjs).
// Additive extensions to CONTRACT_CHANGES §8.2–8.3 are named in each JSDoc; new: fitOnResize, closeAll, tapGuard.

import { t } from './strings.js';
import { tapBuzz } from './feedback.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const SVG_TAGS = new Set(['svg', 'use', 'g', 'path', 'circle', 'rect', 'line', 'polyline', 'polygon', 'ellipse',
  'defs', 'linearGradient', 'radialGradient', 'stop', 'symbol', 'text', 'tspan', 'clipPath', 'mask']);
const PROP_KEYS = new Set(['value', 'checked', 'selected', 'indeterminate', 'muted', 'defaultValue',
  'defaultChecked']);
const ATTR_ALIASES = { className: 'class', htmlFor: 'for', tabIndex: 'tabindex' };
const DASH = '--';

/** Toast durations in ms (UX §3.10); `action` applies to any toast with an action button (Undo, Reload). */
export const TOAST_MS = Object.freeze({ info: 4000, lap: 6000, cue: 6000, warn: 6000, error: 6000, action: 10000 });
const TOAST_ICONS = { lap: 'flag', cue: 'sparkle', warn: 'warning', error: 'warning' };
const BANNER_ICONS = { warn: 'warning', danger: 'warning', info: 'info' };

const SECOND_TAP_MS = 350;       // 4.17.0: how long a closed sheet's scrim still takes taps (a double tap on Save)
const NO_TAP = new Set(['back', 'escape', 'drag', 'replaced', 'lock']);   // closed without a tap: no second one follows
const LEAVE_MS = 200;            // exit animation (UX §3.8: close 200 ms) before an overlay / toast node goes
const DRAG_DISMISS_PX = 80;      // UX §3.8: drag the handle > 80 px
const HOLD_TAP_MAX_MS = 250;     // a shorter press is a tap → the confirm dialog
const HOLD_HINT_MS = 2000;       // "Hold a little longer to finish"
const HOLD_SLIDE_PX = 16;        // the finger may drift this far outside a hold button
const RELEASE_SWALLOW_MS = 800;  // after a completed hold / long-press, the release's click is swallowed this long
const LOCK_TOAST_MS = 3000;      // UX §7.10: locked-touch toast at most every 3 s
const FIT_RATIO = 0.58;          // UX §4.6 fit rule: average numeral width / font size
const KEYBOARD_MIN_PX = 120;     // what the view loses to a keyboard; an address bar takes less
const KEYBOARD_ROOM_PX = 240;    // the least a sheet's head, one field and its buttons need
const TYPED = new Set(['text', 'search', 'number', 'tel', 'email', 'password', 'url', 'textarea']);   // fields that open a keyboard
const FOCUSABLE = 'a[href], button, input, select, textarea, summary, [tabindex], [contenteditable="true"]';
const CAPTURE = Object.freeze({ capture: true });   // option objects: Node's EventTarget ignores a bare `true`
const BUBBLE = Object.freeze({ capture: false });   // in removeEventListener

// ---- element builder ------------------------------------------------------------------------------------------

/**
 * Build an element. `props`: class (string | array | { name: bool }), dataset, aria ({ pressed: true } →
 * aria-pressed="true"), style (object; `--x` keys via setProperty), on* listeners (onClick → 'click'; value fn or
 * [fn, options]), value/checked/selected as properties, everything else as attributes (true → present, false /
 * null / undefined → absent). Children: strings, numbers, nodes, nested arrays / iterables; null, undefined and
 * booleans are skipped; non-finite numbers render as '--'. SVG tags are created in the SVG namespace.
 * `props` may be omitted: h('b', 'text').
 * @param {string} tag
 * @param {object|null} [props]
 * @param {...any} children
 * @returns {Element}
 */
export function h(tag, props, ...children) {
  if (!isPlainProps(props)) {
    children.unshift(props);
    props = null;
  }
  const el = SVG_TAGS.has(tag) ? document.createElementNS(SVG_NS, tag) : document.createElement(tag);
  if (props) applyProps(el, props);
  appendChildren(el, children);
  return el;
}

/**
 * Join class names: 'a b', ['a', false, ['b']], { a: true, b: false } → 'a b'.
 * @param {any} value
 * @returns {string}
 */
export function classNames(value) {
  if (!value) return '';
  if (typeof value === 'string') return value.trim().replace(/\s+/g, ' ');
  if (Array.isArray(value)) return value.map(classNames).filter(Boolean).join(' ');
  if (typeof value === 'object') return Object.keys(value).filter((k) => value[k]).join(' ');
  return '';
}

const isNode = (v) => v !== null && typeof v === 'object' && typeof v.nodeType === 'number';
const isPlainProps = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) && !isNode(v);

function applyProps(el, props) {
  for (const [key, value] of Object.entries(props)) {
    if (value === null || value === undefined) continue;
    if (key === 'class' || key === 'className') setClass(el, value);
    else if (key === 'dataset') setDataset(el, value);
    else if (key === 'aria') setAria(el, value);
    else if (key === 'style') setStyle(el, value);
    else if (/^on[A-Z]/.test(key)) listen(el, key.slice(2).toLowerCase(), value);
    else if (PROP_KEYS.has(key)) el[key] = value;
    else setAttr(el, ATTR_ALIASES[key] ?? key, value);
  }
}

function setClass(el, value) {
  const cls = classNames(value);
  if (cls) el.setAttribute('class', cls);
}

function setDataset(el, data) {
  for (const [k, v] of Object.entries(data)) {
    if (v !== null && v !== undefined && !isBadNumber(v)) el.dataset[k] = String(v);
  }
}

function setAria(el, aria) {
  for (const [k, v] of Object.entries(aria)) {
    if (v !== null && v !== undefined && !isBadNumber(v)) el.setAttribute(`aria-${k.toLowerCase()}`, String(v));
  }
}

function setStyle(el, style) {
  if (typeof style === 'string') {
    el.setAttribute('style', style);
    return;
  }
  for (const [k, v] of Object.entries(style)) {
    if (v === null || v === undefined || isBadNumber(v)) continue;
    if (k.startsWith('--')) el.style.setProperty(k, String(v));
    else el.style[k] = String(v);
  }
}

function listen(el, type, value) {
  if (typeof value === 'function') el.addEventListener(type, value);
  else if (Array.isArray(value) && typeof value[0] === 'function') el.addEventListener(type, value[0], value[1]);
}

function setAttr(el, name, value) {
  if (typeof value === 'function' || isBadNumber(value)) return;
  if (name.startsWith('aria-') || name.startsWith('data-')) el.setAttribute(name, String(value));
  else if (value === true) el.setAttribute(name, '');
  else if (value !== false) el.setAttribute(name, String(value));
}

function appendChildren(el, list) {
  for (const c of list) {
    if (c === null || c === undefined || typeof c === 'boolean') continue;
    if (isNode(c)) el.appendChild(c);
    else if (typeof c === 'object' && typeof c[Symbol.iterator] === 'function') appendChildren(el, Array.from(c));
    else el.appendChild(document.createTextNode(isBadNumber(c) ? DASH : String(c)));
  }
}

const isBadNumber = (v) => typeof v === 'number' && !Number.isFinite(v);

/** querySelector shortcut. @returns {Element|null} */
export const qs = (sel, root = document) => root.querySelector(sel);

/** querySelectorAll as an array. @returns {Element[]} */
export const qsa = (sel, root = document) => Array.from(root.querySelectorAll(sel));

/** Remove every child of `el`. @returns {Element} el */
export function clear(el) {
  if (!el) return el;
  if (typeof el.replaceChildren === 'function') el.replaceChildren();
  else while (el.firstChild) el.removeChild(el.firstChild);
  return el;
}

/**
 * Sprite reference for an icon name (UX §11.1): 'pause', 'i-pause' or '#i-pause' → '#i-pause'.
 * @param {string} name
 */
export function iconHref(name) {
  return `#i-${String(name ?? '').trim().replace(/^#/, '').replace(/^i-/, '')}`;
}

/**
 * `<svg class="ic …" aria-hidden="true"><use href="#i-name"/></svg>`.
 * @param {string} name icon name of UX §11.1 (with or without the 'i-' prefix)
 * @param {string|string[]} [cls] extra classes, e.g. 'ic--sm toast__ic'
 */
export function icon(name, cls = '') {
  return h('svg', { class: ['ic', cls], 'aria-hidden': 'true', focusable: 'false' },
    h('use', { href: iconHref(name) }));
}

// ---- toasts (UX §3.10) ----------------------------------------------------------------------------------------

/**
 * How long a toast stays (ms): info 4 s, lap / cue / warn / error 6 s, any toast with an action 10 s.
 * @param {string} [kind]
 * @param {boolean} [hasAction]
 */
export function toastDuration(kind = 'info', hasAction = false) {
  if (hasAction) return TOAST_MS.action;
  return TOAST_MS[kind] ?? TOAST_MS.info;
}

let activeToast = null;

/**
 * Show a toast in #toast-root; one at a time (a new toast replaces the current one at once).
 * Extension: `icon` (icon name, or null for none; defaults lap → flag, cue → sparkle, warn / error → warning).
 * The timer pauses while focus is inside the toast (keyboard users reaching Undo).
 * @param {string|Node} msg
 * @param {{ kind?: 'info'|'lap'|'cue'|'warn'|'error', action?: { label: string, onClick: Function } | null,
 *           duration?: number, icon?: string|null }} [opts]
 * @returns {() => void} dismiss
 */
export function toast(msg, { kind = 'info', action = null, duration, icon: iconName } = {}) {
  const k = Object.hasOwn(TOAST_ICONS, kind) ? kind : 'info';
  dropActiveToast();
  const ic = iconName === undefined ? TOAST_ICONS[k] : iconName;
  const btn = action?.label ? h('button', { class: 'toast__action', type: 'button' }, action.label) : null;
  const el = h('div', { class: ['toast', k !== 'info' && `toast--${k}`], role: 'status' },
    ic && icon(ic, 'toast__ic'), h('span', { class: 'toast__text' }, msg), btn);
  const ms = Number.isFinite(duration) && duration > 0 ? duration : toastDuration(k, !!btn);
  let timer = 0;
  let gone = false;
  const dismiss = () => {
    if (gone) return;
    gone = true;
    clearTimeout(timer);
    if (activeToast?.el === el) activeToast = null;
    leave(el);
  };
  const arm = () => {
    clearTimeout(timer);
    timer = setTimeout(dismiss, ms);
  };
  btn?.addEventListener('click', () => {
    dismiss();
    safeCall(action.onClick);
  });
  el.addEventListener('focusin', () => clearTimeout(timer));
  el.addEventListener('focusout', (e) => { if (!gone && !el.contains(e.relatedTarget)) arm(); });
  (byId('toast-root') ?? document.body).appendChild(el);
  enter(el);
  arm();
  activeToast = { el, drop: () => { gone = true; clearTimeout(timer); el.remove(); } };
  return dismiss;
}

function dropActiveToast() {
  const prev = activeToast;
  activeToast = null;
  prev?.drop();
  for (const old of document.querySelectorAll('.toast.is-closing')) old.remove();   // strictly one at a time
}

// ---- banners (UX §3.11) ---------------------------------------------------------------------------------------

/**
 * Insert a persistent banner as the first child of `container` (in flow, never covering controls).
 * Extension: `cls` adds classes (e.g. 'ride__banner'); `icon: null` hides the icon. Actions are
 * `{ label, onClick }` (rendered as `.btn--text`) or ready-made nodes (e.g. the pause-timer span).
 * @param {Element} container
 * @param {{ kind?: 'warn'|'danger'|'info', icon?: string|null, text: string|Node|Array,
 *           actions?: Array<{ label: string, onClick: Function }|Node>, cls?: string }} opts
 * @returns {() => void} remove
 */
export function banner(container, { kind = 'info', icon: iconName, text, actions = [], cls } = {}) {
  const k = Object.hasOwn(BANNER_ICONS, kind) ? kind : 'info';
  const ic = iconName === undefined ? BANNER_ICONS[k] : iconName;
  const acts = (Array.isArray(actions) ? actions : [actions]).filter(Boolean).map(bannerAction);
  const el = h('div', { class: ['banner', `banner--${k}`, cls], role: 'status' },
    ic && icon(ic, 'banner__ic'),
    h('span', { class: 'banner__text' }, text),
    acts.length > 0 && h('span', { class: 'banner__actions' }, acts));
  container?.prepend(el);
  return () => el.remove();
}

function bannerAction(a) {
  if (isNode(a)) return a;
  return h('button', { class: 'btn btn--text', type: 'button', onClick: () => safeCall(a.onClick) }, a.label);
}

// ---- overlays: sheets and dialogs share one stack (UX §3.8, §3.9, CONTRACT_CHANGES §8.1–8.2) -------------------

const overlays = [];             // open overlays, bottom → top: every sheet first, then dialogs
const registry = new Map();      // id → overlay (until it closes)
const scopes = [];               // trapFocus() containers (used when no overlay is open)
const pageKey = Date.now().toString(36);
let overlaySeq = 0;
let listening = false;
let pageInert = null;            // Map(element → its inert value before the first overlay opened)
let heights = null;              // 4.16.1: pageHeights(), to know the Android app's keyboard by

/**
 * Which open sheets a new sheet replaces (CONTRACT_CHANGES §8.2): a normal sheet replaces the other normal sheets
 * and stays above a base sheet; a base sheet (the paused sheet) replaces every open sheet.
 * 4.4: a sheet opened `over` another one leaves them all open, as a dialog does: a step of the form below it (film
 * yourself for your own exercise), where Back has to find the form as it was.
 * @param {{ id: string, base?: boolean }[]} open open sheets, bottom → top
 * @param {boolean} base whether the new sheet is a base sheet
 * @param {boolean} [over] whether the new sheet is a step of the one below it
 * @returns {{ replace: string[] }} ids, bottom → top
 */
export function planSheetOpen(open, base, over = false) {
  return { replace: over ? [] : open.filter((s) => base || !s.base).map((s) => s.id) };
}

/**
 * Bottom sheet (portrait / wide) or side sheet (landscape phone, by CSS) with grab handle, scrim, history entry
 * (Back closes it), Esc, drag-to-dismiss (> 80 px; rightwards on side sheets), focus trap and focus return.
 * Extensions: `cls` (modifier classes, e.g. 'sheet--pause'), `actions` (content of the sticky
 * `.sheet__actions` footer), `label` (aria-label when there is no title; otherwise the first heading inside
 * labels it), `initialFocus` (element or selector; default the first focusable element), `history: false` (no
 * history entry: for a sheet opened without a tap, e.g. by Back, where Chrome would make the entry below skippable;
 * Back then reaches it through closeTopOverlay()), `over` (4.4: the open sheets stay open below it).
 * `onClose(reason)` gets 'close' | 'scrim' | 'escape' | 'back' | 'drag' | 'replaced'.
 * @param {Node|string|Array} contentEl content of `.sheet__body`
 * @param {{ title?: string, sub?: string|Node, dismissible?: boolean, base?: boolean, onClose?: Function,
 *           cls?: string, actions?: Node|Array, label?: string, initialFocus?: Element|string,
 *           history?: boolean, over?: boolean }} [opts]
 * @returns {(reason?: string) => void} close
 */
export function sheet(contentEl, opts = {}) {
  const { title, sub, dismissible = true, base = false, over = false, onClose, cls, actions, label, initialFocus,
    history: withHistory = true } = opts;
  const id = nextOverlayId();
  const hasTitle = title !== null && title !== undefined && title !== '';
  const hasSub = sub !== null && sub !== undefined && sub !== '';
  const grab = dismissible ? h('div', { class: 'sheet__grab', 'aria-hidden': 'true' }) : null;
  const head = hasTitle || hasSub ? h('header', { class: 'sheet__head' },
    hasTitle && h('h2', { class: 'sheet__title', id: `${id}-title` }, title),
    hasSub && h('span', { class: 'sheet__sub' }, sub)) : null;
  const panel = h('section', {
    class: ['sheet', cls], role: 'dialog', 'aria-modal': 'true', tabindex: '-1',
    'aria-labelledby': hasTitle ? `${id}-title` : null, 'aria-label': hasTitle ? null : label,
  }, grab, head, h('div', { class: 'sheet__body' }, contentEl),
  actions !== null && actions !== undefined && h('footer', { class: 'sheet__actions' }, actions));
  if (!hasTitle && !label) labelByHeading(panel, id);
  const scrim = h('div', { class: 'scrim', 'aria-hidden': 'true' });
  return openOverlay({ id, kind: 'sheet', panel, scrim, base, over, dismissible, onClose, initialFocus,
    handles: [grab, head], history: withHistory !== false });
}

/**
 * Confirmation dialog (UX §3.9). Resolves true for the OK button, false for Cancel / Back / Esc / scrim.
 * The destructive (danger) action is never focused first: focus goes to the safe action.
 * @param {{ title?: string, body?: string|Node, okText?: string, cancelText?: string, danger?: boolean,
 *           focus?: 'cancel'|'ok' }} [opts]
 * @returns {Promise<boolean>}
 */
export function confirm({ title, body, okText, cancelText, danger = false, focus = 'cancel' } = {}) {
  return new Promise((resolve) => {
    let answer = false;
    const id = nextOverlayId();
    const hasBody = body !== null && body !== undefined && body !== '';
    const cancelBtn = h('button', { class: 'btn', type: 'button' }, cancelText ?? t('common.cancel'));
    const okBtn = h('button', { class: ['btn', danger ? 'btn--danger' : 'btn--primary'], type: 'button' },
      okText ?? t('common.done'));
    const panel = h('section', {
      class: 'dialog', role: 'dialog', 'aria-modal': 'true', tabindex: '-1',
      'aria-labelledby': title ? `${id}-title` : null, 'aria-describedby': hasBody ? `${id}-body` : null,
    }, title && h('h2', { class: 'dialog__title', id: `${id}-title` }, title),
    hasBody && h(isNode(body) ? 'div' : 'p', { class: 'dialog__body', id: `${id}-body` }, body),
    h('div', { class: 'dialog__actions' }, cancelBtn, okBtn));
    const close = openOverlay({
      id, kind: 'dialog', panel, scrim: h('div', { class: 'scrim scrim--dialog', 'aria-hidden': 'true' }),
      dismissible: true, initialFocus: danger || focus !== 'ok' ? cancelBtn : okBtn,
      onClose: () => resolve(answer),
    });
    cancelBtn.addEventListener('click', () => close('cancel'));
    okBtn.addEventListener('click', () => {
      answer = true;
      close('ok');
    });
  });
}

/**
 * Close every open sheet and dialog (dismissible or not), top first — e.g. when the app loses its window lock.
 * @param {string} [reason]
 */
export function closeAll(reason = 'close') {
  for (const o of overlays.slice().reverse()) closeOverlay(o, reason);
}

/**
 * Back that did not go through history (a CloseWatcher close request, e.g. Android's system Back during a ride):
 * close the top overlay when it is dismissible, rewinding its history entry like any other close.
 * @returns {boolean} true when an overlay was closed (false: nothing open, or the top one is not dismissible)
 */
export function closeTopOverlay() {
  const top = topOverlay();
  if (!top || !top.dismissible) return false;
  closeOverlay(top, 'close');
  return true;
}

function nextOverlayId() {
  overlaySeq += 1;
  return `ov-${pageKey}-${overlaySeq}`;
}

function labelByHeading(panel, id) {
  const heading = panel.querySelector('h1, h2, h3');
  if (!heading) return;
  if (!heading.id) heading.id = `${id}-h`;
  panel.setAttribute('aria-labelledby', heading.id);
}

function openOverlay(spec) {
  ensureGlobalListeners();
  const o = { ...spec, opener: document.activeElement, closed: false, cleanups: [] };
  registry.set(o.id, o);
  if (o.kind === 'sheet') replaceSheetsFor(o);
  insertOverlay(o);
  if (o.dismissible && o.history !== false) histOpen(o.id);
  wireOverlay(o);
  restack();
  syncPageInert();
  enter(o.scrim, o.panel);
  if (topOverlay() === o) focusInto(o);
  return (reason = 'close') => closeOverlay(o, reason);
}

function replaceSheetsFor(o) {
  const open = overlays.filter((x) => x.kind === 'sheet');
  const { replace } = planSheetOpen(open, o.base, o.over);
  for (const id of replace.reverse()) {     // top first, so its history entry can pass to the new sheet
    const old = registry.get(id);
    if (!old) continue;
    if (old.panel.contains(o.opener)) o.opener = old.opener;   // opened from inside it: return focus further back
    closeOverlay(old, 'replaced', { transferTo: o.dismissible ? o.id : null, restoreFocus: false });
  }
}

function insertOverlay(o) {
  const index = o.kind === 'sheet' ? overlays.filter((x) => x.kind === 'sheet').length : overlays.length;
  const above = overlays[index] ?? null;
  overlays.splice(index, 0, o);
  const root = byId('overlay-root') ?? document.body;
  if (above && above.scrim.parentNode === root) {
    root.insertBefore(o.scrim, above.scrim);
    root.insertBefore(o.panel, above.scrim);
  } else {
    root.append(o.scrim, o.panel);
  }
}

function wireOverlay(o) {
  const onScrim = () => { if (o.dismissible && topOverlay() === o) closeOverlay(o, 'scrim'); };
  o.scrim.addEventListener('click', onScrim);
  o.cleanups.push(() => o.scrim.removeEventListener('click', onScrim));
  if (o.kind !== 'sheet' || !o.dismissible) return;
  for (const handle of o.handles ?? []) if (handle) o.cleanups.push(dragToDismiss(o, handle));
}

function closeOverlay(o, reason = 'close', { transferTo = null, restoreFocus = true } = {}) {
  if (!o || o.closed) return;
  o.closed = true;
  const index = overlays.indexOf(o);
  const wasTop = index === overlays.length - 1;
  if (index !== -1) overlays.splice(index, 1);
  if (o.dismissible && reason !== 'back') histRelease(o.id, transferTo);
  registry.delete(o.id);
  for (const off of o.cleanups) safeCall(off);
  // 4.17.0: after a tap that closed it, the scrim takes a second one: it would land on the page behind (the tab bar)
  leave(o.scrim, null, NO_TAP.has(reason) ? 0 : SECOND_TAP_MS);
  leave(o.panel, o.slide ?? null);
  restack();
  syncPageInert();
  if (wasTop && restoreFocus) restoreFocusAfter(o);
  safeCall(o.onClose, reason);
}

const topOverlay = () => overlays[overlays.length - 1] ?? null;

/** Layering by stack position (z from the --z-sheet / --z-dialog tokens) and inert for everything but the top. */
function restack() {
  const depth = { sheet: 0, dialog: 0 };
  overlays.forEach((o, i) => {
    const z = o.kind === 'dialog' ? zToken('--z-dialog', 40) : zToken('--z-sheet', 30);
    const level = depth[o.kind]++;
    o.scrim.style.zIndex = String(z - 1 + level * 2);
    o.panel.style.zIndex = String(z + level * 2);
    const top = i === overlays.length - 1;
    o.panel.inert = !top;
    o.scrim.inert = !top;
  });
}

function zToken(name, fallback) {
  const v = parseInt(getComputedStyle(document.documentElement).getPropertyValue(name), 10);
  return Number.isFinite(v) ? v : fallback;
}

/** While any overlay is open the page behind it (#view, #tabs, the setup) is inert; toasts stay usable. */
function syncPageInert() {
  const anyOpen = overlays.length > 0;
  if (anyOpen && !pageInert) pageInert = new Map();
  for (const id of ['view', 'tabs', 'setup']) {   // 4.9: the setup lies over the page, and its sheets over it
    const el = byId(id);
    if (!el || !pageInert) continue;
    if (anyOpen) {
      if (!pageInert.has(el)) pageInert.set(el, el.inert);
      el.inert = true;
    }
  }
  if (!anyOpen && pageInert) {
    for (const [el, was] of pageInert) el.inert = was;
    pageInert = null;
  }
}

function focusInto(o) {
  const wanted = typeof o.initialFocus === 'string' ? o.panel.querySelector(o.initialFocus) : o.initialFocus;
  focusEl(wanted ?? focusables(o.panel)[0] ?? o.panel);
}

function restoreFocusAfter(o) {
  const top = topOverlay();
  const opener = o.opener;
  const usable = opener && opener.isConnected && !opener.closest?.('[inert]');
  if (usable && (!top || top.panel.contains(opener))) focusEl(opener);
  else if (top) focusInto(top);
}

/**
 * Where a sheet goes while the on-screen keyboard is open (UX §3.8): Chrome on Android leaves the page its size and
 * only shrinks the part that is seen, so a bottom sheet's Save button lay behind the keys. `lift` is how far from the
 * page's bottom the keys reach, `room` the height left above them (null: no keyboard). The Android app shrinks its
 * page instead (4.16.1): with `before`, the page's height before that, the sheet knows it too and has nothing to lift.
 * A page zoomed by hand has no keyboard, and a phone on its side has too little room: both stay as they are.
 * @param {{ page: number, seen: number, top?: number, scale?: number, before?: number }} view heights, offset and zoom of the view
 * @returns {{ lift: number, room: number|null }}
 */
export function keyboardRoom({ page, seen, top = 0, scale = 1, before = page }) {
  const taken = page - seen;
  if (!(taken >= KEYBOARD_MIN_PX || before - page >= KEYBOARD_MIN_PX) || !(seen >= KEYBOARD_ROOM_PX) || scale > 1.05) return { lift: 0, room: null };
  return { lift: Math.max(0, Math.round(taken - top)), room: Math.round(seen) };
}

/**
 * 4.16.1: the page's height, and its height without a keyboard (`full`): the tallest one at this width. A page that gets
 * shorter while nobody types, or that changes its width, is a split screen or a turned phone: its new height is the full one.
 * @param {{ width: number, height: number, full: number }|null} was
 * @param {{ width: number, height: number, typing: boolean }} now typing: a text field has the focus
 * @returns {{ width: number, height: number, full: number }}
 */
export function pageHeights(was, { width, height, typing }) {
  const anew = !was || width !== was.width || height > was.full || (height !== was.height && !typing);
  return { width, height, full: anew ? height : was.full };
}

/**
 * 4.17.1: how far the page is zoomed by hand. The Android app draws it at the phone's font size (PageZoom.kt), which the view
 * tells as a zoom too (1.4 on a phone with large text): with that no sheet ever made room for the keyboard there. Nobody
 * zooms by hand in the app.
 * @param {number} scale visualViewport.scale @param {string|undefined} shell <html data-shell>
 */
export const handZoom = (scale, shell) => (shell === 'android' ? 1 : scale);

/** Whether a keyboard may be open: a text field has the focus, in a window that has it, on a touch screen. */
function isTyping() {
  return TYPED.has(document.activeElement?.type) && document.hasFocus()
    && globalThis.matchMedia?.('(pointer: coarse)').matches === true;
}

function readHeights() {
  heights = pageHeights(heights, { width: window.innerWidth, height: window.innerHeight, typing: isTyping() });
  return heights;
}

/** Tells css/app.css about the keyboard (data-keyboard, --kb-lift, --kb-room); the field one types in stays in view. */
function onVisibleArea() {
  const view = window.visualViewport;
  const last = heights?.height;
  const { height, full } = readHeights();
  const root = document.documentElement;
  const { lift, room } = keyboardRoom({ page: height, seen: view.height, top: view.offsetTop,
    scale: handZoom(view.scale, root.dataset.shell), before: full });
  const field = document.activeElement;
  if (room === null) {
    delete root.dataset.keyboard;
    if (height !== last) keepInView(field);   // the app on its side: too low for more than this
    return;
  }
  const opens = !('keyboard' in root.dataset);
  const was = root.style.getPropertyValue('--kb-room');
  root.style.setProperty('--kb-lift', `${lift}px`);
  root.style.setProperty('--kb-room', `${room}px`);
  root.dataset.keyboard = '';
  // a search field goes to the top, for what it finds
  if (opens) keepInView(field, field?.type === 'search' ? 'start' : 'nearest');
  else if (was !== `${room}px`) keepInView(field);
}

/** With the keyboard open a sheet's form is low: the field one types in is not left half behind its buttons. */
function keepInView(field, block = 'nearest') {
  const open = 'keyboard' in document.documentElement.dataset || (heights !== null && heights.full - heights.height >= KEYBOARD_MIN_PX);
  if (open && field?.closest?.('.sheet__body')) field.scrollIntoView({ block });
}

function isSideSheet() {
  // the landscape-phone query of css/app.css section 14 (short narrow windows keep bottom sheets, UX §3.14)
  const query = '(orientation: landscape) and (max-height: 520px) and (min-width: 700px)';
  return globalThis.matchMedia?.(query).matches === true;
}

/**
 * Whether a drag of `distancePx` (down, or right on a side sheet) dismisses a sheet (UX §3.8: > 80 px).
 * @param {number} distancePx
 * @param {number} [thresholdPx]
 */
export function shouldDismissDrag(distancePx, thresholdPx = DRAG_DISMISS_PX) {
  return Number.isFinite(distancePx) && distancePx > thresholdPx;
}

function dragToDismiss(o, handle) {
  let drag = null;
  handle.style.touchAction = 'none';
  const down = (e) => {
    if (!e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0) || topOverlay() !== o) return;
    drag = { x: e.clientX, y: e.clientY, id: e.pointerId, side: isSideSheet(), d: 0 };
    try { handle.setPointerCapture(e.pointerId); } catch { /* capture is optional */ }
    o.panel.style.transition = 'none';
  };
  const move = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    drag.d = Math.max(0, drag.side ? e.clientX - drag.x : e.clientY - drag.y);
    o.panel.style.transform = drag.side ? `translateX(${drag.d}px)` : `translateY(${drag.d}px)`;
  };
  const up = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const { d, side } = drag;
    drag = null;
    o.panel.style.transition = '';
    if (e.type === 'pointerup' && shouldDismissDrag(d)) {
      o.slide = side ? 'translateX(100%)' : 'translateY(100%)';
      closeOverlay(o, 'drag');
    } else {
      o.panel.style.transform = '';
    }
  };
  const types = [['pointerdown', down], ['pointermove', move], ['pointerup', up], ['pointercancel', up]];
  for (const [type, fn] of types) handle.addEventListener(type, fn);
  return () => { for (const [type, fn] of types) handle.removeEventListener(type, fn); };
}

// ---- overlay history: one { overlay: id } entry per dismissible overlay, same hash ---------------------------

const hist = { entries: [], expected: 0, queue: [], timer: 0 };

/**
 * Which overlay history entries a popstate removed. `entries` are { id, open } in push order; `currentId` is
 * `event.state?.overlay` of the entry Back landed on. Returns null when that entry is not ours (Forward, a stale
 * entry from an earlier page life): the event is then left to other listeners.
 * @param {{ id: string, open: boolean }[]} entries
 * @param {string|null|undefined} currentId
 * @returns {{ keep: object[], popped: object[] } | null}
 */
export function poppedOverlays(entries, currentId) {
  if (currentId === null || currentId === undefined) return { keep: [], popped: entries.slice() };
  let i = entries.length - 1;
  while (i >= 0 && entries[i].id !== currentId) i -= 1;
  if (i === -1) return null;
  return { keep: entries.slice(0, i + 1), popped: entries.slice(i + 1) };
}

function histOpen(id) {
  histRun(() => {
    if (!registry.has(id) || hist.entries.some((e) => e.id === id)) return;   // closed already, or inherited
    history.pushState({ overlay: id }, '');
    hist.entries.push({ id, open: true });
  });
}

function histRelease(id, transferTo) {
  histRun(() => {
    const list = hist.entries;
    let i = list.length - 1;
    while (i >= 0 && list[i].id !== id) i -= 1;
    if (i === -1) return;
    const onTop = i === list.length - 1 && history.state?.overlay === id;
    if (onTop && transferTo && registry.has(transferTo)) {          // the replacing sheet inherits the entry
      history.replaceState({ overlay: transferTo }, '');
      list[i] = { id: transferTo, open: true };
    } else if (onTop) {                                               // rewind our own entry (same URL)
      list.splice(i, 1);
      expectPop();
      history.back();
    } else {
      list[i].open = false;                                           // buried: stays as a dead entry
    }
  });
}

/** History calls run in order; while a history.back() of ours is in flight, later calls wait for its popstate. */
function histRun(op) {
  hist.queue.push(op);
  flushHistory();
}

function flushHistory() {
  while (hist.queue.length && hist.expected === 0) {
    try { hist.queue.shift()(); } catch (err) { console.error('[dom] history', err); }
  }
}

function expectPop() {
  hist.expected += 1;
  clearTimeout(hist.timer);
  hist.timer = setTimeout(() => {         // the popstate never came (e.g. no earlier entry): carry on
    hist.expected = 0;
    flushHistory();
  }, 1000);
}

function onPopState(e) {
  if (hist.expected > 0) {                 // our own history.back(): nobody else must react to it
    hist.expected -= 1;
    e.stopImmediatePropagation();
    if (hist.expected === 0) {
      clearTimeout(hist.timer);
      flushHistory();
    }
    return;
  }
  const res = poppedOverlays(hist.entries, e.state?.overlay);
  if (!res) return;
  hist.entries = res.keep;
  const live = res.popped.filter((x) => x.open).map((x) => registry.get(x.id)).filter(Boolean);
  if (!live.length) return;
  e.stopImmediatePropagation();            // Back closed an overlay: the ride guard / router must not act
  for (const o of live.reverse()) closeOverlay(o, 'back');
}

// ---- focus ----------------------------------------------------------------------------------------------------

/**
 * Next index when Tab (or Shift+Tab with `back`) cycles through `count` items; -1 = focus is outside.
 * @param {number} current
 * @param {number} count
 * @param {boolean} [back]
 */
export function nextFocusIndex(current, count, back = false) {
  if (!(count > 0)) return -1;
  if (current < 0 || current >= count) return back ? count - 1 : 0;
  return back ? (current - 1 + count) % count : (current + 1) % count;
}

/**
 * Keep keyboard focus inside `container` until the returned release() is called (the innermost trap wins;
 * open sheets and dialogs always trap their own panel). Focus may also visit #toast-root (Undo).
 * @param {Element} container
 * @returns {() => void} release
 */
export function trapFocus(container) {
  if (!container) return () => {};
  ensureGlobalListeners();
  scopes.push(container);
  return () => {
    const i = scopes.lastIndexOf(container);
    if (i !== -1) scopes.splice(i, 1);
  };
}

function activeScope() {
  return topOverlay()?.panel ?? scopes[scopes.length - 1] ?? null;
}

function focusables(root) {
  return Array.from(root.querySelectorAll(FOCUSABLE)).filter((el) => !el.disabled && el.tabIndex >= 0
    && !el.closest('[inert]') && el.getAttribute('aria-hidden') !== 'true' && el.getClientRects().length > 0);
}

function focusEl(el) {
  try { el?.focus({ preventScroll: true }); } catch { /* detached */ }
}

/**
 * Registered once, at import time in a browser: listeners on the same target run in registration order (Chrome
 * included), so dom.js must subscribe to popstate before any view-level Back guard to stop the events it owns.
 */
function ensureGlobalListeners() {
  if (listening || typeof window === 'undefined' || typeof document === 'undefined') return;
  listening = true;
  window.addEventListener('popstate', onPopState, CAPTURE);
  document.addEventListener('keydown', onKeyDown, CAPTURE);
  document.addEventListener('focusin', onFocusIn, CAPTURE);
  for (const type of ['resize', 'scroll']) window.visualViewport?.addEventListener?.(type, onVisibleArea);
  if (window.visualViewport) readHeights();   // the page's height before any keyboard
}

ensureGlobalListeners();

function onKeyDown(e) {
  if (e.key === 'Escape') {
    const top = topOverlay();
    if (top && top.dismissible && !e.defaultPrevented) {
      e.preventDefault();
      e.stopPropagation();
      closeOverlay(top, 'escape');
    }
    return;
  }
  if (e.key !== 'Tab') return;
  const scope = activeScope();
  if (!scope) return;
  const items = focusables(scope);
  if (!items.length) {
    e.preventDefault();
    focusEl(scope);
    return;
  }
  const i = items.indexOf(document.activeElement);
  if (i === -1 || (e.shiftKey && i === 0) || (!e.shiftKey && i === items.length - 1)) {
    e.preventDefault();
    focusEl(items[nextFocusIndex(i, items.length, e.shiftKey)]);
  }
}

function onFocusIn(e) {
  const scope = activeScope();
  const target = e.target;
  globalThis.requestAnimationFrame?.(() => keepInView(target));
  if (!scope || !target || scope.contains(target) || byId('toast-root')?.contains(target)) return;
  focusEl(focusables(scope)[0] ?? scope);
}

// ---- hold-to-confirm (UX §4.2, §7.6) --------------------------------------------------------------------------

/**
 * Hold progress 0…1 after `elapsedMs` of a `holdMs` hold (linear).
 * @param {number} elapsedMs
 * @param {number} holdMs
 */
export function holdProgress(elapsedMs, holdMs) {
  if (!(holdMs > 0)) return 1;
  const p = elapsedMs / holdMs;
  if (!Number.isFinite(p) || p <= 0) return 0;
  return Math.min(1, p);
}

/**
 * Reduced-motion label step: 0 · 25 · 50 · 75 · 100 (%), rounded down.
 * @param {number} progress 0…1
 */
export function holdStep(progress) {
  if (!Number.isFinite(progress) || progress <= 0) return 0;
  return Math.min(100, Math.floor(progress * 4 + 1e-9) * 25);
}

/**
 * What a release after `pressMs` means: 'done' (held long enough), 'tap' (short press → the confirm dialog via the
 * click that follows) or 'hint' (released early → rewind + "Hold a little longer").
 * @param {number} pressMs
 * @param {number} holdMs
 * @param {number} [tapMaxMs]
 * @returns {'done'|'tap'|'hint'}
 */
export function holdReleaseAction(pressMs, holdMs, tapMaxMs = HOLD_TAP_MAX_MS) {
  if (pressMs >= holdMs) return 'done';
  return pressMs < tapMaxMs ? 'tap' : 'hint';
}

/**
 * After a completed hold or long-press: swallow the next click and context menu anywhere on the page, so lifting the
 * finger cannot activate the control that replaced the pressed one (the summary's Done after Hold to finish, a sheet
 * that opened under the finger). With `pointerId` the finger is still down and the `ms` window starts when it lifts.
 * The guard goes after one swallowed click, on the next pointerdown or keydown (a new, deliberate action, so keyboard
 * activation is never eaten), after the window, or after 10 s at most.
 * @param {{ pointerId?: number|null, ms?: number, target?: EventTarget|null }} [opts]
 * @returns {() => void} remove the guard
 */
export function swallowNextClick({ pointerId = null, ms = RELEASE_SWALLOW_MS, target = globalThis } = {}) {
  if (typeof target?.addEventListener !== 'function') return () => {};
  let held = pointerId;
  let timer = 0;
  let cap = 0;
  let on = true;
  const off = () => {
    if (!on) return;
    on = false;
    clearTimeout(timer);
    clearTimeout(cap);
    for (const [type, fn] of types) target.removeEventListener(type, fn, CAPTURE);
  };
  const startWindow = () => {
    clearTimeout(timer);
    timer = setTimeout(off, ms);
  };
  const onClick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation?.();
    off();
  };
  const onMenu = (e) => e.preventDefault();
  const onLift = (e) => {
    if (held === null || e.pointerId !== held) return;
    held = null;
    startWindow();
  };
  const types = [['click', onClick], ['contextmenu', onMenu], ['pointerdown', off], ['keydown', off],
    ['pointerup', onLift], ['pointercancel', onLift]];
  for (const [type, fn] of types) target.addEventListener(type, fn, CAPTURE);
  if (held === null) startWindow();
  cap = setTimeout(off, 10_000);
  return off;
}

/**
 * Make `button` a hold-to-confirm control (`.btn--hold`, or the lock chip): `--p` 0→1 while held (`.is-holding`),
 * 10 ms vibration at the start and 40 ms at completion, `.is-done` + "Saving…" when done, rewind + hint on an
 * early release (`.is-early` for 2 s). A click without a completed hold (tap, Enter / Space, TalkBack) opens
 * `confirm` (focus on the safe action) and completes on OK. Reduced motion: stepped "Hold · 50 %" label.
 * If onDone returns a promise the done state stays until it settles (a rejection or `false` resets the
 * button); a synchronous onDone resets it on the next frame (the unlock chip). Label texts change only when the
 * button has a `.btn__label` (its icon is kept). Extensions: `labels` ({ holding, early, done } overrides, or null
 * for no label changes), `tapMaxMs`.
 * @param {HTMLElement} button
 * @param {{ ms?: number, onDone?: () => any, confirm?: { title: string, body?: string, okText?: string,
 *           cancelText?: string } | null, labels?: object|null, tapMaxMs?: number }} [opts]
 * @returns {() => void} dispose
 */
export function holdButton(button, opts = {}) {
  if (!button) return () => {};
  const { ms = 1200, onDone, confirm: ask = null, labels, tapMaxMs = HOLD_TAP_MAX_MS } = opts;
  const textNode = labelTextNode(button.querySelector('.btn__label'));
  const idleText = textNode?.data ?? '';
  const words = textNode && labels !== null
    ? { holding: t('hold.holding'), early: t('hold.early'), done: t('hold.saving'), ...labels } : null;
  const st = { state: 'idle', pointer: null, pressAt: 0, raf: 0, hint: 0, mute: 0, awaitUp: null,
    reduced: false, asking: false, disposed: false };
  const setText = (s) => { if (textNode && textNode.data !== s) textNode.data = s; };
  const setP = (p) => button.style.setProperty('--p', String(p));
  const reducedText = (p) => t('hold.reduced', { pct: holdStep(p) });
  const undescribe = describeHold(button);

  const clearHint = () => {
    clearTimeout(st.hint);
    button.classList.remove('is-early');
  };
  const toIdle = () => {
    cancelAnimationFrame(st.raf);
    clearHint();
    Object.assign(st, { state: 'idle', pointer: null, raf: 0 });
    button.classList.remove('is-holding', 'is-done');
    button.removeAttribute('aria-busy');
    setP(0);
    if (words) setText(idleText);
  };
  const showHint = () => {
    clearHint();
    if (words) setText(words.early);
    button.classList.add('is-early');
    st.hint = setTimeout(() => {
      button.classList.remove('is-early');
      if (words && st.state === 'idle') setText(idleText);
    }, HOLD_HINT_MS);
  };
  const complete = (fromHold, heldPointer = null) => {
    cancelAnimationFrame(st.raf);
    clearHint();
    Object.assign(st, { state: 'done', pointer: null, raf: 0 });
    button.classList.remove('is-holding');
    button.classList.add('is-done');
    button.setAttribute('aria-busy', 'true');
    setP(1);
    if (words) setText(words.done);
    if (fromHold) {
      tapBuzz(40);
      swallowNextClick({ pointerId: heldPointer });   // the release must not land on what replaces this button
    }
    finishDone(onDone, () => { if (!st.disposed) toIdle(); });
  };
  const frame = () => {
    st.raf = 0;
    if (st.state !== 'holding') return;
    const p = holdProgress(performance.now() - st.pressAt, ms);
    if (!st.reduced) setP(p.toFixed(3));
    else if (words) setText(reducedText(p));
    else setP(holdStep(p) / 100);
    if (p < 1) {
      st.raf = requestAnimationFrame(frame);
      return;
    }
    const held = st.pointer;
    st.awaitUp = held;                               // the finger is still down: swallow the click after it lifts
    complete(true, held);
  };
  const release = (cancelled, stillDown = false) => {
    const action = holdReleaseAction(performance.now() - st.pressAt, ms, tapMaxMs);
    if (action === 'done') {
      st.mute = cancelled ? 0 : performance.now() + 500;
      complete(true, stillDown ? st.pointer : null);
      return;
    }
    toIdle();
    if (action === 'tap' && !cancelled) return;      // the click that follows opens the dialog
    st.mute = performance.now() + 1000;              // swallow the click that follows a slide-off / early release
    if (action === 'hint') showHint();
  };
  const onDown = (e) => {
    if (st.state !== 'idle' || !e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
    clearHint();
    Object.assign(st, { state: 'holding', pointer: e.pointerId, pressAt: performance.now(), mute: 0,
      awaitUp: null, reduced: prefersReducedMotion() });
    button.classList.add('is-holding');
    if (words) setText(st.reduced ? reducedText(0) : words.holding);
    tapBuzz(10);
    st.raf = requestAnimationFrame(frame);
  };
  const onMove = (e) => {
    if (st.state !== 'holding' || e.pointerId !== st.pointer) return;
    if (outsideRect(button.getBoundingClientRect(), e.clientX, e.clientY, HOLD_SLIDE_PX)) release(true, true);
  };
  const onUp = (e) => {
    if (e.pointerId === st.awaitUp) {
      st.awaitUp = null;
      st.mute = performance.now() + 500;             // the click of this completed press follows at once
    } else if (st.state === 'holding' && e.pointerId === st.pointer) {
      release(false);
    }
  };
  const onCancel = (e) => {
    if (e.pointerId === st.awaitUp) st.awaitUp = null;
    else if (st.state === 'holding' && e.pointerId === st.pointer) release(true);
  };
  const onClick = (e) => {
    e.preventDefault();
    if (st.state !== 'idle') return;
    if (performance.now() < st.mute) {
      st.mute = 0;
      return;
    }
    askInstead();
  };
  const askInstead = async () => {
    if (!ask) {
      showHint();
      return;
    }
    if (st.asking) return;
    st.asking = true;
    let ok = false;
    try { ok = await confirm({ focus: 'cancel', ...ask }); } finally { st.asking = false; }
    if (ok && st.state === 'idle' && !st.disposed) complete(false);
  };
  const noMenu = (e) => e.preventDefault();

  const types = [['pointerdown', onDown], ['pointermove', onMove], ['pointerup', onUp],
    ['pointercancel', onCancel], ['click', onClick], ['contextmenu', noMenu]];
  for (const [type, fn] of types) button.addEventListener(type, fn);
  setP(0);
  return () => {
    st.disposed = true;
    for (const [type, fn] of types) button.removeEventListener(type, fn);
    toIdle();
    undescribe();
  };
}

function finishDone(onDone, reset) {
  let result;
  try {
    result = onDone?.();
  } catch (err) {
    console.error('[dom] hold onDone failed', err);
    reset();
    return;
  }
  if (result && typeof result.then === 'function') {
    result.then((v) => { if (v === false) reset(); }, (err) => {
      console.error('[dom] hold onDone rejected', err);
      reset();
    });
  } else {
    requestAnimationFrame(reset);
  }
}

function labelTextNode(labelEl) {
  if (!labelEl) return null;
  const nodes = Array.from(labelEl.childNodes).filter((n) => n.nodeType === 3 && n.data.trim());
  if (nodes.length) return nodes[nodes.length - 1];
  const node = document.createTextNode('');
  labelEl.appendChild(node);
  return node;
}

let hintSeq = 0;

/** Give a hold control its "Press and hold, or activate to confirm." description unless it has one. */
function describeHold(button) {
  if (button.hasAttribute('aria-describedby')) return () => {};
  hintSeq += 1;
  const hint = h('span', { class: 'u-sr', id: `hold-hint-${pageKey}-${hintSeq}` }, t('sr.holdHint'));
  button.after(hint);
  button.setAttribute('aria-describedby', hint.id);
  return () => {
    hint.remove();
    button.removeAttribute('aria-describedby');
  };
}

function outsideRect(r, x, y, tolerance) {
  return x < r.left - tolerance || x > r.right + tolerance || y < r.top - tolerance || y > r.bottom + tolerance;
}

function prefersReducedMotion() {
  return globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
}

// ---- long-press (UX §7.6, §7.8) -------------------------------------------------------------------------------

/**
 * Whether a pointer moved further than `tolerancePx` from where it went down (Euclidean).
 * @param {number} dx
 * @param {number} dy
 * @param {number} tolerancePx
 */
export function movedBeyond(dx, dy, tolerancePx) {
  return dx * dx + dy * dy > tolerancePx * tolerancePx;
}

/**
 * Fire `onFire(target)` after a `ms` press that stays within `tolerancePx` (a larger move is a swipe), with a
 * 10 ms vibration; the click and context menu that follow a fired long-press are swallowed.
 * Extensions: `selector` delegates to matching descendants of `el` (onFire gets the matched element);
 * `keyboard` (default true) also fires on Enter when the target itself has focus (UX §12).
 * @param {Element} el
 * @param {{ ms?: number, tolerancePx?: number, onFire: (target: Element) => void, selector?: string|null,
 *           keyboard?: boolean }} opts
 * @returns {() => void} dispose
 */
export function longPress(el, { ms = 500, tolerancePx = 10, onFire, selector = null, keyboard = true } = {}) {
  if (!el || typeof onFire !== 'function') return () => {};
  let timer = 0;
  let press = null;
  let swallowClick = false;
  const targetOf = (node) => {
    if (!selector) return el;
    const match = node?.closest?.(selector);
    return match && el.contains(match) ? match : null;
  };
  const cancel = () => {
    clearTimeout(timer);
    timer = 0;
    press = null;
  };
  const fire = () => {
    const target = press?.target;
    const pointerId = press?.id ?? null;
    cancel();
    if (!target) return;
    swallowClick = true;
    tapBuzz(10);
    swallowNextClick({ pointerId });   // the release must not land on a control onFire puts under the finger
    safeCall(onFire, target);
  };
  const onDown = (e) => {
    cancel();
    swallowClick = false;
    if (e.isPrimary === false || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const target = targetOf(e.target);
    if (!target) return;
    press = { x: e.clientX, y: e.clientY, id: e.pointerId, target };
    timer = setTimeout(fire, ms);
  };
  const onMove = (e) => {
    if (press && e.pointerId === press.id && movedBeyond(e.clientX - press.x, e.clientY - press.y, tolerancePx)) {
      cancel();
    }
  };
  const onEnd = (e) => { if (press && e.pointerId === press.id) cancel(); };
  const onClick = (e) => {
    if (!swallowClick) return;
    swallowClick = false;
    e.preventDefault();
    e.stopPropagation();
  };
  const onMenu = (e) => { if (press || swallowClick) e.preventDefault(); };
  const onKey = (e) => {
    if (!keyboard || e.key !== 'Enter' || e.repeat) return;
    const target = targetOf(e.target);
    if (!target || target !== e.target) return;
    e.preventDefault();
    safeCall(onFire, target);
  };
  const types = [['pointerdown', onDown, BUBBLE], ['pointermove', onMove, BUBBLE], ['pointerup', onEnd, BUBBLE],
    ['pointercancel', onEnd, BUBBLE], ['click', onClick, CAPTURE], ['contextmenu', onMenu, CAPTURE],
    ['keydown', onKey, BUBBLE]];
  for (const [type, fn, phase] of types) el.addEventListener(type, fn, phase);
  return () => {
    cancel();
    for (const [type, fn, phase] of types) el.removeEventListener(type, fn, phase);
  };
}

// ---- number fit rule (UX §4.6) --------------------------------------------------------------------------------

/**
 * Font size (px) that fits `length` characters: min(token, (available − unit) / (length × ratio)), never below
 * `minPx`. Returns the token size when nothing can be measured (no layout yet), null without a token size.
 * @param {{ tokenPx: number, availablePx: number, unitPx?: number, length: number, ratio?: number,
 *           minPx?: number }} m
 * @returns {number|null}
 */
export function fitFontSize({ tokenPx, availablePx, unitPx = 0, length, ratio = FIT_RATIO, minPx = 8 }) {
  if (!Number.isFinite(tokenPx) || tokenPx <= 0) return null;
  if (!(length > 0) || !Number.isFinite(availablePx) || availablePx <= 0) return tokenPx;
  const room = availablePx - (Number.isFinite(unitPx) ? unitPx : 0);
  return Math.max(minPx, Math.min(tokenPx, room / (length * ratio)));
}

const fitMemo = new WeakMap();   // element → { len, px, opts }

/**
 * Apply the fit rule to a numeral (`.hero__num`, `.tile__num`, `.level-num .tile__num`, landscape
 * `.rhead__clock`): only when its text length changed since the last call, or with `{ force: true }` (resize /
 * rotation). Writes an inline font-size only when the numeral must shrink. Extensions: `available` (px, or
 * (el) => px; default the parent's content width — pass it when the parent shrink-wraps the number, e.g.
 * ring inner diameter − 12 for the landscape clock), `unitWidth` (px or fn; default the siblings' widths),
 * `ratio`. Options are remembered for later forced refits.
 * @param {HTMLElement} el
 * @param {{ force?: boolean, available?: number|Function, unitWidth?: number|Function, ratio?: number }} [opts]
 * @returns {number|null} the font size in px
 */
export function fitNumber(el, opts = {}) {
  if (!el) return null;
  const memo = fitMemo.get(el);
  const { force = false, ...rest } = opts;
  const o = { ...(memo?.opts ?? {}), ...rest };
  const len = (el.textContent ?? '').length;
  if (!force && memo && memo.len === len) return memo.px;
  el.style.removeProperty('font-size');
  const tokenPx = parseFloat(getComputedStyle(el).fontSize);
  const availablePx = typeof o.available === 'function' ? o.available(el) : o.available ?? innerWidth(el.parentElement);
  const unitPx = typeof o.unitWidth === 'function' ? o.unitWidth(el) : o.unitWidth ?? siblingsWidth(el);
  const px = fitFontSize({ tokenPx, availablePx, unitPx, length: len, ratio: o.ratio });
  if (px !== null && px < tokenPx - 0.1) el.style.fontSize = `${px.toFixed(1)}px`;
  fitMemo.set(el, { len, px, opts: o });
  return px;
}

/**
 * Re-run fitNumber({ force: true }) on every `selector` match inside `container` when the container resizes
 * (rotation, number-size setting), at most once per frame.
 * @param {Element} container
 * @param {string} selector
 * @returns {() => void} dispose
 */
export function fitOnResize(container, selector) {
  if (!container || typeof ResizeObserver !== 'function') return () => {};
  let raf = 0;
  const ro = new ResizeObserver(() => {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      for (const el of qsa(selector, container)) fitNumber(el, { force: true });
    });
  });
  ro.observe(container);
  return () => {
    ro.disconnect();
    cancelAnimationFrame(raf);
  };
}

function innerWidth(el) {
  if (!el) return NaN;
  const cs = getComputedStyle(el);
  return el.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
}

function siblingsWidth(el) {
  const parent = el.parentElement;
  if (!parent) return 0;
  const others = Array.from(parent.children).filter((c) => c !== el);
  const gap = parseFloat(getComputedStyle(parent).columnGap) || 0;
  return others.reduce((sum, c) => sum + c.getBoundingClientRect().width + gap, 0);
}

// ---- announcements, touch lock, idle timer, tap guard ----------------------------------------------------------

let announceTimer = 0;

/**
 * Announce an event through the polite #sr-live region (UX §12: events only, never live values).
 * @param {string} text
 */
export function announce(text) {
  const live = globalThis.document?.getElementById('sr-live');
  if (!live || text === null || text === undefined || text === '') return;
  clearTimeout(announceTimer);
  live.textContent = '';                 // re-announce identical text
  announceTimer = setTimeout(() => { live.textContent = String(text); }, 60);
}

/**
 * Touch lock (UX §7.10): while locked, clicks, long-presses and context menus inside `root` are swallowed in the
 * capture phase except on `allowEl` (the lock chip: element, selector or () => element). Scrolling and page swipes
 * keep working (pointerdown is stopped, never prevented). Each swallowed tap calls onSwallow at most every 3 s —
 * by default the toast "Locked — hold the lock for 1 second" with a 30 ms vibration.
 * Extensions (opts): `isLocked` (default `<html data-lock="on">`), `onSwallow`, `throttleMs`, `now`.
 * @param {EventTarget} root
 * @param {Element|string|(() => Element)|null} allowEl
 * @param {{ isLocked?: () => boolean, onSwallow?: (e: Event) => void, throttleMs?: number,
 *           now?: () => number }} [opts]
 * @returns {() => void} dispose
 */
export function swallowWhenLocked(root, allowEl, opts = {}) {
  if (!root) return () => {};
  const { isLocked = htmlLocked, onSwallow = lockedTouch, throttleMs = LOCK_TOAST_MS, now = Date.now } = opts;
  let last = -Infinity;
  const handler = (e) => {
    if (!isLocked() || isAllowed(allowEl, e.target)) return;
    e.stopPropagation();
    if (e.type === 'pointerdown') return;
    if (e.cancelable) e.preventDefault();
    const at = now();
    if (at - last >= throttleMs) {
      last = at;
      safeCall(onSwallow, e);
    }
  };
  const types = ['pointerdown', 'click', 'dblclick', 'contextmenu'];
  for (const type of types) root.addEventListener(type, handler, CAPTURE);
  return () => { for (const type of types) root.removeEventListener(type, handler, CAPTURE); };
}

function htmlLocked() {
  return globalThis.document?.documentElement?.dataset?.lock === 'on';
}

function lockedTouch() {
  toast(t('lock.toast'));
  tapBuzz(30);
}

function isAllowed(allow, target) {
  let el = allow;
  if (typeof allow === 'function') el = allow();
  else if (typeof allow === 'string') el = globalThis.document?.querySelector(allow);
  return !!(el && target && (el === target || (typeof el.contains === 'function' && el.contains(target))));
}

/**
 * Touch-idle timer for the auto-lock (UX §7.10): calls onIdle once `ms` pass without a pointerdown / keydown
 * inside `root` (capture phase, so taps swallowed by the lock still count); every touch restarts the countdown.
 * Extension: `timers` ({ setTimeout, clearTimeout }) for tests.
 * @param {EventTarget} root
 * @param {number} ms
 * @param {() => void} onIdle
 * @param {{ setTimeout?: Function, clearTimeout?: Function }} [timers]
 * @returns {{ reset: () => void, stop: () => void }}
 */
export function idleTimer(root, ms, onIdle, timers = {}) {
  const set = timers.setTimeout ?? ((fn, d) => setTimeout(fn, d));
  const clr = timers.clearTimeout ?? ((id) => clearTimeout(id));
  let id = null;
  let stopped = false;
  const fire = () => {
    id = null;
    if (!stopped) safeCall(onIdle);
  };
  const reset = () => {
    if (stopped) return;
    if (id !== null) clr(id);
    id = set(fire, ms);
  };
  const types = ['pointerdown', 'keydown'];
  for (const type of types) root?.addEventListener(type, reset, CAPTURE);
  reset();
  return {
    reset,
    stop() {
      stopped = true;
      if (id !== null) clr(id);
      id = null;
      for (const type of types) root?.removeEventListener(type, reset, CAPTURE);
    },
  };
}

/**
 * Leading-edge tap guard (UX §7.6 debounce: Pause / Resume 600 ms, Lap 2 s, Start ride 1 s, others 300 ms):
 * calls `fn` at most once per `ms`; calls inside the window are ignored.
 * @template {Function} F
 * @param {F} fn
 * @param {number} [ms]
 * @param {() => number} [now]
 * @returns {F}
 */
export function tapGuard(fn, ms = 300, now = () => performance.now()) {
  let last = -Infinity;
  return function guarded(...args) {
    const at = now();
    if (at - last < ms) return undefined;
    last = at;
    return fn.apply(this, args);
  };
}

// ---- shared bits ----------------------------------------------------------------------------------------------

function byId(id) {
  return globalThis.document?.getElementById(id) ?? null;
}

function enter(...els) {
  for (const el of els) el.getBoundingClientRect();   // commit the start state so the open transition runs
  for (const el of els) el.classList.add('is-open');
}

/**
 * Animate a scrim / sheet / dialog / toast out, then remove it: `.is-closing` (css/app.css runs the exit animation;
 * removal on its 'animationend', or after a fallback delay without one). `slide` (a transform) instead slides a
 * dragged sheet away from where the finger left it; `hold` (ms, 4.17.0) keeps it in the way of taps for that long.
 */
function leave(el, slide = null, hold = 0) {
  let gone = false;
  const remove = () => {
    if (gone) return;
    gone = true;
    el.remove();
  };
  el.classList.remove('is-open');
  if (hold) {
    el.classList.add('is-closing');
    setTimeout(remove, hold);
    return;
  }
  el.inert = true;
  if (slide) {
    el.style.transition = `transform ${LEAVE_MS}ms cubic-bezier(.3, 0, 1, 1)`;
    el.style.transform = slide;
  } else {
    el.classList.add('is-closing');
    el.addEventListener('animationend', (e) => { if (e.target === el) remove(); });
  }
  setTimeout(remove, slide ? LEAVE_MS : LEAVE_MS + 300);
}

function safeCall(fn, ...args) {
  if (typeof fn !== 'function') return undefined;
  try {
    return fn(...args);
  } catch (err) {
    console.error('[dom] callback failed', err);
    return undefined;
  }
}

// Translate mode (4.16, tools/translate/): a tool for the rider and a reviewer, not for the app's users. js/ui/strings.js
// loads this file only when the address says ?translate=1 (the tab then remembers it until ?translate=0 or Stop).
// Texts changed in the translation page (localStorage `momentum.translate.v1`, the page's own store) are laid over the
// dictionary, so the app shows them. "Pick", then a tap on a text (or Alt+click at any time), finds the key or keys
// that make that text and shows its English, German and French: a change shows on the screen at once and goes into the
// same store, where the translation page finds it to save or download. Nothing here touches the rider's data.

import { textProblem } from '../tools/translate/dict-file.mjs';
import { fixTypography } from '../tools/translate/typography.mjs';

const STORE = 'momentum.translate.v1';
const FLAG = 'momentum.translate';
const LANGS = ['en', 'de', 'fr'];
const PAGE = new URL('../tools/translate/', import.meta.url).href;

let lang = 'en';
let dicts = { en: {}, de: {}, fr: {} };
let store = { v: 1, edits: { en: {}, de: {}, fr: {} }, base: {}, decided: {} };
let matchers = null;
let picking = false;
let bar = null;
let panel = null;
let ring = null;
let overlayTo = null;   // strings.js setOverlay(): the texts this tab lays over the dictionary

// ---- the store (shared with the translation page) ------------------------------------------------------------------

function readStore() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORE) || 'null');
    const raw = parsed && typeof parsed === 'object' ? parsed : {};   // none: no changes (cleared in another tab)
    for (const l of LANGS) store.edits[l] = raw.edits?.[l] && typeof raw.edits[l] === 'object' ? raw.edits[l] : {};
    store.base = raw.base && typeof raw.base === 'object' ? raw.base : {};
    store.decided = raw.decided && typeof raw.decided === 'object' ? raw.decided : {};
    store.by = raw.by;
  } catch {
    // no storage: changes live as long as this page
  }
}

function writeStore() {
  try {
    localStorage.setItem(STORE, JSON.stringify({ ...store, v: 1, at: Date.now() }));
  } catch {
    // no storage
  }
}

const current = (l, key) => (Object.hasOwn(store.edits[l], key) ? store.edits[l][key] : dicts[l][key] ?? '');

function setEdit(l, key, value) {
  const file = dicts[l][key];
  const id = `${l}|${key}`;
  if (value === file) {
    delete store.edits[l][key];
    delete store.base[id];
  } else {
    store.edits[l][key] = value;
    if (!Object.hasOwn(store.base, id)) store.base[id] = file;
  }
  writeStore();
  matchers = null;
  updateBar();
}

// ---- finding the key of a text on the screen ------------------------------------------------------------------------

const norm = (s) => String(s).replace(/[\s\u00A0\u202F]+/g, ' ').replace(/\u00AD/g, '').trim();
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A template as a pattern for its shown text: {x} any text, [ … ] maybe there, ** gone. */
function matcher(key, tpl) {
  const open = (tpl.match(/\[/g) ?? []).length;
  const balanced = open === (tpl.match(/\]/g) ?? []).length;
  let src = '';
  let literal = 0;   // fixed letters outside [ optional parts ]: what the text must show
  let depth = 0;
  const names = [];
  for (const part of norm(tpl).split(/(\{[A-Za-z0-9_]+\}|\[|\]|\*\*)/)) {
    if (!part || part === '**') continue;
    if (balanced && part === '[') { src += '(?:'; depth += 1; }
    else if (balanced && part === ']') { src += ')?'; depth -= 1; }
    else if (/^\{[A-Za-z0-9_]+\}$/.test(part)) { src += '(.+?)'; names.push(part.slice(1, -1)); }
    else { src += escRe(part).replace(/ /g, '\\s*'); if (!depth) literal += part.trim().length; }
  }
  try {
    return { key, re: new RegExp(`^\\s*${src}\\s*$`, 'is'), literal, names, exact: !names.length };
  } catch {
    return null;
  }
}

function allMatchers() {
  if (!matchers) {
    matchers = [];
    for (const key of Object.keys(dicts.en)) {
      const m = matcher(key, current(lang, key));
      if (m && (m.exact ? m.literal > 0 : m.literal >= 3)) matchers.push(m);
    }
  }
  return matchers;
}

/** The keys whose text is `s`, best first. A pattern that is mostly {placeholders} says little, so it must match a short text. */
function keysFor(s) {
  const text = norm(s);
  if (!text || text.length > 600) return [];
  const out = [];
  for (const m of allMatchers()) {
    if (!m.exact && m.literal < text.length * 0.35) continue;
    if (m.re.test(text)) out.push({ key: m.key, score: m.exact ? 10_000 + m.literal : m.literal });
  }
  return out.sort((a, b) => b.score - a.score);
}

/** The texts a tapped element may show, nearest first: its own, its parents' (a sentence with a bold part), its labels. */
function textsAround(el) {
  const out = [];
  let node = el;
  for (let depth = 0; node && depth < 4 && node !== document.body; depth++, node = node.parentElement) {
    const own = [...node.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(' ');
    if (norm(own)) out.push(own);
    if (norm(node.textContent)) out.push(node.textContent);
    for (const attr of ['aria-label', 'title', 'placeholder', 'alt', 'value']) {
      const v = node.getAttribute?.(attr);
      if (v && norm(v)) out.push(v);
    }
  }
  return [...new Set(out.map(norm))].filter(Boolean);
}

/** The keys of the nearest text that has any: an exact text first, then patterns with the most fixed words. */
function identify(el) {
  let nearest = null;
  for (const s of textsAround(el)) {
    const hits = keysFor(s).slice(0, 8).map((hit) => ({ ...hit, shown: s }));
    if (!hits.length) continue;
    if (hits[0].score >= 10_000) return hits;   // the very text of a key: done
    nearest ??= hits;   // a pattern: kept, unless a parent shows the very text of a key
  }
  return nearest ?? [];
}

/** The texts a card or a row holds: for a tap beside the words. */
function identifyInside(el) {
  const seen = new Map();
  for (const child of el.querySelectorAll('*')) {
    if (seen.size >= 8) break;
    const t = norm(child.textContent);
    if (!t || child.children.length > 2 || child.closest('[data-translate-ui]')) continue;
    for (const hit of keysFor(t).slice(0, 3)) if (!seen.has(hit.key)) seen.set(hit.key, { ...hit, shown: t });
  }
  return [...seen.values()].sort((x, y) => y.score - x.score).slice(0, 8);
}

const hasOwnText = (el) => [...el.childNodes].some((n) => n.nodeType === 3 && norm(n.textContent))
  || ['aria-label', 'title', 'placeholder', 'alt'].some((a) => norm(el.getAttribute(a) ?? ''));

/**
 * The elements whose words lie under a point, the last drawn first. Found by position, because a see-through layer
 * (the walkthrough's) makes the page below it unreachable for a tap.
 */
function wordsAt(x, y) {
  const out = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const el = n.parentElement;
    if (!el || !norm(n.textContent) || el.closest('[data-translate-ui], script, style')) continue;
    range.selectNodeContents(n);
    for (const r of range.getClientRects()) {
      if (x >= r.left - 2 && x <= r.right + 2 && y >= r.top - 2 && y <= r.bottom + 2) { out.push(el); break; }
    }
  }
  return out.reverse();
}

/** The keys at a point: the words under the finger first, then labels (an icon button), then what a card holds. */
function identifyAt(x, y, target) {
  const stack = (document.elementsFromPoint?.(x, y) ?? [target]).filter((e) => !e.closest('[data-translate-ui]'));
  const worded = [...[target, ...stack].filter(hasOwnText), ...wordsAt(x, y)].filter((e, i, all) => all.indexOf(e) === i);
  for (const e of worded.slice(0, 8)) {
    const hits = identify(e);
    if (hits.length) return hits;
  }
  const top = stack[0] ?? target;
  const hits = identify(top);
  return hits.length ? hits : identifyInside(top);
}

// ---- showing a change at once ---------------------------------------------------------------------------------------

/** The new text with the values the old one showed (matched by placeholder name), [ ] and ** dropped. */
function refill(oldTpl, newTpl, shown) {
  const m = matcher('', oldTpl);
  const hit = m?.re.exec(norm(shown));
  const values = {};
  if (hit) m.names.forEach((name, i) => { values[name] = hit[i + 1] ?? ''; });
  return newTpl.replace(/\*\*/g, '').replace(/\[([^[\]]*)\]/g, (_, inner) => {
    const names = [...inner.matchAll(/\{([A-Za-z0-9_]+)\}/g)].map((x) => x[1]);
    return names.every((n) => values[n]) ? inner : '';
  }).replace(/\{([A-Za-z0-9_]+)\}/g, (_, n) => values[n] ?? `{${n}}`);
}

function repaint(key, oldTpl, newTpl) {
  const m = matcher(key, oldTpl);
  if (!m) return 0;
  let n = 0;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT);
  const hits = [];
  for (let el = walker.nextNode(); el; el = walker.nextNode()) {
    if (el.closest('[data-translate-ui]') || el.children.length > 3) continue;
    const t = norm(el.textContent);
    if (t && m.re.test(t) && ![...el.children].some((c) => m.re.test(norm(c.textContent)))) hits.push(el);
  }
  for (const el of hits) {
    el.textContent = refill(oldTpl, newTpl, el.textContent);
    n += 1;
  }
  return n;
}

// ---- the bar and the panel --------------------------------------------------------------------------------------------

const css = `
[data-translate-ui] { all: initial; font: 13px/1.35 system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; color: #1d2330; }
[data-translate-ui] * { box-sizing: border-box; font: inherit; color: inherit; }
.tm-bar { position: fixed; left: 8px; bottom: 8px; z-index: 2147483000; display: flex; gap: 6px; align-items: center;
  background: #1d2330; color: #fff; border-radius: 10px; padding: 6px 8px; box-shadow: 0 4px 18px #0004; }
.tm-bar b { color: #fff; font-weight: 600; margin-right: 2px; }
.tm-bar button, .tm-bar a, .tm-panel button, .tm-panel a { all: unset; cursor: pointer; border-radius: 6px; padding: 3px 8px;
  background: #fff; color: #1d2330; font: 600 12px system-ui, sans-serif; }
.tm-bar button[aria-pressed=true] { background: #8bd16a; }
.tm-bar .tm-n { color: #c9d1dd; font-size: 12px; }
.tm-ring { position: fixed; z-index: 2147482999; pointer-events: none; border: 2px solid #e8590c; border-radius: 4px;
  background: #e8590c18; display: none; }
.tm-panel { position: fixed; right: 8px; bottom: 8px; z-index: 2147483001; width: min(440px, calc(100vw - 16px));
  max-height: min(72vh, 640px); overflow: auto; background: #fff; border: 1px solid #d5dae2; border-radius: 12px;
  box-shadow: 0 10px 40px #0004; padding: 10px 12px; display: block; }
.tm-panel .tm-keys { display: flex; flex-wrap: wrap; gap: 4px; margin: 4px 0 8px; }
.tm-panel .tm-keys button { background: #eef0f4; font: 11px ui-monospace, Consolas, monospace; }
.tm-panel .tm-keys button[aria-pressed=true] { background: #2f6f1d; color: #fff; }
.tm-panel .tm-key { font: 600 12px ui-monospace, Consolas, monospace; word-break: break-all; display: block; }
.tm-panel label { display: block; margin-top: 8px; font-size: 11px; color: #5d6676; text-transform: uppercase; letter-spacing: .04em; }
.tm-panel textarea { display: block; width: 100%; margin-top: 2px; min-height: 40px; resize: vertical; padding: 5px 7px;
  border: 1px solid #d5dae2; border-radius: 6px; background: #fbfcfe; font: 13px/1.35 system-ui, sans-serif; }
.tm-panel textarea.tm-cur { border-color: #2f6f1d; background: #fffbe6; }
.tm-panel .tm-warn { color: #c62828; font-size: 12px; margin-top: 2px; }
.tm-panel .tm-was { color: #5d6676; font-size: 12px; margin-top: 2px; }
.tm-panel .tm-acts { display: flex; gap: 6px; justify-content: flex-end; margin-top: 10px; }
.tm-panel .tm-acts button, .tm-panel .tm-acts a { background: #eef0f4; }
.tm-panel .tm-none { color: #5d6676; }
`;

function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null && v !== false) n.setAttribute(k, v === true ? '' : v);
  for (const kid of kids.flat()) if (kid != null && kid !== false) n.append(kid);
  return n;
}

function countChanges() {
  return LANGS.reduce((n, l) => n + Object.keys(store.edits[l]).filter((k) => store.edits[l][k] !== dicts[l][k]).length, 0);
}

function updateBar() {
  const n = bar?.querySelector('.tm-n');
  if (n) n.textContent = `${countChanges()} changed`;
}

function buildBar() {
  document.head.append(el('style', { 'data-translate-ui': '' }, css));
  ring = el('div', { class: 'tm-ring', 'data-translate-ui': '' });
  const pick = el('button', { type: 'button', 'aria-pressed': 'false', title: 'Then tap a text (Alt+click works any time)' }, 'Pick');
  pick.addEventListener('click', () => setPicking(!picking));
  const stop = el('button', { type: 'button', title: 'Leave translate mode' }, 'Stop');
  stop.addEventListener('click', () => {
    try { sessionStorage.removeItem(FLAG); } catch { /* none */ }
    const url = new URL(location.href);
    url.searchParams.delete('translate');
    location.replace(url.href);
  });
  bar = el('div', { class: 'tm-bar', 'data-translate-ui': '' }, el('b', {}, `Translate · ${lang.toUpperCase()}`), pick,
    el('a', { href: `${PAGE}?view=${lang === 'fr' ? 'en,fr' : 'en,de'}`, target: '_blank', rel: 'noopener' }, 'Texts page'),
    stop, el('span', { class: 'tm-n' }));
  document.body.append(ring, bar);
  updateBar();
}

function setPicking(on) {
  picking = on;
  bar?.querySelector('button')?.setAttribute('aria-pressed', String(on));
  document.documentElement.style.cursor = on ? 'crosshair' : '';
  if (!on && ring) ring.style.display = 'none';
}

function showRing(target) {
  if (!ring) return;
  if (!target || target.closest('[data-translate-ui]')) { ring.style.display = 'none'; return; }
  const r = target.getBoundingClientRect();
  Object.assign(ring.style, { display: 'block', left: `${r.left - 2}px`, top: `${r.top - 2}px`, width: `${r.width + 4}px`, height: `${r.height + 4}px` });
}

function closePanel() {
  panel?.remove();
  panel = null;
}

function openPanel(hits) {
  closePanel();
  panel = el('div', { class: 'tm-panel', 'data-translate-ui': '', role: 'dialog', 'aria-label': 'Translate this text' });
  if (!hits.length) {
    panel.append(el('p', { class: 'tm-none' }, 'No text of the dictionaries matches here. It may be a number, a name, or a text the app puts together from several parts: try a word nearer the middle.'));
    const close = el('button', { type: 'button' }, 'Close');
    close.addEventListener('click', closePanel);
    panel.append(el('div', { class: 'tm-acts' }, close));
    document.body.append(panel);
    return;
  }
  let chosen = hits[0];
  const body = el('div');
  const keys = el('div', { class: 'tm-keys' });
  if (hits.length > 1) {
    for (const hit of hits) {
      const b = el('button', { type: 'button', 'aria-pressed': String(hit === chosen), title: 'Several texts match: pick the one' }, hit.key);
      b.addEventListener('click', () => {
        chosen = hit;
        keys.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
        fill();
      });
      keys.append(b);
    }
  }
  const fill = () => {
    body.textContent = '';
    const { key } = chosen;
    body.append(el('span', { class: 'tm-key' }, key));
    for (const l of LANGS) {
      const ta = el('textarea', { lang: l, class: l === lang ? 'tm-cur' : '', spellcheck: 'true' });
      ta.value = current(l, key);
      const warn = el('div', { class: 'tm-warn' });
      const was = el('div', { class: 'tm-was' });
      const show = () => {
        const v = ta.value.replace(/\s*\n\s*/g, ' ').trim();
        const problem = l === 'en' ? '' : textProblem(key, v, current('en', key));
        warn.textContent = problem ? `Will not save: ${problem}` : '';
        was.textContent = v !== dicts[l][key] ? `was: ${dicts[l][key]}` : '';
      };
      let timer = 0;
      ta.addEventListener('input', () => {
        clearTimeout(timer);
        timer = setTimeout(() => {
          const raw = ta.value.replace(/\s*\n\s*/g, ' ').trim();
          if (!raw) return;
          const value = l === 'en' ? raw : fixTypography(l, raw);
          const before = current(l, key);
          if (value === before) { show(); return; }
          setEdit(l, key, value);
          if (l === lang) repaint(key, before, value);
          show();
        }, 350);
      });
      show();
      body.append(el('label', {}, `${{ en: 'English', de: 'Deutsch', fr: 'Français' }[l]}${l === lang ? ' · on the screen' : ''}`), ta, warn, was);
    }
    const open = el('a', { href: `${PAGE}?view=${lang === 'fr' ? 'en,fr' : 'en,de'}#${encodeURIComponent(key)}`, target: '_blank', rel: 'noopener' }, 'In the texts page');
    const close = el('button', { type: 'button' }, 'Close');
    close.addEventListener('click', closePanel);
    body.append(el('div', { class: 'tm-acts' }, open, close));
    setTimeout(() => body.querySelector('textarea.tm-cur')?.focus(), 0);
  };
  fill();
  panel.append(keys, body);
  document.body.append(panel);
}

// ---- events ---------------------------------------------------------------------------------------------------------

function onPointer(ev) {
  const target = ev.target;
  if (!(target instanceof Element) || target.closest('[data-translate-ui]')) return;
  if (!picking && !ev.altKey) return;
  if (ev.type !== 'touchstart') ev.preventDefault();
  ev.stopPropagation();
  ev.stopImmediatePropagation();
  if (ev.type === 'click') {
    openPanel(identifyAt(ev.clientX, ev.clientY, target));
    setPicking(false);
  }
}

function wire() {
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'touchstart']) {
    window.addEventListener(type, onPointer, { capture: true, passive: false });
  }
  window.addEventListener('mousemove', (ev) => { if (picking) showRing(ev.target instanceof Element ? ev.target : null); }, true);
  window.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && (picking || panel)) { setPicking(false); closePanel(); }
  }, true);
  // The translation page (another tab) writes the same store: its texts show when the app draws a page again.
  window.addEventListener('storage', (ev) => {
    if (ev.key === STORE) { readStore(); overlayTo?.(store.edits[lang]); matchers = null; updateBar(); }
  });
}

/**
 * Starts translate mode: reads the store, lays its texts for this language over the dictionary, adds the bar.
 * @param {{ lang: string, setOverlay: (map: object|null) => void }} opts
 */
export async function start({ lang: uiLang, setOverlay }) {
  lang = LANGS.includes(uiLang) ? uiLang : 'en';
  const mods = await Promise.all(LANGS.map((l) => import(`../js/i18n/${l}.js`)));
  dicts = Object.fromEntries(LANGS.map((l, i) => [l, mods[i].STRINGS]));
  readStore();
  overlayTo = setOverlay;
  setOverlay(store.edits[lang]);
  // setEdit() keeps writing into this same object, so new texts reach the next drawing of a page too.
  const ready = () => { buildBar(); wire(); };
  globalThis.momentumTranslate = { identifyAt, keysFor, wordsAt, current };   // for a look from the console
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready, { once: true });
  else ready();
}

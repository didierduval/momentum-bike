// 2.1 fix C-settings (the 2.1 integration check's Settings group; UX_SPEC §5.7, §7.40, §9.26, ARCHITECTURE §10 D39):
// Settings › Strength has one rest row, as an exercise has one rest (no "Rest between exercises", which changed
// nothing); the rest sheet types "1:30" or seconds on a keyboard that has ':', as its hint says, and a typed time off
// the 15 s grid says so instead of turning "2" into 0:00; the three 1.x sheets break a long word inside their boxes
// (?lang=qps at 360 px); the docs count the rows the code has. Each case fails on 2efaa15, before the fix.
// Run: node --test tests/fix21-settings.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as S from '../js/ui/views/settings.js';
import * as C from '../js/ui/controls.js';
import { STRINGS, t } from '../js/ui/strings.js';
import { LIMITS, mergeSettings, patchSettings } from '../js/core/settings.js';
import { pseudo } from '../dev/pseudo-locale.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const SRC = read('js/ui/views/settings.js');
const UX = read('docs/UX_SPEC.md');
const NO_GOAL = Object.freeze({ strengthGoalShown: () => false, equipmentRowValue: () => '3 bands · 4 dumbbells' });

// ---- one rest row (settings-1, R1, docs-1) --------------------------------------------------------------------------

test('Settings › Strength: one rest row, Rest between sets — no Rest between exercises, which changed nothing', () => {
  assert.deepEqual(S.pageRows('strength'), ['restSet', 'prepSec', 'switchSec', 'adjustSec', 'autoNext', 'repSets',
    'weightStep', 'figures', 'equipment']);   // 3.4 Switch sides; 3.6 − and + buttons
  const code = SRC.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
  assert.doesNotMatch(code, /restMove/, 'no row, no sheet branch, no summary part');
  for (const k of ['set.strength.restMove', 'set.strength.restMove.help']) assert.equal(STRINGS[k], undefined, k);
  assert.equal(STRINGS['set.sum.strength'], 'Rest {set}[ · {equipment}]');
  // the stored 2.0 setting stays (additive and harmless), and the hub never says it
  const settings = mergeSettings({ strength: { restSetSec: 75, restMoveSec: 240 } });
  assert.equal(settings.strength.restMoveSec, 240);
  assert.equal(S.hubSummaries({ settings, records: [] }, NO_GOAL).strength.text, 'Rest 1:15 · 3 bands · 4 dumbbells');
  assert.equal(S.hubSummaries({ settings, records: [] }, { ...NO_GOAL, equipmentRowValue: () => '' }).strength.text,
    'Rest 1:15');
  // its help says what the one rest is (UX §7.36: after each set, and before the next exercise the same rest)
  assert.equal(STRINGS['set.strength.restSet.help'],
    'For new exercises in Sets workouts: after each set and before the next exercise. Each workout can change it.');
});

// ---- the typed rest (settings-3) ------------------------------------------------------------------------------------

test('parseRestText: "1:30" or seconds, as the hint says; off the 15 s grid → the nearest step, never 0:00', () => {
  const lim = LIMITS.restSetSec;
  assert.deepEqual(lim, { min: 0, max: 300, step: 15 });
  const same = (text, value) => assert.deepEqual(S.parseRestText(text, lim),
    { value, raw: value, message: null, params: null }, String(text));
  same('1:30', 90);
  same('90', 90);
  same(' 2:15 ', 135);
  same('0', 0);
  same('0:00', 0);
  same('45,4', 45);
  same('300', 300);
  same('5:00', 300);
  const said = { message: 'set.strength.rest.step', params: { step: { sec: 15 } } };
  const moved = (text, value, raw) => assert.deepEqual(S.parseRestText(text, lim), { value, raw, ...said }, text);
  moved('2', 15, 2);         // 2 seconds is no step; a typed rest never becomes no rest (0:00), and the field says why
  moved('7', 15, 7);
  moved('22', 15, 22);
  moved('23', 30, 23);
  moved('100', 105, 100);
  moved('1:37', 90, 97);
  moved('1:38', 105, 98);
  assert.deepEqual(S.parseRestText('6:00', lim), { value: 300, raw: 360, message: 'valid.high', params: null });
  assert.deepEqual(S.parseRestText('999', lim), { value: 300, raw: 999, message: 'valid.high', params: null });
  for (const bad of ['', 'abc', '1:75', '1:2', '-5', null, ':30', '2 min']) {
    assert.deepEqual(S.parseRestText(bad, lim), { value: null, raw: null, message: null, params: null }, String(bad));
  }
  // the sheet's stepper passes its own limits and step; without any, the rest's
  assert.deepEqual(S.parseRestText('2', { ...lim, decimals: 0 }), S.parseRestText('2'));
  assert.equal(t(said.message, said.params), 'Rests go in steps of 0:15.');
});

test('copy: the rest sheet\'s hint and line are i18n-ready — numbers through params and format.js, no glyphs', () => {
  for (const k of ['set.strength.rest.typed', 'set.strength.rest.step']) {
    assert.equal(typeof STRINGS[k], 'string', k);
    assert.doesNotMatch(STRINGS[k], /\d/, `${k}: no number typed into the copy`);
    assert.doesNotMatch(STRINGS[k], /[♥✓⏸▲▼↑↓↻⚡⚑✕●■★]/u, k);
  }
  assert.equal(t('set.strength.rest.typed', { clock: { sec: 90 }, seconds: 90 }),
    'Tap the time to type it: 1:30, or 90 for seconds.');
  assert.match(SRC, /hint: t\('set\.strength\.rest\.typed', \{ clock: \{ sec: 90 \}, seconds: 90 \}\)/,
    'built when the sheet opens, never at import time');
  assert.match(pseudo(STRINGS['set.strength.rest.typed']), /\{clock\}.*\{seconds\}/, 'the pseudo-locale keeps them');
});

// ---- a small fake DOM (the view and the controls) -------------------------------------------------------------------

class FakeText {
  constructor(data) {
    this.nodeType = 3;
    this.data = String(data);
    this.parentNode = null;
  }

  get textContent() { return this.data; }

  set textContent(v) { this.data = String(v); }

  remove() { this.parentNode?._drop(this); }
}

class FakeEl {
  constructor(tag) {
    this.nodeType = 1;
    this.tagName = String(tag).toUpperCase();
    this.childNodes = [];
    this.parentNode = null;
    this.attrs = new Map();
    this.dataset = {};
    this.listeners = new Map();
    this.connected = false;
    this.style = { setProperty() {} };
    const cls = new Set();
    this.cls = cls;
    this.classList = {
      add: (...c) => c.forEach((x) => cls.add(x)), remove: (...c) => c.forEach((x) => cls.delete(x)),
      contains: (c) => cls.has(c),
      toggle: (c, on = !cls.has(c)) => { if (on) cls.add(c); else cls.delete(c); return on; },
    };
  }

  setAttribute(k, v) {
    this.attrs.set(k, String(v));
    if (k === 'class') for (const c of String(v).split(/\s+/).filter(Boolean)) this.cls.add(c);
  }

  getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null; }

  hasAttribute(k) { return this.attrs.has(k); }

  removeAttribute(k) { this.attrs.delete(k); }

  get id() { return this.getAttribute('id') ?? ''; }

  get hidden() { return this.attrs.has('hidden'); }

  set hidden(v) { if (v) this.attrs.set('hidden', ''); else this.attrs.delete('hidden'); }

  get disabled() { return this.attrs.has('disabled'); }

  set disabled(v) { if (v) this.attrs.set('disabled', ''); else this.attrs.delete('disabled'); }

  set tabIndex(v) { this.attrs.set('tabindex', String(v)); }

  get isConnected() {
    for (let n = this; n; n = n.parentNode) if (n.connected) return true;
    return false;
  }

  get textContent() { return this.childNodes.map((c) => c.textContent).join(''); }

  set textContent(v) {
    for (const c of this.childNodes) c.parentNode = null;
    this.childNodes = v === '' ? [] : [new FakeText(v)];
    for (const c of this.childNodes) c.parentNode = this;
  }

  get firstChild() { return this.childNodes[0] ?? null; }

  get lastChild() { return this.childNodes.at(-1) ?? null; }

  _drop(n) {
    const i = this.childNodes.indexOf(n);
    if (i >= 0) this.childNodes.splice(i, 1);
    n.parentNode = null;
  }

  _insert(i, nodes) {
    const list = nodes.map((n) => (typeof n === 'string' ? new FakeText(n) : n));
    for (const n of list) n.parentNode?._drop(n);
    this.childNodes.splice(i, 0, ...list);
    for (const n of list) n.parentNode = this;
  }

  appendChild(n) { this._insert(this.childNodes.length, [n]); return n; }

  append(...nodes) { this._insert(this.childNodes.length, nodes); }

  prepend(...nodes) { this._insert(0, nodes); }

  before(...nodes) { const p = this.parentNode; p._insert(p.childNodes.indexOf(this), nodes); }

  after(...nodes) { const p = this.parentNode; p._insert(p.childNodes.indexOf(this) + 1, nodes); }

  replaceWith(n) { const p = this.parentNode; const i = p.childNodes.indexOf(this); p._drop(this); p._insert(i, [n]); }

  replaceChildren(...nodes) {
    for (const c of this.childNodes) c.parentNode = null;
    this.childNodes = [];
    this._insert(0, nodes);
  }

  remove() { this.parentNode?._drop(this); }

  contains(n) {
    for (let x = n; x; x = x.parentNode) if (x === this) return true;
    return false;
  }

  _all() {
    const out = [];
    for (const c of this.childNodes) if (c.nodeType === 1) out.push(c, ...c._all());
    return out;
  }

  _match(sel) {
    if (sel.startsWith('.')) return sel.slice(1).split('.').every((c) => this.cls.has(c));
    return this.tagName === sel.toUpperCase();
  }

  querySelectorAll(sel) {
    const scoped = /^:scope > (.+)$/.exec(sel);
    if (scoped) return this.childNodes.filter((c) => c.nodeType === 1 && c._match(scoped[1]));
    return this._all().filter((e) => e._match(sel));
  }

  querySelector(sel) { return this.querySelectorAll(sel)[0] ?? null; }

  closest(sel) {
    for (let n = this; n && n.nodeType === 1; n = n.parentNode) if (n._match(sel)) return n;
    return null;
  }

  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }

  removeEventListener(type, fn) {
    const list = this.listeners.get(type) ?? [];
    const i = list.indexOf(fn);
    if (i >= 0) list.splice(i, 1);
  }

  dispatch(type, extra = {}) {
    const ev = { type, target: this, isPrimary: true, preventDefault() {}, stopPropagation() {}, ...extra };
    for (let n = this; n; n = n.parentNode) {
      ev.currentTarget = n;
      for (const fn of [...(n.listeners?.get(type) ?? [])]) fn(ev);
    }
  }

  click() { if (!this.disabled) this.dispatch('click'); }

  focus() { globalThis.document.activeElement = this; }

  select() {}

  scrollTo() {}

  scrollIntoView() {}
}

function fakeDocument() {
  return { createElement: (tag) => new FakeEl(tag), createElementNS: (ns, tag) => new FakeEl(tag),
    createTextNode: (s) => new FakeText(s), activeElement: null, body: new FakeEl('body') };
}

function emitter() {
  const map = new Map();
  return {
    on(type, fn) {
      if (!map.has(type)) map.set(type, new Set());
      map.get(type).add(fn);
      return () => map.get(type)?.delete(fn);
    },
    emit(type, payload) { for (const fn of [...(map.get(type) ?? [])]) fn(payload); },
  };
}

const tick = () => new Promise((r) => setTimeout(r, 5));

/** Mount the Settings view on the fake DOM (as tests/settings-hub.test.mjs does): { root, sheets, saves, unmount }. */
async function mount(query, { settings = {} } = {}) {
  globalThis.document = fakeDocument();
  const root = new FakeEl('main');
  root.connected = true;
  const sheets = [];
  const saves = [];
  const events = emitter();
  const ctx = {
    settings: mergeSettings({ onboarded: true, ...settings }),
    saveSettings(patch) {
      saves.push(patch);
      this.settings = patchSettings(this.settings, patch);
      events.emit('settings');
      return Promise.resolve(this.settings);
    },
    ui: {
      sheet: (content, opts) => {
        const entry = { content, opts, closed: null };
        sheets.push(entry);
        return (reason = 'close') => { if (!entry.closed) { entry.closed = reason; opts?.onClose?.(reason); } };
      },
      toast: () => {}, banner: () => () => {}, confirm: async () => false,
    },
    router: { go: () => {}, back: () => {} },
    db: { rides: { list: async () => [] }, estimate: async () => ({ usage: 1, persisted: false }),
      kv: { get: async () => null, set: async () => {} } },
    events, library: null, bike: null, hrm: null, recorder: { state: 'idle' }, version: '2.1.0', update: null,
  };
  S.default.mount(root, ctx, { id: null, query }, { ...NO_GOAL, openEquipmentSheet: () => () => {} });
  await tick();
  return { root, ctx, sheets, saves, unmount: () => S.default.unmount() };
}

/** Tap a stepper's value, type `text`, press Enter. */
function typeInto(stepperEl, text) {
  stepperEl.querySelector('.num-stepper__value').click();
  const input = stepperEl.querySelector('.input');
  assert.ok(input, 'the value turned into a field');
  input.value = text;
  input.dispatch('keydown', { key: 'Enter' });
  return input;
}

test('view: the rest sheet types on a keyboard with ":", its hint says how, a typed "2" is 0:15 and said', async () => {
  const keep = globalThis.document;
  try {
    const m = await mount({ section: 'strength' });
    const row = m.root.querySelectorAll('.list-row').find((r) => r.dataset.row === 'restSet');
    assert.equal(row.querySelector('.list-row__value').textContent, '1:00');
    row.click();
    const sheet = m.sheets.at(-1);
    assert.equal(sheet.opts.title, 'Rest between sets');
    assert.ok(sheet.content.some((n) => n?.textContent === STRINGS['set.strength.restSet.help']), 'its help leads');
    const field = sheet.content.find((n) => n?.querySelector?.('.num-stepper'));
    const stepper = field.querySelector('.num-stepper');
    const value = field.querySelector('.num-stepper__value');
    const hint = field.querySelector('.field__hint');
    const line = field.querySelector('.field__error');
    assert.equal(hint.textContent, 'Tap the time to type it: 1:30, or 90 for seconds.');
    assert.deepEqual(value.getAttribute('aria-describedby').split(' '), [hint.id, line.id], 'the hint and the line');
    // the field: a keyboard that has ':' (Android's number pad has none), the drawn time to start from
    value.click();
    const input = field.querySelector('.input');
    assert.equal(input.getAttribute('inputmode'), 'text');
    assert.equal(input.value, '1:00');
    assert.equal(input.getAttribute('aria-describedby'), value.getAttribute('aria-describedby'));
    input.value = '2';
    input.dispatch('keydown', { key: 'Enter' });
    assert.equal(field.querySelector('.num-stepper__value').textContent, '0:15', '2 seconds: the first step, a rest');
    assert.equal(line.hidden, false);
    assert.equal(line.textContent, 'Rests go in steps of 0:15.');
    typeInto(stepper, '1:30');
    assert.equal(value.textContent, '1:30');
    assert.equal(line.hidden, true, 'a time on the grid needs no word');
    typeInto(stepper, '100');
    assert.equal(value.textContent, '1:45');
    assert.equal(line.textContent, 'Rests go in steps of 0:15.');
    typeInto(stepper, '90');
    assert.equal(value.textContent, '1:30');
    assert.equal(line.hidden, true);
    typeInto(stepper, '6:00');
    assert.equal(value.textContent, '5:00');
    assert.equal(line.textContent, t('valid.high'));
    typeInto(stepper, '0');
    assert.equal(value.textContent, '0:00', 'no rest, when typed');
    assert.equal(line.hidden, true);
    sheet.opts.onClose('close');
    await tick();
    assert.deepEqual(m.saves.at(-1), { strength: { restSetSec: 0 } });
    m.unmount();
  } finally {
    globalThis.document = keep;
  }
});

test('controls: parse gets the stepper\'s step, a message keeps its params, describedBy names value and field', () => {
  const keep = globalThis.document;
  globalThis.document = fakeDocument();
  try {
    const limits = [];
    const said = [];
    const host = new FakeEl('div');
    const st = C.numStepper({ value: 60, min: 0, max: 300, step: 15, snap: true, label: 'Rest', describedBy: 'h e',
      format: (v) => `${v}s`, parse: (text, lim) => {
        limits.push(lim);
        return text === 'x' ? { value: 30, raw: 31, message: 'set.strength.rest.step', params: { step: { sec: 15 } } }
          : { value: 45, raw: 45, message: null, params: { ignored: true } };
      }, onMessage: (key, params) => said.push([key, params]) });
    host.append(st.el);
    assert.equal(st.valueEl.getAttribute('aria-describedby'), 'h e');
    const input = typeInto(st.el, 'x');
    assert.equal(input.getAttribute('aria-describedby'), 'h e');
    assert.equal(input.getAttribute('inputmode'), 'numeric', 'the default keypad is unchanged');
    assert.deepEqual(limits[0], { min: 0, max: 300, decimals: 0, step: 15 });
    assert.deepEqual(said.at(-1), ['set.strength.rest.step', { step: { sec: 15 } }]);
    assert.equal(st.value, 30);
    typeInto(st.el, 'y');
    assert.deepEqual(said.at(-1), [null, null], 'no message, no params');
    assert.equal(st.value, 45);
    st.destroy();
    const plain = C.numStepper({ value: 5, min: 0, max: 10, label: 'n' });
    assert.equal(plain.valueEl.hasAttribute('aria-describedby'), false, 'nothing to describe: no attribute');
    plain.destroy();
    const line = C.fieldError('e1');
    line.show('set.strength.rest.step', { step: { sec: 15 } });
    assert.equal(line.el.textContent, 'Rests go in steps of 0:15.');
    assert.equal(line.el.hidden, false);
    line.show('valid.high');
    assert.equal(line.el.textContent, 'That looks high — check it?');
    line.show(null);
    assert.equal(line.el.hidden, true);
    assert.equal(line.el.textContent, '');
  } finally {
    globalThis.document = keep;
  }
});

// ---- the three sheets under ?lang=qps (settings-4) ------------------------------------------------------------------

test('css: a word longer than its box breaks inside the sheet lead, the steps and the ride-screen tiles', () => {
  const css = read('css/app.css').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.match(css, /\.sheet__lead \{[^}]*overflow-wrap: anywhere;/, 'General › Zone colours, every lead');
  assert.match(css, /\.sheet li \{[^}]*overflow-wrap: anywhere;/, 'Bike not listed? and its numbered steps');
  assert.match(css, /\.layout-map__name \{[^}]*overflow-wrap: anywhere;/, 'Ride screen: the tiles\' names');
  assert.match(css, /\.layout-map__name > span \{ min-width: 0; \}/, 'the name, a flex item, may shrink');
  const name = /h\('span', \{ class: 'layout-map__name' \}, m \? icon\([^)]*\) : null,\n\s+h\('span', null, name\)\)/;
  assert.match(SRC, name, 'the name the rule finds: a span beside the icon');
});

// ---- the docs count what the code has (docs-1) ----------------------------------------------------------------------

test('docs: UX §5.7, §7.40, §9.26, ARCHITECTURE D39 and CONTRACT_CHANGES §1.1 say 61 rows and one rest', () => {
  const counts = S.PAGE_KEYS.map((p) => S.pageRows(p).length);
  const total = counts.reduce((a, b) => a + b, 0);
  assert.equal(total, 87);   // General › Reminders (docs/reminders.md); 4.16: the app's General › Shortcuts; the Android app's General › Health Connect (§11.7); 2.2: General › Language; 2.3.1: I use an exercise bike, What's new; 2.10.2: Share;
  // 2.11.0: Heart-rate alert; 3.2: General › Activities; 3.4: Strength › Switch sides; 3.6: Strength › − and + buttons;
  // 3.7: Appearance › Accent colour; 3.10: the Account page (4 rows); 3.15: Floating numbers, Notification numbers,
  // Home-screen widget (D58); 4.3: General › Also share (D66); 4.9: Goals › Set up my goals (D72); 4.10: the Walkthrough page (D74);
  // 4.14: Account › Health data on the server (D78)
  const s740 = UX.slice(UX.indexOf('\n### 7.40 '), UX.indexOf('\n## 8. '));
  const head = /\*\*(\d+) rows, at most 11 a page:\*\* ([^—]+)—/.exec(s740);
  assert.equal(Number(head[1]), total);
  assert.deepEqual([...head[2].matchAll(/\d+/g)].map((x) => Number(x[0])), counts);
  assert.match(s740, /the seven rows of\s+Strength/);
  assert.match(s740, /Strength › 1–7\./);
  const s57 = UX.slice(UX.indexOf('\n### 5.7 Settings'), UX.indexOf('\n#### 5.7.1 '));
  const example = /\[i-dumbbell\]\s+Strength\s+>\s+(.+)$/m.exec(s57)[1].trim();
  assert.equal(example, S.hubSummaries({ settings: mergeSettings({}), records: [] }, NO_GOAL).strength.text);
  assert.doesNotMatch(s57, /\| Rest between exercises \|/, 'no table row for it');
  assert.doesNotMatch(UX, /\{move\}/);
  const s926 = UX.slice(UX.indexOf('\n### 9.26 '), UX.indexOf('\n### 9.27 '));
  assert.doesNotMatch(s926, /restMove/);
  assert.match(s926, /Strength the rest between sets \(m:ss\)/);
  const arch = read('docs/ARCHITECTURE.md');
  const d39 = arch.slice(arch.indexOf('- **D39 '), arch.indexOf('- **D40 '));
  assert.match(d39, new RegExp(`${total} rows, at most 11 a page`));
  assert.match(d39, /`strength\.restMoveSec` stays in the settings without a row/);
  const cc = read('docs/CONTRACT_CHANGES.md');
  const comment = cc.slice(cc.indexOf('    restMoveSec: 90,'), cc.indexOf('    weightStep: 1,'));
  assert.match(comment.replace(/\s*\/\/\s*/g, ' '), /unused and without a Settings row since 2\.1/);
});

// 2.1 integration fixes, group B (the Workouts tab, the workout page, the exercise sheet and what's new; UX_SPEC
// §5.13, §5.14, §9.21, §9.27): Kettlebell 15 "needs kettlebell" only (W1), an intervals block says its rest between
// rounds (W3, R6), the "needs …" tag wraps (W4), a chip's tap keeps its row where it was scrolled (W5), the goblet
// squat names both its kinds (W6), no empty HOW TO (W7, E11), "Only what I have" before an answer is body weight
// only (W8), a moving exercise's "Longest set" (W9), [+] New › Bike workout opens the bike editor titled My bike
// workouts (E9), a note keeps its line breaks (E10), and a visit of the tab no longer closes what's new (UPG-1).
// The views run on the real js/ui/dom.js over a small DOM below. Run: node --test tests/fix21-workouts.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as dom from '../js/ui/dom.js';
import { t } from '../js/ui/strings.js';
import { CATALOGUE, exerciseById } from '../js/core/exercises.js';
import { STRENGTH_LIBRARY, strengthWorkoutById } from '../js/core/strength-library.js';
import { validateEquipment, validateLibrary } from '../js/core/library.js';
import { DEFAULT_SETTINGS } from '../js/core/settings.js';
import * as M from '../js/ui/workouts-model.js';
import workoutsView from '../js/ui/views/workouts.js';
import createView from '../js/ui/views/create.js';   // 3.5 (D51): + New is Create's
import workoutView from '../js/ui/views/workout.js';   // 3.5: the stray "false" under a workout's page
import { newCombo } from '../js/core/combo.js';
import { READY_OUTDOOR } from '../js/core/outdoor-workouts.js';
import { isHold, openExerciseSheet } from '../js/ui/exercise-sheet.js';
import { mountWhatsNew, readUiMemory, whatsNewDue, WHATS_NEW_RELEASE } from '../js/ui/whats-new.js';
import { openMyWorkouts } from '../js/ui/workout-editor.js';
import { machineTabs } from '../js/ui/machine-tabs.js';   // 4.0.1 (D63)
import { mergeSettings } from '../js/core/settings.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const text = (v) => (typeof v === 'string' ? v : v?.key ? t(v.key, v.params ?? {}) : '');
const kit = (equipment) => validateEquipment(equipment);
const NOW = new Date(2026, 10, 28, 9, 0, 0).getTime();

// ---- a small DOM: enough for dom.js h() and icon(), the views, the sheets and figure.js's still pictures ------------

const camel = (s) => s.replace(/-([a-z])/g, (_, c) => c.toUpperCase());

function detach(n) {
  const p = n.parentNode;
  if (p) p.childNodes.splice(p.childNodes.indexOf(n), 1);
  n.parentNode = null;
}

class FakeText {
  constructor(doc, data) {
    this.nodeType = 3;
    this.ownerDocument = doc;
    this.data = String(data);
    this.parentNode = null;
  }

  get textContent() { return this.data; }

  set textContent(v) { this.data = String(v); }

  remove() { detach(this); }
}

/** One compound selector: tag, #id, .class, [attr] or [attr="value"] (anything else throws). */
function matchOne(el, compound) {
  const re = /([a-zA-Z][\w-]*)|#([\w-]+)|\.([\w-]+)|\[([\w-]+)(?:="([^"]*)")?\]/y;
  let at = 0;
  while (at < compound.length) {
    re.lastIndex = at;
    const m = re.exec(compound);
    if (!m) throw new Error(`the fake DOM does not read "${compound}"`);
    at = re.lastIndex;
    if (m[1] && el.localName.toLowerCase() !== m[1].toLowerCase()) return false;
    if (m[2] && el.id !== m[2]) return false;
    if (m[3] && !el.classList.contains(m[3])) return false;
    if (m[4] && (m[5] === undefined ? !el.hasAttribute(m[4]) : el.getAttribute(m[4]) !== m[5])) return false;
  }
  return true;
}

/** Compound selectors joined by descendant (space) and child (>) combinators, matched from the right. */
function matchChain(el, sel) {
  const tokens = sel.replace(/\s*>\s*/g, ' > ').split(/\s+/).filter(Boolean);
  const from = (node, i) => {
    if (!matchOne(node, tokens[i])) return false;
    if (i === 0) return true;
    if (tokens[i - 1] === '>') return node.parentNode?.nodeType === 1 && from(node.parentNode, i - 2);
    for (let p = node.parentNode; p?.nodeType === 1; p = p.parentNode) if (from(p, i - 1)) return true;
    return false;
  };
  return from(el, tokens.length - 1);
}

class FakeEl {
  constructor(doc, tag) {
    this.nodeType = 1;
    this.ownerDocument = doc;
    this.localName = tag;
    this.tagName = tag.toUpperCase();
    this.childNodes = [];
    this.parentNode = null;
    this.attrs = new Map();
    this.dataset = {};
    this.listeners = new Map();
    this.style = { setProperty() {}, removeProperty() {} };
    this.scrollLeft = 0;
    this.scrollTop = 0;
    this.value = '';
    this.html = '';
    const classes = () => (this.attrs.get('class') ?? '').split(/\s+/).filter(Boolean);
    const write = (list) => this.attrs.set('class', [...new Set(list)].join(' '));
    this.classList = {
      add: (...c) => write([...classes(), ...c]),
      remove: (...c) => write(classes().filter((x) => !c.includes(x))),
      contains: (c) => classes().includes(c),
      toggle: (c, on = !classes().includes(c)) => {
        if (on) write([...classes(), c]);
        else write(classes().filter((x) => x !== c));
        return on;
      },
    };
  }

  setAttribute(k, v) {
    if (k.startsWith('data-')) this.dataset[camel(k.slice(5))] = String(v);
    else this.attrs.set(k, String(v));
  }

  getAttribute(k) {
    if (k.startsWith('data-')) return this.dataset[camel(k.slice(5))] ?? null;
    return this.attrs.has(k) ? this.attrs.get(k) : null;
  }

  hasAttribute(k) { return this.getAttribute(k) !== null; }

  removeAttribute(k) {
    if (k.startsWith('data-')) delete this.dataset[camel(k.slice(5))];
    else this.attrs.delete(k);
  }

  get id() { return this.getAttribute('id') ?? ''; }

  get hidden() { return this.hasAttribute('hidden'); }

  set hidden(on) { if (on) this.setAttribute('hidden', ''); else this.removeAttribute('hidden'); }

  get disabled() { return this.hasAttribute('disabled'); }

  set disabled(on) { if (on) this.setAttribute('disabled', ''); else this.removeAttribute('disabled'); }

  appendChild(n) {
    detach(n);
    n.parentNode = this;
    this.childNodes.push(n);
    return n;
  }

  append(...nodes) {
    for (const n of nodes) this.appendChild(typeof n === 'string' ? new FakeText(this.ownerDocument, n) : n);
  }

  replaceChildren(...nodes) {
    for (const c of [...this.childNodes]) detach(c);
    this.append(...nodes);
  }

  after(n) {
    const p = this.parentNode;
    if (!p) return;
    detach(n);
    p.childNodes.splice(p.childNodes.indexOf(this) + 1, 0, n);
    n.parentNode = p;
  }

  remove() { detach(this); }

  get children() { return this.childNodes.filter((c) => c.nodeType === 1); }

  get firstChild() { return this.childNodes[0] ?? null; }

  get lastChild() { return this.childNodes.at(-1) ?? null; }

  get firstElementChild() { return this.children[0] ?? null; }

  get lastElementChild() { return this.children.at(-1) ?? null; }

  get childElementCount() { return this.children.length; }

  get parentElement() { return this.parentNode?.nodeType === 1 ? this.parentNode : null; }

  get isConnected() {
    let x = this;
    while (x.parentNode) x = x.parentNode;
    return x === this.ownerDocument.body;
  }

  contains(n) {
    for (let x = n; x; x = x.parentNode) if (x === this) return true;
    return false;
  }

  get textContent() { return this.childNodes.map((c) => c.textContent).join(''); }

  set textContent(v) { this.replaceChildren(...(String(v ?? '') ? [String(v)] : [])); }

  get innerHTML() { return this.html; }

  set innerHTML(markup) {
    this.html = String(markup);
    this.replaceChildren();
    if (this.localName === 'template') {   // figure.js stillFigure(): the picture's <svg> is the content
      const svg = new FakeEl(this.ownerDocument, 'svg');
      const cls = /<svg\b[^>]*\bclass="([^"]*)"/.exec(this.html)?.[1];
      if (cls) svg.setAttribute('class', cls);
      this.content = { firstElementChild: svg };
    }
  }

  matches(sel) { return sel.split(',').some((s) => matchChain(this, s.trim())); }

  closest(sel) {
    for (let x = this; x?.nodeType === 1; x = x.parentNode) if (x.matches(sel)) return x;
    return null;
  }

  querySelectorAll(sel) {
    const out = [];
    const walk = (n) => {
      for (const c of n.children) {
        if (c.matches(sel)) out.push(c);
        walk(c);
      }
    };
    walk(this);
    return out;
  }

  querySelector(sel) { return this.querySelectorAll(sel)[0] ?? null; }

  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }

  removeEventListener(type, fn) {
    const l = this.listeners.get(type);
    if (l?.includes(fn)) l.splice(l.indexOf(fn), 1);
  }

  /** The event at this element, then bubbling up through its ancestors. */
  dispatchEvent(ev) {
    for (let x = this; x && !ev.stopped; x = x.parentNode) {
      ev.currentTarget = x;
      for (const fn of [...(x.listeners?.get(ev.type) ?? [])]) fn.call(x, ev);
    }
    return !ev.defaultPrevented;
  }

  click() {
    if (this.disabled) return;
    this.dispatchEvent({ type: 'click', target: this, currentTarget: null, defaultPrevented: false, stopped: false,
      preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.stopped = true; } });
  }

  focus() { this.ownerDocument.activeElement = this; }

  blur() { if (this.ownerDocument.activeElement === this) this.ownerDocument.activeElement = this.ownerDocument.body; }

  scrollTo() {}

  scrollIntoView() {}

  getBoundingClientRect() { return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }; }
}

function fakeDocument() {
  const doc = { hidden: false, addEventListener() {}, removeEventListener() {} };
  doc.createElement = (tag) => new FakeEl(doc, tag);
  doc.createElementNS = (ns, tag) => new FakeEl(doc, tag);
  doc.createTextNode = (data) => new FakeText(doc, data);
  doc.body = new FakeEl(doc, 'body');
  doc.activeElement = doc.body;
  doc.querySelectorAll = (sel) => doc.body.querySelectorAll(sel);
  doc.querySelector = (sel) => doc.body.querySelector(sel);
  doc.defaultView = { matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) };
  return doc;
}

/** A fake localStorage. */
function memoryStorage(init = {}) {
  const data = new Map(Object.entries(init));
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => { data.set(k, String(v)); },
    removeItem: (k) => { data.delete(k); },
    data,
  };
}

/** Run `fn({ doc, storage })` with the fake document and localStorage (and CSS.escape) as globals. */
async function withDom(fn, { ui = {} } = {}) {
  const keep = ['document', 'localStorage', 'CSS'].map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]);
  const doc = fakeDocument();
  const storage = memoryStorage(Object.keys(ui).length ? { 'momentum.ui': JSON.stringify(ui) } : {});
  Object.defineProperty(globalThis, 'document', { value: doc, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'CSS', { value: { escape: (s) => String(s) }, configurable: true, writable: true });
  try {
    return await fn({ doc, storage });
  } finally {
    workoutsView.unmount();
    createView.unmount();
    for (const [k, d] of keep) {
      if (d) Object.defineProperty(globalThis, k, d);
      else delete globalThis[k];
    }
  }
}

/** An app context for the views: the real dom.js builder, a library, sheets recorded (newest last). */
function appCtx({ library = null, settings = DEFAULT_SETTINGS, records = [] } = {}) {
  const lib = validateLibrary(library);
  const sheets = [];
  const went = [];
  const ctx = {
    dom: { h: dom.h, icon: dom.icon },
    settings,
    library: { get: () => lib },
    db: { rides: { list: async () => records } },
    router: { go: (hash) => went.push(hash), back() {} },
    ui: {
      toast: () => () => {},
      explain: () => () => {},
      sheet: (content, opts = {}) => {
        const s = { content, opts, closed: null };
        sheets.push(s);
        return (reason = 'close') => {
          if (s.closed) return;
          s.closed = reason;
          opts.onClose?.(reason);
        };
      },
    },
  };
  return { ctx, sheets, went };
}

/** Mount the Workouts tab at `query` into the document's body (3.5: `view` = createView for the Create tab). */
function mountTab(doc, ctx, query = {}, view = workoutsView) {
  const root = doc.createElement('main');
  doc.body.append(root);
  view.mount(root, ctx, { query });
  return root;
}

const fk = (root, key) => root.querySelector(`[data-fk="${key}"]`);
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

// ---- W1: Kettlebell 15 needs only a kettlebell ---------------------------------------------------------------------

test('W1: Kettlebell 15 "needs kettlebell" without a kettlebell or dumbbells (was "dumbbells, kettlebell")', () => {
  const kb = strengthWorkoutById('st-kettlebell');
  const tag = (w, equipment) => text(M.strengthRow(w, { equipment: kit(equipment) }).needs ?? '');
  const page = (w, equipment) => text(M.workoutPage(w, { equipment: kit(equipment) }).needs ?? '');
  const kits = [{ kinds: ['none'] }, { kinds: ['band'] }, { kinds: ['band', 'miniband'] }, { props: ['mat'] }];
  for (const equipment of kits) {
    assert.equal(tag(kb, equipment), 'needs kettlebell', JSON.stringify(equipment));
    assert.equal(page(kb, equipment), 'Needs kettlebell: not in My equipment yet. You can still start it.');
  }
  assert.deepEqual(M.workoutEquipment(kb).kinds, ['kettlebell'], 'its words say the same: "kettlebell"');
  assert.equal(tag(kb, { kinds: ['kettlebell'] }), '', 'a kettlebell does both');
  assert.equal(tag(kb, { kinds: ['dumbbell'] }), 'needs kettlebell', 'dumbbells do the squats, not the swings');
  // the other workouts read as before (a scratch run over every kit changed only Kettlebell 15)
  assert.equal(tag(strengthWorkoutById('st-dumbbell'), { kinds: ['none'] }), 'needs dumbbells, chair');
  assert.equal(tag(strengthWorkoutById('st-band-lower'), { kinds: ['none'] }), 'needs band, mini-band');
  const goblet = { id: 'sw-g', name: 'Goblets', blocks: [{ kind: 'main', format: 'sets', items: [{ ex: 'goblet-squat',
    mode: 'reps', reps: 10, sets: 3, restSec: 60 }] }] };
  assert.equal(tag(goblet, { kinds: ['none'] }), 'needs dumbbells', 'goblet squats alone: their first kind');
  assert.equal(tag(goblet, { kinds: ['kettlebell'] }), '');
});

// ---- W3 / R6: an intervals block says its rest between rounds ------------------------------------------------------

test('W3: an intervals block\'s overline says its rest between rounds (Kettlebell 15: 0:40, a Tabata: 0:10)', () => {
  const kb = M.workoutPage(strengthWorkoutById('st-kettlebell'));
  assert.equal(text(kb.blocks[0].line), 'Intervals · 10 rounds · rest 0:40 between rounds');
  assert.equal(text(kb.blocks[0].items[0].dose), '0:20 · 12 kg', 'no row says it');
  assert.equal(kb.blocks[0].rest, null);
  const tabata = (rounds, roundRestSec) => M.workoutPage({ id: 'sw-t', name: 'Tabata', blocks: [{ kind: 'main',
    format: 'intervals', rounds, roundRestSec, items: [{ ex: 'mountain-climber', mode: 'time', sec: 20,
      restSec: roundRestSec }] }] }).blocks[0].line;
  assert.equal(text(tabata(8, 10)), 'Intervals · 8 rounds · rest 0:10 between rounds');
  assert.equal(text(tabata(1, 10)), 'Intervals · 1 round', 'one round: no rest between rounds');
  assert.equal(text(tabata(8, 0)), 'Intervals · 8 rounds', 'back to back');
  // a circuit's overline says its rest the same way
  assert.equal(text(M.workoutPage(strengthWorkoutById('st-full-body')).blocks[0].line),
    'Circuit · 3 rounds · rest 1:00 between rounds');
});

// ---- W6: the goblet squat names both kinds -------------------------------------------------------------------------

test('W6: the goblet squat\'s tile says "Dumbbells or kettlebell", its sheet tags both; the others as before', () => {
  const nameOf = (x) => t(`ex.${x.id}.name`);
  const tiles = M.exerciseTiles(CATALOGUE, { nameOf });
  assert.equal(text(tiles.find((x) => x.id === 'goblet-squat').meta), 'Dumbbells or kettlebell · 3 × 10');
  assert.equal(text(M.exerciseTiles(CATALOGUE, { nameOf, equip: ['kettlebell'], areas: ['legs'] })
    .find((x) => x.id === 'goblet-squat').meta), 'Dumbbells or kettlebell · 3 × 10', 'under the Kettlebell chip too');
  assert.deepEqual(M.exerciseTags(exerciseById('goblet-squat')).map((k) => t(k)),
    ['Dumbbells', 'Kettlebell', 'Legs', 'Glutes']);
  for (const x of CATALOGUE.filter((e) => !e.equipAlt.length)) {
    const tile = tiles.find((y) => y.id === x.id);
    assert.equal(text(tile.meta).split(' · ')[0], t(`equip.${x.equip}`), x.id);
    assert.equal(M.exerciseTags(x)[0], `equip.${x.equip}`, x.id);
    const kinds = /^equip\.(none|band|miniband|dumbbell|kettlebell)$/;
    assert.ok(!M.exerciseTags(x).slice(1).some((k) => kinds.test(k)), x.id);
  }
});

// ---- W8: "Only what I have" switched on before an answer -----------------------------------------------------------

test('W8: "Only what I have" turned on before My equipment says anything counts body weight only', async () => {
  assert.deepEqual(M.fitsBasis(null), { kinds: ['none'], props: [] });
  assert.deepEqual(M.fitsBasis({ kinds: [], props: [] }), { kinds: ['none'], props: [] });
  const eq = kit({ kinds: ['band'] });
  assert.equal(M.fitsBasis(eq), eq, 'an answer is the answer');
  assert.equal(M.exerciseFits(exerciseById('banded-row'), M.fitsBasis(null)), false);
  assert.equal(M.exerciseFits(exerciseById('push-up'), M.fitsBasis(null)), true);
  // the Library and the catalogue with the switch on and nothing answered
  const bodyOnly = STRENGTH_LIBRARY.filter((w) => !M.workoutEquipment(w).kinds.length).map((w) => w.id);
  assert.ok(bodyOnly.length > 2 && bodyOnly.length < STRENGTH_LIBRARY.length);
  await withDom(async ({ doc }) => {
    const { ctx } = appCtx();
    const lib = mountTab(doc, ctx, { section: 'library' });
    assert.deepEqual(lib.querySelectorAll('.wt-row').map((r) => r.dataset.id), STRENGTH_LIBRARY.map((w) => w.id),
      'switch off (the default before an answer): every workout');
    fk(lib, 'only-mine').click();
    assert.equal(readUiMemory().onlyMine, true);
    assert.deepEqual(lib.querySelectorAll('.wt-row').map((r) => r.dataset.id), bodyOnly, 'on: body weight only');
    assert.equal(lib.querySelectorAll('.wt-row__needs').length, 0, 'no "needs …" tags before an answer');
    workoutsView.unmount();
    const cat = mountTab(doc, ctx, { section: 'exercises' });
    const tiles = cat.querySelectorAll('.exc-tile').map((x) => x.dataset.ex).sort();
    assert.deepEqual(tiles, CATALOGUE.filter((x) => x.equip === 'none').map((x) => x.id).sort());
  }, { ui: {} });
});

// ---- UPG-1: a visit of the Workouts tab no longer closes Ride home's what's new ------------------------------------

test('UPG-1: an update that lands on the Workouts tab still shows 2.1\'s what\'s new on Ride home', async () => {
  await withDom(async ({ doc, storage }) => {
    const { ctx } = appCtx({ library: { equipment: { kinds: ['band'] } } });
    ctx.activity = () => null;
    mountTab(doc, ctx);
    mountTab(doc, ctx, { section: 'library' });
    assert.equal(readUiMemory(storage).whatsNew, undefined, 'the visits wrote nothing');
    assert.equal(whatsNewDue({ ui: readUiMemory(storage), release: WHATS_NEW_RELEASE }), true);
    const slot = doc.createElement('div');
    doc.body.append(slot);
    mountWhatsNew(slot, ctx);
    const card = slot.firstElementChild;
    assert.ok(card?.classList.contains('whatsnew'), 'the card shows');
    fk(card, 'whatsnew-close').click();
    assert.ok(readUiMemory(storage).whatsNew[WHATS_NEW_RELEASE] > 0, 'its ✕ remembers it');
  });
  assert.doesNotMatch(read('js/ui/views/workouts.js'), /markWhatsNewSeen/);
});

// ---- W5: a chip's tap keeps its row where it was scrolled ----------------------------------------------------------

test('W5: a Library chip, or Only what I have, leaves the chip row where it was scrolled', async () => {
  await withDom(async ({ doc }) => {
    const { ctx } = appCtx({ library: { equipment: { kinds: ['kettlebell'] } } });
    const root = mountTab(doc, ctx, { section: 'library' });
    const before = root.querySelector('.wt-chips');
    assert.ok(fk(root, 'chip-kettlebell'), 'the Kettlebell chip is at the end of the row');
    before.scrollLeft = 185;
    fk(root, 'chip-kettlebell').click();
    const after = root.querySelector('.wt-chips');
    assert.notEqual(after, before, 'the row was drawn anew');
    assert.equal(after.scrollLeft, 185);
    assert.equal(fk(root, 'chip-kettlebell').getAttribute('aria-pressed'), 'true');
    assert.equal(doc.activeElement, fk(root, 'chip-kettlebell'), 'the focus stays on the chip');
    assert.deepEqual(root.querySelectorAll('.wt-row').map((r) => r.dataset.id), ['st-kettlebell']);
    fk(root, 'only-mine').click();
    assert.equal(root.querySelector('.wt-chips').scrollLeft, 185, 'Only what I have keeps it too');
    workoutsView.unmount();
    // the catalogue's three chip rows (2.12: Kind, then equipment and areas), when Only what I have draws it again
    const cat = mountTab(doc, ctx, { section: 'exercises' });
    const rows = cat.querySelectorAll('.exc-chips');
    assert.equal(rows.length, 3);
    rows[0].scrollLeft = 30;
    rows[1].scrollLeft = 60;
    rows[2].scrollLeft = 240;
    fk(cat, 'only-mine').click();
    assert.deepEqual(cat.querySelectorAll('.exc-chips').map((r) => r.scrollLeft), [30, 60, 240]);
  });
});

// ---- W7 / E11: no empty HOW TO ------------------------------------------------------------------------------------

test('W7: your own exercise without tips has no HOW TO; with tips, or a catalogue exercise, it has', async () => {
  const own = (id, tips) => ({ id, name: `Broom ${id}`, equip: 'none', props: ['towel'], area: ['shoulders'],
    mode: 'reps', dose: { sets: 3, reps: 10, restSec: 60 }, fig: 'band-overhead-press', tips });
  await withDom(async () => {
    const exercises = [own('cx-a', ['', '', '']), own('cx-b', ['Arms long.', '', ''])];
    const { ctx, sheets } = appCtx({ library: { exercises },
      settings: { ...DEFAULT_SETTINGS, display: { ...DEFAULT_SETTINGS.display, figures: 'still' } } });
    const howTo = (id) => {
      const close = openExerciseSheet(ctx, id, { context: 'catalogue' });
      const body = sheets.at(-1).content;
      const section = body.querySelectorAll('.exs-section').find((s) => s.textContent.startsWith(t('exc.howTo')));
      const tips = body.querySelector('.exs-tips').children.map((li) => li.textContent);
      const out = { hidden: section.hidden, tips };
      close();
      return out;
    };
    assert.deepEqual(howTo('cx-a'), { hidden: true, tips: [] }, 'no tips: no empty HOW TO heading');
    assert.deepEqual(howTo('cx-b'), { hidden: false, tips: ['Arms long.'] });
    assert.deepEqual(howTo('push-up'), { hidden: false, tips: [1, 2, 3].map((n) => t(`ex.push-up.cue.${n}`)) });
  });
});

// ---- W9: a moving exercise's longest timed set is its "Longest set" ------------------------------------------------

test('W9: a moving exercise\'s longest timed set is its "Longest set", a hold\'s its "Longest hold"', async () => {
  assert.equal(isHold(exerciseById('plank')), true);
  assert.equal(isHold(exerciseById('wall-sit')), true);
  assert.equal(isHold(exerciseById('cat-cow-stretch')), false);
  assert.equal(isHold(exerciseById('jumping-jack')), false);
  assert.equal(isHold({ id: 'cx-h', fig: 'plank' }), true, 'your own exercise that looks like a plank');
  assert.equal(isHold({ id: 'x', fig: null, tempo: { down: 0, up: 0, hold: 3 } }), true, 'no figure: the tempo says');
  for (const x of CATALOGUE) {
    assert.equal(isHold(x), x.tempo.down === 0 && x.tempo.up === 0, `${x.id}: figure and tempo agree`);
  }
  const record = (ex, sec) => ({ id: `s-${ex}`, kind: 'strength', schema: 3, startedAt: NOW - 3600_000, source: 'timer',
    strength: { v: 1, workout: { id: 'st-warmup' }, sets: [{ ex, block: 0, status: 'done', away: false, mode: 'time',
      sec, target: { sec } }] }, summary: {} });
  await withDom(async () => {
    const labels = async (id, sec) => {
      const { ctx, sheets } = appCtx({ records: [record(id, sec)],
        settings: { ...DEFAULT_SETTINGS, display: { ...DEFAULT_SETTINGS.display, figures: 'still' } } });
      const close = openExerciseSheet(ctx, id, { context: 'workout' });
      await settle();
      const out = sheets.at(-1).content.querySelectorAll('.exs-rec__label').map((el) => el.textContent);
      close();
      return out;
    };
    assert.deepEqual(await labels('cat-cow-stretch', 45), ['Longest set', 'Last time']);
    assert.deepEqual(await labels('jumping-jack', 30), ['Longest set', 'Last time']);
    assert.deepEqual(await labels('plank', 40), ['Longest hold', 'Last time']);
  });
});

// ---- E9: [+] New › Bike workout ------------------------------------------------------------------------------------

test('E9: [+] New › Bike workout opens the bike editor on a new workout, titled My bike workouts', async () => {
  await withDom(async ({ doc }) => {
    const { ctx, sheets } = appCtx();
    const root = mountTab(doc, ctx, {}, createView);
    fk(root, 'new').click();
    assert.equal(sheets.at(-1).opts.title, t('train.create'), '3.0: [+] is Create; 3.5: on the Create tab');
    sheets.at(-1).content.querySelector('[data-fk="new-bike"]').click();
    const bike = sheets.at(-1);
    assert.equal(bike.opts.title, 'My bike workouts');
    assert.equal(bike.opts.title, t('wt.mine.bike'), 'as the button that opens it');
    const [listView, libView, edView] = bike.content;
    assert.deepEqual([listView.hidden, libView.hidden, edView.hidden], [true, true, false], 'the editor, at once');
    assert.equal(edView.querySelector('.wo-head__title').textContent, t('wo.my.new'));
    assert.equal(edView.querySelector('input').value, '', 'a new workout: no name yet');
    assert.equal(bike.opts.initialFocus, edView.querySelector('input'), 'ready for its name');
    const [listFoot, edFoot] = bike.opts.actions;
    assert.deepEqual([listFoot.hidden, edFoot.hidden], [true, false], 'Save in the footer');
    // its Back leads to the list of your bike workouts
    edView.querySelector('.wo-head .btn--text').click();
    await settle();
    assert.deepEqual([listView.hidden, edView.hidden], [false, true]);
    workoutsView.unmount();
    // My bike workouts (under My workouts) opens the same sheet on its list
    const again = mountTab(doc, ctx, { section: 'mine' });
    fk(again, 'mybike').click();
    assert.equal(sheets.at(-1).opts.title, t('wt.mine.bike'));
    assert.deepEqual(sheets.at(-1).content.map((v) => v.hidden), [false, true, true]);
  });
  // the list's own New workout and a full list keep their ways (no new draft past the cap)
  await withDom(async () => {
    const full = Array.from({ length: 30 }, (_, i) => ({ id: `my-${i}`, name: `Ride ${i}`, source: 'custom',
      steps: [{ kind: 'work', sec: 300, level: 8, offset: null, cadence: null }] }));
    const { ctx, sheets } = appCtx({ settings: { ...DEFAULT_SETTINGS, training: { ...DEFAULT_SETTINGS.training,
      custom: full } } });
    const close = openMyWorkouts(ctx, { startNew: true });
    assert.deepEqual(sheets.at(-1).content.map((v) => v.hidden), [false, true, true], 'full: the list, which says so');
    close();
  });
});

// ---- W4, E10: styles ------------------------------------------------------------------------------------------------

test('W4 and E10: the "needs …" tag wraps inside its row; the workout page\'s note keeps its line breaks', () => {
  const css = read('css/workouts.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const rule = (sel) => {
    const at = css.indexOf(`\n${sel} {`);
    return at < 0 ? '' : css.slice(at, css.indexOf('}', at));
  };
  const needs = rule('.wt-row__tags > .wt-row__needs');
  assert.match(needs, /white-space: normal;/, 'a .tag is nowrap (css/app.css): the needs tag may wrap');
  assert.match(needs, /max-width: 100%;/, 'within the row\'s text column');
  assert.match(needs, /overflow-wrap: anywhere;/, 'a long word in any language breaks too');
  assert.match(rule('.wp-note'), /white-space: pre-line;/);
  assert.match(css, /\.wp-note\.is-clamped \{[^}]*-webkit-line-clamp: 3;/, 'still three lines, then More');
});

// ---- 3.5 (ARCHITECTURE §10 D51, UX §7.64): Train holds what you start, Create what you make -------------------------

/** A context with one session of yours and the combo player (3.5's chips start it). */
function sessionCtx() {
  const combo = newCombo({ now: NOW, name: 'Mine', parts: [{ type: 'strength', id: 'st-core-10' }], taken: [], names: [] });
  const made = appCtx({ library: { combos: [combo] } });
  const started = [];
  made.ctx.combo = { start: (c) => { started.push(c.id); return true; }, active: false };
  made.ctx.activity = () => null;
  return { ...made, combo, started };
}

test('3.5 Train: its title (4.0), no + nor ⋯, a Start tile a kind, your sessions as ▶ chips; nothing to make', async () => {
  await withDom(async ({ doc }) => {
    const { ctx, combo, started, went } = sessionCtx();
    const root = mountTab(doc, ctx);
    await settle();
    assert.equal(fk(root, 'new'), null, 'no + on Train');
    assert.equal(fk(root, 'menu'), null, 'no ⋯ on Train');
    assert.equal(root.querySelector('h1').textContent, 'Train', 'its title; the date is on Today (4.0)');
    assert.ok(fk(root, 'settings'), 'Settings, as on every tab (4.0)');
    for (const k of ['machines', 'outdoor', 'strength', 'stretch', 'yoga', 'pilates']) assert.ok(fk(root, `kind-${k}`), k);
    assert.equal(fk(root, 'kind-bike'), null, '4.0.1: the bike is one of the Machines');
    for (const make of ['new-plan', 'fch-new', 'new-combo', 'ready-sessions', 'exercises']) {
      assert.equal(fk(root, make), null, `${make} is Create's`);
    }
    fk(root, 'kind-yoga').click();
    assert.equal(went.at(-1), '#/workouts?section=yoga', 'a kind\'s page, to start from');
    fk(root, `play-combo-${combo.id}`).click();
    assert.deepEqual(started, [combo.id], 'a session\'s chip starts it');
  });
});

test('4.0.1 (D63) one Machines tile: it opens the machine shown last; the row switches and takes the page\'s place', async () => {
  await withDom(async ({ doc, storage }) => {
    const { ctx } = appCtx();
    const went = [];
    ctx.router.go = (hash, opts) => went.push([hash, opts?.replace === true]);
    const tile = (settings) => {
      const root = mountTab(doc, { ...ctx, settings: mergeSettings(settings) });
      const el = fk(root, 'kind-machines');
      const out = el && [el.textContent, el.querySelector('use').getAttribute('href')];
      el?.click();
      workoutsView.unmount();
      return out && [...out, went.pop()[0]];
    };
    assert.deepEqual(tile({}), ['Machines', '#i-bike', '#/ride'], 'the bike at first');
    // the row on the bike's page: four machines, the bike marked; a tap goes to the other page in the same history entry
    const row = machineTabs({ ...ctx, settings: mergeSettings({}) }, 'bike');
    assert.deepEqual(row.children.map((a) => a.textContent), ['Bike', 'Treadmill', 'Rower', 'Cross-trainer']);
    const marked = () => row.children.filter((a) => a.getAttribute('aria-current') === 'page').map((a) => a.dataset.machine);
    assert.deepEqual(marked(), ['bike']);
    fk(row, 'mach-bike').click();
    assert.deepEqual(went, [], 'the one shown: nothing to open');
    fk(row, 'mach-rower').click();
    assert.deepEqual(went.pop(), ['#/machine', true]);
    assert.deepEqual([storage.getItem('momentum.machine'), storage.getItem('momentum.machineType')], ['rower', 'rower']);
    assert.deepEqual(tile({}), ['Machines', '#i-rower', '#/machine'], 'the tile opens it next time');
    // on the machines' page the page shows another type itself, and hands the bike over
    const own = [];
    const row2 = machineTabs({ ...ctx, settings: mergeSettings({}) }, 'rower', (m) => { own.push(m); return m !== 'bike'; });
    fk(row2, 'mach-treadmill').click();
    assert.equal(fk(row2, 'mach-treadmill').getAttribute('aria-current'), 'page');
    assert.equal(fk(row2, 'mach-rower').getAttribute('aria-current'), null);
    assert.deepEqual(went, []);
    fk(row2, 'mach-bike').click();
    assert.deepEqual([own, went.pop()], [['treadmill', 'bike'], ['#/ride', true]]);
    // without an exercise bike: the three others; the bike alone (Machines off in 3.13–4.0): its name, and no row
    storage.setItem('momentum.machine', 'bike');
    assert.deepEqual(tile({ activities: { bike: false } }), ['Machines', '#i-treadmill', '#/machine']);
    assert.equal(machineTabs({ ...ctx, settings: mergeSettings({ activities: { bike: false } }) }, 'rower').children.length, 3);
    assert.deepEqual(tile({ activities: { machines: false } }), ['Bike', '#i-bike', '#/ride']);
    assert.equal(machineTabs({ ...ctx, settings: mergeSettings({ activities: { machines: false } }) }, 'bike'), null);
    assert.equal(tile({ activities: { bike: false, machines: false } }), null, 'both off: no tile');
  });
});

test('3.5 Create: + New and ⋯, plans and challenges, sessions to their page, the kinds and the exercises', async () => {
  await withDom(async ({ doc }) => {
    const { ctx, combo, went, sheets, started } = sessionCtx();
    const root = mountTab(doc, ctx, {}, createView);
    await settle();
    for (const key of ['new', 'menu', 'new-plan', 'fch-new', 'plans', 'new-combo', 'ready-sessions', 'own-exercises', 'exercises']) {
      assert.ok(fk(root, key), key);
    }
    fk(root, `open-combo-${combo.id}`).click();
    assert.equal(went.at(-1), `#/combo/${combo.id}`, 'a session\'s row opens its page');
    assert.deepEqual(started, [], 'Create starts nothing');
    fk(root, 'make-strength').click();
    assert.equal(went.at(-1), '#/create?section=strength');
    fk(root, 'make-outdoor').click();
    assert.equal(went.at(-1), '#/create?section=outdoor');
    fk(root, 'new').click();
    const rows = sheets.at(-1).content.querySelectorAll('[data-fk]').map((n) => n.dataset.fk);
    assert.deepEqual(rows, ['new-plan', 'new-challenge', 'new-combo', 'new-strength', 'new-bike', 'new-outdoor', 'new-exercise'],
      '+ New: an outdoor workout too');
  });
});

test('3.5 a kind\'s page follows its tab: ▶ only on Train; the editor, New workout and models to copy on Create', async () => {
  await withDom(async ({ doc }) => {
    const { ctx, went } = appCtx();
    const train = mountTab(doc, ctx, { section: 'strength' });
    assert.ok(fk(train, 'new-workout'), '4.17.0: one quiet row at the end');
    assert.equal(fk(train, 'new-kind'), null);
    assert.ok(fk(train, 'play-strength-st-core-10'), 'a ready-made one with its ▶');
    workoutsView.unmount();
    const make = mountTab(doc, ctx, { section: 'strength' }, createView);
    assert.ok(fk(make, 'new-workout'));
    assert.ok(fk(make, 'new-kind'));
    assert.equal(fk(make, 'play-strength-st-core-10'), null, 'no ▶ on Create');
    fk(make, 'copy-strength-st-core-10').click();
    assert.equal(went.at(-1), '#/edit/new?kind=strength&from=st-core-10', '+ copies it into the editor');
    fk(make, 'open-strength-st-core-10').click();
    assert.equal(went.at(-1), '#/workout/st-core-10?from=create', 'its page, Create still current');
    fk(make, 'kind-yoga').click();
    assert.equal(went.at(-1), '#/create?section=yoga', 'the chips stay in Create');
    createView.unmount();
    const outdoor = mountTab(doc, ctx, { section: 'outdoor' }, createView);
    assert.ok(fk(outdoor, 'new-outdoor-workout'));
    for (const w of READY_OUTDOOR) assert.ok(fk(outdoor, `copy-outdoor-${w.id}`), w.id);
  });
});

test('3.5: a workout\'s page no longer says "false" above Start', async () => {
  await withDom(async ({ doc }) => {
    const { ctx } = appCtx();
    const root = doc.createElement('main');
    doc.body.append(root);
    const raf = Object.getOwnPropertyDescriptor(globalThis, 'requestAnimationFrame');
    globalThis.requestAnimationFrame = (cb) => setTimeout(cb, 0);
    try {
      workoutView.mount(root, ctx, { id: 'st-core-10', query: {} });
      await settle();
      const foot = root.querySelector('.wp-foot');
      assert.ok(foot && fk(foot, 'start'), 'its Start');
      assert.equal(foot.textContent.includes('false'), false);
    } finally {
      workoutView.unmount();
      if (raf) Object.defineProperty(globalThis, 'requestAnimationFrame', raf);
      else delete globalThis.requestAnimationFrame;
    }
  });
});

test('3.5 Today: a day with something planned shows its name and one big Start, which starts it', async () => {
  await withDom(async ({ doc }) => {
    const code = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'][new Date().getDay()];
    const plan = { id: 'mp-a', name: 'Mine', paused: false, createdAt: 1, updatedAt: 1, entries: [{ id: 'e1',
      what: { type: 'strength', id: 'st-core-10' }, rule: { start: '2026-01-05', freq: 'week', every: 1, days: [code],
        monthBy: 'date', end: 'never', until: null, count: null } }] };
    const { ctx } = appCtx({ library: { plans: [plan] } });
    const started = [];
    ctx.activity = () => null;
    ctx.train = { start: ({ workout }) => { started.push(workout.id); return true; } };
    const root = mountTab(doc, ctx);
    await settle();
    await settle();
    const go = fk(root, 'upnext-start-workouts');
    assert.ok(go, 'one big Start');
    assert.ok(go.classList.contains('btn--primary'), 'the page\'s primary');
    assert.equal(go.textContent, t('upnext.start'));
    assert.equal(root.querySelector('.tr-today__when').textContent, t('day.today'));
    assert.equal(root.querySelector('.tr-today__name').textContent, 'Core 10', 'its name, no "Today:" sentence');
    go.click();
    assert.deepEqual(started, ['st-core-10']);
  });
});


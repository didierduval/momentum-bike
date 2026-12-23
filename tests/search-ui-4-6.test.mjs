// The search as the rider meets it (4.6, ARCHITECTURE §10 D69, UX §7.78): the magnifier on every page and where there is
// none, "/" and Ctrl+K, the sheet (what stands there before a letter, the groups, "Show all", the ways back, the arrow keys,
// the last opened results), and the exercise field of Train, Create, the kinds' pages, the catalogue and the picker.
// Run: node --test tests/search-ui-4-6.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

import * as app from '../js/app.js';
import { CATALOGUE, styleOf } from '../js/core/exercises.js';
import { validateLibrary } from '../js/core/library.js';
import { DEFAULT_SETTINGS } from '../js/core/settings.js';
import * as dom from '../js/ui/dom.js';
import { findField } from '../js/ui/find-field.js';
import { isFindKey } from '../js/ui/find-key.js';
import { findIn, searchIndex } from '../js/ui/search-index.js';
import { LAST_KEPT, SHOWN, freshHash, openFound, openSearch, shownOf, withLast } from '../js/ui/search.js';
import { openPicker } from '../js/ui/strength-editor.js';
import { t } from '../js/ui/strings.js';
import createView from '../js/ui/views/create.js';
import workoutsView from '../js/ui/views/workouts.js';
import { fakeDocument, fakeEvents, fakeStorage, tick, typeInto } from './fakes/fake-dom.mjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

/** Run with a fake page, storage and pointer (touch: a phone); fn gets { ctx, sheets, went, storage, searched }. */
async function onPage(fn, { touch = false, records = [], library = null, route = { route: 'today', id: null, query: {} }, ui = {}, settings = {} } = {}) {
  const names = ['document', 'localStorage', 'CSS', 'matchMedia', 'requestAnimationFrame', 'cancelAnimationFrame'];
  const keep = names.map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]);
  const storage = fakeStorage({ 'momentum.ui': JSON.stringify(ui) });
  const set = (k, value) => Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });
  set('document', fakeDocument());
  set('localStorage', storage);
  set('CSS', { escape: String });
  set('requestAnimationFrame', () => 0);   // the figures stand still
  set('cancelAnimationFrame', () => {});
  set('matchMedia', (q) => ({ matches: touch && q === '(pointer: coarse)', addEventListener() {}, removeEventListener() {} }));
  const sheets = [];
  const went = [];
  const searched = [];
  const lib = library ? validateLibrary(library) : null;
  const ctx = {
    dom: { h: dom.h, icon: dom.icon }, settings: { ...structuredClone(DEFAULT_SETTINGS), ...settings }, library: { get: () => lib },
    db: { rides: { list: async () => records } }, events: fakeEvents(),
    router: { current: route, go: (hash, opts) => went.push([hash, opts ?? null, sheets.filter((s) => !s.closed).length]), back() {} },
    ui: { toast() {}, explain() {}, search: (o) => searched.push(o ?? null),
      sheet: (content, opts = {}) => {
        const s = { content, opts, closed: null, el: document.createElement('div') };
        s.el.append(...[content].flat().filter(Boolean));
        document.body.append(s.el);
        sheets.push(s);
        return (reason = 'close') => {
          if (s.closed) return;
          s.closed = reason;
          s.el.remove();
          opts.onClose?.(reason);
        };
      } },
  };
  try {
    return await fn({ ctx, sheets, went, storage, searched });
  } finally {
    workoutsView.unmount();
    createView.unmount();
    for (const [k, d] of keep) if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k];
  }
}
const fk = (root, key) => root.querySelector(`[data-fk="${key}"]`);
const namesIn = (root) => root.querySelectorAll('.find-row .list-row__title').map((el) => el.textContent);

// ---- the pure rules ------------------------------------------------------------------------------------------------------

test('"/" outside a field, Ctrl+K and ⌘K anywhere; no other key, and not while a text is composed', () => {
  const field = { closest: (sel) => (sel.includes('input') ? {} : null) };
  const page = { closest: () => null };
  const key = (k, o = {}) => isFindKey({ key: k, target: page, ...o });
  assert.ok(key('/') && key('k', { ctrlKey: true }) && key('K', { ctrlKey: true }) && key('k', { metaKey: true }));
  assert.ok(key('/', { shiftKey: true }), 'a German and a French keyboard have it on Shift');
  assert.ok(key('k', { ctrlKey: true, target: field }));
  for (const [k, o] of [['/', { target: field }], ['k', {}], ['k', { ctrlKey: true, shiftKey: true }], ['k', { ctrlKey: true, metaKey: true }],
    ['k', { ctrlKey: true, altKey: true }], ['/', { ctrlKey: true }], ['/', { repeat: true }], ['/', { isComposing: true }],
    ['/', { defaultPrevented: true }], ['Enter', {}]]) assert.equal(key(k, o), false, JSON.stringify([k, o]));
  assert.equal(isFindKey(null), false);
});

test('shownOf: five of the first group, three of the others; one more than that is simply shown', () => {
  assert.deepEqual(SHOWN, { first: 5, other: 3 });
  const n = (k) => Array.from({ length: k }, (_, i) => i);
  assert.deepEqual(shownOf(n(9), 5), { items: n(5), more: 4 });
  assert.deepEqual(shownOf(n(6), 5), { items: n(6), more: 0 });
  assert.deepEqual(shownOf(n(9), 5, true), { items: n(9), more: 0 });
});

test('withLast: the newest first, each once, five at most, whatever was stored', () => {
  assert.equal(LAST_KEPT, 5);
  assert.deepEqual(withLast(['a', 'b', 'c'], 'b'), ['b', 'a', 'c']);
  assert.deepEqual(withLast(['a', 'b', 'c', 'd', 'e'], 'f'), ['f', 'a', 'b', 'c', 'd']);
  for (const bad of [null, 'x', { a: 1 }]) assert.deepEqual(withLast(bad, 'a'), ['a']);
  assert.deepEqual(withLast([1, null, 'b'], 'a'), ['a', 'b']);
});

test('freshHash: the sheet or the setting of the page one is on opens again; anything else is an address as any', () => {
  const at = (route, query = {}, id = null) => ({ route, id, query });
  assert.deepEqual(freshHash('#/water?open=settings', at('water')), { hash: '#/water?open=settings', again: false });
  assert.deepEqual(freshHash('#/water?open=settings', at('water', { open: 'settings' })), { hash: '#/water?open=settings&again=1', again: true });
  assert.deepEqual(freshHash('#/water?open=settings', at('water', { open: 'settings', again: '1' })), { hash: '#/water?open=settings&again=2', again: true });
  assert.deepEqual(freshHash('#/water?open=settings', at('water', { open: 'reminders' })).again, false);
  const row = '#/settings?section=general&row=units';
  assert.deepEqual(freshHash(row, at('settings', { section: 'general', row: 'units' })), { hash: `${row}&again=1`, again: true });
  assert.equal(freshHash(row, at('settings', { section: 'general' })).again, false);
  for (const same of ['#/food', '#/stats?only=records']) assert.equal(freshHash(same, at('food')).hash, same);
  assert.equal(freshHash('#/workout/abc', at('workout', {}, 'abc')).again, false);
  assert.equal(freshHash(row, null).again, false);
  // the app's own parser reads both the same way
  assert.deepEqual(app.parseRoute(`${row}&again=1`).query, { section: 'general', row: 'units', again: '1' });
});

// ---- the field -----------------------------------------------------------------------------------------------------------

test('the field: says what it is for, ✕ only with something in it, empties it and keeps the keyboard', () => onPage(() => {
  const typed = [];
  const { el, input, set } = findField({ label: 'Search exercises', fk: 'x', onInput: (v) => typed.push(v) });
  document.body.append(el);
  assert.deepEqual([input.getAttribute('type'), input.getAttribute('aria-label'), input.getAttribute('enterkeyhint')], ['search', 'Search exercises', 'search']);
  assert.equal(input.getAttribute('autocomplete'), 'off', 'nothing typed is kept by the browser either');
  const wipe = fk(el, 'x-clear');
  assert.equal(wipe.hidden, true);
  assert.equal(wipe.getAttribute('aria-label'), t('find.empty'));
  typeInto(input, 'squat');
  assert.equal(wipe.hidden, false);
  wipe.click();
  assert.deepEqual([input.value, wipe.hidden, document.activeElement === input], ['', true, true]);
  set('row');
  assert.deepEqual(typed, ['squat', '', 'row']);
}));

test('Enter opens the first result with a keyboard; on a phone it closes the keyboard, so that the results have the room', async () => {
  for (const touch of [false, true]) {
    await onPage(() => {
      let entered = 0;
      const { el, input } = findField({ label: 'x', fk: 'x', onInput() {}, onEnter: () => { entered += 1; } });
      document.body.append(el);
      input.focus();
      const e = input.fire('keydown', { key: 'Enter' });
      assert.deepEqual([entered, document.activeElement === input, e.defaultPrevented], touch ? [0, false, true] : [1, true, true]);
      input.fire('keydown', { key: 'Enter', isComposing: true });
      assert.equal(entered, touch ? 0 : 1);
    }, { touch });
  }
});

// ---- the sheet -----------------------------------------------------------------------------------------------------------

test('before a letter: what it finds, three words to try, what was opened last; the field has the keyboard', () => onPage(({ ctx, sheets, storage }) => {
  openSearch(ctx);
  const { el, opts } = sheets[0];
  assert.equal(opts.label, t('find.title'));
  assert.equal(opts.initialFocus, fk(el, 'find-field'));
  assert.equal(el.querySelector('.find__lead').textContent, t('find.lead'));
  assert.deepEqual(namesIn(el), [t('set.app.theme'), t('today.feat.food')], 'the last opened, the newest first; one that is gone is left out');
  fk(el, 'find-try-2').click();
  assert.equal(fk(el, 'find-field').value, t('find.try.2'));
  assert.ok(namesIn(el).length > 0);
  fk(el, 'find-field-clear').click();
  fk(el, 'find-forget').click();
  assert.deepEqual(JSON.parse(storage.map.get('momentum.ui')).found, []);
  assert.equal(fk(el, 'find-forget'), null);
  assert.equal(document.activeElement, fk(el, 'find-field'));
}, { ui: { found: ['set:theme', 'workout:gone', 'feature:food'], kitClosed: 1 } }));

test('each of the three words to try finds something, its best group first', () => {
  const index = searchIndex({ settings: DEFAULT_SETTINGS, library: null }, { records: [] });
  assert.deepEqual(['1', '2', '3'].map((n) => findIn(t(`find.try.${n}`), index).groups[0]?.kind), ['exercise', 'place', 'setting'],
    'one of each kind');
});

test('typing: groups with their headings, the best first; "Show all" opens one group; the number is said', () => onPage(async ({ ctx, sheets }) => {
  openSearch(ctx);
  const { el } = sheets[0];
  const input = fk(el, 'find-field');
  typeInto(input, 'legs');
  const kinds = () => el.querySelectorAll('.find__group').map((g) => g.dataset.kind);
  assert.equal(kinds()[0], 'exercise');
  const first = el.querySelector('.find__group');
  assert.equal(el.querySelector(`[id="${first.getAttribute('aria-labelledby')}"]`).textContent, t('find.group.exercise'));
  assert.equal(first.querySelectorAll('.find-row').length, SHOWN.first);
  const total = findIn('legs', searchIndex(ctx, { records: [] })).groups[0].items.length;
  const more = fk(el, 'find-all-exercise');
  assert.equal(more.textContent, t('find.all', { n: total }));
  more.click();
  const rows = el.querySelector('.find__group').querySelectorAll('.find-row');
  assert.equal(rows.length, total);
  assert.equal(document.activeElement, rows[SHOWN.first], 'the keyboard goes on with the first new one');
  await tick(760);
  const { total: all } = findIn('legs', searchIndex(ctx, { records: [] }));
  assert.equal(el.querySelector('[role="status"]').textContent, t('find.count', { n: all }));
  typeInto(input, 'leg');
  assert.equal(el.querySelector('.find__group').querySelectorAll('.find-row').length, SHOWN.first, 'other words: the short lists again');
  typeInto(input, 'zzzz');
  assert.equal(el.querySelector('.find-none__title').textContent, t('find.none', { query: 'zzzz' }));
  await tick(760);
  assert.equal(el.querySelector('[role="status"]').textContent, t('find.none', { query: 'zzzz' }));
}));

test('a page or a setting: the search closes first, then the app goes there; only its id is remembered, never the words', () => onPage(({ ctx, sheets, went, storage }) => {
  openSearch(ctx);
  typeInto(fk(sheets[0].el, 'find-field'), 'mein dunkler wunsch dark mode');
  typeInto(fk(sheets[0].el, 'find-field'), 'dark mode');
  sheets[0].el.querySelector('.find-row').click();
  assert.equal(sheets[0].closed, 'done');
  assert.deepEqual(went, [['#/settings?section=appearance&row=theme', { replace: false }, 0]], 'no sheet is open any more');
  const kept = storage.map.get('momentum.ui');
  assert.deepEqual(JSON.parse(kept), { found: ['set:theme'] });
  assert.ok(!/dark|dunkler/.test([...storage.map.values()].join()), 'nothing typed is stored');
}));

test('an exercise opens over the results, so that several can be looked at', () => onPage(async ({ ctx, sheets }) => {
  openSearch(ctx, { text: 'goblet squat' });
  const { el } = sheets[0];
  assert.equal(fk(el, 'find-field').value, 'goblet squat', 'typed in Settings or in an exercise field already');
  el.querySelector('.find-row').click();
  await tick();
  assert.equal(sheets.length, 2);
  assert.deepEqual([sheets[0].closed, sheets[1].opts.over, sheets[1].opts.cls], [null, true, 'sheet--exercise']);
  const add = sheets[1].opts.actions;
  assert.equal(add.dataset.fk, 'exs-add-to', 'and from there into a workout, as in the catalogue');
  add.click();
  assert.deepEqual([sheets[1].closed, sheets.length], ['add', 3]);
}));

test('a ride that starts by itself, or another page: what was opened from the search goes with it, nothing lies over the ride', () => onPage(async ({ ctx, sheets }) => {
  const opened = () => sheets.filter((s) => !s.closed).map((s) => s.opts.cls);
  const toExercise = async () => {
    const shut = openSearch(ctx, { text: 'goblet squat' });
    sheets.at(-1).el.querySelector('.find-row').click();
    await tick();
    return shut;
  };
  const over = await toExercise();
  assert.deepEqual(opened(), ['sheet--find', 'sheet--exercise']);
  over('done');
  assert.deepEqual(opened(), [], 'the exercise over the results');
  const add = await toExercise();
  sheets.at(-1).opts.actions.click();
  assert.equal(opened().at(-1), 'sheet--wt-add-to');
  add('done');
  assert.deepEqual(opened(), [], 'and what was opened from the exercise');
  const late = openSearch(ctx, { text: t('myex.menu') });
  sheets.at(-1).el.querySelector('.find-row').click();   // its file is still on its way
  late('done');
  await tick(60);
  assert.equal(sheets.at(-1).opts.cls, 'sheet--myex-list', 'it came');
  assert.deepEqual(opened(), [], 'and went at once');
}));

test('a list of one\'s own or something new opens its sheet, and what cannot be loaded says so', () => onPage(async ({ ctx, sheets }) => {
  const said = [];
  ctx.ui.toast = (text) => said.push(text);
  const warn = console.warn;
  console.warn = () => {};
  try {
    openFound(ctx, { id: 'place:x', hash: '', run: 'newWorkout', arg: '' });   // a ctx without what the editor needs
    openFound(ctx, { id: 'place:x', hash: '', run: 'no such thing', arg: '' });
    await tick();
  } finally {
    console.warn = warn;
  }
  assert.ok(said.length <= 1);
  openSearch(ctx, { text: t('myex.menu') });
  sheets.at(-1).el.querySelector('.find-row').click();
  await tick(60);
  assert.ok(sheets.length >= 2, 'the sheet of the own exercises');
}));

test('the keyboard: arrows walk through the results and back to the field, Ctrl+K returns to it, the arrow button closes', () => onPage(({ ctx, sheets }) => {
  openSearch(ctx, { text: 'theme' });
  const { el } = sheets[0];
  const input = fk(el, 'find-field');
  const rows = el.querySelectorAll('.find-row');
  input.focus();
  const press = (key, o = {}) => document.activeElement.fire('keydown', { key, ...o });
  assert.equal(press('ArrowDown').defaultPrevented, true);
  assert.equal(document.activeElement, rows[0]);
  press('ArrowUp');
  assert.equal(document.activeElement, input);
  assert.equal(press('ArrowUp').defaultPrevented, false, 'above the field there is nothing');
  rows.at(-1).focus();
  press('k', { ctrlKey: true });
  assert.equal(document.activeElement, input);
  assert.equal(press('/').defaultPrevented, false, 'a slash in the field is a slash');
  fk(el, 'find-back').click();
  assert.ok(sheets[0].closed);
}));

test('what is recorded adds its pages a moment later, and the words typed meanwhile stay', () => onPage(async ({ ctx, sheets }) => {
  openSearch(ctx, { text: 'records' });
  const { el } = sheets[0];
  assert.deepEqual(el.querySelectorAll('.find-row').map((r) => r.dataset.found)[0], 'feature:history');
  await tick();
  assert.equal(el.querySelector('.find-row').dataset.found, 'stats:records');
  assert.equal(fk(el, 'find-field').value, 'records');
}, { records: [{ id: 'r1', kind: 'ride', startedAt: 1, summary: {} }] }));

// ---- the exercise field --------------------------------------------------------------------------------------------------

const PAGES = [['Train', workoutsView, {}], ['Create', createView, {}], ['the catalogue', createView, { section: 'exercises' }],
  ...['strength', 'stretch', 'mobility', 'yoga', 'pilates'].map((section) => [section, workoutsView, { section }])];

for (const [name, view, query] of PAGES) {
  test(`${name}: the field stands right under the head; what is typed finds exercises of every kind, in rows`, () => onPage(({ ctx, sheets, searched }) => {
    const root = document.createElement('main');
    document.body.append(root);
    view.mount(root, ctx, { query });
    const page = root.children[0];
    const field = page.children[1];
    assert.ok(page.children[0].matches('header') && field.matches('.wt-find'), 'above everything else of the page');
    const input = fk(field, 'search');
    assert.equal(input.getAttribute('aria-label'), t('exc.search'));
    const before = root.textContent;
    const rows = () => root.querySelectorAll('.list-row[data-ex]');
    typeInto(input, 'goblt');
    assert.deepEqual(rows().map((r) => r.dataset.ex), ['goblet-squat']);
    assert.equal(root.querySelectorAll('.exc-tile').length, 0);
    assert.equal(fk(root, 'search'), input, 'never drawn again: the keyboard stays');
    typeInto(input, 'cobra');
    assert.equal(rows()[0].dataset.ex, CATALOGUE.find((x) => x.id.includes('cobra')).id, 'a yoga pose from any page');
    typeInto(input, 'legs');
    const styles = rows().map((r) => styleOf(CATALOGUE.find((x) => x.id === r.dataset.ex)));
    const own = query.section && query.section !== 'exercises' ? query.section : null;
    if (own) assert.ok(styles.lastIndexOf(own) < styles.findIndex((s) => s !== own), 'the page\'s own kind first');
    assert.equal(root.querySelectorAll('.exc-chips').filter((c) => !fk(c, `style-${own}`)).length, 0, 'the filters make room');
    rows()[0].click();
    assert.equal(sheets.at(-1).opts.cls, 'sheet--exercise');
    fk(root, 'search-everywhere').click();
    assert.deepEqual(searched, [{ text: 'legs' }]);
    typeInto(input, 'zzzz');
    assert.equal(root.querySelector('.find-none__title').textContent, t('find.none', { query: 'zzzz' }));
    fk(field, 'search-clear').click();
    assert.equal(root.textContent, before, 'emptied: the page as it was');
    view.unmount();
  }, { library: { equipment: { v: 1, dumbbells: { on: true, pairsKg: [5], single: false } } }, ui: { onlyMine: true } }));
}

test('the lists of bike workouts, outdoor workouts and your own have no exercise field', () => onPage(({ ctx }) => {
  for (const section of ['bike', 'outdoor', 'mine', 'library']) {
    const root = document.createElement('main');
    document.body.append(root);
    workoutsView.mount(root, ctx, { query: { section } });
    assert.equal(root.querySelector('.wt-find'), null, section);
    workoutsView.unmount();
  }
}));

test('the picker of the editors: the same search, also past "Only what I have"', () => onPage(({ ctx, sheets }) => {
  const picked = [];
  openPicker(ctx, { onPick: (id) => picked.push(id), onlyMine: true, equipment: null });
  const { el, opts } = sheets[0];
  const input = fk(el, 'picker-search');
  assert.equal(opts.initialFocus, input);
  const ids = () => el.querySelectorAll('.picker-row').map((r) => r.dataset.ex);
  const chips = el.querySelectorAll('.picker-chips');
  assert.ok(!ids().includes('goblet-squat'));
  typeInto(input, 'gobelt');
  assert.deepEqual(ids(), ['goblet-squat'], 'it names what it needs');
  assert.ok(chips.every((c) => c.hidden));
  typeInto(input, 'zzzz');
  assert.equal(el.querySelector('.find-none__title').textContent, t('find.none', { query: 'zzzz' }));
  typeInto(input, '');
  assert.ok(!ids().includes('goblet-squat') && chips.every((c) => !c.hidden));
  typeInto(input, 'squat');
  el.querySelector('.picker-row__main').click();
  assert.deepEqual([picked.length, sheets[0].closed], [1, 'picked']);
}));

// ---- from everywhere -----------------------------------------------------------------------------------------------------

test('the magnifier is in the head of every page; the pages without one are named here with the reason', () => {
  const none = { edit: 'a workout that is not saved yet' };   // the live ride and the player have no such head
  const views = readdirSync(new URL('../js/ui/views/', import.meta.url)).filter((f) => f.endsWith('.js')).map((f) => f.slice(0, -3));
  for (const view of views) {
    const src = read(`js/ui/views/${view}.js`);
    if (none[view]) continue;
    const heads = src.split(/h\('header', \{ class: '(?:topbar|page__head)[^']*' \}/).slice(1);
    for (const [i, rest] of heads.entries()) {
      const head = rest.slice(0, 1400);
      if (/^[^;]{0,120}t\('common\.close'\)/s.test(head)) continue;   // ✕, not a way back: the page right after an activity
      assert.match(head, /barActions\((?:this\.)?ctx|searchButton\((?:this\.)?ctx\)/, `${view}.js, head ${i + 1}`);
    }
  }
  const head = read('js/ui/page-head.js');
  assert.match(head, /class: 'page__actions' \}, actions, searchButton\(ctx\), tourButton\(ctx\), settingsButton\(ctx\)\)/);
});

test('app.js: never over a ride, a workout or a session that runs, nor on what is not saved yet; whatever starts closes it', () => {
  const src = read('js/app.js');
  assert.match(src, /const NO_FIND = new Set\(\['train', 'edit', 'summary'\]\);/);
  assert.match(src, /const canFind = \(\) => routerOn && !dead && shareReady && !livePin\(\) && !NO_FIND\.has\(current\?\.route\);/);
  const find = src.slice(src.indexOf('function openFind(opts)'), src.indexOf('function wireFind()'));
  assert.match(find, /^function openFind\(opts\) \{\n {2}if \(!canFind\(\)\) \{\n[^\n]*\n {4}return \(\) => \{\};\n {2}\}\n/);
  // 4.17.1: only a tap before the start was done is remembered, and asks canFind() again when it is
  assert.match(find, /if \(routerOn && !dead && !shareReady\) findWaits = /);
  assert.match(find, /asked\.hash === location\.hash && !shareWaiting && !pendingLink && !document\.querySelector\('#overlay-root > \*'\)\) openFind\(asked\.opts\);/);
  assert.match(src, /if \(!isFindKey\(e\) \|\| !canFind\(\) \|\| document\.querySelector\('#overlay-root > \*'\)\) return;/);
  const wire = src.slice(src.indexOf('function wireFind()'), src.indexOf('// ---- connections and the demo bike'));
  for (const on of ["recorder.on('state', yieldToLive);", "strength.on('state', yieldToLive);", 'onOutdoor(yieldToLive);', 'onMachine(yieldToLive);']) {
    assert.ok(wire.includes(on), on);
  }
  assert.match(wire, /if \(closeFind && livePin\(\)\) closeFind\('done'\);/);
  assert.match(src, /if \(shown && sameRoute\(shown, r\)\) \{[^}]*\}\n {2}closeFind\?\.\('done'\);/, 'another page: a tapped reminder, a link, the ride');
  assert.match(src, /\n {4}wireFind\(\);/);
  assert.match(src, /search: \(opts = \{\}\) => openFind\(opts\)/);
  // the page itself: only Diagnostics is reachable during a ride, and hides it then
  assert.match(read('js/ui/views/diagnostics.js'), /topbar\.querySelector\('\.head-find'\)\.hidden = riding;/);
});

test('private and offline: the search asks nobody, and its files are there without a connection', () => {
  const files = ['js/core/search.js', 'js/core/search-words.js', 'js/ui/search.js', 'js/ui/search-index.js', 'js/ui/find-field.js', 'js/ui/find-key.js',
    'js/ui/settings-map.js', 'js/ui/exercise-words.js', 'js/ui/add-to-workout.js', 'css/search.css'];
  const sw = read('sw.js');
  for (const file of files) {
    assert.ok(sw.includes(`'./${file}'`) || sw.includes(`'${file}'`), `${file} in sw.js`);
    assert.doesNotMatch(read(file).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ''), /\bfetch\(|XMLHttpRequest|sendBeacon|https?:|WebSocket/, file);
  }
  // what was opened last stays in momentum.ui, which is neither synced nor backed up
  for (const file of ['js/cloud/sync.js', 'js/data/db.js']) assert.doesNotMatch(read(file), /momentum\.ui/, file);
});

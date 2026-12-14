// The search in Settings (4.6, ARCHITECTURE §10 D69, UX §7.78): what the search says of a setting (js/ui/settings-map.js)
// is what its page shows — every row's name, every row that is hidden — and a tap on a result leads to that row, in the
// middle of the page, marked and with the focus. Mounts the real Settings on a small fake DOM.
// Run: node --test tests/search-settings-4-6.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { mergeSettings, patchSettings } from '../js/core/settings.js';
import { STRINGS } from '../js/i18n/en.js';
import { settingsIndex } from '../js/ui/search-index.js';
import { HUB_PAGES, PAGE_KEYS, PAGE_LISTS, ROW_TITLES, pageOfRow, pageRows, rowHash, settingRow } from '../js/ui/settings-map.js';
import { t } from '../js/ui/strings.js';
import * as S from '../js/ui/views/settings.js';
import { fakeDocument, fakeEvents, fakeStorage, tick, typeInto } from './fakes/fake-dom.mjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const NOW = Date.UTC(2026, 11, 14, 9);
const cloud = { auth: { user: () => ({ id: 'u1', email: 'sam@example.com' }) },
  sync: { status: () => ({ state: 'idle', lastAt: NOW, error: null, user: { id: 'u1', email: 'sam@example.com' } }) }, config: {}, ready: true };
const health = (status) => ({ status, check: async () => {}, toggle: async () => {} });

/** The real page on the fake DOM. */
async function mount(query = {}, { settings = {}, records = [], phone = null, signedIn = false } = {}) {
  globalThis.document = fakeDocument();
  globalThis.localStorage = fakeStorage();
  const root = document.createElement('main');
  document.body.append(root);
  const gone = [];
  const searched = [];
  const events = fakeEvents();
  const ctx = {
    settings: mergeSettings({ onboarded: true, ...settings }), events, phone, bike: null, hrm: null, recorder: { state: 'idle' }, update: null,
    version: '4.6.0', cloud: signedIn ? cloud : undefined, library: { get: () => null },
    saveSettings(patch) { this.settings = patchSettings(this.settings, patch); events.emit('settings'); return Promise.resolve(this.settings); },
    ui: { sheet: () => () => {}, toast() {}, banner: () => () => {}, confirm: async () => false, search: (o) => searched.push(o) },
    router: { current: { route: 'settings', id: null, query }, go: (hash, opts) => gone.push([hash, opts ?? null]), back() {} },
    db: { rides: { list: async () => records }, estimate: async () => ({ usage: 1, persisted: false }), kv: { get: async () => null, set: async () => {} } },
  };
  S.default.mount(root, ctx, { id: null, query });
  await tick();
  return { root, ctx, gone, searched, row: (id) => root.querySelector(`.list-row[data-row="${id}"]`), unmount: () => S.default.unmount() };
}
const found = (m) => m.root.querySelectorAll('.find-row').map((el) => el.dataset.found);

test.after(() => {
  delete globalThis.document;
  delete globalThis.localStorage;
});

test('the map: every row of every page has a name, once, and its page is the one it is on', () => {
  const all = PAGE_KEYS.flatMap(pageRows);
  assert.deepEqual(Object.keys(ROW_TITLES).sort(), [...all].sort());
  for (const [id, key] of Object.entries(ROW_TITLES)) assert.equal(typeof STRINGS[key], 'string', `${id}: ${key}`);
  for (const page of PAGE_KEYS) for (const id of pageRows(page)) assert.equal(pageOfRow(id), page, id);
  assert.equal(pageOfRow('nope'), null);
  // the page reads these lists, it has none of its own
  assert.equal(S.PAGE_LISTS, PAGE_LISTS);
  assert.equal(S.HUB_PAGES, HUB_PAGES);
  assert.equal(S.pageRows, pageRows);
  assert.doesNotMatch(read('js/ui/views/settings.js'), /PAGE_LISTS = /);
});

/** Four riders: a new one in a browser, one with everything in the app, the same one half set up, one who is signed out there. */
const RIDERS = {
  'a new rider in a browser': {},
  'the app, signed in, with records and every permission': { signedIn: true, settings: { feedback: { voice: true } },
    records: [{ id: 's1', kind: 'strength', startedAt: NOW - 9e7, summary: {} }, { id: 'r1', kind: 'ride', source: 'demo', startedAt: NOW - 8e7, summary: {} }],
    phone: { canWidget: () => true, health: health({ available: 'yes', on: true, asks: ['sessions', 'weight'], granted: ['sessions', 'weight'] }) } },
  'the app, with more to share': { phone: { canWidget: () => false, health: health({ available: 'yes', on: true, asks: ['sessions', 'weight', 'hydration'], granted: ['sessions'] }) } },
  'the app, without Health Connect': { settings: { useBike: false }, phone: { canWidget: () => true, health: health(null) } },
};
/** Rows that are called after something of the rider's: the account's address, the bike, the strap. */
const OWN_NAME = new Set(['account', 'bike', 'strap']);

for (const [who, rider] of Object.entries(RIDERS)) {
  test(`every page shows the rows the search knows, by the same names: ${who}`, async () => {
    for (const page of PAGE_KEYS) {
      const m = await mount({ section: page }, rider);
      try {
        for (const id of pageRows(page)) {
          const el = m.row(id);
          const said = settingRow(id, m.ctx, rider.records ?? []);
          assert.ok(el, `${page} › ${id}`);
          assert.equal(!el.hidden, said.shown, `${page} › ${id}: ${said.shown ? 'the search offers it, the page hides it' : 'the page shows it, the search does not'}`);
          if (!said.shown || OWN_NAME.has(id)) continue;
          assert.equal(el.querySelector('.list-row__title').textContent, said.name, `${page} › ${id}`);
        }
      } finally {
        m.unmount();
      }
    }
  });
}

test('a setting the search led to: in the middle of the page, marked, its control with the focus', async () => {
  const m = await mount({ section: 'appearance', row: 'theme' });
  const el = m.row('theme');
  assert.equal(document.scrolledTo, el);
  assert.ok(el.classList.contains('is-found'));
  assert.ok(el.contains(document.activeElement), 'Enter or a tap changes it at once');
  m.unmount();
  // a row that waits for what is recorded is shown once that is read
  const late = await mount({ section: 'goals', row: 'strengthDays' }, RIDERS['the app, signed in, with records and every permission']);
  assert.ok(late.row('strengthDays').classList.contains('is-found'));
  late.unmount();
  // not a row of that page, or none asked: the page as ever
  for (const query of [{ section: 'sound', row: 'theme' }, { section: 'sound', row: 'constructor' }, { section: 'sound' }]) {
    const other = await mount(query);
    assert.equal(other.root.querySelectorAll('.is-found').length, 0, JSON.stringify(query));
    assert.equal(document.scrolledTo, null);
    other.unmount();
  }
  assert.equal(S.wantedRow({ row: 'theme' }, null), null);
  assert.equal(S.wantedRow({ row: 'theme' }, 'appearance'), 'theme');
  assert.equal(S.wantedRow(null, 'appearance'), null);
});

test('the field on top of Settings: what is typed finds settings, in place of the pages, with the page each is on', async () => {
  const m = await mount();
  const input = m.root.querySelector('[data-fk="set-find"]');
  const list = m.root.querySelector('.hub__rows');
  assert.equal(input.getAttribute('aria-label'), t('find.settings'));
  const body = m.root.querySelector('.page__body');
  assert.ok(body.children[0].contains(input), 'the first thing under the head');
  assert.equal(m.root.querySelectorAll('.hub-row').length, 13);   // 4.11: the plan under the account
  typeInto(input, 'dark mode');
  assert.equal(list.hidden, true, 'the pages make room');
  assert.equal(found(m)[0], 'set:theme');
  assert.equal(m.root.querySelector('.find-row .list-row__sub').textContent, t('set.group.appearance'), 'without "Settings ›": one is there');
  m.root.querySelector('.find-row').click();
  assert.deepEqual(m.gone, [[rowHash('appearance', 'theme'), { replace: false }]]);
  typeInto(input, '');
  assert.equal(list.hidden, false, 'emptied: the pages again');
  assert.equal(found(m).length, 0);
  // the words go on to the search of the whole app
  typeInto(input, 'push up');
  assert.equal(m.root.querySelector('.find-none__title').textContent, t('find.none', { query: 'push up' }));
  m.root.querySelector('[data-fk="set-find-all"]').click();
  assert.deepEqual(m.searched, [{ text: 'push up' }]);
  m.unmount();
});

test('every setting the field offers is found there by its name', async () => {
  const m = await mount({}, RIDERS['the app, signed in, with records and every permission']);
  const input = m.root.querySelector('[data-fk="set-find"]');
  for (const x of settingsIndex(m.ctx, { records: [{ id: 's1', kind: 'strength', startedAt: NOW, summary: {} }], inSettings: true })) {
    typeInto(input, x.name);
    assert.ok(found(m).includes(x.id), `${x.id}: ${x.name}`);
  }
  m.unmount();
});

test('Back from a setting: the words and the results are there again, on that entry of the history only', async () => {
  const keep = Object.getOwnPropertyDescriptor(globalThis, 'history');
  const at = (mDepth) => Object.defineProperty(globalThis, 'history', { value: { state: { mDepth } }, configurable: true });
  try {
    at(3);
    const m = await mount();
    typeInto(m.root.querySelector('[data-fk="set-find"]'), 'beep');
    const id = found(m)[0];
    m.root.querySelector('.find-row').click();
    at(4);
    m.unmount();
    at(3);
    const back = await mount();
    assert.equal(back.root.querySelector('[data-fk="set-find"]').value, 'beep');
    assert.equal(found(back)[0], id);
    assert.equal(document.activeElement.dataset.found, id, 'the one opened has the focus');
    back.unmount();
    const later = await mount();
    assert.equal(later.root.querySelector('[data-fk="set-find"]').value, '', 'once');
    later.unmount();
  } finally {
    if (keep) Object.defineProperty(globalThis, 'history', keep); else delete globalThis.history;
  }
});

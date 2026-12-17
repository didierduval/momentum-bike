// 4.17.1, what the look on a phone and the check of the joined release found: the Android app's keyboard, a merge after a
// start that could not read, weigh-ins of Health Connect alone. Made-up values. Run: node --test tests/c-main-4-17-1.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as dom from '../js/ui/dom.js';
import { createWeightStore, writeRestoredWeights } from '../js/data/weight-store.js';
import { writeRestoredLibrary } from '../js/data/db.js';
import { healthInUse } from '../js/ui/views/settings.js';
import { healthForBackup } from '../js/ui/home-cards.js';
import { WEEK_NAMES, addToWeek } from '../js/ui/up-next.js';

const { createLibraryStore } = await import('../js/app.js');
const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const DAY = 24 * 60 * 60_000;
const T0 = Date.UTC(2026, 11, 1, 8);

test('the Android app at a large font size: its own zoom is no zoom by hand, so a sheet makes room for the keyboard', () => {
  const kb = (scale, shell) => dom.keyboardRoom({ page: 370, seen: 369.52, scale: dom.handZoom(scale, shell), before: 648 });
  assert.deepEqual(kb(1.4, 'android'), { lift: 0, room: 370 }, 'font size 1.5 on a phone of 448 dp');
  assert.deepEqual(kb(1, 'android'), { lift: 0, room: 370 });
  assert.deepEqual(kb(1.4, undefined), { lift: 0, room: null }, 'in a browser it is a zoom by hand, as ever');
  assert.match(read('js/ui/dom.js'), /scale: handZoom\(view\.scale, root\.dataset\.shell\)/);
});

/** A kv whose reads fail until `works` is set. */
function kvOf(key, value) {
  const all = new Map([[key, value]]);
  return { works: false, all,
    async get(k, fallback) {
      if (!this.works) throw new Error('not readable');
      return all.has(k) ? structuredClone(all.get(k)) : fallback;
    },
    async set(k, v) { all.set(k, structuredClone(v)); } };
}

const quietly = async (run) => {
  const { warn } = console;
  console.warn = () => {};
  try { return await run(); } finally { console.warn = warn; }
};

test('Merge after a start that could not read the weight log keeps the phone\'s weigh-ins', async () => {
  const entries = [1, 2, 3, 4].map((i) => ({ id: `w${i}`, at: T0 + i * DAY, kg: 70 + i, updatedAt: T0 + i * DAY }));
  const kv = kvOf('weights', { v: 1, entries });
  const key = /WEIGHT_KV = '(\w+)'/.exec(read('js/core/weight.js'))[1];
  kv.all.set(key, { v: 1, entries });
  const store = createWeightStore({ kv });
  await quietly(() => store.load());
  assert.equal(store.get().entries.length, 0, 'what is in memory is empty');
  kv.works = true;
  await writeRestoredWeights(store, { v: 1, entries: [{ id: 'f1', at: T0 + 9 * DAY, kg: 69, updatedAt: T0 + 9 * DAY }] }, 'merge');
  assert.deepEqual(kv.all.get(key).entries.map((e) => e.id), ['w1', 'w2', 'w3', 'w4', 'f1']);
  await writeRestoredWeights(store, { v: 1, entries: [{ id: 'f1', at: T0 + 9 * DAY, kg: 69, updatedAt: T0 + 9 * DAY }] }, 'replace');
  assert.deepEqual(kv.all.get(key).entries.map((e) => e.id), ['f1'], 'Replace replaces');
});

test('and the library', async () => {
  const key = /LIBRARY_KV = '(\w+)'/.exec(read('js/app.js'))?.[1] ?? 'library';
  const own = (id) => ({ id, name: `Own ${id}` });
  const kv = kvOf(key, null);
  const store = createLibraryStore({ kv });
  kv.works = true;
  await store.load();
  await store.update((lib) => { lib.exercises = [own('cx-one'), own('cx-two')]; });
  const mine = kv.all.get(key).exercises.map((e) => e.id);
  assert.equal(mine.length, 2, 'two own exercises are stored');
  const again = createLibraryStore({ kv });   // the next start
  kv.works = false;
  await quietly(() => again.load());
  assert.equal(again.get().exercises.length, 0, 'what is in memory is empty');
  kv.works = true;
  const file = structuredClone(kv.all.get(key));
  file.exercises = [own('cx-file')];
  await writeRestoredLibrary(again, file, 'merge');
  assert.deepEqual(kv.all.get(key).exercises.map((e) => e.id).sort(), ['cx-file', 'cx-one', 'cx-two']);
});

test('weigh-ins and heights that Health Connect brought do not make a new phone one in use', () => {
  const store = (entries) => ({ loaded: () => true, entries: () => entries, get: () => ({ entries }) });
  const hc = [1, 2, 3].map((i) => ({ id: `hc-${i}`, at: T0 + i * DAY, kg: 70 }));
  const typed = [1, 2].map((i) => ({ id: `w${i}`, at: T0 + i * DAY, kg: 70 }));
  const phone = (weights, heights = []) => ({ weights: store(weights), health: { heights: store(heights) } });
  assert.equal(healthInUse(phone(hc, hc)), false);
  assert.equal(healthInUse(phone([...hc, typed[0]])), false, 'and the one the setup wrote');
  assert.equal(healthInUse(phone([...hc, ...typed])), true);
  assert.equal(healthInUse(phone([], typed)), true);
});

test('after a holiday the backup reminder waits for this start\'s first round', () => {
  const said = (st) => healthForBackup({ settings: { data: {} }, cloud: { sync: { status: () => ({ user: { id: 'u' }, consent: 'given', error: null, refused: 0, ...st }) } } }, T0).synced;
  for (const state of ['off', 'idle', 'syncing']) assert.equal(said({ state, lastAt: T0 - 20 * DAY }), true, state);
  for (const state of ['offline', 'error']) assert.equal(said({ state, lastAt: T0 - 20 * DAY }), false, state);
  assert.equal(said({ state: 'offline', lastAt: T0 - 2 * DAY }), true, 'two days without a connection');
});

test('"Add to my week" knows your week by its name in every language', async () => {
  const words = await Promise.all(['en', 'fr', 'de'].map((l) => import(`../js/i18n/${l}.js`).then((m) => m.STRINGS['myplan.weekName'])));
  assert.deepEqual([...WEEK_NAMES].sort(), words.sort());
  const gone = [];
  const plans = [{ id: 'mp-gym', name: 'Gym', paused: false, entries: [] }, { id: 'mp-week', name: 'Ma semaine', paused: false, entries: [] }];
  addToWeek({ library: { get: () => ({ plans }) }, router: { go: (to) => gone.push(to) } }, { type: 'strength', id: 'st-core-10' });
  assert.match(gone[0], /^#\/myplan\/mp-week\?add=/, 'made in French, the app is in English now');
});

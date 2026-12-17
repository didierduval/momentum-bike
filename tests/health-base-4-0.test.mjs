// 4.0, the base every health tracker stands on (ARCHITECTURE §10 D59–D61, docs/health/README.md): the log stores (one
// entry at a time, undo, a newer format, two writes at once), the entry checks of every log, settings.health, the backup
// and the restore of the logs, the days (clock changes too), under 18, the rider's height as the profile's, the Today
// page's groups and tiles, and the feature map: every place of the app at most three taps away.
// The cloud half (a kind per log, what an updated device fetches) is in tests/cloud-sync.test.mjs.
// Run: node --test tests/health-base-4-0.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fakeIndexedDB } from './fakes/fake-idb.mjs';

process.env.TZ = 'Europe/Paris';

const { createDb } = await import('../js/data/db.js');
const { toBackupText } = await import('../js/data/export.js');
const { createLogStore, logKey, logSource, readLog } = await import('../js/data/log-store.js');
const { createHealthStores } = await import('../js/data/health-stores.js');
const { HEALTH_LOGS } = await import('../js/core/health-logs.js');
const { ENTRY_TIME_MAX, entryBase, newEntryId } = await import('../js/core/log-entry.js');
const D = await import('../js/core/day.js');
const { HEALTH_DEFAULTS, TODAY_TILES, todayTiles, validateHealth } = await import('../js/core/health-settings.js');
const { DEFAULT_SETTINGS, mergeSettings, patchSettings } = await import('../js/core/settings.js');
const { isMinor, maybeAdult } = await import('../js/core/health-age.js');
const { profileHeightFromLog } = await import('../js/core/height.js');
const { FEATURES, FEATURE_GROUPS, featureById, featuresOf } = await import('../js/core/feature-map.js');
const { TILES } = await import('../js/ui/tiles/index.js');
const { andBack, photoButtons } = await import('../js/ui/tracker-parts.js');
const { todayGroups } = await import('../js/ui/views/today.js');
const { HEALTH_WEEK_ROWS, firstHealthWeek, healthWeek, mondayOf } = await import('../js/core/health-week.js');
const { weekName } = await import('../js/ui/health-week.js');
const app = await import('../js/app.js');
const EN = (await import('../js/i18n/en.js')).STRINGS;

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const NOW = new Date(2026, 11, 12, 18, 30).getTime();

/** A kv like the database's: values cloned in and out, every call a task later; `fail` makes writes fail, `deaf` reads. */
function fakeKv(start = {}) {
  const map = new Map(Object.entries(start));
  const state = { fail: false, deaf: false, sets: 0 };
  return { map, state,
    get: async (key, fallback) => {
      if (state.deaf) throw new Error('not now');
      return map.has(key) ? structuredClone(map.get(key)) : fallback;
    },
    set: async (key, value) => {
      await null;
      if (state.fail) throw Object.assign(new Error('full'), { code: 'quota' });
      state.sets += 1;
      map.set(key, structuredClone(value));
    } };
}

/** A made-up entry of every log: the least each needs, so a tracker that adds fields keeps taking older entries. */
const SAMPLES = Object.freeze({
  water: { ml: 250, drink: 'tea' },
  food: { name: 'Soup', meal: 'lunch', amount: 300, unit: 'g', n: { kcal: 180, protein: 7, carbs: 20, fat: 6 }, src: 'quick' },
  myfoods: { name: 'My bread', per: 100, unit: 'g', n: { kcal: 250 } },
  fasts: { end: null, goalH: 14 },
  supplements: { name: 'Vitamin D', dose: 10, unit: 'µg', times: ['08:00'] },
  doses: { sid: 's1', day: '2026-12-12', time: '08:00' },
  people: { name: 'Alex', sex: 'f', birthDate: '2013-05-04' },
  heights: { who: 'me', cm: 171.4 },
  measures: { waistCm: 84.5 },
  labs: { test: 'vitD', value: 30, unit: 'ng/mL', low: 20, high: 50 },
});

// ---- entries and stores ---------------------------------------------------------------------------------------------

test('what every entry has: an id of 1–40 characters and a time before 2200; a made id sorts and fits', () => {
  assert.deepEqual(entryBase({ id: 'a', at: 12.6, x: 1 }), { id: 'a', at: 13 });
  for (const bad of [null, [], {}, { id: '', at: 1 }, { id: 'x'.repeat(41), at: 1 }, { id: 'a' }, { id: 'a', at: 0 },
    { id: 'a', at: NaN }, { id: 'a', at: ENTRY_TIME_MAX }]) assert.equal(entryBase(bad), null);
  const id = newEntryId('w', NOW, () => 0.5);
  assert.match(id, /^w[0-9a-z]+$/);
  assert.ok(id.length <= 40 && id === newEntryId('w', NOW, () => 0.5) && id !== newEntryId('w', NOW, () => 0.6));
});

test('every log: the README names it, its least entry passes and reads back the same, junk does not', () => {
  const readme = read('docs/health/README.md');
  const kinds = HEALTH_LOGS.map((l) => l.kind);
  assert.equal(new Set(kinds).size, kinds.length, 'a cloud kind each');
  assert.deepEqual(HEALTH_LOGS.map((l) => l.name), Object.keys(SAMPLES));
  for (const spec of HEALTH_LOGS) {
    assert.ok(readme.includes(`\`${spec.name}\``), `${spec.name} in docs/health/README.md`);
    const x = spec.clean({ id: 'e1', at: NOW, ...SAMPLES[spec.name] });
    assert.ok(x && x.id === 'e1' && x.at === NOW, spec.name);
    assert.deepEqual(spec.clean(structuredClone(x)), x, `${spec.name}: an entry as stored stays as it is`);
    for (const junk of [null, 7, 'x', [], {}, { id: 'e1', at: NOW }, { ...SAMPLES[spec.name] }]) {
      const y = spec.clean(junk);
      // a fast needs nothing but its start; the others say no without their own fields
      if (!(spec.name === 'fasts' && junk?.id)) assert.equal(y, null, `${spec.name}: ${JSON.stringify(junk)}`);
    }
  }
});

test('a log store: add, replace, remove and undo; oldest first; every write told with what was before', async () => {
  const kv = fakeKv();
  const heard = [];
  const health = createHealthStores({ kv, now: () => NOW, emit: (type, p) => heard.push([type, p]) });
  await health.load();
  heard.length = 0;
  const b = await health.water.put({ ml: 500, drink: 'water', at: NOW });
  const a = await health.water.put({ ml: 250, drink: 'tea', at: NOW - 5000 });
  assert.match(b.id, /^w/);
  assert.deepEqual(health.water.entries().map((e) => e.ml), [250, 500]);
  assert.equal(heard.length, 2);
  assert.deepEqual([heard[1][0], heard[1][1].water.entries.length, heard[1][1].prev.entries.length], ['water', 2, 1]);
  assert.equal(health.water.entries()[1], b, 'an entry that did not change stays the same object');
  assert.ok(Object.isFrozen(b) && Object.isFrozen(health.water.entries()));
  await health.water.put({ ...b, ml: 330 });
  assert.equal(health.water.find(b.id).ml, 330);
  const gone = await health.water.remove(a.id);
  assert.equal(gone, a);
  assert.equal(await health.water.remove('nobody'), null);
  await health.water.put(gone);   // Undo
  assert.deepEqual(health.water.entries().map((e) => e.ml), [250, 330]);
  assert.deepEqual(kv.map.get(logKey('water')).entries, health.water.entries().map((e) => ({ ...e })), 'what is stored');
  // a second start reads the same
  const again = createHealthStores({ kv });
  await again.load();
  assert.deepEqual(again.water.entries(), health.water.entries());
});

test('two taps at once both stay; an entry that does not pass is refused and a full phone loses nothing', async () => {
  const kv = fakeKv();
  const store = createLogStore(HEALTH_LOGS[0], { kv, now: () => NOW });
  await Promise.all([store.put({ ml: 100 }), store.put({ ml: 200 }), store.put({ ml: 300 })]);
  assert.deepEqual(store.entries().map((e) => e.ml).sort((x, y) => x - y), [100, 200, 300]);
  await assert.rejects(store.put({ ml: -5 }), { code: 'invalid' });
  kv.state.fail = true;
  await assert.rejects(store.put({ ml: 400 }), { code: 'quota' });
  assert.equal(store.entries().length, 3, 'not shown as saved when it was not');
  kv.state.fail = false;
  await store.put({ ml: 400 });
  assert.equal(store.entries().length, 4, 'and the next one works');
});

test('a log that could not be read is never written over: the next change reads it first, or is refused', async () => {
  const stored = { v: 1, updatedAt: 5, entries: [{ id: 'a', at: NOW - 9000, ml: 250, drink: 'water' }, { id: 'b', at: NOW - 8000, ml: 330, drink: 'tea' }] };
  const kv = fakeKv({ [logKey('water')]: stored });
  const heard = [];
  const store = createLogStore(HEALTH_LOGS[0], { kv, now: () => NOW, emit: (type, p) => heard.push(p) });
  const warn = console.warn;
  console.warn = () => {};
  kv.state.deaf = true;
  await store.load();   // never throws: the app starts
  console.warn = warn;
  assert.equal(store.entries().length, 0);
  for (const change of [() => store.put({ ml: 500 }), () => store.remove('a'), () => store.update((list) => list),
    () => store.restore({ v: 1, entries: [{ id: 'c', at: NOW, ml: 1 }] }, 'replace')]) await assert.rejects(change(), { code: 'unread' });
  assert.equal(kv.state.sets, 0);
  assert.deepEqual(kv.map.get(logKey('water')), stored, 'what is stored stays');
  kv.state.deaf = false;
  heard.length = 0;
  await store.put({ ml: 500 });
  assert.deepEqual(store.entries().map((e) => e.ml), [250, 330, 500], 'the next change reads it first');
  assert.equal(heard[0].loaded, true, 'told as a load: nobody takes the old entries for new ones');
  assert.deepEqual([heard[1].loaded, heard[1].prev.entries.length, heard[1].water.entries.length], [undefined, 2, 3]);
});

test('the weights and the library the same: what cannot be read is never written over', async () => {
  const { createWeightStore } = await import('../js/data/weight-store.js');
  const { WEIGHT_KV } = await import('../js/core/weight.js');
  const weights = { v: 1, updatedAt: 5, entries: [{ id: 'a', at: NOW - 9000, kg: 70 }] };
  const library = { v: 1, updatedAt: 5, favorites: ['x'] };
  const kv = fakeKv({ [WEIGHT_KV]: weights, library });
  const store = createWeightStore({ kv, now: () => NOW });
  const lib = app.createLibraryStore({ kv, validate: (raw) => raw ?? { v: 1, favorites: [] } });
  const warn = console.warn;
  console.warn = () => {};
  kv.state.deaf = true;
  await Promise.all([store.load(), lib.load()]);
  console.warn = warn;
  await assert.rejects(store.update((r) => { r.entries.push({ id: 'b', at: NOW, kg: 69 }); }), { code: 'unread' });
  await assert.rejects(lib.update((l) => { l.favorites = []; }), { code: 'unread' });
  assert.equal(kv.state.sets, 0);
  kv.state.deaf = false;
  await store.update((r) => { r.entries.push({ id: 'b', at: NOW, kg: 69 }); });
  await lib.update((l) => { l.favorites.push('y'); });
  assert.deepEqual([store.get().entries.length, lib.get().favorites], [2, ['x', 'y']]);
  // the settings: read once at start, so a session that could not read them writes none
  assert.match(read('js/app.js'), /settingsUnread = true;[\s\S]*\(dead \|\| settingsUnread \? undefined : ctx\.db\.kv\.set\('settings', next\)\)/);
});

test('a log of a newer Momentum is shown and never written; a broken record reads as what is readable', async () => {
  const spec = HEALTH_LOGS[0];
  const raw = { v: 9, updatedAt: 5, entries: [{ id: 'a', at: NOW, ml: 250, future: true }, { id: 'a', at: NOW, ml: 1 }, 'junk', { id: 'b' }] };
  const rec = readLog(spec, raw);
  assert.deepEqual([rec.v, rec.readOnly, rec.entries.length], [9, true, 1]);
  const kv = fakeKv({ [logKey('water')]: raw });
  const store = createLogStore(spec, { kv });
  await store.load();
  assert.equal(store.entries().length, 1);
  await assert.rejects(store.put({ ml: 100 }), { code: 'readonly' });
  assert.equal(await store.restore({ entries: [{ id: 'z', at: NOW, ml: 100 }] }, 'replace'), null);
  assert.deepEqual(kv.map.get(logKey('water')), raw, 'left as it was');
  assert.equal(logSource(store, spec).locked(), true, 'and sync keeps its hands off');
  for (const junk of [null, 'x', { entries: 5 }, { entries: null }]) assert.deepEqual(readLog(spec, junk).entries, []);
  const long = Array.from({ length: 12 }, (_, i) => ({ id: `e${i}`, at: NOW + i, ml: 100 }));
  assert.deepEqual(readLog({ ...spec, limit: 10 }, { entries: long }).entries.map((e) => e.id).slice(0, 2), ['e2', 'e3'],
    'a full log keeps the newest');
});

// ---- settings -------------------------------------------------------------------------------------------------------

test('settings.health: the defaults, one tracker changed at a time, junk back to the defaults', () => {
  assert.deepEqual(DEFAULT_SETTINGS.health, HEALTH_DEFAULTS);
  assert.deepEqual(mergeSettings({}).health, validateHealth(undefined));
  assert.deepEqual(validateHealth(HEALTH_DEFAULTS), validateHealth(null), 'the defaults are valid');
  assert.deepEqual(validateHealth({ water: 'x', food: 3, tiles: { order: ['water', 'water', 'nope'], off: 'x' }, junk: 1 }),
    { ...validateHealth(null), tiles: { order: ['water'], off: [] } });
  const start = mergeSettings({});
  const next = patchSettings(start, { health: { water: { ...start.health.water, goalMl: 2500 } } });
  assert.equal(next.health.water.goalMl, 2500);
  for (const key of Object.keys(start.health)) {
    if (key !== 'water') assert.deepEqual(next.health[key], start.health[key], key);
  }
  assert.equal(JSON.stringify(next).includes('apiKey'), false);
});

test('the AI key has no place in the settings: whatever is put there, only the known fields stay', () => {
  const s = patchSettings(mergeSettings({}), { health: { ai: { provider: 'claude', key: 'sk-made-up', apiKey: 'sk-made-up' } } });
  assert.equal(JSON.stringify(s).includes('sk-made-up'), false);
  assert.deepEqual(Object.keys(s.health.ai).sort(), Object.keys(HEALTH_DEFAULTS.ai).sort());
});

// ---- the backup -----------------------------------------------------------------------------------------------------

const newDb = () => createDb({ name: 'momentum-bike', indexedDB: fakeIndexedDB(), storage: null });

test('the backup carries every log; Merge adds what is missing, Replace takes the file; an older file changes nothing', async () => {
  const db = newDb();
  const health = createHealthStores({ kv: db.kv, now: () => NOW });
  await health.load();
  const none = JSON.parse(toBackupText(await db.exportBackup({ now: NOW })));
  assert.equal('health' in none, false, 'no log, no part');
  for (const [name, e] of Object.entries(SAMPLES)) await health[name].put({ id: `${name}-1`, at: NOW, ...e });
  const text = toBackupText(await db.exportBackup({ now: NOW }));
  assert.deepEqual(Object.keys(JSON.parse(text).health).sort(), Object.keys(SAMPLES).sort());

  const other = newDb();
  const there = createHealthStores({ kv: other.kv, now: () => NOW });
  await there.load();
  await there.water.put({ id: 'mine', at: NOW + 1, ml: 111 });
  await there.water.put({ id: 'water-1', at: NOW, ml: 999 });   // the same entry, changed here
  const merged = await other.importBackup(text, { mode: 'merge' });
  await there.restore(merged.health, 'merge');
  assert.deepEqual(there.water.entries().map((e) => [e.id, e.ml]), [['water-1', 999], ['mine', 111]], 'this phone\'s stays');
  for (const name of Object.keys(SAMPLES).filter((n) => n !== 'water')) {
    assert.deepEqual(there[name].entries(), health[name].entries(), name);
  }
  const replaced = await other.importBackup(text, { mode: 'replace' });
  await there.restore(replaced.health, 'replace');
  assert.deepEqual(there.water.entries(), health.water.entries());

  const old = await other.importBackup(JSON.stringify(none), { mode: 'replace' });   // a file from before 4.0
  await there.restore(old.health, 'replace');
  assert.equal(there.water.entries().length, 1, 'no health part: the logs stay');
});

test('a restore with one unreadable log still brings the others', async () => {
  const kv = fakeKv();
  const health = createHealthStores({ kv, now: () => NOW });
  await health.load();
  await health.restore({ water: { v: 99, entries: [{ id: 'w', at: NOW, ml: 100 }] }, heights: { v: 1,
    entries: [{ id: 'h', at: NOW, who: 'me', cm: 171 }, { id: 'bad', at: NOW, cm: 9999 }] }, unknown: { entries: [] } }, 'replace');
  assert.deepEqual([health.water.entries().length, health.heights.entries().length], [0, 1]);
  await health.restore(null);
  await health.restore('x');
});

// ---- days, age, height ----------------------------------------------------------------------------------------------

test('days: keys, shifts and the clock changes (a 23-hour and a 25-hour day are one day each)', () => {
  assert.equal(D.dayKey(NOW), '2026-12-12');
  assert.equal(D.dayKey(null), null);
  assert.equal(D.shiftDay('2026-03-01', -1), '2026-02-28');
  assert.equal(D.shiftDay('2024-02-28', 1), '2024-02-29');
  assert.equal(D.keyStart('2026-02-30'), null);
  assert.equal(D.keyParts('26-1-1'), null);
  assert.equal((D.keyStart('2026-03-30') - D.keyStart('2026-03-29')) / 3_600_000, 23);
  assert.equal((D.keyStart('2026-10-26') - D.keyStart('2026-10-25')) / 3_600_000, 25);
  assert.equal(D.daysBetween('2026-03-28', '2026-03-31'), 3);
  assert.deepEqual(D.lastDays(new Date(2026, 9, 26, 0, 10).getTime(), 3), ['2026-10-24', '2026-10-25', '2026-10-26']);
  const late = new Date(2026, 9, 25, 23, 59).getTime();
  assert.deepEqual(D.ofDay([{ at: late }, { at: late + 60_000 }], '2026-10-25'), [{ at: late }]);
  assert.deepEqual([...D.byDay([{ at: late }, { at: late + 60_000 }, { at: 'x' }]).keys()], ['2026-10-25', '2026-10-26']);
  assert.equal(D.dayStart(late), D.keyStart('2026-10-25'));
});

test('an entry added to an earlier day keeps the time of day; a streak may still be open today', () => {
  assert.equal(D.momentOn('2026-12-12', NOW), NOW);
  assert.equal(D.momentOn('2026-12-10', NOW), new Date(2026, 11, 10, 18, 30).getTime());
  assert.equal(D.momentOn('nonsense', NOW), NOW);
  const good = new Set(['2026-12-11', '2026-12-10', '2026-12-08']);
  assert.equal(D.dayStreak((k) => good.has(k), '2026-12-12'), 2);
  good.add('2026-12-12');
  assert.equal(D.dayStreak((k) => good.has(k), '2026-12-12'), 3);
  assert.equal(D.dayStreak(() => false, '2026-12-12'), 0);
  assert.equal(D.dayStreak(() => true, '2026-12-12', 5), 5);
});

test('under 18: by the date of birth to the day, by the year alone; without one an adult', () => {
  const born = (birthDate, birthYear = null) => ({ profile: { birthDate, birthYear } });
  assert.equal(isMinor(born('2008-12-13'), NOW), true, '18 tomorrow');
  assert.equal(isMinor(born('2008-12-12'), NOW), false, '18 today');
  assert.equal(isMinor(born(null, 2012), NOW), true);
  assert.equal(isMinor(born(null, 2008), NOW), true, 'the birthday of this year may be to come');
  assert.equal(maybeAdult(born(null, 2008), NOW), true, 'and only its day settles it');
  assert.equal(maybeAdult(born(null, 2012), NOW), false);
  assert.equal(maybeAdult(born('2008-12-12', 2008), NOW), false);
  assert.equal(isMinor(born(null, 2007), NOW), false);
  assert.equal(isMinor(born(null, 1980), NOW), false);
  assert.equal(isMinor(born(null), NOW), false);
  assert.equal(isMinor(null, NOW), false);
});

test("the rider's own latest height becomes the profile's; a family member's and the same one do not", () => {
  const at = (n) => NOW + n;
  const was = { heightCm: 168, heightSet: true };
  const log = [{ id: '1', at: at(0), who: 'me', cm: 170 }, { id: '2', at: at(1), who: 'p1', cm: 140 }];
  assert.deepEqual(profileHeightFromLog(log, [log[1]], was).profile, { heightCm: 170, heightSet: true });
  assert.equal(profileHeightFromLog(log, [log[0]], was), null);
  assert.equal(profileHeightFromLog([log[1]], [], was), null);
  assert.equal(profileHeightFromLog([{ id: '3', at: at(2), who: 'me', cm: 60 }], [], was), null, 'out of the profile\'s range');
  assert.equal(profileHeightFromLog(null, null, was), null);
  assert.match(read('js/app.js'), /ev\.on\('heights',[\s\S]{0,400}profileHeightFromLog/);
});

// ---- the pages ------------------------------------------------------------------------------------------------------

/** A ctx as the tiles read it, with empty logs and the given settings. */
function fakeCtx(settings = {}) {
  const health = createHealthStores({ kv: fakeKv(), now: () => NOW });
  return { settings: mergeSettings(settings), health, weights: { get: () => ({ entries: [] }) }, ai: { ready: () => false },
    library: { get: () => null }, router: { go() {} }, ui: { toast() {} } };
}

test('Today: a tile per tracker, in groups by their first tile; the rider\'s order and what is off', () => {
  assert.deepEqual(Object.keys(TILES).sort(), TODAY_TILES.filter((id) => id !== 'week').sort());
  for (const [id, tile] of Object.entries(TILES)) {
    assert.equal(tile.id, id);
    assert.ok(Object.hasOwn(EN, tile.title), `${id}: ${tile.title}`);
    const feature = featureById(id === 'progress' ? 'history' : id);   // 4.15 (D79): Progress's place is 'history'
    assert.ok(tile.events.length > 0 && tile.icon === feature.icon
      && tile.href === (id === 'friends' ? '#/friends' : feature.href), id);   // 4.12: the tile opens the feed
  }
  const env = { now: NOW, records: [] };
  const groups = (s) => todayGroups(fakeCtx(s), env).map((g) => `${g.group}: ${g.tiles.join(' ')}`);
  assert.deepEqual(groups(), ['move: week progress', 'eat: food water fasting supplements', 'body: weight', 'coach: coach'],
    'height: nobody is growing here');
  assert.deepEqual(groups({ health: { tiles: { order: ['weight', 'water'], off: ['fasting', 'week'] } } }),
    ['body: weight', 'eat: water food supplements', 'move: progress', 'coach: coach']);
  assert.deepEqual(groups({ profile: { birthDate: '2012-02-03' } }),
    ['move: week progress', 'eat: food water fasting supplements', 'body: weight height'], 'a teenager: height, no AI');
  assert.deepEqual(todayTiles({}).map((x) => x.id), [...TODAY_TILES]);
});

test('every tile says something on an empty phone, and never breaks', () => {
  const ctx = fakeCtx({ profile: { birthDate: '2012-02-03' } });
  for (const tile of Object.values(TILES)) {
    const d = tile.data(ctx, { now: NOW, records: [] });
    assert.equal(typeof d.value, 'string', tile.id);
    assert.ok(d.value.length > 0, tile.id);
    if (d.action) assert.ok(typeof d.action.run === 'function' && d.action.label.length > 0 && d.action.icon, tile.id);
    assert.ok(d.share === undefined || d.share === null || (d.share >= 0 && d.share <= 1), tile.id);
  }
});

test('three taps at most: from any page the tab bar, a tab\'s sub-tabs, Today\'s All features; every address is real', () => {
  const tabs = app.TABS.map((t) => t.href);
  const taps = new Map(tabs.map((href) => [href, 1]));
  const reach = (href, n) => { if (!taps.has(href) || taps.get(href) > n) taps.set(href, n); };
  for (const f of FEATURES) reach(f.href, taps.get('#/today') + 1);   // Today › All features
  for (const f of FEATURES.filter((x) => x.sub)) {
    const tab = app.tabFor(app.parseRoute(f.href).route);
    assert.ok(tabs.includes(tab), `${f.id} belongs to a tab`);
    reach(f.href, taps.get(tab) + 1);   // tab › sub-tab
  }
  // 4.0.1 (D63): the row of machines leads from the bike to the treadmill, the rower and the cross-trainer
  assert.deepEqual(['#/ride', '#/machine'].map((href) => [app.parseRoute(href).unknown, app.tabFor(app.parseRoute(href).route)]),
    [[false, '#/workouts'], [false, '#/workouts']]);
  assert.ok(taps.get(featureById('machines').href) + 1 <= 3);
  for (const f of FEATURES) {
    const r = app.parseRoute(f.href);
    assert.equal(r.unknown, false, f.href);
    assert.equal(app.redirectFor(r), null, f.href);
    assert.ok(FEATURE_GROUPS.includes(f.group), f.id);
    assert.ok(Object.hasOwn(EN, f.label), f.label);
    assert.ok(read('index.html').includes(`id="i-${f.icon}"`), `icon ${f.icon}`);
    assert.ok(taps.get(f.href) <= 2, `${f.id}: ${taps.get(f.href)} taps to its page, so at most three to do something there`);
  }
  // each tracker's add sheet opens by its address too (the tiles' buttons, a widget, a reminder)
  for (const id of ['food', 'water', 'supplements', 'fasting', 'weight', 'measures', 'height']) {
    assert.deepEqual(app.parseRoute(`#/${id}?add=1`).query, { add: '1' });
    assert.equal(app.parentHash(app.parseRoute(`#/${id}?add=1`)), `#/${id}`, 'Back closes to the page');
    assert.equal(app.parentHash(app.parseRoute(`#/${id}`)), '#/today');
  }
});

test('a sheet that asks in a sheet of another page comes back, saved or put away, but not when a third one takes its place', () => {
  const sheets = [];
  const ctx = { ui: { sheet: (content, opts) => { sheets.push({ content, opts }); return () => opts.onClose('close'); } } };
  const seen = [];
  const close = andBack(ctx, () => seen.push('back'))('the question', { title: 'Height', onClose: (why) => seen.push(why) });
  assert.deepEqual([sheets[0].content, sheets[0].opts.title], ['the question', 'Height']);
  close();
  for (const why of ['back', 'escape', 'scrim', 'drag', 'replaced']) sheets[0].opts.onClose(why);
  assert.deepEqual(seen, ['close', 'back', 'back', 'back', 'escape', 'back', 'scrim', 'back', 'drag', 'back', 'replaced']);
  // who asks what: the calorie goal (a height, a date of birth, "Already 18?") and the fasting plans
  assert.equal(read('js/ui/food-goal-sheet.js').match(/andBack\(ctx, again\)/g).length, 2);
  assert.match(read('js/ui/food-goal-sheet.js'), /of18\(ctx, again\)/);
  assert.match(read('js/ui/fasting-sheets.js'), /of18\(ctx, \(\) => openFastingSettings\(ctx\)\)/);
});

test('what the rider switched off in Activities leaves All features; the trackers stay', () => {
  const all = FEATURE_GROUPS.flatMap((g) => featuresOf(g, mergeSettings({}))).map((f) => f.id);
  assert.equal(all.length, FEATURES.filter((f) => !f.search).length);   // 4.12: some are found by the search only
  const lean = mergeSettings({ activities: { bike: false, machines: false, yoga: false } });
  const move = featuresOf('move', lean).map((f) => f.id);
  for (const id of ['machines', 'yoga']) assert.equal(move.includes(id), false, id);
  for (const one of ['bike', 'machines']) {   // 4.0.1 (D63): one place, there while either is on
    assert.ok(featuresOf('move', mergeSettings({ activities: { [one]: false } })).some((f) => f.id === 'machines'), one);
  }
  assert.equal(featureById('bike'), null);
  assert.deepEqual(featuresOf('eat', lean).map((f) => f.id), ['food', 'water', 'fasting', 'supplements']);
});

test('every tracker has its page, its tile, its styles and its texts in three languages, all kept offline', () => {
  const sw = read('sw.js');
  const html = read('index.html');
  const prefix = { food: 'food', water: 'water', fasting: 'fast', supplements: 'supp', height: 'height', coach: 'ai' };
  for (const [id, pre] of Object.entries(prefix)) {
    for (const path of [`js/ui/views/${id}.js`, `js/ui/tiles/${id}-tile.js`, `css/${id}.css`]) {
      assert.ok(existsSync(new URL(`../${path}`, import.meta.url)), path);
      assert.ok(sw.includes(`'./${path}'`), `${path} in PRECACHE`);
    }
    assert.ok(html.includes(`css/${id}.css`), `css/${id}.css linked`);
    for (const lang of ['en', 'fr', 'de']) {
      const src = read(`js/i18n/${lang}.js`);
      const block = src.split(`// ---- 4.0 ${id}: `)[1]?.split(`// ---- end 4.0 ${id} ----`)[0];
      assert.ok(block !== undefined, `${lang}: the ${id} block`);
      const keys = [...block.matchAll(/^ {2}'([^']+)':/gm)].map((m) => m[1]);
      for (const key of keys) assert.ok(key.startsWith(`${pre}.`), `${lang} ${key} in the ${id} block`);
    }
  }
});

// ---- Progress: the week's health --------------------------------------------------------------------------------------

/** NOW is Saturday 12 December 2026; a time of that week's day `d` (0 Monday … 6 Sunday). */
const inWeek = (d, hh, mm = 0) => new Date(2026, 11, 7 + d, hh, mm).getTime();

test('a week of health: reached, partly, nothing, not due, ahead; only the trackers used that week', () => {
  const sup = { id: 's1', at: inWeek(1, 9), name: 'Vitamin D', dose: 10, unit: 'µg', times: ['08:00', '20:00'], days: [2, 3, 5], off: false };
  const dose = (d, time, skipped = false) => ({ id: `d${d}${time}`, at: inWeek(d, 8), sid: 's1', day: D.dayKey(inWeek(d, 8)), time, skipped });
  const logs = {
    food: [{ id: 'f1', at: inWeek(0, 12) }, { id: 'f2', at: inWeek(0, 19) }],
    water: [{ id: 'w1', at: inWeek(0, 9), ml: 2000 }, { id: 'w2', at: inWeek(1, 9), ml: 500 }],
    // ended on Tuesday, long enough; ended on Wednesday, too short; one running since 1:00 today, past its goal
    fasts: [{ id: 'a1', at: inWeek(0, 19), end: inWeek(1, 11), goalH: 16 }, { id: 'a2', at: inWeek(1, 20), end: inWeek(2, 8), goalH: 16 },
      { id: 'a3', at: inWeek(5, 1), end: null, goalH: 16 }],
    supplements: [sup],
    doses: [dose(1, '08:00'), dose(1, '20:00'), dose(2, '08:00'), dose(2, '20:00', true)],
  };
  const settings = mergeSettings({ health: { water: { goalMl: 2000 }, fasting: { days: ['MO', 'TU', 'WE', 'FR', 'SA'] } } });
  const rows = healthWeek({ settings, logs, weights: [], week: '2026-12-07', now: NOW });
  const states = Object.fromEntries(rows.map((r) => [r.id, r.days.map((d) => d.state)]));
  assert.deepEqual(rows.map((r) => r.id), ['food', 'water', 'fasting', 'supplements'], 'no weigh-in: no row for the weight');
  assert.deepEqual(states.food, ['met', 'none', 'none', 'none', 'none', 'none', 'ahead']);
  assert.deepEqual(states.water, ['met', 'some', 'none', 'none', 'none', 'none', 'ahead']);
  assert.deepEqual(states.fasting, ['none', 'met', 'some', 'off', 'none', 'met', 'ahead'], 'the day a fast ends; Thursday has none planned');
  assert.deepEqual(states.supplements, ['off', 'met', 'some', 'off', 'none', 'off', 'ahead'], 'on the list since Tuesday; Tue, Wed and Fri');
  assert.deepEqual(rows.map((r) => [r.met, r.of]), [[1, 6], [1, 6], [2, 5], [1, 3]]);
  const ride = { id: 'r', startedAt: inWeek(0, 17), summary: { movingSec: 3600 } };   // an hour's ride asks for 500 ml more
  assert.equal(healthWeek({ settings, logs, weights: [], records: [ride], week: '2026-12-07', now: NOW })[1].days[0].state, 'some');
  assert.deepEqual(healthWeek({ settings, logs, weights: [], week: '2026-11-30', now: NOW }), [], 'a week without anything');
  assert.deepEqual(healthWeek({ settings, logs: {}, weights: [{ id: 'k', at: NOW, kg: 70 }], week: '2026-12-07', now: NOW })
    .map((r) => [r.id, r.met]), [['weight', 1]]);
});

test("the week's Monday, the first week with an entry, and a week in words", () => {
  assert.deepEqual(['2026-12-07', '2026-12-12', '2026-12-13', '2027-01-01'].map(mondayOf),
    ['2026-12-07', '2026-12-07', '2026-12-07', '2026-12-28']);
  assert.equal(mondayOf('2026-02-30'), null);
  assert.equal(firstHealthWeek({}), null);
  assert.equal(firstHealthWeek({ logs: { water: [{ at: NOW }], doses: [{ at: inWeek(-9, 8) }] }, weights: [] }), '2026-11-23');
  assert.equal(weekName('2026-12-07', NOW), EN['week.title']);
  assert.equal(weekName('2026-11-30', NOW), EN['hist.week.last']);
  assert.match(weekName('2026-11-23', NOW), /23.*29/);
});

test("the week's health: every row is a place of the app, on the Progress page, kept offline", () => {
  for (const id of HEALTH_WEEK_ROWS) assert.ok(featureById(id)?.href, id);
  assert.match(read('js/ui/views/history.js'), /class: 'stack prog-side' \}, this\.healthWeek\.el, this\.statsRow\(\)\)/);
  for (const file of ['js/core/health-week.js', 'js/ui/health-week.js']) assert.ok(read('sw.js').includes(`'./${file}'`), file);
});

/** Just enough of a page for h(): elements that keep their attributes, children and listeners. */
class El {
  constructor(tag) { Object.assign(this, { tag, nodeType: 1, attrs: {}, dataset: {}, children: [], on: {}, value: '', disabled: false, clicks: 0 }); }
  setAttribute(k, v) { this.attrs[k] = v; }
  append(...els) { this.children.push(...els); }
  appendChild(el) { this.children.push(el); return el; }
  addEventListener(type, fn) { this.on[type] = fn; }
  click() { this.clicks += 1; this.on.click?.(); }
  set textContent(v) { this.children = [v]; }
  get textContent() { return this.children.map((c) => c.textContent ?? c).join(''); }
  all(tag) { return this.children.flatMap((c) => (c instanceof El ? [...(c.tag === tag ? [c] : []), ...c.all(tag)] : [])); }
}

test('photoButtons: a phone and the Android app (1.5.0) take a photo or choose one, a computer and an older app only choose', () => {
  const before = { document: globalThis.document, matchMedia: globalThis.matchMedia };
  const build = (phone, ctx = {}) => {
    globalThis.document = { createElement: (tag) => new El(tag), createElementNS: (ns, tag) => new El(tag),
      createTextNode: (text) => Object.assign(new El('#text'), { nodeType: 3, children: [text] }) };
    globalThis.matchMedia = () => ({ matches: phone });
    const got = [];
    const p = photoButtons(ctx, { fk: 'x', label: 'Add a photo', take: 'Take a photo', onPhoto: (file) => got.push(file) });
    return { p, got, buttons: p.el.all('button'), inputs: p.el.all('input') };
  };
  try {
    const phone = build(true);
    assert.deepEqual(phone.buttons.map((b) => b.textContent), ['Take a photo', '']);
    assert.equal(phone.buttons[1].attrs['aria-label'], EN['trk.photo.pick'], 'the small button has only its icon: it needs a name');
    assert.deepEqual(phone.inputs.map((i) => i.attrs.capture ?? null), ['environment', null], 'the camera, then the gallery');
    phone.buttons[1].click();
    assert.deepEqual(phone.inputs.map((i) => i.clicks), [0, 1], 'each button opens its own');
    phone.inputs[0].on.change();   // the camera was left without a photo
    assert.deepEqual(phone.got, []);
    Object.assign(phone.inputs[0], { files: ['shot.jpg'], value: 'shot.jpg' }).on.change();
    assert.deepEqual(phone.got, ['shot.jpg']);
    assert.equal(phone.inputs[0].value, '', 'the same photo can be chosen again');
    phone.p.say('Another photo');
    assert.equal(phone.buttons[0].textContent, 'Another photo');
    phone.p.say(null);
    assert.equal(phone.buttons[0].textContent, 'Take a photo');
    phone.p.busy(true);
    assert.ok(phone.buttons.every((b) => b.disabled));
    const app = build(true, { native: {}, phone: { canPhoto: () => true } });
    assert.deepEqual(app.inputs.map((i) => i.attrs.capture ?? null), ['environment', null]);
    for (const { buttons, inputs } of [build(false), build(true, { native: {} }), build(true, { native: {}, phone: { canPhoto: () => false } })]) {
      assert.deepEqual(buttons.map((b) => b.textContent), ['Add a photo']);
      assert.deepEqual(inputs.map((i) => i.attrs.capture ?? null), [null]);
    }
  } finally {
    Object.assign(globalThis, before);
  }
});

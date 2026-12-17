// 4.17.1, C13 and W5: fast after two years, too (one read of every ride for the whole app, dates made by kept formatters, a
// log's texts only for its rows) and updates that download only what changed (sw.js HASHES, tools/release/hashes.mjs).
// Everything here is made up. Run: node --test tests/c-speed-4-17-1.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { createHash, webcrypto } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { fakeIndexedDB } from './fakes/fake-idb.mjs';
import { createDb } from '../js/data/db.js';
import { repairStrengthRecords } from '../js/data/strength-repair.js';
import { dateFormat, fmtClock, fmtDate, fmtDayLabel } from '../js/core/format.js';
import { mergeSettings } from '../js/core/settings.js';
import { logRows } from '../js/ui/views/weight.js';
import { generateRides } from '../dev/seed.js';
import * as metrics from '../js/ride/metrics.js';
import * as activity from '../js/core/activity.js';
import * as challenge from '../js/core/challenge.js';
import { badgeBoard, badgesOfRide } from '../js/ride/badges.js';
import { coachPick } from '../js/ride/coach.js';
import { compareRide, similarRide } from '../js/ride/compare.js';
import { raceDistances, recentGhosts } from '../js/ride/ghost.js';
import { reviewYears, yearReview, yearStrength } from '../js/ride/year-review.js';
import { strengthDaysThisWeek } from '../js/train/strength-week.js';
import { lastSets, strengthAchievements } from '../js/train/strength-records.js';
import { exerciseHistory, strengthRecords, strengthWeeks } from '../js/train/strength-progress.js';
import { COMMAND, hashOf, shellFiles, withHashes } from '../tools/release/hashes.mjs';

const ROOT = new URL('../', import.meta.url);
const read = (rel) => readFileSync(new URL(rel, ROOT), 'utf8');
const T = new Date(2026, 5, 10, 18).getTime();
const DAY = 86_400_000;
const ride = (id, at = T) => ({ id, startedAt: at, endedAt: at + 1_800_000, name: `Ride ${id}`, notes: '', rpe: null, source: 'bike',
  summary: { movingSec: 1800, elapsedSec: 1800, distanceM: 9000, kcal: 150 }, laps: [], schema: 2 });
const workout = (id, at) => ({ id, kind: 'strength', startedAt: at, endedAt: at + 900_000, name: null, notes: '', rpe: 5, source: 'timer',
  summary: { movingSec: 900, elapsedSec: 900, workSec: 300, restSec: 300, sets: 2, reps: 24, volumeKg: 192 }, laps: [], achievements: [], schema: 3,
  strength: { v: 1, workout: { id: 'st-x', name: 'Made up', blocks: [] }, totals: { activeSec: 900, workSec: 300 },
    sets: [1, 2].map((set) => ({ ex: 'squat', block: 'b1', item: 'i1', round: 1, set, sets: 2, mode: 'reps', target: { reps: 12, kg: 8 }, reps: 12, sec: 30, kg: 8, status: 'done', t0: set * 90, t1: set * 90 + 30, rest: 45, restPlan: 45 })) } });
const STREAMS = { t: [0, 1], power: [100, 101], cadence: [70, 71], speed: [20, 20], hr: [120, 121], distance: [5, 10], kcal: [0.1, 0.2], resistance: [null, null] };

/** A database that counts how often every ride is read. */
function open(name = 'c-speed', opts = {}) {
  const idb = opts.idb ?? fakeIndexedDB();
  const counted = { open(...a) {
    const req = idb.open(...a);
    return new Proxy(req, { get: (o, k) => (k === 'result' && o.result ? watch(o.result) : Reflect.get(o, k)), set: (o, k, v) => Reflect.set(o, k, v) });
  } };
  let reads = 0;
  const watched = new WeakMap();
  const watch = (db) => {
    if (!watched.has(db)) {
      watched.set(db, db);
      const make = db.transaction.bind(db);
      db.transaction = (names, mode, ...more) => {
        if (mode === 'readonly' && names.length === 1 && names[0] === 'rides') reads += 1;
        return make(names, mode, ...more);
      };
    }
    return db;
  };
  return { idb, db: createDb({ name, indexedDB: counted, storage: null, track: true, now: () => T }), get reads() { return reads; } };
}
const ids = (list) => list.map((r) => r.id);

// ---- perf-2: one read of every ride ---------------------------------------------------------------------------------

test('every ride is read once for everybody, and each gets a list of its own', async () => {
  const d = open();
  await d.db.rides.putMany([ride('a', T), ride('b', T + DAY), ride('c', T + 2 * DAY)]);
  const [one, two] = await Promise.all([d.db.rides.list(), d.db.rides.list()]);
  assert.equal(d.reads, 1, 'two at the same time');
  one.reverse();
  one.length = 1;
  assert.deepEqual(ids(two), ['c', 'b', 'a']);
  assert.deepEqual(ids(await d.db.rides.list()), ['c', 'b', 'a'], 'sorted and cut by one, whole for the next');
  assert.equal(d.reads, 1);
});

/** Every way something is written to the rides store. @type {Record<string, (db: object) => Promise<unknown>>} */
const WRITERS = {
  put: (db) => db.rides.put(ride('n', T + 5 * DAY)),
  'put with streams': (db) => db.rides.put(ride('n', T + 5 * DAY), STREAMS),
  delete: (db) => db.rides.delete('a'),
  deleteMany: (db) => db.rides.deleteMany(['a', 'b']),
  update: (db) => db.rides.update('a', { name: 'Another name', notes: 'a note', rpe: 7 }),
  updateAll: (db) => db.rides.updateAll((all) => all.map((r) => [r.id, { combo: { id: 'c1' } }])),
  rewrite: (db) => db.rides.rewrite('a', (r) => ({ ride: { ...r, summary: { ...r.summary, kcal: 1 } } })),
  putMany: (db) => db.rides.putMany([ride('a', T + DAY / 2), ride('n', T + 5 * DAY)]),
  'sync.apply': (db) => db.sync.apply([{ kind: 'ride', id: 'a', deleted: true }, { kind: 'ride', id: 'n', data: ride('n') }], () => true),
  'a merged backup': (db) => db.importBackup({ app: 'momentum', schema: 2, rides: [ride('n')], streams: {} }),
  'a backup that replaces': (db) => db.importBackup({ app: 'momentum', schema: 2, rides: [ride('n')], streams: {} }, { mode: 'replace' }),
  'delete all': (db) => db.clearAll(),
};

test('every writer drops the list, so the next one who asks sees what is stored', async () => {
  for (const [name, write] of Object.entries(WRITERS)) {
    const d = open(name);
    await d.db.rides.putMany([ride('a'), ride('b', T + DAY)], { a: STREAMS });
    const before = await d.db.rides.list();
    const copy = structuredClone(before);
    await write(d.db);
    const after = await d.db.rides.list();
    assert.notDeepEqual(after, before, `${name} is seen`);
    assert.deepEqual(before, copy, `${name} leaves the list somebody holds as it is`);
    assert.deepEqual(after, await open(name, { idb: d.idb }).db.rides.list(), `${name}: as a new start reads it`);
  }
});

test('no other way leads to the rides store: one gate opens transactions, and no other file has the database', () => {
  const db = read('js/data/db.js').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');
  assert.equal(db.match(/\.transaction\(/g).length, 2, 'both in begin()');
  assert.equal(db.match(/\bbegin\(/g).length, 2, 'begin() and its one caller, run()');
  const api = createDb({ name: 'x', indexedDB: fakeIndexedDB(), storage: null });
  const writers = ['put', 'delete', 'deleteMany', 'update', 'updateAll', 'rewrite', 'putMany'];
  assert.deepEqual(Object.keys(api.rides).sort(), [...writers, 'get', 'list', 'count'].sort(), 'a new writer comes into WRITERS here, too');
  for (const w of writers) assert.ok(WRITERS[w], w);
  const files = (dir) => readdirSync(new URL(dir, ROOT), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(`${dir}${e.name}/`) : [`${dir}${e.name}`]));
  const others = files('js/').filter((f) => f.endsWith('.js') && f !== 'js/data/db.js' && /indexedDB|objectStore\(/.test(read(f)));
  assert.deepEqual(others, []);
});

test('a write that fails half-way drops the list, too, and so does a read that failed', async () => {
  const d = open();
  await d.db.rides.put(ride('a'));
  await d.db.rides.list();
  assert.equal(d.reads, 1);
  await assert.rejects(d.db.rides.rewrite('a', () => { throw new Error('half-way'); }), /half-way/);
  assert.deepEqual(ids(await d.db.rides.list()), ['a']);
  assert.equal(d.reads, 2, 'read again');
  let broken = true;
  const idb = fakeIndexedDB();
  const db = createDb({ name: 'b', storage: null, indexedDB: { open: (...a) => { if (broken) throw new Error('no storage'); return idb.open(...a); } } });
  await assert.rejects(db.rides.list());
  broken = false;
  assert.deepEqual(await db.rides.list(), [], 'the next one asks again');
});

test('a list that began before or during a write is not kept for those who ask after it', async () => {
  const d = open();
  await d.db.rides.put(ride('a'));
  const early = d.db.rides.list();
  const write = d.db.rides.put(ride('b', T + DAY));
  const during = d.db.rides.list();
  await write;
  assert.deepEqual(ids(await d.db.rides.list()), ['b', 'a']);
  assert.ok(ids(await early).includes('a') && ids(await during).includes('a'));
  assert.deepEqual(ids(await d.db.rides.list()), ['b', 'a'], 'also once the early ones are in');
});

test('a second database (?db=) has its own list; a closed connection forgets its own', async () => {
  const idb = fakeIndexedDB();
  const one = open('one', { idb }), two = open('two', { idb });
  await one.db.rides.put(ride('a'));
  assert.deepEqual(ids(await one.db.rides.list()), ['a']);
  assert.deepEqual(await two.db.rides.list(), []);
  await one.db.close();
  await one.db.rides.list();
  assert.equal(one.reads, 2);
});

test('who reads the list changes no record in it', async () => {
  const freeze = (v) => { if (v && typeof v === 'object' && !Object.isFrozen(v)) { Object.values(v).forEach(freeze); Object.freeze(v); } return v; };
  const now = T + 40 * DAY;
  const rides = generateRides({ seed: 5, count: 8, weeks: 5, now }).rides.map((x) => x.ride ?? x);
  const list = freeze([...rides, ...[1, 2, 8, 9].map((d) => workout(`w${d}`, now - d * DAY))].sort((a, b) => b.startedAt - a.startedAt));
  const bike = freeze(list.filter(activity.isRide)), lifts = freeze(list.filter(activity.isStrength));
  const settings = freeze(mergeSettings({}));
  const year = new Date(now).getFullYear();
  // modules are strict: a write to a frozen record throws. The pages walk over frozen rides in tools/look/check.mjs
  const walk = { records: () => metrics.records(bike, { now }), bests: () => metrics.liveBests(bike), week: () => metrics.weekProgress(list, 150, now),
    streak: () => metrics.streak(list, now), eftp: () => metrics.eftp(bike, { now }), load: () => metrics.trainingLoad(list, 90, now), totals: () => metrics.periodTotals(list, 'week', { now }),
    achievements: () => metrics.achievements(bike[0], bike.slice(1), settings, { now }), ranks: () => metrics.effortRanks(bike[0], bike),
    count: () => activity.activityCount(list), days: () => activity.strengthDayKeys(list, { now }), challenge: () => challenge.challengeOverview(list, { now }),
    workouts: () => challenge.workoutChallengeOverview(list, { now }), badges: () => badgeBoard(list, { now }), badgesOf: () => badgesOfRide(list, bike[0].id),
    coach: () => coachPick({ rides: list, settings, now }), compare: () => [similarRide(bike[0], bike), compareRide(bike[0], bike)], race: () => [recentGhosts(bike), raceDistances(bike)],
    years: () => [reviewYears(list, { now }), yearReview(bike, year, { now }), yearStrength(list, year)], strength: () => strengthDaysThisWeek(list, { now }),
    sets: () => lastSets(lifts, ['squat']), prs: () => strengthAchievements(lifts[0], lifts.slice(1)), history: () => [exerciseHistory(lifts, 'squat'), strengthRecords(lifts), strengthWeeks(lifts, { now })] };
  for (const [name, run] of Object.entries(walk)) assert.doesNotThrow(run, name);
  const db = { rides: { list: async () => [...list], rewrite: async (id, fn) => fn(list.find((r) => r.id === id), null) } };
  await metrics.cleanSavedGripRides(db, { onError: (err) => { throw err; } });
  await repairStrengthRecords({ db, settings }, { onError: (err) => { throw err; } });
});

// ---- perf-3: dates --------------------------------------------------------------------------------------------------

test('a date formatter is made once per language and options', () => {
  const opts = { weekday: 'short', day: 'numeric', month: 'short' };
  assert.equal(dateFormat('fr-FR', opts), dateFormat('fr-FR', { ...opts }));
  assert.notEqual(dateFormat('fr-FR', opts), dateFormat('de-DE', opts));
  assert.notEqual(dateFormat('fr-FR', opts), dateFormat('fr-FR', { ...opts, year: 'numeric' }));
  for (const at of [T, T + 100 * DAY]) {
    assert.equal(fmtClock(at), new Intl.DateTimeFormat(undefined, { timeStyle: 'short' }).format(at));
    assert.equal(fmtDate(at, 'long'), new Intl.DateTimeFormat(undefined, { dateStyle: 'long' }).format(at));
    assert.equal(fmtDayLabel(at, at + 5 * DAY), new Intl.DateTimeFormat(undefined, opts).format(at));
  }
});

test('a phone that travels gets the new place\'s time', () => {
  const was = process.env.TZ;
  const at = Date.UTC(2026, 5, 10, 12);
  const clock = () => dateFormat('en-GB', { timeStyle: 'short' }).format(at);
  try {
    process.env.TZ = 'Europe/Berlin';
    assert.equal(clock(), '14:00');
    process.env.TZ = 'America/New_York';
    assert.equal(clock(), '08:00');
    process.env.TZ = 'Africa/Lagos';   // Berlin's winter, not its summer
    assert.equal(clock(), '13:00');
  } finally {
    if (was === undefined) delete process.env.TZ;
    else process.env.TZ = was;
  }
});

test('the weight log makes texts for the rows it shows, the same ones as before', () => {
  const rec = { entries: Array.from({ length: 30 }, (_, i) => ({ id: `w${i}`, at: T + i * DAY, kg: i % 7 === 3 ? null : 80 - i / 10, waistCm: i % 7 === 3 ? 90 : null })) };
  const all = logRows(rec, 'metric', T + 40 * DAY);
  assert.equal(all.length, 30);
  assert.deepEqual(logRows(rec, 'metric', T + 40 * DAY, 10), all.slice(0, 10), 'also the change from the weigh-in before the first row');
  assert.deepEqual(logRows({ entries: [] }, 'metric', T, 10), []);
});

// ---- W5: updates ----------------------------------------------------------------------------------------------------

const SW = read('sw.js').replace(/\r\n/g, '\n');
const FILES = shellFiles(SW);
const VERSION = /const VERSION = '([^']+)'/.exec(SW)[1];
const CACHE = `momentum-shell-${VERSION}`;
const PART = 'momentum-shell-part';
const OLD = 'momentum-shell-0.0.1';
const url = (path) => new URL(path, 'https://example.test/app/').href;

test('the list in sw.js fits the files', () => {
  const now = withHashes(SW, (f) => readFileSync(new URL(f, ROOT)));
  assert.ok(now === SW, `a file of the app changed since its list was written: run "${COMMAND}" and commit sw.js`);
});

test('the list: one word per file in their order, the plans file free, CRLF counts as LF', () => {
  const words = /const HASHES = `\n([\s\S]*?)\n`/.exec(SW)[1].split(/\s+/);
  assert.equal(words.length, FILES.length);
  FILES.forEach((f, i) => assert.match(words[i], f.startsWith('./config/') ? /^-$/ : /^[\w+/]{12}$/, f));
  assert.ok(FILES.includes('./config/plans.json'), 'which may go out without a release');
  assert.equal(hashOf(Buffer.from('a\r\nb\r\n')), hashOf(Buffer.from('a\nb\n')));
  assert.equal(hashOf(Buffer.from('a')), createHash('sha256').update('a').digest('base64').slice(0, 12));
});

/** sw.js with made-up files ("new <path>"), their list, caches and a network that can fail. */
function worker({ host = 'example.test', old = {}, part = {}, net = () => undefined, crypto = webcrypto, break: breaks = {} } = {}) {
  const body = (path) => `new ${path}`;
  const code = withHashes(SW, (f) => Buffer.from(body(f === 'index.html' ? './index.html' : `./${f}`)));
  const asked = [], on = {}, stores = new Map();
  const bytes = (s) => new TextEncoder().encode(s);
  const fill = (name, files) => stores.set(name, new Map(Object.entries(files).map(([p, s]) => [url(p), new Response(bytes(s))])));
  if (Object.keys(old).length) fill(OLD, old);
  if (Object.keys(part).length) fill(PART, part);
  const cache = (name) => ({
    async match(u) { breaks.match?.(name, u); return stores.get(name)?.get(String(u))?.clone(); },
    async put(u, r) { breaks.put?.(name, u); if (!stores.has(name)) stores.set(name, new Map()); stores.get(name).set(String(u), new Response(await r.arrayBuffer())); },
  });
  const caches = { keys: async () => { breaks.keys?.(); return [...stores.keys()]; }, open: async (n) => { breaks.open?.(n); if (!stores.has(n)) stores.set(n, new Map()); return cache(n); }, delete: async (n) => stores.delete(n), match: async () => undefined };
  const fetch = async (req) => {
    const u = new URL(req.url), rel = `./${u.pathname.slice('/app/'.length)}`;
    asked.push(rel + (u.searchParams.has('again') ? ` again ${u.searchParams.get('again')}` : ''));
    const s = net(rel, Number(u.searchParams.get('again') ?? 0));
    if (s === null) throw new TypeError('Failed to fetch');
    return new Response(bytes(s ?? body(rel === './' ? './index.html' : rel)));
  };
  const self = { location: new URL(`https://${host}/app/sw.js`), addEventListener: (type, fn) => { on[type] = fn; }, clients: { claim: async () => {} } };
  class Request { constructor(u) { this.url = String(u).replace(host, 'example.test'); } }
  vm.runInContext(code, vm.createContext({ self, caches: Object.fromEntries(Object.entries(caches)), fetch, Request, URL, crypto, btoa, Uint8Array, ArrayBuffer, setTimeout: (f) => setImmediate(f), console: { warn() {} } }));
  const run = async (type) => { let p; on[type]({ waitUntil: (x) => { p = x; } }); return p.then(() => 'ok', (err) => err.message); };
  const text = async (path, name = CACHE) => stores.get(name)?.get(url(path).replace('example.test', host))?.clone().text();
  return { install: () => run('install'), activate: () => run('activate'), asked, stores, text, body };
}
const before = (changed = [], gone = []) => Object.fromEntries(FILES.filter((f) => !gone.includes(f)).map((f) => [f, changed.includes(f) ? `old ${f}` : `new ${f === './' ? './index.html' : f}`]));
const CHANGED = ['./js/app.js', './css/app.css', './js/ui/views/year.js'];
const YEAR = './js/ui/views/year.js', PLANS = './config/plans.json';
/** The new cache holds every file of this version, and nothing is left of the try. */
async function complete(w, label) {
  assert.equal(w.stores.get(CACHE)?.size, FILES.length, label);
  for (const f of FILES) assert.equal(await w.text(f), w.body(f === './' ? './index.html' : f), `${label}: ${f}`);
  assert.ok(!w.stores.has(PART), `${label}: the kept downloads are gone`);
}

test('an update asks only for the files that changed, and for the plans file', async () => {
  const w = worker({ old: before(CHANGED) });
  assert.equal(await w.install(), 'ok');
  assert.deepEqual([...w.asked].sort(), [...CHANGED, PLANS].sort());
  await complete(w, 'three changed');
  assert.equal(w.stores.get(OLD).size, FILES.length, 'the old one stays until the new one starts');
  assert.equal(await w.activate(), 'ok');
  assert.deepEqual([...w.stores.keys()], [CACHE]);
});

test('a file that comes empty, cut or old is known and asked for again, that one alone', async () => {
  for (const bad of ['', 'new ./js/ui', `old ${YEAR}`, null]) {
    const w = worker({ old: before(CHANGED), net: (f, again) => (f === YEAR && again < 2 ? bad : undefined) });
    assert.equal(await w.install(), 'ok', String(bad));
    assert.deepEqual(w.asked.filter((x) => x.startsWith(YEAR)), [YEAR, `${YEAR} again 1`, `${YEAR} again 2`]);
    assert.equal(w.asked.length, CHANGED.length + 1 + 2);
    await complete(w, String(bad));
  }
});

test('one that never comes: the old version stays, the good downloads wait for the next try', async () => {
  let server = 'old';
  const w = worker({ old: before(CHANGED), net: (f) => (f === YEAR && server === 'old' ? `old ${YEAR}` : undefined) });
  assert.equal(await w.install(), `[sw] app shell incomplete: ${YEAR}`);
  assert.deepEqual([...w.stores.keys()].sort(), [OLD, PART]);
  assert.deepEqual([...w.stores.get(PART).keys()].sort(), [url('./css/app.css'), url('./js/app.js')]);
  w.asked.length = 0;
  server = 'new';
  assert.equal(await w.install(), 'ok');
  assert.deepEqual([...w.asked].sort(), [PLANS, YEAR], 'only what was missing');
  await complete(w, 'the next try');
  const left = worker({ part: { './js/app.js': 'x' } });
  await left.activate();
  assert.equal(left.stores.size, 0, 'what a try left goes with the older caches');
});

test('an old cache with holes, wrong or unreadable files; none at all', async () => {
  const gone = ['./js/core/day.js', './index.html'];
  let w = worker({ old: { ...before([], gone), './js/core/water.js': '' } });
  assert.equal(await w.install(), 'ok');
  assert.deepEqual([...w.asked].sort(), [...gone, './js/core/water.js', PLANS].sort());
  await complete(w, 'holes');
  w = worker({ old: before(), break: { match: (_, u) => { if (u.endsWith('/day.js')) throw new Error('cannot be read'); } } });
  assert.equal(await w.install(), 'ok');
  assert.deepEqual([...w.asked].sort(), [PLANS, './js/core/day.js'].sort());
  w = worker();
  assert.equal(await w.install(), 'ok');
  assert.equal(w.asked.length, FILES.length, 'a first install downloads everything');
  await complete(w, 'first install');
});

test('whatever breaks in the new part, the update ends with the plain download of everything', async () => {
  const once = (fn) => { let left = 1; return (...a) => { if (left && fn(...a)) { left = 0; throw new Error('broken'); } }; };
  const cases = { 'no crypto': { crypto: null }, 'no digest': { crypto: { subtle: { digest: async () => { throw new Error('no'); } } } },
    'caches.keys': { break: { keys: once(() => true) } }, 'caches.open': { break: { open: once(() => true) } },
    'the place for kept downloads': { break: { open: (n) => { if (n === PART) throw new Error('broken'); } } },
    'the storing at the end': { break: { put: once((name) => name === CACHE) } } };
  for (const [name, o] of Object.entries(cases)) {
    const w = worker({ old: before(CHANGED), ...o });
    assert.equal(await w.install(), 'ok', name);
    assert.ok(w.asked.length >= FILES.length, `${name}: ${w.asked.length} asked`);
    assert.equal(w.stores.get(CACHE).size, FILES.length, name);
  }
  // that plain download is checked, too: a storing fault and a server that still sends an old file, both at once
  let sent = 0;
  const both = worker({ old: before(CHANGED), break: { put: once((name) => name === CACHE) }, net: (f) => (f === './js/app.js' && (sent += 1) === 2 ? 'old ./js/app.js' : undefined) });
  assert.equal(await both.install(), 'ok');
  assert.deepEqual(both.asked.filter((x) => x.startsWith('./js/app.js')), ['./js/app.js', './js/app.js', './js/app.js again 1']);
  assert.equal(await both.text('./js/app.js'), 'new ./js/app.js');
  const full = worker({ old: before(CHANGED), break: { put: (name) => { if (name === PART) throw new Error('full'); } } });
  assert.equal(await full.install(), 'ok', 'no room to keep the downloads: no harm');
  assert.equal(full.asked.length, CHANGED.length + 1);
});

test('on this computer (localhost) files change without a new list: everything is downloaded, nothing compared', async () => {
  for (const host of ['localhost', '127.0.0.1', '[::1]']) {
    const w = worker({ host, old: before(), net: (f) => (f === YEAR ? 'changed on disk' : undefined) });
    assert.equal(await w.install(), 'ok', host);
    assert.equal(w.asked.length, FILES.length);
    assert.equal(await w.text(YEAR), 'changed on disk');
  }
  const named = worker({ host: 'momentum.localhost' });   // to try the real way on this computer (tools/release/README.md)
  assert.match(SW, /const LOCAL = \/\^\(localhost\|/);
  assert.ok(named);
});

test('the boot watchdog and the version in Settings know the new cache name', async () => {
  const { newerVersion } = await import('../js/core/app-update.js');
  assert.ok(PART.startsWith(/var CACHE_PREFIX = '([^']+)'/.exec(read('index.html'))[1]), 'Reload on "Momentum couldn\'t start" deletes it');
  assert.equal(newerVersion([CACHE, PART], VERSION), null, 'it is no newer version');
  assert.match(SW, /const PART_CACHE = `\$\{CACHE_PREFIX\}part`;/);
});

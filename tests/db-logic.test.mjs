// Unit tests for js/data/db.js (run: node --test tests/db-logic.test.mjs): the pure backup helpers
// (validateBackup, parseBackup, mergeBackup, toDbError) and the IndexedDB code paths, driven through
// createDb() against a small in-memory IndexedDB fake (requests resolve on later tasks, transactions
// auto-commit when idle and roll back on abort, like the real thing).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as dbModule from '../js/data/db.js';
import {
  DbError, toDbError, validateBackup, parseBackup, mergeBackup, createDb, DB_NAME, DB_VERSION,
  BACKUP_APPS, BACKUP_SCHEMAS,
} from '../js/data/db.js';
import { buildBackup, toBackupText } from '../js/data/export.js';

// ---- fixtures -----------------------------------------------------------------------------------

const ride = (n, extra = {}) => ({
  id: `r${n}`, startedAt: n, endedAt: n + 60000, name: `Ride ${n}`, notes: '', rpe: null, source: 'bike',
  device: { name: 'TEB6', protocol: 'ftms' }, summary: { movingSec: 60 }, laps: [], schema: 2, ...extra,
});

const series = (len, fn) => Array.from({ length: len }, (_, i) => fn(i));
const streamsOf = (len = 3) => ({
  t: series(len, (i) => i), power: series(len, () => 100), cadence: series(len, () => 80),
  speed: series(len, () => 25), hr: series(len, () => null), distance: series(len, (i) => i * 7),
  kcal: series(len, (i) => i * 0.1), resistance: series(len, () => 8),
});

const backupObj = (overrides = {}) => ({
  app: 'momentum', schema: 2, exportedAt: 1700000000000, settings: { version: 2, units: 'metric' },
  rides: [ride(1000), ride(2000)], streams: { r1000: streamsOf(), r2000: streamsOf(4) }, ...overrides,
});

const notABackup = (reason) => (err) => {
  assert.ok(err instanceof DbError, 'DbError');
  assert.equal(err.code, 'not-a-backup');
  if (reason) assert.equal(err.reason, reason);
  return true;
};

// ---- validateBackup / parseBackup ---------------------------------------------------------------

test('validateBackup: accepts app momentum or bike with schema 1 or 2', () => {
  assert.deepEqual(BACKUP_APPS, ['momentum', 'bike']);
  assert.deepEqual(BACKUP_SCHEMAS, [1, 2]);
  for (const app of ['momentum', 'bike']) {
    for (const schema of [1, 2]) {
      const b = validateBackup(backupObj({ app, schema }));
      assert.equal(b.app, app);
      assert.equal(b.schema, schema);
      assert.deepEqual(b.rides.map((r) => r.id), ['r1000', 'r2000']);
      assert.deepEqual(Object.keys(b.streams), ['r1000', 'r2000']);
      assert.equal(b.invalid, 0);
      assert.deepEqual(b.settings, { version: 2, units: 'metric' });
      assert.equal(b.exportedAt, 1700000000000);
    }
  }
});

test('validateBackup: anything else is a typed not-a-backup error', () => {
  for (const v of [null, undefined, [], 'text', 42, true]) assert.throws(() => validateBackup(v), notABackup('shape'));
  for (const app of ['strava', 'Momentum', 'toputure-bike', undefined, null]) {
    assert.throws(() => validateBackup(backupObj({ app })), notABackup('app'));
  }
  for (const schema of [0, 3, '2', null, undefined, 1.5]) {
    assert.throws(() => validateBackup(backupObj({ schema })), notABackup('schema'));
  }
  for (const rides of [undefined, null, {}, 'r1']) {
    assert.throws(() => validateBackup(backupObj({ rides })), notABackup('rides'));
  }
  const err = (() => { try { validateBackup({ app: 'x' }); } catch (e) { return e; } })();
  assert.equal(err.name, 'DbError');
  assert.ok(err instanceof Error);
});

test('parseBackup: JSON text (BOM, whitespace) or object; bad JSON is not a backup', () => {
  const text = JSON.stringify(backupObj());
  assert.equal(parseBackup(text).rides.length, 2);
  assert.equal(parseBackup(`﻿  ${text}\n`).rides.length, 2);
  assert.equal(parseBackup(backupObj()).rides.length, 2);
  for (const bad of ['', 'not json', '{"app":', 'undefined']) assert.throws(() => parseBackup(bad), notABackup('json'));
  assert.throws(() => parseBackup('[]'), notABackup('shape'));
  assert.throws(() => parseBackup('null'), notABackup('shape'));
  assert.throws(() => parseBackup('{"app":"momentum","schema":2}'), notABackup('rides'));
});

test('validateBackup: unusable rides are dropped and counted, laps default to []', () => {
  const noLaps = ride(3000);
  delete noLaps.laps;
  const rides = [
    ride(1000),
    { ...ride(1500), id: 1500 },
    { ...ride(1600), id: '' },
    { ...ride(1700), id: 'x'.repeat(129) },
    { ...ride(1800), startedAt: '2026-11-25' },
    { ...ride(1900), startedAt: 0 },
    { ...ride(2100), summary: null },
    { ...ride(2200), summary: [1] },
    'ride',
    null,
    { ...ride(1000), name: 'duplicate' },
    noLaps,
  ];
  const b = validateBackup(backupObj({ rides }));
  assert.deepEqual(b.rides.map((r) => r.id), ['r1000', 'r3000']);
  assert.equal(b.rides[0].name, 'Ride 1000', 'first of a duplicated id wins');
  assert.deepEqual(b.rides[1].laps, []);
  assert.equal(noLaps.laps, undefined, 'input not mutated');
  assert.equal(b.invalid, 10);
  assert.deepEqual(Object.keys(b.streams), ['r1000'], 'streams only for kept rides');
});

test('validateBackup: no usable ride at all is not a backup; an empty backup is fine', () => {
  assert.throws(() => validateBackup(backupObj({ rides: [{ id: 'x' }, null] })), notABackup('rides'));
  const empty = validateBackup(backupObj({ rides: [], streams: undefined }));
  assert.deepEqual(empty.rides, []);
  assert.deepEqual(empty.streams, {});
  assert.equal(empty.invalid, 0);
});

test('validateBackup: streams as map, array of { id, streams }, inline array or Map', () => {
  const s1 = streamsOf();
  const s2 = streamsOf(4);
  const forms = [
    { r1000: s1, r2000: s2, orphan: streamsOf() },
    [{ id: 'r1000', streams: s1 }, { id: 'r2000', streams: s2 }, { id: 'orphan', streams: s1 }, null, { streams: s1 }],
    [{ id: 'r1000', ...s1 }, { id: 'r2000', ...s2 }],
    new Map([['r1000', s1], ['r2000', s2]]),
  ];
  for (const streams of forms) {
    const b = validateBackup(backupObj({ streams }));
    assert.deepEqual(b.streams, { r1000: s1, r2000: s2 });
  }
});

test('validateBackup: malformed streams are dropped but the ride is kept', () => {
  const bad = [
    { ...streamsOf(), power: [1, 2] },
    { ...streamsOf(), t: [0, null, 2] },
    { ...streamsOf(), hr: [1, 'x', 3] },
    { ...streamsOf(), cadence: [1, NaN, 3] },
    { ...streamsOf(), speed: 'fast' },
    { ...streamsOf(), distance: null },
    { power: [1] },
    [1, 2, 3],
    'streams',
  ];
  for (const s of bad) {
    const b = validateBackup(backupObj({ streams: { r1000: s, r2000: streamsOf(4) } }));
    assert.deepEqual(b.rides.map((r) => r.id), ['r1000', 'r2000']);
    assert.deepEqual(Object.keys(b.streams), ['r2000'], JSON.stringify(s));
  }
  const sparse = { t: [0, 1], power: [null, 5] };
  assert.deepEqual(validateBackup(backupObj({ streams: { r1000: sparse } })).streams, { r1000: sparse });
});

test('validateBackup: inherited property names never count as streams', () => {
  const rides = [ride(1000, { id: 'toString' }), ride(2000, { id: '__proto__' })];
  const parsed = JSON.parse(`{"app":"momentum","schema":2,"rides":${JSON.stringify(rides)},`
    + `"streams":{"__proto__":${JSON.stringify(streamsOf())}}}`);
  const b = validateBackup(parsed);
  assert.deepEqual(b.rides.map((r) => r.id), ['toString', '__proto__']);
  assert.ok(!Object.hasOwn(b.streams, 'toString'));
  assert.ok(Object.hasOwn(b.streams, '__proto__'));
  assert.deepEqual(b.streams.__proto__, streamsOf());
});

test('validateBackup: settings and exportedAt are normalised', () => {
  assert.equal(validateBackup(backupObj({ settings: 'dark' })).settings, null);
  assert.equal(validateBackup(backupObj({ settings: [1] })).settings, null);
  assert.equal(validateBackup(backupObj({ settings: undefined })).settings, null);
  const iso = '2026-11-26T10:00:00.000Z';
  assert.equal(validateBackup(backupObj({ exportedAt: iso })).exportedAt, Date.parse(iso));
  assert.equal(validateBackup(backupObj({ exportedAt: 'soon' })).exportedAt, null);
  assert.equal(validateBackup(backupObj({ exportedAt: undefined })).exportedAt, null);
});

test('validateBackup: idempotent, and round-trips exported backups', () => {
  const once = validateBackup(backupObj({ rides: [ride(1000), null, ride(2000)] }));
  assert.equal(once.invalid, 1);
  const twice = validateBackup(once);
  assert.deepEqual(twice.rides, once.rides);
  assert.deepEqual(twice.streams, once.streams);
  assert.equal(twice.invalid, 0);

  const built = buildBackup({
    settings: { version: 2 }, rides: [ride(1000)], streams: new Map([['r1000', streamsOf(5)]]), exportedAt: 99,
  });
  const back = parseBackup(toBackupText(built));
  assert.deepEqual(back, { ...built, invalid: 0, library: null, weights: null, health: null });   // 2.0: no library → null (D54: no log)
});

// ---- mergeBackup --------------------------------------------------------------------------------

test('mergeBackup: merge adds missing rides, skips ids already on the phone', () => {
  const b = validateBackup(backupObj());
  const plan = mergeBackup(b, ['r1000', 'r9999']);
  assert.equal(plan.mode, 'merge');
  assert.equal(plan.clear, false);
  assert.deepEqual(plan.rides.map((r) => r.id), ['r2000']);
  assert.deepEqual(plan.streams.map(([id]) => id), ['r2000']);
  assert.equal(plan.added, 1);
  assert.equal(plan.skipped, 1);
  assert.deepEqual(mergeBackup(b, new Set(['r1000', 'r2000'])), {
    mode: 'merge', clear: false, rides: [], streams: [], added: 0, skipped: 2,
  });
  const all = mergeBackup(b, null);
  assert.equal(all.added, 2);
  assert.equal(all.streams.length, 2);
});

test('mergeBackup: replace clears first and adds everything', () => {
  const b = validateBackup(backupObj());
  const plan = mergeBackup(b, ['r1000', 'r2000'], { mode: 'replace' });
  assert.equal(plan.clear, true);
  assert.equal(plan.added, 2);
  assert.equal(plan.skipped, 0);
  assert.deepEqual(plan.streams.map(([id]) => id), ['r1000', 'r2000']);
});

test('mergeBackup: rides without streams, duplicate ids, bad mode', () => {
  const plan = mergeBackup({ rides: [ride(1), ride(2), ride(1)], streams: { r2: streamsOf() } }, []);
  assert.deepEqual(plan.rides.map((r) => r.id), ['r1', 'r2']);
  assert.deepEqual(plan.streams.map(([id]) => id), ['r2']);
  assert.equal(plan.skipped, 1);
  assert.deepEqual(mergeBackup({}, []).rides, []);
  assert.throws(() => mergeBackup(validateBackup(backupObj()), [], { mode: 'overwrite' }), TypeError);
});

// ---- toDbError ----------------------------------------------------------------------------------

test('toDbError: quota is typed, other failures are "failed", DbError / TypeError pass through', () => {
  const quota = toDbError(new DOMException('The quota has been exceeded.', 'QuotaExceededError'));
  assert.ok(quota instanceof DbError);
  assert.equal(quota.code, 'quota');
  assert.equal(quota.cause.name, 'QuotaExceededError');
  assert.equal(toDbError(new DOMException('Quota exceeded during commit', 'UnknownError')).code, 'quota');
  const failed = toDbError(new DOMException('Bad key', 'DataError'));
  assert.equal(failed.code, 'failed');
  assert.equal(failed.message, 'Bad key');
  assert.equal(toDbError(null).code, 'failed');
  const own = new DbError('blocked', 'x');
  assert.equal(toDbError(own), own);
  const typeErr = new TypeError('bug');
  assert.equal(toDbError(typeErr), typeErr);
});

// ---- in-memory IndexedDB fake -------------------------------------------------------------------

const later = (fn) => setImmediate(fn);
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

class FakeRequest {
  constructor() {
    this.result = undefined;
    this.error = null;
    this.onsuccess = null;
    this.onerror = null;
    this.onupgradeneeded = null;
    this.onblocked = null;
  }
}

class FakeIDB {
  constructor({ failOpen = false, blockFor = 0 } = {}) {
    this.databases = new Map();
    this.connections = [];
    this.log = [];            // one entry per transaction: { stores, mode, durability }
    this.failCommit = null;   // DOMException name that aborts the next readwrite commit
    this.failOpen = failOpen;
    this.blockFor = blockFor;
  }

  open(name, version) {
    const request = new FakeRequest();
    const finish = () => {
      if (this.failOpen) {
        request.error = new DOMException('Denied', 'UnknownError');
        request.onerror?.({ target: request });
        return;
      }
      if (!this.databases.has(name)) this.databases.set(name, { version: 0, stores: new Map() });
      const data = this.databases.get(name);
      const db = new FakeDb(this, data);
      this.connections.push(db);
      request.result = db;
      if (version > data.version) {
        const oldVersion = data.version;
        data.version = version;
        request.onupgradeneeded?.({ target: request, oldVersion, newVersion: version });
      }
      request.onsuccess?.({ target: request });
    };
    if (this.blockFor) {
      later(() => request.onblocked?.({ target: request }));
      setTimeout(finish, this.blockFor);
    } else {
      later(finish);
    }
    return request;
  }
}

class FakeDb {
  constructor(factory, data) {
    this.factory = factory;
    this.data = data;
    this.closed = false;
    this.onversionchange = null;
    this.onclose = null;
  }

  get version() { return this.data.version; }

  get objectStoreNames() {
    const names = [...this.data.stores.keys()].sort();
    return { length: names.length, contains: (n) => names.includes(n), item: (i) => names[i] };
  }

  createObjectStore(name, { keyPath = null } = {}) {
    const store = { keyPath, indexes: new Map(), records: new Map() };
    this.data.stores.set(name, store);
    return { createIndex: (indexName, path) => { store.indexes.set(indexName, path); } };
  }

  transaction(names, mode = 'readonly', options = undefined) {
    if (this.closed) throw new DOMException('The database connection is closing.', 'InvalidStateError');
    const stores = [].concat(names);
    for (const n of stores) {
      if (!this.data.stores.has(n)) throw new DOMException(`No object store ${n}`, 'NotFoundError');
    }
    this.factory.log.push({ stores, mode, durability: options?.durability ?? 'default' });
    return new FakeTx(this, stores, mode);
  }

  close() { this.closed = true; }
}

class FakeTx {
  constructor(db, stores, mode) {
    this.db = db;
    this.mode = mode;
    this.error = null;
    this.oncomplete = null;
    this.onerror = null;
    this.onabort = null;
    this.pending = 0;
    this.finished = false;
    this.work = new Map(stores.map((n) => [n, new Map(db.data.stores.get(n).records)]));
    this.checkCommit();
  }

  objectStore(name) {
    if (!this.work.has(name)) throw new DOMException(`${name} is not in this transaction`, 'NotFoundError');
    return new FakeStore(this, name);
  }

  /** Apply `compute` now (requests run in issue order) and fire onsuccess on a later task. */
  request(compute) {
    if (this.finished) throw new DOMException('The transaction has finished.', 'TransactionInactiveError');
    const request = new FakeRequest();
    request.result = compute();
    this.pending++;
    later(() => {
      this.pending--;
      if (!this.finished) request.onsuccess?.({ target: request });
      this.checkCommit();
    });
    return request;
  }

  checkCommit() {
    later(() => { if (!this.finished && this.pending === 0) this.commit(); });
  }

  commit() {
    this.finished = true;
    const failure = this.mode === 'readwrite' ? this.db.factory.failCommit : null;
    if (failure) {
      this.db.factory.failCommit = null;
      this.error = new DOMException('Simulated commit failure', failure);
      this.onabort?.({ target: this });
      return;
    }
    if (this.mode === 'readwrite') {
      for (const [name, records] of this.work) this.db.data.stores.get(name).records = records;
    }
    this.oncomplete?.({ target: this });
  }

  abort() {
    if (this.finished) throw new DOMException('The transaction has finished.', 'InvalidStateError');
    this.finished = true;
    later(() => this.onabort?.({ target: this }));
  }
}

class FakeStore {
  constructor(tx, name) {
    this.tx = tx;
    this.meta = tx.db.data.stores.get(name);
    this.records = tx.work.get(name);
  }

  writable() {
    if (this.tx.mode !== 'readwrite') throw new DOMException('Read-only transaction', 'ReadOnlyError');
  }

  keys() { return [...this.records.keys()].sort(cmp); }

  put(value, key) {
    this.writable();
    const k = this.meta.keyPath ? value?.[this.meta.keyPath] : key;
    if (!(typeof k === 'string' || Number.isFinite(k))) throw new DOMException('Invalid key', 'DataError');
    const copy = structuredClone(value);
    return this.tx.request(() => { this.records.set(k, copy); return k; });
  }

  get(key) { return this.tx.request(() => structuredClone(this.records.get(key))); }
  getAll() { return this.tx.request(() => this.keys().map((k) => structuredClone(this.records.get(k)))); }
  getAllKeys() { return this.tx.request(() => this.keys()); }
  count() { return this.tx.request(() => this.records.size); }
  delete(key) { this.writable(); return this.tx.request(() => { this.records.delete(key); }); }
  clear() { this.writable(); return this.tx.request(() => { this.records.clear(); }); }

  index(name) {
    const path = this.meta.indexes.get(name);
    if (!path) throw new DOMException(`No index ${name}`, 'NotFoundError');
    return {
      getAll: () => this.tx.request(() => this.keys()
        .map((k) => this.records.get(k))
        .filter((v) => v?.[path] !== undefined)
        .sort((a, b) => cmp(a[path], b[path]))
        .map((v) => structuredClone(v))),
    };
  }
}

function setup(opts = {}) {
  const idb = new FakeIDB(opts);
  return { idb, db: createDb({ indexedDB: idb, storage: null, ...opts.db }) };
}

const lastTx = (idb) => idb.log[idb.log.length - 1];
const stored = (idb, store) => idb.databases.get(DB_NAME).stores.get(store).records;
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- IndexedDB code paths -----------------------------------------------------------------------

test('module: default instance exports the contract API without touching browser globals', () => {
  for (const fn of ['openDb', 'exportBackup', 'importBackup', 'clearAll', 'requestPersistence', 'estimate']) {
    assert.equal(typeof dbModule[fn], 'function', fn);
  }
  for (const fn of ['put', 'get', 'list', 'count', 'delete', 'deleteMany', 'update', 'putMany']) {
    assert.equal(typeof dbModule.rides[fn], 'function', `rides.${fn}`);
  }
  assert.equal(typeof dbModule.streams.put, 'function');
  assert.equal(typeof dbModule.kv.set, 'function');
  assert.equal(DB_NAME, 'momentum-bike');
  assert.equal(DB_VERSION, 1);
});

test('openDb: momentum-bike v1 with rides (keyPath id, index startedAt), streams and kv; opened once', async () => {
  const { idb, db } = setup();
  const conn = await db.openDb();
  assert.equal(await db.openDb(), conn);
  assert.equal(idb.connections.length, 1);
  const data = idb.databases.get('momentum-bike');
  assert.equal(data.version, 1);
  assert.deepEqual([...data.stores.keys()].sort(), ['kv', 'rides', 'streams']);
  assert.equal(data.stores.get('rides').keyPath, 'id');
  assert.equal(data.stores.get('rides').indexes.get('startedAt'), 'startedAt');
  assert.equal(data.stores.get('streams').keyPath, null);
  await db.close();
  assert.equal(conn.closed, true);
});

test('rides: put with streams is one strict transaction; get / streams.get return copies', async () => {
  const { idb, db } = setup();
  const r = ride(1000);
  const s = streamsOf();
  assert.equal(await db.rides.put(r, s), 'r1000');
  assert.deepEqual(lastTx(idb), { stores: ['rides', 'streams'], mode: 'readwrite', durability: 'strict' });
  const got = await db.rides.get('r1000');
  assert.deepEqual(got, r);
  assert.notEqual(got, r);
  assert.deepEqual(await db.streams.get('r1000'), s);
  assert.equal(await db.rides.get('nope'), null);
  assert.equal(await db.rides.get(undefined), null);
  assert.equal(await db.streams.get('nope'), null);
  await db.rides.put(ride(2000));
  assert.deepEqual(lastTx(idb), { stores: ['rides'], mode: 'readwrite', durability: 'strict' });
  await db.streams.put('r2000', streamsOf(2));
  assert.deepEqual(lastTx(idb), { stores: ['streams'], mode: 'readwrite', durability: 'strict' });
});

test('rides: invalid input rejects (never a synchronous throw)', async () => {
  const { db } = setup();
  const p = db.rides.put({ id: 1 });
  assert.ok(p instanceof Promise);
  await assert.rejects(p, TypeError);
  await assert.rejects(db.rides.put(ride(1), { power: [] }), TypeError);
  await assert.rejects(db.rides.putMany([ride(1), { id: 'x' }]), TypeError);
  await assert.rejects(db.rides.update('r1', null), TypeError);
  await assert.rejects(db.streams.put('', streamsOf()), TypeError);
});

test('rides.list: newest first by startedAt, from the rides store only', async () => {
  const { idb, db } = setup();
  await db.rides.putMany([ride(3000, { id: 'a' }), ride(1000, { id: 'c' }), ride(2000, { id: 'b' })],
    { a: streamsOf() });
  const list = await db.rides.list();
  assert.deepEqual(list.map((r) => r.startedAt), [3000, 2000, 1000]);
  assert.deepEqual(lastTx(idb), { stores: ['rides'], mode: 'readonly', durability: 'default' });
  assert.equal(await db.rides.count(), 3);
  assert.deepEqual(await (setup().db.rides.list()), []);
});

test('rides.update: shallow merge, id never changes, null when missing', async () => {
  const { idb, db } = setup();
  await db.rides.put(ride(1000, { summary: { movingSec: 60, load: null } }));
  const next = await db.rides.update('r1000', { name: 'Hill day', rpe: 6, id: 'hacked' });
  assert.equal(next.id, 'r1000');
  assert.equal(next.name, 'Hill day');
  assert.equal(next.rpe, 6);
  assert.deepEqual(next.summary, { movingSec: 60, load: null });
  assert.deepEqual(lastTx(idb).durability, 'strict');
  assert.deepEqual(await db.rides.get('r1000'), next);
  assert.equal(await db.rides.get('hacked'), null);
  assert.equal(await db.rides.update('missing', { name: 'x' }), null);
});

test('rides.delete removes the streams too and returns both (for Undo); deleteMany', async () => {
  const { db } = setup();
  await db.rides.put(ride(1000), streamsOf());
  await db.rides.put(ride(2000), streamsOf());
  await db.rides.put(ride(3000), streamsOf());
  const gone = await db.rides.delete('r1000');
  assert.deepEqual(gone, { ride: ride(1000), streams: streamsOf() });
  assert.equal(await db.rides.get('r1000'), null);
  assert.equal(await db.streams.get('r1000'), null);
  assert.deepEqual(await db.rides.delete('r1000'), { ride: null, streams: null });
  assert.equal(await db.rides.deleteMany(['r2000', 'r3000', null]), 2);
  assert.equal(await db.rides.count(), 0);
  assert.equal(await db.streams.get('r3000'), null);
});

test('rides.putMany: one transaction for rides and streams (Map or object)', async () => {
  const { idb, db } = setup();
  const before = idb.log.length;
  assert.equal(await db.rides.putMany([ride(1), ride(2)], new Map([['r1', streamsOf()], ['r2', streamsOf(2)]])), 2);
  assert.equal(idb.log.length - before, 1);
  assert.deepEqual(lastTx(idb), { stores: ['rides', 'streams'], mode: 'readwrite', durability: 'strict' });
  assert.deepEqual(await db.streams.get('r2'), streamsOf(2));
  assert.equal(await db.rides.putMany([]), 0);
});

test('kv: fallback for missing keys, relaxed durability, undefined deletes', async () => {
  const { idb, db } = setup();
  assert.equal(await db.kv.get('settings'), null);
  assert.equal(await db.kv.get('settings', 'dflt'), 'dflt');
  await db.kv.set('activeRide', { state: 'riding', streams: { t: [0] } });
  assert.deepEqual(lastTx(idb), { stores: ['kv'], mode: 'readwrite', durability: 'relaxed' });
  assert.deepEqual(await db.kv.get('activeRide'), { state: 'riding', streams: { t: [0] } });
  await db.kv.set('lastFinished', null);
  assert.equal(await db.kv.get('lastFinished', 'dflt'), null, 'a stored null is a value');
  await db.kv.set('settings', { v: 2 }, { durability: 'strict' });
  assert.equal(lastTx(idb).durability, 'strict');
  await db.kv.set('activeRide', undefined);
  assert.equal(await db.kv.get('activeRide', 'gone'), 'gone');
  await db.kv.delete('settings');
  assert.equal(await db.kv.get('settings'), null);
});

test('exportBackup: momentum schema 2 with settings, rides and streams keyed by id', async () => {
  const { db } = setup();
  await db.kv.set('settings', { version: 2, units: 'imperial' });
  await db.kv.set('activeRide', { secret: true });
  await db.rides.put(ride(1000), streamsOf());
  await db.rides.put(ride(2000));
  const backup = await db.exportBackup({ now: 1234 });
  assert.deepEqual(backup, {
    app: 'momentum', schema: 2, exportedAt: 1234, settings: { version: 2, units: 'imperial' },
    rides: [ride(1000), ride(2000)], streams: { r1000: streamsOf() },
  });
  const restored = setup();
  const result = await restored.db.importBackup(toBackupText(backup), { mode: 'merge' });
  assert.deepEqual(result, { added: 2, skipped: 0, invalid: 0, settings: { version: 2, units: 'imperial' },
    exportedAt: 1234, library: null, weights: null, health: null });
  assert.deepEqual(await restored.db.streams.get('r1000'), streamsOf());
});

test('importBackup merge: keeps local rides, adds missing ones in one strict transaction', async () => {
  const { idb, db } = setup();
  await db.rides.put(ride(1000, { name: 'Local' }), streamsOf(9));
  const before = idb.log.length;
  const result = await db.importBackup(backupObj({ rides: [ride(1000), ride(2000), null] }));
  assert.deepEqual(result, { added: 1, skipped: 1, invalid: 1, settings: { version: 2, units: 'metric' },
    exportedAt: 1700000000000, library: null, weights: null, health: null });
  assert.equal(idb.log.length - before, 1);
  assert.deepEqual(lastTx(idb), { stores: ['rides', 'streams'], mode: 'readwrite', durability: 'strict' });
  assert.equal((await db.rides.get('r1000')).name, 'Local');
  assert.deepEqual(await db.streams.get('r1000'), streamsOf(9), 'local streams untouched');
  assert.deepEqual(await db.streams.get('r2000'), streamsOf(4));
  assert.equal(await db.kv.get('settings'), null, 'settings are returned, not written');
});

test('importBackup replace: deletes the phone rides first', async () => {
  const { db } = setup();
  await db.rides.put(ride(5000), streamsOf());
  await db.kv.set('settings', { mine: true });
  const result = await db.importBackup(JSON.stringify(backupObj({ app: 'bike', schema: 1 })), { mode: 'replace' });
  assert.equal(result.added, 2);
  assert.equal(result.skipped, 0);
  assert.deepEqual((await db.rides.list()).map((r) => r.id), ['r2000', 'r1000']);
  assert.equal(await db.streams.get('r5000'), null);
  assert.deepEqual(await db.kv.get('settings'), { mine: true });
});

test('importBackup: not-a-backup and bad modes fail before touching the database', async () => {
  const { idb, db } = setup();
  await db.rides.put(ride(1));
  const before = idb.log.length;
  await assert.rejects(db.importBackup('{"app":"strava","schema":2,"rides":[]}'), notABackup('app'));
  await assert.rejects(db.importBackup('garbage'), notABackup('json'));
  await assert.rejects(db.importBackup(backupObj(), { mode: 'overwrite' }), TypeError);
  assert.equal(idb.log.length, before);
});

test('quota: a failed commit surfaces as code "quota" and rolls everything back', async () => {
  const { idb, db } = setup();
  await db.rides.put(ride(5000), streamsOf());
  idb.failCommit = 'QuotaExceededError';
  await assert.rejects(db.importBackup(backupObj(), { mode: 'replace' }), (err) => err instanceof DbError && err.code === 'quota');
  assert.deepEqual([...stored(idb, 'rides').keys()], ['r5000'], 'replace rolled back');
  assert.deepEqual(await db.streams.get('r5000'), streamsOf());
  idb.failCommit = 'QuotaExceededError';
  await assert.rejects(db.rides.put(ride(6000), streamsOf()), (err) => err.code === 'quota');
  assert.equal(await db.rides.get('r6000'), null);
  idb.failCommit = 'QuotaExceededError';
  await assert.rejects(db.kv.set('activeRide', { big: true }), (err) => err.code === 'quota');
  idb.failCommit = 'UnknownError';
  await assert.rejects(db.rides.update('r5000', { name: 'x' }), (err) => err.code === 'failed');
  assert.equal((await db.rides.get('r5000')).name, 'Ride 5000');
});

test('clearAll empties rides, streams and kv', async () => {
  const { idb, db } = setup();
  await db.rides.put(ride(1), streamsOf());
  await db.kv.set('settings', { a: 1 });
  await db.clearAll();
  assert.deepEqual(lastTx(idb), { stores: ['rides', 'streams', 'kv'], mode: 'readwrite', durability: 'strict' });
  assert.equal(await db.rides.count(), 0);
  assert.equal(await db.streams.get('r1'), null);
  assert.equal(await db.kv.get('settings'), null);
});

test('connection: versionchange closes it; a connection closed behind our back is reopened', async () => {
  const { idb, db } = setup();
  const first = await db.openDb();
  first.onversionchange({});
  assert.equal(first.closed, true);
  const second = await db.openDb();
  assert.notEqual(second, first);
  await db.rides.put(ride(1));
  second.close();
  assert.equal((await db.rides.list()).length, 1);
  assert.equal(idb.connections.length, 3);
  const third = await db.openDb();
  third.onclose();
  assert.notEqual(await db.openDb(), third);
});

test('openDb: unavailable IndexedDB and failed opens reject with code "unavailable", then retry', async () => {
  const none = createDb({ indexedDB: {}, storage: null });
  await assert.rejects(none.openDb(), (err) => err instanceof DbError && err.code === 'unavailable');
  await assert.rejects(none.rides.list(), (err) => err.code === 'unavailable');
  const { idb, db } = setup({ failOpen: true });
  await assert.rejects(db.kv.get('settings'), (err) => err.code === 'unavailable');
  idb.failOpen = false;
  assert.equal(await db.kv.get('settings', 'ok'), 'ok', 'a later call opens again');
});

test('openDb: a blocked open gives up with code "blocked" and closes the late connection', async () => {
  const { idb, db } = setup({ blockFor: 40, db: { blockedTimeoutMs: 10 } });
  await assert.rejects(db.openDb(), (err) => err instanceof DbError && err.code === 'blocked');
  await pause(60);
  assert.equal(idb.connections.length, 1);
  assert.equal(idb.connections[0].closed, true);
});

test('requestPersistence / estimate: storage manager present, missing or failing', async () => {
  const calls = [];
  const storage = {
    persisted: async () => false,
    persist: async () => { calls.push('persist'); return true; },
    estimate: async () => ({ usage: 2_400_000, quota: 1e9 }),
  };
  const db = createDb({ indexedDB: new FakeIDB(), storage });
  assert.equal(await db.requestPersistence(), true);
  assert.deepEqual(calls, ['persist']);
  assert.deepEqual(await db.estimate(), { usage: 2_400_000, quota: 1e9, persisted: false });

  const already = createDb({ storage: { persisted: async () => true, persist: async () => { throw new Error('no'); } } });
  assert.equal(await already.requestPersistence(), true);

  const missing = createDb({ storage: null });
  assert.equal(await missing.requestPersistence(), false);
  assert.deepEqual(await missing.estimate(), { usage: null, quota: null, persisted: null });

  const failing = createDb({ storage: {
    persist: async () => { throw new Error('x'); },
    estimate: async () => { throw new Error('x'); },
    persisted: async () => { throw new Error('x'); },
  } });
  assert.equal(await failing.requestPersistence(), false);
  assert.deepEqual(await failing.estimate(), { usage: null, quota: null, persisted: null });
  const odd = createDb({ storage: { estimate: async () => ({ usage: NaN }) } });
  assert.deepEqual(await odd.estimate(), { usage: null, quota: null, persisted: null });
});

test('importBackup: a ride dated past 2200 (or past the Date range) is counted invalid and never stored', async () => {
  const { idb, db } = setup();
  const late = [dbModule.RIDE_TIME_MAX, 8.64e15, 1e300].map((t, i) => ({ ...ride(1000 + i), id: `late${i}`, startedAt: t }));
  const odd = ride(3000, { endedAt: 'soon' });
  const result = await db.importBackup(JSON.stringify(backupObj({ rides: [...late, ride(2000), odd] })), { mode: 'replace' });
  assert.deepEqual(result, { added: 2, skipped: 0, invalid: 3, settings: { version: 2, units: 'metric' },
    exportedAt: 1700000000000, library: null, weights: null, health: null });
  assert.deepEqual([...stored(idb, 'rides').keys()].sort(), ['r2000', 'r3000']);
  assert.equal((await db.rides.get('r3000')).endedAt, null, 'an unusable end time is cleared, the ride kept');
  assert.deepEqual((await db.rides.list()).map((r) => r.id), ['r3000', 'r2000']);
});

test('rides.rewrite (1.2): re-reads the ride and its streams and writes the result in one strict transaction', async () => {
  const { idb, db } = setup();
  await db.rides.put(ride(1000, { name: 'Before' }), streamsOf(3));
  const before = idb.log.length;
  const out = await db.rides.rewrite('r1000', (r, s) => ({ ride: { ...r, name: 'After' }, streams: { ...s, gripHrClean: true } }));
  assert.equal(out.ride.name, 'After');
  assert.equal(idb.log.length - before, 1, 'one transaction');
  assert.deepEqual(lastTx(idb), { stores: ['rides', 'streams'], mode: 'readwrite', durability: 'strict' });
  assert.equal((await db.rides.get('r1000')).name, 'After');
  assert.equal((await db.streams.get('r1000')).gripHrClean, true, 'extra keys of a streams record are kept');
  assert.equal(await db.rides.rewrite('r1000', () => null), null, 'nothing to write');
  assert.equal((await db.rides.get('r1000')).name, 'After');
  assert.equal(await db.rides.rewrite('missing', () => { throw new Error('never called'); }), null, 'gone: nothing');
  await assert.rejects(db.rides.rewrite('r1000', (r) => ({ ride: { ...r, id: 'other' } })), /id never changes/);
  assert.equal((await db.rides.get('r1000')).name, 'After', 'a refused write leaves the ride as it was');
  await assert.rejects(db.rides.rewrite('r1000', 'nope'), TypeError);
  let seen = 'unset';
  await db.rides.put(ride(2000));
  await db.rides.rewrite('r2000', (r, s) => { seen = s; return null; });
  assert.equal(seen, null, 'a ride without streams gets null');
});

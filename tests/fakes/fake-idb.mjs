// A small in-memory IndexedDB for the tests that drive a whole createDb() of js/data/db.js — 2.0's, and 1.5.0's
// vendored in tests/fakes/v150/ (2.0 H4, tests/backup-compat.test.mjs). What those two use and nothing more: open()
// with a version-1 upgrade, object stores with a keyPath or out-of-line keys, the 'startedAt' index, get / put /
// delete / clear / count / getAll / getAllKeys, and transactions that commit once no request is pending (a later
// task, after the callbacks' promise continuations ran; only a read-write one publishes) or roll back on abort().
// Requests succeed on a later task and values are structured-cloned in and out, as the real thing does. Not a general
// IndexedDB: no cursors, no key ranges, no concurrent read-write transactions on one store.

const later = (fn) => setTimeout(fn, 0);
const clone = (v) => (v === undefined ? undefined : structuredClone(v));

/** IndexedDB key order: numbers before strings, numbers by value, strings by code unit. */
function compareKeys(a, b) {
  const ta = typeof a === 'number' ? 0 : 1;
  const tb = typeof b === 'number' ? 0 : 1;
  if (ta !== tb) return ta - tb;
  return a < b ? -1 : a > b ? 1 : 0;
}

const domError = (name, message) => Object.assign(new Error(message), { name });

class FakeRequest {
  constructor(source) {
    this.source = source;
    this.result = undefined;
    this.error = null;
    this.onsuccess = null;
    this.onerror = null;
  }
}

class FakeIndex {
  constructor(store, keyPath) {
    this.store = store;
    this.keyPath = keyPath;
  }

  getAll() {
    return this.store.tx.request(this, () => {
      const rows = [...this.store.data().entries()];
      rows.sort(([ka, va], [kb, vb]) => compareKeys(va?.[this.keyPath], vb?.[this.keyPath]) || compareKeys(ka, kb));
      return rows.map(([, v]) => clone(v));
    });
  }
}

class FakeStore {
  constructor(tx, name) {
    this.tx = tx;
    this.name = name;
    this.def = tx.db.defs.get(name);
  }

  data() {
    return this.tx.work.get(this.name);
  }

  writable() {
    if (this.tx.mode !== 'readwrite') throw domError('ReadOnlyError', `${this.name} is read-only in this transaction`);
  }

  put(value, key) {
    this.writable();
    const k = this.def.keyPath ? value?.[this.def.keyPath] : key;
    if (k === undefined || k === null) throw domError('DataError', 'no key');
    const copy = clone(value);
    return this.tx.request(this, () => {
      this.data().set(k, copy);
      return k;
    });
  }

  get(key) {
    return this.tx.request(this, () => clone(this.data().get(key)));
  }

  delete(key) {
    this.writable();
    return this.tx.request(this, () => { this.data().delete(key); });
  }

  clear() {
    this.writable();
    return this.tx.request(this, () => { this.data().clear(); });
  }

  count() {
    return this.tx.request(this, () => this.data().size);
  }

  getAll() {
    return this.tx.request(this, () => [...this.data().keys()].sort(compareKeys).map((k) => clone(this.data().get(k))));
  }

  getAllKeys() {
    return this.tx.request(this, () => [...this.data().keys()].sort(compareKeys));
  }

  index(name) {
    const keyPath = this.def.indexes.get(name);
    if (!keyPath) throw domError('NotFoundError', `no index ${name}`);
    return new FakeIndex(this, keyPath);
  }
}

class FakeTransaction {
  constructor(db, names, mode) {
    this.db = db;
    this.names = names;
    this.mode = mode;
    this.pending = 0;
    this.finished = false;
    this.error = null;
    this.oncomplete = null;
    this.onerror = null;
    this.onabort = null;
    // a working copy of each store: what commit() publishes, what abort() throws away
    this.work = new Map(names.map((n) => [n, new Map([...db.data.get(n)].map(([k, v]) => [k, clone(v)]))]));
    later(() => this.settle());
  }

  objectStore(name) {
    if (!this.names.includes(name)) throw domError('NotFoundError', `${name} is not in this transaction`);
    return new FakeStore(this, name);
  }

  request(source, op) {
    if (this.finished) throw domError('TransactionInactiveError', 'the transaction has finished');
    const req = new FakeRequest(source);
    this.pending += 1;
    later(() => {
      if (this.finished) return;
      this.pending -= 1;
      try {
        req.result = op();
      } catch (err) {
        req.error = err;
        req.onerror?.({ target: req });
        this.abort(err);
        return;
      }
      req.onsuccess?.({ target: req });
      later(() => this.settle());
    });
    return req;
  }

  /**
   * Commit once nothing is pending (the success callbacks and their promise continuations have run). Only a read-write
   * transaction publishes its working copy: a read-only one never changes the database (its copy, taken when it began,
   * would undo a write committed meanwhile).
   */
  settle() {
    if (this.finished || this.pending > 0) return;
    this.finished = true;
    if (this.mode === 'readwrite') for (const [name, rows] of this.work) this.db.data.set(name, rows);
    this.oncomplete?.({ target: this });
  }

  abort(err = null) {
    if (this.finished) throw domError('InvalidStateError', 'the transaction has finished');
    this.finished = true;
    this.error = err;
    later(() => this.onabort?.({ target: this }));
  }
}

class FakeDatabase {
  constructor(name) {
    this.name = name;
    this.version = 0;
    this.defs = new Map();      // store name → { keyPath, indexes: Map(name → keyPath) }
    this.data = new Map();      // store name → Map(key → value), the committed state
    this.closed = false;
    this.onversionchange = null;
    this.onclose = null;
    const defs = this.defs;
    this.objectStoreNames = { contains: (n) => defs.has(n), get length() { return defs.size; } };
  }

  createObjectStore(name, { keyPath = null } = {}) {
    this.defs.set(name, { keyPath, indexes: new Map() });
    this.data.set(name, new Map());
    const db = this;
    return { createIndex(index, path) { db.defs.get(name).indexes.set(index, path); } };
  }

  transaction(names, mode = 'readonly') {
    if (this.closed) throw domError('InvalidStateError', 'the connection is closed');
    const list = Array.isArray(names) ? names : [names];
    for (const n of list) if (!this.defs.has(n)) throw domError('NotFoundError', `no store ${n}`);
    return new FakeTransaction(this, list, mode);
  }

  close() {
    this.closed = true;
  }
}

/**
 * A fresh, empty IndexedDB factory: `open(name, version)` like window.indexedDB (one database per name, kept for the
 * factory's life, so a second createDb() on the same factory sees what the first one wrote).
 * @returns {{ open(name: string, version: number): object, databases: Map<string, object> }}
 */
export function fakeIndexedDB() {
  const databases = new Map();
  return {
    databases,
    open(name, version) {
      const req = new FakeRequest(null);
      req.onupgradeneeded = null;
      req.onblocked = null;
      later(() => {
        let stored = databases.get(name);
        if (stored && stored.version > version) {
          req.error = domError('VersionError', 'the database is newer');
          req.onerror?.({ target: req });
          return;
        }
        const upgrade = !stored || stored.version < version;
        if (!stored) {
          stored = new FakeDatabase(name);
          databases.set(name, stored);
        }
        // every open is a new connection to the same stores
        const conn = Object.create(stored);
        conn.closed = false;
        conn.close = () => { conn.closed = true; };
        conn.transaction = (names, mode) => {
          if (conn.closed) throw domError('InvalidStateError', 'the connection is closed');
          return FakeDatabase.prototype.transaction.call(stored, names, mode);
        };
        req.result = conn;
        if (upgrade) {
          stored.version = version;
          req.onupgradeneeded?.({ target: req, oldVersion: 0, newVersion: version });
        }
        req.onsuccess?.({ target: req });
      });
      return req;
    },
  };
}

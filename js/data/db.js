// IndexedDB persistence (browser only): rides, per-second streams and small key/value records in the
// 'momentum-bike' database (ARCHITECTURE §7, CONTRACT_CHANGES §6.2, §10 D3). Ride and stream writes use
// 'strict' durability, kv writes (settings, activeRide snapshots) 'relaxed'; a full disk surfaces as a
// DbError with code 'quota'. Backup checks and import planning are pure exported helpers (validateBackup,
// parseBackup, mergeBackup) and nothing touches browser globals at import time, so Node tests load it.
// 2.0 (ARCHITECTURE §10 D32, D33; CONTRACT_CHANGES §6.1–6.2): the `rides` store holds every kind of activity record
// (`kind`: none for a ride, 'strength', from 2.4 'cardio', or a newer app's kind, kept as it is). DB_VERSION stays 1
// and the backup schema 2: the backup checks are kind-aware (a strength record's sets stay a list of objects; an
// unknown kind passes on the common rules only), and a backup carries kv 'library' as an optional top-level `library`,
// which importBackup hands back for the caller to apply through ctx.library (restoredLibrary), as it does settings.
// 3.10 (ARCHITECTURE §12, accounts and sync): the app's database notes every ride and streams change in kv 'sync'
// (`dirty`: 'ride:<id>' / 'streams:<id>' → the time of the change) in the same transaction as the change, so a change
// made offline or while signed out still reaches the cloud; `sync` (get, update, keys, read, apply) is js/cloud/sync.js's
// way in. createDb({ track: true }) turns this on; the module's own instance has it, tests' databases don't unless asked.

import { BACKUP_APP, BACKUP_SCHEMA, buildBackup } from './export.js';
import { kindOf } from '../core/activity.js';
import { LIBRARY_KV, LIBRARY_VERSION, mergeLibrary, validateLibrary } from '../core/library.js';
import { WEIGHT_KV } from '../core/weight.js';   // D54: the weight log travels in backups (js/data/weight-store.js)
import { HEALTH_LOGS } from '../core/health-logs.js';   // 4.0 (D59): the health trackers' logs, too
import { logKey } from './log-store.js';

export const DB_NAME = 'momentum-bike';
export const DB_VERSION = 1;
export const BACKUP_APPS = Object.freeze([BACKUP_APP, 'bike']);
export const BACKUP_SCHEMAS = Object.freeze([1, BACKUP_SCHEMA]);
/**
 * End (exclusive) of the ride times a backup may carry: 1 Jan 2200 UTC. A later start, up to the end of the Date range
 * (8.64e15 ms) or past it, is a crafted or corrupt record that the calendar code cannot label (its week, + 6 days,
 * Intl), so the ride is dropped as invalid. There is deliberately no "not in the future" rule: a phone whose clock is
 * behind must still restore the rides it recorded. Starts only need to be after 1970 (> 0), which date maths handles.
 */
export const RIDE_TIME_MAX = Date.UTC(2200, 0, 1);

const STREAM_CHANNELS = ['power', 'cadence', 'speed', 'hr', 'distance', 'kcal', 'resistance'];
/** 3.10 (§12): the kv record of cloud sync: { v, device, user, cursor, dirty: { key: time }, base, … } (js/cloud/sync.js). */
export const SYNC_KV = 'sync';
const BLOCKED_TIMEOUT_MS = 10000;
const MAX_ID_LENGTH = 128;

/**
 * @typedef {import('./export.js').Streams} Streams
 * @typedef {{ id: string, startedAt: number, endedAt?: number|null, name?: string, summary: object,
 *   laps: object[], schema?: number, kind?: string }} Ride  any activity record; no `kind` = a ride
 * @typedef {{ app: string, schema: number, exportedAt: number|null, settings: object|null, rides: Ride[],
 *   streams: Record<string, Streams>, invalid: number, library: object|null, weights: object|null }} CheckedBackup
 * @typedef {{ mode: 'merge'|'replace', clear: boolean, rides: Ride[], streams: Array<[string, Streams]>,
 *   added: number, skipped: number }} ImportPlan
 */

/** Error with a machine-readable `code`: 'quota' | 'not-a-backup' | 'unavailable' | 'blocked' | 'failed'. */
export class DbError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   * @param {{ cause?: unknown, reason?: string }} [extra] reason: why a file is not a backup
   */
  constructor(code, message, { cause, reason } = {}) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = 'DbError';
    this.code = code;
    if (reason) this.reason = reason;
  }
}

/**
 * Map any IndexedDB / DOM failure to a DbError ('quota' for QuotaExceededError, else 'failed').
 * DbErrors and TypeErrors (programming errors) pass through unchanged.
 * @param {unknown} err
 * @returns {Error}
 */
export function toDbError(err) {
  if (err instanceof DbError || err instanceof TypeError) return err;
  const name = String(err?.name ?? '');
  const message = String(err?.message ?? '');
  if (name === 'QuotaExceededError' || /quota/i.test(message)) {
    return new DbError('quota', 'Storage is full', { cause: err });
  }
  return new DbError('failed', message || name || 'IndexedDB request failed', { cause: err });
}

// ---- pure backup helpers ------------------------------------------------------------------------

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const notABackup = (reason) => new DbError('not-a-backup', `Not a Momentum backup (${reason})`, { reason });

/**
 * A strength record's `strength` part as a backup may keep it (2.0, kind-aware checks): a newer Momentum's (`v` > 1)
 * as it is, never touched; otherwise an object whose `sets` is a list of set objects — anything else in that list is
 * dropped, a missing list becomes [], a missing part `{ v: 1, workout: null, sets: [] }` (the record then shows from
 * its summary). The sets themselves are not re-validated: a saved workout is history, not a plan to clamp.
 * @param {unknown} raw
 * @returns {object}
 */
function checkStrength(raw) {
  if (!isObj(raw)) return { v: 1, workout: null, sets: [] };
  if (isNum(raw.v) && raw.v > 1) return raw;
  if (Array.isArray(raw.sets) && raw.sets.every(isObj)) return raw;
  return { ...raw, sets: Array.isArray(raw.sets) ? raw.sets.filter(isObj) : [] };
}

/**
 * A usable record, or null: a string id, a startedAt in (0, RIDE_TIME_MAX) and a summary object — the common rules of
 * every kind (and 1.5.0's, so a 2.0 backup restores there too). Missing `laps` become []; an `endedAt` that is not a
 * time from the start up to RIDE_TIME_MAX becomes null (it only labels the record's time span, so the record itself is
 * kept). 2.0, kind-aware: a strength record's `strength` part goes through checkStrength(); any other kind — a ride,
 * timed cardio, a newer app's kind — passes on the common rules alone and is kept as it is (unknown kinds count in the
 * all-kinds numbers only, PLAN §3.10).
 */
function checkRide(raw) {
  if (!isObj(raw) || typeof raw.id !== 'string') return null;
  if (!raw.id || raw.id.length > MAX_ID_LENGTH) return null;
  const start = raw.startedAt;
  if (!isNum(start) || start <= 0 || start >= RIDE_TIME_MAX || !isObj(raw.summary)) return null;
  const end = raw.endedAt;
  const badEnd = end !== undefined && end !== null && !(isNum(end) && end >= start && end < RIDE_TIME_MAX);
  const strength = kindOf(raw) === 'strength' ? checkStrength(raw.strength) : raw.strength;
  if (Array.isArray(raw.laps) && !badEnd && strength === raw.strength) return raw;
  const out = { ...raw, laps: Array.isArray(raw.laps) ? raw.laps : [] };
  if (badEnd) out.endedAt = null;
  if (strength !== raw.strength) out.strength = strength;
  return out;
}

/** True when arr is an array of n finite numbers (nulls allowed when `nullable`). */
function isSeries(arr, n, nullable) {
  if (!Array.isArray(arr) || arr.length !== n) return false;
  for (let i = 0; i < n; i++) {
    const v = arr[i];
    if (!(isNum(v) || (nullable && v === null))) return false;
  }
  return true;
}

/** Streams whose channels are all well-formed and as long as `t`, or null. */
function checkStreams(raw) {
  if (!isObj(raw) || !Array.isArray(raw.t)) return null;
  const n = raw.t.length;
  if (!isSeries(raw.t, n, false)) return null;
  for (const key of STREAM_CHANNELS) {
    if (raw[key] !== undefined && !isSeries(raw[key], n, true)) return null;
  }
  return raw;
}

/** Streams of a backup as an own-property object keyed by ride id (accepts a map or an array). */
function streamsById(value) {
  if (value instanceof Map) return Object.fromEntries(value);
  if (isObj(value)) return value;
  if (!Array.isArray(value)) return {};
  const entries = [];
  for (const item of value) {
    if (!isObj(item) || typeof item.id !== 'string') continue;
    const { id, streams, ...inline } = item;
    entries.push([id, isObj(streams) ? streams : inline]);
  }
  return Object.fromEntries(entries);
}

function toEpoch(v) {
  if (isNum(v)) return v;
  const ms = typeof v === 'string' ? Date.parse(v) : NaN;
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Check a parsed backup (app 'momentum' or 'bike', schema 1 or 2) and return a clean copy: rides with an
 * id, a startedAt before RIDE_TIME_MAX and a summary (first of each id kept), streams only for those rides
 * and only when every channel is well-formed. `invalid` counts dropped rides. 2.0: `rides` holds every kind of
 * record (checkRide is kind-aware), and `library` is the file's library object, or null when it has none — checked
 * like `settings` only for its shape here (validateLibrary is the caller's, through restoredLibrary()).
 * @param {unknown} obj
 * @returns {CheckedBackup}
 * @throws {DbError} code 'not-a-backup' (err.reason: 'shape' | 'app' | 'schema' | 'rides')
 */
export function validateBackup(obj) {
  if (!isObj(obj)) throw notABackup('shape');
  if (!BACKUP_APPS.includes(obj.app)) throw notABackup('app');
  if (!BACKUP_SCHEMAS.includes(obj.schema)) throw notABackup('schema');
  if (!Array.isArray(obj.rides)) throw notABackup('rides');
  const source = streamsById(obj.streams);
  const seen = new Set();
  const rides = [];
  const streams = [];
  for (const raw of obj.rides) {
    const ride = checkRide(raw);
    if (!ride || seen.has(ride.id)) continue;
    seen.add(ride.id);
    rides.push(ride);
    const s = Object.hasOwn(source, ride.id) ? checkStreams(source[ride.id]) : null;
    if (s) streams.push([ride.id, s]);
  }
  if (obj.rides.length > 0 && rides.length === 0) throw notABackup('rides');
  return {
    app: obj.app,
    schema: obj.schema,
    exportedAt: toEpoch(obj.exportedAt),
    settings: isObj(obj.settings) ? obj.settings : null,
    rides,
    streams: Object.fromEntries(streams),
    invalid: obj.rides.length - rides.length,
    library: isObj(obj.library) ? obj.library : null,
    weights: isObj(obj.weights) ? obj.weights : null,   // D54: checked by the caller (weight-store.js)
    health: isObj(obj.health) ? obj.health : null,   // 4.0 (D59): checked by each log (health-stores.js)
  };
}

/** A library record of a newer format than this app writes (kept untouched and read-only, never rewritten). */
const newerLibrary = (lib) => isObj(lib) && isNum(lib.v) && lib.v > LIBRARY_VERSION;

/**
 * The library a restore leaves on this phone (2.0, ARCHITECTURE §10 D33): 'replace' takes the file's library, 'merge'
 * adds the file's items to the phone's (by id, the phone's item wins: library.mergeLibrary); a file without a library
 * changes nothing (null). A library saved by a newer Momentum (a `v` above LIBRARY_VERSION, or validateLibrary's
 * `readOnly`) is never written, on either side and in either mode: this app's read of one drops what it does not
 * know (a newer workout format, unknown fields), so storing that read would lose the newer app's content — the phone
 * keeps its own library and the file keeps the newer one. The caller writes the result through ctx.library.update().
 * @param {unknown} phone the library on this phone (kv 'library', or null)
 * @param {unknown} incoming CheckedBackup.library
 * @param {'merge'|'replace'} [mode]
 * @returns {object|null} the library to store, or null to leave the phone's as it is
 */
export function restoredLibrary(phone, incoming, mode = 'merge') {
  if (!isObj(incoming) || newerLibrary(phone) || newerLibrary(incoming)) return null;
  const mine = validateLibrary(phone);
  const file = validateLibrary(incoming);
  if (mine?.readOnly || file?.readOnly) return null;
  return mode === 'replace' ? file : mergeLibrary(mine, file);
}

/**
 * Write the library a restore leaves on this phone (2.0, D33) through a library store ({ get(), update(fn) }:
 * ctx.library). restoredLibrary() decides; when it answers null (no library in the file, a newer library on either
 * side) nothing is written. A failed write is logged and answers null: the restored rides and workouts stand. The one
 * implementation behind Settings › Restore and History's restore (their restoreLibrary wrappers).
 * @param {{ get?: () => unknown, update?: (fn: (cur: unknown) => unknown) => unknown }|null|undefined} store
 * @param {unknown} incoming the backup's library (importBackup()'s `library`)
 * @param {'merge'|'replace'} mode
 * @returns {Promise<object|null>} the library written, or null when the phone's was left as it is
 */
export async function writeRestoredLibrary(store, incoming, mode) {
  if (typeof store?.get !== 'function' || typeof store?.update !== 'function' || incoming === undefined || incoming === null) {
    return null;
  }
  try {
    let next = restoredLibrary(store.get(), incoming, mode);
    if (!next || typeof next !== 'object') return null;
    // 4.17.1: merged into what is stored, read again here: the one in memory is empty when it could not be read at the start
    const written = await store.update((cur) => {
      next = restoredLibrary(cur, incoming, mode) ?? next;
      return next;
    });
    return written && typeof written === 'object' ? written : next;
  } catch (err) {
    console.warn('[db] the backup\'s library was not restored', err);
    return null;
  }
}

/**
 * Parse backup file text (.json or the Web Share .txt; a leading BOM is fine) or take an already parsed
 * object, then validateBackup() it.
 * @param {string|object} input
 * @returns {CheckedBackup}
 * @throws {DbError} code 'not-a-backup' (reason 'json' when the text is not JSON)
 */
export function parseBackup(input) {
  if (typeof input !== 'string') return validateBackup(input);
  let obj;
  try {
    obj = JSON.parse(input.replace(/^﻿/, ''));
  } catch {
    throw notABackup('json');
  }
  return validateBackup(obj);
}

/**
 * What an import will write. 'merge' adds rides whose id is not on the phone and skips the others;
 * 'replace' clears rides and streams first and adds every ride. Streams travel with added rides only.
 * @param {CheckedBackup} backup output of validateBackup / parseBackup
 * @param {Iterable<string>|null} existingIds ride ids already stored (ignored for 'replace')
 * @param {{ mode?: 'merge'|'replace' }} [opts]
 * @returns {ImportPlan}
 */
export function mergeBackup(backup, existingIds, { mode = 'merge' } = {}) {
  if (mode !== 'merge' && mode !== 'replace') throw new TypeError(`mergeBackup: unknown mode "${mode}"`);
  const clear = mode === 'replace';
  const have = new Set(clear || !existingIds ? [] : existingIds);
  const source = isObj(backup?.streams) ? backup.streams : {};
  const rides = [];
  const streams = [];
  let skipped = 0;
  for (const ride of Array.isArray(backup?.rides) ? backup.rides : []) {
    if (have.has(ride.id)) {
      skipped++;
      continue;
    }
    have.add(ride.id);
    rides.push(ride);
    if (Object.hasOwn(source, ride.id)) streams.push([ride.id, source[ride.id]]);
  }
  return { mode, clear, rides, streams, added: rides.length, skipped };
}

// ---- 3.10 change notes for cloud sync (ARCHITECTURE §12) ---------------------------------------------

/** The sync key of a ride record or of its streams ('ride:<id>', 'streams:<id>'). */
export const rideKey = (id) => `ride:${id}`;
export const streamsKey = (id) => `streams:${id}`;

/**
 * The sync record with `keys` noted as changed at `at` (pure). A missing or broken record starts as { v: 1 }; the
 * other fields of the record (js/cloud/sync.js's) are kept as they are.
 * A derived change (a recalculation, a repair: rides.rewrite) is noted with the pull cursor it was made at
 * (`derived[key]`), and only where nothing is noted yet: a change made here stays a change made here, a joining
 * device's weak note stays weak. The push sends a derived change only if no other device changed the key since that
 * cursor, so a recalculation on an old copy never brings back a ride deleted elsewhere or undoes a rename (§12.3).
 * @param {unknown} rec kv 'sync'
 * @param {Iterable<string>} keys
 * @param {number} at ms
 * @param {{ derived?: boolean }} [opts]
 * @returns {object}
 */
export function markChanged(rec, keys, at, { derived = false } = {}) {
  const base = isObj(rec) ? rec : { v: 1 };
  const dirty = isObj(base.dirty) ? { ...base.dirty } : {};
  const made = isObj(base.derived) ? { ...base.derived } : {};
  for (const key of keys) {
    if (!derived) {
      dirty[key] = at;
      delete made[key];
    } else if (!Object.hasOwn(dirty, key)) {
      dirty[key] = at;
      made[key] = typeof base.cursor === 'string' ? base.cursor : null;
    }
  }
  return Object.keys(made).length || isObj(base.derived) ? { ...base, dirty, derived: made } : { ...base, dirty };
}

/** A ride record a cloud row may write here (the backup's own check: checkRide), or null. */
export const syncedRide = (raw) => checkRide(raw);
/** Streams a cloud row may write here (the backup's own check: checkStreams), or null. */
export const syncedStreams = (raw) => checkStreams(raw);

// ---- IndexedDB plumbing -------------------------------------------------------------------------

/** Create the three stores (version 1). */
function upgrade(db) {
  if (!db.objectStoreNames.contains('rides')) {
    db.createObjectStore('rides', { keyPath: 'id' }).createIndex('startedAt', 'startedAt');
  }
  if (!db.objectStoreNames.contains('streams')) db.createObjectStore('streams');
  if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
}

/**
 * Open a connection. Another tab holding an older version open blocks an upgrade until it closes (our
 * own connections close on 'versionchange'); after `blockedMs` the open gives up with code 'blocked'.
 */
function openConnection(idb, name, blockedMs, onLost) {
  return new Promise((resolve, reject) => {
    if (!idb?.open) {
      reject(new DbError('unavailable', 'IndexedDB is not available'));
      return;
    }
    let request;
    try {
      request = idb.open(name, DB_VERSION);
    } catch (err) {
      reject(new DbError('unavailable', 'IndexedDB could not be opened', { cause: err }));
      return;
    }
    let settled = false;
    let timer = null;
    request.onupgradeneeded = () => upgrade(request.result);
    request.onblocked = () => {
      if (timer !== null || settled) return;
      timer = setTimeout(() => {
        settled = true;
        reject(new DbError('blocked', 'The database is held open by an older Momentum window'));
      }, blockedMs);
    };
    request.onsuccess = () => {
      clearTimeout(timer);
      const db = request.result;
      if (settled) {
        db.close();
        return;
      }
      settled = true;
      db.onversionchange = () => { db.close(); onLost(db); };
      db.onclose = () => onLost(db);
      resolve(db);
    };
    request.onerror = () => {
      clearTimeout(timer);
      if (settled) return;
      settled = true;
      reject(new DbError('unavailable', 'IndexedDB could not be opened', { cause: request.error }));
    };
  });
}

/** Promise for one IDBRequest's result. */
function req(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(toDbError(request.error));
  });
}

/** Promise that settles when the transaction commits (or rejects with the mapped abort reason). */
function whenDone(tx) {
  return new Promise((resolve, reject) => {
    let firstError = null;
    tx.oncomplete = () => resolve();
    tx.onerror = (event) => { firstError = firstError ?? event?.target?.error ?? null; };
    tx.onabort = () => reject(toDbError(tx.error ?? firstError ?? new Error('Transaction aborted')));
  });
}

function abortQuietly(tx) {
  try {
    tx.abort();
  } catch {
    // already committed or aborted
  }
}

function assertRide(ride) {
  if (!isObj(ride) || typeof ride.id !== 'string' || !ride.id || !isNum(ride.startedAt)) {
    throw new TypeError('rides: a ride needs a string id and a numeric startedAt');
  }
}

function assertStreams(streams) {
  if (!isObj(streams) || !Array.isArray(streams.t)) throw new TypeError('streams: expected { t: [], … }');
}

const isKey = (k) => (typeof k === 'string' && k.length > 0) || isNum(k);

/**
 * A database API bound to one IndexedDB database. The module exports one instance for 'momentum-bike';
 * tests pass a fake `indexedDB` / `storage` or another name.
 * @param {{ name?: string, indexedDB?: IDBFactory, storage?: StorageManager|null, blockedTimeoutMs?: number,
 *   track?: boolean, now?: () => number }} [opts] track (3.10): note changes for cloud sync in kv 'sync'
 */
export function createDb(opts = {}) {
  const name = opts.name ?? DB_NAME;
  const blockedMs = opts.blockedTimeoutMs ?? BLOCKED_TIMEOUT_MS;
  const track = opts.track === true;   // 3.10: note ride and streams changes in kv 'sync' (§12)
  const clock = typeof opts.now === 'function' ? opts.now : Date.now;
  /** The stores of a write, plus 'kv' when changes are noted. */
  const withKv = (stores) => (track ? [...stores, 'kv'] : stores);
  /** Note `keys` as changed, inside the write's own transaction (no-op when not tracking or nothing changed). */
  const noteChanged = async (tx, keys, opts) => {
    if (!track || !keys.length) return;
    const store = tx.objectStore('kv');
    const rec = await req(store.get(SYNC_KV));
    store.put(markChanged(rec ?? null, keys, clock(), opts), SYNC_KV);
  };
  const getIdb = () => opts.indexedDB ?? globalThis.indexedDB;
  const getStorage = () => ('storage' in opts ? opts.storage : globalThis.navigator?.storage);
  let pending = null;
  let current = null;
  /**
   * 4.17.1: one read of every ride for everybody (after two years the start read them five times, a page each time
   * again). It is the promise of that read, kept until something writes to the 'rides' store: run() drops it before and
   * after every such write, also one that fails, so no writer has to think of it. Only the window with the one-window
   * lock writes, and this is the only way to the database.
   * @type {Promise<Ride[]>|null}
   */
  let everyRide = null;

  /** Drop the cached connection (all of them when `db` is omitted). */
  function forget(db) {
    if (db && db !== current) return;
    current = null;
    pending = null;
    everyRide = null;
  }

  /**
   * Open (once) and return the database connection; later calls share it.
   * @returns {Promise<IDBDatabase>} rejects with DbError 'unavailable' | 'blocked'
   */
  function openDb() {
    if (!pending) {
      const p = openConnection(getIdb(), name, blockedMs, forget).then(
        (db) => { if (pending === p) current = db; return db; },
        (err) => { if (pending === p) pending = null; throw err; },
      );
      pending = p;
    }
    return pending;
  }

  /** Close the connection (the next call reopens it). */
  async function close() {
    const p = pending;
    forget();
    if (!p) return;
    try {
      (await p).close();
    } catch {
      // never opened
    }
  }

  /** Start a transaction; a connection closed behind our back is reopened once. */
  async function begin(stores, mode, durability) {
    for (let attempt = 0; ; attempt++) {
      const db = await openDb();
      try {
        return durability ? db.transaction(stores, mode, { durability }) : db.transaction(stores, mode);
      } catch (err) {
        forget(db);
        if (attempt > 0 || err?.name !== 'InvalidStateError') throw toDbError(err);
      }
    }
  }

  /** Run `fn(tx)` in one transaction; resolves with its result once the transaction has committed. */
  async function run(stores, mode, durability, fn) {
    const writesRides = mode !== 'readonly' && stores.includes('rides');
    if (writesRides) everyRide = null;
    try {
      const tx = await begin(stores, mode, durability);
      const done = whenDone(tx);
      try {
        const result = await fn(tx);
        await done;
        return result;
      } catch (err) {
        done.catch(() => {});
        abortQuietly(tx);
        throw toDbError(err);
      }
    } finally {
      if (writesRides) everyRide = null;   // a read that began while it was writing goes, too
    }
  }

  const rides = {
    /**
     * Save a ride (strict durability); with `streams`, both are written in the same transaction.
     * @param {Ride} ride @param {Streams|null} [streams] @returns {Promise<string>} the ride id
     */
    async put(ride, streams = null) {
      assertRide(ride);
      if (streams !== null) assertStreams(streams);
      const stores = streams === null ? ['rides'] : ['rides', 'streams'];
      return run(withKv(stores), 'readwrite', 'strict', async (tx) => {
        tx.objectStore('rides').put(ride);
        if (streams !== null) tx.objectStore('streams').put(streams, ride.id);
        await noteChanged(tx, streams === null ? [rideKey(ride.id)] : [rideKey(ride.id), streamsKey(ride.id)]);
        return ride.id;
      });
    },

    /** @param {string} id @returns {Promise<Ride|null>} */
    async get(id) {
      if (!isKey(id)) return null;
      return run(['rides'], 'readonly', null, async (tx) => (await req(tx.objectStore('rides').get(id))) ?? null);
    },

    /**
     * Every ride, newest first (streams are never loaded). The list is the caller's own, to sort and cut; the records
     * in it are everybody's (4.17.1, everyRide): never change one, write a copy with update() or put().
     * @returns {Promise<Ride[]>}
     */
    async list() {
      if (!everyRide) {
        const read = run(['rides'], 'readonly', null, async (tx) => {
          const all = await req(tx.objectStore('rides').index('startedAt').getAll());
          return all.reverse();
        });
        everyRide = read;
        read.catch(() => { if (everyRide === read) everyRide = null; });   // the next caller tries again
      }
      return [...await everyRide];
    },

    /** @returns {Promise<number>} number of stored rides */
    async count() {
      return run(['rides'], 'readonly', null, (tx) => req(tx.objectStore('rides').count()));
    },

    /**
     * Delete a ride and its streams (one transaction); returns what was deleted, for Undo.
     * @param {string} id @returns {Promise<{ ride: Ride|null, streams: Streams|null }>}
     */
    async delete(id) {
      if (!isKey(id)) return { ride: null, streams: null };
      return run(withKv(['rides', 'streams']), 'readwrite', 'strict', async (tx) => {
        const rideStore = tx.objectStore('rides');
        const streamStore = tx.objectStore('streams');
        const [ride, streams] = await Promise.all([req(rideStore.get(id)), req(streamStore.get(id))]);
        rideStore.delete(id);
        streamStore.delete(id);
        if (ride || streams) await noteChanged(tx, [rideKey(id), streamsKey(id)]);
        return { ride: ride ?? null, streams: streams ?? null };
      });
    },

    /** Delete several rides and their streams in one transaction. @param {string[]} ids */
    async deleteMany(ids) {
      const keys = [...(ids ?? [])].filter(isKey);
      return run(withKv(['rides', 'streams']), 'readwrite', 'strict', async (tx) => {
        for (const id of keys) {
          tx.objectStore('rides').delete(id);
          tx.objectStore('streams').delete(id);
        }
        await noteChanged(tx, keys.flatMap((id) => [rideKey(id), streamsKey(id)]));
        return keys.length;
      });
    },

    /**
     * Shallow-merge `patch` into a stored ride (name, notes, rpe, recompute results); the id never
     * changes. @param {string} id @param {object} patch @returns {Promise<Ride|null>} null when missing
     */
    async update(id, patch) {
      if (!isObj(patch)) throw new TypeError('rides.update: patch must be an object');
      if (!isKey(id)) return null;
      return run(withKv(['rides']), 'readwrite', 'strict', async (tx) => {
        const store = tx.objectStore('rides');
        const ride = await req(store.get(id));
        if (!ride) return null;
        const next = { ...ride, ...patch, id: ride.id };
        store.put(next);
        await noteChanged(tx, [rideKey(ride.id)]);
        return next;
      });
    },

    /**
     * 3.14 (D57): change several records at once — `fn(records)` (every record, newest first) returns
     * `[id, patch]` pairs, each shallow-merged into its record — in one read-write transaction, so what it decided on
     * is what it writes (a session joined or taken apart: every part's `combo` link). A change made here, noted for
     * sync as rides.update's. `fn` is synchronous.
     * @param {(records: Ride[]) => Array<[string, object]>} fn
     * @returns {Promise<{ before: Ride[], after: Ride[] }>} the records changed, as they were and as written
     */
    async updateAll(fn) {
      if (typeof fn !== 'function') throw new TypeError('rides.updateAll: fn must be a function');
      return run(withKv(['rides']), 'readwrite', 'strict', async (tx) => {
        const store = tx.objectStore('rides');
        const all = (await req(store.index('startedAt').getAll())).reverse();
        const byId = new Map(all.map((r) => [r.id, r]));
        const before = [];
        const after = [];
        for (const [id, patch] of fn(all) ?? []) {
          const ride = byId.get(id);
          if (!ride || !isObj(patch)) continue;
          const next = { ...ride, ...patch, id: ride.id };
          store.put(next);
          before.push(ride);
          after.push(next);
          byId.set(id, next);
        }
        if (after.length) await noteChanged(tx, after.map((r) => rideKey(r.id)));
        return { before, after };
      });
    },

    /**
     * Re-read a ride and its streams and store what `fn(ride, streams)` returns, all in one read-write transaction,
     * so no edit, delete or restore can land between the read and the write (1.2 grip heart-rate cleanup, D19;
     * recalculate all, a strength repair). 3.10: the change is noted as derived (markChanged), so it never wins over
     * a change made on another device that this one has not pulled yet.
     * `fn` is synchronous and returns `{ ride, streams? }` to write, or null for nothing.
     * @param {string} id @param {(ride: Ride, streams: Streams|null) => ({ ride: Ride, streams?: Streams }|null)} fn
     * @returns {Promise<{ ride: Ride, streams?: Streams }|null>} what was written; null when gone or nothing to do
     */
    async rewrite(id, fn) {
      if (typeof fn !== 'function') throw new TypeError('rides.rewrite: fn must be a function');
      if (!isKey(id)) return null;
      return run(withKv(['rides', 'streams']), 'readwrite', 'strict', async (tx) => {
        const rideStore = tx.objectStore('rides');
        const streamStore = tx.objectStore('streams');
        const ride = await req(rideStore.get(id));
        if (!ride) return null;
        const streams = (await req(streamStore.get(id))) ?? null;
        const out = fn(ride, streams);
        if (!out?.ride) return null;
        assertRide(out.ride);
        if (out.ride.id !== ride.id) throw new TypeError('rides.rewrite: the id never changes');
        if (out.streams) assertStreams(out.streams);
        rideStore.put(out.ride);
        if (out.streams) streamStore.put(out.streams, id);
        await noteChanged(tx, out.streams ? [rideKey(id), streamsKey(id)] : [rideKey(id)], { derived: true });
        return out;
      });
    },

    /**
     * Save many rides in one transaction (recalculate all, restore), optionally with their streams.
     * @param {Ride[]} list @param {Map<string, Streams>|Record<string, Streams>|null} [streamsById]
     * @returns {Promise<number>} rides written
     */
    async putMany(list, streamsById = null) {
      const all = [...(list ?? [])];
      all.forEach(assertRide);
      const entries = streamsById instanceof Map ? [...streamsById] : Object.entries(streamsById ?? {});
      entries.forEach(([, s]) => assertStreams(s));
      return run(withKv(['rides', 'streams']), 'readwrite', 'strict', async (tx) => {
        for (const ride of all) tx.objectStore('rides').put(ride);
        for (const [id, s] of entries) tx.objectStore('streams').put(s, id);
        await noteChanged(tx, [...all.map((r) => rideKey(r.id)), ...entries.map(([id]) => streamsKey(id))]);
        return all.length;
      });
    },
  };

  const streams = {
    /** Save a ride's streams (strict). @param {string} id @param {Streams} value */
    async put(id, value) {
      if (!isKey(id)) throw new TypeError('streams.put: id must be a ride id');
      assertStreams(value);
      await run(withKv(['streams']), 'readwrite', 'strict', async (tx) => {
        tx.objectStore('streams').put(value, id);
        await noteChanged(tx, [streamsKey(id)]);
      });
    },

    /** @param {string} id @returns {Promise<Streams|null>} */
    async get(id) {
      if (!isKey(id)) return null;
      return run(['streams'], 'readonly', null, async (tx) => (await req(tx.objectStore('streams').get(id))) ?? null);
    },
  };

  const kv = {
    /** @param {string} key @param {*} [fallback] returned when the key is missing @returns {Promise<*>} */
    async get(key, fallback = null) {
      const value = await run(['kv'], 'readonly', null, (tx) => req(tx.objectStore('kv').get(key)));
      return value === undefined ? fallback : value;
    },

    /**
     * Store a value ('settings', 'activeRide', 'lastFinished', …). Relaxed durability by default;
     * `undefined` deletes the key. @param {string} key @param {*} value
     * @param {{ durability?: 'relaxed'|'strict'|'default' }} [opts]
     */
    async set(key, value, { durability = 'relaxed' } = {}) {
      if (value === undefined) return kv.delete(key);
      await run(['kv'], 'readwrite', durability, (tx) => { tx.objectStore('kv').put(value, key); });
    },

    /** @param {string} key */
    async delete(key) {
      await run(['kv'], 'readwrite', 'relaxed', (tx) => { tx.objectStore('kv').delete(key); });
    },
  };

  /**
   * 3.10 cloud sync's access (ARCHITECTURE §12; js/cloud/sync.js): the sync record, the keys stored here, records by
   * id, and remote rows written in one transaction that re-reads the change notes first (a change made here after the
   * row's time keeps its place: `wins(row, notedAt)` decides). Writes made here through `apply` are not noted.
   */
  const sync = {
    /** kv 'sync', or null. @returns {Promise<object|null>} */
    async get() {
      return run(['kv'], 'readonly', null, async (tx) => (await req(tx.objectStore('kv').get(SYNC_KV))) ?? null);
    },

    /**
     * Read-modify-write the sync record in one transaction; `fn(current|null)` returns the next record, or
     * undefined to leave it. @param {(rec: object|null) => object|undefined} fn @returns {Promise<object|null>}
     */
    async update(fn) {
      if (typeof fn !== 'function') throw new TypeError('sync.update: fn must be a function');
      return run(['kv'], 'readwrite', 'strict', async (tx) => {
        const store = tx.objectStore('kv');
        const cur = (await req(store.get(SYNC_KV))) ?? null;
        const next = fn(cur);
        if (next === undefined) return cur;
        store.put(next, SYNC_KV);
        return next;
      });
    },

    /** The ids of every stored ride record and streams record. @returns {Promise<{ rides: string[], streams: string[] }>} */
    async keys() {
      return run(['rides', 'streams'], 'readonly', null, async (tx) => {
        const [rideIds, streamIds] = await Promise.all([req(tx.objectStore('rides').getAllKeys()),
          req(tx.objectStore('streams').getAllKeys())]);
        return { rides: rideIds, streams: streamIds };
      });
    },

    /**
     * Records by id, in one read. @param {{ rides?: string[], streams?: string[] }} ids
     * @returns {Promise<{ rides: Map<string, Ride|null>, streams: Map<string, Streams|null> }>}
     */
    async read({ rides: rideIds = [], streams: streamIds = [] } = {}) {
      return run(['rides', 'streams'], 'readonly', null, async (tx) => {
        const rideStore = tx.objectStore('rides');
        const streamStore = tx.objectStore('streams');
        const [a, b] = await Promise.all([
          Promise.all(rideIds.filter(isKey).map((id) => req(rideStore.get(id)))),
          Promise.all(streamIds.filter(isKey).map((id) => req(streamStore.get(id)))),
        ]);
        const okRides = rideIds.filter(isKey);
        const okStreams = streamIds.filter(isKey);
        return { rides: new Map(okRides.map((id, i) => [id, a[i] ?? null])),
          streams: new Map(okStreams.map((id, i) => [id, b[i] ?? null])) };
      });
    },

    /**
     * Write remote rows of kind 'ride' / 'streams' ({ kind, id, data, deleted, updated_at, device }) in one strict
     * transaction with the change notes: a row is written when `wins(row, notedAt)` says so (notedAt: this phone's
     * note for its key, or undefined), and its note is then dropped. A ride's deletion takes its streams too. Rows
     * whose data fails the backup checks are skipped. Nothing written here is noted as a change.
     * @param {object[]} rows @param {(row: object, notedAt: number|undefined) => boolean} wins
     * @returns {Promise<{ changed: string[], skipped: number }>} changed: the record ids written or deleted
     */
    async apply(rows, wins) {
      if (typeof wins !== 'function') throw new TypeError('sync.apply: wins must be a function');
      const list = [...(rows ?? [])].filter((r) => isObj(r) && (r.kind === 'ride' || r.kind === 'streams')
        && typeof r.id === 'string' && r.id && r.id.length <= MAX_ID_LENGTH);
      if (!list.length) return { changed: [], skipped: 0 };
      return run(['rides', 'streams', 'kv'], 'readwrite', 'strict', async (tx) => {
        const rideStore = tx.objectStore('rides');
        const streamStore = tx.objectStore('streams');
        const kvStore = tx.objectStore('kv');
        const rec = (await req(kvStore.get(SYNC_KV))) ?? { v: 1 };
        const dirty = isObj(rec.dirty) ? { ...rec.dirty } : {};
        const made = isObj(rec.derived) ? { ...rec.derived } : null;
        const changed = new Set();
        let skipped = 0;
        for (const row of list) {
          const key = `${row.kind}:${row.id}`;
          if (!wins(row, Object.hasOwn(dirty, key) ? dirty[key] : undefined)) {
            skipped++;
            continue;
          }
          if (row.kind === 'ride') {
            if (row.deleted) {
              rideStore.delete(row.id);
              streamStore.delete(row.id);
            } else {
              const ride = checkRide(row.data);
              if (!ride || ride.id !== row.id) { skipped++; continue; }
              rideStore.put(ride);
            }
          } else if (row.deleted) {
            streamStore.delete(row.id);
          } else {
            const s = checkStreams(row.data);
            if (!s) { skipped++; continue; }
            streamStore.put(s, row.id);
          }
          delete dirty[key];
          if (made) delete made[key];
          changed.add(row.id);
        }
        kvStore.put(made ? { ...rec, dirty, derived: made } : { ...rec, dirty }, SYNC_KV);
        return { changed: [...changed], skipped };
      });
    },
  };

  /**
   * Everything needed to restore this phone: `{ app: 'momentum', schema: 2, exportedAt, settings, rides,
   * streams }` (streams keyed by ride id; rides: every kind of record) plus, when the phone has one, `library`
   * (kv 'library', 2.0) and `weights` (kv 'weights', the weight log, D54). Turn it into a file with toBackupText() from
   * export.js. Per-device records (activeRide, activeStrength, the caches, the card memory) never go in.
   * @param {{ now?: number }} [opts]
   */
  async function exportBackup({ now = Date.now() } = {}) {
    const parts = await run(['rides', 'streams', 'kv'], 'readonly', null, (tx) => Promise.all([
      req(tx.objectStore('rides').getAll()),
      req(tx.objectStore('streams').getAllKeys()),
      req(tx.objectStore('streams').getAll()),
      req(tx.objectStore('kv').get('settings')),
      req(tx.objectStore('kv').get(LIBRARY_KV)),
      req(tx.objectStore('kv').get(WEIGHT_KV)),
      ...HEALTH_LOGS.map((log) => req(tx.objectStore('kv').get(logKey(log.name)))),
    ]));
    const [rideList, ids, values, settings, library, weights, ...logs] = parts;
    const map = new Map(ids.map((id, i) => [id, values[i]]));
    return buildBackup({ settings: settings ?? null, rides: rideList, streams: map, exportedAt: now,
      library: library ?? null, weights: weights ?? null,
      health: Object.fromEntries(HEALTH_LOGS.map((log, i) => [log.name, logs[i] ?? null])) });
  }

  /**
   * Restore a backup in one strict transaction (all or nothing). 'merge' keeps the rides on the phone
   * and adds the missing ones; 'replace' deletes the phone's rides first. Settings are NOT written: they
   * come back as `settings` for the caller to apply (mergeSettings + saveSettings) if wanted, with the file's
   * `exportedAt` (the date of that backup, for the last-backup date of a phone without one). 2.0: every kind of
   * record is restored the same way (Replace removes the phone's workouts too), and the library is not written
   * either: it comes back as `library` (null when the file has none) for the caller to apply through
   * ctx.library.update((lib) => restoredLibrary(lib, library, mode) ?? lib).
   * @param {string|object} input file text or parsed object
   * @param {{ mode?: 'merge'|'replace' }} [opts]
   * @returns {Promise<{ added: number, skipped: number, invalid: number, settings: object|null,
   *   exportedAt: number|null, library: object|null, weights: object|null }>} weights (D54): the file's weight log,
   *   written by the caller too (weight-store.js writeRestoredWeights); `health` (4.0, D59): the health trackers' logs,
   *   the same way (ctx.health.restore)
   * @throws {DbError} 'not-a-backup' before anything is written; 'quota' when storage is full
   */
  async function importBackup(input, { mode = 'merge' } = {}) {
    if (mode !== 'merge' && mode !== 'replace') throw new TypeError(`importBackup: unknown mode "${mode}"`);
    const backup = parseBackup(input);
    return run(withKv(['rides', 'streams']), 'readwrite', 'strict', async (tx) => {
      const rideStore = tx.objectStore('rides');
      const streamStore = tx.objectStore('streams');
      const existing = mode === 'merge' ? await req(rideStore.getAllKeys()) : [];
      // 3.10 (§12): a Replace removes this phone's other records, so the cloud hears of those deletions too
      const replaced = track && mode === 'replace'
        ? [...(await req(rideStore.getAllKeys())).map(rideKey), ...(await req(streamStore.getAllKeys())).map(streamsKey)]
        : [];
      const plan = mergeBackup(backup, existing, { mode });
      if (plan.clear) {
        rideStore.clear();
        streamStore.clear();
      }
      for (const ride of plan.rides) rideStore.put(ride);
      for (const [id, s] of plan.streams) streamStore.put(s, id);
      await noteChanged(tx, [...new Set([...replaced, ...plan.rides.map((r) => rideKey(r.id)),
        ...plan.streams.map(([id]) => streamsKey(id))])]);
      return { added: plan.added, skipped: plan.skipped, invalid: backup.invalid, settings: backup.settings,
        exportedAt: backup.exportedAt ?? null, library: backup.library ?? null, weights: backup.weights ?? null,
        health: backup.health ?? null };
    });
  }

  /** Delete every ride, stream and kv entry (Settings › Delete all data). */
  async function clearAll() {
    await run(['rides', 'streams', 'kv'], 'readwrite', 'strict', (tx) => {
      for (const store of ['rides', 'streams', 'kv']) tx.objectStore(store).clear();
    });
  }

  /** Ask the browser to protect our storage from eviction. @returns {Promise<boolean>} protected */
  async function requestPersistence() {
    const storage = getStorage();
    if (typeof storage?.persist !== 'function') return false;
    try {
      if (typeof storage.persisted === 'function' && await storage.persisted()) return true;
      return Boolean(await storage.persist());
    } catch {
      return false;
    }
  }

  /**
   * Storage use for Settings › Storage. Each field is null when the browser does not say.
   * @returns {Promise<{ usage: number|null, quota: number|null, persisted: boolean|null }>}
   */
  async function estimate() {
    const storage = getStorage();
    const out = { usage: null, quota: null, persisted: null };
    try {
      if (typeof storage?.estimate === 'function') {
        const e = await storage.estimate();
        out.usage = isNum(e?.usage) ? e.usage : null;
        out.quota = isNum(e?.quota) ? e.quota : null;
      }
    } catch {
      // keep nulls
    }
    try {
      if (typeof storage?.persisted === 'function') out.persisted = Boolean(await storage.persisted());
    } catch {
      // keep null
    }
    return out;
  }

  return {
    name, openDb, close, rides, streams, kv, sync, tracking: track,
    exportBackup, importBackup, clearAll, requestPersistence, estimate,
  };
}

// ---- the app's database ('momentum-bike') -------------------------------------------------------

const main = createDb({ track: true });   // 3.10: the app's own database notes its changes for cloud sync (§12)

/** Open (once) the app database; rejects with DbError 'unavailable' (e.g. blocked storage) or 'blocked'. */
export const openDb = main.openDb;
/** Ride records: put(ride, streams?), get, list (newest first), count, delete, deleteMany, update, rewrite, putMany. */
export const rides = main.rides;
/** Per-second streams keyed by ride id: put(id, streams), get(id). */
export const streams = main.streams;
/** Small records: get(key, fallback), set(key, value), delete(key). */
export const kv = main.kv;
/** @see createDb */
export const exportBackup = main.exportBackup;
/** @see createDb */
export const importBackup = main.importBackup;
/** @see createDb */
export const clearAll = main.clearAll;
/** @see createDb */
export const requestPersistence = main.requestPersistence;
/** @see createDb */
export const estimate = main.estimate;
/** 3.10 cloud sync's access (§12): get, update, keys, read, apply. @see createDb */
export const sync = main.sync;

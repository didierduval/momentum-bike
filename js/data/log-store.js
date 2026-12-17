// The health trackers' store (4.0, ARCHITECTURE §10 D59): one log per tracker — water, food, fasts, doses, heights… —
// as one kv record { v, updatedAt, entries }, the weight log's way (js/data/weight-store.js) made general. Each entry
// is checked by its tracker's own pure `clean(entry)` (null: dropped), keeps its identity while it does not change
// (adding one entry checks one entry, whatever the log's length) and is frozen: change an entry by putting a new object
// with its id. Writes run one after the other; each emits the log's own event, { [name]: next, prev } ('water', 'food'…).
// A log saved by a newer Momentum is shown and never written (err.code 'readonly'). A log that could not be read is
// never written over: the next change reads it again first, and is refused when that fails too (err.code 'unread').
// Cloud sync takes a log through logSource(): a doc per entry, '<kind>:<id>'. Browser-free: tests pass a fake kv.

import { newEntryId } from '../core/log-entry.js';

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
/** Oldest first, then by id, so every device has the same order. */
const byTime = (a, b) => a.at - b.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

function deepFreeze(v) {
  if (v === null || typeof v !== 'object' || Object.isFrozen(v)) return v;
  Object.freeze(v);
  for (const x of Object.values(v)) deepFreeze(x);
  return v;
}

/**
 * @typedef {object} LogSpec
 * @property {string} name the log's name: ctx.health.<name>, its event and its place in a backup
 * @property {string} kind its kind in the cloud (one doc per entry)
 * @property {(entry: unknown) => object|null} clean an entry as stored (with `id` and `at`), or null
 * @property {number} [limit] at most this many entries (the newest kept)
 * @property {number} [version] its format
 */

/** A log's kv key. @param {string} name */
export const logKey = (name) => `log.${name}`;

/**
 * A raw record as this app reads it: the entries cleaned, each id once (the first kept), oldest first, at most `limit`.
 * A newer format keeps its `v` and gets `readOnly: true`. Never throws.
 * @param {LogSpec} spec @param {unknown} raw @param {WeakSet<object>} [known] entries already clean
 * @returns {{ v: number, updatedAt: number|null, entries: readonly object[], readOnly?: true }}
 */
export function readLog(spec, raw, known = new WeakSet()) {
  const { clean, limit = 20_000, version = 1 } = spec;
  const src = isObj(raw) ? raw : {};
  const seen = new Set();
  const entries = [];
  for (const e of Array.isArray(src.entries) ? src.entries : []) {
    let x = null;
    if (isObj(e) && known.has(e)) x = e;
    else {
      try {
        x = deepFreeze(clean(e));
      } catch (err) {
        console.warn(`[${spec.name}] entry not readable`, err);
      }
      if (x) known.add(x);
    }
    if (!x || seen.has(x.id)) continue;
    seen.add(x.id);
    entries.push(x);
  }
  entries.sort(byTime);
  const out = { v: version, updatedAt: isNum(src.updatedAt) && src.updatedAt > 0 ? src.updatedAt : null,
    entries: Object.freeze(entries.length > limit ? entries.slice(-limit) : entries) };
  if (isNum(src.v) && src.v > version) return Object.freeze({ ...out, v: src.v, readOnly: true });
  return Object.freeze(out);
}

/**
 * One log's store.
 * @param {LogSpec} spec
 * @param {{ kv: { get: (key: string, fallback: any) => Promise<any>, set: (key: string, value: any) => Promise<any> },
 *   emit?: (type: string, payload: object) => void, now?: () => number }} deps
 */
export function createLogStore(spec, { kv, emit = () => {}, now = Date.now } = {}) {
  const key = logKey(spec.name);
  const known = new WeakSet();
  let rec = readLog(spec, null, known);
  let isRead = false;   // `rec` is what is stored; false until a read worked
  let chain = Promise.resolve();
  const queue = (job) => {
    const run = chain.then(job);
    chain = run.catch(() => {});
    return run;
  };
  const tell = (payload) => {
    try {
      emit(spec.name, payload);
    } catch (err) {
      console.error(`[${spec.name}] event failed`, err);
    }
  };
  const reread = async () => {
    rec = readLog(spec, await kv.get(key, null), known);
    isRead = true;
  };
  /** Before a change: the log as stored, read now when the last read failed. Told as a load: nothing changed. */
  const sure = async () => {
    if (isRead) return;
    try {
      await reread();
    } catch (err) {
      throw Object.assign(new Error(`${spec.name}: not readable`, { cause: err }), { code: 'unread' });
    }
    tell({ [spec.name]: rec, prev: rec, loaded: true });
  };
  /** Write the entries as the next record, then tell (`more` goes with the event). */
  const write = async (entries, more = {}) => {
    if (rec.readOnly === true) {
      throw Object.assign(new Error(`${spec.name}: saved by a newer Momentum`), { code: 'readonly' });
    }
    const next = readLog(spec, { v: rec.v, updatedAt: now(), entries }, known);
    await kv.set(key, { v: next.v, updatedAt: next.updatedAt, entries: [...next.entries] });
    const prev = rec;
    rec = next;
    tell({ [spec.name]: next, prev, ...more });
    return next;
  };
  const find = (id) => rec.entries.find((e) => e.id === id) ?? null;
  const store = {
    name: spec.name,
    kind: spec.kind,
    /** The record now (frozen): { v, updatedAt, entries }. */
    get: () => rec,
    /** The entries, oldest first (frozen). */
    entries: () => rec.entries,
    /** 4.1: whether these are the stored entries: false before load(), and when they could not be read. */
    loaded: () => isRead,
    /** One entry, or null. @param {string} id */
    find,
    /** Read the stored record (at start-up, after a restore or Delete all). */
    load: () => queue(async () => {
      const prev = rec;
      isRead = false;
      try {
        await reread();
      } catch (err) {
        console.warn(`[${spec.name}] not readable`, err);
      }
      tell({ [spec.name]: rec, prev, loaded: true });
      return rec;
    }),
    /**
     * Add an entry (an id is made when it has none) or replace the one with its id. @param {object} entry
     * @returns {Promise<object>} the entry as stored; rejects with err.code 'invalid' when it does not pass `clean`
     */
    put: (entry) => queue(async () => {
      await sure();
      const at = isNum(entry?.at) ? entry.at : now();
      const x = deepFreeze(spec.clean({ ...entry, at, id: entry?.id || newEntryId(spec.kind[0], at) }));
      if (!x) throw Object.assign(new Error(`${spec.name}: entry not valid`), { code: 'invalid' });
      known.add(x);
      await write([...rec.entries.filter((e) => e.id !== x.id), x]);
      return x;
    }),
    /** Remove an entry. @param {string} id @returns {Promise<object|null>} the removed entry (put it back to undo) */
    remove: (id) => queue(async () => {
      await sure();
      const gone = find(id);
      if (gone) await write(rec.entries.filter((e) => e.id !== id));
      return gone;
    }),
    /**
     * Change the whole list at once. @param {(entries: object[]) => object[]} fn
     * @param {{ synced?: boolean }} [o] synced: another device's changes; the event says so
     */
    update: (fn, { synced = false } = {}) => queue(async () => {
      await sure();
      return write((await fn([...rec.entries])) ?? rec.entries, synced ? { synced: true } : {});
    }),
    /**
     * A backup's record: 'replace' takes the file's entries, 'merge' adds the ids this phone does not have. Nothing
     * happens without entries in the file (merge), or with a newer format on either side.
     * @param {unknown} incoming @param {'merge'|'replace'} [mode] @returns {Promise<object|null>}
     */
    restore: (incoming, mode = 'merge') => queue(async () => {
      if (!isObj(incoming)) return null;
      await sure();
      const file = readLog(spec, incoming, known);
      if (file.readOnly || rec.readOnly) return null;
      if (mode === 'replace') return write(file.entries);
      const have = new Set(rec.entries.map((e) => e.id));
      const more = file.entries.filter((e) => !have.has(e.id));
      return more.length ? write([...rec.entries, ...more]) : null;
    }),
  };
  return store;
}

/**
 * A log as a cloud sync source (ARCHITECTURE §12.3; js/cloud/sync.js SyncSource): an entry per doc, '<kind>:<id>'.
 * @param {ReturnType<typeof createLogStore>} store @param {LogSpec} spec
 */
export function logSource(store, spec) {
  return {
    name: spec.name,
    kinds: [spec.kind],
    owns: (kind) => kind === spec.kind,
    docs: (rec) => new Map((Array.isArray(rec?.entries) ? rec.entries : []).map((e) => [`${spec.kind}:${e.id}`, e])),
    get: () => store.get(),
    apply: (rows) => store.update((entries) => {
      const byId = new Map(entries.map((e) => [e.id, e]));
      for (const row of rows) {
        if (row.deleted) {
          byId.delete(row.id);
          continue;
        }
        const entry = spec.clean(row.data);
        if (entry && entry.id === row.id) byId.set(row.id, entry);
      }
      return [...byId.values()];
    }, { synced: true }),
    locked: () => store.get()?.readOnly === true,
    unread: () => store.loaded() === false,   // 4.17.1: what could not be read is not gone
    empty: readLog(spec, null),
  };
}

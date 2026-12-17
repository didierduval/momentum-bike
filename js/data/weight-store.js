// The weight log's store (UX §7.68, ARCHITECTURE §10 D54): kv 'weights' through js/data/db.js's kv, the way ctx.library
// keeps kv 'library' (js/app.js createLibraryStore). load() reads and validates it (at start-up, after a restore or
// Delete all); get() is that validated copy, read-only; update(fn) is a serialized read-modify-write — the stored
// record read again, fn(copy) returns the next record (or changes the copy), which is validated, stamped (v, updatedAt),
// written, then emitted as 'weights' { weights, prev } (js/app.js then sets the profile weight from the latest
// weigh-in). A log saved by a newer Momentum is never written (err.code 'readonly'), nor one that cannot be read just
// now (4.0: err.code 'unread'), so a failed read never costs the log. Cloud sync (3.10) takes this
// store through weightSource() below (3.11): its entries sync one by one by id. Browser-free: tests pass a fake kv.

import { WEIGHT_KV, WEIGHT_VERSION, cleanEntry, restoredWeights, validateWeights } from '../core/weight.js';

/**
 * @param {{ kv: { get: (key: string, fallback: any) => Promise<any>, set: (key: string, value: any) => Promise<any> },
 *   emit?: (type: string, payload: object) => void, now?: () => number }} deps
 * @returns {{ get(): object, loaded(): boolean, load(): Promise<object>, update(fn: (rec: object) => object|void): Promise<object> }}
 */
export function createWeightStore({ kv, emit = () => {}, now = Date.now } = {}) {
  let rec = validateWeights(null);
  let isRead = false;   // 4.17.1 `rec` is what is stored; false until a read worked
  let chain = Promise.resolve();
  const queue = (job) => {
    const run = chain.then(job);
    chain = run.catch(() => {});
    return run;
  };
  const reread = async () => {
    rec = validateWeights(await kv.get(WEIGHT_KV, null));
    isRead = true;
    return rec;
  };
  return {
    get: () => rec,
    /** 4.17.1: whether this is the stored log: false before load(), and when it could not be read. */
    loaded: () => isRead,
    load: () => queue(async () => {
      const prev = rec;
      isRead = false;
      try {
        await reread();
      } catch (err) {
        console.warn('[weights] not readable', err);
      }
      const next = rec;
      if (next !== prev) {
        try {
          emit('weights', { weights: next, prev, loaded: true });   // a load, not a change (Health Connect: 3.12)
        } catch (err) {
          console.error('[weights] event failed', err);
        }
      }
      return next;
    }),
    update: (fn) => queue(async () => {
      try {
        await reread();
      } catch (err) {
        throw Object.assign(new Error('the weight log is not readable', { cause: err }), { code: 'unread' });
      }
      if (rec.readOnly === true) throw Object.assign(new Error('the weight log was saved by a newer Momentum'),
        { code: 'readonly' });
      const draft = structuredClone(rec);
      const out = await fn(draft);
      const next = validateWeights({ ...(out && typeof out === 'object' ? out : draft), v: WEIGHT_VERSION,
        updatedAt: now() });
      await kv.set(WEIGHT_KV, next);
      const prev = rec;
      rec = next;
      try {
        emit('weights', { weights: next, prev });
      } catch (err) {
        console.error('[weights] event failed', err);
      }
      return next;
    }),
  };
}

/**
 * Write the weight log a restore leaves on this phone (Settings › Restore, History's restore), through the store
 * (ctx.weights): restoredWeights() decides; a file without a log, or a newer log on either side, writes nothing. A
 * failed write is logged and answers null: the restored records stand.
 * @param {{ get?: () => unknown, update?: (fn: (cur: unknown) => unknown) => unknown }|null|undefined} store
 * @param {unknown} incoming importBackup()'s `weights`
 * @param {'merge'|'replace'} mode
 * @returns {Promise<object|null>} the log written, or null
 */
export async function writeRestoredWeights(store, incoming, mode) {
  if (typeof store?.get !== 'function' || typeof store?.update !== 'function' || !incoming) return null;
  try {
    if (!restoredWeights(store.get(), incoming, mode)) return null;
    // 4.17.1: merged into what is stored, read again here: the log in memory is empty when it could not be read at the start
    return await store.update((cur) => restoredWeights(cur, incoming, mode) ?? cur);
  } catch (err) {
    console.warn('[weights] the backup\'s weight log was not restored', err);
    return null;
  }
}

/**
 * The weight log as a cloud sync source (3.11, ARCHITECTURE §12.3; js/cloud/sync.js SyncSource): an entry per doc,
 * 'weight:<id>'. A remote entry that won is cleaned (cleanEntry) and replaces its id here; a deleted doc removes its
 * entry. A log saved by a newer Momentum syncs neither way (locked), as the store never writes it.
 * @param {{ get(): object, update(fn: (rec: object) => object|void): Promise<object> }} store createWeightStore()
 */
export function weightSource(store) {
  return {
    name: 'weights',
    kinds: ['weight'],
    owns: (kind) => kind === 'weight',
    docs: (rec) => new Map((Array.isArray(rec?.entries) ? rec.entries : []).map((e) => [`weight:${e.id}`, e])),
    get: () => store.get(),
    apply: (rows) => store.update((draft) => {
      const byId = new Map(draft.entries.map((e) => [e.id, e]));
      for (const row of rows) {
        if (row.deleted) {
          byId.delete(row.id);
          continue;
        }
        const entry = cleanEntry(row.data);
        if (entry && entry.id === row.id) byId.set(row.id, entry);
      }
      return { ...draft, entries: [...byId.values()] };
    }),
    locked: () => store.get()?.readOnly === true,
    unread: () => store.loaded?.() === false,   // 4.17.1: what could not be read is not gone
    empty: validateWeights(null),
  };
}

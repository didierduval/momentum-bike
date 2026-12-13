// The weight log and Health Connect (3.12, ARCHITECTURE §11.7), in the Android app only, while Health Connect is on.
// A weigh-in added or changed in Momentum (D54) is written there with the log's id, so writing it again replaces it,
// and one that leaves the log (deleted here, on another device, by a Replace restore) leaves Health Connect too (3.13);
// the weigh-ins other apps share there (a smart scale's, the last IMPORT_DAYS days) come into the log once each, as
// 'hc-<record id>', unless the log has it already (within SAME_MS and SAME_KG: another app's copy of it, 3.13).
// One from Health Connect never goes back to it, and one deleted or skipped here stays out: its id is remembered on
// this phone. The store's own load ('weights' with `loaded`) writes nothing. Pure helpers first.

import { cleanEntry, withEntry } from '../core/weight.js';

export const HC_PREFIX = 'hc-';
export const IMPORT_DAYS = 30;
export const WRITE_MAX = 50;   // a restore or a first sync writes its newest weigh-ins only
export const SEEN_KEY = 'momentum.health.weights';
export const SAME_MS = 15 * 60_000;   // another app's copy of a weigh-in, or a scale's reading also typed in here
export const SAME_KG = 0.05;
const SEEN_MAX = 1000;
const DAY_MS = 86_400_000;

/**
 * The weigh-ins of `next` that go to Health Connect: new or changed since `prev`, with a weight, not from there;
 * the newest WRITE_MAX.
 * @param {{ entries?: object[] }|null|undefined} next
 * @param {{ entries?: object[] }|null|undefined} prev
 */
export function weighInsToWrite(next, prev) {
  const before = new Map((Array.isArray(prev?.entries) ? prev.entries : []).map((e) => [e.id, e]));
  return (Array.isArray(next?.entries) ? next.entries : [])
    .filter((e) => e?.kg != null && typeof e.id === 'string' && !e.id.startsWith(HC_PREFIX)
      && (before.get(e.id)?.kg !== e.kg || before.get(e.id)?.at !== e.at))
    .slice(-WRITE_MAX);
}

/**
 * The log's own weigh-ins that leave Health Connect (3.13): in `prev` with a weight, and gone from `next` or without
 * one now (deleted here, on another device through sync, by a Replace restore). Other apps' ('hc-') stay theirs.
 * @param {{ entries?: object[] }|null|undefined} next
 * @param {{ entries?: object[] }|null|undefined} prev
 * @returns {string[]} ids
 */
export function weighInsToRemove(next, prev) {
  const after = new Map((Array.isArray(next?.entries) ? next.entries : []).map((e) => [e.id, e]));
  return (Array.isArray(prev?.entries) ? prev.entries : [])
    .filter((e) => e?.kg != null && typeof e.id === 'string' && !e.id.startsWith(HC_PREFIX) && after.get(e.id)?.kg == null)
    .map((e) => e.id);
}

/**
 * Health Connect's weigh-ins from other apps as log entries: ids not in the log and not taken before. One within
 * SAME_MS and SAME_KG of a weigh-in the log has (another app's copy of it) is not taken, and joins `seen` (3.13).
 * @param {unknown} rows health.read('weight') — `{ time, value, id, source, mine }`, kg
 * @param {{ entries?: object[] }|null|undefined} log
 * @param {Set<string>} seen
 */
export function weighInsFromHealth(rows, log, seen) {
  const entries = Array.isArray(log?.entries) ? log.entries : [];
  const have = new Set(entries.map((e) => e.id));
  const near = entries.filter((e) => e?.kg != null && Number.isFinite(e.at)).map((e) => [e.at, e.kg]);
  const same = (at, kg) => near.some(([t, k]) => Math.abs(t - at) <= SAME_MS && Math.abs(k - kg) <= SAME_KG + 1e-9);
  const out = [];
  for (const r of Array.isArray(rows) ? rows : []) {
    if (!r || r.mine === true || typeof r.id !== 'string' || !r.id) continue;
    const id = `${HC_PREFIX}${r.id}`.slice(0, 40);
    if (have.has(id) || seen.has(id)) continue;
    const entry = cleanEntry({ id, at: r.time, kg: r.value });
    if (entry?.kg == null) continue;
    if (same(entry.at, entry.kg)) {
      seen.add(id);
      continue;
    }
    have.add(id);
    near.push([entry.at, entry.kg]);
    out.push(entry);
  }
  return out;
}

/**
 * The ids of other apps' records this phone has taken in or left out, kept in localStorage under `key`, so they stay
 * out once deleted here (4.3: the heights' too, health-logs.js).
 * @param {Storage|null} storage @param {string} key
 */
export function seenIds(storage, key) {
  return {
    read: () => {
      try {
        const list = JSON.parse(storage?.getItem(key) ?? '[]');
        return new Set(Array.isArray(list) ? list.filter((x) => typeof x === 'string') : []);
      } catch {
        return new Set();
      }
    },
    write: (seen) => {
      try {
        storage?.setItem(key, JSON.stringify([...seen].slice(-SEEN_MAX)));
      } catch {
        // full or blocked: one deleted here may come back once
      }
    },
  };
}

/**
 * Link the weight log to Health Connect. Writes follow the log's change event (onWeights: the caller subscribes to
 * 'weights', an app event, not the bridge's); pull() takes Health Connect's in.
 * @param {{ health: { status: object|null, read: Function, write: Function, remove: Function }, weights: { get(): object,
 *   update(fn: Function): Promise<object> }, onWeights: (fn: (p: object) => void) => unknown, storage?: Storage|null,
 *   now?: () => number }} deps
 * @returns {{ pull(): Promise<number> }} pull resolves to the number of weigh-ins added
 */
export function linkWeights({ health, weights, onWeights, storage = globalThis.localStorage ?? null, now = Date.now }) {
  const on = () => health?.status?.on === true;
  const taken = seenIds(storage, SEEN_KEY);

  onWeights((p) => {
    if (p?.loaded || !on()) return;
    for (const e of weighInsToWrite(p?.weights, p?.prev)) {
      Promise.resolve()
        .then(() => health.write('weight', e.kg, { time: e.at, id: e.id, version: now() }))
        .catch((err) => console.warn('[health] a weigh-in was not written', err));
    }
    const gone = weighInsToRemove(p?.weights, p?.prev);
    for (let i = 0; i < gone.length; i += WRITE_MAX) {
      const ids = gone.slice(i, i + WRITE_MAX);
      Promise.resolve()
        .then(() => health.remove('weight', ids))
        .catch((err) => console.warn('[health] weigh-ins were not removed', err));
    }
  });

  let busy = null;
  const pull = () => {
    if (!on()) return Promise.resolve(0);
    busy ??= (async () => {
      const at = now();
      const rows = await health.read('weight', { since: at - IMPORT_DAYS * DAY_MS, until: at + 60_000 });
      const seen = taken.read();
      const size = seen.size;
      const add = weighInsFromHealth(rows, weights.get(), seen);
      if (add.length) await weights.update((rec) => add.reduce((r, e) => withEntry(r, e), rec));
      for (const e of add) seen.add(e.id);
      if (seen.size !== size) taken.write(seen);
      return add.length;
    })().catch((err) => {
      console.warn('[health] weigh-ins were not read', err);
      return 0;
    }).finally(() => {
      busy = null;
    });
    return busy;
  };
  return { pull };
}

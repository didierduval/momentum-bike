// The weight log and Health Connect (3.12, ARCHITECTURE §11.7), in the Android app only, while Health Connect is on.
// A weigh-in added or changed in Momentum (D54) is written there with the log's id, so writing it again replaces it;
// the weigh-ins other apps share there (a smart scale's, the last IMPORT_DAYS days) come into the log once each, as
// 'hc-<record id>'. One from Health Connect never goes back to it, and one deleted here stays deleted: its id is
// remembered on this phone. The store's own load ('weights' with `loaded`) writes nothing. Pure helpers first.

import { cleanEntry, withEntry } from '../core/weight.js';

export const HC_PREFIX = 'hc-';
export const IMPORT_DAYS = 30;
export const WRITE_MAX = 50;   // a restore or a first sync writes its newest weigh-ins only
export const SEEN_KEY = 'momentum.health.weights';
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
 * Health Connect's weigh-ins from other apps as log entries: ids not in the log and not taken before.
 * @param {unknown} rows health.read('weight') — `{ time, value, id, source, mine }`, kg
 * @param {{ entries?: object[] }|null|undefined} log
 * @param {Set<string>} seen
 */
export function weighInsFromHealth(rows, log, seen) {
  const have = new Set((Array.isArray(log?.entries) ? log.entries : []).map((e) => e.id));
  const out = [];
  for (const r of Array.isArray(rows) ? rows : []) {
    if (!r || r.mine === true || typeof r.id !== 'string' || !r.id) continue;
    const id = `${HC_PREFIX}${r.id}`.slice(0, 40);
    if (have.has(id) || seen.has(id)) continue;
    const entry = cleanEntry({ id, at: r.time, kg: r.value });
    if (entry?.kg == null) continue;
    have.add(id);
    out.push(entry);
  }
  return out;
}

/**
 * Link the weight log to Health Connect. Writes follow the log's change event (onWeights: the caller subscribes to
 * 'weights', an app event, not the bridge's); pull() takes Health Connect's in.
 * @param {{ health: { status: object|null, read: Function, write: Function }, weights: { get(): object,
 *   update(fn: Function): Promise<object> }, onWeights: (fn: (p: object) => void) => unknown, storage?: Storage|null,
 *   now?: () => number }} deps
 * @returns {{ pull(): Promise<number> }} pull resolves to the number of weigh-ins added
 */
export function linkWeights({ health, weights, onWeights, storage = globalThis.localStorage ?? null, now = Date.now }) {
  const on = () => health?.status?.on === true;
  const readSeen = () => {
    try {
      const list = JSON.parse(storage?.getItem(SEEN_KEY) ?? '[]');
      return new Set(Array.isArray(list) ? list.filter((x) => typeof x === 'string') : []);
    } catch {
      return new Set();
    }
  };
  const writeSeen = (seen) => {
    try {
      storage?.setItem(SEEN_KEY, JSON.stringify([...seen].slice(-SEEN_MAX)));
    } catch {
      // full or blocked: a weigh-in deleted here may come back once
    }
  };

  onWeights((p) => {
    if (p?.loaded || !on()) return;
    for (const e of weighInsToWrite(p?.weights, p?.prev)) {
      Promise.resolve()
        .then(() => health.write('weight', e.kg, { time: e.at, id: e.id, version: now() }))
        .catch((err) => console.warn('[health] a weigh-in was not written', err));
    }
  });

  let busy = null;
  const pull = () => {
    if (!on()) return Promise.resolve(0);
    busy ??= (async () => {
      const at = now();
      const rows = await health.read('weight', { since: at - IMPORT_DAYS * DAY_MS, until: at + 60_000 });
      const seen = readSeen();
      const add = weighInsFromHealth(rows, weights.get(), seen);
      if (!add.length) return 0;
      await weights.update((rec) => add.reduce((r, e) => withEntry(r, e), rec));
      for (const e of add) seen.add(e.id);
      writeSeen(seen);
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

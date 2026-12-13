// The health trackers' logs and Health Connect (4.3, ARCHITECTURE §10 D66, §11.7), in the Android app only, while it is on.
// The rider's own heights go both ways, as the weigh-ins do (health-weights.js); another person's never go. Drinks and
// foods are written only (app 1.6.0): a drink other apps share cannot be told from the same one logged here, so reading
// them would count it twice. An entry is written with the log's id, so a change replaces it, and one that leaves the log
// (deleted here or on another device, by a Replace restore) leaves Health Connect too. A log's load writes nothing.
// Pure helpers first.

import { ME, cleanHeight, heightsOf, isGrowing, personOf } from '../core/height.js';
import { knownHeight } from '../core/settings.js';
import { HC_PREFIX, IMPORT_DAYS, WRITE_MAX, seenIds } from './health-weights.js';

export const HEIGHTS_SEEN_KEY = 'momentum.health.heights';
export const SAME_CM = 0.5;   // closer to the height we know, another app's says nothing new
const REMOVE_MAX = 200;
const DAY_MS = 86_400_000;

/** Salt is 2.5 times its sodium (EU regulation 1169/2011); Health Connect takes sodium, at most 100 g of it. */
const sodiumOf = (salt) => (salt === null || salt > 250 ? null : Math.round((salt / 2.5) * 1000) / 1000);

/** The logs that are only written: the permission each needs (the app's name for it) and what goes of an entry. */
const WRITTEN = Object.freeze({
  water: { right: 'waterWrite', of: ({ id, at, ml }) => ({ id, at, ml }) },
  food: { right: 'foodWrite', of: ({ id, at, name, meal, n: { salt, ...n } }) => ({ id, at, name, meal, ...n, sodium: sodiumOf(salt) }) },
});

/**
 * What a change of a log means for Health Connect: the entries to write (new or changed, the newest WRITE_MAX, as a
 * restore or a first sync brings many) and the ids of those that are gone.
 * @param {{ entries: object[] }} next @param {{ entries: object[] }} prev
 * @param {(e: object) => boolean} [mine] which entries go at all
 */
export function logChanges(next, prev, mine = () => true) {
  const before = new Map(prev.entries.filter(mine).map((e) => [e.id, e]));
  const now = next.entries.filter(mine);
  const stays = new Set(now.map((e) => e.id));
  return {
    write: now.filter((e) => before.get(e.id) !== e && JSON.stringify(before.get(e.id)) !== JSON.stringify(e)).slice(-WRITE_MAX),
    gone: [...before.keys()].filter((id) => !stays.has(id)),
  };
}

/**
 * The height from Health Connect that the log takes in: another app's newest one, when Momentum does not know the rider's
 * height yet, or when they still grow and it is later than the last one here and says something new. Null: none. A grown-up's
 * known height stays: what other apps share is mostly their own profile's height, typed in once, and rounded.
 * @param {{ time: number, value: number, id: string, mine: boolean }[]} rows health.read('height'), newest first, cm
 * @param {{ heights: object[], settings: object, seen: Set<string>, now: number }} o heights: the log's entries
 */
export function heightFromHealth(rows, { heights, settings, seen, now }) {
  const row = rows.find((r) => r.mine !== true && typeof r.id === 'string' && r.id);
  const entry = row ? cleanHeight({ id: `${HC_PREFIX}${row.id}`.slice(0, 40), at: row.time, who: ME, cm: row.value }) : null;
  if (!entry || seen.has(entry.id)) return null;
  const last = heightsOf(heights, ME).at(-1) ?? null;
  const known = last?.cm ?? knownHeight(settings.profile);
  if (known === null) return entry;
  const grows = isGrowing(personOf(ME, [], settings), now) === true;
  return grows && entry.at > (last?.at ?? 0) && Math.abs(entry.cm - known) >= SAME_CM ? entry : null;
}

/**
 * Link the logs. Writes follow their change events (onLog: the caller subscribes to the app's events); pull() takes a
 * height in.
 * @param {{ health: { status: object|null, check(): Promise<unknown>, can(right: string): boolean, read: Function,
 *   write: Function, writeLog: Function, remove: Function }, stores: object, settings: () => object,
 *   onLog: (log: string, fn: (p: object) => void) => unknown, storage?: Storage|null, now?: () => number }} deps
 *   stores: ctx.health
 * @returns {{ pull(): Promise<number> }} pull resolves to the number of heights added
 */
export function linkLogs({ health, stores, settings, onLog, storage = globalThis.localStorage ?? null, now = Date.now }) {
  // One change after the other, so that a drink deleted and brought back at once ends up there. Right after the start, when
  // a sync brings its changes, the app may not have said yet what is allowed: then it is asked first.
  let last = Promise.resolve();
  const follow = (log, right, job) => onLog(log, (p) => {
    if (p.loaded) return;
    last = last.then(async () => {
      if (!health.status) await health.check();
      if (health.can(right)) await job(p[log], p.prev);
    }).catch((err) => console.warn(`[health] a change of ${log} did not go`, err));
  });
  const drop = async (type, ids) => {
    for (let i = 0; i < ids.length; i += REMOVE_MAX) await health.remove(type, ids.slice(i, i + REMOVE_MAX));
  };

  for (const [log, { right, of }] of Object.entries(WRITTEN)) {
    follow(log, right, async (next, prev) => {
      const { write, gone } = logChanges(next, prev);
      await drop(log, gone);
      await health.writeLog(log, write.map((e) => ({ ...of(e), version: now() })));
    });
  }
  follow('heights', 'heightWrite', async (next, prev) => {
    const { write, gone } = logChanges(next, prev, (e) => e.who === ME && !e.id.startsWith(HC_PREFIX));
    await drop('height', gone);
    for (const e of write) await health.write('height', e.cm, { time: e.at, id: e.id, version: now() });
  });
  onLog('heights', (p) => { if (p.loaded) pull(); });   // the log may be read after the app said what is allowed

  const taken = seenIds(storage, HEIGHTS_SEEN_KEY);
  let busy = null;
  function pull() {
    if (!stores.heights.loaded() || !health.can('heightRead')) return Promise.resolve(0);
    busy ??= (async () => {
      const at = now();
      const rows = await health.read('height', { since: at - IMPORT_DAYS * DAY_MS, until: at + 60_000 });
      const seen = taken.read();
      const entry = heightFromHealth(rows, { heights: stores.heights.entries(), settings: settings(), seen, now: at });
      if (!entry) return 0;
      await stores.heights.put(entry);
      taken.write(seen.add(entry.id));   // deleted here, it stays deleted
      return 1;
    })().catch((err) => {
      console.warn('[health] heights were not read', err);
      return 0;
    }).finally(() => {
      busy = null;
    });
    return busy;
  }
  return { pull };
}

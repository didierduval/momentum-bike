// Cloud sync (3.10, ARCHITECTURE §12): every activity record and its per-second data, each item of the library and each
// section of the settings, kept the same on every device of one account. Offline first: IndexedDB stays the truth on
// each device. A change is noted with its time — rides and streams by js/data/db.js in the write's own transaction,
// the docs of each source here when its change event says they changed — pushed when online, and the other devices'
// changes are pulled. A source is a store of the app seen as docs: the library (an item per doc) and the settings (a
// section per doc) are built in; a later store registers its own (createSync's `sources`, SyncSource below). The newest change wins (its time on the device that made it; on
// a tie the larger device id), on the server (supabase/schema.sql's trigger) and here (remoteWins) alike. A deletion
// travels as a row with deleted = true (a tombstone).
// Joining an account (the first sign-in on this device, or another account than last time): the account's copy wins
// for anything both have, and what only this device has is added — every note becomes "weak" (time 0), which the
// server only inserts where it has nothing.
// What stays on each device: the language, the paired bike's and strap's Bluetooth ids, the demo-bike switch, the
// last backup date, live activities and the per-device memories (other kv records).
// 4.14 (D78): nothing goes either way without the account's consent to keep health data on the server
// (js/cloud/consent.js): every round asks it first. Taken back, the account's copy is deleted and this device starts
// afresh, so that consent given again joins the account like a new device (4.17.1: the same account again keeps the notes
// of what was changed and deleted here meanwhile).
// Pure helpers are exported for the tests; createSync() touches nothing until start().

import { DEFAULT_SETTINGS, mergeSettings } from '../core/settings.js';
import { LIBRARY_KV, validateLibrary } from '../core/library.js';
import { keepFilmed } from '../core/moves.js';   // 4.4 the movements the rider filmed (D67)
import { SYNC_KV, rideKey, streamsKey } from '../data/db.js';

/** The library's lists that sync item by item (each item has an id). */
export const LIB_COLLECTIONS = Object.freeze(['exercises', 'workouts', 'combos', 'challenges', 'plans', 'outdoor',
  'rideplans']);
/** Settings sections that never leave this device. */
export const LOCAL_SETTINGS = Object.freeze(['version', 'language', 'hrm']);
/** Fields of synced settings sections that stay on this device (Bluetooth ids are per device; backups too). */
export const LOCAL_SETTINGS_FIELDS = Object.freeze({ bike: Object.freeze(['lastId', 'lastName', 'demo']),
  data: Object.freeze(['lastBackupAt']) });

/** What 3.15 and older versions took from the account (learn()): the weight log and these settings sections. */
const WORDS_3_15 = Object.freeze(['weight', ...['onboarded', 'profileSkipped', 'units', 'activities', 'profile', 'goals',
  'ride', 'feedback', 'alerts', 'display', 'bike', 'data', 'training', 'scenic', 'strength'].map((s) => `settings:${s}`)]);

/** Tuning (ms unless said otherwise). */
export const SYNC_TIMING = Object.freeze({
  afterChange: 4000,       // a local change is pushed this long after it (more changes meanwhile join it)
  atStart: 2500,           // the first sync after the app starts
  onShow: 1500,            // back on screen (and online again): look for other devices' changes…
  showGap: 60_000,         // …when the last sync is older than this
  every: 10 * 60_000,      // while on screen
  busyRetry: 30_000,       // a live ride or workout: try again after it
  backoff: Object.freeze([30_000, 60_000, 120_000, 300_000, 900_000]),
  overlap: 120_000,        // pulls re-read this much before the last one (a slow write elsewhere is never missed)
});

const PAGE_ROWS = 100;
const BATCH_ROWS = 100;
const BATCH_BYTES = 1_500_000;
const ID_CHUNK = 40;
const SELECT = 'kind,id,data,deleted,updated_at,device,changed_at';

/** 4.17.1 What the server refused is tried again after this long (ms), or when it changes. */
const REFUSED_RETRY = 24 * 60 * 60_000;
/** 4.17.1 This many refusals in one round are not about a row: the push stops there. */
const REFUSED_MAX = 20;

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// ---- keys, hashes ---------------------------------------------------------------------------------------------------

/** 'kind:id' → { kind, id } (the kind never holds a colon). @param {string} key */
export function splitKey(key) {
  const at = key.indexOf(':');
  return at < 0 ? { kind: key, id: '' } : { kind: key.slice(0, at), id: key.slice(at + 1) };
}

/** JSON with object keys in order, so equal values always read the same. @param {unknown} v @returns {string} */
export function canonical(v) {
  if (v === undefined || typeof v === 'function') return 'null';
  if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'null';
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  const keys = Object.keys(v).filter((k) => v[k] !== undefined && typeof v[k] !== 'function').sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`;
}

/** Fingerprints of the health logs' entries (frozen through and through by js/data/log-store.js, so they never change). */
const entryHashes = new WeakMap();

/** hashOf() of a doc, kept for a frozen entry: thousands of them are compared in every round. @param {unknown} v */
export function docHash(v) {
  if (!isObj(v) || !Object.isFrozen(v)) return hashOf(v);
  let hash = entryHashes.get(v);
  if (hash === undefined) {
    hash = hashOf(v);
    entryHashes.set(v, hash);
  }
  return hash;
}

/** A short fingerprint of a value (53-bit cyrb53 of its canonical JSON, with its length). @param {unknown} v */
export function hashOf(v) {
  const str = canonical(v);
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${str.length.toString(36)}.${(4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)}`;
}

/**
 * Whether a remote row replaces what this device has: always when nothing changed here since the last sync (notedAt
 * undefined) or the change here is a joining device's weak one (0); else the newer time wins, a tie goes to the larger
 * device id (the server's rule). @param {{ updated_at: number, device: string }} row
 * @param {number|undefined} notedAt @param {string} me this device's id
 */
export function remoteWins(row, notedAt, me) {
  if (notedAt === undefined || notedAt === null || notedAt === 0) return true;
  const at = Number(row?.updated_at);
  if (at !== notedAt) return at > notedAt;
  return String(row?.device ?? '') > String(me ?? '');
}

/** A new device id (random, 16 characters). */
export function newDeviceId(crypto = globalThis.crypto) {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return [...bytes].map((b) => (b % 36).toString(36)).join('').padEnd(16, '0').slice(0, 16);
}

// ---- library items and settings sections ---------------------------------------------------------------------------

/** Whether `kind` is one of the library's (item kinds and the equipment). */
export const isLibKind = (kind) => kind === 'lib.equipment' || (kind.startsWith('lib.')
  && LIB_COLLECTIONS.includes(kind.slice(4)));

/** Whether a settings section syncs. */
export const isSyncedSection = (id) => Object.hasOwn(DEFAULT_SETTINGS, id) && !LOCAL_SETTINGS.includes(id);

/** The id a library item syncs by: a challenge's `def.id` (as js/core/library.js keys them), any other item's `id`. */
export function itemId(list, item) {
  const id = list === 'challenges' ? item?.def?.id ?? item?.id : item?.id;
  return typeof id === 'string' && id ? id : null;
}

/**
 * The library as sync keys → values: 'lib.<list>:<id>' per item, 'lib.equipment:all'. A library saved by a newer
 * Momentum (readOnly) does not sync from here. @param {object|null} lib @returns {Map<string, unknown>}
 */
export function libraryDocs(lib) {
  const out = new Map();
  if (!isObj(lib) || lib.readOnly) return out;
  for (const list of LIB_COLLECTIONS) {
    for (const item of Array.isArray(lib[list]) ? lib[list] : []) {
      const id = isObj(item) ? itemId(list, item) : null;
      if (id) out.set(`lib.${list}:${id}`, item);
    }
  }
  if (isObj(lib.equipment)) out.set('lib.equipment:all', lib.equipment);
  return out;
}

/** Settings lists that sync item by item (each item has an id): 'settings.<section>.<field>:<id>'. */
export const SETTINGS_ID_LISTS = Object.freeze({ training: Object.freeze(['custom']) });

const idLists = (section) => SETTINGS_ID_LISTS[section] ?? [];

/**
 * Whether a settings field syncs on its own ('section.field'): a field of a synced section that is neither kept on
 * this device nor a list synced item by item. One doc per field, so two devices changing different fields of one
 * section (the plan's progress here, a new bike workout there) both keep their change.
 */
export function isSyncedField(key) {
  const at = typeof key === 'string' ? key.indexOf('.') : -1;
  if (at < 0) return false;
  const section = key.slice(0, at);
  const field = key.slice(at + 1);
  return isSyncedSection(section) && isObj(DEFAULT_SETTINGS[section]) && !field.includes('.')
    && !(LOCAL_SETTINGS_FIELDS[section] ?? []).includes(field) && !idLists(section).includes(field);
}

/** 'settings.<section>.<field>' → [section, field] for a list synced item by item, else null. */
export function settingsList(kind) {
  const m = /^settings\.([^.]+)\.([^.]+)$/.exec(kind);
  return m && isSyncedSection(m[1]) && idLists(m[1]).includes(m[2]) ? [m[1], m[2]] : null;
}

/** Whether a key is one of the settings' docs. */
export function isSettingsKey(kind, id) {
  if (kind === 'settings') return isSyncedField(id) || (isSyncedSection(id) && !isObj(DEFAULT_SETTINGS[id]));
  return settingsList(kind) !== null;
}

/**
 * The settings as sync keys → values: 'settings:<section>.<field>' per field, 'settings.<section>.<field>:<id>' per
 * item of a list synced item by item (a section that is not an object: 'settings:<section>').
 * @param {object|null} settings
 */
export function settingsDocs(settings) {
  const out = new Map();
  if (!isObj(settings)) return out;
  for (const section of Object.keys(DEFAULT_SETTINGS)) {
    if (!isSyncedSection(section) || settings[section] === undefined) continue;
    const value = settings[section];
    if (!isObj(DEFAULT_SETTINGS[section])) {
      out.set(`settings:${section}`, value);
      continue;
    }
    if (!isObj(value)) continue;
    for (const [field, v] of Object.entries(value)) {
      if (v === undefined) continue;
      if (idLists(section).includes(field)) {
        for (const item of Array.isArray(v) ? v : []) {
          if (isObj(item) && typeof item.id === 'string' && item.id) out.set(`settings.${section}.${field}:${item.id}`, item);
        }
      } else if (isSyncedField(`${section}.${field}`)) {
        out.set(`settings:${section}.${field}`, v);
      }
    }
  }
  return out;
}

/** Every doc of this device's library and settings. */
export function docsOf(lib, settings) {
  return new Map([...libraryDocs(lib), ...settingsDocs(settings)]);
}

let defaultHashes = null;
/**
 * Whether a doc still holds what a device that never touched it has (default settings fields, no equipment). A
 * joining device does not offer these: a laptop with nothing set must not hand the account its defaults before the
 * phone, which has the rider's weight, FTP and equipment, joins. @param {string} key @param {unknown} value
 */
export function isDefaultDoc(key, value) {
  defaultHashes ??= new Map([...docsOf(validateLibrary(null), mergeSettings({}))].map(([k, v]) => [k, hashOf(v)]));
  return defaultHashes.get(key) === hashOf(value);
}

/**
 * The settings patch of remote settings rows: a field takes its value (a deletion is ignored); an item of a list synced
 * item by item replaces the one with its id, joins the end of the list or, deleted, leaves it (the lists start from
 * `current`, this device's settings). Device-only sections and fields are never in it.
 * @param {object[]} rows @param {object|null} [current] @returns {object}
 */
export function settingsPatch(rows, current = null) {
  const patch = {};
  const lists = new Map();
  for (const row of rows) {
    if (row.kind === 'settings') {
      if (row.deleted || row.data === undefined) continue;
      if (isSyncedField(row.id)) {
        const at = row.id.indexOf('.');
        (patch[row.id.slice(0, at)] ??= {})[row.id.slice(at + 1)] = row.data;
      } else if (isSyncedSection(row.id) && !isObj(DEFAULT_SETTINGS[row.id])) {
        patch[row.id] = row.data;
      }
      continue;
    }
    const list = settingsList(row.kind);
    if (!list) continue;
    const [section, field] = list;
    const k = `${section}.${field}`;
    if (!lists.has(k)) {
      const have = current?.[section]?.[field];
      lists.set(k, Array.isArray(have) ? [...have] : []);
    }
    const items = lists.get(k);
    const at = items.findIndex((x) => x?.id === row.id);
    if (row.deleted) {
      if (at >= 0) items.splice(at, 1);
    } else if (isObj(row.data) && row.data.id === row.id) {
      if (at >= 0) items[at] = row.data;
      else items.push(row.data);
    }
  }
  for (const [k, items] of lists) {
    const [section, field] = k.split('.');
    (patch[section] ??= {})[field] = items;
  }
  return patch;
}

/**
 * Write remote library rows into a library draft (in place): an item replaces the one with its id or joins the end
 * of its list; a deletion removes it; equipment replaces the equipment. 4.4: a version before it drops the movement of
 * an exercise the rider filmed when it saves that exercise, or a workout that uses it; the one this device has stays
 * (js/core/moves.js keepFilmed). @param {object} draft @param {object[]} rows
 */
export function applyLibraryRows(draft, rows) {
  const workouts = new Set();
  for (const row of rows) {
    if (row.kind === 'lib.equipment') {
      if (!row.deleted && isObj(row.data)) draft.equipment = row.data;
      continue;
    }
    const list = row.kind.slice(4);
    if (!LIB_COLLECTIONS.includes(list)) continue;
    const items = Array.isArray(draft[list]) ? [...draft[list]] : [];
    const at = items.findIndex((x) => itemId(list, x) === row.id);
    if (row.deleted) {
      if (at >= 0) items.splice(at, 1);
    } else if (isObj(row.data) && itemId(list, row.data) === row.id) {
      if (at >= 0) items[at] = list === 'exercises' ? keepFilmed(row.data, items[at]) : row.data;
      else items.push(row.data);
      if (list === 'workouts') workouts.add(row.id);
    }
    draft[list] = items;
  }
  if (workouts.size) {
    const own = new Map((Array.isArray(draft.exercises) ? draft.exercises : []).map((x) => [x?.id, x]));
    draft.workouts = draft.workouts.map((w) => (workouts.has(w?.id) && Array.isArray(w.exercises)
      ? { ...w, exercises: w.exercises.map((x) => keepFilmed(x, own.get(x?.id))) } : w));
  }
  return draft;
}

/**
 * Whether a library row lost the movement the rider filmed on its way (4.4) and this device still has it: the exercise
 * then goes back to the account, for the devices that never had it.
 * @param {object} row @param {unknown} value the item as stored here now
 */
export const isFilmLost = (row, value) => row.kind === 'lib.exercises' && isObj(row.data)
  && !Object.hasOwn(row.data, 'move') && isObj(value?.move);

/**
 * The doc keys whose value differs between two versions (library or settings). @param {Map} before @param {Map} after
 * @returns {string[]}
 */
export function changedKeys(before, after) {
  const out = [];
  for (const [key, value] of after) {
    if (before.has(key) && before.get(key) === value) continue;   // 4.0: a health log keeps the entries that did not change
    if (!before.has(key) || hashOf(before.get(key)) !== hashOf(value)) out.push(key);
  }
  for (const key of before.keys()) if (!after.has(key)) out.push(key);
  return out;
}

// ---- sources: the stores that sync as docs --------------------------------------------------------------------------

/**
 * A store of the app whose value syncs as docs ('kind:id' → value), registered with createSync({ sources }). A key
 * belongs to the first source that owns it, so kinds never overlap. Rides and streams are not docs: js/data/db.js notes
 * their writes itself.
 * @typedef {object} SyncSource
 * @property {string} name its change event too (unless `event`), emitted as { [name]: next, prev }
 * @property {string} [event]
 * @property {(kind: string, id: string) => boolean} owns whether a key is one of its docs
 * @property {string[]} [kinds] its kinds, so a device that just learnt them (an update) fetches what the others wrote
 * @property {(value: unknown) => Map<string, unknown>} docs its value as docs
 * @property {() => unknown} get its value now
 * @property {(rows: object[]) => Promise<unknown>} apply writes remote rows that won (deletions too: `deleted`, no
 *   data); resolves to the new value
 * @property {(row: object) => unknown} [rowValue] a row's value as this device keeps it (default: row.data)
 * @property {(row: object, value: unknown) => boolean} [goesBack] 4.4: whether what this device keeps from a row it took
 *   is more than the row says, so that it goes back to the account
 * @property {() => boolean} [locked] while true it syncs neither way (a library saved by a newer Momentum)
 * @property {() => boolean} [unread] 4.17.1: while true its value is not what is stored (a read failed): nothing of it
 *   is sent, its notes wait; `apply` reads it again
 * @property {unknown} [empty] the value of a device that never touched it: docs still holding theirs are not offered
 *   when joining an account
 */

/** The library as a source: an item per doc, and the equipment. @returns {SyncSource} */
export function librarySource(library) {
  return {
    name: 'library',
    owns: (kind) => isLibKind(kind),
    docs: libraryDocs,
    get: () => library.get(),
    apply: (rows) => library.update((draft) => applyLibraryRows(draft, rows)),
    goesBack: isFilmLost,
    locked: () => library.get()?.readOnly === true,
    unread: () => library.loaded?.() === false,
    empty: validateLibrary(null),
  };
}

/** The settings as a source: a doc per field, bike workouts item by item, nothing kept on this device. @returns {SyncSource} */
export function settingsSource(settings) {
  return {
    name: 'settings',
    owns: isSettingsKey,
    docs: settingsDocs,
    get: () => settings.get(),
    apply: (rows) => {
      const patch = settingsPatch(rows, settings.get());
      return Object.keys(patch).length ? settings.save(patch) : Promise.resolve(settings.get());
    },
    empty: mergeSettings({}),
  };
}

// ---- push batches --------------------------------------------------------------------------------------------------

/** 4.17.1 Text Postgres can keep: no U+0000, no half of an emoji (a name cut in the middle of one). */
const cleanText = (s) => s.replace(/\u0000|\p{Surrogate}/gu, '');
const cleanDeep = (v) => {
  if (typeof v === 'string') return cleanText(v);
  if (Array.isArray(v)) return v.map(cleanDeep);
  return isObj(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [cleanText(k), cleanDeep(x)])) : v;
};

/**
 * 4.17.1 A doc as it goes to the server: jsonb takes neither U+0000 nor half an emoji, and one such text had its whole
 * request refused. JSON writes both as \u escapes, so what has none goes as it is. @param {unknown} value
 */
export function sendable(value) {
  return /\\u(?:0000|d[89a-f])/i.test(JSON.stringify(value) ?? '') ? cleanDeep(value) : value;
}

/** 4.17.1 Whether the server refused what a request says (not who asks, how often, or whether it can be reached). */
const isRefusal = (err) => err?.status === 400 || err?.status === 422;

/** 4.17.1 The keys whose note the server refused as it is now (`refused[key]` = [the note's time, tried at]). */
export function refusedKeys(rec) {
  const dirty = isObj(rec?.dirty) ? rec.dirty : {};
  const refused = isObj(rec?.refused) ? rec.refused : {};
  return Object.keys(refused).filter((k) => Object.hasOwn(dirty, k) && dirty[k] === refused[k]?.[0]);
}

/**
 * Split rows into requests: weak rows (time 0, "insert only where the account has nothing") apart from the others,
 * at most BATCH_ROWS rows and about BATCH_BYTES of JSON each. @param {object[]} rows @returns {object[][]}
 */
export function batchesOf(rows, { maxRows = BATCH_ROWS, maxBytes = BATCH_BYTES } = {}) {
  const out = [];
  for (const weak of [true, false]) {
    let cur = [];
    let bytes = 0;
    for (const row of rows.filter((r) => (r.updated_at === 0) === weak)) {
      const size = JSON.stringify(row.data ?? null).length + 200;
      if (cur.length && (cur.length >= maxRows || bytes + size > maxBytes)) {
        out.push(cur);
        cur = [];
        bytes = 0;
      }
      cur.push(row);
      bytes += size;
    }
    if (cur.length) out.push(cur);
  }
  return out;
}

/** PostgREST `in` list of ids, quoted. @param {string[]} ids */
export function inList(ids) {
  return `(${ids.map((id) => `"${String(id).replace(/["\\]/g, (c) => `\\${c}`)}"`).join(',')})`;
}

/**
 * A server timestamp (ISO, up to microseconds, any offset) as microseconds since 1970, or NaN.
 * @param {unknown} stamp
 */
export function stampMicros(stamp) {
  if (typeof stamp !== 'string') return NaN;
  const m = /^(.*?T\d{2}:\d{2}:\d{2})(?:\.(\d+))?(.*)$/.exec(stamp);
  if (!m) return NaN;
  const ms = Date.parse(`${m[1]}${m[3] || 'Z'}`);
  const frac = Number(((m[2] ?? '') + '000000').slice(0, 6));
  return Number.isFinite(ms) ? ms * 1000 + frac : NaN;
}

/** An ISO time `ms` before a server timestamp (microseconds allowed), or null when it cannot be read. */
export function before(stamp, ms) {
  if (typeof stamp !== 'string') return null;
  const t = Date.parse(stamp.replace(/(\.\d{3})\d+/, '$1'));
  return Number.isFinite(t) ? new Date(t - ms).toISOString() : null;
}

// ---- the engine ----------------------------------------------------------------------------------------------------

/**
 * Sync for one device.
 * @param {{
 *   db: { sync: object },                        // js/data/db.js (get, update, keys, read, apply)
 *   auth: object,                                // js/cloud/auth.js
 *   library?: { get(): object, update(fn): Promise<object> },     // → librarySource
 *   settings?: { get(): object, save(patch: object): Promise<object> },   // → settingsSource
 *   sources?: SyncSource[],                     // other stores that sync (registered after those two)
 *   events: { on: Function, emit: Function },
 *   busy?: () => boolean,                        // a live ride or workout: wait
 *   consent?: { state(): string, check(user): Promise<object>, cleared(id, at): Promise<void> }|null,   // 4.14 (D78)
 *   now?: () => number,
 *   setTimer?: typeof setTimeout, clearTimer?: typeof clearTimeout,
 *   makeId?: () => string,                       // a new device id (tests)
 * }} deps
 */
export function createSync({ db, auth, library = null, settings = null, sources = [], events, busy = () => false,
  consent = null, now = Date.now, setTimer = (fn, ms) => setTimeout(fn, ms), clearTimer = (id) => clearTimeout(id),
  makeId = newDeviceId }) {
  let timer = null;
  let dueAt = Infinity;
  let running = null;
  let again = false;
  let failures = 0;
  let started = false;
  let stopped = false;
  const applying = new Set();   // doc keys being written from the cloud: their own change events are not changes here
  let noting = Promise.resolve();   // the notes of doc changes, written in order; a round reads the record after them
  const offs = [];
  const status = { state: 'off', lastAt: null, error: null, user: null, held: 0, refused: 0 };
  const docSources = [...(library ? [librarySource(library)] : []), ...(settings ? [settingsSource(settings)] : []),
    ...sources];
  const sourceOf = (key) => {
    const { kind, id } = splitKey(key);
    return docSources.find((src) => src.owns(kind, id)) ?? null;
  };
  /** A source nothing goes out of for now: saved by a newer Momentum, or (4.17.1) not read. */
  const isClosed = (src) => src?.locked?.() === true || src?.unread?.() === true;
  /** Every doc of every open source. */
  const allDocs = () => {
    const out = new Map();
    for (const src of docSources) {
      if (isClosed(src)) continue;
      for (const [k, v] of src.docs(src.get())) if (sourceOf(k) === src) out.set(k, v);
    }
    return out;
  };
  let defaults = null;
  /** Whether a doc still holds its source's `empty` value (isDefaultDoc, for every source). */
  const atDefault = (key, value) => {
    defaults ??= new Map(docSources.flatMap((src) => (src.empty === undefined ? []
      : [...src.docs(src.empty)].map(([k, v]) => [k, hashOf(v)]))));
    return defaults.get(key) === hashOf(value);
  };

  /** 4.14 (D78): what this device knows of the account's consent ('given' without a consent to ask: the tests). */
  const consentNow = () => (consent ? consent.state() : 'given');
  const emit = () => {
    try {
      events.emit('cloud', { ...status, consent: consentNow() });
    } catch (err) {
      console.error('[sync] cloud event failed', err);
    }
  };
  const setState = (state, error = null) => {
    const changed = status.state !== state || status.error !== error;
    status.state = state;
    status.error = error;
    if (changed) emit();
  };

  /** The sync record, with a device id (made once). */
  async function record() {
    const rec = await db.sync.get();
    if (rec?.device) return rec;
    return db.sync.update((cur) => (cur?.device ? cur : { v: 1, dirty: {}, base: {}, ...(cur ?? {}),
      device: makeId() }));
  }

  /** Note doc changes made here (a 'library' / 'settings' event) with their time. */
  function noteDocs(before, after) {
    const keys = changedKeys(before, after).filter((k) => !applying.has(k));
    if (!keys.length) return;
    const at = now();
    noting = noting.then(() => db.sync.update((rec) => {
      const base = rec ?? { v: 1 };
      return { ...base, dirty: { ...(isObj(base.dirty) ? base.dirty : {}), ...Object.fromEntries(keys.map((k) => [k, at])) } };
    })).catch((err) => console.warn('[sync] change not noted', err));
    schedule(SYNC_TIMING.afterChange);
  }

  /** Run soon (an earlier run already due wins). */
  function schedule(ms) {
    if (stopped || !auth.user()) return;
    const at = now() + ms;
    if (timer !== null && dueAt <= at) return;
    if (timer !== null) clearTimer(timer);
    dueAt = at;
    timer = setTimer(() => {
      timer = null;
      dueAt = Infinity;
      run().catch(() => {});
    }, ms);
  }

  /** One full round (push, then pull); rounds asked for meanwhile run once more after it. */
  function run() {
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      do {
        again = false;
        await round();
      } while (again && !stopped);
    })().finally(() => {
      running = null;
    });
    return running;
  }

  async function round() {
    const user = auth.user();
    status.user = user;
    if (!user || stopped) {
      setState('off');
      return;
    }
    if (busy()) {
      schedule(SYNC_TIMING.busyRetry);
      return;
    }
    try {
      if (consent && !(await allowed(user))) return;
      setState('syncing');
      await noting;
      let rec = await record();
      if (rec.user && rec.user !== user.id) {
        // another account's data is on this device: none of it goes to this account and nothing of it comes here
        setState('error', 'other-account');
        return;
      }
      if (rec.user !== user.id) rec = await join(user.id);
      await noteUnseen(rec);
      const changedRides = new Set();
      await learn(user.id, changedRides);
      const stuck = await push(user.id, changedRides);
      await pull(user.id, changedRides);
      await retryHeld(changedRides);
      const after = await record();
      const held = Object.keys(after.held ?? {}).length;
      const refused = refusedKeys(after).length;
      if (held !== status.held || refused !== status.refused) {
        status.held = held;
        status.refused = refused;
        emit();
      }
      if (stuck) {   // 4.17.1 the server refuses everything: say so and try again later, as for any failed round
        if (changedRides.size) {
          events.emit('ride-updated', { ids: [...changedRides], all: true, reason: 'sync', count: changedRides.size });
        }
        throw stuck;
      }
      failures = 0;
      status.lastAt = now();
      await db.sync.update((cur) => ({ ...(cur ?? {}), at: status.lastAt }));
      if (changedRides.size) {
        events.emit('ride-updated', { ids: [...changedRides], all: true, reason: 'sync', count: changedRides.size });
      }
      setState('idle');
    } catch (err) {
      const code = err?.code ?? 'failed';
      if (code === 'signed-out') {
        setState('off');
        return;
      }
      console.warn('[sync] round failed', err);
      setState(code === 'offline' ? 'offline' : 'error', code);
      if (code !== 'offline') {
        const wait = SYNC_TIMING.backoff[Math.min(failures, SYNC_TIMING.backoff.length - 1)];
        failures += 1;
        schedule(wait);
      }
    }
  }

  /**
   * 4.14 (D78): whether the account's consent lets this round sync (js/cloud/consent.js check()). Taken back: the
   * account's copy on the server is deleted and this device starts afresh, once for each withdrawal (every device that
   * learns of it does it, so a round that was still running elsewhere leaves nothing behind); then sync pauses.
   * 4.17.1: given again before this device heard of it: the account was emptied meanwhile, so what this device took for
   * synced is not there any more. It starts afresh, too, and joins in this round.
   */
  async function allowed(user) {
    const answer = await consent.check(user);
    if (answer?.state === 'given') {
      if (answer.missed) {
        if ((await record()).user === user.id) await forget(user.id);
        await consent.cleared(user.id, answer.withdrawn);
      }
      return true;
    }
    if (answer?.clear) {
      await auth.request(`/rest/v1/items?user_id=eq.${encodeURIComponent(user.id)}`, { method: 'DELETE' });
      const rec = await record();
      if (!rec.user || rec.user === user.id) await forget(rec.user ?? rec.was ?? null);   // another account's data here stays apart (other-account)
      await consent.cleared(user.id, answer.withdrawn);
    }
    failures = 0;
    setState('paused');
    return false;
  }

  /**
   * This device starts afresh: the next round with consent joins the account (join()). @param {string|null} [was]
   * 4.17.1 whose data this stays when it comes back (consent taken back; not after Delete account)
   */
  async function forget(was = null) {
    await db.sync.update((cur) => ({ ...(cur ?? { v: 1 }), user: null, was, cursor: null, base: {}, at: null }));
    status.lastAt = null;
  }

  /**
   * This device joins an account: every record and doc here gets a weak note, the cursor starts afresh, and the device
   * takes a new id — so what it wrote in this account during an earlier stay comes back like any other device's rows.
   * 4.17.1: back in the account it had left (`was`), the notes of what was changed or deleted here and not sent yet
   * keep their time, so a deletion holds on every device; a recalculation's (derived) are weak like the rest.
   */
  async function join(userId) {
    const { rides, streams } = await db.sync.keys();
    const docs = [...allDocs()].filter(([k, v]) => !atDefault(k, v)).map(([k]) => k);
    const keys = [...rides.map(rideKey), ...streams.map(streamsKey), ...docs];
    return db.sync.update((cur) => {
      const { was = null, ...rest } = cur ?? { v: 1 };
      const made = isObj(rest.derived) ? rest.derived : {};
      const kept = was === userId && isObj(rest.dirty)
        ? Object.entries(rest.dirty).filter(([k, at]) => at > 0 && !Object.hasOwn(made, k)) : [];
      return { ...rest, user: userId, cursor: null, base: {}, device: makeId(),
        dirty: { ...Object.fromEntries(keys.map((k) => [k, 0])), ...Object.fromEntries(kept) }, derived: {}, held: {},
        refused: {} };
    });
  }

  /**
   * Docs that differ from what was last synced and have no note (changed out of sight): weak notes. A doc never synced
   * that still holds its default is no change.
   */
  async function noteUnseen(rec) {
    const docs = allDocs();
    const base = isObj(rec.base) ? rec.base : {};
    const dirty = isObj(rec.dirty) ? rec.dirty : {};
    const unseen = [];
    for (const [key, value] of docs) {
      if (Object.hasOwn(dirty, key) || base[key] === docHash(value)) continue;
      if (!Object.hasOwn(base, key) && atDefault(key, value)) continue;
      unseen.push(key);
    }
    for (const key of Object.keys(base)) {
      if (!docs.has(key) && !Object.hasOwn(dirty, key) && !isClosed(sourceOf(key))) unseen.push(key);
    }
    if (!unseen.length) return;
    await db.sync.update((cur) => ({ ...cur, dirty: { ...(cur?.dirty ?? {}),
      ...Object.fromEntries(unseen.filter((k) => !Object.hasOwn(cur?.dirty ?? {}, k)).map((k) => [k, 0])) } }));
  }

  /**
   * Push every noted change: current values (or deletions), the account's newer copies fetched back. A derived change
   * (markChanged: a recalculation, a repair) goes only where no other device changed the key after the cursor it was
   * made at, and then one step past the account's copy, so a change made elsewhere meanwhile still wins; otherwise the
   * account's copy comes here in its place (a ride and its streams together). Each request's notes are settled as
   * soon as it is answered: a first sync cut off halfway goes on from the next request, not from the start.
   * 4.17.1: a request refused for what it says goes row by row; a refused row keeps its note and waits a day (or for its
   * next change). @returns {Promise<Error|undefined>} the server's answer when it refuses row after row
   */
  async function push(userId, changedRides) {
    const rec = await record();
    const refused = new Set(refusedKeys(rec));
    const notes = Object.entries(isObj(rec.dirty) ? rec.dirty : {})
      .filter(([key]) => !refused.has(key) || now() - rec.refused[key][1] >= REFUSED_RETRY || now() < rec.refused[key][1]);
    if (!notes.length) return undefined;
    const noted = new Map(notes);
    const made = isObj(rec.derived) ? rec.derived : {};
    const docs = allDocs();
    const closed = new Set(docSources.filter(isClosed));   // at the same moment as `docs`
    const rideIds = [];
    const streamIds = [];
    for (const [key] of notes) {
      const { kind, id } = splitKey(key);
      if (kind === 'ride') rideIds.push(id);
      else if (kind === 'streams') streamIds.push(id);
    }
    const stored = await db.sync.read({ rides: rideIds, streams: streamIds });
    const rows = [];
    const own = new Map();   // 4.17.1 the values that go cleaned (sendable), as they are here
    const drop = [];   // notes with nothing to send (a weak note of something gone; a key that no longer syncs)
    for (const [key, at] of notes) {
      const { kind, id } = splitKey(key);
      let value;
      if (kind === 'ride') value = stored.rides.get(id) ?? undefined;
      else if (kind === 'streams') value = stored.streams.get(id) ?? undefined;
      else if (sourceOf(key)) {
        if (closed.has(sourceOf(key))) continue;
        value = docs.get(key);
      } else {
        drop.push(key);
        continue;
      }
      if (value === undefined && at === 0) {
        drop.push(key);
        continue;
      }
      const data = value === undefined ? null : sendable(value);
      if (value !== undefined && data !== value) own.set(key, value);
      rows.push({ user_id: userId, kind, id, data, deleted: value === undefined,
        updated_at: at, device: rec.device });
    }
    const yielded = await checkDerived(rows.filter((r) => r.updated_at > 0 && Object.hasOwn(made, `${r.kind}:${r.id}`)),
      made, rec.device);
    if (drop.length || yielded.size) {
      await settle([...drop, ...yielded], noted, (base, key) => {
        if (drop.includes(key)) delete base[key];   // a doc gone out of sight stays gone here; the account's copy comes back if it changes
      });
    }
    // a derived change that yields takes the account's copy (which may be this device's own, never in a pull)
    if (yielded.size) await fetchRows([...yielded].map(splitKey), changedRides);
    const post = (batch) => auth.request(`/rest/v1/items?on_conflict=user_id,kind,id&select=kind,id`, {
      body: batch,
      headers: { Prefer: `resolution=${batch[0].updated_at === 0 ? 'ignore' : 'merge'}-duplicates,return=representation` },
    });
    const landed = async (batch, answer) => {
      const written = new Set((Array.isArray(answer) ? answer : []).map((r) => `${r.kind}:${r.id}`));
      const byKey = new Map(batch.map((r) => [`${r.kind}:${r.id}`, r]));
      await settle([...byKey.keys()], noted, (base, key) => {
        const r = byKey.get(key);
        if (r.kind === 'ride' || r.kind === 'streams' || !written.has(key)) return;
        if (r.deleted) delete base[key];
        else base[key] = hashOf(own.has(key) ? own.get(key) : r.data);
      });
      // the account's newer copies come at once; a device joining (no cursor yet) gets them in the pull that follows
      const kept = batch.filter((r) => !written.has(`${r.kind}:${r.id}`));
      if (kept.length && rec.cursor) await fetchRows(kept, changedRides);
    };
    /** Send a request's rows: null, or the error when the server refuses what it says. */
    const tried = async (batch) => {
      let answer;
      try {
        answer = await post(batch);
      } catch (err) {
        if (isRefusal(err)) return err;
        throw err;
      }
      await landed(batch, answer);
      return null;
    };
    const going = rows.filter((r) => !yielded.has(`${r.kind}:${r.id}`));
    const alone = going.filter((r) => refused.has(`${r.kind}:${r.id}`));   // refused a day ago: each on its own
    let no = 0;
    for (const batch of [...batchesOf(going.filter((r) => !alone.includes(r))), ...alone.map((r) => [r])]) {
      const err = await tried(batch);
      if (!err) continue;
      for (const row of batch) {
        const why = batch.length === 1 ? err : await tried([row]);
        if (!why) continue;
        const key = `${row.kind}:${row.id}`;
        console.warn('[sync] refused by the server', row.kind, why);
        await db.sync.update((cur) => ({ ...cur, refused: { ...(isObj(cur?.refused) ? cur.refused : {}),
          [key]: [noted.get(key), now()] } }));
        no += 1;
        if (no >= REFUSED_MAX) return why;
      }
    }
    return undefined;
  }

  /**
   * Settle notes in the sync record: each key's note goes unless it changed since `noted` was read (and its derived
   * mark with it); `alsoBase(base, key)` updates what was last synced. @param {string[]} keys
   */
  async function settle(keys, noted, alsoBase) {
    await db.sync.update((cur) => {
      const dirty = { ...(cur?.dirty ?? {}) };
      const base = { ...(cur?.base ?? {}) };
      const made = isObj(cur?.derived) ? { ...cur.derived } : null;
      const refused = isObj(cur?.refused) ? { ...cur.refused } : null;   // 4.17.1
      for (const key of keys) {
        if (Object.hasOwn(dirty, key) && dirty[key] === noted.get(key)) {
          delete dirty[key];
          if (made) delete made[key];
          if (refused) delete refused[key];
        }
        alsoBase(base, key);
      }
      return { ...cur, dirty, base, ...(made ? { derived: made } : {}), ...(refused ? { refused } : {}) };
    });
  }

  /**
   * Derived rows against the account's copies: a key the account has from this device, or from another device at or
   * before the cursor the change was made at, goes one step past that copy (rows are changed in place); one another
   * device changed later yields. @returns {Promise<Set<string>>} the keys that yield (a ride and its streams together)
   */
  async function checkDerived(rows, made, me) {
    const yielded = new Set();
    if (!rows.length) return yielded;
    const remote = new Map((await getRows(rows, 'kind,id,updated_at,device,changed_at'))
      .map((r) => [`${r.kind}:${r.id}`, r]));
    for (const r of rows) {
      const key = `${r.kind}:${r.id}`;
      const have = remote.get(key);
      if (!have) continue;   // the account has none: it goes as it is
      const at = made[key];
      const seen = have.device === me
        || (typeof at === 'string' && stampMicros(have.changed_at) <= stampMicros(at));
      const step = Number(have.updated_at) + 1;
      if (seen && Number.isSafeInteger(step)) r.updated_at = step;
      else if (!seen) yielded.add(key);
    }
    for (const key of [...yielded]) {
      const { kind, id } = splitKey(key);
      const twin = kind === 'ride' ? streamsKey(id) : rideKey(id);
      if (rows.some((r) => `${r.kind}:${r.id}` === twin)) yielded.add(twin);
    }
    return yielded;
  }

  /** The account's rows for these keys ({ kind, id }), `select` columns, in requests of ID_CHUNK ids. */
  async function getRows(keys, select) {
    const byKind = new Map();
    for (const { kind, id } of keys) byKind.set(kind, [...(byKind.get(kind) ?? []), id]);
    const rows = [];
    for (const [kind, ids] of byKind) {
      for (let i = 0; i < ids.length; i += ID_CHUNK) {
        const part = ids.slice(i, i + ID_CHUNK);
        const answer = await auth.request(`/rest/v1/items?select=${select}&kind=eq.${encodeURIComponent(kind)}`
          + `&id=in.${encodeURIComponent(inList(part))}`, { method: 'GET' });
        if (Array.isArray(answer)) rows.push(...answer);
      }
    }
    return rows;
  }

  /** Fetch the account's copy of these keys (pushes it kept because they were newer) and take them here. */
  async function fetchRows(keys, changedRides) {
    const rows = await getRows(keys, SELECT);
    await take(rows, changedRides);
    return rows;
  }

  /** The account's rows that did not land here (held: a full list, a library at its size) are tried again. */
  async function retryHeld(changedRides) {
    const rec = await record();
    const keys = Object.keys(isObj(rec.held) ? rec.held : {});
    if (!keys.length) return;
    const found = new Set((await fetchRows(keys.map(splitKey), changedRides)).map((r) => `${r.kind}:${r.id}`));
    const gone = keys.filter((k) => !found.has(k));
    if (gone.length) {
      await db.sync.update((cur) => {
        const held = { ...(isObj(cur?.held) ? cur.held : {}) };
        for (const k of gone) delete held[k];
        return { ...cur, held };
      });
    }
  }

  /**
   * 4.0 (§12.3): what this Momentum takes that the one before it did not — a health log's kind, a new settings section.
   * An older version skips such rows and its cursor goes past them, so after an update they are fetched once from the
   * start. The record keeps what is known (`words`); a device without a cursor gets everything in its first pull.
   */
  async function learn(userId, changedRides) {
    const rec = await record();
    const words = [...docSources.flatMap((src) => src.kinds ?? []),
      ...(settings ? Object.keys(DEFAULT_SETTINGS).filter(isSyncedSection).map((s) => `settings:${s}`) : [])];
    const known = Array.isArray(rec.words) ? rec.words : WORDS_3_15;
    const fresh = words.filter((w) => !known.includes(w));
    if (!fresh.length && Array.isArray(rec.words)) return;
    if (rec.cursor && fresh.length) {
      const kinds = fresh.filter((w) => !w.startsWith('settings:'));
      if (kinds.length) await pages(userId, rec.device, { filter: `&kind=in.${encodeURIComponent(inList(kinds))}` }, changedRides);
      for (const w of fresh.filter((x) => x.startsWith('settings:'))) {
        await pages(userId, rec.device, { filter: `&kind=eq.settings&id=like.${encodeURIComponent(`${w.slice(9)}.*`)}` }, changedRides);
      }
    }
    await db.sync.update((cur) => ({ ...cur, words: [...new Set([...known, ...words])] }));
  }

  /** Pull the other devices' changes since the last pull (with an overlap). */
  async function pull(userId, changedRides) {
    const rec = await record();
    const newest = await pages(userId, rec.device,
      { since: rec.cursor ? before(rec.cursor, SYNC_TIMING.overlap) : null, newest: rec.cursor ?? null }, changedRides);
    if (newest !== rec.cursor) await db.sync.update((cur) => ({ ...cur, cursor: newest }));
  }

  /** Take the other devices' rows, page by page, oldest change first; the newest change's server time comes back. */
  async function pages(userId, device, { since = null, newest = null, filter = '' }, changedRides) {
    const seen = new Set();
    for (;;) {
      const query = `/rest/v1/items?select=${SELECT}&user_id=eq.${encodeURIComponent(userId)}`
        + `&device=neq.${encodeURIComponent(device)}${filter}${since ? `&changed_at=gte.${encodeURIComponent(since)}` : ''}`
        + `&order=changed_at.asc,kind.asc,id.asc&limit=${PAGE_ROWS}`;
      const page = await auth.request(query, { method: 'GET' });
      const rows = (Array.isArray(page) ? page : []).filter((r) => {
        const mark = `${r.kind}:${r.id}@${r.changed_at}`;
        if (seen.has(mark)) return false;
        seen.add(mark);
        return true;
      });
      await take(rows, changedRides);
      for (const r of rows) {
        const t = stampMicros(r.changed_at);
        if (Number.isFinite(t) && !(stampMicros(newest) >= t)) newest = r.changed_at;
      }
      if (!Array.isArray(page) || page.length < PAGE_ROWS || !rows.length) return newest;
      since = page[page.length - 1].changed_at;
    }
  }

  /** Remote record rows that differ from what is stored here (a pull's overlap reads rows already taken again). */
  async function withoutCopies(rows) {
    if (!rows.length) return rows;
    const stored = await db.sync.read({ rides: rows.filter((r) => r.kind === 'ride').map((r) => r.id),
      streams: rows.filter((r) => r.kind === 'streams').map((r) => r.id) });
    return rows.filter((r) => {
      const have = (r.kind === 'ride' ? stored.rides : stored.streams).get(r.id) ?? null;
      if (r.deleted) return have !== null;
      return have === null || hashOf(have) !== hashOf(r.data);
    });
  }

  /** Take remote rows here: records through the database, docs through their sources. */
  async function take(rows, changedRides) {
    if (!rows.length) return;
    const rec = await record();
    const me = rec.device;
    const records = await withoutCopies(rows.filter((r) => r.kind === 'ride' || r.kind === 'streams'));
    if (records.length) {
      const { changed } = await db.sync.apply(records, (row, at) => remoteWins(row, at, me));
      for (const id of changed) changedRides.add(id);
    }
    const dirty = isObj(rec.dirty) ? rec.dirty : {};
    const wins = (r) => remoteWins(r, Object.hasOwn(dirty, `${r.kind}:${r.id}`) ? dirty[`${r.kind}:${r.id}`] : undefined, me);
    const docs = allDocs();
    const taken = new Map();   // key → the hash of its value as stored here now (null: gone)
    const differs = (r, src) => {   // a winning row with the value this device already has: nothing to write, only noted
      const key = `${r.kind}:${r.id}`;
      const have = docs.has(key) ? hashOf(docs.get(key)) : null;
      if (have !== (r.deleted ? null : hashOf(src.rowValue ? src.rowValue(r) : r.data))) return true;
      taken.set(key, have);
      return false;
    };
    const held = new Set();   // winning rows that did not land here (a full list, a library at its size): tried again
    const back = new Map();   // 4.4: rows an older app saved without the film: what is stored here goes back, key → changed_at
    for (const src of docSources) {
      if (src.locked?.() === true) continue;
      const unread = src.unread?.() === true;   // 4.17.1 nothing to compare with: apply() reads it again, or the rows wait (held)
      const mine = rows.filter((r) => sourceOf(`${r.kind}:${r.id}`) === src && wins(r) && (unread || differs(r, src)));
      if (!mine.length) continue;
      const keys = mine.map((r) => `${r.kind}:${r.id}`);
      for (const k of keys) applying.add(k);
      try {
        const next = src.docs((await src.apply(mine)) ?? src.get());
        for (const r of mine) {
          const k = `${r.kind}:${r.id}`;
          if (!r.deleted && !next.has(k)) held.add(k);
          else taken.set(k, next.has(k) ? hashOf(next.get(k)) : null);
          if (!r.deleted && next.has(k) && src.goesBack?.(r, next.get(k)) === true) back.set(k, r.changed_at);
        }
      } catch (err) {
        console.warn(`[sync] ${src.name} not updated`, err);
        for (const k of keys) held.add(k);
      } finally {
        for (const k of keys) applying.delete(k);
      }
    }
    if (taken.size || held.size) {
      await db.sync.update((cur) => {
        const d = { ...(cur?.dirty ?? {}) };
        const base = { ...(cur?.base ?? {}) };
        const wait = { ...(isObj(cur?.held) ? cur.held : {}) };
        const refused = { ...(isObj(cur?.refused) ? cur.refused : {}) };
        for (const [k, h] of taken) {
          delete d[k];
          delete wait[k];
          delete refused[k];
          if (h === null) delete base[k];
          else base[k] = h;
        }
        for (const k of held) wait[k] = true;
        if (!back.size) return { ...cur, dirty: d, base, held: wait, refused };
        // noted as a repair (js/data/db.js markChanged): one step past the row it repairs, and only while nobody else
        // has changed it since
        const made = { ...(isObj(cur?.derived) ? cur.derived : {}) };
        for (const [k, at] of back) {
          d[k] = now();
          made[k] = at;
        }
        return { ...cur, dirty: d, base, held: wait, refused, derived: made };
      });
      if (back.size) schedule(SYNC_TIMING.afterChange);
    }
  }

  const onVisible = () => {
    if (globalThis.document?.visibilityState !== 'visible') return;
    if (!status.lastAt || now() - status.lastAt > SYNC_TIMING.showGap) schedule(SYNC_TIMING.onShow);
  };
  const onOnline = () => schedule(SYNC_TIMING.onShow);
  let every = null;

  return {
    /**
     * The state for Settings › Account: { state: 'off'|'idle'|'syncing'|'paused'|'offline'|'error', lastAt, error, user,
     * held, refused, consent } — 'paused': the account's consent is not given (4.14: `consent` says why, D78).
     */
    status: () => ({ ...status, user: auth.user(), consent: consentNow() }),

    /** Listen for changes and sync now and then (call once, after the library and settings are loaded). */
    async start() {
      if (started) return;
      started = true;
      for (const src of docSources) {
        let seen = src.docs(src.get());
        offs.push(events.on(src.event ?? src.name, (p) => {
          const next = src.docs(p?.[src.name] ?? src.get());
          noteDocs(p?.prev ? src.docs(p.prev) : seen, next);
          seen = next;
        }));
      }
      for (const type of ['ride-saved', 'ride-deleted']) offs.push(events.on(type, () => schedule(SYNC_TIMING.afterChange)));
      offs.push(events.on('ride-updated', (p) => { if (p?.reason !== 'sync') schedule(SYNC_TIMING.afterChange); }));
      globalThis.document?.addEventListener?.('visibilitychange', onVisible);
      globalThis.addEventListener?.('online', onOnline);
      every = setInterval(() => {
        if (globalThis.document?.visibilityState !== 'hidden') schedule(0);
      }, SYNC_TIMING.every);
      try {
        const rec = await db.sync.get();
        status.lastAt = Number.isFinite(rec?.at) ? rec.at : null;
        status.held = isObj(rec?.held) ? Object.keys(rec.held).length : 0;
        status.refused = refusedKeys(rec).length;
      } catch {
        status.lastAt = null;
      }
      status.user = auth.user();
      setState(status.user ? 'idle' : 'off');
      schedule(SYNC_TIMING.atStart);
    },

    /** Resolves once the changes noted so far are stored (tests). */
    settled: () => noting,

    /** Sync now (Settings › Account › Sync now; after signing in). @returns {Promise<void>} */
    async now() {
      if (timer !== null) clearTimer(timer);
      timer = null;
      dueAt = Infinity;
      await run();
    },

    /** Signed in or out: refresh the state, and sync at once when signed in. */
    signedIn(user) {
      status.user = user;
      if (!user) {
        if (timer !== null) clearTimer(timer);
        timer = null;
        dueAt = Infinity;
        setState('off');
        return;
      }
      failures = 0;
      setState('idle');
      schedule(0);
    },

    /** After the account is deleted: this device keeps its data and its notes, and starts afresh next sign-in. */
    forgetAccount: () => forget(),

    /** Stop listening (tests; a window that lost the one-window lock). */
    stop() {
      stopped = true;
      if (timer !== null) clearTimer(timer);
      timer = null;
      clearInterval(every);
      for (const off of offs.splice(0)) off();
      globalThis.document?.removeEventListener?.('visibilitychange', onVisible);
      globalThis.removeEventListener?.('online', onOnline);
    },
  };
}

/** The kv record keys sync reads (for the docs: kv 'library' is the library; kv 'sync' the sync record). */
export const SYNC_RECORDS = Object.freeze({ library: LIBRARY_KV, sync: SYNC_KV });

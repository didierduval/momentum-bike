// 4.14.0 (ARCHITECTURE §10 D78 and §12.5, UX §7.86): consent for health data on the server. The decision and this
// device's copy (js/cloud/consent.js); sync against a fake Supabase that also answers /auth/v1/user and DELETE — nothing
// goes either way without consent, taking it back deletes the account's copy once on each device and every device keeps
// its data, given again they join afresh, another account's data stays apart; the sign-in sheet's tick, the consent
// sheet and Settings › Account on a pretend page; the privacy page; the words; and the newest release's pins (RELEASES[0],
// APP_VERSION, sw.js VERSION, the APK's number). Everybody here is made up; no real sign-in, no real server.
// Run: node --test tests/consent-4-14.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fakeIndexedDB } from './fakes/fake-idb.mjs';
import { fakeDocument, tick, typeInto } from './fakes/fake-dom.mjs';
import { createDb } from '../js/data/db.js';
import * as SY from '../js/cloud/sync.js';
import * as C from '../js/cloud/consent.js';
import { Emitter } from '../js/core/emitter.js';
import { mergeSettings, patchSettings } from '../js/core/settings.js';
import { consentRowText, consentTick, openConsentSheet, openSignInSheet, privacyUrl, syncStatusText } from '../js/ui/account.js';
import { PAGE_LISTS, ROW_TITLES, settingRow } from '../js/ui/settings-map.js';
import { SETTING_WORDS } from '../js/core/search-words.js';
import { RELEASES } from '../js/ui/release-log.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';
import { render } from '../tools/site/build.mjs';
import { LANGS, TEXTS } from '../tools/site/texts.mjs';

const { createLibraryStore } = await import('../js/app.js');

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const T0 = Date.UTC(2026, 11, 15, 9);
const SAM = Object.freeze({ id: 'u-sam', email: 'sam@example.com' });
const LEO = Object.freeze({ id: 'u-leo', email: 'leo@example.com' });
const iso = (ms) => new Date(ms).toISOString();

const ride = (id, at) => ({
  id, startedAt: at, endedAt: at + 60_000, name: `Ride ${id}`, notes: '', rpe: null, source: 'bike',
  device: { name: 'TEB6', protocol: 'ftms' }, summary: { movingSec: 60 }, laps: [], schema: 2,
});
const series = (len, fn) => Array.from({ length: len }, (_, i) => fn(i));
const streamsOf = (len = 3) => ({
  t: series(len, (i) => i), power: series(len, () => 100), cadence: series(len, () => 80), speed: series(len, () => 25),
  hr: series(len, () => null), distance: series(len, (i) => i * 7), kcal: series(len, (i) => i * 0.1), resistance: series(len, () => 8),
});

/** A kv as js/data/db.js's, in memory. */
function memoryKv() {
  const map = new Map();
  const writes = [];
  return {
    map, writes,
    get: async (k, d = null) => (map.has(k) ? structuredClone(map.get(k)) : d),
    set: async (k, v, opts) => { writes.push([k, opts]); map.set(k, structuredClone(v)); },
    delete: async (k) => { map.delete(k); },
  };
}

// ---- a fake Supabase: the items table (supabase/schema.sql) behind PostgREST, and Auth's /auth/v1/user ------------

function fakeServer() {
  const table = new Map();   // 'user|kind|id' → row
  const meta = new Map();    // user id → user_metadata (Google's own keys first)
  const metaOf = (id) => meta.get(id) ?? { full_name: 'Made Up' };
  const calls = [];
  const state = { offline: false };
  let micros = Date.UTC(2026, 11, 15, 12) * 1000;
  const stamp = () => {   // like Postgres: microseconds and an offset
    micros += 1234;
    const at = new Date(Math.floor(micros / 1000)).toISOString();
    return `${at.slice(0, -1)}${String(micros % 1000).padStart(3, '0')}+00:00`;
  };
  const fail = (status, code, message) => Object.assign(new Error(message), { code, status });
  const parseIn = (v) => [...v.slice(1, -1).matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1].replace(/\\(.)/g, '$1'));
  const matches = (row, col, filter) => {
    const dot = filter.indexOf('.');
    const [op, arg] = [filter.slice(0, dot), filter.slice(dot + 1)];
    if (op === 'eq') return String(row[col]) === arg;
    if (op === 'neq') return String(row[col]) !== arg;
    if (op === 'gte') return SY.stampMicros(row[col]) >= SY.stampMicros(arg);
    if (op === 'in') return parseIn(arg).includes(String(row[col]));
    if (op === 'like') return new RegExp(`^${arg.split('*').map((s) => s.replace(/[.\\^$+?()[\]{}|]/g, '\\$&')).join('.*')}$`).test(String(row[col]));
    throw new Error(`no filter ${op}`);
  };
  const order = (spec) => (a, b) => {
    for (const part of spec.split(',')) {
      const [col] = part.split('.');
      const x = col === 'changed_at' ? SY.stampMicros(a[col]) : a[col];
      const y = col === 'changed_at' ? SY.stampMicros(b[col]) : b[col];
      if (x !== y) return x < y ? -1 : 1;
    }
    return 0;
  };
  const userOf = (id) => ({ id, aud: 'authenticated', email: `${id}@example.com`,
    user_metadata: { ...metaOf(id) } });

  async function request(userId, path, { method = 'POST', body, headers = {} } = {}) {
    if (state.offline) throw fail(0, 'offline', 'No connection');
    if (!userId) throw fail(401, 'signed-out', 'Not signed in');
    const url = new URL(path, 'https://project.supabase.co');
    const json = JSON.parse(JSON.stringify(body ?? null));   // what goes over the wire
    calls.push({ user: userId, method, path: url.pathname, search: url.search });
    if (url.pathname === '/auth/v1/user') {
      if (method === 'PUT') {   // GoTrue: `data` is merged into user_metadata key by key
        assert.ok(json && typeof json.data === 'object' && !Array.isArray(json.data));
        meta.set(userId, { ...metaOf(userId), ...json.data });
      } else {
        assert.equal(method, 'GET');
      }
      return userOf(userId);
    }
    assert.equal(url.pathname, '/rest/v1/items');
    const q = url.searchParams;
    if (method === 'DELETE') {   // row-level security: only the person's own rows, and only those the filters name
      assert.ok([...q.keys()].length > 0, 'never a DELETE without a filter');
      for (const [key, row] of table) {
        if (row.user_id === userId && [...q].every(([col, f]) => matches(row, col, f))) table.delete(key);
      }
      return null;
    }
    if (method === 'POST') {
      assert.equal(q.get('on_conflict'), 'user_id,kind,id');
      const ignore = /resolution=ignore-duplicates/.test(headers.Prefer);
      const out = [];
      for (const r of json) {
        if (r.user_id !== userId) throw fail(403, 'rejected', 'new row violates row-level security policy');
        const key = `${userId}|${r.kind}|${r.id}`;
        const old = table.get(key);
        if (old && (ignore || r.updated_at < old.updated_at || (r.updated_at === old.updated_at && r.device <= old.device))) continue;
        table.set(key, { ...r, changed_at: stamp() });
        out.push({ kind: r.kind, id: r.id });
      }
      return out;
    }
    assert.equal(method, 'GET');
    let rows = [...table.values()].filter((r) => r.user_id === userId);
    for (const [col, filter] of q) if (!['select', 'order', 'limit'].includes(col)) rows = rows.filter((r) => matches(r, col, filter));
    if (q.get('order')) rows.sort(order(q.get('order')));
    if (q.get('limit')) rows = rows.slice(0, Number(q.get('limit')));
    const cols = q.get('select').split(',');
    return JSON.parse(JSON.stringify(rows.map((r) => Object.fromEntries(cols.map((c) => [c, r[c]])))));
  }
  return {
    request, calls, state,
    meta: (id) => metaOf(id),
    setMeta: (id, m) => meta.set(id, { ...metaOf(id), ...m }),
    row: (user, kind, id) => table.get(`${user}|${kind}|${id}`) ?? null,
    rows: (user) => [...table.values()].filter((r) => r.user_id === user),
    deletes: () => calls.filter((c) => c.method === 'DELETE').length,
  };
}

/** One device as js/app.js builds it: its database (notes on), library, settings, consent and sync. `asked: false`: 4.12.1. */
async function device(name, server, { user = SAM, at = T0, asked = true } = {}) {
  const clock = { now: at };
  const now = () => clock.now;
  const db = createDb({ name: 'momentum-bike', indexedDB: fakeIndexedDB(), storage: null, track: true, now });
  const events = new Emitter();
  const heard = [];
  events.on('cloud', (p) => heard.push(p));
  const library = createLibraryStore({ kv: db.kv, emit: (type, p) => events.emit(type, p), now });
  await library.load();
  let settings = mergeSettings({ onboarded: true });
  const save = async (patch) => {
    const prev = settings;
    settings = patchSettings(settings, patch);
    events.emit('settings', { settings, prev, patch });
    return settings;
  };
  let who = user;
  let ids = 0;
  let sync = null;
  const auth = { user: () => who, request: (path, opts) => server.request(who?.id ?? null, path, opts) };
  const consent = asked ? C.createConsent({ auth, kv: db.kv, now, onChange: () => { if (sync) events.emit('cloud', sync.status()); } }) : null;
  await consent?.load();
  sync = SY.createSync({ db, auth, library, events, now, consent, settings: { get: () => settings, save },
    setTimer: () => 0, clearTimer: () => {}, makeId: () => `${name}${++ids}` });
  await sync.start();
  return {
    db, sync, consent, clock, heard,
    signIn(u) { who = u; sync.signedIn(u); },
    rideIds: async () => (await db.rides.list()).map((r) => r.id).sort(),
    notes: async () => ({ ...((await db.sync.get())?.dirty ?? {}) }),
    record: () => db.sync.get(),
  };
}
const serverRides = (server, user = SAM.id) => server.rows(user).filter((r) => r.kind === 'ride' && !r.deleted).map((r) => r.id).sort();

// ---- the decision ------------------------------------------------------------------------------------------------------

test('a decision: { v, given, withdrawn }, the later step decides, a newer text asks again', () => {
  assert.equal(C.validConsent(null), null);
  assert.equal(C.validConsent({ v: 1, given: null, withdrawn: null }), null, 'nothing decided');
  assert.equal(C.validConsent({ v: 0, given: iso(T0) }), null);
  assert.equal(C.validConsent([1]), null);
  assert.deepEqual(C.validConsent({ v: 1, given: iso(T0), withdrawn: 'yesterday', x: 1 }), { v: 1, given: iso(T0), withdrawn: null });
  assert.equal(C.consentState(null), 'ask');
  assert.equal(C.consentState({ v: 1, given: iso(T0), withdrawn: null }), 'given');
  assert.equal(C.consentState({ v: 1, given: iso(T0), withdrawn: iso(T0 + 1) }), 'withdrawn');
  assert.equal(C.consentState({ v: 1, given: iso(T0 + 2), withdrawn: iso(T0 + 1) }), 'given', 'given again');
  assert.equal(C.consentState({ v: 1, given: null, withdrawn: iso(T0) }), 'withdrawn', 'No when asked');
  assert.equal(C.consentState({ v: 1, given: iso(T0), withdrawn: null }, 2), 'ask', 'agreed to an older text');
  assert.deepEqual([C.consentSyncs('given'), C.consentSyncs('unknown'), C.consentSyncs('ask'), C.consentSyncs('withdrawn')],
    [true, true, false, false], 'not heard yet: the next round asks the account first');
  // each step later than the last, also on a clock that went back
  const on = C.decide(null, true, T0);
  assert.deepEqual(on, { v: C.CONSENT_VERSION, given: iso(T0), withdrawn: null });
  const off = C.decide(on, false, T0 - 60_000);
  assert.deepEqual(off, { v: 1, given: iso(T0), withdrawn: iso(T0 + 1) });
  assert.equal(C.consentState(off), 'withdrawn');
  assert.equal(C.consentState(C.decide(off, true, T0)), 'given');
  assert.equal(C.decidedAt(off), T0 + 1);
  assert.equal(C.decidedAt(null), -Infinity);
  assert.deepEqual(C.consentOfUser({ user_metadata: { health_consent: on, full_name: 'X' } }), on);
  assert.equal(C.consentOfUser({ user_metadata: null }), null);
  assert.deepEqual(C.validCopy({ user: 'u', rec: on, sent: false, cleared: 'no' }), { user: 'u', rec: on, sent: false, cleared: null });
  assert.equal(C.validCopy({ rec: on }), null);
});

test('this device\'s copy: kept in kv (strict), for the account signed in only; a decision made here waits to be sent', async () => {
  const kv = memoryKv();
  let who = SAM;
  const asked = [];
  const changes = [];
  let meta = {};
  const auth = {
    user: () => who,
    request: async (path, { method, body } = {}) => {
      asked.push(method);
      if (method === 'PUT') meta = { ...meta, ...body.data };
      return { id: who.id, user_metadata: meta };
    },
  };
  const c = C.createConsent({ auth, kv, now: () => T0, onChange: (s) => changes.push(s) });
  await c.load();
  assert.equal(c.state(), 'unknown', 'not heard from the account yet');
  assert.equal(c.record(), null);
  await c.give();
  assert.deepEqual([c.state(), changes], ['given', ['given']]);
  assert.deepEqual(kv.map.get(C.CONSENT_KV), { user: SAM.id, rec: { v: 1, given: iso(T0), withdrawn: null }, sent: false, cleared: null });
  assert.deepEqual(kv.writes.at(-1), [C.CONSENT_KV, { durability: 'strict' }]);
  assert.deepEqual(await c.check(SAM), { state: 'given', clear: false, missed: false, withdrawn: null });
  assert.deepEqual(asked, ['GET', 'PUT'], 'sent to the account');
  assert.deepEqual(meta.health_consent, c.record());
  assert.equal(kv.map.get(C.CONSENT_KV).sent, true);
  await c.check(SAM);
  assert.deepEqual(asked, ['GET', 'PUT', 'GET'], 'once');

  who = LEO;   // another account on this device: its own decision, nothing of Sam's
  assert.equal(c.state(), 'unknown');
  assert.equal(c.record(), null);
  const again = C.createConsent({ auth, kv, now: () => T0 });
  await again.load();
  who = SAM;
  assert.equal(again.state(), 'given', 'read back after a restart');
  assert.equal(await c.check(null).then((a) => a.state), 'ask', 'signed out');
});

test('the account\'s later decision wins over one made here; one made during a round waits for the next', async () => {
  const kv = memoryKv();
  let meta = { health_consent: { v: 1, given: iso(T0), withdrawn: iso(T0 + 5000) } };   // taken back on another phone
  let during = null;
  const auth = {
    user: () => SAM,
    request: async (path, { method, body } = {}) => {
      if (method === 'PUT') meta = { ...meta, ...body.data };
      const answer = { id: SAM.id, user_metadata: { ...meta } };
      if (during?.on === method) {
        const { run } = during;
        during = null;
        await run();
      }
      return answer;
    },
  };
  let clock = T0 + 1000;
  const c = C.createConsent({ auth, kv, now: () => clock });
  await c.give();   // made before this phone heard of the withdrawal
  const a = await c.check(SAM);
  assert.deepEqual(a, { state: 'withdrawn', clear: true, missed: false, withdrawn: iso(T0 + 5000) });
  assert.equal(meta.health_consent.withdrawn, iso(T0 + 5000), 'the older decision made here is not sent');
  await c.cleared(SAM.id, a.withdrawn);
  assert.deepEqual(await c.check(SAM), { state: 'withdrawn', clear: false, missed: false, withdrawn: iso(T0 + 5000) }, 'acted on once');

  clock = T0 + 9000;
  during = { on: 'GET', run: () => c.give() };   // the person ticks while the round asks the account
  assert.deepEqual(await c.check(SAM), { state: 'given', clear: false, missed: false, withdrawn: null }, 'read after the answer: sent at once');
  assert.equal(meta.health_consent.given, iso(T0 + 9000));
  assert.equal(kv.map.get(C.CONSENT_KV).sent, true);
  await c.withdraw();
  during = { on: 'PUT', run: () => c.give() };   // and changes their mind while it is being sent
  assert.deepEqual(await c.check(SAM), { state: 'given', clear: false, missed: false, withdrawn: null }, 'what is known here now');
  assert.equal(meta.health_consent.withdrawn, iso(T0 + 9001));
  assert.equal(kv.map.get(C.CONSENT_KV).sent, false, 'not overwritten by the answer to the withdrawal');
  assert.deepEqual(await c.check(SAM), { state: 'given', clear: false, missed: true, withdrawn: iso(T0 + 9001) },
    '4.17.1: taken back and given again in between');
  assert.equal(meta.health_consent.given, iso(T0 + 9002), 'sent by the next round');
  assert.equal(kv.map.get(C.CONSENT_KV).sent, true);
});

// ---- sync waits for consent -------------------------------------------------------------------------------------------

test('without the account\'s consent nothing goes either way; the round pauses and says why', async () => {
  const server = fakeServer();
  const a = await device('a', server);
  try {
    await a.db.rides.put(ride('r1', T0), streamsOf());
    assert.equal(a.sync.status().consent, 'unknown');
    await a.sync.now();
    assert.deepEqual(server.calls.map((c) => `${c.method} ${c.path}`), ['GET /auth/v1/user'], 'only the consent was asked');
    assert.deepEqual([a.sync.status().state, a.sync.status().consent], ['paused', 'ask']);
    assert.ok(a.heard.some((p) => p.consent === 'ask'), 'the app hears it, and asks');
    assert.deepEqual(Object.keys(await a.notes()).sort(), ['ride:r1', 'streams:r1'], 'the change keeps its note');
    await a.consent.give();
    await a.sync.now();
    assert.deepEqual(server.meta(SAM.id).health_consent, { v: 1, given: iso(T0), withdrawn: null }, 'kept with the account');
    assert.equal(server.meta(SAM.id).full_name, 'Made Up', 'Google\'s own keys stay');
    assert.deepEqual(serverRides(server), ['r1']);
    assert.deepEqual([a.sync.status().state, a.sync.status().consent], ['idle', 'given']);
    assert.deepEqual(await a.notes(), {});
  } finally {
    a.sync.stop();
  }
});

test('taken back: the account\'s copy is deleted once on each device, all stop and keep their data; given again, they join afresh', async () => {
  const server = fakeServer();
  const a = await device('a', server);
  const b = await device('b', server, { at: T0 + 500 });
  try {
    await a.consent.give();
    await a.db.rides.put(ride('r1', T0), streamsOf());
    await a.sync.now();
    await b.db.rides.put(ride('b1', T0 + 500), streamsOf(2));
    await b.sync.now();
    assert.equal(b.consent.state(), 'given', 'a second device follows the account: no question there');
    await a.sync.now();
    for (const d of [a, b]) assert.deepEqual(await d.rideIds(), ['b1', 'r1']);

    a.clock.now = T0 + 10_000;
    await a.consent.withdraw();
    assert.equal(a.sync.status().consent, 'withdrawn', 'this device stops at once');
    await a.sync.now();
    assert.deepEqual(server.rows(SAM.id), [], 'the account\'s copy is deleted');
    assert.deepEqual(server.meta(SAM.id).health_consent, { v: 1, given: iso(T0), withdrawn: iso(T0 + 10_000) });
    assert.deepEqual([a.sync.status().state, a.sync.status().consent], ['paused', 'withdrawn']);
    const rec = await a.record();
    assert.deepEqual([rec.user, rec.cursor], [null, null], 'a starts afresh');
    assert.deepEqual(await a.rideIds(), ['b1', 'r1'], 'and keeps its data');

    b.clock.now = T0 + 11_000;
    await b.db.rides.put(ride('b2', T0 + 11_000), streamsOf(2));
    await b.sync.now();
    assert.deepEqual([b.sync.status().state, b.sync.status().consent], ['paused', 'withdrawn']);
    assert.deepEqual(server.rows(SAM.id), [], 'b sends nothing');
    assert.equal(server.deletes(), 2, 'each device deletes, in case a round of its own was still running');
    await a.sync.now();
    await b.sync.now();
    assert.equal(server.deletes(), 2, 'once for each withdrawal');
    assert.deepEqual(await b.rideIds(), ['b1', 'b2', 'r1']);

    b.clock.now = T0 + 20_000;
    await b.consent.give();   // Settings › Account on b, a day later
    await b.sync.now();
    assert.deepEqual(serverRides(server), ['b1', 'b2', 'r1'], 'b joins afresh with all it has');
    await a.sync.now();
    assert.equal(a.consent.state(), 'given', 'the account\'s decision reaches a');
    assert.deepEqual(await a.rideIds(), ['b1', 'b2', 'r1']);
    assert.equal((await a.record()).user, SAM.id);

    a.clock.now = T0 + 30_000;
    await a.consent.withdraw();
    await a.sync.now();
    await b.sync.now();
    assert.equal(server.deletes(), 4, 'a new withdrawal: each deletes once more');
    assert.deepEqual(server.rows(SAM.id), []);
  } finally {
    a.sync.stop();
    b.sync.stop();
  }
});

test('No when asked (signed in before 4.14): what an older version kept on the server goes, the device keeps everything', async () => {
  const server = fakeServer();
  const old = await device('old', server, { asked: false });   // 4.12.1 synced without asking
  await old.db.rides.put(ride('r1', T0), streamsOf());
  await old.sync.now();
  old.sync.stop();
  assert.deepEqual(serverRides(server), ['r1']);
  const a = await device('a', server, { at: T0 + 1000 });
  try {
    await a.db.rides.put(ride('a1', T0 + 1000), streamsOf());
    await a.sync.now();
    assert.equal(a.consent.state(), 'ask');
    assert.deepEqual(await a.rideIds(), ['a1'], 'nothing came down either');
    await a.consent.withdraw();
    await a.sync.now();
    assert.deepEqual(server.rows(SAM.id), []);
    assert.deepEqual(await a.rideIds(), ['a1']);
    assert.equal(a.consent.state(), 'withdrawn');
  } finally {
    a.sync.stop();
  }
});

test('another account\'s data on this device stays apart, also when this account takes its consent back', async () => {
  const server = fakeServer();
  server.setMeta(SAM.id, { health_consent: { v: 1, given: iso(T0), withdrawn: null } });
  const a = await device('a', server);
  try {
    await a.db.rides.put(ride('r1', T0), streamsOf());
    await a.sync.now();
    assert.deepEqual(serverRides(server), ['r1']);
    a.signIn(LEO);
    await a.consent.give(LEO.id);   // Leo's tick in the sign-in sheet
    await a.sync.now();
    assert.deepEqual([a.sync.status().state, a.sync.status().error], ['error', 'other-account']);
    a.clock.now = T0 + 5000;
    await a.consent.withdraw();
    await a.sync.now();
    assert.equal((await a.record()).user, SAM.id, 'Sam\'s data is still marked as Sam\'s');
    a.clock.now = T0 + 9000;
    await a.consent.give();
    await a.sync.now();
    assert.equal(a.sync.status().error, 'other-account', 'so it never joins Leo\'s account');
    assert.deepEqual(server.rows(LEO.id), []);
    assert.deepEqual(serverRides(server), ['r1'], 'and Sam\'s copy is untouched');
  } finally {
    a.sync.stop();
  }
});

// ---- the sheets on a pretend page --------------------------------------------------------------------------------------

/** `run` on a pretend page. */
async function onPage(run) {
  const had = ['document', 'CSS'].map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]);
  globalThis.document = fakeDocument();
  globalThis.CSS = { escape: String };
  try {
    return await run(globalThis.document);
  } finally {
    for (const [k, d] of had) if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k];
  }
}

/** The app's context for the account's sheets: a made-up account, no server. */
function fakeApp({ user = null, config = { googleClientId: '', emailCodes: true }, answer = true } = {}) {
  let who = user;
  const did = [];
  const sheets = [];
  const toasts = [];
  const confirms = [];
  const auth = {
    user: () => who,
    signInWithIdToken: async (token, nonce) => { did.push(['google', token, typeof nonce]); who = SAM; return SAM; },
    sendCode: async (to) => { did.push(['send', to]); return to; },
    verifyCode: async (to, code) => { did.push(['verify', to, code]); who = SAM; return SAM; },
    request: async () => { throw new Error('no server here'); },
  };
  const consent = C.createConsent({ auth, kv: memoryKv(), now: () => T0 });
  const ctx = {
    cloud: { auth, consent, config, sync: { now: async () => { did.push(['sync']); } } },
    ui: {
      sheet: (el, o) => {
        const s = { el, ...o, open: true };
        s.close = () => { if (s.open) { s.open = false; o.onClose?.(); } };
        sheets.push(s);
        return s.close;
      },
      toast: (text) => toasts.push(text),
      confirm: async (o) => { confirms.push(o); return answer; },
    },
  };
  return { ctx, did, sheets, toasts, confirms, consent };
}
const byText = (root, text) => root.querySelectorAll('button').find((b) => b.textContent.includes(text));
const errorOf = (root) => root.querySelectorAll('.field__error').find((e) => !e.classList.contains('acc-consent__hint'));
const hintOf = (root) => root.querySelector('.acc-consent__hint');   // right under the tick
const tickBox = (root, on = true) => {
  const box = root.querySelector('.acc-consent__box');
  box.checked = on;
  box.fire('change');
  return box;
};

test('sign-in sheet in the app: Google stays off until the tick, which gives consent with the sign-in', () => onPage(async (doc) => {
  const app = fakeApp();
  const native = { ready: Promise.resolve({ features: ['auth'] }),
    call: async (op, args) => { app.did.push([op, args]); return op === 'auth.google' ? { idToken: 'made-up-token' } : null; } };
  const done = openSignInSheet(app.ctx, { native });
  await tick();
  const { el: root, title } = app.sheets[0];
  assert.equal(title, EN['acc.sheet.title']);
  const parts = root.children.map((c) => c.className);
  assert.deepEqual(parts.slice(0, 3), ['acc-lead', 'acc-consent', 'acc-google'], 'the tick between the lead and Google');
  assert.equal(root.querySelector('.acc-consent__text label').textContent, EN['acc.consent.tick']);
  const google = root.querySelector('.acc-google__btn');
  const send = byText(root, EN['acc.email.send']);
  for (const b of [google, send]) {
    assert.equal(b.getAttribute('aria-disabled'), 'true');
    assert.ok(b.classList.contains('is-off'));
  }
  google.click();   // a key, or a script: still nothing without the tick
  await tick();
  assert.deepEqual(app.did, []);
  assert.equal(hintOf(root).textContent, EN['acc.consent.first']);
  assert.equal(hintOf(root).hidden, false);
  assert.equal(errorOf(root).hidden, true, 'the sheet\'s own error line stays for the other errors');
  assert.equal(doc.activeElement, root.querySelector('.acc-consent__box'), 'to the box');
  const box = tickBox(root);
  assert.deepEqual([hintOf(root).hidden, hintOf(root).textContent], [true, '']);
  for (const b of [google, send]) assert.equal(b.getAttribute('aria-disabled'), 'false');
  tickBox(root, false);
  root.querySelector('.acc-google').fire('click');   // a tap on the dimmed button lands on its box
  assert.equal(hintOf(root).textContent, EN['acc.consent.first']);
  tickBox(root);
  assert.equal(box.checked, true);
  google.click();
  await done;
  assert.deepEqual(app.did.map((d) => d[0]), ['auth.google', 'google']);
  assert.equal(app.sheets[0].open, false);
  assert.equal(app.consent.state(), 'given', 'the tick, kept for the account that signed in');
  assert.deepEqual(app.consent.record(), { v: 1, given: iso(T0), withdrawn: null });
  assert.equal(app.toasts[0], EN['acc.welcome'].replace('{email}', SAM.email));
}));

test('sign-in sheet in Chrome, a code by email: no code is sent and none is checked without the tick', () => onPage(async () => {
  const app = fakeApp();
  const done = openSignInSheet(app.ctx, { native: null });
  await tick();
  const root = app.sheets[0].el;
  assert.equal(root.querySelector('.acc-google'), null, 'no Google here (no client id in this made-up copy)');
  typeInto(root.querySelector('input[type="email"]'), 'sam@example.com');
  byText(root, EN['acc.email.send']).click();
  await tick();
  assert.deepEqual(app.did, []);
  assert.equal(hintOf(root).textContent, EN['acc.consent.first']);
  tickBox(root);
  byText(root, EN['acc.email.send']).click();
  await tick();
  assert.deepEqual(app.did, [['send', 'sam@example.com']]);
  tickBox(root, false);
  typeInto(root.querySelector('.acc-code'), '123456');   // six digits sign in by themselves — not without the tick
  await tick();
  assert.equal(app.did.length, 1);
  tickBox(root);
  typeInto(root.querySelector('.acc-code'), '123456');
  await done;
  assert.deepEqual(app.did.at(-1), ['verify', 'sam@example.com', '123456']);
  assert.equal(app.consent.state(), 'given');

  const none = fakeApp({ config: { googleClientId: '', emailCodes: false } });
  const closed = openSignInSheet(none.ctx, { native: null });
  await tick();
  assert.equal(none.sheets[0].el.querySelector('.acc-consent'), null, 'no way in: no tick either');
  assert.equal(errorOf(none.sheets[0].el).textContent, EN['acc.err.config']);
  none.sheets[0].close();
  await closed;
}));

test('the tick\'s link: the privacy page at its part on sync, in the app\'s language; in the Android app through the browser', () => onPage(async () => {
  assert.equal(privacyUrl('en', 'https://example.org/momentum/'), 'https://example.org/momentum/site/privacy.html#sync');
  assert.equal(privacyUrl('fr', 'https://example.org/momentum/#/settings'), 'https://example.org/momentum/site/fr/privacy.html#sync');
  assert.equal(privacyUrl('de', 'https://example.org/momentum/index.html'), 'https://example.org/momentum/site/de/privacy.html#sync');
  assert.equal(privacyUrl('es', 'https://example.org/momentum/'), 'https://example.org/momentum/site/privacy.html#sync');
  for (const lang of LANGS) {
    const page = privacyUrl(lang, 'https://example.org/').replace('https://example.org/', '');
    const [file, anchor] = page.split('#');
    assert.ok(existsSync(new URL(`../${file}`, import.meta.url)), file);
    assert.ok(read(file).includes(`id="${anchor}"`), `${file}#${anchor}`);
  }
  const opened = [];
  const native = { call: async (op, args) => { opened.push([op, args]); } };
  const inApp = consentTick({ native });
  const link = inApp.el.querySelector('.acc-consent__link');
  assert.deepEqual([link.textContent, link.getAttribute('target'), link.getAttribute('rel')], [EN['acc.consent.link'], '_blank', 'noopener']);
  const ev = link.fire('click');
  assert.equal(ev.defaultPrevented, true, 'a page of this site would open inside the app');
  assert.deepEqual(opened, [['app.open', { url: link.getAttribute('href') }]]);
  const inChrome = consentTick();
  assert.equal(inChrome.el.querySelector('.acc-consent__link').fire('click').defaultPrevented, false, 'Chrome: a new tab');
  assert.equal(inChrome.on(), false, 'never ticked to begin with');
}));

test('the consent sheet, asked once: Keep syncing only with the tick; No takes it back after a confirm', () => onPage(async () => {
  const app = fakeApp({ user: SAM });
  const yes = openConsentSheet(app.ctx, { ask: true });
  await tick();
  const root = app.sheets[0].el;
  assert.equal(app.sheets[0].title, EN['acc.consent.title']);
  assert.equal(root.querySelector('.acc-lead').textContent, EN['acc.consent.lead']);
  const ok = root.querySelector('[data-fk="consent-yes"]');
  assert.deepEqual([ok.textContent, ok.getAttribute('aria-disabled')], [EN['acc.consent.keep'], 'true']);
  ok.click();
  root.querySelector('.acc-go').fire('click');
  assert.equal(hintOf(root).textContent, EN['acc.consent.first']);
  assert.equal(app.consent.state(), 'unknown', 'nothing decided');
  tickBox(root);
  assert.equal(ok.getAttribute('aria-disabled'), 'false');
  ok.click();
  assert.equal(await yes, true);
  assert.equal(app.consent.state(), 'given');
  assert.deepEqual(app.did, [['sync']], 'and syncs at once');

  const no = fakeApp({ user: SAM, answer: false });
  const asked = openConsentSheet(no.ctx, { ask: true });
  await tick();
  byText(no.sheets[0].el, EN['acc.consent.no']).click();
  await tick();
  assert.equal(no.confirms[0].title, EN['acc.consent.off.title']);
  assert.equal(no.confirms[0].danger, true);
  assert.equal(no.sheets[0].open, true, 'Cancel: still asked');
  assert.equal(no.consent.state(), 'unknown');
  no.sheets[0].close();
  assert.equal(await asked, null, 'closed: nothing decided, the next start asks again');

  const stop = fakeApp({ user: SAM });
  const stopped = openConsentSheet(stop.ctx, { ask: true });
  await tick();
  byText(stop.sheets[0].el, EN['acc.consent.no']).click();
  assert.equal(await stopped, false);
  assert.equal(stop.consent.state(), 'withdrawn');
  assert.deepEqual(stop.toasts, [EN['acc.consent.offDone']]);

  const again = fakeApp({ user: SAM });   // Settings › Account: on again
  const on = openConsentSheet(again.ctx);
  await tick();
  const el = again.sheets[0].el;
  assert.equal(el.querySelector('.acc-lead'), null);
  assert.equal(byText(el, EN['acc.consent.no']), undefined);
  assert.equal(el.querySelector('[data-fk="consent-yes"]').textContent, EN['acc.consent.on']);
  again.sheets[0].close();
  assert.equal(await on, null);
  assert.equal(await openConsentSheet(fakeApp().ctx), null, 'signed out: no sheet');
}));

test('Settings › Account: the switch and its line, the Sync row only while sync may run, the hub line, the search', () => {
  assert.match(consentRowText('given', { given: iso(T0) }), /^With your consent since .*2026\.$/);
  assert.equal(consentRowText('given', null), '');
  assert.equal(consentRowText('withdrawn', null), EN['acc.consent.row.off']);
  assert.equal(consentRowText('ask', null), EN['acc.consent.row.ask']);
  assert.equal(consentRowText('unknown', null), '');
  assert.equal(syncStatusText({ state: 'paused', lastAt: null, consent: 'ask' }), EN['acc.row.ask']);
  assert.equal(syncStatusText({ state: 'paused', lastAt: null, consent: 'withdrawn' }), EN['acc.row.off']);
  assert.equal(syncStatusText({ state: 'idle', lastAt: null, consent: 'given' }), EN['acc.sync.never']);
  assert.equal(syncStatusText({ state: 'off', lastAt: null, consent: 'ask' }), '', 'signed out');

  assert.deepEqual(PAGE_LISTS.account, [[null, ['account', 'consent', 'syncNow', 'signOut', 'deleteAccount']]]);
  assert.equal(ROW_TITLES.consent, 'acc.consent.row');
  const ctxWith = (state, user = SAM) => ({ settings: mergeSettings({}), cloud: { auth: { user: () => user }, consent: { state: () => state } } });
  for (const [state, sync] of [['given', true], ['unknown', true], ['ask', false], ['withdrawn', false]]) {
    assert.equal(settingRow('syncNow', ctxWith(state)).shown, sync, state);
    assert.equal(settingRow('consent', ctxWith(state)).shown, true, state);
  }
  assert.equal(settingRow('consent', ctxWith('given', null)).shown, false, 'signed out');
  assert.equal(settingRow('consent', ctxWith('given')).help, EN['acc.consent.row.help']);
  assert.match(SETTING_WORDS.consent[0], /consent/);
  const view = read('js/ui/views/settings.js');
  assert.match(view, /warn: s\?\.account\?\.state === 'error' \|\| s\?\.account\?\.consent === 'ask'/, 'the hub line warns');
  assert.match(view, /consent: \(\) => switchRow\(\{ ic: 'shield'/);
  assert.match(view, /checked: consentNow\(\) === 'given', warn: consentNow\(\) === 'ask'/);
});

test('the app: every round asks first, who was signed in before is asked once at a free moment', () => {
  const app = read('js/app.js');
  assert.match(app, /const consent = createConsent\(\{ auth, kv: db\.kv, onChange:/);
  assert.match(app, /settings: \{ get: \(\) => ctx\.settings, save: \(patch\) => saveSettings\(patch\) \}, consent,/);
  assert.match(app, /ctx\.cloud = \{ auth, sync, consent, config: CLOUD, ready: cloudReady\(CLOUD\) \}/);
  assert.match(app, /await ctx\.cloud\.consent\.load\(\);[^\n]*\n\s+ctx\.events\.on\('cloud', \(st\) => \{ if \(st\?\.consent === 'ask'\) askConsent\(\); \}\);[^\n]*\n\s+ctx\.cloud\.sync\.start\(\);/);
  assert.match(app, /const consentFree = \(\) => canFind\(\) && !tourOn && !shareWaiting && !shareOpening && !activityActive\(\) && !outdoorLive\(\)/);
  assert.match(app, /consentAsked = true;\n\s+const \{ openConsentSheet \} = await import\('\.\/ui\/account\.js'\);\n\s+await openConsentSheet\(ctx, \{ native: ctx\.native \?\? null, ask: true \}\);/);
  assert.match(read('js/cloud/sync.js'), /if \(consent && !\(await allowed\(user\)\)\) return;\n\s+setState\('syncing'\);/);
  assert.match(read('js/ui/account.js'), /native\.call\('app\.open', \{ url \}\)/, 'parity: the app opens the page in the browser');
  assert.match(read('docs/ARCHITECTURE.md'), /\n\| Consent for health data on the server \(4\.14\) \| the sheets and the switch \| same \|/);
});

// ---- the privacy page, the words, the docs, the release ---------------------------------------------------------------

test('the privacy page says how consent is given and taken back, in three languages', () => {
  assert.equal(TEXTS['pv.consent'].length, 3);
  for (const lang of LANGS) {
    const i = LANGS.indexOf(lang);
    const html = render(lang, 'privacy');
    assert.ok(html.includes(`<h2 id="sync">${TEXTS['pv.sync.h'][i]}</h2>`), lang);
    assert.ok(html.includes(TEXTS['pv.consent'][i]), lang);
    assert.ok(read(lang === 'en' ? 'site/privacy.html' : `site/${lang}/privacy.html`).includes(TEXTS['pv.consent'][i]), `${lang}: run node tools/site/build.mjs`);
  }
  assert.match(TEXTS['pv.consent'][0], /one tick when you sign in\. Take it back in Settings › Account/);
  assert.match(TEXTS['pv.consent'][1], /Réglages › Compte/);
  assert.match(TEXTS['pv.consent'][2], /Einstellungen › Konto/);
  for (const s of TEXTS['pv.why']) assert.doesNotMatch(s, /Sign out|Déconnecte|abmelden/, 'signing out does not take consent back');
});

const block = (lang) => /\/\/ 4\.14 consent for health data on the server[\s\S]*?\n {2}\/\/ D54/.exec(read(`js/i18n/${lang}.js`))[0];

test('the words: one line and a link, in three languages (FR tu, DE du), and UX §9.79 word for word', () => {
  const keys = [...block('en').matchAll(/^ {2}'([^']+)':/gm)].map((m) => m[1]);
  assert.equal(keys.length, 19);
  for (const lang of ['fr', 'de']) assert.deepEqual([...block(lang).matchAll(/^ {2}'([^']+)':/gm)].map((m) => m[1]), keys, lang);
  const all = [...keys, 'rel.r4140.1'];
  for (const D of [EN, FR, DE]) for (const k of all) assert.ok(typeof D[k] === 'string' && D[k].trim() === D[k] && D[k], k);
  for (const k of all) {
    assert.doesNotMatch(FR[k], /\bvous\b|\bvotre\b|\bvos\b/i, `${k}: tu`);
    assert.doesNotMatch(DE[k], /\bSie (?:können|haben|müssen|möchten)\b|\bIhre?n?\b/, `${k}: du`);
  }
  assert.match(EN['acc.consent.tick'], /^I agree that my health data is kept on the server\.$/);
  assert.match(FR['acc.consent.tick'], /données de santé/);
  assert.match(DE['acc.consent.tick'], /Gesundheitsdaten/);
  for (const D of [EN, FR, DE]) assert.ok(D['acc.consent.tick'].length <= 90, 'one line, no long text');
  const ux = read('docs/UX_SPEC.md');
  for (const k of all) {
    const row = `| \`${k}\` | ${[EN, FR, DE].map((D) => D[k]).join(' | ')} |`;
    assert.ok(ux.includes(`\n${row}\n`), row);
  }
  assert.ok(ux.includes('\n### 7.86 Consent for health data on the server (4.14, ARCHITECTURE §10 D78)\n'));
  assert.ok(ux.includes('\n### 9.79 4.14: consent for health data on the server\n'));
  const arch = read('docs/ARCHITECTURE.md');
  assert.ok(arch.includes('\n- **D78 Consent for health data on the server (4.14).**'));
  assert.ok(arch.includes('\n### 12.5 Consent for health data (4.14, `js/cloud/consent.js`, D78)\n'));
});

test('4.14.0: its line, the numbers, consent.js works offline; the Android app stays 1.7.0', () => {
  const i = RELEASES.findIndex((r) => r.v === '4.14.0');   // 4.15.0 (D79) came after it
  assert.deepEqual(RELEASES[i], { v: '4.14.0', day: '2026-12-15', lines: 1 });
  assert.equal(RELEASES[i + 1].v, '4.13.0');   // the tablet layout (D77), joined just before
  for (const D of [EN, FR, DE]) assert.equal(D['rel.r4140.2'], undefined);
  assert.ok(read('sw.js').includes("'./js/cloud/consent.js'"), 'in the precache');
  assert.ok(Number(read('android/app/build.gradle.kts').match(/versionCode = (\d+)/)[1]) >= 9, 'no new app needed: 1.7.0 or later');
  for (const f of ['js/cloud/consent.js', 'tests/consent-4-14.test.mjs']) assert.doesNotMatch(read(f), /\r/, `${f}: LF`);
});

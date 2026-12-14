// Cloud sync (3.10, ARCHITECTURE §12) end to end on one machine: devices of one account, each the real thing —
// js/data/db.js on a fake IndexedDB with its change notes on, the app's library store, the settings, js/cloud/sync.js
// — and between them a fake Supabase: the items table of supabase/schema.sql as PostgREST serves it (each person's rows
// only, the trigger that keeps the newest write and stamps changed_at, upserts that ignore or merge duplicates and
// return what they wrote, the filters, order and limit sync reads with). Then the database's notes and the helpers.
// Run: node --test tests/cloud-sync.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeIndexedDB } from './fakes/fake-idb.mjs';
import { createDb, SYNC_KV, markChanged } from '../js/data/db.js';
import * as SY from '../js/cloud/sync.js';
import { Emitter } from '../js/core/emitter.js';
import { mergeSettings, patchSettings } from '../js/core/settings.js';
import { emptyEquipment } from '../js/core/library.js';
import { withEntry } from '../js/core/weight.js';
import { createWeightStore, weightSource } from '../js/data/weight-store.js';
import { createHealthStores } from '../js/data/health-stores.js';   // 4.0 (D59)
import { groupSessions, joinPlan, leavePlan } from '../js/core/combo.js';   // 3.14 (D57)

const { createLibraryStore } = await import('../js/app.js');

const T0 = Date.UTC(2026, 11, 9, 9);
const USER = Object.freeze({ id: 'u-sam', email: 'sam@example.com' });
const OTHER = Object.freeze({ id: 'u-leo', email: 'leo@example.com' });

const ride = (id, at, extra = {}) => ({
  id, startedAt: at, endedAt: at + 60_000, name: `Ride ${id}`, notes: '', rpe: null, source: 'bike',
  device: { name: 'TEB6', protocol: 'ftms' }, summary: { movingSec: 60 }, laps: [], schema: 2, ...extra,
});
const series = (len, fn) => Array.from({ length: len }, (_, i) => fn(i));
const streamsOf = (len = 3) => ({
  t: series(len, (i) => i), power: series(len, () => 100), cadence: series(len, () => 80),
  speed: series(len, () => 25), hr: series(len, () => null), distance: series(len, (i) => i * 7),
  kcal: series(len, (i) => i * 0.1), resistance: series(len, () => 8),
});

// ---- a fake Supabase --------------------------------------------------------------------------------------------------

/** supabase/schema.sql's items table behind PostgREST, for the user each request is signed in as. */
function fakeServer() {
  const table = new Map();   // 'user|kind|id' → row
  const calls = [];
  const state = { offline: false };
  let micros = Date.UTC(2026, 11, 9, 12) * 1000;
  const stamp = () => {   // like Postgres: microseconds and an offset
    micros += 1234;
    const iso = new Date(Math.floor(micros / 1000)).toISOString();
    return `${iso.slice(0, -1)}${String(micros % 1000).padStart(3, '0')}+00:00`;
  };
  const fail = (status, code, message) => Object.assign(new Error(message), { code, status });
  const parseIn = (v) => {
    assert.match(v, /^\(.*\)$/);
    return [...v.slice(1, -1).matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1].replace(/\\(.)/g, '$1'));
  };
  const matches = (row, col, filter) => {
    const dot = filter.indexOf('.');
    const op = filter.slice(0, dot);
    const arg = filter.slice(dot + 1);
    if (op === 'eq') return String(row[col]) === arg;
    if (op === 'neq') return String(row[col]) !== arg;
    if (op === 'gte') return SY.stampMicros(row[col]) >= SY.stampMicros(arg);
    if (op === 'in') return parseIn(arg).includes(String(row[col]));
    if (op === 'like') {   // `*` is PostgREST's %
      return new RegExp(`^${arg.split('*').map((s) => s.replace(/[.\\^$+?()[\]{}|]/g, '\\$&')).join('.*')}$`).test(String(row[col]));
    }
    throw new Error(`no filter ${op}`);
  };
  const order = (spec) => (a, b) => {
    for (const part of spec.split(',')) {
      const [col, dir] = part.split('.');
      assert.equal(dir, 'asc');
      const x = col === 'changed_at' ? SY.stampMicros(a[col]) : a[col];
      const y = col === 'changed_at' ? SY.stampMicros(b[col]) : b[col];
      if (x !== y) return x < y ? -1 : 1;
    }
    return 0;
  };
  async function request(userId, path, { method = 'POST', body, headers = {} } = {}) {
    if (state.offline) throw fail(0, 'offline', 'No connection');
    if (!userId) throw fail(401, 'signed-out', 'Not signed in');
    if (method === 'POST' && Number.isFinite(state.postsLeft)) {   // the connection drops after this many uploads
      if (state.postsLeft <= 0) throw fail(0, 'offline', 'No connection');
      state.postsLeft -= 1;
    }
    const url = new URL(path, 'https://project.supabase.co');
    assert.equal(url.pathname, '/rest/v1/items');
    const q = url.searchParams;
    const json = JSON.parse(JSON.stringify(body ?? null));   // what goes over the wire
    calls.push({ user: userId, method, search: url.search, rows: Array.isArray(json) ? json.length : 0,
      prefer: headers.Prefer ?? null });
    if (method === 'POST') {
      assert.equal(q.get('on_conflict'), 'user_id,kind,id');
      const ignore = /resolution=ignore-duplicates/.test(headers.Prefer);
      assert.ok(ignore || /resolution=merge-duplicates/.test(headers.Prefer));
      assert.match(headers.Prefer, /return=representation/);
      const keys = Object.keys(json[0]).sort().join();
      const out = [];
      for (const r of json) {
        assert.equal(Object.keys(r).sort().join(), keys, 'PostgREST: every object of a bulk insert has the same keys');
        if (r.user_id !== userId) throw fail(403, 'rejected', 'new row violates row-level security policy');
        assert.ok(r.kind.length >= 1 && r.kind.length <= 40 && r.id.length >= 1 && r.id.length <= 200, 'checks');
        assert.ok(Number.isInteger(r.updated_at) && r.updated_at >= 0, 'updated_at: a bigint ≥ 0');
        const key = `${userId}|${r.kind}|${r.id}`;
        const old = table.get(key);
        if (old && (ignore || r.updated_at < old.updated_at
          || (r.updated_at === old.updated_at && r.device <= old.device))) continue;   // the trigger keeps the newest
        table.set(key, { ...r, changed_at: stamp() });
        out.push({ kind: r.kind, id: r.id });   // select=kind,id: only what was written comes back
      }
      return out;
    }
    assert.equal(method, 'GET');
    let rows = [...table.values()].filter((r) => r.user_id === userId);   // row-level security
    for (const [col, filter] of q) {
      if (!['select', 'order', 'limit'].includes(col)) rows = rows.filter((r) => matches(r, col, filter));
    }
    if (q.get('order')) rows.sort(order(q.get('order')));
    if (q.get('limit')) rows = rows.slice(0, Number(q.get('limit')));
    const cols = q.get('select').split(',');
    return JSON.parse(JSON.stringify(rows.map((r) => Object.fromEntries(cols.map((c) => [c, r[c]])))));
  }
  return {
    request, calls, state,
    row: (user, kind, id) => table.get(`${user}|${kind}|${id}`) ?? null,
    rows: (user) => [...table.values()].filter((r) => r.user_id === user),
  };
}

/** One device: its database (notes on), library store, settings, events and sync, signed in as `user` (or not). */
async function device(name, server, { user = USER, at = T0, busy = () => false, settings: start = {}, log = false,
  idb = fakeIndexedDB(), health: logs = false } = {}) {   // 4.0: `idb` the same phone again; `health` its trackers' logs
  const clock = { now: at };
  const now = () => clock.now;
  const db = createDb({ name: 'momentum-bike', indexedDB: idb, storage: null, track: true, now });
  const events = new Emitter();
  const heard = [];
  for (const type of ['ride-updated', 'cloud']) events.on(type, (p) => heard.push([type, p]));
  const library = createLibraryStore({ kv: db.kv, emit: (type, p) => events.emit(type, p), now });
  await library.load();
  let settings = mergeSettings({ onboarded: true, ...start });
  const save = async (patch) => {
    const prev = settings;
    settings = patchSettings(settings, patch);
    events.emit('settings', { settings, prev, patch });
    await sync.settled();
    return settings;
  };
  let who = user;
  let ids = 0;
  const auth = { user: () => who, request: (path, opts) => server.request(who?.id ?? null, path, opts) };
  // the weight log (D54) as js/app.js registers it: its store on this device's kv, and its source
  const weights = createWeightStore({ kv: db.kv, emit: (type, p) => events.emit(type, p), now });
  await weights.load();
  const health = createHealthStores({ kv: db.kv, emit: (type, p) => events.emit(type, p), now });   // 4.0 (D59)
  await health.load();
  const sync = SY.createSync({ db, auth, library, events, busy, now, settings: { get: () => settings, save },
    sources: [...(log ? [weightSource(weights)] : []), ...(logs ? health.sources() : [])], setTimer: () => 0, clearTimer: () => {}, makeId: () => `${name}${++ids}` });
  await sync.start();
  return {
    db, library, sync, clock, save, health,
    get settings() { return settings; },
    signIn(u) { who = u; sync.signedIn(u); },
    signOut() { who = null; sync.signedIn(null); },
    rideIds: async () => (await db.rides.list()).map((r) => r.id).sort(),
    notes: async () => ({ ...((await db.sync.get())?.dirty ?? {}) }),
    record: () => db.sync.get(),
    updates: () => heard.filter(([type]) => type === 'ride-updated').map(([, p]) => p),
    lib: async (fn) => { await library.update(fn); await sync.settled(); },
    weigh: async (e) => { await weights.update((rec) => withEntry(rec, e)); await sync.settled(); },
    unweigh: async (id) => { await weights.update((rec) => withEntry(rec, null, id)); await sync.settled(); },
    weightIds: () => weights.get().entries.map((e) => e.id).sort(),
  };
}

const stopAll = (...devices) => { for (const d of devices) d.sync.stop(); };

// ---- two devices, one account ---------------------------------------------------------------------------------------

test('two devices change different fields of one section: both changes stay (a doc per field)', async () => {
  const server = fakeServer();
  const a = await device('a', server);
  const b = await device('b', server, { at: T0 + 500 });
  await a.sync.now();
  await b.sync.now();
  a.clock.now = T0 + 1000;
  await a.save({ goals: { weeklyMinutes: 200 } });
  b.clock.now = T0 + 2000;   // b's change is newer, and must not carry a's field back to its old value
  await b.save({ goals: { strengthDays: 4 } });
  await a.sync.now();
  await b.sync.now();
  await a.sync.now();
  for (const d of [a, b]) assert.deepEqual([d.settings.goals.weeklyMinutes, d.settings.goals.strengthDays], [200, 4]);
  stopAll(a, b);
});

test('a recalculation on an old copy keeps a deletion and a rename made elsewhere; the other rides take it', async () => {
  const server = fakeServer();
  const a = await device('a', server);
  const b = await device('b', server, { at: T0 + 500 });
  try {
    for (const id of ['r1', 'r2', 'r3']) await a.db.rides.put(ride(id, T0), streamsOf(3));
    await a.sync.now();
    await b.sync.now();
    b.clock.now = T0 + 10_000;
    await b.db.rides.delete('r1');
    await b.db.rides.update('r2', { name: 'Hill repeats' });
    await b.sync.now();
    a.clock.now = T0 + 20_000;   // later than b's changes, but made on a copy from before them (a has not pulled)
    for (const id of await a.rideIds()) {
      await a.db.rides.rewrite(id, (r, s) => ({ ride: { ...r, summary: { ...r.summary, ftp: 250 } },
        ...(id === 'r2' ? { streams: { ...s, power: s.power.map((w) => w + 5) } } : {}) }));
    }
    assert.deepEqual(Object.keys((await a.record()).derived).sort(), ['ride:r1', 'ride:r2', 'ride:r3', 'streams:r2']);
    await a.sync.now();
    assert.deepEqual(await a.rideIds(), ['r2', 'r3'], 'the deletion made elsewhere stays');
    assert.equal((await a.db.rides.get('r2')).name, 'Hill repeats', 'so does the rename');
    assert.equal((await a.db.streams.get('r2')).power[0], 100, 'a ride and its streams yield together');
    assert.equal((await a.db.rides.get('r3')).summary.ftp, 250, 'a ride nobody else changed takes the recalculation');
    assert.equal(server.row(USER.id, 'ride', 'r1').deleted, true);
    assert.equal(server.row(USER.id, 'ride', 'r2').data.name, 'Hill repeats');
    assert.equal(server.row(USER.id, 'streams', 'r2').data.power[0], 100);
    assert.equal(server.row(USER.id, 'ride', 'r3').updated_at, 1, "one step past the copy it was made from (a join's 0)");
    assert.deepEqual(await a.notes(), {}, 'nothing left to send');
    await b.sync.now();
    assert.equal((await b.db.rides.get('r3')).summary.ftp, 250);
    b.clock.now = T0 + 30_000;
    await b.db.rides.update('r3', { name: 'Easy spin' });   // a change after the recalculation still wins
    await b.sync.now();
    await a.sync.now();
    assert.deepEqual([(await a.db.rides.get('r3')).name, (await a.db.rides.get('r3')).summary.ftp], ['Easy spin', 250]);
  } finally {
    stopAll(a, b);
  }
});

test('items that do not fit here (a full list) wait, are counted, and come in once there is room', async () => {
  const server = fakeServer();
  const a = await device('a', server);
  const b = await device('b', server, { at: T0 + 500 });
  const own = (who, n) => Array.from({ length: n }, (_, i) => ({ id: `cx-${who}${i}`, name: `${who} ${i}` }));
  try {
    await a.lib((d) => { d.exercises = own('a', 48); });
    await b.lib((d) => { d.exercises = own('b', 4); });
    await a.sync.now();
    await b.sync.now();
    await a.sync.now();
    for (const d of [a, b]) {
      assert.equal(d.library.get().exercises.length, 50, 'the cap');
      assert.equal(d.sync.status().held, 2, 'two of the account\'s exercises wait here');
      assert.equal(Object.keys((await d.record()).held).length, 2);
    }
    await a.lib((d) => { d.exercises = d.exercises.filter((x) => !['cx-a0', 'cx-a1'].includes(x.id)); });
    await a.sync.now();
    await b.sync.now();
    for (const d of [a, b]) {
      assert.equal(d.library.get().exercises.length, 50, 'room made: the waiting ones came in');
      assert.equal(d.sync.status().held, 0);
    }
    assert.ok(!b.library.get().exercises.some((x) => x.id === 'cx-a0'), 'the deletion reached b');
  } finally {
    stopAll(a, b);
  }
});

test('a first upload cut off halfway goes on from the next request, not from the start', async () => {
  const server = fakeServer();
  const a = await device('a', server, { user: null });
  try {
    for (let i = 0; i < 60; i++) await a.db.rides.put(ride(`r${i}`, T0 + i), streamsOf(3));
    server.state.postsLeft = 1;
    a.signIn(USER);
    await a.sync.now();
    assert.equal(a.sync.status().state, 'offline');
    const first = server.calls.filter((c) => c.method === 'POST');
    assert.equal(first.length, 1);
    const left = Object.keys(await a.notes()).length;
    server.state.postsLeft = Infinity;
    await a.sync.now();
    const total = server.rows(USER.id).length;   // 60 rides, their streams, the settings field 'onboarded'
    assert.equal(total, 121);
    assert.equal(left, total - first[0].rows, 'the answered request was settled at once');
    assert.ok(left > 0);
    const again = server.calls.filter((c) => c.method === 'POST').slice(1);
    assert.equal(again.reduce((n, c) => n + c.rows, 0), left, 'only what was left went');
    assert.deepEqual(await a.notes(), {});
  } finally {
    stopAll(a);
  }
});

test('a registered source (a weight log, as the weight-control work adds one) syncs entry by entry', async () => {
  const server = fakeServer();
  const a = await device('a', server, { log: true });
  const b = await device('b', server, { log: true, at: T0 + 1000 });
  await a.weigh({ id: 'w1', at: T0, kg: 80 });
  await a.weigh({ id: 'w2', at: T0 + 86_400_000, kg: 79.5 });
  await a.sync.now();
  await b.sync.now();
  assert.deepEqual(b.weightIds(), ['w1', 'w2']);
  assert.ok(server.row(USER.id, 'weight', 'w2'), 'one row per entry, its own kind');
  b.clock.now += 5000;
  await b.unweigh('w1');
  await b.sync.now();
  await a.sync.now();
  assert.deepEqual(a.weightIds(), ['w2'], 'a deletion travels');
  assert.deepEqual(await a.notes(), {}, "taking it is not a change of a's own");
  const c = await device('c', server, { log: true, user: null, at: T0 + 9000 });
  await c.weigh({ id: 'w3', at: T0 + 2 * 86_400_000, kg: 79 });
  c.signIn(USER);
  await c.sync.now();
  assert.deepEqual(c.weightIds(), ['w2', 'w3'], "joining: the account's entries come, its own is added");
  await a.sync.now();
  assert.deepEqual(a.weightIds(), ['w2', 'w3']);
  const d = await device('d', server, { log: true, user: null, at: T0 + 9500 });
  d.signIn(USER);
  await d.sync.now();
  assert.deepEqual(d.weightIds(), ['w2', 'w3'], "an empty log is not offered, so it takes the account's");
  stopAll(a, b, c, d);
});

test('a ride and its per-second data go to the other device, and so does its deletion', async () => {
  const server = fakeServer();
  const a = await device('a', server);
  const b = await device('b', server);
  try {
    await a.db.rides.put(ride('r1', T0), streamsOf(3));
    assert.deepEqual(Object.keys(await a.notes()).sort(), ['ride:r1', 'streams:r1'], 'noted in the write itself');
    await a.sync.now();
    assert.deepEqual(await a.notes(), {}, 'sent: nothing left to send');
    assert.equal(a.sync.status().state, 'idle');
    assert.equal(server.row(USER.id, 'ride', 'r1').device, 'a2', 'joining the account gave a its id there');
    await b.sync.now();
    assert.deepEqual(await b.rideIds(), ['r1']);
    assert.deepEqual(await b.db.streams.get('r1'), streamsOf(3));
    assert.deepEqual(b.updates().at(-1), { ids: ['r1'], all: true, reason: 'sync', count: 1 });
    assert.deepEqual(await b.notes(), {}, 'what came from the cloud is no change of b\'s to send back');

    await b.db.rides.delete('r1');
    await b.sync.now();
    assert.equal(server.row(USER.id, 'ride', 'r1').deleted, true, 'a tombstone');
    assert.equal(server.row(USER.id, 'streams', 'r1').deleted, true);
    await a.sync.now();
    assert.deepEqual(await a.rideIds(), []);
    assert.equal(await a.db.streams.get('r1'), null);
  } finally {
    stopAll(a, b);
  }
});

test('both change one ride: the newer change wins everywhere, whichever device syncs first', async () => {
  const server = fakeServer();
  const a = await device('a', server);
  const b = await device('b', server);
  const nameOn = async (d) => (await d.db.rides.get('r1')).name;
  try {
    await a.db.rides.put(ride('r1', T0), streamsOf(3));
    await a.sync.now();
    await b.sync.now();
    // a syncs first, b's change is the newer one
    a.clock.now = T0 + 1000;
    await a.db.rides.update('r1', { name: 'From a' });
    b.clock.now = T0 + 2000;
    await b.db.rides.update('r1', { name: 'From b' });
    await a.sync.now();
    await b.sync.now();
    await a.sync.now();
    assert.equal(server.row(USER.id, 'ride', 'r1').data.name, 'From b');
    assert.deepEqual([await nameOn(a), await nameOn(b)], ['From b', 'From b']);
    // the newer change syncs first: the server keeps it, and a takes it back in the same round
    a.clock.now = T0 + 3000;
    await a.db.rides.update('r1', { name: 'Older' });
    b.clock.now = T0 + 4000;
    await b.db.rides.update('r1', { name: 'Newer' });
    await b.sync.now();
    await a.sync.now();
    assert.equal(server.row(USER.id, 'ride', 'r1').data.name, 'Newer');
    assert.deepEqual([await nameOn(a), await nameOn(b)], ['Newer', 'Newer']);
    assert.deepEqual(await a.notes(), {});
    // the same moment: the larger device id wins, as on the server
    a.clock.now = T0 + 5000;
    b.clock.now = T0 + 5000;
    await a.db.rides.update('r1', { name: 'Tie a' });
    await b.db.rides.update('r1', { name: 'Tie b' });
    await b.sync.now();
    await a.sync.now();
    assert.deepEqual([await nameOn(a), await nameOn(b)], ['Tie b', 'Tie b'], '"b2" > "a2"');
  } finally {
    stopAll(a, b);
  }
});

test('a pull reads the last two minutes again, but writes nothing new and sends nothing back', async () => {
  const server = fakeServer();
  const a = await device('a', server);
  const b = await device('b', server);
  try {
    await a.db.rides.put(ride('r1', T0), streamsOf(3));
    await a.save({ goals: { weeklyMinutes: 200 } });
    await a.sync.now();
    await b.sync.now();
    assert.equal(b.updates().length, 1);
    assert.equal(b.settings.goals.weeklyMinutes, 200);
    const from = server.calls.length;
    await b.sync.now();
    assert.ok(server.calls.slice(from).every((c) => c.method === 'GET'), 'b sends nothing back');
    assert.ok(server.calls.slice(from).some((c) => /changed_at=gte\./.test(c.search)), 'from its cursor, less 2 min');
    assert.equal(b.updates().length, 1, 'the same rows again change nothing: no reload');
    assert.deepEqual(await b.notes(), {});
  } finally {
    stopAll(a, b);
  }
});

test('signing in on a second device: the account\'s copy wins, what only that device has is added', async () => {
  const server = fakeServer();
  const a = await device('a', server);
  const b = await device('b', server, { user: null });
  try {
    await a.save({ goals: { weeklyMinutes: 200 } });
    await a.db.rides.put(ride('r1', T0), streamsOf(3));
    await a.sync.now();
    b.clock.now = T0 + 60_000;   // later, but made before b signed in
    await b.save({ goals: { weeklyMinutes: 300 } });
    await b.db.rides.put(ride('b1', T0 + 60_000), streamsOf(2));
    const from = server.calls.length;
    await b.sync.now();
    assert.equal(server.calls.length, from, 'signed out: nothing sent');
    assert.equal(b.sync.status().state, 'off');
    b.signIn(USER);
    await b.sync.now();
    assert.equal(b.settings.goals.weeklyMinutes, 200, 'the account\'s copy');
    assert.deepEqual(await b.rideIds(), ['b1', 'r1']);
    assert.deepEqual(await b.db.streams.get('b1'), streamsOf(2));
    await a.sync.now();
    assert.deepEqual(await a.rideIds(), ['b1', 'r1'], 'b\'s own ride is in the account');
    assert.equal(a.settings.goals.weeklyMinutes, 200);
  } finally {
    stopAll(a, b);
  }
});

test('a fresh device signing in first does not hand the account its defaults (the phone keeps its profile)', async () => {
  const server = fakeServer();
  const laptop = await device('a', server);
  const phone = await device('b', server, { user: null,
    settings: { profile: { weightKg: 82, ftp: 180, maxHr: 185 }, goals: { weeklyMinutes: 240 } } });
  try {
    await phone.lib((d) => { d.equipment = { ...emptyEquipment(), dumbbells: [5, 10] }; });
    assert.deepEqual(phone.library.get().equipment.dumbbells, [5, 10]);
    await laptop.sync.now();
    assert.deepEqual(server.rows(USER.id).map((r) => `${r.kind}:${r.id}`), ['settings:onboarded'],
      'only what the laptop changed from its defaults');
    phone.signIn(USER);
    await phone.sync.now();
    assert.equal(phone.settings.profile.weightKg, 82);
    assert.equal(phone.settings.profile.ftp, 180);
    assert.deepEqual(phone.library.get().equipment.dumbbells, [5, 10]);
    await laptop.sync.now();
    assert.equal(laptop.settings.profile.weightKg, 82, 'the laptop takes the phone\'s');
    assert.equal(laptop.settings.goals.weeklyMinutes, 240);
    assert.deepEqual(laptop.library.get().equipment.dumbbells, [5, 10]);
    assert.deepEqual(await laptop.notes(), {});
  } finally {
    stopAll(laptop, phone);
  }
});

test('library: an item from each device, a deletion, a challenge (by def.id) — the same library on both', async () => {
  const server = fakeServer();
  const a = await device('a', server);
  const b = await device('b', server);
  const ids = (d) => d.library.get().exercises.map((x) => x.id).sort();
  try {
    await a.sync.now();
    await b.sync.now();
    await a.lib((d) => { d.exercises.push({ id: 'cx-plank', name: 'Plank' }); });
    b.clock.now = T0 + 10;
    await b.lib((d) => { d.exercises.push({ id: 'cx-squat', name: 'Squat' }); });
    await a.sync.now();
    await b.sync.now();
    await a.sync.now();
    assert.deepEqual(ids(a), ['cx-plank', 'cx-squat']);
    assert.deepEqual(ids(b), ['cx-plank', 'cx-squat']);
    a.clock.now = T0 + 20;
    await a.lib((d) => { d.exercises = d.exercises.filter((x) => x.id !== 'cx-squat'); });
    await a.sync.now();
    await b.sync.now();
    assert.deepEqual(ids(b), ['cx-plank']);
    assert.equal(server.row(USER.id, 'lib.exercises', 'cx-squat').deleted, true);
    await a.lib((d) => { d.challenges.push({ def: { id: 'ch-week', goal: 3 }, startedAt: T0 }); });
    await a.sync.now();
    await b.sync.now();
    assert.equal(b.library.get().challenges[0]?.def?.id, 'ch-week');
    assert.deepEqual(await b.notes(), {}, 'taking them is no change of b\'s');
  } finally {
    stopAll(a, b);
  }
});

test('4.4 (D67): an older version that saves a filmed exercise does not take its movement from the others', async () => {
  const server = fakeServer();
  const phone = await device('a', server);
  const tablet = await device('b', server);   // its app is older than 4.4
  const move = { v: 1, view: 'side', d: 2000, t: [0, 0.5], c: { x: 0, y: [52, 40], tr: 0, thN: 0, shN: 0, thF: 0, shF: 0,
    uaN: 0, faN: 0, uaF: 0, faF: 0 } };
  const tempo = { down: 2, up: 1, hold: 0 };
  const of = (d) => d.library.get().exercises.find((x) => x.id === 'cx-mine');
  const older = (x, change) => { const { move: m, tempo: t, ...rest } = x; return { ...rest, ...change }; };
  try {
    await phone.lib((d) => { d.exercises.push({ id: 'cx-mine', name: 'Mine', fig: 'bodyweight-squat', tempo, move }); });
    await phone.sync.now();
    await tablet.sync.now();
    assert.deepEqual(of(tablet).move, move, 'an older app keeps what it does not know, until its user saves');

    tablet.clock.now = T0 + 1000;
    await tablet.lib((d) => { d.exercises = d.exercises.map((x) => older(x, { name: 'Mine, slower' })); });
    await tablet.sync.now();
    assert.equal(server.row(USER.id, 'lib.exercises', 'cx-mine').data.move, undefined, 'lost in the account');

    phone.clock.now = T0 + 500;   // even a phone whose clock is behind
    await phone.sync.now();
    assert.equal(of(phone).name, 'Mine, slower');
    assert.deepEqual(of(phone).move, move);
    assert.deepEqual(Object.keys(await phone.notes()), ['lib.exercises:cx-mine'], 'it goes back to the account');
    await phone.sync.now();
    const row = server.row(USER.id, 'lib.exercises', 'cx-mine');
    assert.deepEqual([row.data.name, row.data.move, row.data.tempo], ['Mine, slower', move, tempo]);
    assert.deepEqual(await phone.notes(), {});

    const fresh = await device('c', server);
    await fresh.sync.now();
    assert.deepEqual(of(fresh).move, move, 'a device that never had it gets it');
    await tablet.sync.now();
    const sent = server.calls.filter((c) => c.method === 'POST').length;
    for (const d of [phone, tablet, fresh, phone]) await d.sync.now();
    assert.equal(server.calls.filter((c) => c.method === 'POST').length, sent, 'and then it is quiet');

    // taken away on purpose: that travels
    phone.clock.now = T0 + 5000;
    await phone.lib((d) => { d.exercises = d.exercises.map((x) => older(x, { move: null })); });
    await phone.sync.now();
    await fresh.sync.now();
    assert.equal(of(fresh).move, null);
    fresh.sync.stop();
  } finally {
    stopAll(phone, tablet);
  }
});

test('settings go section by section; the language, the paired bike and the last backup stay on each device', async () => {
  const server = fakeServer();
  const a = await device('a', server);
  const b = await device('b', server);
  try {
    await a.sync.now();
    await b.sync.now();
    await b.save({ language: 'de', bike: { lastId: 'BB:BB', lastName: 'TEB6 b' } });
    assert.deepEqual(await b.notes(), {}, 'device-only fields are no change to sync');
    a.clock.now = T0 + 100;
    await a.save({ language: 'fr', bike: { lastId: 'AA:AA', levels: 24 }, data: { lastBackupAt: T0 },
      goals: { strengthDays: 3 } });
    assert.deepEqual(Object.keys(await a.notes()).sort(), ['settings:bike.levels', 'settings:goals.strengthDays'],
      'a doc per field: only what changed');
    await a.sync.now();
    assert.equal(server.row(USER.id, 'settings', 'bike.lastId'), null, 'never leaves the device');
    await b.sync.now();
    assert.equal(b.settings.bike.levels, 24);
    assert.equal(b.settings.goals.strengthDays, 3);
    assert.equal(b.settings.bike.lastId, 'BB:BB');
    assert.equal(b.settings.language, 'de');
    assert.equal(b.settings.data.lastBackupAt, null);
    assert.deepEqual(await b.notes(), {});
  } finally {
    stopAll(a, b);
  }
});

test('offline: changes wait with their time, then go; a live ride or workout holds the round back', async () => {
  const server = fakeServer();
  let busy = false;
  const a = await device('a', server, { busy: () => busy });
  try {
    await a.sync.now();
    server.state.offline = true;
    a.clock.now = T0 + 5000;
    await a.db.rides.put(ride('r2', T0 + 5000), streamsOf(2));
    await a.sync.now();
    assert.equal(a.sync.status().state, 'offline');
    assert.equal((await a.notes())['ride:r2'], T0 + 5000);
    server.state.offline = false;
    busy = true;
    const from = server.calls.length;
    await a.sync.now();
    assert.equal(server.calls.length, from, 'busy: no round');
    busy = false;
    await a.sync.now();
    assert.equal(a.sync.status().state, 'idle');
    assert.equal(server.row(USER.id, 'ride', 'r2').updated_at, T0 + 5000);
    assert.deepEqual(await a.notes(), {});
  } finally {
    stopAll(a);
  }
});

test('more rows than a page come down in pages', async () => {
  const server = fakeServer();
  const a = await device('a', server);
  const b = await device('b', server);
  try {
    for (let i = 0; i < 130; i++) await a.db.rides.put(ride(`p${String(i).padStart(3, '0')}`, T0 + i));
    await a.sync.now();
    assert.ok(server.calls.filter((c) => c.method === 'POST' && c.rows === 100).length >= 1, 'at most 100 rows a post');
    const from = server.calls.length;
    await b.sync.now();
    assert.equal((await b.rideIds()).length, 130);
    assert.ok(server.calls.slice(from).filter((c) => c.method === 'GET').length >= 2);
  } finally {
    stopAll(a, b);
  }
});

test('signing out keeps the notes; the same account goes on, another account is refused until Delete account', async () => {
  const server = fakeServer();
  const a = await device('a', server);
  try {
    await a.db.rides.put(ride('r1', T0), streamsOf(3));
    await a.sync.now();
    a.signOut();
    assert.equal(a.sync.status().state, 'off');
    a.clock.now = T0 + 5000;
    await a.db.rides.put(ride('r2', T0 + 5000), streamsOf(2));
    a.signIn(USER);
    await a.sync.now();
    assert.equal(server.row(USER.id, 'ride', 'r2').updated_at, T0 + 5000, 'the same account: the change keeps its time');
    assert.equal((await a.record()).device, 'a2');
    a.signIn(OTHER);
    await a.sync.now();
    assert.deepEqual([a.sync.status().state, a.sync.status().error], ['error', 'other-account'], 'another account');
    assert.equal(server.rows(OTHER.id).length, 0, "nothing of this device goes to another person's account");
    assert.equal(server.rows(USER.id).filter((r) => r.kind === 'ride').length, 2);
    await a.sync.forgetAccount();
    const rec = await a.record();
    assert.deepEqual([rec.user, rec.cursor, rec.at], [null, null, null], 'a deleted account: the next sign-in joins');
    assert.deepEqual(await a.rideIds(), ['r1', 'r2'], 'the device keeps its data');
  } finally {
    stopAll(a);
  }
});

test('a session that ended stops the round quietly (state off); other failures back off and say error', async () => {
  const server = fakeServer();
  const a = await device('a', server);
  try {
    const request = server.request;
    server.request = async () => { throw Object.assign(new Error('ended'), { code: 'signed-out' }); };
    const sync = SY.createSync({ db: a.db, auth: { user: () => USER, request: (...x) => server.request(...x) },
      library: a.library, events: new Emitter(), settings: { get: () => a.settings, save: a.save },
      setTimer: () => 0, clearTimer: () => {} });
    await sync.now();
    assert.equal(sync.status().state, 'off');
    server.request = async () => { throw Object.assign(new Error('down'), { code: 'unavailable', status: 503 }); };
    await sync.now();
    assert.deepEqual([sync.status().state, sync.status().error], ['error', 'unavailable']);
    server.request = request;
    sync.stop();
  } finally {
    stopAll(a);
  }
});

// ---- the database's notes ---------------------------------------------------------------------------------------------

test('db: with notes on, every ride and streams write is noted with its time; a test database notes nothing', async () => {
  let now = T0;
  const db = createDb({ name: 'momentum-bike', indexedDB: fakeIndexedDB(), storage: null, track: true, now: () => now });
  const dirty = async () => ({ ...((await db.kv.get(SYNC_KV, null))?.dirty ?? {}) });
  await db.rides.put(ride('r1', T0), streamsOf(2));
  assert.deepEqual(await dirty(), { 'ride:r1': T0, 'streams:r1': T0 });
  now = T0 + 1;
  await db.rides.update('r1', { name: 'x' });
  assert.deepEqual(await dirty(), { 'ride:r1': T0 + 1, 'streams:r1': T0 });
  now = T0 + 2;
  await db.rides.delete('nope');
  assert.equal((await dirty())['ride:nope'], undefined, 'nothing deleted, nothing noted');
  await db.rides.delete('r1');
  assert.deepEqual(await dirty(), { 'ride:r1': T0 + 2, 'streams:r1': T0 + 2 });
  const plain = createDb({ name: 'momentum-bike', indexedDB: fakeIndexedDB(), storage: null });
  await plain.rides.put(ride('r1', T0), streamsOf(2));
  assert.equal(await plain.kv.get(SYNC_KV, null), null);
  assert.deepEqual(markChanged(null, ['ride:a'], 5), { v: 1, dirty: { 'ride:a': 5 } });
  const rec = { v: 1, cursor: 'c1', dirty: { 'ride:b': 3, 'ride:w': 0 } };
  assert.deepEqual(markChanged(rec, ['ride:a', 'ride:b', 'ride:w'], 9, { derived: true }),
    { v: 1, cursor: 'c1', dirty: { 'ride:a': 9, 'ride:b': 3, 'ride:w': 0 }, derived: { 'ride:a': 'c1' } },
    'derived: only where nothing is noted yet, with the cursor it was made at');
  assert.deepEqual(markChanged({ ...rec, dirty: { 'ride:a': 9 }, derived: { 'ride:a': 'c1' } }, ['ride:a'], 12),
    { v: 1, cursor: 'c1', dirty: { 'ride:a': 12 }, derived: {} }, 'a change made here after it: a plain change');
});

test('db.sync.apply: the winner rule, a ride deletion takes its streams, a wrong id is refused, notes of written keys go', async () => {
  const db = createDb({ name: 'momentum-bike', indexedDB: fakeIndexedDB(), storage: null, track: true, now: () => T0 });
  await db.rides.put(ride('r1', T0), streamsOf(2));
  await db.rides.put(ride('r2', T0), streamsOf(2));
  const rows = [
    { kind: 'ride', id: 'r1', deleted: true, data: null, updated_at: T0 + 1, device: 'z' },
    { kind: 'ride', id: 'r2', deleted: false, data: ride('other', T0), updated_at: T0 + 1, device: 'z' },
    { kind: 'ride', id: 'r3', deleted: false, data: ride('r3', T0), updated_at: T0 + 1, device: 'z' },
    { kind: 'streams', id: 'r3', deleted: false, data: streamsOf(4), updated_at: T0 + 1, device: 'z' },
  ];
  const { changed, skipped } = await db.sync.apply(rows, (row) => row.id !== 'r3' || row.kind === 'ride');
  assert.deepEqual(changed.sort(), ['r1', 'r3']);
  assert.equal(skipped, 2, 'r2: its data is another ride; streams r3: the rule said no');
  assert.equal(await db.rides.get('r1'), null);
  assert.equal(await db.streams.get('r1'), null, 'the deletion took the streams');
  assert.equal((await db.rides.get('r2')).id, 'r2');
  assert.equal(await db.streams.get('r3'), null);
  const dirty = (await db.sync.get()).dirty;
  assert.equal(dirty['ride:r1'], undefined, 'written: its note goes');
  assert.equal(dirty['ride:r2'], T0, 'not written: its note stays');
  assert.deepEqual(await db.sync.keys(), { rides: ['r2', 'r3'], streams: ['r2'] });
});

// ---- the helpers -------------------------------------------------------------------------------------------------------

test('remoteWins: nothing noted or a weak note → the remote row; else the newer time, then the larger device id', () => {
  const row = { updated_at: 100, device: 'b' };
  for (const noted of [undefined, null, 0]) assert.equal(SY.remoteWins(row, noted, 'a'), true);
  assert.equal(SY.remoteWins(row, 99, 'a'), true);
  assert.equal(SY.remoteWins(row, 101, 'a'), false);
  assert.equal(SY.remoteWins(row, 100, 'a'), true);
  assert.equal(SY.remoteWins(row, 100, 'c'), false);
});

test('keys, hashes, batches, PostgREST lists and server times', () => {
  assert.deepEqual(SY.splitKey('lib.exercises:cx-a'), { kind: 'lib.exercises', id: 'cx-a' });
  assert.deepEqual(SY.splitKey('ride:a:b'), { kind: 'ride', id: 'a:b' });
  assert.equal(SY.canonical({ b: 1, a: [1, { d: 2, c: undefined }] }), '{"a":[1,{"d":2}],"b":1}');
  assert.equal(SY.hashOf({ a: 1, b: 2 }), SY.hashOf({ b: 2, a: 1 }));
  assert.notEqual(SY.hashOf({ a: 1 }), SY.hashOf({ a: 2 }));
  const rows = [...series(5, (i) => ({ updated_at: 0, data: i })), ...series(5, (i) => ({ updated_at: 9, data: i }))];
  const batches = SY.batchesOf(rows, { maxRows: 3 });
  assert.deepEqual(batches.map((b) => b.length), [3, 2, 3, 2]);
  assert.ok(batches.every((b) => b.every((r) => (r.updated_at === 0) === (b[0].updated_at === 0))), 'weak apart');
  assert.deepEqual(SY.batchesOf([{ updated_at: 1, data: 'x'.repeat(900) }, { updated_at: 1, data: 'y' }],
    { maxBytes: 1000 }).map((b) => b.length), [1, 1]);
  assert.equal(SY.inList(['a', 'b"c', 'd\\e']), '("a","b\\"c","d\\\\e")');
  assert.equal(SY.stampMicros('2026-12-09T12:00:00.123456+00:00'), Date.UTC(2026, 11, 9, 12) * 1000 + 123456);
  assert.equal(SY.stampMicros('2026-12-09T13:00:00.5+01:00'), Date.UTC(2026, 11, 9, 12) * 1000 + 500000);
  assert.ok(Number.isNaN(SY.stampMicros('soon')));
  assert.equal(SY.before('2026-12-09T12:02:00.123456+00:00', 120_000), '2026-12-09T12:00:00.123Z');
  assert.equal(SY.before(null, 1), null);
  assert.match(SY.newDeviceId(), /^[a-z0-9]{16}$/);
});

test('library and settings as documents: the ids, the defaults, a remote patch and a library draft', () => {
  const lib = { exercises: [{ id: 'cx-a', name: 'A' }], challenges: [{ def: { id: 'ch-1' } }], equipment: emptyEquipment() };
  assert.deepEqual([...SY.libraryDocs(lib).keys()], ['lib.exercises:cx-a', 'lib.challenges:ch-1', 'lib.equipment:all']);
  assert.equal(SY.libraryDocs({ ...lib, readOnly: true }).size, 0, 'a newer Momentum\'s library: hands off');
  assert.equal(SY.isDefaultDoc('lib.equipment:all', emptyEquipment()), true);
  assert.equal(SY.isDefaultDoc('settings:goals.weeklyMinutes', mergeSettings({}).goals.weeklyMinutes), true);
  assert.equal(SY.isDefaultDoc('settings:goals.weeklyMinutes', 200), false);
  const docs = SY.settingsDocs({ ...mergeSettings({ bike: { lastId: 'x' } }), training: { custom: [{ id: 'w1', n: 1 }], plan: null } });
  assert.ok(![...docs.keys()].some((k) => /^settings:(language|version|hrm)|^settings:bike\.(lastId|lastName|demo)$/.test(k)));
  assert.ok(docs.has('settings:bike.levels') && !docs.has('settings:training.custom'));
  assert.deepEqual(docs.get('settings.training.custom:w1'), { id: 'w1', n: 1 }, 'bike workouts go item by item');
  assert.deepEqual(SY.settingsPatch([
    { kind: 'settings', id: 'bike.levels', data: 20, deleted: false },
    { kind: 'settings', id: 'bike.lastId', data: 'y', deleted: false },
    { kind: 'settings', id: 'language', data: 'fr', deleted: false },
    { kind: 'settings', id: 'goals.weeklyMinutes', data: null, deleted: true },
    { kind: 'settings.training.custom', id: 'w2', data: { id: 'w2' }, deleted: false },
    { kind: 'settings.training.custom', id: 'w1', data: null, deleted: true },
  ], { training: { custom: [{ id: 'w1' }, { id: 'w0' }] } }), { bike: { levels: 20 }, training: { custom: [{ id: 'w0' }, { id: 'w2' }] } });
  const draft = { exercises: [{ id: 'cx-a', name: 'A' }], challenges: [{ def: { id: 'ch-1' }, n: 1 }] };
  SY.applyLibraryRows(draft, [
    { kind: 'lib.exercises', id: 'cx-a', deleted: false, data: { id: 'cx-a', name: 'A2' } },
    { kind: 'lib.exercises', id: 'cx-b', deleted: false, data: { id: 'cx-b', name: 'B' } },
    { kind: 'lib.exercises', id: 'cx-c', deleted: false, data: { id: 'cx-x', name: 'wrong id' } },
    { kind: 'lib.challenges', id: 'ch-1', deleted: true, data: null },
    { kind: 'lib.equipment', id: 'all', deleted: false, data: { ...emptyEquipment(), pairs: false } },
  ]);
  assert.deepEqual(draft.exercises, [{ id: 'cx-a', name: 'A2' }, { id: 'cx-b', name: 'B' }]);
  assert.deepEqual(draft.challenges, []);
  assert.equal(draft.equipment.pairs, false);
  assert.deepEqual(SY.changedKeys(new Map([['a', 1], ['b', 2]]), new Map([['a', 1], ['b', 3], ['c', 4]])), ['b', 'c']);
  assert.deepEqual(SY.changedKeys(new Map([['a', 1]]), new Map()), ['a']);
});

test('the weight log as a source (3.11): a remote entry is cleaned and keyed by its id, a bad one dropped, a newer log locked', async () => {
  const mem = new Map();
  const kv = {
    get: async (k, fallback) => (mem.has(k) ? structuredClone(mem.get(k)) : fallback),
    set: async (k, v) => { mem.set(k, structuredClone(v)); return v; },
  };
  const store = createWeightStore({ kv, now: () => T0 });
  await store.load();
  const src = weightSource(store);
  assert.equal(src.owns('weight', 'w1'), true);
  assert.equal(src.owns('item', 'w1'), false);
  await src.apply([
    { kind: 'weight', id: 'w1', data: { id: 'w1', at: T0, kg: 80.0004, extra: 1 } },
    { kind: 'weight', id: 'w2', data: { id: 'other', at: T0, kg: 80 } },
    { kind: 'weight', id: 'w3', data: { id: 'w3', at: T0, kg: 900 } },
  ]);
  assert.deepEqual(store.get().entries, [{ id: 'w1', at: T0, kg: 80, waistCm: null }], 'cleaned; a wrong id or weight dropped');
  assert.deepEqual([...src.docs(store.get()).keys()], ['weight:w1']);
  await src.apply([{ kind: 'weight', id: 'w1', deleted: true }]);
  assert.deepEqual(store.get().entries, []);
  assert.equal(src.locked(), false);
  mem.set('weights', { v: 99, entries: [] });
  await store.load();
  assert.equal(src.locked(), true, 'a log saved by a newer Momentum syncs neither way');
});

test('3.14 (D57): activities joined into a session on one device are that session on the other; taken out, too', async () => {
  const server = fakeServer();
  const a = await device('a', server);
  const b = await device('b', server, { at: T0 + 500 });
  try {
    for (const [id, at] of [['r1', T0], ['r2', T0 + 3_600_000], ['r3', T0 + 4_500_000]]) await a.db.rides.put(ride(id, at), streamsOf(3));
    await a.sync.now();
    await b.sync.now();
    a.clock.now = T0 + 6_000_000;
    const { after } = await a.db.rides.updateAll((all) => joinPlan(all, { ids: ['r1', 'r2', 'r3'], name: 'Evening' }));
    assert.equal(after.length, 3);
    assert.deepEqual(Object.keys(await a.notes()).sort(), ['ride:r1', 'ride:r2', 'ride:r3'], 'noted for sync');
    await a.sync.now();
    await b.sync.now();
    const seen = groupSessions(await b.db.rides.list());
    assert.equal(seen.length, 1, 'one session on the other device');
    assert.deepEqual(seen[0].records.map((r) => [r.id, r.combo.index, r.combo.count]), [['r1', 0, 3], ['r2', 1, 3], ['r3', 2, 3]]);
    assert.equal((await b.db.streams.get('r1')).power[0], 100, 'the streams untouched');
    b.clock.now = T0 + 7_000_000;
    await b.db.rides.updateAll((all) => leavePlan(all, 'r2'));
    await b.sync.now();
    await a.sync.now();
    assert.deepEqual(groupSessions(await a.db.rides.list()).map((g) => (g.records ? g.records.map((r) => r.id) : g.id)),
      [['r1', 'r3'], 'r2'], 'Progress there: the session of 2, then r2 on its own');
    assert.equal((await a.db.rides.get('r2')).combo, null, 'taken out there, out here');
    assert.deepEqual([(await a.db.rides.get('r1')).combo.count, (await a.db.rides.get('r3')).combo.index], [2, 1]);
    assert.deepEqual(await a.notes(), {}, 'nothing left to send');
  } finally {
    stopAll(a, b);
  }
});

// ---- 4.0: the health trackers' logs (D59) ---------------------------------------------------------------------------

test('4.0 (D59): a glass of water, a meal and a goal go to the other device entry by entry, and so does an Undo', async () => {
  const server = fakeServer();
  const a = await device('a', server, { health: true });
  const b = await device('b', server, { health: true, at: T0 + 500 });
  try {
    const glass = await a.health.water.put({ at: T0, ml: 250, drink: 'water' });
    await a.health.food.put({ id: 'f1', at: T0 + 1, meal: 'lunch', name: 'Soup', amount: 300, unit: 'g', n: { kcal: 180 }, src: 'quick' });
    await a.save({ health: { water: { ...a.settings.health.water, goalMl: 2400 } } });
    await a.sync.now();
    await b.sync.now();
    assert.deepEqual(b.health.water.entries(), a.health.water.entries());
    assert.deepEqual(b.health.food.entries(), a.health.food.entries());
    assert.equal(b.settings.health.water.goalMl, 2400);
    assert.deepEqual(server.rows(USER.id).filter((r) => ['water', 'food'].includes(r.kind)).map((r) => `${r.kind}:${r.id}`).sort(),
      ['food:f1', `water:${glass.id}`], 'a row per entry');
    // both log at the same time, away from each other: both stay; b takes a's glass back
    b.clock.now = T0 + 60_000;
    await b.health.water.put({ id: 'w-b', at: T0 + 60_000, ml: 500, drink: 'tea' });
    await b.health.water.remove(glass.id);
    a.clock.now = T0 + 61_000;
    await a.health.water.put({ id: 'w-a', at: T0 + 61_000, ml: 330, drink: 'water' });
    await b.sync.now();
    await a.sync.now();
    await b.sync.now();
    for (const d of [a, b]) assert.deepEqual(d.health.water.entries().map((e) => e.id), ['w-b', 'w-a']);
    assert.equal(server.row(USER.id, 'water', glass.id).deleted, true);
    assert.deepEqual([await a.notes(), await b.notes()], [{}, {}], 'nothing left to send');
  } finally {
    stopAll(a, b);
  }
});

test('4.0 (D59): a phone updated from 3.15 fetches once what the others logged while it did not know the kinds', async () => {
  const server = fakeServer();
  const idb = fakeIndexedDB();
  const a = await device('a', server, { health: true });
  await a.sync.now();
  let b = await device('b', server, { idb, at: T0 + 500, log: true });   // 3.15: the weight log, none of the others
  try {
    await b.sync.now();
    await a.health.water.put({ id: 'w1', at: T0 + 1000, ml: 250, drink: 'water' });
    await a.save({ health: { fasting: { ...a.settings.health.fasting, plan: '16:8' } } });
    a.clock.now = T0 + 2000;
    await a.sync.now();
    b.clock.now = T0 + 3000;
    await b.sync.now();   // the rows go by: this version has no place for them, and its cursor is past them
    await a.db.rides.put(ride('r1', T0 + 10 * 60_000), streamsOf(3));
    a.clock.now = T0 + 11 * 60_000;
    await a.sync.now();
    b.clock.now = T0 + 12 * 60_000;
    await b.sync.now();
    assert.deepEqual([b.health.water.entries().length, await b.rideIds()], [0, ['r1']]);
    b.sync.stop();
    await b.db.sync.update(({ words, ...rest }) => rest);   // 3.15 keeps no list of what it knows
    const { health, ...before } = b.settings;   // nor a health section

    b = await device('b', server, { idb, at: T0 + 20 * 60_000, log: true, health: true, settings: before });
    server.calls.length = 0;
    await b.sync.now();
    assert.deepEqual(b.health.water.entries().map((e) => [e.id, e.ml]), [['w1', 250]]);
    assert.equal(b.settings.health.fasting.plan, '16:8');
    const asked = () => server.calls.filter((c) => c.method === 'GET' && /kind=in\.|id=like\./.test(decodeURIComponent(c.search)));
    assert.equal(asked().length, 3, 'the new kinds, the new settings sections (health; 4.10 tour)');
    assert.match(decodeURIComponent(asked()[0].search), /kind=in\.\("water","food",/);
    server.calls.length = 0;
    await b.sync.now();
    assert.equal(asked().length, 0, 'once');
    assert.ok((await b.record()).words.includes('water') && (await b.record()).words.includes('settings:health'));
    // what b logs after the update goes to a as usual
    await b.health.water.put({ id: 'w2', at: T0 + 21 * 60_000, ml: 400, drink: 'water' });
    await b.sync.now();
    await a.sync.now();
    assert.deepEqual(a.health.water.entries().map((e) => e.id), ['w1', 'w2']);
  } finally {
    stopAll(a, b);
  }
});

test('4.0 (D59): a new phone signing in gets the logs in its first pull, and asks for nothing twice', async () => {
  const server = fakeServer();
  const a = await device('a', server, { health: true });
  const entries = Array.from({ length: 130 }, (_, i) => ({ id: `w${String(i).padStart(3, '0')}`, at: T0 + i, ml: 200, drink: 'water' }));
  await a.health.water.update(() => entries);
  await a.sync.now();
  const b = await device('b', server, { health: true, at: T0 + 500 });
  try {
    server.calls.length = 0;
    await b.sync.now();
    assert.equal(b.health.water.entries().length, 130, 'more than a page');
    assert.equal(server.calls.some((c) => /kind=in\./.test(decodeURIComponent(c.search))), false);
    assert.deepEqual(await b.notes(), {}, 'nothing to send back');
  } finally {
    stopAll(a, b);
  }
});

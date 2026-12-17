// 4.17.1 "Solid underneath", the data part: sync heals itself (C1), an old backup leaves newer choices alone (C2) and
// the backup reminder for who only logs health (C14). Sync is run for real, as in tests/cloud-sync.test.mjs and
// tests/consent-4-14.test.mjs: each device has js/data/db.js on a fake IndexedDB, the stores of js/app.js, the consent
// and js/cloud/sync.js; between them a fake Supabase (the items table with its trigger, `/auth/v1/user`), which here
// refuses what Postgres refuses. Made-up values. Run: node --test tests/c-data-4-17-1.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeIndexedDB } from './fakes/fake-idb.mjs';
import { createDb } from '../js/data/db.js';
import * as SY from '../js/cloud/sync.js';
import { createConsent } from '../js/cloud/consent.js';
import { Emitter } from '../js/core/emitter.js';
import { mergeSettings, patchSettings } from '../js/core/settings.js';
import { withEntry } from '../js/core/weight.js';
import { createWeightStore, weightSource } from '../js/data/weight-store.js';
import { createHealthStores } from '../js/data/health-stores.js';

const { createLibraryStore } = await import('../js/app.js');

// The fake database answers each request in a later task, a timer of 0 ms: on Windows that is 15 ms, thousands of times.
const timer = globalThis.setTimeout;
globalThis.setTimeout = (fn, ms, ...args) => (ms ? timer(fn, ms, ...args) : setImmediate(fn, ...args));

const T0 = Date.UTC(2026, 11, 15, 9);
const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const SAM = Object.freeze({ id: 'u-sam', email: 'sam@example.com' });
const LEO = Object.freeze({ id: 'u-leo', email: 'leo@example.com' });
const ride = (id, at, extra = {}) => ({ id, startedAt: at, endedAt: at + MIN, name: `Ride ${id}`, notes: '', rpe: null,
  source: 'bike', device: { name: 'TEB6', protocol: 'ftms' }, summary: { movingSec: 60 }, laps: [], schema: 2, ...extra });
const streamsOf = () => ({ t: [0, 1], power: [100, 100], cadence: [80, 80], speed: [25, 25], hr: [null, null],
  distance: [0, 7], kcal: [0, 0.1], resistance: [8, 8] });

/** What a round says when something fails is not the test's output. */
const quietly = async (run) => {
  const { warn } = console;
  console.warn = () => {};
  try {
    return await run();
  } finally {
    console.warn = warn;
  }
};

// ---- a fake Supabase --------------------------------------------------------------------------------------------------

/** What jsonb refuses: U+0000 and half an emoji. */
const badJson = (row) => /\\u(?:0000|d[89a-f])/i.test(JSON.stringify(row.data ?? null));

function fakeServer() {
  const table = new Map();
  const meta = new Map();
  const calls = [];
  const state = { offline: false, refuse: badJson, status: 400 };
  let micros = Date.UTC(2026, 11, 15, 12) * 1000;
  const stamp = () => {
    micros += 1234;
    return `${new Date(Math.floor(micros / 1000)).toISOString().slice(0, -1)}${String(micros % 1000).padStart(3, '0')}+00:00`;
  };
  const fail = (status, code, message) => Object.assign(new Error(message), { code, status });
  const matches = (row, col, filter) => {
    const dot = filter.indexOf('.');
    const [op, arg] = [filter.slice(0, dot), filter.slice(dot + 1)];
    if (op === 'eq') return String(row[col]) === arg;
    if (op === 'neq') return String(row[col]) !== arg;
    if (op === 'gte') return SY.stampMicros(row[col]) >= SY.stampMicros(arg);
    if (op === 'in') return [...arg.matchAll(/"([^"]*)"/g)].some((m) => m[1] === String(row[col]));
    if (op === 'like') return String(row[col]).startsWith(arg.replace(/\*$/, ''));
    throw new Error(`no filter ${op}`);
  };
  async function request(userId, path, { method = 'POST', body, headers = {} } = {}) {
    if (state.offline) throw fail(0, 'offline', 'No connection');
    if (!userId) throw fail(401, 'signed-out', 'Not signed in');
    const url = new URL(path, 'https://project.example');
    const json = JSON.parse(JSON.stringify(body ?? null));
    const q = url.searchParams;
    calls.push({ method, path: url.pathname, rows: Array.isArray(json) ? json.map((r) => `${r.kind}:${r.id}`) : [] });
    if (url.pathname === '/auth/v1/user') {
      if (method === 'PUT') meta.set(userId, { ...(meta.get(userId) ?? {}), ...json.data });
      return { id: userId, user_metadata: { ...(meta.get(userId) ?? {}) } };
    }
    const mine = () => [...table.entries()].filter(([, r]) => r.user_id === userId);
    if (method === 'DELETE') {
      for (const [key] of mine()) table.delete(key);
      return null;
    }
    if (method === 'POST') {
      if (json.some(state.refuse)) throw fail(state.status, state.status === 429 ? 'rate' : 'rejected', 'refused');
      const ignore = /resolution=ignore-duplicates/.test(headers.Prefer);
      const out = [];
      for (const r of json) {
        const key = `${userId}|${r.kind}|${r.id}`;
        const old = table.get(key);
        if (old && (ignore || r.updated_at < old.updated_at
          || (r.updated_at === old.updated_at && r.device <= old.device))) continue;
        table.set(key, { ...r, changed_at: stamp() });
        out.push({ kind: r.kind, id: r.id });
      }
      return out;
    }
    let rows = mine().map(([, r]) => r);
    for (const [col, filter] of q) {
      if (!['select', 'order', 'limit'].includes(col)) rows = rows.filter((r) => matches(r, col, filter));
    }
    rows.sort((a, b) => SY.stampMicros(a.changed_at) - SY.stampMicros(b.changed_at));
    if (q.get('limit')) rows = rows.slice(0, Number(q.get('limit')));
    return JSON.parse(JSON.stringify(rows));
  }
  return { request, calls, state,
    row: (kind, id, user = SAM.id) => table.get(`${user}|${kind}|${id}`) ?? null,
    ids: (kind, user = SAM.id) => [...table.values()].filter((r) => r.user_id === user && r.kind === kind && !r.deleted)
      .map((r) => r.id).sort(),
    gone: (kind) => [...table.values()].filter((r) => r.kind === kind && r.deleted).map((r) => r.id).sort() };
}

/** One device wired as js/app.js build() does. `idb`: the same phone again; `failing`: kv keys whose reads fail. */
async function device(name, server, { user = SAM, at = T0, idb = fakeIndexedDB(), failing = new Set() } = {}) {
  const clock = { now: at };
  const now = () => clock.now;
  const db = createDb({ name: 'momentum-bike', indexedDB: idb, storage: null, track: true, now });
  const kv = { ...db.kv, get: async (key, fallback) => {
    if (failing.has(key)) throw new Error('Internal error');
    return db.kv.get(key, fallback);
  } };
  const events = new Emitter();
  const emit = (type, p) => events.emit(type, p);
  const library = createLibraryStore({ kv, emit, now });
  const weights = createWeightStore({ kv, emit, now });
  const health = createHealthStores({ kv, emit, now });
  await library.load();
  await weights.load();
  await health.load();
  let settings = mergeSettings({ onboarded: true });
  const save = async (patch) => {
    const prev = settings;
    settings = patchSettings(settings, patch);
    emit('settings', { settings, prev, patch });
    return settings;
  };
  let who = user;
  let ids = 0;
  const auth = { user: () => who, request: (path, opts) => server.request(who?.id ?? null, path, opts) };
  const consent = createConsent({ auth, kv: db.kv, now });
  await consent.load();
  const sync = SY.createSync({ db, auth, library, events, now, consent, settings: { get: () => settings, save },
    sources: [weightSource(weights), ...health.sources()], setTimer: () => 0, clearTimer: () => {},
    makeId: () => `${name}${at}-${++ids}` });
  await sync.start();
  const settled = async (job) => {   // one write after the other: the fake database does not queue them
    const out = await job;
    await sync.settled();
    return out;
  };
  return { idb, sync, consent, clock, library, weights, health, failing,
    signIn(u) { who = u; sync.signedIn(u); },
    ride: (id, t = clock.now) => settled(db.rides.put(ride(id, t), streamsOf())),
    rename: (id, text) => settled(db.rides.update(id, { name: text })),
    recalculate: (id) => settled(db.rides.rewrite(id, (r) => ({ ride: { ...r, summary: { movingSec: 61 } } }))),
    unride: (id) => settled(db.rides.delete(id)),
    nameOf: async (id) => (await db.rides.get(id))?.name ?? null,
    water: (id, ml = 250) => settled(health.water.put({ id, at: T0, ml })),
    unwater: (id) => settled(health.water.remove(id)),
    food: (id, text) => settled(health.food.put({ id, at: T0, n: { kcal: 300 }, name: text, meal: 'lunch' })),
    weigh: (id, kg) => settled(weights.update((rec) => withEntry(rec, { id, at: T0, kg }))),
    lib: (fn) => settled(library.update(fn)),
    rides: async () => (await db.rides.list()).map((r) => r.id).sort(),
    waters: () => health.water.entries().map((e) => e.id).sort(),
    record: () => db.sync.get(),
    notes: async () => ({ ...((await db.sync.get())?.dirty ?? {}) }),
    round: async () => {
      await sync.settled();
      await sync.now();
      return sync.status().error ?? sync.status().state;
    } };
}
const stop = (...devices) => { for (const d of devices) d.sync.stop(); };

// ---- C1: the switch off and on again ----------------------------------------------------------------------------------

test('C1 (data-2): sync off and on again on one device while the other is closed: the other sends what it has again', async () => {
  const server = fakeServer();
  const phone = await device('phone', server);
  const laptop = await device('laptop', server);
  try {
    await phone.consent.give();
    await phone.round();
    await laptop.round();
    for (const id of ['r1', 'r2']) await phone.ride(id);
    await phone.water('w1');
    await phone.round();   // the laptop has not seen these
    laptop.clock.now = T0 + DAY;
    await laptop.consent.withdraw();
    await laptop.round();
    assert.deepEqual(server.ids('ride'), [], 'the account is emptied');
    laptop.clock.now += MIN;
    await laptop.consent.give();
    await laptop.round();
    phone.clock.now = T0 + 2 * DAY;   // the phone never heard of it: it only sees "given"
    assert.equal(await phone.round(), 'idle');
    assert.deepEqual([server.ids('ride'), server.ids('streams'), server.ids('water')], [['r1', 'r2'], ['r1', 'r2'], ['w1']]);
    await laptop.round();
    assert.deepEqual(await laptop.rides(), ['r1', 'r2']);
    const before = (await phone.record()).device;
    const sent = server.calls.length;
    assert.equal(await phone.round(), 'idle');
    assert.equal((await phone.record()).device, before, 'once for each withdrawal');
    assert.equal(server.calls.slice(sent).some((c) => c.method === 'POST'), false, 'nothing is sent twice');
  } finally {
    stop(phone, laptop);
  }
});

test('C1 (data-2): … and what it deleted or changed and had not sent yet holds on both; a recalculation does not', async () => {
  const server = fakeServer();
  const phone = await device('phone', server);
  const laptop = await device('laptop', server);
  try {
    await phone.consent.give();
    for (const id of ['monday', 'tuesday', 'friday']) await phone.ride(id);
    await phone.water('w1');
    await phone.round();
    await laptop.round();
    assert.deepEqual(await laptop.rides(), ['friday', 'monday', 'tuesday'], 'both have all');
    laptop.clock.now = T0 + 10 * MIN;
    await laptop.consent.withdraw();
    await laptop.round();
    laptop.clock.now += MIN;
    await laptop.rename('friday', 'Laptop says');
    await laptop.consent.give();
    await laptop.round();
    phone.clock.now = T0 + 60 * MIN;
    await phone.unride('monday');
    await phone.unwater('w1');
    await phone.rename('tuesday', 'Hills');
    await phone.recalculate('friday');
    for (let i = 0; i < 2; i++) {
      phone.clock.now += MIN;
      assert.equal(await phone.round(), 'idle');
      assert.equal(await laptop.round(), 'idle');
    }
    for (const d of [phone, laptop]) {
      assert.deepEqual(await d.rides(), ['friday', 'tuesday'], 'a ride just deleted does not come back');
      assert.deepEqual(d.waters(), []);
      assert.equal(await d.nameOf('tuesday'), 'Hills');
      assert.equal(await d.nameOf('friday'), 'Laptop says', 'a recalculation never wins over a change made elsewhere');
    }
    assert.deepEqual([await phone.notes(), await laptop.notes()], [{}, {}]);
  } finally {
    stop(phone, laptop);
  }
});

test('C1: something deleted while sync is switched off stays deleted everywhere, whichever device joins first', async () => {
  for (const first of ['phone', 'laptop']) {
    const server = fakeServer();
    const phone = await device('phone', server);
    const laptop = await device('laptop', server);
    try {
      await phone.consent.give();
      for (const id of ['r1', 'r2']) await phone.ride(id);
      await phone.water('w1');
      await phone.round();
      await laptop.round();
      phone.clock.now = laptop.clock.now = T0 + DAY;
      await phone.consent.withdraw();
      await phone.round();
      await laptop.round();   // heard of it, too
      phone.clock.now += MIN;
      await phone.unride('r1');
      await phone.unwater('w1');
      phone.clock.now += MIN;
      await phone.consent.give();
      const order = first === 'phone' ? [phone, laptop] : [laptop, phone];
      if (first === 'laptop') {   // the account's word comes first from the phone; then the laptop is the faster one
        laptop.clock.now = phone.clock.now + MIN;
        await laptop.consent.give();
      }
      for (const d of [...order, ...order]) assert.equal(await d.round(), 'idle');
      for (const d of [phone, laptop]) assert.deepEqual([await d.rides(), d.waters()], [['r2'], []], `${first} first`);
      assert.deepEqual([server.ids('ride'), server.gone('water')], [['r2'], ['w1']]);
      const fresh = await device('fresh', server);
      await fresh.round();
      assert.deepEqual(await fresh.rides(), ['r2']);
      fresh.sync.stop();
    } finally {
      stop(phone, laptop);
    }
  }
});

test('C1: another account joins as before: every note weak, and Delete account forgets whose data it was', async () => {
  const server = fakeServer();
  const a = await device('a', server);
  try {
    await a.consent.give();
    await a.ride('r1');
    await a.round();
    a.clock.now = T0 + MIN;
    await a.consent.withdraw();
    await a.round();
    assert.equal((await a.record()).was, SAM.id);
    await a.rename('r1', 'Sam changed it');
    a.signIn(LEO);
    await a.consent.give(LEO.id);
    await a.round();
    const rec = await a.record();
    assert.deepEqual([rec.user, Object.hasOwn(rec, 'was')], [LEO.id, false]);
    assert.equal(server.row('ride', 'r1', LEO.id).updated_at, 0, 'weak: Leo\'s own copy would have won');
    await a.sync.forgetAccount();
    assert.deepEqual([(await a.record()).user, (await a.record()).was], [null, null]);
  } finally {
    a.sync.stop();
  }
});

// ---- C1: what could not be read -----------------------------------------------------------------------------------------

test('C1 (data-3): a log, the weight log or the library that cannot be read at a start is never sent as deleted', () => quietly(async () => {
  const server = fakeServer();
  const laptop = await device('laptop', server, { at: T0 + 5 });
  let phone = await device('phone', server);
  const again = (o = {}) => device('phone', server, { idb: phone.idb, at: phone.clock.now, ...o });
  try {
    await phone.consent.give();
    await phone.water('w1');
    await phone.weigh('k1', 80);
    await phone.lib((d) => { d.exercises = [{ id: 'cx-1', name: 'One' }]; });
    await phone.round();
    await laptop.round();
    phone.clock.now += MIN;
    server.state.offline = true;   // on the bus: changes that cannot go yet
    await phone.water('w1', 330);
    await phone.water('w2', 500);
    await phone.weigh('k2', 81);
    await phone.lib((d) => { d.exercises = [...d.exercises, { id: 'cx-2', name: 'Two' }]; });
    phone.sync.stop();
    server.state.offline = false;
    await laptop.water('w3', 100);   // and one from elsewhere, and a deletion
    await laptop.round();

    const keys = ['log.water', 'weights', 'library'];
    phone = await again({ failing: new Set(keys) });
    assert.deepEqual([phone.health.water.loaded(), phone.weights.loaded(), phone.library.loaded()], [false, false, false]);
    assert.equal(await phone.round(), 'idle', 'the rest syncs');
    for (const kind of ['water', 'weight', 'lib.exercises']) assert.deepEqual(server.gone(kind), [], `${kind}: nothing sent as deleted`);
    assert.deepEqual(Object.keys(await phone.notes()).sort(), ['lib.exercises:cx-2', 'water:w1', 'water:w2', 'weight:k2'].sort(),
      'the changes wait');
    assert.deepEqual(Object.keys((await phone.record()).held), ['water:w3'], 'what came meanwhile waits too');
    phone.sync.stop();

    phone = await again();   // the next good start
    assert.equal(await phone.round(), 'idle');
    assert.deepEqual([server.ids('water'), server.ids('weight'), server.ids('lib.exercises')],
      [['w1', 'w2', 'w3'], ['k1', 'k2'], ['cx-1', 'cx-2']]);
    assert.equal(server.row('water', 'w1').data.ml, 330);
    assert.deepEqual(phone.waters(), ['w1', 'w2', 'w3']);
    assert.deepEqual([await phone.notes(), (await phone.record()).held], [{}, {}]);
    await laptop.round();
    assert.deepEqual(laptop.waters(), ['w1', 'w2', 'w3']);
  } finally {
    stop(phone, laptop);
  }
}));

test('C1 (data-3): a read that works again in the same session: another device\'s rows land, deletions too', () => quietly(async () => {
  const server = fakeServer();
  const laptop = await device('laptop', server, { at: T0 + 5 });
  let phone = await device('phone', server);
  try {
    await phone.consent.give();
    await phone.water('w1');
    await phone.water('w2');
    await phone.round();
    await laptop.round();
    phone.sync.stop();
    laptop.clock.now += MIN;
    await laptop.unwater('w1');
    await laptop.water('w3');
    await laptop.round();
    const failing = new Set(['log.water']);
    phone = await device('phone', server, { idb: phone.idb, at: T0 + MIN, failing });
    failing.clear();
    assert.equal(await phone.round(), 'idle');
    assert.deepEqual(phone.waters(), ['w2', 'w3']);
    assert.deepEqual(server.ids('water'), ['w2', 'w3']);
    assert.equal(phone.sync.status().held, 0);
  } finally {
    stop(phone, laptop);
  }
}));

// ---- C1: what the server refuses ------------------------------------------------------------------------------------------

test('C1 (data-4): text goes without U+0000 and half an emoji; a whole one stays, and nothing is copied for nothing', () => {
  const ok = { name: 'Pizza 🍕', n: { kcal: 1 }, tags: ['a', null, true] };
  assert.equal(SY.sendable(ok), ok, 'the same object');
  assert.deepEqual(SY.sendable({ name: 'Pizza \ud83c', 'k\u0000': ['x\u0000y', { a: '\udf55!', b: '🍕' }] }),
    { name: 'Pizza ', k: ['xy', { a: '!', b: '🍕' }] });
  assert.deepEqual(SY.sendable({ name: 'a \\u0000 typed by hand' }), { name: 'a \\u0000 typed by hand' });
  for (const v of [null, 3, 'x', undefined]) assert.equal(SY.sendable(v), v);
});

test('C1 (data-4): a name cut in the middle of an emoji syncs, once', async () => {
  const server = fakeServer();
  const a = await device('a', server);
  const b = await device('b', server, { at: T0 + 5 });
  try {
    await a.consent.give();
    await a.round();
    await a.food('f1', `${'x'.repeat(79)}🍕`);   // longer than the 80 a name keeps
    assert.equal(/\p{Surrogate}$/u.test(a.health.food.entries()[0].name), true, 'the fault: half an emoji is stored');
    await a.ride('r1');
    assert.equal(await a.round(), 'idle');
    assert.equal(server.row('food', 'f1').data.name, 'x'.repeat(79));
    const sent = server.calls.length;
    await a.round();
    assert.deepEqual(server.calls.slice(sent).filter((c) => c.method === 'POST'), [], 'it does not go again and again');
    await b.round();
    assert.deepEqual([b.health.food.entries().length, await b.rides()], [1, ['r1']]);
  } finally {
    stop(a, b);
  }
});

test('C1 (data-4): one refused row waits and is counted; the others go, the pull goes on, and it is not tried at every round', () => quietly(async () => {
  const server = fakeServer();
  const a = await device('a', server);
  const b = await device('b', server, { at: T0 + 5 });
  try {
    await a.consent.give();
    await a.round();
    await b.ride('from-b');
    await b.round();
    for (const status of [400, 422]) {
      server.state.status = status;
      server.state.refuse = (r) => r.id === 'bad' && r.data?.ml === 300;
      a.clock.now += MIN;
      await a.water('bad', 300);
      await a.water(`ok${status}`);
      await a.ride(`r${status}`);
      assert.equal(await a.round(), 'idle');
      assert.ok(server.ids('water').includes(`ok${status}`) && server.ids('ride').includes(`r${status}`));
      assert.ok((await a.rides()).includes('from-b'), 'the pull went on');
      assert.deepEqual(Object.keys(await a.notes()), ['water:bad'], 'its note stays');
      assert.deepEqual([a.sync.status().refused, a.sync.status().held], [1, 0]);
    }
    const posts = (from) => server.calls.slice(from).filter((c) => c.method === 'POST').map((c) => c.rows.join());
    let from = server.calls.length;
    for (let i = 0; i < 3; i++) {
      a.clock.now += 10 * MIN;
      await a.round();
    }
    assert.deepEqual(posts(from), [], 'not at every round');
    assert.equal(a.sync.status().refused, 1);

    from = server.calls.length;
    a.clock.now += DAY;
    await a.water('ok3');
    await a.round();
    assert.deepEqual(posts(from), ['water:ok3', 'water:bad'], 'a day later once more, on its own');

    const again = await device('a', server, { idb: a.idb, at: a.clock.now });
    assert.equal(again.sync.status().refused, 1, 'known at the next start');
    again.sync.stop();
    a.clock.now += MIN;
    await a.water('bad', 250);   // changed: at once
    await a.round();
    assert.equal(server.row('water', 'bad').data.ml, 250);
    assert.deepEqual([await a.notes(), a.sync.status().refused, (await a.record()).refused], [{}, 0, {}]);
  } finally {
    stop(a, b);
  }
}));

test('C1 (data-4): a server that refuses everything is asked 20 times, not once for every row; the pull goes on', () => quietly(async () => {
  const server = fakeServer();
  const a = await device('a', server);
  const b = await device('b', server, { at: T0 + 5 });
  try {
    await b.consent.give();
    await b.ride('from-b');
    await b.round();
    for (let i = 0; i < 60; i++) await a.water(`w${i}`);
    server.state.refuse = () => true;
    const from = server.calls.length;
    assert.equal(await a.round(), 'rejected', 'an error, tried again soon as before');
    assert.equal(server.calls.slice(from).filter((c) => c.method === 'POST').length, 21);
    assert.deepEqual(await a.rides(), ['from-b']);
    assert.equal(Object.keys(await a.notes()).length >= 60, true, 'every note stays');
  } finally {
    stop(a, b);
  }
}));

test('C1 (data-4): 401, 403, 429, 500 and no network end the round as before: nothing goes row by row', () => quietly(async () => {
  for (const status of [401, 403, 429, 500, 0]) {
    const server = fakeServer();
    const a = await device('a', server);
    try {
      await a.consent.give();
      await a.round();
      for (const id of ['w1', 'w2', 'w3']) await a.water(id);
      Object.assign(server.state, { refuse: () => true, status });
      const from = server.calls.length;
      await a.round();
      assert.equal(a.sync.status().state, 'error', String(status));
      assert.equal(server.calls.slice(from).filter((c) => c.method === 'POST').length, 1);
      assert.deepEqual([Object.keys(await a.notes()).length, a.sync.status().refused], [3, 0]);
    } finally {
      a.sync.stop();
    }
  }
}));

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

test('C1: … also when it signs out and in again first: the tick there does not wipe out the withdrawal it never heard of', async () => {
  const server = fakeServer();
  const phone = await device('phone', server);
  const laptop = await device('laptop', server);
  try {
    await phone.consent.give();
    await phone.round();
    await laptop.round();
    await phone.ride('r1');
    await phone.water('w1');
    await phone.round();
    laptop.clock.now = T0 + DAY;
    await laptop.consent.withdraw();
    await laptop.round();
    laptop.clock.now += MIN;
    await laptop.consent.give();
    await laptop.round();
    phone.clock.now = T0 + 2 * DAY;
    phone.signIn(null);
    phone.signIn(SAM);
    await phone.consent.give(SAM.id);   // js/ui/account.js finish()
    assert.equal(await phone.round(), 'idle');
    assert.deepEqual([server.ids('ride'), server.ids('streams'), server.ids('water')], [['r1'], ['r1'], ['w1']]);
    await laptop.round();
    assert.deepEqual([await laptop.rides(), laptop.waters()], [['r1'], ['w1']]);
    const rec = phone.consent.record();
    assert.ok(rec.withdrawn && rec.given > rec.withdrawn, 'given, and the withdrawal stays known');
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

// ---- C2: an old backup and newer choices ------------------------------------------------------------------------------

const V = await import('../js/ui/views/settings.js');
const H = await import('../js/ui/views/history.js');
const HC = await import('../js/ui/home-cards.js');
const { t, STRINGS } = await import('../js/ui/strings.js');
const { persistOnEntry } = await import('../js/app.js');
const { readFileSync } = await import('node:fs');
const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

/** Somebody's choices of today. */
const today = () => mergeSettings({ onboarded: true, units: 'metric', profile: { birthDate: '1980-02-01', lifestyle: 'feet', weightKg: 70 },
  health: { tiles: { order: ['water'], off: ['coach'] }, water: { goalMl: 3100 }, food: { goalOff: true }, fasting: { plan: '12:12' },
    ai: { off: ['weight', 'food'] } } });

test('C2 (data-7): a backup from before 4.0 leaves the health settings, the date of birth and the everyday activity', () => {
  const now = today();
  const old = { version: 2, units: 'imperial', profile: { weightKg: 76, birthYear: 1990 }, display: { theme: 'light' } };
  const next = V.restoredSettings(now, old);
  assert.deepEqual(next.health, now.health);
  assert.deepEqual([next.profile.birthDate, next.profile.birthYear, next.profile.lifestyle], ['1980-02-01', 1980, 'feet']);
  assert.deepEqual([next.units, next.profile.weightKg, next.display.theme], ['imperial', 76, 'light'], 'what the file says comes');
  assert.deepEqual(mergeSettings(next), next, 'a value the app would store as it is');
  // what a file does know wins, also its own "none"
  const file = { ...old, profile: { ...old.profile, birthDate: null, lifestyle: 'sit' }, health: { water: { goalMl: 2000 }, food: { fatPct: 25 } } };
  const own = V.restoredSettings(now, file);
  assert.deepEqual([own.profile.birthDate, own.profile.birthYear, own.profile.lifestyle], [null, 1990, 'sit']);
  assert.equal(own.health.water.goalMl, 2000);
  assert.deepEqual(own.health.fasting, now.health.fasting, 'a section it does not have stays');
  assert.deepEqual([own.health.food.fatPct, own.health.food.goalOff], [25, true], '"no calorie goal" came in 4.9: a file from 4.1 does not undo it');
});

test('C2 (security-1): a restore never shares more, and never sends the AI more, than this phone does now', () => {
  const now = today();
  const file = mergeSettings({ health: { social: { session: 'all', achievement: 'friends', goal: 'all' }, ai: { off: ['water'] } } });
  assert.equal(file.health.social.session, 'all');
  const next = V.restoredSettings(now, file);
  assert.deepEqual(next.health.social, { session: 'me', achievement: 'me', goal: 'me', cheers: true });
  assert.deepEqual(mergeSettings(next).health.ai.off, ['weight', 'food', 'water']);
  const fresh = V.restoredSettings(mergeSettings({}), patchSettings(now, { health: { social: { session: 'all' } } }));
  assert.deepEqual(fresh.health.ai.off, ['weight', 'food'], 'a new phone takes the file\'s');
  assert.deepEqual(fresh.health.social, mergeSettings({}).health.social, 'and shares nothing by itself (D76)');
});

/** The stores of a phone with these entries. */
const phone = (logs = {}, { weights = 0, unread = [] } = {}) => ({
  health: Object.fromEntries(['water', 'food', 'myfoods', 'fasts', 'supplements', 'doses', 'people', 'heights', 'measures', 'labs']
    .map((name) => [name, { entries: () => logs[name] ?? [], loaded: () => !unread.includes(name) }])),
  weights: { get: () => ({ entries: Array.from({ length: weights }, (_, i) => ({ id: `k${i}`, at: T0 })) }), loaded: () => !unread.includes('weights') },
});
const entries = (n, from = T0, step = DAY) => Array.from({ length: n }, (_, i) => ({ id: `e${i}`, at: from + i * step }));

test('C2 (gaps-1): Merge keeps the settings of somebody who only logs health; a phone just set up takes the file\'s', async () => {
  const demo = { id: 'd', source: 'demo' };
  const comes = (ctx, rides = []) => V.settingsComeBack({ ...ctx, db: { rides: { list: async () => rides } } }, 'merge');
  assert.equal(await comes(phone()), true, 'a new phone');
  assert.equal(await comes(phone({ heights: entries(1), supplements: entries(3), labs: entries(2) }, { weights: 1 })), true,
    'the setup writes these by itself');
  for (const name of ['water', 'food', 'myfoods', 'fasts', 'doses', 'people', 'measures']) {
    assert.equal(await comes(phone({ [name]: entries(1) })), false, name);
  }
  assert.equal(await comes(phone({}, { weights: 2 })), false, 'a second weigh-in');
  assert.equal(await comes(phone({ heights: entries(2) })), false);
  for (const name of ['water', 'weights']) assert.equal(await comes(phone({}, { unread: [name] })), false, `${name} not readable: nothing is swapped`);
  assert.equal(await comes(phone(), [ride('r1', T0)]), false, 'as before');
  assert.equal(await comes(phone(), [demo].map((r) => ({ ...ride(r.id, T0), source: 'sim', demo: true }))), true);
  assert.equal(await V.settingsComeBack(phone({ water: entries(1) }), 'replace'), true, 'Replace says what it does');
  await quietly(async () => assert.equal(await V.settingsComeBack({ ...phone(), db: { rides: { list: async () => { throw new Error('no'); } } } }, 'merge'), false));
  for (const file of ['js/ui/views/settings.js', 'js/ui/views/history.js']) {
    const src = read(file);
    const asked = src.indexOf('const withSettings = await settingsComeBack(ctx, mode);');
    assert.ok(asked > 0 && asked < src.indexOf('await ctx.db.importBackup('), `${file}: the one rule, before the import`);
  }
});

// ---- C14: the backup reminder for who only logs health ----------------------------------------------------------------

const NOW = T0 + 40 * DAY;
const due = (ctx, o = {}) => HC.backupReminder({ lastBackupAt: ctx.settings?.data?.lastBackupAt ?? null, now: NOW, ...HC.healthForBackup(ctx, NOW), ...o });

test('C14: seven days with a health entry are due like three rides; a day counts once, what Health Connect brought not', () => {
  assert.deepEqual(due(phone({ water: entries(7) })), { kind: 'never', rides: 0, days: null, health: true });
  assert.equal(due(phone({ water: entries(6) })), null);
  assert.equal(due(phone({ water: entries(60, T0, 60_000), food: entries(50, T0, 60_000) })), null, 'many entries on one day');
  assert.notEqual(due(phone({ water: entries(4), food: entries(3, T0 + 4 * DAY) })), null, 'over all logs');
  assert.notEqual(due(phone({}, {})), undefined);
  assert.equal(due(phone({ heights: entries(9).map((e) => ({ ...e, id: `hc-${e.id}` })) })), null);
  assert.equal(due(phone({ supplements: entries(9), people: entries(9), myfoods: entries(9) })), null, 'lists, no diary');
  assert.deepEqual(HC.backupCopy(due(phone({ water: entries(7) }))),
    { title: 'Back up your health logs', body: STRINGS['backup.nudge.body'] });
  const rides = [1, 2, 3].map((i) => ride(`r${i}`, T0 + i));
  assert.deepEqual(due(phone({ water: entries(7) }), { rides }), { kind: 'never', rides: 3, days: null }, 'rides speak as before');
});

test('C14: after a backup: 30 days old and an entry since; as calm as for rides ("Later", an activity running)', () => {
  const at = (days, logs) => ({ ...phone(logs), settings: { data: { lastBackupAt: NOW - days * DAY } } });
  const ctx = at(34, { water: entries(3, NOW - 3 * DAY) });
  assert.deepEqual(due(ctx), { kind: 'old', rides: 0, days: 34, health: true });
  assert.equal(HC.backupCopy(due(ctx)).body, "Your last backup was 34 days ago, and you've logged more since.");
  assert.equal(due(at(34, { water: entries(5, T0 - 9 * DAY) })), null, 'nothing new since');
  assert.equal(due(at(29, { water: entries(3, NOW - 3 * DAY) })), null);
  assert.equal(due(ctx, { laterAt: NOW - 6 * DAY }), null);
  assert.notEqual(due(ctx, { laterAt: NOW - 7 * DAY }), null);
  assert.equal(due(ctx, { rideActive: true }), null);
});

test('C14: quiet while sync works for this person, for rides too; not signed in, no consent, refused or a week without: as ever', () => {
  const rides = [1, 2, 3].map((i) => ride(`r${i}`, T0 + i));
  const said = (status) => due({ ...phone({ water: entries(9) }), cloud: { sync: { status: () => status } } }, { rides }) !== null;
  const fine = { user: SAM, consent: 'given', state: 'idle', error: null, lastAt: NOW - DAY, refused: 0 };
  assert.equal(said(fine), false);
  assert.equal(said({ ...fine, state: 'offline' }), false, 'a day without a connection');
  assert.equal(said({ ...fine, state: 'off', lastAt: null }), false, 'the app only just starts');
  assert.equal(said({ ...fine, user: null, state: 'off' }), true);
  assert.equal(said({ ...fine, consent: 'withdrawn', state: 'paused' }), true);
  assert.equal(said({ ...fine, state: 'error', lastAt: NOW - 7 * DAY }), true);
  assert.equal(said({ ...fine, state: 'offline', lastAt: null }), true);
  assert.equal(said({ ...fine, state: 'error', error: 'other-account' }), true);
  assert.equal(said({ ...fine, refused: 1 }), true);
  assert.equal(due(phone({ water: entries(9) }), { rides }) !== null, true, 'a copy without a cloud');
  const src = read('js/ui/views/settings.js');
  assert.equal(src.match(/healthForBackup\(ctx\)/g).length, 2, 'the banner and the hub\'s line ask the same');
  assert.match(read('js/ui/hub-cards.js'), /\.\.\.healthForBackup\(ctx\)/);
});

test('C14: a health entry asks for storage protection: one added here, the first one where the browser may ask', () => {
  const log = (n) => ({ entries: entries(n) });
  assert.equal(persistOnEntry(log(1), { prev: log(0) }, false), true);
  assert.equal(persistOnEntry(log(2), { prev: log(1) }, false), false);
  assert.equal(persistOnEntry(log(400), { prev: log(399) }, true), true, 'who has logged for a year is asked, too (Chromium decides silently)');
  assert.equal(persistOnEntry(log(1), { prev: log(2) }, true), false, 'a deletion');
  for (const p of [{ loaded: true }, { synced: true }]) assert.equal(persistOnEntry(log(1), { prev: log(0), ...p }, true), false);
});

test('C14: the restore sheet names what the file holds', () => {
  const file = (rides, health, weights) => ({ rides: Array(rides).fill({}), health, weights });
  assert.equal(t('restore.title'), 'Restore this backup?');
  assert.equal(V.backupHolds(file(12, { water: { entries: entries(1100) }, food: { entries: entries(20) } }, { entries: entries(1) })),
    '12 activities · 1121 health entries');
  assert.equal(V.backupHolds(file(0, { water: { entries: entries(1) } }, null)), '1 health entry');
  assert.equal(V.backupHolds(file(1, null, null)), '1 activity');
  assert.equal(V.backupHolds(file(0, null, null)), '0 activities');
  for (const file_ of ['js/ui/views/settings.js', 'js/ui/views/history.js']) assert.match(read(file_), /backupHolds\((checked|backup)\)\)/);
  assert.equal(H.settingsComeBack, undefined);
});

test('a backup the Android app could not save is no backup: Replace stops before anything is deleted; Chrome never tells', async () => {
  const did = [];
  const ctx = { db: { exportBackup: async () => ({ app: 'momentum', schema: 2, exportedAt: NOW, rides: [], streams: {} }) },
    saveSettings: async () => did.push('date'), ui: { toast: () => did.push('toast') } };
  await assert.rejects(V.backupAllRides(ctx, { now: NOW, save: () => Promise.reject(new Error('disk full')) }), /disk full/);
  assert.deepEqual(did, [], 'no date, no "saved"');
  await V.backupAllRides(ctx, { now: NOW, save: () => null });
  assert.deepEqual(did, ['date', 'toast']);
  assert.match(read('js/ui/views/settings.js'), /return a\.saving \?\? null;/);
  assert.match(read('js/native/platform.js'), /a\.saving = saveLink\(bridge, a, blobs\);/);
});

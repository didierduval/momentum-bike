// The weight log and Health Connect (3.12, ARCHITECTURE §11.7): js/native/health-weights.js, with fakes for the app's
// health bridge, the weight store and the events.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HC_PREFIX, SEEN_KEY, WRITE_MAX, linkWeights, weighInsFromHealth, weighInsToWrite } from '../js/native/health-weights.js';
import { createWeightStore } from '../js/data/weight-store.js';
import { Emitter } from '../js/core/emitter.js';

const T0 = Date.UTC(2026, 11, 10, 7);
const DAY = 86_400_000;
const e = (id, at, kg) => ({ id, at, kg, waistCm: null });

test('weighInsToWrite: new and changed weigh-ins with a weight, none from Health Connect, the newest WRITE_MAX', () => {
  const prev = { entries: [e('a', T0, 80), e('b', T0 + DAY, 79.5)] };
  const next = { entries: [e('a', T0, 80), e('b', T0 + DAY, 79.4), e('c', T0 + 2 * DAY, 79), e(`${HC_PREFIX}x`, T0, 81),
    { id: 'w', at: T0, kg: null, waistCm: 90 }] };
  assert.deepEqual(weighInsToWrite(next, prev).map((x) => x.id), ['b', 'c']);
  const many = { entries: Array.from({ length: WRITE_MAX + 5 }, (_, i) => e(`m${i}`, T0 + i, 80)) };
  const out = weighInsToWrite(many, null);
  assert.equal(out.length, WRITE_MAX);
  assert.equal(out.at(-1).id, `m${WRITE_MAX + 4}`, 'the newest');
});

test('weighInsFromHealth: other apps\' weigh-ins, once each, cleaned', () => {
  const rows = [
    { time: T0, value: 80.2, id: 'r1', source: 'scale', mine: false },
    { time: T0, value: 80, id: 'r2', source: 'momentum', mine: true },
    { time: T0, value: 900, id: 'r3', source: 'scale', mine: false },
    { time: T0, value: 79.8, id: 'r4', source: 'scale', mine: false },
    { time: T0, value: 79.9, id: 'r5', source: 'scale', mine: false },
  ];
  const log = { entries: [e(`${HC_PREFIX}r4`, T0, 79.8)] };
  const out = weighInsFromHealth(rows, log, new Set([`${HC_PREFIX}r5`]));
  assert.deepEqual(out, [e(`${HC_PREFIX}r1`, T0, 80.2)], 'not mine, a real weight, not in the log, not taken before');
});

test('linkWeights: writes follow the log (not its load), pull takes Health Connect\'s in once, none echo back', async () => {
  const mem = new Map();
  const kv = { get: async (k, f) => (mem.has(k) ? structuredClone(mem.get(k)) : f), set: async (k, v) => { mem.set(k, v); } };
  const events = new Emitter();
  const weights = createWeightStore({ kv, emit: (type, p) => events.emit(type, p), now: () => T0 });
  const written = [];
  const store = new Map();
  const health = {
    status: { on: true },
    read: async () => [{ time: T0 - DAY, value: 81, id: 'scale1', source: 'scale', mine: false }],
    write: async (type, value, opts) => { written.push([type, value, opts.id]); },
  };
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  mem.set('weights', { v: 1, entries: [e('old', T0 - 3 * DAY, 82)] });
  const link = linkWeights({ health, weights, onWeights: (fn) => events.on('weights', fn), storage, now: () => T0 });
  await weights.load();
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(written, [], 'the load writes nothing');

  await weights.update((rec) => ({ ...rec, entries: [...rec.entries, e('w1', T0, 80.5)] }));
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(written, [['weight', 80.5, 'w1']]);

  assert.equal(await link.pull(), 1);
  assert.deepEqual(weights.get().entries.map((x) => x.id), ['old', `${HC_PREFIX}scale1`, 'w1']);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(written.length, 1, 'a weigh-in from Health Connect is not written back');
  assert.deepEqual(JSON.parse(store.get(SEEN_KEY)), [`${HC_PREFIX}scale1`]);

  await weights.update((rec) => ({ ...rec, entries: rec.entries.filter((x) => x.id !== `${HC_PREFIX}scale1`) }));
  assert.equal(await link.pull(), 0, 'deleted here, it stays deleted');

  health.status = { on: false };
  await weights.update((rec) => ({ ...rec, entries: [...rec.entries, e('w2', T0 + 1, 80.4)] }));
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(written.length, 1, 'off: nothing goes');
  assert.equal(await link.pull(), 0);
});

test('wiring: the phone extras link the log, pull at start and back in front; the store marks its load', () => {
  const src = readFileSync(new URL('../js/ui/phone-extras.js', import.meta.url), 'utf8');
  assert.match(src, /linkWeights\(\{ health, weights: ctx\.weights,\s+onWeights: \(fn\) => ctx\.events\.on\('weights', fn\) \}\)/);
  assert.match(src, /health\.check\(\)\.then\(\(\) => weighIns\?\.pull\(\)\)/);
  assert.match(src, /visibilitychange/);
  const store = readFileSync(new URL('../js/data/weight-store.js', import.meta.url), 'utf8');
  assert.match(store, /emit\('weights', \{ weights: next, prev, loaded: true \}\)/);
  assert.match(readFileSync(new URL('../sw.js', import.meta.url), 'utf8'), /'\.\/js\/native\/health-weights\.js'/);
});

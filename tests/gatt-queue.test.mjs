// Unit tests for js/ble/gatt-queue.js (run: npm test)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GattQueue, GattTimeoutError, GattQueueClearedError } from '../js/ble/gatt-queue.js';

const delay = (ms) => new Promise((r) => setTimeout(r, ms));

test('operations never overlap and keep order', async () => {
  const q = new GattQueue();
  let running = 0;
  let maxRunning = 0;
  const order = [];
  const op = (id, ms) => () => {
    running++;
    maxRunning = Math.max(maxRunning, running);
    return delay(ms).then(() => { running--; order.push(id); return id; });
  };
  const results = await Promise.all([q.run(op(1, 15)), q.run(op(2, 1)), q.run(op(3, 5))]);
  assert.deepEqual(results, [1, 2, 3]);
  assert.deepEqual(order, [1, 2, 3]);
  assert.equal(maxRunning, 1);
  assert.equal(q.size, 0);
});

test('a hung operation times out and the queue continues', async () => {
  const q = new GattQueue({ timeoutMs: 20 });
  const hung = q.run(() => new Promise(() => {}), { label: 'read x' });
  const next = q.run(async () => 'ok');
  await assert.rejects(hung, (e) => e instanceof GattTimeoutError && /read x/.test(e.message));
  assert.equal(await next, 'ok');
});

test('a failing operation does not poison the queue', async () => {
  const q = new GattQueue();
  const bad = q.run(async () => { throw new Error('nope'); });
  const good = q.run(async () => 42);
  await assert.rejects(bad, /nope/);
  assert.equal(await good, 42);
});

test('transient busy errors are retried once', async () => {
  const q = new GattQueue({ retryDelayMs: 1 });
  let calls = 0;
  const v = await q.run(async () => {
    calls++;
    if (calls === 1) throw new Error('GATT operation already in progress.');
    return 'done';
  });
  assert.equal(v, 'done');
  assert.equal(calls, 2);

  let calls2 = 0;
  await assert.rejects(q.run(async () => { calls2++; throw new Error('busy'); }, { retries: 1 }), /busy/);
  assert.equal(calls2, 2);
});

test('clear() cancels queued-but-not-started operations', async () => {
  const q = new GattQueue();
  const first = q.run(() => delay(15).then(() => 'first'));
  await delay(2); // let `first` start running
  const second = q.run(async () => 'second');
  q.clear();
  assert.equal(await first, 'first'); // already running → completes
  await assert.rejects(second, (e) => e instanceof GattQueueClearedError);
  assert.equal(await q.run(async () => 'after'), 'after');
});

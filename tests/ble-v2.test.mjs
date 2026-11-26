// Contract v2 tests for the BLE layer (CONTRACT_CHANGES §2, ARCHITECTURE §10 D9): lastErrorCode per
// Blink message, the 20 s connect budget with 3 silent retries, the 'retry' countdown
// (reconnectAttempt, nextRetryAt), setRetryForever() past 5 minutes, reconnect() without the chooser,
// Reading.first after every (re)connect, lastDataAt, heart-rate plausibility and 0x180D precedence,
// the learned heartRate capability, and the BikeHub proxies. All on fake timers. Run: npm test.

import { test as nodeTest } from 'node:test';
import assert from 'node:assert/strict';
import { FakeBluetooth, FakeClock, U, MSG, teb6Spec, hrmSpec, cpsSpec } from './fakes/fake-bluetooth.mjs';
import { BikeConnection } from '../js/ble/bike.js';
import { HeartRateMonitor } from '../js/ble/hrm.js';
import { BikeHub } from '../js/ble/hub.js';
import { BLE_TIMING, ERROR_CODES } from '../js/ble/base.js';
import { SimulatedBike } from '../js/ble/sim.js';

const TEB1_68RPM = '64 02 da 06 88 00 66 01 55 00 00 00 00';
const MIN = 60_000;
// The contract's text rule for 'bt-off' (CONTRACT_CHANGES §2.1). Chrome uses this text for requestDevice() without
// an adapter; Chrome on Android never returns it from gatt.connect(), where Bluetooth switched off fails like any
// other connect ("Connection attempt failed.", 'gatt': see tests/review-ble.test.mjs, ble-5).
const ADAPTER_OFF = Object.freeze({ name: 'NetworkError', message: 'Bluetooth adapter not available.' });
const CONNECT_FAILED = Object.freeze({ name: 'NetworkError', message: MSG.connectFailed });
const SCAN_DENIED = 'User denied the browser permission to scan for Bluetooth devices.';

/** Fake timers make every test take milliseconds; a missing timeout fails instead of stalling. */
const test = (name, fn) => nodeTest(name, { timeout: 30_000 }, fn);

function timers(clock) {
  return { now: clock.now, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout };
}

function record(src) {
  const ev = { states: [], readings: [], errors: [], retries: [], infos: [] };
  src.on('state', (s) => ev.states.push(s));
  src.on('data', (r) => ev.readings.push(r));
  src.on('error', (e) => ev.errors.push(e));
  src.on('retry', (r) => ev.retries.push(r));
  src.on('info', (i) => ev.infos.push(i));
  return ev;
}

function rig({ spec = teb6Spec(), fake = {}, make = (o) => new BikeConnection(o), opts = {} } = {}) {
  const clock = new FakeClock();
  const bt = new FakeBluetooth({ clock, ...fake });
  const p = bt.addPeripheral(spec);
  const dev = make({ bluetooth: bt, ...timers(clock), ...opts });
  return { clock, bt, p, dev, ...record(dev) };
}

async function connect(r) {
  const done = r.bt.gesture(() => r.dev.connect());
  await r.clock.tick(0);
  assert.equal(await done, true, `connect failed: ${r.dev.lastError}`);
  assert.equal(r.dev.state, 'connected');
}

/** Connect, then let the console fall asleep: every connect attempt fails at once from now on. */
async function asleep(r) {
  await connect(r);
  r.p.connectFailMs = 0;
  const t0 = r.clock.now();
  r.p.sleep();
  await r.clock.tick(0);
  assert.equal(r.dev.state, 'reconnecting');
  return t0;
}

function assertNoLeaks(r) {
  assert.equal(r.clock.pending, 0, 'timers left behind');
  assert.equal(r.p.device.listenerCount('gattserverdisconnected'), 0, 'device listener left');
  const listeners = r.p.pageCharacteristics.reduce((n, c) => n + c.listenerCount('characteristicvaluechanged'), 0);
  assert.equal(listeners, 0, 'characteristic listeners left');
  assert.equal(r.p.pendingOp, null, 'GATT operation left pending');
  assert.equal(r.p.connected, false, 'link left open');
}

const since = (t0, times) => times.map((t) => t - t0);

/** A BikeConnection whose chooser rejects with a DOMException (name, message). */
async function chooserFailure(name, message, opts = {}) {
  const clock = new FakeClock();
  const bluetooth = { requestDevice: () => Promise.reject(new DOMException(message, name)) };
  const dev = new BikeConnection({ bluetooth, ...timers(clock), ...opts });
  const ev = record(dev);
  assert.equal(await dev.connect(), false);
  return { dev, ev };
}

// ---------------------------------------------------------------- lastErrorCode

test('lastErrorCode: chooser rejections map per Blink message (permission by Android version)', async () => {
  assert.deepEqual([...ERROR_CODES].sort(), ['bt-off', 'cancelled', 'gatt', 'no-service', 'permission',
    'permission-location', 'timeout', 'unsupported']);
  const cancelled = await chooserFailure('NotFoundError', MSG.cancelled);
  assert.equal(cancelled.dev.lastErrorCode, 'cancelled');
  assert.equal(cancelled.dev.state, 'idle', 'a cancel is not an error state');
  assert.deepEqual(cancelled.ev.errors, []);

  const cases = [
    ['NotFoundError', SCAN_DENIED, { androidVersion: 13 }, 'permission'],
    ['NotFoundError', SCAN_DENIED, { androidVersion: 12 }, 'permission'],
    ['NotFoundError', SCAN_DENIED, { androidVersion: 11 }, 'permission-location'],
    ['NotFoundError', SCAN_DENIED, { androidVersion: 10 }, 'permission-location'],
    ['NotFoundError', SCAN_DENIED, { androidVersion: null }, 'permission'],
    ['NotFoundError', 'Bluetooth adapter not available.', {}, 'bt-off'],
    ['NotFoundError', 'Web Bluetooth API globally disabled.', {}, 'unsupported'],
    ['NotFoundError', 'Bluetooth Low Energy not available.', {}, 'unsupported'],
    ['SecurityError', MSG.noGesture, {}, null], // retried by the next tap: no code
  ];
  for (const [name, message, opts, code] of cases) {
    const { dev, ev } = await chooserFailure(name, message, opts);
    assert.equal(dev.lastErrorCode, code, `${name}: ${message} ${JSON.stringify(opts)}`);
    assert.equal(dev.state, 'error');
    assert.equal(ev.errors.length, 1);
    assert.equal(typeof dev.lastError, 'string', 'lastError keeps the human text');
  }

  const none = new BikeConnection({ bluetooth: null });
  assert.equal(await none.connect(), false);
  assert.equal(none.lastErrorCode, 'unsupported');
});

test('lastErrorCode: Android version from the user agent, or from client hints behind "Android 10; K"', async () => {
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const setNavigator = (value) => Object.defineProperty(globalThis, 'navigator', { value, configurable: true, writable: true });
  try {
    setNavigator({ userAgent: 'Mozilla/5.0 (Linux; Android 11; Pixel 3) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36' });
    assert.equal((await chooserFailure('NotFoundError', SCAN_DENIED)).dev.lastErrorCode, 'permission-location');
    setNavigator({ userAgent: 'Mozilla/5.0 (Linux; Android 14; SM-S911B) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36' });
    assert.equal((await chooserFailure('NotFoundError', SCAN_DENIED)).dev.lastErrorCode, 'permission');
    let asked = 0;
    setNavigator({
      userAgent: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36',
      userAgentData: { getHighEntropyValues: async () => { asked++; return { platformVersion: '11.0.0' }; } },
    });
    assert.equal((await chooserFailure('NotFoundError', SCAN_DENIED)).dev.lastErrorCode, 'permission-location',
      'the reduced user agent says 10; client hints tell 11');
    assert.equal((await chooserFailure('NotFoundError', SCAN_DENIED)).dev.lastErrorCode, 'permission-location');
    assert.equal(asked, 1, 'client hints are asked once');
  } finally {
    Object.defineProperty(globalThis, 'navigator', saved);
  }
});

test('lastErrorCode: GATT failures give gatt / bt-off / no-service; a success and disconnect() clear it', async () => {
  const gatt = rig();
  gatt.p.connectError = { name: 'NotSupportedError', message: MSG.unknown };
  const done = gatt.bt.gesture(() => gatt.dev.connect());
  await gatt.clock.tick(10_000);
  assert.equal(await done, false);
  assert.equal(gatt.dev.lastErrorCode, 'gatt');
  assert.equal(gatt.dev.state, 'error');
  assert.equal(gatt.p.stats.connectAttempts.length, 4, '1 + 3 silent retries');
  gatt.p.connectError = null;
  await connect(gatt);
  assert.equal(gatt.dev.lastErrorCode, null, 'cleared on success');
  await gatt.dev.disconnect();
  assertNoLeaks(gatt);

  const off = rig();
  off.p.connectError = ADAPTER_OFF;
  const offDone = off.bt.gesture(() => off.dev.connect());
  await off.clock.tick(10_000);
  assert.equal(await offDone, false);
  assert.equal(off.dev.lastErrorCode, 'bt-off');
  assert.equal(off.p.stats.connectAttempts.length, 1, 'the radio is off: no silent retry');
  assert.match(off.dev.lastError, /adapter not available/);
  await off.dev.disconnect();
  assert.equal(off.dev.lastErrorCode, null, 'disconnect() clears it');
  assertNoLeaks(off);

  const battery = { [U.BATTERY]: { [U.BATTERY_LEVEL]: { props: ['read'], value: [50] } } };
  const speaker = rig({ spec: { name: 'Speaker', services: battery } });
  assert.equal(await speaker.bt.gesture(() => speaker.dev.connect({ acceptAll: true })), false);
  await speaker.clock.tick(0);
  assert.equal(speaker.dev.lastErrorCode, 'no-service');
  assert.equal(speaker.p.stats.connectAttempts.length, 1, 'a verdict, not retried');
  assertNoLeaks(speaker);
});

// ---------------------------------------------------------------- the 20 s connect budget

test('connect budget: fast failures are retried 1 s apart, 3 times, from the moment the chooser closes', async () => {
  const r = rig();
  r.p.connectError = CONNECT_FAILED;
  const t0 = r.clock.now();
  const done = r.bt.gesture(() => r.dev.connect());
  await r.clock.tick(30_000);
  assert.equal(await done, false);
  assert.deepEqual(since(t0, r.p.stats.connectAttempts), [0, 1000, 2000, 3000]);
  assert.equal(r.dev.lastErrorCode, 'gatt');
  assert.match(r.dev.lastError,
    /^Could not connect to Toputure TEB6: NetworkError: Connection Error: Connection attempt failed\. Wake/);
  assert.equal(r.errors.length, 1, 'one error event, not one per attempt');
  assert.deepEqual(r.retries, [], "silent retries are not the reconnect loop's countdown");
  assertNoLeaks(r);

  // The user takes 30 s in the chooser: that time is not part of the budget.
  const slow = rig();
  slow.p.connectError = CONNECT_FAILED;
  const bluetooth = {
    requestDevice: (options) => {
      const picked = slow.bt.gesture(() => slow.bt.requestDevice(options));
      return new Promise((resolve, reject) => slow.clock.setTimeout(() => picked.then(resolve, reject), 30_000));
    },
  };
  const dev = new BikeConnection({ bluetooth, ...timers(slow.clock) });
  const s0 = slow.clock.now();
  const slowDone = dev.connect();
  await slow.clock.tick(60_000);
  assert.equal(await slowDone, false);
  assert.deepEqual(since(s0, slow.p.stats.connectAttempts), [30_000, 31_000, 32_000, 33_000]);
  assert.equal(dev.lastErrorCode, 'gatt');
});

test('connect budget: hanging and slow connects end at 20 s, "timeout" (connect timeout = min(15 s, left))', async () => {
  const hang = rig();
  hang.p.awake = false; // listed by a stale scan, then asleep
  hang.p.sleepConnect = 'hang';
  hang.bt.chooser = () => hang.p.device;
  const t0 = hang.clock.now();
  const done = hang.bt.gesture(() => hang.dev.connect());
  await hang.clock.tick(BLE_TIMING.connectBudget - 1);
  assert.equal(hang.dev.state, 'connecting');
  await hang.clock.tick(1);
  assert.equal(await done, false);
  assert.equal(hang.dev.state, 'error');
  assert.equal(hang.dev.lastErrorCode, 'timeout');
  assert.deepEqual(since(t0, hang.p.stats.connectAttempts), [0, 16_000], '15 s, 1 s pause, then the 4 s left');
  assert.equal(hang.p.pendingConnect, null, 'the hanging connect was cancelled');
  assertNoLeaks(hang);

  const slow = rig();
  slow.p.awake = false;
  slow.p.connectFailMs = 7_000; // Android reports the failure after 7 s
  slow.bt.chooser = () => slow.p.device;
  const s0 = slow.clock.now();
  const slowDone = slow.bt.gesture(() => slow.dev.connect());
  await slow.clock.tick(BLE_TIMING.connectBudget);
  assert.equal(await slowDone, false);
  assert.equal(slow.dev.lastErrorCode, 'timeout');
  assert.deepEqual(since(s0, slow.p.stats.connectAttempts), [0, 8_000, 16_000]);
  assert.equal(slow.clock.now() - s0, BLE_TIMING.connectBudget);
  assertNoLeaks(slow);
});

test('connect budget: a setup operation cut by the budget is not marked stuck; reconnect() reads it again', async () => {
  const r = rig();
  r.p.connectLatencyMs = 8_000;
  r.p.fail(U.IBD, 'subscribe', { times: 1 }); // attempt 1 fails fast after its 8 s connect
  r.p.hang(U.BATTERY_LEVEL, 'read'); // attempt 2 reaches the battery read at 17 s: 3 s of budget left
  const t0 = r.clock.now();
  const done = r.bt.gesture(() => r.dev.connect());
  await r.clock.tick(BLE_TIMING.connectBudget);
  assert.equal(await done, false);
  assert.deepEqual(since(t0, r.p.stats.connectAttempts), [0, 9_000]);
  assert.equal(r.dev.lastErrorCode, 'timeout');
  assert.ok(r.dev.getLog().some((e) => /Battery Level: the connection time ran out/.test(e.text)));
  assert.ok(!r.dev.getLog().some((e) => /Battery Level timed out; the Bluetooth link looks stuck/.test(e.text)));
  assert.equal(r.dev._isSuspect(U.BATTERY_LEVEL), false);

  r.p.hangs.clear();
  const again = r.dev.reconnect(); // no chooser, no gesture
  await r.clock.tick(8_000);
  assert.equal(await again, true);
  assert.equal(r.bt.requests.length, 1);
  assert.equal(r.dev.info.battery, 87, 'the battery is read again: it was never marked stuck');
  assert.equal(r.dev.lastErrorCode, null);
  await r.dev.disconnect();
  assertNoLeaks(r);
});

// ---------------------------------------------------------------- the reconnect loop

test('retry events: 1, 2, 4, 8, then 10 s countdown with the failed attempt\'s code; reconnecting clears it', async () => {
  const r = rig();
  const t0 = await asleep(r);
  assert.deepEqual(r.retries, [{ attempt: 1, nextRetryAt: t0 + 1000, errorCode: null }]);
  assert.equal(r.dev.reconnectAttempt, 1);
  assert.equal(r.dev.nextRetryAt, t0 + 1000);
  await r.clock.tick(1000);
  assert.equal(r.dev.lastErrorCode, 'gatt');
  assert.deepEqual(r.retries.at(-1), { attempt: 2, nextRetryAt: t0 + 3000, errorCode: 'gatt' });
  assert.equal(r.dev.reconnectAttempt, 2);
  await r.clock.tick(24_000);
  assert.deepEqual(r.retries.map((x) => x.attempt), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(since(t0, r.retries.map((x) => x.nextRetryAt)), [1000, 3000, 7000, 15000, 25000, 35000]);
  assert.deepEqual(since(t0, r.p.stats.connectAttempts.slice(1)), [1000, 3000, 7000, 15000, 25000]);
  assert.equal(r.dev.nextRetryAt, t0 + 35_000);

  r.p.wake();
  await r.clock.tick(10_000);
  assert.equal(r.dev.state, 'connected');
  assert.equal(r.dev.reconnectAttempt, 0);
  assert.equal(r.dev.nextRetryAt, null);
  assert.equal(r.dev.lastErrorCode, null);
  assert.equal(r.dev.lastError, null);
  assert.equal(r.retries.length, 6, 'no countdown once connected');
  await r.dev.disconnect();
  assertNoLeaks(r);
});

test('idle loop: gives up exactly 5 min after the drop, keeps the code and the device (canReconnect)', async () => {
  const r = rig();
  const t0 = await asleep(r);
  await r.clock.tick(BLE_TIMING.giveUpAfter - 1);
  assert.equal(r.dev.state, 'reconnecting');
  assert.ok(r.retries.at(-1).nextRetryAt < t0 + BLE_TIMING.giveUpAfter, 'no try announced past 5 min');
  assert.equal(r.dev.nextRetryAt, null, 'the last window only waits to give up');
  await r.clock.tick(1);
  assert.equal(r.dev.state, 'disconnected');
  assert.equal(r.errors.length, 1);
  assert.equal(r.dev.lastErrorCode, 'gatt');
  assert.equal(r.dev.canReconnect, true);
  assert.equal(r.dev.reconnectAttempt, 0);
  assertNoLeaks(r);
});

test('idle loop: the wait for the give-up gives up even when the wall clock was stepped back [regression]', async () => {
  let skew = 0;
  const r = rig({ make: (o) => new BikeConnection({ ...o, now: () => o.now() - skew }) });
  await asleep(r);
  await r.clock.tick(296_000); // the try at 4:55 failed: only the wait for the give-up is left
  assert.equal(r.dev.nextRetryAt, null);
  const attempts = r.p.stats.connectAttempts.length;
  skew = 60 * MIN; // NTP steps Date.now() back an hour; timers run on a monotonic clock
  await r.clock.tick(4_000);
  assert.equal(r.dev.state, 'disconnected', 'gave up when the wait ended');
  assert.equal(r.p.stats.connectAttempts.length, attempts, 'no unannounced attempt');
  assert.equal(r.errors.length, 1);
  assertNoLeaks(r);
});

test('bt-off: reconnect attempts failing with an adapter-named error set bt-off; the adapter back reconnects alone', async () => {
  const r = rig();
  await connect(r);
  // a platform whose connect error names the adapter (not Chrome on Android, see ADAPTER_OFF): the link drops
  r.p.connectError = ADAPTER_OFF;
  r.p.drop();
  await r.clock.tick(3_500);
  assert.equal(r.dev.state, 'reconnecting');
  assert.equal(r.dev.lastErrorCode, 'bt-off');
  assert.deepEqual(r.retries.map((x) => x.errorCode), [null, 'bt-off', 'bt-off']);
  r.p.connectError = null; // switched on again
  await r.clock.tick(4_000);
  assert.equal(r.dev.state, 'connected');
  assert.equal(r.dev.lastErrorCode, null);
  await r.dev.disconnect();
  assertNoLeaks(r);
});

test('setRetryForever(true): retries every 10 s past 5 minutes; off again → gives up', async () => {
  const r = rig();
  await connect(r);
  r.dev.setRetryForever(true);
  r.p.connectFailMs = 0;
  const t0 = r.clock.now();
  r.p.sleep();
  await r.clock.tick(20 * MIN);
  assert.equal(r.dev.state, 'reconnecting');
  assert.deepEqual(r.errors, []);
  const attempts = since(t0, r.p.stats.connectAttempts.slice(1));
  assert.deepEqual(attempts.slice(0, 5), [1000, 3000, 7000, 15000, 25000]);
  assert.ok(attempts.slice(4).every((t, i, a) => i === 0 || t - a[i - 1] === 10_000), 'every 10 s');
  assert.ok(attempts.at(-1) > 19 * MIN);
  assert.equal(r.retries.at(-1).nextRetryAt - (t0 + attempts.at(-1)), 10_000);
  r.p.wake();
  await r.clock.tick(10_000);
  assert.equal(r.dev.state, 'connected', 'back without a tap after 20 minutes');

  r.p.sleep();
  await r.clock.tick(7 * MIN);
  assert.equal(r.dev.state, 'reconnecting');
  r.dev.setRetryForever(false); // the ride ended 7 min into the drop
  await r.clock.tick(10_000);
  assert.equal(r.dev.state, 'disconnected');
  assert.equal(r.errors.length, 1);
  assertNoLeaks(r);
});

test('setRetryForever(true) during the last window of the 5 minutes plans a real attempt again', async () => {
  const r = rig();
  const t0 = await asleep(r);
  await r.clock.tick(296_000); // the try at 4:55 failed; only the give-up at 5:00 is left
  assert.equal(r.dev.nextRetryAt, null);
  assert.equal(r.dev.reconnectAttempt, 32, 'the last attempt made');
  r.dev.setRetryForever(true);
  assert.deepEqual(r.retries.at(-1), { attempt: 33, nextRetryAt: t0 + 306_000, errorCode: 'gatt' });
  await r.clock.tick(10 * MIN);
  assert.equal(r.dev.state, 'reconnecting');
  r.p.wake();
  await r.clock.tick(10_000);
  assert.equal(r.dev.state, 'connected');
  await r.dev.disconnect();
  assertNoLeaks(r);
});

test('setRetryForever(false) before 5:00 with the next try planned past 5:00: no countdown to it, gives up at 5:00 [regression]', async () => {
  const r = rig();
  await connect(r);
  r.dev.setRetryForever(true);
  r.p.connectFailMs = 0;
  const t0 = r.clock.now();
  r.p.sleep();
  await r.clock.tick(296_000); // the try at 4:55 failed; ride mode planned the next one for 5:05
  assert.equal(r.dev.nextRetryAt, t0 + 305_000);
  const retries = r.retries.length;
  r.dev.setRetryForever(false); // the ride ended
  assert.equal(r.dev.nextRetryAt, null, 'a try past the 5-minute mark is never shown');
  assert.equal(r.dev.reconnectAttempt, 32, 'the last attempt made');
  await r.clock.tick(3_999);
  assert.equal(r.dev.state, 'reconnecting');
  await r.clock.tick(1);
  assert.equal(r.dev.state, 'disconnected', 'gives up at 5:00, not at the planned 5:05');
  assert.equal(r.retries.length, retries, 'no try announced');
  assert.equal(r.p.stats.connectAttempts.at(-1) - t0, 295_000, 'no attempt after the mark');
  assert.equal(r.errors.length, 1);
  assertNoLeaks(r);
});

test('setRetryForever(false) after 5:00: the countdown goes at once, the loop gives up on the next turn [regression]', async () => {
  const r = rig();
  await connect(r);
  r.dev.setRetryForever(true);
  r.p.connectFailMs = 0;
  r.p.sleep();
  await r.clock.tick(7 * MIN);
  assert.ok(r.dev.nextRetryAt > r.clock.now());
  const attempts = r.p.stats.connectAttempts.length;
  const retries = r.retries.length;
  r.dev.setRetryForever(false); // the ride ended 7 min into the drop
  assert.equal(r.dev.nextRetryAt, null);
  assert.equal(r.dev.state, 'reconnecting', 'no state change inside the call');
  assert.deepEqual(r.errors, []);
  await r.clock.tick(0);
  assert.equal(r.dev.state, 'disconnected');
  assert.equal(r.errors.length, 1);
  assert.equal(r.dev.lastErrorCode, 'gatt');
  assert.equal(r.p.stats.connectAttempts.length, attempts, 'the announced try never ran');
  assert.equal(r.retries.length, retries);
  assertNoLeaks(r);
});

test('a "state" listener calling reconnect() as the loop starts never runs a second loop [regression]', async () => {
  const r = rig();
  await connect(r);
  r.p.connectFailMs = 0;
  let calls = 0;
  r.dev.on('state', (s) => {
    if (s === 'reconnecting' && calls++ === 0) r.dev.reconnect(); // e.g. the UI's "try at once"
  });
  const t0 = r.clock.now();
  r.p.sleep();
  await r.clock.tick(0);
  assert.deepEqual(since(t0, r.p.stats.connectAttempts.slice(1)), [0], 'tried at once');
  assert.deepEqual(r.retries, [{ attempt: 2, nextRetryAt: t0 + 2000, errorCode: 'gatt' }], 'one countdown');
  await r.clock.tick(30_000);
  assert.deepEqual(since(t0, r.p.stats.connectAttempts.slice(1)), [0, 2000, 6000, 14000, 24000]);
  assert.deepEqual(r.retries.map((x) => x.attempt), [2, 3, 4, 5, 6]);
  assert.equal(r.dev.nextRetryAt, t0 + 34_000);
  await r.dev.disconnect();
  assertNoLeaks(r); // no orphan timer of a second loop
});

// ---------------------------------------------------------------- reconnect()

test('reconnect(): no chooser, no gesture; false without a device from this page life', async () => {
  const fresh = rig();
  assert.equal(fresh.dev.canReconnect, false);
  assert.equal(await fresh.dev.reconnect(), false);
  assert.equal(fresh.dev.state, 'idle');

  const r = rig();
  await connect(r);
  await r.dev.disconnect();
  assert.equal(r.dev.canReconnect, true, 'a user disconnect keeps the device object');
  const again = r.dev.reconnect(); // outside any gesture
  await r.clock.tick(0);
  assert.equal(await again, true);
  assert.equal(r.bt.requests.length, 1, 'the chooser opened only once');
  assert.deepEqual(r.states.slice(-2), ['connecting', 'connected']);
  r.p.notify(U.IBD, TEB1_68RPM);
  assert.equal(r.readings.at(-1).cadence, 68, 're-discovered and re-subscribed');
  assert.equal(await r.dev.reconnect(), true, 'already connected');

  // from rest with the console asleep: the budgeted connect fails like connect()
  await r.dev.disconnect();
  r.p.awake = false;
  r.p.connectFailMs = 0;
  const failing = r.dev.reconnect();
  await r.clock.tick(5_000);
  assert.equal(await failing, false);
  assert.equal(r.dev.state, 'error');
  assert.equal(r.dev.lastErrorCode, 'gatt');
  assert.equal(r.p.stats.connectAttempts.length, 2 + 4);
  assertNoLeaks(r);
});

test('reconnect() during the loop is "Reconnect now": one attempt at once, the loop goes on if it fails', async () => {
  const r = rig();
  const t0 = await asleep(r);
  await r.clock.tick(2_500); // attempt 1 at +1 s failed; attempt 2 is planned for +3 s
  const now = r.clock.now();
  const failed = r.dev.reconnect();
  await r.clock.tick(0);
  assert.equal(await failed, false);
  assert.equal(r.p.stats.connectAttempts.at(-1), now, 'tried at once');
  assert.equal(r.dev.state, 'reconnecting');
  assert.deepEqual(r.retries.at(-1), { attempt: 3, nextRetryAt: now + 4000, errorCode: 'gatt' });

  await r.clock.tick(1_000);
  r.p.wake();
  const tap = r.clock.now();
  const ok = r.dev.reconnect();
  await r.clock.tick(0);
  assert.equal(await ok, true);
  assert.equal(r.p.stats.connectAttempts.at(-1), tap);
  assert.ok(tap < t0 + 7_000, 'before the planned try');
  assert.equal(r.dev.reconnectAttempt, 0);
  await r.dev.disconnect();
  assertNoLeaks(r);
});

test('HeartRateMonitor: lastDataAt, canReconnect and reconnect(); its Readings never carry first', async () => {
  const r = rig({ spec: hrmSpec(), make: (o) => new HeartRateMonitor(o) });
  assert.equal(r.dev.canReconnect, false);
  assert.equal(r.dev.lastDataAt, null);
  await connect(r);
  await r.clock.tick(1_000);
  r.p.notify(U.HR, '00 48');
  assert.equal(r.readings.at(-1).heartRate, 72);
  assert.equal('first' in r.readings.at(-1), false);
  assert.equal(r.dev.lastDataAt, r.clock.now());
  r.p.notify(U.HR, '06 00'); // HR 0: no Reading, lastDataAt unchanged
  await r.dev.disconnect();
  assert.equal(r.dev.canReconnect, true);
  const again = r.dev.reconnect();
  await r.clock.tick(0);
  assert.equal(await again, true);
  r.p.notify(U.HR, '00 4b');
  assert.deepEqual(Object.keys(r.readings.at(-1)).sort(), ['at', 'heartRate', 'source']);
  await r.dev.disconnect();
  assertNoLeaks(r);
});

// ---------------------------------------------------------------- Reading.first, lastDataAt

test('Reading.first: the first bike Reading after every (re)connect; a grip-HR-only reading does not use it up', async () => {
  const r = rig();
  await connect(r);
  assert.equal(r.dev.lastDataAt, null);
  r.p.notify(U.HR, '00 48'); // 0x180D grip HR arrives first
  assert.equal('first' in r.readings.at(-1), false);
  await r.clock.tick(250);
  r.p.notify(U.IBD, TEB1_68RPM);
  assert.equal(r.readings.at(-1).first, true);
  assert.equal(r.dev.lastDataAt, r.readings.at(-1).at);
  r.p.notify(U.IBD, TEB1_68RPM);
  assert.equal('first' in r.readings.at(-1), false, 'only once per connection');

  r.p.drop();
  await r.clock.tick(BLE_TIMING.reconnectDelays[0]);
  assert.equal(r.dev.state, 'connected');
  assert.equal(r.dev.lastDataAt, r.readings.at(-1).at, 'kept across the drop');
  r.p.notify(U.IBD, TEB1_68RPM);
  assert.equal(r.readings.at(-1).first, true, 'again after the reconnect');
  r.p.notify(U.IBD, TEB1_68RPM);
  assert.equal('first' in r.readings.at(-1), false);
  assert.equal(r.readings.filter((x) => x.first).length, 2);
  await r.dev.disconnect();
  assertNoLeaks(r);
});

// ---------------------------------------------------------------- heart rate on the bike

test('bike heart rate: 30–240 bpm kept, 0 and outliers dropped, a fresh 0x180D value wins over FTMS', async () => {
  const r = rig();
  await connect(r);
  const frame = (bpm) => `44 02 b6 03 4a 00 07 00 ${bpm.toString(16).padStart(2, '0')}`; // speed, cadence, power, HR
  const ftmsHr = (bpm) => {
    r.p.notify(U.IBD, frame(bpm));
    return r.readings.at(-1).heartRate;
  };
  assert.equal(ftmsHr(0), undefined, 'grips released');
  assert.equal(ftmsHr(29), undefined);
  assert.equal(ftmsHr(30), 30);
  assert.equal(ftmsHr(240), 240);
  assert.equal(ftmsHr(241), undefined);

  const before = r.readings.length;
  r.p.notify(U.HR, '00 19'); // 25 bpm on 0x180D: no Reading at all, no precedence
  r.p.notify(U.HR, '00 fb'); // 251
  assert.equal(r.readings.length, before);
  assert.equal(ftmsHr(80), 80);
  r.p.notify(U.HR, '00 48'); // 72 on 0x180D
  assert.equal(r.readings.at(-1).heartRate, 72);
  await r.clock.tick(5_000);
  assert.equal(ftmsHr(80), undefined, '0x180D still fresh at 5 s');
  await r.clock.tick(1);
  assert.equal(ftmsHr(80), 80, 'stale after 5 s');
  r.p.notify(U.HR, '00 00'); // a 0 on 0x180D does not refresh the precedence
  assert.equal(ftmsHr(81), 81);
  await r.dev.disconnect();
  assertNoLeaks(r);
});

test('capabilities.heartRate: learned from an announced FTMS HR field (even 0); false on a power meter', async () => {
  const spec = teb6Spec();
  delete spec.services[U.HRS]; // no 0x180D on this module
  const r = rig({ spec });
  await connect(r);
  assert.equal(r.dev.capabilities.heartRate, false);
  const infos = r.infos.length;
  r.p.notify(U.IBD, '44 02 b6 03 4a 00 07 00 00'); // HR field present, grips released
  assert.equal(r.readings.at(-1).heartRate, undefined);
  assert.equal(r.dev.capabilities.heartRate, true);
  assert.equal(r.infos.length, infos + 1, 'one info for everything learned from the frame');
  assert.equal(r.infos.at(-1).capabilities.heartRate, true);
  assert.equal(r.infos.at(-1).capabilities.power, true);
  r.p.notify(U.IBD, '44 02 b6 03 4a 00 07 00 00');
  assert.equal(r.infos.length, infos + 1, 'learned once');
  await r.dev.disconnect();
  assertNoLeaks(r);

  const cps = rig({ spec: cpsSpec() });
  await connect(cps);
  cps.p.notify(U.CP_MEASUREMENT, '20 00 c8 00 d2 04 00 80');
  assert.equal(cps.dev.capabilities.heartRate, false);
  await cps.dev.disconnect();
});

// ---------------------------------------------------------------- BikeHub

test('BikeHub: v2 proxies, retry forwarding, setRetryForever on the active and every later source', async () => {
  const hub = new BikeHub();
  assert.equal(hub.lastErrorCode, null);
  assert.equal(hub.reconnectAttempt, 0);
  assert.equal(hub.nextRetryAt, null);
  assert.equal(hub.lastDataAt, null);
  assert.equal(hub.canReconnect, false);
  assert.equal(await hub.reconnect(), false);
  hub.setRetryForever(true); // no source yet: remembered
  const retries = [];
  hub.on('retry', (x) => retries.push(x));

  const r = rig();
  hub.use(r.dev);
  await connect(r);
  r.p.notify(U.IBD, TEB1_68RPM);
  assert.equal(hub.lastDataAt, r.dev.lastDataAt);
  assert.equal(hub.canReconnect, true);
  r.p.connectFailMs = 0;
  const t0 = r.clock.now();
  r.p.sleep();
  await r.clock.tick(7 * MIN);
  assert.equal(hub.state, 'reconnecting', 'the hub mode reached the source: no 5-minute give-up');
  assert.deepEqual(retries, r.retries);
  assert.equal(hub.reconnectAttempt, r.dev.reconnectAttempt);
  assert.equal(hub.nextRetryAt, r.dev.nextRetryAt);
  assert.ok(hub.nextRetryAt > t0 + 7 * MIN - 10_000);
  assert.equal(hub.lastErrorCode, 'gatt');
  r.p.wake();
  assert.equal(await hub.reconnect(), true, 'Reconnect now through the hub');
  assert.equal(hub.lastErrorCode, null);

  // swap to the demo bike: the real one keeps its own state and is no longer forwarded
  const sim = new SimulatedBike({
    setInterval: r.clock.setInterval, clearInterval: r.clock.clearInterval,
    setTimeout: r.clock.setTimeout, clearTimeout: r.clock.clearTimeout, now: r.clock.now, random: () => 0.5,
  });
  hub.use(sim);
  assert.ok(sim.getLog().some((e) => /no time limit/.test(e.text)), 'the hub mode is applied to the new source');
  assert.equal(hub.canReconnect, false, 'the simulator was never connected');
  assert.equal(r.dev.state, 'connected', 'use() does not disconnect the previous source');
  const forwarded = retries.length;
  r.p.sleep();
  await r.clock.tick(0);
  assert.equal(r.dev.state, 'reconnecting');
  assert.equal(retries.length, forwarded, 'the old source is not forwarded');
  hub.setRetryForever(false);
  await r.clock.tick(6 * MIN);
  assert.equal(r.dev.state, 'reconnecting', 'the swapped-out source kept its own retry mode');

  const simConnect = hub.connect();
  await r.clock.tick(600);
  assert.equal(await simConnect, true);
  assert.equal(hub.lastErrorCode, null);
  assert.equal(hub.canReconnect, true);
  sim.dropConnection();
  assert.equal(hub.reconnectAttempt, 1);
  assert.equal(retries.at(-1).attempt, 1, 'the simulator countdown is forwarded');
  assert.equal(hub.nextRetryAt, r.clock.now() + 1000);
  await r.clock.tick(8_000);
  assert.equal(hub.state, 'connected');
  await sim.disconnect();
  await r.dev.disconnect();
  assertNoLeaks(r);
});

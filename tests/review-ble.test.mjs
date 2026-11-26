// Review fixes of the BLE layer, on fake timers (run: node --test tests/review-ble.test.mjs):
// ble-1 gatt.connect() failing with "Bluetooth Device is no longer in range." (Chrome purged the unbonded device
//   from its cache) is not retried: the device is released, so the UI offers the chooser, also mid-ride;
// ble-2 a failed Android service discovery (an empty table on a live link) is never a permanent "not supported"
//   verdict for a device set up before, and is retried inside the budget for a device seen for the first time;
// ble-4 the chooser's "doesn't exist anymore" and "disabled Web Bluetooth" NotFoundErrors are not 'unsupported';
// ble-5 Bluetooth off on Android fails like any connect ('gatt', never a false 'bt-off'); the copy asks to check it;
// ble-6 forget() lets go of the device: no one-tap Reconnect to a forgotten bike.

import { test as nodeTest } from 'node:test';
import assert from 'node:assert/strict';
import { FakeBluetooth, FakeClock, U, MSG, teb6Spec, hrmSpec } from './fakes/fake-bluetooth.mjs';
import { BikeConnection } from '../js/ble/bike.js';
import { HeartRateMonitor } from '../js/ble/hrm.js';
import { BikeHub } from '../js/ble/hub.js';
import { SimulatedBike } from '../js/ble/sim.js';
import { STRINGS, ERROR_KEYS } from '../js/ui/strings.js';
import { pausedVariant } from '../js/ui/live-sheets.js';
import { offlineModel } from '../js/ui/views/ride-home.js';

const MIN = 60_000;
const TEB1_68RPM = '64 02 da 06 88 00 66 01 55 00 00 00 00';
// Blink's texts (bluetooth_error.cc)
const NOT_IN_RANGE = Object.freeze({ name: 'NetworkError', message: 'Bluetooth Device is no longer in range.' });
const CONNECT_FAILED = Object.freeze({ name: 'NetworkError', message: MSG.connectFailed });
const VANISHED = "User selected a device that doesn't exist anymore.";
const SITE_BLOCKED = 'User or their enterprise policy has disabled Web Bluetooth.';
const NO_SERVICES = 'No Services found in device.';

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

function rig({ spec = teb6Spec(), fake = {}, make = (o) => new BikeConnection(o) } = {}) {
  const clock = new FakeClock();
  const bt = new FakeBluetooth({ clock, ...fake });
  const p = bt.addPeripheral(spec);
  const dev = make({ bluetooth: bt, ...timers(clock) });
  return { clock, bt, p, dev, ...record(dev) };
}

async function connect(r, dev = r.dev, opts) {
  const done = r.bt.gesture(() => dev.connect(opts));
  await r.clock.tick(0);
  assert.equal(await done, true, `connect failed: ${dev.lastError}`);
  assert.equal(dev.state, 'connected');
}

function assertNoLeaks(r) {
  assert.equal(r.clock.pending, 0, 'timers left behind');
  assert.equal(r.p.device.listenerCount('gattserverdisconnected'), 0, 'device listener left');
  const listeners = r.p.pageCharacteristics.reduce((n, c) => n + c.listenerCount('characteristicvaluechanged'), 0);
  assert.equal(listeners, 0, 'characteristic listeners left');
  assert.equal(r.p.pendingOp, null, 'GATT operation left pending');
  assert.equal(r.p.connected, false, 'link left open');
}

/** The next `n` getPrimaryServices() calls on a live link fail like Chrome after a failed Android discovery. */
function failDiscovery(p, n = 1) {
  const orig = p.getServices.bind(p);
  let left = n;
  p.getServices = (uuid, single) => {
    if (left > 0 && p.connected) {
      left--;
      return Promise.reject(new DOMException(NO_SERVICES, 'NotFoundError'));
    }
    return orig(uuid, single);
  };
}

/** app.js reconnectBike(): reconnect the held device, else open the chooser (inside the tap). */
const reconnectBike = (hub) => (hub.canReconnect || hub.isSim ? hub.reconnect() : hub.connect());

/** A BikeConnection whose chooser rejects with a DOMException (name, message). */
async function chooserFailure(name, message, opts = {}) {
  const clock = new FakeClock();
  const bluetooth = { requestDevice: () => Promise.reject(new DOMException(message, name)) };
  const dev = new BikeConnection({ bluetooth, ...timers(clock), ...opts });
  const ev = record(dev);
  assert.equal(await dev.connect(), false);
  return { dev, ev };
}

// ---------------------------------------------------------------- ble-1: "no longer in range"

test('ble-1: a resting reconnect() of a device Chrome evicted fails at once, releases it; the next tap opens the chooser', async () => {
  const r = rig();
  await connect(r);
  await r.dev.disconnect();
  r.p.connectError = { ...NOT_IN_RANGE }; // a scan (say the strap chooser) purged the unbonded, silent bike
  const failed = r.dev.reconnect();
  await r.clock.tick(25_000);
  assert.equal(await failed, false);
  assert.equal(r.p.stats.connectAttempts.length, 2, 'one attempt: no silent retry can bring it back');
  assert.equal(r.dev.state, 'error');
  assert.equal(r.dev.lastErrorCode, 'gatt', 'the contract code list is unchanged');
  assert.match(r.dev.lastError, /picked in the list again/);
  assert.match(r.dev.lastError, /no longer in range/);
  assert.equal(r.dev.canReconnect, false, 'released');
  assert.deepEqual([r.dev.info.id, r.dev.info.name], [null, null]);
  assert.equal(r.errors.length, 1);
  assertNoLeaks(r);

  // the home card: the primary button now opens the chooser, with "In the list, choose ‘…’"
  const home = offlineModel({ known: true, canReconnect: r.dev.canReconnect, errorCode: r.dev.lastErrorCode });
  assert.equal(home.primary.action, 'connect');
  assert.equal(home.primary.key, 'common.tryAgain');
  assert.equal(home.chooseHint, true);
  assert.equal(home.chooseOther, false);
  assert.equal(await r.dev.reconnect(), false, 'nothing held: no futile gatt.connect()');
  assert.equal(r.p.stats.connectAttempts.length, 2);

  // the chooser's scan sees the bike again: back in Chrome's cache, the same BluetoothDevice object
  r.p.connectError = null;
  await connect(r);
  assert.equal(r.bt.requests.length, 2, 'the chooser opened');
  assert.equal(r.dev.canReconnect, true);
  assert.equal(r.dev.lastErrorCode, null);
  r.p.notify(U.IBD, TEB1_68RPM);
  assert.equal(r.readings.at(-1).cadence, 68);
  assert.equal(r.readings.at(-1).first, true);
  await r.dev.disconnect();
  assertNoLeaks(r);
});

test('ble-1: mid-ride the eviction ends the retry-forever loop; the paused sheet offers Connect bike, which opens the chooser', async () => {
  const r = rig();
  const hub = new BikeHub(r.dev);
  await connect(r, hub);
  hub.setRetryForever(true); // a ride is active
  r.p.notify(U.IBD, TEB1_68RPM);
  r.p.connectError = { ...NOT_IN_RANGE };
  r.p.drop();
  const droppedAt = r.clock.now();
  await r.clock.tick(2_000); // the first reconnect attempt (+1 s) learns that Chrome evicted the bike
  assert.equal(hub.state, 'disconnected');
  assert.equal(hub.lastErrorCode, 'gatt');
  assert.equal(hub.canReconnect, false);
  assert.equal(hub.reconnectAttempt, 0);
  assert.equal(hub.nextRetryAt, null);
  assert.deepEqual(r.states.slice(-2), ['reconnecting', 'disconnected']);
  assert.equal(r.errors.length, 1);
  const attempts = r.p.stats.connectAttempts.length;
  await r.clock.tick(10 * MIN);
  assert.equal(r.p.stats.connectAttempts.length, attempts, 'no futile attempts for the rest of the ride');
  assertNoLeaks(r);

  const v = pausedVariant({ bikeState: hub.state, canReconnect: hub.canReconnect, lastErrorCode: hub.lastErrorCode,
    pauseReason: 'disconnect', droppedAt, lastPedalAt: droppedAt - 5000, now: r.clock.now() });
  assert.equal(v.key, 'noDevice');
  assert.equal(v.primary, 'connect');

  // "Connect bike" (ctx.reconnectBike() in the tap): the chooser, whose scan re-adds the bike
  r.p.connectError = null;
  const requests = r.bt.requests.length;
  const back = r.bt.gesture(() => reconnectBike(hub));
  await r.clock.tick(0);
  assert.equal(await back, true);
  assert.equal(r.bt.requests.length, requests + 1, 'the chooser opened from the tap');
  assert.equal(hub.state, 'connected');
  assert.equal(hub.canReconnect, true);
  r.p.notify(U.IBD, TEB1_68RPM);
  assert.equal(r.readings.at(-1).first, true, 'the recorder takes the counters as a new baseline');
  await hub.disconnect();
  assertNoLeaks(r);
});

test('ble-1: "Reconnect now" while the loop runs and the eviction shows up resolves false and ends the loop', async () => {
  const r = rig();
  await connect(r);
  r.dev.setRetryForever(true);
  r.p.connectFailMs = 0;
  r.p.sleep(); // ordinary failures first: the loop keeps going
  await r.clock.tick(2_500);
  assert.equal(r.dev.state, 'reconnecting');
  assert.equal(r.dev.lastErrorCode, 'gatt');
  r.p.connectError = { ...NOT_IN_RANGE };
  const now = r.dev.reconnect();
  await r.clock.tick(0);
  assert.equal(await now, false);
  assert.equal(r.dev.state, 'disconnected');
  assert.equal(r.dev.canReconnect, false);
  assert.equal(r.dev.nextRetryAt, null);
  assertNoLeaks(r);
});

test('ble-1: only gatt.connect() means eviction: an operation failing with that text is a link loss, retried', async () => {
  const r = rig();
  await connect(r);
  await r.dev.disconnect();
  r.p.fail(U.BATTERY_LEVEL, 'read', { name: NOT_IN_RANGE.name, message: NOT_IN_RANGE.message });
  const again = r.dev.reconnect();
  await r.clock.tick(5_000);
  assert.equal(await again, true);
  assert.equal(r.p.stats.connectAttempts.length, 3, 'the failed setup was retried silently');
  assert.equal(r.dev.canReconnect, true, 'the device is still held');
  await r.dev.disconnect();
  assertNoLeaks(r);
});

test('ble-1: reconnectKnown() at launch with a permitted device Chrome has not seen yet: one attempt, then the chooser', async () => {
  const r = rig({ fake: { getDevices: true } });
  await connect(r); // an earlier page life granted the bike
  const id = r.dev.info.id;
  await r.dev.disconnect();
  const next = new BikeConnection({ bluetooth: r.bt, ...timers(r.clock) }); // the next page life
  r.p.connectError = { ...NOT_IN_RANGE }; // not in the adapter until a scan sees it
  const before = r.p.stats.connectAttempts.length;
  const silent = next.reconnectKnown(id);
  await r.clock.tick(25_000);
  assert.equal(await silent, false);
  assert.equal(r.p.stats.connectAttempts.length - before, 1, 'no silent retries');
  assert.equal(next.state, 'idle', 'a silent failure keeps the resting state');
  assert.equal(next.lastErrorCode, 'gatt');
  assert.equal(next.canReconnect, false, 'the home card offers the chooser');
  assert.equal(r.clock.pending, 0);
  assert.equal(r.p.device.listenerCount('gattserverdisconnected'), 0);
});

test('ble-1: the heart-rate strap is released the same way (shared base class)', async () => {
  const r = rig({ spec: hrmSpec(), make: (o) => new HeartRateMonitor(o) });
  await connect(r);
  r.dev.setRetryForever(true);
  r.p.connectError = { ...NOT_IN_RANGE };
  r.p.drop();
  await r.clock.tick(6 * MIN);
  assert.equal(r.dev.state, 'disconnected');
  assert.equal(r.dev.canReconnect, false);
  assert.equal(r.p.stats.connectAttempts.length, 2);
  assertNoLeaks(r);
});

// ---------------------------------------------------------------- ble-2: transient discovery failures

test('ble-2: mid-ride, an empty discovery on a reconnect is retried: the loop goes on and the bike comes back', async () => {
  const r = rig();
  await connect(r);
  r.dev.setRetryForever(true);
  r.p.connectFailMs = 2_000;
  r.p.sleep();
  await r.clock.tick(5_000);
  assert.equal(r.dev.state, 'reconnecting');
  failDiscovery(r.p, 1); // the console wakes; Android's first discovery fails (GATT 133): empty table, live link
  r.p.wake();
  await r.clock.tick(60_000);
  assert.equal(r.dev.state, 'connected');
  assert.equal(r.dev.lastErrorCode, null);
  assert.ok(!r.states.includes('error'), r.states.join(' > '));
  assert.deepEqual(r.errors, []);
  assert.ok(r.dev.getLog().some((e) => /services were not found this time/.test(e.text)));
  r.p.notify(U.IBD, TEB1_68RPM);
  assert.equal(r.readings.at(-1).cadence, 68);
  await r.dev.disconnect();
  assertNoLeaks(r);
});

test('ble-2: first connect: one empty discovery is retried silently inside the budget', async () => {
  const r = rig();
  failDiscovery(r.p, 1);
  const done = r.bt.gesture(() => r.dev.connect());
  await r.clock.tick(5_000);
  assert.equal(await done, true, r.dev.lastError);
  assert.equal(r.p.stats.connectAttempts.length, 2);
  assert.ok(!r.states.includes('error'));
  assert.equal(r.dev.info.protocol, 'ftms');
  await r.dev.disconnect();
  assertNoLeaks(r);
});

test('ble-2: first connect: a failed characteristic list is an incomplete discovery, retried too', async () => {
  const spec = teb6Spec();
  delete spec.services[U.FITSHOW]; // FTMS only: without its characteristics nothing is usable
  const r = rig({ spec });
  const orig = r.p.getCharacteristics.bind(r.p);
  let left = 1;
  r.p.getCharacteristics = (service, uuid, single) => {
    if (left > 0 && service.uuid === U.FTMS) {
      left--;
      return Promise.reject(new DOMException('GATT operation failed for unknown reason.', 'NotSupportedError'));
    }
    return orig(service, uuid, single);
  };
  const done = r.bt.gesture(() => r.dev.connect());
  await r.clock.tick(5_000);
  assert.equal(await done, true, r.dev.lastError);
  assert.equal(r.p.stats.connectAttempts.length, 2);
  assert.equal(r.dev.info.protocol, 'ftms');
  await r.dev.disconnect();
  assertNoLeaks(r);
});

test('ble-2: a never-set-up device: the verdict comes after the silent retries (empty table) or at once (complete table)', async () => {
  // nothing it offers is allowed or known: Chrome answers "No Services found in device." every time
  const gadget = rig({ spec: { name: 'Gadget', services: { '12345678-1234-5678-1234-56789abcdef0': {} } } });
  const done = gadget.bt.gesture(() => gadget.dev.connect({ acceptAll: true }));
  await gadget.clock.tick(10_000);
  assert.equal(await done, false);
  assert.equal(gadget.p.stats.connectAttempts.length, 4, '1 + 3 silent retries, then the verdict');
  assert.equal(gadget.dev.state, 'error');
  assert.equal(gadget.dev.lastErrorCode, 'no-service');
  assert.match(gadget.dev.lastError, /does not look like a supported bike/);
  assert.equal(gadget.errors.length, 1);
  assertNoLeaks(gadget);

  const battery = { [U.BATTERY]: { [U.BATTERY_LEVEL]: { props: ['read'], value: [50] } } };
  const speaker = rig({ spec: { name: 'Speaker', services: battery } });
  assert.equal(await speaker.bt.gesture(() => speaker.dev.connect({ acceptAll: true })), false);
  await speaker.clock.tick(10_000);
  assert.equal(speaker.dev.lastErrorCode, 'no-service');
  assert.equal(speaker.p.stats.connectAttempts.length, 1, 'a complete table: a verdict at once, as before');
  assertNoLeaks(speaker);
});

test('ble-2: a device set up before never gets the verdict: a reconnect whose discovery stays empty fails as gatt', async () => {
  const r = rig();
  await connect(r);
  await r.dev.disconnect();
  failDiscovery(r.p, Infinity);
  const again = r.dev.reconnect();
  await r.clock.tick(25_000);
  assert.equal(await again, false);
  assert.equal(r.p.stats.connectAttempts.length, 1 + 4, 'the budget retried it');
  assert.equal(r.dev.lastErrorCode, 'gatt', 'never no-service for the bike that worked');
  assert.match(r.dev.lastError, /services were not found this time/);
  assert.equal(r.dev.canReconnect, true, 'Try again reconnects it');
  assertNoLeaks(r);
});

test('ble-2: the strap: an empty discovery on a reconnect does not end its loop', async () => {
  const r = rig({ spec: hrmSpec(), make: (o) => new HeartRateMonitor(o) });
  await connect(r);
  r.p.connectFailMs = 2_000;
  r.p.sleep();
  await r.clock.tick(5_000);
  failDiscovery(r.p, 1);
  r.p.wake();
  await r.clock.tick(2 * MIN);
  assert.equal(r.dev.state, 'connected', `${r.dev.lastErrorCode}: ${r.dev.lastError}`);
  r.p.notify(U.HR, '00 48');
  assert.equal(r.readings.at(-1).heartRate, 72);
  await r.dev.disconnect();
  assertNoLeaks(r);
});

// ---------------------------------------------------------------- ble-4: chooser NotFoundErrors

test('ble-4: a vanished pick is a retryable gatt failure; Bluetooth blocked for the site is permission', async () => {
  const vanished = await chooserFailure('NotFoundError', VANISHED);
  assert.equal(vanished.dev.lastErrorCode, 'gatt');
  assert.equal(vanished.dev.state, 'error');
  assert.match(vanished.dev.lastError, /gone by the time it was picked/);
  const home = offlineModel({ known: true, canReconnect: false, errorCode: vanished.dev.lastErrorCode });
  assert.equal(home.primary.action, 'connect', '"Try again" opens the chooser');
  assert.equal(home.error.key, 'err.gatt');

  for (const androidVersion of [14, 11, null]) {
    const blocked = await chooserFailure('NotFoundError', SITE_BLOCKED, { androidVersion });
    assert.equal(blocked.dev.lastErrorCode, 'permission', `Android ${androidVersion}: the site setting, not Location`);
    assert.match(blocked.dev.lastError, /Site settings/);
  }
  assert.equal(ERROR_KEYS.permission, 'err.permission');
  assert.match(STRINGS['err.permission'], /Nearby devices/);
  assert.match(STRINGS['err.permission'], /Site settings/);
  assert.match(STRINGS['help.5'], /Site settings/);

  // genuinely unsupported texts keep the BRIEF §3.2 catch-all
  for (const text of ['Web Bluetooth API globally disabled.', 'Bluetooth Low Energy not available.',
    'Web Bluetooth is not supported on this platform. For a list of supported platforms see: https://goo.gl/J6ASzs']) {
    assert.equal((await chooserFailure('NotFoundError', text)).dev.lastErrorCode, 'unsupported', text);
  }
});

// ---------------------------------------------------------------- ble-5: Bluetooth off on Android

test('ble-5: Bluetooth off on Android ("Connection attempt failed.") stays gatt: no false bt-off, the loop goes on', async () => {
  const r = rig();
  await connect(r);
  r.dev.setRetryForever(true);
  r.p.connectError = { ...CONNECT_FAILED }; // Chrome on Android with the radio off: GATT_FAILURE at once
  r.p.drop();
  const droppedAt = r.clock.now();
  await r.clock.tick(3 * MIN);
  assert.equal(r.dev.state, 'reconnecting');
  assert.equal(r.dev.lastErrorCode, 'gatt');
  assert.ok(r.p.stats.connectAttempts.length > 15, 'still retrying');
  assert.ok(r.retries.every((x) => x.errorCode !== 'bt-off'));
  const v = pausedVariant({ bikeState: r.dev.state, canReconnect: r.dev.canReconnect, lastErrorCode: r.dev.lastErrorCode,
    pauseReason: 'disconnect', droppedAt, lastPedalAt: droppedAt - 5000, now: r.clock.now() });
  assert.equal(v.key, 'failing');
  // so the copy the rider sees there (and at home after Try again) asks to check Bluetooth
  for (const key of [v.line, ERROR_KEYS.gatt, ERROR_KEYS.timeout]) assert.match(STRINGS[key], /Check that Bluetooth is on/, key);
  r.p.connectError = null; // switched on again
  await r.clock.tick(11_000);
  assert.equal(r.dev.state, 'connected');
  await r.dev.disconnect();
  assertNoLeaks(r);
});

// ---------------------------------------------------------------- ble-6: forget()

test('ble-6: forget() disconnects and lets go of the device: info cleared, no Reconnect, the chooser next', async () => {
  const r = rig();
  await connect(r);
  r.p.notify(U.IBD, TEB1_68RPM);
  assert.equal(r.dev.info.name, 'Toputure TEB6');
  assert.equal(r.dev.capabilities.cadence, true);
  const infos = r.infos.length;
  await r.dev.forget();
  assert.equal(r.dev.state, 'disconnected');
  assert.equal(r.dev.canReconnect, false);
  assert.deepEqual([r.dev.info.id, r.dev.info.name, r.dev.info.protocol], [null, null, null]);
  assert.equal(r.dev.info.manufacturer, undefined, 'per-device data dropped');
  assert.equal(r.dev.capabilities.cadence, false);
  assert.equal(r.dev.lastDataAt, null);
  assert.deepEqual(r.dev.getGattTree(), []);
  assert.equal(r.infos.length, infos + 1, "'info' tells the views");
  assert.equal(r.infos.at(-1).info.name, null);
  assertNoLeaks(r);

  const home = offlineModel({ known: false, canReconnect: r.dev.canReconnect, errorCode: r.dev.lastErrorCode });
  assert.deepEqual(home.primary, { action: 'connect', key: 'bike.find', icon: 'bluetooth' });
  const attempts = r.p.stats.connectAttempts.length;
  assert.equal(await r.dev.reconnect(), false);
  assert.equal(r.p.stats.connectAttempts.length, attempts, 'a forgotten bike is never reconnected silently');

  await connect(r);
  assert.equal(r.bt.requests.length, 2, 'picked again in the chooser');
  assert.equal(r.dev.info.name, 'Toputure TEB6');
  await r.dev.disconnect();
  assertNoLeaks(r);
});

test('ble-6: forget() calls BluetoothDevice.forget() where the browser has it and ignores its failure', async () => {
  const r = rig();
  await connect(r);
  let calls = 0;
  r.p.device.forget = () => {
    calls++;
    return Promise.reject(new DOMException('Bluetooth permission has been blocked.', 'NetworkError'));
  };
  await r.dev.forget();
  assert.equal(calls, 1);
  assert.equal(r.dev.canReconnect, false);
  assert.ok(r.dev.getLog().some((e) => /BluetoothDevice\.forget\(\) failed/.test(e.text)));
  assertNoLeaks(r);

  const idle = rig();
  await idle.dev.forget(); // nothing held yet: harmless
  assert.equal(idle.dev.state, 'idle');
  assert.equal(idle.dev.canReconnect, false);
});

test('ble-6: forget() stops a running reconnect loop', async () => {
  const r = rig();
  await connect(r);
  r.p.connectFailMs = 0;
  r.p.sleep();
  await r.clock.tick(1_500);
  assert.equal(r.dev.state, 'reconnecting');
  await r.dev.forget();
  assert.equal(r.dev.state, 'disconnected');
  assert.equal(r.dev.canReconnect, false);
  assert.equal(r.dev.reconnectAttempt, 0);
  const attempts = r.p.stats.connectAttempts.length;
  await r.clock.tick(10 * MIN);
  assert.equal(r.p.stats.connectAttempts.length, attempts);
  assertNoLeaks(r);
});

test('ble-6: the app forgets the real bike even while the demo bike is the hub source', async () => {
  const r = rig();
  const hub = new BikeHub(r.dev);
  await connect(r, hub);
  await hub.disconnect();
  const sim = new SimulatedBike({
    setInterval: r.clock.setInterval, clearInterval: r.clock.clearInterval,
    setTimeout: r.clock.setTimeout, clearTimeout: r.clock.clearTimeout, now: r.clock.now, random: () => 0.5,
  });
  hub.use(sim); // the demo runs
  await r.dev.forget(); // ctx.forgetBike() acts on the real BikeConnection, not on hub.source
  hub.use(r.dev); // leaving the demo puts the real bike back
  assert.equal(hub.canReconnect, false, 'Leave demo does not bring back a one-tap Reconnect to the forgotten bike');
  assert.equal(hub.info.name, null);
  const attempts = r.p.stats.connectAttempts.length;
  assert.equal(await hub.reconnect(), false);
  assert.equal(r.p.stats.connectAttempts.length, attempts);
  await sim.disconnect();
  assertNoLeaks(r);
});

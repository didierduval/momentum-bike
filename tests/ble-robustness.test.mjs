// Adversarial regression tests for the browser BLE layer (js/ble/base.js, bike.js, hrm.js) on the fake
// link with realistic latencies (connect, discovery, every GATT operation): a drop at every moment of a
// setup in both event orders, overlapping timer-driven operations, manual-knob gating, essential
// subscriptions, the control-point answer window, cancelled advertisement waits, one owner per
// device and the user-gesture rule. Each test names the bug it pins down. Run: npm test.

import { test as nodeTest } from 'node:test';
import assert from 'node:assert/strict';
import {
  FakeBluetooth, FakeClock, U, MSG, hexOf, teb6Spec, teb5Spec, hrmSpec, fitshowSpec, ftmsControlPoint,
} from './fakes/fake-bluetooth.mjs';
import { BikeConnection } from '../js/ble/bike.js';
import { HeartRateMonitor } from '../js/ble/hrm.js';
import { BLE_TIMING } from '../js/ble/base.js';

const TEB1_68RPM = '64 02 da 06 88 00 66 01 55 00 00 00 00';
const TEB5_IBD_MAIN = '54 0b b6 03 4a 00 e8 3f 00 07 00 37 01 ff ff ff 00 95 0a';
const TEB5_FS_STATUS = '02 42 02 b6 03 14 25 00 00 4a 00 00 00 8e 03';
const MIN = 60_000;
const TEB5_RANGE = Object.freeze({ min: 1, max: 32, step: 1 });

/** Android-like timings: connect + MTU + discovery ~0.6 s, ~30 ms per GATT operation. */
const REALISTIC = Object.freeze({ connectLatencyMs: 600, discoveryLatencyMs: 15, opLatencyMs: 30 });

/** Fake timers make every test take milliseconds; a missing timeout fails instead of stalling. */
const test = (name, fn) => nodeTest(name, { timeout: 60_000 }, fn);

function rig({ spec = teb6Spec(), latency = REALISTIC, fake = {}, make = (o) => new BikeConnection(o) } = {}) {
  const clock = new FakeClock();
  const bt = new FakeBluetooth({ clock, ...fake });
  const p = bt.addPeripheral({ ...spec, ...latency });
  const dev = make(timers(bt, clock));
  const ev = { states: [], readings: [], errors: [] };
  dev.on('state', (s) => ev.states.push(s));
  dev.on('data', (d) => ev.readings.push(d));
  dev.on('error', (e) => ev.errors.push(e));
  return { clock, bt, p, dev, ev };
}

function timers(bt, clock) {
  return { bluetooth: bt, now: clock.now, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout };
}

/** Advance fake time in small steps until `promise` settles (GATT operations need time to pass). */
async function settle(r, promise, { step = 10, max = 5 * MIN } = {}) {
  let done = false;
  promise.then(() => { done = true; }, () => { done = true; });
  await r.clock.flush();
  for (let t = 0; !done && t < max; t += step) await r.clock.tick(step);
  assert.ok(done, 'promise never settled');
  return promise;
}

/** Advance fake time until predicate() holds. */
async function until(r, predicate, { step = 50, max = 10 * MIN } = {}) {
  for (let t = 0; !predicate() && t < max; t += step) await r.clock.tick(step);
  assert.ok(predicate(), `condition not reached (state ${r.dev.state}, lastError ${r.dev.lastError})`);
}

async function connect(r, opts) {
  const ok = await settle(r, r.bt.gesture(() => r.dev.connect(opts)));
  assert.equal(ok, true, `connect failed: ${r.dev.lastError}`);
  assert.equal(r.dev.state, 'connected');
}

function assertNoLeaks(r) {
  assert.equal(r.clock.pending, 0, 'timers left behind');
  assert.equal(r.p.device.listenerCount('gattserverdisconnected'), 0, 'device listener left');
  assert.equal(r.p.device.listenerCount('advertisementreceived'), 0, 'advertisement listener left');
  const listeners = r.p.pageCharacteristics.reduce((n, c) => n + c.listenerCount('characteristicvaluechanged'), 0);
  assert.equal(listeners, 0, 'characteristic listeners left');
  assert.equal(r.p.pendingOp, null, 'GATT operation left pending');
  assert.equal(r.p.connected, false, 'link left open');
}

/** The link is clean: no overlapping operation, listeners added before startNotifications(), no duplicates. */
function assertCleanLink(r) {
  assert.equal(r.p.stats.concurrencyErrors, 0, 'two GATT operations overlapped');
  assert.equal(r.p.stats.subscribeWithoutListener, 0, 'startNotifications() before the listener');
  for (const c of r.p.pageCharacteristics) {
    assert.ok(c.listenerCount('characteristicvaluechanged') <= 1, `duplicate listeners on ${c.uuid}`);
  }
}

/** Time from the tap to 'connected' for a spec (the window the sweeps below drop into). */
async function setupDuration(spec) {
  const r = rig({ spec });
  const t0 = r.clock.now();
  await connect(r);
  const ms = r.clock.now() - t0;
  await settle(r, r.dev.disconnect());
  return ms;
}

// ---------------------------------------------------------------- drops during a setup

test('drop at every moment of the first setup, both event orders: retried, never "unsupported" [regression]', async () => {
  // Bugs: an operation failing because the link died *before* 'gattserverdisconnected' was handled
  // was an ordinary error, so discovery found nothing -> SetupError "does not look like a supported
  // bike" (fatal, no retry), or the profile was cached half-read (no resistance control for good).
  const window = await setupDuration(teb5Spec());
  for (const order of ['ops-first', 'event-first']) {
    for (let at = 0; at <= window + 20; at += 10) {
      const label = `${order} drop at ${at} ms`;
      const r = rig({ spec: teb5Spec(ftmsControlPoint()) });
      const done = r.bt.gesture(() => r.dev.connect());
      await r.clock.tick(at);
      r.p.drop({ order });
      await r.clock.tick(0); // deliver the drop (event / failed operation)
      await settle(r, done);
      await until(r, () => r.dev.state === 'connected' && r.p.connected);
      assert.deepEqual(r.ev.errors, [], label);
      assert.ok(!r.ev.states.includes('error'), `${label}: ${r.ev.states}`);
      assert.deepEqual(r.dev.capabilities.resistanceControl, TEB5_RANGE, `${label}: complete profile`);
      assertCleanLink(r);
      const before = r.ev.readings.length;
      r.p.notify(U.IBD, TEB5_IBD_MAIN);
      assert.equal(r.ev.readings.length, before + 1, `${label}: exactly one reading per notification`);
      assert.equal(await settle(r, r.dev.setResistance(10)), true, label);
      await settle(r, r.dev.disconnect());
      assertNoLeaks(r);
    }
  }
});

test('drop at every moment of a reconnect attempt: the loop goes on, never fatal [regression]', async () => {
  const window = await setupDuration(teb5Spec());
  for (const order of ['ops-first', 'event-first']) {
    for (let at = 0; at <= window; at += 20) {
      const label = `${order} drop at ${at} ms into the reconnect`;
      const r = rig({ spec: teb5Spec(ftmsControlPoint()) });
      await connect(r);
      r.p.drop();
      await r.clock.tick(BLE_TIMING.reconnectDelays[0] + at); // the first reconnect attempt starts at +1 s
      r.p.drop({ order });
      await r.clock.tick(0);
      await until(r, () => r.dev.state === 'connected' && r.p.connected);
      assert.deepEqual(r.ev.errors, [], label);
      assert.ok(!r.ev.states.includes('error'), `${label}: ${r.ev.states}`);
      assert.equal(r.dev.lastError, null, label);
      assert.deepEqual(r.dev.capabilities.resistanceControl, TEB5_RANGE, label);
      assertCleanLink(r);
      await settle(r, r.dev.disconnect());
      assertNoLeaks(r);
    }
  }
});

test('HRM: drop at every moment of the setup is retried too', async () => {
  const make = (o) => new HeartRateMonitor(o);
  for (let at = 600; at <= 760; at += 10) {
    const r = rig({ spec: hrmSpec(), make });
    const done = r.bt.gesture(() => r.dev.connect());
    await r.clock.tick(at);
    r.p.drop();
    await r.clock.tick(0);
    await settle(r, done);
    await until(r, () => r.dev.state === 'connected' && r.p.connected);
    assert.deepEqual(r.ev.errors, [], `drop at ${at} ms`);
    assertCleanLink(r);
    await settle(r, r.dev.disconnect());
    assertNoLeaks(r);
  }
});

test('a profile read that fails while the link stays up is read again on the next link [regression]', async () => {
  const r = rig({ spec: teb5Spec() });
  r.p.fail(U.FEATURE, 'read'); // Android: "GATT operation failed for unknown reason"
  await connect(r);
  assert.equal(r.dev.capabilities.resistanceControl, null, 'no feature bits on this link');
  r.p.drop();
  await r.clock.tick(0);
  await until(r, () => r.dev.state === 'connected' && r.p.connected);
  assert.deepEqual(r.dev.capabilities.resistanceControl, TEB5_RANGE, 'the partial profile was not kept');
  await settle(r, r.dev.disconnect());
  assertNoLeaks(r);
});

test('a link lost while the "info" listeners run never leaves the state stuck [regression]', async () => {
  // Bug: #online() returned false without a state change: 'connecting' (or 'reconnecting' with no
  // loop left) forever.
  const r = rig({ latency: {} });
  let drops = 2; // once in the chooser flow, once in the reconnect loop
  r.dev.on('info', () => {
    if (drops > 0 && r.dev.state !== 'connected') {
      drops--;
      r.p.device.gatt.disconnect(); // the link goes away right between setup and 'connected'
    }
  });
  await settle(r, r.bt.gesture(() => r.dev.connect()));
  await until(r, () => r.dev.state === 'connected' && r.p.connected);
  assert.equal(drops, 0);
  assert.deepEqual(r.ev.states.filter((s, i, a) => s !== a[i - 1]),
    ['requesting', 'connecting', 'reconnecting', 'connected']);
  assert.deepEqual(r.ev.errors, []);
  await settle(r, r.dev.disconnect());
  assertNoLeaks(r);
});

// ---------------------------------------------------------------- essential subscriptions

test('a timed-out main data subscription is tried again on the next link [regression]', async () => {
  // Bug: one timeout made 2AD2 "suspect" for the device: the retry switched the TEB6 to the FitShow
  // UART, and a bike without FitShow was declared "not a supported bike" (fatal).
  const r = rig();
  r.p.hang(U.IBD, 'subscribe', 1);
  await connect(r);
  assert.equal(r.dev.info.protocol, 'ftms');
  assert.ok(r.p.isSubscribed(U.IBD));
  r.p.notify(U.IBD, TEB1_68RPM);
  assert.equal(r.ev.readings.at(-1).cadence, 68);
  await settle(r, r.dev.disconnect());
  assertNoLeaks(r);

  const spec = teb6Spec();
  delete spec.services[U.FITSHOW];
  const bare = rig({ spec });
  bare.p.hang(U.IBD, 'subscribe', 1);
  await connect(bare);
  assert.equal(bare.dev.info.protocol, 'ftms');
  assert.deepEqual(bare.ev.errors, []);
  await settle(bare, bare.dev.disconnect());

  const hrm = rig({ spec: hrmSpec(), make: (o) => new HeartRateMonitor(o) });
  hrm.p.hang(U.HR, 'subscribe', 1);
  await connect(hrm);
  hrm.p.notify(U.HR, '00 48');
  assert.equal(hrm.ev.readings.at(-1).heartRate, 72);
  await settle(hrm, hrm.dev.disconnect());
  assertNoLeaks(hrm);
});

// ---------------------------------------------------------------- control gating and the control point

/** A TEB6 whose FitShow-family module exposes the TEB5's full FTMS set (2ACC targets, 2AD6, 2AD9). */
function teb6WithControlPoint(cp, overrides = {}) {
  const base = teb6Spec(overrides);
  return { ...base, services: { ...base.services, [U.FTMS]: { ...teb5Spec(cp).services[U.FTMS] } } };
}

test('TEB6 is a manual knob: no control even with a working-looking control point [regression]', async () => {
  // Bug: control was offered (and Request Control + Start sent after 15 s of silence) whenever the
  // module declared it; research: the TEB6 knob is mechanical, no command has any effect.
  for (const name of ['Toputure TEB6', 'FS-A1B2C3' /* matched by its DIS model "TEB6" */]) {
    const cp = ftmsControlPoint();
    const r = rig({ spec: teb6WithControlPoint(cp, { name }) });
    await connect(r);
    const caps = r.dev.capabilities;
    assert.equal(caps.resistanceControl, null, name);
    assert.equal(caps.powerControl, null, name);
    assert.equal(caps.simulation, false, name);
    assert.equal(r.dev.info.quirks.manualResistance, true, name);
    const calls = [
      () => r.dev.setResistance(5), () => r.dev.setTargetPower(120), () => r.dev.setSimulation({ grade: 3 }),
      () => r.dev.startWorkout(), () => r.dev.pauseWorkout(), () => r.dev.stopWorkout(),
    ];
    for (const call of calls) assert.equal(await settle(r, call()), false, name);
    await r.clock.tick(MIN); // the FTMS-silence fallback must not send the start sequence either
    assert.deepEqual(r.p.writesTo(U.CP), [], `${name}: nothing written to the control point`);
    assert.equal(r.p.isSubscribed(U.CP), false, name);
    assert.ok(r.dev.getLog().some((e) => /manual knob/.test(e.text)), name);
    await settle(r, r.dev.disconnect());
    assertNoLeaks(r);
  }
});

test('control point: the answer window opens after the write, not while it is queued [regression]', async () => {
  // Bug: the 5 s window started before the write was queued; a slow write (congested link) plus a
  // server that answers once the brake moved timed out, and two of those disabled control for good.
  const cp = ftmsControlPoint({ replyDelayMs: 2_500 });
  const spec = teb5Spec(cp);
  spec.services[U.FTMS][U.CP].latencyMs = 3_000;
  const r = rig({ spec });
  await connect(r);
  assert.equal(await settle(r, r.dev.setResistance(10)), true);
  assert.equal(await settle(r, r.dev.setResistance(12)), true);
  assert.deepEqual(r.p.writesTo(U.CP), ['00', '04 64 00', '04 78 00']);
  assert.deepEqual(r.dev.capabilities.resistanceControl, TEB5_RANGE, 'control still enabled');
  assert.equal(cp.state.level, 12);
  await settle(r, r.dev.disconnect());
  assertNoLeaks(r);
});

test('control: commands queued behind the one that disabled a silent control point are not sent [regression]', async () => {
  const cp = ftmsControlPoint({ silent: true });
  const r = rig({ spec: teb5Spec(cp) });
  await connect(r);
  const results = await settle(r, Promise.all([
    r.dev.setResistance(3), r.dev.setResistance(4), r.dev.setResistance(5), r.dev.startWorkout(),
  ]));
  assert.deepEqual(results, [false, false, false, false]);
  assert.deepEqual(r.p.writesTo(U.CP), ['00', '00'], 'two unanswered Request Control, then nothing');
  assert.equal(r.dev.capabilities.resistanceControl, null);
  assert.equal(r.dev.state, 'connected');
  await settle(r, r.dev.disconnect());
  assertNoLeaks(r);
});

// ---------------------------------------------------------------- overlapping operations

test('realistic latency: polls, health checks, commands, notifications and a drop never overlap', async () => {
  const cp = ftmsControlPoint();
  const spec = teb5Spec(cp);
  spec.services[U.BATTERY] = { [U.BATTERY_LEVEL]: { props: ['read', 'notify'], value: [80] } };
  const r = rig({ spec, latency: { connectLatencyMs: 800, discoveryLatencyMs: 20, opLatencyMs: 45 } });
  await connect(r);
  await r.clock.tick(15_500); // FTMS silent: FitShow polls every 200 ms from now on
  assert.ok(r.p.writesTo(U.FFF2).length > 0, 'polling');
  const results = [];
  for (let i = 0; i < 40; i++) {
    await r.clock.tick(97); // odd steps: commands land in the middle of polls
    results.push(r.dev.setResistance(1 + (i % 30)));
    if (i % 7 === 0) results.push(r.dev.startWorkout());
    if (i % 5 === 0) r.p.notify(U.BATTERY_LEVEL, [80 - i]);
    if (i === 20) r.p.drop({ order: 'event-first' });
  }
  await settle(r, Promise.all(results));
  await until(r, () => r.dev.state === 'connected' && r.p.connected);
  await r.clock.tick(2 * MIN); // FTMS silent again: polls, then 30 s watchdog health checks
  assert.ok(r.dev.getLog().some((e) => /checking the link/.test(e.text)), 'health checks ran');
  assert.equal(await settle(r, r.dev.setTargetPower(150)), true);
  assertCleanLink(r);
  assert.deepEqual(r.ev.errors, []);
  await settle(r, r.dev.disconnect());
  assertNoLeaks(r);
});

test('FTMS silent: the FitShow fallback keeps polling while the console answers [regression]', async () => {
  // Bug: the fallback stopped after 60 s even while FitShow data flowed, so the data stopped too.
  const spec = teb6Spec();
  spec.services[U.FITSHOW] = {
    [U.FFF1]: { props: ['notify'] },
    [U.FFF2]: {
      props: ['writeWithoutResponse'],
      onWrite: (bytes, ctx) => { if (hexOf(bytes) === '02 42 42 03') ctx.notify(U.FFF1, TEB5_FS_STATUS); },
    },
  };
  const r = rig({ spec });
  await connect(r);
  await r.clock.tick(3 * MIN);
  const polls = r.p.writesTo(U.FFF2).length;
  await r.clock.tick(10_000);
  assert.ok(r.p.writesTo(U.FFF2).length > polls, 'still polling after 3 minutes');
  assert.ok(r.ev.readings.at(-1).at > r.clock.now() - 1_000, 'data still flowing');
  assert.equal(r.ev.readings.at(-1).cadence, 37);
  r.p.notify(U.IBD, TEB1_68RPM); // FTMS speaks: the fallback stops
  const after = r.p.writesTo(U.FFF2).length;
  await r.clock.tick(5_000);
  assert.ok(r.p.writesTo(U.FFF2).length <= after + 1, 'polling stopped once FTMS data arrived');
  assertCleanLink(r);
  await settle(r, r.dev.disconnect());
  assertNoLeaks(r);
});

// ---------------------------------------------------------------- flows, ownership, chooser

test('reconnectKnown: disconnect() or connect() stop a pending advertisement wait at once [regression]', async () => {
  // Bug: the watchAdvertisements() scan, its listener and 10 s timer outlived disconnect().
  const r = rig({ fake: { getDevices: true, watchAdvertisements: true }, latency: {} });
  await connect(r);
  const id = r.dev.info.id;
  await settle(r, r.dev.disconnect());
  r.p.sleep();
  const silent = r.dev.reconnectKnown(id);
  await r.clock.tick(100);
  assert.equal(r.p.device.watchingAdvertisements, true);
  await r.dev.disconnect();
  assert.equal(await silent, false);
  assert.equal(r.p.device.watchingAdvertisements, false, 'scan stopped by disconnect()');
  assertNoLeaks(r);

  const again = r.dev.reconnectKnown(id);
  await r.clock.tick(100);
  r.bt.chooser = () => null; // the tap opens the chooser; nothing picked
  assert.equal(await r.bt.gesture(() => r.dev.connect()), false);
  assert.equal(await again, false);
  assert.equal(r.p.device.watchingAdvertisements, false, 'scan stopped by connect()');
  assertNoLeaks(r);
});

test('one owner per device: the strap object cannot take the connected bike [regression]', async () => {
  // Bug: picking the bike in the HRM chooser ("show all devices") gave one Android link two GATT
  // queues, and hrm.disconnect() closed the bike's link.
  const r = rig({ spec: teb5Spec() }); // the TEB5 module has 0x180D
  await connect(r);
  const hrm = new HeartRateMonitor(timers(r.bt, r.clock));
  r.bt.chooser = () => r.p.device;
  assert.equal(await settle(r, r.bt.gesture(() => hrm.connect({ acceptAll: true }))), false);
  assert.equal(hrm.state, 'error');
  assert.match(hrm.lastError, /already connected as the bike/);
  assert.equal(r.dev.state, 'connected', 'the bike link is untouched');
  await settle(r, hrm.disconnect());
  assert.equal(r.p.connected, true, "hrm.disconnect() did not close the bike's link");
  await settle(r, r.dev.disconnect());
  assert.equal(await settle(r, r.bt.gesture(() => hrm.connect({ acceptAll: true }))), true, 'free once released');
  await settle(r, hrm.disconnect());
  assertCleanLink(r);
});

test('requestDevice() needs the tap: no gesture -> blocked; reconnect paths never open the chooser', async () => {
  const r = rig({ latency: {} });
  assert.equal(await settle(r, r.dev.connect()), false);
  assert.equal(r.dev.state, 'error');
  assert.match(r.dev.lastError, /blocked: Must be handling a user gesture/);
  await connect(r);
  r.p.sleep();
  await r.clock.tick(3 * MIN);
  r.p.wake();
  await until(r, () => r.dev.state === 'connected' && r.p.connected);
  await settle(r, r.dev.disconnect());
  assert.equal(await settle(r, r.dev.reconnectKnown(r.dev.info.id)), true);
  assert.equal(r.bt.requests.length, 1, 'only the tapped connect() opened the chooser');
  await settle(r, r.dev.disconnect());
  assertNoLeaks(r);
});

test('chooser filters list a FitShow-only console with an unexpected name', async () => {
  const r = rig({ spec: fitshowSpec(), latency: {} });
  await connect(r); // filters, not "show all devices"
  assert.equal(r.dev.info.protocol, 'fitshow');
  await settle(r, r.dev.disconnect());
  assertNoLeaks(r);
});

test('lastError is readable: no doubled full stops from Blink messages', async () => {
  const r = rig({ latency: {} });
  r.p.awake = false;
  r.p.connectFailMs = 0;
  r.bt.chooser = () => r.p.device;
  assert.equal(await settle(r, r.bt.gesture(() => r.dev.connect())), false);
  assert.match(r.dev.lastError, /^Could not connect to Toputure TEB6: NetworkError: Connection Error: Connection attempt failed\. Wake/);
  assert.doesNotMatch(r.dev.lastError, /\.\./);
  assert.equal(r.ev.errors.length, 1);
  assertNoLeaks(r);
});

test('fake fidelity: a drop fails the in-flight operation and fires the event in either order', async () => {
  for (const order of ['ops-first', 'event-first']) {
    const clock = new FakeClock();
    const bt = new FakeBluetooth({ clock });
    const p = bt.addPeripheral({ ...teb6Spec(), opLatencyMs: 50 });
    const device = await bt.gesture(() => bt.requestDevice({ filters: [{ namePrefix: 'Toputure' }], optionalServices: [U.BATTERY] }));
    const connecting = device.gatt.connect();
    await clock.tick(0);
    await connecting;
    const [battery] = await (await device.gatt.getPrimaryService(U.BATTERY)).getCharacteristics();
    const seen = [];
    device.addEventListener('gattserverdisconnected', () => seen.push(`event connected=${device.gatt.connected}`));
    const read = battery.readValue().then(() => seen.push('read ok'), (e) => seen.push(`read ${e.name}`));
    await clock.tick(10);
    p.drop({ order });
    assert.equal(device.gatt.connected, true, 'the page learns about the drop later');
    await clock.tick(0);
    await read;
    assert.deepEqual(seen, order === 'ops-first'
      ? ['read NetworkError', 'event connected=false'] : ['event connected=false', 'read NetworkError']);
    await assert.rejects(battery.readValue(), { name: 'NetworkError', message: MSG.disconnected });
  }
});

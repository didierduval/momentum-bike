// Integration tests for the browser-side BLE layer (js/ble/base.js, bike.js, hrm.js, hub.js) against
// tests/fakes/fake-bluetooth.mjs, all on fake timers: TEB6-like and TEB5-like bikes end-to-end,
// console-sleep reconnects, user disconnect, the 5-minute give-up, hung GATT operations, silent
// reconnects, other protocols, the heart-rate strap and BikeHub source swaps. Most tests end with
// a leak check (listeners, timers). Run: npm test.

import { test as nodeTest } from 'node:test';
import assert from 'node:assert/strict';
import {
  FakeBluetooth, FakeClock, U, MSG, teb6Spec, teb5Spec, hrmSpec, cscSpec, cpsSpec, fitshowSpec, ftmsControlPoint,
} from './fakes/fake-bluetooth.mjs';
import { BikeConnection } from '../js/ble/bike.js';
import { HeartRateMonitor } from '../js/ble/hrm.js';
import { BikeHub } from '../js/ble/hub.js';
import { BLE_TIMING } from '../js/ble/base.js';
import { SimulatedBike } from '../js/ble/sim.js';
import { SVC, OPTIONAL_SERVICES, BIKE_NAME_PREFIXES } from '../js/ble/uuids.js';

// Real frames from the research logs (QZ debug logs; see tests/protocols.test.mjs)
const TEB1_68RPM = '64 02 da 06 88 00 66 01 55 00 00 00 00'; // 13 bytes for 11 declared, resistance 358
const TEB5_IBD_MAIN = '54 0b b6 03 4a 00 e8 3f 00 07 00 37 01 ff ff ff 00 95 0a';
const TEB5_IBD_RES = '21 00 14 00';
const TEB5_CTD_MAIN = '0c 29 00 b6 03 e8 3f 00 25 00 25 00 07 00 00 95 0a';
const TEB5_FS_STATUS = '02 42 02 b6 03 14 25 00 00 4a 00 00 00 8e 03';
const TEB5_FS_DATA = '02 43 01 95 0a 64 86 28 0c dd 0e c8 03';
// 2AD2 flags 0x0244: speed, cadence, power, heart rate (grip HR in the FTMS field)
const IBD_HR80 = '44 02 b6 03 4a 00 07 00 50';

const MIN = 60_000;

/** Tests run on fake timers and take milliseconds: a hang (missing timeout) fails instead of stalling. */
const test = (name, fn) => nodeTest(name, { timeout: 10_000 }, fn);
const READING_KEYS = new Set(['source', 'at', 'first', 'power', 'cadence', 'speed', 'distance', 'energy',
  'resistance', 'heartRate', 'elapsed', 'met', 'rr', 'hrContact']);   // hrContact: 1.2 grip release (D19)

/** A fake bluetooth + clock + one peripheral, and a connection object recording its events. */
function rig({ spec = teb6Spec(), fake = {}, make = (opts) => new BikeConnection(opts) } = {}) {
  const clock = new FakeClock();
  const bt = new FakeBluetooth({ clock, ...fake });
  const p = bt.addPeripheral(spec);
  const dev = make({ bluetooth: bt, now: clock.now, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout });
  return { clock, bt, p, dev, ...record(dev) };
}

function record(src) {
  const ev = { states: [], readings: [], infos: [], errors: [], statuses: [] };
  src.on('state', (s) => ev.states.push(s));
  src.on('data', (r) => ev.readings.push(r));
  src.on('info', (i) => ev.infos.push(i));
  src.on('error', (e) => ev.errors.push(e));
  src.on('machine-status', (s) => ev.statuses.push(s));
  return ev;
}

async function connect(r, opts) {
  const done = r.bt.gesture(() => r.dev.connect(opts)); // a tap: requestDevice() needs user activation
  await r.clock.tick(0);
  assert.equal(await done, true, `connect failed: ${r.dev.lastError}`);
  assert.equal(r.dev.state, 'connected');
}

/**
 * Reading without its timestamp and its `first` flag (v2, checked in tests/ble-v2.test.mjs), after
 * checking its shape (no NaN/undefined, known keys only, first only ever true).
 */
function strip(reading) {
  assert.ok(reading.source === 'bike' || reading.source === 'hrm');
  assert.ok(Number.isFinite(reading.at));
  for (const [key, value] of Object.entries(reading)) {
    assert.ok(READING_KEYS.has(key), `unexpected key ${key}`);
    if (key === 'rr') assert.ok(value.length && value.every(Number.isFinite));
    else if (key === 'first') assert.equal(value, true);
    else if (key !== 'source') assert.ok(Number.isFinite(value), `${key} = ${value}`);
  }
  const { at, first, ...rest } = reading;
  return rest;
}

function charListeners(p) {
  return p.pageCharacteristics.reduce((n, c) => n + c.listenerCount('characteristicvaluechanged'), 0);
}

function assertNoLeaks(r) {
  assert.equal(r.clock.pending, 0, 'timers left behind');
  assert.equal(r.p.device.listenerCount('gattserverdisconnected'), 0, 'device listener left');
  assert.equal(r.p.device.listenerCount('advertisementreceived'), 0, 'advertisement listener left');
  assert.equal(charListeners(r.p), 0, 'characteristic listeners left');
  assert.equal(r.p.pendingOp, null, 'GATT operation left pending');
  assert.equal(r.p.connected, false, 'link left open');
}

// ---------------------------------------------------------------- the fake itself

test('fake: requestDevice validates options like Chrome', async () => {
  const bt = new FakeBluetooth();
  bt.addPeripheral(teb6Spec());
  const req = (options) => bt.gesture(() => bt.requestDevice(options));
  await assert.rejects(bt.requestDevice({ filters: [{ namePrefix: 'Toputure' }] }),
    { name: 'SecurityError', message: MSG.noGesture }, 'no transient user activation');
  await assert.rejects(req({ filters: [{ services: [U.FTMS] }], acceptAllDevices: true }), TypeError);
  await assert.rejects(req({}), TypeError);
  await assert.rejects(req({ filters: [] }), TypeError);
  await assert.rejects(req({ filters: [{}] }), TypeError);
  await assert.rejects(req({ filters: [{ services: ['0x1826'] }] }), TypeError);
  await assert.rejects(req({ filters: [{ services: [U.FTMS.toUpperCase()] }] }), TypeError);
  await assert.rejects(req({ filters: [{ services: [0x1812] }] }), { name: 'SecurityError' });
  await assert.rejects(req({ filters: [{ namePrefix: 'TEB' }] }), { name: 'NotFoundError', message: MSG.cancelled });
  await assert.rejects(req({ filters: [{ namePrefix: 'toputure' }] }), { name: 'NotFoundError' }); // case-sensitive
  const device = await req({ filters: [{ namePrefix: 'Toputure' }] });
  assert.equal(device.name, 'Toputure TEB6');
});

test('fake: only requested services are accessible, blocklisted ones never', async () => {
  const bt = new FakeBluetooth();
  bt.addPeripheral(teb6Spec());
  const device = await bt.gesture(() => bt.requestDevice({ filters: [{ services: [U.FTMS] }], optionalServices: [U.DIS] }));
  const server = await device.gatt.connect();
  const services = await server.getPrimaryServices();
  assert.deepEqual(services.map((s) => s.uuid).sort(), [U.FTMS, U.DIS].sort());
  await assert.rejects(server.getPrimaryService(U.HRS), { name: 'SecurityError' });
  await assert.rejects(server.getPrimaryService(U.FITSHOW), { name: 'SecurityError' });
  const dis = await server.getPrimaryService(U.DIS);
  const chars = await dis.getCharacteristics();
  assert.ok(!chars.some((c) => c.uuid === U.SERIAL), 'Serial Number 0x2A25 is blocklisted');
  await assert.rejects(dis.getCharacteristic(U.SERIAL), { name: 'SecurityError' });
});

test('fake: concurrent GATT operations are rejected and dead handles fail', async () => {
  const bt = new FakeBluetooth();
  const p = bt.addPeripheral(teb6Spec());
  const device = await bt.gesture(() => bt.requestDevice({ acceptAllDevices: true, optionalServices: [U.DIS, U.BATTERY] }));
  const server = await device.gatt.connect();
  const dis = await server.getPrimaryService(U.DIS);
  const [manufacturer, model] = await Promise.all([dis.getCharacteristic(U.MANUFACTURER), dis.getCharacteristic(U.MODEL)]);
  const results = await Promise.allSettled([manufacturer.readValue(), model.readValue(), manufacturer.readValue()]);
  assert.equal(results[0].status, 'fulfilled');
  assert.equal(results[1].reason.name, 'NotSupportedError'); // another characteristic busy
  assert.equal(results[2].reason.name, 'NetworkError'); // same characteristic busy
  assert.equal(p.stats.concurrencyErrors, 2);
  device.gatt.disconnect();
  await assert.rejects(manufacturer.readValue(), { name: 'NetworkError' });
  await device.gatt.connect();
  await assert.rejects(manufacturer.readValue(), { name: 'InvalidStateError' }); // re-fetch after reconnect
});

// ---------------------------------------------------------------- TEB6

test('TEB6: chooser filters, discovery, readings from trailing-byte frames, bike HR preferred', async () => {
  const r = rig();
  await connect(r);
  const req = r.bt.requests[0];
  assert.deepEqual(req.filters.slice(0, 4),
    [{ services: [SVC.FTMS] }, { services: [SVC.CPS] }, { services: [SVC.CSC] }, { services: [SVC.FITSHOW] }]);
  assert.deepEqual(req.filters.slice(4).map((f) => f.namePrefix), [...BIKE_NAME_PREFIXES]);
  assert.deepEqual(req.optionalServices, [...OPTIONAL_SERVICES]);
  assert.deepEqual(r.states, ['requesting', 'connecting', 'connected']);

  const { info, capabilities } = r.infos.at(-1);
  assert.deepEqual(info, {
    id: r.p.device.id, name: 'Toputure TEB6', protocol: 'ftms', manufacturer: 'FitShow', model: 'TEB6',
    firmware: 'V1.0.3', battery: 87, quirks: { manualResistance: true, untrustedPower: true },
  });
  assert.equal(capabilities.resistanceControl, null);
  assert.equal(capabilities.powerControl, null);
  assert.equal(capabilities.simulation, false);
  assert.equal(capabilities.heartRate, true); // the bike's own 0x180D
  for (const uuid of [U.IBD, U.HR, U.FFF1, U.BATTERY_LEVEL]) assert.ok(r.p.isSubscribed(uuid), uuid);

  assert.ok(r.p.notify(U.IBD, TEB1_68RPM));
  assert.deepEqual(strip(r.readings.at(-1)), { source: 'bike', speed: 17.54, cadence: 68, power: 85 }); // 358 dropped
  assert.equal(r.dev.capabilities.power, true, 'power learned from data');
  assert.equal(r.dev.capabilities.resistance, false, 'junk resistance is not a capability');

  r.p.notify(U.HR, '00 48');
  assert.deepEqual(strip(r.readings.at(-1)), { source: 'bike', heartRate: 72 });
  r.p.notify(U.IBD, IBD_HR80);
  assert.equal(r.readings.at(-1).heartRate, undefined, 'fresh 0x180D HR wins over the FTMS field');
  await r.clock.tick(6000);
  r.p.notify(U.IBD, IBD_HR80);
  assert.equal(r.readings.at(-1).heartRate, 80, 'stale 0x180D: FTMS HR passes');
  const before = r.readings.length;
  r.p.notify(U.HR, '00 00'); // grips released
  assert.deepEqual(strip(r.readings.at(-1)), { source: 'bike', hrContact: 0 },
    '1.2 (D19): HR 0 is never emitted as a value; the release goes out once as hrContact 0');
  r.p.notify(U.HR, '00 00');
  r.p.notify(U.HR, '00 00');
  assert.equal(r.readings.length, before + 1, 'the zeros that follow are not data');
  r.p.notify(U.HR, '00 4b');
  assert.deepEqual(strip(r.readings.at(-1)), { source: 'bike', heartRate: 75 });
  r.p.notify(U.HR, '00 00');
  assert.deepEqual(strip(r.readings.at(-1)), { source: 'bike', hrContact: 0 }, 'each new release once again');

  r.p.notify(U.BATTERY_LEVEL, [86]);
  assert.equal(r.infos.at(-1).info.battery, 86);
  assert.equal(r.p.writes.length, 0, 'nothing is ever written to a streaming TEB6');
  assert.equal(r.p.stats.concurrencyErrors, 0);

  const tree = r.dev.getGattTree();
  assert.deepEqual(tree.find((s) => s.uuid === SVC.FTMS).characteristics, [
    { uuid: U.IBD, name: 'Indoor Bike Data', properties: ['notify'] },
  ]);
  const rx = r.dev.getLog().find((e) => e.kind === 'rx' && e.uuid === U.IBD);
  assert.equal(rx.hex, TEB1_68RPM);
  assert.match(rx.text, /68 rpm.*ignored resistance 358.*\+2 undeclared bytes/);

  assert.equal(await r.dev.setResistance(8), false);
  assert.equal(await r.dev.startWorkout(), false);
  await r.dev.disconnect();
  assert.equal(r.dev.state, 'disconnected');
  assertNoLeaks(r);
});

test('1.2 (D19): the grip release only from 0x2A37 — contact bit off or 0 bpm — and only after a value', async () => {
  const r = rig();
  await connect(r);
  const n0 = r.readings.length;
  r.p.notify(U.HR, '00 00');   // released before any value
  r.p.notify(U.HR, '04 00');   // contact supported, not detected, still no value
  assert.equal(r.readings.length, n0, 'no release before a first value');
  r.p.notify(U.HR, '06 5a');   // contact detected, 90 bpm
  assert.deepEqual(strip(r.readings.at(-1)), { source: 'bike', heartRate: 90 });
  r.p.notify(U.HR, '04 5a');   // contact bit off: the value is not a reading, the grips were let go
  assert.deepEqual(strip(r.readings.at(-1)), { source: 'bike', hrContact: 0 });
  await r.clock.tick(6000);        // no fresh 0x180D value: the FTMS HR field counts again
  r.p.notify(U.IBD, IBD_HR80);
  assert.equal(r.readings.at(-1).heartRate, 80);
  r.p.notify(U.IBD, IBD_HR80.replace(/50$/, '00'));   // the FTMS field at 0
  const last = r.readings.at(-1);
  assert.equal(last.heartRate, undefined);
  assert.equal(last.hrContact, undefined, 'an FTMS 0 is never a release (some modules keep it at 0)');
});

test('TEB6: silent FTMS -> read-only FitShow polls fill in, stop when FTMS data arrives', async () => {
  const r = rig();
  await connect(r);
  await r.clock.tick(14_000);
  assert.equal(r.p.writes.length, 0);
  assert.ok(r.dev.getLog().some((e) => /pedal a few strokes/.test(e.text)));
  await r.clock.tick(1_000);
  await r.clock.tick(450);
  assert.deepEqual(r.p.writesTo(U.FFF2).slice(0, 3), ['02 42 42 03', '02 43 01 42 03', '02 42 42 03']);
  assert.ok(r.p.writes.every((w) => w.withResponse === false));

  r.p.notify(U.FFF1, TEB5_FS_STATUS); // FTMS silent: FitShow instantaneous values are used
  assert.deepEqual(strip(r.readings.at(-1)), { source: 'bike', speed: 9.5, resistance: 20, cadence: 37, power: 7.4 });
  r.p.notify(U.FFF1, TEB5_FS_DATA); // console counters are not mixed in from FitShow
  assert.equal(r.readings.length, 1);

  r.p.notify(U.IBD, TEB1_68RPM);
  const polls = r.p.writes.length;
  await r.clock.tick(2_000);
  assert.equal(r.p.writes.length, polls, 'polling stopped once FTMS spoke');
  const before = r.readings.length;
  r.p.notify(U.FFF1, TEB5_FS_STATUS);
  assert.equal(r.readings.length, before, 'FitShow ignored while FTMS is fresh');
  await r.dev.disconnect();
  assertNoLeaks(r);
});

// ---------------------------------------------------------------- TEB5 (working control point)

test('TEB5: 2ACE ignored, split records emitted at once, lazy Request Control, re-request after loss', async () => {
  const cp = ftmsControlPoint();
  const r = rig({ spec: teb5Spec(cp) });
  await connect(r);
  const caps = r.dev.capabilities;
  assert.deepEqual(caps.resistanceControl, { min: 1, max: 32, step: 1 });
  assert.deepEqual(caps.powerControl, { min: 0, max: 800, step: 1 });
  assert.equal(caps.simulation, true);
  assert.equal(caps.cadence && caps.distance && caps.energy && caps.power && caps.resistance, true, 'declared by 2ACC');
  assert.deepEqual(r.dev.info.quirks, { manualResistance: false, untrustedPower: true });
  assert.equal(r.p.isSubscribed(U.CTD), false, '2ACE ignored while 2AD2 exists');
  assert.equal(r.p.isSubscribed(U.CP), false, 'control point indications enabled lazily');
  assert.ok(r.p.isSubscribed(U.STATUS) && r.p.isSubscribed(U.TRAINING));
  assert.equal(r.p.notify(U.CTD, TEB5_CTD_MAIN), false);

  r.p.notify(U.IBD, TEB5_IBD_RES); // More Data packet: emitted at once, not merged
  assert.deepEqual(strip(r.readings.at(-1)), { source: 'bike', resistance: 20 });
  r.p.notify(U.IBD, TEB5_IBD_MAIN);
  assert.deepEqual(strip(r.readings.at(-1)),
    { source: 'bike', speed: 9.5, cadence: 37, distance: 16360, power: 7, energy: 311, elapsed: 2709 });

  assert.equal(await r.dev.setResistance(10), true);
  assert.deepEqual(r.p.writesTo(U.CP), ['00', '04 64 00']); // int16 x10 first on a 32-level range
  assert.ok(r.p.isSubscribed(U.CP));
  await r.clock.tick(0);
  assert.deepEqual(r.statuses.at(-1), { code: 7, name: 'targetResistanceLevelChanged', targetResistance: 10 });
  assert.equal(await r.dev.setTargetPower(150), true);
  assert.deepEqual(r.p.writesTo(U.CP).slice(2), ['05 96 00'], 'control is kept: no second Request Control');
  assert.equal(await r.dev.setResistance(99), true, 'clamped to the range');
  assert.equal(r.p.writesTo(U.CP).at(-1), '04 40 01');

  r.p.notify(U.STATUS, [0xff]); // control permission lost (status 0xFF)
  cp.state.control = false;
  assert.equal(await r.dev.setResistance(12), true);
  assert.deepEqual(r.p.writesTo(U.CP).slice(-2), ['00', '04 78 00']);

  cp.state.control = false; // taken over silently: 80 04 05, then Request Control and one retry
  assert.equal(await r.dev.setResistance(5), true);
  assert.deepEqual(r.p.writesTo(U.CP).slice(-3), ['04 32 00', '00', '04 32 00']);

  assert.equal(await r.dev.setSimulation({ grade: 5 }), true);
  assert.equal(r.p.writesTo(U.CP).at(-1), '11 00 00 f4 01 28 33');
  assert.equal(await r.dev.startWorkout(), true);
  assert.equal(await r.dev.pauseWorkout(), true);
  assert.equal(await r.dev.stopWorkout(), true);
  assert.deepEqual(r.p.writesTo(U.CP).slice(-3), ['07', '08 02', '08 01']);
  await r.clock.tick(0);
  assert.deepEqual(r.statuses.at(-1), { code: 2, name: 'stoppedOrPausedByUser', control: 'stop' });
  const writes = r.p.writes.length;
  assert.equal(await r.dev.setResistance('abc'), false);
  assert.equal(r.p.writes.length, writes);
  assert.equal(r.p.stats.concurrencyErrors, 0);
  await r.dev.disconnect();
  assertNoLeaks(r);
});

test('control: concurrent commands are serialized; a silent control point is disabled', async () => {
  const cp = ftmsControlPoint();
  const r = rig({ spec: teb5Spec(cp) });
  await connect(r);
  const results = await Promise.all([r.dev.setResistance(3), r.dev.setTargetPower(100), r.dev.setResistance(4)]);
  assert.deepEqual(results, [true, true, true]);
  assert.deepEqual(r.p.writesTo(U.CP), ['00', '04 1e 00', '05 64 00', '04 28 00']);
  assert.equal(r.p.stats.concurrencyErrors, 0);

  cp.state.silent = true; // writes accepted, never any 0x80 indication
  const first = r.dev.setResistance(6);
  await r.clock.tick(5_000);
  assert.equal(await first, false);
  const second = r.dev.setResistance(7);
  await r.clock.tick(5_000);
  assert.equal(await second, false);
  assert.equal(r.dev.capabilities.resistanceControl, null, 'disabled after two unanswered commands');
  assert.equal(r.dev.info.quirks.manualResistance, true);
  assert.equal(await r.dev.setResistance(8), false);
  assert.equal(r.dev.state, 'connected');
  await r.dev.disconnect();
  assertNoLeaks(r);
});

test('control: Set Target Resistance encoding is probed and remembered (16-level bike)', async () => {
  const cp = ftmsControlPoint({ acceptInt16: true, acceptUint8x10: false });
  const spec = teb5Spec(cp);
  spec.services[U.FTMS][U.RES_RANGE].value = '0a 00 a0 00 0a 00'; // 1..16 step 1
  const r = rig({ spec });
  await connect(r);
  assert.deepEqual(r.dev.capabilities.resistanceControl, { min: 1, max: 16, step: 1 });
  assert.equal(await r.dev.setResistance(7), true);
  assert.deepEqual(r.p.writesTo(U.CP), ['00', '04 46', '04 46 00']); // spec uint8 x10 refused (80 04 03)
  assert.equal(await r.dev.setResistance(8), true);
  assert.equal(r.p.writesTo(U.CP).at(-1), '04 50 00', 'the working encoding is used first');
  assert.equal(cp.state.level, 8);
  await r.dev.disconnect();
  assertNoLeaks(r);
});

// ---------------------------------------------------------------- reconnects

test('console sleep: drop -> reconnecting with 1/2/4/8/10 s backoff -> re-subscribed on wake', async () => {
  const r = rig();
  await connect(r);
  const oldChar = r.p.pageCharacteristics.find((c) => c.uuid === U.IBD);
  r.p.connectFailMs = 0; // asleep: every connect fails at once
  const t0 = r.clock.now();
  r.p.sleep();
  await r.clock.tick(0);
  assert.equal(r.dev.state, 'reconnecting');
  assert.match(r.dev.lastError, /pedal or press M/);
  await r.clock.tick(26_000);
  const attempts = r.p.stats.connectAttempts.slice(1).map((t) => t - t0);
  assert.deepEqual(attempts, [1000, 3000, 7000, 15000, 25000]);
  assert.equal(r.dev.state, 'reconnecting');

  r.p.wake();
  await r.clock.tick(10_000);
  assert.equal(r.dev.state, 'connected');
  assert.deepEqual(r.states, ['requesting', 'connecting', 'connected', 'reconnecting', 'connected']);
  assert.equal(r.dev.lastError, null);
  assert.equal(oldChar.listenerCount('characteristicvaluechanged'), 0, 'listener removed from the dead handle');
  const newChar = r.p.pageCharacteristics.filter((c) => c.uuid === U.IBD).at(-1);
  assert.notEqual(newChar, oldChar);
  assert.equal(newChar.listenerCount('characteristicvaluechanged'), 1);
  assert.ok(r.p.isSubscribed(U.IBD) && r.p.isSubscribed(U.HR));
  r.p.notify(U.IBD, TEB1_68RPM);
  assert.equal(r.readings.at(-1).cadence, 68);
  assert.equal(r.p.stats.concurrencyErrors, 0);
  await r.dev.disconnect();
  assertNoLeaks(r);
});

test('user disconnect: no reconnect afterwards, nothing left behind', async () => {
  const r = rig();
  await connect(r);
  const attempts = r.p.stats.connectAttempts.length;
  await r.dev.disconnect();
  assert.equal(r.dev.state, 'disconnected');
  assert.equal(r.p.connected, false);
  await r.clock.tick(10 * MIN);
  assert.equal(r.p.stats.connectAttempts.length, attempts);
  assert.deepEqual(r.states, ['requesting', 'connecting', 'connected', 'disconnected']);
  assert.equal(r.errors.length, 0);
  assertNoLeaks(r);

  // disconnect() while the reconnect loop runs stops it too
  await connect(r);
  r.p.sleep();
  await r.clock.tick(1_500);
  assert.equal(r.dev.state, 'reconnecting');
  await r.dev.disconnect();
  const after = r.p.stats.connectAttempts.length;
  await r.clock.tick(MIN);
  assert.equal(r.p.stats.connectAttempts.length, after);
  assert.equal(r.dev.state, 'disconnected');
  assertNoLeaks(r);
});

test('reconnect gives up after 5 minutes (hanging connects are cut at the connect timeout)', async () => {
  const r = rig();
  await connect(r);
  r.p.sleepConnect = 'hang'; // Android may never answer a connect to a sleeping console
  const t0 = r.clock.now();
  r.p.sleep();
  await r.clock.tick(BLE_TIMING.giveUpAfter - 1_000);
  assert.equal(r.dev.state, 'reconnecting');
  await r.clock.tick(30_000);
  assert.equal(r.dev.state, 'disconnected');
  assert.equal(r.errors.length, 1);
  assert.match(r.dev.lastError, /did not come back within 5 minutes/);
  const attempts = r.p.stats.connectAttempts.slice(1).map((t) => t - t0);
  assert.equal(attempts[0], 1_000);
  assert.equal(attempts[1], 1_000 + BLE_TIMING.connectTimeout + 2_000, 'timed-out attempt, then the next delay');
  assert.ok(attempts.at(-1) < BLE_TIMING.giveUpAfter);
  assert.equal(r.p.pendingConnect, null, 'the hanging connect was cancelled');
  assertNoLeaks(r);
  const count = r.p.stats.connectAttempts.length;
  await r.clock.tick(10 * MIN);
  assert.equal(r.p.stats.connectAttempts.length, count, 'no retry after giving up');
});

test('hung GATT op during setup: timeout, link reset, retry skips it, connection works', async () => {
  const r = rig();
  r.p.hang(U.BATTERY_LEVEL, 'read'); // this read never answers
  const done = r.bt.gesture(() => r.dev.connect());
  await r.clock.tick(BLE_TIMING.opTimeout + BLE_TIMING.connectRetryDelay + 100);
  assert.equal(await done, true);
  assert.equal(r.dev.state, 'connected');
  assert.equal(r.dev.info.battery, undefined);
  assert.ok(r.dev.getLog().some((e) => e.kind === 'error' && /Battery Level timed out/.test(e.text)));
  assert.equal(r.p.stats.connectAttempts.length, 2);
  assert.equal(r.p.stats.concurrencyErrors, 0, 'the stuck read was cancelled before the next operation');
  r.p.notify(U.IBD, TEB1_68RPM);
  assert.equal(r.readings.at(-1).speed, 17.54);
  await r.dev.disconnect();
  assertNoLeaks(r);
});

test('watchdog: 30 s without notifications -> health-check read; a stuck link is reset', async () => {
  const r = rig();
  await connect(r);
  const reads = () => r.dev.getLog().filter((e) => /checking the link/.test(e.text)).length;
  await r.clock.tick(BLE_TIMING.watchdog);
  assert.equal(reads(), 1);
  assert.equal(r.dev.state, 'connected', 'a quiet but healthy link is kept');
  r.p.notify(U.IBD, TEB1_68RPM);
  await r.clock.tick(20_000);
  r.p.notify(U.IBD, TEB1_68RPM);
  await r.clock.tick(10_000);
  assert.equal(reads(), 1, 'no check while data flows');
  r.p.hang(U.BATTERY_LEVEL, 'read');
  await r.clock.tick(BLE_TIMING.watchdog + BLE_TIMING.opTimeout);
  assert.equal(reads(), 2);
  assert.equal(r.dev.state, 'reconnecting');
  await r.clock.tick(BLE_TIMING.reconnectDelays[0]);
  assert.equal(r.dev.state, 'connected', 'reconnected without touching the stuck characteristic');
  assert.equal(r.p.stats.concurrencyErrors, 0);
  await r.dev.disconnect();
  assertNoLeaks(r);
});

test('hung GATT op while connected: the link is reset and reconnected, the command resolves false', async () => {
  const r = rig({ spec: teb5Spec() });
  await connect(r);
  r.p.hang(U.CP, 'write');
  const result = r.dev.setResistance(10);
  await r.clock.tick(BLE_TIMING.opTimeout);
  assert.equal(await result, false);
  assert.equal(r.dev.state, 'reconnecting');
  await r.clock.tick(BLE_TIMING.reconnectDelays[0]);
  assert.equal(r.dev.state, 'connected');
  assert.equal(r.dev.capabilities.resistanceControl, null, 'the stuck control point is not used again');
  assert.equal(await r.dev.setResistance(10), false);
  r.p.notify(U.IBD, TEB5_IBD_MAIN);
  assert.equal(r.readings.at(-1).cadence, 37);
  assert.equal(r.p.stats.concurrencyErrors, 0);
  await r.dev.disconnect();
  assertNoLeaks(r);
});

// ---------------------------------------------------------------- silent reconnects

test('reconnectKnown: false without getDevices(); uses the held device or getDevices() when present', async () => {
  const r = rig();
  assert.equal(await r.dev.reconnectKnown('fake-device-1'), false, 'stable Chrome: getDevices() is behind a flag');
  assert.equal(r.dev.state, 'idle');
  assert.ok(r.dev.getLog().some((e) => /behind a Chrome flag/.test(e.text)));

  await connect(r);
  const id = r.dev.info.id;
  r.p.connectFailMs = 0;
  r.p.sleep();
  await r.clock.tick(BLE_TIMING.giveUpAfter + 10_000);
  assert.equal(r.dev.state, 'disconnected');
  r.p.wake();
  assert.equal(await r.dev.reconnectKnown(id), true, 'same page session: the held BluetoothDevice reconnects');
  assert.equal(r.dev.state, 'connected');
  await r.dev.disconnect();
  assertNoLeaks(r);

  // a new page (new BikeConnection) with getDevices() enabled by the Chrome flag
  const clock = new FakeClock();
  const bt = new FakeBluetooth({ clock, getDevices: true });
  const p = bt.addPeripheral(teb6Spec());
  const first = new BikeConnection({ bluetooth: bt, now: clock.now, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout });
  const picked = bt.gesture(() => first.connect());
  await clock.tick(0);
  assert.equal(await picked, true);
  const savedId = first.info.id;
  await first.disconnect();
  const second = new BikeConnection({ bluetooth: bt, now: clock.now, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout });
  assert.equal(await second.reconnectKnown('unknown-id'), false);
  const silent = second.reconnectKnown(savedId);
  await clock.tick(0);
  assert.equal(await silent, true);
  assert.equal(bt.requests.length, 1, 'no chooser for the silent reconnect');
  assert.equal(second.info.protocol, 'ftms');
  await second.disconnect();
  assert.equal(clock.pending, 0);
  assert.equal(p.device.listenerCount('gattserverdisconnected'), 0);
});

test('reconnectKnown with watchAdvertisements(): waits for an advertisement, gives up silently', async () => {
  const r = rig({ fake: { getDevices: true, watchAdvertisements: true } });
  await connect(r);
  const id = r.dev.info.id;
  await r.dev.disconnect();
  r.p.sleep();
  const asleep = r.dev.reconnectKnown(id);
  await r.clock.tick(BLE_TIMING.advertisementWait);
  assert.equal(await asleep, false);
  assert.equal(r.dev.state, 'disconnected');
  assert.equal(r.errors.length, 0, 'a silent reconnect never emits error');
  assert.equal(r.p.device.watchingAdvertisements, false, 'watching stopped');
  assertNoLeaks(r);

  const awake = r.dev.reconnectKnown(id);
  await r.clock.tick(50);
  r.p.wake();
  await r.clock.tick(200);
  assert.equal(await awake, true);
  assert.equal(r.p.device.watchingAdvertisements, false);
  await r.dev.disconnect();
  assertNoLeaks(r);
});

// ---------------------------------------------------------------- other protocols, errors

test('acceptAll: CSC cadence sensor (crank revolutions -> rpm)', async () => {
  const r = rig({ spec: cscSpec() });
  await connect(r, { acceptAll: true });
  assert.deepEqual(r.bt.requests[0], { acceptAllDevices: true, optionalServices: [...OPTIONAL_SERVICES] });
  assert.equal(r.dev.info.protocol, 'csc');
  assert.equal(r.dev.capabilities.cadence, true, 'CSC feature bit 1');
  assert.equal(r.dev.capabilities.speed, false);
  assert.equal(r.dev.info.quirks.untrustedPower, false);
  r.p.notify(U.CSC_MEASUREMENT, '02 0a 00 00 04'); // 10 revs at 1.000 s: first sample, no rate yet
  assert.equal(r.readings.length, 0);
  await r.clock.tick(1000);
  r.p.notify(U.CSC_MEASUREMENT, '02 0b 00 00 08'); // 11 revs at 2.000 s: 60 rpm
  assert.deepEqual(strip(r.readings.at(-1)), { source: 'bike', cadence: 60 });
  await r.dev.disconnect();
  assertNoLeaks(r);
});

test('Cycling Power meter: power and crank cadence', async () => {
  const r = rig({ spec: cpsSpec() });
  await connect(r);
  assert.equal(r.dev.info.protocol, 'cps');
  assert.equal(r.dev.capabilities.power, true);
  assert.equal(r.dev.capabilities.cadence, true, 'CP feature bit 3');
  r.p.notify(U.CP_MEASUREMENT, '20 00 c8 00 d2 04 00 80'); // 200 W, 1234 revs at 32.000 s
  assert.deepEqual(strip(r.readings.at(-1)), { source: 'bike', power: 200 });
  await r.clock.tick(1000);
  r.p.notify(U.CP_MEASUREMENT, '20 00 d2 00 d4 04 00 88'); // 210 W, 1236 revs at 34.000 s: 60 rpm
  assert.deepEqual(strip(r.readings.at(-1)), { source: 'bike', power: 210, cadence: 60 });
  await r.dev.disconnect();
  assertNoLeaks(r);
});

test('FitShow-only console: parameters query, polling on silence, decoded readings', async () => {
  const r = rig({ spec: fitshowSpec({ status: TEB5_FS_STATUS, data: TEB5_FS_DATA }) });
  await connect(r, { acceptAll: true });
  assert.equal(r.dev.info.protocol, 'fitshow');
  assert.deepEqual(r.p.writesTo(U.FFF2), ['02 41 02 43 03'], 'only the read-only parameters query at first');
  await r.clock.tick(1_500 + 450);
  assert.deepEqual(r.p.writesTo(U.FFF2).slice(1, 4), ['02 42 42 03', '02 43 01 42 03', '02 42 42 03']);
  const status = r.readings.find((x) => x.cadence !== undefined);
  assert.deepEqual(strip(status), { source: 'bike', speed: 9.5, resistance: 20, cadence: 37, power: 7.4 });
  const counters = r.readings.find((x) => x.distance !== undefined);
  assert.deepEqual(strip(counters), { source: 'bike', elapsed: 2709, distance: 16360, energy: 311.2 });
  assert.equal(r.p.stats.concurrencyErrors, 0);
  await r.dev.disconnect();
  const writes = r.p.writes.length;
  await r.clock.tick(MIN);
  assert.equal(r.p.writes.length, writes, 'polling stops with the link');
  assertNoLeaks(r);
});

test('unsupported device: clear error, link closed, no reconnect loop', async () => {
  const r = rig({ spec: { name: 'Speaker', services: { [U.BATTERY]: { [U.BATTERY_LEVEL]: { props: ['read'], value: [50] } } } } });
  const done = r.bt.gesture(() => r.dev.connect({ acceptAll: true }));
  await r.clock.tick(0);
  assert.equal(await done, false);
  assert.equal(r.dev.state, 'error');
  assert.match(r.dev.lastError, /does not look like a supported bike/);
  assert.equal(r.errors.length, 1);
  await r.clock.tick(10 * MIN);
  assert.equal(r.p.stats.connectAttempts.length, 1);
  assertNoLeaks(r);
});

test('chooser cancelled, Web Bluetooth missing, connect failing twice', async () => {
  const r = rig();
  r.bt.chooser = () => null;
  assert.equal(await r.bt.gesture(() => r.dev.connect()), false);
  assert.equal(r.dev.state, 'idle');
  assert.equal(r.dev.lastError, 'No device selected.');
  assert.equal(r.errors.length, 0);

  const none = new BikeConnection({ bluetooth: null });
  assert.equal(await none.connect(), false);
  assert.equal(none.state, 'error');
  assert.match(none.lastError, /not available/);
  assert.equal(BikeConnection.isSupported(), false, 'Node has no navigator.bluetooth');

  r.bt.chooser = (candidates) => candidates[0];
  r.p.sleepConnect = 'hang';
  r.p.awake = false; // listed by a stale scan, then asleep: both connects time out
  r.bt.chooser = () => r.p.device;
  const done = r.bt.gesture(() => r.dev.connect());
  await r.clock.tick(2 * BLE_TIMING.connectTimeout + BLE_TIMING.connectRetryDelay);
  assert.equal(await done, false);
  assert.equal(r.dev.state, 'error');
  assert.match(r.dev.lastError, /Could not connect to Toputure TEB6.*press M/);
  assert.equal(r.p.stats.connectAttempts.length, 2, 'one retry');
  assertNoLeaks(r);
});

test('connect() during a reconnect loop: the chooser replaces the loop (cancelled -> disconnected)', async () => {
  const r = rig();
  await connect(r);
  r.p.sleep();
  await r.clock.tick(0);
  assert.equal(r.dev.state, 'reconnecting');
  r.bt.chooser = () => null;
  assert.equal(await r.bt.gesture(() => r.dev.connect()), false);
  assert.equal(r.dev.state, 'disconnected');
  const attempts = r.p.stats.connectAttempts.length;
  await r.clock.tick(MIN);
  assert.equal(r.p.stats.connectAttempts.length, attempts, 'the reconnect loop was stopped');
  assertNoLeaks(r);
});

test('repeated connect / drop / disconnect cycles leak nothing', async () => {
  const r = rig({ spec: teb5Spec() });
  for (let i = 0; i < 5; i++) {
    await connect(r);
    assert.equal(await r.dev.setResistance(5 + i), true);
    r.p.drop();
    await r.clock.tick(BLE_TIMING.reconnectDelays[0]);
    assert.equal(r.dev.state, 'connected');
    r.p.notify(U.IBD, TEB5_IBD_MAIN);
    await r.dev.disconnect();
    assertNoLeaks(r);
  }
  const live = r.p.pageCharacteristics.filter((c) => c.listenerCount('characteristicvaluechanged') > 0);
  assert.equal(live.length, 0);
  assert.equal(r.readings.length, 5);
  assert.equal(r.p.stats.concurrencyErrors, 0);
  assert.ok(r.dev.getLog().length <= 500, 'ring buffer bounded');
});

// ---------------------------------------------------------------- heart-rate strap

test('HRM: filters, Readings with RR, no-contact and zero values dropped, reconnect, disconnect', async () => {
  const r = rig({ spec: hrmSpec(), make: (opts) => new HeartRateMonitor(opts) });
  await connect(r);
  assert.deepEqual(r.bt.requests[0], { filters: [{ services: [SVC.HRS] }], optionalServices: [SVC.HRS, SVC.BATTERY, SVC.DIS] });
  assert.deepEqual(r.dev.info, { id: r.p.device.id, name: 'HRM-Pro:123456', protocol: 'hrs', manufacturer: 'Garmin', battery: 64 });
  r.p.notify(U.HR, '16 48 40 03');
  assert.deepEqual(strip(r.readings.at(-1)), { source: 'hrm', heartRate: 72, rr: [812.5] });
  assert.equal(r.dev.capabilities.rr, true);
  r.p.notify(U.HR, '06 00'); // HR 0
  r.p.notify(U.HR, '04 50'); // contact supported, not detected
  assert.equal(r.readings.length, 1);
  r.p.notify(U.HR, '00 4b');
  assert.equal(r.readings.at(-1).heartRate, 75);

  r.p.drop();
  await r.clock.tick(0);
  assert.equal(r.dev.state, 'reconnecting');
  assert.match(r.dev.lastError, /strap/);
  await r.clock.tick(BLE_TIMING.reconnectDelays[0]);
  assert.equal(r.dev.state, 'connected');
  r.p.notify(U.HR, '00 4c');
  assert.equal(r.readings.at(-1).heartRate, 76);
  await r.dev.disconnect();
  await r.clock.tick(MIN);
  assert.equal(r.dev.state, 'disconnected');
  assertNoLeaks(r);
});

// ---------------------------------------------------------------- BikeHub

test('BikeHub: use() swaps sources, re-forwards events, emits source/state/info, proxies methods', async () => {
  const r = rig();
  const sim = new SimulatedBike({
    setInterval: r.clock.setInterval, clearInterval: r.clock.clearInterval,
    setTimeout: r.clock.setTimeout, clearTimeout: r.clock.clearTimeout, now: r.clock.now, random: () => 0.5,
  });
  const hub = new BikeHub();
  assert.equal(hub.state, 'idle');
  assert.equal(await hub.connect(), false, 'no source yet');
  assert.deepEqual(hub.getLog(), []);
  const events = [];
  for (const type of ['source', 'state', 'info', 'data', 'error']) hub.on(type, (payload) => events.push([type, payload]));

  hub.use(sim);
  assert.deepEqual(events.map(([t]) => t), ['source', 'state', 'info']);
  assert.equal(events[0][1], sim);
  assert.equal(events[1][1], 'idle');
  assert.equal(events[2][1].info.protocol, 'sim');
  assert.equal(hub.isSim, true);
  const simConnect = hub.connect();
  await r.clock.tick(600);
  assert.equal(await simConnect, true);
  await r.clock.tick(2000);
  assert.ok(events.some(([t, p]) => t === 'data' && p.source === 'bike'));

  events.length = 0;
  hub.use(r.dev);
  assert.deepEqual(events.map(([t]) => t), ['source', 'state', 'info']);
  assert.equal(events[1][1], 'idle');
  assert.deepEqual(events[2][1], { info: r.dev.info, capabilities: r.dev.capabilities });
  assert.equal(hub.isSim, false);
  await r.clock.tick(3000);
  assert.ok(!events.some(([t]) => t === 'data'), 'the old source is no longer forwarded');

  const bikeConnect = r.bt.gesture(() => hub.connect()); // the hub must call requestDevice() synchronously
  await r.clock.tick(0);
  assert.equal(await bikeConnect, true);
  assert.equal(hub.state, 'connected');
  assert.equal(hub.info.name, 'Toputure TEB6');
  r.p.notify(U.IBD, TEB1_68RPM);
  assert.deepEqual(strip(events.filter(([t]) => t === 'data').at(-1)[1]), { source: 'bike', speed: 17.54, cadence: 68, power: 85 });
  assert.equal(await hub.setResistance(5), false);
  assert.equal(await hub.startWorkout(), false);
  assert.ok(hub.getLog().some((e) => e.uuid === U.IBD));
  assert.ok(hub.getGattTree().some((s) => s.uuid === SVC.FTMS));
  assert.equal(hub.capabilities.resistanceControl, null);
  assert.equal(hub.lastError, null);
  assert.throws(() => hub.use(null), TypeError);

  await sim.disconnect();
  await hub.disconnect();
  assert.equal(hub.state, 'disconnected');
  assertNoLeaks(r);
});

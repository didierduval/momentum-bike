// D13 "Momentum holds the bike only while it's in use" (ARCHITECTURE §10 D13, UX §7.18, CONTRACT_CHANGES §2.4), on
// fake timers (run: node --test tests/release.test.mjs): isComputer() (only computers let go after 3 idle minutes;
// client-hint platform Android is never one), the background grace (30 s on a computer, 3 min on a phone, counted
// from the hide or from a ride ending while hidden, checked without timers), what counts as use (no modifier key
// alone, no demo rider), releasePlan() / reconnectPlan() for every state, reason and trigger (rides, the demo, an open
// chooser, the strap), BleDevice.disconnect({ reason }) keeping the held device and naming the reason in the
// diagnostics log (and disconnect(null) as before), reconnect() without the chooser and without a cue after a release
// (a failed one leaving the normal resting card, no new loop, never the asleep card), the home card's idle line, and
// the copy that says the bike talks to one device at a time (strings.js = UX_SPEC word for word).

import { test as nodeTest } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FakeBluetooth, FakeClock, U, teb6Spec, hrmSpec } from './fakes/fake-bluetooth.mjs';
import { BikeConnection } from '../js/ble/bike.js';
import { HeartRateMonitor } from '../js/ble/hrm.js';
import { BikeHub } from '../js/ble/hub.js';
import { SimulatedBike } from '../js/ble/sim.js';
import {
  TIMING, isComputer, releasePlan, reconnectPlan, bikeCueFor, strapCueFor, backgroundGraceMs, hiddenSpell,
  backgroundDue, isUseEvent, isPedalUse,
} from '../js/app.js';
import { offlineModel, bikeKind, connectSteps } from '../js/ui/views/ride-home.js';
import { STRINGS, t } from '../js/ui/strings.js';

const MIN = 60_000;
const TEB1_68RPM = '64 02 da 06 88 00 66 01 55 00 00 00 00';
const STATES = ['idle', 'requesting', 'connecting', 'connected', 'reconnecting', 'disconnected', 'error'];
const BACKGROUND = 'Momentum in the background';   // what app.js passes (RELEASE_LOG)
const IDLE = 'unused for 3 minutes';
const UX = readFileSync(new URL('../docs/UX_SPEC.md', import.meta.url), 'utf8').replace(/\r\n/g, '\n');

/** Fake timers make every test take milliseconds; a missing timeout fails instead of stalling. */
const test = (name, fn) => nodeTest(name, { timeout: 30_000 }, fn);

const timers = (clock) => ({ now: clock.now, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout });

/** One FakeBluetooth with a TEB6 and a strap; every requestDevice() call (the chooser) is counted. */
function rig() {
  const clock = new FakeClock();
  const bt = new FakeBluetooth({ clock });
  const bikeP = bt.addPeripheral(teb6Spec());
  const strapP = bt.addPeripheral(hrmSpec());
  const chooser = [];
  const requestDevice = bt.requestDevice.bind(bt);
  bt.requestDevice = (opts) => {
    chooser.push(opts);
    return requestDevice(opts);
  };
  const bike = new BikeConnection({ bluetooth: bt, ...timers(clock) });
  const hrm = new HeartRateMonitor({ bluetooth: bt, ...timers(clock) });
  const hub = new BikeHub(bike);
  const states = { bike: [], hrm: [] };
  bike.on('state', (s) => states.bike.push(s));
  hrm.on('state', (s) => states.hrm.push(s));
  return { clock, bt, bikeP, strapP, chooser, bike, hrm, hub, states };
}

/** Connect through the chooser, inside a tap (the fake chooser takes the first match: TEB6 for the bike filters). */
async function connect(r, dev) {
  const done = r.bt.gesture(() => dev.connect());
  await r.clock.tick(0);
  assert.equal(await done, true, `connect failed: ${dev.lastError}`);
}

const logTexts = (dev) => dev.getLog().map((e) => e.text);

// ---- isComputer (R2) --------------------------------------------------------------------------------------------

test('isComputer: desktop browsers are computers; phones, tablets and touch-only screens are not', () => {
  const ua = {
    windows: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    linux: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    chromebook: 'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    headless: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0.0.0 Safari/537.36',
    androidPhone: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
    androidTablet: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1',
    ipad: 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/604.1',
    ipod: 'Mozilla/5.0 (iPod touch; CPU iPhone OS 15_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)',
    kindle: 'Mozilla/5.0 (Linux; U; en-us; KFTHWI Build/JDQ39) AppleWebKit/535.19 (KHTML, like Gecko) Silk/3.68 like Chrome/39.0',
    kindleOld: 'Mozilla/5.0 (X11; U; Linux armv7l like Android; en-us) AppleWebKit/531.2+ (KHTML, like Gecko) Version/5.0 Safari/533.2+ Kindle/3.0+',
  };
  const mouse = { coarsePointer: false, finePointer: true };
  for (const k of ['windows', 'mac', 'linux', 'chromebook', 'headless']) {
    assert.equal(isComputer({ uaDataMobile: false, userAgent: ua[k], ...mouse }), true, k);
  }
  for (const k of ['androidPhone', 'androidTablet', 'iphone', 'ipad', 'ipod', 'kindle', 'kindleOld']) {
    assert.equal(isComputer({ uaDataMobile: false, userAgent: ua[k], ...mouse }), false, k);
  }
  assert.equal(isComputer({ uaDataMobile: true, userAgent: ua.windows, ...mouse }), false, 'client hints say mobile');
  assert.equal(isComputer({ userAgent: ua.windows, coarsePointer: true, finePointer: false }), false,
    'a touch screen without any fine pointer is a phone or tablet');
  assert.equal(isComputer({ userAgent: ua.windows, coarsePointer: true, finePointer: true }), true,
    'a touch-screen laptop with a trackpad is a computer');
  assert.equal(isComputer({ userAgent: ua.linux, coarsePointer: false, finePointer: false }), true, 'no pointer info');
  assert.equal(isComputer({ userAgent: 'something mobile-ish', ...mouse }), false, 'case-insensitive');
  assert.equal(isComputer({}), true);
  assert.equal(isComputer(), true);
  assert.equal(isComputer({ uaDataMobile: 'yes', userAgent: null, coarsePointer: 1, finePointer: 0 }), true,
    'only real booleans count');
});

test('isComputer: Chrome\'s desktop-site mode on Android keeps platform "Android" in the client hints (L7)', () => {
  const desktopSite = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
  // a tablet in desktop-site mode with a stylus or a keyboard cover: fine pointer, no Android in the user agent
  for (const pointers of [{ coarsePointer: false, finePointer: true }, { coarsePointer: true, finePointer: true }]) {
    assert.equal(isComputer({ uaDataMobile: false, uaDataPlatform: 'Android', userAgent: desktopSite, ...pointers }),
      false, JSON.stringify(pointers));
    assert.equal(isComputer({ uaDataMobile: false, uaDataPlatform: 'Linux', userAgent: desktopSite, ...pointers }), true,
      'a Linux computer');
  }
  for (const platform of ['android', ' Android ', 'ANDROID']) {
    assert.equal(isComputer({ uaDataPlatform: platform, userAgent: desktopSite, finePointer: true }), false, platform);
  }
  for (const platform of ['Windows', 'macOS', 'Chrome OS', 'Linux', '', undefined, null, 42]) {
    assert.equal(isComputer({ uaDataMobile: false, uaDataPlatform: platform, userAgent: desktopSite, finePointer: true }),
      true, String(platform));
  }
  assert.equal(isComputer({ uaDataMobile: false, uaDataPlatform: 'Windows', userAgent: 'Mozilla/5.0 (Linux; Android 10; K)',
    finePointer: true }), false, 'the user agent still counts');
});

test('TIMING: in the background 30 s on a computer and 3 min on a phone or tablet; 3 min unused on a computer', () => {
  assert.equal(TIMING.backgroundReleaseMs, 30_000);
  assert.equal(TIMING.phoneBackgroundReleaseMs, 180_000);
  assert.equal(TIMING.idleReleaseMs, 180_000);
  assert.ok(TIMING.gestureEndMs > 0 && TIMING.gestureEndMs <= 2000);
  assert.ok(Object.isFrozen(TIMING));
  assert.equal(backgroundGraceMs(true), 30_000);
  assert.equal(backgroundGraceMs(false), 180_000);
  assert.equal(backgroundGraceMs(undefined), 180_000, 'unknown: the longer, phone grace');
});

// ---- the background grace (R1, L1, L2) --------------------------------------------------------------------------

test('hiddenSpell: starts when hidden with no ride, lasts while it does, ends when shown or riding', () => {
  const t0 = 1_800_000_000_000;
  assert.equal(hiddenSpell(null, { hidden: true, rideActive: false, now: t0 }), t0, 'hidden: the spell starts');
  assert.equal(hiddenSpell(t0, { hidden: true, rideActive: false, now: t0 + 50_000 }), t0, 'it keeps its start');
  assert.equal(hiddenSpell(t0, { hidden: false, rideActive: false, now: t0 + 1 }), null, 'shown: over');
  assert.equal(hiddenSpell(t0, { hidden: true, rideActive: true, now: t0 + 1 }), null, 'a ride: over');
  assert.equal(hiddenSpell(null, { hidden: false, rideActive: true, now: t0 }), null);
  assert.equal(hiddenSpell(null, { hidden: true, rideActive: false, now: Number.NaN }), null, 'no clock: nothing');
  assert.equal(hiddenSpell('x', { hidden: true, rideActive: false, now: t0 }), t0, 'a bad start is replaced');
});

test('backgroundDue: 2 min hidden on a phone keeps the bike (auto-start still works), 3 min lets go; 30 s on a computer', () => {
  const since = 1_800_000_000_000;
  const at = (ms, computer) => backgroundDue({ since, now: since + ms, computer });
  assert.equal(at(2 * MIN, false), false, 'phone, screen dark for 2 min: still held');
  assert.equal(at(3 * MIN - 1, false), false);
  assert.equal(at(3 * MIN, false), true, 'phone: let go after 3 min');
  assert.equal(at(4 * MIN, false), true);
  assert.equal(at(29_999, true), false);
  assert.equal(at(30_000, true), true, 'computer: let go after 30 s');
  assert.equal(backgroundDue({ since: null, now: since, computer: true }), false, 'visible or riding: never');
  assert.equal(backgroundDue({ since, now: since - 60_000, computer: true }), false, 'the clock went back: not yet');
  assert.equal(backgroundDue({ since, now: undefined, computer: true }), false);
});

test('a ride that ends while hidden starts the grace then; readings alone (no timer) are enough to let go (L2)', () => {
  // The app keeps bg.since = hiddenSpell(...) on every state change and checks backgroundDue() on every notification:
  // replay a hidden ride whose page timers never fire, with the console and the strap still notifying at 1 Hz.
  for (const computer of [true, false]) {
    const grace = backgroundGraceMs(computer);
    let since = null;
    let releasedAt = null;
    const t0 = 1_800_000_000_000;
    const step = (now, { hidden, rideActive }) => {
      since = hiddenSpell(since, { hidden, rideActive, now });
      if (releasedAt === null && !rideActive && hidden && backgroundDue({ since, now, computer })) releasedAt = now;
    };
    step(t0, { hidden: false, rideActive: true });                  // riding, page shown
    step(t0 + 10_000, { hidden: true, rideActive: true });          // hidden mid-ride: nothing is let go of
    for (let s = 11; s <= 600; s += 1) step(t0 + s * 1000, { hidden: true, rideActive: true });
    assert.equal(releasedAt, null, 'a ride holds the bike whatever the time hidden');
    const endedAt = t0 + 601_000;                                    // the ride ends (discard, auto-finish), still hidden
    step(endedAt, { hidden: true, rideActive: false });
    for (let s = 1; s <= 400; s += 1) step(endedAt + s * 1000, { hidden: true, rideActive: false });
    assert.equal(releasedAt, endedAt + grace, `let go ${grace / 1000} s after the end of the ride, not of the hiding`);
  }
});

// ---- use of an unattended computer (R2, L8) -----------------------------------------------------------------------

test('isUseEvent: taps, clicks, wheels and keys are use; a modifier key alone (Alt as Alt+Tab starts) is not', () => {
  for (const type of ['pointerdown', 'touchstart', 'wheel']) assert.equal(isUseEvent({ type }), true, type);
  for (const key of ['a', 'Enter', 'Tab', 'Escape', ' ', 'ArrowDown', 'F5', 'Dead', undefined]) {
    assert.equal(isUseEvent({ type: 'keydown', key }), true, String(key));
  }
  for (const key of ['Alt', 'AltGraph', 'Control', 'Meta', 'OS', 'Shift']) {
    assert.equal(isUseEvent({ type: 'keydown', key }), false, key);
  }
  for (const type of ['keyup', 'click', 'pointermove', 'mousemove', 'focus', 'scroll', undefined]) {
    assert.equal(isUseEvent({ type, key: 'a' }), false, String(type));
  }
  assert.equal(isUseEvent(null), false);
  assert.equal(isUseEvent(), false);
});

test('isPedalUse: only the real bike pedalling counts, never the demo rider (L8)', () => {
  assert.equal(isPedalUse({ cadence: 68, power: 85 }, { real: true }), true);
  assert.equal(isPedalUse({ cadence: 0, power: 12 }, { real: true }), true, 'power alone');
  assert.equal(isPedalUse({ cadence: 12, power: null }, { real: true }), true, 'cadence alone');
  assert.equal(isPedalUse({ cadence: 0, power: 0 }, { real: true }), false, 'a resting console notifying zeros');
  assert.equal(isPedalUse({ heartRate: 120 }, { real: true }), false);
  assert.equal(isPedalUse(null, { real: true }), false);
  assert.equal(isPedalUse({ cadence: 68, power: 85 }, { real: false }), false, 'the simulator');
  assert.equal(isPedalUse({ cadence: 68, power: 85 }, {}), false);
  assert.equal(isPedalUse({ cadence: 68, power: 85 }), false, 'no source given: not use');
});

// ---- releasePlan (R3, R5) -----------------------------------------------------------------------------------------

test('releasePlan: connected or reconnecting devices go, resting ones stay, both together', () => {
  assert.deepEqual(releasePlan({ bike: 'connected', hrm: 'connected' }), { release: ['bike', 'hrm'], busy: [] });
  assert.deepEqual(releasePlan({ bike: 'reconnecting', hrm: 'idle' }), { release: ['bike'], busy: [] });
  assert.deepEqual(releasePlan({ bike: 'disconnected', hrm: 'reconnecting' }), { release: ['hrm'], busy: [] });
  for (const resting of ['idle', 'disconnected', 'error']) {
    assert.deepEqual(releasePlan({ bike: resting, hrm: resting }), { release: [], busy: [] }, resting);
  }
  assert.deepEqual(releasePlan(), { release: [], busy: [] }, 'nothing known: nothing to let go of');
});

test('releasePlan: never during a ride (riding or paused), whatever the devices do', () => {
  for (const bike of STATES) {
    for (const hrm of STATES) {
      assert.deepEqual(releasePlan({ bike, hrm, rideActive: true }), { release: [], busy: [] }, `${bike}/${hrm}`);
    }
  }
});

test('releasePlan: nothing while a chooser is open or a connect runs on either device; busy says which', () => {
  assert.deepEqual(releasePlan({ bike: 'requesting', hrm: 'connected' }), { release: [], busy: ['bike'] },
    'the bike chooser is open: the strap stays too');
  assert.deepEqual(releasePlan({ bike: 'connected', hrm: 'requesting' }), { release: [], busy: ['hrm'] },
    'the strap chooser is open: the bike stays');
  assert.deepEqual(releasePlan({ bike: 'connecting', hrm: 'connecting' }), { release: [], busy: ['bike', 'hrm'] });
  assert.deepEqual(releasePlan({ bike: 'connecting', hrm: 'idle' }), { release: [], busy: ['bike'] });
});

test('releasePlan: every state pair follows the rule', () => {
  const held = new Set(['connected', 'reconnecting']);
  const busy = new Set(['requesting', 'connecting']);
  for (const bike of STATES) {
    for (const hrm of STATES) {
      const wantBusy = ['bike', 'hrm'].filter((d) => busy.has({ bike, hrm }[d]));
      const wantRelease = wantBusy.length ? [] : ['bike', 'hrm'].filter((d) => held.has({ bike, hrm }[d]));
      assert.deepEqual(releasePlan({ bike, hrm }), { release: wantRelease, busy: wantBusy }, `${bike}/${hrm}`);
    }
  }
});

test('releasePlan: the demo — the simulator is never an input; the real bike rests, a real strap still goes', async () => {
  // app.js passes the real BikeConnection's state: startDemo() disconnects it and the simulator takes the hub
  const r = rig();
  await connect(r, r.bike);
  await connect(r, r.hrm);
  await r.bike.disconnect();
  const sim = new SimulatedBike({ profile: 'teb6', ...timers(r.clock), setInterval: r.clock.setInterval,
    clearInterval: r.clock.clearInterval });
  r.hub.use(sim);
  sim.connect();
  await r.clock.tick(2000);
  assert.equal(r.hub.state, 'connected', 'the demo bike is connected in the hub');
  assert.deepEqual(releasePlan({ bike: r.bike.state, hrm: r.hrm.state }), { release: ['hrm'], busy: [] });
  assert.deepEqual(releasePlan({ bike: r.bike.state, hrm: r.hrm.state, rideActive: true }),
    { release: [], busy: [] }, 'a demo ride is a ride');
  await sim.disconnect();
  await r.hrm.disconnect();
});

// ---- reconnectPlan (R4, R5) ---------------------------------------------------------------------------------------

test('reconnectPlan: shown again takes back what the background let go of; a tap what idling let go of', () => {
  const can = { bike: true, hrm: true };
  const both = (why) => ({ bike: why, hrm: why });
  assert.deepEqual(reconnectPlan({ released: both('background'), trigger: 'visible', canReconnect: can }),
    [{ which: 'bike', how: 'reconnect' }, { which: 'hrm', how: 'reconnect' }]);
  assert.deepEqual(reconnectPlan({ released: both('idle'), trigger: 'visible', canReconnect: can }), [],
    'an idle release waits for a tap: being shown is not one');
  assert.deepEqual(reconnectPlan({ released: both('idle'), trigger: 'activity', canReconnect: can }),
    [{ which: 'bike', how: 'reconnect' }, { which: 'hrm', how: 'reconnect' }]);
  assert.deepEqual(reconnectPlan({ released: both('background'), trigger: 'activity', canReconnect: can }), []);
  assert.deepEqual(reconnectPlan({ released: { bike: 'idle', hrm: 'background' }, trigger: 'visible',
    canReconnect: can }), [{ which: 'hrm', how: 'reconnect' }]);
  assert.deepEqual(reconnectPlan({ released: { bike: 'idle', hrm: null }, trigger: 'activity', canReconnect: can }),
    [{ which: 'bike', how: 'reconnect' }]);
});

test('reconnectPlan: a ride starting takes back everything at once, whatever the reason', () => {
  assert.deepEqual(reconnectPlan({ released: { bike: 'idle', hrm: 'background' }, trigger: 'ride',
    canReconnect: { bike: true, hrm: false } }), [{ which: 'bike', how: 'reconnect' }, { which: 'hrm', how: 'known' }]);
  assert.deepEqual(reconnectPlan({ released: { bike: null, hrm: null }, trigger: 'ride' }), []);
});

test('reconnectPlan: without a held device the saved id is used (no chooser); the demo keeps the real bike down', () => {
  assert.deepEqual(reconnectPlan({ released: { bike: 'background', hrm: 'background' }, trigger: 'visible',
    canReconnect: { bike: false, hrm: false } }), [{ which: 'bike', how: 'known' }, { which: 'hrm', how: 'known' }]);
  assert.deepEqual(reconnectPlan({ released: { bike: 'background', hrm: 'background' }, trigger: 'visible',
    demo: true, canReconnect: { bike: true, hrm: true } }), [{ which: 'hrm', how: 'reconnect' }],
  'a real strap during a demo follows the rules; the demo bike is never released');
  assert.deepEqual(reconnectPlan({ released: { bike: 'idle' }, trigger: 'ride', demo: true }), []);
});

test('reconnectPlan: unknown triggers and reasons do nothing', () => {
  const released = { bike: 'background', hrm: 'idle' };
  for (const trigger of [undefined, null, '', 'hidden', 'constructor', '__proto__', 'idle', 'background']) {
    assert.deepEqual(reconnectPlan({ released, trigger }), [], String(trigger));
  }
  assert.deepEqual(reconnectPlan({ released: { bike: 'later', hrm: true }, trigger: 'ride' }), []);
  assert.deepEqual(reconnectPlan({ released: null, trigger: 'ride' }), []);
  assert.deepEqual(reconnectPlan({ trigger: 'visible' }), []);
  assert.deepEqual(reconnectPlan(), []);
});

// ---- BleDevice.disconnect({ reason }) (R3) --------------------------------------------------------------------------

test('disconnect({ reason }): an ordinary disconnect that keeps the device and names the reason in the log', async () => {
  const r = rig();
  await connect(r, r.bike);
  const before = r.bike.getLog().length;
  await r.bike.disconnect({ reason: BACKGROUND });
  assert.equal(r.bike.state, 'disconnected');
  assert.equal(r.bike.lastErrorCode, null);
  assert.equal(r.bike.canReconnect, true, 'the held BluetoothDevice stays: Reconnect needs no chooser');
  assert.equal(r.bike.info.name, 'Toputure TEB6');
  assert.equal(r.bikeP.connected, false, 'the link is closed: another phone or computer can connect');
  assert.equal(r.bikeP.pageConnected, false);
  const added = logTexts(r.bike).slice(before);
  assert.ok(added.includes('Let go of the bike: Momentum in the background'), added.join(' | '));
  assert.equal(added.includes('Disconnected by user'), false);
  assert.deepEqual(r.states.bike.slice(-1), ['disconnected'], 'no reconnecting state: the app plays no cue');
  await r.clock.tick(10 * MIN);
  assert.equal(r.bike.state, 'disconnected', 'nothing reconnects by itself');
  assert.equal(r.bikeP.stats.connectAttempts.length, 1);
  assert.equal(r.clock.pending, 0, 'no timer left behind');
  assert.equal(r.bikeP.device.listenerCount('gattserverdisconnected'), 0);
});

test('disconnect(): without a reason (or an empty one) the log still says "Disconnected by user"', async () => {
  for (const opts of [undefined, {}, { reason: '' }, { reason: '   ' }, { reason: 42 }, { reason: null }]) {
    const r = rig();
    await connect(r, r.bike);
    await (opts === undefined ? r.bike.disconnect() : r.bike.disconnect(opts));
    const texts = logTexts(r.bike);
    assert.equal(texts.at(-1), 'Disconnected by user', JSON.stringify(opts));
    assert.equal(texts.some((s) => s.startsWith('Let go of')), false);
    assert.equal(r.bike.canReconnect, true);
  }
});

test('disconnect(null) and other non-objects never throw: the same teardown as disconnect() (L6)', async () => {
  /** Everything a disconnect leaves behind, to compare with the plain disconnect() of 1.0.0. */
  const after = async (call) => {
    const r = rig();
    await connect(r, r.bike);
    await connect(r, r.hrm);
    let threw = null;
    try {
      await call(r.bike);
      await call(r.hrm);
    } catch (err) {
      threw = err;
    }
    await r.clock.tick(10 * MIN);
    return {
      threw, states: [r.bike.state, r.hrm.state], links: [r.bikeP.connected, r.strapP.connected],
      canReconnect: [r.bike.canReconnect, r.hrm.canReconnect], codes: [r.bike.lastErrorCode, r.hrm.lastErrorCode],
      last: [logTexts(r.bike).at(-1), logTexts(r.hrm).at(-1)], attempts: r.bikeP.stats.connectAttempts.length,
      pending: r.clock.pending, listeners: r.bikeP.device.listenerCount('gattserverdisconnected'),
    };
  };
  const plain = await after((d) => d.disconnect());
  assert.deepEqual(plain, {
    threw: null, states: ['disconnected', 'disconnected'], links: [false, false], canReconnect: [true, true],
    codes: [null, null], last: ['Disconnected by user', 'Disconnected by user'], attempts: 1, pending: 0, listeners: 0,
  });
  for (const arg of [null, undefined, 0, 42, '', 'Momentum in the background', true, false, [], () => {}]) {
    assert.deepEqual(await after((d) => d.disconnect(arg)), plain, `disconnect(${String(arg)})`);
  }
  // with a reason, only the diagnostics line differs
  const why = await after((d) => d.disconnect({ reason: BACKGROUND }));
  assert.deepEqual({ ...why, last: plain.last }, plain);
  assert.deepEqual(why.last, ['Let go of the bike: Momentum in the background',
    'Let go of the heart-rate monitor: Momentum in the background']);
});

test('disconnect({ reason }): the strap says "heart-rate monitor"; resting devices log nothing', async () => {
  const r = rig();
  await connect(r, r.hrm);
  await r.hrm.disconnect({ reason: IDLE });
  assert.equal(logTexts(r.hrm).at(-1), 'Let go of the heart-rate monitor: unused for 3 minutes');
  assert.equal(r.hrm.canReconnect, true);
  assert.equal(r.strapP.connected, false);
  const n = r.hrm.getLog().length;
  await r.hrm.disconnect({ reason: IDLE });
  assert.equal(r.hrm.getLog().length, n, 'already disconnected: no second line');
  const fresh = new HeartRateMonitor({ bluetooth: r.bt, ...timers(r.clock) });
  await fresh.disconnect({ reason: BACKGROUND });
  assert.equal(fresh.state, 'idle', 'never connected: stays idle');
  assert.deepEqual(fresh.getLog(), []);
});

test('disconnect({ reason }) while reconnecting: the loop stops and nothing tries again', async () => {
  const r = rig();
  await connect(r, r.bike);
  r.bikeP.connectFailMs = 0;
  r.bikeP.sleep();
  await r.clock.tick(0);
  assert.equal(r.bike.state, 'reconnecting');
  await r.clock.tick(4000);
  await r.bike.disconnect({ reason: BACKGROUND });
  assert.equal(r.bike.state, 'disconnected');
  assert.equal(r.bike.canReconnect, true);
  assert.equal(logTexts(r.bike).at(-1), 'Let go of the bike: Momentum in the background');
  const attempts = r.bikeP.stats.connectAttempts.length;
  await r.clock.tick(10 * MIN);
  assert.equal(r.bikeP.stats.connectAttempts.length, attempts, 'no retry loop after the release');
  assert.equal(r.bike.reconnectAttempt, 0);
  assert.equal(r.bike.nextRetryAt, null);
  assert.equal(r.clock.pending, 0);
});

// ---- coming back without the chooser (R4) ----------------------------------------------------------------------

test('reconnect() after a release: no chooser, no gesture, the bike sends data again', async () => {
  const r = rig();
  await connect(r, r.bike);
  assert.equal(r.chooser.length, 1);
  await r.bike.disconnect({ reason: BACKGROUND });
  const readings = [];
  r.hub.on('data', (x) => readings.push(x));
  const back = r.hub.reconnect();   // no bt.gesture(): requestDevice() would throw SecurityError
  await r.clock.tick(0);
  assert.equal(await back, true, r.bike.lastError);
  assert.equal(r.bike.state, 'connected');
  assert.equal(r.chooser.length, 1, 'the chooser did not open');
  assert.equal(r.bikeP.connected, true);
  assert.equal(r.bikeP.isSubscribed(U.IBD), true, 're-subscribed');
  assert.ok(logTexts(r.bike).some((s) => /Reconnecting to Toputure TEB6 \(no chooser\)/.test(s)));
  r.bikeP.notify(U.IBD, TEB1_68RPM);
  await r.clock.tick(0);
  assert.equal(readings.at(-1)?.cadence, 68);
  assert.equal(readings.at(-1)?.first, true, 'the first reading after the reconnect is a baseline (D5)');
  await r.bike.disconnect();
});

test('a release and the return as app.js runs them: plan → disconnect({ reason }) → plan → reconnect(), cues', async () => {
  const r = rig();
  await connect(r, r.bike);
  await connect(r, r.hrm);
  const released = { bike: null, hrm: null };
  const plan = releasePlan({ bike: r.bike.state, hrm: r.hrm.state });
  assert.deepEqual(plan.release, ['bike', 'hrm']);
  const was = { bike: r.bike.state, hrm: r.hrm.state };
  for (const which of plan.release) {
    released[which] = 'background';
    await (which === 'bike' ? r.bike : r.hrm).disconnect({ reason: BACKGROUND });
  }
  assert.deepEqual([r.bikeP.connected, r.strapP.connected], [false, false], 'both links free for another device');
  assert.equal(bikeCueFor({ was: was.bike, state: r.bike.state }), null, 'no sound or toast at release time');
  assert.equal(strapCueFor(was.hrm, r.hrm.state), null);
  assert.equal(logTexts(r.hrm).at(-1), 'Let go of the heart-rate monitor: Momentum in the background');

  const canReconnect = { bike: r.bike.canReconnect, hrm: r.hrm.canReconnect };
  assert.deepEqual(reconnectPlan({ released, trigger: 'activity', canReconnect }), [], 'a tap does not, yet');
  const back = reconnectPlan({ released, trigger: 'visible', canReconnect });
  assert.deepEqual(back, [{ which: 'bike', how: 'reconnect' }, { which: 'hrm', how: 'reconnect' }]);
  const seen = [];
  r.hub.on('state', (s) => seen.push(s));
  const runs = back.map(({ which }) => {
    released[which] = null;
    return which === 'bike' ? r.hub.reconnect() : r.hrm.reconnect();
  });
  await r.clock.tick(0);
  assert.deepEqual(await Promise.all(runs), [true, true]);
  assert.deepEqual([r.bike.state, r.hrm.state], ['connected', 'connected']);
  assert.equal(r.chooser.length, 2, 'only the two first connects used the chooser');
  assert.deepEqual(seen, ['connecting', 'connected'], 'the card shows the usual "Reconnecting to ‘X’…" steps');
  assert.equal(bikeCueFor({ was: 'connecting', state: 'connected', intent: 'quiet' }), null,
    'quiet (L3): nobody saw the bike go, so no "Bike reconnected" toast, sound, voice or announcement');
  assert.equal(bikeCueFor({ was: 'connecting', state: 'connected', intent: 'quiet', rideActive: true }), null,
    'also when a ride starting took it back');
  assert.equal(strapCueFor('connecting', 'connected'), null, 'and none for the strap');
  assert.deepEqual(reconnectPlan({ released, trigger: 'visible', canReconnect }), [], 'once: the flags are gone');
  await r.bike.disconnect();
  await r.hrm.disconnect();
});

test('a reconnect after a release that fails leaves the normal resting card (Try again), with no new loop', async () => {
  const r = rig();
  await connect(r, r.bike);
  await r.bike.disconnect({ reason: IDLE });
  r.bikeP.awake = false;   // another phone took the bike, or it fell asleep: every connect fails
  r.bikeP.connectFailMs = 0;
  const back = r.hub.reconnect();
  await r.clock.tick(25_000);
  assert.equal(await back, false);
  assert.equal(r.bike.state, 'error');
  assert.equal(r.bike.lastErrorCode, 'gatt');
  assert.equal(r.bike.canReconnect, true, 'Try again reconnects without the chooser');
  const attempts = r.bikeP.stats.connectAttempts.length;
  assert.equal(attempts, 1 + 4, 'the first connect, then one budget: 1 attempt + 3 silent retries');
  await r.clock.tick(10 * MIN);
  assert.equal(r.bikeP.stats.connectAttempts.length, attempts, 'no retry loop');
  assert.equal(r.clock.pending, 0);
  const home = offlineModel({ known: true, canReconnect: r.bike.canReconnect, errorCode: r.bike.lastErrorCode,
    released: null, idleMin: 3 });
  assert.deepEqual(home.primary, { action: 'reconnect', key: 'common.tryAgain', icon: 'refresh' });
  assert.deepEqual(home.error, { key: 'err.gatt', plain: false });
  assert.equal(home.notice, null);
});

test('an honest card after a release (L4): never "asleep, we\'ll reconnect on our own", but the reconnecting steps, then the normal Not connected card', async () => {
  const r = rig();
  await connect(r, r.bike);
  const kindNow = () => bikeKind({ supported: true, demo: false, state: r.bike.state, errorCode: r.bike.lastErrorCode });
  r.bikeP.connectFailMs = 0;
  r.bikeP.sleep();   // the console sleeps before the screen goes dark: the loop runs, the card says "Bike asleep"
  await r.clock.tick(0);
  assert.equal(kindNow(), 'asleep');
  const kinds = [];
  r.hub.on('state', () => kinds.push(kindNow()));
  await r.bike.disconnect({ reason: BACKGROUND });   // the grace passed: let go, the loop stops
  assert.equal(kindNow(), 'offline');
  const plain = offlineModel({ known: true, canReconnect: r.bike.canReconnect, errorCode: r.bike.lastErrorCode,
    released: 'background', idleMin: 3 });
  assert.deepEqual([plain.primary.key, plain.error, plain.notice], ['bike.reconnect', null, null],
    'the normal Not connected card with Reconnect, no line');
  // back on the page with the console still asleep: one quiet reconnect, then Try again (no new loop)
  const back = r.hub.reconnect();
  assert.equal(kindNow(), 'connecting');
  assert.equal(connectSteps({ chooser: false, phase: 'link', name: 'Toputure TEB6', known: true })[0].key,
    'connect.step.reconnecting', '"Reconnecting to ‘Toputure TEB6’…", current from the start');
  await r.clock.tick(25_000);
  assert.equal(await back, false);
  assert.deepEqual(kinds, ['offline', 'connecting', 'offline'], 'never "asleep" after the release');
  const after = offlineModel({ known: true, canReconnect: r.bike.canReconnect, errorCode: r.bike.lastErrorCode });
  assert.deepEqual(after.primary, { action: 'reconnect', key: 'common.tryAgain', icon: 'refresh' });
  assert.ok(['err.gatt', 'err.timeout'].includes(after.error?.key), after.error?.key);
  await r.clock.tick(10 * MIN);
  assert.deepEqual(kinds, ['offline', 'connecting', 'offline'], 'no loop afterwards');
  // the rider wakes the console and taps Try again: back without the chooser
  r.bikeP.wake();
  const again = r.hub.reconnect();
  await r.clock.tick(0);
  assert.equal(await again, true);
  assert.equal(r.chooser.length, 1);
  await r.bike.disconnect();
});

// ---- the home card after an idle release (R6) -------------------------------------------------------------------

test('offlineModel: after an idle release a plain line says Momentum let go; Reconnect stays the primary', () => {
  const idle = offlineModel({ known: true, canReconnect: true, released: 'idle', idleMin: 3 });
  assert.deepEqual(idle.notice, { key: 'bike.releasedIdle', params: { min: 3 } });
  assert.deepEqual(idle.primary, { action: 'reconnect', key: 'bike.reconnect', icon: 'refresh' });
  assert.equal(idle.error, null, 'not an error');
  assert.equal(idle.chooseOther, true);
  assert.equal(t(idle.notice.key, idle.notice.params),
    'Momentum let go of the bike after 3 minutes without use, so another phone or computer can connect.');
  assert.equal(offlineModel({ known: true, canReconnect: true, released: 'background', idleMin: 3 }).notice, null,
    'a background release reconnects as soon as the page is shown: no line');
  assert.equal(offlineModel({ known: true, canReconnect: true, released: null, idleMin: 3 }).notice, null);
  assert.equal(offlineModel({ known: true, canReconnect: true }).notice, null, 'older callers');
  assert.equal(offlineModel({ known: true, canReconnect: true, released: 'idle', idleMin: 3, errorCode: 'timeout' })
    .notice, null, 'an error says more');
  assert.equal(offlineModel({ known: true, canReconnect: true, released: 'idle', idleMin: 3, demo: true }).notice,
    null, 'the demo bike is never released');
  assert.equal(offlineModel({ known: true, canReconnect: true, released: 'idle', idleMin: null }).notice, null);
  assert.deepEqual(offlineModel({ known: true, canReconnect: true, released: 'idle', idleMin: 3,
    errorCode: 'cancelled' }).error, { key: 'err.cancelled', plain: true });
});

// ---- copy (R7): the bike talks to one device at a time; no Android pairing needed ---------------------------------

test('copy: the new and changed strings match UX_SPEC §9.2, §5.1.3 and §5.1.6 word for word', () => {
  const want = {
    'err.gatt': "Couldn't connect. Wake the bike (pedal or press M) and make sure no other phone, computer or app is connected to it — it talks to one at a time. Check that Bluetooth is on, then try again.",
    'err.timeout': "The bike didn't answer. It talks to one device at a time: disconnect it on any other phone, computer or app. Check that Bluetooth is on, wake the bike, then try again.",
    'help.2': 'Close FitShow, Kinomap, Zwift or MyWhoosh, and disconnect Momentum on any other phone or computer — your bike talks to one device at a time.',
    'help.4': "Won't connect or still missing? In Android Settings › Bluetooth, if the bike is listed under paired devices, tap the gear next to it and choose Forget (or Unpair) — Momentum doesn't need pairing. Then try again.",
    'bike.releasedIdle': 'Momentum let go of the bike after {min} minutes without use, so another phone or computer can connect.',
  };
  for (const [key, text] of Object.entries(want)) {
    assert.equal(STRINGS[key], text, key);
    const row = UX.split('\n').find((line) => line.startsWith(`| \`${key}\` |`));
    assert.ok(row, `UX_SPEC §9 row of ${key}`);
    assert.equal(row.slice(row.indexOf('|', 2) + 1, row.lastIndexOf('|')).trim(), text, `UX_SPEC §9 ${key}`);
  }
  const card = UX.slice(UX.indexOf('#### 5.1.3 '), UX.indexOf('#### 5.1.4 '));
  assert.ok(card.includes(`| \`gatt\` (after 3 silent retries) | "${want['err.gatt']}" |`), '§5.1.3 gatt row');
  assert.ok(card.includes(`| \`timeout\` (20 s) | "${want['err.timeout']}" |`), '§5.1.3 timeout row');
  assert.ok(card.replace(/\s+/g, ' ').includes(`"${t('bike.releasedIdle', { min: 3 })}"`), '§5.1.3 the idle line');
  const help = UX.slice(UX.indexOf('#### 5.1.6 '), UX.indexOf('### 5.2 '));
  assert.ok(help.includes(`2. "${want['help.2']}"`), '§5.1.6 item 2');
  assert.ok(help.includes(`4. "${want['help.4']}"`), '§5.1.6 item 4');
  assert.match(UX, /### 7\.18 Letting go of the bike/);
  for (const key of ['err.gatt', 'err.timeout', 'help.2']) assert.match(STRINGS[key], /one (device )?at a time/, key);
  assert.doesNotMatch(STRINGS['help.2'], /one app at a time/);
});

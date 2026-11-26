// Unit tests for js/ble/sim.js (run: npm test).
// A fake clock drives every timer and a seeded PRNG feeds the rider model, so each run is identical.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SimulatedBike } from '../js/ble/sim.js';
import { parseIndoorBikeData, indoorBikeDataToReading } from '../js/ble/protocols/ftms.js';

const TEB6_CAPS = {
  power: true, cadence: true, speed: true, distance: true, energy: true, heartRate: true,
  resistance: false, resistanceControl: null, powerControl: null, simulation: false,
};
const FIELDS = new Set([
  'source', 'at', 'first', 'power', 'cadence', 'speed', 'distance', 'energy', 'heartRate', 'elapsed', 'hrContact',
]);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const IBD_UUID = '00002ad2-0000-1000-8000-00805f9b34fb';
const MIN = 60_000;

/** mulberry32: small deterministic PRNG in [0, 1). */
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fake timers: advance(ms) runs due timers in time order, moving now() to each one. */
class FakeClock {
  t = 1_764_000_000_000;
  #seq = 0;
  #timers = new Map();

  now = () => this.t;
  setTimeout = (fn, ms) => this.#add(fn, ms, false);
  setInterval = (fn, ms) => this.#add(fn, ms, true);
  clearTimeout = (id) => { this.#timers.delete(id); };
  clearInterval = (id) => { this.#timers.delete(id); };

  get pending() { return this.#timers.size; }

  advance(ms) {
    const end = this.t + ms;
    for (;;) {
      let nextId = null;
      let next = null;
      for (const [id, tm] of this.#timers) {
        if (tm.at <= end && (!next || tm.at < next.at)) { nextId = id; next = tm; }
      }
      if (!next) break;
      this.t = next.at;
      if (next.repeat) next.at += next.ms;
      else this.#timers.delete(nextId);
      next.fn();
    }
    this.t = end;
  }

  #add(fn, ms, repeat) {
    const id = ++this.#seq;
    const delay = Math.max(repeat ? 1 : 0, ms | 0);
    this.#timers.set(id, { fn, at: this.t + delay, ms: delay, repeat });
    return id;
  }
}

/**
 * The tests below written before contract v2 exercise the auto-pedalling rider model, so they opt in
 * with autoPedal: true (v2's default is an idle rider; see the v2 tests at the end of this file).
 */
function makeSim(seed = 1, opts = { autoPedal: true }) {
  const clock = new FakeClock();
  const sim = new SimulatedBike({
    ...opts,
    setInterval: clock.setInterval, clearInterval: clock.clearInterval,
    setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout,
    now: clock.now, random: seeded(seed),
  });
  const readings = [];
  const states = [];
  sim.on('data', (r) => readings.push(r));
  sim.on('state', (s) => states.push(s));
  return { sim, clock, readings, states };
}

async function connected(seed, opts) {
  const ctx = makeSim(seed, opts);
  const p = ctx.sim.connect();
  ctx.clock.advance(600);
  assert.equal(await p, true);
  return ctx;
}

function assertReading(r) {
  assert.equal(r.source, 'bike');
  for (const [key, value] of Object.entries(r)) {
    assert.ok(FIELDS.has(key), `unexpected field ${key}`);
    if (key === 'first') assert.equal(value, true);
    else if (key !== 'source') assert.ok(Number.isFinite(value), `${key} = ${value}`);
  }
  for (const key of ['at', 'power', 'cadence', 'speed', 'distance', 'energy', 'elapsed']) {
    assert.ok(key in r, `missing ${key}`);
  }
  assert.ok(!('resistance' in r), 'a TEB6 sends no resistance field');
  assert.ok(r.cadence >= 0);
  assert.equal(r.speed, Math.round(r.cadence * 0.2579 * 100) / 100);
  assert.equal(r.power, Math.floor((r.cadence * 1.25) / 5) * 5);
  assert.equal(r.power % 5, 0);
  if ('heartRate' in r) assert.ok(Number.isInteger(r.heartRate) && r.heartRate >= 40 && r.heartRate <= 240);
}

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};
const mean = (xs) => xs.reduce((sum, x) => sum + x, 0) / xs.length;

test('lifecycle: idle → connecting → connected after ~600 ms → disconnected', async () => {
  const { sim, clock, readings, states } = makeSim();
  const infos = [];
  sim.on('info', (p) => infos.push(p));
  assert.equal(SimulatedBike.isSupported(), true);
  assert.equal(sim.state, 'idle');
  assert.deepEqual(sim.info, { id: 'sim', name: 'Demo bike', protocol: 'sim' });
  assert.deepEqual(sim.capabilities, TEB6_CAPS);
  assert.equal(sim.lastError, null);
  assert.deepEqual(sim.getGattTree(), []);

  const p = sim.connect();
  assert.equal(sim.state, 'connecting');
  clock.advance(599);
  assert.equal(sim.state, 'connecting');
  clock.advance(1);
  assert.equal(sim.state, 'connected');
  assert.equal(await p, true);
  assert.equal(await sim.connect(), true);           // already connected: no new attempt
  assert.equal(await sim.reconnectKnown('sim'), true);
  assert.deepEqual(states, ['connecting', 'connected']);
  assert.equal(infos.length, 1);
  assert.equal(infos[0].info.protocol, 'sim');
  assert.equal(infos[0].info.name, 'Demo bike');
  assert.deepEqual(infos[0].capabilities, TEB6_CAPS);
  assert.equal(sim.info.battery, 87);

  clock.advance(5000);
  assert.equal(readings.length, 5);
  const lastBefore = readings.at(-1);
  await sim.disconnect();
  assert.equal(sim.state, 'disconnected');
  assert.deepEqual(states, ['connecting', 'connected', 'disconnected']);
  clock.advance(10_000);
  assert.equal(readings.length, 5, 'no readings after disconnect');
  assert.equal(clock.pending, 0, 'no timers left behind');
  await sim.disconnect();                             // idempotent
  assert.equal(states.length, 3);

  // A new connection is a fresh console session: counters start again.
  const again = sim.connect();
  clock.advance(600 + 1000);
  assert.equal(await again, true);
  assert.ok(readings.at(-1).distance <= lastBefore.distance);
  assert.equal(readings.at(-1).elapsed, 1);
});

test('connect attempts are shared; disconnect while connecting resolves them false', async () => {
  const { sim, clock, states } = makeSim();
  const a = sim.connect();
  const b = sim.reconnectKnown('some-saved-id');
  clock.advance(300);
  await sim.disconnect();
  assert.equal(await a, false);
  assert.equal(await b, false);
  clock.advance(5000);
  assert.equal(sim.state, 'disconnected');
  assert.deepEqual(states, ['connecting', 'disconnected']);
  assert.equal(clock.pending, 0);
});

test('readings: ~1 Hz, TEB6 shape, never NaN or undefined', async () => {
  const { clock, readings } = await connected(7);
  clock.advance(10 * MIN);
  assert.equal(readings.length, 600);
  readings.forEach((r, i) => {
    assertReading(r);
    if (i > 0) assert.equal(r.at - readings[i - 1].at, 1000);
  });
});

test('rider model: warm-up, steady cadence, surges, noise and occasional coasting', async () => {
  const { clock, readings } = await connected(3);
  clock.advance(30 * MIN);
  const cadence = readings.map((r) => r.cadence);
  const warm = median(cadence.slice(10, 60));
  const steady = cadence.slice(300);
  const typical = median(steady);
  assert.ok(cadence[0] > 0 && cadence[0] < warm, `starts from standstill (${cadence[0]})`);
  assert.ok(typical >= 65 && typical <= 95, `steady median ${typical}`);
  assert.ok(warm < typical - 5, `warm-up ${warm} vs steady ${typical}`);
  assert.ok(Math.max(...steady) > typical + 10, 'surges');
  assert.ok(steady.some((c) => c === 0), 'coasting breaks');
  assert.ok(new Set(steady).size > 10, 'noise');
});

test('setRider({ cadence: 0 }) stops the bike; null hands back to the model', async () => {
  const { sim, clock, readings } = await connected(5);
  clock.advance(MIN);
  sim.setRider({ cadence: 0 });
  const from = readings.length;
  clock.advance(30_000);
  const stopped = readings.slice(from);
  assert.equal(stopped.length, 30);
  for (const r of stopped) {
    assertReading(r);
    assert.equal(r.cadence, 0);
    assert.equal(r.speed, 0);
    assert.equal(r.power, 0);
  }
  for (const key of ['distance', 'energy', 'elapsed']) assert.equal(stopped[0][key], stopped.at(-1)[key]);

  sim.setRider({ cadence: 88 });                     // forced values are exact
  clock.advance(1000);
  assert.deepEqual([readings.at(-1).cadence, readings.at(-1).speed, readings.at(-1).power], [88, 22.7, 110]);

  sim.setRider({ cadence: null });
  clock.advance(30_000);
  assert.ok(readings.slice(-20).some((r) => r.cadence > 40), 'model pedals again');
  sim.setRider({ cadence: Number.NaN });             // invalid values are ignored
  clock.advance(1000);
  assertReading(readings.at(-1));
});

test('counters: distance, energy and elapsed never decrease and match the speed integral', async () => {
  const { clock, readings } = await connected(11);
  clock.advance(30 * MIN);
  let integral = 0;
  readings.forEach((r, i) => {
    integral += r.speed / 3.6;
    if (i === 0) return;
    for (const key of ['distance', 'energy', 'elapsed']) {
      assert.ok(r[key] >= readings[i - 1][key], `${key} decreased at ${i}`);
    }
  });
  const last = readings.at(-1);
  assert.ok(Math.abs(last.distance - integral) <= 1, `${last.distance} vs ${integral}`);
  assert.ok(last.distance > 5000, `distance ${last.distance}`);
  assert.ok(last.energy > 50 && last.energy < 400, `energy ${last.energy}`);
  assert.ok(last.elapsed > 1500 && last.elapsed <= 1800, `elapsed ${last.elapsed}`);
});

test('heart rate only while the grips are held, and it lags effort', async () => {
  const { sim, clock, readings } = await connected(9);
  clock.advance(10 * MIN);
  const withHr = readings.filter((r) => 'heartRate' in r).length;
  assert.ok(withHr > 60 && withHr < 540, `model toggles the grips (${withHr} of 600 with HR)`);

  sim.setRider({ grips: false });
  let from = readings.length;
  clock.advance(2 * MIN);
  assert.ok(readings.slice(from).every((r) => !('heartRate' in r)));

  sim.setRider({ grips: true, cadence: 0 });
  from = readings.length;
  clock.advance(4 * MIN);
  const rest = readings.at(-1).heartRate;
  sim.setRider({ cadence: 90 });
  clock.advance(3000);
  const early = readings.at(-1).heartRate;
  clock.advance(117_000);
  const late = readings.at(-1).heartRate;
  assert.ok(readings.slice(from).every((r) => Number.isInteger(r.heartRate)), 'HR in every reading');
  assert.ok(early - rest < 15, `HR does not jump (${rest} → ${early})`);
  assert.ok(late - rest > 45, `HR follows effort (${rest} → ${late})`);
});

test('setLevel: a higher knob level lowers the modelled cadence slightly', async () => {
  const easy = await connected(21);
  const hard = await connected(21);
  assert.equal(easy.sim.setLevel(1), 1);
  assert.equal(hard.sim.setLevel(16), 16);
  easy.clock.advance(20 * MIN);
  hard.clock.advance(20 * MIN);
  const ratio = mean(hard.readings.map((r) => r.cadence)) / mean(easy.readings.map((r) => r.cadence));
  assert.ok(ratio > 0.8 && ratio < 0.9, `cadence ratio ${ratio}`);
  hard.readings.forEach(assertReading);              // power still follows cadence only

  const { sim } = easy;
  assert.equal(sim.setLevel(99), 16);
  assert.equal(sim.setLevel(-3), 1);
  assert.equal(sim.setLevel(Number.NaN), 1);
  assert.equal(sim.setLevel(null), 1);
  assert.equal(sim.setLevel('8'), 8);
  assert.equal(sim.level, 8);
});

test('simulateDrop: reconnecting → connected after ms, silent meanwhile, counters restart', async () => {
  const { sim, clock, readings, states } = await connected(13);
  clock.advance(2 * MIN);
  const before = readings.at(-1);
  const count = readings.length;

  assert.equal(sim.simulateDrop(8000), true);
  assert.equal(sim.state, 'reconnecting');
  assert.equal(typeof sim.lastError, 'string');
  clock.advance(7999);
  assert.equal(sim.state, 'reconnecting');
  assert.equal(readings.length, count, 'no readings while the console sleeps');
  clock.advance(1);
  assert.equal(sim.state, 'connected');
  assert.equal(sim.lastError, null);
  clock.advance(5000);
  assert.equal(readings.length, count + 5);
  const after = readings[count];
  assertReading(after);
  assert.equal(after.at - before.at, 8000 + 1000);
  assert.ok(after.distance < before.distance, 'the woken console restarts its counters');
  assert.deepEqual(states.slice(-2), ['reconnecting', 'connected']);

  // Counters kept, and a connect() during the drop resolves once the bike is back.
  const kept = readings.at(-1);
  assert.equal(sim.simulateDrop(3000, { resetCounters: false }), true);
  const waiting = sim.connect();
  clock.advance(3000);
  assert.equal(await waiting, true);
  clock.advance(1000);
  for (const key of ['distance', 'energy', 'elapsed']) assert.ok(readings.at(-1)[key] >= kept[key]);

  await sim.disconnect();
  assert.equal(sim.simulateDrop(1000), false, 'only while connected');
});

test('simulateDrop of 5 min or more: the reconnect loop gives up with an error', async () => {
  const { sim, clock, states } = await connected(17);
  const errors = [];
  sim.on('error', (msg) => errors.push(msg));
  sim.simulateDrop(Infinity);
  const waiting = sim.connect();
  clock.advance(5 * MIN - 1);
  assert.equal(sim.state, 'reconnecting');
  clock.advance(1);
  assert.equal(sim.state, 'disconnected');
  assert.equal(await waiting, false);
  assert.equal(errors.length, 1);
  assert.equal(sim.lastError, errors[0]);
  assert.deepEqual(states, ['connecting', 'connected', 'reconnecting', 'disconnected']);
  assert.equal(clock.pending, 0);

  const again = sim.connect();
  clock.advance(600);
  assert.equal(await again, true);
  assert.equal(sim.lastError, null);
});

test('disconnect() during a drop cancels the reconnect', async () => {
  const { sim, clock, readings, states } = await connected(19);
  sim.simulateDrop(5000);
  await sim.disconnect();
  clock.advance(MIN);
  assert.equal(sim.state, 'disconnected');
  assert.equal(readings.length, 0);
  assert.deepEqual(states, ['connecting', 'connected', 'reconnecting', 'disconnected']);
  assert.equal(clock.pending, 0);
});

test('deterministic with a seeded random', async () => {
  const a = await connected(42);
  const b = await connected(42);
  const c = await connected(43);
  for (const ctx of [a, b, c]) {
    ctx.sim.setLevel(6);
    ctx.clock.advance(5 * MIN);
  }
  assert.equal(a.readings.length, 300);
  assert.deepEqual(a.readings, b.readings);
  assert.notDeepEqual(a.readings.map((r) => r.cadence), c.readings.map((r) => r.cadence));
});

test('controls: no resistance/ERG/simulation; start/pause/stop acknowledged when connected', async () => {
  const { sim, clock } = makeSim();
  const statuses = [];
  sim.on('machine-status', (s) => statuses.push(s));
  assert.equal(await sim.startWorkout(), false, 'not connected');
  const p = sim.connect();
  clock.advance(600);
  await p;
  assert.equal(await sim.setResistance(8), false);
  assert.equal(await sim.setResistance(undefined), false);
  assert.equal(await sim.setTargetPower(150), false);
  assert.equal(await sim.setSimulation({ grade: 2 }), false);
  assert.equal(await sim.startWorkout(), true);
  assert.equal(await sim.pauseWorkout(), true);
  assert.equal(await sim.stopWorkout(), true);
  assert.deepEqual(statuses, [                       // same shapes as ftms.js parseMachineStatus()
    { code: 0x04, name: 'startedOrResumedByUser' },
    { code: 0x02, name: 'stoppedOrPausedByUser', control: 'pause' },
    { code: 0x02, name: 'stoppedOrPausedByUser', control: 'stop' },
  ]);
  const tx = sim.getLog().filter((e) => e.kind === 'tx').map((e) => e.hex);
  assert.deepEqual(tx, ['00', '07', '08 02', '08 01'], 'Request Control once, then the commands');
  assert.ok(sim.getLog().every((e) => !/NaN|undefined/.test(e.text)));
});

test('getLog: synthetic diagnostics ring buffer; getGattTree: TEB6-like services', async () => {
  const { sim, clock, readings } = await connected(23);
  const emitted = [];
  sim.on('log', (e) => emitted.push(e));
  clock.advance(10 * MIN);
  const log = sim.getLog();
  assert.equal(log.length, 500, 'capped at 500 entries');
  assert.ok(emitted.length > 500);
  assert.deepEqual(log.at(-1), emitted.at(-1));
  for (const e of log) {
    assert.ok(Number.isFinite(e.at));
    assert.ok(['info', 'rx', 'tx', 'error'].includes(e.kind));
    assert.equal(typeof e.text, 'string');
  }

  // The last Indoor Bike Data frame decodes (FTMS flags 0x0B54) to the last reading.
  const last = readings.at(-1);
  const frame = log.filter((e) => e.uuid === IBD_UUID).at(-1);
  assert.equal(frame.at, last.at);
  const bytes = Uint8Array.from(frame.hex.split(' '), (h) => parseInt(h, 16));
  const v = new DataView(bytes.buffer);
  assert.equal(bytes.length, 19);
  assert.equal(v.getUint16(0, true), 0x0b54);
  assert.equal(v.getUint16(2, true) / 100, last.speed);
  assert.equal(v.getUint16(4, true) / 2, last.cadence);
  assert.equal(v.getUint16(6, true) + (v.getUint8(8) << 16), last.distance);
  assert.equal(v.getInt16(9, true), last.power);
  assert.equal(v.getUint16(11, true), last.energy);
  assert.equal(v.getUint8(16), 0, 'FTMS HR field stays 0 (grip HR comes on 0x2A37)');
  assert.equal(v.getUint16(17, true), last.elapsed);

  log[0].text = 'mutated';
  assert.notEqual(sim.getLog()[0].text, 'mutated', 'getLog returns copies');

  const tree = sim.getGattTree();
  const ftms = tree.find((s) => s.uuid === '00001826-0000-1000-8000-00805f9b34fb');
  assert.ok(ftms, 'Fitness Machine service');
  assert.equal(ftms.name, 'Fitness Machine');
  const ibd = ftms.characteristics.find((c) => c.uuid === IBD_UUID);
  assert.deepEqual([ibd.name, ibd.properties], ['Indoor Bike Data', ['notify']]);
  assert.ok(tree.some((s) => s.uuid === '0000fff0-0000-1000-8000-00805f9b34fb'), 'FitShow FFF0');
  assert.ok(tree.some((s) => s.uuid === '0000180d-0000-1000-8000-00805f9b34fb'), 'Heart Rate 180D');
  for (const s of tree) {
    assert.match(s.uuid, UUID_RE);
    assert.equal(typeof s.name, 'string');
    for (const c of s.characteristics) {
      assert.match(c.uuid, UUID_RE);
      assert.ok(Array.isArray(c.properties) && c.properties.length > 0);
    }
  }
  tree.length = 0;
  assert.ok(sim.getGattTree().length >= 5, 'getGattTree returns a fresh copy');
});

test('defaults to the global timers, clock and random', async () => {
  const sim = new SimulatedBike();
  const cancelled = sim.connect();
  await sim.disconnect();
  assert.equal(await cancelled, false);

  const readings = [];
  sim.on('data', (r) => readings.push(r));
  assert.equal(await sim.connect(), true);           // real ~600 ms
  await new Promise((resolve) => setTimeout(resolve, 1100));
  await sim.disconnect();
  assert.ok(readings.length >= 1);
  readings.forEach(assertReading);
});

// ---------------------------------------------------------------- contract v2 (CONTRACT_CHANGES §2.2)

/** The last logged Indoor Bike Data frame, decoded with the real FTMS parser. */
function lastFrame(sim) {
  const frame = sim.getLog().filter((e) => e.uuid === IBD_UUID).at(-1);
  return indoorBikeDataToReading(parseIndoorBikeData(Uint8Array.from(frame.hex.split(' '), (h) => parseInt(h, 16))));
}

test('v2: default teb6 with an idle rider (0 rpm at-rest frames, no grip HR) until setAutoPedal(true)', async () => {
  const { sim, clock, readings } = await connected(5, {});
  assert.equal(sim.profile, 'teb6');
  assert.equal(sim.autoPedal, false);
  clock.advance(MIN);
  assert.equal(readings.length, 60, 'the bike keeps sending its 1 Hz frames at rest');
  for (const r of readings) {
    assertReading(r);
    assert.deepEqual([r.cadence, r.speed, r.power, r.distance, r.elapsed], [0, 0, 0, 0, 0]);
    assert.ok(!('heartRate' in r), 'nobody holds the grips');
  }
  assert.equal(readings[0].first, true);
  assert.equal(readings.filter((r) => r.first).length, 1);

  assert.equal(sim.setAutoPedal(true), true);
  assert.equal(sim.autoPedal, true);
  const from = readings.length;
  clock.advance(2 * MIN);
  const riding = readings.slice(from);
  riding.forEach(assertReading);
  assert.ok(riding[0].cadence > 0 && riding[0].cadence < 40, `starts from standstill (${riding[0].cadence})`);
  assert.ok(median(riding.slice(30).map((r) => r.cadence)) > 55, 'pedals on its own');
  assert.ok(riding.some((r) => 'heartRate' in r), 'picks the grips up now and then');
  assert.ok(riding.at(-1).elapsed > 100);

  assert.equal(sim.setAutoPedal(false), false);
  clock.advance(10_000);
  assert.equal(readings.at(-1).cadence, 0, 'coasted to a stop');
  assert.ok(!('heartRate' in readings.at(-1)));
  const resting = readings.at(-1);
  clock.advance(5_000);
  assert.equal(readings.at(-1).distance, resting.distance);
});

test('v2: setRider({ cadence }) pedals an idle rider; holdGrips (alias grips) holds the HR grips', async () => {
  const { sim, clock, readings } = await connected(6, {});
  sim.setRider({ cadence: 85 });
  clock.advance(1000);
  const r = readings.at(-1);
  assert.deepEqual([r.cadence, r.speed, r.power], [85, 21.92, 105]);
  assert.ok(!('heartRate' in r), 'HR only while holdGrips is true');
  sim.setRider({ holdGrips: true });
  clock.advance(1000);
  assert.ok(Number.isInteger(readings.at(-1).heartRate));
  sim.setRider({ holdGrips: false });
  clock.advance(1000);
  assert.ok(!('heartRate' in readings.at(-1)));
  sim.setRider({ grips: true });                    // the older key still works
  clock.advance(1000);
  assert.ok('heartRate' in readings.at(-1));
  sim.setRider({ holdGrips: null });                // back to the model: an idle rider lets go
  clock.advance(1000);
  assert.ok(!('heartRate' in readings.at(-1)));
  sim.setRider({ cadence: null });
  clock.advance(5000);
  assert.equal(readings.at(-1).cadence, 0, 'idle again: the crank coasts to a stop');
});

test('v2: smart profile has full capabilities; resistance, ERG and simulation change the modelled power', async () => {
  const { sim, clock, readings } = await connected(8, { profile: 'smart' });
  const statuses = [];
  sim.on('machine-status', (s) => statuses.push(s));
  assert.equal(sim.profile, 'smart');
  assert.deepEqual(sim.capabilities, {
    power: true, cadence: true, speed: true, distance: true, energy: true, heartRate: true, resistance: true,
    resistanceControl: { min: 1, max: 32, step: 1 }, powerControl: { min: 0, max: 800, step: 1 }, simulation: true,
  });
  sim.capabilities.resistanceControl.max = 99;
  assert.equal(sim.capabilities.resistanceControl.max, 32, 'a copy');
  assert.deepEqual([sim.info.id, sim.info.name, sim.info.protocol], ['sim-smart', 'Demo smart bike', 'sim']);
  const ftms = sim.getGattTree().find((s) => s.name === 'Fitness Machine');
  assert.deepEqual(ftms.characteristics.map((c) => c.name), ['Fitness Machine Feature', 'Indoor Bike Data',
    'Training Status', 'Supported Resistance Level Range', 'Supported Power Range', 'Fitness Machine Control Point',
    'Fitness Machine Status']);

  const power = () => {
    clock.advance(1000);
    return readings.at(-1).power;
  };
  sim.setRider({ cadence: 80 });
  assert.equal(power(), 106, 'level 8 at 80 rpm');
  assert.equal(readings.at(-1).resistance, 8);
  assert.ok(readings.at(-1).speed > 20 && readings.at(-1).speed < 30, `physics speed ${readings.at(-1).speed}`);
  assert.equal(await sim.setResistance(16), true);
  assert.equal(power(), 163);
  assert.equal(readings.at(-1).resistance, 16);
  const slower = readings.at(-1).speed;
  assert.equal(await sim.setResistance(99), true);
  assert.equal(sim.level, 32, 'clamped to the range');
  assert.equal(power(), 278);
  assert.ok(readings.at(-1).speed > slower, 'more power, more speed');
  assert.equal(await sim.setResistance('8'), false, 'not a number');
  assert.equal(await sim.setTargetPower(200), true);
  assert.equal(power(), 200, 'ERG holds the target');
  sim.setRider({ cadence: 15 });
  assert.equal(power(), 100, 'below 30 rpm the brake cannot hold it');
  sim.setRider({ cadence: 0 });
  assert.equal(power(), 0);
  assert.equal(readings.at(-1).speed, 0);
  sim.setRider({ cadence: 80 });
  assert.equal(await sim.setSimulation({ grade: 4 }), true);
  assert.equal(power(), 178, 'grade 4 % = level 18');
  assert.equal(readings.at(-1).resistance, 18);
  const last = readings.at(-1);
  assert.deepEqual(lastFrame(sim), {
    speed: last.speed, cadence: last.cadence, distance: last.distance, resistance: last.resistance,
    power: last.power, energy: last.energy, elapsed: last.elapsed,
  }, 'the logged 0x0B74 frame decodes to the reading');
  readings.slice(1).forEach((x) => assert.ok(!('first' in x)));

  assert.deepEqual(statuses, [
    { code: 0x07, name: 'targetResistanceLevelChanged', targetResistance: 16 },
    { code: 0x07, name: 'targetResistanceLevelChanged', targetResistance: 32 },
    { code: 0x08, name: 'targetPowerChanged', targetPower: 200 },
    { code: 0x12, name: 'indoorBikeSimulationParametersChanged', windSpeed: 0, grade: 4, crr: 0.004, cw: 0.51 },
  ]);
  const tx = sim.getLog().filter((e) => e.kind === 'tx').map((e) => e.hex);
  assert.deepEqual(tx, ['00', '04 a0 00', '04 40 01', '05 c8 00', '11 00 00 90 01 28 33']);
  await sim.disconnect();
  assert.equal(await sim.setTargetPower(150), false, 'not connected');

  const unknown = new SimulatedBike({ profile: 'peloton', setTimeout: () => 0, setInterval: () => 0 });
  assert.equal(unknown.profile, 'teb6');
  assert.ok(unknown.getLog().some((e) => e.kind === 'error' && /Unknown simulator profile/.test(e.text)));
});

test('v2: dropConnection() counts down like the real loop and is back after 8 s; Reading.first again', async () => {
  const { sim, clock, readings, states } = await connected(13);
  const retries = [];
  sim.on('retry', (x) => retries.push(x));
  clock.advance(30_000);
  const t0 = clock.t;
  assert.equal(sim.dropConnection(), true);
  assert.equal(sim.state, 'reconnecting');
  assert.equal(sim.lastErrorCode, null);
  assert.deepEqual(retries, [{ attempt: 1, nextRetryAt: t0 + 1000, errorCode: null }]);
  assert.equal(sim.reconnectAttempt, 1);
  assert.equal(sim.nextRetryAt, t0 + 1000);
  clock.advance(7000);
  assert.deepEqual(retries.map((x) => [x.attempt, x.nextRetryAt - t0]), [[1, 1000], [2, 3000], [3, 7000], [4, 8000]],
    'the 15 s try is moved to the wake-up at 8 s');
  assert.equal(sim.reconnectAttempt, 4);
  const count = readings.length;
  clock.advance(999);
  assert.equal(sim.state, 'reconnecting');
  clock.advance(1);
  assert.equal(sim.state, 'connected');
  assert.equal(sim.reconnectAttempt, 0);
  assert.equal(sim.nextRetryAt, null);
  clock.advance(2000);
  assert.equal(readings.length, count + 2);
  assert.equal(readings[count].first, true);
  assert.ok(!('first' in readings[count + 1]));
  assert.deepEqual(states.slice(-2), ['reconnecting', 'connected']);
  assert.equal(retries.length, 4);
  await sim.disconnect();
  assert.equal(sim.dropConnection(), false, 'only while connected');
  assert.equal(clock.pending, 0);
});

test('v2: setRetryForever(true) keeps a long drop retrying past 5 minutes; reconnect() ends it', async () => {
  const { sim, clock, readings } = await connected(17);
  const retries = [];
  const errors = [];
  sim.on('retry', (x) => retries.push(x));
  sim.on('error', (e) => errors.push(e));
  sim.setRetryForever(true);
  sim.dropConnection(Infinity);
  clock.advance(20 * MIN);
  assert.equal(sim.state, 'reconnecting');
  assert.deepEqual(errors, []);
  const gaps = retries.slice(4).map((x, i) => x.nextRetryAt - retries[i + 3].nextRetryAt);
  assert.ok(gaps.length > 100 && gaps.every((g) => g === 10_000), 'every 10 s after the backoff');
  const back = sim.reconnect();                     // "Reconnect now"
  assert.equal(sim.nextRetryAt, null);
  clock.advance(600);
  assert.equal(await back, true);
  clock.advance(1000);
  assert.equal(readings.at(-1).first, true);

  sim.setRetryForever(false);
  sim.dropConnection(Infinity);
  clock.advance(296_000);
  assert.equal(sim.nextRetryAt, null, 'the last window of the 5 minutes only waits to give up');
  sim.setRetryForever(true);                        // a ride starts: plan a real retry again
  assert.equal(sim.nextRetryAt, clock.t + 10_000);
  clock.advance(10 * MIN);
  assert.equal(sim.state, 'reconnecting');
  sim.setRetryForever(false);                       // the ride ended long after the 5 minutes
  clock.advance(10_000);
  assert.equal(sim.state, 'disconnected');
  assert.equal(errors.length, 1);
  assert.equal(clock.pending, 0);
});

test('v2: setRetryForever(false) never leaves a countdown to a try past 5 minutes (real-loop parity) [regression]', async () => {
  const { sim, clock } = await connected(18);
  const retries = [];
  const errors = [];
  sim.on('retry', (x) => retries.push(x));
  sim.on('error', (e) => errors.push(e));
  sim.setRetryForever(true);
  const t0 = clock.t;
  sim.dropConnection(Infinity);
  clock.advance(296_000);
  assert.equal(sim.nextRetryAt, t0 + 305_000, 'ride mode planned a try past 5:00');
  const announced = retries.length;
  sim.setRetryForever(false);                       // the ride ended at 4:56
  assert.equal(sim.nextRetryAt, null);
  clock.advance(3_999);
  assert.equal(sim.state, 'reconnecting');
  clock.advance(1);
  assert.equal(sim.state, 'disconnected', 'gives up at 5:00, not at the planned 5:05');
  assert.equal(retries.length, announced);
  assert.equal(errors.length, 1);

  const again = sim.connect();
  clock.advance(600);
  assert.equal(await again, true);
  sim.setRetryForever(true);
  sim.dropConnection(Infinity);
  clock.advance(7 * MIN);
  sim.setRetryForever(false);                       // the ride ended 7 min into the drop
  assert.equal(sim.nextRetryAt, null);
  assert.equal(sim.state, 'reconnecting', 'no state change inside the call');
  clock.advance(0);
  assert.equal(sim.state, 'disconnected');
  assert.equal(errors.length, 2);
  assert.equal(clock.pending, 0);
});

test('v2: a "state" listener calling reconnect() during dropConnection(): one answer ~600 ms later, no stray countdown [regression]', async () => {
  const { sim, clock, states } = await connected(20);
  const retries = [];
  sim.on('retry', (x) => retries.push(x));
  let calls = 0;
  sim.on('state', (s) => {
    if (s === 'reconnecting' && calls++ === 0) sim.reconnect();
  });
  assert.equal(sim.dropConnection(60_000), true);
  assert.deepEqual(retries, [], 'the console answers at once: nothing to count down');
  assert.equal(sim.reconnectAttempt, 1);
  assert.equal(sim.nextRetryAt, null);
  clock.advance(599);
  assert.equal(sim.state, 'reconnecting');
  clock.advance(1);
  assert.equal(sim.state, 'connected');
  assert.deepEqual(states.slice(-2), ['reconnecting', 'connected']);
  await sim.disconnect();
  assert.equal(clock.pending, 0);
});

test('v2: reconnect(), canReconnect, lastDataAt, lastErrorCode', async () => {
  const { sim, clock, readings, states } = makeSim(4);
  assert.equal(sim.canReconnect, false);
  assert.equal(await sim.reconnect(), false, 'never connected');
  assert.equal(sim.state, 'idle');
  assert.equal(sim.lastDataAt, null);
  assert.equal(sim.lastErrorCode, null);
  const first = sim.connect();
  clock.advance(600);
  assert.equal(await first, true);
  assert.equal(sim.canReconnect, true);
  assert.equal(sim.lastDataAt, null);
  clock.advance(1000);
  assert.equal(sim.lastDataAt, readings.at(-1).at);
  assert.equal(await sim.reconnect(), true, 'already connected');
  await sim.disconnect();
  assert.equal(sim.canReconnect, true, 'stays true once connected');
  const again = sim.reconnect();
  assert.equal(sim.state, 'connecting');
  clock.advance(600);
  assert.equal(await again, true);
  assert.deepEqual(states, ['connecting', 'connected', 'disconnected', 'connecting', 'connected']);
  clock.advance(1000);
  assert.equal(readings.at(-1).first, true);

  sim.dropConnection(60_000);
  const now = sim.reconnect();                      // the console answers at once
  assert.equal(sim.reconnectAttempt, 1);
  assert.equal(sim.nextRetryAt, null);
  clock.advance(600);
  assert.equal(await now, true);
  assert.equal(sim.state, 'connected');
  assert.equal(sim.lastErrorCode, null);
  await sim.disconnect();
  assert.equal(clock.pending, 0);
});

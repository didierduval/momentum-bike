// Adversarial scenarios for js/ride/recorder.js: jittery / late / bursty tick() schedules, phone sleep (Date.now
// jumping hours), readings stamped in the future or the past, cadence flapping at the thresholds, disconnects and
// manual pauses racing the 3-sample auto-pause, laps at second 0, finishing while paused, restore() + catch-up,
// level changes on tick boundaries, strap drop-outs, console counters resetting or bursting, 4-hour rides, and a
// seeded fuzz run that checks the stream / clock invariants after every step. Run: node --test tests/recorder-adversarial.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RECORDER_EVENTS, RECORDER_RULES, RideRecorder } from '../js/ride/recorder.js';
import * as m from '../js/ride/metrics.js';
import { T0, TEB6, TEB6_INFO, assertClean, makeSettings, rig } from './recorder-rig.mjs';

const R = RECORDER_RULES;
const PEDAL = { cadence: 85 };
const STOP = { cadence: 0 };
const nonDecreasing = (list) => list.every((v, k) => k === 0 || v >= list[k - 1]);

/** Deterministic PRNG (mulberry32) so every "random" schedule is reproducible. */
function prng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Advance the rig clock by `ms` and ingest one bike Reading stamped now — no tick(). */
function feed(r, ms, fields) {
  r.clock.now += ms;
  r.rec.ingest({ source: 'bike', at: r.clock.now, ...fields });
}

/** `sec` seconds of readings at +500 ms, no tick() at all (a page whose timers are throttled). */
function feedOnly(r, sec, fields) {
  for (let i = 0; i < sec; i += 1) {
    feed(r, 500, typeof fields === 'function' ? fields(i) : fields);
    r.clock.now += 500;
  }
}

/** First broken stream invariant (equal column lengths, strictly increasing whole t, finite monotone totals). */
function streamProblem(st) {
  const n = st.t.length;
  for (const key of m.STREAM_KEYS) if (!Array.isArray(st[key]) || st[key].length !== n) return `${key} length`;
  for (let i = 0; i < n; i += 1) {
    if (!Number.isInteger(st.t[i]) || st.t[i] < 0) return `t[${i}] = ${st.t[i]}`;
    if (i && st.t[i] <= st.t[i - 1]) return `t not increasing at ${i}: ${st.t[i - 1]} → ${st.t[i]}`;
    for (const key of ['power', 'cadence', 'speed', 'hr', 'resistance']) {
      if (st[key][i] !== null && !Number.isFinite(st[key][i])) return `${key}[${i}] = ${st[key][i]}`;
    }
    for (const key of ['distance', 'kcal']) {
      if (!Number.isFinite(st[key][i]) || st[key][i] < 0) return `${key}[${i}] = ${st[key][i]}`;
      if (i && st[key][i] < st[key][i - 1]) return `${key} decreases at ${i}`;
    }
  }
  return null;
}

/** First broken lap invariant (contiguous, start at 0, open last lap). */
function lapProblem(laps, n) {
  if (!laps.length) return null;
  if (laps[0].startIdx !== 0) return 'first lap does not start at 0';
  for (let k = 0; k < laps.length; k += 1) {
    const lap = laps[k];
    if (lap.startIdx > n) return `lap ${k} starts after the last sample`;
    const last = k === laps.length - 1;
    if (last ? lap.endIdx !== null : lap.endIdx !== laps[k + 1].startIdx) return `lap ${k} endIdx ${lap.endIdx}`;
    if (!last && lap.endIdx <= lap.startIdx) return `lap ${k} is empty`;
  }
  return null;
}

// ---- RECORDER_RULES rows at their edges ----------------------------------------------------------------------

test('rules: pedalling from 10 rpm, stopped below 5 rpm; the 5–10 rpm band neither starts, pauses nor resumes', () => {
  const r = rig();
  r.run(5, { cadence: 9.9 });
  assert.deepEqual([r.rec.state, r.rec.stats().pedalling], ['idle', false]);
  r.run(2, { cadence: 10 });
  assert.equal(r.rec.state, 'riding');
  r.run(10, { cadence: 5 });   // not stopped: recorded (and moving, D6)
  assert.deepEqual([r.rec.state, r.rec.streams.t.length, r.rec.stats().movingSec], ['riding', 12, 12]);
  r.run(3, { cadence: 4.9 });
  assert.deepEqual([r.rec.state, r.rec.pauseReason, r.rec.streams.t.length], ['paused', 'auto', 12]);
  r.run(10, { cadence: 9.9 });
  assert.equal(r.rec.state, 'paused', '9.9 rpm never resumes');
  r.run(2, { cadence: 10 });
  assert.equal(r.rec.state, 'riding');
});

test('rules: with the bike as power source a stop also needs ≤ 5 W; bikes without cadence use power and speed', () => {
  const b = rig({ settings: { bike: { powerSource: 'bike' } } });
  b.run(10, { cadence: 85, power: 150 });
  b.run(5, { cadence: 0, power: 50 });
  assert.deepEqual([b.rec.state, b.rec.streams.t.length], ['riding', 15], 'cadence 0 with 50 W is not a stop');
  b.run(3, { cadence: 0, power: 5 });
  assert.equal(b.rec.state, 'paused');

  const powerOnly = { power: true, speed: true, cadence: false, distance: false, energy: false, heartRate: false,
    resistance: false, resistanceControl: null, powerControl: null, simulation: false };
  const p = rig({ caps: powerOnly });
  assert.equal(p.rec.sources.power, 'bike');
  p.run(5, { power: 9.9, speed: 12 });
  assert.equal(p.rec.state, 'idle', 'no cadence: pedalling needs ≥ 10 W');
  p.run(2, { power: 10, speed: 12 });
  assert.equal(p.rec.state, 'riding');
  p.run(5, { power: 5, speed: 1.5 });
  assert.equal(p.rec.state, 'riding', 'a speed above 1 km/h is not a stop');
  p.run(3, { power: 5, speed: 1 });
  assert.deepEqual([p.rec.state, p.rec.pauseReason], ['paused', 'auto']);
  assert.equal(p.rec.stats().movingSec, 7, 'moving = power ≥ 1 W without cadence');
});

test('cadence flapping 4 ↔ 11 rpm never auto-pauses, auto-starts or auto-resumes; only 2 pedalling in a row count', () => {
  const r = rig();
  r.run(6, (i) => ({ cadence: i % 2 ? 9 : 11 }));
  assert.equal(r.rec.state, 'idle', '11 / 9 alternating: never 2 pedalling samples in a row');
  r.run(2, { cadence: 11 });
  assert.equal(r.rec.state, 'riding');
  const shown = [];
  r.run(60, (i) => ({ cadence: i % 2 ? 11 : 4 }), { onStep: () => shown.push(r.rec.stats().movingSec) });
  assert.equal(r.rec.state, 'riding');
  assert.equal(r.rec.streams.t.length, 62, 'every flapping second is recorded');
  assert.ok(nonDecreasing(shown));
  r.run(2, { cadence: 4 });
  r.run(1, { cadence: 7 });   // 2 stopped, then neither: the held seconds are recorded, no pause
  assert.deepEqual([r.rec.state, r.rec.streams.t.length], ['riding', 65]);
  r.run(3, { cadence: 2 });
  assert.equal(r.rec.state, 'paused');
  r.run(20, (i) => ({ cadence: i % 2 ? 10 : 9 }));
  assert.equal(r.rec.state, 'paused');
  r.run(2, { cadence: 10 });
  assert.equal(r.rec.state, 'riding');
  assert.deepEqual(r.of('autopause').length, 1);
});

test('rules: auto-lap with both a time and a distance set closes on its own marks from the ride start', () => {
  const r = rig({ settings: { ride: { autoLapMin: 5, autoLapKm: 5 } } });
  r.run(260, { cadence: 85, speed: 72 });   // 20 m/s: 5 km after 250 s, before 5 min
  assert.deepEqual(r.of('lap').map((l) => l.endIdx), [250]);
  r.run(300, { cadence: 85, speed: 36 });   // 10 m/s: 5 min of the ride at 300 s (2.13.6: marks from the ride start)
  assert.deepEqual(r.of('lap').map((l) => [l.endIdx, l.auto]), [[250, true], [300, true]]);
  assert.deepEqual(r.rec.laps.map((l) => l.trigger ?? null), [null, 'distance', 'time']);
});

test('rules: the heart-rate zone moves after 2 samples, or at once beyond 2 % of max HR', () => {
  const r = rig({ settings: { profile: { maxHr: 200 } } });   // Z2 120–140, Z3 140–160, Z4 160–180; margin 4 bpm
  r.run(5, { cadence: 85, heartRate: 130 });
  assert.equal(r.rec.stats().hrZone, 2);
  r.run(1, { cadence: 85, heartRate: 142 });
  assert.equal(r.rec.stats().hrZone, 2, '2 bpm into Z3: first sample');
  r.run(1, { cadence: 85, heartRate: 142 });
  assert.equal(r.rec.stats().hrZone, 3);
  r.run(1, { cadence: 85, heartRate: 165 });
  assert.equal(r.rec.stats().hrZone, 4, '5 bpm beyond the edge: at once');
  r.run(6, { cadence: 85 });   // the grips are released: no HR after 5 s, no zone
  assert.deepEqual([r.rec.stats().heartRate, r.rec.stats().hrZone], [null, null]);
});

test('rules: weight, max HR, knob levels, auto-lap and auto-pause are frozen at the start', () => {
  const r = rig({ settings: { profile: { weightKg: 80, maxHr: 190 }, ride: { autoPause: true, autoLapMin: 0 } } });
  r.run(10, { cadence: 80, heartRate: 150 });
  r.patch({ profile: { weightKg: 60, maxHr: 170 }, bike: { levels: 8 }, ride: { autoPause: false, autoLapMin: 5 } });
  r.run(300, { cadence: 80, heartRate: 150 });
  let st = r.rec.stats();
  assert.deepEqual([st.levels, st.lapCount, st.weightKg, st.profileMaxHr], [16, 1, 80, 190]);
  assert.ok(Math.abs(st.wkg - st.power3s / 80) < 1e-9);
  assert.ok(Math.abs(st.hrPctMax - (100 * 150) / 190) < 1e-9);
  assert.ok(r.rec.streams.power.every((p) => p === m.estimatePower(80, 8)), 'still the 16-level scale');
  r.run(3, STOP);
  assert.equal(r.rec.state, 'paused', 'auto-pause stays on for this ride');
  r.rec.finish();
  r.rec.start();
  r.run(301, { cadence: 80, heartRate: 150 });
  st = r.rec.stats();
  assert.deepEqual([st.levels, st.lapCount, st.weightKg, st.profileMaxHr], [8, 2, 60, 170]);
  assert.equal(r.rec.streams.power[0], m.estimatePower(80, 8, { levels: 8 }));
  r.run(5, STOP);
  assert.equal(r.rec.state, 'riding', 'auto-pause off from this ride on');
});

test('lock-out: soft-pedalling at 5–10 rpm is neither pedalling nor stopped, so it keeps the lock-out armed', () => {
  // UX §7.2 defines "without pedalling" for the lock-out as cadence < 5 rpm or no data (the Stopped rule).
  const r = rig();
  r.run(10, PEDAL);
  r.rec.pause();
  r.rec.finish();
  r.run(30, { cadence: 7 });
  assert.deepEqual([r.rec.autoStartBlocked, r.rec.stats().pedalling], [true, false]);
  r.run(10, { cadence: 4 });
  assert.equal(r.rec.autoStartBlocked, false);
});

// ---- disconnects and manual pauses racing the auto-pause ----------------------------------------------------

test('disconnect during the 3-sample auto-pause window: paused from the first stopped second, nothing held is kept', () => {
  const r = rig();
  r.run(20, (i) => ({ cadence: 85, speed: 22, distance: 500 + 6 * i }));
  const shown = [];
  const watch = { onStep: () => shown.push(r.rec.stats().movingSec) };
  r.run(2, { cadence: 3, speed: 0, distance: 614 }, watch);
  assert.equal(r.rec.streams.t.length, 20, '2 stopped seconds held');
  r.rec.setBikeConnected(false);
  assert.deepEqual([r.rec.state, r.rec.pauseReason, r.rec.pausedAt], ['paused', 'disconnect', T0 + 20_000]);
  assert.deepEqual([r.rec.streams.t.length, r.of('autopause').length, r.rec.stats().pauseKind], [20, 0, 'sheet']);
  r.run(10, null, watch);
  r.rec.setBikeConnected(true);
  r.run(1, { cadence: 85, distance: 0, first: true });   // the console restarted its counter at the reconnect
  r.run(1, { cadence: 85, distance: 6 });
  assert.equal(r.rec.state, 'paused');
  r.run(1, { cadence: 85, distance: 12 });
  assert.equal(r.rec.state, 'riding');
  assert.deepEqual(r.of('autoresume'), [{ samples: 2 }]);
  assert.deepEqual(r.rec.streams.t.slice(-2), [33, 34]);
  assert.deepEqual(r.rec.streams.distance.slice(-3), [114, 120, 126]);
  assert.ok(nonDecreasing(shown));
  const st = r.rec.stats();
  assert.deepEqual([st.movingSec, st.elapsedSec, st.pausedSec], [22, 35, 13]);
});

test('a disconnect landing on the 3rd stopped second turns the auto pause into a disconnect pause', () => {
  const r = rig();
  r.run(20, PEDAL);
  r.run(2, STOP);
  feed(r, 500, STOP);
  r.clock.now += 500;   // the third stopped second has ended, tick() has not run yet
  r.clear();
  r.rec.setBikeConnected(false);
  assert.deepEqual([r.rec.state, r.rec.pauseReason, r.rec.pausedAt], ['paused', 'disconnect', T0 + 20_000]);
  assert.equal(r.rec.stats().pauseKind, 'sheet', 'the signal sheet shows at once');
  assert.deepEqual(r.of('state'), [
    { state: 'paused', reason: 'auto', prev: 'riding' },
    { state: 'paused', reason: 'disconnect', prev: 'paused' },
  ]);
  r.rec.setBikeConnected(true);
  r.run(1, { cadence: 85, first: true });
  r.run(2, PEDAL);
  assert.equal(r.rec.state, 'riding', 'a disconnect pause still resumes by pedalling');
});

test('a manual pause tapped as the 3rd stopped second ends is a manual pause (no auto-resume)', () => {
  const r = rig();
  r.run(20, PEDAL);
  r.run(2, STOP);
  feed(r, 500, STOP);
  r.clock.now += 500;
  assert.equal(r.rec.pause(), true);
  assert.deepEqual([r.rec.state, r.rec.pauseReason, r.rec.pausedAt], ['paused', 'manual', T0 + 20_000]);
  assert.equal(r.rec.pause(), false, 'already paused manually');
  r.run(5, PEDAL);
  assert.equal(r.rec.state, 'paused');
  assert.equal(r.of('nudge').length, 1);
  assert.equal(r.rec.streams.t.length, 20);
});

test('a manual pause with stopped seconds held starts at the first of them; they are paused time', () => {
  const r = rig();
  r.run(20, PEDAL);
  r.run(2, { cadence: 3 });   // moving for D6 but held: never on the clock
  assert.equal(r.rec.pause(), true);
  assert.deepEqual([r.rec.pausedAt, r.rec.streams.t.length], [T0 + 20_000, 20]);
  const st = r.rec.stats();
  assert.deepEqual([st.movingSec, st.elapsedSec, st.pausedSec, st.pauseSec], [20, 22, 2, 2]);
});

test('pause reasons only get stronger: auto → disconnect → manual, never back', () => {
  const r = rig();
  r.run(10, PEDAL);
  r.run(3, STOP);
  assert.equal(r.rec.pauseReason, 'auto');
  assert.equal(r.rec.pause('auto'), false);
  r.rec.setBikeConnected(false);
  assert.equal(r.rec.pauseReason, 'disconnect');
  assert.equal(r.rec.pause('auto'), false);
  assert.equal(r.rec.pause('disconnect'), false);
  assert.equal(r.rec.pause(), true);
  assert.equal(r.rec.pauseReason, 'manual');
  r.rec.setBikeConnected(true);
  r.rec.setBikeConnected(false);
  assert.equal(r.rec.pauseReason, 'manual');
  assert.equal(r.rec.pausedAt, T0 + 10_000, 'the pause start never moves');
});

test('a listener pausing on the auto-start sees the 2 back-filled samples already recorded', () => {
  const r = rig();
  const seen = [];
  r.rec.on('autostart', () => {
    seen.push(r.rec.streams.t.length);
    r.rec.pause();
  });
  r.run(4, PEDAL);
  assert.deepEqual(seen, [2]);
  assert.deepEqual([r.rec.state, r.rec.pauseReason, r.rec.pausedAt], ['paused', 'manual', T0 + 2000]);
  assert.equal(r.rec.streams.t.length, 2);
  assert.deepEqual(r.of('sample').map((p) => p.index), [0, 1]);
});

test('pause() at the exact end of the 2nd pedalling second auto-starts (back-filled) and then pauses', () => {
  const r = rig();
  r.run(1, PEDAL);
  feed(r, 500, PEDAL);
  r.clock.now += 500;
  assert.equal(r.rec.pause(), true);
  assert.deepEqual([r.rec.state, r.rec.pauseReason, r.rec.startedAt, r.rec.streams.t.length],
    ['paused', 'manual', T0, 2]);
  assert.deepEqual(r.types().filter((t) => t !== 'lockout'), ['state', 'autostart', 'state']);
});

// ---- laps -------------------------------------------------------------------------------------------------------

test('lap at second 0 closes nothing; after the auto-start back-fill lap 1 holds the 2 samples', () => {
  const r = rig({ settings: { ride: { autoStart: false } } });
  assert.equal(r.rec.start(), true);
  assert.equal(r.rec.lap(), null);
  r.clock.now += 400;
  assert.equal(r.rec.lap(), null, 'still no sample');
  assert.deepEqual(r.of('lap'), []);
  assert.equal(r.rec.laps.length, 1);

  const a = rig();
  a.run(2, PEDAL);
  const lap = a.rec.lap();
  assert.deepEqual([lap.index, lap.startIdx, lap.endIdx, lap.startT, lap.stats.movingSec], [1, 0, 2, 0, 2]);
  assert.deepEqual({ ...a.rec.laps[1] }, { index: 2, startIdx: 2, endIdx: null, startT: 2, trigger: 'manual' });
  assert.equal(a.rec.lap(), null, 'a second tap in the same second closes nothing');
  a.rec.pause();
  assert.equal(a.rec.lap(), null);
  const { ride } = a.rec.finish();
  assert.deepEqual(ride.laps.map((l) => [l.index, l.startIdx, l.endIdx]), [[1, 0, 2]], 'empty trailing lap dropped');
  assertClean(assert, ride, 'ride');
});

test('a manual lap flushes held stopped seconds into the closed lap; an auto-lap in the same second wins', () => {
  const r = rig();
  r.run(10, PEDAL);
  r.run(2, STOP);
  assert.equal(r.rec.lap().endIdx, 12, 'the 2 held seconds belong to the closed lap');
  r.run(3, STOP);
  assert.deepEqual([r.rec.state, r.rec.pausedAt, r.rec.streams.t.length], ['paused', T0 + 12_000, 12]);

  const c = rig({ settings: { ride: { autoLapMin: 5 } } });
  c.run(299, PEDAL);
  feed(c, 500, PEDAL);
  c.clock.now += 500;   // the 300th second ends: it completes the 5-minute lap, tick() has not run
  assert.equal(c.rec.lap(), null, 'the auto-lap closed it already; no empty manual lap');
  assert.deepEqual(c.of('lap').map((l) => [l.index, l.endIdx, l.auto]), [[1, 300, true]]);
  assert.equal(c.rec.laps.length, 2);
});

// ---- finishing while paused ------------------------------------------------------------------------------------

test('finish while auto-paused, manually paused or disconnected: the trailing pause is not part of the ride', () => {
  const a = rig();
  a.run(30, PEDAL);
  a.run(5, STOP);   // short stop phase
  assert.equal(a.rec.stats().pauseKind, 'short');
  const out = a.rec.finish();
  assert.equal(out.ride.endedAt, T0 + 30_000);
  assert.deepEqual([out.ride.summary.elapsedSec, out.ride.summary.movingSec, out.ride.summary.pausedSec], [30, 30, 0]);
  const st = a.rec.stats();
  assert.deepEqual([st.state, st.pauseKind, st.pauseSec, st.elapsedSec, st.lapCount], ['finished', null, 0, 30, 1]);
  assertClean(assert, st, 'finished stats');

  const b = rig();
  b.run(20, PEDAL);
  b.rec.pause();
  b.run(10);
  b.rec.resume();
  b.run(20, PEDAL);
  b.clock.now += 300;
  b.rec.pause();   // mid-second tap
  b.clock.now -= 300;
  b.run(100);
  const r2 = b.rec.finish().ride;
  assert.deepEqual([r2.summary.elapsedSec, r2.summary.movingSec, r2.summary.pausedSec], [50, 40, 10]);
  assert.equal(r2.endedAt, T0 + 50_300);
  assert.deepEqual(r2.laps.map((l) => [l.startIdx, l.endIdx, l.summary.elapsedSec]), [[0, 40, 50]]);

  const c = rig();
  c.run(15, PEDAL);
  c.rec.setBikeConnected(false);
  c.run(90);
  const r3 = c.rec.finish().ride;
  assert.deepEqual([r3.endedAt, r3.summary.elapsedSec, r3.summary.movingSec], [T0 + 15_000, 15, 15]);
});

// ---- restore() then immediate catch-up --------------------------------------------------------------------------

/** A recorder restored from `snap` (JSON round trip) at `clock.now`, wired like app.js (connect: bike link up). */
function restored(snap, clock, getSettings, opts = {}, { connect = true } = {}) {
  const rec = RideRecorder.restore(JSON.parse(JSON.stringify(snap)), { now: () => clock.now, getSettings, gripWarmup: false, ...opts });
  const events = [];
  for (const type of RECORDER_EVENTS) rec.on(type, (p) => events.push({ type, p }));
  rec.setCapabilities(TEB6, TEB6_INFO);
  if (connect) rec.setBikeConnected(true);
  return { rec, events, of: (type) => events.filter((e) => e.type === type).map((e) => e.p) };
}

test('restore() 30 s after a crash, then one tick(): the gap is paused time; pedalling waits for Resume', () => {
  const a = rig();
  a.run(40, (i) => ({ cadence: 85, speed: 22, distance: 1000 + 6 * i }));
  const snap = a.rec.snapshot();   // riding: the page dies right after this
  const clock = { now: a.clock.now + 30_000 };
  const b = restored(snap, clock, a.getSettings, {}, { connect: false });
  assert.equal(b.rec.tick(), 30, 'the 30 s gap is processed, nothing skipped');
  b.rec.setBikeConnected(true);
  b.rec.ingest({ source: 'bike', at: clock.now - 400, cadence: 85, distance: 1600, first: true });
  let st = b.rec.stats();
  assert.deepEqual([b.rec.state, b.rec.pauseReason, b.rec.pausedAt], ['paused', 'manual', T0 + 40_000]);
  assert.deepEqual([st.movingSec, st.elapsedSec, st.pausedSec, st.pauseSec], [40, 70, 30, 0]);
  for (let s = 0; s < 4; s += 1) {
    b.rec.ingest({ source: 'bike', at: clock.now + 500, cadence: 85, distance: 1606 + 6 * s });
    clock.now += 1000;
    b.rec.tick();
  }
  assert.equal(b.rec.state, 'paused', 'restored pauses are manual: no auto-resume');
  assert.equal(b.of('nudge').length, 1);
  b.rec.resume();
  b.rec.ingest({ source: 'bike', at: clock.now + 500, cadence: 85, distance: 1630 });
  clock.now += 1000;
  b.rec.tick();
  st = b.rec.stats();
  assert.deepEqual(b.rec.streams.t.slice(-2), [39, 74]);
  assert.equal(b.rec.streams.distance.at(-1), b.rec.streams.distance[39] + 6, 'only the post-resume delta counts');
  assert.deepEqual([st.movingSec, st.elapsedSec], [41, 75]);
});

test('restore() with pauseReason auto resumes on pedalling with back-fill after the restore gap', () => {
  const a = rig();
  a.run(40, PEDAL);
  const clock = { now: a.clock.now + 60_000 };
  const b = restored(a.rec.snapshot(), clock, a.getSettings, { pauseReason: 'auto' });
  b.rec.tick();
  assert.equal(b.rec.pauseReason, 'auto');
  for (let s = 0; s < 2; s += 1) {
    b.rec.ingest({ source: 'bike', at: clock.now + 500, cadence: 85 });
    clock.now += 1000;
    b.rec.tick();
  }
  assert.equal(b.rec.state, 'riding');
  assert.deepEqual(b.rec.streams.t.slice(-3), [39, 100, 101]);
  assert.ok(streamProblem(b.rec.streams) === null);
});

test('restore() 3 hours later: catch-up is bounded, the pause clock restarts, long-pause only after 10 min', () => {
  const a = rig();
  a.run(100, PEDAL);
  const clock = { now: a.clock.now + 3 * 3600_000 };
  const b = restored(a.rec.snapshot(), clock, a.getSettings);
  const n = b.rec.tick();
  assert.ok(n <= R.catchUpSec + 5, `processed ${n} ticks`);
  assert.deepEqual(b.of('long-pause'), []);
  const st = b.rec.stats();
  assert.deepEqual([st.pauseSec, st.pauseKind, st.movingSec, st.elapsedSec], [0, 'sheet', 100, 100 + 3 * 3600]);
  clock.now += 10 * 60_000;
  b.rec.tick();
  assert.deepEqual(b.of('long-pause'), [{ minutes: 10 }]);
  assertClean(assert, b.rec.stats(), 'stats');
});

test('restore() of a snapshot taken with 2 stopped seconds held: paused from the first of them', () => {
  const a = rig();
  a.run(20, PEDAL);
  a.run(2, { cadence: 3 });
  const snap = a.rec.snapshot();
  assert.equal(snap.pendingFrom, T0 + 20_000);
  const b = restored(snap, { now: a.clock.now }, a.getSettings);
  assert.deepEqual([b.rec.state, b.rec.pausedAt, b.rec.streams.t.length], ['paused', T0 + 20_000, 20]);
  const st = b.rec.stats();
  assert.deepEqual([st.movingSec, st.elapsedSec, st.pausedSec], [20, 22, 2]);
});

test('a mid-ride snapshot (stopped seconds held) restores and then continues exactly like the original', () => {
  const a = rig({ settings: { profile: { ftp: 200 }, ride: { autoLapMin: 5 },
    goals: { ride: { type: 'zone', value: 1800, zone: 3 } } } });
  a.rec.setRecords({ 60: 120, 300: 400, 1200: 400, 3600: 400 });
  a.run(250, (i) => ({ cadence: 70 + (i % 20), speed: 20, heartRate: 120 + (i % 15), distance: 300 + 6 * i }));
  a.run(2, { cadence: 2 });
  const b = restored(a.rec.snapshot(), a.clock, a.getSettings);
  a.rec.pause();   // the original pauses at the same moment: the held seconds become paused time on both
  assert.deepEqual([b.rec.pausedAt, b.rec.streams.t.length], [a.rec.pausedAt, a.rec.streams.t.length]);
  a.rec.resume();
  b.rec.resume();
  const both = [a.rec, b.rec];
  for (let s = 0; s < 120; s += 1) {   // every field: a restored recorder starts without the raw buffer
    a.clock.now += 500;
    const fields = { cadence: 75 + (s % 11), speed: 21, heartRate: 128 + (s % 9), distance: 9000 + 6 * s };
    for (const rec of both) rec.ingest({ source: 'bike', at: a.clock.now, ...fields });
    a.clock.now += 500;
    for (const rec of both) rec.tick();
  }
  assert.deepEqual(b.rec.streams, a.rec.streams);
  assert.deepEqual(b.rec.laps, a.rec.laps);
  const mask = (st) => ({ ...st, pauseSec: null });
  assert.deepEqual(mask(b.rec.stats()), mask(a.rec.stats()));
});

test('live PRs across a restore: a window that fired never fires again, an open one fires once beaten', () => {
  const r = rig({ settings: { bike: { powerSource: 'bike' } } });
  r.rec.setRecords({ 60: 150, 300: 210, 1200: null, 3600: null });
  r.run(100, { cadence: 85, power: 200 });
  assert.deepEqual(r.of('pr').map((p) => p.window), [60]);
  const b = restored(r.rec.snapshot(), r.clock, r.getSettings);
  b.rec.resume();
  for (let s = 0; s < 250; s += 1) {
    b.rec.ingest({ source: 'bike', at: r.clock.now + 500, cadence: 85, power: 220 });
    r.clock.now += 1000;
    b.rec.tick();
  }
  const prs = b.of('pr');
  assert.deepEqual(prs.map((p) => [p.window, Math.round(p.watts), p.prev]), [[300, 213, 210]]);
  assert.ok(b.rec.stats().best[300] >= prs[0].watts, 'the rolling best only grows after the PR');
});

test('snapshot() is a pure read and a snapshot taken inside a lap / pause listener already holds the change', () => {
  const r = rig();
  const snaps = [];
  r.rec.on('lap', () => snaps.push(['lap', r.rec.snapshot()]));
  r.rec.on('state', (p) => { if (p.state === 'paused') snaps.push(['pause', r.rec.snapshot()]); });
  r.run(20, PEDAL);
  const before = r.events.length;
  const s1 = r.rec.snapshot();
  const s2 = r.rec.snapshot();
  assert.deepEqual(s1, s2);
  assert.equal(r.events.length, before, 'no events');
  r.rec.lap();
  r.run(3, STOP);
  assert.deepEqual(snaps.map(([k]) => k), ['lap', 'pause']);
  assert.equal(snaps[0][1].laps.length, 2);
  assert.deepEqual([snaps[1][1].state, snaps[1][1].pauseReason, snaps[1][1].pausedAt], ['paused', 'auto', T0 + 20_000]);
});

// ---- phone sleep: Date.now jumps hours ---------------------------------------------------------------------------

test('phone sleep (Date.now +2 h) while riding: auto-paused at the first stale second, bounded catch-up', () => {
  const r = rig({ settings: { profile: { ftp: 200 } } });
  r.run(600, (i) => ({ cadence: 85, speed: 22, distance: 2000 + 6 * i, heartRate: 130 }));
  r.clear();
  r.clock.now += 2 * 3600_000;
  const n = r.rec.tick();
  assert.equal(n, 5 + R.catchUpSec, '2 fresh + 3 stale riding ticks, then only the last 120 s');
  assert.deepEqual([r.rec.state, r.rec.pauseReason, r.rec.pausedAt], ['paused', 'auto', T0 + 602_000]);
  assert.deepEqual(r.of('long-pause'), [{ minutes: 10 }, { minutes: 60 }]);
  let st = r.rec.stats();
  assert.deepEqual([st.movingSec, st.elapsedSec, st.pausedSec, st.pauseKind], [602, 7800, 7198, 'sheet']);
  // the console kept counting while the phone slept: none of that is ride distance
  r.run(3, (i) => ({ cadence: 85, speed: 22, distance: 9000 + 6 * i }));
  assert.equal(r.rec.state, 'riding');
  const s = r.rec.streams;
  assert.deepEqual(s.t.slice(-3), [7800, 7801, 7802]);
  assert.deepEqual(s.distance.slice(-4).map((d) => d - s.distance[601]), [0, 0, 6, 12]);
  st = r.rec.stats();
  assert.ok(Math.abs(st.avgSpeed - (s.distance.at(-1) / st.movingSec) * 3.6) < 1e-9);
  assert.equal(streamProblem(s), null);
});

test('phone sleep with the disconnect delivered at wake: pausedAt is still the first stale second', () => {
  const r = rig();
  r.run(600, PEDAL);
  r.clock.now += 2 * 3600_000;
  r.rec.setBikeConnected(false);   // before any tick: the recorder catches up first
  assert.deepEqual([r.rec.state, r.rec.pauseReason, r.rec.pausedAt], ['paused', 'disconnect', T0 + 602_000]);
  const { ride } = r.rec.finish({ autoFinished: true });
  assert.deepEqual([ride.endedAt, ride.summary.elapsedSec, ride.summary.movingSec], [T0 + 602_000, 602, 602]);
});

test('phone sleep with auto-pause off: every second is recorded (stopped), catch-up stays fast with live PRs on', () => {
  const settings = { profile: { ftp: 200 }, ride: { autoPause: false, autoLapMin: 10 },
    goals: { ride: { type: 'zone', value: 1800, zone: 3 } } };
  const run = (records) => {
    const r = rig({ settings });
    if (records) r.rec.setRecords({ 60: 900, 300: 900, 1200: 900, 3600: 900 });
    let reads = 0;
    let counting = false;
    r.rec.on('sample', (p) => { if (counting) reads += p.stats.movingSec >= 0 ? 1 : 0; });
    r.run(3600, (i) => ({ cadence: 80 + (i % 9), speed: 21, heartRate: 130 }), { tickEvery: 1000 });
    counting = true;
    r.clock.now += 2 * 3600_000;
    const started = performance.now();
    const n = r.rec.tick();
    return { r, n, reads, ms: performance.now() - started };
  };
  const plain = run(false);
  const withPr = run(true);
  for (const { r, n, reads } of [plain, withPr]) {
    assert.equal(n, 7200);
    assert.equal(reads, 7200, "one 'sample' per recorded second");
    assert.equal(r.rec.state, 'riding');
    assert.equal(r.rec.streams.t.length, 10_800);
    assert.equal(r.rec.stats().movingSec, 3602, 'the 2 still-fresh seconds, then stopped');
    assert.equal(streamProblem(r.rec.streams), null);
  }
  assert.ok(withPr.ms < 3 * plain.ms + 200, `live PR checks made the catch-up ${withPr.ms.toFixed(0)} ms ` +
    `(without: ${plain.ms.toFixed(0)} ms)`);
});

// ---- readings stamped in the future or the past, late, in bursts, out of order -----------------------------------

test('a reading stamped in the future counts as received now (no phantom value later, data age keeps counting)', () => {
  const r = rig();
  r.run(5, PEDAL);
  r.rec.ingest({ source: 'bike', at: r.clock.now + 3600_000, cadence: 95 });   // a bad stamp, received now
  assert.equal(r.rec.stats().cadence, 95);
  assert.equal(r.rec.stats().dataAgeSec, 0);
  r.run(5);
  const st = r.rec.stats();
  assert.deepEqual([st.cadence, st.dataAgeSec], [0, 5]);
  assert.deepEqual(r.rec.streams.cadence.slice(-4), [85, 95, 95, 95]);
  r.clock.now += 3600_000 - 5000;
  r.rec.tick();
  assert.equal(r.rec.stats().cadence, 0, 'the stamp does not resurface an hour later');
  assert.equal(streamProblem(r.rec.streams), null);

  const s = rig();
  s.run(5, PEDAL);
  s.clock.now += 900;
  s.rec.ingest({ source: 'bike', at: s.clock.now + 300, cadence: 99 });   // 300 ms ahead, 100 ms before the tick end
  s.clock.now += 100;
  s.rec.tick();
  assert.equal(s.rec.streams.cadence.at(-1), 99, 'it belongs to the second it arrived in');
});

test('a reading delivered late (stamped 1.5 s ago) fills the following ticks and its counter delta counts once', () => {
  const r = rig();
  r.run(10, (i) => ({ cadence: 85, distance: 100 + 6 * i }));   // last at 9.5 s (154 m)
  r.run(1.25);   // tick 10 used the 9.5 s reading
  r.rec.ingest({ source: 'bike', at: r.clock.now - 1500, cadence: 90, distance: 160 });   // stamped 9.75 s
  r.run(2.75, (i) => ({ cadence: 91, distance: 166 + 6 * i }));
  const s = r.rec.streams;
  assert.deepEqual(s.cadence.slice(10), [85, 91, 91, 91]);
  assert.deepEqual(s.distance.slice(9), [54, 54, 66, 72, 78]);
  assert.equal(s.distance.at(-1), 178 - 100, 'every console metre counted exactly once');
});

test('readings out of order and in bursts: values by timestamp; a short hiccup keeps the console distance', () => {
  const r = rig();
  r.run(10, (i) => ({ cadence: 85, distance: 100 + 6 * i }));   // last at 9.5 s: 154 m
  r.run(2.75);   // a 3.25 s radio hiccup (ticks 10 and 11 still fresh)
  for (const d of [160, 166, 172]) r.rec.ingest({ source: 'bike', at: r.clock.now, cadence: 86, distance: d });
  r.rec.ingest({ source: 'bike', at: r.clock.now - 100, cadence: 70 });   // older, arrives last
  r.run(0.25);
  const s = r.rec.streams;
  assert.equal(s.cadence.at(-1), 86, 'the latest stamp wins, not the latest arrival');
  assert.equal(s.distance.at(-1), 72, '3 queued notifications: all 18 m kept');
});

test('a burst of queued notifications after a frozen page is not credited to one second', () => {
  const r = rig();
  r.run(10, (i) => ({ cadence: 85, distance: 100 + 6 * i }));   // 154 m at 9.5 s
  r.clock.now += 20_000;   // frozen: no ticks, no events
  for (let k = 1; k <= 20; k += 1) r.rec.ingest({ source: 'bike', at: r.clock.now, cadence: 85, distance: 154 + 6 * k });
  r.rec.tick();
  assert.deepEqual([r.rec.state, r.rec.pausedAt], ['paused', T0 + 12_000]);
  r.run(2, (i) => ({ cadence: 85, distance: 280 + 6 * i }));
  assert.equal(r.rec.state, 'riding');
  const s = r.rec.streams;
  for (let i = 1; i < s.distance.length; i += 1) {
    assert.ok(s.distance[i] - s.distance[i - 1] <= R.maxDistancePerSec, `sample ${i}: +${s.distance[i] - s.distance[i - 1]} m`);
  }
  assert.equal(s.distance.at(-1), 60);
});

test('counter deltas across a 60 s frozen gap are not credited to the back-filled seconds after it', () => {
  const r = rig();
  let d = 5000;
  r.run(30, () => ({ cadence: 85, speed: 20, distance: (d += 6) }));
  r.clock.now += 60_000;   // frozen; the console kept counting (60 × 6 m)
  r.rec.tick();
  assert.equal(r.rec.state, 'paused');
  d += 360;
  r.run(10, () => ({ cadence: 85, speed: 20, distance: (d += 6) }));
  assert.equal(r.rec.state, 'riding');
  const s = r.rec.streams;
  assert.equal(s.t.length, 42);
  assert.equal(s.distance.at(-1), 174 + 0 + 6 * 9, 'pre-gap metres + the deltas after the wake only');
});

test('counters: uint24 wrap, a reset near the top, and the energy counter across a reconnect', () => {
  const r = rig();
  const seq = [16_777_200, 16_777_206, 16_777_212, 2, 8];
  r.run(5, (i) => ({ cadence: 85, distance: seq[i] }));
  assert.deepEqual(r.rec.streams.distance, [0, 6, 12, 18, 24]);
  const top = rig();
  const seq2 = [65_518, 65_524, 65_530, 100, 106];   // 65 530 → 100 is a console reset, not a wrap
  top.run(5, (i) => ({ cadence: 85, distance: seq2[i] }));
  assert.deepEqual(top.rec.streams.distance, [0, 6, 12, 12, 18]);

  const e = rig({ settings: { bike: { calorieSource: 'bike' } } });
  const energy = [200, 201, 201, 202, 252, 253];   // +50 kcal in a second is junk
  e.run(6, (i) => ({ cadence: 85, energy: energy[i] }));
  assert.deepEqual(e.rec.streams.kcal, [0, 1, 1, 2, 2, 3]);
  e.rec.setBikeConnected(false);
  e.run(5);
  e.rec.setBikeConnected(true);
  e.run(1, { cadence: 85, energy: 0, first: true });   // the console restarted from 0
  e.run(3, (i) => ({ cadence: 85, energy: [1, 1, 2][i] }));
  assert.equal(e.rec.state, 'riding');
  assert.deepEqual(e.rec.streams.kcal.slice(-3), [4, 4, 5]);
});

// ---- level changes on tick boundaries ------------------------------------------------------------------------------

test('level changes on a tick boundary: the second that just ended keeps the old level, the last change wins', () => {
  const r = rig();
  r.run(5, { cadence: 80 });
  feed(r, 500, { cadence: 80 });
  r.clock.now += 500;   // second 5 has ended; no tick yet
  r.rec.setLevel(12);
  feed(r, 500, { cadence: 80 });
  r.clock.now += 499;   // 1 ms before the end of second 6
  r.rec.setLevel(3);
  r.rec.setLevel(4);
  r.clock.now += 1;
  r.rec.tick();
  assert.deepEqual(r.rec.streams.resistance, [8, 8, 8, 8, 8, 8, 4]);
  assert.equal(r.rec.streams.power[6], m.estimatePower(80, 4));
  r.run(2, { cadence: 0 });   // held at level 4
  r.rec.setLevel(10);
  r.run(1, { cadence: 80 });
  assert.deepEqual(r.rec.streams.resistance.slice(-3), [4, 4, 10]);
  assert.deepEqual(r.rec.streams.power.slice(-3), [0, 0, m.estimatePower(80, 10)]);
});

test('a level change after throttled ticks: the backlog keeps the old level, the current second takes the new', () => {
  const r = rig();
  r.run(5, { cadence: 80 });
  feedOnly(r, 30, { cadence: 80 });   // timers throttled: 30 s of readings, no tick
  r.clock.now += 300;
  r.rec.setLevel(13);
  r.clock.now += 700;
  r.rec.tick();
  const lv = r.rec.streams.resistance;
  assert.equal(lv.length, 36);
  assert.deepEqual([lv[34], lv[35]], [8, 13]);
  assert.ok(lv.slice(0, 35).every((v) => v === 8));
});

test('the level stays inside the knob scale when the number of levels shrinks while idle', () => {
  const r = rig({ settings: { ride: { autoStart: true } } });
  r.rec.setLevel(14);
  r.patch({ bike: { levels: 10, level: 10 } });
  r.run(2, { cadence: 80 });
  assert.equal(r.rec.state, 'riding');
  assert.ok(r.rec.streams.resistance.every((v) => v <= 10), `levels ${r.rec.streams.resistance}`);
  assert.equal(r.rec.streams.power[0], m.estimatePower(80, 10, { levels: 10 }));
  assert.equal(r.rec.stats().level, 10);
});

// ---- heart-rate strap mid-ride --------------------------------------------------------------------------------------

test('a strap connecting and dropping mid-ride: grips → strap → grips after 5 s; never pauses; sources.hr mixed', () => {
  const r = rig();
  r.run(30, { cadence: 85, heartRate: 120 });
  r.rec.setHrmConnected(true);
  r.run(30, { cadence: 85, heartRate: 120, hrm: 141 });
  assert.deepEqual([r.rec.stats().heartRate, r.rec.stats().hrSource], [141, 'strap']);
  r.rec.setHrmConnected(false);
  r.run(10, { cadence: 85, heartRate: 121 });
  const hr = r.rec.streams.hr;
  assert.deepEqual(hr.slice(58, 66), [141, 141, 141, 141, 141, 141, 121, 121]);
  assert.deepEqual([r.rec.stats().heartRate, r.rec.stats().hrSource, r.rec.stats().hrStale], [121, 'grips', false]);
  r.rec.setHrmConnected(true);
  r.run(4, { cadence: 85, hrm: 0 });   // strap on, no skin contact: 0 is no reading; grips released too
  assert.deepEqual([r.rec.stats().heartRate, r.rec.stats().hrSource, r.rec.stats().hrStale], [121, 'grips', false]);
  r.run(3, { cadence: 85, hrm: 0 });
  assert.deepEqual([r.rec.stats().heartRate, r.rec.stats().hrSource, r.rec.stats().hrStale], [null, 'strap', true]);
  assert.equal(r.rec.state, 'riding');
  assert.equal(r.of('state').length, 1, 'only the auto-start');
  r.rec.pause();
  const { ride } = r.rec.finish();
  assert.equal(ride.sources.hr, 'mixed');
  assert.ok(ride.summary.hrCoverage > 0.9 && ride.summary.hrCoverage < 1);
});

test('a strap-only rider (no grips): losing the strap reads null heart rate and no source after 5 s', () => {
  const r = rig({ caps: { ...TEB6, heartRate: false } });
  r.rec.setHrmConnected(true);
  r.run(20, { cadence: 85, hrm: 130 });
  assert.equal(r.rec.sources.hr, 'strap');
  r.rec.setHrmConnected(false);
  r.run(6, PEDAL);
  const st = r.rec.stats();
  assert.deepEqual([st.heartRate, st.hrSource, st.hrStale, st.hrSeenThisRide], [null, null, false, true]);
  assert.deepEqual(r.rec.streams.hr.slice(-2), [null, null]);
});

// ---- jittery, late and bursty tick() schedules: the recording must not depend on them ------------------------------

/** A ride timeline: readings (stamped at delivery unless `at` is given) and actions at fixed wall-clock times. */
function rideTimeline(rng) {
  const ev = [];
  const read = (sec, fields) => ev.push({ at: T0 + sec * 1000 + 150 + Math.floor(rng() * 700), read: fields });
  const act = (ms, fn) => ev.push({ at: T0 + ms, act: fn });
  let dist = 4000;
  const ride = (sec, cadence, extra = {}) => {
    dist += cadence >= 5 ? 6 : 0;
    read(sec, { cadence, speed: Math.round(cadence * 0.258 * 10) / 10, distance: dist, heartRate: 125, ...extra });
  };
  read(0, { cadence: 80, distance: dist, first: true });
  for (let s = 1; s <= 60; s += 1) ride(s, 78 + Math.floor(rng() * 6));
  ride(61, 3);
  ride(62, 3);
  for (let s = 63; s <= 80; s += 1) ride(s, 82);
  for (let s = 81; s <= 95; s += 1) ride(s, 0);
  for (let s = 96; s <= 150; s += 1) ride(s, 85);
  act(100_000, (rec) => rec.setLevel(11));
  act(110_999, (rec) => rec.setLevel(5));
  act(120_300, (rec) => rec.lap());
  for (let s = 151; s <= 160; s += 1) ride(s, s % 2 ? 4 : 11);
  act(175_200, (rec) => rec.setBikeConnected(false));
  act(180_700, (rec) => rec.setBikeConnected(true));
  dist = 3;
  read(181, { cadence: 85, distance: dist, first: true });
  for (let s = 182; s <= 240; s += 1) ride(s, 86);
  act(190_000, (rec) => rec.setHrmConnected(true));
  for (let s = 190; s <= 220; s += 1) {
    ev.push({ at: T0 + s * 1000 + 50 + Math.floor(rng() * 900), read: { source: 'hrm', heartRate: s % 7 ? 140 : 0 } });
  }
  act(221_000, (rec) => rec.setHrmConnected(false));
  for (let s = 241; s <= 250; s += 1) ride(s, 0);
  return { ev, end: T0 + 262_000 };
}

function schedule(kind, rng, end) {
  const out = [];
  if (kind === 'regular') for (let t = T0 + 250; t <= end; t += 250) out.push(t);
  if (kind === 'jitter') for (let t = T0; t < end;) out.push((t += 1 + Math.floor(rng() * 2999)));
  if (kind === 'bursts') {
    for (let t = T0; t < end;) {
      t += 20_000 + Math.floor(rng() * 70_000);
      for (let k = 0; k < 5; k += 1) out.push(t + k * Math.floor(rng() * 10));
    }
  }
  out.push(end);
  return out.filter((t) => t <= end);
}

function playTimeline(recs, clock, ev, schedules) {
  const at = new Map();
  const add = (t, item) => { if (!at.has(t)) at.set(t, []); at.get(t).push(item); };
  for (const e of ev) add(e.at, e);
  schedules.forEach((list, i) => list.forEach((t) => add(t, { tick: i })));
  for (const t of [...at.keys()].sort((a, b) => a - b)) {
    clock.now = t;
    const items = at.get(t);
    for (const e of items) if (e.read) recs.forEach((rec) => rec.ingest({ source: 'bike', at: t, ...e.read }));
    for (const e of items) if (e.act) recs.forEach((rec) => e.act(rec));
    for (const e of items) if ('tick' in e) recs[e.tick].tick();
  }
}

test('tick() every 250 ms, with 0–3 s jitter, or in bursts after 90 s silences records exactly the same ride', () => {
  for (const seed of [7, 42, 2026]) {
    const rng = prng(seed);
    const { ev, end } = rideTimeline(rng);
    const clock = { now: T0 };
    const settings = makeSettings({ profile: { ftp: 200 }, goals: { ride: { type: 'zone', value: 1800, zone: 2 } } });
    const recs = [];
    const logs = [];
    for (let k = 0; k < 3; k += 1) {
      const rec = new RideRecorder({ now: () => clock.now, getSettings: () => settings });
      const log = [];
      for (const type of RECORDER_EVENTS) {
        rec.on(type, (p) => log.push(type === 'sample' ? ['sample', p.index] : [type, JSON.stringify(p)]));
      }
      rec.setCapabilities(TEB6, TEB6_INFO);
      rec.setBikeConnected(true);
      rec.setRecords({ 60: 100, 300: 140, 1200: null, 3600: null });
      recs.push(rec);
      logs.push(log);
    }
    const kinds = ['regular', 'jitter', 'bursts'];
    playTimeline(recs, clock, ev, kinds.map((k) => schedule(k, rng, end)));
    for (const rec of recs) rec.tick();
    const [a, ...others] = recs;
    assert.equal(streamProblem(a.streams), null, `seed ${seed}`);
    assert.ok(a.streams.t.length > 150, `seed ${seed}: ${a.streams.t.length} samples`);
    assert.ok(logs[0].some(([t]) => t === 'autopause') && logs[0].some(([t]) => t === 'pr'), `seed ${seed}: scenario`);
    others.forEach((rec, k) => {
      const label = `seed ${seed}, ${kinds[k + 1]}`;
      assert.deepEqual(rec.streams, a.streams, `${label}: streams`);
      assert.deepEqual(rec.laps, a.laps, `${label}: laps`);
      assert.deepEqual(logs[k + 1], logs[0], `${label}: events`);
      assert.deepEqual(rec.stats(), a.stats(), `${label}: stats`);
    });
    const outs = recs.map((rec) => rec.finish());
    outs.slice(1).forEach((out) => {
      assert.deepEqual(out.ride, outs[0].ride);
      assert.deepEqual(out.streams, outs[0].streams);
    });
  }
});

test('tick() is idempotent within a millisecond and returns the number of seconds processed', () => {
  const r = rig();
  r.run(3, PEDAL);
  assert.equal(r.rec.tick(), 0);
  r.clock.now += 999;
  assert.equal(r.rec.tick(), 0);
  r.clock.now += 1;
  assert.equal(r.rec.tick(), 1);
  assert.equal(r.rec.tick(), 0);
  r.clock.now += 7250;
  assert.equal(r.rec.tick(), 7);
});

test('a wall clock stepped back 10 s never duplicates or reorders samples, and the clock never runs backwards', () => {
  const r = rig();
  r.run(20, PEDAL);
  const elapsed = [];
  r.clock.now -= 10_000;
  r.run(30, PEDAL, { onStep: () => elapsed.push(r.rec.stats().elapsedSec) });
  assert.equal(streamProblem(r.rec.streams), null);
  assert.ok(nonDecreasing(elapsed));
  assert.equal(r.rec.state, 'riding');
  assertClean(assert, r.rec.stats(), 'stats');
});

// ---- 4-hour rides ------------------------------------------------------------------------------------------------------

test('a 4-hour ride: stats() per new second stays cheap, snapshot round trip and finish() stay exact', () => {
  const r = rig({ settings: { profile: { ftp: 220, birthYear: 1975 }, ride: { autoLapMin: 10 },
    goals: { ride: { type: 'zone', value: 7200, zone: 2 } } } });
  r.rec.setRecords({ 60: 400, 300: 400, 1200: 400, 3600: 400 });
  const hours = 4;
  for (let s = 0; s < hours * 3600; s += 1) {
    r.rec.ingest({ source: 'bike', at: T0 + s * 1000 + 500, cadence: 70 + (s % 30), speed: 20 + (s % 5),
      distance: 10_000 + 6 * s, heartRate: 120 + (s % 40) });
    r.clock.now = T0 + (s + 1) * 1000;
    r.rec.tick();
  }
  assert.equal(r.rec.streams.t.length, hours * 3600);
  const costs = [];
  for (let s = hours * 3600; s < hours * 3600 + 20; s += 1) {
    r.rec.ingest({ source: 'bike', at: T0 + s * 1000 + 500, cadence: 85, speed: 22, distance: 10_000 + 6 * s });
    r.clock.now = T0 + (s + 1) * 1000;
    r.rec.tick();
    const started = performance.now();
    const st = r.rec.stats();
    costs.push(performance.now() - started);
    for (let k = 0; k < 4; k += 1) r.rec.stats();   // UI refreshes: cached
    if (s === hours * 3600) assertClean(assert, st, '4 h stats');
  }
  costs.sort((a, b) => a - b);
  assert.ok(costs[10] < 40, `median stats() after a new sample: ${costs[10].toFixed(1)} ms`);
  const st = r.rec.stats();
  assert.equal(st.lapCount, 25);
  assert.equal(st.movingSec, hours * 3600 + 20);
  const snap = JSON.parse(JSON.stringify(r.rec.snapshot()));
  const b = RideRecorder.restore(snap, { now: () => r.clock.now, getSettings: r.getSettings, gripWarmup: false });
  assert.deepEqual(b.streams, r.rec.streams);
  r.rec.pause();
  const { ride, streams } = r.rec.finish();
  const fb = b.finish();
  assert.deepEqual(fb.streams, streams);
  assert.deepEqual(fb.ride.summary, ride.summary);
  assert.equal(ride.laps.length, 25);
  assert.equal(streamProblem(streams), null);
  assertClean(assert, ride, '4 h ride');
});

// ---- seeded fuzz: random readings, garbage, actions and clock jumps --------------------------------------------------

const GARBAGE = [NaN, Infinity, -Infinity, -5, 0, 1e9, null, undefined, '85', {}, [], true];

function randomReading(rng, now) {
  const pick = (list) => list[Math.floor(rng() * list.length)];
  const reading = { source: 'bike', at: now + (rng() < 0.1 ? Math.floor(rng() * 6000) - 3000 : 0) };
  if (rng() < 0.85) reading.cadence = rng() < 0.05 ? pick(GARBAGE) : pick([0, 3, 4.9, 5, 9.9, 10, 60, 85, 120, 250]);
  if (rng() < 0.5) reading.power = rng() < 0.05 ? pick(GARBAGE) : Math.floor(rng() * 400) - 20;
  if (rng() < 0.6) reading.speed = rng() < 0.05 ? pick(GARBAGE) : Math.floor(rng() * 400) / 10;
  if (rng() < 0.4) reading.heartRate = rng() < 0.1 ? pick(GARBAGE) : 20 + Math.floor(rng() * 240);
  if (rng() < 0.5) reading.distance = rng() < 0.05 ? pick(GARBAGE) : Math.floor(rng() * 70_000);
  if (rng() < 0.3) reading.energy = Math.floor(rng() * 1000);
  if (rng() < 0.05) reading.first = true;
  if (rng() < 0.02) return pick([null, undefined, 42, 'x', { source: 'hrm', at: now, heartRate: pick(GARBAGE) }]);
  return reading;
}

function randomAction(rng, r, getSnap) {
  const pick = (list) => list[Math.floor(rng() * list.length)];
  const rec = r.rec;
  const x = rng();
  if (x < 0.05) return rec.pause(pick(['manual', 'auto', 'disconnect', 'bogus', undefined]));
  if (x < 0.09) return rec.resume();
  if (x < 0.12) return rec.lap();
  if (x < 0.16) return rec.setLevel(pick([1, 8, 16, 40, -3, 7.6, NaN, '9']));
  if (x < 0.18) return rec.setGoal(pick([null, { type: 'zone', value: 1800, zone: pick([1, 2, 3, 6, null]) },
    { type: 'time', value: 600 }, { type: 'kcal', value: -1 }, 'x']));
  if (x < 0.21) return rec.setBikeConnected(rng() < 0.6);
  if (x < 0.23) return rec.setHrmConnected(rng() < 0.5);
  if (x < 0.24) return rec.setCapabilities(pick([TEB6, { ...TEB6, cadence: false }, null, { power: true }]), TEB6_INFO);
  if (x < 0.25) return rec.suppressAutoStart(pick(['summary', 'recovery']), rng() < 0.5);
  if (x < 0.26) return rec.setRecords(pick([null, { 60: 50, 300: 50, 1200: 50, 3600: 50 }, { 60: 'x' }]));
  if (x < 0.27) return rec.start();
  if (x < 0.28) return rec.finish({ autoFinished: rng() < 0.5 });
  if (x < 0.285) return rec.discard();
  if (x < 0.29) return rec.reset();
  if (x < 0.30) {
    const snap = getSnap();
    return snap ? rec.loadSnapshot(JSON.parse(JSON.stringify(snap)), { pauseReason: pick(['manual', 'auto']) }) : null;
  }
  return undefined;
}

test('fuzz: random readings, garbage, actions and clock jumps never break the stream and clock invariants', () => {
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) {
    const rng = prng(seed);
    const r = rig({ settings: { profile: { ftp: 200, birthYear: 1980 }, ride: { autoLapMin: rng() < 0.5 ? 5 : 0 } } });
    let snap = null;
    let ride = null;   // identity of the current ride (startedAt)
    let shownMoving = 0;
    let lastIndex = -1;
    let listenerProblem = null;   // listeners must not throw: the Emitter would swallow it
    r.rec.on('sample', (p) => {
      if (p.index !== lastIndex + 1) listenerProblem ??= `sample index ${p.index} after ${lastIndex}`;
      lastIndex = p.index;
    });
    r.rec.on('state', (p) => {
      if (p.restored) {
        shownMoving = 0;
        lastIndex = r.rec.streams.t.length - 1;
      } else if (p.state === 'riding' && p.prev !== 'paused') {
        lastIndex = -1;
      }
    });
    for (let step = 0; step < 3000; step += 1) {
      const jump = rng();
      r.clock.now += jump < 0.7 ? 250 : jump < 0.9 ? Math.floor(rng() * 1500) : jump < 0.98 ? Math.floor(rng() * 20_000)
        : Math.floor(rng() * 4000_000);
      if (rng() < 0.6) r.rec.ingest(randomReading(rng, r.clock.now));
      if (rng() < 0.15) r.rec.ingest({ source: 'hrm', at: r.clock.now, heartRate: 40 + Math.floor(rng() * 200) });
      randomAction(rng, r, () => snap);
      if (rng() < 0.9) r.rec.tick();
      if (rng() < 0.05) snap = r.rec.snapshot() ?? snap;
      const st = r.rec.stats();
      const where = `seed ${seed} step ${step} (${st.state})`;
      if (listenerProblem) assert.fail(`${where}: ${listenerProblem}`);
      assertClean(assert, st, where);
      const problem = streamProblem(r.rec.streams) ?? lapProblem(r.rec.laps, r.rec.streams.t.length);
      if (problem) assert.fail(`${where}: ${problem}`);
      const id = r.rec.startedAt;
      if (id !== ride) {
        ride = id;
        shownMoving = 0;
      }
      if (st.state === 'riding' || st.state === 'paused') {
        if (st.movingSec < shownMoving) assert.fail(`${where}: movingSec ${shownMoving} → ${st.movingSec}`);
        shownMoving = st.movingSec;
        const n = r.rec.streams.t.length;
        if (st.elapsedSec < n || st.pausedSec < 0 || st.pauseSec < 0) {
          assert.fail(`${where}: elapsed ${st.elapsedSec}, samples ${n}, paused ${st.pausedSec}, pause ${st.pauseSec}`);
        }
        if (n && r.rec.streams.t[n - 1] >= st.elapsedSec) assert.fail(`${where}: t ${r.rec.streams.t[n - 1]} ≥ elapsed`);
        if (st.movingSec > n) assert.fail(`${where}: moving ${st.movingSec} > samples ${n}`);
      }
      if (st.state === 'finished') {
        assert.ok(st.elapsedSec >= r.rec.streams.t.length, where);
      }
    }
  }
});

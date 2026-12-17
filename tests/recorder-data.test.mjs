// Unit tests for js/ride/recorder.js — what gets recorded (CONTRACT_CHANGES §3.3, D2, D5): per-sample power from
// the knob level, speed / distance / kcal sources, device counters (first-reading baseline, reset, wrap, junk),
// catch-up after throttling and a frozen page, frozen settings, laps, snapshot round trip and finish().
// Run: node --test tests/recorder-data.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RideRecorder } from '../js/ride/recorder.js';
import * as m from '../js/ride/metrics.js';
import { rideName } from '../js/core/format.js';
import { T0, TEB6, TEB6_INFO, assertClean, drive, rep, rig } from './recorder-rig.mjs';

const PEDAL = { cadence: 85 };
const near = (actual, expected, tol = 1e-9, msg = '') => {
  assert.equal(typeof actual, 'number', msg);
  assert.ok(Math.abs(actual - expected) <= tol, `${msg} expected ${expected} ± ${tol}, got ${actual}`);
};

// ---- per-sample values ------------------------------------------------------------------------------------

test('estimated power per sample follows the knob level from the second it changes', () => {
  const r = rig();
  r.run(10, { cadence: 80 });
  near(r.rec.streams.power[0], 148.00, 0.005, 'CONTRACT_CHANGES §4.2 vector (80 rpm, level 8)');
  assert.equal(r.rec.setLevel(12), 12);   // on a tick boundary
  r.run(5, { cadence: 80 });
  r.run(0.25);
  assert.equal(r.rec.setLevel(40), 16, 'clamped to the knob');   // mid-second: applies to this second
  r.run(4.75, { cadence: 90 });
  const s = r.rec.streams;
  assert.deepEqual(s.resistance, [...rep(8, 10), ...rep(12, 5), ...rep(16, 5)]);
  assert.deepEqual(s.power, [...rep(m.estimatePower(80, 8), 10), ...rep(m.estimatePower(80, 12), 5),
    ...rep(m.estimatePower(90, 16), 5)]);
  assert.equal(r.rec.stats().level, 16);
  assert.equal(r.rec.setLevel(0), 1);
});

test('the level can change while paused and in the short-stop phase; the next sample uses it', () => {
  const r = rig();
  r.run(10, { cadence: 80 });
  r.run(3, { cadence: 0 });   // auto-paused (short stop)
  assert.equal(r.rec.stats().pauseKind, 'short');
  r.rec.setLevel(3);
  r.run(2, { cadence: 80 });
  assert.deepEqual(r.rec.streams.resistance.slice(-2), [3, 3]);
  assert.deepEqual(r.rec.streams.power.slice(-2), rep(m.estimatePower(80, 3), 2));
});

test('stale cadence records null power and cadence; display power reads 0', () => {
  const r = rig({ settings: { ride: { autoPause: false } } });
  r.run(5, PEDAL);
  r.run(5);
  const s = r.rec.streams;
  assert.deepEqual(s.cadence.slice(-5), [85, 85, null, null, null]);
  assert.deepEqual(s.power.slice(-3), [null, null, null]);
  assert.equal(r.rec.stats().power3s, 0);
});

test('speed sources: bike field, cadence × 0.258 without one (D2), virtual from power', () => {
  const bike = rig();
  bike.run(3, { cadence: 85, speed: 21.9 });
  assert.deepEqual(bike.rec.streams.speed, [21.9, 21.9, 21.9]);
  near(bike.rec.streams.distance[2], 3 * 21.9 / 3.6, 1e-9, 'no distance counter: speed integrated');

  const cadenceOnly = rig({ caps: { ...TEB6, speed: false } });
  assert.equal(cadenceOnly.rec.sources.speed, 'cadence');
  cadenceOnly.run(3, PEDAL);
  near(cadenceOnly.rec.streams.speed[0], 85 * 0.258);
  near(cadenceOnly.rec.stats().speed, 85 * 0.258);

  const virtual = rig({ settings: { bike: { speedSource: 'power' } } });
  assert.equal(virtual.rec.sources.speed, 'virtual');
  virtual.run(3, { cadence: 80, speed: 20.6 });
  const p = m.estimatePower(80, 8);
  assert.equal(virtual.rec.streams.speed[0], m.virtualSpeedKmh(p, { massKg: 75 + 9 }));
  near(virtual.rec.streams.distance[2], 3 * m.virtualSpeedKmh(p, { massKg: 84 }) / 3.6);
});

test('calories: from power (GE 0.22) per second; from heart rate (Keytel) with the power formula as fallback', () => {
  const power = rig();
  power.run(4, { cadence: 80 });
  const kcal = power.rec.streams.kcal;
  near(kcal[0], m.kcalFromWork(m.estimatePower(80, 8) / 1000));
  near(kcal[3], 4 * m.kcalFromWork(m.estimatePower(80, 8) / 1000));

  const hr = rig({ settings: { bike: { calorieSource: 'hr' }, profile: { birthYear: 1980, sex: 'male' } } });
  assert.equal(hr.rec.sources.kcal, 'hr');
  hr.run(2, { cadence: 80, heartRate: 140 });
  hr.run(6, { cadence: 80 });   // the grips are released: HR stale after 5 s
  const k = hr.rec.streams.kcal;
  const perHr = m.kcalFromHr({ hr: 140, seconds: 1, weightKg: 75, age: 46, sex: 'male', heightCm: 175 });
  const perWork = m.kcalFromWork(m.estimatePower(80, 8) / 1000);
  near(k[0], perHr);
  assert.deepEqual(hr.rec.streams.hr, [140, 140, 140, 140, 140, 140, null, null]);
  near(k[7] - k[6], perWork, 1e-9, 'no valid HR → power formula');
  near(k[7], 6 * perHr + 2 * perWork);
});

// ---- device counters (D5) ---------------------------------------------------------------------------------

test('distance counter: deltas; the first reading is a baseline, resets re-baseline, junk jumps are rejected', () => {
  const r = rig();
  const seq = [50_000, 50_005, 50_010, 50_015, 3, 8, 13, 9_000, 9_006];
  r.run(1, { cadence: 85, speed: 20, distance: seq[0], first: true });
  r.run(8, (i) => ({ cadence: 85, speed: 20, distance: seq[i + 1] }));
  // back-filled seconds (+5, +5), +5, reset (0), +5, +5, jump of 8 987 m in 1 s (0), +6
  assert.deepEqual(r.rec.streams.distance, [5, 10, 15, 15, 20, 25, 25, 31]);
});

test('distance counter: uint16 wrap, and a new baseline after every reconnect', () => {
  const r = rig();
  const seq = [65_520, 65_525, 65_530, 4, 9];   // 65 530 → 4 wraps: +10
  r.run(5, (i) => ({ cadence: 85, speed: 20, distance: seq[i] }));
  assert.deepEqual(r.rec.streams.distance, [0, 5, 10, 20, 25]);
  r.rec.setBikeConnected(false);
  r.rec.setBikeConnected(true);
  r.run(1, { cadence: 85, speed: 20, distance: 20_000, first: true });
  r.run(2, (i) => ({ cadence: 85, speed: 20, distance: 20_005 + 5 * i }));
  assert.equal(r.rec.state, 'riding');
  assert.deepEqual(r.rec.streams.distance, [0, 5, 10, 20, 25, 30, 35]);
});

test('energy counter feeds kcal when the calorie source is the bike', () => {
  const r = rig({ settings: { bike: { calorieSource: 'bike' } } });
  assert.equal(r.rec.sources.kcal, 'bike');
  const seq = [100, 101, 101, 102, 0, 1];
  r.run(6, (i) => ({ cadence: 85, energy: seq[i] }));
  assert.deepEqual(r.rec.streams.kcal, [0, 1, 1, 2, 2, 3]);
});

test('counter deltas while paused or idle are not part of the ride', () => {
  const r = rig();
  r.run(4, (i) => ({ cadence: 85, speed: 20, distance: 1000 + 10 * i }));   // 1000 … 1030
  r.rec.pause();
  r.run(3, (i) => ({ cadence: 85, speed: 20, distance: 1040 + 10 * i }));   // ridden while paused: not recorded
  r.rec.resume();
  r.run(2, (i) => ({ cadence: 85, speed: 20, distance: 1070 + 10 * i }));
  assert.deepEqual(r.rec.streams.distance, [0, 10, 20, 30, 40, 50]);
});

// ---- catch-up (D5) ----------------------------------------------------------------------------------------

test('catch-up: a 70 s frozen page becomes auto-paused time (null cadence = stopped)', () => {
  const r = rig();
  r.run(30, PEDAL);
  r.clock.now += 70_000;   // frozen: no readings, no ticks
  assert.equal(r.rec.tick(), 70);
  // the last reading (29.5 s) stays fresh for the ticks ending at 31 s and 32 s; 3 stopped ticks then pause
  assert.deepEqual([r.rec.state, r.rec.pauseReason, r.rec.pausedAt], ['paused', 'auto', T0 + 32_000]);
  assert.equal(r.rec.streams.t.length, 32);
  const st = r.rec.stats();
  assert.deepEqual([st.movingSec, st.elapsedSec, st.pausedSec, st.pauseKind], [32, 100, 68, 'sheet']);
  r.run(2, PEDAL);
  assert.equal(r.rec.state, 'riding');
  assert.deepEqual(r.rec.streams.t.slice(-2), [100, 101]);
});

test('catch-up: ticks processed late use the readings of their own second (120 s buffer)', () => {
  const r = rig();
  r.run(120, (i) => ({ cadence: 60 + (i % 40) }), { tickEvery: 60_000 });
  assert.deepEqual(r.rec.streams.cadence, Array.from({ length: 120 }, (_, i) => 60 + (i % 40)));
  assert.deepEqual(r.rec.streams.t, Array.from({ length: 120 }, (_, i) => i));
});

test('a long idle gap is skipped rather than replayed and clears the lock-out', () => {
  const r = rig();
  r.run(5, PEDAL);
  r.rec.discard();
  r.clock.now += 6 * 3600_000;
  assert.equal(r.rec.tick(), 120, 'only the last 120 s are processed');
  assert.equal(r.rec.autoStartBlocked, false);
});

// ---- frozen settings, sources, slots ----------------------------------------------------------------------

test('sources, slots, FTP and calibration are frozen at the start; changes apply to the next ride', () => {
  const r = rig();
  assert.deepEqual(r.rec.sources, { power: 'estimate', speed: 'bike', kcal: 'power', hr: 'grips', level: 'manual' });
  r.run(5, { cadence: 80 });
  assert.deepEqual(r.rec.slots, { hero: 'power', b1: 'cadence', b2: 'level', s1: 'heartRate', s2: 'distance',
    s3: 'kcal' });
  r.patch({ bike: { powerCalibration: 120, speedSource: 'power' }, profile: { ftp: 250 }, display: { primary: 'hr' } });
  r.run(5, { cadence: 80 });
  assert.ok(r.rec.streams.power.every((p) => p === m.estimatePower(80, 8)));
  assert.equal(r.rec.sources.speed, 'bike');
  assert.equal(r.rec.slots.hero, 'power');
  let st = r.rec.stats();
  assert.deepEqual([st.ftp, st.ftpProvisional, st.levels], [150, true, 16], 'D1: 2.0 W/kg × 75 kg');
  near(st.pctFtp, (100 * m.estimatePower(80, 8)) / 150);
  r.rec.pause();
  r.rec.finish();
  r.rec.reset();
  assert.equal(r.rec.slots.hero, 'heartRate', 'idle: what the next ride would use');
  r.rec.start();
  r.run(3, { cadence: 80 });
  near(r.rec.streams.power[0], 177.60, 0.005, 'CONTRACT_CHANGES §4.2 vector (80 rpm, level 8, cal 120)');
  st = r.rec.stats();
  assert.deepEqual([st.ftp, st.ftpProvisional], [250, false]);
  assert.equal(r.rec.sources.speed, 'virtual');
});

// ---- laps -------------------------------------------------------------------------------------------------

test('auto-lap every 5 min of moving time closes on the boundary sample', () => {
  const r = rig({ settings: { ride: { autoLapMin: 5 } } });
  r.run(301, PEDAL);
  assert.deepEqual(r.rec.laps.map((l) => ({ ...l })), [
    { index: 1, startIdx: 0, endIdx: 300, startT: 0 },
    { index: 2, startIdx: 300, endIdx: null, startT: 300, trigger: 'time' },
  ]);
  const [lap] = r.of('lap');
  assert.deepEqual([lap.index, lap.auto, lap.manual, lap.stats.movingSec, lap.stats.elapsedSec],
    [1, true, false, 300, 300]);
  const st = r.rec.stats();
  assert.deepEqual([st.lapCount, st.lap.index, st.lap.movingSec, st.prevLap.index, st.prevLap.movingSec],
    [2, 2, 1, 1, 300]);
});

test('auto-lap by distance', () => {
  const r = rig({ settings: { ride: { autoLapKm: 5 } } });
  r.run(252, { cadence: 85, speed: 72 });   // 20 m per second
  assert.equal(r.rec.laps[0].endIdx, 250);
  assert.equal(r.of('lap').length, 1);
  near(r.of('lap')[0].stats.distanceM, 5000, 1e-6);
  near(r.rec.stats().lap.distanceM, 40, 1e-6, 'the new lap starts at 0 m');
});

test('manual lap: closes at the current sample count, never empty, not while paused', () => {
  const r = rig();
  r.run(30, PEDAL);
  const lap = r.rec.lap();
  assert.deepEqual([lap.index, lap.startIdx, lap.endIdx, lap.manual, lap.stats.movingSec], [1, 0, 30, true, 30]);
  assert.deepEqual({ ...r.rec.laps[1] }, { index: 2, startIdx: 30, endIdx: null, startT: 30, trigger: 'manual' });
  assert.equal(r.rec.lap(), null, 'no empty lap');
  r.run(10, PEDAL);
  r.rec.pause();
  assert.equal(r.rec.lap(), null);
  r.run(5);
  assert.deepEqual(r.rec.lapStats().map((l) => [l.index, l.movingSec, l.elapsedSec]), [[1, 30, 30], [2, 10, 15]]);
  const { ride } = r.rec.finish();
  assert.deepEqual(ride.laps.map((l) => [l.index, l.startIdx, l.endIdx, l.startT]), [[1, 0, 30, 0], [2, 30, 40, 30]]);
  assert.equal(ride.laps[1].summary.movingSec, 10);
  assert.equal(ride.laps[1].summary.distanceM, null, 'no speed → no distance');
});

// ---- finish, discard, snapshots ---------------------------------------------------------------------------

test('finish(): a schema-2 ride whose summary is metrics.summarize of its streams, saved without useless decimals', () => {
  const r = rig({ settings: { profile: { birthYear: 1980 } } });
  r.run(120, (i) => ({ cadence: 80 + (i % 10), speed: 20 + (i % 3), heartRate: 130 + (i % 5) }));
  r.run(10, { cadence: 0 });   // auto-paused at 120 s
  const out = r.rec.finish();
  assert.ok(out);
  const { ride, streams, snapshot } = out;
  assert.equal(r.rec.state, 'finished');
  assert.equal(snapshot.state, 'paused', 'pre-finish snapshot');
  assert.equal(streams.t.length, 120);
  const profile = { ftp: 150, ftpProvisional: true, weightKg: 75, maxHr: 176, restHr: null, hrZoneMethod: 'max',
    maxHrSource: 'age' };
  // 4.17.1: worked out from the exact values; saved are power to 0.1 W and calories to 0.01 kcal
  const exact = r.rec.streams;
  assert.deepEqual(streams, { ...exact, power: exact.power.map((w) => Math.round(w * 10) / 10), kcal: exact.kcal.map((c) => Math.round(c * 100) / 100) });
  const expected = m.summarize(exact, profile, { elapsedSec: 120, pausedSec: 0, onTargetSec: null, rpe: null });
  assert.deepEqual(ride.summary, expected);
  assert.deepEqual([ride.summary.elapsedSec, ride.summary.movingSec, ride.summary.pausedSec], [120, 120, 0],
    'the trailing pause is not part of the ride');
  assert.equal(ride.summary.profileMaxHr, 176, 'Tanaka 208 − 0.7 × 46');
  assert.deepEqual(ride.laps, [{ index: 1, startIdx: 0, endIdx: 120, startT: 0,
    summary: m.summarize(exact, profile, { elapsedSec: 120 }) }]);
  assert.deepEqual(
    { ...ride, summary: null, laps: null },
    {
      id: `r${T0}`, startedAt: T0, endedAt: T0 + 120_000, name: rideName(T0, ride.goal), notes: '', rpe: null,
      source: 'bike', device: { name: 'Toputure TEB6', protocol: 'ftms' }, summary: null, laps: null,
      goal: { type: 'free', value: null, zone: null },
      sources: { power: 'estimate', speed: 'bike', kcal: 'power', hr: 'grips', level: 'manual' },
      calibrationPct: 100, levels: 16, achievements: [], autoFinished: false, gripHrClean: 2, schema: 2,
      powerModel: 'qz-baseline-geo-v1',
    },
  );
  assertClean(assert, ride, 'ride');
  assert.equal(r.rec.finish(), null, 'nothing left to finish');
});

test('finish() while riding records the held stopped seconds; autoFinished is passed through', () => {
  const r = rig();
  r.run(10, PEDAL);
  r.run(2, { cadence: 0 });
  const { ride, streams } = r.rec.finish({ autoFinished: true });
  assert.equal(streams.t.length, 12);
  assert.deepEqual([ride.summary.elapsedSec, ride.summary.movingSec, ride.endedAt], [12, 10, T0 + 12_000]);
  assert.equal(ride.autoFinished, true);
});

test('discard() returns the pre-discard snapshot; loading it continues paused (manual)', () => {
  const r = rig();
  r.run(30, PEDAL);
  const snap = r.rec.discard();
  assert.deepEqual([r.rec.state, r.rec.streams.t.length, r.rec.snapshot()], ['idle', 0, null]);
  assert.deepEqual([snap.kind, snap.v, snap.state, snap.streams.t.length], ['momentum-ride', 1, 'riding', 30]);
  assert.equal(r.rec.loadSnapshot(snap), true);
  assert.deepEqual([r.rec.state, r.rec.pauseReason, r.rec.pausedAt], ['paused', 'manual', T0 + 30_000]);
  assert.deepEqual(r.of('state').at(-1), { state: 'paused', reason: 'manual', prev: 'idle', restored: true });
  r.run(5, PEDAL);
  assert.equal(r.rec.state, 'paused', 'manual: needs a tap');
  assert.equal(r.of('nudge').length, 1);
  r.rec.resume();
  r.run(5, PEDAL);
  const st = r.rec.stats();
  assert.deepEqual([st.movingSec, st.elapsedSec, st.pausedSec], [35, 40, 5]);
});

test('restore() of a finished ride continues from where it stopped; a long gap never auto-finishes it', () => {
  const r = rig();
  r.run(60, PEDAL);
  r.rec.pause();
  const { snapshot } = r.rec.finish();
  const later = { now: T0 + 60_000 + 3 * 3600_000 };   // crash recovery three hours later
  const stored = JSON.parse(JSON.stringify(snapshot));
  const rec = RideRecorder.restore(stored, { now: () => later.now, getSettings: r.getSettings, gripWarmup: false });
  const longPause = [];
  rec.on('long-pause', (p) => longPause.push(p));
  rec.tick();
  assert.deepEqual([rec.state, rec.pauseReason, rec.pausedAt], ['paused', 'manual', T0 + 60_000]);
  assert.deepEqual(longPause, [], 'the pause clock restarts at the restore');
  assert.equal(rec.stats().pauseSec, 0);
  later.now += 10 * 60_000;
  rec.tick();
  assert.deepEqual(longPause, [{ minutes: 10 }]);
  const { ride } = rec.finish();
  assert.deepEqual([ride.summary.elapsedSec, ride.summary.movingSec, ride.endedAt], [60, 60, T0 + 60_000]);
});

test('snapshot → JSON → restore() continues identically', () => {
  const settings = { profile: { ftp: 200, birthYear: 1980 }, ride: { autoLapMin: 5 },
    goals: { ride: { type: 'zone', value: 1800, zone: 3 } } };
  const a = rig({ settings });
  a.rec.setRecords({ 60: 120, 300: 400, 1200: 400, 3600: 400 });
  const pattern = (i) => ({ cadence: 70 + (i % 25), speed: 18 + (i % 7), heartRate: 120 + (i % 30) });
  a.run(200, pattern);
  a.rec.setLevel(10);
  a.run(150, pattern);
  a.rec.pause();
  a.run(10);
  const snap = JSON.parse(JSON.stringify(a.rec.snapshot()));
  const b = RideRecorder.restore(snap, { now: () => a.clock.now, getSettings: a.getSettings, gripWarmup: false });
  b.setCapabilities(TEB6, TEB6_INFO);
  b.setBikeConnected(true);
  assert.deepEqual([b.state, b.pauseReason, b.pausedAt, b.level], ['paused', 'manual', a.rec.pausedAt, 10]);
  assert.deepEqual(b.streams, a.rec.streams);
  assert.deepEqual(b.laps, a.rec.laps);
  const fields = (st) => ({ ...st, pauseSec: null, dataAgeSec: null });
  assert.deepEqual(fields(b.stats()), fields(a.rec.stats()));
  a.rec.resume();
  b.resume();
  const pattern2 = (i) => ({ cadence: 60 + (i % 40), speed: 15 + (i % 9), heartRate: 125 + (i % 20) });
  drive([a.rec, b], a.clock, 400, pattern2);
  assert.deepEqual(b.stats(), a.rec.stats());
  a.rec.pause();
  b.pause();
  const fa = a.rec.finish();
  const fb = b.finish();
  assert.deepEqual(fb.streams, fa.streams);
  assert.deepEqual(fb.ride, fa.ride);
  assert.ok(fa.ride.laps.length >= 2, 'auto-laps on both sides');
  assert.ok(fa.ride.summary.onTargetSec > 0);
});

test('restore() of garbage is refused without throwing', () => {
  const r = rig();
  assert.equal(r.rec.loadSnapshot(null), false);
  assert.equal(r.rec.loadSnapshot({ startedAt: 'x' }), false);
  const rec = RideRecorder.restore({ startedAt: T0, streams: { t: [0, 1, 'x'], power: [1] }, laps: 'nope' },
    { now: () => T0 + 5000 });
  assert.equal(rec.state, 'paused');
  assert.equal(rec.streams.t.length, 3);
  assert.deepEqual(rec.streams.power, [1, null, null]);
  assert.deepEqual(rec.streams.distance, [0, 0, 0]);
  assertClean(assert, rec.stats(), 'stats');
});

test('stats() never holds NaN or undefined: idle, riding, short stop, paused, finished', () => {
  const goal = { type: 'zone', value: 1800, zone: 2 };
  const r = rig({ settings: { profile: { ftp: 200, birthYear: 1980 }, goals: { ride: goal } } });
  assertClean(assert, r.rec.stats(), 'idle');
  r.run(40, (i) => ({ cadence: 70 + i, speed: 20, heartRate: 120, distance: 100 + 6 * i, energy: 10 + i }));
  assertClean(assert, r.rec.stats(), 'riding');
  r.run(4, { cadence: 0 });
  assertClean(assert, r.rec.stats(), 'short stop');
  r.rec.pause();
  assertClean(assert, r.rec.stats(), 'paused');
  assertClean(assert, r.rec.snapshot(), 'snapshot');
  r.rec.finish();
  assertClean(assert, r.rec.stats(), 'finished');
});

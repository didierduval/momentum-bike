// Unit tests for js/ride/metrics.js — ride-level maths: summarize() conventions and the research BRIEF §4.14
// vectors 1–5, 8, 13 (+ Pw:HR), zones, the zone-hysteresis tracker, largest remainder, slicing and recompute.
// Run: node --test tests/metrics.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as m from '../js/ride/metrics.js';

const rep = (v, n) => Array(n).fill(v);
const seq = (n, from = 0) => Array.from({ length: n }, (_, i) => from + i);
const near = (actual, expected, tol, msg) => {
  assert.equal(typeof actual, 'number', msg);
  assert.ok(Math.abs(actual - expected) <= tol, `${msg ?? ''} expected ${expected} ± ${tol}, got ${actual}`);
};

/** 1 Hz streams with cumulative distance / kcal derived from speed / power. */
function makeStreams({ power, cadence, hr, speed, resistance, t }) {
  const n = (power ?? cadence ?? hr).length;
  const sp = speed ?? rep(null, n);
  let d = 0;
  let k = 0;
  return {
    t: t ?? seq(n),
    power: power ?? rep(null, n),
    cadence: cadence ?? rep(80, n),
    speed: sp,
    hr: hr ?? rep(null, n),
    distance: sp.map((v) => (d += (v ?? 0) / 3.6)),
    kcal: (power ?? rep(0, n)).map((p) => (k += m.kcalFromWork((p ?? 0) / 1000))),
    resistance: resistance ?? rep(8, n),
  };
}

function assertNoNaNOrUndefined(value, path = 'summary') {
  if (value === undefined) assert.fail(`${path} is undefined`);
  if (typeof value === 'number') assert.ok(!Number.isNaN(value), `${path} is NaN`);
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) assertNoNaNOrUndefined(v, `${path}.${k}`);
  }
}

// ---- BRIEF §4.14 vectors ------------------------------------------------------------------------------

test('BRIEF 4.14 #1: mixed steady blocks (100/300/200 W × 600 s, FTP 250)', () => {
  const power = [...rep(100, 600), ...rep(300, 600), ...rep(200, 600)];
  const s = m.summarize(makeStreams({ power }), { ftp: 250, weightKg: 75 });
  assert.equal(s.avgPower.toFixed(2), '200.00');
  assert.equal(s.np.toFixed(2), '239.08');
  assert.equal(s.vi.toFixed(3), '1.195');
  assert.equal(s.intensity.toFixed(3), '0.956');
  assert.equal(s.tss.toFixed(2), '45.73');
  assert.equal(s.kj.toFixed(1), '360.0');
});

test('BRIEF 4.14 #2: one steady hour at 200 W, FTP 250', () => {
  const s = m.summarize(makeStreams({ power: rep(200, 3600) }), { ftp: 250, weightKg: 80 });
  assert.equal(s.np.toFixed(2), '200.00');
  assert.equal(s.intensity.toFixed(3), '0.800');
  assert.equal(s.tss.toFixed(2), '64.00');
  assert.equal(s.kj, 720);
  assert.equal(s.avgWkg, 2.5);
  assert.equal(s.load, s.tss);
  assert.equal(s.loadSource, 'power');
});

test('BRIEF 4.14 #3: intervals 20 × (30 s at 400 W + 30 s at 100 W)', () => {
  const power = [];
  for (let i = 0; i < 20; i += 1) power.push(...rep(400, 30), ...rep(100, 30));
  assert.equal(m.normalizedPower(power).toFixed(1), '287.5');
  const s = m.summarize(makeStreams({ power }), { ftp: 250 });
  assert.equal(s.avgPower.toFixed(1), '250.0');
  assert.equal(s.np.toFixed(1), '287.5');
});

test('BRIEF 4.14 #4: NP of fewer than 30 samples is null', () => {
  assert.equal(m.normalizedPower(rep(200, 29)), null);
  assert.equal(m.normalizedPower(rep(200, 30)), 200);
  assert.equal(m.normalizedPower([]), null);
  assert.equal(m.normalizedPower(null), null);
  assert.equal(m.normalizedPower(rep(null, 60)), null, 'no power at all');
  const s = m.summarize(makeStreams({ power: rep(200, 29) }), { ftp: 200 });
  assert.equal(s.np, null);
  assert.equal(s.intensity, null);
  assert.equal(s.tss, null);
  assert.equal(s.load, null);
  assert.equal(s.loadSource, null);
});

test('BRIEF 4.14 #5: zero handling (avg cadence excludes zeros, avg power includes them)', () => {
  const s = m.summarize({ t: seq(5), cadence: [0, 90, 90, 0, 80], power: [0, 200, 200, 0, 100] }, {});
  assert.equal(s.avgCadence.toFixed(2), '86.67');
  assert.equal(s.avgPower.toFixed(1), '100.0');
  assert.equal(s.maxCadence, 90);
  assert.equal(s.movingSec, 3, 'moving = cadence ≥ 1 rpm (D6)');
  assert.equal(s.activeSec, 5);
});

test('BRIEF 4.14 #8 + D6: calories from work use gross efficiency 0.22 (720 kJ → 782 kcal)', () => {
  assert.equal(m.GROSS_EFFICIENCY, 0.22);
  assert.equal(Math.round(m.kcalFromWork(720)), 782);
  assert.equal(Math.round(m.kcalFromWork(720, 0.24)), 717);
  assert.equal(m.kcalFromWork(null), null);
  assert.equal(m.kcalFromWork(0), 0);
});

test('BRIEF 4.14 #13: virtual speed 200 W → 33.9 km/h (m 84, Crr .004, CdA .32, ρ 1.225, η .975)', () => {
  const v = m.virtualSpeedKmh(200, { massKg: 84, crr: 0.004, cda: 0.32, rho: 1.225, eff: 0.975 });
  assert.equal(v.toFixed(1), '33.9');
  // Cardano root satisfies eff·P = (Crr·m·g + ½ρCdA·v²)·v.
  const ms = v / 3.6;
  near((0.004 * 84 * m.GRAVITY + 0.5 * 1.225 * 0.32 * ms * ms) * ms, 0.975 * 200, 1e-6);
  assert.equal(m.virtualSpeedKmh(0), 0);
  assert.equal(m.virtualSpeedKmh(-5), 0);
  assert.equal(m.virtualSpeedKmh(null), null);
  assert.ok(m.virtualSpeedKmh(300) > m.virtualSpeedKmh(200), 'monotonic with power');
  assert.ok(m.virtualSpeedKmh(200, { massKg: 120 }) < m.virtualSpeedKmh(200, { massKg: 60 }), 'heavier is slower');
});

test('BRIEF 4.14 #11: Pw:HR decoupling 200 W @ 140 bpm then 195 W @ 146 bpm → 6.51 %', () => {
  const n = 2400;
  const streams = makeStreams({
    power: [...rep(200, n / 2), ...rep(195, n / 2)],
    hr: [...rep(140, n / 2), ...rep(146, n / 2)],
  });
  const s = m.summarize(streams, { ftp: 250 });
  assert.equal(s.decoupling.toFixed(2), '6.51');
  assert.equal(s.hrCoverage, 1);
  near(s.ef, s.np / s.avgHr, 1e-12);
});

test('BRIEF 4.14 #6: Keytel calories from heart rate (HR 140, age 40)', () => {
  near(m.kcalFromHr({ hr: 140, seconds: 60, weightKg: 80, age: 40, sex: 'male' }), 13.67, 0.005);
  near(m.kcalFromHr({ hr: 140, seconds: 60, weightKg: 65, age: 40, sex: 'female' }), 8.83, 0.005);
  const male = m.kcalFromHr({ hr: 140, seconds: 60, weightKg: 70, age: 40, sex: 'male' });
  const female = m.kcalFromHr({ hr: 140, seconds: 60, weightKg: 70, age: 40, sex: 'female' });
  near(m.kcalFromHr({ hr: 140, seconds: 60, weightKg: 70, age: 40, sex: null }), (male + female) / 2, 1e-9,
    'unknown sex averages the two equations');
  assert.equal(m.kcalFromHr({ hr: 0, seconds: 60, weightKg: 70, age: 40 }), null, 'no reading');
  assert.equal(m.kcalFromHr({ hr: 140, seconds: 60, weightKg: 70, age: null }), null, 'needs age');
  near(m.kcalFromHr({ hr: 80, seconds: 86400, weightKg: 80, heightCm: 180, age: 40, sex: 'male' }), 1730, 1e-9,
    'below 90 bpm: resting rate (Mifflin–St Jeor)');
});

// ---- lead decisions ------------------------------------------------------------------------------------

test('D1/D2/D7 constants and frozen profile values', () => {
  assert.equal(m.CADENCE_SPEED_RATIO, 0.258);
  near(m.cadenceSpeedKmh(80), 20.64, 1e-9);
  assert.equal(m.cadenceSpeedKmh(null), null);
  assert.equal(m.POWER_MODEL_ID, 'qz-baseline-geo-v1');
  const s = m.summarize(makeStreams({ power: rep(150, 60) }), { ftp: 150, ftpProvisional: true, weightKg: 75 });
  assert.equal(s.ftp, 150, 'ftp is used as given (frozen at ride start)');
  assert.equal(s.ftpProvisional, true);
  assert.equal(s.weightKg, 75);
  const none = m.summarize(makeStreams({ power: rep(150, 60) }), { ftp: null, ftpProvisional: true });
  assert.equal(none.ftpProvisional, false, 'no FTP → not provisional');
  assert.equal(none.powerZoneSecs, null);
});

// ---- summarize ---------------------------------------------------------------------------------------

test('summarize: elapsed vs moving vs paused time', () => {
  // 10 samples, the clock jumps 20 s after the 5th (a pause); the last two samples are stopped (cadence 0).
  const t = [0, 1, 2, 3, 4, 25, 26, 27, 28, 29];
  const cadence = [80, 80, 80, 80, 80, 80, 80, 80, 0, 0];
  const s = m.summarize(makeStreams({ t, cadence, power: rep(100, 10) }), {});
  assert.equal(s.elapsedSec, 30);
  assert.equal(s.activeSec, 10);
  assert.equal(s.movingSec, 8);
  assert.equal(s.pausedSec, 20);
  const wall = m.summarize(makeStreams({ t, cadence, power: rep(100, 10) }), {}, { elapsedSec: 95, pausedSec: 85 });
  assert.equal(wall.elapsedSec, 95, 'recorder wall clock wins');
  assert.equal(wall.pausedSec, 85);
});

test('summarize: moving falls back to power, then speed, when the ride has no cadence at all', () => {
  const byPower = m.summarize({ t: seq(4), cadence: rep(null, 4), power: [0, 150, 150, 0] }, {});
  assert.equal(byPower.movingSec, 2);
  const bySpeed = m.summarize({ t: seq(4), speed: [0, 20, 20, 20], distance: [0, 5, 10, 15] }, {});
  assert.equal(bySpeed.movingSec, 3);
  near(bySpeed.avgSpeed, (15 / 3) * 3.6, 1e-9, 'avg speed = distance ÷ moving time');
});

test('summarize: distance, speed, kcal and revolutions', () => {
  const streams = makeStreams({ power: rep(200, 120), cadence: rep(90, 120), speed: rep(36, 120) });
  const s = m.summarize(streams, { weightKg: 80 });
  near(s.distanceM, 1200, 1e-6);
  near(s.avgSpeed, 36, 1e-9);
  assert.equal(s.maxSpeed, 36);
  near(s.kcal, m.kcalFromWork(24), 1e-9, 'kcal = last value of the streams.kcal column');
  assert.equal(s.kj, 24);
  near(s.revolutions, 180, 1e-9, 'Σ cadence ÷ 60');
  assert.equal(s.strokes, s.revolutions);
  const noSources = m.summarize({ t: seq(3), cadence: rep(70, 3), distance: rep(0, 3), kcal: rep(0, 3) }, {});
  assert.equal(noSources.distanceM, null, 'no speed source → no distance');
  assert.equal(noSources.kcal, null, 'no calorie source → null, not 0');
  assert.equal(noSources.avgSpeed, null);
});

test('summarize: power and heart-rate zones count moving seconds; EF needs 80 % HR coverage', () => {
  // FTP 200: Z1 < 110, Z2 110–150, Z3 150–180, Z4 180–210. HR max 200: Z1 < 120, Z2 120–140, Z3 140–160.
  const power = [...rep(100, 60), ...rep(160, 60), ...rep(0, 30)];
  const cadence = [...rep(80, 120), ...rep(0, 30)];
  const hr = [...rep(130, 60), ...rep(150, 30), ...rep(null, 30), ...rep(150, 30)];
  const s = m.summarize(makeStreams({ power, cadence, hr }), { ftp: 200, maxHr: 200 });
  assert.equal(s.movingSec, 120);
  assert.deepEqual(s.powerZoneSecs, [60, 0, 60, 0, 0, 0, 0]);
  assert.deepEqual(s.hrZoneSecs, [0, 60, 30, 0, 0]);
  near(s.hrCoverage, 0.75, 1e-12);
  assert.equal(s.ef, null, 'below 80 % HR coverage');
  assert.equal(s.decoupling, null, 'shorter than 20 min');
  assert.equal(s.profileMaxHr, 200);
  assert.equal(s.maxHr, 150, 'maxHr is the ride maximum');
  const full = m.summarize(makeStreams({ power: rep(200, 600), hr: rep(140, 600) }), { ftp: 250, maxHr: 190 });
  near(full.ef, 200 / 140, 1e-12);
  const noMax = m.summarize(makeStreams({ power: rep(200, 60), hr: rep(140, 60) }), { ftp: 250 });
  assert.equal(noMax.hrZoneSecs, null, 'no max HR → no HR zones');
});

test('summarize: best efforts, HR bests and the power curve', () => {
  const power = [...rep(100, 300), ...rep(400, 5), ...rep(250, 60), ...rep(100, 235)];
  const hr = [...rep(120, 200), null, ...rep(170, 100), ...rep(150, 299)];
  const s = m.summarize(makeStreams({ power, hr }), { ftp: 250 });
  assert.equal(s.best.power[5], 400);
  near(s.best.power[60], (5 * 400 + 55 * 250) / 60, 1e-9);
  assert.equal(s.best.power[1200], null, 'ride shorter than the window');
  assert.deepEqual(Object.keys(s.best.power), ['5', '60', '300', '1200', '3600']);
  assert.equal(s.best.hr[60], 170, 'HR windows need every sample valid');
  assert.equal(s.best.hr[1200], null);
  const secs = s.curve.map((p) => p.sec);
  assert.deepEqual(secs, m.CURVE_DURATIONS.filter((d) => d <= 600));
  assert.ok(s.curve.length <= 30);
  assert.equal(s.curve[0].watts, 400);
  for (let i = 1; i < s.curve.length; i += 1) assert.ok(s.curve[i].watts <= s.curve[i - 1].watts, 'curve never rises');
  assert.deepEqual(m.powerCurve(rep(null, 10)), []);
  assert.deepEqual(m.bestEfforts([1, 2, 3], [2, 5]), { 2: 2.5, 5: null });
});

test('summarize: level stats over moving seconds', () => {
  const resistance = [...rep(8, 50), ...rep(10, 30), ...rep(12, 20)];
  const cadence = [...rep(80, 90), ...rep(0, 10)];
  const s = m.summarize(makeStreams({ power: rep(120, 100), cadence, resistance }), {});
  assert.deepEqual(s.levelSecs, { 8: 50, 10: 30, 12: 10 });
  near(s.avgLevel, (8 * 50 + 10 * 30 + 12 * 10) / 90, 1e-12);
  assert.equal(s.maxLevel, 12);
  assert.equal(s.avgResistance, s.avgLevel);
});

test('summarize: training load falls back to the RPE load; extras pass through', () => {
  const streams = { t: seq(1800), cadence: rep(80, 1800) };
  const s = m.summarize(streams, {}, { rpe: 6, onTargetSec: 1200 });
  near(s.load, 100 * 0.5 * 0.36, 1e-12);
  assert.equal(s.loadSource, 'rpe');
  assert.equal(s.onTargetSec, 1200);
  assert.equal(s.avgPower, null);
  assert.equal(s.curve, null);
});

test('summarize: empty or malformed streams never produce NaN or undefined', () => {
  for (const streams of [{}, null, undefined, { t: [] }, { t: [0, 1], power: ['x', NaN], cadence: [Infinity, -1] }]) {
    const s = m.summarize(streams, null, null);
    assertNoNaNOrUndefined(s);
    assert.ok(s.movingSec >= 0);
  }
  assertNoNaNOrUndefined(m.summarize(makeStreams({ power: rep(0, 40), hr: rep(0, 40) }), { ftp: 200, maxHr: 180 }));
});

test('sliceStreams rebases cumulative columns for lap summaries', () => {
  const streams = makeStreams({ power: [...rep(100, 60), ...rep(200, 60)], speed: rep(30, 120) });
  const lap = m.sliceStreams(streams, 60, 120);
  assert.equal(lap.t[0], 60);
  near(lap.distance[0], 30 / 3.6, 1e-9);
  const s = m.summarize(lap, { ftp: 200 });
  assert.equal(s.avgPower, 200);
  near(s.distanceM, 500, 1e-6);
  near(s.kcal, m.kcalFromWork(12), 1e-9);
  assert.equal(s.elapsedSec, 60);
  assert.equal(m.sliceStreams(streams, 100).t.length, 20, 'end defaults to the end');
  assert.equal(streams.distance.length, 120, 'input untouched');
});

test('trailingMean (3-s / 30-s power)', () => {
  assert.equal(m.trailingMean([100, 200, 300, 400], 3), 300);
  assert.equal(m.trailingMean([100, null, 300], 3), 200);
  assert.equal(m.trailingMean([], 3), null);
  assert.equal(m.trailingMean([null, null], 3), null);
});

// ---- zones -------------------------------------------------------------------------------------------

test('zones: labels, colour keys and exact watt bounds', () => {
  assert.equal(m.POWER_ZONES.length, 7);
  assert.equal(m.HR_ZONES.length, 5);
  assert.deepEqual(m.POWER_ZONES[2], { zone: 3, lo: 0.75, name: 'Tempo', label: 'comfortably hard' });
  assert.ok(Object.isFrozen(m.POWER_ZONES[0]));
  const pz = m.powerZones(200);
  assert.deepEqual(pz.map((z) => z.min), [0, 110, 150, 180, 210, 240, 300]);
  assert.equal(pz[6].max, Infinity);
  assert.equal(pz[1].max, 150);
  assert.deepEqual(pz[3], { zone: 4, name: 'Threshold', label: 'hard, steady breathing', min: 180, max: 210,
    color: '--pz4', key: 'p4' });
  assert.equal(m.zoneOf(110, pz), 2, '0.55 × 200 is exactly 110 → lower-inclusive Z2');
  assert.equal(m.zoneOf(109.99, pz), 1);
  assert.equal(m.zoneOf(0, pz), 1, 'zeros fall in Z1');
  assert.equal(m.zoneOf(5000, pz), 7);
  assert.equal(m.zoneOf(null, pz), null);
  assert.equal(m.zoneOf(150, null), null);
  assert.equal(m.powerZones(null), null);
  assert.equal(m.powerZones(0), null);
  assert.deepEqual(m.timeInZones([100, 120, null, 300, 0], pz), [2, 1, 0, 0, 0, 0, 1]);
  assert.equal(m.timeInZones([1, 2], null), null);
});

test('zones: heart rate by % of max and by heart-rate reserve', () => {
  const max = m.hrZones(182);
  assert.deepEqual(max.map((z) => z.key), ['h1', 'h2', 'h3', 'h4', 'h5']);
  assert.equal(max[2].color, '--hz3');
  assert.equal(max[2].name, 'Moderate');
  near(max[2].min, 127.4, 1e-9);
  near(max[4].min, 163.8, 1e-9);
  const hrr = m.hrZones(180, 60, 'hrr');
  assert.deepEqual(hrr.map((z) => z.min), [0, 132, 144, 156, 168]);
  assert.deepEqual(m.hrZones(180, null, 'hrr').map((z) => z.min), [0, 108, 126, 144, 162], 'hrr needs restHr');
  assert.equal(m.hrZones(null), null);
});

test('targetBand: zone bounds × FTP, Z1 low 0, zones 6–7 not targets', () => {
  assert.deepEqual(m.targetBand(3, 200), { lowW: 150, highW: 180, midW: 165 });
  assert.deepEqual(m.targetBand(1, 200), { lowW: 0, highW: 110, midW: 55 });
  assert.deepEqual(m.targetBand(5, 250), { lowW: 262.5, highW: 300, midW: 281.25 });
  assert.equal(m.targetBand(6, 250), null);
  assert.equal(m.targetBand(7, 250), null);
  assert.equal(m.targetBand(3, null), null);
});

test('createZoneTracker: 2 samples in the new zone, or > 2 % of FTP beyond the edge', () => {
  const zones = m.powerZones(200); // Z3 150–180, Z4 180–210; margin 4 W
  const tr = m.createZoneTracker();
  assert.equal(tr.update(160, zones, 200), 3, 'first sample is adopted at once');
  assert.equal(tr.update(181, zones, 200), 3, '1 W over the edge: wait');
  assert.deepEqual(tr.state, { zone: 3, pending: 4, count: 1 });
  assert.equal(tr.update(182, zones, 200), 4, 'second sample in Z4: switch');
  assert.equal(tr.update(179, zones, 200), 4, 'one sample back in Z3: hold');
  assert.equal(tr.update(181, zones, 200), 4, 'back in the shown zone clears the pending change');
  assert.equal(tr.update(178, zones, 200), 4, 'pending restarts at 1');
  assert.equal(tr.update(175, zones, 200), 3, '5 W below the edge (> 4 W): switch at once');
  assert.equal(tr.update(184, zones, 200), 3, '4 W over is not more than 2 %');
  assert.equal(tr.update(184.5, zones, 200), 4, 'consecutive second sample');
  assert.equal(tr.update(null, zones, 200), null, 'no value clears the zone');
  assert.equal(tr.update(100, zones, 200), 1, 'next value is adopted at once');

  const saved = m.createZoneTracker();
  saved.update(160, zones, 200);
  saved.update(181, zones, 200);
  const restored = m.createZoneTracker({ state: saved.state });
  assert.equal(restored.update(181, zones, 200), 4, 'restored pending count continues');
  restored.reset();
  assert.deepEqual(restored.state, { zone: null, pending: null, count: 0 });

  const hr = m.createZoneTracker();
  const hz = m.hrZones(180); // Z3 126–144, margin 3.6 bpm
  assert.equal(hr.update(140, hz, 180), 3);
  assert.equal(hr.update(148, hz, 180), 4, 'HR 4 bpm beyond the edge: at once');
});

// ---- largest remainder ----------------------------------------------------------------------------------

test('largestRemainder: integer percentages that always sum to 100', () => {
  assert.deepEqual(m.largestRemainder([1, 1, 1]), [34, 33, 33]);
  assert.deepEqual(m.largestRemainder([600, 690, 0, 3]), [47, 53, 0, 0]);
  assert.deepEqual(m.largestRemainder([0, 0, 0]), [0, 0, 0]);
  assert.deepEqual(m.largestRemainder([5, null, -3]), [100, 0, 0]);
  assert.deepEqual(m.largestRemainder([]), []);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let k = 0; k < 300; k += 1) {
    const values = Array.from({ length: 1 + Math.floor(rnd() * 7) }, () => Math.floor(rnd() * 4000));
    if (values.every((v) => v === 0)) values[0] = 1;
    const pct = m.largestRemainder(values);
    assert.equal(pct.reduce((a, b) => a + b, 0), 100, `sum for ${values}`);
    pct.forEach((p, i) => assert.ok(Math.abs(p - (values[i] / values.reduce((a, b) => a + b, 0)) * 100) < 1));
  }
});

// ---- recomputeRide --------------------------------------------------------------------------------------

function estimateRide() {
  const n = 600;
  const cadence = [...rep(80, 300), ...rep(90, 300)];
  const resistance = [...rep(8, 300), ...rep(10, 300)];
  const power = cadence.map((c, i) => m.estimatePower(c, resistance[i], { levels: 16, calibrationPct: 100 }));
  const streams = makeStreams({ power, cadence, resistance, hr: rep(140, n), speed: rep(null, n) });
  streams.speed = power.map((p) => m.virtualSpeedKmh(p, { massKg: 84 }));
  let d = 0;
  streams.distance = streams.speed.map((v) => (d += v / 3.6));
  const profile = { ftp: 200, weightKg: 75, maxHr: 180 };
  const summary = m.summarize(streams, profile, { elapsedSec: 700, pausedSec: 100, onTargetSec: 321 });
  const laps = [
    { index: 0, startIdx: 0, endIdx: 300, summary: m.summarize(m.sliceStreams(streams, 0, 300), profile) },
    { index: 1, startIdx: 300, endIdx: null, summary: m.summarize(m.sliceStreams(streams, 300), profile) },
  ];
  const ride = {
    id: 'r1', startedAt: new Date(2026, 10, 20, 18).getTime(), source: 'bike', rpe: null, summary, laps,
    sources: { power: 'estimate', speed: 'virtual', kcal: 'power', hr: 'grips', level: 'manual' },
    calibrationPct: 100, levels: 16, achievements: [{ type: 'pr', key: 'power5', value: 1, prev: 0, delta: 1, rank: 1 }],
  };
  return { ride, streams };
}

test('recomputeRide: re-estimates power with the current calibration and the ride\'s own levels', () => {
  const { ride, streams } = estimateRide();
  const before = JSON.stringify({ ride, streams });
  const settings = { profile: { ftp: null, weightKg: 75, maxHr: 180, birthYear: null }, bike: { powerCalibration: 120 } };
  const out = m.recomputeRide(ride, streams, settings);
  assert.equal(JSON.stringify({ ride, streams }), before, 'inputs are not mutated');
  out.streams.power.forEach((p, i) => near(p, streams.power[i] * 1.2, 1e-9));
  near(out.ride.summary.kj, ride.summary.kj * 1.2, 1e-6);
  near(out.ride.summary.kcal, ride.summary.kcal * 1.2, 1e-6, 'kcal from power follows the new power');
  assert.ok(out.ride.summary.distanceM > ride.summary.distanceM, 'virtual distance follows the new power');
  assert.equal(out.ride.calibrationPct, 120);
  assert.equal(out.ride.powerModel, 'qz-baseline-geo-v1');
  assert.equal(out.ride.summary.ftp, 150, 'D1 provisional FTP: 2.0 W/kg × 75 kg');
  assert.equal(out.ride.summary.ftpProvisional, true);
  assert.equal(out.ride.summary.elapsedSec, 700, 'wall-clock fields kept');
  assert.equal(out.ride.summary.pausedSec, 100);
  assert.equal(out.ride.summary.onTargetSec, 321);
  assert.deepEqual(out.ride.achievements, ride.achievements, 'achievements unchanged');
  assert.equal(out.ride.laps.length, 2);
  near(out.ride.laps[1].summary.avgPower, ride.laps[1].summary.avgPower * 1.2, 1e-9);
  near(out.ride.laps[0].summary.kj + out.ride.laps[1].summary.kj, out.ride.summary.kj, 1e-9);
});

test('recomputeRide: bike-power rides keep their streams but take the current FTP, weight and max HR', () => {
  const { ride, streams } = estimateRide();
  const bikeRide = { ...ride, sources: { ...ride.sources, power: 'bike' } };
  const settings = { profile: { ftp: 250, weightKg: 80, maxHr: null, birthYear: 1976 }, bike: { powerCalibration: 150 } };
  const out = m.recomputeRide(bikeRide, streams, settings);
  assert.equal(out.streams, streams);
  assert.equal(out.ride.summary.avgPower, ride.summary.avgPower);
  assert.equal(out.ride.summary.ftp, 250);
  assert.equal(out.ride.summary.ftpProvisional, false);
  near(out.ride.summary.intensity, ride.summary.np / 250, 1e-12);
  assert.equal(out.ride.summary.weightKg, 80);
  assert.equal(out.ride.summary.profileMaxHr, Math.round(208 - 0.7 * 50), 'Tanaka at the ride\'s year');
  assert.equal(out.ride.summary.maxHrSource, 'age');
  assert.equal(out.ride.calibrationPct, 100, 'untouched for bike power');
  assert.equal(out.ride.powerModel, undefined);
});

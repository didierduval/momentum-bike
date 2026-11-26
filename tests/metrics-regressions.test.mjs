// Regression tests from the adversarial review of js/ride/metrics.js, power-model.js and insights.js: one test
// per bug fixed (display-precision judgements, exact percentages, tie-breaks, invalid inputs) plus guards for
// the faster summarize() (shared prefix sums agree with the public functions; a 3-hour ride stays cheap).
// Run: node --test tests/metrics-regressions.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as m from '../js/ride/metrics.js';
import { fmtInt, fmtSigned } from '../js/core/format.js';

const rep = (v, n) => Array(n).fill(v);
const seq = (n) => Array.from({ length: n }, (_, i) => i);
const at = (y, mo, d, h = 18) => new Date(y, mo - 1, d, h).getTime();

/** Largest remainder in exact rational arithmetic (BigInt), ties to the earlier item. */
function exactLargestRemainder(values) {
  const v = values.map((x) => BigInt(x));
  const total = v.reduce((a, b) => a + b, 0n);
  const out = v.map((x) => Number((x * 100n) / total));
  const order = v.map((x, i) => [(x * 100n) % total, i])
    .sort((a, b) => (a[0] === b[0] ? a[1] - b[1] : b[0] > a[0] ? 1 : -1));
  const left = 100 - out.reduce((a, b) => a + b, 0);
  for (let k = 0; k < left; k += 1) out[order[k][1]] += 1;
  return out;
}

test('largestRemainder: equal remainders tie to the earlier item (exact, not x / total × 100)', () => {
  // 7400 and 4000 leave the same remainder mod 136; float maths gave the extra point to the 40.
  assert.deepEqual(m.largestRemainder([74, 40, 22]), [55, 29, 16]);
  assert.deepEqual(m.largestRemainder([69, 51]), [58, 42]);
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let k = 0; k < 3000; k += 1) {
    const scale = () => (rnd() < 0.5 ? 100 : 20000);
    const values = Array.from({ length: 2 + Math.floor(rnd() * 6) }, () => Math.floor(rnd() * scale()));
    if (values.every((x) => x === 0)) values[0] = 1;
    assert.deepEqual(m.largestRemainder(values), exactLargestRemainder(values), `values ${values}`);
  }
});

test('formLabel: judged on the number fmtSigned shows (halves round away from zero)', () => {
  assert.equal(fmtSigned(-10.5), '−11');
  assert.equal(m.formLabel(-10.5), 'building', 'shown −11 is building, not balanced');
  assert.equal(m.formLabel(-30.5), 'overreaching', 'shown −31');
  const word = (v) => (v > 5 ? 'fresh' : v >= -10 ? 'balanced' : v >= -30 ? 'building' : 'overreaching');
  for (let k = -800; k <= 200; k += 1) {
    const tsb = k / 20;
    const shown = Number(fmtSigned(tsb).replace('−', '-'));
    assert.equal(m.formLabel(tsb), word(shown), `tsb ${tsb} shows ${fmtSigned(tsb)}`);
  }
});

test('insights: load tests use the whole number the Power card shows', () => {
  const base = { avgPower: 150, ftp: 200, movingSec: 1800, powerZoneSecs: [0, 1800, 0, 0, 0, 0, 0] };
  const recovery = (v) => (v < 25 ? 'easy' : v < 150 ? 'fresh' : v <= 300 ? 'tomorrow' : 'rest');
  const title = (v) => (v >= 100 ? 'strong' : v < 25 ? 'easy' : 'nice');
  assert.equal(m.insights({ ...base, load: 300.4 }).recovery, 'tomorrow', 'shows 300, not "> 300"');
  assert.equal(m.insights({ ...base, load: 24.5 }).recovery, 'fresh', 'shows 25');
  assert.equal(m.insights({ ...base, load: 99.5 }).title, 'strong', 'shows 100');
  for (let k = 0; k <= 4000; k += 1) {
    const load = k / 10;
    const shown = Number(fmtInt(load));
    const ins = m.insights({ ...base, load });
    assert.equal(ins.recovery, recovery(shown), `load ${load}`);
    assert.equal(ins.title, title(shown), `load ${load}`);
  }
});

test('insights: the 105 % / 120 % push bounds are exact decimals (1.05 × 174 = 182.70000000000002)', () => {
  const summary = { avgPower: 150, ftp: 174, load: 60, movingSec: 1800, powerZoneSecs: [0, 1800, 0, 0, 0, 0, 0],
    best: { power: { 300: 54810 / 300, 60: 150 } } }; // integer watts averaging 182.7 W = 105 % of 174
  assert.equal(m.insights(summary).push, '5min');
  summary.best.power = { 300: 150, 60: (120 * 174) / 100 };
  assert.equal(m.insights(summary).push, '1min');
});

test('effortRanks: no throw without a ride; delta in whole watts as shown, so a PR is never "+0 W"', () => {
  assert.deepEqual(m.effortRanks(null, []), { 5: null, 60: null, 300: null, 1200: null, 3600: null });
  const earlier = { id: 'a', startedAt: at(2026, 11, 1), source: 'bike', summary: { best: { power: { 300: 250.4 } } } };
  assert.deepEqual(m.effortRanks(undefined, [earlier])[300], null);
  const ride = { id: 'b', startedAt: at(2026, 11, 2), source: 'bike',
    summary: { weightKg: 80, best: { power: { 300: 250.6 } } } };
  const row = m.effortRanks(ride, [earlier])[300];
  assert.equal(row.rank, 1, '251 W beats 250 W at display precision');
  assert.equal(row.delta, 1, 'not 0.2 (shown "+0 W")');
  assert.equal(row.best, 250.4);
});

test('trainingLoad / eftp: day counts below 1 or invalid fall back instead of returning the whole history', () => {
  const now = at(2026, 11, 26, 20);
  const rides = Array.from({ length: 30 }, (_, i) => ({ id: `r${i}`, startedAt: at(2026, 10, 20 + i), source: 'bike',
    summary: { tss: 50, movingSec: 3600, best: { power: { 1200: 200 + i } } } }));
  rides.push({ id: 'old', startedAt: at(2026, 1, 10), source: 'bike', summary: { tss: 80, movingSec: 3600,
    best: { power: { 1200: 400 } } } });
  assert.equal(m.trainingLoad(rides, 0.5, now).length, 90, 'invalid → the 90-day default, not all 321 days');
  assert.equal(m.trainingLoad(rides, 1, now).length, 1);
  assert.equal(m.trainingLoad(rides, 0, now).length, 90);
  assert.equal(m.eftp(rides, { now, days: Number.NaN }).best20, 229, 'NaN days → 90, not "every ride ever"');
});

test('bestEfforts / powerCurve: fractional windows give null or are skipped, never NaN', () => {
  const power = [100, 200, 300, 400, 500];
  assert.deepEqual(m.bestEfforts(power, [2.5, 2]), { 2.5: null, 2: 450 });
  assert.deepEqual(m.powerCurve(power, [1, 1.5, 3]), [{ sec: 1, watts: 500 }, { sec: 3, watts: 400 }]);
  assert.deepEqual(m.bestEfforts(power, null), m.bestEfforts(power), 'null windows → the default windows');
});

test('sliceStreams: rebases on the last number before the slice when that sample has no distance', () => {
  const streams = { t: seq(6), distance: [5, 10, null, 20, 25, 30], kcal: [1, 2, 3, 4, 5, 6], cadence: rep(80, 6) };
  const lap = m.sliceStreams(streams, 3);
  assert.deepEqual(lap.distance, [10, 15, 20], 'base 10 (the last number), not the ride total');
  assert.deepEqual(lap.kcal, [1, 2, 3]);
});

test('summarize: hrZoneMethod says "max" when the resting HR is not below max HR (as hrZones() does)', () => {
  const streams = { t: seq(60), cadence: rep(80, 60), hr: rep(150, 60) };
  const s = m.summarize(streams, { maxHr: 100, restHr: 120, hrZoneMethod: 'hrr' });
  assert.equal(s.hrZoneMethod, 'max');
  assert.deepEqual(s.hrZoneSecs, [0, 0, 0, 0, 60], '150 bpm ≥ 90 % of 100');
  const ok = m.summarize(streams, { maxHr: 190, restHr: 50, hrZoneMethod: 'hrr' });
  assert.equal(ok.hrZoneMethod, 'hrr');
});

/** A 3-hour ride (10 800 samples) with estimated power, a few nulls and grip-style HR gaps. */
function threeHourRide() {
  const n = 10800;
  const streams = { t: [], power: [], cadence: [], speed: [], hr: [], distance: [], kcal: [], resistance: [] };
  let d = 0;
  let k = 0;
  for (let i = 0; i < n; i += 1) {
    const c = i % 997 === 0 ? 0 : 70 + 20 * Math.sin(i / 50) + (i % 7);
    const level = 6 + (Math.floor(i / 600) % 6);
    const p = i % 1201 === 0 ? null : m.estimatePower(c, level);
    streams.t.push(i + Math.floor(i / 1000) * 30);
    streams.power.push(p);
    streams.cadence.push(c);
    streams.speed.push(m.cadenceSpeedKmh(c));
    streams.hr.push(i % 13 === 0 ? null : 120 + (i % 40));
    d += m.cadenceSpeedKmh(c) / 3.6;
    k += m.kcalFromWork((p ?? 0) / 1000);
    streams.distance.push(d);
    streams.kcal.push(k);
    streams.resistance.push(level);
  }
  return streams;
}

test('summarize: best efforts and curve from the shared prefix sums equal the public functions', () => {
  const streams = threeHourRide();
  const s = m.summarize(streams, { ftp: 200, weightKg: 75, maxHr: 185 });
  assert.deepEqual(s.best.power, m.bestEfforts(streams.power));
  assert.deepEqual(s.curve, m.powerCurve(streams.power));
  assert.equal(s.np, m.normalizedPower(streams.power));
  assert.deepEqual(s.best.hr, m.bestEfforts(streams.hr, m.HR_BEST_WINDOWS, { requireValid: true }));
  assert.equal(s.curve.length, m.CURVE_DURATIONS.filter((x) => x <= 10800).length);
});

test('summarize: a 3-hour ride is cheap enough to run every second, with no NaN or undefined', () => {
  const streams = threeHourRide();
  const profile = { ftp: 200, weightKg: 75, maxHr: 185, restHr: 55, hrZoneMethod: 'hrr' };
  m.summarize(streams, profile); // warm-up
  const runs = 5;
  const t0 = performance.now();
  let s = null;
  for (let i = 0; i < runs; i += 1) s = m.summarize(streams, profile);
  const ms = (performance.now() - t0) / runs;
  assert.ok(ms < 80, `summarize took ${ms.toFixed(1)} ms per call (about 2 ms expected; 80 ms = an O(n²) regression)`);
  const walk = (v, path) => {
    if (v === undefined) assert.fail(`${path} is undefined`);
    if (typeof v === 'number') assert.ok(Number.isFinite(v), `${path} is ${v}`);
    if (v && typeof v === 'object') for (const [key, x] of Object.entries(v)) walk(x, `${path}.${key}`);
  };
  walk(s, 'summary');
  assert.ok(s.decoupling !== null && s.ef !== null, '≥ 80 % HR coverage over 3 hours');
});

// 1.2 grip heart rate (UX §7.22, ARCHITECTURE §10 D19): the TEB6 console starts every grip contact at 72 bpm and
// counts up in steps of 3 until it meets the pulse; Momentum shows "Measuring…" and records nothing meanwhile, ends
// the grip value as soon as the grips are let go, and the demo bike's grips behave like the console.
// The sequences below are synthetic, shaped like real rides (no recorded data in this file).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GRIP_WARMUP, GripHrFilter, cleanGripHr } from '../js/ride/grip-hr.js';
import { SimulatedBike } from '../js/ble/sim.js';
import { hrMissingKey } from '../js/ui/views/ride-live.js';
import { t } from '../js/ui/strings.js';
import { rig } from './recorder-rig.mjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

/** Feed one value per second; returns what the filter let through. */
function run(values, { filter = new GripHrFilter(), t0 = 0 } = {}) {
  return values.map((v, i) => (v === null ? (filter.release(), null) : filter.push(v, t0 + i * 1000)));
}

/** The console's count-up from 72 to `to`, each value held `hold` seconds. */
const countUp = (to, hold = 2, from = 72) => {
  const out = [];
  for (let v = from; v <= to; v += 3) for (let k = 0; k < hold; k += 1) out.push(v);
  return out;
};

test('the rules in one place', () => {
  assert.deepEqual({ ...GRIP_WARMUP }, { startMax: 78, step: 3, holdMs: 4000, maxMs: 60000, gapMs: 3000 });
});

test('a count-up from 72 is not a reading; the first change that is not +3 is', () => {
  const seq = [...countUp(93), 92, 92, 95, 95, 95];   // 72 72 75 75 … 93 93, then 92: the pulse
  const out = run(seq);
  const firstReal = seq.indexOf(92);
  assert.deepEqual(out.slice(0, firstReal), Array(firstReal).fill(null), 'the whole count-up is measuring');
  assert.deepEqual(out.slice(firstReal), [92, 92, 95, 95, 95], 'then every value, +3 steps included');
});

test('a count-up that stops on a value held 4 s: that value is the pulse', () => {
  const seq = [...countUp(96), 96, 96, 96, 96, 96, 97];   // 96 held 2 s inside the count-up, then 5 s more
  const out = run(seq);
  const at = seq.length - 6;                              // the first 96 of the hold after the count-up
  assert.equal(out.filter((v) => v !== null).length > 0, true);
  assert.deepEqual(out.slice(0, at), Array(at).fill(null));
  assert.deepEqual(out.slice(-3), [96, 96, 97], 'settled once the value had been held for 4 s');
});

test('a contact that never moves off 72 never counts (too short to measure); one starting above 78 counts at once', () => {
  assert.deepEqual(run(Array(9).fill(72)), Array(9).fill(null));
  assert.deepEqual(run([75, 75, 78]), [null, null, null], 'a 75 start (the 72 fell between samples) counts up too');
  assert.deepEqual(run([110, 111, 113]), [110, 111, 113]);
  assert.deepEqual(run([79, 82, 85]), [79, 82, 85], 'above startMax nothing is a count-up, +3 steps or not');
});

test('a new contact after letting go — the console\'s 0, or 3 s without a reading — counts up again', () => {
  const f = new GripHrFilter();
  assert.deepEqual(run([...countUp(81), 80, 84], { filter: f }).slice(-2), [80, 84]);
  assert.equal(f.state, 'settled');
  f.release();
  assert.equal(f.push(72, 100_000), null, 'after release(): a new contact');
  assert.equal(f.state, 'measuring');
  const g = new GripHrFilter();
  assert.equal(g.push(120, 0), 120);
  assert.equal(g.push(118, 3000), 118, 'a 3 s gap is still the same contact');
  assert.equal(g.push(72, 6500), null, '3.5 s without a reading: the grips were let go');
});

test('never measuring for more than 60 s; measuring() only while the readings are fresh', () => {
  const f = new GripHrFilter();
  for (let s = 0; s < 60; s += 1) assert.equal(f.push(72, s * 1000), null, `${s} s`);
  assert.equal(f.push(72, 60_000), 72, 'after maxMs the value counts');
  const g = new GripHrFilter();
  g.push(72, 0);
  assert.equal(g.measuring(1000, 5000), true);
  assert.equal(g.measuring(5001, 5000), false, 'a stale reading is not "measuring"');
  g.push(80, 6000);
  assert.equal(g.measuring(6000, 5000), false, 'settled');
});

test('cleanGripHr: saved 1 Hz streams lose each contact\'s count-up, nothing else', () => {
  const hr = [null, null, ...countUp(87), 86, 88, 90, null, null, ...countUp(78), 77, null, 72, 72, 72];
  const t = hr.map((_, i) => i);
  const { hr: out, removed } = cleanGripHr(hr, t);
  assert.equal(out.length, hr.length);
  const kept = out.filter((v) => v !== null);
  assert.deepEqual(kept, [86, 88, 90, 77]);
  assert.equal(removed, countUp(87).length + countUp(78).length + 3);
  // cleaning twice is NOT harmless: the real 77 now follows the gap where the count-up was, so it looks like a new
  // count-up — saved rides are cleaned once, and carry gripHrClean afterwards (as new rides do from the start)
  assert.deepEqual(cleanGripHr(out, t).hr.filter((v) => v !== null), [86, 88, 90]);
  assert.deepEqual(cleanGripHr([], []), { hr: [], removed: 0 });
});

test('recorder: the count-up is recorded as no value, shown as "Measuring…"; letting go ends the value at once', () => {
  const r = rig();
  const seq = [...countUp(90), 89, 91, 92];               // 14 s of count-up, then the pulse
  r.run(seq.length, (s) => ({ cadence: 80, heartRate: seq[s] }));
  const hr = r.rec.streams.hr;
  assert.deepEqual(hr.slice(0, 14), Array(14).fill(null), 'nothing recorded while counting up');
  assert.deepEqual(hr.slice(14), [89, 91, 92]);
  assert.equal(r.rec.stats().hrMeasuring, false);
  assert.equal(r.rec.stats().heartRate, 92);

  r.rec.ingest({ source: 'bike', at: r.now, hrContact: 0 });   // the grips are let go
  r.run(1, { cadence: 80 });
  assert.equal(r.rec.stats().heartRate, null, 'not the last value for 5 more seconds');
  assert.equal(r.rec.streams.hr.at(-1), null);

  r.run(3, (s) => ({ cadence: 80, heartRate: [72, 72, 75][s] }));   // a new contact
  assert.equal(r.rec.stats().heartRate, null);
  assert.equal(r.rec.stats().hrMeasuring, true, 'the tile says Measuring…');
  assert.equal(r.rec.stats().hrStale, true);
});

test('the tile: "Measuring…" while the grips count up (UX §9)', () => {
  assert.equal(t('tile.hrMeasuring'), 'Measuring…');
  assert.equal(hrMissingKey({ hrSource: 'grips', measuring: true }), 'tile.hrMeasuring');
  assert.equal(hrMissingKey({ hrSource: 'grips', measuring: false }), 'tile.hrGrips');
  assert.equal(hrMissingKey({ hrSource: 'grips', measuring: true, hrmState: 'reconnecting' }), 'tile.hrStrap');
  assert.equal(hrMissingKey({ hrSource: 'strap', measuring: true }), 'tile.hrNone', 'only the grips measure');
  assert.match(read('js/ui/views/ride-live.js'), /measuring: lastStats\?\.hrMeasuring === true/);
  assert.match(read('sw.js'), /'\.\/js\/ride\/grip-hr\.js'/);
});

/** Fake timers for the demo bike: advance(ms) runs due timers in order. */
function fakeTimers() {
  let now = 1_764_000_000_000;
  let seq = 0;
  const timers = new Map();
  const add = (fn, ms, repeat) => { seq += 1; timers.set(seq, { fn, ms, at: now + ms, repeat }); return seq; };
  return {
    now: () => now,
    setTimeout: (fn, ms) => add(fn, ms, false),
    setInterval: (fn, ms) => add(fn, ms, true),
    clearTimeout: (id) => timers.delete(id),
    clearInterval: (id) => timers.delete(id),
    advance(ms) {
      const end = now + ms;
      for (;;) {
        let next = null;
        for (const [id, tm] of timers) if (tm.at <= end && (!next || tm.at < next[1].at)) next = [id, tm];
        if (!next) break;
        const [id, tm] = next;
        now = tm.at;
        if (tm.repeat) tm.at += tm.ms; else timers.delete(id);
        tm.fn();
      }
      now = end;
    },
  };
}

test('demo bike (teb6): the grips start at 72 and count up 3 bpm every 2 s, then follow the pulse; letting go once', async () => {
  const clock = fakeTimers();
  let seed = 7;
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const sim = new SimulatedBike({ autoPedal: true, random, ...clock });
  const readings = [];
  sim.on('data', (x) => readings.push(x));
  const p = sim.connect();
  clock.advance(600);
  assert.equal(await p, true);
  sim.setRider({ cadence: 90, grips: true });
  clock.advance(120_000);                       // two minutes of hard pedalling: the pulse is well above 100
  readings.length = 0;
  sim.setRider({ cadence: 90, grips: false });
  clock.advance(5000);
  assert.equal(readings.filter((x) => x.hrContact === 0).length, 1, 'one release');
  assert.ok(readings.every((x) => x.heartRate === undefined));
  readings.length = 0;
  sim.setRider({ cadence: 90, grips: true });
  clock.advance(20_000);
  const hr = readings.map((x) => x.heartRate).filter((v) => v !== undefined);
  assert.equal(hr[0], 72, 'a new contact starts at the console default');
  const steps = new Set();
  for (let i = 1; i < 12; i += 1) if (hr[i] !== hr[i - 1]) steps.add(hr[i] - hr[i - 1]);
  assert.deepEqual([...steps], [3], 'counting up in steps of 3');
  assert.ok(hr.slice(0, 4).filter((v) => v === 72).length >= 2, 'each step held about 2 s (1 Hz readings)');
  assert.equal(sim.profile, 'teb6');
  sim.disconnect?.();
});

// ---- saved rides (1.2 cleanup, D19) ------------------------------------------------------------------------------

const metrics = await import('../js/ride/metrics.js');

/** A 10-minute grip ride saved before 1.2: two contacts that each start with the console's count-up. */
function oldRide() {
  const n = 600;
  const t = Array.from({ length: n }, (_, i) => i);
  const cadence = Array(n).fill(90);
  const power = cadence.map((c) => metrics.estimatePower(c, 8));
  const speed = cadence.map((c) => c * 0.2579);
  const distance = speed.map((_, i) => Math.round((i * 90 * 0.2579) / 3.6));
  const kcal = power.map((_, i) => i * 0.2);
  const resistance = Array(n).fill(8);
  const hr = Array(n).fill(null);
  const contact = (from, values) => values.forEach((v, k) => { hr[from + k] = v; });
  contact(120, [...countUp(111), ...Array(40).fill(0).map((_, k) => 112 + (k % 3))]);   // count-up, then ~113
  contact(400, [...countUp(120), ...Array(60).fill(0).map((_, k) => 121 + (k % 2))]);   // count-up, then ~121
  const streams = { t, power, cadence, speed, hr, distance, kcal, resistance };
  const prof = { ftp: 220, ftpProvisional: true, weightKg: 80, maxHr: 177, maxHrSource: 'age', hrZoneMethod: 'max' };
  const summary = { ...metrics.summarize(streams, prof), profileMaxHr: 177, maxHrSource: 'age' };
  const laps = [{ index: 1, startIdx: 0, endIdx: 300, startT: 0, summary: metrics.summarize(metrics.sliceStreams(streams, 0, 300), prof) },
    { index: 2, startIdx: 300, endIdx: n, startT: 300, summary: metrics.summarize(metrics.sliceStreams(streams, 300, n), prof) }];
  const ride = { id: 'r1', startedAt: Date.UTC(2026, 10, 26, 19), source: 'bike', name: 'Evening ride',
    sources: { power: 'estimate', speed: 'bike', kcal: 'power', hr: 'grips', level: 'manual' }, summary, laps, schema: 2 };
  return { ride, streams };
}

test('cleanRideGripHr: only the heart-rate figures change; once only; the inputs stay as they were', () => {
  const { ride, streams } = oldRide();
  const frozen = JSON.stringify({ ride, streams });
  const out = metrics.cleanRideGripHr(ride, streams);
  assert.equal(JSON.stringify({ ride, streams }), frozen, 'not mutated');
  assert.equal(out.removed, countUp(111).length + countUp(120).length);
  assert.equal(out.ride.gripHrClean, true);
  const a = ride.summary;
  const b = out.ride.summary;
  assert.ok(b.avgHr > a.avgHr + 5, `avg HR ${a.avgHr.toFixed(1)} → ${b.avgHr.toFixed(1)}`);
  assert.ok(b.hrCoverage < a.hrCoverage);
  assert.notDeepEqual(b.hrZoneSecs, a.hrZoneSecs);
  for (const key of ['distanceM', 'kcal', 'kj', 'avgPower', 'np', 'tss', 'load', 'avgCadence', 'movingSec', 'ftp',
    'weightKg', 'profileMaxHr']) assert.deepEqual(b[key], a[key], key);
  assert.deepEqual(b.best.power, a.best.power);
  assert.ok(out.ride.laps[1].summary.avgHr > ride.laps[1].summary.avgHr, 'laps too');
  assert.equal(out.streams.hr.filter((v) => v !== null).length, streams.hr.filter((v) => v !== null).length - out.removed);
  assert.equal(metrics.cleanRideGripHr(out.ride, out.streams), null, 'a cleaned ride is never cleaned again');
});

test('cleanRideGripHr: nothing for strap or mixed heart rate, demo rides, rides recorded since 1.2, no stream', () => {
  const { ride, streams } = oldRide();
  assert.equal(metrics.cleanRideGripHr({ ...ride, sources: { ...ride.sources, hr: 'strap' } }, streams), null);
  assert.equal(metrics.cleanRideGripHr({ ...ride, sources: { ...ride.sources, hr: 'mixed' } }, streams), null);
  assert.equal(metrics.cleanRideGripHr({ ...ride, source: 'sim' }, streams), null);
  assert.equal(metrics.cleanRideGripHr({ ...ride, gripHrClean: true }, streams), null);
  assert.equal(metrics.cleanRideGripHr(ride, null), null);
  assert.equal(metrics.cleanRideGripHr(null, streams), null);
});

test('app: the cleanup runs in the background at start-up and after a restore, one run at a time', () => {
  const app = read('js/app.js');
  assert.match(app, /await refreshRecords\(\);\n {4}cleanSavedGripHr\(\);/);
  assert.match(app, /if \(p\?\.restored === true \|\| p\?\.reason === 'restore'\) cleanSavedGripHr\(\);/);
  assert.match(app, /gripCleanRun \?\?= \(async \(\) => \{/);
  assert.match(app, /const out = metrics\.cleanRideGripHr\(ride, await ctx\.db\.streams\.get\(ride\.id\)\);/);
  assert.match(app, /ctx\.events\.emit\('ride-updated', \{ all: true, count, reason: 'grip-hr' \}\)/);
});

// 2.13.0 outdoor recording (ARCHITECTURE §10 D43, UX §7.53): the GPS maths (distance, the jitter anchor, jumps,
// climb, the route path, the 200 m privacy trim), the step counter, the OutdoorRecorder (moving time, splits, a
// frozen-page gap, pause, snapshot / restore, the record) and the GPX / TCX files. Synthetic tracks only. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Climb, GEO_RULES, GpsTrack, distanceM, routePath, trimRange } from '../js/outdoor/geo.js';
import { STEP_RULES, StepCounter } from '../js/outdoor/steps.js';
import { OUTDOOR_RULES, OutdoorRecorder, kcalFromDistance } from '../js/outdoor/outdoor-recorder.js';
import { outdoorFileName, toGPX, toOutdoorTCX } from '../js/outdoor/outdoor-export.js';

const LAT0 = 47.0;
const LON0 = 8.0;
const M_PER_DEG_LAT = 111_195;   // with EARTH_R = 6371008.8
const north = (m) => LAT0 + m / M_PER_DEG_LAT;

/** A recorder walking north at `mps` for `sec` seconds, one fix a second, then ticked. */
function walk({ sport = 'walk', mps = 1.4, sec = 120, acc = 5, startAt = 1_000_000, rec = null } = {}) {
  let now = startAt;
  const r = rec ?? new OutdoorRecorder({ sport, now: () => now });
  if (r.state === 'idle') r.start(now);
  const base = r.distanceM;
  for (let i = 1; i <= sec; i++) {
    now = startAt + i * 1000;
    r.addFix({ t: now, lat: north(base + mps * i), lon: LON0, acc, alt: 400 });
    r.tick(now);
  }
  return { r, now: () => now, setNow: (v) => { now = v; } };
}

test('distanceM: one degree of latitude is about 111.2 km; zero for the same point', () => {
  assert.ok(Math.abs(distanceM({ lat: 0, lon: 0 }, { lat: 1, lon: 0 }) - M_PER_DEG_LAT) < 1);
  assert.equal(distanceM({ lat: LAT0, lon: LON0 }, { lat: LAT0, lon: LON0 }), 0);
});

test('GpsTrack: standing still adds nothing; a real move adds its distance; weak fixes and jumps are dropped', () => {
  const g = new GpsTrack({ sport: 'walk' });
  assert.equal(g.add({ t: 0, lat: LAT0, lon: LON0, acc: 5 }).kind, 'first');
  assert.equal(g.add({ t: 1000, lat: north(2), lon: LON0, acc: 5 }).kind, 'still');
  const mv = g.add({ t: 10_000, lat: north(12), lon: LON0, acc: 5 });
  assert.equal(mv.kind, 'move');
  assert.ok(Math.abs(mv.addM - 12) < 0.1);
  assert.equal(g.add({ t: 11_000, lat: north(20), lon: LON0, acc: 80 }).kind, 'weak');
  assert.equal(g.add({ t: 12_000, lat: north(500), lon: LON0, acc: 5 }).kind, 'jump');
  assert.equal(g.add({ t: 13_000, lat: north(505), lon: LON0, acc: 5 }).kind, 'jump');
  assert.equal(g.add({ t: 14_000, lat: north(510), lon: LON0, acc: 5 }).kind, 'reset', 'jumps that agree move the anchor');
  assert.equal(g.add({ t: 0, lat: 0, lon: 0 }).kind, 'bad');
});

test('Climb: noise under 5 m adds nothing, a real climb counts once', () => {
  const c = new Climb();
  for (const a of [400, 402, 399, 403, 400]) c.add(a);
  assert.equal(c.up, 0);
  for (const a of [406, 412, 420, 418, 425]) c.add(a);
  assert.equal(c.up, 25);
});

test('routePath: fits the box, north up, lifts the pen over a gap', () => {
  const lat = [north(0), north(100), null, north(200)];
  const lon = [LON0, LON0, null, LON0];
  const p = routePath(lat, lon, { w: 300, h: 200, pad: 10 });
  assert.match(p.d, /^M/);
  assert.equal((p.d.match(/M/g) ?? []).length, 2, 'two pieces');
  assert.ok(p.start[1] > p.end[1], 'north is up');
  assert.equal(routePath([north(0)], [LON0], { w: 300, h: 200 }).d, '');
});

test('trimRange: hides the first and last 200 m, nothing left on a short route', () => {
  const dist = Array.from({ length: 101 }, (_, i) => i * 10);   // 0 … 1000 m
  assert.deepEqual(trimRange(dist, 200), { from: 20, to: 80 });
  assert.equal(trimRange(dist.slice(0, 40), 200), null);
  assert.deepEqual(trimRange(dist, 0), { from: 0, to: 100 });
});

test('StepCounter: a 2 Hz swing counts 2 steps a second after the first four; a single bump counts none', () => {
  const c = new StepCounter();
  for (let t = 0; t <= 10_000; t += 20) c.add(t, 0, 0, 9.81 + 3 * Math.sin((2 * Math.PI * 2 * t) / 1000));
  assert.ok(c.steps >= 18 && c.steps <= 21, `steps ${c.steps}`);
  assert.ok(c.cadence(10_000) >= 110 && c.cadence(10_000) <= 126, `cadence ${c.cadence(10_000)}`);
  const b = new StepCounter();
  for (let t = 0; t <= 3000; t += 20) b.add(t, 0, 0, t > 1000 && t < 1100 ? 14 : 9.81);
  assert.equal(b.steps, 0);
  assert.equal(STEP_RULES.startSteps, 4);
});

test('OutdoorRecorder: a 2-minute walk at 1.4 m/s — distance, moving time, pace, samples', () => {
  const { r } = walk({ sec: 120 });
  const s = r.stats();
  assert.ok(Math.abs(s.distanceM - 168) < 15, `distance ${s.distanceM}`);
  assert.ok(s.movingSec >= 100 && s.movingSec <= 120, `moving ${s.movingSec}`);
  assert.ok(Math.abs(s.avgPaceSec - 1000 / 1.4) < 120, `pace ${s.avgPaceSec}`);
  assert.equal(s.gps, 'good');
  assert.equal(r.s.t.length, s.movingSec);
  assert.ok(r.s.lat.every((v) => v !== null));
});

test('OutdoorRecorder: standing still is not moving time; a weak GPS shows "weak"', () => {
  let now = 0;
  const r = new OutdoorRecorder({ now: () => now });
  r.start(0);
  for (let i = 1; i <= 60; i++) {
    now = i * 1000;
    r.addFix({ t: now, lat: north(i % 2 ? 2 : -2), lon: LON0, acc: 8 });
    r.tick(now);
  }
  assert.equal(r.stats().movingSec, 0);
  assert.equal(r.stats().distanceM, 0);
  r.addFix({ t: now, lat: north(0), lon: LON0, acc: 60 });
  assert.equal(r.stats(now).gps, 'weak');
});

test('OutdoorRecorder: km splits on a 2.5 km run, the last one partial', () => {
  const { r, now } = walk({ sport: 'run', mps: 3.0, sec: 840 });
  const { record } = r.finish(now());
  const sp = record.outdoor.splits;
  assert.equal(sp.length, 3);
  assert.deepEqual(sp.map((x) => x.n), [1, 2, 3]);
  assert.equal(sp[2].part, true);
  assert.ok(Math.abs(sp[1].sec - 333) < 12, `split 2 ${sp[1].sec} s`);
});

test('OutdoorRecorder: a frozen page — gap seconds count when the next fix shows movement, straight line', () => {
  const { r, setNow } = walk({ sec: 60, startAt: 0 });
  const before = r.distanceM;
  const moving = r.movingSec;
  setNow(180_000);
  r.tick(180_000);                                   // 120 s at once: a gap
  assert.equal(r.stats(180_000).waitingGap, true);
  r.addFix({ t: 180_000, lat: north(before + 160), lon: LON0, acc: 5 });
  assert.equal(r.gaps.length, 1);
  assert.equal(r.gaps[0].moving, true);
  assert.ok(r.movingSec >= moving + 100, 'the gap counted');
  assert.ok(Math.abs(r.distanceM - before - 160) < 3, `added ${r.distanceM - before} m`);
  assert.ok(OUTDOOR_RULES.gapSec < 120);
});

test('OutdoorRecorder: pause — a walk while paused adds nothing; resume goes on', () => {
  const { r, now, setNow } = walk({ sec: 60, startAt: 0 });
  r.pause();
  const d = r.distanceM;
  setNow(now() + 30_000);
  assert.equal(r.addFix({ t: now(), lat: north(d + 300), lon: LON0, acc: 5 }), 'off');
  r.resume();
  const t0 = now();
  walk({ sec: 30, startAt: t0, rec: r });
  assert.ok(r.distanceM - d < 60, `added ${r.distanceM - d} m`);
});

test('OutdoorRecorder: heart rate, calories, snapshot and restore, the record', () => {
  let now = 0;
  const r = new OutdoorRecorder({ sport: 'run', now: () => now, profile: { weightKg: 70, age: 50, sex: 'm' } });
  r.start(0);
  for (let i = 1; i <= 300; i++) {
    now = i * 1000;
    r.addHr(150, now);
    r.addFix({ t: now, lat: north(3 * i), lon: LON0, acc: 4, alt: 400 + i * 0.1 });
    r.tick(now);
  }
  const snap = JSON.parse(JSON.stringify(r.snapshot()));
  const back = OutdoorRecorder.restore(snap, { now: () => now });
  assert.equal(back.state, 'paused');
  assert.equal(back.distanceM, r.distanceM);
  assert.equal(back.s.t.length, r.s.t.length);
  assert.equal(OutdoorRecorder.restore({ v: 2 }), null);
  const { record, streams } = back.finish(now);
  assert.equal(record.id, 'o0');
  assert.equal(record.kind, 'outdoor');
  assert.equal(record.outdoor.sport, 'run');
  assert.equal(record.summary.avgHr, 150);
  assert.equal(record.summary.kcalSource, 'hr');
  assert.ok(record.summary.kcal > 30 && record.summary.kcal < 120, `kcal ${record.summary.kcal}`);
  assert.equal(record.summary.climbM, 25);
  assert.equal(record.sources.hr, 'strap');
  assert.ok(Array.isArray(streams.lat) && Array.isArray(streams.hr));
  assert.equal(streams.cadence, undefined, 'no motion: no cadence column');
});

test('kcalFromDistance: walking 0.75, running 1.0 kcal per kg per km, cycling by MET', () => {
  assert.equal(kcalFromDistance('run', 5000, 1800, 70), 350);
  assert.equal(kcalFromDistance('walk', 4000, 3000, 80), 240);
  assert.equal(Math.round(kcalFromDistance('ride', 20_000, 3600, 75)), 8 * 75);
});

test('isShort: under a minute or under 100 m', () => {
  assert.equal(walk({ sec: 30 }).r.isShort(), true);
  assert.equal(walk({ sec: 120 }).r.isShort(), false);
});

test('GPX and TCX: positions, heart rate, the 200 m trim, the file name', () => {
  let now = 0;
  const r = new OutdoorRecorder({ sport: 'run', now: () => now });
  r.start(Date.UTC(2026, 11, 4, 7, 30));
  const t0 = r.startedAt;
  for (let i = 1; i <= 400; i++) {
    now = t0 + i * 1000;
    r.addHr(140, now);
    r.addFix({ t: now, lat: north(3 * i), lon: LON0, acc: 4, alt: 400 });
    r.tick(now);
  }
  const { record, streams } = r.finish(now);
  const full = toGPX(record, streams, { name: 'Run & fun', hideEnds: false });
  assert.match(full, /<gpx version="1.1"/);
  assert.match(full, /<type>running<\/type>/);
  assert.match(full, /Run &amp; fun/);
  assert.match(full, /<gpxtpx:hr>140<\/gpxtpx:hr>/);
  const trimmed = toGPX(record, streams);
  const count = (s) => (s.match(/<trkpt /g) ?? []).length;
  assert.ok(count(trimmed) < count(full) - 100, 'about 2 × 67 samples hidden');
  const tcx = toOutdoorTCX(record, streams, { hideEnds: false });
  assert.match(tcx, /Sport="Running"/);
  assert.match(tcx, /<LatitudeDegrees>/);
  assert.match(tcx, /<AverageHeartRateBpm><Value>140<\/Value>/);
  assert.throws(() => toGPX({ kind: 'ride', startedAt: 1 }, streams), TypeError);
  assert.match(outdoorFileName(record, 'gpx'), /^momentum-2026-12-04-\d{4}-run\.gpx$/);
  assert.equal(GEO_RULES.trimM, 200);
});

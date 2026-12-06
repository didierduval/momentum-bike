// 2.15.0: the race as a picture (race-view.js: where each one is, the track's shape, the gap line; the view setting)
// and re-splitting the laps by a new rule (lap-edit.js lapSplits / resplitSavedLaps, RideRecorder.resplitLaps).
// Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RACE_VIEWS, gapPath, nextRaceView, raceFigureModel, stadium, stadiumArc, stadiumPath, stadiumPoint }
  from '../js/ride/race-view.js';
import { lapTrack } from '../js/ride/ghost.js';
import { lapSplits, resplitSavedLaps } from '../js/ride/lap-edit.js';
import { makeSettings, rig } from './recorder-rig.mjs';

const FAST = { cadence: 85, speed: 36 };   // 10 m per second
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} ≈ ${b}`);

// ---- re-split ------------------------------------------------------------------------------------------------------

test('lapSplits: the marks of a rule from the ride start, as the auto lap finds them', () => {
  const n = 1005;
  const streams = { t: Array.from({ length: n }, (_, i) => i), distance: Array.from({ length: n }, (_, i) => 10 * (i + 1)),
    cadence: Array.from({ length: n }, (_, i) => (i >= 100 && i < 130 ? 0 : 85)) };
  assert.deepEqual(lapSplits(streams, { km: 2 }), [200, 400, 600, 800, 1000]);
  assert.deepEqual(lapSplits(streams, { min: 5 }), [330, 630, 930], '30 stopped seconds do not count');
  assert.deepEqual(lapSplits(streams, { km: 0, min: 0 }), []);
  assert.deepEqual(lapSplits(null, { km: 2 }), []);
});

test('live: 10 km with 5 km laps and a tap, then 2 km and Re-split → five 2 km laps; the next one at 12 km', () => {
  const r = rig({ settings: { ride: { autoLapKm: 5 } } });
  r.run(120, FAST);
  r.rec.lap();
  r.run(900, FAST);   // 10.2 km: laps at the tap, 5 km and 10 km
  assert.deepEqual(r.rec.laps.map((l) => l.startIdx), [0, 120, 500, 1000]);
  assert.equal(r.rec.resplitLaps(), 3, 'with 5 km: the 5 km laps only (the tap goes)');
  assert.deepEqual(r.rec.laps.map((l) => l.startIdx), [0, 500, 1000]);
  r.rec.setAutoLap({ km: 2, min: 0 });
  assert.equal(r.rec.resplitLaps(), 6);
  assert.deepEqual(r.rec.laps.map((l) => [l.index, l.startIdx, l.trigger ?? null]),
    [[1, 0, null], [2, 200, 'distance'], [3, 400, 'distance'], [4, 600, 'distance'], [5, 800, 'distance'], [6, 1000, 'distance']]);
  assert.deepEqual(r.rec.lapStats().slice(0, 5).map((l) => Math.round(l.distanceM)), [2000, 2000, 2000, 2000, 2000]);
  r.run(200, FAST);
  assert.deepEqual(r.rec.laps.map((l) => l.startIdx).slice(-2), [1000, 1200], 'the auto lap goes on at 12 km');
  r.rec.setAutoLap({ km: 0, min: 0 });
  assert.equal(r.rec.resplitLaps(), null, 'no auto lap: nothing to split by');
});

test('saved: a ride split again by 2 km, each lap with its own summary', () => {
  const r = rig({ settings: { ride: { autoLapKm: 5 } } });
  r.run(1050, FAST);
  const { ride, streams } = r.rec.finish();
  assert.equal(ride.laps.length, 3);
  const laps = resplitSavedLaps(ride, streams, { km: 2, min: 0 });
  assert.deepEqual(laps.map((l) => [l.index, l.startIdx, l.endIdx, l.trigger ?? null]),
    [[1, 0, 200, null], [2, 200, 400, 'distance'], [3, 400, 600, 'distance'], [4, 600, 800, 'distance'],
      [5, 800, 1000, 'distance'], [6, 1000, 1050, 'distance']]);
  near(laps[0].summary.distanceM, 2000);
  assert.equal(laps[5].summary.movingSec, 50);
  assert.equal(resplitSavedLaps(ride, streams, { km: 0, min: 0 }), null);
  assert.equal(resplitSavedLaps(ride, null, { km: 2 }), null);
});

// ---- the race as a picture -----------------------------------------------------------------------------------------

test('figure model: you and the raced lap at the same moving time, as shares of the raced lap; the gap over time', () => {
  const streams = { t: [], cadence: [], distance: [] };
  for (let i = 0; i < 300; i += 1) {   // lap 1: 200 s at 10 m/s (2 km); lap 2 so far: 100 s at 12 m/s
    streams.t.push(i);
    streams.cadence.push(85);
    streams.distance.push(i < 200 ? 10 * (i + 1) : 2000 + 12 * (i - 199));
  }
  const m = raceFigureModel(lapTrack(streams, 0, 200), lapTrack(streams, 200, null));
  near(m.total, 2000);
  near(m.youM, 1200);
  near(m.ghostM, 1000);
  near(m.you, 0.6);
  near(m.ghost, 0.5);
  near(m.gapM, 200);
  assert.equal(m.series[m.series.length - 1][0], 100);
  near(m.series[m.series.length - 1][1], 200);
  assert.ok(m.series.length <= 92);
  assert.equal(raceFigureModel(null, lapTrack(streams, 200, null)), null);
  near(raceFigureModel(lapTrack(streams, 0, 200), lapTrack(streams, 200, null), { distanceM: 4000 }).you, 0.3);
});

test('track shape: the start at the left end of the home straight, half a lap at the far end of the top', () => {
  const s = stadium(300, 140, 16);
  near(s.perimeter, 2 * s.l + 2 * Math.PI * s.r);
  const p0 = stadiumPoint(0, s);
  near(p0.x, s.cx - s.l / 2);
  near(p0.y, s.cy + s.r);
  const half = stadiumPoint(0.5, s);
  near(half.x, s.cx + s.l / 2, 1e-6);
  near(half.y, s.cy - s.r, 1e-6);
  const right = stadiumPoint((s.l + Math.PI * s.r / 2) / s.perimeter, s);
  near(right.x, s.cx + s.l / 2 + s.r, 1e-6);
  near(stadiumPoint(2, s).x, p0.x, 1e-6, 'more than a lap stays at the line');
  assert.match(stadiumPath(s), /^M[\d.]+ [\d.]+H[\d.]+A/);
  assert.equal(stadiumArc(0, s), '');
  assert.match(stadiumArc(0.25, s), /^M/);
});

test('gap line: centred on zero, at least ± 10 m; the views go round', () => {
  const g = gapPath([[0, 0], [50, 30], [100, -60]], 300, 110);
  assert.equal(g.max, 60);
  assert.equal(g.zeroY, 55);
  assert.match(g.d, /^M6\.0 55\.0L/);
  assert.equal(gapPath([], 300, 110).max, 10);
  assert.deepEqual([...RACE_VIEWS], ['track', 'bars', 'gap']);
  assert.equal(nextRaceView('track'), 'bars');
  assert.equal(nextRaceView('gap'), 'track');
  assert.equal(nextRaceView('junk'), 'track');
  assert.equal(makeSettings({}).ride.raceView, 'track');
  assert.equal(makeSettings({ ride: { raceView: 'gap' } }).ride.raceView, 'gap');
  assert.equal(makeSettings({ ride: { raceView: 'pie' } }).ride.raceView, 'track');
});

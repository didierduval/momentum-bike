// 2.14.0: averages on tap (tile modes: now · 30 s · lap · last lap · ride) and the lap page (delete a lap — it joins
// the lap before it — or change what started it, live in the recorder and on a saved ride; the auto lap that follows
// keeps its mark). Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TILE_MODES, cleanMode, homeMode, lastMean, modeStats, modeValue, nextMode, tileFamily } from '../js/ride/tile-modes.js';
import { lapPageRow, mergeSavedLap, setSavedLapTrigger } from '../js/ride/lap-edit.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';
import { rig } from './recorder-rig.mjs';

const FAST = { cadence: 85, speed: 36 };   // 10 m per second: 5 km every 500 s

// ---- averages on tap ------------------------------------------------------------------------------------------------

test('tile modes: only power, heart rate, cadence and speed average; a tap goes round the five', () => {
  for (const m of ['power', 'avgPower', 'heartRate', 'avgHeartRate', 'cadence', 'speed', 'avgSpeed']) assert.ok(tileFamily(m), m);
  for (const m of ['time', 'distance', 'kcal', 'level', null, undefined]) assert.equal(tileFamily(m), null, String(m));
  assert.deepEqual([...TILE_MODES], ['now', 'avg30', 'lap', 'lastLap', 'ride']);
  let m = 'now';
  const seen = [];
  for (let i = 0; i < 6; i += 1) { seen.push(m); m = nextMode(m); }
  assert.deepEqual(seen, ['now', 'avg30', 'lap', 'lastLap', 'ride', 'now']);
  assert.equal(nextMode('junk'), 'now');
  assert.equal(homeMode('power'), 'now');
  assert.equal(homeMode('avgPower'), 'ride');
  assert.equal(cleanMode('power', 'lap'), 'lap');
  assert.equal(cleanMode('power', 'junk'), 'now');
  assert.equal(cleanMode('avgSpeed', undefined), 'ride');
  assert.equal(cleanMode('time', 'lap'), 'now', 'time never averages');
});

test('tile modes: the values — now, the last 30 samples, this lap, the last lap, the whole ride', () => {
  const power = [...Array(40).fill(100), ...Array(30).fill(200)];
  const hr = [...Array(60).fill(null), ...Array(10).fill(150)];
  const st = { power3s: 210, power: 205, heartRate: null, cadence: 88, speed: 31, avgPower: 140, avgHr: 145,
    avgCadence: 85, avgSpeed: 30, lap: { avgPower: 190, avgHr: 150, avgCadence: 90, avgSpeed: 32 },
    prevLap: { avgPower: 120, avgHr: 140, avgCadence: 80, avgSpeed: 28 } };
  const streams = { power, hr, cadence: [], speed: [] };
  assert.equal(lastMean(power), 200);
  assert.equal(lastMean(hr), 150, 'missing heart rates skipped');
  assert.equal(lastMean([]), null);
  assert.equal(lastMean(null), null);
  assert.deepEqual(TILE_MODES.map((m) => modeValue('power', m, st, streams)), [210, 200, 190, 120, 140]);
  assert.deepEqual(TILE_MODES.map((m) => modeValue('avgHeartRate', m, st, streams)), [null, 150, 150, 140, 145]);
  assert.deepEqual(TILE_MODES.map((m) => modeValue('cadence', m, st, streams)), [88, null, 90, 80, 85]);
  assert.equal(modeValue('speed', 'lastLap', { ...st, prevLap: null }, streams), null, 'no last lap yet');
  const p = modeStats('power', 'lap', { ...st, powerZone: 4 }, streams);
  assert.deepEqual([p.power3s, p.power, p.powerZone], [190, 190, null], 'an averaged power has no zone pill');
  assert.equal(modeStats('power', 'now', st, streams), st, 'home mode: the stats as they are');
  assert.equal(modeStats('avgPower', 'now', st, streams).avgPower, 210, 'an avg tile tapped to now shows now');
  assert.equal(modeStats('distance', 'lap', st, streams), st);
});

// ---- the lap page, live --------------------------------------------------------------------------------------------

test('live: deleting the mistaken lap joins it to lap 1; the 5 km auto lap still lands on 5 km', () => {
  const r = rig({ settings: { ride: { autoLapKm: 5 } } });
  r.run(53, FAST);
  r.rec.lap();          // the mis-tap
  r.run(100, FAST);
  assert.equal(r.rec.mergeLap(1), false, 'lap 1 has nothing before it');
  assert.equal(r.rec.mergeLap(2), true);
  assert.deepEqual(r.rec.laps.map((l) => [l.index, l.startIdx, l.endIdx]), [[1, 0, null]]);
  assert.equal(r.rec.stats().lap.movingSec, 153, 'the current lap is lap 1 again, from the start');
  r.run(400, FAST);
  assert.deepEqual(r.rec.laps.map((l) => [l.index, l.startIdx, l.trigger ?? null]), [[1, 0, null], [2, 500, 'distance']]);
});

test('live: deleting a middle lap renumbers the rest; changing a trigger keeps the lap; the next mark still fires', () => {
  const r = rig({ settings: { ride: { autoLapKm: 5 } } });
  r.run(100, FAST);
  r.rec.lap();
  r.run(300, FAST);
  r.rec.lap();
  r.run(300, FAST);     // 7 km: the 5 km lap at 500
  assert.deepEqual(r.rec.laps.map((l) => [l.index, l.startIdx]), [[1, 0], [2, 100], [3, 400], [4, 500]]);
  assert.ok(r.rec.mergeLap(3));
  assert.deepEqual(r.rec.laps.map((l) => [l.index, l.startIdx, l.endIdx]), [[1, 0, 100], [2, 100, 500], [3, 500, null]]);
  assert.equal(r.rec.lapStats()[1].movingSec, 400, 'lap 2 now runs to the 5 km lap');
  assert.equal(r.rec.setLapTrigger(2, 'distance'), true);
  assert.equal(r.rec.setLapTrigger(1, 'manual'), false, 'lap 1 is the start');
  assert.equal(r.rec.setLapTrigger(2, 'junk'), false);
  assert.equal(r.rec.laps[1].trigger, 'distance');
  r.run(310, FAST);    // 10 km at 1000
  assert.deepEqual(r.rec.laps.map((l) => l.startIdx), [0, 100, 500, 1000]);
  const { ride } = r.rec.finish();
  assert.deepEqual(ride.laps.map((l) => [l.index, l.trigger ?? null]), [[1, null], [2, 'distance'], [3, 'distance'], [4, 'distance']]);
});

// ---- the lap page, after the ride ----------------------------------------------------------------------------------

test('saved ride: deleting a lap joins it to the one before, numbers the rest down, works its summary out again', () => {
  const r = rig({ settings: { ride: { autoLapKm: 5 } } });
  r.run(60, FAST);
  r.rec.lap();
  r.run(560, FAST);
  const { ride, streams } = r.rec.finish();
  assert.deepEqual(ride.laps.map((l) => [l.index, l.startIdx, l.endIdx, l.trigger ?? null]),
    [[1, 0, 60, null], [2, 60, 500, 'manual'], [3, 500, 620, 'distance']]);
  const before = structuredClone(ride.laps);
  const laps = mergeSavedLap(ride, streams, 2);
  assert.deepEqual(ride.laps, before, 'the ride is not changed');
  assert.deepEqual(laps.map((l) => [l.index, l.startIdx, l.endIdx, l.trigger ?? null]), [[1, 0, 500, null], [2, 500, 620, 'distance']]);
  assert.equal(laps[0].summary.movingSec, 500);
  assert.ok(Math.abs(laps[0].summary.distanceM - 5000) < 1e-6);
  assert.equal(laps[0].summary.elapsedSec, ride.laps[0].summary.elapsedSec + ride.laps[1].summary.elapsedSec);
  assert.equal(mergeSavedLap(ride, streams, 1), null, 'lap 1');
  assert.equal(mergeSavedLap(ride, null, 2), null, 'no streams');
  assert.equal(mergeSavedLap(ride, streams, 9), null);
  const relabelled = setSavedLapTrigger(ride, 2, 'alert');
  assert.equal(relabelled[1].trigger, 'alert');
  assert.equal(relabelled[1].summary, ride.laps[1].summary, 'only the label changes');
  assert.equal(setSavedLapTrigger(ride, 1, 'alert'), null);
  assert.equal(setSavedLapTrigger(ride, 2, 'junk'), null);
  const row = lapPageRow(ride.laps[2]);
  assert.deepEqual(Object.keys(row), ['index', 'trigger', 'movingSec', 'distanceM', 'avgPower', 'avgCadence', 'avgHr', 'avgSpeed']);
  assert.equal(row.trigger, 'distance');
  assert.equal(lapPageRow({ index: 2, trigger: 'nonsense', movingSec: 5 }).trigger, null, 'an older ride: not recorded');
});

test('2.14.0 strings: every key in English, French and German', () => {
  const keys = Object.keys(EN).filter((k) => k.startsWith('lapPage.') || k.startsWith('tile.mode.') || k.startsWith('rel.r2140.'));
  assert.ok(keys.length >= 28, String(keys.length));   // 2.15.0 added the re-split ones
  for (const k of keys) {
    assert.equal(typeof FR[k], 'string', `fr ${k}`);
    assert.equal(typeof DE[k], 'string', `de ${k}`);
  }
});

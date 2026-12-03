// 2.10.0 rides: alerts that also start a lap (settings, alertLapConfig, the recorder closing laps on the alert's own
// boundaries), race a lap (lapTrack, racedLap, the chip's words) and the video speed by hand (the − / + steps, the
// words, the controller playing the rate set by hand and saying so). Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS } from '../js/core/settings.js';
import { alertLapConfig } from '../js/ride/alerts.js';
import { LAP_RACE_RULES, lapRaceChipModel, lapTrack, raceStatus, racedLap } from '../js/ride/ghost.js';
import { ScenicController, YT_STATE, handRateCopy, handRateStep, statusOf } from '../js/ride/scenic.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';
import { makeSettings, rig } from './recorder-rig.mjs';

const PEDAL = { cadence: 85 };

// ---- 1. alerts become laps ---------------------------------------------------------------------------------------

test('alert laps: off by default, kept as booleans, junk dropped', () => {
  assert.equal(DEFAULT_SETTINGS.alerts.timeLap, false);
  assert.equal(DEFAULT_SETTINGS.alerts.distanceLap, false);
  const s = makeSettings({ alerts: { timeLap: true, distanceLap: 'yes' } });
  assert.equal(s.alerts.timeLap, true);
  assert.equal(s.alerts.distanceLap, false);
});

test('alertLapConfig: only an alert that is on and makes laps', () => {
  assert.deepEqual(alertLapConfig(makeSettings({})), { timeSec: null, distanceM: null });
  assert.deepEqual(alertLapConfig(makeSettings({ alerts: { timeLap: true } })), { timeSec: null, distanceM: null },
    'the time alert itself is off');
  assert.deepEqual(alertLapConfig(makeSettings({ alerts: { timeOn: true, timeMin: 10, timeLap: true } })),
    { timeSec: 600, distanceM: null });
  assert.deepEqual(alertLapConfig(makeSettings({ alerts: { timeOn: true, distanceOn: true, distanceM: 5000,
    distanceLap: true } })), { timeSec: null, distanceM: 5000 });
  assert.deepEqual(alertLapConfig(null), { timeSec: null, distanceM: null });
});

test('recorder: a time alert that makes laps closes one on each boundary of moving time', () => {
  const r = rig({ settings: { alerts: { timeOn: true, timeMin: 2, timeLap: true } } });
  r.run(361, PEDAL);
  assert.deepEqual(r.rec.laps.map((l) => [l.index, l.startIdx, l.endIdx]),
    [[1, 0, 120], [2, 120, 240], [3, 240, 360], [4, 360, null]]);
  const laps = r.of('lap');
  assert.equal(laps.length, 3);
  assert.ok(laps.every((l) => l.auto === true && l.manual === false && !l.workout));
  assert.deepEqual(laps.map((l) => l.stats.movingSec), [120, 120, 120]);
  const { ride } = r.rec.finish();
  assert.deepEqual(ride.laps.map((l) => l.index), [1, 2, 3, 4], 'saved like any other lap');
});

test('recorder: the alert keeps its own boundaries after a tapped lap; no lap of a few seconds', () => {
  const r = rig({ settings: { alerts: { timeOn: true, timeMin: 2, timeLap: true } } });
  r.run(50, PEDAL);
  r.rec.lap();                                  // a tap at 0:50
  r.run(71, PEDAL);                             // the alert at 2:00 still closes a lap there
  assert.deepEqual(r.rec.laps.map((l) => [l.startIdx, l.endIdx]), [[0, 50], [50, 120], [120, null]]);
  r.run(117, PEDAL);                            // 3:58: a tap 2 s before the next alert …
  r.rec.lap();
  r.run(5, PEDAL);                              // … and the alert at 4:00 makes no 2-second lap
  assert.deepEqual(r.rec.laps.map((l) => l.startIdx), [0, 50, 120, 238]);
});

test('recorder: distance alert laps, both alerts together make one lap, off → no lap', () => {
  const both = rig({ settings: { alerts: { timeOn: true, timeMin: 4, timeLap: true, distanceOn: true, distanceM: 4800,
    distanceLap: true } } });
  both.run(241, { cadence: 85, speed: 72 });   // 20 m/s: 4.8 km at 240 s, the same sample as 4:00
  assert.deepEqual(both.rec.laps.map((l) => l.startIdx), [0, 240]);
  const dist = rig({ settings: { alerts: { distanceOn: true, distanceM: 1000, distanceLap: true } } });
  dist.run(101, { cadence: 85, speed: 72 });
  assert.deepEqual(dist.rec.laps.map((l) => l.startIdx), [0, 50, 100]);
  const plain = rig({ settings: { alerts: { timeOn: true, timeMin: 1 } } });
  plain.run(130, PEDAL);
  assert.equal(plain.rec.laps.length, 1, 'an alert alone starts no lap');
});

test('recorder: switching the lap on mid-ride applies from the next boundary', () => {
  const r = rig({ settings: { alerts: { timeOn: true, timeMin: 1 } } });
  r.run(90, PEDAL);
  r.patch({ alerts: { timeLap: true } });
  r.run(31, PEDAL);
  assert.deepEqual(r.rec.laps.map((l) => l.startIdx), [0, 120]);
});

// ---- 2. race a lap -----------------------------------------------------------------------------------------------

/** Streams of a ride at `mps` metres a second for each part [seconds, mps]; cadence 0 while stopped. */
function streams(parts) {
  const out = { t: [], distance: [], cadence: [], power: [], speed: [] };
  let d = 0;
  for (const [sec, mps] of parts) {
    for (let k = 0; k < sec; k += 1) {
      d += mps;
      out.t.push(out.t.length);
      out.distance.push(d);
      out.cadence.push(mps > 0 ? 85 : 0);
      out.power.push(mps > 0 ? 150 : 0);
      out.speed.push(mps * 3.6);
    }
  }
  return out;
}

test('lapTrack: the lap\'s distance from its own start over its moving seconds', () => {
  const s = streams([[60, 8], [10, 0], [60, 10]]);   // a lap 0–60, a stop, a lap 70–130
  const a = lapTrack(s, 0, 60);
  assert.equal(a.sec, 60);
  assert.equal(a.end, 480);
  const b = lapTrack(s, 60, null);
  assert.equal(b.sec, 60, 'the stopped seconds are not moving time');
  assert.equal(b.end, 600, 'counted from the lap start, not the ride start');
  assert.equal(b.dist[0], 0);
  assert.equal(lapTrack(null, 0), null);
});

test('racedLap: the last usable lap, or the fastest by average speed', () => {
  const laps = [
    { index: 1, movingSec: 300, distanceM: 2400 },   // 8 m/s
    { index: 2, movingSec: 200, distanceM: 2000 },   // 10 m/s: the fastest
    { index: 3, movingSec: 300, distanceM: 2700 },   // 9 m/s
    { index: 4, movingSec: 12, distanceM: 100 },     // a double tap: too short to race
    { index: 5, movingSec: 40, distanceM: 300 },     // the lap in progress
  ];
  assert.equal(racedLap(laps, 'last'), 3, 'the too-short lap 4 is skipped');
  assert.equal(racedLap(laps, 'fastest'), 2);
  assert.equal(racedLap(laps, 'off'), null);
  assert.equal(racedLap(laps.slice(-1), 'last'), null, 'no finished lap yet');
  assert.equal(LAP_RACE_RULES.minSec, 30);
});

test('lap race: ahead or behind at the same moving time, then where the raced lap ended', () => {
  const s = streams([[120, 8], [100, 9]]);
  const raced = lapTrack(s, 0, 120);
  let st = raceStatus(raced, lapTrack(s, 120, 180));   // 60 s into lap 2
  assert.equal(st.phase, 'racing');
  assert.ok(Math.abs(st.gapM - 60) < 1e-6, `9 − 8 m/s for 60 s, got ${st.gapM}`);
  let m = lapRaceChipModel(st, { lap: 1 });
  assert.equal(m.look, 'ahead');
  assert.deepEqual(m.main, { key: 'lapRace.ahead', params: { distance: '0.06 km', n: 1 } });
  assert.ok(m.aux.text.startsWith('+'));
  assert.deepEqual(lapRaceChipModel(st, { lap: 1, short: true }).main,
    { key: 'lapRace.short', params: { n: 1, gap: '+0.06 km' } }, 'the hero chip: short');
  st = raceStatus(raced, lapTrack(s, 120, null));       // 100 s: lap 2 is still short of lap 1's 120 s
  assert.equal(st.phase, 'racing');
  const longer = streams([[120, 8], [130, 7]]);
  st = raceStatus(lapTrack(longer, 0, 120), lapTrack(longer, 120, null));
  assert.equal(st.phase, 'stopped');
  m = lapRaceChipModel(st, { lap: 1, units: 'metric' });
  assert.equal(m.look, 'behind');
  assert.deepEqual(m.aux, { key: 'lapRace.ended', params: { n: 1 } });
  assert.equal(lapRaceChipModel(null, { lap: 1 }), null);
});

test('lap race setting: off by default, only the three choices', () => {
  assert.equal(DEFAULT_SETTINGS.ride.lapRace, 'off');
  assert.equal(makeSettings({ ride: { lapRace: 'fastest' } }).ride.lapRace, 'fastest');
  assert.equal(makeSettings({ ride: { lapRace: 'best' } }).ride.lapRace, 'off');
});

// ---- 3. video speed by hand --------------------------------------------------------------------------------------

const RATES = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

test('handRateStep: the player\'s next rate, half … double speed', () => {
  assert.equal(handRateStep(1, 1, RATES), 1.25);
  assert.equal(handRateStep(1, -1, RATES), 0.75);
  assert.equal(handRateStep(0.5, -1, RATES), null, 'never below half speed');
  assert.equal(handRateStep(2, 1, RATES), null);
  assert.equal(handRateStep(1.1, 1, RATES), 1.25, 'from the automatic rate playing now (snapped)');
  assert.equal(handRateStep(null, 1, null), 1.25, 'before the player says its rates');
});

test('handRateCopy: the change from normal speed', () => {
  assert.deepEqual(handRateCopy(1), { key: 'video.hand.normal', params: {} });
  assert.deepEqual(handRateCopy(1.5), { key: 'video.hand.pct', params: { pct: '+50' } });
  assert.deepEqual(handRateCopy(0.75), { key: 'video.hand.pct', params: { pct: '−25' } });
});

test('controller: a rate set by hand plays whatever the ride speed, says so; Auto follows the speed again', () => {
  const c = new ScenicController();
  const yt = (over = {}) => ({ ready: true, state: YT_STATE.playing, rate: 1, rates: RATES, error: null, ended: false,
    ...over });
  let out = c.step({ now: 0, state: 'riding', cadence: 90, speedKmh: 25, refKmh: 25, handRate: 1.5, player: yt() });
  assert.equal(out.rate, 1.5, '25 km/h on a 25 km/h video would be 1×');
  assert.deepEqual(out.status, { key: 'video.hand.playing', params: { rate: '1.5' } });
  out = c.step({ now: 3000, state: 'riding', cadence: 90, speedKmh: 12, refKmh: 25, handRate: 1.5,
    player: yt({ rate: 1.5 }) });
  assert.equal(out.rate, null, 'slower pedalling leaves it alone');
  c.governor.reset();   // the page resets it on Auto
  out = c.step({ now: 3250, state: 'riding', cadence: 90, speedKmh: 12.5, refKmh: 25, handRate: null,
    player: yt({ rate: 1.5 }) });
  assert.equal(out.rate, 0.5);
  out = c.step({ now: 3500, state: 'riding', cadence: 0, speedKmh: 0, refKmh: 25, handRate: 1.5, player: yt() });
  assert.equal(out.command, 'pause', 'it still waits for the pedals');
  assert.deepEqual(statusOf({ ready: true, state: 'riding', play: true, rate: 1, hand: true }),
    { key: 'video.hand.playing', params: { rate: '1' } });
});

test('2.10.0 rides strings exist in English, French and German', () => {
  const keys = Object.keys(EN).filter((k) => /^(set\.alerts\.lap\.|lapRace\.|explain\.lapRace\.|video\.hand\.)/.test(k));
  assert.ok(keys.length >= 30);
  for (const k of keys) {
    assert.equal(typeof FR[k], 'string', `fr ${k}`);
    assert.equal(typeof DE[k], 'string', `de ${k}`);
  }
});

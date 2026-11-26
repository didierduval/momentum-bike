// Unit tests for js/ride/recorder.js — the ride state machine (CONTRACT_CHANGES §3.2, §11; UX §7.1–7.12):
// auto-start back-fill and the ignored first notification, auto-pause rollback with a moving time that never goes
// back, pauseKind, auto-resume, manual nudge, lock-out, long pauses, disconnects, live PRs, goals, target zone.
// Injected clock + synthetic Readings (tests/recorder-rig.mjs). Run: node --test tests/recorder.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RECORDER_RULES } from '../js/ride/recorder.js';
import * as m from '../js/ride/metrics.js';
import { T0, TEB6, assertClean, rig } from './recorder-rig.mjs';

const PEDAL = { cadence: 85 };
const STOP = { cadence: 0 };
const nonDecreasing = (list) => list.every((v, k) => k === 0 || v >= list[k - 1]);

test('RECORDER_RULES carry the contract thresholds', () => {
  const R = RECORDER_RULES;
  assert.equal(R.tickMs, 1000);
  assert.deepEqual({ ...R.freshMs }, { power: 3000, cadence: 3000, speed: 3000, hr: 5000 });
  assert.equal(R.bufferMs, 120_000);
  assert.deepEqual([R.pedalRpm, R.pedalWatts, R.stopRpm, R.stopWatts, R.stopKmh], [10, 10, 5, 5, 1]);
  assert.deepEqual([R.autoStartSamples, R.autoResumeSamples, R.autoPauseSamples], [2, 2, 3]);
  assert.deepEqual([R.lockoutClearSec, R.nudgeSec, R.shortPauseSec], [10, 3, 10]);
  assert.deepEqual([...R.longPauseMin], [10, 60]);
  assert.deepEqual([R.zoneNeed, R.zoneMarginRatio], [2, 0.02]);
  assert.deepEqual([R.targetLeaveSamples, R.targetReturnSamples, R.targetMarginRatio], [10, 3, 0.03]);
  assert.deepEqual([...R.prWindows], [60, 300, 1200, 3600]);
  assert.deepEqual({ ...R.gates }, { powerMax: 2000, cadenceMax: 200, speedMax: 80, hrMin: 30, hrMax: 240 });
  assert.equal(R.maxDistancePerSec, 30);
  assert.equal(R.counterGapMs, R.freshMs.cadence + (R.autoPauseSamples - 1) * R.tickMs, 'no credited delta spans '
    + 'an auto-pause');
});

// ---- auto-start -------------------------------------------------------------------------------------------

test('auto-start: 2 pedalling seconds start the ride, both back-filled; a first: true reading never counts', () => {
  const r = rig();
  r.run(1, { cadence: 85, first: true });   // first notification after connecting: stale, ignored
  r.run(1, PEDAL);
  assert.equal(r.rec.state, 'idle', 'one pedalling second is not enough');
  r.run(1, PEDAL);
  assert.equal(r.rec.state, 'riding');
  assert.equal(r.rec.startedAt, T0 + 1000, 't0 = start of the first pedalling second');
  assert.deepEqual(r.rec.streams.t, [0, 1]);
  assert.deepEqual(r.rec.streams.cadence, [85, 85]);
  assert.deepEqual(r.types(), ['state', 'autostart']);
  assert.deepEqual(r.of('state')[0], { state: 'riding', reason: 'auto', prev: 'idle' });
  assert.deepEqual(r.of('autostart'), [{ startedAt: T0 + 1000 }]);
  assert.deepEqual(r.of('sample').map((p) => p.index), [0, 1]);
  assert.equal(r.of('sample')[1].stats.movingSec, 2);
  assert.equal(r.rec.laps.length, 1);
  assert.deepEqual({ ...r.rec.laps[0] }, { index: 1, startIdx: 0, endIdx: null, startT: 0 });
});

test('auto-start needs a connected bike, the setting on and no suppression', () => {
  const unplugged = rig({ connect: false });
  unplugged.run(5, PEDAL);
  assert.equal(unplugged.rec.state, 'idle');

  const off = rig({ settings: { ride: { autoStart: false } } });
  off.run(5, PEDAL);
  assert.equal(off.rec.state, 'idle');
  assert.equal(off.rec.start(), true, 'Start ride still works');
  assert.equal(off.rec.start(), false, 'not twice');

  const quiet = rig();
  quiet.rec.suppressAutoStart('summary', true);
  quiet.rec.suppressAutoStart('onboarding', true);
  assert.equal(quiet.rec.autoStartBlocked, true);
  quiet.run(5, PEDAL);
  quiet.rec.suppressAutoStart('summary', false);
  quiet.run(5, PEDAL);
  assert.equal(quiet.rec.state, 'idle', 'onboarding still suppresses');
  quiet.rec.suppressAutoStart('onboarding', false);
  assert.equal(quiet.rec.autoStartBlocked, false);
  quiet.run(2, PEDAL);
  assert.equal(quiet.rec.state, 'riding');
});

test('idle: live values show the estimate at the knob level; nothing is recorded; start() keeps the level', () => {
  const r = rig({ settings: { ride: { autoStart: false } } });
  assert.equal(r.rec.level, 8, 'settings.bike.level');
  assert.equal(r.rec.setLevel(12), 12);
  r.run(3, { cadence: 80, heartRate: 92 });
  const st = r.rec.stats();
  assert.equal(st.state, 'idle');
  assert.equal(st.cadence, 80);
  assert.equal(st.heartRate, 92);
  assert.equal(st.power, m.estimatePower(80, 12));
  assert.ok(Math.abs(st.power3s - m.estimatePower(80, 12)) < 1e-9, '3-s mean of the idle ticks');
  assert.equal(st.pedalling, true);
  assert.equal(st.movingSec, 0);
  assert.equal(st.lap, null);
  assert.equal(r.rec.streams.t.length, 0);
  assertClean(assert, st, 'idle stats');
  r.rec.start();
  r.run(2, { cadence: 80 });
  assert.deepEqual(r.rec.streams.resistance, [12, 12]);
});

// ---- auto-pause, pauseKind, auto-resume -------------------------------------------------------------------

test('auto-pause: 3 stopped seconds pause the ride and are not recorded; movingSec never goes back', () => {
  const r = rig();
  r.run(20, PEDAL);
  assert.equal(r.rec.streams.t.length, 20);
  const shown = [];
  const watch = { onStep: () => shown.push(r.rec.stats().movingSec) };
  // 3 rpm: stopped (< 5 rpm) yet "moving" for D6 (≥ 1 rpm) — the held seconds must not reach the clock
  r.run(2, { cadence: 3 }, watch);
  assert.equal(r.rec.state, 'riding');
  assert.equal(r.rec.streams.t.length, 20, 'stopped seconds are held back');
  assert.equal(r.rec.stats().movingSec, 20);
  r.run(1, { cadence: 3 }, watch);
  assert.equal(r.rec.state, 'paused');
  assert.equal(r.rec.pauseReason, 'auto');
  assert.equal(r.rec.pausedAt, T0 + 20_000, 'pausedAt = the first stopped second');
  assert.equal(r.rec.streams.t.length, 20, 'the 3 stopped seconds are paused time');
  r.run(5, null, watch);
  assert.ok(nonDecreasing(shown), 'movingSec never decreases between two stats() calls');
  const st = r.rec.stats();
  assert.deepEqual([st.movingSec, st.elapsedSec, st.pausedSec], [20, 28, 8]);
  assert.deepEqual(r.of('autopause'), [{ pausedAt: T0 + 20_000 }]);
  assert.deepEqual(r.of('state').at(-1), { state: 'paused', reason: 'auto', prev: 'riding' });
});

test('a stop shorter than 3 s is recorded: the held seconds are appended, the clock jumps forward only', () => {
  const r = rig();
  r.run(10, PEDAL);
  const shown = [];
  const watch = { onStep: () => shown.push(r.rec.stats().movingSec) };
  r.run(2, { cadence: 3 }, watch);
  r.run(1, PEDAL, watch);
  assert.equal(r.rec.state, 'riding');
  assert.deepEqual(r.rec.streams.t.slice(-3), [10, 11, 12]);
  assert.deepEqual(r.rec.streams.cadence.slice(-3), [3, 3, 85]);
  assert.ok(nonDecreasing(shown));
  assert.equal(shown.at(-1), 13);
  assert.deepEqual(r.of('autopause'), []);
});

test('auto-pause off: stopped seconds are recorded as riding', () => {
  const r = rig({ settings: { ride: { autoPause: false } } });
  r.run(10, PEDAL);
  r.run(10, STOP);
  assert.equal(r.rec.state, 'riding');
  assert.equal(r.rec.streams.t.length, 20);
  assert.equal(r.rec.stats().movingSec, 10);
});

test('pauseKind: short below 10 s of auto-pause, then sheet; manual and disconnect pauses are sheet at once', () => {
  const r = rig();
  r.run(10, PEDAL);
  r.run(3, STOP);   // paused at 13 s, pausedAt = 10 s
  let st = r.rec.stats();
  assert.deepEqual([st.pauseKind, st.pauseSec], ['short', 3]);
  r.run(6.75);
  assert.equal(r.rec.stats().pauseKind, 'short');
  r.run(0.25);
  st = r.rec.stats();
  assert.deepEqual([st.pauseKind, st.pauseSec], ['sheet', 10]);

  const manual = rig();
  manual.run(10, PEDAL);
  manual.rec.pause();
  assert.equal(manual.rec.stats().pauseKind, 'sheet');

  const lost = rig();
  lost.run(10, PEDAL);
  lost.rec.setBikeConnected(false);
  assert.deepEqual([lost.rec.state, lost.rec.pauseReason, lost.rec.stats().pauseKind],
    ['paused', 'disconnect', 'sheet']);
  assert.equal(rig().rec.stats().pauseKind, null);
});

test('auto-resume: 2 pedalling seconds resume an auto pause, both back-filled', () => {
  const r = rig();
  r.run(10, PEDAL);
  r.run(8, STOP);
  r.clear();
  r.run(1, PEDAL);
  assert.equal(r.rec.state, 'paused');
  r.run(1, PEDAL);
  assert.equal(r.rec.state, 'riding');
  assert.equal(r.rec.streams.t.length, 12);
  assert.deepEqual(r.rec.streams.t.slice(-2), [18, 19]);
  assert.deepEqual(r.types(), ['state', 'autoresume']);
  assert.deepEqual(r.of('state')[0], { state: 'riding', reason: 'auto', prev: 'paused' });
  assert.deepEqual(r.of('sample').map((p) => p.index), [10, 11]);
  const st = r.rec.stats();
  assert.deepEqual([st.elapsedSec, st.pausedSec, st.movingSec, st.pauseKind], [20, 8, 12, null]);
  assert.equal(r.rec.pausedAt, null);
});

test('events are delivered after the state change is complete', () => {
  const r = rig();
  const seen = [];
  r.rec.on('autopause', () => seen.push([r.rec.state, r.rec.stats().pauseKind, r.rec.streams.t.length]));
  r.run(10, PEDAL);
  r.run(3, STOP);
  assert.deepEqual(seen, [['paused', 'short', 10]]);
});

// ---- manual pause, disconnects, lock-out, long pauses -------------------------------------------------------

test('manual pause: pedalling never resumes it; one nudge after 3 s of pedalling per pause', () => {
  const r = rig();
  r.run(10, PEDAL);
  assert.equal(r.rec.pause(), true);
  assert.equal(r.rec.pause(), false, 'already paused');
  r.run(10, PEDAL);
  assert.deepEqual([r.rec.state, r.rec.pauseReason], ['paused', 'manual']);
  assert.deepEqual(r.of('nudge'), [{ kind: 'pedalling-while-paused' }]);
  assert.equal(r.events.find((e) => e.type === 'nudge').at, T0 + 13_000, 'on the 3rd pedalling second');
  assert.equal(r.rec.streams.t.length, 10);
  assert.equal(r.rec.resume(), true);
  assert.equal(r.rec.resume(), false);
  r.run(5, PEDAL);
  assert.equal(r.rec.streams.t.length, 15, 'a manual resume has no back-fill');
  r.rec.pause();
  r.run(4, PEDAL);
  assert.equal(r.of('nudge').length, 2, 'once per pause');
});

test('a bike drop pauses (disconnect); after reconnecting 2 pedalling seconds resume, the first reading ignored', () => {
  const r = rig();
  r.run(10, PEDAL);
  r.rec.setBikeConnected(false);
  assert.deepEqual([r.rec.state, r.rec.pauseReason, r.rec.pausedAt], ['paused', 'disconnect', T0 + 10_000]);
  r.run(20);
  r.rec.setBikeConnected(true);
  r.run(1, { cadence: 85, first: true });
  r.run(1, PEDAL);
  assert.equal(r.rec.state, 'paused');
  r.run(1, PEDAL);
  assert.equal(r.rec.state, 'riding');
  assert.deepEqual(r.rec.streams.t.slice(-2), [31, 32]);

  const manual = rig();
  manual.run(10, PEDAL);
  manual.rec.pause();
  manual.rec.setBikeConnected(false);
  assert.equal(manual.rec.pauseReason, 'manual', 'a manual pause stays manual');
});

test('lock-out: finish() arms it; pedalling is not recorded until 10 stopped seconds clear it', () => {
  const r = rig();
  r.run(10, PEDAL);
  r.rec.pause();
  assert.ok(r.rec.finish());
  assert.equal(r.rec.state, 'finished');
  assert.equal(r.rec.autoStartBlocked, true);
  assert.deepEqual(r.of('lockout'), [{ active: true }]);
  r.run(30, PEDAL);   // cooling down: nothing is recorded
  assert.equal(r.rec.state, 'finished');
  assert.deepEqual([r.rec.stats().pedalling, r.rec.stats().lockout], [true, true]);
  r.run(9, { cadence: 2 });
  assert.equal(r.rec.autoStartBlocked, true);
  r.run(1, { cadence: 2 });
  assert.equal(r.rec.autoStartBlocked, false);
  assert.deepEqual(r.of('lockout'), [{ active: true }, { active: false }]);
  r.run(2, PEDAL);
  assert.equal(r.rec.state, 'riding', 'auto-start works again (from finished too)');
  assert.equal(r.rec.streams.t.length, 2);
});

test('lock-out: discard() arms it; 10 s without bike data or start() clear it', () => {
  const r = rig();
  r.run(5, PEDAL);
  assert.ok(r.rec.discard());
  assert.deepEqual([r.rec.state, r.rec.autoStartBlocked], ['idle', true]);
  r.run(11);   // the last reading stays fresh for 2 more seconds, then 9 seconds without data
  assert.equal(r.rec.autoStartBlocked, true);
  r.run(1);
  assert.equal(r.rec.autoStartBlocked, false);

  const q = rig();
  q.run(5, PEDAL);
  q.rec.pause();
  q.rec.finish();
  assert.equal(q.rec.start(), true);
  assert.deepEqual([q.rec.state, q.rec.autoStartBlocked], ['riding', false]);
  assert.deepEqual(q.of('lockout'), [{ active: true }, { active: false }]);
});

test("long-pause events at 10 and 60 minutes paused, once each (also after a frozen page's catch-up)", () => {
  const r = rig();
  r.run(10, PEDAL);
  r.rec.pause();
  r.run(599, null, { tickEvery: 1000 });
  assert.deepEqual(r.of('long-pause'), []);
  r.run(1, null, { tickEvery: 1000 });
  assert.deepEqual(r.of('long-pause'), [{ minutes: 10 }]);
  r.run(3000, null, { tickEvery: 1000 });
  assert.deepEqual(r.of('long-pause'), [{ minutes: 10 }, { minutes: 60 }]);
  r.run(600, null, { tickEvery: 1000 });
  assert.equal(r.of('long-pause').length, 2);
  assert.equal(r.rec.stats().pauseSec, 4200);

  const frozen = rig();
  frozen.run(10, PEDAL);
  frozen.rec.pause();
  frozen.clock.now += 70 * 60_000;
  frozen.rec.tick();
  assert.deepEqual(frozen.of('long-pause'), [{ minutes: 10 }, { minutes: 60 }]);
  assert.equal(frozen.rec.stats().elapsedSec, 10 + 70 * 60);
});

// ---- heart rate, staleness, validity ---------------------------------------------------------------------

test('heart rate: strap preferred over grips; hrSource, hrStale, hrSeenThisRide; ride.sources.hr = mixed', () => {
  const r = rig();
  r.run(5, PEDAL);
  let st = r.rec.stats();
  assert.deepEqual([st.heartRate, st.hrSource, st.hrStale, st.hrSeenThisRide], [null, 'grips', true, false]);
  r.run(3, { cadence: 85, heartRate: 120 });
  st = r.rec.stats();
  assert.deepEqual([st.heartRate, st.hrSource, st.hrStale, st.hrSeenThisRide], [120, 'grips', false, true]);
  r.rec.setHrmConnected(true);
  r.run(3, { cadence: 85, heartRate: 120, hrm: 140 });
  st = r.rec.stats();
  assert.deepEqual([st.heartRate, st.hrSource], [140, 'strap']);
  assert.deepEqual(r.rec.streams.hr.slice(-3), [140, 140, 140]);
  r.run(6, { cadence: 85, heartRate: 118 });   // the strap goes quiet: grips take over after its 5 s
  assert.deepEqual(r.rec.streams.hr.slice(-3), [140, 118, 118]);
  st = r.rec.stats();
  assert.deepEqual([st.heartRate, st.hrSource], [118, 'grips']);
  r.rec.pause();
  assert.equal(r.rec.finish().ride.sources.hr, 'mixed');

  const none = rig({ caps: { ...TEB6, heartRate: false } });
  none.run(5, PEDAL);
  assert.deepEqual([none.rec.stats().hrSource, none.rec.stats().hrStale], [null, false]);
});

test('stale data: power, cadence and speed read 0 after 3 s, heart rate null after 5 s', () => {
  const r = rig();
  r.run(5, { cadence: 85, speed: 21.9, heartRate: 130 });   // last reading at 4.5 s
  let st = r.rec.stats();
  assert.deepEqual([st.cadence, st.speed, st.heartRate, st.dataAgeSec], [85, 21.9, 130, 0.5]);
  assert.ok(st.power > 0);
  r.clock.now = T0 + 7500;
  st = r.rec.stats();
  assert.equal(st.cadence, 85, '3.0 s old is still fresh');
  r.clock.now = T0 + 7501;
  st = r.rec.stats();
  assert.deepEqual([st.cadence, st.speed, st.power, st.heartRate], [0, 0, 0, 130]);
  assert.deepEqual({ ...r.rec.live }, { power: 0, cadence: 0, speed: 0, heartRate: 130, resistance: 8 });
  r.clock.now = T0 + 9501;
  st = r.rec.stats();
  assert.deepEqual([st.heartRate, st.hrStale, st.dataAgeSec], [null, true, 5.001]);
});

test('validity gates: implausible values are dropped and the last valid one stays in use while fresh', () => {
  const r = rig({ settings: { bike: { powerSource: 'bike' } } });
  r.run(5, { cadence: 85, power: 150, speed: 22, heartRate: 120 });
  r.run(1, { cadence: 250, power: 2500, speed: 99, heartRate: 0 });
  const s = r.rec.streams;
  const last = (key) => s[key].at(-1);
  assert.deepEqual([last('cadence'), last('power'), last('speed'), last('hr')], [85, 150, 22, 120]);
  r.run(1, { cadence: 86, power: -20, speed: 22, heartRate: 250 });
  assert.deepEqual([last('cadence'), last('power'), last('hr')], [86, 0, 120], 'negative power → 0; HR 250 dropped');
  r.run(3, { cadence: 86, power: 150, speed: 22 });
  assert.equal(last('hr'), null, 'the last valid HR is now more than 5 s old');
});

// ---- live PRs, goals, target zone ---------------------------------------------------------------------------

test('live PR: a rolling best beating the previous best fires once per window', () => {
  const r = rig({ settings: { bike: { powerSource: 'bike' } } });
  r.rec.setRecords({ 60: 150, 300: 150, 1200: null, 3600: 400 });
  r.run(400, { cadence: 85, power: 200 });
  const prs = r.of('pr');
  assert.deepEqual(prs, [{ window: 60, watts: 200, prev: 150 }, { window: 300, watts: 200, prev: 150 }]);
  assert.deepEqual(r.events.filter((e) => e.type === 'pr').map((e) => e.at), [T0 + 60_000, T0 + 300_000]);
  const st = r.rec.stats();
  assert.deepEqual([st.best[60], st.best[300], st.best[1200], st.best[3600]], [200, 200, null, null]);
  assert.equal(st.best.power[5], 200, 'Summary.best is kept');
});

test('live PRs: off without records, ties at whole watts do not count, demo rides never fire', () => {
  const none = rig({ settings: { bike: { powerSource: 'bike' } } });
  none.run(70, { cadence: 85, power: 200 });
  assert.deepEqual(none.of('pr'), []);

  const tie = rig({ settings: { bike: { powerSource: 'bike' } } });
  tie.rec.setRecords({ 60: 199.6, 300: null, 1200: null, 3600: null });
  tie.run(70, { cadence: 85, power: 200 });
  assert.deepEqual(tie.of('pr'), []);

  const demo = rig({ settings: { bike: { powerSource: 'bike' } }, info: { name: 'Demo bike', protocol: 'sim' } });
  demo.rec.setRecords({ 60: 100, 300: 100, 1200: 100, 3600: 100 });
  demo.run(70, { cadence: 85, power: 200 });
  assert.deepEqual(demo.of('pr'), []);
});

const ZONE_SETTINGS = (zone) => ({
  profile: { ftp: 200 }, bike: { powerSource: 'bike' }, goals: { ride: { type: 'zone', value: 1800, zone } },
});

test('target state: leaves "in" after 10 samples beyond the band ± 3 % FTP, returns after 3 inside', () => {
  const r = rig({ settings: ZONE_SETTINGS(3) });   // band 150–180 W, widened 144–186 W
  r.run(10, { cadence: 85, power: 160 });
  assert.equal(r.rec.targetState, 'in');
  // 3-s power: 173.3 (inside), 186.7 (beyond), 200 … → the 10th sample beyond is the 11th at 200 W
  r.run(10, { cadence: 85, power: 200 });
  assert.equal(r.rec.targetState, 'in');
  r.run(1, { cadence: 85, power: 200 });
  assert.equal(r.rec.targetState, 'above');
  r.run(3, { cadence: 85, power: 160 });   // 186.7 (beyond), 173.3, 160 → only 2 inside
  assert.equal(r.rec.targetState, 'above');
  r.run(1, { cadence: 85, power: 160 });
  assert.equal(r.rec.targetState, 'in');
  assert.deepEqual(r.of('target'), [
    { state: 'in', prev: null }, { state: 'above', prev: 'in' }, { state: 'in', prev: 'above' },
  ]);
  const st = r.rec.stats();
  assert.equal(st.onTargetSec, 10 + 1 + 2 + 1);
  assert.deepEqual({ ...st.target, recipe: null }, { zone: 3, lowW: 150, highW: 180, midW: 165, recipe: null });
});

test('zone 1 target (low = 0 W) is only ever "in" or "above"', () => {
  const r = rig({ settings: ZONE_SETTINGS(1) });
  r.run(30, { cadence: 85, power: 0 });
  assert.equal(r.rec.targetState, 'in');
  r.run(15, { cadence: 85, power: 150 });
  assert.equal(r.rec.targetState, 'above');
  r.run(30, { cadence: 85, power: 0 });
  assert.equal(r.rec.targetState, 'in');
  assert.ok(!r.of('target').some((p) => p.state === 'below'));
});

test('setGoal: a new zone resets the target state and counts on-target time from the change', () => {
  const r = rig({ settings: ZONE_SETTINGS(2) });   // Z2 = 110–150 W
  r.run(20, { cadence: 85, power: 130 });
  let st = r.rec.stats();
  assert.deepEqual([st.targetState, st.onTargetSec, st.target.lowW, st.target.highW], ['in', 20, 110, 150]);
  assert.equal(st.target.recipe, null, 'no knob recipe when the bike measures power');
  assert.equal(r.rec.setGoal({ type: 'zone', value: 1800, zone: 3 }), false, 'refused while riding');
  r.rec.pause();
  assert.equal(r.rec.setGoal({ type: 'zone', value: 2400, zone: 2 }), true);
  assert.equal(r.rec.stats().onTargetSec, 20, 'same zone, longer: on-target time kept');
  assert.equal(r.rec.setGoal({ type: 'zone', value: 1800, zone: 3 }), true);
  st = r.rec.stats();
  assert.deepEqual([st.targetState, st.onTargetSec, st.goal.current, st.goal.target], [null, 0, 20, 1800]);
  r.run(5);   // stopped while paused: the 3-s power falls to 0
  r.rec.resume();
  r.run(10, { cadence: 85, power: 160 });   // Z3 = 150–180 W
  st = r.rec.stats();
  // 3-s power after the pause: 53.3 and 106.7 W are below the band, then 160 W
  assert.equal(st.onTargetSec, 8);
  assert.deepEqual(r.of('target').map((p) => p.state), ['in', 'below', 'in']);
  r.rec.pause();
  r.rec.setGoal({ type: 'time', value: 1800, zone: null });
  st = r.rec.stats();
  assert.deepEqual([st.targetState, st.onTargetSec, st.target], [null, null, null]);
  assert.equal(r.rec.goal.type, 'time');
});

test('goal: idle setGoal() is the next ride goal (else settings.goals.ride); progress counts moving time', () => {
  const r = rig({ settings: { goals: { ride: { type: 'time', value: 600, zone: null } } } });
  assert.deepEqual(r.rec.goal, { type: 'time', value: 600, zone: null });
  assert.equal(r.rec.setGoal({ type: 'kcal', value: 300, zone: null }), true);
  r.run(30, PEDAL);
  assert.deepEqual(r.rec.goal, { type: 'kcal', value: 300, zone: null });
  const st = r.rec.stats();
  assert.equal(st.goal.unit, 'kcal');
  assert.ok(Math.abs(st.goal.current - st.kcal) < 1e-9);
  r.rec.pause();
  r.rec.finish();
  r.rec.reset();
  assert.deepEqual(r.rec.goal, { type: 'time', value: 600, zone: null }, 'back to the settings goal');
});

test('zone tracker: the live power zone changes after 2 samples or at once beyond the 2 % margin', () => {
  const r = rig({ settings: { profile: { ftp: 200 }, bike: { powerSource: 'bike' } } });
  r.run(10, { cadence: 85, power: 160 });   // Z3 (150–180)
  assert.equal(r.rec.stats().powerZone, 3);
  r.run(1, { cadence: 85, power: 185 });   // 3-s power 168.3: still Z3
  r.run(1, { cadence: 85, power: 185 });   // 176.7
  r.run(1, { cadence: 85, power: 185 });   // 185: Z4 by 5 W > 4 W margin → at once
  assert.equal(r.rec.stats().powerZone, 4);
  r.run(1, { cadence: 85, power: 178 });   // 182.7: Z4
  r.run(1, { cadence: 85, power: 178 });   // 180.3: Z4
  r.run(1, { cadence: 85, power: 178 });   // 178: Z3, 2 W below the edge → first sample in Z3
  assert.equal(r.rec.stats().powerZone, 4);
  r.run(1, { cadence: 85, power: 178 });
  assert.equal(r.rec.stats().powerZone, 3, 'second sample in Z3');
});

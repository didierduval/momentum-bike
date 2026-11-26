// Unit tests for the pure helpers of the live ride (js/ui/views/ride-live.js) and its sheets (js/ui/live-sheets.js):
// zone-bar marker, header sub-line and ring for every goal type (UX §5.2.1–5.2.2), chip and dot states, target
// chips and the on-target chip (§5.2.8), paused-sheet variants and rows (§5.2.8, §7.5), so-far grid and goal bar,
// metric formatting and the "est." rule (§6), explanation parameters (§9.6), laps, swipe hint, keyboard paging and
// the level stepper's tap / hold rules (§7.6). Run: node --test tests/live-logic.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  LIVE_RULES, autoLapEvery, bikeDot, cadenceChip, frozenConfig, headerSub, hrDot, hrMissingKey, lapDeltas, lapRows,
  lapStarts, levelChip, longestGapSec, neutralPos, onTargetChip, pageStep, ringState, swipeHintDue, zoneBarPos, zoneRows,
} from '../js/ui/views/ride-live.js';
import {
  PAUSE_RULES, act, bindStepper, explainParams, explainValue, goalBarParts, isEstimated, lockOn, metricDisplay,
  noDataSeconds, pausedExtras, pausedVariant, primaryForMetric, retryIn, setLock, sofarCells, watchLink,
} from '../js/ui/live-sheets.js';
import { goalProgress, hrZones, powerRecipe, powerZones } from '../js/ride/metrics.js';
import { explain } from '../js/ui/strings.js';

const EST = Object.freeze({ power: 'estimate', speed: 'bike', kcal: 'power', hr: 'grips', level: 'manual' });
const near = (a, b, eps = 1e-3) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`);

// ---- ride header -----------------------------------------------------------------------------------------------

test('zone-bar marker: (zone index + position in the zone) ÷ zones; Z7 ends at 2 × FTP; HR top at max HR', () => {
  const z = powerZones(200);
  near(zoneBarPos(172, z, 400), 2.7333 / 7);          // UX example: 172 W at FTP 200 → --pos .39
  assert.equal(zoneBarPos(0, z, 400), 0);
  near(zoneBarPos(350, z, 400), 6.5 / 7);
  assert.equal(zoneBarPos(500, z, 400), 1);
  assert.equal(zoneBarPos(null, z, 400), 0);
  assert.equal(zoneBarPos(120, null), 0);
  near(zoneBarPos(142, hrZones(182), 182), (2 + (142 - 127.4) / 18.2) / 5);
  near(neutralPos(84), 0.55);                          // cadence hero: 40–120 rpm track
  assert.equal(neutralPos(20), 0);
  assert.equal(neutralPos(130), 1);
  assert.equal(neutralPos(null), 0);
});

test('header sub-line for every goal type: riding, paused, reached, free, demo (UX §5.2.1 table)', () => {
  const time = { type: 'time', value: 1800, zone: null };
  const zone = { type: 'zone', value: 1800, zone: 3 };
  const dist = { type: 'distance', value: 10000, zone: null };
  const kcal = { type: 'kcal', value: 300, zone: null };
  const p = (goal, stats) => goalProgress(goal, stats);
  assert.equal(headerSub({ goal: time, progress: p(time, { movingSec: 1421 }) }), '6:19 left · 30 min');
  assert.equal(headerSub({ goal: time, progress: p(time, { movingSec: 1421 }), paused: true }), 'Paused · 6:19 left');
  assert.equal(headerSub({ goal: time, progress: p(time, { movingSec: 1934 }) }), '+2:14 · 30 min done');
  assert.equal(headerSub({ goal: zone, progress: p(zone, { movingSec: 1421 }) }), '6:19 left · Tempo');
  assert.equal(headerSub({ goal: zone, progress: p(zone, { movingSec: 1934 }) }), '+2:14 · 30 min done');
  assert.equal(headerSub({ goal: dist, progress: p(dist, { distanceM: 7600 }) }), '2.4 km to go · 10 km');
  assert.equal(headerSub({ goal: dist, progress: p(dist, { distanceM: 7600 }), paused: true }), 'Paused · 2.4 km to go');
  assert.equal(headerSub({ goal: dist, progress: p(dist, { distanceM: 10400 }) }), '+0.4 km · 10 km done');
  assert.equal(headerSub({ goal: kcal, progress: p(kcal, { kcal: 238 }) }), '62 kcal to go · 300 kcal');
  assert.equal(headerSub({ goal: kcal, progress: p(kcal, { kcal: 312 }) }), '+12 kcal · 300 kcal done');
  const week = { minutes: 89, goal: 150 };
  assert.equal(headerSub({ goal: null, progress: null, week }), 'Free ride · 89 of 150 min this week');
  assert.equal(headerSub({ goal: null, progress: null, week, paused: true }), 'Paused');
  assert.equal(headerSub({ goal: null, progress: null, week: null }), 'Free ride · -- of -- min this week');
  assert.equal(headerSub({ goal: time, progress: p(time, { movingSec: 1421 }), demo: true }), 'Demo · 6:19 left · 30 min');
  const mi = { type: 'distance', value: 16093.44, zone: null };
  assert.equal(headerSub({ goal: mi, progress: p(mi, { distanceM: 12000 }), units: 'imperial' }), '2.5 mi to go · 10 mi');
});

test('landscape sub-line: "79% · 6:19 left", "59% · week", "Paused"; ring rounds and never shows 100 before done', () => {
  const time = { type: 'time', value: 1800, zone: null };
  const progress = goalProgress(time, { movingSec: 1421 });
  assert.equal(headerSub({ goal: time, progress, landscape: true }), '79% · 6:19 left');
  assert.equal(headerSub({ goal: null, progress: null, week: { minutes: 89, goal: 150 }, landscape: true }), '59% · week');
  assert.equal(headerSub({ goal: time, progress, landscape: true, paused: true }), 'Paused');
  // goal reached: the ring keeps the clock in landscape, so the sub-line says done (review ux-15, UX §5.2.8)
  assert.equal(headerSub({ goal: time, progress: goalProgress(time, { movingSec: 1934 }), landscape: true }), '+2:14 · done');
  assert.deepEqual(ringState({ progress }), { p: progress.pct / 100, done: false, pct: 79 });
  assert.equal(ringState({ progress: goalProgress(time, { movingSec: 1795 }) }).pct, 99);
  assert.deepEqual(ringState({ progress: goalProgress(time, { movingSec: 1934 }) }), { p: 1, done: true, pct: 107 });
  assert.deepEqual(ringState({ week: { minutes: 162, goal: 150, met: true } }), { p: 1, done: true, pct: 108 });
  assert.deepEqual(ringState({ week: { minutes: 65, goal: 150, met: false } }).pct, 43);
  assert.deepEqual(ringState({}), { p: 0, done: false, pct: null });
});

test('chip dots: bike ok / warn (reconnecting, silent > 3 s) / off; heart rate ok / warn (strap) / off', () => {
  assert.equal(bikeDot({ state: 'connected', silentSec: 1 }), 'ok');
  assert.equal(bikeDot({ state: 'connected', silentSec: null }), 'ok');
  assert.equal(bikeDot({ state: 'connected', silentSec: LIVE_RULES.staleSec + 1 }), 'warn');
  assert.equal(bikeDot({ state: 'reconnecting' }), 'warn');
  assert.equal(bikeDot({ state: 'connecting' }), 'warn');
  assert.equal(bikeDot({ state: 'disconnected' }), 'off');
  assert.equal(hrDot({ heartRate: 120 }), 'ok');
  assert.equal(hrDot({ heartRate: null, hrmState: 'reconnecting' }), 'warn');
  assert.equal(hrDot({ heartRate: null, hrmState: 'idle' }), 'off');
});

test('heart-rate tile reason: strap reconnecting, grips (no reading after 120 s → try a strap), none', () => {
  assert.equal(hrMissingKey({ hrSource: 'strap', hrmState: 'reconnecting' }), 'tile.hrStrap');
  assert.equal(hrMissingKey({ hrSource: 'grips', movingSec: 60 }), 'tile.hrGrips');
  assert.equal(hrMissingKey({ hrSource: 'grips', movingSec: 120, hrSeen: false }), 'tile.hrGripsNone');
  assert.equal(hrMissingKey({ hrSource: 'grips', movingSec: 300, hrSeen: true }), 'tile.hrGrips');
  assert.equal(hrMissingKey({ hrSource: null }), 'tile.hrNone');
  assert.equal(hrMissingKey({ hrSource: 'strap', hrmState: 'connected' }), 'tile.hrNone');
});

// ---- target-zone rides -------------------------------------------------------------------------------------------

test('cadence and level chips follow the recipe for the current level (UX §7.12 example: Z3 at FTP 200)', () => {
  const recipe = powerRecipe({ lowW: 150, highW: 180 }, { currentLevel: 8 });
  assert.deepEqual(cadenceChip(recipe.current, 84), { text: '81–89', state: 'met', low: 81, high: 89 });
  assert.equal(cadenceChip(recipe.current, 78).state, 'below');
  assert.equal(cadenceChip(recipe.current, 92).state, 'above');
  assert.equal(cadenceChip(recipe.current, 89.4).state, 'met');
  assert.equal(cadenceChip(recipe.current, null).state, 'below');
  assert.equal(cadenceChip({ lowRpm: 113, highRpm: 110, feasible: false }, 100), null);
  assert.equal(cadenceChip(null, 80), null);
  assert.deepEqual(levelChip(recipe, 8), { key: 'target.turn', n: 9, met: false, dir: 'up' });
  assert.deepEqual(levelChip(recipe, 9), { key: 'target.level', n: 9, met: true, dir: null });
  assert.equal(levelChip(recipe, 11).dir, 'down');
  assert.equal(levelChip(null, 8), null);
});

test('on-target chip: in (cumulative time), Ease off / Push from the shown band edges, first sample decides', () => {
  const target = { lowW: 150, highW: 180 };
  assert.deepEqual(onTargetChip('in', { onTargetSec: 892, power: 160, target }),
    { kind: 'in', icon: 'check', text: 'On target · 14:52' });
  assert.deepEqual(onTargetChip('above', { power: 192, target }), { kind: 'above', icon: 'arrow-down', text: 'Ease off · 13 W over' });
  assert.deepEqual(onTargetChip('below', { power: 141, target }), { kind: 'below', icon: 'arrow-up', text: 'Push · 9 W to go' });
  assert.equal(onTargetChip(null, { power: 160, target }).kind, 'in');
  assert.equal(onTargetChip(null, { power: 200, target }).kind, 'above');
  assert.equal(onTargetChip(null, { power: 50, target: { lowW: 0, highW: 110 } }).kind, 'in');   // Z1 never says Push
  assert.equal(onTargetChip('in', { target: null }), null);
});

// ---- pages -------------------------------------------------------------------------------------------------------

test('time-in-zones rows: every zone in order, largest-remainder percent, share fill, empty zones', () => {
  const rows = zoneRows([10, 20, 30, 0, 0, 0, 0], 'power');
  assert.equal(rows.length, 7);
  assert.deepEqual(rows.map((r) => r.pct), [17, 33, 50, 0, 0, 0, 0]);
  assert.deepEqual(rows.slice(0, 3).map((r) => [r.key, r.name, r.time]), [['p1', 'Z1 Recovery', '0:10'],
    ['p2', 'Z2 Endurance', '0:20'], ['p3', 'Z3 Tempo', '0:30']]);
  near(rows[2].p, 0.5);
  assert.equal(rows[3].empty, true);
  assert.equal(rows[0].desc, 'very easy');
  assert.equal(zoneRows([0, 0, 60, 0, 0], 'hr')[2].key, 'h3');
  assert.equal(zoneRows(null), null);
});

test('laps: table rows current first, deltas vs the previous lap, lap start in moving time, auto-lap note', () => {
  const laps = [
    { index: 1, movingSec: 600, distanceM: 3610, avgPower: 166, avgCadence: 82, avgHr: 133 },
    { index: 2, movingSec: 600, distanceM: 3680, avgPower: 172, avgCadence: 84, avgHr: 141 },
    { index: 3, movingSec: 221, distanceM: 1420, avgPower: 176, avgCadence: 85, avgHr: 144 },
  ];
  const rows = lapRows(laps);
  assert.deepEqual(rows[0], { n: 3, cells: ['3', '3:41', '1.42', '176', '85', '144'], current: true });
  assert.deepEqual(rows.map((r) => r.n), [3, 2, 1]);
  assert.deepEqual(lapRows([{ index: 1, movingSec: null }])[0].cells, ['1', '--', '--', '--', '--', '--']);
  const d = lapDeltas(laps[2], laps[1]);
  assert.deepEqual(d.power, { dir: 'up', text: '4 W' });
  assert.deepEqual(d.cadence, { dir: 'up', text: '1 rpm' });
  assert.deepEqual(d.hr, { dir: 'up', text: '3 bpm' });
  assert.deepEqual(d.distance, { dir: 'down', text: '2.26' });
  assert.equal(lapDeltas({ avgPower: 172.2 }, { avgPower: 172 }).power, null);   // rounds to no change
  assert.deepEqual(lapDeltas(laps[0], null), { power: null, cadence: null, hr: null, distance: null });
  assert.deepEqual(lapStarts(laps), [0, 600, 1200]);
  assert.equal(autoLapEvery({ autoLapMin: 10 }), '10 min');
  assert.equal(autoLapEvery({ autoLapKm: 5 }), '5 km');
  assert.equal(autoLapEvery({ autoLapKm: 8.04672 }, 'imperial'), '5 mi');
  assert.equal(autoLapEvery({}), null);
});

test('swipe hint: first two rides, after 20 s of riding, once, still on Main and not swiped yet', () => {
  const base = { count: 0, movingSec: 20, shown: false, swiped: false, page: 0, riding: true };
  assert.equal(swipeHintDue(base), true);
  assert.equal(swipeHintDue({ ...base, count: 2 }), false);
  assert.equal(swipeHintDue({ ...base, movingSec: 19 }), false);
  assert.equal(swipeHintDue({ ...base, shown: true }), false);
  assert.equal(swipeHintDue({ ...base, swiped: true }), false);
  assert.equal(swipeHintDue({ ...base, page: 1 }), false);
  assert.equal(swipeHintDue({ ...base, riding: false }), false);
});

test('keyboard paging and the screen-off data gap', () => {
  assert.equal(pageStep('ArrowRight', 0), 1);
  assert.equal(pageStep('ArrowLeft', 2), 1);
  assert.equal(pageStep('ArrowLeft', 0), null);
  assert.equal(pageStep('ArrowRight', 3), null);
  assert.equal(pageStep('x', 1), null);
  assert.equal(longestGapSec([1000, 2000, 14000], 0, 15000), 12);
  assert.equal(longestGapSec([], 5000, 20000), 15);
  assert.equal(longestGapSec([6000, 7000], 5000, 7500), 1);
});

test('frozen ride configuration comes from the snapshot, else from the settings', () => {
  const snap = { source: 'sim', calibrationPct: 120, levels: 16, rideSettings: { autoLapMin: 10, autoLapKm: 0 } };
  assert.deepEqual(frozenConfig(snap, {}), { source: 'sim', calibrationPct: 120, levels: 16, autoLapMin: 10, autoLapKm: 0 });
  assert.deepEqual(frozenConfig(null, { bike: { demo: true, powerCalibration: 90, levels: 24 }, ride: { autoLapKm: 5 } }),
    { source: 'sim', calibrationPct: 90, levels: 24, autoLapMin: 0, autoLapKm: 5 });
  assert.equal(frozenConfig({ source: 'bike' }, { bike: { demo: true } }).source, 'bike');
});

// ---- metric formatting and the "est." rule --------------------------------------------------------------------

test('"est." rule: power-derived with estimated power, speed-derived with virtual speed, kcal from estimated power', () => {
  assert.equal(isEstimated('power', EST), true);
  assert.equal(isEstimated('np', EST), true);
  assert.equal(isEstimated('best1200', EST), true);
  assert.equal(isEstimated('cadence', EST), false);
  assert.equal(isEstimated('heartRate', EST), false);
  assert.equal(isEstimated('distance', EST), false);
  assert.equal(isEstimated('distance', { ...EST, speed: 'virtual' }), true);
  assert.equal(isEstimated('kcal', EST), true);
  assert.equal(isEstimated('kcal', { ...EST, kcal: 'hr' }), false);
  assert.equal(isEstimated('power', { ...EST, power: 'bike' }), false);
  assert.equal(isEstimated('power', null), false);
});

test('metric display: D6 precision, units, "--" for missing values (never NaN)', () => {
  const st = {
    power3s: 172.4, power30s: 168.6, wkg: 2.2987, pctFtp: 86.2, cadence: 84.4, speed: 21.66, heartRate: 142, hrPctMax: 78,
    level: 8, levels: 16, movingSec: 1421, elapsedSec: 1532, pausedSec: 111, distanceM: 11250, avgSpeed: 28.5,
    maxSpeed: 33.33, avgPower: 168.3, maxPower: 312, np: 179.4, intensity: 0.897, tss: 31.8, vi: 1.066, kj: 239.1,
    kcal: 260.4, avgCadence: 82, maxCadence: 101, revolutions: 1942.6, avgHr: 139, maxHr: 161, avgLevel: 8.43,
    maxLevel: 10, onTargetSec: 892, best: { 60: 231.4, 300: null, 1200: null }, powerZone: 3, hrZone: 3,
  };
  const d = (key, units) => metricDisplay(key, st, { units });
  assert.deepEqual(d('power'), { value: '172', unit: 'W' });
  assert.deepEqual(d('power30s'), { value: '169', unit: 'W' });
  assert.deepEqual(d('wkg'), { value: '2.3', unit: '' });
  assert.deepEqual(d('pctFtp'), { value: '86', unit: '%' });
  assert.deepEqual(d('cadence'), { value: '84', unit: 'rpm' });
  assert.deepEqual(d('speed'), { value: '21.7', unit: 'km/h' });
  assert.deepEqual(d('speed', 'imperial'), { value: '13.5', unit: 'mph' });
  assert.deepEqual(d('heartRate'), { value: '142', unit: 'bpm' });
  assert.deepEqual(d('level'), { value: '8', unit: '/16' });
  assert.deepEqual(d('movingTime'), { value: '23:41', unit: '' });
  assert.deepEqual(d('elapsed'), { value: '25:32', unit: '' });
  assert.deepEqual(d('paused'), { value: '1:51', unit: '' });
  assert.deepEqual(d('distance'), { value: '11.25', unit: 'km' });
  assert.deepEqual(d('distance', 'imperial'), { value: '6.99', unit: 'mi' });
  assert.deepEqual(d('if'), { value: '0.90', unit: '' });
  assert.deepEqual(d('tss'), { value: '32', unit: '' });
  assert.deepEqual(d('vi'), { value: '1.07', unit: '' });
  assert.deepEqual(d('kj'), { value: '239', unit: 'kJ' });
  assert.deepEqual(d('kcal'), { value: '260', unit: 'kcal' });
  assert.deepEqual(d('revolutions'), { value: '1943', unit: '' });
  assert.deepEqual(d('maxHr'), { value: '161', unit: 'bpm' });
  assert.deepEqual(d('avgLevel'), { value: '8.4', unit: '' });
  assert.deepEqual(d('best60'), { value: '231', unit: 'W' });
  assert.deepEqual(d('best300'), { value: '--', unit: 'W' });
  assert.deepEqual(d('onTarget'), { value: '14:52', unit: '' });
  assert.deepEqual(d('powerZone'), { value: 'Z3 Tempo', unit: '' });
  assert.deepEqual(d('hrZone'), { value: 'Z3 Moderate', unit: '' });
  assert.deepEqual(d('unknown'), { value: '--', unit: '' });
  assert.deepEqual(metricDisplay('power', null), { value: '--', unit: 'W' });
  assert.deepEqual(metricDisplay('np', { np: NaN }), { value: '--', unit: 'W' });
});

// ---- paused sheet ------------------------------------------------------------------------------------------------

test('paused-sheet variant: bike state first (no device → BT off → failing → asleep → reconnecting), then reason', () => {
  const now = 1_000_000;
  const base = { bikeState: 'connected', canReconnect: true, lastErrorCode: null, pauseReason: 'auto', droppedAt: null,
    lastPedalAt: now - 5000, now, noDataSec: 1 };
  assert.equal(pausedVariant({ ...base, pauseReason: 'manual' }).key, 'manual');
  assert.equal(pausedVariant(base).key, 'auto');
  assert.equal(pausedVariant({ ...base, pauseReason: 'disconnect' }).key, 'auto');
  assert.equal(pausedVariant({ ...base, noDataSec: PAUSE_RULES.noDataSec + 2 }).key, 'autoNoData');
  const lost = { ...base, bikeState: 'reconnecting', droppedAt: now - 5000, lastPedalAt: now - 35_000 };
  assert.equal(pausedVariant(lost).key, 'lost');
  assert.equal(pausedVariant({ ...lost, lastPedalAt: now - 5000 - 211_000 }).key, 'asleep');
  assert.equal(pausedVariant({ ...lost, droppedAt: now - 61_000 }).key, 'failing');
  assert.equal(pausedVariant({ ...lost, lastErrorCode: 'bt-off', droppedAt: now - 120_000 }).key, 'btOff');
  assert.equal(pausedVariant({ ...lost, bikeState: 'disconnected', canReconnect: false, lastErrorCode: 'bt-off' }).key, 'noDevice');
  assert.equal(pausedVariant({ ...lost, bikeState: 'disconnected' }).key, 'failing');
  assert.equal(pausedVariant({ ...lost, bikeState: 'connecting', canReconnect: false }).key, 'lost');   // silent reconnectKnown
  const v = pausedVariant(lost);
  assert.equal(v.signal, true);
  assert.equal(v.primary, 'reconnect');
  assert.equal(v.strong, false);
  assert.equal(pausedVariant({ ...lost, droppedAt: now - 61_000 }).danger, true);
  assert.equal(pausedVariant({ ...lost, bikeState: 'idle', canReconnect: false }).primary, 'connect');
  assert.equal(retryIn(now + 4200, now), 5);
  assert.equal(retryIn(null, now), 0);
  assert.equal(retryIn(now - 100, now), 0);
});

test('paused-sheet rows: nudge (manual + pedalling), "Still riding?" at 10 min unless kept, hint after 120 s (real bike)', () => {
  const now = 5_000_000;
  assert.equal(pausedExtras({ variant: 'manual', pauseSec: 5, now, nudged: true, pedalling: true }).nudge, true);
  assert.equal(pausedExtras({ variant: 'manual', pauseSec: 5, now, nudged: true, pedalling: false }).nudge, false);
  assert.equal(pausedExtras({ variant: 'auto', pauseSec: 5, now, nudged: true, pedalling: true }).nudge, false);
  assert.equal(pausedExtras({ variant: 'auto', pauseSec: 599, now }).still, false);
  assert.equal(pausedExtras({ variant: 'auto', pauseSec: 600, now }).still, true);
  assert.equal(pausedExtras({ variant: 'lost', pauseSec: 900, now, keepUntil: now + 1000 }).still, false);
  assert.equal(pausedExtras({ variant: 'auto', pauseSec: 120, now }).hint, true);
  assert.equal(pausedExtras({ variant: 'manual', pauseSec: 119, now }).hint, false);
  assert.equal(pausedExtras({ variant: 'auto', pauseSec: 300, now, sim: true }).hint, false);
  assert.equal(pausedExtras({ variant: 'asleep', pauseSec: 300, now }).hint, false);
});

test('so-far grid: Time · Distance · Calories / Avg power (else cadence) · Avg HR (else level) · by goal', () => {
  const st = { movingSec: 1421, distanceM: 11250, kcal: 260, avgPower: 168, avgHr: 139, avgCadence: 82, avgLevel: 8.4,
    avgSpeed: 28.5, onTargetSec: 892, goal: goalProgress({ type: 'time', value: 1800 }, { movingSec: 1421 }) };
  const free = sofarCells(st, { sources: EST, goal: null });
  assert.deepEqual(free.map((c) => c.metric), ['movingTime', 'distance', 'kcal', 'avgPower', 'avgHr', 'avgCadence']);
  assert.deepEqual(free.map((c) => c.value), ['23:41', '11.25', '260', '168', '139', '82']);
  assert.deepEqual(free.map((c) => c.label), ['Time', 'Distance', 'Calories', 'Avg power', 'Avg HR', 'Avg cadence']);
  assert.deepEqual(free.map((c) => c.est), [false, false, true, true, false, false]);
  const noHr = sofarCells({ ...st, avgHr: null }, { sources: EST, goal: null });
  assert.equal(noHr[4].metric, 'avgLevel');
  const noPower = sofarCells(st, { sources: { ...EST, power: null }, goal: null });
  assert.equal(noPower[3].metric, 'avgCadence');
  assert.equal(noPower[5].metric, 'avgSpeed');
  const zone = sofarCells(st, { sources: EST, goal: { type: 'zone', value: 1800, zone: 3 } });
  assert.deepEqual([zone[5].metric, zone[5].value, zone[5].label], ['onTarget', '14:52', 'On target']);
  const time = sofarCells(st, { sources: EST, goal: { type: 'time', value: 1800, zone: null } });
  assert.deepEqual([time[5].label, time[5].value], ['To go', '6:19']);
  const dist = sofarCells({ ...st, goal: goalProgress({ type: 'distance', value: 10000 }, { distanceM: 7600 }) },
    { sources: EST, goal: { type: 'distance', value: 10000, zone: null } });
  assert.deepEqual([dist[5].value, dist[5].unit], ['2.40', 'km']);
});

test('goal bar: "30 min · Tempo" left, "23:41 / 30:00" right, fill share; free rides have none', () => {
  const time = { type: 'time', value: 1800, zone: null };
  const zone = { type: 'zone', value: 1800, zone: 3 };
  const prog = goalProgress(time, { movingSec: 1421 });
  const t1 = goalBarParts(time, prog);
  assert.deepEqual([t1.left, t1.right], ['30 minutes', '23:41 / 30:00']);
  near(t1.p, 1421 / 1800);
  assert.equal(goalBarParts(zone, goalProgress(zone, { movingSec: 1421 })).left, '30 min · Tempo');
  const dist = { type: 'distance', value: 10000, zone: null };
  assert.equal(goalBarParts(dist, goalProgress(dist, { distanceM: 7600 })).right, '7.6 / 10.0 km');
  const kcal = { type: 'kcal', value: 300, zone: null };
  assert.equal(goalBarParts(kcal, goalProgress(kcal, { kcal: 238 })).right, '238 / 300 kcal');
  assert.equal(goalBarParts(time, goalProgress(time, { movingSec: 2000 })).p, 1);
  assert.equal(goalBarParts({ type: 'free', value: null, zone: null }, null), null);
  assert.equal(goalBarParts(time, null), null);
});

test('noDataSeconds counts from the later of the last data and the (re)connect; watchLink tracks drops', () => {
  assert.equal(noDataSeconds({ connected: true, lastDataAt: 1000, connectedAt: 5000, now: 16000 }), 11);
  assert.equal(noDataSeconds({ connected: true, lastDataAt: 9000, connectedAt: 5000, now: 10000 }), 1);
  assert.equal(noDataSeconds({ connected: false, lastDataAt: 1000, now: 16000 }), null);
  assert.equal(noDataSeconds({ connected: true, now: 16000 }), null);
  let clock = 100;
  const listeners = new Set();
  const bike = { state: 'connected', on: (type, fn) => { listeners.add(fn); return () => listeners.delete(fn); } };
  const link = watchLink(bike, { now: () => clock });
  assert.deepEqual([link.connectedAt, link.droppedAt], [100, null]);
  clock = 200;
  for (const fn of listeners) fn('reconnecting');
  assert.equal(link.droppedAt, 200);
  clock = 300;
  for (const fn of listeners) fn('connected');
  assert.deepEqual([link.connectedAt, link.droppedAt], [300, 200]);
  link.dispose();
  assert.equal(listeners.size, 0);
  const idle = watchLink({ state: 'reconnecting' }, { now: () => 50, droppedAt: 40 });
  assert.deepEqual([idle.connectedAt, idle.droppedAt], [null, 40]);
});

// ---- explanations --------------------------------------------------------------------------------------------------

test('explanation parameters fill {cal}, {weight}, {n}, zones, {maxHr} / {from}, the on-target band and recipe', () => {
  assert.equal(explainParams('power', { calibrationPct: 100 }).cal, 100);
  assert.equal(explainParams('wkg', { weightKg: 75 }).weight, '75 kg');
  assert.equal(explainParams('wkg', { weightKg: 75, units: 'imperial' }).weight, '165.3 lb');
  assert.equal(explainParams('level', { levels: 16 }).n, 16);
  assert.deepEqual(explainParams('powerZone', { powerZone: 3 }), { units: 'metric', n: 3, name: 'Tempo', descriptor: 'comfortably hard' });
  const hr = explainParams('hrZone', { hrZone: 2, maxHr: 182, maxHrSource: 'age' });
  assert.deepEqual([hr.n, hr.name, hr.maxHr, hr.from], [2, 'Light', 182, 'from age']);
  const band = { zone: 3, lowW: 150, highW: 180, recipe: powerRecipe({ lowW: 150, highW: 180 }, { currentLevel: 8 }) };
  const ot = explainParams('onTarget', { target: band });
  assert.deepEqual([ot.zoneShort, ot.low, ot.high, ot.recipe], ['Z3 Tempo', 150, 179, '78–85 rpm at level 9']);
  assert.equal(explainParams('goal', { goal: { type: 'time', value: 1800, zone: null } }).goal, '30 minutes');
  const text = explain('onTarget', { params: ot }).text;
  assert.ok(text.includes('Z3 Tempo (150–179 W)') && text.includes('78–85 rpm at level 9'), text);
  assert.ok(explain('powerZone', { params: explainParams('powerZone', { powerZone: null }) }).text.endsWith('based on your FTP.'));
});

test('explanation value: "172 W" / 172 / { value, unit } → value + unit; nothing → no value line', () => {
  assert.deepEqual(explainValue('172 W'), { value: '172', unit: 'W' });
  assert.deepEqual(explainValue('2.33 W/kg'), { value: '2.33', unit: 'W/kg' });
  assert.deepEqual(explainValue('86%'), { value: '86%', unit: '' });
  assert.deepEqual(explainValue('23:41'), { value: '23:41', unit: '' });
  assert.deepEqual(explainValue('Zone 3 · Tempo'), { value: 'Zone 3 · Tempo', unit: '' });
  assert.deepEqual(explainValue(172), { value: '172', unit: '' });
  assert.deepEqual(explainValue(2.333333), { value: '2.33', unit: '' });
  assert.deepEqual(explainValue(NaN), { value: '--', unit: '' });
  assert.deepEqual(explainValue({ value: 172, unit: 'W' }), { value: '172', unit: 'W' });
  assert.deepEqual(explainValue({ value: null, unit: 'W' }), { value: '--', unit: 'W' });
  assert.equal(explainValue(null), null);
  assert.equal(explainValue(''), null);
  assert.equal(primaryForMetric('power'), 'power');
  assert.equal(primaryForMetric('heartRate'), 'hr');
  assert.equal(primaryForMetric('cadence'), 'cadence');
  assert.equal(primaryForMetric('speed'), 'speed');
  assert.equal(primaryForMetric('kcal'), null);
});

// ---- ctx plumbing and the level stepper ----------------------------------------------------------------------

test('act() calls ctx actions with ctx as this; lock accessors use ctx.ui.lock', () => {
  const ctx = {
    level: 8,
    setLevel(n) { this.level = n; return n; },
    ui: { lock: { on: true, set(v) { this.on = v; } } },
  };
  assert.equal(act(ctx, 'setLevel', 9), 9);
  assert.equal(ctx.level, 9);
  const warn = console.warn;
  console.warn = () => {};
  try { assert.equal(act(ctx, 'missing'), undefined); } finally { console.warn = warn; }
  assert.equal(lockOn(ctx), true);
  setLock(ctx, false);
  assert.equal(lockOn(ctx), false);
});

test('level stepper: one step per tap (on release), 150 ms guard, repeat 4 / s after 500 ms, keyboard, cancel', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const pe = (type, extra = {}) => Object.assign(new Event(type), { pointerId: 1, isPrimary: true, pointerType: 'touch', button: 0, ...extra });
  const press = (btn, ms = 0) => {
    btn.dispatchEvent(pe('pointerdown'));
    if (ms) t.mock.timers.tick(ms);
    btn.dispatchEvent(pe('pointerup'));
  };
  const keyBtn = Object.assign(new EventTarget(), { disabled: false });
  let keySteps = 0;
  bindStepper(keyBtn, () => { keySteps += 1; });
  keyBtn.dispatchEvent(Object.assign(new Event('click'), { detail: 0 }));
  assert.equal(keySteps, 1);
  const btn = Object.assign(new EventTarget(), { disabled: false });
  let steps = 0;
  const off = bindStepper(btn, () => { steps += 1; });
  press(btn);
  assert.equal(steps, 1);
  btn.dispatchEvent(Object.assign(new Event('click'), { detail: 1 }));   // the click after a tap is not a second step
  press(btn);                                                             // within 150 ms: guarded
  assert.equal(steps, 1);
  btn.dispatchEvent(pe('pointerdown'));
  t.mock.timers.tick(499);
  assert.equal(steps, 1);
  t.mock.timers.tick(1);
  assert.equal(steps, 2);                                                 // held 500 ms → first repeat
  t.mock.timers.tick(500);
  assert.equal(steps, 4);                                                 // then every 250 ms
  btn.dispatchEvent(pe('pointerup'));
  assert.equal(steps, 4);                                                 // releasing a hold adds nothing
  btn.dispatchEvent(pe('pointerdown'));
  btn.dispatchEvent(pe('pointercancel'));                                 // a swipe that started on the button
  t.mock.timers.tick(1000);
  assert.equal(steps, 4);
  off();
  press(btn, 600);
  assert.equal(steps, 4);
});

// Unit tests for the pure helpers of js/ui/views/detail.js (post-ride summary and ride detail, UX_SPEC §5.4): every
// value the view displays, the celebration rule, achievements, insight, effort-rating patch, FTP suggestion, resume
// window, tables, curves, data-quality lines and "Apply to earlier rides". Rides come from the real RideRecorder,
// driven like app.js drives it (tests/recorder-rig.mjs); the DOM view itself is checked in the browser.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import * as D from '../js/ui/views/detail.js';
import { STRINGS } from '../js/ui/strings.js';
import { BEST_WINDOWS, PR_KEYS, achievements, bestEfforts, effortRanks, rpeLoad } from '../js/ride/metrics.js';
import { MINUS, fmtClock, fmtCountdown } from '../js/core/format.js';
import { T0, assertClean, makeSettings, rig } from './recorder-rig.mjs';

const DAY = 86_400_000;
const local = (y, m, d, hh = 18, mm = 12) => new Date(y, m - 1, d, hh, mm).getTime();

/** No "NaN" / "undefined" / "null" / "[object" anywhere in a displayed value (deep). */
function assertShown(value, path = 'value') {
  if (typeof value === 'string') {
    assert.ok(!/NaN|undefined|null|\[object|Infinity/.test(value), `${path} shows "${value}"`);
  } else if (Array.isArray(value)) {
    value.forEach((v, i) => assertShown(v, `${path}[${i}]`));
  } else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) assertShown(v, `${path}.${k}`);
  }
}

/**
 * Record a ride with the real recorder on a TEB6-like bike: `cadence` (number or fn of the second), knob `level`,
 * grip heart rate `hr` (null = none), laps after the given minutes, then finish. Returns { ride, streams }.
 */
function record({ start = T0, minutes = 25, cadence = 85, level = 8, hr = 140, laps = [], settings = {}, goal = null,
  info } = {}) {
  const r = rig({ settings, start, ...(info ? { info } : {}) });
  r.rec.setLevel(level);
  if (goal) r.rec.setGoal(goal);
  let dist = 0;
  let energy = 0;
  let second = 0;
  const feed = () => {
    const k = second;
    second += 1;
    const c = typeof cadence === 'function' ? cadence(k) : cadence;
    const speed = c * 0.258;
    dist += speed / 3.6;
    energy += c / 200;
    const out = { cadence: c, speed, distance: Math.floor(dist), energy: Math.floor(energy), power: Math.floor(c / 5) };
    if (hr !== null) out.heartRate = typeof hr === 'function' ? hr(k) : hr;
    return out;
  };
  let done = 0;
  for (const at of [...laps, minutes]) {
    r.run((at - done) * 60, feed);
    done = at;
    if (at !== minutes) r.rec.lap();
  }
  r.run(6, () => ({ cadence: 0, speed: 0, power: 0 }));      // get off: auto-pause
  const out = r.rec.finish();
  assert.ok(out, 'the recorder produced a ride');
  return { ride: out.ride, streams: out.streams };
}

const RIDE_A = record({ minutes: 25, laps: [10], cadence: (k) => (k < 600 ? 80 : 90) });

// ---- route, dates, names -------------------------------------------------------------------------------------

test('isSummaryQuery: ?new=1 in every query shape', () => {
  assert.equal(D.isSummaryQuery({ new: '1' }), true);
  assert.equal(D.isSummaryQuery(new URLSearchParams('new=1')), true);
  assert.equal(D.isSummaryQuery('?new=1'), true);
  assert.equal(D.isSummaryQuery('new=1&x=2'), true);
  assert.equal(D.isSummaryQuery({ new: 1 }), true);
  assert.equal(D.isSummaryQuery({}), false);
  assert.equal(D.isSummaryQuery(new URLSearchParams('new=0')), false);
  assert.equal(D.isSummaryQuery(null), false);
  assert.equal(D.isSummaryQuery(undefined), false);
});

test('dayLabel: English day-first words, the year only for another year', () => {
  const now = local(2026, 11, 26, 9, 0);
  assert.equal(D.dayLabel(local(2026, 11, 25), now), 'Wed 25 Nov');
  assert.equal(D.dayLabel(local(2025, 11, 25), now), 'Tue 25 Nov 2025');
  assert.equal(D.dayLabel(null, now), '--');
  assert.equal(D.dayLabel(NaN, now), '--');
  assert.equal(D.dateTimeLabel(local(2026, 11, 25), now), `Wed 25 Nov, ${fmtClock(local(2026, 11, 25))}`);
  assert.equal(D.dateTimeLabel(undefined), '--');
});

test('timeSpanLabel: "Wed 25 Nov · 18:12–18:47" with an en dash; no end → start only', () => {
  const now = local(2026, 11, 26);
  const a = local(2026, 11, 25, 18, 12);
  const b = local(2026, 11, 25, 18, 47);
  assert.equal(D.timeSpanLabel(a, b, now), `Wed 25 Nov · ${fmtClock(a)}–${fmtClock(b)}`);
  assert.ok(D.timeSpanLabel(a, b, now).includes('–'));
  assert.equal(D.timeSpanLabel(a, null, now), `Wed 25 Nov · ${fmtClock(a)}`);
  assert.equal(D.timeSpanLabel(a, a - 1, now), `Wed 25 Nov · ${fmtClock(a)}`);
  assert.equal(D.timeSpanLabel(null, b, now), '--');
});

test('cleanRideName: trims, collapses spaces, keeps 40 characters, empty → the auto name', () => {
  assert.equal(D.cleanRideName('  Hill   repeats ', 'Evening ride'), 'Hill repeats');
  assert.equal(D.cleanRideName('', 'Evening ride'), 'Evening ride');
  assert.equal(D.cleanRideName('   ', 'Evening ride'), 'Evening ride');
  assert.equal(D.cleanRideName(null, 'Evening ride'), 'Evening ride');
  assert.equal(D.cleanRideName('x'.repeat(60), 'f').length, D.NAME_MAX);
  assert.equal(D.cleanRideName('🚴'.repeat(45), 'f'), '🚴'.repeat(40));   // code points, never half an emoji
});

test('displayName and deviceText', () => {
  assert.equal(D.displayName({ name: ' Tempo ride ', startedAt: local(2026, 11, 25) }), 'Tempo ride');
  assert.equal(D.displayName({ name: '', startedAt: local(2026, 11, 25, 18, 12) }), 'Evening ride');
  assert.equal(D.deviceText({ name: 'Toputure TEB6', protocol: 'ftms' }), 'Toputure TEB6 · FTMS');
  assert.equal(D.deviceText({ name: 'Demo bike', protocol: 'sim' }), 'Demo bike');
  assert.equal(D.deviceText({ name: null, protocol: 'cps' }), 'CPS');
  assert.equal(D.deviceText({ name: '  ', protocol: null }), null);
  assert.equal(D.deviceText(null), null);
});

// ---- estimates and the headline trio -------------------------------------------------------------------------------

test('rideEstimates: estimated power, virtual speed, calories from estimated power', () => {
  assert.deepEqual(D.rideEstimates(RIDE_A.ride), { power: true, speed: false, distance: false, kcal: true });
  assert.deepEqual(D.rideEstimates({ sources: { power: 'bike', speed: 'virtual', kcal: 'power' } }),
    { power: false, speed: true, distance: true, kcal: false });
  const hr = { sources: { power: 'estimate', kcal: 'hr' }, summary: { hrCoverage: 1 } };
  assert.equal(D.rideEstimates(hr).kcal, false);
  assert.equal(D.rideEstimates({ ...hr, summary: { hrCoverage: 0.6 } }).kcal, true);
  assert.equal(D.rideEstimates({ sources: { power: 'estimate', kcal: 'bike' } }).kcal, false);
  assert.deepEqual(D.rideEstimates(null), { power: false, speed: false, distance: false, kcal: false });
});

test('big3Items: Time · Distance · Calories with the unit word as label, est. per value', () => {
  const ride = { sources: { power: 'estimate', speed: 'bike', kcal: 'power' },
    summary: { movingSec: 1930, distanceM: 15420, kcal: 350.4, avgPower: 171 } };
  const items = D.big3Items(ride);
  assert.deepEqual(items.map((i) => [i.metric, i.value, i.label, i.est]), [
    ['movingTime', '32:10', 'Time', false], ['distance', '15.42', 'km', false], ['kcal', '350', 'kcal', true]]);
  assert.equal(items[1].name, 'Distance');
  assert.equal(D.big3Items(ride, 'imperial')[1].value, '9.58');
  assert.equal(D.big3Items(ride, 'imperial')[1].label, 'mi');
});

test('big3Items fallbacks: no distance → Avg power, no power either → Avg heart rate', () => {
  const noDist = D.big3Items({ sources: { power: 'estimate' },
    summary: { movingSec: 600, avgPower: 150.6, kcal: 90 } });
  assert.deepEqual(noDist.map((i) => i.metric), ['movingTime', 'avgPower', 'kcal']);
  assert.equal(noDist[1].value, '151');
  assert.equal(noDist[1].label, 'Avg W');
  assert.equal(noDist[1].est, true);
  const hrOnly = D.big3Items({ summary: { movingSec: 600, avgHr: 131.4 } });
  assert.deepEqual(hrOnly.map((i) => [i.metric, i.value, i.label]),
    [['movingTime', '10:00', 'Time'], ['avgHr', '131', 'Avg bpm'], ['kcal', '--', 'kcal']]);
  assertShown(D.big3Items({}));
});

test('elapsedCaption: shown only when something was paused', () => {
  assert.equal(D.elapsedCaption({ elapsedSec: 2472, pausedSec: 125 }), 'Elapsed 41:12 · paused 2:05');
  assert.equal(D.elapsedCaption({ elapsedSec: 600, pausedSec: 0 }), null);
  assert.equal(D.elapsedCaption({ elapsedSec: 600, pausedSec: 0.4 }), null);
  assert.equal(D.elapsedCaption({}), null);
  assert.equal(D.elapsedCaption(null), null);
});

// ---- celebration (UX §5.4.1) ---------------------------------------------------------------------------------------

const pr = (key, value, prev) => ({ type: 'pr', key, value, prev, delta: value - prev, rank: 1 });
const EST = { power: 'estimate', speed: 'bike', kcal: 'power' };

test('celebration: a PR beats everything; headline, est. tag and "+9 W on your best"', () => {
  const ride = { source: 'bike', sources: EST, goal: { type: 'time', value: 1800, zone: null },
    achievements: [pr('power60', 260, 250), pr('power1200', 196, 187),
      { type: 'goal', key: 'time', value: 1800, delta: 134 }] };
  const m = D.celebrationModel(ride);
  assert.equal(m.level, 'pr');
  assert.equal(m.icon, 'trophy');
  assert.equal(m.over, 'New personal best');
  assert.equal(m.title, '20-min power · 196 W');
  assert.equal(m.est, true);
  assert.equal(m.line, '+9 W on your best');
});

test('celebration: longest / farthest ride PRs format time and distance', () => {
  const long = D.celebrationModel({ source: 'bike', sources: EST, achievements: [pr('longestRide', 1930, 1805)] });
  assert.equal(long.title, 'Longest ride · 32:10');
  assert.equal(long.line, '+2:05 on your best');
  assert.equal(long.est, false);
  const far = D.celebrationModel({ source: 'bike', sources: { power: 'estimate', speed: 'virtual' },
    achievements: [pr('farthestRide', 15420, 14220)] }, { units: 'metric' });
  assert.equal(far.title, 'Farthest ride · 15.42 km');
  assert.equal(far.line, '+1.20 km on your best');
  assert.equal(far.est, true);
});

test('celebration: goal (zone and time), weekly goal, streak', () => {
  const zone = D.celebrationModel({ source: 'bike', goal: { type: 'zone', value: 1800, zone: 3 },
    achievements: [{ type: 'goal', key: 'zone', value: 1800, delta: 60, zone: 3, onTargetSec: 1300 }] });
  assert.deepEqual([zone.level, zone.icon, zone.over, zone.title, zone.line],
    ['goal', 'target', 'Goal complete', '30 min · Tempo', '21:40 on target']);
  const time = D.celebrationModel({ source: 'bike', goal: { type: 'time', value: 1800, zone: null },
    achievements: [{ type: 'goal', key: 'time', value: 1800, delta: 134 }] });
  assert.deepEqual([time.title, time.line], ['30 minutes', '+2:14 over']);
  const exact = D.celebrationModel({ source: 'bike', goal: { type: 'time', value: 1800, zone: null },
    achievements: [{ type: 'goal', key: 'time', value: 1800, delta: 0 }] });
  assert.equal(exact.line, null);
  const dist = D.celebrationModel({ source: 'bike', goal: { type: 'distance', value: 10000, zone: null },
    achievements: [{ type: 'goal', key: 'distance', value: 10000, delta: 520 }] });
  assert.deepEqual([dist.title, dist.line], ['10 km', '+0.52 km over']);
  const week = (spareDays) => D.celebrationModel({ source: 'bike',
    achievements: [{ type: 'week', key: 'week', value: 150, prev: 120, goal: 150, spareDays }] });
  assert.deepEqual([week(3).icon, week(3).over, week(3).title, week(3).line],
    ['ring', 'Weekly goal', '150 of 150 minutes', 'Done with 3 days to spare']);
  assert.equal(week(1).line, 'Done with 1 day to spare');
  assert.equal(week(0).line, 'Done on the last day of the week');
  const streak = D.celebrationModel({ source: 'bike',
    achievements: [{ type: 'streak', key: 'days', value: 7, prev: 6, best: 7 }] });
  assert.deepEqual([streak.icon, streak.over, streak.title, streak.line],
    ['flame', 'Streak', '7 days in a row', 'Best: 7 days']);
  const weeks = D.celebrationModel({ source: 'bike',
    achievements: [{ type: 'streak', key: 'weeks', value: 4, prev: 3, best: 11 }] });
  assert.deepEqual([weeks.title, weeks.line], ['4 weeks in a row', 'Best: 11 weeks']);
});

test('celebration: plain uses the insight title; demo rides are always plain "Demo ride."', () => {
  const plain = D.celebrationModel({ source: 'bike', achievements: [] }, { plainTitle: 'Easy does it.' });
  assert.deepEqual([plain.level, plain.icon, plain.over, plain.title, plain.line],
    ['plain', null, null, 'Easy does it.', null]);
  const demo = D.celebrationModel({ source: 'sim', achievements: [pr('power1200', 300, 200)] });
  assert.deepEqual([demo.level, demo.title, demo.line],
    ['plain', 'Demo ride.', "Demo rides aren't counted in your progress."]);
});

test('achievementCards: priority order and the UX §5.4.2 texts', () => {
  const ride = { source: 'bike', sources: EST, goal: { type: 'zone', value: 1800, zone: 3 }, achievements: [
    { type: 'streak', key: 'weeks', value: 4, prev: 3, best: 9 },
    { type: 'goal', key: 'zone', value: 1800, delta: 30, zone: 3, onTargetSec: 1300 },
    pr('longestRide', 1930, 1805), pr('power1200', 196, 187),
    { type: 'week', key: 'week', value: 150, prev: 140, goal: 150, spareDays: 2 },
  ] };
  const cards = D.achievementCards(ride);
  assert.deepEqual(cards.map((c) => [c.icon, c.k, c.v, c.est, c.d]), [
    ['trophy', '20-min power', '196 W', true, '+9 W on your best'],
    ['trophy', 'Longest ride', '32:10', false, '+2:05 on your best'],
    ['target', 'Goal complete', '30 min · Tempo', false, '21:40 in Zone 3'],
    ['ring', 'This week', '150 of 150 min', false, 'Weekly goal done'],
    ['flame', 'Streak', '4 weeks', false, 'Best: 9 weeks'],
  ]);
  assert.deepEqual(D.achievementCards({ ...ride, source: 'sim' }), []);
  assert.deepEqual(D.achievementCards({ achievements: [{ type: 'pr', key: 'bogus', value: 1 }, null] }), []);
});

test('rideBadges: PR, GOAL, DEMO', () => {
  assert.deepEqual(D.rideBadges({ source: 'bike', achievements: [pr('power5', 5, 4), { type: 'goal' }] }),
    ['pr', 'goal']);
  assert.deepEqual(D.rideBadges({ source: 'sim', achievements: [] }), ['demo']);
  assert.deepEqual(D.rideBadges({}), []);
});

// ---- insight, effort rating, FTP suggestion, resume ---------------------------------------------------------------

test('insightModel: first ride, demo ride, and the week line only in the current week', () => {
  const settings = makeSettings();
  const { ride } = RIDE_A;
  const first = D.insightModel(ride, [ride], settings, ride.startedAt + 3600_000);
  assert.equal(first.title, 'Good start.');
  assert.ok(first.sentence.startsWith('Mostly '), first.sentence);
  assert.ok(first.sentenceParts.some((p) => p.bold), 'zone names are bold');
  assert.match(first.weekLine, /^This week: \d+ of 150 min — /);
  const later = D.insightModel(ride, [ride], settings, ride.startedAt + 14 * DAY);
  assert.equal(later.weekLine, '');
  const earlier = { id: 'r1', source: 'bike', startedAt: ride.startedAt - DAY, summary: { movingSec: 600 } };
  assert.notEqual(D.insightModel(ride, [earlier, ride], settings, ride.startedAt).title, 'Good start.');
  const demo = D.insightModel({ ...ride, source: 'sim' }, [], settings, ride.startedAt);
  assert.equal(demo.title, 'Demo ride.');
  assert.equal(demo.weekLine, "Demo rides don't count toward your week.");
  assertShown(D.insightModel({ id: 'x', summary: {} }, null, settings));
});

test('insightModel: the effort rating never changes the insight (load = power TSS only)', () => {
  const ride = { id: 'r9', source: 'bike', startedAt: T0, achievements: [],
    summary: { movingSec: 1800, avgCadence: 80, avgPower: null, tss: null, load: 400, loadSource: 'rpe' } };
  const m = D.insightModel(ride, [], makeSettings(), T0);
  assert.equal(m.title, 'Good start.');
  assert.equal(m.sentence, '30 min at 80 rpm on average.');
});

test('rpeWord and rpePatch: chips 2–10, RPE load only without a power TSS', () => {
  assert.equal(D.rpeWord(6), 'Hard');
  assert.equal(D.rpeWord(null), '');
  assert.equal(D.rpeWord(7), '');
  const withTss = { rpe: null, summary: { tss: 40, movingSec: 3600 } };
  assert.deepEqual(D.rpePatch(withTss, 8), { rpe: 8 });
  const noTss = { rpe: null, summary: { tss: null, movingSec: 3600, load: null, loadSource: null, avgCadence: 80 } };
  const patch = D.rpePatch(noTss, 6);
  assert.equal(patch.rpe, 6);
  assert.equal(patch.summary.load, rpeLoad(6, 3600));
  assert.equal(patch.summary.load, 36);
  assert.equal(patch.summary.loadSource, 'rpe');
  assert.equal(patch.summary.avgCadence, 80, 'the rest of the summary is kept');
  assert.notEqual(patch.summary, noTss.summary, 'a copy, not a mutation');
  const cleared = D.rpePatch({ ...noTss, rpe: 6 }, null);
  assert.deepEqual([cleared.rpe, cleared.summary.load, cleared.summary.loadSource], [null, null, null]);
  assert.equal(D.rpePatch(noTss, 11).rpe, null);
  assert.deepEqual(D.rpePatch({}, 4), { rpe: 4 });
});

test('ftpSuggestion: the ride that produced the eFTP, ≥ 3 % away, not dismissed (UX §7.13)', () => {
  const now = local(2026, 11, 25, 19, 0);
  const ride = { id: 'r2', source: 'bike', startedAt: now - 3600_000, summary: { best: { power: { 1200: 196 } } } };
  const older = { id: 'r1', source: 'bike', startedAt: now - 10 * DAY, summary: { best: { power: { 1200: 180 } } } };
  const settings = makeSettings({ profile: { ftp: 175, weightKg: 78 } });
  const s = D.ftpSuggestion(ride, [older, ride], settings, now);
  assert.equal(s.watts, 186);
  assert.equal(s.current, 175);
  assert.equal(s.provisional, false);
  assert.deepEqual(s.lines, ['Your best 20 minutes today: 196 W. That suggests an FTP of 186 W (now 175 W).']);
  assert.equal(s.use, 'Use 186 W');
  assert.equal(D.ftpSuggestion(older, [older, ride], settings, now), null, 'only on the ride that produced it');
  assert.equal(D.ftpSuggestion(ride, [ride], makeSettings({ profile: { ftp: 184 } }), now), null, 'within 3 %');
  const dismissed = makeSettings({ profile: { ftp: 175 }, data: { ftpDismissedW: 186 } });
  assert.equal(D.ftpSuggestion(ride, [ride], dismissed, now), null, 'dismissed');
  assert.equal(D.ftpSuggestion({ ...ride, source: 'sim' }, [ride], settings, now), null, 'never for demo rides');
  const prov = D.ftpSuggestion(ride, [ride], makeSettings({ profile: { ftp: null, weightKg: 75 } }), now);
  assert.equal(prov.provisional, true);
  assert.equal(prov.current, 150);
  assert.deepEqual(prov.lines, ["Your FTP is a starting guess — here's one from your riding.",
    'Your best 20 minutes today: 196 W. That suggests an FTP of 186 W (now 150 W).']);
  assert.equal(D.ftpSuggestion({ id: 'r3', source: 'bike', startedAt: now, summary: {} }, [], settings, now), null);
});

test('showProfileNudge: onboarding skipped and no age', () => {
  assert.equal(D.showProfileNudge(makeSettings({ profileSkipped: true })), true);
  assert.equal(D.showProfileNudge(makeSettings({ profileSkipped: true, profile: { birthYear: 1980 } })), false);
  assert.equal(D.showProfileNudge(makeSettings()), false);
  assert.equal(D.showProfileNudge(null), false);
});

test('resumeRemainingSec: 5-minute window for this ride only', () => {
  const now = 1_800_000_000_000;
  const lf = { rideId: 'r1', finishedAt: now - 9_000 };
  assert.equal(D.resumeRemainingSec(lf, 'r1', now), 291);
  assert.equal(fmtCountdown(D.resumeRemainingSec(lf, 'r1', now)), '4:51');
  assert.equal(D.resumeRemainingSec(lf, 'r2', now), 0);
  assert.equal(D.resumeRemainingSec({ rideId: 'r1', finishedAt: now - D.RESUME_WINDOW_MS }, 'r1', now), 0);
  assert.equal(D.resumeRemainingSec(null, 'r1', now), 0);
  assert.equal(D.resumeRemainingSec({ rideId: 'r1', finishedAt: 'x' }, 'r1', now), 0);
});

// ---- stat cards ---------------------------------------------------------------------------------------------------

test('powerStats: two rows, D6 precision, RPE load "from your effort rating"', () => {
  const rows = D.powerStats({ avgPower: 171.4, np: 179.2, maxPower: 312, intensity: 0.8975, tss: 43.6, vi: 1.046,
    kj: 330.8, avgWkg: 2.1974 });
  assert.deepEqual(rows.map((r) => r.map((s) => s.metric)), [['avgPower', 'np', 'maxPower', 'if'],
    ['tss', 'vi', 'kj', 'wkg']]);
  assert.deepEqual(rows.flat().map((s) => `${s.value}${s.unit ? ` ${s.unit}` : ''}`),
    ['171 W', '179 W', '312 W', '0.90', '44', '1.05', '331 kJ', '2.20']);
  assert.deepEqual(rows[0].map((s) => s.label), ['Avg power', 'Weighted · NP', 'Max power', 'Intensity · IF']);
  const rpe = D.powerStats({ avgPower: 120, tss: null, load: 36.2, loadSource: 'rpe' });
  assert.equal(rpe[1][0].value, '36');
  assert.equal(rpe[1][0].foot, 'from your effort rating');
  const none = D.powerStats({});
  assert.ok(none.flat().every((s) => s.value === '--' && s.unit === ''), 'missing → "--" without a unit');
});

test('hrSeconds / hrStats: card gate, % of max, EF and drift only when computed', () => {
  assert.equal(D.hrSeconds({ hrCoverage: 0.5, movingSec: 100 }), 50);
  assert.ok(D.hrSeconds({ hrCoverage: 0.5, movingSec: 100 }) < D.HR_CARD_MIN_SEC);
  assert.equal(D.hrSeconds({ avgHr: 140 }), Infinity);
  assert.equal(D.hrSeconds({}), 0);
  const stats = D.hrStats({ avgHr: 141.6, maxHr: 166, profileMaxHr: 182, ef: 1.2734, decoupling: 3.46 },
    { estimated: true });
  assert.deepEqual(stats.map((s) => [s.metric, s.value, s.unit, s.tag]), [
    ['avgHr', '142', 'bpm', false], ['maxHr', '166', 'bpm', false], ['hrPctMax', '78', '%', false],
    ['ef', '1.27', '', true], ['decoupling', '3.5', '%', true]]);
  assert.deepEqual(D.hrStats({ avgHr: 120, maxHr: 130 }).map((s) => s.metric), ['avgHr', 'maxHr']);
});

test('cadenceStats: spec order in two rows, speed in the rider units (est. when virtual), level 1 dp', () => {
  const s = { avgCadence: 84.6, maxCadence: 103, revolutions: 2705.4, avgSpeed: 21.83, maxSpeed: 26.57,
    avgLevel: 8.42, maxLevel: 10 };
  assert.deepEqual(D.cadenceStats(s).map((row) => row.map((x) => `${x.metric}=${x.value}${x.unit}`)), [
    ['avgCadence=85rpm', 'maxCadence=103rpm', 'revolutions=2705'],
    ['avgSpeed=21.8km/h', 'maxSpeed=26.6km/h', 'avgLevel=8.4', 'maxLevel=10']]);
  const imp = D.cadenceStats(s, { units: 'imperial', virtual: true })[1];
  assert.equal(imp[0].value, '13.6');
  assert.equal(imp[0].unit, 'mph');
  assert.equal(imp[0].tag, true);
  assert.equal(imp[2].tag, false);
  assert.deepEqual(D.cadenceStats({ avgSpeed: 20 }).map((row) => row.map((x) => x.metric)), [['avgSpeed', 'maxSpeed']]);
  assert.deepEqual(D.cadenceStats({ avgCadence: 80 }).map((row) => row.length), [3]);
  assert.deepEqual(D.cadenceStats({}), []);
});

test('levelRows: "Level 8 · 14:20" per used level, ascending, share of moving time', () => {
  const rows = D.levelRows({ 9: 645, 7: 425, 8: 860, 12: 0 }, 1930);
  assert.deepEqual(rows.map((r) => [r.level, r.name, r.time, r.label]), [
    [7, 'Level 7', '7:05', 'Level 7 · 7:05'], [8, 'Level 8', '14:20', 'Level 8 · 14:20'],
    [9, 'Level 9', '10:45', 'Level 9 · 10:45']]);
  assert.ok(Math.abs(rows[1].p - 860 / 1930) < 1e-9);
  assert.deepEqual(D.levelRows(null, 10), []);
  assert.deepEqual(D.levelRows({ x: 5 }, 10), []);
  assert.equal(D.levelRows({ 8: 100 }, 0)[0].p, 1);
});

test('zoneRows: all zones in order, largest-remainder percentages that sum to 100', () => {
  const rows = D.zoneRows([232, 579, 690, 309, 120, 0, 0]);
  assert.equal(rows.length, 7);
  assert.deepEqual(rows.map((r) => r.key), ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7']);
  assert.deepEqual(rows.slice(0, 3).map((r) => [r.name, r.desc, r.time]), [['Z1 Recovery', 'very easy', '3:52'],
    ['Z2 Endurance', 'all-day pace', '9:39'], ['Z3 Tempo', 'comfortably hard', '11:30']]);
  assert.equal(rows.reduce((sum, r) => sum + Number(r.pct.replace(' %', '')), 0), 100);
  assert.deepEqual(rows.slice(5).map((r) => [r.time, r.pct, r.empty, r.p]),
    [['0:00', '0 %', true, 0], ['0:00', '0 %', true, 0]]);
  const hr = D.zoneRows([10, 20, 30, 0, 0], 'hr');
  assert.deepEqual([hr[2].key, hr[2].name, hr[2].desc], ['h3', 'Z3 Moderate', 'steady, short sentences']);
  assert.deepEqual(D.zoneRows(null), []);
  assert.ok(D.zoneRows([0, 0, 0]).every((r) => r.pct === '0 %' && r.p === 0));
});

test('bestRows: covered windows only, rank chips, delta with a true minus', () => {
  const day = (k) => T0 + k * DAY;
  const earlier = (id, k, power) => ({ id, source: 'bike', startedAt: day(k),
    summary: { weightKg: 78, best: { power } } });
  const rides = [earlier('a', 0, { 5: 336, 60: 257, 300: 210 }), earlier('b', 1, { 5: 300, 60: 240, 300: 200 })];
  const ride = { id: 'c', source: 'bike', startedAt: day(2),
    summary: { weightKg: 78, best: { power: { 5: 312, 60: 251, 300: 219, 1200: 196, 3600: null } } } };
  const rows = D.bestRows(effortRanks(ride, [...rides, ride]));
  assert.deepEqual(rows.map((r) => [r.window, r.watts, r.wkg, r.rankText, r.vsBest]), [
    ['5 s', '312', '4.00', '2nd', `${MINUS}24 W`], ['1 min', '251', '3.22', '2nd', `${MINUS}6 W`],
    ['5 min', '219', '2.81', 'PR', '+9 W'], ['20 min', '196', '2.51', '', '--']]);
  assert.deepEqual(D.bestRows(null), []);
});

test('lapRows: ≥ 2 laps, neutral Δ W against the previous lap', () => {
  const lap = (index, avgPower, extra = {}) => ({ index, summary: { movingSec: 600, distanceM: 4210, avgPower,
    np: avgPower + 3, avgCadence: 85, avgHr: 141, ...extra } });
  const rows = D.lapRows([lap(1, 166.4), lap(2, 172.2), lap(3, 165)]);
  assert.deepEqual(rows.map((r) => [r.index, r.time, r.distance, r.avgW, r.np, r.rpm, r.bpm]), [
    [1, '10:00', '4.21', '166', '169', '85', '141'], [2, '10:00', '4.21', '172', '175', '85', '141'],
    [3, '10:00', '4.21', '165', '168', '85', '141']]);
  assert.deepEqual(rows.map((r) => r.delta), [null, { text: '+6', dir: 'up' }, { text: `${MINUS}7`, dir: 'down' }]);
  assert.deepEqual(D.lapRows([lap(1, 1)]), []);
  assert.equal(D.lapRows([lap(1, 100), lap(2, 100)])[1].delta.dir, null);
  assert.equal(D.lapRows([lap(1, null), lap(2, 100)])[1].delta, null);
  assert.equal(D.lapRows([lap(1, 100), lap(2, 100)], 'imperial')[0].distance, '2.62');
});

test('lapRows on a recorded ride: lap 1 at 80 rpm, lap 2 at 90 rpm → positive Δ W', () => {
  const rows = D.lapRows(RIDE_A.ride.laps);
  assert.equal(rows.length, 2);
  assert.equal(rows[1].delta.dir, 'up');
  assertShown(rows);
});

// ---- curves and windows -------------------------------------------------------------------------------------------

test('bestCurve: highest watts per duration over the other non-demo rides; ties keep the earlier ride', () => {
  const r = (id, startedAt, curve, source = 'bike') => ({ id, startedAt, source, summary: { curve } });
  const rides = [
    r('b', 2, [{ sec: 5, watts: 320 }, { sec: 60, watts: 240 }]),
    r('a', 1, [{ sec: 5, watts: 300 }, { sec: 60, watts: 250 }, { sec: 300, watts: 0 }]),
    r('c', 3, [{ sec: 5, watts: 999 }], 'sim'),
    r('me', 4, [{ sec: 5, watts: 999 }, { sec: 1200, watts: 999 }]),
    r('d', 5, [{ sec: 60, watts: 250 }, { sec: 'x', watts: 5 }, null]),
  ];
  assert.deepEqual(D.bestCurve(rides, { excludeId: 'me' }), [
    { sec: 5, watts: 320, date: 2, rideId: 'b' }, { sec: 60, watts: 250, date: 1, rideId: 'a' }]);
  assert.deepEqual(D.bestCurve(null), []);
});

test('bestWindow: the sample range of the best effort, matching metrics.bestEfforts', () => {
  const power = [...Array(10).fill(100), ...Array(5).fill(300), ...Array(10).fill(100)];
  assert.deepEqual(D.bestWindow(power, 5), { start: 10, end: 15, watts: 300 });
  assert.equal(D.bestWindow(power, 26), null);
  assert.equal(D.bestWindow(power, 0), null);
  assert.equal(D.bestWindow(null, 5), null);
  assert.deepEqual(D.bestWindow([null, 5000, -3, 50], 1), { start: 3, end: 4, watts: 50 }, 'gates as the summary does');
  const p = RIDE_A.streams.power;
  for (const w of BEST_WINDOWS.filter((sec) => sec <= p.length)) {
    const win = D.bestWindow(p, w);
    assert.ok(Math.abs(win.watts - bestEfforts(p, [w])[w]) < 1e-6, `window ${w}`);
    assert.equal(win.end - win.start, w);
  }
});

// ---- data-quality lines, profile, summary text ---------------------------------------------------------------------

test('aboutLines: power, heart rate, speed and calorie sources', () => {
  assert.deepEqual(D.aboutLines(RIDE_A.ride), [
    'Power estimated from your cadence × knob level · calibration 100 %',
    `From the grips — ${Math.round(RIDE_A.ride.summary.hrCoverage * 100)} % of the ride had a reading`,
    'Speed and distance from your bike (worked out from cadence)',
    'Calories from power']);
  assert.deepEqual(D.aboutLines({ calibrationPct: 120,
    sources: { power: 'estimate', hr: 'strap', speed: 'virtual', kcal: 'hr' } }), [
    'Power estimated from your cadence × knob level · calibration 120 %', 'From your strap',
    'Speed and distance estimated from power', 'Calories from heart rate']);
  assert.deepEqual(D.aboutLines({ sources: { power: 'bike', speed: 'cadence', kcal: 'bike' } }), [
    'Power from the bike', 'Speed and distance worked out from your cadence, like your console', 'Calories from bike']);
  assert.deepEqual(D.aboutLines({}), []);
  assert.equal(D.hrSourceLine('grips', null), 'From the grips — 0 % of the ride had a reading');
  assert.equal(D.hrSourceLine(null, 1), null);
  assert.equal(D.powerSourceLine({ sources: {} }), null);
});

const flat = (parts) => parts.map((p) => (p.tag ? `[${p.tag}]` : p.text)).join('');

test('profileParts: "provisional" right after the FTP (D1); max HR and its source left out when unknown', () => {
  const s = { ftp: 150, ftpProvisional: true, weightKg: 75, profileMaxHr: 182, maxHrSource: 'age' };
  assert.equal(flat(D.profileParts(s)), 'FTP 150 W [provisional] · 75.0 kg · max HR 182 (from age)');
  assert.equal(flat(D.profileParts({ ...s, ftpProvisional: false, ftp: 175, weightKg: 78, maxHrSource: 'user' })),
    'FTP 175 W · 78.0 kg · max HR 182 (set by you)');
  assert.equal(flat(D.profileParts({ ...s, profileMaxHr: null })), 'FTP 150 W [provisional] · 75.0 kg');
  assert.equal(flat(D.profileParts({ ...s, ftpProvisional: false, maxHrSource: null })),
    'FTP 150 W · 75.0 kg · max HR 182');
  assert.equal(flat(D.profileParts(s, 'imperial')), 'FTP 150 W [provisional] · 165.3 lb · max HR 182 (from age)');
  assert.deepEqual(D.profileParts({}), []);
  assert.equal(flat(D.profileParts(RIDE_A.ride.summary)), 'FTP 150 W [provisional] · 75.0 kg');
});

test('summaryText: name and date, the main numbers, then the notes', () => {
  const ride = { name: 'Evening ride', startedAt: local(2026, 11, 25), notes: ' Felt good. ',
    sources: { power: 'estimate' },
    summary: { movingSec: 1930, distanceM: 15420, kcal: 350, avgPower: 171, avgHr: 141 } };
  const now = local(2026, 11, 26);
  assert.equal(D.summaryText(ride, 'metric', now), [`Evening ride · Wed 25 Nov, ${fmtClock(ride.startedAt)}`,
    '32:10 · 15.42 km · 350 kcal · 171 W est. · 141 bpm', 'Felt good.'].join('\n'));
  assert.equal(D.summaryText({ ...ride, notes: '', summary: { movingSec: 60 } }, 'metric', now).split('\n')[1], '1:00');
  assertShown(D.summaryText({}));
});

// ---- robustness ---------------------------------------------------------------------------------------------------

test('no helper ever shows NaN / undefined for corrupt or partial rides', () => {
  const junk = { id: 'j', startedAt: 'soon', endedAt: NaN, name: 42, source: 'bike', calibrationPct: 'x', levels: null,
    sources: { power: 'estimate', speed: 'virtual', kcal: 'hr', hr: 'grips' }, achievements: [null, { type: 'pr' }],
    laps: [{ summary: { movingSec: NaN } }, { summary: null }, { summary: { avgPower: 'x' } }],
    summary: { movingSec: NaN, distanceM: Infinity, kcal: 'many', avgPower: null, pausedSec: NaN, levelSecs: { 8: NaN },
      powerZoneSecs: [NaN, null, 'x'], curve: [{ sec: 5, watts: NaN }], hrCoverage: NaN, ftp: NaN } };
  const units = ['metric', 'imperial'];
  for (const u of units) {
    assertShown(D.big3Items(junk, u), 'big3');
    assertShown(D.celebrationModel(junk, { units: u }), 'celebration');
    assertShown(D.achievementCards(junk, u), 'achievements');
    assertShown(D.powerStats(junk.summary), 'power');
    assertShown(D.hrStats(junk.summary), 'hr');
    assertShown(D.cadenceStats(junk.summary, { units: u }), 'cadence');
    assertShown(D.levelRows(junk.summary.levelSecs, NaN), 'levels');
    assertShown(D.zoneRows(junk.summary.powerZoneSecs), 'zones');
    assertShown(D.lapRows(junk.laps, u), 'laps');
    assertShown(D.aboutLines(junk), 'about');
    assertShown(D.profileParts(junk.summary, u), 'profile');
    assertShown(D.summaryText(junk, u), 'summary text');
    assertShown(D.timeSpanLabel(junk.startedAt, junk.endedAt), 'span');
  }
  assertShown(D.insightModel(junk, [junk], makeSettings()), 'insight');
  assertShown(D.ftpSuggestion(junk, [junk], makeSettings()), 'ftp');
});

test('every helper over a recorded ride (metric + imperial) is clean', () => {
  const { ride, streams } = RIDE_A;
  for (const u of ['metric', 'imperial']) {
    const all = {
      big3: D.big3Items(ride, u), cel: D.celebrationModel(ride, { units: u }), power: D.powerStats(ride.summary),
      hr: D.hrStats(ride.summary), cad: D.cadenceStats(ride.summary, { units: u }),
      levels: D.levelRows(ride.summary.levelSecs, ride.summary.movingSec),
      zones: D.zoneRows(ride.summary.powerZoneSecs),
      hrZones: D.zoneRows(ride.summary.hrZoneSecs, 'hr'), laps: D.lapRows(ride.laps, u),
      bests: D.bestRows(effortRanks(ride, [ride])), about: D.aboutLines(ride), text: D.summaryText(ride, u),
    };
    assertShown(all);
    assertClean(assert, all);
  }
  assert.equal(D.levelRows(ride.summary.levelSecs, ride.summary.movingSec)[0].name, 'Level 8');
  assert.equal(D.bestWindow(streams.power, 1200).end - D.bestWindow(streams.power, 1200).start, 1200);
});

test('a PR ride recorded after an easier one celebrates its 20-min power', () => {
  const easy = record({ minutes: 22, cadence: 75, hr: null, start: T0 - 2 * DAY });
  const hard = record({ minutes: 22, cadence: 92, hr: null, start: T0 });
  hard.ride.achievements = achievements(hard.ride, [easy.ride], makeSettings());
  const m = D.celebrationModel(hard.ride);
  assert.equal(m.level, 'pr');
  assert.match(m.title, /^20-min power · \d+ W$/);
  assert.equal(m.est, true);
  assert.match(m.line, /^\+\d+ W on your best$/);
  const cards = D.achievementCards(hard.ride);
  assert.ok(cards.length >= 2 && cards[0].k === '20-min power', JSON.stringify(cards.map((c) => c.k)));
});

// ---- "Apply to earlier rides" -------------------------------------------------------------------------------------

/** In-memory ctx with the db methods recalculateAll() uses. */
function fakeCtx(entries, settings) {
  const rides = new Map(entries.map(({ ride }) => [ride.id, structuredClone(ride)]));
  const streams = new Map(entries.map(({ ride, streams: s }) => [ride.id, structuredClone(s)]));
  const toasts = [];
  const emitted = [];
  return {
    settings, toasts, emitted, rides, streams,
    db: {
      rides: {
        list: async () => [...rides.values()].sort((a, b) => b.startedAt - a.startedAt),
        rewrite: async (id, fn) => {   // like db.js: re-read, write what fn returns
          if (!rides.has(id)) return null;
          const out = fn(structuredClone(rides.get(id)), structuredClone(streams.get(id) ?? null));
          if (!out?.ride) return null;
          rides.set(id, out.ride);
          if (out.streams) streams.set(id, out.streams);
          return out;
        },
      },
      streams: { get: async (id) => streams.get(id) ?? null },
    },
    ui: { toast: (msg, opts) => toasts.push({ msg, opts }) },
    events: { emit: (type, p) => emitted.push({ type, p }) },
  };
}

test('recalculateAll: new calibration and FTP reach every ride, streams rewritten for estimated power', async () => {
  const a = record({ minutes: 12, cadence: 85, start: T0 - DAY });
  const b = record({ minutes: 12, cadence: 85, start: T0 });
  const ctx = fakeCtx([a, b], makeSettings({ profile: { ftp: 200 }, bike: { powerCalibration: 120 } }));
  const n = await D.recalculateAll(ctx);
  assert.equal(n, 2);
  for (const ride of ctx.rides.values()) {
    assert.equal(ride.summary.ftp, 200);
    assert.equal(ride.summary.ftpProvisional, false);
    assert.equal(ride.calibrationPct, 120);
  }
  const before = a.streams.power.find((v) => v > 0);
  const after = ctx.streams.get(a.ride.id).power.find((v) => v > 0);
  assert.ok(Math.abs(after - before * 1.2) < 0.07, `${before} → ${after}`);   // 4.17.1: `before` is saved to 0.1 W
  assert.deepEqual(ctx.toasts.map((x) => x.msg), ['Updated 2 rides.']);
  assert.deepEqual(ctx.emitted.map((e) => [e.type, e.p.all]), [['ride-updated', true]]);
});

test('recalculateAll: a failing database ends with the generic error toast', async () => {
  const ctx = fakeCtx([], makeSettings());
  ctx.db.rides.list = async () => { throw new Error('boom'); };
  assert.equal(await D.recalculateAll(ctx), 0);
  assert.deepEqual(ctx.toasts.map((x) => [x.msg, x.opts?.kind]),
    [['Something went wrong. Try again — your rides and workouts are safe.', 'error']]);
});

// ---- contract checks ----------------------------------------------------------------------------------------------

test('view module: { id, mount, unmount }', () => {
  assert.equal(D.default.id, 'detail');
  assert.equal(typeof D.default.mount, 'function');
  assert.equal(typeof D.default.unmount, 'function');
  assert.doesNotThrow(() => D.default.unmount(), 'unmount without a mount is a no-op');
});

test('every string key the view uses exists in js/ui/strings.js', () => {
  const src = readFileSync(new URL('../js/ui/views/detail.js', import.meta.url), 'utf8');
  const literal = [...src.matchAll(/\bt(?:Parts|List)?\('([A-Za-z0-9_.-]+)'/g)].map((m) => m[1]);
  const dynamic = [
    ...PR_KEYS.map((k) => `record.${k}`), ...D.RPE_VALUES.map((v) => `rpe.${v}`),
    ...['pr', 'goal', 'demo'].map((b) => `hist.${b}`), ...BEST_WINDOWS.map((w) => `bests.window.${w}`),
    'bests.rank.1', 'bests.rank.2', 'bests.rank.3', ...['hr', 'cadence', 'level'].map((k) => `graph.lane.${k}`),
    ...['km', 'mi', 'w', 'bpm', 'kcal', 'kj', 'rpm', 'kg', 'lb'].map((u) => `unit.${u}`),
    ...['movingTime', 'distance', 'kcal', 'avgPower', 'avgHr', 'np', 'maxPower', 'if', 'tss', 'vi', 'kj', 'wkg',
      'maxHr', 'hrPctMax', 'ef', 'decoupling', 'avgCadence', 'maxCadence', 'revolutions', 'avgSpeed', 'maxSpeed',
      'avgLevel', 'maxLevel', 'elapsed', 'timeInZones', 'level'].map((m) => `label.${m}`),
    ...['power', 'hr', 'bike'].map((k) => `nums.kcalFrom.${k}`),
  ];
  const missing = [...new Set([...literal, ...dynamic])].filter((k) => typeof STRINGS[k] !== 'string');
  assert.deepEqual(missing, []);
  assert.ok(literal.length > 40, `found ${literal.length} keys`);
});

test('the view never writes markup as HTML strings', () => {
  const src = readFileSync(new URL('../js/ui/views/detail.js', import.meta.url), 'utf8');
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML/.test(src));
});

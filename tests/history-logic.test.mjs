// Unit tests for the History / Progress pure helpers (js/ui/views/history.js, js/ui/views/progress.js) and the dev
// seeder (dev/seed.js: real RideRecorder + synthetic TEB6 readings). Time zone pinned to Berlin (set before the
// modules load) so ISO weeks across the October DST change are real. Run: node --test tests/history-logic.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.TZ = 'Europe/Berlin';
const H = await import('../js/ui/views/history.js');
const P = await import('../js/ui/views/progress.js');
const S = await import('../dev/seed.js');
const M = await import('../js/ride/metrics.js');
const { mergeSettings } = await import('../js/core/settings.js');

const at = (y, mo, d, h = 18, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
const NOW = at(2026, 11, 26, 9, 30);   // Thursday 26 Nov 2026, 09:30
let nextId = 0;

function ride(startedAt, {
  min = 30, km = 10, kcal = 300, kj = 280, avgPower = 150, avgHr = null, avgCadence = 80, demo = false,
  zones = [60, 600, 900, 240, 0, 0, 0], hrZones = null, estimate = true, best = {}, tss = 40, weightKg = 75,
  achievements = [], curve = null,
} = {}) {
  nextId += 1;
  return {
    id: `r${nextId}`, startedAt, source: demo ? 'sim' : 'bike', name: '', goal: null, achievements,
    sources: { power: estimate ? 'estimate' : 'bike', speed: 'bike', kcal: 'power', hr: null, level: 'manual' },
    summary: {
      movingSec: min * 60, distanceM: km === null ? null : km * 1000, kcal, kj, avgPower, avgHr, avgCadence, tss,
      load: tss, weightKg, powerZoneSecs: zones, hrZoneSecs: hrZones, curve,
      best: { power: { 5: null, 60: null, 300: null, 1200: null, 3600: null, ...best } },
    },
  };
}

/** Fails on NaN / undefined anywhere inside `value` (Infinity allowed). */
function assertClean(value, path = 'value') {
  if (value === undefined) assert.fail(`${path} is undefined`);
  if (typeof value === 'number') assert.ok(!Number.isNaN(value), `${path} is NaN`);
  if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) assertClean(v, `${path}.${k}`);
}

// ---- history: calendar arithmetic --------------------------------------------------------------------------

test('monthStart / addDays are calendar steps (DST-safe)', () => {
  assert.equal(H.monthStart(at(2026, 11, 26)), at(2026, 11, 1, 0));
  assert.equal(H.monthStart(at(2026, 11, 26), -1), at(2026, 10, 1, 0));
  assert.equal(H.monthStart(at(2026, 1, 15), -1), at(2025, 12, 1, 0));
  assert.equal(H.addDays(at(2026, 10, 24, 12), 1), at(2026, 10, 25, 0), 'into the 25-hour Sunday');
  assert.equal(H.addDays(at(2026, 10, 25, 0), 1), at(2026, 10, 26, 0));
});

test('weekdayLetters: Monday first, en-GB narrow letters', () => {
  assert.deepEqual(H.weekdayLetters(), ['M', 'T', 'W', 'T', 'F', 'S', 'S']);
});

test('calendarCells: 42 Monday-first cells; ridden, demo-only, today and future days', () => {
  const rides = [ride(at(2026, 11, 1, 9)), ride(at(2026, 11, 3, 7)), ride(at(2026, 11, 3, 19)),
    ride(at(2026, 11, 12, 8), { demo: true }), ride(at(2026, 11, 25, 18)), ride(at(2026, 10, 31, 10))];
  const cells = H.calendarCells(at(2026, 11, 15), rides, NOW);
  assert.equal(cells.length, 42);
  assert.equal(cells.findIndex((c) => !c.out), 6, '1 Nov 2026 is a Sunday: six leading cells');
  assert.equal(cells[0].key, '2026-10-26');
  assert.ok(cells[0].out && cells[0].rideIds.length === 0, 'other months stay empty (31 Oct ride not shown)');
  const day = (d) => cells.find((c) => !c.out && c.day === d);
  assert.ok(day(1).ride && !day(1).demo);
  assert.equal(day(3).rideIds.length, 2);
  assert.equal(day(3).rideIds[0], rides[2].id, 'newest first');
  assert.ok(day(12).demo && !day(12).ride, 'demo-only day');
  assert.ok(day(26).today && !day(26).future);
  assert.ok(day(27).future && !day(25).future);
  assert.equal(cells.filter((c) => !c.out).length, 30);
});

test('monthTrend: rounded % of the previous month, hidden without one', () => {
  assert.deepEqual(H.monthTrend(5940, 5040), { pct: 18, dir: 'up' });
  assert.deepEqual(H.monthTrend(3000, 6000), { pct: 50, dir: 'down' });
  assert.deepEqual(H.monthTrend(0, 600), { pct: 100, dir: 'down' });
  assert.deepEqual(H.monthTrend(600, 600), { pct: 0, dir: 'up' });
  assert.equal(H.monthTrend(600, 0), null);
  assert.equal(H.monthTrend(600, null), null);
});

test('groupByWeek / chunkByMonth: ISO weeks newest first across the DST change, month chunks by Monday', () => {
  const a = ride(at(2026, 10, 25, 23, 30));   // Sunday of the 25-hour day
  const b = ride(at(2026, 10, 26, 0, 30));    // next Monday
  const c = ride(at(2026, 10, 19, 7));
  const d = ride(at(2026, 11, 2, 7));
  const groups = H.groupByWeek([c, a, d, b]);
  assert.deepEqual(groups.map((g) => g.monday), [at(2026, 11, 2, 0), at(2026, 10, 26, 0), at(2026, 10, 19, 0)]);
  assert.deepEqual(groups[2].rides.map((r) => r.id), [a.id, c.id], 'newest first inside the week');
  const chunks = H.chunkByMonth(groups);
  assert.deepEqual(chunks.map((ch) => [ch.month, ch.groups.length]), [[at(2026, 11, 1, 0), 1], [at(2026, 10, 1, 0), 2]]);
  assert.deepEqual(H.groupByWeek(null), []);
});

test('weekSummary: non-demo minutes vs goal, bars ÷ max(60, top day), today / future flags', () => {
  const monday = at(2026, 11, 23, 0);
  const rides = [ride(at(2026, 11, 23, 7), { min: 30, km: 10 }), ride(at(2026, 11, 24, 18), { min: 90, km: 30 }),
    ride(at(2026, 11, 25, 18), { min: 20, demo: true })];
  const w = H.weekSummary(rides, monday, 150, NOW);
  assert.equal(w.minutes, 120);
  assert.equal(w.goal, 150);
  assert.equal(w.met, false);
  assert.equal(w.share, 0.8);
  assert.equal(w.rides, 2, 'demo excluded');
  assert.equal(w.distance, 40000);
  assert.deepEqual(w.days.map((d) => d.minutes), [30, 90, 0, 0, 0, 0, 0]);
  assert.deepEqual(w.days.map((d) => Number(d.h.toFixed(3))), [0.333, 1, 0, 0, 0, 0, 0]);
  assert.deepEqual(w.days.map((d) => d.today), [false, false, false, true, false, false, false]);
  assert.deepEqual(w.days.map((d) => d.future), [false, false, false, false, true, true, true]);
  const small = H.weekSummary([ride(at(2026, 11, 23, 7), { min: 15 })], monday, 150, NOW);
  assert.equal(small.days[0].h, 0.25, 'a short week scales to 60 min');
  const met = H.weekSummary([ride(at(2026, 11, 16, 7), { min: 160 })], at(2026, 11, 16, 0), 150, NOW);
  assert.ok(met.met && met.share === 1 && met.days.every((d) => !d.future && !d.today), 'a past week');
});

test('weekTitleKey: this week, last week, else the range', () => {
  assert.equal(H.weekTitleKey(at(2026, 11, 23, 0), NOW), 'hist.week.this');
  assert.equal(H.weekTitleKey(at(2026, 11, 16, 0), NOW), 'hist.week.last');
  assert.equal(H.weekTitleKey(at(2026, 11, 9, 0), NOW), null);
});

// ---- history: rows --------------------------------------------------------------------------------------

test('rideKpi: average power (est.), else heart rate, else cadence', () => {
  assert.deepEqual(H.rideKpi(ride(NOW, { avgPower: 171.4 })), { value: '171', unit: 'W', est: true, metric: 'avgPower' });
  assert.equal(H.rideKpi(ride(NOW, { estimate: false })).est, false);
  assert.deepEqual(H.rideKpi(ride(NOW, { avgPower: null, avgHr: 142.2 })), { value: '142', unit: 'bpm', est: false, metric: 'avgHr' });
  assert.deepEqual(H.rideKpi(ride(NOW, { avgPower: null, avgHr: null, avgCadence: 84 })).unit, 'rpm');
  assert.equal(H.rideKpi(ride(NOW, { avgPower: null, avgHr: null, avgCadence: null })), null);
});

test('zmixModel: power zones in order, < 1 % dropped, unzoned time last, "Mostly zone …" label', () => {
  const m = H.zmixModel({ movingSec: 1800, powerZoneSecs: [60, 600, 900, 230, 10, 0, 0] });
  assert.equal(m.kind, 'power');
  assert.deepEqual(m.segments.map((s) => s.zone), ['p1', 'p2', 'p3', 'p4']);
  assert.equal(m.label, 'Mostly zone 3 and zone 2');
  const one = H.zmixModel({ movingSec: 1000, powerZoneSecs: [0, 900, 100, 0, 0, 0, 0] });
  assert.equal(one.label, 'Mostly zone 2');
  const hr = H.zmixModel({ movingSec: 1200, powerZoneSecs: null, hrZoneSecs: [0, 300, 300, 0, 0] });
  assert.equal(hr.kind, 'hr');
  assert.deepEqual(hr.segments.map((s) => [s.zone, s.sec]), [['h2', 300], ['h3', 300], ['none', 600]]);
  assert.equal(H.zmixModel({ movingSec: 600, powerZoneSecs: [0, 0, 0, 0, 0, 0, 0], hrZoneSecs: null }), null);
  assert.equal(H.zmixModel(null), null);
});

test('durationParts / shortDistance: month stats and totals', () => {
  assert.deepEqual(H.durationParts(40500), [{ value: '11', unit: 'h' }, { value: '15', unit: 'min' }]);
  assert.deepEqual(H.durationParts(1920), [{ value: '32', unit: 'min' }]);
  assert.deepEqual(H.durationParts(7200), [{ value: '2', unit: 'h' }]);
  assert.deepEqual(H.durationParts(null), [{ value: '--', unit: '' }]);
  assert.deepEqual(H.shortDistance(32_450), { value: '32.5', unit: 'km' });
  assert.deepEqual(H.shortDistance(317_200), { value: '317', unit: 'km' });
  assert.deepEqual(H.shortDistance(16_093.44, 'imperial'), { value: '10.0', unit: 'mi' });
  assert.deepEqual(H.shortDistance(null), { value: '--', unit: 'km' });
});

test('restoredSettings: the backup\'s settings, this phone\'s device memory', () => {
  const current = mergeSettings({ onboarded: true, bike: { lastId: 'dev-1', lastName: 'TEB6', demo: true },
    hrm: { lastId: 'h1', lastName: 'Strap' } });
  const out = H.restoredSettings(current, { units: 'imperial', profile: { ftp: 210 }, bike: { lastId: 'old', demo: false },
    goals: { weeklyMinutes: 240 } });
  assert.equal(out.units, 'imperial');
  assert.equal(out.profile.ftp, 210);
  assert.equal(out.goals.weeklyMinutes, 240);
  assert.equal(out.onboarded, true);
  assert.deepEqual([out.bike.lastId, out.bike.lastName, out.bike.demo], ['dev-1', 'TEB6', true]);
  assert.deepEqual(out.hrm, { lastId: 'h1', lastName: 'Strap' });
  assert.equal(H.restoredSettings(current, null), null);
  assert.equal(H.restoredSettings(current, []), null);
});

// ---- progress ------------------------------------------------------------------------------------------

test('baselineDaysLeft: 28 days from the first non-demo ride', () => {
  assert.equal(P.baselineDaysLeft([], NOW), 28);
  assert.equal(P.baselineDaysLeft([ride(at(2026, 11, 24), { demo: true })], NOW), 28);
  assert.equal(P.baselineDaysLeft([ride(at(2026, 11, 24))], NOW), 26);
  assert.equal(P.baselineDaysLeft([ride(at(2026, 10, 20)), ride(at(2026, 11, 24))], NOW), 0, 'across the DST change');
  assert.equal(P.baselineDaysLeft([ride(at(2026, 10, 30))], NOW), 1);
});

test('ftpSuggestionModel: set, provisional (D1), dismissed and too-close FTPs', () => {
  const rides = [ride(at(2026, 11, 19, 7), { best: { 1200: 196 } }), ride(at(2026, 11, 20), { best: { 1200: 150 } })];
  const set = mergeSettings({ profile: { weightKg: 75, ftp: 175 } });
  const m = P.ftpSuggestionModel(rides, set, NOW);
  assert.equal(m.watts, 186);
  assert.equal(m.current, 175);
  assert.equal(m.provisional, false);
  assert.deepEqual(m.lines, ['Your best 20 minutes (196 W, Thu 19 Nov) suggests an FTP of 186 W. Now: 175 W.']);
  const prov = P.ftpSuggestionModel(rides, mergeSettings({ profile: { weightKg: 75, ftp: null } }), NOW);
  assert.equal(prov.provisional, true);
  assert.equal(prov.lines.length, 2);
  assert.equal(prov.lines[0], "Your FTP is a starting guess — here's one from your riding.");
  assert.match(prov.lines[1], /Now: 150 W\.$/);
  assert.equal(P.ftpSuggestionModel(rides, mergeSettings({ profile: { ftp: 175 }, data: { ftpDismissedW: 186 } }), NOW), null);
  assert.equal(P.ftpSuggestionModel(rides, mergeSettings({ profile: { ftp: 183 } }), NOW), null, 'within 3 %');
  assert.equal(P.ftpSuggestionModel([ride(at(2026, 11, 19), { best: { 1200: 196 }, demo: true })], set, NOW), null);
});

test('volumeWeeks: 12 ISO weeks ending now, minutes and zone minutes, current week last', () => {
  const rides = [ride(at(2026, 11, 24, 7), { min: 30, zones: [300, 1200, 300, 0, 0, 0, 0] }),
    ride(at(2026, 11, 2, 7), { min: 60, zones: [3600, 0, 0, 0, 0, 0, 0] }), ride(at(2026, 11, 25), { demo: true })];
  const weeks = P.volumeWeeks(rides, NOW, 12);
  assert.equal(weeks.length, 12);
  assert.equal(weeks[11].start, at(2026, 11, 23, 0));
  assert.ok(weeks[11].current && !weeks[10].current);
  assert.equal(weeks[11].minutes, 30);
  assert.deepEqual(weeks[11].zoneMinutes, [5, 20, 5, 0, 0, 0, 0]);
  assert.equal(weeks[11].rides, 1, 'demo excluded');
  assert.equal(weeks[8].minutes, 60);
  assert.equal(P.volumeWeeks(rides, NOW, 52).length, 52);
});

test('countParts: number and unit of a count string', () => {
  assert.deepEqual(P.countParts('4 days', 4), { num: '4', unit: 'days' });
  assert.deepEqual(P.countParts('1 week', 1), { num: '1', unit: 'week' });
  assert.deepEqual(P.countParts('0 days', 0), { num: '0', unit: 'days' });
});

test('recordRows: W, W/kg and date; est. on estimated power; NEW within 7 days; missing rows hidden', () => {
  const old = ride(at(2026, 10, 1, 18), { min: 75, km: 30, kj: 700, tss: 80, best: { 5: 400, 60: 250, 1200: 190 } });
  const recent = ride(at(2026, 11, 24, 18), { min: 40, km: 14, kj: 300, tss: 30, estimate: false,
    best: { 5: 380, 60: 260, 300: 220 } });
  const rides = [old, recent, ride(at(2026, 11, 25), { demo: true, best: { 5: 999 } })];
  const rows = P.recordRows(M.records(rides, { now: NOW }), rides, { now: NOW });
  const by = Object.fromEntries(rows.map((r) => [r.key, r]));
  assert.deepEqual(rows.map((r) => r.key), ['power5', 'power60', 'power300', 'power1200', 'longestRide', 'farthestRide',
    'mostKj', 'highestLoad', 'longestStreak']);
  assert.equal(by.power5.value, '400 W');
  assert.equal(by.power5.sub, '5.33 W/kg · Thu 1 Oct');
  assert.ok(by.power5.est && !by.power5.isNew);
  assert.equal(by.power60.value, '260 W');
  assert.ok(!by.power60.est && by.power60.isNew, 'bike power, 2 days ago');
  assert.equal(by.longestRide.value, '1:15:00');
  assert.equal(by.farthestRide.value, '30.00 km');
  assert.equal(by.mostKj.value, '700 kJ');
  assert.ok(by.mostKj.est && by.mostKj.power);
  assert.equal(by.highestLoad.value, '80');
  assert.equal(by.longestStreak.value, '1 day');
  assert.equal(by.longestStreak.rideId, null);
  assert.equal(by.power1200.rideId, old.id);
  assert.ok(!('power3600' in by), 'no 60-min record → no row');
  assertClean(rows);
  assert.deepEqual(P.recordRows(M.records([], { now: NOW }), [], { now: NOW }), []);
});

test('totalsColumns / totalsTime / twoLines: week, month, year, all time', () => {
  const rides = [ride(at(2026, 11, 24), { min: 30, km: 10, kcal: 300 }), ride(at(2026, 11, 3), { min: 60, km: 20, kcal: 500 }),
    ride(at(2026, 3, 3), { min: 45, km: 15, kcal: 400 }), ride(at(2025, 12, 30), { min: 50, km: 16, kcal: 450 }),
    ride(at(2026, 11, 25), { demo: true })];
  const cols = P.totalsColumns(rides, NOW);
  assert.deepEqual(cols.map((c) => c.label), ['prog.totals.week', 'prog.totals.month', 'prog.totals.year', 'prog.totals.all']);
  assert.deepEqual(cols.map((c) => c.rides), [1, 2, 3, 4]);
  assert.deepEqual(cols.map((c) => c.seconds / 60), [30, 90, 135, 185]);
  assert.deepEqual(cols.map((c) => c.kcal), [300, 800, 1200, 1650]);
  assert.equal(P.totalsTime(7620), '2:07');
  assert.equal(P.totalsTime(94_800), '26:20');
  assert.equal(P.totalsTime(471_600), '131 h');
  assert.equal(P.totalsTime(0), '0:00');
  assert.equal(P.totalsTime(null), '--');
  assert.deepEqual(P.twoLines('This month'), ['This', 'month']);
  assert.deepEqual(P.twoLines('Rides'), ['Rides']);
});

test('ftpCardModel: set by you / suggested with date and W/kg; provisional (D1)', () => {
  const user = P.ftpCardModel(mergeSettings({ profile: { weightKg: 78, ftp: 175, ftpSource: 'user',
    ftpSetAt: at(2026, 11, 12, 20) } }), NOW);
  assert.deepEqual(user, { watts: 175, provisional: false, line: 'Set by you · Thu 12 Nov · 2.24 W/kg', wkg: 175 / 78 });
  const sug = P.ftpCardModel(mergeSettings({ profile: { weightKg: 78, ftp: 186, ftpSource: 'suggested',
    ftpSetAt: at(2026, 11, 19, 20) } }), NOW);
  assert.equal(sug.line, 'Suggested by Momentum · Thu 19 Nov · 2.38 W/kg');
  const undated = P.ftpCardModel(mergeSettings({ profile: { weightKg: 78, ftp: 175 } }), NOW);
  assert.equal(undated.line, 'Set by you · 2.24 W/kg');
  const prov = P.ftpCardModel(mergeSettings({ profile: { weightKg: 75, ftp: null } }), NOW);
  assert.equal(prov.watts, 150);
  assert.equal(prov.provisional, true);
  assert.match(prov.line, /^A starting guess from your weight/);
  assert.match(prov.line, / · 2\.00 W\/kg$/);
});

// ---- dev seeder ------------------------------------------------------------------------------------------

test('seed: planRides is deterministic for a seed and day, and fills the requested count', () => {
  const a = S.planRides({ seed: 7, count: 40, now: NOW });
  const b = S.planRides({ seed: 7, count: 40, now: NOW + 3600_000 });
  assert.deepEqual(a.specs.map((s) => [s.startedAt, s.type, s.seed]), b.specs.map((s) => [s.startedAt, s.type, s.seed]));
  assert.notDeepEqual(a.specs.map((s) => s.startedAt), S.planRides({ seed: 8, count: 40, now: NOW }).specs.map((s) => s.startedAt));
  assert.equal(a.specs.length, 40);
  assert.equal(a.specs.filter((s) => s.demo).length, 3);
  assert.ok(a.specs.every((s, i) => i === 0 || s.startedAt > a.specs[i - 1].startedAt), 'chronological');
  assert.ok(a.specs[0].startedAt >= at(2026, 8, 21, 0), 'within 14 weeks');
  assert.equal(S.planRides({ seed: 1, count: 0, now: NOW }).specs.length, 0);
  assert.equal(S.planRides({ seed: 1, count: 6, weeks: 2, now: NOW }).specs.length, 6);
  assert.equal(a.settings.onboarded, true);
  assert.equal(a.settings.profile.ftp, 175);
  assert.equal(S.planRides({ seed: 1, count: 4, ftpMode: 'provisional', now: NOW }).settings.profile.ftp, null);
});

test('seed: generateRides drives the real recorder into realistic, clean TEB6 rides', () => {
  const { rides, settings } = S.generateRides({ seed: 1, count: 40, now: NOW });
  const list = rides.map((r) => r.ride);
  assert.equal(list.length, 40);
  assert.equal(new Set(list.map((r) => r.id)).size, 40);
  assert.equal(list.filter(M.isDemoRide).length, 3);
  for (const { ride: r, streams } of rides) {
    assertClean(r, r.id);
    assert.equal(r.schema, 2);
    assert.equal(r.id, `r${r.startedAt}`);
    assert.ok(r.endedAt > r.startedAt && r.endedAt < NOW, `${r.id} ended before now`);
    assert.equal(r.sources.power, 'estimate');
    assert.equal(r.levels, 16);
    assert.equal(r.device.name, M.isDemoRide(r) ? 'Demo bike' : 'Toputure TEB6');
    const s = r.summary;
    assert.ok(s.movingSec >= 5 * 60 && s.movingSec <= 80 * 60, `${r.id}: ${s.movingSec} s`);
    assert.ok(s.distanceM > 1000 && s.avgPower > 50 && s.avgPower < 260 && s.kcal > 30, `${r.id} plausible`);
    assert.equal(streams.t.length, s.activeSec);
    assert.equal(r.laps[r.laps.length - 1].endIdx, streams.t.length);
  }
  assert.ok(list.some((r) => r.laps.length >= 4), 'interval and auto-lap rides');
  assert.ok(list.some((r) => r.sources.hr === 'strap') && list.some((r) => r.summary.hrCoverage > 0.2 && r.summary.hrCoverage < 0.95));
  assert.ok(list.some((r) => r.summary.pausedSec >= 20), 'mid-ride stops');
  assert.ok(list.some((r) => r.achievements.some((a) => a.type === 'pr')));
  assert.ok(list.some((r) => r.achievements.some((a) => a.type === 'goal')));
  assert.ok(list.some((r) => r.goal?.type === 'zone' && r.summary.onTargetSec > 600));
  assert.ok(new Set(list.flatMap((r) => Object.keys(r.summary.levelSecs ?? {}))).size >= 5, 'the knob moves');
  const st = M.streak(list, NOW, { weeklyMinutes: settings.goals.weeklyMinutes });
  assert.ok(st.days >= 3, `ride streak ${st.days}`);
  assert.ok(st.weeks >= 3, `goal streak ${st.weeks}`);
  const sug = P.ftpSuggestionModel(list, settings, NOW);
  assert.ok(sug && sug.watts > 175, 'a recent FTP check suggests a higher FTP');
  assert.equal(P.baselineDaysLeft(list, NOW), 0);
});

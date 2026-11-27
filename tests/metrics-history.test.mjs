// Unit tests for the history maths (js/ride/insights.js via metrics.js): goal progress, ISO weeks across DST,
// streaks with grace until midnight, eFTP, load / fitness (BRIEF §4.14 #12), form labels, totals, records
// (demo excluded, ties), achievements priority, celebration and insight codes. Time zone pinned to Berlin so
// the DST weeks are real. Run: node --test tests/metrics-history.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as m from '../js/ride/metrics.js';

process.env.TZ = 'Europe/Berlin';

const at = (y, mo, d, h = 18, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
const near = (actual, expected, tol, msg) => {
  assert.ok(Math.abs(actual - expected) <= tol, `${msg ?? ''} expected ${expected} ± ${tol}, got ${actual}`);
};

let nextId = 0;
function ride(startedAt, {
  min = 30, km = 10, kj = 300, kcal = 300, tss = null, rpe = null, demo = false, goal = null, weightKg = 75,
  best = {}, zoneSecs = null, onTargetSec = null, estimate = true,
} = {}) {
  nextId += 1;
  return {
    id: `r${nextId}`, startedAt, source: demo ? 'sim' : 'bike', rpe, goal,
    sources: { power: estimate ? 'estimate' : 'bike', speed: 'bike', kcal: 'power', hr: null, level: 'manual' },
    summary: {
      movingSec: min * 60, distanceM: km * 1000, kj, kcal, tss, load: tss, weightKg, powerZoneSecs: zoneSecs, onTargetSec,
      best: { power: { 5: null, 60: null, 300: null, 1200: null, 3600: null, ...best } },
    },
  };
}

test('time zone is pinned for the DST cases', () => {
  assert.equal(new Date(2026, 9, 25, 12).getTimezoneOffset(), -60);
  assert.equal(new Date(2026, 9, 24, 12).getTimezoneOffset(), -120);
  assert.equal(m.localDayKey(at(2026, 10, 25, 23, 30)), '2026-10-25');
  assert.equal(m.isoWeekStart(at(2026, 10, 25, 23, 30)), at(2026, 10, 19, 0));
  assert.equal(m.localDayKey(null), null);
});

// ---- goals and weeks -----------------------------------------------------------------------------------

test('goalProgress: time, distance, kcal and zone goals; free rides have none', () => {
  assert.deepEqual(m.goalProgress({ type: 'time', value: 1800, zone: null }, { movingSec: 900 }),
    { pct: 50, done: false, remaining: 900, over: 0, unit: 's', current: 900, target: 1800 });
  const dist = m.goalProgress({ type: 'distance', value: 10000 }, { distanceM: 12000 });
  assert.equal(dist.pct, 120);
  assert.equal(dist.done, true);
  assert.equal(dist.over, 2000);
  assert.equal(dist.unit, 'm');
  assert.equal(m.goalProgress({ type: 'kcal', value: 300 }, { kcal: 150 }).unit, 'kcal');
  const zone = m.goalProgress({ type: 'zone', value: 1800, zone: 3 }, { movingSec: 1800, onTargetSec: 600 });
  assert.equal(zone.done, true, 'zone goals count moving time');
  assert.equal(m.goalProgress({ type: 'free', value: null, zone: null }, { movingSec: 99 }), null);
  assert.equal(m.goalProgress(null, { movingSec: 99 }), null);
  assert.equal(m.goalProgress({ type: 'time', value: null }, { movingSec: 99 }), null);
  assert.equal(m.goalProgress({ type: 'time', value: 600 }, null).current, 0);
});

test('weekProgress: ISO week across the October DST change (25-hour Sunday)', () => {
  const rides = [
    ride(at(2026, 10, 18, 23, 50), { min: 50 }), // previous Sunday
    ride(at(2026, 10, 19, 0, 30), { min: 20 }), // Monday 00:30
    ride(at(2026, 10, 21, 7), { min: 8 }), // Wednesday, below the 10-minute day rule
    ride(at(2026, 10, 22, 12), { min: 60, demo: true }), // demo: never counts
    ride(at(2026, 10, 25, 23, 30), { min: 30 }), // Sunday 23:30, after the extra hour
    ride(at(2026, 10, 26, 0, 10), { min: 40 }), // next Monday
  ];
  const w = m.weekProgress(rides, 150, at(2026, 10, 25, 23, 59));
  assert.deepEqual(w.days.map((d) => d.date),
    ['2026-10-19', '2026-10-20', '2026-10-21', '2026-10-22', '2026-10-23', '2026-10-24', '2026-10-25']);
  assert.deepEqual(w.days.map((d) => d.minutes), [20, 0, 8, 0, 0, 0, 30]);
  assert.deepEqual(w.days.map((d) => d.done), [true, false, false, false, false, false, true]);
  assert.deepEqual(w.days.map((d) => d.today), [false, false, false, false, false, false, true]);
  assert.ok(w.days.every((d) => !d.future));
  assert.equal(w.minutes, 58);
  assert.equal(w.goal, 150);
  assert.equal(w.remaining, 92);
  assert.equal(w.daysLeft, 1);
  assert.equal(w.perDay, 92);
  assert.equal(w.met, false);
  near(w.pct, (58 / 150) * 100, 1e-12);
});

test('weekProgress: ISO week across the March DST change (23-hour Sunday)', () => {
  const rides = [ride(at(2026, 3, 23, 0, 15), { min: 15 }), ride(at(2026, 3, 30, 0, 30), { min: 45 })];
  const w = m.weekProgress(rides, 150, at(2026, 3, 29, 12));
  assert.equal(w.days[0].date, '2026-03-23');
  assert.equal(w.days[6].date, '2026-03-29');
  assert.equal(w.minutes, 15, 'Monday 00:30 of the next week is not in this week');
});

test('weekProgress: mid-week numbers, the live ride and a met goal', () => {
  const rides = [ride(at(2026, 11, 23), { min: 40 }), ride(at(2026, 11, 24), { min: 30 })];
  const now = at(2026, 11, 26, 10);
  const w = m.weekProgress(rides, 150, now, { extraSec: 600 });
  assert.equal(w.minutes, 80);
  assert.deepEqual(w.days[3], { date: '2026-11-26', minutes: 10, done: true, today: true, future: false,
    workout: false });
  assert.deepEqual(w.days.map((d) => d.future), [false, false, false, false, true, true, true]);
  assert.equal(w.daysLeft, 4);
  assert.equal(w.remaining, 70);
  assert.equal(w.perDay, 18, 'ceil(70 / 4)');
  const met = m.weekProgress(rides, 60, now);
  assert.equal(met.met, true);
  assert.equal(met.remaining, 0);
  assert.equal(met.perDay, 0);
  assert.ok(met.pct > 100);
  assert.equal(m.weekProgress([], 150, at(2026, 11, 23, 9)).daysLeft, 7, 'Monday: 7 days left');
});

// ---- streaks ---------------------------------------------------------------------------------------------

test('streak: today has grace until midnight; a missed day breaks it', () => {
  const base = [ride(at(2026, 11, 23), { min: 20 }), ride(at(2026, 11, 24), { min: 20 }), ride(at(2026, 11, 25), { min: 20 })];
  let s = m.streak(base, at(2026, 11, 26, 23, 59));
  assert.equal(s.days, 3);
  assert.equal(s.todayCounted, false);
  s = m.streak(base, at(2026, 11, 27, 0, 1));
  assert.equal(s.days, 0, 'Thursday was missed');
  assert.equal(s.bestDays, 3);
  s = m.streak([...base, ride(at(2026, 11, 26, 8), { min: 5 }), ride(at(2026, 11, 26, 19), { min: 6 })], at(2026, 11, 26, 20));
  assert.equal(s.todayCounted, true, '5 + 6 minutes today ≥ 10');
  assert.equal(s.days, 4);
  s = m.streak([...base, ride(at(2026, 11, 26, 8), { min: 9 })], at(2026, 11, 26, 20));
  assert.equal(s.todayCounted, false, '9 minutes is not enough');
  assert.equal(s.days, 3);
  s = m.streak([...base, ride(at(2026, 11, 26, 8), { min: 40, demo: true })], at(2026, 11, 26, 20));
  assert.equal(s.todayCounted, false, 'demo rides never count');
  s = m.streak([...base, ride(at(2026, 11, 26, 21), { min: 40 })], at(2026, 11, 26, 20));
  assert.equal(s.todayCounted, false, 'rides after now are ignored');
});

test('streak: consecutive days across the DST change; best run kept', () => {
  const rides = [24, 25, 26].map((d) => ride(at(2026, 10, d, 12), { min: 15 }));
  rides.push(...[1, 2, 3, 4, 5].map((d) => ride(at(2026, 9, d, 12), { min: 15 })));
  const s = m.streak(rides, at(2026, 10, 26, 20));
  assert.equal(s.days, 3);
  assert.equal(s.bestDays, 5);
});

test('streak: goal weeks — the current week counts once met', () => {
  const rides = [
    ride(at(2026, 11, 3), { min: 50 }), // week of 2 Nov: 50 < 60, not met
    ride(at(2026, 11, 10), { min: 70 }), // week of 9 Nov: met
    ride(at(2026, 11, 17), { min: 30 }), ride(at(2026, 11, 19), { min: 30 }), // week of 16 Nov: 60, met
    ride(at(2026, 11, 24), { min: 40 }), // this week: 40 so far
    ride(at(2026, 10, 6), { min: 60 }), ride(at(2026, 10, 13), { min: 60 }), ride(at(2026, 10, 20), { min: 60 }),
  ];
  const now = at(2026, 11, 26, 12);
  let s = m.streak(rides, now, { weeklyMinutes: 60 });
  assert.equal(s.thisWeekMet, false);
  assert.equal(s.weeks, 2, 'grace: last week and the one before');
  assert.equal(s.bestWeeks, 3, 'three October weeks, across the DST change');
  s = m.streak([...rides, ride(at(2026, 11, 25), { min: 25 })], now, { weeklyMinutes: 60 });
  assert.equal(s.thisWeekMet, true);
  assert.equal(s.weeks, 3);
});

// ---- FTP ---------------------------------------------------------------------------------------------------

test('eftp: 0.95 × best 20-min power, last 90 days, demo excluded, ties keep the earlier ride', () => {
  const now = at(2026, 11, 26, 12);
  const old = ride(at(2026, 8, 28, 23, 59), { best: { 1200: 300 } }); // 90 days ago: outside the window
  const edge = ride(at(2026, 8, 29, 0, 1), { best: { 1200: 210 } }); // 89 days ago: inside
  const c = ride(at(2026, 11, 16), { best: { 1200: 240 } });
  const e = ride(at(2026, 11, 21), { best: { 1200: 240 } });
  const demo = ride(at(2026, 11, 22), { best: { 1200: 400 }, demo: true });
  const est = m.eftp([old, edge, c, e, demo], { now });
  assert.deepEqual(est, { watts: 228, best20: 240, rideId: c.id, date: c.startedAt });
  assert.equal(m.eftp([old, edge], { now }).rideId, edge.id);
  assert.equal(m.eftp([c, e], { now, days: 7 }).rideId, e.id);
  assert.equal(m.eftp([], { now }), null);
  assert.equal(m.eftp([ride(at(2026, 11, 20))], { now }), null, 'no 20-min effort');
});

test('suggestFtp: unset or provisional FTP, ≥ 3 % difference, dismissed value remembered', () => {
  const est = { watts: 228 };
  assert.equal(m.suggestFtp(est, { ftp: null }), 228);
  assert.equal(m.suggestFtp(est, { ftp: 220 }), 228);
  assert.equal(m.suggestFtp(est, { ftp: 225 }), null, 'within 3 %');
  assert.equal(m.suggestFtp(est, { ftp: 225, provisional: true }), 228, 'D1: provisional FTP');
  assert.equal(m.suggestFtp(est, { ftp: null, dismissedW: 230 }), null, 'dismissed (±3 %)');
  assert.equal(m.suggestFtp(est, { ftp: null, dismissedW: 250 }), 228);
  assert.equal(m.suggestFtp(null, { ftp: null }), null);
});

test('liveBests: null with fewer than 3 non-demo rides, else the best per window', () => {
  const two = [ride(at(2026, 11, 1), { best: { 60: 300 } }), ride(at(2026, 11, 2), { best: { 60: 320 } })];
  assert.equal(m.liveBests(two), null);
  assert.equal(m.liveBests([...two, ride(at(2026, 11, 3), { demo: true })]), null);
  assert.deepEqual(m.liveBests([...two, ride(at(2026, 11, 3), { best: { 60: 310, 300: 250 } })]),
    { 60: 320, 300: 250, 1200: null, 3600: null });
});

// ---- load --------------------------------------------------------------------------------------------------

test('rpeLoad and rideLoad: TSS first, else the effort rating', () => {
  assert.equal(m.rpeLoad(6, 3600), 36);
  assert.equal(m.rpeLoad(10, 1800), 50);
  assert.equal(m.rpeLoad(null, 3600), null);
  assert.equal(m.rpeLoad(6, null), null);
  assert.deepEqual(m.rideLoad(ride(at(2026, 11, 1), { tss: 55, rpe: 8 })), { load: 55, source: 'power' });
  assert.deepEqual(m.rideLoad(ride(at(2026, 11, 1), { min: 60, rpe: 6 })), { load: 36, source: 'rpe' });
  assert.equal(m.rideLoad(ride(at(2026, 11, 1))), null);
});

test('dailyLoad: sums per local day, skips demo and unrated rides', () => {
  const rides = [
    ride(at(2026, 11, 2, 8), { tss: 40 }),
    ride(at(2026, 11, 2, 19), { min: 60, rpe: 6, estimate: false }),
    ride(at(2026, 11, 3), { min: 60, rpe: 4 }),
    ride(at(2026, 11, 4), { tss: 300, demo: true }),
    ride(at(2026, 11, 5)),
  ];
  const daily = m.dailyLoad(rides);
  assert.deepEqual(daily.map(({ date, source, estimated }) => ({ date, source, estimated })), [
    { date: '2026-11-02', source: 'power', estimated: true },
    { date: '2026-11-03', source: 'rpe', estimated: false },
  ]);
  near(daily[0].load, 40 + 36, 1e-9, 'TSS + RPE load the same day');
  near(daily[1].load, 16, 1e-9);
});

test('BRIEF 4.14 #12: 100 TSS every day from zero → CTL 63.2 on day 42 (k = 1 − e^(−1/τ))', () => {
  const now = at(2026, 11, 26, 20);
  const rides = Array.from({ length: 42 }, (_, i) => ride(at(2026, 11, 26 - 41 + i, 9), { tss: 100 }));
  const series = m.trainingLoad(rides, 42, now);
  assert.equal(series.length, 42, 'one entry per calendar day, across the DST change');
  assert.equal(series[0].date, '2026-10-16');
  assert.equal(series[41].date, '2026-11-26');
  assert.equal(series[41].ctl.toFixed(1), '63.2');
  near(series[0].ctl, 2.3528, 1e-4, 'k42 = 0.023528');
  near(series[0].atl, 13.3122, 1e-4, 'k7 = 0.133122');
  assert.equal(series[0].tsb, 0);
  for (let i = 1; i < series.length; i += 1) {
    near(series[i].tsb, series[i - 1].ctl - series[i - 1].atl, 1e-12, 'TSB = yesterday\'s CTL − ATL');
    near(series[i].ramp, series[i].ctl - (i >= 7 ? series[i - 7].ctl : 0), 1e-12, 'ramp = CTL − CTL 7 days ago');
  }
  const long = m.trainingLoad(rides, 90, now);
  assert.equal(long.length, 90);
  assert.equal(long[0].ctl, 0);
  assert.equal(long[89].ctl.toFixed(1), '63.2');
  assert.equal(m.trainingLoad(rides, 7, now)[6].ctl.toFixed(1), '63.2', 'history before the window counts');
  assert.equal(m.trainingLoad([], 3, now).length, 3);
});

test('formLabel edges (judged on the whole number shown)', () => {
  // −10.5 shows as "−11" (format.fmtSigned rounds halves away from zero), so it reads "building".
  const cases = [[6, 'fresh'], [5.5, 'fresh'], [5.4, 'balanced'], [5, 'balanced'], [0, 'balanced'], [-10, 'balanced'],
    [-10.4, 'balanced'], [-10.5, 'building'], [-10.6, 'building'], [-11, 'building'], [-30, 'building'],
    [-30.5, 'overreaching'], [-30.6, 'overreaching'], [-31, 'overreaching']];
  for (const [tsb, want] of cases) assert.equal(m.formLabel(tsb), want, `tsb ${tsb}`);
  assert.equal(m.formLabel(null), null);
});

// ---- totals ------------------------------------------------------------------------------------------------

test('periodTotals and rideTotals: contiguous weeks, zone minutes, demo excluded', () => {
  const rides = [
    ride(at(2026, 11, 10), { min: 30, km: 12, zoneSecs: [600, 1200, 0, 0, 0, 0, 0] }),
    ride(at(2026, 11, 24), { min: 20, km: 8, zoneSecs: null, tss: 20 }),
    ride(at(2026, 11, 25), { min: 40, km: 16, zoneSecs: [0, 1800, 600, 0, 0, 0, 0], tss: 45 }),
    ride(at(2026, 11, 25, 20), { min: 99, demo: true }),
    ride(at(2026, 10, 7), { min: 10, km: 4 }),
  ];
  const weeks = m.periodTotals(rides, 'week', { now: at(2026, 11, 26), count: 3 });
  assert.deepEqual(weeks.map((w) => w.key), ['2026-11-09', '2026-11-16', '2026-11-23']);
  assert.deepEqual(weeks.map((w) => w.rides), [1, 0, 2]);
  assert.equal(weeks[2].seconds, 3600);
  assert.equal(weeks[2].distance, 24000);
  assert.equal(weeks[2].tss, 65);
  assert.deepEqual(weeks[2].zoneSecs, [0, 1800, 600, 0, 0, 0, 0]);
  assert.equal(weeks[2].noZoneSecs, 1200);
  assert.equal(weeks[1].start, at(2026, 11, 16, 0));
  const months = m.periodTotals(rides, 'month');
  assert.deepEqual(months.map((x) => [x.key, x.rides]), [['2026-10-01', 1], ['2026-11-01', 3]]);
  const all = m.rideTotals(rides);
  assert.equal(all.rides, 4);
  assert.equal(all.seconds, 100 * 60);
  assert.equal(m.rideTotals(rides, { from: at(2026, 11, 23, 0), to: at(2026, 11, 30, 0) }).rides, 2);
});

// ---- records -----------------------------------------------------------------------------------------------

test('records: best per window (W and W/kg), ties keep the earlier ride, demo excluded, scopes', () => {
  const now = at(2026, 11, 26, 12);
  const a = ride(at(2025, 6, 1), { min: 90, km: 40, kj: 900, tss: 120, weightKg: 80,
    best: { 5: 600, 60: 350, 300: 280, 1200: 250, 3600: 220 } });
  const b = ride(at(2026, 3, 10), { min: 60, km: 30, kj: 700, tss: 80, best: { 5: 650, 60: 340, 300: 280, 1200: 250.3 } });
  const c = ride(at(2026, 11, 1), { min: 45, km: 20, kj: 500, best: { 5: 620, 60: 360, 300: 270, 1200: 240 } });
  const demo = ride(at(2026, 11, 20), { min: 200, km: 100, kj: 3000, tss: 500, demo: true,
    best: { 5: 999, 60: 999, 300: 999, 1200: 999, 3600: 999 } });
  const all = m.records([demo, c, b, a], { now });
  assert.deepEqual(all.power[5], { watts: 650, wkg: 650 / 75, rideId: b.id, date: b.startedAt });
  assert.equal(all.power[60].rideId, c.id);
  assert.equal(all.power[300].rideId, a.id, 'tie: the earlier ride keeps it');
  assert.equal(all.power[1200].rideId, a.id, '250.3 shows as 250: still a tie');
  assert.deepEqual(all.power[3600], { watts: 220, wkg: 220 / 80, rideId: a.id, date: a.startedAt });
  assert.deepEqual(all.longestRide, { sec: 5400, rideId: a.id, date: a.startedAt });
  assert.deepEqual(all.farthestRide, { m: 40000, rideId: a.id, date: a.startedAt });
  assert.deepEqual(all.mostKj, { kj: 900, rideId: a.id, date: a.startedAt });
  assert.deepEqual(all.highestLoad, { load: 120, rideId: a.id, date: a.startedAt });
  assert.deepEqual(all.longestStreak, { days: 1, endDate: '2025-06-01' });
  const year = m.records([a, b, c, demo], { scope: 'year', now });
  assert.equal(year.power[300].rideId, b.id);
  assert.equal(year.power[3600], null);
  assert.equal(year.longestRide.rideId, b.id);
  const recent = m.records([a, b, c, demo], { scope: '90d', now });
  assert.equal(recent.power[5].rideId, c.id);
  assert.equal(recent.highestLoad, null);
  const empty = m.records([demo], { now });
  assert.deepEqual(Object.values(empty.power), [null, null, null, null, null]);
  assert.equal(empty.longestRide, null);
  assert.equal(empty.longestStreak, null);
});

test('records: longest ride streak with its end date', () => {
  const rides = [ride(at(2026, 11, 2), { min: 15 }), ride(at(2026, 11, 3), { min: 15 }), ride(at(2026, 11, 4), { min: 15 }),
    ride(at(2026, 11, 10), { min: 15 }), ride(at(2026, 11, 11), { min: 15 }), ride(at(2026, 11, 12), { min: 15 })];
  assert.deepEqual(m.records(rides, { now: at(2026, 11, 26) }).longestStreak, { days: 3, endDate: '2026-11-04' });
});

test('effortRanks: PR / 2nd / 3rd vs earlier non-demo rides; ties rank behind', () => {
  const earlier = [ride(at(2026, 11, 1), { best: { 300: 250 } }), ride(at(2026, 11, 2), { best: { 300: 260 } }),
    ride(at(2026, 11, 3), { best: { 300: 240 } }), ride(at(2026, 11, 4), { best: { 300: 999 }, demo: true })];
  const rank = (w) => m.effortRanks(ride(at(2026, 11, 5), { best: { 300: w, 60: 300 }, weightKg: 80 }), earlier);
  assert.deepEqual(rank(270)[300], { watts: 270, wkg: 270 / 80, rank: 1, best: 260, delta: 10 });
  assert.equal(rank(255)[300].rank, 2);
  assert.equal(rank(255)[300].delta, -5);
  assert.equal(rank(250)[300].rank, 3, 'tie with an earlier ride ranks behind it');
  assert.equal(rank(200)[300].rank, null);
  assert.equal(rank(270)[60].rank, null, 'no earlier ride covered the window');
  assert.equal(rank(270)[60].best, null);
  assert.equal(rank(270)[5], null);
});

// ---- achievements and celebration ----------------------------------------------------------------------

test('achievements: priority order PRs → goal → week → streak, with values', () => {
  const prev = [
    ride(at(2026, 11, 23), { min: 60, km: 30, best: { 5: 500, 60: 300, 300: 250, 1200: 220, 3600: 200 } }),
    ride(at(2026, 11, 24), { min: 20, km: 8, best: { 5: 480, 60: 290, 300: 240, 1200: 210 } }),
  ];
  const r = ride(at(2026, 11, 25), { min: 75, km: 35, goal: { type: 'time', value: 3600, zone: null },
    best: { 5: 510, 60: 310, 300: 260, 1200: 230, 3600: 205 } });
  const list = m.achievements(r, prev, { goals: { weeklyMinutes: 150 } }, { now: at(2026, 11, 25, 20) });
  assert.deepEqual(list.map((a) => `${a.type}:${a.key}`), [
    'pr:power3600', 'pr:power1200', 'pr:power300', 'pr:longestRide', 'pr:farthestRide', 'pr:power60', 'pr:power5',
    'goal:time', 'week:week', 'streak:days',
  ]);
  assert.deepEqual(list[0], { type: 'pr', key: 'power3600', value: 205, prev: 200, delta: 5, rank: 1 });
  assert.deepEqual(list[3], { type: 'pr', key: 'longestRide', value: 4500, prev: 3600, delta: 900, rank: 1 });
  assert.deepEqual(list[4], { type: 'pr', key: 'farthestRide', value: 35000, prev: 30000, delta: 5000, rank: 1 });
  assert.deepEqual(list[7], { type: 'goal', key: 'time', value: 3600, prev: null, delta: 900, rank: null, zone: null,
    onTargetSec: null });
  assert.deepEqual(list[8], { type: 'week', key: 'week', value: 155, prev: 80, delta: 75, rank: null, goal: 150,
    spareDays: 4 });
  assert.deepEqual(list[9], { type: 'streak', key: 'days', value: 3, prev: 2, delta: 1, rank: null, best: 3 });
});

test('achievements: PR rules — earlier ride must cover the window, strictly greater, demo ignored', () => {
  const first = ride(at(2026, 11, 2), { min: 30, km: 10, best: { 5: 500, 60: 300, 300: 250, 1200: 220 } });
  const r = ride(at(2026, 11, 9), { min: 30, km: 10, best: { 5: 500.4, 60: 299, 300: 250, 1200: 221, 3600: 210 } });
  const list = m.achievements(r, [first], { goals: { weeklyMinutes: 600 } });
  assert.deepEqual(list.map((a) => a.key), ['power1200'], 'no 60-min cover, ties and rounding ties are not PRs');
  const demoOnly = m.achievements(r, [{ ...first, source: 'sim' }], { goals: { weeklyMinutes: 600 } });
  assert.deepEqual(demoOnly, [], 'demo history gives no PR baseline');
  const later = m.achievements(first, [r], { goals: { weeklyMinutes: 600 } });
  assert.deepEqual(later, [], 'later rides are not "earlier"');
  assert.deepEqual(m.achievements({ ...r, source: 'sim' }, [first], { goals: { weeklyMinutes: 30 } }), [], 'demo ride');
});

test('achievements: zone goal, unmet goal and goal-week streak milestone', () => {
  const lastWeek = ride(at(2026, 11, 17), { min: 70 });
  const zoneRide = ride(at(2026, 11, 25), { min: 31, goal: { type: 'zone', value: 1800, zone: 3 }, onTargetSec: 1500 });
  const list = m.achievements(zoneRide, [lastWeek], { goals: { weeklyMinutes: 30 } });
  const goal = list.find((a) => a.type === 'goal');
  assert.deepEqual(goal, { type: 'goal', key: 'zone', value: 1800, prev: null, delta: 60, rank: null, zone: 3,
    onTargetSec: 1500 });
  assert.ok(list.some((a) => a.type === 'week'));
  assert.deepEqual(list.find((a) => a.type === 'streak' && a.key === 'weeks'),
    { type: 'streak', key: 'weeks', value: 2, prev: 1, delta: 1, rank: null, best: 2 });
  const short = ride(at(2026, 11, 25), { min: 20, goal: { type: 'time', value: 1800, zone: null } });
  assert.equal(m.achievements(short, [], { goals: { weeklyMinutes: 150 } }).length, 0);
});

test('celebration: one header, first match pr > goal > week > streak; demo is plain', () => {
  const pr60 = { type: 'pr', key: 'power60', value: 1, prev: 0, delta: 1, rank: 1 };
  const pr1200 = { type: 'pr', key: 'power1200', value: 1, prev: 0, delta: 1, rank: 1 };
  const goal = { type: 'goal', key: 'time' };
  const week = { type: 'week', key: 'week' };
  const streakA = { type: 'streak', key: 'days' };
  assert.deepEqual(m.celebration([goal, pr60, pr1200]), { level: 'pr', achievement: pr1200 });
  assert.deepEqual(m.celebration([week, goal]), { level: 'goal', achievement: goal });
  assert.deepEqual(m.celebration([streakA, week]), { level: 'week', achievement: week });
  assert.deepEqual(m.celebration([streakA]), { level: 'streak', achievement: streakA });
  assert.deepEqual(m.celebration([]), { level: 'plain', achievement: null });
  assert.deepEqual(m.celebration(null), { level: 'plain', achievement: null });
  assert.deepEqual(m.celebration([pr60], { isDemo: true }), { level: 'plain', achievement: null });
});

// ---- insights ------------------------------------------------------------------------------------------

const summary = (o = {}) => ({ movingSec: 1800, avgPower: 150, ftp: 200, load: 60, tss: 60,
  powerZoneSecs: [0, 1200, 600, 0, 0, 0, 0], best: { power: { 60: 200, 300: 180 } }, ...o });

test('insights: title codes in priority order', () => {
  assert.equal(m.insights(summary(), { isDemo: true, isFirst: true, hasPr: true }).title, 'demo');
  assert.equal(m.insights(summary(), { isFirst: true, hasPr: true }).title, 'good-start');
  assert.equal(m.insights(summary(), { hasPr: true }).title, 'strong');
  assert.equal(m.insights(summary({ load: 100 })).title, 'strong');
  assert.equal(m.insights(summary({ load: 24 })).title, 'easy');
  assert.equal(m.insights(summary({ movingSec: 899 })).title, 'easy');
  assert.equal(m.insights(summary({ load: null, tss: null, movingSec: 600 })).title, 'easy');
  assert.equal(m.insights(summary({ load: null, tss: null })).title, 'nice', 'unknown load skips the load tests');
  assert.equal(m.insights(summary()).title, 'nice');
});

test('insights: dominant zones, push, recovery, fallbacks and the week', () => {
  assert.deepEqual(m.insights(summary()).zones, [2, 3]);
  assert.deepEqual(m.insights(summary({ powerZoneSecs: [0, 0, 1800, 100, 0, 0, 0] })).zones, [3], '≥ 70 %: one zone');
  assert.deepEqual(m.insights(summary({ powerZoneSecs: [500, 450, 50, 0, 0, 0, 0] })).zones, [1, 2], 'by time');
  assert.deepEqual(m.insights(summary({ powerZoneSecs: [95, 5, 0, 0, 0, 0, 0] })).zones, [1]);
  assert.equal(m.insights(summary({ best: { power: { 300: 210, 60: 300 } } })).push, '5min', '210 ≥ 1.05 × 200');
  assert.equal(m.insights(summary({ best: { power: { 300: 209, 60: 240 } } })).push, '1min', '240 ≥ 1.20 × 200');
  assert.equal(m.insights(summary({ best: { power: { 300: 209, 60: 239 } } })).push, null);
  const rec = (load) => m.insights(summary({ load })).recovery;
  assert.deepEqual([24, 25, 149, 150, 300, 301].map(rec), ['easy', 'fresh', 'fresh', 'tomorrow', 'tomorrow', 'rest']);
  assert.equal(m.insights(summary({ load: null, tss: null })).recovery, null);
  const noPower = m.insights(summary({ avgPower: null, powerZoneSecs: null }));
  assert.equal(noPower.fallback, 'no-power');
  assert.equal(noPower.zones, null);
  const noFtp = m.insights(summary({ ftp: null, powerZoneSecs: null }));
  assert.equal(noFtp.fallback, 'no-ftp');
  assert.equal(noFtp.push, null);
  assert.equal(m.insights(summary(), { ftp: 300 }).push, null, 'explicit FTP wins over summary.ftp');
  const week = m.weekProgress([], 150, at(2026, 11, 26, 10), { extraSec: 1800 });
  assert.deepEqual(m.insights(summary(), { week }).week, { minutes: 30, goal: 150, met: false, remaining: 120 });
  assert.equal(m.insights(summary()).week, null);
  assert.equal(m.insights(null).title, 'easy', 'no summary → defaults, no throw');
});

test('insights: a short or low-load ride at Tempo or harder never reads as easy', () => {
  // 15 min at threshold: training load 20, yet "Easy does it. … An easy spin" would contradict "Mostly Threshold"
  const sharp = summary({ movingSec: 900, load: 20, tss: 20, intensity: 0.91, powerZoneSecs: [0, 0, 0, 900, 0, 0, 0] });
  assert.equal(m.insights(sharp).title, 'nice');
  assert.equal(m.insights(sharp).recovery, 'fresh');
  assert.equal(m.insights(summary({ movingSec: 600, load: 15, tss: 15, intensity: 0.95 })).title, 'nice', '10 min hard');
  // easy rides stay easy, and unknown intensity keeps the load-only rule
  const easy = summary({ movingSec: 900, load: 9, tss: 9, intensity: 0.6 });
  assert.deepEqual([m.insights(easy).title, m.insights(easy).recovery], ['easy', 'easy']);
  assert.deepEqual([m.insights(summary({ load: 20, tss: 20 })).title, m.insights(summary({ load: 20, tss: 20 })).recovery],
    ['easy', 'easy']);
  // judged on the intensity as shown with two decimals: 0.75 is Endurance, 0.76 is Tempo
  const short = (intensity) => m.insights(summary({ movingSec: 600, load: 12, tss: 12, intensity }));
  assert.deepEqual([0.749, 0.75, 0.758, 0.76, 1.2].map((v) => short(v).title), ['easy', 'easy', 'nice', 'nice', 'nice']);
  assert.deepEqual([0.75, 0.76].map((v) => short(v).recovery), ['easy', 'fresh']);
  assert.equal(short(0).title, 'easy', 'zero or missing intensity is unknown, not hard');
  // the higher titles still win
  assert.equal(m.insights(summary({ load: 120, tss: 120, intensity: 0.5 })).title, 'strong');
  assert.equal(m.insights(summary({ movingSec: 600, load: 12, intensity: 0.9 }), { hasPr: true }).title, 'strong');
  assert.equal(m.insights(summary({ movingSec: 600, load: 12, intensity: 0.9 }), { isFirst: true }).title, 'good-start');
});

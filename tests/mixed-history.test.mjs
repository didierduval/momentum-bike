// The counting policy on mixed histories (2.0 H4; PLAN §3.10, ARCHITECTURE §10 D32, D38, UX §7.38): every number of
// the §3.10 table, computed by the pure aggregators that apply js/core/activity.js inside, on histories that mix rides,
// strength workouts (counted ones and a two-set one), timed cardio, a newer app's kind, demo records and sessions —
// with DST weeks real (time zone pinned to Paris before the modules load). Weekly minutes = rides' moving time +
// workouts' work time (R2 = c); a counted workout keeps the day streak; time, calories and load count every kind; ride
// counts, distance, power, records, races, plans, exports and recalculation count rides only; demo
// records count nowhere; an unknown kind only in the all-kinds rows. Run: npm test.
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.TZ = 'Europe/Paris';
const M = await import('../js/ride/metrics.js');
const A = await import('../js/core/activity.js');
const B = await import('../js/ride/badges.js');
const Y = await import('../js/ride/year-review.js');
const C = await import('../js/ride/coach.js');
const G = await import('../js/ride/ghost.js');
const CH = await import('../js/core/challenge.js');
const P = await import('../js/core/plans.js');
const W = await import('../js/core/workouts.js');
const HC = await import('../js/ui/home-cards.js');
const EX = await import('../js/data/export.js');
const YV = await import('../js/ui/views/year.js');
const TP = await import('../js/ui/training-plan.js');
const RACE = await import('../js/ui/race.js');
const { Emitter } = await import('../js/core/emitter.js');
const { mergeSettings, patchSettings } = await import('../js/core/settings.js');
const { t } = await import('../js/ui/strings.js');

const at = (y, mo, d, h = 18, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
const DAY = 86_400_000;
const flush = () => new Promise((r) => setTimeout(r, 0));

// ---- the records --------------------------------------------------------------------------------------------------

let seq = 0;

/** A ride as rides.list() returns it (no kind: every 1.x record). */
function ride(start, { min = 30, km = 10, kcal = 300, tss = null, rpe = null, demo = false, zones = null, best = {},
  goal = null, hr = null } = {}) {
  seq += 1;
  return {
    id: `r${seq}`, startedAt: start, endedAt: start + min * 60_000, source: demo ? 'sim' : 'bike', rpe, goal,
    sources: { power: 'estimate', speed: 'bike', kcal: 'power', hr: null, level: 'manual' },
    summary: { movingSec: min * 60, elapsedSec: min * 60, distanceM: km === null ? null : km * 1000, kcal, kj: min * 10,
      tss, load: tss, loadSource: tss === null ? null : 'power', avgHr: hr, powerZoneSecs: zones, weightKg: 78,
      best: { power: { 5: null, 60: null, 300: null, 1200: null, 3600: null, ...best } } },
    laps: [], schema: 2,
  };
}

/** A strength record (PLAN §3.1): `sets` done sets (+ partial and skipped ones), active and work minutes. */
function workout(start, { active = 25, work = 8, sets = 6, partial = 0, skipped = 0, reps, kcal = 120, load = 30,
  loadSource = 'est', rpe = null, demo = false, volumeKg = null, ex = 'push-up', combo = null, hr = null,
  summary = {} } = {}) {
  seq += 1;
  const list = [
    ...Array.from({ length: sets }, () => ({ ex, status: 'done', reps: 10, sec: null })),
    ...Array.from({ length: partial }, () => ({ ex, status: 'partial', reps: 4, sec: null })),
    ...Array.from({ length: skipped }, () => ({ ex, status: 'skipped', reps: null, sec: null })),
  ].map((s, i) => ({ i, ...s }));
  return {
    id: `s${seq}`, kind: 'strength', schema: 3, startedAt: start, endedAt: start + active * 60_000, name: null,
    source: demo ? 'sim' : 'timer', rpe, combo, goal: null, sources: { hr: hr ? 'strap' : null, kcal: hr ? 'hr' : 'met' },
    summary: { elapsedSec: active * 60, movingSec: active * 60, pausedSec: 0, workSec: work * 60,
      restSec: (active - work) * 60, sets: sets + partial, reps: reps === undefined ? sets * 10 + partial * 4 : reps,
      volumeKg, kcal, avgHr: hr, maxHr: hr, load, loadSource, weightKg: 78, distanceM: null, ...summary },
    strength: { v: 1, workout: { id: 'st-full-body', exercises: [] }, sets: list },
    laps: [], achievements: [],
  };
}

/** Timed cardio (2.4's kind): all work. */
const cardio = (start, { min = 15, kcal = 140, load = 18 } = {}) => {
  seq += 1;
  return { id: `c${seq}`, kind: 'cardio', schema: 3, startedAt: start, source: 'timer',
    summary: { movingSec: min * 60, kcal, load, loadSource: 'est', distanceM: null }, laps: [] };
};

/** A newer app's kind: only its summary's movingSec, kcal and load mean anything here. */
const rowing = (start, { min = 20, kcal = 90, load = 15, km = 4, best = {} } = {}) => {
  seq += 1;
  return { id: `x${seq}`, kind: 'rowing', schema: 4, startedAt: start, source: 'rower', laps: [],
    summary: { movingSec: min * 60, kcal, load, distanceM: km * 1000, kj: 400, tss: 50,
      best: { power: { 5: 900, 60: 600, 300: 500, 1200: 450, 3600: 400, ...best } } } };
};

test('the time zone is pinned to Paris: the DST weeks of 2026 are real', () => {
  assert.equal(new Date(2026, 9, 24, 12).getTimezoneOffset(), -120, 'summer time until Sunday 25 October');
  assert.equal(new Date(2026, 9, 25, 12).getTimezoneOffset(), -60);
  assert.equal(new Date(2026, 2, 28, 12).getTimezoneOffset(), -60);
  assert.equal(new Date(2026, 2, 29, 12).getTimezoneOffset(), -120, 'summer time from Sunday 29 March');
});

// ---- weekly minutes ---------------------------------------------------------------------------------------------------

/** Week of Monday 23 November 2026, seen on Thursday 26 November at 20:00. */
function mixedWeek() {
  return [
    ride(at(2026, 11, 23, 7), { min: 30 }),                                   // Mon: 30 min
    workout(at(2026, 11, 24, 18), { active: 25, work: 8 }),                    // Tue: a counted workout, 8 min of work
    workout(at(2026, 11, 24, 20), { active: 40, work: 20, demo: true }),        // demo: nothing
    rowing(at(2026, 11, 24, 21), { min: 20 }),                                  // a newer kind: not in the goal
    workout(at(2026, 11, 25, 7), { active: 10, work: 4, sets: 2 }),             // Wed: two sets, 4 min of work…
    ride(at(2026, 11, 25, 19), { min: 6 }),                                      // … + a 6-min ride: 10 min, a done day
    cardio(at(2026, 11, 26, 8), { min: 15 }),                                    // Thu: timed cardio, all work
    ride(at(2026, 11, 26, 9), { min: 40, demo: true }),                          // demo ride: nothing
    ride(at(2026, 11, 16, 18), { min: 90 }),                                     // last week
  ];
}
const THU = at(2026, 11, 26, 20);

test('weekly minutes (week card, ring, Progress goal, History bars, recap): rides\' moving + workouts\' work time', () => {
  const w = M.weekProgress(mixedWeek(), 150, THU);
  assert.equal(w.minutes, 30 + 8 + 4 + 6 + 15, 'rests, demo records and the newer kind never count');
  assert.deepEqual(w.days.map((d) => d.minutes), [30, 8, 10, 15, 0, 0, 0]);
  assert.deepEqual(w.days.map((d) => d.done), [true, true, true, true, false, false, false],
    'Tuesday: 8 min, but a counted workout keeps the day (the day-streak rule)');
  assert.deepEqual(w.days.map((d) => d.workout), [false, true, false, false, false, false, false],
    'the day strip\'s mark: a counted workout (the two-set one is not)');
  assert.equal(w.remaining, 150 - 63);
  // the live ring adds the ride in progress today (ride-live.js: no edit there)
  assert.equal(M.weekProgress(mixedWeek(), 150, THU, { extraSec: 600 }).minutes, 73);
  // the other answers to R2 (activity.WEEKLY_RULES)
  const active = M.weekProgress(mixedWeek(), 150, THU, { rule: 'active' });
  assert.equal(active.minutes, 30 + 25 + 10 + 6 + 15, '(a) a workout\'s active time');
  const rides = M.weekProgress(mixedWeek(), 150, THU, { rule: 'rides' });
  assert.equal(rides.minutes, 30 + 6, '(b) rides only: no workout, no cardio');
  assert.deepEqual(rides.days.map((d) => d.done), [true, false, false, false, false, false, false]);
  // what the policy module says, record by record
  assert.equal(mixedWeek().reduce((s, r) => s + A.goalSec(r), 0), 30 * 60 + 8 * 60 + 4 * 60 + 6 * 60 + 15 * 60 + 90 * 60);
});

test('weekly minutes across the DST weeks: a ride and a workout keep to their local days and weeks', () => {
  const autumn = [ride(at(2026, 10, 19, 7), { min: 20 }), workout(at(2026, 10, 25, 2, 30), { work: 9 }),
    workout(at(2026, 10, 25, 23, 30), { work: 7 }), ride(at(2026, 10, 26, 0, 15), { min: 50 })];
  const w = M.weekProgress(autumn, 150, at(2026, 10, 25, 12));
  assert.equal(w.minutes, 20 + 9 + 7, 'the 25-hour Sunday: both workouts in its week, Monday\'s ride in the next');
  assert.equal(w.days[6].date, '2026-10-25');
  assert.equal(w.days[6].minutes, 16);
  assert.equal(M.weekProgress(autumn, 150, at(2026, 10, 26, 12)).minutes, 50);
  const spring = [workout(at(2026, 3, 29, 1, 30), { work: 12 }), workout(at(2026, 3, 29, 3, 30), { work: 5, sets: 1 }),
    ride(at(2026, 3, 30, 0, 5), { min: 30 })];
  const s = M.weekProgress(spring, 150, at(2026, 3, 29, 18));
  assert.equal(s.days[6].date, '2026-03-29');
  assert.equal(s.days[6].minutes, 17, 'the 23-hour Sunday keeps both, before and after 02:00');
  assert.equal(s.minutes, 17);
  const keys = M.periodTotals([...autumn, ...spring], 'week').map((x) => x.key);
  assert.deepEqual(keys, ['2026-03-23', '2026-03-30', '2026-10-19', '2026-10-26']);
});

test('the week achievement: a workout can complete the weekly goal; a ride counts the workouts before it', () => {
  const prev = [ride(at(2026, 11, 23, 7), { min: 100 }), workout(at(2026, 11, 24, 18), { work: 45 })];
  const w = workout(at(2026, 11, 25, 18), { work: 10 });
  const list = M.achievements(w, prev, { goals: { weeklyMinutes: 150 } });
  assert.deepEqual(list.filter((a) => a.type === 'week'), [{ type: 'week', key: 'week', value: 155, prev: 145,
    delta: 10, rank: null, goal: 150, spareDays: 4 }]);
  assert.ok(list.every((a) => a.type === 'week' || a.type === 'streak'), 'a workout gets no ride PR, no ride goal');
  const r = ride(at(2026, 11, 25, 19), { min: 10 });
  assert.equal(M.achievements(r, prev, { goals: { weeklyMinutes: 150 } }).find((a) => a.type === 'week')?.value, 155);
  assert.deepEqual(M.achievements(r, prev, { goals: { weeklyMinutes: 150 } }, { rule: 'rides' })
    .filter((a) => a.type === 'week'), [], 'under (b) the workouts before it add nothing: 110 of 150');
  assert.deepEqual(M.achievements({ ...w, source: 'sim' }, prev, { goals: { weeklyMinutes: 150 } }), []);
  assert.deepEqual(M.achievements(rowing(at(2026, 11, 25, 18)), prev, { goals: { weeklyMinutes: 150 } })
    .filter((a) => a.type === 'week'), [], 'a newer kind adds nothing to the week');
});

test('the Monday recap: the weekly minutes, every kind\'s time and distance, the rides and the counted workouts', () => {
  const now = at(2026, 11, 30, 8);   // Monday: the recap is about 23–29 November
  const r = HC.lastWeekRecap(mixedWeek(), { now, weeklyMinutes: 150 });
  assert.equal(r.week, '2026-11-23');
  assert.equal(r.minutes, M.weekProgress(mixedWeek(), 150, at(2026, 11, 25, 12)).minutes);
  assert.equal(r.minutes, 63);
  assert.deepEqual([r.rides, r.workouts], [2, 1], 'demo records never; the two-set workout is no "workout"');
  assert.equal(r.movingSec, (30 + 25 + 20 + 10 + 6 + 15) * 60, 'time: every kind\'s active time');
  assert.equal(r.distanceM, 24_000, '4.0.1 (D63): every kind\'s distance, the newer kind\'s 4 km too (the rides\' 20 km until then)');
  assert.equal(r.prevMinutes, 90);
  // 4.0.1: with another kind in the week, every activity is counted, as its kilometres are
  assert.equal(HC.recapCopy(r).totals, '6 activities · 1 h 46 min · 24.0 km');
  // 2.0 H10: the counted workouts beside the rides (History's mixed week header, PLAN §9)
  const known = HC.lastWeekRecap(mixedWeek().filter((x) => ['ride', 'strength'].includes(x.kind ?? 'ride')), { now, weeklyMinutes: 150 });
  assert.equal(HC.recapCopy(known).totals, '2 rides · 1 workout · 1 h 11 min · 20.0 km');
  // a week of workouts only has a recap too: its workouts and time
  const only = HC.lastWeekRecap([workout(at(2026, 11, 24, 18), { active: 30, work: 12, hr: 118 }),
    ride(at(2026, 11, 10, 18))], { now, weeklyMinutes: 150 });
  assert.deepEqual([only.rides, only.workouts, only.minutes, only.movingSec, only.avgHr], [0, 1, 12, 1800, 118]);
  assert.deepEqual(HC.recapCopy(only), { title: 'Last week · 23–29 Nov', goal: '12 of 150 min', met: false,
    totals: '1 workout · 30 min · avg 118 bpm', coach: HC.recapCopy(only).coach });
  assert.equal(HC.lastWeekRecap([rowing(at(2026, 11, 24, 18)), workout(at(2026, 11, 24, 9), { demo: true })], { now }),
    null, 'nothing that counts toward the weekly minutes: no recap');
  assert.equal(HC.lastWeekRecap([workout(at(2026, 11, 25, 7), { work: 4, sets: 2 })], { now })?.minutes, 4,
    'a short workout\'s work time still makes a recap');
});

// ---- day streak, goal streak, longest streak, streak badges, the year's streak ----------------------------------------

test('the day streak: rides\' moving and workouts\' work time summed per day (≥ 10 min), or a counted workout', () => {
  const list = [
    ride(at(2026, 11, 20, 18), { min: 12 }),                        // Fri: a ride
    workout(at(2026, 11, 21, 9), { work: 5 }),                        // Sat: a counted workout of 5 min
    workout(at(2026, 11, 22, 9), { work: 5, sets: 2 }),              // Sun: 2 sets (5 min) + a 5-min ride = 10 min
    ride(at(2026, 11, 22, 18), { min: 5 }),
    workout(at(2026, 11, 23, 9), { work: 9, sets: 2 }),              // Mon: 9 min only: no day
    rowing(at(2026, 11, 23, 10), { min: 60 }),                       //      a newer kind never makes one
    workout(at(2026, 11, 24, 9), { demo: true }),                    // Tue: demo: no day
    workout(at(2026, 11, 25, 9), { work: 3, sets: 1, partial: 2 }), // Wed: 1 done + 2 partial sets: counted
    workout(at(2026, 11, 26, 9), { work: 20, sets: 0, partial: 0, skipped: 6 }),   // Thu: 20 min of work, all skipped
  ];
  const s = M.streak(list, at(2026, 11, 26, 20));
  assert.equal(s.todayCounted, true, 'Thursday: 20 min of work time (no done set, but the minutes count)');
  assert.equal(s.days, 2, 'Wednesday and Thursday; Monday broke it');
  assert.equal(s.bestDays, 3, 'Friday to Sunday');
  assert.equal(s.withWorkouts, true);
  assert.deepEqual([...A.streakDayKeys(list, { now: at(2026, 11, 26, 20) })].sort(),
    ['2026-11-20', '2026-11-21', '2026-11-22', '2026-11-25', '2026-11-26']);
  assert.equal(M.records(list, { now: at(2026, 11, 26, 20) }).longestStreak.days, 3);
  // (b) rides only: the 1.x ride streak
  const b = M.streak(list, at(2026, 11, 26, 20), { rule: 'rides' });
  assert.deepEqual([b.days, b.bestDays, b.withWorkouts], [0, 1, false]);
  // (a) active time: Monday's 2-set workout (25 min active) makes its day; Tuesday's demo still breaks the run
  const a = M.streak(list, at(2026, 11, 26, 20), { rule: 'active' });
  assert.deepEqual([a.days, a.bestDays], [2, 4]);
  assert.equal(M.streak([ride(at(2026, 11, 26, 9))], at(2026, 11, 26, 20)).withWorkouts, false, 'no workout yet');
  assert.equal(M.streak([workout(at(2026, 11, 26, 9), { demo: true })], at(2026, 11, 26, 20)).withWorkouts, false);
});

test('the day streak across the DST changes, a workout on each 23- and 25-hour Sunday', () => {
  const autumn = [24, 25, 26].map((d) => workout(at(2026, 10, d, d === 25 ? 2 : 9, 30)));
  autumn.push(ride(at(2026, 10, 23, 23, 50), { min: 15 }));
  assert.equal(M.streak(autumn, at(2026, 10, 26, 20)).days, 4, '23–26 October');
  const spring = [ride(at(2026, 3, 28, 23, 55), { min: 10 }), workout(at(2026, 3, 29, 3, 0)), workout(at(2026, 3, 30, 0, 1))];
  assert.equal(M.streak(spring, at(2026, 3, 30, 12)).days, 3, '28–30 March');
  assert.equal(M.records(spring, { now: at(2026, 3, 30, 12) }).longestStreak.endDate, '2026-03-30');
});

test('the goal streak follows the weekly minutes: workouts\' work time fills a week, a demo or a newer kind never', () => {
  const list = [
    ride(at(2026, 11, 2, 18), { min: 40 }), workout(at(2026, 11, 4, 18), { work: 25 }),     // 65: met (60)
    ride(at(2026, 11, 10, 18), { min: 30 }), workout(at(2026, 11, 12, 18), { work: 35 }),   // 65: met
    ride(at(2026, 11, 17, 18), { min: 30 }), rowing(at(2026, 11, 18, 18), { min: 90 }),
    workout(at(2026, 11, 19, 18), { work: 90, demo: true }),                                  // 30: not met
  ];
  const s = M.streak(list, at(2026, 11, 19, 20), { weeklyMinutes: 60 });
  assert.equal(s.thisWeekMet, false);
  assert.equal(s.weeks, 2);
  assert.equal(s.bestWeeks, 2);
  assert.equal(M.streak(list, at(2026, 11, 19, 20), { weeklyMinutes: 60, rule: 'rides' }).bestWeeks, 0);
});

/** A random mixed history over ~120 days, and the day streak worked out here on its own (the test's oracle). */
function randomHistory(seed) {
  let x = seed;
  const rnd = () => { x = (x * 1103515245 + 12345) % 2147483648; return x / 2147483648; };
  const list = [];
  for (let d = 0; d < 120; d += 1) {
    const day = (h, m = 0) => new Date(2026, 6, 1 + d, h, m).getTime();   // July → October: the autumn DST change
    const kind = rnd();
    if (kind < 0.25) continue;
    if (kind < 0.45) list.push(ride(day(18), { min: Math.floor(rnd() * 40) + 1 }));
    else if (kind < 0.6) list.push(workout(day(7, 30), { work: Math.floor(rnd() * 12) + 1, sets: 3 + Math.floor(rnd() * 5) }));
    else if (kind < 0.7) list.push(workout(day(7, 30), { work: Math.floor(rnd() * 12) + 1, sets: 2 }));
    else if (kind < 0.75) list.push(workout(day(8), { work: 30, demo: true }));
    else if (kind < 0.8) list.push(rowing(day(9), { min: 40 }));
    else if (kind < 0.9) {
      list.push(ride(day(6), { min: Math.floor(rnd() * 9) + 1 }));
      list.push(workout(day(21), { work: Math.floor(rnd() * 9) + 1, sets: 2 }));
    } else {
      list.push(cardio(day(12), { min: Math.floor(rnd() * 20) + 1 }));
    }
  }
  const sec = new Map();
  const made = new Set();
  const key = (ms) => { const dt = new Date(ms); return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`; };
  for (const r of list) {
    if (r.source === 'sim') continue;
    const k = key(r.startedAt);
    const add = r.kind === undefined || r.kind === 'cardio' ? r.summary.movingSec : r.kind === 'strength' ? r.summary.workSec : 0;
    sec.set(k, (sec.get(k) ?? 0) + add);
    const done = (r.strength?.sets ?? []).filter((s) => s.status === 'done' || s.status === 'partial').length;
    if (r.kind === 'strength' && done >= 3) made.add(k);
  }
  for (const [k, s] of sec) if (s >= 600) made.add(k);
  let best = 0;
  let run = 0;
  let prev = null;
  for (const k of [...made].sort()) {
    const [y, m, dd] = k.split('-').map(Number);
    const before = key(new Date(y, m - 1, dd - 1, 12).getTime());
    run = prev === before ? run + 1 : 1;
    best = Math.max(best, run);
    prev = k;
  }
  return { list, best, days: made };
}

test('one day streak everywhere: streak(), records(), the streak badges and the year agree on random mixed histories', () => {
  for (let trial = 1; trial <= 25; trial += 1) {
    const { list, best, days } = randomHistory(trial * 7919);
    const now = at(2026, 11, 1, 12);
    assert.equal(M.streak(list, now).bestDays, best, `trial ${trial}: streak()`);
    assert.equal(M.records(list, { now }).longestStreak?.days ?? 0, best, `trial ${trial}: records()`);
    assert.deepEqual([...A.streakDayKeys(list)].sort(), [...days].sort(), `trial ${trial}: activity.streakDayKeys`);
    const board = B.badgeBoard(list, { now });
    const group = board.groups.find((g) => g.id === 'streak');
    const expected = B.BADGE_GROUPS.find((g) => g.id === 'streak').thresholds.filter((n) => n <= best);
    assert.deepEqual(group.earned.map((e) => e.threshold), expected, `trial ${trial}: streak badges (best ${best})`);
    assert.equal(Y.yearReview(list, 2026, { now })?.longestStreak?.days ?? 0, best, `trial ${trial}: the year`);
  }
});

test('a workout can earn a streak badge (its id stands for the ride), never a ride, distance, time or longest badge', () => {
  const list = [ride(at(2026, 11, 1, 18), { min: 15 }), ride(at(2026, 11, 2, 18), { min: 15 }),
    workout(at(2026, 11, 3, 18), { work: 6, active: 200 })];
  const b = B.badgeBoard(list, { now: at(2026, 11, 3, 20) });
  const got = (id) => b.groups.find((g) => g.id === id);
  assert.deepEqual(got('streak').earned.map((e) => [e.threshold, e.rideId]), [[3, list[2].id]]);
  assert.equal(got('rides').value, 2, 'ride badges count rides');
  assert.equal(got('time').value, 0.5, 'hours of riding: the 200-min workout adds nothing');
  assert.equal(got('longest').value, 15, 'the longest ride, not the long workout');
  assert.deepEqual(got('longest').earned, []);
  assert.deepEqual(B.badgesOfRide(list, list[2].id).map((x) => x.group), ['streak', 'workouts'],
    '2.7.0: and its first strength badge, "1 workout"');
  const many = Array.from({ length: 12 }, (_, i) => workout(at(2026, 10, 1 + i, 9), { active: 60 }));
  assert.deepEqual(B.badgeBoard(many, { now: at(2026, 10, 20) }).groups.find((g) => g.id === 'rides').earned, [],
    'twelve workouts are not ten rides');
});

// ---- training load, fitness, fatigue, form ----------------------------------------------------------------------------

test('training load counts every kind: a workout\'s session-RPE or estimated load, a newer kind\'s, never a demo\'s', () => {
  assert.deepEqual(M.recordLoad(workout(0, { load: 40, loadSource: 'rpe' })), { load: 40, source: 'rpe' });
  assert.deepEqual(M.recordLoad(workout(0, { load: 22 })), { load: 22, source: 'est' });
  assert.equal(M.recordLoad(workout(0, { load: null, loadSource: null })), null);
  assert.deepEqual(M.recordLoad(rowing(0, { load: 15 })), { load: 15, source: 'est' });
  assert.deepEqual(M.recordLoad(ride(0, { tss: 50 })), { load: 50, source: 'power' }, 'a ride: rideLoad(), as before');
  const day = (d) => at(2026, 11, d, 9);
  const list = [ride(day(20), { tss: 40 }), workout(day(20), { load: 30, loadSource: 'rpe' }),
    workout(day(21), { load: 25 }), rowing(day(22), { load: 15 }), workout(day(22), { load: 99, demo: true })];
  const daily = M.dailyLoad(list);
  assert.deepEqual(daily.map((x) => [x.date, x.load, x.source, x.estimated]), [
    ['2026-11-20', 70, 'power', true], ['2026-11-21', 25, 'rpe', true], ['2026-11-22', 15, 'rpe', true]]);
  assert.deepEqual(M.dailyLoad([workout(day(20), { load: 30, loadSource: 'rpe' })]).map((x) => x.estimated), [false],
    'a rated workout\'s load is no estimate');
  const all = M.trainingLoad(list, 7, at(2026, 11, 23, 12)).at(-1);
  const ridesOnly = M.trainingLoad(list.filter(A.isRide), 7, at(2026, 11, 23, 12)).at(-1);
  assert.ok(all.ctl > ridesOnly.ctl && all.atl > ridesOnly.atl, 'workouts and the newer kind add load');
  assert.equal(M.periodTotals(list, 'week', { now: at(2026, 11, 23, 12), count: 2 })[0].load, 40 + 30 + 25 + 15);
});

// ---- time and calories, the totals, the chart, History's counts ----------------------------------------------------

test('totals (History month and week, Progress Totals, the chart): each number from its own kinds', () => {
  const list = [
    ride(at(2026, 11, 2, 18), { min: 30, km: 12, kcal: 300, tss: 30, zones: [600, 900, 300, 0, 0, 0, 0] }),
    ride(at(2026, 11, 3, 18), { min: 20, km: 8, kcal: 200 }),
    workout(at(2026, 11, 4, 18), { active: 25, work: 8, sets: 6, kcal: 120, load: 30, volumeKg: 960 }),
    workout(at(2026, 11, 5, 18), { active: 10, work: 4, sets: 2, kcal: 40, load: 8 }),
    workout(at(2026, 11, 5, 19), { active: 20, work: 6, sets: 3, partial: 1, reps: null, kcal: 70, load: 10,
      summary: { reps: undefined } }),
    cardio(at(2026, 11, 6, 8), { min: 15, kcal: 140, load: 18 }),
    rowing(at(2026, 11, 6, 9), { min: 20, kcal: 90, load: 15, km: 4 }),
    ride(at(2026, 11, 7, 9), { min: 60, km: 30, demo: true }),
    workout(at(2026, 11, 7, 10), { active: 45, demo: true }),
  ];
  const t0 = M.rideTotals(list, { from: at(2026, 11, 2, 0), to: at(2026, 11, 9, 0) });
  assert.equal(t0.rides, 2, 'rides');
  assert.equal(t0.workouts, 2, 'counted workouts: the 6-set one and the 3 + 1 one (not the 2-set one, not cardio)');
  assert.equal(t0.activities, 7, 'every counted record (History\'s ACTIVITIES)');
  assert.equal(t0.seconds, (30 + 20 + 25 + 10 + 20 + 15 + 20) * 60, 'time: every kind\'s active time');
  assert.equal(t0.kcal, 300 + 200 + 120 + 40 + 70 + 140 + 90, 'calories: every kind');
  assert.equal(t0.distance, 20_000, 'distance: rides only');
  assert.equal(t0.kj, 500, 'work (kJ): rides only');
  assert.equal(t0.tss, 30, 'TSS: rides only');
  assert.equal(t0.load, 30 + 30 + 8 + 10 + 18 + 15, 'load: every kind');
  assert.deepEqual(t0.zoneSecs, [600, 900, 300, 0, 0, 0, 0]);
  assert.equal(t0.noZoneSecs, 1200, 'the rides\' unzoned minutes only: a workout is not "no zone"');
  assert.equal(t0.rideSec, 3000);
  assert.equal(t0.goalSec, (30 + 20 + 8 + 4 + 6 + 15) * 60, 'the weekly minutes rule (the chart\'s bar)');
  assert.equal(t0.strengthGoalSec, (8 + 4 + 6) * 60, 'the chart\'s strength segment');
  assert.equal(t0.sets, 6 + 2 + 4, 'done and partial sets of every strength record');
  assert.equal(t0.reps, 60 + 20 + 34, 'reps from the summary, else from the done sets');
  assert.equal(t0.volumeKg, 960);
  const weeks = M.periodTotals(list, 'week', { now: at(2026, 11, 8, 12), count: 2 });
  assert.equal(weeks[1].activities, 7);
  assert.equal(weeks[0].activities, 0);
  assert.deepEqual(Object.keys(weeks[0]).sort(), Object.keys(t0).sort(), 'an empty week has every field');
  const months = M.periodTotals(list, 'month');
  assert.deepEqual(months.map((m) => [m.key, m.rides, m.workouts]), [['2026-11-01', 2, 2]]);
  // a session (2.4) counts once among the activities; its parts in their own kinds
  const combo = { id: 'run-mh2k8r3', index: 0, count: 2, name: null };
  const parts = [{ ...ride(at(2026, 11, 9, 18)), combo }, workout(at(2026, 11, 9, 19), { combo: { ...combo, index: 1 } })];
  const ses = M.rideTotals(parts);
  assert.deepEqual([ses.activities, ses.rides, ses.workouts], [1, 1, 1]);
  assert.equal(A.activityCount(parts), 1);
  // a list of rides only: the 1.x totals
  const plain = M.rideTotals(list.filter((r) => A.isRide(r)));
  assert.deepEqual([plain.rides, plain.seconds, plain.goalSec, plain.activities], [2, 3000, 3000, 2]);
});

test('the year: time and calories of every kind, rides and distance of rides; the best month is a riding month', () => {
  const list = [
    ride(at(2026, 3, 10), { min: 60, km: 20 }), workout(at(2026, 3, 12), { active: 30, kcal: 150 }),
    ride(at(2026, 5, 4), { min: 30, km: 20 }), workout(at(2026, 5, 5), { active: 120 }),   // tie on km: rides' time
    workout(at(2026, 6, 1), { active: 300, work: 100 }),                                    // a month of workouts only
    rowing(at(2026, 7, 1), { km: 50 }), workout(at(2026, 8, 1), { demo: true }),
  ];
  const r = Y.yearReview(list, 2026, { now: at(2026, 11, 26) });
  assert.equal(r.rides, 2);
  assert.equal(r.distanceM, 40_000, 'the newer kind\'s 50 km is not riding');
  assert.equal(r.movingSec, (60 + 30 + 30 + 120 + 300 + 20) * 60, 'time: every kind');
  assert.equal(r.rideSec, 90 * 60);
  assert.equal(r.kcal, 300 + 150 + 300 + 120 + 120 + 90);
  assert.deepEqual(r.bestMonth, { month: 2, rides: 1, distanceM: 20_000, movingSec: 3600 },
    'March: 20 km in 60 min of riding beats May\'s 20 km in 30 (May\'s 2-hour workout does not count)');
  assert.equal(r.months[5].rides, 0);
  assert.equal(r.months[5].movingSec, 300 * 60, 'June shows its workout time');
  assert.equal(r.longestRide.movingSec, 3600, 'the longest ride, not the 5-hour workout');
  assert.equal(r.demoRides, 1, 'demo records only add to the demo count');
  assert.deepEqual(Y.reviewYears([workout(at(2025, 6, 1)), ride(at(2026, 1, 5))], { now: at(2026, 11, 1) }), [2026, 2025],
    '4.17.0: a year of workouts only has its review too');
  assert.deepEqual(Y.yearRides(list, 2026).map((x) => x.id), [list[0].id, list[2].id]);
  assert.equal(Y.yearRecords(list, 2026).length, 6);
  const est = YV.yearEstimates(Y.yearRecords(list, 2026));
  assert.equal(est.kcal, true, 'a workout\'s calories are always an estimate');
  assert.equal(YV.yearEstimates([{ ...ride(0), sources: { power: 'bike', speed: 'bike', kcal: 'hr' } }]).kcal, false);
  const page = YV.yearPageModel(list, 2026, { now: at(2026, 11, 26) });
  assert.deepEqual(page.totals.map((c) => c.key), ['distance', 'time', 'rides', 'kcal']);
  assert.equal(page.totals.find((c) => c.key === 'kcal').est, true);
  assert.equal(page.totals.find((c) => c.key === 'rides').parts[0].num, '2');
});

test('History\'s counts and the backup reminder: every kind (a workout is due a backup too)', () => {
  const now = at(2026, 11, 26, 12);
  const two = [ride(at(2026, 11, 1)), ride(at(2026, 11, 2))];
  assert.equal(HC.backupReminder({ rides: two, now }), null, 'two rides: not yet');
  assert.deepEqual(HC.backupReminder({ rides: [...two, workout(at(2026, 11, 3))], now }),
    { kind: 'never', rides: 3, days: null });
  assert.equal(HC.backupReminder({ rides: [...two, workout(at(2026, 11, 3), { demo: true })], now }), null);
  const before = [ride(at(2026, 10, 1)), ride(at(2026, 10, 2))];
  const since = HC.backupReminder({ rides: [...before, workout(at(2026, 11, 20))], lastBackupAt: at(2026, 10, 10), now });
  assert.deepEqual(since, { kind: 'old', rides: 1, days: 47 }, 'a workout since the last backup');
  assert.equal(HC.backupReminder({ rides: before, lastBackupAt: at(2026, 10, 10), now }), null, 'nothing since');
  assert.equal(HC.backupReminder({ rides: [rowing(at(2026, 11, 20))], lastBackupAt: at(2026, 10, 10), now })?.rides, 1,
    'a newer kind is data too');
});

// ---- ride numbers ------------------------------------------------------------------------------------------------------

test('ride numbers count rides only: records, eFTP, live bests and their 3-ride gate, best efforts, ride PRs', () => {
  const now = at(2026, 11, 26, 12);
  const r1 = ride(at(2026, 11, 1), { min: 40, km: 15, tss: 50, best: { 1200: 200, 60: 300 } });
  const r2 = ride(at(2026, 11, 5), { min: 50, km: 18, tss: 60, best: { 1200: 210, 60: 310 } });
  const long = workout(at(2026, 11, 10), { active: 180, load: 400, loadSource: 'rpe' });
  const row = rowing(at(2026, 11, 12), { min: 200, km: 60 });
  const list = [r1, r2, long, row, ride(at(2026, 11, 13), { min: 300, km: 100, demo: true, best: { 1200: 999 } })];
  const rec = M.records(list, { now });
  assert.equal(rec.longestRide.rideId, r2.id, 'not the 3-hour workout, not the newer kind');
  assert.equal(rec.farthestRide.rideId, r2.id);
  assert.equal(rec.highestLoad.rideId, r2.id, 'a workout\'s load 400 is no ride record');
  assert.equal(rec.power[1200].watts, 210, 'the newer kind\'s 450 W is not a ride\'s');
  assert.equal(rec.mostKj.rideId, r2.id);
  assert.equal(M.eftp(list, { now }).rideId, r2.id);
  assert.equal(M.liveBests(list), null, 'two rides: live PRs stay off however many workouts');
  const three = [...list, ride(at(2026, 11, 20), { best: { 60: 305 } })];
  assert.equal(M.liveBests(three)[60], 310);
  const ranks = M.effortRanks(ride(at(2026, 11, 25), { best: { 1200: 220 } }), list);
  assert.equal(ranks[1200].rank, 1, 'the newer kind\'s 450 W does not outrank it');
  assert.equal(ranks[1200].best, 210);
  assert.ok(Object.values(M.effortRanks(long, list)).every((x) => x === null), 'a workout has no efforts');
  const next = ride(at(2026, 11, 25), { min: 55 });
  const prs = M.achievements(next, list, { goals: { weeklyMinutes: 150 } }).filter((a) => a.type === 'pr');
  assert.deepEqual(prs.map((p) => [p.key, p.prev]), [['longestRide', 3000]], 'vs rides only: 55 > 50 min');
  assert.deepEqual(M.achievements(long, [r1, r2], { goals: { weeklyMinutes: 150 } }).filter((a) => a.type === 'pr'), []);
});

test('the monthly challenge (and its first month) counts every known kind (4.0.2); races and the bike plans rides only', () => {
  const list = [workout(at(2026, 8, 3)), rowing(at(2026, 9, 3), { km: 80 }), ride(at(2026, 10, 3), { km: 30 }),
    ride(at(2026, 11, 3), { km: 40, min: 25 }), workout(at(2026, 11, 4))];
  const ms = CH.monthSeconds(list);
  assert.equal(ms.firstMonth, at(2026, 8, 1, 0), 'the first workout\'s month');
  assert.equal(ms.byMonth.get('2026-08'), 8 * 60, 'a workout\'s work time, never its rests');
  assert.equal(ms.byMonth.get('2026-09') ?? 0, 0, 'a newer app\'s kind adds nothing');
  const nov = CH.monthChallenge(list, at(2026, 11, 20));
  assert.deepEqual([nov.months, nov.base, nov.minutes], [2, 15, 33], 'October\'s ride over two whole months; 25 + 8 so far');
  assert.equal(CH.activityChallenge(list[3], list), null, '25 of bronze\'s 30 minutes');
  assert.equal(CH.activityChallenge(list[4], list)?.to, 'bronze', 'the workout\'s 8 more: 33');
  assert.equal(CH.activityChallenge({ ...list[1], summary: { ...list[1].summary } }, list), null);
  // races: only a ride can be a ghost
  assert.equal(G.canBeGhost(list[1]), false, 'a newer kind with distance and moving time');
  assert.equal(G.canBeGhost({ ...list[0], summary: { ...list[0].summary, distanceM: 5000 } }), false);
  assert.deepEqual(G.recentGhosts(list).map((r) => r.id), [list[3].id, list[2].id]);
  assert.deepEqual(G.raceDistances(list).map((d) => d.n), [5, 10, 20, 30]);
  assert.equal(G.armedRace({ rideId: list[1].id, distanceM: null }, list), null);
  assert.equal(G.bestOverDistance(list, { [list[1].id]: { s: { 5000: 100 } } }, 5000), null);
  // bike plans: a workout never completes a plan ride, even with a plan workout as its goal
  const plan = P.planById('ride-45');
  const w11 = P.sessionWorkout(plan, 1, 1, t);
  const state = { id: 'ride-45', startedAt: at(2026, 11, 30, 12), days: ['MO', 'WE', 'FR'], done: [], skipped: [] };
  const asPlan = { ...workout(at(2026, 11, 30, 18), { active: 60 }), goal: W.workoutGoal(w11) };
  assert.equal(P.rideSession(asPlan), null);
  assert.equal(P.planAfterRide(state, asPlan), null);
  const real = { ...ride(at(2026, 11, 30, 18)), goal: W.workoutGoal(w11), summary: { movingSec: W.workoutSec(w11) } };
  assert.deepEqual(P.rideSession(real)?.key, 'w1s1', 'the same goal on a ride does');
  assert.equal(P.planStatus(plan, { ...state, done: ['w1s1'] }, { now: at(2026, 11, 30, 20), rides: [asPlan] }).doneToday,
    false);
});

test('ride-only guards: TCX and CSV, Recalculate, the grip clean-up, the plan and race hooks leave workouts alone', async () => {
  const w = workout(at(2026, 11, 20), { hr: 120 });
  const r = ride(at(2026, 11, 21));
  assert.throws(() => EX.toTCX(w, null), /rides only/);
  assert.throws(() => EX.toCSV(w, null), /rides only/);
  assert.throws(() => EX.toTCX(rowing(at(2026, 11, 20)), null), /rides only/);
  assert.match(EX.toTCX(r, null), /Sport="Biking"/);
  assert.deepEqual([w, r, rowing(0), null, { startedAt: 'x' }].map(EX.isRideExport), [false, true, false, false, false]);
  const streams = { t: [0, 1, 2], hr: [120, 121, 122] };
  const out = M.recomputeRide(w, streams, mergeSettings({}));
  assert.equal(out.ride, w);
  assert.equal(out.streams, streams);
  assert.equal(M.cleanRideGripHr({ ...w, sources: { hr: 'grips' } }, streams), null);
  const touched = [];
  const db = { rides: {
    list: async () => [{ ...w, sources: { hr: 'grips' } }, rowing(0), { ...r, sources: { hr: 'grips' } }],
    rewrite: async (id) => { touched.push(id); return null; } } };
  await M.cleanSavedGripRides(db);
  assert.deepEqual(touched, [r.id], 'one transaction: the grip ride; never the workout or the newer kind');
  // the plan hook: 'ride-saved' fires for every kind; a workout leaves the plan and the next goal as they are
  const plan = P.planById('ride-45');
  const g = W.workoutGoal(P.sessionWorkout(plan, 1, 1, t));
  const saves = [];
  const ctx = { settings: patchSettings(mergeSettings({}), { training: { plan: { id: 'ride-45',
    startedAt: at(2026, 11, 30, 12), days: ['MO', 'WE', 'FR'], done: [], skipped: [] } }, goals: { ride: g } }),
  saveSettings: (p) => { saves.push(p); return Promise.resolve(); }, ui: { toast: () => {} } };
  assert.equal(TP.planRideSaved(ctx, { ...w, goal: g, summary: { ...w.summary, movingSec: 99_999 } }), false);
  assert.equal(TP.planRideSaved(ctx, undefined), false);
  assert.deepEqual(saves, []);
  assert.equal(TP.planRideSaved(ctx, { ...r, goal: g, summary: { movingSec: W.workoutSec(g.workout) } }), true,
    'a ride with that goal does');
  // the race hook: a saved workout keeps goals.race for the next ride; a saved ride uses it up
  const rctx = { settings: mergeSettings({ goals: { race: { rideId: 'g1', distanceM: null } } }), events: new Emitter(),
    recorder: Object.assign(new Emitter(), { state: 'idle', startedAt: null, streams: { t: [] } }),
    db: { rides: { get: async () => null }, streams: { get: async () => null }, kv: { get: async () => null,
      set: async () => {} } } };
  const raceSaves = [];
  rctx.saveSettings = async (p) => { raceSaves.push(p); rctx.settings = patchSettings(rctx.settings, p); };
  RACE.initRace(rctx);
  rctx.events.emit('ride-saved', { id: w.id, ride: w, kind: 'strength' });
  rctx.events.emit('ride-saved', { id: 'x', kind: 'strength' });
  rctx.events.emit('ride-saved', { id: 'y', ride: rowing(0), kind: 'rowing' });
  await flush();
  assert.deepEqual(raceSaves, [], 'the race waits for a ride');
  assert.equal(await RACE.raceRecordFor(rctx, w, streams), null, 'a workout gets no race result');
  rctx.events.emit('ride-saved', { id: r.id, ride: r });
  await flush();
  assert.deepEqual(raceSaves, [{ goals: { race: null } }], 'a saved ride uses the race up (crash recovery: as 1.x)');
});

// ---- the coach ------------------------------------------------------------------------------------------------------

test('the coach: its bike rules look at rides only; form and the week count every kind', () => {
  const settings = { goals: { weeklyMinutes: 150 } };
  const pick = (rides, now) => C.coachPick({ rides, settings, now, t });
  const now = at(2026, 11, 27, 9);   // Friday
  const wk = (d, opts) => workout(at(2026, 11, d, 7), opts);
  assert.equal(pick([wk(25), wk(26)], now).reason.key, 'coach.why.first', 'workouts but no ride: the first ride');
  const two = [ride(at(2026, 11, 20)), ride(at(2026, 11, 24))];
  assert.equal(pick([...two, wk(25), wk(26), wk(21), wk(22), wk(23)], now).reason.key, 'coach.why.new',
    'two rides and five workouts: still a new rider');
  const back = [ride(at(2026, 11, 10)), ride(at(2026, 11, 12)), ride(at(2026, 11, 14))];
  assert.equal(pick([...back, wk(20), wk(22), wk(24), wk(26)], now).reason.key, 'coach.why.back',
    'workouts in between: the last ride is still 13 days ago');
  const fresh = [ride(at(2026, 11, 18)), ride(at(2026, 11, 22)), ride(at(2026, 11, 25))];
  const hardWorkout = workout(at(2026, 11, 26, 18), { rpe: 10, load: 40, loadSource: 'rpe' });
  assert.notEqual(pick([...fresh, hardWorkout], now).reason.key, 'coach.why.hardYesterday',
    'a workout rated All out is no hard ride (2.0; workouts join the rule in 2.4)');
  assert.equal(C.rideIsHard(hardWorkout), false);
  // the week's catch-up counts what the week card counts: Monday's 30 min ride + Tuesday's 20 min of work
  const week = [ride(at(2026, 11, 16)), ride(at(2026, 11, 18)), ride(at(2026, 11, 23), { min: 30 }),
    workout(at(2026, 11, 24, 18), { work: 20, active: 45 })];
  const w = pick(week, now);
  assert.equal(w.reason.key, 'coach.why.week');
  assert.equal(w.reason.params.min, 100, '150 − 30 − 20 (rides only would say 120)');
  // form counts strength load: four heavy days of workouts after a month of easy rides
  const base = Array.from({ length: 10 }, (_, i) => ride(at(2026, 10, 20 + i * 3), { min: 30, tss: 30 }));
  const heavy = [22, 23, 24, 25, 26].map((d) => workout(at(2026, 11, d, 18), { load: 160, loadSource: 'rpe' }));
  const tired = pick([...base, ...heavy], now);
  assert.equal(tired.reason.key, 'coach.why.tired');
  assert.equal(tired.workout.id, 'recovery-15');
  assert.notEqual(pick(base, now).reason.key, 'coach.why.tired', 'the same rides alone: not tired');
  // Ride home's card: no ride yet (and no bike) hides it, a workout today does not "do" the day
  assert.equal(C.coachHidden({ pick: pick([wk(26)], now), rides: [wk(26)], settings: {}, now }), 'noBike');
  const today = [...fresh, workout(at(2026, 11, 27, 7), { active: 60, work: 30 })];
  assert.equal(C.coachHidden({ pick: pick(today, now), rides: today, settings, now }), null);
  assert.equal(C.coachHidden({ pick: pick(today, now), rides: [...today, ride(at(2026, 11, 27, 7), { min: 12 })],
    settings, now }), 'done');
});

// ---- the policy's own words ----------------------------------------------------------------------------------------

test('demo records count nowhere and a newer kind only in the all-kinds rows (time, calories, load, activities)', () => {
  const demoOnly = [ride(at(2026, 11, 2), { demo: true }), workout(at(2026, 11, 3), { demo: true })];
  const now = at(2026, 11, 26);
  assert.equal(M.weekProgress(demoOnly, 150, at(2026, 11, 3, 12)).minutes, 0);
  assert.equal(M.streak(demoOnly, now).bestDays, 0);
  assert.deepEqual([M.rideTotals(demoOnly).activities, M.rideTotals(demoOnly).seconds], [0, 0]);
  assert.deepEqual(M.dailyLoad(demoOnly), []);
  assert.equal(B.badgeBoard(demoOnly, { now }).earned, 0);
  assert.equal(Y.yearReview(demoOnly, 2026, { now }).movingSec, 0);
  assert.equal(HC.lastWeekRecap(demoOnly, { now: at(2026, 11, 9) }), null);
  const row = [rowing(at(2026, 11, 3), { min: 30, kcal: 200, load: 25, km: 9 })];
  const tot = M.rideTotals(row);
  assert.deepEqual([tot.activities, tot.seconds, tot.kcal, tot.load], [1, 1800, 200, 25], 'all-kinds rows');
  assert.deepEqual([tot.rides, tot.workouts, tot.distance, tot.goalSec, tot.sets], [0, 0, 0, 0, 0], 'nothing else');
  assert.equal(M.weekProgress(row, 150, at(2026, 11, 3, 12)).minutes, 0);
  assert.equal(M.streak(row, now).bestDays, 0);
  assert.equal(M.records(row, { now }).longestRide, null);
  assert.equal(C.coachPick({ rides: row, now, t }).reason.key, 'coach.why.first');
  assert.equal(M.isDemoRide, A.isDemo, 'metrics.isDemoRide is activity.isDemo: one demo rule');
  assert.equal(M.isDemoRide({ kind: 'strength', source: 'sim' }), true);
});

test('a counted workout is any pattern with ≥ 3 done sets (stretches too); a two-set one only adds its minutes', () => {
  const stretch = workout(at(2026, 11, 3, 9), { ex: 'hamstring-stretch', work: 2, sets: 3 });
  assert.equal(A.isCountedWorkout(stretch), true);
  assert.equal(M.streak([stretch], at(2026, 11, 3, 20)).days, 1);
  assert.equal(M.rideTotals([stretch]).workouts, 1);
  const short = workout(at(2026, 11, 3, 9), { work: 2, sets: 2, skipped: 4 });
  assert.equal(A.isCountedWorkout(short), false);
  assert.equal(M.streak([short], at(2026, 11, 3, 20)).days, 0);
  assert.equal(M.weekProgress([short], 150, at(2026, 11, 3, 20)).minutes, 2);
  assert.equal(M.rideTotals([short]).sets, 2, 'its sets still count among the sets');
});

// 4.19.0, "Add an activity by hand": the counting and the guards (ARCHITECTURE §10 D84). A record added by hand is
// kind 'cardio' with source 'hand' and a sport; only its time counts. Pinned here, each with and without such a record
// and for each of the seven sports: what follows by itself and must stay so (the week, the day's tick, days and weeks
// in a row, the month, the year, the totals, the streak badges, the widget, the Sunday reminder), what must never move
// (rides, kilometres, power, records, counted workouts, the workouts challenge, strength badges, the bike plan, "Do it
// again", calories, the food budget), the two things it adds on purpose (a strength day; an answer to a planned item of
// its day, by its sport) and what it must never do (Health Connect, friends, the water goal, the player's first-workout
// hints, a session, "Cardio" for the coach). Invented data only.
// Run: node --test tests/e-hand-rules-4-19-0.test.mjs

import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { summaryLines, summaryText } from '../js/ai/summary-text.js';
import {
  COUNTING, HAND_SPORTS, SCOPES, countsForFriends, countsIn, handSport, isCountedWorkout, isHand, strengthDayKeys,
  streakDayKeys,
} from '../js/core/activity.js';
import { summarize } from '../js/core/ai-summary.js';
import { activityChallenge, challengeOverview, monthChallenge, workoutChallengeOverview } from '../js/core/challenge.js';
import { joinOptions, joinPlan } from '../js/core/combo.js';
import { dayGoal, workoutKcalOn } from '../js/core/food-goal.js';
import { challengeProgress, recordValue } from '../js/core/friend-challenge.js';
import { healthWeek } from '../js/core/health-week.js';
import { handAnswers, itemDone, liveItem, strengthThisWeek, upNext, validatePlan } from '../js/core/my-plans.js';
import { outdoorWorkoutById } from '../js/core/outdoor-workouts.js';
import { newPlanState, planAfterRide, planById, planStatus, rideSession } from '../js/core/plans.js';
import { mergeSettings } from '../js/core/settings.js';
import { oftenFrom } from '../js/core/setup.js';
import { challengeValue, sessionCard } from '../js/core/social.js';
import { strengthWorkoutById } from '../js/core/strength-library.js';
import { goalReached, waterGoal, waterStreak, workoutSecByDay } from '../js/core/water.js';
import { LIBRARY } from '../js/core/workouts.js';
import { BACKUP_APPS, BACKUP_SCHEMAS, syncedRide, validateBackup } from '../js/data/db.js';
import { STRINGS as de } from '../js/i18n/de.js';
import { STRINGS as en } from '../js/i18n/en.js';
import { STRINGS as fr } from '../js/i18n/fr.js';
import { createHealth, healthSession } from '../js/native/health.js';
import { widgetWeek } from '../js/native/phone.js';
import { badgeBoard, badgesOfRide, strengthMeasures } from '../js/ride/badges.js';
import {
  achievements, dailyLoad, eftp, liveBests, periodTotals, records as rideRecords, rideTotals, streak, weekProgress,
} from '../js/ride/insights.js';
import { yearReview, yearStrength } from '../js/ride/year-review.js';
import { reachedStrengthGoal, strengthDaysThisWeek, strengthGoalShown } from '../js/train/strength-week.js';
import { todaysItems } from '../js/ui/auto-start.js';
import { recentPicks } from '../js/ui/do-again.js';
import { startPhoneExtras } from '../js/ui/phone-extras.js';
import { phoneReminder } from '../js/ui/phone-reminders.js';
import { friendsRow, goalShare, sendValues, shareByItself, shareable } from '../js/ui/social-share.js';
import { t } from '../js/ui/strings.js';
import waterTile from '../js/ui/tiles/water-tile.js';
import { workoutsBefore } from '../js/ui/views/train.js';
import { at, fakeApp, phoneOf, rider, settle } from './fakes/fake-phone.mjs';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const MIN = 60_000;
// at(day, hour, minute) is December 2026; the 14th is a Monday
const dayKey = (d) => `2026-12-${String(d).padStart(2, '0')}`;
const on = (month, d, h = 9) => new Date(2026, month - 1, d, h).getTime();

// ---- the records -------------------------------------------------------------------------------------------------------

let made = at(20, 21);
/** A record added by hand, as the sheet saves it (5 to 600 minutes; the id from the moment it was made). */
const hand = (sport, startedAt, minutes = 45, more = {}) => ({ id: `h${made += 1}`, kind: 'cardio', sport, source: 'hand',
  startedAt, endedAt: startedAt + minutes * MIN, name: null, laps: [],
  summary: { movingSec: minutes * 60, elapsedSec: minutes * 60 }, ...more });

const rec = (id, startedAt, min, more) => ({ id, startedAt, endedAt: startedAt + min * MIN, name: null, laps: [], ...more });
const ride = (id, startedAt, min = 30, more = {}) => rec(id, startedAt, min, { source: 'ble', goal: null,
  summary: { movingSec: min * 60, elapsedSec: min * 60, distanceM: min * 400, kcal: min * 8, kj: min * 7, tss: min,
    best: { power: { 5: 310, 60: 240, 300: 190, 1200: 160 } }, powerZoneSecs: [0, min * 60, 0, 0, 0, 0, 0] }, ...more });
const workout = (id, startedAt, sets = 9, more = {}) => rec(id, startedAt, 15, { kind: 'strength', source: 'timer',
  strength: { v: 1, workout: { id: 'st-core-10' },
    sets: Array.from({ length: sets }, () => ({ ex: 'push-up', status: 'done', mode: 'reps', reps: 10 })) },
  summary: { movingSec: 900, elapsedSec: 900, workSec: 600, sets, reps: sets * 10, kcal: 70, load: 12 }, ...more });
const outside = (id, sport, startedAt, min = 40, more = {}) => rec(id, startedAt, min, { kind: 'outdoor', source: 'gps',
  outdoor: { v: 1, sport, workout: null },
  summary: { movingSec: min * 60, elapsedSec: min * 60, distanceM: min * 90, kcal: min * 5 }, ...more });
const treadmill = (id, startedAt, min = 20) => rec(id, startedAt, min, { kind: 'machine', source: 'ble',
  machine: { v: 1, type: 'treadmill' },
  summary: { movingSec: min * 60, elapsedSec: min * 60, distanceM: min * 150, kcal: min * 9 } });
/** A session's bike part done without the bike: the other record of kind 'cardio'. */
const timed = (id, startedAt, min = 15) => rec(id, startedAt, min, { kind: 'cardio', source: 'timer',
  summary: { movingSec: min * 60, elapsedSec: min * 60 } });

/**
 * A rider since September: rides in October and November (240 minutes each), then three weeks of December. The week of
 * the 30th has 150 minutes, the week of the 7th 155, the week of the 14th 100 so far: a ride, a workout (10 minutes of
 * work), a walk and a treadmill, Monday to Thursday. Friday the 18th is empty.
 */
const BASE = Object.freeze([
  ride('r-sep', on(9, 20), 30),
  ride('r-oct1', on(10, 6), 60), ride('r-oct2', on(10, 13), 60), ride('r-oct3', on(10, 20), 60), ride('r-oct4', on(10, 27), 60),
  ride('r-nov1', on(11, 3), 60), ride('r-nov2', on(11, 10), 60), ride('r-nov3', on(11, 17), 60), ride('r-nov4', on(11, 24), 60),
  ride('r-d1', at(1, 18), 90), ride('r-d3', at(3, 18), 60),
  ride('r-d8', at(8, 18), 60), workout('w-d9', at(9, 18)), outside('o-d10', 'walk', at(10, 18), 40), ride('r-d12', at(12, 10), 45),
  ride('r-d14', at(14, 18), 30), workout('w-d15', at(15, 18)), outside('o-d16', 'walk', at(16, 18), 40), treadmill('m-d17', at(17, 18), 20),
]);
const NOW = at(18, 20);   // Friday evening
const GOAL = 140;         // minutes a week
const SETTINGS = mergeSettings({ goals: { weeklyMinutes: GOAL, strengthDays: 2 }, display: { widget: ['week', 'strength', 'streak'] },
  profile: { weightKg: 80, heightCm: 180, birthDate: '1991-01-15', sex: 'male' } });

// ---- the record itself (the rules' section 2) ---------------------------------------------------------------------------

test('a record by hand goes through the backup\'s and the sync\'s check unchanged', () => {
  const list = HAND_SPORTS.map((sport, i) => hand(sport, at(10 + i, 18), 5 + i * 99));   // 5 to 599 minutes
  for (const r of list) {
    assert.deepEqual(Object.keys(r).sort(), ['endedAt', 'id', 'kind', 'laps', 'name', 'source', 'sport', 'startedAt', 'summary']);
    assert.equal(syncedRide(r), r, `${r.sport}: checkRide() answers the record itself, nothing rewritten`);
    assert.deepEqual([isHand(r), handSport(r)], [true, r.sport]);
  }
  const copy = JSON.parse(JSON.stringify(list));
  const b = validateBackup({ app: BACKUP_APPS[0], schema: BACKUP_SCHEMAS.at(-1), exportedAt: at(20), rides: list, streams: {} });
  assert.equal(b.invalid, 0);
  assert.equal(b.rides.length, 7);
  b.rides.forEach((r, i) => assert.equal(r, list[i]));
  assert.deepEqual(list, copy, 'and the check changed none of them');
});

// ---- what follows by itself (section 7, first list) -------------------------------------------------------------------

const without = (o, ...keys) => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));

for (const sport of HAND_SPORTS) {
  test(`${sport} by hand, 45 minutes: the week, the day's tick, days and weeks in a row, the month, the year, the totals`, () => {
    const h = hand(sport, at(18, 18), 45);
    const all = [...BASE, h];

    // the week's minutes and ring, the day's tick on the strip
    const a = weekProgress(BASE, GOAL, NOW);
    const b = weekProgress(all, GOAL, NOW);
    assert.deepEqual([a.minutes, a.met, a.remaining], [100, false, 40]);
    assert.deepEqual([b.minutes, b.met, b.remaining, Math.round(b.pct)], [145, true, 0, 104]);
    assert.deepEqual(a.days[4], { date: dayKey(18), minutes: 0, done: false, today: true, future: false, workout: false });
    assert.deepEqual(b.days[4], { date: dayKey(18), minutes: 45, done: true, today: true, future: false, workout: false });
    assert.deepEqual(b.days.filter((d) => !d.today), a.days.filter((d) => !d.today), 'the other days stay');

    // days in a row, and the flame: weeks in a row with the goal
    const s0 = streak(BASE, NOW, { weeklyMinutes: GOAL });
    const s1 = streak(all, NOW, { weeklyMinutes: GOAL });
    assert.deepEqual([s0.days, s0.bestDays, s0.todayCounted, s0.weeks, s0.bestWeeks, s0.thisWeekMet], [4, 4, false, 2, 2, false]);
    assert.deepEqual([s1.days, s1.bestDays, s1.todayCounted, s1.weeks, s1.bestWeeks, s1.thisWeekMet], [5, 5, true, 3, 3, true]);
    assert.equal(s1.withWorkouts, s0.withWorkouts);
    assert.deepEqual(achievements(h, BASE, SETTINGS).map((x) => [x.type, x.key, x.value]), [['week', 'week', 145]],
      'what its own page may say: the week it filled, never a ride record');

    // the monthly challenge
    const m0 = challengeOverview(BASE, { now: NOW }).current;
    const m1 = challengeOverview(all, { now: NOW }).current;
    assert.deepEqual([m0.minutes, m1.minutes], [405, 450]);
    assert.deepEqual(m1.targets, { bronze: 150, silver: 225, gold: 300, fallback: false });
    assert.deepEqual(without(m1, 'minutes'), without(m0, 'minutes'));

    // the year page: time and activities
    const y0 = yearReview(BASE, 2026, { now: NOW });
    const y1 = yearReview(all, 2026, { now: NOW });
    assert.equal(y1.movingSec, y0.movingSec + 2700);
    assert.equal(y1.activities, y0.activities + 1);
    assert.equal(y1.months[11].movingSec, y0.months[11].movingSec + 2700);
    assert.deepEqual([y0.longestStreak.days, y1.longestStreak], [4, { days: 5, from: dayKey(14), to: dayKey(18) }]);
    assert.deepEqual(without(y1, 'movingSec', 'activities', 'months', 'longestStreak'), without(y0, 'movingSec', 'activities', 'months', 'longestStreak'));
    assert.deepEqual(y1.months.map((m) => without(m, 'movingSec')), y0.months.map((m) => without(m, 'movingSec')));

    // Progress: the totals, and the minutes-per-week chart (goalSec, with its strength part)
    const moved = ['seconds', 'activities', 'goalSec', 'others'];
    for (const [t0, t1] of [[rideTotals(BASE), rideTotals(all)],
      [periodTotals(BASE, 'week', { now: NOW, count: 3 }).at(-1), periodTotals(all, 'week', { now: NOW, count: 3 }).at(-1)],
      [periodTotals(BASE, 'month', { now: NOW, count: 1 })[0], periodTotals(all, 'month', { now: NOW, count: 1 })[0]]]) {
      assert.deepEqual([t1.seconds - t0.seconds, t1.activities - t0.activities, t1.goalSec - t0.goalSec, t1.others - t0.others], [2700, 1, 2700, 1]);
      assert.deepEqual(without(t1, ...moved), without(t0, ...moved), 'rides, distance, calories, work, load, zones, workouts, sets, reps, strength time');
    }
    assert.deepEqual(periodTotals(all, 'week', { now: NOW, count: 3 }).slice(0, 2), periodTotals(BASE, 'week', { now: NOW, count: 3 }).slice(0, 2));
  });
}

test('the day\'s tick needs 10 minutes, as for every activity: one of nine does not make it, two short ones add up', () => {
  const tick = (...list) => [weekProgress(list, GOAL, NOW).days[4].done, streakDayKeys(list).has(dayKey(18)), streak(list, NOW).todayCounted];
  for (const sport of HAND_SPORTS) {
    assert.deepEqual(tick(hand(sport, at(18, 18), 5)), [false, false, false], sport);
    assert.deepEqual(tick(hand(sport, at(18, 18), 9)), [false, false, false], sport);
    assert.deepEqual(tick(hand(sport, at(18, 18), 10)), [true, true, true], sport);
  }
  assert.deepEqual(tick(hand('walk', at(18, 8), 5), hand('swim', at(18, 18), 5)), [true, true, true]);
  assert.deepEqual(tick(hand('walk', at(18, 8), 5), ride('r1', at(18, 18), 5)), [true, true, true], 'with a short ride too');
  assert.equal(weekProgress([hand('other', at(18, 18), 9)], GOAL, NOW).minutes, 9, 'its minutes count all the same');
});

test('an entry by hand joins two days in a row, and a medal of the month comes with its minutes', () => {
  // Monday and Wednesday done, Tuesday forgotten and added by hand
  const two = [ride('r-mo', at(14, 18)), ride('r-we', at(16, 18))];
  assert.equal(streak(two, at(16, 20)).days, 1);
  for (const sport of HAND_SPORTS) assert.equal(streak([...two, hand(sport, at(15, 18), 10)], at(16, 20)).days, 3, sport);

  // 120 minutes in December stay under bronze (150, from 240 minutes in October and in November); football makes it
  const months = [...BASE.slice(0, 9), ride('r-dec', at(5, 10), 120)];
  const football = hand('football', at(12, 16), 45);
  assert.equal(monthChallenge(months, NOW).level, null);
  assert.deepEqual([monthChallenge([...months, football], NOW).minutes, monthChallenge([...months, football], NOW).level], [165, 'bronze']);
  const did = activityChallenge(football, [...months, football]);
  assert.deepEqual([did.before, did.after, did.from, did.to, did.crossed], [120, 165, null, 'bronze', ['bronze']]);
  // the challenge's own rule (a limit written down): one added to last month lifts this month's levels
  const late = hand('swim', on(11, 28), 60);
  assert.deepEqual([monthChallenge(months, NOW).base, monthChallenge([...months, late], NOW).base], [240, 270]);
});

test('the rider\'s own streak badges count a day added by hand; every other badge stays where it was', () => {
  const mine = [ride('r-mo', at(14, 18)), ride('r-we', at(16, 18)), workout('w-we', at(16, 19))];
  const group = (list, id) => badgeBoard(list, { now: at(16, 20) }).groups.find((g) => g.id === id);
  assert.deepEqual(group(mine, 'streak').earned, []);
  for (const sport of HAND_SPORTS) {
    const h = hand(sport, at(15, 18), 30);
    const all = [...mine, h];
    assert.deepEqual(group(all, 'streak').earned, [{ threshold: 3, rideId: 'r-we', date: at(16, 18) }], `${sport}: three days in a row`);
    assert.equal(group(all, 'streak').value, 3);
    const others = (list) => badgeBoard(list, { now: at(16, 20) }).groups.filter((g) => g.id !== 'streak');
    assert.deepEqual(others(all), others(mine), `${sport}: rides, distance, time, the longest ride, workouts, reps`);
    assert.deepEqual(others(all).map((g) => g.id), ['rides', 'distance', 'time', 'longest', 'workouts', 'reps']);
    // the day that completes a run may be the one added by hand: the badge is the rider's own all the same
    const last = hand(sport, at(17, 18), 30);
    assert.deepEqual(badgesOfRide([...mine, hand(sport, at(15, 18), 30), last, hand(sport, at(18, 18), 30)], last.id).map((x) => x.group), []);
    const third = hand(sport, at(16, 18), 30);
    assert.deepEqual(badgesOfRide([ride('r-mo', at(14, 18)), hand(sport, at(15, 18), 30), third], third.id).map((x) => [x.group, x.threshold]), [['streak', 3]]);
  }
});

test('the widget\'s week and the Sunday reminder count it', async () => {
  const football = hand('football', at(18, 18), 45);
  const w0 = widgetWeek(BASE, SETTINGS, { now: NOW, t });
  const w1 = widgetWeek([...BASE, football], SETTINGS, { now: NOW, t });
  assert.deepEqual([w0.minutes, w0.goal, w0.strength, w0.streak], [100, 140, 'Strength · 1 of 2 days', '2 weeks in a row']);
  assert.deepEqual([w1.minutes, w1.goal, w1.strength, w1.streak], [145, 140, 'Strength · 1 of 2 days', '3 weeks in a row']);
  assert.equal(widgetWeek([...BASE, hand('strength', at(18, 18), 45)], SETTINGS, { now: NOW, t }).strength, 'Strength · 2 of 2 days · done');

  const ctx = await rider({ goals: { weeklyMinutes: GOAL } });
  const sunday = at(20, 12);
  assert.equal(phoneReminder('week', ctx, { now: sunday, records: BASE }).text, '100 of 140 min so far. 40 min to go today.');
  for (const sport of HAND_SPORTS) {
    assert.equal(phoneReminder('week', ctx, { now: sunday, records: [...BASE, hand(sport, at(18, 18), 45)] }).text,
      '145 of 140 min: goal reached. Well done!', sport);
  }
});

// ---- what must not move (section 7, second list) ------------------------------------------------------------------------

const LOOKUPS = Object.freeze({ strength: strengthWorkoutById, bike: (id) => LIBRARY.find((w) => w.id === id) ?? null,
  outdoor: (id) => outdoorWorkoutById(id, null), session: () => null, bikeOn: true });
const IN = ['weeklyMinutes', 'dayStreak', 'goalStreak', 'monthlyMinutes', 'time', 'history', 'backupReminder', 'installCard', 'workoutsFilter'];
const OUT = ['rides', 'distance', 'speed', 'power', 'powerCurve', 'ftp', 'records', 'rideGates', 'zoneMinutes', 'race', 'rideBadges',
  'ridePicture', 'exports', 'recalculate', 'bikePlans', 'lastRide', 'coach', 'workoutCount', 'exercisePrs', 'lastTime', 'strengthBadges',
  'monthlyWorkouts'];

for (const sport of HAND_SPORTS) {
  test(`${sport} by hand, even 600 minutes: nothing for rides, kilometres, power, records, workouts, badges, the bike plan, "Do it again", calories`, () => {
    const h = hand(sport, at(18, 18), 600);
    const all = [...BASE, h];
    for (const key of IN) assert.equal(countsIn(h, key), true, key);
    for (const key of OUT) assert.equal(countsIn(h, key), false, key);
    for (const key of [...IN, ...OUT, 'load', 'kcal', 'strengthDays', 'upNext']) assert.ok(Object.hasOwn(SCOPES, key), key);

    // rides, kilometres, work, calories, load, zones: the totals of every period
    const same = (t1, t0) => assert.deepEqual(without(t1, 'seconds', 'activities', 'goalSec', 'others'), without(t0, 'seconds', 'activities', 'goalSec', 'others'));
    same(rideTotals(all), rideTotals(BASE));
    assert.deepEqual([rideTotals(BASE).rides, rideTotals(BASE).workouts, rideTotals(BASE).kcal > 0, rideTotals(BASE).distance > 0], [14, 2, true, true]);
    for (const period of ['week', 'month', 'year']) periodTotals(all, period).forEach((p, i) => same(p, periodTotals(BASE, period)[i]));
    assert.deepEqual(dailyLoad(all), dailyLoad(BASE), 'no training load');

    // records, live bests, the power estimate, the next ride's records
    assert.deepEqual(without(rideRecords(all, { now: NOW }), 'longestStreak'), without(rideRecords(BASE, { now: NOW }), 'longestStreak'));
    assert.deepEqual([rideRecords(all, { now: NOW }).longestRide.rideId, rideRecords(all, { now: NOW }).longestRide.sec], ['r-d1', 5400]);
    assert.deepEqual(liveBests(all), liveBests(BASE));
    assert.deepEqual(eftp(all, { now: NOW }), eftp(BASE, { now: NOW }));
    const next = ride('r-next', at(19, 9), 100);
    const prs = (list) => achievements(next, list, SETTINGS).filter((x) => x.type === 'pr');
    assert.deepEqual(prs(BASE).map((x) => [x.key, x.value, x.prev]), [['longestRide', 6000, 5400], ['farthestRide', 40000, 36000]]);
    assert.deepEqual(prs(all), prs(BASE), 'ten hours by hand take no record away');
    assert.deepEqual(achievements(h, BASE, SETTINGS).filter((x) => x.type === 'pr' || x.type === 'goal'), []);

    // counted workouts, the workouts challenge, the strength badges, the year's strength
    assert.equal(isCountedWorkout(h), false);
    assert.deepEqual(strengthMeasures(h), { workouts: 0, sets: 0, reps: 0, kg: 0, holdSec: 0 });
    assert.deepEqual(workoutChallengeOverview(all, { now: NOW }), workoutChallengeOverview(BASE, { now: NOW }));
    assert.equal(workoutChallengeOverview(BASE, { now: NOW }).current.count, 2);
    assert.deepEqual(yearStrength(all, 2026), yearStrength(BASE, 2026));
    const badges = (list) => badgeBoard(list, { now: NOW }).groups.filter((g) => g.id !== 'streak');
    assert.deepEqual(badges(all), badges(BASE));
    assert.equal(streak([h], NOW).withWorkouts, false, 'it is no workout that keeps a streak by itself');

    // the bike training plan
    const state = newPlanState('get-started', { start: at(7), days: ['MO', 'WE', 'FR'] });
    assert.equal(rideSession(h), null);
    assert.equal(planAfterRide(state, h), null);
    assert.deepEqual(planStatus(planById('get-started'), state, { now: NOW, rides: all }), planStatus(planById('get-started'), state, { now: NOW, rides: BASE }));

    // "Do it again": the newest record of all offers nothing
    const picks = (list) => recentPicks(list, { lookups: LOOKUPS, settings: SETTINGS });
    assert.deepEqual(picks(all), picks(BASE));
    assert.deepEqual(picks(BASE).map((p) => p.key), ['f:walk', 's:st-core-10', 'r']);
    assert.deepEqual(picks([h]), []);

    // calories and the food budget, on a day with a ride as well
    const day = [...BASE, ride('r-d18', at(18, 7), 30)];
    assert.deepEqual([workoutKcalOn(day, dayKey(18)), workoutKcalOn([...day, h], dayKey(18)), workoutKcalOn([h], dayKey(18))], [240, 240, 0]);
    const budget = dayGoal({ settings: SETTINGS, records: day, now: NOW });
    assert.deepEqual([budget.kind, budget.workouts], ['worked', 240]);
    assert.deepEqual(dayGoal({ settings: SETTINGS, records: [...day, h], now: NOW }), budget);
  });
}

// ---- 8a: a strength day ------------------------------------------------------------------------------------------------

test('8a: strength by hand of 10 minutes or more makes its day a strength day, and stays no counted workout', () => {
  const days = (...list) => [...strengthDayKeys(list)].sort();
  assert.equal(COUNTING.streakDaySec, 600);
  assert.deepEqual(days(hand('strength', at(18, 18), 10)), [dayKey(18)]);
  assert.deepEqual(days(hand('strength', at(18, 18), 600)), [dayKey(18)]);
  assert.deepEqual(days(hand('strength', at(18, 18), 9)), []);
  assert.deepEqual(days(hand('strength', at(18, 8), 5), hand('strength', at(18, 18), 5)), [], 'one entry of 10 minutes: short ones are not added up');
  for (const sport of HAND_SPORTS.filter((s) => s !== 'strength')) assert.deepEqual(days(hand(sport, at(18, 18), 600)), [], sport);
  assert.deepEqual([...strengthDayKeys([hand('strength', at(18, 18), 30)], { now: at(18, 12) })], [], 'not before it began');
  assert.deepEqual(days({ ...hand('strength', at(18, 18), 30), source: 'sim' }), [], 'only what was added by hand');
  assert.deepEqual(days(timed('c1', at(18, 18), 30)), [], 'timed cardio of a session is none');
  // beside sets: nothing is taken away, and a day is one day
  assert.deepEqual(days(workout('w1', at(18, 8), 2)), []);
  assert.deepEqual(days(workout('w1', at(18, 8), 2), hand('strength', at(18, 18), 30)), [dayKey(18)]);
  assert.deepEqual(days(workout('w1', at(18, 8), 9), hand('strength', at(18, 18), 30), hand('strength', at(17, 18), 30)), [dayKey(17), dayKey(18)]);
  assert.deepEqual(days(workout('w1', at(18, 8), 2), workout('w2', at(18, 9), 1), hand('run', at(18, 18), 30)), [dayKey(18)], 'sets still add up');

  const h = hand('strength', at(18, 18), 60);
  assert.deepEqual([isCountedWorkout(h), countsIn(h, 'workoutCount'), countsIn(h, 'strengthBadges')], [false, false, false]);
  assert.deepEqual([countsIn(h, 'strengthDays'), countsIn(h, 'upNext'), countsIn(h, 'strengthDay')], [true, true, true]);
  for (const sport of HAND_SPORTS.filter((s) => s !== 'strength')) assert.equal(countsIn(hand(sport, at(18, 18), 60), 'strengthDays'), false, sport);
  assert.equal(countsIn(workout('w1', at(18, 8)), 'strengthDays'), true);
});

test('8a: the week\'s strength days, the workout that reaches the goal and the coach follow; the goal shows for strength by hand, too', () => {
  const h = hand('strength', at(18, 18), 30);
  const week = (list) => without(strengthDaysThisWeek(list, { now: NOW, goal: 2 }), 'goal');
  assert.deepEqual(week(BASE), { days: 1, met: false, dayKeys: [dayKey(15)] });
  assert.deepEqual(week([...BASE, h]), { days: 2, met: true, dayKeys: [dayKey(15), dayKey(18)] });
  assert.deepEqual(week([...BASE, hand('strength', at(18, 18), 9)]), week(BASE));
  assert.deepEqual(week([...BASE, hand('football', at(18, 18), 90)]), week(BASE));

  // the goal shows once a strength workout was recorded or strength was added by hand: who adds strength does strength
  assert.equal(strengthGoalShown([h], 2), true);
  assert.equal(strengthGoalShown([hand('strength', at(18, 18), 5)], 2), true, 'however short, as a workout of one set');
  assert.equal(strengthGoalShown([h], 0), false, 'never with the goal off');
  for (const sport of HAND_SPORTS.filter((s) => s !== 'strength')) assert.equal(strengthGoalShown([hand(sport, at(18, 18), 60)], 2), false, sport);
  assert.equal(strengthGoalShown([{ ...h, source: 'sim' }], 2), false, 'only what was added by hand');
  assert.equal(strengthGoalShown([{ ...h, demo: true }], 2), strengthGoalShown([{ ...workout('w1', at(15, 18)), demo: true }], 2), 'a demo as a demo workout');
  assert.equal(strengthGoalShown([hand('football', at(18, 18), 60), workout('w1', at(15, 18))], 2), true);
  assert.equal(strengthGoalShown([h, workout('w1', at(15, 18))], 0), false);

  // "2 of 2 days" is said on a recorded workout: after Monday's strength by hand, Tuesday's workout reaches the goal
  const monday = hand('strength', at(14, 18), 30);
  const tuesday = workout('w-tu', at(15, 18));
  assert.deepEqual(without(reachedStrengthGoal([monday, tuesday], tuesday, { goal: 2 }), 'goal'), { days: 2, met: true, dayKeys: [dayKey(14), dayKey(15)] });
  assert.equal(reachedStrengthGoal([tuesday], tuesday, { goal: 2 }), null);
  assert.equal(reachedStrengthGoal([tuesday, h], h, { goal: 2 }), null, 'never on the entry by hand itself');

  // the coach's weeks
  const weeks = (list) => summarize({ settings: SETTINGS, records: list }, { now: NOW }).parts.workouts.weeks.map((w) => w.strengthDays);
  assert.deepEqual([weeks(BASE), weeks([...BASE, h])], [[1, 1, 0, 0], [2, 1, 0, 0]]);
});

test('8a: Up next suggests Core 10 from Thursday on only while the week has no strength day, by hand or not', () => {
  const thursday = at(17, 12);
  const kind = (...list) => upNext({ plans: [], records: list, now: thursday, lookups: LOOKUPS }).kind;
  assert.equal(kind(), 'suggest');
  assert.equal(kind(hand('strength', at(15, 18), 30)), 'plan');
  assert.equal(kind(hand('strength', at(15, 18), 9)), 'suggest', 'nine minutes are no strength day');
  assert.equal(kind(hand('run', at(15, 18), 60), hand('other', at(16, 18), 60)), 'suggest');
  assert.equal(kind(hand('strength', at(11, 18), 30)), 'suggest', 'last week\'s is last week\'s');
  assert.deepEqual([strengthThisWeek([hand('strength', at(15, 18), 30)], thursday), strengthThisWeek([hand('swim', at(15, 18), 30)], thursday)], [true, false]);
});

// ---- 8b: an entry by hand answers a planned item of its day, by its sport ---------------------------------------------------

const WALK = { type: 'outdoor', id: 'ow-brisk-walk' };
const EASY_RUN = { type: 'outdoor', id: 'ow-easy-run' };
const TEMPO = { type: 'outdoor', id: 'ow-tempo' };
const RIDE_OUT = { type: 'outdoor', id: 'ow-ride-intervals' };
const LEGS = { type: 'strength', id: 'st-legs' };
const CORE = { type: 'strength', id: 'st-core-10' };
const STEADY = { type: 'bike', id: 'steady-30' };
const RIDE = { type: 'ride', sec: 1800 };
const COMBO = { id: 'cm-a', name: 'Walk and core', parts: [{ type: 'outdoor', sport: 'walk', sec: 1200 }, CORE] };
const SESSION = { type: 'session', id: 'cm-a' };
const PLAN_LOOKUPS = { ...LOOKUPS, session: (id) => (id === COMBO.id ? COMBO : null) };

const weekly = (what, ...days) => ({ what, rule: { start: '2026-12-01', freq: 'week', every: 1, days } });
const planOf = (entries) => validatePlan({ id: 'mp-a', name: 'A', createdAt: at(1, 9), updatedAt: at(1, 9),
  entries: entries.map((e, i) => ({ id: `e${i + 1}`, ...e })) });
const look = (entries, now, list = []) => upNext({ plans: [planOf(entries)], records: list, now, lookups: PLAN_LOOKUPS });
/** What Up next shows: "today:<what>", else "from:<day>:<what>" for what is offered once more, else the kind. */
const shows = (...args) => {
  const x = look(...args);
  const name = (item) => item.id ?? item.sec;
  if (x.kind === 'today') return `today:${name(x.item)}${x.more ? `+${x.more}` : ''}`;
  return x.open ? `from:${Number(x.open.key.slice(8))}:${name(x.open.item)}` : x.kind;
};

test('8b: the one mapping, sport by sport', () => {
  const ITEMS = { ride: RIDE, bike: STEADY, 'walk outside': WALK, 'run outside': EASY_RUN, 'ride outside': RIDE_OUT, legs: LEGS, core: CORE,
    'warm-up': { type: 'strength', id: 'st-warmup' }, stretch: { type: 'strength', id: 'st-stretch' }, yoga: { type: 'strength', id: 'st-yoga-flow' },
    pilates: { type: 'strength', id: 'st-pilates-core' }, session: SESSION };
  const ANSWERS = { ride: ['ride', 'bike', 'ride outside'], walk: ['walk outside'], run: ['run outside'], swim: [], football: [],
    strength: ['legs', 'core', 'warm-up'], other: [] };
  assert.deepEqual(Object.keys(ANSWERS), [...HAND_SPORTS]);
  for (const [name, what] of Object.entries(ITEMS)) {
    const item = liveItem(what, PLAN_LOOKUPS);
    assert.ok(item, name);
    for (const sport of HAND_SPORTS) {
      for (const minutes of [5, 600]) {
        assert.equal(handAnswers(item, hand(sport, at(18, 18), minutes)), ANSWERS[sport].includes(name), `${sport} of ${minutes} min for ${name}`);
      }
    }
    assert.equal(handAnswers(item, hand('pilates', at(18, 18))), false, 'a sport of a newer app is "other"');
    for (const r of [ride('r1', at(18, 18)), workout('w1', at(18, 18)), outside('o1', 'walk', at(18, 18)), timed('c1', at(18, 18)), null]) {
      assert.equal(handAnswers(item, r), false, 'only what was added by hand');
    }
  }
  assert.equal(handAnswers(null, hand('ride', at(18, 18))), false);
  // your own workouts go by what they are
  const own = (sport) => ({ type: 'outdoor', id: 'ow-own', workout: { id: 'ow-own', sport } });
  assert.deepEqual(['walk', 'run', 'ride'].map((s) => handAnswers(own(s), hand('walk', at(18, 18)))), [true, false, false]);
});

test('8b: today\'s item is done by an entry by hand of today, of any length; another day\'s or another sport\'s leaves it', () => {
  const today = at(18, 12);   // Friday
  const plan = [weekly(WALK, 'FR')];
  assert.equal(shows(plan, today), 'today:ow-brisk-walk');
  assert.equal(shows(plan, today, [hand('walk', at(18, 8), 5)]), 'next');
  assert.equal(look(plan, today, [hand('walk', at(18, 8), 5)]).doneToday, true);
  assert.equal(shows(plan, today, [hand('run', at(18, 8), 60)]), 'today:ow-brisk-walk');
  assert.equal(shows(plan, today, [hand('walk', at(17, 8), 60)]), 'today:ow-brisk-walk', 'yesterday\'s walk is yesterday\'s');
  assert.equal(shows(plan, today, [hand('walk', at(18, 18), 60)]), 'today:ow-brisk-walk', 'not before it began');
  assert.equal(shows(plan, today, [{ ...hand('walk', at(18, 8), 60), source: 'sim' }]), 'today:ow-brisk-walk');

  // several items: each by its sport, and one entry of strength answers every strength workout of the day (a limit written down)
  const full = [weekly(RIDE, 'FR'), weekly(STEADY, 'FR'), weekly(LEGS, 'FR'), weekly(CORE, 'FR'), weekly({ type: 'strength', id: 'st-yoga-flow' }, 'FR'), weekly(EASY_RUN, 'FR')];
  assert.equal(shows(full, today), 'today:1800+5');
  assert.equal(shows(full, today, [hand('ride', at(18, 8), 10)]), 'today:st-legs+3');
  assert.equal(shows(full, today, [hand('ride', at(18, 8), 10), hand('strength', at(18, 9), 10)]), 'today:st-yoga-flow+1');
  assert.equal(shows(full, today, [hand('ride', at(18, 8), 10), hand('strength', at(18, 9), 10), hand('run', at(18, 10), 10)]), 'today:st-yoga-flow');
  assert.equal(shows(full, today, [hand('swim', at(18, 8), 600), hand('football', at(18, 9), 600), hand('other', at(18, 10), 600)]), 'today:1800+5');
  for (const [what, sport] of [[RIDE, 'ride'], [STEADY, 'ride'], [RIDE_OUT, 'ride'], [WALK, 'walk'], [EASY_RUN, 'run'], [LEGS, 'strength']]) {
    const item = liveItem(what, PLAN_LOOKUPS);
    assert.equal(itemDone(item, [], today), false);
    assert.equal(itemDone(item, [hand(sport, at(18, 8), 5)], today), true, `${sport} for ${what.id ?? 'a ride'}`);
    assert.equal(itemDone(item, [hand(sport, at(17, 8), 5)], today), false);
  }

  // no entry by hand answers a session, whatever its parts are
  const session = [weekly(SESSION, 'FR')];
  assert.equal(shows(session, today, [hand('walk', at(18, 8), 30), hand('strength', at(18, 9), 30)]), 'today:cm-a');

  // what pedalling offers to start (the plan's items of today not done yet)
  const ctx = { settings: SETTINGS, library: { get: () => ({ workouts: [], combos: [], plans: [planOf([weekly(RIDE, 'FR'), weekly(LEGS, 'FR')])], outdoor: [] }) } };
  assert.deepEqual(todaysItems(ctx, [], today).map((x) => x.type), ['ride', 'strength']);
  assert.deepEqual(todaysItems(ctx, [hand('ride', at(18, 8), 20)], today).map((x) => x.type), ['strength']);
  assert.deepEqual(todaysItems(ctx, [hand('swim', at(18, 8), 20)], today).map((x) => x.type), ['ride', 'strength']);
});

test('8b: "From Tuesday" is not offered again once an entry by hand of that day answered it', () => {
  const wednesday = at(16, 12);
  const plan = [weekly(WALK, 'TU')];
  assert.equal(shows(plan, wednesday), 'from:15:ow-brisk-walk');
  assert.equal(shows(plan, wednesday, [hand('walk', at(15, 19), 5)]), 'next');
  assert.equal(shows(plan, wednesday, [hand('run', at(15, 19), 60)]), 'from:15:ow-brisk-walk');
  assert.equal(shows(plan, wednesday, [hand('football', at(15, 19), 90)]), 'from:15:ow-brisk-walk');
  assert.equal(shows(plan, at(17, 12), [hand('walk', at(16, 19), 30)]), 'next', 'done a day late counts, as for a recording');
  assert.equal(shows(plan, at(17, 12)), 'from:15:ow-brisk-walk');
  assert.equal(shows(plan, wednesday, [hand('swim', at(16, 8), 30)]), 'next', 'a day with something done offers nothing, as before');
  // a planned ride, a bike workout, strength
  for (const [what, sport] of [[RIDE, 'ride'], [STEADY, 'ride'], [RIDE_OUT, 'ride'], [EASY_RUN, 'run'], [LEGS, 'strength']]) {
    const name = what.id ?? what.sec;
    assert.equal(shows([weekly(what, 'TU')], wednesday), `from:15:${name}`);
    assert.equal(shows([weekly(what, 'TU')], wednesday, [hand(sport, at(15, 19), 5)]), 'next', `${sport} for ${name}`);
    assert.equal(shows([weekly(what, 'TU')], wednesday, [hand('other', at(15, 19), 600)]), `from:15:${name}`);
  }
  assert.equal(shows([weekly(SESSION, 'TU')], wednesday, [hand('walk', at(15, 8), 30), hand('strength', at(15, 9), 30)]), 'from:15:cm-a');
  assert.equal(shows([weekly({ type: 'strength', id: 'st-yoga-flow' }, 'TU')], wednesday, [hand('strength', at(15, 9), 30)]), 'from:15:st-yoga-flow');
});

test('8b: one entry answers the items of its own day first: Monday\'s by hand does not answer Tuesday\'s a day early', () => {
  const wednesday = at(16, 12);
  // the same walk on both days
  const walks = [weekly(WALK, 'MO', 'TU')];
  assert.equal(shows(walks, wednesday), 'from:15:ow-brisk-walk');
  assert.equal(shows(walks, wednesday, [hand('walk', at(14, 19), 30)]), 'from:15:ow-brisk-walk', 'Monday\'s walk was Monday\'s');
  assert.equal(shows(walks, wednesday, [hand('walk', at(14, 19), 30), hand('walk', at(15, 19), 30)]), 'next');
  assert.equal(shows(walks, wednesday, [hand('walk', at(15, 19), 30)]), 'next', 'done since: as a recorded walk on Tuesday covers Monday\'s too (4.18.0)');
  // two different runs: by its sport Monday's run by hand is Monday's easy run, not Tuesday's tempo run
  const runs = [weekly(EASY_RUN, 'MO'), weekly(TEMPO, 'TU')];
  assert.equal(shows(runs, wednesday), 'from:15:ow-tempo');
  assert.equal(shows(runs, wednesday, [hand('run', at(14, 19), 30)]), 'from:15:ow-tempo');
  assert.equal(shows(runs, wednesday, [hand('run', at(15, 19), 30)]), 'next', 'done since: by its sport Tuesday\'s run stands for Monday\'s missed one as well');
  // strength on both days, a ride on both days, a ride and a bike workout
  assert.equal(shows([weekly(LEGS, 'MO'), weekly(CORE, 'TU')], wednesday, [hand('strength', at(14, 19), 30)]), 'from:15:st-core-10');
  assert.equal(shows([weekly(RIDE, 'MO', 'TU')], wednesday, [hand('ride', at(14, 19), 30)]), 'from:15:1800');
  assert.equal(shows([weekly(STEADY, 'MO'), weekly(RIDE, 'TU')], wednesday, [hand('ride', at(14, 19), 30)]), 'from:15:1800');
  // Monday had nothing for that sport: done a day early, as a recording counts (4.18.0)
  assert.equal(shows([weekly(LEGS, 'MO'), weekly(WALK, 'TU')], wednesday, [hand('walk', at(14, 19), 30)]), 'from:14:st-legs');
  assert.equal(shows([weekly(WALK, 'TU')], wednesday, [hand('walk', at(14, 19), 30)]), 'next');
  // a recording keeps 4.18.0's rule beside one by hand
  const steady = ride('r-mo', at(14, 18), 30, { goal: { type: 'workout', workout: { id: STEADY.id } } });
  assert.equal(shows([weekly(STEADY, 'MO'), weekly(RIDE, 'TU')], wednesday, [steady]), 'from:15:1800');
  assert.equal(shows([weekly(STEADY, 'MO'), weekly(RIDE, 'TU')], wednesday, [steady, hand('ride', at(15, 19), 5)]), 'next');
});

// ---- 9a: Health Connect ----------------------------------------------------------------------------------------------------

/** The app as js/native/bridge.js shows it, with Health Connect switched on and a widget. */
function healthApp() {
  const calls = [];
  const answers = { 'health.status': { available: 'ready', on: true, granted: [] }, 'health.writeSession': { written: 1 }, 'widget.update': { placed: 1 } };
  return { calls, ready: Promise.resolve({ protocol: 1, features: ['health', 'widget'] }),
    call(op, args) { calls.push({ op, args }); return Promise.resolve(answers[op] ?? null); },
    on: () => () => {}, ops: (op) => calls.filter((c) => c.op === op) };
}

test('9a: Health Connect gets no activity added by hand; every other record goes there as before', () => {
  for (const sport of HAND_SPORTS) {
    const h = hand(sport, at(18, 18), 45);
    assert.equal(healthSession(h, null, { version: 7 }), null, sport);
    assert.equal(healthSession({ ...h, name: 'Evening', notes: 'With Sam', updatedAt: at(19, 8) }, { t: [0, 1], hr: [120, 121] }), null, `${sport}, renamed`);
  }
  // the same record without the mark is what a session's bike part is: indoor cycling, as it was
  const plain = without(hand('swim', at(18, 18), 45), 'source', 'sport');
  assert.deepEqual(healthSession(plain, null, { version: 7 }), { id: plain.id, version: 7, sport: 'bike', start: at(18, 18), end: at(18, 18) + 45 * MIN,
    title: '', notes: '', hr: null, power: null, kcal: null, distanceM: null });
  const sports = [ride('r1', at(18, 8)), workout('w1', at(18, 9)), outside('o1', 'walk', at(18, 10)), outside('o2', 'run', at(18, 11)),
    treadmill('m1', at(18, 12)), timed('c1', at(18, 13))].map((r) => healthSession(r, null)?.sport);
  assert.deepEqual(sports, ['bike', 'strength', 'walk', 'run', 'treadmill', 'bike']);
  assert.deepEqual(healthSession(ride('r1', at(18, 8), 30), null, { version: 3 }), { id: 'r1', version: 3, sport: 'bike', start: at(18, 8), end: at(18, 8) + 30 * MIN,
    title: '', notes: '', hr: null, power: null, kcal: 240, distanceM: 12000 });
});

test('9a: saved, renamed or put back by Undo, nothing is written; the widget draws its minutes', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const app = healthApp();
    const handlers = new Map();
    const list = [...BASE];
    const ctx = { events: { on: (name, fn) => handlers.set(name, fn), emit: () => {} }, settings: SETTINGS,
      db: { rides: { list: async () => list, get: async () => null }, streams: { get: async () => null } } };
    const phone = startPhoneExtras(ctx, app);
    await settle();
    assert.equal((await phone.health.check()).on, true);
    const h = hand('swim', Date.now() - 50 * MIN, 45);
    list.push(h);
    handlers.get('ride-saved')({ id: h.id, ride: h, kind: 'cardio' });
    handlers.get('ride-updated')({ id: h.id, ride: { ...h, name: 'Pool' } });
    handlers.get('ride-saved')({ id: h.id, ride: h, kind: 'cardio', restored: true });
    await settle();
    assert.equal(await phone.health.saved(h, null), null);
    assert.deepEqual(app.ops('health.writeSession'), [], 'not on save, not on a rename, not on Undo');
    const r = ride('r-now', Date.now() - 40 * MIN, 30);
    list.push(r);
    handlers.get('ride-saved')({ id: r.id, ride: r, kind: 'ride' });
    await settle();
    assert.deepEqual(app.ops('health.writeSession').map((c) => [c.args.id, c.args.sport]), [['r-now', 'bike']], 'a ride still goes');
    mock.timers.tick(600);
    await settle();
    const drawn = app.ops('widget.update').at(-1).args;
    assert.equal(drawn.minutes, weekProgress(list, GOAL, Date.now()).minutes);
    assert.equal(drawn.minutes, weekProgress(list.filter((x) => !isHand(x)), GOAL, Date.now()).minutes + 45);
  } finally {
    mock.timers.reset();
  }
});

// ---- 9b: friends -------------------------------------------------------------------------------------------------------------

const C = { first: dayKey(14), last: dayKey(20) };   // a challenge among friends, this week
const friendsSee = (list, now = NOW) => ({
  cards: list.map((r) => sessionCard(r)).filter(Boolean),
  values: ['min', 'sessions', 'km', 'days'].map((metric) => challengeValue({ ...C, metric }, list, now)),
  goal: goalShare(list, SETTINGS, now),
  byLink: ['min', 'workouts'].map((x) => challengeProgress({ x, f: C.first, u: C.last, v: 100, md: 'goal' }, list, { now }).value),
});

test('9b: one rule for everything that goes to friends', () => {
  for (const sport of HAND_SPORTS) {
    const h = hand(sport, at(18, 18), 45);
    assert.equal(countsForFriends(h), false, sport);
    assert.equal(sessionCard(h), null, sport);
    assert.equal(sessionCard(h, { name: 'Five-a-side' }), null);
    assert.equal(recordValue({ x: 'min' }, h), 0);
    assert.equal(recordValue({ x: 'workouts' }, h), 0);
  }
  for (const r of BASE) assert.equal(countsForFriends(r), true, r.id);
  assert.deepEqual([countsForFriends(null), countsForFriends({ ...BASE[0], source: 'sim' }), countsForFriends({ id: 'x' })], [false, false, false]);
  assert.deepEqual(sessionCard(timed('c1', at(18, 18), 15)), { t: 'bike', sec: 900 }, 'timed cardio of a session keeps its card');
  assert.deepEqual([recordValue({ x: 'min' }, BASE[0]), recordValue({ x: 'workouts' }, workout('w1', at(18, 8)))], [1800, 1]);
});

for (const sport of HAND_SPORTS) {
  test(`9b, ${sport}: friends get the same cards and the same numbers with it and without it`, () => {
    // by hand on a day of its own, on a day with a ride, on the day that would join two rows, and enough to reach the goal
    const mine = [hand(sport, at(18, 18), 45), hand(sport, at(14, 7), 20), hand(sport, at(13, 9), 600), hand(sport, at(19, 9), 600)];
    const all = [...BASE, ...mine];
    const now = at(19, 20);
    const seen = friendsSee(all, now);
    assert.deepEqual(seen, friendsSee([...BASE], now));
    assert.equal(seen.cards.length, BASE.length);
    assert.deepEqual(seen.values, [100, 4, 18.6, 4]);
    assert.deepEqual([seen.goal.card.pct, seen.goal.card.done], [71, false]);
    assert.deepEqual(seen.byLink, [100, 1]);
    // the rider's own week is another number, and the record's page says why
    assert.deepEqual([weekProgress(all, GOAL, now).minutes, weekProgress(all, GOAL, now).met], [765, true]);
  });
}

/** Who takes part in Friends, with everything shared by itself; what was asked of the server is in `did`. */
function social(list, prefs = { session: 'friends', achievement: 'friends', goal: 'friends' }) {
  const did = { finished: [], shared: [], told: [], toasts: [], asked: 0 };
  const challenge = { id: 'c1', metric: 'min', state: 'in', ...C, sum: 0, rows: [{ who: {}, v: 0, me: true }] };
  const ctx = { settings: SETTINGS, db: { rides: { list: async () => list } }, ui: { toast: (text) => did.toasts.push(text) },
    social: { mode: 'on', shown: true, prefs: () => prefs, shareOf: () => null,
      finished: async (r) => { did.finished.push(r.id); return null; },
      share: async (what) => { did.shared.push(what.ref); return `s${did.shared.length}`; },
      challenges: async () => { did.asked += 1; return [challenge]; },
      challengeValue: async (id, v) => { did.told.push([id, v]); } } };
  return { ctx, did };
}

test('9b: saving an entry by hand shares nothing by itself, not a card, not a badge, not the goal it reached, not a number', async () => {
  // its day completes three days in a row and takes the week past the goal: both would be shared after a recording
  const before = [ride('r-mo', at(14, 18), 60), ride('r-tu', at(15, 18), 60)];
  mock.timers.enable({ apis: ['Date'], now: at(16, 20) });
  try {
    for (const sport of HAND_SPORTS) {
      const h = hand(sport, at(16, 18), 45);
      const { ctx, did } = social([...before, h]);
      await shareByItself(ctx, h);
      await settle();
      assert.deepEqual(did, { finished: [], shared: [], told: [], toasts: [], asked: 0 }, sport);
    }
    // the same day as a recording: the card, the badge, the goal and the number all go out
    const r = outside('o-we', 'walk', at(16, 18), 45);
    const { ctx, did } = social([...before, r]);
    await shareByItself(ctx, r);
    await settle();
    assert.deepEqual(did.finished, ['o-we']);
    assert.deepEqual(did.shared, ['badge:streak.3', 'goal:week:2026-12-14']);
    assert.deepEqual(did.told, [['c1', 165]]);
    assert.equal(did.toasts.length, 1);
  } finally {
    mock.timers.reset();
  }
});

test('9b: after a recording, the badge and the goal shared by themselves are worked out without what was added by hand', async () => {
  mock.timers.enable({ apis: ['Date'], now: at(16, 20) });
  try {
    // Tuesday by hand: the rider's own three days in a row and own goal; friends are told of neither
    const r = ride('r-we', at(16, 18), 90);
    const list = [ride('r-mo', at(14, 18), 30), hand('run', at(15, 18), 45), r];
    assert.deepEqual(badgesOfRide(list, 'r-we').map((x) => [x.group, x.threshold]), [['streak', 3], ['longest', 90]]);
    assert.equal(weekProgress(list, GOAL, at(16, 20)).met, true);
    const { ctx, did } = social(list);
    await shareByItself(ctx, r);
    await settle();
    assert.deepEqual(did.finished, ['r-we']);
    assert.deepEqual(did.shared, ['badge:longest.90'], 'no "3 days in a row", no "goal reached"');
    assert.deepEqual(did.told, [['c1', 120]]);
  } finally {
    mock.timers.reset();
  }
});

test('9b: what the feed\'s + offers, my number in a challenge and the row "Share with friends"', async () => {
  const now = at(19, 20);
  const mine = [hand('football', at(19, 16), 90), hand('strength', at(18, 18), 45), hand('walk', at(15, 7), 600)];
  const offers = async (list) => (await shareable(social(list).ctx, now)).map((x) => [x.kind, x.ref, x.card.pct ?? x.card.badge ?? x.card.sec]);
  const newestFirst = (list) => [...list].sort((a, b) => b.startedAt - a.startedAt);   // as rides.list() answers
  assert.deepEqual(await offers(newestFirst([...BASE, ...mine])), await offers(newestFirst([...BASE])));
  assert.deepEqual((await offers(newestFirst([...BASE, ...mine]))).slice(0, 4),
    [['session', 'm-d17', 1200], ['session', 'o-d16', 2400], ['session', 'w-d15', 900], ['goal', 'goal:week:2026-12-14', 71]]);
  assert.deepEqual(await offers(mine), [], 'nothing but entries by hand: nothing to offer');
  // a badge the rider has only thanks to a day added by hand (three days in a row) is his own: friends are not offered it
  const row = [ride('r-mo', at(14, 18), 30), hand('run', at(15, 18), 45), ride('r-we', at(16, 18), 40)];
  const refs = async (list) => (await shareable(social(newestFirst(list)).ctx, at(16, 20))).map((x) => x.ref);
  assert.deepEqual(badgeBoard(row, { now: at(16, 20) }).groups.find((g) => g.id === 'streak').earned.map((b) => b.threshold), [3], 'his own board has it');
  assert.deepEqual(await refs(row), await refs(row.filter((r) => !isHand(r))));
  assert.deepEqual((await refs(row)).filter((ref) => ref.startsWith('badge:streak')), []);
  assert.deepEqual((await refs([...row, outside('o-tu', 'run', at(15, 7), 45)])).filter((ref) => ref.startsWith('badge:streak')), ['badge:streak.3'],
    'with a recording on that day it is offered');

  const { ctx, did } = social(newestFirst([...BASE, ...mine]));
  await sendValues(ctx, null, now);
  assert.deepEqual(did.told, [['c1', 100]], 'the minutes friends count');

  for (const h of mine) assert.equal(friendsRow(ctx, h), null);
});

// ---- 9c: water ---------------------------------------------------------------------------------------------------------------

test('9c: an entry by hand raises no day\'s water goal, today or on a past day', async () => {
  const mine = HAND_SPORTS.map((sport, i) => hand(sport, at(12 + i, 17), 60 + i * 90));   // the 12th to the 18th, one to ten hours
  const all = [...BASE, ...mine];
  assert.deepEqual([...workoutSecByDay(all)], [...workoutSecByDay(BASE)]);
  assert.deepEqual([...workoutSecByDay(mine)], []);
  assert.equal(workoutSecByDay(mine, { hand: true }).get(dayKey(18)), 600 * 60);
  assert.equal(workoutSecByDay(all, { hand: true }).get(dayKey(14)), 30 * 60 + 240 * 60);
  assert.equal(workoutSecByDay(all).get(dayKey(14)), 30 * 60, 'a ride of that day still counts');

  // the goal as every page works it out, day by day: 1,800 ml for 60 kg, 400 ml more after the ride of the 12th (45
  // minutes, drunk to the millilitre that day), 250 ml more after Monday's half-hour ride
  const ctx = await rider({ logs: { water: [{ id: 'd18', at: at(18, 10), ml: 1800, drink: 'water' }, { id: 'd13', at: at(13, 10), ml: 1800, drink: 'water' },
    { id: 'd12', at: at(12, 10), ml: 2200, drink: 'tea' }, { id: 'd14', at: at(14, 10), ml: 1800, drink: 'water' }] } });
  const goalOf = (list) => (key) => waterGoal(ctx.settings, { now: NOW, sec: workoutSecByDay(list).get(key) ?? 0 });
  for (let d = 1; d <= 20; d += 1) assert.equal(goalOf(all)(dayKey(d)), goalOf(BASE)(dayKey(d)), dayKey(d));
  assert.deepEqual([goalOf(all)(dayKey(18)), goalOf(all)(dayKey(13)), goalOf(all)(dayKey(12)), goalOf(all)(dayKey(14))], [1800, 1800, 2200, 2050]);
  assert.deepEqual([goalReached(1800, goalOf(all)(dayKey(13))), goalReached(2200, goalOf(all)(dayKey(12)))], [true, true], 'a day that was reached stays reached');

  // Today's tile, on the day itself
  const tile = (list) => without(waterTile.data(ctx, { now: NOW, records: list }), 'action');
  assert.deepEqual(tile([...all]), tile([...BASE]));
  assert.deepEqual([tile([...all]).sub, tile([...all]).done], ['of 1800 ml', true]);
  assert.equal(tile([...BASE, ride('r-d18', at(18, 7), 60)]).done, false, 'an hour of riding asks for half a litre more');

  // the week of health on Progress and the water days in a row: past days
  const week = (list, monday) => healthWeek({ settings: ctx.settings, logs: { water: ctx.health.water.entries() }, weights: [], records: list, week: monday, now: NOW })
    .find((row) => row.id === 'water').days.map((d) => d.state);
  assert.deepEqual(week(all, dayKey(7)), week(BASE, dayKey(7)));
  assert.deepEqual(week(all, dayKey(7)).slice(5), ['met', 'met'], 'Saturday the 12th and Sunday the 13th');
  assert.deepEqual(week(all, dayKey(14)), ['some', 'none', 'none', 'none', 'met', 'ahead', 'ahead']);
  const row = (list, today) => waterStreak(ctx.health.water.entries(), today, goalOf(list));
  assert.deepEqual([row(all, dayKey(13)), row(BASE, dayKey(13)), row(all, dayKey(18)), row(BASE, dayKey(18))], [2, 2, 1, 1]);

  // the coach's summary: today's goal and the days reached
  const water = (list) => summarize({ settings: ctx.settings, records: list, water: ctx.health.water.entries() }, { now: NOW }).parts.water;
  assert.deepEqual(water(all), water(BASE));
  assert.deepEqual([water(all).goalMl, water(all).met, water(all).days], [1800, 2, 3], 'of the three days before today, the 12th and the 13th');
});

test('9c: the water reminder stays quiet after an entry by hand; a recording still raises the goal', async (tc) => {
  const now = at(14, 10);
  const list = [];
  const ctx = await rider({ health: { water: { remind: { from: '09:00', to: '19:00', every: 120 } } }, rides: list,
    logs: { water: [{ id: 'w1', at: at(14, 9), ml: 1800, drink: 'water' }] } });
  const app = fakeApp(['water']);
  const later = await phoneOf(tc, ctx, app, now);
  const quiet = () => app.puts().at(-1).slots.map((s) => s.quiet);
  assert.ok(quiet().every((q) => q === at(15, 0)), 'the goal is reached: quiet until midnight');
  const sent = app.puts().length;
  for (const sport of HAND_SPORTS) {
    const h = hand(sport, at(14, 7), 120);
    list.push(h);
    ctx.events.emit('ride-saved', { id: h.id, ride: h, kind: 'cardio' });
    await later();
  }
  assert.equal(app.puts().length, sent, 'nothing new to tell the app');
  assert.ok(quiet().every((q) => q === at(15, 0)));
  assert.ok(phoneReminder('water', ctx, { now, sec: workoutSecByDay(list).get(dayKey(14)) ?? 0 }).slots.every((s) => s.quiet === at(15, 0)));
  const r = ride('r1', at(14, 8), 60);
  list.push(r);
  ctx.events.emit('ride-saved', { id: r.id, ride: r, kind: 'ride' });
  await later();
  assert.ok(quiet().every((q) => q === 0), 'an hour on the bike: half a litre more, it may ring again');
});

test('9c: how often somebody trains still counts the days added by hand (the setup\'s first answer)', () => {
  const twice = [8, 10, 15, 17].map((d) => hand('football', at(d, 18), 90));   // twice a week for two weeks
  assert.equal(oftenFrom(twice, NOW), 'some');
  assert.equal(oftenFrom([], NOW), null);
  assert.equal(oftenFrom(twice.map((h, i) => ride(`r${i}`, h.startedAt, 90)), NOW), 'some', 'as recordings would');
});

// ---- 9d: the player's first-workout hints, and a session ---------------------------------------------------------------

test('9d: an entry by hand is not "a workout done before" for the player\'s hints', () => {
  const mine = HAND_SPORTS.map((sport, i) => hand(sport, at(10 + i, 18), 60));
  assert.equal(workoutsBefore(mine), 0, 'the safety line still shows, "Keep this screen on" too');
  assert.equal(workoutsBefore([...mine, ride('r1', at(9, 8)), { ...workout('w0', at(9, 9)), source: 'sim' }]), 0);
  assert.equal(workoutsBefore([...mine, workout('w1', at(9, 9)), outside('o1', 'run', at(9, 10)), timed('c1', at(9, 11))]), 3, 'as before');
  assert.equal(workoutsBefore(null), 0);
  const src = read('js/ui/views/train.js');
  assert.match(src, /strengthCount = workoutsBefore\(list\);/);
  assert.match(src, /safety: strengthCount === 0/);
});

test('9d: an entry by hand never becomes part of a session (a session can be shared by picture and link)', () => {
  const r = ride('r1', at(18, 17), 30);
  const w = workout('w1', at(18, 18));
  const h = hand('strength', at(18, 18, 20), 30);
  assert.deepEqual(joinOptions([r, w, h], r).loose.map((x) => x.id), ['w1'], 'not offered beside another activity');
  assert.deepEqual(joinOptions([r, w, h], h), { runs: [], loose: [] }, 'and nothing is offered for it');
  assert.deepEqual(joinPlan([r, w, h], { ids: ['r1', h.id], name: 'Evening' }), []);
  const joined = joinPlan([r, w, h], { ids: ['r1', 'w1', h.id], name: 'Evening' });
  assert.deepEqual(joined.map(([id, patch]) => [id, patch.combo.index, patch.combo.count]), [['r1', 0, 2], ['w1', 1, 2]]);
  const session = [{ ...r, ...{ combo: joined[0][1].combo } }, { ...w, ...{ combo: joined[1][1].combo } }, h];
  assert.deepEqual(joinPlan(session, { ids: [h.id], runId: joined[0][1].combo.id }), [], 'nor is it added to one that exists');
  // the same three as recordings do join
  const c = timed('c1', at(18, 18, 20), 30);
  assert.equal(joinPlan([r, w, c], { ids: ['r1', 'w1', 'c1'], name: 'Evening' }).length, 3);
});

// ---- 9e: the coach ---------------------------------------------------------------------------------------------------------

test('9e: the coach reads the sport and that it was added by hand, never "Cardio"', () => {
  const WORDS = { ride: 'Ride', walk: 'Walk', run: 'Run', swim: 'Swim', football: 'Football', strength: 'Strength', other: 'Activity' };
  assert.deepEqual(Object.keys(WORDS), [...HAND_SPORTS]);
  for (const sport of HAND_SPORTS) {
    const s = summarize({ settings: SETTINGS, records: [hand(sport, at(18, 18), 45)] }, { now: NOW });
    const item = s.parts.workouts.days.at(-1).items[0];
    assert.deepEqual([item.hand, item.kind, item.min, item.sets, item.distanceM], [sport, 'cardio', 45, null, null]);
    const text = summaryText(summaryLines(s));
    assert.ok(text.includes(`Fri: ${WORDS[sport]} 45 min (added by hand)`), `${sport}: ${text}`);
    assert.doesNotMatch(text, /Cardio/);
  }
  // beside recordings, which read as before
  const day = [ride('r1', at(18, 7), 30), timed('c1', at(18, 8), 15), hand('football', at(18, 18), 45), hand('pilates', at(18, 19), 20)];
  const text = summaryText(summaryLines(summarize({ settings: SETTINGS, records: day }, { now: NOW })));
  assert.ok(text.includes('Fri: Bike 30 min 12.00 km; Cardio 15 min; Football 45 min (added by hand); Activity 20 min (added by hand)'), text);
  for (const d of [en, fr, de]) {
    for (const key of ['ai.sum.hand', 'hand.sport.swim', 'hand.sport.football']) assert.ok(d[key], key);
    for (const key of ['ai.sum.sport.swim', 'ai.sum.sport.football']) assert.equal(key in d, false, `${key}: Swim and Football are the sheet's words`);
    assert.match(d['ai.sum.hand'], /^\{x\} \(.+\)$/);
  }
  assert.deepEqual([fr['ai.sum.hand'], de['ai.sum.hand']], ['{x} (ajout à la main)', '{x} (von Hand hinzugefügt)']);
  // it is the last of the coach's block; Swim and Football are the sheet's own words (hand.sport.*), said once
  const block = read('js/i18n/en.js').split('// ---- end 4.0 coach ----')[0].trimEnd().split('\n').slice(-1).map((line) => line.trim().split(':')[0]);
  assert.deepEqual(block, ['\'ai.sum.hand\'']);
});

// ---- the documents ---------------------------------------------------------------------------------------------------------

test('ARCHITECTURE §11.6 says it: page code on both sides, no bridge call, never to Health Connect', () => {
  const doc = read('docs/ARCHITECTURE.md');
  const rowOf = (name) => doc.split('\n').find((line) => line.startsWith(`| ${name} |`));
  assert.match(rowOf('An activity added by hand (4.19)'), /^\| An activity added by hand \(4\.19\) \| yes \| same \| the page's own on both sides.*\(D84\).*no bridge call.*\|$/);
  assert.match(rowOf('Health Connect'), /rides and workouts as exercise sessions \(never an activity added by hand, 4\.19: `healthSession` answers null for it, D84\)/);
  assert.match(read('docs/health/water.md'), /An activity added by hand \(4\.19\.0\) adds nothing\./);
  assert.match(read('docs/health/coach.md'), /An activity added by hand \(4\.19\.0\) goes by its sport and says so: "Football 45 min \(added by hand\)", never "Cardio"\./);
});

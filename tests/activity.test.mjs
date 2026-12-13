// js/core/activity.js (2.0 S0; ARCHITECTURE §10 D32, D38, PLAN §3.10): the kinds of activity record and the counting
// policy — which records count in each number, what a workout adds to the weekly minutes (R2 = c: its work time only,
// rests never), a counted workout, a day streak's day, a strength day, a session counted once — on generated mixed
// histories (rides, strength, cardio, an unknown kind, demo records, broken records). Run: npm test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as A from '../js/core/activity.js';

const at = (d, h = 18, m = 0) => new Date(2026, 10, d, h, m).getTime();   // November 2026, local time

const ride = (id, startedAt, movingSec, extra = {}) => ({ id, startedAt, source: 'bike', summary: { movingSec }, ...extra });
const done = (ex, extra = {}) => ({ ex, status: 'done', reps: 10, ...extra });
const workout = (id, startedAt, { moving = 1500, work = 600, sets = [done('push-up'), done('squat'), done('plank')],
  exercises = [], ...extra } = {}) => ({
  id, kind: 'strength', schema: 3, startedAt, source: 'timer',
  summary: { movingSec: moving, workSec: work, sets: sets.filter((s) => s.status === 'done').length },
  strength: { v: 1, workout: { id: 'st-x', exercises }, sets }, ...extra,
});
const cardio = (id, startedAt, movingSec) => ({ id, kind: 'cardio', schema: 3, startedAt, source: 'timer',
  summary: { movingSec } });

// ---- kinds ----------------------------------------------------------------------------------------------------------

test('kindOf: no kind is a ride (every 1.x record); a string is the kind; anything else unknown; no record → null', () => {
  assert.deepEqual(A.KINDS, ['ride', 'strength', 'cardio', 'outdoor', 'machine']);
  assert.equal(A.kindOf({ id: 'r1' }), 'ride');
  assert.equal(A.kindOf({ kind: null }), 'ride');
  assert.equal(A.kindOf({ kind: 'ride' }), 'ride');
  assert.equal(A.kindOf({ kind: 'strength' }), 'strength');
  assert.equal(A.kindOf({ kind: 'cardio' }), 'cardio');
  assert.equal(A.kindOf({ kind: 'rowing' }), 'rowing', 'a newer app\'s kind is kept as it is');
  for (const odd of [5, '', true, {}, []]) assert.equal(A.kindOf({ kind: odd }), 'unknown', JSON.stringify(odd));
  for (const no of [null, undefined, 'r1', 7]) assert.equal(A.kindOf(no), null, String(no));
});

test('isRide / isStrength / isCardio / isWorkout / isKnownKind / isDemo', () => {
  const r = ride('r1', at(25), 600);
  const s = workout('s1', at(25));
  const c = cardio('s2', at(25), 900);
  const u = { id: 'x', kind: 'rowing', startedAt: at(25), summary: { movingSec: 900 } };
  assert.deepEqual([r, s, c, u].map(A.isRide), [true, false, false, false]);
  assert.deepEqual([r, s, c, u].map(A.isStrength), [false, true, false, false]);
  assert.deepEqual([r, s, c, u].map(A.isCardio), [false, false, true, false]);
  assert.deepEqual([r, s, c, u].map(A.isWorkout), [false, true, true, true], 'the Workouts filter: every non-ride kind');
  assert.deepEqual([r, s, c, u].map(A.isKnownKind), [true, true, true, false]);
  assert.equal(A.isRide(null), false);
  assert.equal(A.isWorkout(null), false);
  assert.equal(A.isDemo({ source: 'sim' }), true);
  assert.equal(A.isDemo({ source: 'bike' }), false);
  assert.equal(A.isDemo({ kind: 'strength', source: 'sim' }), true, 'the one demo rule for every kind');
  assert.equal(A.isDemo(null), false);
});

test('counted: a record with a finite start that is not demo', () => {
  assert.equal(A.counted(ride('r1', at(25), 600)), true);
  assert.equal(A.counted(workout('s1', at(25))), true);
  assert.equal(A.counted({ ...ride('r1', at(25), 600), source: 'sim' }), false);
  for (const startedAt of [null, undefined, NaN, Infinity, '2026-11-25']) {
    assert.equal(A.counted({ id: 'x', startedAt }), false, String(startedAt));
  }
  assert.equal(A.counted(null), false);
});

// ---- time -----------------------------------------------------------------------------------------------------------

test('activeSec and workSec: what all-kinds rows add, and what a workout spent exercising', () => {
  assert.equal(A.activeSec(ride('r1', at(25), 1800)), 1800);
  assert.equal(A.activeSec(workout('s1', at(25), { moving: 1500, work: 600 })), 1500);
  assert.equal(A.activeSec({ summary: { movingSec: -5 } }), 0);
  assert.equal(A.activeSec({ summary: { movingSec: '60' } }), 0);
  assert.equal(A.activeSec({}), 0);
  assert.equal(A.activeSec(null), 0);
  assert.equal(A.workSec(workout('s1', at(25), { moving: 1500, work: 600 })), 600);
  assert.equal(A.workSec(workout('s1', at(25), { work: null })), 0);
  assert.equal(A.workSec(ride('r1', at(25), 1800)), 1800, 'a ride is all work');
  assert.equal(A.workSec(cardio('s2', at(25), 900)), 900);
  assert.equal(A.workSec({ kind: 'rowing', summary: { movingSec: 900, workSec: 900 } }), 0, 'an unknown kind: nothing');
});

test('goalSec follows R2 = (c): ride moving time + the work time of workouts, never their rests', () => {
  assert.equal(A.WEEKLY_RULE, 'work');
  assert.deepEqual(A.WEEKLY_RULES, ['work', 'active', 'rides']);
  const r = ride('r1', at(25), 1800);
  const s = workout('s1', at(25), { moving: 1500, work: 600 });
  const c = cardio('s2', at(25), 900);
  const u = { id: 'u', kind: 'rowing', startedAt: at(25), source: 'timer', summary: { movingSec: 1200 } };
  assert.deepEqual([r, s, c, u].map((x) => A.goalSec(x)), [1800, 600, 900, 0]);
  assert.deepEqual([r, s, c, u].map((x) => A.goalSec(x, { rule: 'active' })), [1800, 1500, 900, 0], 'R2 (a)');
  assert.deepEqual([r, s, c, u].map((x) => A.goalSec(x, { rule: 'rides' })), [1800, 0, 0, 0], 'R2 (b)');
  assert.equal(A.goalSec({ ...r, source: 'sim' }), 0, 'demo never counts');
  assert.equal(A.goalSec({ ...s, startedAt: null }), 0);
  assert.equal(A.goalSec(null), 0);
});

// ---- sets -----------------------------------------------------------------------------------------------------------

test('doneSets and a counted workout: ≥ 3 done sets (a partial timed set counts), any pattern, never demo', () => {
  assert.deepEqual(A.DONE_STATUSES, ['done', 'partial']);
  assert.equal(A.COUNTING.workoutSets, 3);
  const three = workout('s1', at(25));
  const two = workout('s2', at(25), { sets: [done('push-up'), done('squat'), { ex: 'plank', status: 'skipped' }] });
  const partial = workout('s3', at(25), { sets: [done('push-up'), done('squat'), { ex: 'plank', status: 'partial' }] });
  const stretch = workout('s4', at(25), { sets: [done('cat-cow'), done('hamstring-stretch'), done('cat-cow')] });
  assert.deepEqual([three, two, partial, stretch].map(A.doneSets), [3, 2, 3, 3]);
  assert.deepEqual([three, two, partial, stretch].map(A.isCountedWorkout), [true, false, true, true]);
  assert.equal(A.isCountedWorkout({ ...three, source: 'sim' }), false);
  assert.equal(A.isCountedWorkout(cardio('c', at(25), 1800)), false, 'timed cardio is never a counted workout');
  // without a sets list the summary's count stands in; broken entries are not sets
  assert.equal(A.doneSets({ kind: 'strength', summary: { sets: 4 } }), 4);
  assert.equal(A.doneSets({ kind: 'strength', summary: { sets: -1 } }), 0);
  assert.equal(A.doneSets({ kind: 'strength', strength: { sets: [null, 'x', done('a'), { status: 'DONE' }] } }), 1);
  assert.equal(A.doneSets(ride('r1', at(25), 600)), 0);
});

test('patternOf: an own exercise copied into the workout, else the catalogue; unknown → null', () => {
  const rec = workout('s1', at(25), { exercises: [{ id: 'cx-towel', pattern: 'pull' }, { id: 'cx-odd', pattern: 3 }] });
  assert.equal(A.patternOf('cx-towel', rec), 'pull');
  assert.equal(A.patternOf('cx-odd', rec), null);
  assert.equal(A.patternOf('no-such-exercise', rec), null);
  assert.equal(A.patternOf('no-such-exercise'), null);
});

test('strengthSetCount: done sets whose pattern is not stretch or cardio (an unknown pattern counts)', () => {
  assert.deepEqual(A.NON_STRENGTH_PATTERNS, ['stretch', 'cardio']);
  const patterns = { 'push-up': 'push', squat: 'squat', 'cat-cow': 'stretch', 'high-knees': 'cardio' };
  const patternOf = (id) => patterns[id] ?? null;
  const mixed = workout('s1', at(25), { sets: [done('push-up'), done('cat-cow'), done('high-knees'), done('squat'),
    done('mystery'), { ex: 'push-up', status: 'skipped' }] });
  assert.equal(A.strengthSetCount(mixed, { patternOf }), 3, 'push-up, squat and the unknown one');
  assert.equal(A.strengthSetCount({ ...mixed, source: 'sim' }, { patternOf }), 0);
  assert.equal(A.strengthSetCount(cardio('c', at(25), 900), { patternOf }), 0);
  // by default: own exercises from the record (here a stretch of yours) and the catalogue
  const own = workout('s2', at(25), { exercises: [{ id: 'cx-reach', pattern: 'stretch' }],
    sets: [done('cx-reach'), done('cx-reach'), done('cx-reach'), done('no-such-exercise')] });
  assert.equal(A.strengthSetCount(own), 1);
});

// ---- where records count --------------------------------------------------------------------------------------------

test('SCOPES: every number of PLAN §3.10 takes its records from one scope', () => {
  assert.ok(Object.isFrozen(A.SCOPES) && Object.isFrozen(A.COUNTING) && Object.isFrozen(A.KINDS));
  const scopes = new Set(['goal', 'all', 'rides', 'strength', 'workouts', 'strengthDay']);
  for (const [what, scope] of Object.entries(A.SCOPES)) assert.ok(scopes.has(scope), `${what} → ${scope}`);
  for (const s of scopes) if (Object.hasOwn(A.SCOPES, s)) assert.equal(A.SCOPES[s], s, `the key ${s} is its own scope`);
  const want = {
    weeklyMinutes: 'goal', dayStreak: 'goal', goalStreak: 'goal', monthlyMinutes: 'goal',   // 4.0.2: was the rides' km
    load: 'all', time: 'all', kcal: 'all',
    history: 'all', backupReminder: 'all', installCard: 'all', rides: 'rides', distance: 'rides', power: 'rides',
    records: 'rides', rideGates: 'rides', zoneMinutes: 'rides', race: 'rides', rideBadges: 'rides',
    ridePicture: 'rides', exports: 'rides', recalculate: 'rides', bikePlans: 'rides', lastRide: 'rides', coach: 'rides',
    workoutCount: 'strength', exercisePrs: 'strength', lastTime: 'strength', strengthBadges: 'strength',
    monthlyWorkouts: 'strength', strengthDays: 'strengthDay', upNext: 'strengthDay', workoutsFilter: 'workouts',
  };
  for (const [what, scope] of Object.entries(want)) assert.equal(A.SCOPES[what], scope, what);
});

test('countsIn and countedFor on a mixed history: rides, workouts, cardio, an unknown kind, demo and broken records', () => {
  const r = ride('r1', at(24), 1800);
  const s = workout('s1', at(24));
  const c = cardio('s2', at(25), 900);
  const u = { id: 'u1', kind: 'rowing', startedAt: at(25), source: 'timer', summary: { movingSec: 1200 } };
  const demoRide = ride('r2', at(25), 1800, { source: 'sim' });
  const demoWorkout = workout('s3', at(25), { source: 'sim' });
  const broken = { id: 'b', startedAt: 'yesterday', summary: { movingSec: 60 } };
  const all = [r, s, c, u, demoRide, demoWorkout, broken, null, 'x'];
  const ids = (list) => list.map((x) => x.id);
  assert.deepEqual(ids(A.countedFor(all, 'all')), ['r1', 's1', 's2', 'u1']);
  assert.deepEqual(ids(A.countedFor(all, 'time')), ['r1', 's1', 's2', 'u1'], 'time and calories: all kinds');
  assert.deepEqual(ids(A.countedFor(all, 'rides')), ['r1']);
  assert.deepEqual(ids(A.countedFor(all, 'distance')), ['r1']);
  assert.deepEqual(ids(A.countedFor(all, 'strength')), ['s1']);
  assert.deepEqual(ids(A.countedFor(all, 'exercisePrs')), ['s1'], 'strength, not cardio');
  assert.deepEqual(ids(A.countedFor(all, 'workoutCount')), ['s1']);
  assert.deepEqual(all.filter(A.isCountedWorkout).map((x) => x.id), ['s1'], 'what the Workouts count counts');
  assert.deepEqual(ids(A.countedFor(all, 'workouts')), ['s1', 's2', 'u1']);
  assert.deepEqual(ids(A.countedFor(all, 'workoutsFilter')), ['s1', 's2', 'u1']);
  assert.deepEqual(ids(A.countedFor(all, 'weeklyMinutes')), ['r1', 's1', 's2'], 'goal time: not an unknown kind');
  assert.deepEqual(ids(A.countedFor(all, 'weeklyMinutes', { rule: 'rides' })), ['r1']);
  assert.deepEqual(A.countedFor(all, 'no-such-number'), []);
  assert.deepEqual(A.countedFor(null, 'all'), []);
  // a workout without work time still keeps the day streak when it is a counted workout (R2 a / c)
  const rests = workout('s4', at(26), { work: 0 });
  assert.equal(A.countsIn(rests, 'dayStreak'), true);
  assert.equal(A.countsIn(rests, 'dayStreak', { rule: 'rides' }), false);
});

test('comboKey and activityCount: a session counts as one activity, each of its parts in its own kind', () => {
  const run = { id: 'run-mh2k8r3', index: 0, count: 3, name: null };
  const parts = [ride('r1', at(24, 8), 1800, { combo: { ...run, index: 0 } }),
    workout('s1', at(24, 9), { combo: { ...run, index: 1 } }), ride('r2', at(24, 10), 900, { combo: { ...run, index: 2 } })];
  assert.deepEqual(parts.map(A.comboKey), ['run-mh2k8r3', 'run-mh2k8r3', 'run-mh2k8r3']);
  assert.equal(A.comboKey(ride('r3', at(25), 600)), 'r3');
  assert.equal(A.comboKey({ combo: { id: '' }, id: 'r4' }), 'r4');
  assert.equal(A.comboKey({}), null);
  assert.equal(A.comboKey(null), null);
  const history = [...parts, ride('r3', at(25), 600), workout('s2', at(25)), ride('r5', at(25), 600, { source: 'sim' })];
  assert.equal(A.activityCount(history), 3);
  assert.equal(A.countedFor(history, 'rides').length, 3, 'under the Rides filter each part counts in its kind');
  assert.equal(A.activityCount([]), 0);
});

// ---- days -----------------------------------------------------------------------------------------------------------

test('dayKeyOf: the local calendar day, also across a daylight-saving change', () => {
  assert.equal(A.dayKeyOf(at(25, 23, 59)), '2026-11-25');
  assert.equal(A.dayKeyOf(at(26, 0, 1)), '2026-11-26');
  assert.equal(A.dayKeyOf(new Date(2026, 2, 29, 1, 30).getTime()), '2026-03-29');
  assert.equal(A.dayKeyOf(new Date(2026, 9, 25, 2, 30).getTime()), '2026-10-25');
  assert.equal(A.dayKeyOf(NaN), null);
  assert.equal(A.dayKeyOf(null), null);
});

test('streakDayKeys: ≥ 10 min of weekly-goal time summed over the day, or a counted workout (R2 c)', () => {
  assert.equal(A.COUNTING.streakDaySec, 600);
  const history = [
    ride('a', at(20, 8), 300), ride('b', at(20, 19), 300),            // two short rides: 600 s → a day
    ride('c', at(21, 8), 540),                                           // 9 min: no
    workout('d', at(22, 18), { work: 200 }),                             // a counted workout, little work: a day
    workout('e', at(23, 18), { work: 700, sets: [done('push-up'), done('squat')] }),   // 2 sets but 11 min of work: a day
    workout('f', at(24, 18), { work: 100, sets: [done('push-up')] }),   // neither: no
    ride('g', at(25, 8), 1800, { source: 'sim' }),                       // demo: no
    cardio('h', at(26, 8), 900),                                         // timed cardio: its minutes
    ride('i', at(28, 8), 1800),                                          // after `now`: left out
  ];
  const now = at(27, 12);
  assert.deepEqual([...A.streakDayKeys(history, { now })].sort(),
    ['2026-11-20', '2026-11-22', '2026-11-23', '2026-11-26']);
  assert.deepEqual([...A.streakDayKeys(history, { now, rule: 'rides' })].sort(), ['2026-11-20'], 'R2 (b): rides only');
  assert.deepEqual([...A.streakDayKeys(history, { now, minSec: 300 })].sort(),
    ['2026-11-20', '2026-11-21', '2026-11-22', '2026-11-23', '2026-11-26']);
  assert.equal(A.streakDayKeys(null).size, 0);
});

test('strengthDayKeys: ≥ 3 done sets of strength exercises on a local day, summed; stretch and cardio never', () => {
  assert.equal(A.COUNTING.strengthDaySets, 3);
  const patterns = { 'push-up': 'push', squat: 'squat', plank: 'plank', 'cat-cow': 'stretch', 'high-knees': 'cardio' };
  const patternOf = (id) => patterns[id] ?? null;
  const history = [
    workout('a', at(20, 8), { sets: [done('push-up'), done('squat')] }),
    workout('b', at(20, 19), { sets: [done('plank')] }),                        // with a: 3 sets that day
    workout('c', at(21, 8), { sets: [done('cat-cow'), done('cat-cow'), done('cat-cow'), done('push-up')] }),
    workout('d', at(22, 8), { sets: [done('high-knees'), done('high-knees'), done('squat'), done('squat')] }),
    workout('e', at(23, 8), { sets: [done('push-up'), done('squat'), done('plank')], source: 'sim' }),
    cardio('f', at(24, 8), 1800),
    ride('g', at(24, 9), 3600),
  ];
  assert.deepEqual([...A.strengthDayKeys(history, { patternOf })].sort(), ['2026-11-20']);
  assert.deepEqual([...A.strengthDayKeys(history, { patternOf, minSets: 2 })].sort(), ['2026-11-20', '2026-11-22']);
  assert.deepEqual([...A.strengthDayKeys(history, { patternOf, now: at(20, 12) })], [], 'b is after now');
  assert.equal(A.strengthDayKeys(undefined).size, 0);
});

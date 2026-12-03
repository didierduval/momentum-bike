// My week and Up next (2.4; UX_SPEC §7.46, CONTRACT_CHANGES §1.8): goals.week's validation, the week as it stands
// (deleted workouts and, without the bike, ride days drop out), today and the next planned day across a week
// boundary in local time, done detection, the Thursday suggestion and the plan invitation. Dates are built in local
// time, so any time zone works. Fixtures use the name Sam. Run: npm test.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { DEFAULT_SETTINGS, mergeSettings, patchSettings, validateWeek } from '../js/core/settings.js';
import {
  SUGGESTION_ID, itemDone, itemOfValue, itemValue, liveWeek, mondayOf, strengthThisWeek, upNext, weekdayOf, withDay,
} from '../js/core/my-week.js';
import { strengthWorkoutById } from '../js/core/strength-library.js';
import { LIBRARY } from '../js/core/workouts.js';

// Thursday 3 December 2026 (Monday 30 November … Sunday 6 December), local time
const at = (d, h = 12, m = 0) => new Date(2026, 10, 30 + d, h, m).getTime();   // d: 0 = Monday 30 Nov
const MON = at(0);
const THU = at(3);
const SUN = at(6);

const SAMS = { id: 'sw-sam1', name: "Sam's legs", source: 'custom', blocks: [], exercises: [] };
const SAM_BIKE = { id: 'my-sam', name: "Sam's spin", source: 'custom', steps: [{ kind: 'work', sec: 1200 }] };
const lookups = (bikeOn = true) => ({
  strength: (id) => strengthWorkoutById(id) ?? (id === SAMS.id ? SAMS : null),
  bike: (id) => (id === SAM_BIKE.id ? SAM_BIKE : LIBRARY.find((w) => w.id === id) ?? null),
  bikeOn,
});

const sets = (n, ex = 'plank') => Array.from({ length: n }, () => ({ ex, status: 'done' }));
const workout = (id, startedAt, n = 6, extra = {}) => ({ id: `w-${startedAt}`, kind: 'strength', startedAt,
  source: 'timer', strength: { workout: { id }, sets: sets(n) }, summary: {}, ...extra });
const ride = (startedAt, movingSec, goal = null, extra = {}) => ({ id: `r-${startedAt}`, startedAt, source: 'ble',
  summary: { movingSec }, goal, ...extra });

const WEEK = [
  { type: 'strength', id: 'st-core-10' },   // Monday
  null,
  { type: 'ride', sec: 1800 },              // Wednesday
  { type: 'strength', id: 'st-legs' },      // Thursday
  null,
  { type: 'bike', id: 'steady-30' },        // Saturday
  null,
];

test('goals.week: seven nulls by default; validateWeek keeps good days, clamps rides, drops the rest', () => {
  assert.deepEqual(DEFAULT_SETTINGS.goals.week, [null, null, null, null, null, null, null]);
  assert.deepEqual(mergeSettings({}).goals.week, [null, null, null, null, null, null, null]);
  assert.deepEqual(validateWeek(WEEK), WEEK);
  assert.deepEqual(validateWeek('Sam'), [null, null, null, null, null, null, null]);
  assert.deepEqual(validateWeek([{ type: 'strength', id: 'st-core-10', extra: 1 }]),
    [{ type: 'strength', id: 'st-core-10' }, null, null, null, null, null, null], 'extra keys dropped, padded to 7');
  const odd = validateWeek([
    { type: 'ride', sec: 100 }, { type: 'ride', sec: 99999 }, { type: 'ride', sec: 1750 }, { type: 'ride', sec: 'x' },
    { type: 'strength', id: 'Sam Legs' }, { type: 'run', id: 'st-legs' }, { type: 'bike', id: '' }, { type: 'bike', id: 'x' },
  ]);
  assert.deepEqual(odd, [{ type: 'ride', sec: 300 }, { type: 'ride', sec: 14400 }, { type: 'ride', sec: 1800 }, null,
    null, null, null], 'ride clamped to 5 min–4 h in 5-min steps; bad ids and kinds → nothing; an eighth day dropped');
  assert.deepEqual(validateWeek([null, 7, [], { type: 'strength', id: 'a'.repeat(41) }]),
    [null, null, null, null, null, null, null]);
  // patchSettings replaces the week whole and keeps the other goals
  const s = patchSettings(mergeSettings({}), { goals: { week: WEEK } });
  assert.deepEqual(s.goals.week, WEEK);
  assert.equal(s.goals.weeklyMinutes, 150);
  const s2 = patchSettings(s, { goals: { week: withDay(s.goals.week, 0, null) } });
  assert.equal(s2.goals.week[0], null);
  assert.deepEqual(s2.goals.week.slice(1), WEEK.slice(1));
});

test('select values round-trip: s:, r:, b: and nothing', () => {
  for (const item of WEEK.filter(Boolean)) assert.deepEqual(itemOfValue(itemValue(item)), item);
  assert.equal(itemValue(null), '');
  assert.equal(itemOfValue(''), null);
  assert.equal(itemOfValue('r:Sam'), null);
  assert.equal(itemOfValue('x:st-legs'), null);
});

test('local days: Monday first, Monday 00:00 of the week, across midnight and the month', () => {
  assert.equal(weekdayOf(MON), 0);
  assert.equal(weekdayOf(THU), 3);
  assert.equal(weekdayOf(SUN), 6);
  assert.equal(weekdayOf(at(6, 23, 59)), 6, 'Sunday 23:59 is still Sunday');
  assert.equal(weekdayOf(at(7, 0, 1)), 0, 'Monday 00:01 is the next week');
  assert.equal(mondayOf(SUN), new Date(2026, 10, 30).getTime());
  assert.equal(mondayOf(at(7, 0, 1)), new Date(2026, 11, 7).getTime());
  assert.equal(weekdayOf(NaN), null);
});

test('the week as it stands: a deleted workout drops out; without the bike, rides and bike workouts drop out', () => {
  const live = liveWeek([...WEEK.slice(0, 6), { type: 'strength', id: 'sw-gone' }], lookups());
  assert.deepEqual(live.map((x) => x?.type ?? null), ['strength', null, 'ride', 'strength', null, 'bike', null]);
  assert.equal(live[3].workout, strengthWorkoutById('st-legs'));
  const noBike = liveWeek(WEEK, lookups(false));
  assert.deepEqual(noBike.map((x) => x?.type ?? null), ['strength', null, null, 'strength', null, null, null]);
  // the rider's own workouts are found too
  const own = liveWeek([{ type: 'strength', id: 'sw-sam1' }, { type: 'bike', id: 'my-sam' }], lookups());
  assert.equal(own[0].workout, SAMS);
  assert.equal(own[1].workout, SAM_BIKE);
});

test('Up next: today\'s item while it is not done, with its weekday', () => {
  const pick = upNext({ week: WEEK, records: [], now: THU, lookups: lookups() });
  assert.equal(pick.kind, 'today');
  assert.equal(pick.day, 3);
  assert.equal(pick.item.id, 'st-legs');
  // a missed day moves nothing: Monday's Core 10 (not done) is not carried to Thursday
  assert.equal(upNext({ week: WEEK, records: [], now: at(1), lookups: lookups() }).item.type, 'ride',
    'Tuesday shows the next planned day, Wednesday\'s ride, not Monday\'s missed workout');
});

test('Up next: today done or empty → the next planned day, across the week boundary', () => {
  // Thursday done → Saturday's bike workout, two days ahead
  const done = upNext({ week: WEEK, records: [workout('st-legs', at(3, 8))], now: THU, lookups: lookups() });
  assert.deepEqual([done.kind, done.day, done.ahead, done.doneToday, done.item.id], ['next', 5, 2, true, 'steady-30']);
  // Sunday (empty) → Monday's Core 10 of the next week, tomorrow
  const sun = upNext({ week: WEEK, records: [], now: at(6, 21), lookups: lookups() });
  assert.deepEqual([sun.kind, sun.day, sun.ahead, sun.doneToday, sun.item.id], ['next', 0, 1, false, 'st-core-10']);
  // Monday 00:01 of the next week: Monday's own item is today
  assert.equal(upNext({ week: WEEK, records: [], now: at(7, 0, 1), lookups: lookups() }).kind, 'today');
  // one day a week, done → the same weekday next week, seven days ahead
  const only = [null, null, null, { type: 'strength', id: 'st-core-10' }, null, null, null];
  const next = upNext({ week: only, records: [workout('st-core-10', at(3, 7))], now: THU, lookups: lookups() });
  assert.deepEqual([next.kind, next.day, next.ahead], ['next', 3, 7]);
  // a workout done yesterday is not today's
  assert.equal(upNext({ week: only, records: [workout('st-core-10', at(2, 23, 30))], now: at(3, 0, 30),
    lookups: lookups() }).kind, 'today');
});

test('done: the same workout with ≥ 3 done sets; rides adding up to 90 %; the bike workout ridden to 90 %', () => {
  const core = { type: 'strength', id: 'st-core-10' };
  assert.ok(itemDone(core, [workout('st-core-10', at(3, 8))], THU));
  assert.ok(!itemDone(core, [workout('st-core-10', at(3, 8), 2)], THU), 'two sets are no workout');
  assert.ok(!itemDone(core, [workout('st-legs', at(3, 8))], THU), 'another workout is no match');
  assert.ok(!itemDone(core, [workout('st-core-10', at(3, 8), 6, { source: 'sim' })], THU), 'a demo never counts');
  assert.ok(!itemDone(core, [workout('st-core-10', at(3, 13))], THU), 'not before it started');
  const r30 = { type: 'ride', sec: 1800 };
  assert.ok(itemDone(r30, [ride(at(3, 7), 1000), ride(at(3, 9), 700)], THU), '1 700 s ≥ 90 % of 30 min');
  assert.ok(!itemDone(r30, [ride(at(3, 7), 1500)], THU));
  assert.ok(!itemDone(r30, [ride(at(2, 18), 3600)], THU), 'yesterday\'s ride is not today\'s');
  assert.ok(!itemDone(r30, [workout('st-core-10', at(3, 8), 6, { summary: { movingSec: 3600 } })], THU),
    'a workout is no ride');
  const steady = LIBRARY.find((w) => w.id === 'steady-30');
  const bike = { type: 'bike', id: 'steady-30' };
  const goal = { type: 'workout', workout: steady };
  assert.ok(itemDone(bike, [ride(at(3, 7), 1700, goal)], THU));
  assert.ok(!itemDone(bike, [ride(at(3, 7), 900, goal)], THU), 'half of it is not done');
  assert.ok(!itemDone(bike, [ride(at(3, 7), 1800, { type: 'time', value: 1800 })], THU), 'a plain ride is not it');
});

test('nothing planned: Core 10 from Thursday when the week has no strength day; else the plan invitation', () => {
  const empty = [null, null, null, null, null, null, null];
  const thu = upNext({ week: empty, records: [], now: THU, lookups: lookups() });
  assert.equal(thu.kind, 'suggest');
  assert.equal(thu.item.id, SUGGESTION_ID);
  assert.equal(thu.item.workout, strengthWorkoutById('st-core-10'));
  assert.equal(upNext({ week: empty, records: [], now: SUN, lookups: lookups() }).kind, 'suggest');
  assert.equal(upNext({ week: empty, records: [], now: at(2, 22), lookups: lookups() }).kind, 'plan',
    'Wednesday: too early to suggest');
  // a strength day this week (Monday's workout) → no suggestion
  const mon = [workout('st-legs', at(0, 18))];
  assert.ok(strengthThisWeek(mon, THU));
  assert.equal(upNext({ week: empty, records: mon, now: THU, lookups: lookups() }).kind, 'plan');
  // last week's workout does not count, nor a stretch routine, nor a demo
  assert.ok(!strengthThisWeek([workout('st-legs', at(-1, 18))], THU));
  const stretch = { ...workout('st-stretch', at(1)), strength: { workout: { id: 'st-stretch' },
    sets: sets(6, 'hamstring-stretch') } };
  assert.equal(upNext({ week: empty, records: [stretch], now: THU, lookups: lookups(),
    patternOf: (id) => (id === 'hamstring-stretch' ? 'stretch' : 'core') }).kind, 'suggest');
  assert.equal(upNext({ week: empty, records: [workout('st-legs', at(1), 6, { source: 'sim' })], now: THU,
    lookups: lookups() }).kind, 'suggest');
  // a week whose only days drop out (a deleted workout) counts as nothing planned
  assert.equal(upNext({ week: [{ type: 'strength', id: 'sw-gone' }], records: [], now: at(1), lookups: lookups() }).kind,
    'plan');
  assert.deepEqual(upNext({ week: empty, records: [], now: NaN, lookups: lookups() }), { kind: 'none' });
});

test('without the bike: no ride day shows, Up next skips to the next strength day', () => {
  // Wednesday's ride is the day's item with the bike, and drops out without it
  assert.equal(upNext({ week: WEEK, records: [], now: at(2), lookups: lookups() }).item.type, 'ride');
  const pick = upNext({ week: WEEK, records: [], now: at(2), lookups: lookups(false) });
  assert.deepEqual([pick.kind, pick.day, pick.item.id], ['next', 3, 'st-legs']);
  // Saturday's bike workout drops out too: Friday → Monday
  const fri = upNext({ week: WEEK, records: [], now: at(4), lookups: lookups(false) });
  assert.deepEqual([fri.kind, fri.day, fri.ahead], ['next', 0, 3]);
  // a week of rides only is nothing planned without the bike
  const rides = [{ type: 'ride', sec: 1800 }, null, null, null, null, null, null];
  assert.equal(upNext({ week: rides, records: [], now: THU, lookups: lookups(false) }).kind, 'suggest');
});

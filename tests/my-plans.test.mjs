// My plans and Up next (2.4.1; UX_SPEC §7.46, CONTRACT_CHANGES §1.8): the repeat rules (once, every N days, weeks on
// chosen days, months by date or by "first Friday", years; ending never, on a day, after N times), plan validation,
// the library's `plans` list, Up next across plans (today, the next planned day across a week boundary in local time,
// done, the Thursday suggestion, paused plans, no bike, deleted workouts), the move of 2.4.0's My week, duplicate, and
// sharing a plan with its own workouts (kind 'm'). Fixtures use the name Sam. Run: npm test.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  MY_PLAN_LIMITS, SUGGESTION_ID, comingUp, dayNum, duplicatePlan, itemDone, itemOfValue, itemValue, itemsOn, keyOfNum,
  newEntryId, newPlan, occursOn, putPlan, ruleDays, upNext, validatePlan, validateRule, weekToPlan, weekdayOf,
} from '../js/core/my-plans.js';
import { validateLibrary, mergeLibrary } from '../js/core/library.js';
import { strengthWorkoutById } from '../js/core/strength-library.js';
import { LIBRARY } from '../js/core/workouts.js';
import { myPlanEnvelope, readEnvelope, sharedMyPlan } from '../js/core/share-model.js';
import { decodeShare, encodeShare } from '../js/core/share-code.js';

// Thursday 3 December 2026 (Monday 30 November … Sunday 6 December), local time
const at = (d, h = 12, m = 0) => new Date(2026, 10, 30 + d, h, m).getTime();   // d: 0 = Monday 30 Nov
const THU = at(3);
const rule = (r) => validateRule(r);

const SAMS = { ...structuredClone(strengthWorkoutById('st-core-10')), id: 'sw-sam1', name: "Sam's core", source: 'custom',
  note: '' };
const SAM_BIKE = { id: 'my-sam', name: "Sam's spin", source: 'custom', intensity: 'easy', note: '',
  steps: [{ kind: 'work', sec: 1200, level: null, offset: 0, cadence: [80, 90] }] };
const lookups = (bikeOn = true) => ({
  strength: (id) => strengthWorkoutById(id) ?? (id === SAMS.id ? SAMS : null),
  bike: (id) => (id === SAM_BIKE.id ? SAM_BIKE : LIBRARY.find((w) => w.id === id) ?? null),
  bikeOn,
});

const sets = (n, ex = 'plank') => Array.from({ length: n }, () => ({ ex, status: 'done' }));
const workout = (id, startedAt, n = 6, extra = {}) => ({ id: `w-${startedAt}`, kind: 'strength', startedAt,
  source: 'timer', strength: { workout: { id }, sets: sets(n) }, summary: {}, ...extra });
const ride = (startedAt, movingSec, goal = null) => ({ id: `r-${startedAt}`, startedAt, source: 'ble',
  summary: { movingSec }, goal });

const plan = (id, entries, extra = {}) => validatePlan({ id, name: `Sam ${id}`, entries: entries.map((e, i) => ({
  id: `e${i + 1}`, ...e })), ...extra });
const legsMonThu = { what: { type: 'strength', id: 'st-legs' },
  rule: { start: '2026-11-30', freq: 'week', every: 1, days: ['MO', 'TH'] } };
const ride30Sat = { what: { type: 'ride', sec: 1800 }, rule: { start: '2026-12-05', freq: 'week', every: 1, days: ['SA'] } };

test('rules: once, every 2 days, every 2 weeks on Mon and Thu, ends on a day or after N times', () => {
  assert.deepEqual(ruleDays(rule({ start: '2026-12-03' }), '2026-12-01', '2026-12-31'), ['2026-12-03'], 'once');
  assert.deepEqual(ruleDays(rule({ start: '2026-12-03', freq: 'day', every: 2 }), '2026-12-01', '2026-12-10'),
    ['2026-12-03', '2026-12-05', '2026-12-07', '2026-12-09']);
  const fortnight = rule({ start: '2026-12-03', freq: 'week', every: 2, days: ['MO', 'TH'] });
  assert.deepEqual(ruleDays(fortnight, '2026-11-30', '2026-12-31'),
    ['2026-12-03', '2026-12-14', '2026-12-17', '2026-12-28', '2026-12-31'],
    'weeks count from the start\'s week; Monday 30 Nov is before the start');
  const until = rule({ start: '2026-12-01', freq: 'day', every: 1, end: 'on', until: '2026-12-04' });
  assert.deepEqual(ruleDays(until, '2026-11-01', '2027-01-01'), ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04']);
  const three = rule({ start: '2026-12-01', freq: 'week', every: 1, days: ['TU', 'FR'], end: 'after', count: 3 });
  assert.deepEqual(ruleDays(three, '2026-12-01', '2027-12-31'), ['2026-12-01', '2026-12-04', '2026-12-08']);
  assert.deepEqual(ruleDays(three, '2026-12-05', '2027-12-31'), ['2026-12-08'], 'counted from the start, not from the view');
  assert.ok(occursOn(fortnight, '2026-12-17'));
  assert.ok(!occursOn(fortnight, '2026-12-10'), 'the off week');
});

test('rules: months by date (no day 31 in some months) and by "first Friday"; years (29 February)', () => {
  const day31 = rule({ start: '2027-01-31', freq: 'month', every: 1 });
  assert.deepEqual(ruleDays(day31, '2027-01-01', '2027-06-30'), ['2027-01-31', '2027-03-31', '2027-05-31'],
    'February, April and June have no 31st: skipped, as a calendar does');
  const every2 = rule({ start: '2026-12-05', freq: 'month', every: 2 });
  assert.deepEqual(ruleDays(every2, '2026-12-01', '2027-06-30'), ['2026-12-05', '2027-02-05', '2027-04-05', '2027-06-05']);
  const firstFri = rule({ start: '2026-12-04', freq: 'month', every: 1, monthBy: 'weekday' });
  assert.deepEqual(ruleDays(firstFri, '2026-12-01', '2027-03-31'), ['2026-12-04', '2027-01-01', '2027-02-05', '2027-03-05']);
  const leap = rule({ start: '2028-02-29', freq: 'year', every: 1 });
  assert.deepEqual(ruleDays(leap, '2028-01-01', '2036-12-31'), ['2028-02-29', '2032-02-29', '2036-02-29']);
});

test('validateRule: a real start or nothing; defaults and clamps; a one-off never ends', () => {
  assert.equal(validateRule({ start: '2026-02-30' }), null);
  assert.equal(validateRule({ start: 'Sam' }), null);
  assert.equal(validateRule(null), null);
  assert.deepEqual(validateRule({ start: '2026-12-03', freq: 'week' }), { start: '2026-12-03', freq: 'week', every: 1,
    days: ['TH'], monthBy: 'date', end: 'never', until: null, count: null }, 'a week without days takes the start\'s');
  assert.equal(validateRule({ start: '2026-12-03', freq: 'day', every: 0 }).every, 1);
  assert.equal(validateRule({ start: '2026-12-03', freq: 'day', every: 100 }).every, 1);
  assert.deepEqual(validateRule({ start: '2026-12-03', freq: 'week', days: ['TH', 'MO', 'XX', 'MO'] }).days, ['MO', 'TH']);
  assert.equal(validateRule({ start: '2026-12-03', freq: 'day', end: 'on', until: '2026-12-01' }).end, 'never',
    'an end before the start is no end');
  assert.equal(validateRule({ start: '2026-12-03', freq: 'day', end: 'after', count: 0 }).end, 'never');
  assert.equal(validateRule({ start: '2026-12-03', freq: 'once', end: 'after', count: 3 }).end, 'never');
  assert.equal(validateRule({ start: '2026-12-03', freq: 'hourly' }).freq, 'once');
});

test('plans: validation, ids, caps; the library keeps them like its other lists', () => {
  const p = plan('mp-sam', [legsMonThu, { what: { type: 'run' }, rule: { start: '2026-12-01' } },
    { what: { type: 'ride', sec: 1800 }, rule: { start: 'never' } }]);
  assert.equal(p.entries.length, 1, 'an entry without a valid what or rule is dropped');
  assert.equal(validatePlan({ id: 'sam' }), null);
  assert.equal(validatePlan({ id: 'mp-sam', name: ' Sam‮  plan ' }).name, 'Sam plan');
  assert.equal(newEntryId([{ id: 'e1' }, { id: 'e3' }]), 'e2');
  const np = newPlan({ now: 1764763200000, name: 'Sam', taken: [], names: ['sam'] });
  assert.match(np.id, /^mp-/);
  assert.equal(np.name, 'Sam 2', 'a new plan never repeats a name');
  const dup = duplicatePlan(p, { now: 1764763200001, name: 'Sam mp-sam (copy)', taken: [p.id], names: [p.name] });
  assert.notEqual(dup.id, p.id);
  assert.deepEqual(dup.entries, p.entries);
  assert.equal(dup.paused, false);
  let list = [];
  for (let i = 0; i < MY_PLAN_LIMITS.plans; i += 1) list = putPlan(list, plan(`mp-s${i}`, [])).list;
  assert.equal(list.length, 20);
  assert.equal(putPlan(list, plan('mp-more', [])).saved, false, '20 at most');
  assert.equal(putPlan(list, { ...list[3], name: 'Sam renamed' }).list[3].name, 'Sam renamed', 'a known id replaces');
  const lib = validateLibrary({ v: 1, plans: [p, p, { id: 'bad' }] });
  assert.deepEqual(lib.plans, [p], 'valid, once each');
  assert.deepEqual(mergeLibrary(lib, validateLibrary({ v: 1, plans: [plan('mp-other', [])] })).plans.map((x) => x.id),
    ['mp-sam', 'mp-other'], 'a backup merges by id, the phone first');
});

test('Up next: today\'s first item not done, then the next, across the week boundary and plans', () => {
  const a = plan('mp-a', [legsMonThu]);
  const b = plan('mp-b', [ride30Sat, { what: { type: 'strength', id: 'st-core-10' },
    rule: { start: '2026-12-03', freq: 'once' } }]);
  const today = upNext({ plans: [a, b], records: [], now: THU, lookups: lookups() });
  assert.deepEqual([today.kind, today.item.id, today.plan.id, today.more], ['today', 'st-legs', 'mp-a', 1]);
  const twice = upNext({ plans: [a, plan('mp-copy', [legsMonThu])], records: [], now: THU, lookups: lookups() });
  assert.equal(twice.more, 0, 'the same workout in two plans counts once');
  const one = upNext({ plans: [a, b], records: [workout('st-legs', at(3, 8))], now: THU, lookups: lookups() });
  assert.deepEqual([one.kind, one.item.id, one.more], ['today', 'st-core-10', 0], 'the other item of today');
  const done = upNext({ plans: [a, b], records: [workout('st-legs', at(3, 8)), workout('st-core-10', at(3, 9))],
    now: THU, lookups: lookups() });
  assert.deepEqual([done.kind, done.key, done.ahead, done.doneToday, done.item.type], ['next', '2026-12-05', 2, true, 'ride']);
  // Sunday evening → Monday's legs, tomorrow, in the next week
  const sun = upNext({ plans: [a, b], records: [], now: at(6, 21), lookups: lookups() });
  assert.deepEqual([sun.kind, sun.key, sun.ahead, sun.day], ['next', '2026-12-07', 1, 0]);
  // Monday 00:01: today
  assert.equal(upNext({ plans: [a], records: [], now: at(7, 0, 1), lookups: lookups() }).kind, 'today');
  // a plan that is off is left out; the next planned day may be weeks ahead
  assert.equal(upNext({ plans: [{ ...a, paused: true }], records: [], now: THU, lookups: lookups() }).kind, 'suggest');
  const far = plan('mp-far', [{ what: { type: 'strength', id: 'st-legs' }, rule: { start: '2027-03-01' } }]);
  const f = upNext({ plans: [far], records: [], now: THU, lookups: lookups() });
  assert.deepEqual([f.kind, f.key, f.ahead], ['next', '2027-03-01', 88]);
  assert.equal(weekdayOf(THU), 3);
  assert.equal(keyOfNum(dayNum('2026-12-03')), '2026-12-03');
});

test('done: the same workout with ≥ 3 sets; rides adding up to 90 %; the bike workout ridden to 90 %', () => {
  const core = { type: 'strength', id: 'st-core-10' };
  assert.ok(itemDone(core, [workout('st-core-10', at(3, 8))], THU));
  assert.ok(!itemDone(core, [workout('st-core-10', at(3, 8), 2)], THU));
  assert.ok(!itemDone(core, [workout('st-core-10', at(3, 8), 6, { source: 'sim' })], THU), 'a demo never counts');
  assert.ok(!itemDone(core, [workout('st-core-10', at(2, 23, 30))], at(3, 0, 30)), 'yesterday is not today');
  assert.ok(itemDone({ type: 'ride', sec: 1800 }, [ride(at(3, 7), 1000), ride(at(3, 9), 700)], THU));
  assert.ok(!itemDone({ type: 'ride', sec: 1800 }, [ride(at(3, 7), 1500)], THU));
  const steady = LIBRARY.find((w) => w.id === 'steady-30');
  assert.ok(itemDone({ type: 'bike', id: 'steady-30' }, [ride(at(3, 7), 1700, { type: 'workout', workout: steady })], THU));
  assert.ok(!itemDone({ type: 'bike', id: 'steady-30' }, [ride(at(3, 7), 1700, { type: 'time', value: 1800 })], THU));
});

test('nothing planned: Core 10 from Thursday without a strength day; else Make a plan', () => {
  const s = upNext({ plans: [], records: [], now: THU, lookups: lookups() });
  assert.deepEqual([s.kind, s.item.id], ['suggest', SUGGESTION_ID]);
  assert.equal(upNext({ plans: [], records: [], now: at(2), lookups: lookups() }).kind, 'plan', 'Wednesday');
  assert.equal(upNext({ plans: [], records: [workout('st-legs', at(0, 18))], now: THU, lookups: lookups() }).kind, 'plan');
  assert.equal(upNext({ plans: [], records: [workout('st-legs', at(-1, 18))], now: THU, lookups: lookups() }).kind,
    'suggest', 'last week\'s workout does not count');
  assert.deepEqual(upNext({ plans: [], records: [], now: NaN, lookups: lookups() }), { kind: 'none' });
});

test('without the bike and with a deleted workout: those entries drop out of Up next', () => {
  const p = plan('mp-sam', [ride30Sat, { what: { type: 'bike', id: 'steady-30' },
    rule: { start: '2026-12-03', freq: 'day' } }, legsMonThu, { what: { type: 'strength', id: 'sw-gone' },
    rule: { start: '2026-12-04', freq: 'day' } }]);
  assert.equal(upNext({ plans: [p], records: [workout('st-legs', at(3, 8))], now: THU, lookups: lookups() }).item.type,
    'bike', 'with the bike, today\'s bike workout comes after the legs are done');
  const noBike = upNext({ plans: [p], records: [workout('st-legs', at(3, 8))], now: THU, lookups: lookups(false) });
  assert.deepEqual([noBike.kind, noBike.key, noBike.item.id], ['next', '2026-12-07', 'st-legs'],
    'no bike: the ride and the bike workout drop out; the deleted workout too');
  assert.deepEqual(itemsOn([p], '2026-12-05', lookups(false)).map((x) => x.item.id), []);
  assert.deepEqual(comingUp(p, '2026-12-04', lookups(false), { limit: 3 }).map((c) => c.key), ['2026-12-07', '2026-12-10',
    '2026-12-14']);
});

test('2.4.0\'s My week becomes a weekly plan from this week\'s Monday', () => {
  const week = [{ type: 'strength', id: 'st-core-10' }, null, { type: 'ride', sec: 1800 },
    { type: 'strength', id: 'st-core-10' }, null, null, null];
  const p = weekToPlan(week, { now: THU, name: 'My week', taken: [], names: [] });
  assert.equal(p.name, 'My week');
  assert.deepEqual(p.entries.map((e) => [e.what.type, e.rule.freq, e.rule.days, e.rule.start]),
    [['strength', 'week', ['MO', 'TH'], '2026-11-30'], ['ride', 'week', ['WE'], '2026-11-30']]);
  assert.equal(upNext({ plans: [p], records: [], now: THU, lookups: lookups() }).item.id, 'st-core-10');
  assert.equal(weekToPlan([null, null], { now: THU, name: 'x' }), null);
  for (const item of [{ type: 'strength', id: 'st-legs' }, { type: 'bike', id: 'steady-30' }, { type: 'ride', sec: 600 }]) {
    assert.deepEqual(itemOfValue(itemValue(item)), item);
  }
});

test('sharing a plan (kind m): own workouts travel inline and come back as the friend\'s own', async () => {
  const p = plan('mp-sam', [legsMonThu,
    { what: { type: 'strength', id: 'sw-sam1' }, rule: { start: '2026-12-02', freq: 'week', every: 2, days: ['WE'] } },
    { what: { type: 'bike', id: 'my-sam' }, rule: { start: '2026-12-05', freq: 'month', monthBy: 'weekday',
      end: 'after', count: 6 } },
    { what: { type: 'ride', sec: 2700 }, rule: { start: '2026-12-06', freq: 'day', every: 3, end: 'on', until: '2027-01-31' } },
    { what: { type: 'strength', id: 'sw-gone' }, rule: { start: '2026-12-06' } }]);
  const lk = lookups();
  const env = myPlanEnvelope(p, { strength: lk.strength, bike: lk.bike, appVersion: '2.4.1', lang: 'en' });
  assert.ok(!JSON.stringify(env).includes('sw-sam1') && !JSON.stringify(env).includes('my-sam'), 'no private id');
  assert.equal(env.d.e.length, 4, 'the deleted workout is left out');
  const back = readEnvelope(await decodeShare(await encodeShare(env)));
  assert.equal(back.kind, 'm');
  const friend = { workouts: [], plans: [plan('mp-x', [], { name: 'Sam mp-sam' })] };
  const got = sharedMyPlan(back, { library: friend, custom: [], now: 1764763200000, lang: 'en', t: (k) => k,
    nameOf: (id) => id, untitled: 'Workout', planUntitled: 'Plan' });
  assert.equal(got.plan.name, 'Sam mp-sam 2', 'a name unique among the friend\'s plans');
  assert.equal(got.workouts.length, 1);
  assert.equal(got.workouts[0].name, "Sam's core");
  assert.equal(got.bikes.length, 1);
  assert.equal(got.bikes[0].name, "Sam's spin");
  assert.deepEqual(got.plan.entries.map((e) => e.what), [{ type: 'strength', id: 'st-legs' },
    { type: 'strength', id: got.workouts[0].id }, { type: 'bike', id: got.bikes[0].id }, { type: 'ride', sec: 2700 }]);
  assert.deepEqual(got.plan.entries.map((e) => e.rule), p.entries.slice(0, 4).map((e) => e.rule), 'rules round-trip');
  // a private id slipped into a name is refused; a built-in this app lacks needs a newer app
  assert.throws(() => readEnvelope({ ...env, d: { ...env.d, e: [{ t: 's', id: 'st-future', r: env.d.e[0].r }] } }),
    (err) => err.reason === 'version');
  assert.throws(() => myPlanEnvelope(plan('mp-empty', []), {}), (err) => err.reason === 'invalid');
});

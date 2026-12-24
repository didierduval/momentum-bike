// 4.23.0 "an estimate from the first day" (docs/health/food.md decision 9b): the pure logStatus() and
// logAsked() of js/core/food-log-goal.js: who is spoken to, the rule's own counts while the 4 weeks hold too little, and
// an answer in every case once they hold enough. logGoal() itself is pinned by tests/f-log-goal-4-21-0.test.mjs, which stays as it
// is. Every value here is made up.
// Run: node --test tests/g-early-4-23-0.test.mjs
process.env.TZ = 'Europe/Paris';
import test from 'node:test';
import assert from 'node:assert/strict';

import { FOOD_DEFAULTS } from '../js/core/food-settings.js';
import { LOG_GOAL, logAsked, logGoal, logStatus } from '../js/core/food-log-goal.js';

/** "now" is Thursday 17 December 2026, 18:42; day(-1) is yesterday at noon, day(-28) the first of the 4 weeks. */
const day = (n, h = 12, m = 0) => new Date(2026, 11, 17 + n, h, m).getTime();
const NOW = day(0, 18, 42);
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const ALL = range(-28, -1);
const LONG = range(-42, -1);
/** Eight days with a weigh-in at 07:00, 27 days from the first to the last (yesterday's). */
const EIGHT = [-28, -24, -20, -16, -12, -8, -4, -1];
const meals = (days, kcal) => days.map((d) => ({ id: `f${d}`, at: day(d), meal: 'lunch', name: 'Made-up meal', n: { kcal: typeof kcal === 'function' ? kcal(d) : kcal } }));
const weighed = (days, kg = () => 80, h = 7) => ({ entries: days.map((d) => ({ id: `w${d}`, at: day(d, h), kg: kg(d) })) });
/** A man of 40, 180 cm, 80 kg, some walking: the formula's day 2380, its band 2023 to 2737, believed from 1666 to 3094. */
const person = ({ profile = {}, food = {}, setup = {}, weight = null } = {}) => ({
  profile: { weightKg: 80, heightCm: 180, heightSet: true, birthDate: '1986-06-15', birthYear: 1986, sex: 'male', lifestyle: 'mixed', ...profile },
  health: { food: { ...FOOD_DEFAULTS, ...food }, setup: { gentle: false, leftOut: false, ...setup } }, goals: { weight } });
const month = (o = {}) => ({ settings: person(o), weights: o.weights ?? weighed(EIGHT), entries: o.entries ?? meals(ALL, o.kcal ?? 2100),
  records: 'records' in o ? o.records : [], now: o.now ?? NOW });
/** The first `some` of the 28 days with a workout of `kcal` at 09:00. */
const worked = (some, kcal) => ALL.slice(0, some).map((d) => ({ id: `r${d}`, startedAt: day(d, 9), endedAt: day(d, 10), summary: { movingSec: 3600, kcal } }));
const YOUNG = range(-9, -1);
/** The people of steps 1 to 3 of the rule, who read no promise, no count and no answer. */
const NOBODY = [['17 years old', { profile: { birthDate: '2009-06-15', birthYear: 2009 } }],
  ['17 with a number of their own', { profile: { birthDate: '2009-06-15', birthYear: 2009 }, food: { goalKcal: 2600 } }],
  ['18 from the year alone', { profile: { birthDate: null, birthYear: 2008 } }],
  ['no date and no year of birth', { profile: { birthDate: null, birthYear: null } }],
  ['no goal', { food: { goalOff: true } }], ['no goal, a number kept from before', { food: { goalOff: true, goalKcal: 2300 } }],
  ['a gentle plan', { setup: { gentle: true } }], ['a gentle plan, a number of one\'s own', { setup: { gentle: true }, food: { goalKcal: 2300 } }],
  ['no height', { profile: { heightSet: false, heightCm: 175 } }],
  ['no height, a number of one\'s own', { profile: { heightSet: false, heightCm: 175 }, food: { goalKcal: 2000 } }],
  ['59.8 kg at 180 cm', { weights: weighed(EIGHT, () => 59.8), kcal: 1700 }],
  ['healthy for 27 days, the latest weigh-in 59.8 kg', { weights: weighed(EIGHT, (d) => (d === -1 ? 59.8 : 60.4)), kcal: 2000 }]];
const count = (food, short, days, span, own = false) => ({ kind: 'count', own, food: { days: food, short }, weigh: { days, span } });
const FITS = { kind: 'fits', own: false, food: { days: 28 }, weigh: { days: 8 } };
const NONE = { kind: 'none', own: false };

test('the first day: nothing logged yet, a weigh-in this morning: the counts stand at nought', () => {
  assert.deepEqual(logStatus(month({ entries: [], weights: weighed([0]) })), count(0, 0, 0, 0));
  assert.deepEqual(logStatus(month({ entries: meals([0], 700), weights: weighed([0]) })), count(0, 0, 0, 0), 'today is not over: neither its food nor its weigh-in counts');
  assert.deepEqual(logStatus(month({ entries: [], weights: { entries: [] }, profile: { weightKg: 75 } })), count(0, 0, 0, 0), 'no weigh-in at all');
});

test('nobody to speak to: under 18, no goal, a gentle plan, no formula, under a healthy weight; also with full logs', () => {
  for (const [why, o] of NOBODY) {
    assert.equal(logStatus(month(o)), null, why);
    assert.equal(logStatus(month({ ...o, entries: meals(YOUNG, 2100) })), null, `${why}, a young log: no counts either`);
  }
  for (const now of [undefined, null, NaN, '2026-12-17']) {
    assert.equal(logStatus({ ...month(), now }), null, 'no moment, no answer');
    assert.equal(logStatus({ ...month({ entries: meals(YOUNG, 2100) }), now }), null);
  }
  assert.equal(logStatus(month({ weights: weighed(EIGHT, () => 59.9), kcal: 1700 })).kind, 'offer', '59.9 kg is the lowest healthy weight at 180 cm');
});

test('the counts are the rule\'s own: days logged to their end, one weigh-in a day, the days between as the rule rounds them', () => {
  assert.deepEqual(logStatus(month({ entries: meals(YOUNG, 2100), weights: weighed([-9, -5, -1]) })), count(9, 0, 3, 8));
  assert.deepEqual(logStatus(month({ entries: meals(range(-19, -1), 2100) })), count(19, 0, 8, 27));
  assert.equal(logStatus(month({ entries: meals(range(-20, -1), 2100) })).kind, 'offer', '20 days of food are enough');
  assert.deepEqual(logStatus(month({ weights: weighed(EIGHT.slice(0, 7)) })), count(28, 0, 7, 24));
  assert.deepEqual(logStatus(month({ weights: weighed(range(-8, -1)) })), count(28, 0, 8, 7), '8 days in a row: 7 days from the first to the last');
  const far = [-21, -18, -15, -12, -9, -6, -3];
  assert.deepEqual(logStatus(month({ weights: weighed([...far, -1]) })), count(28, 0, 8, 20));
  assert.equal(logStatus(month({ weights: { entries: [...weighed(far).entries, { id: 'wl', at: day(-1, 19), kg: 80 }] } })).kind, 'offer', '20.5 days count as 21, as in the rule');
  assert.deepEqual(logStatus(month({ weights: { entries: [...weighed(far).entries, { id: 'wl', at: day(-1, 18, 40), kg: 80 }] } })), count(28, 0, 8, 20), '20.49 days: 20');
  assert.deepEqual(logStatus(month({ weights: { entries: [-28, -19, -10, -1].flatMap((d) => [7, 13, 21].map((h) => ({ id: `w${d}-${h}`, at: day(d, h), kg: 80 }))) } })),
    count(28, 0, 4, 27), '12 weigh-ins on 4 days are 4 days');
  assert.deepEqual(logStatus(month({ weights: weighed([...EIGHT.slice(0, 7), 0]) })), count(28, 0, 7, 24), 'today\'s weigh-in is not one of the 8');
  assert.deepEqual(logStatus(month({ weights: weighed([...EIGHT.slice(0, 7), 1]) })), count(28, 0, 7, 24), 'nor one dated tomorrow');
  assert.deepEqual(logStatus(month({ weights: weighed([-3]) })), count(28, 0, 1, 0), 'one weigh-in: no days between');
});

test('the counts are not capped, and the days between are there also when the rule has no pace yet', () => {
  assert.deepEqual(logStatus(month({ weights: weighed(range(-28, -20)) })), count(28, 0, 9, 8), '9 weigh-in days read 9');
  // under 7 days the weight page has no pace: the days between are counted all the same, rounded as there
  assert.deepEqual(logStatus(month({ weights: weighed([-6, -4, -1]) })), count(28, 0, 3, 5));
  const two = (h) => ({ entries: [...weighed([-3]).entries, { id: 'wl', at: day(-1, h), kg: 80 }] });
  assert.deepEqual(logStatus(month({ weights: two(18) })), count(28, 0, 2, 2), '2.46 days: 2');
  assert.deepEqual(logStatus(month({ weights: two(20) })), count(28, 0, 2, 3), '2.54 days: 3');
  // the first weigh-in of a day is the one that counts: 07:00 on the last day, not 21:00
  const late = { entries: [...weighed([-21, -18, -15, -12, -9, -6, -3, -1]).entries, { id: 'wl', at: day(-1, 21), kg: 80 }] };
  assert.deepEqual(logStatus(month({ weights: late })), count(28, 0, 8, 20));
  // 4 weeks with the night the clocks go back last an hour more: the rule's own line leaves out a weigh-in more than 28
  // times 24 hours before the last one, and so does the count
  const on = (d, h, m) => new Date(2026, 10, 10 + d, h, m).getTime();
  const clocks = { entries: [on(-28, 0, 10), on(-20, 7, 0), on(-1, 23, 50)].map((at, i) => ({ id: `c${i}`, at, kg: 80 })) };
  assert.deepEqual(logStatus(month({ entries: [], weights: clocks, now: on(0, 18, 42) })), count(0, 0, 2, 20));
  // what lies before the 4 weeks is not in them
  assert.deepEqual(logStatus(month({ entries: meals([...range(-40, -29), ...YOUNG], 2100), weights: weighed([-40, -35, -29, -5, -1]) })), count(9, 0, 2, 4));
});

test('the 4 weeks go from midnight to midnight: the first one is in them, today\'s is not', () => {
  const first = { entries: [{ id: 'w0', at: day(-28, 0, 0), kg: 80 }, ...weighed(EIGHT.slice(1, 7)).entries] };
  assert.deepEqual(logStatus(month({ weights: first })), count(28, 0, 7, 24), '00:00 of the first day to 07:00 of day -4: 24.3 days');
  const last = { entries: [...weighed(EIGHT.slice(0, 7)).entries, { id: 'w0', at: day(0, 0, 0), kg: 80 }] };
  assert.deepEqual(logStatus(month({ weights: last })), count(28, 0, 7, 24), '00:00 today is today\'s');
});

test('one weigh-in a day goes by the local day, not the UTC day', () => {
  // 23:30 and 00:30 are two days in Paris and one in UTC
  const nights = { entries: [{ id: 'n1', at: day(-10, 23, 30), kg: 80 }, { id: 'n2', at: day(-9, 0, 30), kg: 80 }] };
  assert.deepEqual(logStatus(month({ weights: nights })), count(28, 0, 2, 0));
});

test('the weigh-ins given newest first: the same counts, the first of a day by its time', () => {
  const late = [...weighed([-21, -18, -15, -12, -9, -6, -3, -1]).entries, { id: 'wl', at: day(-1, 21), kg: 80 }];
  assert.deepEqual(logStatus(month({ weights: { entries: late.reverse() } })), count(28, 0, 8, 20));
});

test('a day whose food adds up to 0 kcal is a day with food, and not one logged to its end', () => {
  assert.deepEqual(logStatus(month({ entries: meals(YOUNG, (d) => (d === -5 ? 0 : 2100)) })), count(8, 1, 8, 27));
  // the rule reads it the same way: 27 days of 2380 and one of 0 are 2295 a day over every day with food
  const zero = month({ entries: meals(ALL, (d) => (d === -5 ? 0 : 2380)), food: { goalKcal: 2100 } });
  assert.equal(logGoal(zero).kcal, 2300, 'what every day with food asks for, not 2380');
});

test('exactly half of the middle day counts, a little less does not; the middle day is the median', () => {
  const low = (kcal) => meals(YOUNG, (d) => (d === -5 ? kcal : 2400));
  assert.deepEqual(logStatus(month({ entries: low(1200) })), count(9, 0, 8, 27));
  assert.deepEqual(logStatus(month({ entries: low(1199) })), count(8, 1, 8, 27));
  // 1000, 1000, 1000, 1000, 5000: the median 1000 (no day is short), the mean 1800
  assert.deepEqual(logStatus(month({ entries: meals(range(-5, -1), (d) => (d === -1 ? 5000 : 1000)) })), count(5, 0, 8, 27));
  assert.deepEqual(logStatus(month({ entries: meals(range(-5, -1), (d) => (d === -1 ? 850 : 1800)) })), count(4, 1, 8, 27), 'the mean 1610 would let 850 count');
  // 700, 1000, 2000, 2000: of an even count, the mean of the two middle ones, 1500, so 700 is under its half; with 1000 it would count
  assert.deepEqual(logStatus(month({ entries: meals(range(-4, -1), (d) => ({ '-4': 700, '-3': 1000 })[d] ?? 2000) })), count(3, 1, 8, 27));
});

test('a day with less than half of the middle day is not counted, and the count says how many there are', () => {
  // 5:2: Tuesdays and Thursdays 500, the other days 2700. In -28 … -1 there are 8 such days (17 Dec 2026 is a Thursday)
  const fast = (d) => ([2, 4].includes(new Date(day(d)).getDay()) ? 500 : 2700);
  assert.equal(meals(ALL, fast).filter((e) => e.n.kcal === 500).length, 8);
  assert.deepEqual(logStatus(month({ entries: meals(ALL, fast) })), NONE, '20 days of 2700 count, so the 4 weeks hold enough; the goal 2380 lies between two readings 629 apart: no "close"');
  const oneLess = meals(ALL, fast).filter((e) => e.id !== 'f-5');   // a 2700 day not logged
  assert.deepEqual(logStatus(month({ entries: oneLess })), count(19, 8, 8, 27), 'food on 27 days, 19 count');
});

test('today never counts, and midnight moves the 4 weeks by a day', () => {
  const log = { entries: meals(range(-19, 0), 2100) };
  assert.deepEqual(logStatus(month(log)), count(19, 0, 8, 27), '18:42: today\'s food is not in it');
  assert.deepEqual(logStatus(month({ ...log, now: day(1, 0, 1) })), count(20, 0, 7, 23), '00:01: the food is enough now, and the first weigh-in has left the 4 weeks');
});

test('the 4 weeks hold enough: an offer exactly when logGoal() answers, and with its answer', () => {
  for (const o of [{}, { kcal: 2160 }, { kcal: 1670 }, { kcal: 3090 }, { food: { goalKcal: 2500 } }, { entries: meals(LONG, 2100), weights: weighed(LONG) }]) {
    const goal = logGoal(month(o));
    assert.notEqual(goal, null);
    assert.deepEqual(logStatus(month(o)), { kind: 'offer', own: 'food' in o, goal });
  }
});

test('the offer comes before "fits": 190 from the goal in use, and the rule\'s own number 200 away', () => {
  const o = { kcal: 2210, food: { goalKcal: 2400 } };
  assert.equal(logGoal(month(o)).kcal, 2200);
  assert.deepEqual(logStatus(month(o)), { kind: 'offer', own: true, goal: logGoal(month(o)) });
});

test('the 4 weeks hold enough, no offer: "fits" when the goal in use is less than 200 from what the log asks for', () => {
  for (const kcal of [2380, 2300, 2190, 2181, 2570]) {
    assert.equal(logGoal(month({ kcal })), null, `${kcal}`);
    assert.deepEqual(logStatus(month({ kcal })), FITS, `${kcal}: ${Math.abs(2380 - kcal)} apart`);
  }
  // a number of one's own: 2900 in use, the log asks for 2950 (inside what the rule believes: 1666 to 3094)
  assert.deepEqual(logStatus(month({ kcal: 2950, food: { goalKcal: 2900 } })), { ...FITS, own: true });
  // judged without the look two weeks back: 6 weeks at 2380 fit, whatever the earlier weeks said
  assert.deepEqual(logStatus(month({ entries: meals(LONG, 2380), weights: weighed(LONG) })), { ...FITS, weigh: { days: 28 } });
});

test('"fits" names the weigh-in days of the rule\'s own line, also in the 4 weeks with the night the clocks go back', () => {
  // 9 days with a weigh-in, the first more than 28 times 24 hours before the last: the rule's line holds 8
  const on = (d, h, m = 0) => new Date(2026, 10, 10 + d, h, m).getTime();
  const at = [on(-28, 0, 10), ...[-25, -22, -19, -16, -13, -10, -7].map((d) => on(d, 7)), on(-1, 23, 50)];
  const nine = { entries: at.map((x, i) => ({ id: `c${i}`, at: x, kg: 80 })) };
  const food = meals(ALL, 2380).map((e, i) => ({ ...e, at: on(ALL[i], 12) }));
  assert.deepEqual(logStatus(month({ entries: food, weights: nine, now: on(0, 18, 42) })), FITS);
});

test('"fits" only when both ways to read the days with little food give a day less than 200 from the goal in use', () => {
  // 2380 on most days, 1000 on some (under half of the middle day: not logged to its end, or little was eaten)
  const some = (n) => meals(ALL, (d) => (d >= -4 * n && d % 4 === 0 ? 1000 : 2380));
  assert.equal(some(4).filter((e) => e.n.kcal === 1000).length, 4);
  // 4 such days: every day with food 2183, the days logged to their end 2380: 197 and 0 from the goal
  assert.deepEqual(logStatus(month({ entries: some(4) })), { ...FITS, food: { days: 24 } });
  // 5 such days: 2134 and 2380: one reading is 246 away
  assert.equal(logGoal(month({ entries: some(5) })), null);
  assert.deepEqual(logStatus(month({ entries: some(5) })), NONE);
  // a number of one's own between the two readings: 97 and 100 away fits; between readings 629 apart it does not
  assert.deepEqual(logStatus(month({ entries: some(4), food: { goalKcal: 2280 } })), { ...FITS, own: true, food: { days: 24 } });
  const fast = (d) => ([2, 4].includes(new Date(day(d)).getDay()) ? 500 : 2700);
  assert.equal(logGoal(month({ entries: meals(ALL, fast), food: { goalKcal: 2400 } })), null);
  assert.deepEqual(logStatus(month({ entries: meals(ALL, fast), food: { goalKcal: 2400 } })), { ...NONE, own: true });
  // one reading believed (2969), the other not (3120 is over 3094): no "fits" from it, though both are under 200 away
  const edge = meals(ALL, (d) => (d >= -8 && d % 4 === 0 ? 1000 : 3120));
  assert.deepEqual(logStatus(month({ entries: edge, food: { goalKcal: 3000 } })), { ...NONE, own: true });
});

test('"fits": each reading on its own must be believed, and lie less than 200 from the goal in use', () => {
  // 4 days of 980 and 24 of 2380: every day with food 2180, exactly 200 under the goal; the days logged to their end 2380
  const four = (kcal) => meals(ALL, (d) => (d >= -16 && d % 4 === 0 ? kcal : 2380));
  assert.deepEqual(logStatus(month({ entries: four(980) })), NONE, '200 and 0');
  assert.deepEqual(logStatus(month({ entries: four(987) })), { ...FITS, food: { days: 24 } }, '199 and 0');
  // the other side: a goal of 2180 stands on the lower reading, 200 under the higher one
  assert.deepEqual(logStatus(month({ entries: four(980), food: { goalKcal: 2180 } })), { ...NONE, own: true }, '0 and 200');
  assert.deepEqual(logStatus(month({ entries: four(980), food: { goalKcal: 2181 } })), { ...FITS, own: true, food: { days: 24 } }, '1 and 199');
  // 2 days of 800 and 26 of 1700: 1636 is under 1666, so not believed; 1700 is; both are under 200 from 1750
  const edge = meals(ALL, (d) => (d === -8 || d === -4 ? 800 : 1700));
  assert.equal(logGoal(month({ entries: edge, food: { goalKcal: 1750 } })), null);
  assert.deepEqual(logStatus(month({ entries: edge, food: { goalKcal: 1750 } })), { ...NONE, own: true });
  // a number of one's own that the log puts 200 higher: no "fits" on that side either (the rule's own step has no word)
  assert.deepEqual(logStatus(month({ kcal: 2000, food: { goalKcal: 1800 } })), { ...NONE, own: true });
  assert.deepEqual(logStatus(month({ kcal: 1999, food: { goalKcal: 1800 } })), { ...FITS, own: true });
  // a number of one's own under the floor is the floor (1500), as everywhere in the app
  assert.deepEqual(logStatus(month({ kcal: 1690, food: { goalKcal: 1400 } })), { ...FITS, own: true }, '190 from 1500');
});

test('"fits" counts as the rule counts: what went into the weight, the weight goal, the workouts and their switch', () => {
  // half a kilogram a week lost is 550 kcal a day from the body: 1830 eaten were 2380 used
  const losing = weighed(EIGHT, (d) => 80 - (d + 1) * 0.5 / 7);
  assert.deepEqual(logStatus(month({ kcal: 1830, weights: losing })), FITS);
  assert.notEqual(logStatus(month({ kcal: 2380, weights: losing })).kind, 'fits');
  // a weight goal of half a kilogram a week less: 550 under the everyday need, on both sides of the comparison
  const goal = { kg: 75, by: 'rate', rateKg: 0.5, fromKg: 82, fromAt: day(-40) };
  assert.deepEqual(logStatus(month({ kcal: 2380, weight: goal })), FITS);
  // 12 workouts of 700 kcal in the 4 weeks: 300 a day on average, the formula's day 2680
  const records = worked(12, 700);
  assert.deepEqual(logStatus(month({ kcal: 2680, records })), FITS);
  assert.deepEqual(logStatus(month({ kcal: 2870, records })), FITS, '190 from 2680, 490 from 2380');
  assert.deepEqual(logStatus(month({ kcal: 2470, records })).kind, 'offer', '210 from 2680');
  // workouts not added to the goal: the goal in use is 2380
  assert.deepEqual(logStatus(month({ kcal: 2470, records, food: { addWorkouts: false } })), FITS, '90 from 2380');
  // believed from 1876 to 3484, around the formula's day with the workouts in it
  assert.deepEqual(logStatus(month({ kcal: 3200, records, food: { goalKcal: 3200 } })), { ...FITS, own: true });
  assert.deepEqual(logStatus(month({ kcal: 1800, records, food: { goalKcal: 1800 } })), { ...NONE, own: true });
  // 8 workouts of 420 kcal are 120 a day: the formula's day 2500, believed from 1750 to 3250, both of them in
  const eight = worked(8, 420);
  for (const [kcal, goalKcal, want] of [[1750, 1800, FITS], [1749, 1800, NONE], [3250, 3200, FITS], [3251, 3200, NONE]]) {
    assert.deepEqual(logStatus(month({ kcal, records: eight, food: { goalKcal } })), { ...want, own: true }, `${kcal}`);
  }
});

test('the 4 weeks hold enough, no offer, not "fits": one answer for every other case, with no reason and no side', () => {
  assert.deepEqual(logStatus(month({ kcal: 1200 })), NONE, 'too far under the formula to believe');
  assert.deepEqual(logStatus(month({ kcal: 3300 })), NONE, 'too far over it');
  assert.deepEqual(logStatus(month({ kcal: 2180 })), NONE, '200 apart, and the rule rounds it to 2200: 180 apart, no offer');
  assert.deepEqual(logStatus(month({ kcal: 1750, food: { goalKcal: 2100 } })), { ...NONE, own: true }, 'the log asks for 350 less, the rule goes to 2050 only');
  assert.deepEqual(logStatus(month({ kcal: 1700, food: { goalKcal: 1500 } })), { ...NONE, own: true }, 'the word and the step disagree');
  // a number of one's own far under the formula, and a log that agrees with it: the rule does not believe that log
  assert.deepEqual(logStatus(month({ kcal: 1550, food: { goalKcal: 1500 } })), { ...NONE, own: true }, 'no "fits" from a log that is not believed');
  // the earlier 4 weeks said something else: no card, and no "fits" either
  const turned = meals(LONG, (d) => (d >= -14 ? 1800 : 2380));
  assert.equal(logGoal(month({ entries: turned, weights: weighed(LONG) })), null);
  assert.deepEqual(logStatus(month({ entries: turned, weights: weighed(LONG) })), NONE);
});

test('a woman whose worked-out day is the floor: never a word that the log asks for less', () => {
  // 66 years, 150 cm, 48 kg, mostly sitting: everyday life 1112, the goal 1200 (the floor)
  const her = { profile: { sex: 'female', birthDate: '1960-06-15', birthYear: 1960, heightCm: 150, weightKg: 48, lifestyle: 'sit' }, weights: weighed(EIGHT, () => 48) };
  assert.deepEqual(logStatus(month({ ...her, kcal: 1050 })), FITS, '150 apart');
  assert.deepEqual(logStatus(month({ ...her, kcal: 950 })), NONE, '250 apart: no number under the floor, and no word about it');
  assert.deepEqual(logStatus(month({ ...her, kcal: 1400 })), NONE);
});

test('the rides and workouts not known: the counts at most, never an answer', () => {
  assert.equal(logStatus(month({ records: null })), null, 'full logs: nothing can be said');
  assert.equal(logStatus(month({ records: undefined })), null);
  assert.equal(logStatus(month({ records: null, kcal: 2380 })), null, 'not even "fits"');
  assert.deepEqual(logStatus(month({ records: null, entries: meals(YOUNG, 2100), weights: weighed([-9, -5, -1]) })), count(9, 0, 3, 8));
  for (const records of [{}, 'none', 0, { length: 3 }]) assert.equal(logStatus(month({ records })), null, `no list: ${JSON.stringify(records)}`);
});

test('logAsked(): whether the log can ever answer this person, whatever the log holds', () => {
  const ask = (o) => { const { settings, weights, now } = month(o); return logAsked({ settings, weights, now }); };
  for (const [why, o] of NOBODY) assert.equal(ask(o), false, why);
  for (const now of [undefined, null, NaN]) assert.equal(logAsked({ ...month(), now }), false);
  for (const [why, o] of [['worked out', {}], ['a number of one\'s own', { food: { goalKcal: 2000 } }], ['no weigh-in: the profile\'s weight', { weights: { entries: [] } }],
    ['no weight log given', { weights: undefined }], ['59.9 kg, the lowest healthy weight', { weights: weighed(EIGHT, () => 59.9) }], ['18 today', { profile: { birthDate: '2008-12-17', birthYear: 2008 } }]]) {
    assert.equal(ask(o), true, why);
    assert.equal(logStatus(month({ ...o, entries: [] })).kind, 'count', `${why}: with too little logged, a count`);
  }
  // it follows the latest weight, and never reads the food log or the records
  assert.equal(ask({ weights: weighed([-1], () => 59.8) }), false);
  const shut = { ...month(), get entries() { throw new Error('the food log was read'); }, get records() { throw new Error('the records were read'); } };
  assert.throws(() => shut.entries);
  assert.equal(logAsked(Object.defineProperties({}, Object.getOwnPropertyDescriptors(shut))), true);
  Object.defineProperty(shut, 'settings', { value: person({ setup: { gentle: true } }) });
  assert.equal(logAsked(shut), false);
});

test('pure: nothing given is changed, and the same input gives the same answer', () => {
  const freeze = (v) => { if (v && typeof v === 'object') { Object.values(v).forEach(freeze); Object.freeze(v); } return v; };
  for (const o of [{}, { kcal: 2380 }, { kcal: 1200 }, { entries: meals(YOUNG, 2100) }]) {
    const input = freeze(month(o));
    const before = JSON.stringify(input);
    assert.deepEqual(logStatus(input), logStatus(input));
    assert.equal(JSON.stringify(input), before);
  }
  assert.deepEqual({ ...LOG_GOAL }, { days: 28, foodDays: 20, half: 0.5, weighDays: 8, spanDays: 21, band: 0.15, far: 0.30, step: 50, apart: 200, back: 14, backApart: 100 },
    'no new number: the rule\'s own');
  assert.equal(Object.isFrozen(LOG_GOAL), true);
});

test('2000 made-up months: an offer exactly when the rule answers, counting exactly while a count is short, never an answer without the rides', () => {
  let seed = 20261224;
  const rnd = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const pick = (list) => list[Math.floor(rnd() * list.length)];
  const seen = {};
  let twoReadings = 0;
  for (let i = 0; i < 2000; i += 1) {
    const span = pick([0, 3, 9, 19, 20, 21, 23, 28, 42]);
    const level = pick([1200, 1700, 2100, 2200, 2380, 2600, 3300]);
    const foodGap = pick([0, 0, 0.15, 0.3]); const weighGap = pick([0, 0, 0.5, 0.8]); const part = pick([0, 0, 0.1]);
    const days = range(-Math.max(span, 1), -1).filter(() => span > 0 && rnd() >= foodGap);
    const o = { entries: meals(days, () => Math.round(level + 300 * (rnd() - 0.5)) * (rnd() < part ? 0.4 : 1)),
      weights: weighed(range(-Math.max(span, 1), 0).filter(() => span > 0 && rnd() >= weighGap), () => 80 + (rnd() - 0.5)),
      food: pick([{}, {}, { goalKcal: pick([1500, 2000, 2400, 3000]) }, { goalOff: true }, { addWorkouts: false }]),
      setup: { gentle: rnd() < 0.05 }, profile: pick([{}, {}, {}, { birthDate: '2010-03-01', birthYear: 2010 }, { heightSet: false, heightCm: 175 }]),
      records: pick([[], [], [{ id: 'r', startedAt: day(-3, 9), endedAt: day(-3, 10), summary: { movingSec: 3600, kcal: 420 } }]]) };
    const input = month(o);
    const before = JSON.stringify(input);
    const st = logStatus(input);
    const goal = logGoal(input);
    assert.equal(JSON.stringify(input), before, 'the input stays as it was');
    assert.equal(st?.kind === 'offer', goal !== null, `month ${i}`);
    if (goal) assert.deepEqual(st.goal, goal, `month ${i}`);
    // the three counts, made here from the 28 days themselves (one meal and at most one weigh-in a day, always at 07:00)
    const inside = (id) => Number(id.slice(1)) >= -28 && Number(id.slice(1)) <= -1;
    const eaten = input.entries.filter((e) => inside(e.id)).map((e) => e.n.kcal).sort((a, b) => a - b);
    const mid = eaten.length % 2 ? eaten[(eaten.length - 1) / 2] : (eaten[eaten.length / 2 - 1] + eaten[eaten.length / 2]) / 2;
    const whole = eaten.filter((k) => k >= mid / 2);
    const on = input.weights.entries.filter((e) => inside(e.id)).map((e) => Number(e.id.slice(1)));
    const between = on.length ? Math.max(...on) - Math.min(...on) : 0;
    const short = whole.length < 20 || on.length < 8 || between < 21;
    if (st) assert.equal(st.kind === 'count', short, `month ${i}: a count exactly while one of the three is short`);
    if (st?.kind === 'count') assert.deepEqual(st, count(whole.length, eaten.length - whole.length, on.length, between, 'goalKcal' in o.food), `month ${i}`);
    if (st?.kind === 'fits') {
      const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;
      assert.ok(mean(whole) - mean(eaten) < 2 * LOG_GOAL.apart, `month ${i}: "fits" from two readings 400 or more apart`);
      if (whole.length < eaten.length) twoReadings += 1;
    }
    assert.equal(logAsked(input), st !== null, `month ${i}: asked exactly when there is something to say`);
    if (st && st.kind !== 'count') assert.equal(logStatus({ ...input, entries: [] }).kind, 'count', `month ${i}: the same person with no food is counted`);
    const blind = logStatus({ ...input, records: null });
    assert.deepEqual(blind, st?.kind === 'count' ? st : null, `month ${i}: without the rides, the counts or nothing`);
    if (o.food.goalOff || o.setup.gentle || 'birthDate' in o.profile || 'heightSet' in o.profile) assert.equal(st, null, `month ${i}: nobody to speak to`);
    seen[st?.kind ?? 'nobody'] = (seen[st?.kind ?? 'nobody'] ?? 0) + 1;
  }
  for (const kind of ['nobody', 'count', 'offer', 'fits', 'none']) assert.ok(seen[kind] > 20, `${kind}: ${seen[kind]} of 2000 months`);
  assert.ok(twoReadings > 5, `"fits" with some days logged in part: ${twoReadings}`);
});

// 4.21.0 "a number from the log" (docs/health/food.md decision 9a): the pure rule js/core/food-log-goal.js, each of its
// 14 steps alone, with numbers worked by hand in the comments, and one property test over made-up months. Every value
// here is made up.
// Run: node --test tests/f-log-goal-4-21-0.test.mjs
process.env.TZ = 'Europe/Paris';
import test from 'node:test';
import assert from 'node:assert/strict';

import { dayKey, shiftDay } from '../js/core/day.js';
import { FOOD_DEFAULTS } from '../js/core/food-settings.js';
import { dayGoal, workoutKcalOn } from '../js/core/food-goal.js';
import { LOG_GOAL, logGoal } from '../js/core/food-log-goal.js';

/** "now" is Thursday 17 December 2026, 18:42; day(-1) is yesterday at noon, day(-28) the first of the 4 weeks. */
const day = (n, h = 12, m = 0) => new Date(2026, 11, 17 + n, h, m).getTime();
const NOW = day(0, 18, 42);
const ALL = Array.from({ length: 28 }, (_, i) => i - 28);   // -28 … -1
/** Eight days with a weigh-in, 28 days from the first to the last (today's, at 07:00, counts). */
const EIGHT = [-28, -24, -20, -16, -12, -8, -4, 0];

/** One entry a day: `kcal` a number for every day, or what a day gets. */
const meals = (days, kcal) => days.map((d) => ({ id: `f${d}`, at: day(d), meal: 'lunch', name: 'Made-up meal', n: { kcal: typeof kcal === 'function' ? kcal(d) : kcal } }));
const weighed = (days, kg = () => 80) => ({ entries: days.map((d) => ({ id: `w${d}`, at: day(d, 7), kg: kg(d) })) });
/** A man of 40, 180 cm, some walking. At 80 kg: at rest 10 × 80 + 6.25 × 180 − 5 × 40 + 5 = 1730, everyday life
 *  × 1.375 = 2378.75 → 2379, the goal's base to 10 = 2380. Its band: 2023 to 2737; believed from 1666 to 3094. */
const person = ({ profile = {}, food = {}, setup = {}, weight = null } = {}) => ({
  profile: { weightKg: 80, heightCm: 180, heightSet: true, birthDate: '1986-06-15', birthYear: 1986, sex: 'male', lifestyle: 'mixed', ...profile },
  health: { food: { ...FOOD_DEFAULTS, ...food }, setup: { gentle: false, leftOut: false, ...setup } }, goals: { weight } });
const month = (o = {}) => ({ settings: person(o), weights: o.weights ?? weighed(EIGHT), entries: o.entries ?? meals(ALL, o.kcal ?? 2100),
  records: o.records ?? [], now: NOW });
const workout = (d, kcal, more = {}) => ({ id: `r${d}`, startedAt: day(d, 9), endedAt: day(d, 10), summary: { movingSec: 3600, kcal }, ...more });
const near = (a, b) => Math.abs(a - b) < 1e-9;

test('the numbers of the rule are the contract\'s', () => {
  assert.deepEqual({ ...LOG_GOAL }, { days: 28, foodDays: 20, half: 0.5, weighDays: 8, spanDays: 21, band: 0.15, far: 0.30, step: 50, apart: 100 });
  assert.equal(Object.isFrozen(LOG_GOAL), true);
});

test('a full month, a steady weight: what was eaten is what the body used, and the whole answer', () => {
  // intake 2100, weight flat → need 2100, wanted 2100; formula 2380: inside 2023…2737 → 2100; the goal in use 2380: 280 apart
  const got = logGoal(month());
  assert.equal(near(got.perWeek, 0), true);
  assert.deepEqual({ ...got, perWeek: 0 }, { kcal: 2100, held: null, need: 2100, food: { kcal: 2100, days: 28 }, weigh: { days: 8, span: 28 },
    perWeek: 0, formula: 2380, inUse: 2380, floor: 1500 });
});

test('pure: nothing given is changed, the same input gives the same answer', () => {
  const freeze = (v) => { if (v && typeof v === 'object') { Object.values(v).forEach(freeze); Object.freeze(v); } return v; };
  const input = freeze(month({ records: [workout(-3, 400)], weight: { kg: 75, by: 'rate', rateKg: 0.5, fromKg: 82, fromAt: day(-40) } }));
  const before = JSON.stringify(input);
  const first = logGoal(input);
  assert.deepEqual(logGoal(input), first);
  assert.equal(JSON.stringify(input), before);
  assert.equal(logGoal({ ...month(), now: undefined }), null, 'no moment, no answer');
  assert.equal(logGoal({ ...month(), entries: null }), null);
  assert.equal(logGoal({ ...month(), weights: null }), null);
});

test('step 1: under 18, the goal switched off, or a condition noted by the setup: no answer', () => {
  assert.equal(logGoal(month({ profile: { birthDate: '2009-06-15', birthYear: 2009 } })), null, '17 years old');
  assert.equal(logGoal(month({ profile: { birthDate: '2009-06-15', birthYear: 2009 }, food: { goalKcal: 2600 } })), null, '17 with a number of their own');
  assert.equal(logGoal(month({ profile: { birthDate: null, birthYear: 2008 } })), null, '18 from the year alone may still be 17');
  assert.notEqual(logGoal(month({ profile: { birthDate: '2008-12-17', birthYear: 2008 } })), null, '18 today');
  assert.equal(logGoal(month({ food: { goalOff: true } })), null);
  assert.equal(logGoal(month({ food: { goalOff: true, goalKcal: 2600 } })), null);
  assert.equal(logGoal(month({ setup: { gentle: true } })), null);
  assert.notEqual(logGoal(month({ setup: { gentle: false, leftOut: true } })), null, 'something left out for a pain is no condition');
  const noSetup = month();
  delete noSetup.settings.health.setup;
  assert.equal(logGoal(noSetup).kcal, 2100, 'who never ran the setup');
});

test('step 2: without an age or a height there is no formula to hold the number to, also with a number of one\'s own', () => {
  for (const food of [{}, { goalKcal: 2600 }]) {
    assert.equal(logGoal(month({ food, profile: { birthDate: null, birthYear: null } })), null, 'no age');
    assert.equal(logGoal(month({ food, profile: { heightCm: null } })), null, 'no height');
    assert.equal(logGoal(month({ food, profile: { heightCm: 175, heightSet: false } })), null, 'a height nobody gave');
  }
});

test('step 3: under a healthy weight for the height there is no answer', () => {
  // 180 cm: BMI 18.5 = 59.94 → 59.9 kg. At 59.9 kg: at rest 1529, everyday 2102.4 → 2102 → base 2100; eaten 1850 →
  // inside 1785…2415 → 1850, 250 from the goal in use
  const at = (kg) => logGoal(month({ kcal: 1850, weights: weighed(EIGHT, () => kg) }));
  assert.deepEqual([at(59.9).kcal, at(59.9).formula], [1850, 2100]);
  assert.equal(at(59.8), null);
});

test('step 4: 20 days of food at least; today and the days before the 4 weeks are not in it', () => {
  const last = (n) => ALL.slice(28 - n);
  assert.equal(logGoal(month({ entries: meals(last(19), 2100) })), null);
  assert.deepEqual(logGoal(month({ entries: meals(last(20), 2100) })).food, { kcal: 2100, days: 20 });
  assert.equal(logGoal(month({ entries: [] })), null, 'no food at all');
  // today's food and food of 29 days ago change nothing
  const more = [...meals(ALL, 2100), ...meals([0], 9000), ...meals([-29, -30], 9000)];
  assert.deepEqual(logGoal(month({ entries: more })), logGoal(month()));
  assert.equal(logGoal(month({ entries: [...meals(last(19), 2100), ...meals([0, -29], 2100)] })), null, '19 days, today and an older day do not make 20');
  // two entries of one day are one day
  const twice = [...meals(ALL, 1100), ...meals(ALL, 1000).map((e) => ({ ...e, id: `x${e.id}`, at: e.at + 3_600_000 }))];
  assert.deepEqual(logGoal(month({ entries: twice })).food, { kcal: 2100, days: 28 });
});

test('step 4: a day under half of the middle day was not logged to its end and does not count', () => {
  const full = ALL.slice(0, 20);
  const half = ALL.slice(20, 23);
  // 20 days at 2100 and 3 at 1000: the middle day is 2100, half of it 1050 → 20 days count, the mean stays 2100
  assert.deepEqual(logGoal(month({ entries: [...meals(full, 2100), ...meals(half, 1000)] })).food, { kcal: 2100, days: 20 });
  // 1050 is half: it counts → 23 days, mean (20 × 2100 + 3 × 1050) / 23 = 1963.04 → 1963
  assert.deepEqual(logGoal(month({ entries: [...meals(full, 2100), ...meals(half, 1050)] })).food, { kcal: 1963, days: 23 });
  // 19 whole days and 3 half-filled ones are 22 days with food, but not 20 that count
  assert.equal(logGoal(month({ entries: [...meals(ALL.slice(0, 19), 2100), ...meals(half, 1000)] })), null);
});

test('step 4: the middle of an even count is the mean of the two middle days', () => {
  // 24 days: one low day, 11 at 2000, 12 at 2400 → the two middle ones are 2000 and 2400: 2200, half of it 1100
  const days = ALL.slice(0, 24);
  const eaten = (low) => meals(days, (d) => (d === days[0] ? low : days.indexOf(d) <= 11 ? 2000 : 2400));
  // 1100 counts: (1100 + 11 × 2000 + 12 × 2400) / 24 = 2162.5 → 2163; the answer round(2162.5 / 50) × 50 = 2150
  const counted = logGoal(month({ entries: eaten(1100) }));
  assert.deepEqual([counted.food, counted.kcal], [{ kcal: 2163, days: 24 }, 2150]);
  // 1099 does not: (11 × 2000 + 12 × 2400) / 23 = 2208.7 → 2209; the answer 2200
  const left = logGoal(month({ entries: eaten(1099) }));
  assert.deepEqual([left.food, left.kcal], [{ kcal: 2209, days: 23 }, 2200]);
});

test('step 5: 8 days with a weigh-in at least, from the first of the 28 days up to now', () => {
  const seven = [-28, -24, -20, -16, -12, -8, 0];
  assert.equal(logGoal(month({ weights: weighed(seven) })), null);
  assert.deepEqual(logGoal(month({ weights: weighed(EIGHT) })).weigh, { days: 8, span: 28 });
  assert.equal(logGoal(month({ weights: weighed([-29, ...seven]) })), null, 'a weigh-in of 29 days ago is not one of them');
  const later = { entries: [...weighed(seven).entries, { id: 'w-late', at: day(0, 20), kg: 80 }] };
  assert.equal(logGoal(month({ weights: later })), null, 'nor one after now');
  assert.equal(logGoal(month({ weights: { entries: [] } })), null);
  // entries without a weight (a waist alone) are no weigh-ins
  const waist = { entries: [...weighed(seven).entries, { id: 'w-waist', at: day(-4, 7), kg: null, waistCm: 90 }].sort((a, b) => a.at - b.at) };
  assert.equal(logGoal(month({ weights: waist })), null);
});

test('step 5: three weigh-ins on one day count once, and the first of that day is taken', () => {
  const extra = [{ id: 'x1', at: day(-12, 12), kg: 83 }, { id: 'x2', at: day(-12, 20), kg: 84 }];
  const withExtra = (days) => ({ entries: [...weighed(days).entries, ...extra].sort((a, b) => a.at - b.at) });
  // 8 days: the two later ones of day −12 would bend the line; with the first alone the weight stays flat
  const got = logGoal(month({ weights: withExtra(EIGHT) }));
  assert.deepEqual([got.weigh, near(got.perWeek, 0), got.kcal], [{ days: 8, span: 28 }, true, 2100]);
  // 7 days and 9 weigh-ins are still 7 days
  assert.equal(logGoal(month({ weights: withExtra([-28, -24, -20, -16, -12, -8, 0]) })), null);
});

test('step 5: the weigh-ins span 21 days at least', () => {
  assert.equal(logGoal(month({ weights: weighed([-20, -18, -15, -12, -9, -6, -3, 0]) })), null, '20 days');
  assert.deepEqual(logGoal(month({ weights: weighed([-21, -18, -15, -12, -9, -6, -3, 0]) })).weigh, { days: 8, span: 21 });
  assert.equal(logGoal(month({ weights: weighed([-7, -6, -5, -4, -3, -2, -1, 0]) })), null, 'eight days in a row');
});

test('steps 6 and 8: what went into the weight is taken out, and the weight goal as the formula takes it, with its switch', () => {
  // the weight falls 0.05 kg a day (0.35 a week) to 80 kg today: 0.05 × 7700 = 385 kcal a day were missing
  const falling = weighed(EIGHT, (d) => 80 - 0.05 * d);
  const goal = (rateKg) => ({ kg: 75, by: 'rate', rateKg, fromKg: 82, fromAt: day(-40) });
  // no weight goal: need 2200 + 385 = 2585 = wanted; formula 2380, band to 2737 → round(2585 / 50) × 50 = 2600
  const none = logGoal(month({ kcal: 2200, weights: falling }));
  assert.deepEqual([none.kcal, none.held, none.need, none.formula, none.inUse], [2600, null, 2585, 2380, 2380]);
  assert.equal(near(none.perWeek, -0.35), true);
  // 0.5 kg a week: 550 kcal a day off → base to10(2379 − 550) = 1830; wanted 2585 − 550 = 2035, inside 1555.5…2104.5 → 2050
  const half = logGoal(month({ kcal: 2200, weights: falling, weight: goal(0.5) }));
  assert.deepEqual([half.kcal, half.held, half.need, half.formula, half.inUse], [2050, null, 2585, 1830, 1830]);
  // 1 kg a week is held to the safe pace (0.8 kg) and then to 750 kcal: base to10(2379 − 750) = 1630; wanted 1835 → 1850
  const fast = logGoal(month({ kcal: 2200, weights: falling, weight: goal(1) }));
  assert.deepEqual([fast.kcal, fast.held, fast.formula], [1850, null, 1630]);
  // the switch "Weight goal" off: nothing is taken off, as without a goal
  const off = logGoal(month({ kcal: 2200, weights: falling, weight: goal(0.5), food: { weightGoal: false } }));
  assert.deepEqual([off.kcal, off.formula], [2600, 2380]);
  // a rising weight: 0.05 kg a day more → 385 kcal a day too many: need 2600 − 385 = 2215 → 2200, 180 from 2380
  const rising = logGoal(month({ kcal: 2600, weights: weighed(EIGHT, (d) => 80 + 0.05 * d) }));
  assert.deepEqual([rising.kcal, rising.need], [2200, 2215]);
  assert.equal(near(rising.perWeek, 0.35), true);
});

test('steps 7, 8 and 13: an average day\'s workouts are in the formula\'s day; with "workouts" switched off the day in use has none', () => {
  // 14 workouts of 400 kcal in the 28 days: 200 a day → formula 2380 + 200 = 2580, band 2193…2967
  const records = ALL.filter((d) => d % 2 === 0).map((d) => workout(d, 400));
  assert.equal(records.length, 14);
  // eaten 2500 → 2500; the day in use is 2580: 80 apart, nothing to say
  assert.equal(logGoal(month({ kcal: 2500, records })), null);
  // switched off, the day in use is the base alone, 2380: 120 apart
  const off = logGoal(month({ kcal: 2500, records, food: { addWorkouts: false } }));
  assert.deepEqual([off.kcal, off.held, off.formula, off.inUse], [2500, null, 2580, 2380]);
  // eaten 2300 → 2300, 280 from 2580
  const on = logGoal(month({ kcal: 2300, records }));
  assert.deepEqual([on.kcal, on.formula, on.inUse], [2300, 2580, 2580]);
  // without the workouts 2200 would be inside the band of 2380 (from 2023); with them the band starts at 2193
  assert.deepEqual([logGoal(month({ kcal: 2150, records })).kcal, logGoal(month({ kcal: 2150, records })).held], [2200, 'less']);
});

test('step 7: an entry added by hand, a demo ride, a record without calories, today\'s and older workouts give no workout calories', () => {
  const none = [
    { id: 'h1', kind: 'cardio', sport: 'football', source: 'hand', startedAt: day(-3, 16), endedAt: day(-3, 17), summary: { movingSec: 3600, elapsedSec: 3600 } },
    workout(-5, 500, { source: 'sim' }), workout(-6, null), workout(-7, 0), workout(0, 900), workout(-29, 900),
  ];
  assert.deepEqual(ALL.map((d) => workoutKcalOn(none, dayKey(day(d)))).filter(Boolean), []);
  assert.deepEqual(logGoal(month({ records: none })), logGoal(month()));
  assert.equal(logGoal(month({ records: none })).formula, 2380);
  // one counted workout of 560 kcal is 20 a day
  assert.equal(logGoal(month({ records: [...none, workout(-2, 560)] })).formula, 2400);
});

test('step 9: more than 30 % from the formula\'s day is too far to believe: no answer', () => {
  // formula 2380: believed from 1666 to 3094
  assert.equal(logGoal(month({ kcal: 1660 })), null);
  assert.equal(logGoal(month({ kcal: 3100 })), null);
  assert.deepEqual([logGoal(month({ kcal: 1670 })).held, logGoal(month({ kcal: 3090 })).held], ['less', 'more']);
});

test('steps 10 and 11: held to 15 % around the formula\'s day, rounded to 50 and never out of the band', () => {
  const got = (kcal) => { const g = logGoal(month({ kcal })); return [g.kcal, g.held]; };
  // the band of 2380: 2023 to 2737
  assert.deepEqual(got(1670), [2050, 'less'], 'held at 2023: 2000 would be under it, so 2050');
  assert.deepEqual(got(2020), [2050, 'less']);
  assert.deepEqual(got(2024), [2050, null], 'inside the band, but its 50 (2000) is not: the next one up');
  assert.deepEqual(got(2030), [2050, null]);
  assert.deepEqual(got(2074), [2050, null]);
  assert.deepEqual(got(2076), [2100, null]);
  assert.deepEqual(got(2736), [2700, null], 'inside the band, but its 50 (2750) is not: the next one down');
  assert.deepEqual(got(2740), [2700, 'more']);
  assert.deepEqual(got(3090), [2700, 'more']);
});

test('step 12: never under the floor, 1200 for women and 1500 for men and when the sex is not given', () => {
  // a woman of 40, 150 cm, 45 kg, mostly sitting: at rest 450 + 937.5 − 200 − 161 = 1026.5, × 1.2 = 1231.8 → base 1230.
  // eaten 1000 (believed from 861): held at 1045.5 → 1050, under the floor → 1200
  const woman = (food) => month({ kcal: 1000, weights: weighed(EIGHT, () => 45), food,
    profile: { sex: 'female', heightCm: 150, lifestyle: 'sit' } });
  assert.deepEqual(logGoal(woman({ goalKcal: 1500 })), { kcal: 1200, held: 'less', need: 1000, food: { kcal: 1000, days: 28 }, weigh: { days: 8, span: 28 },
    perWeek: logGoal(woman({ goalKcal: 1500 })).perWeek, formula: 1230, inUse: 1500, floor: 1200 });
  assert.equal(logGoal(woman({})), null, 'with the worked-out goal she is at 1230 already: 30 apart');
  // a man of 60, 160 cm, 50 kg, mostly sitting: at rest 500 + 1000 − 300 + 5 = 1205, × 1.2 = 1446 → 1450, floored: base 1500.
  // eaten 1200 (believed from 1050): held at 1275 → 1300, under the floor → 1500
  const man = (food, profile = {}) => month({ kcal: 1200, weights: weighed(EIGHT, () => 50), food,
    profile: { heightCm: 160, birthDate: '1966-06-15', birthYear: 1966, lifestyle: 'sit', ...profile } });
  const m = logGoal(man({ goalKcal: 1800 }));
  assert.deepEqual([m.kcal, m.held, m.formula, m.inUse, m.floor], [1500, 'less', 1500, 1800, 1500]);
  assert.equal(logGoal(man({})), null, 'the worked-out goal is the floor already');
  // the sex not given: at rest 500 + 1000 − 300 − 78 = 1122, × 1.2 = 1346.4 → 1350, floored to 1500 as for men
  const x = logGoal(man({ goalKcal: 1800 }, { sex: null }));
  assert.deepEqual([x.kcal, x.held, x.floor], [1500, 'less', 1500]);
});

test('step 12: never over 6000, the most a number of one\'s own can be', () => {
  // 3000 kcal of workouts every day: formula 2380 + 3000 = 5380, band 4573…6187, believed up to 6994
  const records = ALL.map((d) => workout(d, 3000));
  // eaten 6500: held at 6187 → 6150 → over the limit → 6000
  const held = logGoal(month({ kcal: 6500, records }));
  assert.deepEqual([held.kcal, held.held, held.formula, held.inUse], [6000, 'more', 5380, 5380]);
  // eaten 6100: inside the band, still over the limit → 6000, and the words say "more"
  assert.deepEqual([logGoal(month({ kcal: 6100, records })).kcal, logGoal(month({ kcal: 6100, records })).held], [6000, 'more']);
});

test('step 13: a number of one\'s own is the day in use; under 100 apart there is nothing to say', () => {
  const own = (goalKcal, kcal = 2100) => logGoal(month({ kcal, food: { goalKcal } }));
  // eaten 2100 → 2100, whatever the own number is: the band is the formula's (2380), not the own number's
  assert.deepEqual([own(2600).kcal, own(2600).formula, own(2600).inUse], [2100, 2380, 2600]);
  assert.equal(own(2200).kcal, 2100, '100 apart');
  assert.equal(own(2199), null, '99 apart');
  assert.equal(own(2001), null, '99 apart, from below');
  assert.equal(own(2000).kcal, 2100);
  assert.equal(own(2100), null, 'the number is in use already');
  // an own number under the floor counts as the floor (dayGoal): 1500, 600 from 2100
  assert.equal(own(1200).inUse, 1500);
  // the worked-out goal: 2380 in use; eaten 2300 → 2300 is 80 apart, 2280 → 2300 too, 2270 → 2250 is 130 apart
  assert.equal(logGoal(month({ kcal: 2300 })), null);
  assert.equal(logGoal(month({ kcal: 2270 })).kcal, 2250);
});

// ---- the property: some thousand made-up months -------------------------------------------------------------------------

/** A seeded random (mulberry32): the same months at every run. */
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

test('3000 made-up months: null, or a multiple of 50 from the floor to 6000, in the band of that month\'s formula, 100 or more from the day in use; the input stays as it was', () => {
  const rnd = seeded(4210);
  const pick = (list) => list[Math.floor(rnd() * list.length)];
  const between = (lo, hi) => lo + rnd() * (hi - lo);
  const whole = (lo, hi) => Math.floor(between(lo, hi + 1));
  const seen = { answers: 0, less: 0, more: 0, plain: 0, floor: 0, own: 0 };
  for (let i = 0; i < 3000; i += 1) {
    const sex = pick(['male', 'female', null]);
    const heightCm = whole(150, 198);
    const kg0 = Math.round(between(19, 34) * (heightCm / 100) ** 2 * 10) / 10;   // today's weight, some under a healthy one
    const year = whole(1940, 2010);
    const slope = between(-0.12, 0.08);   // kg a day
    const weighDays = ALL.concat(0).filter(() => rnd() < pick([0.2, 0.4, 0.7, 1]));
    const weights = { entries: weighDays.flatMap((d) => {
      const kg = Math.round((kg0 + slope * d + between(-0.4, 0.4)) * 10) / 10;
      const list = [{ id: `w${d}`, at: day(d, 7), kg }];
      if (rnd() < 0.1) list.push({ id: `w${d}b`, at: day(d, 21), kg: kg + 1.2 });
      return list;
    }) };
    if (weights.entries.length && weights.entries.at(-1).at <= NOW) weights.entries.at(-1).kg = kg0;
    const usual = between(1300, 3600);
    const keep = pick([0.6, 0.75, 0.9, 1]);
    const entries = meals(ALL.concat(0).filter(() => rnd() < keep), () => Math.round(usual * (rnd() < 0.12 ? between(0.2, 0.6) : between(0.8, 1.2))));
    const records = ALL.concat(0, -29).filter(() => rnd() < 0.4).map((d) => workout(d, pick([null, 150, 320, 480, 700]), rnd() < 0.1 ? { source: 'sim' } : {}));
    const input = {
      settings: person({
        profile: { sex, heightCm, weightKg: kg0, birthDate: `${year}-03-09`, birthYear: year, lifestyle: pick(['sit', 'mixed', 'feet']) },
        food: { goalKcal: rnd() < 0.3 ? whole(20, 80) * 50 : null, goalOff: rnd() < 0.05, addWorkouts: rnd() < 0.8, weightGoal: rnd() < 0.8 },
        setup: { gentle: rnd() < 0.05 },
        weight: rnd() < 0.5 ? { kg: Math.round(kg0 + between(-12, 6)), by: 'rate', rateKg: pick([0.25, 0.5, 0.75, 1]), fromKg: kg0 + 1, fromAt: day(-60) } : null,
      }),
      weights, entries, records, now: NOW,
    };
    const before = JSON.stringify(input);
    const got = logGoal(input);
    assert.equal(JSON.stringify(input), before, `month ${i}: the input was changed`);
    assert.deepEqual(logGoal(input), got, `month ${i}: another answer the second time`);
    if (got === null) continue;
    // that month's formula and day in use, worked out here from the app's own goal
    const { settings } = input;
    const worked = dayGoal({ settings: { ...settings, health: { ...settings.health, food: { ...settings.health.food, goalKcal: null, goalOff: false } } },
      weights, records: [], now: NOW });
    const today = dayKey(NOW);
    const avgW = ALL.reduce((sum, d) => sum + workoutKcalOn(records, shiftDay(today, d)), 0) / 28;
    const formula = worked.base + avgW;
    const own = settings.health.food.goalKcal;
    const inUse = own !== null ? Math.max(worked.floor, own) : worked.base + (settings.health.food.addWorkouts ? avgW : 0);
    const where = `month ${i}: ${JSON.stringify(got)}`;
    assert.equal(got.kcal % 50, 0, where);
    assert.ok(got.kcal >= worked.floor && got.kcal <= 6000, where);
    assert.ok(got.kcal >= formula * 0.85 - 1e-6 && got.kcal <= formula * 1.15 + 1e-6, `${where} formula ${formula}`);
    assert.ok(Math.abs(got.kcal - inUse) >= 100, `${where} in use ${inUse}`);
    assert.deepEqual([got.formula, got.inUse, got.floor], [Math.round(formula), Math.round(inUse), worked.floor], where);
    assert.ok(got.food.days >= 20 && got.food.days <= 28 && got.weigh.days >= 8 && got.weigh.days <= 29 && got.weigh.span >= 21, where);
    assert.ok([null, 'less', 'more'].includes(got.held), where);
    assert.equal(settings.health.setup.gentle || settings.health.food.goalOff || year > 2008, false, where);
    seen.answers += 1;
    seen[got.held ?? 'plain'] += 1;
    if (got.kcal === worked.floor) seen.floor += 1;
    if (own !== null) seen.own += 1;
  }
  // the months are not all silent: every kind of answer was met
  for (const [kind, n] of Object.entries(seen)) assert.ok(n >= (kind === 'answers' ? 150 : 5), `${kind}: ${n} of 3000 (${JSON.stringify(seen)})`);
});

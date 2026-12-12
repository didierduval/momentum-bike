// Momentum 4.0 water (docs/health/water.md): the goal and its extra, a child's goal, sums, days and streak, the gentle
// notes, the settings, the reminders' times and their calendar events, and that the page is wired up. Invented data only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { CHILD_WATER, DRINKS, WORKOUT_CAP, averageMl, childGoal, cleanWater, fastestHour, goalParts, goalReached, remindTimes, tooMuch,
  totalMl, waterDays, waterGoal, waterStreak, workoutSecByDay } from '../js/core/water.js';
import { REMIND_EVERY, REMIND_START, WATER_DEFAULTS, validateWaterSettings } from '../js/core/water-settings.js';
import { dayCodes, slotEvent } from '../js/core/tracker-calendar.js';
import { dayKey, lastDays } from '../js/core/day.js';

const NOW = new Date(2026, 11, 12, 15, 0).getTime();
const dayKeys = (day, n) => lastDays(new Date(`${day}T12:00`).getTime(), n);
const at = (d, h, m = 0) => new Date(2026, 11, d, h, m).getTime();
const drink = (id, when, ml, kind = 'water') => cleanWater({ id, at: when, ml, drink: kind });
const rider = (kg, born = null, sex = null, water = {}) => ({ profile: { weightKg: kg, birthday: born, sex }, health: { water } });

test('an entry: rounded, a known drink, and nothing outside 10–3000 ml', () => {
  assert.deepEqual(cleanWater({ id: 'a', at: NOW, ml: 250.4, drink: 'tea' }), { id: 'a', at: NOW, ml: 250, drink: 'tea' });
  assert.equal(cleanWater({ id: 'a', at: NOW, ml: 200, drink: 'beer' }).drink, 'water');
  for (const ml of [0, 9, 3001, NaN, '250', null]) assert.equal(cleanWater({ id: 'a', at: NOW, ml }), null, String(ml));
  assert.equal(cleanWater({ ml: 250 }), null);
});

test('every drink counts in full', () => {
  assert.equal(totalMl(DRINKS.map((d, i) => drink(`d${i}`, NOW, 100, d))), DRINKS.length * 100);
  assert.equal(totalMl(undefined), 0);
});

test('an adult goal: 30 ml per kg, to 50 ml, between 1.5 and 3.5 l', () => {
  assert.equal(waterGoal(rider(70)), 2100);
  assert.equal(waterGoal(rider(62)), 1850);
  assert.equal(waterGoal(rider(40)), 1500);
  assert.equal(waterGoal(rider(150)), 3500);
  assert.equal(waterGoal(null), 2100);
  assert.equal(goalParts(rider(70), { now: NOW }).from, 'weight');
});

test('an own goal goes before the weight and the age', () => {
  const p = goalParts(rider(70, null, null, { goalMl: 2400 }), { now: NOW });
  assert.deepEqual([p.base, p.from, p.total], [2400, 'own', 2400]);
});

test('under 18 the goal comes from the age: EFSA intake less the fifth food brings', () => {
  assert.equal(childGoal(6), 1300);
  assert.equal(childGoal(10, 'male'), 1700);
  assert.equal(childGoal(10, 'female'), 1500);
  assert.equal(childGoal(10), 1600);
  assert.equal(childGoal(15, 'male'), 2000);
  assert.equal(childGoal(15, 'female'), 1600);
  assert.equal(CHILD_WATER.at(-1).to, 17);
});

test('workouts add 500 ml an hour, capped for a day, and only while the switch is on', () => {
  const hour = goalParts(rider(70), { now: NOW, sec: 3600 });
  assert.deepEqual([hour.base, hour.extra, hour.total, hour.minutes], [2100, 500, 2600, 60]);
  assert.equal(goalParts(rider(70), { sec: 5 * 3600 }).extra, WORKOUT_CAP.adult.extra);
  assert.equal(goalParts(rider(110), { sec: 5 * 3600 }).total, WORKOUT_CAP.adult.total);
  assert.equal(goalParts(rider(70, null, null, { workouts: false }), { sec: 3600 }).total, 2100);
  // A goal of one's own above the cap is never lowered by a workout.
  assert.deepEqual([4500, 0], [goalParts(rider(70, null, null, { goalMl: 4500 }), { sec: 3600 }).total,
    goalParts(rider(70, null, null, { goalMl: 4500 }), { sec: 3600 }).extra]);
  assert.equal(goalParts(rider(70), { sec: NaN }).total, 2100);
});

test('active seconds per local day', () => {
  const ride = (d, sec) => ({ id: `r${d}${sec}`, kind: 'ride', startedAt: at(d, 10), summary: { movingSec: sec } });
  const map = workoutSecByDay([ride(11, 1200), ride(11, 600), ride(12, 900)]);
  assert.equal(map.get(dayKey(at(11, 10))), 1800);
  assert.equal(map.get(dayKey(at(12, 10))), 900);
  assert.equal(workoutSecByDay(undefined).size, 0);
});

test('days against their goals, the streak and the average', () => {
  const log = [drink('a', at(9, 9), 2000), drink('b', at(10, 9), 1500), drink('c', at(10, 18), 600), drink('d', at(11, 9), 2100),
    drink('e', at(12, 9), 300)];
  const goal = () => 2000;
  const days = waterDays(log, dayKeys('2026-12-12', 5), goal);
  assert.deepEqual(days.map((d) => d.ml), [0, 2000, 2100, 2100, 300]);
  assert.deepEqual(days.map((d) => d.met), [false, true, true, true, false]);
  assert.equal(waterStreak(log, '2026-12-12', goal), 3, 'today still open does not break it');
  assert.equal(averageMl(days), 1625, 'days without an entry do not count');
  assert.equal(averageMl([]), null);
});

test('a gentle note: more than 4 l a day (3 l under 18), or more than 1 l within an hour', () => {
  const spread = (n, ml) => Array.from({ length: n }, (_, i) => drink(`s${i}`, at(12, 7 + i), ml));
  assert.equal(tooMuch(spread(8, 500)), null);
  assert.equal(tooMuch(spread(9, 500)), 'day');
  assert.equal(tooMuch(spread(7, 500)), null);
  assert.equal(tooMuch(spread(7, 500), { minor: true }), 'day');
  assert.equal(tooMuch([drink('a', at(12, 9), 600), drink('b', at(12, 9, 40), 600)]), 'hour');
  assert.equal(tooMuch([drink('a', at(12, 9), 600), drink('b', at(12, 10), 600)]), null);
  assert.equal(fastestHour([]), 0);
  assert.equal(tooMuch([]), null);
});

test('settings: safe defaults, odd values dropped', () => {
  assert.deepEqual(validateWaterSettings(undefined), { ...WATER_DEFAULTS });
  const v = validateWaterSettings({ goalMl: 99999, glassMl: 10, quickMl: [200], workouts: 'yes', remind: { from: '9:00', to: '19:00', every: 120 } });
  assert.deepEqual(v, { ...WATER_DEFAULTS });
  const ok = { goalMl: 2200, glassMl: 300, quickMl: [150, 750], workouts: false, remind: { from: '08:30', to: '20:00', every: 90 } };
  assert.deepEqual(validateWaterSettings(ok), ok);
  assert.deepEqual(validateWaterSettings(validateWaterSettings(ok)), ok);
});

test('reminder times: from the start, every so often, up to the end', () => {
  assert.deepEqual(remindTimes(REMIND_START), ['09:00', '11:00', '13:00', '15:00', '17:00', '19:00']);
  assert.deepEqual(remindTimes({ from: '08:30', to: '12:00', every: 90 }), ['08:30', '10:00', '11:30']);
  assert.deepEqual(remindTimes({ from: '20:00', to: '08:00', every: 60 }), ['20:00']);
  assert.deepEqual(remindTimes(null), []);
  for (const every of REMIND_EVERY) assert.ok(remindTimes({ from: '00:00', to: '23:59', every }).every((x) => /^([01]\d|2[0-3]):[0-5]\d$/.test(x)));
});

test('a reminder as a calendar event: floating local times, daily or by weekday, an end', () => {
  const e = slotEvent({ time: '09:00' }, NOW);
  assert.deepEqual(e, { start: '20261213T090000', end: '20261213T091000', rule: 'FREQ=DAILY' });
  assert.equal(slotEvent({ time: '18:00' }, NOW).start, '20261212T180000', 'still to come today');
  const week = slotEvent({ time: '08:00', days: [1, 3] }, NOW);
  assert.equal(week.start, '20261214T080000');
  assert.match(week.rule, /BYDAY=MO,WE/);
  assert.equal(slotEvent({ time: '08:00', until: '2026-12-20' }, NOW).rule, 'FREQ=DAILY;UNTIL=20261220T235959');
  assert.equal(slotEvent({ time: '08:00', until: '2026-12-12' }, NOW), null, 'the last day is over for this time');
  assert.equal(slotEvent({ time: 'soon' }, NOW), null);
  assert.deepEqual(dayCodes([0, 6, 1]), ['MO', 'SA', 'SU']);
  // The night the clocks change: the same wall clock time (no UTC offset in the event).
  assert.equal(slotEvent({ time: '08:00' }, new Date(2026, 2, 28, 20, 0)).start, '20260329T080000');
  assert.equal(slotEvent({ time: '08:00' }, new Date(2026, 9, 24, 20, 0)).start, '20261025T080000');
});

test('the files are in the app shell', () => {
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  for (const f of ['js/core/water.js', 'js/core/water-settings.js', 'js/core/tracker-calendar.js', 'js/ui/tracker-reminders.js',
    'js/ui/water-sheets.js', 'js/ui/water-words.js', 'js/ui/views/water.js', 'js/ui/tiles/water-tile.js', 'css/water.css']) {
    assert.ok(sw.includes(`'./${f}'`), f);
  }
});

test('every drink has a name in the three languages', async () => {
  for (const lang of ['en', 'fr', 'de']) {
    const text = readFileSync(new URL(`../js/i18n/${lang}.js`, import.meta.url), 'utf8');
    for (const d of DRINKS) assert.ok(text.includes(`'water.drink.${d}': '`), `${lang} ${d}`);
  }
});

test('reached is the same everywhere, a sip before the goal: 64 of 64 fl oz is all of it', () => {
  const oz = 8 * 237;   // eight glasses of 8 fl oz for a goal of 1900 ml (64 fl oz)
  assert.equal(goalReached(oz, 1900), true);
  assert.deepEqual([goalReached(1879, 1900), goalReached(1880, 1900), goalReached(0, 10)], [false, true, false]);
  const day = [{ id: 'a', at: new Date(2026, 11, 12, 9).getTime(), ml: oz, drink: 'water' }];
  assert.equal(waterDays(day, ['2026-12-12'], () => 1900)[0].met, true);
  assert.equal(waterStreak(day, '2026-12-12', () => 1900), 1);
});

test('under 18 a goal of one\'s own stops at 3 l, where the page says that it is a lot', () => {
  const now = new Date(2026, 11, 12, 9).getTime();
  const at14 = { profile: { birthYear: 2012, weightKg: 50 }, health: { water: { goalMl: 6000, workouts: true } } };
  assert.deepEqual([goalParts(at14, { now, sec: 3600 }).total, goalParts({ ...at14, profile: { birthYear: 1990 } }, { now }).total], [3000, 6000]);
});

// The food tracker (4.0): sums, amounts, meals and their copies, the calorie goal and its limits, the search, Open Food
// Facts (made-up answers, a fake fetch) and the built-in list. Every food, brand and number here is invented.

import test from 'node:test';
import assert from 'node:assert/strict';
import { averageKcal, cleanFood, cleanMyFood, copyEntries, foodDays, foodOfEntry, foodOfMine, frequentFoods, kcalPer100,
  lastMeal, mealAsFood, mealAt, mealMoment, mealOf, nutritionOf, sumFood, unitsOfFood } from '../js/core/food.js';
import { GAP_MAX, dayGoal, kcalFloor, macroTargets, weightGap, workoutKcalOn } from '../js/core/food-goal.js';
import { fold, parseFoodList, searchFoods } from '../js/core/food-search.js';
import { barcodeOf, foodOfProduct, oldSearchUrl, parseProduct, parseSearch, productUrl, searchUrl } from '../js/core/food-off.js';
import { FOOD_DEFAULTS, validateFoodSettings } from '../js/core/food-settings.js';
import { maybeAdult } from '../js/core/health-age.js';
import { DEFAULT_SETTINGS } from '../js/core/settings.js';
import { FOOD_LIST } from '../js/core/food-list.js';
import { FACTS_KV, PER_MINUTE, createFoodFacts } from '../js/ui/food-online.js';
import { aiFoods } from '../js/ui/food-ai.js';
import { canScan } from '../js/ui/food-scan.js';

const at = (d, h, m = 0) => new Date(2031, 4, d, h, m).getTime();   // May 2031, local time
const day = (d) => `2031-05-${String(d).padStart(2, '0')}`;
const N = (kcal, protein = null, carbs = null, fat = null) => ({ kcal, protein, carbs, fat, fiber: null, sugar: null, salt: null });
let seq = 0;
const entry = (o) => cleanFood({ id: `e${(seq += 1)}`, at: at(10, 12), meal: 'lunch', name: 'Test bread', amount: 100, unit: 'g',
  n: N(250, 8, 50, 2), src: 'list', ref: 'x1', ...o });

// ---- entries, sums, amounts ----------------------------------------------------------------------------------------

test('sums: kcal and nutrients add up, a nutrient nobody knows counts as 0', () => {
  const s = sumFood([entry({}), entry({ n: N(100) }), entry({ n: N(60, 1.5, 10, 0.5) })]);
  assert.equal(s.kcal, 410);
  assert.equal(s.protein, 9.5);
  assert.equal(s.carbs, 60);
  assert.equal(s.fat, 2.5);
  assert.equal(s.fiber, 0);
  assert.equal(sumFood(null).kcal, 0);
});

test('an entry without a name or calories is dropped, odd fields get safe values', () => {
  assert.equal(entry({ name: '  ' }), null);
  assert.equal(entry({ n: { protein: 3 } }), null);
  assert.equal(entry({ n: N(-5) }), null);
  const e = entry({ meal: 'brunch', unit: 'cup', src: 'magic', amount: 'two' });
  assert.deepEqual([e.meal, e.unit, e.src, e.amount], ['snack', 'portion', 'quick', null]);
});

test('an amount of a food: grams, pieces, and nothing for a unit it does not have', () => {
  const apple = { src: 'list', ref: 'a', name: 'Apple', per: 100, unit: 'g', n: N(54, 0.3, 11.6, 0.3),
    each: { unit: 'piece', amount: 180 }, usual: { amount: 1, unit: 'piece' } };
  assert.equal(nutritionOf(apple, 200, 'g').kcal, 108);
  assert.equal(nutritionOf(apple, 1, 'piece').kcal, 97);
  assert.equal(nutritionOf(apple, 0.5, 'piece').carbs, 10.4);
  assert.equal(nutritionOf(apple, 1, 'portion'), null);
  assert.equal(nutritionOf(apple, 0, 'g'), null);
  assert.equal(nutritionOf(apple, 100, 'g').fiber, null, 'not known stays not known');
  assert.deepEqual(unitsOfFood(apple), ['g', 'piece']);
  assert.equal(kcalPer100(apple), 54);
});

test('changing the amount of an entry scales its own numbers', () => {
  const food = foodOfEntry(entry({ amount: 80, n: N(200, 6, 40, 2) }));
  assert.equal(nutritionOf(food, 120, 'g').kcal, 300);
  assert.equal(nutritionOf(food, 120, 'g').protein, 9);
});

// ---- meals ---------------------------------------------------------------------------------------------------------

test('the meal by the time of day', () => {
  const meals = [[2, 'snack'], [4, 'breakfast'], [10, 'breakfast'], [11, 'lunch'], [14, 'lunch'], [16, 'snack'], [18, 'dinner'],
    [22, 'dinner'], [23, 'snack']];
  for (const [h, meal] of meals) assert.equal(mealAt(at(10, h)), meal, `${h} h`);
  assert.equal(mealAt(at(10, 10, 30)), 'snack');
});

test('the time of a new entry: now at its meal, else the usual hour, never later than now', () => {
  const now = at(10, 12, 40);
  assert.equal(mealMoment({ day: day(10), meal: 'lunch', now }), now);
  assert.equal(mealMoment({ day: day(10), meal: 'breakfast', now }), at(10, 8));
  assert.equal(mealMoment({ day: day(10), meal: 'dinner', now }), now);
  assert.equal(mealMoment({ day: day(9), meal: 'dinner', now }), at(9, 19));
});

test('foods added one after the other to another meal keep their order', () => {
  const now = at(10, 20);
  const a = mealMoment({ day: day(10), meal: 'lunch', now });
  const b = mealMoment({ day: day(10), meal: 'lunch', now: now + 7000 });
  assert.ok(b > a);
});

test('copy a meal: yesterday’s breakfast today, same foods and times, without its ids', () => {
  const log = [entry({ at: at(9, 7, 30), meal: 'breakfast', name: 'Oats' }), entry({ at: at(9, 7, 35), meal: 'breakfast', name: 'Milk', unit: 'ml' }),
    entry({ at: at(9, 13), name: 'Soup' }), entry({ at: at(7, 8), meal: 'breakfast', name: 'Older' })];
  const last = lastMeal(log, { day: day(10), meal: 'breakfast' });
  assert.equal(last.key, day(9));
  assert.deepEqual(last.list.map((e) => e.name), ['Oats', 'Milk']);
  const copies = copyEntries(last.list, { day: day(10), now: at(10, 9) });
  assert.deepEqual(copies.map((e) => e.at), [at(10, 7, 30), at(10, 7, 35)]);
  assert.ok(copies.every((e) => !('id' in e) && e.meal === 'breakfast' && e.n.kcal === 250));
  // copied before that hour: never in the future
  assert.deepEqual(copyEntries(last.list, { day: day(10), now: at(10, 7) }).map((e) => e.at), [at(10, 7), at(10, 7)]);
});

test('the last meal is looked for in the week before, and not further', () => {
  const log = [entry({ at: at(2, 12) })];
  assert.equal(lastMeal(log, { day: day(9), meal: 'lunch' }).key, day(2));
  assert.equal(lastMeal(log, { day: day(10), meal: 'lunch' }), null);
});

test('a meal kept as one food: one portion with the sums and the names of its foods', () => {
  const list = [entry({ name: 'Rice', n: N(300, 6, 66, 1) }), entry({ name: 'Beans', n: N(150, 9, 24, 1) })];
  const my = cleanMyFood({ id: 'm1', at: at(10, 13), ...mealAsFood(list, 'Rice and beans') });
  assert.equal(my.n.kcal, 450);
  assert.equal(my.n.fiber, null);
  assert.deepEqual(my.parts, ['Rice', 'Beans']);
  assert.equal(nutritionOf(foodOfMine(my), 2, 'portion').kcal, 900);
  // a nutrient known for nearly all of the energy is a sum; with a third missing it would read as a fact
  const salted = (kcal, salt) => entry({ n: { ...N(kcal, 5, 10, 2), salt } });
  assert.equal(mealAsFood([salted(950, 1.2), salted(50, null)], 'x').n.salt, 1.2);
  assert.equal(mealAsFood([salted(600, 1.2), salted(300, null)], 'x').n.salt, null);
  assert.equal(mealAsFood([salted(0, 0.1), salted(0, null)], 'x').n.salt, null);
});

test('what is eaten often: lately and at this meal first, with the latest amount', () => {
  const log = [entry({ at: at(1, 8), meal: 'breakfast', ref: 'oats', name: 'Oats' }), entry({ at: at(2, 8), meal: 'breakfast', ref: 'oats', name: 'Oats', amount: 60 }),
    entry({ at: at(3, 12), ref: 'rice', name: 'Rice' }), entry({ at: at(4, 12), ref: 'rice', name: 'Rice' }), entry({ at: at(5, 12), ref: 'soup', name: 'Soup' })];
  const names = (meal) => frequentFoods(log, { now: at(10, 12), meal }).map((x) => x.entry.name);
  assert.deepEqual(names('breakfast'), ['Oats', 'Rice', 'Soup']);
  assert.deepEqual(names('lunch'), ['Rice', 'Soup', 'Oats']);
  assert.equal(frequentFoods(log, { now: at(10, 12) }).find((x) => x.entry.name === 'Oats').entry.amount, 60);
});

test('looking back: a day without food is empty, not 0, and today is not in the average', () => {
  const log = [entry({ at: at(8, 12), n: N(1800) }), entry({ at: at(9, 12), n: N(2000) }), entry({ at: at(9, 19), n: N(200) }), entry({ at: at(10, 8), n: N(300) })];
  const days = foodDays(log, [day(7), day(8), day(9), day(10)]);
  assert.deepEqual(days.map((d) => d.sum?.kcal ?? null), [null, 1800, 2200, 300]);
  assert.deepEqual(averageKcal(log, day(10)), { kcal: 2000, days: 2 });
  assert.equal(averageKcal([], day(10)), null);
  assert.equal(mealOf(log, day(9), 'lunch').length, 2);
});

// ---- the calorie goal ----------------------------------------------------------------------------------------------

const NOW = at(10, 12);
const rider = (profile = {}, food = {}, weight = null) => ({
  profile: { weightKg: 80, heightCm: 180, birthYear: 1991, birthDate: '1991-01-15', sex: 'male', lifestyle: 'sitting', ...profile },
  health: { food: { ...FOOD_DEFAULTS, ...food } }, goals: { weight },
});
const weighed = (kg) => ({ entries: [{ id: 'w1', at: at(9, 7), kg }] });
const lose = (kg, rateKg) => ({ kg, by: 'rate', rateKg, fromKg: kg + 10 });

test('the goal: what the body needs at rest and in everyday life, rounded to 10', () => {
  const g = dayGoal({ settings: rider(), now: NOW });
  // Mifflin–St Jeor: 10 × 80 + 6.25 × 180 − 5 × 40 + 5
  assert.equal(g.rest, 1730);
  assert.equal(g.kind, 'worked');
  assert.equal(g.kcal, Math.round(g.everyday / 10) * 10);
  assert.ok(g.everyday > g.rest);
});

test('the day’s workouts are added, other days’ and demo rides are not, and the switch leaves them out', () => {
  const records = [{ startedAt: at(10, 7), summary: { kcal: 305 } }, { startedAt: at(9, 7), summary: { kcal: 500 } }, { startedAt: at(10, 9), summary: {} }];
  assert.equal(workoutKcalOn(records, day(10)), 305);
  const g = dayGoal({ settings: rider(), records, now: NOW });
  assert.equal(g.workouts, 305);
  assert.equal(g.kcal, Math.round((g.base + 305) / 10) * 10);
  assert.equal(dayGoal({ settings: rider({}, { addWorkouts: false }), records, now: NOW }).kcal, g.base);
  assert.equal(dayGoal({ settings: rider(), records, now: NOW, day: day(9) }).workouts, 500);
});

test('the weight goal takes calories off, held to the safe pace and to 750 kcal a day', () => {
  const plain = dayGoal({ settings: rider(), weights: weighed(80), now: NOW });
  const g = dayGoal({ settings: rider({}, {}, lose(72, 0.5)), weights: weighed(80), now: NOW });
  assert.deepEqual([g.gap.kcal, g.gap.why, g.losing], [-550, null, true]);
  assert.equal(g.kcal, plain.kcal - 550);
  assert.equal(dayGoal({ settings: rider({}, { weightGoal: false }, lose(72, 0.5)), weights: weighed(80), now: NOW }).kcal, plain.kcal);
  const fast = weightGap(rider({}, {}, lose(72, 2)), weighed(80), NOW);
  assert.deepEqual([fast.kcal, fast.why], [-GAP_MAX.lose, 'held']);
  const light = weightGap(rider({ heightCm: 160 }, {}, lose(52, 2)), weighed(55), NOW);
  assert.deepEqual([light.kcal, light.why], [-610, 'held'], '1 % of 55 kg a week');
  const gain = weightGap(rider({}, {}, { kg: 90, by: 'rate', rateKg: 2, fromKg: 80 }), weighed(80), NOW);
  assert.equal(gain.kcal, GAP_MAX.gain);
});

test('no deficit for a goal under a healthy weight, or when its date has passed', () => {
  assert.deepEqual(weightGap(rider({}, {}, lose(55, 0.5)), weighed(62), NOW), { kcal: 0, dir: 'lose', why: 'under' });
  assert.equal(weightGap(rider({}, {}, { kg: 72, by: 'date', date: day(1), fromKg: 80 }), weighed(80), NOW).why, 'late');
  assert.equal(weightGap(rider(), weighed(80), NOW).kcal, 0);
});

test('a weight goal that was passed is reached: it never turns round into eating more, or less', () => {
  assert.deepEqual(weightGap(rider({}, {}, lose(72, 0.5)), weighed(70), NOW), { kcal: 0, dir: 'reached', why: null });
  assert.deepEqual(weightGap(rider({}, {}, { kg: 72, by: 'rate', rateKg: 0.5, fromKg: 66 }), weighed(74), NOW), { kcal: 0, dir: 'reached', why: null });
  const g = dayGoal({ settings: rider({}, {}, lose(72, 0.5)), weights: weighed(70), now: NOW });
  assert.deepEqual([g.losing, g.kcal], [false, dayGoal({ settings: rider(), weights: weighed(70), now: NOW }).kcal]);
});

test('the floor: 1200 for women, 1500 for men and unknown, also for a number of one’s own', () => {
  assert.equal(kcalFloor({ sex: 'female' }), 1200);
  assert.equal(kcalFloor({ sex: 'male' }), 1500);
  assert.equal(kcalFloor({}), 1500);
  const small = dayGoal({ settings: rider({ weightKg: 50, heightCm: 150, birthYear: 1961, birthDate: '1961-01-01', sex: 'female' }, {}, lose(45, 0.5)),
    weights: weighed(50), now: NOW });
  assert.deepEqual([small.base, small.floored], [1200, true]);
  const own = dayGoal({ settings: rider({}, { goalKcal: 1100 }), now: NOW });
  assert.deepEqual([own.kind, own.kcal, own.floored], ['own', 1500, true]);
});

test('workouts come on top of the floor, so a hard day is never eaten at the minimum', () => {
  const g = dayGoal({ settings: rider({ weightKg: 50, heightCm: 150, birthYear: 1961, birthDate: '1961-01-01', sex: 'female' }, {}, lose(45, 0.5)),
    weights: weighed(50), records: [{ startedAt: at(10, 7), summary: { kcal: 400 } }], now: NOW });
  assert.equal(g.kcal, 1600);
});

test('a number of one’s own gets no workouts', () => {
  const g = dayGoal({ settings: rider({}, { goalKcal: 2200 }), records: [{ startedAt: at(10, 7), summary: { kcal: 400 } }], now: NOW });
  assert.deepEqual([g.kcal, g.workouts, g.floored], [2200, 0, false]);
});

test('under 18 there is no calorie goal at all, not even a number of one’s own: the formula is an adult’s', () => {
  const teen = { birthYear: 2016, birthDate: '2016-01-01', weightKg: 60, heightCm: 170 };
  for (const food of [{}, { goalKcal: 1500 }, { goalKcal: 2600 }]) {
    const settings = rider(teen, food, lose(55, 0.5));
    const g = dayGoal({ settings, weights: weighed(60), records: [{ startedAt: at(10, 7), summary: { kcal: 300 } }], now: NOW });
    assert.deepEqual([g.minor, g.kind, g.kcal, g.base, g.rest, g.everyday, g.gap.kcal, g.losing], [true, 'none', null, null, null, null, 0, false]);
    assert.equal(macroTargets({ goal: g, settings }), null);
  }
  const grown = dayGoal({ settings: rider({ ...teen, birthYear: 2012, birthDate: '2012-01-01' }), weights: weighed(60), now: NOW });
  assert.deepEqual([grown.minor, grown.kind], [false, 'worked']);
  const perhaps = rider({ ...teen, birthYear: 2013, birthDate: null });
  assert.deepEqual([dayGoal({ settings: perhaps, now: NOW }).minor, maybeAdult(perhaps, NOW)], [true, true], '18 this year: only the day says whether already');
});

test('no goal without an age, but a number of one’s own still works', () => {
  const none = dayGoal({ settings: rider({ birthYear: null, birthDate: null }), now: NOW });
  assert.deepEqual([none.kind, none.kcal], ['none', null]);
  assert.equal(macroTargets({ goal: none, settings: rider() }), null);
  assert.equal(dayGoal({ settings: rider({ birthYear: null, birthDate: null }, { goalKcal: 2000 }), now: NOW }).kcal, 2000);
});

test('what is missing for a goal is named: the date of birth, the height nobody gave (never the 175 the app starts with)', () => {
  const missing = (profile) => dayGoal({ settings: rider(profile), now: NOW });
  assert.deepEqual(missing({ birthYear: null, birthDate: null }).missing, ['born']);
  const start = missing({ heightCm: DEFAULT_SETTINGS.profile.heightCm });
  assert.deepEqual([start.kind, start.kcal, start.missing], ['none', null, ['height']]);
  assert.deepEqual(missing({ birthYear: null, birthDate: null, heightCm: 175 }).missing, ['born', 'height']);
  assert.deepEqual([missing({ heightCm: 175, heightSet: true }).kind, missing({}).missing], ['worked', []]);
  const own = { settings: rider({ heightCm: 175 }, { goalKcal: 2000 }), now: NOW };
  assert.equal(macroTargets({ goal: dayGoal(own), settings: own.settings }).protein, 112, 'an own number works without a height');
});

test('protein by weight, fat as a share, carbs the rest; together they make the goal', () => {
  const settings = rider();
  const goal = dayGoal({ settings, now: NOW });
  const m = macroTargets({ goal, settings });
  assert.equal(m.protein, 112);   // 1.4 × 80
  assert.ok(Math.abs(m.protein * 4 + m.carbs * 4 + m.fat * 9 - goal.kcal) < 12);
  const losing = rider({}, {}, lose(72, 0.5));
  assert.equal(macroTargets({ goal: dayGoal({ settings: losing, weights: weighed(80), now: NOW }), settings: losing }).protein, 128);
  const own = rider({}, { proteinPerKg: 2, fatPct: 40 });
  assert.equal(macroTargets({ goal: dayGoal({ settings: own, now: NOW }), settings: own }).protein, 160);
});

test('protein for a high body weight is held: BMI 30, and at most 35 % of the energy', () => {
  const heavy = rider({ weightKg: 150 });
  assert.equal(macroTargets({ goal: dayGoal({ settings: heavy, now: NOW }), settings: heavy }).protein, Math.round(1.4 * 30 * 1.8 * 1.8));
  const low = rider({ weightKg: 95 }, { goalKcal: 1500, proteinPerKg: 2 });
  assert.equal(macroTargets({ goal: dayGoal({ settings: low, now: NOW }), settings: low }).protein, Math.round((0.35 * 1500) / 4));
});

test('settings: nonsense falls back to the defaults', () => {
  assert.deepEqual(validateFoodSettings(null), { ...FOOD_DEFAULTS });
  assert.deepEqual(validateFoodSettings({ goalKcal: 200, addWorkouts: false, proteinPerKg: 9, fatPct: 'x' }), { ...FOOD_DEFAULTS, addWorkouts: false });
  assert.equal(validateFoodSettings({ goalKcal: 2100.4 }).goalKcal, 2100);
});

// ---- the built-in list and the search ------------------------------------------------------------------------------

const LISTS = Object.fromEntries(['en', 'fr', 'de'].map((l) => [l, parseFoodList(FOOD_LIST, l)]));
const first = (q, lang, n = 1) => searchFoods(q, LISTS[lang], { lang }).slice(0, n).map((f) => f.name);

test('the list: 200 foods or more, unique ids, names in three languages, numbers that fit together', () => {
  const rows = FOOD_LIST.split('\n').filter(Boolean).length;
  assert.ok(rows >= 200);
  for (const list of Object.values(LISTS)) {
    assert.equal(list.length, rows);
    assert.equal(new Set(list.map((f) => f.ref)).size, rows);
    for (const f of list) {
      assert.ok(f.name && f.n.kcal >= 0 && f.n.kcal <= 900, `${f.ref} ${f.name}`);
      assert.ok(f.usual.amount > 0 && nutritionOf(f, f.usual.amount, f.usual.unit), `${f.ref} usual amount`);
      const g = (f.n.protein ?? 0) + (f.n.carbs ?? 0) + (f.n.fat ?? 0);
      assert.ok(g <= 104, `${f.ref} ${f.name}: ${g} g in 100`);
    }
  }
});

test('search: the food itself comes before foods that only contain the word', () => {
  assert.match(first('apple', 'en')[0], /^Apple/);
  assert.match(first('pomme', 'fr')[0], /^Pomme/);
  assert.match(first('apfel', 'de')[0], /^Apfel/);
  assert.match(first('rice', 'en')[0], /rice/i);
  assert.match(first('oeuf', 'fr')[0], /œuf|oeuf/i);
  assert.match(first('brot', 'de')[0], /Brot/);
});

test('search: accents, capitals and plurals do not matter, other languages help, every word must fit', () => {
  assert.equal(fold('Crème BRÛLÉE'), 'creme brulee');
  assert.match(first('PATES', 'fr')[0], /^Pâtes/);
  assert.match(first('apples', 'en')[0], /^Apple/);
  assert.match(first('banane', 'en')[0], /^Banana/);
  assert.deepEqual(first('apple zzzz', 'en'), []);
  assert.deepEqual(first('', 'en'), []);
});

test('search: foods of one’s own are lifted by their boost, equals keep their order', () => {
  const foods = [{ name: 'Soup A', words: '' }, { name: 'Soup B', words: '' }, { name: 'Soup C', words: '', boost: 40 }];
  assert.deepEqual(searchFoods('soup', foods).map((f) => f.name), ['Soup C', 'Soup A', 'Soup B']);
});

// ---- Open Food Facts (made-up answers) -----------------------------------------------------------------------------

const CODE = '4000000000013';
const product = (o = {}) => ({ product_name: 'Crunchy Testflakes', brands: 'Musterkorn,Other', quantity: '375 g', serving_quantity: '30',
  nutriments: { 'energy-kcal_100g': 372, proteins_100g: 8.1, carbohydrates_100g: '79,5', fat_100g: 1.9, fiber_100g: 5, sugars_100g: 7.2, salt_100g: 0.9 }, ...o });

test('barcodes: spaces are fine, a wrong check digit or length is not', () => {
  assert.equal(barcodeOf('4000 0000 0001 3'), CODE);
  assert.equal(barcodeOf('4000000000014'), null);
  assert.equal(barcodeOf('12345'), null);
  assert.equal(barcodeOf('abc'), null);
  assert.equal(barcodeOf(null), null);
});

test('a 12-digit barcode is the 13-digit one with a zero in front, so a product is found again with no network', async () => {
  const twelve = '012345678905';
  assert.equal(barcodeOf(twelve), `0${twelve}`);
  assert.equal(barcodeOf(`0${twelve}`), `0${twelve}`);
  assert.equal(barcodeOf('000000000000'), null);
  assert.equal(foodOfProduct({ ...product(), code: twelve }).code, `0${twelve}`);
  const net = { on: true };
  const x = facts(() => ({ json: { code: `0${twelve}`, status: 1, product: product() } }), { online: () => net.on });
  const door = x.make();
  await door.product(barcodeOf(twelve));
  net.on = false;
  assert.equal((await door.product(barcodeOf(twelve))).name, 'Crunchy Testflakes');
  assert.equal(x.calls.length, 1);
});

test('the addresses carry the barcode or the typed words, nothing about the rider or the app', () => {
  assert.ok(productUrl(CODE).startsWith(`https://world.openfoodfacts.org/api/v2/product/${CODE}.json?fields=code,`));
  assert.match(searchUrl('Müsli & nuts', 'de'), /\?q=M%C3%BCsli%20%26%20nuts&langs=de,en&page_size=20&/);
  for (const url of [productUrl(CODE), searchUrl('x', 'en'), oldSearchUrl('x')]) assert.doesNotMatch(url, /momentum|user|app_name|uuid/i);
});

test('a product: numbers, the first brand, its portion, its own language', () => {
  const f = parseProduct({ code: CODE, status: 1, product: product({ product_name_fr: 'Flocons d’essai' }) }, 'fr');
  assert.equal(f.name, 'Flocons d’essai');
  assert.equal(f.brand, 'Musterkorn');
  assert.equal(f.ref, CODE);
  assert.deepEqual([f.n.kcal, f.n.carbs, f.unit], [372, 79.5, 'g']);
  assert.deepEqual(f.each, { unit: 'portion', amount: 30 });
  assert.equal(nutritionOf(f, 1, 'portion').kcal, 112);
});

test('a product with kJ only, a drink, one without energy, a mistake, an unknown one', () => {
  assert.equal(foodOfProduct(product({ nutriments: { energy_100g: 418.4 } })).n.kcal, 100);
  const drink = foodOfProduct(product({ quantity: '1 l', serving_quantity: null }));
  assert.deepEqual([drink.unit, drink.each, drink.usual], ['ml', null, { amount: 100, unit: 'ml' }]);
  assert.equal(foodOfProduct(product({ nutriments: {} })), null);
  assert.equal(foodOfProduct(product({ nutriments: { 'energy-kcal_100g': 3720 } })), null);
  assert.equal(foodOfProduct(product({ product_name: ' ' })), null);
  assert.equal(parseProduct({ code: CODE, status: 0 }), null);
  assert.equal(parseProduct('<html>'), null);
});

test('a search answer, new or old: usable foods, each barcode once', () => {
  const hits = [{ code: CODE, ...product({ brands: ['xx:Musterkorn'] }) }, { code: CODE, ...product() }, { code: '4000000000020', product_name: 'No energy' }];
  assert.deepEqual(parseSearch({ hits }).map((f) => [f.ref, f.brand]), [[CODE, 'Musterkorn']]);
  assert.equal(parseSearch({ products: hits }).length, 1);
  assert.deepEqual(parseSearch(null), []);
});

test('a search shows one product once, and an energy that cannot be right comes last', () => {
  const jar = (code, kcal, more = {}) => ({ code, product_name: 'Nut spread', nutriments: { 'energy-kcal_100g': kcal, proteins_100g: 6, carbohydrates_100g: 57, fat_100g: 31, ...more } });
  const found = parseSearch({ hits: [
    jar('10000001', 37),                                                                            // a slip: 531 from its parts
    jar('10000002', 540),
    jar('10000003', 541),                                                                           // the same spread, another jar
    { ...jar('10000004', 541), brands: 'Musterkorn' },
    { ...jar('10000005', 0, { proteins_100g: 0, carbohydrates_100g: 0, fat_100g: 0 }) },              // not filled in
    { ...jar('10000006', 400), product_name: 'Oat spread', serving_quantity: 100 },
  ] });
  assert.deepEqual(found.map((f) => [f.name, f.brand, f.n.kcal]), [['Nut spread', '', 540], ['Nut spread', 'Musterkorn', 541], ['Oat spread', '', 400],
    ['Nut spread', '', 0], ['Nut spread', '', 37]]);
  assert.deepEqual(found[2].usual, { amount: 100, unit: 'g' }, 'a portion of 100 g is 100 g');
  // water has no energy and no doubt about it
  assert.equal(parseSearch({ hits: [{ code: '20000001', product_name: 'Still water', quantity: '1 l', nutriments: { 'energy-kcal_100g': 0 } }] }).length, 1);
});

function facts(answer, { online = true } = {}) {
  const box = new Map();
  const calls = [];
  const clock = { now: 1e6 };
  const kv = { get: async (k, d) => box.get(k) ?? d, set: async (k, v) => void box.set(k, structuredClone(v)) };
  const fetchFn = async (url, opts) => {
    calls.push({ url, opts });
    const a = await answer(url, calls.length);
    return { ok: (a.status ?? 200) < 400, status: a.status ?? 200, json: async () => a.json };
  };
  const make = () => createFoodFacts({ kv, fetchFn, now: () => clock.now, online: typeof online === 'function' ? online : () => online });
  return { make, calls, clock, box };
}

test('Open Food Facts: a product is asked for once, without cookies or the page’s address, then kept on the phone', async () => {
  const x = facts(() => ({ json: { code: CODE, status: 1, product: product() } }));
  const door = x.make();
  assert.equal((await door.product(CODE)).name, 'Crunchy Testflakes');
  await door.product(CODE);
  assert.equal(x.calls.length, 1);
  assert.equal(x.calls[0].opts.credentials, 'omit');
  assert.equal(x.calls[0].opts.referrerPolicy, 'no-referrer');
  assert.ok(x.box.has(FACTS_KV));
  const again = x.make();          // the next start of the app
  assert.equal((await again.product(CODE)).n.kcal, 372);
  assert.equal(x.calls.length, 1);
  assert.equal(again.all().length, 1);
});

test('Open Food Facts: offline says so without asking, an unknown barcode is null, a kept search needs no network', async () => {
  const off = facts(() => ({ json: {} }), { online: false });
  await assert.rejects(off.make().product(CODE), { code: 'offline' });
  assert.equal(off.calls.length, 0);
  assert.equal(await facts(() => ({ status: 404, json: {} })).make().product(CODE), null);
  const x = facts(() => ({ json: { hits: [{ code: CODE, ...product() }] } }));
  const door = x.make();
  await door.search('test flakes');
  assert.equal((await door.search('Test  Flakes')).length, 1);
  assert.equal(x.calls.length, 1);
});

test('Open Food Facts: the older search steps in, a stopped one stays stopped, the minute’s ration holds', async () => {
  const x = facts((url) => (url.includes('search.pl') ? { json: { products: [{ code: CODE, ...product() }] } } : { status: 502, json: null }));
  assert.equal((await x.make().search('flakes')).length, 1);
  assert.equal(x.calls.length, 2);
  const stop = new AbortController();
  stop.abort();
  await assert.rejects(x.make().search('flakes two', { signal: stop.signal }), { code: 'aborted' });
  const y = facts(() => ({ json: { hits: [] } }));
  const door = y.make();
  for (let i = 0; i < PER_MINUTE.search; i += 1) await door.search(`word ${i}`);
  await assert.rejects(door.search('one more'), { code: 'busy' });
  y.clock.now += 61_000;
  assert.deepEqual(await door.search('one more'), []);
});

// ---- an AI's guess -------------------------------------------------------------------------------------------------

test('an AI’s answer: usable foods only, an amount it does not know is one portion', () => {
  const foods = aiFoods([{ name: ' Soup ', amount: 250, unit: 'ml', n: N(120, 4) }, { name: 'Bread', amount: null, unit: 'g', n: N(90) },
    { name: '', amount: 10, unit: 'g', n: N(5) }, { name: 'No numbers', n: {} }, null]);
  assert.deepEqual(foods.map((f) => [f.name, f.per, f.unit, f.src]), [['Soup', 250, 'ml', 'ai'], ['Bread', 1, 'portion', 'ai']]);
  assert.equal(nutritionOf(foods[0], 125, 'ml').kcal, 60);
  assert.deepEqual(aiFoods('sorry'), []);
});

// ---- the barcode camera ----------------------------------------------------------------------------------------------

test('the barcode camera: only with a reader and a camera, and never in the Android app, which gives a page none', () => {
  const was = { reader: Object.getOwnPropertyDescriptor(globalThis, 'BarcodeDetector'), nav: Object.getOwnPropertyDescriptor(globalThis, 'navigator') };
  const put = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  const back = (name, d) => (d ? Object.defineProperty(globalThis, name, d) : delete globalThis[name]);
  try {
    put('navigator', { mediaDevices: { getUserMedia() {} } });
    assert.equal(canScan({ native: null }), false, 'a camera, but nothing that reads a barcode: a computer');
    put('BarcodeDetector', class {});
    assert.equal(canScan({ native: null }), true, 'Chrome on Android');
    assert.equal(canScan({ native: {} }), false, 'the Android app: the number is typed, its field is ready at once');
    put('navigator', {});
    assert.equal(canScan({ native: null }), false, 'no camera');
  } finally {
    back('BarcodeDetector', was.reader);
    back('navigator', was.nav);
  }
});

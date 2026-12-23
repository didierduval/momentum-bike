// 4.21.0 "Food and weight in one line" (ARCHITECTURE §10 D86, docs/health/food.md decisions 26 and 26a), the line: the
// last row of the Food page's card "Last 7 days". Its rule (js/core/food-back.js: the average of the 28 days before
// today, the weight's pace beside it only when five conditions hold), its words in three languages, lb, and the row
// itself: its find key, where a tap leads, its name for a screen reader. Every value here is made up.
// Run: node --test tests/f-back-4-21-0.test.mjs
process.env.TZ = 'Europe/Paris';
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { dayKey } from '../js/core/day.js';
import { averageKcal } from '../js/core/food.js';
import { BACK, lookBack } from '../js/core/food-back.js';
import { DEFAULT_SETTINGS } from '../js/core/settings.js';
import { validateWeights, weightPace } from '../js/core/weight.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';
import { backRow, backWords } from '../js/ui/views/food.js';
import { fakeDocument } from './fakes/fake-dom.mjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
/** "Now" is Thursday 17 December 2026, 18:42. */
const NOW = new Date(2026, 11, 17, 18, 42).getTime();

/** Food on the local day `ago` days before today (0: today), at noon. */
const food = (ago, kcal, id = `f${ago}`) => ({ id, at: new Date(2026, 11, 17 - ago, 12, 0).getTime(), meal: 'lunch', name: 'Made-up lunch',
  amount: 1, unit: 'portion', src: 'quick', ref: null, n: { kcal } });
/** The weight log with weigh-ins [ms before now, kg]. */
const log = (...list) => validateWeights({ entries: list.map(([ago, kg], i) => ({ id: `w${i}`, at: NOW - ago, kg, waistCm: null })) });
/** An adult with the calorie goal worked out; `more` changes the profile, `eat` the food settings. */
const person = (more = {}, eat = {}) => {
  const s = structuredClone(DEFAULT_SETTINGS);
  s.profile = { ...s.profile, birthDate: '1990-05-20', sex: 'male', heightCm: 178, heightSet: true, ...more };
  s.health.food = { ...s.health.food, ...eat };
  return s;
};

/** Two days of food: (1600 + 1680) / 2 = 1640 kcal. */
const TWO_DAYS = [food(2, 1680), food(1, 1600)];
/** Two weigh-ins 14 days apart, the later one a day old: 76.0 → 75.2 kg, −0.8 kg in 14 days = −0.4 kg a week. */
const LOSING = log([15 * DAY, 76], [DAY, 75.2]);
const look = (over = {}) => lookBack({ entries: TWO_DAYS, weights: LOSING, settings: person(), now: NOW, ...over });

// ---- the rule (1.2) --------------------------------------------------------------------------------------------------

test('the numbers of the rule: 28 days, a pace over 14 days, a weigh-in at most 7 days old', () => {
  assert.deepEqual(BACK, { days: 28, paceSpanDays: 14, paceFreshDays: 7 });
  assert.ok(Object.isFrozen(BACK));
});

test('an average and a weight part: the average of the days with food, the very pace of the weight page', () => {
  const got = look();
  assert.deepEqual(got.average, { kcal: 1640, days: 2 });
  assert.deepEqual(got.pace, weightPace(LOSING));
  assert.equal(got.pace.days, 14);
  assert.ok(Math.abs(got.pace.perWeek + 0.4) < 1e-9, '−0.8 kg in 14 days is −0.4 kg a week');
});

test('the average: the 28 days before today; today is not in it, a day 29 days ago is not in it', () => {
  // in the window: 1 day ago 1600 and 28 days ago 1800 → (1600 + 1800) / 2 = 1700; today's 5000 and the 9000 of 29 days ago stay out
  const entries = [food(29, 9000), food(28, 1800), food(1, 1600), food(0, 5000)];
  assert.deepEqual(look({ entries }).average, { kcal: 1700, days: 2 });
  assert.deepEqual(look({ entries }).average, averageKcal(entries, dayKey(NOW), 28));
  assert.deepEqual(averageKcal(entries, dayKey(NOW)), { kcal: 4133, days: 3 }, 'averageKcal() itself still reads 30 days by default');
  // a day counts whatever was logged on it, two entries of a day are one day: (300 + 500 + 1600) / 2 = 1200
  assert.deepEqual(look({ entries: [food(3, 300, 'a'), food(3, 500, 'b'), food(1, 1600)] }).average, { kcal: 1200, days: 2 });
  // every one of the 28 days: 28 days of 2000
  assert.deepEqual(look({ entries: Array.from({ length: 30 }, (_, i) => food(i, 2000)) }).average, { kcal: 2000, days: 28 });
});

test('condition 1, an average: nothing logged in the 4 weeks gives no average and no weight part, whatever the weigh-ins', () => {
  for (const entries of [[], [food(0, 1500)], [food(29, 1500)], [food(40, 1500), food(0, 900)]]) {
    assert.deepEqual(look({ entries }), { average: null, pace: null });
  }
  assert.notEqual(look({ entries: [food(28, 1500)] }).pace, null, 'one day, the oldest of the window, is enough');
});

test('condition 2, an adult: under 18 the card never puts weight beside food; the average stays', () => {
  assert.deepEqual(look({ settings: person({ birthDate: '2010-03-04' }) }), { average: { kcal: 1640, days: 2 }, pace: null });
  assert.equal(look({ settings: person({ birthDate: '2008-12-18' }) }).pace, null, '18 tomorrow');
  assert.notEqual(look({ settings: person({ birthDate: '2008-12-17' }) }).pace, null, '18 today');
  assert.equal(look({ settings: person({ birthDate: null, birthYear: 2008 }) }).pace, null, '18 from the year alone counts as under 18');
  assert.notEqual(look({ settings: person({ birthDate: null, birthYear: null }) }).pace, null, 'no date of birth: an adult, as everywhere');
});

test('condition 3, the calorie goal is not switched off: without a goal the average alone', () => {
  assert.deepEqual(look({ settings: person({}, { goalOff: true }) }), { average: { kcal: 1640, days: 2 }, pace: null });
  assert.notEqual(look({ settings: person({}, { goalOff: false, goalKcal: 1900 }) }).pace, null, 'a number of their own is a goal');
  assert.notEqual(look({ settings: person({}, { goalOff: 'yes' }) }).pace, null, 'only true switches it off');
  assert.notEqual(look({ settings: null }).pace, null, 'no settings read as the defaults');
});

test('condition 4, the span: 13 days between the first and the last weigh-in no, 14 yes (the rounded days)', () => {
  assert.equal(look({ weights: log([14 * DAY, 76], [DAY, 75.2]) }).pace, null, '13 days');
  assert.equal(look({ weights: log([15 * DAY, 76], [DAY, 75.2]) }).pace.days, 14);
  assert.equal(look({ weights: log([14 * DAY + 11 * HOUR, 76], [DAY, 75.2]) }).pace, null, '13 days 11 hours round to 13');
  assert.equal(look({ weights: log([14 * DAY + 12 * HOUR, 76], [DAY, 75.2]) }).pace.days, 14, '13 days 12 hours round to 14');
  // a weigh-in every day: 14 of them are 13 days from the first to the last, 15 are 14
  const daily = (n) => log(...Array.from({ length: n }, (_, i) => [(n - 1 - i) * DAY + HOUR, 76 - i * 0.05]));
  assert.equal(weightPace(daily(14)).days, 13);
  assert.equal(look({ weights: daily(14) }).pace, null);
  assert.equal(look({ weights: daily(15) }).pace.days, 14);
  // the weight page shows a pace from 7 days on; the card waits
  assert.notEqual(weightPace(log([8 * DAY, 76], [DAY, 75.2])), null);
  assert.equal(look({ weights: log([8 * DAY, 76], [DAY, 75.2]) }).pace, null);
});

test('condition 5, fresh: the latest weigh-in 7 days old yes, a minute more no', () => {
  assert.notEqual(look({ weights: log([21 * DAY, 76], [7 * DAY, 75.2]) }).pace, null, '7 days to the minute');
  assert.equal(look({ weights: log([21 * DAY + MIN, 76], [7 * DAY + MIN, 75.2]) }).pace, null, '7 days and a minute');
  assert.notEqual(look({ weights: log([20 * DAY, 76], [6 * DAY, 75.2]) }).pace, null, '6 days');
  assert.equal(look({ weights: log([22 * DAY, 76], [8 * DAY, 75.2]) }).pace, null, '8 days');
  assert.notEqual(look({ weights: log([14 * DAY, 76], [0, 75.2]) }).pace, null, 'weighed this minute');
});

test('no weight part without a pace: no weigh-in, one, two on a day, no log at all', () => {
  for (const weights of [log(), log([DAY, 75]), log([DAY + HOUR, 75], [DAY, 75.4]), undefined, null, { entries: 'x' }]) {
    assert.deepEqual(look({ weights }), { average: { kcal: 1640, days: 2 }, pace: null });
  }
});

test('pure: nothing given is changed, the same input gives the same answer', () => {
  const freeze = (o) => { if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); Object.values(o).forEach(freeze); } return o; };
  const input = freeze({ entries: structuredClone(TWO_DAYS), weights: structuredClone(LOSING), settings: person(), now: NOW });
  const before = JSON.stringify(input);
  assert.deepEqual(lookBack(input), lookBack(input));
  assert.equal(JSON.stringify(input), before);
  const src = read('js/core/food-back.js');
  assert.doesNotMatch(src, /Date\.now|new Date\(|document\.|window\.|localStorage/, 'no clock and no page of its own');
});

// ---- the words (1.1) -------------------------------------------------------------------------------------------------

test('the three cases of the table in English, the one day, a gain, a pace that rounds to zero, and lb', () => {
  assert.deepEqual(backWords(look(), 'metric'), {
    main: '1640 kcal a day on average, weight −0.4 kg a week',
    small: 'Over 2 days logged in the last 4 weeks.',
    label: '1640 kcal a day on average, weight −0.4 kg a week. Over 2 days logged in the last 4 weeks. See your weight trend' });
  assert.deepEqual(backWords(look({ weights: log() }), 'metric'), {
    main: '1640 kcal a day on average',
    small: 'Over 2 days logged in the last 4 weeks.',
    label: '1640 kcal a day on average. Over 2 days logged in the last 4 weeks. See your weight trend' });
  assert.deepEqual(backWords(look({ entries: [] }), 'metric'), { main: 'See your weight trend', small: null, label: null });
  // one day
  const one = backWords(look({ entries: [food(5, 640)] }), 'metric');
  assert.equal(one.main, '640 kcal a day on average, weight −0.4 kg a week');
  assert.equal(one.small, 'On the 1 day logged in the last 4 weeks.');
  // 75.2 → 76.0 kg in 14 days: +0.4 kg a week; no word for it, only the sign
  assert.equal(backWords(look({ weights: log([15 * DAY, 75.2], [DAY, 76]) }), 'metric').main, '1640 kcal a day on average, weight +0.4 kg a week');
  // 76.00 → 76.05 kg in 14 days: +0.025 kg a week reads "0.0 kg a week" as the weight page has it, no sign, no extra word
  assert.equal(backWords(look({ weights: log([15 * DAY, 76], [DAY, 76.05]) }), 'metric').main, '1640 kcal a day on average, weight 0.0 kg a week');
  // lb: −0.4 kg × 2.2046 = −0.88 lb → "−0.9 lb"; kcal has no other unit
  const lb = backWords(look(), 'imperial');
  assert.equal(lb.main, '1640 kcal a day on average, weight −0.9 lb a week');
  assert.equal(lb.small, 'Over 2 days logged in the last 4 weeks.');
  // the number as the app prints it: no thousands mark
  assert.equal(backWords(look({ entries: [food(1, 2000), food(2, 2468)] }), 'metric').main, '2234 kcal a day on average, weight −0.4 kg a week');
});

/** Runs in a process of its own, in the language asked for (it is fixed when the app loads). */
const IN_LANGUAGE = `
const [lang, root, now] = process.argv.slice(-3);
globalThis.document = {};
globalThis.location = { protocol: 'http:', hostname: 'localhost', search: '', hash: '' };
globalThis.localStorage = { getItem: (k) => (k === 'momentum.lang' ? lang : null), setItem() {} };
const load = (path) => import(new URL(path, root).href);
const { LANG } = await load('js/core/format.js');
const { backWords } = await load('js/ui/views/food.js');
const pace = (perWeek) => ({ perDay: perWeek / 7, perWeek, kg: 75, at: Number(now), n: 9, days: 20 });
const say = (average, p, units = 'metric') => backWords({ average, pace: p }, units);
console.log(JSON.stringify({ lang: LANG, both: say({ kcal: 1640, days: 23 }, pace(-0.4)), avg: say({ kcal: 1640, days: 23 }, null),
  one: say({ kcal: 640, days: 1 }, null).small, lb: say({ kcal: 1640, days: 23 }, pace(0.31), 'imperial').main,
  flat: say({ kcal: 1640, days: 23 }, pace(-0.04)).main, none: say(null, null) }));
`;

const SPOKEN = {
  fr: {
    both: { main: '1640 kcal par jour en moyenne, poids −0,4 kg par semaine', small: 'Sur 23 jours notés ces 4 dernières semaines.',
      label: '1640 kcal par jour en moyenne, poids −0,4 kg par semaine. Sur 23 jours notés ces 4 dernières semaines. Voir la tendance de ton poids' },
    avg: { main: '1640 kcal par jour en moyenne', small: 'Sur 23 jours notés ces 4 dernières semaines.',
      label: '1640 kcal par jour en moyenne. Sur 23 jours notés ces 4 dernières semaines. Voir la tendance de ton poids' },
    one: 'Sur le seul jour noté ces 4 dernières semaines.',
    lb: '1640 kcal par jour en moyenne, poids +0,7 lb par semaine',
    flat: '1640 kcal par jour en moyenne, poids 0,0 kg par semaine',
    none: { main: 'Voir la tendance de ton poids', small: null, label: null },
  },
  de: {
    both: { main: 'Im Schnitt 1640 kcal am Tag, Gewicht −0,4 kg pro Woche', small: 'An 23 eingetragenen Tagen der letzten 4 Wochen.',
      label: 'Im Schnitt 1640 kcal am Tag, Gewicht −0,4 kg pro Woche. An 23 eingetragenen Tagen der letzten 4 Wochen. Deinen Gewichtsverlauf ansehen' },
    avg: { main: 'Im Schnitt 1640 kcal am Tag', small: 'An 23 eingetragenen Tagen der letzten 4 Wochen.',
      label: 'Im Schnitt 1640 kcal am Tag. An 23 eingetragenen Tagen der letzten 4 Wochen. Deinen Gewichtsverlauf ansehen' },
    one: 'An dem einen eingetragenen Tag der letzten 4 Wochen.',
    lb: 'Im Schnitt 1640 kcal am Tag, Gewicht +0,7 lb pro Woche',
    flat: 'Im Schnitt 1640 kcal am Tag, Gewicht 0,0 kg pro Woche',
    none: { main: 'Deinen Gewichtsverlauf ansehen', small: null, label: null },
  },
};

for (const lang of ['fr', 'de']) {
  test(`${lang}: the row's sentences in its words, a decimal comma, the one day, lb`, () => {
    const root = new URL('../', import.meta.url).href;
    const out = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', IN_LANGUAGE, '--', lang, root, String(NOW)],
      { cwd: fileURLToPath(new URL('../', import.meta.url)), encoding: 'utf8', maxBuffer: 1e7 }));
    assert.deepEqual(out, { lang, ...SPOKEN[lang] });
  });
}

// ---- the dictionaries ------------------------------------------------------------------------------------------------

const KEYS = ['food.back.both', 'food.back.avg', 'food.back.base', 'food.back.base.one'];

test('the texts: four new keys in the same place in three languages, word for word; the old average is gone', () => {
  assert.deepEqual(KEYS.map((k) => EN[k]), ['{kcal} a day on average, weight {pace}', '{kcal} a day on average',
    'Over {n} days logged in the last 4 weeks.', 'On the 1 day logged in the last 4 weeks.']);
  assert.deepEqual(KEYS.map((k) => FR[k]), ['{kcal} par jour en moyenne, poids {pace}', '{kcal} par jour en moyenne',
    'Sur {n} jours notés ces 4 dernières semaines.', 'Sur le seul jour noté ces 4 dernières semaines.']);
  assert.deepEqual(KEYS.map((k) => DE[k]), ['Im Schnitt {kcal} am Tag, Gewicht {pace}', 'Im Schnitt {kcal} am Tag',
    'An {n} eingetragenen Tagen der letzten 4 Wochen.', 'An dem einen eingetragenen Tag der letzten 4 Wochen.']);
  for (const [name, dict] of [['en', EN], ['fr', FR], ['de', DE]]) {
    const back = Object.keys(dict).filter((k) => k.startsWith('food.back'));
    assert.deepEqual(back, ['food.back', 'food.back.label', 'food.back.nothing', 'food.back.hint', ...KEYS, 'food.back.weight'], name);
    assert.equal(Object.keys(dict).some((k) => k.startsWith('food.back.average')), false, `${name}: food.back.average* is gone`);
    for (const k of KEYS) {
      assert.doesNotMatch(dict[k].replace(/\{\w+\}/g, ''), /\b(kg|lb|kcal)\b/, `${name} ${k}: units come from the values`);
      assert.doesNotMatch(dict[k], /\s{2}|^\s|\s$/, `${name} ${k}`);
    }
    for (const src of [read(`js/i18n/${name}.js`)]) assert.doesNotMatch(src, /food\.back\.average/, `${name}.js`);
  }
  // French: no plain space before ; ! ? : % (a narrow or a no-break space goes there), the app's apostrophe
  for (const k of [...KEYS, 'food.back.weight']) assert.doesNotMatch(FR[k], /[ ][;!?:%]|'/, k);
  assert.equal(EN['food.back.weight'], 'See your weight trend');
  assert.equal(FR['food.back.weight'], 'Voir la tendance de ton poids');
  assert.equal(DE['food.back.weight'], 'Deinen Gewichtsverlauf ansehen');
  // no suggestion of the translation tool hangs on a key that went
  assert.doesNotMatch(read('tools/translate/suggestions.json'), /"key":"food\.back\.(average|both|avg|base)/);
});

// ---- the row (1.1) ---------------------------------------------------------------------------------------------------

/** A page that is not there: the row drawn into a fake document. */
function onPage(run) {
  const keep = Object.getOwnPropertyDescriptor(globalThis, 'document');
  globalThis.document = fakeDocument();
  try {
    return run();
  } finally {
    if (keep) Object.defineProperty(globalThis, 'document', keep);
    else delete globalThis.document;
  }
}

/** The app as the row needs it; `went` collects where the taps lead, `asked` how often the weight log was read. */
const app = ({ settings = person(), weights = LOSING } = {}) => {
  const a = { went: [], asked: 0 };
  a.ctx = { settings, weights: { get: () => { a.asked += 1; return weights; } }, router: { go: (hash) => a.went.push(hash) } };
  return a;
};
const textOf = (el, sel) => el.querySelector(sel)?.textContent ?? null;

test('the row with an average and a weight part: a button with the find key, two texts, a chevron; a tap leads to the weight page', () => {
  onPage(() => {
    const a = app();
    const row = backRow(a.ctx, { entries: TWO_DAYS, now: NOW });
    assert.equal(row.tagName, 'BUTTON');
    assert.equal(row.getAttribute('type'), 'button');
    assert.equal(row.dataset.fk, 'food-weight');
    assert.ok(row.classList.contains('list-row') && row.classList.contains('food-back__row'), 'the house\'s row');
    assert.equal(textOf(row, '.list-row__title'), '1640 kcal a day on average, weight −0.4 kg a week');
    assert.equal(textOf(row, '.list-row__sub'), 'Over 2 days logged in the last 4 weeks.');
    assert.ok(row.querySelector('.list-row__chev'), 'a chevron');
    assert.equal(row.getAttribute('aria-label'),
      '1640 kcal a day on average, weight −0.4 kg a week. Over 2 days logged in the last 4 weeks. See your weight trend');
    assert.ok(row.getAttribute('aria-label').endsWith(EN['food.back.weight']), 'a screen reader hears where the row leads');
    assert.equal(a.asked, 1, 'the weight log is read as the page reads it');
    assert.deepEqual(a.went, []);
    row.click();
    assert.deepEqual(a.went, ['#/weight']);
  });
});

test('the row with an average alone (no weigh-ins, under 18, the goal off) and in lb', () => {
  onPage(() => {
    for (const a of [app({ weights: log() }), app({ settings: person({ birthDate: '2010-03-04' }) }), app({ settings: person({}, { goalOff: true }) })]) {
      const row = backRow(a.ctx, { entries: TWO_DAYS, now: NOW });
      assert.equal(textOf(row, '.list-row__title'), '1640 kcal a day on average');
      assert.equal(textOf(row, '.list-row__sub'), 'Over 2 days logged in the last 4 weeks.');
      assert.equal(row.getAttribute('aria-label'), '1640 kcal a day on average. Over 2 days logged in the last 4 weeks. See your weight trend');
      assert.equal(row.dataset.fk, 'food-weight');
      row.click();
      assert.deepEqual(a.went, ['#/weight']);
    }
    const lb = app({ settings: { ...person(), units: 'imperial' } });
    assert.equal(textOf(backRow(lb.ctx, { entries: TWO_DAYS, now: NOW }), '.list-row__title'), '1640 kcal a day on average, weight −0.9 lb a week');
  });
});

test('the row without an average: today\'s words alone, no small text, still the way to the weight page', () => {
  onPage(() => {
    for (const entries of [[], [food(0, 900)], [food(29, 2000)]]) {
      const a = app();
      const row = backRow(a.ctx, { entries, now: NOW });
      assert.equal(textOf(row, '.list-row__title'), 'See your weight trend');
      assert.equal(row.querySelector('.list-row__sub'), null);
      assert.equal(row.getAttribute('aria-label'), null, 'its text is its name');
      assert.equal(row.dataset.fk, 'food-weight');
      assert.ok(row.querySelector('.list-row__chev'));
      row.click();
      assert.deepEqual(a.went, ['#/weight']);
    }
    // an app without a weight log (it has not loaded yet): the row is there all the same
    const bare = { settings: person(), router: { go() {} } };
    assert.equal(textOf(backRow(bare, { entries: TWO_DAYS, now: NOW }), '.list-row__title'), '1640 kcal a day on average');
  });
});

test('the page: the row is the card\'s last element, in place of the average paragraph and the button; its styles', () => {
  const view = read('js/ui/views/food.js');
  assert.match(view, /base !== null && h\('p', \{ class: 'field__hint' \}, t\('food\.back\.hint'\)\),\n\s+backRow\(ctx, \{ entries, now \}\)\)\);\n\}/);
  assert.doesNotMatch(view, /averageKcal|food-back__avg|food\.back\.average/);
  assert.match(view, /import \{ lookBack \} from '\.\.\/\.\.\/core\/food-back\.js';/);
  assert.match(view, /events: \['food', 'myfoods', 'weights', 'fasts'\]/, 'a weigh-in redraws the page');
  const css = read('css/food.css');
  assert.match(css, /\.food-back__row \{ width: calc\(100% \+ 32px\); margin: 2px -16px -16px; border-top: 1px solid var\(--c-line\);/);
  assert.match(css, /\.food-back__row \.list-row__title \{ font-size: 15px; text-wrap: pretty; \}/);
  assert.doesNotMatch(css, /food-back__avg/);
  assert.match(read('css/app.css'), /\.list-row__sub \{ font-size: 13px; line-height: 1\.35; color: var\(--c-text-2\); \}/, 'the small text: 13 px, grey');
});

test('the document: 4 weeks, and decision 26a with the weight part\'s five conditions', () => {
  const doc = read('docs/health/food.md');
  assert.match(doc, /- \*\*Looking back\*\*: the last 7 days, and one row with your average of the last 4 weeks/);
  assert.match(doc, /\n26\. \*\*The average uses only days with food\*\* among the 28 before today/);
  assert.match(doc, /\n26a\. \*\*The weight beside the average\*\*/);
  assert.doesNotMatch(doc, /30-day average/);
});

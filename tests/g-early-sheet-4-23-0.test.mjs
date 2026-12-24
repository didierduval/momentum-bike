// 4.23.0 "an estimate from the first day" in the calorie goal sheet and on the Food page (docs/health/food.md decision 9b):
// the box under the card, what it says in each state, where it never shows, that it writes nothing, its words in three
// languages and its style; the word and the line under the goal on the Food page. The pure part: tests/g-early-4-23-0.test.mjs.
// Every value here is made up.
// Run: node --test tests/g-early-sheet-4-23-0.test.mjs
process.env.TZ = 'Europe/Paris';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { DEFAULT_SETTINGS, patchSettings } from '../js/core/settings.js';
import { LOG_GOAL } from '../js/core/food-log-goal.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';
import { createHealthStores } from '../js/data/health-stores.js';
import { createWeightStore } from '../js/data/weight-store.js';
import { openFoodGoalSheet } from '../js/ui/food-goal-sheet.js';
import foodView from '../js/ui/views/food.js';
import { fakeDocument, tick } from './fakes/fake-dom.mjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const day = (n, h = 12, m = 0) => new Date(2026, 11, 17 + n, h, m).getTime();
const NOW = day(0, 18, 42);
const ALL = Array.from({ length: 28 }, (_, i) => i - 28);
const meals = (days, kcal) => days.map((d) => ({ id: `f${d}`, at: day(d), meal: 'lunch', name: 'Made-up meal', n: { kcal } }));
const weighed = (days = [-28, -24, -20, -16, -12, -8, -4, -1], kg = 80) => ({ entries: days.map((d) => ({ id: `w${d}`, at: day(d, 7), kg })) });
/** A made-up workout of an hour on day `d` that used `kcal`. */
const ride = (d, kcal) => ({ id: `r${d}`, startedAt: day(d, 9), endedAt: day(d, 10), summary: { movingSec: 3600, kcal } });

/**
 * The sheet open on a fake page for a man of 40, 180 cm, 80 kg, some walking (the formula's day: 2380 kcal, its band
 * 2023 to 2737), who ate `kcal` on each of `days` and weighed in on 8 days: `run(app)` with what was saved.
 * `records`: the rides and workouts the sheet is told (null: not known). `open`: another way to open it; the Food page
 * then reads `rides` from the store (null: the read fails).
 */
async function onSheet(c, { kcal = 2100, days = ALL, profile = {}, food = {}, setup = {}, weights = weighed(), records = [], rides = [], open = null,
  entries = null, unread = {}, kv = null }, run) {
  const keep = { document: Object.getOwnPropertyDescriptor(globalThis, 'document'), CSS: Object.getOwnPropertyDescriptor(globalThis, 'CSS') };
  entries ??= meals(days, kcal);
  const app = { saved: [], said: [], sheets: [], went: [], busy: 0 };
  app.ctx = {
    settings: patchSettings(DEFAULT_SETTINGS, { profile: { weightKg: 80, heightCm: 180, heightSet: true, birthDate: '1986-06-15', birthYear: 1986,
      sex: 'male', lifestyle: 'mixed', ...profile }, health: { food, setup } }),
    saveSettings: async (patch) => {
      app.saved.push(structuredClone(patch));
      app.busy += 1;
      await tick(1);   // the write takes a moment, as the real one does
      app.busy -= 1;
      app.ctx.settings = patchSettings(app.ctx.settings, patch);
      return app.ctx.settings;
    },
    weights: { get: () => weights, loaded: () => unread.weights !== true },
    health: { food: { entries: () => entries, loaded: () => unread.food !== true }, fasts: { entries: () => [] }, myfoods: { entries: () => [] } },
    router: { go: (hash) => app.went.push(hash), current: { route: 'food', id: null, query: {} } },
    events: { on: () => () => {} },
    db: { rides: { list: async () => {
      app.busy += 1;
      await tick(2);   // the read takes a moment too
      app.busy -= 1;
      if (rides === null) throw new Error('made-up: the rides cannot be read');
      return rides;
    } } },
    ui: { toast: (text) => app.said.push(text), search: () => {},
      sheet: (el, o) => {
        const s = { el, ...o, open: true };
        app.sheets.push(s);
        return () => { s.open = false; };
      } },
  };
  // the real saveSettings changes ctx.settings at once and writes afterwards
  const write = app.ctx.saveSettings;
  app.ctx.saveSettings = (patch) => {
    app.ctx.settings = patchSettings(app.ctx.settings, patch);
    return write(patch);
  };
  app.food = () => app.ctx.settings.health.food;
  app.body = () => app.sheets.at(-1).el;
  app.fk = (key) => app.body().querySelector(`[data-fk="${key}"]`);
  app.card = () => app.body().querySelector('.food-log');
  app.box = () => app.body().querySelector('.food-est');
  /** The box's lines, or null when it is not in the sheet. */
  app.est = () => app.box()?.children.map((x) => x.textContent) ?? null;
  app.kids = () => app.body().children.map((x) => x.className);
  /** The card's lines, or null when it is not shown. */
  app.lines = () => (app.card() && !app.card().hidden ? app.card().children.map((x) => x.textContent) : null);
  app.mode = () => app.body().querySelectorAll('.seg__btn').filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.textContent);
  /**
   * Waits until the page has done what a tap or its opening began: no write and no read on its way at three looks in a
   * row. A fixed wait is not enough: picking another way makes two writes, one after the other, and on a busy computer
   * it can end between them.
   */
  app.settle = async () => {
    let calm = 0;
    for (let looks = 0; calm < 3; looks += 1) {
      assert.ok(looks < 500, 'the page did not come to rest');
      await tick(2);
      calm = app.busy === 0 ? calm + 1 : 0;
    }
  };
  app.pick = async (label) => {
    app.body().querySelectorAll('.seg__btn').find((b) => b.textContent === label).click();
    await app.settle();
  };
  app.tap = async (key) => {
    app.fk(key).click();
    await app.settle();
  };
  app.type = async (text) => {
    const input = app.fk('goal-number');
    input.value = text;
    input.fire('change');
    await app.settle();
  };
  try {
    globalThis.document = fakeDocument();
    globalThis.CSS = { escape: (s) => String(s) };
    c.mock.timers.enable({ apis: ['Date'], now: NOW });
    if (kv) {
      const warn = console.warn;
      console.warn = () => {};   // a store says aloud that it could not read
      app.ctx.health = createHealthStores({ kv });
      app.ctx.weights = createWeightStore({ kv });
      await app.ctx.health.load();
      await app.ctx.weights.load();
      console.warn = warn;
    }
    if (open) open(app);
    else openFoodGoalSheet(app.ctx, { records });
    await run(app);
  } finally {
    foodView.unmount();
    c.mock.timers.reset();
    for (const [name, was] of Object.entries(keep)) {
      if (was) Object.defineProperty(globalThis, name, was);
      else delete globalThis[name];
    }
  }
}

/** The Food page mounted on the fake page by the search's link (#/food?open=settings). */
const byLink = (c, o, run) => onSheet(c, { ...o, open: (app) => {
  app.root = document.createElement('div');
  foodView.mount(app.root, app.ctx, { query: { open: 'settings' } });
} }, run);

const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const WORKED = 'Your goal is an estimate.';
const OWN = 'Your log can check your goal.';
const WAIT = 'When the last 4 weeks hold food on 20 days and your weight on 8, your log can tell whether it fits, or which number fits better.';
const counted = (n, w) => `Up to yesterday: food on ${n} ${n === 1 ? 'day' : 'days'}, weight on ${w}. Today counts from tomorrow.`;
const FITS = ['Your log suggests a number close to your goal.', 'Less than 200 kcal a day apart, from 28 days of food and 8 days with a weigh-in in the last 4 weeks.'];
const NONE = ['Momentum looked at your last 4 weeks and has no number to suggest for now.',
  'A number is suggested only when your food and your weight give a clear picture, at least 200 kcal from your goal, and never far from the worked-out goal.'];
const KEYS = ['food.goal.line.est', 'food.goal.est.worked', 'food.goal.est.own', 'food.goal.est.wait', 'food.goal.est.count', 'food.goal.est.count.one', 'food.goal.est.span',
  'food.goal.est.short', 'food.goal.est.short.one', 'food.goal.est.fits', 'food.goal.est.fits.from', 'food.goal.est.none', 'food.goal.est.none.why', 'food.goal.line.wait'];

test('the first day: under the segment the box names the goal an estimate, says what the last 4 weeks must hold, and counts', (c) => onSheet(c,
  { days: [0], weights: weighed([0]) }, async (app) => {
    assert.deepEqual(app.est(), [WORKED, WAIT, 'Up to yesterday: food on 0 days, weight on 0. Today counts from tomorrow.'], 'a meal and a weigh-in today: the line says when they count');
    assert.equal(app.lines(), null, 'the card of 4.21.0 is not shown');
    assert.deepEqual(app.kids().slice(0, 4), ['seg', 'food-log', 'food-est', 'sheet__lead']);
    assert.deepEqual(app.box().children.map((x) => [x.tagName, x.className]), [['P', 'food-log__text'], ['P', 'food-log__from'], ['P', 'food-log__from']]);
    assert.equal(app.box().querySelector('button'), null, 'nothing to tap in it');
    assert.deepEqual([app.saved, app.said], [[], []], 'opening the sheet writes nothing and says nothing');
  }));

test('while the 4 weeks hold too little: the rule\'s own counts, as they are', async (c) => {
  await onSheet(c, { days: [-1], weights: weighed([0]) }, async (app) => assert.deepEqual(app.est(), [WORKED, WAIT, 'Up to yesterday: food on 1 day, weight on 0. Today counts from tomorrow.']));
  await onSheet(c, { days: range(-9, -1), weights: weighed([-9, -5, -1]) }, async (app) => assert.deepEqual(app.est(), [WORKED, WAIT, counted(9, 3)]));
  await onSheet(c, { days: range(-19, -1) }, async (app) => assert.deepEqual(app.est(), [WORKED, WAIT, counted(19, 8)]));
  await onSheet(c, { weights: weighed([-28, -24, -20, -16, -12, -8, -4]) }, async (app) => assert.deepEqual(app.est(), [WORKED, WAIT, counted(28, 7)], '28 days of food read 28: enough, and the weight is short'));
  await onSheet(c, { weights: weighed([-28, -24, -20, -16, -12, -8, -4, 0]) }, async (app) => assert.deepEqual(app.est(), [WORKED, WAIT, counted(28, 7)], 'today\'s weigh-in is not counted'));
  await onSheet(c, { weights: weighed(range(-28, -20)) }, async (app) => assert.deepEqual(app.est(), [WORKED, WAIT, counted(28, 9), 'First to last weigh-in: 8 of 21 days.'],
    'both counts are there: the line that says what is still missing'));
  await onSheet(c, { days: range(-9, -1), weights: weighed(range(-9, -1)) }, async (app) => assert.deepEqual(app.est(), [WORKED, WAIT, counted(9, 9), 'First to last weigh-in: 8 of 21 days.']));
  await onSheet(c, { days: range(-9, -1), weights: weighed(range(-7, -1)) }, async (app) => assert.deepEqual(app.est(), [WORKED, WAIT, counted(9, 7)], 'under 8 weigh-in days: no line about the days between'));
  await onSheet(c, { weights: weighed(range(-8, -1)) }, async (app) => assert.deepEqual(app.est(), [WORKED, WAIT, counted(28, 8), 'First to last weigh-in: 7 of 21 days.'],
    'exactly 8 weigh-in days: the days between are what is still missing'));
});

test('days with less than half of the usual food: the line that says why the count is lower', async (c) => {
  const fast = (d) => ([2, 4].includes(new Date(day(d)).getDay()) ? 500 : 2700);
  const eat = (days) => days.map((d) => ({ id: `f${d}`, at: day(d), meal: 'lunch', name: 'Made-up meal', n: { kcal: fast(d) } }));
  await onSheet(c, { entries: eat(ALL.filter((d) => d !== -5)) }, async (app) => assert.deepEqual(app.est(),
    [WORKED, WAIT, counted(19, 8), '8 days with less than half your usual food logged are not counted.']));
  const one = ALL.slice(9).map((d) => ({ id: `f${d}`, at: day(d), meal: 'lunch', name: 'Made-up meal', n: { kcal: d === -3 ? 600 : 2100 } }));
  await onSheet(c, { entries: one }, async (app) => assert.deepEqual(app.est(), [WORKED, WAIT, counted(18, 8), '1 day with less than half your usual food logged is not counted.']));
  // also when enough days count: the Food page says 28 days for the same log
  const low = (days) => ALL.map((d) => ({ id: `f${d}`, at: day(d), meal: 'lunch', name: 'Made-up meal', n: { kcal: days.includes(d) ? 700 : 2100 } }));
  await onSheet(c, { entries: low([-25, -20, -15, -10, -5]), weights: weighed([-9, -5, -1]) }, async (app) => assert.deepEqual(app.est(),
    [WORKED, WAIT, counted(23, 3), '5 days with less than half your usual food logged are not counted.']));
  await onSheet(c, { entries: eat(ALL), weights: weighed([-28, -24, -20, -16, -12, -8, -4]) }, async (app) => assert.deepEqual(app.est(),
    [WORKED, WAIT, counted(20, 7), '8 days with less than half your usual food logged are not counted.'], '20 days count, the weight is short'));
  await onSheet(c, { entries: eat(ALL) }, async (app) => assert.deepEqual([app.est(), app.lines()], [NONE, null], 'enough days count: an answer, and the goal between two readings 629 apart is not called close'));
  const some = ALL.map((d) => ({ id: `f${d}`, at: day(d), meal: 'lunch', name: 'Made-up meal', n: { kcal: d >= -16 && d % 4 === 0 ? 1000 : 2380 } }));
  await onSheet(c, { entries: some }, async (app) => assert.deepEqual(app.est(),
    [FITS[0], 'Less than 200 kcal a day apart, from 24 days of food and 8 days with a weigh-in in the last 4 weeks.'], 'both readings under 200 away'));
});

test('an offer: the card of 4.21.0 alone, word for word, and the box is not in the sheet', (c) => onSheet(c, {}, async (app) => {
  assert.deepEqual(app.lines(), ['Your log suggests about 2100 kcal a day.', 'From 28 days of food and 8 days with a weigh-in in the last 4 weeks. Your workouts are in it.', 'Use it']);
  assert.equal(app.box(), null);
  assert.deepEqual(app.kids().slice(0, 3), ['seg', 'food-log', 'sheet__lead']);
  await app.tap('goal-log-use');
  assert.equal(app.box(), null, 'after "Use it" the card says what was set; no box beside it');
  assert.equal(app.lines()[0], 'Set from your log: 2100 kcal a day.');
  await app.tap('goal-log-undo');
  assert.equal(app.box(), null);
  assert.equal(app.lines()[2], 'Use it');
}));

test('the 4 weeks hold enough and the log suggests a number close to the goal: one sentence and what it rests on', async (c) => {
  for (const kcal of [2380, 2300, 2190]) await onSheet(c, { kcal }, async (app) => {
    assert.deepEqual(app.est(), FITS, `${kcal}`);
    assert.equal(app.lines(), null);
    assert.deepEqual(app.kids().slice(0, 4), ['seg', 'food-log', 'food-est', 'sheet__lead']);
  });
});

test('the 4 weeks hold enough and there is no number: one neutral answer, with no reason of its own and no side', async (c) => {
  for (const o of [{ kcal: 1200 }, { kcal: 3300 }, { kcal: 2180 }, { kcal: 1750, food: { goalKcal: 2100 } }]) await onSheet(c, o, async (app) => {
    assert.deepEqual(app.est(), NONE, JSON.stringify(o));
    assert.doesNotMatch(app.est().join(' '), /\bless\b|\bmore\b|missing|water|scale/i);
    assert.equal(app.lines(), null);
  });
});

test('the box is plain text in each of its three states: no aria-live, no role', async (c) => {
  for (const [first, o] of [[WORKED, { days: range(-9, -1), weights: weighed([-9, -5, -1]) }], [FITS[0], { kcal: 2380 }], [NONE[0], { kcal: 1200 }]]) await onSheet(c, o, async (app) => {
    assert.equal(app.est()[0], first);
    for (const el of [app.box(), ...app.box().children]) assert.deepEqual([el.getAttribute('aria-live'), el.getAttribute('role')], [null, null], first);
  });
});

test('"My number": the box never calls the person\'s number an estimate', async (c) => {
  await onSheet(c, { days: range(-9, -1), weights: weighed([-9, -5, -1]), food: { goalKcal: 2000 } }, async (app) => {
    assert.deepEqual(app.est(), [OWN, WAIT, counted(9, 3)]);
    assert.doesNotMatch(app.est().join(' '), /estimate/i);
    assert.deepEqual(app.kids().slice(0, 4), ['seg', 'food-log', 'food-est', 'field']);
  });
  await onSheet(c, { kcal: 2950, food: { goalKcal: 2900 } }, async (app) => assert.deepEqual(app.est(), FITS));
});

test('nobody to speak to: no box, no count, no word why; the sheet is as it was', async (c) => {
  const young = { days: range(-9, -1), weights: weighed([-9, -5, -1]) };
  for (const [why, o] of [['under 18', { profile: { birthDate: '2009-06-15', birthYear: 2009 } }], ['no goal', { food: { goalOff: true } }], ['a gentle plan', { setup: { gentle: true } }],
    ['no height', { profile: { heightSet: false, heightCm: 175 } }], ['no date of birth', { profile: { birthDate: null, birthYear: null } }],
    ['under a healthy weight', { weights: weighed(undefined, 59.8) }]]) {
    for (const log of [{}, young]) await onSheet(c, { ...o, ...log, ...(o.weights && log.weights ? { weights: weighed([-9, -5, -1], 59.8) } : {}) }, async (app) => {
      assert.equal(app.box(), null, why);
      assert.equal(app.lines(), null, why);
      assert.doesNotMatch(app.body().textContent, /4 weeks|yesterday/, why);
    });
  }
});

test('the rides and workouts not known: the counts at most, never an answer; a log that could not be read: nothing', async (c) => {
  await onSheet(c, { records: null }, async (app) => assert.deepEqual([app.box(), app.lines()], [null, null], 'full logs'));
  await onSheet(c, { records: null, kcal: 2380 }, async (app) => assert.equal(app.box(), null, 'not even "fits"'));
  await onSheet(c, { records: null, days: range(-9, -1), weights: weighed([-9, -5, -1]) }, async (app) => assert.deepEqual(app.est(), [WORKED, WAIT, counted(9, 3)]));
  await onSheet(c, { days: [], unread: { food: true } }, async (app) => assert.equal(app.box(), null, 'never "food on 0 days" from a food log that was not read'));
  await onSheet(c, { weights: { entries: [] }, unread: { weights: true } }, async (app) => assert.equal(app.box(), null, 'nor from a weight log that was not read'));
  // the app's own stores, not fakes: over a store that cannot be read, and over an empty one that can
  await onSheet(c, { kv: { get: async () => { throw new Error('made-up: cannot read'); }, set: async () => {} } }, async (app) => {
    assert.deepEqual([app.ctx.health.food.loaded(), app.ctx.weights.loaded()], [false, false]);
    assert.equal(app.box(), null, 'the real stores, not read: no box');
  });
  await onSheet(c, { kv: { get: async (key, fallback) => fallback, set: async () => {} } }, async (app) => {
    assert.deepEqual([app.ctx.health.food.loaded(), app.ctx.weights.loaded()], [true, true]);
    assert.deepEqual(app.est(), [WORKED, WAIT, counted(0, 0)], 'the real stores, read and empty: the first-day box');
  });
});

test('the box follows what is chosen in the sheet, and drawing it writes nothing', (c) => onSheet(c, { days: range(-9, -1), weights: weighed([-9, -5, -1]) }, async (app) => {
  assert.equal(app.est()[0], WORKED);
  await app.pick('My number');
  assert.equal(app.est()[0], OWN);
  assert.deepEqual(app.kids().slice(0, 4), ['seg', 'food-log', 'food-est', 'field']);
  const writes = app.saved.length;
  await app.type('2600');
  assert.deepEqual(app.est(), [OWN, WAIT, counted(9, 3)], 'after typing a number the box is drawn again, once');
  assert.equal(app.body().querySelectorAll('.food-est').length, 1);
  assert.equal(app.saved.length, writes + 1, 'one write');
  assert.equal(app.saved.at(-1).health.food.goalKcal, 2600, 'the number typed');
  await app.pick('No goal');
  assert.equal(app.box(), null);
  await app.pick('Worked out');
  assert.equal(app.est()[0], WORKED);
  assert.deepEqual(app.said, []);
}));

test('typing a number of one\'s own: the answer follows it', (c) => onSheet(c, { food: { goalKcal: 2100 } }, async (app) => {
  assert.deepEqual(app.est(), FITS, '2100 in use, the log asks for 2100');
  await app.type('1800');
  assert.deepEqual([app.box(), app.lines()?.[0]], [null, 'Your log suggests about 2100 kcal a day.'], '300 apart: the card, and no box');
  await app.type('2250');
  assert.deepEqual([app.est(), app.lines()], [FITS, null]);
}));

/** What stands in the Food page's goal button: tag, class and text of each child. */
const kids = async (c, o) => {
  let got;
  await byLink(c, { days: [], ...o }, async (app) => {
    await app.settle();
    got = app.root.querySelector('[data-fk="food-goal"]').children.map((x) => [x.tagName, x.className, x.textContent]);
  });
  return got;
};
const WORD = ['SPAN', 'food-hero__est', 'an estimate'];
const LINE = ['SPAN', 'food-hero__wait', '4 weeks of logging can check it'];

test('the Food page: under a worked-out goal the word, and one line for those the log can ever answer', async (c) => {
  const four = [['B', '', '2380 kcal left'], ['SPAN', '', 'Goal 2380 kcal'], WORD, LINE];
  assert.deepEqual(await kids(c, { weights: weighed([0]) }), four);
  assert.deepEqual(await kids(c, {}), four, 'weigh-ins on 8 days: the same');
  assert.deepEqual(await kids(c, { days: ALL }), four, 'food on 28 days too: the line does not look at the logs');
  assert.deepEqual(await kids(c, { unread: { food: true } }), four, 'nor at whether the food log was read');
  assert.deepEqual((await kids(c, { rides: [ride(0, 350)] })).map((x) => x[1]), ['', '', 'food-hero__est', 'food-hero__wait', 'food-hero__work'], 'above the line about today\'s workouts');
});

test('the Food page: neither the word nor the line with a number of one\'s own, no goal, under 18, no height', async (c) => {
  for (const [why, o] of [['a number of one\'s own', { food: { goalKcal: 2000 } }], ['no goal', { food: { goalOff: true } }], ['under 18', { profile: { birthDate: '2009-06-15', birthYear: 2009 } }],
    ['no height', { profile: { heightSet: false, heightCm: 175 } }]]) {
    const got = (await kids(c, o)).map((x) => x[1]);
    assert.ok(!got.includes('food-hero__est') && !got.includes('food-hero__wait'), why);
  }
});

test('the Food page: the word and no line with a gentle plan, under a healthy weight, a weight log that could not be read', async (c) => {
  for (const [why, o] of [['a gentle plan', { setup: { gentle: true } }], ['under a healthy weight', { weights: weighed(undefined, 59.8) }], ['the weight log not read', { unread: { weights: true } }]]) {
    assert.deepEqual((await kids(c, o)).slice(2), [WORD], `${why}: the word is true for them too, and the same for all; no promise`);
  }
});

test('the fourteen texts in three languages: no unit in a text, the house\'s apostrophe, the French spaces, no word that promises too much', () => {
  for (const [lang, dict] of [['en', EN], ['fr', FR], ['de', DE]]) {
    for (const k of KEYS) {
      assert.equal(typeof dict[k], 'string', `${lang} ${k}`);
      assert.doesNotMatch(dict[k], /kcal\b(?!\})|\bkg\b|\blb\b/, `${k}: a unit is never written into a text`);
      assert.doesNotMatch(dict[k], /'/, `${k}: the dictionaries' apostrophe is ’`);
      assert.doesNotMatch(dict[k], /accurate|exact|precise|measur|genau|exakt|präzis|gemessen|Messung|précis|mesur/i, `${lang} ${k}`);
      assert.deepEqual((dict[k].match(/\{[a-z]+\}/g) ?? []).sort(), (EN[k].match(/\{[a-z]+\}/g) ?? []).sort(), `${lang} ${k}: the same parameters`);
    }
    for (const k of KEYS.slice(2)) assert.doesNotMatch(dict[k], /estimat|Schätz/i, `${lang} ${k}: also read with a number of one's own`);
  }
  for (const k of KEYS) assert.doesNotMatch(FR[k], /[^\u00a0\u202f][:;!?%]|\u0020[:;!?%]/, `${k}: a French space before the sign`);
  assert.deepEqual([EN['food.goal.est.count'], EN['food.goal.est.count.one']], ['Up to yesterday: food on {n} days, weight on {w}. Today counts from tomorrow.',
    'Up to yesterday: food on {n} day, weight on {w}. Today counts from tomorrow.']);
  assert.deepEqual([FR['food.goal.est.count'], FR['food.goal.est.count.one']], ['Jusqu’à hier\u00a0: {n} jours de repas, {w} avec pesée. Aujourd’hui compte à partir de demain.',
    'Jusqu’à hier\u00a0: {n} jour de repas, {w} avec pesée. Aujourd’hui compte à partir de demain.']);
  assert.deepEqual([DE['food.goal.est.count'], DE['food.goal.est.count.one']], ['Bis gestern: Essen an {n} Tagen, Wiegen an {w}. Heute zählt ab morgen.',
    'Bis gestern: Essen an {n} Tag, Wiegen an {w}. Heute zählt ab morgen.']);
  assert.equal(EN['food.goal.est.wait'], WAIT.replace('20', '{of}').replace(/8(?=,)/, '{wof}'));
  assert.equal(FR['food.goal.est.span'], 'De la première à la dernière pesée\u00a0: {n} jours sur {of}.');
  for (const dict of [EN, FR, DE]) {
    assert.doesNotMatch(dict['food.goal.est.wait'], /^(After|Après|Nach) /, 'the promise goes by what the 4 weeks hold, not by time');
    assert.doesNotMatch(dict['food.goal.line.wait'], /\{/, 'the line of the Food page holds no count');
  }
  assert.deepEqual([EN, FR, DE].map((dict) => dict['food.goal.line.wait']), ['4 weeks of logging can check it', 'vérifiable avec 4 semaines de suivi', 'mit Einträgen aus 4 Wochen prüfbar']);
});

test('the fourteen keys stand in a block of their own after the 4.21.0 block, in the same order in the three files', () => {
  for (const lang of ['en', 'fr', 'de']) {
    const lines = read(`js/i18n/${lang}.js`).split('\n');
    const at = lines.findIndex((l) => l.startsWith('  // ---- 4.23.0 the goal is named an estimate'));
    assert.equal(lines[at - 1], '  // ---- end 4.21.0 a number from the log ----', lang);
    assert.deepEqual(lines.slice(at + 1, at + 15).map((l) => /^ {2}'([^']+)': /.exec(l)?.[1]), KEYS, lang);
    assert.equal(lines[at + 15], '  // ---- end 4.23.0 the goal is named an estimate ----', lang);
    assert.equal(lines.filter((l) => l.startsWith("  'food.goal.est.")).length, 12, lang);
  }
});

test('What\'s new: two lines after those of 4.22.5, with the house\'s characters', () => {
  for (const [lang, dict] of [['en', EN], ['fr', FR], ['de', DE]]) {
    const lines = read(`js/i18n/${lang}.js`).split('\n');
    const at = lines.findIndex((l) => l.startsWith("  'rel.r4225.1'"));
    assert.equal(lines[at + 1], '  // ---- 4.23.0 The calorie goal is named an estimate (D88) ----', lang);
    assert.deepEqual(lines.slice(at + 2, at + 4).map((l) => /^ {2}'([^']+)': /.exec(l)?.[1]), ['rel.r4230.1', 'rel.r4230.2'], lang);
    for (const k of ['rel.r4230.1', 'rel.r4230.2']) assert.doesNotMatch(dict[k], /'/, `${lang} ${k}`);
  }
  for (const k of ['rel.r4230.1', 'rel.r4230.2']) assert.doesNotMatch(FR[k], /[^\u00a0\u202f][:;!?%]|\u0020[:;!?%]/, `${k}: a French space before the sign`);
});

test('the source and the style: the box asks the pure function, writes nothing, and looks like the card', () => {
  const src = read('js/ui/food-goal-sheet.js');
  const code = src.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
  assert.equal(code.match(/logStatus\(/g).length, 1);
  assert.match(code, /logStatus\(\{ settings: ctx\.settings, weights: ctx\.weights\?\.get\?\.\(\), entries: ctx\.health\.food\.entries\(\), records: known \? list : null,\s*now: Date\.now\(\) \}\)/);
  assert.match(code, /ctx\.health\.food\.loaded\?\.\(\) === false \|\| ctx\.weights\?\.loaded\?\.\(\) === false \? null/, 'the stores say loaded(), as healthInUse() of Settings reads them');
  assert.doesNotMatch(code, /unread/, 'the stores have no unread(): that name belongs to the cloud sync');
  const box = code.slice(code.indexOf('const estBox'), code.indexOf('const split ='));
  assert.doesNotMatch(box, /change\(|\bsave\(|saveSettings|toast|router|setTimeout|setInterval|localStorage|notif/i, 'it reads; it never writes, says, goes or waits');
  assert.doesNotMatch(box, /\b(20|8|21|28|200)\b|Math\.min/, 'the numbers are the rule\'s (LOG_GOAL), never typed again, and shown as they are');
  assert.deepEqual([LOG_GOAL.foodDays, LOG_GOAL.weighDays, LOG_GOAL.spanDays, LOG_GOAL.apart], [20, 8, 21, 200]);
  const core = read('js/core/food-log-goal.js').replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
  assert.match(core, /^(?![\s\S]*Date\.now|[\s\S]*document|[\s\S]*localStorage)/, 'the core stays pure');
  const css = read('css/food.css');
  assert.ok(css.indexOf('.food-log__btn {') < css.indexOf('.food-est {') && css.indexOf('.food-est {') < css.indexOf('.food-split {'));
  assert.match(css, /\.food-est \{ display: flex; flex-direction: column; gap: 6px; min-width: 0; padding: 12px 14px; border-radius: var\(--r-3\); background: var\(--fam-bg\); \}/);
  const page = read('js/ui/views/food.js').replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
  assert.equal(page.match(/logAsked\(/g).length, 1);
  assert.doesNotMatch(page, /logStatus|logGoal/, 'the Food page asks nothing of the food log for its word and its line');
});

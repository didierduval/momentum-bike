// 4.21.0 "a number from the log", the card in the calorie goal sheet (docs/health/food.md decision 9a,
// js/ui/food-goal-sheet.js): its three sentences, where it never shows, what "Use it" writes and what Undo writes back,
// when the "just set" state ends, its texts in three languages and its styles; and the sheet opened by the search's link
// on the Food page, which must wait for the rides and workouts (the card counts them). The rule itself:
// tests/f-log-goal-4-21-0.test.mjs. Every value here is made up.
// Run: node --test tests/f-log-goal-sheet-4-21-0.test.mjs
process.env.TZ = 'Europe/Paris';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { DEFAULT_SETTINGS, patchSettings } from '../js/core/settings.js';
import { logGoal } from '../js/core/food-log-goal.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';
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
async function onSheet(c, { kcal = 2100, days = ALL, profile = {}, food = {}, setup = {}, weights = weighed(), records = [], rides = [], open = null, hash = null }, run) {
  const keep = { document: Object.getOwnPropertyDescriptor(globalThis, 'document'), CSS: Object.getOwnPropertyDescriptor(globalThis, 'CSS'),
    location: Object.getOwnPropertyDescriptor(globalThis, 'location') };
  globalThis.document = fakeDocument();
  if (hash) globalThis.location = { hash };   // the address, where a test moves it
  globalThis.CSS = { escape: (s) => String(s) };
  c.mock.timers.enable({ apis: ['Date'], now: NOW });
  const entries = meals(days, kcal);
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
    weights: { get: () => weights },
    health: { food: { entries: () => entries }, fasts: { entries: () => [] }, myfoods: { entries: () => [] } },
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

const FROM = 'From 28 days of food and 8 days with a weigh-in in the last 4 weeks. Your workouts are in it.';

test('the card stands directly under the segment, with its sentence, its small line and "Use it"; opening the sheet writes nothing', async (c) => {
  await onSheet(c, {}, async (app) => {
    assert.deepEqual(app.lines(), ['Your log suggests about 2100 kcal a day.', FROM, 'Use it']);
    const kids = app.body().children;
    assert.deepEqual([kids[0].className, kids[1].className, kids[2].className], ['seg', 'food-log', 'sheet__lead']);
    assert.deepEqual(app.mode(), ['Worked out']);
    const [text, from, use] = app.card().children;
    assert.deepEqual([text.tagName, text.className, from.className, use.tagName, use.getAttribute('type'), use.dataset.fk],
      ['P', 'food-log__text', 'food-log__from', 'BUTTON', 'button', 'goal-log-use']);
    assert.equal(use.getAttribute('aria-describedby'), text.id, 'the button says what "it" is');
    assert.ok(text.id);
    await tick(20);
    assert.deepEqual([app.saved, app.said, app.went], [[], [], []], 'nothing written, no toast, no page');
    assert.equal(app.sheets.length, 1);
  });
});

test('the three sentences: about, less and more; the number is the rule\'s', async (c) => {
  // the band of 2380 is 2023 to 2737: 1670 eaten is held at 2050, 3090 at 2700
  await onSheet(c, { kcal: 1670 }, async (app) => {
    assert.deepEqual(app.lines(), ['Your log suggests less. A careful step: 2050 kcal a day.', FROM, 'Use it']);
  });
  await onSheet(c, { kcal: 3090 }, async (app) => {
    assert.deepEqual(app.lines(), ['Your log suggests more. A careful step: 2700 kcal a day.', FROM, 'Use it']);
  });
  await onSheet(c, { kcal: 2300, days: ALL.slice(4), food: { goalKcal: 2600 }, weights: weighed([-28, -25, -22, -19, -16, -13, -10, -7, -4, -1]) }, async (app) => {
    assert.deepEqual(app.mode(), ['My number']);
    assert.deepEqual(app.lines(), ['Your log suggests about 2300 kcal a day.',
      'From 24 days of food and 10 days with a weigh-in in the last 4 weeks. Your workouts are in it.', 'Use it']);
    const kids = app.body().children;
    assert.deepEqual([kids[0].className, kids[1].className, kids[2].className], ['seg', 'food-log', 'field'], 'under the segment in "My number" too');
  });
});

test('no card: "No goal", under 18, something missing, a condition noted by the setup, 19 days of food, 7 days with a weigh-in, nothing to say', async (c) => {
  await onSheet(c, { food: { goalOff: true } }, async (app) => {
    assert.deepEqual([app.mode(), app.lines()], [['No goal'], null]);
    assert.equal(app.card().childElementCount, 0);
  });
  await onSheet(c, { profile: { birthDate: '2010-03-09', birthYear: 2010 } }, async (app) => {
    assert.equal(app.card(), null, 'under 18 there is nothing to set at all');
    assert.match(app.body().textContent, /^Under 18, Momentum gives no calorie goal\./);
  });
  await onSheet(c, { profile: { heightCm: 175, heightSet: false } }, async (app) => {
    assert.ok(app.fk('goal-height'), 'the sheet asks for the height');
    assert.equal(app.lines(), null);
  });
  await onSheet(c, { profile: { birthDate: null, birthYear: null } }, async (app) => {
    assert.ok(app.fk('goal-born'), 'the sheet asks for the date of birth');
    assert.equal(app.lines(), null);
  });
  await onSheet(c, { profile: { birthDate: null, birthYear: null }, food: { goalKcal: 2600 } }, async (app) => {
    assert.deepEqual([app.mode(), app.lines()], [['My number'], null], 'a number of one\'s own without an age: no formula, no card');
  });
  await onSheet(c, { setup: { gentle: true } }, async (app) => assert.equal(app.lines(), null));
  await onSheet(c, { days: ALL.slice(9) }, async (app) => assert.equal(app.lines(), null));
  await onSheet(c, { weights: weighed([-28, -24, -20, -16, -12, -8, -4]) }, async (app) => assert.equal(app.lines(), null));
  await onSheet(c, { weights: weighed([-28, -24, -20, -16, -12, -8, -4, 0]) }, async (app) => assert.equal(app.lines(), null, 'today\'s weigh-in is not one of the 8'));
  await onSheet(c, { kcal: 2350 }, async (app) => assert.equal(app.lines(), null, '2350 is 30 from the goal in use'));
  await onSheet(c, { kcal: 2200 }, async (app) => assert.equal(app.lines(), null, '2200 is 180 from it: under 200, nothing to say'));
  // in every one of them nothing was written
  await onSheet(c, { food: { goalOff: true } }, async (app) => {
    await tick(20);
    assert.deepEqual(app.saved, []);
  });
});

test('"Use it" from "Worked out" writes the two fields and nothing else; Undo writes them back and the sheet shows "Worked out" again', async (c) => {
  await onSheet(c, {}, async (app) => {
    const before = structuredClone(app.food());
    assert.deepEqual([before.goalKcal, before.goalOff], [null, false]);
    await app.tap('goal-log-use');
    assert.deepEqual(app.saved, [{ health: { food: { ...before, goalOff: false, goalKcal: 2100 } } }], 'one write: the food settings with the two fields');
    assert.deepEqual(app.food(), { ...before, goalKcal: 2100 });
    assert.deepEqual(app.mode(), ['My number']);
    assert.equal(app.fk('goal-number').value, '2100');
    assert.match(app.body().textContent, /Not under 1500 kcal: less only with a doctor\. Workouts are not added to your own number\./);
    assert.deepEqual(app.lines(), ['Set from your log: 2100 kcal a day.', 'Undo']);
    const undo = app.fk('goal-log-undo');
    assert.deepEqual([undo.tagName, undo.getAttribute('aria-describedby')], ['BUTTON', app.card().children[0].id]);
    assert.equal(document.activeElement, undo, 'the focus goes to Undo');
    assert.equal(app.fk('goal-log-use'), null);

    await app.tap('goal-log-undo');
    assert.deepEqual(app.saved[1], { health: { food: { ...before, goalKcal: null, goalOff: false } } });
    assert.equal(app.saved.length, 2);
    assert.deepEqual(app.food(), before, 'exactly as it was');
    assert.deepEqual(app.mode(), ['Worked out']);
    assert.equal(app.fk('goal-number'), null);
    assert.match(app.body().textContent, /Today's goal2380 kcal/);
    assert.deepEqual(app.lines(), ['Your log suggests about 2100 kcal a day.', FROM, 'Use it'], 'the offer is there again');
    assert.equal(document.activeElement, app.fk('goal-log-use'));
    assert.deepEqual([app.said, app.went, app.sheets.length], [[], [], 1], 'no toast, no page, the same sheet');
  });
});

test('"Use it" from "My number": Undo writes the old number back and the sheet stays on "My number"', async (c) => {
  await onSheet(c, { food: { goalKcal: 2600, proteinPerKg: 1.6, fatPct: 35, addWorkouts: false } }, async (app) => {
    const before = structuredClone(app.food());
    assert.deepEqual([app.mode(), app.fk('goal-number').value], [['My number'], '2600']);
    await app.tap('goal-log-use');
    assert.deepEqual(app.food(), { ...before, goalKcal: 2100 }, 'the split and the switches stay');
    assert.deepEqual([app.mode(), app.fk('goal-number').value, app.lines()], [['My number'], '2100', ['Set from your log: 2100 kcal a day.', 'Undo']]);
    await app.tap('goal-log-undo');
    assert.deepEqual(app.food(), before);
    assert.deepEqual([app.mode(), app.fk('goal-number').value], [['My number'], '2600']);
    assert.deepEqual(app.lines(), ['Your log suggests about 2100 kcal a day.', FROM, 'Use it']);
    assert.deepEqual(app.saved.map((p) => [p.health.food.goalKcal, p.health.food.goalOff]), [[2100, false], [2600, false]]);
  });
});

test('two fast taps on "Use it" are one write, and Undo still leads back to what was before', async (c) => {
  await onSheet(c, {}, async (app) => {
    const use = app.fk('goal-log-use');
    use.click();
    use.click();
    await app.settle();
    assert.equal(app.saved.length, 1);
    const undo = app.fk('goal-log-undo');
    undo.click();
    undo.click();
    await app.settle();
    assert.deepEqual([app.saved.length, app.food().goalKcal, app.mode()], [2, null, ['Worked out']]);
  });
});

test('"just set" ends when the number is typed over; the card then says what the rule says for the new number', async (c) => {
  await onSheet(c, {}, async (app) => {
    await app.tap('goal-log-use');
    assert.deepEqual(app.lines(), ['Set from your log: 2100 kcal a day.', 'Undo']);
    await app.type('2500');
    assert.equal(app.food().goalKcal, 2500);
    assert.deepEqual(app.lines(), ['Your log suggests about 2100 kcal a day.', FROM, 'Use it'], '400 apart: the offer again, no Undo');
    await app.type('2150');
    assert.deepEqual([app.food().goalKcal, app.lines()], [2150, null], '50 apart: nothing to say');
    await app.type('2100');
    assert.deepEqual([app.food().goalKcal, app.lines()], [2100, null], 'typed by hand it is the person\'s number: no "just set", no Undo');
    assert.deepEqual(app.said, []);
  });
});

test('"just set" ends when another way is picked, and does not come back', async (c) => {
  await onSheet(c, {}, async (app) => {
    await app.tap('goal-log-use');
    await app.pick('Worked out');
    assert.deepEqual([app.food().goalKcal, app.mode(), app.lines()], [null, ['Worked out'], ['Your log suggests about 2100 kcal a day.', FROM, 'Use it']]);
    await app.tap('goal-log-use');
    assert.deepEqual(app.lines(), ['Set from your log: 2100 kcal a day.', 'Undo']);
    await app.pick('No goal');
    assert.deepEqual([app.food().goalOff, app.food().goalKcal, app.lines()], [true, 2100, null], 'no card in "No goal", though the number is still stored');
    await app.pick('My number');
    assert.deepEqual([app.food().goalOff, app.food().goalKcal, app.mode(), app.lines()], [false, 2100, ['My number'], null], 'the number in use: nothing to say, no Undo');
  });
  // a change elsewhere in the sheet keeps it: the number is still the one from the log
  await onSheet(c, {}, async (app) => {
    await app.tap('goal-log-use');
    await app.tap('fatPct-35');
    assert.deepEqual([app.food().fatPct, app.lines()], [35, ['Set from your log: 2100 kcal a day.', 'Undo']]);
    await app.tap('goal-log-undo');
    assert.deepEqual([app.food().goalKcal, app.food().goalOff, app.food().fatPct, app.mode()], [null, false, 35, ['Worked out']], 'Undo takes back the two fields only');
  });
});

test('a card that stood for days: "Use it" takes the number only if the log still gives it', async (c) => {
  await onSheet(c, {}, async (app) => {
    assert.equal(app.lines()[0], 'Your log suggests about 2100 kcal a day.');
    c.mock.timers.setTime(day(9, 18, 42));   // nine days on and nothing logged since: 19 days of food left in the 4 weeks
    await app.tap('goal-log-use');
    assert.deepEqual([app.saved, app.lines(), app.mode()], [[], null, ['Worked out']], 'nothing written, the card is gone');
  });
  // the same tap in time takes it
  await onSheet(c, {}, async (app) => {
    c.mock.timers.setTime(day(0, 23, 59));
    await app.tap('goal-log-use');
    assert.deepEqual(app.saved.map((p) => p.health.food.goalKcal), [2100]);
  });
});

test('the rides and workouts not known: the sheet works the day out without them and offers no number, since the number counts them', async (c) => {
  await onSheet(c, { records: null }, async (app) => {
    assert.equal(app.lines(), null, 'the log alone would say 2100 (the first test)');
    assert.deepEqual(app.mode(), ['Worked out']);
    assert.match(app.body().querySelector('.food-goal__total').textContent, /2380/);
    await tick(20);
    assert.deepEqual(app.saved, []);
  });
  await onSheet(c, { open: (app) => openFoodGoalSheet(app.ctx) }, async (app) => assert.equal(app.lines(), null, 'not told at all: the same'));
  await onSheet(c, { food: { goalKcal: 2600 }, records: null }, async (app) => assert.deepEqual([app.mode(), app.lines()], [['My number'], null]));
  // an empty list is known: nobody trained
  await onSheet(c, { records: [] }, async (app) => assert.equal(app.lines()[0], 'Your log suggests about 2100 kcal a day.'));
});

test('opened by the search\'s link the sheet waits for the rides and workouts: its card is the rule\'s with them, as from the page\'s own button', async (c) => {
  const rule = (app, records) => logGoal({ settings: app.ctx.settings, weights: app.ctx.weights.get(), entries: app.ctx.health.food.entries(), records, now: NOW });
  // a workout of 400 kcal on each of the 28 days and 2780 kcal eaten: the day in use is 2380 + 400, what the log asks for
  const daily = ALL.map((d) => ride(d, 400));
  await byLink(c, { kcal: 2780, rides: daily }, async (app) => {
    assert.equal(app.sheets.length, 0, 'no sheet before the rides are read');
    await app.settle();
    assert.equal(app.sheets.length, 1);
    assert.deepEqual([rule(app, daily), app.lines()], [null, null], 'nothing to say');
    const blind = rule(app, []);
    assert.deepEqual([blind.kcal, blind.held], [2700, 'more'], 'without the workouts the rule would name a number 80 under the day in use');
    assert.match(app.body().querySelector('.food-goal__total').textContent, /2380/, 'today itself has no workout');
  });
  // 600 kcal every other day (300 a day) and 3200 eaten: a step up, held by the band around 2380 + 300
  const some = ALL.filter((d) => d % 2 === 0).map((d) => ride(d, 600));
  await byLink(c, { kcal: 3200, rides: some }, async (app) => {
    await app.settle();
    const got = rule(app, some);
    assert.deepEqual([got.kcal, got.held, got.formula], [3050, 'more', 2680]);
    const card = ['Your log suggests more. A careful step: 3050 kcal a day.', FROM, 'Use it'];
    assert.deepEqual(app.lines(), card);
    app.root.querySelector('[data-fk="food-target"]').click();
    assert.equal(app.sheets.length, 2);
    assert.deepEqual(app.lines(), card, 'the page\'s own button: the same card');
    await app.tap('goal-log-use');
    assert.deepEqual(app.saved.map((p) => p.health.food.goalKcal), [3050]);
  });
  // the rides cannot be read: the sheet still opens, without a number from the log
  await byLink(c, { rides: null }, async (app) => {
    await app.settle();
    assert.deepEqual([app.sheets.length, app.lines(), app.mode()], [1, null, ['Worked out']]);
  });
  // the page left before the rides are read: no sheet opens behind the next page
  await byLink(c, { rides: daily }, async (app) => {
    foodView.unmount();
    await app.settle();
    assert.equal(app.sheets.length, 0);
  });
  // the same a moment earlier: the address is already another page's while the Food page still stands
  await byLink(c, { rides: daily }, async (app) => {
    app.ctx.router.current = { route: 'today', id: null, query: {} };
    await app.settle();
    assert.equal(app.sheets.length, 0, 'the person has left: nothing opens over the next page');
  });
  // a moment earlier still: the address already names another page and the router has not taken it up yet
  await byLink(c, { rides: daily, hash: '#/food?open=settings' }, async (app) => {
    globalThis.location.hash = '#/weight';
    await app.settle();
    assert.equal(app.sheets.length, 0, 'the address is another page\'s');
  });
  // the app itself takes "?open=settings" out of the address once the page stands: that is still the Food page
  await byLink(c, { rides: daily, hash: '#/food?open=settings' }, async (app) => {
    globalThis.location.hash = '#/food';
    await app.settle();
    assert.equal(app.sheets.length, 1);
  });
});

test('the card offers what the rule answers, from the sheet\'s own logs', async (c) => {
  await onSheet(c, { kcal: 1670 }, async (app) => {
    const got = logGoal({ settings: app.ctx.settings, weights: app.ctx.weights.get(), entries: app.ctx.health.food.entries(), records: [], now: NOW });
    assert.deepEqual([got.kcal, got.held, got.food.days, got.weigh.days], [2050, 'less', 28, 8]);
    await app.tap('goal-log-use');
    assert.equal(app.food().goalKcal, got.kcal);
  });
});

// ---- the texts ------------------------------------------------------------------------------------------------------------

const KEYS = ['food.goal.log.plain', 'food.goal.log.less', 'food.goal.log.more', 'food.goal.log.from', 'food.goal.log.use', 'food.goal.log.used'];
const fill = (text, params) => text.replace(/\{(\w+)\}/g, (_, k) => params[k]);

test('the six texts in three languages, word for word, with the French spaces', () => {
  const p = { kcal: '1900 kcal', n: 28, w: 10 };
  const said = (dict) => KEYS.map((k) => fill(dict[k], p));
  assert.deepEqual(said(EN), ['Your log suggests about 1900 kcal a day.', 'Your log suggests less. A careful step: 1900 kcal a day.',
    'Your log suggests more. A careful step: 1900 kcal a day.',
    'From 28 days of food and 10 days with a weigh-in in the last 4 weeks. Your workouts are in it.', 'Use it', 'Set from your log: 1900 kcal a day.']);
  assert.deepEqual(said(FR), ['Ce que tu as noté suggère environ 1900 kcal par jour.', 'Ce que tu as noté suggère moins. Un pas prudent\u00a0: 1900 kcal par jour.',
    'Ce que tu as noté suggère plus. Un pas prudent\u00a0: 1900 kcal par jour.',
    'D’après 28 jours de repas et 10 jours avec pesée ces 4 dernières semaines. Tes séances sont comprises.', 'Prendre ce chiffre',
    'Fixé d’après ce que tu as noté\u00a0: 1900 kcal par jour.']);
  assert.deepEqual(said(DE), ['Deine Einträge sprechen für etwa 1900 kcal am Tag.', 'Deine Einträge sprechen für weniger. Ein vorsichtiger Schritt: 1900 kcal am Tag.',
    'Deine Einträge sprechen für mehr. Ein vorsichtiger Schritt: 1900 kcal am Tag.',
    'Aus 28 Tagen Essen und 10 Tagen mit Wiegen in den letzten 4 Wochen. Deine Workouts sind darin.', 'Übernehmen',
    'Aus deinen Einträgen gesetzt: 1900 kcal am Tag.']);
  for (const dict of [EN, FR, DE]) {
    for (const k of KEYS) {
      assert.doesNotMatch(dict[k], /kcal\b(?!\})|\bkg\b|\blb\b/, `${k}: a unit is never written into a text`);
      assert.doesNotMatch(dict[k], /'/, `${k}: the dictionaries' apostrophe is ’`);
    }
    assert.equal(dict['common.undo'].length > 0, true);
  }
  for (const k of KEYS) assert.doesNotMatch(FR[k], /[^\u00a0\u202f][:;!?%]|\u0020[:;!?%]/, `${k}: a French space before the sign`);
});

test('the six keys stand in a block of their own, apart from the 4.9 words that UX §9.73 pins, in the same order in the three files', () => {
  for (const lang of ['en', 'fr', 'de']) {
    const lines = read(`js/i18n/${lang}.js`).split('\n');
    const at = lines.findIndex((l) => l.startsWith('  // ---- 4.21.0 a number from the log in the calorie goal sheet'));
    assert.ok(at > 0, lang);
    assert.deepEqual(lines.slice(at + 1, at + 7).map((l) => /^ {2}'([^']+)': /.exec(l)?.[1]), KEYS, lang);
    assert.equal(lines[at + 7], '  // ---- end 4.21.0 a number from the log ----', lang);
    assert.equal(lines.filter((l) => l.startsWith("  'food.goal.log.")).length, 6, lang);
    const from = lines.findIndex((l) => l.startsWith('  // ---- 4.9 the setup'));
    const to = lines.findIndex((l) => l.startsWith('  // ---- end 4.9 the setup'));
    assert.ok(from > 0 && to > from && (at < from || at > to), `${lang}: not inside the 4.9 block`);
  }
});

// ---- the source and the styles ----------------------------------------------------------------------------------------------

test('the sheet: the rule is asked with the food log, the weight log and the day\'s records; only the two taps write', () => {
  const src = read('js/ui/food-goal-sheet.js');
  assert.match(src, /known \? logGoal\(\{ settings: ctx\.settings, weights: ctx\.weights\?\.get\?\.\(\), entries: ctx\.health\.food\.entries\(\), records: list,\n\s*now: Date\.now\(\) \}\) : null/,
    'only with the rides and workouts known');
  assert.match(read('js/ui/views/food.js'), /else if \(view\.query\.open === 'settings'\) read\.then\(\(\) => \{ if \(view\.alive && place\(view\) === here\) openGoal\(view\); \}\);/,
    'by its link the sheet opens once the rides are read, if the person is still there');
  assert.match(src, /const again = \(\) => openFoodGoalSheet\(ctx, \{ records \}\);/, 'opened again after another sheet, it is told the same about the rides');
  assert.match(src, /await change\(\{ goalOff: false, goalKcal: kcal \}\);/);
  assert.match(src, /await change\(before\);/);
  assert.match(src, /save\(\{ goalKcal: v \}\)\.then\(\(\) => \{ drawSplit\(\); drawLog\(\); \}\)/, 'after a change in the number field the card is drawn again');
  const code = src.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
  const log = code.slice(code.indexOf('const logBox'), code.indexOf('const split ='));
  assert.equal(log.match(/change\(/g).length, 2, 'the card writes in two places: "Use it" and Undo');
  assert.doesNotMatch(log, /\bsave\(|saveSettings|toast|router|setTimeout/, 'no other write, no toast, no page, no timer');
  assert.doesNotMatch(code.slice(code.indexOf('function drawLog'), code.indexOf('const split =')), /change\(|save\(/, 'drawing the card writes nothing');
  assert.match(read('js/core/food-log-goal.js').replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, ''), /^(?![\s\S]*Date\.now|[\s\S]*document|[\s\S]*localStorage)/, 'the rule is pure');
});

test('the card\'s styles stand beside the goal sheet\'s own, on the tokens: text that wraps, a small grey line, a 48 px button', () => {
  const css = read('css/food.css');
  const at = (text) => css.indexOf(text);
  assert.ok(at('.food-goal__total .list-row__title') < at('.food-log {') && at('.food-log {') < at('.food-split {'));
  assert.ok(at('.food-back {') > -1 && at('.food-log {') > at('.food-back {') + 200, 'not near the Food page\'s "looking back"');
  assert.match(css, /\.food-log \{ display: flex; flex-direction: column; align-items: flex-start; gap: 6px; min-width: 0; padding: 12px 14px; border-radius: var\(--r-3\);\n\s*background: var\(--fam-bg\); \}/);
  assert.match(css, /\.food-log__text \{ margin: 0; font-size: 15px; [^}]*overflow-wrap: anywhere; \}/);
  assert.match(css, /\.food-log__from \{ margin: 0; font-size: 13px; [^}]*color: var\(--c-text-2\); [^}]*\}/);
  assert.match(css, /\.food-log__btn \{ max-width: 100%; margin-top: 4px; \}/);
  assert.match(read('css/app.css'), /\.btn--ghost \{ min-height: var\(--tap-min\);/, 'the house\'s ghost button is a whole tap target');
  assert.match(read('js/ui/food-goal-sheet.js'), /class: 'btn btn--ghost food-log__btn', type: 'button', dataset: \{ fk \}/);
});

// 4.17.0, eating, fasting and weight: a forgotten start offers the planned time, food during a fast asks whether it ended, a
// forgotten timer is no success, the last meal in the add sheet, Undo after a weigh-in, and nothing from a weight nobody gave.
// Every value here is made up. Run: node --test tests/b-eat-4-17-0.test.mjs
process.env.TZ = 'Europe/Paris';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { ateDuringFast, cleanFast, fastDays, fastStats } from '../js/core/fasting.js';
import { FASTING_DEFAULTS, validateFastingSettings } from '../js/core/fasting-settings.js';
import { healthWeek } from '../js/core/health-week.js';
import { mergeSettings } from '../js/core/settings.js';
import { goalStatus, validateWeights } from '../js/core/weight.js';
import { openStartSheet } from '../js/ui/fasting-sheets.js';
import { againRow, fastingLine } from '../js/ui/food-sheets.js';
import fastTile from '../js/ui/tiles/fasting-tile.js';
import weightTile from '../js/ui/tiles/weight-tile.js';
import { openWeighInSheet, openWeightGoalSheet } from '../js/ui/weight-sheets.js';
import { fakeDocument, tick, typeInto } from './fakes/fake-dom.mjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const H = 3_600_000;
const at = (d, h = 0, m = 0) => new Date(2026, 5, d, h, m).getTime();
const fast = (from, to, goalH = 16) => cleanFast({ id: `f${from}`, at: from, end: to, goalH });
const food = (id, when, kcal, meal = 'lunch', name = id) => ({ id, at: when, meal, name, amount: 100, unit: 'g', src: 'quick', ref: null, n: { kcal } });
const plan = (o = {}) => validateFastingSettings({ ...FASTING_DEFAULTS, plan: '16:8', noted: true, ...o });

/** A log of ctx.health, in memory. */
function log(list = []) {
  let all = list;
  let n = 0;
  return { entries: () => all, find: (id) => all.find((e) => e.id === id) ?? null,
    update: async (fn) => { all = [...fn(all)].sort((a, b) => a.at - b.at); },
    put: async (e) => { const x = { ...e, id: e.id ?? `n${n += 1}` }; all = [...all.filter((y) => y.id !== x.id), x].sort((a, b) => a.at - b.at); return x; },
    remove: async (id) => { const x = all.find((e) => e.id === id) ?? null; all = all.filter((e) => e.id !== id); return x; } };
}

/** An app with a fake page at a moment; `run(app)` with its sheets and messages. */
async function onApp(c, { now, fasts = [], foods = [], weights = [], settings = {} }, run) {
  const keep = Object.getOwnPropertyDescriptor(globalThis, 'document');
  globalThis.document = fakeDocument();
  c.mock.timers.enable({ apis: ['Date'], now });
  let rec = validateWeights({ entries: weights });
  const app = { sheets: [], said: [], went: [], rec: () => rec };
  const ctx = { settings: mergeSettings({ health: { fasting: plan() }, ...settings }), router: { go: (x) => app.went.push(x) },
    saveSettings: async (patch) => { ctx.settings = mergeSettings({ ...ctx.settings, ...patch, profile: { ...ctx.settings.profile, ...patch.profile } }); },
    health: { fasts: log(fasts), food: log(foods), measures: log() },
    weights: { get: () => rec, update: async (fn) => { rec = fn(rec); return rec; } },
    ui: { toast: (text, o) => app.said.push({ text, ...o }), sheet: (el, o) => { const s = { el, ...o, open: true }; app.sheets.push(s); return () => { s.open = false; }; } } };
  app.ctx = ctx;
  app.fields = () => [...app.sheets.at(-1).el.querySelectorAll('input')].map((e) => e.value);
  try {
    await run(app);
  } finally {
    if (keep) Object.defineProperty(globalThis, 'document', keep);
    else delete globalThis.document;
  }
}

// ---- B5 ------------------------------------------------------------------------------------------------------------

test('the start sheet: a fast that is due begins at its planned time, or at a later last meal; else now', async (c) => {
  await onApp(c, { now: at(10, 21, 30), foods: [food('a', at(10, 19, 10), 500, 'dinner')] }, (app) => {
    openStartSheet(app.ctx);
    assert.deepEqual(app.fields(), ['2026-06-10', '20:00']);
  });
  c.mock.timers.reset();
  await onApp(c, { now: at(10, 21, 30), foods: [food('a', at(10, 20, 40), 500, 'dinner')] }, (app) => {
    openStartSheet(app.ctx);
    assert.deepEqual(app.fields(), ['2026-06-10', '20:40']);
  });
  c.mock.timers.reset();
  await onApp(c, { now: at(10, 18, 15) }, (app) => {
    openStartSheet(app.ctx);
    assert.deepEqual(app.fields(), ['2026-06-10', '18:15'], 'not due yet');
  });
});

test('the tile starts a fast now, up to 3 hours after its planned start; later it asks with the planned time', async (c) => {
  await onApp(c, { now: at(10, 22, 50) }, async (app) => {
    fastTile.data(app.ctx, { now: Date.now() }).action.run();
    await tick();
    assert.deepEqual([app.ctx.health.fasts.entries()[0].at, app.sheets.length], [at(10, 22, 50), 0]);
  });
  c.mock.timers.reset();
  await onApp(c, { now: at(11, 7, 6) }, async (app) => {
    fastTile.data(app.ctx, { now: Date.now() }).action.run();
    await tick();
    assert.equal(app.ctx.health.fasts.entries().length, 0, 'nothing was guessed');
    assert.deepEqual(app.fields(), ['2026-06-10', '20:00']);
    assert.deepEqual(app.went, [], 'on Today, not on another page');
  });
});

test('the tile says until when while the goal is ahead, the goal once it is reached, the question when forgotten', async (c) => {
  await onApp(c, { now: at(10, 21), fasts: [fast(at(10, 20, 10), null)] }, (app) => {
    const sub = (now) => fastTile.data(app.ctx, { now }).sub;
    assert.equal(sub(at(10, 21)), 'until 12:10', 'also before midnight: less than a day away');
    assert.equal(sub(at(11, 12, 9)), 'until 12:10');
    assert.equal(sub(at(11, 12, 10)), 'of 16 h');
    assert.equal(sub(at(12, 9)), 'When did it end?');
  });
});

test('eaten during a fast: the first food above 5 kcal, not the dinner logged just after the start', () => {
  const run = [fast(at(10, 20), null)];
  const now = at(11, 13);
  assert.equal(ateDuringFast([food('a', at(10, 19), 600), food('b', at(10, 20, 30), 600), food('c', at(11, 8), 2)], run, now), null);
  assert.equal(ateDuringFast([food('d', at(11, 12, 45), 300), food('c', at(11, 12, 30), 300)], run, now), at(11, 12, 30));
  assert.equal(ateDuringFast([food('c', at(11, 12, 30), 300)], [fast(at(10, 20), at(11, 12))], now), null, 'no fast runs');
  assert.equal(ateDuringFast(null, [], now), null);
});

test('the Food page asks whether the fast ended, and ends it when the food was eaten', async (c) => {
  await onApp(c, { now: at(11, 13), fasts: [fast(at(10, 20), null)], foods: [food('a', at(11, 12, 30), 300)] }, async (app) => {
    const line = fastingLine(app.ctx, () => ateDuringFast(app.ctx.health.food.entries(), app.ctx.health.fasts.entries(), Date.now()));
    line.querySelector('button').click();
    await tick();
    assert.equal(app.ctx.health.fasts.entries()[0].end, at(11, 12, 30));
    assert.equal(typeof app.said[0].action.onClick, 'function', 'with Undo');
  });
  const page = read('js/ui/views/food.js');
  assert.match(page, /day === today \? ateDuringFast\(/);
  assert.match(page, /events: \[[^\]]*'fasts'\]/, 'the line goes as soon as the fast ended');
});

test('a timer forgotten for more than 36 hours is no goal reached: not in the bars, the streak, the health week', () => {
  const done = [7, 8, 9].map((d) => fast(at(d - 1, 20), at(d, 12)));
  const now = at(14, 18);
  const list = [...done, fast(at(9, 20), null)];
  assert.equal(fastDays(list, plan(), now, 7).at(-1).hours, null);
  assert.equal(fastStats(list, plan(), now).streak, 0);
  const row = healthWeek({ settings: { health: { fasting: plan() } }, logs: { fasts: list }, week: '2026-06-08', now }).find((r) => r.id === 'fasting');
  assert.equal(row.days.find((d) => d.key === '2026-06-14').state, 'none');
  assert.equal(fastStats(list, plan(), at(10, 13)).streak, 4, 'a fast that runs past its goal still counts');
});

// ---- B6 ------------------------------------------------------------------------------------------------------------

test('the last meal, one tap: it names its day, copies once, and is not there without one', async (c) => {
  const foods = [food('a', at(8, 12, 30), 400, 'lunch', 'Soup'), food('b', at(8, 12, 31), 158, 'lunch', 'Bread'), food('c', at(10, 19), 610, 'dinner', 'Rice')];
  await onApp(c, { now: at(11, 12, 45), foods }, async (app) => {
    const row = (meal) => againRow(app.ctx, { day: '2026-06-11', meal, fk: 'x', onCopied: () => app.said.push('copied') });
    assert.match(row('dinner').textContent, /^Yesterday again, 610 kcalRice$/);
    assert.match(row('lunch').textContent, /^Mon,? (8 Jun|Jun 8) again, 558 kcalSoup, Bread$/);
    assert.equal(row('snack'), null);
    const tap = row('lunch');
    tap.click();
    tap.click();
    await tick();
    const today = app.ctx.health.food.entries().filter((e) => e.at >= at(11));
    assert.deepEqual(today.map((e) => [e.name, e.at]), [['Soup', at(11, 12, 30)], ['Bread', at(11, 12, 31)]], 'a double tap copies once');
    assert.equal(app.said.at(-1), 'copied');
    await app.said[0].action.onClick();
    assert.equal(app.ctx.health.food.entries().length, 3, 'Undo');
  });
});

test('the add sheet offers it for an empty meal with nothing typed, above what is eaten often', () => {
  const sheets = read('js/ui/food-sheets.js');
  const draw = sheets.slice(sheets.indexOf('  const draw = () => {'), sheets.indexOf('  const askOnline = '));
  assert.ok(draw.indexOf('if (!q)') < draw.indexOf('!eaten.length && againRow('), 'only with nothing typed');
  assert.match(draw, /replaceChildren\(\.\.\.\[again,\n\s*often\.length > 0/);
});

// ---- B7 ------------------------------------------------------------------------------------------------------------

const save = (app) => app.sheets.at(-1).actions[0].click();

test('a weigh-in has Undo: a new one goes, a changed one comes back, the only one gives the profile its weight back', async (c) => {
  const old = { id: 'w1', at: at(9, 7), kg: 76 };
  await onApp(c, { now: at(10, 8), weights: [old] }, async (app) => {
    openWeighInSheet(app.ctx, {});
    typeInto(app.sheets[0].el.querySelectorAll('input')[2], '75.2');
    save(app);
    await tick();
    assert.equal(app.rec().entries.at(-1).kg, 75.2);
    await app.said[0].action.onClick();
    await tick();
    assert.deepEqual(app.rec().entries.map((e) => e.kg), [76]);
    openWeighInSheet(app.ctx, { entry: app.rec().entries[0] });
    typeInto(app.sheets[1].el.querySelectorAll('input')[2], '67');
    save(app);
    await tick();
    assert.equal(app.rec().entries[0].kg, 67);
    await app.said[1].action.onClick();
    await tick();
    assert.equal(app.rec().entries[0].kg, 76);
  });
  c.mock.timers.reset();
  await onApp(c, { now: at(10, 8) }, async (app) => {
    openWeighInSheet(app.ctx, {});
    typeInto(app.sheets[0].el.querySelectorAll('input')[2], '92');
    save(app);
    await tick();
    await app.ctx.saveSettings({ profile: { weightKg: 92 } });   // what app.js does on 'weights'
    await app.said[0].action.onClick();
    await tick();
    assert.deepEqual([app.rec().entries.length, app.ctx.settings.profile.weightKg], [0, 75]);
  });
});

test('no weigh-in on a day to come', async (c) => {
  await onApp(c, { now: at(10, 8), weights: [{ id: 'w1', at: at(9, 7), kg: 76 }] }, async (app) => {
    openWeighInSheet(app.ctx, {});
    app.sheets[0].el.querySelectorAll('input')[0].value = '2027-06-10';
    save(app);
    await tick();
    assert.deepEqual([app.rec().entries.length, app.said.length, app.sheets[0].open], [1, 0, true]);
    assert.match(app.sheets[0].el.textContent, /still to come/);
  });
});

test('the weight tile: "2.3 kg to go" while the goal is ahead; the day without one, once reached and under 18', async (c) => {
  const goal = { kg: 74, by: 'rate', rateKg: 0.25, fromKg: 78, fromAt: at(-40) };
  const weights = [{ id: 'w1', at: at(9, 7), kg: 76.3 }];
  const sub = async (settings, list = weights) => {
    let got;
    c.mock.timers.reset();
    await onApp(c, { now: at(10, 8), weights: list, settings }, (app) => { got = weightTile.data(app.ctx, { now: Date.now() }).sub; });
    return got;
  };
  assert.equal(await sub({ goals: { weight: goal } }), '2.3 kg to go');
  assert.equal(await sub({}), 'Yesterday');
  assert.equal(await sub({ goals: { weight: goal } }, [{ id: 'w1', at: at(9, 7), kg: 73.5 }]), 'Yesterday', 'reached');
  assert.equal(await sub({ goals: { weight: goal }, profile: { birthDate: '2012-03-01' } }), 'Yesterday', 'under 18');
});

test('the goal sheet names no weight nobody gave, and its goal then starts at the first weigh-in', async (c) => {
  await onApp(c, { now: at(10, 8), settings: { profile: { birthDate: '2012-03-01' } } }, async (app) => {
    openWeightGoalSheet(app.ctx);
    const { el, actions } = app.sheets[0];
    assert.doesNotMatch(el.textContent, /You weigh|to lose/);
    assert.equal(el.querySelectorAll('input')[0].value, '');
    assert.equal(actions[0].disabled, true);
    assert.ok(el.textContent.indexOf('Under 18') < el.textContent.indexOf('Goal weight'), 'the note first');
  });
  c.mock.timers.reset();
  await onApp(c, { now: at(10, 8), settings: { profile: { weightKg: 82 } } }, (app) => {
    openWeightGoalSheet(app.ctx);
    assert.match(app.sheets[0].el.textContent, /You weigh 82\.0 kg now/, 'one given in the profile counts');
  });
  const goal = { kg: 70, by: 'rate', date: null, rateKg: 0.5, fromKg: null, fromAt: at(1) };
  const log2 = (...kg) => validateWeights({ entries: kg.map((v, i) => ({ id: `w${i}`, at: at(2 + i, 7), kg: v })) });
  assert.deepEqual([goalStatus(goal, log2(74), at(9)).progress, goalStatus(goal, log2(74, 72), at(9)).progress], [0, 0.5]);
  assert.equal(goalStatus(goal, log2(74, 69), at(9)).dir, 'reached', 'not a goal to gain');
});

test('the weight page works nothing out from a weight nobody gave', () => {
  const page = read('js/ui/views/weight.js');
  assert.match(page, /const kg = currentWeight\(rec, p\)\?\.kg \?\? null;/);
  assert.doesNotMatch(page, /p\.weightKg/);
});

test('the new words, in three languages', async () => {
  for (const lang of ['en', 'fr', 'de']) {
    const { STRINGS } = await import(`../js/i18n/${lang}.js`);
    assert.match(STRINGS['today.weight.left'], /\{left\}/, lang);
  }
});

// 4.17.0, what the last check asked for: the heart's line as one plain statement, the question about a fast with its time, no
// workout stopped early in "Against …", weeks beside the flame after an activity, the knob's small line.
// Every value here is made up. Run: node --test tests/b-polish-4-17-0.test.mjs
process.env.TZ = 'Europe/Paris';
import test from 'node:test';
import assert from 'node:assert/strict';

import { cleanFast } from '../js/core/fasting.js';
import { mergeSettings } from '../js/core/settings.js';
import { similarRide } from '../js/ride/compare.js';
import { hrTrendModel } from '../js/ride/hr-trend.js';
import { achievements, streak } from '../js/ride/insights.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';
import * as dom from '../js/ui/dom.js';
import { fastingLine, openAddSheet } from '../js/ui/food-sheets.js';
import { achievementCards, celebrationModel, compareModel } from '../js/ui/views/detail.js';
import { mountProgressCards } from '../js/ui/views/progress.js';
import { strengthAchCards, strengthCelebration } from '../js/ui/views/strength-detail.js';
import { fakeDocument, fakeEvents, tick } from './fakes/fake-dom.mjs';

const DAY = 86_400_000;
const NOW = new Date(2026, 11, 17, 18).getTime();
const ride = (id, startedAt, summary = {}, extra = {}) => ({ id, startedAt, source: 'bike', sources: { power: 'estimate', speed: 'bike' },
  summary: { movingSec: 1800, distanceM: 10_000, avgHr: 100, hrCoverage: 1, avgLevel: 6, avgPower: 100, kcal: 200, ...summary }, ...extra });

/** Runs `run` with a fake page at a moment; the page goes away afterwards. */
async function onPage(c, now, run) {
  const keep = Object.getOwnPropertyDescriptor(globalThis, 'document');
  globalThis.document = fakeDocument();
  c.mock.timers.enable({ apis: ['Date'], now });
  try {
    await run();
  } finally {
    c.mock.timers.reset();
    if (keep) Object.defineProperty(globalThis, 'document', keep);
    else delete globalThis.document;
  }
}

// ---- 1 the heart's line ----------------------------------------------------------------------------------------------

test('the number is the heartbeats\' own: 25 % more effort per heartbeat are 20 % fewer heartbeats', () => {
  const beats = (pct) => hrTrendModel([40, 35, 10, 3].map((d, i) => ({ startedAt: NOW - d * DAY, hrSec: 600, avgHr: 100,
    avgPower: i < 2 ? 100 : 100 + pct })), NOW).change.beats;
  assert.deepEqual([5, 25, 100, -5, -20].map(beats), [5, 20, 50, -5, -25]);
  assert.deepEqual([0.4, -0.4].map((pct) => Math.abs(beats(pct))), [0, 0]);
});

test('the line on Progress: fewer or more heartbeats for the same effort, none at 0 %', async (c) => {
  await onPage(c, NOW, async () => {
    const line = async (pct) => {
      const rides = [42, 35, 9, 2].map((d, i) => ride(`${pct}-${i}`, NOW - d * DAY));
      const root = dom.h('div');
      const off = mountProgressCards(root, { dom: { ...dom, longPress: () => () => {} }, router: { go() {} },
        charts: { ringSvg: () => ({ el: dom.h('i'), update() {} }) }, settings: { goals: { weeklyMinutes: 150, strengthDays: 2 } },
        db: { streams: { get: async (id) => ({ hr: Array(300).fill(100), power: Array(300).fill(/-[01]$/.test(id) ? 100 : 100 + pct) }) } },
      }, { records: rides });
      assert.equal(root.querySelector('.hrline')?.disabled, true, 'its place is kept while the rides are read');
      await tick();
      const el = root.querySelector('.hrline');
      off?.();
      assert.equal(el?.getAttribute('aria-label') ?? null, null, 'a screen reader reads the words themselves');
      return el?.textContent.replace(/\s/g, ' ') ?? null;
    };
    assert.equal(await line(5), '5 % fewer heartbeats for the same effort');
    assert.equal(await line(1), '1 % fewer heartbeats for the same effort');
    assert.equal(await line(-5), '5 % more heartbeats for the same effort');
    assert.equal(await line(0.4), null);
    assert.equal(await line(-0.4), null);
  });
  for (const d of [EN, FR, DE]) {
    for (const k of ['fewer', 'more']) assert.match(d[`prog.hr.line.${k}`], /^\{n\}\s% /, 'a plain number, without a sign');
  }
});

// ---- 2 the question about a fast ----------------------------------------------------------------------------------------

const at = (d, h = 0, m = 0) => new Date(2026, 5, d, h, m).getTime();
const since = (ms) => cleanFast({ id: 'f', at: ms, end: null, goalH: 16 });
const food = (id, when, kcal = 300, meal = 'snack') => ({ id, at: when, meal, name: id, amount: 100, unit: 'g', src: 'quick', ref: null, n: { kcal } });
const clock = (h, m = 0) => `(${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}|${h % 12 || 12}:${String(m).padStart(2, '0')}\\s[AP]M)`;

/** The app with a running fast and what was eaten: ctx, the messages said, the sheets opened. */
function eating(fast, foods) {
  const events = fakeEvents();
  const log = (type, list) => {
    let all = list;
    const set = (next) => { all = [...next].sort((a, b) => a.at - b.at); events.emit(type); };
    return { entries: () => all, find: (id) => all.find((e) => e.id === id) ?? null, update: async (fn) => set(fn(all)),
      put: async (e) => { const x = { ...e, id: e.id ?? `n${all.length}` }; set([...all.filter((y) => y.id !== x.id), x]); return x; },
      remove: async (id) => { const x = all.find((e) => e.id === id) ?? null; set(all.filter((e) => e.id !== id)); return x; } };
  };
  const said = [];
  const sheets = [];
  const ctx = { settings: mergeSettings({}), events, router: { go() {} }, db: { kv: { get: async () => null, put: async () => {}, set: async () => {} } },
    health: { fasts: log('fasts', fast ? [fast] : []), food: log('food', foods), myfoods: log('myfoods', []) },
    ui: { toast: (text, o) => said.push({ text, ...o }), sheet: (el, o) => { sheets.push(el); return () => o.onClose?.(); } } };
  return { ctx, said, sheets, end: () => ctx.health.fasts.entries()[0].end };
}

test('the Food page names the time the fast would end at, and a tap ends it there; Undo brings it back', async (c) => {
  await onPage(c, at(11, 8), async () => {
    const ate = at(10, 23, 30);
    const app = eating(since(at(10, 20)), [food('Chips', ate)]);
    const line = fastingLine(app.ctx, ate);
    assert.match(line.querySelector('span').textContent, new RegExp(`^Food at ${clock(23, 30)}\\. Did your fast end then\\?$`));
    assert.equal(line.querySelector('button').textContent, 'End it');
    line.querySelector('button').click();
    await tick();
    assert.equal(app.end(), ate);
    await app.said[0].action.onClick();
    assert.equal(app.end(), null);
  });
  // longer ago than a day the hour alone would mean today's
  for (const [now, day] of [[at(11, 12, 29), ''], [at(11, 12, 30), ' yesterday'], [at(12, 9), ' Wed,? (10 Jun|Jun 10)']]) {
    await onPage(c, now, () => {
      const line = fastingLine(eating(since(at(9, 20)), []).ctx, at(10, 12, 30));
      assert.match(line.textContent, new RegExp(`^Food${day} at ${clock(12, 30)}\\.`));
    });
  }
});

test('the add sheet asks "now?" only when it ends the fast now; else it names the time as the page does', async (c) => {
  await onPage(c, at(11, 12, 30), async () => {
    const app = eating(since(at(10, 20)), [food('Rice', at(10, 12, 30), 500, 'lunch')]);
    const close = openAddSheet(app.ctx);
    const sheet = app.sheets[0];
    const said = () => sheet.querySelector('.food-fast')?.querySelector('span').textContent ?? null;
    const names = (h, m = 0) => assert.match(said(), new RegExp(`^Food at ${clock(h, m)}\\. Did your fast end then\\?$`));
    const meal = (i) => sheet.querySelectorAll('.seg__btn')[i].click();
    assert.equal(said(), 'You are fasting. End the fast now?');
    meal(0);
    names(8);   // breakfast: its usual hour
    meal(1);
    assert.equal(said(), 'You are fasting. End the fast now?');
    // ten minutes later it still is now
    c.mock.timers.setTime(at(11, 12, 40));
    sheet.querySelector('[data-fk="food-fast-end"]').click();
    await tick();
    assert.equal(app.end(), at(11, 12, 40));
    assert.equal(said(), null, 'the question is answered');
    await app.said[0].action.onClick();
    assert.equal(said(), 'You are fasting. End the fast now?', 'after Undo it is asked again');
    // what was eaten first counts, also when more follows
    await app.ctx.health.food.put(food('Soup', at(11, 12, 40), 300, 'lunch'));
    c.mock.timers.setTime(at(11, 12, 55));
    await app.ctx.health.food.put(food('Cake', at(11, 12, 55), 300, 'lunch'));
    names(12, 40);
    sheet.querySelector('[data-fk="food-fast-end"]').click();
    await tick();
    assert.equal(app.end(), at(11, 12, 40));
    close();
  });
});

test('the add sheet: coffee ends no fast, a meal before its start neither, and another day asks nothing about today', async (c) => {
  await onPage(c, at(11, 18, 30), () => {
    const app = eating(since(at(11, 14)), [food('Coffee', at(11, 16), 2)]);
    const close = openAddSheet(app.ctx);
    const line = () => app.sheets[0].querySelector('.food-fast');
    assert.equal(line().querySelector('span').textContent, 'You are fasting. End the fast now?');
    app.sheets[0].querySelectorAll('.seg__btn')[1].click();   // lunch at 12:30, the fast began at 14:00
    assert.equal(line(), null);
    close();
    const other = eating(since(at(10, 20)), [food('Soup', at(11, 12, 30))]);
    const closeOther = openAddSheet(other.ctx, { day: '2026-06-10', meal: 'lunch' });
    assert.equal(other.sheets[0].querySelector('.food-fast'), null);
    closeOther();
  });
});

test('both questions in three languages, with the time and, when it needs one, the day', () => {
  for (const d of [EN, FR, DE]) {
    assert.match(d['food.fast.at'], /^[^.?]*\[ \{day\}\] [^.?]*\{time\}\. [^.?]+\?$/);
    assert.match(d['food.fast.line'], /\?$/);
  }
});

// ---- 3 and 5 against the last ride like this ---------------------------------------------------------------------------------

const workout = { goal: { type: 'workout', workout: { id: 'pyramid' } } };
const min = (n) => ({ movingSec: n * 60 });

test('a workout stopped early and a full one are never compared: the next older one, or no card', () => {
  const me = ride('me', NOW, min(30), workout);
  const stopped = ride('stopped', NOW - 2 * DAY, min(11), workout);
  const full = ride('full', NOW - 9 * DAY, min(31), workout);
  assert.equal(similarRide(me, [stopped, full, me]).id, 'full');
  assert.equal(compareModel(me, [stopped, me], { now: NOW }), null, 'no partner, no card');
  assert.equal(compareModel(stopped, [stopped, full, me], { now: NOW }), null, 'nor the stopped one with the full one');
  assert.equal(similarRide(ride('again', NOW, min(12), workout), [stopped, full]).id, 'stopped', 'two of about the same length');
  const taken = (movingSec) => similarRide(me, [ride('x', NOW - DAY, { movingSec }, workout)]) !== null;
  assert.deepEqual([1439, 1440, 2160, 2161].map(taken), [false, true, true, false], 'within 20 %');
});

test('the knob\'s small line says which number belongs to which day', () => {
  const m = compareModel(ride('me', NOW, { avgLevel: 7 }), [ride('old', NOW - 9 * DAY, { avgLevel: 4 })], { now: NOW });
  assert.equal(m.knob, 'Knob 7, that day 4');
  assert.deepEqual([FR, DE].map((d) => d['sum.cmp.knob']), ['Molette {now}, ce jour-là {then}', 'Regler {now}, damals {then}']);
});

// ---- 4 the flame after an activity -----------------------------------------------------------------------------------------------

const inRow = (key, value, best) => ({ type: 'streak', key, value, prev: value - 1, delta: 1, rank: null, best });
const lift = (list) => ({ id: 's', kind: 'strength', source: 'timer', startedAt: NOW, strength: { v: 1, workout: { id: 'st-core-10' },
  sets: [{ ex: 'plank', mode: 'time', sec: 30, status: 'skipped' }] }, summary: { movingSec: 600, workSec: 400 }, achievements: list });

test('after a ride and after a workout the flame counts weeks; days in a row only as the longest so far', () => {
  for (const [cards, header, done] of [[achievementCards, celebrationModel, (list) => ride('r', NOW, {}, { achievements: list })],
    [strengthAchCards, strengthCelebration, lift]]) {
    const shown = (...list) => [cards(done(list)).map((x) => `${x.v}, ${x.d}`), header(done(list), { plainTitle: 'Nice.' }).title];
    assert.deepEqual(shown(inRow('days', 3, 5)), [[], 'Nice.']);
    assert.deepEqual(shown(inRow('weeks', 4, 11)), [['4 weeks, Best: 11 weeks'], '4 weeks in a row']);
    assert.deepEqual(shown(inRow('days', 3, 5), inRow('weeks', 4, 4)), [['4 weeks, Best: 4 weeks'], '4 weeks in a row']);
    assert.deepEqual(shown(inRow('days', 7, 7)), [['7 days, Best: 7 days'], '7 days in a row'], 'a record is celebrated as before');
  }
});

test('its weeks are the ones Today shows; three days in a row after five say nothing', () => {
  const settings = { goals: { weeklyMinutes: 150 } };
  const hour = (d) => ride(`d${d}`, NOW - d * DAY, { movingSec: 3600 });
  // five days in a row in the week of 23 November, three in each of the two weeks after it and in this one
  const before = [24, 23, 22, 21, 20, 17, 16, 15, 10, 9, 8, 2, 1].map(hour);
  const last = hour(0);
  last.achievements = achievements(last, before, settings);
  assert.deepEqual(last.achievements.filter((a) => a.type === 'streak').map((a) => [a.key, a.value, a.best]), [['days', 3, 5], ['weeks', 4, 4]]);
  const weeks = streak([...before, last], NOW, settings.goals).weeks;
  assert.deepEqual(achievementCards(last).filter((x) => x.icon === 'flame').map((x) => x.v), [`${weeks} weeks`]);
});

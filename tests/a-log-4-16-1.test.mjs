// 4.16.1, logging without anything in the way: the Undo message above an open sheet, number fields (type, tick), the food
// search with the Android app's keyboard, and a weight goal that stays reached.
// Run: node --test tests/a-log-4-16-1.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { weightGap } from '../js/core/food-goal.js';
import { mergeSettings } from '../js/core/settings.js';
import { startAnswers } from '../js/core/setup.js';
import { goalStatus, projectedDate, validateWeights } from '../js/core/weight.js';
import * as dom from '../js/ui/dom.js';
import { numberField } from '../js/ui/controls.js';
import { rangeGuard } from '../js/ui/weight-sheets.js';
import { fakeDocument, tick, typeInto } from './fakes/fake-dom.mjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const NOW = new Date(2026, 11, 17, 8).getTime();
const DAY = 86_400_000;
const weighed = (kg, daysAgo = 0) => validateWeights({ entries: [{ id: 'a', at: NOW - daysAgo * DAY, kg }] });

/** Run with a fake page. */
async function onPage(fn) {
  const keep = Object.getOwnPropertyDescriptor(globalThis, 'document');
  globalThis.document = fakeDocument();
  try {
    await fn();
  } finally {
    if (keep) Object.defineProperty(globalThis, 'document', keep);
    else delete globalThis.document;
  }
}

// ---- A2 ------------------------------------------------------------------------------------------------------------

test('a toast stands at the top while a sheet is open, at the bottom over the search; an interval alert keeps its place', () => {
  const css = read('css/app.css');
  assert.match(css, /\nhtml:has\(#overlay-root > \.sheet--find:not\(\.is-closing\)\) \.toast-root:not\(:has\(> \.alert-banner\)\) \{\n  top: auto; bottom: calc\(max\(var\(--kb-lift, 0px\), var\(--safe-bottom\)\) \+ 8px\); \}/);
  assert.match(css, /\nhtml:has\(#overlay-root > \.sheet:not\(\.is-closing, \.sheet--find\)\) \.toast-root:not\(:has\(> \.alert-banner\)\) \{ top: calc\(var\(--safe-top\) \+ 8px\); bottom: auto; \}/);
});

// ---- A3 ------------------------------------------------------------------------------------------------------------

test('a number field selects its number on focus and at the first tap, not at the second', () => onPage(async () => {
  const f = numberField({ label: 'Weight', value: 76.3, limits: { min: 30, max: 250 }, decimals: 1 });
  let selected = 0;
  f.input.select = () => { selected += 1; };
  f.input.fire('focus');
  assert.equal(selected, 1);
  f.input.fire('click');
  await tick();
  assert.equal(selected, 2, 'the tap that calls the keyboard keeps the selection');
  f.input.fire('click');
  await tick();
  assert.equal(selected, 2, 'the next one sets the cursor');
  f.input.fire('focus');
  typeInto(f.input, '75,9');
  f.input.fire('click');
  await tick();
  assert.equal(selected, 3, 'what was just typed is not selected by a tap');
}));

test('the tick saves after the range check, and rangeGuard stops the first save of a typo', () => onPage(() => {
  const guard = rangeGuard();
  const saved = [];
  const f = numberField({ label: 'Weight', value: 76, limits: { min: 30, max: 250 }, decimals: 1, onMessage: guard.watch('kg'),
    onEnter: () => { if (!guard.stop()) saved.push(f.input.value); } });
  typeInto(f.input, '784');
  f.input.fire('keydown', { key: 'Enter' });
  assert.deepEqual([f.input.value, saved], ['250', []], 'shown first');
  f.input.fire('keydown', { key: 'Enter', repeat: true });
  assert.deepEqual(saved, [], 'a key held down does not save it');
  f.input.fire('keydown', { key: 'Enter' });
  assert.deepEqual(saved, ['250'], 'a second, deliberate tick keeps it');
}));

test('the weigh-in, the drink and quick calories save with the tick, each behind rangeGuard', () => {
  assert.equal(read('js/ui/weight-sheets.js').match(/onEnter: \(\) => save\.click\(\)/g)?.length, 2, 'weight and waist');
  assert.match(read('js/ui/water-sheets.js'), /onMessage: guard\.watch\('ml'\), onEnter: \(\) => save\.click\(\)/);
  const food = read('js/ui/food-sheets.js');
  assert.match(food, /onMessage: guard\.watch\('kcal'\), onEnter: \(\) => save\(\)/);
  assert.match(food, /if \(busy \|\| guard\.stop\(\)\) return;/);
});

test('a number field writes the decimal sign of the language', () => {
  const src = read('js/ui/controls.js');
  const field = src.slice(src.indexOf('export function numberField'), src.indexOf('* Debounced call'));
  assert.match(field, /const shown = \(v\) => decimal\(stepperText\(v, decimals\)\);/);
  assert.equal(field.match(/stepperText\(/g).length, 1, 'the start value, a limited one and set() all go through shown()');
});

// ---- A4 ------------------------------------------------------------------------------------------------------------

test('keyboardRoom: the app\'s page that got shorter has a keyboard and nothing to lift', () => {
  const none = { lift: 0, room: null };
  assert.deepEqual(dom.keyboardRoom({ page: 440, seen: 440, before: 648 }), { lift: 0, room: 440 });
  assert.deepEqual(dom.keyboardRoom({ page: 592, seen: 592, before: 648 }), none, 'a bar, not a keyboard');
  assert.deepEqual(dom.keyboardRoom({ page: 170, seen: 170, before: 320 }), none, 'on its side: no room for a sheet');
  assert.deepEqual(dom.keyboardRoom({ page: 660, seen: 400, before: 660 }), { lift: 260, room: 400 }, 'Chrome as before');
});

test('pageHeights: only a page that gets shorter while one types remembers its full height', () => {
  const run = (...steps) => steps.reduce((was, [width, height, typing]) => dom.pageHeights(was, { width, height, typing }), null);
  assert.equal(run([320, 648, false], [320, 560, true], [320, 440, true]).full, 648, 'a keyboard, in steps');
  assert.equal(run([320, 648, false], [320, 440, true], [320, 440, false]).full, 648, 'the focus goes to a button while it is open');
  assert.equal(run([320, 648, false], [320, 330, false], [320, 330, true]).full, 330, 'a split screen, then a field');
  assert.equal(run([320, 648, false], [648, 320, true]).full, 320, 'a turned phone');
  assert.equal(run([320, 330, false], [320, 648, true]).full, 648, 'the height comes back');
});

test('after an added food the next word takes the old one\'s place', () => {
  const src = read('js/ui/food-sheets.js');
  assert.match(src, /lastAt = x\.at;\n    wordUsed = true;/);
  assert.match(src, /if \(wordUsed\) search\.select\(\);/);
  assert.match(src, /search\.addEventListener\('focus', nextWord\);/);
  assert.match(src, /search\.addEventListener\('input', \(\) => \{\n    wordUsed = false;/, 'typing goes on as it is');
});

// ---- A12 -----------------------------------------------------------------------------------------------------------

const LOSE = { kg: 80, by: 'rate', date: null, rateKg: 0.5, fromKg: 86, fromAt: NOW - 90 * DAY };
const GAIN = { ...LOSE, kg: 72, rateKg: 0.25, fromKg: 66 };

test('a goal that was passed is reached, to lose and to gain', () => {
  for (const [goal, kg] of [[LOSE, 79.5], [GAIN, 72.6]]) {
    const st = goalStatus(goal, weighed(kg), NOW);
    assert.deepEqual([st.dir, st.progress, st.perWeek, st.byAt, st.kcalPerDay, st.late, st.tooFast], ['reached', 1, null, null, null, false, false]);
    assert.deepEqual(weightGap(mergeSettings({ goals: { weight: goal } }), weighed(kg), NOW), { kcal: 0, dir: 'reached', why: null });
  }
  assert.equal(goalStatus({ ...LOSE, by: 'date', rateKg: null, date: '2026-01-01' }, weighed(79), NOW).late, false, 'nor is its date missed');
  assert.equal(goalStatus(LOSE, weighed(81), NOW).dir, 'lose', 'on the way');
  assert.equal(goalStatus(GAIN, weighed(70), NOW).dir, 'gain');
});

test('a goal without a start, or set where one was, goes both ways as before', () => {
  for (const fromKg of [null, 80, 80.05]) {
    assert.equal(goalStatus({ ...LOSE, fromKg }, weighed(79), NOW).dir, 'gain');
    assert.equal(goalStatus({ ...LOSE, fromKg }, weighed(81), NOW).dir, 'lose');
  }
});

test('a goal set on a wrong weight goes by the weigh-in that shows it', () => {
  const log = (...list) => validateWeights({ entries: list.map(([daysAgo, kg], i) => ({ id: `w${i}`, at: NOW - daysAgo * DAY, kg })) });
  const at = (goal, rec) => { const st = goalStatus(goal, rec, NOW); return [st.dir, Math.round(st.leftKg * 10) / 10, st.fromKg]; };
  const old = { ...GAIN, kg: 75, fromKg: 72, fromAt: NOW - DAY };
  assert.deepEqual(at(old, log([60, 72], [0, 80])), ['lose', 5, 80], 'set on an old weigh-in');
  assert.deepEqual(at(old, log([0, 80])), ['lose', 5, 80], 'set on the weight of the profile');
  assert.deepEqual(at(old, log([60, 72], [0.5, 80], [0, 78])), ['lose', 3, 80], 'and on the way down');
  assert.ok(weightGap(mergeSettings({ goals: { weight: old } }), log([60, 72], [0, 80]), NOW).kcal < 0, 'the calorie goal too');
  assert.deepEqual(at({ ...GAIN, kg: 70, fromKg: 56, fromAt: NOW - DAY }, log([1, 76])), ['lose', 6, 76], 'a typo put right later');
  assert.deepEqual(at({ ...LOSE, fromKg: 80.5, fromAt: NOW - 2 * DAY }, log([2, 80.5], [0, 79.5])), ['reached', 0.5, 80.5], 'a real last step');
  assert.deepEqual(at(LOSE, log([90, 86], [0, 79.5])), ['reached', 0.5, 86], 'nobody weighed in between');
});

test('the setup asks nobody to gain back what they lost past their goal', () => {
  const goals = (goal, kg) => startAnswers({ settings: mergeSettings({ goals: { weight: goal } }), weights: weighed(kg), now: NOW }).goals;
  assert.deepEqual(goals(LOSE, 78), []);
  assert.deepEqual(goals(LOSE, 84), ['lose']);
  assert.deepEqual(goals(LOSE, 80.4), [], 'half a kilo is close enough');
  assert.deepEqual(goals(GAIN, 74), []);
  assert.deepEqual(goals(GAIN, 68), ['gain']);
});

test('the projected day: the trend past the goal is there, a day that is over is none', () => {
  const pace = { perDay: -0.07, kg: 79.8, at: NOW };
  assert.deepEqual(projectedDate(pace, 80, NOW, 'lose'), { reached: true });
  assert.equal(projectedDate(pace, 80, NOW), null, 'without a direction as before');
  assert.deepEqual(projectedDate({ perDay: 0.05, kg: 72.2, at: NOW }, 72, NOW, 'gain'), { reached: true });
  assert.deepEqual(projectedDate({ perDay: -0.1, kg: 80.2, at: NOW - 20 * DAY }, 80, NOW, 'lose'), { passed: true });
  assert.ok(projectedDate({ perDay: -0.1, kg: 80.2, at: NOW }, 80, NOW, 'lose').at > NOW);
  assert.match(read('js/ui/views/weight.js'), /projectedDate\(pace, goal\.kg, m\.now, st\.dir\);[\s\S]{0,500}else if \(pace && !proj\) text = t\('wgt\.goal\.projAway'\)/);
});

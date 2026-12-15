// The reminders beside the trackers' own (docs/reminders.md): 30 minutes before a fast starts, the eating window's
// opening, a forgotten fast, the fast's timer, a streak about to end, the week's summary; the buttons the page does
// (reminder-actions.js); the app's quiet hours and Later (cleanPrefs, remind.prefs). Made-up times only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { at, fakeApp, phoneOf, rider } from './fakes/fake-phone.mjs';
import { LATER_CHOICES, NEEDS, PHONE_REMINDERS, cleanPrefs, phoneReminder } from '../js/ui/phone-reminders.js';
import { ACTION_LOGS, applyAction, applyActions } from '../js/ui/reminder-actions.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const KOTLIN = 'android/app/src/main/java/io/github/didierduval/momentum/';
const HOUR = 3_600_000;
const NOW = at(14, 10);   // a Monday, 10:00
const FAST = { plan: '16:8', eatUntil: '20:00', days: ['MO', 'TU'], noted: true };
const RUN = { id: 'f1', at: at(13, 20), end: null, goalH: 16 };
const ride = (startedAt, min = 30) => ({ id: `r${startedAt}`, startedAt, source: 'bike', summary: { movingSec: min * 60, distanceM: 9000 } });
const BUTTONS = { actions: true };

test('the new names are there; only the timer needs an app that has it', () => {
  for (const name of ['fast-soon', 'fast-forgot', 'fast-timer', 'streak', 'week']) assert.ok(PHONE_REMINDERS.includes(name), name);
  assert.deepEqual(NEEDS, { 'fast-timer': 'fastTimer' });
  assert.match(read(`${KOTLIN}Phone.kt`), /"remindActions", "fastTimer"/, 'the app says it has them (hello)');
});

test('the fast: a heads-up 30 minutes before it starts, the evening before when that is over midnight', async () => {
  const soon = async (eatUntil) => phoneReminder('fast-soon', await rider({ health: { fasting: { ...FAST, eatUntil } } }), { now: NOW });
  const evening = await soon('20:00');
  assert.deepEqual(evening.slots, [{ time: '19:30', days: ['MO', 'SU'], until: null, quiet: 0 }], 'the same evenings as the start');
  assert.equal(evening.title, 'Last meal: the fast starts at 20:00');
  assert.deepEqual((await soon('00:15')).slots[0], { time: '23:45', days: ['MO', 'SU'], until: null, quiet: 0 },
    'starts Monday and Tuesday at 00:15: the heads-up rings Sunday and Monday evening');
  assert.deepEqual((await soon('00:30')).slots[0].days, ['MO', 'TU'], '00:00 is still the same day');
  const running = await rider({ health: { fasting: FAST }, logs: { fasts: [RUN] } });
  assert.equal(phoneReminder('fast-soon', running, { now: NOW }).slots[0].quiet, RUN.at + 16 * HOUR, 'quiet while a fast runs');
});

test('the fast: the eating window opens, End the fast, a forgotten timer, the timer itself', async () => {
  const none = await rider({ health: { fasting: FAST } });
  const running = await rider({ health: { fasting: FAST }, logs: { fasts: [RUN] } });
  const goal = RUN.at + 16 * HOUR;

  const end = phoneReminder('fast-end', running, { now: NOW, can: BUTTONS });
  assert.deepEqual([end.at, end.actions], [goal, [{ label: 'End the fast', hash: '#/fasting?end=1' }]]);
  assert.equal(phoneReminder('fast-end', running, { now: NOW }).actions, undefined, 'an app without buttons gets none');
  const ended = await rider({ health: { fasting: FAST }, logs: { fasts: [{ ...RUN, end: at(14, 9) }] } });
  assert.equal(phoneReminder('fast-end', ended, { now: NOW }).slots[0].quiet, at(15, 0), 'not again on the day a fast ended');

  const forgot = phoneReminder('fast-forgot', running, { now: NOW });
  assert.deepEqual([forgot.at, forgot.hash, forgot.title], [RUN.at + 36 * HOUR, '#/fasting?end=1', 'Is your fast still running?']);
  assert.equal(forgot.text, 'Your timer has run for 36 hours. Tap to say when you ate.');
  assert.equal(phoneReminder('fast-forgot', none, { now: NOW }).at, null);

  const timer = phoneReminder('fast-timer', running, { now: NOW, can: BUTTONS });
  assert.deepEqual([timer.timer, timer.text, timer.actions?.[0]?.hash], [{ since: RUN.at }, 'Goal at 12:00', '#/fasting?end=1']);
  const idle = phoneReminder('fast-timer', none, { now: NOW, can: BUTTONS });
  assert.deepEqual([idle.timer, idle.slots, idle.at, idle.actions], [null, [], null, undefined], 'no fast: nothing to show');
});

test('the streak: at 19:00 on the day it needs, nothing without one; the week on Sunday at 18:00', async () => {
  const ctx = await rider({ goals: { weeklyMinutes: 60 } });
  assert.deepEqual(phoneReminder('streak', ctx, { now: NOW, records: [] }).slots, [], 'no streak, no reminder');
  const yesterday = phoneReminder('streak', ctx, { now: NOW, records: [ride(at(13, 18))] });
  assert.deepEqual(yesterday.slots, [{ time: '19:00', days: ['MO'], until: '2026-12-14', quiet: 0 }], 'today, once');
  assert.deepEqual([yesterday.title, yesterday.text], ['1-day streak', 'Ride or work out today to make it 2']);
  const today = phoneReminder('streak', ctx, { now: NOW, records: [ride(at(13, 18)), ride(at(14, 8))] });
  assert.deepEqual(today.slots, [{ time: '19:00', days: ['TU'], until: '2026-12-15', quiet: 0 }], 'today counts: tomorrow');

  const week = phoneReminder('week', ctx, { now: NOW, records: [ride(at(14, 8))] });
  assert.deepEqual(week.slots, [{ time: '18:00', days: ['SU'], until: '2026-12-20', quiet: 0 }]);
  assert.equal(week.text, '30 of 60 min so far. 30 min to go today.');
  assert.equal(phoneReminder('week', ctx, { now: at(14, 10), records: [ride(at(14, 8), 60)] }).text, '60 of 60 min: goal reached. Well done!');
  assert.equal(phoneReminder('week', ctx, { now: at(20, 17), records: [] }).slots[0].until, '2026-12-20', 'Sunday before 18:00');
  assert.equal(phoneReminder('week', ctx, { now: at(20, 19), records: [] }).slots[0].until, '2026-12-27', 'after it: next week');
});

test('buttons: Add a glass on water, Taken on the vitamins, only in an app that shows them', async () => {
  const ctx = await rider({ health: { water: { remind: { from: '09:00', to: '19:00', every: 120 } } },
    logs: { supplements: [{ id: 'a', at: at(1), name: 'x', dose: 1, unit: 'tablet', times: ['08:00'] }] } });
  const [glass] = phoneReminder('water', ctx, { now: NOW, can: BUTTONS }).actions;
  assert.equal(glass.id, 'water.add');
  assert.ok(glass.value > 0 && /^Add /.test(glass.label), glass.label);
  assert.deepEqual(phoneReminder('supplements', ctx, { now: NOW, can: BUTTONS }).actions, [{ id: 'supp.done', label: 'Taken' }]);
  assert.equal(phoneReminder('water', ctx, { now: NOW }).actions, undefined);
  assert.deepEqual(Object.keys(ACTION_LOGS), ['water.add', 'supp.done']);
});

test('a tap the app kept is done through the logs’ own stores, once', async () => {
  const sup = { id: 'a', at: at(1), name: 'x', dose: 1, unit: 'tablet', times: ['08:00', '20:00'] };
  const ctx = await rider({ logs: { supplements: [sup] } });
  assert.equal(await applyAction(ctx, { id: 'water.add', at: at(14, 9, 30), value: 250 }), '250 ml added from a reminder');
  assert.deepEqual(ctx.health.water.entries().map((e) => [e.at, e.ml, e.drink]), [[at(14, 9, 30), 250, 'water']]);
  assert.equal(await applyAction(ctx, { id: 'water.add', at: NOW, value: 0 }), null, 'a value out of range does nothing');

  // quiet hours moved the 08:00 reminder; Taken stands for 08:00, the time it was due
  assert.equal(await applyAction(ctx, { id: 'supp.done', at: at(14, 9), due: at(14, 8) }), 'Vitamins taken from a reminder: 1');
  assert.deepEqual(ctx.health.doses.entries().map((d) => [d.sid, d.day, d.time, d.skipped]), [['a', '2026-12-14', '08:00', false]]);
  assert.equal(await applyAction(ctx, { id: 'supp.done', at: at(14, 9, 5), due: at(14, 8) }), null, 'taken already');
  assert.equal(ctx.health.doses.entries().length, 1);
});

test('the kept taps: done ones go, one whose log is not read yet waits', async () => {
  const kept = [{ seq: 1, id: 'water.add', at: at(14, 9), value: 300 }, { seq: 2, id: 'gone.away', at: at(14, 9) }];
  const phoneWith = (items) => {
    const done = [];
    return { done, takeActions: async () => ({ items }), doneActions: async (seqs) => { done.push(...seqs); } };
  };
  const unread = await rider({ unread: true });
  const p1 = phoneWith(kept);
  assert.equal(await applyActions(unread, p1), true, 'the water log is not read: it waits');
  assert.deepEqual(p1.done, [2], 'a button the page does not know is dropped');
  const ctx = await rider();
  const p2 = phoneWith(kept.slice(0, 1));
  assert.equal(await applyActions(ctx, p2), false);
  assert.deepEqual([p2.done, ctx.health.water.entries().length], [[1], 1]);
});

test('quiet hours and Later: what the app keeps, and the page asks for its word in the page’s language', async (t) => {
  assert.deepEqual(cleanPrefs(null), { quiet: null, later: 30, laterLabel: '' });
  assert.deepEqual(cleanPrefs({ quiet: { from: '22:00', to: '07:00' }, later: 10, laterLabel: 'Later' }),
    { quiet: { from: '22:00', to: '07:00' }, later: 10, laterLabel: 'Later' });
  assert.equal(cleanPrefs({ quiet: { from: '22:00', to: '22:00' } }).quiet, null, 'no hours between them');
  assert.equal(cleanPrefs({ quiet: { from: '7:00', to: '22:00' } }).quiet, null);
  assert.equal(cleanPrefs({ later: 15 }).later, 30, 'only the choices');
  assert.deepEqual(LATER_CHOICES, [0, 10, 30, 60]);

  const app = fakeApp([], ['remind', 'reminders', 'remindActions', 'fastTimer']);
  let prefs = { quiet: null, later: 30, laterLabel: '' };
  const call = app.call;
  app.call = async (op, args) => {
    if (op === 'remind.prefs') prefs = { quiet: args.quiet, later: args.later, laterLabel: args.laterLabel };
    if (op === 'remind.actions') return { items: [] };
    const answer = await call(op === 'remind.prefs' ? 'remind.list' : op, args);
    if (op === 'remind.prefs') app.calls.push({ op, args });
    return answer?.items ? { ...answer, prefs } : answer;
  };
  const ctx = await rider();
  await phoneOf(t, ctx, app, NOW);
  assert.deepEqual(prefs, { quiet: null, later: 30, laterLabel: 'Later' }, 'Later’s word, sent once');
  assert.deepEqual(ctx.phone.reminders.prefs(), prefs);
  await ctx.phone.reminders.setPrefs({ quiet: { from: '22:30', to: '06:45' } });
  assert.deepEqual(prefs, { quiet: { from: '22:30', to: '06:45' }, later: 30, laterLabel: 'Later' });
  await ctx.phone.reminders.setPrefs({ later: 0 });
  assert.deepEqual([prefs.quiet?.from, prefs.later], ['22:30', 0], 'one change keeps the other');
  assert.equal(app.calls.filter((c) => c.op === 'remind.prefs').length, 3);
});

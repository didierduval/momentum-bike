// 4.17.1 with the Android app 1.8.1 (ARCHITECTURE §11.7): what the page sends so that a dose taken last night does not ring
// this morning, that a height still to be measured keeps its notification, that a tap on the Up next widget opens the
// planned thing itself (a ride: the Bike page with it chosen) and that a running fast's line turns over at its goal; and
// the Android side kept in step. The app's own rules run off the phone (RemindTimesTest, GlanceModelTest).
// Invented data only. Run: node --test tests/c-phone-4-17-1.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { at, fakeApp, phoneOf, rider, settle } from './fakes/fake-phone.mjs';
import * as app from '../js/app.js';
import { remindMoments } from '../js/core/height.js';
import { READY_OUTDOOR } from '../js/core/outdoor-workouts.js';
import { STRENGTH_LIBRARY } from '../js/core/strength-library.js';
import { LIBRARY_IDS } from '../js/core/workouts.js';
import { glancePayload } from '../js/ui/glance.js';
import { phoneReminder } from '../js/ui/phone-reminders.js';
import { addressOfItem, chooseRideOf } from '../js/ui/up-next.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const KT = 'android/app/src/main/java/io/github/didierduval/momentum/';
const HOUR = 3_600_000;

// ---- the reminders ------------------------------------------------------------------------------------------------------

const SUP = { id: 's1', at: at(1), name: 'Made up', dose: 1, unit: 'tablet', times: ['08:00', '22:00'] };
const dose = (day, time) => ({ id: `${day}-${time}`, sid: 's1', day, time, skipped: false, at: at(Number(day.slice(8)), Number(time.slice(0, 2)), 5) });
const quietOf = (ctx, now) => Object.fromEntries(phoneReminder('supplements', ctx, { now }).slots.map((s) => [s.time, s.quiet]));

test('vitamins: last night\'s dose, taken, is quiet until today, so quiet hours do not bring it this morning', async () => {
  const taken = await rider({ logs: { supplements: [SUP], doses: [dose('2026-12-14', '08:00'), dose('2026-12-14', '22:00')] } });
  assert.deepEqual(quietOf(taken, at(14, 22, 10)), { '08:00': at(15, 0), '22:00': at(15, 0) }, 'the evening itself');
  assert.deepEqual(quietOf(taken, at(15, 6, 45)), { '08:00': at(15, 0), '22:00': at(15, 0) }, 'after midnight: open today, not before');
  const missed = await rider({ logs: { supplements: [SUP], doses: [dose('2026-12-14', '08:00')] } });
  assert.deepEqual(quietOf(missed, at(15, 6, 45)), { '08:00': at(15, 0), '22:00': 0 }, 'not taken: it still comes when the quiet hours end');
  const fresh = await rider({ logs: { supplements: [{ ...SUP, at: at(15, 6, 30) }] } });
  assert.deepEqual(quietOf(fresh, at(15, 6, 45)), { '08:00': at(15, 0), '22:00': at(15, 0) }, 'added this morning: nothing was due last night');
});

test('the height: a reminder gone by with nobody measured stays as a time of its one day, and goes with the height', async () => {
  const health = { height: { remind: { day: '2026-12-14', time: '09:30' } } };
  const people = [{ id: 'c1', at: 1, name: 'Made up', sex: 'f', birthDate: '2016-05-05' }];
  const ctx = await rider({ health, logs: { people, heights: [] } });
  const of = (now) => phoneReminder('height', ctx, { now });
  const next = new Date(2027, 2, 14, 9, 30).getTime();
  assert.deepEqual([of(at(14, 9)).at, of(at(14, 9)).slots], [at(14, 9, 30), []], 'before it');
  assert.deepEqual([of(at(14, 18)).at, of(at(14, 18)).slots],
    [next, [{ time: '09:30', days: ['MO'], until: '2026-12-14', quiet: 0 }]], 'rang, not measured');
  await ctx.health.heights.update((list) => [...list, { id: 'h1', at: at(14, 19), who: 'c1', cm: 130 }]);
  assert.deepEqual([of(at(14, 20)).at, of(at(14, 20)).slots], [next, []], 'measured');
  assert.deepEqual(remindMoments(ctx.settings, [], [], at(14, 20)), { next: null, open: null }, 'nobody to measure');
});

// ---- the Up next widget -------------------------------------------------------------------------------------------------

/** GlanceModel.kt's own pattern of the addresses the app opens. */
function openRe() {
  const m = /OPEN_RE = Regex\("([^\n]*)" \+\n\s+"([^\n]*)"\)\n/.exec(read(`${KT}GlanceModel.kt`));
  return new RegExp(`^(?:${(m[1] + m[2]).replaceAll('\\\\', '\\')})$`);
}

test('what is planned has an address from outside, the app takes every one of them, and each is a page that starts nothing', () => {
  assert.equal(addressOfItem({ type: 'strength', id: 'st-core-10' }), '#/workout/st-core-10');
  assert.equal(addressOfItem({ type: 'bike', id: 'x-1' }), '#/ride?pick=b:x-1');
  assert.equal(addressOfItem({ type: 'ride', sec: 1800 }), '#/ride?pick=r:1800');
  for (const x of [null, { type: 'strength' }]) assert.equal(addressOfItem(x), '');
  const re = openRe();
  const items = [...STRENGTH_LIBRARY.map((w) => ({ type: 'strength', id: w.id })), ...READY_OUTDOOR.map((w) => ({ type: 'outdoor', id: w.id })),
    ...LIBRARY_IDS.map((id) => ({ type: 'bike', id })), { type: 'session', id: 'cm-made-up' }, { type: 'ride', sec: 36_000 }];
  for (const item of items) {
    const hash = addressOfItem(item);
    assert.match(hash, re, hash);
    assert.ok(hash.length <= 60, hash);
    const r = app.parseRoute(hash);
    assert.equal(r.unknown, false, hash);
    assert.equal(r.query.go, undefined, 'nothing starts');
  }
  for (const bad of ['#/ride?go=1', '#/do/water', '#/settings', '#/workout/a?start=1', 'https://example.org/']) assert.doesNotMatch(bad, re);
});

test('#/ride?pick= chooses the ride once, and not while something is live', async () => {
  const ride = app.parseRoute('#/ride?pick=r:1800');
  assert.equal(app.routeHash(app.withoutOpening(ride)), '#/ride', 'a reload or Back does not choose it again');
  assert.equal(app.redirectFor(ride, { rideActive: true }), '#/ride', 'the live ride as it is');
  assert.equal(app.redirectFor(ride, { pin: '#/train' }), '#/train');
  assert.equal(app.redirectFor(ride, {}), null);
  const goals = [];
  const said = [];
  const ctx = { settings: { activities: { bike: true }, training: {} }, setGoal: (g) => goals.push(g), ui: { toast: (s) => said.push(s) } };
  assert.equal(chooseRideOf(ctx, 'r:1800'), true);
  assert.deepEqual(goals.pop(), { type: 'time', value: 1800, zone: null });
  assert.equal(chooseRideOf(ctx, `b:${LIBRARY_IDS[0]}`), true);
  assert.equal(goals.pop().type, 'workout');
  assert.equal(said.length, 2, 'said each time');
  for (const bad of ['b:gone', 's:st-core-10', 'r:', 'x', '', null]) assert.equal(chooseRideOf(ctx, bad), false, String(bad));
  assert.equal(chooseRideOf({ ...ctx, settings: { activities: { bike: false } } }, 'r:1800'), false, 'no bike');
  assert.equal(goals.length, 0);
  assert.match(read('js/ui/views/ride-home.js'), /queryFlag\(params, 'pick'\);\n\s+if \(pick\) chooseRideOf\(ctx, pick\);/);
});

test('the widget gets the planned thing\'s address beside the page an older app opens', async (t) => {
  const plan = { id: 'mp-1', name: 'P', paused: false, createdAt: 1, updatedAt: 1,
    entries: [{ id: 'e1', what: { type: 'ride', sec: 1200 }, rule: { freq: 'once', every: 1, start: '2026-12-15', end: 'never', days: [] } }] };
  const ctx = await rider();
  ctx.library = { get: () => ({ plans: [plan], workouts: [], combos: [], outdoor: [] }) };
  ctx.ai = { ready: () => false };
  const phone = fakeApp([], ['widget', 'glance']);
  const { mock } = await import('node:test');
  await phoneOf(t, ctx, phone, at(14, 10));
  mock.timers.tick(600);
  for (let i = 0; i < 200 && !phone.calls.some((c) => c.op === 'widget.update'); i += 1) await settle();
  const next = phone.calls.find((c) => c.op === 'widget.update').args.glance.items.next;
  assert.deepEqual([next.href, next.open, next.ends], ['#/workouts', '#/ride?pick=r:1200', at(16, 0)]);
  assert.equal('open' in glancePayload(ctx, { records: [], now: at(14, 10) }).items.next, false, 'nothing planned: Train');
});

// ---- the running fast on the widgets --------------------------------------------------------------------------------------

test('a running fast goes to the widget with its line for after the goal', async () => {
  const health = { fasting: { plan: '16:8', eatUntil: '20:00', days: ['MO'], noted: true } };
  const ctx = await rider({ health, logs: { fasts: [{ id: 'f1', at: at(14, 20, 10), end: null, goalH: 16 }] } });
  ctx.ai = { ready: () => false };
  const fast = (now) => { const x = glancePayload(ctx, { records: [], now }).items.fasting; return [x.sub, x.fast]; };
  const before = fast(at(15, 9));
  assert.deepEqual(before, ['until 12:10', { at: at(14, 20, 10), goalH: 16, after: before[1].after }]);
  assert.match(before[1].after, /^of 16\s?h$/);
  const past = fast(at(15, 15));
  assert.deepEqual([past[0], past[1].after], [before[1].after, before[1].after], 'what the page itself says then');
  const forgotten = fast(at(16, 12));
  assert.equal(forgotten[1].after, forgotten[0], 'forgotten: the same question, never the goal again');
  // under 18 the goal is 12 hours, on the widget's bar and clock too
  const teen = await rider({ health, profile: { birthDate: '2011-01-01' }, logs: { fasts: [{ id: 'f1', at: at(14, 20), end: null, goalH: 16 }] } });
  teen.ai = { ready: () => false };
  assert.equal(glancePayload(teen, { records: [], now: at(15, 7) }).items.fasting.fast.goalH, 12);
});

// ---- the Android side -----------------------------------------------------------------------------------------------------

test('Android 1.8.1: the rules are used where the widgets and the reminders are', () => {
  const glance = read(`${KT}Glance.kt`);
  for (const key of ['after', 'open']) assert.match(glance, new RegExp(`optString\\("${key}"\\)`), key);
  assert.match(glance, /GlanceModel\.openable\(o\.optString\("open"\)\)/);
  assert.match(glance, /else -> Shown\(name, DASH, [^\n]*nextAct, nextAction, page, 0, 0\.0\)/, 'a new day: nothing of the day before');
  const layout = read('android/app/src/main/res/layout/widget_today.xml');
  for (let i = 0; i < 5; i += 1) {
    assert.match(layout, new RegExp(`<Chronometer\\n\\s+android:id="@\\+id/today_clk${i}"[\\s\\S]*?android:visibility="gone" />`));
    assert.match(glance, new RegExp(`R\\.id\\.today_act${i},\\n\\s+R\\.id\\.today_clk${i}\\)`));
  }
  assert.match(glance, /setWindow\(AlarmManager\.RTC, /, 'the redraw at the goal never wakes the phone');
  const remind = read(`${KT}Reminders.kt`);
  assert.match(remind, /if \(!on \|\| settled\(activity, name, a\)\) \{[^\n]*\n\s+manager\(activity\)\.cancel\(name, REMIND_ID\)\n\s+cancelAgain/);
  assert.match(remind, /askFirst\(on && a\.optBoolean\("ask"\)\) \{\n\s+showTimer\(activity, name\)/, 'the timer shows after the first Allow');
  assert.match(remind, /!r\.has\("timer"\) &&\n\s+RemindTimes\.settled\(/, 'a running timer is never settled');
});

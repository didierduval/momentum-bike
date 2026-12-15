// 4.1.0 with the Android app 1.5.0 (ARCHITECTURE §10 D64, §11.7; docs/health/README.md §7): the trackers' reminders the
// phone posts itself, each by its name — when they ring, when they are sent again, what an older app and a browser get —
// the barcode scanner, a photo from the camera, and what the Kotlin side must keep so the workouts' reminder survives the
// update. Invented data only; the rider and the app are tests/fakes/fake-phone.mjs. The newest release's pins are in
// app-release-4-3-0.test.mjs.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { at, fakeApp, phoneOf as startPhone, rider } from './fakes/fake-phone.mjs';
import { createPhone } from '../js/native/phone.js';
import { PHONE_REMINDERS, phoneReminder } from '../js/ui/phone-reminders.js';
import { suppRemindText } from '../js/ui/supplements-sheets.js';
import { remindText } from '../js/ui/fasting-sheets.js';
import { phoneSwitches } from '../js/ui/tracker-reminders.js';
import { mergeSettings } from '../js/core/settings.js';
import { fastPlan } from '../js/core/fasting.js';
import { RELEASES } from '../js/ui/release-log.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const KOTLIN = 'android/app/src/main/java/io/github/didierduval/momentum/';
const HOUR = 3_600_000;
const NOW = at(14, 10);
const phoneOf = (t, ctx, app) => startPhone(t, ctx, app, NOW);
const EVERY = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];

// ---- when they ring --------------------------------------------------------------------------------------------------

test('water: the rider’s times every day, quiet until tomorrow once the goal is reached; a workout raises it again', async () => {
  const health = { water: { remind: { from: '09:00', to: '19:00', every: 120 } } };
  const ctx = await rider({ health, logs: { water: [{ id: 'w1', at: at(14, 9), ml: 900, drink: 'water' }, { id: 'w0', at: at(13, 20), ml: 1800, drink: 'tea' }] } });
  const r = phoneReminder('water', ctx, { now: NOW });
  assert.deepEqual([r.name, r.title, r.channel, r.hash, r.at], ['water', EN['water.remind.event'], 'Water', '#/water', null]);
  assert.deepEqual(r.slots.map((s) => s.time), ['09:00', '11:00', '13:00', '15:00', '17:00', '19:00']);
  assert.ok(r.slots.every((s) => s.days.join() === EVERY.join() && s.until === null && s.quiet === 0), 'yesterday does not count');
  await ctx.health.water.put({ at: at(14, 10), ml: 900, drink: 'juice' });   // 1,800 ml: 30 ml for each of 60 kg
  assert.ok(phoneReminder('water', ctx, { now: NOW }).slots.every((s) => s.quiet === at(15, 0)));
  assert.ok(phoneReminder('water', ctx, { now: NOW, sec: 3600 }).slots.every((s) => s.quiet === 0), 'an hour of sport: half a litre more');
  assert.equal(phoneReminder('water', await rider(), { now: NOW }), null, 'no times: stopped');
});

test('vitamins: the list’s times, days and last days; a time with nothing open today is quiet; never a name', async () => {
  const s = (id, o) => ({ id, at: at(1), name: `Name ${id}`, dose: 1, unit: 'tablet', times: ['08:00'], ...o });
  const ctx = await rider({ logs: { supplements: [s('a', { times: ['08:00', '20:00'] }), s('b', { times: ['20:00'], days: [1, 3], until: '2026-12-30' }),
    s('c', { times: [] }), s('d', { times: ['12:30'], days: [0, 2] }), s('e', { times: ['07:00'], off: true })] } });
  const slots = () => phoneReminder('supplements', ctx, { now: NOW }).slots;
  const quiet = () => Object.fromEntries(slots().map((x) => [x.time, x.quiet > 0]));
  assert.deepEqual(slots().map((x) => [x.time, x.days.join(), x.until]), [['08:00', EVERY.join(), null], ['12:30', 'TU,SU', null], ['20:00', EVERY.join(), null]],
    'one per time: what another one covers goes into it, and one put aside never rings');
  assert.deepEqual(quiet(), { '08:00': false, '12:30': true, '20:00': false }, 'nothing at 12:30 on a Monday');
  const take = (sid, time, skipped = false) => ctx.health.doses.put({ id: `${sid}-${time}`, at: NOW, sid, day: '2026-12-14', time, skipped });
  await take('a', '08:00');
  assert.equal(quiet()['08:00'], false, 'the one without a time is still open, and rings with the morning’s');
  await take('c', '', true);
  assert.equal(quiet()['08:00'], true, 'taken and skipped are both answers');
  assert.equal(slots()[0].quiet, at(15, 0));
  await take('b', '20:00');
  assert.equal(quiet()['20:00'], false, 'one of two');
  assert.doesNotMatch(JSON.stringify(phoneReminder('supplements', ctx, { now: NOW })), /Name/, 'nobody reads on the lock screen what is taken');
});

test('fasting: once when the running fast reaches its goal; the next start on the plan’s days, quiet while one runs', async () => {
  const health = { fasting: { plan: '16:8', eatUntil: '20:00', days: ['MO', 'TU'], noted: true } };
  const none = await rider({ health });
  const end = phoneReminder('fast-end', none, { now: NOW });
  assert.deepEqual([end.at, end.slots, end.hash], [null, [{ time: '12:00', days: ['MO', 'TU'], until: null, quiet: 0 }], '#/fasting?end=1'],
    'no fast: the eating window opens on the plan’s days (docs/reminders.md), and it stays on');
  const start = phoneReminder('fast-start', none, { now: NOW });
  assert.deepEqual(start.slots, [{ time: '20:00', days: ['MO', 'SU'], until: null, quiet: 0 }], 'the fast for a day starts the evening before');
  assert.equal(start.title, 'The fast starts (16:8)');

  const ctx = await rider({ health, logs: { fasts: [{ id: 'f1', at: at(13, 20), end: null, goalH: 16 }] } });
  const goal = at(13, 20) + 16 * HOUR;
  assert.equal(phoneReminder('fast-end', ctx, { now: NOW }).at, goal);
  assert.equal(phoneReminder('fast-end', ctx, { now: NOW }).title, 'You can eat again (16:8)');
  assert.equal(phoneReminder('fast-start', ctx, { now: NOW }).slots[0].quiet, goal);
  assert.equal(phoneReminder('fast-end', ctx, { now: goal + HOUR }).at, goal, 'the app knows whether it has rung (RemindTimes.from)');
  await ctx.health.fasts.put({ id: 'f1', at: at(13, 20), end: at(14, 9), goalH: 16 });
  assert.equal(phoneReminder('fast-end', ctx, { now: NOW }).at, null, 'ended early');
});

// ---- when they are sent ----------------------------------------------------------------------------------------------

const WATER = { water: { remind: { from: '09:00', to: '19:00', every: 120 } } };

test('the reminders that are on go out again at the start and when something changes, once, and only when it matters', async (t) => {
  const ctx = await rider({ health: WATER });
  const app = fakeApp(['water']);
  const later = await phoneOf(t, ctx, app);
  assert.equal(ctx.phone.reminders.on('water'), true, 'the app said so');
  assert.equal(ctx.phone.reminders.on('supplements'), false);
  assert.deepEqual(app.puts().map((p) => [p.name, p.on, p.ask]), [['water', true, false]], 'Android is asked by a tap only');
  ctx.events.emit('settings', {});
  await ctx.health.supplements.put({ name: 'Iron', dose: 1, unit: 'tablet', times: ['08:00'] });
  await later();
  assert.equal(app.puts().length, 1, 'nothing new for the water: nothing is sent');
  await ctx.health.water.put({ at: NOW, ml: 1000, drink: 'water' });
  await ctx.health.water.put({ at: NOW, ml: 1000, drink: 'water' });
  await later();
  assert.equal(app.puts().length, 2, 'the goal is reached: once for both glasses');
  assert.ok(app.puts().at(-1).slots.every((s) => s.quiet === at(15, 0)));
  ctx.save({ water: { ...ctx.settings.health.water, remind: { from: '10:00', to: '12:00', every: 60 } } });
  await later();
  assert.deepEqual(app.puts().at(-1).slots.map((s) => s.time), ['10:00', '11:00', '12:00']);
  ctx.save({ water: { ...ctx.settings.health.water, remind: null } });
  await later();
  assert.deepEqual(app.puts().at(-1), { name: 'water', on: false }, 'stopped on another device: here too');
  assert.equal(ctx.phone.reminders.on('water'), false);
});

test('a log or settings that were not read say nothing: the app keeps what it has', async (t) => {
  const ctx = await rider({ health: WATER, unread: true, logs: { fasts: [{ id: 'f1', at: at(13, 20), end: null, goalH: 16 }] } });
  const app = fakeApp(['water', 'fast-end', 'supplements']);
  const later = await phoneOf(t, ctx, app);
  assert.deepEqual(app.puts(), [], 'an empty list would take its alarms away');
  await ctx.health.load();
  await later();
  assert.deepEqual(app.puts().map((p) => p.name).sort(), ['fast-end', 'supplements', 'water']);
  assert.equal(app.puts().find((p) => p.name === 'fast-end').at, at(14, 12));
});

test('settings that could not be read at the start (ctx.dbError) are the defaults, not the rider’s: nothing is sent', async (t) => {
  const ctx = Object.assign(await rider(), { dbError: 'failed' });
  const app = fakeApp(['water', 'fast-start']);
  await phoneOf(t, ctx, app);
  assert.deepEqual(app.puts(), []);
});

test('the workouts’ reminder speaks the page’s language: the first start in another one sends its words again', async (t) => {
  const kept = new Map();
  const was = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true,
    value: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) } });
  t.after(() => (was ? Object.defineProperty(globalThis, 'localStorage', was) : delete globalThis.localStorage));
  const start = async (more = {}) => {
    const ctx = Object.assign(await rider(), more);
    ctx.settings = mergeSettings({ goals: { reminders: { days: ['TU'], time: '06:45' } } });
    const app = Object.assign(fakeApp([], ['remind']), { alarm: { on: true } });   // an app before 1.5.0 has this one too
    await phoneOf(t, ctx, app);
    mock.timers.reset();
    return { ctx, sets: () => app.calls.filter((c) => c.op === 'remind.set').map((c) => c.args) };
  };
  const first = await start();
  assert.deepEqual(first.sets(), [], 'the app keeps what it has');
  first.ctx.events.emit('settings', {});   // a change of language tells the old page first, then the app starts again in it
  assert.equal(kept.get('momentum.remindLang'), 'en', 'noted before anything else: the page may be gone in a moment');
  assert.deepEqual((await start()).sets(), [], 'the same language');
  kept.set('momentum.remindLang', 'de');   // sent by the German page, and this one is English
  const unread = await start({ dbError: 'failed' });
  unread.ctx.events.emit('settings', {});
  assert.deepEqual(unread.sets(), [], 'settings that could not be read have no days: it would go off');
  assert.deepEqual((await start()).sets(),
    [{ on: true, days: ['TU'], time: '06:45', title: EN['remind.event.title'], text: EN['remind.event.alarm'] }]);
  assert.deepEqual((await start()).sets(), [], 'once');
});

test('the rider’s switch: asks Android, tells the pages, says when the app did not take it; Delete all data stops them', async (t) => {
  const ctx = await rider({ health: WATER });
  const app = fakeApp();
  await phoneOf(t, ctx, app);
  const told = [];
  ctx.events.on('reminders', (p) => told.push(p));
  assert.deepEqual(await ctx.phone.reminders.set('water', true), { exact: false, notify: true });
  assert.equal(app.puts()[0].ask, true);
  assert.equal(told.length, 1);
  app.android = { exact: true, notify: false };
  await ctx.phone.reminders.set('fast-end', true);
  assert.deepEqual(ctx.phone.reminders.android(), { exact: true, notify: false }, 'notifications were refused: the sheet says so');
  await ctx.phone.reminders.set('fast-end', false);
  assert.deepEqual([ctx.phone.reminders.on('fast-end'), app.named.has('fast-end')], [false, false]);
  app.fails = true;
  assert.equal(await ctx.phone.reminders.set('supplements', true), null);
  assert.equal(ctx.phone.reminders.on('supplements'), false, 'the switch goes back');
  app.fails = false;
  await ctx.phone.stopReminders();
  assert.equal(app.named.size, 0);
  assert.equal(ctx.phone.reminders.on('water'), false);
  assert.match(read('js/ui/views/settings.js'), /await ctx\.db\.clearAll\(\);\s+await ctx\.phone\?\.stopReminders\?\.\(\);/);
});

test('the pages’ rows: this phone, else the calendar’s way; no switch in a browser or an app before 1.5.0', async (t) => {
  const ctx = await rider({ health: { fasting: { plan: '16:8', noted: true } } });
  const plan = fastPlan(ctx.settings.health.fasting);
  assert.deepEqual([suppRemindText(ctx), remindText(ctx, plan)], ['At the times of your list', 'Off']);
  assert.equal(phoneSwitches(ctx, [{ name: 'water', label: 'x' }]), null, 'a browser');
  const old = fakeApp([], ['remind', 'widget']);
  await phoneOf(t, ctx, old);
  assert.equal(ctx.phone.reminders, null);
  assert.equal(phoneSwitches(ctx, [{ name: 'water', label: 'x' }]), null, 'an older app');
  assert.equal(old.calls.some((c) => /remind\.(list|put)/.test(c.op)), false, 'and it is never asked');
  ctx.phone = { reminders: { on: (name) => name !== 'water' } };
  assert.deepEqual([suppRemindText(ctx), remindText(ctx, plan)], ['On this phone', 'On this phone']);
});

// ---- the scanner and the camera ----------------------------------------------------------------------------------------

test('the scanner: only where the app lists it; a number, gone back, still being fetched, or not working', async () => {
  const app = (answer, features = ['scan']) => ({ ready: Promise.resolve({ features }), on() {}, call: async (op) => {
    assert.equal(op, 'scan.code');
    if (answer instanceof Error) throw answer;
    return answer;
  } });
  assert.deepEqual(await createPhone(app({ code: '4006381333931', loading: false })).scan(), { code: '4006381333931', loading: false });
  assert.deepEqual(await createPhone(app({ code: null, loading: true })).scan(), { code: null, loading: true });
  assert.equal(await createPhone(app(new Error('no camera'))).scan(), null);
  assert.equal(await createPhone(app(null, ['remind'])).scan(), null, 'an app before 1.5.0, or a phone without Play services');
  const scan = read('js/ui/food-scan.js');
  assert.match(scan, /if \(scans\) camera\(\);\s+else if \(app\) scanHere\(\);/, 'the page’s camera in Chrome, the app’s scanner in the app');
  assert.match(read('js/ui/phone-extras.js'), /canPhoto: \(\) => phone\.has\('camera'\)/);
});

// ---- the app's side ----------------------------------------------------------------------------------------------------

test('Kotlin: the workouts’ reminder keeps its place and its alarm, and each named one has its own', () => {
  const kt = read(`${KOTLIN}Reminders.kt`);
  // an app before 1.5.0 set this alarm and these keys: the same intent (code 30, the action, no data) finds it again
  assert.match(kt, /pending\(ctx, name, 30\)/);
  assert.match(kt, /ACTION_FIRE = "io\.github\.didierduval\.momentum\.REMIND"/);
  assert.match(kt, /if \(name != null\) data = uriOf\(name\)/);
  for (const key of ['"on"', '"days"', '"time"', '"title"', '"text"']) assert.ok(kt.includes(key), key);
  assert.match(kt, /getLong\(dueKey\(name\), 1\) in 1\.\.System/, 'an alarm from before the update has no moment noted, and rings');
  assert.match(kt, /RemindTimes\.from\(ZonedDateTime\.now\(\), prefs\(ctx\)\.getLong\(dueKey\(name\), 0\)\)/,
    'one that is due but held back by Android stays when the alarms are set again (RemindTimesTest.kt)');
  assert.match(kt, /postNamed\(ctx, name\)\n\s+prefs\(ctx\)\.edit\(\)\.putLong\(dueKey\(name\), 0\)\.apply\(\)/, 'and once it has rung, it is over');
  assert.match(kt, /init \{\s+setAll\(activity\)/, 'Android may have dropped them all: set again when the app starts');
  // its own alarms and buttons (docs/reminders.md: Later, a tap the page does) each have an action; any other is Android's
  assert.match(kt, /when \(intent\.action\) \{\s+ACTION_FIRE -> [^\n]+\n[\s\S]*?else -> setAll\(ctx\)\n/, 'and after the update itself');
  const name = new RegExp(`^(?:${/NAME_RE = Regex\("([^"]+)"\)/.exec(kt)[1]})$`);
  const route = new RegExp(`^(?:${/ROUTE_RE = Regex\("([^"]+)"\)/.exec(kt)[1]})$`);
  const ctx = { settings: mergeSettings({ health: { ...WATER, height: { remind: { day: '2027-03-12', time: '09:00' } } },
    goals: { weighIn: { days: ['MO'], time: '07:30' } } }), health: new Proxy({}, { get: () => ({ entries: () => [] }) }) };
  for (const id of PHONE_REMINDERS) {
    assert.match(id, name, 'the app takes its name');
    assert.match(phoneReminder(id, ctx, { now: NOW }).hash, route, `${id}: a tap opens its page`);
  }
  assert.doesNotMatch('#/water"); alert(1', route);
  assert.match(read(`${KOTLIN}Phone.kt`), /Reminders\.ACTION_OPEN -> Reminders\.route\(activity, intent\.data\) \?: return null/,
    'the name, and a button’s index after it (docs/reminders.md)');
});

test('Kotlin: a photo needs no camera permission as long as the manifest does not name it', () => {
  // ACTION_IMAGE_CAPTURE asks for CAMERA only in an app whose manifest lists it; the scanner brings its own camera
  assert.doesNotMatch(read('android/app/src/main/AndroidManifest.xml'), /permission\.CAMERA/);
  const main = read(`${KOTLIN}MainActivity.kt`);
  assert.match(main, /if \(images && params\.isCaptureEnabled\) bridge\.platform\.newPhoto\(\) else null/);
  assert.match(main, /request\.deny\(\)/, 'and no page gets the camera itself');
  // "Another photo", then back without one: the page still holds the first, so it goes only once there is a new one
  assert.match(main, /bridge\.platform\.photoTaken\(photo, code == RESULT_OK\)/);
  assert.match(read(`${KOTLIN}Platform.kt`), /if \(\(file\.name == photo\.lastPathSegment\) != taken\) file\.delete\(\)/);
});

test('Kotlin: a tap finds its page also when Android had ended the app in the background', () => {
  // found on the phone: Android starts the app over with its first intent, and the tap (a reminder, Start ride) comes before
  // the page does, so a hash set then went down with the blank page, and an old tap came back when the app was opened later
  const main = read(`${KOTLIN}MainActivity.kt`);
  assert.match(main, /startUrl\(if \(savedInstanceState == null\) intent else null\)/, 'started over: not the first tap again');
  assert.match(main, /if \(pageThere\) webView\.evaluateJavascript\([^\n]+\n\s+else webView\.loadUrl\(BuildConfig\.HOME_URL\.substringBefore\('#'\) \+ route\)/,
    'no page yet: it loads at the tapped address');
  assert.match(main, /if \(mainFrameFailed\) return\n\s+pageThere = true/, 'the page is there once it has loaded');
});

test('Kotlin: Back out of Google’s scanner is no broken camera', () => {
  // found on the phone: its library gives INTERNAL when its screen ends without an answer, and other numbers for real trouble
  const kt = read(`${KOTLIN}Scanner.kt`);
  assert.match(kt, /MlKitException\.INTERNAL -> answer\(call, null\)/, 'went back: the sheet says nothing');
  assert.match(kt, /MlKitException\.CODE_SCANNER_UNAVAILABLE -> answer\(call, null, true\)/, 'still being fetched: it says so');
  assert.match(kt, /else -> failed\(call, it\)/, 'anything else: "The camera is not available"');
});

// ---- the release ---------------------------------------------------------------------------------------------------------

test('4.1.0: its lines, the new file offline', () => {
  assert.deepEqual(RELEASES.find((r) => r.v === '4.1.0'), { v: '4.1.0', day: '2026-12-13', lines: 2 });
  assert.ok(read('sw.js').includes("'./js/ui/phone-reminders.js',"));
  for (const d of [EN, FR, DE]) {
    assert.ok(d['rel.r410.1'].includes('1.5.0') && d['trk.remind.calendar'].includes('1.5.0'), 'it needs the new app');
    assert.ok(d['rel.r410.1'].includes(d['water.remind.title']), 'the row by its own name');
    assert.equal(d['rel.r410.3'], undefined);
    for (const gone of ['water.remind.note', 'fast.remind.app']) assert.equal(d[gone], undefined, '"with its next version" has come');
  }
});

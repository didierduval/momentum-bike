// The Android app's phone extras, web half (ARCHITECTURE §11.7): Health Connect (js/native/health.js), the home-screen
// widget and the phone's own reminders (js/native/phone.js), floating numbers through Android's picture-in-picture
// (js/native/pip.js) and their wiring to the app's events (js/ui/phone-extras.js), against a fake app.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BODY_TYPES, createHealth, healthMore, healthRow, healthSession } from '../js/native/health.js';
import { createPhone, nextWeekStart, reminderAlarm, widgetWeek } from '../js/native/phone.js';
import { installPip, pictureOf } from '../js/native/pip.js';
import { startPhoneExtras } from '../js/ui/phone-extras.js';
import { weekProgress } from '../js/ride/insights.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const settle = async () => {
  for (let i = 0; i < 6; i++) await new Promise((resolve) => setImmediate(resolve));
};
const t = (key, params = {}) => String(EN[key] ?? key).replace(/\{(\w+)\}/g, (_, k) => String(params[k] ?? ''));

/** The app as js/native/bridge.js shows it: call(op, args), on(event, fn), ready (hello's answer). */
function fakeBridge(features, answers = {}) {
  const calls = [];
  const handlers = new Map();
  return {
    calls,
    ready: Promise.resolve({ protocol: 1, features }),
    call(op, args) {
      calls.push({ op, args });
      const a = answers[op];
      return Promise.resolve().then(() => (typeof a === 'function' ? a(args) : a ?? null));
    },
    on(event, fn) {
      handlers.set(event, fn);
      return () => handlers.delete(event);
    },
    emit(event, data) { handlers.get(event)?.(data); },
    ops(op) { return this.calls.filter((c) => c.op === op); },
  };
}

const START = Date.UTC(2026, 11, 7, 17, 0, 0);   // a Monday
const ride = (over = {}) => ({ id: 'r1', kind: 'ride', startedAt: START, endedAt: START + 1_800_000, name: ' Evening ',
  notes: '', source: 'ble', summary: { elapsedSec: 1800, movingSec: 1750, kcal: 312.4, distanceM: 15_230.6 }, ...over });
const streams = { t: [0, 1, 2, 3], hr: [0, 120, 121.6, null], power: [150, 0, 160, 170] };

test('healthSession: what Health Connect gets for each kind; demo rides and broken ones get nothing', () => {
  const s = healthSession(ride(), streams, { version: 42 });
  assert.deepEqual(s, { id: 'r1', version: 42, sport: 'bike', start: START, end: START + 1_800_000, title: 'Evening',
    notes: '', hr: { t: [1, 2], v: [120, 122] }, power: { t: [0, 2, 3], v: [150, 160, 170] }, kcal: 312,
    distanceM: 15_231 });
  // the end from the time it lasted when there is no endedAt
  assert.equal(healthSession(ride({ endedAt: undefined }), null).end, START + 1_800_000);
  assert.equal(healthSession(ride(), null).hr, null);
  // outdoor: its own sport, no power; strength: no distance, no power; a session's bike part without the bike: bike
  // (an outdoor record keeps its sport in record.outdoor, as js/outdoor/outdoor-recorder.js saves it)
  const walk = healthSession(ride({ kind: 'outdoor', outdoor: { v: 1, sport: 'walk' } }), streams);
  assert.equal(walk.sport, 'walk');
  assert.equal(walk.power, null);
  assert.equal(healthSession(ride({ kind: 'outdoor', outdoor: { sport: 'run' } }), null).sport, 'run');
  assert.equal(healthSession(ride({ kind: 'outdoor', outdoor: { sport: 'ride' } }), null).sport, 'ride');
  const strength = healthSession(ride({ kind: 'strength' }), streams);
  assert.equal(strength.sport, 'strength');
  assert.equal(strength.distanceM, null);
  assert.equal(strength.power, null);
  assert.equal(healthSession(ride({ kind: 'cardio' }), null).sport, 'bike');
  // nothing for: a demo ride, an unknown kind or sport, no id, no start, an end before the start
  assert.equal(healthSession(ride({ source: 'sim' }), streams), null);
  assert.equal(healthSession(ride({ kind: 'session' }), null), null);
  assert.equal(healthSession(ride({ kind: 'outdoor', outdoor: { sport: 'swim' } }), null), null);
  assert.equal(healthSession(ride({ kind: 'outdoor', sport: 'walk' }), null), null, 'the sport lives in record.outdoor');
  assert.equal(healthSession(ride({ id: 7 }), null), null);
  assert.equal(healthSession(ride({ startedAt: null }), null), null);
  assert.equal(healthSession(ride({ endedAt: START - 1 }), null), null);
  assert.equal(healthSession(null, null), null);
  // zero calories or distance are left out
  assert.equal(healthSession(ride({ summary: { elapsedSec: 60, kcal: 0, distanceM: 0 } }), null).kcal, null);
  assert.deepEqual(BODY_TYPES, { weight: 'kg', height: 'cm' });
});

test('healthRow: hidden in a browser; install, unavailable, on and off in the app', () => {
  assert.equal(healthRow(null).hidden, true);
  assert.deepEqual(healthRow({ available: 'no', on: false }),
    { hidden: false, checked: false, sub: 'health.na', what: [], warn: false, disabled: true });
  assert.deepEqual(healthRow({ available: 'install', on: false }),
    { hidden: false, checked: false, sub: 'health.install', what: [], warn: true, disabled: false });
  assert.deepEqual(healthRow({ available: 'ready', on: true }),
    { hidden: false, checked: true, sub: 'health.on', what: ['sessions'], warn: false, disabled: false });
  assert.equal(healthRow({ available: 'ready', on: false }).sub, 'health.off');
  assert.equal(healthRow({ available: 'ready', on: true }, { busy: true }).disabled, true);
  for (const key of ['set.data.health', 'health.on', 'health.off', 'health.install', 'health.na']) assert.ok(EN[key], key);
});

test('4.3: Health Connect’s row names what is shared; what the app could ask for too; refused, then allowed in Android', () => {
  const before = ['sessions', 'heartRate', 'weightRead', 'weightWrite', 'heightRead', 'heightWrite'];   // an app before 1.6.0
  const asks = [...before, 'waterWrite', 'foodWrite'];
  const ready = (more) => ({ available: 'ready', on: true, granted: before, ...more });
  assert.deepEqual(healthRow(ready()).what, ['sessions', 'weight', 'height']);
  assert.deepEqual(healthMore(ready()), [], 'an app before 1.6.0 says nothing of what it can ask for');
  assert.deepEqual(healthRow(ready({ on: false, granted: [] })).what, ['sessions', 'weight', 'height'], 'nor does its row');
  assert.deepEqual(healthMore(ready({ asks })), ['water', 'food'], 'after the update');
  assert.deepEqual(healthRow(ready({ asks, granted: ['sessions', 'weightRead', 'foodWrite'] })).what, ['sessions', 'food'], 'only what goes there');
  assert.deepEqual(healthMore(ready({ asks, granted: asks })), []);
  assert.deepEqual(healthMore(ready({ asks, on: false })), [], 'off: the switch asks for everything');
  assert.deepEqual(healthMore(null), []);
  const off = ready({ asks, on: false, granted: [] });
  assert.deepEqual(healthRow(off).what, ['sessions', 'weight', 'height', 'water', 'food']);
  assert.deepEqual([healthRow(off, { refused: true }).sub, healthRow(off, { refused: true }).warn], ['health.blocked', true]);
  assert.equal(healthRow({ ...off, granted: asks }, { refused: true }).sub, 'health.off', 'allowed meanwhile: one more tap');
  for (const d of [EN, FR, DE]) {
    for (const part of ['sessions', 'weight', 'height', 'water', 'food']) assert.ok(d[`health.part.${part}`], part);
    for (const key of ['health.on', 'health.off', 'health.more']) assert.match(d[key], /\{what\}/);
  }
});

test('createHealth: writes only when on; deletes follow; install path; an older app or a browser does nothing', async () => {
  let on = false;
  const app = fakeBridge(['ble', 'health'], {
    'health.status': () => ({ available: 'ready', on, granted: [] }),
    'health.enable': () => { on = true; return { available: 'ready', on, granted: ['exercise'] }; },
    'health.disable': () => { on = false; return { available: 'ready', on, granted: ['exercise'] }; },
    'health.writeSession': () => ({ written: 3 }),
    'health.read': () => [{ time: 1, value: 72.5, id: 'x', source: 'other', mine: false }],
    'health.write': () => ({ id: 'w1' }),
  });
  const h = createHealth(app);
  assert.equal((await h.check()).on, false);
  assert.equal(h.supported, true);
  assert.equal(await h.saved(ride(), streams), null, 'off: nothing is written');
  assert.equal(app.ops('health.writeSession').length, 0);
  assert.equal((await h.toggle(true)).on, true);
  assert.deepEqual(await h.saved(ride(), streams, 99), { written: 3 });
  assert.equal(app.ops('health.writeSession')[0].args.version, 99);
  assert.equal(await h.saved(ride({ source: 'sim' }), null), null, 'a demo ride never goes');
  await h.deleted('r1');
  assert.deepEqual(app.ops('health.deleteSession')[0].args, { id: 'r1' });
  assert.equal((await h.read('weight'))[0].value, 72.5);
  assert.equal(app.ops('health.read')[0].args.type, 'weight');
  await assert.rejects(h.read('mood'), TypeError);
  await h.write('height', 181, { id: 'log-1', time: 5, version: 6 });
  assert.deepEqual(app.ops('health.write')[0].args, { type: 'height', value: 181, time: 5, id: 'log-1', version: 6 });
  await assert.rejects(h.write('weight', -1), TypeError);
  await h.remove('weight', ['log-1', '', 7, 'log-2']);
  assert.deepEqual(app.ops('health.remove')[0].args, { type: 'weight', ids: ['log-1', 'log-2'] });
  assert.equal(await h.remove('weight', []), null, 'nothing to take away: no call');
  assert.equal(await h.remove('mood', ['x']), null);
  assert.equal(app.ops('health.remove').length, 1);
  assert.deepEqual([h.can('exercise'), h.can('waterWrite')], [true, false]);
  await h.writeLog('water', [{ id: 'w', at: 5, version: 6, ml: 200 }]);   // 4.3 (app 1.6.0)
  assert.deepEqual(app.ops('health.writeLog').map((c) => c.args), [{ type: 'water', entries: [{ id: 'w', at: 5, version: 6, ml: 200 }] }]);
  assert.deepEqual([await h.writeLog('water', []), await h.writeLog('mood', [{ id: 'x' }])], [null, null]);
  assert.equal((await h.toggle(false)).on, false);
  await h.deleted('r1');
  assert.equal(app.ops('health.deleteSession').length, 1, 'off: Momentum leaves Health Connect alone');
  assert.equal(await h.remove('weight', ['log-1']), null);
  assert.equal(app.ops('health.remove').length, 1);
  assert.deepEqual([h.can('exercise'), await h.writeLog('water', [{ id: 'w' }])], [false, null]);

  // Health Connect missing: switching on opens the Play Store instead
  const missing = fakeBridge(['health'], { 'health.status': { available: 'install', on: false } });
  const m = createHealth(missing);
  await m.check();
  await m.toggle(true);
  assert.equal(missing.ops('health.install').length, 1);
  assert.equal(missing.ops('health.enable').length, 0);

  // an app from before (no 'health'), and a browser: no calls at all
  const old = fakeBridge(['ble', 'live']);
  const o = createHealth(old);
  assert.equal(await o.check(), null);
  assert.equal(await o.toggle(true), null);
  assert.equal(old.calls.length, 0);
  const none = createHealth(null);
  assert.equal(await none.check(), null);
  await assert.rejects(none.read('weight'), TypeError);
});

test('nextWeekStart: the coming Monday 00:00, local time', () => {
  for (let day = 0; day < 7; day += 1) {
    const now = new Date(2026, 11, 7 + day, 13, 30).getTime();   // Monday 7 December 2026 + day
    const next = new Date(nextWeekStart(now));
    assert.equal(next.getDay(), 1);
    assert.equal(next.getHours(), 0);
    assert.equal(next.getDate(), 14);
  }
  assert.equal(new Date(nextWeekStart(new Date(2026, 11, 13, 23, 59).getTime())).getDate(), 14, 'Sunday night');
});

test('widgetWeek: the Train page\'s numbers, the button only with the bike, a checked accent colour', () => {
  const now = new Date(2026, 11, 9, 12).getTime();
  const monday = new Date(2026, 11, 7, 18).getTime();
  const records = [ride({ startedAt: monday, endedAt: monday + 1_800_000 }),
    ride({ id: 'r2', startedAt: monday + 86_400_000, endedAt: monday + 86_400_000 + 2_400_000,
      summary: { elapsedSec: 2400, movingSec: 2400 } }),
    ride({ id: 'demo', source: 'sim', startedAt: monday, endedAt: monday + 3_600_000 })];
  const settings = { goals: { weeklyMinutes: 120 }, activities: { bike: true } };
  const w = widgetWeek(records, settings, { now, t, accent: ' #3D8FFF ' });
  const week = weekProgress(records, 120, now);
  assert.ok(w.minutes > 0);
  assert.equal(w.minutes, week.minutes);
  assert.equal(w.goal, 120);
  assert.equal(w.weekEnds, nextWeekStart(now));
  assert.equal(w.title, 'This week');
  assert.equal(w.goalText, 'of 120 min');
  assert.equal(w.start, 'Start ride');
  assert.equal(w.accent, '#3D8FFF');
  assert.equal(widgetWeek(records, { ...settings, activities: { bike: false } }, { now, t }).start, '');
  assert.equal(widgetWeek(records, settings, { now, t, accent: 'red' }).accent, '');
  assert.equal(widgetWeek(null, null, { now, t }).minutes, 0);
});

test('reminderAlarm: on only with a day; the saved days and time; the notification\'s words', () => {
  assert.deepEqual(reminderAlarm({ days: ['FR', 'MO', 'xx'], time: '07:30' }, true, t),
    { on: true, days: ['MO', 'FR'], time: '07:30', title: 'Time for Momentum', text: 'Time to move' });
  assert.equal(reminderAlarm({ days: [], time: '07:30' }, true, t).on, false, 'no day: off');
  assert.equal(reminderAlarm({ days: ['MO'], time: '07:30' }, false, t).on, false);
  assert.equal(reminderAlarm(null, true, t).time, '18:00');
});

test('createPhone: widget and reminders only where the app lists them', async () => {
  const app = fakeBridge(['widget', 'remind'], { 'widget.update': { placed: 1 }, 'remind.get': { on: true },
    'remind.set': (a) => ({ ...a, next: 1, exact: false, notify: true }) });
  const p = createPhone(app);
  await p.ready;
  assert.equal(p.has('remind'), true);
  assert.deepEqual(await p.widget({ minutes: 1 }), { placed: 1 });
  assert.equal((await p.remindState()).on, true);
  assert.equal((await p.remind({ on: true, days: ['MO'], time: '18:00' })).exact, false);
  const old = fakeBridge(['ble']);
  const o = createPhone(old);
  assert.equal(await o.widget({}), null);
  assert.equal(await o.remind({}), null);
  assert.equal(o.has('remind'), false);
  assert.equal(old.calls.length, 0);
  assert.equal(await createPhone(null).widget({}), null);
});

// ---- picture-in-picture: a tiny DOM, enough for js/native/pip.js ----

function fakeDom() {
  class El extends EventTarget {
    constructor(tag) {
      super();
      this.tag = tag;
      this.children = [];
      this.parentNode = null;
      this.attrs = new Map();
    }

    get nextSibling() { return this.parentNode ? this.parentNode.children[this.parentNode.children.indexOf(this) + 1] ?? null : null; }

    get isConnected() {
      let n = this;
      while (n.parentNode) n = n.parentNode;
      return n === html;
    }

    get className() { return this.attrs.get('class') ?? ''; }

    set className(v) { this.attrs.set('class', String(v)); }

    setAttribute(k, v) { this.attrs.set(k, String(v)); }

    getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null; }

    removeAttribute(k) { this.attrs.delete(k); }

    append(c) {
      c.remove();
      c.parentNode = this;
      this.children.push(c);
    }

    insertBefore(c, ref) {
      c.remove();
      c.parentNode = this;
      const i = ref ? this.children.indexOf(ref) : -1;
      if (i < 0) this.children.push(c);
      else this.children.splice(i, 0, c);
    }

    remove() {
      if (!this.parentNode) return;
      this.parentNode.children.splice(this.parentNode.children.indexOf(this), 1);
      this.parentNode = null;
    }
  }
  class Video extends El {}
  const html = new El('html');
  const body = new El('body');
  html.append(body);
  const document = { documentElement: html, body, createElement: (tag) => new El(tag) };
  const g = { document, HTMLVideoElement: Video };
  // floating-pip.js's set-up: a canvas (kept off screen) streamed into a video
  const holder = new El('div');
  body.append(holder);
  const canvas = new El('canvas');
  canvas.width = 480;
  canvas.height = 270;
  canvas.setAttribute('style', 'position:absolute;left:-9999px');
  const after = new El('span');
  holder.append(canvas);
  holder.append(after);
  const video = new Video('video');
  video.srcObject = { getVideoTracks: () => [{ canvas }] };
  return { g, document, body, holder, canvas, after, video };
}

test('pip: the video picture-in-picture calls float the picture through Android\'s picture-in-picture', async () => {
  let answer = { on: true };
  const app = fakeBridge(['pip'], { 'pip.enter': () => answer });
  const dom = fakeDom();
  const { g, document, body, holder, canvas, after, video } = dom;
  installPip(app, g);
  assert.equal(document.pictureInPictureEnabled, false, 'not before the app said hello');
  await settle();
  assert.equal(document.pictureInPictureEnabled, true);
  assert.equal(pictureOf(video), canvas);
  assert.equal(pictureOf({}).constructor, Object, 'no stream: the video itself');

  const seen = [];
  video.addEventListener('enterpictureinpicture', (e) => seen.push(['enter', e.pictureInPictureWindow.width]));
  video.addEventListener('leavepictureinpicture', () => seen.push(['leave']));
  const win = await video.requestPictureInPicture();
  assert.equal(win.width, 480);
  assert.deepEqual(app.ops('pip.enter')[0].args, { width: 480, height: 270 });
  assert.equal(document.pictureInPictureElement, video);
  const overlay = body.children.at(-1);
  assert.equal(overlay.className, 'native-pip');
  assert.equal(canvas.parentNode, overlay, 'the picture fills the page while it floats');
  assert.match(overlay.getAttribute('style'), /position:fixed;inset:0/);
  assert.match(canvas.getAttribute('style'), /object-fit:contain/);

  // back to the app, or the window closed: the picture goes home, leavepictureinpicture (floating-pip.js stops)
  app.emit('pip.change', { on: true });
  assert.equal(document.pictureInPictureElement, video, 'on: true changes nothing');
  app.emit('pip.change', { on: false });
  assert.equal(document.pictureInPictureElement, null);
  assert.equal(canvas.parentNode, holder);
  assert.equal(canvas.nextSibling, after, 'in its place');
  assert.equal(canvas.getAttribute('style'), 'position:absolute;left:-9999px', 'with its own style');
  assert.equal(body.children.includes(overlay), false);
  assert.deepEqual(seen, [['enter', 480], ['leave']]);

  // the ride ends: exitPictureInPicture() closes the window
  await video.requestPictureInPicture();
  await document.exitPictureInPicture();
  assert.equal(app.ops('pip.exit').length, 1);
  assert.equal(canvas.parentNode, holder);
  await assert.rejects(document.exitPictureInPicture(), { name: 'InvalidStateError' });

  // Android said no (picture-in-picture off for Momentum): rejected, the page as it was
  answer = { on: false };
  await assert.rejects(video.requestPictureInPicture(), { name: 'NotAllowedError' });
  assert.equal(canvas.parentNode, holder);
  assert.equal(document.pictureInPictureElement, null);
});

test('pip: a phone without picture-in-picture (no \'pip\' in hello) offers none', async () => {
  const app = fakeBridge(['ble', 'live']);
  const { g, document, video } = fakeDom();
  installPip(app, g);
  await settle();
  assert.equal(document.pictureInPictureEnabled, false);
  await assert.rejects(video.requestPictureInPicture(), { name: 'NotSupportedError' });
  assert.equal(app.calls.length, 0);
});

test('a reminder pops up on screen: a high-importance channel with a new id, and the quiet first one goes (3.13)', () => {
  // the quiet one (an icon and a sound) went unnoticed in the Pixel test; Android keeps a channel's importance once
  // it exists, so raising it takes a new id
  const kt = read('android/app/src/main/java/io/github/didierduval/momentum/Reminders.kt');
  assert.match(kt, /^private const val REMIND_CHANNEL = "reminders-v2"$/m);
  assert.match(kt, /^private const val OLD_REMIND_CHANNEL = "reminders"$/m);
  assert.match(kt, /nm\.deleteNotificationChannel\(OLD_REMIND_CHANNEL\)\s+nm\.createNotificationChannel\(NotificationChannel\(REMIND_CHANNEL, [^)]*\),\s+NotificationManager\.IMPORTANCE_HIGH\)/);
  // the fast's timer (docs/reminders.md) is no reminder: a quiet notification that counts, in a channel of its own
  assert.match(kt, /private fun showTimer[\s\S]*?NotificationManager\.IMPORTANCE_LOW/);
  assert.doesNotMatch(kt.replace(/private fun showTimer[\s\S]*?\n {8}\}\n/, ''), /IMPORTANCE_DEFAULT|IMPORTANCE_LOW/);
});

test('Health Connect asks through Android\'s runtime permissions on Android 14+, its contract only before (3.13)', () => {
  // the contract's intent on 14+ is AndroidX's stand-in REQUEST_PERMISSIONS: started by a plain Activity it resolves
  // to nothing, and the switch never went on (found on the Pixel, Android 17)
  const kt = read('android/app/src/main/java/io/github/didierduval/momentum/HealthConnect.kt');
  assert.match(kt, /SDK_INT >= 34\) \{\s+kotlinx\.coroutines\.suspendCancellableCoroutine<Unit> \{ cont ->\s+activity\.ensurePermissions\(ALL\.toTypedArray\(\)\)/);
  assert.match(read('android/app/src/main/java/io/github/didierduval/momentum/MainActivity.kt'), /^class MainActivity : Activity\(\)/m,
    'a ComponentActivity could use registerForActivityResult instead');
});

test('the widget\'s Start button: the native placeholder says what the web app draws, in the three languages', () => {
  for (const [dir, d] of [['values', EN], ['values-fr', FR], ['values-de', DE]]) {
    const xml = read(`android/app/src/main/res/${dir}/strings.xml`);
    assert.equal(/<string name="widget_start">([^<]*)<\/string>/.exec(xml)?.[1], d['ready.start'], dir);
  }
});

test('startPhoneExtras: saved, changed and deleted records reach Health Connect and the widget; settings move the reminders', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    let healthOn = true;
    const app = fakeBridge(['health', 'widget', 'remind'], {
      'health.status': () => ({ available: 'ready', on: healthOn }),
      'health.writeSession': { written: 1 },
      'widget.update': { placed: 1 },
      'remind.get': { on: true, days: ['MO'], time: '18:00' },
      'remind.set': (a) => ({ on: a.on, days: a.days, time: a.time, notify: true }),
    });
    const handlers = new Map();
    const records = [ride()];
    const ctx = {
      events: { on: (name, fn) => handlers.set(name, fn), emit: () => {} },
      db: { rides: { list: async () => records, get: async (id) => (id === 'r9' ? ride({ id: 'r9' }) : null) },
        streams: { get: async () => streams } },
      settings: { goals: { weeklyMinutes: 150, reminders: { days: ['TU'], time: '06:45' } }, activities: { bike: true } },
    };
    const phone = startPhoneExtras(ctx, app);
    await settle();
    assert.equal(phone.canRemind(), true);
    assert.equal(phone.remindOn(), true, 'the app said its reminders are on');
    assert.equal(app.ops('widget.update').length, 0, 'the widget waits for the burst to end');
    mock.timers.tick(600);
    await settle();
    assert.equal(app.ops('widget.update').length, 1);

    handlers.get('ride-saved')({ ride: ride({ id: 'r9' }) });
    await settle();
    assert.equal(app.ops('health.writeSession').at(-1).args.id, 'r9');
    handlers.get('ride-updated')({ ride: ride({ id: 'r9', name: 'Renamed' }) });
    await settle();
    assert.equal(app.ops('health.writeSession').at(-1).args.title, 'Renamed');
    handlers.get('ride-updated')({ all: true });
    await settle();
    assert.equal(app.ops('health.writeSession').length, 2, 'a bulk change (a restore) writes nothing');
    handlers.get('ride-updated')({ ids: ['r9', 'gone1'], all: true, reason: 'sync', count: 2 });
    await settle();
    assert.deepEqual(app.ops('health.deleteSession').map((c) => c.args.id), ['gone1'],
      'a ride a sync took away (deleted on another device) leaves Health Connect; one still here stays (3.13)');
    handlers.get('ride-deleted')({ id: 'r9' });
    await settle();
    assert.deepEqual(app.ops('health.deleteSession').at(-1).args, { id: 'r9' });
    mock.timers.tick(600);
    await settle();
    assert.equal(app.ops('widget.update').length, 2, 'five events, one redraw');

    // the reminders follow Settings while they are on
    handlers.get('settings')();
    await settle();
    assert.deepEqual(app.ops('remind.set').at(-1).args,
      { on: true, days: ['TU'], time: '06:45', title: 'Time for Momentum', text: 'Time to move' });
    // the sheet's "Remind me on this phone"
    await phone.remindHere({ days: ['SA'], time: '09:00' });
    assert.deepEqual(app.ops('remind.set').at(-1).args.days, ['SA']);
    // no days: off, and Settings then leaves them alone
    await phone.remindHere({ days: [], time: '09:00' });
    assert.equal(phone.remindOn(), false);
    const sets = app.ops('remind.set').length;
    handlers.get('settings')();
    await settle();
    assert.equal(app.ops('remind.set').length, sets);

    // Health Connect off: nothing is written
    healthOn = false;
    await phone.health.check();
    handlers.get('ride-saved')({ ride: ride({ id: 'r10' }) });
    await settle();
    assert.equal(app.ops('health.writeSession').some((c) => c.args.id === 'r10'), false);
  } finally {
    mock.timers.reset();
  }
  assert.equal(startPhoneExtras({ events: { on() {} } }, null), null, 'a browser: no phone extras');
});

test('wiring: app.js starts the extras, the Settings row is app-only, the sheet offers the phone first', () => {
  const app = read('js/app.js');
  assert.match(app, /ctx\.phone = startPhoneExtras\(ctx, nativeApp\)/);
  const settings = read('js/ui/views/settings.js');
  assert.match(settings, /APP_ONLY_ROWS = Object\.freeze\(\['health', 'healthMore', 'widget', 'shortcuts'\]\)/);   // 3.15: the widget's parts; 4.3; 4.16 the icon's shortcuts
  const reminders = read('js/ui/reminders.js');
  assert.match(reminders, /phone\.remindHere\(choice\)/);
  assert.match(read('js/native/install.js'), /installPip\(/);
  // js/native/* must not reach the app's event bus: the wiring lives in js/ui/phone-extras.js (parity scans js/native)
  for (const f of ['js/native/health.js', 'js/native/health-logs.js', 'js/native/phone.js', 'js/native/pip.js']) {
    assert.doesNotMatch(read(f), /events\.on\(/, f);
  }
});

test('3.13: a machine session goes to Health Connect as its own exercise, with power; a demo never', () => {
  const at = Date.UTC(2026, 11, 10, 8);
  const rec = (type, extra = {}) => ({ id: `m${at}`, kind: 'machine', startedAt: at, endedAt: at + 600_000,
    summary: { elapsedSec: 600, distanceM: 2000, kcal: 120 }, machine: { v: 1, type }, ...extra });
  const streams = { t: [0, 1, 2], power: [150, 160, 0], hr: [120, 121, 122] };
  assert.equal(healthSession(rec('treadmill'), streams).sport, 'treadmill');
  const row = healthSession(rec('rower'), streams);
  assert.equal(row.sport, 'rower');
  assert.deepEqual(row.power, { t: [0, 1], v: [150, 160] });
  assert.equal(row.distanceM, 2000);
  assert.equal(healthSession(rec('crosstrainer'), streams).sport, 'elliptical');
  assert.equal(healthSession(rec('unicycle'), streams), null);
  assert.equal(healthSession(rec('rower', { source: 'sim' }), streams), null, 'a demo machine never goes');
  const kt = readFileSync(new URL('../android/app/src/main/java/io/github/didierduval/momentum/HealthConnect.kt', import.meta.url), 'utf8');
  for (const [sport, type] of [['treadmill', 'RUNNING_TREADMILL'], ['rower', 'ROWING_MACHINE'], ['elliptical', 'ELLIPTICAL']]) {
    assert.match(kt, new RegExp(`"${sport}" -> ExerciseSessionRecord\\.EXERCISE_TYPE_${type}`));
  }
});

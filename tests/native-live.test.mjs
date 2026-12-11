// 3.9.0 The Android app's live notification (ARCHITECTURE §11.5), web half: js/native/live.js — what the notification
// says (liveNotice) and the controller that keeps the app's foreground service in step with the page
// (createLiveService) — against a fake app answering like android/…/Live.kt; app.js's wiring; the app's manifest.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LIVE_TICK_MS, createLiveService, liveNotice } from '../js/native/live.js';
import { createBridge } from '../js/native/bridge.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

const settle = async () => {
  for (let i = 0; i < 4; i++) await new Promise((resolve) => setImmediate(resolve));
};

/** English copy with {placeholders} filled, like strings.js t(). */
const tr = (dict) => (key, params = {}) => String(dict[key] ?? key).replace(/\{(\w+)\}/g, (_, k) => String(params[k] ?? ''));
const t = tr(EN);

/** The app's side: live.show answers { running }, live.stop nothing; hello lists the features. */
class FakeApp extends EventTarget {
  constructor({ features = ['ble', 'live'], running = true } = {}) {
    super();
    this.features = features;
    this.running = running;
    this.sent = [];
  }

  postMessage(text) {
    const msg = JSON.parse(text);
    this.sent.push(msg);
    queueMicrotask(() => {
      let result = null;
      if (msg.op === 'hello') result = { protocol: 1, features: this.features };
      else if (msg.op === 'live.show') result = { running: this.running };
      else if (msg.op !== 'live.stop') {
        this.deliver({ id: msg.id, ok: false, error: { name: 'NotSupportedError', message: `Unknown operation ${msg.op}` } });
        return;
      }
      this.deliver({ id: msg.id, ok: true, result });
    });
  }

  deliver(obj) {
    const event = new Event('message');
    event.data = JSON.stringify(obj);
    this.dispatchEvent(event);
  }

  emit(event, data = {}) { this.deliver({ event, ...data }); }

  ops(op) { return this.sent.filter((m) => m.op === op); }
}

/** setInterval by hand: run() fires every armed interval once. */
function fakeTimers() {
  const armed = new Map();
  let seq = 0;
  return {
    armed,
    setInterval(fn, ms) { seq += 1; armed.set(seq, { fn, ms }); return seq; },
    clearInterval(id) { armed.delete(id); },
    run() { for (const { fn } of [...armed.values()]) fn(); },
  };
}

// ---- what the notification says ---------------------------------------------------------------------------------

test('liveNotice: a ride — its time, power, heart rate, cadence and distance; a workout ride by its name; paused', () => {
  const ride = { kind: 'ride', paused: false, timeSec: 754, power: 182.4, hr: 134, cadence: 87, distanceM: 12_404,
    units: 'metric', bluetooth: true };
  assert.deepEqual(liveNotice(ride, t), {
    title: 'Ride · 12:34', text: '182 W · 134 bpm · 87 rpm · 12.40 km', paused: false, pausable: true,
    pause: 'Pause', resume: 'Resume', end: 'End', keepShown: true, bluetooth: true, gps: false,
  });
  const paused = liveNotice({ ...ride, paused: true, name: 'Sweet spot 3×10', timeSec: 3725 }, t);
  assert.equal(paused.title, 'Sweet spot 3×10 · 1:02:05 · paused');
  assert.equal(paused.paused, true);
  const quiet = liveNotice({ kind: 'ride', paused: false, timeSec: 0, power: null, hr: 0, cadence: null,
    distanceM: 0, units: 'imperial' }, t);
  assert.equal(quiet.title, 'Ride · 0:00');
  assert.equal(quiet.text, '', 'no value yet: nothing after the title (a heart rate of 0 is no reading)');
  assert.equal(liveNotice({ ...ride, distanceM: 1609.344, units: 'imperial' }, t).text, '182 W · 134 bpm · 87 rpm · 1.00 mi');
});

test('liveNotice: outdoor and workouts — what each shows, which keep the page shown, a session between parts', () => {
  const run = liveNotice({ kind: 'outdoor', paused: false, name: 'Run', timeSec: 1510, power: 250, cadence: 170,
    hr: 151, distanceM: 4210, units: 'metric', gps: true }, t);
  assert.deepEqual([run.title, run.text, run.keepShown, run.gps], ['Run · 25:10', '151 bpm · 4.21 km', true, true],
    'no power or cadence outside a bike ride');
  assert.equal(liveNotice({ kind: 'outdoor', paused: true, name: '  ', timeSec: 5 }, t).title, 'Outdoor · 0:05 · paused');
  const core = liveNotice({ kind: 'strength', paused: false, name: 'Core 10', timeSec: 492, hr: 128, bluetooth: true }, t);
  assert.deepEqual([core.title, core.text, core.keepShown, core.pausable], ['Core 10 · 8:12', '128 bpm', false, true],
    'a workout keeps the away rule: its page may be hidden');
  const session = liveNotice({ kind: 'session', paused: false, pausable: false, name: null }, t);
  assert.deepEqual([session.title, session.text, session.pausable, session.keepShown], ['Session', '', false, false]);
  for (const nothing of [null, undefined, 'ride', {}, { kind: 'combo' }, { kind: 'bike', timeSec: 3 }]) {
    assert.equal(liveNotice(nothing, t), null);
  }
});

test('liveNotice: French and German words; every live.* key in the three languages, same placeholders', () => {
  const ride = { kind: 'ride', paused: true, timeSec: 61, power: 100, hr: 120, cadence: 80, distanceM: 1500 };
  assert.equal(liveNotice(ride, tr(FR)).title, 'Sortie · 1:01 · en pause');
  assert.deepEqual([liveNotice(ride, tr(FR)).resume, liveNotice(ride, tr(FR)).end], ['Reprendre', 'Terminer']);
  assert.equal(liveNotice(ride, tr(DE)).title, 'Fahrt · 1:01 · pausiert');
  assert.deepEqual([liveNotice(ride, tr(DE)).pause, liveNotice(ride, tr(DE)).end], ['Pausieren', 'Beenden']);
  const keys = Object.keys(EN).filter((k) => k.startsWith('live.'));
  assert.deepEqual(keys, ['live.title', 'live.titlePaused', 'live.ride', 'live.outdoor', 'live.strength',
    'live.session', 'live.pause', 'live.resume', 'live.end']);
  const holes = (s) => (s.match(/\{\w+\}/g) ?? []).sort().join();
  for (const d of [FR, DE]) for (const k of keys) assert.equal(holes(d[k]), holes(EN[k]), k);
});

// ---- the controller --------------------------------------------------------------------------------------------------

function rig({ features, running, now = null } = {}) {
  const app = new FakeApp({ features, running });
  const bridge = createBridge(app);
  const timers = fakeTimers();
  const state = { now };
  const acts = [];
  const live = createLiveService(bridge, { read: () => state.now, act: (a) => acts.push(a), t, timers });
  return { app, bridge, timers, state, acts, live };
}

const RIDE = { kind: 'ride', paused: false, timeSec: 10, power: 150, hr: 120, cadence: 85, distanceM: 50, units: 'metric',
  bluetooth: true };

test('createLiveService: show while live, the same words once, every tick while they change, stop at the end', async () => {
  const { app, timers, state, live } = rig();
  await settle();
  assert.deepEqual(app.sent.map((m) => m.op), ['hello'], 'nothing live: nothing to say');
  state.now = RIDE;
  live.sync();
  await settle();
  assert.deepEqual(app.ops('live.show')[0].args, liveNotice(RIDE, t));
  assert.equal(timers.armed.size, 1);
  assert.equal([...timers.armed.values()][0].ms, LIVE_TICK_MS);
  live.sync();
  timers.run();
  await settle();
  assert.equal(app.ops('live.show').length, 1, 'the same words are not sent again');
  state.now = { ...RIDE, timeSec: 11, power: 160 };
  timers.run();
  await settle();
  assert.equal(app.ops('live.show').length, 2);
  assert.equal(app.ops('live.show')[1].args.title, 'Ride · 0:11');
  state.now = null;
  timers.run();
  await settle();
  assert.equal(app.ops('live.stop').length, 1);
  assert.equal(timers.armed.size, 0, 'no ticks once nothing is live');
  live.sync();
  await settle();
  assert.equal(app.ops('live.stop').length, 1, 'stopped once');
});

test('createLiveService: the buttons — pause, resume, end reach act() and the words follow at once', async () => {
  const { app, state, acts, live } = rig({ now: RIDE });
  await settle();
  assert.equal(app.ops('live.show').length, 1, 'live as the page starts: shown once hello came back');
  app.emit('live.action', { action: 'pause' });
  assert.deepEqual(acts, ['pause']);
  state.now = { ...RIDE, paused: true };
  app.emit('live.action', { action: 'end' });
  app.emit('live.action', { action: 'finish-everything' });
  app.emit('live.action', {});
  await settle();
  assert.deepEqual(acts, ['pause', 'end'], 'only the three buttons');
  assert.equal(app.ops('live.show').at(-1).args.paused, true);
  live.dispose();
  await settle();
  assert.equal(app.ops('live.stop').length, 1, 'a page that lets go stops the notification');
  app.emit('live.action', { action: 'resume' });
  assert.deepEqual(acts, ['pause', 'end'], 'and hears no more buttons');
});

test('createLiveService 3.15: live.shown — away while Momentum is off screen, onShown once it is back', async () => {
  const app = new FakeApp({});
  let back = 0;
  const live = createLiveService(createBridge(app), { read: () => null, act() {}, t, timers: fakeTimers(),
    onShown: () => { back += 1; } });
  await settle();
  assert.equal(live.away(), false, 'on screen until the app says otherwise (an app before 1.4.0 never does)');
  app.emit('live.shown', { shown: false });
  assert.equal(live.away(), true);
  assert.equal(back, 0);
  app.emit('live.shown', { shown: true });
  assert.deepEqual([live.away(), back], [false, 1], 'back on screen');
  app.emit('live.shown', { shown: true });
  assert.equal(back, 1, 'only a return counts');
  live.dispose();
  app.emit('live.shown', { shown: false });
  app.emit('live.shown', { shown: true });
  assert.deepEqual([live.away(), back], [false, 1], 'a page that let go hears no more');
  assert.equal(createLiveService(null, { read: () => null, act() {}, t }).away(), false, 'a browser: never away');
});

test('createLiveService: refused by Android (in the background) → asked again on the next tick', async () => {
  const { app, timers, live } = rig({ running: false, now: RIDE });
  await settle();
  assert.equal(app.ops('live.show').length, 1);
  timers.run();
  await settle();
  assert.equal(app.ops('live.show').length, 2, 'the same words, asked again');
  app.running = true;
  timers.run();
  await settle();
  timers.run();
  await settle();
  assert.equal(app.ops('live.show').length, 3, 'running now: no more asks until the words change');
  live.dispose();
});

test('createLiveService: inert in a browser and in an app without the live service (before 3.9.0)', async () => {
  const none = createLiveService(null, { read: () => RIDE, act: () => {}, t });
  none.sync();
  none.dispose();
  const { app, live, timers } = rig({ features: ['ble', 'files'], now: RIDE });
  await settle();
  live.sync();
  await settle();
  assert.deepEqual(app.sent.map((m) => m.op), ['hello'], 'an older app never hears live.*');
  assert.equal(timers.armed.size, 0);
  live.dispose();
  await settle();
  assert.deepEqual(app.sent.map((m) => m.op), ['hello']);
});

// ---- the wiring and the app's half ------------------------------------------------------------------------------------

test('app.js: the live notification follows rides, workouts, sessions and outdoor activities', () => {
  const app = read('js/app.js');
  assert.match(app, /^import '\.\/native\/install\.js';/m, 'the bridge stays the first import');
  assert.match(app, /^import \{ nativeApp \} from '\.\/native\/install\.js';/m);
  assert.match(app, /wire\(\);\n {4}startLive\(\);/);
  const body = (name) => app.slice(app.indexOf(`function ${name}(`), app.indexOf('\n}\n', app.indexOf(`function ${name}(`)));
  for (const name of ['onRideState', 'onStrengthState']) assert.match(body(name), /live\?\.sync\(\);/, name);
  assert.match(body('startLive'),
    /createLiveService\(nativeApp, \{ read: liveNow, act: liveAct, t, onShown: \(\) => rideAlert\.closeAlerts\(\) \}\)/);
  assert.match(body('startLive'), /onOutdoor\(\(\) => live\?\.sync\(\)\)/);
  assert.match(body('onLockLost'), /live\?\.dispose\(\);/);
  assert.match(body('liveNow'), /kind: 'session', paused: false, pausable: false/);
  assert.match(body('liveAct'), /if \(pin\) go\(pin\);/, 'End opens the activity’s own screen');
  assert.ok(read('sw.js').includes("'./js/native/live.js',"), 'precached');
});

test('the Android app: the foreground service, its permissions and types; hello lists live; End opens the app', () => {
  const manifest = read('android/app/src/main/AndroidManifest.xml');
  for (const p of ['FOREGROUND_SERVICE', 'FOREGROUND_SERVICE_CONNECTED_DEVICE', 'FOREGROUND_SERVICE_LOCATION',
    'WAKE_LOCK', 'POST_NOTIFICATIONS']) {
    assert.ok(manifest.includes(`android:name="android.permission.${p}"`), p);
  }
  assert.match(manifest, /android:name="\.LiveService"[\s\S]*?android:exported="false"[\s\S]*?android:foregroundServiceType="connectedDevice\|location"[\s\S]*?android:stopWithTask="true"/);
  const dir = 'android/app/src/main/java/io/github/didierduval/momentum';
  const live = read(`${dir}/Live.kt`);
  for (const op of ['"live.show"', '"live.stop"', 'PARTIAL_WAKE_LOCK', 'FOREGROUND_SERVICE_IMMEDIATE', 'CATEGORY_WORKOUT',
    '"live.action"']) assert.ok(live.includes(op), op);
  assert.match(read(`${dir}/NativeBridge.kt`), /"open",\s*"live"[,)]/);
  assert.match(read(`${dir}/MainActivity.kt`), /intent\.action == Live\.ACTION_END/);
  assert.match(read(`${dir}/AppWebView.kt`), /if \(keepShown && visibility != View\.VISIBLE\) return/);
  for (const lang of ['values', 'values-fr', 'values-de']) {
    assert.match(read(`android/app/src/main/res/${lang}/strings.xml`), /name="channel_live"/, lang);
  }
});

test('the Android app (found on the Pixel): the service only from on screen; the question asked once answered', () => {
  const dir = 'android/app/src/main/java/io/github/didierduval/momentum';
  // Android refuses a foreground service to an app in the background: ask only while Momentum is on screen, and a
  // ride that went live in the background gets it as soon as Momentum comes on screen
  assert.match(read(`${dir}/Live.kt`), /private fun start\(\): Boolean \{\n\s+val notice = current \?: return false\n\s+if \(!activity\.shown\) return false/);
  assert.match(read(`${dir}/Live.kt`), /fun onShown\(\) \{\n\s+if \(current != null && !requested\) start\(\)/);
  assert.match(read(`${dir}/MainActivity.kt`), /override fun onStart\(\) \{\n\s+super\.onStart\(\)\n\s+shown = true\n\s+bridge\.live\.onShown\(\)/);
  assert.match(read(`${dir}/MainActivity.kt`), /override fun onStop\(\) \{\n\s+shown = false/);
  // a question Android cancelled (the app had left the screen) is not an answer: it stays 'default', asked again
  const platform = read(`${dir}/Platform.kt`);
  assert.equal(platform.match(/putBoolean\("notifyAsked", true\)/g)?.length, 1, 'remembered in one place');
  assert.match(platform, /private fun rememberNotifyAnswer\(\) \{[\s\S]*?shouldShowRequestPermissionRationale\(Manifest\.permission\.POST_NOTIFICATIONS\)\) \{\n\s+prefs\.edit\(\)\.putBoolean\("notifyAsked", true\)/);
  assert.match(platform, /fun askNotifyOnce\(\) \{\n\s+if \(notifyAsking \|\| notifyPermission\(\) != "default"\) return/);
});

// 3.15 (app 1.4.0): cues, alerts and events buzz as the Android app's own vibration, which Android counts as a
// notification's; a tap's buzz stays the page's, touch feedback (js/ui/feedback.js setBuzzer / tapBuzz,
// js/native/phone.js buzz, Platform.kt app.vibrate; ARCHITECTURE §11.6 "Vibration for cues and alerts"). Found on the
// rider's Pixel: with touch feedback off, Android dropped every vibration of the page, alerts and workout cues included.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as fb from '../js/ui/feedback.js';
import { createPhone } from '../js/native/phone.js';
import { alertPlan } from '../js/ride/alerts.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

function withNavigator(nav, fn) {
  const desc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { value: nav, configurable: true });
  try {
    return fn();
  } finally {
    fb.setBuzzer(null);
    fb.configure({});
    if (desc) Object.defineProperty(globalThis, 'navigator', desc);
    else delete globalThis.navigator;
  }
}

test('feedback: vibrate() buzzes as the app\'s own once set, tapBuzz() stays the page\'s; both follow Vibration', () => {
  const page = [];
  const app = [];
  withNavigator({ vibrate: (p) => { page.push(p); return true; }, languages: ['en-GB'] }, () => {
    assert.equal(fb.hasBuzzer(), false);
    assert.equal(fb.vibrate([180, 90, 180]), true, 'a browser: the page\'s own');
    fb.setBuzzer((p) => app.push(p));
    assert.equal(fb.hasBuzzer(), true);
    assert.equal(fb.vibrate([180, 90, 180.4]), true);
    assert.equal(fb.vibrate(40), true, 'one pulse goes as a pattern');
    assert.equal(fb.tapBuzz(10), true, 'a tap: the page\'s own, touch feedback');
    const settings = { feedback: { haptics: false } };
    fb.configure({ getSettings: () => settings });
    assert.equal(fb.vibrate([60, 80, 60]), false, 'Vibration off');
    assert.equal(fb.tapBuzz(10), false);
    assert.equal(fb.vibrate([180, 90, 180], { force: true }), true, 'an alert\'s own switch');
    fb.handleCue({ kind: 'lap', haptic: [20, 40, 20] }, { feedback: { haptics: true } });
    assert.equal(fb.vibrate(NaN, { force: true }), false);
    fb.setBuzzer(() => { throw new Error('gone'); });
    assert.equal(fb.vibrate(30, { force: true }), false, 'a failing app breaks nothing');
    fb.setBuzzer(null);
    assert.equal(fb.hasBuzzer(), false);
    assert.equal(fb.vibrate(50, { force: true }), true, 'back to the page\'s own');
  });
  assert.deepEqual(app, [[180, 90, 180], [40], [180, 90, 180], [20, 40, 20]]);
  assert.deepEqual(page, [[180, 90, 180], 10, 50]);
});

test('phone.buzz: app.vibrate with the pattern, only from an app that says \'vibrate\' (1.4.0)', async () => {
  const calls = [];
  const bridge = (features) => ({
    ready: Promise.resolve({ features }),
    call: (op, args) => { calls.push([op, args]); return Promise.resolve(true); },
  });
  const phone = createPhone(bridge(['live', 'vibrate']));
  await phone.ready;
  assert.equal(phone.has('vibrate'), true);
  assert.equal(await phone.buzz([180, 90, 180]), true);
  const older = createPhone(bridge(['live']));
  await older.ready;
  assert.equal(await older.buzz([180]), null, 'an app before 1.4.0: the page\'s own stays');
  assert.deepEqual(calls, [['app.vibrate', { pattern: [180, 90, 180] }]]);
});

test('alertPlan: the app\'s own buzz counts as felt, so the notification stays silent; the page\'s does not', () => {
  const cfg = { notify: true, sound: false, voice: false, vibrate: true, screen: true };
  const env = { away: true, permission: 'granted' };
  assert.equal(alertPlan(cfg, env).silent, false, 'the page\'s own may be dropped (touch feedback off)');
  assert.equal(alertPlan(cfg, { ...env, buzz: true }).silent, true, 'the app\'s own buzzes: once is enough');
  assert.equal(alertPlan({ ...cfg, vibrate: false }, { ...env, buzz: true }).silent, false, 'nothing plays');
  assert.equal(alertPlan(cfg, { ...env, buzz: true, update: true }).silent, false, 'an update plays nothing');
  assert.equal(alertPlan(cfg, { ...env, buzz: true, test: true }).silent, false, 'Try the alert');
});

test('the app 1.4.0: app.vibrate as a notification\'s vibration, said in hello; the page wires it once told', () => {
  const K = 'android/app/src/main/java/io/github/didierduval/momentum/';
  const p = read(`${K}Platform.kt`);
  assert.match(p, /"app\.vibrate" -> call\.ok\(vibrate\(args\)\)/);
  const body = p.slice(p.indexOf('private fun vibrate('), p.indexOf('// ---- speech'));
  assert.match(body, /list\.optLong\(it, 0\)\.coerceIn\(0, MAX_PULSE_MS\)/);
  assert.match(body, /if \(ms\.none \{ it > 0 \}\) return false/);
  assert.match(body, /VibrationEffect\.createWaveform\(\(listOf\(0L\) \+ ms\)\.toLongArray\(\), -1\)/,
    'a waveform starts with a pause, navigator.vibrate\'s pattern with a pulse');
  assert.match(body, /VibrationAttributes\.createForUsage\(VibrationAttributes\.USAGE_NOTIFICATION\)/);
  assert.match(body, /AudioAttributes\.Builder\(\)\.setUsage\(AudioAttributes\.USAGE_NOTIFICATION\)/, 'Android 8–12');
  assert.doesNotMatch(body, /USAGE_TOUCH|USAGE_ALARM/, 'neither touch feedback nor an alarm');
  assert.match(p, /private const val MAX_PATTERN = 99 /);
  assert.match(read(`${K}NativeBridge.kt`), /"live", "auth", "vibrate"\) \+ phone\.features\(\)/);
  assert.match(read('js/ui/phone-extras.js'),
    /phone\.ready\.then\(\(\) => \{ if \(phone\.has\('vibrate'\)\) setBuzzer\(\(pattern\) => phone\.buzz\(pattern\)\); \}\);/);
  assert.match(read('js/ui/ride-alert.js'), /buzz: feedback\.hasBuzzer\(\)/);
});

test('a tap\'s buzz stays touch feedback (tapBuzz); cues, alerts and events keep vibrate()', () => {
  for (const f of ['js/ui/dom.js', 'js/ui/live-sheets.js', 'js/ui/views/ride-live.js']) {
    const s = read(f);
    assert.doesNotMatch(s, /\bvibrate\(/, `${f}: its buzzes confirm a touch`);
    assert.match(s, /^import \{ tapBuzz \} from '\.\.?\/feedback\.js';$/m, f);
  }
  assert.equal((read('js/ui/dom.js').match(/tapBuzz\(\d+\);/g) ?? []).length, 4);
  assert.equal((read('js/ui/live-sheets.js').match(/tapBuzz\(10\);/g) ?? []).length, 2);
  assert.equal((read('js/ui/views/ride-live.js').match(/tapBuzz\(10\);/g) ?? []).length, 2);
  assert.match(read('js/ui/views/ride-home.js'), /ctx\.feedback\?\.tapBuzz\?\.\(10\);/);
  // the others are cues, alerts and events: the app's own buzz there
  assert.match(read('js/ui/ride-alert.js'), /feedback\.vibrate\(ALERT_RULES\.vibrateMs, \{ force: true \}\)/);
  assert.match(read('js/ui/feedback.js'), /if \(plan\.haptic !== null\) vibrate\(plan\.haptic, \{ force: true \}\);/);
  assert.match(read('js/ui/strength-audio.js'), /ctx\?\.feedback\?\.vibrate\?\.\(plan\.haptic\)/);
  assert.match(read('js/ui/workout-audio.js'), /feedback\?\.vibrate\?\.\(cue\.haptic\)/);
  for (const f of ['js/ui/machine-run.js', 'js/ui/outdoor-run.js', 'js/ui/views/machine.js', 'js/ui/views/outdoor.js']) {
    assert.match(read(f), /\.vibrate\?\.\(\[\d+, \d+, \d+\]\)/, f);
  }
  assert.match(read('js/ui/views/diagnostics.js'), /fb\?\.vibrate\?\.\(\[40, 60, 40\], \{ force: true \}\)/,
    'Test vibration tries what cues use');
});

// 1.1 interval alerts (run: node --test tests/alerts.test.mjs; UX_SPEC §7.19, ARCHITECTURE §10 D15): the boundary
// maths (one crossing, several in one step, paused time, both at once, imperial, off, an interval changed mid-ride),
// the tracker (first sample at or after a boundary, never paused — a boundary the Pause tap's own sample reached alerts
// on the resume — one combined alert within 3 s ahead or behind, never as an update after a pause, a new ride starting
// over), bike notifications ticking a hidden ride (tickOnBikeData), the settings (defaults, validation, metres shown
// in the rider's unit, also outside that unit's stepper range), what plays where
// (visible, hidden, update, Try), the copy (headline, sub-line, voice of §9.5), the alert sound, the notification
// permission and phone notification, and sw.js's notificationclick (focus the Momentum window, else open the scope).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import {
  ALERT_RULES, AlertTracker, alertConfig, alertCopy, alertCrossing, alertDistanceCount, alertDistanceFromView,
  alertDistanceView, alertPlan, sampleAlert, unitMetres,
} from '../js/ride/alerts.js';
import { DEFAULT_SETTINGS, LIMITS, mergeSettings, patchSettings } from '../js/core/settings.js';
import * as fb from '../js/ui/feedback.js';
import { STRINGS, speech, t } from '../js/ui/strings.js';
import { alertText, closeAlerts, deliverAlert, notifyPermission, requestNotifyPermission }
  from '../js/ui/ride-alert.js';
import { tickOnBikeData } from '../js/app.js';
import { stepValue } from '../js/ui/views/settings.js';

const MI = 1609.344;
const on = (alerts = {}, units = 'metric') => alertConfig({ units, alerts: { ...DEFAULT_SETTINGS.alerts, ...alerts } });
const TIME10 = on({ timeOn: true, timeMin: 10 });
const step = (movingSec, distanceM = 0) => ({ movingSec, distanceM });

/** A ride's samples as the recorder sends them ({ index, stats }); state riding, 21.9 km/h (85 rpm × 0.258). */
function ride(startedAt = 1_764_000_000_000) {
  let i = 0;
  return (movingSec, distanceM, extra = {}) => {
    i += 1;
    const stats = { startedAt, state: 'riding', movingSec, distanceM, speed: 21.93, heartRate: 132, ...extra };
    return { index: i, stats };
  };
}

// ---- the boundary maths --------------------------------------------------------------------------------------

test('alertCrossing: one crossing, on the first sample at or after the boundary', () => {
  assert.deepEqual(alertCrossing(step(599), step(600), TIME10), { timeSec: 600, distanceM: null });
  assert.deepEqual(alertCrossing(step(598), step(599), TIME10), { timeSec: null, distanceM: null });
  assert.deepEqual(alertCrossing(step(599.4), step(600.6), TIME10).timeSec, 600);
  assert.equal(alertCrossing(step(600), step(601), TIME10).timeSec, null, 'a boundary counts once');
  assert.equal(alertCrossing(step(0), step(1), TIME10).timeSec, null, 'the ride start is not a boundary');
  assert.equal(alertCrossing(null, step(600), TIME10).timeSec, null, 'no previous sample, no crossing');
});

test('alertCrossing: several boundaries in one step (after a gap) → once, for the latest', () => {
  assert.equal(alertCrossing(step(590), step(1850), TIME10).timeSec, 1800);
  const km = on({ distanceOn: true, distanceM: 1000 });
  assert.equal(alertCrossing(step(0, 900), step(0, 4300), km).distanceM, 4000);
});

test('alertCrossing: paused time never crosses (moving time and distance stand still)', () => {
  const both = on({ timeOn: true, timeMin: 1, distanceOn: true, distanceM: 500 });
  assert.deepEqual(alertCrossing(step(59, 499), step(59, 499), both), { timeSec: null, distanceM: null });
  assert.deepEqual(alertCrossing(step(61, 520), step(60, 510), both), { timeSec: null, distanceM: null },
    'nothing counts backwards');
});

test('alertCrossing: both at once, imperial, off', () => {
  const both = on({ timeOn: true, timeMin: 1, distanceOn: true, distanceM: 500 });
  assert.deepEqual(alertCrossing(step(59, 498), step(60, 503), both), { timeSec: 60, distanceM: 500 });
  const mi = on({ distanceOn: true, distanceM: 0.5 * MI }, 'imperial');
  assert.equal(alertCrossing(step(0, 800), step(0, 806), mi).distanceM, 804.672);
  assert.equal(alertCrossing(step(0, 2410), step(0, 2416), mi).distanceM, 2414.016);
  const off = on({ timeOn: false, distanceOn: false });
  assert.deepEqual(alertCrossing(step(59, 999), step(61, 1001), off), { timeSec: null, distanceM: null });
  assert.deepEqual(alertCrossing(step(59, 999), step(61, 1001), null), { timeSec: null, distanceM: null });
});

test('alertCrossing: an interval changed mid-ride counts multiples from the ride start, from the next one on', () => {
  const five = on({ timeOn: true, timeMin: 5 });
  assert.equal(alertCrossing(step(779), step(780), five).timeSec, null, '13:00 is no multiple of 5 min');
  assert.equal(alertCrossing(step(899), step(900), five).timeSec, 900);
  const seven = on({ timeOn: true, timeMin: 7 });
  assert.equal(alertCrossing(step(839), step(840), seven).timeSec, 840, '14:00 = 2 × 7 min');
});

// ---- the tracker ---------------------------------------------------------------------------------------------

test('AlertTracker: the first sample of a ride starts it; an alert on the sample that reaches the boundary', () => {
  const tr = new AlertTracker();
  const s = ride();
  const cfg = on({ timeOn: true, timeMin: 1 });
  assert.equal(tr.step(s(2, 12), cfg), null);
  for (let sec = 3; sec < 60; sec += 1) assert.equal(tr.step(s(sec, sec * 6), cfg), null, `${sec} s`);
  const a = tr.step(s(60, 360), cfg);
  assert.deepEqual(a, { update: false, timeSec: 60, distanceM: null, movingSec: 60, distanceNow: 360, heartRate: 132,
    units: 'metric' });
  assert.equal(tr.step(s(61, 366), cfg), null);
  assert.equal(tr.step(s(120, 720), cfg).timeSec, 120);
});

test('AlertTracker: never while paused; the resume sample past the boundary alerts', () => {
  const tr = new AlertTracker();
  const s = ride();
  const cfg = on({ timeOn: true, timeMin: 1 });
  tr.step(s(57, 300), cfg);
  assert.equal(tr.step(s(59, 310, { state: 'paused' }), cfg), null);
  assert.equal(tr.step(s(59, 310, { state: 'paused' }), cfg), null);
  assert.equal(tr.step(s(61, 320), cfg).timeSec, 60, 'the back-filled resume jumps past 1:00');
});

test('AlertTracker: a gap fires once, for the latest boundary of each kind', () => {
  const tr = new AlertTracker();
  const s = ride();
  const cfg = on({ timeOn: true, timeMin: 1, distanceOn: true, distanceM: 500 });
  tr.step(s(10, 60), cfg);
  const a = tr.step(s(250, 1500), cfg);
  assert.equal(a.timeSec, 240);
  assert.equal(a.distanceM, 1500);
  assert.equal(a.update, false);
  assert.equal(tr.step(s(251, 1506), cfg), null);
});

test('AlertTracker: time and distance due within 3 s → one combined alert (next time boundary ≤ 3 s ahead)', () => {
  const tr = new AlertTracker();
  const s = ride();
  const cfg = on({ timeOn: true, timeMin: 10, distanceOn: true, distanceM: 5000 });
  tr.step(s(1190, 4990), cfg);
  const a = tr.step(s(1197, 5004), cfg);
  assert.deepEqual([a.update, a.timeSec, a.distanceM], [false, 1200, 5000], 'the distance alert takes 20:00 along');
  for (let sec = 1198; sec <= 1202; sec += 1) assert.equal(tr.step(s(sec, 5004 + sec - 1197), cfg), null, `${sec} s`);
});

test('AlertTracker: … or the next distance boundary is ≤ 3 s ahead at the current speed', () => {
  const tr = new AlertTracker();
  const s = ride();
  const cfg = on({ timeOn: true, timeMin: 10, distanceOn: true, distanceM: 5000 });
  tr.step(s(1199, 4970), cfg);
  const a = tr.step(s(1200, 4986), cfg);   // 14 m to go at 6.1 m/s ≈ 2.3 s
  assert.deepEqual([a.timeSec, a.distanceM], [1200, 5000]);
  assert.equal(tr.step(s(1201, 4992), cfg), null);
  assert.equal(tr.step(s(1203, 5004), cfg), null, '5 km was taken by the combined alert');
  const far = new AlertTracker();
  const f = ride(2);
  far.step(f(1199, 4900), cfg);
  assert.deepEqual([far.step(f(1200, 4906), cfg).distanceM], [null], '94 m (≈ 15 s) to go: time alone');
});

test('AlertTracker: the other kind within 3 s after an alert joins it as an update (no second alert)', () => {
  const tr = new AlertTracker();
  const s = ride();
  const cfg = on({ timeOn: true, timeMin: 10, distanceOn: true, distanceM: 5000 });
  tr.step(s(1199, 4950), cfg);
  const a = tr.step(s(1200, 4956, { speed: 0 }), cfg);   // no speed: no look-ahead
  assert.deepEqual([a.update, a.timeSec, a.distanceM], [false, 1200, null]);
  assert.equal(tr.step(s(1201, 4990), cfg), null);
  const u = tr.step(s(1203, 5010), cfg);
  assert.deepEqual([u.update, u.timeSec, u.distanceM, u.movingSec], [true, 1200, 5000, 1203]);
  assert.equal(tr.step(s(1204, 5016), cfg), null);
  const later = new AlertTracker();
  const l = ride(3);
  later.step(l(1199, 4950), cfg);
  later.step(l(1200, 4956, { speed: 0 }), cfg);
  const second = later.step(l(1204, 5010), cfg);
  assert.deepEqual([second.update, second.timeSec, second.distanceM], [false, null, 5000], '4 s later: its own alert');
});

test('AlertTracker: a boundary after a pause (within 3 s of moving time) is an alert of its own, not an update', () => {
  const cfg = on({ timeOn: true, timeMin: 10, distanceOn: true, distanceM: 5000 });
  const run = (pauseSec) => {
    const tr = new AlertTracker();
    const s = ride();
    tr.step(s(1199, 4950, { elapsedSec: 1199 }), cfg);
    const a = tr.step(s(1200, 4956, { speed: 0, elapsedSec: 1200 }), cfg);
    assert.deepEqual([a.update, a.timeSec, a.distanceM], [false, 1200, null]);
    if (pauseSec) {
      assert.equal(tr.step(s(1200, 4956, { state: 'paused', elapsedSec: 1201 }), cfg), null);
      assert.equal(tr.step(s(1200, 4956, { state: 'paused', elapsedSec: 1200 + pauseSec }), cfg), null);
    }
    return tr.step(s(1202, 5004, { elapsedSec: 1202 + pauseSec }), cfg);
  };
  const joined = run(0);
  assert.deepEqual([joined.update, joined.timeSec, joined.distanceM], [true, 1200, 5000], 'no pause: joins the banner');
  const own = run(300);
  assert.deepEqual([own.update, own.timeSec, own.distanceM], [false, null, 5000],
    '5 min paused in between: the 20-minute banner is long gone, so 5 km sounds and shows on its own');
});

test('AlertTracker: a boundary sample that arrives paused (the Pause tap) alerts with the resume sample', () => {
  const tr = new AlertTracker();
  const s = ride();
  const cfg = on({ timeOn: true, timeMin: 10 });
  tr.step(s(1199, 7000), cfg);
  // pause() processes the second due first (moving 20:00), then pauses: its sample is delivered paused
  assert.equal(tr.step(s(1200, 7006, { state: 'paused' }), cfg), null, 'never while paused');
  assert.equal(tr.step(s(1200, 7006, { state: 'paused' }), cfg), null);
  const a = tr.step(s(1201, 7012), cfg);
  assert.deepEqual([a.update, a.timeSec, a.movingSec], [false, 1200, 1201], 'the 20-minute alert is not lost');
  assert.equal(tr.step(s(1202, 7018), cfg), null);
});

test('tickOnBikeData: bike notifications tick the recorder only while the page is hidden during a ride', () => {
  assert.equal(tickOnBikeData({ hidden: true, rideActive: true }), true);
  assert.equal(tickOnBikeData({ hidden: false, rideActive: true }), false, 'visible: the 250 ms tick does it');
  assert.equal(tickOnBikeData({ hidden: true, rideActive: false }), false, 'no ride: nothing changes (D13)');
  assert.equal(tickOnBikeData(), false);
});

test('AlertTracker: an interval changed mid-ride takes effect at once; nothing passed is replayed', () => {
  const tr = new AlertTracker();
  const s = ride();
  tr.step(s(590, 0), TIME10);
  assert.equal(tr.step(s(600, 0), TIME10).timeSec, 600);
  const five = on({ timeOn: true, timeMin: 5 });
  assert.equal(tr.step(s(780, 0), five), null, '13:00 with "every 5 min": the 10:00 boundary is done, 15:00 is next');
  assert.equal(tr.step(s(900, 0), five).timeSec, 900);
  const off = on({ timeOn: false });
  assert.equal(tr.step(s(1200, 0), off), null);
  assert.equal(tr.step(s(1500, 0), five).timeSec, 1500, 'switched back on: from the next boundary');
});

test('AlertTracker: a new ride (or one joined mid-way after a reload) starts from its first sample', () => {
  const tr = new AlertTracker();
  const cfg = on({ timeOn: true, timeMin: 1 });
  const first = ride(10);
  tr.step(first(59, 0), cfg);
  assert.equal(tr.step(first(60, 0), cfg).timeSec, 60);
  const next = ride(20);
  assert.equal(tr.step(next(61, 0), cfg), null, 'joined at 1:01: 1:00 is not replayed');
  assert.equal(tr.step(next(119, 0), cfg), null);
  assert.equal(tr.step(next(120, 0), cfg).timeSec, 120);
  assert.equal(tr.step(null, cfg), null);
  assert.equal(tr.step({ index: 3, stats: null }, cfg), null);
});

test('AlertTracker: plain LiveStats work too, a demo ride alerts like any other, heart rate only when valid', () => {
  const tr = new AlertTracker();
  const cfg = on({ distanceOn: true, distanceM: 500 });
  const st = (distanceM, heartRate) => ({ startedAt: 5, state: 'riding', movingSec: distanceM / 6, distanceM,
    speed: 21.6, heartRate, source: 'sim' });
  tr.step(st(480, 0), cfg);
  const a = tr.step(st(501, 0), cfg);
  assert.equal(a.distanceM, 500);
  assert.equal(a.heartRate, null, 'a 0 heart rate is no reading');
  tr.step(st(990, 150), cfg);
  assert.equal(tr.step(st(1002, 151.6), cfg).heartRate, 152);
});

// ---- settings ------------------------------------------------------------------------------------------------

test('settings.alerts: defaults, validation, and alertConfig() in canonical units', () => {
  assert.deepEqual(DEFAULT_SETTINGS.alerts, { timeOn: false, timeMin: 10, distanceOn: false, distanceM: null,
    screen: true, sound: true, voice: false, vibrate: true, notify: false, timeLap: false, distanceLap: false,
    hrOn: false, hrBpm: 160 });
  const a = (alerts) => mergeSettings({ alerts }).alerts;
  assert.deepEqual(a({ timeMin: 0 }).timeMin, 1);
  assert.deepEqual(a({ timeMin: 500 }).timeMin, 120);
  assert.deepEqual(a({ timeMin: 12.4 }).timeMin, 12);
  assert.deepEqual(a({ timeMin: 'x' }).timeMin, 10);
  assert.equal(a({ distanceM: 100 }).distanceM, 500);
  assert.equal(a({ distanceM: 1e6 }).distanceM, 100_000);
  assert.equal(a({ distanceM: 804.6721 }).distanceM, 804.672);
  assert.equal(a({ distanceM: '1000' }).distanceM, null);
  assert.equal(a({ timeOn: 'yes', notify: 1 }).timeOn, false);
  assert.equal(a({ notify: 1 }).notify, false);
  assert.equal(patchSettings(DEFAULT_SETTINGS, { alerts: { voice: true } }).alerts.voice, true);
  assert.equal(patchSettings(DEFAULT_SETTINGS, { alerts: { voice: true } }).alerts.sound, true, 'a patch merges');
  assert.deepEqual(LIMITS.alertTimeMin, { min: 1, max: 120, step: 1 });
  assert.deepEqual([LIMITS.alertDistanceKm.max, LIMITS.alertDistanceMi.max, LIMITS.alertDistanceKm.step],
    [100, 60, 0.5]);

  const cfg = alertConfig(mergeSettings({}));
  assert.deepEqual(cfg, { timeSec: null, distanceM: null, hrBpm: null, screen: true, sound: true, voice: false,
    vibrate: true, notify: false, units: 'metric' });
  assert.equal(on({ hrOn: true, hrBpm: 150 }).hrBpm, 150, '2.11.0: the heart-rate limit');
  assert.equal(on({ distanceOn: true }).distanceM, 1000, 'a distance never chosen: 1 km');
  assert.equal(on({ distanceOn: true }, 'imperial').distanceM, MI, '… or 1 mi in imperial');
  assert.equal(on({ distanceOn: true, distanceM: 5000 }, 'imperial').distanceM, 5000, 'chosen metres stay');
  assert.equal(on({ timeOn: true, timeMin: 3 }).timeSec, 180);
  assert.equal(alertConfig(null).timeSec, null);
});

test('Settings › Alerts › Distance alert: metres shown in the rider\'s unit, to 0.1; 0.5–100 km / 0.5–60 mi', () => {
  assert.deepEqual(alertDistanceView(null, 'metric'),
    { value: 1, unit: 'km', min: 0.5, max: 100, step: 0.5, decimals: 1 });
  assert.deepEqual(alertDistanceView(null, 'imperial'),
    { value: 1, unit: 'mi', min: 0.5, max: 60, step: 0.5, decimals: 1 });
  assert.equal(alertDistanceView(2500, 'metric').value, 2.5);
  assert.equal(alertDistanceView(804.672, 'imperial').value, 0.5);
  assert.ok(Math.abs(alertDistanceView(1000, 'imperial').value - 0.621371) < 1e-6, 'off the 0.5 grid until stepped');
  // kept from metric outside the imperial range: shown as it is (as the row says), the range widened to hold it
  const low = alertDistanceView(500, 'imperial');
  assert.ok(Math.abs(low.value - 0.310686) < 1e-6 && low.min === low.value && low.max === 60, 'never clamped to 0.5');
  assert.equal(stepValue(low.value, 1, low), 0.5, '+ goes to 0.5 mi');
  assert.equal(stepValue(low.value, -1, low), low.value, '− stays');
  assert.equal(alertDistanceCount(500, 'imperial'), 0.3);
  const high = alertDistanceView(100_000, 'imperial');
  assert.ok(Math.abs(high.value - 62.137119) < 1e-6 && high.max === high.value && high.min === 0.5);
  assert.deepEqual(alertDistanceView(500, 'metric'), { value: 0.5, unit: 'km', min: 0.5, max: 100, step: 0.5,
    decimals: 1 }, 'inside the range: the range as it is');
  assert.equal(alertDistanceFromView(0.5, 'imperial'), 804.672);
  assert.equal(alertDistanceFromView(2.5, 'metric'), 2500);
  assert.equal(alertDistanceFromView(null, 'metric'), null);
  assert.equal(alertDistanceCount(null, 'imperial'), 1);
  assert.equal(alertDistanceCount(1000, 'imperial'), 0.6);
  assert.equal(alertDistanceCount(5000, 'imperial'), 3.1);
  assert.equal(alertDistanceCount(804.672, 'metric'), 0.8);
  assert.equal(alertDistanceCount(2500, 'metric'), 2.5);
  assert.equal(unitMetres('imperial'), MI);
  const n = alertDistanceCount(1000, 'imperial');
  assert.equal(t('set.alerts.distance.every', { n, units: 'imperial' }), 'Every 0.6 mi');
  assert.equal(t('set.alerts.time.every', { n: 10 }), 'Every 10 min');
});

// ---- what plays where ----------------------------------------------------------------------------------------

test('alertPlan: a visible page plays the alert\'s own choices; a hidden page only notifies (on and permitted)', () => {
  const cfg = on({ timeOn: true, voice: true, notify: true });
  assert.deepEqual(alertPlan(cfg, { permission: 'granted' }),
    { banner: true, sound: true, voice: true, vibrate: true, notify: false, quiet: false, silent: false });
  assert.deepEqual(alertPlan(cfg, { hidden: true, permission: 'granted' }),
    { banner: false, sound: false, voice: false, vibrate: false, notify: true, quiet: false, silent: false });
  assert.equal(alertPlan(cfg, { hidden: true, permission: 'denied' }).notify, false);
  assert.equal(alertPlan(on({ notify: false }), { hidden: true, permission: 'granted' }).notify, false);
  assert.deepEqual(alertPlan(cfg, { update: true, permission: 'granted' }),
    { banner: true, sound: false, voice: false, vibrate: false, notify: false, quiet: true, silent: false },
    'an update: banner only');
  assert.deepEqual(alertPlan(cfg, { hidden: true, update: true, permission: 'granted' }).quiet, true);
  assert.deepEqual(alertPlan(cfg, { test: true, permission: 'granted' }),
    { banner: true, sound: true, voice: true, vibrate: true, notify: true, quiet: false, silent: false }, 'Try the alert');
  const quiet = on({ screen: false, sound: false, voice: false, vibrate: false });
  assert.deepEqual(Object.values(alertPlan(quiet, { test: true })).filter(Boolean), []);
});

test('alertPlan 3.15: the app off screen (away) — the page plays its choices, the notification comes silently', () => {
  const cfg = on({ timeOn: true, voice: true, notify: true });
  assert.deepEqual(alertPlan(cfg, { away: true, permission: 'granted' }),
    { banner: true, sound: true, voice: true, vibrate: true, notify: true, quiet: false, silent: true });
  const mute = on({ timeOn: true, notify: true, sound: false, voice: false, vibrate: false });
  assert.equal(alertPlan(mute, { away: true, permission: 'granted' }).silent, false, 'nothing plays: the notification may');
  const buzz = on({ timeOn: true, notify: true, sound: false, voice: false, vibrate: true });
  assert.deepEqual(alertPlan(buzz, { away: true, permission: 'granted' }),
    { banner: true, sound: false, voice: false, vibrate: true, notify: true, quiet: false, silent: false },
    'a vibration alone: Android may ignore the page\'s (touch feedback off, as on the rider\'s Pixel)');
  const speak = on({ timeOn: true, notify: true, sound: false, voice: true, vibrate: false });
  assert.equal(alertPlan(speak, { away: true, permission: 'granted' }).silent, true, 'the voice is heard');
  assert.equal(alertPlan(cfg, { away: true, permission: 'denied' }).notify, false);
  assert.equal(alertPlan(on({ notify: false }), { away: true, permission: 'granted' }).notify, false);
  assert.deepEqual(alertPlan(cfg, { away: true, update: true, permission: 'granted' }),
    { banner: true, sound: false, voice: false, vibrate: false, notify: true, quiet: true, silent: false },
    'an update: replaced quietly');
  assert.deepEqual(alertPlan(cfg, { away: true, hidden: true, permission: 'granted' }),
    { banner: false, sound: false, voice: false, vibrate: false, notify: true, quiet: false, silent: false },
    'a hidden page (Chrome) stays as it was');
  assert.equal(alertPlan(cfg, { away: true, test: true, permission: 'granted' }).silent, false, 'Try the alert sounds');
});

test('alertPlan: the alert\'s own switches ignore the general Sounds / Vibration / Spoken updates switches', () => {
  const settings = mergeSettings({ feedback: { sounds: false, haptics: false, voice: false },
    alerts: { timeOn: true, voice: true } });
  const plan = alertPlan(alertConfig(settings));
  assert.deepEqual([plan.sound, plan.vibrate, plan.voice], [true, true, true]);
  assert.equal(fb.channelOn(settings, 'sounds'), false, 'the cues stay quiet');
});

// ---- copy ----------------------------------------------------------------------------------------------------

test('alert copy (UX §7.19, §9.5): headline, sub-line with the other numbers, the spoken text', () => {
  const time = { timeSec: 1200, distanceM: null, movingSec: 1201, distanceNow: 6420, heartRate: 132, units: 'metric' };
  assert.deepEqual(alertText(time), { icon: 'clock', headline: '20 minutes', sub: '6.4 km · 132 bpm',
    spoken: '20 minutes. 6.4 kilometres. Heart rate 132.' });
  const dist = { timeSec: null, distanceM: 5000, movingSec: 912, distanceNow: 5003, heartRate: 132, units: 'metric' };
  assert.deepEqual(alertText(dist), { icon: 'route', headline: '5 km', sub: '15:12 · 132 bpm',
    spoken: '5 kilometres. 15 minutes. Heart rate 132.' });
  const both = { ...dist, timeSec: 1200 };
  assert.deepEqual(alertText(both), { icon: 'clock', headline: '20 minutes · 5 km', sub: '132 bpm',
    spoken: '20 minutes. 5 kilometres. Heart rate 132.' });
  assert.deepEqual(alertText({ ...both, heartRate: null }).sub, '', 'parts without data are left out');
  assert.deepEqual(alertText({ ...time, heartRate: null }), { icon: 'clock', headline: '20 minutes', sub: '6.4 km',
    spoken: '20 minutes. 6.4 kilometres.' });
  assert.deepEqual(alertText({ ...time, distanceNow: 0 }).sub, '132 bpm');
  assert.equal(alertText({ ...time, timeSec: 60 }).headline, '1 minute');
  assert.equal(alertText({ ...time, timeSec: 5400 }).spoken, '1 hour 30 minutes. 6.4 kilometres. Heart rate 132.');
  const mi = { timeSec: null, distanceM: 3 * 804.672, movingSec: 610, distanceNow: 2415, heartRate: null,
    units: 'imperial' };
  assert.deepEqual(alertText(mi), { icon: 'route', headline: '1.5 mi', sub: '10:10',
    spoken: '1.5 miles. 10 minutes.' });
  assert.equal(alertText({ ...time, units: 'imperial' }).sub, '4.0 mi · 132 bpm');
  assert.equal(alertCopy(both).speech.key, 'alert.both');
  assert.equal(t('alert.notify', { headline: '20 minutes', sub: '6.4 km · 132 bpm' }), '20 minutes · 6.4 km · 132 bpm');
  assert.equal(t('alert.notify', { headline: '20 minutes', sub: '' }), '20 minutes');
  assert.equal(speech('alert.time', { minutes: { sec: 60 } }), '1 minute.');
  assert.equal(STRINGS['sr.alertClose'], 'Closes the alert');
});

test('sampleAlert (Try the alert): the headline the intervals give, no ride numbers', () => {
  const s = (alerts, units = 'metric') => alertText(sampleAlert(mergeSettings({ units, alerts })));
  assert.deepEqual(s({}), { icon: 'clock', headline: '10 minutes', sub: '', spoken: '10 minutes.' });
  assert.equal(s({ timeMin: 25 }).headline, '25 minutes');
  assert.equal(s({ distanceOn: true }).headline, '1 km');
  assert.equal(s({ distanceOn: true }, 'imperial').headline, '1 mi');
  assert.equal(s({ timeOn: true, timeMin: 1, distanceOn: true, distanceM: 500 }).headline, '1 minute · 0.5 km');
  assert.equal(s({ timeOn: true, timeMin: 1, distanceOn: true, distanceM: 500 }).spoken, '1 minute. 0.5 kilometres.');
});

// ---- sound, vibration, rules ---------------------------------------------------------------------------------

test('the alert sound is its own (not the lap sound), short and gentle; the vibration is 180-90-180 ms', () => {
  assert.ok(fb.SOUND_KINDS.includes('alert'));
  const len = fb.soundLength('alert');
  assert.ok(len > 0 && len < 400, `${len} ms`);
  assert.notDeepEqual(fb.SOUNDS.alert, fb.SOUNDS.lap);
  for (const n of fb.SOUNDS.alert) {
    assert.ok(n.f >= 200 && n.f <= 2000 && n.gain > 0 && n.gain <= 0.15 && n.on >= 20 && n.rel >= 20);
  }
  assert.deepEqual(ALERT_RULES.vibrateMs, [180, 90, 180]);
  assert.equal(fb.normalizePattern(ALERT_RULES.vibrateMs).length, 3);
  assert.deepEqual([ALERT_RULES.combineSec, ALERT_RULES.bannerMs, ALERT_RULES.tag], [3, 6000, 'momentum-alert']);
  assert.equal(ALERT_RULES.soundLateMs, 1500, 'it may start late after waking the audio, unlike a cue (400 ms)');
});

// ---- the phone notification ----------------------------------------------------------------------------------

/** Swap browser globals for one test (Node has its own navigator getter, so define over it). */
async function withGlobals(globals, fn) {
  const saved = {};
  for (const [k, v] of Object.entries(globals)) {
    saved[k] = Object.getOwnPropertyDescriptor(globalThis, k);
    Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
  }
  try {
    return await fn();
  } finally {
    for (const [k, d] of Object.entries(saved)) {
      if (d) Object.defineProperty(globalThis, k, d);
      else delete globalThis[k];
    }
  }
}

test('notifyPermission / requestNotifyPermission: the Notifications API state; never rejects', async () => {
  assert.equal(notifyPermission(), 'unsupported');
  assert.equal(await requestNotifyPermission(), 'unsupported');
  const N = function Notification() {};
  N.permission = 'default';
  N.requestPermission = () => { N.permission = 'denied'; return Promise.resolve('denied'); };
  await withGlobals({ Notification: N }, async () => {
    assert.equal(notifyPermission(), 'default');
    assert.equal(await requestNotifyPermission(), 'denied');
    assert.equal(notifyPermission(), 'denied');
    N.requestPermission = () => { throw new Error('no gesture'); };
    assert.equal(await requestNotifyPermission(), 'denied');
    N.permission = 'granted';
    assert.equal(notifyPermission(), 'granted');
  });
});

test('deliverAlert on a hidden page: only the phone notification (title, tag, renotify, app icon)', async () => {
  const shown = [];
  const reg = {
    showNotification: async (title, opts) => { shown.push({ title, ...opts }); },
    getNotifications: async () => shown.map(() => ({ close() {} })),
  };
  const N = function Notification() {};
  N.permission = 'granted';
  N.requestPermission = async () => 'granted';
  const doc = { visibilityState: 'hidden', addEventListener() {}, getElementById: () => null };
  await withGlobals({ Notification: N, document: doc, location: { href: 'https://example.test/app/?db=x#/ride' },
    navigator: { serviceWorker: { getRegistration: async () => reg } } }, async () => {
    const ctx = { settings: mergeSettings({ alerts: { timeOn: true, notify: true } }) };
    const alert = { update: false, timeSec: 1200, distanceM: null, movingSec: 1200, distanceNow: 6400, heartRate: 132,
      units: 'metric' };
    const plan = deliverAlert(alert, ctx);
    assert.deepEqual(plan,
      { banner: false, sound: false, voice: false, vibrate: false, notify: true, quiet: false, silent: false });
    await new Promise((r) => setTimeout(r, 0));
    assert.deepEqual(shown, [{ title: 'Momentum', body: '20 minutes · 6.4 km · 132 bpm', tag: 'momentum-alert',
      renotify: true, icon: 'https://example.test/app/assets/icons/icon-192.png' }]);
    deliverAlert({ ...alert, update: true, distanceM: 5000 }, ctx);
    await new Promise((r) => setTimeout(r, 0));
    assert.deepEqual([shown[1].body, shown[1].renotify], ['20 minutes · 5 km · 132 bpm', false], 'an update: quietly');
    const off = { settings: mergeSettings({ alerts: { timeOn: true, notify: false } }) };
    assert.equal(deliverAlert(alert, off).notify, false);
    assert.equal(deliverAlert(null, ctx), null);
  });
});

test('deliverAlert 3.15: the app off screen — played in the page, notified with the Now line, silently when it sounds', async () => {
  const shown = [];
  const closed = [];
  const reg = {
    showNotification: async (title, opts) => { shown.push({ title, ...opts }); },
    getNotifications: async () => shown.map(() => ({ close() { closed.push(1); } })),
  };
  const N = function Notification() {};
  N.permission = 'granted';
  N.requestPermission = async () => 'granted';
  const doc = { visibilityState: 'visible', addEventListener() {}, getElementById: () => null };
  await withGlobals({ Notification: N, document: doc, location: { href: 'https://example.test/app/#/ride' },
    navigator: { serviceWorker: { getRegistration: async () => reg } } }, async () => {
    const ctx = { settings: mergeSettings({ alerts: { timeOn: true, notify: true, screen: false, sound: true,
      voice: false, vibrate: true } }) };
    const alert = { update: false, timeSec: 1200, distanceM: null, movingSec: 1200, distanceNow: 6400, heartRate: 132,
      units: 'metric' };
    assert.equal(deliverAlert(alert, ctx).notify, false, 'on screen: the page alone');
    const plan = deliverAlert(alert, ctx, { away: true, now: () => ['180 W', '142 bpm'] });
    assert.deepEqual([plan.sound, plan.vibrate, plan.notify, plan.silent], [true, true, true, true]);
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(shown.length, 1);
    assert.equal(shown[0].body, '20 minutes · 6.4 km · 132 bpm\nNow 180 W · 142 bpm');
    assert.equal(shown[0].silent, true);
    ctx.settings = mergeSettings({ alerts: { timeOn: true, notify: true, screen: false, sound: false, voice: false,
      vibrate: true } });
    assert.equal(deliverAlert(alert, ctx, { away: true }).silent, false, 'a vibration alone: the notification buzzes');
    await new Promise((r) => setTimeout(r, 0));
    assert.deepEqual([shown.length, 'silent' in shown[1]], [2, false]);
    await closeAlerts();
    assert.equal(closed.length, shown.length, 'back on screen: closed');
  });
});

// ---- sw.js: notificationclick --------------------------------------------------------------------------------

function loadSw(windows, { canOpen = true } = {}) {
  const listeners = {};
  const calls = { focused: [], opened: [] };
  const self = {
    location: new URL('https://example.test/app/sw.js'),
    addEventListener: (type, fn) => { listeners[type] = fn; },
    clients: {
      matchAll: async (opts) => { calls.matchAll = opts; return windows; },
      openWindow: canOpen ? async (url) => { calls.opened.push(url); } : undefined,
      claim: async () => {},
    },
  };
  for (const w of windows) w.focus = async () => { calls.focused.push(w.url); };
  vm.runInContext(readFileSync(new URL('../sw.js', import.meta.url), 'utf8'),
    vm.createContext({ self, caches: {}, fetch: async () => null, URL, console: { warn() {}, log() {} } }));
  const click = async () => {
    let waited = null;
    let closed = false;
    listeners.notificationclick({ notification: { tag: ALERT_RULES.tag, close() { closed = true; } },
      waitUntil(p) { waited = p; } });
    await waited;
    return closed;
  };
  return { calls, click };
}

test('sw.js notificationclick: closes it and focuses the open Momentum window (never another app\'s)', async () => {
  const sw = loadSw([{ url: 'https://example.test/other-app/', focused: false, visibilityState: 'visible' },
    { url: 'https://example.test/app/?db=x#/ride', focused: false, visibilityState: 'hidden' }]);
  assert.equal(await sw.click(), true);
  assert.deepEqual(sw.calls.focused, ['https://example.test/app/?db=x#/ride']);
  assert.deepEqual(sw.calls.opened, []);
  // (copied out of the vm realm, whose Object prototype differs)
  assert.deepEqual({ ...sw.calls.matchAll }, { type: 'window', includeUncontrolled: true });
});

test('sw.js notificationclick: no Momentum window → opens the scope', async () => {
  const sw = loadSw([{ url: 'https://example.test/other-app/', focused: true, visibilityState: 'visible' }]);
  await sw.click();
  assert.deepEqual(sw.calls.focused, []);
  assert.deepEqual(sw.calls.opened, ['https://example.test/app/']);
  const none = loadSw([], { canOpen: false });
  await none.click();
  assert.deepEqual(none.calls.opened, []);
});

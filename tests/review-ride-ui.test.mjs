// Review fixes on the ride screens (home, live, sheets): the Back guard's history gestures (lifecycle-1), the
// no-service bike card (ux-5), the strap sheet's connect errors (ble-3), the heart-rate calories "est." rule
// (stats-3), the explanation copy (stats-6), the landscape goal-reached sub-line and ring label (ux-15, ux-16), the
// hidden-page gap meter (lifecycle-3) and the heart-rate tile's spoken reason (ux-3).
// Run: node --test tests/review-ride-ui.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  gapMeter, gestureTracker, headerSub, isActivationEvent, longestGapSec, ringLabel, ringState,
} from '../js/ui/views/ride-live.js';
import { offlineModel } from '../js/ui/views/ride-home.js';
import { strapErrorKey } from '../js/ui/sheets.js';
import { explainParams, isEstimated, kcalEstimated, kcalMayBeEstimated, sofarCells } from '../js/ui/live-sheets.js';
import { rideEstimates } from '../js/ui/views/detail.js';
import { closeTopOverlay, sheet } from '../js/ui/dom.js';
import { STRINGS, explain, t } from '../js/ui/strings.js';
import { goalProgress, hrZones } from '../js/ride/metrics.js';

// ---- lifecycle-1: history pushes only after an activation that followed the browser's last Back -------------------

test('isActivationEvent: keydown (not Esc or a bare modifier) and pointerup, confirmed by userActivation', () => {
  const on = { isActive: true };
  assert.equal(isActivationEvent({ type: 'keydown', key: 'a' }, on), true);
  assert.equal(isActivationEvent({ type: 'keydown', key: 'Enter' }, on), true);
  assert.equal(isActivationEvent({ type: 'keydown', key: 'Escape' }, on), false, 'Esc never grants an activation');
  assert.equal(isActivationEvent({ type: 'keydown', key: 'Shift' }, on), false);
  assert.equal(isActivationEvent({ type: 'pointerup' }, on), true);
  assert.equal(isActivationEvent({ type: 'pointerdown' }, on), false, 'touch activates at pointerup, not pointerdown');
  assert.equal(isActivationEvent({ type: 'click' }, on), false);
  assert.equal(isActivationEvent({ type: 'pointerup' }, { isActive: false }), false);
  assert.equal(isActivationEvent({ type: 'pointerup' }, null), true, 'no userActivation API: trust the event type');
  assert.equal(isActivationEvent(null, on), false);
});

/** A fake window with the Navigation API (or without it). */
function fakeWindow({ navigation = true } = {}) {
  const win = new EventTarget();
  if (navigation) win.navigation = new EventTarget();
  const fire = (target, type, props = {}) => target.dispatchEvent(Object.assign(new Event(type), props));
  return {
    win,
    tap: () => fire(win, 'pointerup'),
    key: (key) => fire(win, 'keydown', { key }),
    userBack: () => fire(win.navigation, 'navigate', { navigationType: 'traverse', userInitiated: true }),
    scriptBack: () => fire(win.navigation, 'navigate', { navigationType: 'traverse', userInitiated: false }),
    push: () => fire(win.navigation, 'navigate', { navigationType: 'push', userInitiated: true }),
    popstate: () => fire(win, 'popstate'),
  };
}

test('gestureTracker: a push is allowed only after a tap or key press that came after the user\'s last Back', () => {
  const w = fakeWindow();
  const tr = gestureTracker(w.win, { isActivation: (ev) => isActivationEvent(ev, { isActive: true }) });
  assert.equal(tr.pushAllowed(), false, 'nothing yet (a ?demo=1 link auto-starts with no tap at all)');
  w.tap();
  assert.equal(tr.pushAllowed(), true, 'the Start ride / Demo ride tap');
  w.userBack();
  assert.equal(tr.pushAllowed(), false, 'tap History, system Back to Ride, pedal: the auto-start may not push');
  w.key('Escape');
  assert.equal(tr.pushAllowed(), false, 'Esc is no activation');
  w.key('l');
  assert.equal(tr.pushAllowed(), true);
  w.scriptBack();
  assert.equal(tr.pushAllowed(), true, 'a script history.back() does not cancel the activation');
  w.push();
  assert.equal(tr.pushAllowed(), true);
  tr.dispose();
  w.userBack();
  assert.equal(tr.pushAllowed(), true, 'disposed: no longer listening');
});

test('gestureTracker without the Navigation API counts every popstate that reaches window as a Back', () => {
  const w = fakeWindow({ navigation: false });
  const tr = gestureTracker(w.win, { isActivation: () => true });
  w.tap();
  assert.equal(tr.pushAllowed(), true);
  w.popstate();
  assert.equal(tr.pushAllowed(), false);
  w.tap();
  assert.equal(tr.pushAllowed(), true);
  tr.dispose();
});

test('dom.js: a sheet can open without a history entry, and Back outside history closes the top overlay', () => {
  assert.equal(typeof closeTopOverlay, 'function');
  assert.equal(typeof sheet, 'function');
  assert.equal(closeTopOverlay(), false, 'nothing open');
});

// ---- ux-5: after "no-service" the chooser leads, never Reconnect to the same wrong device --------------------------

test('offlineModel: a held device without a ride service makes the chooser the primary action', () => {
  const first = offlineModel({ known: false, canReconnect: true, errorCode: 'no-service' });
  assert.deepEqual(first.primary, { action: 'connect', key: 'bike.find', icon: 'bluetooth' });
  assert.equal(first.chooseOther, false);
  assert.equal(first.chooseHint, false);
  assert.deepEqual(first.error, { key: 'err.noService', plain: false });
  assert.deepEqual(first.errorActions, ['showAll', 'diagnostics']);
  const known = offlineModel({ known: true, canReconnect: true, errorCode: 'no-service' });
  assert.deepEqual(known.primary, { action: 'connect', key: 'bike.connect', icon: 'bluetooth' });
  assert.equal(known.chooseOther, false);
  assert.equal(known.chooseHint, true, '"In the list, choose ‘TEB6’" helps pick the right entry');
  // unchanged: a held device after other errors still reconnects
  assert.equal(offlineModel({ known: true, canReconnect: true, errorCode: 'gatt' }).primary.action, 'reconnect');
  assert.equal(offlineModel({ known: true, canReconnect: true }).primary.action, 'reconnect');
  assert.equal(offlineModel({ known: true, canReconnect: true, errorCode: 'no-service', demo: true }).primary.action,
    'reconnect', 'the simulator never shows connect errors');
});

// ---- ble-3: the strap sheet says why a connect failed ---------------------------------------------------------------

test('strapErrorKey: the reason of the last failed strap connect while the strap rests', () => {
  assert.equal(strapErrorKey('error', 'gatt'), 'strap.err.gatt');
  assert.equal(strapErrorKey('error', 'timeout'), 'strap.err.timeout');
  assert.equal(strapErrorKey('disconnected', 'gatt'), 'strap.err.gatt', 'retries given up');
  assert.equal(strapErrorKey('error', 'permission'), 'err.permission');
  assert.equal(strapErrorKey('error', 'permission-location'), 'err.permissionLegacy');
  assert.equal(strapErrorKey('idle', 'bt-off'), 'strap.err.btOff');
  assert.equal(strapErrorKey('error', 'no-service'), 'strap.err.noService');
  assert.equal(strapErrorKey('error', 'cancelled'), null, 'the hint already says what to do');
  assert.equal(strapErrorKey('error', null), null);
  assert.equal(strapErrorKey('connecting', 'gatt'), null);
  assert.equal(strapErrorKey('connected', 'gatt'), null);
  for (const code of ['gatt', 'timeout', 'bt-off', 'no-service']) {
    const key = strapErrorKey('error', code);
    assert.equal(typeof STRINGS[key], 'string', key);
    assert.doesNotMatch(STRINGS[key], /Connect bike|the bike/, `${key} talks about the strap`);
  }
});

// ---- stats-3: heart-rate calories carry "est." live exactly when the summary will --------------------------------

test('kcalEstimated follows the summary rule (seconds without heart rate fall back to estimated power)', () => {
  const grips = { power: 'estimate', kcal: 'hr', hr: 'grips', speed: 'cadence' };
  assert.equal(isEstimated('kcal', grips, 0.6), true, 'grip contact came and went');
  assert.equal(isEstimated('kcal', grips, 1), false, 'every second had a heart rate');
  assert.equal(isEstimated('kcal', grips, null), false, 'live, before the first recorded second');
  assert.equal(isEstimated('kcal', grips), false);
  for (const sources of [grips, { ...grips, kcal: 'power' }, { ...grips, power: 'bike' }, { ...grips, kcal: null }]) {
    for (const cov of [0, 0.4, 0.99, 1]) {
      assert.equal(kcalEstimated(sources, cov), rideEstimates({ sources, summary: { hrCoverage: cov } }).kcal,
        `${JSON.stringify(sources)} at coverage ${cov}`);
    }
  }
  assert.equal(kcalMayBeEstimated(grips), true);
  assert.equal(kcalMayBeEstimated({ ...grips, kcal: 'power' }), true);
  assert.equal(kcalMayBeEstimated({ ...grips, power: 'bike' }), false);
  const cell = (cov) => sofarCells({ kcal: 120, movingSec: 600, hrCoverage: cov }, { sources: grips })
    .find((c) => c.metric === 'kcal');
  assert.equal(cell(0.6).est, true, 'paused-sheet Calories cell');
  assert.equal(cell(1).est, false);
});

// ---- stats-6: the explanations describe the numbers shown ----------------------------------------------------------

test('heart-rate-reserve zones get their own "how it\'s worked out"', () => {
  const params = { maxHr: 185, restHr: 55, from: t('dq.from.user') };
  const hrr = explain('hrZone', { hrr: true, params });
  assert.match(hrr.how, /heart-rate reserve/);
  assert.match(hrr.how, /max 185 bpm \(set by you\) minus resting 55 bpm/);
  assert.match(hrr.how, /Z2 60 %/);
  // the text's arithmetic is the zone table's: Z2 starts at resting + 60 % of the reserve
  assert.equal(hrZones(185, 55, 'hrr')[1].min, 55 + 0.6 * (185 - 55));
  assert.match(explain('hrZone', { params }).how, /^Based on your max heart rate \(185 bpm, set by you\)/);
  assert.equal(explain('powerZone', { hrr: true }).how, explain('powerZone').how, 'only heart-rate zones change');
  assert.equal(explainParams('hrZone', { restHr: 55.4 }).restHr, 55);
  assert.equal('restHr' in explainParams('hrZone', {}), false);
});

test('paused time and average power explanations match how they are computed (D6)', () => {
  assert.doesNotMatch(STRINGS['explain.paused.how'], /moving time/);
  assert.match(STRINGS['explain.paused.how'], /paused, automatically or by you/);
  assert.match(STRINGS['explain.avgPower.how'], /recorded time/);
  assert.match(STRINGS['explain.avgPower.how'], /0 W/);
});

// ---- ux-15 / ux-16: landscape goal reached, ring label --------------------------------------------------------------

test('landscape sub-line says done when the goal is reached, for every goal type', () => {
  const time = { type: 'time', value: 1800, zone: null };
  assert.equal(headerSub({ goal: time, progress: goalProgress(time, { movingSec: 1834 }), landscape: true }), '+0:34 · done');
  const km = { type: 'distance', value: 10000, zone: null };
  assert.equal(headerSub({ goal: km, progress: goalProgress(km, { distanceM: 10400 }), landscape: true }), '+0.4 km · done');
  const kcal = { type: 'kcal', value: 300, zone: null };
  assert.equal(headerSub({ goal: kcal, progress: goalProgress(kcal, { kcal: 312 }), landscape: true }), '+12 kcal · done');
  assert.equal(headerSub({ goal: time, progress: goalProgress(time, { movingSec: 1834 }), landscape: true, paused: true }),
    'Paused');
});

test('ringLabel says the percent once, the same in both orientations', () => {
  const time = { type: 'time', value: 1800, zone: null };
  const progress = goalProgress(time, { movingSec: 1834 });
  const r = ringState({ progress });
  const label = ringLabel(r.pct, { goal: time, progress, demo: true, landscape: true });
  assert.equal(label, ringLabel(r.pct, { goal: time, progress, demo: true }));
  assert.equal(label, '102% · Demo · +0:34 · 30 min done');
  const week = { minutes: 0, goal: 150 };
  const free = ringLabel(ringState({ week }).pct, { week, landscape: true });
  assert.equal(free, '0% · Free ride · 0 of 150 min this week');
  assert.doesNotMatch(free, /0% · 0%/);
  assert.equal(ringLabel(null, { week: null }), headerSub({}));
});

// ---- lifecycle-3: the hidden-page gap is a running maximum ----------------------------------------------------------

test('gapMeter: thousands of notifications while hidden never fake a gap; a real silence still counts', () => {
  const t0 = 1_000_000;
  const busy = gapMeter(t0);
  let at = t0;
  for (let i = 0; i < 5000; i += 1) { at += 500; busy.note(at); }   // 41 min at 2 notifications per second
  for (let i = 0; i < 24; i += 1) { at += 500; busy.note(at); }     // and 12 s more
  assert.ok(busy.gapSec(at + 400) < 1, `gap ${busy.gapSec(at + 400)} s`);
  const quiet = gapMeter(t0);
  quiet.note(t0 + 1000);
  quiet.note(t0 + 16000);                                            // 15 s without data
  quiet.note(t0 + 16500);
  assert.equal(quiet.gapSec(t0 + 17000), 15);
  assert.equal(gapMeter(t0).gapSec(t0 + 12000), 12, 'the open gap until now counts');
  assert.equal(longestGapSec([1000, 2000, 14000], 0, 15000), 12);
});

// ---- ux-3: the heart-rate tile says why it shows "--" to screen readers ----------------------------------------------

test('sr.tile carries the missing-heart-rate reason', () => {
  assert.equal(t('sr.tile', { label: 'Heart rate', value: '--', unit: 'bpm', reason: t('tile.hrGrips') }),
    'Heart rate, -- bpm. Hold the grips');
  assert.equal(t('sr.tile', { label: 'Heart rate', value: 142, unit: 'bpm', n: 3, zoneName: 'Moderate' }),
    'Heart rate, 142 bpm, zone 3, Moderate');
});

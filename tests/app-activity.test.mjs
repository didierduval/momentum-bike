// 2.0 H5 — the live activity in js/app.js (ARCHITECTURE §10 D35, D36; PLAN §3.9–3.12): the 44 rideActive() call
// sites of 1.5.0 split 22 / 22 (source text), the pins other tests read kept, the pure helpers with their 1.x inputs
// as aliases (tickOnSensorData / tickOnBikeData, wantWakeLock, releasePlan, hiddenSpell), the weekly-goal base through
// activity.goalSec(), the page side of the away rule (awayFor, strengthPlumbing) end to end on a fake engine — a page
// hidden during a rest with throttled ticks, with a strap's ticks and with none at all ends the same, nothing new
// started while hidden — and once F3 has merged on the real engine, ?fast, <html data-player>, the player redirects,
// crash-recovery chain, the record completed before it is stored, the achievements by kind, and ctx.library.
// Run: node --test tests/app-activity.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as app from '../js/app.js';
import { Emitter } from '../js/core/emitter.js';
import { StrengthRecorder, STRENGTH_SNAPSHOT_KIND } from '../js/train/strength-run.js';
import { STRINGS, t } from '../js/ui/strings.js';
import { rig as recorderRig } from './recorder-rig.mjs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const APP = read('js/app.js');

/** The source of one function of app.js, from its declaration to its closing brace at column 0. */
function fnBody(name) {
  const at = APP.search(new RegExp(`\\n(?:async )?function ${name}\\(`));
  assert.ok(at >= 0, `function ${name} exists`);
  const end = APP.indexOf('\n}\n', at + 1);
  return APP.slice(at, end + 2);
}

/** app.js without its comments (the call sites only). */
const code = (src) => src.split('\n').map((l) => l.replace(/\/\/.*$/, '')).join('\n')
  .replace(/\/\*[\s\S]*?\*\//g, '');

// ---- the call sites (PLAN §3.11) ---------------------------------------------------------------------------------

const BIKE_ONLY = ['saveSettings', 'applySettings', 'onBikeState', 'setLock', 'applyLock', 'connectBike',
  'disconnectBike', 'forgetBike', 'startDemo', 'stopDemo', 'connectOnLaunch', 'setLevel', 'setGoal', 'finishRide',
  'finishFlow', 'onSaveError', 'discardFlow', 'refreshRecords'];
const ANY_ACTIVITY = ['onFreeze', 'syncRelease', 'checkBackground', 'onIdleTimer', 'release', 'onFullscreenChange',
  'onTick', 'noteSnapshot', 'syncWake', 'wantWakeNow', 'wakeRefusedToast', 'onBeforeUnload', 'back', 'render',
  'resumeLastRide', 'restoreRide', 'runCrashRecovery', 'maybeOfferUpdate', 'applyUpdate'];

test('the 44 rideActive() call sites of 1.5.0: 22 stay the bike\'s, 22 ask about any activity', () => {
  const all = code(APP);
  // 22 bike-only uses, plus activityActive's own definition and writeSnapshot's ride branch; 2.3.1 adds 3 bike-only
  // uses for Momentum without the bike (applySettings' Ride tab, connectOnLaunch; render asks liveKind())
  assert.equal(all.match(/\brideActive\(\)/g).length, 26);
  assert.match(all, /const workoutRideActive = \(\) => rideActive\(\) && recorder\.goal\?\.type === 'workout';/);
  for (const name of BIKE_ONLY) assert.match(code(fnBody(name)), /\brideActive\(\)/, `${name} stays bike-only`);
  assert.equal(code(fnBody('saveSettings')).match(/\brideActive\(\)/g).length, 1);
  assert.equal(code(fnBody('onSaveError')).match(/\brideActive\(\)/g).length, 3);
  assert.equal(code(fnBody('discardFlow')).match(/\brideActive\(\)/g).length, 2);
  for (const name of ANY_ACTIVITY) {
    const body = code(fnBody(name));
    assert.doesNotMatch(body, /\brideActive\(\)/, `${name} no longer asks about the ride alone`);
    assert.match(body, /\b(activityActive|liveKind|livePin)\(\)/, `${name} asks about any activity`);
  }
  const write = code(fnBody('writeSnapshot'));
  assert.ok(write.indexOf('!activityActive()') < write.indexOf('strengthActive()'), 'any activity first');
  assert.match(write, /if \(strengthActive\(\)\) return writeStrengthSnapshot\(\);/);
  // the hub's notifications and the SW controllerchange (inside wire() / registerServiceWorker())
  const wired = code(fnBody('wire'));
  assert.equal(wired.match(/tickOnSensorData\(\{ hidden: document\.visibilityState === 'hidden', activity: liveKind\(\) \}\)\) tickLive\(\);/g).length, 2,
    'the bike\'s and the strap\'s notifications');
  assert.match(code(fnBody('registerServiceWorker')), /if \(updateAsked && !reloading && !activityActive\(\)\)/);
});

test('pins other tests read stay byte-identical (plans 589, alerts 22, grip-hr, goal-sync)', () => {
  assert.match(APP, /if \(idleGoalFollows\(patch, rideActive\(\)\)\) safe\(\(\) => recorder\?\.setGoal\(next\.goals\.ride\), 'idle goal'\);/);
  assert.match(APP, /\nexport const tickOnBikeData = tickOnSensorData;\n/);
  assert.equal(app.tickOnBikeData, app.tickOnSensorData);
  assert.match(APP, /await refreshRecords\(\);\n {4}cleanSavedGripHr\(\);[^\n]*\n {4}repairStrength\(\);/,
    'the repair pass right after the grip clean-up');
  assert.match(APP, /if \(p\?\.restored === true \|\| p\?\.reason === 'restore'\) cleanSavedGripHr\(\);/);
  assert.match(APP, /ev\.on\('ride-saved', \(p\) => safe\(\(\) => planRideSaved\(ctx, p\?\.ride\), 'plan'\)\)/);
  assert.match(APP, /^async function boot\(\) \{\n {2}flags = [^\n]*\n {2}startTheme\(\);/m);
});

test('the away rule from every page-lifecycle handler (visibility, freeze, resume, pagehide, pageshow)', () => {
  assert.match(fnBody('onVisibility'), /^\nfunction onVisibility\(\) \{\n {2}if \(dead\) return;\n {2}syncAway\('visibilitychange'\);/,
    'first thing: hidden before the snapshot, shown before anything else on return');
  const freeze = fnBody('onFreeze');
  assert.ok(freeze.indexOf("syncAway('freeze')") < freeze.indexOf('writeSnapshot()'));
  assert.match(APP, /document\.addEventListener\('resume', \(\) => \{\n {4}syncAway\('resume'\);/);
  assert.match(APP, /window\.addEventListener\('pagehide', \(\) => \{\n {4}syncAway\('pagehide'\);[^\n]*\n {4}writeSnapshot\(\);/);
  assert.match(APP, /window\.addEventListener\('pageshow', \(\) => syncAway\('pageshow'\)\);/);
  assert.match(fnBody('syncAway'), /away\.page\(type, document\.visibilityState\)/);
});

test('wiring: ctx.strength, ctx.train, ctx.library, ctx.activity(), the engine\'s events, persistStrength', () => {
  const build = fnBody('build');
  for (const s of ['strength = new StrengthRecorder({ now: strengthNow });', 'strengthCues = new StrengthCues({ now: strengthNow });',
    'away = strengthPlumbing({ engine: strength, cues: strengthCues, now: strengthNow });', 'createLibraryStore({ kv: db.kv,',
    'activity: () => liveKind(),', 'ctx.train = createTrainController(ctx, {', 'persist: persistStrength,',
    'snapshot: () => away.snapshot(),', 'restore: (snap) => restoreStrength(snap),', 'clearSnapshot: () => clearActiveStrength(),',
    'strengthClock = fastClock(fastFactor(location.search, location.hostname));']) {
    assert.ok(build.includes(s), s);
  }
  const wired = fnBody('wire');
  assert.ok(wired.indexOf("strength.on('state', onStrengthState);") < wired.indexOf('for (const type of STRENGTH_EVENTS)'),
    'the state first (cues reset before they hear the start)');
  assert.match(wired, /startStrengthFeedback\(\{ engine: strength, cues: strengthCues, ctx \}\)/);
  assert.match(wired, /away\.heartRate\(reading\?\.heartRate\);/);
  const state = fnBody('onStrengthState');
  for (const s of ["recorder.suppressAutoStart('strength', active);", 'rootEl().dataset.player = playerAttr(liveKind());',
    'syncWake();', 'syncUnloadGuard(activityActive());', 'syncRelease();', 'maybeOfferUpdate();']) {
    assert.ok(state.includes(s), s);
  }
  const persist = fnBody('persistStrength');
  const order = ['completeStrengthRecord(record, streams', 'strengthAchievementsFor(record, earlier', 'await ctx.db.rides.put(record, streams);',
    'await clearActiveStrength();', "ctx.events.emit('ride-saved', { id: record.id, ride: record, kind: 'strength' });",
    "go(`#/ride/${encodeURIComponent(record.id)}?new=1`, { replace: true, overGuard: true });", 'maybeOfferUpdate();'];
  let at = 0;
  for (const s of order) {
    const i = persist.indexOf(s, at);
    assert.ok(i > at, `persistStrength: ${s}`);
    at = i;
  }
  assert.match(APP, /ctx\.events\.emit\('ride-saved', \{ id: ride\.id, ride, kind: 'ride' \}\);/);
  assert.match(fnBody('refreshRecords'), /const bike = rides\.filter\(isRide\);[\s\S]*metrics\.records\(bike,[\s\S]*metrics\.liveBests\(bike\)/);
  assert.match(fnBody('persistRide'), /rideAchievementsFor\(ride, earlier, ctx\.settings, \{ now: Date\.now\(\) \}\)/);
  assert.match(fnBody('startRide'), /if \(strengthActive\(\) \|\| comboActive\(\)\) return false;/);
  assert.match(fnBody('runCrashRecovery'), /recoveryChain\(stored\)/);
  assert.match(fnBody('recoverStrength'), /recorder\.suppressAutoStart\('recovery', true\);/);
});

test('copy: every run.* key app.js and the train controller use exists, in the H5 block, with its UX §9.23.1 row', () => {
  const used = new Set();
  for (const f of ['js/app.js', 'js/ui/train-controller.js']) {
    for (const m of read(f).matchAll(/'(run\.[A-Za-z.]+)'/g)) used.add(m[1]);
  }
  for (const k of ['run.snapshot.quota', 'run.snapshot.failed']) used.add(k);   // `run.${key}` of snapshotWarningKey
  assert.ok(used.size >= 14, `${used.size} keys`);
  const ux = read('docs/UX_SPEC.md');
  const s = ux.slice(ux.indexOf('\n#### 9.23.1 '), ux.indexOf('\n### 9.24 '));
  for (const k of used) {
    assert.equal(typeof STRINGS[k], 'string', k);
    assert.ok(s.includes(`| \`${k}\` | ${STRINGS[k]} |`), `UX §9.23.1 has ${k} word for word`);
  }
  for (const k of ['recover.title', 'recover.discard', 'saveErr.retry', 'common.notNow', 'common.undo', 'err.generic']) {
    assert.equal(typeof STRINGS[k], 'string', k);
  }
});

test('no ride takes over a workout: the real recorder never auto-starts under the \'strength\' suppression', () => {
  const r = recorderRig();
  r.rec.suppressAutoStart('strength', true);   // what onStrengthState does while the engine runs or is paused
  r.run(20, { cadence: 85, power: 120 });
  assert.equal(r.rec.state, 'idle', 'pedalling next to the bike during a plank starts nothing');
  r.rec.suppressAutoStart('strength', false);   // the workout saved or discarded
  r.run(8, { cadence: 85, power: 120 });
  assert.equal(r.rec.state, 'riding', 'afterwards the bike starts a ride as usual');
  // and the app's own ways in: Start ride, Resume ride, a ride's crash recovery and Undo refuse during a workout
  assert.match(fnBody('startRide'), /if \(strengthActive\(\) \|\| comboActive\(\)\) return false;/);
  assert.match(fnBody('resumeLastRide'), /if \(activityActive\(\) \|\| dead\) return false;/);
  assert.match(fnBody('restoreRide'), /if \(!validSnapshot\(snapshot\) \|\| activityActive\(\)\) return false;/);
  assert.match(fnBody('onStrengthState'), /recorder\.suppressAutoStart\('strength', active\);/);
});

test('the update toast waits for the workout: never offered or applied mid-workout, offered once it ends', () => {
  const offer = code(fnBody('maybeOfferUpdate'));
  assert.match(offer, /if \(!update\.available \|\| updateOffered \|\| activityActive\(\) \|\| dead \|\| formsUnsaved\(\)\) return;/);
  const apply = code(fnBody('applyUpdate'));
  assert.ok(apply.indexOf("dom.toast(t('run.update.later'));") < apply.indexOf('if (activityActive() || dead) return false;'),
    'a Reload tapped mid-workout says it waits…');
  assert.match(apply, /updateOffered = false;/, '… and the toast comes back at the end');
  assert.match(code(fnBody('registerServiceWorker')), /updateAsked && !reloading && !activityActive\(\)/);
  // check fix: offered once the workout is saved or gone — never when the engine merely finished (its save is still on
  // its way: a Reload then would cut it) nor on the 'idle' of a new workout loading (a toast at the Start tap)
  assert.match(code(fnBody('onStrengthState')), /\} else if \(p\?\.state === 'idle' && p\?\.reason !== 'load'\) \{\n\s+maybeOfferUpdate\(\);\n\s+\}\n\}/,
    'a discarded workout');
  assert.equal(code(fnBody('onStrengthState')).match(/maybeOfferUpdate\(\)/g).length, 1);
  const persist = code(fnBody('persistStrength'));
  assert.ok(persist.indexOf('maybeOfferUpdate();') > persist.indexOf('await ctx.db.rides.put(record, streams);'),
    'offered after the save');
  assert.match(persist, /firstSave = true;[\s\S]*dom\.toast\(t\('run\.persist\.toast'\)\);[\s\S]*if \(!firstSave\) maybeOfferUpdate\(\);/,
    'never over the first save\'s own toast (one toast at a time)');
  assert.equal(t('run.update.later'), 'The new version is offered again after your workout.');
});

test('check fix: the repair pass stops in a window that lost the one-window lock, and logs a failing record', () => {
  const repair = code(fnBody('repairStrength'));
  assert.match(repair, /await repairStrengthRecords\(ctx, \{\n\s+stop: \(\) => dead,\n\s+onError: \(err, id\) => console\.warn\('\[app\] strength repair', id, err\),\n\s+\}\);/);
  assert.match(code(fnBody('cleanSavedGripHr')), /stop: \(\) => dead,/, 'the same rule as the grip clean-up');
  assert.match(repair, /while \(repairAgain && !dead\);/);
});

// ---- pure helpers with their 1.x inputs kept ------------------------------------------------------------------------

test('tickOnSensorData: a hidden page\'s bike or strap notification ticks the live activity (tickOnBikeData = alias)', () => {
  for (const activity of ['ride', 'strength', 'combo']) {
    assert.equal(app.tickOnSensorData({ hidden: true, activity }), true, activity);
    assert.equal(app.tickOnSensorData({ hidden: false, activity }), false, `${activity}: visible, the 250 ms tick does it`);
  }
  assert.equal(app.tickOnSensorData({ hidden: true, activity: null }), false, 'nothing live: nothing to tick (D13)');
  assert.equal(app.tickOnSensorData({ hidden: true, rideActive: true }), true, 'the 1.x input');
  assert.equal(app.tickOnSensorData(), false);
  assert.equal(app.tickOnBikeData({ hidden: true, rideActive: false }), false);
});

test('wantWakeLock: a workout always holds the screen on, whatever Keep screen on says; rides as before', () => {
  const base = { keepAwake: false, bikeConnected: false, route: 'train' };
  assert.equal(app.wantWakeLock({ ...base, activity: 'strength' }), true);
  assert.equal(app.wantWakeLock({ ...base, activity: 'combo' }), true, '2.4: a session between its parts');
  assert.equal(app.wantWakeLock({ ...base, activity: 'ride' }), false, 'a ride follows the setting');
  assert.equal(app.wantWakeLock({ ...base, keepAwake: true, activity: 'ride', route: 'diagnostics' }), true);
  assert.equal(app.wantWakeLock({ ...base, keepAwake: true, rideActive: true }), true, 'the 1.x input');
  assert.equal(app.wantWakeLock({ ...base, keepAwake: true, activity: null }), false);
  assert.equal(app.wantWakeLock({ ...base, keepAwake: true, activity: null, bikeConnected: true, route: 'ride' }), true);
});

test('D13 never lets go during any activity: releasePlan and hiddenSpell take `active` beside `rideActive`', () => {
  assert.deepEqual(app.releasePlan({ bike: 'connected', hrm: 'connected', active: true }), { release: [], busy: [] });
  assert.deepEqual(app.releasePlan({ bike: 'connected', hrm: 'connected', rideActive: true }), { release: [], busy: [] });
  assert.deepEqual(app.releasePlan({ bike: 'connected', hrm: 'connected', active: false }), { release: ['bike', 'hrm'], busy: [] });
  const t0 = 1_000_000;
  assert.equal(app.hiddenSpell(null, { hidden: true, active: true, now: t0 }), null, 'a workout: no spell');
  assert.equal(app.hiddenSpell(t0, { hidden: true, active: true, now: t0 + 9 }), null, 'a workout starting ends it');
  assert.equal(app.hiddenSpell(null, { hidden: true, active: false, now: t0 }), t0, 'its end while hidden starts it');
  assert.equal(app.hiddenSpell(null, { hidden: true, rideActive: true, now: t0 }), null, 'the 1.x input');
});

test('weekBaseSec through activity.goalSec(): a ride\'s moving time and a workout\'s work time (R2 c)', () => {
  const wed = new Date(2026, 10, 25, 18, 0).getTime();
  const mon = new Date(2026, 10, 23, 7, 0).getTime();
  const rec = (id, startedAt, summary, extra = {}) => ({ id, startedAt, summary, ...extra });
  const list = [
    rec('r1', mon, { movingSec: 1200 }),
    rec('s1', mon + 3_600_000, { movingSec: 1500, workSec: 600 }, { kind: 'strength', source: 'timer' }),
    rec('s2', mon + 7_200_000, { movingSec: 900, workSec: 300 }, { kind: 'strength', source: 'sim' }),   // demo
    rec('x1', mon + 9_000_000, { movingSec: 999 }, { kind: 'yoga' }),   // a kind from a newer app counts nothing
    rec('c1', mon + 9_500_000, { movingSec: 400 }, { kind: 'cardio' }),
    rec('s3', new Date(2026, 10, 22, 9, 0).getTime(), { movingSec: 900, workSec: 900 }, { kind: 'strength' }),   // last week
  ];
  assert.equal(app.weekBaseSec(list, wed), 1200 + 600 + 400);
  assert.equal(app.weekBaseSec(list, wed, { excludeId: 'r1' }), 600 + 400);
  const cfg = app.cueConfigFor({ startedAt: wed }, { goals: { weeklyMinutes: 30 } }, list, wed);
  assert.equal(cfg.weekBaseSec, 2200, 'the live week cue starts from the workout\'s work time too');
  assert.equal(cfg.weekMetAtStart, true);
});

test('awayFor: freeze and pagehide are away; visibilitychange, resume and pageshow follow the page', () => {
  assert.equal(app.awayFor('freeze', 'visible'), true, 'a frozen page runs nothing');
  assert.equal(app.awayFor('pagehide', 'visible'), true);
  assert.equal(app.awayFor('visibilitychange', 'hidden'), true);
  assert.equal(app.awayFor('visibilitychange', 'visible'), false);
  assert.equal(app.awayFor('resume', 'visible'), false);
  assert.equal(app.awayFor('resume', 'hidden'), true, 'a tab unfrozen in the background is still away');
  assert.equal(app.awayFor('pageshow', 'visible'), false);
  assert.equal(app.awayFor('visibilitychange', 'prerender'), true);
  assert.equal(app.awayFor('click', 'visible'), null);
});

test('?fast=<n> on dev hosts only; the fast clock runs n times faster from each workout\'s start', () => {
  assert.equal(app.fastFactor('?fast=10', 'localhost'), 10);
  assert.equal(app.fastFactor('?demo=1&fast=4', '127.0.0.1'), 4);
  assert.equal(app.fastFactor('?fast=10', 'user.github.io'), 1, 'never on the live site');
  for (const bad of ['?fast=1', '?fast=0', '?fast=21', '?fast=x', '?fast=2.5', '?fast=-3', '', '?fast=100']) {
    assert.equal(app.fastFactor(bad, 'localhost'), 1, bad);
  }
  assert.deepEqual(Object.keys(app.parseFlags('?fast=10', 'localhost')).sort(), ['db', 'demo', 'dev', 'nolock', 'sw'],
    'parseFlags keeps its 1.x shape');
  let real = 1_000;
  const clock = app.fastClock(10, () => real);
  assert.equal(clock.now(), 1_000);
  real = 1_500;
  assert.equal(clock.now(), 6_000, '0.5 s real = 5 s on the engine\'s clock');
  real = 9_000;
  clock.rebase();
  assert.equal(clock.now(), 9_000, 'a new workout starts at the real time');
  real = 9_100;
  assert.equal(clock.now(), 10_000);
  const plain = app.fastClock(1, () => real);
  assert.equal(plain.factor, 1);
  assert.equal(plain.now(), 9_100);
});

test('<html data-player> and the player\'s redirects: pinned while live, the Workouts tab when it has nothing', () => {
  assert.equal(app.playerAttr('strength'), 'active');
  assert.equal(app.playerAttr('combo'), 'active');
  assert.equal(app.playerAttr('ride'), 'idle', 'a ride has its own data-ride');
  assert.equal(app.playerAttr(null), 'idle');
  const p = app.parseRoute;
  const pin = app.pinRoute({ strengthState: 'paused' });
  assert.equal(pin, '#/train');
  for (const hash of ['#/ride', '#/workouts', '#/history', '#/ride/r1?new=1', '#/workout/st-7min']) {
    assert.equal(app.redirectFor(p(hash), { pin }), '#/train', `no ride takes over a workout: ${hash}`);
  }
  assert.equal(app.redirectFor(p('#/diagnostics'), { pin }), null, 'Diagnostics stays reachable');
  assert.equal(app.parentHash(p('#/diagnostics'), { pin }), '#/train', 'its Back goes back to the player');
  assert.equal(app.idleTrainRedirect(p('#/train'), { active: false }), '#/workouts', 'a stale player entry');
  assert.equal(app.idleTrainRedirect(p('#/train'), { active: true }), null);
  assert.equal(app.idleTrainRedirect(p('#/workouts'), { active: false }), null);
  assert.equal(app.idleTrainRedirect(null), null);
  const render = fnBody('render');
  assert.match(render, /redirectFor\(r, \{ pin: livePin\(\) \}\)\n\s+\?\? idleTrainRedirect\(r, \{ active: activityActive\(\) \|\| ctx\.train\?\.active === true \}\)/);
});

// ---- the page side of the away rule (strengthPlumbing) ------------------------------------------------------------

/** A recording fake of the engine's API (js/train/strength-run.js). */
class RecordingEngine extends Emitter {
  constructor() {
    super();
    this.state = 'idle';
    this.log = [];
    this.snap = { kind: STRENGTH_SNAPSHOT_KIND, v: 1, startedAt: 1, workout: {}, steps: [] };
  }
  setHidden(hidden, now) { this.log.push(['setHidden', hidden, now]); }
  tick(now) { this.log.push(['tick', now]); }
  ingestHr(bpm, at) { this.log.push(['hr', bpm, at]); }
  stats() { return { state: this.state, phase: 'rest' }; }
  snapshot() { return this.state === 'idle' ? null : { ...this.snap }; }
  loadSnapshot(snap, { now }) {
    this.log.push(['loadSnapshot', snap.startedAt, now]);
    this.state = 'paused';
    return true;
  }
}

test('strengthPlumbing: page events → setHidden; ticks, heart rate and snapshots only while a workout is live', () => {
  let now = 5_000;
  const engine = new RecordingEngine();
  const cues = { ticks: 0, restored: null, onTick() { this.ticks += 1; }, state: () => ({ v: 1, said: 3 }),
    restore(st) { this.restored = st; } };
  const live = app.strengthPlumbing({ engine, cues, now: () => now });
  assert.equal(live.page('visibilitychange', 'hidden'), true);
  assert.equal(live.page('click', 'hidden'), null);
  assert.deepEqual(engine.log, [['setHidden', true, 5_000]], 'told even when idle (the engine keeps the flag)');
  assert.equal(live.tick(), false, 'idle: no tick');
  assert.equal(live.heartRate(120), false);
  assert.equal(live.snapshot(), null);
  engine.state = 'running';
  engine.log.length = 0;
  now = 6_000;
  assert.equal(live.tick(), true);
  assert.equal(cues.ticks, 1, 'the cues hear every tick (the 3-2-1)');
  assert.equal(live.heartRate(131), true);
  assert.equal(live.heartRate(Number.NaN), false);
  const snap = live.snapshot();
  assert.deepEqual(snap.cues, { v: 1, said: 3 }, 'kv activeStrength = engine snapshot + the cues\' memory');
  assert.equal(snap.kind, STRENGTH_SNAPSHOT_KIND);
  assert.deepEqual(engine.log, [['tick', 6_000], ['hr', 131, 6_000], ['tick', 6_000]], 'a snapshot is current');
  // restore: refused while live; else the cues first, the engine paused, then the page's visibility
  assert.equal(live.restore(snap, 'visible'), false);
  engine.state = 'idle';
  engine.log.length = 0;
  assert.equal(live.restore({ ...snap, startedAt: 42 }, 'hidden'), true);
  assert.deepEqual(cues.restored, { v: 1, said: 3 });
  assert.deepEqual(engine.log, [['loadSnapshot', 42, 6_000], ['setHidden', true, 6_000]]);
  assert.equal(engine.state, 'paused');
  assert.equal(live.restore(null, 'visible'), false);
  // a throwing engine never breaks the page
  const bad = app.strengthPlumbing({ engine: { state: 'running', tick() { throw new Error('x'); }, stats() { throw new Error('y'); },
    setHidden() { throw new Error('z'); } }, now: () => 1 });
  const err = console.error;
  console.error = () => {};
  try {
    assert.equal(bad.tick(), true);
    assert.equal(bad.page('freeze', 'visible'), true);
  } finally {
    console.error = err;
  }
});

/**
 * A small model of the engine's away rule (PLAN §3.12) for the plumbing's end-to-end test: whole seconds processed
 * once each (the D5 cursor); a rest runs on, hidden or not; at its end the next work step starts only when the page is
 * shown and the second is not processed more than 2.5 s late — else it waits in 'await'; setHidden(false) first
 * processes the pending seconds under the hidden rule. (F3's real engine is checked the same way below.)
 */
class AwayModel {
  constructor({ restSec = 30, workSec = 20, t0 = 0 } = {}) {
    this.state = 'running';
    this.steps = [{ kind: 'rest', sec: restSec }, { kind: 'work', mode: 'time', sec: workSec }];
    this.index = 0;
    this.left = restSec;
    this.phase = 'rest';
    this.cursor = t0;   // ms: the end of the last processed second
    this.hidden = false;
    this.started = [];  // [{ at, hidden }] work steps that started by themselves
    this.restSec = 0;
  }
  #second(now) {
    const late = now - (this.cursor + 1000) > 2500;
    this.cursor += 1000;
    if (this.phase === 'rest') {
      this.restSec += 1;
      this.left -= 1;
      if (this.left > 0) return;
      this.index += 1;
      if (this.hidden || late) {
        this.phase = 'await';
        return;
      }
      this.phase = 'work';
      this.left = this.steps[this.index].sec;
      this.started.push({ at: this.cursor, hidden: this.hidden });
    } else if (this.phase === 'await') {
      this.restSec += 1;   // waiting counts as rest
    } else if (this.phase === 'work') {
      this.left -= 1;
    }
  }
  tick(now) {
    while (this.cursor + 1000 <= now) this.#second(now);
  }
  setHidden(hidden, now) {
    if (!hidden) {
      this.tick(now);   // the pending seconds, under the hidden rule
      this.hidden = false;
      return;
    }
    this.tick(now);
    this.hidden = true;
  }
  ingestHr() {}
  stats() { return { state: this.state, phase: this.phase, index: this.index, restSec: this.restSec }; }
  snapshot() { return { kind: STRENGTH_SNAPSHOT_KIND, v: 1, startedAt: 0, workout: {}, steps: this.steps, index: this.index }; }
}

/**
 * Drive a model through app.js's plumbing the way the page does: visible ticks every 250 ms, hidden 5 s into the
 * rest, `regime` while hidden (Chrome's ≈ 1 Hz throttled timer, a strap's ≈ 1 Hz notifications with jitter, or
 * nothing at all — frozen), shown again after `awayMs`, then visible ticks.
 */
function awayRun(regime, { awayMs = 90_000, afterMs = 1_000, tell = true } = {}) {
  let now = 0;
  const engine = new AwayModel();
  const live = app.strengthPlumbing({ engine, now: () => now });
  const visibleFor = (ms) => {
    for (const end = now + ms; now < end;) {
      now += 250;
      live.tick();
    }
  };
  visibleFor(5_000);
  if (tell) live.page('visibilitychange', 'hidden');
  if (tell) live.page('freeze', 'hidden');
  const back = now + awayMs;
  let jitter = 0;
  while (regime !== 'frozen' && now < back - 1_000) {
    jitter = regime === 'strap' ? (jitter * 7 + 3) % 400 : 0;   // a strap's notifications wander by up to 0.4 s
    now += 1_000 + (regime === 'strap' ? jitter - 200 : 0);
    if (regime === 'strap') live.heartRate(118);
    if (app.tickOnSensorData({ hidden: true, activity: 'strength' }) || regime === 'throttled') live.tick();
  }
  now = back;
  if (tell) live.page('resume', 'hidden');   // unfrozen in the background first: still away
  live.page('visibilitychange', 'visible');
  visibleFor(afterMs);
  return engine;
}

test('the away rule end to end: hidden during a rest, with throttled ticks, a strap\'s ticks or none — the same result', () => {
  const results = ['throttled', 'strap', 'frozen'].map((regime) => {
    const e = awayRun(regime);
    assert.deepEqual(e.started, [], `${regime}: no work step started while away`);
    assert.equal(e.phase, 'await', `${regime}: the next set waits for the rider`);
    return e.stats();
  });
  assert.deepEqual(results[1], results[0]);
  assert.deepEqual(results[2], results[0]);
  assert.equal(results[0].restSec, 5 + 90 + 1, 'the rest ran on, and the wait (away and the second back) counts as rest');
  // teeth: without the plumbing's setHidden(true) a throttled page (ticks never 2.5 s late) starts the set unseen
  const untold = awayRun('throttled', { tell: false });
  assert.equal(untold.started.length, 1);
  assert.equal(untold.phase, 'work');
  // a short spell that ends before the rest does: the set starts on time, seen
  for (const regime of ['throttled', 'strap', 'frozen']) {
    const short = awayRun(regime, { awayMs: 10_000, afterMs: 20_000 });
    assert.deepEqual(short.started, [{ at: 30_000, hidden: false }], `${regime}: a short spell, the set starts seen`);
  }
});

const AWAY_WORKOUT = {
  id: 'sw-awaytest', name: 'Away test', note: '', lang: 'en', source: 'custom', intensity: 'steady',
  blocks: [{ kind: 'main', format: 'sets', rounds: 1, roundRestSec: 0,
    items: [{ ex: 'plank', mode: 'time', reps: null, sec: 20, sets: 2, restSec: 30, load: null, perSide: false }] }],
  exercises: [],
};
const AWAY_DEFAULTS = { prepSec: 0, autoNext: true, repSets: 'tap' };
const realEngine = (() => {
  try {
    return new StrengthRecorder({ now: () => 0 }).load(AWAY_WORKOUT, { defaults: AWAY_DEFAULTS }) === true;
  } catch {
    return false;
  }
})();

test('the away rule end to end on the real engine (js/train/strength-run.js, F3): a rest hidden with or without ticks',
  { skip: realEngine ? false : 'js/train/strength-run.js is still the S0 stub (F3 merges before H5)' }, () => {
    const runOn = (regime) => {
      let now = 1_000_000;
      const engine = new StrengthRecorder({ now: () => now });
      assert.equal(engine.load(AWAY_WORKOUT, { defaults: AWAY_DEFAULTS }), true);
      const live = app.strengthPlumbing({ engine, now: () => now });
      engine.start();
      const step = (ms) => { for (const end = now + ms; now < end;) { now += 250; live.tick(); } };
      for (let i = 0; i < 400 && engine.stats().phase !== 'rest'; i += 1) step(250);   // the first set, seen
      assert.equal(engine.stats().phase, 'rest', 'the first set ended visible');
      step(5_000);
      live.page('visibilitychange', 'hidden');
      const back = now + 120_000;
      while (regime === 'ticks' && now < back - 1_000) {
        now += 1_000;
        live.tick();
      }
      now = back;
      live.page('visibilitychange', 'visible');
      live.tick();
      return engine.stats();
    };
    const ticked = runOn('ticks');
    const frozen = runOn('frozen');
    assert.equal(ticked.phase, 'await', 'after a rest that ended while away, the timed set waits for Start');
    assert.equal(ticked.doneSets, 1, 'nothing logged that was not done');
    assert.deepEqual([frozen.phase, frozen.index, frozen.doneSets], [ticked.phase, ticked.index, ticked.doneSets],
      'the same whether the hidden page was ticked or frozen');
  });

// ---- crash recovery, the record, the achievements ---------------------------------------------------------------

const STRENGTH_SNAP = Object.freeze({ kind: STRENGTH_SNAPSHOT_KIND, v: 1, savedAt: 2, startedAt: 1, workout: { id: 'st-core-10' },
  steps: [], index: 0 });

test('crash recovery chain: a ride first, then a workout; unusable snapshots dropped', () => {
  const ride = { startedAt: 5, streams: { t: [] } };
  assert.equal(app.validStrengthSnapshot(STRENGTH_SNAP), true);
  for (const bad of [null, {}, { ...STRENGTH_SNAP, kind: 'momentum-ride' }, { ...STRENGTH_SNAP, v: 2 },
    { ...STRENGTH_SNAP, startedAt: 'x' }, { ...STRENGTH_SNAP, steps: null }, { ...STRENGTH_SNAP, workout: null }]) {
    assert.equal(app.validStrengthSnapshot(bad), false, JSON.stringify(bad));
  }
  assert.deepEqual(app.recoveryChain({ ride, strength: STRENGTH_SNAP }), { order: ['ride', 'strength'], drop: [] });
  assert.deepEqual(app.recoveryChain({ strength: STRENGTH_SNAP }), { order: ['strength'], drop: [] });
  assert.deepEqual(app.recoveryChain({ ride: { startedAt: 5 }, strength: { kind: 'x' } }),
    { order: [], drop: ['activeRide', app.STRENGTH_KV] });
  assert.deepEqual(app.recoveryChain({}), { order: [], drop: [] });
  assert.equal(app.STRENGTH_KV, 'activeStrength');
});

test('completeStrengthRecord: the summary again with the profile, the sources, the strap, an id and a kind', () => {
  const calls = [];
  const summarize = (record, opts) => {
    calls.push(opts);
    return { movingSec: 600, workSec: 300, kcal: 51, kcalSource: opts.streams ? 'hr' : 'met', weightKg: opts.profile?.weightKg };
  };
  const profile = { weightKg: 80 };
  const base = () => ({ kind: 'strength', startedAt: 1_000, summary: { pausedSec: 12, distanceM: null },
    sources: { hr: null, kcal: null }, strength: { sets: [] }, device: null });
  const plain = app.completeStrengthRecord(base(), null, { profile, device: { name: 'Polar H10', protocol: 'hrs' }, summarize });
  assert.equal(plain.id, 's1000');
  assert.deepEqual(plain.summary, { pausedSec: 12, distanceM: null, movingSec: 600, workSec: 300, kcal: 51,
    kcalSource: 'met', weightKg: 80 });
  assert.deepEqual(plain.sources, { hr: null, kcal: 'met' });
  assert.equal(plain.device, null, 'no strap readings: no device');
  assert.deepEqual(calls[0], { profile, streams: null });
  const strap = app.completeStrengthRecord({ ...base(), id: 's999' }, { t: [0, 1], hr: [null, 121] },
    { profile, device: { name: 'Polar H10', protocol: 'hrs' }, summarize });
  assert.equal(strap.id, 's999', 'the engine\'s id is kept');
  assert.deepEqual(strap.sources, { hr: 'strap', kcal: 'hr' });
  assert.deepEqual(strap.device, { name: 'Polar H10', protocol: 'hrs' });
  const noSets = app.completeStrengthRecord({ startedAt: 7, summary: { movingSec: 5 } }, null, { summarize });
  assert.deepEqual(noSets.summary, { movingSec: 5 }, 'without its sets the engine\'s summary stays');
  assert.equal(noSets.kind, 'strength');
  const err = console.error;
  console.error = () => {};
  try {
    const broken = app.completeStrengthRecord(base(), null, { summarize: () => { throw new Error('x'); } });
    assert.deepEqual(broken.summary, { pausedSec: 12, distanceM: null });
  } finally {
    console.error = err;
  }
  assert.equal(app.completeStrengthRecord(null, null), null);
});

test('achievements by kind: exercise PRs + week / streak for a workout; ride PRs against rides only', () => {
  const ride = { id: 'r9', startedAt: 9 };
  const workout = { id: 's9', kind: 'strength', startedAt: 9 };
  const earlier = [{ id: 'r1', startedAt: 1 }, { id: 's1', kind: 'strength', startedAt: 2 }, workout];
  const seen = [];
  const all = (rec, prev) => {
    seen.push(prev.map((r) => r.id));
    return [{ type: 'pr', key: 'p1200' }, { type: 'goal', key: 'time' }, { type: 'week', key: 'week' },
      { type: 'streak', key: 'days' }];
  };
  const prs = (rec, prev) => {
    seen.push(prev.map((r) => r.id));
    return [{ type: 'pr', key: 'ex:plank:hold', value: 60, prev: 45 }];
  };
  assert.deepEqual(app.strengthAchievementsFor(workout, earlier, {}, { prs, all }).map((a) => a.key),
    ['ex:plank:hold', 'week', 'days'], 'exercise PRs, then week and streak; never a ride PR or a goal');
  assert.deepEqual(seen, [['r1', 's1'], ['r1', 's1']], 'the record itself is never an earlier one');
  seen.length = 0;
  assert.deepEqual(app.rideAchievementsFor(ride, earlier.slice(0, 2), {}, { all }).map((a) => a.key),
    ['p1200', 'time', 'week', 'days']);
  assert.deepEqual(seen, [['r1'], ['r1', 's1']], 'PRs and the goal against rides, week and streak against every kind');
  seen.length = 0;
  app.rideAchievementsFor(ride, [{ id: 'r1', startedAt: 1 }], {}, { all });
  assert.deepEqual(seen, [['r1']], 'a history of rides only: one call, as in 1.x');
  const err = console.error;
  console.error = () => {};
  try {
    assert.deepEqual(app.strengthAchievementsFor(workout, null, {}, { prs: () => { throw new Error('x'); }, all: () => null }), []);
  } finally {
    console.error = err;
  }
});

// ---- ctx.library -----------------------------------------------------------------------------------------------

function fakeKv(initial = null) {
  const store = new Map(initial === null ? [] : [['library', initial]]);
  const kv = {
    writes: 0, failNext: false,
    async get(key, fallback) { return store.has(key) ? structuredClone(store.get(key)) : fallback; },
    async set(key, value) {
      if (kv.failNext) {
        kv.failNext = false;
        throw Object.assign(new Error('QuotaExceededError'), { code: 'quota' });
      }
      kv.writes += 1;
      store.set(key, structuredClone(value));
    },
    peek: (key) => store.get(key),
  };
  return kv;
}
/** A stand-in for library.validateLibrary (F2's) that keeps what it is given and fills the shape. */
const keep = (raw) => (raw && typeof raw === 'object'
  ? { v: 1, exercises: [], workouts: [], combos: [], challenges: [], equipment: { kinds: [] }, updatedAt: null, ...raw }
  : { v: 1, exercises: [], workouts: [], combos: [], challenges: [], equipment: { kinds: [] }, updatedAt: null });

test('ctx.library: load, get, serialized read-modify-write updates, the library event', async () => {
  const kv = fakeKv({ v: 1, equipment: { kinds: ['band'] } });
  const events = [];
  let now = 100;
  const lib = app.createLibraryStore({ kv, emit: (type, p) => events.push([type, p]), validate: keep, now: () => now });
  assert.deepEqual(lib.get().equipment, { kinds: [] }, 'empty until loaded');
  await lib.load();
  assert.deepEqual(lib.get().equipment.kinds, ['band']);
  const a = lib.update((l) => { l.equipment.kinds.push('dumbbell'); });
  now = 200;
  const b = lib.update((l) => ({ ...l, equipment: { kinds: [...l.equipment.kinds, 'kettlebell'] } }));
  const [ra, rb] = await Promise.all([a, b]);
  assert.deepEqual(ra.equipment.kinds, ['band', 'dumbbell']);
  assert.deepEqual(rb.equipment.kinds, ['band', 'dumbbell', 'kettlebell'], 'the second update saw the first');
  assert.equal(rb.updatedAt, 200);
  assert.deepEqual(kv.peek('library').equipment.kinds, ['band', 'dumbbell', 'kettlebell']);
  assert.equal(kv.writes, 2);
  assert.deepEqual(events.map(([type, p]) => [type, p.prev.equipment.kinds.length, p.library.equipment.kinds.length]),
    [['library', 1, 2], ['library', 2, 3]]);
  assert.equal(lib.get(), rb);
});

test('ctx.library: read-only (a newer Momentum), too big, a throwing change and a failed write leave it as it was', async () => {
  const newer = app.createLibraryStore({ kv: fakeKv({ v: 2, readOnly: true }), validate: keep });
  await newer.load();
  await assert.rejects(newer.update(() => {}), (err) => err.code === 'readonly');
  const kv = fakeKv({ v: 1 });
  const events = [];
  const lib = app.createLibraryStore({ kv, emit: (type) => events.push(type), validate: keep });
  await lib.load();
  const before = lib.get();
  await assert.rejects(lib.update((l) => ({ ...l, note: 'x'.repeat(600 * 1024) })), (err) => err.code === 'too-big');
  await assert.rejects(lib.update(() => { throw new Error('nope'); }), /nope/);
  kv.failNext = true;
  await assert.rejects(lib.update((l) => { l.equipment.kinds = ['band']; }), (err) => err.code === 'quota');
  assert.deepEqual(lib.get(), before);
  assert.deepEqual(events, []);
  assert.equal(kv.writes, 0);
  const ok = await lib.update((l) => { l.equipment.kinds = ['band']; });
  assert.deepEqual(ok.equipment.kinds, ['band'], 'a failed update never blocks the next one');
  // a restore wrote kv 'library' behind the store's back: the next update reads it again
  const kv2 = fakeKv({ v: 1, equipment: { kinds: ['band'] } });
  const lib2 = app.createLibraryStore({ kv: kv2, validate: keep });
  await lib2.load();
  await kv2.set('library', { v: 1, equipment: { kinds: ['kettlebell'] } });
  const next = await lib2.update((l) => { l.equipment.kinds.push('mat'); });
  assert.deepEqual(next.equipment.kinds, ['kettlebell', 'mat']);
  // storage unreadable: an empty library, never a throw
  const broken = app.createLibraryStore({ kv: { get: async () => { throw new Error('IDB'); }, set: async () => {} }, validate: keep });
  const warn = console.warn;
  console.warn = () => {};
  try {
    assert.deepEqual((await broken.load()).exercises, []);
  } finally {
    console.warn = warn;
  }
  assert.equal(t('run.workout'), 'Workout');
});

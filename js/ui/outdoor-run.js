// The live outdoor activity (2.13.0, UX §7.53, ARCHITECTURE §10 D43; browser-only). One run at a time, kept here
// across the #/outdoor view's mounts: the GPS watch (navigator.geolocation.watchPosition, high accuracy), the
// screen wake lock, the motion sensor (devicemotion: steps on a walk or run), the strap's heart rate, a tick every
// 500 ms, and the crash-safe snapshot (kv 'activeOutdoor' every 5 s, on pause and when the page is hidden). A web
// page cannot record with the screen off: Chrome freezes it about a minute after it is hidden, and the recorder
// marks that gap when the page comes back. app.js pins the router to #/outdoor while outdoorState() is running or
// paused, and calls recoverOutdoor() at launch.
// 3.1 (D47, UX §7.60): a run may follow an outdoor workout's steps (js/core/outdoor-workouts.js): at every tick the
// steps move with the workout clock (the recorder's activeSec) and distance; a new step is said (Voice), buzzed and
// chimed, and once per step a nudge when the target has been missed for 20 s. The snapshot keeps the steps; the record
// gets `outdoor.workout` { id, name, steps, log } (each step's time and distance; the last one cut short at Finish).

import { OutdoorRecorder } from '../outdoor/outdoor-recorder.js';
import { ageFromBirthYear, effectiveHrZoneMethod, effectiveMaxHr } from '../core/settings.js';
import {
  advanceSteps, startSteps, stepNow, targetState, validateOutdoorWorkout,
} from '../core/outdoor-workouts.js';
import { hrZones } from '../ride/metrics.js';
import { t } from './strings.js';
import { outdoorWorkoutName, stepSpeech } from './outdoor-workout-words.js';

export const OUTDOOR_KV = 'activeOutdoor';
const TICK_MS = 500;
const SNAPSHOT_MS = 5000;
const GPS_OPTS = Object.freeze({ enableHighAccuracy: true, maximumAge: 0, timeout: 30_000 });

let rec = null;          // the OutdoorRecorder of the live run
let ctxRef = null;
let watchId = null;
let gpsError = null;     // null | 'denied' | 'unavailable' | 'unsupported'
let lastFix = null;      // the latest fix, also before the start (the start page's "GPS ready")
let wake = null;
let timer = null;
let lastSnap = 0;
let hrOff = null;
let saving = false;
let plan = null;         // 3.1: { workout, st, zones, offSince, nudged } while the run follows a workout
const listeners = new Set();
const NUDGE_MS = 20_000;     // off target this long → one word per step
const NUDGE_AFTER_SEC = 30;  // never in a step's first 30 s

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/** @returns {'running'|'paused'|null} the live run's state, null without one */
export function outdoorState() {
  return rec && (rec.state === 'running' || rec.state === 'paused') ? rec.state : null;
}

/** Live numbers for the view, or null without a run. */
export function outdoorStats() {
  return rec ? rec.stats() : null;
}

/** GPS before or during a run: { error, fix: { acc, at, lat, lon } | null }. */
export function gpsStatus() {
  return { error: gpsError, fix: lastFix ? { acc: lastFix.acc, at: lastFix.t, lat: lastFix.lat, lon: lastFix.lon } : null };
}

/** The live run's route so far, for the live map (2.13.5): { lat, lon } (the recorder's own arrays), or null. */
export function outdoorTrack() {
  return rec ? { lat: rec.s.lat, lon: rec.s.lon } : null;
}

/**
 * 3.1: the workout the live run follows, where it is and whether the rider is on target; null without one.
 * @returns {{ workout: object, state: object, now: ReturnType<typeof stepNow>, target: 'ok'|'below'|'above'|null }|null}
 */
export function outdoorSteps() {
  if (!rec || !plan) return null;
  const at = { sec: rec.activeSec, m: rec.distanceM };
  const now = stepNow(plan.workout, plan.st, at);
  return { workout: plan.workout, state: plan.st, now, target: now.done ? null : targetNow(now.step) };
}

function targetNow(step) {
  const s = rec.stats();
  const paceSecKm = s.paceSec === null ? null : (s.paceSec * 1000) / s.unitM;
  return targetState(step, rec.sport, { paceSecKm, kmh: s.moving ? s.speedKmh : null, hr: s.hr, zones: plan.zones });
}

/** 3.1: move the steps on after a tick; a new step is said, buzzed and chimed; a missed target is nudged once. */
function followSteps() {
  if (!rec || !plan || rec.state !== 'running') return;
  const { state, ended } = advanceSteps(plan.workout, plan.st, { sec: rec.activeSec, m: rec.distanceM });
  plan.st = state;
  const fb = ctxRef?.feedback;
  const units = rec.units;
  if (ended.length) {
    plan.offSince = null;
    if (state.done) fb?.say?.(t('ow.say.done'));
    else fb?.say?.(stepSpeech(plan.workout.steps[state.i], plan.workout.sport, units));
    fb?.play?.('lap');
    fb?.vibrate?.([150, 80, 150]);
    writeSnapshot();
    return;
  }
  if (state.done) return;
  const step = plan.workout.steps[state.i];
  const tgt = targetNow(step);
  if (tgt !== 'below' && tgt !== 'above') {
    plan.offSince = null;
    return;
  }
  const nowMs = Date.now();
  plan.offSince ??= nowMs;
  if (plan.nudged !== state.i && nowMs - plan.offSince >= NUDGE_MS && rec.activeSec - state.startSec >= NUDGE_AFTER_SEC) {
    plan.nudged = state.i;
    fb?.say?.(t(tgt === 'below' ? 'ow.say.below' : 'ow.say.above'));
  }
}

function zonesOf(ctx) {
  const p = ctx?.settings?.profile ?? {};
  return hrZones(effectiveMaxHr(p), p.restHr ?? null, effectiveHrZoneMethod(p));
}

/** @param {() => void} fn called after every tick and change @returns {() => void} off */
export function onOutdoor(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function emit() {
  for (const fn of [...listeners]) {
    try { fn(); } catch (err) { console.warn('[outdoor] listener', err); }
  }
}

function profileOf(ctx) {
  const p = ctx?.settings?.profile ?? {};
  return { weightKg: p.weightKg, age: ageFromBirthYear(p.birthYear), sex: p.sex ?? null, heightCm: p.heightCm };
}

// ---- GPS ----------------------------------------------------------------------------------------------------------

function onPosition(pos) {
  const c = pos?.coords;
  if (!c) return;
  gpsError = null;
  lastFix = { t: isNum(pos.timestamp) ? pos.timestamp : Date.now(), lat: c.latitude, lon: c.longitude,
    acc: c.accuracy, alt: isNum(c.altitude) ? c.altitude : null };
  rec?.addFix(lastFix);
  emit();
}

function onGpsError(err) {
  gpsError = err?.code === 1 ? 'denied' : 'unavailable';
  emit();
}

/** Start the GPS watch (the start page warms it up; a run keeps it). */
export function warmGps() {
  if (watchId !== null) return;
  const geo = globalThis.navigator?.geolocation;
  if (!geo?.watchPosition) {
    gpsError = 'unsupported';
    emit();
    return;
  }
  try {
    watchId = geo.watchPosition(onPosition, onGpsError, GPS_OPTS);
  } catch {
    gpsError = 'unavailable';
    emit();
  }
}

/** Stop the GPS watch unless a run needs it. */
export function coolGps() {
  if (outdoorState() || watchId === null) return;
  try { globalThis.navigator?.geolocation?.clearWatch(watchId); } catch { /* gone */ }
  watchId = null;
  lastFix = null;
}

/** Ask again after "denied" or "unavailable" (a new watch). */
export function retryGps() {
  if (watchId !== null) {
    try { globalThis.navigator?.geolocation?.clearWatch(watchId); } catch { /* gone */ }
    watchId = null;
  }
  gpsError = null;
  warmGps();
}

// ---- wake lock, motion, heart rate, page life ------------------------------------------------------------------------

async function holdWake() {
  if (!outdoorState() || wake || document.visibilityState !== 'visible') return;
  try {
    wake = await globalThis.navigator?.wakeLock?.request('screen');
    wake?.addEventListener('release', () => { wake = null; });
  } catch {
    wake = null;
  }
}

function dropWake() {
  const w = wake;
  wake = null;
  w?.release?.().catch(() => {});
}

function onMotion(e) {
  const a = e?.accelerationIncludingGravity;
  if (!rec || !a) return;
  rec.addMotion(Date.now(), a.x, a.y, a.z);
}

function onVisibility() {
  if (!rec) return;
  if (document.visibilityState === 'hidden') writeSnapshot();
  else {
    rec.tick();
    followSteps();   // 3.1
    holdWake();
    emit();
  }
}

function onUnload(e) {
  if (outdoorState()) {
    writeSnapshot();
    e.preventDefault();
    e.returnValue = '';
  }
}

function wire(ctx) {
  ctxRef = ctx;
  warmGps();
  holdWake();
  if (!timer) {
    timer = setInterval(() => {
      if (!rec) return;
      rec.tick();
      followSteps();   // 3.1
      if (rec.state === 'running' && Date.now() - lastSnap >= SNAPSHOT_MS) writeSnapshot();
      emit();
    }, TICK_MS);
  }
  if (!hrOff && typeof ctx?.hrm?.on === 'function') {
    const fn = (reading) => { if (isNum(reading?.heartRate)) rec?.addHr(reading.heartRate); };
    const off = ctx.hrm.on('data', fn);
    hrOff = typeof off === 'function' ? off : () => ctx.hrm.off?.('data', fn);
  }
  globalThis.addEventListener?.('devicemotion', onMotion);
  document.addEventListener('visibilitychange', onVisibility);
  globalThis.addEventListener?.('beforeunload', onUnload);
  globalThis.addEventListener?.('pagehide', writeSnapshot);
}

function unwire() {
  clearInterval(timer);
  timer = null;
  hrOff?.();
  hrOff = null;
  globalThis.removeEventListener?.('devicemotion', onMotion);
  document.removeEventListener('visibilitychange', onVisibility);
  globalThis.removeEventListener?.('beforeunload', onUnload);
  globalThis.removeEventListener?.('pagehide', writeSnapshot);
  dropWake();
}

function writeSnapshot() {
  if (!rec || !outdoorState() || !ctxRef?.db?.kv) return;
  lastSnap = Date.now();
  const snap = rec.snapshot();
  if (plan) snap.plan = { workout: plan.workout, st: plan.st, nudged: plan.nudged };   // 3.1
  ctxRef.db.kv.set(OUTDOOR_KV, snap).catch((err) => console.warn('[outdoor] snapshot', err));
}

function clearSnapshot(ctx) {
  return Promise.resolve(ctx?.db?.kv?.delete?.(OUTDOOR_KV)).catch(() => {});
}

// ---- the run ------------------------------------------------------------------------------------------------------

/**
 * Start a walk, run or ride; 3.1: following an outdoor workout's steps (its sport wins), whose first step is said.
 * @param {object} ctx @param {'walk'|'run'|'ride'} sport
 * @param {{ workout?: object|null }} [opts]
 * @returns {boolean} started
 */
export function startOutdoor(ctx, sport, { workout = null } = {}) {
  if (outdoorState() || (typeof ctx?.activity === 'function' && ctx.activity())) return false;
  const w = workout ? validateOutdoorWorkout({ ...workout, name: outdoorWorkoutName(workout) || workout.id }) : null;
  rec = new OutdoorRecorder({ sport: w?.sport ?? sport, units: ctx?.settings?.units, profile: profileOf(ctx) });
  plan = w ? { workout: w, st: startSteps(), zones: zonesOf(ctx), offSince: null, nudged: -1 } : null;
  rec.start();
  if (lastFix && Date.now() - lastFix.t < 5000) rec.addFix(lastFix);
  wire(ctx);
  ctx?.feedback?.unlock?.();
  writeSnapshot();
  if (w) ctx?.feedback?.say?.(stepSpeech(w.steps[0], w.sport, rec.units));
  emit();
  return true;
}

export function pauseOutdoor() {
  if (outdoorState() !== 'running') return;
  rec.pause();
  writeSnapshot();
  emit();
}

export function resumeOutdoor() {
  if (outdoorState() !== 'paused') return;
  rec.resume();
  holdWake();
  writeSnapshot();
  emit();
}

/** Whether the live run is too short to keep (the finish asks first). */
export function outdoorShort() {
  return rec ? rec.isShort() : true;
}

/**
 * Finish and save: the record goes to the rides store with its streams; returns its id (null on failure, the run
 * then stays paused).
 * @param {object} ctx
 * @returns {Promise<string|null>}
 */
export async function finishOutdoor(ctx) {
  if (!rec || saving) return null;
  saving = true;
  const { record, streams } = rec.finish();
  if (plan) {   // 3.1: the workout and each step's time and distance (the step in progress, cut short)
    const log = [...plan.st.log];
    if (!plan.st.done) {
      log.push({ i: plan.st.i, sec: Math.max(0, rec.activeSec - plan.st.startSec),
        m: Math.max(0, Math.round(rec.distanceM - plan.st.startM)), part: true });
    }
    record.outdoor.workout = { id: plan.workout.id, name: plan.workout.name, steps: plan.workout.steps, log };
  }
  try {
    ctx.combo?.tag?.(record);   // 2.16.0: a session's outdoor part gets its `combo` link
  } catch (err) {
    console.warn('[outdoor] session link', err);
  }
  try {
    await ctx.db.rides.put(record, streams);
  } catch (err) {
    console.error('[outdoor] save failed', err);
    saving = false;
    const back = OutdoorRecorder.restore({ ...rec.snapshot(), state: 'paused' }, { profile: profileOf(ctx) });
    if (back) rec = back;
    emit();
    return null;
  }
  saving = false;
  rec = null;
  plan = null;
  unwire();
  await clearSnapshot(ctx);
  coolGps();
  ctx.events?.emit?.('ride-saved', { id: record.id, ride: record, kind: 'outdoor' });
  emit();
  return record.id;
}

/** Throw the live run away. */
export async function discardOutdoor(ctx) {
  rec = null;
  plan = null;
  unwire();
  await clearSnapshot(ctx);
  coolGps();
  emit();
}

/**
 * At launch (app.js crash recovery): an unfinished run in kv comes back paused. Returns true when one did.
 * @param {object} ctx
 */
export async function recoverOutdoor(ctx) {
  if (rec) return true;
  let snap = null;
  try {
    snap = await ctx?.db?.kv?.get?.(OUTDOOR_KV, null);
  } catch {
    return false;
  }
  if (!snap) return false;
  const back = OutdoorRecorder.restore(snap, { profile: profileOf(ctx) });
  if (!back) {
    await clearSnapshot(ctx);
    return false;
  }
  rec = back;
  const w = snap.plan ? validateOutdoorWorkout(snap.plan.workout) : null;   // 3.1: the steps it was following
  const st = snap.plan?.st;
  plan = w && st && Number.isInteger(st.i) && Array.isArray(st.log)
    ? { workout: w, st: { i: st.i, startSec: Number(st.startSec) || 0, startM: Number(st.startM) || 0, done: st.done === true,
      log: st.log.filter((x) => x && Number.isInteger(x.i)) }, zones: zonesOf(ctx), offSince: null,
    nudged: Number.isInteger(snap.plan.nudged) ? snap.plan.nudged : -1 }
    : null;
  wire(ctx);
  emit();
  return true;
}

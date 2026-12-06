// The live outdoor activity (2.13.0, UX §7.53, ARCHITECTURE §10 D43; browser-only). One run at a time, kept here
// across the #/outdoor view's mounts: the GPS watch (navigator.geolocation.watchPosition, high accuracy), the
// screen wake lock, the motion sensor (devicemotion: steps on a walk or run), the strap's heart rate, a tick every
// 500 ms, and the crash-safe snapshot (kv 'activeOutdoor' every 5 s, on pause and when the page is hidden). A web
// page cannot record with the screen off: Chrome freezes it about a minute after it is hidden, and the recorder
// marks that gap when the page comes back. app.js pins the router to #/outdoor while outdoorState() is running or
// paused, and calls recoverOutdoor() at launch.

import { OutdoorRecorder } from '../outdoor/outdoor-recorder.js';
import { ageFromBirthYear } from '../core/settings.js';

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
const listeners = new Set();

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
  ctxRef.db.kv.set(OUTDOOR_KV, rec.snapshot()).catch((err) => console.warn('[outdoor] snapshot', err));
}

function clearSnapshot(ctx) {
  return Promise.resolve(ctx?.db?.kv?.delete?.(OUTDOOR_KV)).catch(() => {});
}

// ---- the run ------------------------------------------------------------------------------------------------------

/**
 * Start a walk, run or ride.
 * @param {object} ctx @param {'walk'|'run'|'ride'} sport
 * @returns {boolean} started
 */
export function startOutdoor(ctx, sport) {
  if (outdoorState() || (typeof ctx?.activity === 'function' && ctx.activity())) return false;
  rec = new OutdoorRecorder({ sport, units: ctx?.settings?.units, profile: profileOf(ctx) });
  rec.start();
  if (lastFix && Date.now() - lastFix.t < 5000) rec.addFix(lastFix);
  wire(ctx);
  ctx?.feedback?.unlock?.();
  writeSnapshot();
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
  wire(ctx);
  emit();
  return true;
}

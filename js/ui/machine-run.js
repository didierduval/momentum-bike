// The live machine session (3.13, UX §7.69, ARCHITECTURE §10 D55; browser-only). One machine and one session at a
// time, kept here across the #/machine view's mounts: the MachineConnection (Web Bluetooth, the Android app's bridge,
// or a demo machine from js/ble/sim-machines.js), the MachineRecorder, a tick every 500 ms, the screen wake lock, the
// strap's heart rate and the crash-safe snapshot (kv 'activeMachine' every 5 s, on pause and when the page is hidden).
// The session starts with Start or by itself when the machine starts moving while the Machines page is open.
// Belt control (a treadmill's speed, incline, Start and Stop over FTMS) is the rider's choice, per phone and off until
// switched on (localStorage 'momentum.machine.belt'), with a top speed the app never asks for more than; Stop goes
// out ahead of anything queued and is also sent at Finish and by Pause while control is on (4.17.1: whatever the speed
// reads, a belt just started counts down before it moves). app.js pins the router to
// #/machine while machineState() is running or paused, and calls recoverMachine() at launch.

import { MachineConnection } from '../ble/machine.js';
import { demoBluetooth } from '../ble/sim-machines.js';
import { MachineRecorder } from '../machine/machine-recorder.js';
import { outdoorState } from './outdoor-run.js';

export const MACHINE_KV = 'activeMachine';
const TICK_MS = 500;
const SNAPSHOT_MS = 5000;
const TYPE_KEY = 'momentum.machineType';
const BELT_KEY = 'momentum.machine.belt';
/** Top speed: what the app may ask of a belt, in km/h (the rider's setting, per phone). */
export const TOP_SPEED = Object.freeze({ min: 3, max: 20, step: 0.5, default: 10 });
/** One tap of − / + on the belt. */
export const BELT_STEP = Object.freeze({ speed: 0.5, incline: 0.5 });

let conn = null;
let rec = null;
let ctxRef = null;
let timer = null;
let wake = null;
let lastSnap = 0;
let hrOff = null;
let saving = false;
let armed = false;        // the Machines page is open: movement starts a session
let lastReading = null;   // the machine's latest values, also before a session
let target = { kmh: null, incline: null };   // what the belt was last asked for (or the console reported)
let note = null;          // 'safety' | 'stopped' | null: what the machine said last
let askedAt = { kmh: 0, incline: 0 };   // when the app last asked the belt for a speed / an incline (Date.now())
const ECHO_MS = 3000;     // the machine's reports of a target this soon after the app's own ask are its echoes
const offs = [];
const listeners = new Set();

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

function readJson(key) {
  try { return JSON.parse(globalThis.localStorage?.getItem(key) ?? 'null'); } catch { return null; }
}

function writeJson(key, value) {
  try { globalThis.localStorage?.setItem(key, JSON.stringify(value)); } catch { /* private mode */ }
}

/** @returns {'treadmill'|'rower'|'crosstrainer'} the type picked last on this phone */
export function savedType() {
  try {
    const v = globalThis.localStorage?.getItem(TYPE_KEY);
    return v === 'rower' || v === 'crosstrainer' ? v : 'treadmill';
  } catch {
    return 'treadmill';
  }
}

export function saveType(type) {
  try { globalThis.localStorage?.setItem(TYPE_KEY, type); } catch { /* private mode */ }
}

/** @returns {{ on: boolean, topKmh: number }} belt control on this phone (off until the rider switches it on) */
export function beltSettings() {
  const v = readJson(BELT_KEY);
  const top = Number(v?.topKmh);
  return {
    on: v?.on === true,
    topKmh: isNum(top) ? Math.min(TOP_SPEED.max, Math.max(TOP_SPEED.min, Math.round(top / TOP_SPEED.step) * TOP_SPEED.step))
      : TOP_SPEED.default,
  };
}

/** @param {{ on?: boolean, topKmh?: number }} patch */
export function setBeltSettings(patch) {
  writeJson(BELT_KEY, { ...beltSettings(), ...patch });
  emit();
}

/** @returns {'running'|'paused'|null} the live session's state, null without one */
export function machineState() {
  return rec && (rec.state === 'running' || rec.state === 'paused') ? rec.state : null;
}

/** @returns {MachineConnection|null} the machine (real or demo), connected or not */
export function machineConn() {
  return conn;
}

/** @returns {'treadmill'|'rower'|'crosstrainer'|null} the live session's type */
export function machineType() {
  return rec ? rec.type : null;
}

/** Live numbers for the view, or null without a session. */
export function machineStats() {
  return rec ? rec.stats() : null;
}

/** The machine's latest values before a session (the start page's line). */
export function machineReading() {
  return lastReading;
}

/** @returns {{ kmh: number|null, incline: number|null, note: 'safety'|'stopped'|null }} */
export function beltTarget() {
  return { ...target, note };
}

/** @param {() => void} fn called after every tick and change @returns {() => void} off */
export function onMachine(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function emit() {
  for (const fn of [...listeners]) {
    try { fn(); } catch (err) { console.warn('[machine] listener', err); }
  }
}

function profileOf(ctx) {
  const p = ctx?.settings?.profile ?? {};
  return { weightKg: p.weightKg };
}

const unitsOf = (ctx) => (ctx?.settings?.units === 'imperial' ? 'imperial' : 'metric');

// ---- the connection ---------------------------------------------------------------------------------------------------

function moving(r) {
  if (!r) return false;
  if (conn?.type === 'treadmill') return isNum(r.speed) && r.speed > 0.3;
  return (isNum(r.cadence) && r.cadence > 0) || (isNum(r.power) && r.power > 0) || (isNum(r.speed) && r.speed > 0.3);
}

function onData(r) {
  lastReading = { ...(lastReading ?? {}), ...r };
  if (rec) rec.addReading(r, r.at);
  else if (armed && ctxRef && moving(r) && !outdoorState() && !ctxRef.activity?.()) startMachine(ctxRef, { auto: true });
  else emit();   // the start page's line of what the machine says now
}

function onStatus(s) {
  if (s?.name === 'stoppedBySafetyKey') note = 'safety';
  else if (s?.name === 'stoppedOrPausedByUser') note = 'stopped';
  else if (s?.name === 'startedOrResumedByUser') note = null;
  // a target the machine reports is taken unless it echoes the app's own asks (quick taps would step back)
  const now = Date.now();
  if (isNum(s?.targetSpeed) && now - askedAt.kmh > ECHO_MS) target.kmh = s.targetSpeed;
  if (isNum(s?.targetInclination) && now - askedAt.incline > ECHO_MS) target.incline = s.targetInclination;
  if (s?.name === 'stoppedOrPausedByUser' || s?.name === 'stoppedBySafetyKey') target.kmh = null;
  emit();
}

function attach(c) {
  const on = (type, fn) => {
    c.on(type, fn);
    offs.push(() => c.off?.(type, fn));
  };
  on('data', onData);
  on('state', () => {
    if (c.state !== 'connected') lastReading = null;
    emit();
  });
  on('info', emit);
  on('machine-status', onStatus);
}

function detach() {
  for (const off of offs.splice(0)) {
    try { off(); } catch { /* gone */ }
  }
}

/**
 * Connect a machine of this type: opens the browser's chooser (or picks the demo machine). Call it from the tap
 * itself: nothing is awaited before the chooser opens.
 * @param {object} ctx
 * @param {'treadmill'|'rower'|'crosstrainer'} type
 * @param {{ demo?: boolean }} [opts]
 * @returns {Promise<boolean>} connected
 */
export function connectMachine(ctx, type, { demo = false } = {}) {
  ctxRef = ctx;
  if (conn && (conn.type !== type || conn.isDemo !== demo)) {
    const old = conn;
    detach();
    conn = null;
    old.disconnect().catch(() => {});
  }
  if (!conn) {
    conn = new MachineConnection(demo ? { type, demo: true, bluetooth: demoBluetooth(type) } : { type });
    attach(conn);
    target = { kmh: null, incline: null };
    note = null;
  }
  const run = conn.connect();
  emit();
  return run;
}

/** Reconnect the machine held from this page life without the chooser (after a drop or a release). */
export function reconnectMachine() {
  if (!conn?.canReconnect) return Promise.resolve(false);
  const run = conn.reconnect();
  emit();
  return run;
}

/** Let go of the machine (Momentum holds it only while in use, D13); never during a session. */
export function releaseMachine({ forget = false } = {}) {
  armed = false;
  if (machineState() || !conn) return;
  if (forget) {
    const old = conn;
    detach();
    conn = null;
    lastReading = null;
    old.disconnect().catch(() => {});
  } else if (conn.state !== 'idle' && conn.state !== 'disconnected') {
    conn.disconnect({ reason: 'not in use' }).catch(() => {});
  }
  emit();
}

/** The Machines page is open (true) or left (false): movement starts a session only while it is open. */
export function armMachine(ctx, on) {
  ctxRef = ctx ?? ctxRef;
  armed = on === true;
}

// ---- belt control ---------------------------------------------------------------------------------------------------

/** @returns {boolean} the rider switched belt control on and the treadmill offers it */
export function beltReady() {
  return conn?.type === 'treadmill' && conn.state === 'connected' && conn.capabilities.control === true
    && beltSettings().on;
}

/** The speed the belt may be asked for: the rider's top speed and the machine's range. */
export function beltSpeedLimit() {
  const range = conn?.capabilities?.speedControl;
  const top = beltSettings().topKmh;
  return range ? Math.min(top, range.max) : top;
}

/**
 * Ask the belt for a speed (kept under the top speed); only with belt control on.
 * @param {number} kmh
 * @returns {Promise<boolean>}
 */
export async function beltSpeed(kmh) {
  if (!beltReady() || !isNum(kmh)) return false;
  const range = conn.capabilities.speedControl;
  const v = Math.round(Math.min(beltSpeedLimit(), Math.max(range?.min ?? 0.5, kmh)) * 100) / 100;
  const was = target.kmh;
  target.kmh = v;
  askedAt.kmh = Date.now();
  note = null;
  emit();
  const ok = await conn.setSpeed(v);
  if (!ok && target.kmh === v) {   // refused or unanswered: show what the belt was asked before (a Stop clears it)
    target.kmh = was;
    emit();
  }
  return ok;
}

/** One step of the belt's speed up (+1) or down (−1) from what it was asked for, else from its speed. */
export function beltStep(dir) {
  const base = target.kmh ?? lastReading?.speed ?? 0;
  const next = Math.round((base + dir * BELT_STEP.speed) / BELT_STEP.speed) * BELT_STEP.speed;
  return beltSpeed(next);
}

/** One step of the incline. */
export async function beltInclineStep(dir) {
  if (!beltReady()) return false;
  const range = conn.capabilities.inclineControl;
  if (!range) return false;
  const base = target.incline ?? lastReading?.incline ?? 0;
  const v = Math.min(range.max, Math.max(range.min, Math.round((base + dir * BELT_STEP.incline) * 10) / 10));
  const was = target.incline;
  target.incline = v;
  askedAt.incline = Date.now();
  emit();
  const ok = await conn.setIncline(v);
  if (!ok && target.incline === v) {
    target.incline = was;
    emit();
  }
  return ok;
}

/** Start the belt (the treadmill picks its starting speed). */
export async function beltStart() {
  if (!beltReady()) return false;
  note = null;
  emit();
  return conn.startBelt();
}

/** Stop the belt now, ahead of anything queued. Works whenever the treadmill takes commands. */
export async function beltStop() {
  if (!conn || conn.state !== 'connected' || !conn.capabilities.control) return false;
  target.kmh = null;
  emit();
  const ok = await conn.stopBelt();
  ctxRef?.feedback?.vibrate?.([80, 60, 80]);
  return ok;
}

// ---- wake lock, heart rate, page life --------------------------------------------------------------------------------

async function holdWake() {
  if (!machineState() || wake || document.visibilityState !== 'visible') return;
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
  if (machineState()) {
    writeSnapshot();
    e.preventDefault();
    e.returnValue = '';
  }
}

function wire(ctx) {
  ctxRef = ctx;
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
  document.addEventListener('visibilitychange', onVisibility);
  globalThis.addEventListener?.('beforeunload', onUnload);
  globalThis.addEventListener?.('pagehide', writeSnapshot);
}

function unwire() {
  clearInterval(timer);
  timer = null;
  hrOff?.();
  hrOff = null;
  document.removeEventListener('visibilitychange', onVisibility);
  globalThis.removeEventListener?.('beforeunload', onUnload);
  globalThis.removeEventListener?.('pagehide', writeSnapshot);
  dropWake();
}

function writeSnapshot() {
  if (!rec || !machineState() || !ctxRef?.db?.kv) return;
  lastSnap = Date.now();
  const snap = rec.snapshot();
  snap.demo = conn?.isDemo === true || snap.demo === true;
  snap.device = conn ? { name: conn.info.name, protocol: conn.info.protocol } : snap.device ?? null;
  ctxRef.db.kv.set(MACHINE_KV, snap).catch((err) => console.warn('[machine] snapshot', err));
}

function clearSnapshot(ctx) {
  return Promise.resolve(ctx?.db?.kv?.delete?.(MACHINE_KV)).catch(() => {});
}

// ---- the session ----------------------------------------------------------------------------------------------------

let recovered = null;   // { demo, device } of a session restored from kv (the machine is not connected yet)

/** @returns {{ demo: boolean, device: object|null }|null} the restored session's machine, until it is finished */
export function machineRecovered() {
  return recovered;
}

/**
 * Start a session on the connected machine (with belt control on, the belt is started too).
 * @param {object} ctx
 * @param {{ auto?: boolean }} [opts] auto: the machine started moving
 * @returns {boolean} started
 */
export function startMachine(ctx, { auto = false } = {}) {
  if (machineState() || !conn || outdoorState() || (typeof ctx?.activity === 'function' && ctx.activity())) return false;
  rec = new MachineRecorder({ type: conn.type, units: unitsOf(ctx), profile: profileOf(ctx) });
  recovered = null;
  rec.start();
  armed = false;
  wire(ctx);
  ctx?.feedback?.unlock?.();
  if (!auto && beltReady() && !(isNum(lastReading?.speed) && lastReading.speed > 0)) beltStart();
  writeSnapshot();
  emit();
  return true;
}

export function pauseMachine() {
  if (machineState() !== 'running') return;
  rec.pause();
  if (beltReady()) {   // the belt stops with the session (4.17.1: also one that is only about to start)
    conn.pauseBelt().then((ok) => (ok ? true : beltStop())).catch(() => {});
  }
  writeSnapshot();
  emit();
}

export function resumeMachine() {
  if (machineState() !== 'paused') return;
  rec.resume();
  holdWake();
  writeSnapshot();
  emit();
}

/** Whether the live session is too short to keep (the finish asks first). */
export function machineShort() {
  return rec ? rec.isShort() : true;
}

/**
 * Finish and save (the belt is stopped first while control is on): the record goes to the rides store with its
 * streams; returns its id (null on failure, the session then stays paused).
 * @param {object} ctx
 * @returns {Promise<string|null>}
 */
export async function finishMachine(ctx) {
  if (!rec || saving) return null;
  saving = true;
  if (beltReady()) await beltStop().catch(() => false);
  const belt = beltSettings();
  const demo = conn ? conn.isDemo : recovered?.demo === true;
  const device = conn ? { name: conn.info.name, protocol: conn.info.protocol } : recovered?.device ?? null;
  const { record, streams } = rec.finish(Date.now(), {
    demo, device, belt: rec.type === 'treadmill' && belt.on ? { control: true, topKmh: belt.topKmh } : null,
  });
  try {
    await ctx.db.rides.put(record, streams);
  } catch (err) {
    console.error('[machine] save failed', err);
    saving = false;
    const back = MachineRecorder.restore({ ...rec.snapshot(), state: 'paused' }, { profile: profileOf(ctx) });
    if (back) rec = back;
    emit();
    return null;
  }
  saving = false;
  rec = null;
  recovered = null;
  unwire();
  await clearSnapshot(ctx);
  ctx.events?.emit?.('ride-saved', { id: record.id, ride: record, kind: 'machine' });
  emit();
  return record.id;
}

/** Throw the live session away (under belt control the belt is stopped first). */
export async function discardMachine(ctx) {
  if (beltReady()) await beltStop().catch(() => false);
  rec = null;
  recovered = null;
  unwire();
  await clearSnapshot(ctx);
  emit();
}

/**
 * At launch (app.js crash recovery): an unfinished session in kv comes back paused (connect the machine again to go on).
 * @param {object} ctx
 * @returns {Promise<boolean>} one did
 */
export async function recoverMachine(ctx) {
  if (rec) return true;
  let snap = null;
  try {
    snap = await ctx?.db?.kv?.get?.(MACHINE_KV, null);
  } catch {
    return false;
  }
  if (!snap) return false;
  const back = MachineRecorder.restore(snap, { profile: profileOf(ctx) });
  if (!back) {
    await clearSnapshot(ctx);
    return false;
  }
  rec = back;
  recovered = { demo: snap.demo === true, device: snap.device ?? null };
  saveType(back.type);
  wire(ctx);
  emit();
  return true;
}

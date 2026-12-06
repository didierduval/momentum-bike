// Live-ride sheets (UX_SPEC §4.7, §5.2.8–5.2.9, §7.5–7.9): the paused sheet (base sheet: auto / manual / signal
// variants, so-far stats, goal bar, knob level, nudge, "Still riding?", hold to finish), the knob picker, the metric
// explanation sheet (app-wide through ctx.ui.explain) and the ride menu. Shared with views/ride-live.js: metric
// formatting, the "est." rule, the link watcher, the level stepper and the lock accessors. Pure helpers are exported
// for tests/live-logic.test.mjs; nothing touches window / document at import time.
// Extensions: openPausedSheet(ctx, { link, onClose }) and openExplain(..., { params }) take optional extras.

import * as dom from './dom.js';
import { goalText, explain as explainCopy, t, tParts, zoneDescriptor, zoneName, zoneShort } from './strings.js';
import {
  DASH, isNum, fmtDec, fmtDuration, fmtInt, fmtWkg, distance as fmtDistance, speed as fmtSpeed, weight as fmtWeight,
} from '../core/format.js';
import { effectiveFtp, effectiveHrZoneMethod, effectiveMaxHr, maxHrSource, validateLayout } from '../core/settings.js';
import { slotMetricFor, swapLayout } from '../ride/slots.js';
import { vibrate } from './feedback.js';
import { floatingRow } from './floating-pip.js';   // 1.5 floating numbers: the ride menu's row (UX §7.33, D29)
import { choiceGroup, segControl } from './controls.js';   // 2.10.0 race a lap: its three choices; 2.15.0 its picture

/** Timings and thresholds of the paused sheet (UX §5.2.8, §7.4–7.6). */
export const PAUSE_RULES = Object.freeze({
  asleepSec: 210,      // a drop ≥ 210 s after the last pedalling second reads "Bike asleep" (TEB6 sleeps after 4 min)
  failingSec: 60,      // escalation after 60 s of failed retries
  noDataSec: 10,       // connected but silent this long: "No data from the bike"
  hintSec: 120,        // the console-sleep hint after 120 s paused (real bike)
  stillSec: 600,       // "Still riding?" at 10 min paused
  keepSec: 600,        // "Keep paused" hides it for 10 min
  updateMs: 250,       // refresh ≤ 4 / s
  holdMs: 1200,        // Hold to finish
  resumeTapMs: 600,    // Resume debounce
  explainMs: 1000,     // the explanation's live value updates ≤ 1 / s
});

const LEVEL_STEP = Object.freeze({ delayMs: 500, everyMs: 250, guardMs: 150 });   // UX §7.6: 150 ms, 4 / s after 500 ms

// ---- metric formatting (All numbers, paused-sheet stats, explanations) -------------------------------------

/** Power-derived metrics carry "est." when the power is estimated; speed-derived ones with virtual speed (UX §6). */
const POWER_KEYS = new Set(['power', 'power30s', 'wkg', 'pctFtp', 'avgPower', 'maxPower', 'np', 'if', 'tss', 'vi', 'kj',
  'best60', 'best300', 'best1200', 'bestEfforts', 'onTarget', 'powerZone', 'timeInZones', 'powerCurve', 'ftp']);
const SPEED_KEYS = new Set(['speed', 'avgSpeed', 'maxSpeed', 'distance']);
const BEST_KEYS = Object.freeze({ best60: 60, best300: 300, best1200: 1200 });

/**
 * Whether calories carry "est.": they come from estimated power — directly ("Calories from: Power"), or for the
 * seconds without a heart rate when they come from heart rate (UX §7.15: those seconds fall back to power). The
 * summary's rule (detail.js rideEstimates); live, coverage is null until the first recorded second.
 * @param {{ power?: string|null, kcal?: string|null }|null} sources resolved ride sources
 * @param {number|null} [hrCoverage] share of moving seconds with a heart rate (LiveStats / Summary.hrCoverage)
 * @returns {boolean}
 */
export function kcalEstimated(sources, hrCoverage = null) {
  const src = sources ?? {};
  if (src.power !== 'estimate') return false;
  if (src.kcal === 'power') return true;
  return src.kcal === 'hr' && isNum(hrCoverage) && hrCoverage < 1;
}

/**
 * Whether calories can carry "est." during this ride (the tag then follows hrCoverage): heart-rate calories with
 * estimated power, or power calories (always tagged).
 * @param {{ power?: string|null, kcal?: string|null }|null} sources
 */
export function kcalMayBeEstimated(sources) {
  return kcalEstimated(sources, 0);
}

/**
 * Whether a metric is shown with "est." (UX §6 rule): derived from estimated power, or from virtual speed; calories
 * per kcalEstimated().
 * @param {string} key data-metric key
 * @param {{ power?: string|null, speed?: string|null, kcal?: string|null }|null} sources resolved ride sources
 * @param {number|null} [hrCoverage] for calories from heart rate (LiveStats / Summary.hrCoverage)
 * @returns {boolean}
 */
export function isEstimated(key, sources, hrCoverage = null) {
  const src = sources ?? {};
  if (key === 'kcal') return kcalEstimated(src, hrCoverage);
  if (POWER_KEYS.has(key)) return src.power === 'estimate';
  if (SPEED_KEYS.has(key)) return src.speed === 'virtual';
  return false;
}

/**
 * Display value + unit of a metric from LiveStats (UX §6 precision, D6): whole W / rpm / bpm / kcal / kJ, speed and
 * W/kg 1 dp live, km 2 dp, IF / VI 2 dp, durations m:ss. Missing → '--' (never NaN).
 * @param {string} key data-metric key
 * @param {object|null} st LiveStats (recorder.stats())
 * @param {{ units?: 'metric'|'imperial', levels?: number }} [env]
 * @returns {{ value: string, unit: string }}
 */
export function metricDisplay(key, st, env = {}) {
  const s = st ?? {};
  const units = env.units === 'imperial' ? 'imperial' : 'metric';
  const out = (value, unit = '') => ({ value: value ?? DASH, unit });
  const dist = (m) => { const d = fmtDistance(m, units); return out(d.value, d.unit); };
  const spd = (v) => { const d = fmtSpeed(v, units); return out(d.value, d.unit); };
  const W = t('unit.w');
  if (BEST_KEYS[key]) return out(fmtInt(s.best?.[BEST_KEYS[key]]), W);
  switch (key) {
    case 'power': return out(fmtInt(isNum(s.power3s) ? s.power3s : s.power), W);
    case 'power30s': return out(fmtInt(s.power30s), W);
    case 'wkg': return out(fmtWkg(s.wkg, { live: true }));
    case 'pctFtp': return out(fmtInt(s.pctFtp), '%');
    case 'cadence': return out(fmtInt(s.cadence), t('unit.rpm'));
    case 'speed': return spd(s.speed);
    case 'heartRate': return out(fmtInt(s.heartRate), t('unit.bpm'));
    case 'hrPctMax': return out(fmtInt(s.hrPctMax), '%');
    case 'level': return out(fmtInt(s.level), `/${fmtInt(s.levels ?? env.levels)}`);
    case 'movingTime': return out(fmtDuration(s.movingSec));
    case 'elapsed': return out(fmtDuration(s.elapsedSec));
    case 'paused': return out(fmtDuration(s.pausedSec));
    case 'distance': return dist(s.distanceM);
    case 'avgSpeed': return spd(s.avgSpeed);
    case 'maxSpeed': return spd(s.maxSpeed);
    case 'avgPower': return out(fmtInt(s.avgPower), W);
    case 'maxPower': return out(fmtInt(s.maxPower), W);
    case 'np': return out(fmtInt(s.np), W);
    case 'if': return out(fmtDec(s.intensity, 2));
    case 'tss': return out(fmtInt(s.tss));
    case 'vi': return out(fmtDec(s.vi, 2));
    case 'kj': return out(fmtInt(s.kj), t('unit.kj'));
    case 'kcal': return out(fmtInt(s.kcal), t('unit.kcal'));
    case 'avgCadence': return out(fmtInt(s.avgCadence), t('unit.rpm'));
    case 'maxCadence': return out(fmtInt(s.maxCadence), t('unit.rpm'));
    case 'revolutions': return out(fmtInt(s.revolutions));
    case 'avgHr': return out(fmtInt(s.avgHr), t('unit.bpm'));
    case 'maxHr': return out(fmtInt(s.maxHr), t('unit.bpm'));          // LiveStats.maxHr = this ride's highest HR
    case 'avgLevel': return out(fmtDec(s.avgLevel, 1));
    case 'maxLevel': return out(fmtInt(s.maxLevel));
    case 'onTarget': return out(fmtDuration(s.onTargetSec));
    case 'powerZone': return out(zoneShort(s.powerZone, 'power') || DASH);
    case 'hrZone': return out(zoneShort(s.hrZone, 'hr') || DASH);
    default: return out(DASH);
  }
}

// ---- small shared helpers ----------------------------------------------------------------------------------

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const ceilSafe = (x) => Math.ceil(x - 1e-9);   // 0.9 × 200 = 180.00000000000003 must stay 180

function safe(fn, ...args) {
  if (typeof fn !== 'function') return undefined;
  try {
    const r = fn(...args);
    if (r && typeof r.catch === 'function') r.catch((err) => console.error('[live-sheets] action failed', err));
    return r;
  } catch (err) {
    console.error('[live-sheets] action failed', err);
    return undefined;
  }
}

/**
 * Call a ctx action (ctx.resumeRide, ctx.setLevel, …) with ctx as `this`; a missing action, a throw or a rejection
 * is logged, never thrown (the returned promise of an async action is passed through for busy states).
 * @param {object} ctx
 * @param {string} name
 * @param {...any} args
 */
export function act(ctx, name, ...args) {
  const fn = ctx?.[name];
  if (typeof fn !== 'function') {
    console.warn(`[live-sheets] ctx.${name}() is not available`);
    return undefined;
  }
  return safe(() => fn.apply(ctx, args));
}

/** Wrap an async handler so a rejection is logged instead of left unhandled. */
const later = (fn) => (...args) => {
  Promise.resolve().then(() => fn(...args)).catch((err) => console.error('[live-sheets] action failed', err));
};

/** Text setter that writes only when the string changed (UX §7.1). */
function setText(el, value) {
  if (!el) return;
  const s = value === null || value === undefined ? DASH : String(value);
  if (el.textContent !== s) el.textContent = s;
}

/** Show / hide with the hidden attribute (works for HTML and SVG elements). */
function show(el, on) {
  if (!el) return;
  if (on) el.removeAttribute('hidden');
  else if (!el.hasAttribute('hidden')) el.setAttribute('hidden', '');
}

/** Swap the sprite symbol of an icon made by dom.icon(). */
function setIcon(svg, name) {
  const use = svg?.querySelector?.('use');
  const href = dom.iconHref(name);
  if (use && use.getAttribute('href') !== href) use.setAttribute('href', href);
}

const estTag = () => h('span', { class: 'tag tag--est' }, t('common.est'));
const h = (...args) => dom.h(...args);

/**
 * Seconds without bike data while connected: since the later of the last notification and the (re)connect (the
 * hub's lastDataAt survives drops). null while not connected or when neither time is known.
 * @param {{ connected: boolean, lastDataAt?: number|null, connectedAt?: number|null, now: number }} s
 * @returns {number|null}
 */
export function noDataSeconds({ connected, lastDataAt = null, connectedAt = null, now }) {
  if (!connected || !isNum(now)) return null;
  const from = Math.max(isNum(lastDataAt) ? lastDataAt : -Infinity, isNum(connectedAt) ? connectedAt : -Infinity);
  return from === -Infinity ? null : Math.max(0, (now - from) / 1000);
}

/**
 * Track when the bike last (re)connected and when it dropped, from hub 'state' events (strings).
 * @param {object|null} bike BikeHub
 * @param {{ now?: () => number, droppedAt?: number|null }} [opts] droppedAt seeds a drop that happened earlier
 * @returns {{ readonly connectedAt: number|null, readonly droppedAt: number|null, dispose(): void }}
 */
export function watchLink(bike, { now = Date.now, droppedAt = null } = {}) {
  const st = { state: bike?.state ?? 'idle', connectedAt: null, droppedAt: null };
  if (st.state === 'connected') st.connectedAt = now();
  else st.droppedAt = isNum(droppedAt) ? droppedAt : now();
  const off = typeof bike?.on === 'function' ? bike.on('state', (next) => {
    const s = typeof next === 'string' ? next : bike.state;
    if (s === 'connected' && st.state !== 'connected') st.connectedAt = now();
    else if (s !== 'connected' && st.state === 'connected') st.droppedAt = now();
    st.state = s;
  }) : null;
  return {
    get connectedAt() { return st.connectedAt; },
    get droppedAt() { return st.droppedAt; },
    dispose() { if (typeof off === 'function') off(); },
  };
}

/** Touch lock (ctx.ui.lock mirrors <html data-lock>, CONTRACT_CHANGES §8.2). */
export function lockOn(ctx) {
  const lock = ctx?.ui?.lock;
  if (lock && typeof lock === 'object' && 'on' in lock) return lock.on === true;
  return globalThis.document?.documentElement?.dataset?.lock === 'on';
}

/** Set the touch lock through ctx.ui.lock.set (falls back to the <html data-lock> attribute). */
export function setLock(ctx, on) {
  const lock = ctx?.ui?.lock;
  if (typeof lock?.set === 'function') safe(() => lock.set(on === true));
  else if (globalThis.document?.documentElement) globalThis.document.documentElement.dataset.lock = on ? 'on' : 'off';
}

/**
 * Level − / + button: one step per tap (on release, so a swipe starting on it changes nothing), held → repeat 4 / s
 * after 500 ms, 150 ms tap guard, keyboard activation steps once. pointerdown does not bubble past the button so a
 * held stepper never starts the tile's long-press explanation.
 * @param {HTMLButtonElement} button
 * @param {() => void} onStep
 * @param {{ delayMs?: number, everyMs?: number, guardMs?: number }} [opts]
 * @returns {() => void} dispose
 */
export function bindStepper(button, onStep, opts = {}) {
  if (!button) return () => {};
  const { delayMs, everyMs, guardMs } = { ...LEVEL_STEP, ...opts };
  let timer = 0;
  let every = 0;
  let pointer = null;
  let repeating = false;
  let last = -Infinity;
  const step = (guarded = true) => {
    const at = performance.now();
    if (guarded && at - last < guardMs) return;
    last = at;
    safe(onStep);
  };
  const stop = () => {
    clearTimeout(timer);
    clearInterval(every);
    timer = 0;
    every = 0;
    pointer = null;
    repeating = false;
  };
  const down = (e) => {
    if (e.isPrimary === false || (e.pointerType === 'mouse' && e.button !== 0) || button.disabled) return;
    e.stopPropagation();
    stop();
    pointer = e.pointerId;
    timer = setTimeout(() => {
      repeating = true;
      step(false);
      every = setInterval(() => {
        if (button.disabled) stop();
        else step(false);
      }, everyMs);
    }, delayMs);
  };
  const up = (e) => {
    if (e.pointerId !== pointer) return;
    const tap = !repeating;
    stop();
    if (tap) step(true);
  };
  const cancel = (e) => { if (e.pointerId === pointer) stop(); };
  const click = (e) => {
    if (e.detail === 0) step(true);           // Enter / Space / TalkBack activation
  };
  const types = [['pointerdown', down], ['pointerup', up], ['pointercancel', cancel], ['pointerleave', cancel],
    ['click', click]];
  for (const [type, fn] of types) button.addEventListener(type, fn);
  return () => {
    stop();
    for (const [type, fn] of types) button.removeEventListener(type, fn);
  };
}

/** Lazy import of the home engineer's shared sheets (goal, heart-rate strap, connection). */
let sheetsModule = null;
export function loadSheets() {
  if (!sheetsModule) {
    sheetsModule = import('./sheets.js').catch((err) => {
      sheetsModule = null;
      console.error('[live-sheets] js/ui/sheets.js failed to load', err);
      dom.toast(t('err.generic'), { kind: 'error' });
      return null;
    });
  }
  return sheetsModule;
}

const isActive = (state) => state === 'riding' || state === 'paused';

// ---- paused sheet: pure helpers ----------------------------------------------------------------------------

const VARIANTS = Object.freeze({
  auto: { key: 'auto', icon: 'cadence', danger: false, title: 'pause.auto.title', line: 'pause.auto.line',
    primary: 'resume', strong: true, signal: false },
  autoNoData: { key: 'autoNoData', icon: 'cadence', danger: false, title: 'pause.auto.title', line: 'pause.auto.noData',
    primary: 'resume', strong: true, signal: false },
  manual: { key: 'manual', icon: 'pause', danger: false, title: 'pause.manual.title', line: 'pause.manual.line',
    primary: 'resume', strong: true, signal: false },
  lost: { key: 'lost', icon: 'bluetooth-off', danger: false, title: 'pause.lost.title', line: 'pause.lost.line',
    primary: 'reconnect', strong: false, signal: true },
  asleep: { key: 'asleep', icon: 'moon', danger: false, title: 'pause.asleep.title', line: 'pause.asleep.line',
    primary: 'reconnect', strong: false, signal: true },
  failing: { key: 'failing', icon: 'bluetooth-off', danger: true, title: 'pause.failing.title',
    line: 'pause.failing.line', primary: 'reconnect', strong: true, signal: true },
  btOff: { key: 'btOff', icon: 'bluetooth-off', danger: true, title: 'pause.btOff.title', line: 'pause.btOff.line',
    primary: 'reconnect', strong: false, signal: true },
  noDevice: { key: 'noDevice', icon: 'bluetooth', danger: false, title: 'pause.noDevice.title',
    line: 'pause.noDevice.line', primary: 'connect', strong: true, signal: true },
});

/** Paused-sheet variants (UX §5.2.8 table). */
export const PAUSE_VARIANTS = VARIANTS;

/**
 * Which paused-sheet variant to show (UX §5.2.8): the bike state first — not connected → the signal family (no
 * device → Bluetooth off → failing ≥ 60 s or not retrying → asleep (drop ≥ 210 s after the last pedalling) →
 * reconnecting) — then the pause reason (manual → Manual, else Auto; Auto says "No data" after 10 s of silence).
 * @param {{ bikeState: string, canReconnect?: boolean, lastErrorCode?: string|null, pauseReason?: string|null,
 *   droppedAt?: number|null, lastPedalAt?: number|null, now: number, noDataSec?: number|null }} s
 * @returns {object} one of PAUSE_VARIANTS
 */
export function pausedVariant(s) {
  const state = s?.bikeState ?? 'idle';
  if (state !== 'connected') {
    const trying = state === 'reconnecting' || state === 'connecting' || state === 'requesting';
    if (!s.canReconnect && !trying) return VARIANTS.noDevice;
    if (s.lastErrorCode === 'bt-off') return VARIANTS.btOff;
    if (!trying) return VARIANTS.failing;
    const down = isNum(s.droppedAt) ? (s.now - s.droppedAt) / 1000 : 0;
    if (down >= PAUSE_RULES.failingSec) return VARIANTS.failing;
    const idle = isNum(s.droppedAt) && isNum(s.lastPedalAt) ? (s.droppedAt - s.lastPedalAt) / 1000 : Infinity;
    if (idle >= PAUSE_RULES.asleepSec) return VARIANTS.asleep;
    return VARIANTS.lost;
  }
  if (s.pauseReason === 'manual') return VARIANTS.manual;
  return isNum(s.noDataSec) && s.noDataSec >= PAUSE_RULES.noDataSec ? VARIANTS.autoNoData : VARIANTS.auto;
}

/**
 * The optional rows of the paused sheet (UX §5.2.8): the nudge (manual pause, pedalling, after the recorder's
 * 'nudge'), "Still riding?" (≥ 10 min paused, unless "Keep paused" hid it until `keepUntil`) and the console-sleep
 * hint (auto / manual variants, ≥ 120 s paused, real bike only).
 * @param {{ variant: string, pauseSec: number, now: number, keepUntil?: number, nudged?: boolean,
 *   pedalling?: boolean, sim?: boolean }} s
 * @returns {{ nudge: boolean, still: boolean, hint: boolean }}
 */
export function pausedExtras({ variant, pauseSec, now, keepUntil = 0, nudged = false, pedalling = false, sim = false }) {
  const resting = variant === 'auto' || variant === 'autoNoData' || variant === 'manual';
  const paused = isNum(pauseSec) ? pauseSec : 0;
  return {
    nudge: nudged && variant === 'manual' && pedalling === true,
    still: paused >= PAUSE_RULES.stillSec && !(isNum(keepUntil) && now < keepUntil),
    hint: resting && paused >= PAUSE_RULES.hintSec && sim !== true,
  };
}

/**
 * Seconds until the next reconnect attempt ("next try in {s} s"); 0 while an attempt runs.
 * @param {number|null} nextRetryAt
 * @param {number} now
 */
export function retryIn(nextRetryAt, now) {
  return isNum(nextRetryAt) ? Math.max(0, Math.ceil((nextRetryAt - now) / 1000)) : 0;
}

/** Remaining amount of a goal for the "To go" cell: time m:ss, distance km / mi (2 dp), kcal. */
function toGoCell(progress, units) {
  const rem = progress?.remaining;
  if (progress?.unit === 'm') {
    const d = fmtDistance(rem, units);
    return { value: d.value, unit: d.unit };
  }
  if (progress?.unit === 'kcal') return { value: fmtInt(rem), unit: t('unit.kcal') };
  return { value: fmtDuration(rem), unit: '' };
}

/**
 * The 3 × 2 so-far grid (UX §5.2.8): Time · Distance · Calories / Avg power (no power → Avg cadence) · Avg heart
 * rate (no reading yet → Avg level) · by goal: zone → On target, time / distance / kcal → To go, free → Avg cadence
 * (Avg speed when cell 4 already shows cadence).
 * @param {object} st LiveStats
 * @param {{ sources?: object, goal?: object|null, units?: string }} env
 * @returns {{ metric: string, label: string, value: string, unit: string, est: boolean }[]}
 */
export function sofarCells(st, { sources = {}, goal = null, units = 'metric' } = {}) {
  const s = st ?? {};
  const env = { units };
  const cell = (metric, labelKey, d = metricDisplay(metric, s, env)) => ({
    metric, label: t(labelKey), value: d.value, unit: d.unit, est: isEstimated(metric, sources, s.hrCoverage),
  });
  const cells = [
    cell('movingTime', 'pause.sofar.time'),
    cell('distance', 'pause.sofar.distance'),
    cell('kcal', 'pause.sofar.kcal'),
  ];
  const power = (sources?.power ?? null) !== null;
  cells.push(power ? cell('avgPower', 'pause.sofar.avgPower') : cell('avgCadence', 'pause.sofar.avgCadence'));
  cells.push(isNum(s.avgHr) ? cell('avgHr', 'pause.sofar.avgHr') : cell('avgLevel', 'pause.sofar.avgLevel'));
  const type = goal?.type;
  if (type === 'zone') cells.push(cell('onTarget', 'pause.sofar.onTarget'));
  else if (type === 'time' || type === 'distance' || type === 'kcal') {
    cells.push(cell('goal', 'pause.sofar.toGo', toGoCell(s.goal, units)));
  } else if (power) cells.push(cell('avgCadence', 'pause.sofar.avgCadence'));
  else cells.push(cell('avgSpeed', 'pause.sofar.avgSpeed'));
  return cells;
}

/**
 * The paused sheet's goal bar (UX §5.2.8): "30 min · Tempo" left, "23:41 / 30:00" right, fill p (0–1).
 * @param {object|null} goal RideGoal
 * @param {object|null} progress LiveStats.goal (metrics.goalProgress)
 * @param {'metric'|'imperial'} [units]
 * @returns {{ left: string, right: string, p: number } | null} null for free rides
 */
export function goalBarParts(goal, progress, units = 'metric') {
  if (!goal || goal.type === 'free' || !progress) return null;
  let value;
  let target;
  if (progress.unit === 'm') {
    value = fmtDistance(progress.current, units, { decimals: 1 }).value;
    const d = fmtDistance(progress.target, units, { decimals: 1 });
    target = `${d.value} ${d.unit}`;
  } else if (progress.unit === 'kcal') {
    value = fmtInt(progress.current);
    target = `${fmtInt(progress.target)} ${t('unit.kcal')}`;
  } else {
    value = fmtDuration(progress.current);
    target = fmtDuration(progress.target);
  }
  const parts = tParts('pause.goalbar', { goal: goalText(goal, { units, style: 'title' }), value, target, units });
  const at = parts.findIndex((p) => p.param === 'value');
  const text = (list) => list.map((p) => p.text).join('');
  const left = parts.find((p) => p.param === 'goal')?.text ?? '';
  return { left, right: at >= 0 ? text(parts.slice(at)) : '', p: clamp((progress.pct ?? 0) / 100, 0, 1) };
}

// ---- paused sheet ------------------------------------------------------------------------------------------

/**
 * Open the paused sheet (UX §5.2.8): a base sheet (not dismissible; one more sheet may open above it) that keeps
 * itself current (≤ 4 / s) and closes itself once the ride is no longer paused. Sheets opened from it (ride menu,
 * knob picker, explanations) are closed with it when the ride has ended.
 * @param {object} ctx app context
 * @param {{ link?: { connectedAt: number|null, droppedAt: number|null }, onClose?: (reason: string) => void,
 *   explainContext?: object }} [opts] link: the live view's link watcher (drop / reconnect times); onClose: told when
 *   the sheet has gone; explainContext: the ride's frozen values for explanations ({ calibrationPct, levels })
 * @returns {(reason?: string) => void} close
 */
export function openPausedSheet(ctx, opts = {}) {
  const rec = ctx?.recorder;
  const bike = ctx?.bike;
  if (!rec || rec.state !== 'paused') return () => {};
  const offs = [];
  const children = new Set();   // close() of the sheets opened from this one
  const child = (close) => {
    if (typeof close === 'function') children.add(close);
    return close;
  };
  let dead = false;
  let closeSheet = null;
  let nudged = false;
  let keepUntil = 0;
  const ownLink = opts.link ? null : watchLink(bike, { droppedAt: rec.pauseReason === 'disconnect' ? rec.pausedAt : null });
  const link = opts.link ?? ownLink;
  const units = () => (ctx.settings?.units === 'imperial' ? 'imperial' : 'metric');
  let knobLevels = ctx.settings?.bike?.levels ?? 16;    // the ride's knob scale (LiveStats.levels), kept by update()
  const levels = () => knobLevels;

  // head
  const ic = dom.icon('cadence', 'ic--lg');
  const icTile = h('span', { class: 'pause__ic' }, ic);
  const title = h('h2', { class: 'pause__title' });
  const line = h('p', { class: 'pause__line' });
  const timer = h('b', { class: 'u-num' });
  const more = h('button', { class: 'icon-btn pause__more', type: 'button', 'aria-label': t('chip.more') },
    dom.icon('more'));
  const head = h('header', { class: 'pause__head' }, icTile, h('div', null, title, line),
    h('div', { class: 'pause__timer' }, timer, h('small', null, t('pause.timerCaption'))), more);
  // safe line (signal variants)
  const safeText = h('span');
  const safeLine = h('p', { class: 'pause__safe', hidden: true }, dom.icon('shield'), safeText);
  // so far (3 × 2)
  const cells = Array.from({ length: 6 }, () => {
    const val = h('span');
    const unit = h('span', { class: 'stat__unit' });
    const labelText = document.createTextNode('');
    const est = estTag();
    const el = h('div', { class: 'stat', tabindex: '0' }, h('div', { class: 'stat__val' }, val, unit),
      h('div', { class: 'stat__label' }, labelText, ' ', est));
    return { el, val, unit, labelText, est };
  });
  const sofar = h('div', { class: 'sofar' }, cells.map((c) => c.el));
  // goal bar
  const goalLeft = h('span');
  const goalRight = h('span');
  const goalbar = h('div', { class: 'goalbar', hidden: true }, h('div', { class: 'goalbar__top' }, goalLeft, goalRight),
    h('div', { class: 'goalbar__track' }, h('div', { class: 'goalbar__fill' })));
  // knob level row (manual knob)
  const lvNum = h('span', { class: 'tile__num' });
  const lvUnit = h('span', { class: 'tile__unit' });
  const lvBtn = h('button', { class: 'level-num', type: 'button', 'aria-haspopup': 'dialog' }, lvNum, lvUnit);
  const lvDown = h('button', { class: 'stepper__btn', type: 'button', 'aria-label': t('sr.levelDown') }, dom.icon('minus'));
  const lvUp = h('button', { class: 'stepper__btn', type: 'button', 'aria-label': t('sr.levelUp') }, dom.icon('plus'));
  const levelRow = h('div', { class: 'pause__level' }, h('span', null, t('pause.level')),
    h('div', { class: 'stepper stepper--row' }, lvDown, lvBtn, lvUp));
  // nudge, still riding, hint
  const nudge = h('p', { class: 'pause__nudge', hidden: true }, dom.icon('cadence'), t('pause.nudge'));
  const keepBtn = h('button', { class: 'btn btn--sm', type: 'button' }, t('pause.keep'));
  const finishNowBtn = h('button', { class: 'btn btn--sm', type: 'button' }, t('pause.finishSave'));
  const still = h('div', { class: 'card card--accent pause__still', hidden: true }, h('p', null, t('pause.still')),
    keepBtn, finishNowBtn);
  const hint = h('p', { class: 'pause__hint', hidden: true }, dom.icon('moon'), t('pause.hint'));
  // actions
  const resumeBtn = h('button', { class: 'btn btn--primary btn--xl', type: 'button' }, dom.icon('play', 'ic--fill'),
    t('pause.resume'));
  // data-chooser: the ride screen's full-screen request leaves these taps alone (a chooser needs the activation)
  const reconnectBtn = h('button', { class: 'btn btn--xl', type: 'button', hidden: true, 'data-chooser': 'true' },
    dom.icon('refresh'), t('pause.reconnect'));
  const connectBtn = h('button', { class: 'btn btn--primary btn--xl', type: 'button', hidden: true,
    'data-chooser': 'true' }, dom.icon('bluetooth'), t('pause.connect'));
  const holdBtn = h('button', { class: 'btn btn--hold', type: 'button' }, h('span', { class: 'btn__fill', 'aria-hidden': 'true' }),
    h('span', { class: 'btn__label' }, dom.icon('stop', 'ic--sm ic--fill'), t('hold.label')));
  const finishAsk = { title: t('finish.title'), body: '', okText: t('finish.save'), cancelText: t('finish.keep') };

  const body = [head, safeLine, sofar, goalbar, levelRow, nudge, still, hint];
  const actions = [resumeBtn, reconnectBtn, connectBtn, holdBtn];

  function cleanup(reason) {
    if (dead) return;
    dead = true;
    for (const off of offs.splice(0).reverse()) safe(off);
    ownLink?.dispose();
    if (!isActive(rec.state)) for (const close of children) safe(close, 'ended');
    children.clear();
    safe(opts.onClose, reason);
  }

  function update() {
    if (dead) return;
    if (rec.state !== 'paused') {
      closeSheet?.(rec.state === 'riding' ? 'resumed' : 'ended');
      return;
    }
    const now = Date.now();
    let st;
    try { st = rec.stats(); } catch (err) {
      console.error('[live-sheets] stats failed', err);
      return;
    }
    const u = units();
    const sources = rec.sources ?? {};
    const goal = rec.goal;
    const connected = bike?.state === 'connected';
    if (isNum(st.levels)) knobLevels = st.levels;
    const v = pausedVariant({
      bikeState: bike?.state ?? 'idle', canReconnect: bike?.canReconnect === true, lastErrorCode: bike?.lastErrorCode,
      pauseReason: rec.pauseReason, droppedAt: link?.droppedAt ?? null, lastPedalAt: rec.lastPedalAt, now,
      noDataSec: noDataSeconds({ connected, lastDataAt: bike?.lastDataAt, connectedAt: link?.connectedAt, now }),
    });
    setIcon(ic, v.icon);
    icTile.classList.toggle('pause__ic--danger', v.danger);
    setText(title, t(v.title));
    setText(line, v.key === 'lost'
      ? t(v.line, { n: Math.max(1, bike?.reconnectAttempt ?? 1), s: retryIn(bike?.nextRetryAt, now) })
      : t(v.line));
    setText(timer, fmtDuration(st.pauseSec));
    show(safeLine, v.signal);
    if (v.signal) setText(safeText, t('pause.safe', { time: fmtDuration(st.movingSec) }));
    // so far
    sofarCells(st, { sources, goal, units: u }).forEach((c, i) => {
      const cellEl = cells[i];
      if (!cellEl) return;
      if (cellEl.el.dataset.metric !== c.metric) cellEl.el.dataset.metric = c.metric;
      setText(cellEl.val, c.value);
      setText(cellEl.unit, c.unit);
      if (cellEl.labelText.data !== c.label) cellEl.labelText.data = c.label;
      show(cellEl.est, c.est);
    });
    // goal bar
    const gb = goalBarParts(goal, st.goal, u);
    show(goalbar, !!gb);
    if (gb) {
      setText(goalLeft, gb.left);
      setText(goalRight, gb.right);
      const p = gb.p.toFixed(3);
      if (goalbar.style.getPropertyValue('--p') !== p) goalbar.style.setProperty('--p', p);
    }
    // knob level
    const manualKnob = (sources.level ?? 'manual') === 'manual';
    show(levelRow, manualKnob);
    if (manualKnob) {
      const n = levels();
      setText(lvNum, fmtInt(rec.level));
      setText(lvUnit, `/${fmtInt(n)}`);
      const label = t('sr.tile', { label: t('label.level'), value: fmtInt(rec.level), unit: `/${fmtInt(n)}` });
      if (lvBtn.getAttribute('aria-label') !== label) lvBtn.setAttribute('aria-label', label);
      if (lvDown.disabled !== rec.level <= 1) lvDown.disabled = rec.level <= 1;
      if (lvUp.disabled !== rec.level >= n) lvUp.disabled = rec.level >= n;
    }
    // nudge (manual pause and pedalling), still riding (≥ 10 min), console-sleep hint (≥ 120 s, real bike)
    const extra = pausedExtras({ variant: v.key, pauseSec: st.pauseSec, now, keepUntil, nudged, pedalling: st.pedalling,
      sim: bike?.isSim === true });
    show(nudge, extra.nudge);
    show(still, extra.still);
    show(hint, extra.hint);
    // actions
    show(resumeBtn, v.primary === 'resume');
    show(reconnectBtn, v.primary === 'reconnect');
    reconnectBtn.classList.toggle('btn--primary', v.primary === 'reconnect' && v.strong);
    show(connectBtn, v.primary === 'connect');
    const d = fmtDistance(st.distanceM, u);
    finishAsk.body = t('finish.body', { time: fmtDuration(st.movingSec), distance: `${d.value} ${d.unit}` });
  }

  const stepLevel = (delta) => {
    const next = clamp(Math.round(rec.level) + delta, 1, levels());
    if (next === rec.level) return;
    act(ctx, 'setLevel', next);
    vibrate(10);
    update();
  };
  const busy = (btn, promise) => {
    btn.classList.add('is-busy');
    Promise.resolve(promise).catch(() => {}).finally(() => { btn.classList.remove('is-busy'); });
  };
  resumeBtn.addEventListener('click', dom.tapGuard(() => { act(ctx, 'resumeRide'); }, PAUSE_RULES.resumeTapMs));
  const reconnect = (btn) => () => {
    // Synchronously inside the tap: mid-ride always reconnectBike (a chooser fallback needs the gesture).
    busy(btn, act(ctx, 'reconnectBike'));
    update();
  };
  reconnectBtn.addEventListener('click', reconnect(reconnectBtn));
  connectBtn.addEventListener('click', reconnect(connectBtn));
  more.addEventListener('click', () => { child(openRideMenu(ctx)); });
  keepBtn.addEventListener('click', () => {
    keepUntil = Date.now() + PAUSE_RULES.keepSec * 1000;
    update();
  });
  finishNowBtn.addEventListener('click', dom.tapGuard(() => { busy(finishNowBtn, act(ctx, 'finishRide')); }, 1000));
  lvBtn.addEventListener('click', () => {
    child(openKnobPicker(ctx, { level: rec.level, levels: levels(), onPick: (n) => { act(ctx, 'setLevel', n); update(); } }));
  });
  offs.push(bindStepper(lvDown, () => stepLevel(-1)), bindStepper(lvUp, () => stepLevel(+1)));
  offs.push(dom.holdButton(holdBtn, {
    ms: PAUSE_RULES.holdMs,
    confirm: finishAsk,
    onDone: async () => {
      try {
        await ctx.finishRide();
      } catch (err) {
        console.error('[live-sheets] finishRide failed', err);
      }
      return !isActive(rec.state);   // still active (e.g. a dialog was answered "keep") → the button resets
    },
  }));
  offs.push(dom.longPress(sofar, {
    selector: '[data-metric]',
    onFire: (el) => {
      const metric = el.dataset.metric;
      if (!metric) return;
      const getValue = metric === 'goal'
        ? () => toGoCell(rec.stats().goal, units())
        : () => metricDisplay(metric, rec.stats(), { units: units(), levels: levels() });
      let coverage = null;
      try { coverage = rec.stats().hrCoverage ?? null; } catch { /* stats unavailable: no coverage */ }
      child(openExplain(ctx, metric, { estimated: isEstimated(metric, rec.sources, coverage), getValue,
        context: { live: true, ...(opts.explainContext ?? {}) } }));
    },
  }));
  if (typeof rec.on === 'function') {
    offs.push(rec.on('nudge', () => {
      nudged = true;
      resumeBtn.classList.remove('is-pulse');
      void resumeBtn.offsetWidth;            // restart the two pulses
      resumeBtn.classList.add('is-pulse');
      update();
    }));
    offs.push(rec.on('state', () => update()));
  }
  if (typeof bike?.on === 'function') {
    offs.push(bike.on('state', () => update()));
    offs.push(bike.on('retry', () => update()));
  }
  resumeBtn.addEventListener('animationend', () => resumeBtn.classList.remove('is-pulse'));

  update();
  const primary = [resumeBtn, reconnectBtn, connectBtn].find((b) => !b.hasAttribute('hidden')) ?? holdBtn;
  closeSheet = dom.sheet(body, {
    dismissible: false, base: true, cls: 'sheet--pause', actions, initialFocus: primary,
    onClose: (reason) => cleanup(reason),
  });
  const tick = setInterval(update, PAUSE_RULES.updateMs);
  offs.push(() => clearInterval(tick));
  return (reason = 'close') => {
    if (dead) return;
    closeSheet?.(reason);
  };
}

// ---- knob picker -------------------------------------------------------------------------------------------

/**
 * Knob picker (UX §4.7, §5.2.9, §7.9): N buttons in a 4-column grid (6 in the landscape side sheet), the current
 * one pressed; one tap picks it, closes the sheet, vibrates 10 ms, shows the toast "Level {n}" and calls onPick.
 * @param {object} ctx app context
 * @param {{ level?: number, levels?: number, control?: boolean, onPick?: (level: number) => void }} [opts]
 *   control: a bike with resistance control (title "Resistance", no estimate note)
 * @returns {(reason?: string) => void} close
 */
export function openKnobPicker(ctx, { level, levels = 16, control = false, onPick } = {}) {
  const n = Number.isInteger(levels) && levels >= 2 && levels <= 64 ? levels : 16;
  const cur = isNum(level) ? clamp(Math.round(level), 1, n) : null;
  const titleKey = control ? 'knob.titleControl' : 'knob.title';
  const buttons = Array.from({ length: n }, (_, i) => h('button', {
    class: 'knob__btn', type: 'button', 'aria-pressed': String(i + 1 === cur), 'aria-label': t('knob.set', { n: i + 1 }),
    dataset: { level: i + 1 },
  }, String(i + 1)));
  const grid = h('div', { class: 'knob', role: 'group', 'aria-label': t(titleKey) }, buttons);
  const body = [
    !control && h('p', { class: 'sheet__lead' }, t('knob.lead')),
    grid,
    !control && h('p', { class: 'knob__note' }, dom.icon('info', 'ic--sm'), t('knob.note')),
  ];
  let picked = false;
  const close = dom.sheet(body, {
    title: t(titleKey), sub: cur === null ? null : t('knob.now', { n: cur }), cls: 'sheet--knob',
    initialFocus: cur === null ? buttons[0] : buttons[cur - 1],
  });
  grid.addEventListener('click', (e) => {
    const btn = e.target?.closest?.('.knob__btn');
    if (!btn || picked) return;
    picked = true;
    const value = Number(btn.dataset.level);
    vibrate(10);
    close('pick');
    dom.toast(t('toast.level', { n: value }));
    safe(onPick, value);
  });
  return close;
}

// ---- explanation sheet -------------------------------------------------------------------------------------

/** Metrics that can become the big number (UX §7.8, D14) → settings.display.primary value. */
const PRIMARY = Object.freeze({ power: 'power', cadence: 'cadence', heartRate: 'hr', speed: 'speed', movingTime: 'time',
  distance: 'distance' });

/**
 * settings.display.primary value for a metric that can be the big number, else null.
 * @param {string} metric data-metric key ('movingTime' is the ride time)
 * @returns {'power'|'cadence'|'hr'|'speed'|'time'|'distance'|null}
 */
export function primaryForMetric(metric) {
  return PRIMARY[metric] ?? null;
}

/**
 * What "Make this the big number" saves (UX §7.8, D14), or null when the metric is the big number already (or cannot
 * be one): with a custom layout, that layout with the metric swapped into the hero slot; otherwise display.primary.
 * @param {string} metric data-metric key
 * @param {object|null} display settings.display
 * @returns {{ display: { primary: string } | { layout: object } } | null} a settings patch
 */
export function makeBigPatch(metric, display) {
  const primary = primaryForMetric(metric);
  if (!primary) return null;
  const layout = validateLayout(display?.layout);
  if (layout) {
    const hero = slotMetricFor(metric);
    return layout.hero === hero ? null : { display: { layout: swapLayout(layout, 'hero', hero) } };
  }
  return display?.primary === primary ? null : { display: { primary } };
}

/**
 * Template parameters of an explanation (UX §9.6): {cal} calibration, {ftp}, {weight}, {n} (levels, or the zone
 * number with {name} / {descriptor} for zone keys), {maxHr} + {from}, on-target band and recipe, {goal}.
 * @param {string} metric
 * @param {{ units?: string, ftp?: number|null, weightKg?: number|null, calibrationPct?: number|null,
 *   levels?: number|null, maxHr?: number|null, maxHrSource?: string|null, powerZone?: number|null,
 *   hrZone?: number|null, target?: object|null, goal?: object|null }} [info]
 * @returns {Record<string, any>}
 */
export function explainParams(metric, info = {}) {
  const p = {};
  const units = info.units === 'imperial' ? 'imperial' : 'metric';
  p.units = units;
  if (isNum(info.calibrationPct)) p.cal = Math.round(info.calibrationPct);
  if (isNum(info.ftp)) p.ftp = Math.round(info.ftp);
  if (isNum(info.weightKg)) {
    const w = fmtWeight(info.weightKg, units);
    p.weight = `${w.value.replace(/\.0$/, '')} ${w.unit}`;
  }
  if (isNum(info.maxHr)) p.maxHr = Math.round(info.maxHr);
  if (isNum(info.restHr)) p.restHr = Math.round(info.restHr);
  if (info.maxHrSource === 'user' || info.maxHrSource === 'age') p.from = t(`dq.from.${info.maxHrSource}`);
  if ((metric === 'level' || metric === 'timePerLevel') && isNum(info.levels)) p.n = info.levels;
  const kind = metric === 'hrZone' ? 'hr' : metric === 'powerZone' ? 'power' : null;
  const z = kind === 'hr' ? info.hrZone : kind === 'power' ? info.powerZone : null;
  if (kind && Number.isInteger(z)) {
    p.n = z;
    p.name = zoneName(z, kind);
    p.descriptor = zoneDescriptor(z, kind, { sentence: false });
  }
  const band = info.target;
  if (metric === 'onTarget' && band && isNum(band.lowW) && isNum(band.highW)) {
    p.zoneShort = zoneShort(band.zone, 'power');
    p.low = Math.max(0, ceilSafe(band.lowW));
    p.high = ceilSafe(band.highW) - 1;
    const r = band.recipe?.suggested;
    if (r?.feasible) p.recipe = t('recipe', { low: r.lowRpm, high: r.highRpm, level: r.level });
  }
  if (metric === 'goal' && info.goal) p.goal = goalText(info.goal, { units, style: 'title' });
  return p;
}

const NUMERIC = /^[−+-]?[\d.,:]+%?$/;

/**
 * Normalise a getValue() result for the explanation's value line: '172 W' / 172 / { value, unit } → { value,
 * unit }; null / undefined / '' → null (no value line).
 * @param {any} raw
 * @returns {{ value: string, unit: string } | null}
 */
export function explainValue(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  const numText = (v) => (isNum(v) ? String(Number(v.toFixed(2))) : DASH);
  if (typeof raw === 'number') return { value: numText(raw), unit: '' };
  if (typeof raw === 'string') {
    const m = /^(\S+)\s+(\S.{0,7})$/.exec(raw.trim());
    if (m && NUMERIC.test(m[1]) && !/\d/.test(m[2])) return { value: m[1], unit: m[2] };
    return { value: raw.trim(), unit: '' };
  }
  if (typeof raw === 'object') {
    const v = raw.value ?? raw.text ?? raw.num ?? null;
    const unit = raw.unit === null || raw.unit === undefined ? '' : String(raw.unit);
    if (v === null) return { value: DASH, unit };
    return { value: typeof v === 'number' ? numText(v) : String(v), unit };
  }
  return null;
}

/** What an explanation needs to know: the active ride's frozen values, a summary's, or the current settings. */
function explainInfo(ctx, context) {
  const s = ctx?.settings ?? {};
  const profile = s.profile ?? {};
  const c = context && typeof context === 'object' ? context : {};
  const rec = ctx?.recorder;
  const units = s.units === 'imperial' ? 'imperial' : 'metric';
  const ftp = effectiveFtp(profile);
  const info = {
    units, ftp: ftp?.watts ?? null, provisional: ftp?.provisional === true, weightKg: profile.weightKg ?? null,
    calibrationPct: s.bike?.powerCalibration ?? 100, levels: s.bike?.levels ?? 16, maxHr: effectiveMaxHr(profile),
    maxHrSource: maxHrSource(profile), powerZone: null, hrZone: null, target: null, goal: null,
    sources: null, recording: isActive(rec?.state), hrCoverage: null,
    hrZoneMethod: effectiveHrZoneMethod(profile), restHr: isNum(profile.restHr) ? profile.restHr : null,
  };
  const summary = c.summary ?? c.ride?.summary ?? null;
  if (summary) {
    Object.assign(info, {
      ftp: summary.ftp ?? info.ftp, provisional: summary.ftpProvisional === true, weightKg: summary.weightKg ?? info.weightKg,
      maxHr: summary.profileMaxHr ?? info.maxHr, maxHrSource: summary.maxHrSource ?? info.maxHrSource,
      hrCoverage: summary.hrCoverage ?? null,
      hrZoneMethod: summary.hrZoneMethod ?? info.hrZoneMethod, restHr: summary.profileRestHr ?? info.restHr,
    });
    if (c.ride) {
      Object.assign(info, { calibrationPct: c.ride.calibrationPct ?? info.calibrationPct, levels: c.ride.levels ?? info.levels,
        goal: c.ride.goal ?? null, sources: c.ride.sources ?? null });
    }
  } else if (info.recording) {
    try {
      const st = rec.stats();
      Object.assign(info, {
        ftp: st.ftp ?? info.ftp, provisional: st.ftpProvisional === true, weightKg: st.weightKg ?? info.weightKg,
        maxHr: st.profileMaxHr ?? info.maxHr, maxHrSource: st.maxHrSource ?? info.maxHrSource, levels: st.levels ?? info.levels,
        powerZone: st.powerZone, hrZone: st.hrZone, target: st.target, goal: rec.goal, sources: rec.sources,
        hrCoverage: st.hrCoverage ?? null,
        hrZoneMethod: st.hrZoneMethod ?? info.hrZoneMethod, restHr: st.profileRestHr ?? info.restHr,
      });
    } catch { /* settings values stay */ }
  }
  for (const k of ['calibrationPct', 'levels', 'ftp', 'weightKg', 'maxHr', 'maxHrSource', 'goal', 'target', 'sources']) {
    if (c[k] !== undefined && c[k] !== null) info[k] = c[k];
  }
  if (typeof c.provisional === 'boolean') info.provisional = c.provisional;
  return info;
}

/**
 * Explanation sheet (UX §4.7, §7.8, §9.6) for a data-metric key, app-wide through ctx.ui.explain: name and jargon,
 * the value (refreshed ≤ 1 / s while a ride records, "est." when estimated), what it means, "How it's worked out",
 * and — only when no ride is recording — "Make this the big number" for power, cadence, heart rate, speed, the ride
 * time and the distance (makeBigPatch()).
 * @param {object} ctx app context
 * @param {string} metricKey data-metric key (aliases of UX §9.6 allowed)
 * @param {{ getValue?: () => any, estimated?: boolean, context?: string|object, params?: Record<string, any> }} [opts]
 *   getValue → '172 W' | 172 | { value, unit } | null; context → 'live' | 'summary' | … or { summary, ride, live,
 *   calibrationPct, levels, … } (the values behind {ftp}, {cal}, {maxHr} …); params override template values
 * @returns {(reason?: string) => void} close
 */
export function openExplain(ctx, metricKey, { getValue, estimated, context, params } = {}) {
  const info = explainInfo(ctx, context);
  const src = info.sources ?? {};
  const est = typeof estimated === 'boolean' ? estimated : isEstimated(metricKey, src, info.hrCoverage);
  const copy = explainCopy(metricKey, {
    estimated: est, manualKnob: (src.level ?? 'manual') === 'manual', control: src.level === 'control',
    virtual: src.speed === 'virtual' || (!info.sources && ctx?.settings?.bike?.speedSource === 'power'),
    provisional: info.provisional, hrr: info.hrZoneMethod === 'hrr' && isNum(info.restHr),
    params: { ...explainParams(metricKey, info), ...(params ?? {}) },
  });
  if (!copy.title) return () => {};
  const cut = copy.title.indexOf(' · ');
  const name = cut > 0 ? copy.title.slice(0, cut) : copy.title;
  const num = h('span');
  const unit = h('small');
  const valueLine = h('div', { class: 'explain__value', hidden: true }, num, unit, est && estTag());
  const read = () => {
    let raw = null;
    try { raw = typeof getValue === 'function' ? getValue() : null; } catch { raw = null; }
    const v = explainValue(raw);
    show(valueLine, !!v);
    if (v) {
      setText(num, v.value);
      setText(unit, v.unit);
      show(unit, !!v.unit);
    }
  };
  read();
  const bigPatch = info.recording ? null : makeBigPatch(metricKey, ctx?.settings?.display);
  const makeBig = bigPatch ? h('button', { class: 'btn btn--ghost', type: 'button' }, t('explain.makeBig')) : null;
  const body = [
    h('header', { class: 'explain__head' }, h('h2', null, name), cut > 0 && h('span', null, copy.title)),
    valueLine,
    copy.text && h('p', { class: 'explain__text' }, copy.text),
    copy.how && h('details', { class: 'explain__how' }, h('summary', null, t('explain.how')), h('p', null, copy.how)),
    makeBig && h('div', { class: 'explain__actions' }, makeBig),
  ];
  let timer = 0;
  const close = dom.sheet(body, { cls: 'sheet--explain', onClose: () => clearInterval(timer) });
  if (typeof getValue === 'function' && info.recording) timer = setInterval(read, PAUSE_RULES.explainMs);
  makeBig?.addEventListener('click', () => {
    act(ctx, 'saveSettings', bigPatch);
    close('done');
  });
  return close;
}

// ---- ride menu -----------------------------------------------------------------------------------------------

const fullscreenSupported = () => globalThis.document?.fullscreenEnabled === true
  && typeof globalThis.document?.documentElement?.requestFullscreen === 'function';

/**
 * Turn full screen on or off from a tap (UX §7.11) and remember it in display.fullscreen.
 * @param {object} ctx
 * @param {boolean} on
 */
export function setFullscreen(ctx, on) {
  const doc = globalThis.document;
  try {
    if (on && !doc.fullscreenElement) doc.documentElement.requestFullscreen?.()?.catch?.(() => {});
    if (!on && doc.fullscreenElement) doc.exitFullscreen?.()?.catch?.(() => {});
  } catch { /* not allowed here */ }
  if ((ctx?.settings?.display?.fullscreen === true) !== on) act(ctx, 'saveSettings', { display: { fullscreen: on } });
}

/** A navigation row of the ride menu (icon · title · optional chevron). */
function menuRow(iconName, title, onClick, { chev = false, danger = false } = {}) {
  return h('button', { class: ['list-row', danger && 'list-row--danger'], type: 'button', onClick },
    dom.icon(iconName, 'list-row__ic'), h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, title)),
    chev && dom.icon('chevron-right', 'list-row__chev'));
}

/** A switch row: the switch is the only button (UX §4.4). */
function switchRow(iconName, title, read, write) {
  const sw = h('button', { class: 'switch', type: 'button', role: 'switch', 'aria-checked': String(read()), 'aria-label': title },
    h('span', { class: 'switch__thumb' }));
  const row = h('div', { class: 'list-row list-row--static' }, dom.icon(iconName, 'list-row__ic'),
    h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, title)), sw);
  sw.addEventListener('click', () => {
    const next = sw.getAttribute('aria-checked') !== 'true';
    sw.setAttribute('aria-checked', String(next));
    write(next);
  });
  return { row, sync: () => sw.setAttribute('aria-checked', String(read() === true)) };
}

/**
 * Ride menu (UX §5.2.9): Lock screen (riding) · Change goal (paused) · Heart-rate strap · Scenic video (1.5) · Sounds ·
 * Spoken updates · Full screen · Floating numbers (1.5, js/ui/floating-pip.js) · Help & diagnostics · Discard ride
 * (paused, confirm → ctx.discardRide; the app shows the Undo toast).
 * Rows follow the recorder state while the menu is open.
 * @param {object} ctx app context
 * @returns {(reason?: string) => void} close
 */
export function openRideMenu(ctx) {
  const rec = ctx?.recorder;
  const offs = [];
  let close = () => {};
  const settings = () => ctx?.settings ?? {};
  const lock = menuRow('lock', t('menu.lock'), () => {
    close('lock');
    setLock(ctx, true);
  });
  const goal = menuRow('target', t('menu.goal'), later(async () => {
    const mod = await loadSheets();
    if (typeof mod?.openGoalSheet !== 'function') { close('goal'); return; }
    const picked = await mod.openGoalSheet(ctx, { goal: rec?.goal ?? null });   // its sheet replaces this menu
    if (picked && rec?.state === 'paused') act(ctx, 'setGoal', picked);
  }), { chev: true });
  const strap = menuRow('heart', t('menu.strap'), later(async () => {
    const mod = await loadSheets();
    if (typeof mod?.openHrStrapSheet === 'function') mod.openHrStrapSheet(ctx);
    else close('strap');
  }), { chev: true });
  // 1.5 scenic video rides (UX §5.2.9, §7.34): choose another video, change its speed or switch it off mid-ride
  const video = menuRow('play-circle', t('video.title'), later(async () => {
    const mod = await import('./scenic.js');
    if (typeof mod?.openVideoSheet === 'function') mod.openVideoSheet(ctx);   // its sheet replaces this menu
    else close('video');
  }), { chev: true });
  // 2.10.0 race a lap: the lap in progress against the last or the fastest lap (its sheet replaces this menu)
  const lapRace = menuRow('flag', t('lapRace.menu'), later(() => openLapRaceSheet(ctx)), { chev: true });
  const sounds = switchRow('volume', t('menu.sounds'), () => settings().feedback?.sounds === true,
    (on) => act(ctx, 'saveSettings', { feedback: { sounds: on } }));
  const voice = switchRow('voice', t('menu.voice'), () => settings().feedback?.voice === true,
    (on) => act(ctx, 'saveSettings', { feedback: { voice: on } }));
  const full = fullscreenSupported()
    ? switchRow('fullscreen', t('menu.fullscreen'), () => settings().display?.fullscreen === true, (on) => setFullscreen(ctx, on))
    : null;
  // 1.5 floating numbers (UX §7.33, ARCHITECTURE §10 D29): its row follows the window; the tap closes this menu first
  const floating = floatingRow(ctx, { close: (reason) => close(reason) });
  offs.push(floating.dispose);
  const diag = menuRow('diagnostics', t('menu.diag'), () => {
    close('diagnostics');
    safe(() => ctx.router.go('#/diagnostics'));
  }, { chev: true });
  const discard = menuRow('trash', t('menu.discard'), later(async () => {
    close('discard');
    const time = fmtDuration(rec?.stats?.()?.movingSec);
    const ok = await dom.confirm({ title: t('discard.title'), body: t('discard.body', { time }), okText: t('discard.ok'),
      cancelText: t('discard.keep'), danger: true });
    if (ok && isActive(rec?.state)) act(ctx, 'discardRide');
  }), { danger: true });
  const list = h('div', { class: 'list' });
  const sync = () => {
    const riding = rec?.state === 'riding';
    const paused = rec?.state === 'paused';
    const rows = [riding && lock, paused && goal, strap, video, lapRace, sounds.row, voice.row, full?.row, floating.row, diag,
      paused && discard];
    list.replaceChildren(...rows.filter(Boolean));
    sounds.sync();
    voice.sync();
    full?.sync();
    floating.sync();
  };
  sync();
  close = dom.sheet(list, {
    title: t('menu.title'), cls: 'sheet--menu',
    onClose: () => { for (const off of offs.splice(0)) safe(off); },
  });
  if (typeof rec?.on === 'function') offs.push(rec.on('state', sync));
  if (typeof ctx?.events?.on === 'function') offs.push(ctx.events.on('settings', sync));
  if (globalThis.document) {
    globalThis.document.addEventListener('fullscreenchange', sync);
    offs.push(() => globalThis.document.removeEventListener('fullscreenchange', sync));
  }
  return close;
}

/**
 * 2.10.0 race a lap: Off · The last lap · The fastest lap (settings.ride.lapRace, kept for the next rides). A pick
 * saves and closes; the live chip and the Laps page show the race from the next render.
 * @param {object} ctx
 * @returns {(reason?: string) => void} close
 */
export function openLapRaceSheet(ctx) {
  const now = ctx?.settings?.ride?.lapRace ?? 'off';
  let close = () => {};
  const lead = h('p', { class: 'sheet__lead', id: 'lap-race-lead' }, t('lapRace.lead'));
  const g = choiceGroup({ labelledBy: 'lap-race-lead', value: now,
    options: ['off', 'last', 'fastest'].map((v) => ({ value: v, title: t(`lapRace.opt.${v}`), sub: t(`lapRace.opt.${v}Sub`) })),
    onPick: (v) => {
      act(ctx, 'saveSettings', { ride: { lapRace: v } });
      close('done');
    } });
  // 2.15.0: how the race is drawn on the Laps page (the track, two bars, the gap line); a tap there changes it too
  const viewLabel = h('p', { class: 'sheet__lead', id: 'lap-race-view' }, t('raceFig.viewLabel'));
  const views = segControl({ labelledBy: 'lap-race-view', value: ctx?.settings?.ride?.raceView ?? 'track',
    options: ['track', 'bars', 'gap'].map((v) => ({ value: v, label: t(`raceFig.view.${v}`) })),
    onPick: (v) => act(ctx, 'saveSettings', { ride: { raceView: v } }) });
  close = dom.sheet([lead, g.el, viewLabel, views.el], { title: t('lapRace.title'), cls: 'sheet--lap-race' });
  return close;
}

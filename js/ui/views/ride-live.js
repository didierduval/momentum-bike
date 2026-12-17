// Live ride view (UX_SPEC §5.2, §7.3–7.12): ride header (goal ring, moving time, sub-line, bike / heart-rate / menu
// chips), four swipe pages (Main from recorder.slots, All numbers, Graph, Laps) in portrait and landscape, the
// short-stop / no-data banner vs the paused sheet, touch lock, Back guard, full screen on the next tap and the number
// fit rule. Updates ≤ 4 / s by writing textContent on cached nodes; unmount removes every listener, timer, observer
// and chart. Mounted by views/ride.js while the recorder is riding or paused; pure helpers are exported for
// tests/live-logic.test.mjs (nothing touches window / document at import time).
// 1.5: a Video page before Main while the ride has a scenic video (UX §5.2.11, D30; built by ../scenic.js).

import * as dom from '../dom.js';
import * as charts from '../charts.js';
import { goalText, t, tList, tParts, zoneDescriptor, zoneFull, zoneName, zoneShort } from '../strings.js';
import {
  DASH, isNum, fmtCountdown, fmtDuration, fmtInt, fmtRange, distance as fmtDistance, speed as fmtSpeed,
} from '../../core/format.js';
import { hrZones, largestRemainder, powerZones, weekProgress } from '../../ride/metrics.js';
import { TILE_SLOTS, hiddenSlots, statKey } from '../../ride/slots.js';
import { tapBuzz } from '../feedback.js';
import {
  act, bindStepper, isEstimated, kcalMayBeEstimated, loadSheets, lockOn, metricDisplay, noDataSeconds, openExplain,
  openKnobPicker, openLapRaceSheet, openPausedSheet, openRideMenu, setLock, watchLink,
} from '../live-sheets.js';
import { createWorkoutPanel } from '../workout-panel.js';   // 1.3 guided workouts (UX §5.2.10, §7.24)
import { createRaceChip, lapRaceModel, liveLapRace, liveRaceTracks, raceExplainValue } from '../race.js';   // 1.4 race your past self (UX §5.2.4, §7.28)
import { nextRaceView, raceFigureModel } from '../../ride/race-view.js';   // 2.15.0 the race as a picture
import { createRaceFigure } from '../race-figure.js';
import { cleanMode, homeMode, modeNameKey, modeStats, nextMode, tileFamily } from '../../ride/tile-modes.js';   // 2.14.0 averages on tap
import { openLapPage } from '../lap-page.js';   // 2.14.0 the lap page
import { baseLapRule, lapDistIn, lapNum } from '../../core/lap-rule.js';   // 2.14.1 this ride's laps
import { lapRuleText, openLapRuleSheet } from '../lap-rule-sheet.js';
import { createVideoPage, videoWanted } from '../scenic.js';   // 1.5 scenic video rides (UX §5.2.11, §7.34)
import { isActivationEvent, trackHistoryGestures } from '../back-guard.js';   // 2.0: moved there (D36)
import {
  LAP_STATS, NUMBERS_NOW, NUMBERS_RIDE, pagesShown, startModeOf, validatePages,
} from '../../core/screen-config.js';   // 3.15 (D58): what the rider chose to see on each page

// 2.0 (ARCHITECTURE §10 D36): the Back-guard helpers live in ../back-guard.js, shared with the player; re-exported
// here, where views/ride.js starts the tracker and tests/review-ride-ui.test.mjs imports them.
export { gestureTracker, isActivationEvent, trackHistoryGestures } from '../back-guard.js';

/** Timings of the live view (UX §3.7, §5.2.8, §7.1, §7.6, §7.10). */
export const LIVE_RULES = Object.freeze({
  renderMs: 250,          // ≤ 4 updates / s
  chartMs: 1000,          // charts are fed at most once per second
  ariaMs: 5000,           // accessible labels refresh at most every 5 s
  staleSec: 3,            // bike data older than this: bike chip warn, live tiles stale
  noDataSec: 10,          // connected but silent → no-data banner
  autoLockMs: 10000,      // auto-lock after 10 s without a touch while riding
  swipeHintSec: 20,       // "Swipe for all numbers →" after 20 s of riding …
  swipeHintRides: 2,      // … on the first two rides
  swipeHintMs: 4000,
  hrNoneSec: 120,         // "No reading from the grips — try a strap" after 120 s of riding without a reading
  gapToastSec: 10,        // "No data for … while the screen was off"
  gapSettleMs: 1500,      // wait for queued notifications after the page comes back
  pauseTapMs: 600,        // Pause / Resume debounce
  lapTapMs: 2000,         // Lap debounce
  pageVisible: 0.6,       // a page is current when ≥ 60 % of it is visible
  modeFlashMs: 1400,      // 3.14: a tapped tile's new mode, big over it (UX §7.55)
});

const PAGES = Object.freeze(['main', 'numbers', 'graph', 'laps']);
const PAGE_LABELS = Object.freeze({ main: 'page.main', numbers: 'page.numbers', graph: 'page.graph', laps: 'page.laps' });
// the landscape cockpit, exactly as css/app.css section 14 (narrower windows keep the portrait header, UX §3.14)
const LANDSCAPE_MQ = '(orientation: landscape) and (max-height: 520px) and (min-width: 700px)';
const UI_KEY = 'momentum.ui';
const BEST_WINDOWS = Object.freeze({ best60: 60, best300: 300, best1200: 1200 });

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const clamp01 = (v) => (isNum(v) ? clamp(v, 0, 1) : 0);
const ceilSafe = (x) => Math.ceil(x - 1e-9);
const isActive = (state) => state === 'riding' || state === 'paused';
const h = (...args) => dom.h(...args);

// ---- pure helpers (tests/live-logic.test.mjs) --------------------------------------------------------------

/**
 * Zone-bar marker position 0…1 (UX §5.2.4): (zone index + position inside the zone) ÷ zone count; the open top zone
 * ends at `capTop` (power: 2 × FTP; heart rate: max HR).
 * @param {number|null} value
 * @param {{ min: number, max: number }[]|null} zones metrics.powerZones() / hrZones()
 * @param {number|null} [capTop]
 * @returns {number}
 */
export function zoneBarPos(value, zones, capTop = null) {
  if (!isNum(value) || !Array.isArray(zones) || !zones.length) return 0;
  let i = 0;
  for (let k = zones.length - 1; k > 0; k -= 1) {
    if (value >= zones[k].min) { i = k; break; }
  }
  const z = zones[i];
  const top = Number.isFinite(z.max) ? z.max : isNum(capTop) && capTop > z.min ? capTop : z.min;
  const within = top > z.min ? clamp((value - z.min) / (top - z.min), 0, 1) : 1;
  return clamp((i + within) / zones.length, 0, 1);
}

/**
 * Cadence-hero marker on the neutral 40–120 rpm track.
 * @param {number|null} cadence
 */
export function neutralPos(cadence) {
  return isNum(cadence) ? clamp((cadence - 40) / 80, 0, 1) : 0;
}

/**
 * The hero's number and unit (UX §5.2.4, ARCHITECTURE §10 D14): 3-s power in W, heart rate in bpm, cadence in rpm,
 * speed in km/h | mph (1 dp), the moving time like the header clock (m:ss, h:mm:ss above an hour, no unit), the
 * distance like the distance tile (1 dp) with km | mi. `raw` drives the zone bar, `zone` the zone pill.
 * @param {string} kind slot metric ('power', 'heartRate', 'cadence', 'speed', 'time', 'distance')
 * @param {object|null} st LiveStats
 * @param {'metric'|'imperial'} [units]
 * @returns {{ num: string, unit: string, raw: number|null, zone: number|null }}
 */
export function heroValue(kind, st, units = 'metric') {
  const s = st ?? {};
  const u = units === 'imperial' ? 'imperial' : 'metric';
  const zone = (z) => (Number.isInteger(z) ? z : null);
  switch (kind) {
    case 'heartRate':
      return { num: fmtInt(s.heartRate), unit: t('unit.bpm'), raw: s.heartRate ?? null, zone: zone(s.hrZone) };
    case 'cadence': return { num: fmtInt(s.cadence), unit: t('unit.rpm'), raw: s.cadence ?? null, zone: null };
    case 'speed': {
      const d = fmtSpeed(s.speed, u);
      return { num: d.value, unit: d.unit, raw: s.speed ?? null, zone: null };
    }
    case 'time': return { num: fmtDuration(s.movingSec), unit: '', raw: s.movingSec ?? null, zone: null };
    case 'distance': {
      const d = fmtDistance(s.distanceM, u, { decimals: 1 });
      return { num: d.value, unit: d.unit, raw: s.distanceM ?? null, zone: null };
    }
    default: {
      const p = s.power3s ?? s.power ?? null;
      return { num: fmtInt(p), unit: t('unit.w'), raw: p, zone: zone(s.powerZone) };
    }
  }
}

/**
 * A Main-page tile's number and unit (UX §5.2.4, D14), formatted as on All numbers: distance 1 dp (the label says KM /
 * MI, no unit), speed and avg speed 1 dp in km/h | mph, the moving time like the header clock, heart rate and avg
 * heart rate in whole bpm (the unit only on a big tile), kcal whole (no unit), cadence, power and avg power per
 * metricDisplay().
 * @param {string} metric slot metric
 * @param {object|null} st LiveStats
 * @param {{ units?: 'metric'|'imperial', levels?: number, big?: boolean }} [env]
 * @returns {{ num: string, unit: string }}
 */
export function tileValue(metric, st, { units = 'metric', levels, big = false } = {}) {
  const s = st ?? {};
  const u = units === 'imperial' ? 'imperial' : 'metric';
  switch (metric) {
    case 'distance': return { num: fmtDistance(s.distanceM, u, { decimals: 1 }).value, unit: '' };
    case 'speed':
    case 'avgSpeed': {
      const d = fmtSpeed(metric === 'speed' ? s.speed : s.avgSpeed, u);
      return { num: d.value, unit: d.unit };
    }
    case 'heartRate': return { num: fmtInt(s.heartRate), unit: big ? t('unit.bpm') : '' };
    case 'avgHeartRate': return { num: fmtInt(s.avgHr), unit: big ? t('unit.bpm') : '' };
    case 'kcal': return { num: fmtInt(s.kcal), unit: '' };
    case 'time': return { num: fmtDuration(s.movingSec), unit: '' };
    default: {
      const d = metricDisplay(statKey(metric) ?? '', s, { units: u, levels });
      return { num: d.value, unit: d.unit };
    }
  }
}

/** Metrics the landscape left column already shows (the clock in the ring, the distance under it). */
const LEFT_COLUMN = new Set(['time', 'distance']);

/**
 * Landscape cells of the Main page's tiles (UX §5.2.2, ARCHITECTURE §10 D14): a tile showing the time or the distance
 * is hidden (the left column shows both); the other tiles take the cells next to the hero in slot order — 4 tiles:
 * c1 c2 / c3 c4 (the automatic layout: b1 b2 / s1 s3, distance hidden), 3 tiles: c1 c2 / c3 across the row, 5 tiles:
 * c1 c2 / c3 c4 c5. Decided once at mount: rotating never moves a tile. An empty tile keeps its cell. 3.15 (D58): a
 * tile the rider hid takes none; 0–2 tiles fill the column beside the hero.
 * @param {Record<string, string|null>} slots recorder.slots
 * @param {string[]} [gone] the slots the rider hid (hiddenSlots), empty this ride
 * @returns {{ cells: Record<string, string|null>, count: number }} cells: slot → 'c1'…'c5', or null (hidden)
 */
export function landscapeCells(slots, gone = []) {
  const shown = TILE_SLOTS.filter((slot) => !gone.includes(slot) && !LEFT_COLUMN.has(slots?.[slot] ?? null));
  const cells = Object.fromEntries(TILE_SLOTS.map((slot) => [slot, null]));
  shown.forEach((slot, i) => { cells[slot] = `c${i + 1}`; });
  return { cells, count: shown.length };
}

/**
 * 3.15 (D58): the portrait Main page's tile rows with the tiles the rider hid left out — how many tiles each row shows
 * (the row's columns) and how many rows have any (the page's grid rows). An empty tile keeps its place, as in 1.0.
 * @param {string[]} [gone] the slots the rider hid (hiddenSlots), empty this ride
 * @returns {{ big: number, small: number, rows: number }}
 */
export function tileRows(gone = []) {
  const big = ['b1', 'b2'].filter((s) => !gone.includes(s)).length;
  const small = ['s1', 's2', 's3'].filter((s) => !gone.includes(s)).length;
  return { big, small, rows: (big ? 1 : 0) + (small ? 1 : 0) };
}

/**
 * 3.15 (D58): the swipe hint names the page it leads to — "Swipe for all numbers →" only when All numbers is next.
 * @param {string[]} pages pagesShown()
 * @returns {boolean}
 */
export function swipeHintFits(pages) {
  return Array.isArray(pages) && pages[1] === 'numbers';
}

/** "6:19 left" · "2.4 km to go" · "62 kcal to go". */
function leftText(progress, units) {
  if (progress.unit === 'm') {
    return t('rhead.toGoKm', { value: fmtDistance(progress.remaining, units, { decimals: 1 }).value, units });
  }
  if (progress.unit === 'kcal') return t('rhead.toGoKcal', { value: fmtInt(progress.remaining) });
  return t('rhead.left', { time: fmtCountdown(progress.remaining) });
}

/** Typed over-amount for strings.t(): { sec } "2:14" · { m } "0.4 km" · { kcal } "12 kcal". */
function overAmount(progress) {
  if (progress.unit === 'm') return { m: progress.over };
  if (progress.unit === 'kcal') return { kcal: progress.over };
  return { sec: progress.over };
}

/**
 * The ride header's sub-line (UX §5.2.1 table, §5.2.2 landscape): time / zone / distance / calorie goals ("6:19 left
 * · 30 min", "Paused · 6:19 left", "+2:14 · 30 min done"), free rides ("Free ride · 89 of 150 min this week",
 * "Paused"); "Demo · " prefix with the demo bike (portrait). Landscape: "79% · 6:19 left" / "79% · week" / "Paused" /
 * goal reached "+2:14 · done" (the ring keeps the clock, so the sub-line says done, with a check — §5.2.8).
 * @param {{ goal?: object|null, progress?: object|null, paused?: boolean, units?: string,
 *   week?: { minutes: number, goal: number }|null, demo?: boolean, landscape?: boolean }} s
 *   progress = LiveStats.goal (metrics.goalProgress; null for free rides)
 * @returns {string}
 */
export function headerSub({ goal = null, progress = null, paused = false, units = 'metric', week = null, demo = false,
  landscape = false } = {}) {
  const u = units === 'imperial' ? 'imperial' : 'metric';
  if (landscape) {
    if (paused) return t('rhead.pausedFree');
    if (!progress) return t('rhead.landWeek', { pct: weekPct(week) });
    if (progress.done) return t('rhead.landDone', { amount: overAmount(progress), units: u });
    return t('rhead.landSub', { pct: shownPct(progress.pct, false), left: leftText(progress, u) });
  }
  let sub;
  if (!progress) {
    sub = paused ? t('rhead.pausedFree') : t('rhead.free', { value: week?.minutes ?? null, goal: week?.goal ?? null });
  } else if (progress.done) {
    const goalWords = goal?.type === 'zone' ? t('goal.short.time', { n: Math.round((goal.value ?? 0) / 60) })
      : goalText(goal, { units: u, style: 'header' });
    sub = t('rhead.over', { amount: overAmount(progress), goal: goalWords, units: u });
  } else {
    const left = leftText(progress, u);
    sub = paused ? t('rhead.paused', { left }) : t('rhead.withGoal', { left, goal: goalText(goal, { units: u, style: 'header' }) });
  }
  return demo ? t('rhead.withDemo', { sub }) : sub;
}

/**
 * Accessible name of the header's goal ring: "{pct}% · " + the portrait sub-line in every orientation (the landscape
 * sub-line already starts with the percent, and is shorter than what a screen reader should hear).
 * @param {number|null} pct ringState().pct
 * @param {Parameters<typeof headerSub>[0]} s headerSub() input (landscape is ignored)
 * @returns {string}
 */
export function ringLabel(pct, s = {}) {
  const text = headerSub({ ...s, landscape: false });
  return pct === null || pct === undefined ? text : t('rhead.landSub', { pct, left: text });
}

/** Whole percent as shown ("79%" for 78.9 %), never 100 before the goal is actually reached. */
function shownPct(pct, done) {
  if (!isNum(pct)) return 0;
  const r = Math.round(Math.max(0, pct));
  return done ? r : Math.min(99, r);
}

function weekPct(week) {
  return week && isNum(week.minutes) && isNum(week.goal) && week.goal > 0
    ? shownPct((week.minutes / week.goal) * 100, week.minutes >= week.goal) : 0;
}

/**
 * Goal ring of the header: goal rides follow the goal; free rides show the live week (incl. this ride).
 * @param {{ progress?: object|null, week?: { minutes: number, goal: number, met?: boolean }|null }} s
 * @returns {{ p: number, done: boolean, pct: number|null }}
 */
export function ringState({ progress = null, week = null } = {}) {
  if (progress) {
    const done = progress.done === true;
    return { p: clamp01(progress.pct / 100), done, pct: shownPct(progress.pct, done) };
  }
  if (week && isNum(week.minutes) && isNum(week.goal) && week.goal > 0) {
    const pct = (week.minutes / week.goal) * 100;
    const done = week.met === true || pct >= 100;
    return { p: clamp01(pct / 100), done, pct: shownPct(pct, done) };
  }
  return { p: 0, done: false, pct: null };
}

/**
 * Status dot of the bike chip: ok (connected, fresh data), warn (reconnecting / connecting, or connected but
 * silent > 3 s), off (not connected).
 * @param {{ state: string, silentSec?: number|null }} s
 * @returns {'ok'|'warn'|'off'}
 */
export function bikeDot({ state, silentSec = null }) {
  if (state === 'connected') return isNum(silentSec) && silentSec > LIVE_RULES.staleSec ? 'warn' : 'ok';
  if (state === 'reconnecting' || state === 'connecting' || state === 'requesting') return 'warn';
  return 'off';
}

/**
 * Status dot of the heart-rate chip: ok with a fresh reading, warn while a strap reconnects, else off (hollow).
 * @param {{ heartRate: number|null, hrmState?: string }} s
 * @returns {'ok'|'warn'|'off'}
 */
export function hrDot({ heartRate, hrmState = 'idle' }) {
  if (isNum(heartRate)) return 'ok';
  return hrmState === 'reconnecting' || hrmState === 'connecting' ? 'warn' : 'off';
}

/**
 * Why the heart-rate tile shows "--" (UX §5.2.4, §5.2.8, §7.22): "Reconnecting strap…", "Reading…" (1.2: hands
 * on the grips, the console still counting up from its default), "Hold the grips" (grips; after 120 s of riding
 * without a single reading "No reading from the grips — try a strap") or "No heart rate".
 * @param {{ hrSource: string|null, hrmState?: string, hrSeen?: boolean, movingSec?: number, measuring?: boolean }} s
 * @returns {string} strings key
 */
export function hrMissingKey({ hrSource, hrmState = 'idle', hrSeen = false, movingSec = 0, measuring = false }) {
  if (hrmState === 'reconnecting' || hrmState === 'connecting') return 'tile.hrStrap';
  if (hrSource === 'grips' && measuring) return 'tile.hrMeasuring';
  if (hrSource === 'grips') return !hrSeen && movingSec >= LIVE_RULES.hrNoneSec ? 'tile.hrGripsNone' : 'tile.hrGrips';
  return 'tile.hrNone';
}

/**
 * Cadence target chip of zone rides (UX §5.2.8): the range for the current level, met / below (▲) / above (▼);
 * null (hidden) when the range is not feasible.
 * @param {{ lowRpm: number, highRpm: number, feasible: boolean }|null} range powerRecipe().current
 * @param {number|null} cadence
 * @returns {{ text: string, state: 'met'|'below'|'above', low: number, high: number } | null}
 */
export function cadenceChip(range, cadence) {
  if (!range || range.feasible !== true || !isNum(range.lowRpm) || !isNum(range.highRpm)) return null;
  const c = isNum(cadence) ? Math.round(cadence) : null;
  const state = c === null || c < range.lowRpm ? 'below' : c > range.highRpm ? 'above' : 'met';
  return { text: fmtRange(range.lowRpm, range.highRpm), state, low: range.lowRpm, high: range.highRpm };
}

/**
 * Level target chip of zone rides: "target 9" (met) or "turn to 9" ▲ / ▼.
 * @param {{ suggestedLevel: number }|null} recipe metrics.powerRecipe()
 * @param {number|null} level
 * @returns {{ key: string, n: number, met: boolean, dir: 'up'|'down'|null } | null}
 */
export function levelChip(recipe, level) {
  const n = recipe?.suggestedLevel;
  if (!Number.isInteger(n) || !isNum(level)) return null;
  const met = Math.round(level) === n;
  return { key: met ? 'target.level' : 'target.turn', n, met, dir: met ? null : n > level ? 'up' : 'down' };
}

/** 2.11.0: onTargetChip() of a heart-rate zone ride (bounds ⌈low⌉ … ⌈high⌉ − 1 bpm; zone 5 has no top). */
function hrTargetChip(state, { onTargetSec, hr, target }) {
  if (!isNum(target.lowBpm)) return null;
  if (!isNum(hr)) return { kind: 'wait', icon: 'heart', text: t('target.hr.wait') };
  const low = Math.max(0, ceilSafe(target.lowBpm));
  const high = isNum(target.highBpm) ? ceilSafe(target.highBpm) - 1 : Infinity;
  const v = Math.round(hr);
  let side = state;
  if (side !== 'in' && side !== 'above' && side !== 'below') side = v >= low && v <= high ? 'in' : v > high ? 'above' : 'below';
  if (side === 'above') return { kind: 'above', icon: 'arrow-down', text: t('target.hr.above', { n: Math.max(0, v - high) }) };
  if (side === 'below') return { kind: 'below', icon: 'arrow-up', text: t('target.hr.below', { n: Math.max(0, low - v) }) };
  return { kind: 'in', icon: 'heart', text: t('target.hr.in', { time: fmtDuration(isNum(onTargetSec) ? onTargetSec : 0) }) };
}

/**
 * The hero's on-target chip (UX §5.2.8): "On target · 14:52" (cumulative) · "Ease off · 12 W over" · "Push · 9 W to
 * go", n measured from the shown band edges (⌈low⌉ … ⌈high⌉ − 1) with 3-s power.
 * @param {'in'|'above'|'below'|null} state LiveStats.targetState
 * 2.11.0: a heart-rate zone ride (`target.by === 'hr'`) measures with `hr` in bpm ("Push · 6 bpm to go"); without a
 * heart rate now (grips let go, the console still measuring) "Waiting for heart rate".
 * @param {{ onTargetSec?: number|null, power?: number|null, target?: { lowW: number, highW: number }|null,
 *   hr?: number|null }} s
 * @returns {{ kind: 'in'|'above'|'below'|'wait', icon: string, text: string } | null}
 */
export function onTargetChip(state, { onTargetSec = 0, power = null, target = null, hr = null } = {}) {
  if (target?.by === 'hr') return hrTargetChip(state, { onTargetSec, hr, target });
  if (!target || !isNum(target.lowW) || !isNum(target.highW)) return null;
  const low = Math.max(0, ceilSafe(target.lowW));
  const high = ceilSafe(target.highW) - 1;
  const p = isNum(power) ? Math.round(power) : null;
  let side = state;
  if (side !== 'in' && side !== 'above' && side !== 'below') {
    side = p === null || (p >= low && p <= high) ? 'in' : p > high ? 'above' : 'below';
  }
  if (side === 'above') return { kind: 'above', icon: 'arrow-down', text: t('target.above', { n: p === null ? null : Math.max(0, p - high) }) };
  if (side === 'below') return { kind: 'below', icon: 'arrow-up', text: t('target.below', { n: p === null ? null : Math.max(0, low - p) }) };
  return { kind: 'in', icon: 'check', text: t('target.in', { time: fmtDuration(isNum(onTargetSec) ? onTargetSec : 0) }) };
}

/**
 * Time-in-zones rows (UX §10.4): every zone in order, "Z3 Tempo" + descriptor, m:ss, largest-remainder percent,
 * fill share; 0-s zones are `empty`.
 * @param {(number|null)[]|null} secs Summary.powerZoneSecs / hrZoneSecs
 * @param {'power'|'hr'} [kind]
 * @returns {{ zone: number, key: string, name: string, desc: string, time: string, pct: number, p: number,
 *   empty: boolean }[] | null}
 */
export function zoneRows(secs, kind = 'power') {
  if (!Array.isArray(secs) || !secs.length) return null;
  const vals = secs.map((v) => (isNum(v) && v > 0 ? v : 0));
  const total = vals.reduce((a, v) => a + v, 0);
  const pcts = largestRemainder(vals);
  return vals.map((v, i) => ({
    zone: i + 1, key: `${kind === 'hr' ? 'h' : 'p'}${i + 1}`, name: zoneShort(i + 1, kind),
    desc: zoneDescriptor(i + 1, kind, { sentence: false }), time: fmtDuration(v), pct: pcts[i],
    p: total > 0 ? v / total : 0, empty: v === 0,
  }));
}

/**
 * Laps table rows (UX §5.2.7), current lap first: # · Time · km · W · rpm · bpm.
 * @param {object[]} laps recorder.lapStats() (oldest first; the last one is the current lap)
 * @param {'metric'|'imperial'} [units]
 * @returns {{ n: number, cells: string[], current: boolean }[]}
 */
export function lapRows(laps, units = 'metric') {
  const list = Array.isArray(laps) ? laps : [];
  return list.map((lap, i) => ({
    n: lap?.index ?? i + 1,
    cells: [String(lap?.index ?? i + 1), fmtDuration(lap?.movingSec), fmtDistance(lap?.distanceM, units).value,
      fmtInt(lap?.avgPower), fmtInt(lap?.avgCadence), fmtInt(lap?.avgHr)],
    current: i === list.length - 1,
  })).reverse();
}

/**
 * Lap-card deltas vs the previous lap ("▲ 6 W", "▼ 2 rpm"), always neutral in colour; null where a side is missing
 * or the change rounds to zero.
 * @param {object|null} cur LiveStats.lap
 * @param {object|null} prev LiveStats.prevLap
 * @param {'metric'|'imperial'} [units]
 * @returns {{ power: object|null, cadence: object|null, hr: object|null, distance: object|null }}
 */
export function lapDeltas(cur, prev, units = 'metric') {
  const delta = (a, b, fmt) => {
    if (!prev || !isNum(a) || !isNum(b)) return null;
    const text = fmt(Math.abs(a - b));
    if (/^0(\.0+)?$/.test(text.split(' ')[0])) return null;
    return { dir: a > b ? 'up' : 'down', text };
  };
  return {
    power: delta(cur?.avgPower, prev?.avgPower, (d) => `${fmtInt(d)} ${t('unit.w')}`),
    cadence: delta(cur?.avgCadence, prev?.avgCadence, (d) => `${fmtInt(d)} ${t('unit.rpm')}`),
    hr: delta(cur?.avgHr, prev?.avgHr, (d) => `${fmtInt(d)} ${t('unit.bpm')}`),
    distance: delta(cur?.distanceM, prev?.distanceM, (d) => fmtDistance(d, units).value),
  };
}

/**
 * Moving time at the start of each lap ("started at 20:00"): the sum of the earlier laps' moving time.
 * @param {object[]} laps recorder.lapStats()
 * @returns {number[]}
 */
export function lapStarts(laps) {
  let at = 0;
  return (Array.isArray(laps) ? laps : []).map((lap) => {
    const start = at;
    at += isNum(lap?.movingSec) ? lap.movingSec : 0;
    return start;
  });
}

/**
 * "every 10 min" / "every 5 km" for the auto-lap notes, or null without auto laps.
 * @param {{ autoLapMin?: number, autoLapKm?: number }} rideSettings
 * @param {'metric'|'imperial'} [units]
 * @returns {string|null}
 */
export function autoLapEvery({ autoLapMin = 0, autoLapKm = 0 } = {}, units = 'metric') {
  if (isNum(autoLapMin) && autoLapMin > 0) return t('goal.chip.time', { n: Math.round(autoLapMin) });
  if (isNum(autoLapKm) && autoLapKm > 0) {   // 2.14.1: any half km / mi ("2.5 km")
    return t('goal.chip.distance', { n: lapNum(lapDistIn(autoLapKm, units)), units });
  }
  return null;
}

/**
 * Whether to show "Swipe for all numbers →" now (UX §3.7): the first two rides, after 20 s of riding, once per
 * ride, only while the rider is still on the Main page and has not swiped yet.
 * @param {{ count: number, movingSec: number, shown: boolean, swiped: boolean, page: number, riding: boolean }} s
 */
export function swipeHintDue({ count = 0, movingSec = 0, shown = false, swiped = false, page = 0, riding = true }) {
  return riding && !shown && !swiped && page === 0 && count < LIVE_RULES.swipeHintRides
    && isNum(movingSec) && movingSec >= LIVE_RULES.swipeHintSec;
}

/**
 * Next page for ← / → (UX §12), or null at the ends.
 * @param {string} key KeyboardEvent.key
 * @param {number} page
 * @param {number} [count]
 */
export function pageStep(key, page, count = PAGES.length) {
  const next = key === 'ArrowRight' ? page + 1 : key === 'ArrowLeft' ? page - 1 : page;
  return next !== page && next >= 0 && next < count ? next : null;
}

/**
 * Longest silence (s) in a list of data times plus the open gap until `now` ("No data for {gap} while the screen
 * was off"), from `from` (the moment the page was hidden).
 * @param {number[]} times epoch ms of data events while hidden, ascending
 * @param {number} from epoch ms (hidden at, or the last data before)
 * @param {number} now
 */
export function longestGapSec(times, from, now) {
  const meter = gapMeter(from);
  for (const at of Array.isArray(times) ? times : []) meter.note(at);
  return meter.gapSec(now);
}

/**
 * The same longest silence as a running maximum, for the hidden page: no list to cap, so hours of notifications with
 * the screen off can never leave a stale "last" time behind (a capped list did, and announced a gap that never was).
 * @param {number} from epoch ms (hidden at, or the last data before)
 * @returns {{ note(at: number): void, gapSec(now: number): number }}
 */
export function gapMeter(from) {
  let prev = isNum(from) ? from : 0;
  let max = 0;
  return {
    /** A data event at `at` (epoch ms). */
    note(at) {
      if (!isNum(at)) return;
      max = Math.max(max, at - prev);
      prev = Math.max(prev, at);
    },
    /** Longest silence so far, the open one until `now` included (s). */
    gapSec(now) {
      return Math.max(max, (isNum(now) ? now : prev) - prev) / 1000;
    },
  };
}

/**
 * The ride's frozen configuration from a recorder snapshot (source, calibration, knob scale, auto laps), with the
 * settings as fallback.
 * @param {object|null} snap recorder.snapshot()
 * @param {object|null} settings
 */
export function frozenConfig(snap, settings) {
  const s = settings ?? {};
  const rs = snap?.rideSettings ?? {};
  return {
    source: snap?.source === 'sim' || (!snap && s.bike?.demo === true) ? 'sim' : 'bike',
    calibrationPct: isNum(snap?.calibrationPct) ? snap.calibrationPct : s.bike?.powerCalibration ?? 100,
    levels: Number.isInteger(snap?.levels) ? snap.levels : s.bike?.levels ?? 16,
    autoLapMin: isNum(rs.autoLapMin) ? rs.autoLapMin : s.ride?.autoLapMin ?? 0,
    autoLapKm: isNum(rs.autoLapKm) ? rs.autoLapKm : s.ride?.autoLapKm ?? 0,
  };
}

/**
 * Template parts with live slots: `{param}` placeholders become <b> nodes whose text set() updates (a "%" right
 * after one joins it, "86%"); everything before `wrapBefore` goes into <span class="hero__avg">.
 * @param {string} key strings key
 * @param {string[]} names params rendered as live <b> nodes
 * @param {{ wrapBefore?: string|null }} [opts]
 * @returns {{ nodes: Node[], set(name: string, text: string): void }}
 */
function liveTemplate(key, names, { wrapBefore = null } = {}) {
  const parts = tParts(key, Object.fromEntries(names.map((n) => [n, `{${n}}`])));
  const slots = {};
  const pct = {};
  const out = [];
  let avg = null;
  for (let i = 0; i < parts.length; i += 1) {
    const p = parts[i];
    if (wrapBefore && p.param === wrapBefore && out.length) {
      avg = h('span', { class: 'hero__avg' }, out.splice(0));
    }
    if (p.param && names.includes(p.param)) {
      const b = h('b');
      slots[p.param] = b;
      out.push(b);
      const next = parts[i + 1];
      if (next && !next.param && next.text.startsWith('%')) {
        pct[p.param] = true;
        next.text = next.text.slice(1);
      }
    } else if (p.text) {
      out.push(document.createTextNode(p.text));
    }
  }
  return {
    nodes: avg ? [avg, ...out] : out,
    set(name, text) {
      const b = slots[name];
      if (!b) return;
      const s = text === null || text === undefined ? DASH : String(text);
      const v = pct[name] && s !== DASH ? `${s}%` : s;
      if (b.textContent !== v) b.textContent = v;
    },
  };
}

// ---- Back and history gestures (UX §7.11): isActivationEvent, gestureTracker and trackHistoryGestures live in
// ../back-guard.js since 2.0 (imported and re-exported at the top of this file) ----------------------------------

// ---- per-ride memory (survives a remount, e.g. the Diagnostics round trip) -----------------------------------

const memory = { startedAt: null, page: 0, relock: false, hintShown: false, swiped: false };

function readUi() {
  try {
    const raw = globalThis.localStorage?.getItem(UI_KEY);
    const obj = raw ? JSON.parse(raw) : {};
    return obj && typeof obj === 'object' ? obj : {};
  } catch {
    return {};
  }
}

function writeUi(patch) {
  try {
    globalThis.localStorage?.setItem(UI_KEY, JSON.stringify({ ...readUi(), ...patch }));
  } catch { /* private mode: the hint may show again */ }
}

// ---- the view ------------------------------------------------------------------------------------------------

let live = null;

/** View module (CONTRACT_CHANGES §8.6): mounted into #view by views/ride.js while a ride is active. */
export default {
  id: 'ride-live',
  /**
   * @param {HTMLElement} root the view outlet (#view)
   * @param {object} ctx app context
   * @param {{ id?: string, query?: object }} [params]
   */
  mount(root, ctx, params = {}) {
    live?.destroy();
    live = null;
    // 1.5 (UX §7.34): a video chosen or switched off from the ride menu rebuilds the view with or without its page;
    // focus that was in the old view (the ⋯ chip the closing sheet gave it back to) goes to the new view's ⋯ chip
    const remount = () => {
      if (!live) return;
      const active = globalThis.document?.activeElement;
      const focused = !!active && active !== root && root.contains(active);
      live.destroy();
      live = null;
      try {
        live = createLiveView(root, ctx, params, remount);
      } catch (err) {
        console.error('[ride-live] remount failed', err);
      }
      if (focused) root.querySelector('.rhead__chips .chip-ic:last-child')?.focus({ preventScroll: true });
    };
    try {
      live = createLiveView(root, ctx, params, remount);
    } catch (err) {
      console.error('[ride-live] mount failed', err);
    }
  },
  unmount() {
    live?.destroy();
    live = null;
  },
};

/**
 * Build the live ride into `root` and wire it up.
 * @param {HTMLElement} root
 * @param {object} ctx
 * @param {object} [params]
 * @param {(() => void)|null} [remount] rebuilds the view (1.5: the Video page comes or goes)
 * @returns {{ destroy(): void }}
 */
function createLiveView(root, ctx, params = {}, remount = null) {
  const rec = ctx.recorder;
  const bike = ctx.bike;
  const offs = [];
  const sheets = new Map();     // kind → close() of the sheets this view opened (a new sheet replaces its kind)
  let dead = false;
  const listen = (target, type, fn, opts) => {
    if (!target?.addEventListener) return;
    target.addEventListener(type, fn, opts);
    offs.push(() => target.removeEventListener(type, fn, opts));
  };
  const subscribe = (emitter, type, fn) => {
    const off = typeof emitter?.on === 'function' ? emitter.on(type, fn) : null;
    if (typeof off === 'function') offs.push(off);
  };
  const track = (kind, close) => {
    if (typeof close === 'function') sheets.set(kind, close);
    return close;
  };

  // ---- frozen ride configuration ----
  let snap = null;
  try { snap = rec.snapshot(); } catch { snap = null; }
  const frozen = frozenConfig(snap, ctx.settings);
  snap = null;
  // 2.14.1: the ride's auto lap as it is now (the lap page may change it), else as frozen at the start
  const lapCfg = () => { const a = rec.autoLap; return a ? { autoLapKm: a.km, autoLapMin: a.min } : frozen; };
  const sources = rec.sources ?? {};
  const slots = rec.slots ?? {};
  // 3.15 (D58): the pages and numbers the rider chose (Settings › Bike rides › Ride screen), as at this mount
  const pageCfg = validatePages(ctx.settings?.display?.pages);
  const pageList = pagesShown(pageCfg);   // 'main' first, then the pages not hidden
  const has = (page) => pageList.includes(page);
  const startedAt = rec.startedAt;
  if (memory.startedAt !== startedAt) Object.assign(memory, { startedAt, page: 0, relock: false, hintShown: false, swiped: false });
  const link = watchLink(bike, { droppedAt: rec.pauseReason === 'disconnect' ? rec.pausedAt : null });
  offs.push(() => link.dispose());
  const first = rec.stats();
  const zones = { power: powerZones(first.ftp), hr: hrZones(first.profileMaxHr, first.profileRestHr, first.hrZoneMethod) };
  const caps = {
    ftp: isNum(first.ftp) && first.ftp > 0,
    maxHr: isNum(first.profileMaxHr) && first.profileMaxHr > 0,
    power: (sources.power ?? null) !== null,
    hr: (sources.hr ?? null) !== null,
    cadence: (sources.power === 'estimate') || isNum(first.cadence),
  };
  const isDemo = () => frozen.source === 'sim' || bike?.isSim === true;
  const units = () => (ctx.settings?.units === 'imperial' ? 'imperial' : 'metric');
  const mq = typeof globalThis.matchMedia === 'function' ? globalThis.matchMedia(LANDSCAPE_MQ) : null;
  const landscape = () => mq?.matches === true;
  const reducedMotion = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
  const token = `rg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

  const textCache = new WeakMap();
  const setText = (el, value) => {
    if (!el) return false;
    const s = value === null || value === undefined ? DASH : String(value);
    if (textCache.get(el) === s) return false;
    textCache.set(el, s);
    el.textContent = s;
    return true;
  };
  const show = (el, on) => {
    if (!el) return;
    if (on) el.removeAttribute('hidden');
    else if (!el.hasAttribute('hidden')) el.setAttribute('hidden', '');
  };
  const setData = (el, key, value) => {
    if (el.dataset[key] !== value) el.dataset[key] = value;
  };
  const setVar = (el, name, value) => {
    const v = String(value);
    if (el.style.getPropertyValue(name) !== v) el.style.setProperty(name, v);
  };
  const setIcon = (svg, name) => {
    const use = svg?.querySelector?.('use');
    const href = dom.iconHref(name);
    if (use && use.getAttribute('href') !== href) use.setAttribute('href', href);
  };
  const setAria = (el, text) => {
    if (el && text && el.getAttribute('aria-label') !== text) el.setAttribute('aria-label', text);
  };
  const fit = (el, opts) => { try { dom.fitNumber(el, opts); } catch { /* not laid out */ } };
  const estTag = () => h('span', { class: 'tag tag--est' }, t('common.est'));

  // ---- header ----
  const ring = charts.ringSvg(52, 6);
  ring.el.style.removeProperty('--ring-sw');    // the CSS sets the stroke per orientation (52 px / 128 px ring)
  ring.update(0);
  const ringPct = h('span', { class: 'rhead__pct' });
  const ringEl = h('div', { class: 'rhead__goal ring ring--52', role: 'img', dataset: { metric: 'goal' } }, ring.el,
    h('div', { class: 'ring__center' }, ringPct));
  const clock = h('span', { class: 'rhead__clock', 'aria-hidden': 'true' });
  const subIcon = dom.icon('pause');
  subIcon.setAttribute('hidden', '');
  const subText = h('span', { class: 'rhead__left' });
  const sub = h('span', { class: 'rhead__sub' }, subIcon, subText);
  const timeEl = h('div', { class: 'rhead__time', dataset: { metric: 'movingTime' } }, clock, sub);
  const bikeIcon = dom.icon('bike');
  const bikeDotEl = h('span', { class: 'dot dot--off' });
  const bikeChipEl = h('button', { class: 'chip-ic', type: 'button' }, bikeIcon, bikeDotEl);
  const hrDotEl = h('span', { class: 'dot dot--off' });
  const hrChipEl = h('button', { class: 'chip-ic', type: 'button' }, dom.icon('heart'), hrDotEl);
  const moreChip = h('button', { class: 'chip-ic', type: 'button', 'aria-label': t('chip.more') }, dom.icon('more'));
  const lockHint = h('span', { class: 'u-sr', id: `${token}-hint` }, t('sr.holdHint'));
  const lockChip = h('button', { class: 'chip-ic chip-ic--lock', type: 'button', 'aria-label': t('chip.lock'),
    'aria-describedby': lockHint.id }, dom.icon('lock'));
  const chips = h('div', { class: 'rhead__chips' }, bikeChipEl, hrChipEl, moreChip);
  const distNum = h('b');
  const distUnit = h('span');
  const distEl = h('div', { class: 'rhead__dist', dataset: { metric: 'distance' } }, distNum, distUnit);

  // ---- hero, tiles, trend ----
  const hero = createHero(slots.hero ?? 'power');
  const raceChip = createRaceChip(ctx, hero.el);   // 1.4: in the hero's foot, hidden without a race
  // 3.15 (D58): the tiles the rider hid take no place; an empty one (nothing left for this bike to show) keeps it
  const gone = hiddenSlots(ctx.settings?.display?.layout).filter((s) => !slots[s]);
  const tiles = TILE_SLOTS.map((slot) => createTile(slot, slots[slot], gone.includes(slot)));
  const land = landscapeCells(slots, gone);   // landscape grid cells (CSS only reads them in landscape)
  tiles.forEach((tile, i) => { tile.el.dataset.cell = land.cells[TILE_SLOTS[i]] ?? 'off'; });
  const trendCanvas = h('canvas', { class: 'chart__canvas', dataset: { chart: 'trend' } });
  const trendBox = h('div', { class: 'trend' }, h('span', { class: 'trend__label' }, t('chart.trend')), trendCanvas);
  // 3.15 (D58): a tile the rider hid is left out; the others of its row share it, a row without any goes
  const rowsN = tileRows(gone);
  const row2 = h('div', { class: 'tiles2', dataset: { n: String(rowsN.big) }, hidden: !rowsN.big }, tiles[0].el, tiles[1].el);
  const row3 = h('div', { class: 'tiles3', dataset: { n: String(rowsN.small) }, hidden: !rowsN.small }, tiles[2].el,
    tiles[3].el, tiles[4].el);
  const dash = h('div', { class: 'ride__page dash', dataset: { page: 'main', cells: String(land.count),
    rows: String(rowsN.rows) } }, hero.el, row2, row3, trendBox);

  // ---- pages 2–4 ----
  const nums = createNumbers();
  const graph = createGraph();
  const laps = createLaps();
  // 1.5 scenic video rides (UX §5.2.11, §7.34, ARCHITECTURE §10 D30): while the ride has a video, a Video page comes
  // first; its tiles are Main-page tiles, updated with the others. `mainAt` is the Main page's index (1 with a video).
  const video = createVideoPage(ctx, { slots, makeTile: (metric) => createTile('b1', metric) });
  if (video) tiles.push(...video.tiles);
  const mainAt = video ? 1 : 0;
  if (memory.video !== !!video) memory.page = video ? 0 : Math.max(0, memory.page - 1);   // the page came or went
  memory.video = !!video;
  // 3.15 (D58): only the pages the rider shows; pageKeys[i] is the page at pager index i
  const pageOf = { main: dash, numbers: nums.el, graph: graph.el, laps: laps.el };
  const pageKeys = [...(video ? ['video'] : []), ...pageList];
  const pageEls = pageKeys.map((p) => (p === 'video' ? video.el : pageOf[p]));
  memory.page = clamp(memory.page, 0, pageEls.length - 1);
  const pagesEl = h('div', { class: 'ride__pages' }, pageEls);
  const dots = pageKeys.map((p, i) => h('button', { class: 'pager__dot', type: 'button',
    'aria-label': p === 'video' ? video.label : t(PAGE_LABELS[p]), onClick: () => goPage(i) }));
  const pager = h('nav', { class: 'pager', hidden: dots.length < 2 }, dots);

  // ---- controls ----
  const lapCount = h('span', { class: 'rc__count' });
  const lapBtn = h('button', { class: 'rc__lap', type: 'button' }, dom.icon('flag'), t('rc.lap'), lapCount);
  const pauseIcon = dom.icon('pause', 'ic--fill');
  const pauseText = h('span', null, t('rc.pause'));
  const pauseBtn = h('button', { class: 'rc__pause', type: 'button' }, pauseIcon, pauseText);
  const rc = h('div', { class: 'rc' }, lapBtn, pauseBtn);

  const rideEl = h('div', { class: 'ride' }, h('h1', { class: 'u-sr' }, t('sr.rideH1')), lockHint, ringEl, timeEl, chips,
    distEl, pagesEl, pager, rc);
  // 1.3 guided workouts (UX §5.2.10): the workout panel under the ride header, on every page (its own module)
  const workout = createWorkoutPanel(ctx, { ride: rideEl });
  pagesEl.before(workout.el);
  offs.push(() => workout.destroy());
  root.append(rideEl);
  offs.push(() => rideEl.remove());
  if (video) offs.push(() => video.destroy());   // 1.5: stops the YouTube player

  // ---- charts (after insertion so they can measure) ----
  const trend = charts.trend(trendCanvas, rec.streams.power, { zones: zones.power, ftp: first.ftp, target: first.target });
  offs.push(() => trend.destroy());
  if (has('graph')) graph.start();
  offs.push(() => ring.destroy());

  // =========================================================================================================
  // Hero
  // =========================================================================================================

  /** The hero (UX §4.6, §5.2.4) for power, heart rate, cadence, speed, or (D14) the moving time or the distance. */
  function createHero(kind) {
    const SPECS = {
      power: { icon: 'power', label: 'hero.power', zoneKind: 'power' },
      heartRate: { icon: 'heart', label: 'hero.hr', zoneKind: 'hr' },
      cadence: { icon: 'cadence', label: 'hero.cadence', neutral: true },
      speed: { icon: 'speed', label: 'hero.speed' },
      // neutral heroes without a bar or a foot; their accessible name uses the All-numbers label
      time: { icon: 'clock', label: 'hero.time', sr: 'label.movingTime', bare: true },
      distance: { icon: 'route', label: 'hero.distance', sr: 'label.distance', bare: true },
    };
    const spec = SPECS[kind] ?? SPECS.power;
    // 2.14.0 averages on tap: power, heart rate, cadence and speed cycle now · 30 s · lap · last lap · ride (kept)
    const avg = modeSlot(SPECS[kind] ? kind : 'power', 'hero');
    const z = spec.zoneKind === 'hr' ? zones.hr : spec.zoneKind === 'power' ? zones.power : null;
    const est = isEstimated(kind, sources);
    const metricKey = SPECS[kind] ? statKey(kind) : 'power';   // data-metric: the explanation key ('movingTime')
    const el = h('section', { class: ['hero', !z && 'hero--neutral'], dataset: { metric: metricKey, zone: 'none' },
      role: 'group', tabindex: '0' });
    const pillN = h('span', { class: 'zone-pill__n' });
    const pillName = h('span', { class: 'zone-pill__name' });   // a narrow hero shows "Z4" only (CSS)
    const pill = h('span', { class: 'zone-pill', hidden: true }, pillN, pillName);
    // 3.14: the label names what the hero shows ("Lap avg power"), never a home label with a tag
    const heroLabel = document.createTextNode(t(spec.label));
    el.append(h('div', { class: 'hero__top' },
      h('span', { class: 'hero__label' }, dom.icon(spec.icon, 'ic--sm'), heroLabel, est && estTag()), z && pill));
    if (avg) el.dataset.avg = '1';
    const num = h('span', { class: 'hero__num' });
    const unit = h('span', { class: 'hero__unit' });
    el.append(h('div', { class: 'hero__value', 'aria-hidden': 'true' }, num, unit));
    let segs = [];
    let zbar = null;
    if (z) {
      const prefix = spec.zoneKind === 'hr' ? 'h' : 'p';
      segs = z.map((zone) => h('i', { class: 'zbar__seg', dataset: { zone: `${prefix}${zone.zone}` } }));
      zbar = h('div', { class: 'zbar', 'aria-hidden': 'true' }, segs, h('b', { class: 'zbar__marker' }));
    } else if (spec.neutral) {
      zbar = h('div', { class: 'zbar zbar--neutral', 'aria-hidden': 'true' }, h('b', { class: 'zbar__marker' }));
    }
    if (zbar) el.append(zbar);
    const desc = h('span', { class: 'hero__desc' });
    const otIcon = dom.icon('check', 'ic--sm');
    const otText = h('span');
    const onTarget = h('span', { class: 'on-target on-target--in', hidden: true }, otIcon, otText);
    let ctxKey = 'hero.ctxOther';
    let names = ['avg'];
    if (kind === 'power' && z) { ctxKey = 'hero.ctxPower'; names = ['avg', 'pct']; }
    else if (kind === 'power') ctxKey = 'hero.ctxPowerNoFtp';
    else if (kind === 'heartRate' && z) { ctxKey = 'hero.ctxHr'; names = ['avg', 'pct']; }
    const ctxTpl = spec.bare ? { nodes: [], set() {} }
      : liveTemplate(ctxKey, names, { wrapBefore: names.includes('pct') ? 'pct' : null });
    el.append(h('div', { class: 'hero__foot' }, desc, onTarget, h('span', { class: 'hero__ctx' }, ctxTpl.nodes)));
    let pillPaused = null;

    const value = (st, u) => heroValue(kind, avg ? avg.stats(st) : st, u);

    function update(st, e) {
      const v = value(st, e.units);
      if (setText(num, v.num)) fit(num);
      setText(unit, v.unit);
      avg?.show(el);
      const labelNow = avg ? avg.label(t(spec.label)) : t(spec.label);
      if (heroLabel.data !== labelNow) heroLabel.data = labelNow;
      el.classList.toggle('is-stale', e.stale && avg?.isNow() !== false && (kind === 'power' || kind === 'cadence' || kind === 'speed'));
      // a short hero keeps its foot while it explains a missing heart rate (UX §3.14)
      el.classList.toggle('is-missing', kind === 'heartRate' && avg?.isNow() !== false && !isNum(st.heartRate));
      const zone = Number.isInteger(v.zone) ? v.zone : null;
      const prefix = spec.zoneKind === 'hr' ? 'h' : 'p';
      setData(el, 'zone', z && !e.paused && zone !== null ? `${prefix}${zone}` : 'none');
      if (z) {
        show(pill, e.paused || zone !== null);
        if (e.paused) {
          if (pillPaused !== true) {
            pillN.remove();
            pill.dataset.zone = 'none';
            setText(pillName, t('hero.paused'));
            pillPaused = true;
          }
        } else {
          if (pillPaused !== false) {
            pill.prepend(pillN);
            delete pill.dataset.zone;
            pillPaused = false;
          }
          if (zone !== null) {
            setText(pillN, zoneShort(zone, spec.zoneKind).split(' ')[0]);
            const name = zoneName(zone, spec.zoneKind);
            setText(pillName, name);
            setAria(pill, t('sr.zonePill', { n: zone, name, descriptor: zoneDescriptor(zone, spec.zoneKind, { sentence: false }) }));
          }
        }
        // 2.11.0: a heart-rate zone ride marks its zone on the heart-rate hero
        const targetZone = e.target && (e.target.by === 'hr' ? kind === 'heartRate' : kind === 'power')
          ? e.target.zone : null;
        segs.forEach((seg, i) => {
          seg.classList.toggle('is-on', !e.paused && zone === i + 1);
          seg.classList.toggle('is-target', targetZone === i + 1);
        });
        const cap = spec.zoneKind === 'hr' ? st.profileMaxHr : isNum(st.ftp) ? 2 * st.ftp : null;
        setVar(zbar, '--pos', (e.paused ? 0 : zoneBarPos(v.raw, z, cap)).toFixed(3));
      } else if (spec.neutral && zbar) {
        setVar(zbar, '--pos', neutralPos(v.raw).toFixed(3));
      }
      // foot left: on-target chip (zone rides, power hero), else the zone descriptor (or why HR is missing)
      // 2.11.0: a heart-rate zone ride's chip goes under the heart-rate or the power hero (the one shown)
      const chipHere = e.target && (e.target.by === 'hr' ? kind === 'heartRate' || kind === 'power' : kind === 'power');
      const chip = chipHere ? onTargetChip(st.targetState, { onTargetSec: st.onTargetSec, power: st.power3s,
        target: e.target, hr: st.heartRate }) : null;
      show(onTarget, !!chip);
      show(desc, !chip);
      if (chip) {
        onTarget.classList.toggle('on-target--in', chip.kind === 'in');
        onTarget.classList.toggle('on-target--above', chip.kind === 'above');
        onTarget.classList.toggle('on-target--below', chip.kind === 'below');
        setIcon(otIcon, chip.icon);
        setText(otText, chip.text);
      } else if (kind === 'heartRate' && !isNum(st.heartRate)) {
        setText(desc, t(e.hrMissing));
      } else {
        setText(desc, zone !== null && spec.zoneKind ? zoneDescriptor(zone, spec.zoneKind) : '');
      }
      // foot right
      if (kind === 'power') {
        ctxTpl.set('avg', fmtInt(st.avgPower));
        ctxTpl.set('pct', fmtInt(st.pctFtp));
      } else if (kind === 'heartRate') {
        ctxTpl.set('avg', fmtInt(st.avgHr));
        ctxTpl.set('pct', fmtInt(st.hrPctMax));
      } else if (kind === 'cadence') {
        ctxTpl.set('avg', fmtInt(st.avgCadence));
      } else {
        ctxTpl.set('avg', fmtSpeed(st.avgSpeed, e.units).value);
      }
    }

    function aria(st, e) {
      const v = value(st, e.units);
      const zone = Number.isInteger(v.zone) && spec.zoneKind ? v.zone : null;
      const reason = kind === 'heartRate' && !isNum(st.heartRate) ? t(e.hrMissing) : null;
      setAria(el, t('sr.tile', { label: avg ? avg.label(t(spec.sr ?? spec.label)) : t(spec.sr ?? spec.label), value: v.num, unit: v.unit, est,
        n: zone, zoneName: zone !== null ? zoneName(zone, spec.zoneKind) : null, reason }));
    }

    return { el, update, aria, kind, cycle: () => avg?.cycle() ?? false, modeName: () => avg?.name() ?? '' };
  }

  // =========================================================================================================
  // Tiles
  // =========================================================================================================

  /** A Main-page tile (UX §4.6): big (b1, b2) or small (s1–s3); the level tile has its own markup. */
  function createTile(slot, metric, gone = false) {
    const big = slot === 'b1' || slot === 'b2';
    if (metric === 'level') return createLevelTile(slot);
    // no metric: an empty tile, in its place; 3.15 (D58) one the rider hid takes no place
    if (!metric) {
      return { el: h('div', { class: ['tile', big ? 'tile--big' : 'tile--sm'], dataset: { slot }, hidden: gone || null }),
        update() {}, aria() {} };
    }
    const SPECS = {
      cadence: { icon: 'cadence', label: () => t('tile.cadence'), live: true },
      speed: { icon: 'speed', label: () => t('tile.speed'), live: true },
      avgSpeed: { icon: 'speed', label: () => t('tile.avgSpeed') },
      avgPower: { icon: 'power', label: () => t('tile.avgPower') },
      heartRate: { icon: 'heart', label: () => t('tile.bpm') },
      avgHeartRate: { icon: 'heart', label: () => t('tile.avgBpm') },
      distance: { icon: 'route', label: (e) => t(e.units === 'imperial' ? 'tile.mi' : 'tile.km') },
      time: { icon: 'clock', label: () => t('tile.time') },
      kcal: { icon: 'flame', label: () => t('tile.kcal') },
      power: { icon: 'power', label: () => t('hero.power'), live: true },
    };
    const key = statKey(metric);   // data-metric, explanation and All-numbers key ('movingTime', 'avgHr')
    const avg = modeSlot(metric, slot);   // 2.14.0 averages on tap (null: nothing to average)
    const spec = SPECS[metric] ?? { icon: 'info', label: () => t(`label.${key}`) };
    // Heart-rate calories turn "est." once a second without heart rate falls back to estimated power (stats-3).
    const estLive = metric === 'kcal' && kcalMayBeEstimated(sources);
    let est = isEstimated(metric, sources);
    const estEl = est || estLive ? estTag() : null;
    if (estEl && !est) estEl.setAttribute('hidden', '');
    const labelText = document.createTextNode('');
    const ztag = metric === 'heartRate' ? h('span', { class: 'ztag', hidden: true }) : null;
    const label = h('span', { class: 'tile__label' }, dom.icon(spec.icon), labelText, estEl, ztag);
    const chipIcon = dom.icon('check');
    const chipText = document.createTextNode('');
    const chip = metric === 'cadence' ? h('span', { class: 'tgt-chip', hidden: true }, chipIcon, chipText) : null;
    const num = h('span', { class: 'tile__num' });
    const unit = h('span', { class: 'tile__unit' });
    const auxTpl = big && (metric === 'cadence' || metric === 'speed') ? liveTemplate('tile.avg', ['n']) : null;
    const aux = auxTpl ? h('span', { class: 'tile__aux' }, auxTpl.nodes) : null;
    const foot = h('div', { class: 'tile__foot' });
    const el = h('div', { class: ['tile', big ? 'tile--big' : 'tile--sm'], dataset: { metric: key, slot }, role: 'group',
      tabindex: '0' }, h('div', { class: 'tile__top' }, label, chip),
      h('div', { class: 'tile__val', 'aria-hidden': 'true' }, num, unit, aux), foot);
    if (avg) el.dataset.avg = '1';
    let chipState = null;
    // 4.16.1: only the unit stands beside the number. The average wraps to its own line and took the number's room
    // all the same (French at 320 px: a 9 px cadence beside a 16 px "tr/min").
    const fitOpts = { unitWidth: () => (unit.offsetParent ? unit.getBoundingClientRect().width + 4 : 0) };

    const value = (st, e) => tileValue(metric, avg ? avg.stats(st) : st, { units: e.units, levels: e.levels, big });

    function update(st, e) {
      const labelNow = avg ? avg.label(spec.label(e)) : spec.label(e);   // 3.14: "Avg speed 30 s", not "Avg speed (Now)"
      if (labelText.data !== labelNow) labelText.data = labelNow;
      if (estLive) {
        est = isEstimated(metric, sources, st.hrCoverage);
        show(estEl, est);
      }
      const v = value(st, e);
      setText(unit, v.unit);   // before the fit, which measures it
      show(unit, !!v.unit);
      if (setText(num, v.num)) fit(num, fitOpts);
      avg?.show(el);
      const missing = metric === 'heartRate' && avg?.isNow() !== false && !isNum(st.heartRate);
      el.classList.toggle('is-missing', missing);
      el.classList.toggle('is-stale', !!spec.live && e.stale && avg?.isNow() !== false);
      if (auxTpl) auxTpl.set('n', metric === 'speed' ? fmtSpeed(st.avgSpeed, e.units).value : fmtInt(st.avgCadence));
      // foot: why heart rate is missing; landscape "78% max" / "239 kJ"
      if (metric === 'heartRate') {
        setText(foot, missing ? t(e.hrMissing) : isNum(st.hrPctMax) ? t('tile.hrMax', { n: fmtInt(st.hrPctMax) }) : '');
        const zone = !missing && Number.isInteger(st.hrZone) && zones.hr ? st.hrZone : null;
        show(ztag, zone !== null);
        if (zone !== null) {
          setData(ztag, 'zone', `h${zone}`);
          setText(ztag, zoneShort(zone, 'hr').split(' ')[0]);
        }
      } else if (metric === 'kcal') {
        setText(foot, isNum(st.kj) ? t('tile.kj', { n: fmtInt(st.kj) }) : '');
      } else {
        setText(foot, '');
      }
      show(foot, foot.textContent !== '');
      if (chip) {
        const c = e.target ? cadenceChip(e.target.recipe?.current ?? null, st.cadence) : null;
        show(chip, !!c);
        chipState = c;
        if (c) {
          chip.classList.toggle('tgt-chip--met', c.state === 'met');
          setIcon(chipIcon, c.state === 'met' ? 'check' : c.state === 'below' ? 'arrow-up' : 'arrow-down');
          if (chipText.data !== c.text) chipText.data = c.text;
        }
      }
    }

    function aria(st, e) {
      const zone = metric === 'heartRate' && Number.isInteger(st.hrZone) && zones.hr ? st.hrZone : null;
      const d = metricDisplay(key, st, e);
      const reason = metric === 'heartRate' && !isNum(st.heartRate) ? t(e.hrMissing) : null;   // "Hold the grips"
      setAria(el, t('sr.tile', { label: avg ? avg.label(t(`label.${key}`)) : t(`label.${key}`), value: value(st, e).num, unit: d.unit, est,
        n: zone, zoneName: zone !== null ? zoneName(zone, 'hr') : null, low: chipState?.low ?? null, high: chipState?.high ?? null,
        reason }));
    }

    return { el, update, aria, cycle: () => avg?.cycle() ?? false, modeName: () => avg?.name() ?? '' };
  }

  /**
   * 2.14.0 averages on tap: the mode of a tile (or the hero) that averages — what it shows now (TILE_MODES), the stats
   * it formats, the next mode on a tap (kept in momentum.ui per slot and metric) — or null. 3.14: its name reads right
   * on its own (tile-modes.modeNameKey) and is the label itself — the home label in the home mode.
   */
  function modeSlot(metric, slot) {
    if (!tileFamily(metric)) return null;
    const key = `${slot}:${metric}`;
    // 3.15 (D58): a ride starts each tile on the mode Settings chose; a tap lasts for this ride (momentum.ui keeps the
    // taps with the ride's start, so a remount or a reload keeps them, and the next ride starts afresh)
    const rideModes = () => {
      const kept = readUi().tileModes;
      return kept && kept.at === startedAt && kept.modes && typeof kept.modes === 'object' ? kept.modes : {};
    };
    let mode = cleanMode(metric, rideModes()[key] ?? startModeOf(ctx.settings, metric));
    const home = homeMode(metric);
    const name = () => t(modeNameKey(metric, mode));
    return {
      isNow: () => mode === 'now',
      name,
      stats: (st) => modeStats(metric, mode, st, rec.streams),
      label: (text) => (mode === home ? text : name()),
      show(el) {
        el.classList.toggle('has-mode', mode !== home);
      },
      cycle() {
        mode = nextMode(mode);
        writeUi({ tileModes: { at: startedAt, modes: { ...rideModes(), [key]: mode } } });
        return true;
      },
    };
  }

  /** Level tile (UX §4.6): level number (knob picker) · target chip · vertical − / + stepper; in a small slot (D14)
   *  label and number share a row and − / + sit side by side below (CSS, `.tile--sm.tile--level`). */
  function createLevelTile(slot) {
    const big = slot === 'b1' || slot === 'b2';
    const control = sources.level === 'control';
    const num = h('span', { class: 'tile__num' });
    const unit = h('span', { class: 'tile__unit' });
    const levelBtn = h('button', { class: 'level-num', type: 'button', 'aria-haspopup': 'dialog' }, num, unit);
    const chipIcon = dom.icon('arrow-up');
    const chipWord = h('span', { class: 'tgt-chip__word' });
    const chipN = document.createTextNode('');
    const chip = h('span', { class: 'tgt-chip', hidden: true }, chipIcon, chipWord, chipN);
    const up = h('button', { class: 'stepper__btn', type: 'button', 'aria-label': t('sr.levelUp') }, dom.icon('plus'));
    const down = h('button', { class: 'stepper__btn', type: 'button', 'aria-label': t('sr.levelDown') }, dom.icon('minus'));
    const el = h('div', { class: ['tile', big ? 'tile--big' : 'tile--sm', 'tile--level'], dataset: { metric: 'level', slot },
      role: 'group' },
      h('div', { class: 'tile__main' }, h('span', { class: 'tile__label' }, dom.icon('level'), t(control ? 'tile.resistance' : 'tile.level')),
        levelBtn, chip),
      h('div', { class: 'stepper' }, up, down));
    levelBtn.addEventListener('click', () => openPicker());
    offs.push(bindStepper(up, () => stepLevel(+1)), bindStepper(down, () => stepLevel(-1)));
    const fitOpts = { available: (n) => n.closest('.tile__main')?.clientWidth ?? NaN,
      unitWidth: () => (unit.offsetParent ? unit.getBoundingClientRect().width + 2 : 0) };

    function update(st, env) {
      const levels = isNum(st.levels) ? st.levels : frozen.levels;
      if (setText(num, fmtInt(st.level))) fit(num, fitOpts);
      setText(unit, `/${fmtInt(levels)}`);
      const atTop = !(st.level < levels);
      const atBottom = !(st.level > 1);
      if (up.disabled !== atTop) up.disabled = atTop;
      if (down.disabled !== atBottom) down.disabled = atBottom;
      const c = env.target ? levelChip(env.target.recipe, st.level) : null;
      show(chip, !!c);
      if (c) {
        chip.classList.toggle('tgt-chip--met', c.met);
        setIcon(chipIcon, c.met ? 'check' : c.dir === 'up' ? 'arrow-up' : 'arrow-down');
        const parts = tParts(c.key, { n: c.n });
        const word = parts.filter((p) => p.param !== 'n').map((p) => p.text).join('');
        setText(chipWord, word);
        if (chipN.data !== String(c.n)) chipN.data = String(c.n);
      }
    }

    function aria(st) {
      const levels = isNum(st.levels) ? st.levels : frozen.levels;
      const text = t('sr.tile', { label: t(control ? 'label.levelControl' : 'label.level'), value: fmtInt(st.level), unit: `/${fmtInt(levels)}` });
      setAria(el, text);
      setAria(levelBtn, text);
    }

    return { el, update, aria };
  }

  // =========================================================================================================
  // Page 2 — All numbers
  // =========================================================================================================

  function createNumbers() {
    const items = new Map();
    const nstat = (metric, { wide = false } = {}) => {
      const labelKey = metric === 'level' && sources.level === 'control' ? 'label.levelControl'
        : metric === 'powerZone' ? 'nums.zonePower' : metric === 'hrZone' ? 'nums.zoneHr' : `label.${metric}`;
      const estLive = metric === 'kcal' && kcalMayBeEstimated(sources);   // follows heart-rate coverage (stats-3)
      const est = (isEstimated(metric, sources) || estLive) && !wide ? estTag() : null;
      if (est && !isEstimated(metric, sources)) est.setAttribute('hidden', '');
      const val = h('span', { class: 'nstat__val' });
      const unit = h('span', { class: 'nstat__unit' });
      const foot = h('div', { class: 'nstat__foot', hidden: true });
      // label · body (value, unit, foot): two rows of the grid, so a wrapped label never lowers its value (CSS subgrid)
      const el = h('div', { class: ['nstat', wide && 'nstat--wide'], dataset: { metric }, tabindex: '0' },
        h('div', { class: 'nstat__label' }, t(labelKey), est), h('div', { class: 'nstat__body' }, val, unit, foot));
      items.set(metric, { el, val, unit, foot, est: estLive ? est : null });
      return el;
    };
    const head = (titleKey) => {
      const meta = h('span', { class: 'nums__meta' });
      return { meta, el: h('header', { class: 'nums__head' }, h('h2', { class: 'nums__title' }, t(titleKey)), meta) };
    };
    // 3.15 (D58): the numbers the rider shows, in their order (Settings › Bike rides › Ride screen › All numbers)
    const nowList = pageCfg.now ?? NUMBERS_NOW;
    const rideList = pageCfg.ride ?? NUMBERS_RIDE;
    const nowHead = head('nums.now');
    const now = h('section', { class: 'nums__group card', hidden: !nowList.length }, nowHead.el, h('div', { class: 'nums__grid' },
      nowList.map((m) => nstat(m, { wide: m === 'powerZone' || m === 'hrZone' }))));
    // time in zones (compact bars) inside "This ride"
    const zoneBlock = (kind) => {
      const rows = (kind === 'hr' ? zones.hr : zones.power)?.map((z) => {
        const fill = h('i', { class: 'zone-bar__fill', dataset: { zone: `${kind === 'hr' ? 'h' : 'p'}${z.zone}` } });
        const time = h('span', { class: 'zone-bar__time' });
        const pct = h('span', { class: 'zone-bar__pct' });
        const el = h('div', { class: 'zone-bar' }, h('i', { class: 'zone-bar__sw', dataset: { zone: `${kind === 'hr' ? 'h' : 'p'}${z.zone}` } }),
          h('span', { class: 'zone-bar__name' }, zoneShort(z.zone, kind)), h('span', { class: 'zone-bar__track' }, fill), time, pct);
        return { el, fill, time, pct };
      }) ?? [];
      const bars = h('div', { class: 'zone-bars zone-bars--compact' }, rows.map((r) => r.el));
      const wrap = h('div', { hidden: true }, h('p', { class: 'overline' }, t(kind === 'hr' ? 'graph.zonesHr' : 'graph.zonesPower')), bars);
      return { wrap, rows };
    };
    const zp = zoneBlock('power');
    const zh = zoneBlock('hr');
    const zonesEl = h('div', { class: 'nstat nstat--wide', dataset: { metric: 'timeInZones' }, tabindex: '0', hidden: true },
      h('div', { class: 'nstat__label' }, t('label.timeInZones'), isEstimated('timeInZones', sources) && estTag()),
      h('div', { class: 'stack' }, zp.wrap, zh.wrap));
    const rideHead = head('nums.ride');
    const ride = h('section', { class: 'nums__group card', hidden: !rideList.length }, rideHead.el, h('div', { class: 'nums__grid' },
      rideList.map((m) => (m === 'timeInZones' ? zonesEl : nstat(m)))));
    // laps mini table
    const lapsHead = head('nums.laps');
    const cols = tList('laps.col', { units: units() });
    const colEls = cols.map((c, i) => h('th', null, i === 0 ? '' : c));
    const miniRow = (labelKey) => {
      const cells = Array.from({ length: 5 }, () => h('td'));
      return { el: h('tr', null, h('td', null, t(labelKey)), cells), cells };
    };
    const thisLap = miniRow('nums.thisLap');
    const lastLap = miniRow('nums.lastLap');
    const mini = h('table', { class: 'laps-mini' }, h('thead', null, h('tr', null, colEls)), h('tbody', null, thisLap.el, lastLap.el));
    const lapsCard = h('section', { class: 'nums__group card', hidden: !pageCfg.lapsMini }, lapsHead.el, mini);
    const el = h('div', { class: 'ride__page', dataset: { page: 'numbers' } }, h('div', { class: 'nums' }, now, ride, lapsCard));

    function fillZones(block, secs, kind) {
      const rows = zoneRows(secs, kind);
      show(block.wrap, !!rows);
      if (!rows) return false;
      rows.forEach((r, i) => {
        const row = block.rows[i];
        if (!row) return;
        setVar(row.fill, '--p', r.p.toFixed(3));
        setText(row.time, r.time);
        setText(row.pct, `${r.pct} %`);
        row.el.classList.toggle('is-empty', r.empty);
      });
      return true;
    }

    function lapCells(row, lap, u) {
      const v = lap ? [fmtDuration(lap.movingSec), fmtDistance(lap.distanceM, u).value, fmtInt(lap.avgPower),
        fmtInt(lap.avgCadence), fmtInt(lap.avgHr)] : [];
      row.cells.forEach((c, i) => setText(c, v[i] ?? DASH));
    }

    function update(st, e) {
      setText(nowHead.meta, t('nums.nowMeta', { time: fmtDuration(st.movingSec), n: st.lapCount || 1 }));
      setText(rideHead.meta, t('nums.rideMeta', { time: fmtDuration(st.elapsedSec) }));
      for (const [metric, it] of items) {
        if (metric === 'powerZone' || metric === 'hrZone') {
          const kind = metric === 'hrZone' ? 'hr' : 'power';
          const z = kind === 'hr' ? st.hrZone : st.powerZone;
          show(it.el, kind === 'hr' ? caps.maxHr : caps.ftp);
          setText(it.val, Number.isInteger(z) ? zoneFull(z, kind) : DASH);
          continue;
        }
        const d = metricDisplay(metric, st, e);
        setText(it.val, d.value);
        setText(it.unit, d.unit);
        if (it.est) show(it.est, isEstimated(metric, sources, st.hrCoverage));
        if (metric === 'pctFtp') show(it.el, caps.ftp);
        if (metric === 'hrPctMax') show(it.el, caps.maxHr);
        if (metric === 'onTarget') show(it.el, e.goal?.type === 'zone');
        let foot = '';
        if (BEST_WINDOWS[metric] && d.value === DASH && !(st.movingSec >= BEST_WINDOWS[metric])) {
          foot = t('nums.after', { time: fmtDuration(BEST_WINDOWS[metric]) });
        } else if (metric === 'kcal' && sources.kcal) {
          foot = t(`nums.kcalFrom.${sources.kcal}`);
        }
        setText(it.foot, foot);
        show(it.foot, foot !== '');
      }
      const a = fillZones(zp, caps.ftp ? st.powerZoneSecs : null, 'power');
      const b = fillZones(zh, caps.maxHr ? st.hrZoneSecs : null, 'hr');
      show(zonesEl, (a || b) && rideList.includes('timeInZones'));
      const every = autoLapEvery(lapCfg(), e.units);   // 2.14.1: as changed during the ride
      // 1.3 guided workouts: a workout's steps start laps (2.13.6: and the auto lap still runs)
      setText(lapsHead.meta, st.workout ? (every ? t('wo.lapsAuto', { every }) : t('wo.laps'))
        : every ? t('nums.lapsAuto', { every }) : t('nums.lapsManual'));
      const heads = tList('laps.col', { units: e.units });
      colEls.forEach((th, i) => setText(th, i === 0 ? '' : heads[i]));
      lapCells(thisLap, st.lap, e.units);
      show(lastLap.el, !!st.prevLap);
      if (st.prevLap) lapCells(lastLap, st.prevLap, e.units);
    }

    return { el, update };
  }

  // =========================================================================================================
  // Page 3 — Graph
  // =========================================================================================================

  function createGraph() {
    // 3.15 (D58): the window, the lines and the zones the rider starts with (Settings › Ride screen › Graph)
    const lanes = pageCfg.graphLanes;
    const zonesPick = pageCfg.graphZones;
    const state = { window: pageCfg.graphWindow === 'last10' ? 'last10' : 'whole',
      show: { hr: caps.hr && lanes.includes('hr'), cadence: lanes.includes('cadence'), level: lanes.includes('level') },
      zoneKind: zonesPick === 'hr' ? (caps.maxHr ? 'hr' : 'power') : zonesPick === 'power' ? (caps.ftp ? 'power' : 'hr')
        : caps.ftp ? 'power' : 'hr' };
    const segBtn = (key, labelKey) => h('button', { class: 'seg__btn', type: 'button', 'aria-pressed': String(state.window === key),
      dataset: { window: key } }, t(labelKey));
    const winSeg = h('div', { class: 'seg', role: 'group' }, segBtn('whole', 'graph.whole'), segBtn('last10', 'graph.last10'));
    const chip = (key, labelKey) => h('button', { class: 'chip', type: 'button', 'aria-pressed': String(state.show[key]),
      dataset: { lane: key } }, t(labelKey));
    const laneChips = [caps.hr && chip('hr', 'graph.lane.hr'), caps.power && caps.cadence && chip('cadence', 'graph.lane.cadence'),
      chip('level', 'graph.lane.level')].filter(Boolean);
    const chipsEl = h('div', { class: 'chips', role: 'group' }, laneChips);
    const canvas = h('canvas', { class: 'chart__canvas' });
    const figure = h('figure', { class: 'chart', dataset: { chart: 'lanes' } }, canvas);
    const zoneSegBtn = (kind, labelKey) => h('button', { class: 'seg__btn', type: 'button', 'aria-pressed': String(state.zoneKind === kind),
      dataset: { kind } }, t(labelKey));
    const zoneSeg = caps.ftp && caps.maxHr
      ? h('div', { class: 'seg', role: 'group' }, zoneSegBtn('power', 'graph.zonesPower'), zoneSegBtn('hr', 'graph.zonesHr')) : null;
    const zoneTitleEst = estTag();
    const zoneBars = h('div', { class: 'zone-bars' });
    let zoneRowsEls = [];
    let zoneRowsKind = null;
    const card = h('section', { class: 'card', hidden: !(caps.ftp || caps.maxHr) || zonesPick === 'off' },
      h('header', { class: 'card__head' }, h('h2', { class: 'card__title' }, t('graph.zones'), zoneTitleEst)),
      h('div', { class: 'stack' }, zoneSeg, zoneBars));
    const el = h('div', { class: 'ride__page', dataset: { page: 'graph' } }, h('div', { class: 'graph' },
      h('div', { class: 'graph__bar' }, winSeg, laneChips.length ? chipsEl : null), figure, card));
    let chart = null;

    winSeg.addEventListener('click', (ev) => {
      const btn = ev.target?.closest?.('.seg__btn');
      if (!btn) return;
      state.window = btn.dataset.window === 'last10' ? 'last10' : 'whole';
      for (const b of winSeg.children) b.setAttribute('aria-pressed', String(b === btn));
      chart?.update({ window: state.window });
    });
    chipsEl.addEventListener('click', (ev) => {
      const btn = ev.target?.closest?.('.chip');
      if (!btn) return;
      const key = btn.dataset.lane;
      state.show[key] = !state.show[key];
      btn.setAttribute('aria-pressed', String(state.show[key]));
      chart?.update({ show: { [key]: state.show[key] } });
    });
    zoneSeg?.addEventListener('click', (ev) => {
      const btn = ev.target?.closest?.('.seg__btn');
      if (!btn) return;
      state.zoneKind = btn.dataset.kind === 'hr' ? 'hr' : 'power';
      for (const b of zoneSeg.children) b.setAttribute('aria-pressed', String(b === btn));
      renderZones(rec.stats());
    });

    function buildZoneRows(kind) {
      const list = (kind === 'hr' ? zones.hr : zones.power) ?? [];
      const prefix = kind === 'hr' ? 'h' : 'p';
      zoneRowsEls = list.map((z) => {
        const fill = h('i', { class: 'zone-bar__fill', dataset: { zone: `${prefix}${z.zone}` } });
        const time = h('span', { class: 'zone-bar__time' });
        const pct = h('span', { class: 'zone-bar__pct' });
        const row = h('div', { class: 'zone-bar' }, h('i', { class: 'zone-bar__sw', dataset: { zone: `${prefix}${z.zone}` } }),
          h('span', { class: 'zone-bar__name' }, zoneShort(z.zone, kind), h('small', null, zoneDescriptor(z.zone, kind, { sentence: false }))),
          h('span', { class: 'zone-bar__track' }, fill), time, pct);
        return { row, fill, time, pct };
      });
      zoneBars.replaceChildren(...zoneRowsEls.map((r) => r.row));
      zoneRowsKind = kind;
    }

    function renderZones(st) {
      const kind = state.zoneKind;
      if (zoneRowsKind !== kind) buildZoneRows(kind);
      show(zoneTitleEst, kind === 'power' && isEstimated('timeInZones', sources));
      const rows = zoneRows(kind === 'hr' ? st.hrZoneSecs : st.powerZoneSecs, kind);
      zoneRowsEls.forEach((r, i) => {
        const z = rows?.[i];
        setVar(r.fill, '--p', (z?.p ?? 0).toFixed(3));
        setText(r.time, z?.time ?? fmtDuration(0));
        setText(r.pct, `${z?.pct ?? 0} %`);
        r.row.classList.toggle('is-empty', !z || z.empty);
      });
    }

    function start() {
      chart = charts.lanes(canvas, { streams: rec.streams, laps: rec.laps, window: state.window, show: { ...state.show },
        target: first.target }, { zones: zones.power, ftp: first.ftp, levels: frozen.levels, power: caps.power, target: first.target });
      offs.push(() => chart?.destroy());
    }

    function update(st, env, { chartsDue }) {
      if (chartsDue) chart?.update({ streams: rec.streams, laps: rec.laps, target: env.chartTarget });
      if (zonesPick !== 'off' && (chartsDue || zoneRowsKind === null)) renderZones(st);
    }

    return { el, start, update };
  }

  // =========================================================================================================
  // Page 4 — Laps
  // =========================================================================================================

  function createLaps() {
    const lapTitle = h('span');
    const lapStarted = h('span');
    const lapTime = h('div', { class: 'lapcard__time' });
    const stat = (metric, labelKey) => {
      const val = h('span');
      const unit = h('span', { class: 'stat__unit' });
      const dIcon = dom.icon('arrow-up');
      const dText = h('span');
      const delta = h('div', { class: 'delta', hidden: true }, dIcon, dText);
      const el = h('div', { class: 'stat', dataset: { metric }, tabindex: '0' }, h('div', { class: 'stat__val' }, val, unit),
        h('div', { class: 'stat__label' }, t(labelKey), isEstimated(metric, sources) && ' ', isEstimated(metric, sources) && estTag()), delta);
      return { el, val, unit, delta, dIcon, dText };
    };
    const sPower = stat('avgPower', 'label.avgPower');
    const sCad = stat('avgCadence', 'label.avgCadence');
    const sHr = stat('avgHr', 'label.avgHr');
    const sDist = stat('distance', 'label.distance');
    // 3.15 (D58): the lap card's numbers the rider shows, in their order; the lap table only when wanted
    const lapStatEls = { avgPower: sPower.el, avgCadence: sCad.el, avgHr: sHr.el, distance: sDist.el };
    const lapShown = (pageCfg.lapStats ?? LAP_STATS).map((k) => lapStatEls[k]).filter(Boolean);
    // 2.10.0 race a lap: what this lap races (a tap picks Off / the last lap / the fastest lap) and how it stands
    const raceText = h('span');
    const racePick = h('button', { class: 'chip lapcard__pick', type: 'button', dataset: { fk: 'lap-race' } },
      dom.icon('flag'), raceText);
    const raceLine = h('p', { class: 'lapcard__race', hidden: true });
    // 2.15.0 the race as a picture: the lap race in the lap card, a ride race in a card of its own; a tap shows the next
    // picture (settings.ride.raceView, also in the Race each lap sheet)
    const nextView = () => Promise.resolve(act(ctx, 'saveSettings',
      { ride: { raceView: nextRaceView(ctx.settings?.ride?.raceView) } })).then(() => render(true));
    const lapFig = createRaceFigure({ onTap: nextView });
    const rideFig = createRaceFigure({ onTap: nextView });
    const rideRace = h('section', { class: 'card racecard', hidden: true },
      h('h3', { class: 'overline' }, t('raceFig.rideTitle')), rideFig.el);
    racePick.addEventListener('click', () => {
      track('lapRace', openLapRaceSheet(ctx));
    });
    const card = h('section', { class: 'lapcard card' }, h('header', { class: 'lapcard__head' }, lapTitle, lapStarted), lapTime,
      h('div', { class: 'lapcard__stats', dataset: { n: String(lapShown.length) }, hidden: !lapShown.length }, lapShown),
      h('div', { class: 'lapcard__racing' }, racePick, raceLine, lapFig.el));
    const headCells = tList('laps.col', { units: units() }).map((c) => h('th', null, c));
    const tbody = h('tbody');
    const table = h('table', { class: 'table table--laps', hidden: true }, h('thead', null, h('tr', null, headCells)), tbody);
    const note = h('p', { class: 'laps__note' });
    // 2.14.0 the lap page: every lap, delete one, change what started it (also a long press on the Lap button)
    const allBtn = h('button', { class: 'btn btn--ghost lapcard__all', type: 'button', onClick: () => openLaps() },
      t('lapPage.all'), dom.icon('chevron-right'));
    const el = h('div', { class: 'ride__page', dataset: { page: 'laps' } }, h('div', { class: 'laps' }, rideRace, card, allBtn, table, note));
    let rowsSig = '';
    let currentCells = [];

    const putDelta = (s, d) => {
      show(s.delta, !!d);
      if (!d) return;
      s.delta.classList.toggle('delta--up', d.dir === 'up');
      s.delta.classList.toggle('delta--down', d.dir === 'down');
      setIcon(s.dIcon, d.dir === 'up' ? 'arrow-up' : 'arrow-down');
      setText(s.dText, d.text);
    };

    function update(st, e) {
      const list = rec.lapStats?.() ?? [];
      const cur = list[list.length - 1] ?? st.lap ?? null;
      const prev = list.length > 1 ? list[list.length - 2] : null;
      const starts = lapStarts(list);
      setText(lapTitle, t('laps.card', { n: cur?.index ?? 1 }));
      setText(lapStarted, t('laps.started', { time: fmtDuration(starts[starts.length - 1] ?? 0) }));
      setText(lapTime, fmtDuration(cur?.movingSec ?? st.movingSec));
      const put = (s, metric) => {
        const d = metricDisplay(metric, cur ?? {}, e);
        setText(s.val, d.value);
        setText(s.unit, d.unit);
      };
      put(sPower, 'avgPower');
      put(sCad, 'avgCadence');
      put(sHr, 'avgHr');
      put(sDist, 'distance');
      const deltas = lapDeltas(cur, prev, e.units);
      putDelta(sPower, deltas.power);
      putDelta(sCad, deltas.cadence);
      putDelta(sHr, deltas.hr);
      putDelta(sDist, deltas.distance);
      const heads = tList('laps.col', { units: e.units });
      headCells.forEach((th, i) => setText(th, heads[i]));
      show(table, list.length > 1 && pageCfg.lapTable);
      if (list.length > 1) {
        const rows = lapRows(list, e.units);
        const sig = `${list.length}|${e.units}`;
        if (sig !== rowsSig) {
          rowsSig = sig;
          const trs = rows.map((r) => h('tr', { class: r.current ? 'is-current' : null }, r.cells.map((c) => h('td', null, c))));
          tbody.replaceChildren(...trs);
          currentCells = Array.from(trs[0]?.children ?? []);
        }
        rows[0]?.cells.forEach((c, i) => setText(currentCells[i], c));
      }
      const every = autoLapEvery(lapCfg(), e.units);   // 2.14.1: as changed during the ride
      // 1.3 guided workouts: a workout's steps start laps (2.13.6: and the auto lap still runs)
      setText(note, st.workout ? (every ? t('wo.lapsAuto', { every }) : t('wo.laps'))
        : every ? t('laps.autoNote', { every }) : t('laps.manualNote'));
      // 2.10.0 race a lap (2.13.6: on a workout ride too)
      const mode = ctx.settings?.ride?.lapRace ?? 'off';
      setText(raceText, t(`lapRace.pick.${mode === 'last' || mode === 'fastest' ? mode : 'off'}`));
      racePick.classList.toggle('is-on', mode !== 'off');
      const m = mode === 'off' ? null : lapRaceModel(ctx, e.units);
      show(raceLine, mode !== 'off');
      raceLine.className = ['lapcard__race', m && `lapcard__race--${m.look}`].filter(Boolean).join(' ');
      if (mode !== 'off') {
        const aux = m?.aux ? m.aux.text ?? t(m.aux.key, m.aux.params ?? {}) : '';
        setText(raceLine, m ? [t(m.main.key, m.main.params), aux].filter(Boolean).join(' · ') : t('lapRace.wait'));
      }
      const view = ctx.settings?.ride?.raceView ?? 'track';
      const lr = mode !== 'off' ? liveLapRace(ctx) : null;
      lapFig.update(lr ? raceFigureModel(lr.ghost, lr.mine) : null,
        { view, units: e.units, other: lr ? t('laps.card', { n: lr.lap }) : '' });
      const rt = liveRaceTracks(ctx);
      const rm = rt ? raceFigureModel(rt.ghost, rt.mine, { distanceM: rt.distanceM }) : null;
      show(rideRace, !!rm);
      rideFig.update(rm, { view, units: e.units, other: t('raceFig.past'), whole: 'race' });
    }

    return { el, update };
  }

  // =========================================================================================================
  // Render loop
  // =========================================================================================================

  let rides = [];
  let lastStats = first;
  let lastChartsAt = 0;
  let lastAriaAt = 0;
  let pausedSheet = null;
  let backSheet = null;
  let banner = null;
  let lockShown = null;
  let lockQuietUntil = 0;
  let lastState = rec.state;
  let landscapeShown = null;
  let chartTarget = null;
  let weekMemo = { key: '', value: null };
  const bannerTimer = h('span', { class: 'u-num', 'aria-hidden': 'true' });

  /** The band object handed to the charts changes only when the band does (they redraw on a new object). */
  function stableTarget(tg) {
    if (!tg || !isNum(tg.lowW) || !isNum(tg.highW)) chartTarget = null;
    else if (!chartTarget || chartTarget.lowW !== tg.lowW || chartTarget.highW !== tg.highW) {
      chartTarget = { zone: tg.zone, lowW: tg.lowW, highW: tg.highW, midW: tg.midW };
    }
    return chartTarget;
  }

  function e() {
    const now = Date.now();
    const connected = bike?.state === 'connected';
    const silent = noDataSeconds({ connected, lastDataAt: bike?.lastDataAt, connectedAt: link.connectedAt, now });
    const target = lastStats?.target ?? null;
    return {
      now, units: units(), levels: frozen.levels, paused: rec.state === 'paused', goal: rec.goal,
      target, chartTarget: stableTarget(target), stale: !connected || (isNum(silent) && silent > LIVE_RULES.staleSec),
      silent, connected, hrMissing: hrMissingKey({ hrSource: lastStats?.hrSource ?? null, hrmState: ctx.hrm?.state,
        hrSeen: lastStats?.hrSeenThisRide === true, movingSec: lastStats?.movingSec ?? 0,
        measuring: lastStats?.hrMeasuring === true }),
      landscape: landscape(),
    };
  }

  /** Live week for the free-ride ring (non-demo rides + this ride's moving time unless it is a demo ride). */
  function weekNow(st) {
    const weekly = ctx.settings?.goals?.weeklyMinutes ?? 150;
    const extraSec = isDemo() ? 0 : st.movingSec;
    const key = `${rides.length}|${weekly}|${Math.floor(extraSec / 60)}|${new Date().getDate()}`;
    if (weekMemo.key === key) return weekMemo.value;
    let value = null;
    try { value = weekProgress(rides, weekly, Date.now(), { extraSec }); } catch { value = null; }
    weekMemo = { key, value };
    return value;
  }

  function render(force = false) {
    if (dead) return;
    if (!force && globalThis.document?.visibilityState === 'hidden') return;
    let st;
    try { st = rec.stats(); } catch (err) {
      console.error('[ride-live] stats failed', err);
      return;
    }
    lastStats = st;
    if (!isActive(st.state)) return;   // views/ride.js swaps to home
    const env = e();
    const chartsDue = force || env.now - lastChartsAt >= LIVE_RULES.chartMs;
    if (chartsDue) lastChartsAt = env.now;
    renderHeader(st, env);
    renderPauseState(st, env);
    workout.update(st, env);   // 1.3 guided workouts
    hero.update(st, env);
    raceChip?.update(st, env);   // 1.4 race your past self
    for (const tile of tiles) tile.update(st, env);
    video?.update(st, env);   // 1.5: play / pause, rate and volume of the scenic video
    if (chartsDue) trend.update({ power: rec.streams.power, target: env.chartTarget });
    const page = pageKeys[memory.page];   // 3.15: by key, as hidden pages take no place
    if (has('numbers') && (page === 'numbers' || force)) nums.update(st, env);
    if (has('graph') && (page === 'graph' || force)) graph.update(st, env, { chartsDue: chartsDue || force });
    if (has('laps') && (page === 'laps' || force)) laps.update(st, env);
    renderControls(st);
    syncLock();
    maybeSwipeHint(st);
    if (force || env.now - lastAriaAt >= LIVE_RULES.ariaMs) {
      lastAriaAt = env.now;
      hero.aria(st, env);
      for (const tile of tiles) tile.aria(st, env);
      workout.aria(st, env);   // 1.3 guided workouts
      renderChipAria(env);
    }
  }

  function renderHeader(st, env) {
    if (setText(clock, fmtDuration(st.movingSec))) {
      fit(clock, { available: (el) => el.parentElement?.clientWidth ?? NaN, unitWidth: 0 });
    }
    const progress = st.goal ?? null;
    const week = progress ? null : weekNow(st);
    const r = ringState({ progress, week });
    const p = r.p.toFixed(3);
    if (ringP !== p) {
      ringP = p;
      ring.update(r.p);
    }
    // Landscape keeps the clock in the ring, so no ring--done there: a check badge on the ring's edge (ring--met) and
    // the sub-line "+2:14 · done" say the goal is reached (§5.2.8).
    ringEl.classList.toggle('ring--done', r.done && !env.landscape);
    ringEl.classList.toggle('ring--met', r.done && env.landscape);
    setText(ringPct, r.pct === null ? DASH : `${r.pct}%`);
    setData(ringEl, 'metric', progress ? 'goal' : 'weeklyGoal');
    const subInput = { goal: env.goal, progress, paused: env.paused, units: env.units, week, demo: isDemo() };
    setText(subText, headerSub({ ...subInput, landscape: env.landscape }));
    sub.classList.toggle('is-paused', env.paused);
    if (env.paused) subIcon.removeAttribute('hidden');
    else subIcon.setAttribute('hidden', '');
    if (landscapeShown !== env.landscape) {
      landscapeShown = env.landscape;
      fit(clock, { force: true, available: (el) => el.parentElement?.clientWidth ?? NaN, unitWidth: 0 });
    }
    setAria(ringEl, ringLabel(r.pct, subInput));
    const d = fmtDistance(st.distanceM, env.units);
    setText(distNum, d.value);
    setText(distUnit, d.unit);
    // chips
    const demo = isDemo();
    bikeChipEl.classList.toggle('chip-ic--demo', demo);
    setIcon(bikeIcon, demo ? 'play-circle' : 'bike');
    const bd = `dot dot--${bikeDot({ state: bike?.state ?? 'idle', silentSec: env.silent })}`;
    if (bikeDotEl.className !== bd) bikeDotEl.className = bd;
    const hd = `dot dot--${hrDot({ heartRate: st.heartRate, hrmState: ctx.hrm?.state })}`;
    if (hrDotEl.className !== hd) hrDotEl.className = hd;
  }

  let ringP = '';

  function renderChipAria(env) {
    const bd = bikeDot({ state: bike?.state ?? 'idle', silentSec: env.silent });
    const word = (dot) => t(dot === 'ok' ? 'pill.connected' : dot === 'warn' ? 'pill.reconnecting' : 'pill.notConnected');
    setAria(bikeChipEl, t('chip.bike', { status: bike?.state === 'connected' ? t('pill.connected') : word(bd) }));
    setAria(hrChipEl, t('chip.hr', { status: word(hrDot({ heartRate: lastStats?.heartRate, hrmState: ctx.hrm?.state })) }));
  }

  function showBanner(kind) {
    if (banner?.kind === kind) return;
    banner?.remove();
    const remove = dom.banner(rideEl, {
      kind: 'warn', icon: kind === 'noData' ? 'warning' : 'pause', text: t(kind === 'noData' ? 'banner.noData' : 'banner.short'),
      actions: [bannerTimer], cls: 'ride__banner',
    });
    banner = { kind, remove };
  }

  function hideBanner() {
    banner?.remove();
    banner = null;
  }

  function renderPauseState(st, env) {
    const paused = st.state === 'paused';
    const noData = isNum(env.silent) && env.silent >= LIVE_RULES.noDataSec;
    const short = paused && st.pauseKind === 'short';
    if (short || (st.state === 'riding' && noData)) {
      showBanner(noData ? 'noData' : 'short');
      setText(bannerTimer, paused ? fmtDuration(st.pauseSec) : fmtDuration(env.silent));
    } else {
      hideBanner();
    }
    rideEl.classList.toggle('is-frozen', paused);
    const wantSheet = paused && st.pauseKind === 'sheet';
    if (wantSheet && !pausedSheet) {
      let close = null;
      close = openPausedSheet(ctx, {
        link,
        explainContext: { calibrationPct: frozen.calibrationPct, levels: frozen.levels },
        onClose: () => {
          if (pausedSheet === close) pausedSheet = null;
          if (sheets.get('paused') === close) sheets.delete('paused');
          pagesEl.classList.remove('is-dim');
        },
      });
      pausedSheet = close;
      track('paused', close);
    } else if (!wantSheet && pausedSheet) {
      const close = pausedSheet;
      pausedSheet = null;
      close('resumed');
    }
    pagesEl.classList.toggle('is-dim', !!pausedSheet);
  }

  function renderControls(st) {
    const paused = st.state === 'paused';
    setText(pauseText, t(paused ? 'rc.resume' : 'rc.pause'));
    setIcon(pauseIcon, paused ? 'play' : 'pause');
    if (lapBtn.disabled !== paused) lapBtn.disabled = paused;
    setText(lapCount, String(st.lapCount || 1));
  }

  // ---- touch lock (UX §7.10) ----
  /** Show the lock chip in place of ⋯ while locked; announce lock / unlock (not the pause suspension). */
  function syncLock() {
    const locked = lockOn(ctx);
    if (lockShown === locked) return;
    const was = lockShown;
    lockShown = locked;
    if (locked && moreChip.isConnected) moreChip.replaceWith(lockChip);
    else if (!locked && lockChip.isConnected) lockChip.replaceWith(moreChip);
    // app.js announces changes made through ctx.ui.lock.set; only the attribute fallback announces here
    const appAnnounces = typeof ctx.ui?.lock?.set === 'function';
    if (was !== null && !appAnnounces && Date.now() >= lockQuietUntil) dom.announce(t(locked ? 'sr.locked' : 'sr.unlocked'));
    if (!locked) idle?.reset();
  }

  const effectiveLock = () => lockOn(ctx) && rec.state === 'riding';
  offs.push(dom.swallowWhenLocked(rideEl, () => lockChip, { isLocked: effectiveLock }));
  offs.push(dom.holdButton(lockChip, {
    ms: 1000, labels: null,
    confirm: { title: t('lock.dialogTitle'), okText: t('lock.unlock'), cancelText: t('lock.keep') },
    onDone: () => {
      memory.relock = false;
      setLock(ctx, false);
      syncLock();
    },
  }));
  const overlayOpen = () => globalThis.document?.getElementById('view')?.inert === true || root.inert === true;
  const idle = dom.idleTimer(rideEl, LIVE_RULES.autoLockMs, () => {
    if (dead || ctx.settings?.ride?.autoLock !== true || rec.state !== 'riding' || lockOn(ctx)) return;
    if (overlayOpen()) { idle.reset(); return; }
    setLock(ctx, true);
    syncLock();
  });
  offs.push(() => idle.stop());

  /** Pausing suspends the lock; resuming re-locks if it was locked; both quietly (UX §7.10). */
  function onStateChange(p) {
    const state = p?.state ?? rec.state;
    if (state === 'paused' && lastState === 'riding') {
      if (lockOn(ctx)) {
        memory.relock = true;
        lockQuietUntil = Date.now() + 500;
        setLock(ctx, false);
      }
    } else if (state === 'riding' && lastState === 'paused') {
      if (memory.relock) {
        memory.relock = false;
        lockQuietUntil = Date.now() + 500;
        setLock(ctx, true);
      }
      idle.reset();
    }
    lastState = state;
    syncLock();
    render(true);
  }

  // ---- swipe hint (UX §3.7) ----
  function maybeSwipeHint(st) {
    const count = Number(readUiCache.swipeHints) || 0;
    if (!swipeHintFits(pageList)) return;   // 3.15: All numbers hidden — the hint would point at the wrong page
    if (!swipeHintDue({ count, movingSec: st.movingSec, shown: memory.hintShown, swiped: memory.swiped,
      page: memory.page - mainAt, riding: st.state === 'riding' })) return;
    memory.hintShown = true;
    writeUi({ swipeHints: count + 1 });
    readUiCache.swipeHints = count + 1;
    dom.toast(t('swipeHint'), { duration: LIVE_RULES.swipeHintMs });
  }
  const readUiCache = readUi();

  // =========================================================================================================
  // Actions
  // =========================================================================================================

  function stepLevel(delta) {
    const levels = isNum(lastStats?.levels) ? lastStats.levels : frozen.levels;
    const next = clamp(Math.round(rec.level) + delta, 1, levels);
    if (next === rec.level) return;
    act(ctx, 'setLevel', next);
    tapBuzz(10);
    render(true);
  }

  function openPicker() {
    const levels = isNum(lastStats?.levels) ? lastStats.levels : frozen.levels;
    track('picker', openKnobPicker(ctx, { level: rec.level, levels, control: sources.level === 'control',
      onPick: (n) => { act(ctx, 'setLevel', n); render(true); } }));
  }

  function explainMetric(metric) {
    if (!metric) return;
    const getValue = () => {
      const st = rec.stats();
      if (metric === 'goal' || metric === 'weeklyGoal') {
        const r = ringState({ progress: st.goal, week: st.goal ? null : weekNow(st) });
        return r.pct === null ? null : { value: String(r.pct), unit: '%' };
      }
      if (metric === 'race') return raceExplainValue(ctx, units());   // 1.4 the race chip
      if (metric === 'lapRace') return raceExplainValue(ctx, units(), { lap: true });   // 2.10.0 race a lap
      return metricDisplay(metric, st, { units: units(), levels: frozen.levels });
    };
    track('explain', openExplain(ctx, metric, { estimated: isEstimated(metric, sources, lastStats?.hrCoverage), getValue,
      context: { live: true, calibrationPct: frozen.calibrationPct, levels: frozen.levels } }));
  }

  /** 2.14.0 the lap page during the ride: the recorder's laps, deleted or re-labelled there; Race each lap on top. */
  function openLaps() {
    const pick = () => {
      const m = ctx.settings?.ride?.lapRace;
      return m === 'last' || m === 'fastest' ? m : 'off';
    };
    track('lapPage', openLapPage(ctx, {
      live: true, units,
      getLaps: () => rec.lapStats?.() ?? [],
      onDelete: (i) => { const ok = rec.mergeLap?.(i) ?? false; render(true); return ok; },
      onTrigger: (i, v) => { const ok = rec.setLapTrigger?.(i, v) ?? false; render(true); return ok; },
      race: { label: () => t(`lapRace.pick.${pick()}`), on: () => pick() !== 'off',
        open: () => track('lapRace', openLapRaceSheet(ctx)) },
      // 2.14.1: this ride's auto lap, changed for this ride only (the next lap comes at the next mark)
      rule: { text: () => lapRuleText(rec.autoLap, units()),
        open: () => {
          const base = baseLapRule(ctx.settings, rec.goal);   // 2.14.2: a workout ride falls back to its workout's laps
          track('lapRule', openLapRuleSheet(ctx, { rule: rec.autoLap, setting: base.rule, baseKind: base.kind,
            units: units(), live: true, onPick: (r) => { rec.setAutoLap?.(r ?? base.rule); render(true); } }));
        } },
      // 2.15.0: re-split the laps so far with this ride's auto lap as it is now (after a change)
      resplit: {
        label: () => (rec.autoLap && (rec.autoLap.km || rec.autoLap.min) ? t('lapPage.resplit') : null),
        run: async () => {
          const ok = await dom.confirm({ title: t('lapPage.resplitTitle'),
            body: t('lapPage.resplitBody', { what: lapRuleText(rec.autoLap, units()) }), okText: t('lapPage.resplitOk') });
          if (ok) rec.resplitLaps?.();
          render(true);
        },
      },
    }));
  }

  const pauseOrResume = dom.tapGuard(() => {
    if (rec.state === 'riding') act(ctx, 'pauseRide');
    else if (rec.state === 'paused') act(ctx, 'resumeRide');
    render(true);
  }, LIVE_RULES.pauseTapMs);
  const lapNow = dom.tapGuard(() => {
    if (rec.state !== 'riding') return;
    act(ctx, 'lap');
    render(true);
  }, LIVE_RULES.lapTapMs);

  function goPage(i, { smooth = true } = {}) {
    const index = clamp(i, 0, pageEls.length - 1);
    const left = index * pagesEl.clientWidth;
    try {
      pagesEl.scrollTo({ left, behavior: smooth && !reducedMotion() ? 'smooth' : 'auto' });
    } catch {
      pagesEl.scrollLeft = left;
    }
    setPage(index);
  }

  function setPage(index) {
    if (index !== memory.page && index !== mainAt) memory.swiped = true;
    memory.page = index;
    dots.forEach((d, k) => {
      if (k === index) d.setAttribute('aria-current', 'true');
      else d.removeAttribute('aria-current');
    });
    render(true);
  }

  pauseBtn.addEventListener('click', pauseOrResume);
  lapBtn.addEventListener('click', lapNow);
  offs.push(dom.longPress(lapBtn, { onFire: () => openLaps(), keyboard: false }));   // 2.14.0 the lap page
  // 3.14 (UX §7.55): the mode a tap chose, big over its tile for a moment — the label is small at arm's length while
  // pedalling — and said to a screen reader. One at a time: a tap on another tile moves it there.
  let flashNode = null;
  let flashTimer = 0;
  function flashMode(el, text) {
    if (!el || !text) return;
    clearTimeout(flashTimer);
    flashNode?.remove();
    const node = h('span', { class: 'tile__flash', 'aria-hidden': 'true' }, h('span', { class: 'tile__flash-t' }, text));
    flashNode = node;
    el.append(node);
    flashTimer = setTimeout(() => {
      node.remove();
      if (flashNode === node) flashNode = null;
    }, LIVE_RULES.modeFlashMs);
    dom.announce(text);
  }
  offs.push(() => { clearTimeout(flashTimer); flashNode?.remove(); });
  // 2.14.0 averages on tap: a tap on a tile that averages (or the hero) shows the next of now · 30 s · lap · last lap · ride
  listen(rideEl, 'click', (ev) => {
    const el = ev.target?.closest?.('[data-avg]');
    if (!el || ev.target.closest('button, a, [data-metric="race"]')) return;
    const item = [hero, ...tiles].find((x) => x.el === el);
    if (item?.cycle?.()) {
      tapBuzz(10);
      render(true);
      flashMode(item.el, item.modeName?.());   // 3.14: what it shows now, big for a moment
    }
  });
  moreChip.addEventListener('click', () => { track('menu', openRideMenu(ctx)); });
  bikeChipEl.addEventListener('click', () => {
    loadSheets().then((mod) => {
      const open = isDemo() && typeof mod?.openDemoSheet === 'function' ? mod.openDemoSheet : mod?.openConnectionSheet;
      if (typeof open === 'function') open(ctx);
    }).catch((err) => console.error('[ride-live] connection sheet failed', err));
  });
  hrChipEl.addEventListener('click', () => {
    loadSheets().then((mod) => { if (typeof mod?.openHrStrapSheet === 'function') mod.openHrStrapSheet(ctx); })
      .catch((err) => console.error('[ride-live] strap sheet failed', err));
  });
  offs.push(dom.longPress(rideEl, { selector: '[data-metric]', onFire: (el) => explainMetric(el.dataset.metric) }));
  listen(rideEl, 'contextmenu', (ev) => ev.preventDefault());

  // ---- pages: current page by visibility, re-snap on resize ----
  if (typeof IntersectionObserver === 'function') {
    const io = new IntersectionObserver((entries) => {
      for (const en of entries) {
        if (en.isIntersecting && en.intersectionRatio >= LIVE_RULES.pageVisible) {
          const index = pageEls.indexOf(en.target);
          if (index >= 0 && index !== memory.page) setPage(index);
        }
      }
    }, { root: pagesEl, threshold: [LIVE_RULES.pageVisible] });
    pageEls.forEach((p) => io.observe(p));
    offs.push(() => io.disconnect());
  }
  if (typeof ResizeObserver === 'function') {
    let w = 0;
    const ro = new ResizeObserver(() => {
      if (pagesEl.clientWidth === w) return;
      w = pagesEl.clientWidth;
      pagesEl.scrollLeft = memory.page * w;
    });
    ro.observe(pagesEl);
    offs.push(() => ro.disconnect());
  }
  offs.push(dom.fitOnResize(rideEl, '.hero__num, .tile__num, .rhead__clock'));
  if (mq) {
    const onMq = () => render(true);
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onMq);
      offs.push(() => mq.removeEventListener('change', onMq));
    }
  }

  // ---- keyboard (UX §12): Space = Pause / Resume, L = Lap, ← / → = pages ----
  listen(globalThis.document, 'keydown', (ev) => {
    if (dead || ev.defaultPrevented || ev.altKey || ev.ctrlKey || ev.metaKey || overlayOpen()) return;
    const tgt = ev.target;
    if (tgt?.closest?.('button, a, input, select, textarea, [role="switch"], [contenteditable="true"]')) return;
    if (ev.key === ' ' || ev.key === 'Spacebar') {
      if (effectiveLock()) return;
      ev.preventDefault();
      pauseOrResume();
    } else if (ev.key === 'l' || ev.key === 'L') {
      if (effectiveLock()) return;
      ev.preventDefault();
      lapNow();
    } else {
      const next = pageStep(ev.key, memory.page, pageEls.length);
      if (next !== null) {
        ev.preventDefault();
        goPage(next);
      }
    }
  });

  // ---- Back guard (UX §7.11): Back never leaves the live ride ----
  // 1. Android's system Back reaches a CloseWatcher before history: while the live view is mounted one watches, and
  //    a new one is made inside each close event (that keeps working without a user activation).
  // 2. The guard history entry (desktop Back button, browsers without CloseWatcher; the summary later replaces it)
  //    carries only { rideGuard } (no router mDepth: app.js treats it as foreign). It is pushed only after a tap or
  //    key press that followed the browser's last Back — at mount when the ride started from a tap, else at the
  //    rider's next tap — and never from popstate: Chrome would mark the entry below skippable.
  const tracker = trackHistoryGestures();
  const rideHref = globalThis.location?.href;
  let guard = globalThis.history?.state?.rideGuard ?? null;   // remounted on our own entry (Diagnostics round trip)
  let guardDue = !guard;
  const pushGuard = () => {
    const hist = globalThis.history;
    if (dead || !guardDue || !hist) return;
    if (hist.state?.rideGuard) { guard = hist.state.rideGuard; guardDue = false; return; }
    if (hist.state?.overlay) return;   // never bury an open overlay's entry; the next tap tries again
    try {
      hist.pushState({ rideGuard: guard ?? token }, '', rideHref);
      guard = guard ?? token;
      guardDue = false;
    } catch { /* stays due */ }
  };
  if (guardDue && tracker?.pushAllowed() === true) pushGuard();
  const onGesture = (ev) => { if (guardDue && isActivationEvent(ev)) pushGuard(); };
  listen(globalThis, 'pointerup', onGesture, { capture: true, passive: true });
  listen(globalThis, 'keydown', onGesture, { capture: true });
  listen(globalThis, 'popstate', (ev) => {
    if (dead) return;
    const st = ev.state;
    if (st?.overlay) return;                                     // an overlay entry: dom.js's business
    if (guard && st?.rideGuard === guard) { guardDue = false; return; }   // onto our guard again (Forward)
    guardDue = true;                                             // re-armed for the next tap, not pushed here
    if (st === null || st === undefined) return;                 // 4.17.1: a new address (a widget, a reminder), no Back
    onBack();
  });
  let watcher = null;
  const watchBack = () => {
    const Watcher = globalThis.CloseWatcher;
    if (dead || typeof Watcher !== 'function') return;
    let w;
    try { w = new Watcher(); } catch { return; }
    watcher = w;
    w.addEventListener('close', () => {
      if (watcher === w) watcher = null;
      if (dead) return;
      watchBack();
      onBack();
    });
  };
  watchBack();
  offs.push(() => {
    const w = watcher;
    watcher = null;
    try { w?.destroy(); } catch { /* already gone */ }
  });

  /** Back (close request or popstate): an open sheet or dialog closes first; else riding → "Ride in progress",
   *  paused → the toast. */
  function onBack() {
    if (dom.closeTopOverlay()) return;
    if (rec.state === 'riding') openBackSheet();
    else if (rec.state === 'paused') dom.toast(t('back.pausedToast'));
  }

  function openBackSheet() {
    if (backSheet) return;
    const keep = h('button', { class: 'btn', type: 'button' }, t('back.keep'));
    const pause = h('button', { class: 'btn', type: 'button' }, t('back.pause'));
    let close = null;
    // No history entry: it opens without a tap. Its buttons, the scrim, Esc and the next Back close it.
    close = dom.sheet(h('p', { class: 'sheet__lead' }, t('back.body')), {
      title: t('back.title'), actions: [keep, pause], initialFocus: keep, history: false,
      onClose: () => {
        if (sheets.get('back') === close) sheets.delete('back');
        backSheet = null;
      },
    });
    backSheet = close;
    track('back', close);
    keep.addEventListener('click', () => close('keep'));
    pause.addEventListener('click', () => {
      close('pause');
      if (rec.state === 'riding') act(ctx, 'pauseRide');
    });
  }

  // ---- full screen at the next tap when remembered (UX §7.11) ----
  let requestedFullscreen = false;
  listen(globalThis.document, 'click', (e) => {
    // requestFullscreen() uses up the tap's user activation, which the Bluetooth chooser (requestDevice) needs
    if (e?.target?.closest?.('[data-chooser]')) return;
    const doc = globalThis.document;
    if (ctx.settings?.display?.fullscreen !== true || doc.fullscreenElement || doc.fullscreenEnabled === false) return;
    const req = doc.documentElement?.requestFullscreen;
    if (typeof req !== 'function') return;
    try {
      const p = req.call(doc.documentElement);
      requestedFullscreen = true;
      p?.catch?.(() => {});
    } catch { /* not allowed now */ }
  }, { capture: true });
  // (Leaving full screen by the system gesture turns the remembered switch off in app.js, onFullscreenChange.)

  // ---- hidden page: "No data for {gap} while the screen was off" (UX §5.2.8) ----
  // The silence is measured as a running maximum from the last data before hiding, through every notification while
  // hidden and those still queued for the settle window after the page returns.
  let hidden = null;
  let settling = null;   // the meter of the page that just came back, until the gap toast decides
  let gapTimer = 0;
  listen(globalThis.document, 'visibilitychange', () => {
    const doc = globalThis.document;
    if (doc.visibilityState === 'hidden') {
      clearTimeout(gapTimer);
      gapTimer = 0;
      settling = null;
      const now = Date.now();
      const from = Math.max(isNum(bike?.lastDataAt) ? bike.lastDataAt : now, link.connectedAt ?? 0);
      hidden = { meter: gapMeter(Math.min(from, now)), riding: rec.state === 'riding' && bike?.state === 'connected' };
      return;
    }
    const info = hidden;
    hidden = null;
    render(true);
    if (!info?.riding) return;
    settling = info.meter;
    gapTimer = setTimeout(() => {
      gapTimer = 0;
      const meter = settling;
      settling = null;
      if (dead || !meter || !isActive(rec.state)) return;
      const gap = meter.gapSec(Date.now());
      if (gap >= LIVE_RULES.gapToastSec) dom.toast(t('toast.gap', { gap: fmtDuration(Math.round(gap)) }));
    }, LIVE_RULES.gapSettleMs);
  });
  offs.push(() => clearTimeout(gapTimer));
  subscribe(bike, 'data', () => {
    if (hidden) hidden.meter.note(Date.now());
    else settling?.note(Date.now());
  });

  // ---- recorder / devices / settings ----
  subscribe(rec, 'state', onStateChange);
  subscribe(rec, 'lap', () => render(true));
  subscribe(rec, 'target', () => render(false));
  subscribe(bike, 'state', () => render(false));
  subscribe(ctx.hrm, 'state', () => render(false));
  subscribe(ctx.events, 'lock', () => syncLock());
  subscribe(ctx.events, 'settings', () => {
    render(true);
    for (const el of dom.qsa('.hero__num, .tile__num, .rhead__clock', rideEl)) fit(el, { force: true });
  });
  // 1.5: a video chosen (or switched off) from the ride menu adds (or drops) the Video page — after this event
  subscribe(ctx.events, 'settings', () => {
    if (videoWanted(ctx.settings) !== !!video) setTimeout(() => { if (!dead) remount?.(); }, 0);
  });

  // ---- rides of this week (free-ride ring) ----
  Promise.resolve().then(() => ctx.db?.rides?.list?.()).then((list) => {
    if (dead || !Array.isArray(list)) return;
    rides = list.filter((r) => r && r.startedAt !== startedAt);
    render(true);
  }).catch(() => { /* the ring then counts this ride only */ });

  const tick = setInterval(() => render(false), LIVE_RULES.renderMs);
  offs.push(() => clearInterval(tick));

  // first paint: restore the page of this ride (Diagnostics round trip), render, lock state
  if (rec.state === 'paused' && lockOn(ctx)) {   // mounted paused while locked: the lock waits for the resume
    memory.relock = true;
    lockQuietUntil = Date.now() + 500;
    setLock(ctx, false);
  }
  syncLock();
  if (memory.page) {
    const page = memory.page;
    requestAnimationFrame(() => { if (!dead) goPage(page, { smooth: false }); });
  }
  setPage(memory.page);

  return {
    destroy() {
      if (dead) return;
      dead = true;
      for (const close of [...sheets.values()]) {
        try { close('unmount'); } catch { /* already closed */ }
      }
      sheets.clear();
      pausedSheet = null;
      hideBanner();
      for (const off of offs.splice(0).reverse()) {
        try { off(); } catch (err) { console.error('[ride-live] cleanup failed', err); }
      }
      if (!isActive(rec.state)) {
        memory.relock = false;
        if (lockOn(ctx)) setLock(ctx, false);
        const doc = globalThis.document;
        if (requestedFullscreen && doc?.fullscreenElement) doc.exitFullscreen?.()?.catch?.(() => {});
        // The ride ended without leaving #/ride (discard → home): take our guard entry off the top, or the next Back
        // would land on a same-hash entry and do nothing. (A finish replaces the guard with the summary route.) Checked
        // again a moment later: a closing dialog's own history.back() may still be on its way.
        let popped = false;
        const popGuard = () => {
          if (popped || !guard || isActive(rec.state) || globalThis.history?.state?.rideGuard !== guard) return;
          popped = true;
          try { globalThis.history.back(); } catch { /* nothing to pop */ }
        };
        popGuard();
        setTimeout(popGuard, 350);
      }
    },
  };
}

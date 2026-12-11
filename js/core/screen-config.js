// 3.15 (ARCHITECTURE §10 D58, UX §7.72): what the rider chose to see — the ride screen's pages after Main (hidden or
// shown, their numbers in order, how the Graph and Laps pages start), how each Main tile starts, the floating numbers,
// the numbers in the phone's notifications and what the Android home-screen widget shows. Every list is the items
// shown, in their order; what is left out is hidden (an editor lists those after, in their usual order). Pure: no
// DOM, no globals; js/core/settings.js validates the stored fields with these, the views read them.

/** What a tile that averages can show (js/ride/tile-modes.js cycles them in this order on a tap). */
export const TILE_MODES = Object.freeze(['now', 'avg30', 'lap', 'lastLap', 'ride']);

/** Main-page metrics that average (tile-modes FAMILY's keys): the ones a starting mode applies to. */
export const MODE_METRICS = Object.freeze(['power', 'avgPower', 'heartRate', 'avgHeartRate', 'cadence', 'avgCadence',
  'speed', 'avgSpeed']);

/** A Main-page tile slot the rider hid (display.layout; never the big number). */
export const HIDDEN_TILE = 'none';

/** The pages after Main that may be hidden, in pager order. */
export const PAGE_KEYS = Object.freeze(['numbers', 'graph', 'laps']);

/** All numbers › Now, in the usual order. */
export const NUMBERS_NOW = Object.freeze(['power', 'power30s', 'wkg', 'pctFtp', 'cadence', 'speed', 'heartRate',
  'hrPctMax', 'level', 'powerZone', 'hrZone']);

/** All numbers › This ride, in the usual order (timeInZones: the time-in-zones bars). */
export const NUMBERS_RIDE = Object.freeze(['movingTime', 'elapsed', 'paused', 'distance', 'avgSpeed', 'maxSpeed',
  'avgPower', 'maxPower', 'np', 'if', 'tss', 'vi', 'kj', 'kcal', 'avgCadence', 'maxCadence', 'revolutions', 'avgHr',
  'maxHr', 'avgLevel', 'best60', 'best300', 'best1200', 'onTarget', 'timeInZones']);

/** The Laps page's lap card. */
export const LAP_STATS = Object.freeze(['avgPower', 'avgCadence', 'avgHr', 'distance']);

/** The Graph page: its chart's lines (the chips), its time window, its time-in-zones card. */
export const GRAPH_LANES = Object.freeze(['hr', 'cadence', 'level']);
export const GRAPH_WINDOWS = Object.freeze(['whole', 'last10']);
export const GRAPH_ZONES = Object.freeze(['auto', 'power', 'hr', 'off']);

/** The floating numbers: what may float (the ride screen's metrics), at most FLOAT_MAX. */
export const FLOAT_CHOICES = Object.freeze(['time', 'power', 'cadence', 'heartRate', 'speed', 'distance', 'kcal',
  'level', 'avgPower', 'avgSpeed', 'avgHeartRate']);
export const FLOAT_MAX = 6;

/** The numbers in the phone's notifications (the app's live notification, the alerts' notification). */
export const NOTE_CHOICES = Object.freeze(['power', 'heartRate', 'cadence', 'speed', 'distance', 'kcal']);
export const NOTE_MAX = 4;
export const NOTE_DEFAULT = Object.freeze(['power', 'heartRate', 'cadence', 'distance']);   // as from 3.9

/** The Android home-screen widget's parts, top to bottom (it always draws them in this order). */
export const WIDGET_ITEMS = Object.freeze(['week', 'strength', 'streak', 'next', 'last', 'start']);
export const WIDGET_DEFAULT = Object.freeze(['week', 'start']);   // as from 3.12

/** A reminder's own words (goals.remindText), at most this many characters. */
export const REMIND_TEXT_MAX = 60;

/** display.pages as a new phone has it: every page and number shown, the Graph page as before 3.15. */
export const DEFAULT_PAGES = Object.freeze({
  off: Object.freeze([]), now: null, ride: null, lapsMini: true, graphWindow: 'whole',
  graphLanes: GRAPH_LANES, graphZones: 'auto', lapStats: null, lapTable: true,
});

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * A stored list as the keys it may hold: known keys only, each once, in the stored order, at most `max`; null when
 * it is no list (or holds fewer than `min`).
 * @param {unknown} v
 * @param {readonly string[]} known
 * @param {{ max?: number, min?: number }} [opts]
 * @returns {string[]|null}
 */
export function pickList(v, known, { max = known.length, min = 0 } = {}) {
  if (!Array.isArray(v)) return null;
  const out = [];
  for (const k of v) {
    if (typeof k === 'string' && known.includes(k) && !out.includes(k) && out.length < max) out.push(k);
  }
  return out.length >= min ? out : null;
}

/** A list that shows everything in the usual order is stored as null (the default). */
function listOrNull(v, known) {
  const list = pickList(v, known);
  return list && !same(list, known) ? list : null;
}

/**
 * Validate `display.pages` (D58): `{ off, now, ride, lapsMini, graphWindow, graphLanes, graphZones, lapStats,
 * lapTable }` — the pages hidden (never Main), All numbers' Now and This ride lists and its Laps card, the Graph page's
 * start (window, lines, the zones card: which kind first, or off) and the Laps page's lap card and table. Lists that
 * show everything in the usual order are null. Anything else takes the default. Never throws.
 * @param {unknown} v
 * @returns {typeof DEFAULT_PAGES}
 */
export function validatePages(v) {
  const p = isObj(v) ? v : {};
  const D = DEFAULT_PAGES;
  const lanes = pickList(p.graphLanes, GRAPH_LANES);
  return {
    off: PAGE_KEYS.filter((k) => (pickList(p.off, PAGE_KEYS) ?? []).includes(k)),
    now: listOrNull(p.now, NUMBERS_NOW),
    ride: listOrNull(p.ride, NUMBERS_RIDE),
    lapsMini: typeof p.lapsMini === 'boolean' ? p.lapsMini : D.lapsMini,
    graphWindow: GRAPH_WINDOWS.includes(p.graphWindow) ? p.graphWindow : D.graphWindow,
    graphLanes: lanes ? GRAPH_LANES.filter((k) => lanes.includes(k)) : [...D.graphLanes],
    graphZones: GRAPH_ZONES.includes(p.graphZones) ? p.graphZones : D.graphZones,
    lapStats: listOrNull(p.lapStats, LAP_STATS),
    lapTable: typeof p.lapTable === 'boolean' ? p.lapTable : D.lapTable,
  };
}

/** Whether `display.pages` is the default (Reset is then off). @param {unknown} v */
export function pagesAreDefault(v) {
  const p = validatePages(v);
  return !p.off.length && p.now === null && p.ride === null && p.lapsMini && p.graphWindow === 'whole'
    && same(p.graphLanes, GRAPH_LANES) && p.graphZones === 'auto' && p.lapStats === null && p.lapTable;
}

/** The home mode of a metric (tile-modes homeMode): the whole ride for an "avg" tile, else now. */
export function homeModeOf(metric) {
  return typeof metric === 'string' && metric.startsWith('avg') ? 'ride' : 'now';
}

/**
 * Validate `display.tileStart` (D58): `{ [metric]: mode }` — how a Main tile showing an averaging metric starts each
 * ride; a mode equal to the metric's home mode is left out (that is the default). Never throws.
 * @param {unknown} v
 * @returns {Record<string, string>}
 */
export function validateTileStart(v) {
  const out = {};
  if (!isObj(v)) return out;
  for (const m of MODE_METRICS) {
    const mode = v[m];
    if (TILE_MODES.includes(mode) && mode !== homeModeOf(m)) out[m] = mode;
  }
  return out;
}

/**
 * The mode a tile of `metric` starts a ride in: the rider's choice, else its home mode.
 * @param {object|null|undefined} settings
 * @param {string} metric
 */
export function startModeOf(settings, metric) {
  if (!MODE_METRICS.includes(metric)) return homeModeOf(metric);
  return validateTileStart(settings?.display?.tileStart)[metric] ?? homeModeOf(metric);
}

/** `display.float` (D58): null (automatic: as before 3.15), or 1–6 numbers in order. @param {unknown} v */
export function validateFloat(v) {
  return pickList(v, FLOAT_CHOICES, { max: FLOAT_MAX, min: 1 });
}

/** `display.notify` (D58): 0–4 numbers in order; no list → the default. @param {unknown} v */
export function validateNotify(v) {
  return pickList(v, NOTE_CHOICES, { max: NOTE_MAX }) ?? [...NOTE_DEFAULT];
}

/**
 * `display.widget` (D58): the widget's parts, always in WIDGET_ITEMS order; no list, or none of them (a blank
 * widget), → the default. @param {unknown} v
 */
export function validateWidget(v) {
  const list = pickList(v, WIDGET_ITEMS, { min: 1 });
  return list ? WIDGET_ITEMS.filter((k) => list.includes(k)) : [...WIDGET_DEFAULT];
}

/** `goals.remindText` (D58): the reminder's own words, trimmed, one line, at most REMIND_TEXT_MAX; '' = the usual. */
export function cleanRemindText(v) {
  if (typeof v !== 'string') return '';
  return v.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, REMIND_TEXT_MAX).trim();
}

/**
 * What a list editor shows (UX §7.72): the shown items in their order, then the hidden ones in the usual order.
 * @param {readonly string[]|null} shown the stored list (null: `known` as it is)
 * @param {readonly string[]} known every item, in the usual order
 * @returns {{ key: string, on: boolean }[]}
 */
export function editorRows(shown, known) {
  const on = (shown ?? known).filter((k) => known.includes(k));
  return [...on.map((key) => ({ key, on: true })), ...known.filter((k) => !on.includes(k)).map((key) => ({ key, on: false }))];
}

/**
 * The list after a switch: on adds the item after the shown ones (unless `max` are shown), off takes it out (unless
 * only `min` are left). Returns the list unchanged when it may not change.
 * @param {readonly string[]} shown
 * @param {string} key
 * @param {boolean} on
 * @param {{ max?: number, min?: number }} [opts]
 * @returns {string[]}
 */
export function toggleItem(shown, key, on, { max = Infinity, min = 0 } = {}) {
  const list = [...shown];
  const at = list.indexOf(key);
  if (on && at < 0 && list.length < max) list.push(key);
  if (!on && at >= 0 && list.length > min) list.splice(at, 1);
  return list;
}

/**
 * The list with `key` one place earlier (dir -1) or later (+1) among the shown items; unchanged at an end.
 * @param {readonly string[]} shown
 * @param {string} key
 * @param {-1|1} dir
 * @returns {string[]}
 */
export function moveItem(shown, key, dir) {
  const list = [...shown];
  const at = list.indexOf(key);
  const to = at + (dir < 0 ? -1 : 1);
  if (at < 0 || to < 0 || to >= list.length) return list;
  [list[at], list[to]] = [list[to], list[at]];
  return list;
}

/**
 * The pages the ride screen shows, in pager order: Main, then the ones not hidden.
 * @param {unknown} pages display.pages
 * @returns {string[]}
 */
export function pagesShown(pages) {
  const off = validatePages(pages).off;
  return ['main', ...PAGE_KEYS.filter((k) => !off.includes(k))];
}

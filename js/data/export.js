// File builders for data that leaves the phone (pure, no DOM, runs in Node): Garmin TCX and CSV for one
// ride, the JSON backup (saved as .json; Chrome's Web Share only takes it as a .txt / text/plain file) and
// the file names. Values come straight from the stored streams (ARCHITECTURE §6–7, CONTRACT_CHANGES §6.3);
// a missing value is left out of the file, so "NaN", "null" or "undefined" never appear in an export.
// 2.0 (ARCHITECTURE §10 D32, D33; CONTRACT_CHANGES §6.2): TCX and the per-second CSV are for rides only (a workout is
// not a bike activity: toTCX / toCSV refuse any other kind of record); the backup carries every kind of record and,
// when the phone has one, the library (kv 'library') as an optional top-level `library` at the same schema 2.

import { isNum } from '../core/format.js';
import { kindOf } from '../core/activity.js';

export const BACKUP_APP = 'momentum';
export const BACKUP_SCHEMA = 2;

/** Activity note of a TCX whose power was estimated (TCX has no per-sample flag; UX §6). */
export const ESTIMATED_POWER_NOTE = 'Power estimated from cadence × knob level by Momentum.';

/** MIME types for Blob / File objects. Chrome's Web Share accepts .csv and .txt files, not .tcx or .json. */
export const EXPORT_MIME = Object.freeze({
  tcx: 'application/vnd.garmin.tcx+xml',
  csv: 'text/csv',
  json: 'application/json',
  txt: 'text/plain',
});

/** CSV header; one row per recorded second. `level` = streams.resistance (knob level or reported). */
export const CSV_COLUMNS = Object.freeze([
  'timestamp', 'time_s', 'lap', 'power_w', 'cadence_rpm', 'speed_kmh', 'distance_m',
  'heart_rate_bpm', 'kcal', 'level', 'power_source',
]);

const POWER_SOURCES = new Set(['estimate', 'bike']);
const TCX_NS = 'http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2';
const TCX_XSD = 'http://www.garmin.com/xmlschemas/TrainingCenterDatabasev2.xsd';
const EXT_NS = 'http://www.garmin.com/xmlschemas/ActivityExtension/v2';
const XSI_NS = 'http://www.w3.org/2001/XMLSchema-instance';
// Characters XML 1.0 forbids (C0 controls except tab / LF / CR, U+FFFE/U+FFFF, lone surrogates).
const XML_INVALID = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
const XML_ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };

/**
 * @typedef {{ t: number[], power?: (number|null)[], cadence?: (number|null)[], speed?: (number|null)[],
 *   hr?: (number|null)[], distance?: (number|null)[], kcal?: (number|null)[],
 *   resistance?: (number|null)[] }} Streams
 * @typedef {{ id?: string, startedAt: number, name?: string, notes?: string,
 *   sources?: { power?: string|null }|null, summary?: object|null,
 *   laps?: Array<{ startIdx?: number, endIdx?: number|null }> }} RideLike
 */

// ---- small helpers ------------------------------------------------------------------------------

const num = (v) => (isNum(v) ? v : null);
const at = (arr, i) => (Array.isArray(arr) ? num(arr[i]) : null);
const iso = (ms) => new Date(ms).toISOString();
const pad2 = (n) => String(n).padStart(2, '0');
const sampleCount = (streams) => (Array.isArray(streams?.t) ? streams.t.length : 0);

/**
 * A record TCX and the ride CSV can carry: a ride (no kind, or kind 'ride') with an epoch-ms start (2.0: never a
 * workout or any other kind of record).
 * @param {unknown} record
 * @returns {boolean}
 */
export function isRideExport(record) {
  return kindOf(record) === 'ride' && isNum(record.startedAt);
}

/** The guard of toTCX / toCSV: a ride with a start time, else a TypeError (a programming error, never a file). */
function assertRide(record, fn) {
  if (!isNum(record?.startedAt)) throw new TypeError(`${fn}: ride.startedAt (epoch ms) is required`);
  if (kindOf(record) !== 'ride') throw new TypeError(`${fn}: rides only (this record is a ${kindOf(record)})`);
}

/** Round to `digits` decimals and print without trailing zeros: (12.50, 2) → "12.5", -0 → "0". */
function decimal(v, digits) {
  const n = Number(v.toFixed(digits));
  return String(n === 0 ? 0 : n);
}

/** Rounded integer when it lies in [lo, hi], else null (values outside the TCX schema are left out). */
function intIn(v, lo, hi) {
  if (v === null) return null;
  const r = Math.round(v);
  return r >= lo && r <= hi ? r : null;
}

/** Seconds since start per sample; an invalid t continues one second after the previous sample. */
function timeline(t) {
  const out = new Array(t.length);
  for (let i = 0; i < t.length; i++) out[i] = isNum(t[i]) ? t[i] : (i > 0 ? out[i - 1] + 1 : 0);
  return out;
}

/** Last finite value at or before index i (for cumulative counters), else null. */
function lastValue(arr, i) {
  for (let k = i; k >= 0; k--) {
    const v = at(arr, k);
    if (v !== null) return v;
  }
  return null;
}

/** Growth of a cumulative counter (distance, kcal) over the samples [from, to). */
function counterDelta(arr, from, to) {
  const end = lastValue(arr, to - 1) ?? 0;
  const start = from > 0 ? (lastValue(arr, from - 1) ?? 0) : 0;
  return Math.max(0, end - start);
}

/** Mean and max of the finite values in arr[from, to); zeros are skipped when `skipZero`. */
function avgMax(arr, from, to, skipZero = false) {
  let sum = 0;
  let count = 0;
  let max = null;
  for (let i = from; i < to; i++) {
    const v = at(arr, i);
    if (v === null || (skipZero && v <= 0)) continue;
    sum += v;
    count++;
    if (max === null || v > max) max = v;
  }
  return { avg: count ? sum / count : null, max };
}

/**
 * Escape text for XML content or attributes, dropping characters XML 1.0 does not allow.
 * @param {unknown} value
 * @returns {string}
 */
export function escapeXml(value) {
  return String(value ?? '').replace(XML_INVALID, '').replace(/[&<>"']/g, (c) => XML_ENTITIES[c]);
}

/**
 * One RFC 4180 CSV field: null → empty; text containing a comma, quote, line break or edge spaces is
 * wrapped in quotes with inner quotes doubled.
 * @param {unknown} value
 * @returns {string}
 */
export function csvField(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number' && !Number.isFinite(value)) return '';
  const text = String(value);
  return /[",\r\n]|^\s|\s$/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * Sample ranges of a ride's laps: `[{ lap, from, to }]`, `to` exclusive, `lap` the 1-based lap number.
 * Boundaries come from consecutive `startIdx` values (the last lap runs to the end of the streams), so
 * they never depend on whether `endIdx` is inclusive. Laps without samples are left out; a ride without
 * usable laps is one lap over every sample.
 * @param {RideLike} ride
 * @param {number} n sample count (streams.t.length)
 * @returns {Array<{ lap: number, from: number, to: number }>}
 */
export function lapRanges(ride, n) {
  if (!(n > 0)) return [];
  const starts = (Array.isArray(ride?.laps) ? ride.laps : [])
    .map((lap) => lap?.startIdx)
    .filter(isNum)
    .map((s) => Math.min(n, Math.max(0, Math.floor(s))))
    .sort((a, b) => a - b);
  if (!starts.length) return [{ lap: 1, from: 0, to: n }];
  const out = [];
  starts.forEach((start, k) => {
    const from = k === 0 ? 0 : start;
    const to = k + 1 < starts.length ? starts[k + 1] : n;
    if (to > from) out.push({ lap: k + 1, from, to });
  });
  return out;
}

// ---- TCX ----------------------------------------------------------------------------------------

/** Lap totals from the samples [from, to) — consistent with the trackpoints written for that lap. */
function streamLapStats(s, from, to) {
  const seconds = to - from;
  const distance = counterDelta(s.distance, from, to);
  const hr = avgMax(s.hr, from, to, true);
  const cadence = avgMax(s.cadence, from, to, true);
  const power = avgMax(s.power, from, to);
  return {
    seconds, distance, kcal: counterDelta(s.kcal, from, to),
    maxSpeed: avgMax(s.speed, from, to).max,
    avgSpeed: seconds > 0 && distance > 0 ? (distance / seconds) * 3.6 : null,
    avgHr: hr.avg, maxHr: hr.max, avgCadence: cadence.avg, maxCadence: cadence.max,
    avgPower: power.avg, maxPower: power.max,
  };
}

/** Lap totals from a ride Summary (rides saved without streams). */
function summaryLapStats(summary) {
  const s = summary && typeof summary === 'object' ? summary : {};
  return {
    seconds: num(s.movingSec) ?? num(s.elapsedSec) ?? 0,
    distance: num(s.distanceM) ?? 0, kcal: num(s.kcal) ?? 0,
    maxSpeed: num(s.maxSpeed), avgSpeed: num(s.avgSpeed),
    avgHr: num(s.avgHr), maxHr: num(s.maxHr), avgCadence: num(s.avgCadence), maxCadence: num(s.maxCadence),
    avgPower: num(s.avgPower), maxPower: num(s.maxPower),
  };
}

/** `<ns3:TPX>` children of one trackpoint (speed in m/s, watts), '' when neither is known. */
function trackpointExtension(s, i) {
  const parts = [];
  const speed = at(s.speed, i);
  if (speed !== null && speed >= 0) parts.push(`<ns3:Speed>${decimal(speed / 3.6, 3)}</ns3:Speed>`);
  const watts = intIn(at(s.power, i), 0, 65535);
  if (watts !== null) parts.push(`<ns3:Watts>${watts}</ns3:Watts>`);
  return parts.join('');
}

/** One `<Trackpoint>` line (schema order: Time, DistanceMeters, HeartRateBpm, Cadence, Extensions). */
function trackpointXml(s, i, timeMs) {
  const parts = [`<Time>${iso(timeMs)}</Time>`];
  const dist = at(s.distance, i);
  if (dist !== null && dist >= 0) parts.push(`<DistanceMeters>${decimal(dist, 1)}</DistanceMeters>`);
  const hr = intIn(at(s.hr, i), 1, 255);
  if (hr !== null) parts.push(`<HeartRateBpm><Value>${hr}</Value></HeartRateBpm>`);
  const cadence = intIn(at(s.cadence, i), 0, 254);
  if (cadence !== null) parts.push(`<Cadence>${cadence}</Cadence>`);
  const tpx = trackpointExtension(s, i);
  if (tpx) parts.push(`<Extensions><ns3:TPX>${tpx}</ns3:TPX></Extensions>`);
  return `          <Trackpoint>${parts.join('')}</Trackpoint>`;
}

/** `<ns3:LX>` children of a lap, '' when nothing is known. */
function lapExtension(stats) {
  const parts = [];
  if (stats.avgSpeed !== null && stats.avgSpeed >= 0) {
    parts.push(`<ns3:AvgSpeed>${decimal(stats.avgSpeed / 3.6, 3)}</ns3:AvgSpeed>`);
  }
  const maxCadence = intIn(stats.maxCadence, 0, 254);
  if (maxCadence !== null) parts.push(`<ns3:MaxBikeCadence>${maxCadence}</ns3:MaxBikeCadence>`);
  const avgWatts = intIn(stats.avgPower, 0, 65535);
  if (avgWatts !== null) parts.push(`<ns3:AvgWatts>${avgWatts}</ns3:AvgWatts>`);
  const maxWatts = intIn(stats.maxPower, 0, 65535);
  if (maxWatts !== null) parts.push(`<ns3:MaxWatts>${maxWatts}</ns3:MaxWatts>`);
  return parts.join('');
}

/** One `<Lap>` element in ActivityLap_t order; `trackpoints` are pre-rendered lines. */
function lapXml(stats, startMs, trackpoints) {
  const lines = [`      <Lap StartTime="${iso(startMs)}">`];
  const add = (tag, value) => lines.push(`        <${tag}>${value}</${tag}>`);
  add('TotalTimeSeconds', decimal(Math.max(0, stats.seconds), 1));
  add('DistanceMeters', decimal(Math.max(0, stats.distance), 1));
  if (stats.maxSpeed !== null && stats.maxSpeed >= 0) add('MaximumSpeed', decimal(stats.maxSpeed / 3.6, 3));
  add('Calories', Math.min(65535, Math.max(0, Math.round(stats.kcal))));
  const avgHr = intIn(stats.avgHr, 1, 255);
  if (avgHr !== null) add('AverageHeartRateBpm', `<Value>${avgHr}</Value>`);
  const maxHr = intIn(stats.maxHr, 1, 255);
  if (maxHr !== null) add('MaximumHeartRateBpm', `<Value>${maxHr}</Value>`);
  add('Intensity', 'Active');
  const cadence = intIn(stats.avgCadence, 0, 254);
  if (cadence !== null) add('Cadence', cadence);
  add('TriggerMethod', 'Manual');
  if (trackpoints.length) lines.push('        <Track>', trackpoints.join('\n'), '        </Track>');
  const lx = lapExtension(stats);
  if (lx) lines.push(`        <Extensions><ns3:LX>${lx}</ns3:LX></Extensions>`);
  lines.push('      </Lap>');
  return lines.join('\n');
}

/** Laps with trackpoints, one per non-empty ride lap. */
function streamLaps(ride, s, n) {
  const times = timeline(s.t);
  return lapRanges(ride, n).map(({ from, to }) => {
    const points = [];
    for (let i = from; i < to; i++) points.push(trackpointXml(s, i, ride.startedAt + times[i] * 1000));
    return lapXml(streamLapStats(s, from, to), ride.startedAt + times[from] * 1000, points);
  });
}

/** Activity notes: the estimated-power sentence (when it applies), then the rider's own notes. */
function activityNotes(ride) {
  const parts = [];
  if (ride.sources?.power === 'estimate') parts.push(ESTIMATED_POWER_NOTE);
  const own = typeof ride.notes === 'string' ? ride.notes.trim() : '';
  if (own) parts.push(own);
  return parts.join('\n');
}

/**
 * Garmin Training Center (TCX v2) file for one ride: `Activity Sport="Biking"`, one `Lap` per ride lap,
 * one `Trackpoint` per recorded second (Time = startedAt + t, DistanceMeters, HeartRateBpm, Cadence and
 * the TPX extension's Speed in m/s and Watts) and `Notes` with the estimated-power sentence.
 * Without streams the file holds a single lap built from `ride.summary`.
 * @param {RideLike} ride
 * @param {Streams|null} streams
 * @returns {string} UTF-8 XML text (starts with the XML declaration, no BOM)
 * @throws {TypeError} when ride.startedAt is not an epoch-ms number, or the record is not a ride (2.0, isRideExport)
 */
export function toTCX(ride, streams) {
  assertRide(ride, 'toTCX');
  const n = sampleCount(streams);
  const laps = n > 0
    ? streamLaps(ride, streams, n)
    : [lapXml(summaryLapStats(ride.summary), ride.startedAt, [])];
  const notes = activityNotes(ride);
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<TrainingCenterDatabase xmlns="${TCX_NS}" xmlns:ns3="${EXT_NS}" xmlns:xsi="${XSI_NS}"`
      + ` xsi:schemaLocation="${TCX_NS} ${TCX_XSD}">`,
    '  <Activities>',
    '    <Activity Sport="Biking">',
    `      <Id>${iso(ride.startedAt)}</Id>`,
    ...laps,
    ...(notes ? [`      <Notes>${escapeXml(notes)}</Notes>`] : []),
    '    </Activity>',
    '  </Activities>',
    '</TrainingCenterDatabase>',
    '',
  ].join('\n');
}

// ---- CSV ----------------------------------------------------------------------------------------

/** 1-based lap number of every sample. */
function lapNumbers(ride, n) {
  const out = new Array(n).fill(1);
  for (const { lap, from, to } of lapRanges(ride, n)) out.fill(lap, from, to);
  return out;
}

const cell = (v, digits) => (v === null ? '' : decimal(v, digits));

/** One CSV data row in CSV_COLUMNS order. */
function csvRow(s, i, timeMs, t, lap, source) {
  return [
    iso(timeMs), decimal(t, 1), lap,
    cell(at(s.power, i), 1), cell(at(s.cadence, i), 1), cell(at(s.speed, i), 2), cell(at(s.distance, i), 1),
    cell(at(s.hr, i), 0), cell(at(s.kcal, i), 2), cell(at(s.resistance, i), 1), source,
  ].map(csvField).join(',');
}

/**
 * Per-second CSV of a ride (RFC 4180, CRLF line ends, '.' decimals, empty field = no value).
 * Columns: see CSV_COLUMNS; `power_source` is 'estimate' or 'bike' (empty when unknown).
 * @param {RideLike} ride
 * @param {Streams|null} streams
 * @returns {string} header only when there are no streams
 * @throws {TypeError} when ride.startedAt is not an epoch-ms number, or the record is not a ride (2.0, isRideExport)
 */
export function toCSV(ride, streams) {
  assertRide(ride, 'toCSV');
  const lines = [CSV_COLUMNS.join(',')];
  const n = sampleCount(streams);
  if (n > 0) {
    const times = timeline(streams.t);
    const laps = lapNumbers(ride, n);
    const source = POWER_SOURCES.has(ride.sources?.power) ? ride.sources.power : '';
    for (let i = 0; i < n; i++) {
      lines.push(csvRow(streams, i, ride.startedAt + times[i] * 1000, times[i], laps[i], source));
    }
  }
  return lines.join('\r\n') + '\r\n';
}

// ---- backup -------------------------------------------------------------------------------------

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * The backup object (CONTRACT_CHANGES §6.2): `{ app: 'momentum', schema: 2, exportedAt, settings,
 * rides, streams }` with `streams` an object keyed by ride id; `rides` holds every kind of record. 2.0 (D33): plus
 * `library` (kv 'library' as stored) when there is one — additive at schema 2, so 1.5.0 restores the file and
 * ignores it; without a library the file has no `library` key at all. Weight control (D54): plus `weights` (kv
 * 'weights', the weight log) when it has an entry — additive the same way.
 * @param {{ settings?: object|null, rides?: object[], streams?: Map<string, Streams>|Record<string, Streams>,
 *   exportedAt?: number, library?: object|null, weights?: object|null, health?: Record<string, object|null>|null }} [parts]
 *   health (4.0, D59): the health trackers' logs by name; those with an entry go in, additive the same way
 */
export function buildBackup({ settings = null, rides = [], streams = {}, exportedAt = Date.now(),
  library = null, weights = null, health = null } = {}) {
  let map = {};
  if (streams instanceof Map) map = Object.fromEntries(streams);
  else if (isPlainObject(streams)) map = { ...streams };
  const logs = Object.entries(isPlainObject(health) ? health : {})
    .filter(([, rec]) => isPlainObject(rec) && Array.isArray(rec.entries) && rec.entries.length);
  return {
    app: BACKUP_APP,
    schema: BACKUP_SCHEMA,
    exportedAt: isNum(exportedAt) ? exportedAt : null,
    settings: isPlainObject(settings) ? settings : null,
    rides: Array.isArray(rides) ? rides : [],
    streams: map,
    ...(isPlainObject(library) ? { library } : {}),
    ...(isPlainObject(weights) && Array.isArray(weights.entries) && weights.entries.length ? { weights } : {}),
    ...(logs.length ? { health: Object.fromEntries(logs) } : {}),
  };
}

/**
 * Backup as compact JSON text — the body of the .json download, or of the .txt file handed to Web Share
 * (name it with backupFileName(date, 'txt'), type EXPORT_MIME.txt). Typed arrays become plain arrays.
 * @param {object} backup
 * @returns {string}
 */
export function toBackupText(backup) {
  return JSON.stringify(backup ?? null, (key, value) => (
    ArrayBuffer.isView(value) && !(value instanceof DataView) ? Array.from(value) : value
  ));
}

// ---- file names ---------------------------------------------------------------------------------

function toDate(v) {
  const d = v instanceof Date ? v : (isNum(v) ? new Date(v) : null);
  return d && Number.isFinite(d.getTime()) ? d : null;
}

const ymd = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

function cleanExt(ext, fallback) {
  return String(ext ?? '').toLowerCase().replace(/[^a-z0-9]/g, '') || fallback;
}

/**
 * URL- and file-system-safe slug: "Évening ride · 30'" → "evening-ride-30".
 * @param {unknown} text
 * @param {string} [fallback] returned when nothing usable is left
 * @param {number} [maxLength]
 */
export function slugify(text, fallback = 'ride', maxLength = 40) {
  const slug = String(text ?? '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLength)
    .replace(/-+$/, '');
  return slug || fallback;
}

/**
 * Backup file name in local time: `momentum-backup-YYYY-MM-DD.json` (ext 'txt' for Web Share).
 * @param {Date|number} date Date or epoch ms
 * @param {string} [ext]
 */
export function backupFileName(date, ext = 'json') {
  const d = toDate(date);
  const suffix = cleanExt(ext, 'json');
  return d ? `momentum-backup-${ymd(d)}.${suffix}` : `momentum-backup.${suffix}`;
}

/**
 * Ride file name in local time: `momentum-YYYY-MM-DD-HHmm-<slug of the name>.<ext>`.
 * @param {RideLike} ride
 * @param {string} ext 'tcx' | 'csv' | …
 */
export function rideFileName(ride, ext = 'txt') {
  const d = toDate(ride?.startedAt);
  const stamp = d ? `${ymd(d)}-${pad2(d.getHours())}${pad2(d.getMinutes())}` : 'undated';
  return `momentum-${stamp}-${slugify(ride?.name)}.${cleanExt(ext, 'txt')}`;
}

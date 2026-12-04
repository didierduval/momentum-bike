// Ride metrics — the single source of truth for numbers (pure, no DOM; runs in Node). Ride-level maths:
// summarize() with the research BRIEF §4 conventions and lead decision D6 (averages, GE 0.22), NP, best
// efforts, power curve, zones (labels + colour keys) with a hysteresis tracker, target bands, largest-remainder
// percentages, sliceStreams() and recomputeRide(). Re-exports power-model.js and insights.js, so callers import
// only this module. Summary note: `maxHr` is the ride's highest heart rate; the profile max HR used for the
// zones is `profileMaxHr` (the v1 contract listed `maxHr` twice).

import {
  estimatePower, kcalFromHr, kcalFromWork, virtualSpeedKmh, POWER_MODEL_ID,
} from './power-model.js';
import { BEST_WINDOWS, isDemoRide, rpeLoad } from './insights.js';
import { GRIP_CLEAN_VERSION, cleanGripHr, gripCleanLevel } from './grip-hr.js';
import { ageFromBirthYear, effectiveFtp, effectiveMaxHr, maxHrSource } from '../core/settings.js';
import { isRide } from '../core/activity.js';   // 2.0 (D32): recalculation and the grip clean-up touch rides only

export * from './power-model.js';
export * from './insights.js';

// ---- constants ---------------------------------------------------------------------------------------

const freezeAll = (list) => Object.freeze(list.map((o) => Object.freeze(o)));

/** Coggan power zones, lower-inclusive fraction of FTP (CONTRACT_CHANGES §4.1). */
export const POWER_ZONES = freezeAll([
  { zone: 1, lo: 0, name: 'Recovery', label: 'very easy' },
  { zone: 2, lo: 0.55, name: 'Endurance', label: 'all-day pace' },
  { zone: 3, lo: 0.75, name: 'Tempo', label: 'comfortably hard' },
  { zone: 4, lo: 0.90, name: 'Threshold', label: 'hard, steady breathing' },
  { zone: 5, lo: 1.05, name: 'VO2 max', label: 'very hard, minutes only' },
  { zone: 6, lo: 1.20, name: 'Anaerobic', label: 'brief, hard bursts' },
  { zone: 7, lo: 1.50, name: 'Sprint', label: 'all-out, seconds only' },
]);

/** Heart-rate zones, lower-inclusive fraction of max HR (or of the reserve with 'hrr'). */
export const HR_ZONES = freezeAll([
  { zone: 1, lo: 0, name: 'Very light', label: 'easy, relaxed' },
  { zone: 2, lo: 0.60, name: 'Light', label: 'easy, you can chat' },
  { zone: 3, lo: 0.70, name: 'Moderate', label: 'steady, short sentences' },
  { zone: 4, lo: 0.80, name: 'Hard', label: 'hard, only a few words' },
  { zone: 5, lo: 0.90, name: 'Maximum', label: 'all-out' },
]);

/** Target bands = the zone bounds (fraction of FTP); zones 6–7 are not targets. */
export const TARGET_BANDS = Object.freeze({
  1: Object.freeze([0, 0.55]), 2: Object.freeze([0.55, 0.75]), 3: Object.freeze([0.75, 0.90]),
  4: Object.freeze([0.90, 1.05]), 5: Object.freeze([1.05, 1.20]),
});

/** Power-curve durations stored in Summary.curve (only those ≤ the ride length). */
export const CURVE_DURATIONS = Object.freeze([1, 2, 3, 5, 8, 10, 15, 20, 30, 45, 60, 90, 120, 180, 300, 480, 600,
  900, 1200, 1800, 2700, 3600, 5400, 7200]);

/** Best heart-rate windows (Summary.best.hr). */
export const HR_BEST_WINDOWS = Object.freeze([60, 300, 1200]);

/** Columns of a Streams object. */
export const STREAM_KEYS = Object.freeze(['t', 'power', 'cadence', 'speed', 'hr', 'distance', 'kcal', 'resistance']);

/** EF and Pw:HR need this share of moving seconds with a valid HR; Pw:HR also ≥ 20 min moving (UX §6). */
export const HR_COVERAGE_MIN = 0.8;
export const DECOUPLING_MIN_SEC = 1200;

// ---- small helpers -----------------------------------------------------------------------------------

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const num = (v) => (isNum(v) ? v : null);
const posNum = (v) => (isNum(v) && v > 0 ? v : null);
const sum = (arr) => arr.reduce((a, v) => a + v, 0);
const mean = (arr) => (arr.length ? sum(arr) / arr.length : null);
const nonNull = (v) => v !== null;

/** fraction × ref as the correctly rounded decimal product (0.55 × 200 = 110, not 110.00000000000001). */
const scaled = (fraction, ref) => (Math.round(fraction * 1e6) * ref) / 1e6;

// ---- zones -------------------------------------------------------------------------------------------

function buildZones(defs, bound, prefix) {
  return defs.map((z, i) => ({
    zone: z.zone,
    name: z.name,
    label: z.label,
    min: i === 0 ? 0 : bound(z.lo),
    max: i + 1 < defs.length ? bound(defs[i + 1].lo) : Infinity,
    color: `--${prefix}z${z.zone}`, // CSS custom property, e.g. '--pz3'
    key: `${prefix}${z.zone}`, // data-zone attribute value, e.g. 'p3'
  }));
}

/**
 * Power zones in watts for an FTP: [{ zone, name, label, min, max, color, key }]; min inclusive, max exclusive
 * (Z1 min 0, Z7 max Infinity); color = CSS custom property ('--pz3'), key = data-zone value ('p3').
 * @param {number|null} ftp
 * @returns {object[]|null} null without a valid FTP
 */
export function powerZones(ftp) {
  const f = posNum(ftp);
  return f === null ? null : buildZones(POWER_ZONES, (lo) => scaled(lo, f), 'p');
}

/**
 * Heart-rate zones in bpm, same shape as powerZones (color '--hz3', key 'h3'). 'hrr' (Karvonen):
 * bound = rest + k × (max − rest); it needs a resting HR below max HR, else '% of max' is used.
 * @param {number|null} maxHr
 * @param {number|null} [restHr]
 * @param {'max'|'hrr'} [method='max']
 * @returns {object[]|null} null without a valid max HR
 */
export function hrZones(maxHr, restHr = null, method = 'max') {
  const max = posNum(maxHr);
  if (max === null) return null;
  const rest = posNum(restHr);
  const bound = method === 'hrr' && rest !== null && rest < max
    ? (lo) => rest + scaled(lo, max - rest)
    : (lo) => scaled(lo, max);
  return buildZones(HR_ZONES, bound, 'h');
}

function zoneIndex(value, zones) {
  if (!isNum(value) || !Array.isArray(zones) || !zones.length) return -1;
  for (let i = zones.length - 1; i > 0; i -= 1) if (value >= zones[i].min) return i;
  return 0;
}

/**
 * Zone number of a value (lower-inclusive bounds, raw value vs raw bound).
 * @param {number|null} value
 * @param {object[]|null} zones powerZones() / hrZones()
 * @returns {number|null}
 */
export function zoneOf(value, zones) {
  const i = zoneIndex(value, zones);
  return i < 0 ? null : zones[i].zone;
}

/**
 * Seconds per zone, one per non-null value (1 Hz samples).
 * @param {(number|null)[]} values
 * @param {object[]|null} zones
 * @returns {number[]|null} null without zones
 */
export function timeInZones(values, zones) {
  if (!Array.isArray(zones) || !zones.length) return null;
  const secs = zones.map(() => 0);
  for (const v of Array.isArray(values) ? values : []) {
    const i = zoneIndex(v, zones);
    if (i >= 0) secs[i] += 1;
  }
  return secs;
}

/**
 * Live-zone hysteresis (UX §7.12): the shown zone changes after `need` consecutive samples in the same new
 * zone, or at once when the value is more than marginRatio × ref beyond the edge of the shown zone.
 * A null value (or no zones) clears the shown zone. `state` is a plain object for snapshots.
 * @param {{ need?: number, marginRatio?: number, state?: { zone: number|null, pending: number|null, count: number } }} [opts]
 * @returns {{ update(value: number|null, zones: object[]|null, ref: number|null): number|null,
 *   readonly state: object, reset(): void, restore(state: object): void }}
 */
export function createZoneTracker({ need = 2, marginRatio = 0.02, state = null } = {}) {
  let zone = null;
  let pending = null;
  let count = 0;
  const set = (z, p = null, c = 0) => { zone = z; pending = p; count = c; return zone; };
  const restore = (s) => set(num(s?.zone), num(s?.pending), num(s?.count) ?? 0);
  if (state) restore(state);

  function beyondEdge(value, zones, ref) {
    const cur = zones.find((z) => z.zone === zone);
    const margin = posNum(ref) === null ? Infinity : marginRatio * ref;
    if (value >= cur.max) return value - cur.max > margin;
    return value < cur.min && cur.min - value > margin;
  }

  function update(value, zones, ref) {
    const raw = zoneOf(value, zones);
    if (raw === null) return set(null);
    if (zone === null || raw === zone || !zones.some((z) => z.zone === zone)) return set(raw);
    if (beyondEdge(value, zones, ref)) return set(raw);
    const c = raw === pending ? count + 1 : 1;
    return c >= need ? set(raw) : set(zone, raw, c);
  }

  return {
    update,
    get state() { return { zone, pending, count }; },
    reset() { set(null); },
    restore,
  };
}

/**
 * Target band in watts for zone 1–5 (TARGET_BANDS × FTP); Z1 low = 0. On target = [lowW, highW).
 * @param {number} zone
 * @param {number|null} ftp
 * @returns {{ lowW: number, highW: number, midW: number } | null}
 */
export function targetBand(zone, ftp) {
  const band = TARGET_BANDS[zone];
  const f = posNum(ftp);
  if (!band || f === null) return null;
  const lowW = scaled(band[0], f);
  const highW = scaled(band[1], f);
  return { lowW, highW, midW: (lowW + highW) / 2 };
}

/**
 * 2.11.0: the target band of a heart-rate zone ride, in bpm: the zone's bounds from hrZones() (Z1 low 0, Z5 high
 * Infinity). On target = [lowBpm, highBpm).
 * @param {number} zone 1–5
 * @param {object[]|null} zones hrZones()
 * @returns {{ by: 'hr', lowBpm: number, highBpm: number } | null}
 */
export function hrTargetBand(zone, zones) {
  const z = Array.isArray(zones) ? zones.find((x) => x.zone === zone) : null;
  return z ? { by: 'hr', lowBpm: z.min, highBpm: z.max } : null;
}

/**
 * Integer percentages that sum to exactly 100 (largest-remainder method; ties go to the earlier item).
 * All zeros (or no positive values) → all zeros.
 * @param {(number|null)[]} values e.g. seconds per zone
 * @returns {number[]}
 */
export function largestRemainder(values) {
  const v = (Array.isArray(values) ? values : []).map((x) => posNum(x) ?? 0);
  const total = sum(v);
  if (total <= 0) return v.map(() => 0);
  // Remainders as x·100 − floor·total: exact for whole seconds, so equal remainders really tie (x / total × 100
  // rounds 74/136 and 40/136 differently and gave the extra point to the later item).
  const out = v.map((x) => Math.floor((x * 100) / total));
  const order = v.map((x, i) => [x * 100 - out[i] * total, i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  const left = 100 - sum(out);
  for (let k = 0; k < left; k += 1) out[order[k][1]] += 1;
  return out;
}

// ---- power series ------------------------------------------------------------------------------------

/**
 * Normalized Power: 30-sample rolling mean, mean of 4th powers, 4th root (BRIEF §4.5). Nulls count as 0.
 * @param {(number|null)[]} power 1 Hz active samples
 * @returns {number|null} null with fewer than 30 samples or no power at all
 */
export function normalizedPower(power) {
  if (!Array.isArray(power) || power.length < 30 || !power.some(isNum)) return null;
  return npRange(zeroFilled(power), 0, power.length);
}

/** Power with nulls and negatives as 0 (the NP and mean-maximal convention), as a Float64Array. */
function zeroFilled(values) {
  const out = new Float64Array(values.length);
  for (let i = 0; i < values.length; i += 1) out[i] = isNum(values[i]) ? Math.max(0, values[i]) : 0;
  return out;
}

/** NP of samples [from, to) of a zeroFilled() array (running 30-sample sum); null below 30 samples. */
function npRange(p, from, to) {
  if (to - from < 30) return null;
  let win = 0;
  for (let i = from; i < from + 30; i += 1) win += p[i];
  let total = (win / 30) ** 4;
  for (let j = from + 30; j < to; j += 1) {
    win += p[j] - p[j - 30];
    total += (win / 30) ** 4;
  }
  return (total / (to - from - 29)) ** 0.25;
}

/** Prefix sums (nulls as 0) and, for windows that need every sample valid, prefix counts of valid samples. */
function prefixSums(values, withValid = false) {
  const n = values.length;
  const sums = new Float64Array(n + 1);
  const valid = withValid ? new Uint32Array(n + 1) : null;
  for (let i = 0; i < n; i += 1) {
    const ok = isNum(values[i]);
    sums[i + 1] = sums[i] + (ok ? values[i] : 0);
    if (valid) valid[i + 1] = valid[i] + (ok ? 1 : 0);
  }
  return { sums, valid, n };
}

/** A window (whole seconds) that fits in n samples; fractional windows would index between the sums (NaN). */
const fitsWindow = (w, n) => Number.isInteger(w) && w >= 1 && w <= n;

function bestMean({ sums, valid, n }, w, requireValid) {
  let best = -Infinity;
  for (let i = 0; i + w <= n; i += 1) {
    if (requireValid && valid[i + w] - valid[i] < w) continue;
    const m = (sums[i + w] - sums[i]) / w;
    if (m > best) best = m;
  }
  return best === -Infinity ? null : best;
}

/**
 * Highest mean over any `w` consecutive samples, per window (mean-maximal values).
 * @param {(number|null)[]} values
 * @param {number[]} [windows=BEST_WINDOWS] whole seconds
 * @param {{ requireValid?: boolean }} [opts] false: nulls count as 0 (power); true: windows need every
 *   sample valid (heart rate)
 * @returns {{ [sec: number]: number|null }} null when the data is shorter than the window
 */
export function bestEfforts(values, windows = BEST_WINDOWS, { requireValid = false } = {}) {
  const vals = Array.isArray(values) ? values : [];
  const ps = vals.some(isNum) ? prefixSums(vals, requireValid) : null;
  const out = {};
  for (const w of Array.isArray(windows) ? windows : BEST_WINDOWS) {
    out[w] = ps && fitsWindow(w, ps.n) ? bestMean(ps, w, requireValid) : null;
  }
  return out;
}

/**
 * Power curve (mean-maximal power) at log-spaced durations ≤ the data length. Nulls count as 0.
 * @param {(number|null)[]} power
 * @param {number[]} [durations=CURVE_DURATIONS] whole seconds
 * @returns {{ sec: number, watts: number }[]} [] without power
 */
export function powerCurve(power, durations = CURVE_DURATIONS) {
  const vals = Array.isArray(power) ? power : [];
  if (!vals.some(isNum)) return [];
  const ps = prefixSums(zeroFilled(vals));
  const list = Array.isArray(durations) ? durations : CURVE_DURATIONS;
  return list.filter((d) => fitsWindow(d, ps.n)).map((sec) => ({ sec, watts: bestMean(ps, sec, false) }));
}

/**
 * Mean of the last `n` non-null values (e.g. 3-s and 30-s power).
 * @param {(number|null)[]} values
 * @param {number} [n=3]
 * @returns {number|null}
 */
export function trailingMean(values, n = 3) {
  if (!Array.isArray(values) || !(n >= 1)) return null;
  return mean(values.slice(-Math.floor(n)).filter(isNum));
}

// ---- streams -----------------------------------------------------------------------------------------

/** Validity gates of the value columns (D5): failing values read null, negative power reads 0. */
const GATES = {
  power: (v) => (isNum(v) && v <= 2000 ? Math.max(0, v) : null),
  cadence: (v) => (isNum(v) && v >= 0 && v <= 200 ? v : null),
  speed: (v) => (isNum(v) && v >= 0 && v <= 80 ? v : null),
  hr: (v) => (isNum(v) && v >= 30 && v <= 240 ? v : null),
  resistance: num,
};

/** Number of samples: the `t` column, else the longest column. */
function streamLength(streams) {
  if (Array.isArray(streams?.t) && streams.t.length) return streams.t.length;
  return Math.max(0, ...STREAM_KEYS.map((k) => (Array.isArray(streams?.[k]) ? streams[k].length : 0)));
}

/** First finite value among the first `n` entries of a column, or null. */
function firstNumIn(col, n) {
  if (!Array.isArray(col)) return null;
  for (let i = 0; i < Math.min(n, col.length); i += 1) if (isNum(col[i])) return col[i];
  return null;
}

/** Last finite value among the first `n` entries of a column, or null. */
function lastNumIn(col, n) {
  if (!Array.isArray(col)) return null;
  for (let i = Math.min(n, col.length) - 1; i >= 0; i -= 1) if (isNum(col[i])) return col[i];
  return null;
}

/**
 * Gated value columns (n entries each) plus what summarize() needs from the other columns: first / last `t`
 * and the last cumulative distance / kcal. Kept to one pass per column: summarize() runs every second.
 */
function readStreams(streams) {
  const n = streamLength(streams);
  const s = { n };
  for (const [key, gate] of Object.entries(GATES)) {
    const src = Array.isArray(streams?.[key]) ? streams[key] : [];
    const col = [];
    for (let i = 0; i < n; i += 1) col.push(gate(src[i]));
    s[key] = col;
  }
  s.tFirst = firstNumIn(streams?.t, n);
  s.tLast = lastNumIn(streams?.t, n);
  s.lastDistance = lastNumIn(streams?.distance, n);
  s.lastKcal = lastNumIn(streams?.kcal, n);
  return s;
}

/**
 * Samples [start, end) of a Streams object (end null = to the end); cumulative distance / kcal are rebased so
 * the slice starts at 0 — summarize(sliceStreams(streams, lap.startIdx, lap.endIdx), profile) gives a lap.
 * @param {object} streams
 * @param {number} [start=0]
 * @param {number|null} [end=null] exclusive
 * @returns {object} Streams
 */
export function sliceStreams(streams, start = 0, end = null) {
  const n = streamLength(streams);
  const a = Math.min(n, Math.max(0, Math.floor(num(start) ?? 0)));
  const b = isNum(end) ? Math.min(n, Math.max(a, Math.floor(end))) : n;
  const out = {};
  for (const [key, col] of Object.entries(streams ?? {})) if (Array.isArray(col)) out[key] = col.slice(a, b);
  for (const key of ['distance', 'kcal']) {
    const base = lastNumIn(streams?.[key], a);
    if (base !== null && out[key]) out[key] = out[key].map((v) => (isNum(v) ? v - base : v));
  }
  return out;
}

/** Moving samples as a 0/1 mask + count: cadence ≥ 1 rpm (D6); without any cadence power ≥ 1 W, then speed. */
function movingMask(s) {
  const by = s.cadence.some(nonNull) ? s.cadence : s.power.some(nonNull) ? s.power : s.speed;
  const mask = new Uint8Array(s.n);
  let count = 0;
  for (let i = 0; i < s.n; i += 1) {
    if (by[i] !== null && by[i] >= 1) {
      mask[i] = 1;
      count += 1;
    }
  }
  return { mask, count };
}

// ---- summary blocks ----------------------------------------------------------------------------------

/** One pass over a gated column: count / sum / max of the non-null values, count / sum of those > 0. */
function colStats(col) {
  let count = 0;
  let total = 0;
  let max = null;
  let posCount = 0;
  let posTotal = 0;
  for (const v of col) {
    if (v === null) continue;
    count += 1;
    total += v;
    if (max === null || v > max) max = v;
    if (v > 0) {
      posCount += 1;
      posTotal += v;
    }
  }
  return { count, total, max, posCount, posTotal };
}

const avgOf = (count, total) => (count ? total / count : null);

/** Seconds per zone over the moving samples that have a value (secs null without zones) and their count. */
function movingZoneSecs(values, mask, zones) {
  const secs = zones ? zones.map(() => 0) : null;
  let count = 0;
  for (let i = 0; i < values.length; i += 1) {
    if (!mask[i] || values[i] === null) continue;
    count += 1;
    if (secs) secs[zoneIndex(values[i], zones)] += 1;
  }
  return { secs, count };
}

/** Memoised mean-maximal power per window over one set of prefix sums (curve and best efforts share it). */
function meanMaxima(ps) {
  const cache = new Map();
  return (w) => {
    if (!cache.has(w)) cache.set(w, bestMean(ps, w, false));
    return cache.get(w);
  };
}

function readProfile(p) {
  const ftp = posNum(p?.ftp);
  const maxHr = posNum(p?.maxHr);
  const restHr = posNum(p?.restHr);
  const source = p?.maxHrSource;
  return {
    ftp,
    ftpProvisional: ftp !== null && p?.ftpProvisional === true,
    weightKg: posNum(p?.weightKg),
    maxHr,
    restHr,
    // Same rule as hrZones(): the reserve needs a resting HR below max HR, else the zones are % of max.
    hrZoneMethod: p?.hrZoneMethod === 'hrr' && restHr !== null && (maxHr === null || restHr < maxHr) ? 'hrr' : 'max',
    maxHrSource: maxHr !== null && (source === 'user' || source === 'age') ? source : null,
  };
}

function timeBlock(s, extras) {
  const fromT = s.tFirst !== null ? Math.max(s.n, s.tLast - s.tFirst + 1) : s.n;
  const elapsedSec = isNum(extras?.elapsedSec) && extras.elapsedSec >= 0 ? extras.elapsedSec : fromT;
  const pausedSec = isNum(extras?.pausedSec) ? Math.max(0, extras.pausedSec) : Math.max(0, elapsedSec - s.n);
  return { elapsedSec, pausedSec };
}

const NO_POWER = {
  p0: null, kj: null, avgPower: null, maxPower: null, np: null, intensity: null, tss: null, vi: null, avgWkg: null,
  powerZoneSecs: null, curve: null,
};

function powerBlock(s, moving, prof) {
  const st = colStats(s.power);
  if (!st.count) return { ...NO_POWER, bestPower: bestEfforts([], BEST_WINDOWS) };
  const p0 = zeroFilled(s.power);
  const avgPower = st.total / st.count;
  const np = npRange(p0, 0, s.n);
  const intensity = np !== null && prof.ftp !== null ? np / prof.ftp : null;
  const mmp = meanMaxima(prefixSums(p0));
  return {
    p0, // internal: zero-filled power for the Pw:HR halves (not part of the Summary)
    kj: st.total / 1000,
    avgPower,
    maxPower: st.max,
    np,
    intensity,
    tss: intensity === null ? null : 100 * (s.n / 3600) * intensity ** 2,
    vi: np !== null && avgPower > 0 ? np / avgPower : null,
    avgWkg: prof.weightKg === null ? null : avgPower / prof.weightKg,
    powerZoneSecs: movingZoneSecs(s.power, moving.mask, powerZones(prof.ftp)).secs,
    curve: CURVE_DURATIONS.filter((d) => d <= s.n).map((sec) => ({ sec, watts: mmp(sec) })),
    bestPower: Object.fromEntries(BEST_WINDOWS.map((w) => [w, w <= s.n ? mmp(w) : null])),
  };
}

function hrBlock(s, moving, prof) {
  const st = colStats(s.hr);
  const zoned = movingZoneSecs(s.hr, moving.mask, hrZones(prof.maxHr, prof.restHr, prof.hrZoneMethod));
  return {
    avgHr: avgOf(st.count, st.total),
    maxHr: st.max,
    hrCoverage: moving.count > 0 ? zoned.count / moving.count : null,
    hrZoneSecs: zoned.secs && zoned.count ? zoned.secs : null,
    bestHr: bestEfforts(s.hr, HR_BEST_WINDOWS, { requireValid: true }),
  };
}

function halfEf(p0, hr, from, to) {
  const np = npRange(p0, from, to);
  let count = 0;
  let total = 0;
  for (let i = from; i < to; i += 1) {
    if (hr[i] === null) continue;
    count += 1;
    total += hr[i];
  }
  const avgHr = avgOf(count, total);
  return np !== null && np > 0 && avgHr !== null ? np / avgHr : null;
}

/** Pw:HR: (EF₁ − EF₂) ÷ EF₁ × 100 over the two halves of the samples (each half's own NP). */
function decouplingPct(s, p0) {
  if (!p0) return null;
  const half = Math.floor(s.n / 2);
  const ef1 = halfEf(p0, s.hr, 0, half);
  const ef2 = halfEf(p0, s.hr, half, s.n);
  return ef1 !== null && ef2 !== null ? ((ef1 - ef2) / ef1) * 100 : null;
}

function efficiencyBlock(s, pw, hr, movingSec) {
  const covered = hr.hrCoverage !== null && hr.hrCoverage >= HR_COVERAGE_MIN;
  return {
    ef: covered && pw.np !== null && hr.avgHr !== null ? pw.np / hr.avgHr : null,
    decoupling: covered && movingSec >= DECOUPLING_MIN_SEC ? decouplingPct(s, pw.p0) : null,
  };
}

function cadenceBlock(s) {
  const st = colStats(s.cadence);
  return {
    avgCadence: avgOf(st.posCount, st.posTotal),
    maxCadence: st.max,
    revolutions: st.count ? st.total / 60 : null,
  };
}

function distanceBlock(s, movingSec) {
  const st = colStats(s.speed);
  const last = s.lastDistance;
  const distanceM = st.count || (last ?? 0) > 0 ? Math.max(0, last ?? 0) : null;
  return {
    distanceM,
    avgSpeed: distanceM !== null && movingSec > 0 ? (distanceM / movingSec) * 3.6 : null,
    maxSpeed: st.max,
  };
}

/** Last cumulative kcal; a 0 with neither power nor heart rate means "no calorie source" → null. */
function kcalTotal(s, hasPower, hasHr) {
  const last = s.lastKcal;
  if (last === null) return null;
  return last > 0 || hasPower || hasHr ? Math.max(0, last) : null;
}

function levelBlock(s, moving) {
  const levelSecs = {};
  let count = 0;
  let total = 0;
  let max = null;
  for (let i = 0; i < s.n; i += 1) {
    const v = s.resistance[i];
    if (!moving.mask[i] || v === null) continue;
    levelSecs[v] = (levelSecs[v] ?? 0) + 1;
    count += 1;
    total += v;
    if (max === null || v > max) max = v;
  }
  if (!count) return { avgLevel: null, maxLevel: null, levelSecs: null };
  return { avgLevel: total / count, maxLevel: max, levelSecs };
}

/**
 * Ride (or lap) summary from 1 Hz streams — all numbers or null, unrounded (round at display, D6).
 * Conventions (BRIEF §4, D6): moving = cadence ≥ 1 rpm; avg power includes zeros; avg cadence and HR exclude
 * zeros / nulls; avg speed = distance ÷ moving time; kJ = Σ max(0, P) ÷ 1000; kcal = last streams.kcal;
 * NP null below 30 samples; TSS = 100 × (active s ÷ 3600) × IF²; zones count moving seconds (HR: with a
 * valid HR); EF needs ≥ 80 % HR coverage, Pw:HR also ≥ 20 min moving. O(n) with one pass per column plus one
 * per curve duration, so it can run every second on a 3-hour ride (10 800 samples).
 * @param {object} streams Streams (ARCHITECTURE §6)
 * @param {{ ftp?: number|null, ftpProvisional?: boolean, weightKg?: number|null, maxHr?: number|null,
 *   restHr?: number|null, hrZoneMethod?: 'max'|'hrr', maxHrSource?: 'user'|'age'|null }} [profile]
 *   the ride's frozen values: ftp is used as given (resolve the provisional FTP first, D1), maxHr is the
 *   effective max HR
 * @param {{ elapsedSec?: number, pausedSec?: number, onTargetSec?: number, rpe?: number|null }} [extras]
 *   wall-clock values the recorder knows (elapsed defaults to the span of `t`, paused to elapsed − samples)
 * @returns {object} Summary
 */
export function summarize(streams, profile = {}, extras = {}) {
  const s = readStreams(streams);
  const prof = readProfile(profile);
  const moving = movingMask(s);
  const movingSec = moving.count;
  const time = timeBlock(s, extras);
  const pw = powerBlock(s, moving, prof);
  const hr = hrBlock(s, moving, prof);
  const eff = efficiencyBlock(s, pw, hr, movingSec);
  const cad = cadenceBlock(s);
  const dist = distanceBlock(s, movingSec);
  const lvl = levelBlock(s, moving);
  const load = pw.tss ?? rpeLoad(num(extras?.rpe), movingSec);
  return {
    elapsedSec: time.elapsedSec,
    movingSec,
    activeSec: s.n,
    pausedSec: time.pausedSec,
    distanceM: dist.distanceM,
    kcal: kcalTotal(s, pw.avgPower !== null, hr.avgHr !== null),
    kj: pw.kj,
    avgPower: pw.avgPower,
    maxPower: pw.maxPower,
    np: pw.np,
    intensity: pw.intensity,
    tss: pw.tss,
    vi: pw.vi,
    avgWkg: pw.avgWkg,
    ef: eff.ef,
    decoupling: eff.decoupling,
    avgCadence: cad.avgCadence,
    maxCadence: cad.maxCadence,
    revolutions: cad.revolutions,
    strokes: cad.revolutions,
    avgSpeed: dist.avgSpeed,
    maxSpeed: dist.maxSpeed,
    avgHr: hr.avgHr,
    maxHr: hr.maxHr,
    hrCoverage: hr.hrCoverage,
    avgResistance: lvl.avgLevel,
    maxResistance: lvl.maxLevel,
    avgLevel: lvl.avgLevel,
    maxLevel: lvl.maxLevel,
    levelSecs: lvl.levelSecs,
    powerZoneSecs: pw.powerZoneSecs,
    hrZoneSecs: hr.hrZoneSecs,
    best: { power: pw.bestPower, hr: hr.bestHr },
    curve: pw.curve,
    onTargetSec: num(extras?.onTargetSec),
    load,
    loadSource: pw.tss !== null ? 'power' : load !== null ? 'rpe' : null,
    ftp: prof.ftp,
    ftpProvisional: prof.ftpProvisional,
    weightKg: prof.weightKg,
    profileMaxHr: prof.maxHr,
    profileRestHr: prof.restHr,
    hrZoneMethod: prof.hrZoneMethod,
    maxHrSource: prof.maxHrSource,
  };
}

// ---- recompute -----------------------------------------------------------------------------------------

/**
 * Current profile for a ride via the settings helpers (single source of truth): FTP per D1 (provisional when
 * unset), max HR = the user's, else Tanaka with the age in the ride's year.
 */
function profileFromSettings(settings, startedAt) {
  const p = settings?.profile ?? {};
  const year = isNum(startedAt) ? new Date(startedAt).getFullYear() : undefined;
  const ftp = effectiveFtp(p);
  return {
    ftp: ftp?.watts ?? null,
    ftpProvisional: ftp?.provisional === true,
    weightKg: posNum(p.weightKg),
    maxHr: effectiveMaxHr(p, year),
    restHr: posNum(p.restHr),
    hrZoneMethod: p.hrZoneMethod,
    maxHrSource: maxHrSource(p, year),
    age: ageFromBirthYear(p.birthYear, year),
    sex: p.sex ?? null,
    heightCm: posNum(p.heightCm),
  };
}

function kcalColumn(power, hr, kcalSource, prof) {
  let total = 0;
  return power.map((p, i) => {
    const fromHr = kcalSource === 'hr'
      ? kcalFromHr({ hr: num(hr?.[i]), weightKg: prof.weightKg, age: prof.age, sex: prof.sex, heightCm: prof.heightCm })
      : null;
    total += fromHr ?? kcalFromWork(Math.max(0, p ?? 0) / 1000);
    return total;
  });
}

function virtualColumns(power, prof) {
  const massKg = (prof.weightKg ?? 75) + 9;
  const speed = power.map((p) => virtualSpeedKmh(p, { massKg }));
  let dist = 0;
  return { speed, distance: speed.map((v) => (dist += (v ?? 0) / 3.6)) };
}

/** Re-estimates power from cadence × level (the ride's own level scale) and what derives from it. */
function reestimate(ride, streams, calibrationPct, prof) {
  const n = streamLength(streams);
  const levels = posNum(ride?.levels) ?? 16;
  let level = null;
  const power = Array.from({ length: n }, (_, i) => {
    if (isNum(streams?.resistance?.[i])) level = streams.resistance[i];
    return estimatePower(num(streams?.cadence?.[i]), level, { levels, calibrationPct });
  });
  const next = { ...streams, power };
  const kcalSource = ride?.sources?.kcal;
  if (kcalSource === 'power' || kcalSource === 'hr') next.kcal = kcalColumn(power, streams?.hr, kcalSource, prof);
  if (ride?.sources?.speed === 'virtual') Object.assign(next, virtualColumns(power, prof));
  return next;
}

/**
 * "Recalculate with current settings" (CONTRACT_CHANGES §4.5): estimated-power rides get streams.power
 * re-estimated from cadence + level with the current calibration and the ride's own `levels` (kcal from
 * power / HR and virtual speed / distance follow); then the ride and lap summaries are recomputed with the
 * current FTP (provisional per D1), weight and max HR. Wall-clock fields (elapsed, paused, on-target) are kept;
 * achievements are unchanged. Inputs are not mutated. 2.0 (D32): any record that is not a ride — a workout, whose
 * summary comes from its sets, or a newer app's kind — comes back unchanged (the same objects).
 * @param {object} ride
 * @param {object} streams
 * @param {object} settings
 * @returns {{ ride: object, streams: object }}
 */
export function recomputeRide(ride, streams, settings) {
  if (!isRide(ride)) return { ride, streams };
  const prof = profileFromSettings(settings, ride?.startedAt);
  const estimate = ride?.sources?.power === 'estimate';
  const cal = posNum(settings?.bike?.powerCalibration) ?? 100;
  const next = estimate ? reestimate(ride, streams, cal, prof) : streams;
  const keep = (sm) => ({ elapsedSec: sm?.elapsedSec, pausedSec: sm?.pausedSec, onTargetSec: sm?.onTargetSec });
  const summary = summarize(next, prof, { ...keep(ride?.summary), rpe: ride?.rpe });
  const laps = Array.isArray(ride?.laps)
    ? ride.laps.map((lap) => ({
      ...lap,
      summary: summarize(sliceStreams(next, lap.startIdx, lap.endIdx), prof, keep(lap.summary)),
    }))
    : ride?.laps;
  const out = { ...ride, summary, laps };
  if (estimate) {
    out.calibrationPct = cal;
    out.powerModel = POWER_MODEL_ID;
  }
  return { ride: out, streams: next };
}

/**
 * 1.2 (UX §7.22, ARCHITECTURE §10 D19): a saved grip-heart-rate ride without the console's count-up. Each contact's
 * warm-up seconds lose their value (cleanGripHr), then only the heart-rate figures of the ride and its laps are
 * worked out again, with the profile the ride was saved with: power, distance, kcal, load and the rest stay as
 * saved. Once per version of the rules: the ride AND its streams record carry gripHrClean afterwards (cleaning twice
 * with the same rules could take real values at the start of a contact for a warm-up; a writer working from an older
 * copy of the ride — Recalculate all — keeps the streams mark). 2.10.6: the mark is GRIP_CLEAN_VERSION (2); a ride
 * cleaned or recorded with 1.2's rules (true) is cleaned once more with the new ones. Null for rides that need
 * nothing: either record marked with this version (every ride recorded since 2.10.6), another heart-rate source, demo
 * rides, no heart-rate stream, any other kind of record (2.0: grips are on the bike). Inputs are not mutated.
 * @param {object} ride
 * @param {object} streams
 * @returns {{ ride: object, streams: object, removed: number }|null}
 */
export function cleanRideGripHr(ride, streams) {
  if (!needsGripClean(ride)) return null;
  if (!Array.isArray(streams?.hr) || gripCleanLevel(streams.gripHrClean) >= GRIP_CLEAN_VERSION) return null;
  const { hr, removed } = cleanGripHr(streams.hr, streams.t);
  const next = { ...streams, hr, gripHrClean: GRIP_CLEAN_VERSION };
  const sm = ride.summary ?? {};
  const prof = {
    ftp: sm.ftp, ftpProvisional: sm.ftpProvisional, weightKg: sm.weightKg, maxHr: sm.profileMaxHr,
    restHr: sm.profileRestHr, hrZoneMethod: sm.hrZoneMethod, maxHrSource: sm.maxHrSource,
  };
  const keep = (s) => ({ elapsedSec: s?.elapsedSec, pausedSec: s?.pausedSec, onTargetSec: s?.onTargetSec });
  const withHr = (old, fresh) => ({
    ...old,
    avgHr: fresh.avgHr, maxHr: fresh.maxHr, hrCoverage: fresh.hrCoverage, hrZoneSecs: fresh.hrZoneSecs,
    ef: fresh.ef, decoupling: fresh.decoupling, best: { ...old?.best, hr: fresh.best.hr },
  });
  const summary = withHr(sm, summarize(next, prof, { ...keep(sm), rpe: ride.rpe }));
  const laps = Array.isArray(ride.laps)
    ? ride.laps.map((lap) => (lap?.summary ? {
      ...lap,
      summary: withHr(lap.summary, summarize(sliceStreams(next, lap.startIdx, lap.endIdx), prof, keep(lap.summary))),
    } : lap))
    : ride.laps;
  return { ride: { ...ride, summary, laps, gripHrClean: GRIP_CLEAN_VERSION }, streams: next, removed };
}

/** A saved grip-heart-rate ride (not a demo) whose mark is older than these rules (D19). */
function needsGripClean(ride) {
  return isRide(ride) && gripCleanLevel(ride.gripHrClean) < GRIP_CLEAN_VERSION && ride.sources?.hr === 'grips'
    && !isDemoRide(ride);
}

/**
 * 1.2 (D19): cleanRideGripHr over every saved ride of `db`. Each ride is re-read and written in one transaction
 * (`db.rides.rewrite`), so an edit, a delete or a restore that lands meanwhile is never undone. A ride that fails
 * is skipped (`onError`), `stop()` ends the run early (a window that lost the one-window lock). Rides only (2.0):
 * every other kind of record is skipped without a transaction.
 * @param {{ rides: { list: Function, rewrite: Function } }} db
 * @param {{ stop?: () => boolean, onError?: (err: unknown, id: string) => void }} [opts]
 * @returns {Promise<number>} rides cleaned
 */
export async function cleanSavedGripRides(db, { stop = () => false, onError = () => {} } = {}) {
  let count = 0;
  for (const ride of await db.rides.list()) {
    if (stop()) break;
    if (!needsGripClean(ride)) continue;
    try {
      if (await db.rides.rewrite(ride.id, (fresh, streams) => cleanRideGripHr(fresh, streams))) count += 1;
    } catch (err) {
      onError(err, ride.id);
    }
  }
  return count;
}

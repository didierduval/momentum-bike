// 2.14.0 averages on tap (UX §7.55): a tap on a power, heart-rate, cadence or speed tile — or the hero — cycles what
// it shows: now · the last 30 s · this lap · the last lap · the whole ride. Time, distance, calories and the knob
// level have nothing to average and stay as they are. Each tile keeps its choice (ride-live.js stores it per slot and
// metric). Pure: no DOM, no clock; the view formats the value with its usual tileValue() / heroValue().

import { isNum } from '../core/format.js';

/** The cycle, in tap order (the last one goes back to the first). */
export const TILE_MODES = Object.freeze(['now', 'avg30', 'lap', 'lastLap', 'ride']);

/** Seconds of the "last 30 s" average: the last 30 recorded samples. */
export const AVG_WINDOW_SEC = 30;

const FAMILY = Object.freeze({
  power: 'power', avgPower: 'power', heartRate: 'hr', avgHeartRate: 'hr',
  cadence: 'cadence', avgCadence: 'cadence', speed: 'speed', avgSpeed: 'speed',
});
// the LiveStats field each tile metric reads (tileValue / heroValue)
const FIELD = Object.freeze({
  power: 'power3s', avgPower: 'avgPower', heartRate: 'heartRate', avgHeartRate: 'avgHr',
  cadence: 'cadence', avgCadence: 'avgCadence', speed: 'speed', avgSpeed: 'avgSpeed',
});
const STREAM = Object.freeze({ power: 'power', hr: 'hr', cadence: 'cadence', speed: 'speed' });
const AVG = Object.freeze({ power: 'avgPower', hr: 'avgHr', cadence: 'avgCadence', speed: 'avgSpeed' });
const num = (v) => (isNum(v) ? v : null);

/**
 * What a tile's metric averages: 'power' | 'hr' | 'cadence' | 'speed', or null (nothing to average: time, distance,
 * calories, the knob level).
 * @param {string} metric slot metric
 */
export function tileFamily(metric) {
  return FAMILY[metric] ?? null;
}

/** The mode a tile shows before any tap: the whole ride for an "avg" tile, else now. */
export function homeMode(metric) {
  return typeof metric === 'string' && metric.startsWith('avg') ? 'ride' : 'now';
}

/** The next mode of the cycle (an unknown one starts over at "now"). */
export function nextMode(mode) {
  return TILE_MODES[(TILE_MODES.indexOf(mode) + 1) % TILE_MODES.length];
}

/**
 * 3.14 (UX §7.55): the string key naming what a tile of `metric` shows in `mode` — one name that reads right on its
 * own, never "Avg speed (Now)": Speed · Avg speed 30 s · Lap avg speed · Last lap avg speed · Avg speed. Null for a
 * tile that does not average or a mode that is not one.
 * @param {string} metric slot metric
 * @param {string} mode
 * @returns {string|null}
 */
export function modeNameKey(metric, mode) {
  const fam = tileFamily(metric);
  return fam && TILE_MODES.includes(mode) ? `tile.mm.${fam}.${mode}` : null;
}

/** A stored mode as the tile may use it: a known mode for a tile that averages, else its home mode. */
export function cleanMode(metric, mode) {
  return tileFamily(metric) && TILE_MODES.includes(mode) ? mode : homeMode(metric);
}

/**
 * Mean of the last `sec` recorded samples of a stream, missing values skipped (a heart rate while the grips are let
 * go); null without any value. Zeros count: freewheeling seconds lower the 30-s power.
 * @param {ArrayLike<number|null>|null|undefined} stream
 * @param {number} [sec]
 * @returns {number|null}
 */
export function lastMean(stream, sec = AVG_WINDOW_SEC) {
  if (!stream || typeof stream.length !== 'number') return null;
  let sum = 0;
  let n = 0;
  for (let i = Math.max(0, stream.length - sec); i < stream.length; i += 1) {
    const v = stream[i];
    if (isNum(v)) {
      sum += v;
      n += 1;
    }
  }
  return n ? sum / n : null;
}

/**
 * The value a tile of `metric` shows in `mode`: now (3-s power, the heart rate, cadence, speed), the mean of the last
 * 30 recorded seconds, this lap's or the last lap's average, the whole ride's average. Null when there is none yet
 * (no last lap, no heart rate).
 * @param {string} metric slot metric
 * @param {string} mode one of TILE_MODES
 * @param {object|null} st LiveStats (lap, prevLap, avgPower …)
 * @param {object|null} streams the recorder's streams (power, hr, cadence, speed)
 * @returns {number|null}
 */
export function modeValue(metric, mode, st, streams) {
  const fam = tileFamily(metric);
  const s = st ?? {};
  if (!fam) return null;
  switch (mode) {
    case 'now':
      if (fam === 'power') return num(s.power3s) ?? num(s.power);
      return num(s[fam === 'hr' ? 'heartRate' : fam]);
    case 'avg30': return lastMean(streams?.[STREAM[fam]]);
    case 'lap': return num(s.lap?.[AVG[fam]]);
    case 'lastLap': return num(s.prevLap?.[AVG[fam]]);
    case 'ride': return num(s[AVG[fam]]);
    default: return null;
  }
}

/**
 * LiveStats with the tile's own field set to its mode's value, so tileValue() / heroValue() format it as usual; the
 * stats themselves when the tile shows its home mode. An averaged power or heart rate has no zone pill (the pill is
 * the zone of now).
 * @param {string} metric
 * @param {string} mode
 * @param {object|null} st
 * @param {object|null} streams
 * @returns {object|null}
 */
export function modeStats(metric, mode, st, streams) {
  if (!tileFamily(metric) || mode === homeMode(metric)) return st;
  const v = modeValue(metric, mode, st, streams);
  const out = { ...(st ?? {}), [FIELD[metric]]: v };
  if (metric === 'power') {
    out.power = v;
    if (mode !== 'now') out.powerZone = null;
  }
  if (metric === 'heartRate' && mode !== 'now') out.hrZone = null;
  return out;
}

// 2.11.0 heart-rate trend (UX §7.52, ARCHITECTURE §10 D42): the Progress card "Heart rate" — the average heart rate of
// each of the last 8 weeks, and the effort per heartbeat of the last 4 weeks against the 4 before (watts during the
// seconds with a heart rate ÷ that heart rate; it goes up as the rider gets fitter). Works with grips: each ride
// counts only its seconds with a heart rate (at least 2 minutes of them). Pure: no DOM, no clock.

import { isNum } from '../core/format.js';
import { isoWeekStart } from './insights.js';

export const HR_TREND_RULES = Object.freeze({
  weeks: 8,            // bars: this week and the 7 before
  windowDays: 28,      // the effort per heartbeat: the last 28 days against the 28 before
  minHrSec: 120,       // a ride counts with at least this many seconds with a heart rate
  minRides: 2,         // … and each window needs this many such rides
  samePct: 2,          // within ±2 %: "about the same"
});

const DAY_MS = 86_400_000;

/**
 * One ride's heart-rate point from its streams: the seconds with a heart rate, their average heart rate and the average
 * power during those same seconds (0 W seconds count: freewheeling is effort too, the heart rate shows it).
 * @param {{ id?: string, startedAt: number }} ride
 * @param {{ hr?: Array<number|null>, power?: Array<number|null> }|null} streams
 * @returns {{ startedAt: number, hrSec: number, avgHr: number, avgPower: number|null }|null} null below minHrSec
 */
export function rideHrPoint(ride, streams) {
  const hr = Array.isArray(streams?.hr) ? streams.hr : [];
  const power = Array.isArray(streams?.power) ? streams.power : [];
  let n = 0;
  let hrSum = 0;
  let pn = 0;
  let pSum = 0;
  for (let i = 0; i < hr.length; i += 1) {
    const v = hr[i];
    if (!isNum(v) || v <= 0) continue;
    n += 1;
    hrSum += v;
    const p = power[i];
    if (isNum(p) && p >= 0) {
      pn += 1;
      pSum += p;
    }
  }
  if (!isNum(ride?.startedAt) || n < HR_TREND_RULES.minHrSec) return null;
  return { startedAt: ride.startedAt, hrSec: n, avgHr: hrSum / n, avgPower: pn >= n / 2 && pSum > 0 ? pSum / pn : null };
}

/**
 * The card's model from the rides' points.
 * @param {Array<ReturnType<typeof rideHrPoint>>} points
 * @param {number} now epoch ms
 * @returns {{ weeks: { start: number, avgHr: number|null }[], avgHr: number|null, rides: number,
 *   change: { pct: number, beats: number, dir: 'better'|'worse'|'same' }|null }} avgHr: the last 28 days' (time-weighted);
 *   change: the effort per heartbeat, last 28 days against the 28 before (null without 2 rides in each); beats (4.17.0): the
 *   same seen from the heart, how many % fewer heartbeats the same effort takes (negative: more)
 */
export function hrTrendModel(points, now) {
  const R = HR_TREND_RULES;
  const list = (Array.isArray(points) ? points : []).filter((p) => p && isNum(p.startedAt) && p.startedAt <= now);
  const thisWeek = isoWeekStart(now);
  const weeks = [];
  for (let k = R.weeks - 1; k >= 0; k -= 1) {
    const start = isoWeekStart(thisWeek - k * 7 * DAY_MS + 12 * 3600_000);   // noon: a DST shift stays in its week
    const end = isoWeekStart(start + 8 * DAY_MS);
    weeks.push({ start, avgHr: weighted(list.filter((p) => p.startedAt >= start && p.startedAt < end)) });
  }
  const since = (days) => now - days * DAY_MS;
  const recent = list.filter((p) => p.startedAt > since(R.windowDays));
  const before = list.filter((p) => p.startedAt > since(2 * R.windowDays) && p.startedAt <= since(R.windowDays));
  const effort = (ps) => {
    const ok = ps.filter((p) => isNum(p.avgPower) && p.avgPower > 0 && p.avgHr > 0);
    if (ok.length < R.minRides) return null;
    const sec = ok.reduce((a, p) => a + p.hrSec, 0);
    return ok.reduce((a, p) => a + (p.avgPower / p.avgHr) * p.hrSec, 0) / sec;
  };
  const a = effort(recent);
  const b = effort(before);
  let change = null;
  if (a !== null && b !== null && b > 0) {
    const pct = Math.round((a / b - 1) * 100);
    change = { pct, beats: Math.round((1 - b / a) * 100), dir: Math.abs(pct) <= R.samePct ? 'same' : pct > 0 ? 'better' : 'worse' };
  }
  const avg = weighted(recent);
  return { weeks, avgHr: avg === null ? null : Math.round(avg), rides: recent.length, change };
}

/** Time-weighted average heart rate of some points, or null. */
function weighted(ps) {
  const sec = ps.reduce((a, p) => a + p.hrSec, 0);
  return sec > 0 ? ps.reduce((a, p) => a + p.avgHr * p.hrSec, 0) / sec : null;
}

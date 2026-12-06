// 2.14.0 the lap page (UX §7.56): after the ride, delete a lap (it joins the lap before it) or change what started
// it, on a saved ride. Live, the recorder does the same (RideRecorder.mergeLap / setLapTrigger). The auto lap's
// marks count from the ride start (2.13.6), so neither ever moves the laps that follow. Pure: inputs not mutated.

import { isNum } from '../core/format.js';
import { sliceStreams, summarize } from './metrics.js';
import { LAP_TRIGGERS, cleanLapRule } from '../core/lap-rule.js';
import { alertCrossing } from './alerts.js';   // 2.15.0 the marks of a rule, as the auto lap finds them

const add = (a, b) => (isNum(a) || isNum(b) ? (isNum(a) ? a : 0) + (isNum(b) ? b : 0) : undefined);

/** The profile a saved ride was summarised with (its summary keeps it), as cleanRideGripHr() rebuilds it. */
function savedProfile(ride) {
  const sm = ride?.summary ?? {};
  return {
    ftp: sm.ftp, ftpProvisional: sm.ftpProvisional, weightKg: sm.weightKg, maxHr: sm.profileMaxHr,
    restHr: sm.profileRestHr, hrZoneMethod: sm.hrZoneMethod, maxHrSource: sm.maxHrSource,
  };
}

/**
 * A saved ride's laps with lap `index` (not lap 1) joined to the lap before it: one lap from the earlier start to the
 * later end, keeping the earlier lap's trigger, its summary worked out again from the streams with the ride's own
 * profile (elapsed, paused and on-target seconds added up); the laps after it numbered down. Null when there is no
 * such lap, it is lap 1, or the streams are missing.
 * @param {{ laps?: object[], summary?: object }} ride
 * @param {object|null} streams the ride's streams record
 * @param {number} index
 * @returns {object[]|null}
 */
export function mergeSavedLap(ride, streams, index) {
  const laps = Array.isArray(ride?.laps) ? ride.laps : [];
  const k = laps.findIndex((l) => l?.index === index);
  if (k < 1 || !streams || !Array.isArray(streams.t)) return null;
  const a = laps[k - 1];
  const b = laps[k];
  const sa = a.summary ?? {};
  const sb = b.summary ?? {};
  const keep = { elapsedSec: add(sa.elapsedSec, sb.elapsedSec), pausedSec: add(sa.pausedSec, sb.pausedSec),
    onTargetSec: add(sa.onTargetSec, sb.onTargetSec) };
  const merged = { ...a, endIdx: b.endIdx,
    summary: summarize(sliceStreams(streams, a.startIdx, b.endIdx), savedProfile(ride), keep) };
  const out = [...laps.slice(0, k - 1), merged, ...laps.slice(k + 1)];
  return out.map((lap, j) => ({ ...lap, index: j + 1 }));
}

/**
 * A saved ride's laps with what started lap `index` (not lap 1) changed to `trigger` (LAP_TRIGGERS); null when
 * there is no such lap, it is lap 1, or the trigger is unknown.
 * @param {{ laps?: object[] }} ride
 * @param {number} index
 * @param {string} trigger
 * @returns {object[]|null}
 */
export function setSavedLapTrigger(ride, index, trigger) {
  const laps = Array.isArray(ride?.laps) ? ride.laps : [];
  const k = laps.findIndex((l) => l?.index === index);
  if (k < 1 || !LAP_TRIGGERS.includes(trigger)) return null;
  return laps.map((lap, j) => (j === k ? { ...lap, trigger } : lap));
}

/**
 * Whether each sample is a moving second, as metrics.summarize() and ghost.movingTrack() count them: cadence ≥ 1 rpm;
 * a ride without any cadence: power ≥ 1 W, then speed.
 */
function movingOf(streams) {
  const col = (key) => (Array.isArray(streams?.[key]) ? streams[key] : []);
  const any = (a) => a.some((v) => isNum(v));
  const by = any(col('cadence')) ? col('cadence') : any(col('power')) ? col('power') : col('speed');
  return (i) => isNum(by[i]) && by[i] >= 1;
}

/**
 * 2.15.0 re-split: where the laps of a rule start in a ride's streams — the sample after the one that reaches each mark
 * (k × the distance, or k × the moving time, from the ride start), exactly as the recorder's auto lap closes them.
 * @param {object|null} streams
 * @param {{ km?: number, min?: number }|null} rule
 * @param {((i: number) => boolean)|null} [moving] whether sample i is a moving second (the recorder passes its own)
 * @returns {number[]} the first samples of laps 2, 3 … (ascending; one may equal the sample count: an empty lap)
 */
export function lapSplits(streams, rule, moving = null) {
  const r = cleanLapRule(rule);
  const n = Array.isArray(streams?.t) ? streams.t.length : 0;
  if (!r || (!r.km && !r.min) || !n) return [];
  const cfg = { timeSec: r.min ? r.min * 60 : null, distanceM: r.km ? r.km * 1000 : null };
  const dist = Array.isArray(streams.distance) ? streams.distance : [];
  const isMoving = typeof moving === 'function' ? moving : movingOf(streams);
  const out = [];
  let mv = 0;
  let d = 0;
  for (let i = 0; i < n; i += 1) {
    const prev = { movingSec: mv, distanceM: d };
    if (isMoving(i)) mv += 1;
    if (isNum(dist[i]) && dist[i] > d) d = dist[i];
    const hit = alertCrossing(prev, { movingSec: mv, distanceM: d }, cfg);
    if (hit.timeSec !== null || hit.distanceM !== null) out.push(i + 1);
  }
  return out;
}

/**
 * 2.15.0: a saved ride's laps split again by a rule: lap 1 from the start, then one lap per mark, each with what
 * started it and its summary worked out from the streams with the ride's own profile. Null without a rule (or none),
 * or without streams.
 * @param {{ summary?: object }} ride
 * @param {object|null} streams
 * @param {{ km?: number, min?: number }} rule
 * @returns {object[]|null}
 */
export function resplitSavedLaps(ride, streams, rule) {
  const r = cleanLapRule(rule);
  const n = Array.isArray(streams?.t) ? streams.t.length : 0;
  if (!r || (!r.km && !r.min) || !n) return null;
  const starts = [0, ...lapSplits(streams, r).filter((b) => b < n)];
  const startT = (b) => (b === 0 ? 0 : Math.round(streams.t[b - 1]) + 1);
  const end = isNum(ride?.summary?.elapsedSec) ? ride.summary.elapsedSec : n;
  const prof = savedProfile(ride);
  const trigger = r.km ? 'distance' : 'time';
  return starts.map((a, k) => {
    const last = k + 1 === starts.length;
    const b = last ? n : starts[k + 1];
    const elapsedSec = Math.max(b - a, (last ? end : startT(b)) - startT(a));
    return { index: k + 1, startIdx: a, endIdx: b, startT: startT(a), ...(k ? { trigger } : {}),
      summary: summarize(sliceStreams(streams, a, b), prof, { elapsedSec }) };
  });
}

/**
 * One row of the lap page from a live lap (LiveStats.lap shape) or a saved one (with its summary): the lap's number,
 * what started it (null: lap 1 or an older ride), time (moving), distance, average power, cadence, heart rate and
 * speed.
 * @param {object} lap
 * @returns {{ index: number, trigger: string|null, movingSec: number|null, distanceM: number|null,
 *   avgPower: number|null, avgCadence: number|null, avgHr: number|null, avgSpeed: number|null }}
 */
export function lapPageRow(lap) {
  const s = lap?.summary ?? lap ?? {};
  const n = (v) => (isNum(v) ? v : null);
  return {
    index: lap?.index ?? 1,
    trigger: LAP_TRIGGERS.includes(lap?.trigger) ? lap.trigger : null,
    movingSec: n(s.movingSec), distanceM: n(s.distanceM), avgPower: n(s.avgPower), avgCadence: n(s.avgCadence),
    avgHr: n(s.avgHr), avgSpeed: n(s.avgSpeed),
  };
}

// 2.14.0 the lap page (UX §7.56): after the ride, delete a lap (it joins the lap before it) or change what started
// it, on a saved ride. Live, the recorder does the same (RideRecorder.mergeLap / setLapTrigger). The auto lap's
// marks count from the ride start (2.13.6), so neither ever moves the laps that follow. Pure: inputs not mutated.

import { isNum } from '../core/format.js';
import { sliceStreams, summarize } from './metrics.js';
import { LAP_TRIGGERS } from './recorder.js';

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

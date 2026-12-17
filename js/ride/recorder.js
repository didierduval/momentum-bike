// RideRecorder (pure: injected clock, no timers, no DOM) — the ride state machine of ARCHITECTURE §6 and
// CONTRACT_CHANGES §3 with lead decisions D1, D2, D4–D6, D8. tick() (every 250 ms) processes each whole second
// since t0 whose end has passed, sampling a 120 s raw buffer, so throttled or frozen pages catch up (D5).
// Additions: setCapabilities(caps, info) · loadSnapshot() (listeners kept) · finish({ autoFinished }) · lapStats() ·
// LiveStats.best keeps Summary.best.power/.hr · held (≤ 2) stopped seconds instead of a rollback · a pause only gets
// stronger (auto → disconnect → manual) · counter deltas after > 5 s of silence or in bursts are not credited.

import { Emitter } from '../core/emitter.js';
import { rideName } from '../core/format.js';
import { LAP_TRIGGERS, cleanLapRule, nextLapRule } from '../core/lap-rule.js';   // 2.14.1 a ride's own laps
import { lapSplits } from './lap-edit.js';   // 2.15.0 re-split the laps so far
import {
  DEFAULT_SETTINGS, LIMITS, ageOn, autoStartPlan, effectiveFtp, effectiveHrZoneMethod, effectiveMaxHr, maxHrSource,
} from '../core/settings.js';
import {
  POWER_MODEL_ID, cadenceSpeedKmh, createZoneTracker, estimatePower, goalProgress, hrTargetBand, hrZones,
  kcalFromHr, kcalFromWork, powerRecipe, powerZones, sliceStreams, summarize, targetBand, trailingMean,
  virtualSpeedKmh,
} from './metrics.js';
import { resolveSources } from './sources.js';
import { SLOT_KEYS, assignSlots } from './slots.js';
import { GRIP_CLEAN_VERSION, GripHrFilter, gripCleanLevel } from './grip-hr.js';
import { resolveWorkout, validateWorkout, workoutSec } from '../core/workouts.js';
import { advanceRun, createRun, runView } from './workout-run.js';   // 1.3 guided workouts (UX §7.24, D20)
import { ALERT_RULES, alertCrossing, alertLapConfig } from './alerts.js';   // 2.10.0 alerts that start a lap

/** Thresholds and timings (CONTRACT_CHANGES §3.2, UX §7.1–7.12, D5); tests assert them. */
export const RECORDER_RULES = Object.freeze({
  tickMs: 1000,                       // one sample per whole second since t0
  freshMs: Object.freeze({ power: 3000, cadence: 3000, speed: 3000, hr: 5000 }),
  bufferMs: 120_000,                  // raw readings kept for late-processed ticks
  pedalRpm: 10,                       // pedalling: cadence ≥ 10 rpm …
  pedalWatts: 10,                     // … (no cadence: power ≥ 10 W)
  stopRpm: 5,                         // stopped: cadence < 5 rpm or none …
  stopWatts: 5,                       // … and bike power ≤ 5 W when the power source is 'bike'
  stopKmh: 1,                         // no cadence: power ≤ 5 W and speed ≤ 1 km/h
  movingRpm: 1,                       // moving time (D6): cadence ≥ 1 rpm
  autoStartSamples: 2,                // a recorder that does not ask first (tests, `askFirst: false`) starts after 2 s
  // 3.14 (ARCHITECTURE §10 D56, UX §7.70): the app's recorder asks first — after 4 pedalling seconds it asks what to
  // start ('autostart-ask'), and after 6 more seconds of pedalling it starts by itself; 3 stopped seconds before then
  // drop the question. The ride still begins at the first pedalling second: every second asked about is kept.
  askAfterSamples: 4,
  askWaitSec: 6,
  askDropSec: 3,
  autoResumeSamples: 2,
  autoPauseSamples: 3,
  lockoutClearSec: 10,
  nudgeSec: 3,
  shortPauseSec: 10,                  // auto-pause: banner below 10 s, then the sheet
  longPauseMin: Object.freeze([10, 60]),
  zoneNeed: 2,
  zoneMarginRatio: 0.02,
  targetLeaveSamples: 10,
  targetReturnSamples: 3,
  targetMarginRatio: 0.03,
  hrTargetMarginRatio: 0.02,          // 2.11.0: a heart-rate zone ride leaves "in" 2 % of max HR beyond the band
  prWindows: Object.freeze([60, 300, 1200, 3600]),
  gates: Object.freeze({ powerMax: 2000, cadenceMax: 200, speedMax: 80, hrMin: 30, hrMax: 240 }),
  maxDistancePerSec: 30,              // m — larger counter jumps are rejected (D5), per reading and per tick
  maxEnergyPerSec: 2,                 // kcal
  counterGapMs: 5000,                 // a counter delta over a longer silence is a new baseline: 3 s fresh + 2 s is
                                      // the earliest an auto-pause can begin, so a credited delta never spans one
  wrapRanges: Object.freeze([65536, 16777216]),   // uint16 / uint24 counters
  wrapNearShare: 0.1,                 // a counter wraps only from the top 10 % of its range
  catchUpSec: 120,                    // not riding: older unprocessed ticks are skipped (no data reaches them)
  powerRing: 30,                      // displayed power: means over the last 3 / 30 ticks
});

/** Event names; payloads are listed on the class. */
export const RECORDER_EVENTS = Object.freeze(['state', 'sample', 'lap', 'autostart', 'autopause', 'autoresume',
  'lockout', 'nudge', 'long-pause', 'target', 'pr',
  'workout-step', 'workout-done',   // 1.3 guided workouts (UX §7.24, D20)
  'autostart-ask', 'autostart-due', 'autostart-drop']);   // 3.14 a start asked about first (D56)

/** snapshot().kind / .v */
export const SNAPSHOT_KIND = 'momentum-ride';
export const SNAPSHOT_VERSION = 1;

const R = RECORDER_RULES;
/** Ticks kept for a back-fill: auto-start (2), auto-resume (2), 3.14 the start asked about (its first 4; since
 *  3.14.1 as many as Settings › Bike rides sets: up to 30). */
const RECENT_TICKS = Math.max(R.autoStartSamples, R.autoResumeSamples, R.askAfterSamples, LIMITS.autoStartSec.max);
const PAUSE_REASONS = ['manual', 'auto', 'disconnect'];
const PAUSE_RANK = Object.freeze({ auto: 1, disconnect: 2, manual: 3 });   // a pause only gets stronger
const GOAL_TYPES = ['free', 'time', 'distance', 'kcal', 'zone', 'workout'];
const CAP_FLAGS = ['power', 'cadence', 'speed', 'distance', 'energy', 'heartRate', 'resistance', 'simulation'];
const SOURCE_VALUES = Object.freeze({
  power: ['estimate', 'bike'], speed: ['bike', 'cadence', 'virtual'], kcal: ['power', 'hr', 'bike'],
  hr: ['strap', 'grips', 'mixed'], level: ['manual', 'control'],
});
const BIKE_FIELDS = [['power', 'power'], ['cadence', 'cadence'], ['speed', 'speed'], ['heartRate', 'hrBike'],
  ['resistance', 'resistance']];
const DEFAULT_LEVELS = 16;
const MAX_LEVELS = 32;                // the largest knob scale (settings LIMITS.levels): a resolved workout keeps its levels
const MAX_BUFFERED = 4000;            // per field, in case tick() is not called for a long time

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const num = (v) => (isNum(v) ? v : null);
const posNum = (v) => (isNum(v) && v > 0 ? v : null);
const count = (v) => (Number.isInteger(v) && v > 0 ? v : 0);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const oneOf = (v, list, fallback = null) => (list.includes(v) ? v : fallback);
const str = (v) => (typeof v === 'string' ? v : null);
const obj = (v) => (v && typeof v === 'object' ? v : {});
const firstNum = (...vals) => vals.find(isNum) ?? null;
const yearOf = (ms) => new Date(ms).getFullYear();
const levelsOf = (v) => (Number.isInteger(v) && v >= 2 ? v : DEFAULT_LEVELS);
const ratio = (a, b) => (isNum(a) && isNum(b) && b > 0 ? a / b : null);
const percent = (a, b) => (ratio(a, b) === null ? null : ratio(a, b) * 100);

/** Validity gates (D5); a failing value is dropped, so the latest valid one stays in use while fresh. */
const GATES = {
  power: (v) => (v < 0 ? 0 : v <= R.gates.powerMax ? v : null),
  cadence: (v) => (v >= 0 && v <= R.gates.cadenceMax ? v : null),
  speed: (v) => (v >= 0 && v <= R.gates.speedMax ? v : null),
  heartRate: (v) => (v >= R.gates.hrMin && v <= R.gates.hrMax ? v : null),
  resistance: (v) => v,
};

// ---- raw buffers and device counters -----------------------------------------------------------------

const newBuffers = () => ({ power: [], cadence: [], speed: [], hrBike: [], hrStrap: [], resistance: [] });
const newCounter = () => ({ prev: null, prevAt: null, present: false, queue: [] });
const newCounters = () => ({ distance: newCounter(), energy: newCounter() });
const newSeen = () => ({ power: false, cadence: false, speed: false, distance: false, energy: false,
  heartRate: false, resistance: false });

/** Insert { at, v } in time order (readings almost always arrive in order). */
function pushSorted(buf, at, v) {
  let i = buf.length;
  while (i > 0 && buf[i - 1].at > at) i -= 1;
  buf.splice(i, 0, { at, v });
  if (buf.length > MAX_BUFFERED) buf.shift();
}

/** Latest value received at or before `end` when it is at most `freshMs` old there, else null. */
function latestFresh(buf, end, freshMs) {
  for (let i = buf.length - 1; i >= 0; i -= 1) {
    if (buf[i].at <= end) return end - buf[i].at <= freshMs ? buf[i].v : null;
  }
  return null;
}

/** Drop entries older than `from`, always keeping the newest one. */
function pruneBefore(buf, from) {
  let i = 0;
  while (i < buf.length - 1 && buf[i].at < from) i += 1;
  if (i > 0) buf.splice(0, i);
}

/** Plausible counter increase per second (D5). */
const perSecOf = (key) => (key === 'distance' ? R.maxDistancePerSec : R.maxEnergyPerSec);

/**
 * One device-counter step (D5): Δ ≥ 0 up to `limit`; a negative Δ is a wrap when the previous value sat in the
 * top 10 % of a uint16 / uint24 range and the wrapped step is plausible. null = reset or junk jump: new baseline, Δ 0.
 */
function counterStep(prev, cur, limit) {
  const d = cur - prev;
  if (d >= 0) return d <= limit ? d : null;
  for (const range of R.wrapRanges) {
    const wrapped = cur + range - prev;
    const near = prev < range && prev >= range * (1 - R.wrapNearShare);
    if (near && wrapped >= 0 && wrapped <= limit) return wrapped;
  }
  return null;
}

// ---- per-tick rules (UX §7.1, CONTRACT_CHANGES §3.3) --------------------------------------------------

/** Stored power of a tick: the estimate from cadence × level, the bike's power, or null (no source / stale). */
function samplePower(c, cfg) {
  if (cfg.sources.power === 'estimate') {
    return estimatePower(c.cadence, c.level, { levels: cfg.levels, calibrationPct: cfg.calibrationPct });
  }
  return cfg.sources.power === 'bike' ? c.bikePower : null;
}

/** Displayed power of a tick: stale data reads 0 W (UX §7.1); null only without a power source. */
function displayPower(c, cfg) {
  if (cfg.sources.power == null) return null;
  return samplePower({ ...c, cadence: c.cadence ?? 0 }, cfg) ?? 0;
}

function sampleSpeed(c, cfg, power) {
  switch (cfg.sources.speed) {
    case 'bike': return c.bikeSpeed;
    case 'cadence': return cadenceSpeedKmh(c.cadence);
    case 'virtual': return virtualSpeedKmh(power, { massKg: (cfg.weightKg ?? 75) + 9 });
    default: return null;
  }
}

/** Metres of one tick: the bike's distance-counter delta when it sends one ('bike' speed), else speed × 1 s. */
function sampleDistance(c, cfg, speed) {
  if (cfg.sources.speed === 'bike' && c.dDist !== null) return c.dDist;
  return (speed ?? 0) / 3.6;
}

/** kcal of one tick by the frozen calorie source ('hr' without a valid HR uses the power formula, UX §7.15). */
function sampleKcal(c, cfg, power) {
  const fromWork = () => kcalFromWork(Math.max(0, power ?? 0) / 1000);
  switch (cfg.sources.kcal) {
    case 'power': return fromWork();
    case 'hr': return kcalFromHr({ hr: c.hr, seconds: 1, weightKg: cfg.weightKg, age: cfg.age, sex: cfg.sex,
      heightCm: cfg.heightCm }) ?? fromWork();
    case 'bike': return c.dEnergy ?? 0;
    default: return 0;
  }
}

function isPedalling(c, cfg) {
  if (cfg.hasCadence) return c.cadence !== null && c.cadence >= R.pedalRpm;
  return c.bikePower !== null && c.bikePower >= R.pedalWatts;
}

function isStopped(c, cfg) {
  const atMost = (v, max) => v === null || v <= max;
  if (!cfg.hasCadence) return atMost(c.bikePower, R.stopWatts) && atMost(c.bikeSpeed, R.stopKmh);
  const slow = c.cadence === null || c.cadence < R.stopRpm;
  return slow && (cfg.sources.power !== 'bike' || atMost(c.bikePower, R.stopWatts));
}

/** Moving second (D6): cadence ≥ 1 rpm; bikes without cadence use power, then speed. */
function isMoving(cadence, power, speed, hasCadence) {
  const v = hasCadence ? cadence : power ?? speed;
  return v !== null && v >= R.movingRpm;
}

/**
 * On-target chip (UX §7.12): the first sample decides; 'in' is left after 10 samples beyond the band ± 3 % FTP and
 * regained after 3 samples inside; between 'above' and 'below' the same 10-sample rule applies.
 */
function nextTargetState(state, side, inCount, outCount) {
  if (state === null) return side;
  if (state === 'in') return outCount >= R.targetLeaveSamples ? side : 'in';
  if (inCount >= R.targetReturnSamples) return 'in';
  return outCount >= R.targetLeaveSamples && side !== 'in' ? side : state;
}

// ---- ride data -----------------------------------------------------------------------------------------

const emptyStreams = () => ({ t: [], power: [], cadence: [], speed: [], hr: [], distance: [], kcal: [],
  resistance: [] });

/**
 * The streams as they are saved (4.17.1): power to 0.1 W, the running calories to 0.01 kcal. The estimate and the sum give
 * 15 decimals, more than half of what a ride takes in the cloud and in a backup, and nothing shows them.
 */
function keptStreams(streams) {
  const round = (list, per) => list.map((v) => (isNum(v) ? Math.round(v * per) / per : v));
  return { ...structuredClone(streams), power: round(streams.power, 10), kcal: round(streams.kcal, 100) };
}

/**
 * Live-PR bookkeeping: running prefix sums of the recorded power (nulls as 0) and the best mean per window so
 * far — the same means as metrics.bestEfforts, in O(windows) per sample instead of O(ride) (a 2-hour catch-up on a
 * long ride would otherwise block the page for seconds).
 */
function newRolling(power = []) {
  const roll = { sums: [0], max: Object.fromEntries(R.prWindows.map((w) => [w, null])) };
  for (const p of power) rollPush(roll, p);
  return roll;
}

function rollPush(roll, p) {
  const { sums, max } = roll;
  const n = sums.length;   // samples once this one is in
  sums.push(sums[n - 1] + (isNum(p) ? p : 0));
  for (const w of R.prWindows) {
    if (n < w) continue;
    const mean = (sums[n] - sums[n - w]) / w;
    if (max[w] === null || mean > max[w]) max[w] = mean;
  }
}
const newTracker = (state = null) => createZoneTracker({ need: R.zoneNeed, marginRatio: R.zoneMarginRatio, state });
// 2.11.0: a heart-rate zone ride's band is in bpm (hrTargetBand), a power zone's in watts
const zoneBand = (goal, cfg) => {
  if (goal?.type !== 'zone') return null;
  return goal.by === 'hr' ? hrTargetBand(goal.zone, hrZones(cfg.maxHr, cfg.restHr, cfg.hrZoneMethod))
    : targetBand(goal.zone, cfg.ftp);
};

function newRide(cfg, t0, goal) {
  return {
    cfg, t0, startedAt: t0, endedAt: null, finalElapsed: null,
    streams: emptyStreams(),
    laps: [{ index: 1, startIdx: 0, endIdx: null, startT: 0 }],
    lapMoving: 0,
    movingAll: 0,                     // 2.10.0: moving seconds of the whole ride (the alerts' clock, for alert laps)
    gripHrClean: GRIP_CLEAN_VERSION,  // 1.2, 2.10.6: grip heart rate recorded without the console's warm-up (D19)
    pending: [],                      // stopped ticks a pending auto-pause may still drop (≤ 2)
    goal,
    band: zoneBand(goal, cfg),
    zones: { power: powerZones(cfg.ftp), hr: hrZones(cfg.maxHr, cfg.restHr, cfg.hrZoneMethod) },
    powerTracker: newTracker(),
    hrTracker: newTracker(),
    pausedAt: null,                   // first stopped second of the current pause (contract)
    pauseFrom: null,                  // pause clock start (= pausedAt, or the restore time)
    nudged: false,
    longPause: [],
    onTargetSec: 0, targetState: null, tIn: 0, tOut: 0,
    prDone: [],
    rolling: newRolling(),
    hrSeen: false,
    hrUsed: { strap: false, grips: false },
    shownMoving: 0,
    version: 0, cache: null, closedLaps: new Map(),
    wo: null,                         // 1.3: the guided workout's run (workout-run.js), null without a workout goal
  };
}

function summaryProfile(cfg) {
  return { ftp: cfg.ftp, ftpProvisional: cfg.ftpProvisional, weightKg: cfg.weightKg, maxHr: cfg.maxHr,
    restHr: cfg.restHr, hrZoneMethod: cfg.hrZoneMethod, maxHrSource: cfg.maxHrSource };
}

function cleanGoal(goal) {
  if (!goal || typeof goal !== 'object' || !GOAL_TYPES.includes(goal.type)) return null;
  const out = { type: goal.type, value: posNum(goal.value), zone: Number.isInteger(goal.zone) ? goal.zone : null };
  if (goal.type === 'zone' && goal.by === 'hr') out.by = 'hr';   // 2.11.0: a heart-rate zone ride
  if (goal.type !== 'workout') return out;
  // 1.3 (UX §7.24, D20): a workout goal carries its steps; without a usable workout there is no goal. A resolved
  // workout's levels may go up to the largest knob (a snapshot of a ride on a 24-level bike keeps its level 20 steps).
  const workout = validateWorkout(goal.workout, { levels: MAX_LEVELS });
  // its value is the workout's own length (as validateRideGoal says), so the ring and the steps end together
  return workout ? { ...out, value: workoutSec(workout), workout } : null;
}

function cleanCaps(caps) {
  const c = obj(caps);
  const control = (v) => (v && typeof v === 'object' ? { ...v } : null);
  const out = {};
  for (const k of CAP_FLAGS) out[k] = c[k] === true;
  return { ...out, resistanceControl: control(c.resistanceControl), powerControl: control(c.powerControl) };
}

/** ride.sources.hr: 'mixed' when strap and grips both fed recorded samples (CONTRACT_CHANGES §6.1). */
function usedHrSource(used, resolved) {
  if (used.strap && used.grips) return 'mixed';
  if (used.strap) return 'strap';
  return used.grips ? 'grips' : resolved;
}

function lapView(lap, sm, elapsedSec) {
  return {
    index: lap.index, startIdx: lap.startIdx, endIdx: lap.endIdx, startT: lap.startT, elapsedSec, trigger: lap.trigger ?? null,
    movingSec: sm.movingSec, distanceM: sm.distanceM, avgPower: sm.avgPower, np: sm.np, maxPower: sm.maxPower,
    avgCadence: sm.avgCadence, avgSpeed: sm.avgSpeed, avgHr: sm.avgHr, maxHr: sm.maxHr, kcal: sm.kcal, kj: sm.kj,
  };
}

function movingFrom(ride, from) {
  const st = ride.streams;
  let n = 0;
  for (let i = from; i < st.t.length; i += 1) {
    if (isMoving(st.cadence[i], st.power[i], st.speed[i], ride.cfg.hasCadence)) n += 1;
  }
  return n;
}

// ---- snapshot parsing (tolerant: storage may hold anything) -------------------------------------------

function cleanStreams(raw) {
  const s = obj(raw);
  const n = Array.isArray(s.t) ? s.t.length : 0;
  const col = (key, fill) => Array.from({ length: n }, (_, i) => num(s[key]?.[i]) ?? fill(i));
  const out = { t: col('t', (i) => i) };
  for (const key of ['power', 'cadence', 'speed', 'hr', 'resistance']) out[key] = col(key, () => null);
  for (const key of ['distance', 'kcal']) {   // cumulative: a hole repeats the previous total
    let last = 0;
    out[key] = Array.from({ length: n }, (_, i) => (last = num(s[key]?.[i]) ?? last));
  }
  return out;
}

export { LAP_TRIGGERS } from '../core/lap-rule.js';   // 2.13.6: what started a lap

function cleanLaps(raw, n) {
  const laps = (Array.isArray(raw) ? raw : [])
    .filter((l) => l && Number.isInteger(l.startIdx) && l.startIdx >= 0 && l.startIdx <= n)
    .map((l, k) => ({ index: count(l.index) || k + 1, startIdx: l.startIdx, endIdx: null,
      startT: Math.max(0, num(l.startT) ?? 0), ...(LAP_TRIGGERS.includes(l.trigger) ? { trigger: l.trigger } : {}) }))
    .sort((a, b) => a.startIdx - b.startIdx);
  if (!laps.length || laps[0].startIdx !== 0) laps.unshift({ index: 1, startIdx: 0, endIdx: null, startT: 0 });
  laps.forEach((lap, k) => { lap.endIdx = k + 1 < laps.length ? laps[k + 1].startIdx : null; });
  return laps;
}

function cleanSources(raw) {
  const s = obj(raw);
  const out = {};
  for (const [key, list] of Object.entries(SOURCE_VALUES)) out[key] = oneOf(s[key], list);
  out.level ??= 'manual';
  return out;
}

function cleanSlots(raw) {
  if (!raw || typeof raw !== 'object') return null;
  return Object.fromEntries(SLOT_KEYS.map((k) => [k, str(raw[k])]));
}

/** The frozen ride configuration stored in a snapshot. */
function cfgFromSnapshot(s) {
  const p = obj(s.profile);
  const rs = obj(s.rideSettings);
  const caps = cleanCaps(s.caps);
  const sources = cleanSources(s.sources);
  const dev = s.device && typeof s.device === 'object' ? s.device : null;
  return {
    caps, hasCadence: caps.cadence, sources,
    slots: cleanSlots(s.slots) ?? assignSlots({ sources, capabilities: caps }),
    levels: levelsOf(s.levels),
    calibrationPct: posNum(s.calibrationPct) ?? 100,
    weightKg: posNum(p.weightKg),
    ftp: posNum(s.ftp),
    ftpProvisional: posNum(s.ftp) !== null && s.ftpProvisional === true,
    maxHr: posNum(p.maxHr),
    restHr: posNum(p.restHr),
    hrZoneMethod: oneOf(p.hrZoneMethod, ['max', 'hrr'], 'max'),
    maxHrSource: oneOf(p.maxHrSource, ['user', 'age']),
    age: posNum(p.age),
    sex: oneOf(p.sex, ['male', 'female']),
    heightCm: posNum(p.heightCm),
    autoPause: rs.autoPause !== false,
    autoLapKm: posNum(rs.autoLapKm) ?? 0,
    autoLapMin: posNum(rs.autoLapMin) ?? 0,
    device: dev ? { name: str(dev.name), protocol: str(dev.protocol) } : null,
    source: s.source === 'sim' ? 'sim' : 'bike',
  };
}

/** t0 and the cursor (aligned to t0, never before the last sample). */
function snapshotTimeline(s, streams) {
  const t0 = isNum(s.t0) ? s.t0 : s.startedAt;
  const n = streams.t.length;
  const next = n ? Math.round(streams.t[n - 1]) + 1 : 0;
  const ticks = isNum(s.cursor) ? Math.round((s.cursor - t0) / R.tickMs) : next;
  return { t0, cursor: t0 + Math.max(next, ticks) * R.tickMs };
}

/** Ride state from a snapshot; it continues paused from where it stopped (the pause clock restarts now). */
function rideFromSnapshot(s, now) {
  const streams = cleanStreams(s.streams);
  const { t0, cursor } = snapshotTimeline(s, streams);
  const ride = newRide(cfgFromSnapshot(s), t0, cleanGoal(s.goal));
  const tracker = obj(s.zoneTracker);
  const counts = obj(s.targetCounts);
  const used = obj(s.hrUsed);
  Object.assign(ride, {
    startedAt: s.startedAt,
    streams,
    laps: cleanLaps(s.laps, streams.t.length),
    pausedAt: Math.max(t0, firstNum(s.endedAt, s.state === 'paused' ? s.pausedAt : null, s.pendingFrom, cursor)),
    pauseFrom: now,
    onTargetSec: count(s.onTargetSec),
    targetState: oneOf(s.targetState, ['in', 'above', 'below']),
    tIn: count(counts.in),
    tOut: count(counts.out),
    powerTracker: newTracker(tracker.power ?? null),
    hrTracker: newTracker(tracker.hr ?? null),
    prDone: Array.isArray(s.prDone) ? s.prDone.filter((w) => R.prWindows.includes(w)) : [],
    rolling: newRolling(streams.power),
    hrSeen: s.hrSeenThisRide === true,
    hrUsed: { strap: used.strap === true, grips: used.grips === true },
    // a snapshot from an older app holds warm-up seconds its rules let through: saved with its own mark, the cleanup
    // does the rest (none before 1.2, true for 1.2's rules)
    gripHrClean: gripCleanLevel(s.gripHrClean) > 0 ? s.gripHrClean : false,
  });
  ride.lapMoving = movingFrom(ride, ride.laps[ride.laps.length - 1].startIdx);
  ride.movingAll = movingFrom(ride, 0);
  return { ride, cursor };
}

// ---- the recorder ----------------------------------------------------------------------------------------

/**
 * Ride recorder. Feed every Reading (bike and strap) to ingest(), call tick() every 250 ms, read stats().
 * Events (delivered once the call that caused them has finished changing state):
 * 'state' { state, reason, prev } (prev 'paused' with state 'paused': the pause reason got stronger, e.g. an auto
 * pause became a disconnect or manual pause) · 'sample' { index, stats } (stats built on first read) ·
 * 'lap' { index, startIdx, endIdx, startT, auto, manual, stats } · 'autostart' { startedAt } ·
 * 'autopause' { pausedAt } · 'autoresume' { samples } · 'lockout' { active } ·
 * 'nudge' { kind: 'pedalling-while-paused' } · 'long-pause' { minutes } · 'target' { state, prev } ·
 * 'pr' { window, watts, prev } · 1.3 guided workouts (UX §7.24): 'workout-step' { index, count, step, next, level,
 * at } (a step starts: the knob level is set to its level; a lap of the workout carries `workout: true`) ·
 * 'workout-done' { count, totalSec, at }.
 * 3.14 (D56), a recorder that asks first (the default; `askFirst: false` starts after autoStartSamples as before):
 * 'autostart-ask' { since, dueAt, mode } (4 pedalling seconds, or settings.ride.autoStartSec: what should start? the
 * app asks; dueAt null when it waits for a tap) · 'autostart-due' { since } (6 more seconds, or autoStartWaitSec; at
 * once with mode 'start', never with 'tap': a listener may now start what the rider meant — a session's goal, then
 * confirmAutoStart() — inside that same delivery; when none does, the ride starts as it is right after) ·
 * 'autostart-drop' { reason: 'stopped' | 'blocked' | 'disconnect' | 'cancel' } (the question went away: no ride).
 */
export class RideRecorder extends Emitter {
  #now;
  #getSettings;
  #caps = null;
  #info = null;
  #seen = newSeen();
  #bikeConnected = false;
  #hrmConnected = false;
  #buf = newBuffers();
  #gripHr = new GripHrFilter();       // 1.2: the console's count-up at each new grip contact is not a reading (D19)
  #gripWarmup = true;                 // 2.10.6: false only in tests that are not about the grips
  #counters = newCounters();
  #lastBikeAt = null;
  #cursor;                            // epoch ms: start of the next tick to process
  #ring = [];                         // displayed power of the last 30 ticks
  #recent = [];                       // the last 30 ticks (auto-start / auto-resume / asked-start back-fill)
  #askFirst = true;                   // 3.14 (D56): ask before an automatic start
  #ask = null;                        // 3.14: the start being asked about: { since, ticks (back-fill), due, after, wait }
  #pedalStreak = 0;
  #stopStreak = 0;
  #pedalling = false;
  #lastPedalAt = null;
  #lockout = false;
  #notNow = false;                    // 3.14: the lock-out was armed by "Not now" (the Ready card says so)
  #suppress = new Set();
  #records = null;
  #level;
  #idleGoal = undefined;              // undefined: the next ride takes settings.goals.ride
  #state = 'idle';
  #pauseReason = null;
  #ride = null;
  #outbox = [];
  #flushing = false;

  /**
   * @param {{ now?: () => number, getSettings?: () => object, gripWarmup?: boolean, askFirst?: boolean }} [opts]
   *   gripWarmup (2.10.6): false takes every bike heart-rate value as a reading, with no console warm-up (D19) — for
   *   tests about something else; askFirst (3.14, D56): false starts a ride after 2 pedalling seconds without asking
   *   (tests about something else); the app's recorder asks
   */
  constructor({ now = Date.now, getSettings = () => DEFAULT_SETTINGS, gripWarmup = true, askFirst = true } = {}) {
    super();
    this.#gripWarmup = gripWarmup !== false;
    this.#askFirst = askFirst !== false;
    this.#now = typeof now === 'function' ? now : Date.now;
    this.#getSettings = typeof getSettings === 'function' ? getSettings : () => DEFAULT_SETTINGS;
    this.#cursor = this.#clock();
    this.#level = clamp(Math.round(num(this.#settings().bike?.level) ?? 8), 1, this.#levels());
  }

  // ---- read-only state ----------------------------------------------------------------------------------

  /** @returns {'idle'|'riding'|'paused'|'finished'} */
  get state() { return this.#state; }

  /** @returns {null|'manual'|'auto'|'disconnect'} */
  get pauseReason() { return this.#pauseReason; }

  /** Epoch ms of t0 (first back-filled second or the Start tap), null without a ride. */
  get startedAt() { return this.#ride?.startedAt ?? null; }

  /** Recorded 1 Hz Streams (live arrays — read only). */
  get streams() { return this.#ride?.streams ?? emptyStreams(); }

  /** [{ index (1-based), startIdx, endIdx (exclusive) | null, startT (s since t0) }] */
  get laps() { return this.#ride?.laps ?? []; }

  /** Frozen at start while a ride is active; otherwise what a ride would use now. */
  get sources() { return { ...this.#cfg().sources }; }

  /** { hero, b1, b2, s1, s2, s3 }, frozen at start while a ride is active. */
  get slots() {
    if (this.#isActive()) return { ...this.#ride.cfg.slots };
    const cfg = this.#liveCfg();
    const display = this.#settings().display;
    return assignSlots({ sources: cfg.sources, capabilities: cfg.caps, primary: display?.primary,
      layout: display?.layout });
  }

  /** RideGoal of the active ride, else of the next ride. */
  get goal() {
    const g = this.#isActive() ? this.#ride.goal : this.#nextGoal();
    return g ? { ...g } : null;
  }

  /** Current knob level (manual, within the knob scale) or last reported resistance (control). */
  get level() { return this.#levelIn(this.#cfg()); }

  /** Epoch ms of the first stopped second of the current pause, else null. */
  get pausedAt() { return this.#state === 'paused' ? this.#ride.pausedAt : null; }

  /** Epoch ms (tick end) of the last pedalling second, any state. */
  get lastPedalAt() { return this.#lastPedalAt; }

  /** 'in' | 'above' | 'below' | null (zone rides). */
  get targetState() { return this.#ride?.targetState ?? null; }

  /** True while the lock-out is armed or a suppression reason is active. */
  get autoStartBlocked() { return this.#lockout || this.#suppress.size > 0; }

  /**
   * 3.14 (D56): the start being asked about — { since (its first pedalling second, the ride's t0), dueAt (when it
   * starts by itself if the pedalling goes on; null when it waits for a tap), due } — or null.
   */
  get autoStartPending() {
    const a = this.#ask;
    if (!a) return null;
    return { since: a.since, dueAt: Number.isFinite(a.wait) ? a.since + (a.after + a.wait) * R.tickMs : null, due: a.due };
  }

  /** Instantaneous values (stale: power / cadence / speed 0, heart rate null). */
  get live() {
    const cfg = this.#cfg();
    const v = this.#liveValues(this.#clock(), cfg);
    const p3 = this.#ring.length ? trailingMean(this.#ring, 3) : v.power;
    return { power: v.power, cadence: v.cadence, speed: this.#liveSpeed(cfg, v, p3), heartRate: v.heartRate,
      resistance: this.#levelIn(cfg) };
  }

  // ---- inputs -------------------------------------------------------------------------------------------

  /**
   * Feed one Reading. It is only buffered; ticks decide what it means. A bike Reading with `first: true` only
   * sets the counter baselines (D5): its other fields never count (auto-start ignores it). A stamp in the future
   * (clock skew) counts as received now; a stamp in the past is kept (late delivery).
   * @param {object} reading Reading (ARCHITECTURE §5): { source: 'bike'|'hrm', at, power?, cadence?, … }
   */
  ingest(reading) {
    if (!reading || typeof reading !== 'object') return;
    const now = this.#clock();
    const at = isNum(reading.at) ? Math.min(reading.at, now) : now;
    if (reading.source === 'hrm') {
      const hr = isNum(reading.heartRate) ? GATES.heartRate(reading.heartRate) : null;
      if (hr !== null) pushSorted(this.#buf.hrStrap, at, hr);
      return;
    }
    this.#lastBikeAt = Math.max(this.#lastBikeAt ?? at, at);
    const first = reading.first === true;
    for (const key of ['distance', 'energy']) if (isNum(reading[key])) this.#counter(key, reading[key], at, first);
    for (const [field, name] of BIKE_FIELDS) {
      if (!isNum(reading[field])) continue;
      this.#seen[field] = true;
      let v = GATES[field](reading[field]);
      // null while the console moves towards the pulse
      if (field === 'heartRate' && v !== null && this.#gripWarmup) v = this.#gripHr.push(v, at);
      if (!first && v !== null) pushSorted(this.#buf[name], at, v);
    }
    // The grips were let go (the console's 0 bpm: hrContact 0): no grip value from now on, not 5 s later, and
    // the next reading is a new contact.
    if (reading.hrContact === 0) {
      this.#gripHr.release();
      const grips = this.#buf.hrBike;
      if (grips.length && grips[grips.length - 1].v !== null) pushSorted(grips, at, null);
    }
  }

  /**
   * Bike link (hub 'state' === 'connected'). A drop while riding pauses with reason 'disconnect' (an auto pause
   * becomes a disconnect pause: the signal sheet, same auto-resume) and ends the buffered bike data (nothing from
   * before it counts afterwards); every (re)connect takes new counter baselines. Seconds that ended before the
   * call are processed first, so a drop reported late (page waking up) still pauses where the data stopped.
   * @param {boolean} on
   */
  setBikeConnected(on) {
    const next = on === true;
    if (next === this.#bikeConnected) return;
    this.#advance();
    this.#bikeConnected = next;
    this.#counters = newCounters();
    this.#pedalStreak = 0;
    if (!next) {
      this.#seen = newSeen();
      this.#buf = { ...newBuffers(), hrStrap: this.#buf.hrStrap };
      this.#pauseFor('disconnect');
      this.#dropAsk('disconnect');   // 3.14: no start asked about without the bike
    }
    this.#flush();
  }

  /** Heart-rate strap link (hrm 'state'); a lost strap never pauses. @param {boolean} on */
  setHrmConnected(on) {
    this.#hrmConnected = on === true;
  }

  /**
   * Capabilities from hub 'info' ({ info, capabilities }); `info` ({ name, protocol }) names the device stored on
   * the ride. Sources and slots of an active ride stay frozen.
   * @param {object|null} caps Capabilities
   * @param {{ name?: string, protocol?: string }|null} [info]
   */
  setCapabilities(caps, info) {
    this.#caps = caps && typeof caps === 'object' ? cleanCaps(caps) : null;
    if (info !== undefined) {
      this.#info = info && typeof info === 'object' ? { name: str(info.name), protocol: str(info.protocol) } : null;
    }
    this.#seen = newSeen();
    const cfg = this.#isActive() ? this.#ride.cfg : null;
    if (cfg && !cfg.device && this.#info) {
      cfg.device = { ...this.#info };
      cfg.source = this.#isDemo(this.#settings()) ? 'sim' : 'bike';
    }
  }

  /**
   * Knob level, clamped to 1…levels; applies from the current second (streams.resistance) in every state.
   * Ignored in 'control' mode, where the reported resistance is recorded.
   * @param {number} level
   * @returns {number} the level in use
   */
  setLevel(level) {
    const cfg = this.#cfg();
    if (!isNum(level) || cfg.sources.level === 'control') return this.#levelIn(cfg);
    this.#advance();
    this.#level = clamp(Math.round(level), 1, this.#levels());
    this.#flush();
    return this.#level;
  }

  /**
   * Ride goal. Idle: the next ride's goal. Paused: applies now — moving time, distance and kcal so far count; a
   * new or changed zone resets the target state and counts on-target time from now. Riding: refused.
   * @param {{ type: string, value: number|null, zone: number|null }|null} goal RideGoal
   * @returns {boolean}
   */
  setGoal(goal) {
    if (this.#state === 'riding') return false;
    this.#advance();
    const g = cleanGoal(goal);
    let ok = true;
    if (this.#state === 'paused') this.#applyGoal(g);
    else if (this.#state === 'riding') ok = false;
    else this.#idleGoal = g;
    this.#flush();
    return ok;
  }

  /**
   * Block auto-start while a reason is active ('onboarding' | 'recovery' | 'summary').
   * @param {string} reason
   * @param {boolean} [on=true]
   */
  suppressAutoStart(reason, on = true) {
    if (typeof reason !== 'string' || !reason) return;
    this.#advance();
    if (on) this.#suppress.add(reason);
    else this.#suppress.delete(reason);
    if (on) this.#dropAsk('blocked');   // 3.14: a workout, the summary… — the start asked about goes away at once
    this.#flush();
  }

  /**
   * Previous all-time bests for live PRs: { 60, 300, 1200, 3600 } in W (null per window), or null (live PRs off).
   * @param {object|null} bests
   */
  setRecords(bests) {
    if (!bests || typeof bests !== 'object') {
      this.#records = null;
      return;
    }
    this.#records = Object.fromEntries(R.prWindows.map((w) => [w, posNum(bests[w])]));
  }

  // ---- timeline -----------------------------------------------------------------------------------------

  /**
   * Process every whole second since t0 whose end has passed (call every 250 ms).
   * @returns {number} ticks processed
   */
  tick() {
    const n = this.#advance();
    this.#flush();
    return n;
  }

  /**
   * Start a ride now (Start ride tap); also clears the lock-out. 3.14: while a start is asked about, the ride begins
   * at its first pedalling second (those seconds kept). @returns {boolean} false while a ride is active
   */
  start() {
    this.#advance();
    const ok = !this.#isActive();
    if (ok && this.#ask) {
      this.#startAsk('manual');
    } else if (ok) {
      const now = this.#clock();
      this.#cursor = now;
      for (const c of Object.values(this.#counters)) c.queue = c.queue.filter((x) => x.at >= now);
      this.#begin(now, 'manual');
    }
    this.#flush();
    return ok;
  }

  /**
   * 3.14 (D56): start the ride asked about now — what the rider chose in the question, or a listener of
   * 'autostart-due' after it set the goal (a session's part). It begins at the first pedalling second, every second
   * since recorded. @returns {boolean} false when nothing is asked about
   */
  confirmAutoStart() {
    this.#advance();
    const ok = !!this.#ask && !this.#isActive();
    if (ok) this.#startAsk('auto');
    this.#flush();
    return ok;
  }

  /**
   * 3.14 (D56): "Not now" — the start asked about goes and the lock-out is armed, so pedalling on starts nothing until
   * the pedals stop for lockoutClearSec (Start ride still works). @returns {boolean} false when nothing is asked about
   */
  cancelAutoStart() {
    this.#advance();
    const ok = !!this.#ask;
    if (ok) {
      this.#dropAsk('cancel');
      this.#setLockout(true, true);
    }
    this.#flush();
    return ok;
  }

  /**
   * Pause a riding ride, or make a pause stronger (auto < disconnect < manual): a Pause tap that lands as the
   * third stopped second ends is still a manual pause. Never weakens a pause or moves its start.
   * @param {'manual'|'auto'|'disconnect'} [reason='manual']
   * @returns {boolean} false when nothing changed
   */
  pause(reason = 'manual') {
    this.#advance();
    const ok = this.#pauseFor(oneOf(reason, PAUSE_REASONS, 'manual'));
    this.#flush();
    return ok;
  }

  /** Resume a paused ride (no back-fill). @returns {boolean} */
  resume() {
    this.#advance();
    const ok = this.#state === 'paused';
    if (ok) this.#leavePause('manual');
    this.#flush();
    return ok;
  }

  /** Close the current lap (riding only; a lap without samples is not closed). @returns {object|null} the lap */
  lap() {
    this.#advance();
    let closed = null;
    if (this.#state === 'riding') {
      this.#flushPending();
      const ride = this.#ride;
      const end = ride.streams.t.length;
      if (end > ride.laps[ride.laps.length - 1].startIdx) {
        closed = this.#closeLap(end, Math.round((this.#cursor - ride.t0) / R.tickMs), false, false, 'manual');
      }
    }
    this.#flush();
    return closed;
  }

  /**
   * 2.14.0 the lap page: delete lap `index` (not lap 1) — it joins the lap before it and the laps after it are
   * numbered down; deleting the current lap makes the one before it current again. The auto lap and the alert laps
   * count from the ride start (2.13.6), so the laps still to come keep their marks.
   * @param {number} index
   * @returns {boolean} whether a lap was deleted
   */
  mergeLap(index) {
    const ride = this.#ride;
    if (!ride || this.#state === 'idle') return false;
    const k = ride.laps.findIndex((l) => l.index === index);
    if (k < 1) return false;
    ride.laps[k - 1].endIdx = ride.laps[k].endIdx;
    ride.laps.splice(k, 1);
    ride.laps.forEach((l, j) => { l.index = j + 1; });
    ride.closedLaps.clear();
    ride.lapMoving = movingFrom(ride, ride.laps[ride.laps.length - 1].startIdx);
    ride.version += 1;
    return true;
  }

  /** 2.14.1: this ride's auto lap now ({ km, min }; both 0 = none), or null without a ride. */
  get autoLap() {
    const cfg = this.#ride?.cfg;
    return cfg ? { km: cfg.autoLapKm ?? 0, min: cfg.autoLapMin ?? 0 } : null;
  }

  /**
   * 2.14.1: change this ride's auto lap during the ride (the lap page): every `km`, every `min`, or none (both 0).
   * Its marks still count from the ride start, so the next lap comes at the next multiple of the new value; the
   * snapshot keeps it (rideSettings).
   * @param {{ km?: number, min?: number }} rule
   * @returns {boolean}
   */
  setAutoLap(rule) {
    const ride = this.#ride;
    const r = cleanLapRule(rule);
    if (!ride || !r || (this.#state !== 'riding' && this.#state !== 'paused')) return false;
    ride.cfg = { ...ride.cfg, autoLapKm: r.km, autoLapMin: r.min };
    ride.version += 1;
    return true;
  }

  /**
   * 2.15.0: re-split the ride so far with its auto lap as it is now: every lap from the ride start becomes a lap of
   * that rule (k × its distance or moving time, as the auto lap closes them), the lap in progress the part after the
   * last mark. Laps tapped, made by an alert or by a workout step are replaced.
   * @returns {number|null} how many laps the ride has now, or null (no ride, or no auto lap to split by)
   */
  resplitLaps() {
    const ride = this.#ride;
    if (!ride || (this.#state !== 'riding' && this.#state !== 'paused')) return null;
    const rule = cleanLapRule({ km: ride.cfg.autoLapKm, min: ride.cfg.autoLapMin });
    if (!rule || (!rule.km && !rule.min)) return null;
    const st = ride.streams;
    const hasCadence = ride.cfg.hasCadence;
    const starts = lapSplits(st, rule, (i) => isMoving(st.cadence[i], st.power[i], st.speed[i], hasCadence));
    const trigger = rule.km ? 'distance' : 'time';
    ride.laps = [{ index: 1, startIdx: 0, endIdx: null, startT: 0 },
      ...starts.map((b, k) => ({ index: k + 2, startIdx: b, endIdx: null, startT: Math.round(st.t[b - 1]) + 1, trigger }))];
    ride.laps.forEach((lap, k) => { lap.endIdx = k + 1 < ride.laps.length ? ride.laps[k + 1].startIdx : null; });
    ride.closedLaps.clear();
    ride.lapMoving = movingFrom(ride, ride.laps[ride.laps.length - 1].startIdx);
    ride.version += 1;
    return ride.laps.length;
  }

  /**
   * 2.14.0 the lap page: change what started lap `index` (not lap 1) to one of LAP_TRIGGERS.
   * @param {number} index
   * @param {string} trigger
   * @returns {boolean}
   */
  setLapTrigger(index, trigger) {
    const lap = this.#ride?.laps.find((l) => l.index === index);
    if (!lap || index === 1 || !LAP_TRIGGERS.includes(trigger)) return false;
    lap.trigger = trigger;
    this.#ride.version += 1;
    return true;
  }

  /**
   * Finish the ride: state 'finished', lock-out armed. A trailing pause is not part of the ride (endedAt = the
   * pause start). The app adds achievements and saves. 4.17.1: the streams come without useless decimals (keptStreams);
   * the record's own numbers were worked out before that.
   * @param {{ autoFinished?: boolean }} [opts] autoFinished: saved after 60 min paused
   * @returns {{ ride: object, streams: object, snapshot: object } | null} snapshot = the pre-finish snapshot
   */
  finish({ autoFinished = false } = {}) {
    this.#advance();
    if (!this.#isActive()) {
      this.#flush();
      return null;
    }
    const snapshot = this.snapshot();
    if (this.#state === 'riding') this.#flushPending();
    const ride = this.#ride;
    const prev = this.#state;
    ride.endedAt = prev === 'paused' ? Math.max(ride.t0, ride.pausedAt ?? this.#cursor) : this.#cursor;
    ride.finalElapsed = Math.max(ride.streams.t.length, Math.floor((ride.endedAt - ride.t0) / 1000));
    const record = this.#buildRide(autoFinished === true);
    this.#state = 'finished';
    this.#pauseReason = null;
    this.#fire('state', { state: 'finished', reason: 'finish', prev });
    this.#setLockout(true);
    this.#flush();
    return { ride: record, streams: keptStreams(ride.streams), snapshot };
  }

  /** Throw the ride away (lock-out armed). @returns {object|null} the pre-discard snapshot (Undo) */
  discard() {
    this.#advance();
    if (!this.#isActive()) {
      this.#flush();
      return null;
    }
    const snapshot = this.snapshot();
    const prev = this.#state;
    this.#clear();
    this.#fire('state', { state: 'idle', reason: 'discard', prev });
    this.#setLockout(true);
    this.#flush();
    return snapshot;
  }

  /** Back to idle without a ride (keeps the lock-out, suppressions, records, level and connections). */
  reset() {
    this.#advance();
    const prev = this.#state;
    this.#clear();
    if (prev !== 'idle') this.#fire('state', { state: 'idle', reason: 'reset', prev });
    this.#flush();
  }

  // ---- outputs ------------------------------------------------------------------------------------------

  /**
   * LiveStats (CONTRACT_CHANGES §3.4): the ride Summary plus live values. Percentages (pctFtp, hrPctMax) are
   * 0–100+; movingSec never decreases between calls; best = { ...Summary.best, 60, 300, 1200, 3600 }.
   * @returns {object}
   */
  stats() {
    const now = this.#clock();
    const ride = this.#ride;
    const cfg = this.#cfg();
    const live = this.#liveValues(now, cfg);
    const power3s = this.#ring.length ? trailingMean(this.#ring, 3) : live.power;
    const power30s = this.#ring.length ? trailingMean(this.#ring, R.powerRing) : live.power;
    const summary = this.#summary();
    const time = this.#times(now);
    const movingSec = ride ? (ride.shownMoving = Math.max(ride.shownMoving, summary.movingSec)) : 0;
    const frozen = ride?.cfg ?? null;
    const active = this.#isActive();
    return {
      ...summary,
      ...time,
      movingSec,
      state: this.#state,
      pauseReason: this.#pauseReason,
      startedAt: ride?.startedAt ?? null,
      power: live.power,
      power3s,
      power30s,
      cadence: live.cadence,
      speed: this.#liveSpeed(cfg, live, power3s),
      heartRate: live.heartRate,
      resistance: this.#levelIn(cfg),
      level: this.#levelIn(cfg),
      levels: cfg.levels,
      wkg: ratio(power3s, frozen?.weightKg ?? cfg.weightKg),
      pctFtp: percent(power3s, frozen?.ftp),
      hrPctMax: percent(live.heartRate, frozen?.maxHr),
      powerZone: active ? ride.powerTracker.state.zone : null,
      hrZone: active ? ride.hrTracker.state.zone : null,
      best: { ...summary.best, ...Object.fromEntries(R.prWindows.map((w) => [w, summary.best.power[w] ?? null])) },
      onTargetSec: ride?.goal?.type === 'zone' ? ride.onTargetSec : null,
      targetState: ride?.targetState ?? null,
      target: this.#targetInfo(),
      goal: goalProgress(ride?.goal ?? null, { movingSec, distanceM: summary.distanceM, kcal: summary.kcal }),
      workout: active ? runView(ride.wo) : null,   // 1.3: step, countdown, next (UX §7.24)
      hrSource: live.hrSource,
      hrStale: live.hrStale,
      hrMeasuring: live.hrMeasuring,
      hrSeenThisRide: ride?.hrSeen ?? false,
      dataAgeSec: this.#lastBikeAt === null ? null : Math.max(0, (now - this.#lastBikeAt) / 1000),
      pauseKind: this.#pauseKind(now),
      ...this.#lapInfo(time.elapsedSec),
      pedalling: this.#pedalling,
      lockout: this.#lockout,
      notNow: this.#lockout && this.#notNow,   // 3.14 (D56): armed by "Not now", not by a ride's end
      autoStartBlocked: this.autoStartBlocked,
      autoStartPending: this.autoStartPending,   // 3.14: a start asked about, else null
    };
  }

  /**
   * Every lap in LiveStats.lap shape, oldest first (Laps page table; the last one is the current lap).
   * @returns {object[]}
   */
  lapStats() {
    const ride = this.#ride;
    if (!ride) return [];
    const { elapsedSec } = this.#times(this.#clock());
    return ride.laps.map((_, k) => this.#lapStats(k, elapsedSec));
  }

  /**
   * JSON-safe copy of everything restore() needs to continue the ride (CONTRACT_CHANGES §3.5), null without a
   * ride. A pure read: call tick() first for an up-to-date snapshot.
   * @returns {object|null}
   */
  snapshot() {
    const ride = this.#ride;
    if (!ride) return null;
    const { cfg } = ride;
    const summary = this.#summary();
    return {
      kind: SNAPSHOT_KIND, v: SNAPSHOT_VERSION, savedAt: this.#clock(),
      state: this.#state, pauseReason: this.#pauseReason,
      startedAt: ride.startedAt, t0: ride.t0, cursor: this.#cursor, endedAt: ride.endedAt,
      pausedAt: ride.pausedAt, pendingFrom: ride.pending[0]?.s ?? null, lastPedalAt: this.#lastPedalAt,
      streams: structuredClone(ride.streams), laps: ride.laps.map((lap) => ({ ...lap })),
      goal: ride.goal ? { ...ride.goal } : null, level: this.#level, levels: cfg.levels,
      calibrationPct: cfg.calibrationPct, sources: { ...cfg.sources }, slots: { ...cfg.slots },
      ftp: cfg.ftp, ftpProvisional: cfg.ftpProvisional,
      profile: { weightKg: cfg.weightKg, maxHr: cfg.maxHr, restHr: cfg.restHr, hrZoneMethod: cfg.hrZoneMethod,
        maxHrSource: cfg.maxHrSource, age: cfg.age, sex: cfg.sex, heightCm: cfg.heightCm },
      rideSettings: { autoPause: cfg.autoPause, autoLapKm: cfg.autoLapKm, autoLapMin: cfg.autoLapMin },
      caps: structuredClone(cfg.caps), device: cfg.device ? { ...cfg.device } : null, source: cfg.source,
      onTargetSec: ride.onTargetSec, targetState: ride.targetState, targetCounts: { in: ride.tIn, out: ride.tOut },
      zoneTracker: { power: ride.powerTracker.state, hr: ride.hrTracker.state },
      bests: this.#records ? { ...this.#records } : null, prDone: [...ride.prDone],
      lockout: this.#lockout, hrSeenThisRide: ride.hrSeen, hrUsed: { ...ride.hrUsed }, gripHrClean: ride.gripHrClean,
      ring: [...this.#ring],
      preview: { movingSec: summary.movingSec, distanceM: summary.distanceM, kcal: summary.kcal },
    };
  }

  /**
   * A new recorder continuing a snapshot, paused (CONTRACT_CHANGES §3.1). Connections and capabilities start
   * unknown: wire them as for a fresh recorder.
   * @param {object} snapshot snapshot() result (JSON round trip fine)
   * @param {{ now?: () => number, getSettings?: () => object, pauseReason?: 'manual'|'auto'|'disconnect' }} [opts]
   * @returns {RideRecorder}
   */
  static restore(snapshot, { now, getSettings, pauseReason = 'manual', gripWarmup = true, askFirst = true } = {}) {
    const rec = new RideRecorder({ now, getSettings, gripWarmup, askFirst });
    rec.loadSnapshot(snapshot, { pauseReason });
    return rec;
  }

  /**
   * Continue a snapshot in this instance (listeners, connections, suppressions kept), paused. The ride's
   * pausedAt stays where it stopped; the pause clock (pauseSec, pauseKind, long-pause events) restarts now.
   * @param {object} snapshot
   * @param {{ pauseReason?: 'manual'|'auto'|'disconnect' }} [opts]
   * @returns {boolean} false when the snapshot is unusable
   */
  loadSnapshot(snapshot, { pauseReason = 'manual' } = {}) {
    if (!snapshot || typeof snapshot !== 'object' || !isNum(snapshot.startedAt)) return false;
    const prev = this.#state;
    const { ride, cursor } = rideFromSnapshot(snapshot, this.#clock());
    this.#ride = ride;
    this.#cursor = cursor;
    this.#level = clamp(Math.round(num(snapshot.level) ?? this.#level), 1, ride.cfg.levels);
    this.#startWorkout({ announce: false });   // 1.3: the workout continues in the step it was in (no event, level kept)
    this.#lastPedalAt = num(snapshot.lastPedalAt);
    this.#ring = (Array.isArray(snapshot.ring) ? snapshot.ring : []).slice(-R.powerRing).map((v) => num(v));
    this.setRecords(snapshot.bests);
    this.#state = 'paused';
    this.#pauseReason = oneOf(pauseReason, PAUSE_REASONS, 'manual');
    this.#pedalStreak = 0;
    this.#stopStreak = 0;
    this.#recent = [];
    this.#idleGoal = undefined;
    this.#dropAsk('blocked');   // 3.14: a ride carries on: nothing to ask about
    this.#setLockout(snapshot.lockout === true);
    this.#fire('state', { state: 'paused', reason: this.#pauseReason, prev, restored: true });
    this.#flush();
    return true;
  }

  // ---- private: plumbing --------------------------------------------------------------------------------

  #clock() {
    const t = this.#now();
    return isNum(t) ? t : Date.now();
  }

  #settings() {
    const s = this.#getSettings();
    return s && typeof s === 'object' ? s : DEFAULT_SETTINGS;
  }

  #isActive() {
    return this.#state === 'riding' || this.#state === 'paused';
  }

  #cfg() {
    return this.#isActive() ? this.#ride.cfg : this.#liveCfg();
  }

  /** The level a sample uses: manual levels stay inside the knob scale (bike.levels may shrink while idle). */
  #levelIn(cfg) {
    return cfg.sources.level === 'control' ? this.#level : clamp(this.#level, 1, cfg.levels);
  }

  #levels() {
    return this.#isActive() ? this.#ride.cfg.levels : levelsOf(this.#settings().bike?.levels);
  }

  #nextGoal() {
    return this.#idleGoal !== undefined ? this.#idleGoal : cleanGoal(this.#settings().goals?.ride);
  }

  #isDemo(settings) {
    return this.#info ? this.#info.protocol === 'sim' : settings.bike?.demo === true;
  }

  #effectiveCaps() {
    const caps = cleanCaps(this.#caps);
    for (const [k, seen] of Object.entries(this.#seen)) if (seen) caps[k] = true;
    return caps;
  }

  /** What a ride would use now (live display while idle): sources, knob scale, calibration, weight. */
  #liveCfg(at = this.#clock()) {
    const settings = this.#settings();
    const bike = obj(settings.bike);
    const caps = this.#effectiveCaps();
    return {
      caps,
      hasCadence: caps.cadence,
      sources: resolveSources(settings, caps, { hrmConnected: this.#hrmConnected, nowYear: yearOf(at) }),
      levels: levelsOf(bike.levels),
      calibrationPct: posNum(bike.powerCalibration) ?? 100,
      weightKg: posNum(settings.profile?.weightKg),
    };
  }

  /** Everything frozen at ride start (CONTRACT_CHANGES §3.2 "Frozen at start", D1). */
  #freezeCfg(at, goal = null) {
    const settings = this.#settings();
    const base = this.#liveCfg(at);
    const profile = obj(settings.profile);
    // 2.11.0: a heart-rate zone ride on the automatic screen makes heart rate the big number (the rider's own layout
    // stays as it is)
    const primary = goal?.type === 'zone' && goal.by === 'hr' && !settings.display?.layout ? 'hr'
      : settings.display?.primary;
    const ride = obj(settings.ride);
    const lapRule = nextLapRule(settings, goal);   // 2.14.1: the ride's own laps, 2.14.2: its workout's, or the setting
    const ftp = effectiveFtp(profile);
    return {
      ...base,
      slots: assignSlots({ sources: base.sources, capabilities: base.caps, primary, layout: settings.display?.layout }),
      ftp: ftp?.watts ?? null,
      ftpProvisional: ftp?.provisional === true,
      maxHr: effectiveMaxHr(profile, at),   // D54: the age on the ride's day
      restHr: posNum(profile.restHr),
      hrZoneMethod: effectiveHrZoneMethod(profile),
      maxHrSource: maxHrSource(profile, at),
      age: ageOn(profile, at),
      sex: oneOf(profile.sex, ['male', 'female']),
      heightCm: posNum(profile.heightCm),
      autoPause: ride.autoPause !== false,
      autoLapKm: lapRule.from !== 'setting' ? lapRule.km : posNum(ride.autoLapKm) ?? 0,   // the setting as it was
      autoLapMin: lapRule.from !== 'setting' ? lapRule.min : posNum(ride.autoLapMin) ?? 0,   // (both may be set)
      device: this.#info ? { ...this.#info } : null,
      source: this.#isDemo(settings) ? 'sim' : 'bike',
    };
  }

  #fire(type, payload) {
    this.#outbox.push([type, payload]);
  }

  /**
   * Deliver queued events in order; a nested call (from a listener) leaves them to the running loop. 3.14 (D56): a
   * start asked about that is due once 'autostart-due' was delivered — no listener started it (with a session's goal)
   * or dropped it — starts here, as it is.
   */
  #flush() {
    if (this.#flushing) return;
    this.#flushing = true;
    try {
      for (;;) {
        while (this.#outbox.length) {
          const [type, payload] = this.#outbox.shift();
          this.emit(type, payload);
        }
        if (!this.#ask?.due || this.#isActive()) break;
        this.#startAsk('auto');
      }
    } finally {
      this.#flushing = false;
    }
  }

  #setLockout(on, notNow = false) {
    this.#notNow = on && notNow;
    if (this.#lockout === on) return;
    this.#lockout = on;
    this.#fire('lockout', { active: on });
  }

  #clear() {
    this.#ride = null;
    this.#state = 'idle';
    this.#pauseReason = null;
    this.#pedalStreak = 0;
    this.#idleGoal = undefined;
    this.#dropAsk('cancel');   // 3.14: reset() takes a start asked about away too
  }

  /**
   * One device-counter reading (D5). A baseline only: the first reading, the first after a (re)connect, or one
   * after more than counterGapMs of silence (that delta may span stale or paused seconds, e.g. a frozen page).
   * A value stamped before the current baseline is out of order and ignored (it would be counted twice).
   */
  #counter(key, value, at, first) {
    const c = this.#counters[key];
    this.#seen[key] = true;
    c.present = true;
    if (c.prevAt !== null && at < c.prevAt) return;
    if (first || c.prev === null || value < 0 || at - c.prevAt > R.counterGapMs) {
      Object.assign(c, { prev: Math.max(0, value), prevAt: at });
      return;
    }
    const step = counterStep(c.prev, value, perSecOf(key) * Math.max(1, (at - c.prevAt) / 1000));
    if (step) c.queue.push({ at, from: c.prevAt, d: step });
    Object.assign(c, { prev: value, prevAt: at });
  }

  /**
   * Counter increments received before the tick's end (late ones included); null while the bike sends none.
   * More than the covered time can hold (30 m / 2 kcal per second, D5) is a burst of queued notifications —
   * e.g. delivered at once after a frozen page — and counts 0.
   */
  #takeIncrements(key, end) {
    const c = this.#counters[key];
    let sum = 0;
    let from = Infinity;
    let to = -Infinity;
    c.queue = c.queue.filter((x) => {
      if (x.at >= end) return true;
      sum += x.d;
      from = Math.min(from, x.from);
      to = Math.max(to, x.at);
      return false;
    });
    if (!c.present) return null;
    return sum <= perSecOf(key) * Math.max(1, (to - from) / 1000) ? sum : 0;
  }

  #prune(now) {
    const from = Math.min(this.#cursor, now) - R.bufferMs;
    for (const buf of Object.values(this.#buf)) pruneBefore(buf, from);
  }

  // ---- private: tick processing -------------------------------------------------------------------------

  #advance() {
    const now = this.#clock();
    let n = 0;
    while (this.#cursor + R.tickMs <= now) {
      this.#skipAhead(now);
      const start = this.#cursor;
      this.#cursor = start + R.tickMs;
      this.#processTick(start, this.#cursor);
      n += 1;
    }
    this.#prune(now);
    return n;
  }

  /** Not riding and far behind (frozen page): skip ticks no buffered reading can reach; they count as stopped. */
  #skipAhead(now) {
    if (this.#state === 'riding') return;
    const behind = Math.floor((now - this.#cursor) / R.tickMs);
    if (behind <= R.catchUpSec + 5) return;
    const skip = behind - R.catchUpSec;
    this.#cursor += skip * R.tickMs;
    this.#stopStreak += skip;
    this.#pedalStreak = 0;
    this.#pedalling = false;
    this.#recent = [];
    this.#ring = [];
    this.#dropAsk('stopped');   // 3.14: the seconds skipped count as stopped
    for (const c of Object.values(this.#counters)) c.queue = c.queue.filter((x) => x.at >= this.#cursor);
    if (this.#lockout && this.#stopStreak >= R.lockoutClearSec) this.#setLockout(false);
  }

  #processTick(s, e) {
    const active = this.#isActive();
    const c = this.#sample(s, e, this.#cfg());
    this.#ring.push(c.displayPower);
    if (this.#ring.length > R.powerRing) this.#ring.shift();
    c.power3s = trailingMean(this.#ring, 3);
    this.#pedalling = c.pedalling;
    if (c.pedalling) this.#lastPedalAt = e;
    this.#pedalStreak = c.pedalling ? this.#pedalStreak + 1 : 0;
    this.#stopStreak = c.stopped ? this.#stopStreak + 1 : 0;
    this.#recent.push(c);
    if (this.#recent.length > RECENT_TICKS) this.#recent.shift();
    if (active) this.#trackZones(c);
    if (this.#state === 'riding') this.#tickRiding(c);
    else if (this.#state === 'paused') this.#tickPaused(c);
    else this.#tickIdle(c);
  }

  /** Raw values of the tick [s, e): latest valid, fresh value per field (D5). */
  #sample(s, e, cfg) {
    const F = R.freshMs;
    const b = this.#buf;
    const strap = latestFresh(b.hrStrap, e, F.hr);
    const grips = latestFresh(b.hrBike, e, F.hr);
    const c = {
      s, e,
      cadence: latestFresh(b.cadence, e, F.cadence),
      bikePower: latestFresh(b.power, e, F.power),
      bikeSpeed: latestFresh(b.speed, e, F.speed),
      hr: strap ?? grips,
      hrSrc: strap !== null ? 'strap' : grips !== null ? 'grips' : null,
      level: this.#tickLevel(e, cfg),
      dDist: this.#takeIncrements('distance', e),
      dEnergy: this.#takeIncrements('energy', e),
    };
    c.displayPower = displayPower(c, cfg);
    c.pedalling = isPedalling(c, cfg);
    c.stopped = isStopped(c, cfg);
    return c;
  }

  #tickLevel(e, cfg) {
    if (cfg.sources.level !== 'control') return this.#levelIn(cfg);
    const reported = latestFresh(this.#buf.resistance, e, Infinity);
    if (reported !== null) this.#level = reported;
    return this.#level;
  }

  #trackZones(c) {
    const ride = this.#ride;
    ride.powerTracker.update(c.power3s, ride.zones.power, ride.cfg.ftp);
    ride.hrTracker.update(c.hr, ride.zones.hr, ride.cfg.maxHr);
    if (c.hr !== null) ride.hrSeen = true;
  }

  /**
   * Idle or finished: lock-out clearing and auto-start — without asking, at once with the 2 pedalling seconds
   * back-filled; 3.14 (D56), asking first: a question after 4 pedalling seconds, then #tickAsk.
   */
  #tickIdle(c) {
    if (this.#lockout && this.#stopStreak >= R.lockoutClearSec) this.#setLockout(false);
    if (this.#ask) {
      this.#tickAsk(c);
      return;
    }
    if (!this.#askFirst) {
      if (this.#pedalStreak < R.autoStartSamples || !this.#canAutoStart()) return;
      const backfill = this.#recent.slice(-R.autoStartSamples);
      this.#begin(backfill[0].s, 'auto');
      this.#fire('autostart', { startedAt: this.#ride.startedAt });
      for (const tick of backfill) this.#commit(tick);
      return;
    }
    const plan = this.#askPlan();
    if (this.#pedalStreak < plan.after || !this.#canAutoStart()) return;
    const ticks = this.#recent.slice(-plan.after);
    this.#ask = { since: ticks[0].s, ticks, due: false, after: plan.after, wait: plan.wait };
    const { since, dueAt } = this.autoStartPending;
    this.#fire('autostart-ask', { since, dueAt, mode: plan.mode });
    if (plan.wait === 0) {   // 'start': no question, the first choice now (the listener chooses it, else #flush)
      this.#ask.due = true;
      this.#fire('autostart-due', { since });
    }
  }

  /**
   * 3.14.1 (D56): the timing of a question, read from Settings › Bike rides when it is asked (a question keeps its own):
   * the pedalling seconds before it (`after`, ≤ the ticks kept) and the seconds to answer (`wait`: 0 starts at once,
   * Infinity waits for a tap).
   */
  #askPlan() {
    const plan = autoStartPlan(this.#settings().ride);
    return { mode: plan.mode, after: Math.min(plan.afterSec, RECENT_TICKS), wait: plan.waitSec };
  }

  /**
   * 3.14 (D56): a second of the start asked about — kept for the back-fill. Auto-start switched off, blocked or
   * locked out drops it; so do 3 stopped seconds before it is due. Due after the seconds to answer (6, or Settings ›
   * Riding's; never when it waits for a tap): 'autostart-due', and #flush starts it unless a listener did. Seconds after it was due reach here only in a burst (a frozen page
   * catching up, the events not delivered yet): they are kept too, and a third stopped one starts the ride as it is
   * right then — that second pauses it, as it would have paused the ride begun on time.
   */
  #tickAsk(c) {
    const ask = this.#ask;
    if (!this.#canAutoStart()) {
      this.#dropAsk('blocked');
      return;
    }
    ask.ticks.push(c);
    if (ask.due) {
      if (this.#stopStreak >= R.autoPauseSamples) this.#startAsk('auto');
      return;
    }
    if (this.#stopStreak >= R.askDropSec) {
      this.#dropAsk('stopped');
      return;
    }
    if (ask.ticks.length >= ask.after + ask.wait) {   // never when it waits for a tap (Infinity)
      ask.due = true;
      this.#fire('autostart-due', { since: ask.since });
    }
  }

  /** 3.14: the question goes ('autostart-drop' { reason }); nothing when none is asked. */
  #dropAsk(reason) {
    if (!this.#ask) return;
    this.#ask = null;
    this.#fire('autostart-drop', { reason });
  }

  /**
   * 3.14 (D56): the ride asked about begins at its first pedalling second; every second since goes through the
   * riding path (zones, held stopped seconds, the auto-pause), as if it had started then.
   * @param {'auto'|'manual'} reason
   */
  #startAsk(reason) {
    const ask = this.#ask;
    this.#ask = null;
    this.#begin(ask.since, reason);
    if (reason === 'auto') this.#fire('autostart', { startedAt: this.#ride.startedAt });
    for (const tick of ask.ticks) {
      if (this.#state !== 'riding') break;   // never before the last: 3 stopped seconds drop or start it (#tickAsk)
      this.#trackZones(tick);
      this.#tickRiding(tick);
    }
  }

  #canAutoStart() {
    return this.#bikeConnected && !this.autoStartBlocked && this.#settings().ride?.autoStart !== false;
  }

  /** Riding: stopped seconds wait (≤ 2) until a third one pauses the ride, else they are recorded. */
  #tickRiding(c) {
    const ride = this.#ride;
    if (ride.cfg.autoPause && c.stopped) {
      ride.pending.push(c);
      if (ride.pending.length >= R.autoPauseSamples) this.#autoPause();
      return;
    }
    this.#flushPending();
    this.#commit(c);
  }

  #tickPaused() {
    const ride = this.#ride;
    this.#checkLongPause();
    if (this.#pauseReason !== 'manual') {
      if (this.#pedalStreak >= R.autoResumeSamples && this.#bikeConnected) this.#autoResume();
      return;
    }
    if (this.#pedalStreak >= R.nudgeSec && !ride.nudged) {
      ride.nudged = true;
      this.#fire('nudge', { kind: 'pedalling-while-paused' });
    }
  }

  #checkLongPause() {
    const ride = this.#ride;
    for (const minutes of R.longPauseMin) {
      if (ride.longPause.includes(minutes) || this.#cursor - ride.pauseFrom < minutes * 60_000) continue;
      ride.longPause.push(minutes);
      this.#fire('long-pause', { minutes });
    }
  }

  #begin(t0, reason) {
    const prev = this.#state;
    const goal = this.#nextGoal();
    const cfg = this.#freezeCfg(t0, goal);
    this.#level = clamp(this.#level, 1, cfg.levels);
    this.#ride = newRide(cfg, t0, goal);
    this.#idleGoal = undefined;
    this.#state = 'riding';
    this.#pauseReason = null;
    this.#pedalStreak = 0;
    this.#setLockout(false);
    this.#fire('state', { state: 'riding', reason, prev });
    this.#startWorkout({ announce: true });   // 1.3: a workout goal starts with its first step
  }

  #autoPause() {
    const at = this.#ride.pending[0].s;
    this.#ride.pending = [];
    this.#enterPause('auto', at);
    this.#fire('autopause', { pausedAt: at });
  }

  #autoResume() {
    const backfill = this.#recent.slice(-R.autoResumeSamples);
    this.#leavePause('auto');
    this.#fire('autoresume', { samples: backfill.length });
    for (const c of backfill) this.#commit(c);
  }

  /** Riding → paused, or paused → a stronger reason ('state' { state: 'paused', reason, prev: 'paused' }). */
  #pauseFor(reason) {
    if (this.#state === 'riding') {
      this.#pauseRiding(reason);
      return true;
    }
    if (this.#state !== 'paused' || PAUSE_RANK[reason] <= PAUSE_RANK[this.#pauseReason]) return false;
    this.#pauseReason = reason;
    this.#pedalStreak = 0;
    this.#fire('state', { state: 'paused', reason, prev: 'paused' });
    return true;
  }

  /** Riding → paused; held stopped seconds become paused time (the pause began with the first of them). */
  #pauseRiding(reason) {
    const ride = this.#ride;
    const at = ride.pending.length ? ride.pending[0].s : this.#clock();
    ride.pending = [];
    this.#enterPause(reason, at);
  }

  #enterPause(reason, at) {
    const prev = this.#state;
    Object.assign(this.#ride, { pausedAt: at, pauseFrom: at, nudged: false, longPause: [] });
    this.#state = 'paused';
    this.#pauseReason = reason;
    this.#pedalStreak = 0;
    this.#fire('state', { state: 'paused', reason, prev });
  }

  #leavePause(reason) {
    Object.assign(this.#ride, { pausedAt: null, pauseFrom: null });
    this.#state = 'riding';
    this.#pauseReason = null;
    this.#pedalStreak = 0;
    this.#fire('state', { state: 'riding', reason, prev: 'paused' });
  }

  #applyGoal(goal) {
    const ride = this.#ride;
    const zone = (g) => (g?.type === 'zone' ? `${g.by === 'hr' ? 'h' : 'p'}${g.zone}` : null);
    if (zone(goal) !== zone(ride.goal)) Object.assign(ride, { targetState: null, tIn: 0, tOut: 0, onTargetSec: 0 });
    ride.goal = goal;
    ride.band = zoneBand(goal, ride.cfg);
    // 1.3: a workout chosen while paused follows the moving time so far (its current step starts, unless it is the
    // workout already running); any other goal ends the workout (its laps stay)
    const running = ride.wo?.workout?.id ?? null;
    this.#startWorkout({ announce: goal?.type !== 'workout' || goal.workout?.id !== running });
  }

  // ---- private: samples ---------------------------------------------------------------------------------

  #flushPending() {
    const held = this.#ride.pending;
    this.#ride.pending = [];
    for (const c of held) this.#commit(c);
  }

  /** Append one 1 Hz sample with the ride's frozen sources (CONTRACT_CHANGES §3.3). */
  #commit(c) {
    const ride = this.#ride;
    const { cfg, streams: st } = ride;
    const i = st.t.length;
    const power = samplePower(c, cfg);
    const speed = sampleSpeed(c, cfg, power);
    st.t.push(Math.round((c.s - ride.t0) / R.tickMs));
    st.power.push(power);
    st.cadence.push(c.cadence);
    st.speed.push(speed);
    st.hr.push(c.hr);
    st.distance.push((i ? st.distance[i - 1] : 0) + sampleDistance(c, cfg, speed));
    st.kcal.push((i ? st.kcal[i - 1] : 0) + sampleKcal(c, cfg, power));
    st.resistance.push(c.level);
    rollPush(ride.rolling, power);
    ride.version += 1;
    if (c.hr !== null) {
      ride.hrSeen = true;
      ride.hrUsed[c.hrSrc] = true;
    }
    const moving = isMoving(c.cadence, power, speed, cfg.hasCadence);
    if (moving) {
      ride.lapMoving += 1;
      ride.movingAll += 1;
    }
    this.#updateTarget(c.power3s, moving, c.hr);
    this.#checkLivePr();
    if (ride.wo) this.#workoutSecond(i, c, moving);   // 1.3: a workout's steps start laps
    // 2.13.6: the auto lap and the alert laps also on a workout ride (a long step gets its 5 km laps)
    this.#checkAutoLap(i, c, moving);
    this.#checkAlertLap(i, c, moving);
    this.#fireSample(i);
  }

  #fireSample(index) {
    if (!this.listenerCount('sample')) return;
    let stats = null;
    const read = () => (stats ??= this.stats());
    this.#fire('sample', { index, get stats() { return read(); } });
  }

  /**
   * On-target seconds (moving, 3-s power in [low, high)) and the target chip state. 2.11.0: a heart-rate zone ride
   * uses this second's heart rate and a margin of 2 % of max HR; a second without one (grips let go, the console still
   * measuring) counts nothing and leaves the state as it is.
   */
  #updateTarget(power3s, moving, hr = null) {
    const ride = this.#ride;
    const band = ride.band;
    if (!band) return;
    const byHr = band.by === 'hr';
    if (byHr && !isNum(hr)) return;
    const p = byHr ? hr : power3s ?? 0;
    const low = byHr ? band.lowBpm : band.lowW;
    const high = byHr ? band.highBpm : band.highW;
    const margin = byHr ? R.hrTargetMarginRatio * (ride.cfg.maxHr ?? 0) : R.targetMarginRatio * ride.cfg.ftp;
    const inside = p >= low && p < high;
    const outside = p < low - margin || p >= high + margin;
    if (inside && moving) ride.onTargetSec += 1;
    ride.tIn = inside ? ride.tIn + 1 : 0;
    ride.tOut = outside ? ride.tOut + 1 : 0;
    const side = inside ? 'in' : p >= high ? 'above' : 'below';
    const next = nextTargetState(ride.targetState, side, ride.tIn, ride.tOut);
    if (next === ride.targetState) return;
    const prev = ride.targetState;
    ride.targetState = next;
    this.#fire('target', { state: next, prev });
  }

  /** Live PR: a rolling best beating the previous all-time best at whole watts, once per window per ride. */
  #checkLivePr() {
    const ride = this.#ride;
    const bests = this.#records;
    if (!bests || ride.cfg.source === 'sim') return;
    for (const w of R.prWindows) {
      const watts = ride.rolling.max[w];
      if (watts === null || bests[w] === null || ride.prDone.includes(w)) continue;
      if (Math.round(watts) <= Math.round(bests[w])) continue;
      ride.prDone.push(w);
      this.#fire('pr', { window: w, watts, prev: bests[w] });
    }
  }

  /**
   * Auto lap on the sample that reaches the next mark: k × the interval of moving time or distance from the ride
   * start (2.13.6, like the alert laps). A lap tapped, deleted or alert-made in between never moves the marks: every
   * 5 km lap lands on 5, 10, 15 km. A lap that began ≤ 3 s ago is not closed again (no lap of a few seconds).
   */
  #checkAutoLap(i, c, moving) {
    const ride = this.#ride;
    const { autoLapMin, autoLapKm } = ride.cfg;
    if (!(autoLapMin > 0) && !(autoLapKm > 0)) return;
    const hit = this.#crossing(i, moving, { timeSec: autoLapMin > 0 ? autoLapMin * 60 : null,
      distanceM: autoLapKm > 0 ? autoLapKm * 1000 : null });
    if (hit.timeSec === null && hit.distanceM === null) return;
    const lap = ride.laps[ride.laps.length - 1];
    if (i + 1 - lap.startIdx <= ALERT_RULES.combineSec) return;
    this.#closeLap(i + 1, Math.round((c.e - ride.t0) / R.tickMs), true, false, hit.distanceM !== null ? 'distance' : 'time');
  }

  /** The marks (k × interval from the ride start) this sample reached, as alertCrossing() finds them. */
  #crossing(i, moving, cfg) {
    const ride = this.#ride;
    const dist = ride.streams.distance;
    const prev = { movingSec: ride.movingAll - (moving ? 1 : 0), distanceM: i > 0 ? dist[i - 1] : 0 };
    return alertCrossing(prev, { movingSec: ride.movingAll, distanceM: dist[i] }, cfg);
  }

  /**
   * 2.10.0: a time or distance alert that also starts a lap (settings.alerts.timeLap / distanceLap, read now) closes
   * the lap on the sample that reaches its boundary — the alert's own boundary: k × the interval of moving time or
   * distance from the ride start, as alertCrossing() finds it. A lap that began ≤ 3 s ago (the other alert's lap, a
   * tap, an auto lap) is not closed again: no lap of a few seconds.
   */
  #checkAlertLap(i, c, moving) {
    const cfg = alertLapConfig(this.#settings());
    if (cfg.timeSec === null && cfg.distanceM === null) return;
    const ride = this.#ride;
    const hit = this.#crossing(i, moving, cfg);
    if (hit.timeSec === null && hit.distanceM === null) return;
    const lap = ride.laps[ride.laps.length - 1];
    if (i + 1 - lap.startIdx <= ALERT_RULES.combineSec) return;
    this.#closeLap(i + 1, Math.round((c.e - ride.t0) / R.tickMs), true, false, 'alert');
  }

  /** Close the current lap at endIdx; the next one starts there, with what started it (LAP_TRIGGERS). */
  #closeLap(endIdx, startT, auto, workout = false, trigger = null) {
    const ride = this.#ride;
    const lap = ride.laps[ride.laps.length - 1];
    lap.endIdx = endIdx;
    ride.laps.push({ index: lap.index + 1, startIdx: endIdx, endIdx: null, startT, ...(trigger ? { trigger } : {}) });
    ride.lapMoving = 0;
    ride.version += 1;
    const closed = { ...lap, auto, manual: !auto, ...(workout ? { workout: true } : {}),   // 1.3: a workout step's lap
      stats: this.#lapStats(ride.laps.length - 2, null) };
    this.#fire('lap', closed);
    return closed;
  }

  // ---- private: guided workouts (1.3, UX §7.24, ARCHITECTURE §10 D20) -------------------------------------------

  /**
   * Follow the ride's workout goal, if it has one: resolved against the usual knob level (settings.bike.level) and
   * stored resolved on the ride goal, on the ride's moving time so far. `announce`: its current step starts now
   * (the knob level is set and 'workout-step' fires); a restored ride continues without either.
   */
  #startWorkout({ announce }) {
    const ride = this.#ride;
    ride.wo = null;
    if (ride.goal?.type !== 'workout' || !ride.goal.workout) return;
    const base = num(this.#settings().bike?.level) ?? this.#level;
    const workout = resolveWorkout(ride.goal.workout, { base, levels: ride.cfg.levels });
    ride.goal = { ...ride.goal, workout };
    const run = createRun(workout, { moving: movingFrom(ride, 0) });
    ride.wo = run;
    if (run.done) run.endIdx = this.#workoutEndIdx();
    else if (announce) this.#enterStep(run.index, this.#cursor);
  }

  /** One recorded second of a workout ride: a new step (its knob level, maybe its lap), the end, the after-lap. */
  #workoutSecond(i, c, moving) {
    const ride = this.#ride;
    const run = ride.wo;
    const ev = advanceRun(run, moving);
    run.lastAt = c.e;
    if (ev.lap) this.#closeLap(i + 1, Math.round((c.e - ride.t0) / R.tickMs), true, true, 'step');
    if (ev.step !== null) this.#enterStep(ev.step, c.e);
    if (ev.done) {
      run.endIdx = i + 1;
      this.#fire('workout-done', { count: run.workout.steps.length, totalSec: run.total, at: c.e });
    }
    if (ev.split) this.#splitAfterWorkout();
  }

  /** A step starts: the app's knob level becomes the step's (as if the rider turned the knob; −/+ win until the next). */
  #enterStep(index, at) {
    const ride = this.#ride;
    const steps = ride.wo.workout.steps;
    const step = steps[index];
    if (!step) return;
    if (ride.cfg.sources.level !== 'control' && isNum(step.level)) this.#level = clamp(step.level, 1, ride.cfg.levels);
    const copy = (s) => (s ? { ...s, cadence: s.cadence ? [...s.cadence] : null } : null);
    this.#fire('workout-step', { index, count: steps.length, step: copy(step), next: copy(steps[index + 1]),
      level: this.#levelIn(ride.cfg), at });
  }

  /** A minute past the end the rest of the ride becomes a lap of its own, from the end (a few seconds stay in the last). */
  #splitAfterWorkout() {
    const ride = this.#ride;
    const end = ride.wo.endIdx ?? this.#workoutEndIdx();
    const lap = ride.laps[ride.laps.length - 1];
    if (!isNum(end) || end <= lap.startIdx || end >= ride.streams.t.length) return;
    this.#closeLap(end, Math.round(ride.streams.t[end - 1]) + 1, true, true, 'step');
    ride.lapMoving = movingFrom(ride, end);
  }

  /** Streams length at the moment the workout's moving time was complete (a restored ride), else null. */
  #workoutEndIdx() {
    const ride = this.#ride;
    const st = ride.streams;
    let n = 0;
    for (let i = 0; i < st.t.length; i += 1) {
      if (isMoving(st.cadence[i], st.power[i], st.speed[i], ride.cfg.hasCadence)) n += 1;
      if (n >= ride.wo.total) return i + 1;
    }
    return null;
  }

  // ---- private: finishing -------------------------------------------------------------------------------

  /** Ride record (CONTRACT_CHANGES §6.1, schema 2); achievements are added by the app. */
  #buildRide(autoFinished) {
    const ride = this.#ride;
    const { cfg, streams } = ride;
    const profile = summaryProfile(cfg);
    const extras = {
      elapsedSec: ride.finalElapsed,
      pausedSec: ride.finalElapsed - streams.t.length,
      onTargetSec: ride.goal?.type === 'zone' ? ride.onTargetSec : null,
      rpe: null,
    };
    const out = {
      id: `r${ride.startedAt}`,
      startedAt: ride.startedAt,
      endedAt: ride.endedAt,
      name: rideName(ride.startedAt, ride.goal),
      notes: '',
      rpe: null,
      source: cfg.source,
      device: { name: cfg.device?.name ?? null, protocol: cfg.device?.protocol ?? null },
      summary: summarize(streams, profile, extras),
      laps: this.#finalLaps(profile),
      goal: ride.goal ? { ...ride.goal } : null,
      sources: { ...cfg.sources, hr: usedHrSource(ride.hrUsed, cfg.sources.hr) },
      calibrationPct: cfg.calibrationPct,
      levels: cfg.levels,
      achievements: [],
      autoFinished,
      ...(gripCleanLevel(ride.gripHrClean) > 0 ? { gripHrClean: ride.gripHrClean } : {}),   // D19: the cleanup's mark
      schema: 2,
    };
    if (cfg.sources.power === 'estimate') out.powerModel = POWER_MODEL_ID;
    return out;
  }

  /** Laps with closed exclusive endIdx and their summaries; a trailing lap without samples is dropped. */
  #finalLaps(profile) {
    const ride = this.#ride;
    const n = ride.streams.t.length;
    let laps = ride.laps.map((lap) => ({ ...lap, endIdx: lap.endIdx ?? n }));
    if (laps.length > 1 && laps[laps.length - 1].startIdx >= n) laps = laps.slice(0, -1);
    laps[laps.length - 1].endIdx = n;
    return laps.map((lap, k) => {
      const endT = k + 1 < laps.length ? laps[k + 1].startT : ride.finalElapsed;
      const elapsedSec = Math.max(lap.endIdx - lap.startIdx, endT - lap.startT);
      const summary = summarize(sliceStreams(ride.streams, lap.startIdx, lap.endIdx), profile, { elapsedSec });
      return { index: lap.index, startIdx: lap.startIdx, endIdx: lap.endIdx, startT: lap.startT,
        ...(lap.trigger ? { trigger: lap.trigger } : {}), summary };
    });
  }

  // ---- private: live stats ------------------------------------------------------------------------------

  #cache() {
    const ride = this.#ride;
    if (ride.cache?.version !== ride.version) ride.cache = { version: ride.version, summary: null, laps: new Map() };
    return ride.cache;
  }

  /** Summary of the recorded samples (cached per sample); wall-clock fields are replaced by stats(). */
  #summary() {
    const ride = this.#ride;
    if (!ride) return summarize(emptyStreams());
    const cache = this.#cache();
    cache.summary ??= summarize(ride.streams, summaryProfile(ride.cfg));
    return cache.summary;
  }

  #lapSummary(lap) {
    const ride = this.#ride;
    const n = ride.streams.t.length;
    const end = lap.endIdx ?? n;
    if (lap.startIdx === 0 && end === n) return this.#summary();
    const store = lap.endIdx !== null ? ride.closedLaps : this.#cache().laps;
    if (!store.has(lap.index)) {
      store.set(lap.index, summarize(sliceStreams(ride.streams, lap.startIdx, end), summaryProfile(ride.cfg)));
    }
    return store.get(lap.index);
  }

  /** LiveStats.lap shape; elapsedSec = wall clock from the lap start to the next lap (or now). */
  #lapStats(k, elapsedNow) {
    const ride = this.#ride;
    const lap = ride.laps[k];
    const next = ride.laps[k + 1];
    const samples = (lap.endIdx ?? ride.streams.t.length) - lap.startIdx;
    const endT = next ? next.startT : elapsedNow ?? lap.startT + samples;
    return lapView(lap, this.#lapSummary(lap), Math.max(samples, endT - lap.startT));
  }

  #lapInfo(elapsedSec) {
    const ride = this.#ride;
    if (!ride) return { lap: null, prevLap: null, lapCount: 0 };
    const k = ride.laps.length - 1;
    return {
      lap: this.#lapStats(k, elapsedSec),
      prevLap: k > 0 ? this.#lapStats(k - 1, elapsedSec) : null,
      lapCount: k + 1,
    };
  }

  /** elapsedSec / pausedSec over processed ticks (held stopped seconds are neither), pauseSec = pause clock. */
  #times(now) {
    const ride = this.#ride;
    if (!ride) return { elapsedSec: 0, pausedSec: 0, pauseSec: 0 };
    const n = ride.streams.t.length;
    if (ride.finalElapsed !== null) {
      return { elapsedSec: ride.finalElapsed, pausedSec: ride.finalElapsed - n, pauseSec: 0 };
    }
    const held = n + ride.pending.length;
    const elapsedSec = Math.max(held, Math.round((this.#cursor - ride.t0) / R.tickMs));
    const paused = this.#state === 'paused' && isNum(ride.pauseFrom);
    const pauseSec = paused ? Math.max(0, Math.floor((now - ride.pauseFrom) / 1000)) : 0;
    return { elapsedSec, pausedSec: elapsedSec - held, pauseSec };
  }

  /** 'short' while auto-paused < 10 s, else 'sheet' (manual and disconnect pauses at once); null when not paused. */
  #pauseKind(now) {
    if (this.#state !== 'paused') return null;
    if (this.#pauseReason !== 'auto') return 'sheet';
    return now - this.#ride.pauseFrom < R.shortPauseSec * 1000 ? 'short' : 'sheet';
  }

  #liveValues(now, cfg) {
    const F = R.freshMs;
    const b = this.#buf;
    const raw = latestFresh(b.cadence, now, F.cadence);
    const cadence = raw ?? (cfg.hasCadence ? 0 : null);
    const strap = latestFresh(b.hrStrap, now, F.hr);
    const heartRate = strap ?? latestFresh(b.hrBike, now, F.hr);
    const expected = this.#hrmConnected ? 'strap' : cfg.caps.heartRate ? 'grips' : null;
    const hrSource = strap !== null ? 'strap' : heartRate !== null ? 'grips' : expected;
    const bikePower = latestFresh(b.power, now, F.power);
    return {
      cadence,
      power: displayPower({ cadence, bikePower, level: this.#levelIn(cfg) }, cfg),
      bikeSpeed: latestFresh(b.speed, now, F.speed),
      heartRate,
      hrSource,
      hrStale: heartRate === null && hrSource !== null,
      // 1.2: the hands are on the grips but the console is still counting up from its default (UX §7.22)
      hrMeasuring: heartRate === null && hrSource === 'grips' && this.#gripHr.measuring(now, F.hr),
    };
  }

  #liveSpeed(cfg, live, power3s) {
    switch (cfg.sources.speed) {
      case 'bike': return live.bikeSpeed ?? 0;
      case 'cadence': return cadenceSpeedKmh(live.cadence);
      case 'virtual': return virtualSpeedKmh(power3s, { massKg: (cfg.weightKg ?? 75) + 9 });
      default: return null;
    }
  }

  /**
   * Zone rides: { zone, lowW, highW, midW, recipe } (recipe only for estimated power); 2.11.0: a heart-rate zone
   * ride { zone, by: 'hr', lowBpm, highBpm } (highBpm Infinity in zone 5).
   */
  #targetInfo() {
    const ride = this.#ride;
    if (!ride?.band) return null;
    const { cfg, band } = ride;
    if (band.by === 'hr') return { zone: ride.goal.zone, by: 'hr', lowBpm: band.lowBpm, highBpm: band.highBpm };
    const recipe = cfg.sources.power === 'estimate'
      ? powerRecipe(band, { levels: cfg.levels, calibrationPct: cfg.calibrationPct, currentLevel: this.#level })
      : null;
    return { zone: ride.goal.zone, lowW: band.lowW, highW: band.highW, midW: band.midW, recipe };
  }
}

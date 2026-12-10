// The strength record's summary (2.0 F2; ARCHITECTURE §10 D38, PLAN §3.1, §2-A #30): derived from the sets, never
// typed in — elapsed, active (work + get-ready + switches + each rest up to its plan + 60 s), paused, work and rest
// seconds; done sets and reps; volume (pairs count twice; null without weights); calories (MET × weight × active
// hours, or Keytel from a strap, always "est."); load (session-RPE 100 × h × (RPE/10)² once rated, else estimated from
// the workout's intensity: loadSource 'est'); heart rate. `needsRepair()` spots a summary an older app's "Recalculate
// all rides" rewrote (js/data/strength-repair.js rebuilds it). Pure: no DOM, no clock.
//
// The same numbers come out of the engine's result at the end of a workout and out of the saved record later (the
// repair pass): everything is read from the record's own fields — the clock's totals (`strength.totals`, the numbers
// the player showed), else the sets (t0, t1, sec, rest, restBefore, status), the workout as run, the start and end —
// never from the engine's step queue.

import { DONE_STATUSES } from '../core/activity.js';
import { ageOn } from '../core/settings.js';
import { exerciseById } from '../core/exercises.js';
import { restAfter } from '../core/strength.js';
import { kcalFromHr } from '../ride/power-model.js';
import { hrZones, zoneOf } from '../ride/metrics.js';

/**
 * @typedef {{
 *   elapsedSec: number, movingSec: number, pausedSec: number, workSec: number, restSec: number,
 *   sets: number, reps: number, volumeKg: number|null,
 *   kcal: number|null, kcalSource: 'met'|'hr'|null,
 *   avgHr: number|null, maxHr: number|null, hrCoverage: number|null, hrZoneSecs: number[]|null,
 *   load: number|null, loadSource: 'rpe'|'est'|null,
 *   weightKg: number|null, profileMaxHr: number|null, distanceM: null,
 * }} StrengthSummary  `summary` of a strength record (movingSec = ACTIVE time, workSec = work steps only;
 *   kcalSource is what record.sources.kcal says)
 */

/** The rules' numbers (PLAN §2-A #30, §3.1, D38). */
export const SUMMARY_RULES = Object.freeze({
  restExtraSec: 60,          // a rest counts in active time up to its plan + 60 s (waiting to start counts as rest)
  hrMinReadings: 60,         // Keytel needs ≥ 60 s of readings …
  hrMinCoverage: 0.5,        // … covering ≥ half of the workout's running time
  hrGate: Object.freeze([30, 240]),
});

/** Estimated session RPE by the workout's intensity (load without a rating, loadSource 'est'). */
export const INTENSITY_RPE = Object.freeze({ easy: 3, steady: 5, hard: 7 });

/** MET when no exercise of the workout has one (2011 Compendium: calisthenics light 2.8, moderate 3.8; circuit
 * training, vigorous, 8.0). */
export const INTENSITY_MET = Object.freeze({ easy: 2.8, steady: 3.8, hard: 8.0 });

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const pos = (v) => (isNum(v) && v > 0 ? v : null);
const nonNeg = (v) => (isNum(v) && v > 0 ? v : 0);
const isDone = (s) => isObj(s) && DONE_STATUSES.includes(s.status);

/**
 * The summary of a finished (or restored, or saved) workout. `run` is the engine's result (strength-run.js finish():
 * `{ startedAt, endedAt, pausedSec, workout, sets, hr }` and the clock's explicit totals `elapsedSec, clockSec,
 * activeSec, workSec, openWorkSec, restSec, prepSec, switchSec`, or those under `run.totals`) or a saved strength
 * record (`strength.workout`, `strength.sets`, `strength.totals`, its `rpe`; the summary's pausedSec, which an older
 * app's recalculation keeps, and weightKg).
 * - The clock's totals, when they are numbers, are the times: movingSec = activeSec, restSec, elapsedSec, pausedSec,
 *   and workSec (Σ the done sets' `sec` + `openWorkSec`, the work seconds of an open set at the finish: a set fixed
 *   later changes it; else the given workSec) — the very numbers the player showed, also for the time spent in a set
 *   before Skip, a rest left by Back and an open set at Hold to finish. Without them (an older record, the repair
 *   pass's run) the sets give them:
 * - workSec: Σ the done sets' `sec` (DONE_STATUSES; a set's span t1 − t0 when it has no `sec`); skipped sets count
 *   nothing. restSec: Σ every set's `rest` (rest taken after it, waiting to start included) and `restBefore` (rest or
 *   waiting before a set that no earlier set's `rest` holds: waiting to start the first set, a rest whose set an Undo
 *   or Back took away).
 * - movingSec (active): workSec + Σ min(rest, its plan + 60 s) + Σ min(restBefore, its `restBeforePlan` (0) + 60 s)
 *   + the running time no set or rest holds (get-ready, side switches: the session clock up to the end of the last
 *   set or rest, minus the sets' spans and the rests). A rest's plan is the set's `restPlan` (the rest with the
 *   rider's ±15 s) when the engine stored it, else the workout's (strength.restAfter). Never more than elapsedSec.
 * - pausedSec: the clock's (the run's, or the saved summary's), else the wall time the session clock did not count.
 * - kcal: Keytel (kcalFromHr) on the readings' average, for the active time, when a strap gave ≥ 60 readings over
 *   ≥ half of the running time and age and weight are known (kcalSource 'hr'); else MET × weight × active hours, the
 *   MET being the done sets' MET (`metOf`, else the catalogue's) weighted by their work time, the intensity's when none
 *   is known (kcalSource 'met'); null without a weight.
 * - load: rated → 100 × active h × (RPE/10)² ('rpe'); else the same with RPE 3 / 5 / 7 by intensity ('est').
 * @param {object} run
 * @param {{ profile?: object|null, rpe?: number|null, metOf?: ((ex: string) => number|null)|null,
 *   streams?: { t?: number[], hr?: (number|null)[] }|null }} [opts] profile: settings.profile (weightKg, heightCm,
 *   birthYear or age, sex, maxHr, restHr, hrZoneMethod); rpe: the rating 1–10, or null for none (a cleared rating:
 *   the 'est' load) — left out, the record's own `rpe`; streams: the record's streams when `run` has no `hr`
 * @returns {StrengthSummary}
 */
export function summarizeStrength(run, { profile = null, rpe = undefined, metOf = null, streams = null } = {}) {
  const src = isObj(run) ? run : {};
  const saved = isObj(src.strength) ? src.strength : null;
  const workout = saved ? saved.workout : src.workout;
  const list = saved ? saved.sets : src.sets;
  const sets = (Array.isArray(list) ? list : []).filter(isObj);
  const time = timeFigures(sets, workout);
  const clock = clockTotals(saved ? saved.totals : isObj(src.totals) ? src.totals : src);
  const clockEnd = clock.clockSec ?? time.clockEnd;
  const wall = isNum(src.startedAt) && isNum(src.endedAt) && src.endedAt >= src.startedAt
    ? Math.round((src.endedAt - src.startedAt) / 1000) : null;
  const pausedGiven = [clock.pausedSec, src.pausedSec, src.summary?.pausedSec].find((v) => isNum(v) && v >= 0);
  const pausedSec = Math.round(pausedGiven ?? (wall !== null && clockEnd !== null
    ? Math.max(0, wall - clockEnd) : 0));
  const elapsedSec = clock.elapsedSec ?? wall ?? Math.round((clockEnd ?? time.movingSec) + pausedSec);
  const active = clock.activeSec ?? time.movingSec;
  const movingSec = elapsedSec > 0 ? Math.min(active, elapsedSec) : active;
  const workSec = clock.openWorkSec !== null ? time.workSec + clock.openWorkSec : clock.workSec ?? time.workSec;
  const restSec = clock.restSec ?? time.restSec;
  const prof = readProfile(profile, src);
  const hr = hrFigures(src.hr ?? streams, clockEnd, prof);
  const intensity = INTENSITY_RPE[workout?.intensity] ? workout.intensity : 'steady';
  const kcal = kcalFigures({ sets, workout, movingSec, prof, hr, intensity, metOf });
  const given = rpe === undefined ? src.rpe : rpe;
  const rating = isNum(given) && given >= 1 && given <= 10 ? given : null;
  const hours = movingSec / 3600;
  return {
    elapsedSec,
    movingSec,
    pausedSec,
    workSec,
    restSec,
    sets: sets.filter(isDone).length,
    reps: repsOf(sets),
    volumeKg: volumeOf(sets, workout),
    kcal: kcal.kcal,
    kcalSource: kcal.source,
    avgHr: hr.avgHr,
    maxHr: hr.maxHr,
    hrCoverage: hr.hrCoverage,
    hrZoneSecs: hr.hrZoneSecs,
    load: 100 * hours * ((rating ?? INTENSITY_RPE[intensity]) / 10) ** 2,
    loadSource: rating === null ? 'est' : 'rpe',
    weightKg: prof.weightKg,
    profileMaxHr: prof.maxHr,
    distanceM: null,
  };
}

/**
 * The clock's explicit totals (strength-run.js finish(): the stats() the player read; a record's `strength.totals`),
 * each a whole number of seconds, or null when it is not a number ≥ 0.
 */
function clockTotals(t) {
  const out = {};
  for (const k of ['elapsedSec', 'clockSec', 'pausedSec', 'activeSec', 'workSec', 'openWorkSec', 'restSec']) {
    out[k] = isObj(t) && isNum(t[k]) && t[k] >= 0 ? Math.round(t[k]) : null;
  }
  return out;
}

/** Work, rest and active seconds from the sets, and where the session clock ended (null without set times). */
function timeFigures(sets, workout) {
  const extra = SUMMARY_RULES.restExtraSec;
  let work = 0;
  let rest = 0;
  let capped = 0;
  let spans = 0;
  let clockEnd = null;
  for (const s of sets) {
    const t0 = isNum(s.t0) ? s.t0 : null;
    const t1 = isNum(s.t1) ? s.t1 : null;
    const span = t0 !== null && t1 !== null && t1 >= t0 ? t1 - t0 : null;
    const taken = nonNeg(s.rest);
    // waiting before a set that no earlier set's rest holds (before the first set): a rest planned at 0 s
    const before = nonNeg(s.restBefore);
    if (isDone(s)) work += isNum(s.sec) && s.sec >= 0 ? s.sec : span ?? 0;
    rest += taken + before;
    capped += Math.min(taken, planOf(s, workout) + extra) + Math.min(before, nonNeg(s.restBeforePlan) + extra);
    spans += span ?? 0;
    if (t1 !== null) clockEnd = Math.max(clockEnd ?? 0, t1 + taken);
  }
  const between = clockEnd !== null ? Math.max(0, clockEnd - spans - rest) : 0;
  return {
    workSec: Math.round(work),
    restSec: Math.round(rest),
    movingSec: Math.round(work + capped + between),
    clockEnd,
  };
}

/** The planned rest after a set: its `restPlan` when stored, else the workout's rule (0 when none follows). */
function planOf(s, workout) {
  if (isNum(s.restPlan) && s.restPlan >= 0) return s.restPlan;
  if (!isObj(workout) || !Array.isArray(workout.blocks)) return 0;
  const block = workout.blocks[s.block];
  const items = Array.isArray(block?.items) ? block.items : [];
  const item = itemIndex(s, items);
  if (item < 0 || !isNum(s.round) || !isNum(s.set)) return 0;
  try {
    return restAfter(workout, { block: s.block, round: s.round, item, set: s.set, side: s.side ?? null })?.sec ?? 0;
  } catch {
    return 0;
  }
}

/** A set's item in its block: its own `item` index when that item is its exercise, else the first item of it. */
function itemIndex(s, items) {
  return Number.isInteger(s.item) && items[s.item]?.ex === s.ex ? s.item : items.findIndex((it) => it?.ex === s.ex);
}

function repsOf(sets) {
  return sets.reduce((n, s) => n + (isDone(s) && s.mode !== 'time' && isNum(s.reps) && s.reps > 0 ? s.reps : 0), 0);
}

/** Σ reps × kg of the done rep sets with a weight; a pair of dumbbells counts twice; null when no set had one. */
function volumeOf(sets, workout) {
  let total = 0;
  let any = false;
  for (const s of sets) {
    const kg = pos(s.kg);
    if (!isDone(s) || s.mode === 'time' || kg === null || !isNum(s.reps) || s.reps <= 0) continue;
    any = true;
    total += s.reps * kg * (pairOf(s, workout) ? 2 : 1);
  }
  return any ? Math.round(total * 100) / 100 : null;
}

/** Whether a set was done with a pair of dumbbells: the set's own word, its target's, else its item's load. */
export function pairOf(s, workout) {
  if (typeof s?.pair === 'boolean') return s.pair;
  if (typeof s?.target?.pair === 'boolean') return s.target.pair;
  const items = workout?.blocks?.[s?.block]?.items;
  if (!Array.isArray(items)) return false;
  return items[itemIndex(s, items)]?.load?.pair === true;
}

/** The profile numbers the summary uses (settings.profile or a derived profile with `age`). */
function readProfile(p, src) {
  const profile = isObj(p) ? p : {};
  // D54: the age on the workout's day (settings.ageOn: the date of birth, else the birth year)
  const born = ageOn(profile, isNum(src.startedAt) ? src.startedAt : new Date(0).getFullYear());
  const age = isNum(profile.age) && profile.age >= 0 ? profile.age : born !== null && born >= 0 ? born : null;
  // the same rule as settings.effectiveMaxHr(): the rider's own, else Tanaka from the age
  const maxHr = pos(profile.maxHr) !== null ? Math.round(profile.maxHr)
    : age !== null ? Math.round(208 - 0.7 * age) : null;
  const restHr = pos(profile.restHr);
  return {
    weightKg: pos(profile.weightKg) ?? pos(src.summary?.weightKg),
    heightCm: pos(profile.heightCm),
    sex: profile.sex === 'male' || profile.sex === 'female' ? profile.sex : null,
    age,
    maxHr,
    restHr,
    method: profile.hrZoneMethod === 'hrr' && restHr !== null && (maxHr === null || restHr < maxHr) ? 'hrr' : 'max',
  };
}

/** Heart rate from the strap's 1 Hz readings on the session clock (gated 30–240 bpm). */
function hrFigures(stream, clockEnd, prof) {
  const none = { avgHr: null, maxHr: null, hrCoverage: null, hrZoneSecs: null, count: 0 };
  const hr = Array.isArray(stream?.hr) ? stream.hr : null;
  if (!hr) return none;
  const [lo, hi] = SUMMARY_RULES.hrGate;
  const valid = hr.filter((v) => isNum(v) && v >= lo && v <= hi);
  if (!valid.length) return none;
  const zones = hrZones(prof.maxHr, prof.restHr, prof.method);
  const secs = zones ? zones.map(() => 0) : null;
  if (secs) for (const v of valid) secs[zoneOf(v, zones) - 1] += 1;
  const running = clockEnd !== null && clockEnd > 0 ? clockEnd : valid.length;
  return {
    avgHr: valid.reduce((a, v) => a + v, 0) / valid.length,
    maxHr: Math.max(...valid),
    hrCoverage: Math.min(1, valid.length / running),
    hrZoneSecs: secs,
    count: valid.length,
  };
}

function kcalFigures({ sets, workout, movingSec, prof, hr, intensity, metOf }) {
  if (prof.weightKg === null) return { kcal: null, source: null };
  if (hr.count >= SUMMARY_RULES.hrMinReadings && hr.hrCoverage >= SUMMARY_RULES.hrMinCoverage) {
    const kcal = keytelKcal({ avgHr: hr.avgHr, weightKg: prof.weightKg, age: prof.age, sex: prof.sex, sec: movingSec,
      heightCm: prof.heightCm });
    if (kcal !== null) return { kcal, source: 'hr' };
  }
  const kcal = metKcal(workoutMet(sets, workout, intensity, metOf), prof.weightKg, movingSec);
  return { kcal, source: kcal === null ? null : 'met' };
}

/** The done sets' MET weighted by their work seconds; the intensity's MET when no set's exercise has one. */
function workoutMet(sets, workout, intensity, metOf) {
  const own = new Map((Array.isArray(workout?.exercises) ? workout.exercises : []).filter(isObj).map((x) => [x.id, x]));
  let weighted = 0;
  let secs = 0;
  for (const s of sets) {
    if (!isDone(s) || typeof s.ex !== 'string') continue;
    const given = typeof metOf === 'function' ? metOf(s.ex) : null;
    const met = pos(given) ?? pos(exerciseById(s.ex)?.met) ?? pos(own.get(s.ex)?.met);
    const sec = isNum(s.sec) && s.sec > 0 ? s.sec : isNum(s.t0) && isNum(s.t1) && s.t1 > s.t0 ? s.t1 - s.t0 : 0;
    if (met === null || sec <= 0) continue;
    weighted += met * sec;
    secs += sec;
  }
  return secs > 0 ? weighted / secs : INTENSITY_MET[intensity];
}

/**
 * Calories from a MET value: MET × weight (kg) × hours (the 2011 Compendium's rule).
 * @param {number} met @param {number} weightKg @param {number} sec
 * @returns {number|null} null when a value is missing or not positive (sec 0 → 0)
 */
export function metKcal(met, weightKg, sec) {
  if (pos(met) === null || pos(weightKg) === null || !isNum(sec) || sec < 0) return null;
  return met * weightKg * (sec / 3600);
}

/**
 * Calories from heart rate (Keytel et al. 2005, as rides compute them: power-model.kcalFromHr — an unknown sex
 * averages the two equations; below 90 bpm the resting rate when the height is known), needing age and weight;
 * null without them or outside 30–240 bpm.
 * @param {{ avgHr: number, weightKg: number, age: number|null, sex?: 'male'|'female'|null, sec: number,
 *   heightCm?: number|null }} input
 * @returns {number|null}
 */
export function keytelKcal({ avgHr, weightKg, age, sex = null, sec, heightCm = null } = {}) {
  if (!isNum(sec) || sec < 0) return null;
  return kcalFromHr({ hr: avgHr, seconds: sec, weightKg, age, sex, heightCm });
}

/**
 * Whether a strength record's summary was rewritten by an older app (its sets disagree with it): a non-demo
 * strength record of strength v1 with a sets list whose summary is missing, or whose done sets, reps, work seconds or
 * active seconds differ from what summarizeStrength() derives (1 s tolerance) — from the record's clock totals, or
 * from its sets alone (what a rebuild without those totals gives, so that one is never redone at every start-up).
 * Rebuilding it makes this false (idempotent). A newer `strength.v` is never rewritten.
 * @param {object} record
 * @returns {boolean}
 */
export function needsRepair(record) {
  if (!isObj(record) || record.kind !== 'strength' || record.source === 'sim') return false;
  const st = record.strength;
  if (!isObj(st) || !Array.isArray(st.sets) || (isNum(st.v) && st.v > 1)) return false;
  const s = record.summary;
  if (!isObj(s)) return true;
  const same = (a, b, tol = 0) => isNum(a) && Math.abs(a - b) <= tol;
  const agrees = (fresh) => same(s.sets, fresh.sets) && same(s.reps, fresh.reps) && same(s.workSec, fresh.workSec, 1)
    && same(s.movingSec, fresh.movingSec, 1);
  if (agrees(summarizeStrength(record))) return false;
  return !(isObj(st.totals) && agrees(summarizeStrength({ ...record, strength: { ...st, totals: null } })));
}

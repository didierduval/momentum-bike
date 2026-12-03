// Progress per exercise (2.5.0; PLAN §1.6 item 23, UX_SPEC §7.48, §9.37): what the strength summary, the player and
// Progress read to show a rider getting stronger.
// - "Next time" (the summary): for each exercise of a workout just done, the dose to try next — every set done and at
//   its target: one more rep a set (a hold 5 s longer); else the same again. Stretches never go up. applyNext() raises
//   an own workout's items the same way ("Use next time").
// - The pace (the player's "0:12 ahead"): the newest earlier counted workout of the same workout id gives each set's
//   end on its clock (`sets[].i`, `t1`); a set ended now compares with the same step of last time.
// - Strength records (Progress): each exercise's bests from the saved sets (most reps, longest hold, heaviest weight,
//   strongest band; the rules of js/train/strength-records.js's PRs), newest first.
// Pure: no DOM, no storage, no clock (callers pass `now` / `before`), no copy.

import { DONE_STATUSES, counted, isStrength, patternOf } from '../core/activity.js';
import { STRENGTH_LIMITS, validateStrengthWorkout } from '../core/strength.js';
import { PR_MEASURES } from './strength-records.js';

/** How a dose goes up, and how close counts as "level with last time". */
export const PROGRESS_RULES = Object.freeze({
  repsStep: 1,          // one more rep a set
  holdStep: 5,          // a hold 5 s longer
  levelSec: 3,          // within 3 s of last time: level
  records: 30,          // Progress lists at most this many exercises
});

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * @typedef {{ ex: string, mode: 'reps'|'time', sets: number, value: number, next: number, up: boolean }} NextDose
 *   value: last target (reps or seconds, the most of its sets); next: what to try next time
 */

/**
 * "Next time" for each exercise of a strength record, in the order first done. An exercise goes up when every one of
 * its sets was done (not partial, skipped or away) and reached its target; a stretch never does. A set done on both
 * sides counts once. Exercises without any set are left out.
 * @param {object|null} record a strength record (record.strength.sets)
 * @returns {NextDose[]}
 */
export function nextTimes(record) {
  const sets = Array.isArray(record?.strength?.sets) ? record.strength.sets : [];
  const byEx = new Map();
  for (const s of sets) {
    if (!isObj(s) || typeof s.ex !== 'string' || s.side === 'R') continue;
    if (!byEx.has(s.ex)) byEx.set(s.ex, []);
    byEx.get(s.ex).push(s);
  }
  const out = [];
  for (const [ex, list] of byEx) {
    const mode = list.some((s) => s.mode === 'time') ? 'time' : 'reps';
    const goal = (s) => (mode === 'time' ? s.target?.sec : s.target?.reps);
    const goals = list.map(goal).filter((v) => isNum(v) && v > 0);
    if (!goals.length) continue;
    const value = Math.max(...goals);
    const met = list.every((s) => s.status === 'done' && s.away !== true
      && (mode === 'time' ? (s.sec ?? 0) >= (s.target?.sec ?? Infinity) : (s.reps ?? s.target?.reps ?? 0) >= (s.target?.reps ?? Infinity)));
    const stretch = patternOf(ex, record) === 'stretch';
    const lim = mode === 'time' ? STRENGTH_LIMITS.sec : STRENGTH_LIMITS.reps;
    const step = mode === 'time' ? PROGRESS_RULES.holdStep : PROGRESS_RULES.repsStep;
    const next = met && !stretch ? Math.min(lim.max, value + step) : value;
    out.push({ ex, mode, sets: list.length, value, next, up: next > value });
  }
  return out;
}

/**
 * An own workout with "Next time" applied: each item of an exercise that goes up gets one more rep a set (a hold 5 s
 * longer), its other items unchanged. Null when nothing goes up or the result is no valid workout.
 * @param {object} workout a StrengthWorkout of kv 'library'.workouts
 * @param {NextDose[]} doses nextTimes()
 * @returns {object|null}
 */
export function applyNext(workout, doses) {
  const up = new Set((Array.isArray(doses) ? doses : []).filter((d) => d?.up).map((d) => d.ex));
  if (!up.size || !Array.isArray(workout?.blocks)) return null;
  let changed = false;
  const copy = structuredClone(workout);
  for (const block of copy.blocks) {
    for (const item of Array.isArray(block?.items) ? block.items : []) {
      if (!up.has(item?.ex)) continue;
      if (item.mode === 'time' && isNum(item.sec)) {
        item.sec = Math.min(STRENGTH_LIMITS.sec.max, item.sec + PROGRESS_RULES.holdStep);
        changed = true;
      } else if (isNum(item.reps)) {
        item.reps = Math.min(STRENGTH_LIMITS.reps.max, item.reps + PROGRESS_RULES.repsStep);
        changed = true;
      }
    }
  }
  return changed ? validateStrengthWorkout(copy) : null;
}

/** A strength record whose sets count (not demo, a start, kind strength). */
const usable = (r) => counted(r) && isStrength(r) && Array.isArray(r.strength?.sets);

/**
 * Last time's pace for a workout: the newest earlier counted strength record of the same workout id, with the clock
 * second each done set ended at, by step index. Null without one.
 * @param {readonly object[]} records
 * @param {string|null} workoutId
 * @param {{ before?: number }} [opts]
 * @returns {{ recordId: string, at: number, ends: Record<number, number> }|null}
 */
export function paceOf(records, workoutId, { before = Infinity } = {}) {
  if (typeof workoutId !== 'string' || !workoutId) return null;
  const list = (Array.isArray(records) ? records : [])
    .filter((r) => usable(r) && r.startedAt < before && r.strength?.workout?.id === workoutId)
    .sort((a, b) => b.startedAt - a.startedAt);
  for (const r of list) {
    const ends = {};
    for (const s of r.strength.sets) {
      if (isObj(s) && Number.isInteger(s.i) && isNum(s.t1) && DONE_STATUSES.includes(s.status)) ends[s.i] = s.t1;
    }
    if (Object.keys(ends).length) return { recordId: r.id, at: r.startedAt, ends };
  }
  return null;
}

/**
 * How far ahead of last time the set just logged is, in seconds (positive: ahead, negative: behind); null when last
 * time has no set at that step or nothing was logged yet.
 * @param {{ ends: Record<number, number> }|null} pace paceOf()
 * @param {{ i?: number, t1?: number, status?: string }|null} entry the set logged last (the engine's stats().last)
 * @returns {number|null}
 */
export function paceAhead(pace, entry) {
  if (!pace || !isObj(entry) || !Number.isInteger(entry.i) || !isNum(entry.t1)) return null;
  if (!DONE_STATUSES.includes(entry.status)) return null;
  const then = pace.ends?.[entry.i];
  return isNum(then) ? Math.round(then - entry.t1) : null;
}

/**
 * Each exercise's bests, newest first, from the saved sets of counted workouts (done, not ended away): most reps in one
 * set, longest hold, heaviest weight (with its reps), strongest band — a later set counts only when strictly better.
 * Each row carries the workout that set the newest of its bests.
 * @param {readonly object[]} records
 * @param {{ limit?: number }} [opts]
 * @returns {{ ex: string, recordId: string, at: number, workout: object|null,
 *   bests: { measure: string, value: number, reps?: number }[] }[]}
 */
export function strengthRecords(records, { limit = PROGRESS_RULES.records } = {}) {
  const list = (Array.isArray(records) ? records : []).filter(usable).sort((a, b) => a.startedAt - b.startedAt);
  const own = (x, key) => (x[key] !== undefined && x[key] !== null ? x[key] : x.target?.[key]);
  const byEx = new Map();
  for (const r of list) {
    for (const x of r.strength.sets) {
      if (!isObj(x) || typeof x.ex !== 'string' || !DONE_STATUSES.includes(x.status) || x.away === true) continue;
      if (!byEx.has(x.ex)) byEx.set(x.ex, { ex: x.ex, best: {} });
      const row = byEx.get(x.ex);
      const better = (measure, value, extra = {}) => {
        if (!isNum(value) || value <= 0 || (row.best[measure] && row.best[measure].value >= value)) return;
        row.best[measure] = { measure, value, ...extra, recordId: r.id, at: r.startedAt, workout: r.strength.workout ?? null };
      };
      const reps = isNum(own(x, 'reps')) ? Math.round(own(x, 'reps')) : 0;
      if (x.mode === 'time') better('hold', isNum(x.sec) ? Math.round(x.sec) : 0);
      else better('reps', reps);
      const kg = own(x, 'kg');
      if (isNum(kg) && kg > 0 && (x.mode === 'time' || reps > 0)) better('kg', Math.round(kg * 100) / 100, x.mode === 'time' ? {} : { reps });
      const band = own(x, 'band');
      if (isObj(band) && isNum(band.level)) better('band', Math.round(band.level));
    }
  }
  const out = [...byEx.values()].map(({ ex, best }) => {
    const bests = PR_MEASURES.map((m) => best[m]).filter(Boolean);
    const newest = bests.reduce((a, b) => (b.at > a.at ? b : a), bests[0]);
    return newest ? { ex, recordId: newest.recordId, at: newest.at, workout: newest.workout,
      bests: bests.map(({ measure, value, reps }) => ({ measure, value, ...(isNum(reps) ? { reps } : {}) })) } : null;
  }).filter(Boolean);
  out.sort((a, b) => b.at - a.at);
  return out.slice(0, limit);
}

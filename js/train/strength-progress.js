// Progress per exercise (2.5.0; PLAN §1.6 item 23, UX_SPEC §7.48, §9.37): what the strength summary, the player and
// Progress read to show a rider getting stronger.
// - "Next time" (the summary): for each exercise of a workout just done, the dose to try next — every set done and at
//   its target: one more rep a set (a hold 5 s longer); else the same again. Stretches never go up. applyNext() raises
//   an own workout's items the same way ("Use next time").
// - The pace (the player's "0:12 ahead"): the newest earlier counted workout of the same workout id gives each set's
//   end on its clock (`sets[].i`, `t1`); a set ended now compares with the same step of last time.
// - 2.6.1: an AMRAP's score (the summary): the rounds finished and the exercises done of the next, against last time.
// - 2.5.1: an exercise's history (its sheet: the last 5 workouts with it) and Strength per week (Progress: sets, reps
//   and volume of the last 8 weeks).
// - Strength records (Progress): each exercise's bests from the saved sets (most reps, longest hold, heaviest weight,
//   strongest band; the rules of js/train/strength-records.js's PRs), newest first.
// Pure: no DOM, no storage, no clock (callers pass `now` / `before`), no copy.

import { DONE_STATUSES, counted, isStrength, patternOf } from '../core/activity.js';
import { exerciseById, repsEndAlone } from '../core/exercises.js';
import { STRENGTH_LIMITS, validateStrengthWorkout } from '../core/strength.js';
import { PR_MEASURES } from './strength-records.js';
import { pairOf } from './strength-summary.js';

/** How a dose goes up, and how close counts as "level with last time". */
export const PROGRESS_RULES = Object.freeze({
  repsStep: 1,          // one more rep a set
  holdStep: 5,          // a hold 5 s longer
  levelSec: 3,          // within 3 s of last time: level
  records: 30,          // Progress lists at most this many exercises
  history: 5,           // an exercise's sheet lists its last 5 workouts (2.5.1)
  weeks: 8,             // Strength per week shows 8 weeks (2.5.1)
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

/** An item's highest dose: a hold's seconds, a set's reps, the top of a ladder (4.17.1). */
export const topDose = (item) => (item?.mode === 'time' ? item.sec
  : Array.isArray(item?.ladder) && item.ladder.length ? Math.max(...item.ladder) : item?.reps);

/**
 * An own workout with "Next time" applied: an exercise that goes up goes to the dose shown (4.17.1: also after a run
 * with another dose than the workout's, and for a ladder): its item with the highest dose gets there, its other items
 * and each step of a ladder rise by as much. Null when nothing goes up or the result is no valid workout.
 * @param {object} workout a StrengthWorkout of kv 'library'.workouts
 * @param {NextDose[]} doses nextTimes()
 * @returns {object|null}
 */
export function applyNext(workout, doses) {
  const up = new Map((Array.isArray(doses) ? doses : []).filter((d) => d?.up).map((d) => [d.ex, d]));
  if (!up.size || !Array.isArray(workout?.blocks)) return null;
  let changed = false;
  const copy = structuredClone(workout);
  const items = copy.blocks.flatMap((b) => (Array.isArray(b?.items) ? b.items : []));
  const tops = new Map();   // the highest dose now, per exercise and mode
  const keyOf = (it) => `${it.ex}|${it.mode === 'time' ? 'time' : 'reps'}`;
  for (const it of items) if (isNum(topDose(it))) tops.set(keyOf(it), Math.max(tops.get(keyOf(it)) ?? 0, topDose(it)));
  for (const item of items) {
    const dose = up.get(item?.ex);
    const time = item?.mode === 'time';
    if (!dose || !isNum(topDose(item)) || (dose.mode && (dose.mode === 'time') !== time)) continue;
    const add = isNum(dose.next) ? dose.next - tops.get(keyOf(item)) : time ? PROGRESS_RULES.holdStep : PROGRESS_RULES.repsStep;
    if (add <= 0) continue;
    const raise = (v) => Math.min((time ? STRENGTH_LIMITS.sec : STRENGTH_LIMITS.reps).max, v + add);
    if (time) item.sec = raise(item.sec);
    else if (Array.isArray(item.ladder) && item.ladder.length) item.ladder = item.ladder.map(raise);
    else item.reps = raise(item.reps);
    changed = true;
  }
  return changed ? validateStrengthWorkout(copy) : null;
}

/** A strength record whose sets count (not demo, a start, kind strength). */
const usable = (r) => counted(r) && isStrength(r) && Array.isArray(r.strength?.sets);

/**
 * 2.9.1: a workout's shape, what the pace compares step by step: its blocks' kind, format and rounds (an AMRAP its
 * time), each item's exercise, mode, sets (a ladder's length) and sides — not its reps, times, loads or rests, which
 * "Use next time" may raise. Two runs of the same shape expand into the same steps in the same order. '' for no workout.
 * @param {object|null} workout
 * @returns {string}
 */
export function paceShape(workout) {
  if (!isObj(workout) || !Array.isArray(workout.blocks)) return '';
  return JSON.stringify(workout.blocks.map((b) => [b?.kind, b?.format, b?.format === 'amrap' ? b?.capSec : b?.rounds,
    (Array.isArray(b?.items) ? b.items : []).map((it) => [it?.ex, it?.mode, Array.isArray(it?.ladder)
      ? it.ladder.length : it?.sets, it?.perSide === true])]));
}

/**
 * 2.9.1: whether racing last time means something on this workout: the rider sets the pace somewhere — a rep set he
 * ends with Done (not under repSets 'auto', where the app times every set), outside an EMOM (its minutes fix the clock).
 * 4.17.0: nor does a stretch's, a yoga pose's or a Pilates move's rep set count: they always end on their own.
 * A workout of timed sets only runs to the same clock every time: its gap would measure pauses and skips, not him.
 * @param {object|null} workout
 * @param {{ repSets?: string }} [defaults] settings.strength
 * @returns {boolean}
 */
export function pacedWorkout(workout, { repSets = 'tap' } = {}) {
  if (repSets === 'auto' || !isObj(workout) || !Array.isArray(workout.blocks)) return false;
  const own = Array.isArray(workout.exercises) ? workout.exercises : [];
  return workout.blocks.some((b) => b?.format !== 'emom' && (Array.isArray(b?.items) ? b.items : [])
    .some((it) => it?.mode === 'reps' && !repsEndAlone(exerciseById(it.ex) ?? own.find((x) => x?.id === it.ex))));
}

/**
 * Last time's pace for a workout: the newest earlier counted strength record of the same workout id, with the clock
 * second each done set ended at, by step index (and, from 2.9.1, its exercise and side). Null without one — never on
 * the first time. 2.9.1: given the workout itself (not only its id), also null when racing means nothing
 * (pacedWorkout) and when last time ran another shape (paceShape: an edited workout, a plan's extra round), so a step
 * is only ever compared with the same step.
 * @param {readonly object[]} records
 * @param {string|object|null} workout the workout (2.9.1) or its id
 * @param {{ before?: number, repSets?: string }} [opts]
 * @returns {{ recordId: string, at: number, ends: Record<number, number>, sets: Record<number, string> }|null}
 */
export function paceOf(records, workout, { before = Infinity, repSets = 'tap' } = {}) {
  const whole = isObj(workout) ? workout : null;
  const workoutId = whole ? whole.id : workout;
  if (typeof workoutId !== 'string' || !workoutId) return null;
  if (whole && !pacedWorkout(whole, { repSets })) return null;
  const shape = whole ? paceShape(whole) : null;
  const list = (Array.isArray(records) ? records : [])
    .filter((r) => usable(r) && r.startedAt < before && r.strength?.workout?.id === workoutId)
    .sort((a, b) => b.startedAt - a.startedAt);
  for (const r of list) {
    if (shape !== null && paceShape(r.strength.workout) !== shape) return null;   // the newest run is last time
    const ends = {};
    const sets = {};
    for (const s of r.strength.sets) {
      if (isObj(s) && Number.isInteger(s.i) && isNum(s.t1) && DONE_STATUSES.includes(s.status)) {
        ends[s.i] = s.t1;
        if (typeof s.ex === 'string') sets[s.i] = `${s.ex}|${s.side ?? ''}`;
      }
    }
    if (Object.keys(ends).length) return { recordId: r.id, at: r.startedAt, ends, sets };
  }
  return null;
}

/**
 * How far ahead of last time the set just logged is, in seconds (positive: ahead, negative: behind); null when last
 * time has no set at that step, when that step was another exercise or side (2.9.1), or nothing was logged yet.
 * @param {{ ends: Record<number, number>, sets?: Record<number, string> }|null} pace paceOf()
 * @param {{ i?: number, t1?: number, status?: string, ex?: string, side?: string|null }|null} entry the set logged
 *   last (the engine's stats().last)
 * @returns {number|null}
 */
export function paceAhead(pace, entry) {
  if (!pace || !isObj(entry) || !Number.isInteger(entry.i) || !isNum(entry.t1)) return null;
  if (!DONE_STATUSES.includes(entry.status)) return null;
  const was = pace.sets?.[entry.i];
  if (was && typeof entry.ex === 'string' && was !== `${entry.ex}|${entry.side ?? ''}`) return null;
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

/**
 * An exercise's history (2.5.1, its sheet): the newest counted workouts that did it, each with its done sets' values
 * (reps, or seconds for a timed exercise) and the heaviest weight, newest first, at most `limit`.
 * @param {readonly object[]} records
 * @param {string} id the exercise id
 * @param {{ limit?: number }} [opts]
 * @returns {{ recordId: string, at: number, mode: 'reps'|'time', values: number[], kg: number|null }[]}
 */
export function exerciseHistory(records, id, { limit = PROGRESS_RULES.history } = {}) {
  if (typeof id !== 'string' || !id) return [];
  const list = (Array.isArray(records) ? records : []).filter(usable).sort((a, b) => b.startedAt - a.startedAt);
  const out = [];
  for (const r of list) {
    if (out.length >= limit) break;
    const sets = r.strength.sets.filter((x) => isObj(x) && x.ex === id && DONE_STATUSES.includes(x.status)
      && x.side !== 'R');
    if (!sets.length) continue;
    const mode = sets.some((x) => x.mode === 'time') ? 'time' : 'reps';
    const values = sets.map((x) => (mode === 'time' ? x.sec : (x.reps ?? x.target?.reps)))
      .filter((v) => isNum(v) && v > 0).map((v) => Math.round(v));
    if (!values.length) continue;
    const kgs = sets.map((x) => x.kg ?? x.target?.kg).filter((v) => isNum(v) && v > 0);
    out.push({ recordId: r.id, at: r.startedAt, mode, values, kg: kgs.length ? Math.max(...kgs) : null });
  }
  return out;
}

/** Local midnight of the Monday of the week holding `ms` (calendar days: DST-safe). */
const mondayOf = (ms) => {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7)).getTime();
};

/**
 * Strength per week (2.5.1, Progress): the last `weeks` weeks to the one holding `now`, oldest first, each with its done
 * sets, reps and volume (kg × reps, a pair of dumbbells counting twice) of counted workouts — sets ended away never.
 * @param {readonly object[]} records
 * @param {{ now: number, weeks?: number }} opts
 * @returns {{ monday: number, sets: number, reps: number, volume: number }[]}
 */
export function strengthWeeks(records, { now, weeks = PROGRESS_RULES.weeks } = {}) {
  if (!isNum(now)) return [];
  const out = [];
  let monday = mondayOf(now);
  for (let k = 0; k < weeks; k += 1) {
    out.unshift({ monday, sets: 0, reps: 0, volume: 0 });
    const d = new Date(monday);
    monday = new Date(d.getFullYear(), d.getMonth(), d.getDate() - 7).getTime();
  }
  const first = out[0].monday;
  for (const r of Array.isArray(records) ? records : []) {
    if (!usable(r) || r.startedAt < first || r.startedAt > now) continue;
    const week = out.find((w, i) => r.startedAt >= w.monday && (i === out.length - 1 || r.startedAt < out[i + 1].monday));
    if (!week) continue;
    for (const x of r.strength.sets) {
      if (!isObj(x) || !DONE_STATUSES.includes(x.status) || x.away === true) continue;
      week.sets += 1;
      const reps = x.mode === 'time' ? 0 : (isNum(x.reps) ? x.reps : (isNum(x.target?.reps) ? x.target.reps : 0));
      week.reps += Math.max(0, Math.round(reps));
      const kg = isNum(x.kg) ? x.kg : x.target?.kg;
      if (isNum(kg) && kg > 0 && reps > 0) week.volume += kg * reps * (pairOf(x, r.strength.workout) ? 2 : 1);
    }
  }
  for (const w of out) w.volume = Math.round(w.volume);
  return out;
}

/** An AMRAP block's score in a record: rounds finished, exercises done of the next round (done sets; both sides once). */
function amrapScoreOf(record, block, n) {
  const done = (record?.strength?.sets ?? []).filter((x) => isObj(x) && x.block === block && x.side !== 'R'
    && x.status === 'done').length;
  return { rounds: Math.floor(done / n), extra: done % n, total: done };
}

/**
 * Each AMRAP block's score in a strength record (2.6.1, the summary and detail): its time, its exercises, the rounds
 * finished and the exercises done of the next one (sets done in full; a set cut by the time does not count), and last
 * time's score of the same block of the same workout (the newest earlier counted one), with `diff` in exercises.
 * @param {object|null} record
 * @param {readonly object[]} [records] every record (for last time)
 * @returns {{ block: number, capSec: number, exercises: string[], rounds: number, extra: number, total: number,
 *   prev: { rounds: number, extra: number, total: number }|null, diff: number|null }[]}
 */
export function amrapScores(record, records = []) {
  const blocks = Array.isArray(record?.strength?.workout?.blocks) ? record.strength.workout.blocks : [];
  const id = record?.strength?.workout?.id;
  const earlier = (Array.isArray(records) ? records : []).filter((r) => usable(r) && r !== record && r.id !== record?.id
    && isNum(record?.startedAt) && r.startedAt < record.startedAt && typeof id === 'string' && r.strength?.workout?.id === id)
    .sort((a, b) => b.startedAt - a.startedAt);
  const out = [];
  blocks.forEach((b, i) => {
    if (b?.format !== 'amrap' || !Array.isArray(b.items) || !b.items.length) return;
    const n = b.items.length;
    const score = amrapScoreOf(record, i, n);
    const last = earlier.find((r) => r.strength.workout?.blocks?.[i]?.format === 'amrap'
      && r.strength.workout.blocks[i].items?.length === n);
    const prev = last ? amrapScoreOf(last, i, n) : null;
    out.push({ block: i, capSec: isNum(b.capSec) ? b.capSec : 600, exercises: b.items.map((x) => x.ex), ...score, prev,
      diff: prev ? score.total - prev.total : null });
  });
  return out;
}

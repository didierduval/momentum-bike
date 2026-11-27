// Exercise personal bests and "last time" (2.0 F2; ARCHITECTURE §10 D38, PLAN §2-A #33, §3.1): PR keys
// 'ex:<exerciseId>:<reps|hold|kg|band>' — reps (most in one set, at the same or a heavier weight / the same or a
// stronger band), hold (longest timed set), kg (heaviest for ≥ 1 rep), band (strongest band at its target); strictly
// greater, ties keep the earlier, demo and away sets never. Achievements are attached at save; lastSets() gives the
// player, the editor and the summary their "Last time". Pure: no DOM, no clock.

import { DONE_STATUSES, counted, isStrength } from '../core/activity.js';
import { pairOf } from './strength-summary.js';

/** PR measures, in celebration order. */
export const PR_MEASURES = Object.freeze(['reps', 'hold', 'kg', 'band']);

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const r2 = (v) => Math.round(v * 100) / 100;

/**
 * A PR key. @param {string} exerciseId @param {'reps'|'hold'|'kg'|'band'} measure @returns {string}
 */
export function prKey(exerciseId, measure) {
  return `ex:${exerciseId}:${measure}`;
}

/**
 * The parts of a PR key, or null when it is not one.
 * @param {unknown} key
 * @returns {{ ex: string, measure: string }|null}
 */
export function parsePrKey(key) {
  const m = typeof key === 'string' ? /^ex:([a-z0-9][a-z0-9-]{0,39}):(reps|hold|kg|band)$/.exec(key) : null;
  return m ? { ex: m[1], measure: m[2] } : null;
}

/** A strength record whose sets count: not demo, a finite start, kind strength, a sets list. */
const usable = (r) => counted(r) && isStrength(r) && Array.isArray(r.strength?.sets);

/** A set's own value, else its target's when the set says nothing (undefined) about it. */
const own = (s, key) => (s[key] !== undefined ? s[key] : s.target?.[key]);

/**
 * The PR-eligible view of a set: done (DONE_STATUSES), not ended while away, with its numbers — reps and seconds
 * held, the load (kg per dumbbell, band level; none = 0) and whether it met its target.
 */
function view(s) {
  if (!isObj(s) || !DONE_STATUSES.includes(s.status) || s.away === true || typeof s.ex !== 'string') return null;
  const mode = s.mode === 'time' || s.mode === 'reps' ? s.mode
    : isNum(own(s, 'sec')) && !isNum(own(s, 'reps')) ? 'time' : 'reps';
  const reps = isNum(own(s, 'reps')) ? Math.round(own(s, 'reps')) : 0;
  const sec = isNum(own(s, 'sec')) ? Math.round(own(s, 'sec')) : 0;
  const kg = isNum(own(s, 'kg')) && own(s, 'kg') > 0 ? r2(own(s, 'kg')) : 0;
  const band = own(s, 'band');
  const level = isObj(band) && isNum(band.level) && band.level > 0 ? Math.round(band.level) : 0;
  const goal = mode === 'time' ? s.target?.sec : s.target?.reps;
  const atTarget = !isNum(goal) || (mode === 'time' ? sec >= goal : reps >= goal);
  const colour = isObj(band) && typeof band.colour === 'string' ? band.colour : null;
  return { ex: s.ex, mode, reps, sec, kg, level, colour, atTarget };
}

/** Each exercise's PR-eligible sets of some records, in order. */
function setsByExercise(records) {
  const out = new Map();
  for (const r of records) {
    for (const s of r.strength.sets) {
      const v = view(s);
      if (!v) continue;
      if (!out.has(v.ex)) out.set(v.ex, []);
      out.get(v.ex).push(v);
    }
  }
  return out;
}

const pr = (ex, measure, value, prev, extra = {}) => ({ type: 'pr', key: prKey(ex, measure), value, prev,
  delta: r2(value - prev), rank: 1, ...extra });

/** Most reps in one set, beating every earlier set done at the same or a lighter load (weight and band). */
function repsPr(ex, mine, before) {
  let best = null;
  for (const s of mine) {
    if (s.mode !== 'reps' || s.reps < 1) continue;
    const peers = before.filter((p) => p.mode === 'reps' && p.reps >= 1 && p.kg <= s.kg && p.level <= s.level);
    if (!peers.length) continue;
    const prev = Math.max(...peers.map((p) => p.reps));
    if (s.reps > prev && (!best || s.reps > best.value)) best = { value: s.reps, prev };
  }
  return best && pr(ex, 'reps', best.value, best.prev);
}

/** The longest timed set (whole seconds). */
function holdPr(ex, mine, before) {
  const held = (list) => list.filter((s) => s.mode === 'time' && s.sec >= 1).map((s) => s.sec);
  const now = held(mine);
  const prev = held(before);
  if (!now.length || !prev.length) return null;
  const value = Math.max(...now);
  const was = Math.max(...prev);
  return value > was ? pr(ex, 'hold', value, was) : null;
}

/** The heaviest weight lifted for at least one rep (kg per dumbbell, to 0.01 kg); `reps`: the most at it. */
function kgPr(ex, mine, before) {
  const lifted = (list) => list.filter((s) => s.mode === 'reps' && s.reps >= 1 && s.kg > 0);
  const now = lifted(mine);
  const prev = lifted(before);
  if (!now.length || !prev.length) return null;
  const value = Math.max(...now.map((s) => s.kg));
  const was = Math.max(...prev.map((s) => s.kg));
  if (!(value > was)) return null;
  return pr(ex, 'kg', value, was, { reps: Math.max(...now.filter((s) => s.kg === value).map((s) => s.reps)) });
}

/** The strongest band (level) of a set that met its target; `colour`: that set's band colour. */
function bandPr(ex, mine, before) {
  const banded = (list) => list.filter((s) => s.level >= 1 && s.atTarget);
  const now = banded(mine);
  const prev = banded(before);
  if (!now.length || !prev.length) return null;
  const value = Math.max(...now.map((s) => s.level));
  const was = Math.max(...prev.map((s) => s.level));
  if (!(value > was)) return null;
  return pr(ex, 'band', value, was, { colour: now.find((s) => s.level === value).colour });
}

const MEASURE_RULES = Object.freeze({ reps: repsPr, hold: holdPr, kg: kgPr, band: bandPr });

/**
 * The exercise PRs a new strength record sets against the earlier ones: `{ type: 'pr', key, value, prev, delta,
 * rank: 1 }` each (the shape of a ride's PR achievement; kg PRs add `reps`, band PRs `colour`), in PR_MEASURES order,
 * then in the order the exercises first appear in the record. A PR needs an earlier value to beat (the first time
 * an exercise is done sets none) and is strictly greater (a tie keeps the earlier best); only done sets count, never
 * a set that ended while away, a demo record or another kind; "earlier" = non-demo strength records started before
 * this one. (The `week` and `streak` achievements come from js/ride/insights.js, counted as PLAN §3.10 says.)
 * @param {object} record
 * @param {object[]} earlier
 * @returns {{ type: 'pr', key: string, value: number, prev: number, delta: number, rank: 1 }[]}
 */
export function strengthAchievements(record, earlier) {
  if (!usable(record)) return [];
  const prior = (Array.isArray(earlier) ? earlier : [])
    .filter((r) => usable(r) && r !== record && r.id !== record.id && r.startedAt < record.startedAt);
  const mine = setsByExercise([record]);
  const before = setsByExercise(prior);
  const out = [];
  for (const measure of PR_MEASURES) {
    for (const [ex, sets] of mine) {
      const a = MEASURE_RULES[measure](ex, sets, before.get(ex) ?? []);
      if (a) out.push(a);
    }
  }
  return out;
}

/**
 * "Last time": for each exercise id, the done sets (DONE_STATUSES) of the newest earlier counted strength record that
 * has it — non-demo, started before `before` — in their order, as `{ recordId, at, set, sets, round, side, mode,
 * reps, sec, kg, band, pair, status, away }` (`at`: that workout's start; `band` `{ level, colour }`). An exercise
 * never done is left out.
 * @param {object[]} records
 * @param {Iterable<string>} exerciseIds
 * @param {{ before?: number }} [opts] only records started before this (epoch ms)
 * @returns {Record<string, object[]>}
 */
export function lastSets(records, exerciseIds, { before = Infinity } = {}) {
  const limit = isNum(before) || before === Infinity ? before : Infinity;
  const list = (Array.isArray(records) ? records : []).filter((r) => usable(r) && r.startedAt < limit)
    .sort((a, b) => b.startedAt - a.startedAt);
  const out = {};
  for (const id of new Set(exerciseIds ?? [])) {
    if (typeof id !== 'string') continue;
    for (const r of list) {
      const sets = r.strength.sets.filter((s) => isObj(s) && s.ex === id && DONE_STATUSES.includes(s.status));
      if (!sets.length) continue;
      out[id] = sets.map((s) => lastSet(s, r));
      break;
    }
  }
  return out;
}

function lastSet(s, r) {
  const band = own(s, 'band');
  const num = (key) => (isNum(own(s, key)) ? own(s, key) : null);
  return {
    recordId: r.id, at: r.startedAt,
    set: isNum(s.set) ? s.set : null, sets: isNum(s.sets) ? s.sets : null, round: isNum(s.round) ? s.round : null,
    side: s.side === 'L' || s.side === 'R' ? s.side : null,
    mode: s.mode === 'time' ? 'time' : 'reps',
    reps: num('reps'), sec: num('sec'), kg: num('kg') !== null && num('kg') > 0 ? num('kg') : null,
    band: isObj(band) && isNum(band.level)
      ? { level: band.level, colour: typeof band.colour === 'string' ? band.colour : null } : null,
    pair: pairOf(s, r.strength.workout),
    status: s.status,
    away: s.away === true,
  };
}

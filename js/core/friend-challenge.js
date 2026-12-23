// Challenges with friends (2.3.2 H2; PLAN §7.3, §7.5, UX_SPEC §9.30), the lean first version: a challenge is a name, a
// measure (active minutes, counted workouts, or reps of one exercise), a target, a start and end day (local days,
// inclusive, at most 92 days) and how it works ('goal': everyone aims for the target, medals at 50, 75 and 100 %;
// 'race': most by the end wins). Your entry (kv 'library'.challenges, keyed by `def.id`) holds the definition, your own
// participant id and the friends' values as they shared them — never your own value: your progress is always worked
// out from this phone's own history (local days, DST-safe, demo records never). Results from friends follow PLAN §7.3:
// only into a joined challenge, the newest per person, no date more than a day ahead, your own value never
// overwritten, at most 20 friends. A challenge made without sharing works alone (a personal goal). Pure: no DOM, no
// storage, no clock (callers pass `now`).

import { counted, countsForFriends, dayKeyOf, goalSec, isCountedWorkout, isStrength, DONE_STATUSES } from './activity.js';
import { exerciseById } from './exercises.js';
import { LIBRARY_LIMITS } from './library.js';

/** The caps of a challenge (PLAN §7.5). */
export const FC_LIMITS = Object.freeze({
  nameLength: 40,     // a challenge's name
  byLength: 24,       // a nickname typed at share time
  maxDays: 92,        // first to last day, inclusive
  startAhead: 60,     // a new challenge starts today … +60 days
  running: 10,        // challenges not over yet
  friends: 20,        // friends' values in one challenge
  all: LIBRARY_LIMITS.challenges,
});

/** What a challenge measures: active minutes (the weekly-goal rule), counted workouts, reps of one exercise. */
export const METRICS = Object.freeze(['min', 'workouts', 'reps']);
/** How it works: everyone aims for the target, or most by the end. */
export const MODES = Object.freeze(['goal', 'race']);
/** The lengths the create sheet offers, in days. */
export const LENGTHS = Object.freeze([7, 14, 30]);
/** The largest target of each measure. */
export const TARGET_MAX = Object.freeze({ min: 10_000, workouts: 500, reps: 100_000 });
/** The largest value a result may carry (anything above is not a real result). */
export const VALUE_MAX = Object.freeze({ min: 92 * 24 * 60, workouts: 2_000, reps: 500_000 });
/** The medals of a goal challenge: the share of the target each needs. */
export const MEDALS = Object.freeze([['gold', 1], ['silver', 0.75], ['bronze', 0.5]]);

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
export const CHALLENGE_ID_RE = /^c-[a-z0-9]{6,16}$/;
export const PERSON_ID_RE = /^p-[a-z0-9]{6,16}$/;
// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u001F\u007F-\u009F]/g;
const BIDI_RE = /[‎‏‪-‮⁦-⁩؜]/g;
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isInt = (v) => Number.isInteger(v);

// ---- days ---------------------------------------------------------------------------------------------------------

/** Whether a 'YYYY-MM-DD' string is a real day. */
export function isDay(s) {
  if (typeof s !== 'string' || !DAY_RE.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/** Days from a to b ('YYYY-MM-DD'; b − a, DST-free). */
export function daysBetween(a, b) {
  const utc = (s) => {
    const [y, m, d] = s.split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((utc(b) - utc(a)) / 86_400_000);
}

/** A day plus n days ('YYYY-MM-DD'). */
export function addDays(day, n) {
  const [y, m, d] = day.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return dt.toISOString().slice(0, 10);
}

/** A local day at noon, as epoch ms (for formatting). */
export function dayNoon(day) {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d, 12).getTime();
}

// ---- text and ids -------------------------------------------------------------------------------------------------

/** A name or nickname as it is kept: no control or bidi characters, spaces collapsed, at most `max` code points. */
export function cleanText(v, max) {
  if (typeof v !== 'string') return '';
  const s = v.replace(BIDI_RE, '').replace(/\s+/g, ' ').replace(CONTROL_RE, '').trim();
  return Array.from(s).slice(0, max).join('').trim();
}

/** A new random id: 'c-…' for a challenge, 'p-…' for a participant (nothing in it says who or when). */
export function newId(prefix, rand = Math.random) {
  let s = '';
  while (s.length < 10) s += Math.floor(rand() * 36).toString(36);
  return `${prefix}-${s.slice(0, 10)}`;
}

// ---- the definition -----------------------------------------------------------------------------------------------

/**
 * A challenge definition as this app keeps and sends it, or null: `{ id, n, f, u, md, x, mv, v }` (+ `by`, the
 * nickname of the one who sent it, when there is one). `mv` is a catalogue exercise counted in reps (reps only);
 * `v` the target (needed for 'goal', optional for 'race').
 * @param {unknown} raw
 * @returns {object|null}
 */
export function validateDefinition(raw) {
  if (!isObj(raw) || typeof raw.id !== 'string' || !CHALLENGE_ID_RE.test(raw.id)) return null;
  const n = cleanText(raw.n, FC_LIMITS.nameLength);
  if (!n || !isDay(raw.f) || !isDay(raw.u)) return null;
  const span = daysBetween(raw.f, raw.u) + 1;
  if (span < 1 || span > FC_LIMITS.maxDays) return null;
  if (!MODES.includes(raw.md) || !METRICS.includes(raw.x)) return null;
  let mv = null;
  if (raw.x === 'reps') {
    const ex = typeof raw.mv === 'string' ? exerciseById(raw.mv) : null;
    if (!ex || ex.mode !== 'reps') return null;
    mv = ex.id;
  }
  let v = null;
  if (raw.v !== null && raw.v !== undefined) {
    if (!isInt(raw.v) || raw.v < 1 || raw.v > TARGET_MAX[raw.x]) return null;
    v = raw.v;
  }
  if (raw.md === 'goal' && v === null) return null;
  const def = { id: raw.id, n, f: raw.f, u: raw.u, md: raw.md, x: raw.x, mv, v };
  const by = cleanText(raw.by, FC_LIMITS.byLength);
  if (by) def.by = by;
  return def;
}

/**
 * A new challenge from the create sheet, or null when a field is wrong: it starts today … +60 days and lasts
 * 1 … 92 days.
 * @param {{ n: string, x: string, mv?: string|null, v?: number|null, md: string, f: string, days: number }} input
 * @param {{ today: string, rand?: () => number }} opts
 * @returns {object|null}
 */
export function createDefinition({ n, x, mv = null, v = null, md, f, days }, { today, rand = Math.random }) {
  if (!isDay(today) || !isDay(f)) return null;
  const ahead = daysBetween(today, f);
  if (ahead < 0 || ahead > FC_LIMITS.startAhead) return null;
  if (!isInt(days) || days < 1 || days > FC_LIMITS.maxDays) return null;
  return validateDefinition({ id: newId('c', rand), n, f, u: addDays(f, days - 1), md, x,
    mv: x === 'reps' ? mv : null, v: v === '' || v === null || v === undefined ? null : Number(v) });
}

// ---- progress -----------------------------------------------------------------------------------------------------

/**
 * What one record adds to a challenge's measure (0 when it does not count: demo, broken, another kind; 4.19.0, D84:
 * an activity added by hand, as the result goes to friends).
 * @param {object} def
 * @param {unknown} r
 * @returns {number} seconds for 'min', else a count
 */
export function recordValue(def, r) {
  if (!countsForFriends(r)) return 0;
  if (def.x === 'min') return goalSec(r);
  if (def.x === 'workouts') return isCountedWorkout(r) ? 1 : 0;
  if (def.x === 'reps') {
    if (!isStrength(r) || !Array.isArray(r.strength?.sets)) return 0;
    let reps = 0;
    for (const s of r.strength.sets) {
      if (isObj(s) && s.ex === def.mv && DONE_STATUSES.includes(s.status) && isInt(s.reps) && s.reps > 0) reps += s.reps;
    }
    return reps;
  }
  return 0;
}

/**
 * The medal a value reaches in a goal challenge ('gold' at 100 %, 'silver' 75 %, 'bronze' 50 %), or null.
 * @param {number} value
 * @param {number|null} target
 */
export function medalOf(value, target) {
  if (!isInt(target) || target < 1) return null;
  for (const [medal, share] of MEDALS) if (value >= target * share) return medal;
  return null;
}

/**
 * Your progress, from this phone's own history only: the records started on the challenge's days (local days,
 * inclusive) and not after `now`.
 * @param {object} def validateDefinition()
 * @param {unknown} records every record (db.rides.list())
 * @param {{ now: number }} opts
 * @returns {{ value: number, state: 'upcoming'|'running'|'over', today: string, daysLeft: number,
 *   pct: number|null, medal: string|null }}
 */
export function challengeProgress(def, records, { now }) {
  const today = dayKeyOf(now);
  let sum = 0;
  for (const r of Array.isArray(records) ? records : []) {
    if (!counted(r) || r.startedAt > now) continue;
    const day = dayKeyOf(r.startedAt);
    if (day < def.f || day > def.u) continue;
    sum += recordValue(def, r);
  }
  const value = def.x === 'min' ? Math.floor(sum / 60) : sum;
  const state = today < def.f ? 'upcoming' : today > def.u ? 'over' : 'running';
  const daysLeft = state === 'over' ? 0 : daysBetween(today, def.u);
  const pct = isInt(def.v) && def.v > 0 ? Math.min(1, value / def.v) : null;
  return { value, state, today, daysLeft, pct, medal: def.md === 'goal' ? medalOf(value, def.v) : null };
}

// ---- your challenges ------------------------------------------------------------------------------------------------

/** The entry of a challenge id in the list, or null. */
export function findEntry(list, id) {
  return (Array.isArray(list) ? list : []).find((e) => e?.def?.id === id) ?? null;
}

/** How many challenges are not over yet on `today`. */
export function runningCount(list, today) {
  return (Array.isArray(list) ? list : []).filter((e) => typeof e?.def?.u === 'string' && e.def.u >= today).length;
}

/** Whether one more challenge fits: ≤ 10 running, ≤ 40 in all. */
export function canAdd(list, today) {
  const all = Array.isArray(list) ? list : [];
  return all.length < FC_LIMITS.all && runningCount(all, today) < FC_LIMITS.running;
}

/**
 * Join (or create) a challenge: a new entry first in the list with a new participant id; a known id is never
 * replaced. Status 'joined' | 'already' | 'full' | 'invalid'.
 * @param {object[]} list kv 'library'.challenges
 * @param {object} rawDef
 * @param {{ now: number, own?: boolean, rand?: () => number }} opts own: made on this phone
 * @returns {{ list: object[], entry: object|null, status: string }}
 */
export function joinChallenge(list, rawDef, { now, own = false, rand = Math.random }) {
  const out = Array.isArray(list) ? list.slice() : [];
  const def = validateDefinition(rawDef);
  if (!def) return { list: out, entry: null, status: 'invalid' };
  const known = findEntry(out, def.id);
  if (known) return { list: out, entry: known, status: 'already' };
  if (!canAdd(out, dayKeyOf(now))) return { list: out, entry: null, status: 'full' };
  const entry = { def, pid: newId('p', rand), own: own === true, joinedAt: now, friends: [] };
  out.unshift(entry);
  return { list: out, entry, status: 'joined' };
}

/** Your challenges without one (Leave challenge: its friends' values go with it). */
export function leaveChallenge(list, id) {
  return (Array.isArray(list) ? list : []).filter((e) => e?.def?.id !== id);
}

// ---- results --------------------------------------------------------------------------------------------------------

/**
 * A friend's result as a link carries it, or null: `{ c, pid, d, v }` (+ `by`).
 * @param {unknown} raw
 * @returns {object|null}
 */
export function validateResult(raw) {
  if (!isObj(raw)) return null;
  if (typeof raw.c !== 'string' || !CHALLENGE_ID_RE.test(raw.c)) return null;
  if (typeof raw.pid !== 'string' || !PERSON_ID_RE.test(raw.pid)) return null;
  if (!isDay(raw.d) || !isInt(raw.v) || raw.v < 0) return null;
  const out = { c: raw.c, pid: raw.pid, d: raw.d, v: raw.v };
  const by = cleanText(raw.by, FC_LIMITS.byLength);
  if (by) out.by = by;
  return out;
}

/**
 * What a friend's result would do to your challenges (PLAN §7.3): 'added' (a new friend) or 'updated' (a newer
 * value), else why not — 'invalid', 'notJoined', 'own' (your own participant id: your value is never overwritten),
 * 'future' (a day more than one day ahead), 'range' (above the measure's sane range), 'older' (an older or the same
 * result than the one kept), 'full' (20 friends already).
 * @param {object[]} list kv 'library'.challenges
 * @param {unknown} rawResult
 * @param {{ now: number }} opts
 * @returns {{ list: object[], entry: object|null, result: object|null, status: string }}
 */
export function applyResult(list, rawResult, { now }) {
  const out = Array.isArray(list) ? list.slice() : [];
  const result = validateResult(rawResult);
  if (!result) return { list: out, entry: null, result: null, status: 'invalid' };
  const i = out.findIndex((e) => e?.def?.id === result.c);
  if (i < 0) return { list: out, entry: null, result, status: 'notJoined' };
  const entry = out[i];
  const fail = (status) => ({ list: out, entry, result, status });
  if (result.pid === entry.pid) return fail('own');
  if (daysBetween(dayKeyOf(now), result.d) > 1) return fail('future');
  if (result.v > (VALUE_MAX[entry.def?.x] ?? 0)) return fail('range');
  const friends = Array.isArray(entry.friends) ? entry.friends.slice() : [];
  const at = friends.findIndex((f) => f?.pid === result.pid);
  const row = { pid: result.pid, by: result.by ?? '', v: result.v, d: result.d };
  let status;
  if (at >= 0) {
    const kept = friends[at];
    if (result.d < kept.d || (result.d === kept.d && result.v <= kept.v)) return fail('older');
    friends[at] = row;
    status = 'updated';
  } else {
    if (friends.length >= FC_LIMITS.friends) return fail('full');
    friends.push(row);
    status = 'added';
  }
  const next = { ...entry, friends };
  out[i] = next;
  return { list: out, entry: next, result, status };
}

/**
 * The standings: you (from this phone's history, as of today) and every friend's shared value, most first; equal
 * values share a rank. Goal challenges add each row's medal.
 * @param {object} entry
 * @param {{ value: number, today: string }} progress challengeProgress()
 * @returns {{ you: boolean, by: string, v: number, d: string, rank: number, medal: string|null }[]}
 */
export function standings(entry, progress) {
  const def = entry.def;
  const rows = [{ you: true, by: '', v: progress.value, d: progress.today },
    ...(Array.isArray(entry.friends) ? entry.friends : []).map((f) => ({ you: false, by: f.by ?? '', v: f.v, d: f.d }))];
  rows.sort((a, b) => b.v - a.v || (a.you ? -1 : b.you ? 1 : 0));
  let rank = 0;
  let last = null;
  return rows.map((r, i) => {
    if (r.v !== last) {
      rank = i + 1;
      last = r.v;
    }
    return { ...r, rank, medal: def.md === 'goal' ? medalOf(r.v, def.v) : null };
  });
}

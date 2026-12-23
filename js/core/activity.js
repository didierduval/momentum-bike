// Kinds of activity record and the counting policy of 2.x (ARCHITECTURE §10 D32, D38; PLAN §3.10). Every record —
// a ride, a strength workout, from 2.4 timed cardio — lives in the `rides` store; a record without `kind` is a ride
// (every 1.x record), so 1.x code and data stay as they are. This module says, for each number the app shows, which
// records count and how much; the pure aggregators (js/ride/insights.js, badges.js, year-review.js, coach.js, …)
// apply it inside, never the view hooks that source-text tests pin. Pure: no DOM, no storage, no clock (callers pass
// `now`), and js/core never imports js/ride, js/train or js/figure. Demo records (source 'sim') never count.

import { exerciseById } from './exercises.js';

/** The kinds this app knows. Any other string is an "unknown kind": kept, counted in all-kinds rows only. */
export const KINDS = Object.freeze(['ride', 'strength', 'cardio', 'outdoor', 'machine']);   // 2.13.0 'outdoor' (D43), 3.13 'machine' (D55)

/** The counting rules' numbers (PLAN §3.10, §2-A #31). */
export const COUNTING = Object.freeze({
  workoutSets: 3,        // a counted workout: a non-demo strength record with ≥ 3 done sets, any pattern
  strengthDaySets: 3,    // a strength day: ≥ 3 done sets of strength patterns on one local day (2.1 goal, 2.4 Up next)
  streakDaySec: 600,     // a day streak day: ≥ 10 min of weekly-goal time, summed, or a counted workout; 4.19.0 (D84):
                         // also how long strength added by hand must be to make a strength day
});

/** Exercise patterns that never make a strength day (WHO's advice is muscle-strengthening). */
export const NON_STRENGTH_PATTERNS = Object.freeze(['stretch', 'cardio']);

/** A set counts as done when its status is one of these ('partial': a timed set ended early with Done). */
export const DONE_STATUSES = Object.freeze(['done', 'partial']);

/**
 * What a workout adds to the weekly minutes (the rider's R2): 'work' (c) the time spent exercising, rests never
 * count · 'active' (a) the whole active time, each rest up to its plan + 60 s · 'rides' (b) rides only.
 */
export const WEEKLY_RULES = Object.freeze(['work', 'active', 'rides']);

/** R2 as the rider answered it on 27 Nov 2026: option (c), the work time of workouts only. */
export const WEEKLY_RULE = 'work';

/**
 * Where each number of PLAN §3.10 takes its records from: 'goal' (weekly-goal time through goalSec: rides and
 * workouts as R2 says) · 'all' (every counted record, unknown kinds included) · 'rides' · 'strength' · 'workouts'
 * (every non-ride kind: the History and Progress "Workouts" filter) · 'strengthDay' (strength records, and 4.19.0
 * strength added by hand; the day rule of strengthDayKeys on top).
 */
export const SCOPES = Object.freeze({
  // the weekly goal and everything that follows it (week card, live ring, Progress goal, History week bars and goal
  // bar, Monday recap, the live `week` cue through app.js weekBaseSec(), the `week` achievement)
  weeklyMinutes: 'goal',
  dayStreak: 'goal',          // streakDayKeys: goal time ≥ 600 s, or a counted workout (R2 a / c)
  goalStreak: 'goal',
  monthlyMinutes: 'goal',     // the monthly challenge (4.0.2; until 4.0.1 the kilometres of rides), its first month included
  // training load, fitness, fatigue, form, the 28-day baseline
  load: 'all',
  // time and calorie totals (History month card, week totals, Progress Totals, year page, recap)
  time: 'all',
  kcal: 'all',
  // the History list, calendar and month card (a session counts once: activityCount), backup reminder, install card
  history: 'all',
  backupReminder: 'all',
  installCard: 'all',
  // ride numbers
  rides: 'rides',
  distance: 'rides',
  speed: 'rides',
  power: 'rides',
  powerCurve: 'rides',
  ftp: 'rides',
  records: 'rides',           // the Records card, ride PRs, live bests
  rideGates: 'rides',         // the "Ride 3 times" gates
  zoneMinutes: 'rides',       // the Minutes-per-week zone colours (strength is its own hatched segment)
  race: 'rides',
  rideBadges: 'rides',        // the 24 non-streak ride badges (30 less the 6 streak badges)
  ridePicture: 'rides',
  exports: 'rides',           // TCX and ride CSV
  recalculate: 'rides',       // Recalculate all rides, Apply to earlier rides, the grip clean-up
  bikePlans: 'rides',
  lastRide: 'rides',          // Ride home's "last ride" line
  coach: 'rides',             // the bike coach's rules (2.4: "hard yesterday" also sees a hard workout)
  // strength numbers
  workoutCount: 'strength',   // the Workouts count (counted workouts: isCountedWorkout), sets, reps, volume
  exercisePrs: 'strength',    // never demo or away sets (strength-records.js)
  lastTime: 'strength',
  strengthBadges: 'strength',
  monthlyWorkouts: 'strength',
  strengthDays: 'strengthDay',
  upNext: 'strengthDay',
  // the History and Progress filter "Workouts"
  workoutsFilter: 'workouts',
});

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const pos = (v) => (isNum(v) && v > 0 ? v : 0);
const isObj = (v) => v !== null && typeof v === 'object';
const pad2 = (n) => String(n).padStart(2, '0');

// ---- kinds ------------------------------------------------------------------------------------------------------

/**
 * A record's kind: 'ride' when it has none (every 1.x record), its own non-empty string otherwise ('strength',
 * 'cardio' or a kind from a newer app), 'unknown' for a kind of another type, null for something that is no record.
 * @param {unknown} r
 * @returns {string|null}
 */
export function kindOf(r) {
  if (!isObj(r)) return null;
  const k = r.kind;
  if (k === undefined || k === null) return 'ride';
  return typeof k === 'string' && k !== '' ? k : 'unknown';
}

/** A ride (no kind, or kind 'ride'). @param {unknown} r */
export const isRide = (r) => kindOf(r) === 'ride';

/** A strength workout (kind 'strength'). @param {unknown} r */
export const isStrength = (r) => kindOf(r) === 'strength';

/** Timed cardio (kind 'cardio', 2.4: a session's bike part done without the bike). @param {unknown} r */
export const isCardio = (r) => kindOf(r) === 'cardio';

/** An outdoor walk, run or ride (kind 'outdoor', 2.13.0, D43: GPS). @param {unknown} r */
export const isOutdoor = (r) => kindOf(r) === 'outdoor';

/** A treadmill, rowing machine or cross-trainer session (kind 'machine', 3.13, D55: FTMS). @param {unknown} r */
export const isMachine = (r) => kindOf(r) === 'machine';

/** 4.19.0 (D84): what an activity added by hand can be. */
export const HAND_SPORTS = Object.freeze(['ride', 'walk', 'run', 'swim', 'football', 'strength', 'other']);

/**
 * 4.19.0 (D84): a record the rider added by hand (source 'hand'): kind 'cardio', its time only, `sport` says what it
 * was. It counts where minutes and days count; friends and Health Connect never get it. Only the source is asked, so
 * that a kind a newer app writes by hand is kept in as well.
 * @param {unknown} r
 */
export const isHand = (r) => isObj(r) && r.source === 'hand';

/**
 * 4.19.0 (D84): the sport of a record added by hand, 'other' for one this app does not know; null for every other
 * record. @param {unknown} r @returns {string|null}
 */
export const handSport = (r) => (isHand(r) ? (HAND_SPORTS.includes(r.sport) ? r.sport : 'other') : null);

/** Every record that is not a ride — strength, cardio, unknown kinds: the "Workouts" filter. @param {unknown} r */
export const isWorkout = (r) => kindOf(r) !== null && !isRide(r);

/** A kind this app knows (KINDS). @param {unknown} r */
export const isKnownKind = (r) => KINDS.includes(kindOf(r));

/** The one demo rule: source 'sim' (the demo bike, seeded demo data). @param {unknown} r */
export const isDemo = (r) => isObj(r) && r.source === 'sim';

/**
 * A record that counts at all: a record object, not demo, with a finite start.
 * @param {unknown} r
 * @returns {boolean}
 */
export function counted(r) {
  return isObj(r) && !isDemo(r) && isNum(r.startedAt);
}

/**
 * 4.19.0 (D84): THE rule for everything that goes to friends, as a card or inside a number (js/core/social.js,
 * js/core/friend-challenge.js, js/ui/social-share.js): a counted record that was not added by hand. The rider's own
 * week, flame, month and badges count an activity added by hand; what friends get never does, so the two may differ.
 * @param {unknown} r
 * @returns {boolean}
 */
export function countsForFriends(r) {
  return counted(r) && !isHand(r);
}

// ---- time -------------------------------------------------------------------------------------------------------

/**
 * Active time in seconds (`summary.movingSec`, never negative): a ride's moving time, a workout's active time
 * (work, get-ready, side switches and each rest up to its plan + 60 s), any kind's — what all-kinds rows add up.
 * @param {unknown} r
 * @returns {number}
 */
export function activeSec(r) {
  return isObj(r) ? pos(r.summary?.movingSec) : 0;
}

/**
 * Work time in seconds: a strength workout's work steps only (`summary.workSec`); cardio and rides are all work
 * (their moving time); an unknown kind 0.
 * @param {unknown} r
 * @returns {number}
 */
export function workSec(r) {
  const k = kindOf(r);
  if (k === 'strength') return pos(r.summary?.workSec);
  if (k === 'ride' || k === 'cardio' || k === 'outdoor' || k === 'machine') return activeSec(r);
  return 0;
}

/**
 * The seconds a record adds to the weekly goal (R2): a ride its moving time; a strength workout its work time
 * ('work', the rider's choice), its active time ('active') or nothing ('rides'); timed cardio its moving time unless
 * rides only; an unknown kind, a demo or a broken record nothing.
 * @param {unknown} r
 * @param {{ rule?: 'work'|'active'|'rides' }} [opts]
 * @returns {number}
 */
export function goalSec(r, { rule = WEEKLY_RULE } = {}) {
  if (!counted(r)) return 0;
  const k = kindOf(r);
  if (k === 'ride') return activeSec(r);
  if (rule === 'rides') return 0;
  if (k === 'strength') return rule === 'active' ? activeSec(r) : workSec(r);
  if (k === 'cardio' || k === 'outdoor' || k === 'machine') return activeSec(r);   // 2.13.0 outdoor, 3.13 machines: like cardio
  return 0;
}

// ---- sets -------------------------------------------------------------------------------------------------------

const setsOf = (r) => (Array.isArray(r?.strength?.sets) ? r.strength.sets : null);
const isDoneSet = (s) => isObj(s) && DONE_STATUSES.includes(s.status);

/**
 * Done work sets of a strength record (DONE_STATUSES), from its sets; without a sets list, `summary.sets`.
 * Any other kind: 0.
 * @param {unknown} r
 * @returns {number}
 */
export function doneSets(r) {
  if (!isStrength(r)) return 0;
  const sets = setsOf(r);
  if (sets) return sets.filter(isDoneSet).length;
  const n = r.summary?.sets;
  return isNum(n) && n > 0 ? Math.floor(n) : 0;
}

/**
 * A counted workout (PLAN §3.10): a non-demo strength record with ≥ 3 done sets, any pattern (stretch routines
 * included) — what "Workouts" counts, what keeps a day streak, the badges and the workouts challenge.
 * @param {unknown} r
 * @returns {boolean}
 */
export function isCountedWorkout(r) {
  return counted(r) && isStrength(r) && doneSets(r) >= COUNTING.workoutSets;
}

/**
 * The pattern of an exercise id as a record knows it: an own exercise copied into the workout it ran
 * (`strength.workout.exercises`), else the catalogue's entry; null when neither knows it.
 * @param {string} id
 * @param {object} [record]
 * @returns {string|null}
 */
export function patternOf(id, record) {
  const own = record?.strength?.workout?.exercises;
  if (Array.isArray(own)) {
    const mine = own.find((x) => isObj(x) && x.id === id);
    if (mine) return typeof mine.pattern === 'string' ? mine.pattern : null;
  }
  const entry = exerciseById(id);
  return typeof entry?.pattern === 'string' ? entry.pattern : null;
}

/**
 * Done sets of strength exercises in a record — sets whose exercise pattern is not stretch or cardio (an exercise
 * of unknown pattern counts). Demo and non-strength records: 0.
 * @param {unknown} r
 * @param {{ patternOf?: (id: string, record: object) => string|null }} [opts]
 * @returns {number}
 */
export function strengthSetCount(r, { patternOf: pattern = patternOf } = {}) {
  if (!counted(r) || !isStrength(r)) return 0;
  const sets = setsOf(r);
  if (!sets) return 0;
  return sets.filter((s) => isDoneSet(s) && !NON_STRENGTH_PATTERNS.includes(pattern(s.ex, r))).length;
}

// ---- which records count where --------------------------------------------------------------------------------------

/** The scopes themselves (SCOPES values); a scope name passed to countsIn() is taken as it is. */
const SCOPE_NAMES = new Set(['goal', 'all', 'rides', 'strength', 'workouts', 'strengthDay']);

/**
 * Whether a record counts in one number of PLAN §3.10 (a SCOPES key, or a scope name itself). A 'goal' number takes
 * a record that adds weekly-goal time (goalSec > 0) or is a counted workout (it keeps a day streak under R2 a / c).
 * @param {unknown} r
 * @param {string} what a scope ('all' | 'rides' | 'strength' | 'workouts' | 'goal' | 'strengthDay') or a SCOPES key
 *   ('weeklyMinutes', 'time', 'distance', 'workoutCount', …)
 * @param {{ rule?: 'work'|'active'|'rides' }} [opts]
 * @returns {boolean}
 */
export function countsIn(r, what, { rule = WEEKLY_RULE } = {}) {
  if (!counted(r)) return false;
  const scope = SCOPE_NAMES.has(what) || !Object.hasOwn(SCOPES, what) ? what : SCOPES[what];
  switch (scope) {
    case 'all': return true;
    case 'rides': return isRide(r);
    case 'strength': return isStrength(r);
    case 'strengthDay': return isStrength(r) || handSport(r) === 'strength';
    case 'workouts': return isWorkout(r);
    case 'goal': return goalSec(r, { rule }) > 0 || (rule !== 'rides' && isCountedWorkout(r));
    default: return false;
  }
}

/**
 * The counted records of one policy, in their order: 'all' (every kind) · 'rides' · 'strength' · 'workouts' (every
 * non-ride kind) · or any SCOPES key. Not an array → [].
 * @param {unknown} records
 * @param {string} policy
 * @param {{ rule?: 'work'|'active'|'rides' }} [opts]
 * @returns {object[]}
 */
export function countedFor(records, policy, opts) {
  return (Array.isArray(records) ? records : []).filter((r) => countsIn(r, policy, opts));
}

/**
 * The key one activity groups by: a session's id for each of its parts (2.4, `combo.id`), else the record's own id —
 * a session counts as one activity in History's month card.
 * @param {unknown} r
 * @returns {string|null}
 */
export function comboKey(r) {
  if (!isObj(r)) return null;
  const id = r.combo?.id;
  if (typeof id === 'string' && id) return id;
  return typeof r.id === 'string' && r.id ? r.id : null;
}

/**
 * How many activities counted records make: each session once, every other record once (PLAN §3.10).
 * @param {unknown} records
 * @returns {number}
 */
export function activityCount(records) {
  const keys = new Set();
  for (const r of countedFor(records, 'all')) keys.add(comboKey(r) ?? r);
  return keys.size;
}

// ---- days ---------------------------------------------------------------------------------------------------------

/**
 * Local calendar day of an epoch-ms time as 'YYYY-MM-DD' (the format of insights.localDayKey; DST-safe).
 * @param {number} ms
 * @returns {string|null}
 */
export function dayKeyOf(ms) {
  if (!isNum(ms)) return null;
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/**
 * The local days that keep a day streak (PLAN §3.10): weekly-goal time of the day's records, summed, ≥ minSec
 * (600 s), or a counted workout that day (R2 a / c; under 'rides' only the time rule, which counts rides only).
 * Records started after `now` are left out.
 * @param {unknown} records
 * @param {{ minSec?: number, rule?: 'work'|'active'|'rides', now?: number }} [opts]
 * @returns {Set<string>}
 */
export function streakDayKeys(records, { minSec = COUNTING.streakDaySec, rule = WEEKLY_RULE, now = Infinity } = {}) {
  const sec = new Map();
  const days = new Set();
  for (const r of Array.isArray(records) ? records : []) {
    if (!counted(r) || r.startedAt > now) continue;
    const key = dayKeyOf(r.startedAt);
    sec.set(key, (sec.get(key) ?? 0) + goalSec(r, { rule }));
    if (rule !== 'rides' && isCountedWorkout(r)) days.add(key);
  }
  for (const [key, s] of sec) if (s >= minSec) days.add(key);
  return days;
}

/**
 * The local days that are strength days (PLAN §3.10, §2-A #31): ≥ 3 done sets of strength exercises (patterns other
 * than stretch and cardio), summed over the day's non-demo strength records. 4.19.0 (D84): strength added by hand has
 * no sets, so one such entry of at least 10 minutes (COUNTING.streakDaySec) makes its day one as well; it stays no
 * counted workout. Records started after `now` are left out.
 * @param {unknown} records
 * @param {{ minSets?: number, now?: number, patternOf?: (id: string, record: object) => string|null }} [opts]
 * @returns {Set<string>}
 */
export function strengthDayKeys(records, { minSets = COUNTING.strengthDaySets, now = Infinity, patternOf: pattern } = {}) {
  const sets = new Map();
  const byHand = [];
  for (const r of Array.isArray(records) ? records : []) {
    if (!counted(r) || r.startedAt > now) continue;
    const key = dayKeyOf(r.startedAt);
    if (handSport(r) === 'strength' && activeSec(r) >= COUNTING.streakDaySec) byHand.push(key);
    if (!isStrength(r)) continue;
    sets.set(key, (sets.get(key) ?? 0) + strengthSetCount(r, pattern ? { patternOf: pattern } : {}));
  }
  const days = new Set([...sets].filter(([, n]) => n >= minSets).map(([key]) => key));
  for (const key of byHand) days.add(key);
  return days;
}

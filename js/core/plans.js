// Training plans (1.3; UX §7.26, §9.17; ARCHITECTURE §10 D22): 4 to 8 weeks of rides that Momentum lays out on the
// rider's riding days. The built-in plans (library workouts by id, or steady and easy rides built with
// steadyWorkout()), the calendar of the plan the rider follows (settings.training.plan: the first day, the riding days,
// the sessions done and skipped), the ride due today with its carry-over, and which saved ride completes a session.
// Pure: no DOM and no clock (`now` comes in); names come from strings.js through the `t` passed in. Dates are local
// calendar days held at noon, so DST changes never move a ride to another day.

import { orderedDays } from './calendar.js';
import { libraryWorkout, steadyWorkout, workoutGoal, workoutSec } from './workouts.js';
import { isRide } from './activity.js';   // 2.0 (D32): the bike plans count rides only

/** A ride completes its session once it covered this share of the session's moving time; plans last 4–8 weeks. */
export const PLAN_RULES = Object.freeze({ donePct: 0.9, minWeeks: 4, maxWeeks: 8 });

/** Riding days a plan suggests for its rides a week (BYDAY codes, Monday first); 3 a week: Mon, Wed, Fri. */
export const DEFAULT_DAYS = Object.freeze({
  1: Object.freeze(['SA']),
  2: Object.freeze(['TU', 'SA']),
  3: Object.freeze(['MO', 'WE', 'FR']),
  4: Object.freeze(['MO', 'TU', 'TH', 'SA']),
  5: Object.freeze(['MO', 'TU', 'TH', 'FR', 'SA']),
  6: Object.freeze(['MO', 'TU', 'WE', 'TH', 'FR', 'SA']),
  7: Object.freeze(['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU']),
});

/** Steady and easy plan rides: knob offset from the usual level and the cadence of their main part. */
const RIDE_KINDS = Object.freeze({
  steady: Object.freeze({ offset: 0, cadence: Object.freeze([80, 90]), intensity: 'steady' }),
  easy: Object.freeze({ offset: -1, cadence: Object.freeze([75, 85]), intensity: 'easy' }),
});

const JS_DAY = Object.freeze({ SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 });   // Date#getDay()
const KEY_RE = /^w(\d{1,2})s(\d{1,2})$/;
const SESSION_ID_RE = /^plan-([a-z0-9][a-z0-9-]*)-w(\d{1,2})s(\d{1,2})$/;
const DAY_KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const FREE_GOAL = Object.freeze({ type: 'free', value: null, zone: null });

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const steady = (min) => Object.freeze({ kind: 'steady', min });
const easy = (min) => Object.freeze({ kind: 'easy', min });
const lib = (id) => Object.freeze({ kind: 'library', id });
const plan = (id, weeks) => Object.freeze({ id, weeks: Object.freeze(weeks.map((w) => Object.freeze(w))) });

/**
 * The built-in plans, in list order (names and lines: strings.js `plan.<id>.name|short|desc`, copy deck §9.17). Each
 * week lists its rides in order; a ride is a library workout (`lib`) or a steady / easy ride of so many minutes.
 */
export const PLANS = Object.freeze([
  plan('get-started', [
    [easy(15), easy(15), steady(15)],
    [easy(20), steady(15), easy(20)],
    [steady(20), easy(20), steady(25)],
    [steady(25), easy(20), steady(30)],
  ]),
  plan('ride-45', [
    [steady(20), easy(15), steady(20)],
    [steady(25), easy(15), steady(25)],
    [steady(30), easy(20), steady(30)],
    [steady(35), easy(20), steady(35)],
    [steady(40), easy(20), steady(40)],
    [steady(40), easy(20), steady(45)],
  ]),
  plan('stamina-60', [
    [easy(20), lib('cadence-builder'), steady(30)],
    [easy(20), lib('cadence-builder'), steady(35)],
    [easy(25), lib('pyramid'), steady(40)],
    [easy(20), lib('cadence-builder'), steady(35)],   // an easier week before the long rides
    [easy(25), lib('sweet-spot'), steady(45)],
    [easy(25), lib('hill-repeats'), steady(50)],
    [easy(30), lib('over-unders'), steady(55)],
    [easy(25), lib('cadence-builder'), steady(60)],
  ]),
  plan('get-faster', [
    [lib('sweet-spot'), steady(30), lib('sprints')],
    [lib('pyramid'), steady(30), lib('over-unders')],
    [lib('hill-repeats'), steady(35), lib('tabata')],
    [lib('sweet-spot'), easy(25), lib('sprints')],   // an easier week
    [lib('pyramid'), steady(35), lib('over-unders')],
    [lib('hill-repeats'), steady(40), lib('tabata')],
  ]),
]);

/** The ids of the built-in plans, in list order. */
export const PLAN_IDS = Object.freeze(PLANS.map((p) => p.id));

/** A built-in plan, or null. @param {unknown} id */
export function planById(id) {
  return PLANS.find((p) => p.id === id) ?? null;
}

/**
 * Weeks, rides a week (of the first week) and rides in all.
 * @param {{ weeks: object[][] }} p
 * @returns {{ weeks: number, perWeek: number, total: number }}
 */
export function planShape(p) {
  const weeks = p?.weeks ?? [];
  return { weeks: weeks.length, perWeek: weeks[0]?.length ?? 0, total: weeks.reduce((n, w) => n + w.length, 0) };
}

// ---- sessions and their workouts ------------------------------------------------------------------------------

/** The session key of settings.training.plan.done / .skipped: 'w2s1' = week 2, ride 1. */
export const sessionKey = (week, n) => `w${week}s${n}`;

/** { week, n } of a session key, or null. @param {unknown} key */
export function parseSessionKey(key) {
  const m = typeof key === 'string' ? KEY_RE.exec(key) : null;
  return m ? { week: Number(m[1]), n: Number(m[2]) } : null;
}

/** The id of a session's workout: 'plan-ride-45-w2s1' — so a saved ride's goal says which session it rode. */
export const sessionWorkoutId = (planId, week, n) => `plan-${planId}-${sessionKey(week, n)}`;

/**
 * Which plan session a workout id names ('plan-ride-45-w2s1' → ride-45, w2s1), or null.
 * @param {unknown} id
 * @returns {{ planId: string, key: string, week: number, n: number } | null}
 */
export function sessionOfWorkout(id) {
  const m = typeof id === 'string' ? SESSION_ID_RE.exec(id) : null;
  if (!m) return null;
  const week = Number(m[2]);
  const n = Number(m[3]);
  return { planId: m[1], key: sessionKey(week, n), week, n };
}

/**
 * Every session of a plan, in riding order: { key, week, n, index, count (rides that week), spec }.
 * @param {{ weeks: object[][] }} p
 */
export function planSessions(p) {
  const out = [];
  (p?.weeks ?? []).forEach((rides, w) => rides.forEach((spec, i) => {
    out.push({ key: sessionKey(w + 1, i + 1), week: w + 1, n: i + 1, index: out.length, count: rides.length, spec });
  }));
  return out;
}

/**
 * A session's workout (source 'plan', id from sessionWorkoutId): the library workout under the plan's id, or a steady
 * or easy ride of the session's minutes (steadyWorkout: warm-up and cool-down from 20 minutes on). Null when the plan
 * has no such session or the library has no such workout.
 * @param {{ id: string, weeks: object[][] }} p
 * @param {number} week 1-based
 * @param {number} n 1-based ride of that week
 * @param {(key: string, params?: object) => string} t strings.js t()
 * @returns {import('./workouts.js').Workout|null}
 */
export function sessionWorkout(p, week, n, t) {
  const spec = p?.weeks?.[week - 1]?.[n - 1];
  if (!spec) return null;
  const id = sessionWorkoutId(p.id, week, n);
  if (spec.kind === 'library') {
    const w = libraryWorkout(spec.id, t);
    return w ? { ...w, id, source: 'plan' } : null;
  }
  const kind = RIDE_KINDS[spec.kind];
  if (!kind) return null;
  return steadyWorkout({
    id, name: t(`plan.wo.${spec.kind}`, { n: spec.min }), note: t(`plan.wo.${spec.kind}Note`, { n: spec.min }),
    minutes: spec.min, offset: kind.offset, cadence: [...kind.cadence], intensity: kind.intensity, source: 'plan',
  });
}

/** Whether `goal` is a ride goal for one of this plan's sessions (any session when `key` is omitted). */
export function isPlanGoal(goal, planId, key = null) {
  if (goal?.type !== 'workout') return false;
  const s = sessionOfWorkout(goal.workout?.id);
  return !!s && s.planId === planId && (key === null || s.key === key);
}

// ---- days -------------------------------------------------------------------------------------------------------

/** Noon of the local calendar day of `at` (epoch ms or Date), or null. */
export function noonOf(at) {
  const d = at instanceof Date ? at : isNum(at) ? new Date(at) : null;
  if (!d || !Number.isFinite(d.getTime())) return null;
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12);
}

/** The local day `n` calendar days after `day` (held at noon: DST-safe). @param {Date} day @param {number} n */
export function addDays(day, n) {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate() + n, 12);
}

/** 'YYYY-MM-DD' of the local day of `at` (epoch ms or Date), or null. */
export function dayKey(at) {
  const d = noonOf(at);
  if (!d) return null;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Noon of a 'YYYY-MM-DD' day (an <input type="date"> value), or null for anything else. */
export function parseDayKey(key) {
  const m = typeof key === 'string' ? DAY_KEY_RE.exec(key) : null;
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12);
  return d.getMonth() === Number(m[2]) - 1 && d.getDate() === Number(m[3]) ? d : null;
}

/** The riding days a plan with `perWeek` rides a week starts with (Mon, Wed, Fri for three). */
export function defaultDays(perWeek) {
  return [...(DEFAULT_DAYS[perWeek] ?? DEFAULT_DAYS[3])];
}

/**
 * The planned day of every session: the k-th ride falls on the k-th riding day from the first day on (that day
 * included). With as many riding days as rides a week, plan week w is the 7 days from the first day + 7 (w − 1).
 * @param {number} count sessions
 * @param {number|Date} startedAt the plan's first day (any time of it)
 * @param {string[]} days BYDAY codes
 * @returns {Date[]} noon of each day; [] without a riding day or a valid start
 */
export function plannedDays(count, startedAt, days) {
  const want = new Set(orderedDays(days).map((d) => JS_DAY[d]));
  let day = noonOf(startedAt);
  const out = [];
  if (!want.size || !day) return out;
  for (let guard = 0; out.length < count && guard <= count * 7; guard += 1) {
    if (want.has(day.getDay())) out.push(day);
    day = addDays(day, 1);
  }
  return out;
}

/** The first riding day after `day` (the next day at the earliest). */
function nextRidingDay(day, want) {
  let d = addDays(day, 1);
  for (let i = 0; i < 7 && !want.has(d.getDay()); i += 1) d = addDays(d, 1);
  return d;
}

const later = (a, b) => (a.getTime() >= b.getTime() ? a : b);

/**
 * A new plan to follow (settings.training.plan): the plan's id, its first day at noon, the riding days Monday first,
 * nothing done or skipped. Null for an unknown plan, no riding day or no valid first day.
 * @param {string} planId
 * @param {{ start: number|Date|string, days: string[] }} opts start: epoch ms, a Date or 'YYYY-MM-DD'
 * @returns {{ id: string, startedAt: number, days: string[], done: string[], skipped: string[] } | null}
 */
export function newPlanState(planId, { start, days } = {}) {
  const p = planById(planId);
  const first = typeof start === 'string' ? parseDayKey(start) : noonOf(start);
  const list = orderedDays(days);
  if (!p || !first || !list.length) return null;
  return { id: p.id, startedAt: first.getTime(), days: list, done: [], skipped: [] };
}

// ---- where the rider is -----------------------------------------------------------------------------------------

/**
 * Where the rider is in the plan on the day of `now` (UX §7.26).
 * - Sessions go in order: the **next** one is the first neither done nor skipped.
 * - **Today's ride** is the next one when its planned day is today or earlier: a missed ride carries over until it is
 *   ridden or skipped, and riding on another day counts for the next ride just the same.
 * - One plan ride a day: after a plan ride today (from `rides`), the next one is due tomorrow at the earliest.
 * - `due`: the next ride's day (its planned day, or today / tomorrow when it carried over); the later ones keep to the
 *   riding days after it, so a plan that fell behind moves on instead of piling up.
 * - The plan is **finished** when every session is done or skipped.
 * @param {{ id: string, weeks: object[][] }} p the plan (planById)
 * @param {{ id: string, startedAt: number, days: string[], done?: string[], skipped?: string[] }} state
 * @param {{ now: number, rides?: object[] }} opts rides: saved rides (any order), for "done today"
 */
export function planStatus(p, state, { now, rides = [] } = {}) {
  const done = new Set(Array.isArray(state?.done) ? state.done : []);
  const skipped = new Set(Array.isArray(state?.skipped) ? state.skipped : []);
  const shape = planShape(p);
  const list = planSessions(p);
  const planned = plannedDays(list.length, state?.startedAt, state?.days);
  const want = new Set(orderedDays(state?.days).map((d) => JS_DAY[d]));
  const today = noonOf(now);
  const todayKey = dayKey(today);
  const doneToday = !!today && (Array.isArray(rides) ? rides : []).some((r) => {
    const s = rideSession(r);
    return s && s.planId === p?.id && done.has(s.key) && dayKey(r.startedAt) === todayKey;
  });
  const from = today && doneToday ? addDays(today, 1) : today;
  let prev = null;
  const sessions = list.map((s, i) => {
    const status = done.has(s.key) ? 'done' : skipped.has(s.key) ? 'skipped' : 'upcoming';
    const out = { ...s, planned: planned[i] ?? null, due: null, status };
    if (status !== 'upcoming' || !out.planned || !from) return out;
    out.due = prev ? later(out.planned, nextRidingDay(prev.due, want)) : later(out.planned, from);
    if (!prev) out.status = dayKey(out.due) === todayKey ? 'today' : 'next';
    prev = out;
    return out;
  });
  const next = sessions.find((s) => s.status === 'today' || s.status === 'next') ?? null;
  return {
    id: p?.id ?? null,
    ...shape,
    sessions,
    next,
    today: next?.status === 'today' ? next : null,
    doneToday,
    finished: !!p && list.length > 0 && !next && sessions.every((s) => s.status === 'done' || s.status === 'skipped'),
    done: sessions.filter((s) => s.status === 'done').length,
    skipped: sessions.filter((s) => s.status === 'skipped').length,
    week: next?.week ?? shape.weeks,
    todayKey,
  };
}

// ---- rides and the plan ---------------------------------------------------------------------------------------

/**
 * The plan session a saved ride completed, or null: a ride (2.0: never a workout or any other kind of record), not a
 * demo ride, its goal a plan session's workout, and at least 90 % of that workout's moving time ridden
 * (PLAN_RULES.donePct).
 * @param {{ source?: string, goal?: object, summary?: { movingSec?: number } }|null} ride the saved ride record
 * @returns {{ planId: string, key: string, week: number, n: number } | null}
 */
export function rideSession(ride) {
  if (!ride || !isRide(ride) || ride.source === 'sim' || ride.goal?.type !== 'workout') return null;
  const s = sessionOfWorkout(ride.goal.workout?.id);
  const total = workoutSec(ride.goal.workout);
  const moving = ride.summary?.movingSec;
  if (!s || !(total > 0) || !isNum(moving)) return null;
  return moving + 1e-6 >= total * PLAN_RULES.donePct ? s : null;
}

const hasSession = (p, key) => {
  const k = parseSessionKey(key);
  return !!k && !!p?.weeks?.[k.week - 1]?.[k.n - 1];
};

/**
 * The plan state after a ride was saved: the session it completed is done (and no longer skipped). Null when nothing
 * changes — another plan's or no plan's workout, too short, a demo ride, a session already done.
 * @param {object|null} state settings.training.plan
 * @param {object|null} ride the saved ride
 */
export function planAfterRide(state, ride) {
  const s = rideSession(ride);
  if (!state || !s || s.planId !== state.id || !hasSession(planById(state.id), s.key)) return null;
  const done = Array.isArray(state.done) ? state.done : [];
  if (done.includes(s.key)) return null;
  return { ...state, done: [...done, s.key], skipped: (state.skipped ?? []).filter((k) => k !== s.key) };
}

/**
 * The plan state after "Skip": the session is skipped. Null for an unknown session or one already done or skipped.
 * @param {object|null} state
 * @param {string} key
 */
export function planAfterSkip(state, key) {
  if (!state || !hasSession(planById(state.id), key)) return null;
  const done = state.done ?? [];
  const skipped = state.skipped ?? [];
  if (done.includes(key) || skipped.includes(key)) return null;
  return { ...state, skipped: [...skipped, key] };
}

/**
 * The plan state after "Resume ride" took a saved ride back: the session it had completed is not done any more (the
 * ride counts again when it is saved again). Null when nothing changes.
 * @param {object|null} state
 * @param {object|null} goal the resumed ride's goal (recorder.goal)
 */
export function planAfterResume(state, goal) {
  if (!state || !isPlanGoal(goal, state.id)) return null;
  const { key } = sessionOfWorkout(goal.workout.id);
  const done = state.done ?? [];
  return done.includes(key) ? { ...state, done: done.filter((k) => k !== key) } : null;
}

/**
 * The ride goal of the plan's next session (neither done nor skipped), or a free ride when the plan is finished.
 * @param {object|null} state
 * @param {(key: string, params?: object) => string} t
 * @returns {object} RideGoal
 */
export function nextPlanGoal(state, t) {
  const p = planById(state?.id);
  const done = new Set(state?.done ?? []);
  const skipped = new Set(state?.skipped ?? []);
  const s = planSessions(p).find((x) => !done.has(x.key) && !skipped.has(x.key));
  const w = s ? sessionWorkout(p, s.week, s.n, t) : null;
  return w ? workoutGoal(w) : { ...FREE_GOAL };
}

/**
 * What the app does when a ride is saved (UX §7.26): the plan state with the completed session done, and — when the
 * next ride's goal was that session's workout — the next session's goal (a free ride once the plan is finished), so
 * a finished ride is never ridden again by accident and the next plan ride needs no tap. Null when nothing changes.
 * @param {{ plan: object|null, goal: object|null }} current settings.training.plan and the next ride's goal
 * @param {object|null} ride the saved ride
 * @param {(key: string, params?: object) => string} t
 * @returns {{ plan: object, goal?: object, key: string } | null}
 */
export function afterRideSaved({ plan: state, goal }, ride, t) {
  const next = planAfterRide(state, ride);
  if (!next) return null;
  const { key } = rideSession(ride);
  const out = { plan: next, key };
  if (isPlanGoal(goal, state.id, key)) out.goal = nextPlanGoal(next, t);
  return out;
}

/**
 * What "Skip" does: the plan state with the session skipped and, when the next ride's goal was that session, the next
 * session's goal (free once finished). Null when nothing changes.
 * @param {{ plan: object|null, goal: object|null }} current
 * @param {string} key
 * @param {(key: string, params?: object) => string} t
 * @returns {{ plan: object, goal?: object } | null}
 */
export function afterSkip({ plan: state, goal }, key, t) {
  const next = planAfterSkip(state, key);
  if (!next) return null;
  const out = { plan: next };
  if (isPlanGoal(goal, state.id, key)) out.goal = nextPlanGoal(next, t);
  return out;
}

/** The same next-ride goal as far as the plan goes: the same type and, for a workout, the same workout id. */
const sameGoal = (a, b) => (a?.type ?? 'free') === (b?.type ?? 'free')
  && (a?.workout?.id ?? null) === (b?.workout?.id ?? null);

/**
 * What Undo after "Skip" puts back (UX §7.26): the plan as it was before the skip, unless the plan changed since (another
 * skip, a saved ride, Stop), and the next ride's goal as it was, but only while it is still the goal the skip moved it
 * to — a goal the rider chose since (a chip, Ride this) stays. Null when the plan changed since.
 * @param {{ plan: object|null, goal: object|null }} current settings.training.plan and the next ride's goal now
 * @param {{ plan: object, goal?: object }} change what afterSkip() returned
 * @param {{ plan: object, goal: object|null }} before the plan and the next ride's goal before the skip
 * @returns {{ plan: object, goal?: object } | null}
 */
export function afterUndoSkip({ plan: state, goal }, change, before) {
  if (!change?.plan || !before?.plan || JSON.stringify(state) !== JSON.stringify(change.plan)) return null;
  const out = { plan: before.plan };
  if (change.goal && sameGoal(goal, change.goal)) out.goal = before.goal ?? { ...FREE_GOAL };
  return out;
}

/**
 * What the app does when "Resume ride" took a saved ride back (UX §7.26): the plan state with the ride's session no
 * longer done (planAfterResume) and, when that save had moved the next ride's goal on from the session (it is still
 * the goal nextPlanGoal() gave), that goal back on the session — so a resumed ride that is then discarded leaves the
 * plan and the next ride's goal as they were before it was saved, and saving it again moves the goal on once more.
 * Null when nothing changes.
 * @param {{ plan: object|null, goal: object|null, next: object|null }} current plan: settings.training.plan; goal: the
 *   resumed ride's goal (recorder.goal); next: the next ride's goal in settings (settings.goals.ride)
 * @param {(key: string, params?: object) => string} t
 * @returns {{ plan: object, goal?: object } | null}
 */
export function afterResume({ plan: state, goal, next }, t) {
  const plan = planAfterResume(state, goal);
  if (!plan) return null;
  const out = { plan };
  if (sameGoal(next, nextPlanGoal(state, t))) {
    const s = sessionOfWorkout(goal.workout.id);
    const w = sessionWorkout(planById(state.id), s.week, s.n, t);
    if (w) out.goal = workoutGoal(w);
  }
  return out;
}

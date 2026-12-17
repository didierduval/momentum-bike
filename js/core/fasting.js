// Fasting (4.0, docs/health/fasting.md): what a fast is, the plans and their eating window, where the rider is now (a
// fast runs, one is due, they eat, none is planned), overlaps, forgotten timers, and the history. Pure: no DOM, no
// storage, no clock (`now` is passed in).
//
// Two kinds of time: a fast is measured in real hours (its `at` and `end` are moments), the eating window is clock times
// of a day. A night with a clock change is one hour shorter or longer by the clock; the hours fasted stay true.
// A fast belongs to the day it ends on: the night from Monday to Tuesday, and Tuesday's eating window, are Tuesday's.

import { entryBase } from './log-entry.js';
import { dayKey, daysBetween, keyParts, keyStart, lastDays, shiftDay } from './day.js';
import { FAST_DAYS, FAST_PLANS } from './fasting-settings.js';

const MIN = 60_000;
const HOUR = 3_600_000;
const DAY_MIN = 1440;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
/** The longest fast a log keeps (hours). */
export const FAST_MAX_HOURS = 72;
/** A timer that runs longer than this was probably forgotten: the page asks when the fast really ended. */
export const FORGOT_HOURS = 36;
/** The longest goal a fast can have (hours). */
export const GOAL_MAX_HOURS = 24;
/** Under 18: a night without food, and no more (ARCHITECTURE §10 D60). */
export const MINOR_PLAN = '12:12';
/** Plans of more than this many hours say one thing more. */
export const LONG_PLAN_HOURS = 18;
/** 4.17.0: what is logged this soon after a fast began is the meal before it, written down late (hours). */
const LATE_LOG_HOURS = 1;
/** Two fasts may touch; less than this much in common is the minutes of a time field. */
const TOUCH = MIN;

// ---- a fast -----------------------------------------------------------------------------------------------------

/** The hours without food of a plan ('16:8' → 16), or null. @param {string} plan @param {number|null} [ownHours] */
export function planHours(plan, ownHours = null) {
  if (plan === 'own') return isNum(ownHours) ? ownHours : null;
  return FAST_PLANS.includes(plan) ? Number(plan.split(':')[0]) : null;
}

/**
 * A fast as stored, or null: { id, at, end, goalH } — `at` its start, `end` null while it runs, `goalH` the hours
 * aimed for (8 to 24). @param {unknown} e
 */
export function cleanFast(e) {
  const base = entryBase(e);
  if (!base) return null;
  const end = isNum(e.end) && e.end > base.at && e.end - base.at <= FAST_MAX_HOURS * HOUR ? Math.round(e.end) : null;
  if (end === null && e.end !== null && e.end !== undefined) return null;
  return { ...base, end, goalH: isNum(e.goalH) && e.goalH >= 8 ? Math.min(GOAL_MAX_HOURS, Math.round(e.goalH * 2) / 2) : 14 };
}

/**
 * The running fast, or null: the newest one, while it has no end. An older one without an end (two phones) stopped when
 * the next began: the list asks for its end. @param {object[]} entries oldest first
 */
export function runningFast(entries) {
  const last = Array.isArray(entries) ? entries.at(-1) : null;
  return last && last.end === null ? last : null;
}

/** Hours of a fast so far or in all. @param {{ at: number, end: number|null }} fast @param {number} now */
export const fastHours = (fast, now) => Math.max(0, ((fast.end ?? now) - fast.at) / HOUR);

/**
 * A running fast ended at a moment, ready for `ctx.health.fasts.put()` — for the food tracker, whose entry ends it. Null
 * when there is nothing to end: no fast, one that has ended, a moment that is not after its start, or more than 72 h.
 * @param {{ at: number, end: number|null }|null|undefined} fast @param {number} at ms
 * @param {boolean} [minor] under 18: the goal is the night's, also when the fast began with a longer one
 */
export function endFastAt(fast, at, minor = false) {
  if (!fast || (fast.end ?? null) !== null || !isNum(at) || at <= fast.at || at - fast.at > FAST_MAX_HOURS * HOUR) return null;
  return { ...fast, end: Math.round(at), ...(minor && { goalH: Math.min(fast.goalH, planHours(MINOR_PLAN)) }) };
}

/** Whether a fast reached its goal (to the minute). @param {object} fast @param {number} now */
export const reachedGoal = (fast, now) => fastHours(fast, now) >= fast.goalH - 1 / 60;

/** The first other fast that shares time with this one, or null. A running fast has no end yet; an older one without an
 * end lasts until the next. @param {object[]} entries @param {{ id?: string|null, at: number, end: number|null }} fast */
export function overlapOf(entries, { id = null, at, end }) {
  const to = end ?? Infinity;
  const list = Array.isArray(entries) ? entries : [];
  return list.find((e, i) => e.id !== id && Math.min(to, e.end ?? list[i + 1]?.at ?? Infinity) - Math.max(at, e.at) > TOUCH) ?? null;
}

/**
 * Whether a fast can be saved: null, or what is wrong — 'when' (a time is missing), 'future', 'order' (it ends before
 * it starts), 'long' (over 72 h; a running one: over 36 h ago) or 'overlap' (overlapOf() says with which).
 * @param {object[]} entries @param {{ id?: string|null, at: number|null, end: number|null }} fast @param {number} now
 * @param {boolean} [running] the fast has no end on purpose
 */
export function checkFast(entries, fast, now, running = false) {
  if (!isNum(fast.at) || (!running && !isNum(fast.end))) return 'when';
  if (fast.at > now || (!running && fast.end > now)) return 'future';
  if (!running && fast.end <= fast.at) return 'order';
  if ((running ? now : fast.end) - fast.at > (running ? FORGOT_HOURS : FAST_MAX_HOURS) * HOUR) return 'long';
  return overlapOf(entries, { ...fast, end: running ? null : fast.end }) ? 'overlap' : null;
}

/**
 * When the rider ate last, for "since my last meal": the latest food entry of the last 36 hours that is after every fast
 * that has ended (null: none). A drink without calories (5 kcal or less) is no meal.
 * @param {{ at: number, n?: { kcal: number } }[]} food @param {object[]} fasts @param {number} now
 */
export function lastMealAt(food, fasts, now) {
  const meals = (Array.isArray(food) ? food : []).filter((e) => e.at <= now && now - e.at <= FORGOT_HOURS * HOUR
    && (e.n?.kcal ?? Infinity) > 5);
  const at = meals.reduce((m, e) => Math.max(m, e.at), 0);
  return at > 0 && !overlapOf(fasts, { at, end: null }) ? at : null;
}

/**
 * 4.17.0: when the rider ate although a fast runs: its first food entry above 5 kcal, or null.
 * @param {{ at: number, n?: { kcal: number } }[]} food @param {object[]} fasts @param {number} now
 */
export function ateDuringFast(food, fasts, now) {
  const run = runningFast(fasts);
  const times = !run ? [] : (Array.isArray(food) ? food : []).filter((e) => e.at >= run.at + LATE_LOG_HOURS * HOUR && e.at <= now
    && (e.n?.kcal ?? Infinity) > 5).map((e) => e.at);
  return times.length ? times.reduce((a, b) => Math.min(a, b)) : null;
}

// ---- the plan and its eating window -------------------------------------------------------------------------------

const toMin = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));
const toClock = (min) => {
  const m = ((Math.round(min) % DAY_MIN) + DAY_MIN) % DAY_MIN;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};
/** A clock time some minutes later (earlier: negative), around midnight. @param {string} hhmm @param {number} min */
export const shiftClock = (hhmm, min) => toClock(toMin(hhmm) + min);

/**
 * The plan that counts: the rider's, or the night (12:12) under 18.
 * @param {object} s settings.health.fasting @param {boolean} [minor]
 * @returns {{ id: string, hours: number, eat: number, from: string, until: string }} hours without food, hours to eat,
 *   the window's clock times
 */
export function fastPlan(s, minor = false) {
  const id = minor ? MINOR_PLAN : s.plan;
  const hours = planHours(id, s.ownHours) ?? 14;
  return { id, hours, eat: 24 - hours, from: shiftClock(s.eatUntil, -(24 - hours) * 60), until: s.eatUntil };
}

/** Whether a plan's fast starts on the day before the day it ends on. @param {ReturnType<typeof fastPlan>} plan */
export const startsDayBefore = (plan) => toMin(plan.from) < plan.hours * 60;

/** Whether a day has an eating window (a fast that ends on it). @param {object} s @param {string} key */
export function plannedDay(s, key) {
  const p = keyParts(key);
  return p !== null && s.days.includes(FAST_DAYS[(new Date(p[0], p[1] - 1, p[2]).getDay() + 6) % 7]);
}

/** A clock time on a day (ms, local). @param {string} key @param {string} hhmm */
export function clockOn(key, hhmm) {
  const p = keyParts(key);
  return p ? new Date(p[0], p[1] - 1, p[2], Number(hhmm.slice(0, 2)), Number(hhmm.slice(3))).getTime() : null;
}

/** The planned fast that ends on a day: { key, start, end } (ms). */
export function plannedFast(plan, key) {
  return { key, start: clockOn(startsDayBefore(plan) ? shiftDay(key, -1) : key, plan.until), end: clockOn(key, plan.from) };
}

/** The next planned fast that has not started at `now`. @returns {{ key: string, start: number, end: number }|null} */
export function nextFast(s, plan, now) {
  const today = dayKey(now);
  for (let i = 0; i <= 8; i += 1) {
    const key = shiftDay(today, i);
    const f = plannedDay(s, key) ? plannedFast(plan, key) : null;
    if (f && f.start > now) return f;
  }
  return null;
}

/** The planned fast whose time is now, or null. */
export function dueFast(s, plan, now) {
  const today = dayKey(now);
  return [today, shiftDay(today, 1)].filter((key) => plannedDay(s, key)).map((key) => plannedFast(plan, key))
    .find((f) => f.start <= now && now < f.end) ?? null;
}

/**
 * Where the rider is now.
 * - { kind: 'fasting', run, hours, goalH, goalAt } a fast runs; 'forgotten': it has run for more than 36 h
 * - { kind: 'due', key, start, end } a planned fast should run and does not
 * - { kind: 'eating', start, left, share } the next fast starts within a day (left: ms; share: of the window gone)
 * - { kind: 'free', start } no fast planned until then (null: never)
 * @param {object[]} entries ctx.health.fasts.entries() @param {object} s settings.health.fasting
 * @param {{ now: number, minor?: boolean }} o
 */
export function fastingNow(entries, s, { now, minor = false }) {
  const plan = fastPlan(s, minor);
  const run = runningFast(entries);
  if (run) {
    const hours = fastHours(run, now);
    const goalH = minor ? Math.min(run.goalH, plan.hours) : run.goalH;
    return { kind: hours > FORGOT_HOURS ? 'forgotten' : 'fasting', plan, run, hours, goalH, goalAt: run.at + goalH * HOUR };
  }
  const due = dueFast(s, plan, now);
  if (due && !entries.some((e) => e.end > due.start)) return { kind: 'due', plan, ...due };
  const next = nextFast(s, plan, now);
  const left = next ? next.start - now : null;
  if (left === null || left > 24 * HOUR) return { kind: 'free', plan, start: next?.start ?? null };
  return { kind: 'eating', plan, start: next.start, left, share: Math.max(0, 1 - left / (plan.eat * HOUR)) };
}

/** The latest planned fast that has ended and is free in the log: what "add a past fast" starts from. */
export function suggestPast(entries, s, plan, now) {
  for (let i = 0, key = dayKey(now); i < 60; i += 1, key = shiftDay(key, -1)) {
    const f = plannedDay(s, key) ? plannedFast(plan, key) : null;
    if (f && f.end <= now && !overlapOf(entries, { at: f.start, end: f.end })) return { at: f.start, end: f.end };
  }
  return { at: now - plan.hours * HOUR, end: now };
}

// ---- what usually happens -----------------------------------------------------------------------------------------

/** What usually happens in the body, from these hours on (sources: docs/health/fasting.md). */
export const FAST_STAGES = Object.freeze([
  Object.freeze({ id: 'meal', from: 0 }), Object.freeze({ id: 'stores', from: 4 }),
  Object.freeze({ id: 'fat', from: 12 }), Object.freeze({ id: 'low', from: 18 }),
]);

/**
 * The stages a fast of `goalH` hours goes through (never one beyond the goal, unless the fast is already there), the
 * current one marked. @param {number} goalH @param {number|null} hours of the running fast (null: none)
 */
export function stagesFor(goalH, hours = null) {
  const shown = FAST_STAGES.filter((x) => x.from < goalH || (hours !== null && hours >= x.from));
  return shown.map((x, i) => {
    const to = shown[i + 1]?.from ?? null;
    return { ...x, to, now: hours !== null && hours >= x.from && (to === null || hours < to), past: hours !== null && to !== null && hours >= to };
  });
}

// ---- the history --------------------------------------------------------------------------------------------------

/**
 * The fasts by the day they ended on (the running one: today, from the day its goal is on, 4.17.0 until it was forgotten): key → { hours, goalH, met } of its longest fast; a day is
 * met when one of its fasts reached its own goal. @param {object[]} entries @param {number} now
 */
export function fastsByDay(entries, now) {
  const out = new Map();
  const run = runningFast(entries);
  for (const e of entries) {
    // a second timer without an end (another phone's) counts once it ends; tonight's fast once its day has come
    if (e.end === null && (e !== run || dayKey(e.at + e.goalH * HOUR) > dayKey(now) || fastHours(e, now) > FORGOT_HOURS)) continue;
    const key = dayKey(e.end ?? now);
    const hours = fastHours(e, now);
    const d = out.get(key) ?? { hours: -1, goalH: e.goalH, met: false };
    if (hours > d.hours) Object.assign(d, { hours, goalH: e.goalH });
    d.met = d.met || reachedGoal(e, now);
    out.set(key, d);
  }
  return out;
}

/** The last `n` days for the bars: { key, hours (null: none), goalH, met, planned }. */
export function fastDays(entries, s, now, n) {
  const days = fastsByDay(entries, now);
  return lastDays(now, n).map((key) => ({ key, hours: null, goalH: null, met: false, ...days.get(key), planned: plannedDay(s, key) }));
}

/**
 * The numbers of the history. Streak: days in a row that reached the goal; a day without a planned fast neither counts
 * nor breaks it (one that reached the goal counts), and today is still open. Average: the fasts that ended in the last
 * 30 days; longest: of all. @returns {{ streak: number, longest: number|null, average: number|null, n: number, met: number }}
 */
export function fastStats(entries, s, now) {
  const days = fastsByDay(entries, now);
  const today = dayKey(now);
  const span = entries.length ? Math.max(0, daysBetween(dayKey(entries[0].at), today)) : -1;
  let streak = 0;
  for (let i = 0, key = today; i <= span; i += 1, key = shiftDay(key, -1)) {
    if (days.get(key)?.met === true) streak += 1;
    else if (key !== today && plannedDay(s, key)) break;
  }
  const done = entries.filter((e) => e.end !== null);
  const from = keyStart(lastDays(now, 30)[0]);
  const month = done.filter((e) => e.end >= from);
  const hours = month.map((e) => fastHours(e, now));
  return { streak, longest: done.length ? Math.max(...done.map((e) => fastHours(e, now))) : null,
    average: hours.length ? hours.reduce((a, b) => a + b, 0) / hours.length : null, n: month.length,
    met: month.filter((e) => reachedGoal(e, now)).length };
}

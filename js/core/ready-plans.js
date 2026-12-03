// Ready-made mixed plans (2.9.0; PLAN §3.5, decision row 10, feature 20): "Stronger legs for cycling" (6 weeks of rides
// and strength days) and "Strength basics" (4 weeks, no bike needed). They sit beside the four ride plans of
// js/core/plans.js in the plan sheet and are shared the same way (kind 'p', by id), but they do not follow D22's
// tracker: "Start this plan" lays one out as a plan of your own (js/core/my-plans.js) on the days the rider picks —
// one entry per slot and stretch of weeks, a weekly rule that ends after so many weeks — so Up next, My plans, the
// calendar and sharing all work on it as on any plan of yours, and a missed day moves nothing. Pure: no DOM, no clock,
// no copy (names: strings.js `plan.<id>.name|short|desc`).

import { DAY_CODES, addDays, newPlan, validatePlan, validateRule, weekdayOfKey } from './my-plans.js';

/** A strength workout (`more`: extra rounds), a library bike workout, as a plan entry's WHAT. */
const S = (id, more = 0) => Object.freeze({ type: 'strength', id, ...(more ? { more } : {}) });
const B = (id) => Object.freeze({ type: 'bike', id });

/** The workout a strength day falls back to when My equipment lacks what its own workout needs (PLAN §3.5). */
export const FALLBACK_STRENGTH = 'st-legs';

const weeks = (n, days) => Array.from({ length: n }, () => Object.freeze([...days]));

/**
 * The ready-made plans, in list order. Each week lists its days in order; with the riding days a rider picks, the
 * k-th day of a week falls on the k-th picked day from the plan's first day on. `bike`: it has rides (left out of the
 * list without the bike).
 */
export const READY_PLANS = Object.freeze([
  Object.freeze({
    id: 'legs-cycling', bike: true,
    // rides and strength days alternate: Steady 30 and Cadence builder, then Endurance 45 and Hill repeats; Legs and
    // glutes, then Band lower body, then Dumbbell full body; Core 10 on the second strength day
    weeks: Object.freeze([
      ...weeks(2, [B('steady-30'), S('st-legs'), B('cadence-builder'), S('st-core-10')]),
      ...weeks(1, [B('steady-30'), S('st-band-lower'), B('cadence-builder'), S('st-core-10')]),
      ...weeks(1, [B('endurance-45'), S('st-band-lower'), B('hill-repeats'), S('st-core-10')]),
      ...weeks(2, [B('endurance-45'), S('st-dumbbell'), B('hill-repeats'), S('st-core-10')]),
    ]),
  }),
  Object.freeze({
    id: 'strength-basics', bike: false,
    weeks: Object.freeze([
      ...weeks(2, [S('st-full-body'), S('st-core-10'), S('st-legs')]),
      ...weeks(2, [S('st-full-body', 1), S('st-core-10', 1), S('st-legs', 1)]),   // one more round in weeks 3–4
    ]),
  }),
]);

/** The ids of the ready-made plans. */
export const READY_PLAN_IDS = Object.freeze(READY_PLANS.map((p) => p.id));

/** A ready-made plan, or null. @param {unknown} id */
export function readyPlanById(id) {
  return READY_PLANS.find((p) => p.id === id) ?? null;
}

/**
 * Weeks, days a week and days in all.
 * @param {{ weeks: object[][] }} p
 * @returns {{ weeks: number, perWeek: number, total: number }}
 */
export function readyShape(p) {
  const list = p?.weeks ?? [];
  return { weeks: list.length, perWeek: list[0]?.length ?? 0, total: list.reduce((n, w) => n + w.length, 0) };
}

/** Riding days a ready-made plan suggests (Monday first): 4 a week Mon, Tue, Thu, Sat; 3 a week Mon, Wed, Fri. */
export function readyDefaultDays(p) {
  return readyShape(p).perWeek === 4 ? ['MO', 'TU', 'TH', 'SA'] : ['MO', 'WE', 'FR'];
}

/**
 * The plan's weeks grouped where they are the same: [{ from, to, days: WHAT[] }] (weeks 1-based), for the overview
 * ("Weeks 1–2: Steady 30 · Legs and glutes · …").
 * @param {{ weeks: object[][] }} p
 */
export function readyStretches(p) {
  const out = [];
  (p?.weeks ?? []).forEach((days, i) => {
    const last = out[out.length - 1];
    if (last && JSON.stringify(last.days) === JSON.stringify(days)) last.to = i + 1;
    else out.push({ from: i + 1, to: i + 1, days });
  });
  return out;
}

/**
 * The picked days in the order they come from the plan's first day: started on a Thursday with Mon, Tue, Thu, Sat
 * picked, Thu, Sat, Mon, Tue — so rides and strength days still alternate in the first week.
 * @param {string} startKey 'YYYY-MM-DD'
 * @param {Iterable<string>} days weekday codes
 * @returns {string[]}
 */
export function slotDays(startKey, days) {
  const chosen = new Set(days ?? []);
  const first = weekdayOfKey(startKey);
  if (first === null) return [];
  return Array.from({ length: 7 }, (_, k) => DAY_CODES[(first + k) % 7]).filter((c) => chosen.has(c));
}

/**
 * The plan laid out as entries of a plan of yours: for each day of the week (slot) and each stretch of weeks that
 * keeps the same workout there, one weekly entry on that slot's weekday, from the stretch's first plan week (the 7
 * days from the first day + 7 (w − 1)) for as many weeks as the stretch lasts. A strength day whose workout needs
 * equipment the rider lacks (`fits` false) takes FALLBACK_STRENGTH. Null unless exactly as many days as the plan has
 * days a week are picked, and the start is a real day.
 * @param {string} planId
 * @param {{ start: string, days: Iterable<string>, fits?: (id: string) => boolean }} opts
 * @returns {{ id: string, what: object, rule: object, more?: number }[] | null}
 */
export function readyEntries(planId, { start, days, fits = () => true } = {}) {
  const p = readyPlanById(planId);
  const slots = slotDays(start, days);
  const shape = readyShape(p);
  if (!p || !slots.length || slots.length !== shape.perWeek || [...new Set(days)].length !== slots.length) return null;
  const pick = (what) => (what.type === 'strength' && !fits(what.id) ? { ...what, id: FALLBACK_STRENGTH } : what);
  const runs = [];
  slots.forEach((day, j) => {
    let run = null;
    p.weeks.forEach((week, w) => {
      const what = pick(week[j]);
      const same = run && JSON.stringify(run.what) === JSON.stringify(what);
      if (same) run.count += 1;
      else {
        run = { day, week: w, what, count: 1, j };
        runs.push(run);
      }
    });
  });
  // in day order of the plan: by first week, then slot
  runs.sort((a, b) => a.week - b.week || a.j - b.j);
  const entries = runs.map((r, i) => {
    const { more, ...what } = r.what;
    const rule = validateRule({ start: addDays(start, 7 * r.week), freq: 'week', every: 1, days: [r.day], end: 'after',
      count: r.count });
    return { id: `e${i + 1}`, what, rule, ...(more ? { more } : {}) };
  });
  return entries.every((e) => e.rule) ? entries : null;
}

/**
 * "Start this plan": a new plan of yours named after the ready-made plan (made unique), switched on, with its
 * entries (readyEntries). Null when the fields do not make a start.
 * @param {string} planId
 * @param {{ now: number, name: string, start: string, days: Iterable<string>, fits?: (id: string) => boolean,
 *   taken?: string[], names?: string[] }} opts
 * @returns {import('./my-plans.js').MyPlan|null}
 */
export function readyToMyPlan(planId, { now, name, start, days, fits, taken = [], names = [] } = {}) {
  const entries = readyEntries(planId, { start, days, fits });
  if (!entries) return null;
  const plan = validatePlan({ ...newPlan({ now, name, taken, names }), entries });
  return plan && plan.entries.length === entries.length ? plan : null;
}

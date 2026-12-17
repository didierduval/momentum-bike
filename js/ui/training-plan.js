// Training plans on screen (1.3; UX §5.1.1, §5.7, §7.26, §9.17; ARCHITECTURE §10 D22): the Settings › Goals ›
// Training plan row value, the "Today's plan" card of Ride home, the plan sheet — the plans, one plan's weeks with its
// first day and riding days, the plan you follow with every ride's state, Ride this, Skip and Stop — and the app's
// hooks for saved and resumed rides. The rules live in js/core/plans.js, the copy in js/ui/strings.js (D10). Pure
// helpers first (unit-tested), then the DOM.

import { announce, h, icon } from './dom.js';
import { t } from './strings.js';
import { DATE_LOCALE, fmtRange } from '../core/format.js';
import { LIBRARY_IDS, workoutGoal, workoutRange, workoutSec } from '../core/workouts.js';
import { isRide } from '../core/activity.js';   // 2.0 (D32): a bike plan's days are done by rides only
import {
  PLANS, addDays, afterResume, afterRideSaved, afterSkip, afterUndoSkip, dayKey, defaultDays, isPlanGoal, newPlanState,
  noonOf, parseDayKey, parseSessionKey, planById, planShape, planStatus, plannedDays, sessionWorkout,
} from '../core/plans.js';
import {   // 3.3 your own training plans (UX §7.62, D49)
  OWN_PLAN_LIMITS, addRide, addWeek, deleteRide, deleteWeek, draftOf, draftToPlan, duplicateWeek, goalAfterEdit,
  isOwnPlanId, moveRide, moveWeek, myWorkout, newDraft, ownPlans, putRidePlan, setRide, stateAfterEdit, validateRideSpec,
} from '../core/plans.js';
import { cleanPlanName } from '../core/my-plans.js';
import { reminderDays } from './reminders.js';
import { libraryWorkout } from '../core/workouts.js';
import { strengthWorkoutById } from '../core/strength-library.js';
import { putPlan } from '../core/my-plans.js';
import {
  READY_PLANS, readyDefaultDays, readyPlanById, readyShape, readyStretches, readyToMyPlan, slotDays,
} from '../core/ready-plans.js';
import { missingEquipment, workoutEquipment } from './workouts-model.js';
import { pressRepeat } from './sheets.js';   // 3.3 the ride sheet's minutes
import { guardForm, keptForm } from './form-guard.js';   // 4.17.0 a draft also survives a reload

const DAY_MS = 86_400_000;
const START_AHEAD_DAYS = 60;                 // the first day can be picked up to two months ahead
const FREE_GOAL = Object.freeze({ type: 'free', value: null, zone: null });
const RIDER_CLOSE = new Set(['back', 'escape', 'scrim', 'drag']);   // the rider closed the sheet (not the app)
let seq = 0;
/** 3.3: an editor's draft whose sheet the app closed (a ride started) or the rider kept: it opens again next time. */
let parked = null;

// ---- pure helpers (unit-tested) ---------------------------------------------------------------------------------

/**
 * A plan's name from strings.js (`plan.<id>.name`; `.short` is the Settings row's, `.desc` its line); 3.3: one of
 * yours, its own name ("Untitled plan" without one).
 * @param {string} id
 */
export const planName = (id) => (isOwnPlanId(id) ? planById(id)?.name || t('tp.untitled') : t(`plan.${id}.name`));

/** 3.3: the short name (Train's plan row, the Settings value): a built-in plan's `.short`, yours its name. */
export const planShortName = (id) => (isOwnPlanId(id) ? planName(id) : t(`plan.${id}.short`));

/** 3.3: a plan's line: a built-in plan's `.desc`; yours "Your own plan." or "Your version of Get started." */
export function planDesc(id) {
  if (!isOwnPlanId(id)) return t(`plan.${id}.desc`);
  const from = planById(id)?.from;
  return from ? t('tp.descFrom', { name: t(`plan.${from}.name`) }) : t('tp.desc');
}

/**
 * 2.9.0: the plans the sheet lists — the ride plans (with the bike), then the ready-made mixed plans (Strength basics
 * also without the bike) — as { id, ready, weeks, perWeek }. 3.3: your own ride plans first (`own: true`).
 * @param {boolean} bikeOn settings.activities.bike !== false
 */
export function listedPlans(bikeOn = true) {
  return [
    ...(bikeOn ? ownPlans().map((p) => ({ id: p.id, ready: false, own: true, ...planShape(p) })) : []),
    ...(bikeOn ? PLANS.map((p) => ({ id: p.id, ready: false, ...planShape(p) })) : []),
    ...READY_PLANS.filter((p) => bikeOn || !p.bike).map((p) => ({ id: p.id, ready: true, ...readyShape(p) })),
  ];
}

/**
 * "6 weeks · 4 rides a week", or for a ready-made plan "6 weeks · 4 days a week"; 3.3 yours, which may be one week
 * long or have one ride a week: "1 week · 3 rides a week".
 */
export function planFacts(row) {
  if (row.own) return `${t('tp.weeks', { n: row.weeks })} · ${t('tp.perWeek', { n: row.perWeek })}`;
  return t(row.ready ? 'plan.ready.facts' : 'plan.facts', { weeks: row.weeks, n: row.perWeek });
}

/** 3.3: a ride of your plan in words: "Easy 20 min", "Steady 45 min", a bike workout's name. */
export function rideSpecName(spec) {
  if (spec?.kind === 'library') return libraryWorkout(spec.id, t)?.name ?? spec.id;
  if (spec?.kind === 'mine') return myWorkout(spec.id)?.name ?? t('plan.wo.steady', { n: spec.min });
  return t(spec?.kind === 'easy' ? 'plan.wo.easy' : 'plan.wo.steady', { n: spec?.min ?? 0 });
}

/** 3.3: a ride's minutes (a bike workout's, rounded). */
export function rideSpecMin(spec) {
  if (spec?.kind === 'library') return Math.round(workoutSec(libraryWorkout(spec.id, t)) / 60);
  if (spec?.kind === 'mine' && myWorkout(spec.id)) return Math.round(workoutSec(myWorkout(spec.id)) / 60);
  return spec?.min ?? 0;
}

/** 3.3: the editor's count, "6 weeks · 18 rides · 7 h 30 min" without the time: "6 weeks · 18 rides". */
export function draftFacts(weeks) {
  const rides = weeks.reduce((n, w) => n + w.length, 0);
  return `${t('tp.weeks', { n: weeks.length })} · ${t('tp.rides', { n: rides })}`;
}

/** 3.3: whether the draft changed since the editor opened (name and rides; the keys don't count). */
export const draftSig = (d) => JSON.stringify([cleanPlanName(d?.name ?? ''), (d?.weeks ?? []).map((w) => w.map((r) => r.spec))]);

/** The editor as this tab kept it (4.17.0: a reload, an update), every ride read back; null when there is none. @param {unknown} raw */
export function revivedEdit(raw) {
  const d = raw?.draft;
  if (typeof raw?.start !== 'string' || typeof d?.name !== 'string' || !Array.isArray(d.weeks)) return null;
  const str = (v) => (typeof v === 'string' ? v : null);
  const weeks = d.weeks.slice(0, OWN_PLAN_LIMITS.maxWeeks).map((w) => (Array.isArray(w) ? w : []).map((r) => ({ spec: validateRideSpec(r?.spec), key: str(r?.key) }))
    .filter((r) => r.spec).slice(0, OWN_PLAN_LIMITS.maxRides)).filter((w) => w.length);
  if (!weeks.length) return null;
  const back = typeof raw.back?.overview === 'string' ? { overview: raw.back.overview } : raw.back === 'plan' ? 'plan' : 'list';
  return { draft: { id: str(d.id), name: d.name, from: str(d.from), weeks }, start: raw.start, follow: raw.follow === true, back,
    copyOf: str(raw.copyOf), err: null };
}

/** 4.17.0: the title of a plan that ended: most of its rides skipped, it is over, not complete. @param {{ done: number, total: number }} st */
export const planEndTitle = (st) => t(st.done === st.total ? 'plan.end.allTitle' : st.done * 2 < st.total ? 'plan.end.over' : 'plan.end.title');

/** A ready-made plan's day in words: a strength workout's name (with "one more round"), a bike workout's. */
export function readyDayName(what) {
  if (what?.type === 'bike') return libraryWorkout(what.id, t)?.name ?? what.id;
  const name = t(`sw.${what?.id}.name`);
  return what?.more ? t('plan.ready.more', { name }) : name;
}

/**
 * The first day on or after `startKey` that falls on the weekday `code` (noon), or null.
 * @param {string} startKey 'YYYY-MM-DD'
 * @param {string} code weekday code
 */
export function firstSlot(startKey, code) {
  const from = parseDayKey(startKey);
  const want = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'].indexOf(code);
  if (!from || want < 0) return null;
  for (let k = 0; k < 7; k += 1) {
    const d = addDays(from, k);
    if (d.getDay() === want) return d;
  }
  return null;
}

/**
 * A ready-made plan's overview: its stretches of weeks, "Weeks 1–2" / "Week 3", each with its days in order.
 * @param {{ weeks: object[][] }} p
 * @returns {{ title: string, rides: string }[]}
 */
export function readyOverview(p) {
  return readyStretches(p).map((s) => {
    const title = s.from === s.to ? t('plan.weekN', { n: s.from }) : t('plan.ready.weeksN', { from: s.from, to: s.to });
    // every day one more round: said once, in the title ("Weeks 3–4 · one more round")
    const more = s.days.length > 0 && s.days.every((d) => d.more > 0);
    return { title: more ? t('plan.ready.moreWeeks', { weeks: title }) : title,
      rides: s.days.map((d) => readyDayName(more ? { ...d, more: 0 } : d)).join(' · ') };
  });
}

/**
 * A day in words, relative to `now`: "today", "tomorrow", the weekday within the week ("Thursday"), else a short date
 * ("Mon 7 Dec"), in DATE_LOCALE. '' for an invalid day.
 * @param {Date|number} day
 * @param {Date|number} now
 * @param {string} [locale]
 */
export function dayWord(day, now, locale = DATE_LOCALE) {
  const a = noonOf(now);
  const b = noonOf(day);
  if (!a || !b) return '';
  const diff = Math.round((b.getTime() - a.getTime()) / DAY_MS);
  if (diff === 0) return t('plan.day.today');
  if (diff === 1) return t('plan.day.tomorrow');
  if (diff > 1 && diff < 7) return new Intl.DateTimeFormat(locale, { weekday: 'long' }).format(b);
  return shortDay(b, locale);
}

/** "Fri 4 Dec" (DATE_LOCALE). */
export function shortDay(day, locale = DATE_LOCALE) {
  const d = noonOf(day);
  return d ? new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short' }).format(d) : '';
}

/** "Friday 27 November" (DATE_LOCALE). */
export function longDay(day, locale = DATE_LOCALE) {
  const d = noonOf(day);
  return d ? new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long' }).format(d) : '';
}

/**
 * Settings › Goals › Training plan value (UX §5.7): "Off", "Ride 45 min · week 2 of 6" (the week of the next ride),
 * or "Ride 45 min · done" once every ride is done or skipped (4.17.0 "· Plan over": most of them skipped).
 * @param {object|null} state settings.training.plan
 * @param {{ now?: number }} [opts]
 */
export function planRowValue(state, { now = Date.now() } = {}) {
  const p = planById(state?.id);
  if (!p) return t('set.goals.plan.off');
  const st = planStatus(p, state, { now });
  const name = planShortName(p.id);   // 3.3: yours by its own name
  if (st.finished) return st.done * 2 < st.total ? `${name} · ${t('plan.end.over')}` : t('set.goals.plan.done', { name });
  return t('set.goals.plan.value', { name, week: st.week, weeks: st.weeks });
}

/**
 * A workout's minutes, knob levels (offsets resolved against the usual level) and cadence: "25 min · knob 6–8 ·
 * 70–90 rpm"; parts without a target are left out.
 * @param {import('../core/workouts.js').Workout} w
 * @param {{ base?: number, levels?: number }} [opts]
 */
export function workoutFacts(w, { base = 8, levels = 16 } = {}) {
  const r = workoutRange(w, { base, levels });
  const level = r.level ? (r.level[0] === r.level[1] ? String(r.level[0]) : fmtRange(r.level[0], r.level[1])) : null;
  return t('plan.targets', { min: Math.round(workoutSec(w) / 60), level,
    rpm: r.cadence ? fmtRange(r.cadence[0], r.cadence[1]) : null });
}

/**
 * What the "Today's plan" card shows (UX §7.26), or null without a plan to follow:
 * - `due` (a ride is due today): "Week 2 · ride 1 of 3 · Steady 25 min", its note, "Ride this" — or "Set as today's
 *   ride" once the next ride's goal is that session — and "Skip";
 * - `next` (nothing due today): "Next: Thursday · Steady 25 min", after "Done for today." when a plan ride was ridden
 *   today;
 * - `finished`: the congratulation and "Choose another plan".
 * @param {{ state: object|null, goal?: object|null, now?: number, rides?: object[] }} input goal: the next ride's
 * @returns {object|null}
 */
export function planCardModel({ state, goal = null, now = Date.now(), rides = [] }) {
  const p = planById(state?.id);
  if (!p) return null;
  const st = planStatus(p, state, { now, rides });
  if (st.finished) {
    return { kind: 'finished', planId: p.id, title: planEndTitle(st),
      line: t('plan.end.line', { done: st.done, total: st.total, name: planName(p.id) }) };
  }
  const s = st.next;
  const w = s && sessionWorkout(p, s.week, s.n, t);
  if (!w) return null;
  if (st.today) {
    return { kind: 'due', planId: p.id, key: s.key, name: w.name, note: w.note, set: isPlanGoal(goal, p.id, s.key),
      line: t('plan.card.session', { week: s.week, n: s.n, count: s.count, name: w.name }) };
  }
  return { kind: 'next', planId: p.id, key: s.key, name: w.name, doneToday: st.doneToday,
    line: t('plan.card.next', { day: dayWord(s.due, now), name: w.name }) };
}

/**
 * The plan page's weeks (UX §7.26): every ride with its name and state — "Done", "Skipped", "Today" or the day it is
 * due ("Thu 3 Dec": the next ride's day, the later ones on the riding days after it).
 * @param {{ weeks: object[][] }} p
 * @param {ReturnType<typeof planStatus>} st
 * @returns {{ week: number, title: string, rides: { key: string, name: string, status: string, when: string }[] }[]}
 */
export function planWeeks(p, st) {
  const weeks = [];
  for (const s of st.sessions) {
    const w = sessionWorkout(p, s.week, s.n, t);
    weeks[s.week - 1] ??= { week: s.week, title: t('plan.weekN', { n: s.week }), rides: [] };
    const when = s.status === 'done' || s.status === 'skipped' || s.status === 'today' ? t(`plan.status.${s.status}`)
      : shortDay(s.due ?? s.planned);
    weeks[s.week - 1].rides.push({ key: s.key, name: w?.name ?? '', status: s.status, when });
  }
  return weeks;
}

/**
 * The overview of a plan (before it starts): every week with its rides, "Steady 20 min · Easy 15 min · Steady 20 min".
 * @param {{ id: string, weeks: object[][] }} p
 * @returns {{ title: string, rides: string }[]}
 */
export function overviewWeeks(p) {
  return (p?.weeks ?? []).map((rides, i) => ({
    title: t('plan.weekN', { n: i + 1 }),
    rides: rides.map((_, j) => sessionWorkout(p, i + 1, j + 1, t)?.name ?? '').join(' · '),
  }));
}

/**
 * The first day the sheet offers (`value`) and its range: today up to START_AHEAD_DAYS ahead, as 'YYYY-MM-DD'.
 * @param {number} now
 */
export function startRange(now) {
  const today = noonOf(now);
  return { value: dayKey(today), min: dayKey(today), max: dayKey(addDays(today, START_AHEAD_DAYS)) };
}

/**
 * Where the plan sheet puts the keyboard focus after its body redraws (UX §7.26, §12): back on the control that had it
 * when the new view has one with the same data-fk, else on the view's own target (a new view: its heading), else —
 * the control went away, e.g. skipping the last ride turned the plan page into the finished plan — on the view's
 * heading (the plans: the first plan), so the focus never drops out of the sheet. Null: the focus was not in the
 * sheet's body or footer, so it stays where it is.
 * @param {{ keep: string|null, kept: boolean, focus?: string|null }} o keep: the data-fk of the focused control;
 *   kept: the redrawn view has a control with that data-fk; focus: the view's own focus target (a selector)
 * @returns {{ selector: string, scroll: boolean } | null} scroll: bring the target into view
 */
export function redrawFocus({ keep, kept, focus = null }) {
  if (keep && kept) return { selector: `[data-fk="${keep}"]`, scroll: false };
  if (focus) return { selector: focus, scroll: true };
  return keep ? { selector: '[data-fk="title"], .list-row', scroll: true } : null;
}

/**
 * What "Start this plan" would save from the sheet's fields, or null while they don't make a start: exactly as many
 * riding days as the plan's rides a week, and a first day (a day in the past starts today).
 * @param {string} planId
 * @param {{ start: string, days: Iterable<string>, now: number }} fields
 * @returns {{ state: object, first: Date } | null}
 */
export function startChoice(planId, { start, days, now }) {
  const p = planById(planId);
  const list = [...(days ?? [])];
  const picked = parseDayKey(start);
  if (!p || !picked || list.length !== planShape(p).perWeek) return null;
  const today = noonOf(now);
  const state = newPlanState(planId, { start: picked < today ? today : picked, days: list });
  return state ? { state, first: plannedDays(1, state.startedAt, state.days)[0] } : null;
}

// ---- actions (Ride home card, plan sheet) ------------------------------------------------------------------------

/** The next ride's goal, as Ride home shows it (the recorder's idle goal, else settings.goals.ride). */
const nextGoalOf = (ctx) => ctx.recorder?.goal ?? ctx.settings?.goals?.ride ?? null;

/** Through ctx.setGoal, so the recorder's idle goal and settings.goals.ride stay one (app.js). */
function setNextGoal(ctx, goal) {
  if (typeof ctx.setGoal === 'function') return ctx.setGoal(goal);
  return ctx.saveSettings?.({ goals: { ride: goal } });
}

/**
 * "Ride this": the session's workout becomes the next ride's goal (the next ride takes it), with a toast; `go` also
 * leaves for Ride home (from Settings).
 * @param {object} ctx
 * @param {string} key session key
 * @param {{ go?: boolean }} [opts]
 * @returns {boolean}
 */
export function choosePlanRide(ctx, key, { go = false } = {}) {
  const p = planById(ctx.settings?.training?.plan?.id);
  const k = parseSessionKey(key);
  const w = p && k ? sessionWorkout(p, k.week, k.n, t) : null;
  if (!w) return false;
  setNextGoal(ctx, workoutGoal(w));
  ctx.ui?.toast?.(t('plan.toast.set', { name: w.name }));
  if (go && ctx.router?.current?.route !== 'ride') ctx.router?.go?.('#/ride');
  return true;
}

/**
 * "Skip": the session is skipped (and the next ride's goal moves on when it was that session), with an Undo toast
 * that puts the plan back while nothing else changed it, and the goal while it is still the one the skip set
 * (afterUndoSkip: a goal chosen since stays).
 * @param {object} ctx
 * @param {string} key
 * @returns {boolean}
 */
export function skipPlanRide(ctx, key) {
  const before = ctx.settings?.training?.plan ?? null;
  const goalBefore = nextGoalOf(ctx);
  const change = afterSkip({ plan: before, goal: goalBefore }, key, t);
  if (!change) return false;
  const k = parseSessionKey(key);
  const name = sessionWorkout(planById(before.id), k.week, k.n, t)?.name ?? '';
  ctx.saveSettings({ training: { plan: change.plan } });
  if (change.goal) setNextGoal(ctx, change.goal);
  const undo = () => {
    const back = afterUndoSkip({ plan: ctx.settings?.training?.plan ?? null, goal: nextGoalOf(ctx) }, change,
      { plan: before, goal: goalBefore });
    if (!back) return;   // the plan changed since
    ctx.saveSettings({ training: { plan: back.plan } });
    if (back.goal) setNextGoal(ctx, back.goal);
  };
  ctx.ui?.toast?.(t('plan.toast.skipped', { name }), { action: { label: t('common.undo'), onClick: undo } });
  return true;
}

/**
 * "Stop the plan" (confirm): no plan any more; a plan ride waiting as the next ride's goal becomes a free ride.
 * @param {object} ctx
 * @returns {Promise<boolean>}
 */
export async function stopPlan(ctx) {
  const state = ctx.settings?.training?.plan;
  if (!state) return false;
  const ok = await ctx.ui.confirm({ title: t('plan.stopTitle'), body: t('plan.stopBody'), okText: t('plan.stop'),
    danger: true });
  if (!ok || ctx.settings?.training?.plan?.id !== state.id) return false;
  endPlan(ctx, state);
  return true;
}

/** No plan any more (Stop, or closing a finished plan's card); its workout never lingers as the next ride's goal. */
export function endPlan(ctx, state = ctx.settings?.training?.plan) {
  const goal = nextGoalOf(ctx);
  ctx.saveSettings({ training: { plan: null } });
  if (state && isPlanGoal(goal, state.id)) setNextGoal(ctx, FREE_GOAL);
}

/**
 * "Start this plan": the new plan replaces any finished one (a finished plan's workout never stays the next ride's
 * goal). Nothing changes the next ride's goal otherwise: "Ride this" does.
 * @param {object} ctx
 * @param {object} state newPlanState()
 */
export function startPlan(ctx, state) {
  const old = ctx.settings?.training?.plan;
  const goal = nextGoalOf(ctx);
  ctx.saveSettings({ training: { plan: state } });
  if (old && isPlanGoal(goal, old.id)) setNextGoal(ctx, FREE_GOAL);
}

// ---- app hooks (js/app.js) ---------------------------------------------------------------------------------------

/**
 * 'ride-saved': a non-demo ride that rode the plan's session workout for ≥ 90 % of its moving time marks the session
 * done; when that session was still the next ride's goal, the goal moves on to the next session (a free ride once the
 * plan is finished). A toast says how far the plan is. 2.0: 'ride-saved' fires for every kind of record; any other
 * kind (a workout) leaves the plan as it is.
 * @param {object} ctx
 * @param {object|null} ride the saved ride record
 * @returns {boolean} whether the plan changed
 */
export function planRideSaved(ctx, ride) {
  if (!isRide(ride)) return false;
  const change = afterRideSaved({ plan: ctx.settings?.training?.plan ?? null, goal: nextGoalOf(ctx) }, ride, t);
  if (!change) return false;
  ctx.saveSettings({ training: { plan: change.plan } });
  if (change.goal) setNextGoal(ctx, change.goal);
  const st = planStatus(planById(change.plan.id), change.plan, { now: Date.now() });
  ctx.ui?.toast?.(st.finished ? t('plan.toast.finished') : t('plan.toast.done', { n: st.done, total: st.total }));
  return true;
}

/**
 * 'ride-resumed': "Resume ride" took the saved ride back, so its session is not done until the ride is saved again
 * (a demo ride never counted), and a next ride's goal the save had moved on goes back to that session (afterResume).
 * The ride is paused here, so the goal goes into settings only: ctx.setGoal would apply it to the paused ride, whose
 * goal is that session already.
 * @param {object} ctx
 * @returns {boolean}
 */
export function planRideResumed(ctx) {
  if (ctx.bike?.isSim === true) return false;
  const change = afterResume({ plan: ctx.settings?.training?.plan ?? null, goal: ctx.recorder?.goal ?? null,
    next: ctx.settings?.goals?.ride ?? null }, t);
  if (!change) return false;
  ctx.saveSettings(change.goal ? { training: { plan: change.plan }, goals: { ride: change.goal } }
    : { training: { plan: change.plan } });
  return true;
}

// ---- the Ride home card ------------------------------------------------------------------------------------------

/**
 * The "Today's plan" card (UX §5.1.1, §7.26) for planCardModel(); ride-home.js places it with its other cards. Its
 * buttons are secondary (`.btn--sm`): the bike card holds the view's one primary (UX §4.2).
 * @param {object} ctx
 * @param {ReturnType<typeof planCardModel>} m
 * @param {{ track?: (close: Function) => Function }} [opts] track: Ride home closes the sheets it opened on unmount
 * @returns {HTMLElement}
 */
export function buildPlanCard(ctx, m, { track = (close) => close } = {}) {
  seq += 1;
  const titleId = `plan-card-${seq}`;
  const btn = (cls, fk, label, onClick, extra = {}) => h('button', { class: cls, type: 'button', dataset: { fk },
    onClick, ...extra }, label);
  if (m.kind === 'finished') {
    return h('section', { class: 'card plan-card', 'aria-labelledby': titleId, tabindex: '-1' },
      h('header', { class: 'plan-card__head' }, h('h2', { class: 'overline', id: titleId }, t('set.goals.plan')),
        h('button', { class: 'icon-btn plan-card__close', type: 'button', 'aria-label': t('plan.end.close'),
          dataset: { fk: 'plan-close' }, onClick: () => endPlan(ctx) }, icon('close'))),
      h('p', { class: 'plan-card__line' }, m.title),
      h('p', { class: 'plan-card__note' }, m.line),
      h('div', { class: 'plan-card__actions' },
        btn('btn btn--sm', 'plan-another', t('plan.end.another'),
          () => track(openPlanSheet(ctx, { view: 'list' })), { 'aria-haspopup': 'dialog' })));
  }
  const see = btn('btn btn--text', 'plan-see', t('plan.card.see'), () => track(openPlanSheet(ctx)),
    { 'aria-haspopup': 'dialog' });
  const head = h('header', { class: 'plan-card__head' },
    h('h2', { class: 'overline', id: titleId }, t('plan.card.title')), see);
  const checked = (cls, key) => h('p', { class: cls }, icon('check'), h('span', null, t(key)));
  const parts = [head];
  if (m.kind === 'due') {
    parts.push(h('p', { class: 'plan-card__line' }, m.line), m.note && h('p', { class: 'plan-card__note' }, m.note),
      h('div', { class: 'plan-card__actions' },
        m.set ? checked('plan-card__set', 'plan.card.set')
          : btn('btn btn--sm', 'plan-ride', t('plan.rideThis'), () => choosePlanRide(ctx, m.key)),
        btn('btn btn--ghost btn--sm', 'plan-skip', t('plan.card.skip'), () => skipPlanRide(ctx, m.key))));
  } else {
    if (m.doneToday) parts.push(checked('plan-card__done', 'plan.card.doneToday'));
    parts.push(h('p', { class: 'plan-card__line' }, m.line));
  }
  return h('section', { class: 'card plan-card', 'aria-labelledby': titleId, tabindex: '-1' }, parts);
}

// ---- the plan sheet ----------------------------------------------------------------------------------------------

/**
 * The plan sheet (Settings › Goals › Training plan, and the Ride home card; UX §7.26): without a plan the plans, then
 * one plan's weeks with its first day and riding days and "Start this plan"; with a plan the plan page — the next
 * ride, every week's rides and their state, "Ride this", "Skip this ride", "Stop the plan"; a finished plan offers
 * another. One sheet whose body changes view; it follows settings changes made elsewhere (an Undo toast).
 * @param {object} ctx
 * @param {{ view?: 'list'|'overview'|null, openSheet?: (content: any, opts: object) => Function,
 *   planId?: string|null }} [opts] planId (2.3.4): a shared plan's overview, unless a plan is followed; view 'list': the
 *   plans even while a finished plan is on; 'overview' (3.3.1, a shared plan just added to yours): `planId`'s
 *   overview even while you follow a plan; openSheet: the Settings view's tracked sheet opener
 * @returns {() => void} close
 */
export function openPlanSheet(ctx, { view = null, openSheet = null, planId = null } = {}) {
  seq += 1;
  const id = seq;
  // 3.3 edit: the editor's draft, its signature when it opened, where Back leads, the plan copied (a built-in one's
  // id), whether it was opened from the plan you follow, the name's error
  const s = { view: null, planId: null, days: null, start: null, rides: [], key: '', offs: [], closed: false, edit: null };
  const body = h('div', { class: 'plan' });
  const foot = h('div', { class: 'plan__foot' });
  const plan = () => ctx.settings?.training?.plan ?? null;
  const following = () => planById(plan()?.id);

  let close = null;
  const backBtn = (onClick) => h('button', { class: 'btn btn--text plan__back', type: 'button', dataset: { fk: 'back' },
    onClick }, icon('chevron-left'), t('common.back'));
  // each view's heading takes the focus when the view changes (tabindex -1: focusable, not a tab stop)
  const title = (text) => h('h3', { class: 'plan__title', id: `plan-title-${id}`, tabindex: '-1',
    dataset: { fk: 'title' } }, text);
  // 3.3 `top: false`: the editor redraws where it is (a ride moved, a week added) instead of going back to the top
  const show = (nodes, actions, focus, { top = true } = {}) => {
    const active = globalThis.document?.activeElement;
    const keep = active && (body.contains(active) || foot.contains(active)) ? active.dataset?.fk ?? null : null;
    body.replaceChildren(...nodes.filter(Boolean));
    foot.replaceChildren(...actions.filter(Boolean));
    if (foot.parentElement) foot.parentElement.hidden = foot.childElementCount === 0;
    const find = (sel) => body.querySelector(sel) ?? foot.querySelector(sel);
    const where = redrawFocus({ keep, kept: !!keep && !!find(`[data-fk="${keep}"]`), focus });
    if (focus && top) body.closest('.sheet__body')?.scrollTo?.({ top: 0 });
    if (where) find(where.selector)?.focus?.({ preventScroll: !where.scroll });
  };

  // what the plan page shows: redrawn only when it changes
  const pageKey = () => {
    const p = following();
    if (!p) return '';
    const st = planStatus(p, plan(), { now: Date.now(), rides: s.rides });
    return JSON.stringify([plan(), st.todayKey, st.doneToday, isPlanGoal(nextGoalOf(ctx), p.id, st.next?.key ?? '-')]);
  };

  // ---- the plans ----
  const bike = () => ctx.settings?.activities?.bike !== false;
  const showList = ({ plan: focusPlan = null, first = false } = {}) => {
    s.view = 'list';
    const rows = listedPlans(bike()).map((row) => h('button', { class: 'list-row', type: 'button',
      dataset: { fk: `plan-${row.id}`, plan: row.id },
      // the plan you follow opens its page; 2.9.0 the ready-made plans their own overview
      onClick: () => (row.id === plan()?.id && following() ? showPlan('[data-fk="title"]') : showOverview(row.id)) },
    h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, planName(row.id)),
      h('span', { class: 'list-row__sub' }, planFacts(row)),
      h('span', { class: 'list-row__sub' }, planDesc(row.id))),
    icon('chevron-right', 'list-row__chev')));
    show([h('p', { class: 'plan__lead' }, t(bike() ? 'plan.lead' : 'plan.ready.leadNoBike')), h('div', { class: 'list' }, rows),
      // 3.3: a ride plan of your own, from scratch
      bike() && h('button', { class: 'btn btn--ghost plan__new', type: 'button', dataset: { fk: 'plan-new' },
        onClick: () => editNew() }, icon('plus'), t('tp.new'))],
    [], focusPlan ? `[data-plan="${focusPlan}"]` : first ? '.list-row' : null);
  };

  // ---- 2.9.0: a ready-made mixed plan, before it starts: it becomes a plan of yours ----
  const fits = (id) => {
    const w = strengthWorkoutById(id);
    return !w || missingEquipment(workoutEquipment(w), ctx.library?.get?.()?.equipment ?? null).length === 0;
  };
  const showReady = (planId) => {
    const p = readyPlanById(planId);
    s.view = 'overview';
    if (s.planId !== planId) s.days = null;
    s.planId = planId;
    const shape = readyShape(p);
    const range = startRange(Date.now());
    s.days ??= new Set(readyDefaultDays(p));
    const dateId = `plan-start-${id}`;
    const daysId = `plan-days-${id}`;
    const hintId = `plan-hint-${id}`;
    const blocked = p.bike && !bike();
    const date = h('input', { class: 'input', id: dateId, type: 'date', value: s.start ?? range.value, min: range.min,
      max: range.max, dataset: { fk: 'start' } });
    const firstText = h('span');
    const first = h('p', { class: 'dq plan__first' }, icon('calendar'), firstText);
    const go = h('button', { class: 'btn btn--primary btn--xl', type: 'button', dataset: { fk: 'go' } },
      icon('play', 'ic--fill'), t('plan.start.go'));
    const startKey = () => {
      const today = dayKey(Date.now());
      return date.value && date.value > today ? date.value : today;   // a day in the past starts today
    };
    const sync = () => {
      s.start = date.value;
      const days = slotDays(startKey(), s.days);
      const ok = !blocked && !!parseDayKey(date.value) && days.length === shape.perWeek;
      go.disabled = !ok;
      first.hidden = !ok;
      firstText.textContent = ok ? t('plan.ready.first', { date: longDay(firstSlot(startKey(), days[0])) }) : '';
    };
    const chips = reminderDays().map((d) => {
      const chip = h('button', { class: 'chip', type: 'button', 'aria-label': d.long, dataset: { fk: `day-${d.code}` },
        aria: { pressed: String(s.days.has(d.code)) } }, d.short);
      chip.addEventListener('click', () => {
        if (s.days.has(d.code)) s.days.delete(d.code);
        else s.days.add(d.code);
        chip.setAttribute('aria-pressed', String(s.days.has(d.code)));
        sync();
      });
      return chip;
    });
    date.addEventListener('input', sync);
    date.addEventListener('change', sync);
    go.addEventListener('click', async () => {
      if (go.disabled) return;
      go.disabled = true;
      let made = null;
      let full = false;
      try {
        await ctx.library.update((lib) => {
          const list = lib.plans ?? [];
          const mine = readyToMyPlan(planId, { now: Date.now(), name: planName(planId), start: startKey(), days: s.days,
            fits, taken: list.map((x) => x?.id), names: list.map((x) => x?.name).filter((n) => typeof n === 'string') });
          const r = mine ? putPlan(list, mine) : { saved: false };
          full = !!mine && !r.saved;
          if (r.saved) {
            lib.plans = r.list;
            made = mine;
          }
        });
      } catch (err) {
        console.warn('[plans] ready-made plan not saved', err);
        ctx.ui?.toast?.(t(err?.code === 'readonly' ? 'wt.kit.readonly' : 'err.generic'), { kind: 'error' });
        sync();
        return;
      }
      if (!made) {
        ctx.ui?.toast?.(t(full ? 'myplan.full' : 'err.generic'), { kind: 'warn' });
        sync();
        return;
      }
      close?.();
      ctx.ui?.toast?.(t('plan.ready.added', { name: made.name }), { icon: 'check' });
      ctx.router?.go?.(`#/myplan/${encodeURIComponent(made.id)}`);
    });
    sync();
    show([
      h('div', { class: 'plan__head' }, backBtn(() => showList({ plan: planId })), title(planName(planId)),
        h('button', { class: 'icon-btn plan__more', type: 'button', 'aria-label': t('wt.menu'), 'aria-haspopup': 'dialog',
          dataset: { fk: 'plan-menu' }, onClick: () => import('./workout-picker.js')
            .then((m) => m.openShareMenu(ctx, { title: planName(planId), kind: 'p', planId })) }, icon('more'))),
      h('p', { class: 'plan__sub' }, planFacts({ ready: true, ...shape })),
      h('p', { class: 'plan__lead' }, t(`plan.${planId}.desc`)),
      h('div', { class: 'plan-weeks' }, readyOverview(p).map((w) => h('div', { class: 'plan-week' },
        h('h4', { class: 'plan-week__title' }, w.title), h('p', { class: 'plan-week__rides' }, w.rides)))),
      blocked && h('p', { class: 'dq' }, icon('info'), h('span', null, t('plan.ready.needsBike'))),
      h('div', { class: 'field' }, h('label', { class: 'field__label', for: dateId }, t('plan.start.when')), date),
      h('div', { class: 'field' }, h('span', { class: 'field__label', id: daysId }, t('plan.ready.days')),
        h('div', { class: 'plan-days', role: 'group', 'aria-labelledby': daysId, 'aria-describedby': hintId }, chips),
        h('p', { class: 'field__hint', id: hintId }, t('plan.start.daysHint', { n: shape.perWeek }))),
      first,
      h('p', { class: 'dq' }, icon('info'), h('span', null, t('plan.ready.note'))),
    ], [go], '[data-fk="title"]');
  };

  // ---- one plan, before it starts ----
  const showOverview = (planId) => {
    if (readyPlanById(planId)) {
      showReady(planId);
      return;
    }
    const p = planById(planId);
    if (!p) {
      showList({ first: true });
      return;
    }
    s.view = 'overview';
    if (s.planId !== planId) s.days = null;
    s.planId = planId;
    const shape = planShape(p);
    const range = startRange(Date.now());
    s.days ??= new Set(defaultDays(shape.perWeek));
    const dateId = `plan-start-${id}`;
    const daysId = `plan-days-${id}`;
    const hintId = `plan-hint-${id}`;
    const date = h('input', { class: 'input', id: dateId, type: 'date', value: s.start ?? range.value, min: range.min,
      max: range.max, dataset: { fk: 'start' } });
    const firstText = h('span');
    const first = h('p', { class: 'dq plan__first' }, icon('calendar'), firstText);
    const go = h('button', { class: 'btn btn--primary btn--xl', type: 'button', dataset: { fk: 'go' } },
      icon('play', 'ic--fill'), t('plan.start.go'));
    // 2.9.0: the list can be reached while another plan runs; only one ride plan at a time (Stop it first)
    const busy = !!following() && following().id !== planId
      && !planStatus(following(), plan(), { now: Date.now(), rides: s.rides }).finished;
    const sync = () => {
      s.start = date.value;
      const choice = busy ? null : startChoice(planId, { start: date.value, days: s.days, now: Date.now() });
      go.disabled = !choice;
      first.hidden = !choice;
      firstText.textContent = choice ? t('plan.start.first', { date: longDay(choice.first) }) : '';
    };
    const chips = reminderDays().map((d) => {
      const chip = h('button', { class: 'chip', type: 'button', 'aria-label': d.long, dataset: { fk: `day-${d.code}` },
        aria: { pressed: String(s.days.has(d.code)) } }, d.short);
      chip.addEventListener('click', () => {
        if (s.days.has(d.code)) s.days.delete(d.code);
        else s.days.add(d.code);
        chip.setAttribute('aria-pressed', String(s.days.has(d.code)));
        sync();
      });
      return chip;
    });
    date.addEventListener('input', sync);
    date.addEventListener('change', sync);
    go.addEventListener('click', () => {
      const choice = startChoice(planId, { start: date.value, days: s.days, now: Date.now() });
      if (!choice) return;
      startPlan(ctx, choice.state);
      showPlan('[data-fk="title"]');
    });
    sync();
    const mine = isOwnPlanId(p.id);   // 3.3: one of yours — Edit changes it, Delete; 3.3.1 its link carries it whole
    show([
      h('div', { class: 'plan__head' }, backBtn(() => showList({ plan: planId })), title(planName(p.id)),
        h('button', { class: 'icon-btn plan__more', type: 'button', 'aria-label': t('wt.menu'),
          'aria-haspopup': 'dialog', dataset: { fk: 'plan-menu' }, onClick: () => import('./workout-picker.js')   // 2.3.4
            .then((m) => m.openShareMenu(ctx, { title: planName(p.id), kind: 'p', planId: p.id })) }, icon('more'))),
      h('p', { class: 'plan__sub' }, planFacts({ own: mine, ...shape })),
      h('p', { class: 'plan__lead' }, planDesc(p.id)),
      h('div', { class: 'plan-weeks' }, overviewWeeks(p).map((w) => h('div', { class: 'plan-week' },
        h('h4', { class: 'plan-week__title' }, w.title), h('p', { class: 'plan-week__rides' }, w.rides)))),
      // 3.3: Edit — a built-in plan becomes a copy of yours (it stays as it is), yours changes
      h('button', { class: 'btn btn--ghost plan__edit', type: 'button', dataset: { fk: 'plan-edit' },
        onClick: () => editPlan(p, { back: { overview: p.id } }) }, icon('edit'), t('tp.edit')),
      h('div', { class: 'field' }, h('label', { class: 'field__label', for: dateId }, t('plan.start.when')), date),
      h('div', { class: 'field' }, h('span', { class: 'field__label', id: daysId }, t('plan.start.days')),
        h('div', { class: 'plan-days', role: 'group', 'aria-labelledby': daysId, 'aria-describedby': hintId }, chips),
        h('p', { class: 'field__hint', id: hintId }, t('plan.start.daysHint', { n: shape.perWeek }))),
      first,
      busy && h('p', { class: 'dq' }, icon('info'), h('span', null, t('plan.ready.busy', { name: planName(plan().id) }))),
      mine && h('button', { class: 'btn btn--text btn--danger plan__stop', type: 'button', dataset: { fk: 'plan-delete' },
        onClick: () => deleteOwn(p.id) }, t('tp.delete')),
    ], [go], '[data-fk="title"]');
  };

  // ---- the plan you follow ----
  // each ride reads "Steady 25 min, Thu 3 Dec" (a spoken comma between the two columns); the next ride is the step
  const weekList = (p, st) => h('div', { class: 'plan-weeks' }, planWeeks(p, st).map((w) => h('div',
    { class: 'plan-week' }, h('h4', { class: 'plan-week__title' }, w.title),
    h('ol', { class: 'plan-week__list' }, w.rides.map((r) => h('li', { class: ['plan-sess', `is-${r.status}`],
      'aria-current': r.status === 'today' || r.status === 'next' ? 'step' : null },
    h('span', { class: 'plan-sess__name' }, r.name), h('span', { class: 'u-sr' }, ', '),
    h('span', { class: 'plan-sess__when' }, r.when)))))));

  const showPlan = (focus = null) => {
    const state = plan();
    const p = following();
    if (!p) {
      showList({ first: true });
      return;
    }
    const st = planStatus(p, state, { now: Date.now(), rides: s.rides });
    const goal = nextGoalOf(ctx);
    s.key = pageKey();
    if (st.finished) {
      s.view = 'finished';
      const line = t('plan.end.line', { done: st.done, total: st.total, name: planName(p.id) });
      show([
        h('div', { class: 'plan__head' }, title(planName(p.id))),
        h('div', { class: 'plan-next is-finished' },
          h('p', { class: 'plan-next__name' }, st.done * 2 >= st.total && icon('check'), h('span', null, planEndTitle(st))),
          h('p', { class: 'plan-next__meta' }, line)),
        weekList(p, st),
        // 3.3: Edit — add weeks to a plan of yours and it goes on; a built-in one becomes yours
        h('button', { class: 'btn btn--ghost plan__edit', type: 'button', dataset: { fk: 'plan-edit' },
          onClick: () => editPlan(p, { follow: true, back: 'plan' }) }, icon('edit'),
        t('tp.edit')),
        // 2.10.2 Share what you did: the plan's result (rides done, week by week) and a link to the plan (3.3.1: a
        // plan of yours too, inline); 4.17.0: no ride ridden, nothing to share
        st.done > 0 && h('button', { class: 'btn btn--ghost', type: 'button', dataset: { fk: 'plan-done-share' }, onClick: () => {
          const rows = planWeeks(p, st).map((w) => ({ name: w.title, line: t('done.weekRides',
            { n: w.rides.filter((r) => r.status === 'done').length, total: w.rides.length }) }));
          const weeks = planWeeks(p, st).map((w) => [w.rides.filter((r) => r.status === 'done').length, w.rides.length]);
          import('./share.js').then((m) => m.shareDonePlan(ctx, { planId: p.id, name: planName(p.id), line, rows,
            done: { pd: st.done, pt: st.total, wk: weeks } }))
            .catch((err) => {
              console.warn('[plan] result not shared', err);
              ctx.ui?.toast?.(t('err.generic'), { kind: 'error' });
            });
        } }, icon('share'), t('done.action')),
      ], [h('button', { class: 'btn btn--primary btn--xl', type: 'button', dataset: { fk: 'another' },
        onClick: () => showList({ first: true }) }, t('plan.end.another'))], focus);
      return;
    }
    s.view = 'plan';
    const next = st.next;
    const w = sessionWorkout(p, next.week, next.n, t);
    const set = isPlanGoal(goal, p.id, next.key);
    const knob = { base: ctx.settings?.bike?.level ?? 8, levels: ctx.settings?.bike?.levels ?? 16 };
    const when = st.today ? t('plan.today') : t('plan.nextDay', { day: dayWord(next.due, Date.now()) });
    const where = t('plan.ride', { week: next.week, n: next.n, count: next.count });
    show([
      // 2.9.0: "All plans" — the ready-made plans are there too, and they run beside this one; 3.3.1 its ⋯ (Share ·
      // QR code) as on a plan's overview, so the plan you ride can be shared
      h('div', { class: 'plan__head' }, backBtn(() => showList({ plan: p.id })), title(planName(p.id)),
        h('button', { class: 'icon-btn plan__more', type: 'button', 'aria-label': t('wt.menu'),
          'aria-haspopup': 'dialog', dataset: { fk: 'plan-menu' }, onClick: () => import('./workout-picker.js')
            .then((m) => m.openShareMenu(ctx, { title: planName(p.id), kind: 'p', planId: p.id })) }, icon('more'))),
      h('p', { class: 'plan__sub' }, t('plan.page.progress', { week: st.week, weeks: st.weeks, done: st.done,
        total: st.total })),
      h('div', { class: ['plan-next', st.today && 'is-today'] },
        st.doneToday && h('p', { class: 'plan-card__done' }, icon('check'), h('span', null, t('plan.card.doneToday'))),
        h('p', { class: 'plan-next__over' }, when),
        h('p', { class: 'plan-next__name' }, w.name),
        h('p', { class: 'plan-next__meta' }, `${where} · ${workoutFacts(w, knob)}`),
        w.note && h('p', { class: 'plan-next__note' }, w.note),
        set && h('p', { class: 'plan-card__set' }, icon('check'), h('span', null, t('plan.card.set')))),
      weekList(p, st),
      h('p', { class: 'dq' }, icon('info'), h('span', null, t('plan.note'))),
      // 3.3: Edit the plan you follow — the rides done or skipped keep their marks (a built-in plan: your copy takes over)
      h('button', { class: 'btn btn--ghost plan__edit', type: 'button', dataset: { fk: 'plan-edit' },
        onClick: () => editPlan(p, { follow: true, back: 'plan' }) }, icon('edit'),
      t('tp.edit')),
      h('button', { class: 'btn btn--text btn--danger plan__stop', type: 'button', dataset: { fk: 'stop' },
        onClick: async () => {
          if (await stopPlan(ctx) && !s.closed && s.view !== 'list') showList({ first: true });
        } }, t('plan.stop')),
    ], [
      h('button', { class: 'btn btn--primary', type: 'button', dataset: { fk: 'ride' }, onClick: () => {
        close?.();
        choosePlanRide(ctx, next.key, { go: true });
      } }, icon('play', 'ic--fill'), t('plan.rideThis')),
      h('button', { class: 'btn', type: 'button', dataset: { fk: 'skip' }, onClick: () => skipPlanRide(ctx, next.key) },
        t('plan.skipThis')),
    ], focus);
  };

  // ---- 3.3: your own training plans — the editor (UX §7.62) ----
  const ownFull = () => ownPlans().length >= OWN_PLAN_LIMITS.plans;
  const toastFull = () => ctx.ui?.toast?.(t('tp.full', { n: OWN_PLAN_LIMITS.plans }), { kind: 'warn' });
  const openEdit = (draft, { follow = false, back, copyOf = null }) => {
    s.edit = { draft, start: draftSig(draft), follow, back, copyOf, err: null };
    showEdit('[data-fk="title"]');
  };
  /** Edit: one of your plans as it is; a built-in one as a new copy of yours (follow: from the plan you follow). */
  const editPlan = (p, { follow = false, back }) => {
    const yours = isOwnPlanId(p.id);
    if (!yours && ownFull()) {
      toastFull();
      return;
    }
    openEdit(draftOf(p, { name: t('tp.copyName', { name: planName(p.id) }) }), { follow, back, copyOf: yours ? null : p.id });
  };
  const editNew = () => {
    if (ownFull()) {
      toastFull();
      return;
    }
    openEdit(newDraft(t('tp.newName')), { back: 'list' });
  };
  /** Where the editor's Back leads: the plan you follow ('plan'), a plan's overview ({ overview: id }), the plans. */
  const goBack = (to) => {
    if (to === 'plan' && following()) showPlan('[data-fk="title"]');
    else if (to?.overview && planById(to.overview)) showOverview(to.overview);
    else showList({ first: true });
  };
  const dirty = () => !!s.edit && draftSig(s.edit.draft) !== s.edit.start;
  const leaveEdit = async () => {
    if (dirty() && !(await ctx.ui.confirm({ title: t('tp.leaveTitle'), body: t('tp.leaveBody'), okText: t('tp.leave'),
      cancelText: t('tp.keep'), danger: true }))) return;
    guard.drop();
    const back = s.edit?.back;
    s.edit = null;
    if (!s.closed) goBack(back);
  };
  /** The draft's rides changed: the editor redraws where it is, the focus on `focus` (a selector) when given. */
  const change = (weeks, focus = null) => {
    if (!s.edit || weeks === s.edit.draft.weeks) return;
    s.edit.draft.weeks = weeks;
    if (focus) globalThis.document?.activeElement?.blur?.();
    showEdit(focus);
  };
  const moveR = (w, i, dir) => {
    const weeks = moveRide(s.edit.draft.weeks, w, i, dir);
    if (weeks === s.edit.draft.weeks) return;
    const to = i + dir;
    const edge = dir < 0 ? to === 0 : to === weeks[w].length - 1;   // at the end: the other arrow keeps the focus
    const act = (dir < 0) !== edge ? 'up' : 'down';
    change(weeks, `[data-fk="tp-${act}-${w}-${to}"]`);
    announce(t('tp.sr.moved', { from: i + 1, to: to + 1 }));
  };

  const rideRow = (r, w, i, n) => {
    const name = rideSpecName(r.spec);
    const workout = r.spec.kind === 'library' || r.spec.kind === 'mine';
    return h('div', { class: 'list-row list-row--static wo-step tp-ride', role: 'listitem' },
      h('button', { class: 'wo-step__main', type: 'button', 'aria-haspopup': 'dialog',
        'aria-label': t('tp.rideAria', { n: i + 1, name }), dataset: { fk: `tp-ride-${w}-${i}` },
        onClick: () => rideSheet(w, i) },
      h('span', { class: 'wo-step__n', 'aria-hidden': 'true' }, String(i + 1)),
      h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, name),
        workout && h('span', { class: 'list-row__sub' }, t('tp.workoutLine', { n: rideSpecMin(r.spec) })))),
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('tp.rideUp', { n: i + 1 }),
        'aria-disabled': String(i === 0), dataset: { fk: `tp-up-${w}-${i}` },
        onClick: (e) => { if (e.currentTarget.getAttribute('aria-disabled') !== 'true') moveR(w, i, -1); } }, icon('arrow-up')),
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('tp.rideDown', { n: i + 1 }),
        'aria-disabled': String(i === n - 1), dataset: { fk: `tp-down-${w}-${i}` },
        onClick: (e) => { if (e.currentTarget.getAttribute('aria-disabled') !== 'true') moveR(w, i, 1); } }, icon('arrow-down')));
  };

  const weekBlock = (week, w) => {
    const headId = `tp-week-${id}-${w}`;
    return h('section', { class: 'tp-week', 'aria-labelledby': headId },
      h('div', { class: 'tp-week__head' },
        h('h4', { class: 'plan-week__title', id: headId, tabindex: '-1', dataset: { fk: `tp-week-${w}` } },
          t('plan.weekN', { n: w + 1 })),
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('tp.weekMenu', { n: w + 1 }),
          'aria-haspopup': 'dialog', dataset: { fk: `tp-wmenu-${w}` }, onClick: () => weekMenu(w) }, icon('more'))),
      h('div', { class: 'list tp-rides', role: 'list', 'aria-labelledby': headId },
        week.map((r, i) => rideRow(r, w, i, week.length))),
      h('button', { class: 'btn btn--text tp-add', type: 'button', dataset: { fk: `tp-add-${w}` },
        disabled: week.length >= OWN_PLAN_LIMITS.maxRides,
        onClick: () => change(addRide(s.edit.draft.weeks, w), `[data-fk="tp-ride-${w}-${week.length}"]`) },
      icon('plus'), t('tp.addRide')));
  };

  const showEdit = (focus = null) => {
    const e = s.edit;
    if (!e) return;
    s.view = 'edit';
    const d = e.draft;
    const nameId = `tp-name-${id}`;
    const errId = `tp-err-${id}`;
    const name = h('input', { class: 'input', id: nameId, type: 'text', value: d.name, autocomplete: 'off',
      maxlength: String(OWN_PLAN_LIMITS.name), enterkeyhint: 'done', dataset: { fk: 'tp-name' },
      'aria-invalid': String(e.err === 'name'), 'aria-describedby': errId });
    const err = h('p', { class: 'field__error', id: errId, hidden: e.err !== 'name' }, icon('warning'),
      h('span', null, t('tp.nameErr')));
    name.addEventListener('input', () => {
      d.name = name.value;
      if (e.err && cleanPlanName(name.value)) {
        e.err = null;
        err.hidden = true;
        name.setAttribute('aria-invalid', 'false');
      }
    });
    name.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Enter') return;
      ev.preventDefault();
      name.blur();
    });
    const state = plan();
    const takesOver = !!e.copyOf && e.follow && state?.id === e.copyOf;
    const note = e.copyOf ? t(takesOver ? 'tp.copyNoteFollow' : 'tp.copyNote', { name: planName(e.copyOf) })
      : d.id && state?.id === d.id ? t('tp.followNote') : null;
    show([
      h('div', { class: 'plan__head' }, backBtn(() => leaveEdit()), title(t(d.id || e.copyOf ? 'tp.editTitle' : 'tp.new'))),
      note && h('p', { class: 'dq' }, icon('info'), h('span', null, note)),
      h('div', { class: 'field' }, h('label', { class: 'field__label', for: nameId }, t('tp.name')), name, err),
      h('p', { class: 'tp-sum' }, draftFacts(d.weeks)),
      h('div', { class: 'tp-weeks' }, d.weeks.map((week, w) => weekBlock(week, w))),
      h('button', { class: 'btn btn--ghost', type: 'button', dataset: { fk: 'tp-add-week' },
        disabled: d.weeks.length >= OWN_PLAN_LIMITS.maxWeeks,
        onClick: () => change(addWeek(d.weeks), `[data-fk="tp-week-${d.weeks.length}"]`) }, icon('plus'), t('tp.addWeek')),
    ], [h('button', { class: 'btn btn--primary btn--xl', type: 'button', dataset: { fk: 'tp-save' },
      onClick: () => saveEdit() }, icon('check'), t('common.save'))], focus, { top: focus === '[data-fk="title"]' });
  };

  /** A week's ⋯: Duplicate week · Move up · Move down · Delete week (a plan keeps one week). */
  const weekMenu = (w) => {
    const weeks = s.edit?.draft.weeks;
    if (!weeks?.[w]) return;
    const n = weeks.length;
    let shut = () => {};
    const row = (fk, ic, label, on, act) => h('button', { class: 'list-row', type: 'button', dataset: { fk },
      disabled: !on, onClick: () => {
        shut('done');
        act();
      } }, icon(ic, 'list-row__ic'), h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, label)));
    shut = ctx.ui.sheet(h('div', { class: 'list' },
      row('tp-wdup', 'copy', t('tp.weekDup'), n < OWN_PLAN_LIMITS.maxWeeks,
        () => change(duplicateWeek(weeks, w), `[data-fk="tp-week-${w + 1}"]`)),
      row('tp-wup', 'arrow-up', t('tp.weekUp'), w > 0, () => change(moveWeek(weeks, w, -1), `[data-fk="tp-wmenu-${w - 1}"]`)),
      row('tp-wdown', 'arrow-down', t('tp.weekDown'), w < n - 1,
        () => change(moveWeek(weeks, w, 1), `[data-fk="tp-wmenu-${w + 1}"]`)),
      row('tp-wdel', 'trash', t('tp.weekDelete'), n > 1,
        () => change(deleteWeek(weeks, w), `[data-fk="tp-week-${Math.min(w, n - 2)}"]`))),
    { title: t('plan.weekN', { n: w + 1 }), cls: 'sheet--wt-menu' });
  };

  /** A ride's sheet: easy, steady (5–120 min) or a bike workout (the library's, yours); Delete; Cancel · Done. */
  const rideSheet = (w, i) => {
    const r = s.edit?.draft.weeks[w]?.[i];
    if (!r) return;
    const { min: lo, max: hi, step } = OWN_PLAN_LIMITS.min;
    const fit = (m) => Math.min(hi, Math.max(lo, Math.round(m / step) * step));
    let kind = r.spec.kind === 'library' || r.spec.kind === 'mine' ? 'workout' : r.spec.kind;
    let min = fit(rideSpecMin(r.spec) || 20);
    const mineList = (ctx.settings?.training?.custom ?? []).filter((x) => typeof x?.id === 'string' && x.name);
    const value = r.spec.kind === 'library' ? `library:${r.spec.id}` : r.spec.kind === 'mine' && myWorkout(r.spec.id)
      ? `mine:${r.spec.id}` : null;
    const opt = (v, label) => h('option', { value: v, selected: v === value }, label);
    const kindId = `tp-kind-${id}`;
    const minId = `tp-min-${id}`;
    const pickId = `tp-pick-${id}`;
    const select = h('select', { class: 'input', id: pickId, dataset: { fk: 'tp-pick' } },
      mineList.length > 0 && h('optgroup', { label: t('tp.yours') }, mineList.map((x) => opt(`mine:${x.id}`, x.name))),
      h('optgroup', { label: t('tp.library') },
        LIBRARY_IDS.map((lid) => opt(`library:${lid}`, libraryWorkout(lid, t)?.name ?? lid))));
    if (!value) select.selectedIndex = 0;
    const text = h('span', null, '');
    const less = h('button', { class: 'num-stepper__btn', type: 'button', 'aria-label': t('stepper.less') }, icon('minus'));
    const more = h('button', { class: 'num-stepper__btn', type: 'button', 'aria-label': t('stepper.more') }, icon('plus'));
    const render = () => {
      text.textContent = String(min);
      less.setAttribute('aria-disabled', String(min <= lo));
      more.setAttribute('aria-disabled', String(min >= hi));
    };
    const bump = (dir) => {
      const next = fit(min + dir * step);
      if (next === min) return false;
      min = next;
      render();
      return true;
    };
    const offs = [pressRepeat(less, () => bump(-1)), pressRepeat(more, () => bump(1))];
    const minField = h('div', { class: 'field' }, h('span', { class: 'field__label', id: minId }, t('tp.minutes')),
      h('div', { class: 'num-stepper', role: 'group', 'aria-labelledby': minId }, less,
        h('span', { class: 'num-stepper__value', 'aria-live': 'polite' }, text,
          h('span', { class: 'num-stepper__unit' }, t('tp.min'))), more));
    const pickField = h('div', { class: 'field' }, h('label', { class: 'field__label', for: pickId }, t('tp.workout')), select);
    const kinds = ['easy', 'steady', 'workout'].map((k) => {
      const b = h('button', { class: 'seg__btn', type: 'button', 'aria-pressed': String(k === kind), dataset: { fk: `tp-k-${k}` } },
        t(`tp.kind.${k}`));
      b.addEventListener('click', () => {
        kind = k;
        for (const x of kinds) x.setAttribute('aria-pressed', String(x === b));
        sync();
      });
      return b;
    });
    const sync = () => {
      minField.hidden = kind === 'workout';
      pickField.hidden = kind !== 'workout';
    };
    const week = s.edit.draft.weeks[w];
    const only = week.length <= 1;
    const del = h('button', { class: 'btn btn--text btn--danger', type: 'button', dataset: { fk: 'tp-del' },
      'aria-disabled': String(only), 'aria-describedby': only ? `tp-only-${id}` : null }, icon('trash'), t('tp.deleteRide'));
    render();
    sync();
    let done = false;
    let shut = () => {};
    const finish = (weeks, focus) => {
      done = true;
      shut('done');
      change(weeks, focus);
    };
    del.addEventListener('click', () => {
      if (only) return;
      finish(deleteRide(s.edit.draft.weeks, w, i), `[data-fk="tp-ride-${w}-${Math.min(i, week.length - 2)}"]`);
    });
    const ok = h('button', { class: 'btn btn--primary', type: 'button', dataset: { fk: 'tp-ok' } }, t('common.done'));
    ok.addEventListener('click', () => {
      const [type, wid] = select.value.split(':');
      const spec = kind !== 'workout' ? { kind, min }
        : type === 'mine' ? { kind: 'mine', id: wid, min: fit(Math.round(workoutSec(myWorkout(wid)) / 60) || min) }
          : { kind: 'library', id: wid };
      finish(setRide(s.edit.draft.weeks, w, i, spec), `[data-fk="tp-ride-${w}-${i}"]`);
    });
    const cancel = h('button', { class: 'btn', type: 'button' }, t('common.cancel'));
    cancel.addEventListener('click', () => shut('cancel'));
    shut = ctx.ui.sheet(h('div', { class: 'tp-ridesheet' },
      h('div', { class: 'field' }, h('span', { class: 'field__label', id: kindId }, t('tp.kind')),
        h('div', { class: 'seg', role: 'group', 'aria-labelledby': kindId }, kinds)),
      minField, pickField,
      h('div', { class: 'tp-ridesheet__del' }, del,
        only && h('p', { class: 'field__hint', id: `tp-only-${id}` }, t('tp.lastRide')))),
    { title: t('tp.rideTitle', { week: w + 1, n: i + 1 }), cls: 'sheet--tp-ride', actions: [cancel, ok],
      onClose: () => {
        for (const off of offs.splice(0)) off();
        if (!done && !s.closed && s.view === 'edit') {   // back on the ride it opened from
          globalThis.document?.querySelector?.(`[data-fk="tp-ride-${w}-${i}"]`)?.focus?.();
        }
      } });
  };

  /** Save: the plan into kv 'library'.rideplans; the plan you follow keeps its marks (a built-in one's copy takes over). */
  const saveEdit = async () => {
    const e = s.edit;
    if (!e || s.saving) return;
    if (!cleanPlanName(e.draft.name)) {
      e.err = 'name';
      showEdit('[data-fk="tp-name"]');
      return;
    }
    s.saving = true;
    let saved = null;
    let full = false;
    try {
      await ctx.library.update((lib) => {
        const list = Array.isArray(lib.rideplans) ? lib.rideplans : [];
        const was = list.find((x) => x?.id === e.draft.id);
        const made = draftToPlan(e.draft, { now: Date.now(), taken: list.map((x) => x?.id),
          names: list.filter((x) => x?.id !== e.draft.id).map((x) => x?.name).filter((x) => typeof x === 'string'),
          createdAt: was?.createdAt ?? null });
        const r = made ? putRidePlan(list, made.plan) : { saved: false };
        full = !!made && !r.saved;
        if (r.saved) {
          lib.rideplans = r.list;
          saved = made;
        }
      });
    } catch (err) {
      console.warn('[plans] training plan not saved', err);
      ctx.ui?.toast?.(t(err?.code === 'readonly' ? 'wt.kit.readonly' : 'err.generic'), { kind: 'error' });
      return;
    } finally {
      s.saving = false;
    }
    if (!saved) {
      if (full) toastFull();
      else ctx.ui?.toast?.(t('err.generic'), { kind: 'error' });
      return;
    }
    // the plan you follow: its marks move with their rides, and a next ride of it with them (Ride this)
    const state = plan();
    const oldId = e.draft.id ?? (e.follow ? e.copyOf : null);
    if (state && oldId && state.id === oldId) {
      const goal = goalAfterEdit(nextGoalOf(ctx), { oldId, plan: saved.plan, moved: saved.moved }, t);
      ctx.saveSettings({ training: { plan: stateAfterEdit(state, saved.moved, saved.plan.id) } });
      if (goal) setNextGoal(ctx, goal);
    }
    guard.drop();
    s.edit = null;
    ctx.ui?.toast?.(t('tp.saved', { name: saved.plan.name }), { icon: 'check' });
    if (s.closed) return;
    if (plan()?.id === saved.plan.id && following()) showPlan('[data-fk="title"]');
    else showOverview(saved.plan.id);
  };

  /** Delete one of your plans (asked first; one you follow stops). */
  const deleteOwn = async (planId) => {
    const name = planName(planId);
    const ok = await ctx.ui.confirm({ title: t('tp.deleteTitle', { name }), body: t('tp.deleteBody'),
      okText: t('tp.deleteOk'), danger: true });
    if (!ok) return;
    if (plan()?.id === planId) endPlan(ctx);
    try {
      await ctx.library.update((lib) => {
        lib.rideplans = (Array.isArray(lib.rideplans) ? lib.rideplans : []).filter((x) => x?.id !== planId);
      });
    } catch (err) {
      console.warn('[plans] training plan not deleted', err);
      ctx.ui?.toast?.(t(err?.code === 'readonly' ? 'wt.kit.readonly' : 'err.generic'), { kind: 'error' });
      return;
    }
    ctx.ui?.toast?.(t('tp.deleted', { name }));
    if (!s.closed) showList({ first: true });
  };

  // settings changed (Skip, its Undo toast, Stop): the plan page follows; the plans and a draft start stay as they are
  const onSettings = () => {
    if (s.closed || (s.view !== 'plan' && s.view !== 'finished')) return;
    if (!following()) showList({ first: true });
    else if (pageKey() !== s.key) showPlan();
  };
  if (typeof ctx.events?.on === 'function') s.offs.push(ctx.events.on('settings', onSettings));

  // 3.3: an editor the app closed, or one the rider chose to go on with; 4.17.0 or this tab kept (not in place of a plan
  // asked for by name)
  const resume = parked ?? (planId ? null : revivedEdit(keptForm('plan')));
  parked = null;
  const guard = guardForm(() => (s.view !== 'edit' || !s.edit ? undefined : dirty() ? s.edit : null), 'plan');
  if (resume) {
    s.edit = resume;
    showEdit('[data-fk="title"]');
  } else if (view === 'overview' && planId && planById(planId)) showOverview(planId);   // 3.3.1 one just added
  else if (planId && readyPlanById(planId)) showReady(planId);   // 2.9.0: a ready-made plan (shared, or its row)
  else if (view !== 'list' && following()) showPlan();
  else if (planId && planById(planId)) showOverview(planId);   // 2.3.4: a shared plan's "See the plan"
  else showList();
  const open = openSheet ?? ((content, opts) => ctx.ui.sheet(content, opts));
  close = open(body, {
    // 3.3 base: the editor's ride sheet and week menu (and the ⋯ share menu) open above it, never instead of it
    title: t('set.goals.plan'), cls: 'sheet--plan', actions: foot, base: true,
    // the plan page opens on its heading, never on "Stop the plan" (the first button in it); the plans on the first
    initialFocus: s.view === 'list' ? undefined : body.querySelector('.plan__title'),
    onClose: (reason) => {
      s.closed = true;
      for (const off of s.offs.splice(0)) off?.();
      // 3.3: an editor with changes — the app closed it (a ride starting): it comes back next time; the rider closed
      // it: asked first, and "Keep editing" opens it again
      if (s.view !== 'edit' || !dirty()) {
        guard.end();
        return;
      }
      const kept = s.edit;
      if (!RIDER_CLOSE.has(reason)) {
        guard.end();
        parked = kept;
        return;
      }
      Promise.resolve(ctx.ui.confirm({ title: t('tp.leaveTitle'), body: t('tp.leaveBody'), okText: t('tp.leave'),
        cancelText: t('tp.keep'), danger: true })).then((leave) => {
        guard.end(leave);
        if (leave) return;
        parked = kept;
        openPlanSheet(ctx, { openSheet });
      }).catch(() => {});
    },
  });
  if (foot.parentElement) foot.parentElement.hidden = foot.childElementCount === 0;
  // "Done for today" needs the saved rides: the plan page redraws once they are in
  Promise.resolve(ctx.db?.rides?.list?.()).then((list) => {
    if (s.closed || !Array.isArray(list)) return;
    s.rides = list;
    if (s.view === 'plan' || s.view === 'finished') onSettings();
  }).catch(() => {});
  return close;
}

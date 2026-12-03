// Training plans on screen (1.3; UX §5.1.1, §5.7, §7.26, §9.17; ARCHITECTURE §10 D22): the Settings › Goals ›
// Training plan row value, the "Today's plan" card of Ride home, the plan sheet — the plans, one plan's weeks with its
// first day and riding days, the plan you follow with every ride's state, Ride this, Skip and Stop — and the app's
// hooks for saved and resumed rides. The rules live in js/core/plans.js, the copy in js/ui/strings.js (D10). Pure
// helpers first (unit-tested), then the DOM.

import { h, icon } from './dom.js';
import { t } from './strings.js';
import { DATE_LOCALE, fmtRange } from '../core/format.js';
import { workoutGoal, workoutRange, workoutSec } from '../core/workouts.js';
import { isRide } from '../core/activity.js';   // 2.0 (D32): a bike plan's days are done by rides only
import {
  PLANS, addDays, afterResume, afterRideSaved, afterSkip, afterUndoSkip, dayKey, defaultDays, isPlanGoal, newPlanState,
  noonOf, parseDayKey, parseSessionKey, planById, planShape, planStatus, plannedDays, sessionWorkout,
} from '../core/plans.js';
import { reminderDays } from './reminders.js';
import { libraryWorkout } from '../core/workouts.js';
import { strengthWorkoutById } from '../core/strength-library.js';
import { putPlan } from '../core/my-plans.js';
import {
  READY_PLANS, readyDefaultDays, readyPlanById, readyShape, readyStretches, readyToMyPlan, slotDays,
} from '../core/ready-plans.js';
import { missingEquipment, workoutEquipment } from './workouts-model.js';

const DAY_MS = 86_400_000;
const START_AHEAD_DAYS = 60;                 // the first day can be picked up to two months ahead
const FREE_GOAL = Object.freeze({ type: 'free', value: null, zone: null });
let seq = 0;

// ---- pure helpers (unit-tested) ---------------------------------------------------------------------------------

/** A plan's name from strings.js (`plan.<id>.name`; `.short` is the Settings row's, `.desc` its line). @param {string} id */
export const planName = (id) => t(`plan.${id}.name`);

/**
 * 2.9.0: the plans the sheet lists — the ride plans (with the bike), then the ready-made mixed plans (Strength basics
 * also without the bike) — as { id, ready, weeks, perWeek }.
 * @param {boolean} bikeOn settings.activities.bike !== false
 */
export function listedPlans(bikeOn = true) {
  return [
    ...(bikeOn ? PLANS.map((p) => ({ id: p.id, ready: false, ...planShape(p) })) : []),
    ...READY_PLANS.filter((p) => bikeOn || !p.bike).map((p) => ({ id: p.id, ready: true, ...readyShape(p) })),
  ];
}

/** "6 weeks · 4 rides a week", or for a ready-made plan "6 weeks · 4 days a week". */
export function planFacts(row) {
  return t(row.ready ? 'plan.ready.facts' : 'plan.facts', { weeks: row.weeks, n: row.perWeek });
}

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
 * or "Ride 45 min · done" once every ride is done or skipped.
 * @param {object|null} state settings.training.plan
 * @param {{ now?: number }} [opts]
 */
export function planRowValue(state, { now = Date.now() } = {}) {
  const p = planById(state?.id);
  if (!p) return t('set.goals.plan.off');
  const st = planStatus(p, state, { now });
  const name = t(`plan.${p.id}.short`);
  if (st.finished) return t('set.goals.plan.done', { name });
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
    return { kind: 'finished', planId: p.id, title: t(st.done === st.total ? 'plan.end.allTitle' : 'plan.end.title'),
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
 * @param {{ view?: 'list'|null, openSheet?: (content: any, opts: object) => Function, planId?: string|null }} [opts]
 *   planId (2.3.4): a shared plan's overview, unless a plan is followed; view 'list': the plans
 *   even while a finished plan is on; openSheet: the Settings view's tracked sheet opener
 * @returns {() => void} close
 */
export function openPlanSheet(ctx, { view = null, openSheet = null, planId = null } = {}) {
  seq += 1;
  const id = seq;
  const s = { view: null, planId: null, days: null, start: null, rides: [], key: '', offs: [], closed: false };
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
  const show = (nodes, actions, focus) => {
    const active = globalThis.document?.activeElement;
    const keep = active && (body.contains(active) || foot.contains(active)) ? active.dataset?.fk ?? null : null;
    body.replaceChildren(...nodes.filter(Boolean));
    foot.replaceChildren(...actions.filter(Boolean));
    if (foot.parentElement) foot.parentElement.hidden = foot.childElementCount === 0;
    const find = (sel) => body.querySelector(sel) ?? foot.querySelector(sel);
    const where = redrawFocus({ keep, kept: !!keep && !!find(`[data-fk="${keep}"]`), focus });
    if (focus) body.closest('.sheet__body')?.scrollTo?.({ top: 0 });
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
      h('span', { class: 'list-row__sub' }, t(`plan.${row.id}.desc`))),
    icon('chevron-right', 'list-row__chev')));
    show([h('p', { class: 'plan__lead' }, t(bike() ? 'plan.lead' : 'plan.ready.leadNoBike')), h('div', { class: 'list' }, rows)],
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
    show([
      h('div', { class: 'plan__head' }, backBtn(() => showList({ plan: planId })), title(planName(p.id)),
        h('button', { class: 'icon-btn plan__more', type: 'button', 'aria-label': t('wt.menu'), 'aria-haspopup': 'dialog',
          dataset: { fk: 'plan-menu' }, onClick: () => import('./workout-picker.js')   // 2.3.4: Share · QR code
            .then((m) => m.openShareMenu(ctx, { title: planName(p.id), kind: 'p', planId: p.id })) }, icon('more'))),
      h('p', { class: 'plan__sub' }, t('plan.facts', { weeks: shape.weeks, n: shape.perWeek })),
      h('p', { class: 'plan__lead' }, t(`plan.${p.id}.desc`)),
      h('div', { class: 'plan-weeks' }, overviewWeeks(p).map((w) => h('div', { class: 'plan-week' },
        h('h4', { class: 'plan-week__title' }, w.title), h('p', { class: 'plan-week__rides' }, w.rides)))),
      h('div', { class: 'field' }, h('label', { class: 'field__label', for: dateId }, t('plan.start.when')), date),
      h('div', { class: 'field' }, h('span', { class: 'field__label', id: daysId }, t('plan.start.days')),
        h('div', { class: 'plan-days', role: 'group', 'aria-labelledby': daysId, 'aria-describedby': hintId }, chips),
        h('p', { class: 'field__hint', id: hintId }, t('plan.start.daysHint', { n: shape.perWeek }))),
      first,
      busy && h('p', { class: 'dq' }, icon('info'), h('span', null, t('plan.ready.busy', { name: planName(plan().id) }))),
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
          h('p', { class: 'plan-next__name' }, icon('check'), h('span', null,
            t(st.done === st.total ? 'plan.end.allTitle' : 'plan.end.title'))),
          h('p', { class: 'plan-next__meta' }, line)),
        weekList(p, st),
        // 2.10.2 Share what you did: the plan's result (rides done, week by week) and a link to the plan
        h('button', { class: 'btn btn--ghost', type: 'button', dataset: { fk: 'plan-done-share' }, onClick: () => {
          const rows = planWeeks(p, st).map((w) => ({ name: w.title, line: t('done.weekRides',
            { done: w.rides.filter((r) => r.status === 'done').length, total: w.rides.length }) }));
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
      // 2.9.0: "All plans" — the ready-made plans are there too, and they run beside this one
      h('div', { class: 'plan__head' }, backBtn(() => showList({ plan: p.id })), title(planName(p.id))),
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

  // settings changed (Skip, its Undo toast, Stop): the plan page follows; the plans and a draft start stay as they are
  const onSettings = () => {
    if (s.closed || (s.view !== 'plan' && s.view !== 'finished')) return;
    if (!following()) showList({ first: true });
    else if (pageKey() !== s.key) showPlan();
  };
  if (typeof ctx.events?.on === 'function') s.offs.push(ctx.events.on('settings', onSettings));

  if (planId && readyPlanById(planId)) showReady(planId);   // 2.9.0: a ready-made plan (shared, or its row)
  else if (view !== 'list' && following()) showPlan();
  else if (planId && planById(planId)) showOverview(planId);   // 2.3.4: a shared plan's "See the plan"
  else showList();
  const open = openSheet ?? ((content, opts) => ctx.ui.sheet(content, opts));
  close = open(body, {
    title: t('set.goals.plan'), cls: 'sheet--plan', actions: foot,
    // the plan page opens on its heading, never on "Stop the plan" (the first button in it); the plans on the first
    initialFocus: s.view === 'list' ? undefined : body.querySelector('.plan__title'),
    onClose: () => {
      s.closed = true;
      for (const off of s.offs.splice(0)) off?.();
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

// Fasting's words, actions and sheets (4.0, docs/health/fasting.md): start and end a fast with Undo, the sheets to pick
// another time, to add or change a past fast, the plan and its eating window (days and reminders with it), and the
// safety notes, shown once before the first plan and then under "Good to know". Rules: js/core/fasting.js.

import { h, icon } from './dom.js';
import { t } from './strings.js';
import { DASH, EN_DASH, fmtClock } from '../core/format.js';
import { dayKey, shiftDay } from '../core/day.js';
import { FAST_DAYS, FAST_PLANS, OWN_HOURS } from '../core/fasting-settings.js';
import { LONG_PLAN_HOURS, checkFast, endFastAt, fastHours, fastPlan, fastingNow, lastMealAt, overlapOf, plannedFast,
  reachedGoal, runningFast, shiftClock, startsDayBefore, suggestPast } from '../core/fasting.js';
import { isMinor } from '../core/health-age.js';
import { ICS_MIME, appUrl, googleCalendarUrl, icsEvents, reminderEvent } from '../core/calendar.js';
import { choiceGroup, debounced, fieldError, numStepper } from './controls.js';
import { dayName, note, of18, putWithUndo, quickButton, quickRow, removeWithUndo, saveFailed, whenField } from './tracker-parts.js';
import { clockValue, isoDay } from './weight-sheets.js';
import { reminderDays, reminderDaysText } from './reminders.js';
import { phoneSwitches } from './tracker-reminders.js';

const MIN = 60_000;
const HOUR = 60 * MIN;
/** A fast ended within these minutes was a mistaken tap: it is not kept. */
export const SHORT_MIN = 5;
/** What a plan of the rider's own starts from (hours without food). */
const OWN_START = 15;
const S = (ctx) => ctx.settings.health.fasting;
const fasts = (ctx) => ctx.health.fasts.entries();

// ---- words --------------------------------------------------------------------------------------------------------

/** Hours as a clock: 13.67 → "13:40" (whole minutes, rounded down); '--' without. @param {number|null} hours */
export function hoursClock(hours) {
  if (typeof hours !== 'number' || !Number.isFinite(hours)) return DASH;
  const min = Math.floor(Math.max(0, hours) * 60 + 1e-6);
  return `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`;
}

/** "16 h", "16.5 h". @param {number} hours */
export const hoursText = (hours) => t('fast.hours', { h: hours });

/** A plan's name: "16:8"; one of the rider's own by its hours, "16.5:7.5". @param {{ hours: number, eat: number }} plan */
export const planName = (plan) => t('fast.planName', { h: plan.hours, e: plan.eat });

/** A clock time of the settings ('20:00') as the phone writes it. @param {string} hhmm */
export const clockText = (hhmm) => fmtClock(new Date(2026, 0, 5, Number(hhmm.slice(0, 2)), Number(hhmm.slice(3))).getTime());

/** A moment inside a sentence: "20:30", "tomorrow, 12:30", "yesterday, 20:30", "Thu 3 Dec, 20:30". */
export function momentText(at, now) {
  const key = dayKey(at);
  const today = dayKey(now);
  const time = fmtClock(at);
  if (key === today) return time;
  if (key === shiftDay(today, 1)) return t('fast.tomorrow', { time });
  if (key === shiftDay(today, -1)) return t('fast.yesterday', { time });
  return t('wgt.when', { day: dayName(key, now), time });
}

/** A fast's two ends: "20:05 – 12:17" (a start more than a day before its end: with its day). */
export function spanText(fast, now) {
  if (fast.end === null) return momentText(fast.at, now);
  const far = dayKey(fast.at) < shiftDay(dayKey(fast.end), -1);
  return `${far ? momentText(fast.at, now) : fmtClock(fast.at)} ${EN_DASH} ${fmtClock(fast.end)}`;
}

/** What is wrong with a fast, as a text key and its params (checkFast), or null. */
export function problemOf(entries, fast, now, running) {
  const bad = checkFast(entries, fast, now, running);
  if (!bad) return null;
  if (bad === 'long') return [running ? 'fast.err.longAgo' : 'fast.err.long'];
  if (bad !== 'overlap') return [`fast.err.${bad}`];
  const other = overlapOf(entries, { ...fast, end: running ? null : fast.end });
  if (other.end === null) return [other === runningFast(entries) ? 'fast.err.running' : 'fast.err.overlap', { when: momentText(other.at, now) }];
  return ['fast.err.overlap', { when: `${dayName(dayKey(other.end), now)}, ${spanText(other, now)}` }];
}

// ---- actions ------------------------------------------------------------------------------------------------------

/**
 * Start a fast with the plan's goal, with Undo; when it cannot start, a toast says why.
 * @param {object} ctx @param {number} [at] @returns {Promise<object|null>} the fast as stored
 */
export async function startFast(ctx, at = Date.now()) {
  const now = Date.now();
  const plan = fastPlan(S(ctx), isMinor(ctx.settings, now));
  const fast = { at, end: null, goalH: plan.hours };
  const bad = problemOf(fasts(ctx), fast, now, true);
  if (bad) {
    ctx.ui.toast(t(...bad), { kind: 'warn' });
    return null;
  }
  return putWithUndo(ctx, ctx.health.fasts, fast,
    t('fast.toast.started', { until: momentText(at + plan.hours * HOUR, now) }), { ic: 'fasting' });
}

/**
 * End a running fast, with Undo. One of less than five minutes was a mistaken tap: it goes (with Undo too).
 * @param {object} ctx @param {object} run @param {number} [at] @returns {Promise<boolean>}
 */
export async function endFast(ctx, run, at = Date.now()) {
  if (at - run.at < SHORT_MIN * MIN) return removeWithUndo(ctx, ctx.health.fasts, run.id, t('fast.toast.short'));
  const fast = endFastAt(run, at, isMinor(ctx.settings, Date.now()));
  if (!fast) return false;
  return await putWithUndo(ctx, ctx.health.fasts, fast, t(reachedGoal(fast, at) ? 'fast.toast.endedGoal' : 'fast.toast.ended',
    { time: hoursClock(fastHours(fast, at)) })) !== null;
}

/**
 * Take a plan. A fast that runs takes its goal too, and the toast says so; the toast undoes both.
 * @param {object} ctx @param {string} plan @param {number|null} [ownHours] @param {{ say?: boolean }} [opts] say: always a toast
 */
export async function choosePlan(ctx, plan, ownHours = S(ctx).ownHours, { say = false } = {}) {
  const before = S(ctx);
  const run = runningFast(fasts(ctx));
  try {
    await ctx.saveSettings({ health: { fasting: { ...before, plan, ownHours, noted: true } } });
    const now = fastPlan(S(ctx), isMinor(ctx.settings, Date.now()));
    const moved = run !== null && run.goalH !== now.hours;
    if (moved) await ctx.health.fasts.put({ ...run, goalH: now.hours });
    if (!say && !moved) return;
    ctx.ui.toast(t(moved ? 'fast.toast.planRun' : 'fast.toast.plan', { plan: planName(now), from: clockText(now.from),
      until: clockText(now.until) }), { icon: 'check', action: { label: t('common.undo'), onClick: async () => {
      try {
        await ctx.saveSettings({ health: { fasting: { ...S(ctx), plan: before.plan, ownHours: before.ownHours, noted: before.noted } } });
        const still = moved ? ctx.health.fasts.find(run.id) : null;
        if (still) await ctx.health.fasts.put({ ...still, goalH: run.goalH });
      } catch (err) {
        saveFailed(ctx, err);
      }
    } } });
  } catch (err) {
    saveFailed(ctx, err);
  }
}

// ---- the plans as cards -------------------------------------------------------------------------------------------

/** The plans this rider may take: under 18 the night alone. @param {boolean} minor */
export const planIds = (minor) => (minor ? ['12:12'] : [...FAST_PLANS, 'own']);

/**
 * The plans as cards, one tap each; "Your own" holds its hours. Nothing is checked before the first choice.
 * @param {object} ctx @param {{ onPick: (id: string, ownHours: number|null) => void }} o
 * @returns {{ el: HTMLElement, update: () => void, set: (id: string|null) => void }}
 */
export function planCards(ctx, { onPick }) {
  const minor = isMinor(ctx.settings, Date.now());
  const ids = planIds(minor);
  const ownHours = () => S(ctx).ownHours ?? OWN_START;
  const planOf = (id) => fastPlan({ ...S(ctx), plan: id, ownHours: ownHours() }, minor);
  const subs = new Map(ids.map((id) => [id, h('span', { class: 'fast-plan__text' })]));
  const ownSoon = debounced((v) => onPick('own', v), 500);   // several taps on + are one change (and one Undo)
  const own = minor ? null : numStepper({ value: ownHours(), ...OWN_HOURS, decimals: 1, unit: t('unit.h'),
    label: t('fast.plan.ownHours'), format: (v) => t('fast.number', { h: v }), inputmode: 'decimal',
    onChange: ownSoon.push });
  const current = () => (S(ctx).noted ? fastPlan(S(ctx), minor).id : null);
  const group = choiceGroup({ label: t('fast.plan.title'), value: current(),
    options: ids.map((id) => ({ value: id, sub: subs.get(id),
      title: id === 'own' ? t('fast.plan.own') : planName(planOf(id)),
      field: id === 'own' ? h('div', { class: 'field' }, own.el) : null })),
    onPick: (id) => onPick(id, id === 'own' ? ownHours() : S(ctx).ownHours) });
  const items = [...group.el.children];
  items.forEach((el, i) => { el.dataset.fk = `plan-${ids[i]}`; el.classList.add('fast-plan'); });
  const set = (id) => {
    group.set(id);
    if (id === null && items[0]) items[0].tabIndex = 0;   // nothing chosen yet: the keyboard still reaches the cards
  };
  const update = () => {
    for (const id of ids) {
      const p = planOf(id);
      subs.get(id).replaceChildren(...[
        h('span', { class: 'fast-plan__hours' }, t('fast.plan.hours', { h: p.hours, e: p.eat })),
        h('span', null, t(`fast.plan.${id === 'own' ? 'ownSub' : id.replace(':', '-')}`)),
        h('span', { class: 'fast-plan__when' }, t('fast.plan.eat', { from: clockText(p.from), until: clockText(p.until) })),
        p.hours > LONG_PLAN_HOURS && h('span', { class: 'fast-plan__long' }, icon('warning'), h('span', null, t('fast.plan.long'))),
      ].filter(Boolean));
    }
  };
  update();
  set(current());
  return { el: group.el, update, set };
}

/** Take a plan from its card: the first time after the safety notes. @param {object} ctx @param {() => void} [onCancel] */
export function pickPlan(ctx, id, ownHours, onCancel = () => {}) {
  if (S(ctx).noted) return choosePlan(ctx, id, ownHours);
  const plan = fastPlan({ ...S(ctx), plan: id, ownHours }, isMinor(ctx.settings, Date.now()));
  return openSafetySheet(ctx, { plan, onCancel, onAccept: async () => {
    await choosePlan(ctx, id, ownHours, { say: true });
    if (id === 'own') openFastingSettings(ctx, { focus: 'own' });   // its hours are set there
  } });
}

// ---- the safety notes ---------------------------------------------------------------------------------------------

/** Who should not fast, in the order the sheet lists them. */
export const SAFETY = Object.freeze(['pregnant', 'eating', 'sugar', 'young', 'ill']);

/**
 * "Good to know": who should not fast, when to stop, water. With a plan: before the first choice, its button takes it.
 * @param {object} ctx
 * @param {{ plan?: object|null, onAccept?: (() => void)|null, onCancel?: () => void }} [o]
 */
export function openSafetySheet(ctx, { plan = null, onAccept = null, onCancel = () => {} } = {}) {
  let done = false;
  let close = null;
  const ok = h('button', { class: 'btn btn--primary btn--xl', type: 'button', dataset: { fk: 'fast-ok' }, onClick: () => {
    done = true;
    close?.();
    onAccept?.();
  } }, icon('check'), onAccept ? t('fast.safe.ok', { plan: planName(plan) }) : t('common.gotIt'));
  const content = h('div', { class: 'fast-safe fam-fasting' },
    h('p', null, t('fast.safe.lead')),
    h('ul', { class: 'fast-safe__list' }, SAFETY.map((id) => h('li', null, t(`fast.safe.${id}`)))),
    plan && plan.hours > LONG_PLAN_HOURS && h('p', { class: 'dq dq--warn' }, icon('warning'), h('span', null, t('fast.plan.long'))),
    h('p', null, t('fast.safe.stop')),
    h('p', null, t('fast.safe.drink')),
    !onAccept && h('button', { class: 'btn btn--ghost', type: 'button', dataset: { fk: 'fast-water' }, onClick: () => {
      close?.();
      setTimeout(() => ctx.router.go('#/water'), 50);   // once the sheet has left the history
    } }, icon('drop'), t('today.feat.water')),
    note(t('fast.safe.device')));
  close = ctx.ui.sheet(content, { title: t('fast.safe.title'), actions: ok, initialFocus: ok,
    onClose: () => { if (!done) onCancel(); } });
  return close;
}

// ---- start, end, add, change --------------------------------------------------------------------------------------

/** A date and a time with a name ("Start"), keeping the exact moment while they still show its minute. */
function momentField(title, at, now) {
  const f = whenField({ at, now });
  let exact = at;
  const [day, time] = f.el.querySelectorAll('input');
  return {
    el: h('fieldset', { class: 'fast-when' }, h('legend', { class: 'field__label' }, title), f.el),
    set: (ms) => {
      exact = ms;
      day.value = isoDay(ms);
      time.value = clockValue(ms);
    },
    value: () => (day.value === isoDay(exact) && time.value.slice(0, 5) === clockValue(exact) ? exact
      : f.value()),
    onInput: (fn) => { for (const type of ['input', 'change']) f.el.addEventListener(type, fn); },
  };
}

/** A sheet's primary button: one run at a time. */
function mainButton(label, fk, run, ic = 'check') {
  let busy = false;
  return h('button', { class: 'btn btn--primary btn--xl', type: 'button', dataset: { fk }, onClick: async () => {
    if (busy) return;
    busy = true;
    try {
      await run();
    } finally {
      busy = false;
    }
  } }, icon(ic), label);
}

const deleteButton = (ctx, fast, close) => h('button', { class: 'btn btn--text btn--danger', type: 'button', dataset: { fk: 'fast-delete' },
  onClick: () => {
    close();
    removeWithUndo(ctx, ctx.health.fasts, fast.id, t('fast.toast.deleted'));
  } }, icon('trash'), t('fast.delete'));

/** "That makes 15:40, of 16 h", "16 h: until 12:30"; '' while the times do not fit. */
const spentLine = (a, b, goalH) => (a !== null && b !== null && b > a
  ? t('fast.end.line', { time: hoursClock((b - a) / HOUR), goal: hoursText(goalH) }) : '');
const untilLine = (at, goalH, now) => (at === null ? ''
  : t('fast.start.line', { goal: hoursText(goalH), until: momentText(at + goalH * HOUR, now) }));

/**
 * Start a fast at a time: now, since the last meal, or any time of the last 36 hours. 4.17.0: one that is due is filled in
 * with its planned start, or the last meal when that was later. @param {object} ctx
 */
export function openStartSheet(ctx) {
  const now = Date.now();
  const { kind, plan, start: due } = fastingNow(fasts(ctx), S(ctx), { now, minor: isMinor(ctx.settings, now) });
  const meal = lastMealAt(ctx.health.food.entries(), fasts(ctx), now);
  const start = momentField(t('fast.start'), kind === 'due' ? Math.max(due, meal ?? 0) : now, now);
  const err = fieldError();
  const line = h('p', { class: 'fast-line', 'aria-live': 'polite' });
  const update = () => {
    err.show(null);
    line.textContent = untilLine(start.value(), plan.hours, now);
  };
  const pick = (at) => {
    start.set(at);
    update();
  };
  start.onInput(update);
  update();
  let close = null;
  const go = mainButton(t('today.fast.start'), 'fast-start-go', async () => {
    const at = start.value();
    const bad = problemOf(fasts(ctx), { at, end: null }, Date.now(), true);
    if (bad) return err.show(...bad);
    close?.();
    await startFast(ctx, at);
  }, 'play');
  close = ctx.ui.sheet(h('div', { class: 'fast-form fam-fasting' },
    quickRow([quickButton({ label: t('fast.now'), ic: 'clock', fk: 'fast-at-now', onClick: () => pick(Date.now()) }),
      meal !== null && quickButton({ label: t('fast.sinceMeal', { time: momentText(meal, now) }), ic: 'food', fk: 'fast-at-meal',
        onClick: () => pick(meal) })], t('fast.start')),
    start.el, line, err.el), { title: t('today.fast.start'), actions: go, initialFocus: go });
  return close;
}

/**
 * End the running fast at a time: now, or earlier. A forgotten one is filled in with its goal, and can be deleted.
 * @param {object} ctx @param {object} run
 */
export function openEndSheet(ctx, run) {
  const now = Date.now();
  const state = fastingNow([run], S(ctx), { now, minor: isMinor(ctx.settings, now) });
  const forgotten = state.kind === 'forgotten';
  const end = momentField(t('fast.end'), forgotten ? state.goalAt : now, now);
  const err = fieldError();
  const line = h('p', { class: 'fast-line', 'aria-live': 'polite' });
  const update = () => {
    err.show(null);
    line.textContent = spentLine(run.at, end.value(), state.goalH);
  };
  end.onInput(update);
  update();
  let close = null;
  const go = mainButton(t('today.fast.end'), 'fast-end-go', async () => {
    const at = end.value();
    const bad = problemOf(fasts(ctx), { id: run.id, at: run.at, end: at }, Date.now(), false);
    if (bad) return err.show(...bad);
    close?.();
    await endFast(ctx, run, at);
  }, 'stop');
  close = ctx.ui.sheet(h('div', { class: 'fast-form fam-fasting' },
    h('p', null, t(forgotten ? 'fast.forgot.lead' : 'fast.end.lead', { when: momentText(run.at, now), time: hoursClock(state.hours) })),
    end.el, line, err.el, forgotten && note(t('fast.forgot.still'))),
  { title: t(forgotten ? 'fast.forgot.title' : 'today.fast.end'), actions: [go, deleteButton(ctx, run, () => close?.())], initialFocus: go });
  return close;
}

/**
 * Add a past fast, or change one: its start and its end (the running one: its start alone).
 * @param {object} ctx @param {object|null} [fast] @param {{ day?: string|null }} [o] day: the day a new one ended on
 */
export function openFastSheet(ctx, fast = null, { day = null } = {}) {
  const now = Date.now();
  const s = S(ctx);
  const plan = fastPlan(s, isMinor(ctx.settings, now));
  const running = fast !== null && fast.end === null && fast.id === runningFast(fasts(ctx))?.id;
  const goalH = fast?.goalH ?? plan.hours;
  const onDay = day === null ? null : plannedFast(plan, day);
  const from = fast ?? (onDay && onDay.end <= now && !overlapOf(fasts(ctx), { at: onDay.start, end: onDay.end })
    ? { at: onDay.start, end: onDay.end } : suggestPast(fasts(ctx), s, plan, now));
  const start = momentField(t('fast.start'), from.at, now);
  const end = running ? null : momentField(t('fast.end'), Math.min(now, from.end ?? from.at + goalH * HOUR), now);
  const err = fieldError();
  const line = h('p', { class: 'fast-line', 'aria-live': 'polite' });
  const update = () => {
    err.show(null);
    line.textContent = running ? untilLine(start.value(), goalH, now) : spentLine(start.value(), end.value(), goalH);
  };
  start.onInput(update);
  end?.onInput(update);
  update();
  let close = null;
  const save = mainButton(t('common.save'), 'fast-save', async () => {
    const next = { ...(fast ?? {}), at: start.value(), end: end ? end.value() : null, goalH };
    const bad = problemOf(fasts(ctx), next, Date.now(), running);
    if (bad) return err.show(...bad);
    close?.();
    await putWithUndo(ctx, ctx.health.fasts, next, t(fast ? 'fast.toast.saved' : 'fast.toast.added'));
  });
  close = ctx.ui.sheet(h('div', { class: 'fast-form fam-fasting' }, start.el, end?.el, line, err.el),
    { title: t(running ? 'fast.edit.start' : fast ? 'fast.edit' : 'fast.add'),
      actions: [save, fast && deleteButton(ctx, fast, () => close?.())].filter(Boolean), initialFocus: save });
  return close;
}

// ---- the plan, its window, the days, the reminders ----------------------------------------------------------------

/** Save `text` as a download (Blob + <a download>; the Android app saves it through its bridge). */
function download(text, name, mime) {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = h('a', { href: url, download: name, hidden: true });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

const eventUid = () => `${globalThis.crypto?.randomUUID?.()
  ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`}@momentum`;

/**
 * The two reminders as calendar events: the fast starts, the window opens. A fast that starts the evening before its
 * day is on the day before. Their details open the start or the end sheet.
 * @param {object} s settings.health.fasting @param {object} plan fastPlan() @param {string} href location.href
 * @returns {{ id: 'fast'|'eat', days: string[], time: string, title: string, details: string, alarm: string }[]}
 */
export function fastReminders(s, plan, href) {
  const before = (d) => FAST_DAYS[(FAST_DAYS.indexOf(d) + 6) % 7];
  const starts = startsDayBefore(plan) ? s.days.map(before) : s.days;
  const event = (id, days, time, go) => {
    const title = t(`fast.event.${id}`, { plan: planName(plan) });
    return { id, days: FAST_DAYS.filter((d) => days.includes(d)), time, title, alarm: title,
      details: t('remind.event.details', { url: `${appUrl(href)}#/fasting?${go}=1` }) };
  };
  return [event('fast', starts, plan.until, 'start'), event('eat', s.days, plan.from, 'end')];
}

/** Whether the calendar still has another window or other days than the plan now. */
export const sentIsOld = (s, plan) => s.sent !== null
  && (s.sent.fast !== plan.until || s.sent.eat !== plan.from || s.sent.days.join() !== s.days.join());

/** The reminders row's value: "20:00 · 12:00", or Off. */
export const sentText = (s) => (s.sent ? `${clockText(s.sent.fast)} · ${clockText(s.sent.eat)}` : t('common.off'));

/** The fasting reminders this phone can post itself (4.1; the soon, forgotten and timer ones: docs/reminders.md). */
export const FAST_REMINDERS = Object.freeze(['fast-start', 'fast-soon', 'fast-end', 'fast-forgot', 'fast-timer']);
const byPhone = (ctx) => FAST_REMINDERS.some((name) => ctx.phone?.reminders?.on(name));
/** The fasting sheet's switches, in order; the timer only where the app can show it. @param {object} ctx */
export const fastSwitchRows = (ctx) => [
  { name: 'fast-start', label: t('fast.remind.start') }, { name: 'fast-soon', label: t('rem.fast.soon') },
  { name: 'fast-end', label: t('rem.fast.eat') }, { name: 'fast-forgot', label: t('rem.fast.forgot') },
  { name: 'fast-timer', label: t('rem.fast.timer') }].filter((r) => ctx.phone?.reminders?.shows?.(r.name) ?? r.name !== 'fast-timer');

/** The reminders row's value: that this phone does it (4.1), that the calendar has old times, its times, or Off. */
export const remindText = (ctx, plan) => (byPhone(ctx) ? t('trk.remind.here')
  : sentIsOld(S(ctx), plan) ? t('fast.remind.old') : sentText(S(ctx)));

/** The days row's value: "Every day", "Mon–Fri". */
export const daysText = (s) => reminderDaysText(s.days);

/**
 * The tracker's settings in one sheet: the plans, the eating window, the days, the reminders. Every change is saved at
 * once. @param {object} ctx @param {{ focus?: 'plan'|'own'|'window'|'days'|'remind' }} [o] the part it opens on
 */
export function openFastingSettings(ctx, { focus = 'plan' } = {}) {
  const minor = isMinor(ctx.settings, Date.now());
  const planNow = () => fastPlan(S(ctx), minor);
  const save = async (patch) => {
    try {
      await ctx.saveSettings({ health: { fasting: { ...S(ctx), ...patch } } });
    } catch (err) {
      saveFailed(ctx, err);
    }
    update();
  };

  const cards = planCards(ctx, { onPick: async (id, own) => {
    await pickPlan(ctx, id, own, () => cards.set(null));
    if (S(ctx).noted) update();
  } });

  // the window: either end moves the other, the plan's hours stay
  const time = (id) => h('input', { class: 'input', type: 'time', required: true, id: `fast-${id}`, dataset: { fk: `fast-${id}` } });
  const from = time('from');
  const until = time('until');
  from.addEventListener('change', () => { if (from.value) save({ eatUntil: shiftClock(from.value.slice(0, 5), planNow().eat * 60) }); });
  until.addEventListener('change', () => { if (until.value) save({ eatUntil: until.value.slice(0, 5) }); });
  const shift = (min, label, fk) => h('button', { class: 'btn btn--ghost', type: 'button', dataset: { fk },
    onClick: () => save({ eatUntil: shiftClock(S(ctx).eatUntil, min) }) }, label);

  // the days
  const dayErr = fieldError();
  const chips = reminderDays().map((d) => h('button', { class: 'chip', type: 'button', 'aria-label': d.long, dataset: { fk: `fast-day-${d.code}` },
    onClick: () => {
      const on = S(ctx).days;
      const days = on.includes(d.code) ? on.filter((x) => x !== d.code) : [...on, d.code];
      dayErr.show(days.length ? null : 'fast.days.min');
      if (days.length) save({ days });
    } }, d.short));
  const dayNote = h('p', { class: 'field__hint' });

  // the reminders: 4.1 by this phone (the Android app, from 1.5.0), else, and while it does none, through a calendar
  const here = phoneSwitches(ctx, fastSwitchRows(ctx), () => update());
  const sent = () => save({ sent: { fast: planNow().until, eat: planNow().from, days: [...S(ctx).days] } });
  const events = () => fastReminders(S(ctx), planNow(), globalThis.location?.href);
  const google = (id) => h('button', { class: 'btn btn--ghost btn--block', type: 'button', dataset: { fk: `fast-google-${id}` }, onClick: () => {
    const r = events().find((x) => x.id === id);
    const url = googleCalendarUrl(r, { now: new Date(), title: r.title, details: r.details });
    if (!url) return;
    globalThis.open?.(url, '_blank', 'noopener');   // inside the tap: a new tab, never a blocked pop-up
    sent();
  } });
  const gFast = google('fast');
  const gEat = google('eat');
  const ics = h('button', { class: 'btn btn--ghost btn--block', type: 'button', dataset: { fk: 'fast-ics' }, onClick: () => {
    const now = new Date();
    const text = icsEvents(events().map((r) => ({ ...reminderEvent(r, now), uid: eventUid(), title: r.title, details: r.details,
      alarm: r.alarm })), { now, url: appUrl(globalThis.location?.href) });
    if (!text) return;
    download(text, t('fast.remind.file'), ICS_MIME);
    sent();
    ctx.ui.toast(t('remind.saved'));
  } }, icon('download'), h('span', null, t('fast.remind.ics')));
  const oldText = h('span', null);
  const old = h('p', { class: 'dq', hidden: true }, icon('calendar'), oldText);

  const part = (id, title, ...kids) => h('section', { class: 'fast-part', 'aria-labelledby': `fast-part-${id}`, dataset: { part: id } },
    h('h3', { class: 'overline', id: `fast-part-${id}` }, title), kids);
  function update() {
    const s = S(ctx);
    const p = planNow();
    cards.update();
    cards.set(s.noted ? p.id : null);
    if (from.value !== p.from) from.value = p.from;
    if (until.value !== p.until) until.value = p.until;
    chips.forEach((c, i) => c.setAttribute('aria-pressed', String(s.days.includes(FAST_DAYS[i]))));
    dayNote.textContent = t(startsDayBefore(p) ? 'fast.days.before' : 'fast.days.same', { time: clockText(p.until) });
    gFast.replaceChildren(icon('calendar'), h('span', null, t('fast.remind.fast', { time: clockText(p.until) })));
    gEat.replaceChildren(icon('calendar'), h('span', null, t('fast.remind.eat', { time: clockText(p.from) })));
    for (const b of [gFast, gEat, ics]) b.hidden = byPhone(ctx);
    old.hidden = s.sent === null || (byPhone(ctx) && !sentIsOld(s, p));
    oldText.textContent = t(sentIsOld(s, p) ? 'fast.remind.old' : 'remind.change');
  }
  const content = h('div', { class: 'fast-set fam-fasting' },
    part('plan', t('fast.plan.title'), minor && note(t('fast.minor')), minor && of18(ctx, () => openFastingSettings(ctx)), cards.el),
    part('window', t('fast.window'),
      h('div', { class: 'fast-window' },
        h('div', { class: 'field' }, h('label', { class: 'field__label', for: from.id }, t('fast.window.from')), from),
        h('div', { class: 'field' }, h('label', { class: 'field__label', for: until.id }, t('fast.window.until')), until),
        shift(-30, t('fast.window.earlier'), 'fast-earlier'), shift(30, t('fast.window.later'), 'fast-later')),
      h('p', { class: 'field__hint' }, t('fast.window.hint'))),
    part('days', t('fast.days'), h('div', { class: 'fast-days', role: 'group', 'aria-labelledby': 'fast-part-days' }, chips), dayErr.el, dayNote),
    part('remind', t('fast.remind'), h('p', { class: 'field__hint' }, t(here ? 'fast.remind.lead.app' : 'fast.remind.lead')), here?.el,
      gFast, gEat, ics, old, !here && note(t('trk.remind.calendar'))));
  update();
  const close = ctx.ui.sheet(content, { title: t('fast.settings') });
  const at = focus === 'own' ? cards.el.lastElementChild : focus === 'plan' ? null : content.querySelector(`[data-part="${focus}"]`);
  at?.scrollIntoView?.({ block: 'start' });
  return close;
}

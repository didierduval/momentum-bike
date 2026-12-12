// Fasting (#/fasting, 4.0, docs/health/fasting.md): the plans to choose from at first, then the big ring — the time
// fasted against the goal, or the time until the next fast — with Start and End, the last 7 or 30 days as bars with
// their numbers, the fasts (a tap changes one), what usually happens in the body, and the plan with its window, days and
// reminders. The ring ticks by itself: the page is drawn again only when something else changes. Deep links: ?start=1,
// ?end=1, ?add=1, ?open=settings. Rules: js/core/fasting.js; sheets and words: js/ui/fasting-sheets.js.

import { h, icon, tapGuard } from '../dom.js';
import { t } from '../strings.js';
import { dayKey } from '../../core/day.js';
import { isMinor } from '../../core/health-age.js';
import { fastDays, fastHours, fastPlan, fastStats, fastingNow, lastMealAt, reachedGoal, runningFast,
  stagesFor } from '../../core/fasting.js';
import { segControl } from '../controls.js';
import { headButton } from '../page-head.js';
import { bigRing, dayBars, dayName, logRow, note, of18, quickButton, quickRow, section } from '../tracker-parts.js';
import { trackerView } from '../tracker-view.js';
import { clockText, daysText, endFast, hoursClock, hoursText, momentText, openEndSheet, openFastSheet, openFastingSettings,
  openSafetySheet, openStartSheet, pickPlan, planCards, planName, sentIsOld, sentText, spanText, startFast } from '../fasting-sheets.js';

const HOUR = 3_600_000;
const TICK_MS = 1000;
/** The list shows this many fasts, then 30 more with each tap on "Show more". */
export const LIST_SHOWN = 7;

// The bars' length (7 or 30 days), kept while the app runs.
const memory = { days: 7 };

/**
 * What the ring shows: how far, the big time, two lines, and the sentence for a screen reader.
 * @param {ReturnType<typeof fastingNow>} st @param {number} now
 * @returns {{ share: number, value: string, unit: string, line: string|null, label: string }}
 */
export function ringOf(st, now) {
  if (st.kind === 'fasting') {
    const value = hoursClock(st.hours);
    const line = now >= st.goalAt ? t('fast.over', { time: hoursClock((now - st.goalAt) / HOUR) })
      : t('fast.until', { when: momentText(st.goalAt, now) });
    const unit = t('today.of', { goal: hoursText(st.goalH) });
    return { share: st.hours / st.goalH, value, unit, line, label: `${value} ${unit}. ${line}` };
  }
  if (st.kind === 'forgotten') {
    const value = hoursClock(st.hours);
    const line = t('fast.since', { when: momentText(st.run.at, now) });
    return { share: 1, value, unit: '', line, label: `${value}. ${line}` };
  }
  if (st.kind === 'eating') {
    const value = hoursClock(Math.ceil(st.left / 60_000) / 60);
    const line = t('fast.again', { when: momentText(st.start, now) });
    return { share: st.share, value, unit: t('fast.toGo'), line, label: `${value} ${t('fast.toGo')}. ${line}` };
  }
  const value = planName(st.plan);
  const unit = st.kind === 'due' ? '' : t('fast.free');
  const line = st.kind === 'due' ? t('fast.dueSince', { when: momentText(st.start, now) })
    : st.start === null ? null : t('fast.next', { when: momentText(st.start, now) });
  return { share: 0, value, unit, line, label: [value, unit, line].filter(Boolean).join('. ') };
}

// ---- the parts ------------------------------------------------------------------------------------------------------

/** First visit: the plans, one tap each. */
function chooser(ctx, minor) {
  const cards = planCards(ctx, { onPick: (id, own) => pickPlan(ctx, id, own, () => cards.set(null)) });
  return h('section', { class: 'card fast-choose', 'aria-labelledby': 'fast-choose' },
    h('h2', { class: 'fast-choose__title', id: 'fast-choose' }, t('fast.choose')),
    h('p', { class: 'fast-choose__lead' }, t(minor ? 'fast.minor' : 'fast.choose.lead')), minor && of18(ctx), cards.el);
}

/** The page is drawn again at once, with "End" where "Start" was: the second half of a double tap does nothing. */
const once = tapGuard((fn) => fn(), 800);

/** The big card: the plan (a tap changes it), the ring, and what the rider can do now. */
function hero(view, st, now) {
  const { ctx } = view;
  const ring = bigRing(ringOf(st, now));
  view.state.ring = ring;
  const card = (...kids) => h('section', { class: 'card trk-hero', 'aria-label': t('today.feat.fasting') },
    h('button', { class: 'chip fast-chip', type: 'button', dataset: { fk: 'fast-plan' }, onClick: () => openFastingSettings(ctx) },
      h('b', { class: 'u-num' }, planName(st.plan)),
      h('span', null, t('fast.chip', { from: clockText(st.plan.from), until: clockText(st.plan.until) })), icon('chevron-down')),
    ring, ...kids);
  const big = (label, ic, fk, go) => h('button', { class: 'btn btn--primary btn--xl', type: 'button', dataset: { fk }, onClick: () => once(go) },
    icon(ic), label);
  if (st.kind === 'forgotten') {
    return card(h('p', { class: 'fast-ask' }, t('fast.forgot.title')),
      big(t('fast.forgot.go'), 'clock', 'fast-forgot', () => openEndSheet(ctx, st.run)));
  }
  if (st.kind === 'fasting') {
    const when = momentText(st.run.at, now);
    return card(big(t('today.fast.end'), 'stop', 'fast-end', () => endFast(ctx, st.run)),
      quickRow([
        quickButton({ label: t('fast.startedAt', { when }), ic: 'edit', fk: 'fast-edit-start', said: t('fast.startedAt.said', { when }),
          onClick: () => openFastSheet(ctx, st.run) }),
        quickButton({ label: t('fast.endedEarlier'), ic: 'clock', fk: 'fast-end-at', onClick: () => openEndSheet(ctx, st.run) }),
      ], t('today.fast.end')));
  }
  const meal = lastMealAt(ctx.health.food.entries(), ctx.health.fasts.entries(), now);
  return card(big(t('today.fast.start'), 'play', 'fast-start', () => startFast(ctx)),
    quickRow([
      meal !== null && quickButton({ label: t('fast.sinceMeal', { time: momentText(meal, now) }), ic: 'food', fk: 'fast-since-meal',
        onClick: () => startFast(ctx, meal) }),
      quickButton({ label: t('fast.startedEarlier'), ic: 'clock', fk: 'fast-start-at', onClick: () => openStartSheet(ctx) }),
    ], t('today.fast.start')));
}

/** The last 7 or 30 days: the bars, the day picked in words, the numbers. */
function history(view, now, minor) {
  const { ctx } = view;
  const s = ctx.settings.health.fasting;
  const entries = ctx.health.fasts.entries();
  const n = memory.days;
  const days = fastDays(entries, s, now, n);
  const textOf = (d) => (d.hours === null ? t(d.planned ? 'fast.day.none' : 'fast.free')
    : `${hoursClock(d.hours)} ${t('today.of', { goal: hoursText(d.goalH) })}`);
  const picked = days.find((d) => d.key === view.state.day) ?? days.at(-1);
  const pick = (key) => {
    view.state.day = key;
    view.refresh();
  };
  const seg = segControl({ label: t('fast.history'), value: n, options: [7, 30].map((v) => ({ value: v, label: t('fast.days.n', { d: v }) })),
    onPick: (v) => {
      memory.days = v;
      view.refresh();
    } });
  seg.el.querySelectorAll('button').forEach((b, i) => { b.dataset.fk = `fast-range-${i}`; });
  const st = fastStats(entries, s, now);
  const stat = (value, label) => h('div', { class: 'stat' }, h('div', { class: 'stat__val u-num' }, value),
    h('div', { class: 'stat__label' }, label));
  return section(t('fast.history'), h('div', { class: 'card fast-history' }, seg.el,
    dayBars({ days: days.map((d) => ({ key: d.key, value: d.hours, met: d.met, text: textOf(d) })), goal: fastPlan(s, minor).hours,
      selected: n === 7 ? picked.key : null, onPick: n === 7 ? pick : null, label: t('fast.history') }),
    n === 7 && h('p', { class: 'fast-day', 'aria-live': 'polite' }, h('b', null, dayName(picked.key, now)), ` · ${textOf(picked)}`),
    h('div', { class: 'stats4 fast-stats' }, stat(String(st.streak), t('fast.stat.streak')),
      stat(`${st.met}/${st.n}`, t('fast.stat.met')), stat(hoursClock(st.average), t('fast.stat.average')),
      stat(hoursClock(st.longest), t('fast.stat.longest')))));
}

/** The fasts that ended, newest first; a tap changes one. */
function list(view, now) {
  const { ctx } = view;
  const all = ctx.health.fasts.entries();
  const run = runningFast(all);
  const past = all.filter((e) => e !== run).reverse();
  const shown = view.state.shown ?? LIST_SHOWN;
  const add = h('button', { class: 'btn btn--text', type: 'button', dataset: { fk: 'fast-add' }, onClick: () => openFastSheet(ctx) },
    icon('plus'), t('fast.add'));
  // a second timer without an end (another phone's) asks for it
  const row = (e) => logRow({ fk: `fast-${e.id}`, onClick: () => openFastSheet(ctx, e), value: hoursClock(e.end === null ? null : fastHours(e, now)),
    ...(e.end === null ? { ic: 'warning', title: t('fast.noEnd'), sub: t('fast.since', { when: spanText(e, now) }) }
      : { ic: reachedGoal(e, now) ? 'check' : 'fasting', title: dayName(dayKey(e.end), now),
        sub: `${spanText(e, now)} · ${t('today.of', { goal: hoursText(e.goalH) })}` }) });
  const more = past.length > shown && h('button', { class: 'list-row', type: 'button', dataset: { fk: 'fast-more' }, onClick: () => {
    view.state.shown = shown + 30;
    view.refresh();
  } }, h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, t('fast.list.more'))), icon('chevron-down', 'list-row__chev'));
  return section(t('fast.list'), past.length ? h('div', { class: 'list' }, past.slice(0, shown).map(row), more)
    : h('div', { class: 'card' }, note(t('fast.list.empty'))), { action: add });
}

/** What usually happens in the body, as far as the goal. */
function stages(st, minor) {
  const hours = st.kind === 'fasting' ? st.hours : null;
  const items = stagesFor(st.run ? st.goalH : st.plan.hours, hours);
  return section(t('fast.stages'), h('div', { class: 'card fast-stages' },
    h('ol', { class: 'fast-stages__list' }, items.map((x) => h('li', { class: [x.now && 'is-now', x.past && 'is-past'],
      'aria-current': x.now ? 'step' : null },
    h('span', { class: 'fast-stages__h u-num' }, x.to === null ? t('fast.stage.from', { h: x.from }) : t('fast.stage.range', { h: x.from, to: x.to })),
    h('b', null, t(`fast.stage.${x.id}`)), h('span', null, t(`fast.stage.${x.id}.text`))))),
    note(t('fast.stages.note')), !minor && note(t('fast.stages.weight'))));
}

/** The plan, its window, the days, the reminders, Good to know: a row each. */
function settingsRows(ctx, plan) {
  const s = ctx.settings.health.fasting;
  const row = (ic, title, sub, fk, onClick) => h('button', { class: 'list-row', type: 'button', dataset: { fk }, onClick },
    icon(ic, 'list-row__ic'), h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, title),
      h('span', { class: 'list-row__sub' }, sub)), icon('chevron-right', 'list-row__chev'));
  const open = (focus) => () => openFastingSettings(ctx, { focus });
  return section(t('fast.settings'), h('div', { class: 'list' },
    row('fasting', t('fast.plan.title'), `${planName(plan)} · ${t('fast.plan.hours', { h: plan.hours, e: plan.eat })}`, 'fast-row-plan', open('plan')),
    row('food', t('fast.window'), t('fast.plan.eat', { from: clockText(plan.from), until: clockText(plan.until) }), 'fast-row-window', open('window')),
    row('calendar', t('fast.days'), daysText(s), 'fast-row-days', open('days')),
    row('clock', t('fast.remind'), sentIsOld(s, plan) ? t('fast.remind.old') : sentText(s), 'fast-row-remind', open('remind')),
    row('info', t('fast.safe.title'), t('fast.safe.sub'), 'fast-row-safe', () => openSafetySheet(ctx))));
}

// ---- the page -------------------------------------------------------------------------------------------------------

const stateOf = (ctx, now) => fastingNow(ctx.health.fasts.entries(), ctx.settings.health.fasting, { now, minor: isMinor(ctx.settings, now) });

/** What the page's drawing depends on besides the ring and the log: the state, the day, the stage of the body. */
const drawnKey = (st, now) => [st.kind, dayKey(now), st.run?.id ?? st.start, st.kind === 'fasting'
  ? stagesFor(st.goalH, st.hours).findIndex((x) => x.now) : 0].join('|');

/** Every second: the ring when its words or its arc changed, the page when the state did; a toast as the goal is reached. */
function tick(view) {
  if (!view.alive) return;
  const { ctx, state } = view;
  const now = Date.now();
  const st = stateOf(ctx, now);
  if (st.kind === 'fasting' && state.at < st.goalAt && now >= st.goalAt) {
    ctx.ui.toast(t('fast.toast.goal', { goal: hoursText(st.goalH) }), { icon: 'check' });
  }
  state.at = now;
  if (drawnKey(st, now) !== state.drawn) {
    view.refresh();
    return;
  }
  if (!state.ring) return;
  const o = ringOf(st, now);
  const key = `${o.label}|${Math.round(o.share * 500)}`;
  if (key === state.tickKey) return;
  state.tickKey = key;
  const next = bigRing(o);
  state.ring.replaceWith(next);
  state.ring = next;
}

export default trackerView({
  id: 'fasting',
  group: 'eat',
  title: () => t('today.feat.fasting'),
  events: ['fasts', 'food'],
  cls: 'fasting fam-fasting',
  draw(view) {
    const { ctx, state } = view;
    const now = Date.now();
    const minor = isMinor(ctx.settings, now);
    const st = stateOf(ctx, now);
    state.drawn = drawnKey(st, now);
    state.at ??= now;
    if (!ctx.settings.health.fasting.noted && !st.run) {   // no plan chosen yet
      state.ring = null;
      state.chooser = true;
      return [chooser(ctx, minor), list(view, now)];
    }
    if (state.chooser) requestAnimationFrame(() => { if (view.alive) view.page.scrollTop = 0; });   // a plan was just chosen: to the ring
    state.chooser = false;
    return [hero(view, st, now), history(view, now, minor), list(view, now), stages(st, minor), settingsRows(ctx, st.plan)];
  },
  opened(view) {
    const { ctx, query } = view;
    const run = runningFast(ctx.health.fasts.entries());
    view.state.clock = setInterval(() => tick(view), TICK_MS);
    if (query.open === 'settings') openFastingSettings(ctx);
    else if (query.add) openFastSheet(ctx);
    else if (query.end && run) openEndSheet(ctx, run);
    else if (query.start && !run && ctx.settings.health.fasting.noted) openStartSheet(ctx);
  },
  closed: (view) => clearInterval(view.state.clock),
});

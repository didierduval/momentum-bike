// Every reminder in one place (docs/reminders.md): Settings › General › Reminders, and #/settings?open=reminders. Each
// tracker's row says whether this phone posts it and opens its own sheet (days, times, the calendar); in the Android app
// (from 1.5.0) the streak and the week's switches, and with an app that lists 'remindActions' the quiet hours and Later.
// Chrome cannot post a reminder while Momentum is closed: its rows open the calendar sheets, and the sheet says so.

import { h } from './dom.js';
import { t } from './strings.js';
import { segControl, switchControl } from './controls.js';
import { LATER_CHOICES, STREAK_TIME, WEEK_TIME } from './phone-reminders.js';
import { WEIGH_IN, openRemindersSheet, remindersValueText } from './reminders.js';
import { logRow, note, section } from './tracker-parts.js';
import { phoneSwitches, timeText } from './tracker-reminders.js';

/** 4.16.1: after the bedtime vitamins at 22:00 (supplements.js DAY_PARTS), else they would wait until the morning. */
export const QUIET_START = Object.freeze({ from: '22:30', to: '07:00' });

/** The trackers' rows: each one's reminders by name (js/ui/phone-reminders.js) and how its sheet opens. */
export const REMINDER_ROWS = Object.freeze([
  { id: 'workouts', ic: 'bike', label: 'rem.list.workouts', names: [],
    open: (ctx) => openRemindersSheet(ctx, { openSheet: ctx.ui.sheet, save: (patch) => ctx.saveSettings(patch) }) },
  { id: 'water', ic: 'drop', label: 'today.feat.water', names: ['water'],
    open: async (ctx) => (await import('./water-sheets.js')).openWaterReminders(ctx) },
  { id: 'supplements', ic: 'pill', label: 'today.feat.supplements', names: ['supplements'],
    open: async (ctx) => (await import('./supplements-sheets.js')).openSupplementReminders(ctx) },
  { id: 'fasting', ic: 'fasting', label: 'today.feat.fasting', names: ['fast-start', 'fast-soon', 'fast-end', 'fast-forgot', 'fast-timer'],
    open: async (ctx) => (await import('./fasting-sheets.js')).openFastingSettings(ctx, { focus: 'remind' }) },
  { id: 'weigh-in', ic: 'weight', label: 'wgt.remind.title', names: ['weigh-in'],
    open: async (ctx) => openRemindersSheet(ctx, { openSheet: ctx.ui.sheet, save: (patch) => ctx.saveSettings(patch),
      switches: phoneSwitches }, WEIGH_IN) },
  { id: 'height', ic: 'height', label: 'today.feat.height', names: ['height'],
    open: async (ctx) => (await import('./height-sheets.js')).openHeightReminder(ctx) },
].map(Object.freeze));

/** What a row says: on this phone, the workouts' days and time, or nothing. @param {object} ctx @param {object} row */
export function rowValue(ctx, row) {
  const link = ctx.phone?.reminders;
  if (row.id === 'workouts') return ctx.phone?.remindOn?.() ? t('trk.remind.here') : remindersValueText(ctx.settings?.goals?.reminders);
  return link && row.names.some((name) => link.on(name)) ? t('trk.remind.here') : '';
}

/** How many reminders this phone posts (the Settings row's value): the workouts' and the named ones. @param {object} ctx */
export function remindersOn(ctx) {
  const link = ctx.phone?.reminders;
  const named = REMINDER_ROWS.flatMap((r) => r.names).concat(['streak', 'week']);
  return (ctx.phone?.remindOn?.() ? 1 : 0) + (link ? named.filter((name) => link.on(name)).length : 0);
}

/** @param {object} ctx @returns {Function} close */
export function openAllReminders(ctx) {
  const link = ctx.phone?.reminders ?? null;
  const rows = REMINDER_ROWS.map((row) => {
    const el = logRow({ ic: row.ic, title: t(row.label), value: rowValue(ctx, row), fk: `rem-${row.id}`, onClick: () => {
      Promise.resolve(row.open(ctx)).catch((err) => console.error('[reminders] sheet', err));
    } });
    return { row, el };
  });
  const more = link ? phoneSwitches(ctx, [{ name: 'streak', label: t('rem.streak') }, { name: 'week', label: t('rem.week') }]) : null;
  const when = link?.prefs() ? quietAndLater(ctx, link) : null;
  const draw = () => {
    for (const { row, el } of rows) {
      const value = el.querySelector('.list-row__value');
      if (value) value.textContent = rowValue(ctx, row);
    }
    when?.draw();
  };
  const offs = ['reminders', 'settings'].map((type) => ctx.events?.on?.(type, draw));
  const content = h('div', { class: 'remind rem-all' },
    h('p', { class: 'sheet__lead' }, t(link ? 'rem.lead.app' : 'rem.lead.web')),
    section(t('rem.list.title'), h('div', { class: 'list' }, rows.map((x) => x.el))),
    more && section(t('rem.more'), h('div', null, more.el,
      note(t('rem.more.help', { streak: timeText(STREAK_TIME), week: timeText(WEEK_TIME) })))),
    when && section(t('rem.when'), when.el),
    link && !when && note(t('rem.update')),   // an app without quiet hours and buttons
    !link && note(t('rem.chrome')));
  return ctx.ui.sheet(content, { title: t('rem.title'), onClose: () => offs.forEach((off) => off?.()) });
}

/** Quiet hours and Later, the app's own (remind.prefs). */
function quietAndLater(ctx, link) {
  const time = (id, label) => {
    const input = h('input', { class: 'input', type: 'time', id: `rem-quiet-${id}`, dataset: { fk: `rem-quiet-${id}` } });
    return { input, el: h('div', { class: 'field' }, h('label', { class: 'field__label', for: input.id }, label), input) };
  };
  const from = time('from', t('rem.quiet.from'));
  const to = time('to', t('rem.quiet.to'));
  const keep = (patch) => link.setPrefs(patch).then((answer) => {
    if (!answer) ctx.ui.toast(t('err.generic'), { kind: 'error' });
  });
  const quiet = switchControl({ label: t('rem.quiet'), checked: link.prefs().quiet !== null,
    onToggle: (on) => keep({ quiet: on ? { ...QUIET_START } : null }) });
  quiet.el.dataset.fk = 'rem-quiet';
  for (const [f, other] of [[from, to], [to, from]]) {
    f.input.addEventListener('change', () => {
      const q = link.prefs().quiet;
      if (!q || !f.input.value) return;
      const next = f === from ? { from: f.input.value.slice(0, 5), to: q.to } : { from: q.from, to: f.input.value.slice(0, 5) };
      if (next.from !== next.to) keep({ quiet: next });
      else other.input.value = f === from ? q.to : q.from;
    });
  }
  const times = h('div', { class: 'fast-window' }, from.el, to.el);
  const later = segControl({ label: t('rem.later'), value: link.prefs().later,
    options: LATER_CHOICES.map((min) => ({ value: min, label: min ? t('rem.later.min', { n: min }) : t('common.off') })),
    onPick: (min) => keep({ later: min }) });
  const el = h('div', null,
    h('div', { class: 'trk-here__row' }, h('p', { class: 'field__label' }, t('rem.quiet')), quiet.el), times,
    note(t('rem.quiet.help')),
    h('p', { class: 'field__label' }, t('rem.later')), later.el, note(t('rem.later.help')));
  const draw = () => {
    const p = link.prefs();
    quiet.set(p.quiet !== null);
    times.hidden = p.quiet === null;
    if (p.quiet) {
      if (from.input.value !== p.quiet.from) from.input.value = p.quiet.from;
      if (to.input.value !== p.quiet.to) to.input.value = p.quiet.to;
    }
    later.set(p.later);
  };
  draw();
  return { el, draw, text: () => (link.prefs().quiet ? `${timeText(link.prefs().quiet.from)}–${timeText(link.prefs().quiet.to)}` : '') };
}

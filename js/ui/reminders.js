// Ride reminders (Settings › Goals, UX §5.7.2, §7.21, ARCHITECTURE §10 D17): the row value and the day names
// (pure, unit-tested) and the sheet: seven day chips and a time. Either calendar button saves the choice and hands
// the weekly event to Google Calendar (a new tab) or to any other calendar (an .ics download); Momentum itself never
// notifies. The link and the file come from js/core/calendar.js; all copy lives in js/ui/strings.js (D10).

import { h, icon } from './dom.js';
import { t } from './strings.js';
import { DASH, DATE_LOCALE, EN_DASH } from '../core/format.js';
import { reminderTime } from '../core/settings.js';
import { ICS_MIME, WEEK_DAYS, appUrl, googleCalendarUrl, icsText, orderedDays } from '../core/calendar.js';

const RANGE_MIN = 3;                        // three or more days in a row read as a range: "Mon–Fri"
const MONDAY_UTC = Date.UTC(1970, 0, 5);    // a Monday: the reference week for day names and clock times
const DAY_MS = 86_400_000;
let idSeq = 0;

// ---- pure helpers (unit-tested) ---------------------------------------------------------------------------------

/**
 * The seven days, Monday first, with their names in DATE_LOCALE: { code: 'MO', short: 'Mon', long: 'Monday' }.
 * @param {string} [locale]
 * @returns {{ code: string, short: string, long: string }[]}
 */
export function reminderDays(locale = DATE_LOCALE) {
  const short = new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' });
  const long = new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' });
  return WEEK_DAYS.map((code, i) => {
    const at = MONDAY_UTC + i * DAY_MS;
    return { code, short: short.format(at), long: long.format(at) };
  });
}

/**
 * A reminder time ('HH:MM') in the phone's clock format: "18:00", or "6:00 PM" on a 12-hour phone; '--' when the
 * value is not a time.
 * @param {unknown} time
 * @param {string} [locale] default: the device locale (clock times, ARCHITECTURE §10 D10)
 * @returns {string}
 */
export function reminderTimeText(time, locale) {
  const hhmm = reminderTime(time);
  if (!hhmm) return DASH;
  const at = MONDAY_UTC + (Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3))) * 60_000;
  return new Intl.DateTimeFormat(locale, { timeStyle: 'short', timeZone: 'UTC' }).format(at);
}

/**
 * The chosen days in words, Monday first; three or more in a row become a range: "Mon, Wed, Fri", "Mon–Fri",
 * "Mon–Wed, Sat, Sun"; all seven "Every day". '' without a day.
 * @param {unknown} days BYDAY codes
 * @param {string} [locale] DATE_LOCALE
 * @returns {string}
 */
export function reminderDaysText(days, locale = DATE_LOCALE) {
  const chosen = new Set(orderedDays(days));
  if (!chosen.size) return '';
  if (chosen.size === WEEK_DAYS.length) return t('set.goals.reminders.daily');
  const names = reminderDays(locale);
  const runs = [];
  names.forEach((d, i) => {
    if (!chosen.has(d.code)) return;
    const last = runs[runs.length - 1];
    if (last && last.end === i - 1) last.end = i;
    else runs.push({ start: i, end: i });
  });
  return runs.flatMap(({ start, end }) => (end - start + 1 >= RANGE_MIN
    ? [`${names[start].short}${EN_DASH}${names[end].short}`]
    : names.slice(start, end + 1).map((d) => d.short))).join(', ');
}

/**
 * Settings › Goals › Ride reminders value (UX §5.7, §7.21): "Mon, Wed, Fri · 18:00", or "Off" without a day.
 * @param {{ days?: string[], time?: string }|null} reminders settings.goals.reminders
 * @param {{ locale?: string, clockLocale?: string }} [opts] day names (DATE_LOCALE) / clock format (the device's)
 * @returns {string}
 */
export function remindersValueText(reminders, { locale = DATE_LOCALE, clockLocale } = {}) {
  const days = reminderDaysText(reminders?.days, locale);
  if (!days) return t('set.goals.reminders.off');
  return t('set.goals.reminders.value', { days, time: reminderTimeText(reminders.time, clockLocale) });
}

/**
 * What the sheet would save and send: the chosen days (Monday first) and a valid time, else null. Both calendar
 * buttons stay disabled until there is one.
 * @param {Iterable<string>|null} days
 * @param {unknown} time the time field's value
 * @returns {{ days: string[], time: string } | null}
 */
export function reminderChoice(days, time) {
  const list = orderedDays([...(days ?? [])]);
  const hhmm = reminderTime(time);
  return list.length && hhmm ? { days: list, time: hhmm } : null;
}

/**
 * The texts both calendars get (from strings.js), with the app's own address in the details.
 * @param {string} href location.href
 * @returns {{ title: string, details: string, alarm: string, url: string }}
 */
export function reminderTexts(href) {
  const url = appUrl(href);
  return { title: t('remind.event.title'), details: t('remind.event.details', { url }), alarm: t('remind.event.alarm'),
    url };
}

// ---- the sheet ----------------------------------------------------------------------------------------------------

/**
 * Open the Ride reminders sheet (UX §5.7.2), prefilled with the saved choice. Either button hands the event to a
 * calendar in the same tap, saves the choice (the row then shows it) and closes the sheet.
 * @param {{ settings: object, ui: { toast: Function } }} ctx
 * @param {{ openSheet: (content: any, opts: object) => Function, save: (patch: object) => any,
 *   download: (text: string, name: string, mime: string) => void }} deps the Settings view's helpers
 */
export function openRemindersSheet(ctx, { openSheet, save, download }) {
  const saved = ctx.settings?.goals?.reminders ?? { days: [], time: '18:00' };
  const days = new Set(saved.days);
  idSeq += 1;
  const daysId = `remind-days-${idSeq}`;
  const timeId = `remind-time-${idSeq}`;
  const chips = reminderDays().map((d) => {
    const chip = h('button', { class: 'chip', type: 'button', 'aria-label': d.long,
      aria: { pressed: String(days.has(d.code)) } }, d.short);
    chip.addEventListener('click', () => {
      if (days.has(d.code)) days.delete(d.code);
      else days.add(d.code);
      chip.setAttribute('aria-pressed', String(days.has(d.code)));
      sync();
    });
    return chip;
  });
  const time = h('input', { class: 'input', id: timeId, type: 'time', value: saved.time, autocomplete: 'off' });
  const google = h('button', { class: 'btn btn--primary btn--xl', type: 'button' }, icon('calendar'),
    t('remind.google'));
  const file = h('button', { class: 'btn btn--ghost', type: 'button' }, icon('download'), t('remind.ics'));
  const sync = () => {
    const off = !reminderChoice(days, time.value);
    google.disabled = off;
    file.disabled = off;
  };
  let close = null;
  const done = (choice) => {
    save({ goals: { reminders: choice } });
    close?.();
  };
  google.addEventListener('click', () => {
    const choice = reminderChoice(days, time.value);
    const url = choice && googleCalendarUrl(choice, { now: new Date(), ...reminderTexts(globalThis.location?.href) });
    if (!url) return;
    globalThis.open?.(url, '_blank', 'noopener');   // inside the tap: a new tab, never a blocked pop-up
    done(choice);
  });
  file.addEventListener('click', () => {
    const choice = reminderChoice(days, time.value);
    const text = choice && icsText(choice, { now: new Date(), uid: eventUid(),
      ...reminderTexts(globalThis.location?.href) });
    if (!text) return;
    download(text, t('remind.file'), ICS_MIME);
    done(choice);
    ctx.ui.toast(t('remind.saved'));
  });
  time.addEventListener('input', sync);
  time.addEventListener('change', sync);
  sync();
  const notes = [h('p', { class: 'dq' }, icon('info'), h('span', null, t('remind.note')))];
  // a second event does not replace the first one: say so to a rider who already sent one
  if (saved.days.length) notes.push(h('p', { class: 'dq' }, icon('calendar'), h('span', null, t('remind.change'))));
  const content = h('div', { class: 'remind' },
    h('div', { class: 'field' }, h('span', { class: 'field__label', id: daysId }, t('remind.days')),
      h('div', { class: 'remind__days', role: 'group', 'aria-labelledby': daysId }, chips)),
    h('div', { class: 'field' }, h('label', { class: 'field__label', for: timeId }, t('remind.time')), time),
    h('div', null, notes));
  close = openSheet(content, { title: t('set.goals.reminders'), cls: 'sheet--remind', actions: [google, file] });
}

/** A UID for one .ics file: unique per file (a random UUID where the browser has one). */
function eventUid() {
  const id = globalThis.crypto?.randomUUID?.()
    ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  return `${id}@momentum`;
}

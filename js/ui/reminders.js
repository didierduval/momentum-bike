// Ride reminders (Settings › Goals, UX §5.7.2, §7.21, ARCHITECTURE §10 D17): the row value and the day names
// (pure, unit-tested) and the sheet: seven day chips and a time. Either calendar button saves the choice and hands
// the weekly event to Google Calendar (a new tab) or to any other calendar (an .ics download); clearing every day and
// closing the sheet turns the row back to Off. Momentum itself never notifies. The link and the file come from
// js/core/calendar.js; all copy lives in js/ui/strings.js (D10). D54: the same sheet sends the weigh-in reminder of
// the weight page (WEIGH_IN: settings.goals.weighIn, its own title, event and file name, no plans); 4.2: the Android app
// posts that one itself, with the switch of the trackers' pages (tracker-reminders.js phoneSwitches).

import { h, icon } from './dom.js';
import { t } from './strings.js';
import { DASH, DATE_LOCALE, EN_DASH } from '../core/format.js';
import { reminderTime, validateReminders } from '../core/settings.js';
import { ICS_MIME, WEEK_DAYS, appUrl, googleCalendarUrl, icsText, orderedDays } from '../core/calendar.js';
import { REMIND_TEXT_MAX, cleanRemindText } from '../core/screen-config.js';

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
 * What closing the sheet without a calendar button saves: when a choice was saved and the rider has cleared every
 * day, no day (Off, the saved time kept), so the row can say Off again; otherwise nothing (null). The calendar keeps
 * its event until the rider deletes it there (`remind.change`).
 * @param {{ days?: string[], time?: string }|null} saved settings.goals.reminders when the sheet opened
 * @param {Iterable<string>|null} days the days chosen in the sheet when it closes
 * @returns {{ days: string[], time: string } | null}
 */
export function reminderOffChoice(saved, days) {
  if (!orderedDays(saved?.days).length || orderedDays([...(days ?? [])]).length) return null;
  return validateReminders({ days: [], time: saved.time });
}

/**
 * The texts both calendars get (from strings.js), with the app's own address in the details. 3.15 (D58): the rider's
 * own words, when they wrote some, are the event's title and its alarm.
 * @param {string} href location.href
 * @param {unknown} [words] settings.goals.remindText
 * @returns {{ title: string, details: string, alarm: string, url: string }}
 */
export function reminderTexts(href, words = '') {
  const url = appUrl(href);
  const own = cleanRemindText(words);
  return { title: own || t('remind.event.title'), details: t('remind.event.details', { url }),
    alarm: own || t('remind.event.alarm'), url };
}

/** D54: the weigh-in reminder's texts (its event's title and alarm; the same details). */
export function weighInTexts(href) {
  const url = appUrl(href);
  return { title: t('wgt.remind.event'), details: t('remind.event.details', { url }), alarm: t('wgt.remind.alarm'), url };
}

/**
 * Which reminder a sheet sends: the ride (workout) reminders of Settings › Goals (1.0, with your plans), or D54's
 * weigh-in reminder of the weight page — its settings.goals key, title, lead, event texts and file name. `phone` (4.2): the
 * name the Android app keeps it by (js/ui/phone-reminders.js), and the lead that goes with it.
 */
export const RIDE_REMINDERS = Object.freeze({ key: 'reminders', title: 'set.goals.reminders', lead: 'rplan.lead',
  heading: 'rplan.weekly', texts: reminderTexts, file: 'remind.file', time: '18:00', plans: true });
export const WEIGH_IN = Object.freeze({ key: 'weighIn', title: 'wgt.remind.title', lead: 'wgt.remind.lead',
  heading: null, texts: weighInTexts, file: 'wgt.remind.file', time: '07:30', plans: false,
  phone: Object.freeze({ name: 'weigh-in', lead: 'wgt.remind.lead.app' }) });

/** Save `text` as a download (Blob + <a download>; the Android app saves it through its bridge, ARCHITECTURE §11.3). */
export function downloadFile(text, name, mime) {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = h('a', { href: url, download: name, hidden: true });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

// ---- the sheet ----------------------------------------------------------------------------------------------------

/**
 * Open the Ride reminders sheet (UX §5.7.2), prefilled with the saved choice. Either button hands the event to a
 * calendar in the same tap, saves the choice (the row then shows it) and closes the sheet; closing it any other way
 * with every day cleared saves Off (reminderOffChoice).
 * @param {{ settings: object, ui: { toast: Function } }} ctx
 * @param {{ openSheet: (content: any, opts: object) => Function, save: (patch: object) => any,
 *   download?: (text: string, name: string, mime: string) => void, switches?: Function }} deps the Settings view's helpers;
 *   switches: phoneSwitches (tracker-reminders.js), for a spec with `phone`
 * @param {typeof RIDE_REMINDERS} [spec] which reminder (D54: WEIGH_IN for the weight page's)
 */
export function openRemindersSheet(ctx, { openSheet, save, download = downloadFile, switches = null }, spec = RIDE_REMINDERS) {
  const saved = validateReminders(ctx.settings?.goals?.[spec.key], spec.time);   // never undefined days
  let kept = saved;   // what is saved now: while the app's switch is on, every change is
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
  // 3.15 (D58): the workout reminder's own words (the calendar event's and the phone's); empty = "Time to move"
  const wordsId = `remind-words-${idSeq}`;
  let ownWords = cleanRemindText(ctx.settings?.goals?.remindText);
  const words = spec.key === RIDE_REMINDERS.key ? h('input', { class: 'input', id: wordsId, type: 'text',
    value: ownWords, maxlength: String(REMIND_TEXT_MAX), placeholder: t('remind.event.alarm'), autocomplete: 'off',
    enterkeyhint: 'done' }) : null;
  const wordsNow = () => (words ? cleanRemindText(words.value) : ownWords);
  const saveWords = () => {
    const w = wordsNow();
    if (!words || w === ownWords) return;
    ownWords = w;
    save({ goals: { remindText: w } });
  };
  words?.addEventListener('change', saveWords);
  const google = h('button', { class: 'btn btn--primary btn--xl', type: 'button' }, icon('calendar'),
    t('remind.google'));
  const file = h('button', { class: 'btn btn--ghost', type: 'button' }, icon('download'), t('remind.ics'));
  // the Android app (ARCHITECTURE §11.7): this phone reminds you itself, even with Momentum closed — first there.
  // Workout reminders only: this is the app's one reminder without a name (the trackers' have theirs, 4.1).
  const phone = spec.key === RIDE_REMINDERS.key && ctx.phone?.canRemind?.() ? ctx.phone : null;
  const here = phone ? h('button', { class: 'btn btn--primary btn--xl', type: 'button' }, icon('clock'), t('remind.here')) : null;
  if (here) google.className = 'btn btn--ghost';
  // 4.2: one with a name (the weigh-in's) has the trackers' switch; off also clears the days, as its row then says Off
  const keep = (choice) => {
    kept = choice;
    save({ goals: { [spec.key]: choice } });
  };
  const byApp = spec.phone ? switches?.(ctx, [{ name: spec.phone.name, label: t('remind.here'),
    keep: (on) => keep((on && reminderChoice(days, time.value)) || { days: [], time: kept.time }) }], () => sync()) ?? null : null;
  const calendar = byApp && h('div', { class: 'trk-cal' }, google, file);
  if (byApp) google.className = 'btn btn--ghost';
  const sync = () => {
    const choice = reminderChoice(days, time.value);
    google.disabled = !choice;
    file.disabled = !choice;
    if (here) here.disabled = !choice;
    if (!byApp) return;
    byApp.allow(choice !== null);
    calendar.hidden = byApp.any();
    if (byApp.any() && choice && (choice.time !== kept.time || choice.days.join() !== kept.days.join())) keep(choice);
  };
  let close = null;
  let sent = false;
  const done = (choice) => {
    sent = true;
    const w = wordsNow();
    const changed = words && w !== ownWords;   // the words go with the choice, when they changed
    ownWords = w;
    save({ goals: { [spec.key]: choice, ...(changed ? { remindText: w } : {}) } });
    close?.();
  };
  // Esc, Back, the scrim or a drag: nothing goes to a calendar, but clearing every day turns the reminders off
  const onClose = () => {
    const off = sent ? null : reminderOffChoice(kept, days);
    if (off) save({ goals: { [spec.key]: off } });
    if (!sent) saveWords();   // words typed, then the sheet closed: they are kept for next time
  };
  google.addEventListener('click', () => {
    const choice = reminderChoice(days, time.value);
    const url = choice && googleCalendarUrl(choice, { now: new Date(),
      ...spec.texts(globalThis.location?.href, wordsNow()) });
    if (!url) return;
    globalThis.open?.(url, '_blank', 'noopener');   // inside the tap: a new tab, never a blocked pop-up
    done(choice);
  });
  file.addEventListener('click', () => {
    const choice = reminderChoice(days, time.value);
    const text = choice && icsText(choice, { now: new Date(), uid: eventUid(),
      ...spec.texts(globalThis.location?.href, wordsNow()) });
    if (!text) return;
    download(text, t(spec.file), ICS_MIME);
    done(choice);
    ctx.ui.toast(t('remind.saved'));
  });
  here?.addEventListener('click', () => {
    const choice = reminderChoice(days, time.value);
    if (!choice) return;
    const asked = phone.remindHere(choice);   // on before the save below moves the phone's reminders
    done(choice);
    asked.then((s) => ctx.ui.toast(s?.notify === false ? t('remind.here.blocked')
      : t('remind.here.done', { when: remindersValueText(choice) })));
  });
  time.addEventListener('input', sync);
  time.addEventListener('change', sync);
  sync();
  const line = (ic, key) => h('p', { class: 'dq' }, icon(ic), h('span', null, t(key)));
  const notes = byApp ? [] : [line('info', phone ? 'remind.note.app' : spec.phone ? 'trk.remind.calendar' : 'remind.note')];
  if (phone?.remindOn()) notes.push(line('clock', 'remind.here.on'));
  // a second event does not replace the first one: say so to a rider who already sent one
  if (saved.days.length) notes.push(line('calendar', 'remind.change'));
  if (byApp) calendar.append(...notes.splice(0));   // they are about the calendar, and go with its buttons
  // 2.9.0: your plans (My week too) — each opens its own calendar sheet, an event per entry (not for a weigh-in)
  const plans = spec.plans ? reminderPlans(ctx.library?.get?.()?.plans) : [];
  const plansId = `remind-plans-${idSeq}`;
  const planRows = plans.map((p) => h('button', { class: 'list-row', type: 'button', dataset: { fk: `remind-plan-${p.id}` },
    onClick: () => {
      close?.();
      import('./plan-calendar.js').then((m) => m.openPlanCalendar(ctx, p))
        .catch((err) => console.warn('[reminders] plan calendar not loaded', err));
    } }, icon('calendar', 'list-row__ic'),
  h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, p.name || t('myplan.untitled')),
    h('span', { class: 'list-row__sub' }, t('rplan.entries', { n: p.entries.length }))),
  icon('chevron-right', 'list-row__chev')));
  const content = h('div', { class: 'remind' },
    h('p', { class: 'sheet__lead' }, t(byApp ? spec.phone.lead : spec.lead)),
    spec.heading && h('h3', { class: 'overline' }, t(spec.heading)),
    h('div', { class: 'field' }, h('span', { class: 'field__label', id: daysId }, t('remind.days')),
      h('div', { class: 'remind__days', role: 'group', 'aria-labelledby': daysId }, chips)),
    h('div', { class: 'field' }, h('label', { class: 'field__label', for: timeId }, t('remind.time')), time),
    words && h('div', { class: 'field' }, h('label', { class: 'field__label', for: wordsId }, t('remind.words')), words),
    byApp ? [byApp.el, calendar] : h('div', null, notes),   // under the days, as it waits for one like the calendar's buttons
    spec.plans && h('section', { class: 'remind__plans', 'aria-labelledby': plansId },
      h('h3', { class: 'overline', id: plansId }, t('rplan.title')),
      planRows.length ? h('div', { class: 'list' }, planRows) : h('p', { class: 'field__hint' }, t('rplan.none'))));
  close = openSheet(content, { title: t(spec.title), cls: 'sheet--remind',
    ...(byApp ? {} : { actions: here ? [here, google, file] : [google, file] }), onClose });
}

/**
 * 2.9.0: the plans the Workout reminders sheet offers: the plans that are on, with at least one entry.
 * @param {unknown} plans kv 'library'.plans
 * @returns {object[]}
 */
export function reminderPlans(plans) {
  return (Array.isArray(plans) ? plans : []).filter((p) => p && typeof p.id === 'string' && !p.paused
    && Array.isArray(p.entries) && p.entries.length > 0);
}

/** A UID for one .ics file: unique per file (a random UUID where the browser has one). */
function eventUid() {
  const id = globalThis.crypto?.randomUUID?.()
    ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  return `${id}@momentum`;
}

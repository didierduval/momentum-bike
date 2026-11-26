// Ride reminders through the rider's calendar (UX §7.21, ARCHITECTURE §10 D17). A web app can't reliably wake itself
// up to notify, so Momentum hands one weekly event to the calendar: a Google Calendar "create event" link, or an
// iCalendar file (RFC 5545) for any other calendar app. Times are floating local times (no time zone anywhere), so
// the calendar keeps 18:00 at 18:00 wherever the phone is. Pure: no DOM, no clock; `now` and every text come from
// the caller (the copy lives in js/ui/strings.js).

import { OPTIONS, reminderTime } from './settings.js';

/** RFC 5545 BYDAY codes, Monday first: the order stored in settings, shown in the sheet and written into the rule. */
export const WEEK_DAYS = OPTIONS.reminderDays;

/** Length of the calendar event, in minutes. */
export const EVENT_MINUTES = 30;

/** Google Calendar's "create event" page; the template link adds its query to this. */
export const GOOGLE_RENDER_URL = 'https://calendar.google.com/calendar/render';

/** Media type of the .ics download. */
export const ICS_MIME = 'text/calendar;charset=utf-8';

const JS_DAY = Object.freeze({ SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 });   // Date#getDay()
const FOLD_OCTETS = 75;                                                                // RFC 5545 §3.1
const PRODID = '-//Momentum//Ride reminders//EN';

/**
 * The chosen days in Monday-first order, each once; anything that is not a BYDAY code is dropped.
 * @param {unknown} days
 * @returns {string[]}
 */
export function orderedDays(days) {
  const chosen = new Set(Array.isArray(days) ? days : []);
  return WEEK_DAYS.filter((d) => chosen.has(d));
}

/**
 * When the first reminder starts: the first chosen weekday at `time` that is still ahead of `now`, in local time.
 * Today counts until its time has come; after that the next chosen day, at the latest the same weekday next week.
 * @param {{ days?: string[], time?: string }|null} reminders settings.goals.reminders
 * @param {Date|number} now
 * @returns {{ year: number, month: number, day: number, hour: number, minute: number } | null} month 1–12; null
 *   without a day, a valid time or a valid `now`
 */
export function nextStart(reminders, now) {
  const want = new Set(orderedDays(reminders?.days).map((d) => JS_DAY[d]));
  const hm = parseTime(reminders?.time);
  const base = toDate(now);
  if (!want.size || !hm || !base) return null;
  for (let k = 0; k <= 7; k += 1) {
    const day = new Date(base.getFullYear(), base.getMonth(), base.getDate() + k);   // a local date: DST-safe
    if (!want.has(day.getDay())) continue;
    const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), hm.hour, hm.minute);
    if (at.getTime() > base.getTime()) {
      return { year: day.getFullYear(), month: day.getMonth() + 1, day: day.getDate(), hour: hm.hour,
        minute: hm.minute };
    }
  }
  return null;
}

/**
 * A floating local date-time as RFC 5545 and Google Calendar write it: 'YYYYMMDDTHHMMSS' (no 'Z', no time zone).
 * @param {{ year: number, month: number, day: number, hour?: number, minute?: number, second?: number }} t
 * @returns {string}
 */
export function floatingStamp(t) {
  return `${pad(t.year, 4)}${pad(t.month)}${pad(t.day)}T${pad(t.hour ?? 0)}${pad(t.minute ?? 0)}${pad(t.second ?? 0)}`;
}

/**
 * The same wall-clock time `minutes` later: plain calendar arithmetic, so no time zone and no DST shift
 * (23:45 + 30 min → 00:15 the next day).
 * @param {{ year: number, month: number, day: number, hour?: number, minute?: number }} t
 * @param {number} minutes
 * @returns {{ year: number, month: number, day: number, hour: number, minute: number }}
 */
export function addMinutes(t, minutes) {
  const d = new Date(Date.UTC(t.year, t.month - 1, t.day, t.hour ?? 0, (t.minute ?? 0) + minutes));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), hour: d.getUTCHours(),
    minute: d.getUTCMinutes() };
}

/**
 * UTC time stamp 'YYYYMMDDTHHMMSSZ': when the file was made (its DTSTAMP). Null for an invalid `now`.
 * @param {Date|number} now
 * @returns {string|null}
 */
export function utcStamp(now) {
  const d = toDate(now);
  if (!d) return null;
  return `${floatingStamp({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(),
    hour: d.getUTCHours(), minute: d.getUTCMinutes(), second: d.getUTCSeconds() })}Z`;
}

/**
 * The weekly rule both calendars get: 'FREQ=WEEKLY;BYDAY=MO,WE,FR' (days Monday first, no end). '' without a day.
 * @param {unknown} days
 * @returns {string}
 */
export function weeklyRule(days) {
  const list = orderedDays(days);
  return list.length ? `FREQ=WEEKLY;BYDAY=${list.join(',')}` : '';
}

/**
 * The reminder as one event: the first start, the end 30 minutes later and the weekly rule (floating times).
 * @param {{ days?: string[], time?: string }|null} reminders
 * @param {Date|number} now
 * @returns {{ start: string, end: string, rule: string } | null} null without a day or a valid time
 */
export function reminderEvent(reminders, now) {
  const start = nextStart(reminders, now);
  if (!start) return null;
  return { start: floatingStamp(start), end: floatingStamp(addMinutes(start, EVENT_MINUTES)),
    rule: weeklyRule(reminders.days) };
}

/**
 * Google Calendar "create event" link: action=TEMPLATE, text, dates (floating start/end, so Google uses the
 * calendar's own time zone: no ctz), recur (the RRULE) and details, every value percent-encoded.
 * @param {{ days?: string[], time?: string }|null} reminders
 * @param {{ now: Date|number, title: string, details: string }} event texts from strings.js
 * @returns {string|null} null without a day or a valid time
 */
export function googleCalendarUrl(reminders, { now, title, details } = {}) {
  const ev = reminderEvent(reminders, now);
  if (!ev) return null;
  const params = [['action', 'TEMPLATE'], ['text', title], ['dates', `${ev.start}/${ev.end}`],
    ['recur', `RRULE:${ev.rule}`], ['details', details]];
  return `${GOOGLE_RENDER_URL}?${params.map(([k, v]) => `${k}=${encodeURIComponent(String(v ?? ''))}`).join('&')}`;
}

/**
 * An RFC 5545 TEXT value (§3.3.11): backslash, semicolon and comma escaped, line breaks written as \n.
 * Colons stay as they are.
 * @param {unknown} value
 * @returns {string}
 */
export function escapeText(value) {
  return String(value ?? '').replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\r\n|\r|\n/g, '\\n');
}

/**
 * One content line folded at 75 octets of UTF-8 (RFC 5545 §3.1): every continuation starts with a space, which
 * counts towards its 75, and a character is never split across lines.
 * @param {string} line
 * @returns {string} the physical lines joined with CRLF + space
 */
export function foldLine(line) {
  const parts = [];
  let cur = '';
  let octets = 0;
  for (const ch of String(line)) {
    const n = utf8Octets(ch);
    if (octets + n > (parts.length ? FOLD_OCTETS - 1 : FOLD_OCTETS)) {
      parts.push(cur);
      cur = '';
      octets = 0;
    }
    cur += ch;
    octets += n;
  }
  parts.push(cur);
  return parts.join('\r\n ');
}

/**
 * The .ics file for any other calendar: one weekly VEVENT (UID, DTSTAMP, floating DTSTART / DTEND, the RRULE,
 * title, details and the app's address) with a display alarm at its start. CRLF line endings, folded lines,
 * escaped text.
 * @param {{ days?: string[], time?: string }|null} reminders
 * @param {{ now: Date|number, uid: string, title: string, details: string, alarm: string, url?: string }} event
 * @returns {string|null} null without a day, a valid time or a valid `now`
 */
export function icsText(reminders, { now, uid, title, details, alarm, url = '' } = {}) {
  const ev = reminderEvent(reminders, now);
  const stamp = utcStamp(now);
  if (!ev || !stamp) return null;
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', `PRODID:${PRODID}`, 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${escapeText(uid)}`, `DTSTAMP:${stamp}`, `DTSTART:${ev.start}`, `DTEND:${ev.end}`, `RRULE:${ev.rule}`,
    `SUMMARY:${escapeText(title)}`, `DESCRIPTION:${escapeText(details)}`, url ? `URL:${url}` : null,
    'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escapeText(alarm)}`, 'TRIGGER:PT0S', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR',
  ];
  return `${lines.filter((l) => l !== null).map(foldLine).join('\r\n')}\r\n`;
}

/**
 * The app's own address for the event: the folder of the page, without query, hash or credentials (no database
 * name, no route, nothing personal). '' when `href` is not a URL.
 * @param {string} href location.href
 * @returns {string}
 */
export function appUrl(href) {
  try {
    const u = new URL('./', href);
    u.username = '';
    u.password = '';
    return u.href;
  } catch {
    return '';
  }
}

// ---- internals --------------------------------------------------------------------------------------------------

function parseTime(time) {
  const hhmm = reminderTime(time);
  return hhmm ? { hour: Number(hhmm.slice(0, 2)), minute: Number(hhmm.slice(3)) } : null;
}

/** A valid Date for a Date or epoch ms, else null (null and strings never mean 1970). */
function toDate(now) {
  if (now instanceof Date) return Number.isFinite(now.getTime()) ? now : null;
  return typeof now === 'number' && Number.isFinite(now) ? new Date(now) : null;
}

function utf8Octets(ch) {
  const cp = ch.codePointAt(0);
  if (cp < 0x80) return 1;
  if (cp < 0x800) return 2;
  return cp < 0x10000 ? 3 : 4;
}

function pad(n, width = 2) {
  return String(n).padStart(width, '0');
}

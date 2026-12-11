// Unit tests for ride reminders through the calendar (UX §5.7.2, §7.21, ARCHITECTURE §10 D17): js/core/calendar.js
// (first start, weekly rule, the Google Calendar link, the .ics text with CRLF, 75-octet folding and RFC 5545
// escaping), the goals.reminders setting (validation, patch, backup round trip), js/ui/reminders.js (row value, day
// names, the sheet's choice, and the sheet itself on light DOM fakes: what each way out sends and saves) and the copy
// against UX_SPEC. Dates are built in local time, so any time zone works.
// Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  EVENT_MINUTES, GOOGLE_RENDER_URL, ICS_MIME, WEEK_DAYS, addMinutes, appUrl, escapeText, floatingStamp, foldLine,
  googleCalendarUrl, icsText, nextStart, orderedDays, reminderEvent, utcStamp, weeklyRule,
} from '../js/core/calendar.js';
import {
  DEFAULT_SETTINGS, OPTIONS, mergeSettings, patchSettings, reminderTime, validateReminders,
} from '../js/core/settings.js';
import { buildBackup, toBackupText } from '../js/data/export.js';
import { parseBackup } from '../js/data/db.js';
import { restoredSettings } from '../js/ui/views/settings.js';
import {
  openRemindersSheet, reminderChoice, reminderDays, reminderDaysText, reminderOffChoice, reminderTexts,
  reminderTimeText, remindersValueText,
} from '../js/ui/reminders.js';
import { STRINGS } from '../js/ui/strings.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const UX = read('docs/UX_SPEC.md');
const APP = 'https://example.org/momentum/';
const THU_19 = new Date(2026, 10, 26, 19, 0);          // Thursday 26 November 2026, 19:00 local time
const MWF = Object.freeze({ days: ['MO', 'WE', 'FR'], time: '18:00' });
const TEXTS = Object.freeze({ title: 'Time for Momentum', details: `Open Momentum: ${APP}`, alarm: 'Time to move' });
const OFF = Object.freeze({ days: [], time: '18:00' });
const octets = (s) => new TextEncoder().encode(s).length;
const unfold = (text) => text.replace(/\r\n[ \t]/g, '');
const when = (year, month, day, hour, minute) => ({ year, month, day, hour, minute });

// ---- the first start ---------------------------------------------------------------------------------------------

test('nextStart: later today, earlier today, the next chosen day and the wrap to next week', () => {
  const at = (days, time, now = THU_19) => nextStart({ days, time }, now);
  assert.deepEqual(at(['TH'], '20:00'), when(2026, 11, 26, 20, 0), 'later today');
  assert.deepEqual(at(['TH'], '19:01'), when(2026, 11, 26, 19, 1), 'a minute ahead is still today');
  assert.deepEqual(at(['TH'], '18:00'), when(2026, 12, 3, 18, 0), 'earlier today → the same day next week');
  assert.deepEqual(at(['TH'], '19:00'), when(2026, 12, 3, 19, 0), 'a time that has just come → next week');
  assert.deepEqual(at(['MO', 'WE', 'FR'], '18:00'), when(2026, 11, 27, 18, 0), 'Mon, Wed, Fri → Friday');
  assert.deepEqual(at(['TH', 'FR'], '18:00'), when(2026, 11, 27, 18, 0), 'today has passed → tomorrow');
  assert.deepEqual(at(['MO'], '07:30'), when(2026, 11, 30, 7, 30), 'over the weekend to Monday');
  assert.deepEqual(at(['WE'], '06:00'), when(2026, 12, 2, 6, 0), 'wraps into next week');
  assert.deepEqual(at(['FR'], '09:00', new Date(2026, 11, 31, 10, 0)), when(2027, 1, 1, 9, 0), 'into the new year');
  assert.deepEqual(at(['SU'], '00:00', new Date(2026, 10, 28, 23, 59)), when(2026, 11, 29, 0, 0), 'midnight');
  assert.deepEqual(at(['FR', 'MO', 'WE', 'FR', 'XX'], '18:00'), at(['MO', 'WE', 'FR'], '18:00'), 'order, repeats');
  assert.deepEqual(nextStart(MWF, THU_19.getTime()), when(2026, 11, 27, 18, 0), 'epoch ms works too');
  // a time the clock skips on that day (02:30 on the last Sunday of March in central Europe) stays as chosen:
  // the event is floating, so the calendar decides
  assert.deepEqual(at(['SU'], '02:30', new Date(2026, 2, 28, 12, 0)), when(2026, 3, 29, 2, 30));
  for (const bad of [null, {}, OFF, { days: ['MO'], time: '' }, { days: ['MO'], time: '24:00' },
    { days: 'MO', time: '18:00' }, { days: ['mo'], time: '18:00' }]) {
    assert.equal(nextStart(bad, THU_19), null, JSON.stringify(bad));
  }
  for (const badNow of [null, undefined, NaN, Infinity, '2026-11-26', new Date(NaN)]) {
    assert.equal(nextStart(MWF, badNow), null, String(badNow));
  }
});

test('floating stamps and plain calendar arithmetic: 30 minutes, across midnight, the year end and a leap day', () => {
  assert.equal(EVENT_MINUTES, 30);
  assert.equal(floatingStamp(when(2026, 11, 27, 18, 0)), '20261127T180000');
  assert.equal(floatingStamp({ year: 2026, month: 1, day: 5 }), '20260105T000000');
  assert.deepEqual(addMinutes(when(2026, 11, 27, 18, 0), 30), when(2026, 11, 27, 18, 30));
  assert.deepEqual(addMinutes(when(2026, 11, 27, 23, 45), 30), when(2026, 11, 28, 0, 15));
  assert.deepEqual(addMinutes(when(2026, 12, 31, 23, 50), 30), when(2027, 1, 1, 0, 20));
  assert.deepEqual(addMinutes(when(2028, 2, 28, 23, 30), 30), when(2028, 2, 29, 0, 0));
  assert.deepEqual(addMinutes(when(2026, 3, 29, 1, 45), 30), when(2026, 3, 29, 2, 15), 'no DST shift');
  assert.equal(utcStamp(Date.UTC(2026, 10, 26, 18, 5, 9)), '20261126T180509Z');
  assert.equal(utcStamp(THU_19), `${THU_19.toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`);
  assert.equal(utcStamp(null), null);
});

test('weeklyRule and reminderEvent: BYDAY Monday first, each day once, unknown codes dropped', () => {
  assert.deepEqual(WEEK_DAYS, ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU']);
  assert.equal(WEEK_DAYS, OPTIONS.reminderDays, 'one list: settings validation and the calendar agree');
  assert.equal(weeklyRule(['FR', 'MO', 'WE']), 'FREQ=WEEKLY;BYDAY=MO,WE,FR');
  assert.equal(weeklyRule(['SU', 'SA', 'SU', 'mo', 'XX', 3, null]), 'FREQ=WEEKLY;BYDAY=SA,SU');
  assert.equal(weeklyRule([...WEEK_DAYS].reverse()), 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR,SA,SU');
  assert.equal(weeklyRule([]), '');
  assert.equal(weeklyRule('MO'), '');
  assert.deepEqual(orderedDays(['SU', 'MO']), ['MO', 'SU']);
  assert.deepEqual(reminderEvent(MWF, THU_19),
    { start: '20261127T180000', end: '20261127T183000', rule: 'FREQ=WEEKLY;BYDAY=MO,WE,FR' });
  assert.deepEqual(reminderEvent({ days: ['TH'], time: '23:45' }, THU_19),
    { start: '20261126T234500', end: '20261127T001500', rule: 'FREQ=WEEKLY;BYDAY=TH' }, 'ends after midnight');
  assert.equal(reminderEvent(OFF, THU_19), null);
});

// ---- Google Calendar ---------------------------------------------------------------------------------------------

test('googleCalendarUrl: the event template link, every value percent-encoded, floating dates, no time zone', () => {
  const url = googleCalendarUrl(MWF, { now: THU_19, ...TEXTS });
  assert.equal(url, 'https://calendar.google.com/calendar/render?action=TEMPLATE&text=Time%20for%20Momentum'
    + '&dates=20261127T180000%2F20261127T183000&recur=RRULE%3AFREQ%3DWEEKLY%3BBYDAY%3DMO%2CWE%2CFR'
    + '&details=Open%20Momentum%3A%20https%3A%2F%2Fexample.org%2Fmomentum%2F');
  const u = new URL(url);
  assert.equal(`${u.origin}${u.pathname}`, GOOGLE_RENDER_URL);
  assert.deepEqual([...u.searchParams.keys()], ['action', 'text', 'dates', 'recur', 'details']);
  assert.equal(u.searchParams.get('action'), 'TEMPLATE');
  assert.equal(u.searchParams.get('text'), 'Time for Momentum');
  assert.equal(u.searchParams.get('dates'), '20261127T180000/20261127T183000');
  assert.equal(u.searchParams.get('recur'), 'RRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR');
  assert.equal(u.searchParams.get('details'), `Open Momentum: ${APP}`);
  assert.doesNotMatch(url, /ctz|Z%2F|Z&|\+/, 'no time zone, no Z, spaces as %20');
  // characters that mean something in a query survive the trip
  const odd = new URL(googleCalendarUrl(MWF, { now: THU_19, title: 'Sam & co: 100% #1?', details: 'a=b&c=d;e' }));
  assert.equal(odd.searchParams.get('text'), 'Sam & co: 100% #1?');
  assert.equal(odd.searchParams.get('details'), 'a=b&c=d;e');
  assert.equal(googleCalendarUrl({ days: ['TH'], time: '18:00' }, { now: THU_19, ...TEXTS })
    .match(/dates=([^&]+)/)[1], '20261203T180000%2F20261203T183000', 'the first start is next week');
  assert.equal(googleCalendarUrl(OFF, { now: THU_19, ...TEXTS }), null);
});

// ---- the .ics file -----------------------------------------------------------------------------------------------

test('icsText: one weekly VEVENT with an alarm at its start, floating times, CRLF line endings', () => {
  const ics = icsText(MWF, { now: THU_19, uid: 'sam-1@momentum', ...TEXTS, url: APP });
  assert.ok(ics.endsWith('\r\n'), 'the last line ends with CRLF too');
  assert.doesNotMatch(ics.replace(/\r\n/g, ''), /[\r\n]/, 'every line break is CRLF');
  assert.deepEqual(unfold(ics).split('\r\n').slice(0, -1), [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Momentum//Workout reminders//EN', 'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH', 'BEGIN:VEVENT', 'UID:sam-1@momentum', `DTSTAMP:${utcStamp(THU_19)}`,
    'DTSTART:20261127T180000', 'DTEND:20261127T183000', 'RRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR',
    'SUMMARY:Time for Momentum', `DESCRIPTION:Open Momentum: ${APP}`, `URL:${APP}`,
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Time to move', 'TRIGGER:PT0S', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR']);
  assert.match(utcStamp(THU_19), /^\d{8}T\d{6}Z$/);
  assert.doesNotMatch(ics, /TZID|TIMEZONE|DTSTART:\S*Z|DTEND:\S*Z/, 'floating: no time zone anywhere');
  for (const line of ics.split('\r\n')) assert.ok(octets(line) <= 75, line);
  assert.equal(ICS_MIME, 'text/calendar;charset=utf-8');
  assert.doesNotMatch(icsText(MWF, { now: THU_19, uid: 'x', ...TEXTS }), /^URL:/m, 'no address, no URL line');
  assert.equal(icsText(OFF, { now: THU_19, uid: 'x', ...TEXTS }), null);
  assert.equal(icsText(MWF, { now: null, uid: 'x', ...TEXTS }), null);
});

test('foldLine: at most 75 octets of UTF-8 per line, continuations start with a space, characters stay whole', () => {
  const a75 = 'A'.repeat(75);
  assert.equal(foldLine(a75), a75, 'exactly 75 octets: not folded');
  assert.equal(foldLine(`${a75}B`), `${a75}\r\n B`);
  const long = 'D'.repeat(200);
  assert.deepEqual(foldLine(long).split('\r\n').map((l) => l.length), [75, 75, 52], 'the space counts: 75 + 74 + 51');
  assert.equal(unfold(foldLine(long)), long);
  const accents = foldLine(`SUMMARY:${'é'.repeat(50)}`).split('\r\n');
  assert.equal(accents[0], `SUMMARY:${'é'.repeat(33)}`, '8 + 66 octets; one more é would make 76');
  const bikes = foldLine('🚴'.repeat(30)).split('\r\n');
  assert.deepEqual(bikes.map((l) => [...l.trimStart()].length), [18, 12], '4-octet characters are never split');
  for (const line of [...accents, ...bikes]) {
    assert.ok(octets(line) <= 75, line);
    assert.ok(line.isWellFormed(), 'no half surrogate pair');
  }
  assert.equal(unfold(accents.join('\r\n')), `SUMMARY:${'é'.repeat(50)}`);
  assert.equal(foldLine(''), '');
  // a long address in the file is folded and comes back whole
  const far = `https://example.org/${'momentum-'.repeat(12)}app/`;
  const ics = icsText(MWF, { now: THU_19, uid: 'x', ...TEXTS, details: `Open Momentum: ${far}`, url: far });
  for (const line of ics.split('\r\n')) assert.ok(octets(line) <= 75, line);
  assert.ok(unfold(ics).includes(`\r\nDESCRIPTION:Open Momentum: ${far}\r\n`));
  assert.ok(unfold(ics).includes(`\r\nURL:${far}\r\n`));
});

test('escapeText: backslash, semicolon, comma and line breaks are escaped (RFC 5545 TEXT); colons stay', () => {
  assert.equal(escapeText('a\\b;c,d\ne\r\nf\rg'), 'a\\\\b\\;c\\,d\\ne\\nf\\ng');
  assert.equal(escapeText('Open Momentum: https://example.org/a,b;c'), 'Open Momentum: https://example.org/a\\,b\\;c');
  assert.equal(escapeText(null), '');
  const ics = unfold(icsText(MWF, { now: THU_19, uid: 'x', title: 'Ride, then stretch; Sam\\', details: 'Line 1\nLine 2',
    alarm: 'Go, Sam' }));
  assert.ok(ics.includes('\r\nSUMMARY:Ride\\, then stretch\\; Sam\\\\\r\n'));
  assert.ok(ics.includes('\r\nDESCRIPTION:Line 1\\nLine 2\r\n'));
  assert.ok(ics.includes('\r\nDESCRIPTION:Go\\, Sam\r\n'));
});

test('appUrl and the event texts: the folder of the page, without query, hash or credentials', () => {
  assert.equal(appUrl('http://localhost:5183/?db=rem-1&nolock=1#/settings'), 'http://localhost:5183/');
  assert.equal(appUrl('https://example.org/momentum/index.html?v=1#/ride'), APP);
  assert.equal(appUrl('https://sam:secret@example.org/momentum/#/settings'), APP);
  assert.equal(appUrl('not a url'), '');
  assert.equal(appUrl(undefined), '');
  assert.deepEqual(reminderTexts(`${APP}?db=x#/settings`),
    { title: 'Time for Momentum', details: `Open Momentum: ${APP}`, alarm: 'Time to move', url: APP });
});

test('privacy: the link and the file carry only the event and the app address', () => {
  const settings = mergeSettings({ profile: { name: 'Sam' }, goals: { reminders: MWF } });
  const texts = reminderTexts('http://localhost:5183/?db=sam-test&nolock=1#/settings');
  const url = decodeURIComponent(googleCalendarUrl(settings.goals.reminders, { now: THU_19, ...texts }));
  const ics = icsText(settings.goals.reminders, { now: THU_19, uid: 'u@momentum', ...texts, url: texts.url });
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  for (const out of [url, ics]) {
    assert.doesNotMatch(out, /Sam|sam-test|nolock|db=|#\/|ctz|TZID|GMT/);
    assert.ok(!out.includes(zone), `no time zone (${zone})`);
  }
});

// ---- the setting -------------------------------------------------------------------------------------------------

test('goals.reminders: default, validation, patch and the backup round trip', () => {
  assert.deepEqual(DEFAULT_SETTINGS.goals.reminders, OFF);
  const v = (r) => mergeSettings({ goals: { reminders: r } }).goals.reminders;
  assert.deepEqual(v({ days: ['FR', 'MO', 'WE', 'MO'], time: '07:30' }), { days: ['MO', 'WE', 'FR'], time: '07:30' });
  assert.deepEqual(v({ days: ['mo', 'XX', 1, null, 'SU'], time: '7:05' }), { days: ['SU'], time: '07:05' });
  assert.deepEqual(v({ days: 'MO', time: '25:00' }), OFF);
  assert.deepEqual(v({ days: ['TU'], time: '18:00:59' }), { days: ['TU'], time: '18:00' });
  assert.deepEqual(v({ days: ['SA'], extra: 1 }), { days: ['SA'], time: '18:00' });
  assert.deepEqual(v(null), OFF);
  assert.deepEqual(v([]), OFF);
  assert.deepEqual(validateReminders(new Proxy({}, { get() { throw new Error('trap'); } })), OFF);
  for (const [input, want] of [['18:00', '18:00'], ['0:00', '00:00'], ['23:59', '23:59'], [' 06:15 ', '06:15'],
    ['18:00:00.000', '18:00'], ['24:00', null], ['12:60', null], ['1800', null], ['18:0', null], ['', null],
    [null, null], [1800, null]]) {
    assert.equal(reminderTime(input), want, String(input));
  }
  const base = mergeSettings({ goals: { weeklyMinutes: 200, reminders: MWF } });
  const next = patchSettings(base, { goals: { reminders: { days: ['TU'], time: '06:30' } } });
  // every other goal stays as it was (1.4 added goals.race)
  assert.deepEqual(next.goals, { ...base.goals, weeklyMinutes: 200, reminders: { days: ['TU'], time: '06:30' } });
  assert.deepEqual(patchSettings(next, { goals: { weeklyMinutes: 300 } }).goals.reminders,
    { days: ['TU'], time: '06:30' }, 'other goal changes keep the reminders');
  assert.deepEqual(patchSettings(next, { goals: { reminders: OFF } }).goals.reminders, OFF, 'days replace whole');
  const back = parseBackup(toBackupText(buildBackup({ settings: next, rides: [], exportedAt: 1_764_000_000_000 })));
  assert.deepEqual(back.settings.goals.reminders, { days: ['TU'], time: '06:30' });
  assert.deepEqual(restoredSettings(mergeSettings({}), back.settings).goals.reminders, { days: ['TU'], time: '06:30' });
});

// ---- Settings row and sheet --------------------------------------------------------------------------------------

test('the row value: Off, the days Monday first (three or more in a row as a range) and the clock time', () => {
  const gb = { clockLocale: 'en-GB' };
  assert.equal(remindersValueText(OFF), 'Off');
  assert.equal(remindersValueText(null), 'Off');
  assert.equal(remindersValueText(MWF, gb), 'Mon, Wed, Fri · 18:00');
  assert.equal(remindersValueText({ days: ['FR', 'TH', 'WE', 'TU', 'MO'], time: '07:30' }, gb), 'Mon–Fri · 07:30');
  assert.equal(remindersValueText({ days: WEEK_DAYS, time: '18:00' }, gb), 'Every day · 18:00');
  assert.match(remindersValueText(MWF, { clockLocale: 'en-US' }), /^Mon, Wed, Fri · 6:00\sPM$/u, '12-hour phones');
  assert.equal(reminderDaysText(['MO', 'TU']), 'Mon, Tue');
  assert.equal(reminderDaysText(['SA', 'SU']), 'Sat, Sun');
  assert.equal(reminderDaysText(['MO', 'TU', 'WE', 'FR', 'SA', 'SU']), 'Mon–Wed, Fri–Sun');
  assert.equal(reminderDaysText(['MO', 'TU', 'WE', 'SA', 'SU']), 'Mon–Wed, Sat, Sun');
  assert.equal(reminderDaysText(['SU', 'MO', 'TU']), 'Mon, Tue, Sun', 'the week starts on Monday');
  assert.equal(reminderDaysText([]), '');
  assert.equal(reminderTimeText('07:05', 'en-GB'), '07:05');
  assert.equal(reminderTimeText('nope', 'en-GB'), '--');
  assert.deepEqual(reminderDays().map((d) => `${d.code} ${d.short} ${d.long}`), ['MO Mon Monday', 'TU Tue Tuesday',
    'WE Wed Wednesday', 'TH Thu Thursday', 'FR Fri Friday', 'SA Sat Saturday', 'SU Sun Sunday']);
  for (const d of reminderDays()) assert.ok(d.long.startsWith(d.short), 'the accessible name holds the visible one');
});

test('the sheet saves and sends only a full choice: a day and a time (both buttons disabled before)', () => {
  assert.equal(reminderChoice(new Set(), '18:00'), null);
  assert.equal(reminderChoice(new Set(['MO']), ''), null);
  assert.equal(reminderChoice(['MO'], '7:5'), null);
  assert.equal(reminderChoice(null, '18:00'), null);
  assert.deepEqual(reminderChoice(new Set(['FR', 'MO']), '18:00'), { days: ['MO', 'FR'], time: '18:00' });
  assert.deepEqual(reminderChoice(['SU'], '06:30:00'), { days: ['SU'], time: '06:30' });
});

test('reminderOffChoice: clearing every day of a saved choice turns the reminders off; nothing else saves', () => {
  assert.deepEqual(reminderOffChoice(MWF, new Set()), OFF, 'every day cleared → Off');
  assert.deepEqual(reminderOffChoice({ days: ['TU'], time: '07:30' }, []), { days: [], time: '07:30' }, 'time kept');
  assert.deepEqual(reminderOffChoice({ days: ['TU'], time: 'nope' }, null), OFF, 'a bad saved time → 18:00');
  assert.equal(reminderOffChoice(MWF, new Set(['MO'])), null, 'a day left: the saved choice stays');
  assert.equal(reminderOffChoice(MWF, new Set(['TU', 'TH'])), null, 'other days, not sent: the saved choice stays');
  assert.equal(reminderOffChoice(OFF, new Set()), null, 'already off: nothing to save');
  assert.equal(reminderOffChoice(null, new Set()), null);
  assert.equal(reminderOffChoice(undefined, undefined), null);
});

// ---- the sheet on light DOM fakes: each way out (Google, .ics, Esc / Back / scrim) -------------------------------

class FakeEl {
  constructor(tag) {
    this.nodeType = 1;
    this.tagName = tag.toUpperCase();
    this.children = [];
    this.attrs = new Map();
    this.listeners = new Map();
    this.dataset = {};
    this.style = { setProperty() {} };
    this.disabled = false;
    this.value = '';
  }

  setAttribute(k, v) { this.attrs.set(k, String(v)); }

  getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null; }

  appendChild(c) {
    this.children.push(c);
    return c;
  }

  addEventListener(type, fn) { this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]); }

  get textContent() { return this.children.map((c) => c.textContent).join(''); }
}

const FAKE_DOCUMENT = Object.freeze({
  createElement: (tag) => new FakeEl(tag),
  createElementNS: (ns, tag) => new FakeEl(tag),
  createTextNode: (text) => ({ nodeType: 3, textContent: String(text) }),
});
const fire = (el, type) => { for (const fn of el.listeners.get(type) ?? []) fn({ type, target: el }); };
const tap = (el) => { if (!el.disabled) fire(el, 'click'); };   // as a browser does: a disabled button gets no click
const setTime = (input, v) => {
  input.value = v;
  fire(input, 'input');
};
const findAll = (el, pred, out = []) => {
  if (el?.nodeType !== 1) return out;
  if (pred(el)) out.push(el);
  for (const c of el.children) findAll(c, pred, out);
  return out;
};

/**
 * Run `fn` with a fake document, window.open and location; `fn(sheetFor)` opens the sheet with a saved choice and
 * gets its parts plus a log of what it saved, sent, downloaded, toasted and how it closed.
 */
function withSheetFakes(fn) {
  const keys = ['document', 'open', 'location'];
  const before = keys.map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]);
  const opened = [];
  Object.assign(globalThis, {
    document: FAKE_DOCUMENT,
    open: (...args) => {
      opened.push(args);
      return null;
    },
    location: { href: `${APP}?db=sam-test&nolock=1#/settings` },
  });
  const sheetFor = (reminders) => {
    const log = { saves: [], downloads: [], toasts: [], closes: [], opened };
    let sheet = null;
    const ctx = { settings: { goals: { reminders } }, ui: { toast: (msg) => log.toasts.push(msg) } };
    openRemindersSheet(ctx, {
      openSheet: (content, opts) => {
        let closed = false;
        const close = (reason = 'close') => {   // like the Settings view: every way out calls opts.onClose once
          if (closed) return;
          closed = true;
          log.closes.push(reason);
          opts.onClose?.(reason);
        };
        sheet = { content, opts, close };
        return close;
      },
      save: (patch) => { log.saves.push(patch); },
      download: (text, name, mime) => { log.downloads.push({ text, name, mime }); },
    });
    const [google, file] = sheet.opts.actions;
    return {
      ...sheet, log, google, file,
      chips: findAll(sheet.content, (e) => e.getAttribute('class') === 'chip'),
      time: findAll(sheet.content, (e) => e.tagName === 'INPUT')[0],
      notes: findAll(sheet.content, (e) => e.getAttribute('class') === 'dq').map((e) => e.textContent),
      pressed: () => findAll(sheet.content, (e) => e.getAttribute('class') === 'chip')
        .map((c) => c.getAttribute('aria-pressed')).join(),
    };
  };
  try {
    return fn(sheetFor, opened);
  } finally {
    for (const [k, d] of before) {
      if (d) Object.defineProperty(globalThis, k, d);
      else delete globalThis[k];
    }
  }
}

test('the sheet: a calendar button sends the event, saves the choice and closes; closing alone sends nothing', () => {
  withSheetFakes((sheetFor, opened) => {
    // first time: no day, 18:00, both buttons disabled, one note
    const a = sheetFor(OFF);
    assert.equal(a.opts.title, 'Workout reminders');
    assert.equal(a.opts.cls, 'sheet--remind');
    assert.equal(a.chips.length, 7);
    assert.equal(a.pressed(), 'false,false,false,false,false,false,false');
    assert.equal(a.time.value, '18:00');
    assert.deepEqual([a.google.disabled, a.file.disabled], [true, true]);
    assert.deepEqual(a.notes, [STRINGS['remind.note']]);
    tap(a.google);
    assert.equal(opened.length, 0, 'a disabled button sends nothing');
    for (const i of [0, 2, 4]) tap(a.chips[i]);
    assert.equal(a.pressed(), 'true,false,true,false,true,false,false');
    assert.deepEqual([a.google.disabled, a.file.disabled], [false, false]);
    setTime(a.time, '');
    assert.deepEqual([a.google.disabled, a.file.disabled], [true, true], 'no time: disabled again');
    setTime(a.time, '18:00');
    assert.deepEqual(a.log.saves, [], 'chips and the time save nothing on their own');
    tap(a.google);
    assert.equal(opened.length, 1);
    const [url, target, features] = opened[0];
    assert.deepEqual([target, features], ['_blank', 'noopener']);
    const u = new URL(url);
    assert.equal(u.searchParams.get('recur'), 'RRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR');
    assert.match(u.searchParams.get('dates'), /^\d{8}T180000\/\d{8}T183000$/);
    assert.equal(u.searchParams.get('details'), `Open Momentum: ${APP}`, 'the app address, without db or route');
    assert.deepEqual(a.log.saves, [{ goals: { reminders: { days: ['MO', 'WE', 'FR'], time: '18:00' } } }]);
    assert.deepEqual(a.log.closes, ['close'], 'the sheet closes, and its close saves nothing more');

    // saved Mon, Wed, Fri: prefilled with the change note; 07:30 as an .ics file
    const b = sheetFor(MWF);
    assert.equal(b.pressed(), 'true,false,true,false,true,false,false');
    assert.deepEqual(b.notes, [STRINGS['remind.note'], STRINGS['remind.change']]);
    setTime(b.time, '07:30');
    tap(b.file);
    assert.equal(b.log.downloads.length, 1);
    const { text, name, mime } = b.log.downloads[0];
    assert.deepEqual([name, mime], ['momentum-reminders.ics', 'text/calendar;charset=utf-8']);
    assert.match(unfold(text),
      /\r\nDTSTART:\d{8}T073000\r\nDTEND:\d{8}T080000\r\nRRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR\r\n/);
    assert.match(unfold(text), /\r\nUID:[0-9a-z-]+@momentum\r\n/);
    assert.ok(unfold(text).includes(`\r\nURL:${APP}\r\n`));
    assert.deepEqual(b.log.saves, [{ goals: { reminders: { days: ['MO', 'WE', 'FR'], time: '07:30' } } }]);
    assert.deepEqual(b.log.toasts, [STRINGS['remind.saved']]);
    assert.deepEqual(b.log.closes, ['close']);
    assert.equal(opened.length, 1, 'the .ics button opens no tab');

    // changes without a button, then Esc / Back / the scrim: nothing sent, nothing saved
    const c = sheetFor(MWF);
    tap(c.chips[1]);
    setTime(c.time, '20:15');
    c.close('escape');
    const d = sheetFor(OFF);
    tap(d.chips[6]);
    d.close('scrim');
    assert.deepEqual([...c.log.saves, ...d.log.saves], []);
    assert.equal(opened.length, 1);
    assert.equal([...b.log.downloads, ...c.log.downloads, ...d.log.downloads].length, 1);
  });
});

test('the sheet: clearing every day of a saved choice and closing turns the row back to Off', () => {
  withSheetFakes((sheetFor, opened) => {
    const s = sheetFor({ days: ['MO', 'WE', 'FR'], time: '07:30' });
    for (const i of [0, 2, 4]) tap(s.chips[i]);
    assert.equal(s.pressed(), 'false,false,false,false,false,false,false');
    assert.deepEqual([s.google.disabled, s.file.disabled], [true, true]);
    assert.deepEqual(s.log.saves, [], 'nothing saved while the sheet is open');
    s.close('back');
    assert.deepEqual(s.log.saves, [{ goals: { reminders: { days: [], time: '07:30' } } }]);
    assert.equal(remindersValueText(s.log.saves[0].goals.reminders), 'Off', 'the row says Off again');
    assert.equal(opened.length, 0, 'nothing goes to a calendar');
    // a day picked again before closing keeps the saved choice
    const again = sheetFor(MWF);
    for (const i of [0, 2, 4, 6]) tap(again.chips[i]);
    again.close('drag');
    assert.deepEqual(again.log.saves, []);
  });
});

// ---- copy and shell ----------------------------------------------------------------------------------------------

test('copy: the reminder strings match UX_SPEC §5.7 and §9.10 word for word', () => {
  const rows = UX.split('\n').filter((l) => /^\| `(remind\.|set\.goals\.reminders)/.test(l));
  let seen = 0;
  for (const row of rows) {
    const [keyCell, textCell] = row.slice(1, row.lastIndexOf('|')).split('|').map((c) => c.trim());
    const keys = [];
    for (const m of keyCell.matchAll(/`([^`]+)`/g)) {
      keys.push(m[1].startsWith('.') ? keys[keys.length - 1].replace(/\.[^.]+$/, '') + m[1] : m[1]);
    }
    const texts = textCell.split(' / ');
    assert.equal(texts.length, keys.length, row);
    keys.forEach((k, i) => {
      assert.equal(STRINGS[k], texts[i], k);
      seen += 1;
    });
  }
  assert.equal(seen, 15, 'every §9.10 reminder string, and 3.15\'s Reminder text (§9.65)');
  const note = "Your calendar sends the reminders. Momentum can't remind you by itself while it's closed.";
  assert.equal(STRINGS['remind.note'], note, 'the note exactly as asked for');
  assert.equal(STRINGS['remind.google'], 'Add to Google Calendar');
  assert.equal(STRINGS['remind.ics'], 'Other calendar (.ics file)');
  const s57 = UX.slice(UX.indexOf('\n### 5.7 Settings'), UX.indexOf('\n### 5.8 '));
  const title = STRINGS['set.goals.reminders'];
  assert.ok(s57.includes(`| | ${title} | sheet "${title}"`), '§5.7 row');
  assert.ok(s57.includes(`"${STRINGS['set.goals.reminders.help']}"`), '§5.7 help text');
  assert.match(s57, /\n#### 5\.7\.\d Workout reminders \(`\.sheet--remind`/);
  assert.match(UX, /\n### 7\.21 Workout reminders /);
  const used = [...read('js/ui/reminders.js').matchAll(/\bt\('([A-Za-z0-9_.]+)'/g)].map((m) => m[1]);
  assert.ok(used.length >= 12, `scanned ${used.length} keys`);
  for (const k of used) assert.equal(typeof STRINGS[k], 'string', k);
});

test('the new modules are in the service-worker precache', () => {
  const sw = read('sw.js');
  for (const f of ['./js/core/calendar.js', './js/ui/reminders.js']) assert.ok(sw.includes(`'${f}',`), f);
});

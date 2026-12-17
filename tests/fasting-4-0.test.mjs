// Fasting (4.0, docs/health/fasting.md): js/core/fasting.js and its settings — plans and windows, under 18, where the
// rider is now, overlaps, forgotten timers, the clock change, streaks — and the words, the reminders and the wiring.
// Every fast here is made up. The clock changes of 2026 in Paris: 29 March (02:00 → 03:00), 25 October (03:00 → 02:00).
process.env.TZ = 'Europe/Paris';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FASTING_DEFAULTS, FAST_DAYS, FAST_PLANS, validateFastingSettings } from '../js/core/fasting-settings.js';
import { checkFast, cleanFast, dueFast, endFastAt, fastDays, fastHours, fastPlan, fastStats, fastingNow, lastMealAt, nextFast,
  overlapOf, planHours, plannedDay, plannedFast, reachedGoal, runningFast, shiftClock, stagesFor, startsDayBefore,
  suggestPast } from '../js/core/fasting.js';
import { fastReminders, hoursClock, momentText, planIds, planName, problemOf, sentIsOld, spanText } from '../js/ui/fasting-sheets.js';
import { LIST_SHOWN, ringOf } from '../js/ui/views/fasting.js';
import tile from '../js/ui/tiles/fasting-tile.js';
import { googleCalendarUrl, icsEvents, reminderEvent } from '../js/core/calendar.js';
import { STRINGS as EN } from '../js/i18n/en.js';

const H = 3_600_000;
const at = (mo, d, h = 0, mi = 0) => new Date(2026, mo - 1, d, h, mi).getTime();
const S = (o = {}) => validateFastingSettings({ ...FASTING_DEFAULTS, noted: true, ...o });
const fast = (from, to, goalH = 16, id = `f${from}`) => cleanFast({ id, at: from, end: to, goalH });
/** The night before a day: 20:00 → 12:00, or shorter. */
const night = (mo, d, endH = 12, goalH = 16) => fast(at(mo, d - 1, 20), at(mo, d, endH), goalH);

test('settings: defaults, every field checked, an empty week becomes every day', () => {
  assert.deepEqual(validateFastingSettings(null), { plan: '14:10', ownHours: null, eatUntil: '20:00', days: [...FAST_DAYS], noted: false, sent: null });
  const s = validateFastingSettings({ plan: 'own', ownHours: 16.4, eatUntil: '21:30:00', days: ['FR', 'MO', 'XX', 'MO'], noted: true,
    sent: { fast: '21:30', eat: '14:00', days: ['MO'] } });
  assert.deepEqual(s, { plan: 'own', ownHours: 16.5, eatUntil: '21:30', days: ['MO', 'FR'], noted: true,
    sent: { fast: '21:30', eat: '14:00', days: ['MO'] } });
  assert.deepEqual(validateFastingSettings(s), s, 'stable');
  assert.equal(validateFastingSettings({ plan: 'own', ownHours: 24 }).plan, '14:10', 'a whole day is no plan');
  assert.equal(validateFastingSettings({ plan: 'own' }).plan, '14:10');
  assert.equal(validateFastingSettings({ eatUntil: '25:00' }).eatUntil, '20:00');
  assert.deepEqual(validateFastingSettings({ days: [] }).days, [...FAST_DAYS]);
  assert.equal(validateFastingSettings({ sent: { fast: 'x' } }).sent, null);
});

test('plans: hours without food and to eat, the window from its end, around midnight', () => {
  const win = (plan, o) => { const p = fastPlan(S({ plan, ...o })); return [p.hours, p.eat, p.from, p.until]; };
  assert.deepEqual(win('12:12'), [12, 12, '08:00', '20:00']);
  assert.deepEqual(win('13:11'), [13, 11, '09:00', '20:00']);
  assert.deepEqual(win('16:8'), [16, 8, '12:00', '20:00']);
  assert.deepEqual(win('20:4'), [20, 4, '16:00', '20:00']);
  assert.deepEqual(win('own', { ownHours: 16.5 }), [16.5, 7.5, '12:30', '20:00']);
  assert.deepEqual(win('16:8', { eatUntil: '02:00' }), [16, 8, '18:00', '02:00']);
  for (const p of FAST_PLANS) assert.equal(planHours(p) + Number(p.split(':')[1]), 24, p);
  assert.equal(planHours('nope'), null);
  assert.equal(shiftClock('23:45', 30), '00:15');
  assert.equal(shiftClock('00:15', -30), '23:45');
  assert.equal(startsDayBefore(fastPlan(S({ plan: '16:8' }))), true);
  assert.equal(startsDayBefore(fastPlan(S({ plan: '16:8', eatUntil: '00:00' }))), false, 'from midnight: the same day');
  assert.equal(startsDayBefore(fastPlan(S({ plan: '16:8', eatUntil: '02:00' }))), false);
});

test('under 18: only a night, whatever the settings or an older fast say', () => {
  assert.equal(fastPlan(S({ plan: '20:4' }), true).id, '12:12');
  assert.equal(fastPlan(S({ plan: 'own', ownHours: 23 }), true).hours, 12);
  assert.deepEqual(planIds(true), ['12:12']);
  assert.deepEqual(planIds(false), [...FAST_PLANS, 'own']);
  const st = fastingNow([fast(at(6, 1, 20), null, 16)], S({ plan: '16:8' }), { now: at(6, 2, 7), minor: true });
  assert.equal(st.goalH, 12);
  assert.equal(st.goalAt, at(6, 2, 8));
});

test('a fast: cleaned, its goal never over 24 h, its end after its start and within 72 h', () => {
  assert.deepEqual(cleanFast({ id: 'a', at: 1000, goalH: 16 }), { id: 'a', at: 1000, end: null, goalH: 16 });
  assert.equal(cleanFast({ id: 'a', at: 1000, goalH: 40 }).goalH, 24);
  assert.equal(cleanFast({ id: 'a', at: 1000, goalH: 2 }).goalH, 14);
  assert.equal(cleanFast({ id: 'a', at: 1000, end: 999 }), null);
  assert.equal(cleanFast({ id: 'a', at: 1000, end: 1000 + 73 * H }), null);
});

test('endFastAt (for the food tracker): the entry to put, or null when there is nothing to end', () => {
  const run = fast(at(6, 1, 20), null);
  assert.deepEqual(endFastAt(run, at(6, 2, 12)), { ...run, end: at(6, 2, 12) });
  assert.equal(cleanFast(endFastAt(run, at(6, 2, 12))).end, at(6, 2, 12), 'it passes the gate');
  assert.equal(endFastAt(run, at(6, 1, 20)), null);
  assert.equal(endFastAt(run, at(6, 1, 19)), null, 'a meal before the start');
  assert.equal(endFastAt(run, at(6, 5, 20)), null, 'more than 72 h');
  assert.equal(endFastAt(night(6, 2), at(6, 2, 13)), null, 'already ended');
  assert.equal(endFastAt(null, 5), null);
  assert.equal(endFastAt(run, null), null);
  assert.equal(endFastAt(run, at(6, 2, 9), true).goalH, 12, 'under 18 a longer goal is never noted');
  assert.equal(endFastAt(fast(at(6, 1, 20), null, 10), at(6, 2, 9), true).goalH, 10);
});

test('two timers (two phones): only the newest runs; the older one lasts until it, and the list asks for its end', () => {
  const older = fast(at(6, 1, 20), null);
  const done = night(6, 3);   // 2 June 20:00 → 3 June 12:00
  const now = at(6, 3, 18);
  assert.equal(runningFast([older, done]), null, 'ended since: nothing runs');
  assert.notEqual(fastingNow([older, done], S(), { now }).kind, 'forgotten');
  assert.equal(overlapOf([older, done], { at: at(6, 3, 13), end: at(6, 3, 17) }), null, 'it does not last for ever');
  assert.equal(overlapOf([older, done], { at: at(6, 2, 10), end: at(6, 2, 18) }), older);
  assert.equal(problemOf([older, done], { at: at(6, 2, 10), end: at(6, 2, 18) }, now, false)[0], 'fast.err.overlap', 'not "already running"');
});

test('overlaps: touching is fine, sharing time is not, a running fast has no end yet', () => {
  const a = night(6, 2);
  const list = [a];
  assert.equal(overlapOf(list, { at: at(6, 2, 12), end: at(6, 2, 18) }), null);
  assert.equal(overlapOf(list, { at: at(6, 2, 11), end: at(6, 2, 18) }), a);
  assert.equal(overlapOf(list, { at: at(6, 1, 10), end: at(6, 3, 10) }), a, 'around it');
  assert.equal(overlapOf(list, { id: a.id, at: at(6, 1, 19), end: at(6, 2, 12) }), null, 'itself');
  assert.equal(overlapOf(list, { at: at(6, 2, 11, 59) + 30_000, end: null }), null, 'the seconds a time field drops');
  const run = fast(at(6, 2, 20), null);
  assert.equal(overlapOf([a, run], { at: at(6, 2, 21), end: at(6, 2, 23) }), run);
  assert.equal(overlapOf([a, run], { at: at(6, 2, 14), end: at(6, 2, 16) }), null);
  const now = at(6, 3, 9);
  assert.equal(checkFast(list, { at: null, end: 5 }, now), 'when');
  assert.equal(checkFast(list, { at: at(6, 2, 20), end: now + H }, now), 'future');
  assert.equal(checkFast(list, { at: at(6, 2, 20), end: at(6, 2, 20) }, now), 'order');
  assert.equal(checkFast(list, { at: at(5, 30, 8), end: at(6, 3, 8) }, now), 'long');
  assert.equal(checkFast(list, { at: at(6, 2, 10), end: at(6, 2, 15) }, now), 'overlap');
  assert.equal(checkFast(list, { at: at(6, 2, 20), end: null }, now, true), null);
  assert.equal(checkFast([], { at: at(6, 1, 20), end: null }, now, true), 'long', 'a running one started over 36 h ago');
  assert.deepEqual(problemOf([a, run], { at: at(6, 2, 22), end: null }, now, true), ['fast.err.running', { when: momentText(run.at, now) }]);
  assert.equal(problemOf(list, { at: at(6, 2, 10), end: at(6, 2, 15) }, now, false)[0], 'fast.err.overlap');
});

test('since my last meal: the latest entry after every fast, of the last 36 h, with calories', () => {
  const food = [{ at: at(6, 1, 19, 30), n: { kcal: 600 } }, { at: at(6, 1, 21), n: { kcal: 2 } }, { at: at(6, 3, 12), n: { kcal: 300 } }];
  assert.equal(lastMealAt(food, [], at(6, 1, 22)), at(6, 1, 19, 30), 'a black coffee is no meal');
  assert.equal(lastMealAt(food, [], at(6, 3, 9)), null, 'too long ago');
  assert.equal(lastMealAt(food, [night(6, 2)], at(6, 2, 13)), null, 'before a fast that has ended');
  assert.equal(lastMealAt([], [], at(6, 1, 22)), null);
});

test('where the rider is: a fast runs, one is due, the window, no fast planned', () => {
  const s = S({ plan: '16:8' });
  const run = fast(at(6, 1, 20, 10), null);
  const st = fastingNow([run], s, { now: at(6, 2, 7, 10) });
  assert.equal(st.kind, 'fasting');
  assert.equal(st.hours, 11);
  assert.equal(st.goalAt, at(6, 2, 12, 10));
  const eat = fastingNow([night(6, 2)], s, { now: at(6, 2, 14) });
  assert.deepEqual([eat.kind, eat.start, eat.left, eat.share], ['eating', at(6, 2, 20), 6 * H, 0.25]);
  assert.equal(fastingNow([night(6, 2)], s, { now: at(6, 2, 22) }).kind, 'due');
  assert.equal(fastingNow([], s, { now: at(6, 2, 8) }).start, at(6, 1, 20), 'due since last night');
  assert.equal(fastingNow([night(6, 2, 9)], s, { now: at(6, 2, 10) }).kind, 'eating', 'a fast ended early is not due again');
  // Monday to Friday (1 June 2026 is a Monday): nothing is planned from Friday noon to Sunday evening
  const week = S({ plan: '16:8', days: ['MO', 'TU', 'WE', 'TH', 'FR'] });
  const sat = fastingNow([], week, { now: at(6, 6, 10) });
  assert.deepEqual([sat.kind, sat.start], ['free', at(6, 7, 20)]);
  assert.equal(fastingNow([], week, { now: at(6, 7, 10) }).kind, 'eating', 'Monday\'s fast starts on Sunday evening');
  assert.equal(plannedDay(week, '2026-06-06'), false);
  assert.equal(plannedDay(week, '2026-06-08'), true);
  assert.equal(nextFast(S({ plan: '16:8', days: ['MO'] }), fastPlan(s), at(6, 1, 9)).start, at(6, 7, 20), 'a week later');
  assert.equal(dueFast(week, fastPlan(s), at(6, 5, 22)), null);
});

test('a forgotten timer: more than 36 h asks when it ended', () => {
  const run = fast(at(6, 1, 20), null);
  assert.equal(fastingNow([run], S(), { now: at(6, 3, 8) }).kind, 'fasting');
  assert.equal(fastingNow([run], S(), { now: at(6, 3, 8, 1) }).kind, 'forgotten');
  assert.equal(runningFast([fast(at(5, 1, 20), null), run]), run, 'the latest of two timers (two phones)');
});

test('the clock change: real hours in the ring, clock times in the window', () => {
  const p = fastPlan(S({ plan: '16:8' }));
  const spring = plannedFast(p, '2026-03-29');
  assert.equal(spring.start, at(3, 28, 20));
  assert.equal(spring.end, at(3, 29, 12));
  assert.equal((spring.end - spring.start) / H, 15, 'that night is an hour shorter');
  assert.equal((plannedFast(p, '2026-10-25').end - plannedFast(p, '2026-10-25').start) / H, 17);
  const st = fastingNow([fast(at(3, 28, 20), null)], S({ plan: '16:8' }), { now: at(3, 29, 12) });
  assert.equal(st.hours, 15);
  assert.equal(st.goalAt, at(3, 29, 13), 'sixteen real hours end at 13:00');
  const days = fastDays([night(3, 29, 13), night(3, 28)], S(), at(3, 29, 20), 3);
  assert.deepEqual(days.map((d) => [d.key, d.hours]), [['2026-03-27', null], ['2026-03-28', 16], ['2026-03-29', 16]]);
});

test('the history: a fast belongs to the day it ends, the running one to today; a day keeps its longest', () => {
  const run = fast(at(6, 3, 20), null);
  const short = fast(at(6, 2, 14), at(6, 2, 18), 16);
  const days = fastDays([night(6, 2), short, run], S({ days: ['MO', 'TU', 'WE'] }), at(6, 3, 23), 4);
  assert.deepEqual(days.map((d) => [d.key, d.hours, d.met, d.planned]),
    [['2026-05-31', null, false, false], ['2026-06-01', null, false, true], ['2026-06-02', 16, true, true], ['2026-06-03', null, false, true]],
    'tonight\'s fast is tomorrow\'s');
  assert.deepEqual(fastDays([run], S(), at(6, 4, 1), 2).map((d) => d.hours), [null, 5]);
  assert.equal(fastDays([], S(), at(6, 3), 30).length, 30);
  assert.equal(reachedGoal(fast(at(6, 1, 20), at(6, 2, 12) - 40_000), 0), true, 'to the minute');
});

test('the numbers: streak, longest, average and goals of 30 days', () => {
  const s = S({ plan: '16:8' });
  const three = [night(6, 2), night(6, 3), night(6, 4, 13)];
  assert.equal(fastStats(three, s, at(6, 4, 15)).streak, 3);
  assert.equal(fastStats(three, s, at(6, 5, 9)).streak, 3, 'today is still open');
  assert.equal(fastStats(three, s, at(6, 6, 9)).streak, 0, 'yesterday was missed');
  assert.equal(fastStats([night(6, 1), night(6, 2, 8), night(6, 3)], s, at(6, 3, 15)).streak, 1, 'a short one breaks it');
  // Friday, then Monday: the weekend is not planned
  const week = S({ plan: '16:8', days: ['MO', 'TU', 'WE', 'TH', 'FR'] });
  assert.equal(fastStats([night(6, 5), night(6, 8)], week, at(6, 8, 15)).streak, 2);
  assert.equal(fastStats([night(6, 5), night(6, 8)], s, at(6, 8, 15)).streak, 1);
  const st = fastStats([night(4, 1, 18), night(6, 2), night(6, 3, 6)], s, at(6, 3, 15));
  assert.deepEqual([st.longest, st.average, st.n, st.met], [22, 13, 2, 1]);
  assert.deepEqual(fastStats([], s, at(6, 3)), { streak: 0, longest: null, average: null, n: 0, met: 0 });
  // across the clock change the days stay days
  assert.equal(fastStats([night(3, 28), night(3, 29, 13), night(3, 30)], s, at(3, 30, 15)).streak, 3);
});

test('add a past fast: starts from the latest planned night that is free', () => {
  const s = S({ plan: '16:8' });
  const p = fastPlan(s);
  assert.deepEqual(suggestPast([], s, p, at(6, 3, 15)), { at: at(6, 2, 20), end: at(6, 3, 12) });
  assert.deepEqual(suggestPast([night(6, 3)], s, p, at(6, 3, 15)), { at: at(6, 1, 20), end: at(6, 2, 12) });
  assert.deepEqual(suggestPast([], s, p, at(6, 3, 9)), { at: at(6, 1, 20), end: at(6, 2, 12) }, 'this one is not over');
});

test('what usually happens: never a stage beyond the goal, unless the fast is there', () => {
  const ids = (goal, h) => stagesFor(goal, h).map((x) => x.id);
  assert.deepEqual(ids(12, null), ['meal', 'stores']);
  assert.deepEqual(ids(16, 5), ['meal', 'stores', 'fat']);
  assert.deepEqual(ids(12, 19), ['meal', 'stores', 'fat', 'low']);
  assert.deepEqual(stagesFor(16, 12).map((x) => [x.past, x.now]), [[true, false], [true, false], [false, true]]);
  for (const x of stagesFor(24)) for (const k of [`fast.stage.${x.id}`, `fast.stage.${x.id}.text`]) assert.ok(EN[k], k);
  const said = Object.entries(EN).filter(([k]) => k.startsWith('fast.')).map(([, v]) => v).join(' ');
  assert.doesNotMatch(said, /autophag|detox|cleans|cancer|longer life|lose weight/i, 'no promise');
});

test('words: hours, moments, a fast\'s two ends', () => {
  assert.deepEqual([0, 13.67, 16, 9.999999, null].map(hoursClock), ['0:00', '13:40', '16:00', '9:59', '--']);
  assert.equal(hoursClock(1 / 60 * 41), '0:41', 'no minute lost to rounding');
  assert.equal(planName({ hours: 16.5, eat: 7.5 }), '16.5:7.5');
  const now = at(6, 2, 10);
  assert.match(momentText(at(6, 3, 12, 30), now), /^tomorrow, /);
  assert.match(momentText(at(6, 1, 20), now), /^yesterday, /);
  assert.doesNotMatch(momentText(at(6, 2, 20), now), /today/i);
  assert.match(spanText(night(6, 2), at(6, 2, 13)), / – /);
});

test('the ring: the time so far, then calmly past the goal; the window as a countdown', () => {
  const now = at(6, 2, 12, 52);
  const st = fastingNow([fast(at(6, 1, 20, 10), null)], S({ plan: '16:8' }), { now });
  const o = ringOf(st, now);
  assert.deepEqual([o.value, o.unit, o.line], ['16:42', 'of 16 h', 'Goal reached, +0:42']);
  const eat = ringOf(fastingNow([night(6, 2)], S({ plan: '16:8' }), { now: at(6, 2, 16, 40) }), at(6, 2, 16, 40));
  assert.equal(eat.value, '3:20');
  assert.equal(ringOf(fastingNow([], S({ days: ['MO'] }), { now: at(6, 3, 10) }), at(6, 3, 10)).unit, 'No fast planned');
  assert.ok(LIST_SHOWN > 0);
});

test('reminders: the fast on the evening before its day, the window on its day, with the app\'s links', () => {
  const s = S({ plan: '16:8', days: ['MO', 'TU'] });
  const p = fastPlan(s);
  const [start, eat] = fastReminders(s, p, 'https://example.org/app/index.html?x=1#/fasting');
  assert.deepEqual([start.days, start.time], [['MO', 'SU'], '20:00']);
  assert.deepEqual([eat.days, eat.time], [['MO', 'TU'], '12:00']);
  assert.match(start.details, /https:\/\/example\.org\/app\/#\/fasting\?start=1$/);
  assert.match(eat.details, /#\/fasting\?end=1$/);
  const now = new Date(at(6, 3, 9));
  assert.match(googleCalendarUrl(start, { now, title: start.title, details: start.details }), /dates=20260607T200000.*BYDAY%3DMO%2CSU/);
  const ics = icsEvents([start, eat].map((r, i) => ({ ...reminderEvent(r, now), uid: `u${i}`, title: r.title, details: r.details, alarm: r.alarm })), { now });
  assert.equal(ics.match(/BEGIN:VEVENT/g).length, 2);
  const late = S({ plan: '16:8', eatUntil: '02:00', days: ['MO'] });
  assert.deepEqual(fastReminders(late, fastPlan(late), 'https://example.org/')[0].days, ['MO'], 'after midnight: the same day');
  assert.equal(sentIsOld({ ...s, sent: { fast: '20:00', eat: '12:00', days: ['MO', 'TU'] } }, p), false);
  assert.equal(sentIsOld({ ...s, sent: { fast: '21:00', eat: '13:00', days: ['MO', 'TU'] } }, p), true);
  assert.equal(sentIsOld(s, p), false, 'nothing sent');
});

test('the Today tile: the plan, the running fast, End opens the sheet, Start puts a fast with the plan\'s goal', async (c) => {
  c.mock.timers.enable({ apis: ['Date'], now: at(6, 2, 20, 30) });   // 4.17.0: what Start does depends on the hour
  const entries = [];
  const went = [];
  const said = [];
  const ctx = { settings: { profile: {}, health: { fasting: S({ plan: '16:8', noted: false }) } },
    health: { fasts: { entries: () => entries, put: async (e) => { const x = cleanFast({ ...e, id: e.id ?? 'n1' }); entries.push(x); return x; } } },
    router: { go: (x) => went.push(x) }, ui: { toast: (m, o) => said.push([m, o]) } };
  const idle = tile.data(ctx, { now: Date.now() });
  assert.equal(idle.value, '16:8');
  idle.action.run();
  assert.deepEqual(went, ['#/fasting'], 'no plan chosen yet: the page first');
  ctx.settings.health.fasting = S({ plan: '16:8' });
  tile.data(ctx, { now: Date.now() }).action.run();
  await new Promise((r) => { setTimeout(r); });
  assert.equal(entries[0].goalH, 16);
  assert.ok(said[0][1].action.label, 'Undo');
  const run = tile.data(ctx, { now: entries[0].at + 4 * H });
  assert.deepEqual([run.value, run.sub, run.share, run.done], ['4:00', 'until 12:30', 0.25, false]);
  run.action.run();
  assert.equal(went.at(-1), '#/fasting?end=1');
  assert.equal(tile.data(ctx, { now: entries[0].at + 40 * H }).done, false, 'a forgotten timer is no goal');
});

test('wiring: precached, the stylesheet opens with its header, the page is documented', () => {
  const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
  const sw = read('sw.js');
  for (const f of ['js/core/fasting.js', 'js/core/fasting-settings.js', 'js/ui/fasting-sheets.js', 'js/ui/views/fasting.js', 'js/ui/tiles/fasting-tile.js']) {
    assert.ok(sw.includes(`'./${f}'`), f);
  }
  assert.match(read('docs/health/fasting.md'), /## .*[Ss]ources/);
  for (const id of ['12-12', '13-11', '14-10', '16-8', '18-6', '20-4', 'ownSub']) assert.ok(EN[`fast.plan.${id}`], id);
  assert.equal(fastHours({ at: 0, end: 2 * H }, 0), 2);
});

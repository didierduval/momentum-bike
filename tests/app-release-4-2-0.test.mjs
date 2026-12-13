// 4.2.0 (ARCHITECTURE §10 D65, UX §7.75): the Android app (1.5.0) also posts the weigh-in and the 3-month height reminder
// itself — when each rings, what makes it wait, when it is sent again; Chrome keeps the calendar. Invented data only; the
// rider and the app are tests/fakes/fake-phone.mjs. The newest release's pins: RELEASES[0], APP_VERSION, sw.js VERSION and
// the APK's number (move them on at the next release, as they moved here from app-release-4-1-0.test.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { at, fakeApp, phoneOf, rider } from './fakes/fake-phone.mjs';
import { phoneReminder } from '../js/ui/phone-reminders.js';
import { heightRemindText } from '../js/ui/height-sheets.js';
import { RIDE_REMINDERS, WEIGH_IN } from '../js/ui/reminders.js';
import { validateHeightSettings } from '../js/core/height-settings.js';
import { DEFAULT_SETTINGS } from '../js/core/settings.js';
import { RELEASES } from '../js/ui/release-log.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const NOW = at(14, 10);   // Monday 14 December 2026
const on = (y, m, d, h = 9, min = 0) => new Date(y, m - 1, d, h, min).getTime();

// ---- the weigh-in ------------------------------------------------------------------------------------------------------

test('the weigh-in: the weight page’s days and time, quiet until tomorrow after a weigh-in today; no day: stopped', async () => {
  const goals = { weighIn: { days: ['MO', 'TH'], time: '07:30' } };
  const ctx = await rider({ goals, weights: [{ id: 'a', at: at(13, 8), kg: 70 }] });
  const r = phoneReminder('weigh-in', ctx, { now: NOW });
  assert.deepEqual([r.name, r.title, r.text, r.channel, r.hash, r.at], ['weigh-in', 'Time to weigh in', '', 'Weight', '#/weight', null]);
  assert.deepEqual(r.slots, [{ time: '07:30', days: ['MO', 'TH'], until: null, quiet: 0 }], 'yesterday’s does not count');
  const quiet = () => phoneReminder('weigh-in', ctx, { now: NOW }).slots[0].quiet;
  await ctx.weights.update((rec) => { rec.entries.push({ id: 'b', at: at(14, 7), waistCm: 80 }); });
  assert.equal(quiet(), 0, 'a waist is no weigh-in');
  await ctx.weights.update((rec) => { rec.entries.push({ id: 'c', at: at(14, 7, 5), kg: 70.2 }); });
  assert.equal(quiet(), at(15, 0));
  assert.equal(phoneReminder('weigh-in', await rider(), { now: NOW }), null);
});

test('the weigh-in is sent again after a weigh-in and when its days move, and goes when they are cleared', async (t) => {
  const ctx = await rider({ goals: { weighIn: { days: ['MO'], time: '07:30' } } });
  const app = fakeApp(['weigh-in']);
  const later = await phoneOf(t, ctx, app, NOW);
  assert.deepEqual(app.puts().map((p) => [p.name, p.on, p.ask, p.slots[0].quiet]), [['weigh-in', true, false, 0]]);
  await ctx.weights.update((rec) => { rec.entries.push({ id: 'a', at: NOW, kg: 70 }); });
  await later();
  assert.equal(app.puts().at(-1).slots[0].quiet, at(15, 0));
  await ctx.saveSettings({ goals: { weighIn: { days: ['TU', 'FR'], time: '06:45' } } });
  await later();
  assert.deepEqual([app.puts().at(-1).slots[0].time, app.puts().at(-1).slots[0].days], ['06:45', ['TU', 'FR']]);
  await ctx.saveSettings({ goals: { weighIn: { days: [], time: '06:45' } } });
  await later();
  assert.deepEqual(app.puts().at(-1), { name: 'weigh-in', on: false }, 'Off on the weight page, here or on another device');
  assert.equal(app.puts().length, 4);
});

test('the weigh-in’s sheet: its name for the app, its own lead; the workouts’ reminder stays the one without a name', () => {
  assert.deepEqual(WEIGH_IN.phone, { name: 'weigh-in', lead: 'wgt.remind.lead.app' });
  assert.equal(RIDE_REMINDERS.phone, undefined);
  assert.match(read('js/ui/views/weight.js'), /switches: phoneSwitches \}, WEIGH_IN\)/);
  for (const src of ['js/ui/reminders.js', 'js/ui/height-sheets.js']) assert.ok(read(src).includes("'trk.remind.calendar'"), `${src}: Chrome says what the app can do`);
});

// ---- the height ----------------------------------------------------------------------------------------------------------

const REMIND = { height: { remind: { day: '2026-12-20', time: '09:30' } } };
const child = (id, birthDate) => ({ id, at: 1, name: `Name ${id}`, sex: 'f', birthDate });
const tall = (who, when, cm = 140) => ({ id: `${who}-${when}`, at: when, who, cm });
const nextOf = (ctx, now = NOW) => phoneReminder('height', ctx, { now })?.at;

test('the height: at its time on the first day, then every 3 months on that day; a shorter month’s last day', async () => {
  const ctx = await rider({ health: REMIND, logs: { people: [child('p1', '2016-05-04')] } });
  const r = phoneReminder('height', ctx, { now: NOW });
  assert.deepEqual([r.name, r.title, r.channel, r.hash, r.slots, r.at], ['height', EN['height.remind.alarm'], 'Height', '#/height', [], on(2026, 12, 20, 9, 30)]);
  assert.doesNotMatch(JSON.stringify(r), /Name/, 'a lock screen is read by others');
  assert.equal(nextOf(ctx, on(2026, 12, 20, 9, 30)), on(2027, 3, 20, 9, 30), 'the moment itself is over');
  assert.equal(nextOf(ctx, on(2028, 1, 1)), on(2028, 3, 20, 9, 30), 'years on, in the same rhythm');
  await ctx.save({ height: { remind: { day: '2026-12-31', time: '09:00' } } });
  assert.deepEqual([NOW, on(2027, 1, 1), on(2027, 4, 1)].map((now) => nextOf(ctx, now)),
    [on(2026, 12, 31), on(2027, 3, 31), on(2027, 6, 30)]);
  await ctx.save({ height: { remind: null } });
  assert.equal(phoneReminder('height', ctx, { now: NOW }), null);
});

test('the height waits for the next time when everyone who grows was measured in the month before it', async () => {
  const people = [child('p1', '2016-05-04'), child('p2', '2012-02-01'), child('old', '1990-01-01')];
  const first = on(2026, 12, 20, 9, 30);
  const ctx = await rider({ health: REMIND, profile: { birthDate: '1980-06-01', birthYear: 1980 }, logs: { people, heights: [tall('p1', at(1)), tall('me', at(2), 175)] } });
  assert.equal(nextOf(ctx), first, 'one of two children');
  await ctx.health.heights.put(tall('p2', on(2026, 11, 10), 150));
  assert.equal(nextOf(ctx), first, 'the other one 40 days before');
  await ctx.health.heights.put(tall('p2', at(13), 151));
  assert.equal(nextOf(ctx), on(2027, 3, 20, 9, 30), 'both: grown-ups are not waited for');
  const grown = await rider({ health: REMIND, profile: { birthDate: '1980-06-01', birthYear: 1980 }, logs: { heights: [tall('me', at(1), 175)] } });
  assert.equal(nextOf(grown), null, 'nobody grows: nothing rings, and it stays on');
  const unknown = await rider({ health: REMIND, logs: { heights: [tall('me', on(2026, 9, 1), 150)] } });
  assert.equal(nextOf(unknown), first, 'an age that is not known, with heights: as the page’s row');
});

test('the height is sent again at the start and after a measurement, not before its logs are read; the row says when', async (t) => {
  const ctx = await rider({ health: REMIND, unread: true, logs: { people: [child('p1', '2016-05-04')] } });
  const app = fakeApp(['height']);
  const later = await phoneOf(t, ctx, app, NOW);
  assert.deepEqual(app.puts(), [], 'an empty list would take it away');
  await ctx.health.load();
  await later();
  assert.deepEqual(app.puts().map((p) => [p.name, p.at]), [['height', on(2026, 12, 20, 9, 30)]]);
  assert.match(heightRemindText(ctx, NOW), /^On this phone: \D+20 Dec, \d+:30/);
  await ctx.health.heights.put(tall('p1', NOW));
  await later();
  assert.equal(app.puts().at(-1).at, on(2027, 3, 20, 9, 30));
  assert.match(heightRemindText(ctx, NOW), /2027/);
  await ctx.phone.reminders.set('height', false);
  assert.equal(heightRemindText(ctx, NOW), EN['height.remind.sub']);
  assert.equal(heightRemindText({ ...ctx, phone: null }, NOW), EN['height.remind.sub'], 'Chrome');
});

test('the height’s first day and time: real ones, else none', () => {
  const remind = (v) => validateHeightSettings({ remind: v }).remind;
  assert.deepEqual(remind({ day: '2028-02-29', time: '09:00', more: 1 }), { day: '2028-02-29', time: '09:00' });
  for (const bad of [null, 'x', {}, { day: '2027-02-29', time: '09:00' }, { day: '2027-13-01', time: '09:00' }, { day: '2027-03-01', time: '24:00' },
    { day: '2027-03-01' }, { time: '09:00' }, { day: 20270301, time: '09:00' }]) assert.equal(remind(bad), null, JSON.stringify(bad));
  assert.equal(DEFAULT_SETTINGS.health.height.remind, null);
});

// ---- the release ---------------------------------------------------------------------------------------------------------

test('4.2.0: the newest release, its line, and the app’s number', () => {
  assert.deepEqual(RELEASES[0], { v: '4.2.0', day: '2026-12-13', lines: 1 });
  assert.match(read('js/app.js'), /APP_VERSION = '4\.2\.0'/);
  assert.match(read('sw.js'), /const VERSION = '4\.2\.0'/);
  assert.match(read('android/app/build.gradle.kts'), /versionCode = 7\n\s+versionName = "1\.5\.0"/);
  for (const d of [EN, FR, DE]) {
    for (const row of ['wgt.remind.title', 'height.remind.title']) assert.ok(d['rel.r420.1'].includes(d[row]), 'the row by its own name');
    assert.equal(d['rel.r420.2'], undefined);
  }
});

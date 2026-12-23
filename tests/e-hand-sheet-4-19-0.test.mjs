// 4.19.0 "Add an activity by hand", the screens (UX §7.92, ARCHITECTURE §10 D84): the record its sheet makes and what a
// change rewrites (js/core/hand.js), the sheet with Save, Undo and Delete (js/ui/hand-sheet.js), how such a record reads
// (js/ui/hand-words.js, the Progress list, its page), where the sheet opens (the menu, the empty page, the calendar, the
// search), its texts in three languages and its two icons. Every value here is made up.
// Run: node --test tests/e-hand-sheet-4-19-0.test.mjs
process.env.TZ = 'Europe/Paris';
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { HAND_SPORTS, handSport, isHand } from '../js/core/activity.js';
import { joinOptions, joinPlan, sessionMenuRow } from '../js/core/combo.js';
import {
  HAND, handDayGiven, handFields, handFirstDay, handId, handMinutes, handPatch, handProblem, handRecord, handRewrite, handStart,
  handUndo, lastHand,
} from '../js/core/hand.js';
import { TOUR_PAGES } from '../js/core/tours.js';
import { DEFAULT_SETTINGS } from '../js/core/settings.js';
import { createDb, syncedRide } from '../js/data/db.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';
import { rideTotals } from '../js/ride/metrics.js';
import { addHand, changeHand, openHandSheet } from '../js/ui/hand-sheet.js';
import { HAND_ICON, handAboutLines, handChipWord, handIcon, handRowLine, handWord } from '../js/ui/hand-words.js';
import { RUN } from '../js/ui/search.js';
import { PLACES, findIn, searchIndex } from '../js/ui/search-index.js';
import {
  addsByHand, calendarCells, filterByType, historyType, listsByHand, monthCells, recordName, workoutRowModel,
} from '../js/ui/views/history.js';
import { strengthAboutLines, strengthBig3, strengthHeadLine, strengthName } from '../js/ui/views/strength-detail.js';
import { fakeDocument, fakeEvents, tick } from './fakes/fake-dom.mjs';
import { fakeIndexedDB } from './fakes/fake-idb.mjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const MIN = 60_000;
/** December 2026; "now" is Thursday 17 December, 18:42. */
const at = (d, h = 0, m = 0) => new Date(2026, 11, d, h, m).getTime();
const NOW = at(17, 18, 42);

/** An entry by hand as the sheet stores it. */
const hand = (id, start, min, sport, more = {}) => ({ id, kind: 'cardio', sport, source: 'hand', startedAt: start, endedAt: start + min * MIN,
  name: null, laps: [], summary: { movingSec: min * 60, elapsedSec: min * 60 }, ...more });
const lift = (id, start) => ({ id, kind: 'strength', schema: 3, startedAt: start, endedAt: start + 22 * MIN, source: 'timer', name: null, laps: [],
  summary: { movingSec: 1320, elapsedSec: 1320, workSec: 720, sets: 9, reps: 108, kcal: 118 },
  strength: { v: 1, workout: { id: 'st-full-body', exercises: [] }, sets: Array.from({ length: 9 }, () => ({ ex: 'squat', status: 'done', mode: 'reps', reps: 12 })) } });
const ride = (id, start) => ({ id, startedAt: start, endedAt: start + 40 * MIN, name: null, laps: [], source: 'bike',
  summary: { movingSec: 2400, elapsedSec: 2440, distanceM: 16800, avgPower: 150, kcal: 380 } });

// ---- the record (rule 2) ---------------------------------------------------------------------------------------------

test('the record of a new entry: its whole shape, the minutes as seconds, an id of the moment it is made', () => {
  const made = handRecord({ sport: 'football', minutes: 90, at: at(12, 16) }, { now: NOW });
  assert.deepEqual(made, { id: `h${NOW}`, kind: 'cardio', sport: 'football', source: 'hand', startedAt: at(12, 16), endedAt: at(12, 17, 30),
    name: null, laps: [], summary: { movingSec: 5400, elapsedSec: 5400 } });
  assert.equal(isHand(made), true);
  assert.equal(handSport(made), 'football');
  assert.equal(syncedRide(made), made, 'the store, a backup and the account take it as it is');
  for (const key of ['strength', 'sets', 'achievements', 'combo', 'plan', 'notes', 'rpe', 'device']) assert.equal(key in made, false, key);
  for (const key of ['kcal', 'avgHr', 'distanceM', 'trainingLoad']) assert.equal(key in made.summary, false, key);
  assert.deepEqual(HAND_SPORTS.map((sport) => handRecord({ sport, minutes: 30, at: at(1) }, { now: NOW })?.sport), [...HAND_SPORTS]);
});

test('the id comes from the moment of saving, never from the chosen day; a taken one counts on until it is free', () => {
  assert.equal(handId(NOW), `h${NOW}`);
  assert.equal(handId(NOW + 0.7), `h${NOW}`);
  const two = [hand(`h${NOW}`, at(3, 9), 30, 'run'), hand(`h${NOW + 1}`, at(3, 9), 30, 'run'), { id: `h${NOW + 3}` }];
  assert.equal(handId(NOW, two), `h${NOW + 2}`);
  const same = [handRecord({ sport: 'run', minutes: 30, at: at(3, 9) }, { now: NOW })];
  same.push(handRecord({ sport: 'run', minutes: 30, at: at(3, 9) }, { now: NOW, records: same }));
  assert.deepEqual(same.map((r) => r.id), [`h${NOW}`, `h${NOW + 1}`], 'two entries of the same day and time, saved in the same millisecond');
});

test('no record from what the sheet cannot give: another sport, minutes outside 5 to 600, half a minute, no start', () => {
  const ok = { sport: 'swim', minutes: 47, at: at(10, 7) };
  assert.equal(handRecord(ok, { now: NOW }).summary.movingSec, 47 * 60, '47 stays 47');
  for (const bad of [{ sport: 'tennis' }, { sport: null }, { minutes: 4 }, { minutes: 601 }, { minutes: 47.5 }, { minutes: '47' }, { at: null }, { at: NaN }]) {
    assert.equal(handRecord({ ...ok, ...bad }, { now: NOW }), null, JSON.stringify(bad));
  }
  assert.equal(handRecord(ok, { now: undefined }), null);
  assert.deepEqual([HAND.min, HAND.max, HAND.step, HAND.start, HAND.backDays], [5, 600, 5, 30, 31]);
  assert.deepEqual([5, 600].map((minutes) => handRecord({ ...ok, minutes }, { now: NOW }).summary.elapsedSec), [300, 36000]);
});

test('a change rewrites the sport, the start, the end and the two times: the id, the name, the notes and all else stay', () => {
  const stored = { ...hand('h7', at(12, 16), 90, 'football'), name: 'Five-a-side', notes: 'Won 4–2', updatedAt: 99, schema: 3,
    summary: { movingSec: 5400, elapsedSec: 5400, later: 'kept' } };
  const copy = structuredClone(stored);
  const patch = handPatch(stored, { sport: 'swim', minutes: 45, at: at(14, 7, 30) });
  assert.deepEqual(patch, { sport: 'swim', startedAt: at(14, 7, 30), endedAt: at(14, 8, 15), summary: { movingSec: 2700, elapsedSec: 2700, later: 'kept' } });
  assert.deepEqual(handRewrite(stored, { sport: 'swim', minutes: 45, at: at(14, 7, 30) }), { ...stored, ...patch });
  assert.deepEqual(stored, copy, 'the stored one is not touched');
  const next = handRewrite(stored, { sport: 'swim', minutes: 45, at: at(14, 7, 30) });
  assert.deepEqual([next.id, next.name, next.notes, next.updatedAt, next.schema, next.kind, next.source], ['h7', 'Five-a-side', 'Won 4–2', 99, 3, 'cardio', 'hand']);
  assert.equal(handPatch(lift('s1', at(3, 7)), { sport: 'swim', minutes: 45, at: at(14) }), null, 'only an entry by hand');
  assert.equal(handPatch(stored, { sport: 'swim', minutes: 3, at: at(14) }), null);
  // a sport a newer app wrote shows as "Other" and is kept while "Other" stays pressed
  const newer = hand('h8', at(2, 9), 30, 'padel');
  assert.equal(handFields(newer).sport, 'other');
  assert.equal(handPatch(newer, { sport: 'other', minutes: 40, at: at(2, 9) }).sport, 'padel');
  assert.equal(handPatch(newer, { sport: 'run', minutes: 40, at: at(2, 9) }).sport, 'run');
});

test('Undo of a change writes the four things back as they were, and keeps a name or a note given since', () => {
  const before = hand('h7', at(12, 16), 90, 'football');
  const since = { ...handRewrite(before, { sport: 'swim', minutes: 45, at: at(14, 7, 30) }), name: 'Pool', notes: 'Cold water' };
  const back = { ...since, ...handUndo(since, before) };
  assert.deepEqual(back, { ...before, name: 'Pool', notes: 'Cold water' });
  assert.equal(handUndo(since, lift('s1', at(3, 7))), null);
});

test('what the sheet shows of an entry, and "as the newest entry by hand was"', () => {
  assert.deepEqual(handFields(hand('h1', at(9, 18), 47, 'run')), { sport: 'run', minutes: 47, at: at(9, 18) });
  assert.equal(handFields(lift('s1', at(3, 7))), null);
  assert.deepEqual([handMinutes({ summary: { movingSec: 59 } }), handMinutes({ summary: { movingSec: 99999 } }), handMinutes({})], [5, 600, 30]);
  const list = [ride('r1', at(16, 18)), hand('h2', at(5, 10), 45, 'swim'), hand('h1', at(12, 16), 90, 'football'), lift('s1', at(15, 7)),
    hand('h3', at(1, 8), 20, 'walk')];
  assert.deepEqual(lastHand(list), { sport: 'football', minutes: 90 }, 'the one that started last, whenever it was typed in');
  assert.equal(lastHand([ride('r1', at(16, 18)), lift('s1', at(15, 7))]), null, 'the very first time');
  assert.equal(lastHand(null), null);
});

// ---- the start and what is refused (rule 3) ----------------------------------------------------------------------------

test('the start a new entry opens with: now less the minutes; for a day of the calendar that day, at the same time of day', () => {
  assert.equal(handStart({ now: NOW, minutes: 30 }), at(17, 18, 12));
  assert.equal(handStart({ now: NOW + 59_999, minutes: 45 }), at(17, 17, 57), 'a whole minute');
  assert.equal(handStart({ now: NOW, minutes: 30, day: at(8) }), at(8, 18, 12));
  assert.equal(handStart({ now: NOW, minutes: 30, day: at(8, 23, 59) }), at(8, 18, 12));
  assert.equal(handStart({ now: NOW, minutes: 30, day: at(17) }), at(17, 18, 12), 'today counts as no day');
  assert.equal(handStart({ now: at(17, 0, 10), minutes: 30, day: at(8) }), at(8, 23, 40), 'the time of day, also when it lay before midnight');
  assert.deepEqual([handDayGiven({ now: NOW, day: at(8) }), handDayGiven({ now: NOW, day: at(17, 3) }), handDayGiven({ now: NOW })], [true, false, false]);
});

test('refused, with the words to show: no sport, a start still to come, a day more than 31 days back, no day or time', () => {
  const ok = { sport: 'run', minutes: 30, at: at(17, 18, 12) };
  const why = (fields, o = {}) => handProblem({ ...ok, ...fields }, { now: NOW, ...o });
  assert.equal(why({}), null);
  assert.equal(why({ sport: null }), 'hand.pick');
  assert.equal(why({ sport: null, at: NOW + MIN }), 'hand.pick', 'from the top of the sheet');
  assert.equal(why({ at: NOW }), null, 'starting right now');
  assert.equal(why({ at: NOW + MIN }), 'hand.late', 'later today: the day alone would pass');
  assert.equal(why({ at: at(18, 9) }), 'hand.late');
  assert.equal(why({ at: NOW - 10 * MIN, minutes: 60 }), null, 'the end may lie after now');
  assert.equal(why({ at: null }), 'wgt.sheet.noDate');
  assert.equal(handFirstDay(NOW), new Date(2026, 10, 16).getTime());
  assert.equal(why({ at: new Date(2026, 10, 16, 0, 0).getTime() }), null, '31 days back, its first minute');
  assert.equal(why({ at: new Date(2026, 10, 15, 23, 59).getTime() }), 'hand.old');
  assert.equal(why({ at: new Date(2026, 10, 7, 10, 0).getTime() }), 'hand.old', '40 days back, typed into the field');
  // changing an older entry: its own day stays allowed, no other old day
  const own = new Date(2026, 9, 3, 16, 0).getTime();
  assert.equal(why({ at: new Date(2026, 9, 3, 8, 0).getTime() }, { own }), null);
  assert.equal(why({ at: new Date(2026, 9, 4, 8, 0).getTime() }, { own }), 'hand.old');
  assert.deepEqual([why({ minutes: 601 }), why({ minutes: 4 }), why({ minutes: 47.5 })], ['valid.high', 'valid.low', 'valid.low']);
});

// ---- the sheet (rules 3 and 5): a fake page, the real store ------------------------------------------------------------

/** An app at a moment: the real store on a fake IndexedDB, a fake page; `run(app)` with its sheets, toasts and events. */
async function onApp(c, { now = NOW, records = [] }, run) {
  const keep = Object.getOwnPropertyDescriptor(globalThis, 'document');
  globalThis.document = fakeDocument();
  c.mock.timers.enable({ apis: ['Date'], now });
  const db = createDb({ name: 'momentum-bike', indexedDB: fakeIndexedDB(), storage: null, now: () => Date.now() });
  for (const r of records) await db.rides.put(r);
  const app = { db, sheets: [], said: [], sent: [], went: [], at: { route: 'progress', id: null } };
  const events = fakeEvents();
  for (const type of ['ride-saved', 'ride-updated', 'ride-deleted']) events.on(type, (p) => app.sent.push([type, p]));
  app.ctx = { db, events, router: { get current() { return app.at; }, go: (hash, o) => app.went.push([hash, o]) },
    ui: { toast: (text, o = {}) => app.said.push({ text, ...o }),
      sheet: (el, o) => {
        const s = { el, ...o, open: true };
        app.sheets.push(s);
        return (reason) => { if (s.open) { s.open = false; o.onClose?.(reason); } };
      } } };
  app.sheet = () => app.sheets.at(-1);
  app.chip = (sport) => app.sheet().el.querySelector(`[data-fk="hand-${sport}"]`);
  app.pressed = () => HAND_SPORTS.filter((s) => app.chip(s).getAttribute('aria-pressed') === 'true');
  app.day = () => app.sheet().el.querySelector('input[type="date"]');
  app.time = () => app.sheet().el.querySelector('input[type="time"]');
  app.minutes = () => app.sheet().el.querySelector('.num-stepper__value').textContent;
  app.step = (dir) => app.sheet().el.querySelectorAll('.num-stepper__btn')[dir > 0 ? 1 : 0].click();
  app.type = (text) => {
    app.sheet().el.querySelector('.num-stepper__value').click();
    app.sheet().el.querySelector('input[type="text"]').value = text;
  };
  app.touch = (input, value) => { input.value = value; input.fire('input'); };
  app.message = () => app.sheet().el.querySelector('.field__error').textContent || null;
  /** Tap Save and wait for what it leads to: the sheet closed, a toast, or its message. */
  app.save = async () => {
    const [s, said] = [app.sheet(), app.said.length];
    s.actions[0].click();
    for (let i = 0; i < 200 && s.open && app.said.length === said && !app.message(); i += 1) await tick(5);
    await tick(5);
  };
  app.stored = async () => (await db.rides.list()).sort((a, b) => a.startedAt - b.startedAt);
  try {
    await run(app);
  } finally {
    c.mock.timers.reset();
    if (keep) Object.defineProperty(globalThis, 'document', keep);
    else delete globalThis.document;
  }
}

test('the first time: no sport is pressed and Save asks for one; then 47 typed minutes are stored as 47, started 47 minutes ago', async (c) => {
  await onApp(c, {}, async (app) => {
    await openHandSheet(app.ctx);
    const s = app.sheet();
    assert.equal(s.title, 'Add an activity');
    assert.match(s.el.textContent, /^For what you did without the app\.What it was/);
    assert.deepEqual(HAND_SPORTS.map((x) => app.chip(x).textContent), ['Ride', 'Walk', 'Run', 'Swim', 'Football', 'Strength', 'Other']);
    assert.deepEqual([app.pressed(), app.minutes(), app.day().value, app.time().value, s.actions.length], [[], '30min', '2026-12-17', '18:12', 1]);
    assert.deepEqual([app.day().getAttribute('min'), app.day().getAttribute('max')], ['2026-11-16', '2026-12-17']);
    assert.deepEqual([s.el.className, s.initialFocus === app.chip('ride')], ['hand-sheet', true], 'the focus on the first sport: no field, no keyboard');
    await app.save();
    assert.deepEqual([app.message(), s.open, app.said.length, app.sent.length, (await app.stored()).length], ['Choose what it was.', true, 0, 0, 0]);
    app.chip('football').click();
    assert.deepEqual([app.pressed(), app.message()], [['football'], null]);
    app.type('47');
    await app.save();
    assert.equal(s.open, false);
    assert.deepEqual(await app.stored(), [{ id: `h${NOW}`, kind: 'cardio', sport: 'football', source: 'hand', startedAt: at(17, 17, 55),
      endedAt: at(17, 18, 42), name: null, laps: [], summary: { movingSec: 2820, elapsedSec: 2820 } }]);
    assert.deepEqual(app.sent.map(([type, p]) => [type, p.id, p.kind, p.ride.sport]), [['ride-saved', `h${NOW}`, 'cardio', 'football']]);
    assert.deepEqual([app.said[0].text, app.said[0].icon, app.said[0].action.label, app.said.length], ['Football added', 'ball', 'Undo', 1]);
    assert.deepEqual(app.went, [], 'no summary page');
  });
});

test('the second time it starts as the last one was; Undo after adding deletes it again', async (c) => {
  await onApp(c, { records: [hand('h1', at(12, 16), 90, 'football'), hand('h2', at(5, 10), 45, 'swim'), lift('s1', at(16, 7))] }, async (app) => {
    await openHandSheet(app.ctx);
    assert.deepEqual([app.pressed(), app.minutes(), app.time().value], [['football'], '90min', '17:12']);
    assert.equal(app.sheet().initialFocus, app.chip('football'), 'the focus on the pressed sport');
    await app.save();
    assert.deepEqual((await app.stored()).map((r) => r.id), ['h2', 'h1', 's1', `h${NOW}`]);
    assert.equal(app.said[0].text, 'Football added');
    await app.said[0].action.onClick();
    assert.deepEqual((await app.stored()).map((r) => r.id), ['h2', 'h1', 's1']);
    assert.deepEqual(app.sent.map(([type, p]) => [type, p.id]), [['ride-saved', `h${NOW}`], ['ride-deleted', `h${NOW}`]]);
    assert.deepEqual(app.went, []);
    // the opener's list is taken when it has it at hand
    await openHandSheet(app.ctx, { records: [hand('h9', at(16, 9), 25, 'walk')] });
    assert.deepEqual([app.pressed(), app.minutes()], [['walk'], '25min']);
  });
});

test('Undo of an entry whose own page is open leaves that page', async (c) => {
  await onApp(c, {}, async (app) => {
    const made = await addHand(app.ctx, { sport: 'run', minutes: 30, at: at(17, 18) });
    app.at = { route: 'detail', id: made.id };
    await app.said[0].action.onClick();
    assert.deepEqual(app.went, [['#/history', { replace: true }]]);
  });
});

test('the start follows the minutes until the day or the time is touched; a day of the calendar is never moved', async (c) => {
  await onApp(c, {}, async (app) => {
    await openHandSheet(app.ctx);
    app.step(1);
    assert.deepEqual([app.minutes(), app.day().value, app.time().value], ['35min', '2026-12-17', '18:07']);
    app.type('47');
    app.sheet().el.querySelector('input[type="text"]').fire('blur');
    assert.deepEqual([app.minutes(), app.time().value], ['47min', '17:55']);
    app.step(1);
    assert.deepEqual([app.minutes(), app.time().value], ['50min', '17:52'], 'the buttons go on in fives');
    app.touch(app.time(), '10:00');
    app.step(1);
    assert.deepEqual([app.minutes(), app.day().value, app.time().value], ['55min', '2026-12-17', '10:00']);

    await openHandSheet(app.ctx, { day: at(8) });
    assert.deepEqual([app.day().value, app.time().value], ['2026-12-08', '18:12']);
    app.step(1);
    assert.deepEqual([app.minutes(), app.day().value, app.time().value], ['35min', '2026-12-08', '18:12']);
    app.chip('swim').click();
    await app.save();
    assert.deepEqual((await app.stored()).map((r) => [r.sport, r.startedAt, r.endedAt]), [['swim', at(8, 18, 12), at(8, 18, 47)]]);

    await openHandSheet(app.ctx, { day: at(17) });   // today's cell: as without a day
    app.step(-1);
    assert.deepEqual([app.minutes(), app.day().value, app.time().value], ['30min', '2026-12-17', '18:12']);
  });
});

test('refused in the sheet, nothing stored: a start later today, a day 40 days back typed in, an empty time, minutes past the end', async (c) => {
  await onApp(c, {}, async (app) => {
    await openHandSheet(app.ctx);
    app.chip('run').click();
    app.touch(app.time(), '19:30');
    const line = app.sheet().el.querySelector('.field__error');
    const shown = [];
    line.scrollIntoView = (how) => shown.push(how);
    await app.save();
    assert.equal(app.message(), 'That time is still to come: choose now or earlier.');
    assert.deepEqual(shown, [{ block: 'nearest' }], 'the message is brought into view: a sheet that scrolls would hide it under Save');
    app.touch(app.time(), '18:30');   // the end lies after now, the start does not
    app.touch(app.day(), '2026-11-07');
    assert.equal(app.message(), null, 'a change takes the message away');
    assert.equal(shown.length, 1, 'nothing to bring into view when the message goes');
    await app.save();
    assert.equal(app.message(), 'Choose a day in the last 31 days.');
    app.touch(app.day(), '2026-12-17');
    app.touch(app.time(), '');
    await app.save();
    assert.equal(app.message(), 'Choose a day and a time.');
    app.touch(app.time(), '18:30');
    app.type('784');
    await app.save();
    assert.deepEqual([app.minutes(), app.message()], ['600min', 'That looks high — check it?'], 'said, and not saved at once');
    assert.equal(shown.length, 4, 'each of the four messages was brought into view');
    assert.deepEqual([app.sheet().open, app.said.length, app.sent.length, (await app.stored()).length], [true, 0, 0, 0]);
    app.step(-1);
    app.type('60');
    await app.save();
    assert.deepEqual((await app.stored()).map((r) => [r.startedAt, r.endedAt]), [[at(17, 18, 30), at(17, 19, 30)]]);
    assert.equal(app.sheet().open, false);
  });
});

test('a typed number past the limits, then a sport or the time: its message goes, and the very next Save stores the limit', async (c) => {
  await onApp(c, {}, async (app) => {
    await openHandSheet(app.ctx);
    app.type('784');
    app.sheet().el.querySelector('input[type="text"]').fire('blur');
    assert.deepEqual([app.minutes(), app.message()], ['600min', 'That looks high — check it?']);
    app.chip('swim').click();
    assert.equal(app.message(), null, 'the sport takes the message away');
    await app.save();
    assert.deepEqual([app.sheet().open, app.said.map((s) => s.text), (await app.stored()).map((r) => [r.sport, r.summary.movingSec])],
      [false, ['Swim added'], [['swim', 36000]]], 'one Save, not a dead one first');

    await openHandSheet(app.ctx);
    app.type('2');
    app.sheet().el.querySelector('input[type="text"]').fire('blur');
    assert.deepEqual([app.minutes(), app.message()], ['5min', 'That looks low — check it?']);
    app.touch(app.time(), '07:00');
    assert.equal(app.message(), null, 'the time takes the message away');
    await app.save();
    assert.deepEqual([app.sheet().open, (await app.stored()).map((r) => [r.startedAt, r.summary.movingSec])],
      [false, [[at(17, 7), 300], [at(17, 8, 42), 36000]]]);
  });
});

test('changing: the sheet filled in, Delete beside Save; only the four things are rewritten; Undo puts them back', async (c) => {
  const old = { ...hand('h1', at(12, 16), 90, 'football'), name: 'Five-a-side', notes: 'Won 4–2', updatedAt: 7 };
  await onApp(c, { records: [old, lift('s1', at(16, 7))] }, async (app) => {
    const removed = [];
    await openHandSheet(app.ctx, { entry: old, remove: (r) => removed.push(r.id) });
    const s = app.sheet();
    assert.equal(s.title, 'Change the activity');
    assert.deepEqual([app.pressed(), app.minutes(), app.day().value, app.time().value], [['football'], '90min', '2026-12-12', '16:00']);
    assert.deepEqual(s.actions.map((b) => [b.textContent, b.dataset.fk]), [['Save', 'hand-save'], ['Delete', 'hand-delete']]);
    assert.deepEqual([s.el.className, s.initialFocus === app.chip('football')], ['hand-sheet hand-sheet--edit', true]);
    app.chip('swim').click();
    app.step(-1);
    assert.equal(app.time().value, '16:00', 'the minutes never move the start of an entry');
    app.touch(app.day(), '2026-12-14');
    app.touch(app.time(), '07:30');
    await app.save();
    const changed = { ...old, sport: 'swim', startedAt: at(14, 7, 30), endedAt: at(14, 8, 55), summary: { movingSec: 5100, elapsedSec: 5100 } };
    assert.deepEqual(await app.db.rides.get('h1'), changed);
    assert.deepEqual(app.sent.map(([type, p]) => [type, p.id, p.reason, p.ride.sport]), [['ride-updated', 'h1', 'hand', 'swim']]);
    assert.deepEqual([app.said[0].text, app.said[0].action.label, s.open], ['Activity changed', 'Undo', false]);
    await app.db.rides.update('h1', { notes: 'Won 4–2. Rain.' });   // typed on its page before Undo is tapped
    await app.said[0].action.onClick();
    await tick(25);
    assert.deepEqual(await app.db.rides.get('h1'), { ...old, notes: 'Won 4–2. Rain.' });
    assert.deepEqual(app.sent.map(([type, p]) => [type, p.reason]), [['ride-updated', 'hand'], ['ride-updated', 'hand']]);
    assert.deepEqual(removed, []);
    assert.deepEqual((await app.stored()).map((r) => r.id), ['h1', 's1']);
  });
});

test('Delete in the sheet is the opener\'s own; the sheet goes once its entry is deleted, and not before', async (c) => {
  const old = hand('h1', at(12, 16), 90, 'football');
  await onApp(c, { records: [old] }, async (app) => {
    const removed = [];
    await openHandSheet(app.ctx, { entry: old, remove: (r) => removed.push(r.id) });
    const s = app.sheet();
    s.actions[1].click();
    assert.deepEqual([removed, s.open], [['h1'], true], 'the opener asks first: the sheet waits under its question');
    app.ctx.events.emit('ride-deleted', { id: 'other' });
    assert.equal(s.open, true);
    app.ctx.events.emit('ride-updated', { id: 'h1', reason: 'sync' });
    assert.equal(s.open, true, 'an event that is not its end leaves the sheet as it is');
    app.ctx.events.emit('ride-deleted', { id: 'h1' });
    assert.equal(s.open, false);
    await openHandSheet(app.ctx, { entry: old });
    assert.equal(app.sheet().actions.length, 1, 'no Delete without the opener\'s');
    await openHandSheet(app.ctx, { entry: lift('s1', at(3, 7)), remove: () => {} });
    assert.deepEqual([app.sheet().title, app.sheet().actions.length], ['Add an activity', 1], 'only an entry by hand is changed here');
  });
});

test('a failed save says so with the app\'s words and leaves nothing half done', async (c) => {
  await onApp(c, { records: [hand('h1', at(12, 16), 90, 'football')] }, async (app) => {
    const put = app.db.rides.put;
    app.db.rides.put = async () => { throw new Error('disk full'); };
    c.mock.method(console, 'error', () => {});
    await openHandSheet(app.ctx);
    await app.save();
    assert.deepEqual([app.said[0].text, app.said[0].kind, app.sheet().open, app.sent.length], [EN['err.generic'], 'error', true, 0]);
    app.db.rides.put = put;
    assert.equal(await changeHand(app.ctx, hand('gone', at(3, 9), 30, 'run'), { sport: 'run', minutes: 40, at: at(3, 9) }), null);
    assert.deepEqual([app.said[1].text, app.said[1].kind, app.sent.length], [EN['err.generic'], 'error', 0]);
    assert.equal(await addHand(app.ctx, { sport: 'tennis', minutes: 40, at: at(3, 9) }), null);
    assert.deepEqual((await app.stored()).map((r) => r.id), ['h1']);
  });
});

// ---- how it reads (rule 6) -------------------------------------------------------------------------------------------

test('its name is the sport, until it is renamed: Ride, Walk, Run, Swim, Football, Strength, and Activity for other', () => {
  const names = HAND_SPORTS.map((sport) => recordName(hand('h1', at(12, 16), 45, sport)));
  assert.deepEqual(names, ['Ride', 'Walk', 'Run', 'Swim', 'Football', 'Strength', 'Activity']);
  assert.deepEqual(HAND_SPORTS.map((sport) => handChipWord(sport)), ['Ride', 'Walk', 'Run', 'Swim', 'Football', 'Strength', 'Other']);
  assert.equal(recordName(hand('h1', at(12, 16), 45, 'padel')), 'Activity');
  assert.equal(recordName(hand('h1', at(12, 16), 45, 'swim', { name: '  Lake   crossing ' })), 'Lake crossing');
  assert.equal(strengthName(hand('h1', at(12, 16), 45, 'football')), 'Football');
  assert.equal(strengthName({ id: 'x', kind: 'cardio', startedAt: at(2), summary: {} }), 'Activity', 'another kind stays "Activity"');
  assert.deepEqual([handWord(lift('s1', at(3, 7))), handIcon(ride('r1', at(3, 7))), handRowLine({}), handAboutLines(null)], [null, null, null, null]);
});

test('its row: the icon of its sport in the cardio colour, "16:00 · 45 min · by hand", no number on the right', () => {
  const m = workoutRowModel(hand('h1', at(12, 16), 45, 'swim'));
  assert.deepEqual([m.name, m.icon, m.fam, m.meta, m.kpi, m.sub, m.strength, m.kind], ['Swim', 'swim', 'cardio', '16:00 · 45 min · by hand', null, null, false, 'Activity']);
  assert.equal(workoutRowModel(hand('h2', at(12, 6, 5), 95, 'ride')).meta, '06:05 · 1 h 35 min · by hand');
  assert.deepEqual(HAND_SPORTS.map((sport) => workoutRowModel(hand('h1', at(12, 16), 45, sport)).icon), ['cycle', 'walk', 'run', 'swim', 'ball', 'dumbbell', 'activity']);
  // another timed activity keeps the clock (the caller's) and its line
  const other = workoutRowModel({ id: 'x', kind: 'cardio', startedAt: at(12, 16), summary: { movingSec: 2700 } });
  assert.deepEqual([other.icon, other.meta, other.fam], [null, '16:00 · 45:00', 'cardio']);
  const sprite = read('index.html');
  for (const name of Object.values(HAND_ICON)) assert.match(sprite, new RegExp(`<symbol id="i-${name}" viewBox="0 0 24 24">`), name);
  assert.match(sprite, /<!-- 4\.19\.0 [^>]*-->\n\s*<symbol id="i-swim" viewBox="0 0 24 24"><circle [^>]*r="2"\/><path d="[^"]+"\/><\/symbol>\n\s*<symbol id="i-ball" viewBox="0 0 24 24"><circle [^>]*\/><path d="[^"]+"\/><\/symbol>/);
});

test('its page: the day, the time span and the sport under the name; one TIME tile; two lines under About this data', () => {
  const swim = hand('h1', at(12, 18), 45, 'swim', { name: 'Lake crossing' });
  assert.equal(strengthHeadLine(swim, NOW), 'Sat 12 Dec · 18:00–18:45 · Swim');
  assert.equal(strengthHeadLine(hand('h1', at(12, 18), 45, 'other'), NOW), 'Sat 12 Dec · 18:00–18:45 · Activity');
  assert.deepEqual(strengthBig3(swim).map((x) => [x.key, x.value]), [['time', '45:00']]);
  assert.deepEqual(strengthBig3(hand('h2', at(12, 16), 90, 'football')).map((x) => x.value), ['1:30:00'], 'wider than a third of the card');
  assert.deepEqual(strengthAboutLines(swim), ['Added by hand: only its time counts.', 'Friends and Health Connect do not get it.']);
  assert.deepEqual(strengthAboutLines({ id: 'x', kind: 'cardio', startedAt: at(2), summary: {} }), [EN['str.newer']]);
  const page = read('js/ui/views/strength-detail.js');
  // the one tile takes the whole width: in a third of the card "1:30:00" ran over its column (tools/look/check.mjs)
  assert.match(page, /class: \['big3', items\.length === 2 && 'big3--two', items\.length === 1 && 'big3--one'\]/);
  assert.match(read('css/strength-log.css'), /\n\.big3--one \{ grid-template-columns: minmax\(0, 1fr\); \}\n/);
  assert.match(page, /isHand\(r\) \? null : friendsRow\(this\.ctx, r\)/, 'no Share with friends on its page');
  const menu = page.slice(page.indexOf('  openMenu() {'), page.indexOf('  openRename() {'));
  assert.match(menu, /isHand\(this\.record\) && \['edit', t\('hand\.change'\), \(\) => openHandSheet\(this\.ctx, \{ entry: this\.record,\n\s*openSheet: \(content, opts\) => this\.openSheet\(content, opts\), remove: \(\) => this\.deleteRecord\(\) \}\)/);
  assert.ok(menu.indexOf("t('hand.change')") < menu.indexOf("t('hist.row.sheet.rename')"), 'Change… stands first');
  assert.match(read('js/ui/views/detail.js'), /\(this\.isSummary && !isHand\(ride\) \? renderStrengthSummary : renderStrengthDetail\)/, 'never a summary page');
});

test('no "Add to a session…" for an entry by hand, and no other activity\'s sheet takes it in', () => {
  const h1 = hand('h1', at(12, 16), 45, 'swim');
  const [a, b] = [lift('s1', at(12, 15)), ride('r1', at(12, 17))];
  assert.deepEqual([sessionMenuRow(h1), sessionMenuRow(a), sessionMenuRow(b)], [null, 'add', 'add']);
  assert.deepEqual(joinOptions([h1, a, b], a).loose.map((r) => r.id), ['r1']);
  assert.deepEqual(joinPlan([h1, a, b], { ids: ['h1', 's1'], name: 'Saturday' }), []);
  assert.deepEqual(joinPlan([h1, a, b], { ids: ['h1', 's1', 'r1'], name: 'Saturday' }).map(([id]) => id), ['s1', 'r1']);
});

test('the filters: listed under All and Workouts; the month card never counts fewer than the rows of a month with one by hand', () => {
  const swim = hand('h1', at(12, 16), 45, 'swim');
  const all = [swim, lift('s1', at(15, 7)), ride('r1', at(16, 18))];
  assert.deepEqual(['all', 'workouts', 'rides', 'outdoor'].map((type) => filterByType(all, type).includes(swim)), [true, true, false, false]);
  assert.equal(historyType('workouts', [swim]), 'all', 'one kind only: no chips');
  const month = (list, type, opts) => monthCells(rideTotals(list, { from: at(1), to: at(32) }), type, opts).count;
  const only = { mixed: true, rides: false };
  assert.deepEqual(month([swim, hand('h2', at(8, 16), 60, 'football')], 'all', only), { value: '2', label: 'Activities' });
  assert.deepEqual(month([swim], 'workouts', { mixed: true, rides: true }), { value: '1', label: 'Activities' });
  // beside counted workouts: the card of a month that lists one by hand counts all it lists, not "2 WORKOUTS" above three rows
  const two = [lift('s1', at(15, 7)), lift('s2', at(9, 7))];
  const mixed = [swim, ...two];
  const byHand = (list) => ({ ...only, hand: listsByHand(list, at(1), at(32)) });
  assert.deepEqual(month(mixed, 'workouts', byHand(mixed)), { value: '3', label: 'Activities' });
  assert.deepEqual(month(mixed, 'all', byHand(mixed)), { value: '3', label: 'Activities' }, 'All, in a history without a ride');
  assert.deepEqual(month(two, 'workouts', byHand(two)), { value: '2', label: 'Workouts' }, 'workouts alone: as before');
  assert.deepEqual(month([], 'workouts', byHand([])), { value: '0', label: 'Workouts' }, 'an empty month: as before');
  assert.deepEqual([listsByHand(mixed, at(1), at(32)), listsByHand(two, at(1), at(32)), listsByHand([swim], at(1), at(12)),
    listsByHand([swim], at(13), at(32)), listsByHand(null, at(1), at(32))], [true, false, false, false, false], 'the month\'s own records only');
  assert.equal(monthCells(rideTotals(mixed, { from: at(1), to: at(32) }), 'workouts', byHand(mixed)).third, 'reps', 'no new cells');
  assert.match(read('js/ui/views/history.js'), /hand: listsByHand\(this\.list, m0, next\)/, 'the card asks for its own month');
  assert.deepEqual(month(all, 'all', { mixed: true, rides: true }), { value: '3', label: 'Activities' });
});

// ---- where it opens (rule 4) -----------------------------------------------------------------------------------------

test('the calendar: an empty day, today or one of the 31 days before, adds an activity for it; no other day does', () => {
  const list = [hand('h1', at(12, 16), 45, 'swim'), lift('s1', at(15, 7))];
  const days = (month, type = 'all') => calendarCells(month, list, NOW).filter((c) => addsByHand(c, type, NOW)).map((c) => c.day);
  const dec = Array.from({ length: 17 }, (_, i) => i + 1).filter((d) => d !== 12 && d !== 15);
  assert.deepEqual(days(at(1)), dec, 'December: not the 12th and the 15th (something is there), not the days to come');
  assert.deepEqual(days(at(1), 'workouts'), dec);
  assert.deepEqual(days(new Date(2026, 10, 1).getTime()), Array.from({ length: 15 }, (_, i) => i + 16), 'November: from the 16th on');
  assert.deepEqual(days(new Date(2026, 9, 1).getTime()), []);
  assert.deepEqual([days(at(1), 'rides'), days(at(1), 'outdoor')], [[], []], 'a filter that would not list the entry');
  const view = read('js/ui/views/history.js');
  assert.match(view, /if \(addsByHand\(c, this\.type, now\)\) \{[^\n]*\n\s*return h\('button', \{ class: cls, type: 'button', 'aria-label': t\('hand\.day', \{ day: dayLabel\(c\.ms, now\) \}\),\n\s*dataset: \{ add: c\.key, fk: `hand-day-\$\{c\.key\}` \}, onClick: \(\) => this\.openHand\(\{ day: c\.ms \}\) \}, String\(c\.day\)\);/);
});

test('Progress: "Add an activity" first in the menu, which is named More; a second button on the empty page; Change… in the hold menu', () => {
  const view = read('js/ui/views/history.js');
  const menu = view.slice(view.indexOf('  openMenu() {'), view.indexOf('  async prepareBackup() {'));
  assert.match(menu, /const add = item\('plus', 'hand\.add', \(\) => this\.openHand\(\)\);/);
  assert.match(menu, /add\.dataset\.fk = 'hand-add';\n\s*const list = h\('div', \{ class: 'list' \}, add, backupRow, item\('upload', 'hist\.restore'/);
  const build = view.slice(view.indexOf('  build() {'), view.indexOf('  async load('));
  assert.match(build, /class: 'icon-btn', type: 'button', 'aria-haspopup': 'dialog',\n\s*'aria-label': t\('wt\.menu'\), onClick: \(\) => this\.openMenu\(\),/);
  assert.doesNotMatch(build.slice(0, build.indexOf("this.icon('more')")), /dataset|fk/, 'the tour finds it as the button without a data-fk');
  assert.deepEqual([EN['wt.menu'], FR['wt.menu'], DE['wt.menu']], ['More', 'Plus', 'Mehr']);
  const backup = TOUR_PAGES.find((p) => p.id === 'progress').steps.find((s) => s.id === 'backup');
  assert.deepEqual(backup.at, ['.page__actions [aria-haspopup="dialog"]:not([data-fk])']);
  const empty = view.slice(view.indexOf('  emptyState(body, actions) {'), view.indexOf('  openHand('));
  assert.match(empty, /dataset: \{ fk: 'empty-train' \},[\s\S]*dataset: \{ fk: 'empty-hand' \},\n\s*onClick: \(\) => this\.openHand\(\) \}, this\.icon\('plus'\), t\('hand\.add'\)\)/);
  const open = view.slice(view.indexOf('  openHand('), view.indexOf('  monthCard() {'));
  assert.match(open, /openHandSheet\(this\.ctx, \{ entry, day, records: this\.rides, openSheet: \(content, opts\) => this\.sheet\(content, opts\),\n\s*remove: \(ride\) => this\.deleteRide\(ride\) \}\)/);
  const row = view.slice(view.indexOf('  openRowSheet(id) {'), view.indexOf('  async exportFile('));
  assert.match(row, /h\('div', \{ class: 'list' \},\n\s*isHand\(ride\) && item\('edit', 'hand\.change', \(\) => this\.openHand\(\{ entry: ride \}\)\),/);
  assert.doesNotMatch(view, /friendsRow/, 'the hold menu never had Share with friends');
});

/** The search of an app with something in every list. */
const index = searchIndex({ settings: { ...structuredClone(DEFAULT_SETTINGS), profile: { ...DEFAULT_SETTINGS.profile, birthYear: 1980 } },
  library: { get: () => ({}) } }, { records: [ride('r1', at(3, 18)), lift('s1', at(4, 7))], now: NOW });
const firstPlace = (query, list = index) => findIn(query, list).groups.find((g) => g.kind === 'place')?.items[0]?.id ?? null;

test('the search finds "Add an activity", also by swim, football, by hand and forgot, and opens the sheet from anywhere', async (c) => {
  const place = PLACES.find((p) => p.id === 'addActivity');
  assert.deepEqual([place.label, place.run, place.tab, place.icon, place.href], ['hand.add', 'addActivity', 'progress', 'plus', undefined]);
  const item = index.find((x) => x.id === 'place:addActivity');
  assert.deepEqual([item.name, item.path, item.run, item.hash], ['Add an activity', 'Progress', 'addActivity', '']);
  for (const query of ['add an activity', 'add activity', 'swim', 'swimming', 'football', 'soccer', 'by hand', 'forgot', 'forgot to record', 'manual entry', 'tennis']) {
    assert.equal(firstPlace(query), 'place:addActivity', query);
  }
  await onApp(c, { records: [hand('h1', at(12, 16), 90, 'football')] }, async (app) => {
    const close = await RUN.addActivity.open(app.ctx);
    assert.deepEqual([app.sheet().title, app.pressed(), typeof close], ['Add an activity', ['football'], 'function']);
  });
});

// ---- the texts (rule 11) ---------------------------------------------------------------------------------------------

/** Rule 11, word for word. French: U+00A0 before a colon; Health Connect as the dictionaries name it ("Santé Connect"). */
const TEXTS = [
  ['hand.add', 'Add an activity', 'Ajouter une activité', 'Aktivität hinzufügen'],
  ['hand.sub', 'For what you did without the app.', 'Pour ce que tu as fait sans l’appli.', 'Für das, was du ohne die App gemacht hast.'],
  ['hand.edit', 'Change the activity', 'Modifier l’activité', 'Aktivität ändern'],
  ['hand.what', 'What it was', 'Ce que c’était', 'Was es war'],
  ['hand.long', 'How long', 'Durée', 'Dauer'],
  ['hand.sport.swim', 'Swim', 'Natation', 'Schwimmen'],
  ['hand.sport.football', 'Football', 'Football', 'Fußball'],
  ['hand.sport.other', 'Other', 'Autre', 'Anderes'],
  ['hand.pick', 'Choose what it was.', 'Choisis ce que c’était.', 'Wähle, was es war.'],
  ['hand.late', 'That time is still to come: choose now or earlier.', 'Cette heure n’est pas encore passée\u00a0: choisis maintenant ou plus tôt.',
    'Diese Uhrzeit liegt noch vor dir: Wähle jetzt oder früher.'],
  ['hand.old', 'Choose a day in the last {n} days.', 'Choisis un jour parmi les {n} derniers.', 'Wähle einen Tag aus den letzten {n} Tagen.'],
  ['hand.added', '{name} added', 'Ajouté\u00a0: {name}', '{name} hinzugefügt'],
  ['hand.changed', 'Activity changed', 'Activité modifiée', 'Aktivität geändert'],
  ['hand.tag', 'by hand', 'à la main', 'von Hand'],
  ['hand.about.1', 'Added by hand: only its time counts.', 'Ajoutée à la main\u00a0: seule sa durée compte.', 'Von Hand hinzugefügt: Nur die Zeit zählt.'],
  ['hand.about.2', 'Friends and Health Connect do not get it.', 'Ni tes amis ni Santé Connect ne la reçoivent.', 'Freunde und Health Connect bekommen sie nicht.'],
  ['hand.day', '{day}: add an activity', '{day}\u00a0: ajouter une activité', '{day}: Aktivität hinzufügen'],
  ['hand.change', 'Change…', 'Modifier…', 'Ändern…'],
];

test('the texts, word for word in three languages, in one block of each dictionary, and in UX §7.92', () => {
  for (const [key, en, fr, de] of TEXTS) assert.deepEqual([EN[key], FR[key], DE[key]], [en, fr, de], key);
  const keys = TEXTS.map(([key]) => key);
  for (const [lang, dict] of [['en', EN], ['fr', FR], ['de', DE]]) {
    const all = Object.keys(dict);
    assert.deepEqual(all.filter((k) => k.startsWith('hand.')), keys, `${lang}: these keys and no other`);
    assert.deepEqual(all.slice(all.indexOf('hand.add'), all.indexOf('hand.add') + keys.length), keys, `${lang}: together`);
    const src = read(`js/i18n/${lang}.js`);
    assert.match(src, /\n {2}\/\/ ---- 4\.19\.0 an activity added by hand \([^)]*\) ----\n {2}'hand\.add': /, lang);
    assert.match(src, /\n {2}'hand\.change': '[^']+',\n {2}\/\/ ---- end 4\.19\.0 an activity added by hand ----\n\}\);\n$/, lang);
  }
  assert.deepEqual([FR['set.data.health'], DE['set.data.health'], EN['set.data.health']], ['Santé Connect', 'Health Connect', 'Health Connect']);
  // the words taken from what the app has
  assert.deepEqual(['out.sport.ride', 'out.sport.walk', 'out.sport.run', 'str.kind.strength', 'str.kind.other'].map((k) => [EN[k], FR[k], DE[k]]),
    [['Ride', 'Vélo', 'Radfahren'], ['Walk', 'Marche', 'Gehen'], ['Run', 'Course', 'Laufen'], ['Strength', 'Renfo', 'Kraft'], ['Activity', 'Activité', 'Aktivität']]);
  const spec = read('docs/UX_SPEC.md');
  const from = spec.indexOf('\n### 7.92 An activity added by hand (4.19.0, ARCHITECTURE §10 D84)\n');
  assert.ok(from > spec.indexOf('\n### 7.91 ') && from < spec.indexOf('\n## 8. Feedback events'), 'after §7.91, before §8');
  const section = spec.slice(from, spec.indexOf('\n## 8. Feedback events'));
  for (const [key, en, fr, de] of TEXTS) {
    assert.ok(section.includes(`| \`${key}\` | ${en} | ${fr} | ${de} |`), `§7.92 holds ${key}`);
  }
  const contract = read('docs/CONTRACT_CHANGES.md');
  assert.match(contract, /source: 'hand'/);
  assert.match(contract, /js\/core\/hand\.js/);
});

/** Runs in a process of its own, in the language asked for (it is fixed when the app loads). */
const IN_LANGUAGE = `
const [lang, root, now, start] = process.argv.slice(-4);
globalThis.document = {};
globalThis.location = { protocol: 'http:', hostname: 'localhost', search: '', hash: '' };
globalThis.localStorage = { getItem: (k) => (k === 'momentum.lang' ? lang : null), setItem() {} };
const load = (path) => import(new URL(path, root).href);
const { LANG } = await load('js/core/format.js');
const { HAND_SPORTS } = await load('js/core/activity.js');
const { DEFAULT_SETTINGS } = await load('js/core/settings.js');
const { handChipWord, handRowLine, handWord, handAboutLines } = await load('js/ui/hand-words.js');
const { t } = await load('js/ui/strings.js');
const { findIn, searchIndex } = await load('js/ui/search-index.js');
const { strengthHeadLine } = await load('js/ui/views/strength-detail.js');
const settings = structuredClone(DEFAULT_SETTINGS);
settings.profile = { ...settings.profile, birthYear: 1980 };
const index = searchIndex({ settings, library: { get: () => ({}) } }, { records: [], now: Number(now) });
const first = (query) => findIn(query, index).groups.find((g) => g.kind === 'place')?.items[0]?.id ?? null;
const rec = (sport) => ({ id: 'h1', kind: 'cardio', source: 'hand', sport, startedAt: Number(start), endedAt: Number(start) + 2700000, summary: { movingSec: 2700 } });
console.log(JSON.stringify({ lang: LANG, names: HAND_SPORTS.map((s) => handWord(rec(s))), chips: HAND_SPORTS.map(handChipWord), row: handRowLine(rec('swim')),
  head: strengthHeadLine(rec('swim'), Number(now)), about: handAboutLines(rec('swim')), added: t('hand.added', { name: handWord(rec('swim')) }),
  old: t('hand.old', { n: 31 }), day: t('hand.day', { day: 'x' }), found: JSON.parse(process.env.HAND_QUERIES).map(first) }));
`;

const SPOKEN = {
  fr: { names: ['Vélo', 'Marche', 'Course', 'Natation', 'Football', 'Renfo', 'Activité'], chips: ['Vélo', 'Marche', 'Course', 'Natation', 'Football', 'Renfo', 'Autre'],
    row: '16:00 · 45 min · à la main', head: 'sam. 12 déc. · 16:00–16:45 · Natation',
    about: ['Ajoutée à la main\u00a0: seule sa durée compte.', 'Ni tes amis ni Santé Connect ne la reçoivent.'], added: 'Ajouté\u00a0: Natation',
    old: 'Choisis un jour parmi les 31 derniers.', day: 'x\u00a0: ajouter une activité',
    queries: ['ajouter une activité', 'natation', 'piscine', 'football', 'à la main', 'oublié', 'saisie manuelle'] },
  de: { names: ['Radfahren', 'Gehen', 'Laufen', 'Schwimmen', 'Fußball', 'Kraft', 'Aktivität'], chips: ['Radfahren', 'Gehen', 'Laufen', 'Schwimmen', 'Fußball', 'Kraft', 'Anderes'],
    row: '16:00 · 45 min · von Hand', head: 'Sa., 12. Dez. · 16:00–16:45 · Schwimmen',
    about: ['Von Hand hinzugefügt: Nur die Zeit zählt.', 'Freunde und Health Connect bekommen sie nicht.'], added: 'Schwimmen hinzugefügt',
    old: 'Wähle einen Tag aus den letzten 31 Tagen.', day: 'x: Aktivität hinzufügen',
    queries: ['Aktivität hinzufügen', 'Schwimmen', 'Fußball', 'von Hand', 'vergessen', 'nachtragen', 'manuell'] },
};

for (const lang of ['fr', 'de']) {
  test(`${lang}: the names, the row, the page's lines and the toast in its words; the search finds the sheet by them`, () => {
    const { queries, ...want } = SPOKEN[lang];
    const root = new URL('../', import.meta.url).href;
    const out = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', IN_LANGUAGE, '--', lang, root, String(NOW), String(at(12, 16))],
      { cwd: fileURLToPath(new URL('../', import.meta.url)), env: { ...process.env, HAND_QUERIES: JSON.stringify(queries) }, encoding: 'utf8', maxBuffer: 1e7 }));
    const { found, ...got } = out;
    assert.deepEqual(got, { lang, ...want });
    assert.deepEqual(found, queries.map(() => 'place:addActivity'), queries.join(' · '));
  });
}

test('the sheet\'s styles: two rows of four sports that never scroll sideways, a small line under the title', () => {
  const css = read('css/strength-log.css');
  assert.match(css, /\.hand-chips \{ display: grid; grid-template-columns: repeat\(4, minmax\(0, auto\)\); gap: 8px 6px; \}/);
  assert.match(css, /\.hand-chips \.chip \{ flex-direction: column; [^}]*min-width: 0; height: 54px; [^}]*font-size: 12px;[^}]*\}/);
  assert.match(css, /\.hand-sheet__lead \{ margin: 0; font-size: 13px; line-height: 1\.35; color: var\(--c-text-2\); \}/);
  // changing: Delete stands under Save, the rest closes up so that the sheet still shows whole on the 320 x 648 px phone
  assert.match(css, /\.hand-sheet--edit \{ gap: 8px; \}\n\.hand-sheet--edit \.hand-chips \.chip \{ height: 50px; \}/);
  const sheet = read('js/ui/hand-sheet.js');
  assert.match(sheet, /h\('div', \{ class: 'hand-chips', role: 'group', 'aria-labelledby': ids\.what \}, chips\)/);
  const code = sheet.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
  assert.doesNotMatch(code, /formGuard|leaveGuard|celebrat|askPersistence|achievements|router\.go\('#\/ride/, 'a plain sheet: no form guard, no summary page, no celebration, no question');
});

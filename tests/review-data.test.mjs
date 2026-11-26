// Review fixes in the data layer (run: node --test tests/review-data.test.mjs).
// lifecycle-4: a restored ride dated at or past the end of the Date range used to pass the backup check, then throw in
// the History list (its week label, its weekday), so not one ride row rendered. Time zone pinned to Berlin (set before
// any date maths) so the weeks near the end of the Date range are the same on every machine.
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.TZ = 'Europe/Berlin';
const { DbError, RIDE_TIME_MAX, parseBackup, validateBackup } = await import('../js/data/db.js');
const F = await import('../js/core/format.js');
const { isoWeekStart } = await import('../js/ride/metrics.js');
const H = await import('../js/ui/views/history.js');

const DAY = 864e5;
const DATE_MAX = 8.64e15;   // the last time a Date can hold
const NOW = new Date(2026, 10, 26, 9, 30).getTime();

const ride = (id, startedAt, extra = {}) => ({
  id, startedAt, name: `Ride ${id}`, source: 'bike', summary: { movingSec: 1800, distanceM: 12000 }, laps: [], schema: 2,
  ...extra,
});
const backup = (rides) => ({ app: 'momentum', schema: 2, exportedAt: NOW, settings: null, rides, streams: {} });
const restore = (rides) => parseBackup(JSON.stringify(backup(rides)));   // through JSON, like a real file

test('lifecycle-4: rides starting on or after 1 Jan 2200 UTC are dropped and counted invalid', () => {
  assert.equal(RIDE_TIME_MAX, Date.UTC(2200, 0, 1));
  const bad = [RIDE_TIME_MAX, RIDE_TIME_MAX + 1, DATE_MAX - 3 * DAY, DATE_MAX, DATE_MAX + 1, 1e20, 1e300, Number.MAX_VALUE];
  // a clock that was behind or ahead must not lose rides: 1970, 1999, next year and the last ms before 2200 all restore
  const good = [1000, Date.UTC(1999, 11, 31), NOW, NOW + 400 * DAY, RIDE_TIME_MAX - 1];
  const b = restore([...bad.map((t, i) => ride(`bad${i}`, t)), ...good.map((t, i) => ride(`ok${i}`, t))]);
  assert.deepEqual(b.rides.map((r) => r.id), good.map((_, i) => `ok${i}`));
  assert.deepEqual(b.rides.map((r) => r.startedAt), good);
  assert.equal(b.invalid, bad.length);
});

test('lifecycle-4: a backup whose only ride is out of range is not a backup (nothing to restore)', () => {
  for (const t of [DATE_MAX, 1e300]) {
    assert.throws(() => restore([ride('x', t)]),
      (err) => err instanceof DbError && err.code === 'not-a-backup' && err.reason === 'rides');
  }
});

test('lifecycle-4: an unusable endedAt becomes null and the ride is kept; a usable one is untouched', () => {
  const junk = ['yesterday', '2026-11-26T10:00:00Z', {}, [], true, NOW - 1, -5, RIDE_TIME_MAX, DATE_MAX, 1e300];
  const fine = [
    ride('same', NOW, { endedAt: NOW }),
    ride('later', NOW, { endedAt: NOW + 1800e3 }),
    ride('null', NOW, { endedAt: null }),
    ride('missing', NOW),
  ];
  const b = restore([...junk.map((endedAt, i) => ride(`j${i}`, NOW + i, { endedAt })), ...fine]);
  assert.equal(b.invalid, 0);
  assert.equal(b.rides.length, junk.length + fine.length);
  for (const r of b.rides.slice(0, junk.length)) assert.equal(r.endedAt, null, r.id);
  assert.deepEqual(b.rides.slice(junk.length).map((r) => r.endedAt), [NOW, NOW + 1800e3, null, undefined]);
  assert.equal(Object.hasOwn(b.rides.at(-1), 'endedAt'), false, 'no endedAt is added when there was none');

  const input = backup([ride('m', NOW, { endedAt: 'soon' })]);
  const checked = validateBackup(input);
  assert.equal(input.rides[0].endedAt, 'soon', 'the input is not mutated');
  assert.equal(checked.rides[0].endedAt, null);
  const again = validateBackup(checked);
  assert.deepEqual(again.rides, checked.rides, 'idempotent');
  assert.equal(again.invalid, 0);
});

test('lifecycle-4: weekRangeLabel never throws, even for the last week of the Date range', () => {
  for (const ms of [DATE_MAX, DATE_MAX - 3 * DAY, DATE_MAX - 6 * DAY, DATE_MAX - 9 * DAY]) {
    const monday = isoWeekStart(ms);
    assert.ok(Number.isFinite(monday), `a Monday for ${ms}`);
    assert.doesNotThrow(() => F.weekRangeLabel(monday, 'en-GB'), `week of ${ms}`);
    assert.doesNotThrow(() => F.weekRangeLabel(monday), `week of ${ms}, device locale`);
    for (const fn of [F.fmtDayLabel, F.fmtClock, F.fmtDate, F.monthLabel]) assert.doesNotThrow(() => fn(ms));
  }
  assert.equal(F.weekRangeLabel(isoWeekStart(DATE_MAX), 'en-GB'), '--', 'no Sunday to show');
  assert.equal(F.weekRangeLabel(new Date(2026, 10, 23).getTime(), 'en-GB'), '23–29 Nov', 'normal weeks unchanged');
  assert.equal(F.weekRangeLabel(new Date(2026, 10, 30).getTime(), 'en-GB'), '30 Nov – 6 Dec');
});

test('lifecycle-4: after a restore, every week and ride the History list shows can be labelled', () => {
  const b = restore([
    ride('rx', DATE_MAX), ride('ry', 1e300), ride('rz', DATE_MAX - 3 * DAY), ride('rw', 1e20),
    ride('ok1', NOW - DAY), ride('ok2', NOW - 8 * DAY), ride('ok3', NOW - 20 * DAY),
  ]);
  assert.deepEqual(b.rides.map((r) => r.id), ['ok1', 'ok2', 'ok3']);
  assert.equal(b.invalid, 4);
  const weekday = new Intl.DateTimeFormat('en-GB', { weekday: 'short' });   // what a ride row prints
  const chunks = H.chunkByMonth(H.groupByWeek(b.rides));
  const ids = [];
  for (const chunk of chunks) {
    for (const g of chunk.groups) {
      assert.notEqual(F.weekRangeLabel(g.monday, 'en-GB'), '--', `week ${g.monday}`);
      for (const r of g.rides) {
        assert.doesNotThrow(() => weekday.format(new Date(r.startedAt)), r.id);
        ids.push(r.id);
      }
    }
  }
  assert.deepEqual(ids, ['ok1', 'ok2', 'ok3'], 'newest first, all three listed');
});

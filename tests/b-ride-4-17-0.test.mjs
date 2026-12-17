// 4.17.0 B2: a ride's page without measured power: the heart rate first, "Against Tue 8 Dec" instead of the table of best
// watts, and Records that begin with the rides a person remembers.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { compareRide, similarRide } from '../js/ride/compare.js';
import { big3Items, big3Kcal, compareModel, powerMeasured } from '../js/ui/views/detail.js';
import { recordRows } from '../js/ui/views/progress.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const NOW = new Date(2026, 11, 17, 18, 0).getTime();
const day = (n, h = 0) => NOW - n * 86_400_000 + h * 3_600_000;
const ride = (id, startedAt, summary = {}, extra = {}) => ({ id, startedAt, source: 'bike', sources: { power: 'estimate', speed: 'bike', kcal: 'power' },
  summary: { movingSec: 1800, distanceM: 10_000, avgHr: 140, hrCoverage: 1, avgLevel: 6, avgPower: 120, kcal: 250, ...summary }, ...extra });
const workout = (id) => ({ goal: { type: 'workout', workout: { id } } });

// ---- which ride ----------------------------------------------------------------------------------------------------

test('the other ride: the newest earlier one whose time is within 10 %', () => {
  const me = ride('me', day(0));
  const rides = [ride('old', day(20)), ride('near', day(5), { movingSec: 1980 }), ride('long', day(2), { movingSec: 1981 }), me,
    ride('later', day(-1))];
  assert.equal(similarRide(me, rides).id, 'near');
  assert.equal(similarRide(me, rides.filter((r) => r.id !== 'near')).id, 'old', 'that ride deleted: the next one');
});

test('the other ride: at most 60 days ago', () => {
  const me = ride('me', day(0));
  assert.equal(similarRide(me, [ride('a', day(60))]).id, 'a');
  assert.equal(similarRide(me, [ride('a', day(61))]), null);
});

test('a ride with a workout looks for the same workout, whatever its length', () => {
  const me = ride('me', day(0), {}, workout('pyramid'));
  const same = ride('same', day(9), { movingSec: 600 }, workout('pyramid'));
  assert.equal(similarRide(me, [ride('free', day(1)), ride('other', day(2), {}, workout('hills')), same]).id, 'same');
  assert.equal(similarRide(me, [ride('free', day(1)), ride('other', day(2), {}, workout('hills'))]), null);
});

test('demo rides are never compared and never the other ride; nor are workouts and walks', () => {
  const demo = { source: 'sim' };
  assert.equal(similarRide(ride('me', day(0), {}, demo), [ride('a', day(1))]), null);
  assert.equal(similarRide(ride('me', day(0)), [ride('a', day(1), {}, demo), { ...ride('b', day(2)), kind: 'strength' },
    { ...ride('c', day(3)), kind: 'outdoor' }, { id: 'd', startedAt: day(4) }, null]), null);
  assert.equal(compareRide(ride('me', day(0)), null), null);
  assert.equal(compareRide(null, []), null);
});

// ---- the differences -------------------------------------------------------------------------------------------------

const cells = (me, other, opts = {}) => compareModel(ride('me', day(0), me), [ride('a', day(9), other)], { now: NOW, ...opts });

test('three cells: time, distance, heart rate; no verdict anywhere', () => {
  const m = cells({ movingSec: 1920, distanceM: 10_400, avgHr: 136 }, {});
  assert.equal(m.title, 'Against Tue 8 Dec');
  assert.equal(m.id, 'a');
  assert.deepEqual(m.cells.map((c) => [c.value, c.unit]), [['+2', 'min'], ['+0.4', 'km'], ['−4', 'bpm']]);
  assert.equal(m.knob, null);
  const mi = cells({ distanceM: 11_609.344 }, {}, { units: 'imperial' }).cells[1];
  assert.deepEqual([mi.value, mi.unit], ['+1.0', 'mi']);
});

test('no difference is said in words; up to 3 beats apart is the same heart rate', () => {
  const same = cells({ movingSec: 1829, distanceM: 10_049, avgHr: 143 }, {}).cells;
  assert.deepEqual(same.map((c) => [c.value, c.unit]), [['same time', ''], ['same distance', ''], ['same heart rate', '']]);
});

test('heart rate only when both rides have it for half the time; distance only from the same kind of source', () => {
  const keys = (m) => m.cells.map((c) => c.key);
  assert.deepEqual(keys(cells({ hrCoverage: 0.49 }, {})), ['time', 'distance']);
  assert.deepEqual(keys(cells({}, { avgHr: null, hrCoverage: 0 })), ['time', 'distance']);
  assert.deepEqual(keys(cells({ hrCoverage: 0.5 }, { hrCoverage: 0.5 })), ['time', 'distance', 'hr']);
  assert.deepEqual(keys(cells({ distanceM: null }, {})), ['time', 'hr']);
  const virtual = ride('a', day(9), {}, { sources: { speed: 'virtual' } });
  assert.deepEqual(keys(compareModel(ride('me', day(0)), [virtual], { now: NOW })), ['time', 'hr']);
});

test('the knob line from one level apart; the time of day for a ride of the same day', () => {
  assert.equal(cells({ avgLevel: 7.1 }, { avgLevel: 6 }).knob, 'Knob 7, then 6');
  assert.equal(cells({ avgLevel: 6.9 }, { avgLevel: 6 }).knob, null);
  assert.match(compareModel(ride('me', day(0)), [ride('a', day(0, -5))], { now: NOW }).title, /^Against Thu 17 Dec, .*\d/);
});

// ---- the page --------------------------------------------------------------------------------------------------------

test('the three big numbers: heart rate instead of calories unless the power was measured', () => {
  const est = ride('a', day(0));
  assert.deepEqual(big3Items(est).map((i) => i.metric), ['movingTime', 'distance', 'avgHr']);
  assert.deepEqual([big3Kcal(est).value, big3Kcal(est).unit, big3Kcal(est).est], ['250', 'kcal', true]);
  const noHr = ride('a', day(0), { avgHr: null, hrCoverage: 0 });
  assert.deepEqual(big3Items(noHr).map((i) => i.metric), ['movingTime', 'distance', 'kcal']);
  assert.equal(big3Kcal(noHr), null, 'the calories never stand there twice');
  const noDistance = ride('a', day(0), { distanceM: null });
  assert.deepEqual(big3Items(noDistance).map((i) => i.metric), ['movingTime', 'avgHr', 'kcal']);
  const measured = ride('a', day(0), {}, { sources: { power: 'bike' } });
  assert.equal(powerMeasured(measured), true);
  assert.deepEqual(big3Items(measured).map((i) => i.metric), ['movingTime', 'distance', 'kcal']);
  assert.equal(big3Kcal(measured), null);
});

test('the order of the cards: measured power as before, else heart rate, chart, power and no best watts', () => {
  const src = read('js/ui/views/detail.js').replace(/\s+/g, ' ');
  assert.ok(src.includes('? [this.powerCard(), this.chartCard(), this.zonesCard(), this.hrCard(), this.cadenceCard(), this.bestsCard()] '
    + ': [this.hrCard(), this.chartCard(), this.powerCard(), this.zonesCard(), this.cadenceCard()])'));
  assert.ok(src.includes("contains('big3')) + 1, 0, this.compareCard(), workoutSummaryCard(ride));"), 'right under the three numbers');
  assert.ok(read('sw.js').includes("'./js/ride/compare.js'"), 'works offline');
});

test('the card has no colour of its own for more or less', () => {
  const css = read('css/app.css').match(/^\.cmp.*$/gm).join('\n');
  assert.doesNotMatch(css, /--c-(ok|bad|warn|danger|brand)/);
  for (const dict of [EN, FR, DE]) {
    for (const k of ['title', 'same.time', 'same.distance', 'same.hr', 'knob']) assert.ok(dict[`sum.cmp.${k}`], k);
    assert.match(dict['sum.cmp.title'], /\{date\}/);
  }
});

// ---- Records -----------------------------------------------------------------------------------------------------------

test('Records: longest, farthest and the streak first while the power is an estimate', () => {
  const rec = { power: { 5: { watts: 300, wkg: 4, date: NOW, rideId: 'a' } }, longestRide: { sec: 3600, date: NOW, rideId: 'a' },
    farthestRide: { m: 20_000, date: NOW, rideId: 'a' }, mostKj: { kj: 500, date: NOW, rideId: 'a' },
    longestStreak: { days: 4, endDate: '2026-12-17' } };
  const keys = (power) => recordRows(rec, [ride('a', NOW, {}, { sources: { power } })], { now: NOW }).map((r) => r.key);
  assert.deepEqual(keys('estimate'), ['longestRide', 'farthestRide', 'longestStreak', 'power5', 'mostKj']);
  assert.deepEqual(keys('bike'), ['power5', 'longestRide', 'farthestRide', 'mostKj', 'longestStreak']);
});

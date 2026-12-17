// 4.17.0: Progress starts with what one looks for (B1), the year page and the Totals for everybody (B11).

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { reviewYears, cardYear, yearReview } from '../js/ride/year-review.js';
import * as YV from '../js/ui/views/year.js';
import * as P from '../js/ui/views/progress.js';
import { tourPage } from '../js/core/tours.js';
import { t } from '../js/ui/strings.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const at = (y, m, d, h = 10) => new Date(y, m - 1, d, h).getTime();
const ride = (ms, summary = {}) => ({ id: `r${ms}`, kind: 'ride', source: 'bike', startedAt: ms,
  summary: { movingSec: 1800, distanceM: 10_000, kcal: 200, ...summary } });
const walk = (ms) => ({ id: `o${ms}`, kind: 'outdoor', source: 'gps', startedAt: ms, outdoor: { v: 1, sport: 'walk' },
  summary: { movingSec: 2400, distanceM: 3500, kcal: 150 } });
const lift = (ms) => ({ id: `s${ms}`, kind: 'strength', source: 'timer', startedAt: ms,
  strength: { v: 1, workout: { id: 'st-core-10' }, sets: [1, 2, 3].map(() => ({ ex: 'push-up', mode: 'reps', reps: 10, status: 'done' })) },
  summary: { movingSec: 900, workSec: 600, reps: 30, kcal: 80 } });

// ---- B11 -----------------------------------------------------------------------------------------------------------------

test('a year of walks and workouts has its page: time, activities, calories, what was walked; no ride words, no chart', () => {
  const list = [walk(at(2026, 5, 1)), walk(at(2026, 5, 2)), lift(at(2026, 6, 3))];
  for (const now of [at(2026, 12, 31, 23), at(2027, 1, 1, 0), at(2027, 1, 2), at(2027, 1, 4)]) {
    assert.deepEqual(reviewYears(list, { now }), [2026]);
    assert.equal(cardYear(list, { now }), 2026);
    const m = YV.yearPageModel(list, null, { now });
    assert.equal(m.empty, false);
    assert.equal(m.title, now < at(2027, 1, 1, 0) ? '2026 so far' : '2026 in review');
    assert.deepEqual(m.totals.map((c) => [c.key, c.parts.map((p) => p.num).join(' ')]),
      [['distance', '7.0'], ['time', '1 35'], ['activities', '3'], ['kcal', '380']]);
    assert.equal(m.strength.cells[0].parts[0].num, '1');
    assert.deepEqual(m.highlights.map((r) => r.key), ['longestStreak']);
    assert.equal(m.chart, null);
  }
  const r = yearReview(list, 2026, { now: at(2027, 1, 2) });
  assert.deepEqual([r.rides, r.activities, r.distanceM, r.distanceAllM], [0, 3, 0, 7000]);
  const card = YV.yearCardModel(list, { now: at(2027, 1, 2) });
  assert.deepEqual([card.line, card.rides], ['1 h', '3 activities']);
});

test('workouts alone: no distance cell; a year with a ride stays as it was; nothing: the empty page', () => {
  const now = at(2027, 1, 2);
  const only = YV.yearPageModel([lift(at(2026, 6, 3))], null, { now });
  assert.deepEqual(only.totals.map((c) => c.key), ['time', 'activities', 'kcal']);
  const mixed = YV.yearPageModel([ride(at(2026, 4, 4)), walk(at(2026, 5, 1)), walk(at(2027, 1, 2, 8))], null, { now });
  assert.deepEqual(mixed.totals.map((c) => c.key), ['distance', 'time', 'rides', 'kcal']);
  assert.equal(mixed.totals[0].parts[0].num, '10.0', 'a year with rides: the rides\' distance, as its chart');
  assert.ok(mixed.chart);
  assert.deepEqual(mixed.years.map((y) => [y.year, y.pressed]), [[2027, false], [2026, true]], 'the new year has its chip after one walk');
  assert.equal(YV.yearPageModel([], null, { now }).empty, true);
  assert.equal(YV.yearPageModel([{ ...walk(at(2026, 5, 1)), source: 'sim' }], null, { now }).empty, true, 'demo never counts');
});

test('Totals: month, year, all time, with every kind\'s distance', () => {
  const now = at(2026, 12, 17, 18);
  const cols = P.totalsColumns([walk(at(2026, 12, 16)), walk(at(2026, 3, 1)), ride(at(2025, 3, 1))], now);
  assert.deepEqual(cols.map((c) => [c.label, c.distance]),
    [['prog.totals.month', 3500], ['prog.totals.year', 7000], ['prog.totals.all', 17_000]]);
  for (const d of [EN, FR, DE]) assert.equal(d['prog.totals.week'], undefined);
});

// ---- B1 ------------------------------------------------------------------------------------------------------------------

test('Progress, its order: recap, week, heart, chips, calendar, list; health and stats after two weeks of it', () => {
  const src = read('js/ui/views/history.js');
  const render = src.slice(src.indexOf('  render() {'), src.indexOf('  typeChips() {'));
  const places = ['this.recap.cards, this.topCards()', 'this.body.append(chips)', 'this.body.append(this.monthEl)',
    'this.body.append(this.listEl', 'this.placeMore()'].map((x) => render.indexOf(x));
  assert.ok(places.every((x, i) => x > (places[i - 1] ?? 0)), String(places));
  assert.deepEqual([...P.SUMMARY_CARDS], ['goal', 'hrLine']);
  assert.ok(P.STAT_SECTIONS.fitness.includes('ftpSuggest'), 'the FTP suggestion stays on Fitness');
  assert.match(src, /export const WEEKS_FIRST = 2;/);
  assert.match(src, /router\.go\([^\n]+`#\/progress\?type=\$\{type\}`, \{ replace: true \}\)/, 'a filter keeps the page where it was (the router, staysOnPage)');
  // the walkthrough goes down the page as it stands
  assert.deepEqual(tourPage('progress').steps.map((s) => s.id), ['month', 'list', 'health', 'stats', 'empty', 'backup']);
});

/** Just enough of an element for the cards. */
class El {
  constructor(tag, props) { Object.assign(this, { tag, props: props ?? {}, disabled: props?.disabled === true, kids: [], gone: false, text: '' }); }
  append(...els) { this.kids.push(...els.flat(9).filter((x) => x !== null && x !== undefined && x !== false)); }
  remove() { this.gone = true; }
  set textContent(v) { this.text = v; }
  get textContent() { return this.text || this.kids.map((k) => k.textContent ?? String(k)).join(''); }
  find(cls) { return String(this.props.class ?? '').includes(cls) ? this : this.kids.reduce((f, k) => f ?? k.find?.(cls) ?? null, null); }
}
const h = (tag, props, ...kids) => { const e = new El(tag, props); e.append(...kids); return e; };
const NOW = at(2026, 12, 17, 18);
function page(rides, streams, asked = []) {
  const root = new El('div');
  const went = [];
  const off = P.mountProgressCards(root, {
    dom: { h, icon: () => null, clear: (e) => { e.kids = []; }, longPress: () => () => {} },
    charts: { ringSvg: () => ({ el: new El('svg'), update() {} }) }, router: { go: (x) => went.push(x) },
    settings: { goals: { weeklyMinutes: 150, strengthDays: 2 } },
    db: { streams: { get: async (id) => { asked.push(id); return streams(id); } } },
  }, { records: rides });
  return { root, went, off };
}
const watts = (w, n = 300) => ({ hr: Array(n).fill(140), power: Array(n).fill(w) });

test('the week in one line and the heart\'s sentence: there at once, filled in later, one ride after the other', async (tc) => {
  tc.mock.timers.enable({ apis: ['Date'], now: NOW });
  const days = [[2, 147], [9, 147], [35, 140], [42, 140]];
  const rides = days.map(([d]) => ride(NOW - d * 86_400_000, { avgHr: 140, avgPower: 140 }));
  const of = new Map(rides.map((r, i) => [r.id, days[i][1]]));
  const asked = [];
  const one = page([...rides, lift(NOW - 86_400_000)], (id) => watts(of.get(id)), asked);
  assert.match(one.root.find('tr-week__big').textContent, /^40\/ 150 min$/);
  assert.equal(one.root.find('tr-week__stats').textContent, '1/2', 'strength days; no week with the goal yet: no flame');
  const line = one.root.find('hrline');
  assert.ok(line && line.disabled, 'its place is kept');
  assert.equal(line.textContent, '');
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
  assert.equal(line.textContent, 'Same effort, fewer heartbeats: +5\u00a0%');
  assert.equal(line.disabled, false);
  assert.equal(asked.length, 4);
  line.props.onClick();
  assert.deepEqual(one.went, ['#/stats?only=heart']);
  const again = page(rides, () => assert.fail('read once'));
  assert.equal(again.root.find('hrline').textContent, line.textContent, 'the second time at once');
  // nothing to say: no place for it
  assert.equal(page(rides.slice(0, 3), () => null).root.find('hrline'), null);
});

test('the heart\'s sentence: better, worse, the same, in three languages', () => {
  for (const [dir, fr] of [['better', 'Même effort, moins de battements\u00a0: {signed}\u00a0%'],
    ['worse', 'Même effort, plus de battements\u00a0: {signed}\u00a0%'], ['same', 'Même effort, autant de battements']]) {
    assert.equal(FR[`prog.hr.line.${dir}`], fr);
    for (const d of [EN, DE]) assert.equal(typeof d[`prog.hr.line.${dir}`], 'string');
  }
  assert.equal(t('prog.hr.line.worse', { signed: { signed: -5 } }), 'Same effort, more heartbeats: −5\u00a0%');
  const now = NOW;
  const r = (d, w = 100) => ride(now - d * 86_400_000, { avgHr: 130, avgPower: w });
  assert.equal(P.hrChangeLikely([r(1), r(2), r(30), r(31)], now), true);
  assert.equal(P.hrChangeLikely([r(1), r(2), r(30)], now), false);
  assert.equal(P.hrChangeLikely([r(1), r(2), r(30), r(31, null)], now), false, 'without watts no effort');
});

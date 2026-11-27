// Unit tests for the 1.4 year in review (UX §7.31, ARCHITECTURE §10 D27): js/ride/year-review.js (year boundaries in
// local time across DST and New Year's Eve, totals, months, the best month, the longest ride and the streak inside the
// year, ties, demo rides, which year the card shows), the words of js/ui/views/year.js (titles, card and page models,
// metric and imperial, grouping, dates) and its page on a minimal DOM, the chart helpers of js/ui/year-chart.js, the
// #/year route and the hooks.
// Time zone pinned to Berlin before the modules load, so the March and October DST changes are real.
// Run: node --test tests/year-review.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

process.env.TZ = 'Europe/Berlin';
const Y = await import('../js/ride/year-review.js');
const V = await import('../js/ui/views/year.js');
const C = await import('../js/ui/year-chart.js');
const M = await import('../js/ride/metrics.js');
const app = await import('../js/app.js');
const charts = await import('../js/ui/charts.js');
const { STRINGS, t } = await import('../js/ui/strings.js');

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const at = (y, mo, d, h = 18, mi = 0, s = 0, ms = 0) => new Date(y, mo - 1, d, h, mi, s, ms).getTime();
const NOW = at(2026, 11, 26, 9, 30);   // Thursday 26 Nov 2026, 09:30 (late November, as the rider agreed it)
const NNBSP = ' ';
let nextId = 0;

/** A saved ride (summary only, as rides.list() returns them). TEB6 defaults: estimated power, bike speed. */
function ride(startedAt, { min = 30, km = 10, kcal = 300, demo = false, speed = 'bike', power = 'estimate',
  sec = null } = {}) {
  nextId += 1;
  return {
    id: `r${nextId}`, startedAt, source: demo ? 'sim' : 'bike', name: '', goal: null,
    sources: { power, speed, kcal: 'power', hr: null, level: 'manual' },
    summary: { movingSec: sec ?? min * 60, distanceM: km === null ? null : km * 1000, kcal },
  };
}

// ---- year boundaries -------------------------------------------------------------------------------------------

test('yearBounds: local midnight of 1 January to the next 1 January — 365 × 24 h across both DST changes', () => {
  const b = Y.yearBounds(2026);
  assert.equal(b.from, at(2026, 1, 1, 0));
  assert.equal(b.to, at(2027, 1, 1, 0));
  assert.equal((b.to - b.from) / 3_600_000, 365 * 24, 'the spring hour comes back in October');
  assert.equal((Y.yearBounds(2028).to - Y.yearBounds(2028).from) / 3_600_000, 366 * 24, 'a leap year');
  for (const bad of [99, 26, 1969, 10000, 2026.5, '2026', null, undefined, NaN]) {
    assert.equal(Y.yearBounds(bad), null, String(bad));
    assert.equal(Y.isReviewYear(bad), false, String(bad));
  }
  assert.equal(Y.yearOf(at(2026, 12, 31, 23, 59, 59, 999)), 2026);
  assert.equal(Y.yearOf(at(2027, 1, 1, 0)), 2027);
  assert.equal(Y.yearOf(null), null);
});

test('a ride belongs to the year it started in: 31 Dec 23:59 is the old year, 1 Jan 00:00 the new one', () => {
  const late = ride(at(2026, 12, 31, 23, 59), { min: 60, km: 25 });      // rides on past midnight: still 2026
  const early = ride(at(2027, 1, 1, 0, 0), { min: 20, km: 8 });
  const rides = [late, early];
  const now = at(2027, 3, 1, 12);
  const y26 = Y.yearReview(rides, 2026, { now });
  const y27 = Y.yearReview(rides, 2027, { now });
  assert.equal(y26.rides, 1);
  assert.equal(y26.distanceM, 25_000);
  assert.equal(y26.months[11].rides, 1, 'December');
  assert.equal(y26.longestStreak.to, '2026-12-31');
  assert.equal(y27.rides, 1);
  assert.equal(y27.months[0].rides, 1, 'January');
  assert.equal(y27.longestStreak.from, '2027-01-01');
  assert.deepEqual(Y.yearRides(rides, 2026).map((r) => r.id), [late.id]);
});

test('months: twelve local months, each from the 1st at 00:00, DST days in their own month', () => {
  const rides = [
    ride(at(2026, 3, 29, 1, 30), { km: 5 }),     // the 23-hour day, before the change
    ride(at(2026, 3, 31, 23, 59), { km: 6 }),    // last minute of March (summer time)
    ride(at(2026, 4, 1, 0, 0), { km: 7 }),       // first minute of April
    ride(at(2026, 10, 25, 2, 30), { km: 8 }),    // the 25-hour day (the first 02:30)
    ride(at(2026, 10, 31, 23, 59), { km: 9 }),
  ];
  const r = Y.yearReview(rides, 2026, { now: NOW });
  assert.equal(r.months.length, 12);
  r.months.forEach((m, i) => {
    const d = new Date(m.from);
    assert.equal(d.getMonth(), i);
    assert.equal(d.getDate(), 1);
    assert.equal(d.getHours(), 0, `month ${i} starts at local midnight`);
    assert.equal(m.to, i < 11 ? r.months[i + 1].from : r.to);
  });
  assert.deepEqual(r.months.map((m) => m.distanceM / 1000), [0, 0, 11, 7, 0, 0, 0, 0, 0, 17, 0, 0]);
  assert.equal(r.months.reduce((a, m) => a + m.rides, 0), r.rides);
  assert.deepEqual(r.months.map((m) => (m.future ? 'F' : m.current ? 'C' : '-')).join(''), '----------CF');
});

test('totals are Progress › Totals "This year" (rideTotals over the same range), demo rides left out', () => {
  const rides = [ride(at(2026, 2, 3), { min: 45, km: 18, kcal: 410 }), ride(at(2026, 6, 9), { min: 62, km: 25.5, kcal: 600 }),
    ride(at(2026, 7, 1), { demo: true, min: 90, km: 40 }), ride(at(2025, 12, 30), { km: 12 })];
  const r = Y.yearReview(rides, 2026, { now: NOW });
  const b = Y.yearBounds(2026);
  const ref = M.rideTotals(rides, b);
  assert.deepEqual([r.rides, r.distanceM, r.movingSec, r.kcal], [ref.rides, ref.distance, ref.seconds, ref.kcal]);
  assert.deepEqual([r.rides, r.distanceM, r.movingSec, r.kcal], [2, 43_500, 107 * 60, 1010]);
  assert.equal(r.demoRides, 1);
  assert.equal(r.final, false);
  assert.equal(r.current, true);
});

test('an empty year: zeros everywhere, no best month, no longest ride, no streak', () => {
  for (const rides of [[], [ride(at(2025, 5, 5))], [ride(at(2026, 5, 5), { demo: true })], null]) {
    const r = Y.yearReview(rides, 2026, { now: NOW });
    assert.equal(r.rides, 0);
    assert.equal(r.distanceM, 0);
    assert.equal(r.movingSec, 0);
    assert.equal(r.kcal, 0);
    assert.ok(r.months.every((m) => m.rides === 0 && m.distanceM === 0));
    assert.equal(r.bestMonth, null);
    assert.equal(r.longestRide, null);
    assert.equal(r.longestStreak, null);
  }
  assert.equal(Y.yearReview([], 1500), null);
});

// ---- best month, longest ride, streak ---------------------------------------------------------------------------

test('best month: the most distance; within 10 m the more moving time; then the earlier month', () => {
  const mo = (month, distanceM, movingSec, rides = 1) => ({ month, distanceM, movingSec, rides });
  assert.equal(Y.bestMonth([mo(2, 30_000, 3600), mo(9, 31_000, 1800)]).month, 9, 'more distance beats more time');
  assert.equal(Y.bestMonth([mo(2, 30_004, 3600), mo(9, 30_000, 4500)]).month, 9, '4 m apart is a tie: more time wins');
  assert.equal(Y.bestMonth([mo(2, 30_000, 3600.4), mo(9, 30_000, 3600.9)]).month, 2, 'whole seconds tie: earlier');
  assert.equal(Y.bestMonth([mo(0, 0, 0, 0), mo(4, 0, 600)]).month, 4, 'only months with a ride compete');
  assert.equal(Y.bestMonth([mo(0, 0, 0, 0)]), null);
  assert.equal(Y.bestMonth(null), null);
  // through yearReview: March (2 rides, 30 km, 60 min) vs October (1 ride, 30 km, 75 min) → October
  const rides = [ride(at(2026, 3, 3), { km: 10 }), ride(at(2026, 3, 4), { km: 20 }),
    ride(at(2026, 10, 25, 23, 30), { min: 75, km: 30 })];
  assert.deepEqual(Y.yearReview(rides, 2026, { now: NOW }).bestMonth, { month: 9, rides: 1, distanceM: 30_000, movingSec: 4500 });
});

test('longest ride: the most moving time (whole seconds), a tie keeps the earlier ride; with its date and distance', () => {
  const a = ride(at(2026, 2, 10), { sec: 3600.2, km: 22 });
  const b = ride(at(2026, 5, 10), { sec: 3600.9, km: 30 });
  const c = ride(at(2026, 8, 10), { sec: 3599, km: 40 });
  const r = Y.yearReview([b, c, a], 2026, { now: NOW });
  assert.deepEqual(r.longestRide, { rideId: a.id, startedAt: a.startedAt, movingSec: 3600.2, distanceM: 22_000 });
  const noDist = ride(at(2026, 9, 1), { min: 90, km: null });
  assert.equal(Y.yearReview([a, noDist], 2026, { now: NOW }).longestRide.distanceM, null);
  const longDemo = ride(at(2026, 9, 2), { min: 300, demo: true });
  assert.equal(Y.yearReview([a, longDemo], 2026, { now: NOW }).longestRide.rideId, a.id, 'demo rides never count');
});

test('longest ride streak: §7.14 days (≥ 10 min, a day sums its rides), inside the year, ties → the earlier run', () => {
  const day = (mo, d, min = 15) => ride(at(2026, mo, d), { min });
  const rides = [
    day(3, 28), day(3, 29), day(3, 30),                // across the March DST change: 3 days
    day(5, 1), day(5, 2, 9), day(5, 3),                // 2 May has 9 min only: breaks the run
    ride(at(2026, 6, 10, 7), { min: 6 }), ride(at(2026, 6, 10, 19), { min: 6 }), day(6, 11), day(6, 12),   // 6 + 6
    day(10, 24), day(10, 25), day(10, 26),             // across the October change: another 3 — later, so it loses
  ];
  const s = Y.yearReview(rides, 2026, { now: NOW }).longestStreak;
  assert.deepEqual(s, { days: 3, from: '2026-03-28', to: '2026-03-30' });
  const longer = [...rides, day(6, 13)];               // 10–13 Jun: 4 days
  assert.deepEqual(Y.yearReview(longer, 2026, { now: NOW }).longestStreak, { days: 4, from: '2026-06-10', to: '2026-06-13' });
  // the same streak as Records' "Longest ride streak" on this year's rides
  assert.equal(M.records(Y.yearRides(longer, 2026), { now: NOW }).longestStreak.days, 4);
  // short rides only → no streak at all
  assert.equal(Y.yearReview([day(4, 1, 9), day(4, 2, 5)], 2026, { now: NOW }).longestStreak, null);
});

test('a streak over New Year counts in each year only for its own days', () => {
  const rides = [29, 30, 31].map((d) => ride(at(2025, 12, d), { min: 20 }))
    .concat([1, 2, 3].map((d) => ride(at(2026, 1, d), { min: 20 })));
  assert.deepEqual(Y.yearReview(rides, 2025, { now: NOW }).longestStreak, { days: 3, from: '2025-12-29', to: '2025-12-31' });
  assert.deepEqual(Y.yearReview(rides, 2026, { now: NOW }).longestStreak, { days: 3, from: '2026-01-01', to: '2026-01-03' });
  assert.equal(M.streak(rides, at(2026, 1, 3, 20)).days, 6, 'the running streak itself is not split');
});

// ---- which year, titles ----------------------------------------------------------------------------------------

test('reviewYears: years with non-demo rides, newest first, never after this year', () => {
  const rides = [ride(at(2024, 6, 1)), ride(at(2026, 2, 1)), ride(at(2026, 3, 1)), ride(at(2025, 7, 1), { demo: true }),
    ride(at(2031, 1, 1))];
  assert.deepEqual(Y.reviewYears(rides, { now: NOW }), [2026, 2024]);
  assert.deepEqual(Y.reviewYears([], { now: NOW }), []);
});

test('cardYear: this year; in January last year (in review) when it has rides; else the latest year with rides', () => {
  const y26 = [ride(at(2026, 4, 4))];
  const both = [...y26, ride(at(2027, 1, 3))];
  assert.equal(Y.cardYear(y26, { now: NOW }), 2026);
  assert.equal(Y.cardYear(y26, { now: at(2026, 12, 31, 23, 59, 59, 999) }), 2026);
  assert.equal(Y.cardYear(both, { now: at(2027, 1, 1, 0) }), 2026, '1 January: last year in review');
  assert.equal(Y.cardYear(both, { now: at(2027, 1, 31, 23, 59) }), 2026, 'all January');
  assert.equal(Y.cardYear(both, { now: at(2027, 2, 1, 0) }), 2027, 'February: this year so far');
  assert.equal(Y.cardYear(y26, { now: at(2027, 3, 15) }), 2026, 'no ride yet this year: the latest year with rides');
  assert.equal(Y.cardYear([ride(at(2027, 1, 3))], { now: at(2027, 1, 10) }), 2027, 'January without last year');
  assert.equal(Y.cardYear([ride(at(2026, 4, 4), { demo: true })], { now: NOW }), null, 'demo rides only: no card');
  assert.equal(Y.cardYear([], { now: NOW }), null);
});

test('titles: "2026 so far" until 31 December 24:00, "2026 in review" from 1 January', () => {
  assert.equal(V.yearTitle(2026, NOW), '2026 so far');
  assert.equal(V.yearTitle(2026, at(2026, 12, 31, 23, 59, 59, 999)), '2026 so far');
  assert.equal(V.yearTitle(2026, at(2027, 1, 1, 0)), '2026 in review');
  assert.equal(V.yearTitle(2025, NOW), '2025 in review');
  assert.equal(Y.yearIsOver(2026, at(2027, 1, 1, 0)), true);
  assert.equal(Y.yearIsOver(2026, NOW), false);
});

// ---- words: numbers, dates ---------------------------------------------------------------------------------------

test('numbers: no separator below 10 000, a narrow no-break space from there (UX §6)', () => {
  assert.equal(V.groupDigits('1240'), '1240');
  assert.equal(V.groupDigits('9999'), '9999');
  assert.equal(V.groupDigits('10000'), `10${NNBSP}000`);
  assert.equal(V.groupDigits(48210), `48${NNBSP}210`);
  assert.equal(V.groupDigits('1234567'), `1${NNBSP}234${NNBSP}567`);
  for (const s of ['12.5', '--', '', 'abc', '12345.6']) assert.equal(V.groupDigits(s), s);
  assert.deepEqual(V.yearDistance(1_240_400), { value: '1240', unit: 'km' });
  assert.deepEqual(V.yearDistance(10_412_000), { value: `10${NNBSP}412`, unit: 'km' });
  assert.deepEqual(V.yearDistance(32_540), { value: '32.5', unit: 'km' });
  assert.deepEqual(V.yearDistance(0), { value: '0', unit: 'km' });
  assert.deepEqual(V.yearDistance(null, 'imperial'), { value: '0', unit: 'mi' });
  assert.deepEqual(V.yearDistance(1_609_344 * 2, 'imperial'), { value: '2000', unit: 'mi' });
});

test('times: the card rounds down to whole hours ("52 h", "45 min"); the page keeps the minutes', () => {
  assert.equal(V.cardTime(52 * 3600 + 59 * 60), '52 h');
  assert.equal(V.cardTime(3600), '1 h');
  assert.equal(V.cardTime(3599), '59 min');
  assert.equal(V.cardTime(0), '0 min');
  assert.equal(V.cardTime(null), '--');
  assert.deepEqual(V.durationParts(52 * 3600 + 14 * 60 + 30), [{ num: '52', unit: 'h' }, { num: '14', unit: 'min' }]);
  assert.deepEqual(V.durationParts(45 * 60), [{ num: '45', unit: 'min' }]);
  assert.deepEqual(V.durationParts(7200), [{ num: '2', unit: 'h' }]);
  assert.deepEqual(V.durationParts(null), [{ num: '0', unit: 'min' }]);
});

test('dates: streak ranges and month names in DATE_LOCALE, never with a year', () => {
  assert.equal(V.dayRangeLabel('2026-03-14', '2026-03-14'), '14 Mar');
  assert.equal(V.dayRangeLabel('2026-03-03', '2026-03-14'), '3–14 Mar');
  assert.equal(V.dayRangeLabel('2026-02-28', '2026-03-03'), '28 Feb – 3 Mar');
  assert.equal(V.dayRangeLabel('2025-12-29', '2026-01-02'), '29 Dec – 2 Jan');
  assert.equal(V.dayRangeLabel('nope', '2026-01-02'), '--');
  assert.equal(V.monthName(2026, 9), 'October');
  assert.equal(V.monthLetter(2026, 0), 'J');
  assert.deepEqual(Array.from({ length: 12 }, (_, m) => V.monthLetter(2026, m)).join(''), 'JFMAMJJASOND');
});

// ---- the card ----------------------------------------------------------------------------------------------------

const yearOfRides = () => [
  ride(at(2026, 1, 12), { min: 40, km: 15.2, kcal: 380 }),
  ride(at(2026, 3, 3), { min: 50, km: 19.5, kcal: 450 }),
  ride(at(2026, 3, 4), { min: 55, km: 21.0, kcal: 500 }),
  ride(at(2026, 10, 2), { min: 75, km: 31.2, kcal: 700 }),
  ride(at(2026, 10, 3), { min: 30, km: 12.0, kcal: 280 }),
  ride(at(2026, 11, 25), { min: 45, km: 17.1, kcal: 420 }),
  ride(at(2026, 6, 6), { min: 120, km: 55, demo: true }),
  ride(at(2025, 9, 9), { min: 35, km: 13.3, kcal: 330 }),
];

test('card model: "2026 so far · 116 km · 4 h", the ride count; imperial; est. only for virtual distance', () => {
  const rides = yearOfRides();
  const m = V.yearCardModel(rides, { now: NOW });
  assert.deepEqual(m, { year: 2026, final: false, title: '2026 so far', distance: '116 km', time: '4 h',
    line: '116 km · 4 h', rides: '6 rides', est: false });
  const imp = V.yearCardModel(rides, { now: NOW, units: 'imperial' });
  assert.equal(imp.line, '72.1 mi · 4 h');   // 116 km = 72.08 mi
  const virtual = [...rides, ride(at(2026, 11, 20), { speed: 'virtual', km: 10 })];
  assert.equal(V.yearCardModel(virtual, { now: NOW }).est, true);
  const jan = V.yearCardModel(rides, { now: at(2027, 1, 5) });
  assert.equal(jan.title, '2026 in review');
  assert.equal(jan.final, true);
  assert.equal(V.yearCardModel([ride(at(2026, 4, 4), { demo: true })], { now: NOW }), null);
  assert.equal(V.yearCardModel([], { now: NOW }), null);
  assert.equal(V.yearCardModel([ride(at(2026, 4, 4), { min: 12, km: 4 })], { now: NOW }).line, '4.0 km · 12 min');
});

/** A minimal element builder with ctx.dom.h's call shape: { tag, props, children }. */
function fakeDom() {
  const flat = (list) => list.flatMap((c) => (Array.isArray(c) ? flat(c)
    : c === null || c === undefined || typeof c === 'boolean' ? [] : [c]));
  const h = (tag, props, ...children) => {
    const plain = props && typeof props === 'object' && !Array.isArray(props) && !('tag' in props);
    return { tag, props: plain ? props : {}, children: flat(plain ? children : [props, ...children]) };
  };
  return { h, icon: (name) => ({ tag: 'svg', props: { class: 'ic', icon: name }, children: [] }) };
}
const textOf = (n) => (typeof n === 'string' ? n : n.children.map(textOf).join(''));
const findAll = (n, pred, out = []) => {
  if (n && typeof n === 'object') {
    if (pred(n)) out.push(n);
    n.children.forEach((c) => findAll(c, pred, out));
  }
  return out;
};
const byClass = (cls) => (n) => String(n.props.class ?? '').split(' ').includes(cls);

test('yearCard: a labelled section with the title, the line, the count and "See your year" → #/year on that year', () => {
  const go = [];
  const ctx = { dom: fakeDom(), settings: { units: 'metric' }, router: { go: (hash) => go.push(hash) } };
  const card = V.yearCard(ctx, yearOfRides(), at(2027, 1, 9));
  assert.equal(card.props.class, 'card year-card');
  const title = findAll(card, (n) => n.tag === 'h2')[0];
  assert.equal(card.props['aria-labelledby'], title.props.id);
  assert.equal(textOf(title), '2026 in review');
  assert.equal(textOf(findAll(card, byClass('year-card__big'))[0]), '116 km · 4 h');
  assert.equal(textOf(findAll(card, byClass('year-card__sub'))[0]), '6 rides');
  assert.equal(findAll(card, byClass('year-card__ic'))[0].props['aria-hidden'], 'true');
  const btn = findAll(card, (n) => n.tag === 'button')[0];
  assert.equal(btn.props.class, 'btn btn--sm year-card__go');
  assert.equal(textOf(btn), 'See your year');
  V.yearMemory.year = null;
  btn.props.onClick();
  assert.equal(V.yearMemory.year, 2026);
  assert.deepEqual(go, ['#/year']);
  const est = V.yearCard(ctx, [ride(at(2026, 5, 5), { speed: 'virtual' })], NOW);
  assert.equal(findAll(est, byClass('tag--est')).length, 1, 'virtual distance carries est.');
  assert.equal(V.yearCard(ctx, [], NOW), null);
});

// ---- the page ----------------------------------------------------------------------------------------------------

test('page model: chips, totals (grouped, est., accessible names), highlights and the month chart', () => {
  const rides = yearOfRides();
  const p = V.yearPageModel(rides, 2026, { now: NOW });
  assert.equal(p.year, 2026);
  assert.equal(p.title, '2026 so far');
  assert.equal(p.empty, false);
  assert.deepEqual(p.years, [{ year: 2026, label: '2026', pressed: true }, { year: 2025, label: '2025', pressed: false }]);
  assert.deepEqual(p.totals.map((c) => [c.key, c.label, c.parts, c.est]), [
    ['distance', 'Distance', [{ num: '116', unit: 'km' }], false],
    ['time', 'Time', [{ num: '4', unit: 'h' }, { num: '55', unit: 'min' }], false],
    ['rides', 'Rides', [{ num: '6', unit: '' }], false],
    ['kcal', 'Calories', [{ num: '2730', unit: 'kcal' }], true],
  ]);
  assert.deepEqual(p.totals.map((c) => c.aria), ['Distance, 116 km', 'Time, 4 h 55 min', 'Rides, 6',
    'Calories, 2730 kcal, estimated']);
  assert.deepEqual(p.highlights, [
    { key: 'bestMonth', label: 'Best month', value: 'October', rideId: null, sub: '2 rides · 1 h 45 min · 43.2 km' },
    { key: 'longestRide', label: 'Longest ride', value: '1:15:00', sub: 'Fri 2 Oct · 31.2 km', rideId: rides[3].id },
    { key: 'longestStreak', label: 'Longest streak', value: '2 days', sub: '3–4 Mar', rideId: null },   // 2.0 copy
  ]);
  assert.equal(p.chart.title, 'Distance per month');
  assert.equal(p.chart.unit, 'km');
  assert.equal(p.chart.best, 9);
  assert.equal(p.chart.bestLabel, '43.2');
  assert.equal(p.chart.empty, null);
  assert.equal(p.chart.aria, 'Distance per month in 2026, best month October with 43.2 km');
  assert.deepEqual(p.chart.months.map((m) => m.letter).join(''), 'JFMAMJJASOND');
  assert.deepEqual(p.chart.months.map((m) => (m.value === null ? null : Math.round(m.value * 10) / 10)),
    [15.2, 0, 40.5, 0, 0, 0, 0, 0, 0, 43.2, 17.1, null]);
  assert.deepEqual(p.chart.months.map((m) => (m.current ? 'C' : m.future ? 'F' : '-')).join(''), '----------CF');
  assert.equal(p.chart.months[9].readout, 'October · 43.2 km · 2 rides');
  assert.equal(p.chart.months[1].readout, 'February · 0 km · 0 rides');
  assert.equal(p.demoNote, "Demo rides don't count toward your year.");
});

test('page model: last year in review — no running month, dates without the year, imperial units', () => {
  const p = V.yearPageModel(yearOfRides(), 2025, { now: NOW, units: 'imperial' });
  assert.equal(p.title, '2025 in review');
  assert.deepEqual(p.years.map((y) => y.pressed), [false, true]);
  assert.deepEqual(p.totals[0].parts, [{ num: '8.3', unit: 'mi' }]);
  assert.equal(p.highlights[1].sub, 'Tue 9 Sept · 8.3 mi');
  assert.equal(p.highlights[0].value, 'September');
  assert.equal(p.chart.unit, 'mi');
  assert.equal(p.chart.months.some((m) => m.current || m.future), false);
  assert.ok(Math.abs(p.chart.months[8].value - 13.3 / 1.609344) < 1e-9, 'chart values in miles');
  assert.equal(p.chart.months[8].readout, 'September · 8.3 mi · 1 ride');
  assert.equal(p.demoNote, null, 'no demo ride in 2025');
  const later = V.yearPageModel(yearOfRides(), 2026, { now: at(2027, 1, 9) });
  assert.equal(later.highlights[1].sub, 'Fri 2 Oct · 31.2 km', '2026 viewed in 2027: still no year in the date');
});

test('page model: an unknown year falls back to the card year; one year → no chips; grouped big numbers', () => {
  const rides = yearOfRides();
  assert.equal(V.yearPageModel(rides, 2019, { now: NOW }).year, 2026);
  assert.equal(V.yearPageModel(rides, null, { now: at(2027, 1, 2) }).year, 2026);
  const one = [ride(at(2026, 2, 2), { min: 200 * 60, km: 10_412, kcal: 48_210 })];
  const p = V.yearPageModel(one, 2026, { now: NOW });
  assert.deepEqual(p.years, []);
  assert.deepEqual(p.totals[0].parts, [{ num: `10${NNBSP}412`, unit: 'km' }]);
  assert.deepEqual(p.totals[1].parts, [{ num: '200', unit: 'h' }]);
  assert.deepEqual(p.totals[3].parts, [{ num: `48${NNBSP}210`, unit: 'kcal' }]);
  assert.equal(p.totals[3].aria, 'Calories, 48210 kcal, estimated', 'screen readers get the plain number');
  const noDist = V.yearPageModel([ride(at(2026, 2, 2), { km: null })], 2026, { now: NOW });
  assert.equal(noDist.chart.empty, 'No distance recorded in 2026.');
  assert.equal(noDist.chart.aria, 'No distance recorded in 2026.');
  assert.equal(noDist.chart.best, null);
  assert.equal(noDist.highlights[1].sub, 'Mon 2 Feb', 'no distance → the date alone');
});

test('page model: no non-demo ride at all → the empty state (with the demo note when demo rides exist)', () => {
  const e = V.yearPageModel([], null, { now: NOW });
  assert.deepEqual([e.empty, e.year, e.title, e.years, e.totals, e.highlights, e.chart, e.demoNote],
    [true, 2026, '2026 so far', [], [], [], null, null]);
  const d = V.yearPageModel([ride(at(2026, 4, 4), { demo: true })], null, { now: NOW });
  assert.equal(d.empty, true);
  assert.equal(d.demoNote, "Demo rides don't count toward your year.");
});

// ---- the page view on a minimal DOM ------------------------------------------------------------------------------
// What the fake builder above cannot show: the real dom.js h(), Element.append() (which writes a null argument as the
// text "null"), the chips kept in place and the chart's .chart box. The chart never draws here (no rAF, no canvas).

class MiniText {
  constructor(data) {
    this.nodeType = 3;
    this.data = String(data);
    this.parentNode = null;
  }

  get textContent() { return this.data; }
}

class MiniEl {
  constructor(tag) {
    this.nodeType = 1;
    this.tagName = String(tag).toUpperCase();
    this.childNodes = [];
    this.parentNode = null;
    this.attrs = new Map();
    this.dataset = {};
    this.style = { setProperty() {} };
    this.listeners = [];
    this.scrollTop = 0;
    this.hidden = false;
    const classes = () => String(this.getAttribute('class') ?? '').split(/\s+/).filter(Boolean);
    this.classList = {
      add: (c) => { if (!classes().includes(c)) this.setAttribute('class', [...classes(), c].join(' ')); },
      contains: (c) => classes().includes(c),
    };
  }

  setAttribute(k, v) {
    this.attrs.set(k, String(v));
    if (k === 'hidden') this.hidden = true;
  }

  getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null; }

  removeAttribute(k) { this.attrs.delete(k); }

  addEventListener(type, fn) { this.listeners.push({ type, fn }); }

  removeEventListener(type, fn) { this.listeners = this.listeners.filter((l) => l.type !== type || l.fn !== fn); }

  appendChild(n) {
    n.parentNode?.removeChild(n);
    n.parentNode = this;
    this.childNodes.push(n);
    return n;
  }

  removeChild(n) {
    this.childNodes = this.childNodes.filter((c) => c !== n);
    n.parentNode = null;
    return n;
  }

  /** As in browsers: an argument that is not a node becomes a text node — append(null) adds the text "null". */
  append(...nodes) { for (const n of nodes) this.appendChild(n?.nodeType ? n : new MiniText(n)); }

  replaceChildren(...nodes) {
    for (const c of [...this.childNodes]) this.removeChild(c);
    this.append(...nodes);
  }

  remove() { this.parentNode?.removeChild(this); }

  get children() { return this.childNodes.filter((c) => c.nodeType === 1); }

  get textContent() { return this.childNodes.map((c) => c.textContent).join(''); }

  set textContent(v) { this.replaceChildren(String(v)); }

  closest(sel) {
    for (let e = this; e; e = e.parentNode) if (e.classList.contains(sel.replace(/^\./, ''))) return e;
    return null;
  }

  getContext() { return {}; }
}

const walk = (n, out = []) => {
  out.push(n);
  for (const c of n.childNodes ?? []) walk(c, out);
  return out;
};
const elsOf = (root, cls) => walk(root).filter((n) => n.nodeType === 1 && n.classList.contains(cls));
const strayText = (root) => walk(root)
  .filter((n) => n.nodeType === 3 && /^(null|undefined|true|false|NaN)$/.test(n.data)).map((n) => n.data);

test('the #/year page on a minimal DOM: no stray text, the demo note only for a year with demo rides', async () => {
  const saved = { document: globalThis.document, raf: globalThis.requestAnimationFrame,
    caf: globalThis.cancelAnimationFrame, now: Date.now };
  globalThis.document = { createElement: (tag) => new MiniEl(tag), createElementNS: (ns, tag) => new MiniEl(tag),
    createTextNode: (text) => new MiniText(text) };
  globalThis.requestAnimationFrame = () => 1;
  globalThis.cancelAnimationFrame = () => {};
  Date.now = () => NOW;
  const settle = () => new Promise((r) => setTimeout(r, 0));
  try {
    const dom = await import('../js/ui/dom.js');
    let rides = yearOfRides();   // 2026 with one demo ride, 2025 without any
    const ctx = { dom, settings: { units: 'metric' }, router: { go() {}, back() {} },
      db: { rides: { list: async () => rides } } };
    const root = new MiniEl('main');
    V.yearMemory.year = 2026;
    V.default.mount(root, ctx);
    await settle();
    const title = () => walk(root).find((n) => n.tagName === 'H1').textContent;
    const stack = () => elsOf(root, 'stack')[0];
    const chips = elsOf(root, 'chip');
    assert.equal(title(), '2026 so far');
    assert.deepEqual(chips.map((c) => [c.textContent, c.getAttribute('aria-pressed')]),
      [['2026', 'true'], ['2025', 'false']]);
    assert.equal(stack().children.filter((c) => c.classList.contains('card')).length, 3);
    assert.equal(elsOf(stack(), 'dq').length, 1, '2026 has a demo ride');
    assert.deepEqual(strayText(root), []);
    const fig = elsOf(root, 'chart')[0];
    assert.equal(fig.getAttribute('role'), 'img');
    assert.equal(fig.getAttribute('aria-label'), 'Distance per month in 2026, best month October with 43.2 km');

    chips[1].listeners.find((l) => l.type === 'click').fn();   // the 2025 chip: in place
    assert.equal(title(), '2025 in review');
    assert.deepEqual(elsOf(root, 'chip'), chips, 'the chips stay (and keep the focus)');
    assert.deepEqual(chips.map((c) => c.getAttribute('aria-pressed')), ['false', 'true']);
    assert.equal(stack().children.filter((c) => c.classList.contains('card')).length, 3);
    assert.equal(elsOf(stack(), 'dq').length, 0, 'no demo ride in 2025: no note');
    assert.deepEqual(strayText(root), [], 'nothing written for the missing note');
    assert.equal(V.yearMemory.year, 2025);

    V.default.mount(root, ctx);   // Back from a ride opened here: the same year
    await settle();
    assert.equal(title(), '2025 in review');
    assert.deepEqual(strayText(root), []);

    rides = [ride(at(2026, 4, 4), { demo: true })];
    V.default.mount(root, ctx);
    await settle();
    assert.equal(elsOf(root, 'empty').length, 1);
    assert.equal(elsOf(root, 'dq').length, 1);
    assert.deepEqual(strayText(root), []);
    V.default.unmount();
    assert.equal(root.children.length, 0);
  } finally {
    V.default.unmount();
    V.yearMemory.year = null;
    Date.now = saved.now;
    for (const [k, v] of [['document', saved.document], ['requestAnimationFrame', saved.raf],
      ['cancelAnimationFrame', saved.caf]]) {
      if (v === undefined) delete globalThis[k];
      else globalThis[k] = v;
    }
  }
});

// ---- the month chart's maths -------------------------------------------------------------------------------------

test('chart scale: nice steps (1 · 2 · 2.5 · 5 × 10ⁿ), 10 % headroom, at most 5 gridlines', () => {
  assert.deepEqual([0.3, 1, 1.2, 2.2, 4, 7, 53, 120, 0, -1, NaN].map(C.niceStep), [0.5, 1, 2, 2.5, 5, 10, 100, 200, 1, 1, 1]);
  assert.deepEqual(C.axisTicks(212), { step: 50, top: 250, ticks: [50, 100, 150, 200, 250] });
  assert.deepEqual(C.axisTicks(43.2), { step: 10, top: 50, ticks: [10, 20, 30, 40, 50] });
  assert.deepEqual(C.axisTicks(3.2), { step: 1, top: 4, ticks: [1, 2, 3, 4] });
  assert.deepEqual(C.axisTicks(0.8), { step: 0.2, top: 1, ticks: [0.2, 0.4, 0.6, 0.8, 1] });
  assert.deepEqual(C.axisTicks(0), { step: 0.2, top: 1, ticks: [0.2, 0.4, 0.6, 0.8, 1] });
  for (const max of [0.07, 1.5, 9.9, 64, 99, 100, 333, 1250, 18_000]) {
    const a = C.axisTicks(max);
    assert.ok(a.ticks.length <= C.MAX_TICKS && a.top >= max * 1.1 - 1e-9, `${max}: ${JSON.stringify(a)}`);
  }
  assert.deepEqual([50, 2.5, 0.25, 0.30000000000000004, 1000].map(C.tickText), ['50', '2.5', '0.25', '0.3', '1000']);
});

test('chart scrub: the slot under the finger, never a month that has not begun', () => {
  const g = { left: 30, slot: 25, last: 10 };
  assert.equal(C.scrubIndex(30, g), 0);
  assert.equal(C.scrubIndex(54.9, g), 0);
  assert.equal(C.scrubIndex(55, g), 1);
  assert.equal(C.scrubIndex(10, g), 0);
  assert.equal(C.scrubIndex(330, g), 10, 'December is still ahead');
  assert.equal(C.scrubIndex(330, { ...g, last: 11 }), 11);
  assert.equal(C.scrubIndex(NaN, g), 0);
});

// ---- wiring: route, Progress, precache, copy, spec ----------------------------------------------------------------

test('route #/year: a simple route under the Progress tab; Back goes to Progress; a ride pins #/ride', () => {
  assert.ok(app.ROUTES.includes('year'));
  assert.deepEqual(app.parseRoute('#/year'), { route: 'year', view: 'year', id: null, query: {}, unknown: false });
  assert.equal(app.routeHash(app.parseRoute('#/year')), '#/year');
  assert.equal(app.parseRoute('#/year/2026').unknown, true);
  assert.equal(app.tabFor('year'), '#/progress');
  assert.equal(app.parentHash(app.parseRoute('#/year')), '#/progress');
  assert.equal(app.parentHash(app.parseRoute('#/year'), { rideActive: true }), '#/ride');
  assert.equal(app.redirectFor(app.parseRoute('#/year'), { rideActive: true }), '#/ride');
  assert.equal(app.redirectFor(app.parseRoute('#/year'), { rideActive: false }), null);
  assert.match(read('js/app.js'), /year: '\.\/ui\/views\/year\.js'/);
  const view = V.default;
  assert.equal(view.id, 'year');
  assert.equal(typeof view.mount, 'function');
  assert.equal(typeof view.unmount, 'function');
});

test('Progress shows the card with one line, right after the streaks; the modules are precached', () => {
  const src = read('js/ui/views/progress.js');
  const streaks = src.indexOf('this.streaksCard(rides, settings, now),');
  const hook = src.indexOf('yearCard(this.ctx, rides, now),');
  const load = src.indexOf('this.loadCard(rides, now),');
  assert.ok(streaks > 0 && streaks < hook && hook < load, 'yearCard between the streaks and Fitness & form');
  assert.match(src, /import \{ yearCard \} from '\.\/year\.js';/);
  const sw = read('sw.js');
  for (const f of ['./js/ride/year-review.js', './js/ui/year-chart.js', './js/ui/views/year.js']) assert.ok(sw.includes(`'${f}'`), f);
  for (const fn of ['shell', 'label', 'textWidth', 'hline', 'topRounded', 'hairline']) {
    assert.equal(typeof charts[fn], 'function', `charts.js shares ${fn}`);
  }
});

test('copy: every key the year modules use exists; every year.* string is in the UX §9 copy deck', () => {
  const keys = new Set();
  for (const f of ['js/ui/views/year.js', 'js/ui/year-chart.js', 'js/ride/year-review.js']) {
    for (const m of read(f).matchAll(/\bt(?:Parts|List)?\(\s*'([A-Za-z0-9_.-]+)'/g)) keys.add(m[1]);
  }
  assert.ok(keys.size >= 20, `scanned ${keys.size} keys`);
  assert.deepEqual([...keys].filter((k) => typeof STRINGS[k] !== 'string'), []);
  const ux = read('docs/UX_SPEC.md');
  const deck = ux.slice(ux.indexOf('\n## 9. Copy deck'), ux.indexOf('\n## 10. Charts'));
  for (const k of Object.keys(STRINGS).filter((s) => s.startsWith('year.'))) assert.ok(deck.includes(`\`${k}\``), k);
  assert.equal(t('year.title.sofar', { year: '2026' }), '2026 so far');
  assert.equal(t('year.chart.readout', { month: 'October', distance: '212 km', rides: '14 rides' }),
    'October · 212 km · 14 rides');
  assert.doesNotMatch(Object.entries(STRINGS).filter(([k]) => k.startsWith('year.')).map(([, v]) => v).join(' '), /!/);
});

test('UX_SPEC §7.31 and ARCHITECTURE D27 describe the feature; the CSS block uses tokens only', () => {
  const ux = read('docs/UX_SPEC.md');
  assert.match(ux, /\n### 7\.31 Year in review \(1\.4/);
  assert.match(read('docs/ARCHITECTURE.md'), /\n- \*\*D27 Year in review \(1\.4\)\.\*\*/);
  const css = read('css/app.css');
  const block = css.slice(css.indexOf('/* 1.4 Year in review'), css.indexOf('/* Onboarding overlay */'));
  assert.ok(block.length > 200, 'one commented block');
  assert.doesNotMatch(block, /#[0-9A-Fa-f]{3,8}\b|rgb\(\s*\d/, 'no literal colours: both themes come from the tokens');
});

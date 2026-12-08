// 1.4 monthly challenge (run: node --test tests/challenge.test.mjs; UX_SPEC §5.4.1, §5.6, §7.29, ARCHITECTURE §10
// D25): js/core/challenge.js — local month boundaries around midnight and the DST changes, days left, the rounding
// steps, imperial targets, no history, whole months only (not the first ride's), demo rides, a ride crossing one or
// two levels, past months — and js/ui/challenge.js: the Progress card's copy, the numbers as shown, the summary header
// and its priority, the achievement card, plus the copy in UX_SPEC and the hooks. Time zone pinned to Berlin before
// the modules load, so the DST months are real.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

process.env.TZ = 'Europe/Berlin';
const C = await import('../js/core/challenge.js');
const U = await import('../js/ui/challenge.js');
const D = await import('../js/ui/views/detail.js');
const M = await import('../js/ride/metrics.js');
const { STRINGS, t } = await import('../js/ui/strings.js');
const { KM_PER_MI } = await import('../js/core/format.js');

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const at = (y, mo, d, h = 18, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
const MI = KM_PER_MI * 1000;
let nextId = 0;

/** A saved ride as the history list returns it: Sam on the Toputure TEB6, `km` of distance (null = none). */
function ride(startedAt, km = 20, { demo = false, id = null, mi = false } = {}) {
  nextId += 1;
  const m = km === null ? null : km * (mi ? MI : 1000);
  return { id: id ?? `r${nextId}`, startedAt, source: demo ? 'sim' : 'bike', name: "Sam's evening ride",
    summary: { movingSec: 1800, distanceM: m } };
}

/** Rides of `kms` (one per entry) on consecutive days of a month, from the 2nd at 18:00. */
const month = (y, mo, kms, opts) => kms.map((km, i) => ride(at(y, mo, 2 + i), km, opts));

test('time zone is pinned for the DST months', () => {
  assert.equal(new Date(2026, 9, 24, 12).getTimezoneOffset(), -120, 'summer time until 25 Oct 2026');
  assert.equal(new Date(2026, 9, 25, 12).getTimezoneOffset(), -60);
  assert.equal(new Date(2026, 2, 29, 12).getTimezoneOffset(), -120, 'summer time from 29 Mar 2026');
});

// ---- calendar ---------------------------------------------------------------------------------------------------

test('months are local: 31 Oct 23:59 is October, 1 Nov 00:00 November (an hour that is still October in UTC)', () => {
  const lastMinute = at(2026, 10, 31, 23, 59);
  const midnight = at(2026, 11, 1, 0, 0);
  assert.equal(C.monthKey(lastMinute), '2026-10');
  assert.equal(C.monthKey(midnight), '2026-11');
  assert.equal(new Date(midnight).getUTCMonth(), 9, 'UTC still says October');
  assert.equal(C.monthStart(lastMinute), at(2026, 10, 1, 0, 0));
  assert.equal(C.monthStart(midnight), midnight);
  assert.equal(C.monthStart(midnight, -1), at(2026, 10, 1, 0, 0));
  assert.equal(C.monthStart(at(2026, 1, 15), -1), at(2025, 12, 1, 0, 0), 'across a year');
  assert.equal(C.monthStart(at(2026, 12, 31, 23, 59), 1), at(2027, 1, 1, 0, 0));
  assert.equal(C.monthKey(Number.NaN), null);
  assert.equal(C.monthKey(null), null);
});

test('a month with a DST change still starts and ends at local midnight (built from dates, not 24-hour steps)', () => {
  const oct = C.monthChallenge([ride(at(2026, 10, 31, 23, 30), 40), ride(at(2026, 11, 1, 0, 0), 7)], at(2026, 10, 20));
  assert.equal(oct.start, at(2026, 10, 1, 0, 0));
  assert.equal(oct.end, at(2026, 11, 1, 0, 0));
  assert.equal(oct.end - oct.start, (31 * 24 + 1) * 3_600_000, 'October 2026 has one 25-hour day');
  assert.equal(oct.distance, 40, 'the 1 Nov 00:00 ride is November');
  const apr = C.monthChallenge([ride(at(2026, 3, 31, 23, 59), 5), ride(at(2026, 4, 1, 0, 30), 9)], at(2026, 4, 2));
  assert.equal(apr.start, at(2026, 4, 1, 0, 0));
  assert.equal(apr.distance, 9, '00:30 on 1 April (still 31 March in UTC) is April');
});

test('daysLeft: today included — 5 on 26 Nov, 1 on the last day; DST days and February', () => {
  assert.equal(C.daysLeft(at(2026, 11, 26, 9, 30)), 5);
  assert.equal(C.daysLeft(at(2026, 11, 30, 23, 59)), 1);
  assert.equal(C.daysLeft(at(2026, 12, 1, 0, 0)), 31);
  assert.equal(C.daysLeft(at(2026, 10, 25, 0, 30)), 7, '25 Oct 2026: 25 hours long');
  assert.equal(C.daysLeft(at(2026, 10, 25, 23, 30)), 7);
  assert.equal(C.daysLeft(at(2026, 3, 29, 12)), 3, '29 Mar 2026: 23 hours long');
  assert.equal(C.daysLeft(at(2026, 2, 28)), 1);
  assert.equal(C.daysLeft(at(2028, 2, 28)), 2, 'a leap year');
});

// ---- rounding and targets ----------------------------------------------------------------------------------------

test('roundGold: up to 10 up to 100, to 25 up to 500, to 50 above; never below 20', () => {
  const cases = [[0.1, 20], [10, 20], [20, 20], [20.01, 30], [37.5, 40], [91, 100], [100, 100], [100.01, 125],
    [125, 125], [187.5, 200], [200, 200], [200.4, 225], [499, 500], [500, 500], [500.01, 550], [550, 550],
    [612.5, 650], [1001, 1050]];
  for (const [raw, gold] of cases) assert.equal(C.roundGold(raw), gold, `raw ${raw}`);
  assert.equal(C.roundGold(200 + 3e-14), 200, 'float noise never bumps an exact step');
  assert.equal(C.roundGold(Number.NaN), 20);
  assert.equal(C.roundGold(-5), 20);
});

test('challengeTargets: gold = base × 1.25 rounded up; silver 75 %, bronze 50 %, both rounded to 5 (halves up)', () => {
  const t3 = (base) => {
    const x = C.challengeTargets(base);
    return [x.bronze, x.silver, x.gold];
  };
  assert.deepEqual(t3(160), [100, 150, 200], 'the agreed example: December: 200 km');
  assert.deepEqual(t3(100), [65, 95, 125], '62.5 → 65, 93.75 → 95');
  assert.deepEqual(t3(80), [50, 75, 100]);
  assert.deepEqual(t3(30), [20, 30, 40]);
  assert.deepEqual(t3(20), [15, 25, 30], '22.5 → 25');
  assert.deepEqual(t3(4), [10, 15, 20], 'the smallest challenge');
  assert.deepEqual(t3(140), [90, 130, 175], '87.5 → 90, 131.25 → 130');
  assert.deepEqual(t3(401), [275, 415, 550]);
  assert.equal(C.challengeTargets(160).fallback, false);
  for (let base = 0.5; base < 2000; base += 0.5) {
    const x = C.challengeTargets(base);
    assert.ok(x.bronze < x.silver && x.silver < x.gold, `distinct levels at base ${base}`);
    assert.ok(x.gold >= base * 1.25 - 1e-9, `gold is never below the raw value at base ${base}`);
    assert.equal(x.bronze % 5, 0);
    assert.equal(x.silver % 5, 0);
  }
});

test('no distance to go on → the starter challenge: 50 / 100 / 150 km, 30 / 60 / 90 mi', () => {
  for (const base of [null, 0, undefined, Number.NaN]) {
    assert.deepEqual(C.challengeTargets(base), { bronze: 50, silver: 100, gold: 150, fallback: true });
    assert.deepEqual(C.challengeTargets(base, 'imperial'), { bronze: 30, silver: 60, gold: 90, fallback: true });
  }
  const none = C.monthChallenge([], at(2026, 12, 5));
  assert.deepEqual([none.targets.gold, none.targets.fallback, none.base, none.months, none.distance, none.level],
    [150, true, null, 0, 0, null]);
});

test('imperial: the same steps in miles, from distances in metres (no float bump at an exact step)', () => {
  const rides = [...month(2026, 9, [160], { mi: true }), ...month(2026, 10, [160], { mi: true }),
    ...month(2026, 11, [160], { mi: true }), ...month(2026, 12, [60, 3.7], { mi: true })];
  const dec = C.monthChallenge(rides, at(2026, 12, 20), { units: 'imperial' });
  assert.ok(Math.abs(dec.base - 160) < 1e-9);
  assert.deepEqual([dec.targets.bronze, dec.targets.silver, dec.targets.gold], [100, 150, 200]);
  assert.ok(Math.abs(dec.distance - 63.7) < 1e-9);
  assert.equal(dec.level, null);
  const km = C.monthChallenge(rides, at(2026, 12, 20));
  assert.deepEqual([km.targets.gold, km.level], [325, null], '160 mi = 257.5 km → 321.9 → 325 km');
  const exact = C.monthChallenge([...rides, ...month(2026, 12, [36.3], { mi: true })], at(2026, 12, 20),
    { units: 'imperial' });
  assert.equal(exact.level, 'bronze', '100 mi exactly reaches bronze');
});

// ---- months and history ------------------------------------------------------------------------------------------

test('the base averages the three months before, whole months only (not the first ride\'s month or earlier)', () => {
  const rides = [...month(2026, 8, [12]), ...month(2026, 9, [40, 40, 40]), ...month(2026, 10, [60, 60]),
    ...month(2026, 11, [100, 80, 60]), ...month(2026, 12, [25])];
  const dec = C.monthChallenge(rides, at(2026, 12, 10));
  assert.equal(dec.months, 3);
  assert.equal(dec.base, (120 + 120 + 240) / 3);
  assert.deepEqual([dec.targets.bronze, dec.targets.silver, dec.targets.gold], [100, 150, 200]);
  const oct = C.monthChallenge(rides, at(2026, 10, 10));
  assert.deepEqual([oct.months, oct.base], [1, 120], 'first ride in August: only September is a whole month');
  assert.deepEqual([oct.targets.bronze, oct.targets.silver, oct.targets.gold], [75, 115, 150]);
  const sep = C.monthChallenge(rides, at(2026, 9, 10));
  assert.deepEqual([sep.months, sep.targets.fallback, sep.targets.gold], [0, true, 150],
    'the month after the first one: August was only part of a month → starter');
  const aug = C.monthChallenge(rides, at(2026, 8, 10));
  assert.deepEqual([aug.months, aug.targets.fallback, aug.level], [0, true, null], 'the first month: starter');
  const gap = C.monthChallenge([...month(2026, 5, [30]), ...month(2026, 9, [90])], at(2026, 10, 1));
  assert.deepEqual([gap.months, gap.base], [3, 30], 'a rider back from a break: empty months count as 0');
  const noDistance = C.monthChallenge([...month(2026, 10, [null]), ...month(2026, 11, [null, null])],
    at(2026, 12, 3));
  assert.deepEqual([noDistance.months, noDistance.targets.fallback], [1, true], 'rides without distance: starter');
});

test('demo rides never count: not for the distance, the base or the first month', () => {
  const real = [...month(2026, 10, [5]), ...month(2026, 11, [100, 60]), ...month(2026, 12, [30])];
  const demo = [...month(2026, 8, [500], { demo: true }), ...month(2026, 10, [300], { demo: true }),
    ...month(2026, 12, [90, 90], { demo: true })];
  const a = C.monthChallenge(real, at(2026, 12, 20));
  const b = C.monthChallenge([...real, ...demo], at(2026, 12, 20));
  assert.deepEqual(b, a);
  assert.deepEqual([a.months, a.base, a.targets.gold, a.distance], [1, 160, 200, 30]);
  assert.equal(C.monthDistances(demo).firstMonth, null);
  for (const r of [...real, ...demo]) assert.equal(M.isDemoRide(r), r.source === 'sim', 'same rule as metrics');
});

test('levelOf / nextLevel: the highest level reached (a target counts when reached exactly)', () => {
  const tg = { bronze: 100, silver: 150, gold: 200 };
  assert.equal(C.levelOf(0, tg), null);
  assert.equal(C.levelOf(99.99, tg), null);
  assert.equal(C.levelOf(100, tg), 'bronze');
  assert.equal(C.levelOf(149.9, tg), 'bronze');
  assert.equal(C.levelOf(150, tg), 'silver');
  assert.equal(C.levelOf(612, tg), 'gold');
  assert.equal(C.levelOf(Number.NaN, tg), null);
  assert.deepEqual([null, 'bronze', 'silver', 'gold'].map(C.nextLevel), ['bronze', 'silver', 'gold', null]);
});

test('challengeOverview: this month with its days left, and past months oldest first from the first ride on', () => {
  const rides = [...month(2026, 3, [30]), ...month(2026, 6, [120, 100]), ...month(2026, 7, [45]),
    ...month(2026, 9, [80, 70]), ...month(2026, 11, [60]), ...month(2026, 12, [12.34])];
  const now = at(2026, 12, 27, 9);
  const o = C.challengeOverview(rides, { now });
  assert.equal(o.current.key, '2026-12');
  assert.equal(o.current.daysLeft, 5);
  assert.ok(Math.abs(o.current.distance - 12.34) < 1e-9);
  assert.deepEqual(o.past.map((m) => m.key), ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11']);
  assert.deepEqual(o.past.map((m) => m.level), ['gold', null, null, 'gold', null, 'silver']);
  assert.deepEqual(o.past.map((m) => m.targets.gold), [150, 100, 125, 125, 90, 70]);
  const june = o.past[0];
  assert.deepEqual([june.months, june.base, june.targets.gold, june.distance], [2, null, 150, 220],
    'computed the same way: April and May (March, the first month, left out) had no distance → starter');
  const july = o.past[1];
  assert.deepEqual([july.months, Math.round(july.base * 100) / 100], [3, 73.33], 'April, May and June ÷ 3');
  const fresh = C.challengeOverview([...month(2026, 11, [10]), ...month(2026, 12, [5])], { now });
  assert.deepEqual(fresh.past.map((m) => m.key), ['2026-11'], 'only months from the first ride on');
  assert.deepEqual(C.challengeOverview([], { now }).past, []);
  assert.equal(C.challengeOverview(rides, { now, history: 2 }).past.length, 2);
});

// ---- a ride that reaches a level ---------------------------------------------------------------------------------

/** Sep–Nov average 160 km → December: bronze 100, silver 150, gold 200. */
const BASE = [...month(2026, 9, [160]), ...month(2026, 10, [160]), ...month(2026, 11, [160])];

test('rideChallenge: the levels a ride crossed in the month it started in', () => {
  const before = month(2026, 12, [50, 40]);
  const r = ride(at(2026, 12, 9), 15);
  const c = C.rideChallenge(r, [...BASE, ...before, r]);
  assert.deepEqual([c.key, c.from, c.to, c.crossed], ['2026-12', null, 'bronze', ['bronze']]);
  assert.deepEqual([c.before, c.after], [90, 105]);
  assert.deepEqual([c.targets.bronze, c.targets.silver, c.targets.gold], [100, 150, 200]);
  assert.deepEqual(C.rideChallenge(r, [...BASE, ...before]), c, 'with or without the ride in the list');
  assert.equal(C.rideChallenge(ride(at(2026, 12, 9), 5), [...BASE, ...before]), null, 'no new level');
});

test('rideChallenge: one ride crossing two levels reaches the higher one', () => {
  const r = ride(at(2026, 12, 10), 60);
  const c = C.rideChallenge(r, [...BASE, ...month(2026, 12, [50, 45]), r]);
  assert.deepEqual([c.from, c.to, c.crossed], [null, 'silver', ['bronze', 'silver']]);
  const big = ride(at(2026, 12, 3), 210);
  assert.deepEqual(C.rideChallenge(big, [...BASE, big]).crossed, ['bronze', 'silver', 'gold']);
  const exact = ride(at(2026, 12, 10), 55);
  assert.equal(C.rideChallenge(exact, [...BASE, ...month(2026, 12, [50, 45])]).to, 'silver', '150 km exactly');
});

test('rideChallenge: later rides, other months and demo rides are not "before"; demo, no distance → null', () => {
  const r = ride(at(2026, 12, 15), 30);
  const later = ride(at(2026, 12, 20), 500);
  const august = ride(at(2026, 8, 31, 23, 59), 500);   // earlier, but another month (and outside the base)
  const demoBefore = ride(at(2026, 12, 14), 500, { demo: true });
  const c = C.rideChallenge(r, [...BASE, ...month(2026, 12, [40, 40]), later, august, demoBefore]);
  assert.deepEqual([c.before, c.after, c.to], [80, 110, 'bronze']);
  assert.equal(c.targets.gold, 200, 'August is not one of the three months before December');
  assert.equal(C.rideChallenge(ride(at(2026, 12, 15), 300, { demo: true }), BASE), null, 'a demo ride');
  assert.equal(C.rideChallenge(ride(at(2026, 12, 15), null), BASE), null, 'no distance');
  assert.equal(C.rideChallenge(ride(at(2026, 12, 15), 0), BASE), null);
  assert.equal(C.rideChallenge(null, BASE), null);
  const first = ride(at(2026, 12, 2), 60);
  assert.deepEqual(C.rideChallenge(first, [first]).crossed, ['bronze'], 'the first ride ever: the starter challenge');
});

// ---- the Progress card -------------------------------------------------------------------------------------------

test('card model: "December: 200 km", "120 km so far · 5 days left", the bar, the legend and the next level', () => {
  const rides = [...BASE, ...month(2026, 12, [50, 40, 30])];
  const m = U.challengeCardModel(rides, { now: at(2026, 12, 27, 9) });
  assert.equal(m.title, 'December: 200 km');
  assert.equal(m.sub, '120 km so far · 5 days left');
  assert.deepEqual([m.unit, m.gold, m.value, m.level], ['km', 200, 120, 'bronze']);
  assert.equal(m.p, 0.6);
  assert.equal(m.bar, '120 of 200 km this month');
  assert.equal(m.next, 'Bronze reached · 30 km to silver');
  assert.deepEqual(m.levels.map((l) => [l.level, l.name, l.km, l.pos, l.reached]), [
    ['bronze', 'Bronze', '100 km', 0.5, true], ['silver', 'Silver', '150 km', 0.75, false],
    ['gold', 'Gold', '200 km', 1, false]]);
  assert.deepEqual(m.levels.map((l) => l.sr), ['Bronze, 100 km, reached', 'Silver, 150 km', 'Gold, 200 km']);
  const last = U.challengeCardModel(rides, { now: at(2026, 12, 31, 20) });
  assert.equal(last.sub, '120 km so far · Last day');
});

test('card model: no medal yet, silver, gold; a fresh rider gets the starter challenge and no history row', () => {
  const now = at(2026, 12, 8, 12);
  const none = U.challengeCardModel([...BASE, ...month(2026, 12, [45.37])], { now });
  assert.deepEqual([none.sub, none.next], ['45.3 km so far · 24 days left', '54.7 km to bronze']);
  const silver = U.challengeCardModel([...BASE, ...month(2026, 12, [100, 52])], { now });
  assert.equal(silver.next, 'Silver reached · 48 km to gold');
  const gold = U.challengeCardModel([...BASE, ...month(2026, 12, [150, 80])], { now });
  assert.deepEqual([gold.level, gold.next, gold.p], ['gold', 'Gold reached — all three medals', 1]);
  assert.ok(gold.levels.every((l) => l.reached));
  const fresh = U.challengeCardModel([], { now });
  assert.deepEqual([fresh.title, fresh.sub, fresh.next, fresh.history.length],
    ['December: 150 km', '0 km so far · 24 days left', '50 km to bronze', 0]);
  const demoOnly = U.challengeCardModel(month(2026, 12, [80], { demo: true }), { now });
  assert.deepEqual([demoOnly.value, demoOnly.history.length], [0, 0], 'demo rides never count');
});

test('card model: the last months\' medals with "—" for none, and their screen-reader labels', () => {
  // June is the first month and July the next (both starter 50 / 100 / 150); then each month from the whole months
  // before it, exactly as its own card was
  const rides = [...month(2026, 6, [30]), ...month(2026, 7, [120]), ...month(2026, 8, [5]), ...month(2026, 9, [60]),
    ...month(2026, 11, [85.55])];
  const m = U.challengeCardModel(rides, { now: at(2026, 12, 4) });
  const short = (ms) => new Intl.DateTimeFormat('en-GB', { month: 'short' }).format(ms);
  assert.deepEqual(m.history.map((c) => [c.short, c.level, c.word]), [
    [short(at(2026, 6, 1)), null, '—'], ['Jul', 'silver', 'Silver'], ['Aug', null, '—'],
    [short(at(2026, 9, 1)), 'silver', 'Silver'], ['Oct', null, '—'], ['Nov', 'gold', 'Gold']]);
  assert.equal(m.history[0].sr, 'June 2026: No medal, 30 of 150 km');
  assert.equal(m.history[1].sr, 'July 2026: Silver, 120 of 150 km');
  assert.equal(m.history[2].sr, 'August 2026: No medal, 5 of 150 km', 'July alone: 120 → gold 150');
  assert.equal(m.history[3].sr, 'September 2026: Silver, 60 of 80 km', '(120 + 5) ÷ 2 = 62.5 → gold 80');
  assert.equal(m.history[5].sr, 'November 2026: Gold, 85.5 of 30 km');
});

test('card model: imperial riders read miles everywhere', () => {
  const rides = [...month(2026, 9, [100], { mi: true }), ...month(2026, 10, [100], { mi: true }),
    ...month(2026, 11, [100], { mi: true }), ...month(2026, 12, [70], { mi: true })];
  const m = U.challengeCardModel(rides, { now: at(2026, 12, 27), units: 'imperial' });
  assert.deepEqual([m.title, m.sub, m.next, m.unit], ['December: 125 mi', '70 mi so far · 5 days left',
    'Bronze reached · 25 mi to silver', 'mi']);
  assert.deepEqual(m.levels.map((l) => l.km), ['65 mi', '95 mi', '125 mi']);
  assert.equal(m.bar, '70 of 125 mi this month');
  assert.equal(m.history.at(-1).sr, 'November 2026: Silver, 100 of 125 mi', 'October alone (September: first month)');
  const fresh = U.challengeCardModel([], { now: at(2026, 12, 27), units: 'imperial' });
  assert.deepEqual([fresh.title, fresh.next], ['December: 90 mi', '30 mi to bronze']);
});

test('numbers as shown: rounded down (never a level early), what is left adds up and never falls short', () => {
  assert.equal(U.shownDistance(99.96), 99.9);
  assert.equal(U.shownDistance(100.4), 100);
  assert.equal(U.shownDistance(149.99), 149);
  assert.equal(U.shownDistance(45.37), 45.3);
  assert.equal(U.shownDistance(7242.048 / MI), 4.5, '4.5 mi from metres: no float drop to 4.4');
  assert.equal(U.shownDistance(0), 0);
  assert.equal(U.shownDistance(Number.NaN), 0);
  assert.deepEqual([U.fmtShown(30), U.fmtShown(45.3), U.fmtShown(4.700000000000003), U.fmtShown(0)],
    ['30', '45.3', '4.7', '0']);
  assert.equal(U.leftTo(150, 120), 30);
  assert.equal(U.leftTo(50, 45.3), 4.7);
  assert.equal(U.leftTo(550, 45.3), 505, 'from 100 up: whole units, rounded up');
  assert.equal(U.leftTo(100, 120), 0);
  const tg = { bronze: 100, silver: 150, gold: 200 };
  for (let v = 0; v < 260; v += 0.37) {
    const shown = U.shownDistance(v);
    assert.ok(shown <= v + 1e-6, `shown ${shown} ≤ ${v}`);
    assert.equal(C.levelOf(shown, tg), C.levelOf(v, tg), `the level of ${v} as shown`);
  }
});

// ---- the summary --------------------------------------------------------------------------------------------------

test('summary header: "December challenge · Silver reached" with the existing celebration look', () => {
  const r = ride(at(2026, 12, 10), 62);
  const rides = [...BASE, ...month(2026, 12, [50, 40]), r];
  const cel = U.challengeCelebration(C.rideChallenge(r, rides));
  assert.deepEqual(cel, { level: 'challenge', icon: 'route', over: 'December challenge', title: 'Silver reached',
    est: false, line: '152 km so far · 48 km to gold' });
  const celebrate = (one, rides, opts) => U.challengeCelebration(C.rideChallenge(one, rides, opts));
  const bronze = celebrate(ride(at(2026, 12, 10), 15), [...BASE, ...month(2026, 12, [90])]);
  assert.deepEqual([bronze.title, bronze.line], ['Bronze reached', '105 km so far · 45 km to silver']);
  const gold = celebrate(ride(at(2026, 12, 20), 60), [...BASE, ...month(2026, 12, [100, 45])]);
  assert.deepEqual([gold.title, gold.line], ['Gold reached', '205 km so far · all three medals']);
  const imp = celebrate(ride(at(2026, 12, 20), 70, { mi: true }), [...BASE, ...month(2026, 12, [10], { mi: true })],
    { units: 'imperial' });
  assert.deepEqual([imp.title, imp.line], ['Bronze reached', '80 mi so far · 15 mi to silver'],
    'Sep–Nov 160 km = 99.4 mi → gold 125, silver 95, bronze 65 mi');
  assert.equal(U.challengeCelebration(null), null);
});

test('summary header priority: PR › goal › weekly goal › challenge › streak › plain; demo rides stay plain', () => {
  const r = ride(at(2026, 12, 10), 15);
  const rides = [...BASE, ...month(2026, 12, [90]), r];
  const header = (achievements, extra = {}) => U.challengeHeader(
    D.celebrationModel({ ...r, ...extra, achievements }, { plainTitle: 'Nice ride.' }), { ...r, ...extra }, rides);
  assert.equal(header([]).level, 'challenge');
  assert.equal(header([{ type: 'streak', key: 'days', value: 7, prev: 6, best: 9 }]).level, 'challenge');
  assert.equal(header([{ type: 'week', key: 'week', value: 150, prev: 120, goal: 150, spareDays: 3 }]).level, 'week');
  assert.equal(header([{ type: 'goal', key: 'time', value: 1800, delta: 60 }]).level, 'goal');
  assert.equal(header([{ type: 'pr', key: 'power1200', value: 196, prev: 187, delta: 9, rank: 1 }]).level, 'pr');
  const demo = header([], { source: 'sim' });
  assert.deepEqual([demo.level, demo.title], ['plain', 'Demo ride.']);
  const quiet = U.challengeHeader(D.celebrationModel({ ...r, achievements: [] }, { plainTitle: 'Nice ride.' }),
    ride(at(2026, 12, 10), 2), BASE);
  assert.deepEqual([quiet.level, quiet.title], ['plain', 'Nice ride.'], 'no level reached: unchanged');
});

test('achievement strip: the challenge card after PR, goal and weekly goal, before streaks', () => {
  const r = ride(at(2026, 12, 10), 62);
  const rides = [...BASE, ...month(2026, 12, [50, 40]), r];
  const card = U.challengeAchievement(C.rideChallenge(r, rides));
  assert.deepEqual(card, { type: 'challenge', icon: 'route', k: 'December challenge', v: 'Silver', est: false,
    d: '152 km so far' });
  const imperial = U.challengeAchievement(C.rideChallenge(r, rides, { units: 'imperial' }));
  assert.deepEqual([imperial.v, imperial.d], ['Bronze', '94.4 mi so far'],
    'in miles the same rides reach bronze (65 mi), not silver (95 mi): 152 km = 94.4 mi');
  const full = { ...r, sources: { power: 'estimate' }, goal: { type: 'time', value: 1800, zone: null }, achievements: [
    { type: 'streak', key: 'days', value: 3, prev: 2, best: 5 }, { type: 'goal', key: 'time', value: 1800, delta: 60 },
    { type: 'pr', key: 'longestRide', value: 1930, prev: 1805, delta: 125, rank: 1 },
    { type: 'week', key: 'week', value: 150, prev: 120, goal: 150, spareDays: 2 }] };
  const types = U.withChallengeCard(D.achievementCards(full), full, rides).map((c) => c.type);
  assert.deepEqual(types, ['pr', 'goal', 'week', 'challenge', 'streak']);
  assert.deepEqual(U.withChallengeCard([], r, rides).map((c) => c.type), ['challenge']);
  const plainCards = D.achievementCards(full);
  assert.deepEqual(U.withChallengeCard(plainCards, ride(at(2026, 12, 10), 1), BASE), plainCards, 'no level: unchanged');
  assert.deepEqual(U.withChallengeCard(null, r, rides).map((c) => c.type), ['challenge']);
});

// ---- copy, spec and hooks ------------------------------------------------------------------------------------------

test('copy: the strings word for word in UX_SPEC §9 (§9.6, §9.7, §9.9, §9.13); imperial swaps the unit', () => {
  const ux = read('docs/UX_SPEC.md');
  const mine = /^(chal\.|cel\.chal\.|ach\.chal|explain\.challenge\.|sr\.chal)/;
  const keys = Object.keys(STRINGS).filter((k) => mine.test(k));
  assert.equal(keys.length, 29);
  const deck = ux.slice(ux.indexOf('\n## 9. Copy deck'), ux.indexOf('\n## 10. Charts'));
  for (const k of keys) {
    const text = STRINGS[k];
    assert.ok(deck.includes(text), `UX_SPEC §9 has "${text}" (${k})`);
  }
  const ex = (f) => STRINGS[`explain.challenge.${f}`];
  assert.ok(deck.includes(`| \`challenge\` | ${ex('title')} | ${ex('text')} | ${ex('how')} |`), 'the §9.6 row');
  assert.equal(t('chal.goal', { month: 'December', gold: 200, units: 'imperial' }), 'December: 200 mi');
  assert.equal(t('chal.sub', { value: '3', n: 1 }), '3 km so far · Last day');
  assert.doesNotMatch(STRINGS['explain.challenge.how'], /\bkm\b|\bmi\b/, 'units spelt out: reads right in both');
});

test('the explanation names both starter cases: no whole month yet, and whole months without distance', () => {
  // a rider back after three months off has whole months, but nothing in them: the starter, as for a new rider
  const back = C.monthChallenge([...month(2026, 5, [120, 90]), ...month(2026, 6, [150])], at(2026, 10, 5));
  assert.deepEqual([back.months, back.base, back.targets.fallback], [3, null, true]);
  const fresh = C.monthChallenge(month(2026, 10, [40]), at(2026, 11, 5));
  assert.deepEqual([fresh.months, fresh.targets.fallback], [0, true]);
  const how = STRINGS['explain.challenge.how'];
  assert.match(how, /no whole month yet/, 'the new rider');
  assert.match(how, /no distance in those months/, 'the rider back from a break');
  assert.match(how, /50, 100 and 150 kilometres \(30, 60 and 90 miles\)/);
});

test('spec and hooks: §7.29, the §5.4.1 row, D25, PRECACHE and the one-line hooks in Progress and the summary', () => {
  const ux = read('docs/UX_SPEC.md');
  assert.match(ux, /\n### 7\.29 Monthly challenge \(1\.4, ARCHITECTURE §10 D25\)\n/);
  const rules = ux.slice(ux.indexOf('\n### 7.29 '), ux.indexOf('\n## 8. '));
  for (const fact of ['× 1.25', 'to 10', 'to 25', 'to 50', '75 %', '50 %', '50 / 100 / 150 km', '30 / 60 / 90 mi',
    'local time', 'Demo rides', 'first non-demo ride', 'Last day', 'nothing is stored']) {
    assert.ok(rules.includes(fact), `§7.29 says ${fact}`);
  }
  const s541 = ux.slice(ux.indexOf('#### 5.4.1 '), ux.indexOf('#### 5.4.2 '));
  assert.match(s541, /\| 3b Challenge \(1\.4, §7\.29\) \|/);
  assert.match(read('docs/ARCHITECTURE.md'), /\n- \*\*D25 Monthly challenge \(1\.4\)\.\*\*/);
  const sw = read('sw.js');
  assert.match(sw, /'\.\/js\/core\/challenge\.js'/);
  assert.match(sw, /'\.\/js\/ui\/challenge\.js'/);
  const progress = read('js/ui/views/progress.js');
  // 3.0 (D46): built by id, in the 2.x order; shown on #/stats?only=challenges and as rows on Train
  assert.match(progress,
    /goal: \(\) => this\.goalCard\(rides, settings, now\),\n {6}challenge: \(\) => challengeCard\(this\.ctx, rides, settings, now\),/);
  assert.match(progress, /challenges: Object\.freeze\(\['challenge', 'workoutChallenge'\]\)/);
  const detail = read('js/ui/views/detail.js');
  assert.match(detail, /this\.cel = challengeHeader\(this\.cel, ride, this\.rides, this\.units\);/);
  assert.match(detail,
    /withChallengeCard\(achievementCards\(this\.ride, this\.units\), this\.ride, this\.rides, this\.units\)/);
  assert.equal(C.CHALLENGE_RULES.history, 6);
  assert.deepEqual(C.LEVELS, ['bronze', 'silver', 'gold']);
});

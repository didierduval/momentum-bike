// 1.4 monthly challenge (run: node --test tests/challenge.test.mjs; UX_SPEC §5.4.1, §5.6, §7.29, ARCHITECTURE §10
// D25), 4.0.2 in the active minutes of every activity: js/core/challenge.js — local month boundaries around midnight
// and the DST changes, days left, the rounding steps, what counts (every kind, as the weekly goal), no history, whole
// months only (not the first activity's), demos, an activity crossing one or two levels, past months — and
// js/ui/challenge.js: the Progress card's copy, the numbers as shown, the rows, the summary header and its priority, the
// achievement card on every kind's page, plus the copy in UX_SPEC and the hooks. Time zone pinned to Berlin before the
// modules load, so the DST months are real.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

process.env.TZ = 'Europe/Berlin';
const C = await import('../js/core/challenge.js');
const U = await import('../js/ui/challenge.js');
const A = await import('../js/core/activity.js');
const D = await import('../js/ui/views/detail.js');
const SD = await import('../js/ui/views/strength-detail.js');
const I = await import('../js/ride/insights.js');
const M = await import('../js/ride/metrics.js');
const { STRINGS, t } = await import('../js/ui/strings.js');
const { STRINGS: FR } = await import('../js/i18n/fr.js');
const { STRINGS: DE } = await import('../js/i18n/de.js');

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const at = (y, mo, d, h = 18, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
let nextId = 0;

/** A saved ride as the history list returns it: Sam on the Toputure TEB6, `min` minutes of riding (null = none). */
function ride(startedAt, min = 20, { demo = false, id = null } = {}) {
  nextId += 1;
  return { id: id ?? `r${nextId}`, startedAt, source: demo ? 'sim' : 'bike', name: "Sam's evening ride",
    summary: { movingSec: min === null ? null : min * 60, distanceM: 5000 } };
}

const SETS = [1, 2, 3].map(() => ({ ex: 'push-up', mode: 'reps', status: 'done', reps: 10, sec: null }));

/** A record of another kind, `min` minutes of it; a workout exercised that long and rested as long again. */
function other(kind, startedAt, min, { demo = false } = {}) {
  nextId += 1;
  const workout = kind === 'strength';
  return { id: `o${nextId}`, kind, startedAt, source: demo ? 'sim' : 'timer', name: null, achievements: [],
    summary: workout ? { movingSec: min * 120, workSec: min * 60 } : { movingSec: min * 60 },
    ...(workout && { strength: { v: 1, workout: { id: 'own-sam', exercises: [] }, sets: SETS } }) };
}

/** Rides of `mins` (one per entry) on consecutive days of a month, from the 2nd at 18:00. */
const month = (y, mo, mins, opts) => mins.map((min, i) => ride(at(y, mo, 2 + i), min, opts));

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
  assert.equal(oct.minutes, 40, 'the 1 Nov 00:00 ride is November');
  const apr = C.monthChallenge([ride(at(2026, 3, 31, 23, 59), 5), ride(at(2026, 4, 1, 0, 30), 9)], at(2026, 4, 2));
  assert.equal(apr.start, at(2026, 4, 1, 0, 0));
  assert.equal(apr.minutes, 9, '00:30 on 1 April (still 31 March in UTC) is April');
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

// ---- what counts (4.0.2) ----------------------------------------------------------------------------------------

test('4.0.2: every activity counts: a ride, a walk, a machine, cardio, the exercising of a workout (never its rests)', () => {
  const list = [ride(at(2026, 12, 2), 30), other('outdoor', at(2026, 12, 3), 45), other('machine', at(2026, 12, 4), 20),
    other('cardio', at(2026, 12, 5), 10), other('strength', at(2026, 12, 6), 15)];
  const minutes = (records) => C.monthChallenge(records, at(2026, 12, 20)).minutes;
  assert.deepEqual(list.map((r) => minutes([r])), [30, 45, 20, 10, 15]);
  assert.equal(minutes(list), 120);
  const newer = other('climbing', at(2026, 12, 7), 60);
  assert.equal(minutes([...list, newer]), 120, 'a kind from a newer app adds nothing');
  assert.equal(C.monthSeconds([newer]).firstMonth, null);
  assert.deepEqual(list.map((r) => minutes([{ ...r, source: 'sim' }])), [0, 0, 0, 0, 0], 'demos');
});

test('4.0.2: the challenge and the weekly goal add up the same minutes', () => {
  // 7 to 13 December 2026 is one whole week, and nothing else is in the month
  const list = [ride(at(2026, 12, 7), 31), other('outdoor', at(2026, 12, 8), 47), other('machine', at(2026, 12, 9), 22),
    other('strength', at(2026, 12, 10), 13), ride(at(2026, 12, 11), 90, { demo: true })];
  const week = I.weekProgress(list, 150, at(2026, 12, 13, 20));
  assert.equal(week.minutes, 113);
  assert.equal(C.monthChallenge(list, at(2026, 12, 13)).minutes, week.minutes);
});

test('4.0.2: the first month is the first activity\'s, whatever it was', () => {
  const list = [other('outdoor', at(2026, 8, 20), 40), other('strength', at(2026, 9, 5), 100), ride(at(2026, 10, 5), 60)];
  assert.equal(C.monthSeconds(list).firstMonth, at(2026, 8, 1, 0, 0));
  const nov = C.monthChallenge(list, at(2026, 11, 10));
  assert.deepEqual([nov.months, nov.base, nov.targets.gold], [2, 80, 100], 'August is only part of a month; 100 and 60 ÷ 2');
});

// ---- rounding and targets ----------------------------------------------------------------------------------------

test('roundGold: up to 10 up to 100, to 25 up to 500, to 50 above; never below 60', () => {
  const cases = [[0.1, 60], [10, 60], [60, 60], [60.01, 70], [87.5, 90], [91, 100], [100, 100], [100.01, 125],
    [125, 125], [187.5, 200], [200, 200], [200.4, 225], [499, 500], [500, 500], [500.01, 550], [550, 550],
    [612.5, 650], [1001, 1050]];
  for (const [raw, gold] of cases) assert.equal(C.roundGold(raw), gold, `raw ${raw}`);
  assert.equal(C.roundGold(200 + 3e-14), 200, 'float noise never bumps an exact step');
  assert.equal(C.roundGold(Number.NaN), 60);
  assert.equal(C.roundGold(-5), 60);
});

test('challengeTargets: gold = base × 1.25 rounded up; silver 75 %, bronze 50 %, both rounded to 5 (halves up)', () => {
  const t3 = (base) => {
    const x = C.challengeTargets(base);
    return [x.bronze, x.silver, x.gold];
  };
  assert.deepEqual(t3(480), [300, 450, 600], 'eight hours a month ask for ten');
  assert.deepEqual(t3(160), [100, 150, 200]);
  assert.deepEqual(t3(100), [65, 95, 125], '62.5 → 65, 93.75 → 95');
  assert.deepEqual(t3(80), [50, 75, 100]);
  assert.deepEqual(t3(56), [35, 55, 70], '52.5 → 55');
  assert.deepEqual(t3(4), [30, 45, 60], 'the smallest challenge');
  assert.deepEqual(t3(140), [90, 130, 175], '87.5 → 90, 131.25 → 130');
  assert.deepEqual(t3(401), [275, 415, 550]);
  assert.equal(C.challengeTargets(160).fallback, false);
  for (let base = 0.5; base < 5000; base += 0.5) {
    const x = C.challengeTargets(base);
    assert.ok(x.bronze < x.silver && x.silver < x.gold, `distinct levels at base ${base}`);
    assert.ok(x.gold >= base * 1.25 - 1e-9, `gold is never below the raw value at base ${base}`);
    assert.equal(x.bronze % 5, 0);
    assert.equal(x.silver % 5, 0);
  }
});

test('nothing to go on → the starter challenge: 200 / 400 / 600 minutes', () => {
  for (const base of [null, 0, undefined, Number.NaN]) {
    assert.deepEqual(C.challengeTargets(base), { bronze: 200, silver: 400, gold: 600, fallback: true });
  }
  const none = C.monthChallenge([], at(2026, 12, 5));
  assert.deepEqual([none.targets.gold, none.targets.fallback, none.base, none.months, none.minutes, none.level],
    [600, true, null, 0, 0, null]);
});

// ---- months and history ------------------------------------------------------------------------------------------

test('the base averages the three months before, whole months only (not the first activity\'s month or earlier)', () => {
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
  assert.deepEqual([sep.months, sep.targets.fallback, sep.targets.gold], [0, true, 600],
    'the month after the first one: August was only part of a month → starter');
  const aug = C.monthChallenge(rides, at(2026, 8, 10));
  assert.deepEqual([aug.months, aug.targets.fallback, aug.level], [0, true, null], 'the first month: starter');
  const gap = C.monthChallenge([...month(2026, 5, [30]), ...month(2026, 9, [90])], at(2026, 10, 1));
  assert.deepEqual([gap.months, gap.base], [3, 30], 'back from a break: empty months count as 0');
  const noTime = C.monthChallenge([...month(2026, 10, [null]), ...month(2026, 11, [null, null])], at(2026, 12, 3));
  assert.deepEqual([noTime.months, noTime.targets.fallback], [0, true], 'records without a time start nothing');
});

test('the average takes the whole minutes the card shows: odd seconds never lift gold a step', () => {
  const list = [...month(2026, 8, [30]), ...month(2026, 9, [160 + 1 / 60]), ...month(2026, 10, [160 + 59 / 60]),
    ...month(2026, 11, [160])];
  const dec = C.monthChallenge(list, at(2026, 12, 10));
  assert.deepEqual([dec.base, dec.targets.gold], [160, 200], '160, 160 and 160 as shown: 160 × 1.25');
  assert.equal(U.challengeCardModel(list, { now: at(2026, 12, 10) }).history.at(-2).sr, 'October 2026: Silver, 160 of 200 minutes');
});

test('demos never count: not for the minutes, the base or the first month', () => {
  const real = [...month(2026, 10, [5]), ...month(2026, 11, [100, 60]), ...month(2026, 12, [30])];
  const demo = [...month(2026, 8, [500], { demo: true }), ...month(2026, 10, [300], { demo: true }),
    ...month(2026, 12, [90, 90], { demo: true })];
  const a = C.monthChallenge(real, at(2026, 12, 20));
  const b = C.monthChallenge([...real, ...demo], at(2026, 12, 20));
  assert.deepEqual(b, a);
  assert.deepEqual([a.months, a.base, a.targets.gold, a.minutes], [1, 160, 200, 30]);
  assert.equal(C.monthSeconds(demo).firstMonth, null);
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

test('challengeOverview: this month with its days left, and past months oldest first from the first activity on', () => {
  const rides = [...month(2026, 3, [30]), ...month(2026, 6, [120, 100]), ...month(2026, 7, [45]),
    ...month(2026, 9, [80, 70]), ...month(2026, 11, [60]), ...month(2026, 12, [12.5])];
  const now = at(2026, 12, 27, 9);
  const o = C.challengeOverview(rides, { now });
  assert.equal(o.current.key, '2026-12');
  assert.equal(o.current.daysLeft, 5);
  assert.equal(o.current.minutes, 12.5);
  assert.deepEqual(o.past.map((m) => m.key), ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11']);
  assert.deepEqual(o.past.map((m) => m.level), ['bronze', null, null, 'gold', null, 'silver']);
  assert.deepEqual(o.past.map((m) => m.targets.gold), [600, 100, 125, 125, 90, 70]);
  const june = o.past[0];
  assert.deepEqual([june.months, june.base, june.targets.gold, june.minutes], [2, null, 600, 220],
    'computed the same way: April and May (March, the first month, left out) were empty → starter');
  const july = o.past[1];
  assert.deepEqual([july.months, Math.round(july.base * 100) / 100], [3, 73.33], 'April, May and June ÷ 3');
  const fresh = C.challengeOverview([...month(2026, 11, [10]), ...month(2026, 12, [5])], { now });
  assert.deepEqual(fresh.past.map((m) => m.key), ['2026-11'], 'only months from the first activity on');
  assert.deepEqual(C.challengeOverview([], { now }).past, []);
  assert.equal(C.challengeOverview(rides, { now, history: 2 }).past.length, 2);
});

// ---- an activity that reaches a level ----------------------------------------------------------------------------

/** Sep–Nov average 160 minutes → December: bronze 100, silver 150, gold 200. */
const BASE = [...month(2026, 9, [160]), ...month(2026, 10, [160]), ...month(2026, 11, [160])];

test('activityChallenge: the levels an activity crossed in the month it started in', () => {
  const before = month(2026, 12, [50, 40]);
  const r = ride(at(2026, 12, 9), 15);
  const c = C.activityChallenge(r, [...BASE, ...before, r]);
  assert.deepEqual([c.key, c.from, c.to, c.crossed], ['2026-12', null, 'bronze', ['bronze']]);
  assert.deepEqual([c.before, c.after], [90, 105]);
  assert.deepEqual([c.targets.bronze, c.targets.silver, c.targets.gold], [100, 150, 200]);
  assert.deepEqual(C.activityChallenge(r, [...BASE, ...before]), c, 'with or without the ride in the list');
  assert.equal(C.activityChallenge(ride(at(2026, 12, 9), 5), [...BASE, ...before]), null, 'no new level');
});

test('activityChallenge: a walk, a machine session or a workout reaches a level as a ride does', () => {
  const before = month(2026, 12, [50, 40]);
  for (const kind of ['outdoor', 'machine', 'cardio', 'strength']) {
    const r = other(kind, at(2026, 12, 9), 15);
    const c = C.activityChallenge(r, [...BASE, ...before, r]);
    assert.deepEqual([c?.before, c?.after, c?.to], [90, 105, 'bronze'], kind);
  }
  assert.equal(C.activityChallenge(other('climbing', at(2026, 12, 9), 15), [...BASE, ...before]), null, 'an unknown kind');
});

test('activityChallenge: one activity crossing two levels reaches the higher one', () => {
  const r = ride(at(2026, 12, 10), 60);
  const c = C.activityChallenge(r, [...BASE, ...month(2026, 12, [50, 45]), r]);
  assert.deepEqual([c.from, c.to, c.crossed], [null, 'silver', ['bronze', 'silver']]);
  const big = ride(at(2026, 12, 3), 210);
  assert.deepEqual(C.activityChallenge(big, [...BASE, big]).crossed, ['bronze', 'silver', 'gold']);
  const exact = ride(at(2026, 12, 10), 55);
  assert.equal(C.activityChallenge(exact, [...BASE, ...month(2026, 12, [50, 45])]).to, 'silver', '150 minutes exactly');
});

test('activityChallenge: later ones, other months and demos are not "before"; a demo or no time → null', () => {
  const r = ride(at(2026, 12, 15), 30);
  const later = ride(at(2026, 12, 20), 500);
  const august = ride(at(2026, 8, 31, 23, 59), 500);   // earlier, but another month (and outside the base)
  const demoBefore = ride(at(2026, 12, 14), 500, { demo: true });
  const c = C.activityChallenge(r, [...BASE, ...month(2026, 12, [40, 40]), later, august, demoBefore]);
  assert.deepEqual([c.before, c.after, c.to], [80, 110, 'bronze']);
  assert.equal(c.targets.gold, 200, 'August is not one of the three months before December');
  assert.equal(C.activityChallenge(ride(at(2026, 12, 15), 300, { demo: true }), BASE), null, 'a demo ride');
  assert.equal(C.activityChallenge(ride(at(2026, 12, 15), null), BASE), null, 'no time');
  assert.equal(C.activityChallenge(ride(at(2026, 12, 15), 0), BASE), null);
  assert.equal(C.activityChallenge(null, BASE), null);
  const first = ride(at(2026, 12, 2), 210);
  assert.deepEqual(C.activityChallenge(first, [first]).crossed, ['bronze'], 'the first one ever: the starter challenge');
});

// ---- the Progress card -------------------------------------------------------------------------------------------

test('card model: "December: 200 min", "120 min so far · 5 days left", the bar, the legend and the next level', () => {
  const list = [...BASE, ...month(2026, 12, [50, 40]), other('outdoor', at(2026, 12, 8), 30)];
  const m = U.challengeCardModel(list, { now: at(2026, 12, 27, 9) });
  assert.equal(m.title, 'December: 200 min');
  assert.equal(m.sub, '120 min so far · 5 days left');
  assert.deepEqual([m.unit, m.gold, m.value, m.level], ['min', 200, 120, 'bronze']);
  assert.equal(m.p, 0.6);
  assert.equal(m.bar, '120 of 200 minutes this month');
  assert.equal(m.next, 'Bronze reached · 30 min to silver');
  assert.deepEqual(m.levels.map((l) => [l.level, l.name, l.amount, l.pos, l.reached]), [
    ['bronze', 'Bronze', '100 min', 0.5, true], ['silver', 'Silver', '150 min', 0.75, false],
    ['gold', 'Gold', '200 min', 1, false]]);
  assert.deepEqual(m.levels.map((l) => l.sr), ['Bronze, 100 minutes, reached', 'Silver, 150 minutes', 'Gold, 200 minutes']);
  const last = U.challengeCardModel(list, { now: at(2026, 12, 31, 20) });
  assert.equal(last.sub, '120 min so far · Last day');
});

test('card model: no medal yet, silver, gold; a fresh rider gets the starter challenge and no history row', () => {
  const now = at(2026, 12, 8, 12);
  const none = U.challengeCardModel([...BASE, ...month(2026, 12, [45.4])], { now });
  assert.deepEqual([none.sub, none.next], ['45 min so far · 24 days left', '55 min to bronze']);
  const silver = U.challengeCardModel([...BASE, ...month(2026, 12, [100, 52])], { now });
  assert.equal(silver.next, 'Silver reached · 48 min to gold');
  const gold = U.challengeCardModel([...BASE, ...month(2026, 12, [150, 80])], { now });
  assert.deepEqual([gold.level, gold.next, gold.p], ['gold', 'Gold reached — all three medals', 1]);
  assert.ok(gold.levels.every((l) => l.reached));
  const fresh = U.challengeCardModel([], { now });
  assert.deepEqual([fresh.title, fresh.sub, fresh.next, fresh.history.length],
    ['December: 600 min', '0 min so far · 24 days left', '200 min to bronze', 0]);
  const demoOnly = U.challengeCardModel(month(2026, 12, [80], { demo: true }), { now });
  assert.deepEqual([demoOnly.value, demoOnly.history.length], [0, 0], 'demos never count');
});

test('card model: the last months\' medals with "—" for none, and their screen-reader labels', () => {
  // June is the first month and July the next (both starter 200 / 400 / 600); then each month from the whole months
  // before it, exactly as its own card was
  const rides = [...month(2026, 6, [30]), ...month(2026, 7, [420]), ...month(2026, 8, [5]), ...month(2026, 9, [210]),
    ...month(2026, 11, [95.5])];
  const m = U.challengeCardModel(rides, { now: at(2026, 12, 4) });
  const short = (ms) => new Intl.DateTimeFormat('en-GB', { month: 'short' }).format(ms);
  assert.deepEqual(m.history.map((c) => [c.short, c.level, c.word]), [
    [short(at(2026, 6, 1)), null, '—'], ['Jul', 'silver', 'Silver'], ['Aug', null, '—'],
    [short(at(2026, 9, 1)), 'silver', 'Silver'], ['Oct', null, '—'], ['Nov', 'gold', 'Gold']]);
  assert.equal(m.history[0].sr, 'June 2026: No medal, 30 of 600 minutes');
  assert.equal(m.history[1].sr, 'July 2026: Silver, 420 of 600 minutes');
  assert.equal(m.history[2].sr, 'August 2026: No medal, 5 of 550 minutes', 'July alone: 420 → gold 550');
  assert.equal(m.history[3].sr, 'September 2026: Silver, 210 of 275 minutes', '(420 + 5) ÷ 2 = 212.5 → gold 275');
  assert.equal(m.history[5].sr, 'November 2026: Gold, 95 of 90 minutes');
});

test('numbers as shown: whole minutes rounded down (never a level early), and what is left adds up', () => {
  assert.equal(U.shownMinutes(99.96), 99);
  assert.equal(U.shownMinutes(100.4), 100);
  assert.equal(U.shownMinutes(0), 0);
  assert.equal(U.shownMinutes(Number.NaN), 0);
  assert.equal(U.shownMinutes(2.9999999999), 3, 'float noise never takes a minute away');
  const tg = { bronze: 100, silver: 150, gold: 200 };
  for (let v = 0; v < 260; v += 0.37) {
    const shown = U.shownMinutes(v);
    assert.ok(shown <= v + 1e-6, `shown ${shown} ≤ ${v}`);
    assert.equal(C.levelOf(shown, tg), C.levelOf(v, tg), `the level of ${v} as shown`);
  }
  for (let min = 0.5; min < 199; min += 7.25) {
    const m = U.challengeCardModel([...BASE, ...month(2026, 12, [min])], { now: at(2026, 12, 20) });
    const next = m.levels.find((l) => !l.reached);
    assert.ok(m.next.includes(`${next.target - m.value} min to ${next.level}`), `${m.value} so far: ${m.next}`);
  }
});

test('4.0.2: the row and the card are there for everyone; the workouts challenge comes with the first workout', () => {
  const now = at(2026, 12, 8, 9);
  const ids = (records) => U.challengeRows(records, { now }).map((r) => r.id);
  assert.deepEqual(ids([]), ['minutes']);
  assert.deepEqual(ids(null), ['minutes']);
  assert.deepEqual(ids([other('outdoor', at(2026, 12, 3), 30)]), ['minutes']);
  assert.deepEqual(ids([other('strength', at(2026, 12, 3), 30, { demo: true })]), ['minutes'], 'a demo is no workout');
  assert.deepEqual(ids([other('strength', at(2026, 12, 3), 30)]), ['minutes', 'workouts']);
  const [row] = U.challengeRows([other('outdoor', at(2026, 12, 3), 30), ride(at(2026, 12, 4), 60)], { now });
  assert.deepEqual(row, { id: 'minutes', title: 'December: 600 min', sub: '90 min so far · 24 days left', p: 0.15,
    bar: '90 of 600 minutes this month' });
});

// ---- after an activity --------------------------------------------------------------------------------------------

test('summary header: "December challenge · Silver reached" with the existing celebration look', () => {
  const r = ride(at(2026, 12, 10), 62);
  const rides = [...BASE, ...month(2026, 12, [50, 40]), r];
  const cel = U.challengeCelebration(C.activityChallenge(r, rides));
  assert.deepEqual(cel, { level: 'challenge', icon: 'clock', over: 'December challenge', title: 'Silver reached',
    est: false, line: '152 min so far · 48 min to gold' });
  const celebrate = (one, list) => U.challengeCelebration(C.activityChallenge(one, list));
  const bronze = celebrate(ride(at(2026, 12, 10), 15), [...BASE, ...month(2026, 12, [90])]);
  assert.deepEqual([bronze.title, bronze.line], ['Bronze reached', '105 min so far · 45 min to silver']);
  const gold = celebrate(ride(at(2026, 12, 20), 60), [...BASE, ...month(2026, 12, [100, 45])]);
  assert.deepEqual([gold.title, gold.line], ['Gold reached', '205 min so far · all three medals']);
  assert.equal(U.challengeCelebration(null), null);
});

test('summary header priority: PR › goal › weekly goal › challenge › streak › plain; demo rides stay plain', () => {
  const r = ride(at(2026, 12, 10), 15);
  const rides = [...BASE, ...month(2026, 12, [90]), r];
  const header = (achievements, extra = {}) => U.challengeHeader(
    D.celebrationModel({ ...r, ...extra, achievements }, { plainTitle: 'Nice ride.' }), { ...r, ...extra }, rides);
  assert.equal(header([]).level, 'challenge');
  assert.equal(header([{ type: 'streak', key: 'weeks', value: 4, prev: 3, best: 9 }]).level, 'challenge');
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
  const card = U.challengeAchievement(C.activityChallenge(r, rides));
  assert.deepEqual(card, { type: 'challenge', icon: 'clock', k: 'December challenge', v: 'Silver', est: false,
    d: '152 min so far' });
  const full = { ...r, sources: { power: 'estimate' }, goal: { type: 'time', value: 1800, zone: null }, achievements: [
    { type: 'streak', key: 'weeks', value: 2, prev: 1, best: 5 }, { type: 'goal', key: 'time', value: 1800, delta: 60 },
    { type: 'pr', key: 'longestRide', value: 1930, prev: 1805, delta: 125, rank: 1 },
    { type: 'week', key: 'week', value: 150, prev: 120, goal: 150, spareDays: 2 }] };
  const types = U.withChallengeCard(D.achievementCards(full), full, rides).map((c) => c.type);
  assert.deepEqual(types, ['pr', 'goal', 'week', 'challenge', 'streak']);
  assert.deepEqual(U.withChallengeCard([], r, rides).map((c) => c.type), ['challenge']);
  const plainCards = D.achievementCards(full);
  assert.deepEqual(U.withChallengeCard(plainCards, ride(at(2026, 12, 10), 1), BASE), plainCards, 'no level: unchanged');
  assert.deepEqual(U.withChallengeCard(null, r, rides).map((c) => c.type), ['challenge']);
});

test('4.0.2: a workout\'s strip has the card after the week\'s goals, before its streak', () => {
  const list = [...BASE, ...month(2026, 12, [50, 40])];
  const w = { ...other('strength', at(2026, 12, 10), 62), achievements: [
    { type: 'week', key: 'week', value: 150, prev: 120, goal: 150, spareDays: 2 },
    { type: 'streak', key: 'weeks', value: 2, prev: 1, best: 5 }] };
  const cards = SD.strengthAchCards(w, 'metric', { strengthGoal: { met: true, days: 2, goal: 2 } });
  assert.deepEqual(cards.map((c) => c.type), ['week', 'strength', 'streak']);
  assert.deepEqual(U.withChallengeCard(cards, w, [...list, w]).map((c) => c.type), ['week', 'strength', 'challenge', 'streak']);
});

test('4.0.2: the page of a walk or a machine session shows the level it reached, else nothing', () => {
  const list = [...BASE, ...month(2026, 12, [50, 40])];
  const h = (tag, attrs, ...kids) => ({ cls: attrs?.class, kids: kids.flat() });
  const ctx = { dom: { h, icon: (name) => name } };
  for (const kind of ['outdoor', 'machine']) {
    const r = other(kind, at(2026, 12, 10), 62);
    const strip = U.challengeStrip(ctx, r, [...list, r]);
    assert.deepEqual([strip.cls, strip.kids.length], ['ach', 1], kind);
    assert.deepEqual(strip.kids[0].kids.map((el) => el.kids[0]), ['clock', 'December challenge', 'Silver', '152 min so far']);
    assert.equal(U.challengeStrip(ctx, other(kind, at(2026, 12, 10), 3), list), null, 'no level: no strip');
    assert.equal(U.challengeStrip(ctx, r, []), null, '62 of the starter\'s 200 minutes');
  }
});

// ---- copy, spec and hooks ------------------------------------------------------------------------------------------

test('copy: the strings word for word in UX_SPEC §9 (§9.6, §9.7, §9.9, §9.13); no kilometre left in any language', () => {
  const ux = read('docs/UX_SPEC.md');
  const mine = /^(chal\.|cel\.chal\.|ach\.chal|explain\.challenge\.|sr\.chal)/;
  const keys = Object.keys(STRINGS).filter((k) => mine.test(k));
  assert.equal(keys.length, 29);
  const deck = ux.slice(ux.indexOf('\n## 9. Copy deck'), ux.indexOf('\n## 10. Charts'));
  for (const k of keys) {
    const text = STRINGS[k];
    assert.ok(deck.includes(text), `UX_SPEC §9 has "${text}" (${k})`);
    for (const d of [STRINGS, FR, DE]) assert.doesNotMatch(d[k], /\bkm\b|\bmi\b|kilom|miles|meile|distan/i, `${k}: ${d[k]}`);
  }
  const ex = (f) => STRINGS[`explain.challenge.${f}`];
  assert.ok(deck.includes(`| \`challenge\` | ${ex('title')} | ${ex('text')} | ${ex('how')} |`), 'the §9.6 row');
  assert.equal(t('chal.goal', { month: 'December', gold: 600, units: 'imperial' }), 'December: 600 min', 'the same in miles');
  assert.equal(t('chal.sub', { value: '3', n: 1 }), '3 min so far · Last day');
});

test('4.0.2: the explanations agree: the challenge counts as the weekly goal, which names every activity', () => {
  assert.match(STRINGS['explain.challenge.text'], /Every activity counts, as in your weekly goal\./);
  for (const k of ['explain.weeklyGoal.text', 'set.goals.weekly.help', 'explain.counting.text']) {
    assert.match(STRINGS[k], /rides, walks, runs and machines.* exercising in workouts/, k);
    assert.match(FR[k], /vélo, .*marche, .*course.* machines\b.* séances/, k);
    assert.match(DE[k], /Radfahren, Gehen, Laufen.* Geräte.* Workouts/, k);
  }
  assert.match(STRINGS['explain.counting.how'], /The monthly challenge counts the same minutes\./);
  assert.equal(A.SCOPES.monthlyMinutes, A.SCOPES.weeklyMinutes);
});

test('the explanation names both starter cases: no whole month yet, and whole months without activity', () => {
  // a rider back after three months off has whole months, but nothing in them: the starter, as for a new rider
  const back = C.monthChallenge([...month(2026, 5, [120, 90]), ...month(2026, 6, [150])], at(2026, 10, 5));
  assert.deepEqual([back.months, back.base, back.targets.fallback], [3, null, true]);
  const fresh = C.monthChallenge(month(2026, 10, [40]), at(2026, 11, 5));
  assert.deepEqual([fresh.months, fresh.targets.fallback], [0, true]);
  const how = STRINGS['explain.challenge.how'];
  assert.match(how, /no whole month yet/, 'the new rider');
  assert.match(how, /no activity in those months/, 'the rider back from a break');
  const { minGold, fallback: f } = C.CHALLENGE_RULES;
  for (const [d, and, below] of [[STRINGS, 'and', 'below'], [FR, 'et', 'sous'], [DE, 'und', 'unter']]) {
    const text = d['explain.challenge.how'];
    assert.ok(text.includes(`${f.bronze}, ${f.silver} ${and} ${f.gold} `), text);
    assert.ok(text.includes(`${below} ${minGold}`), text);
  }
});

test('spec and hooks: §7.29, the §5.4.1 row, D25, PRECACHE and the one-line hooks on Progress and every page', () => {
  const ux = read('docs/UX_SPEC.md');
  assert.match(ux, /\n### 7\.29 Monthly challenge \(1\.4, ARCHITECTURE §10 D25\)\n/);
  const rules = ux.slice(ux.indexOf('\n### 7.29 '), ux.indexOf('\n### 7.30 '));
  for (const fact of ['× 1.25', 'to 10', 'to 25', 'to 50', '75 %', '50 %', '200 / 400 / 600 min', 'never below 60',
    'local time', 'Demos', 'first activity', 'every activity', 'Last day', 'nothing is stored']) {
    assert.ok(rules.includes(fact), `§7.29 says ${fact}`);
  }
  const s541 = ux.slice(ux.indexOf('#### 5.4.1 '), ux.indexOf('#### 5.4.2 '));
  assert.match(s541, /\| 3b Challenge \(1\.4, §7\.29\) \|/);
  assert.match(read('docs/ARCHITECTURE.md'), /\n- \*\*D25 Monthly challenge \(1\.4\)\.\*\*/);
  const sw = read('sw.js');
  assert.match(sw, /'\.\/js\/core\/challenge\.js'/);
  assert.match(sw, /'\.\/js\/ui\/challenge\.js'/);
  const progress = read('js/ui/views/progress.js');
  // 3.0 (D46): built by id, in the 2.x order; shown on #/stats?only=challenges and as rows on Create
  assert.match(progress,
    /goal: \(\) => this\.goalCard\(rides, settings, now\),\n {6}challenge: \(\) => challengeCard\(this\.ctx, rides, now\),/);
  assert.match(progress, /challenges: Object\.freeze\(\['challenge', 'workoutChallenge'\]\)/);
  assert.match(read('js/ui/views/workouts.js'), /of challengeRows\(this\.records, \{ now: Date\.now\(\) \}\)\) rows\.push/);
  const detail = read('js/ui/views/detail.js');
  assert.match(detail, /this\.cel = challengeHeader\(this\.cel, ride, this\.rides\);/);
  assert.match(detail, /withChallengeCard\(achievementCards\(this\.ride, this\.units\), this\.ride, this\.rides\)/);
  // 4.0.2: the other kinds' pages are handed the history, and show the level reached
  assert.match(detail, /renderOutdoorPage\(this\.root, ride, this\.ctx,\n\s+\{[^}]*records: rides \}\)/);
  assert.match(detail, /renderMachinePage\(this\.root, ride, this\.ctx, \{[^}]*records: rides \}\)/);
  assert.match(read('js/ui/views/strength-detail.js'),
    /withChallengeCard\(strengthAchCards\(this\.record, this\.units, \{ strengthGoal: this\.strengthGoal \}\),\n\s+this\.record, this\.records\)/);
  for (const f of ['outdoor-detail', 'machine-detail']) {
    const page = read(`js/ui/views/${f}.js`);   // right after it above the numbers, later under them
    assert.match(page, /const medal = challengeStrip\(this\.ctx, r, this\.records\);/, f);
    assert.match(page, /this\.isSummary \? medal : null,\n(?:.*\n)?\s+(?:stats|this\.statsGrid\(s, sport, units\)),\n\s+this\.isSummary \? null : medal,/, f);
  }
  assert.equal(C.CHALLENGE_RULES.history, 6);
  assert.deepEqual(C.LEVELS, ['bronze', 'silver', 'gold']);
});

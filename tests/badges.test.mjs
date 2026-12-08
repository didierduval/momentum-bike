// Unit tests for the 1.4 badges (UX §5.6.1, §7.30, ARCHITECTURE §10 D26), run: node --test tests/badges.test.mjs.
// js/ride/badges.js: the agreed thresholds, the ride that crossed each one and its date, metric and imperial
// distances, demo rides left out, the §7.14 streak rule (rides of a day summed, the DST change, the same runs as
// metrics.streak() and records()), the next badge and its progress, the latest badge, no rides, junk input.
// js/ui/badges.js: names, progress lines, dates and numbers, the page / Progress card / summary models.
// js/ui/views/badges.js: Back from a badge's ride returns to the same place on the page (a fake DOM). Then the wiring
// (route, Progress and summary hooks, precache, icons, CSS tokens) and the copy in UX_SPEC. Time zone pinned to Berlin
// before the modules load, so the DST weeks are real.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

process.env.TZ = 'Europe/Berlin';
const B = await import('../js/ride/badges.js');
const U = await import('../js/ui/badges.js');
const M = await import('../js/ride/metrics.js');
const V = await import('../js/ui/views/badges.js');
const app = await import('../js/app.js');
const { STRINGS, t } = await import('../js/ui/strings.js');

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const at = (y, mo, d, h = 18, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
const NOW = at(2026, 11, 26, 9, 30);   // Thursday 26 Nov 2026
let nextId = 0;

/** A saved ride as the history list returns it (no streams); Sam rides the Toputure TEB6. */
function ride(startedAt, { min = 30, km = 10, demo = false, id = null } = {}) {
  nextId += 1;
  return { id: id ?? `r${String(nextId).padStart(5, '0')}`, startedAt, source: demo ? 'sim' : 'bike',
    name: "Sam's evening ride", summary: { movingSec: min * 60, distanceM: km === null ? null : km * 1000 } };
}

/** `n` daily rides from a start day at 18:00. */
function daily(n, { from = at(2026, 1, 1), min = 30, km = 10 } = {}) {
  const d = new Date(from);
  return Array.from({ length: n }, (_, i) => ride(new Date(d.getFullYear(), d.getMonth(), d.getDate() + i, 18).getTime(),
    { min, km }));
}

const group = (board, id) => board.groups.find((g) => g.id === id);
const earnedOf = (board, id) => group(board, id).earned.map((b) => b.threshold);

test('time zone is pinned for the DST days', () => {
  assert.equal(new Date(2026, 9, 25, 12).getTimezoneOffset(), -60);
  assert.equal(new Date(2026, 9, 24, 12).getTimezoneOffset(), -120);
});

// ---- js/ride/badges.js ------------------------------------------------------------------------------------------

test('BADGE_GROUPS: the agreed groups and thresholds, in page order (30 badges)', () => {
  assert.deepEqual(B.BADGE_GROUPS.map((g) => [g.id, [...g.thresholds]]), [
    ['rides', [10, 25, 50, 100, 250, 500, 1000]],
    ['distance', [100, 250, 500, 1000, 2500, 5000, 10000]],
    ['time', [10, 25, 50, 100, 250, 500]],
    ['streak', [3, 7, 14, 30, 60, 100]],
    ['longest', [30, 60, 90, 120]],
  ]);
  assert.deepEqual(B.BADGE_GROUP_IDS, ['rides', 'distance', 'time', 'streak', 'longest']);
  assert.equal(B.BADGE_TOTAL, 30);
  assert.equal(B.STREAK_DAY_SEC, 600, 'the §7.14 ride-streak day: 10 min of moving time');
  assert.ok(Object.isFrozen(B.BADGE_GROUPS) && Object.isFrozen(B.BADGE_GROUPS[0].thresholds));
});

test('no rides (or only demo rides): nothing earned, each group\'s first badge is next at 0', () => {
  for (const rides of [[], null, undefined, [ride(at(2026, 11, 20), { demo: true, min: 200, km: 150 })]]) {
    const b = B.badgeBoard(rides, { now: NOW });
    assert.equal(b.earned, 0);
    assert.equal(b.total, 30);
    assert.equal(b.latest, null);
    assert.deepEqual(b.groups.map((g) => [g.id, g.earned.length, g.next.threshold, g.next.value, g.next.fraction]), [
      ['rides', 0, 10, 0, 0], ['distance', 0, 100, 0, 0], ['time', 0, 10, 0, 0], ['streak', 0, 3, 0, 0],
      ['longest', 0, 30, 0, 0]]);
  }
});

test('rides: the 10th and the 25th non-demo ride earn, dated by their start; demo rides never count', () => {
  const rides = daily(30, { min: 5, km: 1 });
  rides.splice(4, 0, ride(at(2026, 1, 4, 20), { demo: true }));   // a demo ride between the 4th and the 5th
  const b = B.badgeBoard(rides, { now: NOW });
  const g = group(b, 'rides');
  assert.deepEqual(g.earned.map((e) => [e.threshold, e.date]), [[10, at(2026, 1, 10)], [25, at(2026, 1, 25)]]);
  assert.equal(g.earned[0].rideId, rides.filter((r) => r.source === 'bike')[9].id);
  assert.deepEqual(g.next, { threshold: 50, value: 30, fraction: 0.6 });
});

test('distance: the ride that takes the total to 100 km earns it; imperial riders count the same numbers in mi', () => {
  const rides = daily(12, { min: 20, km: 15 });   // 15 km a day: 105 km after the 7th ride, 165 km after the 11th
  const metric = B.badgeBoard(rides, { now: NOW });
  assert.deepEqual(group(metric, 'distance').earned.map((e) => [e.threshold, e.date]), [[100, at(2026, 1, 7)]]);
  assert.equal(group(metric, 'distance').next.threshold, 250);
  assert.equal(group(metric, 'distance').value, 180);
  const imperial = B.badgeBoard(rides, { units: 'imperial', now: NOW });
  // 100 mi = 160.93 km: the 11th ride (165 km) crosses it
  assert.deepEqual(group(imperial, 'distance').earned.map((e) => [e.threshold, e.date]), [[100, at(2026, 1, 11)]]);
  assert.ok(Math.abs(group(imperial, 'distance').value - 180 / 1.609344) < 1e-9);
  // exactly on the line counts: 160 934.4 m = 100 mi in two rides
  const exact = [ride(at(2026, 2, 1), { km: 100 }), ride(at(2026, 2, 2), { km: 60.9344 })];
  assert.deepEqual(earnedOf(B.badgeBoard(exact, { units: 'imperial', now: NOW }), 'distance'), [100]);
  // a ride without a distance still counts as a ride
  assert.deepEqual(earnedOf(B.badgeBoard(daily(10, { km: null }), { now: NOW }), 'rides'), [10]);
});

test('time: hours of moving time, summed', () => {
  const rides = daily(21, { min: 30, km: 5 });   // 10 h after the 20th ride
  const b = B.badgeBoard(rides, { now: NOW });
  assert.deepEqual(group(b, 'time').earned.map((e) => [e.threshold, e.date]), [[10, at(2026, 1, 20)]]);
  assert.deepEqual(group(b, 'time').next, { threshold: 25, value: 10.5, fraction: 0.42 });
});

test('longest ride: the first ride of 30 min or more; one ride can earn several; 29:59 is not 30 minutes', () => {
  const short = ride(at(2026, 3, 1), { min: 29 + 59 / 60 });
  const b1 = B.badgeBoard([short], { now: NOW });
  assert.deepEqual(earnedOf(b1, 'longest'), []);
  assert.equal(Math.floor(group(b1, 'longest').next.value), 29);
  const a = ride(at(2026, 3, 2), { min: 30 });
  const big = ride(at(2026, 3, 9), { min: 130 });
  const later = ride(at(2026, 3, 10), { min: 125 });
  const b2 = B.badgeBoard([short, a, big, later], { now: NOW });
  assert.deepEqual(group(b2, 'longest').earned.map((e) => [e.threshold, e.rideId]),
    [[30, a.id], [60, big.id], [90, big.id], [120, big.id]]);
  assert.equal(group(b2, 'longest').next, null, 'every longest-ride badge earned');
});

test('streak: days with 10 min of moving time, rides of a day summed; the ride that brings the day there earns it', () => {
  const d1 = ride(at(2026, 4, 6, 7), { min: 12 });
  const d2a = ride(at(2026, 4, 7, 7), { min: 6 });        // 6 min: the day does not count yet
  const d2b = ride(at(2026, 4, 7, 19), { min: 5 });       // 11 min: now it does — this ride extends the run
  const d3 = ride(at(2026, 4, 8, 18), { min: 10 });       // exactly 10 min counts
  const b = B.badgeBoard([d3, d2b, d1, d2a], { now: at(2026, 4, 8, 20) });
  assert.deepEqual(group(b, 'streak').earned.map((e) => [e.threshold, e.rideId, e.date]), [[3, d3.id, d3.startedAt]]);
  // a 9-minute day breaks the run; the next run starts again at 1
  const gap = [ride(at(2026, 4, 13), { min: 15 }), ride(at(2026, 4, 14), { min: 15 }), ride(at(2026, 4, 15), { min: 9 }),
    ride(at(2026, 4, 16), { min: 15 }), ride(at(2026, 4, 17), { min: 15 })];
  const bg = B.badgeBoard(gap, { now: at(2026, 4, 17, 20) });
  assert.deepEqual(earnedOf(bg, 'streak'), []);
  assert.deepEqual(group(bg, 'streak').next, { threshold: 3, value: 2, fraction: 2 / 3 });
  // demo minutes never fill a day
  const demo = [ride(at(2026, 4, 20), { min: 15 }), ride(at(2026, 4, 21), { min: 30, demo: true }),
    ride(at(2026, 4, 22), { min: 15 })];
  assert.deepEqual(earnedOf(B.badgeBoard(demo, { now: at(2026, 4, 22, 20) }), 'streak'), []);
});

test('streak: seven days in a row across the October DST change, and a ride just before midnight', () => {
  const rides = [];
  for (let d = 22; d <= 28; d += 1) rides.push(ride(at(2026, 10, d, d === 25 ? 23 : 7, d === 25 ? 55 : 0), { min: 20 }));
  const b = B.badgeBoard(rides, { now: at(2026, 10, 28, 20) });
  assert.deepEqual(group(b, 'streak').earned.map((e) => [e.threshold, e.date]),
    [[3, at(2026, 10, 24, 7)], [7, at(2026, 10, 28, 7)]]);
  assert.equal(group(b, 'streak').next.value, 7);
});

test('streak: the same runs as metrics.streak() and records() on random histories', () => {
  let seed = 7;
  const rnd = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  for (let trial = 0; trial < 40; trial += 1) {
    const rides = [];
    for (let day = 0; day < 120; day += 1) {
      const n = rnd() < 0.35 ? 0 : rnd() < 0.8 ? 1 : 2;
      for (let k = 0; k < n; k += 1) {
        rides.push(ride(at(2026, 6, 1 + day, 6 + Math.floor(rnd() * 16), Math.floor(rnd() * 60)),
          { min: Math.floor(rnd() * 25), demo: rnd() < 0.08 }));
      }
    }
    const now = at(2026, 6, 1 + 120, 12);
    const best = M.streak(rides, now).bestDays;
    const b = B.badgeBoard(rides, { now });
    const expected = B.BADGE_GROUPS[3].thresholds.filter((x) => x <= best);
    assert.deepEqual(earnedOf(b, 'streak'), expected, `trial ${trial}: best run ${best}`);
    assert.equal(M.records(rides, { now }).longestStreak?.days ?? 0, best);
    assert.equal(group(b, 'streak').value, M.streak(rides, now).days, 'progress = the current ride streak');
  }
});

test('next badge: the current streak keeps its grace until midnight, then drops to 0', () => {
  const rides = [ride(at(2026, 11, 23), { min: 20 }), ride(at(2026, 11, 24), { min: 20 })];
  assert.equal(group(B.badgeBoard(rides, { now: at(2026, 11, 25, 21) }), 'streak').next.value, 2, 'ended yesterday');
  assert.equal(group(B.badgeBoard(rides, { now: at(2026, 11, 26, 9) }), 'streak').next.value, 0, 'ended two days ago');
});

test('latest badge: the newest ride wins; one ride\'s badges: the first group in page order, then the biggest', () => {
  const rides = daily(9, { min: 20, km: 5 });
  rides.push(ride(at(2026, 1, 10), { min: 95, km: 60 }));   // the 10th ride: 10 rides, 100 km, 30 / 60 / 90 minutes
  const b = B.badgeBoard(rides, { now: NOW });
  assert.deepEqual(b.latest, { group: 'rides', threshold: 10, rideId: rides[9].id, date: at(2026, 1, 10) });
  const solo = B.badgeBoard([ride(at(2026, 1, 12), { min: 95, km: 5 })], { now: NOW });
  assert.deepEqual([solo.latest.group, solo.latest.threshold], ['longest', 90]);
  assert.equal(solo.earned, 3);
});

test('badgesOfRide: one entry per group with the biggest threshold and the next; demo or unknown rides earned none', () => {
  const rides = daily(9, { min: 20, km: 5 });
  const tenth = ride(at(2026, 1, 10), { min: 95, km: 60 });
  rides.push(tenth);
  assert.deepEqual(B.badgesOfRide(rides, tenth.id), [
    { group: 'rides', thresholds: [10], threshold: 10, next: 25, nextEarned: false, date: tenth.startedAt },
    { group: 'distance', thresholds: [100], threshold: 100, next: 250, nextEarned: false, date: tenth.startedAt },
    { group: 'longest', thresholds: [30, 60, 90], threshold: 90, next: 120, nextEarned: false, date: tenth.startedAt },
  ]);
  // a later 2-hour ride takes the next longest-ride badge: the tenth ride's "next" is earned since
  const later = [...rides, ride(at(2026, 1, 20), { min: 125, km: 5 })];
  assert.deepEqual(B.badgesOfRide(later, tenth.id).map((b) => [b.group, b.nextEarned]),
    [['rides', false], ['distance', false], ['longest', true]]);
  assert.deepEqual(B.badgesOfRide(rides, rides[0].id), [], 'a 20-minute first ride earned nothing');
  const demo = ride(at(2026, 1, 11), { demo: true, min: 200, km: 120 });
  assert.deepEqual(B.badgesOfRide([...rides, demo], demo.id), []);
  assert.deepEqual(B.badgesOfRide(rides, 'nope'), []);
  const last = ride(at(2026, 2, 1), { min: 125 });
  assert.equal(B.badgesOfRide([last], last.id)[0].next, null, 'the 2-hour ride is the last longest-ride badge');
});

test('input order never matters; junk entries are skipped; a ride without numbers is still a ride', () => {
  const rides = daily(26, { min: 25, km: 12 });
  const a = B.badgeBoard(rides, { now: NOW });
  const shuffled = B.badgeBoard([...rides].reverse().map((r, i, all) => all[(i * 7) % all.length]), { now: NOW });
  assert.deepEqual(shuffled, a);
  const junk = B.badgeBoard([...rides, null, 7, { id: 'x' }, { id: 'y', startedAt: 'yesterday', source: 'bike' }],
    { now: NOW });
  assert.deepEqual(junk, a);
  const bare = { id: 'z', startedAt: at(2025, 12, 31, 9), source: 'bike', summary: { movingSec: NaN, distanceM: -5 } };
  const b = B.badgeBoard([...rides, bare], { now: NOW });
  assert.equal(group(b, 'rides').value, 27);
  assert.equal(group(b, 'rides').earned[0].date, at(2026, 1, 9), 'the bare ride came first: the 9th day is ride 10');
  assert.deepEqual(group(b, 'distance').earned, group(a, 'distance').earned);
  assert.deepEqual(group(b, 'time').earned, group(a, 'time').earned);
  for (const g of b.groups) assert.ok(Number.isFinite(g.value) && (g.next === null || Number.isFinite(g.next.fraction)));
});

// ---- js/ui/badges.js --------------------------------------------------------------------------------------------

test('badgeNumber, badgeLabel, badgeProgress: whole numbers, km or mi, hours and minutes', () => {
  assert.deepEqual([9999, 10000, 2500, 0, -3, 12.7, NaN].map(U.badgeNumber), ['9999', '10,000', '2500', '0', '0', '12', '0']);
  assert.equal(U.badgeLabel('rides', 1000), '1000 rides');
  assert.equal(U.badgeLabel('distance', 10000), '10,000 km');
  assert.equal(U.badgeLabel('distance', 100, 'imperial'), '100 mi');
  assert.equal(U.badgeLabel('time', 25), '25 hours');
  assert.equal(U.badgeLabel('streak', 7), '7-day streak');
  assert.deepEqual([30, 60, 90, 120].map((m) => U.badgeLabel('longest', m)),
    ['30-minute ride', '1-hour ride', '90-minute ride', '2-hour ride']);
  assert.equal(U.badgeLabel('nope', 3), '');
  assert.equal(U.badgeProgress('rides', 62, 100), '62 of 100 rides');
  assert.equal(U.badgeProgress('distance', 99.97, 100), '99 of 100 km', 'never the badge\'s number before it is earned');
  assert.equal(U.badgeProgress('distance', 340.2, 500, 'imperial'), '340 of 500 mi');
  assert.equal(U.badgeProgress('distance', 8432.9, 10000), '8432 of 10,000 km');
  assert.equal(U.badgeProgress('time', 6.37, 10), '6.3 of 10 hours');
  assert.equal(U.badgeProgress('time', 9.99, 10), '9.9 of 10 hours');
  assert.equal(U.badgeProgress('time', 7, 10), '7 of 10 hours');
  assert.equal(U.badgeProgress('time', 0, 10), '0 of 10 hours');
  assert.equal(U.badgeProgress('time', 12.9, 25), '12 of 25 hours');
  assert.equal(U.badgeProgress('streak', 2, 7), '2 of 7 days in a row');
  assert.equal(U.badgeProgress('longest', 45.9, 60), '45 of 60 min in one ride');
  assert.equal(U.badgeProgress('rides', null, 10), '0 of 10 rides');
});

test('badgeDate: day-first English words (DATE_LOCALE), the year only for another year', () => {
  assert.equal(U.badgeDate(at(2026, 11, 18), NOW), 'Wed 18 Nov');
  assert.equal(U.badgeDate(at(2025, 11, 25), NOW), 'Tue 25 Nov 2025');
  assert.equal(U.badgeDate(null, NOW), '');
  assert.equal(U.badgeDate(8.64e15 + 1, NOW), '');
});

test('badgePageModel: count, groups, earned badges with dates and names, the next one or "every badge"', () => {
  const rides = daily(12, { min: 35, km: 15, from: at(2026, 11, 1) });
  rides.push(ride(at(2026, 11, 13, 7), { min: 130, km: 20 }));
  const m = U.badgePageModel(rides, { now: at(2026, 11, 14, 9) });
  assert.deepEqual([m.earned, m.total, m.count], [8, 30, '8 of 30 earned']);
  assert.deepEqual(m.groups.map((g) => [g.title, g.icon, g.count]), [
    ['Rides', 'bike', '1 of 7'], ['Distance', 'route', '1 of 7'], ['Time', 'clock', '0 of 6'],
    ['Streaks', 'flame', '2 of 6'], ['Longest ride', 'stopwatch', '4 of 4']]);
  const rides10 = m.groups[0];
  assert.deepEqual(rides10.earned[0], { threshold: 10, label: '10 rides', date: 'Tue 10 Nov', rideId: rides[9].id,
    aria: '10 rides, earned Tue 10 Nov' });
  assert.deepEqual(rides10.next, { threshold: 25, label: '25 rides', progress: '13 of 25 rides', fraction: 13 / 25 });
  assert.equal(rides10.done, null);
  const longest = m.groups[4];
  assert.equal(longest.next, null);
  assert.equal(longest.done, "You've earned every badge in this group.");
  assert.deepEqual(longest.earned.map((b) => b.label), ['30-minute ride', '1-hour ride', '90-minute ride', '2-hour ride']);
  assert.equal(m.groups[2].next.progress, '9.1 of 10 hours');
  assert.equal(m.groups[3].next.progress, '13 of 14 days in a row');
  assert.equal(m.groups[1].next.progress, '200 of 250 km');
  // 200 km = 124.3 mi: the 11th ride (165 km = 102.5 mi) earned "100 mi"
  const imperial = U.badgePageModel(rides, { units: 'imperial', now: at(2026, 11, 14, 9) });
  assert.deepEqual(imperial.groups[1].earned.map((b) => [b.label, b.date]), [['100 mi', 'Wed 11 Nov']]);
  assert.equal(imperial.groups[1].next.progress, '124 of 250 mi');
});

test('badgesCardModel: the latest badge, or before the first one the next badge closest to done', () => {
  const rides = daily(10, { min: 20, km: 5, from: at(2026, 11, 1) });   // 3- and 7-day streaks, then 10 rides
  assert.deepEqual(U.badgesCardModel(rides, { now: NOW }), { count: '3 of 30 earned', earned: true, group: 'rides',
    icon: 'bike', title: '10 rides', sub: 'Latest badge · Tue 10 Nov' });
  assert.deepEqual(U.badgesCardModel(rides.slice(0, 9), { now: NOW }).title, '7-day streak');
  const one = [ride(at(2026, 11, 25), { min: 25, km: 9 })];   // 25 of 30 min beats 1 of 3 days and 1 of 10 rides
  assert.deepEqual(U.badgesCardModel(one, { now: NOW }), { count: '0 of 30 earned', earned: false, group: 'longest',
    icon: 'stopwatch', title: 'Next: 30-minute ride', sub: '25 of 30 min in one ride' });
  const none = U.badgesCardModel([], { now: NOW });   // a tie at 0: the first group in page order
  assert.deepEqual([none.title, none.sub, none.icon, none.earned], ['Next: 10 rides', '0 of 10 rides', 'bike', false]);
  assert.equal(U.badgesCardModel(one, { units: 'imperial', now: NOW }).count, '0 of 30 earned');
});

test('rideBadgeWins, badgeCelebration, badgeAchCards: the summary\'s Badge header and achievement cards', () => {
  const rides = daily(9, { min: 20, km: 5 });
  const tenth = ride(at(2026, 1, 10), { min: 95, km: 60 });
  const wins = U.rideBadgeWins(tenth, [...rides, tenth], { units: 'metric' });
  assert.deepEqual(wins, [
    { group: 'rides', icon: 'bike', label: '10 rides', next: 'Next: 25 rides' },
    { group: 'distance', icon: 'route', label: '100 km', next: 'Next: 250 km' },
    { group: 'longest', icon: 'stopwatch', label: '90-minute ride', next: 'Next: 2-hour ride' },
  ]);
  assert.deepEqual(U.rideBadgeWins(tenth, rides), wins, 'a ride missing from the list is added');
  assert.deepEqual(U.badgeCelebration(wins), { level: 'badge', icon: 'medal', over: 'New badge', title: '10 rides',
    est: false, line: 'Next: 25 rides' });
  assert.equal(U.badgeCelebration([]), null);
  assert.deepEqual(U.badgeAchCards(wins).map((c) => [c.type, c.icon, c.k, c.v, c.est, c.d]), [
    ['badge', 'medal', 'Badge earned', '10 rides', false, 'Next: 25 rides'],
    ['badge', 'medal', 'Badge earned', '100 km', false, 'Next: 250 km'],
    ['badge', 'medal', 'Badge earned', '90-minute ride', false, 'Next: 2-hour ride']]);
  assert.deepEqual(U.badgeAchCards(null), []);
  const imperial = U.rideBadgeWins(tenth, [...rides, tenth], { units: 'imperial' });
  assert.deepEqual(imperial.map((w) => w.label), ['10 rides', '90-minute ride'], '105 km is not 100 mi');
  const last = ride(at(2026, 2, 1), { min: 130 });
  assert.equal(U.rideBadgeWins(last, [last])[0].next, 'The last badge in this group');
  // an older ride's detail: a next badge earned since by a later ride is left out (no "Next: 2-hour ride")
  const since = U.rideBadgeWins(tenth, [...rides, tenth, ride(at(2026, 1, 20), { min: 125 })]);
  assert.deepEqual(since.map((w) => [w.label, w.next]),
    [['10 rides', 'Next: 25 rides'], ['100 km', 'Next: 250 km'], ['90-minute ride', null]]);
  assert.equal(U.badgeAchCards(since)[2].d, null);
  assert.deepEqual(U.rideBadgeWins({ ...tenth, source: 'sim' }, [...rides, tenth]), [], 'demo rides earn nothing');
  assert.deepEqual(U.rideBadgeWins(null, rides), []);
});

// ---- js/ui/views/badges.js: Back from a badge's ride returns to the same place on the page --------------------------

test('badgesStartTop: the place a badge opened its ride from, for 10 minutes; otherwise the top', () => {
  const { badgesStartTop, BADGES_RETURN_MS } = V;
  assert.equal(BADGES_RETURN_MS, 10 * 60 * 1000);
  const t0 = NOW;
  assert.equal(badgesStartTop({ top: 640, at: t0 }, t0 + 1500), 640, 'Back from the ride a moment later');
  assert.equal(badgesStartTop({ top: 640, at: t0 }, t0 + BADGES_RETURN_MS - 1), 640);
  assert.equal(badgesStartTop({ top: 640, at: t0 }, t0 + BADGES_RETURN_MS), 0, 'too long ago: the top');
  assert.equal(badgesStartTop({ top: 640, at: t0 }, t0 - 1), 0, 'a clock that went back: the top');
  assert.equal(badgesStartTop({ top: 640, at: null }, t0), 0, 'used already (or never set)');
  assert.equal(badgesStartTop({ top: 0, at: t0 }, t0), 0);
  assert.equal(badgesStartTop({ top: NaN, at: t0 }, t0), 0);
  assert.equal(badgesStartTop(null, t0), 0);
});

/** Just enough of an element for the thin view code: props, children, scrollTop, append, remove. */
function fakeDom() {
  const flat = (list) => list.flat(Infinity).filter((c) => c !== null && c !== undefined && typeof c !== 'boolean');
  const el = (tag, props, children) => ({
    tag, props: props ?? {}, children: flat(children), scrollTop: 0, parent: null,
    append(...c) {
      for (const k of flat(c)) {
        if (k && typeof k === 'object') k.parent = this;
        this.children.push(k);
      }
    },
    remove() { if (this.parent) this.parent.children = this.parent.children.filter((k) => k !== this); },
  });
  const h = (tag, props, ...children) => {
    const plain = props && typeof props === 'object' && !Array.isArray(props) && !('tag' in props);
    return el(tag, plain ? props : null, plain ? children : [props, ...children]);
  };
  return { h, icon: (name) => el('svg', { icon: name }, []), clear: (node) => { node.children = []; } };
}

const find = (node, pred) => {
  if (!node || typeof node !== 'object') return null;
  if (pred(node)) return node;
  for (const c of node.children ?? []) {
    const hit = find(c, pred);
    if (hit) return hit;
  }
  return null;
};

test('Badges page: Back from a badge\'s ride returns to the same place; the visit after starts at the top', async () => {
  const view = V.default;
  const rides = daily(12, { min: 35, km: 15, from: at(2026, 11, 1) });
  const dom = fakeDom();
  const went = [];
  const ctx = { dom, settings: { units: 'metric' }, db: { rides: { list: async () => rides } },
    router: { go: (hash) => went.push(hash), back() {} } };
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  const mount = async () => {
    const root = dom.h('main', { id: 'view' });
    view.mount(root, ctx);
    await settle();
    return root.children[0];   // the .page scroll container
  };
  let page = await mount();
  assert.equal(page.props.class, 'page');
  assert.equal(page.scrollTop, 0);
  page.scrollTop = 640;   // the rider scrolled down to a badge and taps it
  const tile = find(page, (n) => n.props?.class === 'badges-tile');
  assert.ok(tile, 'a badge tile');
  tile.props.onClick();
  assert.equal(went.length, 1);
  assert.match(went[0], /^#\/ride\/r\d+$/);
  view.unmount();
  page = await mount();   // Back from the ride
  assert.equal(page.scrollTop, 640, 'the same place on the page');
  view.unmount();
  page = await mount();   // the next visit (from the Progress card)
  assert.equal(page.scrollTop, 0, 'the top: the place was used once');
  view.unmount();
});

// ---- wiring ------------------------------------------------------------------------------------------------------

test('route #/badges: a sub-page of Progress (tab, back, redirect while riding)', () => {
  const r = app.parseRoute('#/badges');
  assert.deepEqual(r, { route: 'badges', view: 'badges', id: null, query: {}, unknown: false });
  assert.equal(app.routeHash(r), '#/badges');
  assert.ok(app.ROUTES.includes('badges'));
  assert.equal(app.tabFor('badges'), '#/progress');
  assert.equal(app.parentHash(r), '#/progress');
  assert.equal(app.parentHash(r, { rideActive: true }), '#/ride');
  assert.equal(app.redirectFor(r, { rideActive: true }), '#/ride');
  assert.equal(app.redirectFor(r, { rideActive: false }), null);
  assert.equal(app.parseRoute('#/badges/x').unknown, true);
  assert.match(read('js/app.js'), /badges: '\.\/ui\/views\/badges\.js'/);
});

test('hooks: one card on Progress after the streaks; the summary\'s Badge header only replaces a Plain one', () => {
  const progress = read('js/ui/views/progress.js');
  // 3.0 (D46): the cards are built by id; badges after the streaks in the 2.x order (every card, #/stats)
  assert.match(progress, /streaks: \(\) => this\.streaksCard\(rides, settings, now\),\n\s+badges: \(\) => badgesCard\(this\.ctx, rides, settings, now\),/);
  assert.match(progress, /'streaks', 'badges', 'year',/);
  const detail = read('js/ui/views/detail.js');
  assert.match(detail, /this\.badgeWins = rideBadgeWins\(ride, this\.rides, this\.ctx\.settings\);/);
  assert.match(detail, /if \(this\.isSummary && this\.cel\.level === 'plain'\) this\.cel = badgeCelebration\(this\.badgeWins\) \?\? this\.cel;\n\s+const plain = this\.cel\.level === 'plain';/);
  // 1.4 merge: after the monthly challenge's card (withChallengeCard wraps the achievement cards)
  assert.match(detail, /achievementCards\(this\.ride, this\.units\), this\.ride, this\.rides, this\.units\),\n\s+\.\.\.badgeAchCards\(this\.badgeWins\)/);
});

test('precache, icons and the CSS block: every new module cached, every icon in the sprite, tokens only', () => {
  const sw = read('sw.js');
  for (const f of ['./js/ride/badges.js', './js/ui/badges.js', './js/ui/views/badges.js']) assert.ok(sw.includes(`'${f}'`), f);
  const html = read('index.html');
  for (const name of [...Object.values(U.BADGE_ICONS), U.BADGE_ICON, 'arrow-left', 'chevron-right', 'check']) {
    assert.match(html, new RegExp(`<symbol id="i-${name}" viewBox="0 0 24 24">`), name);
  }
  const css = read('css/app.css');
  // the block runs to the next one: the 1.4 year-in-review block (merged after it) or the onboarding block
  const start = css.indexOf('/* 1.4 — Badges');
  const ends = ['/* 1.4 Year in review', '/* Onboarding overlay */'].map((m) => css.indexOf(m, start)).filter((i) => i > start);
  const block = css.slice(start, Math.min(...ends));
  assert.ok(block.length > 500, 'the badges block sits before the onboarding block');
  assert.doesNotMatch(block, /#[0-9a-fA-F]{3,8}\b|rgba?\(\s*\d/, 'no literal colours: both themes come from the tokens');
  const ux = read('docs/UX_SPEC.md');
  const classes = new Set([...block.matchAll(/\.([a-z][a-z0-9_-]*)/g)].map((m) => m[1]).filter((c) => c !== 'ic'));
  for (const c of classes) assert.ok(ux.includes(`\`.${c}\``), `.${c} is listed in UX §4.10`);
});

test('copy: every badge string is in the UX_SPEC §9.9.1 copy deck, word for word', () => {
  const ux = read('docs/UX_SPEC.md');
  const deck = ux.slice(ux.indexOf('#### 9.9.1 Badges'), ux.indexOf('### 9.10 Settings'));
  assert.ok(deck.length > 200, '§9.9.1 found before §9.10');
  const keys = Object.keys(STRINGS).filter((k) => k.startsWith('badge.'));
  assert.ok(keys.length >= 28, `${keys.length} badge strings`);
  for (const k of keys) {
    const short = `.${k.split('.').pop()}`;
    assert.ok(deck.includes(`\`${k}\``) || deck.includes(`\`${short}\``), `${k} has a copy-deck row`);
    assert.ok(deck.includes(STRINGS[k]), `${k}: "${STRINGS[k]}" word for word`);
  }
  assert.equal(t('badge.distance', { n: '250', units: 'imperial' }), '250 mi');
  assert.equal(t('badge.progress.distance', { value: '12', goal: '100', units: 'imperial' }), '12 of 100 mi');
});

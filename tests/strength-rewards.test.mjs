// Strength rewards (2.7.0; PLAN §1.6 item 21, ARCHITECTURE §10 D25–D27, UX_SPEC §7.50): the four strength badge groups
// (thresholds, counting rules, when they show), the monthly workouts challenge (D25 maths on counted workouts), the
// year's Strength card and the one-line hooks. Run: node --test tests/strength-rewards.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as B from '../js/ride/badges.js';
import * as C from '../js/core/challenge.js';
import * as U from '../js/ui/badges.js';
import * as UC from '../js/ui/challenge.js';
import * as Y from '../js/ride/year-review.js';
import * as YV from '../js/ui/views/year.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const at = (y, m, d, h = 18) => new Date(y, m - 1, d, h).getTime();
const NOW = at(2026, 12, 3, 20);

let seq = 0;
/** A set: reps (with kg, a pair), or a timed hold. */
const reps = (ex, n, extra = {}) => ({ ex, mode: 'reps', status: 'done', reps: n, sec: null, ...extra });
const hold = (ex, sec, extra = {}) => ({ ex, mode: 'time', status: 'done', reps: null, sec, ...extra });

/** Sam's strength workout: three push-up sets of 10 unless `sets` says otherwise. */
function workout(start, { sets = [reps('push-up', 10), reps('push-up', 10), reps('push-up', 10)], demo = false } = {}) {
  seq += 1;
  return { id: `w${seq}`, kind: 'strength', name: "Sam's strength", startedAt: start, endedAt: start + 1_200_000,
    source: demo ? 'sim' : 'timer', summary: { movingSec: 1200, workSec: 600 },
    strength: { v: 1, workout: { id: 'own-sam', exercises: [] }, sets }, achievements: [] };
}
function ride(start, { min = 30, km = 10 } = {}) {
  seq += 1;
  return { id: `r${seq}`, name: "Sam's ride", startedAt: start, endedAt: start + min * 60_000, source: 'ftms',
    summary: { movingSec: min * 60, distanceM: km * 1000 } };
}
const group = (board, id) => board.groups.find((g) => g.id === id);

// ---- the badge groups ---------------------------------------------------------------------------------------------

test('the four strength groups and their thresholds (24 badges), after the 30 ride badges', () => {
  assert.deepEqual(B.STRENGTH_BADGE_GROUPS.map((g) => [g.id, [...g.thresholds]]), [
    ['workouts', [1, 10, 25, 50, 100, 250, 500]],
    ['reps', [1000, 2500, 5000, 10000, 25000, 50000, 100000]],
    ['lifted', [1, 5, 10, 25, 50, 100]],
    ['hold', [60, 120, 180, 300]],
  ]);
  assert.equal(B.STRENGTH_BADGE_TOTAL, 24);
  assert.equal(B.BADGE_TOTAL, 30, 'the ride badges stay 30');
  assert.deepEqual(B.LIFT_UNIT_KG, { metric: 1000, imperial: 907.18474 });
});

test('counting: counted workouts only — never demo, never under 3 done sets, never sets ended away', () => {
  const two = workout(at(2026, 11, 2), { sets: [reps('push-up', 10), reps('push-up', 10)] });
  const demo = workout(at(2026, 11, 3), { demo: true });
  const away = workout(at(2026, 11, 4), { sets: [reps('push-up', 10), reps('push-up', 10), reps('push-up', 10),
    reps('goblet-squat', 50, { kg: 20, away: true }), hold('plank', 400, { away: true })] });
  assert.deepEqual(B.strengthMeasures(two), { workouts: 0, sets: 0, reps: 0, kg: 0, holdSec: 0 });
  assert.deepEqual(B.strengthMeasures(demo), { workouts: 0, sets: 0, reps: 0, kg: 0, holdSec: 0 });
  assert.deepEqual(B.strengthMeasures(away), { workouts: 1, sets: 3, reps: 30, kg: 0, holdSec: 0 });
  const b = B.badgeBoard([two, demo, away], { now: NOW });
  assert.deepEqual(group(b, 'workouts').earned.map((e) => [e.threshold, e.rideId]), [[1, away.id]]);
  assert.equal(group(b, 'reps').value, 30);
  assert.equal(group(b, 'lifted'), undefined, 'no weight counted: the group is not shown');
  assert.equal(group(b, 'hold'), undefined, 'no hold counted: the group is not shown');
});

test('weight lifted: kg × reps, a pair of dumbbells twice; the workout that crosses 1 t earns it; US tons for imperial', () => {
  const a = workout(at(2026, 11, 2), { sets: [reps('goblet-squat', 10, { kg: 20 }), reps('goblet-squat', 10, { kg: 20 }),
    reps('goblet-squat', 10, { kg: 20 })] });                                         // 600 kg
  const b = workout(at(2026, 11, 5), { sets: [reps('push-up', 10), reps('goblet-squat', 10, { kg: 10, pair: true }),
    reps('goblet-squat', 10, { kg: 10, pair: true })] });                              // 400 kg: 1000 kg in all
  assert.equal(B.strengthMeasures(b).kg, 400);
  const board = B.badgeBoard([b, a], { now: NOW });
  assert.deepEqual(group(board, 'lifted').earned.map((e) => [e.threshold, e.rideId]), [[1, b.id]]);
  assert.deepEqual(group(board, 'lifted').next, { threshold: 5, value: 1, fraction: 0.2 });
  const us = B.badgeBoard([a, b], { now: NOW, units: 'imperial' });
  assert.deepEqual(group(us, 'lifted').earned.map((e) => e.threshold), [1], '1000 kg is more than a US ton (907 kg)');
  assert.equal(U.badgeLabel('lifted', 5), '5 t lifted');
  assert.equal(U.badgeLabel('lifted', 1, 'imperial'), '1 ton lifted');
  assert.equal(U.badgeProgress('lifted', 3.47, 5), '3.4 of 5 t lifted');
  assert.equal(U.badgeProgress('lifted', 3.47, 5, 'imperial'), '3.4 of 5 tons lifted');
});

test('longest hold: the longest timed set of a strength exercise — a stretch or cardio hold never; 59 s is no minute', () => {
  const a = workout(at(2026, 11, 2), { sets: [hold('plank', 59), hold('hamstring-stretch', 300),
    hold('jumping-jack', 200)] });
  assert.equal(B.strengthMeasures(a).holdSec, 59);
  const b = workout(at(2026, 11, 3), { sets: [hold('plank', 60), hold('wall-sit', 130), hold('side-plank', 45)] });
  const board = B.badgeBoard([a, b], { now: NOW });
  assert.deepEqual(group(board, 'hold').earned.map((e) => [e.threshold, e.rideId]), [[60, b.id], [120, b.id]]);
  assert.equal(group(board, 'hold').value, 130);
  assert.equal(U.badgeLabel('hold', 120), '2-minute hold');
  assert.equal(U.badgeLabel('hold', 60), '1-minute hold');
  assert.equal(U.badgeProgress('hold', 130.6, 180), '2:10 of 3:00 in one hold');
});

test('workouts and reps: the workout that takes the count over a threshold earns it; one workout can earn several', () => {
  const list = Array.from({ length: 10 }, (_, i) => workout(at(2026, 10, 1 + i), {
    sets: [reps('push-up', 40), reps('push-up', 30), reps('push-up', 30)] }));         // 100 reps each
  const b = B.badgeBoard(list, { now: NOW });
  assert.deepEqual(group(b, 'workouts').earned.map((e) => [e.threshold, e.rideId]), [[1, list[0].id], [10, list[9].id]]);
  assert.deepEqual(group(b, 'reps').earned.map((e) => [e.threshold, e.rideId]), [[1000, list[9].id]]);
  assert.deepEqual(group(b, 'workouts').next, { threshold: 25, value: 10, fraction: 0.4 });
  assert.deepEqual(B.badgesOfRide(list, list[9].id).map((x) => [x.group, x.thresholds]),
    [['workouts', [10]], ['reps', [1000]]]);
  assert.deepEqual([1, 10].map((n) => U.badgeLabel('workouts', n)), ['1 workout', '10 workouts']);
  assert.deepEqual([1000, 10000].map((n) => U.badgeLabel('reps', n)), ['1000 reps', '10,000 reps']);
  assert.equal(U.badgeProgress('reps', 1234, 2500), '1234 of 2500 reps');
});

test('shown once they can be earned: rides only → the 30 ride badges; a workout → Workouts and Reps; no bike → those two', () => {
  const rides = [ride(at(2026, 11, 1)), ride(at(2026, 11, 2))];
  const r = B.badgeBoard(rides, { now: NOW });
  assert.deepEqual([r.groups.map((g) => g.id), r.total], [['rides', 'distance', 'time', 'streak', 'longest'], 30]);
  const w = B.badgeBoard([...rides, workout(at(2026, 11, 3))], { now: NOW });
  assert.deepEqual([w.groups.map((g) => g.id).slice(5), w.total], [['workouts', 'reps'], 44]);
  const none = B.badgeBoard([], { now: NOW, bike: false });
  assert.deepEqual([none.groups.map((g) => g.id).slice(5), none.total], [['workouts', 'reps'], 44]);
  assert.deepEqual(B.badgeBoard([workout(at(2026, 11, 3), { demo: true })], { now: NOW }).groups.length, 5,
    'a demo workout shows nothing new');
  const all = B.badgeBoard([workout(at(2026, 11, 3), { sets: [reps('goblet-squat', 8, { kg: 12 }), hold('plank', 30),
    reps('push-up', 10)] })], { now: NOW });
  assert.deepEqual([all.groups.map((g) => g.id).slice(5), all.total], [['workouts', 'reps', 'lifted', 'hold'], 54]);
  const page = U.badgePageModel([workout(at(2026, 11, 3))], { now: NOW });
  assert.deepEqual(page.groups.slice(5).map((g) => [g.title, g.count, g.earned.map((e) => e.label), g.next.progress]),
    [['Workouts', '1 of 7', ['1 workout'], '1 of 10 workouts'], ['Reps', '0 of 7', [], '30 of 1000 reps']]);
  assert.equal(page.count, '1 of 44 earned');
});

test('a workout\'s summary strip: its challenge level and its badges, after its own cards; a demo none', () => {
  const list = [workout(at(2026, 12, 1)), workout(at(2026, 12, 2))];
  const cards = U.strengthBadgeCards(list[0], list, {});
  assert.deepEqual(cards.map((c) => [c.type, c.k, c.v, c.d]), [['badge', 'Badge earned', '1 workout',
    'Next: 10 workouts']]);
  assert.deepEqual(U.strengthBadgeCards(list[1], list, {}), [], 'the second workout earned none');
  assert.deepEqual(U.strengthBadgeCards(workout(at(2026, 12, 3), { demo: true }), [], {}), []);
});

// ---- the monthly workouts challenge (D25 maths) -------------------------------------------------------------------

test('workout targets: average × 1.25 rounded up, never below 4; silver 75 %, bronze 50 % rounded; starter 4 / 8 / 12', () => {
  assert.deepEqual(C.WORKOUT_RULES.fallback, { bronze: 4, silver: 8, gold: 12 });
  assert.deepEqual(C.workoutTargets(null), { bronze: 4, silver: 8, gold: 12, fallback: true });
  assert.deepEqual(C.workoutTargets(0), { bronze: 4, silver: 8, gold: 12, fallback: true });
  const g = (base) => { const x = C.workoutTargets(base); return [x.bronze, x.silver, x.gold]; };
  assert.deepEqual(g(1), [2, 3, 4], 'never below 4, and three distinct levels');
  assert.deepEqual(g(4), [3, 4, 5]);
  assert.deepEqual(g(8), [5, 8, 10]);
  assert.deepEqual(g(10), [7, 10, 13], '12.5 → 13; 6.5 → 7; 9.75 → 10');
  assert.deepEqual(g(12), [8, 11, 15]);
  for (let base = 0.1; base < 60; base += 0.7) {
    const [b, s, gold] = g(base);
    assert.ok(b < s && s < gold && gold >= base * 1.25 - 1e-9, `base ${base}: ${b} < ${s} < ${gold}`);
  }
});

test('a month\'s workouts challenge: whole months only, counted workouts only (no demo, no 2-set workout, no ride)', () => {
  const list = [
    workout(at(2026, 8, 20)),                                                         // first month: left out
    workout(at(2026, 9, 2)), workout(at(2026, 9, 9)),                                 // September: 2
    ...[1, 5, 9, 12, 20, 25, 28, 30].map((d) => workout(at(2026, 10, d))),          // October: 8
    workout(at(2026, 11, 3)), workout(at(2026, 11, 4), { demo: true }),
    workout(at(2026, 11, 5), { sets: [reps('push-up', 10), reps('push-up', 10)] }), ride(at(2026, 11, 6)),   // Nov: 1
    workout(at(2026, 12, 1)), workout(at(2026, 12, 2)), workout(at(2026, 12, 3)), ride(at(2026, 12, 2)),
  ];
  const dec = C.workoutMonthChallenge(list, NOW);
  assert.deepEqual([dec.months, dec.base, dec.count], [3, 11 / 3, 3]);
  assert.deepEqual([dec.targets.bronze, dec.targets.silver, dec.targets.gold], [3, 4, 5]);   // 4.58 → 5; 2.5 → 3
  assert.equal(dec.level, 'bronze');
  const sep = C.workoutMonthChallenge(list, at(2026, 9, 15));
  assert.deepEqual([sep.months, sep.base, sep.targets.fallback], [0, null, true], 'only the partial first month before');
  const m = UC.workoutChallengeCardModel(list, { now: NOW });
  assert.equal(m.title, 'December: 5 workouts');
  assert.equal(m.sub, '3 so far · 29 days left');
  assert.equal(m.next, 'Bronze reached · 1 more to silver');
  assert.deepEqual(m.levels.map((l) => [l.km, l.reached]), [['3 workouts', true], ['4 workouts', false],
    ['5 workouts', false]]);
  assert.deepEqual(m.history.map((h) => [h.short, h.level]), [['Aug', null], ['Sept', null], ['Oct', 'gold'],
    ['Nov', null]], 'September: the starter challenge (4 / 8 / 12), 2 workouts');
  assert.equal(m.history[2].sr, 'October 2026: Gold, 8 of 4 workouts');
});

test('what a workout did for its month: the levels it crossed, deterministic; demo and uncounted workouts none', () => {
  const list = [workout(at(2026, 8, 20)), workout(at(2026, 9, 2)), workout(at(2026, 9, 9)),   // October: 2 / 3 / 4
    workout(at(2026, 10, 1)), workout(at(2026, 10, 5)), workout(at(2026, 10, 9)), workout(at(2026, 10, 12))];
  assert.equal(C.workoutChallenge(list[3], list), null, 'one workout: no level yet');
  assert.deepEqual(C.workoutChallenge(list[4], list), { start: at(2026, 10, 1, 0), key: '2026-10',
    targets: { bronze: 2, silver: 3, gold: 4, fallback: false }, before: 1, after: 2, from: null, to: 'bronze',
    crossed: ['bronze'] });
  assert.deepEqual(C.workoutChallenge(list[6], list).crossed, ['gold']);
  assert.equal(C.workoutChallenge(workout(at(2026, 10, 20), { demo: true }), list), null);
  assert.deepEqual(UC.workoutChallengeAchievement(list[5], list), { type: 'challenge', icon: 'workout',
    k: 'October challenge', v: 'Silver', est: false, d: '3 workouts so far' });
});

test('Progress: the workouts card with or without a bike; the km card left out without a bike and without rides', () => {
  assert.equal(UC.workoutChallengeShown([ride(at(2026, 11, 1))], {}), false);
  assert.equal(UC.workoutChallengeShown([workout(at(2026, 11, 1), { demo: true })], {}), false);
  assert.equal(UC.workoutChallengeShown([workout(at(2026, 11, 1))], {}), true);
  assert.equal(UC.workoutChallengeShown([], { activities: { bike: false } }), true);
  const ctx = { dom: { h: () => ({}) } };
  assert.equal(UC.challengeCard(ctx, [], { activities: { bike: false } }, NOW), null);
  assert.notEqual(UC.challengeCard(ctx, [ride(at(2026, 11, 1))], { activities: { bike: false } }, NOW), null);
  assert.notEqual(UC.challengeCard(ctx, [], {}, NOW), null, 'with a bike the km card is always there');
});

// ---- the year page --------------------------------------------------------------------------------------------------

test('the year\'s Strength card: counted workouts of that year, reps, weight lifted, longest hold; none without one', () => {
  const list = [ride(at(2026, 3, 1)), workout(at(2025, 12, 31)),
    workout(at(2026, 2, 1), { sets: [reps('goblet-squat', 10, { kg: 20 }), reps('goblet-squat', 10, { kg: 20 }),
      hold('plank', 75)] }),
    workout(at(2026, 5, 1)), workout(at(2026, 6, 1), { demo: true })];
  assert.deepEqual(Y.yearStrength(list, 2026), { workouts: 2, sets: 6, reps: 50, kg: 400, holdSec: 75 });
  const m = YV.yearStrengthModel(list, 2026);
  assert.deepEqual(m.cells.map((c) => [c.label, c.parts[0].num]), [['Workouts', '2'], ['Reps', '50'],
    ['Weight lifted', '400 kg'], ['Longest hold', '1:15']]);
  assert.equal(YV.yearStrengthModel([ride(at(2026, 3, 1))], 2026), null);
  assert.ok(YV.yearPageModel(list, 2026, { now: NOW }).strength, 'on the page');
  assert.deepEqual([0, 850, 1000, 12_345, 123_456].map((kg) => YV.liftedText(kg)), ['--', '850 kg', '1 t', '12.3 t',
    '123 t']);
  assert.deepEqual([500, 5000].map((kg) => YV.liftedText(kg, 'imperial')), ['1102 lb', '5.5 tons']);
});

// ---- hooks, release ---------------------------------------------------------------------------------------------------

test('hooks: Progress, the workout summary\'s strip, the Badges page; the spec; 2.7.0 or later on both version lines', () => {
  const progress = read('js/ui/views/progress.js');
  assert.match(progress, /challenge: \(\) => challengeCard\(this\.ctx, rides, settings, now\),[^\n]*\n {6}workoutChallenge: \(\) => workoutChallengeCard\(this\.ctx, rides, settings, now\),/);
  const detail = read('js/ui/views/strength-detail.js');
  assert.match(detail, /const chal = workoutChallengeAchievement\(this\.record, this\.records\);/);
  assert.match(detail, /cards\.push\(\.\.\.strengthBadgeCards\(this\.record, this\.records, this\.ctx\.settings\)\);/);
  assert.match(read('js/ui/views/badges.js'), /badgePageModel\(this\.rides, \{ units, now: Date\.now\(\), bike \}\)/);
  const ux = read('docs/UX_SPEC.md');
  assert.match(ux, /\n### 7\.50 Strength rewards \(2\.7\.0\)\n/);
  assert.match(ux, /\n### 9\.39 Strength rewards \(2\.7\.0\)\n/);
  // 2.7.0 or a later release, the same on both lines (2.8.0 moved them on)
  const [app, sw] = [/APP_VERSION = '([\d.]+)'/.exec(read('js/app.js'))[1], /VERSION = '([\d.]+)'/.exec(read('sw.js'))[1]];
  assert.equal(app, sw);
  assert.ok(app.split('.').map(Number).reduce((a, v) => a * 100 + v, 0) >= 20700, app);
});

// Strength days (2.1 H7; ARCHITECTURE §10 D38, PLAN §2-A #31, §3.10, §4.8, UX_SPEC §9.25.1): js/train/strength-week.js
// (the strength-day rule over the ride week, when the goal shows, the workout that reached it), the week card's line
// (views/ride-home.js weekModel), the Progress goal card's (views/progress.js strengthGoalLine), the summary's
// STRENGTH GOAL header and strip card (views/strength-detail.js), the "How workouts count" sheet (strings.explain) and
// the H7 block of js/i18n/en.js against UX §9.25.1. The stretch routines of 2.1 come from F1 in parallel, so the
// stretch rule is tested on fixtures (your own stretches, a routine like PLAN §3.5's) and, once the library holds
// them, on F1's routines too. Time zone pinned to Paris (DST weeks). Run: npm test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

process.env.TZ = 'Europe/Paris';
const W = await import('../js/train/strength-week.js');
const A = await import('../js/core/activity.js');
const S = await import('../js/core/strength.js');
const RH = await import('../js/ui/views/ride-home.js');
const P = await import('../js/ui/views/progress.js');
const SD = await import('../js/ui/views/strength-detail.js');
const M = await import('../js/ride/metrics.js');
const { STRENGTH_LIBRARY, strengthWorkoutById } = await import('../js/core/strength-library.js');
const { DEFAULT_SETTINGS, LIMITS, mergeSettings } = await import('../js/core/settings.js');
const { STRINGS, explain, t } = await import('../js/ui/strings.js');

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const at = (y, mo, d, h = 18, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
// the week of Monday 23 – Sunday 29 November 2026; "now" is Friday 27, 20:00
const NOW = at(2026, 11, 27, 20);
let seq = 0;

/** A done set of an exercise (the engine's shape, trimmed to what counting reads). */
const done = (ex, extra = {}) => ({ ex, status: 'done', mode: 'reps', reps: 10, ...extra });
const sets = (ex, n, extra) => Array.from({ length: n }, () => done(ex, extra));

/** A strength record; `exercises` are your own exercises as copied into the workout it ran. */
function rec(start, list, { exercises = [], demo = false, id = null } = {}) {
  seq += 1;
  return { id: id ?? `s${seq}`, kind: 'strength', schema: 3, startedAt: start, endedAt: start + 20 * 60_000,
    source: demo ? 'sim' : 'timer', name: '', notes: '', rpe: null, summary: { movingSec: 1200, workSec: 600 },
    strength: { v: 1, workout: { id: `sw-${seq}`, name: 'Mine', blocks: [], exercises }, sets: list },
    achievements: [], laps: [] };
}

/** A library workout played whole: one done set per work step (each side its own set), as the engine logs them. */
function played(wid, start) {
  const w = S.resolveLoads(strengthWorkoutById(wid), { equipment: null });
  const steps = S.expandSteps(w, { defaults: { prepSec: 10 } }).filter((s) => s.kind === 'work');
  const out = rec(start, steps.map((s) => done(s.ex, { mode: s.mode, side: s.side, block: s.block, round: s.round,
    set: s.set })));
  out.strength.workout = w;
  return out;
}

const ride = (start, min = 30) => ({ id: `r${start}`, startedAt: start, endedAt: start + min * 60_000, source: 'bike',
  summary: { movingSec: min * 60, distanceM: 10_000, kcal: 300 }, laps: [], achievements: [] });

// own exercises: two stretches of yours and a towel row (a pull)
const MINE = [{ id: 'cx-reach', name: 'Reach', pattern: 'stretch' }, { id: 'cx-fold', name: 'Fold', pattern: 'stretch' },
  { id: 'cx-towel-row', name: 'Towel row', pattern: 'pull' }];
/** A stretch routine like PLAN §3.5's "Stretch after riding": stretches, each side, then one slow glute bridge set. */
const stretchRoutine = (start) => rec(start, [...sets('cx-reach', 2), ...sets('cx-fold', 4), done('glute-bridge')],
  { exercises: MINE });
/** A warm-up like "Warm-up before riding": jumping jacks (cardio), stretches, a glute bridge set and a squat set. */
const warmUp = (start) => rec(start, [done('jumping-jack', { mode: 'time' }), ...sets('cx-reach', 3),
  done('glute-bridge'), done('bodyweight-squat')], { exercises: MINE });

// ---- the rule -----------------------------------------------------------------------------------------------------

test('STRENGTH_DAY_RULE is activity.js\'s rule: 3 done sets, never stretch or cardio', () => {
  assert.deepEqual({ ...W.STRENGTH_DAY_RULE }, { minSets: 3, notPatterns: ['stretch', 'cardio'] });
  assert.ok(Object.isFrozen(W.STRENGTH_DAY_RULE));
  assert.equal(W.STRENGTH_DAY_RULE.minSets, A.COUNTING.strengthDaySets);
  assert.equal(W.STRENGTH_DAY_RULE.notPatterns, A.NON_STRENGTH_PATTERNS);
});

test('isStrengthDay: 3 done sets of strength exercises, the day\'s workouts added up; partial counts, skipped not', () => {
  assert.equal(W.isStrengthDay([rec(at(2026, 11, 24), sets('push-up', 3))]), true);
  assert.equal(W.isStrengthDay([rec(at(2026, 11, 24), sets('push-up', 2))]), false, 'two sets');
  assert.equal(W.isStrengthDay([rec(at(2026, 11, 24, 8), sets('push-up', 2)), rec(at(2026, 11, 24, 19), sets('plank', 1))]),
    true, 'two workouts of one day add up');
  assert.equal(W.isStrengthDay([rec(at(2026, 11, 24), [...sets('push-up', 2), done('push-up', { status: 'skipped' })])]),
    false, 'a skipped set is not done');
  assert.equal(W.isStrengthDay([rec(at(2026, 11, 24), [...sets('plank', 2), done('plank', { status: 'partial' })])]),
    true, 'a timed set ended early with Done counts (DONE_STATUSES)');
  assert.equal(W.isStrengthDay([rec(at(2026, 11, 24), [...sets('high-knees', 3), ...sets('jumping-jack', 3)])]), false,
    'cardio never');
  assert.equal(W.isStrengthDay([rec(at(2026, 11, 24), sets('push-up', 5), { demo: true })]), false, 'a demo never');
  assert.equal(W.isStrengthDay([ride(at(2026, 11, 24), 90)]), false, 'a ride is no strength day');
  assert.equal(W.isStrengthDay([]), false);
  assert.equal(W.isStrengthDay(undefined), false);
  // an exercise this phone does not know counts (a newer app's exercise; activity.strengthSetCount)
  assert.equal(W.isStrengthDay([rec(at(2026, 11, 24), sets('no-such-exercise', 3))]), true);
  // patternOf can be passed in (tests, a future catalogue)
  const allStretch = () => 'stretch';
  assert.equal(W.isStrengthDay([rec(at(2026, 11, 24), sets('push-up', 3))], { patternOf: allStretch }), false);
});

test('a stretch routine is not a strength day: your own stretches never count, a strength exercise of yours does', () => {
  assert.equal(A.strengthSetCount(stretchRoutine(at(2026, 11, 24))), 1, 'only its glute bridge set');
  assert.equal(W.isStrengthDay([stretchRoutine(at(2026, 11, 24))]), false);
  assert.equal(W.isStrengthDay([rec(at(2026, 11, 24), sets('cx-reach', 12), { exercises: MINE })]), false,
    'a stretch-only routine, however long');
  assert.equal(W.isStrengthDay([warmUp(at(2026, 11, 24))]), false, 'a warm-up: 2 strength sets');
  assert.equal(W.isStrengthDay([rec(at(2026, 11, 24), sets('cx-towel-row', 3), { exercises: MINE })]), true,
    'your own towel row is a pull');
  const week = W.strengthDaysThisWeek([stretchRoutine(at(2026, 11, 23)), stretchRoutine(at(2026, 11, 25)),
    warmUp(at(2026, 11, 26))], { now: NOW, goal: 2 });
  assert.deepEqual(week, { days: 0, goal: 2, met: false, dayKeys: [] }, 'a week of stretching: no strength day');
});

test('the library: a 7-minute circuit, Core 10, Full body and Band upper body are strength days played whole', () => {
  for (const wid of ['st-7min', 'st-core-10', 'st-full-body', 'st-band-upper']) {
    assert.equal(W.isStrengthDay([played(wid, at(2026, 11, 24))]), true, wid);
  }
  // the 7-minute circuit's jumping jacks and high knees are cardio: 11 of its 13 sets count
  assert.equal(A.strengthSetCount(played('st-7min', at(2026, 11, 24))), 11);
  // 2.1 F1 adds "Warm-up before riding" and "Stretch after riding" (PLAN §3.5): neither makes a strength day alone
  for (const wid of ['st-warmup', 'st-stretch']) {
    if (!STRENGTH_LIBRARY.some((w) => w.id === wid)) continue;   // until F1's routines are merged
    assert.equal(W.isStrengthDay([played(wid, at(2026, 11, 24))]), false, `${wid} played whole is no strength day`);
  }
});

// ---- the week -----------------------------------------------------------------------------------------------------

test('strengthDaysThisWeek: Monday to Sunday, local; a day counts once; later records left out; met at the goal', () => {
  const history = [
    rec(at(2026, 11, 22, 21), sets('push-up', 4)),                     // Sunday before: last week
    rec(at(2026, 11, 23, 0, 0), sets('bodyweight-squat', 3)),          // Monday 00:00: this week
    rec(at(2026, 11, 25, 7), sets('push-up', 3)),                      // Wednesday, twice: one day
    rec(at(2026, 11, 25, 19), sets('plank', 3)),
    rec(at(2026, 11, 26, 12), sets('push-up', 6), { demo: true }),     // Thursday: a demo, never
    ride(at(2026, 11, 26, 18), 60),
    rec(at(2026, 11, 28, 9), sets('push-up', 3)),                      // Saturday: after now
  ];
  const w = W.strengthDaysThisWeek(history, { now: NOW, goal: 2 });
  assert.deepEqual(w, { days: 2, goal: 2, met: true, dayKeys: ['2026-11-23', '2026-11-25'] });
  assert.deepEqual(W.strengthDaysThisWeek(history, { now: NOW, goal: 3 }).met, false, '2 of 3');
  const sunday = W.strengthDaysThisWeek(history, { now: at(2026, 11, 29, 23, 59), goal: 3 });
  assert.deepEqual([sunday.days, sunday.met, sunday.dayKeys.at(-1)], [3, true, '2026-11-28'], 'Saturday, once it is past');
  const nextMonday = W.strengthDaysThisWeek(history, { now: at(2026, 11, 30, 0, 0), goal: 2 });
  assert.deepEqual([nextMonday.days, nextMonday.dayKeys], [0, []], 'a new week starts at Monday 00:00');
  const before = W.strengthDaysThisWeek(history, { now: at(2026, 11, 22, 23, 59), goal: 2 });
  assert.deepEqual(before.dayKeys, ['2026-11-22'], 'Sunday 22 belongs to the week before');
  // the same week as the weekly ring (insights.weekProgress)
  const ringDays = M.weekProgress(history, 150, NOW).days.map((d) => d.date);
  assert.ok(w.dayKeys.every((k) => ringDays.includes(k)) && ringDays[0] === '2026-11-23' && ringDays[6] === '2026-11-29');
  // only the week's records go through the rule: a long history is never walked set by set
  const read = new Set();
  const spy = (ex, r) => { read.add(r.id); return A.patternOf(ex, r); };
  const october = Array.from({ length: 200 }, (_, i) => rec(at(2026, 10, 1 + (i % 28), 8), sets('push-up', 3)));
  assert.deepEqual(W.strengthDaysThisWeek([...october, ...history], { now: NOW, goal: 2, patternOf: spy }), w);
  assert.deepEqual([...read].sort(), [history[1].id, history[2].id, history[3].id].sort(),
    'this week\'s records up to now, not demo: October, last Sunday, the demo and Saturday are never read');
});

test('strengthDaysThisWeek: the goal as Settings keeps it — 0 is off (never met), a broken goal is the default 2', () => {
  const two = [rec(at(2026, 11, 23), sets('push-up', 3)), rec(at(2026, 11, 24), sets('push-up', 3))];
  assert.deepEqual(W.strengthDaysThisWeek(two, { now: NOW, goal: 0 }), { days: 2, goal: 0, met: false,
    dayKeys: ['2026-11-23', '2026-11-24'] }, 'off: the days still count, nothing is met');
  assert.equal(W.strengthDaysThisWeek(two, { now: NOW }).goal, DEFAULT_SETTINGS.goals.strengthDays);
  for (const [goal, want] of [[1, 1], [7, 7], [3.4, 3], [3.5, 4], [8, 2], [-1, 2], ['3', 2], [null, 2], [NaN, 2]]) {
    assert.equal(W.strengthDaysThisWeek(two, { now: NOW, goal }).goal, want, `goal ${String(goal)}`);
    assert.equal(mergeSettings({ goals: { strengthDays: goal } }).goals.strengthDays, want, 'settings agree');
  }
  assert.deepEqual(LIMITS.strengthDays, { min: 0, max: 7 });
  assert.equal(W.strengthDaysThisWeek(two, { now: NOW, goal: 1 }).met, true);
  assert.deepEqual(W.strengthDaysThisWeek(two, { now: Number.NaN, goal: 2 }), { days: 0, goal: 2, met: false, dayKeys: [] });
  assert.deepEqual(W.strengthDaysThisWeek(null, { now: NOW }), { days: 0, goal: 2, met: false, dayKeys: [] });
});

test('strengthDaysThisWeek: DST weeks in Paris — the clocks change on a Sunday, the week still has 7 local days', () => {
  // autumn: Sunday 25 October 2026 has 25 hours; spring: Sunday 29 March 2026 has 23
  for (const [mon, sun, next] of [[[2026, 10, 19], [2026, 10, 25], [2026, 10, 26]],
    [[2026, 3, 23], [2026, 3, 29], [2026, 3, 30]]]) {
    const history = [rec(at(...mon, 0, 5), sets('push-up', 3)), rec(at(...sun, 23, 30), sets('push-up', 3)),
      rec(at(...next, 0, 30), sets('push-up', 3))];
    const w = W.strengthDaysThisWeek(history, { now: at(...sun, 23, 45), goal: 2 });
    assert.deepEqual(w.dayKeys, [A.dayKeyOf(at(...mon, 12)), A.dayKeyOf(at(...sun, 12))], `the week of ${mon.join('-')}`);
    const after = W.strengthDaysThisWeek(history, { now: at(...next, 1, 0), goal: 2 });
    assert.deepEqual(after.dayKeys, [A.dayKeyOf(at(...next, 12))], 'Monday 00:30 starts the next week');
  }
});

// ---- when it shows; the workout that reached it ------------------------------------------------------------------------

test('strengthGoalShown: a goal above 0 and a strength workout on this phone (a demo one never)', () => {
  const one = rec(at(2026, 11, 10), sets('push-up', 1));   // any strength record, even a short one, weeks ago
  assert.equal(W.strengthGoalShown([], 2), false);
  assert.equal(W.strengthGoalShown([ride(at(2026, 11, 24))], 2), false, 'a rider who never does strength sees nothing');
  assert.equal(W.strengthGoalShown([rec(at(2026, 11, 24), sets('push-up', 3), { demo: true })], 2), false);
  assert.equal(W.strengthGoalShown([ride(at(2026, 11, 24)), one], 2), true);
  assert.equal(W.strengthGoalShown([one], 0), false, 'Off');
  assert.equal(W.strengthGoalShown([one], undefined), true, 'the default goal');
  assert.equal(W.strengthGoalShown([stretchRoutine(at(2026, 11, 24))], 1), true, 'a stretch routine is a strength workout');
  assert.equal(W.strengthGoalShown(null, 2), false);
});

test('reachedStrengthGoal: the workout that made the goal, once a week; later and same-day ones never', () => {
  const mon = rec(at(2026, 11, 23, 18), sets('push-up', 3));
  const wed = rec(at(2026, 11, 25, 18), sets('push-up', 3));
  const wedAgain = rec(at(2026, 11, 25, 20), sets('plank', 3));
  const fri = rec(at(2026, 11, 27, 7), sets('push-up', 3));
  const all = [fri, wedAgain, mon, wed];   // any order
  assert.equal(W.reachedStrengthGoal(all, mon, { goal: 2 }), null, '1 of 2');
  assert.deepEqual(W.reachedStrengthGoal(all, wed, { goal: 2 }), { days: 2, goal: 2, met: true,
    dayKeys: ['2026-11-23', '2026-11-25'] }, 'the second strength day');
  assert.equal(W.reachedStrengthGoal(all, wedAgain, { goal: 2 }), null, 'the same day again: once');
  assert.equal(W.reachedStrengthGoal(all, fri, { goal: 2 }), null, '3 of 2: once a week');
  assert.deepEqual(W.reachedStrengthGoal(all, fri, { goal: 3 })?.days, 3, 'a goal of 3: Friday');
  assert.deepEqual(W.reachedStrengthGoal(all, mon, { goal: 1 })?.dayKeys, ['2026-11-23'], 'a goal of 1: the first');
  assert.equal(W.reachedStrengthGoal(all, wed, { goal: 0 }), null, 'Off');
  assert.deepEqual(W.reachedStrengthGoal(all, wed)?.goal, 2, 'the default goal');
  // the week is the record's own: next week's workouts change nothing, and neither does opening it later
  const nextWeek = [...all, rec(at(2026, 11, 30, 8), sets('push-up', 3)), rec(at(2026, 12, 1, 8), sets('push-up', 3))];
  assert.equal(W.reachedStrengthGoal(nextWeek, wed, { goal: 2 })?.days, 2);
  // a stretch routine reaches nothing: not after one strength day, nor in a week already met
  const stretch = stretchRoutine(at(2026, 11, 24));
  assert.equal(W.reachedStrengthGoal([mon, stretch], stretch, { goal: 2 }), null, 'still 1 of 2');
  assert.equal(W.reachedStrengthGoal([mon, stretch], stretch, { goal: 1 }), null, 'Monday already made it');
  const late = stretchRoutine(at(2026, 11, 26));
  assert.equal(W.reachedStrengthGoal([...all, late], late, { goal: 3 }), null, 'a stretch day is no third day');
});

test('reachedStrengthGoal: two short workouts make the day — the one that tipped it; ties, copies, demo, other kinds', () => {
  const mon = rec(at(2026, 11, 23, 18), sets('push-up', 3));
  const am = rec(at(2026, 11, 26, 8), sets('push-up', 2));
  const pm = rec(at(2026, 11, 26, 19), sets('bodyweight-squat', 2));
  assert.equal(W.reachedStrengthGoal([mon, am, pm], am, { goal: 2 }), null, '2 sets: not yet a strength day');
  assert.equal(W.reachedStrengthGoal([mon, am, pm], pm, { goal: 2 })?.days, 2, 'with the evening one: 4 sets');
  // the stored copy of the record (same id) is left out: the record as passed counts (the set editor's changes)
  const skip = (s) => ({ ...s, status: 'skipped', reps: 0 });
  const edited = { ...pm, strength: { ...pm.strength, sets: pm.strength.sets.map(skip) } };
  assert.equal(W.reachedStrengthGoal([mon, am, pm], edited, { goal: 2 }), null, 'edited down to 0 sets: 2 in the day');
  const oneLeft = { ...pm, strength: { ...pm.strength, sets: [done('bodyweight-squat'), skip(done('bodyweight-squat'))] } };
  assert.equal(W.reachedStrengthGoal([mon, am, pm], oneLeft, { goal: 2 })?.days, 2, '1 set left: 3 in the day still');
  const fixed = { ...am, strength: { ...am.strength, sets: sets('push-up', 3) } };
  assert.equal(W.reachedStrengthGoal([mon, am, pm], fixed, { goal: 2 })?.days, 2, 'edited up to 3 sets: the morning');
  // two records starting at the same moment: the smaller id is first
  const a = rec(at(2026, 11, 26, 8), sets('push-up', 3), { id: 's-a' });
  const b = rec(at(2026, 11, 26, 8), sets('push-up', 3), { id: 's-b' });
  assert.equal(W.reachedStrengthGoal([mon, a, b], a, { goal: 2 })?.days, 2);
  assert.equal(W.reachedStrengthGoal([mon, a, b], b, { goal: 2 }), null);
  // a demo, a ride, another kind, a broken record: never
  assert.equal(W.reachedStrengthGoal([mon], rec(at(2026, 11, 26), sets('push-up', 3), { demo: true }), { goal: 2 }), null);
  assert.equal(W.reachedStrengthGoal([mon], ride(at(2026, 11, 26)), { goal: 2 }), null);
  assert.equal(W.reachedStrengthGoal([mon], { kind: 'rowing', startedAt: at(2026, 11, 26) }, { goal: 1 }), null);
  assert.equal(W.reachedStrengthGoal([mon], { kind: 'strength', startedAt: Number.NaN }, { goal: 1 }), null);
  assert.equal(W.reachedStrengthGoal([mon], null, { goal: 1 }), null);
  // deleting the earlier day: the next strength day reaches the goal again (the history decides, nothing is stored)
  const sat = rec(at(2026, 11, 28, 10), sets('push-up', 3));
  assert.equal(W.reachedStrengthGoal([mon, am, pm, sat], sat, { goal: 2 }), null);
  assert.equal(W.reachedStrengthGoal([am, pm, sat], sat, { goal: 2 })?.days, 2, 'Monday deleted');
});

// ---- the week card, Progress ------------------------------------------------------------------------------------------

test('the week card: "Strength · 1 of 2 days" once a strength workout exists; met, the goal off, never a demo', () => {
  const line = (records, strengthDays, now = NOW) => RH.weekModel(records, { weeklyMinutes: 150, strengthDays, now }).strength;
  const lastWeek = rec(at(2026, 11, 18), sets('push-up', 3));
  assert.equal(line([], 2), null, 'nothing new for a rider without workouts');
  assert.equal(line([ride(at(2026, 11, 24))], 2), null);
  assert.equal(line([rec(at(2026, 11, 24), sets('push-up', 3), { demo: true })], 2), null, 'a demo workout');
  assert.equal(line([lastWeek], 0), null, 'Off');
  assert.deepEqual(line([lastWeek], 2), { days: 0, goal: 2, met: false, text: 'Strength · 0 of 2 days' });
  const one = [lastWeek, rec(at(2026, 11, 24), sets('push-up', 3))];
  assert.equal(line(one, 2).text, 'Strength · 1 of 2 days', 'PLAN §1.2 "Try this" 5');
  assert.equal(line([...one, rec(at(2026, 11, 26), sets('plank', 3))], 2).text, 'Strength · 2 of 2 days · done');
  assert.equal(line([...one, rec(at(2026, 11, 26), sets('plank', 3))], 2).met, true);
  assert.equal(line(one, 1).text, 'Strength · 1 of 1 day · done', 'the .one twin is the goal\'s');
  assert.equal(line([lastWeek], 1).text, 'Strength · 0 of 1 day');
  assert.equal(line(one, 4).text, 'Strength · 1 of 4 days');
  assert.equal(line(one, undefined).text, 'Strength · 1 of 2 days', 'no setting: the default goal');
  assert.equal(line([stretchRoutine(at(2026, 11, 24))], 2).text, 'Strength · 0 of 2 days', 'stretching: shown, 0 days');
  // the rest of the model is untouched
  const m = RH.weekModel(one, { weeklyMinutes: 150, strengthDays: 2, now: NOW });
  assert.equal(m.value, M.weekProgress(one, 150, NOW).minutes);
  assert.equal(m.days.length, 7);
});

test('the week card\'s markup: under the week\'s lines, before the streak line, in both layouts; its long-press', () => {
  const src = read('js/ui/views/ride-home.js');
  const week = src.slice(src.indexOf('const renderWeek = () => {'), src.indexOf('// ---- today card'));
  assert.match(week, /weekModel\(s\.rides, \{ weeklyMinutes: ctx\.settings\?\.goals\?\.weeklyMinutes,\n\s+strengthDays: ctx\.settings\?\.goals\?\.strengthDays, planned: plannedWeek\(ctx\) \}\)/);   // 3.2 (E2)
  assert.match(week, /const strengthEl = m\.strength && h\('span', \{ class: 'week__sub', dataset: \{ metric: 'counting' \} \}, m\.strength\.text\);/);
  assert.match(week, /h\('span', \{ class: 'week__big' \}, m\.compact\), strengthEl, streakEl\)/, 'compact: under its one line');
  assert.match(week, /h\('span', \{ class: 'week__sub' \}, m\.sub\), strengthEl, streakEl\);/, 'full: after the sub-line');
  // the long-press ("How workouts count") shows the week's value: "1" "of 2 strength days"
  const explainSrc = src.slice(src.indexOf('const explainValue = (metric) => {'), src.indexOf('s.offs.push(longPress(page'));
  assert.match(explainSrc, /case 'counting': \{/);
  assert.match(explainSrc, /unit: t\('week\.strength\.unit', \{ n: fmtInt\(sw\.goal\) \}\)/);
  assert.equal(t('week.strength.unit', { n: '2' }), 'of 2 strength days');
  assert.equal(t('week.strength.unit', { n: '1' }), 'of 1 strength day');
});

test('Progress: the goal card\'s line says the same; focusable, its long-press explains how workouts count', () => {
  const one = [rec(at(2026, 11, 24), sets('push-up', 3))];
  assert.deepEqual(P.strengthGoalLine(one, { goals: { strengthDays: 2 } }, NOW),
    { days: 1, goal: 2, met: false, text: 'Strength · 1 of 2 days' });
  assert.equal(P.strengthGoalLine(one, { goals: { strengthDays: 1 } }, NOW).text, 'Strength · 1 of 1 day · done');
  assert.equal(P.strengthGoalLine(one, { goals: { strengthDays: 0 } }, NOW), null, 'Off');
  assert.equal(P.strengthGoalLine([ride(at(2026, 11, 24))], { goals: { strengthDays: 2 } }, NOW), null);
  assert.equal(P.strengthGoalLine(one, {}, NOW).text, 'Strength · 1 of 2 days', 'no setting: the default goal');
  for (const goal of [0, 1, 2, 3, 7]) {
    for (const records of [[], one, [...one, rec(at(2026, 11, 25), sets('push-up', 3))]]) {
      const a = P.strengthGoalLine(records, { goals: { strengthDays: goal } }, NOW);
      const b = RH.weekModel(records, { strengthDays: goal, now: NOW }).strength;
      assert.deepEqual(a, b, `Progress and the week card agree (goal ${goal}, ${records.length} workouts)`);
    }
  }
  const src = read('js/ui/views/progress.js');
  const card = src.slice(src.indexOf('  goalCard(rides, settings, now) {'), src.indexOf('  streaksCard('));
  assert.match(card, /const sl = strengthGoalLine\(rides, settings, now\);/);
  assert.match(card, /sl && h\('span', \{ class: 'goal__sub', tabindex: 0, dataset: \{ metric: 'counting', value: fmtInt\(sl\.days\),/);
  // 3.5.1 (G1): Edit goal is a pencil on the top line; the strength line stays under the sub-line, before the streaks
  assert.ok(card.indexOf("t('prog.goal.sub'") < card.indexOf('sl && h(') && card.indexOf('sl && h(') < card.indexOf("t('pg.streaks'"),
    'under the sub-line, before the streaks');
  assert.ok(card.indexOf("t('prog.goal.edit')") < card.indexOf("t('prog.goal.sub'"), '3.5.1: the pencil on the top line');
  assert.match(src, /goal: \(\) => this\.goalCard\(rides, settings, now\),\n {6}challenge: \(\) => challengeCard\(this\.ctx, rides, settings, now\),/, 'its place is kept');
  assert.match(src, /export const SUMMARY_CARDS = Object\.freeze\(\['ftpSuggest', 'goal'\]\);/,
    '3.0: on the Progress tab, at the top (3.5.1: the streaks are the goal card\'s line)');
});

// ---- the summary -------------------------------------------------------------------------------------------------------

test('the summary: STRENGTH GOAL after the weekly goal and before a streak; its strip card; demo and others never', () => {
  const mon = rec(at(2026, 11, 23, 18), sets('push-up', 3));
  // a workout stopped early (no "Workout complete") without a best: the header is free for the strength goal
  const wed = rec(at(2026, 11, 25, 18), [...sets('push-up', 3), done('push-up', { status: 'skipped', reps: 0 })]);
  wed.strength.workout.blocks = [{ kind: 'main', format: 'sets', rounds: 1,
    items: [{ ex: 'push-up', mode: 'reps', reps: 10, sets: 4, restSec: 60 }] }];
  const goal = W.reachedStrengthGoal([mon, wed], wed, { goal: 2 });
  assert.ok(goal);
  const cel = SD.strengthCelebration(wed, { strengthGoal: goal });
  assert.deepEqual([cel.level, cel.icon, cel.over, cel.title, cel.line],
    ['strength', 'dumbbell', 'Strength goal', '2 of 2 days', 'Done with 4 days to spare']);
  assert.equal(SD.strengthCelebration(wed, { strengthGoal: null }).level, 'plain');
  assert.equal(SD.strengthCelebration(wed, { strengthGoal: { ...goal, met: false } }).level, 'plain');
  // the days to spare are the weekly goal's words: on a Saturday 1 day, on a Sunday the last day
  const sat = { ...wed, startedAt: at(2026, 11, 28, 18) };
  assert.equal(SD.strengthCelebration(sat, { strengthGoal: goal }).line, 'Done with 1 day to spare');
  const sun = { ...wed, startedAt: at(2026, 11, 29, 18) };
  assert.equal(SD.strengthCelebration(sun, { strengthGoal: goal }).line, 'Done on the last day of the week');
  assert.equal(SD.strengthCelebration(wed, { strengthGoal: { ...goal, days: 1, goal: 1 } }).title, '1 of 1 day');
  // priorities: a best, the workout complete and the weekly goal come first; a streak after it
  const weekAch = { type: 'week', key: 'week', value: 152, goal: 150, spareDays: 4 };
  const streakAch = { type: 'streak', key: 'days', value: 7, best: 9 };
  assert.equal(SD.strengthCelebration({ ...wed, achievements: [weekAch] }, { strengthGoal: goal }).level, 'week');
  assert.equal(SD.strengthCelebration({ ...wed, achievements: [streakAch] }, { strengthGoal: goal }).level, 'strength');
  const prAch = { type: 'pr', key: 'ex:push-up:reps', value: 12, prev: 10, delta: 2, rank: 1 };
  assert.equal(SD.strengthCelebration({ ...wed, achievements: [prAch] }, { strengthGoal: goal }).level, 'pr');
  const complete = { ...wed, strength: { ...wed.strength, sets: sets('push-up', 4) } };
  assert.equal(SD.strengthCelebration(complete, { strengthGoal: goal }).level, 'goal', 'every set done');
  // the strip shows it whatever the header: after the weekly goal's card, before the streak's
  const cards = SD.strengthAchCards({ ...complete, achievements: [prAch, weekAch, streakAch] }, 'metric', { strengthGoal: goal });
  assert.deepEqual(cards.map((c) => c.type), ['pr', 'week', 'strength', 'streak']);
  assert.deepEqual(cards[2], { type: 'strength', icon: 'dumbbell', k: 'This week', v: '2 of 2 days', d: 'Strength goal done' });
  assert.deepEqual(SD.strengthAchCards(wed).map((c) => c.type), [], 'without it, as 2.0');
  // a demo is always plain and has no strip; another kind neither
  const demo = { ...wed, source: 'sim' };
  assert.equal(SD.strengthCelebration(demo, { strengthGoal: goal }).level, 'plain');
  assert.deepEqual(SD.strengthAchCards(demo, 'metric', { strengthGoal: goal }), []);
  const other = { id: 'x1', kind: 'rowing', startedAt: at(2026, 11, 25), summary: { movingSec: 600 }, achievements: [] };
  assert.equal(SD.strengthCelebration(other, { strengthGoal: goal }).level, 'plain');
  assert.deepEqual(SD.strengthAchCards(other, 'metric', { strengthGoal: goal }), []);
});

test('the summary page works it out from the history it holds, with the goal from Settings; nothing is stored', () => {
  const src = read('js/ui/views/strength-detail.js');
  const render = src.slice(src.indexOf('  render() {'), src.indexOf('  topbar() {'));
  assert.match(render, /const goal = this\.ctx\.settings\?\.goals\?\.strengthDays;/);
  assert.match(render, /this\.strengthGoal = this\.strength \? reachedStrengthGoal\(this\.records, r, \{ goal \}\) : null;/);
  assert.match(render, /strengthCelebration\(r, \{ units: this\.units, plainTitle: this\.insight\.title, strengthGoal: this\.strengthGoal \}\)/);
  assert.ok(render.indexOf('this.strengthGoal =') < render.indexOf('this.achStrip()'), 'before the strip is built');
  assert.match(src, /strengthAchCards\(this\.record, this\.units, \{ strengthGoal: this\.strengthGoal \}\)/);
  assert.doesNotMatch(src, /type: 'strength'[^\n]*achievements\.push|achievements: \[[^\]]*strength/, 'no achievement written');
});

// ---- How workouts count, the copy ----------------------------------------------------------------------------------------

test('"How workouts count": the explain sheet\'s three texts; WHO is cited for strength days only', () => {
  const e = explain('counting');
  assert.equal(e.title, 'How workouts count');
  assert.equal(e.text, STRINGS['explain.counting.text']);
  assert.equal(e.how, STRINGS['explain.counting.how']);
  assert.equal(STRINGS['wt.menu.counting'], e.title, 'the Workouts tab\'s ⋯ row has the same words');
  const sentences = e.text.split(/(?<=\.) /);
  const who = sentences.filter((s) => /WHO/.test(s));
  assert.deepEqual(who, ['WHO advises strength exercises on 2 or more days a week.']);
  assert.ok(sentences.every((s) => !/WHO/.test(s) || !/minute/i.test(s)), 'never WHO beside the mixed minutes');
  // the words of UX §0.1: rests never count, a workout of 3 sets keeps the day streak, stretches and cardio no strength day
  for (const fact of ["rests don't count", 'at least 3 sets keeps your day streak', 'at least 3 sets of strength exercises',
    "stretches and cardio don't count"]) assert.ok(e.text.includes(fact), fact);
  for (const fact of ['Monday to Sunday', "demo workouts don't count", 'rides only']) assert.ok(e.how.includes(fact), fact);
  // sets add up across a day's workouts for a strength day only: the day streak needs one workout of 3 sets
  // (activity.strengthDayKeys sums a day, streakDayKeys asks for a counted workout), so the sentence names it
  const adds = e.how.split(/(?<=\.) /).filter((s) => /add(s)? up/.test(s));
  assert.ok(adds.length === 1 && /^A strength day adds up the sets of all that day's workouts\b/.test(adds[0]), adds.join(' | '));
  assert.doesNotMatch(e.how, /streak/i);
  // nothing of it changes in imperial: no unit word to swap
  assert.equal(explain('counting', { params: { units: 'imperial' } }).how, e.how);
});

/** The rows of a UX table: key → text, the `.one` twin from its note ("(`.one`: …)"). */
function uxRows(md) {
  const out = new Map();
  for (const line of md.split('\n')) {
    const m = /^\| `([^`]+)`( \(`\.one`\))? \| (.*) \|$/.exec(line);
    if (!m) continue;
    const one = / \(`\.one`: (.*)\)$/.exec(m[3]);
    out.set(m[1], one ? m[3].slice(0, one.index) : m[3]);
    if (m[2]) out.set(`${m[1]}.one`, one?.[1] ?? null);
  }
  return out;
}

test('copy: the 2.1 H7 block word for word in UX §9.25.1, each key in its namespace, .one twins, no guilt, no glyphs', () => {
  const en = read('js/i18n/en.js');
  const block = en.slice(en.indexOf('// ── 2.1 · H7 Strength days (UX §9.25.1) ──'), en.indexOf('// ── end 2.1 · H7 ──'));
  const keys = [...block.matchAll(/^\s*'([^']+)':/gm)].map((m) => m[1]);
  assert.equal(keys.length, 17);
  const ux = read('docs/UX_SPEC.md');
  const s = ux.slice(ux.indexOf('\n#### 9.25.1 Strength days (2.1)'), ux.indexOf('\n### 9.26 '));
  assert.doesNotMatch(s, /Pre-numbered|to be written/, 'the slot is written');
  const rows = uxRows(s);
  assert.deepEqual([...rows.keys()].sort(), [...keys].sort(), 'every key of the block has its line, and only those');
  for (const k of keys) assert.equal(STRINGS[k], rows.get(k), `UX §9.25.1 ${k}`);
  const ns = ['week.strength.', 'prog.goal.strength.', 'cel.strength.', 'explain.counting.'];
  for (const k of keys) assert.ok(ns.some((p) => k.startsWith(p)), `${k} is in an H7 namespace`);
  for (const k of keys.filter((x) => STRINGS[x].includes('{n}'))) assert.equal(typeof STRINGS[`${k}.one`], 'string', `${k}.one`);
  // the Progress card says what the week card says
  for (const k of ['line', 'line.one', 'done', 'done.one']) {
    assert.equal(STRINGS[`prog.goal.strength.${k}`], STRINGS[`week.strength.${k}`], k);
  }
  // no guilt (UX §0.1): the lines say what is done, never what is missing
  const shown = keys.filter((k) => !k.startsWith('explain.')).map((k) => STRINGS[k]);
  for (const text of shown) {
    assert.doesNotMatch(text, /miss|behind|fail|only|left|yet|should|must|need|still|lost|broke|!/i, text);
  }
  for (const k of keys) assert.doesNotMatch(STRINGS[k], /[♥✓⏸▲▼↑↓↻⚡⚑✕●■★]|\b(kg|lb)s?\b/u, k);
  // every key the screens use exists; the reused ones are the weekly goal's
  for (const f of ['js/ui/views/ride-home.js', 'js/ui/views/progress.js', 'js/ui/views/strength-detail.js']) {
    for (const m of read(f).matchAll(/\bt\(\s*'((?:week\.strength|prog\.goal\.strength|cel\.strength)\.[A-Za-z.]+)'/g)) {
      assert.equal(typeof STRINGS[m[1]], 'string', `${f}: ${m[1]}`);
    }
  }
  assert.equal(t('cel.week.sub', { n: 3 }), 'Done with 3 days to spare');
  assert.equal(t('ach.week'), 'This week');
});

test('the module stays pure: no DOM, no clock, no copy; the docs name it', () => {
  const src = read('js/train/strength-week.js');
  assert.doesNotMatch(src, /document|window|localStorage|Date\.now\(|new Date\(\)|\bt\(|strings\.js|i18n/);
  assert.match(src, /from '\.\.\/core\/activity\.js'/);
  assert.match(read('sw.js'), /'\.\/js\/train\/strength-week\.js'/, 'precached');
  const arch = read('docs/ARCHITECTURE.md');
  const d38 = arch.slice(arch.indexOf('- **D38 Strength in the log'), arch.indexOf('- **D39 '));
  assert.doesNotMatch(d38, /to be written/);
  for (const name of ['strengthDaysThisWeek', 'strengthGoalShown', 'reachedStrengthGoal', 'isStrengthDay',
    "explain('counting')", 'strengthGoalLine', 'weekModel().strength']) assert.ok(d38.includes(name), `D38 names ${name}`);
});

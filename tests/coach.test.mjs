// Unit tests for the 1.3 coach pick (js/ride/coach.js, js/ui/coach-card.js; UX §7.27, §9.18; ARCHITECTURE §10 D23),
// run: node --test tests/coach.test.mjs. Every rule and its boundaries — no rides, a new rider, a hard day yesterday
// (two in a row, a big one), form with and without Progress's 28-day baseline, a break, the weekly goal to catch up
// (minutes and days left, out of reach, met), fresh and rested days, otherwise steady — the hard and steady rotations,
// demo rides left out, today / yesterday in local time across a DST change, when the card hides (ride, plan, Not
// today, done today, already the next goal), its words, its kv memory, the goal the next ride takes and its Ride home
// hooks (only rides that could be read). Sam rides a Toputure TEB6. Time zone pinned to Berlin before the modules
// load, so the DST days are real.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

process.env.TZ = 'Europe/Berlin';
const C = await import('../js/ride/coach.js');
const M = await import('../js/ride/metrics.js');
const W = await import('../js/core/workouts.js');
const S = await import('../js/core/settings.js');
const { t, STRINGS } = await import('../js/ui/strings.js');
const { COACH_KV, coachCopy, readCoachMemory } = await import('../js/ui/coach-card.js');
const { rideName } = await import('../js/core/format.js');
const { rig } = await import('./recorder-rig.mjs');

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const at = (y, mo, d, h = 18, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
/** The same local time `n` calendar days later (DST-safe). */
function addDays(ms, n) {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, d.getHours(), d.getMinutes()).getTime();
}
const TUE = at(2026, 11, 24, 9);    // Tuesday 24 Nov 2026, 09:00: six days left in the week (no catching up)
const FRI = at(2026, 11, 27, 9);    // Friday 27 Nov 2026: three days left (Fri, Sat, Sun)
let nextId = 0;

/**
 * A saved ride as rides.list() returns it. Load = TSS from the intensity (100 × h × IF²) unless `tss` is given.
 * @param {number} startedAt
 * @param {{ min?: number, intensity?: number|null, tss?: number|null, rpe?: number|null, demo?: boolean,
 *   zones?: number[]|null, workout?: object|null }} [o]
 */
function ride(startedAt, { min = 30, intensity = 0.7, tss, rpe = null, demo = false, zones = null, workout = null } = {}) {
  nextId += 1;
  const movingSec = min * 60;
  const load = tss !== undefined ? tss : intensity === null ? null : 100 * (movingSec / 3600) * intensity ** 2;
  return {
    id: `r${nextId}`, startedAt, source: demo ? 'sim' : 'bike', name: "Sam's ride", rpe,
    goal: workout ? W.workoutGoal(workout) : null,
    summary: { movingSec, intensity, tss: load, load, powerZoneSecs: zones },
  };
}

/** An easy rider's history: a 30-min ride at IF 0.70 (load 24.5) every `every` days, from `from` to `to` days ago. */
function history(now, { from = 60, to = 4, every = 4 } = {}) {
  const out = [];
  for (let d = from; d >= to; d -= every) out.push(ride(addDays(now, -d)));
  return out;
}

const lib = (id) => W.libraryWorkout(id, t);
const pickOf = (rides, now = TUE, weeklyMinutes = 150) => C.coachPick({ rides, settings: { goals: { weeklyMinutes } },
  now, t });
const brief = (p) => ({ level: p.level, id: p.workout.id, why: p.reason.key.replace('coach.why.', '') });
const formOf = (rides, now = TUE) => {
  const tsb = M.trainingLoad(rides, 1, now).at(-1).tsb;
  return Math.sign(tsb) * Math.round(Math.abs(tsb));
};

/** The easy history plus one big ride 3 days ago whose load is the lowest that brings form (as shown) to `target`. */
function withForm(target, now = TUE) {
  const base = history(now, { to: 8 });
  for (let load = 0; load <= 1000; load += 1) {
    const rides = [...base, ride(addDays(now, -3), { min: 60, intensity: null, tss: load, rpe: 4 })];
    if (formOf(rides, now) === target) return rides;
  }
  throw new Error(`no load gives form ${target}`);
}

/** Two months of riding (a ride every 2 days, 70 to 10 days ago, of load `tss`), then an easy spin 5 days ago. */
function fit(tss, now = TUE) {
  const out = [];
  for (let d = 70; d >= 10; d -= 2) out.push(ride(addDays(now, -d), { min: 60, intensity: null, tss }));
  return [...out, ride(addDays(now, -5), { min: 20, intensity: 0.55 })];
}

/** fit() with the lowest load that brings form (as shown) to `target`. */
function fitWithForm(target, now = TUE) {
  for (let tss = 10; tss <= 300; tss += 0.5) if (formOf(fit(tss, now), now) === target) return fit(tss, now);
  throw new Error(`no load gives form ${target}`);
}

// ---- rules and the hard-ride test ---------------------------------------------------------------------------------

test('time zone is pinned for the DST days', () => {
  assert.equal(new Date(2026, 9, 25, 12).getTimezoneOffset(), -60);
  assert.equal(new Date(2026, 9, 24, 12).getTimezoneOffset(), -120);
});

test('COACH_RULES and the rotations: the numbers UX §7.27 states, library workouts of the right intensity', () => {
  const R = C.COACH_RULES;
  assert.deepEqual([R.newRides, R.dayMinutes, R.bigLoad, R.baselineDays, R.breakDays], [3, 10, 150, 28, 7]);
  assert.deepEqual({ ...R.hard }, { rpe: 6, workoutShare: 0.5, intensity: 0.85, load: 100, z5Sec: 300, z4Sec: 1200 });
  assert.deepEqual({ ...R.form }, { veryTired: -30, tired: -20, rested: -10, fresh: 5 });
  assert.deepEqual({ ...R.week }, { daysLeft: 3, perDay: 30, maxMin: 60 });
  assert.deepEqual([...C.HARD_ROTATION], ['pyramid', 'hill-repeats', 'tabata', 'sweet-spot', 'over-unders', 'sprints']);
  for (const id of C.HARD_ROTATION) assert.equal(lib(id).intensity, 'hard', id);
  for (const id of C.STEADY_ROTATION) assert.equal(lib(id).intensity, 'steady', id);
  for (const id of ['easy-20', 'recovery-15']) assert.equal(lib(id).intensity, 'easy', id);
  assert.ok(Object.isFrozen(R) && Object.isFrozen(C.HARD_ROTATION));
});

test('rideIsHard: the rider\'s rating wins; unrated rides go by workout, intensity, load and zones (boundaries)', () => {
  const day = at(2026, 11, 20);
  const H = (o) => C.rideIsHard(ride(day, o));
  assert.equal(H({ rpe: 6 }), true, 'Hard');
  assert.equal(H({ rpe: 10, intensity: 0.5 }), true, 'All out, whatever the numbers');
  assert.equal(H({ rpe: 4, intensity: 0.95, tss: 140 }), false, 'Moderate wins over the numbers (a wrong knob level)');
  assert.equal(H({ rpe: 2, zones: [0, 0, 0, 2000, 900, 0, 0] }), false);
  assert.equal(H({ intensity: 0.84 }), false);
  assert.equal(H({ intensity: 0.8451, tss: 10 }), true, '0.8451 shows as 0.85');
  assert.equal(H({ intensity: 0.845, tss: 10 }), false, '0.845 is 0.84499… and shows as 0.84');
  assert.equal(H({ intensity: null, tss: 99.4 }), false, 'load shows 99');
  assert.equal(H({ intensity: null, tss: 99.5 }), true, 'load shows 100');
  assert.equal(H({ intensity: null, tss: null, zones: [600, 600, 0, 0, 299, 0, 0] }), false);
  assert.equal(H({ intensity: null, tss: null, zones: [600, 600, 0, 0, 100, 100, 100] }), true, '5 min in Z5–Z7');
  assert.equal(H({ intensity: null, tss: null, zones: [0, 0, 0, 1199, 0, 0, 0] }), false);
  assert.equal(H({ intensity: null, tss: null, zones: [0, 0, 0, 1100, 100, 0, 0] }), true, '20 min in Z4–Z7');
  const pyramid = lib('pyramid');                      // 32 min
  assert.equal(H({ workout: pyramid, min: 16, intensity: 0.6 }), true, 'a hard workout ridden for half its length');
  assert.equal(H({ workout: pyramid, min: 15, intensity: 0.6 }), false, 'stopped early: by the numbers');
  assert.equal(H({ workout: lib('endurance-45'), min: 45, intensity: 0.7 }), false, 'a steady workout');
  assert.equal(H({ rpe: 8, demo: true }), false, 'demo rides never count');
  assert.equal(C.rideIsHard(null), false);
  assert.equal(C.rideIsHard({ startedAt: day }), false, 'no summary');
});

// ---- the rules, first match wins ----------------------------------------------------------------------------------

test('1 · no ride yet → easy, Easy spin; demo rides and rides after now are left out', () => {
  assert.deepEqual(brief(pickOf([])), { level: 'easy', id: 'easy-20', why: 'first' });
  assert.deepEqual(brief(pickOf(null)), brief(pickOf([])));
  assert.deepEqual(brief(C.coachPick()), { level: 'easy', id: 'easy-20', why: 'first' }, 'no input at all');
  const demo = [ride(addDays(TUE, -1), { rpe: 8, demo: true }), ride(addDays(TUE, -2), { demo: true }),
    ride(addDays(TUE, -3), { demo: true })];
  assert.deepEqual(brief(pickOf(demo)), { level: 'easy', id: 'easy-20', why: 'first' }, 'demo rides never count');
  assert.equal(brief(pickOf([ride(addDays(TUE, 1))])).why, 'first', 'a ride after now');
  assert.equal(brief(pickOf([null, { startedAt: 'x' }, { source: 'bike' }])).why, 'first', 'garbage entries');
  assert.equal(pickOf([]).workout.name, 'Easy spin', 'library names through t');
});

test('2 · a hard ride yesterday → easy: Easy spin; Recovery ride after two hard days or a big day', () => {
  const base = history(TUE, { to: 3 });   // the last of them 4 days ago
  const yesterday = addDays(TUE, -1);
  assert.deepEqual(brief(pickOf([...base, ride(yesterday, { rpe: 6 })])),
    { level: 'easy', id: 'easy-20', why: 'hardYesterday' });
  assert.deepEqual(brief(pickOf([...base, ride(addDays(TUE, -2), { rpe: 8 }), ride(yesterday, { intensity: 0.9 })])),
    { level: 'easy', id: 'recovery-15', why: 'hardDays' });
  assert.deepEqual(brief(pickOf([...base, ride(yesterday, { min: 120, intensity: null, tss: 150 })])),
    { level: 'easy', id: 'recovery-15', why: 'hardYesterday' }, 'load 150: "Expect to feel it tomorrow"');
  assert.deepEqual(brief(pickOf([...base, ride(yesterday, { min: 120, intensity: null, tss: 149.4 })])),
    { level: 'easy', id: 'easy-20', why: 'hardYesterday' }, 'load 149');
  assert.deepEqual(brief(pickOf([...base, ride(yesterday, { min: 60, intensity: null, tss: 80, rpe: 6 }),
    ride(addDays(yesterday, 0) - 3_600_000, { min: 60, intensity: null, tss: 80 })])),
  { level: 'easy', id: 'recovery-15', why: 'hardYesterday' }, 'two rides yesterday: the day\'s load counts');
  assert.notEqual(brief(pickOf([...base, ride(yesterday, { rpe: 4, intensity: 0.95, tss: 120 })])).level, 'easy',
    'rated Moderate: not hard, so no easy day (and no big day)');
  assert.notEqual(brief(pickOf([...base, ride(addDays(TUE, -2), { rpe: 8 })])).level, 'easy',
    'hard two days ago only: not an easy day');
  assert.deepEqual(brief(pickOf([ride(yesterday, { rpe: 8 })])), { level: 'easy', id: 'easy-20', why: 'hardYesterday' },
    'before the new-rider rule');
  assert.equal(brief(pickOf([...base, ride(yesterday, { rpe: 8, demo: true })])).level, 'hard', 'a demo ride yesterday');
});

test('2 · form (with the 28-day baseline): below −20 → Easy spin, below −30 → Recovery ride; boundaries', () => {
  const at20 = withForm(-20);
  const at21 = withForm(-21);
  const at30 = withForm(-30);
  const at31 = withForm(-31);
  assert.equal(formOf(at21), -21);
  assert.notEqual(brief(pickOf(at20)).why, 'tired', 'form −20 is not tired');
  assert.deepEqual(brief(pickOf(at21)), { level: 'easy', id: 'easy-20', why: 'tired' });
  assert.deepEqual(brief(pickOf(at30)), { level: 'easy', id: 'easy-20', why: 'tired' });
  assert.deepEqual(brief(pickOf(at31)), { level: 'easy', id: 'recovery-15', why: 'tired' });
  // a hard day yesterday with form below −30: the light ride, and the concrete reason
  assert.deepEqual(brief(pickOf([...at31, ride(addDays(TUE, -1), { rpe: 8 })])),
    { level: 'easy', id: 'recovery-15', why: 'hardYesterday' });
});

test('2 · form is ignored before the baseline: the first ride must be 28 days old', () => {
  const young = [ride(addDays(TUE, -27), { min: 20 }), ride(addDays(TUE, -10), { min: 20 }),
    ride(addDays(TUE, -3), { min: 60, intensity: null, tss: 500, rpe: 4 })];
  assert.ok(formOf(young) < -30, `form ${formOf(young)}`);
  assert.deepEqual(brief(pickOf(young)), { level: 'hard', id: 'pyramid', why: 'rested' }, '27 days: by the last rides');
  const old = [ride(addDays(TUE, -28), { min: 20 }), ...young.slice(1)];
  assert.deepEqual(brief(pickOf(old)), { level: 'easy', id: 'recovery-15', why: 'tired' }, '28 days: form counts');
});

test('3 · a new rider (1–2 rides) → steady, Steady 30; the third ride ends it', () => {
  const one = [ride(addDays(TUE, -5))];
  const two = [...one, ride(addDays(TUE, -3))];
  assert.deepEqual(brief(pickOf(one)), { level: 'steady', id: 'steady-30', why: 'new' });
  assert.deepEqual(brief(pickOf(two)), { level: 'steady', id: 'steady-30', why: 'new' });
  assert.notEqual(brief(pickOf([...two, ride(addDays(TUE, -4))])).why, 'new');
  assert.equal(brief(pickOf([...one, ride(addDays(TUE, -2), { demo: true }), ride(addDays(TUE, -3), { demo: true })])).why,
    'new', 'demo rides do not count as rides');
});

test('4 · the last ride 7 or more calendar days ago → steady, Steady 30 ("welcome back")', () => {
  const base = history(TUE, { from: 60, to: 12 });
  assert.deepEqual(brief(pickOf([...base, ride(at(2026, 11, 17, 23))])),
    { level: 'steady', id: 'steady-30', why: 'back' }, '7 days ago, at 23:00');
  assert.equal(brief(pickOf([...base, ride(addDays(TUE, -6))])).why, 'rested', '6 days ago');
  assert.equal(brief(pickOf([...base, ride(addDays(TUE, -6), { demo: true })])).why, 'back', 'a demo ride is no comeback');
});

test('5 · the week to catch up: ≤ 3 days left and 30 < minutes a day ≤ 60 → a steady ride of those minutes', () => {
  const base = history(FRI, { from: 41, to: 5 });   // the last on Sunday 22 Nov: nothing this week yet
  const monday = at(2026, 11, 23, 18);
  const thisWeek = (min) => (min ? [ride(monday, { min, intensity: 0.6 })] : []);
  const catchUp = (min, now = FRI) => pickOf([...base, ...thisWeek(min)], now);
  // Friday: 150 to go → 50 a day → "Steady 50", a steady ride of its own
  const p = catchUp(0);
  assert.deepEqual(brief(p), { level: 'steady', id: 'coach-steady-50', why: 'week' });
  assert.deepEqual(p.reason.params, { min: 150, n: 3 });
  assert.equal(p.workout.name, 'Steady 50');
  assert.equal(W.workoutSec(p.workout), 50 * 60);
  assert.deepEqual(W.validateWorkout(p.workout), p.workout, 'a valid workout');
  assert.equal(p.workout.source, 'library');
  assert.ok(!W.LIBRARY_IDS.includes(p.workout.id));
  // 15 done → 135 left → 45 a day → Endurance 45 from the library
  assert.deepEqual(brief(catchUp(15)), { level: 'steady', id: 'endurance-45', why: 'week' });
  // 59 done → 91 left → 31 a day → rounded up to 35
  assert.deepEqual(brief(catchUp(59)), { level: 'steady', id: 'coach-steady-35', why: 'week' });
  // 60 done → 90 left → exactly 30 a day: not behind (a hard workout covers it)
  assert.deepEqual(brief(catchUp(60)), { level: 'hard', id: 'pyramid', why: 'rested' });
  // Sunday: 60 left → 60 today ("today's the last day"); 61 left → out of reach: no pressure
  const sunday = at(2026, 11, 29, 9);
  const sun = (min) => pickOf([...base, ...thisWeek(min)], sunday);
  assert.deepEqual(brief(sun(90)), { level: 'steady', id: 'coach-steady-60', why: 'week' });
  assert.deepEqual(sun(90).reason.params, { min: 60, n: 1 });
  assert.equal(coachCopy(sun(90)).why, "60 minutes left this week — today's the last day.");
  assert.notEqual(brief(sun(89)).why, 'week', '61 left on the last day: out of reach');
  // Saturday: 70 left → 35 a day
  assert.deepEqual(brief(pickOf([...base, ...thisWeek(80)], at(2026, 11, 28, 9))),
    { level: 'steady', id: 'coach-steady-35', why: 'week' });
  // met: never
  assert.notEqual(brief(catchUp(150)).why, 'week');
  assert.notEqual(brief(pickOf([...base, ...thisWeek(20)], FRI, 20)).why, 'week', 'a small goal, met');
  // demo minutes do not count toward the week
  assert.deepEqual(pickOf([...base, ride(monday, { min: 150, demo: true })], FRI).reason.params, { min: 150, n: 3 });
});

test('5 · catching up comes after an easy day is due, and before a hard one', () => {
  const base = history(FRI, { from: 41, to: 5 });
  assert.deepEqual(brief(pickOf([...base, ride(addDays(FRI, -1), { rpe: 8, min: 20 })], FRI)),
    { level: 'easy', id: 'easy-20', why: 'hardYesterday' }, 'Thursday was hard: rest first, never guilt');
  assert.equal(brief(pickOf(base, FRI)).why, 'week', 'fresh, but the week needs the minutes');
});

test('6 · fresh (form above +5) or two easier days (form −10 or above) → hard', () => {
  // two easier days: the easy history, nothing hard yesterday or the day before
  const easy = history(TUE, { to: 3 });
  assert.ok(formOf(easy) >= -10 && formOf(easy) <= 5, `form ${formOf(easy)}`);
  assert.deepEqual(brief(pickOf(easy)), { level: 'hard', id: 'pyramid', why: 'rested' });
  assert.deepEqual(brief(pickOf([...history(TUE, { to: 8 }), ride(addDays(TUE, -1), { rpe: 4 }),
    ride(addDays(TUE, -2), { rpe: 2 })])), { level: 'hard', id: 'pyramid', why: 'rested' }, 'easy and moderate days');
  // form −10 still rested, −11 not (steady instead)
  assert.equal(brief(pickOf(withForm(-10))).why, 'rested');
  assert.deepEqual(brief(pickOf(withForm(-11))), { level: 'steady', id: 'steady-30', why: 'steady' });
  // fresh: months of riding, then a few easy days — even when the day before yesterday was hard
  const rested = fit(64);
  assert.ok(formOf(rested) > 5, `form ${formOf(rested)}`);
  assert.deepEqual(brief(pickOf(rested)), { level: 'hard', id: 'pyramid', why: 'fresh' });
  const hardBefore = [...rested, ride(addDays(TUE, -2), { rpe: 8 })];
  assert.ok(formOf(hardBefore) > 5, `form ${formOf(hardBefore)}`);
  assert.deepEqual(brief(pickOf(hardBefore)), { level: 'hard', id: 'pyramid', why: 'fresh' });
  assert.equal(brief(pickOf(fitWithForm(5))).why, 'rested', 'form +5 is not fresh');
  assert.equal(brief(pickOf(fitWithForm(6))).why, 'fresh', 'form +6 is');
  assert.equal(brief(pickOf([...fitWithForm(5), ride(addDays(TUE, -2), { rpe: 8, min: 10 })])).level, 'steady',
    'form +5 and a hard day before yesterday: steady');
});

test('7 · otherwise steady: Steady 30 and Cadence builder in turn; the week\'s catch-up ride when it needs it', () => {
  const base = history(TUE, { to: 6 });
  const hardTwoDaysAgo = ride(addDays(TUE, -2), { rpe: 8 });
  assert.deepEqual(brief(pickOf([...base, hardTwoDaysAgo])), { level: 'steady', id: 'steady-30', why: 'steady' });
  const after30 = [...base, ride(addDays(TUE, -5), { workout: lib('steady-30') }), hardTwoDaysAgo];
  assert.deepEqual(brief(pickOf(after30)), { level: 'steady', id: 'cadence-builder', why: 'steady' });
  const afterCb = [...after30, ride(addDays(TUE, -4), { workout: lib('cadence-builder') })];
  assert.equal(brief(pickOf(afterCb)).id, 'steady-30');
  // Thursday, four days left, 130 to go (33 a day): no hard day, so the catch-up ride
  const thu = at(2026, 11, 26, 9);
  const week = [...history(thu, { from: 40, to: 5 }), ride(at(2026, 11, 24, 18), { min: 20, rpe: 8 })];
  assert.deepEqual(brief(pickOf(week, thu)), { level: 'steady', id: 'coach-steady-35', why: 'week' });
  assert.deepEqual(pickOf(week, thu).reason.params, { min: 130, n: 4 });
  // the same week, rested: the hard day first (more than three days left)
  const rested = [...history(thu, { from: 40, to: 5 }), ride(at(2026, 11, 23, 18), { min: 20 })];
  assert.equal(brief(pickOf(rested, thu)).level, 'hard');
});

test('the hard rotation: the next hard library workout after the last one ridden, wrapping round', () => {
  const base = history(TUE, { to: 3 });
  const did = (id, daysAgo, o = {}) => ride(addDays(TUE, -daysAgo), { workout: lib(id), min: 20, intensity: 0.5,
    rpe: 4, ...o });
  assert.equal(pickOf(base).workout.id, 'pyramid', 'none yet');
  assert.equal(pickOf([...base, did('pyramid', 5)]).workout.id, 'hill-repeats');
  assert.equal(pickOf([...base, did('tabata', 9), did('sweet-spot', 5)]).workout.id, 'over-unders', 'the latest');
  assert.equal(pickOf([...base, did('sweet-spot', 5), did('tabata', 9)]).workout.id, 'over-unders', 'any order');
  assert.equal(pickOf([...base, did('sprints', 5)]).workout.id, 'pyramid', 'wraps round');
  const mine = { id: 'my-hills', name: "Sam's hills", note: '', intensity: 'hard', source: 'custom',
    steps: [{ kind: 'work', sec: 600, level: 12, offset: null, cadence: [60, 70] }] };
  assert.equal(pickOf([...base, did('tabata', 9), ride(addDays(TUE, -5), { workout: mine })]).workout.id, 'sweet-spot',
    'your own hard workout does not move the rotation');
  assert.equal(pickOf([...base, did('tabata', 9), did('pyramid', 5, { demo: true })]).workout.id, 'sweet-spot',
    'a demo ride does not either');
  assert.equal(pickOf([...base, did('steady-30', 5)]).workout.id, 'pyramid', 'a steady workout neither');
  const seen = new Set();
  let rides = [...base];
  for (let i = 0; i < 6; i += 1) {   // following the coach: every hard workout once, never the last one twice
    const id = pickOf(rides).workout.id;
    assert.ok(!seen.has(id), `${id} twice`);
    seen.add(id);
    rides = [...rides, did(id, 7 - i, { rpe: 4 })];
  }
  assert.equal(seen.size, C.HARD_ROTATION.length);
});

test('today and yesterday are local calendar days, across the October DST change too', () => {
  const sunday = at(2026, 10, 25, 10);   // Sunday 25 Oct 2026: the clocks went back at 03:00
  const base = history(sunday, { to: 8 });
  const sat0030 = at(2026, 10, 24, 0, 30);   // Saturday 00:30 local = Friday 22:30 UTC
  assert.equal(new Date(sat0030).getUTCDate(), 23);
  assert.equal(brief(pickOf([...base, ride(sat0030, { rpe: 8 })], sunday)).why, 'hardYesterday', 'local, not UTC');
  assert.equal(brief(pickOf([...base, ride(at(2026, 10, 24, 23, 59), { rpe: 8 })], sunday)).why, 'hardYesterday');
  assert.notEqual(brief(pickOf([...base, ride(at(2026, 10, 25, 0, 15), { rpe: 8, min: 5 })], sunday)).why, 'hardYesterday',
    'today is not yesterday');
  const monday = at(2026, 10, 26, 0, 5);   // five minutes into Monday, after the 25-hour Sunday
  assert.equal(brief(pickOf([...base, ride(at(2026, 10, 25, 23, 50), { rpe: 8 })], monday)).why, 'hardYesterday');
  assert.equal(brief(pickOf([...base, ride(at(2026, 10, 24, 23, 50), { rpe: 8 })], monday)).why, 'steady',
    'Saturday is the day before yesterday on Monday');
  // the week: a ride on Sunday 23:59 belongs to that week, one on Monday 00:00 to the next (60 left on Sunday 29 Nov;
  // the other way round there would be none left, or 150 — out of reach)
  const sun29 = at(2026, 11, 29, 20);
  const edges = [...history(sun29, { from: 40, to: 9 }), ride(at(2026, 11, 22, 23, 59), { min: 90 }),
    ride(at(2026, 11, 23, 0, 0), { min: 90 })];
  assert.deepEqual(brief(pickOf(edges, sun29)), { level: 'steady', id: 'coach-steady-60', why: 'week' });
  assert.deepEqual(pickOf(edges, sun29).reason.params, { min: 60, n: 1 });
});

// ---- when the card shows -------------------------------------------------------------------------------------------

test('coachHidden: a ride on, a plan on, Not today (this local day only), done today, already the next goal', () => {
  const rides = history(TUE, { to: 3 });
  const pick = pickOf(rides);
  const base = { pick, rides, settings: S.mergeSettings({}), now: TUE, hiddenDay: null, rideActive: false, nextGoal: null };
  assert.equal(C.coachHidden(base), null, 'shows');
  assert.equal(C.coachHidden({ ...base, rideActive: true }), 'ride');
  const plan = S.patchSettings(S.mergeSettings({}), { training: { plan: { id: 'ride-45', startedAt: TUE, days: ['MO'] } } });
  assert.equal(C.coachHidden({ ...base, settings: plan }), 'plan', 'the plan card takes the place');
  assert.equal(C.coachHidden({ ...base, hiddenDay: '2026-11-24' }), 'notToday');
  assert.equal(C.coachHidden({ ...base, hiddenDay: '2026-11-23' }), null, 'yesterday\'s Not today is over');
  assert.equal(C.coachHidden({ ...base, hiddenDay: '2026-11-24', now: at(2026, 11, 25, 0, 0) }), null, 'midnight');
  const today = (min, o = {}) => ({ ...base, rides: [...rides, ride(at(2026, 11, 24, 7), { min, ...o })] });
  assert.equal(C.coachHidden(today(9)), null, '9 min today');
  assert.equal(C.coachHidden(today(10)), 'done', '10 min today: the streak rule');
  assert.equal(C.coachHidden({ ...today(5), rides: [...today(5).rides, ride(at(2026, 11, 24, 8), { min: 5 })] }), 'done',
    'two rides of 5 min');
  assert.equal(C.coachHidden(today(45, { demo: true })), null, 'a demo ride today');
  assert.equal(C.coachHidden({ ...base, rides: [...rides, ride(at(2026, 11, 24, 12), { min: 40 })] }), null,
    'a ride later today (after now) is not counted');
  assert.equal(C.coachHidden({ ...base, nextGoal: W.workoutGoal(pick.workout) }), 'taken');
  assert.equal(C.coachHidden({ ...base, nextGoal: W.workoutGoal(lib('tabata')) }), null, 'another workout');
  assert.equal(C.coachHidden({ ...base, nextGoal: { type: 'time', value: 1800, zone: null } }), null);
  assert.equal(C.coachHidden({ ...base, pick: null }), 'none');
  // the very first start: no bike connected yet and no ride — "Find my bike" keeps its place
  const first = { ...base, rides: [], pick: pickOf([]) };
  assert.equal(C.coachHidden(first), 'noBike');
  assert.equal(C.coachHidden({ ...first, rides: [ride(addDays(TUE, -1), { demo: true })] }), 'noBike', 'demo rides');
  const paired = S.patchSettings(S.mergeSettings({}), { bike: { lastId: 'dev-1', lastName: 'Toputure TEB6' } });
  assert.equal(C.coachHidden({ ...first, settings: paired }), null, 'a bike connected once: "Start easy" shows');
  assert.equal(C.coachHidden({ ...first, rides: [ride(addDays(TUE, -3))] }), null, 'a ride (from a backup, say) too');
  assert.equal(C.coachHidden(), 'noBike');
});

// ---- the card's words, memory and goal ----------------------------------------------------------------------------

test('coachCopy: "Easy today · Recovery ride · 15 min" and the reason line', () => {
  const base = history(TUE, { to: 3 });
  const two = pickOf([...base, ride(addDays(TUE, -2), { rpe: 8 }), ride(addDays(TUE, -1), { rpe: 8 })]);
  assert.deepEqual(coachCopy(two), { pick: 'Easy today · Recovery ride · 15 min',
    why: 'Two hard days in a row: keep it light today.', name: 'Recovery ride' });
  assert.equal(coachCopy(pickOf([...base, ride(addDays(TUE, -1), { rpe: 6 })])).why, 'You rode hard yesterday.');
  assert.equal(coachCopy(pickOf(history(TUE, { to: 3 }))).pick, 'Hard today · Pyramid · 32 min');
  const fri = coachCopy(pickOf(history(FRI, { from: 41, to: 5 }), FRI));
  assert.deepEqual(fri, { pick: 'Steady today · Steady 50 · 50 min', why: '150 minutes left this week — 3 days to go.',
    name: 'Steady 50' });
  assert.equal(coachCopy(pickOf([])).pick, 'Easy today · Easy spin · 20 min');
  assert.equal(coachCopy(null), null);
  assert.equal(coachCopy({ level: 'easy', workout: null, reason: null }), null);
});

test('readCoachMemory: the day "Not today" was tapped, or null', async () => {
  const kv = (value) => ({ kv: { get: async (key) => (key === COACH_KV.hiddenDay ? value : null) } });
  assert.equal(COACH_KV.hiddenDay, 'coachHiddenDay');
  assert.deepEqual(await readCoachMemory(kv('2026-11-24')), { hiddenDay: '2026-11-24' });
  assert.deepEqual(await readCoachMemory(kv('24 Nov')), { hiddenDay: null });
  assert.deepEqual(await readCoachMemory(kv(1_763_000_000_000)), { hiddenDay: null });
  const blocked = { kv: { get: async () => { throw new Error('private mode'); } } };
  assert.deepEqual(await readCoachMemory(blocked), { hiddenDay: null });
  assert.deepEqual(await readCoachMemory(null), { hiddenDay: null });
});

test('Ride this: the pick becomes the next goal — settings keep it, the recorder takes it, the ride bears its name', () => {
  for (const p of [pickOf([]), pickOf(history(FRI, { from: 41, to: 5 }), FRI)]) {
    const goal = W.workoutGoal(p.workout);
    const kept = S.patchSettings(S.mergeSettings({}), { goals: { ride: goal } });
    assert.deepEqual(kept.goals.ride, goal, `${p.workout.id}: settings keep it as it is`);
    const r = rig({ settings: { goals: { ride: goal } } });
    assert.equal(r.rec.goal.workout.id, p.workout.id);
    r.run(6, { cadence: 85 });
    assert.equal(r.rec.state, 'riding');
    assert.equal(r.rec.goal.type, 'workout');
    assert.equal(r.rec.goal.value, W.workoutSec(p.workout));
    assert.equal(M.goalProgress(r.rec.goal, { movingSec: W.workoutSec(p.workout) }).done, true);
    assert.equal(rideName(r.now, r.rec.goal), p.workout.name, 'Easy spin, Steady 50');
  }
});

test('Ride home hooks: placed after the 1.1 cards (D16), moved and re-rendered with them; only rides it could read', () => {
  const home = read('js/ui/views/ride-home.js');
  // 3.0 (D46): the recap and the backup reminder are Train's (js/ui/hub-cards.js); Ride home (the Bike page) keeps
  // Today's plan and the coach pick, placed by the same rule
  assert.match(home, /after: \(\) => cards\.plan \?\? cardsAnchor\(\),/, 'after Today\'s plan');
  assert.match(home, /\n {4}coach\.move\(\);[^\n]*\n {2}\};\n/, 'moveCards ends by moving it');
  assert.match(home, /renderPlan\(\);\n {4}coach\.render\(\);/, 'renderCards renders it');
  // a failed rides.list() must not hand over an empty history: the pick would say "Start easy" to a rider with rides
  const load = home.slice(home.indexOf('const loadRides = async () => {'), home.indexOf('// ---- subscriptions'));
  const read0 = load.indexOf('s.rides = Array.isArray(list) ? list : [];');
  const hook = load.indexOf('coach.render(s.rides);');
  assert.ok(read0 > 0 && hook > read0 && hook < load.indexOf('} catch (err) {'), 'only once the list was read');
  assert.equal(load.split('coach.render(').length, 2, 'and nowhere else in loadRides');
});

// ---- spec and copy -------------------------------------------------------------------------------------------------

test('copy: every coach.* string word for word in UX_SPEC §9.18; §7.27, §4.10 and the CSS block exist', () => {
  const ux = read('docs/UX_SPEC.md');
  const deck = ux.slice(ux.indexOf('### 9.18 Coach pick'), ux.indexOf('\n---\n', ux.indexOf('### 9.18 Coach pick')));
  assert.ok(deck.length > 200, '§9.18 found');
  const keys = Object.keys(STRINGS).filter((k) => k.startsWith('coach.'));
  assert.ok(keys.length >= 20, `${keys.length} keys`);
  for (const key of keys) {
    if (!key.endsWith('.one')) {
      assert.ok(deck.includes(`\`${key}\``) || deck.includes(`\`.${key.split('.').pop()}\``), `§9.18 names ${key}`);
    }
    assert.ok(deck.includes(STRINGS[key]), `§9.18 has "${STRINGS[key]}"`);
  }
  assert.ok(ux.includes('### 7.27 Coach pick'), '§7.27');
  assert.match(ux, /\*\*Home cards \(1\.3, §7\.27\)\*\* — `\.coach`/, '§4.10 lists the classes');
  const css = read('css/app.css');
  for (const cls of ['.coach ', '.coach__ic', '.coach__text', '.coach__pick', '.coach__why', '.coach__actions']) {
    assert.ok(css.includes(cls), `css ${cls}`);
  }
  const block = css.slice(css.indexOf('1.3 — coach pick'), css.indexOf('.coach__actions') + 80);
  assert.doesNotMatch(block, /#[0-9a-f]{3,8}\b|rgb\(/i, 'tokens only, no literal colours');
});

// 1.3 training plans (js/core/plans.js, js/ui/training-plan.js; UX §7.26, §9.17; ARCHITECTURE §10 D22): the four
// built-in plans (every ride's workout valid, weeks and rides a week), the calendar (first day, chosen riding days,
// plan weeks, DST weeks in Berlin and New York), today's ride (carry-over, riding early, done / skipped, one plan ride
// a day, the end), which saved ride completes a session (90 %, demo rides and other workouts ignored, a real recorded
// ride), the next ride's goal moving on, the app hooks on a fake ctx, the card / row / sheet helpers and the copy.
// Time zone pinned to Berlin before the modules load, so the DST weeks are real.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

process.env.TZ = 'Europe/Berlin';
const P = await import('../js/core/plans.js');
const UI = await import('../js/ui/training-plan.js');
const W = await import('../js/core/workouts.js');
const { mergeSettings, patchSettings, validatePlanState, validateRideGoal } = await import('../js/core/settings.js');
const { t, STRINGS } = await import('../js/ui/strings.js');
const { rig } = await import('./recorder-rig.mjs');

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const at = (y, mo, d, h = 18, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
const THU = at(2026, 11, 26, 9, 30);           // Thursday 26 Nov 2026
const MON = at(2026, 11, 30, 8, 0);            // Monday 30 Nov 2026
const MWF = ['MO', 'WE', 'FR'];
const ride45 = P.planById('ride-45');
const keyOf = (d) => P.dayKey(d);
const state = (over = {}) => ({ id: 'ride-45', startedAt: at(2026, 11, 30, 12), days: MWF, done: [], skipped: [], ...over });
const keys = (n, from = 1) => P.planSessions(ride45).slice(from - 1, from - 1 + n).map((s) => s.key);

/** A saved ride as the app stores it: Sam's real ride (source 'bike') with a plan session's goal. */
function savedRide(planId, week, n, { pct = 1, source = 'bike', startedAt = MON, plan = P.planById(planId) } = {}) {
  const w = P.sessionWorkout(plan, week, n, t);
  return { id: `r${startedAt}`, startedAt, source, goal: W.workoutGoal(w),
    summary: { movingSec: Math.round(W.workoutSec(w) * pct) } };
}

// ---- the plans ------------------------------------------------------------------------------------------------

test('the four plans: ids, 4–8 weeks of 3 rides, names in strings.js, every ride a valid plan workout', () => {
  assert.deepEqual([...P.PLAN_IDS], ['get-started', 'ride-45', 'stamina-60', 'get-faster']);
  assert.deepEqual(P.PLANS.map((p) => P.planShape(p)), [
    { weeks: 4, perWeek: 3, total: 12 }, { weeks: 6, perWeek: 3, total: 18 }, { weeks: 8, perWeek: 3, total: 24 },
    { weeks: 6, perWeek: 3, total: 18 }]);
  for (const p of P.PLANS) {
    const shape = P.planShape(p);
    assert.ok(shape.weeks >= P.PLAN_RULES.minWeeks && shape.weeks <= P.PLAN_RULES.maxWeeks, p.id);
    assert.ok(p.weeks.every((w) => w.length === shape.perWeek), `${p.id}: the same rides every week`);
    for (const k of ['name', 'short', 'desc']) assert.equal(typeof STRINGS[`plan.${p.id}.${k}`], 'string', `${p.id}.${k}`);
    for (const s of P.planSessions(p)) {
      const w = P.sessionWorkout(p, s.week, s.n, t);
      assert.ok(w, `${p.id} ${s.key}`);
      assert.deepEqual(W.validateWorkout(w), w, `${p.id} ${s.key} validates unchanged`);
      assert.equal(w.source, 'plan');
      assert.equal(w.id, `plan-${p.id}-${s.key}`);
      assert.ok(w.id.length <= 40, w.id);
      assert.deepEqual(validateRideGoal(W.workoutGoal(w)).workout, w, `${s.key}: the ride goal keeps it`);
      if (s.spec.kind === 'library') assert.ok(W.LIBRARY_IDS.includes(s.spec.id), s.spec.id);
      else assert.equal(Math.round(W.workoutSec(w) / 60), s.spec.min, `${p.id} ${s.key} lasts its minutes`);
    }
  }
  assert.equal(P.planById('nope'), null);
});

test('what each plan rides: 45 non-stop, getting started, stamina to an hour, getting faster', () => {
  const minutes = (p, kind) => P.planSessions(p).filter((s) => s.spec.kind === kind).map((s) => s.spec.min);
  // Ride 45 minutes non-stop: steady rides from 20 up to 45, one easy ride every week, the last ride the 45
  const steady45 = minutes(ride45, 'steady');
  assert.equal(steady45[0], 20);
  assert.equal(Math.max(...steady45), 45);
  assert.deepEqual(steady45, [...steady45].sort((a, b) => a - b), 'the steady rides only grow');
  assert.ok(ride45.weeks.every((w) => w.filter((s) => s.kind === 'easy').length === 1));
  assert.equal(P.sessionWorkout(ride45, 6, 3, t).name, 'Steady 45 min');
  assert.equal(W.workoutSec(P.sessionWorkout(ride45, 6, 3, t)), 45 * 60);
  // Get started: easy and steady rides of 15 to 30 minutes
  const gs = P.planById('get-started');
  assert.ok(P.planSessions(gs).every((s) => ['easy', 'steady'].includes(s.spec.kind) && s.spec.min >= 15 && s.spec.min <= 30));
  // Stamina to an hour: one interval workout a week, steady rides up to 60
  const st = P.planById('stamina-60');
  assert.ok(st.weeks.every((w) => w.filter((s) => s.kind === 'library').length === 1));
  assert.equal(Math.max(...minutes(st, 'steady')), 60);
  // Get faster: the six hard library workouts, with steady rides between them
  const gf = P.planById('get-faster');
  const hard = W.library(t).filter((w) => w.intensity === 'hard').map((w) => w.id).sort();
  assert.deepEqual([...new Set(P.planSessions(gf).filter((s) => s.spec.kind === 'library').map((s) => s.spec.id))].sort(), hard);
  assert.ok(gf.weeks.every((w) => w.some((s) => s.kind !== 'library')));
  // steady and easy rides: knob from the usual level (easy one lighter), cadence ranges, warm-up from 20 min
  const easy15 = P.sessionWorkout(ride45, 1, 2, t);
  assert.equal(easy15.name, 'Easy 15 min');
  assert.equal(easy15.intensity, 'easy');
  assert.deepEqual(easy15.steps.map((s) => [s.kind, s.offset, s.cadence]), [['work', -1, [75, 85]]]);
  const steady25 = P.sessionWorkout(ride45, 2, 1, t);
  assert.deepEqual(steady25.steps.map((s) => s.kind), ['warmup', 'work', 'cooldown']);
  assert.equal(steady25.note, 'Keep pedalling for 25 minutes at a pace you could talk at.');
  const pyramid = P.sessionWorkout(st, 3, 2, t);
  assert.equal(pyramid.name, 'Pyramid');
  assert.deepEqual(pyramid.steps, W.libraryWorkout('pyramid', t).steps, 'a library ride is the library workout');
  assert.equal(P.sessionWorkout(ride45, 7, 1, t), null);
  assert.equal(P.sessionWorkout(null, 1, 1, t), null);
});

test('session keys and workout ids: w<week>s<ride>, plan-<plan>-w<week>s<ride>', () => {
  assert.equal(P.sessionKey(2, 1), 'w2s1');
  assert.deepEqual(P.parseSessionKey('w12s3'), { week: 12, n: 3 });
  for (const bad of ['w2', 's1', 'W2S1', 'w2s1x', 2, null]) assert.equal(P.parseSessionKey(bad), null, String(bad));
  assert.equal(P.sessionWorkoutId('ride-45', 2, 1), 'plan-ride-45-w2s1');
  assert.deepEqual(P.sessionOfWorkout('plan-ride-45-w2s1'), { planId: 'ride-45', key: 'w2s1', week: 2, n: 1 });
  assert.deepEqual(P.sessionOfWorkout('plan-get-started-w4s3'), { planId: 'get-started', key: 'w4s3', week: 4, n: 3 });
  for (const bad of ['pyramid', 'my-abc', 'plan--w1s1', 'plan-ride-45', null]) assert.equal(P.sessionOfWorkout(bad), null);
  const goal = W.workoutGoal(P.sessionWorkout(ride45, 2, 1, t));
  assert.ok(P.isPlanGoal(goal, 'ride-45'));
  assert.ok(P.isPlanGoal(goal, 'ride-45', 'w2s1'));
  assert.ok(!P.isPlanGoal(goal, 'ride-45', 'w2s2'));
  assert.ok(!P.isPlanGoal(goal, 'get-faster'));
  assert.ok(!P.isPlanGoal(W.workoutGoal(W.libraryWorkout('pyramid', t)), 'ride-45'));
  assert.ok(!P.isPlanGoal({ type: 'time', value: 1800 }, 'ride-45'));
});

// ---- the calendar ---------------------------------------------------------------------------------------------

test('planned days: the k-th riding day from the first day on; Mon / Wed / Fri by default; plan weeks of 7 days', () => {
  assert.deepEqual(P.defaultDays(3), ['MO', 'WE', 'FR']);
  assert.deepEqual(P.defaultDays(2), ['TU', 'SA']);
  // started on Thursday 26 Nov: Fri 27, Mon 30, Wed 2 Dec, Fri 4 Dec, …
  const fromThu = P.plannedDays(18, THU, MWF);
  assert.deepEqual(fromThu.slice(0, 5).map(keyOf), ['2026-11-27', '2026-11-30', '2026-12-02', '2026-12-04', '2026-12-07']);
  assert.ok(fromThu.every((d) => d.getHours() === 12), 'held at noon');
  // every plan week (7 days from the first day) holds exactly its three rides
  for (let w = 0; w < 6; w += 1) {
    const from = P.addDays(P.noonOf(THU), 7 * w).getTime();
    const to = P.addDays(P.noonOf(THU), 7 * (w + 1)).getTime();
    assert.equal(fromThu.slice(w * 3, w * 3 + 3).filter((d) => d.getTime() >= from && d.getTime() < to).length, 3, `week ${w + 1}`);
  }
  // a riding day counts on the first day itself; other days
  assert.equal(keyOf(P.plannedDays(1, MON, MWF)[0]), '2026-11-30');
  assert.deepEqual(P.plannedDays(4, MON, ['SA', 'TU', 'TH']).map(keyOf), ['2026-12-01', '2026-12-03', '2026-12-05', '2026-12-08']);
  assert.deepEqual(P.plannedDays(3, MON, []), []);
  assert.deepEqual(P.plannedDays(3, null, MWF), []);
});

test('DST weeks: rides stay on their weekdays across the clock changes (Berlin and New York)', () => {
  const check = (start, expected) => {
    const days = P.plannedDays(expected.length, start, MWF);
    assert.deepEqual(days.map(keyOf), expected);
    assert.ok(days.every((d) => d.getHours() === 12 && [1, 3, 5].includes(d.getDay())));
  };
  // Berlin: summer time ends Sunday 25 Oct 2026 and starts Sunday 28 Mar 2027
  check(at(2026, 10, 19, 7), ['2026-10-19', '2026-10-21', '2026-10-23', '2026-10-26', '2026-10-28']);
  check(at(2027, 3, 22, 23, 30), ['2027-03-22', '2027-03-24', '2027-03-26', '2027-03-29', '2027-03-31']);
  const status = P.planStatus(ride45, state({ startedAt: at(2026, 10, 19, 12) }), { now: at(2026, 10, 26, 0, 30) });
  assert.equal(status.today?.key, 'w1s1', 'missed rides carry over through the clock change');
  assert.equal(keyOf(status.today.due), '2026-10-26');
  const zone = process.env.TZ;
  try {
    process.env.TZ = 'America/New_York';   // summer time ends Sunday 1 Nov 2026, starts Sunday 14 Mar 2027
    check(at(2026, 10, 30, 22), ['2026-10-30', '2026-11-02', '2026-11-04', '2026-11-06']);   // from a late Friday
    check(at(2027, 3, 12, 12), ['2027-03-12', '2027-03-15', '2027-03-17', '2027-03-19']);
    const s = P.newPlanState('ride-45', { start: '2027-03-14', days: MWF });
    assert.equal(new Date(s.startedAt).getHours(), 12);
    assert.equal(keyOf(P.plannedDays(1, s.startedAt, MWF)[0]), '2027-03-15');
  } finally {
    process.env.TZ = zone;
  }
});

test('a new plan: first day at noon, riding days Monday first; settings keep it and replace it whole', () => {
  const s = P.newPlanState('ride-45', { start: '2026-11-30', days: ['FR', 'MO', 'WE'] });
  assert.deepEqual(s, { id: 'ride-45', startedAt: at(2026, 11, 30, 12), days: MWF, done: [], skipped: [] });
  assert.equal(P.newPlanState('ride-45', { start: THU, days: MWF }).startedAt, at(2026, 11, 26, 12));
  assert.equal(P.newPlanState('nope', { start: THU, days: MWF }), null);
  assert.equal(P.newPlanState('ride-45', { start: '2026-02-30', days: MWF }), null, 'no such day');
  assert.equal(P.newPlanState('ride-45', { start: THU, days: [] }), null);
  assert.deepEqual(validatePlanState(s), s, 'the shared model keeps it as it is');
  const saved = patchSettings(mergeSettings({}), { training: { plan: { ...s, done: ['w1s1'] } } });
  assert.deepEqual(saved.training.plan.done, ['w1s1']);
  assert.deepEqual(patchSettings(saved, { training: { plan: s } }).training.plan, s, 'a new plan replaces the old one');
});

// ---- today's ride -----------------------------------------------------------------------------------------------

test('today\'s ride: the next ride when its day has come; before the start and on rest days, the next day', () => {
  const s = state();   // first day Monday 30 Nov, Mon / Wed / Fri
  const before = P.planStatus(ride45, s, { now: THU });
  assert.equal(before.today, null);
  assert.equal(before.next.key, 'w1s1');
  assert.equal(before.next.status, 'next');
  assert.equal(keyOf(before.next.due), '2026-11-30');
  assert.equal(before.week, 1);
  const monday = P.planStatus(ride45, s, { now: MON });
  assert.equal(monday.today.key, 'w1s1');
  assert.equal(monday.sessions[0].status, 'today');
  assert.deepEqual(monday.sessions.slice(1, 4).map((x) => [x.status, keyOf(x.due)]),
    [['upcoming', '2026-12-02'], ['upcoming', '2026-12-04'], ['upcoming', '2026-12-07']]);
  const tuesday = P.planStatus(ride45, { ...s, done: ['w1s1'] }, { now: at(2026, 12, 1, 9) });
  assert.equal(tuesday.today, null, 'a rest day');
  assert.equal(tuesday.next.key, 'w1s2');
  assert.equal(keyOf(tuesday.next.due), '2026-12-02');
  assert.equal(tuesday.done, 1);
});

test('carry-over: a missed ride stays today\'s ride until ridden or skipped; the rest keep to the riding days', () => {
  const s = state();
  const thursday = P.planStatus(ride45, s, { now: at(2026, 12, 3, 7) });   // Mon and Wed passed without a ride
  assert.equal(thursday.today.key, 'w1s1');
  assert.equal(keyOf(thursday.today.due), '2026-12-03', 'due today');
  assert.deepEqual(thursday.sessions.slice(1, 4).map((x) => keyOf(x.due)), ['2026-12-04', '2026-12-07', '2026-12-09'],
    'the plan moves on from today instead of piling up');
  assert.equal(thursday.sessions[1].planned.getDate(), 2, 'its planned day is still Wednesday');
  // skipping the missed one: the next missed one is due today
  const skipped = P.planStatus(ride45, { ...s, skipped: ['w1s1'] }, { now: at(2026, 12, 3, 7) });
  assert.equal(skipped.today.key, 'w1s2');
  assert.equal(skipped.skipped, 1);
  // two weeks later nothing ridden: still week 1, ride 1
  const late = P.planStatus(ride45, s, { now: at(2026, 12, 17, 19) });
  assert.equal(late.today.key, 'w1s1');
  assert.equal(late.week, 1);
});

test('riding early counts for the next ride; done and skipped rides in any mix; the plan ends when all are', () => {
  const s = state({ done: ['w1s1', 'w1s2'] });   // the Wednesday ride ridden on Tuesday
  const wed = P.planStatus(ride45, s, { now: at(2026, 12, 2, 18) });
  assert.equal(wed.today, null);
  assert.equal(wed.next.key, 'w1s3');
  assert.equal(keyOf(wed.next.due), '2026-12-04');
  const mixed = P.planStatus(ride45, state({ done: ['w1s1', 'w1s3'], skipped: ['w1s2', 'w2s1'] }), { now: at(2026, 12, 9) });
  assert.equal(mixed.next.key, 'w2s2');
  assert.equal(mixed.week, 2);
  assert.deepEqual([mixed.done, mixed.skipped], [2, 2]);
  const all = P.planSessions(ride45).map((x) => x.key);
  const end = P.planStatus(ride45, state({ done: all.slice(0, 15), skipped: all.slice(15) }), { now: at(2027, 1, 20) });
  assert.equal(end.finished, true);
  assert.equal(end.next, null);
  assert.equal(end.today, null);
  assert.equal(end.week, 6);
  assert.equal(P.planStatus(ride45, state({ done: all.slice(1) }), { now: at(2027, 1, 20) }).finished, false);
});

test('one plan ride a day: after a plan ride today the next one waits for tomorrow (demo rides never count)', () => {
  const s = state({ done: ['w1s1'] });
  const thursday = at(2026, 12, 3, 20);   // behind: w1s1 ridden today (Thursday), w1s2 was planned on Wednesday
  const rodeToday = [savedRide('ride-45', 1, 1, { startedAt: at(2026, 12, 3, 18) })];
  const st = P.planStatus(ride45, s, { now: thursday, rides: rodeToday });
  assert.equal(st.doneToday, true);
  assert.equal(st.today, null);
  assert.equal(keyOf(st.next.due), '2026-12-04', 'tomorrow');
  assert.equal(keyOf(st.sessions[2].due), '2026-12-07', 'then the next riding day');
  const demo = [savedRide('ride-45', 1, 1, { startedAt: at(2026, 12, 3, 18), source: 'sim' })];
  assert.equal(P.planStatus(ride45, s, { now: thursday, rides: demo }).today.key, 'w1s2');
  const yesterday = [savedRide('ride-45', 1, 1, { startedAt: at(2026, 12, 2, 18) })];
  assert.equal(P.planStatus(ride45, s, { now: thursday, rides: yesterday }).today.key, 'w1s2');
  const notDone = [savedRide('ride-45', 1, 1, { startedAt: at(2026, 12, 3, 18) })];
  assert.equal(P.planStatus(ride45, state(), { now: thursday, rides: notDone }).doneToday, false,
    'only a ride whose session is done counts');
});

// ---- rides and the plan -------------------------------------------------------------------------------------------

test('a saved ride completes its session at 90 % of the moving time; demo rides and other workouts never do', () => {
  assert.deepEqual(P.rideSession(savedRide('ride-45', 2, 1)), { planId: 'ride-45', key: 'w2s1', week: 2, n: 1 });
  assert.ok(P.rideSession(savedRide('ride-45', 2, 1, { pct: 0.9 })), 'exactly 90 %');
  assert.equal(P.rideSession(savedRide('ride-45', 2, 1, { pct: 0.89 })), null);
  assert.equal(P.rideSession(savedRide('ride-45', 2, 1, { source: 'sim' })), null, 'a demo ride');
  const pyramid = { source: 'bike', goal: W.workoutGoal(W.libraryWorkout('pyramid', t)), summary: { movingSec: 9999 } };
  assert.equal(P.rideSession(pyramid), null, 'a library workout');
  assert.equal(P.rideSession({ source: 'bike', goal: { type: 'time', value: 1800 }, summary: { movingSec: 1800 } }), null);
  assert.equal(P.rideSession({ source: 'bike', goal: null, summary: { movingSec: 1800 } }), null);
  assert.equal(P.rideSession(null), null);
  const s = state({ skipped: ['w2s1'] });
  assert.deepEqual(P.planAfterRide(s, savedRide('ride-45', 2, 1)), { ...s, done: ['w2s1'], skipped: [] },
    'done, and no longer skipped');
  assert.equal(P.planAfterRide(state({ done: ['w2s1'] }), savedRide('ride-45', 2, 1)), null, 'already done');
  assert.equal(P.planAfterRide(s, savedRide('get-faster', 1, 1)), null, "another plan's workout");
  assert.equal(P.planAfterRide(s, savedRide('ride-45', 2, 1, { pct: 0.5 })), null);
  assert.equal(P.planAfterRide(null, savedRide('ride-45', 2, 1)), null);
  // a test-only plan with a session past the built-in plan's weeks: unknown sessions never count
  const longer = { id: 'ride-45', weeks: [...ride45.weeks, [P.PLANS[0].weeks[0][0]]] };
  assert.equal(P.planAfterRide(state(), savedRide('ride-45', 7, 1, { plan: longer })), null);
});

test('a real recorded ride: the recorder keeps the session workout; 90 % of it marks the session done', () => {
  const w = P.sessionWorkout(ride45, 1, 2, t);   // Easy 15 min
  const ride = (sec, info) => {
    const r = rig({ settings: { goals: { ride: W.workoutGoal(w) } }, info });
    r.run(sec, { cadence: 85 });
    return r.rec.finish().ride;
  };
  const full = ride(15 * 60 + 5);
  assert.equal(full.goal.workout.id, 'plan-ride-45-w1s2');
  assert.equal(full.name, 'Easy 15 min', 'the ride is named after the plan ride');
  assert.ok(full.summary.movingSec >= 0.9 * 900);
  assert.deepEqual(P.planAfterRide(state({ done: ['w1s1'] }), full).done, ['w1s1', 'w1s2']);
  const short = ride(12 * 60);
  assert.ok(short.summary.movingSec < 0.9 * 900);
  assert.equal(P.planAfterRide(state({ done: ['w1s1'] }), short), null);
  const demo = ride(15 * 60 + 5, { name: 'Demo bike', protocol: 'sim' });
  assert.equal(demo.source, 'sim');
  assert.equal(P.planAfterRide(state({ done: ['w1s1'] }), demo), null);
});

test('the next ride\'s goal moves on: after a done or skipped session that was it, and to a free ride at the end', () => {
  const s = state({ done: ['w1s1'] });
  const g = (week, n) => W.workoutGoal(P.sessionWorkout(ride45, week, n, t));
  const done = P.afterRideSaved({ plan: s, goal: g(1, 2) }, savedRide('ride-45', 1, 2), t);
  assert.deepEqual(done.plan.done, ['w1s1', 'w1s2']);
  assert.equal(done.key, 'w1s2');
  assert.equal(done.goal.workout.id, 'plan-ride-45-w1s3');
  assert.equal(done.goal.value, 20 * 60);
  const chosenElse = P.afterRideSaved({ plan: s, goal: { type: 'time', value: 1800, zone: null } }, savedRide('ride-45', 1, 2), t);
  assert.equal(chosenElse.goal, undefined, 'a goal the rider chose since stays');
  assert.equal(P.afterRideSaved({ plan: s, goal: g(1, 2) }, savedRide('ride-45', 1, 2, { pct: 0.5 }), t), null);
  const skip = P.afterSkip({ plan: s, goal: g(1, 2) }, 'w1s2', t);
  assert.deepEqual(skip.plan.skipped, ['w1s2']);
  assert.equal(skip.goal.workout.id, 'plan-ride-45-w1s3');
  assert.equal(P.afterSkip({ plan: s, goal: null }, 'w1s1', t), null, 'already done');
  assert.equal(P.afterSkip({ plan: s, goal: null }, 'w9s1', t), null, 'no such ride');
  const all = P.planSessions(ride45).map((x) => x.key);
  const last = P.afterRideSaved({ plan: state({ done: all.slice(0, -1) }), goal: g(6, 3) }, savedRide('ride-45', 6, 3), t);
  assert.deepEqual(last.goal, { type: 'free', value: null, zone: null }, 'the plan is finished: a free ride');
  assert.equal(P.nextPlanGoal(state({ skipped: ['w1s1'] }), t).workout.id, 'plan-ride-45-w1s2');
  // "Resume ride" takes the session back until the ride is saved again
  assert.deepEqual(P.planAfterResume(state({ done: ['w1s1', 'w1s2'] }), g(1, 2)).done, ['w1s1']);
  assert.equal(P.planAfterResume(state({ done: ['w1s1'] }), g(1, 2)), null);
  assert.equal(P.planAfterResume(state({ done: ['w1s1'] }), { type: 'free' }), null);
});

// ---- the app hooks and the actions on a fake ctx -------------------------------------------------------------------

function fakeCtx(settingsPatch = {}, { sim = false } = {}) {
  const ctx = {
    settings: patchSettings(mergeSettings({}), settingsPatch),
    toasts: [],
    goals: [],
    bike: { isSim: sim },
    recorder: null,
    saveSettings(patch) { ctx.settings = patchSettings(ctx.settings, patch); return Promise.resolve(ctx.settings); },
    setGoal(goal) { ctx.goals.push(goal); ctx.saveSettings({ goals: { ride: goal } }); return true; },
    ui: { toast: (text, opts) => ctx.toasts.push({ text, opts }), confirm: async () => true },
  };
  return ctx;
}

test('hooks: a saved plan ride marks its session done, moves the goal on and says how far the plan is', () => {
  const g12 = W.workoutGoal(P.sessionWorkout(ride45, 1, 2, t));
  const ctx = fakeCtx({ training: { plan: state({ done: ['w1s1'] }) }, goals: { ride: g12 } });
  assert.equal(UI.planRideSaved(ctx, savedRide('ride-45', 1, 2)), true);
  assert.deepEqual(ctx.settings.training.plan.done, ['w1s1', 'w1s2']);
  assert.equal(ctx.settings.goals.ride.workout.id, 'plan-ride-45-w1s3');
  assert.equal(ctx.toasts.at(-1).text, 'Plan ride 2 of 18 done.');
  assert.equal(UI.planRideSaved(ctx, savedRide('ride-45', 1, 2)), false, 'saved again: nothing new');
  assert.equal(UI.planRideSaved(ctx, savedRide('ride-45', 1, 3, { source: 'sim' })), false, 'demo rides never count');
  assert.equal(UI.planRideSaved(fakeCtx(), savedRide('ride-45', 1, 1)), false, 'no plan');
  // "Resume ride" of a real ride gives the session back; of a demo ride nothing
  ctx.recorder = { goal: g12 };
  assert.equal(UI.planRideResumed(ctx), true);
  assert.deepEqual(ctx.settings.training.plan.done, ['w1s1']);
  const demo = fakeCtx({ training: { plan: state({ done: ['w1s1', 'w1s2'] }) } }, { sim: true });
  demo.recorder = { goal: g12 };
  assert.equal(UI.planRideResumed(demo), false);
  // the last ride: the plan is complete and the next ride is a free ride
  const all = P.planSessions(ride45).map((x) => x.key);
  const g63 = W.workoutGoal(P.sessionWorkout(ride45, 6, 3, t));
  const end = fakeCtx({ training: { plan: state({ done: all.slice(0, -1) }) }, goals: { ride: g63 } });
  assert.equal(UI.planRideSaved(end, savedRide('ride-45', 6, 3)), true);
  assert.equal(end.toasts.at(-1).text, 'Training plan complete!');
  assert.equal(end.settings.goals.ride.type, 'free');
});

test('actions: Ride this sets the goal; Skip has an Undo; Stop asks, ends the plan and frees its goal', async () => {
  const ctx = fakeCtx({ training: { plan: state() } });
  assert.equal(UI.choosePlanRide(ctx, 'w1s1'), true);
  assert.equal(ctx.settings.goals.ride.workout.id, 'plan-ride-45-w1s1');
  assert.equal(ctx.toasts.at(-1).text, "Today's ride: Steady 20 min");
  assert.equal(UI.choosePlanRide(ctx, 'w9s9'), false);
  assert.equal(UI.skipPlanRide(ctx, 'w1s1'), true);
  assert.deepEqual(ctx.settings.training.plan.skipped, ['w1s1']);
  assert.equal(ctx.settings.goals.ride.workout.id, 'plan-ride-45-w1s2', 'the goal moved on with the plan');
  const toast = ctx.toasts.at(-1);
  assert.equal(toast.text, 'Skipped: Steady 20 min');
  assert.equal(toast.opts.action.label, 'Undo');
  toast.opts.action.onClick();
  assert.deepEqual(ctx.settings.training.plan.skipped, []);
  assert.equal(ctx.settings.goals.ride.workout.id, 'plan-ride-45-w1s1', 'Undo puts the goal back too');
  UI.skipPlanRide(ctx, 'w1s1');
  const stale = ctx.toasts.at(-1).opts.action.onClick;
  UI.skipPlanRide(ctx, 'w1s2');
  stale();
  assert.deepEqual(ctx.settings.training.plan.skipped, ['w1s1', 'w1s2'], 'a stale Undo changes nothing');
  ctx.ui.confirm = async () => false;
  assert.equal(await UI.stopPlan(ctx), false);
  assert.ok(ctx.settings.training.plan);
  ctx.ui.confirm = async (o) => { ctx.asked = o; return true; };
  assert.equal(await UI.stopPlan(ctx), true);
  assert.equal(ctx.asked.title, 'Stop the plan?');
  assert.equal(ctx.asked.danger, true);
  assert.equal(ctx.settings.training.plan, null);
  assert.equal(ctx.settings.goals.ride.type, 'free', "the plan's ride is not the next ride any more");
  const mine = fakeCtx({ training: { plan: state() }, goals: { ride: { type: 'time', value: 1800 } } });
  UI.endPlan(mine);
  assert.equal(mine.settings.goals.ride.type, 'time', 'a goal of their own stays');
  const restart = fakeCtx({ training: { plan: state({ done: P.planSessions(ride45).map((x) => x.key) }) } });
  UI.startPlan(restart, P.newPlanState('get-faster', { start: MON, days: MWF }));
  assert.equal(restart.settings.training.plan.id, 'get-faster');
  assert.deepEqual(restart.settings.training.plan.done, []);
});

test('check fixes: Skip\'s Undo leaves a goal chosen since; Resume puts a moved-on goal back on its ride', () => {
  const g = (week, n) => W.workoutGoal(P.sessionWorkout(ride45, week, n, t));
  const id = (goal) => goal?.workout?.id ?? goal?.type ?? null;
  // afterUndoSkip: the plan back unless it changed since; the goal back only while it is still the skip's
  const before = { plan: state(), goal: g(1, 1) };
  const change = P.afterSkip(before, 'w1s1', t);
  assert.equal(id(change.goal), 'plan-ride-45-w1s2');
  const back = P.afterUndoSkip({ plan: change.plan, goal: change.goal }, change, before);
  assert.deepEqual(back.plan, state());
  assert.equal(id(back.goal), 'plan-ride-45-w1s1', 'the goal the skip moved goes back');
  const chip = { type: 'time', value: 1800, zone: null };
  const kept = P.afterUndoSkip({ plan: change.plan, goal: chip }, change, before);
  assert.deepEqual(kept.plan, state(), 'the plan still comes back');
  assert.equal(kept.goal, undefined, 'a goal chosen since the skip stays');
  assert.equal(P.afterUndoSkip({ plan: { ...change.plan, done: ['w1s2'] }, goal: change.goal }, change, before), null,
    'the plan changed since: nothing');
  const freeBefore = { plan: state(), goal: null };
  const noMove = P.afterSkip(freeBefore, 'w1s1', t);
  assert.equal(P.afterUndoSkip({ plan: noMove.plan, goal: null }, noMove, freeBefore).goal, undefined,
    'a skip that left the goal alone puts no goal back');
  const all = P.planSessions(ride45).map((x) => x.key);
  const lastBefore = { plan: state({ done: all.slice(0, -1) }), goal: g(6, 3) };
  const last = P.afterSkip(lastBefore, 'w6s3', t);
  assert.equal(last.goal.type, 'free', 'skipping the last ride frees the goal');
  assert.equal(id(P.afterUndoSkip({ plan: last.plan, goal: { type: 'free', value: null, zone: null } }, last,
    lastBefore).goal), 'plan-ride-45-w6s3', '…and Undo puts the plan ride back');

  // afterResume: the session is not done, and the goal the save moved on goes back to it
  const saved = state({ done: ['w1s1'] });   // w1s1 was just saved; its save moved the goal on to w1s2
  const r = P.afterResume({ plan: saved, goal: g(1, 1), next: g(1, 2) }, t);
  assert.deepEqual(r.plan.done, []);
  assert.deepEqual(r.goal, g(1, 1), 'the next ride\'s goal is the resumed ride again');
  const mine = P.afterResume({ plan: saved, goal: g(1, 1), next: chip }, t);
  assert.deepEqual(mine.plan.done, []);
  assert.equal(mine.goal, undefined, 'a goal the rider chose (not the moved-on one) stays');
  const finished = state({ done: all });   // the plan's last ride was saved: its save set a free ride
  assert.equal(id(P.afterResume({ plan: finished, goal: g(6, 3), next: { type: 'free', value: null, zone: null } }, t).goal),
    'plan-ride-45-w6s3');
  assert.equal(P.afterResume({ plan: state(), goal: g(1, 1), next: g(1, 1) }, t), null, 'not done: nothing to give back');
  assert.equal(P.afterResume({ plan: saved, goal: chip, next: g(1, 2) }, t), null, 'not a plan ride');
  // a resumed ride that is then saved again: the goal moves on once more, the session is done again
  const again = P.afterRideSaved({ plan: r.plan, goal: r.goal }, savedRide('ride-45', 1, 1), t);
  assert.deepEqual(again.plan.done, ['w1s1']);
  assert.equal(id(again.goal), 'plan-ride-45-w1s2');
});

test('check fixes on a fake ctx: Undo after a chip, Resume then discard leaves plan and goal in step', () => {
  const ctx = fakeCtx({ training: { plan: state() } });
  UI.choosePlanRide(ctx, 'w1s1');
  UI.skipPlanRide(ctx, 'w1s1');
  ctx.setGoal({ type: 'time', value: 1800, zone: null });   // "30 min" within the 10 s
  ctx.toasts.at(-1).opts.action.onClick();                  // Undo
  assert.deepEqual(ctx.settings.training.plan.skipped, [], 'the skip is undone');
  assert.equal(ctx.settings.goals.ride.type, 'time', 'the 30-minute goal stays');
  // Resume: the save had moved the goal on to w1s2; it comes back to w1s1 in settings, the paused ride is not touched
  const g11 = W.workoutGoal(P.sessionWorkout(ride45, 1, 1, t));
  const res = fakeCtx({ training: { plan: state({ done: ['w1s1'] }) },
    goals: { ride: W.workoutGoal(P.sessionWorkout(ride45, 1, 2, t)) } });
  res.recorder = { goal: g11 };
  assert.equal(UI.planRideResumed(res), true);
  assert.deepEqual(res.settings.training.plan.done, []);
  assert.equal(res.settings.goals.ride.workout.id, 'plan-ride-45-w1s1');
  assert.deepEqual(res.goals, [], 'not through setGoal: that would change the paused ride');
  const st = P.planStatus(ride45, res.settings.training.plan, { now: MON });
  assert.equal(st.next.key, res.settings.goals.ride.workout.id.slice('plan-ride-45-'.length),
    'the plan\'s next ride and the next ride\'s goal agree (a discard leaves them so)');
});

test('check fixes: the plan sheet keeps the focus in the sheet when a redraw takes the focused control away', () => {
  assert.deepEqual(UI.redrawFocus({ keep: 'skip', kept: true }), { selector: '[data-fk="skip"]', scroll: false });
  assert.deepEqual(UI.redrawFocus({ keep: 'skip', kept: false }), { selector: '[data-fk="title"], .list-row', scroll: true },
    'skipping the last ride: the finished plan\'s heading');
  assert.deepEqual(UI.redrawFocus({ keep: 'go', kept: false, focus: '[data-fk="title"]' }),
    { selector: '[data-fk="title"]', scroll: true }, 'a new view: its own target');
  assert.deepEqual(UI.redrawFocus({ keep: null, kept: false, focus: '.list-row' }), { selector: '.list-row', scroll: true });
  assert.equal(UI.redrawFocus({ keep: null, kept: false }), null, 'focus outside the sheet (a toast): left alone');
  assert.match(read('js/ui/training-plan.js'), /const where = redrawFocus\(\{ keep, kept: !!keep && !!find\(/);
});

// ---- the card, the row and the sheet's helpers ---------------------------------------------------------------------

test('the Today\'s plan card: due ("Week 2 · ride 1 of 3 · Steady 25 min"), next ("Next: Thursday · …"), finished', () => {
  const s = state({ done: keys(3) });   // week 1 done; week 2 starts Monday 7 Dec
  const due = UI.planCardModel({ state: s, now: at(2026, 12, 7, 17) });
  assert.equal(due.kind, 'due');
  assert.equal(due.line, 'Week 2 · ride 1 of 3 · Steady 25 min');
  assert.equal(due.note, 'Keep pedalling for 25 minutes at a pace you could talk at.');
  assert.equal(due.set, false);
  const g21 = W.workoutGoal(P.sessionWorkout(ride45, 2, 1, t));
  assert.equal(UI.planCardModel({ state: s, goal: g21, now: at(2026, 12, 7, 17) }).set, true);
  // Tue / Thu / Sat from Tuesday 1 Dec: on Tuesday 8 Dec (w2s1 ridden) the next ride, w2s2, is on Thursday 10 Dec
  const rest = state({ done: keys(4), startedAt: at(2026, 12, 1, 12), days: ['TU', 'TH', 'SA'] });
  const next = UI.planCardModel({ state: rest, now: at(2026, 12, 8, 9) });
  assert.equal(next.kind, 'next');
  assert.equal(next.line, 'Next: Thursday · Easy 15 min');
  assert.equal(next.doneToday, false);
  assert.equal(UI.planCardModel({ state: state({ done: keys(1) }), now: at(2026, 12, 1, 9) }).line,
    'Next: tomorrow · Easy 15 min');
  const today = UI.planCardModel({ state: state({ done: keys(1) }), now: at(2026, 11, 30, 20),
    rides: [savedRide('ride-45', 1, 1, { startedAt: at(2026, 11, 30, 18) })] });
  assert.equal(today.doneToday, true);
  assert.equal(today.line, 'Next: Wednesday · Easy 15 min');
  const all = P.planSessions(ride45).map((x) => x.key);
  const fin = UI.planCardModel({ state: state({ done: all }), now: at(2027, 1, 20) });
  assert.deepEqual([fin.kind, fin.title, fin.line], ['finished', 'Plan complete — every ride done!',
    'You rode 18 of 18 rides of Ride 45 minutes non-stop.']);
  const some = UI.planCardModel({ state: state({ done: all.slice(2), skipped: all.slice(0, 2) }), now: at(2027, 1, 20) });
  assert.deepEqual([some.title, some.line], ['Plan complete', 'You rode 16 of 18 rides of Ride 45 minutes non-stop.']);
  assert.equal(UI.planCardModel({ state: null }), null);
  assert.equal(UI.planCardModel({ state: { ...state(), id: 'gone' } }), null);
});

test('Settings › Goals › Training plan value; day words; the next ride\'s facts; the start fields; the plan page', () => {
  assert.equal(UI.planRowValue(null), 'Off');
  assert.equal(UI.planRowValue(state({ done: keys(4) }), { now: MON }), 'Ride 45 min · week 2 of 6');
  assert.equal(UI.planRowValue(state(), { now: THU }), 'Ride 45 min · week 1 of 6');
  assert.equal(UI.planRowValue(state({ skipped: P.planSessions(ride45).map((x) => x.key) })), 'Ride 45 min · Plan over', '4.17.0');
  assert.equal(UI.planRowValue(state({ done: P.planSessions(ride45).map((x) => x.key) })), 'Ride 45 min · done');
  assert.equal(UI.dayWord(at(2026, 11, 26, 23), THU), 'today');
  assert.equal(UI.dayWord(at(2026, 11, 27, 1), THU), 'tomorrow');
  assert.equal(UI.dayWord(at(2026, 12, 2), THU), 'Wednesday');
  assert.equal(UI.dayWord(at(2026, 12, 3), THU), 'Thu 3 Dec', 'a week or more ahead: the date');
  assert.equal(UI.longDay(at(2026, 11, 27)), 'Friday 27 November');
  assert.equal(UI.workoutFacts(P.sessionWorkout(ride45, 2, 1, t), { base: 8, levels: 16 }), '25 min · knob 6–8 · 70–90 rpm');
  assert.equal(UI.workoutFacts(P.sessionWorkout(ride45, 1, 2, t), { base: 8 }), '15 min · knob 7 · 75–85 rpm');
  assert.equal(UI.workoutFacts({ id: 'x', name: 'x', steps: [{ kind: 'work', sec: 600, level: null, offset: null,
    cadence: null }] }), '10 min');
  // the start: as many riding days as the plan's rides a week; a day in the past starts today
  assert.equal(UI.startChoice('ride-45', { start: '2026-11-30', days: ['MO', 'WE'], now: THU }), null);
  assert.equal(UI.startChoice('ride-45', { start: '', days: MWF, now: THU }), null);
  const c = UI.startChoice('ride-45', { start: '2026-11-30', days: new Set(MWF), now: THU });
  assert.equal(c.state.startedAt, at(2026, 11, 30, 12));
  assert.equal(keyOf(c.first), '2026-11-30');
  assert.equal(UI.startChoice('ride-45', { start: '2026-11-01', days: MWF, now: THU }).state.startedAt, at(2026, 11, 26, 12));
  assert.deepEqual(UI.startRange(THU), { value: '2026-11-26', min: '2026-11-26', max: '2027-01-25' });
  // the plan page: every ride with its state or day
  const st = P.planStatus(ride45, state({ done: ['w1s1'], skipped: ['w1s2'] }), { now: at(2026, 12, 4, 9) });
  const weeks = UI.planWeeks(ride45, st);
  assert.equal(weeks.length, 6);
  assert.deepEqual(weeks[0], { week: 1, title: 'Week 1', rides: [
    { key: 'w1s1', name: 'Steady 20 min', status: 'done', when: 'Done' },
    { key: 'w1s2', name: 'Easy 15 min', status: 'skipped', when: 'Skipped' },
    { key: 'w1s3', name: 'Steady 20 min', status: 'today', when: 'Today' }] });
  assert.deepEqual(weeks[1].rides.map((r) => r.when), ['Mon 7 Dec', 'Wed 9 Dec', 'Fri 11 Dec']);
  assert.deepEqual(UI.overviewWeeks(P.planById('stamina-60'))[2],
    { title: 'Week 3', rides: 'Easy 25 min · Pyramid · Steady 40 min' });
});

// ---- copy and wiring -------------------------------------------------------------------------------------------

test('copy: UX_SPEC §9.17 and §5.7 hold the training-plan strings; vocabulary says ride, never session', () => {
  const ux = read('docs/UX_SPEC.md');
  const s917 = ux.slice(ux.indexOf('\n### 9.17 Training plans'), ux.indexOf('\n## 10. Charts'));
  assert.ok(s917.length > 200, 'UX_SPEC §9.17 exists');
  for (const [key, text] of Object.entries(STRINGS)) {
    if (!key.startsWith('plan.') && !key.startsWith('set.goals.plan')) continue;
    assert.ok(s917.includes(text.replace(/\[|\]/g, '')) || s917.includes(text), `${key} is in §9.17: ${text}`);
    assert.doesNotMatch(text, /\bsessions?\b/i, `${key} says "ride"`);
  }
  // 2.1 (H6): the plan row left Settings for the Workouts tab's Plans, and Settings says where it went
  const s57 = ux.slice(ux.indexOf('\n### 5.7 Settings'), ux.indexOf('\n#### 5.7.1 '));
  assert.doesNotMatch(s57, /\| Training plan \|/, 'no Training plan row on any Settings page');
  assert.match(s57, /Training plan \(§7\.26\)\s+Workouts › Plans/);
  assert.ok(ux.includes('\n### 7.26 Training plans'));
  assert.equal(t('plan.targets', { min: 25, level: null, rpm: '80–90' }), '25 min · 80–90 rpm');
  assert.equal(t('plan.facts', { weeks: 6, n: 3 }), '6 weeks · 3 rides a week');
  assert.equal(t('plan.start.daysHint', { n: 1 }), 'Choose 1 day.');
});

test('shared-model fix: a goals.ride patch outside a ride also becomes the recorder\'s next goal (app.js)', async () => {
  const app = await import('../js/app.js');
  const g = W.workoutGoal(P.sessionWorkout(ride45, 1, 1, t));
  assert.equal(app.syncsNextGoal({ goals: { ride: g } }), true);
  assert.equal(app.syncsNextGoal({ goals: { ride: null } }), true);
  assert.equal(app.syncsNextGoal({ goals: { ride: g } }, { rideActive: true }), false, 'a ride takes goals through setGoal');
  assert.equal(app.syncsNextGoal({ goals: { weeklyMinutes: 200 } }), false);
  assert.equal(app.syncsNextGoal({ training: { plan: null } }), false);
  assert.equal(app.syncsNextGoal(null), false);
  // why: once a goal chip set the recorder's idle goal (ctx.setGoal), a new settings.goals.ride alone never reached it
  const r = rig();
  r.rec.setGoal({ type: 'time', value: 1200, zone: null });
  r.patch({ goals: { ride: g } });
  assert.equal(r.rec.goal.type, 'time', 'the idle goal wins over settings');
  r.rec.setGoal(r.getSettings().goals.ride);   // what saveSettings now does on such a patch
  assert.equal(r.rec.goal.workout.id, 'plan-ride-45-w1s1');
  r.run(5, { cadence: 85 });
  assert.equal(r.rec.state, 'riding');
  assert.equal(r.rec.goal.workout.id, 'plan-ride-45-w1s1', 'the next ride takes it');
  assert.match(read('js/app.js'), /if \(idleGoalFollows\(patch, rideActive\(\)\)\) safe\(\(\) => recorder\?\.setGoal\(next\.goals\.ride\), 'idle goal'\);/);
});

test('wiring: precached modules, the app hooks, the Ride home card and the Workouts tab\'s plan row', () => {
  const sw = read('sw.js');
  for (const f of ['./js/core/plans.js', './js/ui/training-plan.js']) assert.ok(sw.includes(`'${f}'`), f);
  const app = read('js/app.js');
  assert.match(app, /ev\.on\('ride-saved', \(p\) => safe\(\(\) => planRideSaved\(ctx, p\?\.ride\), 'plan'\)\)/);
  assert.match(app, /ev\.on\('ride-resumed', \(\) => safe\(\(\) => planRideResumed\(ctx\), 'plan'\)\)/);
  const home = read('js/ui/views/ride-home.js');
  assert.match(home, /planCardModel\(\{ state: ctx\.settings\?\.training\?\.plan, goal: currentGoal\(\), rides: s\.rides \}\)/);
  assert.match(home, /for \(const el of \[cards\.plan\]\)/, 'the card moves as before (3.0: the only one left)');
  // 2.1 (H6): the plan row lives in the Workouts tab (views/workouts.js, its Plans section), which opens the plan sheet
  // and names the plan you follow; Settings has none any more (its Goals page says where it went)
  const workouts = read('js/ui/views/workouts.js');
  assert.match(workouts, /import \{ listedPlans, openPlanSheet, planRowValue \} from '\.\.\/training-plan\.js';/);
  assert.match(workouts, /openPlanSheet\(ctx, \{/);
  assert.match(workouts, /planRowValue\(plan\)/);
  assert.doesNotMatch(read('js/ui/views/settings.js'), /openPlanSheet|planRowValue|training-plan\.js/);
});

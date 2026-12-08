// 3.3 your own training plans (js/core/plans.js, js/ui/training-plan.js; UX_SPEC §7.62, §9.56; ARCHITECTURE §10 D49):
// kv 'library'.rideplans (validated, merged by id), planById() finding them through setOwnPlanSources(), their rides
// (easy, steady, a library workout, one of yours — deleted, steady), the week-by-week calendar, the editor's draft
// steps, Save's marks moving with their rides (and a copy taking over the built-in plan you follow), a saved ride
// completing a session of yours, long steady rides, the sheet's helpers, the copy and the release.
// Time zone pinned to Berlin before the modules load. Run: node --test tests/training-plan-edit-3-3.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

process.env.TZ = 'Europe/Berlin';
const P = await import('../js/core/plans.js');
const UI = await import('../js/ui/training-plan.js');
const W = await import('../js/core/workouts.js');
const Lib = await import('../js/core/library.js');
const { validatePlanState, validateRideGoal } = await import('../js/core/settings.js');
const { t } = await import('../js/ui/strings.js');
const { STRINGS: EN } = await import('../js/i18n/en.js');
const { STRINGS: FR } = await import('../js/i18n/fr.js');
const { STRINGS: DE } = await import('../js/i18n/de.js');
const { RELEASES } = await import('../js/ui/release-log.js');

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const at = (y, mo, d, h = 18, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
const MON = at(2026, 11, 30, 8, 0);            // Monday 30 Nov 2026
const MWF = ['MO', 'WE', 'FR'];
const keyOf = (d) => P.dayKey(d);

const MINE = { id: 'my-hills', name: 'My hills', note: '', intensity: 'hard', source: 'custom',
  steps: [{ kind: 'warmup', sec: 300, level: 6, offset: null, cadence: [80, 90] },
    { kind: 'work', sec: 1200, level: 10, offset: null, cadence: [60, 70] }] };
const OWN = {
  id: 'tp-abc123', name: 'My spring plan', from: 'get-started', createdAt: 1, updatedAt: 2,
  weeks: [
    [{ kind: 'easy', min: 20 }, { kind: 'library', id: 'pyramid' }, { kind: 'mine', id: 'my-hills', min: 25 }],
    [{ kind: 'steady', min: 30 }, { kind: 'easy', min: 20 }],   // an easier week: two rides
  ],
};

/** Point planById() and sessionWorkout() at these lists (as js/app.js does with the library and the settings). */
const use = (plans = [OWN], workouts = [MINE]) => P.setOwnPlanSources({ plans: () => plans, workouts: () => workouts });

test('kv library: rideplans validated (a tp- id, 1–12 weeks of 1–7 valid rides, minutes 5–120), capped, merged by id', () => {
  const lib = Lib.validateLibrary({ rideplans: [
    OWN,
    { ...OWN, name: 'Twice' },                                       // the same id again: the first stays
    { id: 'get-started', name: 'Not mine', weeks: [[{ kind: 'easy', min: 20 }]] },   // never a built-in's id
    { id: 'tp-x', name: ' Odd ‮ one ', weeks: [[{ kind: 'easy', min: 2 }, { kind: 'steady', min: 500 },
      { kind: 'library', id: 'nope' }, { kind: 'mine', id: 'BAD ID' }, { kind: 'sprint', min: 10 }], [], 'x'],
    from: 'nope' },
    { id: 'tp-empty', name: 'Empty', weeks: [[], [{ kind: 'x' }]] },   // no ride left: dropped
  ] });
  assert.deepEqual(lib.rideplans.map((p) => p.id), ['tp-abc123', 'tp-x']);
  assert.equal(lib.rideplans[0].name, 'My spring plan');
  const x = lib.rideplans[1];
  assert.equal(x.name, 'Odd one');
  assert.deepEqual(x.weeks, [[{ kind: 'easy', min: 5 }, { kind: 'steady', min: 120 }]]);
  assert.equal(x.from, null);
  assert.equal(Lib.LIBRARY_LIMITS.rideplans, P.OWN_PLAN_LIMITS.plans);
  const many = Array.from({ length: 30 }, (_, i) => ({ id: `tp-n${i}`, name: `P${i}`, weeks: [[{ kind: 'easy', min: 20 }]] }));
  assert.equal(Lib.validateLibrary({ rideplans: many }).rideplans.length, 20);
  const long = { id: 'tp-long', name: 'L', weeks: Array.from({ length: 20 }, () => Array.from({ length: 9 },
    () => ({ kind: 'steady', min: 30 }))) };
  const shape = P.planShape(P.validateRidePlan(long));
  assert.deepEqual([shape.weeks, shape.perWeek], [12, 7]);
  // a restore's Merge: the phone's plans first, the backup's new ids after
  const merged = Lib.mergeLibrary({ rideplans: [OWN] }, { rideplans: [{ ...OWN, name: 'Backup copy' }, x] });
  assert.deepEqual(merged.rideplans.map((p) => [p.id, p.name]), [['tp-abc123', 'My spring plan'], ['tp-x', 'Odd one']]);
  // ids: 'tp-' and base 36, unique; never a built-in id; the session workout id stays a valid workout id
  const id = P.newRidePlanId(1765200000000, ['tp-mix6i51c']);
  assert.equal(id, 'tp-mix6i51c-2');
  for (const pid of P.PLAN_IDS) assert.equal(P.isOwnPlanId(pid), false, pid);
  const sid = P.sessionWorkoutId(id, 12, 7);
  assert.ok(sid.length <= 40 && W.validateWorkout({ id: sid, name: 'x', steps: MINE.steps }), sid);
  assert.deepEqual(P.sessionOfWorkout(sid), { planId: id, key: 'w12s7', week: 12, n: 7 });
  assert.ok(validatePlanState({ id, startedAt: MON, days: MWF, done: ['w12s7'], skipped: [] }), 'settings keep the state');
});

test('planById finds your plans (built-in ids first, only tp- ids from your list); their rides are workouts', () => {
  use([OWN, { id: 'ride-45', weeks: [[{ kind: 'easy', min: 5 }]] }]);
  try {
    assert.equal(P.planById('ride-45'), P.PLANS[1], 'a built-in plan stays itself');
    assert.equal(P.planById('tp-abc123'), OWN);
    assert.equal(P.planById('tp-nope'), null);
    const p = P.planById('tp-abc123');
    assert.deepEqual(P.planShape(p), { weeks: 2, perWeek: 3, total: 5 });
    const easy = P.sessionWorkout(p, 1, 1, t);
    assert.deepEqual([easy.id, easy.name, easy.source], ['plan-tp-abc123-w1s1', 'Easy 20 min', 'plan']);
    const pyr = P.sessionWorkout(p, 1, 2, t);
    assert.deepEqual([pyr.name, W.workoutSec(pyr)], ['Pyramid', W.workoutSec(W.libraryWorkout('pyramid', t))]);
    const mine = P.sessionWorkout(p, 1, 3, t);
    assert.deepEqual([mine.id, mine.name, mine.source, mine.steps.length], ['plan-tp-abc123-w1s3', 'My hills', 'plan', 2]);
    assert.notEqual(mine.steps, MINE.steps, 'a copy: the ride never changes your workout');
    assert.ok(validateRideGoal(W.workoutGoal(mine)), 'a ride goal the settings keep');
    use([OWN], []);   // your workout deleted since: the ride rides steady for its minutes
    const gone = P.sessionWorkout(P.planById('tp-abc123'), 1, 3, t);
    assert.deepEqual([gone.name, W.workoutSec(gone)], ['Steady 25 min', 25 * 60]);
    assert.equal(UI.rideSpecName(OWN.weeks[0][2]), 'Steady 25 min');
  } finally {
    P.setOwnPlanSources();
  }
  assert.equal(P.planById('tp-abc123'), null, 'unset: no plans of yours');
});

test('the calendar week by week: the built-in plans unchanged; a week with fewer rides leaves its last days free', () => {
  for (const p of P.PLANS) {
    const days = P.sessionDays(p, MON, MWF).map(keyOf);
    assert.deepEqual(days, P.plannedDays(P.planShape(p).total, MON, MWF).map(keyOf), p.id);
  }
  use();
  try {
    // week 1: Mon 30 Nov, Wed 2, Fri 4 Dec; week 2 (two rides): Mon 7, Wed 9 — Fri 11 stays free
    assert.deepEqual(P.sessionDays(OWN, MON, MWF).map(keyOf),
      ['2026-11-30', '2026-12-02', '2026-12-04', '2026-12-07', '2026-12-09']);
    const state = P.newPlanState('tp-abc123', { start: '2026-11-30', days: ['FR', 'MO', 'WE'] });
    assert.deepEqual(state, { id: 'tp-abc123', startedAt: at(2026, 11, 30, 12), days: MWF, done: [], skipped: [] });
    const st = P.planStatus(P.planById('tp-abc123'), { ...state, done: ['w1s1', 'w1s2', 'w1s3', 'w2s1'] },
      { now: at(2026, 12, 9, 9) });
    assert.deepEqual([st.today?.key, st.weeks, st.perWeek, st.total], ['w2s2', 2, 3, 5]);
    // a week with more rides than riding days (a ride added to the plan you follow): the extra one comes after
    const more = { ...OWN, weeks: [OWN.weeks[0], [...OWN.weeks[1], { kind: 'easy', min: 15 }, { kind: 'easy', min: 15 }]] };
    const st2 = P.planStatus(more, { ...state, done: ['w1s1', 'w1s2', 'w1s3', 'w2s1', 'w2s2', 'w2s3'] },
      { now: at(2026, 12, 9, 9) });
    assert.equal(st2.next.key, 'w2s4');
    assert.equal(keyOf(st2.next.due), '2026-12-11');
    // the start fields: as many riding days as the most rides a week
    assert.equal(UI.startChoice('tp-abc123', { start: '2026-11-30', days: ['MO', 'WE'], now: MON }), null);
    assert.equal(keyOf(UI.startChoice('tp-abc123', { start: '2026-11-30', days: MWF, now: MON }).first), '2026-11-30');
  } finally {
    P.setOwnPlanSources();
  }
});

test('a saved ride completes a session of your plan; Skip and the next goal work as on a built-in plan', () => {
  use();
  try {
    const p = P.planById('tp-abc123');
    const state = { id: p.id, startedAt: at(2026, 11, 30, 12), days: MWF, done: [], skipped: [] };
    const w = P.sessionWorkout(p, 1, 2, t);
    const ride = { id: 'r1', kind: 'ride', startedAt: MON, source: 'bike', goal: W.workoutGoal(w),
      summary: { movingSec: W.workoutSec(w) } };
    const change = P.afterRideSaved({ plan: state, goal: W.workoutGoal(w) }, ride, t);
    assert.deepEqual(change.plan.done, ['w1s2']);
    assert.equal(change.goal.workout.id, 'plan-tp-abc123-w1s1', 'the next ride: the first not done');
    const skip = P.afterSkip({ plan: change.plan, goal: change.goal }, 'w1s1', t);
    assert.deepEqual([skip.plan.skipped, skip.goal.workout.name], [['w1s1'], 'My hills']);
    assert.equal(UI.planRowValue(state, { now: MON }), 'My spring plan · week 1 of 2');
    const card = UI.planCardModel({ state, now: at(2026, 11, 30, 9) });
    assert.deepEqual([card.kind, card.line], ['due', 'Week 1 · ride 1 of 3 · Easy 20 min']);
  } finally {
    P.setOwnPlanSources();
  }
});

test('the draft: weeks added, duplicated, moved, deleted; rides added, moved, changed, deleted; within the limits', () => {
  const d = P.draftOf(P.planById('get-started'), { name: 'Get started (my version)' });
  assert.deepEqual([d.id, d.name, d.from, d.weeks.length, d.weeks[1][2].key], [null, 'Get started (my version)',
    'get-started', 4, 'w2s3']);
  const n = P.newDraft('My training plan');
  assert.deepEqual(n.weeks[0].map((r) => [r.spec.kind, r.spec.min, r.key]),
    [['easy', 20, null], ['steady', 20, null], ['easy', 20, null]]);
  let w = P.addWeek(d.weeks);
  assert.equal(w.length, 5);
  assert.deepEqual(w[4].map((r) => r.spec), d.weeks[3].map((r) => r.spec));
  assert.ok(w[4].every((r) => r.key === null), 'a copy has no marks');
  w = P.duplicateWeek(w, 0);
  assert.deepEqual(w.map((x) => x[0].key), ['w1s1', null, 'w2s1', 'w3s1', 'w4s1', null]);
  assert.deepEqual(P.moveWeek(w, 0, -1), w, 'the first week can\'t go up');
  assert.deepEqual(P.moveWeek(w, 2, -1).map((x) => x[0].key), ['w1s1', 'w2s1', null, 'w3s1', 'w4s1', null]);
  assert.equal(P.deleteWeek(w, 1).length, 5);
  assert.equal(P.deleteWeek([w[0]], 0).length, 1, 'a plan keeps one week');
  const twelve = Array.from({ length: 12 }, () => w[0]);
  assert.equal(P.addWeek(twelve), twelve);
  assert.equal(P.duplicateWeek(twelve, 3), twelve);
  let r = P.addRide(w, 0);
  assert.deepEqual(r[0].map((x) => x.spec.min), [15, 15, 15, 15]);
  r = P.moveRide(r, 0, 2, 1);
  assert.deepEqual(r[0].map((x) => x.key), ['w1s1', 'w1s2', null, 'w1s3']);
  assert.equal(P.moveRide(r, 0, 3, 1), r);
  r = P.setRide(r, 0, 0, { kind: 'library', id: 'sprints' });
  assert.deepEqual(r[0][0], { spec: { kind: 'library', id: 'sprints' }, key: 'w1s1' }, 'a changed ride keeps its key');
  assert.equal(P.setRide(r, 0, 0, { kind: 'library', id: 'nope' }), r);
  r = P.deleteRide(r, 0, 1);
  assert.deepEqual(r[0].map((x) => x.key), ['w1s1', null, 'w1s3']);
  const one = [[{ spec: { kind: 'easy', min: 20 }, key: null }]];
  assert.equal(P.deleteRide(one, 0, 0), one, 'a week keeps one ride');
  const seven = [Array.from({ length: 7 }, () => one[0][0])];
  assert.equal(P.addRide(seven, 0), seven, 'seven rides a week at most: one a day');
});

test('Save: the plan and where each ride went; the marks follow their rides, a copy takes over, the next goal too', () => {
  const gs = P.planById('get-started');
  const d = P.draftOf(gs, { name: 'Get started (my version)' });
  let weeks = P.moveRide(d.weeks, 0, 0, 1);   // week 1: ride 2 first
  weeks = P.deleteRide(weeks, 1, 1);          // week 2 loses its steady 15
  weeks = P.moveWeek(weeks, 3, -1);           // weeks 3 and 4 change places
  const made = P.draftToPlan({ ...d, weeks }, { now: 1765200000000, names: ['Get started (my version)'] });
  assert.equal(made.plan.id, 'tp-mix6i51c');
  assert.equal(made.plan.name, 'Get started (my version) 2', 'a new plan never repeats a name of yours');
  assert.equal(made.plan.from, 'get-started');
  assert.deepEqual(made.plan.weeks.map((x) => x.length), [3, 2, 3, 3]);
  assert.equal(made.moved.get('w1s1'), 'w1s2');
  assert.equal(made.moved.get('w2s2'), undefined, 'a ride taken out');
  assert.equal(made.moved.get('w2s3'), 'w2s2');
  assert.equal(made.moved.get('w4s1'), 'w3s1');
  const state = { id: 'get-started', startedAt: at(2026, 11, 30, 12), days: MWF,
    done: ['w1s1', 'w1s2', 'w1s3', 'w2s1', 'w2s2'], skipped: ['w2s3'] };
  const next = P.stateAfterEdit(state, made.moved, made.plan.id);
  assert.deepEqual(next, { id: 'tp-mix6i51c', startedAt: state.startedAt, days: MWF,
    done: ['w1s2', 'w1s1', 'w1s3', 'w2s1'], skipped: ['w2s2'] });
  // the next ride's goal was week 4's first ride (now week 3's): it follows; one taken out becomes a free ride
  const goal = W.workoutGoal(P.sessionWorkout(gs, 4, 1, t));
  const g = P.goalAfterEdit(goal, { oldId: 'get-started', plan: made.plan, moved: made.moved }, t);
  assert.deepEqual([g.workout.id, g.workout.name], ['plan-tp-mix6i51c-w3s1', 'Steady 25 min']);
  const gone = P.goalAfterEdit(W.workoutGoal(P.sessionWorkout(gs, 2, 2, t)),
    { oldId: 'get-started', plan: made.plan, moved: made.moved }, t);
  assert.equal(gone.type, 'free');
  assert.equal(P.goalAfterEdit({ type: 'free' }, { oldId: 'get-started', plan: made.plan, moved: made.moved }, t), null);
  // an edit in place keeps the id and the name as typed; a draft without a ride saves nothing
  const again = P.draftToPlan({ ...P.draftOf(made.plan), name: '  Renamed  ' }, { now: 5, names: ['Renamed'] });
  assert.deepEqual([again.plan.id, again.plan.name, again.moved.get('w4s3')], ['tp-mix6i51c', 'Renamed', 'w4s3']);
  assert.equal(P.draftToPlan({ id: null, name: 'x', weeks: [[]] }, { now: 5 }), null);
  const put = P.putRidePlan([made.plan], again.plan);
  assert.deepEqual([put.saved, put.list.length, put.list[0].name], [true, 1, 'Renamed']);
  const full = Array.from({ length: 20 }, (_, i) => ({ ...made.plan, id: `tp-f${i}` }));
  assert.equal(P.putRidePlan(full, { ...made.plan, id: 'tp-new' }).saved, false);
  assert.equal(P.putRidePlan(full, { ...made.plan, id: 'tp-f3', name: 'Changed' }).saved, true, 'a change still fits');
  assert.equal(UI.draftSig(P.draftOf(made.plan)), UI.draftSig({ ...P.draftOf(made.plan), name: ` ${made.plan.name} ` }));
});

test('long steady rides: an hour at most per step; up to 70 minutes as before', () => {
  for (const min of [15, 20, 45, 60, 70]) {
    const w = W.steadyWorkout({ id: 'x', name: 'x', minutes: min });
    assert.equal(w.steps.filter((s) => s.kind === 'work').length, 1, String(min));
  }
  const w = W.steadyWorkout({ id: 'x', name: 'x', minutes: 120 });
  assert.deepEqual(w.steps.map((s) => [s.kind, s.sec]), [['warmup', 300], ['work', 3300], ['work', 3300], ['cooldown', 300]]);
  assert.notEqual(w.steps[1].cadence, w.steps[2].cadence);
  const v = W.validateWorkout(W.steadyWorkout({ id: 'x', name: 'x', minutes: 95 }));
  assert.equal(W.workoutSec(v), 95 * 60, 'a ride goal keeps every second');
});

test('the sheet: your plans first in the list, their names, facts and lines; New and Edit; no link for yours', () => {
  use();
  try {
    const list = UI.listedPlans(true);
    assert.deepEqual(list.slice(0, 2).map((r) => [r.id, r.own === true]), [['tp-abc123', true], ['get-started', false]]);
    assert.equal(UI.listedPlans(false).some((r) => r.id === 'tp-abc123'), false, 'no ride plan without the bike');
    assert.equal(UI.planName('tp-abc123'), 'My spring plan');
    assert.equal(UI.planShortName('tp-abc123'), 'My spring plan');
    assert.equal(UI.planShortName('ride-45'), 'Ride 45 min');
    assert.equal(UI.planDesc('tp-abc123'), 'Your version of Get started.');
    assert.equal(UI.planFacts(list[0]), '2 weeks · 3 rides a week');
    assert.equal(UI.planFacts({ own: true, weeks: 1, perWeek: 1 }), '1 week · 1 ride a week');
    assert.equal(UI.draftFacts(P.draftOf(OWN).weeks), '2 weeks · 5 rides');
    assert.equal(UI.rideSpecMin({ kind: 'mine', id: 'my-hills', min: 10 }), 25);
    use([{ ...OWN, name: '', from: null }]);
    assert.deepEqual([UI.planName('tp-abc123'), UI.planDesc('tp-abc123')], ['Untitled plan', 'Your own plan.']);
  } finally {
    P.setOwnPlanSources();
  }
  const src = read('js/ui/training-plan.js');
  assert.match(src, /dataset: \{ fk: 'plan-new' \}/);
  assert.equal(src.match(/dataset: \{ fk: 'plan-edit' \}/g).length, 3, 'a plan\'s page, the plan you follow, finished');
  assert.match(src, /!mine && h\('button', \{ class: 'icon-btn plan__more'/, 'no Share menu for a plan of yours');
  assert.match(src, /!isOwnPlanId\(p\.id\) && h\('button', \{ class: 'btn btn--ghost', type: 'button', dataset: \{ fk: 'plan-done-share' \}/);
  assert.match(read('js/app.js'), /setOwnPlanSources\(\{ plans: \(\) => ctx\?\.library\?\.get\(\)\?\.rideplans, workouts: \(\) => ctx\?\.settings\?\.training\?\.custom \}\);/);
  assert.match(read('js/ui/share.js'), /pshare\.following', \{ name: planById\(other\)\?\.name \|\| t\(`plan\.\$\{other\}\.name`\) \}/);
  assert.match(read('css/app.css'), /\.tp-week__head \{/);
});

test('copy and release: §9.56 word for word, FR and DE for every key, §7.62, D49, What\'s new 3.3.0', () => {
  const ux = read('docs/UX_SPEC.md');
  const start = ux.indexOf('### 9.56 Your own training plans (3.3)');
  assert.ok(start > 0);
  const deck = ux.slice(start, ux.indexOf('\n### ', start + 10));
  const keys = Object.keys(EN).filter((k) => k.startsWith('tp.'));
  assert.equal(keys.length, 54);
  for (const k of keys) {
    assert.ok(deck.includes(`| \`${k}\` | ${EN[k]} |`), `UX §9.56 has ${k}`);
    assert.equal(typeof FR[k], 'string', `fr ${k}`);
    assert.equal(typeof DE[k], 'string', `de ${k}`);
  }
  assert.match(ux, /\n### 7\.62 Your own training plans \(3\.3, ARCHITECTURE §10 D49\)/);
  assert.match(read('docs/ARCHITECTURE.md'), /\*\*D49 Your own training plans \(3\.3\)\.\*\*/);
  assert.deepEqual(RELEASES[0], { v: '3.3.0', day: '2026-12-08', lines: 2 });
  for (const k of ['rel.r330.1', 'rel.r330.2']) for (const d of [EN, FR, DE]) assert.equal(typeof d[k], 'string', k);
  assert.match(read('js/app.js'), /export const APP_VERSION = '3\.3\.0';/);
  assert.match(read('sw.js'), /const VERSION = '3\.3\.0';/);
  assert.equal(FR['tp.kind.steady'], 'Régulier', 'the words of the French plan sheet');
  assert.equal(FR['tp.kind.easy'], 'Facile');
});

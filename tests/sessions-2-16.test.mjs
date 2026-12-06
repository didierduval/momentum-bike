// 2.16.0 (UX_SPEC §7.47): a session's walk, run or ride outside, and Add part by kind. The outdoor part's rules
// (js/core/combo.js validateOutdoorPart / validatePart: a sport and a time planned, never a My plans WHAT), the
// estimate and the no-bike case, the run definition, which record is the part (an outdoor one), the cursor kept
// across a reload, the runner (Go outside opens #/outdoor; the GPS record saved is the part), the stretches it asks
// for, sharing by link (`{ t: 'o', id: sport, s }`, sessions only), a session entry of My plans without the bike, and
// the kind of a whole workout (exercises.styleOfWorkout) that groups the pickers. Fixtures use the name "Sam".
// Run: npm test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  COMBO_KV, comboNeedsBike, comboStatus, partTag, runDef, sessionStretches, validateCombo, validateOutdoorPart,
  validatePart,
} from '../js/core/combo.js';
import { RIDE_AFTER, styleOfWorkout } from '../js/core/exercises.js';
import { estimateSec, validateStrengthWorkout } from '../js/core/strength.js';
import { strengthWorkoutById } from '../js/core/strength-library.js';
import { libraryWorkout } from '../js/core/workouts.js';
import { beginPart, restoreRun, startRun } from '../js/train/run-cursor.js';
import { Emitter } from '../js/core/emitter.js';
import { createComboRunner, partKind } from '../js/ui/combo-run.js';
import { itemName } from '../js/ui/up-next.js';
import { liveItem, validatePlan } from '../js/core/my-plans.js';
import { validateWeekItem } from '../js/core/settings.js';
import { comboEnvelope, myPlanEnvelope, readEnvelope, sharedCombo, sharedMyPlan } from '../js/core/share-model.js';
import { decodeShare, encodeShare } from '../js/core/share-code.js';
import { activityCount } from '../js/core/activity.js';

const CORE = 'st-core-10';
const YOGA = 'st-yoga-flow';
const run = (min, sport = 'run') => ({ type: 'outdoor', sport, sec: min * 60 });
const ride = (min) => ({ type: 'ride', sec: min * 60 });
const strength = (id = CORE) => ({ type: 'strength', id });
const lookups = (bikeOn = true) => ({
  strength: (id) => strengthWorkoutById(id),
  bike: (id) => libraryWorkout(id, (k) => k),
  bikeOn,
});
const sam = (parts) => validateCombo({ id: 'cm-sam', name: "Sam's mix", parts, createdAt: 1, updatedAt: 1 });
const flush = () => new Promise((r) => setTimeout(r, 0));

// ---- the part ---------------------------------------------------------------------------------------------------------

test('an outdoor part: walk, run or ride and a time planned (5 min to 4 h, by 5 min); never a My plans WHAT', () => {
  assert.deepEqual(validateOutdoorPart(run(30)), { type: 'outdoor', sport: 'run', sec: 1800 });
  assert.deepEqual(validateOutdoorPart({ type: 'outdoor', sport: 'walk', sec: 1234, extra: 1 }),
    { type: 'outdoor', sport: 'walk', sec: 1200 }, 'rounded to 5 min, extra keys dropped');
  assert.equal(validateOutdoorPart({ type: 'outdoor', sport: 'ride', sec: 60 }).sec, 300, 'at least 5 min');
  assert.equal(validateOutdoorPart({ type: 'outdoor', sport: 'ride', sec: 99_999 }).sec, 4 * 3600, 'at most 4 h');
  assert.equal(validateOutdoorPart({ type: 'outdoor', sport: 'swim', sec: 600 }), null);
  assert.equal(validateOutdoorPart({ type: 'outdoor', sport: 'run' }), null);
  assert.equal(validateOutdoorPart(null), null);
  assert.deepEqual(validatePart(run(20, 'walk')), run(20, 'walk'));
  assert.deepEqual(validatePart(strength()), strength());
  assert.equal(validatePart({ type: 'session', id: 'cm-other' }), null, 'no session inside a session');
  assert.equal(validateWeekItem(run(30)), null, 'My plans entries stay as they were');
  const c = validateCombo({ id: 'cm-a', name: 'Sam', parts: [run(20), strength(), { type: 'outdoor', sport: 'x', sec: 60 },
    strength(YOGA)] });
  assert.deepEqual(c.parts, [run(20), strength(), strength(YOGA)]);
});

test('status: the time planned counts in the estimate; outside never needs the bike, a ride still does', () => {
  const core = estimateSec(strengthWorkoutById(CORE));
  const s = comboStatus(sam([run(20), strength()]), lookups());
  assert.equal(s.why, null);
  assert.equal(s.sec, 1200 + core);
  assert.equal(s.parts[0].kind, 'outdoor');
  assert.equal(s.parts[0].workout, null);
  const noBike = comboStatus(sam([run(20, 'walk'), strength()]), lookups(false));
  assert.equal(noBike.why, null, 'a walk and a workout start without the bike');
  assert.equal(comboStatus(sam([run(20), ride(30)]), lookups(false)).why, 'needsBike');
  assert.equal(comboStatus(sam([run(240), run(30)]), lookups()).why, 'tooLong');
  assert.equal(comboNeedsBike(sam([run(20), strength()])), false);
  assert.equal(comboNeedsBike(sam([run(20), ride(10)])), true);
});

test('runDef: an outdoor part keeps its sport and time; the record it takes is an outdoor one', () => {
  const def = runDef(sam([strength(), run(25, 'ride'), ride(5)]), lookups());
  assert.deepEqual(def.parts[1], { kind: 'outdoor', item: run(25, 'ride'), workout: null, sport: 'ride', sec: 1500 });
  const c = beginPart({ ...startRun(def, { now: 10_000 }), index: 1, phase: 'transition' }, { now: 20_000 });
  assert.equal(c.phase, 'part');
  const tag = partTag(c, { kind: 'outdoor', startedAt: 25_000 });
  assert.deepEqual(tag, { id: c.id, index: 1, count: 3, name: "Sam's mix", sid: 'cm-sam' });
  assert.equal(partTag(c, { startedAt: 25_000 }), null, 'a ride on the bike is not the walk');
  assert.equal(partTag(c, { kind: 'strength', startedAt: 25_000 }), null);
  assert.equal(partTag(c, { kind: 'outdoor', startedAt: 1_000 }), null, 'one from before the part');
});

test('the cursor of a session with an outdoor part comes back after a reload', () => {
  const def = runDef(sam([run(20), strength()]), lookups());
  const c = beginPart(startRun(def, { now: 10_000 }), { now: 10_000 });
  const back = restoreRun(structuredClone(c));
  assert.ok(back, 'outdoor is a kind of part');
  assert.equal(back.def.parts[0].kind, 'outdoor');
  assert.equal(back.def.parts[0].sport, 'run');
});

test('stretch at the end: a walk or run outside asks for the legs, as a ride does', () => {
  const ids = sessionStretches(comboStatus(sam([run(30), run(10, 'walk')]), lookups()));
  assert.ok(ids.length > 0);
  assert.ok(ids.every((id) => RIDE_AFTER.includes(id)));
});

// ---- the runner -------------------------------------------------------------------------------------------------------

function rig({ bike = true } = {}) {
  const events = new Emitter();
  const kv = new Map();
  const log = { routes: [], started: [], toasts: [], goals: [] };
  const st = { clock: 100_000 };
  const ctx = {
    events,
    settings: { goals: { ride: { type: 'free', value: null, zone: null } }, activities: { bike }, strength: {} },
    library: { get: () => ({ workouts: [], combos: [], equipment: null }) },
    db: {
      kv: {
        get: async (k, d) => (kv.has(k) ? structuredClone(kv.get(k)) : d),
        set: async (k, v) => { kv.set(k, structuredClone(v)); },
        delete: async (k) => { kv.delete(k); },
      },
      rides: { list: async () => [] },
    },
    setGoal(g) { log.goals.push(g); return true; },
    train: { start: (def) => { log.started.push(def.workout?.id); return true; } },
    router: { go: (h) => log.routes.push(h) },
    activity: () => null,
    ui: { toast: (m) => log.toasts.push(m) },
  };
  ctx.combo = createComboRunner(ctx, { now: () => st.clock });
  return { ctx, kv, log, st, events };
}

test('runner: Core 10, then a run outside — Go outside opens #/outdoor with its sport, the GPS record is the part', async () => {
  const { ctx, kv, log, st, events } = rig({ bike: false });
  assert.equal(ctx.combo.start(sam([strength(), run(20)])), true, 'no bike needed');
  assert.deepEqual(log.started, [CORE]);
  assert.equal(ctx.combo.outdoorPart, null, 'a strength part runs');
  st.clock += 1000;
  const s1 = { id: 's1', kind: 'strength', startedAt: st.clock, summary: { movingSec: 600 } };
  ctx.combo.tag(s1);
  events.emit('ride-saved', { ride: s1, kind: 'strength' });
  assert.equal(ctx.combo.cursor.phase, 'transition');
  // "Go outside"
  st.clock += 60_000;
  assert.equal(ctx.combo.startPart(), true);
  assert.deepEqual(log.routes, ['#/outdoor']);
  assert.deepEqual(log.goals, [], 'no ride goal is set for a run');
  assert.deepEqual(ctx.combo.outdoorPart, { sport: 'run', sec: 1200, n: 2, count: 2, name: 'Run outside 20 min' });
  await flush();
  assert.equal(kv.get(COMBO_KV).def.parts[1].kind, 'outdoor');
  // the rider taps Start a minute later; the saved run is the part
  st.clock += 60_000;
  const o2 = { id: 'o2', kind: 'outdoor', startedAt: st.clock, summary: { movingSec: 1250, kcal: 200 } };
  assert.equal(ctx.combo.tag({ startedAt: st.clock }), null, 'a ride is not this part');
  assert.equal(ctx.combo.tag(o2).index, 1);
  events.emit('ride-saved', { ride: o2, kind: 'outdoor' });
  assert.equal(ctx.combo.cursor.phase, 'done');
  assert.deepEqual(ctx.combo.cursor.results.map((r) => [r.recordId, r.status]), [['s1', 'done'], ['o2', 'done']]);
  assert.equal(ctx.combo.outdoorPart, null);
  assert.equal(activityCount([s1, o2]), 1, 'the session counts once');
});

test('runner: a busy app refuses Go outside; skipping an outdoor part moves on', () => {
  const { ctx, log } = rig();
  ctx.combo.start(sam([run(20, 'walk'), strength()]));
  assert.deepEqual(log.routes, ['#/outdoor'], 'a first outdoor part opens #/outdoor at once');
  ctx.combo.skip();
  assert.equal(ctx.combo.cursor.phase, 'transition');
  assert.equal(ctx.combo.cursor.results[0].status, 'skipped');
  ctx.activity = () => 'ride';
  assert.equal(ctx.combo.startPart(), false);
});

// ---- names and kinds --------------------------------------------------------------------------------------------------

test('names: "Run outside 30 min"; a part says its kind (strength, stretch, yoga, Pilates, bike, outside)', () => {
  assert.equal(itemName(run(30)), 'Run outside 30 min');
  assert.equal(itemName(run(45, 'walk')), 'Walk outside 45 min');
  assert.equal(itemName(run(60, 'ride')), 'Ride outside 60 min');
  const live = (id) => comboStatus(sam([strength(id), strength()]), lookups()).parts[0];
  assert.equal(partKind(live(CORE)), 'strength');
  assert.equal(partKind(live(YOGA)), 'yoga');
  assert.equal(partKind(live('st-pilates-core')), 'pilates');
  assert.equal(partKind(live('st-stretch-ride')), 'stretch');
  assert.equal(partKind(comboStatus(sam([run(10), ride(10)]), lookups()).parts[0]), 'outdoor');
  assert.equal(partKind(comboStatus(sam([run(10), ride(10)]), lookups()).parts[1]), 'bike');
});

test('styleOfWorkout: the kind most of its exercises have; your own workouts too', () => {
  assert.equal(styleOfWorkout(strengthWorkoutById(YOGA)), 'yoga');
  assert.equal(styleOfWorkout(strengthWorkoutById('st-pilates-core')), 'pilates');
  assert.equal(styleOfWorkout(strengthWorkoutById('st-stretch-ride')), 'stretch');
  assert.equal(styleOfWorkout(strengthWorkoutById('st-stretch')), 'stretch');
  assert.equal(styleOfWorkout(strengthWorkoutById(CORE)), 'strength');
  assert.equal(styleOfWorkout(null), 'strength');
  const yoga = strengthWorkoutById(YOGA);
  const mine = validateStrengthWorkout({ ...structuredClone(yoga), id: 'sw-sam-yoga', name: "Sam's yoga", source: 'custom' });
  assert.equal(styleOfWorkout(mine), 'yoga');
});

// ---- sharing and My plans --------------------------------------------------------------------------------------------

test('a session with an outdoor part travels by link as { t: "o", id: sport, s } and comes back the same', async () => {
  const env = comboEnvelope(sam([run(20), strength(YOGA)]), { appVersion: '2.16.0' });
  assert.deepEqual(env.d.e, [{ t: 'o', id: 'run', s: 1200 }, { t: 's', id: YOGA }]);
  const back = readEnvelope(await decodeShare(await encodeShare(env)));
  const got = sharedCombo(back, { library: { workouts: [], combos: [] }, now: 7_000_000, comboUntitled: 'Session' });
  assert.deepEqual(got.combo.parts, [run(20), strength(YOGA)]);
  assert.throws(() => sharedCombo({ ...back, d: { ...back.d, e: [{ t: 'o', id: 'swim', s: 600 }, { t: 's', id: CORE }] } },
    { library: { workouts: [], combos: [] }, now: 1 }), (e) => e.reason === 'invalid', 'an unknown sport is refused');
});

test('a plan carries a session with an outdoor part; a plan entry itself is never outdoor', () => {
  const mix = sam([run(30, 'walk'), strength()]);
  const plan = validatePlan({ id: 'mp-sam', name: 'Sam', entries: [{ id: 'e1', what: { type: 'session', id: 'cm-sam' },
    rule: { start: '2026-12-07', freq: 'day', every: 1 } }] });
  const env = myPlanEnvelope(plan, { session: (id) => (id === 'cm-sam' ? mix : null) });
  assert.deepEqual(env.d.c, [{ n: "Sam's mix", e: [{ t: 'o', id: 'walk', s: 1800 }, { t: 's', id: CORE }] }]);
  const got = sharedMyPlan({ lang: 'en', d: env.d }, { library: { workouts: [], combos: [], plans: [] }, now: 9_000_000 });
  assert.deepEqual(got.sessions[0].parts, [run(30, 'walk'), strength()]);
  const bad = { ...env.d, e: [{ t: 'o', id: 'walk', s: 1800, r: env.d.e[0].r }] };
  let entries = null;
  try {
    entries = sharedMyPlan({ lang: 'en', d: bad }, { library: { workouts: [], combos: [], plans: [] }, now: 9_000_000 })
      .plan.entries;
  } catch (e) {
    assert.equal(e.reason, 'invalid');
  }
  if (entries) assert.equal(entries.length, 0, 'an outdoor plan entry never stands');
  // without the bike, a plan's session of a walk and a workout stays
  const look = { ...lookups(false), session: () => mix };
  assert.ok(liveItem({ type: 'session', id: 'cm-sam' }, look));
  assert.equal(liveItem({ type: 'session', id: 'cm-sam' }, { ...look, session: () => sam([run(10), ride(10)]) }), null);
});

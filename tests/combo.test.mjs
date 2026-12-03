// Sessions (2.4.2; UX_SPEC §7.47, CONTRACT_CHANGES §1.9): the model and its checks (js/core/combo.js), the cursor
// through the runner (js/ui/combo-run.js on js/train/run-cursor.js: next, skip, end, restore), records tagged with
// `combo` and counted once, History's grouping, the goal given back (newest wins), and the no-bike case. Fixtures use
// the name "Sam". Run: npm test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  COMBO_KV, COMBO_LIMITS, comboStatus, duplicateCombo, groupSessions, movePart, newCombo, partTag, putCombo, runDef,
  runTotals, validateCombo, validatePartLink,
} from '../js/core/combo.js';
import { activityCount } from '../js/core/activity.js';
import { validateLibrary } from '../js/core/library.js';
import { estimateSec } from '../js/core/strength.js';
import { strengthWorkoutById } from '../js/core/strength-library.js';
import { libraryWorkout } from '../js/core/workouts.js';
import { beginPart, restoreRun, startRun } from '../js/train/run-cursor.js';
import { Emitter } from '../js/core/emitter.js';
import { createComboRunner } from '../js/ui/combo-run.js';
import { itemDone, itemOfValue, itemValue, liveItem, upNext, validatePlan } from '../js/core/my-plans.js';
import { validateWeekItem } from '../js/core/settings.js';
import { comboEnvelope, myPlanEnvelope, readEnvelope, sharedCombo, sharedMyPlan } from '../js/core/share-model.js';
import { decodeShare, encodeShare } from '../js/core/share-code.js';
import { validateStrengthWorkout } from '../js/core/strength.js';

const CORE = 'st-core-10';
const ride = (min) => ({ type: 'ride', sec: min * 60 });
const strength = (id = CORE) => ({ type: 'strength', id });
const lookups = (bikeOn = true) => ({
  strength: (id) => strengthWorkoutById(id),
  bike: (id) => libraryWorkout(id, (k) => k),
  bikeOn,
});
const sam = (parts, extra = {}) => validateCombo({ id: 'cm-sam', name: "Sam's mix", parts, createdAt: 1, updatedAt: 1,
  ...extra });
const flush = () => new Promise((r) => setTimeout(r, 0));

// ---- the model ------------------------------------------------------------------------------------------------------

test('validateCombo: a cm- id, a clean name, up to 8 valid parts; never throws', () => {
  assert.equal(validateCombo({ id: 'sw-1', parts: [] }), null);
  assert.equal(validateCombo(null), null);
  assert.equal(validateCombo({ get id() { throw new Error('x'); } }), null);
  const c = validateCombo({ id: 'cm-a', name: '  Sam\u0007  morning‮ ', parts: [ride(30), { type: 'x' }, strength(),
    ...Array.from({ length: 10 }, () => ride(10))], extra: 1 });
  assert.equal(c.name, 'Sam morning');
  assert.equal(c.parts.length, COMBO_LIMITS.parts);
  assert.deepEqual(c.parts.slice(0, 2), [{ type: 'ride', sec: 1800 }, { type: 'strength', id: CORE }]);
  assert.equal(Object.hasOwn(c, 'extra'), false);
  assert.deepEqual(Object.keys(c), ['id', 'name', 'parts', 'createdAt', 'updatedAt']);
});

test('the library validates its sessions (cap 20, one per id) and merges them by id', () => {
  const list = Array.from({ length: 25 }, (_, i) => ({ id: `cm-${i}`, name: 'Sam', parts: [ride(20), strength()] }));
  const lib = validateLibrary({ combos: [{ id: 'bad' }, ...list, list[0]] });
  assert.equal(lib.combos.length, 20);
  assert.equal(lib.combos[0].id, 'cm-0');
  assert.deepEqual(lib.combos[0].parts, [{ type: 'ride', sec: 1200 }, { type: 'strength', id: CORE }]);
});

test('newCombo, duplicateCombo, putCombo, movePart', () => {
  const a = newCombo({ now: 1000, name: 'My session', names: ['My session'], taken: ['cm-rs'] });
  assert.match(a.id, /^cm-/);
  assert.equal(a.name, 'My session 2');
  const b = duplicateCombo(sam([ride(30), strength()]), { now: 2000, name: "Sam's mix (copy)", taken: [a.id] });
  assert.equal(b.parts.length, 2);
  assert.notEqual(b.id, 'cm-sam');
  let r = putCombo([a], b);
  assert.equal(r.saved, true);
  assert.deepEqual(r.list.map((x) => x.id), [b.id, a.id]);
  r = putCombo(r.list, { ...a, name: 'Sam' });
  assert.equal(r.list[1].name, 'Sam');
  const full = Array.from({ length: 20 }, (_, i) => ({ id: `cm-${i}`, name: 'x', parts: [] }));
  assert.equal(putCombo(full, b).saved, false);
  assert.deepEqual(movePart([ride(10), strength()], 0, 1), [strength(), { type: 'ride', sec: 600 }]);
  assert.deepEqual(movePart([ride(10), strength()], 0, -1), [{ type: 'ride', sec: 600 }, strength()]);
});

test('comboStatus: the estimate, and why a session cannot start', () => {
  const core = estimateSec(strengthWorkoutById(CORE));
  const ok = comboStatus(sam([ride(30), strength()]), lookups());
  assert.equal(ok.why, null);
  assert.equal(ok.count, 2);
  assert.equal(ok.sec, 1800 + core);
  assert.equal(comboStatus(sam([ride(30)]), lookups()).why, 'tooFew');
  assert.equal(comboStatus(sam([ride(30), strength('sw-gone')]), lookups()).why, 'gone');
  assert.equal(comboStatus(sam([ride(240), ride(240)]), lookups()).why, 'tooLong');
  const bike = comboStatus(sam([{ type: 'bike', id: 'easy-20' }, strength()]), lookups());
  assert.equal(bike.why, null);
  assert.equal(bike.sec, 20 * 60 + core);
});

test('no bike: a session with a bike part says "Needs the bike" and cannot start; strength only can', () => {
  const st = comboStatus(sam([ride(30), strength()]), lookups(false));
  assert.equal(st.why, 'needsBike');
  assert.equal(st.parts[0].blocked, 'needsBike');
  assert.equal(runDef(sam([ride(30), strength()]), lookups(false)), null);
  const two = runDef(sam([strength(), strength('st-stretch-10')]), lookups(false))
    ?? runDef(sam([strength(), strength()]), lookups(false));
  assert.ok(two);
  assert.ok(two.parts.every((p) => p.kind === 'strength' && p.workout));
});

test('runDef: a ride becomes a time goal, a bike workout its goal, a strength part its workout', () => {
  const def = runDef(sam([ride(5), { type: 'bike', id: 'easy-20' }, strength()]), lookups());
  assert.equal(def.id, 'cm-sam');
  assert.equal(def.name, "Sam's mix");
  assert.deepEqual(def.parts[0].goal, { type: 'time', value: 300, zone: null });
  assert.equal(def.parts[1].goal.type, 'workout');
  assert.equal(def.parts[2].workout.id, CORE);
});

// ---- records of a run ------------------------------------------------------------------------------------------------

test('partTag: only the running part, of its kind, started once the part began', () => {
  const def = runDef(sam([ride(5), strength()]), lookups());
  const c0 = startRun(def, { now: 10_000 });
  assert.equal(partTag(c0, { kind: undefined, startedAt: 20_000 }), null, 'phase ready: no part runs');
  const c1 = beginPart(c0, { now: 20_000 });
  assert.deepEqual(partTag(c1, { startedAt: 30_000 }), { id: c1.id, index: 0, count: 2, name: "Sam's mix", sid: 'cm-sam' });
  assert.equal(partTag(c1, { kind: 'strength', startedAt: 30_000 }), null, 'a workout during a bike part');
  assert.equal(partTag(c1, { startedAt: 1_000 }), null, 'a ride from before the part');
  assert.ok(partTag(c1, { startedAt: 16_000 }), '5 s of slack');
  assert.equal(validatePartLink({ id: c1.id, index: 2, count: 2 }), null);
  assert.deepEqual(validatePartLink({ id: c1.id, index: 1, count: 2, name: 'Sam' }), { id: c1.id, index: 1, count: 2,
    name: 'Sam' });
});

test('a session counts once: activityCount, History grouping, totals', () => {
  const link = (index) => ({ id: 'run-abc', index, count: 2, name: "Sam's mix" });
  const records = [
    { id: 's2', kind: 'strength', startedAt: 3000, combo: link(1), summary: { movingSec: 600, kcal: 50 } },
    { id: 'r1', startedAt: 2000, combo: link(0), summary: { movingSec: 1800, kcal: 250, distanceM: 12000 } },
    { id: 'r0', startedAt: 1000, summary: { movingSec: 900 } },
  ];
  assert.equal(activityCount(records), 2);
  const rows = groupSessions(records);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0].combo, { id: 'run-abc', name: "Sam's mix", count: 2 });
  assert.deepEqual(rows[0].records.map((r) => r.id), ['r1', 's2'], 'parts in run order');
  assert.equal(rows[1].id, 'r0');
  assert.deepEqual(groupSessions([records[0]]).map((r) => r.id), ['s2'], 'a lone part is a plain row');
  const tot = runTotals(records, 'run-abc');
  assert.deepEqual([tot.parts, tot.sec, tot.kcal, tot.distanceM], [2, 2400, 300, 12000]);
});

// ---- the runner -------------------------------------------------------------------------------------------------------

function rig({ bike = true, goal = { type: 'time', value: 1200, zone: null } } = {}) {
  const events = new Emitter();
  const kv = new Map();
  const log = { goals: [], routes: [], started: [], toasts: [] };
  const st = { clock: 100_000 };
  const ctx = {
    events,
    settings: { goals: { ride: goal }, activities: { bike }, strength: {} },
    library: { get: () => ({ workouts: [], combos: [], equipment: null }) },
    db: {
      kv: {
        get: async (k, d) => (kv.has(k) ? structuredClone(kv.get(k)) : d),
        set: async (k, v) => { kv.set(k, structuredClone(v)); },
        delete: async (k) => { kv.delete(k); },
      },
      rides: { list: async () => [] },
    },
    setGoal(g) {   // as app.js: the recorder's idle goal and goals.ride, then the 'settings' event
      ctx.settings = { ...ctx.settings, goals: { ...ctx.settings.goals, ride: g } };
      log.goals.push(g);
      events.emit('settings', { patch: { goals: { ride: g } } });
      return true;
    },
    train: { start: (def) => { log.started.push(def.workout?.id); return true; } },
    router: { go: (h) => log.routes.push(h) },
    activity: () => null,
    ui: { toast: (m) => log.toasts.push(m) },
  };
  ctx.combo = createComboRunner(ctx, { now: () => st.clock });
  return { ctx, kv, log, st, events };
}

test('runner: ride 5 min + Core 10 end to end — goal set, parts tagged, next, Session done, goal given back', async () => {
  const { ctx, kv, log, st, events } = rig();
  const combo = sam([ride(5), strength()]);
  assert.equal(ctx.combo.start(combo), true);
  assert.deepEqual(log.goals[0], { type: 'time', value: 300, zone: null });
  assert.deepEqual(log.routes, ['#/ride']);
  assert.equal(ctx.combo.cursor.phase, 'part');
  await flush();
  assert.equal(kv.get(COMBO_KV).phase, 'part');
  // the ride is the bike part; a workout meanwhile is not
  st.clock += 60_000;
  const r1 = { id: 'r1', startedAt: st.clock, summary: { movingSec: 125 } };
  assert.equal(ctx.combo.tag({ kind: 'strength', startedAt: st.clock }), null);
  assert.equal(ctx.combo.tag(r1).index, 0);
  events.emit('ride-saved', { ride: r1, kind: 'ride' });
  assert.equal(ctx.combo.cursor.phase, 'transition');
  assert.equal(ctx.combo.cursor.index, 1);
  assert.deepEqual(ctx.settings.goals.ride, { type: 'time', value: 1200, zone: null }, 'the goal from before is back');
  // Start the next part: the player
  st.clock += 60_000;
  assert.equal(ctx.combo.startPart(), true);
  assert.deepEqual(log.started, [CORE]);
  const s2 = { id: 's2', kind: 'strength', startedAt: st.clock + 1000, summary: { movingSec: 600 } };
  assert.deepEqual(ctx.combo.tag(s2), { id: ctx.combo.cursor.id, index: 1, count: 2, name: "Sam's mix", sid: 'cm-sam' });
  events.emit('ride-saved', { ride: s2, kind: 'strength' });
  assert.equal(ctx.combo.cursor.phase, 'done');
  assert.deepEqual(ctx.combo.cursor.results.map((r) => [r.recordId, r.status]), [['r1', 'done'], ['s2', 'done']]);
  await flush();
  assert.equal(kv.has(COMBO_KV), false, 'nothing left to recover');
  assert.equal(activityCount([r1, s2]), 1);
  ctx.combo.dismiss();
  assert.equal(ctx.combo.cursor, null);
});

test('runner: a goal saved during a bike part (a plan\'s next goal) stays — newest wins', () => {
  const { ctx, events, st } = rig();
  ctx.combo.start(sam([ride(30), strength()]));
  const planGoal = { type: 'time', value: 2700, zone: null };
  ctx.settings = { ...ctx.settings, goals: { ride: planGoal } };   // saveSettings from planRideSaved
  events.emit('settings', { patch: { goals: { ride: planGoal } } });
  const r = { id: 'r1', startedAt: st.clock + 1 };
  ctx.combo.tag(r);
  events.emit('ride-saved', { ride: r });
  assert.deepEqual(ctx.settings.goals.ride, planGoal);
  assert.deepEqual(ctx.combo.cursor.idleGoal, planGoal);
});

test('runner: skip and end; a busy app or a running session refuses Start', async () => {
  const { ctx, kv, log } = rig();
  ctx.combo.start(sam([ride(10), strength(), ride(5)]));
  ctx.combo.skip();
  assert.equal(ctx.combo.cursor.phase, 'transition');
  assert.equal(ctx.combo.cursor.results[0].status, 'skipped');
  assert.deepEqual(ctx.settings.goals.ride, { type: 'time', value: 1200, zone: null }, 'skipping gives the goal back');
  assert.equal(ctx.combo.start(sam([ride(10), strength()])), false, 'one session at a time');
  ctx.combo.end();
  assert.equal(ctx.combo.cursor, null);
  await flush();
  assert.equal(kv.has(COMBO_KV), false);
  assert.ok(log.toasts.length >= 2);
  ctx.activity = () => 'ride';
  assert.equal(ctx.combo.start(sam([ride(10), strength()])), false);
});

test('runner: skipping the last part ends the session', () => {
  const { ctx } = rig();
  ctx.combo.start(sam([strength(), strength()]));
  ctx.combo.skip();
  ctx.combo.skip();
  assert.equal(ctx.combo.cursor.phase, 'done');
  assert.deepEqual(ctx.combo.cursor.results.map((r) => r.status), ['skipped', 'skipped']);
});

test('runner: after a reload the cursor comes back from kv (Continue), and a recovered ride is still the part', async () => {
  const a = rig();
  a.ctx.combo.start(sam([ride(5), strength()]));
  await flush();
  const snap = a.kv.get(COMBO_KV);
  assert.ok(Number.isFinite(snap.partAt));
  assert.deepEqual(restoreRun(snap).partAt, snap.partAt);
  const b = rig();
  b.kv.set(COMBO_KV, snap);
  await b.ctx.combo.load();
  assert.equal(b.ctx.combo.restored, true);
  assert.equal(b.ctx.combo.cursor.id, snap.id);
  assert.equal(b.ctx.combo.cursor.phase, 'part');
  const r = { id: 'r9', startedAt: snap.partAt + 500 };
  assert.equal(b.ctx.combo.tag(r).index, 0);
  // an unusable snapshot is dropped
  const c = rig();
  c.kv.set(COMBO_KV, { kind: 'momentum-combo', v: 9 });
  await c.ctx.combo.load();
  assert.equal(c.ctx.combo.cursor, null);
  await flush();
  assert.equal(c.kv.has(COMBO_KV), false);
});

test('runner without the bike: a bike session does not start, a strength session does', () => {
  const { ctx, log } = rig({ bike: false });
  assert.equal(ctx.combo.start(sam([ride(30), strength()])), false);
  assert.equal(ctx.combo.cursor, null);
  assert.deepEqual(log.goals, []);
  assert.equal(ctx.combo.start(sam([strength(), strength()])), true);
  assert.deepEqual(log.started, [CORE]);
});

// ---- a session in My plans (2.4.3) ----------------------------------------------------------------------------------

test("My plans: a WHAT can be a session (c:<id>), never a session's own part", () => {
  assert.deepEqual(validateWeekItem({ type: 'session', id: 'cm-sam' }), { type: 'session', id: 'cm-sam' });
  assert.equal(itemValue({ type: 'session', id: 'cm-sam' }), 'c:cm-sam');
  assert.deepEqual(itemOfValue('c:cm-sam'), { type: 'session', id: 'cm-sam' });
  assert.deepEqual(validateCombo({ id: 'cm-a', parts: [ride(10), { type: 'session', id: 'cm-b' }, strength()] }).parts,
    [{ type: 'ride', sec: 600 }, strength()]);
  const plan = validatePlan({ id: 'mp-sam', name: 'Sam', entries: [{ id: 'e1', what: { type: 'session', id: 'cm-sam' },
    rule: { start: '2026-12-01', freq: 'day', every: 1 } }] });
  assert.equal(plan.entries.length, 1);
});

test('My plans: a session entry stands while the session does; with a bike part it needs the bike', () => {
  const mix = sam([ride(30), strength()]);
  const look = (bikeOn = true) => ({ ...lookups(bikeOn), session: (id) => (id === 'cm-sam' ? mix : null) });
  const what = { type: 'session', id: 'cm-sam' };
  assert.deepEqual(liveItem(what, look()), { type: 'session', id: 'cm-sam', workout: mix });
  assert.equal(liveItem(what, look(false)), null, 'no bike: a session with a ride drops out');
  assert.equal(liveItem({ type: 'session', id: 'cm-gone' }, look()), null, 'a deleted session drops out');
  const strengthOnly = sam([strength(), strength()]);
  assert.ok(liveItem(what, { ...lookups(false), session: () => strengthOnly }), 'strength only: stays without the bike');
});

test('My plans: a session entry is done when one run has every part saved that day', () => {
  const now = new Date(2026, 11, 3, 18, 0).getTime();
  const at = (h) => new Date(2026, 11, 3, h, 0).getTime();
  const item = { type: 'session', id: 'cm-sam', workout: sam([ride(30), strength()]) };
  const part = (run, index, h, extra = {}) => ({ id: `${run}-${index}`, startedAt: at(h), kind: index ? 'strength' : undefined,
    combo: { id: run, index, count: 2, name: "Sam's mix", sid: 'cm-sam' }, summary: { movingSec: 600 }, ...extra });
  assert.equal(itemDone(item, [part('run-a', 0, 9)], now), false, 'one part of two');
  assert.equal(itemDone(item, [part('run-a', 0, 9), part('run-b', 1, 10)], now), false, 'parts of two runs');
  assert.equal(itemDone(item, [part('run-a', 1, 10), part('run-a', 0, 9)], now), true);
  assert.equal(itemDone(item, [part('run-a', 0, 9, { source: 'sim' }), part('run-a', 1, 10)], now), false, 'demo');
  const other = (r) => ({ ...r, combo: { ...r.combo, sid: 'cm-other' } });
  assert.equal(itemDone(item, [other(part('run-a', 0, 9)), other(part('run-a', 1, 10))], now), false);
  const yesterday = (r) => ({ ...r, startedAt: r.startedAt - 86400000 });
  assert.equal(itemDone(item, [yesterday(part('run-a', 0, 9)), yesterday(part('run-a', 1, 10))], now), false);
});

test("Up next offers today's session; a plan shared with a session entry carries the session (2.4.4)", () => {
  const now = new Date(2026, 11, 3, 8, 0).getTime();
  const mix = sam([ride(30), strength()]);
  const plan = validatePlan({ id: 'mp-sam', name: 'Sam', entries: [
    { id: 'e1', what: { type: 'session', id: 'cm-sam' }, rule: { start: '2026-12-03', freq: 'day', every: 1 } },
    { id: 'e2', what: strength(), rule: { start: '2026-12-03', freq: 'day', every: 1 } }] });
  const look = { ...lookups(), session: (id) => (id === 'cm-sam' ? mix : null) };
  const pick = upNext({ plans: [plan], records: [], now, lookups: look });
  assert.equal(pick.kind, 'today');
  assert.equal(pick.item.type, 'session');
  assert.equal(pick.item.workout.name, "Sam's mix");
  const env = myPlanEnvelope(plan, { strength: () => null, bike: () => null, session: look.session });
  assert.deepEqual(env.d.e.map((e) => e.t), ['c', 's']);
  assert.deepEqual(env.d.c, [{ n: "Sam's mix", e: [{ t: 'r', s: 1800 }, { t: 's', id: CORE }] }]);
  assert.deepEqual(myPlanEnvelope(plan, { session: () => null }).d.e.map((e) => e.t), ['s'], 'a deleted session stays out');
});

// ---- sharing a session (2.4.4) --------------------------------------------------------------------------------------

const ownWorkout = () => validateStrengthWorkout({ ...structuredClone(strengthWorkoutById(CORE)), id: 'sw-sam1',
  name: "Sam's core", source: 'custom' });

test('a session travels by link (kind s): built-ins by id, your own workouts inline, never an id of yours', async () => {
  const own = ownWorkout();
  assert.ok(own);
  const mix = sam([ride(30), strength(), strength('sw-sam1')]);
  const env = comboEnvelope(mix, { strength: (id) => (id === 'sw-sam1' ? own : null), appVersion: '2.4.4' });
  assert.equal(env.k, 's');
  assert.deepEqual(env.d.e, [{ t: 'r', s: 1800 }, { t: 's', id: CORE }, { t: 'w', i: 0 }]);
  assert.equal(env.d.w.length, 1);
  const json = JSON.stringify(env);
  assert.ok(!json.includes('cm-sam') && !json.includes('sw-sam1'), 'no id of yours');
  const back = readEnvelope(await decodeShare(await encodeShare(env)));
  assert.equal(back.kind, 's');
  const lib = { workouts: [], combos: [sam([ride(5), strength()])] };
  const got = sharedCombo(back, { library: lib, now: 5_000_000, comboUntitled: 'Session' });
  assert.equal(got.workouts.length, 1);
  assert.notEqual(got.workouts[0].id, 'sw-sam1');
  assert.equal(got.combo.name, "Sam's mix 2", 'a name unique among yours');
  assert.notEqual(got.combo.id, 'cm-sam');
  assert.deepEqual(got.combo.parts, [{ type: 'ride', sec: 1800 }, strength(), { type: 'strength', id: got.workouts[0].id }]);
});

test('sharing a session: fewer than 2 parts left is refused; a newer built-in needs a newer app', () => {
  assert.throws(() => comboEnvelope(sam([ride(30), strength('sw-gone')])), (e) => e.reason === 'invalid');
  assert.throws(() => comboEnvelope(sam([ride(30)])), (e) => e.reason === 'invalid');
  const env = comboEnvelope(sam([ride(30), strength()]));
  assert.throws(() => readEnvelope({ ...env, d: { ...env.d, e: [{ t: 'r', s: 600 }, { t: 's', id: 'st-future' }] } }),
    (e) => e.reason === 'version');
  assert.throws(() => readEnvelope({ ...env, d: { n: 'Sam', e: [{ t: 'r', s: 600 }] } }), (e) => e.reason === 'invalid');
});

test('a shared plan brings its sessions as new sessions of yours, and its own workouts once', () => {
  const own = ownWorkout();
  const mix = sam([ride(30), strength('sw-sam1')]);
  const plan = validatePlan({ id: 'mp-sam', name: "Sam's week", entries: [
    { id: 'e1', what: { type: 'session', id: 'cm-sam' }, rule: { start: '2026-12-07', freq: 'week', every: 1, days: ['MO'] } },
    { id: 'e2', what: strength('sw-sam1'), rule: { start: '2026-12-09', freq: 'week', every: 1, days: ['WE'] } }] });
  const env = myPlanEnvelope(plan, { strength: (id) => (id === 'sw-sam1' ? own : null),
    session: (id) => (id === 'cm-sam' ? mix : null) });
  assert.equal(env.d.w.length, 1, 'the workout of the session and of the plan travels once');
  const got = sharedMyPlan({ lang: 'en', d: env.d }, { library: { workouts: [], combos: [], plans: [] }, now: 9_000_000 });
  assert.equal(got.sessions.length, 1);
  assert.equal(got.sessions[0].name, "Sam's mix");
  assert.deepEqual(got.plan.entries.map((e) => e.what), [{ type: 'session', id: got.sessions[0].id },
    { type: 'strength', id: got.workouts[0].id }]);
  assert.deepEqual(got.sessions[0].parts[1], { type: 'strength', id: got.workouts[0].id });
});

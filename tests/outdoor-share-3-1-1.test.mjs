// 3.1.1 sharing outdoor workouts (ARCHITECTURE §10 D47, UX_SPEC §7.60): the link of one ('o': a ready-made one by id,
// yours as name, sport and steps; numbers only, never an id), what it adds on the friend's phone (a new id, a unique
// name, never replacing one, at most 30), the privacy guard, and the outdoor workouts inside a shared plan or session
// (the pool `d.y`). Run: node --test tests/outdoor-share-3-1-1.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addSharedOutdoorWorkout, assertPrivate, comboEnvelope, myPlanEnvelope, outdoorEnvelope, readEnvelope, sharedCombo,
  sharedMyPlan, sharedOutdoorWorkout,
} from '../js/core/share-model.js';
import { decodeShare, encodeShare } from '../js/core/share-code.js';
import { readyOutdoorById } from '../js/core/outdoor-workouts.js';

const NOW = Date.UTC(2026, 11, 8, 9);
const mine = Object.freeze({ id: 'myo-mine1', name: 'Hill run', sport: 'run', source: 'custom', steps: [
  { effort: 'easy', sec: 600, m: null, hr: 2, pace: null, kmh: null },
  { effort: 'fast', sec: null, m: 800, hr: null, pace: 300, kmh: null }] });
const refusal = (fn, reason) => assert.throws(fn, (err) => err?.reason === reason, reason);

test('the link of yours: name, sport, steps as numbers; it travels and adds a new one with a unique name', async () => {
  const env = outdoorEnvelope(mine, { appVersion: '3.1.1', lang: 'fr' });
  assert.deepEqual(env, { m: 'momentum', v: 1, k: 'o', a: '3.1.1', l: 'fr', d: { n: 'Hill run', sp: 'run',
    st: [[1, 600, null, 2, null, null], [3, null, 800, null, 300, null]] } });
  assert.ok(!JSON.stringify(env).includes('myo-'), 'never your id');
  const back = readEnvelope(await decodeShare(await encodeShare(env)));
  assert.deepEqual([back.kind, back.lib, back.lang], ['o', null, 'fr']);
  const w = sharedOutdoorWorkout(back, { own: [mine], now: NOW });
  assert.notEqual(w.id, mine.id);
  assert.match(w.id, /^myo-/);
  assert.equal(w.name, 'Hill run 2', 'a name unique among yours');
  assert.deepEqual(w.steps, mine.steps);
  assert.equal(w.source, 'custom');
});

test('a ready-made one travels by id; the friend gets a copy of theirs, in their own words', () => {
  const env = outdoorEnvelope(readyOutdoorById('ow-tempo'));
  assert.deepEqual(env.d, { lib: 'ow-tempo' });
  const read = readEnvelope(env);
  assert.equal(read.lib, 'ow-tempo');
  const w = sharedOutdoorWorkout(read, { own: [], now: NOW, t: (k) => (k === 'ow.ow-tempo.name' ? 'Course tempo 20' : k) });
  assert.deepEqual([w.name, w.sport, w.steps.length], ['Course tempo 20', 'run', 3]);
  refusal(() => readEnvelope({ m: 'momentum', v: 1, k: 'o', l: 'en', d: { lib: 'ow-future' } }), 'version');
  refusal(() => readEnvelope({ m: 'momentum', v: 1, k: 'o', l: 'en', d: { n: 'x', sp: 'run', st: [] } }), 'invalid');
});

test('the guard: only its keys, numbers in the steps, no id of yours; adding never replaces and stops at 30', () => {
  const ok = { m: 'momentum', v: 1, k: 'o', l: 'en', d: { n: 'x', sp: 'run', st: [[1, 60, null, null, null, null]] } };
  assert.doesNotThrow(() => assertPrivate(ok));
  refusal(() => assertPrivate({ ...ok, d: { ...ok.d, id: 'myo-a' } }), 'invalid');
  refusal(() => assertPrivate({ ...ok, d: { ...ok.d, st: [[1, '60', null, null, null, null]] } }), 'invalid');
  refusal(() => assertPrivate({ ...ok, d: { ...ok.d, n: 'myo-secret' } }), 'invalid');
  refusal(() => assertPrivate({ ...ok, d: { lib: 'ow-tempo', n: 'x' } }), 'invalid');
  const w = { ...mine, id: 'myo-new' };
  assert.deepEqual(addSharedOutdoorWorkout([mine], w), { list: [w, mine], added: true });
  assert.equal(addSharedOutdoorWorkout([mine], { ...mine }).added, false, 'the same id: never replaced');
  const full = Array.from({ length: 30 }, (_, i) => ({ ...mine, id: `myo-f${i}` }));
  assert.equal(addSharedOutdoorWorkout(full, w).added, false);
});

test('a shared plan carries its outdoor workouts in `y`: a ready-made one by id, yours inline and added', () => {
  const rule = { start: '2026-12-08', freq: 'weekly', every: 1, days: ['MO'], monthBy: 'date', end: 'never', until: null,
    count: null };
  const plan = { id: 'mp-a', name: 'Outside week', paused: false, createdAt: NOW, updatedAt: NOW, entries: [
    { id: 'e1', what: { type: 'outdoor', id: 'myo-mine1' }, rule },
    { id: 'e2', what: { type: 'outdoor', id: 'ow-walk-run' }, rule: { ...rule, days: ['TH'] } }] };
  const lookup = (id) => (id === mine.id ? mine : readyOutdoorById(id));
  const env = myPlanEnvelope(plan, { outdoor: lookup, appVersion: '3.1.1' });
  assert.deepEqual(env.d.e.map((e) => [e.t, e.i]), [['y', 0], ['y', 1]]);
  assert.deepEqual(env.d.y[1], { lib: 'ow-walk-run' });
  assert.equal(env.d.y[0].n, 'Hill run');
  const made = sharedMyPlan(readEnvelope(env), { library: { outdoor: [mine], plans: [] }, now: NOW });
  assert.equal(made.newOutdoor.length, 1);
  assert.notEqual(made.newOutdoor[0].id, mine.id);
  assert.deepEqual(made.plan.entries.map((e) => e.what), [{ type: 'outdoor', id: made.newOutdoor[0].id },
    { type: 'outdoor', id: 'ow-walk-run' }]);
});

test('a shared session\'s outdoor part keeps its workout (`i` into `y`); one without stays as it was', () => {
  const combo = { id: 'cm-a', name: 'Run and core', parts: [
    { type: 'outdoor', sport: 'run', sec: 1800, wid: 'myo-mine1' }, { type: 'strength', id: 'st-core-10' },
    { type: 'outdoor', sport: 'walk', sec: 600 }] };
  const env = comboEnvelope(combo, { outdoor: (id) => (id === mine.id ? mine : null) });
  assert.deepEqual(env.d.e[0], { t: 'o', id: 'run', s: 1800, i: 0 });
  assert.deepEqual(env.d.e[2], { t: 'o', id: 'walk', s: 600 });
  const made = sharedCombo(readEnvelope(env), { library: { outdoor: [], combos: [] }, now: NOW });
  assert.equal(made.newOutdoor.length, 1);
  assert.equal(made.combo.parts[0].wid, made.newOutdoor[0].id);
  assert.equal(made.combo.parts[2].wid, undefined);
});

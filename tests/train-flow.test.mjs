// 2.0 H5 — a one-part run from start to end (ARCHITECTURE §10 D36, PLAN §3.11, §4.7): js/ui/train-controller.js
// (ctx.train) on a fake engine and fake timers — start (refused while any activity runs), the end of the last step
// saved after the 1.2 s "Workout done", Hold to finish, nothing to save yet, a failed save put back and tried again
// or left paused, discard with Undo, 60 min paused, crash recovery's restore and its sheet and copy — and the Back
// guard of js/ui/back-guard.js (moved from ride-live.js, re-exported there) on a fake window: the guard entry pushed
// only after an activation, Back and Android's close request caught, overlays left alone, the entry taken off when
// the workout ends on the player. 2.4 extends this file with sessions (the real recorder, the goal given back).
// Run: node --test tests/train-flow.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Emitter } from '../js/core/emitter.js';
import { STRENGTH_RULES, StrengthRecorder } from '../js/train/strength-run.js';
import {
  RETRY, TRAIN_RULES, createTrainController, exerciseProgress, openStrengthRecovery, strengthRecoveryText,
  workoutExerciseIds, workoutName,
} from '../js/ui/train-controller.js';
import * as guardMod from '../js/ui/back-guard.js';
import * as rideLive from '../js/ui/views/ride-live.js';
import { STRINGS, t } from '../js/ui/strings.js';

const WORKOUT = Object.freeze({
  id: 'st-core-10', name: null, source: 'library', intensity: 'steady',
  blocks: [{ kind: 'main', format: 'circuit', rounds: 2, roundRestSec: 60,
    items: [{ ex: 'dead-bug', mode: 'time', sec: 40 }, { ex: 'plank', mode: 'time', sec: 40 },
      { ex: 'dead-bug', mode: 'time', sec: 40 }] }],
});

/** The engine's API (js/train/strength-run.js) as the controller uses it, with knobs for the test. */
class FakeEngine extends Emitter {
  constructor() {
    super();
    this.state = 'idle';
    this.phase = null;
    this.doneSets = 0;
    this.calls = [];
    this.loadOk = true;
    this.workout = null;
  }
  #set(state, extra = {}) {
    const prev = this.state;
    this.state = state;
    this.emit('state', { state, prev, ...extra });
  }
  load(workout, opts) {
    this.calls.push(['load', opts]);
    if (!this.loadOk || (this.state !== 'idle' && this.state !== 'finished')) return false;
    this.workout = workout;
    return true;
  }
  start() {
    this.calls.push(['start']);
    this.phase = 'prep';
    this.#set('running');
  }
  pause() { this.#set('paused', { reason: 'manual' }); }
  resume() {
    this.calls.push(['resume']);
    this.#set('running', { prev: 'paused', reason: 'manual' });
  }
  finish(opts = {}) {
    this.calls.push(['finish', opts]);
    if (!this.doneSets) return null;
    this.phase = null;
    this.#set('finished', { reason: 'finish' });
    return { record: { id: 's1000', kind: 'strength', startedAt: 1_000, strength: { sets: [] },
      autoFinished: opts.autoFinished === true }, streams: null };
  }
  discard() {
    this.calls.push(['discard']);
    this.phase = null;
    this.#set('idle', { reason: 'discard' });
  }
  snapshot() {
    return this.state === 'running' || this.state === 'paused'
      ? { kind: 'momentum-strength', v: 1, startedAt: 1_000, savedAt: 1_000, workout: this.workout, steps: [],
        index: 0, phase: this.phase }
      : null;
  }
  loadSnapshot(snap) {
    this.calls.push(['loadSnapshot', snap?.startedAt]);
    this.workout = snap.workout;
    this.phase = snap.phase ?? 'rest';
    this.#set('paused', { reason: 'restore' });
    return true;
  }
  stats() { return { state: this.state, phase: this.phase, doneSets: this.doneSets }; }
  complete() {
    this.phase = 'complete';
    this.emit('complete', { at: 0 });
  }
}

function fakeTimers() {
  let seq = 0;
  const queue = new Map();
  return {
    setTimeout(fn, ms) {
      seq += 1;
      queue.set(seq, { fn, ms });
      return seq;
    },
    clearTimeout(id) { queue.delete(id); },
    get pending() { return [...queue.values()].map((x) => x.ms); },
    run() {
      const due = [...queue.values()];
      queue.clear();
      for (const { fn } of due) fn();
    },
  };
}

/** ctx and deps as app.js builds them, recorded. */
function rig({ persist = null, otherActivity = null } = {}) {
  const engine = new FakeEngine();
  const timers = fakeTimers();
  const out = { engine, timers, gone: [], toasts: [], persisted: [], cleared: 0, prepared: 0, unlocked: 0 };
  const ctx = {
    strength: engine,
    settings: { strength: { prepSec: 10, autoNext: true, repSets: 'tap' }, display: { fullscreen: false } },
    library: { get: () => ({ equipment: { kinds: ['band'], props: ['door'] } }) },
    router: { go: (hash, opts) => out.gone.push([hash, opts ?? null]) },
    ui: { toast: (msg, opts) => out.toasts.push({ msg, opts: opts ?? null }) },
    feedback: { unlock: () => { out.unlocked += 1; } },
    activity: () => (otherActivity ?? (['running', 'paused'].includes(engine.state) ? 'strength' : null)),
  };
  out.ctx = ctx;
  out.train = createTrainController(ctx, {
    persist: persist ? (result, opts) => persist(result, opts, out) : async (result, opts) => {
      out.persisted.push({ result, opts });
      return result.record.id;
    },
    now: () => 1_000,
    snapshot: () => {
      const s = engine.snapshot();
      return s ? { ...s, cues: { v: 1 } } : null;
    },
    restore: (snap) => engine.loadSnapshot(snap),
    clearSnapshot: async () => { out.cleared += 1; },
    records: () => [],
    prepare: () => { out.prepared += 1; },
    timers,
  });
  return out;
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

// ---- pure helpers ---------------------------------------------------------------------------------------------------

test('workoutName, workoutExerciseIds, exerciseProgress ("exercise 3 of 5")', () => {
  assert.equal(workoutName({ id: 'sw-abc', name: '  Towel day ' }), 'Towel day', 'an own workout\'s typed name');
  assert.equal(workoutName({ id: 'st-core-10', name: null }), STRINGS['sw.st-core-10.name'] ?? 'Workout',
    'a library workout by its key (F1), else "Workout"');
  assert.equal(workoutName(null), 'Workout');
  assert.equal(workoutName({ id: 'st-not-there' }), 'Workout');
  assert.deepEqual(workoutExerciseIds(WORKOUT), ['dead-bug', 'plank']);
  assert.deepEqual(workoutExerciseIds({ blocks: [{ items: [{ ex: '' }, null, { ex: 'squat' }] }, null] }), ['squat']);
  assert.deepEqual(workoutExerciseIds(null), []);
  const w = (ex, block = 0) => ({ kind: 'work', ex, block });
  const r = { kind: 'rest' };
  // a circuit of 2 rounds of 3 (block 0) and a cool-down (block 1)
  const steps = [{ kind: 'prep' }, w('a'), r, w('b'), r, w('c'), r, w('a'), r, w('b'), r, w('c'), r, w('s', 1)];
  assert.deepEqual(exerciseProgress(steps, 0), { n: 1, count: 4 }, 'get ready: the first exercise is next');
  assert.deepEqual(exerciseProgress(steps, 3), { n: 2, count: 4 });
  assert.deepEqual(exerciseProgress(steps, 4), { n: 3, count: 4 }, 'a rest: the next exercise');
  assert.deepEqual(exerciseProgress(steps, 9), { n: 2, count: 4 }, 'round 2: the same exercises again');
  assert.deepEqual(exerciseProgress(steps, 13), { n: 4, count: 4 });
  assert.deepEqual(exerciseProgress(steps, 99), { n: 4, count: 4 }, 'done: the last');
  assert.deepEqual(exerciseProgress(null, 0), { n: 0, count: 0 });
});

test('check fix: exerciseProgress numbers the exercises as the player does — the engine\'s exNo when its steps carry it', () => {
  const w = (ex, exNo, extra = {}) => ({ kind: 'work', ex, block: 0, round: 1, exNo, ...extra });
  const r = { kind: 'rest' };
  // one round of dead bug · plank · dead bug again (an own workout may repeat an exercise): three exercises, as the
  // player's "Exercise 3 of 3" says (js/train/strength-run.js numbers the items of a round)
  const steps = [{ kind: 'prep' }, w('dead-bug', 1), r, w('plank', 2), r, w('dead-bug', 3)];
  assert.deepEqual(exerciseProgress(steps, 0), { n: 1, count: 3 }, 'get ready: the first exercise is next');
  assert.deepEqual(exerciseProgress(steps, 3), { n: 2, count: 3 });
  assert.deepEqual(exerciseProgress(steps, 4), { n: 3, count: 3 }, 'a rest: the next exercise, the repeated one');
  assert.deepEqual(exerciseProgress(steps, 6), { n: 3, count: 3 }, 'done ("Workout done"): the last');
  // a circuit of 2 rounds: each round numbers its exercises again
  const circuit = [{ kind: 'prep' }, w('a', 1), r, w('b', 2), r, w('a', 1, { round: 2 }), r, w('b', 2, { round: 2 })];
  assert.deepEqual(exerciseProgress(circuit, 5), { n: 1, count: 2 });
  // steps without exNo (the S0 stub's, an unknown engine's): the distinct exercises, as before
  const bare = steps.map(({ exNo, ...s }) => { void exNo; return s; });
  assert.deepEqual(exerciseProgress(bare, 4), { n: 1, count: 2 });
  assert.deepEqual(exerciseProgress([w('a', 1), { kind: 'work', ex: 'b', block: 0 }], 0), { n: 1, count: 2 },
    'one step without exNo: the old rule for all');
});

test('strengthRecoveryText: "Unfinished workout from …" and no Resume after 6 h', () => {
  const now = new Date(2026, 10, 27, 18, 30).getTime();
  const startedAt = new Date(2026, 10, 27, 18, 12).getTime();
  const snap = { kind: 'momentum-strength', v: 1, startedAt, savedAt: now - 60_000, clockSec: 250,
    workout: { id: 'sw-x', name: 'Upper body 20' }, index: 3,
    steps: [{ kind: 'work', ex: 'a' }, { kind: 'rest' }, { kind: 'work', ex: 'b' }, { kind: 'rest' }, { kind: 'work', ex: 'c' }] };
  const { body, stale } = strengthRecoveryText(snap, { now });
  assert.equal(stale, false);
  assert.match(body, /^Unfinished workout from today, .+ — Upper body 20 · exercise 3 of 3 · 4:10\.$/);
  assert.equal(strengthRecoveryText({ ...snap, savedAt: now - TRAIN_RULES.recoveryStaleMs - 1 }, { now }).stale, true);
  assert.equal(strengthRecoveryText({ ...snap, savedAt: undefined, startedAt: now - 7 * 3_600_000 }, { now }).stale, true,
    'no savedAt: the start decides');
  const bare = strengthRecoveryText({}, { now });
  assert.equal(bare.stale, true);
  assert.doesNotMatch(bare.body, /undefined|NaN|\{|\}/);
  assert.equal(t('run.recover.body', { day: 'today', clock: '18:12', name: 'Core 10', n: 1, count: 5, time: '0:40' }),
    'Unfinished workout from today, 18:12 — Core 10 · exercise 1 of 5 · 0:40.');
});

/** A minimal ctx.dom / ctx.ui for the sheet: elements as plain objects, buttons clickable. */
function fakeDom() {
  const made = { sheets: [], confirms: [], answer: true };
  const h = (tag, props = {}, ...kids) => ({ tag, props: props ?? {}, kids: kids.flat().filter((k) => k !== null && k !== false && k !== undefined) });
  const dom = { h, icon: (name) => ({ tag: 'svg', icon: name }) };
  const ui = {
    sheet: (content, opts) => {
      made.sheets.push({ content, opts, closed: null });
      return (why) => { made.sheets.at(-1).closed = why ?? true; };
    },
    confirm: async (opts) => {
      made.confirms.push(opts);
      return made.answer;
    },
  };
  return { made, ctx: { dom, ui } };
}
const label = (btn) => btn.kids.find((k) => typeof k === 'string');
const click = (btn) => btn.props.onClick();

test('the recovery sheet: Resume workout · Save workout · Discard (confirmed); not after 6 h; not dismissible', async () => {
  const now = Date.now();
  const snap = { startedAt: now - 60_000, savedAt: now - 5_000, workout: { name: 'Legs' }, steps: [] };
  const a = fakeDom();
  const resumed = openStrengthRecovery(a.ctx, snap, { now });
  const sheet = a.made.sheets[0];
  assert.equal(sheet.opts.title, 'Pick up where you left off?');
  assert.equal(sheet.opts.dismissible, false);
  assert.deepEqual(sheet.opts.actions.filter(Boolean).map(label), ['Resume workout', 'Save workout', 'Discard']);
  assert.equal(sheet.opts.initialFocus, sheet.opts.actions[0]);
  click(sheet.opts.actions[0]);
  assert.equal(await resumed, 'resume');
  assert.equal(sheet.closed, 'done');

  const b = fakeDom();
  const old = openStrengthRecovery(b.ctx, { ...snap, savedAt: now - 7 * 3_600_000 }, { now });
  const stale = b.made.sheets[0].opts;
  assert.equal(stale.actions[0], false, 'no Resume after 6 h');
  assert.match(String(stale.actions[1].props.class), /btn--primary/, 'Save is the main button then');
  b.made.answer = false;
  await click(stale.actions[2]);
  assert.equal(b.made.confirms[0].title, "Discard this workout? It can't be undone.");
  assert.equal(b.made.confirms[0].danger, true);
  b.made.answer = true;
  await click(stale.actions[2]);
  assert.equal(await old, 'discard');
});

// ---- the controller ---------------------------------------------------------------------------------------------

test('start: inside the Start tap — the engine loaded with My equipment, the settings and "Last time"; #/train', () => {
  const r = rig();
  assert.equal(r.train.active, false);
  assert.equal(r.train.start({ workout: WORKOUT, from: 'workout' }), true);
  assert.equal(r.unlocked, 1, 'audio unlocked in the tap');
  assert.equal(r.prepared, 1, 'app.js prepares the cues and the clock first');
  const [, opts] = r.engine.calls.find(([c]) => c === 'load');
  assert.deepEqual(opts.equipment, { kinds: ['band'], props: ['door'] });
  assert.deepEqual(opts.defaults, { prepSec: 10, autoNext: true, repSets: 'tap' });
  assert.equal(typeof opts.prev, 'object');
  assert.deepEqual(r.engine.calls.map(([c]) => c), ['load', 'start']);
  assert.deepEqual(r.gone, [['#/train', null]]);
  assert.equal(r.train.active, true);
  assert.equal(r.train.count, 1);
  assert.equal(r.train.part.kind, 'strength');
  assert.equal(r.train.part.workout, WORKOUT);
  assert.match(r.train.run.id, /^run-/);
  assert.equal(r.train.armedBike, false);
  assert.equal(r.train.start({ workout: WORKOUT }), false, 'one workout at a time');
});

test('start is refused while another activity runs, without a workout, or when the engine will not load it', () => {
  const riding = rig({ otherActivity: 'ride' });
  assert.equal(riding.train.start({ workout: WORKOUT }), false, 'no workout takes over a ride');
  assert.deepEqual(riding.engine.calls, []);
  const r = rig();
  assert.equal(r.train.start({}), false);
  assert.equal(r.train.start(null), false);
  r.engine.loadOk = false;
  assert.equal(r.train.start({ workout: WORKOUT }), false);
  assert.equal(r.train.active, false);
  assert.deepEqual(r.gone, []);
});

test('the end of the last step: "Workout done" for 1.2 s, then saved once; a step back in between cancels it', async () => {
  const r = rig();
  r.train.start({ workout: WORKOUT });
  r.engine.doneSets = 8;
  r.engine.complete();
  assert.deepEqual(r.timers.pending, [TRAIN_RULES.doneHoldMs]);
  assert.equal(r.persisted.length, 0, 'nothing saved while "Workout done" shows');
  r.timers.run();
  await flush();
  assert.equal(r.persisted.length, 1);
  assert.equal(r.persisted[0].opts.autoFinished, false);
  assert.equal(r.persisted[0].opts.snapshot.phase, 'complete', 'the snapshot from just before finish()');
  assert.deepEqual(r.persisted[0].opts.snapshot.cues, { v: 1 });
  assert.equal(r.train.active, false);
  assert.equal(r.train.phase, 'done');
  // Back during "Workout done": the engine left 'complete', so the timer does nothing
  const b = rig();
  b.train.start({ workout: WORKOUT });
  b.engine.doneSets = 8;
  b.engine.complete();
  b.engine.phase = 'work';
  b.timers.run();
  await flush();
  assert.equal(b.persisted.length, 0);
  assert.equal(b.train.active, true);
});

test('4.17.1: every set skipped: "Workout done" has nothing to save and no button that ends it, so it goes by itself', async () => {
  const r = rig();
  r.train.start({ workout: WORKOUT });
  r.engine.complete();
  r.timers.run();
  await flush();
  assert.equal(r.persisted.length, 0);
  assert.equal(r.train.active, false);
  assert.ok(r.engine.calls.some(([name]) => name === 'discard'));
});

test('Hold to finish: one save however often it is asked; nothing done yet → null and the workout goes on', async () => {
  const r = rig();
  r.train.start({ workout: WORKOUT });
  assert.equal(await r.train.finish(), null, 'no set done: "Nothing to save yet"');
  assert.equal(r.engine.state, 'running');
  assert.equal(r.train.active, true);
  assert.equal(r.persisted.length, 0);
  r.engine.doneSets = 3;
  const [a, b] = [r.train.finish(), r.train.finish()];
  assert.equal(a, b, 'the save in flight');
  assert.equal(r.train.saving, true);
  assert.equal(await a, 's1000');
  assert.equal(r.persisted.length, 1);
  assert.equal(r.train.saving, false);
  assert.equal(await r.train.finish(), null, 'nothing live any more');
});

test('a failed save: put back paused and tried again (RETRY), or left paused (Not now), or kept for the next launch', async () => {
  const retry = rig({
    persist: async (result, opts, out) => {
      out.persisted.push(opts);
      if (out.persisted.length === 1) {
        out.engine.loadSnapshot(opts.snapshot);   // what app.js persistStrength does on a failed write
        return RETRY;
      }
      return result.record.id;
    },
  });
  retry.train.start({ workout: WORKOUT });
  retry.engine.doneSets = 2;
  assert.equal(await retry.train.finish(), 's1000');
  assert.equal(retry.persisted.length, 2);
  assert.equal(retry.engine.calls.filter(([c]) => c === 'finish').length, 2);
  assert.equal(retry.train.active, false);

  const later = rig({ persist: async (result, opts, out) => (out.engine.loadSnapshot(opts.snapshot), null) });
  later.train.start({ workout: WORKOUT });
  later.engine.doneSets = 2;
  assert.equal(await later.train.finish(), null);
  assert.equal(later.engine.state, 'paused', 'Not now: the workout is back on the player');
  assert.equal(later.train.active, true);

  const lost = rig({ persist: async () => null });
  lost.train.start({ workout: WORKOUT });
  lost.engine.doneSets = 2;
  assert.equal(await lost.train.finish(), null);
  assert.equal(lost.train.active, false, 'not saved and not back: the run ends (kv activeStrength keeps it)');
  assert.equal(lost.cleared, 0, 'the snapshot is not cleared');
});

test('discard: kv activeStrength cleared, #/workouts, "Workout discarded" with Undo — back, paused, on the player', async () => {
  const r = rig();
  r.train.start({ workout: WORKOUT });
  r.engine.phase = 'rest';
  assert.equal(await r.train.discard(), true);
  assert.deepEqual(r.engine.calls.map(([c]) => c), ['load', 'start', 'discard']);
  assert.equal(r.cleared, 1);
  assert.deepEqual(r.gone.at(-1), ['#/workouts', { replace: true }]);
  assert.equal(r.train.active, false);
  const toast = r.toasts.at(-1);
  assert.equal(toast.msg, 'Workout discarded');
  assert.equal(toast.opts.action.label, 'Undo');
  toast.opts.action.onClick();
  assert.equal(r.engine.state, 'paused');
  assert.deepEqual(r.engine.calls.at(-1), ['loadSnapshot', 1_000]);
  assert.deepEqual(r.gone.at(-1), ['#/train', null]);
  assert.equal(r.train.active, true);
  r.engine.pause();
  toast.opts.action.onClick();
  assert.equal(r.engine.calls.filter(([c]) => c === 'loadSnapshot').length, 1, 'one Undo');
  assert.equal(await rig().train.discard(), false, 'nothing to discard');
  const today = rig();   // 4.0: started on the Today page
  today.train.start({ workout: WORKOUT, from: '#/today' });
  assert.equal(await today.train.discard(), true);
  assert.deepEqual(today.gone.at(-1), ['#/today', { replace: true }]);
});

test('60 min paused: saved on its own — or, without a done set, discarded with a word (no Undo); 10 min: nothing', async () => {
  const r = rig();
  r.train.start({ workout: WORKOUT });
  r.engine.pause();
  r.engine.emit('long-pause', { sec: STRENGTH_RULES.stillThereSec });
  await flush();
  assert.equal(r.engine.state, 'paused', '"Still there?" is the player\'s');
  r.engine.doneSets = 4;
  r.engine.emit('long-pause', { sec: STRENGTH_RULES.autoFinishPausedSec });
  await flush();
  assert.equal(r.persisted.length, 1);
  assert.equal(r.persisted[0].opts.autoFinished, true);
  assert.equal(r.persisted[0].result.record.autoFinished, true);

  const empty = rig();
  empty.train.start({ workout: WORKOUT });
  empty.engine.pause();
  empty.engine.emit('long-pause', { sec: STRENGTH_RULES.autoFinishPausedSec });
  await flush();
  assert.equal(empty.persisted.length, 0);
  assert.equal(empty.engine.state, 'idle');
  assert.equal(empty.cleared, 1);
  assert.deepEqual(empty.toasts.at(-1), { msg: t('run.autoFinish.nothing'), opts: {} });
});

test('restore (crash recovery\'s Resume): paused on the player, the run from the snapshot\'s start; refused while live', () => {
  const r = rig();
  const snap = { kind: 'momentum-strength', v: 1, startedAt: 777, workout: WORKOUT, steps: [], phase: 'rest' };
  assert.equal(r.train.restore(snap), true);
  assert.equal(r.engine.state, 'paused');
  assert.equal(r.train.active, true);
  assert.equal(r.train.run.startedAt, 777);
  assert.deepEqual(r.gone, [['#/train', null]]);
  assert.equal(r.train.restore(snap), false, 'one at a time');
  assert.equal(r.train.restore(null), false);
  const failing = rig();
  failing.engine.loadSnapshot = () => false;
  assert.equal(failing.train.restore(snap), false);
  assert.equal(failing.train.active, false);
  assert.equal(rig({ otherActivity: 'ride' }).train.restore(snap), false, 'never over a ride');
});

test('the engine discarded behind the controller\'s back ends the run; end() forgets only a run that stopped', () => {
  const r = rig();
  r.train.start({ workout: WORKOUT });
  r.train.end();
  assert.equal(r.train.active, true, 'a live workout ends only through finish() or discard()');
  r.engine.discard();
  assert.equal(r.train.active, false);
  for (const m of ['beginPart', 'nextPart', 'skipPart', 'partSaved']) assert.equal(typeof r.train[m], 'function', `2.4: ${m}`);
});

test('full screen: asked for in the Start tap when the setting is on, left again at the end', async () => {
  const doc = { fullscreenElement: null, fullscreenEnabled: true, asked: 0, left: 0 };
  doc.documentElement = { requestFullscreen() { doc.asked += 1; doc.fullscreenElement = this; return Promise.resolve(); } };
  doc.exitFullscreen = () => { doc.left += 1; doc.fullscreenElement = null; return Promise.resolve(); };
  const had = Object.getOwnPropertyDescriptor(globalThis, 'document');
  globalThis.document = doc;
  try {
    const r = rig();
    r.ctx.settings.display.fullscreen = true;
    r.train.start({ workout: WORKOUT });
    assert.equal(doc.asked, 1);
    r.engine.doneSets = 1;
    await r.train.finish();
    assert.equal(doc.left, 1);
    const off = rig();
    off.train.start({ workout: WORKOUT });
    assert.equal(doc.asked, 1, 'setting off: not asked');
  } finally {
    if (had) Object.defineProperty(globalThis, 'document', had);
    else delete globalThis.document;
  }
});

test('check fix: start gives the engine the rider\'s profile (a strap\'s live zone, the engine\'s own summary)', () => {
  const r = rig();
  r.ctx.settings.profile = { weightKg: 80, maxHr: 180, restHr: 55, hrZoneMethod: 'max' };
  assert.equal(r.train.start({ workout: WORKOUT }), true);
  const [, opts] = r.engine.calls.find(([c]) => c === 'load');
  assert.deepEqual(opts.profile, { weightKg: 80, maxHr: 180, restHr: 55, hrZoneMethod: 'max' });
  assert.notEqual(opts.profile, r.ctx.settings.profile, 'a copy: the engine never holds the settings object');
  const none = rig();
  none.train.start({ workout: WORKOUT });
  assert.equal(none.engine.calls.find(([c]) => c === 'load')[1].profile, null, 'no profile: null');
});

test('check fix: a workout put back on its "Workout done" and resumed is saved 1.2 s later, once', async () => {
  // crash recovery's Resume of a workout that ended while the screen was off, or the app closed on "Workout done"
  const r = rig();
  r.engine.doneSets = 5;
  const snap = { kind: 'momentum-strength', v: 1, startedAt: 777, workout: WORKOUT, steps: [], phase: 'complete' };
  assert.equal(r.train.restore(snap), true);
  assert.deepEqual(r.timers.pending, [], 'paused on "Workout done": nothing yet (Hold to finish, or Resume)');
  r.engine.resume();
  assert.deepEqual(r.timers.pending, [TRAIN_RULES.doneHoldMs], 'resumed with nothing left to play: saved as at the end');
  r.engine.pause();
  r.engine.resume();
  assert.deepEqual(r.timers.pending, [TRAIN_RULES.doneHoldMs], 'one timer however often it is resumed');
  r.timers.run();
  await flush();
  assert.equal(r.persisted.length, 1);
  assert.equal(r.train.active, false);
  // put back on "Workout done" by a failed save (Not now), then resumed: saved again
  let fails = 1;
  const c = rig({
    persist: async (result, opts, out) => {
      out.persisted.push(opts);
      if (fails > 0) {
        fails -= 1;
        out.engine.loadSnapshot(opts.snapshot);   // app.js: back on the player, paused
        return null;
      }
      return result.record.id;
    },
  });
  c.train.start({ workout: WORKOUT });
  c.engine.doneSets = 3;
  c.engine.complete();
  c.timers.run();
  await flush();
  assert.deepEqual([c.engine.state, c.engine.phase, c.persisted.length], ['paused', 'complete', 1]);
  c.engine.resume();
  c.timers.run();
  await flush();
  assert.equal(c.persisted.length, 2);
  assert.equal(c.train.active, false);
  // resumed in any other phase: the workout plays on
  const b = rig();
  b.train.start({ workout: WORKOUT });
  b.engine.phase = 'rest';
  b.engine.pause();
  b.engine.resume();
  assert.deepEqual(b.timers.pending, []);
  assert.equal(b.persisted.length, 0);
});

// ---- the same on the real engine (js/train/strength-run.js, F3; skipped while it is the S0 stub) ------------------

const timedItem = (ex, restSec = 5) => ({ ex, mode: 'time', reps: null, sec: 10, sets: 1, restSec, load: null, perSide: false });
const ONE_SET = Object.freeze({ id: 'sw-onetest', name: 'One', note: '', lang: 'en', source: 'custom', intensity: 'steady',
  blocks: [{ kind: 'main', format: 'sets', rounds: 1, roundRestSec: 0, items: [timedItem('plank', 0)] }], exercises: [] });
const REPEAT = Object.freeze({ ...ONE_SET, id: 'sw-repeattest',
  blocks: [{ kind: 'main', format: 'circuit', rounds: 2, roundRestSec: 10,
    items: [timedItem('plank'), timedItem('dead-bug'), timedItem('plank')] }] });
const REAL_DEFAULTS = { prepSec: 0, autoNext: true, repSets: 'tap' };
const realEngine = (() => {
  try {
    return new StrengthRecorder({ now: () => 0 }).load(ONE_SET, { defaults: REAL_DEFAULTS }) === true;
  } catch {
    return false;
  }
})();
const REAL = { skip: realEngine ? false : 'js/train/strength-run.js is still the S0 stub (F3 merges before H5)' };
/** ctx.train on a real engine, as app.js builds it (the engine's own snapshot, a recording persist). */
function realRig(engine, { now, settings = {} } = {}) {
  const timers = fakeTimers();
  const saved = [];
  const ctx = {
    strength: engine, settings: { strength: { ...REAL_DEFAULTS }, display: {}, ...settings },
    router: { go() {} }, ui: { toast() {} },
    activity: () => (['running', 'paused'].includes(engine.state) ? 'strength' : null),
  };
  const train = createTrainController(ctx, { now, timers, snapshot: () => engine.snapshot(),
    persist: async (result) => { saved.push(result.record); return result.record.id; } });
  return { train, timers, saved };
}

test('check fix, real engine: a workout snapshotted on "Workout done", restored and resumed is saved', REAL, async () => {
  let now = 1_000_000;
  const first = new StrengthRecorder({ now: () => now });
  assert.equal(first.load(ONE_SET, { defaults: REAL_DEFAULTS }), true);
  first.start();
  for (let i = 0; i < 400 && first.stats().phase !== 'complete'; i += 1) {
    now += 250;
    first.tick(now);
  }
  assert.equal(first.stats().phase, 'complete');
  const snap = first.snapshot();   // the app closed before the 1.2 s save
  now += 60_000;
  const engine = new StrengthRecorder({ now: () => now });
  const r = realRig(engine, { now: () => now });
  assert.equal(r.train.restore(snap), true);
  assert.equal(engine.state, 'paused');
  assert.equal(engine.resume(), true);
  assert.equal(engine.stats().phase, 'complete', 'running on "Workout done"; the engine refuses a pause there');
  assert.equal(engine.pause(), false);
  assert.deepEqual(r.timers.pending, [TRAIN_RULES.doneHoldMs], 'without the fix nothing would ever save it');
  r.timers.run();
  await flush();
  assert.equal(r.saved.length, 1);
  assert.equal(r.saved[0].startedAt, snap.startedAt);
  assert.equal(r.train.active, false);
});

test('check fix, real engine: the rider\'s profile reaches the engine — a strap\'s live zone, kept in the snapshot', REAL, () => {
  let now = 2_000_000;
  const engine = new StrengthRecorder({ now: () => now });
  const profile = { weightKg: 80, birthYear: 1975, sex: 'male', maxHr: 180, restHr: 55, hrZoneMethod: 'max' };
  const r = realRig(engine, { now: () => now, settings: { profile } });
  assert.equal(r.train.start({ workout: ONE_SET }), true);
  engine.ingestHr(150, now);
  now += 250;
  engine.tick(now);
  const hr = engine.stats().hr;
  assert.equal(hr?.bpm, 150);
  assert.ok(Number.isInteger(hr?.zone) && hr.zone > 0, `a zone for 150 bpm with a max of 180: ${JSON.stringify(hr)}`);
  assert.equal(engine.snapshot().profile?.maxHr, 180, 'kv activeStrength keeps it for a crash-recovery Save');
});

test('check fix, real engine: the recovery text\'s "exercise n of count" is the player\'s (stats().exNo / exCount)', REAL, () => {
  let now = 3_000_000;
  const engine = new StrengthRecorder({ now: () => now });
  assert.equal(engine.load(REPEAT, { defaults: REAL_DEFAULTS }), true);
  engine.start();
  let checked = 0;
  for (let i = 0; i < 1200 && engine.stats().phase !== 'complete'; i += 1) {
    now += 250;
    engine.tick(now);
    const st = engine.stats();
    const snap = engine.snapshot();
    const p = exerciseProgress(snap.steps, snap.index);
    assert.equal(p.count, st.exCount, 'the same count');
    if (st.exNo !== null) {
      assert.equal(p.n, st.exNo, `the same number at step ${snap.index} (${st.phase})`);
      checked += 1;
    }
  }
  assert.equal(engine.stats().exCount, 3, 'plank · dead bug · plank: three exercises a round');
  assert.ok(checked > 100);
});

// ---- the Back guard (js/ui/back-guard.js) ------------------------------------------------------------------------

test('back-guard.js holds the helpers ride-live.js used to; ride-live re-exports the very same functions', () => {
  assert.equal(rideLive.isActivationEvent, guardMod.isActivationEvent);
  assert.equal(rideLive.gestureTracker, guardMod.gestureTracker);
  assert.equal(rideLive.trackHistoryGestures, guardMod.trackHistoryGestures);
  assert.equal(guardMod.TRAIN_GUARD_KEY, 'trainGuard');
});

/** A window with a history stack (back() lands later, as in a browser), listeners and CloseWatcher. */
function fakeWindow({ watcher = true, top = { mDepth: 3 } } = {}) {
  const listeners = new Map();
  const entries = [{ state: top, url: '#/train' }];
  let index = 0;
  const pending = [];
  const watchers = [];
  const win = {
    location: { href: 'https://example.test/app/#/train' },
    entries, watchers,
    history: {
      get state() { return entries[index].state; },
      pushState(state, _title, url) {
        entries.splice(index + 1);
        entries.push({ state, url });
        index += 1;
      },
      back() {
        if (index === 0) return;
        index -= 1;
        pending.push(() => win.dispatch('popstate', { state: entries[index].state }));
      },
      forward() {
        if (index >= entries.length - 1) return;
        index += 1;
        win.dispatch('popstate', { state: entries[index].state });
      },
    },
    get index() { return index; },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
    dispatch(type, ev = {}) { for (const fn of [...(listeners.get(type) ?? [])]) fn({ type, ...ev }); },
    count: (type) => listeners.get(type)?.size ?? 0,
    land() { for (const fn of pending.splice(0)) fn(); },
    timers: [],
    setTimeout(fn) { win.timers.push(fn); return win.timers.length; },
    /** The user's Back: the entry below, popstate later. */
    userBack() { win.history.back(); win.land(); },
  };
  if (watcher) {
    win.CloseWatcher = class {
      constructor() {
        this.handlers = [];
        this.destroyed = false;
        watchers.push(this);
      }
      addEventListener(type, fn) { if (type === 'close') this.handlers.push(fn); }
      destroy() { this.destroyed = true; }
      close() { for (const fn of this.handlers) fn(); }
    };
  }
  return win;
}

test('the guard entry: pushed at arm() after an activation, else at the next tap; Back runs onBack, never leaves', () => {
  const win = fakeWindow();
  const backs = [];
  const g = guardMod.createBackGuard({ href: '#/train', onBack: () => backs.push(win.history.state), win,
    tracker: { pushAllowed: () => true } });
  g.arm();
  assert.equal(g.armed, true);
  assert.equal(g.pushed, true);
  assert.equal(win.entries.length, 2);
  assert.deepEqual(Object.keys(win.history.state), ['trainGuard'], 'no mDepth: the router treats it as foreign');
  assert.equal(win.entries[1].url, '#/train');
  win.userBack();
  assert.equal(backs.length, 1, 'the browser\'s Back opens the player\'s sheet instead');
  assert.equal(win.index, 0);
  assert.equal(g.pushed, false, 'due again, not pushed from popstate');
  win.dispatch('pointerup', {});
  assert.equal(win.index, 1, 'the next tap pushes it again');
  win.history.back();
  win.land();
  win.history.forward();
  assert.equal(backs.length, 2, 'Forward onto the guard again changes nothing');
  assert.equal(g.pushed, true);
  win.dispatch('popstate', { state: { overlay: 'ov-1' } });
  assert.equal(backs.length, 2, 'an overlay\'s entry is dom.js\'s business');
});

test('the guard entry waits for an activation after the last Back, never buries an overlay, adopts its own entry', () => {
  const win = fakeWindow();
  const g = guardMod.createBackGuard({ href: '#/train', onBack: () => {}, win, tracker: { pushAllowed: () => false } });
  g.arm();
  assert.equal(g.pushed, false, 'no activation since the last Back: Chrome would skip the entry below');
  win.dispatch('keydown', { key: 'Escape' });
  assert.equal(win.entries.length, 1, 'Esc is no activation');
  win.dispatch('pointerup', {});
  assert.equal(win.entries.length, 2);
  g.dispose();
  // an overlay on top: wait for the next tap
  const ov = fakeWindow({ top: { overlay: 'ov-2' } });
  const g2 = guardMod.createBackGuard({ onBack: () => {}, win: ov, tracker: { pushAllowed: () => true } });
  g2.arm();
  assert.equal(ov.entries.length, 1);
  assert.equal(g2.pushed, false);
  // remounted on its own entry (a Diagnostics round trip): adopted, nothing pushed
  const own = fakeWindow({ top: { trainGuard: 'trainGuard-x' } });
  const g3 = guardMod.createBackGuard({ onBack: () => {}, win: own, tracker: { pushAllowed: () => true } });
  g3.arm();
  assert.equal(own.entries.length, 1);
  assert.equal(g3.pushed, true);
});

test('Android\'s Back (CloseWatcher): onBack, and a new watcher made inside the close event', () => {
  const win = fakeWindow();
  let backs = 0;
  const g = guardMod.createBackGuard({ onBack: () => { backs += 1; }, win, tracker: { pushAllowed: () => true } });
  g.arm();
  assert.equal(win.watchers.length, 1);
  win.watchers[0].close();
  assert.equal(backs, 1);
  assert.equal(win.watchers.length, 2, 're-armed at once');
  win.watchers[1].close();
  assert.equal(backs, 2);
  g.dispose();
  assert.equal(win.watchers[2].destroyed, true);
  assert.equal(win.count('popstate') + win.count('pointerup') + win.count('keydown'), 0, 'every listener gone');
  const quiet = fakeWindow({ watcher: false });
  const g2 = guardMod.createBackGuard({ onBack: () => { throw new Error('a broken sheet'); }, win: quiet,
    tracker: { pushAllowed: () => true } });
  g2.arm();
  const err = console.error;
  console.error = () => {};
  try {
    quiet.userBack();   // onBack throws: logged, the page goes on
  } finally {
    console.error = err;
  }
  assert.equal(g2.armed, true);
});

test('a row of questions (4.9): several Backs in a row go through them; all entries go at the end', () => {
  const win = fakeWindow();
  win.history.go = (n) => {
    for (let i = n; i < 0; i += 1) win.history.back();
  };
  const track = { ok: true, pushAllowed: () => track.ok };
  let backs = 0;
  const g = guardMod.createStepGuard({ onBack: () => { backs += 1; }, win, tracker: track });
  for (const n of [1, 2, 3]) g.hold(n);   // three questions, a tap each
  assert.deepEqual(win.entries.slice(1).map((e) => e.state), [{ setupGuard: 1 }, { setupGuard: 2 }, { setupGuard: 3 }]);
  track.ok = false;   // from the first Back on nothing may be pushed before the next tap
  win.userBack(); g.hold(2);
  win.userBack(); g.hold(1);
  assert.deepEqual([backs, win.index, g.held], [2, 1, 1]);
  win.dispatch('pointerup', {});
  assert.equal(win.index, 1, 'nothing is missing: nothing is pushed');
  win.userBack(); g.hold(1);   // a Back the screen did not follow (it was saving)
  assert.deepEqual([backs, win.index], [3, 0]);
  win.dispatch('pointerup', {});
  assert.deepEqual([win.index, win.history.state], [1, { setupGuard: 1 }], 'the next tap makes up for it');
  win.dispatch('popstate', { state: { overlay: 'ov-1' } });
  assert.equal(backs, 3, 'an overlay\'s entry is dom.js\'s business');
  win.watchers.at(-1).close();
  assert.equal(backs, 4, 'Chrome\'s system Back comes as a CloseWatcher');
  track.ok = true;
  g.hold(4);
  assert.equal(win.index, 4);
  g.release();
  win.land();
  assert.equal(win.index, 0, 'the setup is closed: its entries are gone');
  for (const fn of win.timers.splice(0)) fn();
  win.land();
  assert.deepEqual([win.index, backs], [0, 4], 'once');
  assert.equal(win.count('popstate') + win.count('pointerup') + win.count('keydown'), 0);
  // a reload in the middle: app.js keeps the number in the state, and the entries below are still there
  const late = fakeWindow({ top: { mDepth: 0, setupGuard: 2 } });
  let again = 0;
  const g2 = guardMod.createStepGuard({ onBack: () => { again += 1; }, win: late, tracker: track });
  g2.hold(2);
  assert.deepEqual([late.entries.length, g2.held], [1, 2], 'adopted, nothing pushed');
  late.dispatch('popstate', { state: { setupGuard: 1 } });
  assert.deepEqual([again, g2.held], [1, 1]);
  late.dispatch('popstate', { state: { setupGuard: 2 } });
  assert.deepEqual([again, g2.held], [1, 2], 'Forward changes nothing');
});

test('release() when the workout ends on the player takes the guard entry off (once); dispose() leaves history', () => {
  const win = fakeWindow();
  let backs = 0;
  const g = guardMod.createBackGuard({ onBack: () => { backs += 1; }, win, tracker: { pushAllowed: () => true } });
  g.arm();
  assert.equal(win.index, 1);
  g.release();
  assert.equal(win.index, 0, 'popped at once');
  win.land();
  assert.equal(backs, 0, 'its own pop is no Back');
  for (const fn of win.timers) fn();   // the second look, 350 ms later
  assert.equal(win.index, 0, 'never twice');
  g.arm();
  assert.equal(win.index, 1, 're-armed (a failed save put the workout back): pushed again');
  win.history.pushState({ mDepth: 4 }, '', '#/workouts');   // the router moved on
  g.release();
  assert.equal(win.index, 2, 'not on top: left alone');
  const d = fakeWindow();
  const g2 = guardMod.createBackGuard({ onBack: () => {}, win: d, tracker: { pushAllowed: () => true } });
  g2.arm();
  g2.dispose();
  assert.equal(d.index, 1, 'dispose: the entry stays (a navigation away replaces or buries it)');
});

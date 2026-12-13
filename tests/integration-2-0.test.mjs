// 2.0 I1 — the cross-package fixes after wave 1 (PLAN §1.1, §3.1, §3.4, §3.12, §4.7): the real engine
// (js/train/strength-run.js) driven through the real controller (js/ui/train-controller.js, ctx.train) on the real
// expansion and summary, saved the way app.js persistStrength completes a record — the live numbers the player read are
// the saved ones for all four library workouts and for the time in a set before Skip, a rest left by Back, an open set at
// Hold to finish, a wait after a hidden get-ready and a rest an Undo took away; the rest no set holds is stored on the
// next set (restBefore); "Move on by itself" off waits after rests only; the plan as run holds the rider's own bands;
// every set carries its item; Settings › Restore keeps a newer library; the copy that stopped being ride-only, word for
// word in en.js and UX_SPEC §9; the badge count and the record id comments. Run: node --test tests/integration-2-0.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { StrengthRecorder } from '../js/train/strength-run.js';
import { needsRepair, summarizeStrength } from '../js/train/strength-summary.js';
import { repairedRecord, runOfRecord } from '../js/data/strength-repair.js';
import { STRENGTH_LIBRARY, strengthWorkoutById } from '../js/core/strength-library.js';
import { resolveLoads } from '../js/core/strength.js';
import { LIBRARY_VERSION, validateLibrary } from '../js/core/library.js';
import { restoredLibrary } from '../js/data/db.js';
import { completeStrengthRecord, createLibraryStore } from '../js/app.js';
import { createTrainController } from '../js/ui/train-controller.js';
import { restoreLibrary } from '../js/ui/views/settings.js';
import { STRINGS } from '../js/i18n/en.js';
import { t } from '../js/ui/strings.js';
import { BADGE_GROUPS } from '../js/ride/badges.js';
import { dayKeyOf, streakDayKeys } from '../js/core/activity.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

/** Friday 27 Nov 2026, 17:00:00.137 UTC — not a whole second, so the engine's own second grid is what counts. */
const T0 = Date.UTC(2026, 10, 27, 17, 0, 0) + 137;
const PROFILE = Object.freeze({ weightKg: 78, heightCm: 180, birthYear: 1976, sex: 'male', maxHr: null, restHr: null,
  hrZoneMethod: 'max' });
/** The rider's kit (R3): bands, dumbbells, a kettlebell; two bands listed in My equipment. */
const EQUIPMENT = Object.freeze({ kinds: ['band', 'dumbbell', 'kettlebell'], props: ['door', 'mat'],
  bands: [{ id: 'b1', level: 2, colour: 'yellow', label: '' }, { id: 'b2', level: 3, colour: 'red', label: '' }],
  minibands: [], dumbbells: [4, 8], pairs: true, kettlebells: [12] });
const DEFAULTS = Object.freeze({ prepSec: 10, autoNext: true, repSets: 'tap' });
const BAND = strengthWorkoutById('st-band-upper');
const CORE = strengthWorkoutById('st-core-10');
const SEVEN = strengthWorkoutById('st-7min');

/** ctx.train on a real engine, as app.js builds it (a recording persist, timers that never fire: we save ourselves). */
function trainRig({ equipment = EQUIPMENT, strength = DEFAULTS, records = [] } = {}) {
  const clock = { now: T0 };
  const engine = new StrengthRecorder({ now: () => clock.now });
  const saved = [];
  const ctx = {
    strength: engine,
    settings: { strength: { ...strength }, profile: { ...PROFILE }, display: {} },
    library: { get: () => ({ equipment }) },
    router: { go() {} },
    ui: { toast() {} },
    activity: () => (['running', 'paused'].includes(engine.state) ? 'strength' : null),
  };
  const train = createTrainController(ctx, {
    now: () => clock.now, timers: { setTimeout: () => 0, clearTimeout() {} }, records: () => records,
    snapshot: () => engine.snapshot(), persist: async (result) => { saved.push(result); return result.record.id; },
  });
  return { clock, engine, train, saved, ctx };
}

/** A rider who taps from what the player shows (whole-second counters). `extra` acts first; true = it tapped. */
function rider({ repSec = 20, awaitSec = 2, doneSec = 1, extra = null } = {}) {
  return (rec, s) => {
    if (s.state !== 'running') return;
    if (extra?.(rec, s)) return;
    if (s.phase === 'work' && s.leadInSec === 0 && s.step?.mode === 'reps' && !s.step.auto
      && s.phaseElapsedSec >= repSec) rec.completeSet();
    else if (s.phase === 'await' && s.wait === 'start' && s.phaseElapsedSec >= awaitSec) rec.go();
    else if (s.phase === 'await' && s.wait === 'done' && s.phaseElapsedSec >= doneSec) rec.completeSet();
  };
}

/** Tick every 250 ms for `sec` seconds (or until `stop`), the rider acting after each tick, a strap feeding readings. */
function drive(r, sec, act = null, { stop = null, bpm = null } = {}) {
  const end = r.clock.now + sec * 1000;
  while (r.clock.now < end) {
    r.clock.now += 250;
    if (bpm) r.engine.ingestHr(bpm, r.clock.now);
    r.engine.tick(r.clock.now);
    const s = r.engine.stats();
    if (stop?.(s)) return s;
    act?.(r.engine, s);
  }
  return r.engine.stats();
}

const toTheEnd = (r, act, opts = {}) => {
  const s = drive(r, 4 * 3600, act, { ...opts, stop: (x) => x.phase === 'complete' });
  assert.equal(s.phase, 'complete', 'the workout played to its end');
  return s;
};

/** Hold to finish / the end: what the player read last, the engine's result, the record as persistStrength stores it. */
async function save(r) {
  const live = r.engine.stats();
  const id = await r.train.finish();
  assert.equal(typeof id, 'string');
  const result = r.saved.at(-1);
  // app.js persistStrength: completeStrengthRecord() summarizes the record itself (the record form, not the run)
  const record = completeStrengthRecord(structuredClone(result.record), result.streams, { profile: { ...PROFILE } });
  return { live, result, record };
}

/** The saved summary is the live one: active, work, rest, sets, the workout clock, elapsed and paused time. */
function assertLive(summary, live, label, { pausedAt = null } = {}) {
  assert.equal(summary.movingSec, live.activeSec, `${label}: active time`);
  assert.equal(summary.workSec, live.workSec, `${label}: work time`);
  assert.equal(summary.restSec, live.restSec, `${label}: rest`);
  assert.equal(summary.sets, live.doneSets, `${label}: sets`);
  assert.equal(summary.elapsedSec - summary.pausedSec, live.clockSec, `${label}: the workout clock`);
  // a pause in force at Hold to finish is not part of the workout: elapsed and paused as they were when it began
  const at = pausedAt ?? live;
  assert.equal(summary.elapsedSec, at.elapsedSec, `${label}: elapsed`);
  assert.equal(summary.pausedSec, at.pausedSec, `${label}: paused`);
}

/** Both summaries (the engine's at the finish, the record's as saved) equal the live numbers; no repair is due. */
function assertSaved({ live, result, record }, label, opts) {
  assertLive(result.record.summary, live, `${label} (the run's summary)`, opts);
  assertLive(record.summary, live, `${label} (the saved record)`, opts);
  assert.equal(needsRepair(record), false, `${label}: the start-up repair pass leaves it alone`);
  assert.deepEqual(summarizeStrength(record, { profile: { ...PROFILE }, streams: result.streams }), record.summary,
    `${label}: rebuilt the same`);
}

/** The summary from the sets alone (a record without the clock's totals, as an older format would be). */
const fromSets = (record) => summarizeStrength({ ...record, strength: { ...record.strength, totals: null } },
  { profile: { ...PROFILE } });

// ---- live and saved totals agree ------------------------------------------------------------------------------------

test('the four library workouts, played through ctx.train with the rider\'s equipment: the saved summary is the live one', async () => {
  // 2.1 (S0): 2.0's four (2.1 adds six, F1)
  const LIBRARY_2_0 = STRENGTH_LIBRARY.filter((w) => ['st-7min', 'st-full-body', 'st-core-10', 'st-band-upper']
    .includes(w.id));
  assert.equal(LIBRARY_2_0.length, 4);
  for (const w of LIBRARY_2_0) {
    const r = trainRig();
    assert.equal(r.train.start({ workout: w, from: 'test' }), true, w.id);
    // Core 10 with a strap (the heart-rate stream and Keytel's calories go the same way)
    const strap = w.id === 'st-core-10' ? { bpm: 118 } : {};
    toTheEnd(r, rider(), strap);
    const out = await save(r);
    assertSaved(out, w.id);
    const { record, live } = out;
    assert.deepEqual(record.strength.totals, {
      elapsedSec: live.elapsedSec, clockSec: live.clockSec, pausedSec: live.pausedSec, activeSec: live.activeSec,
      workSec: live.workSec, restSec: live.restSec, prepSec: record.strength.totals.prepSec,
      switchSec: record.strength.totals.switchSec, openWorkSec: 0 }, `${w.id}: the clock's totals kept`);
    assert.equal(record.summary.kcal, out.result.record.summary.kcal, `${w.id}: the same calories`);
    if (strap.bpm) assert.equal(record.summary.kcalSource, 'hr', 'Keytel from the strap');
    // a plain run: the sets alone already say the same (the totals change nothing here)
    const plain = fromSets(record);
    assert.deepEqual([plain.movingSec, plain.workSec, plain.restSec], [live.activeSec, live.workSec, live.restSec], w.id);
    // every logged set carries its item: its index in the block of the workout as run
    for (const e of record.strength.sets) {
      assert.ok(Number.isInteger(e.item), `${w.id}: set ${e.i} has an item`);
      assert.equal(record.strength.workout.blocks[e.block].items[e.item].ex, e.ex, `${w.id}: set ${e.i}'s item`);
    }
  }
});

test('time in a set before Skip counts as it did live (active, not work); the sets alone would lose it', async () => {
  const r = trainRig();
  r.train.start({ workout: BAND });
  let skips = 0;
  toTheEnd(r, rider({ extra: (rec, s) => {
    if (skips < 3 && s.phase === 'work' && s.step.mode === 'reps' && s.step.set === 2 && s.phaseElapsedSec >= 3) {
      skips += 1;
      return rec.skip();
    }
    return false;
  } }));
  assert.equal(skips, 3);
  const out = await save(r);
  assertSaved(out, 'skip');
  assert.equal(out.record.strength.sets.filter((e) => e.status === 'skipped').length, 3);
  assert.equal(out.live.activeSec - fromSets(out.record).movingSec, 3 * 3, 'without the totals the 3 × 3 s were lost');
});

test('a rest left by Back stays rest, and the redone set keeps it as restBefore (with that rest\'s plan)', async () => {
  const r = trainRig();
  r.train.start({ workout: BAND });
  let backs = 0;
  toTheEnd(r, rider({ extra: (rec, s) => {
    if (backs < 1 && s.phase === 'rest' && s.phaseElapsedSec >= 20) {
      backs += 1;
      return rec.back();
    }
    return false;
  } }));
  const out = await save(r);
  assertSaved(out, 'back');
  const redone = out.record.strength.sets.find((e) => e.restBefore);
  assert.deepEqual([redone.ex, redone.set, redone.restBefore, redone.restBeforePlan], ['band-pull-apart', 1, 20, 45]);
  const plain = fromSets(out.record);
  assert.deepEqual([plain.restSec, plain.movingSec], [out.live.restSec, out.live.activeSec], 'the sets alone agree too');
});

test('an open set at Hold to finish: not logged, its counted seconds are work and active time, as the player showed', async () => {
  const r = trainRig();
  r.train.start({ workout: BAND });
  drive(r, 3600, rider(), { stop: (s) => r.engine.sets.length >= 4 && s.phase === 'work' && s.phaseElapsedSec >= 10 });
  assert.equal(r.engine.pause(), true);
  const atPause = r.engine.stats();
  drive(r, 30);   // the paused sheet: Hold to finish 30 s later
  const out = await save(r);
  assertSaved(out, 'open set', { pausedAt: atPause });
  assert.equal(out.live.pausedSec, atPause.pausedSec + 30, 'live, the pause in force counts; saved, it is not part of it');
  assert.equal(out.record.strength.sets.length, 4, 'the open set is not logged');
  assert.equal(out.record.strength.totals.openWorkSec, 10);
  const doneSec = out.record.strength.sets.filter((e) => e.status === 'done').reduce((a, e) => a + e.sec, 0);
  assert.equal(out.record.summary.workSec, doneSec + 10);
});

test('a wait after a hidden get-ready is the first set\'s restBefore (plan 0); a rest an Undo took away is the next set\'s', async () => {
  // the page hidden from the Start for 240 s: the get-ready runs on, the first timed set waits for Start
  const r = trainRig();
  r.train.start({ workout: SEVEN });
  r.engine.setHidden(true, r.clock.now);
  drive(r, 240);
  r.engine.setHidden(false, r.clock.now);
  assert.equal(r.engine.stats().waitCause, 'away');
  toTheEnd(r, rider());
  const hidden = await save(r);
  assertSaved(hidden, 'hidden get-ready');
  const first = hidden.record.strength.sets[0];
  assert.equal(first.restBeforePlan, 0);
  assert.ok(first.restBefore >= 230 && first.restBefore <= 233, `the wait: ${first.restBefore} s`);
  const plain = fromSets(hidden.record);
  assert.deepEqual([plain.restSec, plain.movingSec], [hidden.live.restSec, hidden.live.activeSec], 'stored, not lost');

  // Core 10: Skip the last exercise of round 1, 4 s into the round rest that follows, Undo
  const u = trainRig();
  u.train.start({ workout: CORE });
  let skipped = false;
  let undone = false;
  toTheEnd(u, rider({ extra: (rec, s) => {
    if (!skipped && s.phase === 'work' && s.step.ex === 'mountain-climber' && s.leadInSec === 0
      && s.phaseElapsedSec >= 3) {
      skipped = true;
      return rec.skip();
    }
    if (skipped && !undone && s.phase === 'rest' && s.phaseElapsedSec >= 4) {
      undone = true;
      return rec.undoSkip();
    }
    return false;
  } }));
  assert.ok(undone);
  const out = await save(u);
  assertSaved(out, 'undo');
  const back = out.record.strength.sets.find((e) => e.ex === 'mountain-climber' && e.round === 1);
  assert.deepEqual([back.status, back.restBefore, back.restBeforePlan], ['done', 4, 60]);
  assert.equal(fromSets(out.record).restSec, out.live.restSec);
});

test('crash recovery keeps the rest no set holds yet: snapshot after a Back, Resume, the redone set keeps it', async () => {
  const r = trainRig();
  r.train.start({ workout: BAND });
  let backed = false;
  drive(r, 600, rider({ extra: (rec, s) => (!backed && s.phase === 'rest' && s.phaseElapsedSec >= 20
    ? (backed = rec.back()) : false) }),
  { stop: (s) => backed && s.phase === 'work' && s.step.set === 1 && s.phaseElapsedSec >= 5 });
  assert.ok(backed);
  assert.equal(r.engine.sets.length, 0, 'set 1 is being done again');
  const snap = r.engine.snapshot();
  assert.deepEqual(snap.before, { taken: 20, plan: 45 }, 'the rest left by Back, kept in kv \'activeStrength\'');
  // the app closed; reopened 10 minutes later: "Pick up where you left off?" → Resume workout
  const again = trainRig();
  again.clock.now = r.clock.now + 600_000;
  assert.equal(again.train.restore(snap), true);
  assert.equal(again.engine.state, 'paused');
  assert.equal(again.engine.resume(), true);
  toTheEnd(again, rider());
  const out = await save(again);
  assertSaved(out, 'restored');
  const first = out.record.strength.sets[0];
  assert.deepEqual([first.set, first.restBefore, first.restBeforePlan], [1, 20, 45]);
  assert.ok(out.record.summary.pausedSec >= 600, 'the time the app was gone is paused time');
});

test('check fix: Back while a set waits with a wait no set holds — the wait stays rest on the set done again', async () => {
  // (a) a lead-in that ended while the page was hidden: the timed set waits for Start, the wait counts as rest
  const r = trainRig();
  r.train.start({ workout: CORE });
  drive(r, 3600, rider(), { stop: (s) => s.phase === 'rest' && s.next?.mode === 'time' && r.engine.sets.length >= 1 });
  assert.equal(r.engine.skip(), true, 'the rest skipped: the timed set opens with its own 3-2-1');
  assert.ok(r.engine.stats().leadInSec > 0);
  const rest0 = r.engine.stats().restSec;
  r.engine.setHidden(true, r.clock.now);
  drive(r, 30);
  r.engine.setHidden(false, r.clock.now);
  let s = r.engine.stats();
  assert.deepEqual([s.phase, s.wait, s.waitCause], ['await', 'start', 'away']);
  const waited = s.restSec - rest0;
  assert.ok(waited >= 25, `the wait: ${waited} s`);
  assert.equal(r.engine.back(), true);
  assert.ok(r.engine.snapshot().before.taken >= waited, 'kept for the set done again (kv \'activeStrength\' too)');
  toTheEnd(r, rider());
  const away = await save(r);
  assertSaved(away, 'Back after an away wait');
  assert.ok(away.record.strength.sets.some((e) => e.restBefore >= waited), 'stored as restBefore');
  assert.equal(fromSets(away.record).restSec, away.live.restSec, 'the sets alone hold every rest second');

  // (b) Resume after a crash in a timed set: it waits for Start ('restore'); 20 s later the rider goes Back
  const c = trainRig();
  c.train.start({ workout: CORE });
  drive(c, 3600, rider(), { stop: (x) => x.phase === 'work' && x.step?.mode === 'time' && x.leadInSec === 0
    && x.phaseElapsedSec >= 5 && c.engine.sets.length >= 1 });
  const snap = c.engine.snapshot();
  const again = trainRig();
  again.clock.now = c.clock.now + 60_000;
  assert.equal(again.train.restore(snap), true);
  assert.equal(again.engine.resume(), true);
  s = again.engine.stats();
  assert.deepEqual([s.phase, s.wait, s.waitCause], ['await', 'start', 'restore']);
  drive(again, 20);
  const wait = again.engine.stats().restSec - s.restSec;
  assert.equal(wait, 20);
  assert.equal(again.engine.back(), true);
  toTheEnd(again, rider());
  const out = await save(again);
  assertSaved(out, 'Back after a Resume');
  assert.ok(out.record.strength.sets.some((e) => e.restBefore >= wait), 'stored as restBefore');
  assert.equal(fromSets(out.record).restSec, out.live.restSec, 'the sets alone hold every rest second');
});

test('"Move on by itself" off, waiting at Start after a rest: the wait is rest, and the saved workout says so', async () => {
  const r = trainRig({ strength: { ...DEFAULTS, autoNext: false } });
  r.train.start({ workout: CORE });
  let waited = false;
  toTheEnd(r, rider({ extra: (rec, s) => {
    if (s.phase === 'await' && s.wait === 'start' && s.waitCause === 'autoNext' && !waited) {
      if (s.phaseElapsedSec < 90) return true;   // the rider is away from the phone for 90 s
      waited = true;
    }
    return false;
  } }));
  assert.ok(waited);
  assertSaved(await save(r), 'autoNext off');
});

// ---- "Move on by itself" off waits after a rest only ----------------------------------------------------------------

test('"Move on by itself" off: a timed set waits for Start after a rest, never after the get-ready or a side switch', () => {
  const r = trainRig({ strength: { ...DEFAULTS, autoNext: false } });
  const steps = [];
  r.engine.on('step', (p) => steps.push(p));
  r.train.start({ workout: CORE });
  toTheEnd(r, rider());
  const waits = steps.map((p, k) => ({ p, before: steps[k - 1] })).filter(({ p }) => p.phase === 'await' && p.wait === 'start');
  assert.ok(waits.length >= 5, `${waits.length} waits`);
  for (const { p, before } of waits) {
    assert.equal(p.cause, 'autoNext');
    assert.equal(before.phase, 'rest', `step ${p.index}: it waits after a rest only`);
  }
  const autoStarts = steps.map((p, k) => ({ p, before: steps[k - 1] }))
    .filter(({ p }) => p.started && p.by === 'auto' && p.step?.mode === 'time');
  assert.ok(autoStarts.some(({ before }) => before.phase === 'prep'), 'the first set starts after the get-ready by itself');
  const sides = autoStarts.filter(({ before }) => before.phase === 'switch');
  assert.ok(sides.length >= 2 && sides.every(({ p }) => p.step.ex === 'side-plank' && p.step.side === 'R'),
    'the right side starts by itself after the switch');
  // and at 0:00 a timed set still waits for Done ("Time · tap Done")
  assert.ok(steps.some((p) => p.phase === 'await' && p.wait === 'done' && p.cause === 'autoNext'));
  // the same queue with the option on never waits
  const on = trainRig();
  const onSteps = [];
  on.engine.on('step', (p) => onSteps.push(p));
  on.train.start({ workout: CORE });
  toTheEnd(on, rider());
  assert.equal(onSteps.filter((p) => p.phase === 'await').length, 0);
});

// ---- the plan as run, "Last time", the profile -------------------------------------------------------------------------

test('ctx.train.start: the engine gets the plan as run (the rider\'s bands), settings.strength, "Last time" and the profile', async () => {
  const r = trainRig();
  r.train.start({ workout: BAND });
  const planned = resolveLoads(BAND, { equipment: EQUIPMENT });
  assert.deepEqual(r.engine.workout, planned, 'resolveLoads(workout, { equipment }) is what runs');
  assert.deepEqual(r.engine.options, { ...DEFAULTS, switchSec: 5 });   // 3.4: the pause between two sides
  assert.deepEqual(r.engine.snapshot().profile, { ...PROFILE });
  toTheEnd(r, rider());
  const { record } = await save(r);
  assert.deepEqual(record.strength.workout, planned, 'record.strength.workout holds the resolved loads');
  assert.deepEqual(record.strength.workout.blocks[0].items.map((it) => it.load),
    [{ band: 'b1', bandLevel: 2 }, { band: 'b2', bandLevel: 3 }, { band: 'b2', bandLevel: 3 }, { band: 'b1', bandLevel: 2 },
      { band: 'b1', bandLevel: 2 }, null]);
  assert.deepEqual(BAND.blocks[0].items[0].load, { bandLevel: 2 }, 'the library workout itself is untouched');
  assert.deepEqual(record.strength.sets[0].band, { level: 2, colour: 'yellow' }, 'each set names the band used');
  // without a band listed the hint stays a level, and the sets say the level alone
  const none = trainRig({ equipment: { kinds: ['band'], props: [], bands: [], minibands: [], dumbbells: [], pairs: true,
    kettlebells: [] } });
  none.train.start({ workout: BAND });
  assert.deepEqual(none.engine.workout.blocks[0].items[0].load, { bandLevel: 2 });
  assert.deepEqual(none.engine.steps.find((s) => s.kind === 'work').target.band, { level: 2, colour: null });
  // "Last time": the next start reads the saved workout (lastSets before now)
  const again = trainRig({ records: [record] });
  again.clock.now = T0 + 3_600_000;
  again.train.start({ workout: BAND });
  const firstWork = again.engine.steps.find((s) => s.kind === 'work');
  assert.equal(firstWork.prev?.reps, record.strength.sets[0].reps, '"Last time" filled from the earlier workout');
});

// ---- the record id, the repair pass ---------------------------------------------------------------------------------

test('one workout, one id: "s" + startedAt, also when it is saved a second time from its snapshot (no +1 ms)', async () => {
  const r = trainRig();
  r.train.start({ workout: SEVEN });
  toTheEnd(r, rider());
  const snap = r.engine.snapshot();
  const { record } = await save(r);
  assert.equal(record.id, `s${snap.startedAt}`);
  assert.equal(record.id, `s${record.startedAt}`);
  const again = StrengthRecorder.restore(snap, { now: () => T0 + 7_200_000 }).finish();
  assert.equal(again.record.id, record.id, 'a crash after the write, then recovery\'s Save: the same record');
  const src = read('js/train/strength-run.js');
  assert.doesNotMatch(src, /app\.js adds 1 ms/);
  assert.match(src, /persistStrength keeps it as it is/);
});

test('the repair pass: a summary an older app rewrote is rebuilt once, and a rebuild without the totals is not redone', async () => {
  const r = trainRig();
  r.train.start({ workout: BAND });
  let skips = 0;
  toTheEnd(r, rider({ extra: (rec, s) => (skips < 2 && s.phase === 'work' && s.step.mode === 'reps' && s.step.set === 2
    && s.phaseElapsedSec >= 3 ? (skips += 1, rec.skip()) : false) }));
  const { record } = await save(r);
  // 1.5.0's "Recalculate all rides" keeps elapsed and paused time and drops the rest of a workout's summary
  const old = { ...record, summary: { elapsedSec: record.summary.elapsedSec, pausedSec: record.summary.pausedSec,
    movingSec: 3, distanceM: null, kcal: 1 } };
  assert.equal(needsRepair(old), true);
  const settings = { profile: { ...PROFILE } };
  const repaired = repairedRecord(old, null, settings);
  assert.ok(repaired);
  assert.equal(needsRepair(repaired), false, 'never rewritten again at the next start-up');
  assert.equal(repairedRecord(repaired, null, settings), null);
});

test('check: the repair pass\'s run (runOfRecord) carries the totals under `totals` and gives the live numbers', async () => {
  const r = trainRig();
  r.train.start({ workout: BAND });
  let skips = 0;
  let backs = 0;
  toTheEnd(r, rider({ extra: (rec, s) => {
    if (skips < 2 && s.phase === 'work' && s.step.mode === 'reps' && s.step.set === 2 && s.phaseElapsedSec >= 4) {
      skips += 1;
      return rec.skip();
    }
    if (backs < 1 && s.phase === 'rest' && s.phaseElapsedSec >= 25) {
      backs += 1;
      return rec.back();
    }
    return false;
  } }));
  const { record, live } = await save(r);
  const run = runOfRecord(record, null);
  assert.deepEqual(run.totals, record.strength.totals, 'runOfRecord passes the clock totals (integrator, 2.0)');
  const withTotals = summarizeStrength(run, { profile: { ...PROFILE } });
  assert.deepEqual([withTotals.movingSec, withTotals.workSec, withTotals.restSec, withTotals.elapsedSec, withTotals.pausedSec],
    [live.activeSec, live.workSec, live.restSec, live.elapsedSec, live.pausedSec]);
  assert.deepEqual(withTotals, summarizeStrength(record, { profile: { ...PROFILE } }), 'the same as from the record itself');
  // without them, the 2 × 4 s spent in the skipped sets fall out of the active time
  assert.equal(live.activeSec - summarizeStrength({ ...run, totals: null }, { profile: { ...PROFILE } }).movingSec, 8);
});

// ---- Settings › Restore keeps a newer library -----------------------------------------------------------------------------

/** ctx.library over an in-memory kv (app.js createLibraryStore), every write counted. */
async function libraryCtx(stored) {
  const mem = new Map(stored === undefined ? [] : [['library', structuredClone(stored)]]);
  const writes = [];
  const kv = {
    get: async (key, fallback) => (mem.has(key) ? structuredClone(mem.get(key)) : fallback),
    set: async (key, value) => { writes.push(key); mem.set(key, structuredClone(value)); },
  };
  const library = createLibraryStore({ kv, now: () => T0 });
  await library.load();
  return { ctx: { library }, mem, writes };
}

const LIB = (equipment, extra = {}) => ({ v: 1, exercises: [], workouts: [], combos: [], challenges: [],
  equipment: { kinds: [], props: [], bands: [], minibands: [], dumbbells: [], pairs: true, kettlebells: [], ...equipment },
  updatedAt: T0 - 1000, ...extra });

test('Restore: the backup\'s library through ctx.library — merged or replaced; a newer one on either side is never written', async () => {
  const phone = LIB({ kinds: ['band'], bands: [{ id: 'b1', level: 2, colour: 'yellow', label: '' }] });
  const file = LIB({ kinds: ['dumbbell'], dumbbells: [8], bands: [{ id: 'b1', level: 5, colour: 'black', label: '' },
    { id: 'b2', level: 3, colour: 'red', label: '' }] });
  // Merge: the phone's band b1 wins, the file's b2 and dumbbells join
  const m = await libraryCtx(phone);
  const merged = await restoreLibrary(m.ctx, { library: file }, 'merge');
  const want = restoredLibrary(validateLibrary(phone), file, 'merge');
  assert.deepEqual(merged.equipment, want.equipment);
  assert.deepEqual(m.mem.get('library').equipment.bands.map((b) => [b.id, b.colour]), [['b1', 'yellow'], ['b2', 'red']]);
  assert.deepEqual(m.mem.get('library').equipment.kinds, ['band', 'dumbbell']);
  // Replace: the file's
  const rp = await libraryCtx(phone);
  await restoreLibrary(rp.ctx, { library: file }, 'replace');
  assert.deepEqual(rp.mem.get('library').equipment.bands.map((b) => [b.id, b.colour]), [['b1', 'black'], ['b2', 'red']]);
  // a library saved by a newer Momentum on the phone: left exactly as stored, nothing written
  const newer = { ...LIB({ kinds: ['kettlebell'] }), v: LIBRARY_VERSION + 1, mystery: { kept: true } };
  for (const mode of ['merge', 'replace']) {
    const n = await libraryCtx(newer);
    assert.equal(await restoreLibrary(n.ctx, { library: file }, mode), null, mode);
    assert.deepEqual(n.writes, [], `${mode}: no write`);
    assert.deepEqual(n.mem.get('library'), newer, `${mode}: the newer library stays as it was`);
  }
  // a newer library in the file, or none at all: the phone's stays as stored
  for (const res of [{ library: newer }, { library: null }, {}, null]) {
    const k = await libraryCtx(phone);
    assert.equal(await restoreLibrary(k.ctx, res, 'replace'), null, JSON.stringify(res));
    assert.deepEqual(k.writes, []);
    assert.deepEqual(k.mem.get('library'), phone);
  }
  // a write that fails is logged; the restored rides stand (no throw)
  const warn = console.warn;
  const warned = [];
  console.warn = (...a) => warned.push(a);
  try {
    const failing = { library: { get: () => validateLibrary(phone), update: async () => { throw new Error('quota'); } } };
    assert.equal(await restoreLibrary(failing, { library: file }, 'merge'), null);
  } finally {
    console.warn = warn;
  }
  assert.equal(warned.length, 1);
});

test('Restore in Settings: the library is restored right after importBackup and before the views reload', () => {
  const src = read('js/ui/views/settings.js');
  const flow = src.slice(src.indexOf('const res = await ctx.db.importBackup(text, { mode });'),
    src.indexOf("ctx.events?.emit?.('ride-updated', { ids: null, reason: 'restore' });"));
  assert.ok(flow.length > 0);
  assert.match(flow, /^const res = await ctx\.db\.importBackup\(text, \{ mode \}\);\n\s+await restoreLibrary\(ctx, res, mode\);/);
  assert.match(src, /import \{ parseBackup, writeRestoredLibrary \} from '\.\.\/\.\.\/data\/db\.js';/);
});

// ---- the copy -----------------------------------------------------------------------------------------------------------

const COPY = Object.freeze({
  'explain.streak.text': 'Day streak: days in a row with at least 10 minutes toward your weekly goal, or a workout of 3 sets or more. Goal streak: weeks in a row you reached your weekly goal.',
  'badge.lead': "Milestones from your rides and workouts, and the next one to aim for. Demo rides don't count.",
  'backup.nudge.title': 'Back up your activities',
  'backup.nudge.oldBody': "Your last backup was {days} days ago, and you've trained {n} times since.",
  'backup.nudge.oldBody.one': "Your last backup was {days} days ago, and you've trained once since.",
  'streak.makeIt': 'Ride or work out today to make it {n}',
  'run.update.later': 'The new version is offered again after your workout.',
  'run.recover.failed': "This workout couldn't be resumed. Your saved rides and workouts are safe.",
});

test('copy: no longer ride-only — word for word in js/i18n/en.js and in UX_SPEC §9', () => {
  const ux = read('docs/UX_SPEC.md');
  const deck = ux.slice(ux.indexOf('\n## 9. Copy deck'), ux.indexOf('\n## 10. Charts'));
  for (const [key, text] of Object.entries(COPY)) assert.equal(STRINGS[key], text, key);
  const row = (k, v) => assert.ok(deck.includes(v), `UX §9 has ${k}: ${v}`);
  row('streak.makeIt', '| `streak.makeIt` | Ride or work out today to make it {n} |');
  row('explain.streak', `| \`streak\` | Streaks | ${COPY['explain.streak.text']} | Today still counts until midnight. |`);
  row('badge.lead', `| \`badge.title\` / \`badge.lead\` | Badges / ${COPY['badge.lead']} |`);
  row('backup.nudge.title', `| \`backup.nudge.title\` / \`backup.nudge.body\` | ${COPY['backup.nudge.title']} / ${STRINGS['backup.nudge.body']} |`);
  row('backup.nudge.oldBody', `| \`backup.nudge.oldBody\` (\`.one\`) | ${COPY['backup.nudge.oldBody']} (\`.one\`: ${COPY['backup.nudge.oldBody.one']}) |`);
  const s9231 = ux.slice(ux.indexOf('\n#### 9.23.1 '), ux.indexOf('\n### 9.24 '));
  for (const k of ['run.update.later', 'run.recover.failed']) assert.ok(s9231.includes(`| \`${k}\` | ${COPY[k]} |`), k);
  // the new run.* line sits in the H5 block (the run.* namespace's), once
  const src = read('js/i18n/en.js');
  const h5 = src.slice(src.indexOf('// ── 2.0 · H5 '), src.indexOf('// ── end H5 ──'));
  assert.match(h5, /'run\.recover\.failed': "This workout couldn't be resumed\. Your saved rides and workouts are safe\.",/);
  assert.equal(src.match(/'run\.recover\.failed':/g).length, 1);
  // what the rider reads
  assert.equal(t('backup.nudge.oldBody', { days: 34, n: 9 }), "Your last backup was 34 days ago, and you've trained 9 times since.");
  assert.equal(t('backup.nudge.oldBody', { days: 31, n: 1 }), "Your last backup was 31 days ago, and you've trained once since.");
  assert.equal(t('streak.makeIt', { n: 4 }), 'Ride or work out today to make it 4');
  for (const k of Object.keys(COPY)) assert.doesNotMatch(STRINGS[k], /your rides are safe|Ride streak|ridden/, k);
});

test('check fix: the streak explanation says the rule the app counts — 10 minutes toward the weekly goal, or a counted workout', () => {
  // UX §7.38: a day keeps the day streak with 10 minutes of weekly-goal time, its rides and workouts added up, or with a
  // workout of 3 sets or more — "A 9-minute workout of two sets alone keeps no day; with a 1-minute ride it does."
  const day = new Date(2026, 10, 26, 18, 0, 0).getTime();
  const key = dayKeyOf(day);
  const ride = { id: 'r1', startedAt: day, summary: { movingSec: 60 } };
  const sets = (n) => Array.from({ length: n }, (_, k) => ({ i: k, ex: 'plank', mode: 'time', status: 'done', sec: 270 }));
  const two = { id: 's1', kind: 'strength', startedAt: day + 600_000, summary: { workSec: 540, movingSec: 600 },
    strength: { v: 1, workout: null, sets: sets(2) } };
  const three = { ...two, id: 's2', summary: { workSec: 90, movingSec: 200 }, strength: { v: 1, workout: null, sets: sets(3) } };
  assert.equal(streakDayKeys([two]).has(key), false, 'a 9-minute workout of two sets alone keeps no day');
  assert.equal(streakDayKeys([two, ride]).has(key), true, 'with a 1-minute ride it does: 10 minutes toward the goal');
  assert.equal(streakDayKeys([three]).has(key), true, 'a workout of 3 sets keeps the day, however short');
  assert.equal(streakDayKeys([{ ...ride, summary: { movingSec: 540 } }]).has(key), false, '9 minutes of riding do not');
  // so the explanation names the goal's minutes, not riding alone (a short ride and a short workout add up)
  assert.match(STRINGS['explain.streak.text'], /^Day streak: days in a row with at least 10 minutes toward your weekly goal, or a workout of 3 sets or more\. /);
  assert.doesNotMatch(STRINGS['explain.streak.text'], /10 minutes of riding/);
  // the weekly goal's own explanation says what those minutes are
  assert.match(STRINGS['explain.weeklyGoal.text'], /^Minutes of rides, walks, runs and machines this week, plus the time you spent exercising in workouts/);
});

test('UX §7.37: "Move on by itself" off waits for Start after a rest only', () => {
  const ux = read('docs/UX_SPEC.md');
  const s737 = ux.slice(ux.indexOf('\n### 7.37 '), ux.indexOf('\n### 7.38 '));
  assert.match(s737.replace(/\s+/g, ' '), /With Move on by itself off, a timed set that would start by itself after a rest waits for Start instead \(turning the option back on starts it\); after the get-ready or a side switch it starts by itself/);
  assert.doesNotMatch(s737.replace(/\s+/g, ' '), /after a get-ready, rest or switch waits for Start/);
});

test('check fix: the UX prose says what the code does — the streak line of §5.1.4, the open set and the idle rule of §7.37', () => {
  const ux = read('docs/UX_SPEC.md');
  const flat = (a, b) => ux.slice(ux.indexOf(a), ux.indexOf(b, ux.indexOf(a))).replace(/\s+/g, ' ');
  const week = flat('\n#### 5.1.4 ', '\n- `.daystrip`');
  assert.ok(week.includes(`"3-day streak" / "${t('streak.makeIt', { n: 4 })}"`), '§5.1.4 quotes streak.makeIt');
  assert.doesNotMatch(week, /"Ride today to make it 4"/);
  const s737 = flat('\n### 7.37 ', '\n### 7.38 ');
  // finish(): an open set is not logged, but the work seconds it counted are work (the weekly minutes) — also at the
  // 60-minute auto-save after the rep idle rule, which counted 120 s for it
  assert.match(s737, /Work time = the seconds of done and partial sets, and those a set still open at the end counted/);
  assert.match(s737, /counts 120 s of work for that set, so a forgotten phone adds at most those 2 minutes to the week/);
  assert.doesNotMatch(s737, /adds nothing to the week/);
});

// ---- comments that count ------------------------------------------------------------------------------------------------

test('activity.js: the non-streak ride badges are 24 (30 badges, 6 of them streak badges)', () => {
  const all = BADGE_GROUPS.reduce((n, g) => n + g.thresholds.length, 0);
  const streak = BADGE_GROUPS.find((g) => g.id === 'streak').thresholds.length;
  assert.deepEqual([all, streak, all - streak], [30, 6, 24]);
  const src = read('js/core/activity.js');
  assert.match(src, /rideBadges: 'rides', {8}\/\/ the 24 non-streak ride badges/);
  assert.doesNotMatch(src, /25 non-streak/);
});

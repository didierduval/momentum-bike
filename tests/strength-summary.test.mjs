// js/train/strength-summary.js (2.0 F2; ARCHITECTURE §10 D38, PLAN §3.1, §2-A #30): the strength record's summary from
// its sets — work seconds (done sets only), rest taken, active time (work + get-ready + switches + each rest up to its
// plan + 60 s: a long rest, a wait to start, an idle rep set or a skipped set never inflate it), paused and elapsed
// time, sets, reps, volume (pairs twice), calories (MET weighted by work time, or Keytel from a strap), load (rated or
// estimated from the intensity), heart rate; the same numbers from the engine's result and from the saved record; and
// needsRepair() against a summary an older app's "Recalculate all rides" rewrote. Run: npm test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as Sum from '../js/train/strength-summary.js';
import { validateStrengthWorkout } from '../js/core/strength.js';
import { kcalFromHr } from '../js/ride/power-model.js';
import { summarize } from '../js/ride/metrics.js';

const START = new Date(2026, 10, 26, 18, 0).getTime();

/** 3 × 10 of "ex-a" with a pair of 8 kg dumbbells (rest 60 s), then 2 × 0:30 of "ex-b" (rest 30 s). */
const WORKOUT = validateStrengthWorkout({ id: 'sw-sum', name: 'Summary test', source: 'custom', intensity: 'steady',
  blocks: [{ kind: 'main', format: 'sets', rounds: 1, roundRestSec: 0, items: [
    { ex: 'ex-a', mode: 'reps', reps: 10, sets: 3, restSec: 60, load: { kg: 8, pair: true } },
    { ex: 'ex-b', mode: 'time', sec: 30, sets: 2, restSec: 30 },
  ] }] });

const repSet = (extra) => ({ i: 1, ex: 'ex-a', block: 0, item: 0, round: 1, set: 1, sets: 3, side: null, mode: 'reps',
  target: { reps: 10, sec: null, kg: 8, band: null, pair: true }, reps: 10, sec: 30, kg: 8, band: null,
  status: 'done', away: false, t0: 10, t1: 40, rest: 60, ...extra });
const timedSet = (extra) => ({ i: 7, ex: 'ex-b', block: 0, item: 1, round: 1, set: 1, sets: 2, side: null, mode: 'time',
  target: { reps: null, sec: 30, kg: null, band: null, pair: false }, reps: null, sec: 30, kg: null, band: null,
  status: 'done', away: false, t0: 350, t1: 380, rest: 30, ...extra });

/**
 * Session clock: get-ready 0–10; set 1 10–40, rest 60; set 2 100–128, rest 130 (counts 60 + 60); set 3 258–290,
 * rest 60; ex-b 350–380, rest 30; 410–440. Work 30 + 28 + 32 + 30 + 30 = 150; rests taken 280, counted
 * 60 + 120 + 60 + 30 = 270; get-ready 10 → active 430. Paused 65 s → elapsed 505 s.
 */
const SETS = () => [
  repSet({ i: 1, set: 1, t0: 10, t1: 40, sec: 30, rest: 60 }),
  repSet({ i: 3, set: 2, t0: 100, t1: 128, sec: 28, rest: 130 }),
  repSet({ i: 5, set: 3, t0: 258, t1: 290, sec: 32, rest: 60 }),
  timedSet({ i: 7, set: 1, t0: 350, t1: 380, rest: 30 }),
  timedSet({ i: 9, set: 2, t0: 410, t1: 440, rest: 0 }),
];
const run = (extra = {}) => ({ startedAt: START, endedAt: START + 505_000, pausedSec: 65, workout: WORKOUT, sets: SETS(),
  hr: null, ...extra });
const record = (extra = {}) => ({ id: `s${START}`, kind: 'strength', schema: 3, startedAt: START, endedAt: START + 505_000,
  name: null, notes: '', rpe: null, source: 'timer', device: null, sources: { hr: null, kcal: 'met' },
  summary: { pausedSec: 65 }, strength: { v: 1, workout: WORKOUT, sets: SETS() }, goal: null, combo: null, plan: null,
  laps: [], achievements: [], autoFinished: false, ...extra });
const PROFILE = { weightKg: 75, heightCm: 180, birthYear: 1976, sex: 'male', maxHr: null, restHr: null, hrZoneMethod: 'max' };
const MET = { 'ex-a': 5, 'ex-b': 3 };
const metOf = (ex) => MET[ex] ?? null;
const near = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} ≉ ${b}`);
const hrStream = (n, bpm = 120) => ({ t: Array.from({ length: n }, (_, i) => i), hr: Array.from({ length: n }, () => bpm) });

// ---- time --------------------------------------------------------------------------------------------------------------

test('summarizeStrength: the shape — every field cross-kind code reads, distance explicitly null', () => {
  const s = Sum.summarizeStrength(run(), { profile: PROFILE, metOf });
  assert.deepEqual(Object.keys(s), ['elapsedSec', 'movingSec', 'pausedSec', 'workSec', 'restSec', 'sets', 'reps',
    'volumeKg', 'kcal', 'kcalSource', 'avgHr', 'maxHr', 'hrCoverage', 'hrZoneSecs', 'load', 'loadSource', 'weightKg',
    'profileMaxHr', 'distanceM']);
  assert.equal(s.distanceM, null);
});

test('summarizeStrength: work vs rest — work is the done sets\' seconds, a rest counts up to its plan + 60 s', () => {
  const s = Sum.summarizeStrength(run(), { profile: PROFILE, metOf });
  assert.equal(s.workSec, 150);
  assert.equal(s.restSec, 280, 'rest taken, as it was');
  assert.equal(s.movingSec, 430, '150 work + 270 counted rest + 10 get-ready');
  assert.equal(s.pausedSec, 65);
  assert.equal(s.elapsedSec, 505);
  assert.equal(s.sets, 5);
  assert.equal(s.reps, 30);
  assert.equal(s.volumeKg, 480, '3 × 10 reps × 2 × 8 kg: a pair counts twice');
  assert.equal(Sum.SUMMARY_RULES.restExtraSec, 60);
});

test('summarizeStrength: the rest cap — the stored plan (with the rider\'s ±15 s) when there is one; waiting counts as rest', () => {
  const base = Sum.summarizeStrength(run()).movingSec;
  const sets = SETS();
  sets[1] = { ...sets[1], restPlan: 90, rest: 160 };               // +15 s twice: counts 150 of 160
  const shift = (list, from, by) => list.map((s, i) => (i > from ? { ...s, t0: s.t0 + by, t1: s.t1 + by } : s));
  assert.equal(Sum.summarizeStrength(run({ sets: shift(sets, 1, 30) })).movingSec, base + 30);
  const waited = SETS();
  waited[0] = { ...waited[0], rest: 400 };                          // a 60 s rest, then 340 s waiting to start: 120
  assert.equal(Sum.summarizeStrength(run({ sets: shift(waited, 0, 340) })).movingSec, base + 60);
  // no rest planned after it (the end, a superset's first exercise): waiting still counts up to 60 s
  const last = SETS();
  last[4] = { ...last[4], rest: 200 };
  assert.equal(Sum.summarizeStrength(run({ sets: last, endedAt: START + 705_000 })).movingSec, base + 60);
  // without a workout to read the plan from, every rest counts up to 60 s
  assert.equal(Sum.summarizeStrength(run({ workout: null })).movingSec, 150 + (60 + 60 + 60 + 30 + 0) + 10);
});

test('summarizeStrength: waiting before the first set (restBefore) is a rest planned at 0 s — up to 60 s active', () => {
  const base = Sum.summarizeStrength(run());
  // the page was hidden during get-ready: the first set waited 240 s to start (no earlier set holds that wait)
  const shift = (list, by) => list.map((s) => ({ ...s, t0: s.t0 + by, t1: s.t1 + by }));
  const waited = shift(SETS(), 240);
  waited[0] = { ...waited[0], restBefore: 240 };
  const s = Sum.summarizeStrength(run({ sets: waited, endedAt: START + 745_000 }));
  assert.equal(s.movingSec, base.movingSec + 60, 'the get-ready counts, the wait 60 s of its 240');
  assert.equal(s.restSec, base.restSec + 240, 'rest taken: the wait included');
  assert.equal(s.workSec, base.workSec);
  // a plan of its own (a rest that lost its set to an Undo): up to that plan + 60 s
  const orphan = shift(SETS(), 240);
  orphan[0] = { ...orphan[0], restBefore: 240, restBeforePlan: 30 };
  assert.equal(Sum.summarizeStrength(run({ sets: orphan, endedAt: START + 745_000 })).movingSec, base.movingSec + 90);
  // without the field the gap is running time no set or rest holds, as before (the engine should say restBefore)
  assert.equal(Sum.summarizeStrength(run({ sets: shift(SETS(), 240), endedAt: START + 745_000 })).movingSec,
    base.movingSec + 240);
  // the record path reads it the same way, and junk counts nothing
  assert.deepEqual(Sum.summarizeStrength(record({ endedAt: START + 745_000, strength: { v: 1, workout: WORKOUT,
    sets: waited } })), s);
  const junk = SETS();
  junk[0] = { ...junk[0], restBefore: -5, restBeforePlan: 'x' };
  assert.equal(Sum.summarizeStrength(run({ sets: junk })).movingSec, base.movingSec);
});

test('summarizeStrength: skipped sets count nothing; an idle rep set counts its 120 s; switches and get-ready count', () => {
  const skipped = [
    repSet({ set: 1, t0: 10, t1: 40, sec: 30, rest: 60 }),
    repSet({ set: 2, t0: 100, t1: 112, sec: 12, rest: 0, status: 'skipped', reps: 4 }),
    repSet({ set: 3, t0: 112, t1: 142, sec: 30, rest: 0 }),
  ];
  const s = Sum.summarizeStrength(run({ sets: skipped, endedAt: START + 142_000, pausedSec: 0 }));
  assert.deepEqual([s.workSec, s.restSec, s.movingSec, s.sets, s.reps, s.volumeKg], [60, 60, 130, 2, 20, 320]);
  const idle = Sum.summarizeStrength(run({ sets: [repSet({ t0: 10, t1: 310, sec: 120, rest: 0 })], endedAt: START + 310_000,
    pausedSec: 0 }));
  assert.deepEqual([idle.workSec, idle.movingSec], [120, 130], '300 s open, 120 s counted, + 10 s get-ready');
  const sides = [timedSet({ side: 'L', t0: 10, t1: 25, sec: 15, rest: 0 }), timedSet({ side: 'R', t0: 30, t1: 45, sec: 15,
    rest: 0 })];
  const side = Sum.summarizeStrength(run({ sets: sides, endedAt: START + 45_000, pausedSec: 0 }));
  assert.deepEqual([side.workSec, side.movingSec, side.sets], [30, 45, 2], 'get-ready 10 + 15 + switch 5 + 15');
  // a partial timed set (Done early) is done; its seconds held count
  const partial = Sum.summarizeStrength(run({ sets: [timedSet({ t0: 10, t1: 30, sec: 20, rest: 0, status: 'partial' })],
    endedAt: START + 30_000, pausedSec: 0 }));
  assert.deepEqual([partial.workSec, partial.sets], [20, 1]);
  // a set without `sec` counts its span
  const noSec = Sum.summarizeStrength(run({ sets: [repSet({ sec: undefined, t0: 10, t1: 50, rest: 0 })],
    endedAt: START + 50_000, pausedSec: 0 }));
  assert.equal(noSec.workSec, 40);
});

test('summarizeStrength: elapsed and paused — the given pause, else the wall time the session clock did not count', () => {
  const noPause = Sum.summarizeStrength(run({ pausedSec: undefined }));
  assert.deepEqual([noPause.elapsedSec, noPause.pausedSec], [505, 65], 'wall 505 − clock 440');
  const noEnd = Sum.summarizeStrength(run({ endedAt: null }));
  assert.deepEqual([noEnd.elapsedSec, noEnd.pausedSec], [505, 65], 'clock 440 + paused 65');
  const neither = Sum.summarizeStrength(run({ endedAt: undefined, pausedSec: undefined }));
  assert.deepEqual([neither.elapsedSec, neither.pausedSec], [440, 0]);
  const early = Sum.summarizeStrength(run({ endedAt: START + 300_000 }));
  assert.equal(early.movingSec, 300, 'active time never exceeds elapsed time');
  const backwards = Sum.summarizeStrength(run({ endedAt: START - 1000 }));
  assert.equal(backwards.elapsedSec, 505, 'an end before the start is ignored');
});

// ---- calories, load, heart rate ---------------------------------------------------------------------------------------

test('summarizeStrength: kcal by MET — the done sets\' MET weighted by work time × weight × active hours', () => {
  const s = Sum.summarizeStrength(run(), { profile: PROFILE, metOf });
  near(s.kcal, ((5 * 90 + 3 * 60) / 150) * 75 * (430 / 3600));      // MET 4.2 → 37.625
  near(s.kcal, 37.625);
  assert.equal(s.kcalSource, 'met');
  assert.equal(s.weightKg, 75);
  // no exercise has a MET: the intensity's (2011 Compendium: 2.8 / 3.8 / 8.0)
  assert.deepEqual(Sum.INTENSITY_MET, { easy: 2.8, steady: 3.8, hard: 8.0 });
  near(Sum.summarizeStrength(run(), { profile: PROFILE }).kcal, 3.8 * 75 * (430 / 3600));
  const hard = { ...WORKOUT, intensity: 'hard' };
  near(Sum.summarizeStrength(run({ workout: hard }), { profile: PROFILE }).kcal, 8 * 75 * (430 / 3600));
  // no weight → no calories
  const none = Sum.summarizeStrength(run(), { profile: { ...PROFILE, weightKg: null }, metOf });
  assert.deepEqual([none.kcal, none.kcalSource, none.weightKg], [null, null, null]);
  assert.equal(Sum.summarizeStrength(run({ summary: { weightKg: 80 } }), { metOf }).weightKg, 80,
    'without a profile: the weight the record was saved with');
  // own exercises copied in may carry their MET
  const ownW = { ...WORKOUT, exercises: [{ id: 'cx-x', name: 'X', met: 6 }] };
  const ownSets = [repSet({ ex: 'cx-x', t0: 10, t1: 40, rest: 0 })];
  near(Sum.summarizeStrength(run({ workout: ownW, sets: ownSets, endedAt: START + 40_000, pausedSec: 0 }),
    { profile: PROFILE }).kcal, 6 * 75 * (40 / 3600));
});

test('summarizeStrength: kcal by Keytel with a strap — ≥ 60 readings over ≥ half the running time, age and weight known', () => {
  const s = Sum.summarizeStrength(run({ hr: hrStream(440) }), { profile: PROFILE, metOf });
  assert.equal(s.kcalSource, 'hr');
  assert.equal(s.kcal, kcalFromHr({ hr: 120, seconds: 430, weightKg: 75, age: 50, sex: 'male', heightCm: 180 }));
  near(s.kcal, ((-55.0969 + 0.6309 * 120 + 0.1988 * 75 + 0.2017 * 50) / 4.184) * (430 / 60), 1e-9);
  near(s.kcal, 78.1175, 1e-3);
  // an unknown sex averages the two equations, as rides do
  const avg = Sum.summarizeStrength(run({ hr: hrStream(440) }), { profile: { ...PROFILE, sex: null }, metOf });
  const male = -55.0969 + 0.6309 * 120 + 0.1988 * 75 + 0.2017 * 50;
  const female = -20.4022 + 0.4472 * 120 - 0.1263 * 75 + 0.0740 * 50;
  near(avg.kcal, ((male + female) / 2 / 4.184) * (430 / 60), 1e-9);
  // no age, too few readings or too little of the workout covered → MET
  for (const [label, hr, profile] of [['no age', hrStream(440), { ...PROFILE, birthYear: null }],
    ['59 readings', hrStream(59), PROFILE], ['under half', hrStream(219), PROFILE]]) {
    const m = Sum.summarizeStrength(run({ hr }), { profile, metOf });
    assert.equal(m.kcalSource, 'met', label);
    near(m.kcal, 37.625);
  }
  assert.equal(Sum.summarizeStrength(run({ hr: hrStream(220) }), { profile: PROFILE, metOf }).kcalSource, 'hr', 'exactly half');
  // the streams of a saved record, given apart
  assert.equal(Sum.summarizeStrength(record(), { profile: PROFILE, metOf, streams: hrStream(440) }).kcalSource, 'hr');
  // a derived profile with `age` works too
  assert.equal(Sum.summarizeStrength(run({ hr: hrStream(440) }), { profile: { weightKg: 75, age: 50, sex: 'male',
    heightCm: 180 }, metOf }).kcal, s.kcal);
});

test('summarizeStrength: heart rate — gated readings, average, maximum, coverage of the running time, zone seconds', () => {
  const hr = { t: Array.from({ length: 440 }, (_, i) => i), hr: Array.from({ length: 440 }, (_, i) => (i < 200 ? 100 : 150)) };
  hr.hr[0] = 20;
  hr.hr[1] = 300;
  hr.hr[2] = null;
  const s = Sum.summarizeStrength(run({ hr }), { profile: PROFILE, metOf });
  near(s.avgHr, (197 * 100 + 240 * 150) / 437);
  assert.equal(s.maxHr, 150);
  near(s.hrCoverage, 437 / 440);
  assert.equal(s.profileMaxHr, 173, 'Tanaka from the age: 208 − 0.7 × 50');
  assert.deepEqual(s.hrZoneSecs, [197, 0, 0, 240, 0], '100 bpm under 60 % of 173; 150 bpm at 86.7 %');
  const own = Sum.summarizeStrength(run({ hr }), { profile: { ...PROFILE, maxHr: 190 }, metOf });
  assert.equal(own.profileMaxHr, 190);
  assert.deepEqual(own.hrZoneSecs, [197, 0, 240, 0, 0], 'the rider\'s own max: 150 bpm is 79 %');
  const noMax = Sum.summarizeStrength(run({ hr }), { profile: { weightKg: 75 }, metOf });
  assert.deepEqual([noMax.profileMaxHr, noMax.hrZoneSecs], [null, null]);
  const without = Sum.summarizeStrength(run(), { profile: PROFILE });
  assert.deepEqual([without.avgHr, without.maxHr, without.hrCoverage, without.hrZoneSecs], [null, null, null, null]);
  const junk = Sum.summarizeStrength(run({ hr: { t: [0, 1], hr: [null, 'x'] } }), { profile: PROFILE });
  assert.equal(junk.avgHr, null);
});

test('summarizeStrength: load — rated: 100 × active h × (RPE/10)²; unrated: RPE 3 / 5 / 7 by intensity, "est"', () => {
  const h = 430 / 3600;
  const est = Sum.summarizeStrength(run());
  near(est.load, 100 * h * 0.25);
  assert.equal(est.loadSource, 'est');
  const rated = Sum.summarizeStrength(run(), { rpe: 8 });
  near(rated.load, 100 * h * 0.64);
  assert.equal(rated.loadSource, 'rpe');
  near(Sum.summarizeStrength(record({ rpe: 6 })).load, 100 * h * 0.36, 1e-9);
  assert.equal(Sum.summarizeStrength(record({ rpe: 6 }), { rpe: 10 }).load, 100 * h, 'the rating given wins');
  for (const bad of [0, 11, '8', NaN]) assert.equal(Sum.summarizeStrength(run(), { rpe: bad }).loadSource, 'est', String(bad));
  // a cleared rating (rpe: null, as detail.js passes it) gives back the estimated load, even on a rated record;
  // left out, the record's own rating stands
  const cleared = Sum.summarizeStrength(record({ rpe: 6 }), { rpe: null });
  assert.equal(cleared.loadSource, 'est');
  near(cleared.load, 100 * h * 0.25);
  assert.equal(Sum.summarizeStrength(record({ rpe: 6 }), { rpe: undefined }).loadSource, 'rpe');
  assert.equal(Sum.summarizeStrength(record({ rpe: 6 }), { rpe: 0 }).loadSource, 'est', 'a rating out of range is none');
  assert.deepEqual(Sum.INTENSITY_RPE, { easy: 3, steady: 5, hard: 7 });
  near(Sum.summarizeStrength(run({ workout: { ...WORKOUT, intensity: 'hard' } })).load, 100 * h * 0.49);
  near(Sum.summarizeStrength(run({ workout: { ...WORKOUT, intensity: 'easy' } })).load, 100 * h * 0.09);
  near(Sum.summarizeStrength(run({ workout: { ...WORKOUT, intensity: 'brutal' } })).load, 100 * h * 0.25);
});

test('metKcal and keytelKcal', () => {
  near(Sum.metKcal(3.8, 75, 1640), 3.8 * 75 * (1640 / 3600));          // ≈ 129.8: spec-arch's "130"
  assert.equal(Sum.metKcal(3.8, 75, 0), 0);
  for (const args of [[0, 75, 60], [3.8, 0, 60], [3.8, 75, -1], [NaN, 75, 60], [3.8, null, 60], ['3.8', 75, 60]]) {
    assert.equal(Sum.metKcal(...args), null, JSON.stringify(args));
  }
  const input = { avgHr: 130, weightKg: 80, age: 40, sex: 'female', sec: 1200, heightCm: 170 };
  assert.equal(Sum.keytelKcal(input), kcalFromHr({ hr: 130, seconds: 1200, weightKg: 80, age: 40, sex: 'female', heightCm: 170 }));
  assert.equal(Sum.keytelKcal({ ...input, age: null }), null);
  assert.equal(Sum.keytelKcal({ ...input, weightKg: null }), null);
  assert.equal(Sum.keytelKcal({ ...input, avgHr: 250 }), null);
  assert.equal(Sum.keytelKcal({ ...input, sec: -5 }), null);
  assert.equal(Sum.keytelKcal(), null);
});

// ---- the saved record and the repair ------------------------------------------------------------------------------------

test('summarizeStrength: a saved record gives the same summary as the engine\'s result', () => {
  for (const opts of [{}, { profile: PROFILE, metOf }, { profile: PROFILE, metOf, rpe: 8 }]) {
    assert.deepEqual(Sum.summarizeStrength(record(), opts), Sum.summarizeStrength(run(), opts));
  }
  assert.deepEqual(Sum.summarizeStrength(record({ rpe: 4 })), Sum.summarizeStrength(run(), { rpe: 4 }));
  assert.deepEqual(Sum.summarizeStrength(record(), { profile: PROFILE, metOf, streams: hrStream(440) }),
    Sum.summarizeStrength(run({ hr: hrStream(440) }), { profile: PROFILE, metOf }));
});

test('summarizeStrength: anything else gives zeros, never a throw', () => {
  for (const raw of [null, undefined, 'x', [], {}, { sets: 'x' }, { strength: { sets: [null, 5, 'x'] } }]) {
    const s = Sum.summarizeStrength(raw);
    assert.deepEqual([s.elapsedSec, s.movingSec, s.workSec, s.restSec, s.sets, s.reps, s.volumeKg, s.loadSource],
      [0, 0, 0, 0, 0, 0, null, 'est'], JSON.stringify(raw));
  }
});

test('pairOf: the set\'s own word, its target\'s, else its item\'s load', () => {
  assert.equal(Sum.pairOf({ pair: true }, null), true);
  assert.equal(Sum.pairOf({ target: { pair: false } }, WORKOUT), false);
  assert.equal(Sum.pairOf({ ex: 'ex-a', block: 0, item: 0 }, WORKOUT), true);
  assert.equal(Sum.pairOf({ ex: 'ex-a', block: 0 }, WORKOUT), true, 'found by exercise');
  assert.equal(Sum.pairOf({ ex: 'ex-b', block: 0, item: 1 }, WORKOUT), false);
  assert.equal(Sum.pairOf({ ex: 'ex-a', block: 3 }, WORKOUT), false);
  assert.equal(Sum.pairOf(null, null), false);
});

test('needsRepair: a summary an older app rewrote as a ride\'s is spotted; rebuilding it settles it (idempotent)', () => {
  const opts = { profile: PROFILE, metOf, streams: hrStream(440) };
  const fresh = record();
  fresh.summary = Sum.summarizeStrength(fresh, opts);
  assert.equal(Sum.needsRepair(fresh), false, 'as saved');
  // what 1.5.0's "Recalculate all rides" did to a workout with a strap: metrics.summarize() over its streams,
  // keeping elapsedSec and pausedSec
  const old = { ...fresh, summary: summarize(hrStream(440), { weightKg: 75, maxHr: 173 },
    { elapsedSec: fresh.summary.elapsedSec, pausedSec: fresh.summary.pausedSec, rpe: null }) };
  assert.equal(old.summary.workSec, undefined);
  assert.equal(Sum.needsRepair(old), true);
  const repaired = { ...old, summary: Sum.summarizeStrength(old, opts) };
  assert.deepEqual(repaired.summary, fresh.summary, 'the pause kept by the old recalculation, the rest from the sets');
  assert.equal(Sum.needsRepair(repaired), false);
  assert.deepEqual(Sum.summarizeStrength(repaired, opts), repaired.summary, 'rebuilding again changes nothing');
  // a missing summary, a count or a time that disagrees with the sets
  assert.equal(Sum.needsRepair({ ...fresh, summary: null }), true);
  assert.equal(Sum.needsRepair({ ...fresh, summary: { ...fresh.summary, sets: 4 } }), true);
  assert.equal(Sum.needsRepair({ ...fresh, summary: { ...fresh.summary, reps: 31 } }), true);
  assert.equal(Sum.needsRepair({ ...fresh, summary: { ...fresh.summary, movingSec: 0 } }), true);
  assert.equal(Sum.needsRepair({ ...fresh, summary: { ...fresh.summary, movingSec: 431 } }), false, '1 s tolerance');
  assert.equal(Sum.needsRepair({ ...fresh, summary: { ...fresh.summary, movingSec: 432 } }), true);
  assert.equal(Sum.needsRepair({ ...fresh, summary: { ...fresh.summary, workSec: '150' } }), true);
  // never: other kinds, demo, a newer strength.v, no sets to rebuild from, not a record
  assert.equal(Sum.needsRepair({ ...old, kind: undefined }), false);
  assert.equal(Sum.needsRepair({ ...old, kind: 'cardio' }), false);
  assert.equal(Sum.needsRepair({ ...old, source: 'sim' }), false);
  assert.equal(Sum.needsRepair({ ...old, strength: { ...old.strength, v: 2 } }), false);
  assert.equal(Sum.needsRepair({ ...old, strength: { v: 1 } }), false);
  assert.equal(Sum.needsRepair({ ...old, strength: null }), false);
  for (const raw of [null, undefined, 'x', 7]) assert.equal(Sum.needsRepair(raw), false);
});

// 4.17.1 "Solid underneath", the recordings: right kilometre times after a locked phone or a tunnel, an end that is the
// pause's, the lap's own number, a raised goal, "Use next time" as shown, a session part that claims only its own, the
// belt that stops with Pause. Made-up tracks and workouts. Run: node --test tests/c-ride-4-17-1.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { OutdoorRecorder } from '../js/outdoor/outdoor-recorder.js';
import { MachineRecorder } from '../js/machine/machine-recorder.js';
import { CueEngine } from '../js/ride/cues.js';
import { COMBO_LIMITS, partTag } from '../js/core/combo.js';
import { applyNext, nextTimes, topDose } from '../js/train/strength-progress.js';
import { validateStrengthWorkout } from '../js/core/strength.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const near = (a, b, d, what) => assert.ok(Math.abs(a - b) <= d, `${what}: ${a}, expected ${b} ± ${d}`);

/** A recorder on a made-up clock. go(): `sec` seconds at `mps`; what the phone gives in them: fixes, steps, a running page. */
function trip(sport, { t0 = 1_000_000 } = {}) {
  const x = { now: t0, m: 0 };
  x.r = new OutdoorRecorder({ sport, now: () => x.now });
  x.r.start(t0);
  x.fix = (extra = {}) => x.r.addFix({ t: x.now, lat: 47 + x.m / 111_195, lon: 8, acc: 5, ...extra });
  x.go = (sec, mps, { gps = true, page = true, steps = null, alt } = {}) => {
    for (let i = 0; i < sec; i++) {
      for (let k = 0; page && steps !== null && k < 50; k++) {
        const at = x.now + k * 20;
        x.r.addMotion(at, 0, 0, 9.81 + (steps ? 3 * Math.sin((2 * Math.PI * 1.9 * at) / 1000) : 0));
      }
      x.now += 1000;
      x.m += mps;
      if (page && gps) x.fix(alt === undefined ? {} : { alt });
      if (page) x.r.tick(x.now);
    }
    return x;
  };
  return x;
}

test('C3: a run with the phone locked for 7 minutes over a kilometre mark: each kilometre gets its own time', () => {
  const { r, now } = trip('run').go(200, 3).go(420, 3, { page: false }).go(380, 3);
  const { record } = r.finish(now);
  near(record.summary.distanceM, 3000, 12, 'distance');
  near(record.summary.movingSec, 1000, 12, 'moving time');
  for (const s of record.outdoor.splits.slice(0, 2)) near(s.sec, 333, 8, `kilometre ${s.n}`);
  assert.equal(record.outdoor.splits.reduce((sum, s) => sum + s.sec, 0), record.summary.movingSec, 'no second lost');
  near(record.summary.maxSpeedKmh, 10.8, 0.6, 'fastest');
  assert.equal(record.outdoor.gaps.length, 1);
  assert.equal(record.outdoor.gaps[0].moving, true);
});

test('C3: a page that wakes with the position it was locked with: that one says nothing of the gap', () => {
  for (const late of [0, 2000]) {
    const x = trip('run').go(200, 3);
    const locked = { t: x.now + late, lat: 47 + x.m / 111_195 };   // where and when the page was frozen
    x.go(420, 3, { page: false });
    assert.equal(x.fix(locked), 'stale');
    x.go(380, 3);
    const { record } = x.r.finish(x.now);
    near(record.summary.movingSec, 1000, 12, 'moving time');
    for (const s of record.outdoor.splits.slice(0, 2)) near(s.sec, 333, 8, `kilometre ${s.n}`);
    near(record.summary.maxSpeedKmh, 10.8, 0.6, 'fastest');
  }
  // a phone whose positions carry no true time is heard all the same
  const x = trip('run').go(200, 3).go(420, 3, { page: false });
  assert.deepEqual([1, 2, 3].map(() => x.fix({ t: 5 })), ['stale', 'stale', 'stale']);
  assert.notEqual(x.fix({ t: 5 }), 'stale');
});

test('C3: 90 seconds in a tunnel on a ride, the page running: the time counts, no wild top speed', () => {
  const { r, now } = trip('ride').go(300, 6).go(90, 6, { gps: false }).go(300, 6);
  const { record, streams } = r.finish(now);
  near(record.summary.movingSec, 690, 8, 'moving time');
  near(record.summary.avgSpeedKmh, 21.6, 0.4, 'average');
  near(record.summary.maxSpeedKmh, 21.6, 1, 'fastest');
  assert.deepEqual(record.outdoor.gaps, [], 'the screen was never off');
  assert.ok(streams.t.length > 590, 'the map and the curve go on right after it');
});

test('C3: a position only every 20 seconds: never more time than went by, the route still drawn', () => {
  const x = trip('ride');
  for (let i = 0; i < 20; i++) x.go(19, 6, { gps: false }).go(1, 6);
  assert.ok(x.r.movingSec <= 400 && x.r.movingSec >= 370, `moving ${x.r.movingSec}`);
  assert.ok(x.r.s.lat.filter((v) => v !== null).length > 60);
});

test('C3: sitting still for ten minutes is not moving time, whatever the phone does meanwhile', () => {
  const sit = (opts) => {
    const x = trip('walk').go(120, 1.4);
    const before = x.r.movingSec;
    x.go(600, 0, opts).go(1, 0);
    return x.r.movingSec - before;
  };
  assert.ok(sit({}) <= 12, 'positions coming in');
  assert.ok(sit({ page: false }) <= 12, 'locked');
  assert.ok(sit({ gps: false }) <= 12, 'indoors, no position');
  // indoors with the page open and a step counter: up and away afterwards, only the walk counts
  const x = trip('walk').go(120, 1.4, { steps: true });
  const before = x.r.movingSec;
  x.go(600, 0, { gps: false, steps: false }).go(200, 1.4, { gps: false, steps: true }).go(60, 1.4, { steps: true });
  near(x.r.movingSec - before, 260, 15, 'the walk after the break');
  assert.ok(x.r.maxSpeed < 2.5, `fastest ${x.r.maxSpeed} m/s`);
});

test('C3: a pause before the gap, a gap at the very start, one at the very end', () => {
  const a = trip('walk').go(120, 1.4);
  a.r.pause();
  const held = a.r.movingSec;
  a.go(600, 1.4, { page: false });
  a.r.resume();
  a.go(1, 1.4).go(300, 1.4, { page: false }).go(60, 1.4);
  near(a.r.movingSec - held, 361, 14, 'only what came after Resume');
  near(a.r.distanceM, 120 * 1.4 + 361 * 1.4, 12, 'metres');

  const b = trip('walk').go(200, 1.4, { page: false }).go(120, 1.4);   // locked before the first position
  near(b.r.distanceM, 168, 10, 'no metres from nowhere');
  near(b.r.movingSec, 120, 14, 'nor time');

  const c = trip('walk').go(120, 1.4);
  const moving = c.r.movingSec;
  c.go(300, 1.4, { page: false });
  const { record } = c.r.finish(c.now);
  assert.equal(record.summary.movingSec, moving, 'nothing known after the last position');
  assert.equal(record.summary.elapsedSec, 420);
});

test('C3: locked twice before a position comes: one gap, all of it counted', () => {
  const x = trip('run').go(60, 3).go(100, 3, { page: false });
  x.r.tick(x.now);
  x.go(100, 3, { page: false });
  x.r.tick(x.now);
  x.go(30, 3);
  near(x.r.movingSec, 290, 12, 'moving time');
  assert.equal(x.r.gaps.length, 1);
  assert.ok(x.r.gaps[0].toSec - x.r.gaps[0].fromSec >= 199);
});

test('C3: a walk found again the next day ends when it ended, and goes on right after Resume', () => {
  const x = trip('walk').go(1200, 1.4);
  const snap = JSON.parse(JSON.stringify(x.r.snapshot()));
  x.now += 20 * 3600_000;
  const back = () => OutdoorRecorder.restore(snap, { now: () => x.now });
  const { record } = back().finish();
  assert.equal(record.summary.elapsedSec, 1200);
  assert.equal(record.endedAt, record.startedAt + 1_200_000);
  const r = back();
  r.resume();
  const was = r.movingSec;
  x.r = r;
  x.go(60, 1.4);
  near(r.movingSec - was, 60, 12, 'the 20 hours are no moving time');
});

test('C3: a pause in the middle still counts in the total time; a lift while paused is no climb', () => {
  const x = trip('walk').go(300, 1.4, { alt: 400 });
  x.r.pause();
  x.now += 600_000;
  x.r.resume();
  x.go(300, 1.4, { alt: 900 });
  const { record } = x.r.finish(x.now);
  assert.equal(record.summary.elapsedSec, 1200);
  assert.equal(record.summary.climbM, 0);
});

test('C3: a treadmill session finished the next day ends when it was paused', () => {
  let now = 5_000_000;
  const r = new MachineRecorder({ type: 'treadmill', now: () => now });
  r.start(now);
  for (let i = 0; i < 1800; i++) {
    now += 1000;
    r.addReading({ speed: 9 }, now);
    r.tick(now);
  }
  r.pause();
  now += 12 * 3600_000;
  const { record } = r.finish(now);
  assert.equal(record.summary.elapsedSec, 1800);
  assert.equal(record.endedAt, 5_000_000 + 1_800_000);
});

// ---- C4 ---------------------------------------------------------------------------------------------------------------

function cueRig(goal) {
  let now = 1_000_000;
  const engine = new CueEngine({ now: () => now });
  const cues = [];
  engine.on('cue', (c) => cues.push(c));
  engine.configure({ goal, ftp: 200, units: 'metric', voiceEvery: 'lap', weekBaseSec: 0, weeklyGoalSec: null });
  const st = { movingSec: 0, distanceM: 0, kcal: 0, lapCount: 1, lap: { index: 1 }, prevLap: null };
  engine.onEvent('state', { state: 'riding', reason: null });
  return { engine, cues, st, ride(sec) {
    for (let i = 0; i < sec; i++) {
      now += 1000;
      st.movingSec += 1;
      engine.onSample({ ...st });
      engine.onTick({ ...st });
    }
  } };
}

test('C4: the lap message says the lap page\'s number, also after a lap was deleted or the laps split again', () => {
  const x = cueRig(null);
  const lap = (index) => {
    x.ride(60);
    x.st.lapCount += 1;
    x.engine.onEvent('lap', { index, manual: true });
    x.ride(3);
    return x.cues.filter((c) => c.kind === 'lap').at(-1).toast.params.n;
  };
  assert.equal(lap(1), 1);
  assert.equal(lap(2), 2);
  assert.equal(lap(2), 2, 'one deleted: lap 2 again');
  assert.equal(lap(9), 9, 'split again into more');
  assert.equal(lap(undefined), 10, 'no number: the next one');
});

test('C4: a goal reached, then raised: the new one is said too; one already passed stays silent', () => {
  const x = cueRig({ type: 'time', value: 600 });
  const goals = () => x.cues.filter((c) => c.kind === 'goal').length;
  x.ride(700);
  assert.equal(goals(), 1);
  x.engine.configure({ goal: { type: 'time', value: 1200 } });
  x.ride(600);
  assert.equal(goals(), 2);
  x.engine.configure({ goal: { type: 'time', value: 900 } });
  x.ride(300);
  assert.equal(goals(), 2);
});

test('C4: the lap race knows the raced lap by where it starts and ends, not only by its number', () => {
  assert.match(read('js/ui/race.js'), /const key = `[^`]*\$\{raced\.startIdx\}\|\$\{raced\.endIdx\}`/);
});

test('C4: a session part claims only its own workout, begun within 6 hours', () => {
  const def = (part) => ({ id: 'run-abc', index: 0, count: 2, phase: 'part', partAt: 1_000_000,
    def: { id: 'cm-sam', name: 'Mix', parts: [part, { kind: 'bike' }] } });
  const core = def({ kind: 'strength', workout: { id: 'st-core-10' } });
  const done = (id, startedAt = 1_050_000) => ({ kind: 'strength', startedAt, strength: { workout: { id } } });
  assert.ok(partTag(core, done('st-core-10')));
  assert.equal(partTag(core, done('st-stretch')), null, 'another workout');
  const late = 1_000_000 + COMBO_LIMITS.partStaleMs + 1000;
  assert.equal(partTag(core, done('st-core-10', late)), null, 'a day later');
  const outside = def({ kind: 'outdoor', sport: 'walk' });
  assert.ok(partTag(outside, { kind: 'outdoor', startedAt: 1_050_000 }));
  assert.equal(partTag(outside, { kind: 'outdoor', startedAt: late }), null);
});

const ownWorkout = (items) => validateStrengthWorkout({ id: 'sw-sam1', name: "Sam's core",
  blocks: [{ kind: 'main', format: 'sets', items }] });
const setOf = (ex, i, value, mode = 'reps') => ({ i, ex, mode, side: null, status: 'done', away: false, t0: i * 30, t1: i * 30 + 20,
  reps: mode === 'reps' ? value : null, sec: mode === 'time' ? value : 0, target: mode === 'reps' ? { reps: value } : { sec: value } });
const run = (sets) => nextTimes({ kind: 'strength', strength: { workout: { id: 'sw-sam1' }, sets } }).filter((d) => d.up);

test('C4: "Use next time" saves the dose the card shows: a ladder, and a run done with another dose', () => {
  const w = ownWorkout([{ ex: 'push-up', mode: 'reps', reps: 10, ladder: [10, 8, 6], sets: 3 },
    { ex: 'plank', mode: 'time', sec: 30, sets: 2 }]);
  const doses = run([setOf('push-up', 0, 10), setOf('push-up', 1, 8), setOf('push-up', 2, 6),
    setOf('plank', 3, 45, 'time'), setOf('plank', 4, 45, 'time')]);
  assert.deepEqual(doses.map((d) => d.next), [11, 50]);
  const next = applyNext(w, doses);
  assert.deepEqual(next.blocks[0].items[0].ladder, [11, 9, 7]);
  assert.equal(next.blocks[0].items[1].sec, 50);
  assert.deepEqual(next.blocks[0].items.map(topDose), doses.map((d) => d.next), 'the card then reads "Saved"');
  assert.equal(applyNext(next, doses), null, 'a second time changes nothing');
});

test('C4: several items of one exercise keep their difference; an easier run never lowers the workout', () => {
  const w = ownWorkout([{ ex: 'push-up', mode: 'reps', reps: 12, sets: 3 }, { ex: 'push-up', mode: 'reps', reps: 8, sets: 1 }]);
  const at = (v) => applyNext(w, run([setOf('push-up', 0, v)]));
  assert.deepEqual(at(15).blocks[0].items.map((x) => x.reps), [16, 12]);
  assert.equal(at(9), null);
});

// ---- C5, S1, S2 ---------------------------------------------------------------------------------------------------------

test('C5: Pause and Discard stop the belt whatever its speed reads', () => {
  const src = read('js/ui/machine-run.js');
  const body = (name) => src.slice(src.indexOf(`function ${name}(`)).split('\n}')[0];
  for (const name of ['pauseMachine', 'discardMachine']) {
    assert.match(body(name), /if \(beltReady\(\)\)/, name);
    assert.doesNotMatch(body(name), /lastReading/, name);
  }
});

test('S1: the outdoor page never shows, so never ends, a session that is done', () => {
  assert.match(read('js/ui/combo-run.js'), /\(c\.phase !== 'done' \|\| where !== 'outdoor'\)/);
});

test('C3: the map\'s half sentence about OpenStreetMap stands in About & privacy, in three languages', async () => {
  for (const lang of ['en', 'fr', 'de']) {
    const { STRINGS } = await import(`../js/i18n/${lang}.js`);
    assert.match(STRINGS['map.privacy'], /OpenStreetMap/, lang);
    assert.ok(STRINGS['out.routeNote'].length < 50, lang);
  }
  assert.match(read('js/ui/views/settings.js'), /t\('map\.privacy'\)/);
});

// Unit tests for js/train/strength-cues.js (2.0 F3; PLAN §3.12, §4.7, UX_SPEC §7.37, §9.24): what the rider hears and
// feels during a workout — the get-ready line, the 3-2-1 (only before countdowns of 5 s or more, and in lead-ins), a
// set's start line with its tone, "Switch sides.", the rest line with what comes next, halfway and 10 s left, the round
// and last-set prefixes, done, paused / resumed and the idle pause; reps never counted aloud; nothing while hidden; a cue
// processed more than 2.5 s late plays nothing; keys and typed params only (strings.speech renders them); state() /
// restore() replay nothing; the F3 block of js/i18n/en.js against UX §9.24. Run: node --test tests/strength-cues.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STRENGTH_CUE_RULES, STRENGTH_CUE_KINDS, StrengthCues, spokenName, spokenTime } from '../js/train/strength-cues.js';
import { STRENGTH_EVENTS } from '../js/train/strength-run.js';
import { STRINGS, speech } from '../js/ui/strings.js';
import { rig, workoutOf, makeRider } from './strength-rig.mjs';

const NAMES = { 'push-up': 'push-ups', plank: 'plank', 'side-plank': 'side plank', lunge: 'lunges', squat: 'squats',
  jack: 'jumping jacks' };

/** A recorder with its cues wired the way js/ui/strength-audio.js will: events and the 250 ms stats. */
function wired(workout, defaults = {}, cfg = {}) {
  const r = rig({ workout, defaults: { prepSec: 10, ...defaults } });
  const cues = new StrengthCues({ now: () => r.clock.now });
  cues.configure({ nameOf: (ex) => NAMES[ex] ?? ex, ...cfg });
  const out = [];
  cues.on('cue', (c) => out.push(c));
  for (const type of STRENGTH_EVENTS) r.rec.on(type, (p) => cues.onEvent(type, p));
  const say = (c) => (c.say ? speech(c.say.key, c.say.params) : '');
  return {
    r, cues, out,
    /** Drive with the player's 250 ms loop feeding onTick (and an optional rider). */
    run(sec, { rider = null, ...opts } = {}) {
      r.run(sec, { ...opts, rider: (rec, s) => { rider?.(rec, s); cues.onTick(rec.stats()); } });
    },
    lines() { return out.map((c) => [c.kind, c.tone, say(c)]); },
    at(c) { return (c.at - r.rec.startedAt) / 1000; },
  };
}

// ---- the rules and the helpers -------------------------------------------------------------------------------------

test('STRENGTH_CUE_RULES and the cue kinds', () => {
  assert.equal(STRENGTH_CUE_RULES.staleSec, 2.5);
  assert.deepEqual([...STRENGTH_CUE_RULES.countdown], [3, 2, 1]);
  assert.equal(STRENGTH_CUE_RULES.countdownMinSec, 5);
  assert.equal(STRENGTH_CUE_RULES.halfMinSec, 30);
  assert.equal(STRENGTH_CUE_RULES.fitMarginSec, 3.5);
  assert.deepEqual([...STRENGTH_CUE_RULES.stepHaptic], [40, 60, 40]);
  assert.deepEqual([...STRENGTH_CUE_RULES.doneHaptic], [80, 60, 80]);
  assert.ok(Object.isFrozen(STRENGTH_CUE_RULES));
  assert.deepEqual([...STRENGTH_CUE_KINDS], ['ready', 'count', 'start', 'switch', 'rest', 'half', 'ten', 'done', 'paused',
    'resumed', 'idle']);
});

test('spokenTime: seconds, whole minutes, minutes and seconds in two parts', () => {
  assert.deepEqual(spokenTime(45), { sec: 45 });
  assert.deepEqual(spokenTime(120), { sec: 120 });
  assert.deepEqual(spokenTime(90), { key: 'sp.say.duration', params: { minutes: { sec: 60 }, seconds: { sec: 30 } } });
  assert.equal(spokenTime(-1), null);
  assert.equal(spokenTime(NaN), null);
  assert.equal(speech('sp.say.restOnly', { time: spokenTime(90) }), 'Rest, 1 minute 30 seconds.');
  assert.equal(speech('sp.say.restOnly', { time: spokenTime(45) }), 'Rest, 45 seconds.');
  assert.equal(speech('sp.say.restOnly', { time: spokenTime(3600) }), 'Rest, 1 hour.');
});

test('spokenName: your own exercise as typed, else ex.<id>.voice when the dictionary has it, else ex.<id>.name', () => {
  const workout = { exercises: [{ id: 'cx-towel', name: '  Towel row ' }] };
  assert.equal(spokenName('cx-towel', workout), 'Towel row');
  assert.deepEqual(spokenName('no-such-exercise'), { key: 'ex.no-such-exercise.name' });
  for (const key of Object.keys(STRINGS).filter((k) => /^ex\.[a-z0-9-]+\.voice$/.test(k))) {
    const id = key.split('.')[1];
    assert.deepEqual(spokenName(id), { key }, id);
  }
  for (const key of Object.keys(STRINGS).filter((k) => /^ex\.[a-z0-9-]+\.name$/.test(k))) {
    const id = key.split('.')[1];
    assert.ok(speech(spokenName(id).key), `${id} is spoken`);
  }
  assert.equal(spokenName(''), null);
});

// ---- the cue stream --------------------------------------------------------------------------------------------------

test('a workout\'s cues: get ready, 3-2-1, the set\'s start, the rest with what comes next, the last set, done', () => {
  const w = wired(workoutOf([{ ex: 'push-up', mode: 'reps', reps: 12, sets: 3, restSec: 45 },
    { ex: 'plank', mode: 'time', sec: 30, sets: 1, restSec: 30 }]));
  w.r.rec.start();
  w.run(400, { rider: makeRider({ repSec: 15 }) });
  assert.deepEqual(w.lines(), [
    ['ready', null, 'Get ready. First: push-ups, 12 reps.'],
    ['count', 'count', ''], ['count', 'count', ''], ['count', 'count', ''],
    ['start', 'step', 'push-ups, 12 reps.'],
    ['rest', 'rest', 'Rest, 45 seconds. Next: push-ups, 12.'],
    ['count', 'count', ''], ['count', 'count', ''], ['count', 'count', ''],
    ['start', 'step', 'Set 2 of 3. push-ups, 12.'],
    ['rest', 'rest', 'Rest, 45 seconds. Next: push-ups, 12.'],
    ['count', 'count', ''], ['count', 'count', ''], ['count', 'count', ''],
    ['start', 'step', 'Last set. push-ups, 12 reps.'],
    ['rest', 'rest', 'Rest, 45 seconds. Next: plank, 30 seconds.'],
    ['count', 'count', ''], ['count', 'count', ''], ['count', 'count', ''],
    ['start', 'go', 'plank, 30 seconds. Go.'],
    ['half', null, 'Halfway.'],
    ['ten', null, '10 seconds.'],
    ['done', 'done', 'Workout done. 3 minutes.'],
  ]);
  assert.equal(w.r.stats().clockSec, 220, '3:40 is said in whole minutes');
  const at = w.out.map((c) => w.at(c));
  assert.deepEqual(at.slice(0, 5), [0, 7, 8, 9, 10], 'the 3-2-1 in the get-ready\'s last 3 s, the set at 10 s');
  const start = w.out.find((c) => c.kind === 'start');
  assert.deepEqual(start.haptic, [40, 60, 40]);
  assert.deepEqual(start.announce, { key: start.say.key, params: start.say.params }, '#sr-live says a set\'s start');
  assert.equal(w.out.find((c) => c.kind === 'count').announce, null, 'never the countdown seconds');
  assert.deepEqual(w.out.at(-1).haptic, [80, 60, 80]);
  assert.equal(w.out.find((c) => c.kind === 'ready').announce, null);
});

test('the 3-2-1: only before a get-ready, rest or switch of 5 s or more; a short rest is followed by a lead-in instead', () => {
  const w = wired(workoutOf([{ ex: 'squat', mode: 'reps', reps: 5, sets: 1, restSec: 4 },
    { ex: 'jack', mode: 'time', sec: 20, sets: 1, restSec: 4 }, { ex: 'lunge', mode: 'reps', reps: 5, sets: 1 }]),
  { prepSec: 0 });
  w.r.rec.start();
  w.run(80, { rider: makeRider({ repSec: 6 }) });
  const kinds = w.out.map((c) => `${w.at(c)}:${c.kind}`);
  assert.deepEqual(kinds, ['0:start', '6:rest', '10:count', '11:count', '12:count', '13:start', '33:rest', '37:start',
    '43:done'], 'the 4 s rest has no 3-2-1; the timed set has its lead-in (3-2-1 at 10–12 s); a rep set needs none');
  assert.equal(w.out.find((c) => c.kind === 'rest').say.fitSec, 3.5,
    'a 4 s rest has no 3-2-1 (the lead-in comes after it): its line may take up to 0.5 s before it ends');
});

test('fitSec (2.0 F3 check): a rest too short for a 3-2-1 keeps its time to 0.5 s before it ends, so a short line fits', () => {
  const w = wired(workoutOf([{ ex: 'squat', mode: 'reps', reps: 5, sets: 2, restSec: 3 },
    { ex: 'plank', mode: 'time', sec: 20, sets: 1, restSec: 5 }, { ex: 'lunge', mode: 'reps', reps: 5, sets: 1 }]),
  { prepSec: 0 });
  w.r.rec.start();
  w.run(120, { rider: makeRider({ repSec: 6 }) });
  const rests = w.out.filter((c) => c.kind === 'rest').map((c) => c.say);
  assert.deepEqual(rests.map((s) => s.fitSec), [2.5, 2.5, 1.5], '3 s → 2.5 s (twice); 5 s (ends in a 3-2-1) → 1.5 s');
  // at 15 characters a second the 3 s rest still says what comes next (33 characters in 2.2 s; with 3 s − 3.5 s for a
  // 3-2-1 it does not have, not even "Next: squats." fitted)
  const fits = (say) => [say.key, say.short, say.min].find((k) => speech(k, say.params).length / 15 <= say.fitSec);
  assert.equal(speech(fits(rests[0]), rests[0].params), 'Rest, 3 seconds. Next: squats, 5.');
  assert.equal(speech(fits(rests[2]), rests[2].params), 'Rest. Next: lunges.', 'a 5 s rest: the short line before its 3-2-1');
  assert.equal(STRENGTH_CUE_RULES.fitEndSec, 0.5);
});

test('±15 s in a rest\'s last seconds (2.0 F3 check): the longer rest still ends in a whole 3-2-1', () => {
  const w = wired(workoutOf([{ ex: 'squat', mode: 'reps', reps: 5, sets: 2, restSec: 20 }]), { prepSec: 0 });
  w.r.rec.start();
  w.run(5);
  w.r.rec.completeSet();
  w.run(19.4);   // 1 s left: the 3, 2 and 1 have played
  assert.equal(w.r.stats().remainingSec, 1);
  assert.equal(w.out.filter((c) => c.kind === 'count').length, 3);
  w.r.rec.addRest(15);
  w.run(16);
  const counts = w.out.filter((c) => c.kind === 'count').map((c) => w.at(c));
  assert.deepEqual(counts, [22, 23, 24, 37, 38, 39], 'a new 3-2-1 before the set that now starts at 40 s');
  assert.equal(w.out.at(-1).kind, 'start');
  assert.equal(w.at(w.out.at(-1)), 40);
});

test('halfway and 10 s left only in timed sets of 30 s or more, once each (a pause does not repeat them; a restart does)', () => {
  const w = wired(workoutOf([{ ex: 'plank', mode: 'time', sec: 40, sets: 1, restSec: 10 },
    { ex: 'jack', mode: 'time', sec: 20, sets: 1, restSec: 10 }]), { prepSec: 5 });
  w.r.rec.start();
  w.run(5 + 21);
  w.r.rec.pause();
  w.run(10);
  w.r.rec.resume();
  w.run(3);
  w.run(20);
  const plank = w.lines().filter(([k]) => k === 'half' || k === 'ten');
  assert.deepEqual(plank, [['half', null, 'Halfway.'], ['ten', null, '10 seconds.']]);
  assert.deepEqual(w.out.filter((c) => c.kind === 'half').map((c) => w.at(c)), [25]);
  w.run(10 + 20);
  assert.equal(w.out.filter((c) => c.kind === 'half').length, 1, 'a 20 s set has neither');
  // Back restarts the plank: its marks play again
  const w2 = wired(workoutOf([{ ex: 'plank', mode: 'time', sec: 30, sets: 1 }]), { prepSec: 5 });
  w2.r.rec.start();
  w2.run(5 + 16);
  w2.r.rec.back();
  w2.run(3 + 16);
  assert.equal(w2.out.filter((c) => c.kind === 'half').length, 2);
  assert.deepEqual(w2.out.filter((c) => c.kind === 'start').map((c) => c.say?.key ?? null), ['sp.say.time', 'sp.say.time']);
});

test('after a pause a timed set goes on with a 3-2-1 and a go tone (no start line again)', () => {
  const w = wired(workoutOf([{ ex: 'plank', mode: 'time', sec: 30, sets: 1 }]), { prepSec: 5 });
  w.r.rec.start();
  w.run(5 + 8);
  w.r.rec.pause();
  w.run(4);
  w.r.rec.resume();
  w.run(3.5);
  const tail = w.lines().slice(-6);
  assert.deepEqual(tail, [['paused', 'pause', 'Paused.'], ['resumed', 'resume', 'Resumed.'], ['count', 'count', ''],
    ['count', 'count', ''], ['count', 'count', ''], ['start', 'go', '']]);
  assert.deepEqual(w.out.find((c) => c.kind === 'paused').haptic, [10]);
});

test('switch sides: the switch of a timed per-side set, and a rep set\'s right side straight after Done', () => {
  const w = wired(workoutOf([{ ex: 'side-plank', mode: 'time', sec: 15, sets: 1, restSec: 10, perSide: true },
    { ex: 'lunge', mode: 'reps', reps: 8, sets: 1, perSide: true }]), { prepSec: 5 });
  w.r.rec.start();
  w.run(120, { rider: makeRider({ repSec: 10 }) });
  const lines = w.lines().filter(([k]) => k !== 'count');
  assert.deepEqual(lines, [
    ['ready', null, 'Get ready. First: side plank, 15 seconds.'],
    ['start', 'go', 'side plank, 15 seconds. Go.'],
    ['switch', 'step', 'Switch sides.'],
    ['start', 'go', 'side plank, 15 seconds. Go.'],
    ['rest', 'rest', 'Rest, 10 seconds. Next: lunges, 8.'],
    ['start', 'step', 'lunges, 8 reps.'],
    ['switch', 'step', 'Switch sides.'],
    ['done', 'done', 'Workout done. 1 minute.'],
  ]);
  // a right side done again (Back from its rest) has its start line, not "Switch sides."
  const back = wired(workoutOf([{ ex: 'lunge', mode: 'reps', reps: 8, sets: 1, restSec: 20, perSide: true },
    { ex: 'squat', mode: 'reps', reps: 8, sets: 1 }]), { prepSec: 0 });
  back.r.rec.start();
  back.run(5);
  back.r.rec.completeSet();
  back.run(5);
  back.r.rec.completeSet();
  back.run(3);
  back.r.rec.back();
  assert.deepEqual(back.lines().map(([k]) => k), ['start', 'switch', 'rest', 'start']);
  assert.equal(back.lines().at(-1)[2], 'lunges, 8 reps.');
  // rep sets that end on their own: a 5 s switch between the sides, with its 3-2-1
  const auto = wired(workoutOf([{ ex: 'lunge', mode: 'reps', reps: 5, sets: 1, perSide: true }]),
    { prepSec: 5, repSets: 'auto' });
  auto.r.rec.start();
  auto.run(60);
  assert.deepEqual(auto.lines().map(([k, tone]) => `${k}:${tone}`), ['ready:null', 'count:count', 'count:count', 'count:count',
    'start:go', 'switch:step', 'count:count', 'count:count', 'count:count', 'start:go', 'done:done']);
});

test('a new round and the last set lead the start line; the rest before a round says what comes next', () => {
  const w = wired(workoutOf([{ ex: 'squat', mode: 'reps', reps: 10, sets: 1, restSec: 10 },
    { ex: 'plank', mode: 'time', sec: 20, sets: 1, restSec: 10 }], { rounds: 3, roundRestSec: 30 }), { prepSec: 5 });
  w.r.rec.start();
  w.run(300, { rider: makeRider({ repSec: 8 }) });
  const starts = w.out.filter((c) => c.kind === 'start').map((c) => speech(c.say.key, c.say.params));
  assert.deepEqual(starts, ['squats, 10 reps.', 'plank, 20 seconds. Go.', 'Round 2 of 3. squats, 10 reps.',
    'plank, 20 seconds. Go.', 'Round 3 of 3. squats, 10 reps.', 'plank, 20 seconds. Go.']);
  const rests = w.out.filter((c) => c.kind === 'rest').map((c) => speech(c.say.key, c.say.params));
  assert.equal(rests[1], 'Rest, 30 seconds. Next: squats, 10.');
});

test('the shorter forms render too, and fitSec says how long a rest\'s or get-ready\'s line may take', () => {
  const w = wired(workoutOf([{ ex: 'push-up', mode: 'reps', reps: 10, sets: 2, restSec: 6 },
    { ex: 'plank', mode: 'time', sec: 30, sets: 1, restSec: 90 }, { ex: 'squat', mode: 'reps', reps: 5 }]), { prepSec: 15 });
  w.r.rec.start();
  w.run(300, { rider: makeRider({ repSec: 10 }) });
  const rest = w.out.filter((c) => c.kind === 'rest');
  assert.deepEqual(rest.map((c) => c.say.fitSec), [2.5, 2.5, 86.5]);
  const short = rest[0].say;
  assert.equal(speech(short.key, short.params), 'Rest, 6 seconds. Next: push-ups, 10.');
  assert.equal(speech(short.short, short.params), 'Rest. Next: push-ups.');
  assert.equal(speech(short.min, short.params), 'Next: push-ups.');
  assert.equal(speech(rest[2].say.key, rest[2].say.params), 'Rest, 1 minute 30 seconds. Next: squats, 5.');
  const ready = w.out.find((c) => c.kind === 'ready').say;
  assert.equal(ready.fitSec, 11.5);
  assert.equal(speech(ready.short, ready.params), 'Get ready. First: push-ups.');
  assert.equal(speech(ready.min, ready.params), 'Get ready.');
  const time = w.out.find((c) => c.kind === 'start' && c.say.key === 'sp.say.time').say;
  assert.equal(speech(time.short, time.params), 'plank. Go.');
  assert.equal(speech(time.min, time.params), 'Go.');
  const done = w.out.at(-1).say;
  assert.equal(speech(done.short, done.params), 'Workout done.');
});

test('reps are never counted aloud: during a rep set nothing is said until it ends', () => {
  const w = wired(workoutOf([{ ex: 'push-up', mode: 'reps', reps: 20, sets: 1 }]), { prepSec: 0 });
  w.r.rec.start();
  w.run(60);
  assert.deepEqual(w.lines(), [['start', 'step', 'push-ups, 20 reps.']]);
});

// ---- paused, idle ----------------------------------------------------------------------------------------------------------

test('paused and resumed by a tap; the idle pause says "Still there? Paused."; a restore says nothing', () => {
  const w = wired(workoutOf([{ ex: 'push-up', mode: 'reps', reps: 10, sets: 1 }]), { prepSec: 0 });
  w.r.rec.start();
  w.run(5);
  w.r.rec.pause();
  w.run(5);
  w.r.rec.resume();
  w.run(300);
  assert.deepEqual(w.lines().slice(1), [['paused', 'pause', 'Paused.'], ['resumed', 'resume', 'Resumed.'],
    ['idle', 'pause', 'Still there? Paused.']]);
  const snap = w.r.rec.snapshot();
  w.out.length = 0;
  w.r.rec.loadSnapshot(snap, { now: w.r.now });
  assert.deepEqual(w.out, []);
});

// ---- nothing while hidden, nothing late ---------------------------------------------------------------------------------

test('nothing plays while the page is hidden (throttled ticks still fire events), and nothing processed late', () => {
  const w = wired(workoutOf([{ ex: 'push-up', mode: 'reps', reps: 10, sets: 2, restSec: 30 },
    { ex: 'plank', mode: 'time', sec: 30, sets: 1, restSec: 20 }]), { prepSec: 0 });
  w.r.rec.start();
  w.run(10);
  w.r.rec.completeSet();
  const before = w.out.length;
  w.run(120, { hidden: [{ from: 0, to: 120, regime: 'throttled' }] });
  assert.ok(w.r.events.filter((e) => e.type === 'step').length > 2, 'the engine went on while hidden');
  assert.equal(w.out.length, before + 1, 'only the rest line said before the page hid');
  // the end, or an idle pause, while hidden (ticks still coming): no "Workout done.", no "Still there? Paused."
  const end = wired(workoutOf([{ ex: 'plank', mode: 'time', sec: 20, sets: 1 }]), { prepSec: 0 });
  end.r.rec.start();
  end.run(4);   // past its 3-2-1 lead-in: the plank runs
  const k = end.out.length;
  end.run(60, { hidden: [{ from: 0, to: 60, regime: 'throttled' }] });
  assert.equal(end.r.stats().phase, 'complete');
  assert.equal(end.out.length, k, 'the workout ended while hidden: silent');
  const idle = wired(workoutOf([{ ex: 'push-up', mode: 'reps', reps: 10, sets: 1 }]), { prepSec: 0 });
  idle.r.rec.start();
  const j = idle.out.length;
  idle.run(400, { hidden: [{ from: 1, to: 400, regime: 'strap' }] });
  assert.equal(idle.r.stats().reason, 'idle');
  assert.equal(idle.out.length, j);
  // a stall: the rest ends while the page is stuck (at 20 s; the page wakes at 25 s): no late 3-2-1, no start line
  const s = wired(workoutOf([{ ex: 'push-up', mode: 'reps', reps: 10, sets: 2, restSec: 10 },
    { ex: 'plank', mode: 'time', sec: 20, sets: 1, restSec: 10 }]), { prepSec: 0 });
  s.r.rec.start();
  s.run(10);
  s.r.rec.completeSet();
  const n = s.out.length;
  s.r.wait(15_000);
  s.r.rec.tick();
  s.cues.onTick(s.r.stats());
  assert.equal(s.r.stats().phase, 'work', 'the rep set started on the first second the rider can see…');
  assert.deepEqual(s.out.slice(n).map((c) => c.kind), ['start'], '…its line plays; no late 3-2-1 before it');
  assert.ok(s.r.now - s.out.at(-1).at <= 2500);
  // an event stamped more than 2.5 s ago, or hidden, plays nothing
  const c = new StrengthCues({ now: () => 10_000 });
  assert.deepEqual(c.onEvent('state', { state: 'paused', prev: 'running', reason: 'manual', at: 7_000 }), []);
  assert.equal(c.onEvent('state', { state: 'paused', prev: 'running', reason: 'manual', at: 7_600 }).length, 1);
  assert.deepEqual(c.onEvent('complete', { at: 10_000, clockSec: 60, hidden: true }), []);
  assert.deepEqual(c.onTick({ state: 'running', phase: 'rest', phaseSec: 30, remainingSec: 3, seq: 1, tickAt: 7_000 }), []);
  assert.deepEqual(c.onTick({ state: 'running', phase: 'rest', phaseSec: 30, remainingSec: 3, seq: 1, tickAt: 10_000,
    hidden: true }), []);
  assert.equal(c.onTick({ state: 'running', phase: 'rest', phaseSec: 30, remainingSec: 3, seq: 1, tickAt: 9_900 }).length, 1);
  assert.deepEqual(c.onTick(null), []);
  assert.deepEqual(c.onEvent('nonsense', null), []);
});

// ---- keys only, configure, state ---------------------------------------------------------------------------------------

test('keys and typed params only: every line is an sp.say.* key that renders whole, with every shorter form', () => {
  const w = wired(workoutOf([
    { ex: 'push-up', mode: 'reps', reps: 1, sets: 3, restSec: 75 },
    { ex: 'plank', mode: 'time', sec: 45, sets: 2, restSec: 20 },
    { ex: 'side-plank', mode: 'time', sec: 15, sets: 1, restSec: 15, perSide: true },
    { ex: 'lunge', mode: 'reps', reps: 8, sets: 1, restSec: 30, perSide: true },
  ], { rounds: 2, roundRestSec: 60 }), { prepSec: 10 });
  w.r.rec.start();
  const rider = makeRider({ repSec: 9 });
  w.run(150, { rider });
  w.r.rec.pause();
  w.run(3);
  w.r.rec.resume();
  w.run(900, { rider });
  const keys = new Set();
  for (const c of w.out) {
    assert.ok(STRENGTH_CUE_KINDS.includes(c.kind), c.kind);
    assert.ok(Number.isFinite(c.at));
    if (!c.say) continue;
    for (const k of [c.say.key, c.say.short, c.say.min].filter(Boolean)) {
      keys.add(k);
      assert.match(k, /^sp\.say\./);
      assert.equal(typeof STRINGS[k], 'string', k);
      const text = speech(k, c.say.params);
      assert.ok(text.length > 0, k);
      assert.doesNotMatch(text, /[{}[\]]|--|undefined|null|NaN/, `${k}: ${text}`);
    }
    // the params are numbers, names, typed values or nothing — never a sentence built here
    for (const [name, v] of Object.entries(c.say.params)) {
      if (name === 'name') continue;
      assert.ok(v === null || typeof v === 'number' || (typeof v === 'object' && ('sec' in v || 'key' in v)), `${name}`);
    }
  }
  for (const k of ['sp.say.ready', 'sp.say.repsFirst', 'sp.say.reps', 'sp.say.time', 'sp.say.rest', 'sp.say.done',
    'sp.say.half', 'sp.say.ten', 'sp.say.switch', 'sp.say.paused', 'sp.say.resumed']) {
    assert.ok(keys.has(k), `the run said ${k}`);
  }
  assert.ok(w.out.some((c) => c.say && /1 rep\./.test(speech(c.say.key, c.say.params))), '"1 rep" (the .one form)');
});

test('configure: sounds, voice (or spoken) and vibration switches; the names of your own exercises', () => {
  const w = wired(workoutOf([{ ex: 'cx-towel', mode: 'reps', reps: 10, sets: 1 }]), { prepSec: 0 },
    { sounds: false, spoken: false, vibration: false, nameOf: null,
      workout: { exercises: [{ id: 'cx-towel', name: 'Towel row' }] } });
  w.r.rec.start();
  w.run(2);
  const [start] = w.out;
  assert.equal(start.tone, null);
  assert.equal(start.say, null);
  assert.equal(start.haptic, null);
  assert.equal(start.announce.key, 'sp.say.repsFirst', '#sr-live is for screen readers: it does not follow the voice');
  w.cues.configure({ voice: true, sounds: true });
  w.r.rec.pause();
  const paused = w.out.at(-1);
  assert.equal(paused.tone, 'pause');
  assert.equal(paused.haptic, null, 'vibration stays off');
  const w2 = wired(workoutOf([{ ex: 'cx-towel', mode: 'reps', reps: 10, sets: 1 }]), { prepSec: 0 },
    { nameOf: null, workout: { exercises: [{ id: 'cx-towel', name: 'Towel row' }] } });
  w2.r.rec.start();
  w2.run(1);
  assert.equal(speech(w2.out[0].say.key, w2.out[0].say.params), 'Towel row, 10 reps.');
});

test('state() and restore(): a restored workout replays nothing it already played; reset() forgets', () => {
  const w = wired(workoutOf([{ ex: 'plank', mode: 'time', sec: 40, sets: 1 }]), { prepSec: 5 });
  w.r.rec.start();
  w.run(5 + 22);
  const st = w.cues.state();
  assert.equal(st.v, 1);
  assert.ok(st.marks.length >= 4);
  const halves = w.out.filter((c) => c.kind === 'half').length;
  assert.equal(halves, 1);
  const fresh = new StrengthCues({ now: () => w.r.clock.now });
  fresh.restore(JSON.parse(JSON.stringify(st)));
  const stats = { ...w.r.stats(), remainingSec: 20 };
  assert.deepEqual(fresh.onTick(stats), [], 'halfway again? no');
  fresh.reset();
  assert.equal(fresh.onTick(stats).length, 1, 'after reset() it would');
  fresh.restore(null);
  fresh.restore({ v: 2 });
});

// ---- the copy deck ---------------------------------------------------------------------------------------------------------

test('UX_SPEC §9.24 lists every sp.say.* key of the F3 block, word for word', () => {
  const ux = readFileSync(new URL('../docs/UX_SPEC.md', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const from = ux.indexOf('\n### 9.24 ');
  const to = ux.indexOf('\n### 9.25 ', from);
  assert.ok(from > 0 && to > from);
  const section = ux.slice(from, to);
  const rows = new Map();
  for (const line of section.split('\n')) {
    if (!line.startsWith('| `')) continue;
    const [keys, text] = line.slice(1, line.lastIndexOf('|')).split('|').map((c) => c.trim());
    const ks = [...keys.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
    const ts = ks.length === 1 ? [text] : text.split(' / ');
    assert.equal(ts.length, ks.length, line);
    ks.forEach((k, i) => rows.set(k, ts[i]));
  }
  const mine = Object.keys(STRINGS).filter((k) => k.startsWith('sp.say.'));
  assert.ok(mine.length >= 25);
  assert.deepEqual([...rows.keys()].sort(), [...mine].sort(), 'the table and the dictionary have the same keys');
  for (const k of mine) assert.equal(rows.get(k), STRINGS[k], k);
  const src = readFileSync(new URL('../js/i18n/en.js', import.meta.url), 'utf8');
  const block = src.slice(src.indexOf('// ── 2.0 · F3 '), src.indexOf('// ── end F3 ──'));
  for (const k of mine) assert.ok(block.includes(`'${k}':`), `${k} sits in the F3 block`);
});

// 3.1 outdoor workouts (ARCHITECTURE §10 D47, UX_SPEC §7.60, §9.54): the model and its ready-made workouts, following
// the steps with the workout clock and the distance, the target check, the recorder's clock, the words, Outside
// records, an outdoor workout in a plan and in a session, the library's new collection and the copy in all three
// languages. Run: node --test tests/outdoor-workouts-3-1.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  READY_OUTDOOR, advanceSteps, newOutdoorId, outdoorWorkoutById, outdoorWorkoutTotals, readyOutdoorById, startSteps,
  stepNow, targetState, validateOutdoorStep, validateOutdoorWorkout,
} from '../js/core/outdoor-workouts.js';
import { outdoorRecords } from '../js/outdoor/outdoor-records.js';
import { OutdoorRecorder } from '../js/outdoor/outdoor-recorder.js';
import { validateLibrary, mergeLibrary } from '../js/core/library.js';
import { validateWeekItem } from '../js/core/settings.js';
import { itemDone, itemOfValue, itemValue, liveItem } from '../js/core/my-plans.js';
import { comboStatus, validateOutdoorPart, validatePart } from '../js/core/combo.js';
import { shortLength, stepSpeech, stepText, outdoorWorkoutMeta, outdoorWorkoutName } from '../js/ui/outdoor-workout-words.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const W = (steps, sport = 'run') => validateOutdoorWorkout({ id: 'myo-t', name: 'Test', sport, steps });

test('steps: an effort, a time or else a distance, one target by sport; workouts need an id, a name and a step', () => {
  assert.deepEqual(validateOutdoorStep({ effort: 'fast', sec: 59.6 }), { effort: 'fast', sec: 60, m: null, hr: null,
    pace: null, kmh: null });
  assert.equal(validateOutdoorStep({ effort: 'fast', sec: 3 }).sec, 10, 'at least 10 s');
  assert.equal(validateOutdoorStep({ effort: 'easy', m: 20 }).m, 50, 'at least 50 m');
  assert.equal(validateOutdoorStep({ effort: 'nope', sec: 60 }).effort, 'steady');
  assert.equal(validateOutdoorStep({ effort: 'easy' }), null, 'no length: no step');
  assert.equal(validateOutdoorStep({ effort: 'easy', sec: 60, m: 500 }).m, null, 'a time wins over a distance');
  assert.deepEqual([validateOutdoorStep({ sec: 60, hr: 9, pace: 300 }).hr, validateOutdoorStep({ sec: 60, hr: 9 }).pace],
    [5, null], 'a zone 1–5 wins over a pace');
  assert.equal(validateOutdoorStep({ sec: 60, pace: 330 }, 'run').pace, 330);
  assert.equal(validateOutdoorStep({ sec: 60, pace: 330 }, 'ride').pace, null, 'no pace on a bike');
  assert.equal(validateOutdoorStep({ sec: 60, kmh: 24.3 }, 'ride').kmh, 24.5, 'a speed by halves');
  assert.equal(validateOutdoorStep({ sec: 60, kmh: 24 }, 'run').kmh, null, 'no speed on foot');
  assert.equal(validateOutdoorWorkout({ id: 'Bad Id', name: 'x', steps: [{ sec: 60 }] }), null);
  assert.equal(validateOutdoorWorkout({ id: 'myo-a', name: '  ', steps: [{ sec: 60 }] }), null);
  assert.equal(validateOutdoorWorkout({ id: 'myo-a', name: 'x', steps: [{ effort: 'easy' }] }), null);
  const w = validateOutdoorWorkout({ id: 'myo-a', name: '  Two  words ', sport: 'swim', steps: [{ sec: 60 }] });
  assert.deepEqual([w.name, w.sport, w.source], ['Two words', 'walk', 'custom']);
  const long = validateOutdoorWorkout({ id: 'myo-b', name: 'x', steps: Array.from({ length: 80 }, () => ({ sec: 600 })) });
  assert.equal(long.steps.length, 36, 'six hours of time steps at most');
  assert.equal(newOutdoorId(['myo-1'], 1), 'myo-1a');
});

test('the seven ready-made workouts: valid, distinct, named in every language; yours first by id', () => {
  assert.equal(READY_OUTDOOR.length, 7);
  assert.equal(new Set(READY_OUTDOOR.map((w) => w.id)).size, 7);
  for (const w of READY_OUTDOOR) {
    assert.ok(validateOutdoorWorkout({ ...w, name: 'x' }), w.id);
    for (const d of [EN, FR, DE]) assert.equal(typeof d[`ow.${w.id}.name`], 'string', w.id);
  }
  assert.deepEqual(outdoorWorkoutTotals(readyOutdoorById('ow-walk-run')), { sec: 2040, m: 0, estSec: 2040, count: 18 });
  const km = outdoorWorkoutTotals(readyOutdoorById('ow-km-repeats'));
  assert.deepEqual([km.sec, km.m, km.count], [1380, 4000, 10]);
  assert.ok(km.estSec > km.sec + 1000, 'a distance step adds a guessed time');
  const mine = { id: 'ow-tempo', name: 'Mine', sport: 'run', steps: [{ effort: 'easy', sec: 60 }] };
  assert.equal(outdoorWorkoutById('ow-tempo', { outdoor: [mine] }), mine, 'yours first');
  assert.equal(outdoorWorkoutById('ow-tempo', null), readyOutdoorById('ow-tempo'));
  assert.equal(outdoorWorkoutById('nope', null), null);
  assert.equal(outdoorWorkoutName(readyOutdoorById('ow-walk-run')), 'Walk–run starter');
});

test('following the steps: time steps end on their second, distance steps on their metre, several at once', () => {
  const w = W([{ effort: 'easy', sec: 60 }, { effort: 'fast', m: 400 }, { effort: 'recover', sec: 30 }]);
  let st = startSteps();
  let r = advanceSteps(w, st, { sec: 59, m: 150 });
  assert.deepEqual([r.ended, r.state.i], [[], 0]);
  r = advanceSteps(w, r.state, { sec: 61, m: 170 });
  assert.deepEqual(r.ended, [0]);
  assert.deepEqual(r.state.log, [{ i: 0, sec: 60, m: 170 }]);
  assert.deepEqual([r.state.startSec, r.state.startM], [60, 170]);
  assert.deepEqual(stepNow(w, r.state, { sec: 70, m: 300 }), { done: false, n: 2, count: 3, step: w.steps[1],
    next: w.steps[2], leftSec: null, leftM: 270 });
  r = advanceSteps(w, r.state, { sec: 140, m: 600 });
  assert.deepEqual(r.ended, [1], 'the distance step ends at 570 m; the 30 m past it are the next step\'s');
  assert.deepEqual(r.state.log[1], { i: 1, sec: 80, m: 400 });
  assert.deepEqual([r.state.startSec, r.state.startM], [140, 570]);
  r = advanceSteps(w, r.state, { sec: 175, m: 700 });
  assert.deepEqual([r.ended, r.state.done], [[2], true]);
  assert.equal(stepNow(w, r.state, { sec: 200, m: 800 }).done, true);
  assert.deepEqual(advanceSteps(w, r.state, { sec: 999, m: 9999 }).ended, [], 'done stays done');
  // a frozen page: the clock jumps over two steps at once
  st = startSteps();
  const many = advanceSteps(W([{ sec: 60 }, { sec: 60 }, { sec: 60 }]), st, { sec: 150, m: 400 });
  assert.deepEqual([many.ended, many.state.i, many.state.startSec], [[0, 1], 2, 120]);
});

test('on target: a zone from the heart rate, a pace with its tolerance (wider on a walk), a speed ± 2 km/h', () => {
  const zones = [{ zone: 1, min: 0, max: 110 }, { zone: 2, min: 110, max: 128 }, { zone: 3, min: 128, max: 146 }];
  const z2 = { effort: 'easy', sec: 600, m: null, hr: 2, pace: null, kmh: null };
  assert.equal(targetState(z2, 'run', { hr: 120, zones }), 'ok');
  assert.equal(targetState(z2, 'run', { hr: 100, zones }), 'below');
  assert.equal(targetState(z2, 'run', { hr: 130, zones }), 'above');
  assert.equal(targetState(z2, 'run', { hr: null, zones }), null, 'no strap: no verdict');
  const pace = { effort: 'steady', sec: 600, m: null, hr: null, pace: 360, kmh: null };
  assert.equal(targetState(pace, 'run', { paceSecKm: 370 }), 'ok');
  assert.equal(targetState(pace, 'run', { paceSecKm: 380 }), 'below');
  assert.equal(targetState(pace, 'walk', { paceSecKm: 380 }), 'ok', 'a walk wanders more');
  assert.equal(targetState(pace, 'run', { paceSecKm: 340 }), 'above');
  const ride = { effort: 'fast', sec: 300, m: null, hr: null, pace: null, kmh: 28 };
  assert.equal(targetState(ride, 'ride', { kmh: 25.5 }), 'below');
  assert.equal(targetState(ride, 'ride', { kmh: 29 }), 'ok');
  assert.equal(targetState({ effort: 'easy', sec: 60 }, 'run', { hr: 120, zones }), null, 'no target');
});

test('the recorder\'s workout clock: every second not paused, a frozen page\'s too; kept by a snapshot', () => {
  let now = 1_000_000;
  const rec = new OutdoorRecorder({ sport: 'run', now: () => now });
  rec.start(now);
  now += 10_000;
  rec.tick(now);
  assert.equal(rec.activeSec, 10, 'standing still counts');
  rec.pause();
  now += 30_000;
  rec.resume();
  now += 5_000;
  rec.tick(now);
  assert.equal(rec.activeSec, 15, 'paused seconds do not');
  now += 60_000;
  rec.tick(now);
  assert.equal(rec.activeSec, 75, 'a frozen page\'s seconds do');
  assert.equal(rec.stats(now).activeSec, 75);
  const back = OutdoorRecorder.restore(rec.snapshot(), { now: () => now });
  assert.equal(back.activeSec, 75);
});

test('words: "Fast run · 1 min · Zone 4", spoken "Fast run, 1 minute, zone 4."; lengths and meta', () => {
  const step = { effort: 'fast', sec: 60, m: null, hr: 4, pace: null, kmh: null };
  assert.equal(stepText(step, 'run'), 'Fast run · 1 min · Zone 4');
  assert.equal(stepText({ effort: 'recover', sec: 90 }, 'run'), 'Walk · 1:30');
  assert.equal(stepText({ effort: 'steady', m: 1000, pace: 330 }, 'run'), 'Steady run · 1 km · 5:30 /km');
  assert.equal(stepText({ effort: 'fast', sec: 300, kmh: 28 }, 'ride'), 'Hard ride · 5 min · 28 km/h');
  assert.equal(stepSpeech(step, 'run'), 'Fast run, 1 minute, zone 4.');
  assert.equal(stepSpeech({ effort: 'recover', sec: 120 }, 'run'), 'Walk, 2 minutes.');
  assert.deepEqual([shortLength(500), shortLength(1500), shortLength(1609.344, 'imperial')], ['500 m', '1.5 km', '1 mi']);
  assert.equal(outdoorWorkoutMeta(readyOutdoorById('ow-walk-run')), '34 min · 18 steps');
  assert.equal(outdoorWorkoutMeta(readyOutdoorById('ow-km-repeats')), '23 min + 4 km · 10 steps');
});

test('Outside records: longest, best pace (1 km or more), fastest split in your units, fastest 5 km; demo never', () => {
  const split = (sec) => ({ sec, m: 1000 });
  const run = (id, day, distanceM, movingSec, splits, extra = {}) => ({ id, kind: 'outdoor', startedAt: Date.UTC(2026, 11, day),
    summary: { distanceM, movingSec }, outdoor: { sport: 'run', units: 'metric', splits }, ...extra });
  const recs = [
    run('a', 1, 6000, 1800, [300, 310, 290, 305, 295, 300].map(split)),
    run('b', 2, 800, 200, []),
    run('c', 3, 5000, 1700, [340, 340, 340, 340, 340].map(split)),
    run('d', 4, 9000, 1000, [100, 100, 100, 100, 100].map(split), { source: 'sim' }),
    { id: 'w', kind: 'outdoor', startedAt: Date.UTC(2026, 11, 5), summary: { distanceM: 3000, movingSec: 2100 },
      outdoor: { sport: 'walk', units: 'metric', splits: [split(700)] } },
    { id: 'r', kind: 'ride', startedAt: Date.UTC(2026, 11, 5), summary: { distanceM: 20000, movingSec: 3600 } },
  ];
  const out = outdoorRecords(recs);
  assert.deepEqual(Object.keys(out), ['walk', 'run']);
  assert.equal(out.run.count, 3, 'the demo run never counts');
  assert.deepEqual([out.run.longest.id, out.run.longestTime.id], ['a', 'a']);
  assert.equal(out.run.bestPace.id, 'a', 'b is under 1 km');
  assert.equal(out.run.fastestSplit.sec, 290);
  assert.equal(out.run.fastest5k.sec, 300 + 310 + 290 + 305 + 295, 'the five fastest in a row');
  assert.equal(out.walk.fastest5k, null);
  assert.equal(outdoorRecords(recs, { units: 'imperial' }).run.fastestSplit, null, 'km splits are no miles');
});

test('a plan\'s entry may be an outdoor workout: its value, its workout, done by a run that followed it', () => {
  assert.deepEqual(validateWeekItem({ type: 'outdoor', id: 'ow-tempo' }), { type: 'outdoor', id: 'ow-tempo' });
  assert.equal(itemValue({ type: 'outdoor', id: 'ow-tempo' }), 'o:ow-tempo');
  assert.deepEqual(itemOfValue('o:ow-tempo'), { type: 'outdoor', id: 'ow-tempo' });
  const w = readyOutdoorById('ow-tempo');
  const live = liveItem({ type: 'outdoor', id: 'ow-tempo' }, { outdoor: (id) => readyOutdoorById(id), bikeOn: false });
  assert.deepEqual(live, { type: 'outdoor', id: 'ow-tempo', workout: w }, 'never needs the bike');
  assert.equal(liveItem({ type: 'outdoor', id: 'gone' }, { outdoor: () => null }), null);
  const now = new Date(2026, 11, 8, 20).getTime();
  const done = { id: 'o1', kind: 'outdoor', startedAt: new Date(2026, 11, 8, 18).getTime(), summary: { movingSec: 1800 },
    outdoor: { sport: 'run', workout: { id: 'ow-tempo' } } };
  assert.equal(itemDone(live, [done], now), true);
  assert.equal(itemDone(live, [{ ...done, outdoor: { sport: 'run' } }], now), false, 'a run without it');
});

test('a session\'s outdoor part may follow a workout: `wid` kept, its workout looked up, its name the part\'s', () => {
  assert.deepEqual(validateOutdoorPart({ type: 'outdoor', sport: 'run', sec: 2040, wid: 'ow-walk-run' }),
    { type: 'outdoor', sport: 'run', sec: 2100, wid: 'ow-walk-run' });
  assert.deepEqual(validateOutdoorPart({ type: 'outdoor', sport: 'run', sec: 600, wid: 'Bad id' }),
    { type: 'outdoor', sport: 'run', sec: 600 }, 'a bad id is dropped, the part stays');
  assert.equal(validatePart({ type: 'outdoor', id: 'ow-tempo' }), null, 'a plan\'s shape is no session part');
  const combo = { id: 'cm-a', name: 'S', parts: [{ type: 'strength', id: 'st-core-10' },
    { type: 'outdoor', sport: 'run', sec: 2100, wid: 'ow-walk-run' }] };
  const status = comboStatus(combo, { strength: () => ({ id: 'st-core-10', blocks: [] }),
    outdoor: (id) => readyOutdoorById(id) });
  assert.equal(status.parts[1].workout, readyOutdoorById('ow-walk-run'));
});

test('the library keeps your outdoor workouts (valid ones, by id, ≤ 30) and a restore merges them', () => {
  const lib = validateLibrary({ outdoor: [{ id: 'myo-a', name: 'A', sport: 'walk', steps: [{ effort: 'easy', sec: 600 }] },
    { id: 'myo-a', name: 'Again', sport: 'walk', steps: [{ sec: 60 }] }, { id: 'myo-b', name: '', steps: [{ sec: 60 }] },
    ...Array.from({ length: 40 }, (_, i) => ({ id: `myo-x${i}`, name: `X${i}`, steps: [{ sec: 60 }] }))] });
  assert.equal(lib.outdoor[0].name, 'A');
  assert.equal(lib.outdoor.length, 30);
  const merged = mergeLibrary({ outdoor: [{ id: 'myo-a', name: 'Mine', steps: [{ sec: 60 }] }] },
    { outdoor: [{ id: 'myo-a', name: 'File', steps: [{ sec: 60 }] }, { id: 'myo-c', name: 'C', steps: [{ sec: 60 }] }] });
  assert.deepEqual(merged.outdoor.map((w) => w.name), ['Mine', 'C']);
});

test('copy: §9.54 lists the ow.* keys word for word; French and German have every one; §7.60 and D47 exist', () => {
  const ux = read('docs/UX_SPEC.md');
  const start = ux.indexOf('### 9.54 Outdoor workouts, Outside records (3.1)');
  assert.ok(start > 0);
  const deck = ux.slice(start, ux.indexOf('\n### ', start + 10));
  const keys = Object.keys(EN).filter((k) => k.startsWith('ow.'));
  assert.ok(keys.length >= 100, String(keys.length));
  for (const k of keys) {
    assert.ok(deck.includes(`| \`${k}\` | ${EN[k]} |`), `UX §9.54 has ${k}`);
    assert.equal(typeof FR[k], 'string', `fr ${k}`);
    assert.equal(typeof DE[k], 'string', `de ${k}`);
  }
  assert.match(ux, /\n### 7\.60 Outdoor workouts and Outside records \(3\.1, ARCHITECTURE §10 D47\)\n/);
  assert.match(read('docs/ARCHITECTURE.md'), /\*\*D47 Outdoor workouts \(3\.1\)\.\*\*/);
  for (const k of ['rel.r310.1', 'rel.r310.2', 'rel.r310.3', 'stats.outdoor']) {
    for (const d of [EN, FR, DE]) assert.equal(typeof d[k], 'string', k);
  }
});

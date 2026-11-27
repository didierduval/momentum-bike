// 1.3 guided workouts — cues and the pure UI helpers (js/ride/workout-cues.js, js/ui/workout-audio.js,
// js/ui/workout-panel.js, js/ui/workout-picker.js; UX §5.1.5, §5.2.10, §5.4.2, §7.24, §8, §9.15): the step / countdown
// / done cues and their words, the pedalling beat's tempo and look-ahead timing, the live panel's model, the cadence
// chip's hysteresis, the profile bar, the Workouts sheet's rows and step groups, Today's ride, the summary line, the
// silent workout laps of the cue engine, the idle-goal rule of app.js and the copy deck.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as W from '../js/core/workouts.js';
import { createRun, runView } from '../js/ride/workout-run.js';
import { WORKOUT_CUE_RULES, WorkoutCues, sayStepTime, stepSpeech } from '../js/ride/workout-cues.js';
import {
  BEAT_RULES, WORKOUT_TONES, beatInterval, beatPlan, beatRpm, beatsDue, retimeBeat, startWorkoutFeedback,
} from '../js/ui/workout-audio.js';
import { Emitter } from '../js/core/emitter.js';
import { CADENCE_RULES, cadenceTracker, panelLabel, panelModel, profileSegments } from '../js/ui/workout-panel.js';
import {
  WORKOUTS_MINE, stepCells, stepGroups, usualLevel, workoutFacts, workoutMeta, workoutOption, workoutSummary,
} from '../js/ui/workout-picker.js';
import { CueEngine } from '../js/ride/cues.js';
import { idleGoalFollows, parseRoute } from '../js/app.js';
import { STRINGS, goalText, speech, t } from '../js/ui/strings.js';

const lib = (id) => W.libraryWorkout(id, t);
const st = (kind, sec, extra = {}) => ({ kind, sec, level: null, offset: null, cadence: null, ...extra });
const SHORT = Object.freeze({ id: 'w-short', name: 'Short test', note: '', intensity: 'hard', source: 'custom', steps: [
  st('warmup', 60, { offset: -2, cadence: [80, 90] }),
  st('work', 20, { offset: 3, cadence: [100, 110] }),
  st('rest', 10, { offset: -1 }),
  st('work', 20, { offset: 3, cadence: [100, 110] }),
  st('rest', 10, { offset: -1 }),
  st('cooldown', 60, { offset: -2, cadence: [70, 80] }),
] });
const resolved = W.resolveWorkout(SHORT, { base: 8 });
const viewAt = (sec) => runView(createRun(resolved, { moving: sec }));
const T = Date.UTC(2026, 10, 27, 18, 0, 0);

// ---- cues ----------------------------------------------------------------------------------------------------------

test('sayStepTime and the step line: "Work, 2 minutes. Knob 12. 60 to 70 RPM."', () => {
  assert.equal(sayStepTime(120), '2 minutes');
  assert.equal(sayStepTime(20), '20 seconds');
  assert.equal(sayStepTime(105), '1 minute 45 seconds');
  assert.equal(sayStepTime(60), '1 minute');
  assert.equal(sayStepTime(3600), '1 hour');
  assert.equal(sayStepTime(0), '');
  const line = (s) => { const p = stepSpeech(s); return speech(p.key, p.params); };
  assert.equal(line({ kind: 'work', sec: 120, level: 12, cadence: [60, 70] }), 'Work, 2 minutes. Knob 12. 60 to 70 RPM.');
  assert.equal(line({ kind: 'rest', sec: 10, level: 6, cadence: null }), 'Rest, 10 seconds. Knob 6.');
  assert.equal(line({ kind: 'warmup', sec: 300, level: null, cadence: [80, 90] }), 'Warm-up, 5 minutes. 80 to 90 RPM.');
  assert.equal(line({ kind: 'cooldown', sec: 240, level: null, cadence: null }), 'Cool-down, 4 minutes.');
});

test('WorkoutCues: a step speaks its line with the step sound and a short vibration; the first one only speaks', () => {
  const cues = new WorkoutCues({ now: () => T });
  const first = cues.step({ index: 0, step: resolved.steps[0], at: T });
  assert.deepEqual([first.kind, first.sound, first.haptic, first.toast], ['workout-step', null, null, null]);
  assert.equal(speech(first.speech.key, first.speech.params), 'Warm-up, 1 minute. Knob 6. 80 to 90 RPM.');
  assert.deepEqual(first.announce, first.speech, 'the #sr-live text is the spoken line');
  const work = cues.step({ index: 1, step: resolved.steps[1], at: T - 400 });
  assert.equal(work.sound, 'step');
  assert.deepEqual(work.haptic, [...WORKOUT_CUE_RULES.stepHaptic]);
  assert.equal(speech(work.speech.key, work.speech.params), 'Work, 20 seconds. Knob 11. 100 to 110 RPM.');
  assert.equal(cues.step({ index: 2, step: resolved.steps[2], at: T - 3000 }), null, 'a step processed late is silent');
  assert.equal(cues.step({ index: 2 }), null);
});

test('WorkoutCues: "Workout done" (sound, voice, toast, announcement) and the 3-2-1 countdown, once each', () => {
  const cues = new WorkoutCues({ now: () => T });
  const done = cues.done({ at: T });
  assert.deepEqual([done.kind, done.sound], ['workout-done', 'done']);
  assert.equal(speech(done.speech.key), 'Workout done.');
  assert.equal(t(done.toast.key), "Workout done — keep pedalling or finish when you're ready.");
  assert.equal(t(done.announce.key), 'Workout done');
  assert.equal(cues.done({ at: T - 5000 }), null);
  const s = (index, remainingSec, extra = {}) => ({ state: 'riding', workout: { index, remainingSec, done: false, at: T, ...extra } });
  assert.equal(cues.sample(s(1, 4)), null);
  assert.equal(cues.sample(s(1, 3)).sound, 'count');
  assert.equal(cues.sample(s(1, 3)), null, 'once per second');
  assert.equal(cues.sample(s(1, 2)).sound, 'count');
  assert.equal(cues.sample(s(1, 1)).sound, 'count');
  assert.equal(cues.sample(s(2, 3)).sound, 'count', 'the next step counts down again');
  assert.equal(cues.sample({ ...s(3, 3), state: 'paused' }), null);
  assert.equal(cues.sample(s(3, 2, { done: true })), null);
  assert.equal(cues.sample(s(4, 3, { at: T - 4000 })), null, 'catching up: silent');
  assert.equal(cues.sample(null), null);
  cues.reset();
  assert.equal(cues.sample(s(1, 3)).sound, 'count');
});

test('the cue engine counts a workout\'s laps but does not cue them (the step cue says it)', () => {
  let now = T;
  const engine = new CueEngine({ now: () => now });
  const cues = [];
  engine.on('cue', (c) => cues.push(c));
  engine.configure({ goal: null, ftp: 200, units: 'metric', voiceEvery: 'lap', weekBaseSec: 0, weeklyGoalSec: null });
  const stats = { movingSec: 0, distanceM: 0, kcal: 0, lapCount: 1, lap: { index: 1 }, prevLap: null };
  engine.onEvent('state', { state: 'riding' });
  for (let i = 0; i < 90; i += 1) {
    now += 1000;
    stats.movingSec += 1;
    engine.onSample({ ...stats });
  }
  engine.onEvent('lap', { auto: true, workout: true, stats: { avgPower: 150 } });
  Object.assign(stats, { lapCount: 2, lap: { index: 2 }, prevLap: { movingSec: 90, avgPower: 150 } });
  now += 3000;
  engine.onTick({ ...stats });
  assert.equal(cues.filter((c) => c.kind === 'lap').length, 0, 'no lap toast, sound or voice');
  Object.assign(stats, { lapCount: 3, lap: { index: 3 }, prevLap: { movingSec: 30, avgPower: 180, avgCadence: 90 } });
  engine.onSample({ ...stats });
  engine.onEvent('lap', { manual: true });
  const lap = cues.find((c) => c.kind === 'lap');
  assert.equal(t(lap.toast.key, lap.toast.params), 'Lap 2 · 0:30 · 180 W (+30) · 90 rpm', 'numbered and compared after it');
});

test('startWorkoutFeedback: a step is spoken (high priority), felt and announced; the countdown and the end; dispose', () => {
  const rec = new Emitter();
  Object.assign(rec, { state: 'riding', goal: { type: 'workout' }, stats: () => ({ state: 'riding', workout: null }) });
  const ctx = { settings: { units: 'metric', feedback: { sounds: true, haptics: true, voice: true, beat: false } },
    events: new Emitter() };
  const said = [];
  const felt = [];
  const toasts = [];
  const told = [];
  const feedback = { say: (text, o) => said.push([text, o?.priority]), vibrate: (p) => felt.push(p) };
  const dom = { toast: (m, o) => toasts.push([m, o?.kind]), announce: (s) => told.push(s) };
  const dispose = startWorkoutFeedback({ recorder: rec, ctx, feedback, dom });
  rec.emit('workout-step', { index: 1, step: resolved.steps[1], at: Date.now() });
  assert.deepEqual(said, [['Work, 20 seconds. Knob 11. 100 to 110 RPM.', 'high']]);
  assert.deepEqual(felt, [[...WORKOUT_CUE_RULES.stepHaptic]]);
  assert.deepEqual(told, ['Work, 20 seconds. Knob 11. 100 to 110 RPM.']);
  rec.emit('sample', { stats: { state: 'riding', workout: { index: 1, remainingSec: 3, done: false, at: Date.now() } } });
  assert.equal(said.length, 1, 'the countdown only beeps');
  rec.emit('workout-done', { at: Date.now() });
  assert.deepEqual(said.at(-1), ['Workout done.', 'high']);
  assert.deepEqual(toasts, [["Workout done — keep pedalling or finish when you're ready.", 'cue']]);
  assert.equal(told.at(-1), 'Workout done');
  dispose();
  rec.emit('workout-step', { index: 2, step: resolved.steps[2], at: Date.now() });
  assert.equal(said.length, 2, 'nothing after dispose');
});

// ---- the pedalling beat ----------------------------------------------------------------------------------------------

test('beat tempo: the middle of the step\'s cadence range, one tick per pedal revolution', () => {
  assert.equal(beatRpm([80, 90]), 85);
  assert.equal(beatRpm([105, 115]), 110);
  assert.equal(beatRpm([81, 90]), 86);
  assert.equal(beatRpm(null), null);
  assert.equal(beatRpm([20, 26]), BEAT_RULES.minRpm);
  assert.equal(beatInterval(120), 0.5);
  assert.equal(beatInterval(0), null);
  assert.equal(beatInterval(null), null);
});

test('beat timing: ticks queued ahead on the audio clock, a late timer skips (never a burst), a new tempo keeps phase', () => {
  let r = beatsDue({ next: null, interval: 0.5, now: 10 });
  assert.deepEqual(r.times, [10.05], 'the first tick 50 ms ahead');
  assert.equal(r.next, 10.55);
  r = beatsDue({ next: r.next, interval: 0.5, now: 10.2 });
  assert.deepEqual(r.times, [], 'not due within the 120 ms horizon yet');
  r = beatsDue({ next: 10.55, interval: 0.5, now: 10.5 });
  assert.deepEqual(r.times, [10.55]);
  const late = beatsDue({ next: 10.55, interval: 0.5, now: 11.3 });
  assert.deepEqual(late.times, [], 'the missed ticks (10.55, 11.05) are not played late');
  assert.equal(late.next, 11.55);
  const fast = beatsDue({ next: 20, interval: 60 / 160, now: 19.95 });
  assert.equal(fast.times.length, 1, 'at 160 rpm one tick per look-ahead at most');
  assert.ok(Math.abs(retimeBeat({ last: 10.55, interval: 0.6, now: 10.6 }) - 11.15) < 1e-9);
  assert.ok(Math.abs(retimeBeat({ last: 10, interval: 0.3, now: 10.5 }) - 10.55) < 1e-9, 'never in the past');
  assert.ok(Math.abs(retimeBeat({ last: null, interval: 0.5, now: 3 }) - 3.05) < 1e-9);
  assert.deepEqual(beatsDue({ next: null, interval: null, now: 1 }), { times: [], next: null });
  assert.equal(BEAT_RULES.lookAheadMs, 25);
  assert.ok(WORKOUT_TONES.beat.length === 1 && WORKOUT_TONES.count.length === 1 && WORKOUT_TONES.done.length === 4);
});

test('beatPlan: on only while riding, visible, in a running workout step with a cadence target and its switch on', () => {
  const workout = viewAt(65);
  assert.deepEqual(beatPlan({ on: true, state: 'riding', hidden: false, workout }), { play: true, rpm: 105 });
  assert.equal(beatPlan({ on: false, state: 'riding', workout }).play, false, 'its switch (default off)');
  assert.equal(beatPlan({ on: true, state: 'paused', workout }).play, false);
  assert.equal(beatPlan({ on: true, state: 'riding', hidden: true, workout }).play, false);
  assert.equal(beatPlan({ on: true, state: 'riding', workout: viewAt(85) }).play, false, 'a rest without a cadence target');
  assert.equal(beatPlan({ on: true, state: 'riding', workout: viewAt(200) }).play, false, 'done');
  assert.equal(beatPlan({ on: true, state: 'riding', workout: null }).play, false);
  assert.equal(beatPlan().play, false);
});

// ---- the live panel ----------------------------------------------------------------------------------------------

test('panelModel: "Work · 2 of 6", Knob 11, the cadence chip, the countdown, what is next, the step\'s fill', () => {
  const m = panelModel(viewAt(65), { level: 11, cadState: 'below' });
  assert.equal(m.step, 'Work · 2 of 6');
  assert.deepEqual(m.knob, { any: false, n: 11, now: null, text: 'Knob 11' });
  assert.deepEqual([m.cadence.text, m.cadence.state, m.cadence.icon], ['100–110 rpm', 'below', 'arrow-up']);
  assert.equal(m.time, '0:15');
  assert.equal(m.next, 'Next: Rest · knob 7');
  assert.equal(m.fill, 0.25);
  assert.equal(m.done, false);
  assert.equal(panelModel(viewAt(65), { level: 9 }).knob.now, 9, 'after a manual −: "now 9"');
  assert.equal(panelModel(viewAt(65), { level: 11, cadState: 'in' }).cadence.icon, 'check');
  assert.equal(panelModel(viewAt(65), { level: 11, cadState: 'above' }).cadence.icon, 'arrow-down');
  assert.equal(panelModel(viewAt(65), { cadState: 'below', paused: true }).cadence.state, null, 'paused: no state');
  const rest = panelModel(viewAt(85), { level: 7 });
  assert.deepEqual([rest.cadence.any, rest.cadence.text, rest.cadence.icon], [true, 'Any cadence', null]);
  assert.equal(rest.next, 'Next: Work · knob 11 · 100–110 rpm');
  assert.equal(panelModel(viewAt(150)).next, 'Last step');
  const done = panelModel(viewAt(181));
  assert.deepEqual([done.done, done.fill, done.time], [true, 1, '--']);
  const any = panelModel(runView(createRun({ id: 'a', name: 'a', steps: [st('work', 90)] })));
  assert.deepEqual(any.knob, { any: true, n: null, now: null, text: 'Any knob' });
  assert.equal(panelModel(null), null);
  const hour = panelModel(runView(createRun({ id: 'h', name: 'h', steps: [st('work', 3600, { level: 9 })] })));
  assert.deepEqual([hour.time, hour.long], ['1:00:00', true]);
});

test('panelLabel: the panel\'s accessible name says it all in words', () => {
  assert.equal(panelLabel(panelModel(viewAt(65), { level: 11, cadState: 'below' })),
    'Work · 2 of 6. Knob 11. Cadence 100 to 110 rpm, too slow. 0:15 left. Next: Rest · knob 7.');
  assert.equal(panelLabel(panelModel(viewAt(85), { level: 7 })),
    'Rest · 3 of 6. Knob 7. 0:05 left. Next: Work · knob 11 · 100–110 rpm.');
  assert.equal(panelLabel(panelModel(viewAt(181))), "Workout done. Keep pedalling or finish when you're ready.");
  assert.equal(panelLabel(null), '');
});

test('cadenceTracker: the first second decides; 3 s outside the range ± 2 rpm to leave, 2 s inside to return', () => {
  const tr = cadenceTracker();
  const R = [100, 110];
  assert.equal(tr.update(1, 105, R), 'in');
  assert.equal(tr.update(1, 99, R), 'in', 'inside the margin');
  assert.equal(tr.update(1, 97, R), 'in');
  assert.equal(tr.update(1, 96, R), 'in');
  assert.equal(tr.update(1, 95, R), 'below', 'the third second beyond the margin');
  assert.equal(tr.update(1, 104, R), 'below');
  assert.equal(tr.update(1, 105, R), 'in', 'two seconds inside');
  assert.equal(tr.update(2, 50, R), 'below', 'a new step decides at once');
  assert.equal(tr.update(2, 115, R), 'below');
  assert.equal(tr.update(2, 116, R), 'below');
  assert.equal(tr.update(2, 117, R), 'above', 'three seconds on the other side');
  assert.equal(tr.update(2, 111, R), 'above', 'just above the range stays above');
  assert.equal(tr.update(3, null, R), 'below', 'no cadence counts as 0 rpm');
  assert.equal(tr.update(4, 90, null), null, 'no target, no state');
  assert.equal(tr.state, null);
  tr.reset();
  assert.equal(tr.state, null);
  assert.deepEqual(CADENCE_RULES, { leaveSamples: 3, returnSamples: 2, marginRpm: 2 });
});

test('profileSegments: as wide as each step\'s time, as tall as its knob level', () => {
  assert.deepEqual(profileSegments(resolved.steps.slice(0, 3)), [{ grow: 60, h: 0.35 }, { grow: 20, h: 1 }, { grow: 10, h: 0.48 }]);
  assert.deepEqual(profileSegments([st('work', 30), st('rest', 30)]), [{ grow: 30, h: 0.6 }, { grow: 30, h: 0.6 }]);
  assert.deepEqual(profileSegments([st('work', 30, { level: 9 }), st('rest', 30, { level: 9 })]).map((s) => s.h), [0.7, 0.7]);
  assert.deepEqual(profileSegments(null), []);
  const pyr = profileSegments(W.resolveWorkout(lib('pyramid'), { base: 8 }).steps);
  assert.equal(pyr.length, 15);
  assert.equal(Math.max(...pyr.map((s) => s.h)), 1, 'the 4-minute step at knob 12 is the tallest');
});

// ---- choosing a workout ------------------------------------------------------------------------------------------

test('the Workouts sheet\'s rows and Today\'s ride: minutes, intensity, knob range from the usual level, cadence', () => {
  assert.deepEqual(usualLevel({ bike: { level: 8, levels: 16 } }), { base: 8, levels: 16 });
  assert.deepEqual(usualLevel(null), { base: 8, levels: 16 });
  assert.deepEqual(usualLevel({ bike: { level: 30, levels: 24 } }), { base: 24, levels: 24 });
  const env = { base: 8, levels: 16 };
  assert.equal(workoutMeta(lib('pyramid'), env), '32 min · Hard · knob 6–12 · 75–100 rpm');
  assert.equal(workoutMeta(lib('recovery-15'), env), '15 min · Easy · knob 5–6 · 70–85 rpm');
  assert.equal(workoutMeta(lib('pyramid'), { base: 3, levels: 16 }), '32 min · Hard · knob 1–7 · 75–100 rpm');
  assert.deepEqual(workoutFacts({ id: 'm', name: 'Mine', intensity: 'steady', steps: [st('work', 600, { level: 9 })] }, env),
    { minutes: 10, intensity: 'Steady', knob: '9', cadence: null });
  assert.equal(workoutMeta({ id: 'm', name: 'Mine', intensity: 'easy', steps: [st('work', 600)] }, env), '10 min · Easy');
  const settings = { bike: { level: 8, levels: 16 } };
  assert.deepEqual(workoutOption(W.workoutGoal(lib('pyramid')), settings), { icon: 'workout', zone: null,
    title: 'Pyramid · 32 min', sub: 'Hard · knob 6–12 · 75–100 rpm', workoutId: 'pyramid' });
  assert.equal(workoutOption({ type: 'time', value: 1800 }, settings), null);
  assert.equal(workoutOption(null, settings), null);
});

test('stepGroups: repeats read short (Tabata 8 × work / rest), nothing repeats in the Pyramid', () => {
  const times = (id) => stepGroups(W.resolveWorkout(lib(id), { base: 8 }).steps).map((g) => `${g.times}×${g.steps.length}`);
  assert.deepEqual(times('tabata'), ['1×1', '8×2', '1×1', '8×2', '1×1']);
  assert.deepEqual(times('hill-repeats'), ['1×1', '6×2', '1×1']);
  assert.deepEqual(times('sprints'), ['1×1', '8×2', '1×1']);
  assert.deepEqual(times('cadence-builder'), ['1×1', '5×2', '1×1']);
  assert.deepEqual(times('over-unders'), ['1×1', '3×5', '1×1'], 'the longer repeat wins');
  assert.equal(times('pyramid').length, 15);
  assert.deepEqual(stepGroups([st('work', 60), st('work', 60), st('work', 60)]).map((g) => [g.times, g.first]), [[3, 0]]);
  assert.deepEqual(stepGroups(null), []);
  for (const id of W.LIBRARY_IDS) {
    const steps = W.resolveWorkout(lib(id), { base: 8 }).steps;
    const covered = stepGroups(steps).reduce((n, g) => n + g.times * g.steps.length, 0);
    assert.equal(covered, steps.length, `${id}: every step once`);
  }
});

test('stepCells: kind, time, knob and cadence of a step', () => {
  assert.deepEqual(stepCells({ kind: 'work', sec: 120, level: 12, cadence: [60, 70] }),
    { kind: 'Work', time: '2:00', knob: 'knob 12', cadence: '60–70 rpm' });
  assert.deepEqual(stepCells({ kind: 'rest', sec: 10, level: null, cadence: null }),
    { kind: 'Rest', time: '0:10', knob: 'any knob', cadence: 'any cadence' });
});

test('workoutSummary: "Pyramid · completed" or "Pyramid · stopped at step 6 of 15", with the steps ridden', () => {
  const goal = W.workoutGoal(W.resolveWorkout(lib('pyramid'), { base: 8 }));
  const stopped = workoutSummary({ id: 'r1', goal, summary: { movingSec: 600 } });
  assert.equal(stopped.line, 'Pyramid · stopped at step 6 of 15');
  assert.equal(stopped.time, '10:00 of 32:00');
  assert.equal(stopped.completed, false);
  assert.deepEqual(stopped.segments.slice(0, 7).map((s) => [s.done, s.current]),
    [[true, false], [true, false], [true, false], [true, false], [true, false], [false, true], [false, false]]);
  assert.equal(stopped.segments[5].p, 0, 'stopped at the very start of step 6');
  const done = workoutSummary({ id: 'r2', goal, summary: { movingSec: 1950 } });
  assert.deepEqual([done.line, done.time, done.completed], ['Pyramid · completed', '32:00 of 32:00', true]);
  assert.ok(done.segments.every((s) => s.done && !s.current));
  assert.equal(workoutSummary({ goal: { type: 'time', value: 1800 }, summary: { movingSec: 600 } }), null);
  assert.equal(workoutSummary(null), null);
});

test('workoutSummary: a saved ride\'s workout is read back through the model, so a broken backup never breaks it', () => {
  const steps = W.resolveWorkout(lib('pyramid'), { base: 8 }).steps;
  const broken = { id: 'r3', summary: { movingSec: 90 }, goal: { type: 'workout', value: 1920, zone: null,
    workout: { id: 'pyramid', name: 'Pyramid', steps: [null, { kind: 'work', sec: 'x' }, ...steps] } } };
  const m = workoutSummary(broken);
  assert.equal(m.count, 15, 'the unusable steps are dropped');
  assert.equal(m.line, 'Pyramid · stopped at step 1 of 15');
  assert.equal(workoutSummary({ goal: { type: 'workout', workout: { id: 'x', name: 'x', steps: [null] } } }), null);
  assert.equal(workoutSummary({ goal: { type: 'workout', workout: 'nope' }, summary: null }), null);
  const big = { id: 'r4', summary: { movingSec: 30 }, goal: W.workoutGoal({ id: 'b', name: 'Big knob', steps: [
    { kind: 'work', sec: 60, level: 20, offset: null, cadence: null }] }) };
  assert.equal(workoutSummary(big).segments.length, 1, 'a 24-level bike\'s level 20 is kept');
});

test('the empty My workouts hint opens Workouts › My workouts (2.1: the bike workouts\' Settings rows are gone)', () => {
  assert.equal(WORKOUTS_MINE, '#/workouts?section=mine');
  const picker = readFileSync(new URL('../js/ui/workout-picker.js', import.meta.url), 'utf8');
  assert.match(picker, /ctx\.router\?\.go\?\.\(WORKOUTS_MINE\);/, 'Open Workouts goes there');
  assert.doesNotMatch(picker, /#\/settings/, 'the sheet links no Settings page any more');
  assert.equal(t('wo.sheet.mineEmpty'), 'Make your own in Workouts.');
  assert.equal(t('wo.sheet.openSettings'), 'Open Workouts', 'the key keeps its name (PLAN §4.13)');
  assert.deepEqual(parseRoute(WORKOUTS_MINE), { route: 'workouts', view: 'workouts', id: null, query: { section: 'mine' },
    unknown: false }, 'the Workouts tab\'s My workouts sub-list');
});

test('panel CSS: the knob never shrinks and "now N" sits under the word Knob; only the cadence chip gives way', () => {
  const css = readFileSync(new URL('../css/app.css', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const block = css.slice(css.indexOf('16. GUIDED WORKOUTS'));
  const rule = (sel, from = block) => {
    const i = from.indexOf(`\n${sel} {`) >= 0 ? from.indexOf(`\n${sel} {`) : from.indexOf(`  ${sel} {`);
    assert.ok(i >= 0, `${sel} not found`);
    return from.slice(i, from.indexOf('}', i));
  };
  assert.doesNotMatch(rule('.wo__knob'), /min-width/, 'the knob keeps its own width (a 360 px phone covered it)');
  assert.match(rule('.wo__cad'), /min-width: 0/);
  assert.match(rule('.wo__cad'), /overflow: hidden/);
  assert.match(rule('.wo__cad > span'), /text-overflow: ellipsis/, 'the chip\'s text is what gives way');
  assert.match(rule('.wo__cad .ic'), /flex: none/, 'never its icon (the in-range state)');
  assert.match(rule('.wo__knob:has(> .wo__now:not([hidden]))'), /grid-template-areas: "label num" "now num"/);
  const narrow = block.slice(block.indexOf('@media (max-width: 399px) {'));
  assert.ok(narrow.length < block.length, 'the narrow-phone block exists');
  assert.match(rule('.wo', narrow), /column-gap: 8px/);
  assert.match(rule('.wo__cad', narrow), /padding: 0 8px 0 6px/);
});

test('goalText names a workout goal after the workout (header, celebration, paused sheet)', () => {
  const goal = W.workoutGoal(lib('pyramid'));
  assert.equal(goalText(goal), 'Pyramid');
  assert.equal(goalText(goal, { style: 'header' }), 'Pyramid');
  assert.equal(goalText({ type: 'workout', value: 60, workout: { name: '  ' } }), 'Free ride');
});

test('app.js: a ride goal saved straight to settings becomes the recorder\'s next goal while no ride runs', () => {
  assert.equal(idleGoalFollows({ goals: { ride: W.workoutGoal(lib('tabata')) } }, false), true);
  assert.equal(idleGoalFollows({ goals: { ride: null } }, false), true);
  assert.equal(idleGoalFollows({ goals: { ride: W.workoutGoal(lib('tabata')) } }, true), false, 'a ride: ctx.setGoal only');
  assert.equal(idleGoalFollows({ goals: { weeklyMinutes: 200 } }, false), false);
  assert.equal(idleGoalFollows({ feedback: { beat: true } }, false), false);
  assert.equal(idleGoalFollows(null, false), false);
});

// ---- copy deck ------------------------------------------------------------------------------------------------------

test('every guided-workout string (wo.*) is in the UX_SPEC §9.15 copy deck', () => {
  const ux = readFileSync(new URL('../docs/UX_SPEC.md', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const a = ux.indexOf('\n### 9.15 ');
  const b = ux.indexOf('\n## 10. ', a);
  assert.ok(a > 0 && b > a, '§9.15 not found');
  const deck = ux.slice(a, b);
  const keys = Object.keys(STRINGS).filter((k) => k.startsWith('wo.') && !/^wo\.[a-z0-9-]+\.(name|note)$/.test(k));
  assert.ok(keys.length > 40, `only ${keys.length} keys`);
  const leaf = (k) => k.slice(k.lastIndexOf('.'));
  for (const k of keys) {
    const listed = deck.includes(`\`${k}\``) || (deck.includes(`\`${leaf(k)}\``) && deck.includes(`\`${k.slice(0, k.lastIndexOf('.'))}`));
    assert.ok(listed || deck.includes(`\`${k.replace(/\.one$/, '')}\` (\`.one\`)`), `${k} is not in §9.15`);
  }
});

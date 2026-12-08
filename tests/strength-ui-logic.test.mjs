// Unit tests for the player's logic and sound (2.0 H8; PLAN §4.7, §4.11, UX_SPEC §5.16, §7.37, §9.23):
// js/ui/strength-live.js — the view model in every phase (get ready, a lead-in, a rep set, a rep set that ends on its
// own, a timed set, "Time · tap Done", the waiting screen after an away, switch sides, every kind of rest, paused,
// done) and every window size, the target and next lines, the accessible names, the paused sheet, the frame loop that
// never ticks the engine; js/ui/strength-audio.js — the cue delivery (voice-line fitting at 15 characters a second,
// sentence case, #sr-live never a countdown, cues dropped while hidden, reps never counted aloud); the new tones of
// js/ui/workout-audio.js; the H8 block of js/i18n/en.js against UX §9.23. Real engine, real expansion, a fake clock.
// Run: node --test tests/strength-ui-logic.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  PLAYER_LAYOUTS, PLAYER_RULES, awayNotice, createPlayerLoop, exerciseName, finishModel, nextText, pausedModel,
  playerLayout, playerModel, playerPhase, targetText,
} from '../js/ui/strength-live.js';
import {
  STRENGTH_AUDIO_RULES, announceText, cuePlan, fitVoiceLine, sentenceCase, spokenLine, startStrengthFeedback,
} from '../js/ui/strength-audio.js';
import { WORKOUT_TONES, playTone } from '../js/ui/workout-audio.js';
import { STRENGTH_EVENTS, StrengthRecorder } from '../js/train/strength-run.js';
import { StrengthCues } from '../js/train/strength-cues.js';
import { STRENGTH_LIBRARY, strengthWorkoutById } from '../js/core/strength-library.js';
import { Emitter } from '../js/core/emitter.js';
import { STRINGS, setPseudoLocale, speech, t } from '../js/ui/strings.js';
import { pseudo } from '../dev/pseudo-locale.js';

const T0 = Date.UTC(2026, 10, 27, 17, 0, 0) + 137;
const SIZES = Object.freeze([[390, 844], [360, 640], [844, 390], [412, 430], [360, 400], [455, 412], [360, 320]]);

/** The real engine on a fake clock, with the real expansion (strength.expandSteps) and the catalogue's tempos. */
function engine(workout, defaults = {}) {
  const clock = { now: T0 };
  const e = new StrengthRecorder({ now: () => clock.now });
  assert.ok(e.load(typeof workout === 'string' ? strengthWorkoutById(workout) : workout,
    { defaults: { prepSec: 10, ...defaults } }), 'the workout loads');
  const events = [];
  for (const type of STRENGTH_EVENTS) e.on(type, (p) => events.push({ type, p }));
  return {
    e, clock, events,
    start() { e.start(); return this; },
    /** `sec` seconds of 250 ms ticks (1 s ticks while hidden, Chrome's throttled timer); `each(stats)` after each. */
    run(sec, { hidden = false, each = null } = {}) {
      const end = clock.now + Math.round(sec * 1000);
      while (clock.now < end) {
        clock.now = Math.min(end, clock.now + (hidden ? 1000 : 250));
        e.tick(clock.now);
        if (each && !hidden) each(e.stats());
      }
      return this;
    },
    /** Run until `pred(stats)` (at most `max` seconds). */
    until(pred, max = 600) {
      const end = clock.now + max * 1000;
      while (clock.now < end && !pred(e.stats())) {
        clock.now += 250;
        e.tick(clock.now);
      }
      assert.ok(pred(e.stats()), 'reached');
      return this;
    },
    hide() { e.setHidden(true, clock.now); return this; },
    show() { e.setHidden(false, clock.now); return this; },
    m(opts = {}) { return playerModel(e.stats(), { workout: e.workout, ...opts }); },
  };
}

/** Every string inside a model, with its path. */
function strings(value, path = 'm', out = []) {
  if (typeof value === 'string') out.push([path, value]);
  else if (Array.isArray(value)) value.forEach((v, i) => strings(v, `${path}[${i}]`, out));
  else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) strings(v, `${path}.${k}`, out);
  return out;
}

/** No NaN, undefined, null text, '--', a stray placeholder or [object …] anywhere in a model; numbers finite. */
function assertClean(m, label) {
  for (const [path, text] of strings(m)) {
    assert.doesNotMatch(text, /undefined|NaN|\bnull\b|--|[{}]|\[object/, `${label}: ${path} = "${text}"`);
  }
  const walk = (v, path) => {
    if (typeof v === 'number') assert.ok(Number.isFinite(v), `${label}: ${path} is ${v}`);
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, `${path}.${k}`);
    else assert.notEqual(v, undefined, `${label}: ${path} is undefined`);
  };
  walk(m, 'm');
}

// ---- the phase ---------------------------------------------------------------------------------------------------------

test('playerPhase: every engine phase as the screen it shows; nothing without a started workout', () => {
  const s = (o) => ({ state: 'running', phase: 'work', leadInSec: 0, step: { mode: 'reps', auto: false }, ...o });
  assert.equal(playerPhase(s({ phase: 'prep' })), 'ready');
  assert.equal(playerPhase(s({ leadInSec: 2 })), 'lead');
  assert.equal(playerPhase(s({})), 'reps');
  assert.equal(playerPhase(s({ step: { mode: 'reps', auto: true } })), 'auto');
  assert.equal(playerPhase(s({ step: { mode: 'time' } })), 'timed');
  assert.equal(playerPhase(s({ phase: 'await', wait: 'start' })), 'waiting');
  assert.equal(playerPhase(s({ phase: 'await', wait: 'done' })), 'timeUp');
  assert.equal(playerPhase(s({ phase: 'switch' })), 'switch');
  assert.equal(playerPhase(s({ phase: 'rest' })), 'rest');
  assert.equal(playerPhase(s({ phase: 'complete' })), 'done');
  assert.equal(playerPhase(s({ state: 'paused', phase: 'rest' })), 'rest', 'a pause keeps its phase');
  for (const bad of [null, undefined, {}, s({ state: 'idle', phase: null }), s({ state: 'finished' }), s({ phase: 'x' })]) {
    assert.equal(playerPhase(bad), null);
  }
  const idle = playerModel(new StrengthRecorder({ now: () => T0 }).stats());
  assert.equal(idle.phase, null);
  assert.equal(idle.done, null);
  assert.equal(idle.title, '');
  assert.deepEqual(idle.buttons.map((b) => b.enabled), [false, false, false], 'nothing to tap without a workout');
  assertClean(idle, 'idle');
});

// ---- every phase on the real engine ------------------------------------------------------------------------------------

test('get ready: the first exercise playing, its target and usual dose, "Start now" (a tap ends the get-ready)', () => {
  const r = engine('st-band-upper').start();
  const m = r.m({ keepOn: true, safety: true, voice: false });
  assert.equal(m.phase, 'ready');
  assert.equal(m.overline, 'Get ready');
  assert.equal(m.title, 'Band pull-apart');
  assert.equal(m.target, '15 reps · Light band', 'a level hint: no band of his listed yet');
  assert.equal(m.last, 'Usual: 3 × 15–20 reps');
  assert.deepEqual([m.done.kind, m.done.label, m.done.value, m.done.action, m.done.primary], ['startNow', 'Start now', '10',
    'skip', true]);
  assert.deepEqual([m.countdown.left, m.countdown.total, m.countdown.frac], [10, 10, 1]);
  assert.equal(m.done.aria, 'Start now, Band pull-apart');
  assert.deepEqual([m.stage.show, m.stage.playing, m.stage.tap, m.stage.fig], [true, true, null, 'band-pull-apart']);
  assert.equal(m.stage.label, 'Band pull-apart: a figure shows the movement.');
  assert.deepEqual(m.ready, { keepOn: 'Keep this screen on. If it goes off, the next exercise waits for you.',
    safety: 'Start light. Stop if anything hurts.', voice: { on: false, label: 'Spoken updates', value: 'Off' },
    options: 'Workout options' });
  assert.equal(r.m().ready.keepOn, null, 'the screen-on line only when the view asks for it');
  assert.equal(r.m({ voice: true }).ready.voice.value, 'On');
  assert.deepEqual(m.buttons.map((b) => [b.id, b.label, b.enabled]), [['back', 'Back', false], ['pause', 'Pause', true],
    ['skip', 'Skip', true]], 'Back is off on the first set');
  assert.equal(m.buttons[2].aria, 'Start now');
  assert.equal(m.header.sub, 'Exercise 1 of 6 · about 23 min left');
  assert.equal(m.header.clock, '0:00');
  assert.equal(m.cardLabel, 'Get ready. Band pull-apart. 15 reps, Light band.');
  assert.equal(m.announce, null, '#sr-live is the cues\' own');
  assertClean(m, 'ready');
  r.run(4);
  assert.equal(r.m().done.value, '6');
  assert.ok(Math.abs(r.m().countdown.frac - 0.6) < 1e-9);
});

test('a rep set: "Set 1 of 3", the Done block "15 reps" + Done, the stage a Done target, what comes next', () => {
  const r = engine('st-band-upper').start().run(10.25);
  const m = r.m();
  assert.equal(m.phase, 'reps');
  assert.equal(m.overline, 'Set 1 of 3');
  assert.deepEqual([m.done.kind, m.done.label, m.done.value, m.done.unit, m.done.primary, m.done.action],
    ['done', 'Done', '15', 'reps', true, 'completeSet']);
  assert.equal(m.stage.tap, 'completeSet', 'the whole stage is a Done target (the same action)');
  assert.equal(m.done.aria, 'Done, Band pull-apart, set 1 of 3');
  assert.equal(m.next, 'Next: Band pull-apart · 15 reps · Light band');
  assert.equal(m.cardLabel, 'Set 1 of 3. Band pull-apart. 15 reps, Light band.');
  assert.deepEqual([m.setNo, m.setCount, m.roundNo, m.roundCount], [1, 3, 1, 1]);
  assert.deepEqual([m.bar.total, m.bar.index, m.bar.done], [16, 0, 0]);
  r.run(15);
  assert.ok(r.m().bar.fill > 0 && r.m().bar.fill <= 1, 'the current set fills against reps × tempo');
  assert.deepEqual(r.m().buttons.map((b) => [b.id, b.aria]), [['back', 'Back to the previous set'], ['pause', 'Pause'],
    ['skip', 'Skip this set']]);
  assertClean(m, 'reps');
});

test('rests: the overline by kind, the ring, −15 s / +15 s, the "what you did" row, the next-up card', () => {
  const r = engine('st-band-upper').start().run(10.25);
  r.e.completeSet();
  r.run(1);
  let m = r.m();
  assert.equal(m.phase, 'rest');
  assert.equal(m.overline, 'Rest');
  assert.equal(m.title, '');
  assert.equal(m.done, null, 'no primary during a rest');
  assert.equal(m.big, '0:44');
  assert.deepEqual([m.countdown.left, m.countdown.total], [44, 45]);
  assert.deepEqual([m.rest.minus.label, m.rest.minus.aria, m.rest.minus.action, m.rest.minus.arg, m.rest.minus.enabled],
    ['−15 s', '15 seconds less', 'addRest', -15, true]);
  assert.deepEqual([m.rest.plus.label, m.rest.plus.aria, m.rest.plus.arg, m.rest.plus.enabled], ['+15 s',
    '15 seconds more', 15, true]);
  assert.deepEqual(m.buttons.map((b) => [b.label, b.aria]), [['Back', 'Back to the set you just did'], ['Pause', 'Pause'],
    ['Skip rest', 'Skip the rest']]);
  assert.deepEqual([m.did.line, m.did.text, m.did.unit, m.did.load, m.did.min, m.did.max, m.did.step],
    ['Band pull-apart · set 1 of 3', '15', 'reps', 'Light band', 0, 200, 1]);
  assert.deepEqual([m.did.less.aria, m.did.more.aria, m.did.skippedLabel, m.did.fixLabel],
    ['One rep fewer', 'One rep more', 'Skipped', null]);
  assert.deepEqual([m.nextUp.overline, m.nextUp.name, m.nextUp.target, m.nextUp.fig], ['Next · set 2 of 3',
    'Band pull-apart', '15 reps · Light band', 'band-pull-apart']);
  assert.equal(m.stage.show, false, 'portrait: the rest shows its ring, the row and the next-up card');
  assert.deepEqual([r.m({ width: 844, height: 390 }).stage.show, r.m({ width: 844, height: 390 }).stage.still],
    [true, true], 'landscape: the next exercise\'s still on the left');
  assert.equal(m.restLabel, 'Rest, 45 seconds left. Next: Band pull-apart, 15 reps, Light band.', '5 s steps');
  r.run(2);
  assert.equal(r.m().restLabel, m.restLabel, 'the accessible name moves in 5 s steps only');
  r.run(3);
  assert.equal(r.m().restLabel, 'Rest, 40 seconds left. Next: Band pull-apart, 15 reps, Light band.');
  r.e.addRest(600);
  assert.equal(r.m().rest.plus.enabled, false, 'at 10:00 left');
  assertClean(m, 'rest');
  // Skip rest, then the rest before the next exercise
  r.e.skip();
  r.run(0.5);
  assert.equal(r.m().phase, 'reps');
  for (let k = 0; k < 2; k += 1) {
    r.e.completeSet();
    r.run(0.5);
    if (r.e.stats().step?.restKind === 'set') r.e.skip();
    r.run(0.5);
  }
  assert.equal(r.e.stats().step?.restKind, 'next');
  assert.equal(r.m().overline, 'Rest · next exercise');
  assert.equal(r.m().nextUp.overline, 'Next · set 1 of 3');
  assert.equal(r.m().nextUp.name, 'Band row');
});

test('a round rest reads "Round 2 of 2 next", a block rest before a cool-down "Next: cool-down"', () => {
  const r = engine('st-core-10').start();
  r.until((s) => s.phase === 'rest' && s.step?.restKind === 'round', 400);
  assert.equal(r.m().overline, 'Round 2 of 2 next');
  assert.equal(r.m().nextUp.overline, 'Next', 'one set per round');
  const custom = { id: 'sw-test', name: 'Test', source: 'custom', intensity: 'steady', blocks: [
    { kind: 'main', format: 'sets', rounds: 1, roundRestSec: 0, items: [
      { ex: 'push-up', mode: 'reps', reps: 10, sets: 1, restSec: 0, load: null, perSide: false }] },
    { kind: 'cooldown', format: 'circuit', rounds: 1, roundRestSec: 0, items: [
      { ex: 'plank', mode: 'time', sec: 20, sets: 1, restSec: 0, load: null, perSide: false }] }] };
  const c = engine(custom).start().run(10.25);
  c.e.completeSet();
  c.run(0.5);
  assert.equal(c.m().overline, 'Next: cool-down');
  c.until((s) => s.phase === 'work' && s.leadInSec === 0, 30);
  assert.equal(c.m().overline, 'Cool-down', 'one set of one round in the cool-down');
});

test('timed sets: the timer and Done early, "Time · tap Done", Start after a rest, the lead-in "Starts in" 3-2-1', () => {
  // Move on by itself off waits only after a rest (2.0 I1, CONTRACT_CHANGES §5.13): the first set starts by itself
  // when the get-ready ends; the set after a rest that ran out waits for Start.
  const r = engine('st-7min', { autoNext: false }).start().run(10.25);
  let m = r.m();
  assert.equal(m.phase, 'timed', 'Move on by itself off: the first set still starts by itself after the get-ready');
  assert.equal(m.overline, 'Exercise 1 of 12', 'one set of one round');
  assert.deepEqual([m.done.kind, m.done.label, m.done.value, m.done.primary, m.stage.tap, m.stage.playing],
    ['doneEarly', 'Done early', '0:30', false, null, true], 'the stage never ends a timed set by accident');
  r.run(10);
  assert.equal(r.m().done.value, '0:20');
  assert.equal(r.m().buttons[0].aria, 'Restart this set', 'Back more than 3 s into a timed set restarts it');
  assert.ok(Math.abs(r.m().bar.fill - 1 / 3) < 0.01);
  r.run(20);
  m = r.m();
  assert.equal(m.phase, 'timeUp');
  assert.deepEqual([m.done.kind, m.done.label, m.done.caption, m.done.value, m.done.primary, m.stage.tap],
    ['timeUp', 'Done', 'Time · tap Done', '0:00', true, 'completeSet']);
  assert.deepEqual(m.waiting, { cause: 'autoNext', wait: 'done' });
  assert.equal(m.bar.fill, 1);
  assertClean(m, 'timeUp');
  r.e.completeSet();
  r.run(0.25);
  assert.equal(r.m().phase, 'rest');
  r.until((s) => s.phase === 'await', 120);   // the rest runs out by itself
  m = r.m();
  assert.equal(m.phase, 'waiting', 'Move on by itself off: the timed set after a rest waits for Start');
  assert.deepEqual(m.waiting, { cause: 'autoNext', wait: 'start' });
  assert.equal(m.overline, 'Exercise 2 of 12');
  assert.deepEqual([m.done.kind, m.done.label, m.done.primary, m.done.action, m.stage.tap], ['start', 'Start', true, 'go', 'go']);
  assert.match(m.done.value, /^\d+:\d\d$/);
  assert.match(m.done.aria, /^Start, \S/);
  const name = m.done.aria.slice('Start, '.length);
  assertClean(m, 'waiting');
  r.e.go();
  r.run(0.25);
  m = r.m();
  assert.equal(m.phase, 'lead');
  assert.deepEqual([m.done.kind, m.done.label, m.done.value, m.done.primary, m.done.action, m.stage.tap, m.stage.playing],
    ['lead', 'Starts in', '3', false, 'completeSet', null, false]);
  assert.equal(m.done.aria, `Start now, ${name}`);
  assert.deepEqual([m.countdown.left, m.countdown.total], [3, 3]);
  r.run(3);
  assert.equal(r.m().phase, 'timed');
});

test('a rep set that ends on its own: "Ends on its own · tap to end now", its countdown, the stage ends it now', () => {
  const r = engine('st-full-body', { repSets: 'auto' }).start().run(10.25);
  const m = r.m();
  assert.equal(m.phase, 'auto');
  assert.equal(m.overline, 'Round 1 of 3');
  assert.deepEqual([m.done.kind, m.done.label, m.done.caption, m.done.value, m.done.unit, m.done.action, m.stage.tap],
    ['endNow', 'Done', 'Ends on its own · tap to end now', '12', 'reps', 'completeSet', 'completeSet']);
  assert.equal(m.done.aria, 'End this set now, Bodyweight squat');
  assert.ok(m.countdown.total > 30, 'reps × tempo + 5 s');
  assertClean(m, 'auto');
});

test('switch sides: the right side\'s card mirrored, 5 → 1, a tap starts the right side now', () => {
  const r = engine('st-core-10').start();
  r.until((s) => s.phase === 'switch', 400);
  const m = r.m();
  assert.equal(m.phase, 'switch');
  assert.equal(m.overline, 'Switch sides');
  assert.equal(m.title, 'Side plank');
  assert.equal(m.target, '0:20', '3.4: the side tag says the side');
  assert.deepEqual(m.sideTag, { kind: 'R', text: 'Right side' });
  assert.deepEqual([m.side, m.sideLabel, m.stage.mirror], ['R', 'Right', true]);
  assert.deepEqual([m.done.kind, m.done.label, m.done.caption, m.done.value, m.done.action, m.done.side],
    ['switch', 'Start now', 'Switch sides', '5', 'skip', 'Right']);
  assert.equal(m.cardLabel, 'Switch sides. Side plank. 20 seconds, Right.');
  r.run(5);
  assert.equal(r.m().phase, 'timed');
  assert.equal(r.m().target, '0:20');
  assert.deepEqual(r.m().sideTag, { kind: 'R', text: 'Right side' });
  assert.equal(r.m().done.side, 'Right', 'the side pill');
});

test('the waiting screen after an away: "Welcome back", the set that ended while away, Start; the toast', () => {
  // a timed set running when the screen went off ends on time; the rest runs; the next set waits
  const r = engine('st-7min').start().run(22);
  r.hide().run(60, { hidden: true }).show().run(0.25);
  let m = r.m();
  assert.equal(m.phase, 'waiting');
  assert.equal(m.overline, 'Welcome back');
  assert.equal(m.title, 'Wall sit');
  assert.deepEqual([m.done.kind, m.done.action, m.stage.tap], ['start', 'go', 'go']);
  assert.deepEqual(m.waiting, { cause: 'away', wait: 'start' });
  assert.deepEqual([m.did.name, m.did.text, m.did.away, m.did.mode, m.did.step], ['Jumping jack', '0:30', true, 'time', 5]);
  assert.equal(m.away.notice, 'You were away for 1 minute. Your jumping jacks ended at 0:30: fix it below if you stopped early.');
  assert.equal(m.away.setsEnded, 1);
  r.e.go();
  r.run(0.25);
  assert.equal(r.m().overline, 'Exercise 2 of 12', 'any tap ends the waiting screen');
  assert.equal(r.m().away, null);
  // a rest that ended while away: a rep set (Wait for Done) starts from the return, Done as usual
  const b = engine('st-band-upper').start().run(19.25);
  b.e.completeSet();
  b.hide().run(90, { hidden: true }).show().run(0.25);
  m = b.m();
  assert.equal(m.phase, 'reps');
  assert.equal(m.overline, 'Welcome back');
  assert.deepEqual([m.did.now, m.did.ex, m.did.value], [true, 'band-pull-apart', 15],
    'no set ended while away: only the reps of the set on the card (2.10.6), to change before Done');
  assert.equal(m.away.notice, 'You were away for 1 minute 30 seconds. The rest ended; Band pull-apart waits for you.');
  assert.equal(awayNotice({ ...b.e.stats(), away: { ...b.e.stats().away, gapSec: 9 } }), null, 'under 10 s: no toast');
  assert.equal(awayNotice({ ...b.e.stats(), away: { gapSec: 30, waiting: true, setsEnded: 0, restsDone: 0 } }),
    'You were away for 30 seconds. Band pull-apart waits for you.');
  assert.equal(awayNotice(null), null);
  assertClean(m, 'away');
});

test('back during the rest after a set that ended while away: the toast and the row there, then never again — the '
  + 'engine keeps stats().away until a tap, and a circuit that moves on by itself never gets one', () => {
  // the 7-minute circuit: away from 10 s into the first set until 5 s into the 10 s rest after it
  const r = engine('st-7min').start().run(20.25);
  r.hide().run(25, { hidden: true }).show().run(0.25);
  let m = r.m();
  assert.equal(m.phase, 'rest');
  assert.equal(m.away.notice,
    'You were away for 25 seconds. Your jumping jacks ended at 0:30: fix it below if you stopped early.');
  assert.equal(m.away.at, r.e.stats().away.at, 'the toast\'s key: once per away');
  assert.deepEqual([m.did.name, m.did.text, m.did.away], ['Jumping jack', '0:30', true], 'the row to fix it');
  let sets = 0;
  r.run(500, { each: (s) => {
    const x = playerModel(s, { workout: r.e.workout });
    if (!['lead', 'timed', 'waiting', 'timeUp', 'reps', 'auto', 'rest', 'switch'].includes(x.phase)) return;
    if (!sets && x.phase === 'rest') return;   // still the rest he came back to
    if (x.phase !== 'rest') {
      sets += 1;
      assert.notEqual(x.overline, 'Welcome back', `${s.step.ex}: a set that began by itself in sight`);
      // 2.10.6: a rep set's own "Reps you did", or after a set (switch sides, get-ready, waiting) the set just logged
      const ok = x.did === null || (x.phase === 'reps' && x.did.now === true && x.did.ex === s.step.ex)
        || (['switch', 'ready', 'waiting'].includes(x.phase) && x.did.away === false && x.did.now !== true);
      assert.ok(ok, `${s.step.ex} (${x.phase}): no "what you did" row of an older set on its card`);
    }
    assert.equal(x.away, null, `${x.phase} ${s.step?.ex ?? ''}: no toast, no away screen any more`);
  } });
  assert.equal(r.e.stats().phase, 'complete');
  assert.ok(sets > 100, `${sets} later frames checked`);
  // the left side of a side plank ends while away, back during the switch: the toast there, the left side's row on the
  // right side's card ("Welcome back"), and neither after it
  const k = engine('st-core-10').start();
  k.until((s) => s.phase === 'work' && s.step?.ex === 'side-plank' && s.step.side === 'L' && s.leadInSec === 0
    && s.remainingSec <= 8);
  k.hide().run(10, { hidden: true }).show().run(0.25);
  m = k.m();
  assert.equal(m.phase, 'switch');
  assert.equal(m.away.notice,
    'You were away for 10 seconds. Your side plank ended at 0:20: fix it below if you stopped early.');
  k.until((s) => s.phase === 'work' && s.step?.side === 'R');
  m = k.m();
  assert.deepEqual([m.overline, m.side, m.did?.away, m.did?.text], ['Welcome back', 'R', true, '0:20']);
  k.until((s) => s.phase === 'rest');
  assert.deepEqual([k.m().away, k.m().did.away], [null, false], 'the rest after the right side is a plain rest');
  k.until((s) => s.phase === 'work' && s.leadInSec === 0);
  assert.deepEqual([k.m().overline, k.m().did], ['Round 1 of 2', null]);
  // no rest between: a timed set ends while away, the rep set after it starts from the return — "Welcome back", the
  // timed set's row, the toast; Done ends all of it
  const custom = { id: 'sw-norest', name: 'No rest', source: 'custom', intensity: 'steady', blocks: [
    { kind: 'main', format: 'sets', rounds: 1, roundRestSec: 0, items: [
      { ex: 'plank', mode: 'time', sec: 20, sets: 1, restSec: 0, load: null, perSide: false },
      { ex: 'push-up', mode: 'reps', reps: 10, sets: 2, restSec: 30, load: null, perSide: false }] }] };
  const n = engine(custom).start();
  n.until((s) => s.phase === 'work' && s.step?.ex === 'plank' && s.leadInSec === 0 && s.remainingSec <= 5);
  n.hide().run(20, { hidden: true }).show().run(0.25);
  m = n.m();
  assert.deepEqual([m.phase, m.overline, m.title, m.did?.name, m.did?.away],
    ['reps', 'Welcome back', 'Push-up', 'Plank', true]);
  assert.equal(m.away.notice,
    'You were away for 20 seconds. Your plank ended at 0:20: fix it below if you stopped early.');
  n.e.completeSet();
  n.run(0.5);
  assert.deepEqual([n.m().phase, n.m().away, n.m().did.name], ['rest', null, 'Push-up']);
});

test('the toast says "The rest ended" only for a rest: a get-ready or a side switch that ended while away is not '
  + 'one', () => {
  // the get-ready ran out while away: the first set (a rep set) starts from the return
  const g = engine('st-band-upper').start().run(3);
  g.hide().run(30, { hidden: true }).show().run(0.25);
  assert.equal(g.m().overline, 'Welcome back');
  assert.equal(g.m().away.notice, 'You were away for 30 seconds. Band pull-apart waits for you.');
  // the switch ran out while away (the left side ended in sight): the right side waits for Start
  const k = engine('st-core-10').start();
  k.until((s) => s.phase === 'switch');
  k.hide().run(30, { hidden: true }).show().run(0.25);
  assert.deepEqual([k.m().phase, k.m().side, k.m().overline], ['waiting', 'R', 'Welcome back']);
  assert.equal(k.m().away.notice, 'You were away for 30 seconds. Side plank waits for you.');
  // a rest (the earlier test: "The rest ended; Band pull-apart waits for you.") keeps its words
  const stats = { ...k.e.stats(), workIndex: 3, step: { ...k.e.stats().step, side: null } };
  assert.equal(awayNotice(stats), 'You were away for 30 seconds. The rest ended; Side plank waits for you.');
});

test('paused: the frame frozen behind the sheet, Resume; the sheet\'s lines; "Still there?" after 10 minutes', () => {
  const r = engine('st-core-10').start().run(15);
  r.e.pause();
  r.run(2);
  let m = r.m({ workoutName: 'Core 10', sets: r.e.sets, kcal: 12.4 });
  assert.equal(m.phase, 'timed', 'the phase it froze');
  assert.equal(m.paused, true);
  assert.deepEqual(m.buttons.map((b) => [b.id, b.label, b.enabled, b.action]), [['back', 'Back', false, null],
    ['resume', 'Resume', true, 'resume'], ['skip', 'Skip', false, null]]);
  assert.deepEqual([m.done.enabled, m.stage.tap, m.stage.playing], [false, null, false]);
  const p = m.pausedSheet;
  assert.equal(p.title, 'Paused · 0:15');
  assert.equal(p.sub, 'Core 10 · exercise 1 of 5');
  assert.deepEqual(p.stats.map((x) => [x.label, x.value]), [['Time', '0:15'], ['Sets', '0 of 12'], ['kcal', '12 est.']],
    'no REPS row: Core 10 has no rep set');
  assert.deepEqual(p.skipExercise, { label: 'Skip this exercise (2 sets left)', enabled: true, action: 'skipExercise',
    n: 2 });
  assert.deepEqual(p.menu.map((x) => x.label), ['How to do this exercise', 'Workout options', 'Discard workout']);
  assert.deepEqual([p.resume.label, p.hold.label, p.still, p.note], ['Resume', 'Hold to finish', null, null]);
  r.run(600);
  assert.deepEqual(r.m().pausedSheet.still, { text: "Still there? You've been paused for 10 minutes.",
    save: 'Finish and save' });
  assert.equal(pausedModel(r.e.stats()).sub, 'Workout · exercise 1 of 5', 'no name given: "Workout"');
  // restored from a snapshot: paused, the timed set waiting for Start, the pause clock new
  const back = StrengthRecorder.restore(r.e.snapshot(), { now: () => r.clock.now + 5000 });
  m = playerModel(back.stats(), { workoutName: 'Core 10' });
  assert.deepEqual([m.phase, m.paused, m.waiting.cause], ['waiting', true, 'restore']);
  assert.equal(m.pausedSheet.note, 'Your workout is back where you left off.');
  assert.equal(m.pausedSheet.still, null, 'after a restore only the engine\'s 600 s long-pause says it');
  assert.ok(playerModel(back.stats(), { stillThere: true }).pausedSheet.still);
  assertClean(m, 'restored');
});

test('the idle pause, Skip and its Undo, Skip this exercise, Back from the end', () => {
  const r = engine('st-band-upper').start().run(13);
  r.e.skip();
  r.run(0.5);
  let m = r.m();
  assert.equal(m.overline, 'Set 2 of 3', 'its own rest dropped');
  assert.deepEqual([m.undo.text, m.undo.label, m.undo.action], ['Set skipped', 'Undo', 'undoSkip']);
  assert.ok(m.undo.leftMs > 5000 && m.undo.leftMs <= 6000);
  r.e.undoSkip();
  assert.equal(r.m().overline, 'Set 1 of 3');
  assert.equal(r.m().undo, null);
  r.run(301);
  m = r.m({ sets: r.e.sets });
  assert.deepEqual([m.paused, m.pausedSheet.note], [true, 'Paused after 5 minutes without a tap.']);
  assert.deepEqual(m.pausedSheet.stats.map((x) => x.label), ['Time', 'Sets', 'Reps'], 'rep sets: the REPS row');
  r.e.resume();
  assert.equal(r.e.skipExercise(), 3);
  r.run(0.5);
  assert.equal(r.m().overline, 'Set 1 of 3');
  assert.equal(r.m().title, 'Band row');
});

test('the end: "Workout done" on the stage, no Done block, the ring full', () => {
  const r = engine('st-band-upper').start();
  const rider = (s) => {
    if (s.phase === 'work' && s.step?.mode === 'reps' && s.phaseElapsedSec >= 5) r.e.completeSet();
    else if (s.phase === 'rest') r.e.skip();
  };
  r.run(1500, { each: rider });
  const m = r.m();
  assert.equal(m.phase, 'done');
  assert.deepEqual([m.overline, m.title, m.done, m.stage.done, m.header.sub, m.header.progress, m.big],
    ['', 'Workout done', null, true, '', 1, null]);
  assert.deepEqual(m.buttons.map((b) => b.id === 'back' || b.enabled), [true, false, false], 'Pause and Skip are off');
  assertClean(m, 'done');
});

// ---- every frame of every library workout --------------------------------------------------------------------------

test('every frame of every library workout, both ways of running rep sets, Move on by itself on and off, every '
  + 'window: clean copy, a Done block ≥ 88 px, the stage a Done target where it shows, #sr-live never the view\'s', () => {
  const seen = new Set();
  let frames = 0;
  for (const w of STRENGTH_LIBRARY) {
    for (const repSets of ['tap', 'auto']) {
      for (const autoNext of [true, false]) {
        const r = engine(w, { repSets, autoNext }).start();
        let k = 0;
        const rider = (s) => {
          k += 1;
          if (s.phase === 'work' && s.leadInSec === 0 && s.step?.mode === 'reps' && !s.step.auto && s.phaseElapsedSec >= 4) {
            r.e.completeSet();
          } else if (s.phase === 'await' && s.phaseElapsedSec >= 1) {
            if (s.wait === 'start') r.e.go(); else r.e.completeSet();
          } else if (autoNext && s.phase === 'rest' && s.remainingSec > 6 && k % 7 === 0) {
            r.e.addRest(-15);   // with Move on by itself off, rests run out by themselves: the waits after them (I1)
          }
          if (k % 3) return;
          const [width, height] = SIZES[k % SIZES.length];
          const m = playerModel(s, { width, height, workout: r.e.workout, voice: true, keepOn: true, safety: true });
          frames += 1;
          seen.add(m.phase);
          assertClean(m, `${w.id}/${repSets}/${autoNext}/${s.phase}@${width}x${height}`);
          assert.equal(m.announce, null);
          assert.ok(m.layout.donePx >= 88, 'Done ≥ 88 px tall in every window');
          assert.ok(m.layout.controlsPx >= 56);
          if (m.stage.show && m.done?.primary && ['completeSet', 'go'].includes(m.done.action)) {
            assert.equal(m.stage.tap, m.done.action, 'the stage is a Done target in every layout that shows it');
          }
          if (m.phase === 'rest') assert.ok(m.rest && m.nextUp && !m.done);
          if (m.phase && m.phase !== 'rest' && m.phase !== 'done') assert.ok(m.title && m.done, `${m.phase} has a card`);
        };
        r.run(2400, { each: rider });
        assert.equal(r.e.stats().phase, 'complete', `${w.id} played to the end`);
      }
    }
  }
  assert.ok(frames > 10_000, `${frames} frames`);
  for (const phase of ['ready', 'lead', 'reps', 'auto', 'timed', 'timeUp', 'waiting', 'switch', 'rest', 'done']) {
    assert.ok(seen.has(phase), `the run met ${phase}`);
  }
});

// ---- window sizes ----------------------------------------------------------------------------------------------------

test('playerLayout: portrait, landscape, short windows and the pop-up view (PLAN §4.7 Layouts)', () => {
  const L = (w, h, o = {}) => playerLayout({ width: w, height: h, ...o });
  const cols = (l) => [l.kind, l.donePx, l.ringPx, l.controlsPx, l.stage, l.stagePx];
  assert.deepEqual(cols(L(390, 844)), ['portrait', 144, 200, 64, 'figure', 400], 'the stage up to 400 px');
  assert.deepEqual(cols(L(360, 640)), ['portrait', 120, 180, 64, 'figure', 264], 'under 700 px tall; 250–278 px stage');
  assert.deepEqual(cols(L(844, 390)), ['landscape', 112, 160, 56, 'figure', 342], 'a ≈ 342 px square on the left');
  for (const [w, h] of [[412, 430], [360, 400], [455, 412]]) {
    assert.deepEqual(cols(L(w, h)), ['compact', 104, 140, 56, 'still', 96], `${w} × ${h}: a 96 px still`);
  }
  const pop = L(360, 320);
  assert.deepEqual(cols(pop), ['popup', 88, 112, 56, 'none', 0]);
  assert.deepEqual([pop.oneLine, pop.fixChip], [true, true], 'the next-up card on one line, the fix row behind "Fix"');
  assert.equal(L(1024, 768).kind, 'landscape');
  assert.equal(L(844, 390, { landscape: false }).kind, 'compact', 'the view may forbid the two columns');
  assert.equal(L(600, 800, { landscape: true }).kind, 'landscape');
  assert.equal(L().kind, 'portrait', 'no size: 390 × 844');
  assert.equal(L(NaN, -1).width, 390);
  for (const [w, h] of SIZES) {
    const l = L(w, h);
    assert.ok(l.donePx >= 88 && l.controlsPx >= 56 && l.ringPx >= 112, `${w} × ${h}`);
    assert.equal(l.dropLeft, false, `${w} × ${h} keeps "about 11 min left"`);
    assert.ok(l.overlinePx <= PLAYER_RULES.overlineMaxPx);
  }
  assert.equal(L(270, 600).dropLeft, true, 'a narrow split screen drops the second part');
  assert.equal(L(390, 844, { subWidth: 200 }).dropLeft, true, 'or the width the view measured');
  assert.ok(Object.isFrozen(PLAYER_LAYOUTS) && Object.isFrozen(PLAYER_LAYOUTS.popup));
});

test('the model in every window: the header sub-line, the stage, the "Fix" chip; rotation changes nothing logged', () => {
  const r = engine('st-full-body').start().run(12);
  const portrait = r.m({ width: 390, height: 844 });
  const narrow = r.m({ width: 270, height: 600 });
  assert.equal(portrait.header.sub, 'Exercise 1 of 6 · about 17 min left');
  assert.equal(narrow.header.sub, 'Exercise 1 of 6');
  assert.deepEqual([r.m({ width: 412, height: 430 }).stage.still, r.m({ width: 360, height: 320 }).stage.show],
    [true, false]);
  assert.equal(r.m({ figures: 'still' }).stage.still, true, 'Moving pictures: Still');
  assert.equal(r.m({ reducedMotion: true }).stage.still, true);
  const keys = (m) => JSON.stringify({ ...m, layout: null, stage: { ...m.stage, show: null, still: null },
    header: { ...m.header, sub: null }, did: m.did ? { ...m.did, fixLabel: null } : null });
  for (const [w, h] of SIZES) assert.equal(keys(r.m({ width: w, height: h })), keys(portrait), `${w} × ${h}`);
  r.e.completeSet();
  r.run(1);
  assert.equal(r.m({ width: 360, height: 320 }).did.fixLabel, 'Fix');
  assert.equal(r.m({ width: 390, height: 844 }).did.fixLabel, null);
});

test('the overline drops its round part when it would pass 200 px (the pseudo-locale doubles short strings)', () => {
  const step = { kind: 'work', ex: 'push-up', mode: 'reps', target: { reps: 10, sec: null, kg: null, band: null },
    set: 2, sets: 3, round: 1, rounds: 3, side: null, blockKind: 'main', auto: false, prev: null };
  const stats = { state: 'running', phase: 'work', leadInSec: 0, step, exNo: 2, exCount: 6, workCount: 9, workIndex: 4 };
  assert.equal(playerModel(stats).overline, 'Set 2 of 3 · Round 1 of 3');
  assert.equal(playerModel(stats, { width: 230, height: 640 }).overline, 'Set 2 of 3 · Round 1 of 3',
    '25 characters ≈ 170 px fit a 198 px column');
  assert.equal(playerModel(stats, { width: 190, height: 640 }).overline, 'Set 2 of 3', 'not a 158 px one');
  try {
    setPseudoLocale(pseudo);
    const m = playerModel(stats);
    assert.match(m.overline, /^⟦.*2.*3.*⟧$/u, 'every screen line goes through t()');
    assert.doesNotMatch(m.overline, /·/, 'the round part is dropped');
    for (const [path, text] of strings({ o: m.overline, t: m.title, g: m.target, d: m.done.label, b: m.buttons })) {
      if (!/aria|id|action/.test(path) && text) assert.match(text, /⟦/u, `${path} = ${text}`);
    }
  } finally {
    setPseudoLocale(null);
  }
});

// ---- targets and names -----------------------------------------------------------------------------------------------

test('targetText: reps, time, a weight through fmtLoad (kg, lb, a pair), a band, a level hint, the sides, spoken', () => {
  const T = (target, o) => targetText(target, o);
  assert.equal(T({ reps: 12 }), '12 reps');
  assert.equal(T({ reps: 1 }), '1 rep');
  assert.equal(T({ sec: 40 }, { mode: 'time' }), '0:40');
  assert.equal(T({ sec: 40 }, { mode: 'time', side: 'each' }), '0:40 each side');
  assert.equal(T({ reps: 12, kg: 8 }), '12 reps · 8 kg');
  assert.equal(T({ reps: 12, kg: 8, pair: true }), '12 reps · 2 × 8 kg');
  assert.equal(T({ reps: 12, kg: 8 }, { units: 'imperial' }), '12 reps · 17.6 lb', 'converted, never relabelled');
  assert.equal(T({ reps: 12, band: { level: 3, colour: 'red' } }), '12 reps · Red · Medium');
  assert.equal(T({ reps: 12, band: { level: 3, colour: null } }), '12 reps · Medium band');
  assert.equal(T({ reps: 12, band: { level: 9, colour: 'red' } }), '12 reps', 'an unknown level says nothing');
  assert.equal(T({ reps: 8 }, { side: 'L' }), '8 reps · Left');
  assert.equal(T({ sec: 20 }, { mode: 'time', side: 'R' }), '0:20 · Right');
  assert.equal(T({ reps: 12, band: { level: 3, colour: 'red' } }, { spoken: true, side: 'L' }), '12 reps, Red, Medium, Left');
  assert.equal(T({ sec: 90 }, { mode: 'time', spoken: true }), '1 minute 30 seconds');
  assert.equal(T({ sec: 30, reps: null }), '0:30', 'the mode from the target');
  assert.equal(T(null), '');
  assert.equal(T({ reps: null }), '');
});

test('nextText and exerciseName: names from the catalogue, your own exercise as typed, a nameOf of the caller', () => {
  const next = { ex: 'push-up', mode: 'reps', target: { reps: 10, kg: null, band: null }, side: null };
  assert.equal(nextText(next), 'Next: Push-up · 10 reps');
  assert.equal(nextText({ ...next, ex: 'reverse-lunge', side: 'L', target: { reps: 8 } }), 'Next: Reverse lunge · 8 reps · Left');
  assert.equal(nextText(null), '');
  assert.equal(exerciseName('bench-dip'), 'Chair dip');
  const workout = { exercises: [{ id: 'cx-towel', name: ' Towel row ', fig: 'banded-row' }] };
  assert.equal(exerciseName('cx-towel', { workout }), 'Towel row');
  assert.equal(nextText({ ...next, ex: 'cx-towel' }, { workout }), 'Next: Towel row · 10 reps');
  assert.equal(exerciseName('push-up', { nameOf: () => 'Pompe' }), 'Pompe');
  assert.equal(exerciseName('push-up', { nameOf: () => { throw new Error('x'); } }), 'Push-up');
  assert.equal(exerciseName('no-such'), '');
  assert.equal(exerciseName(null), '');
  const own = playerModel({ state: 'running', phase: 'work', leadInSec: 0, step: { ...next, ex: 'cx-towel', set: 1,
    sets: 1, round: 1, rounds: 1, blockKind: 'main' } }, { workout });
  assert.deepEqual([own.title, own.stage.fig], ['Towel row', 'banded-row'], 'a borrowed catalogue figure');
});

test('"Last time" from the step\'s prev, else the usual dose — only when the set runs in the exercise\'s own mode', () => {
  const base = { state: 'running', phase: 'work', leadInSec: 0, exNo: 1, exCount: 1 };
  const step = (o) => ({ kind: 'work', ex: 'push-up', mode: 'reps', target: { reps: 10 }, set: 1, sets: 3, round: 1,
    rounds: 1, side: null, blockKind: 'main', prev: null, ...o });
  assert.equal(playerModel({ ...base, step: step({ prev: { mode: 'reps', reps: 12, kg: 8, pair: false } }) }).last,
    'Last time: 12 reps · 8 kg');
  assert.equal(playerModel({ ...base, step: step({ prev: { mode: 'reps', reps: 12, band: { level: 4, colour: 'blue' } } }) })
    .last, 'Last time: 12 reps · Blue · Heavy');
  assert.equal(playerModel({ ...base, step: step({}) }).last, 'Usual: 3 × 6–12 reps');
  assert.equal(playerModel({ ...base, step: step({ ex: 'plank', mode: 'time', target: { sec: 30 } }) }).last,
    'Usual: 3 × 0:20–0:45');
  assert.equal(playerModel({ ...base, step: step({ ex: 'dead-bug', mode: 'time', target: { sec: 40 } }) }).last, null,
    'dead bug as 40 s: its usual dose counts reps');
  assert.equal(playerModel({ ...base, step: step({ ex: 'cx-x' }) }).last, null);
  const prevAria = playerModel({ ...base, step: step({ prev: { mode: 'reps', reps: 12, kg: 8 } }) }).cardLabel;
  assert.equal(prevAria, 'Set 1 of 3. Push-up. 10 reps. Last time 12 reps, 8 kg.');
});

// ---- Finish ----------------------------------------------------------------------------------------------------------

test('finishModel: nothing to save yet, a short one, the plain tap\'s question', () => {
  assert.deepEqual(finishModel({ doneSets: 0, clockSec: 30 }), { kind: 'nothing', title: 'Nothing to save yet',
    body: 'No set is done yet. Discard this workout, or keep going.',
    buttons: [{ id: 'keep', label: 'Keep going', danger: false }, { id: 'discard', label: 'Discard', danger: true }] });
  const short = finishModel({ doneSets: 1, clockSec: 45, activeSec: 45 });
  assert.deepEqual([short.kind, short.title, short.buttons.map((b) => b.id)], ['short',
    'That was a short one (0:45). Save it anyway?', ['discard', 'save']]);
  const save = finishModel({ doneSets: 7, clockSec: 760, activeSec: 700 });
  assert.deepEqual([save.kind, save.title, save.body, save.buttons.map((b) => b.label)], ['save', 'Finish this workout?',
    '12:40 · 7 sets will be saved.', ['Keep going', 'Finish and save']]);
  assert.equal(finishModel({ doneSets: 1, clockSec: 90, activeSec: 90 }).body, '1:30 · 1 set will be saved.');
  assert.equal(finishModel(null).kind, 'nothing');
});

// ---- the frame loop ----------------------------------------------------------------------------------------------------

/** Fake timers: setInterval callbacks run by step(). */
function fakeTimers() {
  const live = new Map();
  let id = 0;
  return {
    setInterval(fn, ms) { id += 1; live.set(id, { fn, ms }); return id; },
    clearInterval(i) { live.delete(i); },
    step(n = 1) { for (let k = 0; k < n; k += 1) for (const { fn } of [...live.values()]) fn(); },
    get count() { return live.size; },
    get ms() { return [...live.values()][0]?.ms ?? null; },
  };
}

function fakeDoc() {
  const doc = new EventTarget();
  doc.hidden = false;
  doc.visibilityState = 'visible';
  doc.set = (hidden) => {
    doc.hidden = hidden;
    doc.visibilityState = hidden ? 'hidden' : 'visible';
    doc.dispatchEvent(new Event('visibilitychange'));
  };
  return doc;
}

test('createPlayerLoop: a frame at once and every 250 ms while visible, none while hidden; it never ticks the engine', () => {
  const r = engine('st-band-upper').start();
  let ticks = 0;
  const tick = r.e.tick.bind(r.e);
  r.e.tick = (...args) => { ticks += 1; return tick(...args); };
  const frames = [];
  const timers = fakeTimers();
  const doc = fakeDoc();
  const loop = createPlayerLoop({ engine: r.e, onFrame: (s) => frames.push(s.phase), timers, doc });
  assert.equal(loop.running, false);
  loop.start();
  loop.start();
  assert.deepEqual([frames.length, timers.count, timers.ms, loop.running], [1, 1, 250, true], 'a frame at once');
  timers.step(4);
  assert.equal(frames.length, 5);
  doc.set(true);
  timers.step(8);
  assert.equal(frames.length, 5, 'nothing while hidden');
  doc.set(false);
  assert.equal(frames.length, 6, 'a frame as soon as it is visible');
  loop.frame();
  assert.equal(frames.length, 7, 'frame(): draw now');
  loop.stop();
  timers.step(4);
  doc.set(true);
  doc.set(false);
  assert.deepEqual([frames.length, timers.count, loop.running], [7, 0, false], 'stopped: no frame, no listener');
  loop.frame();
  assert.equal(frames.length, 7);
  assert.equal(ticks, 0, 'the loop only reads the engine');
  const broken = createPlayerLoop({ engine: { stats() { throw new Error('x'); } }, onFrame: () => assert.fail(), timers,
    doc });
  const quiet = console.error;
  console.error = () => {};
  try {
    broken.start();
    timers.step(2);
    let n = 0;
    const bad = createPlayerLoop({ engine: r.e, onFrame: () => { n += 1; throw new Error('draw'); }, timers, doc });
    bad.start();
    timers.step(2);
    assert.ok(n >= 3, 'a failing frame does not stop the loop');
    broken.stop();
    bad.stop();
  } finally {
    console.error = quiet;
  }
  const fast = createPlayerLoop({ engine: r.e, onFrame() {}, everyMs: 5, timers, doc });
  fast.start();
  assert.equal(timers.ms, 250, 'never faster than a frame every 16 ms; 5 ms falls back to 250');
  fast.stop();
});

test('the frame loop and the model never tick or change the engine (source: no tick(), no engine call)', () => {
  const src = readFileSync(new URL('../js/ui/strength-live.js', import.meta.url), 'utf8');
  const code = src.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*\*)/.test(l)).join('\n');
  assert.doesNotMatch(code, /\.tick\s*\(/);
  assert.doesNotMatch(code, /\.(completeSet|go|skip|back|pause|resume|addRest|fixLast|setHidden|finish|discard)\s*\(/);
  const r = engine('st-core-10').start().run(30);
  const before = JSON.stringify(r.e.snapshot());
  for (let k = 0; k < 20; k += 1) playerModel(r.e.stats(), { width: 390, height: 844 });
  assert.equal(JSON.stringify(r.e.snapshot()), before);
});

// ---- the tones -------------------------------------------------------------------------------------------------------

test('workout-audio.js exports the strength tones: go 990 Hz 150 ms, rest 784 → 523 Hz, pause 660 Hz, resume 660 → 880', () => {
  const f = (kind) => WORKOUT_TONES[kind].map((n) => n.f);
  assert.deepEqual(f('go'), [990]);
  assert.equal(WORKOUT_TONES.go[0].on, 150);
  assert.deepEqual(f('rest'), [784, 523]);
  assert.deepEqual(f('pause'), [660]);
  assert.deepEqual(f('resume'), [660, 880]);
  assert.ok(WORKOUT_TONES.rest[1].at > WORKOUT_TONES.rest[0].at && WORKOUT_TONES.resume[1].at > 0);
  assert.deepEqual(f('count'), [880], 'the 1.3 tones unchanged');
  assert.deepEqual(f('step'), [660, 990]);
  assert.deepEqual(f('done'), [523, 659, 784, 1047]);
  for (const kind of ['go', 'rest', 'pause', 'resume']) {
    assert.ok(Object.isFrozen(WORKOUT_TONES[kind]) && Object.isFrozen(WORKOUT_TONES[kind][0]), kind);
    for (const n of WORKOUT_TONES[kind]) assert.ok(n.at + n.on + n.rel <= 400, `${kind} ends within 400 ms`);
    assert.equal(playTone(kind), false, 'Node: no AudioContext, nothing plays and nothing throws');
  }
  // every tone a strength cue names is one workout-audio.js can play
  const src = readFileSync(new URL('../js/train/strength-cues.js', import.meta.url), 'utf8');
  const named = new Set([...src.matchAll(/tone:\s*'([a-z]+)'/g)].map((m) => m[1]));
  for (const kind of [...named, 'step', 'go']) assert.ok(WORKOUT_TONES[kind], `the cues name '${kind}'`);
});

// ---- the voice -------------------------------------------------------------------------------------------------------

test('sentenceCase: a spoken name that starts a sentence gets its capital, a name after a colon stays as it is', () => {
  assert.equal(sentenceCase('push-ups, 12 reps.'), 'Push-ups, 12 reps.');
  assert.equal(sentenceCase('Round 2 of 3. push-ups, 12 reps.'), 'Round 2 of 3. Push-ups, 12 reps.');
  assert.equal(sentenceCase('Rest, 45 seconds. Next: squats, 12.'), 'Rest, 45 seconds. Next: squats, 12.');
  assert.equal(sentenceCase('Still there? paused.'), 'Still there? Paused.');
  assert.equal(sentenceCase('10 seconds.'), '10 seconds.');
  assert.equal(sentenceCase('équipe'), 'Équipe');
  assert.equal(sentenceCase(''), '');
  assert.equal(sentenceCase(null), '');
});

const cue = (kind, say, extra = {}) => ({ kind, at: T0, tone: null, say, haptic: null, announce: null, ...extra });

test('fitVoiceLine: the longest of the full, short and minimal lines that fits fitSec at 15 characters a second', () => {
  const rest = (fitSec) => cue('rest', { key: 'sp.say.rest', params: { time: { sec: 45 }, name: { key: 'ex.push-up.voice' },
    target: 12 }, short: 'sp.say.rest.short', min: 'sp.say.rest.min', fitSec });
  const full = 'Rest, 45 seconds. Next: push-ups, 12.';
  assert.equal(fitVoiceLine(rest(41.5)), full);
  assert.equal(fitVoiceLine(rest(full.length / 15)), full, 'exactly its length fits');
  assert.equal(fitVoiceLine(rest(full.length / 15 - 0.01)), 'Rest. Next: push-ups.');
  assert.equal(fitVoiceLine(rest(1.4)), 'Rest. Next: push-ups.', '21 characters fit 1.4 s');
  assert.equal(fitVoiceLine(rest(1.39)), 'Next: push-ups.', 'not 1.39 s');
  assert.equal(fitVoiceLine(rest(0.9)), '', 'nothing fits: silence (the tone still plays)');
  assert.equal(fitVoiceLine(rest(null)), full, 'null: no limit');
  assert.equal(fitVoiceLine(rest(1.39), 10), full, 'an explicit time wins');
  assert.equal(fitVoiceLine(rest(0)), '');
  assert.equal(fitVoiceLine(cue('ready', { key: 'sp.say.ready', params: { name: 'Towel row', target: { key:
    'sp.say.count.reps', params: { n: 12 } } }, short: 'sp.say.ready.short', min: 'sp.say.ready.min', fitSec: 2.4 })),
  'Get ready. First: Towel row.', 'your own exercise as typed; its 37-character full line needs 2.47 s');
  assert.equal(fitVoiceLine(cue('x', null)), '');
  assert.equal(fitVoiceLine(null), '');
  assert.equal(fitVoiceLine(cue('x', { key: 'no.such.key', fitSec: null })), '');
  // a German-length name (2.2): the 6 s rest of PLAN §4.7 takes the minimal line
  const long = cue('rest', { key: 'sp.say.rest', params: { time: { sec: 6 }, name: 'Einbeiniges rumänisches Kreuzheben',
    target: 10 }, short: 'sp.say.rest.short', min: 'sp.say.rest.min', fitSec: 6 - 3.5 });
  assert.equal(fitVoiceLine(long), '', 'its minimal line has 41 characters: 2.7 s');
  const min = 'Next: Einbeiniges rumänisches Kreuzheben.';
  assert.equal(fitVoiceLine({ ...long, say: { ...long.say, fitSec: Array.from(min).length / 15 } }), min,
    'characters, not UTF-16 units ("ä")');
  assert.equal(STRENGTH_AUDIO_RULES.charsPerSec, 15);
});

test('cuePlan: tones follow Sounds; the 3-2-1 only beeps; halfway at normal priority; #sr-live never a countdown', () => {
  const settings = { units: 'metric', feedback: { sounds: true } };
  const start = cue('start', { key: 'sp.say.repsFirst', params: { lead: null, name: { key: 'ex.push-up.voice' },
    reps: { key: 'sp.say.count.reps', params: { n: 12 } } }, fitSec: null }, { tone: 'step', haptic: [40, 60, 40] });
  start.announce = { key: start.say.key, params: start.say.params };
  assert.deepEqual(cuePlan(start, { settings }), { tone: 'step', say: { text: 'Push-ups, 12 reps.', priority: 'high' },
    haptic: [40, 60, 40], announce: 'Push-ups, 12 reps.' });
  assert.equal(cuePlan(start, { settings: { feedback: { sounds: false } } }).tone, null, 'Sounds off');
  assert.deepEqual(cuePlan(start, { settings, hidden: true }), { tone: null, say: null, haptic: null, announce: null });
  const count = cue('count', { key: 'sp.say.half', params: {} }, { tone: 'count', announce: { key: 'sp.say.half',
    params: {} } });
  assert.deepEqual(cuePlan(count, { settings }), { tone: 'count', say: null, haptic: null, announce: null },
    'a countdown is never spoken nor announced, whatever it carries');
  const half = cue('half', { key: 'sp.say.half', params: {} }, { announce: { key: 'sp.say.half', params: {} } });
  assert.deepEqual(cuePlan(half, { settings }).say, { text: 'Halfway.', priority: 'normal' });
  assert.equal(cuePlan(half, { settings }).announce, null);
  assert.equal(announceText(cue('ten', null, { announce: { key: 'sp.say.ten', params: {} } })), '');
  for (const kind of ['start', 'switch', 'rest', 'paused', 'resumed', 'idle', 'done']) {
    assert.ok(STRENGTH_AUDIO_RULES.announced.includes(kind), kind);
    assert.equal(announceText(cue(kind, null, { announce: { key: 'sp.say.switch', params: {} } })), 'Switch sides.');
  }
  assert.equal(announceText(null), '');
  assert.equal(spokenLine('sp.say.time', { name: { key: 'ex.plank.voice' }, time: { sec: 30 } }), 'Plank, 30 seconds. Go.');
  assert.equal(spokenLine('', {}), '');
  assert.deepEqual(cuePlan(null), { tone: null, say: null, haptic: null, announce: null });
});

/** startStrengthFeedback with a fake page: what was played, said, felt and announced. */
function feedbackRig({ engine: eng = null, cues = new Emitter(), settings = { units: 'metric',
  feedback: { sounds: true, voice: true, haptics: true } } } = {}) {
  const out = { tones: [], said: [], felt: [], told: [] };
  const doc = fakeDoc();
  const ctx = {
    settings,
    feedback: { say: (text, o) => out.said.push([text, o?.priority]), vibrate: (p) => out.felt.push(p) },
    dom: { announce: (text) => out.told.push(text) },
  };
  const stop = startStrengthFeedback({ engine: eng, cues, ctx, doc, tone: (k) => out.tones.push(k) });
  return { out, doc, ctx, cues, stop };
}

test('startStrengthFeedback: only delivers the cues\' events (never feeds them), drops them while hidden, stops', () => {
  const cues = new Emitter();
  cues.onEvent = () => assert.fail('the delivery never feeds the cues');
  cues.onTick = () => assert.fail('the delivery never feeds the cues');
  const eng = { hidden: false, tick: () => assert.fail('nor ticks the engine') };
  const f = feedbackRig({ engine: eng, cues });
  const rest = cue('rest', { key: 'sp.say.rest', params: { time: { sec: 45 }, name: { key: 'ex.bodyweight-squat.voice' },
    target: 12 }, short: 'sp.say.rest.short', min: 'sp.say.rest.min', fitSec: 41.5 }, { tone: 'rest' });
  rest.announce = { key: rest.say.key, params: rest.say.params };
  cues.emit('cue', rest);
  assert.deepEqual(f.out, { tones: ['rest'], said: [['Rest, 45 seconds. Next: squats, 12.', 'high']], felt: [],
    told: ['Rest, 45 seconds. Next: squats, 12.'] });
  f.doc.set(true);
  cues.emit('cue', rest);
  f.doc.set(false);
  eng.hidden = true;
  cues.emit('cue', rest);
  assert.equal(f.out.tones.length, 1, 'dropped when the page is hidden at delivery, or the engine is away');
  eng.hidden = false;
  cues.emit('cue', cue('switch', { key: 'sp.say.switch', params: {} }, { tone: 'step', haptic: [40, 60, 40],
    announce: { key: 'sp.say.switch', params: {} } }));
  assert.deepEqual(f.out.felt, [[40, 60, 40]]);
  assert.equal(f.out.told.at(-1), 'Switch sides.');
  f.ctx.settings = { feedback: { sounds: false } };
  cues.emit('cue', cue('start', null, { tone: 'go' }));
  assert.deepEqual(f.out.tones, ['rest', 'step'], 'Sounds off since: no tone');
  f.stop();
  cues.emit('cue', rest);
  assert.equal(f.out.said.length, 2, 'nothing after stop');
  assert.equal(typeof startStrengthFeedback({ engine: null, cues: null, ctx: {} }), 'function');
  const quiet = console.error;
  console.error = () => {};
  try {
    const cues2 = new Emitter();
    const g = feedbackRig({ cues: cues2 });
    g.ctx.feedback.say = () => { throw new Error('speech'); };
    cues2.emit('cue', rest);
    assert.deepEqual([g.out.tones, g.out.told.length], [['rest'], 1], 'a failing voice does not stop the rest');
  } finally {
    console.error = quiet;
  }
});

/** A real workout with its real cues, wired as js/app.js does, delivered by startStrengthFeedback. */
function liveRig(workout, defaults = {}) {
  const r = engine(workout, defaults);
  const cues = new StrengthCues({ now: () => r.clock.now });
  for (const type of STRENGTH_EVENTS) r.e.on(type, (p) => cues.onEvent(type, p));
  const f = feedbackRig({ engine: r.e, cues });
  const log = [];
  cues.on('cue', (c) => log.push(c));
  return {
    r, f, cues, log,
    run(sec, { hidden = false, rider = null } = {}) {
      r.run(sec, { hidden, each: (s) => { rider?.(s); cues.onTick(r.e.stats()); } });
      return this;
    },
  };
}

test('a whole workout delivered: start lines in sentence case, rests fitted, never a rep counted aloud, #sr-live '
  + 'only the event lines', () => {
  const w = liveRig('st-full-body');
  w.r.start();
  const rider = (s) => {
    if (s.phase === 'work' && s.step?.mode === 'reps' && !s.step.auto && s.phaseElapsedSec >= 20) w.r.e.completeSet();
  };
  w.run(1800, { rider });
  assert.equal(w.r.e.stats().phase, 'complete');
  const said = w.f.out.said.map(([text]) => text);
  assert.equal(said[0], 'Get ready. First: squats, 12 reps.');
  assert.ok(said.includes('Squats, 12 reps.'), 'a start line that begins with the spoken name gets its capital');
  assert.ok(said.includes('Round 2 of 3. Squats, 12 reps.'));
  assert.ok(said.includes('Plank, 30 seconds. Go.'));
  assert.ok(said.includes('Rest, 15 seconds. Next: push-ups, 10.'));
  assert.ok(said.at(-1).startsWith('Workout done.'));
  for (const text of said) {
    assert.match(text, /^[A-Z0-9]/, `"${text}" starts a sentence`);
    assert.doesNotMatch(text, /^\d+\.?$|\b(one|two|three)\b/i, `"${text}" is never a count`);
  }
  // no line while a rep set runs, between its start and its end (reps are never counted aloud)
  const starts = w.log.filter((c) => c.kind === 'start' && c.say).length;
  const counts = w.log.filter((c) => c.kind === 'count').length;
  assert.ok(counts > 50, 'the 3-2-1 beeps');
  assert.equal(w.f.out.tones.filter((k) => k === 'count').length, counts);
  assert.ok(said.length <= starts + w.log.filter((c) => ['ready', 'rest', 'switch', 'done', 'half', 'ten', 'paused',
    'resumed', 'idle'].includes(c.kind)).length);
  // #sr-live: the start, switch, rest and done lines, never a countdown, never "Halfway." or "10 seconds."
  const told = w.f.out.told;
  assert.ok(told.length > 20);
  for (const text of told) {
    assert.doesNotMatch(text, /^(\d+|Halfway\.|10 seconds\.)$/, `#sr-live said "${text}"`);
  }
  assert.ok(!told.includes('Halfway.') && said.includes('Halfway.'), 'halfway is spoken, not announced');
  assert.ok(told.includes('Squats, 12 reps.'));
  assert.ok(told.some((x) => x.startsWith('Rest, ')));
  assert.ok(told.at(-1).startsWith('Workout done.'));
  assert.ok(w.f.out.said.every(([text, p]) => p === (text === 'Halfway.' || text === '10 seconds.' ? 'normal' : 'high')));
  assert.ok(w.f.out.tones.includes('go') && w.f.out.tones.includes('rest') && w.f.out.tones.includes('done'));
});

test('nothing is delivered while the page is hidden; the last visible second\'s cues, delivered as it hides, are '
  + 'dropped; Paused / Resumed are said and announced', () => {
  const w = liveRig('st-7min');
  w.r.start().run(5);
  w.f.doc.set(true);
  w.r.hide();
  const before = JSON.stringify(w.f.out);
  w.run(120, { hidden: true });
  w.f.doc.set(false);
  w.r.show();
  w.run(0.25);
  assert.equal(w.r.e.stats().phase, 'await', 'two sets ended and a rest ran while hidden; the next set waits');
  assert.equal(JSON.stringify(w.f.out), before, 'not a tone, word, buzz or announcement for any of it');
  // a step that begins in the last visible second: its cue comes as the page hides — dropped
  const v = liveRig('st-band-upper');
  v.r.start().run(9.25);
  v.r.clock.now += 1000;   // the get-ready's last second ended, not processed yet
  v.f.doc.set(true);
  v.r.hide();
  assert.ok(v.log.some((c) => c.kind === 'start'), 'the cue was made (its second was visible)');
  assert.equal(v.f.out.said.filter(([x]) => /pull-aparts/.test(x) && !x.startsWith('Get ready')).length, 0,
    'and dropped at delivery');
  v.f.doc.set(false);
  v.r.show();
  v.r.e.pause();
  v.r.e.resume();
  assert.deepEqual(v.f.out.said.slice(-2), [['Paused.', 'high'], ['Resumed.', 'high']]);
  assert.deepEqual(v.f.out.told.slice(-2), ['Paused.', 'Resumed.']);
  assert.deepEqual(v.f.out.tones.slice(-2), ['pause', 'resume']);
});

test('a short rest says the line that fits (the 3-2-1 keeps its last 3.5 s): full, short, minimal, none', () => {
  const w = (restSec) => {
    const workout = { id: 'sw-fit', name: 'Fit', source: 'custom', intensity: 'steady', blocks: [{ kind: 'main',
      format: 'sets', rounds: 1, roundRestSec: 0, items: [
        { ex: 'push-up', mode: 'reps', reps: 10, sets: 1, restSec, load: null, perSide: false },
        { ex: 'jumping-jack', mode: 'time', sec: 30, sets: 1, restSec: 0, load: null, perSide: false }] }] };
    const x = liveRig(workout, { prepSec: 0 });
    x.r.start().run(2);
    x.r.e.completeSet();
    x.run(0.5);
    assert.equal(x.r.e.stats().phase, 'rest');
    assert.ok(x.f.out.tones.includes('rest'), 'the rest tone plays whatever the line');
    return x.f.out.said.map(([text]) => text).find((text) => /Next|Rest/.test(text)) ?? '';
  };
  assert.equal(w(60), 'Rest, 1 minute. Next: jumping jacks, 30 seconds.');
  assert.equal(w(6), 'Rest. Next: jumping jacks.', '2.5 s: 37 characters');
  assert.equal(w(5), 'Next: jumping jacks.', '1.5 s: 22 characters, the minimal line');
  assert.equal(w(4), 'Rest, 4 seconds. Next: jumping jacks, 30 seconds.', 'under 5 s no 3-2-1: 3.5 s, 52 characters');
  assert.equal(w(2), 'Next: jumping jacks.');
  assert.equal(w(1), '', '0.5 s fits no line: only the tone');
});

// ---- the copy deck ---------------------------------------------------------------------------------------------------

test('UX_SPEC §9.23 lists every key of the H8 block, word for word; the block holds sp.* (not sp.say.*) and wopt.*', () => {
  const ux = readFileSync(new URL('../docs/UX_SPEC.md', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const from = ux.indexOf('\n### 9.23 ');
  const to = ux.indexOf('\n#### 9.23.1 ', from);
  assert.ok(from > 0 && to > from);
  const rows = new Map();
  for (const line of ux.slice(from, to).split('\n')) {
    if (!line.startsWith('| `')) continue;
    const [keys, text] = line.slice(1, line.lastIndexOf('|')).split('|').map((c) => c.trim());
    const ks = [...keys.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
    const ts = ks.length === 1 ? [text] : text.split(' / ');
    assert.equal(ts.length, ks.length, line);
    ks.forEach((k, i) => { assert.ok(!rows.has(k), `${k} once`); rows.set(k, ts[i]); });
  }
  const src = readFileSync(new URL('../js/i18n/en.js', import.meta.url), 'utf8');
  const block = src.slice(src.indexOf('// ── 2.0 · H8 '), src.indexOf('// ── end H8 ──'));
  const mine = [...block.matchAll(/^\s*'([^']+)':/gm)].map((m) => m[1]);
  assert.ok(mine.length >= 100, `${mine.length} keys`);
  assert.deepEqual([...rows.keys()].sort(), [...mine].sort(), 'the table and the block have the same keys');
  for (const k of mine) {
    assert.equal(rows.get(k), STRINGS[k], k);
    assert.ok(/^(sp|wopt)\./.test(k) && !k.startsWith('sp.say.'), `${k} is H8's`);
  }
});

test('every key the player\'s modules use exists; no copy, no Intl and no t() at import time', () => {
  for (const file of ['../js/ui/strength-live.js', '../js/ui/strength-audio.js']) {
    const src = readFileSync(new URL(file, import.meta.url), 'utf8');
    for (const [, key] of src.matchAll(/\bt\('([a-z][A-Za-z0-9.-]*)'/g)) {
      assert.equal(typeof STRINGS[key], 'string', `${file}: ${key}`);
    }
    for (const [, key] of src.matchAll(/\b(?:speech|tParts)\('([a-z][A-Za-z0-9.-]*)'/g)) {
      assert.equal(typeof STRINGS[key], 'string', `${file}: ${key}`);
    }
    // top-level lines (no indentation) never call t(), speech() or build an Intl formatter
    const top = src.split('\n').filter((l) => /^\S/.test(l) && !/^(\/\/|\/\*\*| \*|export function|function|import)/.test(l));
    for (const line of top) assert.doesNotMatch(line, /\bt\(|speech\(|new Intl\b/, `${file}: ${line}`);
    assert.doesNotMatch(src, /\bnew Intl\b/, file);
    // no unit word in a string the module builds: loads only through format.fmtLoad
    const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/ \/\/ .*$/gm, '');
    for (const [lit] of code.matchAll(/'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`/g)) {
      assert.doesNotMatch(lit, /(^|[^A-Za-z])(kg|lb)s?(?![A-Za-z])/i, `${file}: ${lit}`);
    }
    // numbers only through format.js helpers (PLAN §1.0): no String(n), toFixed or toLocaleString of its own
    assert.doesNotMatch(code, /\bString\(|\.toFixed\(|\.toLocaleString\(/, `${file} formats a number itself`);
  }
  for (const key of ['ex.push-up.name', 'band.level.3', 'fig.aria', 'hold.label', 'short.title', 'run.workout']) {
    assert.equal(typeof STRINGS[key], 'string', `the player reuses ${key}`);
  }
  assert.equal(t('sp.reps', { n: 1 }), '1 rep');
  assert.equal(t('sp.skipExercise', { n: 1 }), 'Skip this exercise (1 set left)');
  assert.equal(speech('sp.sr.card', { set: null, name: 'Plank', target: null, last: null }), 'Plank.');
});

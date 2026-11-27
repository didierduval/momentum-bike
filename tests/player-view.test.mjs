// The player screen (2.0 H7; UX_SPEC §5.16, PLAN §4.7): js/ui/views/train.js's pure helpers — the window's layout,
// what the stage's figure does in each phase, alternating items, the bar of work sets, the question before a save —
// and the Workout options sheet's values, rows, settings patches and engine options (js/ui/workout-options-sheet.js);
// plus the rules the view must keep as source: finishing and discarding only through ctx.train, the system Back through
// createBackGuard, words only from H8's keys, tokens only in css/player.css. The words themselves are H8's
// (js/ui/strength-live.js, tests/strength-ui-logic.test.mjs). Run: node --test tests/player-view.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  PLAYER_ACTIONS, PLAYER_VIEW_RULES, barSegments, figureMode, finishQuestion, frameLayout, isAlternating,
} from '../js/ui/views/train.js';
import {
  WORKOUT_OPTION_IDS, applyWorkoutOption, engineOptionsFor, workoutOptionPatch, workoutOptionSpecs, workoutOptionValues,
} from '../js/ui/workout-options-sheet.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const VIEW = read('js/ui/views/train.js');
const SHEET = read('js/ui/workout-options-sheet.js');
const CSS = read('css/player.css');

// ---- the layout ------------------------------------------------------------------------------------------------------

test('frameLayout: portrait, landscape from 700 × 520, short windows under 560 px, the pop-up view under 360 px', () => {
  const cases = [
    [390, 844, 'portrait'], [412, 915, 'portrait'], [360, 640, 'portrait'], [600, 900, 'portrait'],
    [844, 390, 'landscape'], [915, 412, 'landscape'], [740, 360, 'landscape'], [1024, 520, 'landscape'],
    [412, 430, 'compact'], [360, 400, 'compact'], [455, 412, 'compact'], [640, 400, 'compact'], [1024, 559, 'compact'],
    [360, 320, 'popup'], [844, 340, 'popup'], [300, 200, 'popup'],
  ];
  for (const [width, height, want] of cases) assert.equal(frameLayout({ width, height }), want, `${width} × ${height}`);
  assert.equal(frameLayout(), 'portrait', 'no size yet: the phone in portrait');
  assert.equal(frameLayout({ width: NaN, height: -1 }), 'portrait');
  assert.equal(PLAYER_VIEW_RULES.tallMinH, 700, 'the 144 px Done from 700 px tall, 120 under');
});

// ---- the stage's figure ------------------------------------------------------------------------------------------------

test('figureMode: a set plays, a pause freezes it mid-rep, everything else shows the start pose (PLAN §8.1)', () => {
  const m = (phase, extra = {}) => ({ phase, state: 'running', paused: false, stage: { ex: 'push-up', done: false }, ...extra });
  for (const phase of ['reps', 'auto', 'timed']) {
    assert.equal(figureMode(m(phase)), 'play', phase);
    assert.equal(figureMode(m(phase, { state: 'paused', paused: true })), 'freeze', `${phase} paused`);
    assert.equal(figureMode(m(phase), 'compact'), 'start', `${phase}: the short windows' 96 px still`);
    assert.equal(figureMode(m(phase), 'popup'), 'start', `${phase}: the pop-up view`);
    assert.equal(figureMode(m(phase), 'landscape'), 'play', `${phase} in landscape`);
  }
  for (const phase of ['ready', 'lead', 'waiting', 'switch', 'rest']) assert.equal(figureMode(m(phase)), 'start', phase);
  assert.equal(figureMode(m('timeUp')), 'freeze', 'a timed set at 0:00 stays where it stopped');
  assert.equal(figureMode(m('done')), null, 'the end shows the check');
  assert.equal(figureMode(m('reps', { stage: { ex: 'push-up', done: true } })), null);
  assert.equal(figureMode(m('reps', { stage: { ex: null } })), null, 'no exercise, no figure');
  assert.equal(figureMode({ phase: null }), null, 'the S0 stub model');
  assert.equal(figureMode(null), null);
});

test('isAlternating: an each-side exercise played as one set mirrors every other loop', () => {
  assert.equal(isAlternating({ kind: 'work', ex: 'reverse-lunge', side: null }), true, "the 7-minute circuit's lunge");
  assert.equal(isAlternating({ kind: 'work', ex: 'dead-bug', side: null }), true);
  assert.equal(isAlternating({ kind: 'work', ex: 'bird-dog', side: null }), true);
  assert.equal(isAlternating({ kind: 'work', ex: 'reverse-lunge', side: 'L' }), false, 'a side of its own');
  assert.equal(isAlternating({ kind: 'work', ex: 'side-plank', side: 'R' }), false);
  assert.equal(isAlternating({ kind: 'work', ex: 'push-up', side: null }), false, 'not an each-side exercise');
  assert.equal(isAlternating({ kind: 'rest', ex: null, side: null }), false);
  assert.equal(isAlternating(null), false);
});

// ---- the bar ---------------------------------------------------------------------------------------------------------

test('barSegments: one segment per work step — done, skipped, the current one, the next ones', () => {
  const steps = [
    { i: 0, kind: 'prep' }, { i: 1, kind: 'work' }, { i: 2, kind: 'rest' }, { i: 3, kind: 'work' }, { i: 4, kind: 'rest' },
    { i: 5, kind: 'work' }, { i: 6, kind: 'switch' }, { i: 7, kind: 'work' },
  ];
  const sets = [{ i: 1, status: 'done' }, { i: 3, status: 'skipped' }];
  assert.deepEqual(barSegments(steps, sets, { phase: 'work', index: 5 }), ['done', 'skipped', 'current', 'next']);
  assert.deepEqual(barSegments(steps, sets, { phase: 'await', index: 7 }), ['done', 'skipped', 'next', 'current']);
  assert.deepEqual(barSegments(steps, [...sets, { i: 5, status: 'partial' }], { phase: 'rest', index: 6 }),
    ['done', 'skipped', 'done', 'next'], 'a rest: no current segment; a partly held set counts as done');
  assert.deepEqual(barSegments(null, null, null), []);
  assert.deepEqual(barSegments([null, 7, { i: 1, kind: 'work' }], [null], {}), ['next']);
});

// ---- saving ----------------------------------------------------------------------------------------------------------

test('finishQuestion: nothing done → Keep going · Discard; under a minute → Discard · Save; else the plain question', () => {
  const nothing = finishQuestion({ doneSets: 0, activeSec: 300, clockSec: 300 });
  assert.equal(nothing.kind, 'nothing');
  assert.deepEqual(nothing.buttons.map((b) => [b.id, b.danger]), [['keep', false], ['discard', true]]);
  const short = finishQuestion({ doneSets: 2, activeSec: 45, clockSec: 45 });
  assert.equal(short.kind, 'short');
  assert.deepEqual(short.buttons.map((b) => [b.id, b.danger]), [['discard', true], ['save', false]]);
  const save = finishQuestion({ doneSets: 7, activeSec: 760, clockSec: 760 });
  assert.equal(save.kind, 'save');
  assert.deepEqual(save.buttons.map((b) => b.id), ['keep', 'save']);
  for (const q of [nothing, short, save]) {
    assert.equal(typeof q.title, 'string');
    assert.ok(q.title.length > 0);
    for (const b of q.buttons) assert.ok(typeof b.label === 'string' && b.label.length > 0, b.id);
  }
  assert.equal(finishQuestion(null).kind, 'nothing');
});

test('the player finishes and discards only through ctx.train, never on the engine (H5, D36)', () => {
  assert.ok(!PLAYER_ACTIONS.includes('finish') && !PLAYER_ACTIONS.includes('discard'));
  assert.deepEqual([...PLAYER_ACTIONS].sort(), ['addRest', 'back', 'completeSet', 'go', 'pause', 'resume', 'skip',
    'skipExercise', 'undoSkip']);
  const code = VIEW.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*\*)/.test(l)).join('\n');
  assert.doesNotMatch(code, /\b(engine|strength)\??\.(finish|discard)\b/, 'no ctx.strength.finish() / discard()');
  assert.match(code, /ctx\.train\?\.finish\?\.\(\)/);
  assert.match(code, /ctx\.train\?\.discard\?\.\(\)/);
  assert.match(code, /if \(!PLAYER_ACTIONS\.includes\(action\)/, 'a model action is checked before it runs');
});

test('the system Back: createBackGuard on #/train, armed while live, released when the workout stops, disposed', () => {
  assert.match(VIEW, /import \{ createBackGuard \} from '\.\.\/back-guard\.js';/);
  assert.match(VIEW, /createBackGuard\(\{ href: '#\/train', onBack \}\)/);
  assert.match(VIEW, /if \(isLive\(engine\?\.state\)\) guard\.arm\(\);/);
  assert.match(VIEW, /if \(isLive\(p\?\.state\)\) guard\.arm\(\);\n\s+else guard\.release\(\);/);
  assert.match(VIEW, /offs\.push\(\(\) => guard\.dispose\(\)\);/);
});

test("the view draws H8's model: strength-live imported as a namespace, its keys and the app's shared ones only", () => {
  assert.match(VIEW, /import \* as live from '\.\.\/strength-live\.js';/, 'the S0 stub can never break the link step');
  for (const name of ['playerModel', 'createPlayerLoop', 'targetText']) assert.match(VIEW, new RegExp(`live\\.${name}\\(`));
  const keys = (src) => [...src.matchAll(/\bt\(\s*'([^']+)'/g)].map((m) => m[1]);
  const allowed = /^(sp\.|wopt\.|common\.|short\.|hold\.label$)/;
  for (const k of [...keys(VIEW), ...keys(SHEET)]) assert.match(k, allowed, k);
  for (const tpl of VIEW.matchAll(/`([^`]*)`/g)) assert.doesNotMatch(tpl[1], /\b(kg|lb)\b/, 'no unit in a template');
  assert.doesNotMatch(VIEW, /\.toFixed\(/, 'no toFixed in a view');
  assert.doesNotMatch(VIEW, /new Intl\./);
});

test('css/player.css: tokens only (no colour literal), the 144 px Done, rings and controls of PLAN §4.7', () => {
  const code = CSS.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(code, /#[0-9a-fA-F]{3,8}\b/, 'no hex colour');
  assert.doesNotMatch(code, /\brgba?\(\s*\d/, 'no rgb() literal: rgb(var(--…-rgb) / a) only');
  assert.match(code, /--sp-done-h: 144px/);
  assert.match(code, /\.sp\[data-tall="0"\] \{ --sp-done-h: 120px; --sp-ring: 180px; \}/);
  assert.match(code, /--sp-done-h: 112px/, 'landscape');
  assert.match(code, /--sp-done-h: 104px/, 'short windows');
  assert.match(code, /--sp-done-h: 88px/, 'the pop-up view');
  assert.match(code, /\.sp-stage \{[^}]*background: var\(--c-stage\)/, 'the knockout outline is drawn in --c-stage');
});

// ---- the Workout options sheet ---------------------------------------------------------------------------------------

test('workout options: the values and their defaults (settings.strength, feedback.voice, display.figures)', () => {
  assert.deepEqual(workoutOptionValues(null), { prepSec: 10, autoNext: true, repSets: 'tap', voice: false, figures: 'animated' });
  assert.deepEqual(workoutOptionValues({ strength: { prepSec: 0, autoNext: false, repSets: 'auto' }, feedback: { voice: true },
    display: { figures: 'still' } }), { prepSec: 0, autoNext: false, repSets: 'auto', voice: true, figures: 'still' });
  assert.equal(workoutOptionValues({ strength: { prepSec: 7 } }).prepSec, 10, 'Off · 5 · 10 · 15 only');
});

test('workout options: five rows in order — Get ready, Move on by itself, Rep sets, Spoken updates, Moving pictures', () => {
  const specs = workoutOptionSpecs({ strength: { prepSec: 5 }, display: { figures: 'still' } });
  assert.deepEqual(specs.map((s) => s.id), [...WORKOUT_OPTION_IDS]);
  assert.deepEqual(specs.map((s) => s.kind), ['seg', 'switch', 'choice', 'switch', 'seg']);
  assert.deepEqual(specs[0].options.map((o) => o.value), [0, 5, 10, 15]);
  assert.equal(specs[0].value, 5);
  assert.deepEqual(specs[2].options.map((o) => o.value), ['tap', 'auto']);
  assert.deepEqual(specs[4].options.map((o) => o.value), ['animated', 'still']);
  assert.equal(specs[4].value, 'still');
  for (const s of specs) {
    assert.ok(s.title && s.sub, `${s.id} has a title and a help line`);
    for (const o of s.options ?? []) assert.ok(o.label, `${s.id} ${o.value}`);
  }
});

test('workout options: the settings patch of each change, and what the engine takes during a workout', () => {
  assert.deepEqual(workoutOptionPatch('prepSec', 15), { strength: { prepSec: 15 } });
  assert.equal(workoutOptionPatch('prepSec', 12), null);
  assert.deepEqual(workoutOptionPatch('autoNext', false), { strength: { autoNext: false } });
  assert.equal(workoutOptionPatch('autoNext', 'no'), null);
  assert.deepEqual(workoutOptionPatch('repSets', 'auto'), { strength: { repSets: 'auto' } });
  assert.equal(workoutOptionPatch('repSets', 'never'), null);
  assert.deepEqual(workoutOptionPatch('voice', true), { feedback: { voice: true } });
  assert.deepEqual(workoutOptionPatch('figures', 'still'), { display: { figures: 'still' } });
  assert.equal(workoutOptionPatch('figures', 'art'), null);
  assert.equal(workoutOptionPatch('nope', 1), null);
  const after = { strength: { prepSec: 5, autoNext: false, repSets: 'auto' } };
  for (const id of ['prepSec', 'autoNext', 'repSets']) {
    assert.deepEqual(engineOptionsFor(id, after), { autoNext: false, repSets: 'auto', prepSec: 5 }, id);
  }
  assert.equal(engineOptionsFor('voice', after), null);
  assert.equal(engineOptionsFor('figures', after), null);
});

test('workout options: a change is saved at once; during a workout the engine gets it for the next set', async () => {
  const make = (state) => {
    const calls = { saved: [], engine: [] };
    const ctx = {
      settings: { strength: { prepSec: 10, autoNext: true, repSets: 'tap' } },
      saveSettings(patch) {
        calls.saved.push(patch);
        ctx.settings = { ...ctx.settings, strength: { ...ctx.settings.strength, ...(patch.strength ?? {}) } };
        return Promise.resolve(ctx.settings);
      },
      strength: { state, setOptions: (o) => { calls.engine.push(o); return true; } },
    };
    return { ctx, calls };
  };
  const during = make('running');
  await applyWorkoutOption(during.ctx, 'autoNext', false);
  assert.deepEqual(during.calls.saved, [{ strength: { autoNext: false } }]);
  assert.deepEqual(during.calls.engine, [{ autoNext: false, repSets: 'tap', prepSec: 10 }]);
  await applyWorkoutOption(during.ctx, 'voice', true);
  assert.equal(during.calls.engine.length, 1, 'the voice is not the engine\'s');
  const paused = make('paused');
  await applyWorkoutOption(paused.ctx, 'repSets', 'auto');
  assert.deepEqual(paused.calls.engine, [{ autoNext: true, repSets: 'auto', prepSec: 10 }]);
  const idle = make('idle');
  await applyWorkoutOption(idle.ctx, 'prepSec', 5);
  assert.deepEqual(idle.calls.saved, [{ strength: { prepSec: 5 } }]);
  assert.deepEqual(idle.calls.engine, [], 'no workout: settings only');
  assert.equal(await applyWorkoutOption(idle.ctx, 'prepSec', 8), null, 'an invalid value saves nothing');
  assert.equal(idle.calls.saved.length, 1);
});

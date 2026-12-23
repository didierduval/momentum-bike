// 3.4 (UX §7.63, §9.57; ARCHITECTURE §10 D50): workouts and sessions — the side on the player's card, the time to
// switch sides, keeping a changed rest, the next exercise moving (and large on a tap), and a finished session shared as
// what was done or as the session itself.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { StrengthRecorder } from '../js/train/strength-run.js';
import { expandSteps } from '../js/core/strength.js';
import { strengthWorkoutById } from '../js/core/strength-library.js';
import { OPTIONS, mergeSettings } from '../js/core/settings.js';
import { playerModel } from '../js/ui/strength-live.js';
import { PLAYER_ACTIONS } from '../js/ui/views/train.js';
import { WORKOUT_OPTION_IDS, engineOptionsFor, workoutOptionPatch, workoutOptionSpecs } from '../js/ui/workout-options-sheet.js';
import { DONE_CAPS, ENVELOPE_KEYS, assertPrivate, comboEnvelope, readEnvelope, validateDone, withDone, withoutWeights }
  from '../js/core/share-model.js';
import { sessionShareModel } from '../js/ui/views/history.js';
import { doneView } from '../js/ui/share.js';
import { RELEASES } from '../js/ui/release-log.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const T0 = Date.UTC(2026, 11, 8, 21, 0, 0);

/** The real engine on a fake clock (the real expansion). */
function engine(workout, defaults = {}) {
  const clock = { now: T0 };
  const e = new StrengthRecorder({ now: () => clock.now });
  assert.ok(e.load(typeof workout === 'string' ? strengthWorkoutById(workout) : workout,
    { defaults: { prepSec: 0, ...defaults } }), 'the workout loads');
  return {
    e,
    start() { e.start(); return this; },
    until(pred, max = 900) {
      const end = clock.now + max * 1000;
      while (clock.now < end && !pred(e.stats())) {
        clock.now += 250;
        e.tick(clock.now);
      }
      assert.ok(pred(e.stats()), 'reached');
      return this;
    },
    m(opts = {}) { return playerModel(e.stats(), { workout: e.workout, ...opts }); },
  };
}

const circuit = (items) => ({ id: 'sw-t34', name: 'T', note: '', intensity: 'easy', source: 'custom',
  blocks: [{ kind: 'main', format: 'circuit', rounds: 1, roundRestSec: 0, items }] });
const timed = (ex, sec, restSec, perSide = false) => ({ ex, mode: 'time', reps: null, sec, sets: 1, restSec, load: null,
  perSide });

// ---- the time to switch sides ----------------------------------------------------------------------------------------

test('switch sides: settings.strength.switchSec 5 · 10 · 15 · 20 s (5), the expansion writes it, the engine plays it', () => {
  assert.deepEqual(OPTIONS.switchSec, [5, 10, 15, 20]);
  assert.equal(mergeSettings({}).strength.switchSec, 5, 'the time it always had');
  assert.equal(mergeSettings({ strength: { switchSec: 15 } }).strength.switchSec, 15);
  assert.equal(mergeSettings({ strength: { switchSec: 7 } }).strength.switchSec, 5, 'a listed value only');
  const w = circuit([timed('side-plank', 20, 10, true), timed('glute-bridge', 30, 10)]);
  const sw = (d) => expandSteps(w, { defaults: d }).filter((s) => s.kind === 'switch').map((s) => s.sec);
  assert.deepEqual(sw({}), [5]);
  assert.deepEqual(sw({ switchSec: 15 }), [15]);
  const r = engine(w, { switchSec: 10 }).start();
  assert.equal(r.e.options.switchSec, 10);
  r.until((s) => s.phase === 'switch');
  assert.equal(r.e.stats().phaseSec, 10, 'the switch lasts the setting');
  assert.ok(r.e.setOptions({ switchSec: 20 }), 'a change during the switch');
  assert.equal(r.e.stats().phaseSec, 20, 'the switch under way takes it at once');
  assert.equal(r.e.snapshot().switchSec, 20, 'the snapshot keeps it');
  assert.equal(r.e.steps.find((s) => s.kind === 'switch').sec, 20);
});

test('switch sides: Workout options and Settings › Strength have the row; the engine gets it during a workout', () => {
  assert.deepEqual([...WORKOUT_OPTION_IDS], ['prepSec', 'switchSec', 'adjustSec', 'autoNext', 'repSets', 'voice',
    'figureLook', 'figures']);   // 3.6 adjustSec: the − and + buttons
  const spec = workoutOptionSpecs({ strength: { switchSec: 15 } }).find((s) => s.id === 'switchSec');
  assert.deepEqual([spec.kind, spec.title, spec.value], ['seg', 'Switch sides', 15]);
  assert.equal(spec.sub, 'The pause between the left and the right side of an exercise done on each side.');
  assert.deepEqual(workoutOptionPatch('switchSec', 10), { strength: { switchSec: 10 } });
  assert.equal(engineOptionsFor('switchSec', { strength: { switchSec: 10 } }).switchSec, 10);
  const settings = read('js/ui/views/settings.js');
  assert.match(read('js/ui/settings-map.js'), /strength: \[\[null, \['restSet', 'prepSec', 'switchSec', 'adjustSec', 'autoNext'/);   // 4.6: its home
  assert.match(settings, /switchSec: \(\) => optionSegRow\('switchSec'\)/);
});

// ---- which side ------------------------------------------------------------------------------------------------------

test('which side: "Left side" / "Right side" on a set done one side at a time, "Alternate sides" on one set', () => {
  const r = engine(circuit([timed('side-plank', 20, 10, true), timed('reverse-lunge', 30, 10)])).start();
  r.until((s) => s.phase === 'work' && s.step?.side === 'L');
  let m = r.m();
  assert.deepEqual(m.sideTag, { kind: 'L', text: 'Left side' });
  assert.equal(m.target, '0:20', 'the tag says the side, not the target line');
  assert.match(m.cardLabel, /Left/, 'the accessible name keeps it');
  r.until((s) => s.phase === 'switch');
  assert.deepEqual(r.m().sideTag, { kind: 'R', text: 'Right side' }, 'the switch names the side that comes');
  r.until((s) => s.phase === 'work' && s.step?.ex === 'reverse-lunge');
  m = r.m();
  assert.equal(m.side, null);
  assert.deepEqual(m.sideTag, { kind: 'alt', text: 'Alternate sides' }, 'an each-side exercise played as one set');
  r.until((s) => s.phase === 'rest' || s.state === 'finished' || s.phase === 'complete');
  assert.equal(r.m().sideTag ?? null, null, 'no tag in a rest');
});

// ---- keep a changed rest ---------------------------------------------------------------------------------------------

test('keep a rest: after +15 s, "Rest 0:25 instead of 0:10 from now on?" — Yes sets the later rests of 0:10 only', () => {
  const w = circuit([timed('jumping-jack', 30, 10), timed('wall-sit', 30, 10), timed('push-up', 30, 20),
    timed('crunch', 30, 10), timed('plank', 30, 10)]);
  const r = engine(w).start();
  r.until((s) => s.phase === 'rest');
  assert.equal(r.e.restKeep(), null, 'nothing changed yet');
  assert.equal(r.m().rest.keep, null);
  assert.ok(r.e.addRest(15));
  assert.deepEqual(r.e.restKeep(), { from: 10, to: 25, count: 2 }, 'two later rests of 0:10 (the 0:20 one stays)');
  const m = r.m({ keep: r.e.restKeep() });
  assert.deepEqual(m.rest.keep, { text: 'Rest 0:25 instead of 0:10 from now on?', label: 'Yes',
    done: 'Every 0:10 rest is now 0:25.', action: 'keepRest', from: 10, to: 25 });
  assert.equal(r.e.keepRest(), 2);
  assert.deepEqual(r.e.steps.filter((s) => s.kind === 'rest').map((s) => s.sec), [25, 25, 20, 25]);
  assert.equal(r.e.restKeep(), null, 'asked and answered');
  assert.ok(r.e.addRest(15));
  assert.deepEqual(r.e.restKeep(), { from: 25, to: 40, count: 2 }, 'a further change asks again');
  const snap = r.e.snapshot();
  assert.deepEqual(snap.steps.filter((s) => s.kind === 'rest').map((s) => s.sec), [25, 25, 20, 25], 'a resumed workout keeps it');
  assert.ok(PLAYER_ACTIONS.includes('keepRest'));
});

test('keep a rest: no question without a later rest like it, while paused, or without a change', () => {
  // rests 0:10 · 0:15 · 0:10 (none after the last exercise)
  const r = engine(circuit([timed('jumping-jack', 30, 10), timed('wall-sit', 30, 15), timed('push-up', 30, 10),
    timed('crunch', 30, 10)])).start();
  r.until((s) => s.phase === 'rest');
  r.e.addRest(15);
  assert.deepEqual(r.e.restKeep(), { from: 10, to: 25, count: 1 });
  r.e.addRest(-15);
  assert.equal(r.e.restKeep(), null, 'back to its length');
  r.e.addRest(15);
  r.e.pause();
  assert.equal(r.e.restKeep(), null, 'paused');
  assert.equal(r.e.keepRest(), 0);
  r.e.resume();
  r.until((s) => s.phase === 'rest' && s.index > 2);
  r.e.addRest(15);
  assert.equal(r.e.restKeep(), null, 'no later rest of 0:15');
});

// ---- the next exercise -----------------------------------------------------------------------------------------------

test('the next exercise in a rest: its tempo (the picture moves) and the button\'s name for the large view', () => {
  const r = engine('st-7min').start();
  r.until((s) => s.phase === 'rest');
  const n = r.m().nextUp;
  assert.equal(n.name, 'Wall sit');
  assert.equal(n.zoom, 'Show Wall sit larger');
  assert.ok(n.tempo === null || typeof n.tempo === 'object');
  const view = read('js/ui/views/train.js');
  assert.match(view, /const nextFig = h\('button', \{ class: 'sp-next__fig', type: 'button'/);
  assert.match(view, /nextHandle = call\(\(\) => mountFigure\(nextFig, figId, \{ mode: 'animated'/);
  assert.match(view, /nextFig\.addEventListener\('click', \(\) => openNextZoom\(\)\);/);
  assert.match(view, /if \(sheets\.has\('zoom'\)\) call\(\(\) => sheets\.get\('zoom'\)\('done'\), 'zoom close'\);/,
    'the large view closes when the rest ends');
  assert.match(view, /const n = act\(k\.action === 'keepWork' \? 'keepWork' : 'keepRest'\);\n\s+if \(isNum\(n\) && n > 0\) toast\(str\(k\.done\)\);/);
});

// ---- a session's result ----------------------------------------------------------------------------------------------

const RUN = { id: 'run-t34', count: 3, name: 'Endurance 60', sid: 'cm-t34' };
const RECORDS = [
  { id: 'r1', startedAt: T0, name: 'Ride · Endurance 60', combo: { ...RUN, index: 0 },
    summary: { movingSec: 3684, distanceM: 23670, avgPower: 169, kcal: 676, avgHr: 131 } },
  { id: 's1', kind: 'strength', startedAt: T0 + 3800e3, combo: { ...RUN, index: 1 },
    summary: { movingSec: 711, kcal: 93.2 },
    strength: { workout: strengthWorkoutById('st-7min'), sets: [{ ex: 'jumping-jack', status: 'done' },
      { ex: 'wall-sit', status: 'done' }, { ex: 'kg-secret', status: 'done', kg: 80 }] } },
  { id: 's2', kind: 'strength', startedAt: T0 + 4600e3, combo: { ...RUN, index: 2 },
    summary: { movingSec: 535, kcal: 37.6 }, strength: { workout: null, sets: [{ ex: 'figure-four-stretch', status: 'done' }] } },
];

test('a session\'s result: the picture\'s line and rows, and what the link carries (no weight, heart rate or id)', () => {
  const m = sessionShareModel(RECORDS);
  assert.equal(m.name, 'Endurance 60');
  assert.equal(m.line, '1:22:10 · 3 parts · 807 kcal');
  assert.deepEqual(m.rows.map((r) => r.line), ['1:01:24 · 23.67 km · 169 W', '11:51 · 3 exercises', '8:55 · 1 exercise']);
  assert.equal(m.rows[0].name, 'Ride · Endurance 60');
  assert.deepEqual(m.parts, [[0, 'r', 3684, 23670], [1, 'w', 711, null], [2, 'w', 535, null]]);
  assert.equal(m.ms, 4930);
  assert.equal(m.kc, 807);
  const done = { k: 'ses', t: '2026-12-08', ms: m.ms, kc: m.kc, ps: m.parts };
  assert.deepEqual(validateDone(done), done);
  assert.ok(ENVELOPE_KEYS.x.includes('ps'));
  assert.equal(DONE_CAPS.parts, 8);
  // cleaned: a workout has no distance, an unknown kind or place goes, nine parts keep eight, none is no result
  assert.deepEqual(validateDone({ ...done, ps: [[0, 'w', 60, 900], [9, 'r', 60, null], [1, 'x', 60, null], [2, 'o', 60, 1500]] }).ps,
    [[0, 'w', 60, null], [2, 'o', 60, 1500]]);
  assert.equal(validateDone({ ...done, ps: Array.from({ length: 9 }, (_, i) => [i % 8, 'r', 60, null]) }).ps.length, 8);
  assert.equal(validateDone({ ...done, ps: [] }), null);
  assert.equal(validateDone({ k: 'ses', t: '2026-12-08', ps: done.ps }), null, 'a moving time');
});

test('a session\'s result link: the session\'s own envelope with x, through the guard and back; a friend\'s page', () => {
  const combo = { id: 'cm-t34', name: 'Endurance 60', parts: [{ type: 'ride', sec: 3600 }, { type: 'strength', id: 'st-7min' },
    { type: 'strength', id: 'st-core-10' }] };
  const env = withDone(withoutWeights(comboEnvelope(combo, { appVersion: '3.4.0' })),
    { k: 'ses', t: '2026-12-08', ms: 4930, kc: 807, ps: sessionShareModel(RECORDS).parts });
  assert.doesNotThrow(() => assertPrivate(env));
  assert.equal(env.k, 's');
  const text = JSON.stringify(env);
  for (const secret of ['131', 'kg-secret', 'run-t34', 'cm-t34', 's1', '"kg"']) assert.ok(!text.includes(secret), secret);
  const back = readEnvelope(JSON.parse(text));
  assert.equal(back.kind, 's');
  assert.equal(back.done.k, 'ses');
  const v = doneView(back, { nameOf: () => 'Endurance 60' });
  assert.equal(v.line, '1:22:10 · 3 parts · 807 kcal');
  assert.deepEqual(v.rows.map((r) => [r.i, r.line]), [[0, '1:01:24 · 23.67 km'], [1, '11:51'], [2, '8:55']]);
  // an older app reads the session only (validateDone drops an unknown kind: just the recipe)
  assert.throws(() => assertPrivate({ ...env, x: { ...env.x, hr: 'x' } }));
});

test('a session\'s Share: in Progress\' session group and on "Session done"; the menu and the friend\'s page', () => {
  const hist = read('js/ui/views/history.js');
  assert.match(hist, /h\('button', \{ class: 'icon-btn combo-group__share', type: 'button', 'aria-haspopup': 'dialog',/);
  assert.match(hist, /m\.openSessionShareMenu\(this\.ctx, g\.records\)/);
  const run = read('js/ui/combo-run.js');
  assert.match(run, /button\('share', t\('share\.action'\), \(\) => shareRun\(c\), 'btn--primary'\)/);
  assert.match(run, /m\.openSessionShareMenu\(ctx, records\);/);
  const share = read('js/ui/share.js');
  assert.match(share, /row\('session-done', 'image', t\('done\.action'\), \(\) => shareDoneSession\(ctx, list\)\)/);
  assert.match(share, /combo \? row\('session-share', 'share', t\('combo\.shareThis'\), \(\) => shareCombo\(ctx, combo\)\) : null/);
  assert.match(share, /env\.kind !== 'w' && env\.done\?\.k !== 'ses' && m\.rows\.length > 0/);
  assert.match(read('css/app.css'), /\.combo-group__head \.combo-group__share \{ position: absolute;/);
});

// ---- copy, docs and the release ----------------------------------------------------------------------------------------

const KEYS = ['play.side.left', 'play.side.right', 'play.side.alt', 'play.keep.ask', 'play.keep.yes', 'play.keep.done',
  'play.nextZoom', 'play.switch', 'play.switch.help', 'combo.shareAria', 'combo.shareThis'];

test('copy 3.4: the group at the end of each dictionary, word for word in UX §9.57; §7.63, D50; the release', () => {
  const en = read('js/i18n/en.js');
  const at = en.indexOf('  // 3.4: workouts and sessions');
  assert.ok(at > en.indexOf("'tp.share.added'"), 'after 3.3.1\'s group');
  for (const k of KEYS) {
    for (const d of [EN, FR, DE]) assert.equal(typeof d[k], 'string', k);
    assert.ok(en.indexOf(`'${k}'`) > at, `${k} in the 3.4 group`);
  }
  assert.equal(FR['play.keep.ask'], 'Repos de {time} au lieu de {was} pour la suite ?');
  assert.equal(FR['play.side.alt'], 'Côtés en alternance');
  assert.equal(DE['play.side.left'], 'Linke Seite');
  const ux = read('docs/UX_SPEC.md');
  const s957 = ux.slice(ux.indexOf('\n### 9.57 '), ux.indexOf('\n### 9.40 '));
  for (const k of KEYS) assert.ok(s957.includes(`| \`${k}\` | ${EN[k]} |`), k);
  assert.match(ux, /\n### 7\.63 Workouts and sessions: sides, rests, the next exercise, sharing a session \(3\.4, ARCHITECTURE §10 D50\)/);
  assert.match(read('docs/ARCHITECTURE.md'), /- \*\*D50 Workouts and sessions \(3\.4\)\.\*\*/);
  assert.match(read('docs/CONTRACT_CHANGES.md'), /\| `strength\.switchSec` \(3\.4, D50\) \| enum \| 5, 10, 15, 20 s/);
  assert.deepEqual(RELEASES.find((r) => r.v === '3.4.0'), { v: '3.4.0', day: '2026-12-08', lines: 3 });
  for (const d of [EN, FR, DE]) for (const n of [1, 2, 3]) assert.equal(typeof d[`rel.r340.${n}`], 'string');
});

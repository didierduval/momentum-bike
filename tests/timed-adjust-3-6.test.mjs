// 3.6 (UX §7.65, §9.59; ARCHITECTURE §10 D52): − and + on a timed set counting down, "0:45 instead of 0:30 for the next
// sets?" during the set and in the rest after it, and the seconds of − and + (settings.strength.adjustSec, 1–60 s, 15)
// for rests and timed sets — a Workout options row and Settings › Strength's.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { StrengthRecorder } from '../js/train/strength-run.js';
import { DEFAULT_SETTINGS, LIMITS, mergeSettings } from '../js/core/settings.js';
import { playerModel } from '../js/ui/strength-live.js';
import { PLAYER_ACTIONS } from '../js/ui/views/train.js';
import { WORKOUT_OPTION_IDS, engineOptionsFor, workoutOptionPatch, workoutOptionSpecs, workoutOptionValues }
  from '../js/ui/workout-options-sheet.js';
import { RELEASES } from '../js/ui/release-log.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const T0 = Date.UTC(2026, 11, 9, 18, 0, 0);

/** The real engine on a fake clock (the real expansion). */
function engine(workout) {
  const clock = { now: T0 };
  const e = new StrengthRecorder({ now: () => clock.now });
  assert.ok(e.load(workout, { defaults: { prepSec: 0 } }), 'the workout loads');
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

const item = (ex, o = {}) => ({ ex, mode: o.sec ? 'time' : 'reps', reps: o.sec ? null : o.reps ?? 10, sec: o.sec ?? null,
  sets: o.sets ?? 1, restSec: o.restSec ?? 0, load: null, perSide: o.perSide ?? false });
const workout = (items, format = 'sets') => ({ id: 'sw-t36', name: 'T', note: '', intensity: 'easy', source: 'custom',
  blocks: [{ kind: 'main', format, rounds: format === 'emom' ? 2 : 1, roundRestSec: 0, items }] });
const plank = (o = {}) => item('plank', { sec: 30, sets: 3, restSec: 20, ...o });
const inSet = (left) => (s) => s.phase === 'work' && s.leadInSec === 0 && s.remainingSec <= left;
const planks = (steps) => steps.filter((s) => s.kind === 'work' && s.ex === 'plank').map((s) => s.target.sec);

// ---- the engine ------------------------------------------------------------------------------------------------------

test('3.6 engine: + gives the timed set under way more time, − takes some off; its ring and the time left follow', () => {
  const r = engine(workout([plank()])).start();
  r.until(inSet(25));
  const a = r.e.stats();
  assert.equal(r.e.addWork(15), true);
  const b = r.e.stats();
  assert.equal(b.remainingSec, a.remainingSec + 15);
  assert.equal(b.phaseSec, 45, "the ring's length");
  assert.equal(b.leftSec, a.leftSec + 15, "the workout's time left");
  assert.equal(r.e.addWork(-10), true);
  assert.equal(r.e.stats().phaseSec, 35);
  assert.deepEqual(planks(r.e.steps), [30, 30, 30], 'the steps keep their plan until Yes');
  for (const bad of [0, '15', null, NaN]) assert.equal(r.e.addWork(bad), false, String(bad));
  r.e.pause();
  assert.equal(r.e.addWork(15), false, 'paused');
  r.e.resume();
  r.until((s) => s.phase === 'rest');
  const set = r.e.sets.at(-1);
  assert.deepEqual([set.status, set.sec, set.target.sec], ['done', 35, 30], 'the set ran its new length, logged held');
});

test('3.6 engine: − with that much or less left ends the set as Done early (the seconds held); + stops at an hour', () => {
  const r = engine(workout([plank({ sets: 2 })])).start();
  r.until(inSet(10));
  const left = r.e.stats().remainingSec;
  assert.equal(r.e.addWork(-15), true);
  assert.equal(r.e.stats().phase, 'rest');
  const set = r.e.sets.at(-1);
  assert.deepEqual([set.status, set.sec], ['partial', 30 - left]);
  r.until(inSet(29));
  r.e.addWork(5000);
  assert.equal(r.e.stats().remainingSec, 3600, 'an hour left at most');
});

test('3.6 engine: "for the next sets?" — during the set and in the rest after it; Yes sets the later sets only', () => {
  const r = engine(workout([plank(), item('push-up', { reps: 10 })])).start();
  r.until(inSet(25));
  const i0 = r.e.stats().index;
  assert.equal(r.e.workKeep(), null, 'no change, no question');
  r.e.addWork(15);
  assert.deepEqual(r.e.workKeep(), { from: 30, to: 45, count: 2, ex: 'plank', index: i0 });
  r.e.addWork(-15);
  assert.equal(r.e.workKeep(), null, 'back to its length');
  r.e.addWork(15);
  r.until((s) => s.phase === 'rest');
  assert.deepEqual(r.e.workKeep(), { from: 30, to: 45, count: 2, ex: 'plank', index: i0 }, 'asked again in the rest');
  assert.equal(r.e.keepWork(), 2);
  assert.deepEqual(planks(r.e.steps), [30, 45, 45], 'the set done keeps what it was planned');
  assert.deepEqual(planks(r.e.snapshot().steps), [30, 45, 45], 'a resumed workout keeps it');
  assert.equal(r.e.workKeep(), null);
  assert.equal(r.e.keepWork(), 0, 'nothing more to keep');
  r.until(inSet(44));
  assert.equal(r.e.stats().phaseSec, 45, 'the next set lasts 0:45');
});

test('3.6 engine: Yes during the set gives it the new length too; the question ends once the next set starts', () => {
  let r = engine(workout([plank()])).start();
  r.until(inSet(25));
  r.e.addWork(15);
  assert.equal(r.e.keepWork(), 2);
  assert.deepEqual(planks(r.e.steps), [45, 45, 45]);
  assert.equal(r.e.workKeep(), null, 'asked once');
  r = engine(workout([plank()])).start();
  r.until(inSet(25));
  const i0 = r.e.stats().index;
  r.e.addWork(15);
  r.until((s) => inSet(30)(s) && s.index > i0);
  assert.equal(r.e.workKeep(), null, 'the second set at its own length');
  r.until((s) => s.phase === 'rest' && s.index > 2);
  assert.equal(r.e.workKeep(), null, 'not in the rest after another set');
  assert.equal(r.e.keepWork(), 0);
});

test('3.6 engine: on an each-side set, the other side may stand between the change and the rest', () => {
  const r = engine(workout([item('side-plank', { sec: 20, sets: 2, restSec: 20, perSide: true })])).start();
  r.until(inSet(15));
  r.e.addWork(10);
  r.until((s) => s.phase === 'switch');
  assert.equal(r.e.workKeep(), null, 'not during the switch');
  r.until((s) => s.phase === 'rest');
  const k = r.e.workKeep();
  assert.deepEqual([k.from, k.to, k.count], [20, 30, 2], "the next set's two sides");
  assert.equal(r.e.keepWork(), 2);
});

test('3.6 engine: no − / + on a rep set or in an EMOM minute (which holds the set and its rest)', () => {
  const reps = engine(workout([item('push-up', { reps: 10, sets: 2, restSec: 20 })])).start();
  reps.until((s) => s.phase === 'work');
  assert.equal(reps.e.addWork(15), false);
  assert.equal(reps.m({ adjustSec: 15 }).timed, null);
  const emom = engine(workout([item('plank', { sec: 20 })], 'emom')).start();
  emom.until(inSet(15));
  assert.equal(emom.e.addWork(15), false);
  assert.equal(emom.e.addWork(-15), false);
  assert.equal(emom.m({ adjustSec: 15 }).timed, null);
});

// ---- the player's model ----------------------------------------------------------------------------------------------

const pick = (b) => ({ id: b.id, label: b.label, aria: b.aria, enabled: b.enabled, action: b.action, arg: b.arg });

test('3.6 model: the countdown\'s − and + say the setting\'s seconds (15 until now); the rest\'s too', () => {
  const r = engine(workout([plank()])).start();
  r.until(inSet(25));
  let m = r.m({ adjustSec: 10 });
  assert.deepEqual(pick(m.timed.minus),
    { id: 'workMinus', label: '−10 s', aria: '10 seconds less', enabled: true, action: 'addWork', arg: -10 });
  assert.deepEqual(pick(m.timed.plus),
    { id: 'workPlus', label: '+10 s', aria: '10 seconds more', enabled: true, action: 'addWork', arg: 10 });
  assert.equal(m.timed.keep, null);
  assert.equal(m.rest, null);
  m = r.m({ adjustSec: 1 });
  assert.deepEqual([m.timed.minus.aria, m.timed.plus.aria], ['1 second less', '1 second more']);
  assert.deepEqual([r.m().timed.minus.label, r.m({ adjustSec: 0 }).timed.plus.label], ['−15 s', '+15 s']);
  assert.equal(r.m({ adjustSec: 90 }).timed.minus.arg, -60, 'never more than a minute');
  r.e.addWork(15);
  m = r.m({ workKeep: r.e.workKeep() });
  assert.deepEqual([m.timed.keep.text, m.timed.keep.label, m.timed.keep.done, m.timed.keep.action],
    ['0:45 instead of 0:30 for the next sets?', 'Yes', 'The next sets now last 0:45.', 'keepWork']);
  r.e.pause();
  m = r.m({ workKeep: { from: 30, to: 45, count: 2 } });
  assert.ok(m.timed === null || m.timed.keep === null, 'paused: no question');
});

test('3.6 model: in the rest, its own question first, else the set\'s just done', () => {
  const r = engine(workout([plank()])).start();
  r.until(inSet(25));
  r.e.addWork(15);
  r.until((s) => s.phase === 'rest');
  let m = r.m({ adjustSec: 8, keep: r.e.restKeep(), workKeep: r.e.workKeep() });
  assert.equal(m.timed, null);
  assert.deepEqual([m.rest.minus.label, m.rest.plus.label, m.rest.minus.arg, m.rest.plus.arg], ['−8 s', '+8 s', -8, 8]);
  assert.deepEqual([m.rest.minus.aria, m.rest.plus.aria], ['8 seconds less', '8 seconds more']);
  assert.deepEqual([m.rest.keep.action, m.rest.keep.text], ['keepWork', '0:45 instead of 0:30 for the next sets?']);
  r.e.addRest(8);
  m = r.m({ adjustSec: 8, keep: r.e.restKeep(), workKeep: r.e.workKeep() });
  assert.deepEqual([m.rest.keep.action, m.rest.keep.text], ['keepRest', EN['play.keep.ask']
    .replace('{time}', '0:28').replace('{was}', '0:20')]);
});

// ---- the setting -------------------------------------------------------------------------------------------------------

test('3.6 setting: strength.adjustSec 1–60 whole seconds, 15 by default (additive: old settings get 15)', () => {
  assert.equal(DEFAULT_SETTINGS.strength.adjustSec, 15);
  assert.deepEqual({ ...LIMITS.adjustSec }, { min: 1, max: 60, step: 1 });
  assert.equal(mergeSettings({}).strength.adjustSec, 15);
  assert.equal(mergeSettings({ strength: { prepSec: 5 } }).strength.adjustSec, 15, 'a 3.5 backup');
  for (const [v, want] of [[8, 8], [1, 1], [60, 60], [0, 1], [75, 60], [7.6, 8], ['10', 15], [null, 15], [NaN, 15]]) {
    assert.equal(mergeSettings({ strength: { adjustSec: v } }).strength.adjustSec, want, String(v));
  }
});

test('3.6 setting: the Workout options row (a stepper) and Settings › Strength\'s (a stepper sheet)', () => {
  assert.equal(WORKOUT_OPTION_IDS.indexOf('adjustSec'), WORKOUT_OPTION_IDS.indexOf('switchSec') + 1);
  const spec = workoutOptionSpecs({ strength: { adjustSec: 10 } }).find((s) => s.id === 'adjustSec');
  assert.deepEqual([spec.kind, spec.title, spec.sub, spec.value, spec.min, spec.max, spec.unit],
    ['stepper', '− and + buttons', 'The seconds they take off or add, in a rest or a timed set.', 10, 1, 60, 's']);
  assert.equal(workoutOptionValues(null).adjustSec, 15);
  assert.equal(workoutOptionValues({ strength: { adjustSec: 0 } }).adjustSec, 15);
  assert.deepEqual(workoutOptionPatch('adjustSec', 8), { strength: { adjustSec: 8 } });
  for (const bad of [0, 61, 7.5, '8', null]) assert.equal(workoutOptionPatch('adjustSec', bad), null, String(bad));
  assert.equal(engineOptionsFor('adjustSec', { strength: { adjustSec: 8 } }), null, 'the player reads it, not the engine');
  const sheet = read('js/ui/workout-options-sheet.js');
  assert.match(sheet, /if \(spec\.kind === 'stepper'\) return stepperRow\(h, spec, changed\(spec\.id\)\);/);
  assert.match(sheet, /const stepper = numStepper\(\{ value: spec\.value, min: spec\.min, max: spec\.max, step: 1,/);
  const settings = read('js/ui/views/settings.js');
  assert.match(settings, /adjustSec: \(\) => navRow\(\{ onClick: openAdjustSheet, render: \(\) => \(\{ title: t\('play\.adjust'\)/);
  assert.match(settings, /value: t\('wopt\.prep\.sec', \{ sec: S\(\)\.strength\.adjustSec \}\)/);
  assert.match(settings, /title: t\('play\.adjust'\), lead: t\('play\.adjust\.help'\), value: S\(\)\.strength\.adjustSec, \.\.\.LIMITS\.adjustSec,/);
  assert.match(settings, /onSave: \(val\) => save\(\{ strength: \{ adjustSec: val \} \}\)/);
});

// ---- the view ----------------------------------------------------------------------------------------------------------

test('3.6 view: − · time · + in the countdown box, its question under it; the rest\'s Yes runs the question it shows', () => {
  for (const a of ['addWork', 'keepWork']) assert.ok(PLAYER_ACTIONS.includes(a), a);
  const view = read('js/ui/views/train.js');
  assert.match(view, /const timerRow = h\('div', \{ class: 'sp-timer__row' \}, workMinus, timerNum, workPlus\);/);
  assert.match(view, /const timerBox = h\('div', \{ class: 'sp-timer', role: 'timer', hidden: true \}, timerRow, timerBar, timerLine,\s+workKeepEl\);|const timerBox = h\('div', \{ class: 'sp-timer', role: 'timer', hidden: true \}, timerRow, timerBar, timerLine, workKeepEl\);/);
  assert.match(view, /workKeep: st\?\.phase === 'work' \|\| st\?\.phase === 'rest'/);
  assert.match(view, /adjustSec: ctx\.settings\?\.strength\?\.adjustSec,/);
  assert.match(view, /const tb = timer && isObj\(m\.timed\) \? m\.timed : null;/);
  assert.match(view, /const n = act\('keepWork'\);/);
  assert.match(view, /workMinus\.addEventListener\('click', adjustWork\('minus'\)\);/);
  const css = read('css/player.css');
  for (const c of ['.sp-timer__row', '.sp-timer__adj', '.sp-workkeep']) assert.ok(css.includes(`${c} {`), c);
  assert.match(css, /\.sp-timer:has\(\.sp-workkeep:not\(\[hidden\]\)\) \.sp-timer__line \{\s+display: none; \}/,
    'landscape and short windows: the line steps aside while the question shows');
});

// ---- the words, the docs and the release -------------------------------------------------------------------------------

const KEYS = ['pl.minus', 'pl.plus', 'pl.minusAria', 'pl.minusAria.one', 'pl.plusAria', 'pl.plusAria.one',
  'pl.workKeep.ask', 'pl.workKeep.done', 'play.adjust', 'play.adjust.help'];

test('3.6 copy: EN, FR (tu) and DE (du) word for word with UX §9.59', () => {
  const ux = read('docs/UX_SPEC.md');
  const s959 = ux.slice(ux.indexOf('\n### 9.59 '), ux.indexOf('\n### 9.40 '));
  for (const k of KEYS) {
    for (const d of [EN, FR, DE]) assert.equal(typeof d[k], 'string', k);
    assert.ok(s959.includes(`| \`${k}\` | ${EN[k]} |`), `UX §9.59 ${k}`);
  }
  const ph = (v) => [...v.matchAll(/\{(\w+)\}/g)].map((x) => x[1]).sort().join();
  for (const k of KEYS.filter((x) => !x.endsWith('.one'))) {
    assert.equal(ph(FR[k]), ph(EN[k]), `FR ${k}`);
    assert.equal(ph(DE[k]), ph(EN[k]), `DE ${k}`);
  }
  assert.deepEqual([FR['pl.workKeep.ask'], DE['pl.workKeep.ask']],
    ['{time} au lieu de {was} pour les séries suivantes ?', '{time} statt {was} für die nächsten Sätze?']);
  assert.deepEqual([FR['play.adjust'], DE['play.adjust']], ['Boutons − et +', 'Tasten − und +']);
  for (const k of KEYS) assert.doesNotMatch(FR[k], / [?!;:]/, `FR ${k}: a thin space before ? ! ;`);
  for (const k of ['pl.minus', 'pl.plus']) assert.ok(/^[−+]\{n\} s$/.test(EN[k]) && FR[k] === EN[k] && DE[k] === EN[k], k);
});

test('3.6 docs: UX §7.65 and §5.7, ARCHITECTURE D52, CONTRACT_CHANGES §1.1', () => {
  const ux = read('docs/UX_SPEC.md');
  assert.match(ux, /\n### 7\.65 − and \+ on a timed set \(3\.6, ARCHITECTURE §10 D52\)\n/);
  assert.ok(ux.indexOf('\n### 7.65 ') < ux.indexOf('\n## 8. Feedback events'));
  assert.match(ux, /\| \| − and \+ buttons \| .*`strength\.adjustSec`\) \| 1–60 s \| 15 s \| "The seconds they take off or add, in a rest or a timed set\." \|/);
  assert.match(read('docs/ARCHITECTURE.md'), /\n- \*\*D52 − and \+ on a timed set \(3\.6\)\.\*\*/);
  const cc = read('docs/CONTRACT_CHANGES.md');
  assert.match(cc, /\n {4}adjustSec: 15, +\/\/ {6}3\.6: the seconds of the player's − and \+: 1–60 s \(D52\)\n/);
  assert.match(cc, /\| `strength\.adjustSec` \(3\.6, D52\) \| int \| 1–60 s, whole seconds \(`LIMITS\.adjustSec`\) \|/);
});

test('3.6.0: the release, its two lines in three languages, the versions', () => {
  assert.deepEqual(RELEASES[0], { v: '3.6.0', day: '2026-12-09', lines: 2 });
  for (const d of [EN, FR, DE]) {
    for (const n of [1, 2]) assert.equal(typeof d[`rel.r360.${n}`], 'string', `rel.r360.${n}`);
    assert.equal(d['rel.r360.3'], undefined);
  }
  assert.match(FR['rel.r360.1'], /« 0:45 au lieu de 0:30 pour les séries suivantes \? »/);
  assert.match(FR['rel.r360.2'], /^Réglages › Renfo › Boutons − et \+ \(aussi dans Options de séance\)/);
  assert.match(DE['rel.r360.2'], /^Optionen › Kraft › Tasten − und \+ \(auch in den Workout-Optionen\)/);
  assert.match(EN['rel.r360.2'], /^Settings › Strength › − and \+ buttons \(also in Workout options\)/);
  assert.match(read('js/app.js'), /export const APP_VERSION = '3\.6\.0';/);
  assert.match(read('sw.js'), /const VERSION = '3\.6\.0';/);
});

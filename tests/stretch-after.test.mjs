// 2.13.1 (UX §9.49): stretch afterwards. Each strength exercise names its stretches (exercises.stretchesAfter, a ride
// RIDE_AFTER), gathered legs first (gatherStretches); the editor's suggestions and its cool-down (strength-draft
// stretchSuggestions, addStretches); a session's stretches as one workout of yours (combo sessionStretches,
// stretchWorkout); the 2.13 S1 block against UX §9.49. Run: npm test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  CATALOGUE, RIDE_AFTER, STRETCH_ORDER, exerciseById, gatherStretches, stretchesAfter, styleOf, validateOwnExercise,
} from '../js/core/exercises.js';
import { strengthWorkoutById } from '../js/core/strength-library.js';
import { addStretches, draftOf, newDraft, stretchSuggestions } from '../js/core/strength-draft.js';
import { sessionStretches, stretchWorkout } from '../js/core/combo.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const isStretch = (id) => styleOf(exerciseById(id)) === 'stretch';

test('every strength exercise names 1–3 catalogue stretches; a stretch names none; a ride the legs, back and neck', () => {
  for (const x of CATALOGUE) {
    const after = stretchesAfter(x);
    if (x.pattern === 'stretch') {
      assert.deepEqual(after, [], `${x.id}: a stretch needs none`);
      continue;
    }
    assert.ok(after.length >= 1 && after.length <= 3, `${x.id}: ${after.length}`);
    assert.ok(after.every(isStretch), `${x.id}: ${after}`);
    assert.equal(new Set(after).size, after.length, x.id);
  }
  // the order they are gathered in holds every catalogue stretch, once
  assert.deepEqual([...STRETCH_ORDER].sort(), CATALOGUE.filter((x) => styleOf(x) === 'stretch').map((x) => x.id).sort(),
    'the stretches (a yoga pose is never suggested)');
  assert.ok(RIDE_AFTER.every(isStretch));
  assert.deepEqual(stretchesAfter(exerciseById('calf-raise')), ['wall-calf-stretch', 'bent-knee-calf-stretch']);
  // your own exercise goes by its areas
  const own = validateOwnExercise({ id: 'cx-1', name: 'Step-up', area: ['legs', 'glutes'], pattern: 'lunge' });
  assert.deepEqual(stretchesAfter(own), ['standing-quad-stretch', 'seated-hamstring-stretch', 'figure-four-stretch']);
  assert.deepEqual(stretchesAfter(validateOwnExercise({ id: 'cx-2', name: 'Neck roll', pattern: 'stretch' })), []);
  for (const bad of [null, undefined, 3, 'push-up', {}]) assert.deepEqual(stretchesAfter(bad), [], String(bad));
});

test('gatherStretches: the most named first, then the legs-first order; at most max, minus exclude; never throws', () => {
  assert.deepEqual(gatherStretches([['knees-to-chest', 'standing-quad-stretch'], ['knees-to-chest']]),
    ['standing-quad-stretch', 'knees-to-chest'], 'legs first, whatever the votes');
  assert.deepEqual(gatherStretches([['neck-side-stretch'], ['knees-to-chest'], ['knees-to-chest']], { max: 1 }),
    ['knees-to-chest'], 'the most named is kept');
  assert.deepEqual(gatherStretches([RIDE_AFTER], { exclude: ['neck-side-stretch'] }), RIDE_AFTER.slice(0, 6));
  assert.deepEqual(gatherStretches([['push-up', 'nope', 7]]), [], 'only catalogue stretches');
  for (const bad of [null, undefined, 'x', [null, 'y', [null]]]) assert.deepEqual(gatherStretches(bad), [], String(bad));
});

test('the editor: suggestions for the exercises in the workout, added once to a cool-down made at the end', () => {
  const d = draftOf(strengthWorkoutById('st-full-body'));
  const ids = stretchSuggestions(d);
  assert.equal(ids.length, 8);
  assert.equal(ids[0], 'standing-quad-stretch', 'squats and lunges: the quads first');
  const one = addStretches(d, [ids[0]]);
  assert.equal(one.blocks.at(-1).kind, 'cooldown');
  assert.deepEqual(one.blocks.at(-1).items.map((it) => [it.ex, it.mode, it.sec, it.perSide, it.sets]),
    [['standing-quad-stretch', 'time', 30, true, 1]]);
  assert.ok(!stretchSuggestions(one).includes(ids[0]), 'an added stretch is no longer suggested');
  const all = addStretches(one, ids);
  assert.equal(all.blocks.filter((b) => b.kind === 'cooldown').length, 1, 'one cool-down');
  assert.deepEqual(all.blocks.at(-1).items.map((it) => it.ex), ids, 'each once, legs first');
  assert.deepEqual(stretchSuggestions(all), [], 'Add all leaves none');
  assert.equal(addStretches(all, ids), all, 'nothing to add: the same draft');
  assert.equal(addStretches(d, ['push-up', 'nope']), d, 'only stretches');
  assert.deepEqual(stretchSuggestions(newDraft('circuit')), [], 'an empty workout: none');
  // a workout of stretches suggests none
  assert.deepEqual(stretchSuggestions(draftOf(strengthWorkoutById('st-stretch-ride'))), []);
});

test('a session: a ride and a workout ask for their stretches, saved as one easy workout of yours at the end', () => {
  const ride = { kind: 'bike', part: { type: 'ride', sec: 3600 }, workout: null };
  const core = { kind: 'strength', part: { type: 'strength', id: 'st-core-10' }, workout: strengthWorkoutById('st-core-10') };
  const ids = sessionStretches({ parts: [ride, core] });
  assert.equal(ids.length, 8);
  assert.deepEqual(ids.slice(0, 3), ['standing-quad-stretch', 'kneeling-hip-flexor-stretch', 'seated-hamstring-stretch']);
  assert.ok(ids.includes('knees-to-chest'), 'the core work asks for the lower back');
  assert.deepEqual(sessionStretches({ parts: [ride] }), [...RIDE_AFTER]);
  // a part that is mostly stretches already: none (Stretch after riding has one bridge among four stretches)
  for (const id of ['st-stretch', 'st-stretch-ride']) {
    assert.deepEqual(sessionStretches({ parts: [ride, { kind: 'strength', workout: strengthWorkoutById(id) }] }), [], id);
  }
  assert.deepEqual(sessionStretches(null), []);
  const w = stretchWorkout(ids, { id: 'sw-test1', name: 'Stretch · Ride and core', lang: 'fr' });
  assert.ok(w, 'a valid workout');
  assert.deepEqual([w.source, w.intensity, w.name, w.lang, w.blocks.length], ['custom', 'easy', 'Stretch · Ride and core', 'fr', 1]);
  assert.deepEqual(w.blocks[0].items.map((it) => it.ex), ids);
  assert.ok(w.blocks[0].items.every((it) => it.sets === 1 && it.restSec === 10 && it.perSide === exerciseById(it.ex).perSide));
  assert.equal(stretchWorkout(['push-up'], { id: 'sw-test2', name: 'x' }), null);
});

test('the 2.13 S1 block (after.): UX §9.49 word for word; FR and DE the same keys; each plural has its one', () => {
  const lines = read('js/i18n/en.js').split('\n');
  const from = lines.findIndex((l) => /^\s*\/\/ ── 2\.13 · S1 .*──\s*$/.test(l));
  const to = lines.findIndex((l) => /^\s*\/\/ ── end 2\.13 · S1 ──\s*$/.test(l));
  assert.ok(from > 0 && to > from);
  const keys = lines.slice(from + 1, to).map((l) => /^\s*'([^']+)'\s*:/.exec(l)?.[1]).filter(Boolean);
  assert.ok(keys.length >= 15 && keys.every((k) => k.startsWith('after.')));
  const ux = read('docs/UX_SPEC.md');
  const a = ux.indexOf('\n### 9.49 '), b = ux.indexOf('\n### ', a + 1);
  assert.ok(a > 0 && b > a, 'UX_SPEC §9.49');
  const rows = [...ux.slice(a, b).matchAll(/^\| `([^`]+)` \| (.*) \|$/gm)].map((m) => [m[1], m[2]]);
  assert.deepEqual(rows.map(([k]) => k), keys);
  for (const [key, text] of rows) assert.equal(EN[key], text, key);
  for (const key of keys) {
    for (const S of [FR, DE]) assert.equal(typeof S[key], 'string', key);
    assert.doesNotMatch(FR[key], / [:;!?]/, `${key}: French spacing`);
  }
  for (const k of ['after.added', 'after.session.sub']) assert.ok(EN[`${k}.one`] && FR[`${k}.one`] && DE[`${k}.one`], k);
});

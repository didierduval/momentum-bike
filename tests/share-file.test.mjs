// 2.9.2: the sharing leftovers (PLAN §7.3–7.4, UX §7.51, §9.41): a workout, plan or session saved as a file and opened
// with Choose a file — js/core/share-code.js shareFileName, shareFileText, looksLikeBackup, readShareFile and the
// 256 KiB file cap — and a shared workout's own exercises joining Your own exercises (share-model.js
// adoptOwnExercises: deduplicated, never overwriting one of the rider's own), with the wiring of the menus, the paste
// box and Restore's wrong door. Fixtures are Sam's.
// Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  SHARE_CAPS, ShareError, encodeShare, findShareCodes, looksLikeBackup, readShareFile, shareFileName, shareFileText,
  shareLink,
} from '../js/core/share-code.js';
import { decodeShare } from '../js/core/share-code.js';
import {
  OWN_EXERCISES_MAX, adoptOwnExercises, readEnvelope, sharedWorkout, workoutEnvelope,
} from '../js/core/share-model.js';
import { validateStrengthWorkout } from '../js/core/strength.js';
import { validateOwnExercise } from '../js/core/exercises.js';
import { STRINGS } from '../js/ui/strings.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const NOW = Date.UTC(2026, 11, 3, 9, 0, 0);
const APP = 'https://didierduval.github.io/momentum-bike/';
const own = (id, name, extra = {}) => validateOwnExercise({ id, name, lang: 'en', equip: 'none', pattern: 'pull',
  mode: 'reps', perSide: false, dose: { sets: 3, reps: 10, restSec: 60 }, tips: ['Slow', '', ''], ...extra });

/** Sam's workout with two exercises of his own: a wall angel and a towel row. */
const SAMS = validateStrengthWorkout({
  id: 'sw-mabc123', name: 'Sam back', note: '', lang: 'en', source: 'custom', intensity: 'steady',
  blocks: [{ kind: 'main', format: 'sets', rounds: 1, items: [
    { ex: 'push-up', mode: 'reps', reps: 12, sets: 2, restSec: 30 },
    { ex: 'cx-angel', mode: 'reps', reps: 10, sets: 2, restSec: 30 },
    { ex: 'cx-towel', mode: 'reps', reps: 8, sets: 2, restSec: 30, perSide: true },
  ] }],
  exercises: [own('cx-angel', 'Wall angel'), own('cx-towel', 'Towel row', { perSide: true, equip: 'band' })],
});

test('the fixture is valid', () => {
  assert.ok(SAMS);
  assert.equal(SAMS.exercises.length, 2);
});

test('a shared file: its name, its text, the 256 KiB cap, the first link found, a backup refused', async () => {
  assert.equal(SHARE_CAPS.file, 256 * 1024);
  assert.equal(shareFileName('workout', 'Legs 15'), 'momentum-workout-legs-15.txt');
  assert.equal(shareFileName('plan', 'Été à vélo — Größe'), 'momentum-plan-ete-a-velo-grosse.txt');
  assert.equal(shareFileName('session', '!!!'), 'momentum-session.txt');
  assert.ok(shareFileName('workout', 'x'.repeat(200)).length <= 'momentum-workout-'.length + 40 + 4);
  const env = workoutEnvelope(SAMS, { appVersion: '2.9.2', lang: 'en' });
  const link = shareLink(await encodeShare(env), APP);
  const text = shareFileText('A workout for you in Momentum: Sam back', link);
  assert.equal(text, `A workout for you in Momentum: Sam back\n${link}\n`);
  const got = readShareFile(text);
  assert.equal(got.why, null);
  assert.equal(got.codes.length, 1);
  const back = readEnvelope(await decodeShare(got.codes[0].code));
  assert.equal(back.kind, 'w');
  // a file may be longer than pasted text (16 KiB), up to 256 KiB
  const long = `${'x'.repeat(40 * 1024)}\n${text}`;
  assert.throws(() => findShareCodes(long), (e) => e instanceof ShareError && e.reason === 'size');
  assert.equal(readShareFile(long).codes.length, 1);
  assert.throws(() => readShareFile('x'.repeat(SHARE_CAPS.file + 1)), (e) => e.reason === 'size');
  assert.deepEqual(readShareFile('hello'), { codes: [], why: 'none' });
  const backup = '﻿{\n  "app": "momentum",\n  "schema": 2,\n  "rides": []\n}';
  assert.equal(looksLikeBackup(backup), true);
  assert.equal(readShareFile(backup).why, 'backup');
  assert.equal(looksLikeBackup(text), false);
});

test('adoptOwnExercises: a shared workout\'s own exercises join yours, once, never overwriting yours', async () => {
  const env = readEnvelope(await decodeShare(await encodeShare(workoutEnvelope(SAMS, { lang: 'en' }))));
  const mine = [own('cx-mine1', 'wall Angel', { tips: ['My own tip', '', ''] }), own('cx-mine2', 'Towel row', { mode: 'time',
    dose: { sets: 2, sec: 30, restSec: 30 } })];
  const library = { exercises: mine, workouts: [] };
  const w = sharedWorkout(env, { library, now: NOW, lang: 'en' });
  const r = adoptOwnExercises(library.exercises, w);
  assert.equal(r.reused, 1, 'the wall angel: the same exercise, without case');
  assert.equal(r.added, 1, 'the towel row: a timed one of that name is another exercise');
  assert.equal(r.exercises.length, 3);
  assert.equal(r.exercises[0].name, 'Towel row 2', 'its name made unique, first in the list');
  assert.deepEqual(r.exercises.slice(1), mine, 'yours untouched, never overwritten');
  const exIds = r.workout.blocks[0].items.map((it) => it.ex);
  assert.deepEqual(exIds, ['push-up', 'cx-mine1', r.exercises[0].id], 'the workout points at your wall angel');
  assert.deepEqual(r.workout.exercises.map((x) => x.name).sort(), ['Towel row 2', 'wall Angel']);
  assert.equal(r.workout.exercises.find((x) => x.id === 'cx-mine1').tips[0], 'My own tip', 'it carries your copy');
  assert.ok(validateStrengthWorkout(r.workout));
  assert.equal(w.blocks[0].items[1].ex.startsWith('cx-'), true);
  assert.notEqual(w.blocks[0].items[1].ex, 'cx-mine1', 'the workout given is not changed');
  // the same workout again: nothing new
  const again = adoptOwnExercises(r.exercises, sharedWorkout(env, { library: { exercises: r.exercises, workouts: [] },
    now: NOW + 1, lang: 'en' }));
  assert.equal(again.added, 0);
  assert.equal(again.reused, 2);
  assert.equal(again.exercises.length, 3);
});

test('adoptOwnExercises: a full list keeps the rest inside the workout; nothing to adopt changes nothing', async () => {
  const env = readEnvelope(await decodeShare(await encodeShare(workoutEnvelope(SAMS, { lang: 'en' }))));
  const full = Array.from({ length: OWN_EXERCISES_MAX }, (_, i) => own(`cx-f${i}`, `Sam ${i}`));
  const w = sharedWorkout(env, { library: { exercises: full, workouts: [] }, now: NOW, lang: 'en' });
  const r = adoptOwnExercises(full, w);
  assert.equal(r.added, 0);
  assert.equal(r.exercises.length, OWN_EXERCISES_MAX);
  assert.equal(r.workout, w, 'the workout as it was: its exercises stay inside it');
  const plain = validateStrengthWorkout({ id: 'sw-x', name: 'x', blocks: [{ kind: 'main', format: 'sets',
    items: [{ ex: 'push-up', mode: 'reps', reps: 5 }] }] });
  assert.deepEqual(adoptOwnExercises([], plain), { exercises: [], workout: plain, added: 0, reused: 0 });
});

test('wiring: Save as file in the three menus, Choose a file in the paste box (size checked first), Restore\'s wrong door', () => {
  assert.match(read('js/ui/views/workout.js'), /row\('wp-file', 'download', 'share\.file\.save'/);
  assert.match(read('js/ui/views/my-plan.js'), /row\('myplan-file', 'download', t\('share\.file\.save'\)/);
  assert.match(read('js/ui/views/combo.js'), /row\('combo-file', 'download', t\('share\.file\.save'\)/);
  const share = read('js/ui/share.js');
  assert.match(share, /accept: '\.txt,text\/plain'/);
  assert.ok(share.indexOf('f.size <= SHARE_CAPS.file') < share.indexOf('readShareFile(await f.text())'),
    'the size before reading');
  assert.equal((share.match(/adoptOwnExercises\(/g) ?? []).length, 3, 'a workout, a plan, a session');
  assert.match(read('js/ui/views/settings.js'), /t\('share\.file\.notBackup'\)/);
  for (const k of Object.keys(STRINGS).filter((x) => x.startsWith('share.file.'))) {
    assert.ok(FR[k] && DE[k], k);
    assert.doesNotMatch(FR[k], / [:;!?]/, `${k}: French spaces`);
  }
});

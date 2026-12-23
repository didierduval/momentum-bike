// 2.12 (UX §9.47): the rider's stretches, by body part and by kind. The kinds (exercises.styleOf, STYLES), the Kind
// chips and their filter (workouts-model catalogueStyles, exerciseTiles), the area row without its Stretch chip and with
// the neck, hips, knees and ankles; the 2.12 S1 block of en.js against UX §9.47 word for word, with FR and DE holding the
// same keys; Full stretch after a ride. The figures' checks: tests/figure-checks-2-12.mjs. Run: npm test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AREAS, CATALOGUE, STYLES, exerciseById, styleOf, validateOwnExercise } from '../js/core/exercises.js';
import { strengthWorkoutById } from '../js/core/strength-library.js';
import * as M from '../js/ui/workouts-model.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const NEW_AREAS = ['neck', 'hips', 'knees', 'ankles'];

test('kinds: strength, stretch, mobility (4.20), yoga, Pilates — a stretch by its pattern, your own exercise too', () => {
  assert.deepEqual(STYLES, ['strength', 'stretch', 'mobility', 'yoga', 'pilates']);
  assert.equal(styleOf(exerciseById('push-up')), 'strength');
  assert.equal(styleOf(exerciseById('cat-cow-stretch')), 'stretch');
  assert.equal(styleOf(exerciseById('wall-calf-stretch')), 'stretch');
  assert.equal(styleOf(validateOwnExercise({ id: 'cx-1', name: 'Neck roll', pattern: 'stretch' })), 'stretch');
  assert.equal(styleOf(validateOwnExercise({ id: 'cx-2', name: 'Towel row', pattern: 'pull' })), 'strength');
  for (const bad of [null, undefined, 3, 'push-up', {}]) assert.equal(styleOf(bad), 'strength', String(bad));
  // every stretch of the catalogue is the Stretch chip's, and 'mobility' first, as before
  for (const x of CATALOGUE.filter((e) => styleOf(e) !== 'pilates')) {
    assert.equal(['stretch', 'mobility', 'yoga'].includes(styleOf(x)), x.pattern === 'stretch', x.id);
  }
});

test('the Kind chips: only kinds in use, in STYLES order; they filter, AND with the other rows', () => {
  assert.deepEqual(M.catalogueStyles(CATALOGUE.filter((x) => x.since === '2.0')), ['strength'], '2.0: no row');
  assert.deepEqual(M.catalogueStyles(CATALOGUE.filter((x) => !['2.13', '4.20'].includes(x.since))), ['strength', 'stretch']);
  assert.deepEqual(M.catalogueStyles(CATALOGUE.filter((x) => x.since !== '4.20' && styleOf(x) !== 'pilates')), ['strength', 'stretch', 'yoga'],
    '2.13.2: yoga');
  assert.deepEqual(M.catalogueStyles(CATALOGUE.filter((x) => x.since !== '4.20')), ['strength', 'stretch', 'yoga', 'pilates'], '2.13.3: Pilates');
  assert.deepEqual(M.catalogueStyles(CATALOGUE), ['strength', 'stretch', 'mobility', 'yoga', 'pilates'], '4.20: mobility');
  assert.deepEqual(M.catalogueStyles(null), []);
  const ids = (opts) => M.exerciseTiles(CATALOGUE, { nameOf: (x) => EN[`ex.${x.id}.name`], ...opts }).map((t) => t.id);
  const stretches = ids({ styles: ['stretch'] });
  assert.equal(stretches.length, 18);
  assert.ok(stretches.every((id) => exerciseById(id).pattern === 'stretch'));
  // Stretch + Ankles: the calf and ankle stretches; Strength + Ankles: the calf raise
  assert.deepEqual(ids({ styles: ['stretch'], areas: ['ankles'] }).sort(), ['bent-knee-calf-stretch',
    'knee-to-wall-stretch', 'kneeling-shin-stretch', 'wall-calf-stretch']);
  assert.deepEqual(ids({ styles: ['strength'], areas: ['ankles'] }), ['calf-raise']);
  assert.deepEqual(ids({ styles: ['stretch'], areas: ['knees'] }).sort(), ['it-band-stretch', 'knee-to-wall-stretch',
    'seated-hamstring-stretch', 'standing-quad-stretch']);
  assert.deepEqual(ids({ styles: ['stretch'], areas: ['neck'] }), ['neck-side-stretch']);
  assert.equal(ids({ styles: ['stretch', 'strength', 'mobility', 'yoga', 'pilates'] }).length, CATALOGUE.length, 'OR within the row');
  assert.equal(ids({ styles: ['pilates'] }).length, 8, '2.13.3: the Pilates moves');
  assert.equal(ids({ styles: ['yoga'] }).length, 10, '2.13.2: the yoga poses; 4.20: two flows');
});

test('the area row: no Stretch chip (the Kind row has it), the neck, hips, knees and ankles in their places', () => {
  assert.deepEqual(M.catalogueAreas(CATALOGUE), ['legs', 'knees', 'ankles', 'hips', 'glutes', 'core', 'chest', 'back',
    'shoulders', 'neck', 'arms', 'full', 'cardio']);
  assert.ok(AREAS.includes('mobility') && M.AREA_ORDER.includes('mobility'), 'your own exercise can still be a stretch');
  for (const a of NEW_AREAS) {
    for (const [lang, S] of [['en', EN], ['fr', FR], ['de', DE]]) assert.ok(S[`exc.area.${a}`], `${lang} ${a}`);
  }
  // the hip flexor stretch and the world's greatest stretch are the Hips chip's too, the calf raise the Ankles chip's
  for (const id of ['kneeling-hip-flexor-stretch', 'worlds-greatest-stretch']) assert.ok(exerciseById(id).area.includes('hips'));
  assert.ok(exerciseById('calf-raise').area.includes('ankles'));
});

/** The keys of the 2.12 S1 block of a dictionary, in order. */
function blockKeys(lang) {
  const lines = read(`js/i18n/${lang}.js`).split('\n');
  const from = lines.findIndex((l) => /^\s*\/\/ ── 2\.12 · S1 .*──\s*$/.test(l));
  const to = lines.findIndex((l) => /^\s*\/\/ ── end 2\.12 · S1 ──\s*$/.test(l));
  assert.ok(from > 0 && to > from, `the 2.12 S1 block of ${lang}.js`);
  return lines.slice(from + 1, to).map((l) => /^\s*'([^']+)'\s*:/.exec(l)?.[1]).filter(Boolean);
}

test('the 2.12 S1 block: the kinds, the 14 stretches and the routine; UX §9.47 word for word; FR and DE the same keys', () => {
  const ids = CATALOGUE.filter((x) => x.since === '2.12').map((x) => x.id);
  assert.equal(ids.length, 14);
  const want = ['exc.style.label', ...STYLES.map((k) => `exc.style.${k}`),
    ...ids.flatMap((id) => ['name', 'cue.1', 'cue.2', 'cue.3', 'voice'].map((k) => `ex.${id}.${k}`)),
    'sw.st-stretch-ride.name', 'sw.st-stretch-ride.note'];
  assert.deepEqual(blockKeys('en'), want);
  assert.deepEqual(blockKeys('fr'), want);
  assert.deepEqual(blockKeys('de'), want);
  const ux = read('docs/UX_SPEC.md');
  const a = ux.indexOf('\n### 9.47 '), b = ux.indexOf('\n### ', a + 1);
  assert.ok(a > 0 && b > a, 'UX_SPEC §9.47');
  const rows = [...ux.slice(a, b).matchAll(/^\| `([^`]+)` \| (.*) \|$/gm)].map((m) => [m[1], m[2]]);
  assert.deepEqual(rows.map(([k]) => k), want, 'UX §9.47 lists the same keys, in order');
  for (const [key, text] of rows) assert.equal(EN[key], text, `${key}: UX §9.47 word for word`);
  // French typography: a no-break space before : and the thin one before ; ! ?, never a plain space
  for (const key of want) {
    assert.doesNotMatch(FR[key], / [:;!?]/, `${key}: "${FR[key]}"`);
    assert.ok(EN[key] !== FR[key] || /Yoga|Pilates/.test(key) || key.endsWith('pilates') || key.endsWith('yoga'), key);
  }
  for (const id of ids) {
    for (const S of [FR, DE]) assert.ok(S[`ex.${id}.name`].length <= 40, `${id}: "${S[`ex.${id}.name`]}"`);
  }
});

test('Full stretch after a ride: only stretches, each side when the stretch is one-sided, 0:10 between', () => {
  const w = strengthWorkoutById('st-stretch-ride');
  assert.ok(w);
  assert.equal(w.intensity, 'easy');
  const items = w.blocks.flatMap((b) => b.items);
  assert.ok(items.every((it) => exerciseById(it.ex).pattern === 'stretch' && it.mode === 'time' && it.restSec === 10));
  for (const it of items) assert.equal(it.perSide, exerciseById(it.ex).perSide, it.ex);
  // the legs a ride works first: quads, hip flexors, hamstrings, calves
  assert.deepEqual(items.slice(0, 5).map((it) => it.ex), ['standing-quad-stretch', 'kneeling-hip-flexor-stretch',
    'seated-hamstring-stretch', 'wall-calf-stretch', 'bent-knee-calf-stretch']);
});

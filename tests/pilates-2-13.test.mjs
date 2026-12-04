// 2.13.3 (UX §9.51): the Pilates moves — the Pilates kind, core work for the counting policy (the spine stretch a
// stretch), each with its stretches afterwards; the 2.13 P1 block against UX §9.51 word for word, FR and DE the same
// keys; Pilates core. Figures and their tempos: tests/figure-checks-2-12.mjs. Run: npm test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CATALOGUE, exerciseById, stretchesAfter, styleOf } from '../js/core/exercises.js';
import { strengthWorkoutById } from '../js/core/strength-library.js';
import { expandSteps } from '../js/core/strength.js';
import { strengthSetCount, COUNTING } from '../js/core/activity.js';
import { DEFAULT_SETTINGS } from '../js/core/settings.js';
import { DRAWN_SIDES } from '../js/ui/strength-live.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const PILATES = ['the-hundred', 'roll-up', 'single-leg-stretch', 'double-leg-stretch', 'teaser', 'swimming',
  'side-lying-leg-lift', 'spine-stretch-forward'];

test('the 8 Pilates moves: the Pilates kind, METs of Pilates, stretches afterwards (not after the spine stretch)', () => {
  assert.deepEqual(CATALOGUE.filter((x) => styleOf(x) === 'pilates').map((x) => x.id), PILATES);
  for (const id of PILATES) {
    const x = exerciseById(id);
    assert.deepEqual([x.met, x.since, x.props], [3.0, '2.13', ['mat']], id);
    const after = stretchesAfter(x);
    assert.equal(after.length > 0, id !== 'spine-stretch-forward', `${id}: ${after}`);
  }
  assert.deepEqual(PILATES.map((id) => exerciseById(id).mode), ['time', 'reps', 'reps', 'reps', 'time', 'time', 'reps',
    'time']);
  assert.deepEqual(PILATES.filter((id) => exerciseById(id).perSide).map((id) => `${id} ${DRAWN_SIDES[id]}`),
    ['single-leg-stretch R', 'side-lying-leg-lift R']);
});

test('Pilates core: two rounds of the eight moves, each side for the one-sided ones; a strength day', () => {
  const w = strengthWorkoutById('st-pilates-core');
  const items = w.blocks.flatMap((b) => b.items);
  assert.deepEqual(items.map((it) => it.ex), PILATES.filter((id) => id !== 'teaser').toSpliced(6, 0, 'teaser'));
  assert.equal(w.blocks[0].rounds, 2);
  for (const it of items) assert.equal(it.perSide, exerciseById(it.ex).perSide, it.ex);
  const sets = expandSteps(w, { defaults: DEFAULT_SETTINGS.strength }).filter((s) => s.kind === 'work')
    .map((s) => ({ ex: s.ex, status: 'done' }));
  const done = strengthSetCount({ id: 's1764090000000', kind: 'strength', schema: 3, startedAt: 1764090000000,
    source: 'timer', strength: { v: 1, workout: { exercises: [] }, sets } });
  assert.ok(done >= COUNTING.strengthDaySets, `${done} core sets`);
});

test('the 2.13 P1 block: the moves and Pilates core; UX §9.51 word for word; FR and DE the same keys', () => {
  const want = [...PILATES.flatMap((id) => ['name', 'cue.1', 'cue.2', 'cue.3', 'voice'].map((k) => `ex.${id}.${k}`)),
    'sw.st-pilates-core.name', 'sw.st-pilates-core.note'];
  for (const lang of ['en', 'fr', 'de']) {
    const lines = read(`js/i18n/${lang}.js`).split('\n');
    const from = lines.findIndex((l) => /^\s*\/\/ ── 2\.13 · P1 .*──\s*$/.test(l));
    const to = lines.findIndex((l) => /^\s*\/\/ ── end 2\.13 · P1 ──\s*$/.test(l));
    assert.ok(from > 0 && to > from, lang);
    assert.deepEqual(lines.slice(from + 1, to).map((l) => /^\s*'([^']+)'\s*:/.exec(l)?.[1]).filter(Boolean), want, lang);
  }
  const ux = read('docs/UX_SPEC.md');
  const a = ux.indexOf('\n### 9.51 '), b = ux.indexOf('\n### ', a + 1);
  assert.ok(a > 0 && b > a, 'UX_SPEC §9.51');
  const rows = [...ux.slice(a, b).matchAll(/^\| `([^`]+)` \| (.*) \|$/gm)].map((m) => [m[1], m[2]]);
  assert.deepEqual(rows.map(([k]) => k), want);
  for (const [key, text] of rows) assert.equal(EN[key], text, key);
  for (const key of want) {
    assert.doesNotMatch(FR[key], / [:;!?]/, `${key}: French spacing`);
    assert.ok(DE[key], key);
  }
  for (const id of PILATES) for (const S of [FR, DE]) assert.ok(S[`ex.${id}.name`].length <= 40, id);
});

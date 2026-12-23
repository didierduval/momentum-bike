// 2.13.2 (UX §9.50): the yoga poses — the Yoga kind, holds that make no strength day, no stretch afterwards; the
// 2.13 Y1 block against UX §9.50 word for word, FR and DE the same keys; the Yoga flow. Figures:
// tests/figure-checks-2-12.mjs. Run: npm test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CATALOGUE, exerciseById, stretchesAfter, styleOf } from '../js/core/exercises.js';
import { strengthWorkoutById } from '../js/core/strength-library.js';
import { DRAWN_SIDES } from '../js/ui/strength-live.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const YOGA = ['downward-dog', 'childs-pose', 'cobra', 'chair-pose', 'warrior-two', 'triangle-pose', 'tree-pose',
  'seated-forward-fold'];

test('the 8 yoga poses: the Yoga kind, timed holds, no strength day, no stretch afterwards', () => {
  assert.deepEqual(CATALOGUE.filter((x) => styleOf(x) === 'yoga' && x.since === '2.13').map((x) => x.id), YOGA);
  for (const id of YOGA) {
    const x = exerciseById(id);
    assert.deepEqual([x.pattern, x.mode, x.area[0], x.met, x.since], ['stretch', 'time', 'mobility', 2.5, '2.13'], id);
    assert.deepEqual(stretchesAfter(x), [], `${id}: a pose needs no stretch after it`);
  }
  // one-sided: warrior II and triangle drawn on the right, the tree standing on its left leg
  assert.deepEqual(YOGA.filter((id) => exerciseById(id).perSide).map((id) => `${id} ${DRAWN_SIDES[id]}`),
    ['warrior-two R', 'triangle-pose R', 'tree-pose L']);
});

test('the 2.13 Y1 block: the poses and the Yoga flow; UX §9.50 word for word; FR and DE the same keys', () => {
  const want = [...YOGA.flatMap((id) => ['name', 'cue.1', 'cue.2', 'cue.3', 'voice'].map((k) => `ex.${id}.${k}`)),
    'sw.st-yoga-flow.name', 'sw.st-yoga-flow.note'];
  for (const lang of ['en', 'fr', 'de']) {
    const lines = read(`js/i18n/${lang}.js`).split('\n');
    const from = lines.findIndex((l) => /^\s*\/\/ ── 2\.13 · Y1 .*──\s*$/.test(l));
    const to = lines.findIndex((l) => /^\s*\/\/ ── end 2\.13 · Y1 ──\s*$/.test(l));
    assert.ok(from > 0 && to > from, lang);
    assert.deepEqual(lines.slice(from + 1, to).map((l) => /^\s*'([^']+)'\s*:/.exec(l)?.[1]).filter(Boolean), want, lang);
  }
  const ux = read('docs/UX_SPEC.md');
  const a = ux.indexOf('\n### 9.50 '), b = ux.indexOf('\n### ', a + 1);
  assert.ok(a > 0 && b > a, 'UX_SPEC §9.50');
  const rows = [...ux.slice(a, b).matchAll(/^\| `([^`]+)` \| (.*) \|$/gm)].map((m) => [m[1], m[2]]);
  assert.deepEqual(rows.map(([k]) => k), want);
  for (const [key, text] of rows) assert.equal(EN[key], text, key);
  for (const key of want) {
    assert.doesNotMatch(FR[key], / [:;!?]/, `${key}: French spacing`);
    assert.ok(DE[key], key);
  }
  for (const id of YOGA) for (const S of [FR, DE]) assert.ok(S[`ex.${id}.name`].length <= 40, id);
});

test('Yoga flow: cat-cow, then the eight poses held long, 0:05 between, each side for the one-sided ones', () => {
  const w = strengthWorkoutById('st-yoga-flow');
  const items = w.blocks.flatMap((b) => b.items);
  assert.equal(items[0].ex, 'cat-cow-stretch');
  assert.deepEqual([...new Set(items.slice(1).map((it) => it.ex))].sort(), [...YOGA].sort());
  for (const it of items) {
    assert.equal(it.restSec, 5, it.ex);
    assert.equal(it.perSide, exerciseById(it.ex).perSide, it.ex);
  }
});

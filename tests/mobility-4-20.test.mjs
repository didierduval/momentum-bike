// 4.20.0 (UX §7.93, §9.87; ARCHITECTURE §10 D85): Mobility, a fifth kind — its 13 moves, what counts and what does not, what
// friends and Health Connect see of it, Morning mobility, its place in the setup, the pages and the settings, what hurts;
// the three 4.20 blocks against UX §9.87 word for word, in three languages. Figures and tempos: tests/figure-checks-4-20.mjs.
// Run: npm test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CATALOGUE, STYLES, exerciseById, repsEndAlone, sharedKindOf, stretchesAfter, styleOf, styleOfWorkout } from '../js/core/exercises.js';
import { STRENGTH_LIBRARY, strengthWorkoutById } from '../js/core/strength-library.js';
import { estimateSec, expandSteps } from '../js/core/strength.js';
import { strengthSetCount } from '../js/core/activity.js';
import { ACTIVITY_KINDS, DEFAULT_SETTINGS, activityOn, mergeSettings } from '../js/core/settings.js';
import { SETUP_LIKES } from '../js/core/setup-settings.js';
import { WEEK_KINDS, allowedExercises, limitsOf, planSpares } from '../js/core/setup-week.js';
import { figureById } from '../js/figure/poses.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const MOBILITY = ['body-bounce', 'body-wave', 'arm-swing', 'loose-arm-twist', 'trunk-twist', 'golf-swing', 'march-and-clap',
  'squat-arm-circle', 'side-lunge-sweep', 'horse-stance', 'deep-squat-reach', 'neck-roll', 'knee-opener'];
const YOGA = ['childs-pose-to-cobra', 'down-dog-to-up-dog'];
const STRENGTH = ['close-knee-push-up', 'kneeling-triceps-press', 'knee-pike-push-up', 'knee-dive-push-up', 'crab-hip-lift',
  'kneeling-sit-back', 'seated-knee-tuck', 'plank-hip-dip', 'lying-toe-taps'];
const MORNING = 'st-morning-mobility';
const stepsOf = (w) => expandSteps(w, { defaults: DEFAULT_SETTINGS.strength });
/** A finished workout's record, all its sets done. */
const doneRecord = (w) => ({ id: 's1764090000000', kind: 'strength', schema: 3, startedAt: 1764090000000, source: 'timer',
  strength: { v: 1, workout: w, sets: stepsOf(w).filter((s) => s.kind === 'work').map((s) => ({ ex: s.ex, status: 'done' })) } });

test('the kind: 13 moves, timed, both sides in one set, no weight; the 11 others are yoga and strength', () => {
  assert.deepEqual(STYLES, ['strength', 'stretch', 'mobility', 'yoga', 'pilates']);
  assert.deepEqual(CATALOGUE.filter((x) => styleOf(x) === 'mobility').map((x) => x.id), MOBILITY);
  for (const id of MOBILITY) {
    const x = exerciseById(id);
    assert.deepEqual([x.mode, x.dose.sec, x.perSide, x.load, x.equip, x.pattern], ['time', 30, false, 'body', 'none', 'stretch'], id);
    assert.ok(repsEndAlone(x), `${id}: a rest under 10 s has no screen of its own`);
    assert.deepEqual(stretchesAfter(x), [], `${id}: nothing to stretch afterwards`);
  }
  assert.deepEqual(YOGA.map((id) => styleOf(exerciseById(id))), ['yoga', 'yoga']);
  assert.ok(STRENGTH.every((id) => styleOf(exerciseById(id)) === 'strength' && stretchesAfter(exerciseById(id)).length === 2));
  for (const id of [...MOBILITY, ...YOGA, ...STRENGTH]) assert.ok(figureById(id), `${id} is drawn`);
});

test('Morning mobility: nine moves on the feet in about five minutes, no mat; active minutes, never a strength day', () => {
  const w = strengthWorkoutById(MORNING), items = w.blocks[0].items;
  assert.equal(styleOfWorkout(w), 'mobility');
  assert.deepEqual(STRENGTH_LIBRARY.filter((x) => styleOfWorkout(x) === 'mobility').map((x) => x.id), [MORNING]);
  assert.equal(items.length, 9);
  for (const it of items) assert.deepEqual([styleOf(exerciseById(it.ex)), exerciseById(it.ex).props], ['mobility', []], it.ex);
  assert.equal(Math.round(estimateSec(w, { defaults: DEFAULT_SETTINGS.strength }) / 60), 5);
  assert.equal(strengthSetCount(doneRecord(w)), 0);
});

test('friends and Health Connect see a stretch: neither knows mobility; every other kind is itself', () => {
  assert.equal(sharedKindOf(strengthWorkoutById(MORNING)), 'stretch');
  for (const [id, kind] of [['st-core-10', 'strength'], ['st-stretch', 'stretch'], ['st-yoga-flow', 'yoga'], ['st-pilates-core', 'pilates']]) {
    assert.equal(sharedKindOf(strengthWorkoutById(id)), kind, id);
  }
  assert.equal(sharedKindOf(null), 'strength');
  // the list the friends' server takes (it refuses the others) holds every kind that can be sent
  const sql = read('supabase/social-1.sql'), sent = STRENGTH_LIBRARY.map(sharedKindOf);
  for (const k of new Set(sent)) assert.ok(sql.includes(`'${k}'`), `the server takes ${k}`);
  assert.ok(!sql.includes("'mobility'"), 'a server that knows it needs no mapping: then sharedKindOf goes');
});

test('the settings and the setup: on unless switched off, after Stretch; a thing to like and a kind of day', () => {
  assert.equal(ACTIVITY_KINDS.indexOf('mobility'), ACTIVITY_KINDS.indexOf('stretch') + 1);
  assert.equal(activityOn(mergeSettings({}), 'mobility'), true);
  assert.equal(activityOn(mergeSettings({ activities: { stretch: false } }), 'mobility'), true, 'settings kept from before 4.20');
  assert.equal(activityOn(mergeSettings({ activities: { mobility: false } }), 'mobility'), false);
  assert.ok(SETUP_LIKES.includes('mobility') && WEEK_KINDS.includes('mobility'));
});

test('what hurts or a pregnancy leaves out the moves that load it, and four or more of the morning\'s nine stay', () => {
  const morning = strengthWorkoutById(MORNING).blocks[0].items.map((it) => it.ex);
  const known = new Set(CATALOGUE.map((x) => x.id));
  const outOf = (o) => [...MOBILITY, ...YOGA, ...STRENGTH].filter((id) => limitsOf(o).out.has(id));
  for (const [area, ids] of Object.entries({
    knees: ['squat-arm-circle', 'side-lunge-sweep', 'horse-stance', 'deep-squat-reach', 'knee-pike-push-up', 'kneeling-sit-back'],
    back: ['body-wave', 'trunk-twist', 'golf-swing', 'plank-hip-dip', 'childs-pose-to-cobra', 'down-dog-to-up-dog'],
    shoulders: ['arm-swing', 'knee-pike-push-up', 'crab-hip-lift'], neck: ['neck-roll', 'knee-pike-push-up'],
    wrists: ['close-knee-push-up', 'crab-hip-lift', 'plank-hip-dip', 'down-dog-to-up-dog'],
    hips: ['knee-opener', 'horse-stance', 'march-and-clap'], ankles: ['body-bounce', 'deep-squat-reach'] })) {
    const out = outOf({ areas: [area] });
    for (const id of ids) assert.ok(out.includes(id), `${area}: ${id}`);
    assert.ok(morning.filter((id) => !out.includes(id)).length >= 4, `${area}: ${morning.filter((id) => !out.includes(id))}`);
  }
  const pregnant = outOf({ pregnant: true });
  for (const id of ['trunk-twist', 'lying-toe-taps', 'childs-pose-to-cobra', 'plank-hip-dip']) assert.ok(pregnant.includes(id), id);
  for (const o of [{ areas: ['knees', 'back'] }, { pregnant: true }, { gentle: true }]) {
    const limits = limitsOf(o);
    assert.ok([...limits.out].every((id) => known.has(id)), 'only exercises there are');
    assert.ok(allowedExercises({ kinds: [], limits }).every((x) => !limits.out.has(x.id)));
    assert.equal(planSpares({ entries: [{ what: { type: 'strength', id: MORNING } }] }, { limits }), morning.every((id) => !limits.out.has(id)));
  }
});

test('a workout of your own is of the kind most of its moves have', () => {
  const own = { ...strengthWorkoutById(MORNING), id: 'ws-1', name: 'Mine' };
  assert.equal(styleOfWorkout(own), 'mobility');
});

test('the 4.20 blocks: every word of UX §9.87 in three languages, in order; tips of one short sentence, no claims', () => {
  const words = (ids) => ids.flatMap((id) => ['name', 'cue.1', 'cue.2', 'cue.3', 'voice'].map((k) => `ex.${id}.${k}`));
  const blocks = { M1: [...words(MOBILITY), `sw.${MORNING}.name`, `sw.${MORNING}.note`], Y1: words(YOGA), H1: words(STRENGTH) };
  for (const lang of ['en', 'fr', 'de']) {
    const lines = read(`js/i18n/${lang}.js`).split('\n');
    for (const [pkg, want] of Object.entries(blocks)) {
      const from = lines.findIndex((l) => new RegExp(`^\\s*// ── 4\\.20 · ${pkg} .*──\\s*$`).test(l));
      const to = lines.findIndex((l) => new RegExp(`^\\s*// ── end 4\\.20 · ${pkg} ──\\s*$`).test(l));
      assert.ok(from > 0 && to > from, `${lang} ${pkg}`);
      assert.deepEqual(lines.slice(from + 1, to).map((l) => /^\s*'([^']+)'\s*:/.exec(l)?.[1]).filter(Boolean), want, `${lang} ${pkg}`);
    }
  }
  const ux = read('docs/UX_SPEC.md'), a = ux.indexOf('\n### 9.87 '), b = ux.indexOf('\n### ', a + 1);
  assert.ok(a > 0 && b > a, 'UX_SPEC §9.87');
  const rows = [...ux.slice(a, b).matchAll(/^\| `([^`]+)` \| (.*) \| (.*) \| (.*) \|$/gm)].map((m) => m.slice(1));
  const ex = rows.filter(([k]) => k.startsWith('ex.')).map(([k]) => k);
  assert.deepEqual(ex, words([...MOBILITY, ...YOGA, ...STRENGTH]));
  assert.ok([`sw.${MORNING}.name`, `sw.${MORNING}.note`, 'exc.style.mobility'].every((k) => rows.some(([x]) => x === k)));
  for (const [key, en, fr, de] of rows) assert.deepEqual([EN[key], FR[key], DE[key]], [en, fr, de], key);
  for (const [lang, D] of [['en', EN], ['fr', FR], ['de', DE]]) {
    for (const id of [...MOBILITY, ...YOGA, ...STRENGTH]) {
      assert.ok(D[`ex.${id}.name`].length <= 40, `${lang} ${id}: ${D[`ex.${id}.name`]}`);
      for (const n of [1, 2, 3]) {
        const tip = D[`ex.${id}.cue.${n}`];
        assert.ok(tip.length <= 75, `${lang} ${id} ${n}: ${tip.length} characters`);
        assert.match(tip, /^\p{Lu}[^.!?]*\.$/u, `${lang}: "${tip}" is one sentence`);
        assert.doesNotMatch(tip, /belly fat|burn|slim|weight|ventre plat|maigr|brûl|Bauchfett|abnehm|schlank/i, `${lang}: "${tip}"`);
      }
    }
    for (const k of ['exc.style.mobility', 'train.kind.mobility', 'act.mobility', 'setup.kind.mobility', 'setup.wo.mobility',
      'myplan.group.mobility', 'combo.k.mobility', 'combo.kind.mobility']) assert.match(D[k], /^Mobilit/, `${lang} ${k}`);
  }
});

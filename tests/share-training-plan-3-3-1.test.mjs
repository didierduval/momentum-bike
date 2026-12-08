// 3.3.1 sharing a training plan of yours (js/core/share-model.js ridePlanEnvelope / sharedRidePlan, js/ui/share.js;
// UX_SPEC §7.62, §9.56; ARCHITECTURE §10 D49): the plan goes through a real link as share kind 'p' without `lib` — its
// name and weeks, your bike workouts in it once each, never an id — and comes back as a new plan of the friend's (a new
// 'tp-' id, a unique name) with new bike workouts of theirs; the privacy guard and the reader's refusals; a finished
// plan's result link; the wiring of the ⋯, the add sheet and Share what you did; the copy and the release.
// Run: node --test tests/share-training-plan-3-3-1.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodeShare, encodeShare, shareInHash, shareLink, ShareError } from '../js/core/share-code.js';
import {
  ENVELOPE_KEYS, assertPrivate, planEnvelope, readEnvelope, ridePlanEnvelope, sharedRidePlan, withDone,
} from '../js/core/share-model.js';
import { validateRidePlan } from '../js/core/plans.js';
import { WORKOUT_LIMITS, workoutSec } from '../js/core/workouts.js';
import { t } from '../js/ui/strings.js';
import { RELEASES } from '../js/ui/release-log.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';

const APP = 'https://example.test/momentum-bike/';
const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const viaLink = async (env) => {
  const link = shareLink(await encodeShare(env), APP);
  const found = shareInHash(new URL(link).hash);
  return { link, env: readEnvelope(await decodeShare(found.code)) };
};
const refusal = async (fn) => {
  try {
    await fn();
  } catch (err) {
    assert.ok(err instanceof ShareError, String(err));
    return err.reason;
  }
  return null;
};

const HILLS = { id: 'my-sam-hills', name: 'Sam’s hills', note: 'Big gear', intensity: 'hard', source: 'custom',
  steps: [{ kind: 'warmup', sec: 300, level: 6, offset: null, cadence: [80, 90] },
    { kind: 'work', sec: 1200, level: 10, offset: null, cadence: [60, 70] }] };
const PLAN = { id: 'tp-sam1', name: 'Sam’s spring plan', from: 'get-started', createdAt: 1, updatedAt: 2, weeks: [
  [{ kind: 'easy', min: 20 }, { kind: 'library', id: 'pyramid' }, { kind: 'mine', id: 'my-sam-hills', min: 25 }],
  [{ kind: 'mine', id: 'my-sam-hills', min: 25 }, { kind: 'steady', min: 45 }, { kind: 'mine', id: 'my-sam-gone', min: 40 }],
] };
const bike = (id) => (id === HILLS.id ? HILLS : null);

test('a plan of yours travels whole: name, weeks, your bike workouts once each; never an id of yours', async () => {
  const env = ridePlanEnvelope(PLAN, { bike, appVersion: '3.3.1', lang: 'fr', base: 8 });
  assert.equal(env.k, 'p');
  assert.equal(env.d.lib, undefined);
  assert.deepEqual(env.d.w, [[['e', 20], ['l', 'pyramid'], ['x', 0]], [['x', 0], ['s', 45], ['s', 40]]],
    'one of yours deleted since travels as the steady ride it rides');
  assert.deepEqual(env.d.x, [{ n: 'Sam’s hills', i: 'hard', st: [[0, 300, -2, 80, 90], [1, 1200, 2, 60, 70]], o: 'Big gear' }],
    'absolute knob levels as offsets from the usual level (8)');
  const json = JSON.stringify(env);
  for (const id of ['tp-sam1', 'my-sam-hills', 'my-sam-gone', 'get-started']) assert.ok(!json.includes(id), id);
  assert.deepEqual(Object.keys(env.d), ['n', 'w', 'x']);
  assert.deepEqual([...ENVELOPE_KEYS.p], ['lib', 'n', 'w', 'x']);
  const { link, env: back } = await viaLink(env);
  assert.ok(link.startsWith(APP));
  assert.deepEqual([back.kind, back.lib, back.lang], ['p', null, 'fr']);
  // the friend has a plan of that name and a bike workout of that name already
  const theirs = [{ id: 'tp-x', name: 'Sam’s spring plan', weeks: [[{ kind: 'easy', min: 20 }]] }];
  const custom = [{ ...HILLS, id: 'my-theirs' }];
  const got = sharedRidePlan(back, { rideplans: theirs, custom, now: 1765200000000, t, planUntitled: 'Untitled plan' });
  assert.equal(got.plan.id, 'tp-mix6i51c');
  assert.equal(got.plan.name, 'Sam’s spring plan 2');
  assert.equal(got.plan.from, null);
  assert.equal(got.bikes.length, 1);
  const b = got.bikes[0];
  assert.deepEqual([b.name, b.source, b.steps.map((s) => s.offset)], ['Sam’s hills 2', 'custom', [-2, 2]]);
  assert.ok(b.id.startsWith('my-') && b.id !== 'my-theirs');
  assert.deepEqual(got.plan.weeks, [
    [{ kind: 'easy', min: 20 }, { kind: 'library', id: 'pyramid' }, { kind: 'mine', id: b.id, min: workoutSec(b) / 60 }],
    [{ kind: 'mine', id: b.id, min: 25 }, { kind: 'steady', min: 45 }, { kind: 'steady', min: 40 }]]);
  assert.deepEqual(validateRidePlan(got.plan), got.plan);
  // no name: the receiver's word for it
  const nameless = ridePlanEnvelope({ ...PLAN, name: '' }, { bike });
  assert.equal(sharedRidePlan(readEnvelope(nameless), { now: 5, t, planUntitled: 'Untitled plan' }).plan.name, 'Untitled plan');
});

test('the guard and the reader: stray keys, odd rides and ids refused; a newer library workout needs a newer app', async () => {
  const env = ridePlanEnvelope(PLAN, { bike });
  const bad = (d) => refusal(() => assertPrivate({ ...env, d }));
  assert.equal(await bad({ ...env.d, who: 'Sam' }), 'invalid');
  assert.equal(await bad({ ...env.d, w: [[['e', 20, 'x']]] }), 'invalid', 'a ride is a pair');
  assert.equal(await bad({ ...env.d, w: [[{ kind: 'easy', min: 20 }]] }), 'invalid', 'no objects in the weeks');
  assert.equal(await bad({ ...env.d, w: [[]] }), 'invalid', 'no empty week');
  assert.equal(await bad({ ...env.d, w: [[['l', 'sw-sam-legs']]] }), 'invalid', 'never an id of yours');
  assert.equal(await bad({ ...env.d, x: [{ n: 'x', id: 'my-1', st: [[1, 60, 0, null, null]] }] }), 'invalid');
  assert.equal(await bad({ ...env.d, n: 7 }), 'invalid');
  assert.equal(await refusal(() => assertPrivate(env)), null);
  assert.equal(await refusal(() => readEnvelope({ ...env, d: { ...env.d, w: [[['l', 'not-yet-built']]] } })), 'version');
  assert.equal(await refusal(() => readEnvelope({ ...env, d: { n: 'x', w: [] } })), 'invalid');
  assert.equal(await refusal(() => readEnvelope({ ...env, d: { n: 'Sam\'s week' } })), 'version', 'any other body');
  const read1 = (d) => readEnvelope({ ...env, d });
  assert.equal(await refusal(() => sharedRidePlan(read1({ n: 'x', w: [[['z', 1]]] }), { now: 1 })), 'invalid');
  assert.equal(await refusal(() => sharedRidePlan(read1({ n: 'x', w: [[['x', 3]]] }), { now: 1 })), 'invalid');
  assert.equal(await refusal(() => sharedRidePlan(read1({ n: 'x', w: Array.from({ length: 13 }, () => [['e', 20]]) }),
    { now: 1 })), 'invalid', 'at most 12 weeks');
  assert.equal(await refusal(() => sharedRidePlan(read1({ n: 'x', w: [Array.from({ length: 8 }, () => ['e', 20])] }),
    { now: 1 })), 'invalid', 'at most 7 rides a week');
  // minutes are kept to 5–120 as the editor keeps them
  assert.deepEqual(sharedRidePlan(read1({ n: 'x', w: [[['e', 1], ['s', 500]]] }), { now: 1 }).plan.weeks,
    [[{ kind: 'easy', min: 5 }, { kind: 'steady', min: 120 }]]);
  // built-in plans travel by id as before
  const { env: gs } = await viaLink(planEnvelope('get-started', { appVersion: '3.3.1' }));
  assert.deepEqual([gs.kind, gs.lib], ['p', 'get-started']);
});

test('a finished plan of yours shares what you did with its link; the friend\'s page shows its weeks', async () => {
  const env = withDone(ridePlanEnvelope(PLAN, { bike }), { k: 'plan', t: '2026-12-08', pd: 5, pt: 6,
    wk: [[3, 3], [2, 3]] });
  const { env: back } = await viaLink(env);
  assert.deepEqual([back.kind, back.lib, back.done?.pd, back.done?.pt], ['p', null, 5, 6]);
  const share = read('js/ui/share.js');
  assert.match(share, /if \(env\.kind === 'p' && !env\.lib\) \{   \/\/ 3\.3\.1 a training plan of someone's own: its weeks/);
  assert.match(share, /if \(!env\.lib\) return ridePlanAddSheet\(ctx, env, note\);/);
  assert.match(share, /const env = await anyPlanEnvelope\(ctx, planId\);   \/\/ 3\.3\.1 a plan of yours too/);
  assert.equal(share.match(/await anyPlanEnvelope\(ctx, planId\)/g).length, 2, 'the plan link and the result link');
  assert.match(share, /openPlanSheet\(ctx, \{ planId: made\.plan\.id, view: 'overview' \}\);/);
  assert.match(share, /putRidePlan\(l\.rideplans \?\? \[\], made\.plan\)/);
  assert.match(share, /await ctx\.saveSettings\(\{ training: \{ custom: \[\.\.\.made\.bikes, \.\.\.custom\(\)\] \} \}\);/);
  assert.ok(WORKOUT_LIMITS.custom === 30);
  const plan = read('js/ui/training-plan.js');
  assert.match(plan, /\} else if \(view === 'overview' && planId && planById\(planId\)\) showOverview\(planId\);/);
  assert.match(plan, /h\('button', \{ class: 'icon-btn plan__more', type: 'button', 'aria-label': t\('wt\.menu'\),/);
  assert.equal(plan.match(/openShareMenu\(ctx, \{ title: planName\(p\.id\), kind: 'p', planId: p\.id \}\)/g).length, 2,
    'the ⋯ of a plan\'s overview and of the plan you follow');
  assert.match(plan, /h\('button', \{ class: 'btn btn--ghost', type: 'button', dataset: \{ fk: 'plan-done-share' \}/);
});

test('copy and release 3.3.1: tp.share.* in §9.56, FR and DE; §7.62 and D49 say how it travels; versions', () => {
  const ux = read('docs/UX_SPEC.md');
  const start = ux.indexOf('### 9.56 Your own training plans (3.3)');
  const deck = ux.slice(start, ux.indexOf('\n### ', start + 10));
  for (const k of ['tp.share.add', 'tp.share.added']) {
    assert.ok(deck.includes(`| \`${k}\` | ${EN[k]} |`), k);
    assert.equal(typeof FR[k], 'string', k);
    assert.equal(typeof DE[k], 'string', k);
  }
  assert.equal(FR['tp.share.added'], '« {name} » est dans tes plans d’entraînement.');
  assert.match(ux, /- \*\*Sharing \(3\.3\.1\)\.\*\* Links to the built-in plans work as before\./);
  assert.match(read('docs/ARCHITECTURE.md'), /3\.3\.1:\n {2}a plan of yours travels as share kind 'p' without `lib`/);
  assert.deepEqual(RELEASES.find((r) => r.v === '3.3.1'), { v: '3.3.1', day: '2026-12-08', lines: 1 });
  for (const d of [EN, FR, DE]) assert.equal(typeof d['rel.r331.1'], 'string');
  // 3.3.2: a finished plan's weeks in French — "1 sortie sur 2", "0 sortie sur 2", "2 sorties sur 3"
  assert.deepEqual(RELEASES[0], { v: '3.3.2', day: '2026-12-08', lines: 1 });
  for (const d of [EN, FR, DE]) assert.equal(typeof d['rel.r332.1'], 'string');
  assert.match(read('js/app.js'), /export const APP_VERSION = '3\.3\.2';/);
  assert.match(read('sw.js'), /const VERSION = '3\.3\.2';/);
  assert.deepEqual([FR['done.weekRides'], FR['done.weekRides.one']], ['{n} sorties sur {total}', '{n} sortie sur {total}']);
  assert.deepEqual([EN['done.weekRides'], EN['done.weekRides.one']], ['{n} of {total} rides', '1 of {total} rides']);
  for (const f of ['js/ui/share.js', 'js/ui/training-plan.js']) assert.doesNotMatch(read(f), /done\.weekRides',\s*\{ done:/, f);
});

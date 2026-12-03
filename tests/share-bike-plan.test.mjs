// 2.3.4: sharing bike workouts and training plans, and links kept across an update. The rider's own link from the
// laptop bug decodes and reads on this version; a bike workout (built-in, and yours with absolute knob levels sent as
// offsets) and a plan go through real links and come back as new items (a new id, a unique name, never replacing one,
// the 30-workout cap); nothing private travels; a plan with a body (yours, or 2.4's My week) asks for a newer
// Momentum; and the path that failed on the laptop — an app that can't read a link — keeps it for the next version
// instead of dropping it (keepForUpdate / keptShare, and the wiring in share.js and app.js). Fixtures use "Sam".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodeShare, encodeShare, shareInHash, shareLink, ShareError } from '../js/core/share-code.js';
import { addSharedBikeWorkout, assertPrivate, bikeEnvelope, planEnvelope, readEnvelope, sharedBikeWorkout }
  from '../js/core/share-model.js';
import { SHARE_KEY, keepForUpdate, keptShare } from '../js/core/share-handoff.js';
import { WORKOUT_LIMITS, libraryWorkout, validateWorkout } from '../js/core/workouts.js';
import { PLAN_IDS } from '../js/core/plans.js';
import { t } from '../js/ui/strings.js';

const APP = 'https://example.test/momentum-bike/';
const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const viaLink = async (env) => {
  const link = shareLink(await encodeShare(env), APP);
  const found = shareInHash(new URL(link).hash);
  return { link, env: readEnvelope(await decodeShare(found.code)) };
};
const refusal = async (fn) => {
  try {
    await fn();
  } catch (err) {
    assert.ok(err instanceof ShareError);
    return err.reason;
  }
  return null;
};

test('the rider\'s link from the laptop bug reads on this version: the 7-minute circuit', async () => {
  const link = 'https://didierduval.github.io/momentum-bike/#/add?z=eJwFwTEOgCAQRcG7vHolUQqTfxuNFEQWC1ELwt2d6TjCL0-1PY7xotk4ER_GhlhCDBGjIFLFOFCn5B1xt2n1XBnjB9DxE7k&v=1';
  const found = shareInHash(new URL(link).hash);
  const raw = await decodeShare(found.code);
  assert.deepEqual(raw, { m: 'momentum', v: 1, k: 'w', a: '2.3.3', l: 'en', d: { lib: 'st-7min' } });
  assert.equal(readEnvelope(raw).lib, 'st-7min');
});

const SAMS = Object.freeze({ id: 'my-sam1', name: 'Sam\'s hills', note: 'Seated climbs', intensity: 'hard',
  source: 'custom', steps: [
    { kind: 'warmup', sec: 300, level: 6, offset: null, cadence: [80, 90] },
    { kind: 'work', sec: 120, level: 12, offset: null, cadence: [60, 70] },
    { kind: 'rest', sec: 60, level: null, offset: -2, cadence: null },
    { kind: 'cooldown', sec: 240, level: null, offset: null, cadence: null },
  ] });

test('a bike workout of yours: levels travel as offsets from your usual level; it comes back new, never replacing one', async () => {
  const env = bikeEnvelope(SAMS, { appVersion: '2.3.4', lang: 'en', base: 8 });
  assert.deepEqual(env.d.st, [[0, 300, -2, 80, 90], [1, 120, 4, 60, 70], [2, 60, -2, null, null], [3, 240, null, null, null]]);
  assert.ok(!JSON.stringify(env).includes('my-sam1'), 'no id of yours');
  const { link, env: back } = await viaLink(env);
  assert.ok(link.startsWith(`${APP}#/add?z=`) && link.endsWith('&v=1'));
  const mine = [{ ...SAMS }];
  const w = sharedBikeWorkout(back, { custom: mine, now: Date.UTC(2026, 11, 3), t });
  assert.notEqual(w.id, SAMS.id);
  assert.equal(w.name, 'Sam\'s hills 2', 'a unique name');
  assert.equal(w.source, 'custom');
  assert.deepEqual(w.steps.map((s) => [s.kind, s.offset, s.level, s.cadence]),
    [['warmup', -2, null, [80, 90]], ['work', 4, null, [60, 70]], ['rest', -2, null, null], ['cooldown', null, null, null]]);
  assert.ok(validateWorkout(w));
  const r = addSharedBikeWorkout(mine, w);
  assert.equal(r.added, true);
  assert.equal(r.list[0], w);
  assert.equal(r.list[1].id, SAMS.id, 'yours is still there');
  const full = Array.from({ length: WORKOUT_LIMITS.custom }, (_, i) => ({ ...SAMS, id: `my-x${i}` }));
  assert.equal(addSharedBikeWorkout(full, w).added, false, 'the 30 cap');
});

test('a built-in bike workout travels by id and comes back in the reader\'s words', async () => {
  const pyramid = libraryWorkout('pyramid', t);
  const env = bikeEnvelope(pyramid, { appVersion: '2.3.4' });
  assert.deepEqual(env.d, { lib: 'pyramid' });
  const { env: back } = await viaLink(env);
  const w = sharedBikeWorkout(back, { custom: [], now: 1, t });
  assert.equal(w.name, pyramid.name);
  assert.deepEqual(w.steps, pyramid.steps);
  assert.equal(await refusal(() => readEnvelope({ ...env, d: { lib: 'not-yet-built' } })), 'version');
  assert.equal(await refusal(() => readEnvelope({ ...env, d: { st: [] } })), 'invalid');
  assert.equal(await refusal(() => assertPrivate({ ...env, d: { lib: 'pyramid', id: 'my-sam1' } })), 'invalid');
});

test('a plan travels by id; a plan with a body (yours, or 2.4\'s My week) needs a newer Momentum', async () => {
  for (const id of PLAN_IDS) {
    const { env: back } = await viaLink(planEnvelope(id, { appVersion: '2.3.4', lang: 'fr' }));
    assert.deepEqual([back.kind, back.lib], ['p', id]);
  }
  const env = planEnvelope('get-started');
  assert.equal(await refusal(() => readEnvelope({ ...env, d: { lib: 'my-week' } })), 'version');
  assert.equal(await refusal(() => readEnvelope({ ...env, d: { n: 'Sam\'s week' } })), 'version');
  assert.equal(await refusal(() => assertPrivate({ ...env, d: { lib: 'get-started', who: 'Sam' } })), 'invalid');
  assert.equal(await refusal(() => planEnvelope('nope')), 'invalid');
  assert.equal(await refusal(() => readEnvelope({ ...env, k: 'z' })), 'kind', "a newer app's kind");
  assert.equal(await refusal(() => readEnvelope({ ...env, k: 's' })), 'invalid', '2.4.4 sessions: read, this body is no session');
});

test('the path that failed: a link this version can\'t read waits for the next version instead of being dropped', () => {
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  const now = Date.UTC(2026, 11, 3, 12);
  assert.equal(keepForUpdate(storage, { code: 'eJwFwTEOgCAQ', v: 1 }, { appVersion: '2.3.4', now }), true);
  assert.equal(keptShare(storage, { appVersion: '2.3.4', now }), null, 'not again in the version that refused it');
  assert.deepEqual(keptShare(storage, { appVersion: '2.4.0', now: now + 60_000 }), { code: 'eJwFwTEOgCAQ', v: 1 });
  assert.equal(keptShare(storage, { appVersion: '2.4.0', now: now + 8 * 86_400_000 }), null, 'dropped after 7 days');
  store.set(SHARE_KEY, JSON.stringify({ code: 'eJwFwTEOgCAQ', v: 1, at: now }));
  assert.deepEqual(keptShare(storage, { appVersion: '2.3.4', now }), { code: 'eJwFwTEOgCAQ', v: 1 }, 'a plain link opens');
  assert.equal(keepForUpdate({ setItem() { throw new Error('private'); } }, { code: 'x' }, { appVersion: '1', now }), false);
  const share = read('js/ui/share.js');
  assert.match(share, /if \(key === 'share\.err\.newer'\) return newerRefusal\(ctx, \{ code, v \}\);/);
  assert.match(share, /keepForUpdate\(storage, share, \{ appVersion: ctx\?\.version/);
  assert.match(read('js/app.js'), /return keptShare\(storage, \{ appVersion: APP_VERSION, now: Date\.now\(\) \}\);/);
});

test('the entry points: a bike workout\'s ⋯ and a plan\'s ⋯ (Share · QR code); a shared plan opens its overview', () => {
  const picker = read('js/ui/workout-picker.js');
  assert.match(picker, /openShareMenu\(ctx, \{ title: w\.name, kind: 'b', workout: w \}\)/);
  assert.match(picker, /row\(`\$\{kind\}-share`, 'share', 'share\.action', false\)/);
  const plan = read('js/ui/training-plan.js');
  assert.match(plan, /openShareMenu\(ctx, \{ title: planName\(p\.id\), kind: 'p', planId: p\.id \}\)/);
  assert.match(plan, /else if \(planId && planById\(planId\)\) showOverview\(planId\);/);
  const share = read('js/ui/share.js');
  assert.match(share, /if \(env\.kind === 'b'\) return bikeAddSheet\(ctx, env, note\);/);
  assert.match(share, /if \(env\.kind === 'p'\) return planAddSheet\(ctx, env, note\);/);
});

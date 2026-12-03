// 2.10.2 sharing: Share Momentum in a language (helloLink, helloInHash, helloAction — a phone without a language takes
// the link's, one that chose another is only asked) and Share what you did (doneRows / doneLine never carry a weight,
// heart rate only when ticked; withoutWeights takes every kg out of a link; the result picture's words). Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { APP_LANGS, decodeShare, encodeShare, helloAction, helloInHash, helloLink } from '../js/core/share-code.js';
import { readEnvelope, withoutWeights, workoutEnvelope } from '../js/core/share-model.js';
import { doneLine, doneRows } from '../js/ui/views/strength-detail.js';
import { resultPictureModel } from '../js/ui/share-picture-layout.js';
import { PAGE_LISTS } from '../js/ui/views/settings.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';

const APP = 'https://example.test/momentum/';

// ---- 6. Share Momentum in a language ------------------------------------------------------------------------------

test('helloLink / helloInHash: the app address with #/hi?l=fr, read back; anything else is no link', () => {
  assert.deepEqual(APP_LANGS, ['en', 'fr', 'de']);
  assert.equal(helloLink('fr', APP), `${APP}#/hi?l=fr`);
  assert.equal(helloLink('xx', `${APP}#/ride`), `${APP}#/hi?l=en`, 'an unknown language: English; no old hash');
  for (const l of APP_LANGS) assert.equal(helloInHash(new URL(helloLink(l, APP)).hash), l);
  assert.equal(helloInHash('#/hi?x=1&l=de'), 'de');
  assert.equal(helloInHash('#/hi?l=it'), null);
  assert.equal(helloInHash('#/add?z=abc&v=1'), null);
  assert.equal(helloInHash('#/hi'), null);
  assert.equal(helloInHash(null), null);
});

test('helloAction: set on a phone that never chose; only an offer on one that chose another; nothing for the same', () => {
  assert.equal(helloAction('fr', { setting: 'auto', current: 'en' }), 'set');
  assert.equal(helloAction('fr', { setting: 'auto', current: 'fr' }), 'set', 'phone language in French: kept as French');
  assert.equal(helloAction('fr', { setting: 'de', current: 'de' }), 'offer', 'never switched by itself');
  assert.equal(helloAction('fr', { setting: 'en', current: 'en' }), 'offer');
  assert.equal(helloAction('de', { setting: 'de', current: 'de' }), null);
  assert.equal(helloAction(null, { setting: 'auto' }), null);
  assert.equal(helloAction('it', { setting: 'auto' }), null);
});

test('Share Momentum: its row in Help & about; the invitation in each language, the same in every dictionary', () => {
  assert.ok(PAGE_LISTS.about[0][1].includes('shareApp'));
  for (const l of APP_LANGS) {
    const k = `hello.msg.${l}`;
    assert.equal(typeof EN[k], 'string');
    assert.equal(FR[k], EN[k], `${k} goes out in the friend's language, whatever the sender's`);
    assert.equal(DE[k], EN[k]);
  }
  assert.match(EN['hello.msg.fr'], /^Essaie Momentum/);
  assert.match(EN['hello.msg.de'], /^Probier Momentum/);
});

// ---- 7. Share what you did ----------------------------------------------------------------------------------------

const WORKOUT = {
  id: 'sw-sam2', name: 'Sam arms', note: '', lang: 'en', source: 'custom', intensity: 'steady', exercises: [],
  blocks: [{ kind: 'main', format: 'sets', rounds: 1, roundRestSec: 0, items: [
    { ex: 'push-up', mode: 'reps', reps: 12, sec: null, sets: 3, restSec: 60, load: null, perSide: false },
    { ex: 'bicep-curl', mode: 'reps', reps: 10, sec: null, sets: 2, restSec: 60, load: { kg: 8, pair: true },
      perSide: false },
    { ex: 'plank', mode: 'time', reps: null, sec: 30, sets: 1, restSec: 0, load: null, perSide: false },
  ] }],
};
const set = (ex, over) => ({ ex, status: 'done', mode: 'reps', reps: 12, sec: null, ...over });
const RECORD = {
  id: 'w1', kind: 'strength', startedAt: Date.UTC(2026, 11, 3, 17), endedAt: Date.UTC(2026, 11, 3, 17, 20),
  summary: { movingSec: 1200, reps: 56, sets: 6, avgHr: 128 },
  strength: { workout: WORKOUT, sets: [
    set('push-up'), set('push-up'), set('push-up', { reps: 10 }),
    set('bicep-curl', { reps: 10, kg: 8, pair: true }), set('bicep-curl', { reps: 10, kg: 8, pair: true }),
    set('plank', { mode: 'time', reps: null, sec: 30 }),
    set('squat', { status: 'skipped', reps: null }),
  ] },
};

test('doneRows: each exercise done, its sets, never a load; one skipped altogether is left out', () => {
  const rows = doneRows(RECORD);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows.map((r) => r.line), ['12 · 12 · 10 reps', '10 · 10 reps', '0:30']);
  assert.ok(rows.every((r) => !/kg|lb/.test(r.line)), 'no weight goes out');
});

test('doneLine: time · exercises · reps; the heart rate only when ticked', () => {
  assert.equal(doneLine(RECORD), '20:00 · 3 exercises · 56 reps');
  assert.equal(doneLine(RECORD, { hr: true }), '20:00 · 3 exercises · 56 reps · avg 128 bpm');
  assert.equal(doneLine({ ...RECORD, summary: { ...RECORD.summary, avgHr: null } }, { hr: true }),
    '20:00 · 3 exercises · 56 reps', 'no heart rate to add');
});

test('withoutWeights: the link adds the same workout, without any kg', async () => {
  const env = workoutEnvelope(WORKOUT, { appVersion: '2.10.2' });
  assert.match(JSON.stringify(env), /"kg":8/);
  const clean = withoutWeights(env);
  assert.doesNotMatch(JSON.stringify(clean), /"kg"|"pr"/);
  assert.match(JSON.stringify(env), /"kg":8/, 'the envelope given is not changed');
  const back = readEnvelope(await decodeShare(await encodeShare(clean)));
  assert.equal(back.d.n, 'Sam arms');
  assert.equal(back.d.b[0].x.length, 3, 'every exercise is still there');
});

test('the result picture: "Done · day", the name, the line, a row per exercise', () => {
  const m = resultPictureModel({ name: 'Sam arms', day: 'Thu 3 Dec', line: doneLine(RECORD), rows: doneRows(RECORD) });
  assert.equal(m.overline, 'Done · Thu 3 Dec');
  assert.equal(m.name, 'Sam arms');
  assert.equal(m.rows.length, 3);
  assert.deepEqual(m.rows[0], { lead: null, main: m.rows[0].main, sub: '12 · 12 · 10 reps', value: null, you: false });
  assert.equal(m.fileName, 'momentum-done-sam-arms.png');
  assert.equal(resultPictureModel({ name: 'Ramp', day: '', line: '', rows: [], file: 'plan' }).overline, 'Done');
});

test('2.10.2 strings exist in English, French and German', () => {
  const keys = Object.keys(EN).filter((k) => /^(hello\.|done\.|set\.app\.share\.|rel\.r2102\.)/.test(k));
  assert.ok(keys.length >= 25);
  for (const k of keys) {
    assert.equal(typeof FR[k], 'string', `fr ${k}`);
    assert.equal(typeof DE[k], 'string', `de ${k}`);
  }
});

// ---- 2.10.3: a ride that followed a workout ------------------------------------------------------------------------

test('2.10.3 a ride\'s result: only a ride with a workout or a session to add; its heart rate only when ticked', async () => {
  const { canShareRideResult } = await import('../js/ui/views/detail.js');
  const { pictureStats } = await import('../js/ui/ride-picture-layout.js');
  const { LIBRARY_IDS, libraryWorkout, resolveWorkout } = await import('../js/core/workouts.js');
  const { bikeEnvelope } = await import('../js/core/share-model.js');
  const lib = libraryWorkout('endurance-45', (k) => k) ?? libraryWorkout(LIBRARY_IDS[0], (k) => k);
  assert.ok(lib, 'a built-in bike workout');
  const ride = { id: 'r1', startedAt: 1, goal: { type: 'workout', value: 3600, zone: null,
    workout: resolveWorkout(lib, { base: 8, levels: 16 }) },
  summary: { movingSec: 600, distanceM: 4000, avgPower: 120, avgHr: 130, kcal: 80, hrSec: 600, hrCoverage: 1 } };
  assert.equal(canShareRideResult(ride, null), true);
  assert.equal(canShareRideResult({ ...ride, goal: { type: 'free' } }, null), false, 'a free ride: the picture alone');
  assert.equal(canShareRideResult({ id: 'r2', goal: null, combo: { id: 'run-1', sid: 'cm-a' } }, { combos: [{ id: 'cm-a' }] }), true);
  assert.equal(canShareRideResult({ id: 'r3', goal: null, combo: { id: 'run-1', sid: 'cm-gone' } }, { combos: [] }), false);
  assert.equal(canShareRideResult(null, null), false);
  const env = bikeEnvelope(ride.goal.workout, { appVersion: '2.10.3', base: 8 });
  assert.deepEqual(env.d, { lib: lib.id }, 'a built-in the ride followed travels by id');
  const keys = (hr) => pictureStats(ride, 'metric', { hr }).map((s) => s.key);
  assert.equal(keys(false).includes('avgHr'), false);
  assert.deepEqual(keys(true), pictureStats(ride, 'metric').map((s) => s.key), 'the plain ride picture is unchanged');
});

// ---- 2.10.4: a result link opens read only ------------------------------------------------------------------------

test('2.10.4 what was done: checked, cleaned, never an id of yours; read back from a link', async () => {
  const { validateDone, withDone, doneDay, readEnvelope: read, bikeEnvelope } = await import('../js/core/share-model.js');
  const { doneResult } = await import('../js/ui/views/strength-detail.js');
  assert.equal(validateDone(null), null);
  assert.equal(validateDone({ k: 'ride', t: 'yesterday', ms: 60 }), null, 'a day as 2026-12-03');
  assert.equal(validateDone({ k: 'ride', t: '2026-12-03' }), null, 'a moving time');
  assert.deepEqual(validateDone({ k: 'ride', t: '2026-12-03', ms: 600.4, dm: 4000, w: 120, kc: 80, hr: 500, kg: 75 }),
    { k: 'ride', t: '2026-12-03', ms: 600, dm: 4000, w: 120, kc: 80 }, 'a bad heart rate and any weight dropped');
  assert.deepEqual(validateDone({ k: 'plan', t: '2026-12-03', pd: 11, pt: 12, wk: [[3, 3], [9, 2], 'x'] }),
    { k: 'plan', t: '2026-12-03', pd: 11, pt: 12, wk: [[3, 3]] });
  assert.equal(doneDay(new Date(2026, 11, 3, 23, 30).getTime()), '2026-12-03', 'the local day');

  const x = doneResult(RECORD, { day: doneDay });
  assert.equal(x.k, 'str');
  assert.equal(x.hr, undefined, 'no heart rate unless ticked');
  assert.equal(doneResult(RECORD, { hr: true, day: doneDay }).hr, 128);
  assert.deepEqual(x.ex, [['push-up', 'r', [12, 12, 10]], ['bicep-curl', 'r', [10, 10]], ['plank', 't', [30]]]);
  assert.doesNotMatch(JSON.stringify(x), /kg|"8"/, 'no weight');

  const env = withDone(withoutWeights(workoutEnvelope(WORKOUT, { appVersion: '2.10.4' })), x);
  const back = read(await decodeShare(await encodeShare(env)));
  assert.equal(back.kind, 'w');
  assert.deepEqual(back.done, validateDone(x));
  assert.equal(read(await decodeShare(await encodeShare(workoutEnvelope(WORKOUT)))).done, undefined, 'a plain link: none');
  assert.throws(() => withDone(env, { ...x, ex: [['cx-abc123', 'r', [1]]] }), /invalid/, 'an id of yours never goes out');
  const ride = withDone(bikeEnvelope({ id: 'endurance-45', source: 'library' }), { k: 'ride', t: '2026-12-03', ms: 2700 });
  assert.equal(read(await decodeShare(await encodeShare(ride))).done.ms, 2700);
});

test('2.10.4 the friend\'s view: in their words and units, read only', async () => {
  const { doneView } = await import('../js/ui/share.js');
  const { doneDay } = await import('../js/core/share-model.js');
  const { doneResult } = await import('../js/ui/views/strength-detail.js');
  const str = doneView({ kind: 'w', lib: null, d: { n: 'Sam arms' }, done: doneResult(RECORD, { day: doneDay }) });
  assert.equal(str.name, 'Sam arms');
  assert.equal(str.line, '20:00 · 3 exercises · 56 reps');
  assert.deepEqual(str.rows.map((r) => r.line), ['12 · 12 · 10 reps', '10 · 10 reps', '0:30']);
  const ride = doneView({ kind: 'b', lib: null, d: { n: 'Endurance 60' },
    done: { k: 'ride', t: '2026-12-03', ms: 3600, dm: 25000, w: 150, kc: 520, hr: 131 } }, { units: 'imperial' });
  assert.equal(ride.line, '1:00:00 · 15.53 mi · 150 W · 520 kcal · avg 131 bpm');
  assert.equal(ride.rows.length, 0);
  const plan = doneView({ kind: 'p', lib: 'x', d: {}, done: { k: 'plan', t: '2026-12-03', pd: 5, pt: 6, wk: [[3, 3], [2, 3]] } },
    { nameOf: () => 'Ramp' });
  assert.equal(plan.name, 'Ramp');
  assert.equal(plan.line, '5 of 6 rides');
  assert.deepEqual(plan.rows, [{ name: 'Week 1', line: '3 of 3 rides' }, { name: 'Week 2', line: '2 of 3 rides' }]);
});

test('2.10.5 the page matches what was done to each exercise by its id', async () => {
  const { doneView } = await import('../js/ui/share.js');
  const { doneDay } = await import('../js/core/share-model.js');
  const { doneResult } = await import('../js/ui/views/strength-detail.js');
  const v = doneView({ kind: 'w', lib: null, d: { n: 'Sam arms' }, done: doneResult(RECORD, { day: doneDay }) });
  assert.deepEqual(v.rows.map((r) => r.e), ['push-up', 'bicep-curl', 'plank']);
  assert.equal(EN['done.view.did'], 'Done: {sets}');
});

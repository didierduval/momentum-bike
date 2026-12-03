// 2.3 Share a workout (PLAN §1.4 F1, §7): the codec's round trips and caps, an envelope with nothing private in it,
// and adding a shared workout without ever overwriting one.

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SHARE_CAPS, ShareError, decodeShare, encodeShare, findShareCodes, shareInHash, shareLink,
} from '../js/core/share-code.js';
import {
  addSharedWorkout, assertPrivate, readEnvelope, sharedWorkout, workoutEnvelope,
} from '../js/core/share-model.js';
import { STRENGTH_LIBRARY } from '../js/core/strength-library.js';
import { validateStrengthWorkout } from '../js/core/strength.js';
import { validateOwnExercise } from '../js/core/exercises.js';

const NOW = Date.UTC(2026, 11, 3, 9, 0, 0);
const APP = 'https://didierduval.github.io/momentum-bike/';

/** One of Sam's own workouts: a catalogue exercise with a band, an own exercise, a timed one with dumbbells. */
const SAMS = validateStrengthWorkout({
  id: 'sw-mabc123', name: 'Sam legs', note: 'Slow on the way down.', lang: 'en', source: 'custom', intensity: 'hard',
  blocks: [{ kind: 'main', format: 'circuit', rounds: 3, roundRestSec: 60, items: [
    { ex: 'push-up', mode: 'reps', reps: 12, sec: null, sets: 1, restSec: 30, load: null, perSide: false },
    { ex: 'cx-towel1', mode: 'reps', reps: 10, sec: null, sets: 1, restSec: 30, load: { band: 'b2', bandLevel: 2 },
      perSide: true },
    { ex: 'goblet-squat', mode: 'time', reps: null, sec: 40, sets: 1, restSec: 45, load: { kg: 12, pair: false },
      perSide: false },
  ] }],
  exercises: [{ id: 'cx-towel1', name: 'Towel row', lang: 'en', equip: 'band', props: ['door'], area: ['back'],
    pattern: 'pull', mode: 'reps', perSide: true, load: 'band', dose: { sets: 3, reps: 10, sec: null, restSec: 60 },
    fig: 'banded-row', tips: ['Elbows close', '', ''], note: '' }],
});
const EQUIP = { bands: [{ id: 'b2', level: 4, colour: 'red', label: 'Red' }], minibands: [] };

test('the fixture is a valid workout', () => {
  assert.ok(SAMS, 'validates');
  assert.equal(SAMS.exercises.length, 1);
});

test('codec: an envelope round-trips through a link and back', async () => {
  const env = workoutEnvelope(SAMS, { appVersion: '2.3.0', lang: 'en', equipment: EQUIP });
  const code = await encodeShare(env);
  assert.match(code, /^[A-Za-z0-9_-]+$/);
  const link = shareLink(code, `${APP}?x=1#/workouts`);
  assert.equal(link, `${APP}#/add?z=${code}&v=1`);
  assert.match(link, /\d$/, 'a link ends in a digit');
  assert.deepEqual(await decodeShare(code), env);
  const found = findShareCodes(`Try this one! ${link}\nSam`);
  assert.deepEqual(found, [{ code, v: 1 }]);
  assert.deepEqual(shareInHash(`#/add?z=${code}&v=1`), { code, v: 1 });
  assert.equal(shareInHash('#/workouts'), null);
  assert.ok(link.length < 1000, `a short link (${link.length})`);
});

test('codec: every built-in workout fits in a short link', async () => {
  for (const w of STRENGTH_LIBRARY) {
    const code = await encodeShare(workoutEnvelope(w, { appVersion: '2.3.0', lang: 'fr' }));
    assert.ok(code.length < 120, `${w.id}: ${code.length}`);
  }
});

test('codec caps: long codes, bad characters, damage, a zip bomb, long pasted text — ShareError only', async () => {
  const reason = async (code) => {
    try {
      await decodeShare(code);
      return 'decoded';
    } catch (err) {
      assert.ok(err instanceof ShareError, `${String(code).slice(0, 20)}: a ShareError, not ${err?.name}`);
      return err.reason;
    }
  };
  assert.equal(await reason('A'.repeat(SHARE_CAPS.code + 1)), 'size');
  assert.equal(await reason('abc'), 'size');
  assert.equal(await reason('abc+def/ghi='), 'chars');
  assert.equal(await reason(42), 'chars');
  assert.equal(await reason('AAAAAAAAAAAAAAAA'), 'zip');
  // a bomb: 4 MiB of spaces deflates to a few KB, and the reader stops at 64 KiB
  const bomb = new Blob([new Uint8Array(4 * 1024 * 1024).fill(32)]).stream().pipeThrough(new CompressionStream('deflate'));
  const bytes = new Uint8Array(await new Response(bomb).arrayBuffer());
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  const bombCode = btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  assert.ok(bombCode.length <= SHARE_CAPS.code, `the bomb is a short code (${bombCode.length})`);
  assert.equal(await reason(bombCode), 'size');
  // damaged: cut short, and one character changed (Adler-32 refuses it)
  const good = await encodeShare(workoutEnvelope(SAMS, { equipment: EQUIP }));
  assert.equal(await reason(good.slice(0, -6)), 'zip');
  const flipped = good.slice(0, 20) + (good[20] === 'A' ? 'B' : 'A') + good.slice(21);
  assert.notEqual(await reason(flipped), 'decoded');
  // not JSON, not UTF-8
  const raw = async (u8) => {
    const s = new Blob([u8]).stream().pipeThrough(new CompressionStream('deflate'));
    const b = new Uint8Array(await new Response(s).arrayBuffer());
    let x = '';
    for (const c of b) x += String.fromCharCode(c);
    return btoa(x).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  };
  assert.equal(await reason(await raw(new TextEncoder().encode('not json {'))), 'json');
  assert.equal(await reason(await raw(new Uint8Array([0xff, 0xfe, 0xfd, 0x22]))), 'utf8');
  // __proto__ never lands
  const proto = await decodeShare(await raw(new TextEncoder().encode('{"__proto__":{"x":1},"m":"momentum"}')));
  assert.equal(Object.getPrototypeOf(proto), Object.prototype);
  assert.equal(proto.x, undefined);
  // pasted text
  assert.throws(() => findShareCodes('x'.repeat(SHARE_CAPS.paste + 1)), ShareError);
  assert.deepEqual(findShareCodes('no link here'), []);
  // a fuzz: random strings never throw anything but a ShareError
  let seed = 7;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_+/=. ';
  for (let i = 0; i < 300; i += 1) {
    const len = Math.floor(rnd() * 200);
    let s = '';
    for (let j = 0; j < len; j += 1) s += alphabet[Math.floor(rnd() * alphabet.length)];
    const r = await reason(i % 3 ? s : good.slice(0, 10 + (i % 50)) + s);
    assert.ok(r === 'decoded' || typeof r === 'string');
  }
});

test('envelope: only the workout and its own exercises — no id, profile, equipment or history', () => {
  const env = workoutEnvelope(SAMS, { appVersion: '2.3.0', lang: 'en', equipment: EQUIP });
  const json = JSON.stringify(env);
  assert.doesNotMatch(json, /sw-|cx-|mabc123|towel1/, 'no id of the sender');
  for (const word of ['weight', 'ftp', 'age', 'hr', 'device', 'records', 'history', 'equipment', 'settings', 'profile',
    'bands', 'Red', 'red']) {
    assert.ok(!json.includes(`"${word}"`), `no ${word}`);
  }
  assert.deepEqual(Object.keys(env), ['m', 'v', 'k', 'a', 'l', 'd']);
  assert.equal(env.d.n, 'Sam legs');
  assert.equal(env.d.b[0].x[1].e, '#0', 'an own exercise by its place');
  assert.equal(env.d.b[0].x[1].bl, 4, 'a band as its level on the sender\'s phone');
  assert.equal(env.d.b[0].x[2].kg, 12);
  assert.equal(env.d.c[0].n, 'Towel row');
  // a built-in travels by id only
  const lib = STRENGTH_LIBRARY[0];
  assert.deepEqual(workoutEnvelope(lib, { appVersion: '2.3.0', lang: 'de' }).d, { lib: lib.id });
  // the guard refuses a stray key or an id
  assert.throws(() => assertPrivate({ ...env, by: 'Sam' }), ShareError);
  assert.throws(() => assertPrivate({ ...env, d: { ...env.d, n: 'sw-abc' } }), ShareError);
});

test('reading: refusals by reason', () => {
  const r = (raw) => {
    try {
      readEnvelope(raw);
      return 'ok';
    } catch (err) {
      assert.ok(err instanceof ShareError);
      return err.reason;
    }
  };
  assert.equal(r(null), 'app');
  assert.equal(r({ m: 'other', v: 1, k: 'w', d: {} }), 'app');
  assert.equal(r({ m: 'momentum', v: 2, k: 'w', d: {} }), 'version');
  assert.equal(r({ m: 'momentum', v: 1, k: 's', d: {} }), 'kind');
  assert.equal(r({ m: 'momentum', v: 1, k: 'w', d: { lib: 'st-from-the-future' } }), 'version');
  assert.equal(r({ m: 'momentum', v: 1, k: 'w', d: { n: 'x', b: [] } }), 'invalid');
  assert.equal(r({ m: 'momentum', v: 1, k: 'w', d: { lib: STRENGTH_LIBRARY[0].id } }), 'ok');
});

test('adding: a new id and a unique name every time — never an overwrite', async () => {
  const env = readEnvelope(await decodeShare(await encodeShare(workoutEnvelope(SAMS, { equipment: EQUIP }))));
  const library = { workouts: [], exercises: [] };
  const first = sharedWorkout(env, { library, now: NOW, lang: 'fr' });
  assert.equal(first.source, 'shared');
  assert.equal(first.name, 'Sam legs');
  assert.notEqual(first.id, SAMS.id);
  assert.equal(first.exercises.length, 1);
  assert.match(first.exercises[0].id, /^cx-/);
  assert.notEqual(first.exercises[0].id, 'cx-towel1');
  assert.equal(first.blocks[0].items[1].ex, first.exercises[0].id);
  assert.deepEqual(first.blocks[0].items[1].load, { bandLevel: 4 });
  library.workouts = addSharedWorkout(library.workouts, first).list;
  const second = sharedWorkout(env, { library, now: NOW, lang: 'fr' });
  assert.notEqual(second.id, first.id, 'a new id');
  assert.equal(second.name, 'Sam legs 2', 'a copy, by name');
  const r = addSharedWorkout(library.workouts, second);
  assert.equal(r.added, true);
  assert.equal(r.list.length, 2);
  assert.deepEqual(r.list[1], first, 'the first one untouched');
  // a full list stays as it is
  const full = Array.from({ length: 50 }, (_, i) => ({ ...first, id: `sw-x${i}` }));
  assert.equal(addSharedWorkout(full, second).added, false);
  // a built-in: a copy of its own, named in the receiver's language
  const libEnv = readEnvelope({ m: 'momentum', v: 1, k: 'w', l: 'en', d: { lib: STRENGTH_LIBRARY[0].id } });
  const copy = sharedWorkout(libEnv, { library, now: NOW, lang: 'de', nameOf: () => 'Rumpf 10', noteOf: () => 'Notiz' });
  assert.equal(copy.name, 'Rumpf 10');
  assert.equal(copy.note, 'Notiz');
  assert.equal(copy.lang, 'de');
  assert.equal(copy.source, 'shared');
  assert.match(copy.id, /^sw-/);
});

test('adding: an exercise this app does not know falls back like validateOwnExercise', () => {
  const env = readEnvelope({ m: 'momentum', v: 1, k: 'w', l: 'en', d: { n: 'Later', b: [{ k: 'main', f: 'circuit',
    x: [{ e: 'moon-walk', m: 't', s: 30 }, { e: '#0', m: 'r', n: 8 }, { e: 'push-up', m: 'r', n: 10 }] }],
  c: [{ n: 'Odd move', q: 'rocket', m: 'r', pt: 'fly', fg: 'no-such-figure' }] } });
  const w = sharedWorkout(env, { library: null, now: NOW });
  const [a, b, c] = w.blocks[0].items;
  const own = (id) => w.exercises.find((x) => x.id === id);
  assert.equal(own(a.ex).name, 'Moon walk');
  assert.equal(own(a.ex).fig, validateOwnExercise({ id: 'cx-a', name: 'x' }).fig, 'the same figure fallback');
  assert.equal(own(a.ex).mode, 'time');
  assert.equal(own(b.ex).name, 'Odd move');
  assert.equal(own(b.ex).equip, 'none');
  assert.equal(c.ex, 'push-up');
});

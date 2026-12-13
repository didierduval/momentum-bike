// A filmed movement in the rider's data (4.4, ARCHITECTURE §10 D67): what an own exercise keeps of it, the copies in
// workouts and past sessions, the figure every page draws, the pace the player runs at, links (also a tampered one and
// one that gets too long), the backup's text, and a second device whose app does not know movements yet.
// No film and nobody's measurements in here: the movements come from the app's own catalogue figures (dev/film-mock.js).
// Run: node --test tests/film-data.test.mjs
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { asItIsNow, checkMove, CHANNELS, keepFilmed, ownMoves, paceOf } from '../js/core/moves.js';
import { figureOf, figureOfMove, moveFigure, SETTERS } from '../js/figure/move.js';
import { figureById } from '../js/figure/poses.js';
import { CATALOGUE, validateOwnExercise, validateTempo } from '../js/core/exercises.js';
import { validateLibrary } from '../js/core/library.js';
import { estimateSec, validateStrengthWorkout } from '../js/core/strength.js';
import { adoptOwnExercises, assertPrivate, codeOf, readEnvelope, sharedWorkout, withoutMoves, workoutEnvelope } from '../js/core/share-model.js';
import { SHARE_CAPS, decodeShare, encodeShare } from '../js/core/share-code.js';
import { applyLibraryRows, isFilmLost } from '../js/cloud/sync.js';
import { exerciseTiles, workoutPage } from '../js/ui/workouts-model.js';
import { mirrorFor } from '../js/ui/strength-live.js';
import { StrengthRecorder } from '../js/train/strength-run.js';
import { understand } from '../js/film/index.js';
import { filmOf } from '../dev/film-mock.js';

after(() => ownMoves(null));
const copy = (v) => JSON.parse(JSON.stringify(v));

const LUNGE = understand(filmOf('reverse-lunge', { walk: true, seed: 2 })).move;
const LUNGE_AGAIN = understand(filmOf('reverse-lunge', { walk: true, seed: 5 })).move;
const own = (over = {}) => ({ id: 'cx-a1', name: 'Slow lunge', lang: 'en', equip: 'none', props: [], area: ['legs'],
  pattern: 'lunge', mode: 'reps', perSide: true, dose: { sets: 3, reps: 10, sec: null, restSec: 60 }, fig: 'reverse-lunge',
  tips: ['Slow down', '', ''], note: '', tempo: { down: 2, up: 1.5, hold: 0.5 }, move: LUNGE, ...over });
const workout = (x, over = {}) => ({ id: 'sw-a1', name: 'Legs', source: 'custom', intensity: 'steady', lang: 'en', note: '',
  blocks: [{ kind: 'main', format: 'sets', rounds: 1, roundRestSec: 0, items: [{ ex: x.id, mode: 'reps', reps: 10, sec: null,
    sets: 3, restSec: 60, load: null, perSide: true }] }], exercises: [x], ...over });

test('an own exercise keeps a checked movement and a pace; one that was never filmed stays as it was', () => {
  const x = validateOwnExercise(copy(own()));
  assert.deepEqual(x.move, LUNGE);
  assert.deepEqual(x.tempo, { down: 2, up: 1.5, hold: 0.5 });
  assert.equal(x.fig, 'reverse-lunge', 'the catalogue figure stays beside it, for older versions');
  const plain = validateOwnExercise(own({ move: undefined, tempo: undefined }));
  assert.equal(Object.hasOwn(plain, 'move'), false);
  assert.equal(Object.hasOwn(plain, 'tempo'), false);
  assert.equal(validateOwnExercise(own({ move: null })).move, null, 'taken away on purpose is kept as that');
  for (const bad of [{ v: 2, whatever: 1 }, 'x', 7, [], { ...LUNGE, d: 1 }]) {
    assert.equal(Object.hasOwn(validateOwnExercise(own({ move: bad })), 'move'), false, 'anything else says nothing');
  }
  assert.deepEqual(Object.keys(SETTERS), Object.keys(CHANNELS), 'every number of the format has its place in the figure');
});

test('a pace is seconds in tenths, a whole rep of at least 0.4 s', () => {
  assert.deepEqual(validateTempo({ down: 2.04, up: 1, hold: 0 }), { down: 2, up: 1, hold: 0 });
  assert.deepEqual(validateTempo({ down: 0, up: 0, hold: 30 }), { down: 0, up: 0, hold: 30 });
  for (const bad of [null, 3, {}, { down: 0, up: 0, hold: 0 }, { down: -1, up: 1, hold: 0 }, { down: 11, up: 1, hold: 0 },
    { down: 1, up: NaN, hold: 0 }, { down: '1', up: 1, hold: 0 }, { down: 1, up: 1, hold: 61 }, { down: 0.1, up: 0.1, hold: 0 }]) {
    assert.equal(validateTempo(bad), null, JSON.stringify(bad));
  }
});

test('the library, a workout and a backup carry the movement as it is, and it stays small', () => {
  const lib = validateLibrary({ v: 1, exercises: [own()], workouts: [workout(own())] });
  assert.deepEqual(lib.exercises[0].move, LUNGE);
  assert.deepEqual(lib.workouts[0].exercises[0].move, LUNGE);
  const back = validateLibrary(JSON.parse(JSON.stringify(lib)));
  assert.deepEqual(checkMove(back.workouts[0].exercises[0].move), LUNGE);
  assert.ok(JSON.stringify(LUNGE).length < 2000, String(JSON.stringify(LUNGE).length));
});

test('every page finds the filmed figure; a copy shows the movement the library has today', () => {
  ownMoves(null);
  const id = figureOfMove(LUNGE);
  const again = figureOfMove(LUNGE_AGAIN);
  assert.notEqual(id, again);
  const old = workout(own());   // a workout, a past session: a copy from its own day
  assert.equal(workoutPage(old).blocks[0].items[0].fig, id);
  assert.equal(exerciseTiles([own()])[0].fig, id);
  assert.ok(figureById(id), 'whatever draws by id finds it');
  assert.equal(figureById(id), moveFigure(id));

  ownMoves([own({ move: LUNGE_AGAIN, tempo: { down: 3, up: 3, hold: 0 } })]);   // filmed again
  assert.equal(workoutPage(old).blocks[0].items[0].fig, again, 'no old picture stays');
  assert.deepEqual(paceOf(old.exercises[0]), { down: 3, up: 3, hold: 0 });
  assert.equal(figureOf(workout(own({ move: undefined })).exercises[0]), again, 'a copy from before the film too');

  ownMoves([own({ move: null, fig: 'split-squat', tempo: undefined })]);   // the film taken away
  assert.equal(workoutPage(old).blocks[0].items[0].fig, 'split-squat');
  assert.equal(paceOf(old.exercises[0]), null);

  ownMoves([own({ move: undefined })]);   // an exercise that was never filmed says nothing about its copies
  assert.equal(workoutPage(old).blocks[0].items[0].fig, id);
  ownMoves(null);
  assert.equal(figureOf(old.exercises[0]), id, 'an exercise of somebody else shows its own');
  const squat = CATALOGUE[0];
  assert.equal(asItIsNow(squat), squat);
  assert.equal(figureOf(squat), squat.fig);
});

test('an each-side set turns the filmed figure to the side it names', () => {
  const right = figureOfMove(LUNGE);
  const left = figureOfMove({ ...LUNGE, sd: 'L' });
  assert.equal(LUNGE.sd, 'R');
  assert.equal(mirrorFor('R', right), false);
  assert.equal(mirrorFor('L', right), true);
  assert.equal(mirrorFor('L', left), false);
  assert.equal(mirrorFor('R', left), true);
  assert.equal(mirrorFor('L', 'side-plank'), false, 'the catalogue as before');
});

test('the workout runs at the pace of the film: its estimate and its automatic sets', () => {
  const slow = workout(own({ tempo: { down: 4, up: 4, hold: 2 } }));
  const fast = workout(own({ tempo: { down: 0.5, up: 0.5, hold: 0 } }));
  assert.ok(estimateSec(slow) - estimateSec(fast) > 200, 'ten reps a side, three sets: nine seconds a rep apart');
  const planned = (w) => {
    const rec = new StrengthRecorder({ now: () => 1000 });
    assert.ok(rec.load(validateStrengthWorkout(w), { defaults: { repSets: 'auto' } }));
    return rec.stats().plannedWorkSec;
  };
  assert.equal(planned(slow), 2 * 3 * 10 * 10);
  assert.equal(planned(fast), 2 * 3 * 10 * 1);
});

test('a link takes the movement and the pace along; a friend gets the same figure', async () => {
  ownMoves(null);
  const env = workoutEnvelope(workout(own()), { appVersion: '4.4.0' });
  assert.deepEqual(env.d.c[0].mv, LUNGE);
  assert.deepEqual(env.d.c[0].te, [2, 1.5, 0.5]);
  assert.equal(env.d.c[0].fg, 'reverse-lunge', 'what an older app reads');
  const got = sharedWorkout(readEnvelope(await decodeShare(await codeOf(env))), { library: null, now: 1000 });
  assert.notEqual(got.exercises[0].id, 'cx-a1');
  assert.deepEqual(validateOwnExercise(got.exercises[0]).move, LUNGE);
  assert.deepEqual(got.exercises[0].tempo, { down: 2, up: 1.5, hold: 0.5 });
  assert.equal(workoutPage(got).blocks[0].items[0].fig, figureOfMove(LUNGE));
  const { exercises, workout: w } = adoptOwnExercises([], got);
  assert.deepEqual(exercises[0].move, LUNGE);
  assert.deepEqual(w.exercises[0].move, LUNGE);

  ownMoves([own({ move: LUNGE_AGAIN })]);   // a past session shared after filming again: the movement of today
  assert.deepEqual(workoutEnvelope(workout(own())).d.c[0].mv, LUNGE_AGAIN);
  ownMoves([own({ move: null, tempo: undefined })]);
  assert.equal(Object.hasOwn(workoutEnvelope(workout(own())).d.c[0], 'mv'), false);
  assert.equal(Object.hasOwn(workoutEnvelope(workout(own({ move: undefined, tempo: undefined }))).d.c[0], 'te'), false);
  ownMoves(null);
});

test('a tampered movement never gets in: the link works, the nearest figure stays', async () => {
  const env = workoutEnvelope(workout(own()), { appVersion: '4.4.0' });
  const bad = (change) => {
    const e = copy(env);
    change(e.d.c[0]);
    const got = sharedWorkout(readEnvelope(e), { library: null, now: 1000 });
    assert.equal(got.exercises.length, 1);
    return got.exercises[0];
  };
  assert.equal(Object.hasOwn(bad((c) => { c.mv.c.tr = 'alert(1)'; }), 'move'), false);
  assert.equal(Object.hasOwn(bad((c) => { c.mv.t = Array(90).fill(0); }), 'move'), false);
  assert.equal(Object.hasOwn(bad((c) => { c.mv = 'x'.repeat(5000); }), 'move'), false);
  assert.equal(Object.hasOwn(bad((c) => { c.te = [99, 'a', null]; }), 'tempo'), false);
  const extra = bad((c) => { c.mv.note = '<script>'; c.mv.c.zz = [1]; });
  assert.deepEqual(extra.move, LUNGE, 'what does not belong there goes');
  const under = bad((c) => { c.mv.c.y = -90; });   // numbers in their ranges, a body nobody can draw
  assert.equal(figureOf(under), 'reverse-lunge');
  const leak = copy(env);
  leak.d.c[0].mv.me = 'cx-a1';
  assert.throws(() => assertPrivate(leak), { name: 'ShareError' }, 'nothing but the numbers leaves this device');
});

test('a link that would be too long goes without the movements', async () => {
  let seed = 7;
  const bit = () => { seed = (seed * 16807) % 2147483647; return Math.round((seed / 2147483647 - 0.5) * 40) / 10; };
  const other = () => checkMove({ ...LUNGE, d: LUNGE.d + Math.round(bit() * 100), c: Object.fromEntries(Object.entries(LUNGE.c)
    .map(([k, v]) => [k, Array.isArray(v) ? v.map((x) => x + bit()) : v])) });
  const many = Array.from({ length: 36 }, (_, i) => own({ id: `cx-b${i}`, name: `Film ${i}`, move: other() }));
  assert.ok(many.every((x) => x.move));
  const blockOf = (some) => ({ kind: 'main', format: 'circuit', rounds: 1, roundRestSec: 0,
    items: some.map((x) => ({ ex: x.id, mode: 'reps', reps: 10, sec: null, sets: 1, restSec: 0, load: null, perSide: false })) });
  const env = workoutEnvelope(workout(many[0], { exercises: many, blocks: [0, 12, 24].map((i) => blockOf(many.slice(i, i + 12))) }));
  await assert.rejects(encodeShare(env), { reason: 'size' });
  const code = await codeOf(env);
  assert.ok(code.length < SHARE_CAPS.code);
  const got = sharedWorkout(readEnvelope(await decodeShare(code)), { library: null, now: 1000 });
  assert.ok(got.exercises.length > 20);
  assert.ok(got.exercises.every((x) => !x.move && x.fig === 'reverse-lunge' && x.tempo));
  const twelve = many.slice(0, 12);
  const { length } = await encodeShare(workoutEnvelope(workout(many[0], { exercises: twelve, blocks: [blockOf(twelve)] })));
  assert.ok(length < SHARE_CAPS.code * 0.75, `twelve of them fit (${length})`);
  assert.equal(withoutMoves({ k: 'c', d: { mv: 'push-ups' } }), null, 'a challenge has a word of that name');
});

// ---- a second device whose app is older ----------------------------------------------------------------------------------

test('an older version that saves the exercise does not take the movement away from this device', () => {
  const before43 = (x) => { const { move, tempo, ...rest } = x; return rest; };   // what 4.3 keeps when it saves
  const mine = own();
  const theirs = { ...before43(own()), name: 'Slow lunge, easier', dose: { sets: 2, reps: 8, sec: null, restSec: 60 } };
  const draft = { exercises: [mine], workouts: [workout(mine)] };
  const row = { kind: 'lib.exercises', id: 'cx-a1', data: theirs };
  applyLibraryRows(draft, [row, { kind: 'lib.workouts', id: 'sw-a1', data: workout(theirs) }]);
  assert.equal(draft.exercises[0].name, 'Slow lunge, easier', 'what was changed there counts');
  assert.deepEqual(draft.exercises[0].move, LUNGE);
  assert.deepEqual(draft.exercises[0].tempo, mine.tempo);
  assert.deepEqual(draft.workouts[0].exercises[0].move, LUNGE, 'and in the workout that carries a copy');
  assert.equal(isFilmLost(row, draft.exercises[0]), true, 'so it goes back to the account');

  const away = { kind: 'lib.exercises', id: 'cx-a1', data: { ...theirs, move: null } };
  applyLibraryRows(draft, [away]);
  assert.equal(draft.exercises[0].move, null, 'taken away on purpose on another device');
  assert.equal(isFilmLost(away, draft.exercises[0]), false);
  const never = { kind: 'lib.exercises', id: 'cx-a2', data: before43(own({ id: 'cx-a2' })) };
  applyLibraryRows(draft, [never]);
  assert.equal(Object.hasOwn(draft.exercises[1], 'move'), false);
  assert.equal(isFilmLost(never, draft.exercises[1]), false);
  assert.equal(keepFilmed(theirs, null), theirs);
  assert.equal(keepFilmed(null, mine), null);
});

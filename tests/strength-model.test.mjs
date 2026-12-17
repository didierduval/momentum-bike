// js/core/strength.js (2.0 F2; ARCHITECTURE §10 D34, PLAN §3.4, §2-A #27, #28, #32): the strength workout model —
// clamp-and-drop validation (never throws, fresh objects, __proto__ and unknown keys dropped, the limits of §2-A #28),
// the expansion into the engine's queue (one rule for circuit, sets, superset and intervals; no rest before a round
// rest or a block change; a 15 s block rest; each side; lead-ins; loads against My equipment; "Last time"), the
// estimate and its worked example (508 s → "About 8 min"), the totals and ids. Exercise ids here are either
// tempo-injected or not in any catalogue, so the numbers do not depend on js/core/exercises.js. Run: npm test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../js/core/strength.js';
import { DEFAULT_SETTINGS } from '../js/core/settings.js';

const TEMPO3 = () => ({ down: 2, up: 1, hold: 0 });   // 3 s a rep, as the worked example says

const item = (ex, extra = {}) => ({ ex, mode: 'reps', reps: 10, sec: null, sets: 1, restSec: 0, load: null,
  perSide: false, ...extra });
const timed = (ex, sec, extra = {}) => item(ex, { mode: 'time', reps: null, sec, ...extra });
const block = (items, extra = {}) => ({ kind: 'main', format: 'circuit', rounds: 1, roundRestSec: 0, items, ...extra });
const workout = (blocks, extra = {}) => ({ id: 'sw-test', name: 'Test', note: '', lang: 'en', source: 'custom',
  intensity: 'steady', blocks, exercises: [], ...extra });

/** UX §5.2's worked example: a circuit of 3 rounds — band row 12 reps, push-up 10 reps, plank 0:30, 0:15 between
 * exercises, 1:00 between rounds (get-ready 0:10 by default). */
const example = () => workout([block([
  item('band-row', { reps: 12, restSec: 15 }),
  item('push-up', { reps: 10, restSec: 15 }),
  timed('plank', 30, { restSec: 15 }),
], { rounds: 3, roundRestSec: 60 })]);

/** A step as a short string: kind, exercise, round and set, side, seconds. */
const sig = (s) => {
  if (s.kind === 'prep') return `prep:${s.sec}`;
  if (s.kind === 'rest') return `rest:${s.restKind}:${s.sec}`;
  if (s.kind === 'switch') return `switch:${s.ex}:${s.sec}`;
  return `work:${s.ex}:r${s.round}s${s.set}${s.side ? s.side : ''}${s.sec !== null ? `:${s.sec}` : ''}`;
};
const sigs = (w, opts) => S.expandSteps(w, { tempoOf: TEMPO3, ...opts }).map(sig);

// ---- limits and shapes ---------------------------------------------------------------------------------------------

test('limits and lists (PLAN §2-A #28, §3.4) and the step defaults of settings.strength', () => {
  const L = S.STRENGTH_LIMITS;
  assert.deepEqual(L.mainBlocks, { min: 1, max: 4 });
  assert.equal(L.itemsPerBlock, 12);
  assert.equal(L.items, 40);
  assert.deepEqual([L.sets, L.reps, L.sec, L.restSec, L.rounds, L.roundRestSec],
    [{ min: 1, max: 10 }, { min: 1, max: 100 }, { min: 5, max: 600 }, { min: 0, max: 600 }, { min: 1, max: 20 },
      { min: 0, max: 600 }]);
  assert.deepEqual([L.blockRestSec, L.switchSec, L.leadInSec, L.workSteps, L.totalSec], [15, 5, 3, 300, 10_800]);
  assert.deepEqual([L.nameLength, L.noteLength, L.tempoSec, L.repAutoExtraSec], [40, 200, 3, 5]);
  assert.ok(Object.isFrozen(L) && Object.isFrozen(L.reps));
  assert.deepEqual(S.BLOCK_KINDS, ['warmup', 'main', 'cooldown']);
  assert.deepEqual(S.BLOCK_FORMATS, ['circuit', 'sets', 'intervals', 'superset', 'emom', 'amrap']);   // 2.6.0 +2
  assert.deepEqual(S.ITEM_MODES, ['reps', 'time']);
  assert.deepEqual(S.INTENSITIES, ['easy', 'steady', 'hard']);
  assert.deepEqual(S.WORKOUT_SOURCES, ['library', 'custom', 'shared', 'plan']);
  assert.deepEqual(S.STEP_KINDS, ['prep', 'work', 'rest', 'switch']);
  assert.deepEqual(S.REST_KINDS, ['set', 'next', 'round', 'block', 'minute']);
  const D = DEFAULT_SETTINGS.strength;
  assert.deepEqual(S.STEP_DEFAULTS, { prepSec: D.prepSec, autoNext: D.autoNext, repSets: D.repSets },
    'expandSteps without settings plays what Settings would');
  for (const ok of ['push-up', 'st-7min', 'sw-mh2k8r3', 'cx-towel-row', 'a', 'a'.repeat(40)]) assert.ok(S.STRENGTH_ID_RE.test(ok), ok);
  for (const bad of ['', 'Push-up', '-x', 'a'.repeat(41), 'push up', 'push_up', 'é']) assert.ok(!S.STRENGTH_ID_RE.test(bad), bad);
});

// ---- validation: items and blocks -------------------------------------------------------------------------------------

test('validateItem: a valid item comes back as a fresh object with exactly the model\'s keys', () => {
  const raw = item('push-up', { reps: 12, sets: 3, restSec: 60, load: { kg: 8, pair: true }, perSide: false });
  const v = S.validateItem(raw);
  assert.deepEqual(v, { ex: 'push-up', mode: 'reps', reps: 12, sec: null, sets: 3, restSec: 60,
    load: { kg: 8, pair: true }, perSide: false });
  assert.notEqual(v, raw);
  assert.notEqual(v.load, raw.load);
  const withJunk = S.validateItem({ ...raw, note: 'x', tempo: 9, fig: 'y' });
  assert.deepEqual(Object.keys(withJunk), ['ex', 'mode', 'reps', 'sec', 'sets', 'restSec', 'load', 'perSide']);
  const poisoned = S.validateItem(JSON.parse('{"ex":"squat","mode":"reps","reps":5,"__proto__":{"polluted":1}}'));
  assert.equal(poisoned.polluted, undefined);
  assert.equal(Object.getPrototypeOf(poisoned), Object.prototype);
  assert.equal({}.polluted, undefined);
});

test('validateItem: numbers are rounded and clamped to the limits; a missing dose drops the item', () => {
  const v = (extra) => S.validateItem(item('squat', extra));
  assert.equal(v({ reps: 0 }).reps, 1);
  assert.equal(v({ reps: 250 }).reps, 100);
  assert.equal(v({ reps: 12.6 }).reps, 13);
  assert.equal(S.validateItem(timed('plank', 2)).sec, 5);
  assert.equal(S.validateItem(timed('plank', 900)).sec, 600);
  assert.equal(S.validateItem(timed('plank', 30.4)).sec, 30);
  assert.equal(v({ sets: 0 }).sets, 1);
  assert.equal(v({ sets: 15 }).sets, 10);
  assert.equal(v({ sets: 'three' }).sets, 1, 'a missing or bad count of sets is 1');
  assert.equal(v({ restSec: -5 }).restSec, 0);
  assert.equal(v({ restSec: 1000 }).restSec, 600);
  assert.equal(v({ restSec: undefined }).restSec, 0);
  assert.equal(v({ perSide: 'yes' }).perSide, false, 'each side only when true');
  assert.equal(v({ perSide: true }).perSide, true);
  // the mode is inferred when missing, and a mode without its number is dropped
  assert.deepEqual([S.validateItem({ ex: 'squat', reps: 8 })?.mode, S.validateItem({ ex: 'plank', sec: 40 })?.mode],
    ['reps', 'time']);
  assert.equal(S.validateItem({ ex: 'squat' }), null);
  assert.equal(S.validateItem({ ex: 'squat', mode: 'reps', sec: 30 }), null);
  assert.equal(S.validateItem({ ex: 'plank', mode: 'time', reps: 30 }), null);
  assert.equal(S.validateItem({ ex: 'plank', mode: 'hold', sec: 30 })?.mode, 'time', 'an unknown mode is inferred');
  assert.equal(S.validateItem({ ex: 'squat', mode: 'reps', reps: NaN }), null);
  assert.equal(S.validateItem({ ex: 'squat', mode: 'reps', reps: Infinity }), null);
  assert.equal(S.validateItem({ ex: 'squat', mode: 'reps', reps: '10' }), null);
  // the other mode's number is never kept
  assert.equal(S.validateItem({ ex: 'plank', mode: 'time', sec: 30, reps: 12 }).reps, null);
  // ids: catalogue or own, by their form only (a newer app's exercise keeps its place)
  for (const ex of ['', 'Push-up', '-x', 'a'.repeat(41), 5, null, undefined, {}]) {
    assert.equal(S.validateItem({ ex, mode: 'reps', reps: 5 }), null, String(ex));
  }
  assert.equal(S.validateItem({ ex: 'cx-towel-row', mode: 'reps', reps: 5 })?.ex, 'cx-towel-row');
  assert.equal(S.validateItem({ ex: 'jump-squat', mode: 'reps', reps: 5 })?.ex, 'jump-squat');
  for (const raw of [null, undefined, 'push-up', 7, [], [item('push-up')], true]) assert.equal(S.validateItem(raw), null);
});

test('validateItem: loads — a weight (with pair), a band of My equipment, a band level, else body weight', () => {
  const load = (l) => S.validateItem(item('row', { load: l })).load;
  assert.equal(load(null), null);
  assert.equal(load(undefined), null);
  assert.deepEqual(load({ kg: 8, pair: true }), { kg: 8, pair: true });
  assert.deepEqual(load({ kg: 12 }), { kg: 12, pair: false });
  assert.equal(load({ kg: 0 }), null, 'no weight is body weight');
  assert.equal(load({ kg: -3 }), null);
  assert.deepEqual(load({ kg: 0.2 }), { kg: 0.5, pair: false });
  assert.deepEqual(load({ kg: 500 }), { kg: 200, pair: false });
  assert.deepEqual(load({ kg: 4.5359237 }), { kg: 4.54, pair: false }, '10 lb survives to the hundredth of a kg');
  assert.deepEqual(load({ band: 'b2' }), { band: 'b2' });
  assert.deepEqual(load({ band: 'm3' }), { band: 'm3' });
  assert.equal(load({ band: 'b9' }), null);
  assert.equal(load({ band: 'm7' }), null);
  assert.equal(load({ band: 'red' }), null);
  assert.deepEqual(load({ bandLevel: 3 }), { bandLevel: 3 });
  assert.deepEqual(load({ bandLevel: 7 }), { bandLevel: 5 });
  assert.deepEqual(load({ bandLevel: 0 }), { bandLevel: 1 });
  assert.deepEqual(load({ bandLevel: 2.6 }), { bandLevel: 3 });
  assert.deepEqual(load({ band: 'b2', bandLevel: 3 }), { band: 'b2', bandLevel: 3 }, 'a band with its level hint');
  assert.deepEqual(load({ kg: 8, band: 'b2' }), { kg: 8, pair: false }, 'one load: a weight wins');
  assert.equal(load({ kg: '8' }), null);
  assert.equal(load('8 kg'), null);
  assert.equal(load([8]), null);
});

test('validateBlock: kind, format, rounds and round rest defaulted and clamped; items validated, 12 kept; none → null', () => {
  const items = [item('a'), item('b')];
  assert.deepEqual(S.validateBlock({ items }), { kind: 'main', format: 'sets', rounds: 1, roundRestSec: 0,
    items: items.map(S.validateItem) });
  assert.equal(S.validateBlock({ items, rounds: 3 }).format, 'circuit', 'several rounds: a circuit by default');
  assert.equal(S.validateBlock({ items, format: 'superset', rounds: 3 }).format, 'superset');
  assert.equal(S.validateBlock({ items, format: 'tabata' }).format, 'sets', 'an unknown format: the editor\'s view only');
  assert.equal(S.validateBlock({ items, kind: 'warmup' }).kind, 'warmup');
  assert.equal(S.validateBlock({ items, kind: 'finisher' }).kind, 'main');
  assert.equal(S.validateBlock({ items, rounds: 0 }).rounds, 1);
  assert.equal(S.validateBlock({ items, rounds: 50 }).rounds, 20);
  assert.equal(S.validateBlock({ items, roundRestSec: -1 }).roundRestSec, 0);
  assert.equal(S.validateBlock({ items, roundRestSec: 700 }).roundRestSec, 600);
  const many = Array.from({ length: 15 }, (_, i) => item(`ex-${i}`));
  assert.deepEqual(S.validateBlock({ items: many }).items.map((it) => it.ex), many.slice(0, 12).map((it) => it.ex));
  assert.deepEqual(S.validateBlock({ items: [null, { ex: 'BAD' }, item('ok')] }).items.map((it) => it.ex), ['ok']);
  assert.equal(S.validateBlock({ items: [null, { ex: 'BAD' }] }), null);
  assert.equal(S.validateBlock({ items: [] }), null);
  for (const raw of [null, 'block', [], 3]) assert.equal(S.validateBlock(raw), null);
});

test('validateItem and validateBlock never throw: a throwing getter or proxy is dropped like any junk', () => {
  const angry = new Proxy({}, { get() { throw new Error('boom'); } });
  assert.equal(S.validateItem(angry), null);
  assert.equal(S.validateItem({ ex: 'squat', mode: 'reps', get reps() { throw new Error('boom'); } }), null);
  assert.equal(S.validateBlock(angry), null);
  assert.deepEqual(S.validateBlock({ items: [angry, item('ok')] }).items.map((it) => it.ex), ['ok']);
  assert.equal(S.validateBlock({ items: [item('ok')], get rounds() { throw new Error('boom'); } }), null);
  // inside a workout the bad item goes and the rest stays
  const w = S.validateStrengthWorkout(workout([block([angry, item('ok')])]));
  assert.deepEqual(w.blocks[0].items.map((it) => it.ex), ['ok']);
});

// ---- validation: workouts -----------------------------------------------------------------------------------------------

test('validateStrengthWorkout: ids, names, note, language, source and intensity', () => {
  const v = S.validateStrengthWorkout(example());
  assert.deepEqual(Object.keys(v), ['id', 'name', 'note', 'lang', 'source', 'intensity', 'blocks', 'exercises']);
  assert.equal(v.id, 'sw-test');
  assert.equal(v.name, 'Test');
  for (const id of ['', 'SW-1', '-x', 'a'.repeat(41), null, 7]) assert.equal(S.validateStrengthWorkout({ ...example(), id }), null);
  // an own workout needs a name; a library workout (st-…) has none: its copy key names it
  assert.equal(S.validateStrengthWorkout({ ...example(), name: '   ' }), null);
  assert.equal(S.validateStrengthWorkout({ ...example(), name: undefined }), null);
  const lib = S.validateStrengthWorkout({ ...example(), id: 'st-core-10', source: 'library', name: 'Core 10' });
  assert.equal(lib.name, null);
  assert.equal(S.validateStrengthWorkout({ ...example(), id: 'st-core-10', source: undefined, name: null }).source, 'library');
  assert.equal(S.validateStrengthWorkout({ ...example(), source: undefined }).source, 'custom');
  assert.equal(S.validateStrengthWorkout({ ...example(), source: 'shared' }).source, 'shared');
  assert.equal(S.validateStrengthWorkout({ ...example(), source: 'friend' }).source, 'custom');
  assert.equal(S.validateStrengthWorkout({ ...example(), source: 'library' }).source, 'custom',
    'only an st- id is a library workout');
  assert.equal(S.validateStrengthWorkout({ ...example(), source: 'library', name: null }), null,
    'so it still needs its name');
  // names: controls and bidi overrides stripped, spaces collapsed, ≤ 40 characters (an emoji is one)
  assert.equal(S.validateStrengthWorkout({ ...example(), name: '  Upper‮  body\t20\u0007 ' }).name, 'Upper body 20');
  assert.equal(S.validateStrengthWorkout({ ...example(), name: 'x'.repeat(50) }).name, 'x'.repeat(40));
  assert.equal(S.validateStrengthWorkout({ ...example(), name: '💪'.repeat(41) }).name, '💪'.repeat(40));
  // note: line breaks kept, controls stripped, ≤ 200
  assert.equal(S.validateStrengthWorkout({ ...example(), note: ' Line 1\r\nLine 2\u0007 ' }).note, 'Line 1\nLine 2');
  assert.equal(S.validateStrengthWorkout({ ...example(), note: 'n'.repeat(300) }).note.length, 200);
  assert.equal(S.validateStrengthWorkout({ ...example(), note: 5 }).note, '');
  assert.equal(S.validateStrengthWorkout({ ...example(), lang: 'fr' }).lang, 'fr');
  assert.equal(S.validateStrengthWorkout({ ...example(), lang: 'pt-BR' }).lang, 'pt-BR');
  for (const lang of ['FR', 'x', '', 7, 'english language']) assert.equal(S.validateStrengthWorkout({ ...example(), lang }).lang, 'en');
  assert.equal(S.validateStrengthWorkout({ ...example(), intensity: 'hard' }).intensity, 'hard');
  assert.equal(S.validateStrengthWorkout({ ...example(), intensity: 'brutal' }).intensity, 'steady');
});

test('validateStrengthWorkout: an optional warm-up, 1–4 main blocks and an optional cool-down, in that order', () => {
  const kinds = (blocks) => S.validateStrengthWorkout(workout(blocks))?.blocks.map((b) => `${b.kind}:${b.items[0].ex}`);
  const w = (ex) => block([item(ex)], { kind: 'warmup' });
  const m = (ex) => block([item(ex)]);
  const c = (ex) => block([item(ex)], { kind: 'cooldown' });
  assert.deepEqual(kinds([w('w1'), m('m1'), c('c1')]), ['warmup:w1', 'main:m1', 'cooldown:c1']);
  assert.deepEqual(kinds([c('c1'), m('m1'), w('w1')]), ['warmup:w1', 'main:m1', 'cooldown:c1'], 'put in order');
  assert.deepEqual(kinds([w('w1'), m('m1'), w('w2'), c('c1'), c('c2')]), ['warmup:w1', 'main:m1', 'cooldown:c1'],
    'one warm-up and one cool-down: the first of each');
  assert.deepEqual(kinds(['m1', 'm2', 'm3', 'm4', 'm5', 'm6'].map(m)), ['main:m1', 'main:m2', 'main:m3', 'main:m4']);
  assert.deepEqual(kinds([m('m1'), { items: [] }, null, block([{ ex: 'BAD' }]), m('m2')]), ['main:m1', 'main:m2'],
    'empty and broken blocks dropped');
  assert.equal(S.validateStrengthWorkout(workout([w('w1'), c('c1')])), null, 'no main block');
  assert.equal(S.validateStrengthWorkout(workout([])), null);
  assert.equal(S.validateStrengthWorkout(workout('blocks')), null);
});

test('validateStrengthWorkout: at most 40 exercises in all — the later ones are dropped', () => {
  const full = (n) => block(Array.from({ length: 12 }, (_, i) => item(`b${n}-${i}`)));
  const v = S.validateStrengthWorkout(workout([full(1), full(2), full(3), full(4)]));
  assert.deepEqual(v.blocks.map((b) => b.items.length), [12, 12, 12, 4]);
  assert.equal(v.blocks[3].items.at(-1).ex, 'b4-3');
  const withCool = S.validateStrengthWorkout(workout([full(1), full(2), full(3), full(4),
    block([item('cool')], { kind: 'cooldown' })]));
  assert.deepEqual(withCool.blocks.map((b) => b.kind), ['main', 'main', 'main', 'main'], 'no room left for the cool-down');
});

test('validateStrengthWorkout: at most 300 work steps — the block that crosses keeps the rounds that fit', () => {
  const perSide = Array.from({ length: 12 }, (_, i) => item(`e${i}`, { perSide: true }));   // 24 work steps a round
  const v = S.validateStrengthWorkout(workout([block(perSide, { rounds: 20 }), block([item('next')])]));
  assert.equal(v.blocks.length, 1, 'later blocks are dropped');
  assert.equal(v.blocks[0].rounds, 12, '12 × 24 = 288 ≤ 300');
  const steps = S.expandSteps(v, { tempoOf: TEMPO3 }).filter((s) => s.kind === 'work');
  assert.equal(steps.length, 288);
  // 300 exactly is kept whole
  const exact = S.validateStrengthWorkout(workout([block([item('a', { sets: 10 }), item('b', { sets: 5 })], { rounds: 20 })]));
  assert.equal(exact.blocks[0].rounds, 20);
  assert.equal(S.expandSteps(exact).filter((s) => s.kind === 'work').length, 300);
});

test('validateStrengthWorkout: at most 3 hours of blocks — rounds, then items, then sets are cut to fit', () => {
  const long = timed('hold', 600, { sets: 10 });                       // 6,000 s a round
  const v = S.validateStrengthWorkout(workout([block([timed('w', 60)], { kind: 'warmup' }),
    block([long], { rounds: 20 }), block([timed('c', 60)], { kind: 'cooldown' })]));
  assert.deepEqual(v.blocks.map((b) => `${b.kind}:${b.rounds}`), ['warmup:1', 'main:1']);
  assert.ok(S.estimateSec(v, { defaults: { prepSec: 0 } }) <= 10_800);
  // items: the first that fit in one round
  const items = Array.from({ length: 6 }, (_, i) => timed(`t${i}`, 600, { sets: 5 }));   // 3,000 s each
  assert.equal(S.validateStrengthWorkout(workout([block(items, { rounds: 2 })])).blocks[0].items.length, 3);
  // sets: one item too long for one round (2 × 10 × 600 + 10 × 5 = 12,050 s each side and switch)
  const one = S.validateStrengthWorkout(workout([block([timed('side-plank', 600, { sets: 10, perSide: true })])]));
  assert.equal(one.blocks[0].items[0].sets, 8, '8 × (1,200 + 5) = 9,640 s');
  assert.equal(S.estimateSec(one, { defaults: { prepSec: 0 } }), 9640);
});

test('validateStrengthWorkout: own exercises copied in, unknown exercises, never throws, fresh objects', () => {
  const towel = { id: 'cx-towel-row', name: 'Towel row', equip: 'none', props: ['towel'], pattern: 'pull',
    tips: ['Pull.', '', ''], fig: 'banded-row' };
  const raw = workout([block([item('cx-towel-row'), item('push-up')])], {
    exercises: [towel, { id: 'cx-unused', name: 'Unused' }, { id: 'push-up', name: 'Not own' }, 'junk',
      JSON.parse('{"id":"cx-evil","name":"x","__proto__":{"polluted":1}}')],
  });
  const v = S.validateStrengthWorkout(raw);
  assert.deepEqual(v.exercises, [towel], 'only the own exercises the items use');
  assert.notEqual(v.exercises[0], towel);
  assert.notEqual(v.exercises[0].tips, towel.tips);
  // unknown exercises keep their place by default; a caller that needs known ones says so
  const known = new Set(['push-up']);
  const strict = S.validateStrengthWorkout(workout([block([item('push-up'), item('jump-rope'), item('cx-towel-row')])],
    { exercises: [towel] }), { exerciseKnown: (id) => known.has(id) });
  assert.deepEqual(strict.blocks[0].items.map((it) => it.ex), ['push-up', 'cx-towel-row'], 'own exercises are known');
  assert.equal(S.validateStrengthWorkout(workout([block([item('jump-rope')])]), { exerciseKnown: () => false }), null);
  // fresh: changing the input afterwards changes nothing
  const src = example();
  const out = S.validateStrengthWorkout(src);
  src.blocks[0].items[0].reps = 99;
  src.blocks[0].rounds = 9;
  assert.equal(out.blocks[0].items[0].reps, 12);
  assert.equal(out.blocks[0].rounds, 3);
  // __proto__ at any level
  const evil = S.validateStrengthWorkout(JSON.parse(JSON.stringify(example()).replace('"id":"sw-test"',
    '"id":"sw-test","__proto__":{"polluted":1}')));
  assert.equal(evil.polluted, undefined);
  assert.equal({}.polluted, undefined);
  // never throws: getters that throw, proxies, deep junk
  const angry = new Proxy({}, { get() { throw new Error('boom'); }, ownKeys() { throw new Error('boom'); } });
  assert.equal(S.validateStrengthWorkout(angry), null);
  assert.equal(S.validateStrengthWorkout({ id: 'sw-x', name: 'x', get blocks() { throw new Error('boom'); } }), null);
});

test('validateStrengthWorkout: 500 random inputs never throw and give null or a valid workout', () => {
  let seed = 20261127;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const pick = (list) => list[Math.floor(rnd() * list.length)];
  const junk = (depth) => {
    const r = rnd();
    if (depth > 3 || r < 0.3) return pick([null, undefined, 0, -1, 7.5, NaN, Infinity, '', 'x', 'push-up', true, 1e9]);
    if (r < 0.5) return Array.from({ length: Math.floor(rnd() * 5) }, () => junk(depth + 1));
    const o = {};
    for (const k of ['id', 'name', 'blocks', 'items', 'ex', 'mode', 'reps', 'sec', 'sets', 'rounds', 'load', 'kind',
      'restSec', 'roundRestSec', 'perSide', 'kg', 'band', 'bandLevel', 'exercises']) {
      if (rnd() < 0.4) o[k] = junk(depth + 1);
    }
    return o;
  };
  const shaped = () => workout(Array.from({ length: 1 + Math.floor(rnd() * 3) }, () => ({
    kind: pick(['main', 'warmup', 'cooldown', 'x']), rounds: junk(3), roundRestSec: junk(3),
    items: Array.from({ length: Math.floor(rnd() * 4) }, () => ({ ex: pick(['push-up', 'cx-a', 'BAD', 5]),
      mode: pick(['reps', 'time', 'x']), reps: junk(3), sec: junk(3), sets: junk(3), load: junk(2) })),
  })));
  for (let n = 0; n < 500; n += 1) {
    const raw = n % 2 ? junk(0) : shaped();
    const v = S.validateStrengthWorkout(raw);
    if (v === null) continue;
    assert.deepEqual(S.validateStrengthWorkout(v), v, 'validating a valid workout changes nothing');
    assert.ok(S.STRENGTH_ID_RE.test(v.id));
    assert.ok(v.blocks.some((b) => b.kind === 'main'));
    for (const b of v.blocks) {
      assert.ok(b.items.length >= 1 && b.items.length <= 12);
      assert.ok(Number.isInteger(b.rounds) && b.rounds >= 1 && b.rounds <= 20);
      for (const it of b.items) {
        assert.ok(it.mode === 'reps' ? Number.isInteger(it.reps) && it.reps >= 1 && it.reps <= 100
          : Number.isInteger(it.sec) && it.sec >= 5 && it.sec <= 600);
      }
    }
    assert.ok(S.expandSteps(v).length > 0);
  }
});

// ---- the queue --------------------------------------------------------------------------------------------------------

test('expandSteps: the worked example — get-ready, then each round\'s exercises; the round rest replaces the last rest', () => {
  assert.deepEqual(sigs(example()), [
    'prep:10',
    'work:band-row:r1s1', 'rest:next:15', 'work:push-up:r1s1', 'rest:next:15', 'work:plank:r1s1:30', 'rest:round:60',
    'work:band-row:r2s1', 'rest:next:15', 'work:push-up:r2s1', 'rest:next:15', 'work:plank:r2s1:30', 'rest:round:60',
    'work:band-row:r3s1', 'rest:next:15', 'work:push-up:r3s1', 'rest:next:15', 'work:plank:r3s1:30',
  ], 'nothing after the last set');
  const steps = S.expandSteps(example(), { tempoOf: TEMPO3 });
  assert.deepEqual(steps.map((s) => s.i), steps.map((_, i) => i));
  assert.deepEqual(steps.filter((s) => s.last).map((s) => s.i), [17], 'last: the final work step only');
  assert.deepEqual(Object.keys(steps[1]).sort(), ['auto', 'block', 'blockKind', 'ex', 'i', 'item', 'kind', 'last',
    'leadInSec', 'mode', 'prev', 'restKind', 'round', 'rounds', 'sec', 'set', 'sets', 'side', 'target'].sort());
  assert.deepEqual({ ...steps[0] }, { i: 0, kind: 'prep', sec: 10, ex: null, mode: null, target: null, set: 1, sets: 1,
    round: 1, rounds: 3, side: null, block: 0, blockKind: 'main', item: 0, restKind: null, auto: false, leadInSec: 0,
    prev: null, last: false }, 'get-ready carries the first set\'s place');
  assert.deepEqual(steps[5], { i: 5, kind: 'work', sec: 30, ex: 'plank', mode: 'time',
    target: { reps: null, sec: 30, kg: null, band: null, pair: false }, set: 1, sets: 1, round: 1, rounds: 3, side: null,
    block: 0, blockKind: 'main', item: 2, restKind: null, auto: false, leadInSec: 0, prev: null, last: false });
  assert.deepEqual(steps[6], { i: 6, kind: 'rest', sec: 60, ex: null, mode: null, target: null, set: 1, sets: 1,
    round: 1, rounds: 3, side: null, block: 0, blockKind: 'main', item: 2, restKind: 'round', auto: false, leadInSec: 0,
    prev: null, last: false }, 'a rest carries the place of the set it follows');
  assert.equal(steps[1].sec, null, 'an open rep set has no time');
  assert.deepEqual(steps[1].target, { reps: 12, sec: null, kg: null, band: null, pair: false });
});

test('expandSteps: Sets — every set of an exercise, a set rest between them, its rest before the next exercise', () => {
  const w = workout([block([item('a', { reps: 8, sets: 3, restSec: 60 }), timed('b', 40, { sets: 2, restSec: 45 })],
    { format: 'sets' })]);
  assert.deepEqual(sigs(w), ['prep:10', 'work:a:r1s1', 'rest:set:60', 'work:a:r1s2', 'rest:set:60', 'work:a:r1s3',
    'rest:next:60', 'work:b:r1s1:40', 'rest:set:45', 'work:b:r1s2:40']);
  const steps = S.expandSteps(w);
  assert.deepEqual(steps.filter((s) => s.kind === 'work').map((s) => `${s.set}/${s.sets}`), ['1/3', '2/3', '3/3', '1/2', '2/2']);
});

test('expandSteps: Superset — two exercises back to back (the first rests 0 s: no rest), then the round rest', () => {
  const w = workout([block([item('a', { restSec: 0 }), item('b', { restSec: 30 })], { format: 'superset', rounds: 3,
    roundRestSec: 60 })]);
  assert.deepEqual(sigs(w), ['prep:10', 'work:a:r1s1', 'work:b:r1s1', 'rest:round:60', 'work:a:r2s1', 'work:b:r2s1',
    'rest:round:60', 'work:a:r3s1', 'work:b:r3s1']);
});

test('expandSteps: Intervals — work and rest by the clock (Tabata: 20 s on, 10 s off, 8 times)', () => {
  const tabata = workout([block([timed('high-knees', 20, { restSec: 10 })], { format: 'intervals', rounds: 8,
    roundRestSec: 10 })]);
  const steps = S.expandSteps(tabata);
  assert.deepEqual(steps.map(sig), ['prep:10', ...Array.from({ length: 8 }, (_, r) => [`work:high-knees:r${r + 1}s1:20`,
    ...(r < 7 ? ['rest:round:10'] : [])]).flat()]);
  assert.ok(steps.filter((s) => s.kind === 'work').every((s) => s.leadInSec === 0), 'every interval follows a countdown');
  assert.equal(S.estimateSec(tabata), 10 + 8 * 20 + 7 * 10);
  // two exercises taking turns
  const turns = workout([block([timed('a', 20, { restSec: 10 }), timed('b', 20, { restSec: 10 })], { format: 'intervals',
    rounds: 2, roundRestSec: 10 })]);
  assert.deepEqual(sigs(turns), ['prep:10', 'work:a:r1s1:20', 'rest:next:10', 'work:b:r1s1:20', 'rest:round:10',
    'work:a:r2s1:20', 'rest:next:10', 'work:b:r2s1:20']);
});

test('expandSteps: blocks — a 15 s block rest between them (before a cool-down too), never two rests in a row', () => {
  const w = workout([
    block([timed('w1', 30, { restSec: 10 }), timed('w2', 30, { restSec: 10 })], { kind: 'warmup' }),
    block([item('m', { sets: 2, restSec: 60 })], { format: 'sets' }),
    block([timed('c1', 40, { restSec: 10 }), timed('c2', 40, { restSec: 10 })], { kind: 'cooldown' }),
  ]);
  const steps = S.expandSteps(w);
  assert.deepEqual(steps.map(sig), ['prep:10', 'work:w1:r1s1:30', 'rest:next:10', 'work:w2:r1s1:30', 'rest:block:15',
    'work:m:r1s1', 'rest:set:60', 'work:m:r1s2', 'rest:block:15', 'work:c1:r1s1:40', 'rest:next:10', 'work:c2:r1s1:40']);
  assert.deepEqual(steps.map((s) => s.blockKind), ['warmup', 'warmup', 'warmup', 'warmup', 'warmup', 'main', 'main',
    'main', 'main', 'cooldown', 'cooldown', 'cooldown']);
  assert.deepEqual(steps.map((s) => s.block), [0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2]);
  for (let i = 1; i < steps.length; i += 1) {
    assert.ok(!(steps[i].kind === 'rest' && steps[i - 1].kind === 'rest'), `two rests at ${i}`);
  }
  // a round rest at a block's end is never added: the block rest stands alone
  const rounds = workout([block([item('a', { restSec: 20 })], { rounds: 2, roundRestSec: 90 }), block([item('b')])]);
  assert.deepEqual(sigs(rounds), ['prep:10', 'work:a:r1s1', 'rest:round:90', 'work:a:r2s1', 'rest:block:15', 'work:b:r1s1']);
});

test('expandSteps: each side — timed: left, a 5 s switch, right; reps: left then right at once (a switch when auto)', () => {
  const w = workout([block([timed('side-plank', 15, { perSide: true, restSec: 10 }), item('next')])]);
  const steps = S.expandSteps(w);
  assert.deepEqual(steps.map(sig), ['prep:10', 'work:side-plank:r1s1L:15', 'switch:side-plank:5',
    'work:side-plank:r1s1R:15', 'rest:next:10', 'work:next:r1s1']);
  assert.deepEqual([steps[1].side, steps[2].side, steps[3].side, steps[4].side], ['L', 'R', 'R', null],
    'the switch says the side it turns to; the rest follows the right side only');
  assert.deepEqual(steps[2].target, steps[1].target);
  assert.deepEqual([steps[1].leadInSec, steps[3].leadInSec], [0, 3], 'a switch is no rest: the right side has a lead-in');
  const reps = workout([block([item('lunge', { reps: 8, perSide: true, sets: 2, restSec: 30 })], { format: 'sets' })]);
  assert.deepEqual(sigs(reps), ['prep:10', 'work:lunge:r1s1L', 'work:lunge:r1s1R', 'rest:set:30', 'work:lunge:r1s2L',
    'work:lunge:r1s2R']);
  const auto = S.expandSteps(reps, { tempoOf: TEMPO3, defaults: { repSets: 'auto' } });
  assert.deepEqual(auto.map(sig), ['prep:10', 'work:lunge:r1s1L:29', 'switch:lunge:5', 'work:lunge:r1s1R:29',
    'rest:set:30', 'work:lunge:r1s2L:29', 'switch:lunge:5', 'work:lunge:r1s2R:29'], '8 × 3 s + 5 s per side');
  assert.deepEqual(auto.filter((s) => s.kind === 'work').map((s) => [s.auto, s.leadInSec]),
    [[true, 0], [true, 3], [true, 0], [true, 3]]);
  assert.ok(S.expandSteps(reps).every((s) => s.auto === false));
});

test('expandSteps: get-ready and the 3 s lead-in of timed sets (none after a rest or a get-ready of ≥ 5 s)', () => {
  const lead = (w, defaults) => S.expandSteps(w, { tempoOf: TEMPO3, defaults }).filter((s) => s.kind === 'work')
    .map((s) => s.leadInSec);
  const first = workout([block([timed('plank', 30)])]);
  assert.deepEqual(sigs(first, { defaults: { prepSec: 0 } }), ['work:plank:r1s1:30'], 'get-ready off: no prep step');
  assert.deepEqual(lead(first, { prepSec: 0 }), [3]);
  assert.deepEqual(lead(first, { prepSec: 5 }), [0]);
  assert.deepEqual(lead(first, { prepSec: 15 }), [0]);
  assert.deepEqual(lead(first, {}), [0], 'the default get-ready is 10 s');
  const after = workout([block([item('squat', { restSec: 0 }), timed('plank', 30, { restSec: 3 }), timed('hold', 20,
    { restSec: 5 }), timed('wall-sit', 30)])]);
  assert.deepEqual(lead(after, {}), [0, 3, 3, 0], 'rep sets never; after a rep set or a 3 s rest: 3; after 5 s: 0');
  assert.deepEqual(lead(after, { repSets: 'auto' }), [0, 3, 3, 0], 'an auto rep set after the get-ready: none');
  assert.deepEqual(lead(after, { prepSec: 0, repSets: 'auto' }), [3, 3, 3, 0]);
  // defaults out of range or of the wrong type
  assert.equal(S.expandSteps(first, { defaults: { prepSec: 'x' } })[0].sec, 10);
  assert.equal(S.expandSteps(first, { defaults: { prepSec: 100 } })[0].sec, 60);
  assert.equal(S.expandSteps(first, { defaults: { prepSec: -5 } })[0].kind, 'work');
  assert.equal(S.expandSteps(first, { defaults: null })[0].kind, 'prep');
  assert.ok(S.expandSteps(workout([block([item('a')])]), { defaults: { repSets: 'sometimes' } })
    .every((s) => s.auto === false));
});

test('expandSteps: loads resolve against My equipment', () => {
  const eq = {
    kinds: ['band', 'miniband', 'dumbbell', 'kettlebell'], props: [],
    bands: [{ id: 'b1', level: 2, colour: 'yellow', label: '' }, { id: 'b2', level: 4, colour: 'red', label: 'Loop' }],
    minibands: [{ id: 'm1', level: 3, colour: 'green', label: '' }],
    dumbbells: [4, 6, 8], pairs: true, kettlebells: [12, 16],
  };
  const target = (w, equipment = eq) => S.expandSteps(w, { equipment }).find((s) => s.kind === 'work').target;
  const lib = (it, extra = {}) => workout([block([it])], { id: 'st-test', source: 'library', name: null, ...extra });
  // a library weight hint snaps to the rider's nearest dumbbell (the lighter on a tie); pairs carried
  assert.deepEqual(target(lib(item('curl', { load: { kg: 7, pair: true } }))),
    { reps: 10, sec: null, kg: 6, band: null, pair: true });
  assert.equal(target(lib(item('curl', { load: { kg: 7.6 } }))).kg, 8);
  assert.equal(target(lib(item('curl', { load: { kg: 7 } })), null).kg, 7, 'no weights listed: the hint stays');
  assert.equal(target(lib(item('curl', { load: { kg: 7 } })), { ...eq, dumbbells: [] }).kg, 7);
  assert.equal(target(workout([block([item('curl', { load: { kg: 7 } })])])).kg, 7, 'an own workout: as typed');
  assert.equal(target(workout([block([item('curl', { load: { kg: 7 } })])], { source: 'shared' })).kg, 7,
    'a shared workout\'s weight stays a hint');
  // the exercise's equipment decides dumbbells or kettlebells (own exercises copied in say it too)
  const kb = { id: 'cx-swing', name: 'Swing', equip: 'kettlebell' };
  assert.equal(target(lib(item('cx-swing', { load: { kg: 14 } }), { exercises: [kb] })).kg, 12);
  const either = { id: 'cx-goblet', name: 'Goblet', equip: 'dumbbell', equipAlt: ['kettlebell'] };
  assert.equal(target(lib(item('cx-goblet', { load: { kg: 15 } }), { exercises: [either] }), { ...eq, dumbbells: [] }).kg,
    16, 'no dumbbells: the kettlebells');
  // bands: the rider's band of that id, else his band nearest to the level, else the level alone
  assert.deepEqual(target(lib(item('row', { load: { band: 'b2' } }))).band, { level: 4, colour: 'red' });
  assert.deepEqual(target(lib(item('row', { load: { bandLevel: 3 } }))).band, { level: 2, colour: 'yellow' },
    'a tie between levels 2 and 4: the lighter');
  assert.deepEqual(target(lib(item('row', { load: { bandLevel: 5 } }))).band, { level: 4, colour: 'red' });
  assert.deepEqual(target(lib(item('row', { load: { bandLevel: 3 } })), null).band, { level: 3, colour: null },
    'no band listed yet: the level hint, no colour');
  assert.equal(target(lib(item('row', { load: { band: 'b7' } }))).band, null, 'a band that is gone, no hint');
  assert.deepEqual(target(lib(item('row', { load: { band: 'b7', bandLevel: 4 } }))).band, { level: 4, colour: 'red' });
  assert.deepEqual(target(lib(item('walk', { load: { band: 'm1' } }))).band, { level: 3, colour: 'green' });
  const mini = { id: 'cx-walk', name: 'Walk', equip: 'miniband' };
  assert.deepEqual(target(lib(item('cx-walk', { load: { bandLevel: 1 } }), { exercises: [mini] })).band,
    { level: 3, colour: 'green' }, 'a mini-band exercise: the mini-bands');
  // every work step of the item gets its own copy
  const steps = S.expandSteps(lib(item('row', { sets: 2, load: { band: 'b2' } })), { equipment: eq });
  const works = steps.filter((s) => s.kind === 'work');
  assert.notEqual(works[0].target, works[1].target);
  assert.notEqual(works[0].target.band, works[1].target.band);
});

test('expandSteps: "Last time" — the earlier set at the same place (per side), else the last one', () => {
  const prev = { press: [{ set: 1, reps: 10 }, { set: 2, reps: 9 }, { set: 3, reps: 8 }],
    lunge: [{ side: 'L', reps: 8 }, { side: 'R', reps: 7 }], plank: [{ side: null, sec: 40 }] };
  const w = workout([block([item('press', { sets: 4 }), item('lunge', { sets: 2, perSide: true }),
    timed('plank', 30, { perSide: true }), item('fresh')], { format: 'sets' })]);
  const works = S.expandSteps(w, { prev }).filter((s) => s.kind === 'work');
  assert.deepEqual(works.map((s) => [s.ex, s.side, s.prev?.reps ?? s.prev?.sec ?? null]), [
    ['press', null, 10], ['press', null, 9], ['press', null, 8], ['press', null, 8],
    ['lunge', 'L', 8], ['lunge', 'R', 7], ['lunge', 'L', 8], ['lunge', 'R', 7],
    ['plank', 'L', 40], ['plank', 'R', 40],
    ['fresh', null, null],
  ]);
  assert.ok(S.expandSteps(w, { prev: null }).every((s) => s.prev === null));
  assert.ok(S.expandSteps(w, { prev: { press: 'junk' } }).every((s) => s.prev === null));
});

test('expandSteps: anything that is not a valid workout gives an empty queue', () => {
  for (const raw of [null, undefined, {}, 'st-7min', [], workout([]), { ...example(), id: 'BAD' }]) {
    assert.deepEqual(S.expandSteps(raw), []);
  }
  assert.deepEqual(S.expandSteps(), []);
});

// ---- estimate and totals ----------------------------------------------------------------------------------------------

test('estimateSec: the worked example — 10 + 3 × (36 + 30 + 30) + 3 × 2 × 15 + 2 × 60 = 508 s → "About 8 min"', () => {
  assert.equal(S.estimateSec(example(), { tempoOf: TEMPO3 }), 508);
  assert.equal(S.estimateSec(example(), { tempoOf: TEMPO3, defaults: { prepSec: 10 } }), 508);
  assert.equal(S.estimateMinutes(508), 8);
  assert.equal(S.estimateSec(example(), { tempoOf: TEMPO3, defaults: { prepSec: 0 } }), 498);
  assert.equal(S.estimateSec(example(), { tempoOf: TEMPO3, defaults: { prepSec: 15 } }), 513);
  assert.equal(S.estimateSec(example(), { tempoOf: TEMPO3, defaults: { repSets: 'auto' } }), 508,
    'the estimate does not change with the rep-set setting');
  // unknown exercises take 3 s a rep; a tempo with a hold counts it
  const unknown = workout([block([item('zz-not-in-any-catalogue', { reps: 10, sets: 2, restSec: 30 })], { format: 'sets' })]);
  assert.equal(S.estimateSec(unknown), 10 + 2 * 30 + 30);
  assert.equal(S.estimateSec(unknown, { tempoOf: () => ({ down: 2, up: 1, hold: 1 }) }), 10 + 2 * 40 + 30);
  assert.equal(S.estimateSec(unknown, { tempoOf: () => ({ down: 0, up: 0, hold: 0 }) }), 10 + 2 * 30 + 30,
    'a tempo of nothing counts as unknown');
  assert.equal(S.estimateSec(unknown, { tempoOf: () => null }), 10 + 2 * 30 + 30);
  // each side: work twice; a timed set adds its 5 s switch, a rep set none
  const sides = workout([block([timed('side-plank', 20, { perSide: true }), item('lunge', { reps: 8, perSide: true })])]);
  assert.equal(S.estimateSec(sides, { tempoOf: TEMPO3 }), 10 + (20 + 5 + 20) + (24 + 24));
  // the estimate of a timed workout is the sum of its queue
  const all = workout([block([timed('a', 30, { restSec: 15 }), timed('b', 45, { perSide: true, restSec: 20 })],
    { rounds: 2, roundRestSec: 40 }), block([timed('c', 60)], { kind: 'cooldown' })]);
  assert.equal(S.estimateSec(all), S.expandSteps(all).reduce((sum, s) => sum + s.sec, 0));
  assert.equal(S.estimateSec(null), 0);
  assert.equal(S.estimateSec({}), 0);
});

test('estimateMinutes: whole minutes, rounded; under a minute is 0 ("under 1 min")', () => {
  assert.deepEqual([0, 30, 59, 60, 89, 90, 149, 150, 3599, 3600, 3630].map(S.estimateMinutes),
    [0, 0, 0, 1, 1, 2, 2, 3, 60, 60, 61]);
  for (const bad of [NaN, -60, null, '600', undefined]) assert.equal(S.estimateMinutes(bad), 0);
});

test('workoutTotals: the exercises as listed, work sets (each side counts), planned work, rest and switch seconds', () => {
  assert.deepEqual(S.workoutTotals(example(), { tempoOf: TEMPO3 }),
    { exercises: 3, sets: 9, workSec: 288, restSec: 210, switchSec: 0 });
  const t = S.workoutTotals(example(), { tempoOf: TEMPO3 });
  assert.equal(S.STEP_DEFAULTS.prepSec + t.workSec + t.restSec + t.switchSec, S.estimateSec(example(), { tempoOf: TEMPO3 }));
  const twice = workout([block([item('squat', { sets: 2, restSec: 30 }), timed('plank', 30, { perSide: true }),
    item('squat', { sets: 1 })], { format: 'sets' })]);
  assert.deepEqual(S.workoutTotals(twice, { tempoOf: TEMPO3 }),
    { exercises: 3, sets: 5, workSec: 60 + 60 + 30, restSec: 30 + 30, switchSec: 5 });
  assert.deepEqual(S.workoutTotals(null), { exercises: 0, sets: 0, workSec: 0, restSec: 0, switchSec: 0 });
});

test('restAfter: the rest that follows a set, by kind; none after a left side, at the end or for 0 s', () => {
  const w = S.validateStrengthWorkout(workout([
    block([item('a', { sets: 2, restSec: 45 }), item('b', { restSec: 20, perSide: true })], { rounds: 2, roundRestSec: 90 }),
    block([item('c', { restSec: 0 }), item('d')]),
  ]));
  assert.deepEqual(S.restAfter(w, { block: 0, round: 1, item: 0, set: 1 }), { kind: 'set', sec: 45 });
  assert.deepEqual(S.restAfter(w, { block: 0, round: 1, item: 0, set: 2 }), { kind: 'next', sec: 45 });
  assert.equal(S.restAfter(w, { block: 0, round: 1, item: 1, set: 1, side: 'L' }), null);
  assert.deepEqual(S.restAfter(w, { block: 0, round: 1, item: 1, set: 1, side: 'R' }), { kind: 'round', sec: 90 });
  assert.deepEqual(S.restAfter(w, { block: 0, round: 2, item: 1, set: 1 }), { kind: 'block', sec: 15 });
  assert.equal(S.restAfter(w, { block: 1, round: 1, item: 0, set: 1 }), null, 'a rest of 0 s is no rest');
  assert.equal(S.restAfter(w, { block: 1, round: 1, item: 1, set: 1 }), null, 'the end');
  assert.equal(S.restAfter(w, { block: 4, round: 1, item: 0, set: 1 }), null);
  assert.equal(S.restAfter(null, { block: 0, round: 1, item: 0, set: 1 }), null);
});

test('resolveLoads: the workout as run — hints turned into the rider\'s own weights and bands', () => {
  const eq = { bands: [{ id: 'b1', level: 2, colour: 'yellow', label: '' }, { id: 'b2', level: 4, colour: 'red', label: '' }],
    minibands: [], dumbbells: [4, 6, 8], kettlebells: [] };
  const lib = workout([block([item('curl', { load: { kg: 7, pair: true } }), item('row', { load: { bandLevel: 4 } }),
    item('pull', { load: { band: 'b7', bandLevel: 1 } }), item('press', { load: { band: 'b7' } }), item('squat')])],
  { id: 'st-test', source: 'library', name: null });
  const run = S.resolveLoads(lib, { equipment: eq });
  assert.deepEqual(run.blocks[0].items.map((it) => it.load), [{ kg: 6, pair: true }, { band: 'b2', bandLevel: 4 },
    { band: 'b1', bandLevel: 2 }, null, null]);
  assert.deepEqual(S.resolveLoads(lib).blocks[0].items.map((it) => it.load), [{ kg: 7, pair: true }, { bandLevel: 4 },
    { bandLevel: 1 }, null, null], 'nothing listed: the hints stay');
  const mine = S.resolveLoads(workout([block([item('curl', { load: { kg: 7 } })])]), { equipment: eq });
  assert.deepEqual(mine.blocks[0].items[0].load, { kg: 7, pair: false }, 'an own workout keeps its weights');
  assert.deepEqual(S.expandSteps(run, { equipment: eq }).filter((s) => s.kind === 'work').map((s) => s.target),
    S.expandSteps(lib, { equipment: eq }).filter((s) => s.kind === 'work').map((s) => s.target),
    'the same targets as the plan it came from');
  assert.equal(S.resolveLoads(null), null);
});

test('itemTarget: reps or seconds and the load, without a workout', () => {
  assert.deepEqual(S.itemTarget(S.validateItem(item('row', { reps: 12, load: { kg: 10, pair: true } }))),
    { reps: 12, sec: null, kg: 10, band: null, pair: true });
  assert.deepEqual(S.itemTarget(S.validateItem(timed('plank', 45))), { reps: null, sec: 45, kg: null, band: null, pair: false });
  assert.deepEqual(S.itemTarget(null), { reps: null, sec: null, kg: null, band: null, pair: false });
});

test('newStrengthId: sw- + base-36 time, +1 ms until free', () => {
  const now = 1764252000000;
  assert.equal(S.newStrengthId(now), `sw-${now.toString(36)}`);
  assert.equal(S.newStrengthId(now, [`sw-${now.toString(36)}`]), `sw-${(now + 1).toString(36)}`);
  assert.equal(S.newStrengthId(now, new Set([`sw-${now.toString(36)}`, `sw-${(now + 1).toString(36)}`])),
    `sw-${(now + 2).toString(36)}`);
  assert.ok(S.STRENGTH_ID_RE.test(S.newStrengthId(now)));
  assert.equal(S.newStrengthId(NaN), 'sw-0');
});

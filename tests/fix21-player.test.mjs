// 2.1 fix D-player — the integration check's PL-2 and PL-3: the rest's "what you did" load picker offers the rider's
// own equipment of the kind the exercise holds (his mini-bands for a mini-band exercise, his kettlebells for a
// kettlebell one, and for Kettlebell 15's goblet squat, which its workout resolves to the kettlebell) and logs a band
// as { level, colour }, as records copy it (PLAN §3.3) — js/ui/strength-live.js loadChoices(), drawn by
// js/ui/views/train.js; and UX §5.16 states the each-side rule of PL-1 (tests/integration-2-1.test.mjs pins the rule
// itself). Run: npm test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { strengthWorkoutById } from '../js/core/strength-library.js';
import { itemTarget, resolveLoads } from '../js/core/strength.js';
import { validateEquipment } from '../js/core/library.js';
import { StrengthRecorder } from '../js/train/strength-run.js';
import { loadChoices, playerModel } from '../js/ui/strength-live.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const T0 = Date.UTC(2026, 10, 28, 9, 0, 0);

/** The kit of the check: one long band, two mini-bands, dumbbells 4–10 kg in pairs, kettlebells of 12 and 16 kg. */
const KIT = validateEquipment({
  kinds: ['band', 'miniband', 'dumbbell', 'kettlebell'], props: ['mat'],
  bands: [{ id: 'b1', level: 4, colour: 'black', label: '' }],
  minibands: [{ id: 'm1', level: 2, colour: 'green', label: '' }, { id: 'm2', level: 3, colour: 'blue', label: '' }],
  dumbbells: [4, 6, 8, 10], pairs: true, kettlebells: [12, 16],
});

/** A library workout run as the player runs it (the plan as run, against the kit), rep sets ending by themselves. */
function run(id, equipment = KIT) {
  const clock = { now: T0 };
  const e = new StrengthRecorder({ now: () => clock.now });
  const planned = resolveLoads(strengthWorkoutById(id), { equipment });
  assert.ok(e.load(planned, { equipment, defaults: { prepSec: 10, repSets: 'auto' } }), `${id} loads`);
  e.start();
  return {
    e,
    until(pred, max = 1500) {
      const end = clock.now + max * 1000;
      while (clock.now < end && !pred(e.stats())) {
        clock.now += 250;
        e.tick(clock.now);
      }
      assert.ok(pred(e.stats()), 'reached');
      return e.stats();
    },
    choices(equip = equipment) { return loadChoices(e.stats().last, { equipment: equip, workout: e.workout }); },
  };
}
const restAfter = (ex, set = 1) => (s) => s.phase === 'rest' && s.last?.ex === ex && s.last.set === set;
const labels = (list) => list.map((c) => [c.label, c.pressed]);

/** A logged set of a library workout's item, as the engine logs it (its target resolved against the kit). */
function entryOf(id, ex, equipment = KIT) {
  const w = resolveLoads(strengthWorkoutById(id), { equipment });
  for (const [b, block] of w.blocks.entries()) {
    const k = block.items.findIndex((it) => it.ex === ex);
    if (k < 0) continue;
    const target = itemTarget(block.items[k], { equipment, workout: w });
    return { entry: { ex, block: b, item: k, set: 1, sets: 1, side: null, mode: block.items[k].mode, target,
      kg: target.kg, band: target.band, status: 'done' }, workout: w };
  }
  throw new Error(`${ex} is not in ${id}`);
}

test('a mini-band set offers his mini-bands, never the long band, and logs { level, colour } (PL-2, Band lower body)',
  () => {
    const r = run('st-band-lower');
    r.until(restAfter('banded-glute-bridge'));
    const c = r.choices();
    assert.equal(c.kind, 'miniband');
    assert.deepEqual(labels(c.own), [['Green · Light', false], ['Blue · Medium', true]], 'the medium mini-band logged');
    assert.deepEqual(c.own.map((x) => x.what), [{ band: { level: 2, colour: 'green' } },
      { band: { level: 3, colour: 'blue' } }], 'a band as records copy it: no id');
    assert.deepEqual(labels(c.levels), [['Extra light', false], ['Light', false], ['Medium', false], ['Heavy', false],
      ['Extra heavy', false]]);
    assert.ok(![...c.own, ...c.levels].some((x) => /Black/.test(x.label)), 'the long band is not offered');
    assert.deepEqual([c.kg, c.pair], [null, false]);

    // a pick logs the band as { level, colour } and carries it to the later bridge sets, never an id or a long band
    const fixed = r.e.fixLast(c.own[0].what);
    assert.deepEqual(fixed.band, { level: 2, colour: 'green' });
    const later = r.e.steps.filter((s) => s.kind === 'work' && s.ex === 'banded-glute-bridge' && s.set > 1);
    assert.equal(later.length, 2);
    for (const s of later) assert.deepEqual(s.target.band, { level: 2, colour: 'green' }, `set ${s.set}`);
    assert.deepEqual(labels(r.choices().own), [['Green · Light', true], ['Blue · Medium', false]]);
    // a level of its own (no band of his): the level chip, pressed
    r.e.fixLast(r.choices().levels[3].what);
    assert.deepEqual(r.e.stats().last.band, { level: 4, colour: null });
    assert.deepEqual(labels(r.choices().levels).filter(([, p]) => p), [['Heavy', true]]);
    assert.ok(r.choices().own.every((x) => !x.pressed));

    // the lateral walk (a mini-band, each side) and the band squat (a long band)
    r.until(restAfter('banded-lateral-walk'));
    assert.equal(r.e.stats().last.side, 'R', 'the right side ends the set');
    assert.deepEqual([r.choices().kind, labels(r.choices().own)], ['miniband',
      [['Green · Light', true], ['Blue · Medium', false]]]);
    const squat = entryOf('st-band-lower', 'banded-squat');
    const sq = loadChoices(squat.entry, { equipment: KIT, workout: squat.workout });
    assert.deepEqual([sq.kind, labels(sq.own), sq.own[0].what], ['band', [['Black · Heavy', true]],
      { band: { level: 4, colour: 'black' } }]);
  });

test('a kettlebell set offers his kettlebells; Kettlebell 15\'s goblet squat gets them too, Dumbbell full body\'s the '
  + 'dumbbells (PL-2)', () => {
  const r = run('st-kettlebell');
  r.until(restAfter('kettlebell-swing'));
  const swing = r.choices();
  assert.deepEqual([swing.kind, labels(swing.own), swing.own.map((x) => x.what)],
    ['kettlebell', [['12 kg', true], ['16 kg', false]], [{ kg: 12 }, { kg: 16 }]]);
  assert.deepEqual([swing.levels, swing.kg, swing.pair], [[], 12, false]);
  r.until(restAfter('goblet-squat'), 1500);
  const goblet = r.choices();
  assert.deepEqual([goblet.kind, labels(goblet.own)], ['kettlebell', [['12 kg', true], ['16 kg', false]]],
    'resolved to the kettlebell of its swings');

  // Dumbbell full body's goblet squat: his dumbbells (the nearest to 12 kg is 10)
  const d = entryOf('st-dumbbell', 'goblet-squat');
  const db = loadChoices(d.entry, { equipment: KIT, workout: d.workout });
  assert.deepEqual([db.kind, labels(db.own)], ['dumbbell', [['4 kg', false], ['6 kg', false], ['8 kg', false],
    ['10 kg', true]]]);
  // a pair of dumbbells reads as a pair
  const press = entryOf('st-dumbbell', 'dumbbell-floor-press');
  const pr = loadChoices(press.entry, { equipment: KIT, workout: press.workout });
  assert.deepEqual([pr.kind, pr.pair, labels(pr.own)], ['dumbbell', true, [['2 × 4 kg', false], ['2 × 6 kg', false],
    ['2 × 8 kg', true], ['2 × 10 kg', false]]]);
  assert.deepEqual(pr.own[2].what, { kg: 8 });
});

test('with no kettlebell listed: the swing offers none (never his dumbbells), the goblet squat the dumbbells it holds',
  () => {
    const kit = { ...KIT, kettlebells: [] };
    const s = entryOf('st-kettlebell', 'kettlebell-swing', kit);
    const swing = loadChoices(s.entry, { equipment: kit, workout: s.workout });
    assert.deepEqual([swing.kind, swing.own, swing.kg], ['kettlebell', [], 12], 'the hint, and the stepper alone');
    const g = entryOf('st-kettlebell', 'goblet-squat', kit);
    assert.equal(g.entry.kg, 10, 'itemTarget: the dumbbells answer');
    const goblet = loadChoices(g.entry, { equipment: kit, workout: g.workout });
    assert.deepEqual([goblet.kind, labels(goblet.own).at(-1)], ['dumbbell', ['10 kg', true]]);
    // and with no equipment at all: the kind still comes from the exercise
    const bare = loadChoices(s.entry, { equipment: null, workout: s.workout });
    assert.deepEqual([bare.kind, bare.own], ['kettlebell', []]);
  });

test('your own exercises: a mini-band one offers the mini-bands, a kettlebell one the kettlebells (PL-2)', () => {
  const workout = {
    id: 'sw-test', name: 'Test', source: 'custom', intensity: 'steady', note: '', lang: 'en',
    blocks: [{ kind: 'main', format: 'sets', rounds: 1, roundRestSec: 0, items: [
      { ex: 'cx-clam', mode: 'reps', reps: 12, sec: null, sets: 2, restSec: 30, load: { band: 'm2', bandLevel: 3 },
        perSide: true },
      { ex: 'cx-halo', mode: 'reps', reps: 10, sec: null, sets: 2, restSec: 30, load: { kg: 8, pair: false },
        perSide: false },
    ] }],
    exercises: [
      { id: 'cx-clam', name: 'Clamshell', equip: 'miniband', fig: 'glute-bridge' },
      { id: 'cx-halo', name: 'Halo', equip: 'kettlebell', fig: 'goblet-squat' },
    ],
  };
  const clam = { ex: 'cx-clam', block: 0, item: 0, kg: null, band: { level: 3, colour: 'blue' }, target: null };
  const c = loadChoices(clam, { equipment: KIT, workout });
  assert.deepEqual([c.kind, labels(c.own)], ['miniband', [['Green · Light', false], ['Blue · Medium', true]]]);
  const halo = { ex: 'cx-halo', block: 0, item: 1, kg: 8, band: null, target: { kg: 8, pair: false } };
  const k = loadChoices(halo, { equipment: KIT, workout });
  assert.deepEqual([k.kind, labels(k.own)], ['kettlebell', [['12 kg', false], ['16 kg', false]]]);
  // the item's band id decides as strength.js resolveBand does: an 'm…' band is a mini-band
  const byId = loadChoices({ ...clam, ex: 'banded-squat', item: 0 },
    { equipment: KIT, workout: { ...workout, blocks: [{ ...workout.blocks[0], items: [{ ...workout.blocks[0].items[0],
      ex: 'banded-squat' }] }] } });
  assert.equal(byId.kind, 'miniband');
});

test('loadChoices: a set with no load, or nothing logged, offers nothing; imperial labels; two bands alike', () => {
  for (const e of [null, undefined, {}, { ex: '' }, { ex: 'push-up', kg: null, band: null },
    { ex: 'push-up', kg: 0, band: null }, { ex: 'banded-squat', band: { colour: 'red' } }]) {
    assert.equal(loadChoices(e, { equipment: KIT }), null, JSON.stringify(e));
  }
  const lb = loadChoices({ ex: 'bicep-curl', kg: 6, target: { kg: 6, pair: true } }, { equipment: KIT,
    units: 'imperial' });
  assert.deepEqual(labels(lb.own)[1], ['2 × 13.2 lb', true], 'through fmtLoad');
  // two red mediums: one pressed, the first
  const twins = { ...KIT, bands: [{ id: 'b1', level: 3, colour: 'red', label: '' },
    { id: 'b2', level: 3, colour: 'red', label: '' }] };
  const t2 = loadChoices({ ex: 'banded-squat', kg: null, band: { level: 3, colour: 'red' } }, { equipment: twins });
  assert.deepEqual(labels(t2.own), [['Red · Medium', true], ['Red · Medium', false]]);
  // a band of his without a colour reads as its level, and is the one pressed (not the level chip as well)
  const plain = { ...KIT, bands: [{ id: 'b1', level: 3, colour: null, label: '' }] };
  const t3 = loadChoices({ ex: 'banded-squat', kg: null, band: { level: 3, colour: null } }, { equipment: plain });
  assert.deepEqual([labels(t3.own), labels(t3.levels).filter(([, p]) => p)], [[['Medium band', true]], []]);
});

test('the "what you did" chip reads a pair as a pair, as the picker it opens does (D-player check)', () => {
  // a logged set keeps no pair of its own (its target says it): the chip read "8 kg" over a picker of "2 × 8 kg"
  const r = run('st-dumbbell');
  const chip = () => playerModel(r.e.stats(), { workout: r.e.workout }).did.load;
  const pressed = () => r.choices().own.filter((x) => x.pressed).map((x) => x.label);
  r.until(restAfter('goblet-squat'));
  assert.deepEqual([chip(), pressed()], ['10 kg', ['10 kg']], 'one dumbbell');
  r.until(restAfter('dumbbell-floor-press'));
  assert.deepEqual([chip(), pressed()], ['2 × 8 kg', ['2 × 8 kg']], 'a pair');
  r.e.fixLast(r.choices().own[3].what);
  assert.deepEqual([chip(), pressed()], ['2 × 10 kg', ['2 × 10 kg']], 'a pick keeps the pair');
  // a band, as before
  const b = run('st-band-lower');
  b.until(restAfter('banded-glute-bridge'));
  assert.equal(playerModel(b.e.stats(), { workout: b.e.workout }).did.load, 'Blue · Medium');
});

test('the view offers what loadChoices() says: no list of its own, no band id (js/ui/views/train.js)', () => {
  const src = read('js/ui/views/train.js');
  const from = src.indexOf('  function openLoadPicker() {');
  assert.ok(from > 0);
  const body = src.slice(from, src.indexOf('\n  }\n', from));
  assert.match(body, /live\.loadChoices\(e, \{ equipment: lib\?\.equipment \?\? null, workout, units: units\(\) \}\)/);
  assert.doesNotMatch(body, /equipment\??\.(bands|minibands|dumbbells|kettlebells)/, 'the kind is loadChoices\'');
  assert.doesNotMatch(body, /\bid: b\.id\b|band\.id/, 'a band is logged without its id');
  assert.match(body, /pick\(c\.what\)/);
});

test('UX §5.16 says the each-side rule: the figure\'s own side, mirrored for Left, the side plank for Right (PL-3)',
  () => {
    const ux = read('docs/UX_SPEC.md');
    const from = ux.indexOf('\n### 5.16 ');
    const to = ux.indexOf('\n### 5.17 ', from);
    assert.ok(from > 0 && to > from);
    const s = ux.slice(from, to).replace(/\s+/g, ' ');
    for (const old of ['second side is mirrored', 'right side is drawn mirrored', 'faces you like a mirror',
      'a front view mirrored', 'a front view for Right', 'the figure mirrored in its start pose']) {
      assert.ok(!s.includes(old), old);
    }
    const sub = (n) => s.slice(s.indexOf(`#### 5.16.${n} `), s.indexOf(`#### 5.16.${n + 1} `));
    assert.match(sub(3), /"Left" shows the figure working its left side/);
    assert.match(sub(3), /the band lateral walk, which leads with its right leg — and so mirrored for Left; the side/);
    assert.match(sub(3), /plank, held on its left forearm, mirrored for Right/);
    assert.match(sub(5), /start pose for the right side \(§5\.16\.3's rule: as drawn, the side plank mirrored\)/);
    assert.match(sub(6), /your mini-bands for a mini-band exercise/);
    assert.match(sub(6), /your kettlebells for a kettlebell exercise/);
    assert.match(sub(13), /mirrored for Left, the side plank for Right/);
  });

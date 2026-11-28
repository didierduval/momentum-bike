// 2.1 integration: what the merge of the 2.1 packages changed in files no 2.1 package owns, pinned here so the
// packages' own test files keep one editor each (PLAN §1.0 rule 8). Run: npm test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CATALOGUE, exerciseById } from '../js/core/exercises.js';
import { strengthWorkoutById } from '../js/core/strength-library.js';
import { figureById } from '../js/figure/poses.js';
import { itemTarget, resolveLoads } from '../js/core/strength.js';
import { StrengthRecorder } from '../js/train/strength-run.js';
import { mirrorFor, playerModel } from '../js/ui/strength-live.js';

const T0 = Date.UTC(2026, 10, 28, 8, 0, 0);

/** A workout run on a fake clock, as tests/strength-ui-logic.test.mjs runs one. */
function engine(id) {
  const clock = { now: T0 };
  const e = new StrengthRecorder({ now: () => clock.now });
  assert.ok(e.load(strengthWorkoutById(id), { defaults: { prepSec: 10 } }), `${id} loads`);
  e.start();
  return {
    until(pred, max = 900) {
      const end = clock.now + max * 1000;
      while (clock.now < end && !pred(e.stats())) {
        clock.now += 250;
        e.tick(clock.now);
      }
      assert.ok(pred(e.stats()), 'reached');
      return this;
    },
    m() { return playerModel(e.stats(), { workout: e.workout }); },
  };
}

test('each side: the figure works the side the pill names (a side view is mirrored for Left, a front view for Right)',
  () => {
    assert.deepEqual([mirrorFor('L', 'side'), mirrorFor('R', 'side'), mirrorFor('L', 'front'), mirrorFor('R', 'front')],
      [true, false, false, true]);
    for (const side of [null, undefined, '', 'X']) {
      assert.equal(mirrorFor(side, 'side'), false, String(side));
      assert.equal(mirrorFor(side, 'front'), false, String(side));
    }
    // every each-side exercise has a figure in the catalogue's view, so the rule can tell the two apart
    const perSide = CATALOGUE.filter((x) => x.perSide);
    assert.ok(perSide.length >= 9, 'the each-side exercises of 2.0 and 2.1');
    for (const x of perSide) assert.equal(figureById(x.fig)?.view ?? 'side', x.view, x.id);

    // a side view in the player: Stretch after riding's hamstring stretch, left then right
    const r = engine('st-stretch');
    const work = (side) => (s) => s.step?.kind === 'work' && s.step.ex === 'hamstring-stretch' && s.step.side === side;
    r.until(work('L'));
    assert.deepEqual([r.m().side, r.m().stage.mirror], ['L', true]);
    r.until(work('R'));
    assert.deepEqual([r.m().side, r.m().stage.mirror], ['R', false]);
    assert.equal(exerciseById('hamstring-stretch').view, 'side');

    // a front view: Core 10's side plank, left as drawn and right mirrored (2.0's rule, kept for a front view)
    const c = engine('st-core-10');
    const plank = (side) => (s) => s.step?.kind === 'work' && s.step.ex === 'side-plank' && s.step.side === side;
    c.until(plank('L'));
    assert.deepEqual([c.m().side, c.m().stage.mirror], ['L', false]);
    c.until(plank('R'));
    assert.deepEqual([c.m().side, c.m().stage.mirror], ['R', true]);
  });

test('a "dumbbell or kettlebell" exercise holds the kind the rest of its workout uses (F1 check, Kettlebell 15)', () => {
  const kit = { kinds: ['dumbbell', 'kettlebell'], props: [], bands: [], minibands: [], dumbbells: [4, 6, 8, 10],
    pairs: true, kettlebells: [12] };
  const goblet = (id) => resolveLoads(strengthWorkoutById(id), { equipment: kit }).blocks
    .flatMap((b) => b.items).find((it) => it.ex === 'goblet-squat');
  assert.deepEqual(goblet('st-kettlebell').load, { kg: 12, pair: false }, 'the 12 kg kettlebell of the swings');
  assert.deepEqual(goblet('st-dumbbell').load, { kg: 10, pair: false }, 'a dumbbell workout: the nearest dumbbell');
  // the page and the player read itemTarget, which snaps the same way
  const w = strengthWorkoutById('st-kettlebell');
  const item = w.blocks.flatMap((b) => b.items).find((it) => it.ex === 'goblet-squat');
  assert.equal(itemTarget(item, { equipment: kit, workout: w }).kg, 12);
  // with no kettlebell listed, the dumbbells answer, as before
  const dumbbellsOnly = { ...kit, kinds: ['dumbbell'], kettlebells: [] };
  assert.equal(itemTarget(item, { equipment: dumbbellsOnly, workout: w }).kg, 10);
});

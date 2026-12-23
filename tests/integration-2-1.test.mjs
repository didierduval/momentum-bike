// 2.1 integration: what the merge of the 2.1 packages changed in files no 2.1 package owns, pinned here so the
// packages' own test files keep one editor each (PLAN §1.0 rule 8). Run: npm test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CATALOGUE, exerciseById } from '../js/core/exercises.js';
import { strengthWorkoutById } from '../js/core/strength-library.js';
import { figureById } from '../js/figure/poses.js';
import { itemTarget, resolveLoads } from '../js/core/strength.js';
import { StrengthRecorder } from '../js/train/strength-run.js';
import { DRAWN_SIDES, mirrorFor, playerModel } from '../js/ui/strength-live.js';
import { WORKING as WORKING_2_12 } from './figure-checks-2-12.mjs';

const T0 = Date.UTC(2026, 10, 28, 8, 0, 0);

/** A workout run on a fake clock, as tests/strength-ui-logic.test.mjs runs one (repSets 'auto': rep sets end by
 * themselves, so the clock alone runs a workout through). */
function engine(id, defaults = {}) {
  const clock = { now: T0 };
  const e = new StrengthRecorder({ now: () => clock.now });
  assert.ok(e.load(strengthWorkoutById(id), { defaults: { prepSec: 10, ...defaults } }), `${id} loads`);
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
    m(opts = {}) { return playerModel(e.stats(), { workout: e.workout, ...opts }); },
  };
}

// 2.1 fix D-player (PL-1): the side pill names the figure's own side everywhere — "Left" shows the figure working its
// left side — so a figure is mirrored when the named side is not the one its drawing works (strength-live DRAWN_SIDES).
// The first integration rule went by the view (a front view mirrored for Right), which drew the band lateral walk,
// a front view led by its right leg, stepping out with the right leg under "Left".

test('each side: every each-side figure pinned — mirrored for the side it is not drawn on (2.1 fix D-player, PL-1)',
  () => {
    // the table lists every each-side exercise's figure, and only those
    const perSide = CATALOGUE.filter((x) => x.perSide);
    assert.ok(perSide.length >= 9, 'the each-side exercises of 2.0 and 2.1');
    assert.deepEqual([...new Set(perSide.map((x) => x.fig))].sort(), Object.keys(DRAWN_SIDES).sort());
    // [Left, Right] → mirrored?
    const pins = {
      'reverse-lunge': [true, false], 'side-plank': [false, true], 'dead-bug': [true, false],
      'bird-dog': [true, false], 'worlds-greatest-stretch': [true, false],
      'kneeling-hip-flexor-stretch': [true, false], 'hamstring-stretch': [true, false],
      'banded-lateral-walk': [true, false], 'one-arm-dumbbell-row': [true, false],
      // 2.8 (each drawn on its right; tests/figure-checks-2-8.mjs reads the working limb too)
      'single-leg-glute-bridge': [true, false], 'lateral-lunge': [true, false], 'bicycle-crunch': [true, false],
      'russian-twist': [true, false], 'donkey-kick': [true, false], 'banded-pallof-press': [true, false],
      'split-squat': [true, false], 'single-leg-romanian-deadlift': [true, false],
      'lying-toe-taps': [true, false],   // 4.20: the near leg taps
      // 2.12: every one-sided stretch is drawn on its right, the tree pose standing on its left (figure-checks-2-12.mjs)
      ...Object.fromEntries(Object.keys(WORKING_2_12).map((fig) => [fig, DRAWN_SIDES[fig] === 'R' ? [true, false]
        : [false, true]])),
    };
    assert.deepEqual(Object.keys(pins).sort(), Object.keys(DRAWN_SIDES).sort());
    for (const [fig, pin] of Object.entries(pins)) {
      assert.deepEqual([mirrorFor('L', fig), mirrorFor('R', fig)], pin, fig);
    }
    // no side (a set that is not one side): as drawn, whatever the figure
    for (const side of [null, undefined, '', 'X']) {
      for (const fig of ['side-plank', 'banded-lateral-walk', 'hamstring-stretch', 'bodyweight-squat', null]) {
        assert.equal(mirrorFor(side, fig), false, `${String(side)} ${fig}`);
      }
    }
    // a figure that works both sides alike (your own each-side exercise "Looks like" one) counts as drawn on its right
    for (const fig of ['bodyweight-squat', 'jumping-jack', 'cx-unknown', '', null, undefined, '__proto__',
      'constructor']) {
      assert.deepEqual([mirrorFor('L', fig), mirrorFor('R', fig)], [true, false], String(fig));
    }
  });

test('each side: the side each figure is drawn on, read from its drawing (the rig\'s near limbs are its right side)',
  () => {
    const at = (fig, u) => figureById(fig).solve(u).P;
    const travel = (fig, point) => {   // how far a body point moves over the loop
      const xs = [], ys = [];
      for (let k = 0; k < 48; k += 1) {
        const p = at(fig, k / 48)[point];
        xs.push(p[0]);
        ys.push(p[1]);
      }
      return Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
    };
    const moves = (fig, point) => (travel(fig, `${point}N`) > travel(fig, `${point}F`) + 1 ? 'N' : 'F');
    // the limb that names each figure's side, N (near) or F (far)
    const named = {
      'reverse-lunge': at('reverse-lunge', 0.55).ankleN[0] > at('reverse-lunge', 0.55).ankleF[0] + 20 ? 'N' : 'F',
      'side-plank': at('side-plank', 0).elbowF[1] < 6 && at('side-plank', 0).elbowN[1] > 40 ? 'F' : 'N',
      'dead-bug': moves('dead-bug', 'ankle'),
      'lying-toe-taps': moves('lying-toe-taps', 'ankle'),
      'bird-dog': moves('bird-dog', 'ankle'),
      'worlds-greatest-stretch': at('worlds-greatest-stretch', 0).ankleN[0] > at('worlds-greatest-stretch', 0).ankleF[0]
        && moves('worlds-greatest-stretch', 'wrist') === 'N' ? 'N' : 'F',
      'kneeling-hip-flexor-stretch': at('kneeling-hip-flexor-stretch', 0).kneeN[1]
        < at('kneeling-hip-flexor-stretch', 0).kneeF[1] - 10 ? 'N' : 'F',
      'hamstring-stretch': at('hamstring-stretch', 0).ankleN[1] > at('hamstring-stretch', 0).ankleF[1] + 30 ? 'N' : 'F',
      'banded-lateral-walk': moves('banded-lateral-walk', 'ankle'),
      'one-arm-dumbbell-row': moves('one-arm-dumbbell-row', 'wrist'),
      // 2.8: the planted foot of the bridge (the free leg moves), the bending knee of the lunge, the knee that comes in
      // on the bicycle, the side the Russian twist turns to (a twist below 0 brings the far shoulder forward)
      'single-leg-glute-bridge': moves('single-leg-glute-bridge', 'ankle') === 'F' ? 'N' : 'F',
      'lateral-lunge': at('lateral-lunge', 0.4).kneeN[0] < at('lateral-lunge', 0).kneeN[0] - 5 ? 'N' : 'F',
      'bicycle-crunch': figureById('bicycle-crunch').solve(0.4).J.hipN > figureById('bicycle-crunch').solve(0.4).J.hipF + 40
        ? 'N' : 'F',
      'russian-twist': figureById('russian-twist').solve(0.4).J.twist < -10 ? 'N' : 'F',
      // 2.8.1: the leg that kicks, the side the band is tied to (the image's left is the figure's right), the front
      // foot of the split squat, the standing leg of the one-leg deadlift (the other rises behind)
      'donkey-kick': moves('donkey-kick', 'ankle'),
      'banded-pallof-press': figureById('banded-pallof-press').props.find((p) => p.type === 'post').x < 0 ? 'N' : 'F',
      'split-squat': at('split-squat', 0.4).ankleN[0] > at('split-squat', 0.4).ankleF[0] + 20 ? 'N' : 'F',
      'single-leg-romanian-deadlift': moves('single-leg-romanian-deadlift', 'ankle') === 'F' ? 'N' : 'F',
      // 2.12: the stretched limb, as tests/figure-checks-2-12.mjs reads it
      ...Object.fromEntries(Object.entries(WORKING_2_12).map(([fig, read]) => [fig, read((u) => figureById(fig).solve(u))])),
    };
    assert.deepEqual(Object.keys(named).sort(), Object.keys(DRAWN_SIDES).sort());
    for (const [fig, limb] of Object.entries(named)) assert.equal(DRAWN_SIDES[fig], limb === 'N' ? 'R' : 'L', fig);
    // the walk leads with its right leg out to its right: the near ankle (the image's left in a front view) moves left
    assert.equal(figureById('banded-lateral-walk').view, 'front');
    assert.ok(at('banded-lateral-walk', 0.35).ankleN[0] < at('banded-lateral-walk', 0).ankleN[0] - 8);
    assert.equal(figureById('side-plank').view, 'front');
  });

test('each side in the player: the stage and the next-up still work the named side, left then right (PL-1)', () => {
  const work = (ex, side) => (s) => s.step?.kind === 'work' && s.step.ex === ex && s.step.side === side
    && s.phase === 'work';
  // a side view: Stretch after riding's hamstring stretch, left mirrored, right as drawn
  const r = engine('st-stretch');
  r.until(work('hamstring-stretch', 'L'));
  assert.deepEqual([r.m().side, r.m().stage.mirror], ['L', true]);
  r.until(work('hamstring-stretch', 'R'));
  assert.deepEqual([r.m().side, r.m().stage.mirror], ['R', false]);
  assert.equal(exerciseById('hamstring-stretch').view, 'side');

  // the side plank, held on its left forearm: left as drawn — also the rest's next-up still before it and, in
  // landscape, the stage that shows it (D-player check: the walk below cannot tell a figure looked up from one left
  // out, both read as drawn on their right) — right mirrored (the switch shows the right side's)
  const c = engine('st-core-10');
  c.until((s) => s.phase === 'rest' && s.next?.ex === 'side-plank' && s.next.side === 'L');
  assert.deepEqual([c.m().nextUp.ex, c.m().nextUp.mirror], ['side-plank', false]);
  const wide = c.m({ width: 844, height: 390 }).stage;
  assert.deepEqual([wide.show, wide.fig, wide.mirror], [true, 'side-plank', false]);
  c.until(work('side-plank', 'L'));
  assert.deepEqual([c.m().side, c.m().stage.mirror], ['L', false]);
  c.until((s) => s.phase === 'switch');
  assert.deepEqual([c.m().phase, c.m().side, c.m().stage.mirror], ['switch', 'R', true]);
  c.until(work('side-plank', 'R'));
  assert.deepEqual([c.m().side, c.m().stage.mirror], ['R', true]);

  // the band lateral walk, a front view drawn leading with its right leg: left mirrored, right as drawn — in the
  // rest's next-up still before it, on the stage, and on the switch between its sides (rep sets that end by themselves)
  const b = engine('st-band-lower', { repSets: 'auto' });
  b.until((s) => s.phase === 'rest' && s.next?.ex === 'banded-lateral-walk' && s.next.side === 'L', 1500);
  assert.deepEqual([b.m().nextUp.ex, b.m().nextUp.mirror], ['banded-lateral-walk', true]);
  assert.deepEqual([b.m({ width: 844, height: 390 }).stage.show, b.m({ width: 844, height: 390 }).stage.mirror],
    [true, true]);
  b.until(work('banded-lateral-walk', 'L'), 1500);
  assert.deepEqual([b.m().side, b.m().sideLabel, b.m().stage.mirror], ['L', 'Left', true]);
  b.until((s) => s.phase === 'switch' && s.next?.ex === 'banded-lateral-walk', 1500);
  assert.deepEqual([b.m().side, b.m().stage.mirror], ['R', false]);
  b.until(work('banded-lateral-walk', 'R'), 1500);
  assert.deepEqual([b.m().side, b.m().sideLabel, b.m().stage.mirror], ['R', 'Right', false]);
  assert.equal(exerciseById('banded-lateral-walk').view, 'front');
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

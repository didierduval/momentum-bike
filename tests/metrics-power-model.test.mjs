// Unit tests for the power model (js/ride/power-model.js via metrics.js): every test vector of
// CONTRACT_CHANGES §4.2 (D7) — level factor, estimated power, inverse cadence and the bike recipe.
// Run: node --test tests/metrics-power-model.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as m from '../js/ride/metrics.js';

const fix = (v, d) => v.toFixed(d);

test('levelFactor: k(1) = 0.6000, k(8) = 1.0019, k(16) = 1.8000 (N = 16)', () => {
  assert.equal(fix(m.levelFactor(1), 4), '0.6000');
  assert.equal(fix(m.levelFactor(8), 4), '1.0019');
  assert.equal(fix(m.levelFactor(16), 4), '1.8000');
  assert.equal(m.levelFactor(16, 16), m.levelFactor(32, 16), 'clamped to N');
  assert.equal(m.levelFactor(0), m.levelFactor(1), 'clamped to 1');
  assert.equal(fix(m.levelFactor(32, 32), 4), '1.8000', 'any N spans 0.60 … 1.80');
  assert.equal(m.levelFactor(null), null);
});

test('baseline B(80) = 147.73', () => {
  assert.equal(fix(m.baselinePower(80), 2), '147.73');
  assert.equal(m.baselinePower(null), null);
});

test('estimatePower vectors', () => {
  const cases = [
    [[80, 8], '148.00'], [[90, 8], '180.65'], [[60, 1], '54.00'], [[100, 16], '387.72'], [[85, 12], '219.85'],
    [[80, 8, { calibrationPct: 120 }], '177.60'], [[70, 4, { calibrationPct: 80 }], '70.33'],
  ];
  for (const [[c, l, opts], want] of cases) assert.equal(fix(m.estimatePower(c, l, opts), 2), want, `(${c}, ${l})`);
  assert.equal(m.estimatePower(15, 8), 0, 'below ~17 rpm the model is clamped to 0');
  assert.equal(m.estimatePower(0, 8), 0);
  assert.equal(m.estimatePower(null, 8), null, 'null cadence → null');
  assert.equal(m.estimatePower(80, null), null);
  assert.ok(m.estimatePower(80, 9) > m.estimatePower(80, 8), 'monotonic in level');
});

test('cadenceForPower vectors (inverse of B·k·cal)', () => {
  assert.equal(fix(m.cadenceForPower(150, 9), 3), '77.233');
  assert.equal(fix(m.cadenceForPower(180, 9), 3), '85.998');
  assert.equal(fix(m.cadenceForPower(150, 8), 3), '80.635');
  assert.equal(fix(m.cadenceForPower(180, 8), 3), '89.807');
  assert.equal(m.cadenceForPower(0, 8), null);
  assert.equal(m.cadenceForPower(-5, 8), null);
  assert.equal(m.cadenceForPower(null, 8), null);
  for (const [w, l, cal] of [[150, 8, 100], [222, 3, 80], [90, 16, 135]]) {
    const c = m.cadenceForPower(w, l, { calibrationPct: cal });
    assert.ok(Math.abs(m.estimatePower(c, l, { calibrationPct: cal }) - w) < 1e-9, 'round trip');
  }
});

test('powerRecipe: Z3 150–180 W (FTP 200) → level 9 at 78–85 rpm; level 8 at 81–89 rpm', () => {
  assert.equal(fix(m.estimatePower(80, 9), 2), '159.25');
  assert.equal(fix(m.estimatePower(80, 10), 2), '171.35');
  const r = m.powerRecipe({ lowW: 150, highW: 180 }, { currentLevel: 8 });
  assert.equal(r.suggestedLevel, 9);
  assert.deepEqual(r.suggested, { level: 9, lowRpm: 78, highRpm: 85, feasible: true });
  assert.deepEqual(r.current, { level: 8, lowRpm: 81, highRpm: 89, feasible: true });
});

test('powerRecipe: Z5 262.5–300 W (FTP 250) → level 16 at 80–85 rpm; level 8 infeasible', () => {
  const r = m.powerRecipe(m.targetBand(5, 250), { currentLevel: 8 });
  assert.equal(r.suggestedLevel, 16);
  assert.deepEqual(r.suggested, { level: 16, lowRpm: 80, highRpm: 85, feasible: true });
  assert.equal(fix(m.cadenceForPower(262.5, 8), 1), '112.3');
  assert.equal(fix(m.cadenceForPower(300, 8), 1), '121.5');
  assert.deepEqual(r.current, { level: 8, lowRpm: 113, highRpm: 110, feasible: false });
});

test('powerRecipe: Z2 110–150 W (FTP 200) → level 6 at 74–87 rpm; level 8 at 68–80 rpm', () => {
  const r = m.powerRecipe(m.targetBand(2, 200), { currentLevel: 8 });
  assert.equal(r.suggestedLevel, 6);
  assert.deepEqual(r.suggested, { level: 6, lowRpm: 74, highRpm: 87, feasible: true });
  assert.deepEqual(r.current, { level: 8, lowRpm: 68, highRpm: 80, feasible: true });
});

test('powerRecipe: Z1 0–110 W (FTP 200) → level 1 at 50–90 rpm; level 8 at 50–67 rpm', () => {
  assert.equal(fix(m.estimatePower(80, 1), 2), '88.64');
  const r = m.powerRecipe(m.targetBand(1, 200), { currentLevel: 8 });
  assert.equal(r.suggestedLevel, 1);
  assert.equal(fix(m.cadenceForPower(110, 1), 2), '90.89');
  assert.deepEqual(r.suggested, { level: 1, lowRpm: 50, highRpm: 90, feasible: true });
  assert.equal(fix(m.cadenceForPower(110, 8), 2), '67.26');
  assert.deepEqual(r.current, { level: 8, lowRpm: 50, highRpm: 67, feasible: true });
});

test('powerRecipe: Z1 0–66 W (FTP 120) → level 1 at 50–67 rpm; level 8 is 50–50, infeasible', () => {
  const r = m.powerRecipe(m.targetBand(1, 120), { currentLevel: 8 });
  assert.equal(r.suggestedLevel, 1);
  assert.equal(fix(m.cadenceForPower(66, 1), 2), '67.33');
  assert.deepEqual(r.suggested, { level: 1, lowRpm: 50, highRpm: 67, feasible: true });
  assert.equal(fix(m.cadenceForPower(66, 8), 2), '50.42');
  assert.deepEqual(r.current, { level: 8, lowRpm: 50, highRpm: 50, feasible: false });
});

test('powerRecipe: ties go to the lower level; calibration and level count are honoured', () => {
  const mid = (m.estimatePower(80, 4) + m.estimatePower(80, 5)) / 2;
  assert.equal(m.powerRecipe({ lowW: mid - 10, highW: mid + 10 }).suggestedLevel, 4);
  const r = m.powerRecipe({ lowW: 150, highW: 180 }, { calibrationPct: 150, levels: 8, currentLevel: null });
  assert.equal(r.current, null, 'no current level → no current range');
  assert.ok(r.suggestedLevel >= 1 && r.suggestedLevel <= 8);
  assert.ok(m.estimatePower(80, r.suggestedLevel, { calibrationPct: 150, levels: 8 }) > 0);
  assert.equal(m.powerRecipe(null), null);
});

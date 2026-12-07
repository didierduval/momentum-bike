// 2.17.0 (UX_SPEC §7.47): a session part's sheet — change the part in place (js/core/combo.js setPart: validated,
// only when the part is still the one the sheet showed), and "Edit a copy" of a library workout, whose editor address
// carries the session and the part (js/ui/views/edit.js editRoute: `&combo=<id>&part=<index>`, with `&from=` only).
// Fixtures use the name "Sam". Run: npm test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setPart, validateCombo } from '../js/core/combo.js';
import { editRoute } from '../js/ui/views/edit.js';

const sam = (parts) => validateCombo({ id: 'cm-sam', name: "Sam's mix", parts, createdAt: 1, updatedAt: 1 });
const ride = (min) => ({ type: 'ride', sec: min * 60 });
const strength = (id = 'st-core-10') => ({ type: 'strength', id });
const out = (min, sport = 'run') => ({ type: 'outdoor', sport, sec: min * 60 });

test('setPart: a part changes in its place, validated; the others stay', () => {
  const c = sam([ride(60), strength('st-7min'), strength('sw-sam-stretch')]);
  const r = setPart(c, 0, ride(45));
  assert.equal(r.changed, true);
  assert.deepEqual(r.combo.parts, [ride(45), strength('st-7min'), strength('sw-sam-stretch')]);
  assert.deepEqual(c.parts[0], ride(60), 'the session given is not changed');
  assert.deepEqual(setPart(c, 1, out(30, 'walk')).combo.parts[1], out(30, 'walk'), 'a workout can become a walk');
  assert.deepEqual(setPart(c, 2, { type: 'outdoor', sport: 'run', sec: 1234 }).combo.parts[2], out(20), 'rounded');
});

test('setPart: nothing changes for a bad index, a bad part, the same part, or a part changed meanwhile', () => {
  const c = sam([ride(60), strength('st-7min')]);
  assert.equal(setPart(c, 2, ride(10)).changed, false, 'no part 3');
  assert.equal(setPart(c, -1, ride(10)).changed, false);
  assert.equal(setPart(c, 0, { type: 'session', id: 'cm-x' }).changed, false, 'no session inside a session');
  assert.equal(setPart(c, 0, { type: 'outdoor', sport: 'swim', sec: 600 }).changed, false);
  assert.equal(setPart(c, 0, ride(60)).changed, false, 'the same part');
  assert.equal(setPart(c, 1, strength('sw-copy'), { only: strength('st-core-10') }).changed, false,
    'the part is no longer the one the sheet showed');
  const ok = setPart(c, 1, strength('sw-copy'), { only: strength('st-7min') });
  assert.equal(ok.changed, true);
  assert.deepEqual(ok.combo.parts[1], strength('sw-copy'));
  assert.equal(setPart(null, 0, ride(10)).changed, false);
});

test('#/edit for a session part\'s "Edit a copy": the session and the part travel with a library workout\'s copy only', () => {
  assert.deepEqual(editRoute('new', { kind: 'strength', from: 'st-7min', combo: 'cm-sam', part: '1' }).combo,
    { id: 'cm-sam', part: 1 });
  assert.equal(editRoute('new', { kind: 'strength', from: 'st-7min' }).combo, null, 'a plain copy');
  assert.equal(editRoute('new', { kind: 'strength', combo: 'cm-sam', part: '1' }).combo, null, 'not a copy');
  assert.equal(editRoute('sw-sam1', { combo: 'cm-sam', part: '1' }).combo, null, 'your own workout is edited in place');
  assert.equal(editRoute('new', { from: 'st-7min', combo: 'sam', part: '1' }).combo, null, 'not a session id');
  assert.equal(editRoute('new', { from: 'st-7min', combo: 'cm-sam', part: 'x' }).combo, null, 'not a part');
  assert.equal(editRoute('new', { from: 'st-7min', combo: 'cm-sam' }).combo, null, 'no part');
  assert.equal(editRoute('new', { from: 'st-7min', combo: 'cm-sam', part: '1' }).key, 'new:st-7min:',
    'the copy keeps its kept-draft key');
});

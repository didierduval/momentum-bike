// Unit tests for js/train/run-cursor.js (2.0 F3: one-part runs; 2.4 extends it to sessions; ARCHITECTURE §10 D36, D45,
// PLAN §3.6, CONTRACT_CHANGES §5.13): the run id, the phases ready → part → transition → … → done, results per part,
// skip and stop, purity (a cursor is never changed in place), the stored cursor read back. Run:
// node --test tests/run-cursor.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  RUN_KIND, RUN_VERSION, RUN_PHASES, PART_STATUSES, PART_KINDS, RUN_MAX_PARTS, newRunId, startRun, currentPart,
  beginPart, partDone, skipPart, stopRun, snapshotRun, restoreRun,
} from '../js/train/run-cursor.js';

const NOW = Date.UTC(2026, 10, 27, 17, 0, 0);
const workout = { id: 'st-core-10', name: null, blocks: [] };
const one = () => startRun({ parts: [{ kind: 'strength', workout }] }, { now: NOW });
const three = () => startRun({ id: 'cm-x', name: 'Morning combo', parts: [{ kind: 'bike', goal: { type: 'time', sec: 1800 } },
  { kind: 'strength', workout }, { kind: 'strength', workout }] }, { now: NOW, idleGoal: { type: 'free' } });

const frozenCopy = (c) => JSON.parse(JSON.stringify(c));

test('the constants and the run id (\'run-\' + base-36 of the start)', () => {
  assert.equal(RUN_KIND, 'momentum-combo');
  assert.equal(RUN_VERSION, 1);
  assert.deepEqual([...RUN_PHASES], ['ready', 'part', 'transition', 'done']);
  assert.deepEqual([...PART_STATUSES], ['done', 'skipped', 'stopped']);
  assert.deepEqual([...PART_KINDS], ['strength', 'bike', 'outdoor']);
  assert.equal(RUN_MAX_PARTS, 8);
  assert.equal(newRunId(NOW), `run-${NOW.toString(36)}`);
  assert.equal(newRunId(-5), 'run-0');
  assert.equal(newRunId('x'), 'run-0');
});

test('a one-part run (2.0): ready → part → done, its record id kept', () => {
  const c0 = one();
  assert.deepEqual(c0, {
    kind: 'momentum-combo', v: 1, savedAt: null, id: `run-${NOW.toString(36)}`,
    def: { parts: [{ kind: 'strength', workout }] }, index: 0, count: 1, phase: 'ready', partReady: false, results: [],
    startedAt: NOW, idleGoal: null, idleGoalAt: null,
  });
  assert.equal(currentPart(c0).kind, 'strength');
  const c1 = beginPart(c0);
  assert.equal(c1.phase, 'part');
  assert.equal(c0.phase, 'ready', 'pure: the cursor given is not changed');
  const c2 = partDone(c1, { recordId: `s${NOW}`, status: 'done' });
  assert.equal(c2.phase, 'done');
  assert.equal(c2.index, 1, 'done: one past the last part');
  assert.deepEqual(c2.results, [{ index: 0, kind: 'strength', recordId: `s${NOW}`, status: 'done' }]);
  assert.equal(currentPart(c2), null);
  assert.equal(partDone(c2, { recordId: 'x', status: 'done' }), c2, 'nothing more once done');
  assert.equal(beginPart(c2), c2);
});

test('a session (2.4): transitions between parts, skip, then stop; the idle goal kept', () => {
  let c = three();
  assert.deepEqual(c.idleGoal, { type: 'free' });
  assert.equal(c.idleGoalAt, NOW);
  assert.equal(partDone(c, { recordId: 'r1', status: 'done' }), c, 'a part ends only while it runs');
  c = beginPart(c);
  c = partDone(c, { recordId: 'r1', status: 'done' });
  assert.equal(c.phase, 'transition');
  assert.equal(c.index, 1, 'a transition points at the next part');
  assert.equal(currentPart(c).kind, 'strength');
  c = skipPart(c);
  assert.equal(c.phase, 'transition');
  assert.equal(c.index, 2);
  c = beginPart(c);
  const before = frozenCopy(c);
  const stopped = stopRun(c, { recordId: 's2' });
  assert.deepEqual(c, before, 'pure');
  assert.equal(stopped.phase, 'done');
  assert.deepEqual(stopped.results, [
    { index: 0, kind: 'bike', recordId: 'r1', status: 'done' },
    { index: 1, kind: 'strength', recordId: null, status: 'skipped' },
    { index: 2, kind: 'strength', recordId: 's2', status: 'stopped' },
  ]);
  assert.equal(stopRun(stopped), stopped);
  assert.equal(skipPart(stopped), stopped);
  // stopped during a transition: the parts after it get no result
  const t = partDone(beginPart(three()), { recordId: 'r1', status: 'done' });
  assert.deepEqual(stopRun(t).results.map((r) => r.status), ['done']);
  // a status that is not one becomes 'done'; an empty record id is null
  assert.deepEqual(partDone(beginPart(one()), { recordId: '', status: 'odd' }).results[0],
    { index: 0, kind: 'strength', recordId: null, status: 'done' });
});

test('snapshotRun stamps savedAt; restoreRun reads a stored cursor back and refuses what is not one', () => {
  const c = partDone(beginPart(three()), { recordId: 'r1', status: 'done' });
  const snap = snapshotRun(c, NOW + 5000);
  assert.equal(snap.savedAt, NOW + 5000);
  assert.equal(c.savedAt, null, 'pure');
  const back = restoreRun(JSON.parse(JSON.stringify({ ...snap, extra: 'dropped' })));
  assert.deepEqual(back, snap);
  assert.equal('extra' in back, false);
  for (const bad of [null, 'x', {}, { ...snap, kind: 'momentum-strength' }, { ...snap, v: 2 }, { ...snap, id: 'x' },
    { ...snap, startedAt: 'x' }, { ...snap, def: { parts: [] } }, { ...snap, def: { parts: [{ kind: 'swim' }] } },
    { ...snap, phase: 'nap' }, { ...snap, index: 7 }, { ...snap, count: 4 }, { ...snap, phase: 'done', index: 1 },
    { ...snap, def: { parts: Array(9).fill({ kind: 'strength', workout }) }, count: 9 },
    { ...snap, results: [{ index: 1, kind: 'strength', recordId: null, status: 'done' }] }]) {
    assert.equal(restoreRun(bad), null, JSON.stringify(bad)?.slice(0, 80));
  }
  // junk results are dropped, one per part, in order
  const messy = restoreRun({ ...snap, results: [null, { index: 0, kind: 'bike', recordId: 'r1', status: 'done' },
    { index: 0, kind: 'bike', recordId: 'r9', status: 'done' }, { index: -1, status: 'done' }, { index: 0, status: 'x' }] });
  assert.deepEqual(messy.results, [{ index: 0, kind: 'bike', recordId: 'r1', status: 'done' }]);
  const done = stopRun(c);
  assert.deepEqual(restoreRun(done), done);
  assert.equal(restoreRun({ ...snapshotRun(beginPart(one()), NOW), partReady: true }).partReady, true);
  assert.equal(restoreRun({ ...snapshotRun(one(), NOW), partReady: true }).partReady, false, 'only during a part');
});

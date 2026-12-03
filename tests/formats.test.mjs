// New formats (2.6.0; UX_SPEC §7.49, CONTRACT_CHANGES §1.10): EMOM and AMRAP blocks and ladders — the model
// (js/core/strength.js), the queue and the estimate, the engine's rest of the minute and the AMRAP's time
// (js/train/strength-run.js, through the real expandSteps), the editor's draft (js/core/strength-draft.js) and a
// shared workout. Fixtures use the name "Sam". Run: npm test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../js/core/strength.js';
import * as D from '../js/core/strength-draft.js';
import { readEnvelope, sharedWorkout, workoutEnvelope } from '../js/core/share-model.js';
import { rig } from './strength-rig.mjs';

const it = (ex, o = {}) => ({ ex, mode: o.sec ? 'time' : 'reps', reps: o.sec ? null : o.reps ?? 10, sec: o.sec ?? null,
  sets: o.sets ?? 1, restSec: o.restSec ?? 0, ...(o.ladder ? { ladder: o.ladder } : {}) });
const workout = (blocks) => S.validateStrengthWorkout({ id: 'sw-sam1', name: "Sam's mix", blocks });

test('EMOM and AMRAP blocks: one set each, no rests of their own; AMRAP keeps its time and plays as many rounds as fit', () => {
  const emom = S.validateBlock({ format: 'emom', rounds: 5, roundRestSec: 60,
    items: [it('push-up', { sets: 3, restSec: 30 }), it('squat', { sec: 20 })] });
  assert.equal(emom.format, 'emom');
  assert.equal(emom.rounds, 5);
  assert.equal(emom.roundRestSec, 0);
  assert.deepEqual(emom.items.map((x) => [x.sets, x.restSec]), [[1, 0], [1, 0]]);
  const amrap = S.validateBlock({ format: 'amrap', items: [it('push-up'), it('squat'), it('plank', { sec: 30 })] });
  assert.equal(amrap.capSec, 600, 'default 10 minutes');
  assert.equal(amrap.rounds, 40, '120 work steps / 3 exercises, at most 40');
  assert.equal(S.validateBlock({ format: 'amrap', capSec: 95, items: [it('push-up')] }).capSec, 120, 'whole minutes');
  assert.equal(S.validateBlock({ format: 'amrap', capSec: 99999, items: [it('push-up')] }).capSec, 3600);
  assert.equal(S.validateBlock({ format: 'circuit', capSec: 300, items: [it('push-up')] }).capSec, undefined);
});

test('a ladder: Sets reps set by set, 2–10 values, its length the sets; elsewhere or too short it is dropped', () => {
  const x = S.validateItem(it('push-up', { ladder: [10, 8, 6, 4], sets: 1 }));
  assert.deepEqual([x.ladder, x.sets, x.reps], [[10, 8, 6, 4], 4, 10]);
  assert.equal(S.validateItem(it('push-up', { ladder: [10] })).ladder, undefined);
  assert.equal(S.validateItem(it('plank', { sec: 30, ladder: [10, 8] })).ladder, undefined, 'rep sets only');
  assert.deepEqual(S.validateItem(it('push-up', { ladder: [500, 0.4, 'x', 6] })).ladder, [100, 1, 6]);
  const c = S.validateBlock({ format: 'circuit', rounds: 2, items: [it('push-up', { ladder: [10, 8] })] });
  assert.equal(c.items[0].ladder, undefined, 'a ladder is a Sets exercise\'s');
  assert.equal(S.setReps(x, 3), 6);
  assert.equal(S.setReps({ reps: 12 }, 3), 12);
});

test('the queue: EMOM rests what is left of each minute; AMRAP steps carry its time; a ladder its reps', () => {
  const w = workout([
    { format: 'emom', rounds: 2, items: [it('push-up', { reps: 10 }), it('squat', { sec: 20 })] },
    { format: 'sets', items: [it('push-up', { ladder: [10, 8, 6], restSec: 30 })] },
    { format: 'amrap', capSec: 300, items: [it('squat', { reps: 15 }), it('push-up', { reps: 10 })] },
  ]);
  const steps = S.expandSteps(w, { defaults: { prepSec: 0 } });
  const emomWork = steps.filter((s) => s.block === 0 && s.kind === 'work');
  assert.deepEqual(emomWork.map((s) => [s.slotNo, s.slotCount]), [[1, 4], [2, 4], [3, 4], [4, 4]]);
  const emomRest = steps.filter((s) => s.block === 0 && s.kind === 'rest');
  assert.equal(emomRest.length, 4);
  assert.ok(emomRest.every((s) => s.restKind === 'minute' && s.fill === 60));
  assert.equal(emomRest[1].sec, 40, 'a 20 s set: 40 s planned to the next minute');
  const ladder = steps.filter((s) => s.block === 1 && s.kind === 'work').map((s) => s.target.reps);
  assert.deepEqual(ladder, [10, 8, 6]);
  const amrap = steps.filter((s) => s.block === 2 && s.kind === 'work');
  assert.equal(amrap.length, 80, '40 rounds of 2 exercises at most');
  assert.ok(amrap.every((s) => s.cap === 300));
  assert.equal(steps.filter((s) => s.block === 2 && s.kind === 'rest').length, 0, 'no rests inside an AMRAP');
});

test('the estimate: an EMOM its minutes, an AMRAP its time, a ladder its reps', () => {
  const sec = (blocks) => S.estimateSec(workout(blocks), { defaults: { prepSec: 0 } });
  assert.equal(sec([{ format: 'emom', rounds: 3, items: [it('push-up'), it('squat')] }]), 6 * 60);
  assert.equal(sec([{ format: 'amrap', capSec: 420, items: [it('push-up'), it('squat')] }]), 420);
  const flat = sec([{ format: 'sets', items: [it('push-up', { reps: 10, sets: 3 })] }]);
  const lad = sec([{ format: 'sets', items: [it('push-up', { ladder: [10, 8, 6] })] }]);
  assert.ok(lad < flat, 'a ladder of 24 reps is shorter than 3 × 10');
});

test('the engine: an EMOM rests what is left of the minute that began with its set', () => {
  const w = workout([{ format: 'emom', rounds: 1, items: [it('push-up', { reps: 10 }), it('plank', { sec: 20 })] }]);
  const r = rig({ steps: S.expandSteps(w, { defaults: { prepSec: 0 } }), defaults: { prepSec: 0 } });
  assert.equal(r.rec.start(), true);
  assert.equal(r.stats().step.slotNo, 1);
  r.run(25.2);
  assert.equal(r.rec.completeSet(), true, 'Done after 25 s');
  let s = r.stats();
  assert.equal(s.phase, 'rest');
  assert.equal(s.step.restKind, 'minute');
  assert.equal(s.remainingSec, 35, '60 − 25');
  r.run(35);
  s = r.stats();
  assert.equal(s.phase, 'work');
  assert.equal(s.step.slotNo, 2);
  assert.equal(s.clockSec, 60, 'the second minute starts on the minute');
});

test('the engine: an AMRAP ends when its time is up and the workout goes on after it', () => {
  const w = workout([
    { format: 'amrap', capSec: 60, items: [it('plank', { sec: 15 }), it('wall-sit', { sec: 15 })] },
    { format: 'sets', items: [it('push-up', { reps: 10 })] },
  ]);
  const r = rig({ steps: S.expandSteps(w, { defaults: { prepSec: 0 } }), defaults: { prepSec: 0 } });
  assert.equal(r.rec.start(), true);
  r.run(10);
  assert.ok(r.stats().capLeftSec <= 60 && r.stats().capLeftSec > 40, 'its time counts down');
  r.run(80);
  const s = r.stats();
  const amrapSets = r.rec.sets.filter((e) => e.block === 0);
  assert.ok(amrapSets.length >= 3 && amrapSets.length <= 5, `about 60 s of 15 s sets (${amrapSets.length})`);
  assert.ok(amrapSets.every((e) => e.status === 'done' || e.status === 'partial'));
  assert.notEqual(s.step?.block, 0, 'past the AMRAP');
  assert.equal(s.capLeftSec, null);
});

test('the editor: EMOM and AMRAP presets, an AMRAP\'s time, a ladder typed in the dose sheet', () => {
  let d = D.newDraft('emom');
  assert.equal(d.blocks[0].format, 'emom');
  assert.equal(d.blocks[0].rounds, 2);
  d = D.addBlock(d, { kind: 'main', format: 'amrap' });
  assert.equal(d.blocks[1].capSec, 600);
  d = D.setBlock(d, 1, { capSec: 15 * 60 });
  assert.equal(d.blocks[1].capSec, 900);
  d = D.addBlock(d, { kind: 'main', format: 'sets' });
  d = D.addItem(d, 2, D.newItem({ id: 'push-up' }, { format: 'sets' }));
  d = D.setItem(d, 2, 0, { ladder: '12-10-8-6' });
  assert.deepEqual([d.blocks[2].items[0].ladder, d.blocks[2].items[0].sets], [[12, 10, 8, 6], 4]);
  d = D.addItem(d, 0, D.newItem({ id: 'push-up' }, { format: 'emom' }));
  d = D.addItem(d, 1, D.newItem({ id: 'squat' }, { format: 'amrap' }));
  const w = D.toWorkout({ ...d, name: "Sam's mix" }, { id: 'sw-sam2' });
  assert.ok(w);
  assert.deepEqual(w.blocks.map((b) => b.format), ['emom', 'amrap', 'sets']);
  assert.equal(w.blocks[1].capSec, 900);
  assert.deepEqual(w.blocks[2].items[0].ladder, [12, 10, 8, 6]);
  assert.equal(D.setItem(d, 2, 0, { reps: 10 }).blocks[2].items[0].ladder, undefined, 'same reps again');
  assert.equal(D.setItem(d, 2, 0, { ladder: '' }).blocks[2].items[0].ladder, undefined);
  assert.equal(D.draftTotals(d, { defaults: { prepSec: 0 } }).sec >= 15 * 60 + 2 * 60, true);
  assert.deepEqual(D.ladderOf('10 - 8, 6'), [10, 8, 6]);
  assert.equal(D.ladderOf('10'), null);
});

test('a shared workout keeps an AMRAP\'s time and a ladder', () => {
  const w = workout([
    { format: 'amrap', capSec: 480, items: [it('push-up'), it('squat')] },
    { format: 'sets', items: [it('push-up', { ladder: [10, 8, 6] })] },
  ]);
  const env = workoutEnvelope(w, { appVersion: '2.6.0' });
  const back = sharedWorkout(readEnvelope(JSON.parse(JSON.stringify(env))), { library: null, now: 1_000_000 });
  assert.equal(back.blocks[0].format, 'amrap');
  assert.equal(back.blocks[0].capSec, 480);
  assert.deepEqual(back.blocks[1].items[0].ladder, [10, 8, 6]);
});

test("the AMRAP score: rounds finished + exercises of the next (full sets only, both sides once), against last time", async () => {
  const { amrapScores } = await import('../js/train/strength-progress.js');
  const w = workout([
    { format: 'sets', items: [it('push-up', { reps: 10 })] },
    { format: 'amrap', capSec: 300, items: [it('squat', { reps: 15 }), it('push-up', { reps: 10 }), it('plank', { sec: 20 })] },
  ]);
  const sets = (n, extra = []) => [{ block: 0, ex: 'push-up', status: 'done' },
    ...Array.from({ length: n }, (_, k) => ({ block: 1, ex: ['squat', 'push-up', 'plank'][k % 3], status: 'done' })),
    ...extra];
  const rec = (id, at, list) => ({ id, kind: 'strength', startedAt: at, strength: { workout: w, sets: list } });
  const last = rec('a', 1000, sets(13));
  const now = rec('b', 2000, sets(16, [{ block: 1, ex: 'squat', status: 'partial' }, { block: 1, ex: 'squat', side: 'R', status: 'done' }]));
  const [sc] = amrapScores(now, [last, now]);
  assert.deepEqual([sc.block, sc.capSec, sc.rounds, sc.extra, sc.total], [1, 300, 5, 1, 16]);
  assert.deepEqual(sc.exercises, ['squat', 'push-up', 'plank']);
  assert.deepEqual([sc.prev.rounds, sc.prev.extra, sc.diff], [4, 1, 3]);
  assert.equal(amrapScores(last, [last, now])[0].prev, null, 'nothing before the first');
  assert.deepEqual(amrapScores(rec('c', 3000, sets(0)), []).map((x) => [x.rounds, x.extra]), [[0, 0]]);
  assert.deepEqual(amrapScores({ strength: { workout: workout([{ format: 'sets', items: [it('push-up')] }]), sets: [] } }), []);
});

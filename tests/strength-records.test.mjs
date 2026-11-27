// js/train/strength-records.js (2.0 F2; ARCHITECTURE §10 D38, PLAN §2-A #33, §3.1): exercise personal bests — keys
// ex:<id>:reps|hold|kg|band; reps (most in one set at the same or a heavier weight, the same or a stronger band), hold
// (longest timed set), kg (heaviest for ≥ 1 rep), band (strongest band at its target); strictly greater, a tie keeps
// the earlier, the first time sets none, never a set that ended while away, a demo record, another kind or a skipped
// set — and "last time" (lastSets) for the player, the editor and the summary. Run: npm test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../js/train/strength-records.js';
import { expandSteps } from '../js/core/strength.js';

const day = (d, h = 18) => new Date(2026, 10, d, h, 0).getTime();
const L = (level, colour = 'red') => ({ level, colour });

const reps = (ex, n, { kg = null, band = null, target = n, status = 'done', away = false, side = null, set = 1 } = {}) => ({
  ex, block: 0, item: 0, round: 1, set, sets: 3, side, mode: 'reps',
  target: { reps: target, sec: null, kg, band, pair: false }, reps: n, sec: 30, kg, band, status, away,
  t0: 0, t1: 30, rest: 0 });
const hold = (ex, sec, { kg = null, band = null, target = sec, status = 'done', away = false } = {}) => ({
  ex, block: 0, item: 0, round: 1, set: 1, sets: 1, side: null, mode: 'time',
  target: { reps: null, sec: target, kg, band, pair: false }, reps: null, sec, kg, band, status, away,
  t0: 0, t1: sec, rest: 0 });
const rec = (id, d, sets, extra = {}) => ({ id, kind: 'strength', schema: 3, startedAt: day(d), endedAt: day(d) + 1_800_000,
  source: 'timer', summary: { movingSec: 1500, workSec: 600, sets: sets.length },
  strength: { v: 1, workout: { id: 'sw-x', name: 'X', source: 'custom', blocks: [] }, sets }, achievements: [], ...extra });
const prs = (now, earlier) => R.strengthAchievements(now, earlier).map((a) => `${a.key}=${a.value}/${a.prev}`);

// ---- keys -----------------------------------------------------------------------------------------------------------

test('prKey / parsePrKey: ex:<exercise>:<measure>, the four measures in celebration order', () => {
  assert.deepEqual(R.PR_MEASURES, ['reps', 'hold', 'kg', 'band']);
  assert.equal(R.prKey('push-up', 'reps'), 'ex:push-up:reps');
  for (const m of R.PR_MEASURES) assert.deepEqual(R.parsePrKey(R.prKey('cx-towel-row', m)), { ex: 'cx-towel-row', measure: m });
  for (const bad of ['ex:push-up:set', 'ex:Push-up:reps', 'power3600', 'ex::reps', 'ex:push-up', null, 7, {}]) {
    assert.equal(R.parsePrKey(bad), null, String(bad));
  }
});

// ---- the measures -------------------------------------------------------------------------------------------------------

test('reps: most in one set, strictly greater; a tie keeps the earlier; the first time sets none', () => {
  const before = rec('s1', 20, [reps('push-up', 10), reps('push-up', 8)]);
  assert.deepEqual(R.strengthAchievements(rec('s2', 25, [reps('push-up', 9), reps('push-up', 12), reps('push-up', 12)]),
    [before]), [{ type: 'pr', key: 'ex:push-up:reps', value: 12, prev: 10, delta: 2, rank: 1 }]);
  assert.deepEqual(prs(rec('s2', 25, [reps('push-up', 10)]), [before]), [], 'a tie keeps the earlier best');
  assert.deepEqual(prs(rec('s2', 25, [reps('push-up', 9)]), [before]), []);
  assert.deepEqual(prs(rec('s2', 25, [reps('push-up', 30)]), []), [], 'the first time: nothing to beat');
  assert.deepEqual(prs(rec('s2', 25, [reps('push-up', 30)]), [rec('s1', 20, [reps('squat', 10)])]), []);
});

test('reps: only against earlier sets at the same or a lighter load — a light high-rep set beats no heavy one', () => {
  const heavy = rec('s1', 20, [reps('goblet', 10, { kg: 16 })]);
  assert.deepEqual(prs(rec('s2', 25, [reps('goblet', 15, { kg: 8 })]), [heavy]), []);
  assert.deepEqual(prs(rec('s2', 25, [reps('goblet', 11, { kg: 16 })]), [heavy]), ['ex:goblet:reps=11/10']);
  assert.deepEqual(prs(rec('s2', 25, [reps('goblet', 11, { kg: 20 })]), [heavy]),
    ['ex:goblet:reps=11/10', 'ex:goblet:kg=20/16'], 'more reps at a heavier weight: both');
  const mixed = rec('s1', 20, [reps('goblet', 10, { kg: 8 }), reps('goblet', 12, { kg: 16 })]);
  assert.deepEqual(prs(rec('s2', 25, [reps('goblet', 13, { kg: 12 })]), [mixed]), ['ex:goblet:reps=13/10'],
    'only the 8 kg set is comparable');
  // bands: the same or a stronger band
  const green = rec('s1', 20, [reps('row', 12, { band: L(3, 'green') })]);
  assert.deepEqual(prs(rec('s2', 25, [reps('row', 15, { band: L(2, 'yellow') })]), [green]), []);
  assert.deepEqual(prs(rec('s2', 25, [reps('row', 13, { band: L(3, 'green') })]), [green]), ['ex:row:reps=13/12']);
  assert.deepEqual(prs(rec('s2', 25, [reps('row', 13, { band: L(4, 'red') })]), [green]),
    ['ex:row:reps=13/12', 'ex:row:band=4/3']);
  // body weight is the lightest load
  const plain = rec('s1', 20, [reps('row', 20)]);
  assert.deepEqual(prs(rec('s2', 25, [reps('row', 15, { band: L(3) })]), [plain]), []);
  assert.deepEqual(prs(rec('s2', 25, [reps('row', 21, { band: L(3) })]), [plain]), ['ex:row:reps=21/20']);
});

test('hold: the longest timed set (a set ended early with Done counts what was held)', () => {
  const before = rec('s1', 20, [hold('plank', 30), hold('plank', 25)]);
  assert.deepEqual(R.strengthAchievements(rec('s2', 25, [hold('plank', 40)]), [before]),
    [{ type: 'pr', key: 'ex:plank:hold', value: 40, prev: 30, delta: 10, rank: 1 }]);
  assert.deepEqual(prs(rec('s2', 25, [hold('plank', 30)]), [before]), []);
  assert.deepEqual(prs(rec('s2', 25, [hold('plank', 35, { status: 'partial', target: 45 })]), [before]),
    ['ex:plank:hold=35/30']);
  assert.deepEqual(prs(rec('s2', 25, [hold('plank', 30.4)]), [before]), [], 'whole seconds');
  assert.deepEqual(prs(rec('s2', 25, [hold('plank', 60)]), [rec('s1', 20, [reps('plank', 10)])]), [],
    'needs an earlier timed set');
});

test('kg: the heaviest weight for at least one rep (per dumbbell; the most reps at it)', () => {
  const before = rec('s1', 20, [reps('curl', 10, { kg: 8 })]);
  assert.deepEqual(R.strengthAchievements(rec('s2', 25, [reps('curl', 6, { kg: 10 }), reps('curl', 8, { kg: 10 })]), [before]),
    [{ type: 'pr', key: 'ex:curl:kg', value: 10, prev: 8, delta: 2, rank: 1, reps: 8 }]);
  assert.deepEqual(prs(rec('s2', 25, [reps('curl', 0, { kg: 12 })]), [before]), [], '0 reps lift nothing');
  assert.deepEqual(prs(rec('s2', 25, [hold('curl', 30, { kg: 20 })]), [before]), [], 'a timed set is no lift');
  assert.deepEqual(prs(rec('s2', 25, [reps('curl', 5, { kg: 8.004 })]), [before]), [], 'to the hundredth of a kg');
  assert.deepEqual(prs(rec('s2', 25, [reps('curl', 5, { kg: 8.5 })]), [before]), ['ex:curl:kg=8.5/8']);
  assert.deepEqual(prs(rec('s2', 25, [reps('curl', 5, { kg: 12 })]), [rec('s1', 20, [reps('curl', 10)])]), [],
    'needs an earlier weighted set');
});

test('band: the strongest band of a set that met its target', () => {
  const before = rec('s1', 20, [reps('row', 12, { band: L(3, 'green'), target: 12 })]);
  assert.deepEqual(prs(rec('s2', 25, [reps('row', 10, { band: L(4), target: 12 })]), [before]), [], 'short of the target');
  assert.deepEqual(R.strengthAchievements(rec('s2', 25, [reps('row', 12, { band: L(4, 'red'), target: 12 })]), [before]),
    [{ type: 'pr', key: 'ex:row:band', value: 4, prev: 3, delta: 1, rank: 1, colour: 'red' }]);
  const short = rec('s1', 20, [reps('row', 12, { band: L(3) }), reps('row', 8, { band: L(4), target: 12 })]);
  assert.deepEqual(prs(rec('s2', 25, [reps('row', 12, { band: L(4) })]), [short]), ['ex:row:band=4/3'],
    'an earlier band below its target does not count');
  assert.deepEqual(prs(rec('s2', 25, [hold('pallof', 30, { band: L(3) })]), [rec('s1', 20, [hold('pallof', 30, { band: L(2) })])]),
    ['ex:pallof:band=3/2'], 'timed sets too: held for the target time');
});

test('never: away sets, demo records, other kinds, skipped sets, later records, the record itself', () => {
  const before = rec('s1', 20, [reps('push-up', 10)]);
  assert.deepEqual(prs(rec('s2', 25, [reps('push-up', 15, { away: true })]), [before]), [], 'ended while away');
  assert.deepEqual(prs(rec('s2', 25, [reps('push-up', 12)]), [rec('s1', 20, [reps('push-up', 10), reps('push-up', 20,
    { away: true })])]), ['ex:push-up:reps=12/10'], 'nor counts as the best to beat');
  assert.deepEqual(prs(rec('s2', 25, [reps('push-up', 15)], { source: 'sim' }), [before]), [], 'a demo workout');
  assert.deepEqual(prs(rec('s2', 25, [reps('push-up', 12)]), [before, rec('s0', 19, [reps('push-up', 20)],
    { source: 'sim' })]), ['ex:push-up:reps=12/10'], 'a demo workout is no best to beat');
  const cardio = { ...rec('c1', 21, [reps('push-up', 30)]), kind: 'cardio' };
  const ride = { id: 'r1', startedAt: day(21), source: 'bike', summary: {}, strength: { sets: [reps('push-up', 30)] } };
  assert.deepEqual(prs(rec('s2', 25, [reps('push-up', 12)]), [before, cardio, ride]), ['ex:push-up:reps=12/10']);
  assert.deepEqual(prs({ ...rec('s2', 25, [reps('push-up', 12)]), kind: 'cardio' }, [before]), []);
  assert.deepEqual(prs(rec('s2', 25, [reps('push-up', 15, { status: 'skipped' })]), [before]), []);
  assert.deepEqual(prs(rec('s2', 25, [reps('push-up', 12)]), [before, rec('s1x', 20, [reps('push-up', 20,
    { status: 'skipped' })])]), ['ex:push-up:reps=12/10']);
  const now = rec('s2', 25, [reps('push-up', 12)]);
  assert.deepEqual(prs(now, [before, rec('s3', 26, [reps('push-up', 30)])]), ['ex:push-up:reps=12/10'], 'later: ignored');
  assert.deepEqual(prs(now, [before, now, { ...now }]), ['ex:push-up:reps=12/10'], 'itself: ignored');
  for (const earlier of [null, undefined, 'x', [null, 5, 'x']]) assert.deepEqual(prs(now, earlier), []);
  for (const raw of [null, {}, { kind: 'strength' }, { ...now, startedAt: null }]) assert.deepEqual(R.strengthAchievements(raw, [before]), []);
});

test('order: by measure (reps, hold, kg, band), then by where the exercise first appears in the workout', () => {
  const before = rec('s1', 20, [reps('push-up', 10), reps('squat', 10), hold('plank', 30), reps('curl', 8, { kg: 8 }),
    reps('row', 12, { band: L(3) })]);
  const now = rec('s2', 25, [reps('curl', 6, { kg: 10 }), reps('push-up', 12), hold('plank', 45),
    reps('row', 12, { band: L(4) }), reps('squat', 11)]);
  assert.deepEqual(prs(now, [before]), ['ex:push-up:reps=12/10', 'ex:squat:reps=11/10', 'ex:plank:hold=45/30',
    'ex:curl:kg=10/8', 'ex:row:band=4/3']);
});

// ---- last time ----------------------------------------------------------------------------------------------------------

test('lastSets: each exercise\'s done sets from the newest earlier counted strength record that has it', () => {
  const r1 = rec('s1', 20, [reps('push-up', 10, { set: 1 }), reps('push-up', 9, { set: 2, status: 'skipped' }),
    reps('push-up', 8, { set: 3 }), reps('squat', 15)]);
  const r2 = rec('s2', 22, [reps('push-up', 12, { set: 1 }), reps('push-up', 11, { set: 2, kg: 8 })]);
  const demo = rec('s3', 24, [reps('push-up', 20)], { source: 'sim' });
  const ride = { id: 'r1', startedAt: day(23), source: 'bike', summary: {} };
  const r5 = rec('s5', 21, [hold('plank', 30, { band: L(2, 'yellow') })]);
  const all = [r1, demo, ride, r5, r2];
  const last = R.lastSets(all, ['push-up', 'squat', 'plank', 'lunge']);
  assert.deepEqual(Object.keys(last).sort(), ['plank', 'push-up', 'squat'], 'never done: left out');
  assert.deepEqual(last['push-up'].map((s) => s.reps), [12, 11], 'the newest (the demo one is not)');
  assert.deepEqual(last.squat.map((s) => s.reps), [15]);
  assert.deepEqual(last['push-up'][1], { recordId: 's2', at: day(22), set: 2, sets: 3, round: 1, side: null, mode: 'reps',
    reps: 11, sec: 30, kg: 8, band: null, pair: false, status: 'done', away: false });
  assert.deepEqual(last.plank[0].band, { level: 2, colour: 'yellow' });
  assert.equal(last.plank[0].mode, 'time');
  const before = R.lastSets(all, new Set(['push-up']), { before: day(22) });
  assert.deepEqual(before['push-up'].map((s) => s.reps), [10, 8], 'started before; skipped sets left out');
  assert.deepEqual(R.lastSets(all, ['push-up'], { before: day(20) }), {});
  assert.deepEqual(R.lastSets(null, ['push-up']), {});
  assert.deepEqual(R.lastSets(all, null), {});
  assert.deepEqual(Object.keys(R.lastSets(all, [5, null, 'push-up'])), ['push-up'], 'ids that are not strings: ignored');
  // pairs: from the set's target, else its item's load
  const paired = rec('s6', 23, [{ ...reps('db-row', 10, { kg: 8 }), target: { reps: 10, sec: null, kg: 8, band: null } }],
    { strength: { v: 1, workout: { id: 'sw-y', name: 'Y', blocks: [{ items: [{ ex: 'db-row', load: { kg: 8, pair: true } }] }] },
      sets: [{ ...reps('db-row', 10, { kg: 8 }), target: { reps: 10, sec: null, kg: 8, band: null } }] } });
  assert.equal(R.lastSets([paired], ['db-row'])['db-row'][0].pair, true);
});

test('lastSets feeds expandSteps\' "Last time", set by set', () => {
  const r = rec('s1', 20, [reps('press', 10, { set: 1 }), reps('press', 9, { set: 2 }), reps('press', 8, { set: 3 })]);
  const w = { id: 'sw-z', name: 'Z', blocks: [{ kind: 'main', format: 'sets', rounds: 1, items: [
    { ex: 'press', mode: 'reps', reps: 10, sets: 3, restSec: 60 }] }] };
  const prev = R.lastSets([r], ['press']);
  const works = expandSteps(w, { prev }).filter((s) => s.kind === 'work');
  assert.deepEqual(works.map((s) => [s.prev.reps, s.prev.at]), [[10, day(20)], [9, day(20)], [8, day(20)]]);
});

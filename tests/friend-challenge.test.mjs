// 2.3.2 Challenges with friends (PLAN §1.4 H2, §7.3, §7.5): progress per measure on a mixed history (local days, a
// DST week, demo never), the import rules of a friend's result (only joined, newest per person, no future dates, the
// sane range, at most 20 friends, your own value never overwritten), a challenge's round trip through a link and a
// result back, and nothing private in either envelope. Fixtures use the name "Sam". Run: npm test.
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.TZ = 'Europe/Paris';
const FC = await import('../js/core/friend-challenge.js');
const SM = await import('../js/core/share-model.js');
const SC = await import('../js/core/share-code.js');

const at = (y, mo, d, h = 18, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
const APP = 'https://didierduval.github.io/momentum-bike/';
let seq = 0;

function ride(start, { min = 30, demo = false } = {}) {
  seq += 1;
  return { id: `r${seq}`, startedAt: start, endedAt: start + min * 60_000, source: demo ? 'sim' : 'bike',
    summary: { movingSec: min * 60, distanceM: 10_000 } };
}

function workout(start, { ex = 'push-up', sets = 3, reps = 10, work = 8, active = 20, demo = false, partial = 0,
  skipped = 0 } = {}) {
  seq += 1;
  return { id: `s${seq}`, kind: 'strength', startedAt: start, endedAt: start + active * 60_000,
    source: demo ? 'sim' : 'app',
    summary: { movingSec: active * 60, workSec: work * 60, sets },
    strength: { sets: [
      ...Array.from({ length: sets }, () => ({ ex, status: 'done', reps, sec: null })),
      ...Array.from({ length: partial }, () => ({ ex, status: 'partial', reps: 4, sec: null })),
      ...Array.from({ length: skipped }, () => ({ ex, status: 'skipped', reps: null, sec: null })),
    ] } };
}

/** A week across the end of summer time in Paris (25 Oct 2026). */
const def = (x, extra = {}) => FC.validateDefinition({ id: 'c-sam0000001', n: 'Sam week', f: '2026-10-20',
  u: '2026-10-26', md: 'goal', x, mv: x === 'reps' ? 'push-up' : null, v: 100, ...extra });

const HISTORY = [
  workout(at(2026, 10, 19, 23, 30)),                    // the day before: never
  workout(at(2026, 10, 20, 0, 15), { reps: 12 }),         // first day, just after midnight: 36 push-ups
  ride(at(2026, 10, 21, 7), { min: 45 }),               // a ride: minutes only
  workout(at(2026, 10, 22, 18), { ex: 'bodyweight-squat', sets: 4 }),   // another exercise
  workout(at(2026, 10, 23, 18), { demo: true }),        // demo: never
  workout(at(2026, 10, 24, 18), { sets: 1, partial: 1, skipped: 2 }),   // 1 done + 1 partial: 14 reps, not counted
  workout(at(2026, 10, 25, 2, 30), { reps: 15 }),         // the DST night: 45 push-ups
  workout(at(2026, 10, 26, 23, 50), { reps: 5 }),         // last day, ten to midnight: 15 push-ups
  workout(at(2026, 10, 27, 0, 5)),                       // the day after: never
  { kind: 'yoga', startedAt: at(2026, 10, 22), summary: { movingSec: 600 } },   // a newer app's kind
  null, { startedAt: 'x' },
];

test('progress per measure on a mixed history: local days inclusive, a DST week, demo never', () => {
  const now = at(2026, 10, 28, 12);
  const reps = FC.challengeProgress(def('reps'), HISTORY, { now });
  assert.equal(reps.value, 36 + 14 + 45 + 15);
  assert.equal(reps.state, 'over');
  assert.equal(reps.medal, 'gold');
  const workouts = FC.challengeProgress(def('workouts', { v: 5 }), HISTORY, { now });
  assert.equal(workouts.value, 4, 'counted workouts: ≥ 3 done sets (the 1 + 1 one is not)');
  assert.equal(workouts.medal, 'silver');
  const min = FC.challengeProgress(def('min', { v: 200 }), HISTORY, { now });
  // rides' moving time + workouts' work time (R2 = work): 45 + 8 × 5 = 85
  assert.equal(min.value, 85);
  assert.equal(min.medal, null, '85 of 200 is under bronze (50 %)');
  // a record after `now` is left out; on the last day: 0 days left
  const mid = FC.challengeProgress(def('reps'), HISTORY, { now: at(2026, 10, 26, 12) });
  assert.equal(mid.value, 36 + 14 + 45);
  assert.equal(mid.state, 'running');
  assert.equal(mid.daysLeft, 0);
  assert.equal(FC.challengeProgress(def('reps'), HISTORY, { now: at(2026, 10, 19, 12) }).state, 'upcoming');
  assert.equal(FC.challengeProgress(def('reps'), [], { now }).value, 0);
  // race: no medals
  assert.equal(FC.challengeProgress(def('reps', { md: 'race', v: null }), HISTORY, { now }).medal, null);
});

test('a definition is checked and capped; a new one starts today … +60 days and lasts at most 92 days', () => {
  assert.equal(def('reps').n, 'Sam week');
  assert.equal(FC.validateDefinition({ ...def('reps'), n: '‮  Sam\u0007   push-ups  ' }).n, 'Sam push-ups');
  assert.equal(FC.validateDefinition({ ...def('reps'), n: 'x'.repeat(60) }).n.length, 40);
  assert.equal(FC.validateDefinition({ ...def('reps'), by: 'S'.repeat(30) }).by.length, 24);
  assert.equal(FC.validateDefinition({ ...def('reps'), n: '  ' }), null);
  assert.equal(FC.validateDefinition({ ...def('reps'), u: '2027-01-31' }), null, '> 92 days');
  assert.equal(FC.validateDefinition({ ...def('reps'), u: '2026-10-19' }), null, 'ends before it starts');
  assert.equal(FC.validateDefinition({ ...def('reps'), f: '2026-02-30' }), null);
  assert.equal(FC.validateDefinition({ ...def('reps'), v: null }), null, 'a goal needs its target');
  assert.equal(FC.validateDefinition({ ...def('reps'), v: 100_001 }), null);
  assert.equal(FC.validateDefinition({ ...def('reps'), mv: 'cx-towel1' }), null, 'never your own exercise');
  assert.equal(FC.validateDefinition({ ...def('reps'), mv: 'plank' }), null, 'a timed exercise has no reps');
  assert.equal(FC.validateDefinition({ ...def('reps'), md: 'together' }), null);
  assert.equal(FC.validateDefinition({ ...def('reps'), id: 'sw-abc' }), null);
  assert.equal(def('min').mv, null);
  assert.equal(FC.validateDefinition({ ...def('reps'), md: 'race', v: null }).v, null);
  const today = '2026-12-03';
  const c = FC.createDefinition({ n: 'Sam push-ups', x: 'reps', mv: 'push-up', v: 100, md: 'goal', f: today, days: 7 },
    { today });
  assert.match(c.id, FC.CHALLENGE_ID_RE);
  assert.deepEqual([c.f, c.u], ['2026-12-03', '2026-12-09']);
  const mk = (f, days) => FC.createDefinition({ n: 'x', x: 'min', v: 60, md: 'goal', f, days }, { today });
  assert.equal(mk('2026-12-02', 7), null, 'not in the past');
  assert.equal(mk('2027-02-02', 7), null, 'not more than 60 days ahead');
  assert.ok(mk('2027-02-01', 92), '+60 days, 92 days long');
  assert.equal(mk(today, 93), null);
});

test('joining: a new entry with a new participant id; a known id is never replaced; at most 10 running', () => {
  const now = at(2026, 10, 20, 9);
  const a = FC.joinChallenge([], def('reps'), { now, own: true });
  assert.equal(a.status, 'joined');
  assert.match(a.entry.pid, FC.PERSON_ID_RE);
  assert.deepEqual(a.entry.friends, []);
  const again = FC.joinChallenge(a.list, { ...def('reps'), n: 'Other' }, { now });
  assert.equal(again.status, 'already');
  assert.equal(again.list[0].def.n, 'Sam week');
  let list = a.list;
  for (let i = 1; i < 10; i += 1) list = FC.joinChallenge(list, { ...def('reps'), id: `c-sam00000${10 + i}` }, { now }).list;
  assert.equal(list.length, 10);
  assert.equal(FC.joinChallenge(list, { ...def('reps'), id: 'c-sam0000099' }, { now }).status, 'full');
  // once they are over, there is room again
  assert.equal(FC.joinChallenge(list, { ...def('reps'), id: 'c-sam0000099' }, { now: at(2026, 11, 2) }).status,
    'joined');
  assert.equal(FC.leaveChallenge(list, 'c-sam0000001').length, 9);
  assert.equal(FC.joinChallenge([], { n: 'bad' }, { now }).status, 'invalid');
});

test('results: only joined, newest per person, no future dates, sane range, ≤ 20 friends, own value never overwritten', () => {
  const now = at(2026, 10, 22, 20);
  const mine = FC.joinChallenge([], def('reps'), { now }).list;
  const pid = mine[0].pid;
  const res = (extra) => ({ c: 'c-sam0000001', pid: 'p-sam0000001', by: 'Sam', d: '2026-10-22', v: 40, ...extra });
  assert.equal(FC.applyResult([], res(), { now }).status, 'notJoined');
  assert.equal(FC.applyResult(mine, res({ c: 'c-other00001' }), { now }).status, 'notJoined');
  assert.equal(FC.applyResult(mine, res({ pid }), { now }).status, 'own');
  assert.equal(FC.applyResult(mine, res({ d: '2026-10-24' }), { now }).status, 'future');
  assert.equal(FC.applyResult(mine, res({ d: '2026-10-23' }), { now }).status, 'added', 'one day ahead: a time zone');
  assert.equal(FC.applyResult(mine, res({ v: 600_000 }), { now }).status, 'range');
  assert.equal(FC.applyResult(mine, res({ v: -1 }), { now }).status, 'invalid');
  assert.equal(FC.applyResult(mine, res({ pid: 'sw-1' }), { now }).status, 'invalid');
  const first = FC.applyResult(mine, res(), { now });
  assert.equal(first.status, 'added');
  assert.deepEqual(first.list[0].friends, [{ pid: 'p-sam0000001', by: 'Sam', v: 40, d: '2026-10-22' }]);
  assert.equal(mine[0].friends.length, 0, 'the list given is not changed');
  assert.equal(FC.applyResult(first.list, res({ d: '2026-10-21', v: 90 }), { now }).status, 'older');
  assert.equal(FC.applyResult(first.list, res({ v: 40 }), { now }).status, 'older', 'the same result again');
  const newer = FC.applyResult(first.list, res({ d: '2026-10-22', v: 55, by: 'Sammy' }), { now });
  assert.equal(newer.status, 'updated');
  assert.deepEqual(newer.list[0].friends, [{ pid: 'p-sam0000001', by: 'Sammy', v: 55, d: '2026-10-22' }]);
  assert.equal(newer.list[0].pid, pid, 'your own participant id stays');
  let list = newer.list;
  for (let i = 2; i <= 20; i += 1) {
    list = FC.applyResult(list, res({ pid: `p-sam00000${String(i).padStart(2, '0')}`, v: i }), { now }).list;
  }
  assert.equal(list[0].friends.length, 20);
  assert.equal(FC.applyResult(list, res({ pid: 'p-sam0000099' }), { now }).status, 'full');
  assert.equal(FC.applyResult(list, res({ v: 70, d: '2026-10-23' }), { now }).status, 'updated', 'a known friend still');
});

test('standings order: you first among equal values, and equal values share their rank', () => {
  const now = at(2026, 10, 26, 12);
  const entry = { ...FC.joinChallenge([], def('reps'), { now }).entry,
    friends: [{ pid: 'p-sam0000001', by: 'Sam', v: 105, d: '2026-10-25' },
      { pid: 'p-sam0000002', by: '', v: 50, d: '2026-10-24' }] };
  const rows = FC.standings(entry, { value: 105, today: '2026-10-26' });
  assert.deepEqual(rows.map((r) => [r.you, r.v, r.rank, r.medal]),
    [[true, 105, 1, 'gold'], [false, 105, 1, 'gold'], [false, 50, 3, 'bronze']]);
  assert.equal(FC.standings({ ...entry, def: def('reps', { md: 'race', v: null }) },
    { value: 1, today: '2026-10-26' })[0].medal, null);
});

test('a challenge through a link and a result back: joined on a second phone, standings on the first', async () => {
  const now = at(2026, 10, 20, 9);
  // phone A: Sam's dad makes the challenge and shares it
  const a = FC.joinChallenge([], def('reps'), { now, own: true });
  const link = SC.shareLink(await SC.encodeShare(SM.challengeEnvelope(a.entry.def,
    { appVersion: '2.3.2', lang: 'en', by: 'Dad' })), APP);
  assert.match(link, /#\/add\?z=[A-Za-z0-9_-]+&v=1$/);
  assert.ok(link.length < 400, `a challenge link is short (${link.length})`);
  // phone B: Sam opens it and joins
  const found = SC.shareInHash(link.slice(link.indexOf('#')));
  const envB = SM.readEnvelope(await SC.decodeShare(found.code));
  assert.equal(envB.kind, 'c');
  assert.equal(envB.def.by, 'Dad');
  assert.deepEqual({ ...envB.def, by: undefined }, { ...a.entry.def, by: undefined });
  const b = FC.joinChallenge([], envB.def, { now });
  assert.equal(b.status, 'joined');
  assert.notEqual(b.entry.pid, a.entry.pid);
  // Sam's result goes back in a WhatsApp message
  const value = FC.challengeProgress(b.entry.def, HISTORY, { now: at(2026, 10, 25, 12) }).value;
  const back = SC.shareLink(await SC.encodeShare(SM.resultEnvelope(b.entry,
    { value, day: '2026-10-25', by: 'Sam', appVersion: '2.3.2', lang: 'de' })), APP);
  const [code] = SC.findShareCodes(`Mein Ergebnis: ${value}.\n${back}`);
  const envA = SM.readEnvelope(await SC.decodeShare(code.code));
  assert.equal(envA.kind, 'r');
  const r = FC.applyResult(a.list, envA.result, { now: at(2026, 10, 25, 20) });
  assert.equal(r.status, 'added');
  const rows = FC.standings(r.list[0], { value: 30, today: '2026-10-25' });
  assert.deepEqual(rows.map((x) => [x.you ? 'you' : x.by, x.v]), [['Sam', value], ['you', 30]]);
  // the same link a second time changes nothing; Sam's own phone refuses his own result
  assert.equal(FC.applyResult(r.list, envA.result, { now: at(2026, 10, 25, 20) }).status, 'older');
  assert.equal(FC.applyResult(b.list, envA.result, { now: at(2026, 10, 25, 20) }).status, 'own');
  // a 2.3.1 phone's reading of these kinds was 'kind' (a newer Momentum); now an unknown kind still is
  assert.throws(() => SM.readEnvelope({ m: 'momentum', v: 1, k: 'z', d: {} }), (e) => e.reason === 'kind');
  assert.throws(() => SM.readEnvelope({ m: 'momentum', v: 1, k: 'c', d: { n: 'x' } }), (e) => e.reason === 'invalid');
  assert.throws(() => SM.readEnvelope({ m: 'momentum', v: 1, k: 'r', d: { c: 'c-sam0000001' } }),
    (e) => e.reason === 'invalid');
});

test('nothing private in a challenge or result envelope: allow-listed keys, no profile, device, record or entry data', () => {
  const now = at(2026, 10, 20, 9);
  const entry = { ...FC.joinChallenge([], def('reps'), { now, own: true, rand: () => 0.5 }).entry,
    friends: [{ pid: 'p-sam0000001', by: 'Sam', v: 40, d: '2026-10-22' }],
    profile: { name: 'Didier', weightKg: 78 }, device: 'TEB6', rideId: 'r-1729400000000' };
  const c = SM.challengeEnvelope({ ...entry.def, weightKg: 78, startedAt: now }, { by: ' Dad‮ ' });
  const r = SM.resultEnvelope(entry, { value: 40, day: '2026-10-22', by: 'Dad' });
  for (const env of [c, r]) {
    assert.deepEqual(Object.keys(env).sort(), ['a', 'd', 'k', 'l', 'm', 'v'].filter((k) => k in env).sort());
    for (const k of Object.keys(env.d)) assert.ok(SM.ENVELOPE_KEYS[env.k].includes(k), `${env.k}.${k}`);
    const json = JSON.stringify(env);
    for (const bad of ['Didier', 'weight', '78', 'TEB6', 'startedAt', 'rideId', 'friends', 'joinedAt', 'own', 'sw-',
      'cx-', 'profile', 'device']) {
      assert.ok(!json.includes(bad), `${env.k} holds no ${bad}`);
    }
  }
  assert.equal(c.d.by, 'Dad', 'the nickname as typed, cleaned');
  assert.ok(!('pid' in c.d), 'a challenge link carries no participant id');
  assert.deepEqual(Object.keys(r.d).sort(), ['by', 'c', 'd', 'pid', 'v']);
  assert.throws(() => SM.assertPrivate({ ...c, d: { ...c.d, name: 'Didier' } }), (e) => e.reason === 'invalid');
  assert.throws(() => SM.assertPrivate({ ...r, d: { ...r.d, friends: [] } }), (e) => e.reason === 'invalid');
  assert.throws(() => SM.assertPrivate({ ...r, profile: {} }), (e) => e.reason === 'invalid');
  // no nickname typed: none sent (never the profile's)
  assert.ok(!('by' in SM.challengeEnvelope(entry.def).d));
});

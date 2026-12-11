// 3.14 (ARCHITECTURE §10 D56, UX_SPEC §7.70): the recorder asks before an automatic start. After 4 pedalling seconds
// it asks ('autostart-ask'), after 6 more it is due ('autostart-due') and starts — the goal a listener set first, else
// as it is; 3 stopped seconds before then drop the question. The ride begins at the first pedalling second either way.
// Not now arms the lock-out. A frozen page catching up records the same ride. Run: node --test tests/auto-start-ask.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RECORDER_EVENTS, RECORDER_RULES as R } from '../js/ride/recorder.js';
import { T0, rig } from './recorder-rig.mjs';

const PEDAL = { cadence: 85 };
const STOP = { cadence: 0 };
const asking = (opts = {}) => rig({ askFirst: true, ...opts });
const range = (n) => Array.from({ length: n }, (_, k) => k);

test('the rules: ask after 4 pedalling seconds, start 6 seconds later, 3 stopped seconds drop it; 3 events', () => {
  assert.deepEqual([R.askAfterSamples, R.askWaitSec, R.askDropSec], [4, 6, 3]);
  assert.equal(R.autoStartSamples, 2, 'a recorder that does not ask still starts after 2 s');
  for (const type of ['autostart-ask', 'autostart-due', 'autostart-drop']) assert.ok(RECORDER_EVENTS.includes(type), type);
  assert.ok(R.askDropSec <= R.autoPauseSamples, 'a ride asked about never holds a pause in its first seconds');
});

test('4 pedalling seconds ask; 10 start the ride at the first one, every second kept', () => {
  const r = asking();
  r.run(3, PEDAL);
  assert.deepEqual(r.types(), [], 'three seconds: nothing yet');
  r.run(1, PEDAL);
  assert.deepEqual(r.types(), ['autostart-ask']);
  assert.deepEqual(r.of('autostart-ask'), [{ since: T0, dueAt: T0 + 10_000, mode: 'ask' }]);
  assert.equal(r.rec.state, 'idle', 'asking is not riding');
  assert.deepEqual(r.rec.autoStartPending, { since: T0, dueAt: T0 + 10_000, due: false });
  assert.deepEqual(r.rec.stats().autoStartPending, r.rec.autoStartPending);
  assert.equal(r.rec.streams.t.length, 0);
  r.run(5, PEDAL);
  assert.equal(r.rec.state, 'idle', '9 seconds: still asking');
  r.run(1, PEDAL);
  assert.equal(r.rec.state, 'riding');
  assert.deepEqual(r.types(), ['autostart-ask', 'autostart-due', 'state', 'autostart']);
  assert.deepEqual(r.of('autostart-due'), [{ since: T0 }]);
  assert.deepEqual(r.of('state')[0], { state: 'riding', reason: 'auto', prev: 'idle' });
  assert.deepEqual(r.of('autostart'), [{ startedAt: T0 }]);
  assert.equal(r.rec.startedAt, T0, 't0 = the first pedalling second');
  assert.deepEqual(r.rec.streams.t, range(10));
  assert.deepEqual(r.of('sample').map((p) => p.index), range(10));
  assert.equal(r.rec.stats().movingSec, 10);
  assert.equal(r.rec.autoStartPending, null);
});

test('a short stop keeps the question; 3 stopped seconds drop it, and pedalling on asks again', () => {
  const r = asking();
  r.run(5, PEDAL);
  r.run(2, STOP);
  r.run(3, PEDAL);
  assert.equal(r.rec.state, 'riding', 'two stopped seconds do not drop it: due 10 s after the first pedalling one');
  assert.equal(r.rec.startedAt, T0);
  assert.deepEqual(r.rec.streams.t, range(10), 'the stopped seconds are ridden time, as on any ride');

  const s = asking();
  s.run(5, PEDAL);
  s.run(3, STOP);
  assert.deepEqual(s.of('autostart-drop'), [{ reason: 'stopped' }]);
  assert.equal(s.rec.autoStartPending, null);
  s.run(10, STOP);
  assert.equal(s.rec.state, 'idle');
  s.clear();
  s.run(4, PEDAL);
  assert.deepEqual(s.of('autostart-ask'), [{ since: T0 + 18_000, dueAt: T0 + 28_000, mode: 'ask' }], 'asked again');
  s.run(6, PEDAL);
  assert.equal(s.rec.startedAt, T0 + 18_000);
});

test('a choice: the goal set while asking, then confirmAutoStart() — at once, from the first pedalling second', () => {
  const r = asking();
  r.run(6, PEDAL);
  assert.equal(r.rec.setGoal({ type: 'time', value: 1800, zone: null }), true, 'idle: the next ride\'s goal');
  assert.equal(r.rec.confirmAutoStart(), true);
  assert.equal(r.rec.state, 'riding');
  assert.equal(r.rec.startedAt, T0);
  assert.deepEqual(r.rec.streams.t, range(6));
  assert.equal(r.rec.goal.type, 'time');
  assert.equal(r.rec.goal.value, 1800);
  assert.deepEqual(r.of('autostart'), [{ startedAt: T0 }]);
  assert.equal(r.rec.confirmAutoStart(), false, 'nothing asked about any more');
  r.run(4, PEDAL);
  assert.deepEqual(r.of('autostart-due'), [], 'never due once started');
  assert.deepEqual(r.rec.streams.t, range(10));
});

test('a listener of autostart-due sets the session part\'s goal and starts it; with none it starts as it is', () => {
  const r = asking();
  const goal = { type: 'time', value: 2400, zone: null };
  r.rec.on('autostart-due', () => {
    assert.equal(r.rec.state, 'idle', 'still idle while it is delivered');
    assert.equal(r.rec.setGoal(goal), true);
    assert.equal(r.rec.confirmAutoStart(), true);
  });
  r.run(10, PEDAL);
  assert.equal(r.rec.state, 'riding');
  assert.equal(r.rec.goal.value, 2400);
  assert.equal(r.rec.startedAt, T0);
  assert.deepEqual(r.rec.streams.t, range(10));
  assert.equal(r.of('autostart').length, 1, 'one start');

  const plain = asking({ settings: { goals: { ride: { type: 'distance', value: 10_000, zone: null } } } });
  plain.run(10, PEDAL);
  assert.equal(plain.rec.state, 'riding');
  assert.equal(plain.rec.goal.type, 'distance', 'the Bike page\'s goal');
});

test('Start ride while asking begins at the first pedalling second ("manual"); no autostart event', () => {
  const r = asking();
  r.run(5, PEDAL);
  assert.equal(r.rec.start(), true);
  assert.equal(r.rec.state, 'riding');
  assert.equal(r.rec.startedAt, T0);
  assert.deepEqual(r.rec.streams.t, range(5));
  assert.deepEqual(r.of('state')[0], { state: 'riding', reason: 'manual', prev: 'idle' });
  assert.deepEqual(r.of('autostart'), []);
  assert.equal(r.rec.autoStartPending, null);
});

test('Not now: no ride, the lock-out holds while pedalling on and clears after 10 stopped seconds', () => {
  const r = asking();
  r.run(5, PEDAL);
  assert.equal(r.rec.cancelAutoStart(), true);
  assert.deepEqual(r.of('autostart-drop'), [{ reason: 'cancel' }]);
  assert.equal(r.rec.state, 'idle');
  const st = r.rec.stats();
  assert.equal(st.lockout, true);
  assert.equal(st.notNow, true, 'the Ready card says "Not recording"');
  assert.equal(st.autoStartBlocked, true);
  assert.equal(r.rec.cancelAutoStart(), false, 'nothing to cancel any more');
  r.run(30, PEDAL);
  assert.equal(r.rec.state, 'idle', 'pedalling on starts nothing');
  assert.equal(r.of('autostart-ask').length, 1, 'and asks nothing');
  r.run(10, STOP);
  assert.equal(r.rec.stats().lockout, false);
  assert.equal(r.rec.stats().notNow, false);
  r.run(4, PEDAL);
  assert.equal(r.of('autostart-ask').length, 2, 'asked again');
  assert.equal(r.rec.start(), true, 'Start ride works at any time');
});

test('a ride\'s end arms the lock-out without "Not now"', () => {
  const r = asking();
  r.run(10, PEDAL);
  r.rec.finish();
  assert.equal(r.rec.stats().lockout, true);
  assert.equal(r.rec.stats().notNow, false);
});

test('the question goes when auto-start is blocked, switched off, the bike leaves, or on reset()', () => {
  const a = asking();
  a.run(5, PEDAL);
  a.rec.suppressAutoStart('summary', true);
  assert.deepEqual(a.of('autostart-drop'), [{ reason: 'blocked' }]);
  a.run(20, PEDAL);
  assert.equal(a.rec.state, 'idle');

  const b = asking();
  b.run(5, PEDAL);
  b.patch({ ride: { autoStart: false } });
  b.run(1, PEDAL);
  assert.deepEqual(b.of('autostart-drop'), [{ reason: 'blocked' }]);
  b.run(20, PEDAL);
  assert.equal(b.of('autostart-ask').length, 1, 'switched off: never asks');

  const c = asking();
  c.run(5, PEDAL);
  c.rec.setBikeConnected(false);
  assert.deepEqual(c.of('autostart-drop'), [{ reason: 'disconnect' }]);

  const d = asking();
  d.run(5, PEDAL);
  d.rec.reset();
  assert.deepEqual(d.of('autostart-drop'), [{ reason: 'cancel' }]);
  assert.equal(d.rec.autoStartPending, null);

  const e = asking({ connect: false });
  e.run(10, PEDAL);
  assert.deepEqual(e.types(), [], 'no bike, no question');
});

/** One timeline, ticked every 250 ms or in 30-s bursts (a frozen page catching up): the same ride either way. */
function ridden(feed, sec, tickEvery) {
  const r = asking();
  r.run(sec, feed, { tickEvery });
  r.rec.tick();
  const log = r.events.map(({ type, p }) => (type === 'sample' ? ['sample', p.index] : [type, JSON.stringify(p)]));
  return { r, log, streams: JSON.stringify(r.rec.streams), state: r.rec.state };
}

test('a frozen page catching up records the same ride, also when the pedals stop just after it was due', () => {
  const plans = {
    steady: (k) => (k < 40 || k >= 45 ? PEDAL : STOP),
    'stop after due': (k) => (k < 12 || k >= 17 ? PEDAL : STOP),
    'stop before due': (k) => (k < 6 || k >= 9 ? PEDAL : STOP),
  };
  for (const [name, feed] of Object.entries(plans)) {
    const on = ridden(feed, 60, 250);
    const late = ridden(feed, 60, 30_000);
    assert.deepEqual(late.log, on.log, `${name}: the same events in the same order`);
    assert.equal(late.streams, on.streams, `${name}: the same streams`);
    assert.equal(late.state, on.state, name);
  }
  const stop = ridden(plans['stop after due'], 60, 30_000).r;
  assert.equal(stop.rec.startedAt, T0);
  assert.deepEqual(stop.of('autopause'), [{ pausedAt: T0 + 12_000 }], 'paused at the first stopped second');
  const before = ridden(plans['stop before due'], 60, 30_000).r;
  assert.deepEqual(before.of('autostart-drop'), [{ reason: 'stopped' }]);
  assert.equal(before.rec.startedAt, T0 + 9_000, 'asked again once the pedals turned again');
});

// ---- 3.14.1 Settings › Bike rides › Start automatically when I pedal: how and when (UX §7.70) --------------------------

test('settings: the question after autoStartSec pedalling seconds, due autoStartWaitSec later — from the first one', () => {
  const r = asking({ settings: { ride: { autoStartSec: 8, autoStartWaitSec: 12 } } });
  r.run(7, PEDAL);
  assert.deepEqual(r.types(), [], 'seven seconds: nothing yet');
  r.run(1, PEDAL);
  assert.deepEqual(r.of('autostart-ask'), [{ since: T0, dueAt: T0 + 20_000, mode: 'ask' }]);
  r.run(11, PEDAL);
  assert.equal(r.rec.state, 'idle', '19 seconds: still asking');
  r.run(1, PEDAL);
  assert.equal(r.rec.state, 'riding');
  assert.equal(r.rec.startedAt, T0);
  assert.deepEqual(r.rec.streams.t, range(20), 'every second since the first one kept');
});

test('settings: "Ask, and wait for my tap" is never due — a tap starts it at the first second; stopping drops it', () => {
  const r = asking({ settings: { ride: { autoStartMode: 'tap' } } });
  r.run(4, PEDAL);
  assert.deepEqual(r.of('autostart-ask'), [{ since: T0, dueAt: null, mode: 'tap' }]);
  assert.deepEqual(r.rec.autoStartPending, { since: T0, dueAt: null, due: false });
  r.run(116, PEDAL);
  assert.equal(r.rec.state, 'idle', 'two minutes of pedalling: still waiting');
  assert.equal(r.of('autostart-due').length, 0);
  assert.equal(r.rec.confirmAutoStart(), true, 'the tap');
  assert.equal(r.rec.startedAt, T0);
  assert.deepEqual(r.rec.streams.t.slice(0, 120), range(120), 'the two minutes are the ride');

  const s = asking({ settings: { ride: { autoStartMode: 'tap' } } });
  s.run(10, PEDAL);
  s.run(3, STOP);
  assert.deepEqual(s.of('autostart-drop'), [{ reason: 'stopped' }]);
  assert.equal(s.rec.state, 'idle');
});

test('settings: "Start without asking" — asked and due in the same second; with no listener it starts as it is', () => {
  const r = asking({ settings: { ride: { autoStartMode: 'start', autoStartSec: 3 } } });
  r.run(2, PEDAL);
  assert.deepEqual(r.types(), []);
  r.run(1, PEDAL);
  assert.deepEqual(r.types(), ['autostart-ask', 'autostart-due', 'state', 'autostart']);
  assert.deepEqual(r.of('autostart-ask'), [{ since: T0, dueAt: T0 + 3_000, mode: 'start' }]);
  assert.equal(r.rec.startedAt, T0);
  assert.deepEqual(r.rec.streams.t, range(3));
});

test('settings: 30 s before the start still keeps the first pedalling second', () => {
  const r = asking({ settings: { ride: { autoStartMode: 'start', autoStartSec: 30 } } });
  r.run(29, PEDAL);
  assert.equal(r.rec.state, 'idle');
  r.run(1, PEDAL);
  assert.equal(r.rec.state, 'riding');
  assert.equal(r.rec.startedAt, T0);
  assert.deepEqual(r.rec.streams.t, range(30));
});

test('settings: a question keeps the timing it was asked with', () => {
  const r = asking();
  r.run(4, PEDAL);
  r.patch({ ride: { autoStartWaitSec: 30, autoStartMode: 'tap' } });
  r.run(6, PEDAL);
  assert.equal(r.rec.state, 'riding', 'due 10 s after the first second, as it was asked');
  assert.equal(r.rec.startedAt, T0);
});

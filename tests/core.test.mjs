// Unit tests for js/core (run: node --test tests/)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Emitter } from '../js/core/emitter.js';
import * as f from '../js/core/format.js';

test('Emitter: on/off/once/emit and listener isolation', () => {
  const e = new Emitter();
  const seen = [];
  const off = e.on('x', (v) => seen.push(['a', v]));
  e.once('x', (v) => seen.push(['once', v]));
  e.on('x', () => { throw new Error('boom'); });   // must not break other listeners
  const origError = console.error;
  console.error = () => {};
  try {
    e.emit('x', 1);
    e.emit('x', 2);
    off();
    e.emit('x', 3);
  } finally {
    console.error = origError;
  }
  assert.deepEqual(seen, [['a', 1], ['once', 1], ['a', 2]]);
  assert.equal(e.listenerCount('x'), 1); // only the throwing one remains
});

test('Emitter: a listener removed during an emit is not called in that emit', () => {
  const e = new Emitter();
  const seen = [];
  let offB = null;
  e.on('x', () => { seen.push('a'); offB(); });
  offB = e.on('x', () => seen.push('b'));
  e.emit('x');
  e.emit('x');
  assert.deepEqual(seen, ['a', 'a']);
});

test('format: never NaN, dashes for missing', () => {
  for (const v of [null, undefined, NaN, Infinity, 'x']) {
    assert.equal(f.fmtInt(v), '--');
    assert.equal(f.fmtDec(v), '--');
    assert.equal(f.fmtDuration(v), '--');
    assert.equal(f.fmtHm(v), '--');
    assert.equal(f.distance(v).value, '--');
    assert.equal(f.speed(v).value, '--');
  }
});

test('format: durations', () => {
  assert.equal(f.fmtDuration(0), '0:00');
  assert.equal(f.fmtDuration(5), '0:05');
  assert.equal(f.fmtDuration(75), '1:15');
  assert.equal(f.fmtDuration(3725), '1:02:05');
  assert.equal(f.fmtDuration(75, { forceHours: true }), '0:01:15');
  assert.equal(f.fmtHm(45), '45s');
  assert.equal(f.fmtHm(1500), '25m');
  assert.equal(f.fmtHm(3720), '1h 02m');
});

test('format: units', () => {
  assert.deepEqual(f.distance(12345, 'metric'), { value: '12.35', unit: 'km' });
  assert.deepEqual(f.distance(160934.4, 'imperial'), { value: '100.0', unit: 'mi' });
  assert.deepEqual(f.speed(32.18688, 'imperial'), { value: '20.0', unit: 'mph' });
  assert.deepEqual(f.speed(30, 'metric'), { value: '30.0', unit: 'km/h' });
  assert.deepEqual(f.weight(80, 'imperial'), { value: '176.4', unit: 'lb' });
  assert.ok(Math.abs(f.lbToKg(f.kgToLb(72.5)) - 72.5) < 1e-9);
  assert.equal(f.fmtPct(0.734), '73%');
});

test('format: day labels', () => {
  const now = new Date(2026, 10, 25, 18, 0).getTime();
  assert.equal(f.fmtDayLabel(new Date(2026, 10, 25, 7, 0).getTime(), now), 'Today');
  assert.equal(f.fmtDayLabel(new Date(2026, 10, 24, 23, 59).getTime(), now), 'Yesterday');
  assert.notEqual(f.fmtDayLabel(new Date(2026, 10, 20).getTime(), now), '--');
});

// ---- CONTRACT_CHANGES §7 additions (dates are built in local time, so any time zone works) ----

/** Local epoch ms for 2026-11-<day> <h>:<m> (month index 10 = November). */
const nov = (day, h = 12, m = 0) => new Date(2026, 10, day, h, m).getTime();

test('format: new formatters never NaN, dashes (or "" for speech) for missing', () => {
  for (const v of [null, undefined, NaN, Infinity, -Infinity, 'x', {}]) {
    assert.equal(f.fmtSigned(v), '--');
    assert.equal(f.fmtRange(v, 5), '--');
    assert.equal(f.fmtRange(5, v), '--');
    assert.equal(f.fmtWkg(v), '--');
    assert.equal(f.fmtMinutes(v), '--');
    assert.equal(f.fmtCountdown(v), '--');
    assert.equal(f.weekRangeLabel(v), '--');
    assert.equal(f.monthLabel(v), '--');
    assert.equal(f.sayDuration(v), '');
    assert.equal(f.sayDistance(v), '');
    assert.equal(f.distance(v, 'metric', { decimals: 1 }).value, '--');
    if (v !== undefined) assert.equal(f.greetingKey(v), 'night');   // undefined = the default "now" (time-of-day)
    assert.equal(f.rideName(v), 'Ride');
  }
  for (const ms of [8.64e15 + 1, 1e20]) {   // finite but not a valid date: never a RangeError
    assert.equal(f.weekRangeLabel(ms), '--');
    assert.equal(f.monthLabel(ms), '--');
    assert.equal(f.fmtClock(ms), '--');
    assert.equal(f.fmtDate(ms), '--');
    assert.equal(f.fmtDayLabel(ms), '--');
  }
  assert.equal(f.fmtMinutes(-1), '--');
  assert.equal(f.sayDuration(-1), '');
  assert.equal(f.sayDistance(-1), '');
});

test('format: fmtSigned uses + and a true minus (U+2212)', () => {
  assert.equal(f.MINUS, '−');
  assert.equal(f.fmtSigned(9), '+9');
  assert.equal(f.fmtSigned(-7), '−7');
  assert.equal(f.fmtSigned(-7).codePointAt(0), 0x2212);
  assert.equal(f.fmtSigned(2.6), '+3');
  assert.equal(f.fmtSigned(-2.5), '−3');   // symmetric rounding (half away from zero)
  assert.equal(f.fmtSigned(0), '0');
  assert.equal(f.fmtSigned(-0), '0');
  assert.equal(f.fmtSigned(-0.4), '0');          // rounds to zero → no sign
  assert.equal(f.fmtSigned(1.25, 1), '+1.3');
  assert.equal(f.fmtSigned(-1.25, 1), '−1.3');
  assert.equal(f.fmtSigned(0.04, 1), '0.0');
  assert.equal(f.fmtSigned(5, 'x'), '+5');       // bad digits → 0
});

test('format: fmtRange joins with an en dash, no spaces', () => {
  assert.equal(f.EN_DASH, '–');
  assert.equal(f.fmtRange(150, 179), '150–179');
  assert.equal(f.fmtRange(149.6, 179.4), '150–179');
  assert.equal(f.fmtRange(78, 85), '78–85');
  assert.equal(f.fmtRange(1.234, 2.345, 1), '1.2–2.3');
});

test('format: fmtWkg and the D6 precision table', () => {
  assert.equal(f.fmtWkg(2.3333), '2.33');
  assert.equal(f.fmtWkg(2.3333, { live: true }), '2.3');
  assert.equal(f.fmtWkg(2.3333, { live: false }), '2.33');
  assert.equal(f.fmtWkg(2, null), '2.00');
  assert.equal(f.fmtWkg(196 / 78), '2.51');
  assert.ok(Object.isFrozen(f.PRECISION));
  assert.deepEqual(
    [f.PRECISION.power, f.PRECISION.cadence, f.PRECISION.heartRate, f.PRECISION.kcal, f.PRECISION.kj],
    [0, 0, 0, 0, 0],
  );
  assert.deepEqual([f.PRECISION.speed, f.PRECISION.distance, f.PRECISION.wkgLive, f.PRECISION.wkg], [1, 2, 1, 2]);
  assert.deepEqual([f.PRECISION.if, f.PRECISION.vi, f.PRECISION.ef, f.PRECISION.tss], [2, 2, 2, 0]);
});

test('format: distance with fixed decimals (small tiles use 1)', () => {
  assert.deepEqual(f.distance(12345, 'metric', { decimals: 1 }), { value: '12.3', unit: 'km' });
  assert.deepEqual(f.distance(12345, 'metric', { decimals: 0 }), { value: '12', unit: 'km' });
  assert.deepEqual(f.distance(123456, 'metric', { decimals: 2 }), { value: '123.46', unit: 'km' });
  assert.deepEqual(f.distance(12345, 'imperial', { decimals: 1 }), { value: '7.7', unit: 'mi' });
  for (const decimals of [undefined, -1, 1.5, 4, '1']) {
    assert.deepEqual(f.distance(12345, 'metric', { decimals }), { value: '12.35', unit: 'km' });
  }
  assert.deepEqual(f.distance(12345, 'metric', null), { value: '12.35', unit: 'km' });
  assert.deepEqual(f.distance(160934.4, 'imperial', {}), { value: '100.0', unit: 'mi' });
});

test('format: fmtMinutes — whole minutes, rounded down', () => {
  assert.equal(f.fmtMinutes(5880), '1 h 38 min');
  assert.equal(f.fmtMinutes(1920), '32 min');
  assert.equal(f.fmtMinutes(1979), '32 min');
  assert.equal(f.fmtMinutes(0), '0 min');
  assert.equal(f.fmtMinutes(59), '0 min');
  assert.equal(f.fmtMinutes(3599), '59 min');
  assert.equal(f.fmtMinutes(3600), '1 h');
  assert.equal(f.fmtMinutes(3660), '1 h 1 min');
  assert.equal(f.fmtMinutes(7560), '2 h 6 min');
  assert.equal(f.fmtMinutes(40500), '11 h 15 min');
});

test('format: fmtCountdown — m:ss rounded up, never negative', () => {
  assert.equal(f.fmtCountdown(291), '4:51');
  assert.equal(f.fmtCountdown(290.2), '4:51');
  assert.equal(f.fmtCountdown(300), '5:00');
  assert.equal(f.fmtCountdown(0.1), '0:01');
  assert.equal(f.fmtCountdown(0), '0:00');
  assert.equal(f.fmtCountdown(-12), '0:00');
  assert.equal(f.fmtCountdown(379), '6:19');
  assert.equal(f.fmtCountdown(3725), '1:02:05');
});

test('format: weekRangeLabel — Monday to Sunday, en dash, no year', () => {
  assert.equal(f.weekRangeLabel(nov(23), 'en-GB'), '23–29 Nov');
  assert.equal(f.weekRangeLabel(nov(16, 0, 0), 'en-GB'), '16–22 Nov');
  assert.equal(f.weekRangeLabel(nov(23, 23, 59), 'en-GB'), '23–29 Nov');   // any time on the Monday
  assert.equal(f.weekRangeLabel(nov(30), 'en-GB'), '30 Nov – 6 Dec');
  assert.equal(f.weekRangeLabel(new Date(2026, 11, 28).getTime(), 'en-GB'), '28 Dec – 3 Jan');
  assert.equal(f.weekRangeLabel(new Date(2026, 2, 23).getTime(), 'en-GB'), '23–29 Mar');   // EU DST starts 29 Mar
  assert.equal(f.weekRangeLabel(new Date(2026, 9, 19).getTime(), 'en-GB'), '19–25 Oct');   // EU DST ends 25 Oct
  assert.equal(f.weekRangeLabel(new Date(2026, 10, 2).getTime(), 'en-US'), 'Nov 2–8');      // US DST ends 1 Nov
  assert.equal(f.weekRangeLabel(nov(23), 'en-US'), 'Nov 23–29');
  assert.match(f.weekRangeLabel(nov(23)), /23.*29|29.*23/);   // device locale
});

test('format: monthLabel', () => {
  assert.equal(f.monthLabel(nov(15), 'en-GB'), 'November 2026');
  assert.equal(f.monthLabel(new Date(2027, 0, 1).getTime(), 'en-US'), 'January 2027');
  assert.match(f.monthLabel(nov(15)), /2026/);   // device locale
});

test('format: greetingKey boundaries (UX §5.1.1)', () => {
  const cases = [
    [0, 0, 'night'], [4, 59, 'night'], [5, 0, 'morning'], [11, 59, 'morning'], [12, 0, 'afternoon'],
    [16, 59, 'afternoon'], [17, 0, 'evening'], [21, 59, 'evening'], [22, 0, 'night'], [23, 59, 'night'],
  ];
  for (const [h, m, key] of cases) assert.equal(f.greetingKey(nov(25, h, m)), key, `${h}:${m}`);
  assert.ok(['morning', 'afternoon', 'evening', 'night'].includes(f.greetingKey()));
});

test('format: rideName by start hour, zone goals by zone name (UX §9.7)', () => {
  const cases = [
    [0, 0, 'Night ride'], [4, 59, 'Night ride'], [5, 0, 'Morning ride'], [10, 59, 'Morning ride'],
    [11, 0, 'Lunch ride'], [13, 59, 'Lunch ride'], [14, 0, 'Afternoon ride'], [16, 59, 'Afternoon ride'],
    [17, 0, 'Evening ride'], [21, 59, 'Evening ride'], [22, 0, 'Night ride'],
  ];
  for (const [h, m, name] of cases) assert.equal(f.rideName(nov(25, h, m)), name, `${h}:${m}`);
  const at = nov(25, 18, 12);
  assert.equal(f.rideName(at, { type: 'free', value: null, zone: null }), 'Evening ride');
  assert.equal(f.rideName(at, { type: 'time', value: 1800, zone: null }), 'Evening ride');
  const zones = ['Recovery ride', 'Endurance ride', 'Tempo ride', 'Threshold ride', 'VO2 max ride'];
  zones.forEach((name, i) => assert.equal(f.rideName(at, { type: 'zone', value: 1800, zone: i + 1 }), name));
  for (const zone of [0, 6, '3', null]) assert.equal(f.rideName(at, { type: 'zone', zone }), 'Evening ride');
  assert.equal(f.rideName(null, { type: 'zone', value: 1800, zone: 3 }), 'Tempo ride');
});

test('format: sayDuration (UX §9.5 voice formats)', () => {
  assert.equal(f.sayDuration(1200), '20 minutes');
  assert.equal(f.sayDuration(1259), '20 minutes');
  assert.equal(f.sayDuration(3900), '1 hour 5 minutes');
  assert.equal(f.sayDuration(60), '1 minute');
  assert.equal(f.sayDuration(3600), '1 hour');
  assert.equal(f.sayDuration(7260), '2 hours 1 minute');
  assert.equal(f.sayDuration(7320), '2 hours 2 minutes');
  assert.equal(f.sayDuration(45), '45 seconds');
  assert.equal(f.sayDuration(1.9), '1 second');
  assert.equal(f.sayDuration(0), '0 seconds');
});

test('format: sayDistance (UX §9.5 voice formats)', () => {
  assert.equal(f.sayDistance(10400), '10.4 kilometres');
  assert.equal(f.sayDistance(10440), '10.4 kilometres');
  assert.equal(f.sayDistance(1000), '1 kilometre');
  assert.equal(f.sayDistance(2000, 'metric'), '2 kilometres');
  assert.equal(f.sayDistance(500), '0.5 kilometres');
  assert.equal(f.sayDistance(0), '0 kilometres');
  assert.equal(f.sayDistance(6.5 * 1609.344, 'imperial'), '6.5 miles');
  assert.equal(f.sayDistance(1609.344, 'imperial'), '1 mile');
  assert.equal(f.sayDistance(16093.44, 'imperial'), '10 miles');
});

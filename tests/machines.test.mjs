// Stage 5 machines (ARCHITECTURE §10 D55, UX §7.69): the Treadmill / Rower Data and RSC parsers and the belt
// encoders; MachineConnection over the demo machines (js/ble/sim-machines.js, real FTMS bytes) with fake timers —
// connect, readings, belt speed and incline, the urgent Stop, a rower without control, the wrong machine; the
// MachineRecorder (moving time, counters, pause, splits, kcal, a rower without distance, snapshot / restore, the
// record); activity counting; History's names and rows; the live notification; the copy. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FakeClock } from './fakes/fake-bluetooth.mjs';
import {
  cmd, parseRowerData, parseTreadmillData, rowerDataToReading, treadmillDataToReading,
} from '../js/ble/protocols/ftms.js';
import { parseRscMeasurement, rscToReading } from '../js/ble/protocols/rsc.js';
import { MachineConnection, snapTo } from '../js/ble/machine.js';
import { DemoMachine, demoBluetooth, pace500FromWatts } from '../js/ble/sim-machines.js';
import { MACHINE_RULES, MachineRecorder, treadmillKcalPerSec } from '../js/machine/machine-recorder.js';
import { KINDS, goalSec, isMachine, workSec } from '../js/core/activity.js';
import { machineDistance, machineName, machineRowModel, pace500Text } from '../js/ui/machine-format.js';
import { liveNotice } from '../js/native/live.js';
import { formatLogEntry, mergeLogs } from '../js/ui/views/diagnostics.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const u16 = (v) => [v & 0xff, (v >>> 8) & 0xff];
const u24 = (v) => [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff];
const tr = (dict) => (key, params = {}) => String(dict[key] ?? key).replace(/\{(\w+)\}/g, (_, k) => String(params[k] ?? ''));
const TYPES = ['treadmill', 'rower', 'crosstrainer'];

// ---- parsers and encoders --------------------------------------------------------------------------------------------

test('Treadmill Data 0x2ACD: speed, distance, incline, energy, heart rate, elapsed; "not available" fields absent', () => {
  // flags: distance (2), inclination + ramp (3), energy (7), heart rate (8), elapsed (10); bit 0 clear = speed
  const flags = (1 << 2) | (1 << 3) | (1 << 7) | (1 << 8) | (1 << 10);
  const bytes = [...u16(flags), ...u16(850), ...u24(1234), ...u16(15), ...u16(0x7fff), ...u16(87), ...u16(0xffff), 0xff,
    132, ...u16(600)];
  const p = parseTreadmillData(Uint8Array.from(bytes));
  assert.equal(p.truncated, false);
  assert.equal(p.trailingBytes, 0);
  assert.equal(p.fields.rampAngle, undefined, 'ramp angle 0x7FFF = not available');
  assert.equal(p.fields.energyPerHour, undefined);
  assert.deepEqual(treadmillDataToReading(p), { speed: 8.5, distance: 1234, incline: 1.5, energy: 87, heartRate: 132,
    elapsed: 600 });
  // a negative incline (s16)
  const down = parseTreadmillData(Uint8Array.from([...u16(1 << 3), ...u16(500), ...u16(-20 & 0xffff), ...u16(0)]));
  assert.equal(treadmillDataToReading(down).incline, -2);
});

test('Treadmill Data: the pace field is one byte or two, decided by the frame length', () => {
  const one = parseTreadmillData(Uint8Array.from([...u16(1 << 5), ...u16(1000), 60]));
  assert.equal(one.paceBytes, 1);
  assert.equal(one.fields.instantaneousSpeed, 10);
  assert.equal(one.fields.instantaneousPace, 60);
  assert.equal(one.truncated, false);
  const two = parseTreadmillData(Uint8Array.from([...u16(1 << 5), ...u16(1000), ...u16(360)]));
  assert.equal(two.paceBytes, 2);
  assert.equal(two.fields.instantaneousPace, 360);
  assert.equal(two.trailingBytes, 0);
});

test('Rower Data 0x2AD1: stroke rate in halves, stroke count, distance, pace per 500 m, watts', () => {
  // bit 0 clear = stroke rate + count; distance (2), pace (3), power (5), energy (8), heart rate (9), elapsed (11)
  const flags = (1 << 2) | (1 << 3) | (1 << 5) | (1 << 8) | (1 << 9) | (1 << 11);
  const bytes = [...u16(flags), 49, ...u16(120), ...u24(500), ...u16(125), ...u16(180), ...u16(30), ...u16(0xffff), 0xff,
    140, ...u16(300)];
  const p = parseRowerData(Uint8Array.from(bytes));
  assert.equal(p.truncated, false);
  assert.deepEqual(rowerDataToReading(p), { cadence: 24.5, strokes: 120, distance: 500, pace500: 125, power: 180,
    energy: 30, heartRate: 140, elapsed: 300 });
  // More Data (bit 0 set): no stroke rate or count in this record
  const more = rowerDataToReading(parseRowerData(Uint8Array.from([...u16(1 | (1 << 2)), ...u24(510)])));
  assert.deepEqual(more, { distance: 510 });
  // a pace of 0 (not rowing) is no pace; short input never throws
  const idle = rowerDataToReading(parseRowerData(Uint8Array.from([...u16(1 << 3), 0, ...u16(0), ...u16(0)])));
  assert.equal(idle.pace500, undefined);
  assert.equal(idle.cadence, 0);
  const cut = parseRowerData(Uint8Array.from([...u16(1 << 2), 1]));
  assert.equal(cut.truncated, true);
});

test('RSC 0x2A53 (a footpod): speed in 1/256 m/s → km/h, cadence, stride, total distance in dm → m', () => {
  const p = parseRscMeasurement(Uint8Array.from([0x07, ...u16(768), 170, ...u16(105), 0x39, 0x30, 0x00, 0x00]));
  assert.equal(p.truncated, false);
  assert.equal(p.running, true);
  assert.equal(p.strideLength, 1.05);
  assert.deepEqual(rscToReading(p), { speed: 10.8, cadence: 170, distance: 1234.5 });
  assert.equal(parseRscMeasurement(Uint8Array.from([0x00, 0x00])).truncated, true);
  assert.deepEqual(rscToReading(parseRscMeasurement([0x02, ...u16(512), 160, 0x01])), { speed: 7.2, cadence: 160 });
});

test('belt encoders: Set Target Speed ×100, Set Target Inclination ×10 signed, Start, Stop, Pause', () => {
  assert.deepEqual([...cmd.setTargetSpeed(8.5)], [0x02, 0x52, 0x03]);
  assert.deepEqual([...cmd.setTargetInclination(1.5)], [0x03, 0x0f, 0x00]);
  assert.deepEqual([...cmd.setTargetInclination(-1.5)], [0x03, 0xf1, 0xff]);
  assert.deepEqual([...cmd.startOrResume()], [0x07]);
  assert.deepEqual([...cmd.stop()], [0x08, 0x01]);
  assert.deepEqual([...cmd.pause()], [0x08, 0x02]);
  assert.deepEqual([...cmd.setTargetSpeed('x')], [0x02, 0x00, 0x00], 'an encoder never throws');
});

test('snapTo keeps a target inside the machine range, on its step', () => {
  const range = { min: 1, max: 18, step: 0.1 };
  assert.equal(snapTo(25, range), 18);
  assert.equal(snapTo(0, range), 1);
  assert.equal(snapTo(8.46, range), 8.5);
  assert.equal(snapTo(3.3, { min: 0, max: 15, step: 0.5 }), 3.5);
});

// ---- MachineConnection over the demo machines ------------------------------------------------------------------------

async function demo(type, { as = type } = {}) {
  const clock = new FakeClock();
  const bluetooth = demoBluetooth(type, {
    setInterval: clock.setInterval, clearInterval: clock.clearInterval, setTimeout: clock.setTimeout, random: () => 0.5,
  });
  const m = new MachineConnection({ type: as, demo: true, bluetooth, now: clock.now, setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout, androidVersion: null });
  const ev = { readings: [], statuses: [] };
  m.on('data', (r) => ev.readings.push(r));
  m.on('machine-status', (s) => ev.statuses.push(s));
  const done = m.connect();
  await clock.tick(500);
  const ok = await done;
  return { clock, bluetooth, m, ev, ok, last: () => ev.readings.reduce((acc, r) => ({ ...acc, ...r }), {}) };
}

test('demo treadmill: connects over FTMS, declares belt control from its ranges, sends real data', async () => {
  const d = await demo('treadmill');
  assert.equal(d.ok, true, `connect failed: ${d.m.lastError}`);
  assert.equal(d.m.state, 'connected');
  assert.equal(d.m.info.protocol, 'ftms');
  assert.equal(d.m.info.demo, true);
  assert.equal(d.m.info.name, 'Demo treadmill');
  const caps = d.m.capabilities;
  assert.deepEqual(caps.speedControl, { min: 1, max: 18, step: 0.1 });
  assert.deepEqual(caps.inclineControl, { min: 0, max: 15, step: 0.5 });
  assert.equal(caps.control, true);
  assert.equal(caps.strokes, false);
  await d.clock.tick(8000);   // the demo runner presses Start after 3 s
  assert.ok(d.ev.readings.length >= 8);
  assert.ok(d.ev.readings.every((r) => r.source === 'machine'));
  assert.ok(d.last().speed > 0, 'the belt moves');
  assert.ok(d.last().distance > 0);
  assert.ok(d.last().heartRate > 0);
  await d.m.disconnect();
  await d.clock.tick(2000);
  assert.equal(d.clock.pending, 0, 'no timer left behind');
});

test('demo treadmill: the app sets the speed and the incline, the belt follows; Stop stops it', async () => {
  const d = await demo('treadmill');
  assert.equal(d.ok, true);
  const speed = d.m.setSpeed(8.5);
  const incline = d.m.setIncline(2);
  await d.clock.tick(200);
  assert.equal(await speed, true);
  assert.equal(await incline, true);
  await d.clock.tick(12_000);   // 1 km/h and 0.5 % a second
  assert.equal(d.last().speed, 8.5);
  assert.equal(d.last().incline, 2);
  assert.ok(d.ev.statuses.some((s) => s.code === 0x05), 'Target Speed Changed reported');
  const stop = d.m.stopBelt();
  await d.clock.tick(200);
  assert.equal(await stop, true);
  await d.clock.tick(12_000);
  assert.equal(d.last().speed, 0, 'the belt stopped');
  assert.ok(d.ev.statuses.some((s) => s.code === 0x02), 'Stopped or Paused by the User reported');
  const again = d.m.stopBelt();
  await d.clock.tick(200);
  assert.equal(await again, true, 'Stop on a stopped belt is fine (already in that state)');
  await d.m.disconnect();
});

test('demo treadmill: Stop is urgent — the command waiting for its answer and the queued ones are dropped', async () => {
  const d = await demo('treadmill');
  assert.equal(await (async () => { const p = d.m.setSpeed(6); await d.clock.tick(200); return p; })(), true);
  const waiting = d.m.setSpeed(12);
  await d.clock.flush();          // written, its answer not yet in
  const queued = d.m.setIncline(4);
  const stop = d.m.stopBelt();
  await d.clock.tick(200);
  assert.equal(await stop, true);
  assert.equal(await waiting, false);
  assert.equal(await queued, false);
  await d.clock.tick(15_000);
  assert.equal(d.last().speed, 0);
  assert.equal(d.last().incline ?? 0, 0, 'the queued incline never went out');
  await d.m.disconnect();
});

test('demo rower: strokes, rate, pace per 500 m and watts; no belt to control', async () => {
  const d = await demo('rower');
  assert.equal(d.ok, true);
  const caps = d.m.capabilities;
  assert.equal(caps.speedControl, null);
  assert.equal(caps.control, false);
  assert.equal(caps.strokes, true);
  await d.clock.tick(12_000);
  const r = d.last();
  assert.ok(r.cadence > 0 && r.strokes > 0 && r.power > 0, JSON.stringify(r));
  assert.equal(r.pace500, Math.round(pace500FromWatts(r.power)));
  assert.equal(await d.m.setSpeed(5), false);
  assert.equal(await d.m.stopBelt(), false);
  await d.m.disconnect();
});

test('the wrong machine: a treadmill picked as a rower fails with no-service and says what it is', async () => {
  const d = await demo('treadmill', { as: 'rower' });
  assert.equal(d.ok, false);
  assert.equal(d.m.lastErrorCode, 'no-service');
  assert.equal(d.m.found, 'treadmill');
});

test('DemoMachine: a treadmill under control only follows the app; out-of-range targets are refused', () => {
  const m = new DemoMachine('treadmill', { random: () => 0.5 });
  assert.deepEqual([...m.control(Uint8Array.of(0x02, ...u16(500)))], [0x80, 0x02, 0x05], 'control not permitted yet');
  assert.deepEqual([...m.control(Uint8Array.of(0x00))], [0x80, 0x00, 0x01]);
  assert.deepEqual([...m.control(Uint8Array.of(0x02, ...u16(2500)))], [0x80, 0x02, 0x03], '25 km/h: invalid');
  assert.deepEqual([...m.control(Uint8Array.of(0x02, ...u16(600)))], [0x80, 0x02, 0x01]);
  for (let i = 0; i < 10; i++) m.step();
  assert.equal(m.speed, 6);
  assert.deepEqual([...m.control(Uint8Array.of(0x08, 0x01))], [0x80, 0x08, 0x01]);
  assert.deepEqual([...m.control(Uint8Array.of(0x08, 0x01))], [0x80, 0x08, 0x04], 'stopped already');
});

// ---- the recorder ------------------------------------------------------------------------------------------------------

const T0 = 1_800_000_000_000;

/** Feed `sec` seconds of readings from `reading(i)` (i from 1), one a second, ticking. */
function feed(rec, clock, sec, reading) {
  for (let i = 1; i <= sec; i++) {
    clock.t += 1000;
    rec.addReading(reading(i), clock.t);
    rec.tick(clock.t);
  }
}

function treadmillRun({ units = 'metric' } = {}) {
  const clock = { t: T0 };
  const rec = new MachineRecorder({ type: 'treadmill', units, profile: { weightKg: 70 }, now: () => clock.t });
  rec.start(T0);
  rec.addReading({ speed: 9, distance: 0, incline: 2, heartRate: 120 }, T0);
  return { rec, clock };
}

test('MachineRecorder: a treadmill run from the machine counters — distance, climb, ACSM kcal, the record', () => {
  const { rec, clock } = treadmillRun();
  feed(rec, clock, 120, (i) => ({ speed: 9, distance: 2.5 * i, incline: 2, heartRate: 120 }));
  assert.equal(rec.isShort(), false);
  const { record, streams } = rec.finish(clock.t);
  const s = record.summary;
  assert.equal(record.kind, 'machine');
  assert.equal(record.id, `m${T0}`);
  assert.equal(record.source, 'machine');
  assert.deepEqual(record.machine.type, 'treadmill');
  assert.equal(s.movingSec, 120);
  assert.equal(s.distanceM, 300);
  assert.equal(s.avgSpeedKmh, 9);
  assert.equal(s.paceSecKm, 400);
  assert.equal(s.climbM, 6);
  assert.equal(s.avgIncline, 2);
  assert.equal(s.avgHr, 120);
  assert.equal(s.kcalSource, 'acsm');
  assert.equal(s.kcal, Math.round(120 * treadmillKcalPerSec(9, 2, 70)));
  assert.deepEqual(record.machine.splits, [{ n: 1, sec: 120, m: 300, hr: 120, part: true }]);
  assert.equal(streams.t.length, 120);
  assert.equal(streams.power, undefined, 'an empty stream is left out');
});

test('MachineRecorder: paused seconds and metres do not count; the counter baseline follows the pause', () => {
  const { rec, clock } = treadmillRun();
  feed(rec, clock, 60, (i) => ({ speed: 9, distance: 2.5 * i, incline: 2 }));
  rec.pause();
  feed(rec, clock, 30, (i) => ({ speed: 9, distance: 150 + 2.5 * i, incline: 2 }));   // the belt runs on
  rec.resume();
  feed(rec, clock, 30, (i) => ({ speed: 9, distance: 225 + 2.5 * i, incline: 2 }));
  const { record } = rec.finish(clock.t);
  assert.equal(record.summary.movingSec, 90);
  assert.equal(record.summary.distanceM, 225);
  assert.equal(record.summary.elapsedSec, 120);
});

test('MachineRecorder: splits of 1 km (1 mile in imperial units), 500 m on a rower', () => {
  const metric = treadmillRun();
  feed(metric.rec, metric.clock, 450, (i) => ({ speed: 9, distance: 2.5 * i }));
  assert.equal(metric.rec.splits.length, 1);
  assert.equal(metric.rec.splits[0].sec, 400);
  const imperial = treadmillRun({ units: 'imperial' });
  feed(imperial.rec, imperial.clock, 450, (i) => ({ speed: 9, distance: 2.5 * i }));
  assert.equal(imperial.rec.splits.length, 0, '1125 m is not a mile yet');
  const clock = { t: T0 };
  const row = new MachineRecorder({ type: 'rower', now: () => clock.t });
  row.start(T0);
  row.addReading({ distance: 0, strokes: 0, cadence: 26, power: 200, pace500: 100 }, T0);
  feed(row, clock, 150, (i) => ({ distance: 5 * i, strokes: Math.floor(i * 26 / 60), cadence: 26, power: 200, pace500: 100 }));
  const { record } = row.finish(clock.t);
  assert.deepEqual(record.machine.splits.map(({ sec, m, part }) => [sec, m, !!part]), [[100, 500, false], [50, 250, true]]);
  assert.equal(record.summary.pace500Sec, 100);
  assert.equal(record.summary.strokes, Math.floor(150 * 26 / 60));
  assert.equal(record.summary.avgPower, 200);
  assert.equal(record.summary.kcalSource, 'power');
});

test('MachineRecorder: a rower that sends no distance is kept after a minute of strokes', () => {
  const clock = { t: T0 };
  const row = new MachineRecorder({ type: 'rower', now: () => clock.t });
  row.start(T0);
  feed(row, clock, 30, () => ({ cadence: 24, power: 150 }));
  assert.equal(row.isShort(), true, 'under a minute');
  feed(row, clock, 40, () => ({ cadence: 24, power: 150 }));
  assert.equal(row.distanceM, 0);
  assert.equal(row.isShort(), false);
  const { record } = row.finish(clock.t);
  assert.equal(record.summary.strokes, 28);
  assert.equal(record.summary.pace500Sec, null);
  // a treadmill still needs 100 m
  const t = treadmillRun();
  feed(t.rec, t.clock, 70, () => ({ speed: 2 }));
  assert.ok(t.rec.distanceM < MACHINE_RULES.shortM);
  assert.equal(t.rec.isShort(), true);
});

test('MachineRecorder: snapshot → restore comes back paused and carries on; garbage gives null', () => {
  const { rec, clock } = treadmillRun();
  feed(rec, clock, 60, (i) => ({ speed: 9, distance: 2.5 * i, incline: 2 }));
  const back = MachineRecorder.restore(JSON.parse(JSON.stringify(rec.snapshot())), { now: () => clock.t });
  assert.equal(back.state, 'paused');
  assert.equal(back.movingSec, 60);
  assert.equal(back.distanceM, 150);
  back.resume();
  feed(back, clock, 30, (i) => ({ speed: 9, distance: 1000 + 2.5 * i, incline: 2 }));   // a reconnect: a new baseline
  assert.equal(back.movingSec, 90);
  assert.equal(back.distanceM, 150 + 29 * 2.5);
  assert.equal(MachineRecorder.restore(null), null);
  assert.equal(MachineRecorder.restore({ v: 2 }), null);
});

// ---- counting, names, rows, the live notification -----------------------------------------------------------------

test('activity: a machine session counts like cardio; a demo session never counts', () => {
  assert.ok(KINDS.includes('machine'));
  const { rec, clock } = treadmillRun();
  feed(rec, clock, 120, (i) => ({ speed: 9, distance: 2.5 * i }));
  const real = rec.finish(clock.t).record;
  assert.equal(isMachine(real), true);
  assert.equal(workSec(real), 120);
  assert.equal(goalSec(real), 120);
  const sim = { ...real, source: 'sim' };
  assert.equal(goalSec(sim), 0);
});

test('machine names and History rows: the time of day, a typed name wins, a rower in metres', () => {
  const at = (h) => new Date(2026, 11, 9, h, 30).getTime();
  assert.equal(machineName({ startedAt: at(7), machine: { type: 'treadmill' } }), EN['mach.name.treadmill.morning']);
  assert.equal(EN['mach.name.treadmill.morning'], 'Morning treadmill');
  assert.equal(machineName({ startedAt: at(19), machine: { type: 'rower' } }), EN['mach.name.rower.evening']);
  assert.equal(machineName({ machine: { type: 'crosstrainer' } }), EN['mach.name.crosstrainer.any']);
  assert.equal(machineName({ name: '  Hill   walk ', machine: { type: 'treadmill' } }), 'Hill walk');
  assert.equal(machineName({ startedAt: at(7), machine: { type: 'kayak' } }), EN['mach.name.treadmill.morning']);
  const row = machineRowModel({ startedAt: at(7), machine: { type: 'rower' },
    summary: { distanceM: 4250.4, movingSec: 1200, kcal: 300 } });
  assert.equal(row.kind, EN['mach.kind.rower']);
  assert.equal(row.kpi, '4250 m');
  assert.equal(row.sub, `300 ${EN['unit.kcal']}`);
  assert.equal(row.icon, 'rower');
  assert.ok(row.meta.includes('20:00'));
  assert.deepEqual(machineDistance(5120, 'treadmill', 'metric'), { value: '5.12', unit: 'km' });
  assert.equal(pace500Text(125), '2:05');
  assert.equal(pace500Text(0), '--');
  assert.equal(pace500Text(700), '--');
});

test('live notification: a machine session shows its watts only when it makes some, and stays shown', () => {
  const t = tr(EN);
  const n = liveNotice({ kind: 'machine', name: 'Rower', paused: false, timeSec: 600, hr: 130, power: 150,
    distanceM: 2500, units: 'metric', bluetooth: true }, t);
  assert.ok(n.title.includes('Rower') && n.title.includes('10:00'));
  assert.ok(n.text.startsWith(`150 ${EN['unit.w']}`));
  assert.ok(n.text.includes('130'));
  assert.equal(n.keepShown, true);
  assert.equal(n.bluetooth, true);
  const walk = liveNotice({ kind: 'machine', name: 'Treadmill', timeSec: 60, power: 0, hr: 100 }, t);
  assert.ok(!walk.text.includes(EN['unit.w']));
  const ride = liveNotice({ kind: 'ride', timeSec: 60, power: 0 }, t);
  assert.ok(ride.text.includes(`0 ${EN['unit.w']}`), 'a ride keeps showing 0 W');
});

test('Diagnostics: the machine log joins the bike and strap logs, marked "Machine"', () => {
  const merged = mergeLogs([{ at: 1, text: 'bike' }], [{ at: 3, text: 'strap' }], 500, [{ at: 2, text: 'belt' }]);
  assert.deepEqual(merged.map((e) => [e.text, e.src]), [['bike', 'bike'], ['belt', 'machine'], ['strap', 'hrm']]);
  assert.ok(formatLogEntry({ at: 2, kind: 'tx', text: 'Control Point: Stop', src: 'machine' }).includes('Machine'));
  assert.deepEqual(mergeLogs([{ at: 1, text: 'b' }], [], 1, [{ at: 2, text: 'm' }]).map((e) => e.text), ['m']);
});

// ---- copy, files ---------------------------------------------------------------------------------------------------

const MACHINE_FILES = ['js/ui/views/machine.js', 'js/ui/views/machine-detail.js', 'js/ui/machine-run.js',
  'js/ui/machine-format.js'];

test('every key the machine pages use is in English, French and German', () => {
  const keys = new Set();
  for (const file of MACHINE_FILES) {
    for (const m of read(file).matchAll(/\bt\(\s*'([a-zA-Z0-9_.]+)'/g)) keys.add(m[1]);
  }
  const SLOTS = ['morning', 'lunch', 'afternoon', 'evening', 'night', 'any'];
  for (const ty of TYPES) {
    keys.add(`mach.type.${ty}`);
    keys.add(`mach.kind.${ty}`);
    keys.add(`mach.err.not.${ty}`);
    keys.add(`mach.err.found.${ty}`);
    keys.add(`mach.line.choose.${ty}`);
    for (const s of SLOTS) keys.add(`mach.name.${ty}.${s}`);
  }
  keys.add('mach.err.found.bike');
  assert.ok(keys.size > 60, `only ${keys.size} keys found`);
  const missing = [...keys].filter((k) => typeof EN[k] !== 'string' && typeof EN[`${k}.other`] !== 'string');
  assert.deepEqual(missing, []);
  for (const [lang, dict] of [['fr', FR], ['de', DE]]) {
    const absent = Object.keys(EN).filter((k) => k.startsWith('mach.') && typeof dict[k] !== 'string');
    assert.deepEqual(absent, [], `${lang} lacks machine copy`);
  }
});

test('the new files are precached and the stylesheet is linked', () => {
  const sw = read('sw.js');
  for (const f of [...MACHINE_FILES, 'js/ble/machine.js', 'js/ble/ftms-control.js', 'js/ble/sim-machines.js',
    'js/ble/protocols/rsc.js', 'js/machine/machine-recorder.js', 'css/machines.css']) {
    assert.ok(sw.includes(`'./${f}'`), `${f} not in PRECACHE`);
  }
  assert.ok(read('index.html').includes('href="css/machines.css"'));
});

// Unit tests for the pure helpers of the Settings, Diagnostics and Onboarding views (run: npm test).
// Settings: steppers, typed numbers, units, auto lap, row values, FTP suggestion, restore, recalculation.
// Diagnostics: UUIDs, log lines and capture, rates, silence, "used as", data-quality checks, report text.
// Onboarding: initial form (locale units), the step-2 patch (hard-range clamping, D1 provisional FTP), finish patch.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../js/ui/views/settings.js';
import * as D from '../js/ui/views/diagnostics.js';
import * as O from '../js/ui/views/onboarding.js';
import { readFileSync } from 'node:fs';
import { DEFAULT_SETTINGS, mergeSettings, patchSettings } from '../js/core/settings.js';
import { STRINGS } from '../js/i18n/en.js';

const NOW_YEAR = 2026;
const SIG = (hex) => `0000${hex}-0000-1000-8000-00805f9b34fb`;
const local = (h, m, s, ms = 0) => new Date(2026, 10, 26, h, m, s, ms).getTime();

// ---- settings.js ------------------------------------------------------------------------------------------------

test('no view keeps its own copy table any more: the pending strings live in js/ui/strings.js (D10, ux-22)', () => {
  for (const mod of [S, D, O]) {
    assert.equal('PENDING_STRINGS' in mod, false);
    assert.equal('tr' in mod, false);
  }
});

test('formatBytes: B / KB / MB / GB, one decimal below 100, rollover at 1000', () => {
  assert.equal(S.formatBytes(0), '0 B');
  assert.equal(S.formatBytes(12), '12 B');
  assert.equal(S.formatBytes(999), '999 B');
  assert.equal(S.formatBytes(1000), '1 KB');
  assert.equal(S.formatBytes(640_000), '640 KB');
  assert.equal(S.formatBytes(2_400_000), '2.4 MB');
  assert.equal(S.formatBytes(999_960), '1 MB');
  assert.equal(S.formatBytes(12_345_678), '12.3 MB');
  assert.equal(S.formatBytes(123_456_789), '123 MB');
  assert.equal(S.formatBytes(6.3e9), '6.3 GB');
  for (const bad of [null, undefined, NaN, -1, '12']) assert.equal(S.formatBytes(bad), '--');
});

test('stepValue: ± one step on the grid, off-grid values snap in the direction, clamped', () => {
  const kg = { min: 30, max: 250, step: 0.5 };
  assert.equal(S.stepValue(75, 1, kg), 75.5);
  assert.equal(S.stepValue(75, -1, kg), 74.5);
  assert.equal(S.stepValue(75.3, 1, kg), 75.5);
  assert.equal(S.stepValue(75.3, -1, kg), 75);
  assert.equal(S.stepValue(250, 1, kg), 250);
  assert.equal(S.stepValue(30, -1, kg), 30);
  assert.equal(S.stepValue(0.1 + 0.2, 1, { step: 0.1 }), 0.4);   // no float drift
  assert.equal(S.stepValue(null, 1, { min: 10, max: 100 }), 10);
  assert.equal(S.stepValue(null, -1, { min: 10, max: 100 }), 100);
  assert.equal(S.stepValue(150, 1, { min: 30, max: 1200, step: 10 }), 160);
});

test('snapValue / stepperText / rangeMessageKey', () => {
  assert.equal(S.snapValue(103, { min: 50, max: 200, step: 5 }), 105);
  assert.equal(S.snapValue(1234, { min: 30, max: 1200, step: 10 }), 1200);
  assert.equal(S.stepperText(75), '75');
  assert.equal(S.stepperText(75.5, 1), '75.5');
  assert.equal(S.stepperText(75.04, 1), '75');
  assert.equal(S.stepperText(165.4), '165');
  assert.equal(S.stepperText(null), '--');
  assert.equal(S.rangeMessageKey(700, { min: 50, max: 600 }), 'valid.high');
  assert.equal(S.rangeMessageKey(30, { min: 50, max: 600 }), 'valid.low');
  assert.equal(S.rangeMessageKey(200, { min: 50, max: 600 }), null);
  assert.equal(S.rangeMessageKey(null, { min: 50, max: 600 }), null);
});

test('parseNumberText: comma decimals, clamping with the message, garbage → null', () => {
  assert.deepEqual(S.parseNumberText('75,5', { min: 30, max: 250, decimals: 1 }), { value: 75.5, raw: 75.5, message: null });
  assert.deepEqual(S.parseNumberText(' 45 ', { min: 10, max: 100 }), { value: 45, raw: 45, message: null });
  assert.deepEqual(S.parseNumberText('700', { min: 50, max: 600 }), { value: 600, raw: 700, message: 'valid.high' });
  assert.deepEqual(S.parseNumberText('7', { min: 10, max: 100 }), { value: 10, raw: 7, message: 'valid.low' });
  assert.deepEqual(S.parseNumberText('179.6', { min: 120, max: 230 }), { value: 180, raw: 180, message: null });
  // 4.0: thousands as people type them, in a whole-number field; a decimal field keeps its point and its comma
  for (const text of ['1200', '1,200', '1.200', '1 200', '1\u202f200', '1’200']) assert.equal(S.parseNumberText(text, { min: 0, max: 5000 }).value, 1200, text);
  assert.equal(S.parseNumberText('75.500', { min: 30, max: 250, decimals: 1 }).value, 75.5);
  for (const bad of ['', '  ', 'abc', '1e3', '-5', '12a', null, undefined]) {
    assert.deepEqual(S.parseNumberText(bad, { min: 0, max: 10 }), { value: null, raw: null, message: null }, String(bad));
  }
});

test('weight in the rider units: 0.5 kg steps or whole lb, back to kg', () => {
  assert.deepEqual(S.weightView(75, 'metric'), { value: 75, unit: 'kg', min: 30, max: 250, step: 0.5, decimals: 1 });
  assert.deepEqual(S.weightView(75, 'imperial'), { value: 165, unit: 'lb', min: 67, max: 551, step: 1, decimals: 0 });
  assert.ok(Math.abs(S.weightFromView(166, 'imperial') - 75.296) < 0.001);
  assert.equal(S.weightFromView(80.5, 'metric'), 80.5);
  assert.equal(S.weightFromView(null, 'metric'), null);
  assert.equal(S.weightText(75.5), '75.5 kg');
  assert.equal(S.weightText(75.296, 'imperial'), '166 lb');
});

test('auto lap: option ↔ patch in both units, unit changes keep "every 5"', () => {
  assert.equal(S.autoLapOption({ autoLapMin: 0, autoLapKm: 0 }), 'off');
  assert.equal(S.autoLapOption({ autoLapMin: 10, autoLapKm: 0 }), '10min');
  assert.equal(S.autoLapOption({ autoLapKm: 8.04672 }), '5km');
  assert.equal(S.autoLapOption({ autoLapKm: 10 }), '10km');
  assert.equal(S.autoLapOption(null), 'off');
  assert.deepEqual(S.autoLapPatch('5min'), { autoLapMin: 5, autoLapKm: 0 });
  assert.deepEqual(S.autoLapPatch('10km', 'metric'), { autoLapMin: 0, autoLapKm: 10 });
  assert.deepEqual(S.autoLapPatch('5km', 'imperial'), { autoLapMin: 0, autoLapKm: 8.04672 });
  assert.deepEqual(S.autoLapPatch('nonsense'), { autoLapMin: 0, autoLapKm: 0 });
  for (const opt of S.AUTO_LAP_OPTIONS) {
    for (const units of ['metric', 'imperial']) assert.equal(S.autoLapOption(S.autoLapPatch(opt, units)), opt, `${opt} ${units}`);
  }
  assert.equal(S.convertAutoLapKm(5, 'imperial'), 8.04672);
  assert.equal(S.convertAutoLapKm(16.09344, 'metric'), 10);
  assert.equal(S.convertAutoLapKm(0, 'imperial'), 0);
  // every value the patch writes passes settings validation (CONTRACT_CHANGES §1.2)
  for (const units of ['metric', 'imperial']) {
    for (const opt of S.AUTO_LAP_OPTIONS) {
      const ride = mergeSettings({ version: 2, ride: S.autoLapPatch(opt, units) }).ride;
      assert.equal(S.autoLapOption(ride), opt, `${opt} survives mergeSettings (${units})`);
    }
  }
});

test('localeUnits: imperial for US (and LR, MM) regions only', () => {
  assert.equal(S.localeUnits('en-US'), 'imperial');
  assert.equal(S.localeUnits('es-US'), 'imperial');
  assert.equal(S.localeUnits('zh-Hans-US'), 'imperial');
  assert.equal(S.localeUnits('en_US'), 'imperial');
  assert.equal(S.localeUnits('en-GB'), 'metric');
  assert.equal(S.localeUnits('fr-FR'), 'metric');
  assert.equal(S.localeUnits('en'), 'metric');
  assert.equal(S.localeUnits(null), 'metric');
});

test('row values: FTP with the D1 provisional tag, max heart rate with its source', () => {
  assert.equal(S.ftpValueText({ weightKg: 75, ftp: null }), '150 W · provisional');
  assert.equal(S.ftpValueText({ weightKg: 78, ftp: null }), '155 W · provisional');
  assert.equal(S.ftpValueText({ weightKg: 75, ftp: 200 }), '200 W');
  assert.equal(S.ftpValueText({ ftp: null }), 'Not set');
  assert.equal(S.maxHrValueText({ maxHr: 190, birthYear: 1981 }, NOW_YEAR), '190 bpm');
  assert.equal(S.maxHrValueText({ maxHr: null, birthYear: 1981 }, NOW_YEAR), '177 bpm · from age');
  assert.equal(S.maxHrValueText({ maxHr: null, birthYear: null }, NOW_YEAR), 'Not set');
});

test('calibration example: 90 rpm at level 8 follows the power model (CONTRACT_CHANGES §4.2)', () => {
  assert.equal(S.calibrationExampleW(100, 16), 181);   // estimatePower(90, 8) = 180.65
  assert.equal(S.calibrationExampleW(90, 16), 163);
  assert.equal(S.calibrationExampleW(120, 16), 217);
});

test('ftpSuggestion: eFTP offered for a provisional FTP and ≥ 3 % away from a set one', () => {
  const now = Date.UTC(2026, 10, 26);
  const day = 86_400_000;
  const ride = (id, best20, ago, source = 'bike') => ({ id, source, startedAt: now - ago * day,
    summary: { best: { power: { 1200: best20 } } } });
  const rides = [ride('a', 180, 3), ride('b', 200, 10), ride('demo', 400, 1, 'sim'), ride('old', 300, 120)];
  const prov = S.ftpSuggestion(rides, { weightKg: 75, ftp: null }, now);
  assert.deepEqual(prov, { watts: 190, best20: 200, date: now - 10 * day, provisional: true, current: 150 });
  assert.equal(S.ftpSuggestion(rides, { weightKg: 75, ftp: 175 }, now).watts, 190);
  assert.equal(S.ftpSuggestion(rides, { weightKg: 75, ftp: 188 }, now), null);   // within 3 %
  assert.equal(S.ftpSuggestion([], { weightKg: 75, ftp: null }, now), null);
  assert.equal(S.ftpSuggestion(null, { weightKg: 75 }, now), null);
});

test('restoredSettings: the backup profile, this phone\'s devices, still onboarded', () => {
  const current = mergeSettings({ version: 2, onboarded: true, bike: { lastId: 'dev1', lastName: 'Toputure TEB6', demo: true },
    hrm: { lastId: 's1', lastName: 'Polar H10' }, data: { lastBackupAt: 1000 } });
  const backup = { version: 2, onboarded: false, profile: { name: 'Alex', weightKg: 80, ftp: 210 },
    bike: { lastId: 'old', lastName: 'Old bike', powerCalibration: 90 }, hrm: { lastId: 'x', lastName: 'Old strap' },
    data: { lastBackupAt: 5 } };
  const next = S.restoredSettings(current, backup);
  assert.equal(next.onboarded, true);
  assert.equal(next.profile.name, 'Alex');
  assert.equal(next.profile.ftp, 210);
  assert.equal(next.bike.powerCalibration, 90);
  assert.equal(next.bike.lastId, 'dev1');
  assert.equal(next.bike.lastName, 'Toputure TEB6');
  assert.equal(next.bike.demo, true);
  assert.deepEqual(next.hrm, { lastId: 's1', lastName: 'Polar H10' });
  assert.equal(next.data.lastBackupAt, 1000);
  assert.equal(S.restoredSettings(current, null), null);
});

test('delete confirmation word, demo ride ids', () => {
  assert.equal(S.isDeleteConfirmText('DELETE'), true);
  assert.equal(S.isDeleteConfirmText(' delete '), true);
  assert.equal(S.isDeleteConfirmText('delet'), false);
  assert.equal(S.isDeleteConfirmText(''), false);
  assert.equal(S.isDeleteConfirmText(null), false);
  assert.deepEqual(S.demoRideIds([{ id: 'a', source: 'sim' }, { id: 'b', source: 'bike' }, null, { id: 'c', source: 'sim' }]),
    ['a', 'c']);
  assert.deepEqual(S.demoRideIds(null), []);
});

test('recalcAllRides: every ride with streams re-read and rewritten on its own (rides.rewrite), changed streams too', async () => {
  const stored = {
    a: { t: [0, 1], power: [100, 110] },
    b: { t: [0], power: [90] },
    empty: { t: [] },
  };
  const now = { a: { id: 'a', name: 'renamed meanwhile' } };   // what rewrite re-reads wins over the listed copy
  const written = [];
  const db = {
    rides: {
      list: async () => [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'empty' }, { id: 'boom' }],
      rewrite: async (id, fn) => {
        if (id === 'boom') throw new Error('read failed');
        const out = fn(now[id] ?? { id }, stored[id] ?? null);
        if (out) written.push(out);
        return out;
      },
    },
  };
  const recompute = (ride, streams) => ({ ride: { ...ride, done: true },
    streams: ride.id === 'a' ? { ...streams, power: [1, 2] } : streams });
  const ids = await S.recalcAllRides(db, DEFAULT_SETTINGS, { recompute });
  assert.deepEqual(ids, ['a', 'b']);
  assert.deepEqual(written, [
    { ride: { id: 'a', name: 'renamed meanwhile', done: true }, streams: { t: [0, 1], power: [1, 2] } },
    { ride: { id: 'b', done: true } },
  ]);
  const none = { rides: { list: async () => [], rewrite: async () => assert.fail('nothing to write') } };
  assert.deepEqual(await S.recalcAllRides(none, DEFAULT_SETTINGS), []);
});

test('recalcAllRides with the real metrics.recomputeRide keeps a recorded ride\'s shape', async () => {
  const streams = { t: [0, 1, 2, 3], power: [150, 160, 170, 180], cadence: [80, 82, 84, 86], speed: [20, 21, 21, 22],
    hr: [null, null, null, null], distance: [5, 11, 17, 23], kcal: [0.1, 0.2, 0.3, 0.4], resistance: [8, 8, 8, 8] };
  const ride = { id: 'r1', startedAt: Date.UTC(2026, 10, 20), sources: { power: 'estimate', speed: 'bike', kcal: 'power' },
    levels: 16, summary: { elapsedSec: 4 }, laps: [{ index: 0, startIdx: 0, endIdx: 4, summary: {} }] };
  let written = null;
  const db = { rides: { list: async () => [ride], rewrite: async (id, fn) => (written = fn(ride, streams)) } };
  const settings = mergeSettings({ version: 2, bike: { powerCalibration: 90 } });
  assert.deepEqual(await S.recalcAllRides(db, settings), ['r1']);
  assert.equal(written.ride.calibrationPct, 90);
  assert.ok(written.streams.power.every((p) => Number.isFinite(p)));
  assert.equal(written.ride.laps.length, 1);
});

test('debounced(): latest value, flush now, cancel drops it', () => {
  const seen = [];
  const d = S.debounced((v) => seen.push(v), 10_000);
  d.push(1);
  d.push(2);
  assert.equal(d.pending, true);
  d.flush();
  assert.deepEqual(seen, [2]);
  d.flush();
  assert.deepEqual(seen, [2]);
  d.push(3);
  d.cancel();
  d.flush();
  assert.deepEqual(seen, [2]);
});

// ---- diagnostics.js -----------------------------------------------------------------------------------------------

test('protocolLabel and shortUuid', () => {
  assert.equal(D.protocolLabel('ftms'), 'FTMS');
  assert.equal(D.protocolLabel('fitshow'), 'FitShow');
  assert.equal(D.protocolLabel('cps'), 'CPS');
  assert.equal(D.protocolLabel('csc'), 'CSC');
  assert.equal(D.protocolLabel('sim'), 'demo');
  assert.equal(D.protocolLabel(null), '--');
  assert.equal(D.shortUuid(SIG('2ad2')), '2AD2');
  assert.equal(D.shortUuid('12345678-0000-1000-8000-00805f9b34fb'), '12345678');
  assert.equal(D.shortUuid('6e400001-b5a3-f393-e0a9-e50e24dcca9e'), '6e400001');
  assert.equal(D.shortUuid(''), '');
  assert.equal(D.shortUuid(null), '');
});

test('log lines: time, kind, HR marker, short UUID, upper-case hex grouped by byte', () => {
  const at = local(18, 12, 4, 123);
  assert.equal(D.clockTime(at), '18:12:04');
  assert.equal(D.clockTime(at, { millis: true }), '18:12:04.123');
  assert.equal(D.clockTime(null), '--');
  assert.equal(D.formatLogEntry({ at, kind: 'rx', text: 'Indoor Bike Data: 80 rpm', uuid: SIG('2ad2'), hex: '44 02 9a' }),
    '18:12:04 rx 2AD2 Indoor Bike Data: 80 rpm · 44 02 9A');
  assert.equal(D.formatLogEntry({ at, kind: 'rx', text: '72 bpm', uuid: SIG('2a37'), src: 'hrm' }), '18:12:04 rx HR 2A37 72 bpm');
  assert.equal(D.formatLogEntry({ at, kind: 'info', text: 'Connected to Toputure TEB6' }, { millis: true }),
    '18:12:04.123 info Connected to Toputure TEB6');
  assert.equal(D.logMatches({ kind: 'rx' }, 'all'), true);
  assert.equal(D.logMatches({ kind: 'rx' }, 'tx'), false);
  assert.equal(D.logMatches({ kind: 'error' }, 'err'), true);
  assert.equal(D.logMatches({ kind: 'info' }, 'err'), false);
});

test('mergeLogs: by time, bike first on ties, newest `limit` kept, tagged with src', () => {
  const bike = [{ at: 1, kind: 'info', text: 'a' }, { at: 3, kind: 'rx', text: 'c' }];
  const hrm = [{ at: 2, kind: 'rx', text: 'b' }, { at: 3, kind: 'rx', text: 'd' }];
  const merged = D.mergeLogs(bike, hrm);
  assert.deepEqual(merged.map((e) => `${e.text}:${e.src}`), ['a:bike', 'b:hrm', 'c:bike', 'd:hrm']);
  assert.deepEqual(D.mergeLogs(bike, hrm, 2).map((e) => e.text), ['c', 'd']);
  assert.deepEqual(D.mergeLogs(null, undefined), []);
});

test('notificationRate, silentSeconds, connectedAtFromLog, ageText', () => {
  const now = 100_000;
  const times = Array.from({ length: 10 }, (_, i) => now - i * 1000);   // 1 per second
  assert.equal(D.notificationRate(times, now), 1);
  assert.equal(D.notificationRate(times, now, { since: now - 4000 }), 1);   // window still filling: 4 in 4 s
  assert.equal(D.notificationRate(times, now, { since: now - 500 }), null);
  assert.equal(D.notificationRate([], now), 0);
  assert.equal(D.silentSeconds(now - 30_000, now - 2000, now), 2);   // just reconnected: not 30 s silent
  assert.equal(D.silentSeconds(now - 12_000, null, now), 12);
  assert.equal(D.silentSeconds(null, null, now), null);
  const log = [{ at: 1, kind: 'info', text: 'Connected to Toputure TEB6' }, { at: 2, kind: 'rx', text: 'data' },
    { at: 5, kind: 'info', text: 'Console awake again after 8000 ms; reconnected' }, { at: 6, kind: 'info', text: 'other' }];
  assert.equal(D.connectedAtFromLog(log), 5);
  assert.equal(D.connectedAtFromLog([{ at: 9, kind: 'info', text: 'GATT connected: Fitness Machine' }]), 9);
  assert.equal(D.connectedAtFromLog([]), null);
  assert.equal(D.ageText(420), '420 ms');
  assert.equal(D.ageText(12_400), '12 s');
  assert.equal(D.ageText(null), '--');
});

test('"What your bike shares": declared and used-as columns for a TEB6 with estimated power', () => {
  const caps = { power: true, cadence: true, speed: true, distance: true, energy: true, heartRate: true, resistance: false,
    resistanceControl: null, powerControl: { min: 0, max: 800, step: 1 } };
  const sources = { power: 'estimate', speed: 'bike', kcal: 'power', hr: 'grips', level: 'manual' };
  assert.equal(D.declaredText('power', caps), 'yes');
  assert.equal(D.declaredText('resistance', caps), 'no');
  assert.equal(D.declaredText('resistanceControl', caps), 'no');
  assert.equal(D.declaredText('powerControl', caps), '0–800');
  assert.equal(D.usedAs('power', sources, caps), 'estimate');
  assert.equal(D.usedAs('power', { power: 'bike' }, caps), 'bike');
  assert.equal(D.usedAs('cadence', sources, caps), 'bike');
  assert.equal(D.usedAs('speed', { speed: 'cadence' }, caps), 'from cadence');
  assert.equal(D.usedAs('speed', { speed: 'virtual' }, caps), 'virtual');
  assert.equal(D.usedAs('distance', sources, caps), 'bike');
  assert.equal(D.usedAs('distance', { speed: 'virtual' }, caps), 'from speed');
  assert.equal(D.usedAs('energy', sources, caps), 'not used');
  assert.equal(D.usedAs('energy', { kcal: 'bike' }, caps), 'bike');
  assert.equal(D.usedAs('heartRate', sources, caps), 'grips');
  assert.equal(D.usedAs('heartRate', { hr: 'strap' }, caps), 'strap');
  assert.equal(D.usedAs('resistanceControl', sources, caps), 'not used');
});

test('qualityChecks: silence and slow data warn, the rest informs, healthy data says so', () => {
  const base = { connected: true, observedSec: 30, rate: 1, silentSec: 0.4, sources: { power: 'estimate' },
    caps: { power: true }, hrSeen: true, speed: 20.6, cadence: 80, counterReset: false };
  const texts = (c) => D.qualityChecks(c).map((x) => `${x.level}:${x.text}`);
  assert.deepEqual(D.qualityChecks({ ...base, connected: false }), []);
  const healthy = texts(base);
  assert.equal(healthy[0], 'ok:Data looks healthy.');
  assert.ok(healthy.some((x) => x.startsWith('info:The bike\'s own power figure is ignored')));
  assert.ok(healthy.includes('info:Speed is cadence × 0.258 km/h (TEB console ratio 0.258).'));
  const silent = texts({ ...base, silentSec: 12.4 });
  assert.equal(silent[0], 'warn:No data for 12 s while connected — pedal or press M to wake the console.');
  assert.ok(!silent.some((x) => x.startsWith('ok:')));
  assert.ok(texts({ ...base, rate: 0.3 }).includes('warn:Only 0.3 notifications per second — about 1 per second is normal.'));
  assert.ok(!texts({ ...base, rate: 0.3, observedSec: 5 }).some((x) => x.startsWith('warn:')));
  assert.ok(texts({ ...base, hrSeen: false }).includes('info:No heart rate yet — hold both grips, or connect a strap.'));
  assert.ok(texts({ ...base, counterReset: true }).includes('info:A console counter restarted (normal after a reconnect).'));
  assert.ok(!texts({ ...base, cadence: 10 }).some((x) => x.includes('Speed is cadence')));
});

test('reportText and logCaptureText', () => {
  const text = D.reportText({ generatedAt: Date.UTC(2026, 10, 26, 10, 0, 0), sections: [
    { title: 'App', rows: [['Version', '1.0.0'], ['Storage', null]] },
    { title: 'Log', lines: ['line 1', 'line 2'] },
  ] });
  assert.equal(text, 'Momentum diagnostics report\nGenerated: 2026-11-26T10:00:00.000Z\n\n== App ==\nVersion: 1.0.0\n'
    + 'Storage: --\n\n== Log ==\nline 1\nline 2\n');
  const at = local(18, 12, 4, 5);
  const cap = D.logCaptureText([{ at, kind: 'rx', text: 'x', uuid: SIG('2ad2'), hex: 'ff', src: 'bike' }],
    { app: '1.0.0', device: 'Demo bike · demo', now: Date.UTC(2026, 10, 26) }).split('\n');
  assert.equal(cap[0], '# Momentum 1.0.0');
  assert.equal(cap[1], '# Demo bike · demo');
  assert.equal(cap[2], '# 2026-11-26T00:00:00.000Z');
  assert.match(cap[3], /^2026-11-2\d 18:12:04\.005 rx 2AD2 x · FF$/);
});

// ---- onboarding.js ------------------------------------------------------------------------------------------------

test('initialForm: units from the locale on a first launch, the saved profile otherwise', () => {
  const first = O.initialForm(DEFAULT_SETTINGS, 'en-US', NOW_YEAR);
  assert.deepEqual(first, { units: 'imperial', weightKg: 75, age: null, knowMaxHr: false, maxHr: null,
    weeklyMinutes: 150 }, '4.0.1 (D63): no FTP question, the app is no longer about the bike first');
  assert.equal(O.initialForm(DEFAULT_SETTINGS, 'en-GB', NOW_YEAR).units, 'metric');
  const saved = O.initialForm({ version: 2, onboarded: true, units: 'metric', profile: { birthYear: 1981, maxHr: 185,
    ftp: 210 }, goals: { weeklyMinutes: 200 } }, 'en-US', NOW_YEAR);
  assert.equal(saved.units, 'metric');
  assert.equal(saved.age, 45);
  assert.equal(saved.knowMaxHr, true);
  assert.equal(saved.weeklyMinutes, 200);
});

test('profilePatch: clamps to the hard ranges; a rider who meets the welcome again keeps the FTP (4.0.1)', () => {
  const p = O.profilePatch({ units: 'imperial', weightKg: 75.3, age: 7, knowMaxHr: true, maxHr: 250 },
    { nowYear: NOW_YEAR, autoLapKm: 5 });
  assert.deepEqual(p, { units: 'imperial', ride: { autoLapKm: 8.04672 },
    profile: { weightKg: 75.3, birthYear: 2016, maxHr: 230 } });
  const blank = O.profilePatch({ units: 'metric', weightKg: 300, age: null, knowMaxHr: false, maxHr: 190 },
    { nowYear: NOW_YEAR });
  assert.deepEqual(blank.profile, { weightKg: 250, birthYear: null, maxHr: null });
  assert.equal(blank.units, 'metric');
  // the patch survives settings validation unchanged, and the FTP set in Settings stays
  const before = mergeSettings({ version: 2, profile: { ftp: 210, ftpSource: 'user', ftpSetAt: 42 } }, { nowYear: NOW_YEAR });
  const merged = patchSettings(before, p);
  assert.equal(merged.profile.birthYear, 2016);
  assert.equal(merged.profile.maxHr, 230);
  assert.deepEqual([merged.profile.ftp, merged.profile.ftpSource, merged.profile.ftpSetAt], [210, 'user', 42]);
});

test('the welcome is about the whole day: no demo ride, no bike to connect, no FTP (4.0.1, UX §7.73)', () => {
  const src = readFileSync(new URL('../js/ui/views/onboarding.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /startDemo|BikeConnection|connection\.connect|noBike|ftp:/i);
  assert.doesNotMatch(src, /#\/ride/, 'it leads to Today, whatever the choice');
  for (const key of ['onb.1.demo', 'onb.2.ftp', 'onb.3.connect', 'onb.3.later', 'nobike.onb', 'hist.empty.demo']) {
    assert.equal(STRINGS[key], undefined, key);
  }
  assert.doesNotMatch(['onb.1.lead', 'onb.1.point1', 'onb.1.point2', 'onb.1.point3', 'onb.2.lead'].map((k) => STRINGS[k])
    .join(' '), /\b(bike|ride|watts?)\b/i);
});

test('finishPatch and weeklyChoice', () => {
  assert.deepEqual(O.finishPatch({ profileDone: false }), { onboarded: true, profileSkipped: true });
  assert.deepEqual(O.finishPatch({ profileDone: true, weeklyMinutes: 170 }),
    { onboarded: true, profileSkipped: false, goals: { weeklyMinutes: 170 } });
  assert.deepEqual(O.finishPatch({ profileDone: true, weeklyMinutes: null }), { onboarded: true, profileSkipped: false });
  assert.equal(O.weeklyChoice(150), 150);
  assert.equal(O.weeklyChoice(170), 'custom');
  assert.deepEqual(O.WEEKLY_CHOICES, [60, 90, 150, 200]);
});

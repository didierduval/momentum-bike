// Unit tests for js/ble/uuids.js and js/ble/protocols/* (run: npm test).
// Byte vectors are hand-built from the specs or copied from real device logs (Toputure TEB1 /
// TEB5 / Sport02 QZ debug logs quoted in the research): every flag alone and combined, sentinels,
// truncation, rollovers, FitShow framing. A seeded fuzz pass checks "never throw, never NaN".

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  uuid16, canonicalUuid, nameOf, SVC, CHR, OPTIONAL_SERVICES, BIKE_NAME_PREFIXES,
} from '../js/ble/uuids.js';
import {
  parseIndoorBikeData, indoorBikeDataToReading, parseCrossTrainerData, crossTrainerDataToReading,
  parseFeatures, parseSupportedRange, parseMachineStatus, parseTrainingStatus,
  parseControlPointResponse, cmd, RESULT_NAMES, STATUS_NAMES, TRAINING_STATUS_NAMES, OP_CODES,
} from '../js/ble/protocols/ftms.js';
import { parseHeartRate, heartRateToReading } from '../js/ble/protocols/hrs.js';
import { parseCscMeasurement, CscCalculator, RevolutionRateTracker } from '../js/ble/protocols/csc.js';
import { parseCyclingPowerMeasurement, CrankCadenceCalculator } from '../js/ble/protocols/cps.js';
import {
  buildFrame, FrameAssembler, decodeFrame, POLL_STATUS, POLL_SPORT_DATA, INIT_SEQUENCE, QUERY_PARAMS,
  CONTROL,
} from '../js/ble/protocols/fitshow.js';
import { toHex } from '../js/ble/protocols/bytes.js';

// ---------------------------------------------------------------- helpers

/** '64 02 da' -> DataView */
const hex = (s) => new DataView(Uint8Array.from(s.trim().split(/\s+/).filter(Boolean), (x) => parseInt(x, 16)).buffer);
const bytesOf = (s) => Array.from(new Uint8Array(hex(s).buffer));
const u16 = (v) => [v & 0xff, (v >>> 8) & 0xff];
const u24 = (v) => [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff];
const u32 = (v) => [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff];
/** Concatenate byte arrays into a DataView. */
const frame = (...parts) => new DataView(Uint8Array.from(parts.flat()).buffer);
const arr = (u8) => Array.from(u8);

/** Assert that no value anywhere is undefined, NaN or Infinity. */
function assertClean(value, path = 'value') {
  assert.notEqual(value, undefined, `${path} is undefined`);
  if (typeof value === 'number') assert.ok(Number.isFinite(value), `${path} = ${value}`);
  else if (Array.isArray(value)) value.forEach((v, i) => assertClean(v, `${path}[${i}]`));
  else if (value && typeof value === 'object' && !ArrayBuffer.isView(value)) {
    for (const [k, v] of Object.entries(value)) assertClean(v, `${path}.${k}`);
  }
}

/** Deterministic PRNG (mulberry32) for the fuzz tests. */
function prng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomBytes(rand, maxLen) {
  const len = Math.floor(rand() * (maxLen + 1));
  return Uint8Array.from({ length: len }, () => Math.floor(rand() * 256));
}

const GARBAGE_INPUTS = [undefined, null, 42, 'abc', {}, [], new ArrayBuffer(0), new Uint8Array(0), new DataView(new ArrayBuffer(0))];

// Real frames from the research logs (QZ debug logs attached to issues #3814, #4591, #4741).
const TEB1_68RPM = '64 02 da 06 88 00 66 01 55 00 00 00 00'; // Toputure TEB1 ("Sport01-8151"), 2025-10-29
const TEB1_STOPPED = '64 02 00 00 00 00 66 01 00 00 00 00 00';
const SPORT02_65RPM = '64 02 8d 06 82 00 10 00 04 01 00 00'; // TEB5's "Sport02-0690" twin, 12 bytes for 11
const TEB5_IBD_MAIN = '54 0b b6 03 4a 00 e8 3f 00 07 00 37 01 ff ff ff 00 95 0a'; // 2026-07-11
const TEB5_IBD_RES = '21 00 14 00';
const TEB5_CTD_MAIN = '0c 29 00 b6 03 e8 3f 00 25 00 25 00 07 00 00 95 0a';
const TEB5_CTD_RES = '81 04 00 14 00 37 01 ff 00 ff';
const TEB5_FS_STATUS = '02 42 02 b6 03 14 25 00 00 4a 00 00 00 8e 03';
const TEB5_FS_DATA = '02 43 01 95 0a 64 86 28 0c dd 0e c8 03';
const SPORT02_FFF1 = 'aa 0a 00 34 00 00 00 00 34 5a 0a 00 00 0f 04 1e 00 00 00 aa';

// ---------------------------------------------------------------- uuids.js

test('uuids: uuid16 gives canonical lower-case 128-bit strings', () => {
  assert.equal(uuid16(0x1826), '00001826-0000-1000-8000-00805f9b34fb');
  assert.equal(uuid16(0xfff0), '0000fff0-0000-1000-8000-00805f9b34fb');
  assert.equal(uuid16(0x12345678), '12345678-0000-1000-8000-00805f9b34fb');
  assert.throws(() => uuid16(-1), TypeError);
  assert.throws(() => uuid16('0x1826'), TypeError);
});

test('uuids: SVC and CHR carry the SIG numbers', () => {
  const expectSvc = { FTMS: 0x1826, CPS: 0x1818, CSC: 0x1816, HRS: 0x180d, BATTERY: 0x180f, DIS: 0x180a, FITSHOW: 0xfff0,
    RSC: 0x1814 };   // stage 5: a running footpod (D55)
  assert.deepEqual(Object.keys(SVC).sort(), Object.keys(expectSvc).sort());
  for (const [k, n] of Object.entries(expectSvc)) assert.equal(SVC[k], uuid16(n), k);
  const expectChr = {
    INDOOR_BIKE_DATA: 0x2ad2, CROSS_TRAINER_DATA: 0x2ace, FTMS_FEATURE: 0x2acc, TRAINING_STATUS: 0x2ad3,
    SUPPORTED_SPEED: 0x2ad4, SUPPORTED_INCLINATION: 0x2ad5, SUPPORTED_RESISTANCE: 0x2ad6, SUPPORTED_HR: 0x2ad7,
    SUPPORTED_POWER: 0x2ad8, FTMS_CONTROL_POINT: 0x2ad9, FTMS_STATUS: 0x2ada, CP_MEASUREMENT: 0x2a63,
    CP_FEATURE: 0x2a65, CSC_MEASUREMENT: 0x2a5b, CSC_FEATURE: 0x2a5c, HR_MEASUREMENT: 0x2a37,
    BODY_SENSOR_LOCATION: 0x2a38, BATTERY_LEVEL: 0x2a19, MANUFACTURER: 0x2a29, MODEL: 0x2a24,
    FIRMWARE: 0x2a26, HARDWARE: 0x2a27, SOFTWARE: 0x2a28, FITSHOW_NOTIFY: 0xfff1, FITSHOW_WRITE: 0xfff2,
    TREADMILL_DATA: 0x2acd, ROWER_DATA: 0x2ad1, RSC_MEASUREMENT: 0x2a53,   // stage 5 machines (D55)
  };
  assert.deepEqual(Object.keys(CHR).sort(), Object.keys(expectChr).sort());
  for (const [k, n] of Object.entries(expectChr)) assert.equal(CHR[k], uuid16(n), k);
  for (const u of [...Object.values(SVC), ...Object.values(CHR)]) {
    assert.match(u, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  }
});

test('uuids: OPTIONAL_SERVICES covers every service and nothing blocklisted', () => {
  // Web Bluetooth GATT blocklist (WebBluetoothCG registry = Chromium defaults, read 2026-11-25).
  const blocklist = new Set([
    uuid16(0x1812), '00001530-1212-efde-1523-785feabcd123', 'f000ffc0-0451-4000-b000-000000000000',
    '00060000-0000-1000-8000-00805f9b34fb', uuid16(0xfffd), uuid16(0xfff9), uuid16(0xfde2),
    uuid16(0x2a02), uuid16(0x2a03), uuid16(0x2a25), uuid16(0x2902), uuid16(0x2903),
  ]);
  for (const s of Object.values(SVC)) assert.ok(OPTIONAL_SERVICES.includes(s), s);
  assert.equal(new Set(OPTIONAL_SERVICES).size, OPTIONAL_SERVICES.length, 'no duplicates');
  for (const s of OPTIONAL_SERVICES) {
    assert.ok(!blocklist.has(s), `${s} is blocklisted`);
    assert.equal(canonicalUuid(s), s, `${s} must be canonical lower case`);
  }
  for (const c of Object.values(CHR)) assert.ok(!blocklist.has(c), `${c} is blocklisted`);
});

test('uuids: BIKE_NAME_PREFIXES match the known Toputure identities (case-sensitive)', () => {
  const matches = (name) => BIKE_NAME_PREFIXES.some((p) => name.startsWith(p));
  for (const name of ['Toputure TEB6', 'Toputure-TEB4', 'Toputure TBE5', 'TOPUTURE-TEB3', 'Sport01-8151', 'Sport02-0690', 'TEB6']) {
    assert.ok(matches(name), name);
  }
  for (const name of ['Wahoo KICKR 1234', 'Polar H10', 'toputure teb6', 'FS-123']) assert.ok(!matches(name), name);
});

test('uuids: nameOf for diagnostics', () => {
  assert.equal(nameOf(CHR.INDOOR_BIKE_DATA), 'Indoor Bike Data');
  assert.equal(nameOf(0x1826), 'Fitness Machine');
  assert.equal(nameOf('00002AD9-0000-1000-8000-00805F9B34FB'), 'Fitness Machine Control Point');
  assert.equal(nameOf('0x2a37'), 'Heart Rate Measurement');
  assert.equal(nameOf('fff1'), 'FitShow Notify');
  assert.equal(nameOf(uuid16(0x2a99)), '0x2A99'); // unknown SIG UUID: short hex
  assert.equal(nameOf(uuid16(0x12345678)), '0x12345678');
  assert.equal(nameOf('5833FF01-9B8B-5191-6142-22A4536EF123'), 'Phyplus OTA');
  assert.equal(nameOf('12345678-1234-1234-1234-123456789ABC'), '12345678-1234-1234-1234-123456789abc');
  assert.equal(nameOf('not a uuid'), 'not a uuid');
  assert.equal(nameOf(undefined), 'unknown');
  assert.equal(canonicalUuid(1.5), null);
});

// ---------------------------------------------------------------- FTMS Indoor Bike Data

// [flags, payload, expected fields, expected Reading] - every flag bit alone. Bits 1-12 are sent
// with More Data = 1 (bit 0 set) so Instantaneous Speed is absent and the field is isolated.
const IBD_SINGLE_BITS = [
  [0x0000, u16(3000), { instantaneousSpeed: 30 }, { speed: 30 }],
  [0x0003, u16(2550), { averageSpeed: 25.5 }, {}],
  [0x0005, u16(181), { instantaneousCadence: 90.5 }, { cadence: 90.5 }],
  [0x0009, u16(161), { averageCadence: 80.5 }, {}],
  [0x0011, u24(0x012345), { totalDistance: 74565 }, { distance: 74565 }],
  [0x0021, u16(-3 & 0xffff), { resistanceLevel: -3 }, { resistance: -3 }],
  [0x0041, u16(-12 & 0xffff), { instantaneousPower: -12 }, {}], // negative power: not a Reading
  [0x0081, u16(201), { averagePower: 201 }, {}],
  [0x0101, [...u16(123), ...u16(456), 7], { totalEnergy: 123, energyPerHour: 456, energyPerMinute: 7 }, { energy: 123 }],
  [0x0201, [142], { heartRate: 142 }, { heartRate: 142 }],
  [0x0401, [87], { metabolicEquivalent: 8.7 }, { met: 8.7 }],
  [0x0801, u16(3725), { elapsedTime: 3725 }, { elapsed: 3725 }],
  [0x1001, u16(600), { remainingTime: 600 }, {}],
];

test('FTMS IBD: every flag bit alone', () => {
  for (const [flags, payload, fields, reading] of IBD_SINGLE_BITS) {
    const p = parseIndoorBikeData(frame(u16(flags), payload));
    const label = `flags 0x${flags.toString(16)}`;
    assert.equal(p.flags, flags, label);
    assert.equal(p.moreData, (flags & 1) === 1, label);
    assert.deepEqual(p.fields, fields, label);
    assert.equal(p.truncated, false, label);
    assert.equal(p.trailingBytes, 0, label);
    assert.deepEqual(indoorBikeDataToReading(p), reading, label);
  }
});

const IBD_ALL_PAYLOAD = (resistanceBytes) => [
  ...u16(2500), ...u16(2300), ...u16(170), ...u16(161), ...u24(70000),
  ...(resistanceBytes === 2 ? u16(12) : [12]),
  ...u16(180), ...u16(150), ...u16(250), ...u16(600), 10, 130, 65, ...u16(1800), ...u16(1200),
];
const IBD_ALL_FIELDS = {
  instantaneousSpeed: 25, averageSpeed: 23, instantaneousCadence: 85, averageCadence: 80.5,
  totalDistance: 70000, resistanceLevel: 12, instantaneousPower: 180, averagePower: 150,
  totalEnergy: 250, energyPerHour: 600, energyPerMinute: 10, heartRate: 130, metabolicEquivalent: 6.5,
  elapsedTime: 1800, remainingTime: 1200,
};

test('FTMS IBD: all flags combined (2-byte and 1-byte resistance, RFU bits ignored)', () => {
  const p2 = parseIndoorBikeData(frame(u16(0x1ffe), IBD_ALL_PAYLOAD(2)));
  assert.equal(p2.moreData, false);
  assert.deepEqual(p2.fields, IBD_ALL_FIELDS);
  assert.equal(p2.resistanceBytes, 2);
  assert.equal(p2.truncated, false);
  assert.equal(p2.trailingBytes, 0);
  assert.deepEqual(indoorBikeDataToReading(p2), {
    speed: 25, cadence: 85, distance: 70000, resistance: 12, power: 180, energy: 250, heartRate: 130,
    elapsed: 1800, met: 6.5,
  });
  // GSS 2026 form: resistance as uint8, frame one byte shorter (29 bytes): later fields stay aligned
  const p1 = parseIndoorBikeData(frame(u16(0x1ffe), IBD_ALL_PAYLOAD(1)));
  assert.deepEqual(p1.fields, IBD_ALL_FIELDS);
  assert.equal(p1.resistanceBytes, 1);
  assert.equal(p1.truncated, false);
  // RFU bits 13-15 are ignored
  const pr = parseIndoorBikeData(frame(u16(0xfffe), IBD_ALL_PAYLOAD(2)));
  assert.deepEqual(pr.fields, IBD_ALL_FIELDS);
  assert.equal(pr.flags, 0xfffe);
});

test('FTMS IBD: specs.md §2.5.5 vectors', () => {
  assert.deepEqual(parseIndoorBikeData(hex('44 00 B8 0B B4 00 96 00')).fields,
    { instantaneousSpeed: 30, instantaneousCadence: 90, instantaneousPower: 150 });
  const sentinels = parseIndoorBikeData(hex('64 03 B8 0B B4 00 08 00 96 00 10 00 FF FF FF 8C'));
  assert.deepEqual(sentinels.fields, {
    instantaneousSpeed: 30, instantaneousCadence: 90, resistanceLevel: 8, instantaneousPower: 150,
    totalEnergy: 16, heartRate: 140,
  });
  assert.equal(sentinels.resistanceBytes, 2);
  const gss = parseIndoorBikeData(hex('64 03 B8 0B B4 00 08 96 00 10 00 FF FF FF 8C'));
  assert.deepEqual(gss.fields, sentinels.fields);
  assert.equal(gss.resistanceBytes, 1);
  const more = parseIndoorBikeData(hex('C5 00 B4 00 96 00 C8 00'));
  assert.equal(more.moreData, true);
  assert.deepEqual(more.fields, { instantaneousCadence: 90, instantaneousPower: 150, averagePower: 200 });
});

test('FTMS IBD: More Data split record (real TEB5 pair) merges into one Reading', () => {
  const first = parseIndoorBikeData(hex(TEB5_IBD_RES));
  assert.equal(first.moreData, true);
  assert.deepEqual(first.fields, { resistanceLevel: 20 }); // whole level, not 2.0
  const last = parseIndoorBikeData(hex(TEB5_IBD_MAIN));
  assert.equal(last.flags, 0x0b54);
  assert.equal(last.moreData, false);
  assert.deepEqual(last.fields, {
    instantaneousSpeed: 9.5, instantaneousCadence: 37, totalDistance: 16360, instantaneousPower: 7,
    totalEnergy: 311, heartRate: 0, elapsedTime: 2709,
  });
  assert.deepEqual({ ...indoorBikeDataToReading(first), ...indoorBikeDataToReading(last) }, {
    resistance: 20, speed: 9.5, cadence: 37, distance: 16360, power: 7, energy: 311, elapsed: 2709,
  });
  // a More Data notification may carry nothing else at all
  const empty = parseIndoorBikeData(hex('01 00'));
  assert.equal(empty.moreData, true);
  assert.deepEqual(empty.fields, {});
  assert.deepEqual(indoorBikeDataToReading(empty), {});
});

test('FTMS IBD: real Toputure TEB1 frame (flags 0x0264, 2 undeclared trailing bytes)', () => {
  const p = parseIndoorBikeData(hex(TEB1_68RPM));
  assert.equal(p.flags, 0x0264);
  assert.equal(p.moreData, false);
  assert.deepEqual(p.fields, {
    instantaneousSpeed: 17.54, instantaneousCadence: 68, resistanceLevel: 358, instantaneousPower: 85, heartRate: 0,
  });
  assert.equal(p.trailingBytes, 2);
  assert.equal(p.truncated, false);
  assert.equal(p.resistanceBytes, 2);
  assert.deepEqual(indoorBikeDataToReading(p), { speed: 17.54, cadence: 68, resistance: 358, power: 85 });
  assert.ok(Math.abs(p.fields.instantaneousSpeed / p.fields.instantaneousCadence - 0.258) < 0.001);
  assert.deepEqual(indoorBikeDataToReading(parseIndoorBikeData(hex(TEB1_STOPPED))),
    { speed: 0, cadence: 0, resistance: 358, power: 0 });
  const sport02 = parseIndoorBikeData(hex(SPORT02_65RPM));
  assert.deepEqual(sport02.fields, {
    instantaneousSpeed: 16.77, instantaneousCadence: 65, resistanceLevel: 16, instantaneousPower: 260, heartRate: 0,
  });
  assert.equal(sport02.trailingBytes, 1);
});

test('FTMS IBD: not-available values and zero HR/MET', () => {
  const na = parseIndoorBikeData(frame(u16(0x0100), u16(1000), [0xff, 0xff, 0xff, 0xff, 0xff]));
  assert.deepEqual(na.fields, { instantaneousSpeed: 10 });
  assert.deepEqual(indoorBikeDataToReading(na), { speed: 10 });
  const zeros = parseIndoorBikeData(frame(u16(0x0601), [0, 0]));
  assert.deepEqual(zeros.fields, { heartRate: 0, metabolicEquivalent: 0 });
  assert.deepEqual(indoorBikeDataToReading(zeros), {});
  const p7fff = parseIndoorBikeData(frame(u16(0x0041), u16(0x7fff)));
  assert.equal(p7fff.fields.instantaneousPower, 32767);
  assert.deepEqual(indoorBikeDataToReading(p7fff), {});
  assert.deepEqual(indoorBikeDataToReading(parseIndoorBikeData(frame(u16(0x0041), u16(0)))), { power: 0 });
  assert.deepEqual(indoorBikeDataToReading(undefined), {});
  assert.deepEqual(indoorBikeDataToReading({ fields: { instantaneousSpeed: NaN, heartRate: 'x' } }), {});
});

test('FTMS IBD: truncated frames return what could be parsed', () => {
  const full = bytesOf(TEB1_68RPM);
  const speedCad = ['instantaneousSpeed', 'instantaneousCadence'];
  const expected = {
    0: [], 1: [], 2: [], 3: [], 4: ['instantaneousSpeed'], 5: ['instantaneousSpeed'], 6: speedCad, 7: speedCad,
    8: [...speedCad, 'resistanceLevel'], 9: [...speedCad, 'resistanceLevel'],
  };
  for (const [len, names] of Object.entries(expected)) {
    const p = parseIndoorBikeData(Uint8Array.from(full.slice(0, Number(len))));
    assert.equal(p.truncated, true, `len ${len}`);
    assert.deepEqual(Object.keys(p.fields), names, `len ${len}`);
    assert.equal(p.trailingBytes, 0);
    assertClean(p);
  }
  assert.equal(parseIndoorBikeData(Uint8Array.from(full.slice(0, 1))).flags, 0x64); // partial flags
  // Known, accepted ambiguity: exactly one byte short of the 2-byte layout reads as the GSS uint8 form
  const short1 = parseIndoorBikeData(Uint8Array.from(full.slice(0, 10)));
  assert.equal(short1.resistanceBytes, 1);
  assert.equal(short1.truncated, false);
  assert.equal(parseIndoorBikeData(Uint8Array.from(full.slice(0, 11))).trailingBytes, 0);
  // truncated inside the energy triple: total energy survives, the rest is dropped
  const energy = parseIndoorBikeData(frame(u16(0x0101), u16(55), [0x10]));
  assert.deepEqual(energy.fields, { totalEnergy: 55 });
  assert.equal(energy.truncated, true);
});

test('FTMS IBD: odd inputs never throw', () => {
  for (const input of GARBAGE_INPUTS) {
    const p = parseIndoorBikeData(input);
    assert.equal(p.truncated, true);
    assert.deepEqual(p.fields, {});
    assertClean(p);
  }
  // DataView / typed-array views with an offset into a larger buffer
  const big = new Uint8Array([0xee, 0xee, 0xee, ...bytesOf(TEB1_68RPM), 0xee]);
  const viaView = parseIndoorBikeData(new DataView(big.buffer, 3, 13));
  assert.equal(viaView.fields.instantaneousPower, 85);
  assert.equal(viaView.trailingBytes, 2);
  assert.deepEqual(parseIndoorBikeData(big.subarray(3, 16)).fields, viaView.fields);
  assert.deepEqual(parseIndoorBikeData(bytesOf(TEB1_68RPM)).fields, viaView.fields);
  assert.deepEqual(parseIndoorBikeData(big.slice(3, 16).buffer).fields, viaView.fields);
});

test('FTMS IBD + CTD: fuzz - never throws, never NaN/undefined', () => {
  const rand = prng(0xb1ce);
  const ibdNames = new Set(Object.keys(IBD_ALL_FIELDS));
  for (let i = 0; i < 3000; i++) {
    const bytes = randomBytes(rand, 40);
    const p = parseIndoorBikeData(bytes);
    assertClean(p);
    assertClean(indoorBikeDataToReading(p));
    assert.ok(Number.isInteger(p.trailingBytes) && p.trailingBytes >= 0);
    for (const k of Object.keys(p.fields)) assert.ok(ibdNames.has(k), k);
    const c = parseCrossTrainerData(bytes);
    assertClean(c);
    assertClean(crossTrainerDataToReading(c));
  }
});

// ---------------------------------------------------------------- FTMS Cross Trainer Data

test('FTMS CTD: real TEB5 frames (24-bit flags, steps/min used as cadence)', () => {
  const main = parseCrossTrainerData(hex(TEB5_CTD_MAIN));
  assert.equal(main.flags, 0x00290c);
  assert.equal(main.moreData, false);
  assert.deepEqual(main.fields, {
    instantaneousSpeed: 9.5, totalDistance: 16360, stepsPerMinute: 37, averageStepRate: 37,
    instantaneousPower: 7, heartRate: 0, elapsedTime: 2709,
  });
  assert.equal(main.trailingBytes, 0);
  assert.deepEqual(crossTrainerDataToReading(main), { speed: 9.5, cadence: 37, distance: 16360, power: 7, elapsed: 2709 });
  const res = parseCrossTrainerData(hex(TEB5_CTD_RES));
  assert.equal(res.moreData, true);
  // energy-per-hour 0x00FF is a TEB5 quirk, not the spec's 0xFFFF sentinel: kept as sent
  assert.deepEqual(res.fields, { resistanceLevel: 20, totalEnergy: 311, energyPerHour: 255 });
  assert.equal(res.resistanceBytes, 2);
});

test('FTMS CTD: all fields, sentinels, direction/RFU bits, truncation', () => {
  const payload = [
    ...u16(1200), ...u16(1100), ...u24(5000), ...u16(120), ...u16(110), ...u16(455), ...u16(12), ...u16(7),
    ...u16(-25 & 0xffff), ...u16(15), ...u16(9), ...u16(140), ...u16(130), ...u16(90), ...u16(400), 6, 120, 50,
    ...u16(600), ...u16(300),
  ];
  const all = {
    instantaneousSpeed: 12, averageSpeed: 11, totalDistance: 5000, stepsPerMinute: 120, averageStepRate: 110,
    strideCount: 45.5, positiveElevationGain: 12, negativeElevationGain: 7, inclination: -2.5, rampAngle: 1.5,
    resistanceLevel: 9, instantaneousPower: 140, averagePower: 130, totalEnergy: 90, energyPerHour: 400,
    energyPerMinute: 6, heartRate: 120, metabolicEquivalent: 5, elapsedTime: 600, remainingTime: 300,
  };
  const p = parseCrossTrainerData(frame(u24(0x007ffe), payload));
  assert.deepEqual(p.fields, all);
  assert.equal(p.truncated, false);
  assert.deepEqual(crossTrainerDataToReading(p), {
    speed: 12, cadence: 120, distance: 5000, resistance: 9, power: 140, energy: 90, heartRate: 120, elapsed: 600, met: 5,
  });
  assert.deepEqual(parseCrossTrainerData(frame(u24(0xfffffe), payload)).fields, all); // bit 15 + RFU ignored
  // bits 0 (More Data), 3 (steps), 6 (incline + ramp), 7 (resistance)
  const na = parseCrossTrainerData(frame(u24(0x0000c9), [0xff, 0xff, 0xff, 0xff, 0xff, 0x7f, 0xff, 0x7f, 0x05]));
  assert.deepEqual(na.fields, { resistanceLevel: 5 }); // steps 0xFFFF and incline/ramp 0x7FFF omitted
  assert.equal(na.resistanceBytes, 1); // one byte short of the 2-byte layout => uint8
  const cut = parseCrossTrainerData(hex('0c 29'));
  assert.equal(cut.truncated, true);
  assert.equal(cut.flags, 0x290c);
  assert.deepEqual(cut.fields, {});
  for (const input of GARBAGE_INPUTS) assertClean(parseCrossTrainerData(input));
});

// ---------------------------------------------------------------- FTMS Feature / ranges

const FITNESS_NAMES = ['averageSpeed', 'cadence', 'totalDistance', 'inclination', 'elevationGain', 'pace',
  'stepCount', 'resistanceLevel', 'strideCount', 'expendedEnergy', 'heartRate', 'metabolicEquivalent',
  'elapsedTime', 'remainingTime', 'powerMeasurement', 'forceOnBeltAndPowerOutput', 'userDataRetention'];
const TARGET_NAMES = ['speed', 'inclination', 'resistance', 'power', 'heartRate', 'expendedEnergy', 'stepNumber',
  'strideNumber', 'distance', 'trainingTime', 'timeInTwoHrZones', 'timeInThreeHrZones', 'timeInFiveHrZones',
  'indoorBikeSimulation', 'wheelCircumference', 'spinDown', 'cadence'];

test('FTMS Feature: every bit maps to its name', () => {
  FITNESS_NAMES.forEach((name, bit) => {
    const f = parseFeatures(frame(u32(2 ** bit), u32(0)));
    assert.deepEqual(Object.keys(f.fitness), FITNESS_NAMES);
    assert.deepEqual(Object.entries(f.fitness).filter(([, v]) => v).map(([k]) => k), [name], `fitness bit ${bit}`);
    assert.ok(Object.values(f.target).every((v) => v === false));
  });
  TARGET_NAMES.forEach((name, bit) => {
    const f = parseFeatures(frame(u32(0), u32(2 ** bit)));
    assert.deepEqual(Object.entries(f.target).filter(([, v]) => v).map(([k]) => k), [name], `target bit ${bit}`);
  });
});

test('FTMS Feature: real-world value, RFU bits, short values', () => {
  // QZ's virtual KICKR (DirCon) advertises 83 14 00 00 0f e0 00 00 (TEB5 log 2026-07-11)
  const f = parseFeatures(hex('83 14 00 00 0f e0 00 00'));
  assert.deepEqual(f.raw, [0x1483, 0xe00f]);
  assert.equal(f.truncated, false);
  const on = (o) => Object.entries(o).filter(([, v]) => v).map(([k]) => k);
  assert.deepEqual(on(f.fitness), ['averageSpeed', 'cadence', 'resistanceLevel', 'heartRate', 'elapsedTime']);
  assert.deepEqual(on(f.target), ['speed', 'inclination', 'resistance', 'power', 'indoorBikeSimulation',
    'wheelCircumference', 'spinDown']);
  const rfu = parseFeatures(frame(u32(0xfffe0000), u32(0xfffe0000)));
  assert.deepEqual(rfu.raw, [0xfffe0000, 0xfffe0000]);
  assert.equal(on(rfu.fitness).length + on(rfu.target).length, 0);
  const four = parseFeatures(hex('80 40 00 00'));
  assert.equal(four.truncated, true);
  assert.equal(four.fitness.resistanceLevel, true);
  assert.equal(four.fitness.powerMeasurement, true);
  assert.equal(on(four.target).length, 0);
  for (const input of GARBAGE_INPUTS) {
    const g = parseFeatures(input);
    assert.equal(g.truncated, true);
    assert.deepEqual(g.raw, [0, 0]);
  }
});

test('FTMS ranges: every kind, both resistance layouts', () => {
  const pick = (r) => r && { min: r.min, max: r.max, step: r.step };
  assert.deepEqual(pick(parseSupportedRange(hex('00 00 a0 0f 0a 00'), 'speed')), { min: 0, max: 40, step: 0.1 });
  assert.deepEqual(pick(parseSupportedRange(hex('9c ff c8 00 0a 00'), 'inclination')), { min: -10, max: 20, step: 1 });
  // TEB5 (VéloQuest): raw 10/320/10 in 0.1 units = levels 1..32 step 1
  const teb5 = parseSupportedRange(hex('0a 00 40 01 0a 00'), 'resistance');
  assert.deepEqual(teb5, { min: 1, max: 32, step: 1, raw: [10, 320, 10] });
  assert.deepEqual(pick(parseSupportedRange(hex('0a 00 96 00 0a 00'), 'resistance')), { min: 1, max: 15, step: 1 });
  assert.deepEqual(pick(parseSupportedRange(hex('0a 00 40 01 0a 00 99'), 'resistance')), { min: 1, max: 32, step: 1 });
  // GSS 3-byte form: uint8 whole levels
  assert.deepEqual(pick(parseSupportedRange(hex('01 10 01'), 'resistance')), { min: 1, max: 16, step: 1 });
  assert.deepEqual(pick(parseSupportedRange(hex('00 00 e8 03 05 00'), 'power')), { min: 0, max: 1000, step: 5 });
  assert.deepEqual(pick(parseSupportedRange(hex('ce ff d0 07 01 00'), 'power')), { min: -50, max: 2000, step: 1 });
  assert.deepEqual(pick(parseSupportedRange(hex('28 f0 01'), 'hr')), { min: 40, max: 240, step: 1 });
});

test('FTMS ranges: junk, short, zero step, unknown kind', () => {
  assert.equal(parseSupportedRange(hex('40 01 0a 00 0a 00'), 'resistance'), null); // min > max
  assert.equal(parseSupportedRange(hex('0a 00'), 'resistance'), null);
  assert.equal(parseSupportedRange(hex('00 00 a0 0f 0a'), 'speed'), null);
  assert.equal(parseSupportedRange(hex('28 f0'), 'hr'), null);
  assert.equal(parseSupportedRange(hex('0a 00 40 01 0a 00'), 'cadence'), null);
  assert.equal(parseSupportedRange(hex('0a 00 40 01 0a 00'), 'toString'), null);
  assert.equal(parseSupportedRange(hex('0a 00 40 01 0a 00'), undefined), null);
  assert.equal(parseSupportedRange(hex('0a 00 40 01 00 00'), 'resistance').step, 0.1);
  assert.equal(parseSupportedRange(hex('00 00 a0 0f 00 00'), 'speed').step, 0.01);
  assert.equal(parseSupportedRange(hex('28 f0 00'), 'hr').step, 1);
  for (const input of GARBAGE_INPUTS) {
    for (const kind of ['speed', 'inclination', 'resistance', 'power', 'hr']) assert.equal(parseSupportedRange(input, kind), null);
  }
});

test('FTMS ranges: 4-5 byte resistance range is ignored, not read as uint8 x3 [regression]', () => {
  // A 6-byte "0.0..16.0 step 1.0" range cut to 4 or 5 bytes used to decode as min 0, max 0,
  // step 160. The research says: 6 or 3 bytes, any other length is logged and ignored.
  assert.equal(parseSupportedRange(hex('00 00 a0 00'), 'resistance'), null);
  assert.equal(parseSupportedRange(hex('00 00 a0 00 0a'), 'resistance'), null);
  assert.equal(parseSupportedRange(hex('01 10 01 00'), 'resistance'), null);
  assert.deepEqual(parseSupportedRange(hex('00 00 a0 00 0a 00'), 'resistance'), { min: 0, max: 16, step: 1, raw: [0, 160, 10] });
});

// ---------------------------------------------------------------- FTMS status / training / CP

test('FTMS Machine Status: every op code', () => {
  const cases = [
    ['01', { code: 0x01, name: 'reset' }],
    ['02 01', { code: 0x02, name: 'stoppedOrPausedByUser', control: 'stop' }],
    ['02 02', { code: 0x02, name: 'stoppedOrPausedByUser', control: 'pause' }],
    ['02 07', { code: 0x02, name: 'stoppedOrPausedByUser', control: 'unknown' }],
    ['03', { code: 0x03, name: 'stoppedBySafetyKey' }],
    ['04', { code: 0x04, name: 'startedOrResumedByUser' }],
    ['05 b8 0b', { code: 0x05, name: 'targetSpeedChanged', targetSpeed: 30 }],
    ['06 ce ff', { code: 0x06, name: 'targetInclineChanged', targetInclination: -5 }],
    ['07 50', { code: 0x07, name: 'targetResistanceLevelChanged', targetResistance: 8 }], // v1.0 uint8
    ['07 40 01', { code: 0x07, name: 'targetResistanceLevelChanged', targetResistance: 32 }], // v1.0.1 sint16
    ['07 f6 ff', { code: 0x07, name: 'targetResistanceLevelChanged', targetResistance: -1 }],
    ['08 96 00', { code: 0x08, name: 'targetPowerChanged', targetPower: 150 }],
    ['09 8c', { code: 0x09, name: 'targetHeartRateChanged', targetHeartRate: 140 }],
    ['0a f4 01', { code: 0x0a, name: 'targetedExpendedEnergyChanged', targetedExpendedEnergy: 500 }],
    ['0b 10 27', { code: 0x0b, name: 'targetedNumberOfStepsChanged', targetedSteps: 10000 }],
    ['0c e8 03', { code: 0x0c, name: 'targetedNumberOfStridesChanged', targetedStrides: 1000 }],
    ['0d a0 86 01', { code: 0x0d, name: 'targetedDistanceChanged', targetedDistance: 100000 }],
    ['0e 08 07', { code: 0x0e, name: 'targetedTrainingTimeChanged', targetedTrainingTime: 1800 }],
    ['0f 2c 01 58 02', { code: 0x0f, name: 'targetedTimeInTwoHrZonesChanged', targetedTimeInZones: [300, 600] }],
    ['10 3c 00 78 00 b4 00', { code: 0x10, name: 'targetedTimeInThreeHrZonesChanged', targetedTimeInZones: [60, 120, 180] }],
    ['11 01 00 02 00 03 00 04 00 05 00', { code: 0x11, name: 'targetedTimeInFiveHrZonesChanged', targetedTimeInZones: [1, 2, 3, 4, 5] }],
    // real TEB5 echo of a QZ simulation command (grade -0.01 %)
    ['12 00 00 ff ff 28 33', { code: 0x12, name: 'indoorBikeSimulationParametersChanged', windSpeed: 0, grade: -0.01, crr: 0.004, cw: 0.51 }],
    ['13 3a 52', { code: 0x13, name: 'wheelCircumferenceChanged', wheelCircumference: 2105 }],
    ['14 01', { code: 0x14, name: 'spinDownStatus', spinDown: 'requested' }],
    ['14 02', { code: 0x14, name: 'spinDownStatus', spinDown: 'success' }],
    ['14 03', { code: 0x14, name: 'spinDownStatus', spinDown: 'error' }],
    ['14 04', { code: 0x14, name: 'spinDownStatus', spinDown: 'stopPedaling' }],
    ['14 04 e8 03', { code: 0x14, name: 'spinDownStatus', spinDown: 'stopPedaling' }], // extra bytes ignored
    ['15 b4 00', { code: 0x15, name: 'targetedCadenceChanged', targetedCadence: 90 }],
    ['ff', { code: 0xff, name: 'controlPermissionLost' }],
    ['16', { code: 0x16, name: 'unknown' }],
    ['00', { code: 0x00, name: 'unknown' }],
  ];
  for (const [bytes, expected] of cases) assert.deepEqual(parseMachineStatus(hex(bytes)), expected, bytes);
  assert.equal(Object.keys(STATUS_NAMES).length, 22);
});

test('FTMS Machine Status: truncated parameters', () => {
  assert.deepEqual(parseMachineStatus(hex('05 b8')), { code: 0x05, name: 'targetSpeedChanged', truncated: true });
  assert.deepEqual(parseMachineStatus(hex('02')), { code: 0x02, name: 'stoppedOrPausedByUser', truncated: true });
  assert.deepEqual(parseMachineStatus(hex('07')), { code: 0x07, name: 'targetResistanceLevelChanged', truncated: true });
  assert.deepEqual(parseMachineStatus(hex('12 00 00 ff')), { code: 0x12, name: 'indoorBikeSimulationParametersChanged', truncated: true });
  assert.deepEqual(parseMachineStatus(hex('0f 2c 01')),
    { code: 0x0f, name: 'targetedTimeInTwoHrZonesChanged', targetedTimeInZones: [300], truncated: true });
  for (const input of GARBAGE_INPUTS) {
    assert.deepEqual(parseMachineStatus(input), { code: null, name: 'unknown', truncated: true });
  }
});

test('FTMS Training Status', () => {
  // real TEB5: string flag set but no string follows
  assert.deepEqual(parseTrainingStatus(hex('01 0d')), { status: 0x0d, name: 'manualMode' });
  assert.deepEqual(parseTrainingStatus(hex('00 01')), { status: 0x01, name: 'idle' });
  assert.deepEqual(parseTrainingStatus(hex('01 02 57 61 72 6d 20 75 70 00 00')),
    { status: 0x02, name: 'warmingUp', text: 'Warm up' });
  assert.deepEqual(parseTrainingStatus(hex('00 0c 41 42')), { status: 0x0c, name: 'wattControl' }); // no string flag
  assert.deepEqual(parseTrainingStatus(hex('01 0d c3 a9')), { status: 0x0d, name: 'manualMode', text: 'é' });
  assert.deepEqual(parseTrainingStatus(hex('03 0e 00')), { status: 0x0e, name: 'preWorkout' });
  assert.deepEqual(parseTrainingStatus(hex('00 10')), { status: 0x10, name: 'unknown' });
  for (let s = 0; s <= 0x0f; s++) assert.notEqual(parseTrainingStatus(frame([0, s])).name, 'unknown');
  assert.equal(Object.keys(TRAINING_STATUS_NAMES).length, 16);
  for (const input of [...GARBAGE_INPUTS, hex('01')]) {
    assert.deepEqual(parseTrainingStatus(input), { status: null, name: 'unknown', truncated: true });
  }
});

test('FTMS Control Point responses', () => {
  const r = (s) => parseControlPointResponse(hex(s));
  assert.deepEqual(r('80 00 01'), { requestOpCode: 0x00, resultCode: 0x01, resultName: 'success', ok: true });
  assert.deepEqual(r('80 11 01'), { requestOpCode: 0x11, resultCode: 0x01, resultName: 'success', ok: true });
  assert.deepEqual(r('80 11 02'), { requestOpCode: 0x11, resultCode: 0x02, resultName: 'opCodeNotSupported', ok: false });
  assert.deepEqual(r('80 04 03'), { requestOpCode: 0x04, resultCode: 0x03, resultName: 'invalidParameter', ok: false });
  assert.deepEqual(r('80 07 04'), { requestOpCode: 0x07, resultCode: 0x04, resultName: 'operationFailed', ok: false });
  assert.deepEqual(r('80 05 05'), { requestOpCode: 0x05, resultCode: 0x05, resultName: 'controlNotPermitted', ok: false });
  assert.deepEqual(r('80 05 06'), { requestOpCode: 0x05, resultCode: 0x06, resultName: 'unknown', ok: false });
  assert.deepEqual(r('80 13 01 e8 03 d0 07'), {
    requestOpCode: 0x13, resultCode: 0x01, resultName: 'success', ok: true,
    parameter: [0xe8, 0x03, 0xd0, 0x07], targetSpeedLow: 10, targetSpeedHigh: 20,
  });
  assert.deepEqual(r('80 07'), { requestOpCode: 0x07, resultCode: null, resultName: 'truncated', ok: false });
  assert.deepEqual(r('80'), { requestOpCode: null, resultCode: null, resultName: 'truncated', ok: false });
  for (const bad of ['81 00 01', '00 01 02', '12 00 00 ff ff 28 33']) {
    assert.deepEqual(r(bad), { requestOpCode: null, resultCode: null, resultName: 'invalid', ok: false });
  }
  for (const input of GARBAGE_INPUTS) assert.equal(parseControlPointResponse(input).ok, false);
  assert.deepEqual(RESULT_NAMES, {
    1: 'success', 2: 'opCodeNotSupported', 3: 'invalidParameter', 4: 'operationFailed', 5: 'controlNotPermitted',
  });
  assert.equal(OP_CODES.RESPONSE, 0x80);
});

test('FTMS commands: every encoder', () => {
  const b = (u8) => {
    assert.ok(u8 instanceof Uint8Array);
    return toHex(u8);
  };
  assert.equal(b(cmd.requestControl()), '00');
  assert.equal(b(cmd.reset()), '01');
  assert.equal(b(cmd.startOrResume()), '07');
  assert.equal(b(cmd.stop()), '08 01');
  assert.equal(b(cmd.pause()), '08 02');
  // Set Target Resistance Level: spec uint8 x0.1 (default)
  assert.equal(b(cmd.setTargetResistance(8)), '04 50'); // specs.md §2.9.4 example
  assert.equal(b(cmd.setTargetResistance(12, { encoding: 'uint8x10' })), '04 78');
  assert.equal(b(cmd.setTargetResistance(16)), '04 a0'); // TEB6 max level fits
  assert.equal(b(cmd.setTargetResistance(1.1)), '04 0b');
  assert.equal(b(cmd.setTargetResistance(32)), '04 ff'); // clamped: 25.5 is the spec maximum
  assert.equal(b(cmd.setTargetResistance(-2)), '04 00');
  // sint16 x0.1 (GoldenCheetah, pyftms, VéloQuest on a TEB5)
  assert.equal(b(cmd.setTargetResistance(8, { encoding: 'int16x10' })), '04 50 00');
  assert.equal(b(cmd.setTargetResistance(32, { encoding: 'int16x10' })), '04 40 01');
  assert.equal(b(cmd.setTargetResistance(-1.5, { encoding: 'int16x10' })), '04 f1 ff');
  // raw uint8 level (QZ default for resistance-level bikes)
  assert.equal(b(cmd.setTargetResistance(16, { encoding: 'uint8' })), '04 10');
  assert.equal(b(cmd.setTargetResistance(300, { encoding: 'uint8' })), '04 ff');
  assert.equal(b(cmd.setTargetResistance(8, { encoding: 'bogus' })), '04 50');
  assert.equal(b(cmd.setTargetResistance(NaN)), '04 00');
  assert.equal(b(cmd.setTargetResistance(undefined, { encoding: 'int16x10' })), '04 00 00');
  // Set Target Power: sint16 W
  assert.equal(b(cmd.setTargetPower(150)), '05 96 00');
  assert.equal(b(cmd.setTargetPower(-20)), '05 ec ff');
  assert.equal(b(cmd.setTargetPower(99999)), '05 ff 7f');
  assert.equal(b(cmd.setTargetPower('x')), '05 00 00');
  // Indoor Bike Simulation: wind 0.001 m/s, grade 0.01 %, crr 0.0001, cw 0.01
  assert.equal(b(cmd.setIndoorBikeSimulation({ grade: 5 })), '11 00 00 f4 01 28 33'); // specs.md §2.9.4
  assert.equal(b(cmd.setIndoorBikeSimulation()), '11 00 00 00 00 28 33');
  assert.equal(b(cmd.setIndoorBikeSimulation({ windSpeed: -1.5, grade: -2.5, crr: 0.005, cw: 0.6 })), '11 24 fa 06 ff 32 3c');
  assert.equal(b(cmd.setIndoorBikeSimulation({ grade: 400, crr: 1, cw: 9 })), '11 00 00 ff 7f ff ff');
  // Wheel circumference: uint16 0.1 mm
  assert.equal(b(cmd.setWheelCircumference(2105)), '12 3a 52');
  assert.equal(b(cmd.setWheelCircumference(2096.5)), '12 e5 51');
  // each call returns a fresh array
  assert.notEqual(cmd.requestControl(), cmd.requestControl());
});

test('FTMS commands: null options mean defaults, never a throw [regression]', () => {
  // `{ encoding } = {}` / `{ grade, ... } = {}` parameter defaults threw TypeError on null
  assert.equal(toHex(cmd.setTargetResistance(8, null)), '04 50');
  assert.equal(toHex(cmd.setTargetResistance(8, false)), '04 50');
  assert.equal(toHex(cmd.setIndoorBikeSimulation(null)), '11 00 00 00 00 28 33');
  assert.equal(toHex(cmd.setIndoorBikeSimulation(0)), '11 00 00 00 00 28 33');
  for (const [name, fn] of Object.entries(cmd)) {
    for (const a of [undefined, null, NaN, 'x', {}, [], -1e9, 1e9]) {
      for (const b of [undefined, null, NaN, 'x', {}, [], false]) {
        assert.ok(fn(a, b) instanceof Uint8Array, `cmd.${name}(${String(a)}, ${String(b)})`);
      }
    }
  }
});

// ---------------------------------------------------------------- Heart Rate

test('HRS: formats, contact bits, energy, RR', () => {
  const p = (s) => parseHeartRate(hex(s));
  assert.deepEqual(p('06 48'), { heartRate: 72, contactDetected: true, rr: [], flags: 0x06 });
  assert.deepEqual(p('16 48 40 03'), { heartRate: 72, contactDetected: true, rr: [812.5], flags: 0x16 });
  assert.deepEqual(p('04 48'), { heartRate: 72, contactDetected: false, rr: [], flags: 0x04 });
  assert.deepEqual(p('02 48'), { heartRate: 72, contactDetected: null, rr: [], flags: 0x02 }); // bit 1 alone: unsupported
  assert.deepEqual(p('01 2c 01'), { heartRate: 300, contactDetected: null, rr: [], flags: 0x01 }); // uint16 HR
  assert.deepEqual(p('08 48 10 27'), { heartRate: 72, contactDetected: null, rr: [], flags: 0x08, energyExpended: 10000 });
  assert.deepEqual(p('19 48 00 34 12 00 04 00 02'),
    { heartRate: 72, contactDetected: null, rr: [1000, 500], flags: 0x19, energyExpended: 4660 });
  const nine = parseHeartRate(frame([0x10, 60], ...Array.from({ length: 9 }, () => u16(1024))));
  assert.deepEqual(nine.rr, Array(9).fill(1000));
  // real bike 0x180D frames (TEB5 module): grip pulse, no contact, empty RR list
  assert.deepEqual(p('00 43'), { heartRate: 67, contactDetected: null, rr: [], flags: 0x00 });
  assert.deepEqual(heartRateToReading(p('00 00')), {});
  assert.deepEqual(p('10 00'), { heartRate: 0, contactDetected: null, rr: [], flags: 0x10 });
  assert.deepEqual(heartRateToReading(p('16 48 40 03')), { heartRate: 72, rr: [812.5] });
  assert.deepEqual(heartRateToReading(p('06 48')), { heartRate: 72 });
  assert.deepEqual(heartRateToReading(undefined), {});
});

test('HRS: "contact supported, not detected" gives no Reading HR/RR [regression]', () => {
  const p = (s) => heartRateToReading(parseHeartRate(hex(s)));
  // flags bits 2-1 = 10: the strap reports no skin contact, so its value is not a pulse (BRIEF §2.6)
  assert.deepEqual(p('04 48'), {});
  assert.deepEqual(p('14 48 00 04'), {}); // its RR intervals are dropped too
  assert.deepEqual(p('05 2c 01'), {}); // uint16 format, same rule
  // contact detected, or detection not supported (bits 00 / 01): any non-zero value is accepted
  assert.deepEqual(p('06 48'), { heartRate: 72 });
  assert.deepEqual(p('02 48'), { heartRate: 72 });
  assert.deepEqual(p('00 43'), { heartRate: 67 }); // TEB5 grip pulse on the bike's own 180D
});

test('HRS: truncated and odd frames', () => {
  const p = (s) => parseHeartRate(hex(s));
  assert.deepEqual(p('10 48 00 04 01'), { heartRate: 72, contactDetected: null, rr: [1000], flags: 0x10, truncated: true });
  assert.deepEqual(p('10 48 00 00 00 04'), { heartRate: 72, contactDetected: null, rr: [1000], flags: 0x10 }); // 0 ms dropped
  assert.deepEqual(p('01 2c'), { truncated: true, contactDetected: null, rr: [], flags: 0x01 });
  assert.deepEqual(p('08 48 10'), { heartRate: 72, contactDetected: null, rr: [], flags: 0x08, truncated: true });
  assert.deepEqual(p('00 48 99 99'), { heartRate: 72, contactDetected: null, rr: [], flags: 0x00 }); // extra bytes ignored
  for (const input of GARBAGE_INPUTS) {
    assert.deepEqual(parseHeartRate(input), { contactDetected: null, rr: [], truncated: true });
  }
  const rand = prng(0x4852);
  for (let i = 0; i < 1000; i++) {
    const h = parseHeartRate(randomBytes(rand, 24));
    assertClean(h);
    assertClean(heartRateToReading(h));
  }
});

// ---------------------------------------------------------------- CSC

test('CSC: measurement parsing', () => {
  assert.deepEqual(parseCscMeasurement(hex('03 00 10 00 00 00 04 10 00 00 08')),
    { flags: 3, wheelRevs: 4096, wheelEventTime: 1024, crankRevs: 16, crankEventTime: 2048 });
  assert.deepEqual(parseCscMeasurement(hex('02 10 00 00 08')), { flags: 2, crankRevs: 16, crankEventTime: 2048 });
  assert.deepEqual(parseCscMeasurement(hex('01 ff ff ff ff 00 04')), { flags: 1, wheelRevs: 0xffffffff, wheelEventTime: 1024 });
  assert.deepEqual(parseCscMeasurement(hex('fe 10 00 00 08 77')), { flags: 0xfe, crankRevs: 16, crankEventTime: 2048 }); // RFU + extra
  assert.deepEqual(parseCscMeasurement(hex('03 00 10 00')), { flags: 3, truncated: true });
  assert.deepEqual(parseCscMeasurement(hex('03 00 10 00 00 00 04 10 00')),
    { flags: 3, wheelRevs: 4096, wheelEventTime: 1024, truncated: true });
  assert.deepEqual(parseCscMeasurement(hex('00')), { flags: 0 });
  for (const input of GARBAGE_INPUTS) assert.deepEqual(parseCscMeasurement(input), { truncated: true });
});

test('CscCalculator: cadence with uint16 rollovers, repeated events, 3 s timeout, gaps, glitches', () => {
  const c = new CscCalculator();
  const crank = (revs, time, now) => c.update({ crankRevs: revs, crankEventTime: time }, now);
  assert.deepEqual(crank(65534, 64000, 0), {}); // first sample: nothing yet
  assert.deepEqual(crank(65535, 64768, 750), { cadence: 80 }); // 1 rev in 0.75 s
  assert.deepEqual(crank(0, 0, 1500), { cadence: 80 }); // revs 65535->0 and time 64768->0 both wrap
  assert.deepEqual(crank(0, 0, 2500), { cadence: 80 }); // repeated event keeps the value...
  assert.deepEqual(crank(0, 0, 4499), { cadence: 80 });
  assert.deepEqual(crank(0, 0, 4500), { cadence: 0 }); // ...until 3 s without a new event
  assert.deepEqual(crank(1, 5120, 5100), { cadence: 12 }); // first rev after the stop: 1 rev / 5 s
  assert.deepEqual(crank(2, 5803, 5800), { cadence: 90 }); // 683 ticks
  assert.deepEqual(crank(52, 6571, 6500), { cadence: 90 }); // +50 revs in 0.75 s: glitch ignored
  assert.deepEqual(crank(53, 7339, 7250), { cadence: 80 }); // resynced on the glitch sample
  assert.deepEqual(crank(53, 7839, 7750), { cadence: 0 }); // new event time without a revolution
  assert.deepEqual(crank(54, 8607, 7750 + 64000), {}); // >= 64 s since the last event: resync
  assert.deepEqual(crank(55, 9375, 7750 + 64750), { cadence: 80 });
  c.reset();
  assert.deepEqual(crank(56, 10143, 80000), {});
});

test('CscCalculator: wheel speed with uint32 and event-time rollovers', () => {
  const c = new CscCalculator(); // 2105 mm
  const wheel = (revs, time, now) => c.update({ wheelRevs: revs, wheelEventTime: time }, now);
  assert.deepEqual(wheel(0xfffffffe, 65000, 0), {});
  assert.deepEqual(wheel(0, 488, 1000), { speed: 15.16 }); // 2 revs (uint32 wrap) in 1024 ticks (wrap)
  assert.deepEqual(wheel(2, 1512, 2000), { speed: 15.16 });
  assert.deepEqual(wheel(1, 2536, 3000), { speed: 15.16 }); // counter decrement: resync, value kept
  assert.deepEqual(wheel(3, 3560, 4000), { speed: 15.16 });
  assert.deepEqual(wheel(3, 3560, 6999), { speed: 15.16 });
  assert.deepEqual(wheel(3, 3560, 7000), { speed: 0 }); // 3 s without a new wheel event
  assert.deepEqual(wheel(10003, 4584, 8000), { speed: 0 }); // 10000 revs/s: glitch ignored
  const small = new CscCalculator({ wheelCircumferenceMm: 1000 });
  small.update({ wheelRevs: 10, wheelEventTime: 0 }, 0);
  assert.deepEqual(small.update({ wheelRevs: 12, wheelEventTime: 1024 }, 1000), { speed: 7.2 });
  assert.equal(new CscCalculator({ wheelCircumferenceMm: 0 }).wheelCircumferenceMm, 2105);
  assert.equal(new CscCalculator({ wheelCircumferenceMm: NaN }).wheelCircumferenceMm, 2105);
  // combined wheel + crank measurement
  const both = new CscCalculator();
  both.update(parseCscMeasurement(hex('03 00 10 00 00 00 04 10 00 00 08')), 0);
  const next = frame([0x03], u32(4098), u16(2048), u16(17), u16(2816));
  assert.deepEqual(both.update(parseCscMeasurement(next), 1000), { speed: 15.16, cadence: 80 });
  assert.deepEqual(both.update(undefined, 2000), {});
  assert.deepEqual(both.update({ crankRevs: 'x', crankEventTime: 1 }, 2000), {});
});

test('Rate trackers: a long stop stays 0, no periodic resync to null [regression]', () => {
  // The bike keeps notifying the same crank event while the rider rests. The 64 s rollover check
  // ran before the "same event" check, so 0 flipped back to null (CSC: field absent) for 3 s
  // every 64 s.
  const k = new CrankCadenceCalculator();
  assert.equal(k.update(10, 1000, 0), null);
  assert.equal(k.update(11, 1768, 750), 80);
  for (let t = 1000; t <= 200000; t += 1000) {
    assert.equal(k.update(11, 1768, t), t - 750 >= 3000 ? 0 : 80, `t=${t}`);
  }
  // the first NEW event after >= 64 s is still ambiguous: resync (null), then a real value
  assert.equal(k.update(12, 2536, 200500), null);
  assert.equal(k.update(13, 3304, 201250), 80);
  // same through CscCalculator, wheel and crank
  const c = new CscCalculator();
  c.update({ crankRevs: 10, crankEventTime: 1000, wheelRevs: 5, wheelEventTime: 1000 }, 0);
  assert.deepEqual(c.update({ crankRevs: 11, crankEventTime: 1768, wheelRevs: 7, wheelEventTime: 2024 }, 1000),
    { speed: 15.16, cadence: 80 });
  for (let t = 5000; t <= 200000; t += 5000) {
    assert.deepEqual(c.update({ crankRevs: 11, crankEventTime: 1768, wheelRevs: 7, wheelEventTime: 2024 }, t),
      { speed: 0, cadence: 0 }, `t=${t}`);
  }
  // 1/2048 s time base (32 s rollover): same rule
  const w = new RevolutionRateTracker({ revBits: 32, timeHz: 2048 });
  w.update(0, 0, 0);
  assert.equal(w.update(2, 2048, 1000), 2);
  assert.equal(w.update(2, 2048, 40000), 0);
  assert.equal(w.update(2, 2048, 100000), 0);
});

test('RevolutionRateTracker: 1/2048 s time base and non-finite input', () => {
  const t = new RevolutionRateTracker({ revBits: 32, timeHz: 2048 });
  assert.equal(t.update(100, 0, 0), null);
  assert.equal(t.update(102, 2048, 1000), 2); // 2 revs in 2048 ticks = 1 s
  assert.equal(t.update(NaN, 4096, 2000), 2);
  assert.equal(t.update(104, 4096, Infinity), 2);
  assert.equal(t.update(104, 4096, 2000 + 32000), null); // 32 s rollover period at 1/2048 s
  assert.equal(t.value, null);
});

// ---------------------------------------------------------------- CPS

test('CPS: measurement example and every flag alone', () => {
  assert.deepEqual(parseCyclingPowerMeasurement(hex('20 00 C8 00 D2 04 00 80')),
    { flags: 0x20, power: 200, crankRevs: 1234, crankEventTime: 32768 });
  const angles = 300 | (60 << 12); // max 300 deg (low 12 bits), min 60 deg (high 12 bits)
  const cases = [
    [0x0001, [104], { pedalBalance: 52, pedalBalanceReference: 'unknown' }],
    [0x0003, [104], { pedalBalance: 52, pedalBalanceReference: 'left' }],
    [0x0004, u16(3200), { accumulatedTorque: 100, accumulatedTorqueSource: 'wheel' }],
    [0x000c, u16(3200), { accumulatedTorque: 100, accumulatedTorqueSource: 'crank' }],
    [0x0010, [...u32(123456), ...u16(2048)], { wheelRevs: 123456, wheelEventTime: 2048 }],
    [0x0020, [...u16(500), ...u16(1024)], { crankRevs: 500, crankEventTime: 1024 }],
    [0x0040, [...u16(800), ...u16(-50 & 0xffff)], { maxForce: 800, minForce: -50 }],
    [0x0080, [...u16(960), ...u16(-32 & 0xffff)], { maxTorque: 30, minTorque: -1 }],
    [0x0100, u24(angles), { maxAngle: 300, minAngle: 60 }],
    [0x0200, u16(5), { topDeadSpotAngle: 5 }],
    [0x0400, u16(185), { bottomDeadSpotAngle: 185 }],
    [0x0800, u16(42), { accumulatedEnergy: 42 }],
    [0x1000, [], { offsetCompensationIndicator: true }],
    [0x0002, [], {}], // reference bit alone: no field
  ];
  for (const [flags, payload, fields] of cases) {
    assert.deepEqual(parseCyclingPowerMeasurement(frame(u16(flags), u16(250), payload)),
      { flags, power: 250, ...fields }, `flags 0x${flags.toString(16)}`);
  }
});

test('CPS: all flags combined, negative power, truncation, fuzz', () => {
  const payload = [104, ...u16(6400), ...u32(1000), ...u16(4096), ...u16(500), ...u16(2048), ...u16(800),
    ...u16(-50 & 0xffff), ...u16(960), ...u16(-32 & 0xffff), ...u24(300 | (60 << 12)), ...u16(5), ...u16(185), ...u16(33)];
  assert.deepEqual(parseCyclingPowerMeasurement(frame(u16(0x1fff), u16(250), payload)), {
    flags: 0x1fff, power: 250, pedalBalance: 52, pedalBalanceReference: 'left', accumulatedTorque: 200,
    accumulatedTorqueSource: 'crank', wheelRevs: 1000, wheelEventTime: 4096, crankRevs: 500, crankEventTime: 2048,
    maxForce: 800, minForce: -50, maxTorque: 30, minTorque: -1, maxAngle: 300, minAngle: 60, topDeadSpotAngle: 5,
    bottomDeadSpotAngle: 185, accumulatedEnergy: 33, offsetCompensationIndicator: true,
  });
  assert.deepEqual(parseCyclingPowerMeasurement(hex('00 00 9c ff')), { flags: 0, power: -100 });
  assert.deepEqual(parseCyclingPowerMeasurement(hex('20 00')), { flags: 0x20, truncated: true });
  assert.deepEqual(parseCyclingPowerMeasurement(hex('20 00 c8 00 d2 04')), { flags: 0x20, power: 200, truncated: true });
  assert.deepEqual(parseCyclingPowerMeasurement(hex('30 00 c8 00 01 00 00 00 00 08 d2 04')),
    { flags: 0x30, power: 200, wheelRevs: 1, wheelEventTime: 2048, truncated: true });
  for (const input of [...GARBAGE_INPUTS, hex('20')]) assert.deepEqual(parseCyclingPowerMeasurement(input), { truncated: true });
  const rand = prng(0xc95);
  for (let i = 0; i < 1000; i++) assertClean(parseCyclingPowerMeasurement(randomBytes(rand, 40)));
});

test('CrankCadenceCalculator: rollovers, stale events, gaps, glitches', () => {
  const k = new CrankCadenceCalculator();
  assert.equal(k.update(65535, 65000, 0), null);
  assert.equal(k.update(0, 488, 1000), 60); // revs and event time both wrap
  assert.equal(k.update(0, 488, 2000), 60); // repeated event
  assert.equal(k.update(0, 488, 3999), 60);
  assert.equal(k.update(0, 488, 4000), 0); // 3 s without a new crank event
  assert.equal(k.update(1, 1512, 1000 + 64000), null); // gap >= 64 s since the last event: resync
  assert.equal(k.update(2, 2536, 66000), 60);
  assert.equal(k.update(200, 3048, 66500), 60); // 198 revs in 0.5 s: glitch ignored
  assert.equal(k.update(201, 3816, 67250), 80);
  assert.equal(k.update(NaN, 1, 68000), 80);
  assert.equal(k.update(202, 4584, undefined), 80);
  k.reset();
  assert.equal(k.update(203, 5352, 69000), null);
});

// ---------------------------------------------------------------- FitShow

test('FitShow: frame building and checksums', () => {
  assert.equal(toHex(POLL_STATUS), '02 42 42 03');
  assert.equal(toHex(POLL_SPORT_DATA), '02 43 01 42 03');
  assert.equal(toHex(QUERY_PARAMS), '02 41 02 43 03'); // the PDF's 0x40 is a typo
  assert.deepEqual(INIT_SEQUENCE.map(toHex), ['02 41 02 43 03']);
  assert.equal(toHex(CONTROL.READY), '02 44 01 45 03');
  assert.equal(toHex(CONTROL.START), '02 44 02 46 03');
  assert.equal(toHex(CONTROL.PAUSE), '02 44 03 47 03');
  assert.equal(toHex(CONTROL.STOP), '02 44 04 40 03');
  assert.equal(toHex(buildFrame(0x44, [0x05, 0x08, 0x00])), '02 44 05 08 00 49 03'); // set level 8
  assert.equal(toHex(buildFrame(0x44, Uint8Array.of(0x05, 0x10, 0x00))), '02 44 05 10 00 51 03'); // level 16
  assert.equal(toHex(buildFrame(0x44, [0x06, 0x01, 0x00])), '02 44 06 01 00 43 03'); // step +1
  assert.equal(toHex(buildFrame(0x7f, [0x01, 0x02])), '02 7f 01 02 7c 03'); // spec echo example
  assert.ok(buildFrame(0x42) instanceof Uint8Array);
  for (const f of [TEB5_FS_STATUS, TEB5_FS_DATA]) assert.equal(decodeFrame(hex(f)).valid, true, f);
});

test('FitShow: decode real TEB5 frames', () => {
  const status = decodeFrame(hex(TEB5_FS_STATUS));
  assert.deepEqual(status, {
    cmd: 0x42, sub: 0x02, payload: bytesOf(TEB5_FS_STATUS).slice(3, 13), valid: true, status: 'running',
    decoded: { speed: 9.5, resistance: 20, cadence: 37, power: 7.4 }, info: { incline: 0, segment: 0 },
  });
  const data = decodeFrame(hex(TEB5_FS_DATA));
  assert.deepEqual(data.decoded, { elapsed: 2709, distance: 16360, energy: 311.2 }); // top-bit distance, 0.1 kcal
  assert.deepEqual(data.info, { count: 3805 });
  // at rest (TEB5 2026-10-19 log): running, level 1, HR 0 omitted; distance 0x8000 = 0 m in 10 m units
  assert.deepEqual(decodeFrame(hex('02 42 02 00 00 01 00 00 00 00 00 00 00 41 03')).decoded,
    { speed: 0, resistance: 1, cadence: 0, power: 0 });
  assert.deepEqual(decodeFrame(hex('02 43 01 00 00 00 80 00 00 00 00 c2 03')).decoded, { elapsed: 0, distance: 0, energy: 0 });
  // grip heart rate
  const hr = buildFrame(0x42, [0x02, ...u16(1754), 6, ...u16(68), 88, ...u16(850), 0, 0]);
  assert.deepEqual(decodeFrame(hr).decoded, { speed: 17.54, resistance: 6, cadence: 68, heartRate: 88, power: 85 });
});

test('FitShow: other replies, distance rule, invalid frames', () => {
  const dist = (raw) => decodeFrame(buildFrame(0x43, [0x01, ...u16(60), ...u16(raw), ...u16(0), ...u16(0)])).decoded.distance;
  assert.equal(dist(30000), 30000);
  assert.equal(dist(0x9388), 50000); // spec example: 50 000 m sent as 0x9388
  assert.deepEqual(decodeFrame(hex('02 41 02 20 00 02 00 61 03')).info, // QZ: FS- bike with 32 levels
    { maxLevel: 32, maxIncline: 0, imperial: false, pauseSupported: true, segments: 0 });
  assert.deepEqual(decodeFrame(buildFrame(0x41, [0x03, ...u32(123456)])).info, { cumulativeCount: 123456 });
  assert.deepEqual(decodeFrame(buildFrame(0x50, [0x00, ...u16(0x1234), ...u16(0x42)])).info, { brand: 0x1234, model: 0x42 });
  assert.deepEqual(decodeFrame(buildFrame(0x43, [0x02, ...u32(7), ...u32(9), 0x01, 0, ...u16(600)])).info,
    { userId: 7, sportId: 9, mode: 1, segments: 0, target: 600 });
  const idle = decodeFrame(hex('02 42 00 42 03'));
  assert.equal(idle.status, 'idle');
  assert.equal(idle.decoded, undefined);
  assert.deepEqual(decodeFrame(hex('02 42 01 03 40 03')).info, { countdown: 3 });
  assert.equal(decodeFrame(hex('02 42 14 56 03')).status, 'sleep');
  assert.deepEqual(decodeFrame(hex('02 42 15 07 50 03')), { cmd: 0x42, sub: 21, payload: [7], valid: true, status: 'fault', info: { faultCode: 7 } });
  assert.deepEqual(decodeFrame(hex('02 44 05 41 03')).info, { control: 'setLevel' });
  assert.deepEqual(decodeFrame(hex('02 44 02 46 03')).info, { control: 'start' });
  assert.deepEqual(decodeFrame(hex('02 44 01 05 40 03')).info, { control: 'ready', countdown: 5 });
  assert.deepEqual(decodeFrame(hex('02 44 44 03')), { cmd: 0x44, sub: null, payload: [], valid: true });
  const bad =decodeFrame(hex('02 42 02 b6 03 14 25 00 00 4a 00 00 00 8f 03'));
  assert.equal(bad.valid, false);
  assert.equal(bad.decoded, undefined);
  for (const input of [...GARBAGE_INPUTS, hex('02'), hex('02 03'), hex('02 42 03')]) {
    const d = decodeFrame(input);
    assert.equal(d.valid, false);
    assertClean(d);
  }
});

test('FitShow: fixed layouts decode only at their spec length [regression]', () => {
  // A valid frame of another length is another layout or a cut frame; it used to be read with the
  // spec layout (fields up to the first that did not fit), emitting wrong speed/cadence/power.
  const cut = decodeFrame(buildFrame(0x42, [0x02, ...u16(1000), 4, 0x50])); // 9 bytes
  assert.equal(cut.valid, true);
  assert.equal(cut.status, 'running');
  assert.equal(cut.decoded, undefined);
  assert.equal(cut.info, undefined);
  // QZ's older 14-byte "Fit Plus" status frame: speed (0.1 km/h) at bytes 6-7, cadence at byte 8
  const fitPlus = buildFrame(0x42, [0x02, 0x00, 0x00, ...u16(175), 68, 0, 0, 0, 0]);
  assert.equal(fitPlus.length, 14);
  assert.equal(decodeFrame(fitPlus).decoded, undefined);
  const a = new FrameAssembler(); // the assembler still delivers it (shorter valid frame)
  assert.deepEqual(a.push([...fitPlus, ...bytesOf(TEB5_FS_DATA)]).map(toHex), [toHex(fitPlus), TEB5_FS_DATA]);
  // one byte too many
  assert.equal(decodeFrame(buildFrame(0x42, [0x02, ...u16(1000), 4, ...u16(60), 0, ...u16(500), 0, 0, 0x99])).decoded,
    undefined);
  assert.equal(decodeFrame(buildFrame(0x43, [0x01, ...u16(60), ...u16(500), ...u16(30)])).decoded, undefined);
  assert.equal(decodeFrame(buildFrame(0x41, [0x02, 32, 0, 2])).info, undefined);
  assert.equal(decodeFrame(buildFrame(0x50, [0x00, ...u16(0x1234)])).info, undefined);
  // the real TEB5 frames (15 and 13 bytes) still decode
  assert.equal(decodeFrame(hex(TEB5_FS_STATUS)).decoded.cadence, 37);
  assert.equal(decodeFrame(hex(TEB5_FS_DATA)).decoded.elapsed, 2709);
});

test('FitShow assembler: fragmentation at every split point', () => {
  const full = bytesOf(TEB5_FS_STATUS);
  for (let split = 1; split < full.length; split++) {
    const a = new FrameAssembler();
    assert.deepEqual(a.push(full.slice(0, split)), [], `split ${split}`);
    const out = a.push(Uint8Array.from(full.slice(split)));
    assert.equal(out.length, 1, `split ${split}`);
    assert.deepEqual(arr(out[0]), full);
    assert.equal(a.pending, 0);
  }
  // byte by byte, two frames
  const a = new FrameAssembler();
  const stream = [...full, ...bytesOf(TEB5_FS_DATA)];
  const got = stream.flatMap((b) => a.push([b]));
  assert.deepEqual(got.map(toHex), [TEB5_FS_STATUS, TEB5_FS_DATA]);
});

test('FitShow assembler: concatenation, junk, inner 02/03 bytes, bad checksums', () => {
  const ack = '02 44 05 41 03';
  const a = new FrameAssembler();
  assert.deepEqual(a.push(hex(`${TEB5_FS_STATUS} ${TEB5_FS_DATA} ${ack}`)).map(toHex), [TEB5_FS_STATUS, TEB5_FS_DATA, ack]);
  // a frame boundary falling inside a notification
  const s = bytesOf(`${TEB5_FS_STATUS} ${TEB5_FS_DATA} ${ack}`);
  assert.deepEqual(a.push(s.slice(0, 20)).map(toHex), [TEB5_FS_STATUS]);
  assert.deepEqual(a.push(s.slice(20)).map(toHex), [TEB5_FS_DATA, ack]);
  // junk before a frame, and the Sport02 module's non-FitShow "AA" frames
  assert.deepEqual(a.push(hex(`ff 00 aa 03 ${TEB5_FS_STATUS}`)).map(toHex), [TEB5_FS_STATUS]);
  assert.deepEqual(a.push(hex(SPORT02_FFF1)), []);
  assert.equal(a.pending, 0);
  // speed 0x0340 puts "02 42 02 40 03" (a valid 5-byte frame) at the start of a status frame
  const tricky = buildFrame(0x42, [0x02, 0x40, 0x03, 0x02, ...u16(0x0302), 0, ...u16(0x0203), 0, 0]);
  assert.deepEqual(a.push(tricky.subarray(0, 5)), []);
  assert.deepEqual(a.push(tricky.subarray(5)).map(toHex), [toHex(tricky)]);
  assert.deepEqual(decodeFrame(tricky).decoded, { speed: 8.32, resistance: 2, cadence: 0x0302, power: 0x0203 / 10 });
  // bad checksum: dropped, and the next good frame is not held back
  const bad = bytesOf(TEB5_FS_STATUS);
  bad[13] ^= 0x01;
  assert.deepEqual(a.push([...bad, ...bytesOf(TEB5_FS_DATA)]).map(toHex), [TEB5_FS_DATA]);
  assert.equal(a.pending, 0);
  const badAck = bytesOf('02 44 05 42 03');
  assert.deepEqual(a.push(badAck), []);
  a.reset();
  assert.equal(a.pending, 0);
  assert.deepEqual(a.push(hex(ack)).map(toHex), [ack]);
});

test('FitShow assembler: bounded buffer and fuzz', () => {
  const a = new FrameAssembler();
  a.push(new Uint8Array(1000).fill(0x02));
  assert.ok(a.pending <= 32, `pending ${a.pending}`);
  a.push([0x02, 0x44, ...new Array(100).fill(0x00)]);
  assert.ok(a.pending <= 32, `pending ${a.pending}`);
  for (const input of GARBAGE_INPUTS) assert.deepEqual(new FrameAssembler().push(input), []);
  const rand = prng(0xf175);
  const fuzz = new FrameAssembler();
  for (let i = 0; i < 2000; i++) {
    const chunk = randomBytes(rand, 24);
    if (rand() < 0.3) chunk[0] = 0x02;
    for (const f of fuzz.push(chunk)) {
      const d = decodeFrame(f);
      assert.equal(d.valid, true);
      assertClean(d);
    }
    assert.ok(fuzz.pending <= 32 + 24);
  }
  // good frames embedded in random noise are all recovered
  const noisy = new FrameAssembler();
  const found = [];
  for (let i = 0; i < 200; i++) {
    const noise = Array.from(randomBytes(rand, 6)).filter((b) => b !== 0x02);
    found.push(...noisy.push([...noise, ...bytesOf(TEB5_FS_STATUS)]));
  }
  assert.equal(found.length, 200);
});

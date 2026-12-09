// FTMS (Fitness Machine Service 0x1826) parsers and Control Point encoders (pure, no browser APIs).
// Layouts: FTMS v1.0.1, SIG GSS 2026-09-09 and the 2017 GATT XML that deployed bikes implement
// (research specs.md §2 as corrected by specs.verify.md). Parsers never throw: short or garbage input
// yields whatever could be decoded plus `truncated: true`, and a field absent from a frame is absent.
// Extra exports beyond ARCHITECTURE.md: OP_CODES, TRAINING_STATUS_NAMES, crossTrainerDataToReading; stage 5 (D54):
// parseTreadmillData, parseRowerData, treadmillDataToReading, rowerDataToReading, cmd.setTargetSpeed,
// cmd.setTargetInclination.

import { toDataView, ByteReader, TYPE_SIZE, isNum } from './bytes.js';

/*
 * Spec ambiguities and how they are resolved here (sources: research specs.md / specs.verify.md /
 * opensource.md / opensource.verify.md, 2026-11-25).
 *
 * 1. Indoor Bike Data Resistance Level (flag bit 5): width and resolution.
 *    - 2017 SIG GATT XML (implemented by deployed bikes): sint16, resolution 1.
 *    - GSS 2026 / SIG YAML: uint8, "M = 1, d = 1, b = 0 ... Unit is 1" (self-contradictory scale).
 *    - QZ, pycycling, GoldenCheetah, pyftms, flutter_ftms all read 2 bytes. The real Toputure TEB1
 *      frame 64 02 da 06 88 00 66 01 55 00 00 00 00 only decodes with 2 bytes (resistance 358, 85 W;
 *      with 1 byte the power would be 21 761 W).
 *    => sint16 by default; uint8 only when the frame is exactly ONE byte shorter than the 2-byte
 *       layout (a 2-byte frame truncated by one byte is indistinguishable; accepted). Unscaled:
 *       TEB5/VéloQuest report whole levels ("6" = level 6; dividing by 10 showed 0.6).
 * 2. Cross Trainer Data Resistance Level (flag bit 7): the 2017 XML says sint16 x0.1, the GSS uint8.
 *    The only bikes seen sending 0x2ACE (Toputure TEB5 family) send whole levels there as well
 *    (20 = 2AD2's 20 = FitShow's 20) => same rule and scale as Indoor Bike Data.
 * 3. Supported Resistance Level Range (0x2AD6): chosen by length. 6 bytes (2017 XML, deployed):
 *    sint16 min, sint16 max, uint16 increment, all x0.1 => TEB5 raw 10/320/10 = levels 1..32 step 1
 *    (VéloQuest, physically verified). 3 bytes (GSS): uint8 x3, read as whole levels ("Unit is 1").
 *    4-5 bytes match neither (a cut 6-byte value reads as min 0 / max 0): ignored, as the research
 *    says for unknown lengths (specs.md §2.8, BRIEF §2.4). Longer values: extra bytes ignored.
 * 4. Set Target Resistance Level (CP op 0x04): FTMS v1.0 AND v1.0.1 Table 4.15 say UINT8, 0.1
 *    resolution (max 25.5) => 'uint8x10', the default. GoldenCheetah, pyftms and VéloQuest (works on a
 *    TEB5) send sint16 x0.1 => 'int16x10'; QZ sends a raw uint8 level to many bikes => 'uint8'. No
 *    encoding works everywhere, so the caller probes ('80 04 03' or a rejected write => try the next).
 *    The TEB6 has a manual 16-click knob: no encoding has any physical effect there.
 * 5. Machine Status 0x07 (Target Resistance Level Changed): UINT8 x0.1 in v1.0, SINT16 x0.1 in v1.0.1
 *    => decided by the total length (2 or 3 bytes).
 * 6. Indoor Bike Data bit 2 (Instantaneous Cadence): the v1.0 table was ambiguous; v1.0.1 and every
 *    device use 1 = present like all other bits except bit 0 (More Data: 0 = speed present).
 * 7. "Not available" sentinels exist only where FTMS defines them (energy 0xFFFF/0xFFFF/0xFF; cross
 *    trainer steps 0xFFFF and inclination/ramp 0x7FFF): those fields are omitted from `fields`.
 *    The TEB5 sends energy-per-hour 0x00FF on 2ACE; that is not a spec sentinel and is kept.
 * 8. Treadmill Data (0x2ACD) Instantaneous / Average Pace: FTMS v1.0 says uint8, 0.1 km/min (QZ reads one
 *    byte); later readings of the spec give two bytes. One byte by default, two only when the frame is
 *    exactly that much longer. Nothing uses the value (pace comes from the speed); the width only keeps
 *    the fields after it (energy, heart rate, time, power) in place.
 * 9. Rower Data (0x2AD1) Resistance Level: the same rule and scale as note 1; Stroke Rate is uint8 x0.5.
 */

const RES = 'res'; // marker type: Resistance Level, 2 or 1 bytes (note 1)
const PACE = 'pace'; // marker type: Treadmill Pace, 1 or 2 bytes (note 8)

const IBD_LAYOUT = Object.freeze([
  { bit: 0, inverted: true, name: 'instantaneousSpeed', type: 'u16', div: 100 },
  { bit: 1, name: 'averageSpeed', type: 'u16', div: 100 },
  { bit: 2, name: 'instantaneousCadence', type: 'u16', div: 2 },
  { bit: 3, name: 'averageCadence', type: 'u16', div: 2 },
  { bit: 4, name: 'totalDistance', type: 'u24' },
  { bit: 5, name: 'resistanceLevel', type: RES },
  { bit: 6, name: 'instantaneousPower', type: 's16' },
  { bit: 7, name: 'averagePower', type: 's16' },
  { bit: 8, name: 'totalEnergy', type: 'u16', na: 0xffff },
  { bit: 8, name: 'energyPerHour', type: 'u16', na: 0xffff },
  { bit: 8, name: 'energyPerMinute', type: 'u8', na: 0xff },
  { bit: 9, name: 'heartRate', type: 'u8' },
  { bit: 10, name: 'metabolicEquivalent', type: 'u8', div: 10 },
  { bit: 11, name: 'elapsedTime', type: 'u16' },
  { bit: 12, name: 'remainingTime', type: 'u16' },
]);

const CTD_LAYOUT = Object.freeze([
  { bit: 0, inverted: true, name: 'instantaneousSpeed', type: 'u16', div: 100 },
  { bit: 1, name: 'averageSpeed', type: 'u16', div: 100 },
  { bit: 2, name: 'totalDistance', type: 'u24' },
  { bit: 3, name: 'stepsPerMinute', type: 'u16', na: 0xffff },
  { bit: 3, name: 'averageStepRate', type: 'u16', na: 0xffff },
  { bit: 4, name: 'strideCount', type: 'u16', div: 10 },
  { bit: 5, name: 'positiveElevationGain', type: 'u16' },
  { bit: 5, name: 'negativeElevationGain', type: 'u16' },
  { bit: 6, name: 'inclination', type: 's16', div: 10, na: 0x7fff },
  { bit: 6, name: 'rampAngle', type: 's16', div: 10, na: 0x7fff },
  { bit: 7, name: 'resistanceLevel', type: RES },
  { bit: 8, name: 'instantaneousPower', type: 's16' },
  { bit: 9, name: 'averagePower', type: 's16' },
  { bit: 10, name: 'totalEnergy', type: 'u16', na: 0xffff },
  { bit: 10, name: 'energyPerHour', type: 'u16', na: 0xffff },
  { bit: 10, name: 'energyPerMinute', type: 'u8', na: 0xff },
  { bit: 11, name: 'heartRate', type: 'u8' },
  { bit: 12, name: 'metabolicEquivalent', type: 'u8', div: 10 },
  { bit: 13, name: 'elapsedTime', type: 'u16' },
  { bit: 14, name: 'remainingTime', type: 'u16' },
]);

// Stage 5 machines: Treadmill Data (0x2ACD) and Rower Data (0x2AD1), FTMS v1.0.1 §4.9 and §4.8.
const TREADMILL_LAYOUT = Object.freeze([
  { bit: 0, inverted: true, name: 'instantaneousSpeed', type: 'u16', div: 100 },
  { bit: 1, name: 'averageSpeed', type: 'u16', div: 100 },
  { bit: 2, name: 'totalDistance', type: 'u24' },
  { bit: 3, name: 'inclination', type: 's16', div: 10, na: 0x7fff },
  { bit: 3, name: 'rampAngle', type: 's16', div: 10, na: 0x7fff },
  { bit: 4, name: 'positiveElevationGain', type: 'u16', div: 10 },
  { bit: 4, name: 'negativeElevationGain', type: 'u16', div: 10 },
  { bit: 5, name: 'instantaneousPace', type: PACE },
  { bit: 6, name: 'averagePace', type: PACE },
  { bit: 7, name: 'totalEnergy', type: 'u16', na: 0xffff },
  { bit: 7, name: 'energyPerHour', type: 'u16', na: 0xffff },
  { bit: 7, name: 'energyPerMinute', type: 'u8', na: 0xff },
  { bit: 8, name: 'heartRate', type: 'u8' },
  { bit: 9, name: 'metabolicEquivalent', type: 'u8', div: 10 },
  { bit: 10, name: 'elapsedTime', type: 'u16' },
  { bit: 11, name: 'remainingTime', type: 'u16' },
  { bit: 12, name: 'forceOnBelt', type: 's16', na: 0x7fff },
  { bit: 12, name: 'powerOutput', type: 's16', na: 0x7fff },
]);

const ROWER_LAYOUT = Object.freeze([
  { bit: 0, inverted: true, name: 'strokeRate', type: 'u8', div: 2 },
  { bit: 0, inverted: true, name: 'strokeCount', type: 'u16' },
  { bit: 1, name: 'averageStrokeRate', type: 'u8', div: 2 },
  { bit: 2, name: 'totalDistance', type: 'u24' },
  { bit: 3, name: 'instantaneousPace', type: 'u16' }, // s per 500 m
  { bit: 4, name: 'averagePace', type: 'u16' },
  { bit: 5, name: 'instantaneousPower', type: 's16' },
  { bit: 6, name: 'averagePower', type: 's16' },
  { bit: 7, name: 'resistanceLevel', type: RES },
  { bit: 8, name: 'totalEnergy', type: 'u16', na: 0xffff },
  { bit: 8, name: 'energyPerHour', type: 'u16', na: 0xffff },
  { bit: 8, name: 'energyPerMinute', type: 'u8', na: 0xff },
  { bit: 9, name: 'heartRate', type: 'u8' },
  { bit: 10, name: 'metabolicEquivalent', type: 'u8', div: 10 },
  { bit: 11, name: 'elapsedTime', type: 'u16' },
  { bit: 12, name: 'remainingTime', type: 'u16' },
]);

/** Read up to `count` little-endian bytes at `offset` as an unsigned integer (short input: fewer). */
function readPartialUint(dv, count, offset = 0) {
  let v = 0;
  for (let i = 0; i < count && offset + i < dv.byteLength; i++) v += dv.getUint8(offset + i) * 2 ** (8 * i);
  return v;
}

/** Shared decoder for the flag-driven FTMS data records (Indoor Bike Data, Cross Trainer Data). */
function parseFlaggedRecord(input, flagBytes, layout, resistanceBit) {
  const dv = toDataView(input);
  const len = dv.byteLength;
  const flags = readPartialUint(dv, flagBytes);
  const out = { flags, moreData: (flags & 1) === 1, fields: {}, trailingBytes: 0, truncated: false };
  if (len < flagBytes) {
    out.truncated = true;
    return out;
  }
  const present = layout.filter((f) => ((flags >>> f.bit) & 1) === (f.inverted ? 0 : 1));
  const hasResistance = resistanceBit !== null && ((flags >>> resistanceBit) & 1) === 1;
  let expected = flagBytes;
  for (const f of present) expected += f.type === RES ? 2 : f.type === PACE ? 1 : TYPE_SIZE[f.type];
  const resistanceBytes = hasResistance && len === expected - 1 ? 1 : 2;
  if (resistanceBytes === 1) expected -= 1;
  const paces = present.filter((f) => f.type === PACE).length; // note 8: one byte each, or two
  const paceBytes = paces && len === expected + paces ? 2 : 1;
  if (paceBytes === 2) expected += paces;

  const r = new ByteReader(dv, flagBytes);
  for (const f of present) {
    let type = f.type;
    if (type === RES) type = resistanceBytes === 1 ? 'u8' : 's16';
    else if (type === PACE) type = paceBytes === 2 ? 'u16' : 'u8';
    if (!r.has(TYPE_SIZE[type])) break;
    const raw = r.read(type);
    if (f.na !== undefined && raw === f.na) continue;
    out.fields[f.name] = f.div ? raw / f.div : raw;
  }
  out.truncated = len < expected;
  out.trailingBytes = len > expected ? len - expected : 0;
  if (hasResistance) out.resistanceBytes = resistanceBytes;
  if (paces) out.paceBytes = paceBytes;
  return out;
}

/**
 * Parse an Indoor Bike Data (0x2AD2) notification.
 * `fields` holds only fields that are present and available, scaled to canonical units:
 * instantaneousSpeed/averageSpeed km/h, instantaneousCadence/averageCadence rpm, totalDistance m,
 * resistanceLevel (unscaled level), instantaneousPower/averagePower W, totalEnergy kcal,
 * energyPerHour kcal/h, energyPerMinute kcal/min, heartRate bpm (0 kept: "no grip contact"),
 * metabolicEquivalent MET, elapsedTime/remainingTime s.
 * `moreData` true = this notification is not the last one of its record (Instantaneous Speed is
 * then absent; the last notification of a split record has moreData false and carries the speed).
 * Undeclared trailing bytes (TEB1: 13 bytes for 11 declared) are ignored and counted.
 * @param {DataView|ArrayBuffer|ArrayBufferView|number[]} dataView
 * @returns {{ flags: number, moreData: boolean, fields: Object<string, number>,
 *   trailingBytes: number, truncated: boolean, resistanceBytes?: 1|2 }}
 *   trailingBytes = count of undeclared bytes after the last declared field;
 *   resistanceBytes = width used for Resistance Level, present only when that flag is set.
 */
export function parseIndoorBikeData(dataView) {
  return parseFlaggedRecord(dataView, 2, IBD_LAYOUT, 5);
}

/**
 * Parse a Cross Trainer Data (0x2ACE) notification (24-bit flags). Fallback only: the Toputure TEB5
 * notifies 0x2ACE and 0x2AD2 alternately with the same data, so ignore 0x2ACE whenever 0x2AD2 exists.
 * Same output style as parseIndoorBikeData; its own fields are stepsPerMinute, averageStepRate,
 * strideCount, positiveElevationGain, negativeElevationGain (m), inclination (%), rampAngle (deg).
 * @param {DataView|ArrayBuffer|ArrayBufferView|number[]} dataView
 * @returns {{ flags: number, moreData: boolean, fields: Object<string, number>,
 *   trailingBytes: number, truncated: boolean, resistanceBytes?: 1|2 }}
 */
export function parseCrossTrainerData(dataView) {
  return parseFlaggedRecord(dataView, 3, CTD_LAYOUT, 7);
}

/**
 * Convert a parsed Indoor Bike Data (or Cross Trainer Data) record into partial Reading fields
 * { speed, cadence, distance, resistance, power, energy, heartRate, elapsed, met }; a field is present
 * only if the frame carried a usable value. Rules: speed = Instantaneous Speed only (no fallback to
 * Average Speed: on a split record that would alternate two different quantities); cadence falls
 * back to cross-trainer steps/min (QZ; the TEB5's 2ACE step rate equals its 2AD2 cadence);
 * heartRate 0 (no grip contact) and met 0 are omitted; power < 0 or 0x7FFF (the FTMS N/A value of
 * other machines) is omitted. Values are passed through otherwise: the bike's resistance may be
 * constant garbage (358 on a TEB1) and its power a cadence-only estimate; bike.js judges that.
 * @param {ReturnType<typeof parseIndoorBikeData>} parsed
 * @returns {{ speed?: number, cadence?: number, distance?: number, resistance?: number,
 *   power?: number, energy?: number, heartRate?: number, elapsed?: number, met?: number }}
 */
export function indoorBikeDataToReading(parsed) {
  const f = (parsed && parsed.fields) || {};
  const out = {};
  if (isNum(f.instantaneousSpeed)) out.speed = f.instantaneousSpeed;
  if (isNum(f.instantaneousCadence)) out.cadence = f.instantaneousCadence;
  else if (isNum(f.stepsPerMinute)) out.cadence = f.stepsPerMinute;
  if (isNum(f.totalDistance)) out.distance = f.totalDistance;
  if (isNum(f.resistanceLevel)) out.resistance = f.resistanceLevel;
  if (isNum(f.instantaneousPower) && f.instantaneousPower >= 0 && f.instantaneousPower !== 0x7fff) {
    out.power = f.instantaneousPower;
  }
  if (isNum(f.totalEnergy)) out.energy = f.totalEnergy;
  if (isNum(f.heartRate) && f.heartRate > 0) out.heartRate = f.heartRate;
  if (isNum(f.elapsedTime)) out.elapsed = f.elapsedTime;
  if (isNum(f.metabolicEquivalent) && f.metabolicEquivalent > 0) out.met = f.metabolicEquivalent;
  return out;
}

/** Alias of indoorBikeDataToReading for parseCrossTrainerData output (readability). */
export const crossTrainerDataToReading = indoorBikeDataToReading;

/**
 * Stage 5: parse a Treadmill Data (0x2ACD) notification (16-bit flags). Fields in canonical units:
 * instantaneousSpeed / averageSpeed km/h, totalDistance m, inclination %, rampAngle deg,
 * positive / negativeElevationGain m, instantaneousPace / averagePace raw (note 8, unused), totalEnergy kcal,
 * energyPerHour, energyPerMinute, heartRate bpm, metabolicEquivalent, elapsedTime / remainingTime s,
 * forceOnBelt N, powerOutput W. Same output style as parseIndoorBikeData, plus `paceBytes` when a pace is present.
 * @param {DataView|ArrayBuffer|ArrayBufferView|number[]} dataView
 * @returns {{ flags: number, moreData: boolean, fields: Object<string, number>,
 *   trailingBytes: number, truncated: boolean, paceBytes?: 1|2 }}
 */
export function parseTreadmillData(dataView) {
  return parseFlaggedRecord(dataView, 2, TREADMILL_LAYOUT, null);
}

/**
 * Stage 5: parse a Rower Data (0x2AD1) notification (16-bit flags; bit 0 = More Data: 0 means Stroke Rate and
 * Stroke Count are present). Fields: strokeRate / averageStrokeRate strokes per minute, strokeCount, totalDistance m,
 * instantaneousPace / averagePace s per 500 m, instantaneousPower / averagePower W, resistanceLevel (note 9),
 * totalEnergy kcal, energyPerHour, energyPerMinute, heartRate bpm, metabolicEquivalent, elapsedTime / remainingTime s.
 * @param {DataView|ArrayBuffer|ArrayBufferView|number[]} dataView
 * @returns {{ flags: number, moreData: boolean, fields: Object<string, number>,
 *   trailingBytes: number, truncated: boolean, resistanceBytes?: 1|2 }}
 */
export function parseRowerData(dataView) {
  return parseFlaggedRecord(dataView, 2, ROWER_LAYOUT, 7);
}

const usable = (v) => isNum(v);
const positive = (v) => isNum(v) && v > 0;
const watts = (v) => isNum(v) && v >= 0 && v !== 0x7fff;

/**
 * Stage 5: a parsed Treadmill Data record as partial Reading fields { speed, distance, incline, energy, heartRate,
 * elapsed, met, power }: speed is Instantaneous Speed only; incline the Inclination (absent when not available);
 * power the Power Output when ≥ 0; heartRate and met 0 are omitted.
 * @param {ReturnType<typeof parseTreadmillData>} parsed
 * @returns {{ speed?: number, distance?: number, incline?: number, energy?: number, heartRate?: number,
 *   elapsed?: number, met?: number, power?: number }}
 */
export function treadmillDataToReading(parsed) {
  const f = (parsed && parsed.fields) || {};
  const out = {};
  if (usable(f.instantaneousSpeed)) out.speed = f.instantaneousSpeed;
  if (usable(f.totalDistance)) out.distance = f.totalDistance;
  if (usable(f.inclination)) out.incline = f.inclination;
  if (usable(f.totalEnergy)) out.energy = f.totalEnergy;
  if (positive(f.heartRate)) out.heartRate = f.heartRate;
  if (usable(f.elapsedTime)) out.elapsed = f.elapsedTime;
  if (positive(f.metabolicEquivalent)) out.met = f.metabolicEquivalent;
  if (watts(f.powerOutput)) out.power = f.powerOutput;
  return out;
}

/**
 * Stage 5: a parsed Rower Data record as partial Reading fields { cadence (strokes per minute), strokes (the stroke
 * count), distance, pace500 (s per 500 m, > 0 only), power, resistance, energy, heartRate, elapsed, met }.
 * @param {ReturnType<typeof parseRowerData>} parsed
 * @returns {{ cadence?: number, strokes?: number, distance?: number, pace500?: number, power?: number,
 *   resistance?: number, energy?: number, heartRate?: number, elapsed?: number, met?: number }}
 */
export function rowerDataToReading(parsed) {
  const f = (parsed && parsed.fields) || {};
  const out = {};
  if (usable(f.strokeRate)) out.cadence = f.strokeRate;
  if (usable(f.strokeCount)) out.strokes = f.strokeCount;
  if (usable(f.totalDistance)) out.distance = f.totalDistance;
  if (positive(f.instantaneousPace) && f.instantaneousPace < 0xffff) out.pace500 = f.instantaneousPace;
  if (watts(f.instantaneousPower)) out.power = f.instantaneousPower;
  if (usable(f.resistanceLevel)) out.resistance = f.resistanceLevel;
  if (usable(f.totalEnergy)) out.energy = f.totalEnergy;
  if (positive(f.heartRate)) out.heartRate = f.heartRate;
  if (usable(f.elapsedTime)) out.elapsed = f.elapsedTime;
  if (positive(f.metabolicEquivalent)) out.met = f.metabolicEquivalent;
  return out;
}

const FITNESS_FEATURE_NAMES = Object.freeze([
  'averageSpeed', 'cadence', 'totalDistance', 'inclination', 'elevationGain', 'pace', 'stepCount',
  'resistanceLevel', 'strideCount', 'expendedEnergy', 'heartRate', 'metabolicEquivalent',
  'elapsedTime', 'remainingTime', 'powerMeasurement', 'forceOnBeltAndPowerOutput', 'userDataRetention',
]);

const TARGET_SETTING_NAMES = Object.freeze([
  'speed', 'inclination', 'resistance', 'power', 'heartRate', 'expendedEnergy', 'stepNumber',
  'strideNumber', 'distance', 'trainingTime', 'timeInTwoHrZones', 'timeInThreeHrZones',
  'timeInFiveHrZones', 'indoorBikeSimulation', 'wheelCircumference', 'spinDown', 'cadence',
]);

function bitsToNames(value, names) {
  const out = {};
  names.forEach((name, bit) => { out[name] = ((value >>> bit) & 1) === 1; });
  return out;
}

/**
 * Parse Fitness Machine Feature (0x2ACC): uint32 machine features + uint32 target-setting features.
 * fitness bits 0-16: averageSpeed, cadence, totalDistance, inclination, elevationGain, pace,
 *   stepCount, resistanceLevel (7), strideCount, expendedEnergy (9), heartRate (10),
 *   metabolicEquivalent, elapsedTime (12), remainingTime, powerMeasurement (14),
 *   forceOnBeltAndPowerOutput, userDataRetention.
 * target bits 0-16: speed, inclination, resistance (2), power (3), heartRate, expendedEnergy,
 *   stepNumber, strideNumber, distance, trainingTime, timeInTwoHrZones, timeInThreeHrZones,
 *   timeInFiveHrZones, indoorBikeSimulation (13), wheelCircumference (14), spinDown (15), cadence (16).
 * RFU bits are ignored (kept in `raw`). Budget bikes set these optimistically: treat them as hints.
 * @param {DataView|ArrayBuffer|ArrayBufferView|number[]} dataView
 * @returns {{ fitness: Object<string, boolean>, target: Object<string, boolean>,
 *   raw: [number, number], truncated: boolean }}
 */
export function parseFeatures(dataView) {
  const dv = toDataView(dataView);
  const fitnessRaw = readPartialUint(dv, 4);
  const targetRaw = readPartialUint(dv, 4, 4);
  return {
    fitness: bitsToNames(fitnessRaw, FITNESS_FEATURE_NAMES),
    target: bitsToNames(targetRaw, TARGET_SETTING_NAMES),
    raw: [fitnessRaw, targetRaw],
    truncated: dv.byteLength < 8,
  };
}

const RANGE_FORMATS = Object.freeze({
  speed: { types: ['u16', 'u16', 'u16'], div: 100 }, // km/h, 0.01
  inclination: { types: ['s16', 's16', 'u16'], div: 10 }, // %, 0.1
  resistance: { types: ['s16', 's16', 'u16'], div: 10 }, // 6-byte 2017-XML form (note 3)
  power: { types: ['s16', 's16', 'u16'], div: 1 }, // W
  hr: { types: ['u8', 'u8', 'u8'], div: 1 }, // bpm
});
const RESISTANCE_GSS_FORMAT = Object.freeze({ types: ['u8', 'u8', 'u8'], div: 1 }); // 3-byte form

/**
 * Parse a Supported ... Range characteristic (0x2AD4 speed, 0x2AD5 inclination, 0x2AD6 resistance,
 * 0x2AD7 hr, 0x2AD8 power) into canonical units. Resistance picks its layout by length (note 3):
 * >= 6 bytes => sint16/sint16/uint16 x0.1 (TEB5 0a 00 40 01 0a 00 => 1..32 step 1), exactly 3
 * bytes => uint8 x3 whole levels, 4-5 bytes => null (ambiguous). Trailing bytes are ignored.
 * Returns null for an unknown kind, a too-short value or min > max (Sport02 modules return junk
 * here). A zero increment becomes the field's resolution so a UI stepper can never loop forever.
 * @param {DataView|ArrayBuffer|ArrayBufferView|number[]} dataView
 * @param {'speed'|'inclination'|'resistance'|'power'|'hr'} kind
 * @returns {{ min: number, max: number, step: number, raw: number[] } | null}
 */
export function parseSupportedRange(dataView, kind) {
  const dv = toDataView(dataView);
  if (!Object.prototype.hasOwnProperty.call(RANGE_FORMATS, kind)) return null;
  let format = RANGE_FORMATS[kind];
  if (kind === 'resistance' && dv.byteLength < 6) {
    if (dv.byteLength !== 3) return null; // 4-5 bytes: neither layout (note 3)
    format = RESISTANCE_GSS_FORMAT;
  }
  const size = format.types.reduce((sum, t) => sum + TYPE_SIZE[t], 0);
  if (dv.byteLength < size) return null;
  const r = new ByteReader(dv);
  const raw = format.types.map((t) => r.read(t));
  const [min, max, step] = raw.map((v) => v / format.div);
  if (min > max) return null;
  return { min, max, step: step > 0 ? step : 1 / format.div, raw };
}

/** Fitness Machine Control Point op codes (FTMS v1.0.1 Table 4.15). */
export const OP_CODES = Object.freeze({
  REQUEST_CONTROL: 0x00,
  RESET: 0x01,
  SET_TARGET_SPEED: 0x02,
  SET_TARGET_INCLINATION: 0x03,
  SET_TARGET_RESISTANCE: 0x04,
  SET_TARGET_POWER: 0x05,
  SET_TARGET_HEART_RATE: 0x06,
  START_OR_RESUME: 0x07,
  STOP_OR_PAUSE: 0x08,
  SET_INDOOR_BIKE_SIMULATION: 0x11,
  SET_WHEEL_CIRCUMFERENCE: 0x12,
  SPIN_DOWN_CONTROL: 0x13,
  SET_TARGETED_CADENCE: 0x14,
  RESPONSE: 0x80,
});

/** Control Point result codes (FTMS v1.0.1 Table 4.24). */
export const RESULT_NAMES = Object.freeze({
  0x01: 'success',
  0x02: 'opCodeNotSupported',
  0x03: 'invalidParameter',
  0x04: 'operationFailed',
  0x05: 'controlNotPermitted',
});

/** Fitness Machine Status op codes (FTMS v1.0.1 Table 4.26). */
export const STATUS_NAMES = Object.freeze({
  0x01: 'reset',
  0x02: 'stoppedOrPausedByUser',
  0x03: 'stoppedBySafetyKey',
  0x04: 'startedOrResumedByUser',
  0x05: 'targetSpeedChanged',
  0x06: 'targetInclineChanged',
  0x07: 'targetResistanceLevelChanged',
  0x08: 'targetPowerChanged',
  0x09: 'targetHeartRateChanged',
  0x0a: 'targetedExpendedEnergyChanged',
  0x0b: 'targetedNumberOfStepsChanged',
  0x0c: 'targetedNumberOfStridesChanged',
  0x0d: 'targetedDistanceChanged',
  0x0e: 'targetedTrainingTimeChanged',
  0x0f: 'targetedTimeInTwoHrZonesChanged',
  0x10: 'targetedTimeInThreeHrZonesChanged',
  0x11: 'targetedTimeInFiveHrZonesChanged',
  0x12: 'indoorBikeSimulationParametersChanged',
  0x13: 'wheelCircumferenceChanged',
  0x14: 'spinDownStatus',
  0x15: 'targetedCadenceChanged',
  0xff: 'controlPermissionLost',
});

/** Training Status values (FTMS v1.0.1 §4.10); 0x10-0xFF are RFU ('unknown'). */
export const TRAINING_STATUS_NAMES = Object.freeze({
  0x00: 'other',
  0x01: 'idle',
  0x02: 'warmingUp',
  0x03: 'lowIntensityInterval',
  0x04: 'highIntensityInterval',
  0x05: 'recoveryInterval',
  0x06: 'isometric',
  0x07: 'heartRateControl',
  0x08: 'fitnessTest',
  0x09: 'speedOutsideControlRegionLow',
  0x0a: 'speedOutsideControlRegionHigh',
  0x0b: 'coolDown',
  0x0c: 'wattControl',
  0x0d: 'manualMode',
  0x0e: 'preWorkout',
  0x0f: 'postWorkout',
});

const STOP_PAUSE_NAMES = Object.freeze({ 0x01: 'stop', 0x02: 'pause' });
const SPIN_DOWN_NAMES = Object.freeze({ 0x01: 'requested', 0x02: 'success', 0x03: 'error', 0x04: 'stopPedaling' });

/** Single-value Machine Status parameters: op code -> [param name, type, divisor]. */
const STATUS_SCALAR_PARAMS = Object.freeze({
  0x05: ['targetSpeed', 'u16', 100], // km/h
  0x06: ['targetInclination', 's16', 10], // %
  0x08: ['targetPower', 's16', 1], // W
  0x09: ['targetHeartRate', 'u8', 1], // bpm
  0x0a: ['targetedExpendedEnergy', 'u16', 1], // kcal
  0x0b: ['targetedSteps', 'u16', 1],
  0x0c: ['targetedStrides', 'u16', 1],
  0x0d: ['targetedDistance', 'u24', 1], // m
  0x0e: ['targetedTrainingTime', 'u16', 1], // s
  0x13: ['wheelCircumference', 'u16', 10], // mm
  0x15: ['targetedCadence', 'u16', 2], // rpm
});

const ZONE_COUNTS = Object.freeze({ 0x0f: 2, 0x10: 3, 0x11: 5 });

/** Read Indoor Bike Simulation parameters (CP 0x11 / status 0x12 layout) into `out`. */
function readSimulation(r, out) {
  if (!r.has(6)) return false;
  out.windSpeed = r.s16() / 1000; // m/s
  out.grade = r.s16() / 100; // %
  out.crr = r.u8() / 10000;
  out.cw = r.u8() / 100; // kg/m (v1.0) / unitless (v1.0.1)
  return true;
}

/**
 * Parse a Fitness Machine Status (0x2ADA) notification into { code, name, ...params }.
 * Params by op: 0x02 control 'stop'|'pause'|'unknown'; 0x05 targetSpeed km/h; 0x06
 * targetInclination %; 0x07 targetResistance level (note 5); 0x08 targetPower W; 0x09
 * targetHeartRate; 0x0A targetedExpendedEnergy kcal; 0x0B targetedSteps; 0x0C targetedStrides;
 * 0x0D targetedDistance m; 0x0E targetedTrainingTime s; 0x0F/0x10/0x11 targetedTimeInZones s[];
 * 0x12 windSpeed m/s, grade %, crr, cw; 0x13 wheelCircumference mm; 0x14 spinDown
 * 'requested'|'success'|'error'|'stopPedaling'|'unknown'; 0x15 targetedCadence rpm.
 * 0xFF = controlPermissionLost (request control again). Unknown/RFU op codes => name 'unknown'.
 * A missing parameter sets truncated: true; extra bytes are ignored.
 * @param {DataView|ArrayBuffer|ArrayBufferView|number[]} dataView
 * @returns {{ code: number|null, name: string, truncated?: boolean, [param: string]: any }}
 */
export function parseMachineStatus(dataView) {
  const dv = toDataView(dataView);
  if (dv.byteLength < 1) return { code: null, name: 'unknown', truncated: true };
  const r = new ByteReader(dv);
  const code = r.u8();
  const out = { code, name: STATUS_NAMES[code] || 'unknown' };
  let ok = true;
  if (code === 0x02 || code === 0x14) {
    const names = code === 0x02 ? STOP_PAUSE_NAMES : SPIN_DOWN_NAMES;
    const key = code === 0x02 ? 'control' : 'spinDown';
    if (r.has(1)) out[key] = names[r.u8()] || 'unknown';
    else ok = false;
  } else if (code === 0x07) {
    // v1.0: uint8 x0.1 (2 bytes in total); v1.0.1: sint16 x0.1 (3 bytes) - note 5
    if (r.has(2)) out.targetResistance = r.s16() / 10;
    else if (r.has(1)) out.targetResistance = r.u8() / 10;
    else ok = false;
  } else if (STATUS_SCALAR_PARAMS[code]) {
    const [key, type, div] = STATUS_SCALAR_PARAMS[code];
    if (r.has(TYPE_SIZE[type])) out[key] = r.read(type) / div;
    else ok = false;
  } else if (ZONE_COUNTS[code]) {
    const times = [];
    while (times.length < ZONE_COUNTS[code] && r.has(2)) times.push(r.u16());
    out.targetedTimeInZones = times;
    ok = times.length === ZONE_COUNTS[code];
  } else if (code === 0x12) {
    ok = readSimulation(r, out);
  }
  if (!ok) out.truncated = true;
  return out;
}

/**
 * Parse Training Status (0x2AD3): flags uint8 | status uint8 | [utf8 string when flag bit 0].
 * `text` is present only when the flag is set AND a non-empty string follows (the TEB5 sends
 * "01 0d": string flag set, no string). Trailing NULs are stripped.
 * @param {DataView|ArrayBuffer|ArrayBufferView|number[]} dataView
 * @returns {{ status: number|null, name: string, text?: string, truncated?: boolean }}
 */
export function parseTrainingStatus(dataView) {
  const dv = toDataView(dataView);
  if (dv.byteLength < 2) return { status: null, name: 'unknown', truncated: true };
  const flags = dv.getUint8(0);
  const status = dv.getUint8(1);
  const out = { status, name: TRAINING_STATUS_NAMES[status] || 'unknown' };
  if ((flags & 0x01) && dv.byteLength > 2) {
    const text = decodeUtf8(new Uint8Array(dv.buffer, dv.byteOffset + 2, dv.byteLength - 2));
    if (text) out.text = text;
  }
  return out;
}

function decodeUtf8(bytes) {
  let text;
  if (typeof TextDecoder === 'function') text = new TextDecoder('utf-8').decode(bytes);
  else text = Array.from(bytes, (b) => String.fromCharCode(b)).join('');
  return text.replace(/\0+$/, '').trim();
}

/**
 * Parse a Control Point response indication: 80 <requestOpCode> <resultCode> [parameter].
 * ok is true only for result 0x01. A value not starting with 0x80 gives resultName 'invalid'; a
 * missing result code gives 'truncated'; RFU result codes give 'unknown'. Spin Down (0x13) success
 * carries targetSpeedLow / targetSpeedHigh (km/h); any other parameter bytes go to `parameter`.
 * @param {DataView|ArrayBuffer|ArrayBufferView|number[]} dataView
 * @returns {{ requestOpCode: number|null, resultCode: number|null, resultName: string, ok: boolean,
 *   parameter?: number[], targetSpeedLow?: number, targetSpeedHigh?: number }}
 */
export function parseControlPointResponse(dataView) {
  const dv = toDataView(dataView);
  const len = dv.byteLength;
  if (len < 1 || dv.getUint8(0) !== OP_CODES.RESPONSE) {
    return { requestOpCode: null, resultCode: null, resultName: 'invalid', ok: false };
  }
  const requestOpCode = len >= 2 ? dv.getUint8(1) : null;
  const resultCode = len >= 3 ? dv.getUint8(2) : null;
  const out = {
    requestOpCode,
    resultCode,
    resultName: resultCode === null ? 'truncated' : RESULT_NAMES[resultCode] || 'unknown',
    ok: resultCode === 0x01,
  };
  if (len > 3) {
    out.parameter = Array.from(new Uint8Array(dv.buffer, dv.byteOffset + 3, len - 3));
    if (out.ok && requestOpCode === OP_CODES.SPIN_DOWN_CONTROL && len >= 7) {
      out.targetSpeedLow = dv.getUint16(3, true) / 100;
      out.targetSpeedHigh = dv.getUint16(5, true) / 100;
    }
  }
  return out;
}

/** Round to an integer clamped into [min, max]; non-numbers become 0 (inside every range used). */
function toInt(value, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function u16le(v) {
  return [v & 0xff, (v >>> 8) & 0xff];
}

/**
 * Control Point command encoders; each returns a fresh Uint8Array to write WITH response after
 * enabling indications and after a successful requestControl(). Out-of-range arguments are clamped
 * and non-numbers become 0 (an encoder never throws).
 */
export const cmd = Object.freeze({
  /** 00: Request Control (needed before every other op, Reset and Start included). */
  requestControl: () => Uint8Array.of(0x00),
  /** 01: Reset (zeroes time fields, sets Training Status idle, revokes control). */
  reset: () => Uint8Array.of(0x01),
  /** 02 (stage 5): Set Target Speed, uint16 km/h x100 (a treadmill's belt). @param {number} kmh */
  setTargetSpeed: (kmh) => Uint8Array.of(0x02, ...u16le(toInt(kmh * 100, 0, 65535))),
  /** 03 (stage 5): Set Target Inclination, sint16 % x10. @param {number} percent */
  setTargetInclination: (percent) => Uint8Array.of(0x03, ...u16le(toInt(percent * 10, -32768, 32767))),
  /**
   * 04: Set Target Resistance Level (note 4).
   * 'uint8x10' (spec, default): uint8 level x10, max 25.5; 'int16x10': sint16 level x10;
   * 'uint8': raw uint8 level (QZ). An unknown encoding falls back to 'uint8x10'.
   * @param {number} level
   * @param {{ encoding?: 'uint8x10'|'int16x10'|'uint8' }|null} [opts] null/undefined = defaults
   */
  setTargetResistance(level, opts) {
    const encoding = opts ? opts.encoding : undefined; // `= {}` defaults would throw on null
    if (encoding === 'int16x10') return Uint8Array.of(0x04, ...u16le(toInt(level * 10, -32768, 32767)));
    if (encoding === 'uint8') return Uint8Array.of(0x04, toInt(level, 0, 255));
    return Uint8Array.of(0x04, toInt(level * 10, 0, 255));
  },
  /** 05: Set Target Power, sint16 W (ERG). @param {number} watts */
  setTargetPower: (watts) => Uint8Array.of(0x05, ...u16le(toInt(watts, -32768, 32767))),
  /** 07: Start or Resume. */
  startOrResume: () => Uint8Array.of(0x07),
  /** 08 01: Stop (time fields freeze; Reset zeroes them). */
  stop: () => Uint8Array.of(0x08, 0x01),
  /** 08 02: Pause. */
  pause: () => Uint8Array.of(0x08, 0x02),
  /**
   * 11: Set Indoor Bike Simulation Parameters: wind sint16 x0.001 m/s, grade sint16 x0.01 %,
   * crr uint8 x0.0001, cw uint8 x0.01 kg/m. Example: { grade: 5 } => 11 00 00 f4 01 28 33.
   * @param {{ windSpeed?: number, grade?: number, crr?: number, cw?: number }|null} [params]
   */
  setIndoorBikeSimulation(params) {
    const { windSpeed = 0, grade = 0, crr = 0.004, cw = 0.51 } = params || {};
    return Uint8Array.of(
      0x11,
      ...u16le(toInt(windSpeed * 1000, -32768, 32767)),
      ...u16le(toInt(grade * 100, -32768, 32767)),
      toInt(crr * 10000, 0, 255),
      toInt(cw * 100, 0, 255),
    );
  },
  /** 12: Set Wheel Circumference, uint16 x0.1 mm. @param {number} mm */
  setWheelCircumference: (mm) => Uint8Array.of(0x12, ...u16le(toInt(mm * 10, 0, 65535))),
});

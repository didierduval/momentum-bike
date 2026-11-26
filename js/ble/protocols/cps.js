// Cycling Power Service (0x1818) Cycling Power Measurement (0x2A63) parser and crank cadence
// calculator (pure; the caller passes the clock). Layout (CPS v1.1, GSS): flags u16 | power s16 W |
// optional fields in flag order. Wheel event time is 1/2048 s (32 s rollover); crank event time is
// 1/1024 s (64 s rollover). No More Data flag: every notification is parsed on its own.

import { toDataView, ByteReader, isNum } from './bytes.js';
import { RevolutionRateTracker } from './csc.js';

const MAX_CADENCE_RPM = 250;

/**
 * Parse a Cycling Power Measurement notification. Optional output fields, present only when their
 * flag is set and the bytes fit (reading stops at the first one that does not fit => truncated):
 * pedalBalance % (+ pedalBalanceReference 'left'|'unknown'), accumulatedTorque N·m
 * (+ accumulatedTorqueSource 'wheel'|'crank'), wheelRevs + wheelEventTime (1/2048 s),
 * crankRevs + crankEventTime (1/1024 s), maxForce/minForce N, maxTorque/minTorque N·m,
 * maxAngle/minAngle deg, topDeadSpotAngle/bottomDeadSpotAngle deg, accumulatedEnergy kJ,
 * offsetCompensationIndicator true. `power` is absent only when the frame is shorter than 4 bytes.
 * @param {DataView|ArrayBuffer|ArrayBufferView|number[]} dataView
 * @returns {{ flags?: number, power?: number, truncated?: boolean, [field: string]: any }}
 */
export function parseCyclingPowerMeasurement(dataView) {
  const r = new ByteReader(toDataView(dataView));
  if (!r.has(2)) return { truncated: true };
  const flags = r.u16();
  const out = { flags };
  if (!r.has(2)) return { ...out, truncated: true };
  out.power = r.s16();
  const truncated = () => ({ ...out, truncated: true });

  if (flags & 0x0001) {
    if (!r.has(1)) return truncated();
    out.pedalBalance = r.u8() / 2;
    out.pedalBalanceReference = flags & 0x0002 ? 'left' : 'unknown';
  }
  if (flags & 0x0004) {
    if (!r.has(2)) return truncated();
    out.accumulatedTorque = r.u16() / 32;
    out.accumulatedTorqueSource = flags & 0x0008 ? 'crank' : 'wheel';
  }
  if (flags & 0x0010) {
    if (!r.has(6)) return truncated();
    out.wheelRevs = r.u32();
    out.wheelEventTime = r.u16();
  }
  if (flags & 0x0020) {
    if (!r.has(4)) return truncated();
    out.crankRevs = r.u16();
    out.crankEventTime = r.u16();
  }
  if (flags & 0x0040) {
    if (!r.has(4)) return truncated();
    out.maxForce = r.s16();
    out.minForce = r.s16();
  }
  if (flags & 0x0080) {
    if (!r.has(4)) return truncated();
    out.maxTorque = r.s16() / 32;
    out.minTorque = r.s16() / 32;
  }
  if (flags & 0x0100) {
    if (!r.has(3)) return truncated();
    const angles = r.u24(); // Maximum Angle = low 12 bits, Minimum Angle = high 12 bits
    out.maxAngle = angles & 0xfff;
    out.minAngle = (angles >>> 12) & 0xfff;
  }
  if (flags & 0x0200) {
    if (!r.has(2)) return truncated();
    out.topDeadSpotAngle = r.u16();
  }
  if (flags & 0x0400) {
    if (!r.has(2)) return truncated();
    out.bottomDeadSpotAngle = r.u16();
  }
  if (flags & 0x0800) {
    if (!r.has(2)) return truncated();
    out.accumulatedEnergy = r.u16();
  }
  if (flags & 0x1000) out.offsetCompensationIndicator = true;
  return out;
}

/**
 * Crank cadence (rpm, 0.1) from CPS (or CSC) crank revolution data: uint16 revs and uint16 event
 * time in 1/1024 s, both rolling over. Repeated event times keep the last cadence; no new crank
 * event for `staleMs` (3 s) => 0, for as long as the stop lasts; a first sample, or a new crank
 * event >= 64 s after the previous one => null (see RevolutionRateTracker).
 */
export class CrankCadenceCalculator {
  #tracker;

  /** @param {{ staleMs?: number }} [opts] */
  constructor({ staleMs = 3000 } = {}) {
    this.#tracker = new RevolutionRateTracker({ revBits: 16, timeHz: 1024, staleMs, maxRate: MAX_CADENCE_RPM / 60 });
  }

  /**
   * @param {number} crankRevs cumulative crank revolutions (uint16)
   * @param {number} crankEventTime last crank event time, 1/1024 s (uint16)
   * @param {number} nowMs wall clock of reception (ms)
   * @returns {number|null} cadence in rpm, or null while unknown
   */
  update(crankRevs, crankEventTime, nowMs) {
    const rps = this.#tracker.update(crankRevs, crankEventTime, nowMs);
    return isNum(rps) ? Math.round(rps * 600) / 10 : null;
  }

  /** Resync (after a reconnect). */
  reset() {
    this.#tracker.reset();
  }
}

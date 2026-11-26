// Cycling Speed and Cadence (0x1816) CSC Measurement (0x2A5B) parser and speed/cadence calculators
// (pure; the caller passes the clock). Layout (CSCP v1.0, GSS): flags u8 | [wheel revs u32, last
// wheel event u16] | [crank revs u16, last crank event u16]; both event times in 1/1024 s.
// RevolutionRateTracker turns cumulative counters into a rate and is shared with cps.js.

import { toDataView, ByteReader, isNum } from './bytes.js';

const MAX_CADENCE_RPM = 250; // above this a crank delta is a glitch (research specs.md §3.3)
const MAX_SPEED_KMH = 200; // generous: an indoor "wheel" sensor may sit on a fast flywheel

/**
 * Parse a CSC Measurement notification. Each revs/event-time pair is present only when its flag is
 * set and both values fit; RFU flag bits and extra bytes are ignored.
 * @param {DataView|ArrayBuffer|ArrayBufferView|number[]} dataView
 * @returns {{ wheelRevs?: number, wheelEventTime?: number, crankRevs?: number,
 *   crankEventTime?: number, flags?: number, truncated?: boolean }} event times in 1/1024 s
 */
export function parseCscMeasurement(dataView) {
  const r = new ByteReader(toDataView(dataView));
  if (!r.has(1)) return { truncated: true };
  const flags = r.u8();
  const out = { flags };
  if (flags & 0x01) {
    if (!r.has(6)) return { ...out, truncated: true };
    out.wheelRevs = r.u32();
    out.wheelEventTime = r.u16();
  }
  if (flags & 0x02) {
    if (!r.has(4)) return { ...out, truncated: true };
    out.crankRevs = r.u16();
    out.crankEventTime = r.u16();
  }
  return out;
}

/**
 * Revolutions per second from a cumulative revolution counter plus a 16-bit "last event time".
 * - Rollovers: event time is uint16 (64 s at 1/1024 s, 32 s at 1/2048 s); revs are uint16 (crank,
 *   wraps) or uint32 (wheel, may decrement, which resyncs). Deltas use modulo arithmetic (& 0xFFFF;
 *   Nordic's "65535 + new - old" is off by one tick).
 * - First sample, or a NEW event time arriving >= one event-time rollover after the previous event
 *   (several wraps are ambiguous), only stores the sample and yields null (unknown).
 * - Same event time again (no new revolution): keep the last rate; after `staleMs` without a new
 *   event the rate becomes 0 and stays 0 however long the stop lasts (an unchanged event time is
 *   not ambiguous, so it never resyncs to null). A new event time with no new revolution also
 *   means 0.
 * - A rate above `maxRate` (counter glitch) is dropped: the sample is stored, the last rate kept.
 * update() is only called when a notification arrives; if a sensor stops notifying altogether the
 * rate is not refreshed, so consumers still apply their own staleness rule.
 */
export class RevolutionRateTracker {
  #revBits;
  #timeHz;
  #staleMs;
  #maxRate;
  #rolloverMs;
  #prev = null; // last accepted event: { revs, time, wall }
  #lastEventWall = 0;
  #value = null;

  /**
   * @param {{ revBits?: 16|32, timeHz?: number, staleMs?: number, maxRate?: number }} [opts]
   *   revBits: counter width; timeHz: event-time ticks per second (1024 or 2048);
   *   staleMs: no-new-event timeout before reporting 0; maxRate: max plausible revolutions/s
   */
  constructor({ revBits = 16, timeHz = 1024, staleMs = 3000, maxRate = Infinity } = {}) {
    this.#revBits = revBits === 32 ? 32 : 16;
    this.#timeHz = timeHz;
    this.#staleMs = staleMs;
    this.#maxRate = maxRate;
    this.#rolloverMs = (65536 / timeHz) * 1000;
  }

  /** Last computed rate in revolutions/s, or null while unknown. */
  get value() {
    return this.#value;
  }

  /**
   * Feed one sample.
   * @param {number} revs cumulative revolutions
   * @param {number} time last event time in ticks (uint16)
   * @param {number} nowMs wall clock of reception (ms)
   * @returns {number|null} revolutions per second, or null while unknown
   */
  update(revs, time, nowMs) {
    if (!isNum(revs) || !isNum(time) || !isNum(nowMs)) return this.#value;
    const prev = this.#prev;
    if (!prev || nowMs < prev.wall) return this.#resync(revs, time, nowMs);
    const dT = (time - prev.time) & 0xffff;
    if (dT === 0) {
      // No new event. Checked before the rollover gap: during a long stop the sensor keeps
      // repeating the same event time, which must stay 0, not flip back to null every 64 s.
      if (nowMs - this.#lastEventWall >= this.#staleMs) this.#value = 0;
      return this.#value;
    }
    if (nowMs - prev.wall >= this.#rolloverMs) return this.#resync(revs, time, nowMs);
    const dRev = this.#revBits === 16 ? (revs - prev.revs) & 0xffff : (revs - prev.revs) | 0;
    this.#prev = { revs, time, wall: nowMs };
    this.#lastEventWall = nowMs;
    if (dRev < 0) return this.#value; // wheel counter went backwards: resynced
    const rate = (dRev * this.#timeHz) / dT;
    if (rate > this.#maxRate) return this.#value; // implausible jump: resynced
    this.#value = rate;
    return rate;
  }

  /** Forget everything (call after a reconnect: counters may restart). */
  reset() {
    this.#prev = null;
    this.#lastEventWall = 0;
    this.#value = null;
  }

  /** Store a sample as the new reference; the rate is unknown (null) after a resync. */
  #resync(revs, time, nowMs) {
    if (this.#prev) this.#value = null;
    this.#prev = { revs, time, wall: nowMs };
    this.#lastEventWall = nowMs;
    return this.#value;
  }
}

/**
 * Speed (km/h, 0.01) and cadence (rpm, 0.1) from successive CSC Measurements.
 * Handles counter and event-time rollovers, repeated events and the 3 s zero-detection timeout
 * (see RevolutionRateTracker). Create a new calculator to change the wheel circumference.
 */
export class CscCalculator {
  #wheel;
  #crank;

  /** @param {{ wheelCircumferenceMm?: number, staleMs?: number }} [opts] */
  constructor({ wheelCircumferenceMm = 2105, staleMs = 3000 } = {}) {
    this.wheelCircumferenceMm = isNum(wheelCircumferenceMm) && wheelCircumferenceMm > 0 ? wheelCircumferenceMm : 2105;
    const maxWheelRps = MAX_SPEED_KMH / 3.6 / (this.wheelCircumferenceMm / 1000);
    this.#wheel = new RevolutionRateTracker({ revBits: 32, timeHz: 1024, staleMs, maxRate: maxWheelRps });
    this.#crank = new RevolutionRateTracker({ revBits: 16, timeHz: 1024, staleMs, maxRate: MAX_CADENCE_RPM / 60 });
  }

  /**
   * Feed one parsed measurement. Only quantities carried by this measurement and already known
   * are returned (the first sample of each pair returns nothing).
   * @param {ReturnType<typeof parseCscMeasurement>} parsed
   * @param {number} nowMs wall clock of reception (ms)
   * @returns {{ speed?: number, cadence?: number }}
   */
  update(parsed, nowMs) {
    const out = {};
    if (!parsed) return out;
    if (isNum(parsed.wheelRevs) && isNum(parsed.wheelEventTime)) {
      const rps = this.#wheel.update(parsed.wheelRevs, parsed.wheelEventTime, nowMs);
      if (rps !== null) out.speed = Math.round(rps * this.wheelCircumferenceMm * 0.36) / 100;
    }
    if (isNum(parsed.crankRevs) && isNum(parsed.crankEventTime)) {
      const rps = this.#crank.update(parsed.crankRevs, parsed.crankEventTime, nowMs);
      if (rps !== null) out.cadence = Math.round(rps * 600) / 10;
    }
    return out;
  }

  /** Resync both counters (after a reconnect). */
  reset() {
    this.#wheel.reset();
    this.#crank.reset();
  }
}

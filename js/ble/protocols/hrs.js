// Heart Rate Service (0x180D) Heart Rate Measurement (0x2A37) parser (pure, no browser APIs).
// Layout (HRS v1.0, GSS): flags u8 | HR u8 or u16 | [Energy Expended u16 kJ] | [RR u16 x N, 1/1024 s].
// Used for chest straps (hrm.js) and for the bike's own 0x180D, which carries the hand-grip pulse on
// Toputure modules whose FTMS HR field stays 0. Extra export: heartRateToReading.

import { toDataView, ByteReader } from './bytes.js';

/**
 * Parse a Heart Rate Measurement notification.
 * contactDetected: null when the sensor does not support contact detection (flag bits 1-2 = 0x),
 * else whether skin contact is detected. heartRate 0 is kept as sent (budget bikes send 0 = no
 * grip contact); it is absent only when the frame is too short. RR intervals are converted to ms
 * (raw x 1000/1024, exact), oldest first; zero intervals and a dangling odd byte are dropped.
 * @param {DataView|ArrayBuffer|ArrayBufferView|number[]} dataView
 * @returns {{ heartRate?: number, contactDetected: boolean|null, energyExpended?: number,
 *   rr: number[], flags?: number, truncated?: boolean }}
 */
export function parseHeartRate(dataView) {
  const r = new ByteReader(toDataView(dataView));
  if (!r.has(1)) return { contactDetected: null, rr: [], truncated: true };
  const flags = r.u8();
  const out = {};
  const hr16 = (flags & 0x01) !== 0;
  if (r.has(hr16 ? 2 : 1)) out.heartRate = hr16 ? r.u16() : r.u8();
  else out.truncated = true;
  out.contactDetected = (flags & 0x04) !== 0 ? (flags & 0x02) !== 0 : null;
  out.rr = [];
  out.flags = flags;
  if (out.truncated) return out;
  if (flags & 0x08) {
    if (!r.has(2)) {
      out.truncated = true;
      return out;
    }
    out.energyExpended = r.u16(); // kJ, cumulative
  }
  if (flags & 0x10) {
    while (r.has(2)) {
      const raw = r.u16();
      if (raw > 0) out.rr.push((raw * 1000) / 1024);
    }
    if (r.remaining > 0) out.truncated = true;
  }
  return out;
}

/**
 * Partial Reading fields from a parsed measurement: { heartRate?, rr? }. heartRate 0 (no contact /
 * no reading) and an empty RR list are omitted; energyExpended (kJ) is not a Reading field.
 * A sensor that supports contact detection and reports NO skin contact (flag bits 2-1 = 10) yields
 * nothing: its HR/RR values are not measurements (research BRIEF §2.6: "store null").
 * @param {ReturnType<typeof parseHeartRate>} parsed
 * @returns {{ heartRate?: number, rr?: number[] }}
 */
export function heartRateToReading(parsed) {
  const out = {};
  if (!parsed || parsed.contactDetected === false) return out;
  if (Number.isFinite(parsed.heartRate) && parsed.heartRate > 0) out.heartRate = parsed.heartRate;
  if (Array.isArray(parsed.rr) && parsed.rr.length) out.rr = parsed.rr.slice();
  return out;
}

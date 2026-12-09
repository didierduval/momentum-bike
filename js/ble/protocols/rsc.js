// Running Speed and Cadence (RSC, service 0x1814) measurement parser (pure, no browser APIs): a running footpod on a
// treadmill without Bluetooth of its own (stage 5 machines, ARCHITECTURE §10 D55). RSC Measurement 0x2A53: flags uint8
// (bit 0 stride length present, bit 1 total distance present, bit 2 running), speed uint16 1/256 m/s, cadence uint8
// per minute, [stride length uint16 cm], [total distance uint32 dm]. Never throws: short input gives truncated: true.

import { toDataView, isNum } from './bytes.js';

/**
 * Parse an RSC Measurement (0x2A53) notification.
 * @param {DataView|ArrayBuffer|ArrayBufferView|number[]} dataView
 * @returns {{ flags: number|null, speed?: number, cadence?: number, running?: boolean, strideLength?: number,
 *   totalDistance?: number, truncated: boolean }} speed km/h, cadence per minute as sent, strideLength m,
 *   totalDistance m
 */
export function parseRscMeasurement(dataView) {
  const dv = toDataView(dataView);
  const len = dv.byteLength;
  if (len < 4) return { flags: len ? dv.getUint8(0) : null, truncated: true };
  const flags = dv.getUint8(0);
  const out = {
    flags,
    speed: Math.round((dv.getUint16(1, true) / 256) * 3.6 * 100) / 100,
    cadence: dv.getUint8(3),
    running: (flags & 0x04) !== 0,
    truncated: false,
  };
  let i = 4;
  if (flags & 0x01) {
    if (len >= i + 2) out.strideLength = dv.getUint16(i, true) / 100;
    else out.truncated = true;
    i += 2;
  }
  if (flags & 0x02) {
    if (len >= i + 4) out.totalDistance = dv.getUint32(i, true) / 10;
    else out.truncated = true;
  }
  return out;
}

/**
 * A parsed RSC Measurement as partial Reading fields { speed, cadence, distance }.
 * @param {ReturnType<typeof parseRscMeasurement>} parsed
 * @returns {{ speed?: number, cadence?: number, distance?: number }}
 */
export function rscToReading(parsed) {
  const out = {};
  if (isNum(parsed?.speed)) out.speed = parsed.speed;
  if (isNum(parsed?.cadence)) out.cadence = parsed.cadence;
  if (isNum(parsed?.totalDistance)) out.distance = parsed.totalDistance;
  return out;
}

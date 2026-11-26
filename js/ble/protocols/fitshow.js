// FitShow proprietary protocol on service 0xFFF0 (FFF1 notify, FFF2 write-without-response): frame
// builder, stream re-assembler and decoder (pure). Fallback/diagnostics only; FTMS stays primary.
// Frame: 02 | CMD | DATA (little-endian) | FCS = XOR of CMD and DATA | 03, with no byte stuffing.
// Sources: official FitShow bike protocol v1.0 (2016), QZ fitplusbike, TEB5 logs (research
// opensource.md §4, confirmed by opensource.verify.md row 9). Extra exports: CMD, CONTROL, QUERY_PARAMS.

import { toBytes, toDataView, ByteReader, TYPE_SIZE } from './bytes.js';

/** First and last byte of every frame. */
export const FRAME_START = 0x02;
export const FRAME_END = 0x03;
const MAX_FRAME = 32; // longest device->app frame we use is 17 bytes (43 02 sport info)

/** Command bytes. */
export const CMD = Object.freeze({ PARAMS: 0x41, STATUS: 0x42, DATA: 0x43, CONTROL: 0x44, MODEL: 0x50 });

/** XOR of arr[from] .. arr[to - 1]. */
function xorRange(arr, from, to) {
  let x = 0;
  for (let i = from; i < to; i++) x ^= arr[i];
  return x;
}

/** True when arr[0..n-1] is a well-formed frame with a correct checksum. */
function isValidFrame(arr, n) {
  return n >= 4 && arr.length >= n && arr[0] === FRAME_START && arr[n - 1] === FRAME_END
    && xorRange(arr, 1, n - 2) === arr[n - 2];
}

/**
 * Build a frame: 02, cmd, payload..., XOR(cmd, payload), 03. A sub-command is the first payload byte.
 * @param {number} cmd
 * @param {ArrayLike<number>|ArrayBufferView} [payloadBytes]
 * @returns {Uint8Array}
 */
export function buildFrame(cmd, payloadBytes = []) {
  const payload = ArrayBuffer.isView(payloadBytes) ? Array.from(toBytes(payloadBytes)) : Array.from(payloadBytes || []);
  const frame = new Uint8Array(payload.length + 4);
  frame[0] = FRAME_START;
  frame[1] = cmd & 0xff;
  payload.forEach((b, i) => { frame[2 + i] = Number(b) & 0xff; });
  frame[frame.length - 2] = xorRange(frame, 1, frame.length - 2);
  frame[frame.length - 1] = FRAME_END;
  return frame;
}

/** 02 42 42 03: status poll (the official app polls 3x/s; keep <= 250 ms between frames). */
export const POLL_STATUS = buildFrame(CMD.STATUS);
/** 02 43 01 42 03: sport data poll (time, distance, energy, count). */
export const POLL_SPORT_DATA = buildFrame(CMD.DATA, [0x01]);
/** 02 41 02 43 03: device parameters (max level...). The PDF prints FCS 0x40: a typo, XOR gives 0x43. */
export const QUERY_PARAMS = buildFrame(CMD.PARAMS, [0x02]);

/**
 * Frames to write once after subscribing to FFF1. Deliberately read-only: the Toputure TEB5 module
 * streams 0x42/0x43 on its own, a FitShow console may be started from the console side, and
 * READY (44 01) would reset the console's counters on every reconnect. Then poll POLL_STATUS /
 * POLL_SPORT_DATA alternately only if FFF1 stays silent; use CONTROL.START only if the console
 * stays 'idle' while pedalling.
 */
export const INIT_SEQUENCE = Object.freeze([QUERY_PARAMS]);

/** Workout control frames (44 0x). Do not mutate these shared arrays. */
export const CONTROL = Object.freeze({
  READY: buildFrame(CMD.CONTROL, [0x01]), // 02 44 01 45 03: console resets its sport data
  START: buildFrame(CMD.CONTROL, [0x02]), // 02 44 02 46 03
  PAUSE: buildFrame(CMD.CONTROL, [0x03]), // 02 44 03 47 03
  STOP: buildFrame(CMD.CONTROL, [0x04]), // 02 44 04 40 03
});

const STATUS_FRAME_LENGTHS = Object.freeze({ 0: 5, 1: 6, 2: 15, 3: 15, 20: 5, 21: 6 });
// Command bytes a FitShow device sends (bike 41-44 and 50, treadmill variant 51-53). A 0x02 followed
// by anything else is a data byte, not a frame start.
const DEVICE_CMDS = new Set([0x41, 0x42, 0x43, 0x44, 0x50, 0x51, 0x52, 0x53]);

/** Spec length of a frame from its first bytes: >0 known, 0 unknown (variable), -1 need more bytes. */
function expectedLength(buf) {
  if (buf.length < 3) return -1;
  const cmd = buf[1];
  const sub = buf[2];
  if (cmd === CMD.STATUS) return STATUS_FRAME_LENGTHS[sub] || 0;
  if (cmd === CMD.DATA) return sub === 0x01 ? 13 : sub === 0x02 ? 17 : 0;
  if (cmd === CMD.PARAMS && sub === 0x02) return 9;
  if (cmd === CMD.MODEL && sub === 0x00) return 9;
  return 0;
}

/**
 * Re-assembles frames from FFF1 notifications: a frame may be split over several notifications or
 * several frames packed into one. Because 0x02/0x03 also occur inside data, a frame end is accepted
 * only where the checksum matches, and known layouts (42 status, 43 01 / 43 02, 41 02, 50 00) wait for
 * their full spec length first, so an inner "... 40 03" cannot end a status frame early. Bytes
 * before a 0x02 are dropped, so is a 0x02 not followed by a device command byte (41-44, 50-53); a
 * corrupt known-layout frame resyncs on the next 0x02 at once, an unknown-layout start that has not
 * produced a valid frame within 32 bytes is dropped too. Frames with a bad checksum are never
 * returned.
 */
export class FrameAssembler {
  #buf = [];

  /** Number of bytes waiting for the rest of a frame. */
  get pending() {
    return this.#buf.length;
  }

  /**
   * Add received bytes and return every frame completed by them, in order.
   * @param {DataView|ArrayBuffer|ArrayBufferView|number[]} bytes
   * @returns {Uint8Array[]}
   */
  push(bytes) {
    const frames = [];
    for (const b of toBytes(bytes)) this.#buf.push(b);
    for (;;) {
      const start = this.#buf.indexOf(FRAME_START);
      if (start < 0) {
        this.#buf.length = 0;
        break;
      }
      if (start > 0) this.#buf.splice(0, start);
      const length = this.#frameLength();
      if (length > 0) frames.push(Uint8Array.from(this.#buf.splice(0, length)));
      else if (length === 0) break; // wait for more bytes
      else this.#buf.shift(); // hopeless start byte: resync on the next 0x02
    }
    return frames;
  }

  /** Drop buffered bytes (call on reconnect). */
  reset() {
    this.#buf.length = 0;
  }

  /**
   * Length of the valid frame at #buf[0]: >0 found, 0 incomplete (wait), -1 hopeless (resync).
   * A known layout that fails its checksum at full length is corrupt (or a shorter variant, which
   * the scan below still finds), so it resyncs at once instead of delaying the frames behind it.
   */
  #frameLength() {
    const buf = this.#buf;
    if (buf.length < 2) return 0;
    if (!DEVICE_CMDS.has(buf[1])) return -1;
    const known = expectedLength(buf);
    if (known < 0) return 0;
    if (known > 0) {
      if (buf.length < known) return 0;
      if (isValidFrame(buf, known)) return known;
    }
    const limit = known > 0 ? known : MAX_FRAME;
    for (let end = 3; end < buf.length && end < limit; end++) {
      if (buf[end] === FRAME_END && xorRange(buf, 1, end - 1) === buf[end - 1]) return end + 1;
    }
    if (known > 0) return -1;
    return buf.length >= MAX_FRAME ? -1 : 0;
  }
}

const STATUS_NAMES = Object.freeze({ 0: 'idle', 1: 'starting', 2: 'running', 3: 'paused', 20: 'sleep', 21: 'fault' });
const CONTROL_NAMES = Object.freeze({
  0x01: 'ready', 0x02: 'start', 0x03: 'pause', 0x04: 'stop', 0x05: 'setLevel', 0x06: 'stepLevel',
  0x0a: 'userData', 0x0b: 'sportMode', 0x0c: 'features', 0x0d: 'program',
});

/** Read named fields in order, stopping at the first one that does not fit. */
function readSequence(bytes, spec) {
  const r = new ByteReader(toDataView(bytes));
  const out = {};
  for (const [name, type] of spec) {
    if (!r.has(TYPE_SIZE[type])) break;
    out[name] = r.read(type);
  }
  return out;
}

/** Distance word: below 32000 in metres; with the top bit set, the low 15 bits are 10 m units. */
function decodeDistance(raw) {
  return raw & 0x8000 ? (raw & 0x7fff) * 10 : raw;
}

/**
 * Decode one complete frame. cmd = command byte; sub = first data byte (the status code for 0x42,
 * the sub-command otherwise; null when there is no data); payload = the data bytes after sub.
 * `decoded` (partial Reading fields) is present for:
 *   42 status 2 running / 3 paused: speed km/h (0.01), resistance (level byte), cadence rpm (word),
 *     heartRate bpm (hand grips; 0 omitted), power W (0.1 W units);
 *   43 01 sport data: elapsed s, distance m (top-bit rule), energy kcal.
 *     UNCERTAIN: the spec gives no energy unit; 0.1 kcal is inferred from a TEB5 log (3112 vs FTMS
 *     311 kcal). The console's own level byte is the knob setting only on motorised bikes.
 * `info` carries the rest: status name extras (countdown, faultCode), incline/segment, count
 * (sensor revolutions), 41 02 parameters (maxLevel, maxIncline, imperial, pauseSupported, segments),
 * 50 00 brand/model codes, 44 acknowledgements (control name). `status` is set for 0x42 frames.
 * The fixed layouts (42 running/paused 15 bytes, 43 01 13, 43 02 17, 41 02 9, 50 00 9) are decoded
 * only at exactly that length: another length is another layout (QZ knows a 14-byte "Fit Plus"
 * status frame with speed at bytes 6-7) or a cut frame, and reading it as the spec layout would
 * emit wrong values (research BRIEF §2.9.4: "parse the data fields only when the length is 15").
 * Invalid frames come back with valid: false and nothing decoded (never throws).
 * @param {Uint8Array|ArrayBuffer|DataView|number[]} frame
 * @returns {{ cmd: number|null, sub: number|null, payload: number[], valid: boolean,
 *   status?: string, decoded?: Object<string, number>, info?: Object<string, any> }}
 */
export function decodeFrame(frame) {
  const bytes = toBytes(frame);
  const n = bytes.length;
  const data = n >= 4 ? Array.from(bytes.subarray(2, n - 2)) : [];
  const out = {
    cmd: n >= 2 ? bytes[1] : null,
    sub: data.length ? data[0] : null,
    payload: data.slice(1),
    valid: isValidFrame(bytes, n),
  };
  if (!out.valid) return out;
  const decoded = {};
  const info = {};
  const { cmd, sub, payload } = out;
  const atSpecLength = n === expectedLength(bytes); // false for variable/unknown layouts too

  if (cmd === CMD.STATUS) {
    out.status = STATUS_NAMES[sub] || 'unknown';
    if ((sub === 2 || sub === 3) && atSpecLength) {
      const v = readSequence(payload, [['speed', 'u16'], ['level', 'u8'], ['cadence', 'u16'], ['heartRate', 'u8'],
        ['power', 'u16'], ['incline', 'u8'], ['segment', 'u8']]);
      if ('speed' in v) decoded.speed = v.speed / 100;
      if ('level' in v) decoded.resistance = v.level;
      if ('cadence' in v) decoded.cadence = v.cadence;
      if (v.heartRate > 0) decoded.heartRate = v.heartRate;
      if ('power' in v) decoded.power = v.power / 10;
      if ('incline' in v) info.incline = v.incline; // UNCERTAIN: sign/offset convention not specified
      if ('segment' in v) info.segment = v.segment;
    } else if (sub === 1 && payload.length) {
      info.countdown = payload[0];
    } else if (sub === 21 && payload.length) {
      info.faultCode = payload[0];
    }
  } else if (cmd === CMD.DATA && sub === 0x01 && atSpecLength) {
    const v = readSequence(payload, [['time', 'u16'], ['distance', 'u16'], ['energy', 'u16'], ['count', 'u16']]);
    if ('time' in v) decoded.elapsed = v.time;
    if ('distance' in v) decoded.distance = decodeDistance(v.distance);
    if ('energy' in v) decoded.energy = v.energy / 10; // UNCERTAIN unit, see above
    if ('count' in v) info.count = v.count;
  } else if (cmd === CMD.DATA && sub === 0x02 && atSpecLength) {
    Object.assign(info, readSequence(payload, [['userId', 'u32'], ['sportId', 'u32'], ['mode', 'u8'],
      ['segments', 'u8'], ['target', 'u16']]));
  } else if (cmd === CMD.PARAMS && sub === 0x02 && atSpecLength) {
    const v = readSequence(payload, [['maxLevel', 'u8'], ['maxIncline', 'u8'], ['config', 'u8'], ['segments', 'u8']]);
    if ('maxLevel' in v) info.maxLevel = v.maxLevel;
    if ('maxIncline' in v) info.maxIncline = v.maxIncline;
    if ('config' in v) {
      info.imperial = (v.config & 0x01) !== 0;
      info.pauseSupported = (v.config & 0x02) !== 0;
    }
    if ('segments' in v) info.segments = v.segments;
  } else if (cmd === CMD.PARAMS && sub === 0x03) {
    const v = readSequence(payload, [['count', 'u32']]);
    if ('count' in v) info.cumulativeCount = v.count;
  } else if (cmd === CMD.MODEL && sub === 0x00 && atSpecLength) {
    Object.assign(info, readSequence(payload, [['brand', 'u16'], ['model', 'u16']]));
  } else if (cmd === CMD.CONTROL && sub !== null) {
    info.control = CONTROL_NAMES[sub] || 'unknown';
    if (sub === 0x01 && payload.length) info.countdown = payload[0];
  }

  if (Object.keys(decoded).length) out.decoded = decoded;
  if (Object.keys(info).length) out.info = info;
  return out;
}

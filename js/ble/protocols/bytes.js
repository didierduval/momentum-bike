// Byte helpers shared by the BLE protocol parsers (pure, no browser APIs).
// toDataView()/toBytes() accept DataView, ArrayBuffer, typed arrays or plain arrays so a parser never
// throws on odd input; ByteReader is a little-endian cursor whose callers check has(n) before every
// read; toHex() formats raw values for the diagnostics log.
// Not listed in ARCHITECTURE.md §3: an internal helper of js/ble/protocols/* (added by engineer A).

/**
 * Normalise any byte container into a DataView (an empty DataView for anything unusable).
 * @param {DataView|ArrayBuffer|ArrayBufferView|number[]|null|undefined} input
 * @returns {DataView}
 */
export function toDataView(input) {
  if (ArrayBuffer.isView(input)) return new DataView(input.buffer, input.byteOffset, input.byteLength);
  if (input instanceof ArrayBuffer) return new DataView(input);
  if (Array.isArray(input)) return new DataView(Uint8Array.from(input, (b) => Number(b) & 0xff).buffer);
  return new DataView(new ArrayBuffer(0));
}

/**
 * Normalise any byte container into a Uint8Array view (no copy when the input already is bytes).
 * @param {DataView|ArrayBuffer|ArrayBufferView|number[]|null|undefined} input
 * @returns {Uint8Array}
 */
export function toBytes(input) {
  const dv = toDataView(input);
  return new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength);
}

/**
 * Lower-case, space-separated hex dump, e.g. "64 02 da 06".
 * @param {DataView|ArrayBuffer|ArrayBufferView|number[]|null|undefined} input
 * @returns {string}
 */
export function toHex(input) {
  return Array.from(toBytes(input), (b) => b.toString(16).padStart(2, '0')).join(' ');
}

/** True for a finite number (rejects NaN, Infinity, null, strings). */
export function isNum(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

/**
 * Little-endian read cursor over a DataView. Reads past the end throw (RangeError), so callers
 * always guard with has(n) first; that keeps truncated frames from ever producing garbage.
 */
export class ByteReader {
  /** @param {DataView} dv @param {number} [offset] */
  constructor(dv, offset = 0) {
    this.dv = dv;
    this.offset = offset;
  }

  /** Bytes left after the cursor. */
  get remaining() {
    return Math.max(0, this.dv.byteLength - this.offset);
  }

  /** @param {number} n @returns {boolean} true when n more bytes can be read */
  has(n) {
    return this.offset + n <= this.dv.byteLength;
  }

  u8() {
    const v = this.dv.getUint8(this.offset);
    this.offset += 1;
    return v;
  }

  s8() {
    const v = this.dv.getInt8(this.offset);
    this.offset += 1;
    return v;
  }

  u16() {
    const v = this.dv.getUint16(this.offset, true);
    this.offset += 2;
    return v;
  }

  s16() {
    const v = this.dv.getInt16(this.offset, true);
    this.offset += 2;
    return v;
  }

  u24() {
    const v = this.dv.getUint16(this.offset, true) | (this.dv.getUint8(this.offset + 2) << 16);
    this.offset += 3;
    return v;
  }

  u32() {
    const v = this.dv.getUint32(this.offset, true);
    this.offset += 4;
    return v;
  }

  /**
   * Read one value of a named type ('u8' | 's8' | 'u16' | 's16' | 'u24' | 'u32').
   * @param {string} type
   * @returns {number}
   */
  read(type) {
    switch (type) {
      case 'u8': return this.u8();
      case 's8': return this.s8();
      case 'u16': return this.u16();
      case 's16': return this.s16();
      case 'u24': return this.u24();
      case 'u32': return this.u32();
      default: throw new TypeError(`unknown field type ${type}`);
    }
  }
}

/** Byte size of each ByteReader type name. */
export const TYPE_SIZE = Object.freeze({ u8: 1, s8: 1, u16: 2, s16: 2, u24: 3, u32: 4 });

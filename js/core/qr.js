// QR codes (2.3.3, PLAN §1.6 item 25): our own encoder, no dependency. Byte mode (the link's UTF-8), error correction
// M while the text fits version 25 at M (≤ 997 bytes), else L (≤ 1,273 bytes), versions 1–25; the smallest version
// that holds it, the mask with the lowest penalty (ISO/IEC 18004 §7.8.3). Pure: js/ui/qr-sheet.js draws the matrix as
// an SVG, dark on white, with the 4-module quiet zone. Tables after the standard's Table 9 (blocks and EC codewords).

/** Versions this encoder makes. */
export const QR_MAX_VERSION = 25;

// Error-correction codewords per block and number of blocks, index = version (0 unused), for L and M.
const EC_PER_BLOCK = Object.freeze({
  L: [0, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26],
  M: [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28],
});
const EC_BLOCKS = Object.freeze({
  L: [0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12],
  M: [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21],
});
/** The two format bits of each level (L 01, M 00). */
const ECL_BITS = Object.freeze({ L: 1, M: 0 });

// ---- GF(256), primitive polynomial x^8 + x^4 + x^3 + x^2 + 1 -------------------------------------------------------

const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) EXP[i] = EXP[i - 255];
}
const mul = (a, b) => (a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]]);

const generators = new Map();
/** The Reed–Solomon generator of `degree`: (x − α⁰)(x − α¹)…, highest power first, leading 1 left out. */
function generator(degree) {
  if (generators.has(degree)) return generators.get(degree);
  let poly = [1];
  for (let i = 0; i < degree; i += 1) {
    const next = new Array(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= mul(poly[j], EXP[i]);
    }
    poly = next;
  }
  const g = poly.slice(1);
  generators.set(degree, g);
  return g;
}

/**
 * The error-correction codewords of one block: the remainder of data · x^n divided by the generator.
 * @param {ArrayLike<number>} data
 * @param {number} n
 * @returns {number[]}
 */
export function rsRemainder(data, n) {
  const g = generator(n);
  const rem = new Array(n).fill(0);
  for (const byte of data) {
    const factor = byte ^ rem.shift();
    rem.push(0);
    for (let i = 0; i < n; i += 1) rem[i] ^= mul(g[i], factor);
  }
  return rem;
}

// ---- sizes -----------------------------------------------------------------------------------------------------------

/** Modules on a side: 17 + 4 × version. */
export const qrSize = (version) => 17 + 4 * version;

/** Codeword modules of a version (all minus finders, timing, alignment, format and version areas), in bits. */
function rawDataBits(version) {
  let bits = (16 * version + 128) * version + 64;
  if (version >= 2) {
    const n = Math.floor(version / 7) + 2;
    bits -= (25 * n - 10) * n - 55;
    if (version >= 7) bits -= 36;
  }
  return bits;
}

/** Data codewords of a version at a level. */
export function dataCodewords(version, ecl) {
  return Math.floor(rawDataBits(version) / 8) - EC_PER_BLOCK[ecl][version] * EC_BLOCKS[ecl][version];
}

/** Bytes a version holds in byte mode at a level (4 mode bits, 8 or 16 count bits). */
export function byteCapacity(version, ecl) {
  return Math.floor((dataCodewords(version, ecl) * 8 - 4 - (version <= 9 ? 8 : 16)) / 8);
}

/** Centres of the alignment patterns on each axis. */
export function alignmentPositions(version) {
  if (version === 1) return [];
  const n = Math.floor(version / 7) + 2;
  const step = Math.ceil((version * 4 + 4) / (n * 2 - 2)) * 2;
  const out = [6];
  for (let pos = qrSize(version) - 7; out.length < n; pos -= step) out.splice(1, 0, pos);
  return out;
}

/**
 * The 15 format bits of a level and mask (BCH(15,5), masked with 101010000010010).
 * @param {'L'|'M'} ecl
 * @param {number} mask 0–7
 */
export function formatBits(ecl, mask) {
  const data = (ECL_BITS[ecl] << 3) | mask;
  let rem = data;
  for (let i = 0; i < 10; i += 1) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  return ((data << 10) | rem) ^ 0x5412;
}

/** The 18 version bits (BCH(18,6)), versions 7 and up. */
export function versionBits(version) {
  let rem = version;
  for (let i = 0; i < 12; i += 1) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
  return (version << 12) | rem;
}

/** Whether module (x = column, y = row) is dark under a mask. */
export function maskBit(mask, x, y) {
  switch (mask) {
    case 0: return (x + y) % 2 === 0;
    case 1: return y % 2 === 0;
    case 2: return x % 3 === 0;
    case 3: return (x + y) % 3 === 0;
    case 4: return (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0;
    case 5: return ((x * y) % 2) + ((x * y) % 3) === 0;
    case 6: return (((x * y) % 2) + ((x * y) % 3)) % 2 === 0;
    default: return (((x + y) % 2) + ((x * y) % 3)) % 2 === 0;
  }
}

// ---- encoding --------------------------------------------------------------------------------------------------------

/**
 * The level and smallest version for `n` bytes: M when version 25 at M holds them, else L; null when too long.
 * @param {number} n
 * @returns {{ ecl: 'L'|'M', version: number }|null}
 */
export function pickVersion(n) {
  for (const ecl of ['M', 'L']) {
    for (let v = 1; v <= QR_MAX_VERSION; v += 1) if (byteCapacity(v, ecl) >= n) return { ecl, version: v };
  }
  return null;
}

/** The data codewords: mode 0100, count, the bytes, terminator, pad bits and the pad bytes EC 11. */
function dataStream(bytes, version, ecl) {
  const bits = [];
  const put = (value, len) => {
    for (let i = len - 1; i >= 0; i -= 1) bits.push((value >>> i) & 1);
  };
  put(0b0100, 4);
  put(bytes.length, version <= 9 ? 8 : 16);
  for (const b of bytes) put(b, 8);
  const capacity = dataCodewords(version, ecl) * 8;
  put(0, Math.min(4, capacity - bits.length));
  while (bits.length % 8) bits.push(0);
  const out = [];
  for (let i = 0; i < bits.length; i += 8) out.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));
  for (let pad = 0xec; out.length < capacity / 8; pad ^= 0xec ^ 0x11) out.push(pad);
  return out;
}

/** Split into blocks, add each block's EC codewords, interleave (the short blocks first, as the standard). */
export function interleave(data, version, ecl) {
  const nBlocks = EC_BLOCKS[ecl][version];
  const ecLen = EC_PER_BLOCK[ecl][version];
  const raw = Math.floor(rawDataBits(version) / 8);
  const nShort = nBlocks - (raw % nBlocks);
  const shortLen = Math.floor(raw / nBlocks) - ecLen;   // data codewords of a short block
  const blocks = [];
  for (let i = 0, k = 0; i < nBlocks; i += 1) {
    const len = shortLen + (i < nShort ? 0 : 1);
    const d = data.slice(k, k + len);
    k += len;
    blocks.push({ d, ec: rsRemainder(d, ecLen) });
  }
  const out = [];
  for (let i = 0; i <= shortLen; i += 1) for (const b of blocks) if (i < b.d.length) out.push(b.d[i]);
  for (let i = 0; i < ecLen; i += 1) for (const b of blocks) out.push(b.ec[i]);
  return out;
}

/** A matrix with its function patterns drawn and marked. */
function baseMatrix(version) {
  const size = qrSize(version);
  const dark = new Uint8Array(size * size);
  const fn = new Uint8Array(size * size);
  const set = (x, y, on) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    dark[y * size + x] = on ? 1 : 0;
    fn[y * size + x] = 1;
  };
  for (let i = 0; i < size; i += 1) {   // timing
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {   // finders and their separators
    for (let dy = -4; dy <= 4; dy += 1) {
      for (let dx = -4; dx <= 4; dx += 1) {
        const d = Math.max(Math.abs(dx), Math.abs(dy));
        set(cx + dx, cy + dy, d !== 2 && d !== 4);
      }
    }
  }
  const pos = alignmentPositions(version);
  const last = pos.length - 1;
  for (let i = 0; i < pos.length; i += 1) {
    for (let j = 0; j < pos.length; j += 1) {
      if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) continue;
      for (let dy = -2; dy <= 2; dy += 1) {
        for (let dx = -2; dx <= 2; dx += 1) set(pos[i] + dx, pos[j] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
      }
    }
  }
  drawFormat(set, size, 0);   // reserved now, written with the real bits once the mask is chosen
  if (version >= 7) {
    const bits = versionBits(version);
    for (let i = 0; i < 18; i += 1) {
      const on = ((bits >>> i) & 1) === 1;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      set(a, b, on);
      set(b, a, on);
    }
  }
  return { size, dark, fn, set };
}

/** The format bits in both copies, and the dark module. */
function drawFormat(set, size, bits) {
  const bit = (i) => ((bits >>> i) & 1) === 1;
  for (let i = 0; i <= 5; i += 1) set(8, i, bit(i));
  set(8, 7, bit(6));
  set(8, 8, bit(7));
  set(7, 8, bit(8));
  for (let i = 9; i < 15; i += 1) set(14 - i, 8, bit(i));
  for (let i = 0; i < 8; i += 1) set(size - 1 - i, 8, bit(i));
  for (let i = 8; i < 15; i += 1) set(8, size - 15 + i, bit(i));
  set(8, size - 8, true);
}

/** The codeword bits in the two-column zigzag from the bottom right, skipping function modules. */
function placeCodewords(m, codewords) {
  const { size, dark, fn } = m;
  let i = 0;
  const total = codewords.length * 8;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    const upward = ((right + 1) & 2) === 0;
    for (let vert = 0; vert < size; vert += 1) {
      const y = upward ? size - 1 - vert : vert;
      for (let j = 0; j < 2; j += 1) {
        const x = right - j;
        if (fn[y * size + x]) continue;
        if (i < total) dark[y * size + x] = (codewords[i >>> 3] >>> (7 - (i & 7))) & 1;
        i += 1;   // remainder bits stay light
      }
    }
  }
}

function applyMask(m, mask) {
  const { size, dark, fn } = m;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) if (!fn[y * size + x] && maskBit(mask, x, y)) dark[y * size + x] ^= 1;
  }
}

/**
 * The penalty of a finished matrix (ISO/IEC 18004 §7.8.3.1): runs of 5+ (3 + run − 5), 2 × 2 blocks (3 each),
 * finder-like 1:1:3:1:1 patterns with 4 light modules on a side (40 each), and the dark share (10 per 5 % from 50 %).
 * @param {Uint8Array} dark
 * @param {number} size
 */
export function qrPenalty(dark, size) {
  let score = 0;
  const at = (x, y) => dark[y * size + x];
  const lines = (get) => {
    for (let a = 0; a < size; a += 1) {
      let run = 1;
      for (let b = 1; b <= size; b += 1) {
        if (b < size && get(a, b) === get(a, b - 1)) {
          run += 1;
          continue;
        }
        if (run >= 5) score += 3 + run - 5;
        run = 1;
      }
      for (let b = 0; b + 11 <= size; b += 1) {
        let p1 = true;
        let p2 = true;
        for (let k = 0; k < 11; k += 1) {
          const v = get(a, b + k);
          if (v !== FINDER_A[k]) p1 = false;
          if (v !== FINDER_B[k]) p2 = false;
          if (!p1 && !p2) break;
        }
        if (p1) score += 40;
        if (p2) score += 40;
      }
    }
  };
  lines((row, col) => at(col, row));
  lines((col, row) => at(col, row));
  let darkCount = 0;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const v = at(x, y);
      darkCount += v;
      if (x + 1 < size && y + 1 < size && v === at(x + 1, y) && v === at(x, y + 1) && v === at(x + 1, y + 1)) score += 3;
    }
  }
  const total = size * size;
  score += 10 * Math.floor(Math.abs(darkCount * 20 - total * 10) / total);
  return score;
}
const FINDER_A = Object.freeze([1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0]);
const FINDER_B = Object.freeze([0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1]);

/**
 * Encode a text (as UTF-8) or bytes.
 * @param {string|Uint8Array} input
 * @param {{ mask?: number }} [opts] mask: force one (tests); otherwise the lowest penalty wins
 * @returns {{ version: number, ecl: 'L'|'M', mask: number, size: number, dark: Uint8Array,
 *   isDark: (x: number, y: number) => boolean }|null} null when it doesn't fit version 25 at L
 */
export function encodeQr(input, { mask = null } = {}) {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : Uint8Array.from(input ?? []);
  const pick = pickVersion(bytes.length);
  if (!pick) return null;
  const { version, ecl } = pick;
  const codewords = interleave(dataStream(bytes, version, ecl), version, ecl);
  const tryMask = (k) => {
    const m = baseMatrix(version);
    placeCodewords(m, codewords);
    applyMask(m, k);
    drawFormat(m.set, m.size, formatBits(ecl, k));
    return m;
  };
  let best = null;
  let bestMask = 0;
  if (Number.isInteger(mask) && mask >= 0 && mask <= 7) {
    best = tryMask(mask);
    bestMask = mask;
  } else {
    let bestScore = Infinity;
    for (let k = 0; k < 8; k += 1) {
      const m = tryMask(k);
      const score = qrPenalty(m.dark, m.size);
      if (score < bestScore) {
        best = m;
        bestMask = k;
        bestScore = score;
      }
    }
  }
  const { size, dark } = best;
  return { version, ecl, mask: bestMask, size, dark, isDark: (x, y) => dark[y * size + x] === 1 };
}

/**
 * The dark modules as one SVG path in module units, offset by the quiet zone, a row's runs merged: "M4 4h7v1h-7z…".
 * @param {{ size: number, dark: Uint8Array }} qr
 * @param {number} [quiet] modules of white around (4, the standard's minimum)
 */
export function qrPath(qr, quiet = 4) {
  const { size, dark } = qr;
  let d = '';
  for (let y = 0; y < size; y += 1) {
    let x = 0;
    while (x < size) {
      if (!dark[y * size + x]) {
        x += 1;
        continue;
      }
      let end = x;
      while (end < size && dark[y * size + end]) end += 1;
      d += `M${x + quiet} ${y + quiet}h${end - x}v1h-${end - x}z`;
      x = end;
    }
  }
  return d;
}

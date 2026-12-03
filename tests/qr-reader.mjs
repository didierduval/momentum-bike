// A small QR reader for tests (2.3.3): reads a matrix the way a phone's scanner does, written from ISO/IEC 18004 and
// independent of js/core/qr.js — the alignment table is the standard's, the format is found by trying all 32 codes,
// and the block layout is searched for (every block's Reed–Solomon syndromes must be zero), never taken from the
// encoder. Used by tests/qr.test.mjs and, in the browser pass, imported by the page to read the drawn SVG back.

/** The standard's alignment pattern centres (Annex E), versions 1–25. */
export const ALIGN = Object.freeze([null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42],
  [6, 26, 46], [6, 28, 50], [6, 30, 54], [6, 32, 58], [6, 34, 62], [6, 26, 46, 66], [6, 26, 48, 70], [6, 26, 50, 74],
  [6, 30, 54, 78], [6, 30, 56, 82], [6, 30, 58, 86], [6, 34, 62, 90], [6, 28, 50, 72, 94], [6, 26, 50, 74, 98],
  [6, 30, 54, 78, 102], [6, 28, 54, 80, 106], [6, 32, 58, 84, 110]]);

const LEVEL = ['M', 'L', 'H', 'Q'];   // the two level bits 00 01 10 11

const EXP = [];
const LOG = [];
{
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    EXP[i] = x;
    LOG[x] = i;
    x = (x << 1) ^ (x & 0x80 ? 0x11d : 0);
    x &= 0xff;
  }
}
const gmul = (a, b) => (a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0);

/** BCH remainder of `value` (already shifted) by `poly` of degree `deg`. */
function bchRem(value, poly, deg) {
  let v = value;
  for (let bit = 31; bit >= deg; bit -= 1) if ((v >>> bit) & 1) v ^= poly << (bit - deg);
  return v;
}
const formatCode = (five) => ((five << 10) | bchRem(five << 10, 0b10100110111, 10)) ^ 0b101010000010010;
const versionCode = (v) => (v << 12) | bchRem(v << 12, 0b1111100100101, 12);
const popcount = (n) => n.toString(2).replace(/0/g, '').length;

/** The data mask condition of the standard, i = row, j = column. */
function masked(k, i, j) {
  switch (k) {
    case 0: return (i + j) % 2 === 0;
    case 1: return i % 2 === 0;
    case 2: return j % 3 === 0;
    case 3: return (i + j) % 3 === 0;
    case 4: return (Math.floor(i / 2) + Math.floor(j / 3)) % 2 === 0;
    case 5: return ((i * j) % 2) + ((i * j) % 3) === 0;
    case 6: return (((i * j) % 2) + ((i * j) % 3)) % 2 === 0;
    default: return (((i * j) % 3) + ((i + j) % 2)) % 2 === 0;
  }
}

/**
 * Read a QR matrix.
 * @param {(x: number, y: number) => boolean} dark x = column, y = row
 * @param {number} size
 * @returns {{ version: number, ecl: string, mask: number, text: string, bytes: Uint8Array,
 *   layout: { blocks: number, ec: number }, problems: string[] }}
 */
export function readQr(dark, size) {
  const problems = [];
  const version = (size - 17) / 4;
  if (!Number.isInteger(version) || version < 1 || version > 25) throw new Error(`size ${size}`);
  const at = (x, y) => (dark(x, y) ? 1 : 0);
  const fn = Array.from({ length: size }, () => new Array(size).fill(false));
  const mark = (x, y) => {
    if (x >= 0 && y >= 0 && x < size && y < size) fn[y][x] = true;
  };

  // finders (7 × 7 with their light ring), checked and marked with the separators
  for (const [ox, oy] of [[0, 0], [size - 7, 0], [0, size - 7]]) {
    for (let dy = -1; dy <= 7; dy += 1) {
      for (let dx = -1; dx <= 7; dx += 1) {
        const x = ox + dx;
        const y = oy + dy;
        if (x < 0 || y < 0 || x >= size || y >= size) continue;
        mark(x, y);
        const ring = Math.max(Math.abs(dx - 3), Math.abs(dy - 3));
        const want = ring === 2 || ring === 4 ? 0 : 1;
        if (at(x, y) !== want) problems.push(`finder at ${x},${y}`);
      }
    }
  }
  for (let k = 8; k < size - 8; k += 1) {   // timing
    if (at(k, 6) !== (k % 2 === 0 ? 1 : 0)) problems.push(`timing row at ${k}`);
    if (at(6, k) !== (k % 2 === 0 ? 1 : 0)) problems.push(`timing column at ${k}`);
    mark(k, 6);
    mark(6, k);
  }
  const al = ALIGN[version];
  for (const cy of al) {
    for (const cx of al) {
      if ((cx < 9 && cy < 9) || (cx > size - 10 && cy < 9) || (cx < 9 && cy > size - 10)) continue;
      for (let dy = -2; dy <= 2; dy += 1) {
        for (let dx = -2; dx <= 2; dx += 1) {
          mark(cx + dx, cy + dy);
          if (at(cx + dx, cy + dy) !== (Math.max(Math.abs(dx), Math.abs(dy)) === 1 ? 0 : 1)) {
            problems.push(`alignment at ${cx},${cy}`);
          }
        }
      }
    }
  }
  if (at(8, size - 8) !== 1) problems.push('dark module');
  mark(8, size - 8);

  // format: 15 bits around the top-left finder (bit 14 first) and split between the other two
  const first = [];
  for (let x = 0; x <= 8; x += 1) if (x !== 6) first.push([x, 8]);
  for (let y = 7; y >= 0; y -= 1) if (y !== 6) first.push([8, y]);
  const second = [];
  for (let y = size - 1; y >= size - 7; y -= 1) second.push([8, y]);
  for (let x = size - 8; x < size; x += 1) second.push([x, 8]);
  const word = (cells) => cells.reduce((acc, [x, y]) => {
    mark(x, y);
    return (acc << 1) | at(x, y);
  }, 0);
  const f1 = word(first);
  const f2 = word(second);
  if (f1 !== f2) problems.push('the two format copies differ');
  let best = null;
  for (let five = 0; five < 32; five += 1) {
    const d = popcount(formatCode(five) ^ f1);
    if (!best || d < best.d) best = { five, d };
  }
  if (best.d !== 0) problems.push(`format bits off by ${best.d}`);
  const ecl = LEVEL[best.five >>> 3];
  const mask = best.five & 7;

  if (version >= 7) {   // version: 6 × 3 blocks above the bottom-left finder and left of the top-right one
    let a = 0;
    let b = 0;
    for (let i = 17; i >= 0; i -= 1) {
      const r = Math.floor(i / 3);
      const c = size - 11 + (i % 3);
      a = (a << 1) | at(c, r);
      b = (b << 1) | at(r, c);
      mark(c, r);
      mark(r, c);
    }
    if (a !== versionCode(version) || b !== versionCode(version)) problems.push('version bits');
  }

  // codewords: two-column zigzag from the bottom right, unmasked
  const bits = [];
  let upward = true;
  for (let right = size - 1; right > 0; right -= 2) {
    if (right === 6) right -= 1;
    for (let n = 0; n < size; n += 1) {
      const y = upward ? size - 1 - n : n;
      for (const x of [right, right - 1]) {
        if (fn[y][x]) continue;
        bits.push(at(x, y) ^ (masked(mask, y, x) ? 1 : 0));
      }
    }
    upward = !upward;
  }
  const total = Math.floor(bits.length / 8);
  const cw = [];
  for (let i = 0; i < total; i += 1) cw.push(bits.slice(i * 8, i * 8 + 8).reduce((acc, b) => (acc << 1) | b, 0));

  // the block layout whose every block is a Reed–Solomon codeword, the one with the most EC codewords in all: a
  // codeword for n is one for any smaller n too, and b interleaved blocks of n read as one block of about n / b
  let found = null;
  for (let blocks = 1; blocks <= 25; blocks += 1) {
    for (const ec of [7, 10, 15, 16, 18, 20, 22, 24, 26, 28, 30]) {
      if (found && blocks * ec <= found.blocks * found.ec) continue;
      const split = deinterleave(cw, blocks, ec);
      if (split && split.every((blk) => syndromesZero(blk, ec))) found = { blocks, ec, split };
    }
  }
  if (!found) {
    problems.push('no block layout with zero syndromes');
    return { version, ecl, mask, text: '', bytes: new Uint8Array(), layout: null, problems };
  }
  const data = found.split.flatMap((blk) => blk.slice(0, blk.length - found.ec));
  const stream = data.flatMap((byte) => Array.from({ length: 8 }, (_, i) => (byte >>> (7 - i)) & 1));
  let p = 0;
  const take = (n) => {
    let v = 0;
    for (let i = 0; i < n; i += 1) v = (v << 1) | (stream[p++] ?? 0);
    return v;
  };
  if (take(4) !== 0b0100) problems.push('not byte mode');
  const count = take(version <= 9 ? 8 : 16);
  const bytes = new Uint8Array(count);
  for (let i = 0; i < count; i += 1) bytes[i] = take(8);
  const room = stream.length - p;
  if (take(Math.min(4, room)) !== 0) problems.push('terminator');
  p = Math.ceil(p / 8) * 8;
  for (let pad = 0xec; p < stream.length; pad ^= 0xec ^ 0x11) if (take(8) !== pad) problems.push('pad bytes');
  let text = '';
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    problems.push('utf-8');
  }
  return { version, ecl, mask, text, bytes, layout: { blocks: found.blocks, ec: found.ec }, problems };
}

/** Undo the interleaving: short blocks first, each one data codeword shorter. Null when the numbers can't work. */
function deinterleave(cw, blocks, ec) {
  const total = cw.length;
  const shortLen = Math.floor(total / blocks);
  const nLong = total % blocks;
  const nShort = blocks - nLong;
  const dataShort = shortLen - ec;
  if (dataShort < 1) return null;
  const out = Array.from({ length: blocks }, (_, b) => new Array(dataShort + (b < nShort ? 0 : 1)));
  let k = 0;
  for (let i = 0; i <= dataShort; i += 1) {
    for (let b = 0; b < blocks; b += 1) if (i < dataShort || b >= nShort) out[b][i] = cw[k++];
  }
  const full = out.map((d) => d.slice());
  for (let i = 0; i < ec; i += 1) for (let b = 0; b < blocks; b += 1) full[b].push(cw[k++]);
  return full;
}

/** c(α^i) = 0 for i = 0 … ec − 1, the first codeword the highest power. */
function syndromesZero(block, ec) {
  for (let i = 0; i < ec; i += 1) {
    let s = 0;
    for (const c of block) s = gmul(s, EXP[i]) ^ c;
    if (s !== 0) return false;
  }
  return true;
}

/**
 * The matrix of an SVG path drawn by qrPath() ("M{x} {y}h{n}v1h-{n}z…", quiet zone `quiet`), for the browser pass.
 * @param {string} d
 * @param {number} size
 * @param {number} [quiet]
 */
export function matrixFromPath(d, size, quiet = 4) {
  const cells = new Uint8Array(size * size);
  for (const [, x, y, n] of d.matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)) {
    for (let k = 0; k < Number(n); k += 1) cells[(Number(y) - quiet) * size + Number(x) - quiet + k] = 1;
  }
  return (x, y) => cells[y * size + x] === 1;
}

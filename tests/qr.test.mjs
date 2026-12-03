// QR codes (2.3.3, PLAN §1.6 item 25): js/core/qr.js read back by tests/qr-reader.mjs, a reader written from the
// standard and independent of the encoder (its alignment table, all 32 format codes tried, the block layout found by
// zero Reed–Solomon syndromes). Checked: the finder, timing and alignment patterns, the dark module, both format copies,
// the version bits, the block layout against the standard's table, the text, every mask, the mask choice, the
// capacities, the standard's known format and version words, a known Reed–Solomon vector, and the SVG path. Run: npm test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { QR_MAX_VERSION, byteCapacity, encodeQr, formatBits, pickVersion, qrPath, qrPenalty, rsRemainder, versionBits }
  from '../js/core/qr.js';
import { matrixFromPath, readQr } from './qr-reader.mjs';

const read = (qr) => readQr(qr.isDark, qr.size);
const link = (n) => {
  const head = 'https://example.test/momentum-bike/#/add?z=';
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  let code = '';
  for (let i = 0; code.length < n - head.length - 4; i += 1) code += alphabet[(i * 37 + 11) % 64];
  return `${head}${code}&v=1`;
};

test('the standard\'s capacities: byte mode at M and L, versions 1, 10 and 25', () => {
  assert.equal(byteCapacity(1, 'M'), 14);
  assert.equal(byteCapacity(1, 'L'), 17);
  assert.equal(byteCapacity(10, 'M'), 213);
  assert.equal(byteCapacity(10, 'L'), 271);
  assert.equal(byteCapacity(25, 'M'), 997);
  assert.equal(byteCapacity(25, 'L'), 1273);
  assert.equal(QR_MAX_VERSION, 25);
  assert.deepEqual(pickVersion(14), { ecl: 'M', version: 1 });
  assert.deepEqual(pickVersion(997), { ecl: 'M', version: 25 });
  assert.deepEqual(pickVersion(998), { ecl: 'L', version: 22 }, 'L above what M holds at version 25, smallest version');
  assert.equal(pickVersion(1274), null);
  assert.equal(encodeQr('x'.repeat(1274)), null, 'too long: no code');
});

test('known words: format bits (Thonky / ISO table), version bits 7 and 8, Reed–Solomon of HELLO WORLD 1-M', () => {
  assert.equal(formatBits('M', 0).toString(2).padStart(15, '0'), '101010000010010');
  assert.equal(formatBits('M', 5).toString(2).padStart(15, '0'), '100000011001110');
  assert.equal(formatBits('L', 0).toString(2).padStart(15, '0'), '111011111000100');
  assert.equal(formatBits('L', 7).toString(2).padStart(15, '0'), '110100101110110');
  assert.equal(versionBits(7), 0x07c94);
  assert.equal(versionBits(8), 0x085bc);
  const data = [32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17];
  assert.deepEqual(rsRemainder(data, 10), [196, 35, 39, 119, 235, 215, 231, 226, 93, 23]);
});

/** The standard's block table (Table 9) for the versions below: [blocks, EC codewords per block]. */
const TABLE = { '1M': [1, 10], '2M': [1, 16], '5M': [2, 24], '7M': [4, 18], '10M': [5, 26], '14M': [9, 24],
  '20M': [16, 26], '25M': [21, 28], '25L': [12, 26] };

for (const [label, input, version, ecl] of [
  ['a short text', 'Sam', 1, 'M'],
  ['UTF-8', 'Übung für Sam — 💪', 2, 'M'],
  ['an 80-byte link', link(80), 5, 'M'],
  ['a 120-byte link (version 7 bits)', link(120), 7, 'M'],
  ['a 210-byte link (16-bit count)', link(210), 10, 'M'],
  ['a 360-byte workout link', link(360), 14, 'M'],
  ['a 650-byte link', link(650), 20, 'M'],
  ['997 bytes: version 25 at M', link(997), 25, 'M'],
  ['1,200 bytes: version 25 at L', link(1200), 25, 'L'],
]) {
  test(`QR of ${label}: version ${version}-${ecl}, every pattern in place, reads back`, () => {
    const qr = encodeQr(input);
    assert.equal(qr.version, version);
    assert.equal(qr.ecl, ecl);
    assert.equal(qr.size, 17 + 4 * version);
    const r = read(qr);
    assert.deepEqual(r.problems, []);
    assert.equal(r.text, input);
    assert.equal(r.version, version);
    assert.equal(r.ecl, ecl);
    assert.equal(r.mask, qr.mask, 'the format bits name the mask used');
    const known = TABLE[`${version}${ecl}`];
    if (known) assert.deepEqual([r.layout.blocks, r.layout.ec], known, 'the standard\'s block layout');
  });
}

test('every mask reads back, and the one chosen has the lowest penalty', () => {
  const input = link(180);
  const scores = [];
  for (let k = 0; k < 8; k += 1) {
    const qr = encodeQr(input, { mask: k });
    const r = read(qr);
    assert.deepEqual(r.problems, [], `mask ${k}`);
    assert.equal(r.mask, k);
    assert.equal(r.text, input);
    scores.push(qrPenalty(qr.dark, qr.size));
  }
  const auto = encodeQr(input);
  assert.equal(scores[auto.mask], Math.min(...scores));
});

test('a damaged module is caught by the reader (the test can fail)', () => {
  const qr = encodeQr(link(120), { mask: 2 });
  const dark = Uint8Array.from(qr.dark);
  dark[3 * qr.size + 3] ^= 1;   // the centre of the top-left finder
  assert.ok(readQr((x, y) => dark[y * qr.size + x] === 1, qr.size).problems.length > 0);
  const flipped = Uint8Array.from(qr.dark);
  flipped[(qr.size - 1) * qr.size + qr.size - 1] ^= 1;   // a data module: a syndrome is no longer zero
  assert.ok(readQr((x, y) => flipped[y * qr.size + x] === 1, qr.size).problems.includes('no block layout with zero syndromes'));
});

test('the SVG path: runs of dark modules in a row, offset by the quiet zone, reads back', () => {
  const input = link(300);
  const qr = encodeQr(input);
  const d = qrPath(qr, 4);
  assert.match(d, /^(M\d+ \d+h\d+v1h-\d+z)+$/);
  assert.ok(!/M[0-3] /.test(d) && !/M\d+ [0-3]h/.test(d), 'nothing in the quiet zone');
  const r = readQr(matrixFromPath(d, qr.size, 4), qr.size);
  assert.deepEqual(r.problems, []);
  assert.equal(r.text, input);
});

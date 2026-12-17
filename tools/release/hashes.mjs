// The list of what is in every file of the offline copy (4.17.1): an update copies a file that did not change from the old
// copy and downloads only the others, and it knows an empty, a cut or an old file by it. The list stands in sw.js (HASHES).
// Run it last, after the version is set and every file is as it goes out; npm test says when it has to run again:
//   node tools/release/hashes.mjs            writes the list
//   node tools/release/hashes.mjs --check    only says whether it fits
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const COMMAND = 'node tools/release/hashes.mjs';
const PER_LINE = 8;
const BLOCK = /(\/\/ hashes: begin[^\n]*\n)[\s\S]*?(\/\/ hashes: end)/;

/** The bytes as GitHub sends them: a text with LF, also where git gave this folder CRLF. */
const sent = (bytes) => (bytes.includes(0) ? bytes : Buffer.from(bytes.toString('latin1').replace(/\r\n/g, '\n'), 'latin1'));
/** As hashOf() in sw.js: the first 9 bytes of the SHA-256 in base64. */
export const hashOf = (bytes) => createHash('sha256').update(sent(bytes)).digest().subarray(0, 9).toString('base64');

/** The files of PRECACHE in their order. @param {string} sw the text of sw.js */
export function shellFiles(sw) {
  const list = /const PRECACHE = \[([\s\S]*?)\n\];/.exec(sw)[1].replace(/^\s*\/\/.*$/gm, '');
  return [...list.matchAll(/'(\.\/[^']*)'/g)].map((m) => m[1]);
}

/**
 * sw.js with the list that fits its files. A file under config/ gets a '-': it may go out without a release (FRESH_DIR).
 * @param {string} sw @param {(file: string) => Buffer} read
 */
export function withHashes(sw, read) {
  const all = shellFiles(sw).map((path) => (path.startsWith('./config/') ? '-' : hashOf(read(path.slice(2) || 'index.html'))));
  const lines = [];
  for (let i = 0; i < all.length; i += PER_LINE) lines.push(all.slice(i, i + PER_LINE).join(' '));
  if (!BLOCK.test(sw)) throw new Error('sw.js has no "// hashes: begin" and "// hashes: end"');
  return sw.replace(BLOCK, (_, begin, end) => `${begin}const HASHES = \`\n${lines.join('\n')}\n\`.trim().split(/\\s+/);\n${end}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const file = fileURLToPath(new URL('../../sw.js', import.meta.url));
  const now = readFileSync(file, 'utf8');
  const next = withHashes(now, (f) => readFileSync(new URL(`../../${f}`, import.meta.url)));
  if (next === now) console.log(`The list in sw.js fits its ${shellFiles(now).length} files.`);
  else if (process.argv.includes('--check')) {
    console.log(`The list in sw.js does not fit the files. Run: ${COMMAND}`);
    process.exitCode = 1;
  } else {
    writeFileSync(file, next);
    console.log(`The list in sw.js is new: ${shellFiles(now).length} files. Commit sw.js.`);
  }
}

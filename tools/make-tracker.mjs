// Makes vendor/mediapipe-pose/, the only code in Momentum that others wrote (ARCHITECTURE §1 and §10 D67): Google's
// MediaPipe Pose Landmarker, which finds a body in a picture. It comes from two places, read here from this computer:
//   https://registry.npmjs.org/@mediapipe/tasks-vision/-/tasks-vision-1.4.0.tgz, unpacked (the folder `package`)
//   https://huggingface.co/litert-community/MediaPipe-PoseLandmarker-Full, its file pose_landmarker_full.task
// Run it only for another version, then take the sizes and checksums it prints into js/film/tracker.js:
//   node tools/make-tracker.mjs <package folder> <pose_landmarker_full.task>
// What it changes: the original tells Google once a minute how often and how fast it runs, with no way to switch that off,
// and Momentum sends nothing without a tap. The part that sends is taken out, and what it was given is dropped. Every
// place it changes must be there exactly once, so another version cannot slip through unread.

import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';

const VERSION = '1.4.0';
const OUT = new URL('../vendor/mediapipe-pose/', import.meta.url);
/** The originals this was written for, by their SHA-256. */
const KNOWN = {
  'vision_bundle.mjs': '17897aaa970254b67480e15e574a07eefff881b837e64e686e0b09ccd1db80e6',
  'vision_wasm_module_internal.js': '046d9379701c7dfe637daa64abfa9a7202b5600ce1ea59a8fed86a57bb7a35e7',
  'vision_wasm_module_internal.wasm': '14066d89e6339d0a5957754adb33f95e2e8b68a1276183d77dc7125e360cf48f',
  'pose_landmarker_full.task': '4eaa5eb7a98365221087693fcc286334cf0858e2eb6e15b506aa4a7ecdcec4ad',
};

const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** `text` with everything from `from` up to `to` replaced. */
function cut(text, from, to, by) {
  const a = text.indexOf(from);
  const b = text.indexOf(to, a);
  if (a < 0 || b < 0 || text.indexOf(from, a + 1) >= 0) throw new Error(`not there exactly once: ${from.slice(0, 60)}`);
  return text.slice(0, a) + by + text.slice(b);
}

/** The program without its reports to Google. */
function quiet(text) {
  // the class that sends
  let s = cut(text, 'var ah=class{constructor(){this.h="undefined"!=typeof AbortController}async send(', 'var hh=class extends ii{', '');
  // the queue that called it every 60 seconds and when the tracker closed: with an error set, nothing is put into it
  s = cut(s, '_h=class{constructor(t){this.i=[],this.u=new ah,', 'class yh{constructor(){',
    '_h=class{constructor(){this.i=[],this.error=Error("Momentum: nothing is reported")}close(){}flush(t){t?.()}};');
  s = cut(`${s.trimEnd()}\n`, '//# sourceMappingURL=', '\n', '');
  for (const gone of ['://', 'x-goog', 'setInterval', 'sendBeacon', 'XMLHttpRequest']) {
    if (s.includes(gone)) throw new Error(`still there: ${gone}`);
  }
  return `/*! MediaPipe Tasks Vision ${VERSION}, Copyright The MediaPipe Authors, Apache License 2.0 (LICENSE and NOTICE in this folder).
 * CHANGED for Momentum by tools/make-tracker.mjs: the part that reported its use to Google is taken out. See README.md. */
${s.trimEnd()}\n`;
}

const [pack, model] = process.argv.slice(2);
if (!pack || !model) throw new Error('node tools/make-tracker.mjs <package folder> <pose_landmarker_full.task>');
const meta = JSON.parse(await readFile(join(pack, 'package.json'), 'utf8'));
if (meta.version !== VERSION) throw new Error(`this is version ${meta.version}, not ${VERSION}`);

await mkdir(OUT, { recursive: true });
for (const path of [join(pack, 'vision_bundle.mjs'), join(pack, 'wasm', 'vision_wasm_module_internal.js'),
  join(pack, 'wasm', 'vision_wasm_module_internal.wasm'), model, join(pack, 'LICENSE'), join(pack, 'NOTICE')]) {
  const name = basename(path);
  let bytes = await readFile(path);
  if (KNOWN[name] && sha(bytes) !== KNOWN[name]) throw new Error(`${name} is not the one this was written for: ${sha(bytes)}`);
  if (name === 'vision_bundle.mjs') bytes = Buffer.from(quiet(bytes.toString('utf8')));
  await writeFile(new URL(name, OUT), bytes);
  console.log(name, bytes.length, sha(bytes));
}

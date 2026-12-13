// Where is the body in this picture? (4.4, ARCHITECTURE §10 D67) Google's MediaPipe Pose Landmarker finds it, the only
// code in Momentum that others wrote. It has a folder of its own (vendor/mediapipe-pose/README.md: what it is, where it
// comes from, what was taken out of it), runs on this device and has nobody left to report to.
//
// Its files are 25 MB, so they come with the first video somebody chooses and never with the app, and they stay in a cache
// of their own, which a new version of the app does not empty (sw.js empties only its own). A file is used only when its
// size and its checksum are the ones below: half a file, an empty one or one of another version is loaded again.

import { FilmError } from './camera.js';
import { pixelsPerMetre } from './track.js';

const HOME = new URL('../../vendor/mediapipe-pose/', import.meta.url);
/** The cache of these files. Not `momentum-shell-…`: those go with every release. */
export const CACHE = 'momentum-film';

/** The files as tools/make-tracker.mjs writes them: the program, its loader, its engine, the model. */
export const FILES = Object.freeze([
  { name: 'vision_bundle.mjs', size: 155388, sha: 'd8f90bfe30bad139cd1c4a43433e9062deae17135fadc519bcaf1176fd4a2c48' },
  { name: 'vision_wasm_module_internal.js', size: 336913, sha: '046d9379701c7dfe637daa64abfa9a7202b5600ce1ea59a8fed86a57bb7a35e7' },
  { name: 'vision_wasm_module_internal.wasm', size: 14754828, sha: '14066d89e6339d0a5957754adb33f95e2e8b68a1276183d77dc7125e360cf48f' },
  { name: 'pose_landmarker_full.task', size: 9398198, sha: '4eaa5eb7a98365221087693fcc286334cf0858e2eb6e15b506aa4a7ecdcec4ad' },
]);

const address = (file) => new URL(file.name, HOME).href;
const bytesOf = (files) => files.reduce((sum, f) => sum + f.size, 0);
/** What the first video loads, in MB. */
export const SIZE_MB = Math.round(bytesOf(FILES) / 1e6);

/** Whether these are exactly the bytes this version was made for. @param {Uint8Array} bytes @param {{ size: number, sha: string }} file */
export async function isWhole(bytes, { size, sha }) {
  if (bytes.byteLength !== size) return false;
  if (!globalThis.crypto?.subtle) return true;   // a page without https has none, and the app is not served that way
  const sum = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(sum, (b) => b.toString(16).padStart(2, '0')).join('') === sha;
}

/** Whether all files are on this device already; if not, the next video loads them. @returns {Promise<boolean>} */
export async function trackerIsHere() {
  try {
    if (!await caches.has(CACHE)) return false;
    const there = new Set((await (await caches.open(CACHE)).keys()).map((r) => r.url));
    return FILES.every((f) => there.has(address(f)));
  } catch {
    return false;
  }
}

/** One file from the server, whole, or a refusal after the second try. @param {(n: number) => void} onBytes bytes more, or fewer */
async function fetched(file, { signal, onBytes }) {
  let why = null;
  for (const again of ['', '&again=1']) {   // a URL of its own each time: a server in between may hold a bad answer (sw.js, 4.3.2)
    const bytes = new Uint8Array(file.size);
    let got = 0;
    try {
      const res = await fetch(`${address(file)}?v=${file.sha.slice(0, 8)}${again}`, { signal, cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      for (const reader = res.body.getReader(); ;) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes.set(value, got);   // throws when there is more than there should be
        got += value.length;
        onBytes(value.length);
      }
      if (got === file.size && await isWhole(bytes, file)) return bytes;
      throw new Error(`not the right file (${got} bytes)`);
    } catch (err) {
      if (signal.aborted) throw err;
      why = err;
      onBytes(-got);
    }
  }
  throw new FilmError('load', `${file.name}: ${why?.message}`);
}

/** All files: from their cache, and what is missing there from the server. @returns {Promise<Uint8Array[]>} in the order of FILES */
export async function trackerFiles({ signal, onStep }) {
  const cache = await globalThis.caches?.open(CACHE).catch(() => null);
  const have = new Map();
  await Promise.all(FILES.map(async (file) => {
    const hit = await cache?.match(address(file));
    const bytes = hit ? new Uint8Array(await hit.arrayBuffer()) : null;
    if (bytes && await isWhole(bytes, file)) have.set(file, bytes);
  }));
  const missing = FILES.filter((f) => !have.has(f));
  if (!missing.length) return FILES.map((f) => have.get(f));
  const all = bytesOf(missing);
  let got = 0;
  const onBytes = (n) => {
    got += n;
    onStep('load', got / all, { size: Math.max(1, Math.round(all / 1e6)) });
  };
  onBytes(0);
  const one = new AbortController();   // the rider's Stop, or one file that does not come, ends the others
  const end = () => one.abort();
  signal.addEventListener('abort', end);
  try {
    await Promise.all(missing.map(async (file) => {
      const bytes = await fetched(file, { signal: one.signal, onBytes });
      have.set(file, bytes);
      await cache?.put(address(file), new Response(bytes)).catch(() => {});   // no room: the next video loads it again
    }));
    for (const r of await cache?.keys() ?? []) if (!FILES.some((f) => address(f) === r.url)) await cache.delete(r);
  } catch (err) {
    end();
    throw err;
  } finally {
    signal.removeEventListener('abort', end);
  }
  onStep('open');
  return FILES.map((f) => have.get(f));
}

/** Code runs from the very bytes that were checked. */
async function run(bytes) {
  const url = URL.createObjectURL(new Blob([bytes], { type: 'text/javascript' }));
  try {
    return await import(url);
  } finally {
    URL.revokeObjectURL(url);
  }
}

let program = null;   // read once per page; the 24 MB beside it are let go each time

/** The model, ready to be asked. @param {Uint8Array[]} files trackerFiles() @param {object} options PoseLandmarker's own */
export async function openModel([bundle, loader, engine, model], options) {
  const binary = URL.createObjectURL(new Blob([engine], { type: 'application/wasm' }));
  try {
    program ??= { PoseLandmarker: (await run(bundle)).PoseLandmarker, start: (await run(loader)).default };
    globalThis.ModuleFactory = program.start;   // the program looks for it there, and takes it away again
    return await program.PoseLandmarker.createFromOptions({ wasmLoaderPath: '', wasmBinaryPath: binary },
      { ...options, baseOptions: { ...options.baseOptions, modelAssetBuffer: model } });
  } finally {
    URL.revokeObjectURL(binary);
  }
}

/** size: a second body that looks smaller than this share of the first is somebody farther back; metres: two bodies
 * nearer to each other than this are one, found twice; lostMs: after so long without it the followed body is chosen anew. */
export const PEOPLE = Object.freeze({ size: 0.6, metres: 0.3, lostMs: 1500 });

/**
 * One body from picture to picture: the largest one at first, then the one that is nearest to where it was.
 * @returns {(bodies: { points: object[], world: object[] }[], w: number, h: number, ms: number) =>
 *   { people: number, others: number, points: object[]|null, world: object[]|null }} w, h: the picture's pixels; people: how
 *   many are in it, about as near as the one followed; others: everybody else who was seen, however far back
 */
export function follower() {
  let last = null;
  const apart = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) / a.metre;
  return (bodies, w, h, ms) => {
    const all = bodies.map((b) => ({ ...b, metre: pixelsPerMetre(b, w, h), x: ((b.points[23].x + b.points[24].x) / 2) * w,
      y: ((b.points[23].y + b.points[24].y) / 2) * h })).filter((b) => b.metre > 0);
    if (!all.length) return { people: 0, others: 0, points: null, world: null };
    if (last && ms - last.ms > PEOPLE.lostMs) last = null;
    const miss = (b) => (last ? apart(last, b) + Math.abs(Math.log(b.metre / last.metre)) : -b.metre);
    const one = all.reduce((best, b) => (miss(b) < miss(best) ? b : best));
    last = { ...one, ms };
    const others = all.filter((b) => b !== one && apart(one, b) > PEOPLE.metres);
    return { people: 1 + others.filter((b) => b.metre >= PEOPLE.size * one.metre).length, others: others.length,
      points: one.points, world: one.world };
  };
}

/** The program numbers its pictures by their time, which may only go up; its first one is a blank one. */
const BEFORE = 1000;
let chip = 'GPU';   // the graphics chip is two to three times as fast; where it does not work, the processor does it

/**
 * The tracker for one video.
 * @param {{ signal: AbortSignal, onStep: (step: string, part?: number|null, p?: object) => void }} o onStep: 'load' with
 *   the share that is here and { size } MB while the files come, then 'open'
 * @returns {Promise<{ find: (canvas: HTMLCanvasElement, ms: number) => { people: number, others: number, points: object[]|null,
 *   world: object[]|null }, close: () => void }>} find: the body in a picture; ms: its time in the video, always later than
 *   the one before
 */
export async function openTracker({ signal, onStep }) {
  const files = await trackerFiles({ signal, onStep });
  const start = async () => {
    // both chips take the pictures in through WebGL. A browser may take that away (an app in the background, too little
    // memory), and the program then says nothing: it sees nobody any more. On a canvas of ours it can be asked
    const paper = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(1, 1) : document.createElement('canvas');
    // two bodies: it then says when there is somebody else, and gives every picture as it sees it, without evening them out
    const model = await openModel(files, { runningMode: 'VIDEO', numPoses: 2, baseOptions: { delegate: chip }, canvas: paper });
    const look = (picture, at) => {
      const seen = model.detectForVideo(picture, at);
      if ((paper.getContext('webgl2') ?? paper.getContext('webgl')).isContextLost()) throw new Error('WebGL is gone');
      return seen;
    };
    const close = () => {
      try { model.close(); } catch (err) { console.warn('[film] the tracker did not close', err); }
    };
    try {
      const blank = Object.assign(document.createElement('canvas'), { width: 64, height: 64 });
      blank.getContext('2d').fillRect(0, 0, 64, 64);
      look(blank, 1);   // the first picture takes seconds: better this one than one of the video's
      return { look, close };
    } catch (err) {
      close();
      throw err;
    }
  };
  let model;
  try {
    model = await start();
  } catch (err) {
    if (chip === 'CPU' || signal.aborted) throw new FilmError('device', err);
    chip = 'CPU';
    model = await start().catch((again) => { throw new FilmError('device', again); });
  }
  const one = follower();
  return {
    find(canvas, ms) {
      let seen;
      try {
        seen = model.look(canvas, ms + BEFORE);
      } catch (err) {
        chip = 'CPU';
        throw new FilmError('again', err);
      }
      const bodies = seen.landmarks.map((list, i) => ({ points: list.map((p) => ({ x: p.x, y: p.y, v: p.visibility })),
        world: seen.worldLandmarks[i].map((p) => ({ x: p.x, y: p.y, z: p.z })) }));
      return one(bodies, canvas.width, canvas.height, ms);
    },
    close: model.close,
  };
}

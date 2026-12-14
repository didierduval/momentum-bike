// The body tracker (4.4, ARCHITECTURE §10 D67): the only code in Momentum that others wrote. What lies in
// vendor/mediapipe-pose/ is what js/film/tracker.js expects, byte for byte; it names no address outside this app; it has
// its licence beside it; and the app never loads it by itself. Which body is followed when there are two, what happens
// when it gives up in the middle of a video, and that a picture kept for the rider's AI (4.5) is the one it looked at.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { FilmError, filmPoints, KEEP } from '../js/film/camera.js';
import { CACHE, FILES, follower, isWhole, PEOPLE, SIZE_MB, trackerIsHere } from '../js/film/tracker.js';
import { filmOf } from '../dev/film-mock.js';

const HOME = new URL('../vendor/mediapipe-pose/', import.meta.url);
const bytes = (name) => readFileSync(new URL(name, HOME));
const text = (name) => bytes(name).toString('utf8');

test('the folder holds the files the app expects, byte for byte, and nothing that is not explained', async () => {
  for (const file of FILES) {
    const b = bytes(file.name);
    assert.equal(b.length, file.size, file.name);
    assert.equal(createHash('sha256').update(b).digest('hex'), file.sha, file.name);
    assert.equal(await isWhole(new Uint8Array(b), file), true, file.name);
    assert.ok(text('README.md').includes(file.name), `${file.name} is in its README`);
  }
  assert.deepEqual(readdirSync(HOME).sort(), [...FILES.map((f) => f.name), 'LICENSE', 'NOTICE', 'README.md'].sort());
  assert.equal(SIZE_MB, 25, 'the number the help and the wait show');
  assert.match(text('LICENSE'), /Apache License\s+Version 2\.0/);
  assert.match(readFileSync(new URL('../.gitattributes', import.meta.url), 'utf8'), /^vendor\/\*\* -text$/m, 'git leaves the bytes as they are');
});

test('half a file, an empty one or another one is not used', async () => {
  const file = FILES[0];
  const good = new Uint8Array(bytes(file.name));
  assert.equal(await isWhole(good.slice(0, 1000), file), false);
  assert.equal(await isWhole(new Uint8Array(0), file), false);
  const other = good.slice();
  other[100] ^= 1;
  assert.equal(await isWhole(other, file), false, 'the same size, one bit off');
});

test('our copy reports to nobody: no address, no way of sending, no clock; and it says what was changed', () => {
  const program = text('vision_bundle.mjs');
  const loader = text('vision_wasm_module_internal.js');
  assert.match(program.slice(0, 600), /CHANGED for Momentum/);
  for (const [name, code] of [['program', program], ['loader', loader]]) {
    for (const way of ['x-goog', 'sendBeacon', 'WebSocket', 'EventSource', 'RTCPeerConnection', 'setInterval', 'sourceMappingURL', '"POST"', "'POST'"]) {
      assert.equal(code.includes(way), false, `${name}: ${way}`);
    }
  }
  assert.equal(/:\/\/|XMLHttpRequest/.test(program), false, 'the program names no address');
  // the one thing left with a host in it is the name of a kind of message, as protocol buffers spell them
  assert.deepEqual([...new Set(program.match(/[\w.]*googleapis[\w.]*/g))], ['type.googleapis.com']);
  // the loader reads its own files and has the addresses of its makers' notes in comments
  const bare = loader.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '');
  assert.deepEqual([...new Set(bare.match(/[\w.-]*:\/\/[^\s"'`]*/g))], ['file://']);
  assert.deepEqual([...new Set([...loader.matchAll(/\.open\("(\w+)"/g)].map((m) => m[1]))].sort(), ['GET', 'HEAD']);
  // the engine can only do what the loader lends it: nothing of that reaches a network. Its few addresses stand in error texts
  const engine = bytes('vision_wasm_module_internal.wasm');
  const lent = WebAssembly.Module.imports(new WebAssembly.Module(engine)).map((i) => i.name);
  assert.ok(lent.length > 100);
  assert.deepEqual(lent.filter((n) => /fetch|xhr|http|socket|sock|send|recv|beacon|url|connect/i.test(n)), []);
  const hosts = [...new Set(engine.toString('latin1').match(/https?:\/\/[\w.-]+/g))].sort();
  assert.deepEqual(hosts, ['http://go', 'http://goto', 'https://github.com', 'https://www.tensorflow.org']);
});

test('it comes only with a video: not in the shell, in a cache that a new version leaves alone, code only from checked bytes', async () => {
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  assert.equal(/vendor|mediapipe/i.test(sw), false, 'the service worker knows nothing of it');
  assert.ok(!CACHE.startsWith('momentum-shell-'));
  const js = new URL('../js/', import.meta.url);
  const naming = readdirSync(js, { recursive: true }).filter((f) => f.endsWith('.js') && /mediapipe-pose/.test(readFileSync(new URL(f.replaceAll('\\', '/'), js), 'utf8')));
  assert.deepEqual(naming.map((f) => f.replaceAll('\\', '/')), ['film/tracker.js'], 'one module loads it');
  assert.equal(await trackerIsHere(), false, 'without a cache it is not here, and asking is no error');
});

test('one body is followed from picture to picture; somebody else counts when they are about as near', () => {
  const [W, H] = [1280, 720];
  const film = filmOf('bodyweight-squat', { noise: 0, depth: 0, bias: 0, missing: 0 });
  const body = (k, { dx = 0, size = 1 } = {}) => { const f = film.frames[k]; return { world: f.world, points: f.points.map((p) => ({ ...p, x: (p.x - 0.5) * size + 0.5 + dx, y: (p.y - 0.5) * size + 0.5 })) }; };
  const left = (r) => r.points[23].x < 0.5;
  const one = follower();
  assert.deepEqual(one([], W, H, 0), { people: 0, others: 0, points: null, world: null });
  assert.equal(one([body(0, { dx: -0.2 })], W, H, 70).people, 1);
  // the other one comes in, and the model gives them in another order
  for (let k = 1; k < 20; k += 1) {
    const all = [body(k, { dx: 0.2 }), body(k, { dx: -0.2 })];
    const r = one(k % 2 ? all : all.reverse(), W, H, 70 + k * 70);
    assert.equal(r.people, 2);
    assert.ok(left(r), 'still the first one');
  }
  // for a moment only the other one is seen; then the first one is back
  assert.ok(left(one([body(20, { dx: 0.2 }), body(20, { dx: -0.2 })], W, H, 1600)));
  // the larger one at first; somebody far behind is there and does not count
  const two = follower();
  const r = two([body(0, { dx: 0.25, size: 0.4 }), body(0, { dx: -0.1 })], W, H, 0);
  assert.ok(left(r) && r.people === 1 && r.others === 1, JSON.stringify([r.people, r.others]));
  // the same body found twice is one
  assert.equal(follower()([body(0), body(0, { dx: 0.01 })], W, H, 0).people, 1);
  assert.ok(PEOPLE.size > 0.4 && PEOPLE.size < 1);
});

/** Just enough of a browser for filmPoints(): a video of two seconds that is wound forward picture by picture. */
class TwoSeconds extends EventTarget {
  #at = 0;
  videoWidth = 640;
  videoHeight = 360;
  duration = 2;
  #say(what) { queueMicrotask(() => this.dispatchEvent(new Event(what))); }
  set src(_) { this.#say('loadedmetadata'); }
  get currentTime() { return this.#at; }
  set currentTime(sec) { this.#at = Math.min(sec, 2); this.#say('seeked'); }
  setAttribute() {}
  removeAttribute() {}
  load() {}
}
/** A canvas that knows which moment of the video it shows; packing it copies that at once, as a browser does. */
function paper() {
  const canvas = { width: 0, height: 0, shows: null, setAttribute() {} };
  const g = new Proxy({ canvas, getImageData: () => ({ data: new Uint8ClampedArray(64).fill(128) }),
    drawImage: (from) => { canvas.shows = from instanceof TwoSeconds ? Math.round(from.currentTime * 1000) : from.shows; } },
  { get: (o, k) => (k in o ? o[k] : () => {}), set: () => true });
  return Object.assign(canvas, { getContext: () => g, toBlob: (done) => {
    const blob = { shows: canvas.shows, size: [canvas.width, canvas.height] };
    queueMicrotask(() => done(blob));   // this video runs through without a pause, too
  } });
}
function pretendBrowser(c) {
  globalThis.document = { createElement: (tag) => (tag === 'video' ? new TwoSeconds() : paper()), documentElement: null };
  globalThis.getComputedStyle = () => ({ getPropertyValue: () => '' });
  globalThis.createImageBitmap = async (blob) => blob;
  c.after(() => { for (const name of ['document', 'getComputedStyle', 'createImageBitmap']) delete globalThis[name]; });
}

test('a picture that is kept for the AI is the very one the tracker looked at, however the video goes on (4.5)', async (c) => {
  pretendBrowser(c);
  const body = filmOf('bodyweight-squat').frames[0];
  const read = async (keep, seen = () => ({ people: 1, others: 0, points: body.points, world: body.world })) => {
    const saw = [];
    const open = async () => ({ close() {}, find: (canvas, ms) => { saw.push(canvas.shows); return seen(ms); } });
    const film = await filmPoints(new Blob(['x']), { signal: new AbortController().signal, onStep() {}, stage: { replaceChildren() {} }, open, keep });
    return { film, saw };
  };
  const { film, saw } = await read(true);
  const with_ = film.frames.filter((f) => f.still);
  assert.ok(with_.length >= film.frames.length / KEEP.every / 2 && with_.length <= Math.ceil(film.frames.length / KEEP.every), `${with_.length} of ${film.frames.length}`);
  for (const [i, f] of film.frames.entries()) {
    assert.ok(Math.abs(saw[i] - f.t) <= 1);
    if (!f.still) continue;
    const picture = await f.still();
    assert.equal(picture.shows, saw[i], `the picture of ${f.t} ms`);
    assert.ok(picture.size[0] <= KEEP.side && picture.size[0] >= film.width, 'sharper than what the tracker looks at, not larger than the video');
  }
  assert.equal((await read(false)).film.frames.some((f) => f.still), false, 'without a key none is kept');
  assert.equal((await read(undefined)).film.frames.some((f) => f.still), false);
  const nobody = await read(true, () => ({ people: 0, others: 0, points: null, world: null }));
  assert.equal(nobody.film.frames.some((f) => f.still), false, 'no body: there is no telling where a face is');
  const two = await read(true, () => ({ people: 1, others: 1, points: body.points, world: body.world }));
  assert.equal(two.film.frames.some((f) => f.still), false, 'somebody else: that face would show');
});

test('a tracker that gives up in the middle: the video is read again from its start, once; then this device cannot do it', async (c) => {
  pretendBrowser(c);
  const read = async (...good) => {   // how many pictures each tracker does before it gives up
    const used = [];
    const open = async () => {
      const one = { pictures: 0, closed: 0, close() { one.closed += 1; }, find() {
        if (one.pictures >= good[used.length - 1]) throw new FilmError('again', new Error('WebGL is gone'));
        one.pictures += 1;
        return { people: 1, others: 0, points: null, world: null };
      } };
      used.push(one);
      return one;
    };
    const film = await filmPoints(new Blob(['x']), { signal: new AbortController().signal, onStep() {}, stage: { replaceChildren() {} }, open })
      .catch((err) => err);
    return { film, used: used.map((u) => [u.pictures, u.closed]) };
  };
  const fine = await read(Infinity);
  const all = fine.film.frames.length;
  assert.ok(all >= 30 && all <= 31, `${all} pictures of two seconds`);
  assert.deepEqual(fine.film.frames.slice(0, 3).map((f) => f.t), [0, 67, 133]);
  assert.deepEqual(fine.used, [[all, 1]]);
  const again = await read(11, Infinity);
  assert.deepEqual(again.used, [[11, 1], [all, 1]], 'the first one is closed, the second sees the whole video');
  assert.deepEqual(again.film, fine.film);
  const never = await read(11, 4, Infinity);
  assert.deepEqual([never.film instanceof FilmError, never.film.why, never.used], [true, 'device', [[11, 1], [4, 1]]]);
  // the tracker itself says nothing when the browser takes WebGL away, and sees nobody from then on: it is asked each time
  assert.match(readFileSync(new URL('../js/film/tracker.js', import.meta.url), 'utf8'), /detectForVideo\([^\n]+\n[^\n]+isContextLost\(\)/);
});

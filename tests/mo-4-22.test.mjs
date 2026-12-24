// 4.22 (ARCHITECTURE §10 D87): the person who shows the exercises. The list and the files of assets/mo/ belong together, every
// clip can start at once and is silent, and a clip stays on the figure's clock at every exercise's own tempo. What sw.js does
// with the files: tests/app-logic.test.mjs; how it looks: in the app itself (tools/look). Run: node --test tests/mo-4-22.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { CATALOGUE } from '../js/core/exercises.js';
import { MO_DIR, moFile, moFiles, moKind } from '../js/figure/mo.js';
import { figureById } from '../js/figure/poses.js';
import { figureInfo, isHoldTempo, repTimeline } from '../js/ui/figure.js';
import { MO_CACHE, MO_RULES, mayFill, saveMo, steer } from '../js/ui/mo-clip.js';

const ROOT = new URL('../', import.meta.url);
const read = (rel) => readFileSync(new URL(rel, ROOT));
const onDisk = readdirSync(new URL(MO_DIR, ROOT)).sort();
const byKind = (kind) => CATALOGUE.filter((x) => moKind(x.fig) === kind);
const bare = (address) => address.replace(`./${MO_DIR}`, '').replace(/\?.*$/, '');

/** The length of an mp4 in seconds, and its boxes in order. */
function mp4(buf) {
  const boxes = [];
  for (let at = 0; at < buf.length; at += buf.readUInt32BE(at)) boxes.push(buf.toString('latin1', at + 4, at + 8));
  const h = buf.indexOf('mvhd') + 4;
  return { boxes, seconds: buf.readUInt32BE(h + 16) / buf.readUInt32BE(h + 12), sound: buf.includes('soun'), size: [720, 720] };
}

test('the list: catalogue figures only, each once; everyone of the catalogue is in it', () => {
  const figs = new Set(CATALOGUE.map((x) => x.fig));
  const listed = moFiles().filter((f) => !/\.mp4|-[ab]\./.test(f)).map((f) => bare(f).replace('.webp', ''));
  assert.deepEqual(listed.filter((id) => !figs.has(id)), []);
  assert.equal(new Set(listed).size, listed.length);
  assert.deepEqual(CATALOGUE.filter((x) => !moKind(x.fig)).map((x) => x.id), [], 'a new exercise needs its person too, or a word here that it has none yet');
  assert.deepEqual([byKind('clip').length, byKind('held').length], [83, 29]);
  assert.equal(moKind('cx-filmed'), null, 'your own exercise');
  assert.equal(moKind(null), null);
});

test('the files: all that the list needs is there, whole and not too big, and nothing else', () => {
  const needed = CATALOGUE.flatMap((x) => ({ clip: ['clip', 'start', 'end', 'tile'], held: ['end', 'tile'] }[moKind(x.fig)] ?? []).map((what) => bare(moFile(x.fig, what))));
  assert.deepEqual(onDisk, needed.sort());
  let sum = 0;
  for (const f of onDisk) {
    const { length } = read(MO_DIR + f);
    sum += length;
    assert.ok(length > 1000 && length < (f.endsWith('.mp4') ? 350_000 : 70_000), `${f}: ${length} bytes`);
  }
  assert.ok(sum < 16e6, `${sum} bytes in all: What's new says about how much it is`);
});

test('every clip starts before it is read to its end, has no sound and lasts as long as its figure\'s loop', () => {
  for (const { fig } of byKind('clip')) {
    const m = mp4(read(MO_DIR + bare(moFile(fig, 'clip'))));
    assert.ok(m.boxes.indexOf('moov') < m.boxes.indexOf('mdat'), `${fig}: ${m.boxes}`);
    assert.equal(m.sound, false, fig);
    assert.ok(m.seconds > 0.7 && m.seconds < 13, `${fig}: ${m.seconds} s`);
  }
});

/** A clip played by steer() beside a figure's clock: a browser's video with a pace, drawn 30 times a second. */
function play(fig, tempo, length, seconds) {
  const tl = repTimeline(figureById(fig), tempo);
  let at = tl.uAt(0) * length;   // where setPhase(0) puts it
  let rate = 0;
  let jumps = 0;
  let worst = 0;
  for (let ms = 0; ms < seconds * 1000; ms += 1000 / 30) {
    const w = ms / tl.periodMs;
    const u = tl.uAt(w);
    const ahead = ((tl.uAt(w + 0.02) - u) % 1 + 1) % 1;
    const now = steer({ u, du: ahead / (0.02 * tl.periodMs / 1000), running: true, at, length });
    if (now.jump !== null) {
      if (Math.abs(now.jump - at) > 0.1) jumps += 1;   // less: it settles where the clock stands, a frame or two
      at = now.jump;
    }
    if (!now.play) rate = 0;
    else if (Math.abs(now.rate - rate) > MO_RULES.rateStep) rate = now.rate;
    assert.ok(rate === 0 || (rate >= 0.0625 && rate <= 16), `${fig}: a pace the browser refuses: ${rate}`);
    const off = Math.abs(at - u * length);
    if (ms > 1000) worst = Math.max(worst, Math.min(off, length - off));
    at = (at + rate / 30) % length;
  }
  return { jumps, worst };
}

test('a clip stays with the figure\'s clock at every exercise\'s tempo, without a jump', () => {
  for (const x of byKind('clip')) {
    const { seconds } = mp4(read(MO_DIR + bare(moFile(x.fig, 'clip'))));
    for (const tempo of [isHoldTempo(x.tempo) ? null : x.tempo, { down: 3, up: 1, hold: 2 }, { down: 1, up: 1, hold: 0 }]) {
      const { jumps, worst } = play(x.fig, tempo, seconds, 20);
      assert.equal(jumps, 0, `${x.id} at ${JSON.stringify(tempo)}: ${jumps} jumps`);
      assert.ok(worst < 0.3, `${x.id} at ${JSON.stringify(tempo)}: ${worst.toFixed(2)} s off`);
    }
  }
});

test('steer: stands where the clock stands, takes the short way round the end, never goes past it', () => {
  assert.deepEqual(steer({ u: 0.5, du: 0, running: false, at: 0, length: 4 }), { play: false, jump: 2, rate: null });
  assert.deepEqual(steer({ u: 0.5, du: 0.25, running: false, at: 2.01, length: 4 }), { play: false, jump: null, rate: null });
  assert.deepEqual(steer({ u: 0.5, du: 0, running: true, at: 2, length: 4 }), { play: false, jump: null, rate: null }, 'a pose that is held');
  const over = steer({ u: 0.01, du: 0.25, running: true, at: 3.95, length: 4 });
  assert.equal(over.jump, null);
  assert.ok(over.play && over.rate > 1, 'a moment behind the clock, across the end');
  assert.ok(steer({ u: 0.9999, du: 0, running: false, at: 0.5, length: 4 }).jump <= 3.99);
  assert.equal(steer({ u: 0.5, du: 0.25, running: true, at: 0, length: 4 }).jump, 2, 'too far off');
  assert.equal(steer({ u: 0, du: 0.012, running: true, at: 0, length: 4 }).play, false, 'slower than a browser plays');
});

test('a figure the person holds counts as held only while the person is shown', () => {
  const keep = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const look = (figures) => Object.defineProperty(globalThis, 'document', { value: { documentElement: { dataset: { figures } } }, configurable: true });
  try {
    look('person');
    assert.equal(figureInfo('cobra').hold, true);
    assert.equal(figureInfo('push-up').hold, false);
    look('simple');
    assert.equal(figureInfo('cobra').hold, false, 'the simple figure moves into the pose');
    assert.equal(figureInfo('plank').hold, true);
  } finally {
    if (keep) Object.defineProperty(globalThis, 'document', keep); else delete globalThis.document;
  }
});

test('loading ahead: not on mobile data, not with the data saver; the cache has sw.js\'s name', () => {
  assert.equal(mayFill(null), false, 'Safari and Firefox do not say: no 10 MB on a guess');
  assert.equal(mayFill({ type: 'wifi', saveData: false }), true);
  assert.equal(mayFill({ type: 'cellular' }), false);
  assert.equal(mayFill({ type: 'wifi', saveData: true }), false);
  const sw = String(read('sw.js'));
  assert.ok(sw.includes(`const MO_CACHE = '${MO_CACHE}';`) && sw.includes(`const MO_DIR = '${MO_DIR}';`));
  assert.ok(!sw.includes(`'./${MO_DIR}`), 'no clip in PRECACHE: an update would download them all');
});

test('loading ahead: what the rider sees, still or moving; a lost file comes last, no room ends it at the first', async () => {
  assert.deepEqual(moFiles(['push-up', 'cobra', 'cx-filmed', 'push-up']).map(bare), ['push-up.webp', 'push-up-a.webp', 'push-up.mp4', 'cobra.webp', 'cobra-b.webp']);
  assert.deepEqual(moFiles(['push-up', 'cobra'], true).map(bare), ['push-up.webp', 'push-up-a.webp', 'push-up-b.webp', 'cobra.webp', 'cobra-b.webp']);
  const names = ['caches', 'navigator', 'location', 'fetch', 'setTimeout'];
  const keep = names.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]);
  const put = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  let asked, stored, room, lost;
  const start = (more) => { asked = []; stored = new Set(); room = true; lost = {}; more?.(); };
  put('caches', { open: async () => ({ keys: async () => [...stored].map((url) => ({ url })), match: async (f) => stored.has(new URL(f, location.href).href) || undefined }) });
  put('navigator', { serviceWorker: { controller: {} } });
  put('location', { href: 'https://example.test/' });
  put('setTimeout', (go) => { queueMicrotask(go); return 0; });
  put('fetch', async (file) => {
    asked.push(bare(file));
    if (lost[bare(file)]-- > 0) return { ok: false, status: 404 };
    if (room) stored.add(new URL(file, location.href).href);
    return { ok: true, blob: async () => ({ size: 9 }) };
  });
  try {
    start(() => { lost = { 'push-up-a.webp': 1 }; });
    assert.equal(await saveMo(['push-up', 'cobra']), 5);
    assert.deepEqual(asked, ['push-up.webp', 'push-up-a.webp', 'push-up.mp4', 'cobra.webp', 'cobra-b.webp', 'push-up-a.webp']);
    asked = [];
    assert.equal(await saveMo(['push-up', 'cobra']), 0);
    assert.deepEqual(asked, [], 'all there');
    start(() => { lost = { 'push-up.webp': 99 }; });
    assert.equal(await saveMo(['push-up', 'cobra']), 4, 'one file nobody has takes the others nothing');
    assert.equal(asked.filter((f) => f === 'push-up.webp').length, 1 + MO_RULES.misses);
    start(() => { room = false; });
    assert.equal(await saveMo(), 0);
    assert.equal(asked.length, 1, 'nothing is kept: no second download at every start');
  } finally {
    for (const [name, was] of keep) if (was) Object.defineProperty(globalThis, name, was); else delete globalThis[name];
  }
});

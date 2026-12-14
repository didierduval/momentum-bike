// A video as the points of a body (4.4, ARCHITECTURE §10 D67): opens the file the rider chose, lets it run without sound
// and asks js/film/tracker.js about fifteen pictures of every second where the body is; js/film/index.js makes an exercise
// of the answer. The video runs in the sheet, where the rider sees it with the body that was found drawn over it: a
// browser gives a video that is not on the page only now and then a picture. Each one is drawn small on a canvas first,
// for the tracker to look at and to measure the light. Nothing of the video is kept, and it goes nowhere.
//
// A phone that needs longer for a picture gets a slower video, so every one sees about as many pictures. Where a video
// does not run (a browser that will not start it, or no pictures coming), it is wound forward picture by picture.

/** fps: pictures a second of the video that are looked at; maxSec: more of it than this is not (js/film/track.js);
 * side: the longer side of the small picture; a wait longer than openMs or stallMs is none that ends by itself. */
export const READ = Object.freeze({ fps: 15, maxSec: 90, side: 720, openMs: 20000, stallMs: 4000, lightEvery: 5,
  slowest: 0.25, fastest: 2 });

/** The pictures kept for the rider's AI while the video is read (4.5, js/film/stills.js), in memory only. side: the longer
 * side, px; every: one of so many that are looked at; waiting: while so many are still being packed, the next ones are left out. */
export const KEEP = Object.freeze({ side: 1080, every: 2, waiting: 6, quality: 0.9 });

/** Why a video gives no points: 'open' (not one this device can play), 'load' (the tracker's files did not come), 'device'
 * (the tracker does not run here) or 'again' (it gave up in the middle: filmPoints() starts the video over, once). */
export class FilmError extends Error {
  /** @param {'open'|'load'|'device'|'again'} why @param {unknown} [cause] */
  constructor(why, cause) {
    super(`film: ${why}`, cause === undefined ? undefined : { cause });
    this.name = 'FilmError';
    this.why = why;
  }
}

/** The first of some events, or a refusal: an error of the video, too long a wait, the rider's Stop. */
function once(el, types, { signal, ms, why = 'open' }) {
  return new Promise((resolve, reject) => {
    const offs = [];
    const end = (fn, v) => {
      for (const off of offs) off();
      fn(v);
    };
    const on = (target, type, fn) => {
      target.addEventListener(type, fn);
      offs.push(() => target.removeEventListener(type, fn));
    };
    for (const type of types) on(el, type, () => end(resolve, type));
    on(el, 'error', () => end(reject, new FilmError(why, el.error?.message)));
    on(signal, 'abort', () => end(reject, new FilmError('open', 'stopped')));
    const timer = setTimeout(() => end(reject, new FilmError(why, 'too long')), ms);
    offs.push(() => clearTimeout(timer));
    if (signal.aborted) end(reject, new FilmError('open', 'stopped'));
  });
}

/**
 * The size of the small picture: the longer side at most `side`, even numbers.
 * @param {number} w @param {number} h @param {number} [side] @returns {[number, number]}
 */
export function smallSize(w, h, side = READ.side) {
  const k = Math.min(1, side / Math.max(w, h));
  return [w, h].map((v) => Math.max(2, 2 * Math.round((v * k) / 2)));
}

/**
 * How fast the video may run so that `fps` pictures of each of its seconds can be looked at.
 * @param {number} ms what one picture takes @returns {number}
 */
export function paceFor(ms, { fps, slowest, fastest } = READ) {
  const rate = 1000 / fps / Math.max(1, ms + 6);
  return Math.min(fastest, Math.max(slowest, Math.round(rate * 20) / 20));
}

/**
 * The speed of the video while it is read: paceFor() what its pictures take, and slower while some of them are left out
 * on the way (a phone that cannot unpack a large video that fast).
 * @returns {(ms: number, gap: number) => number} ms: what the last picture took; gap: seconds of the video since the one before it
 */
export function pacer(read = READ) {
  let cost = 40;
  let share = 1;
  return (ms, gap) => {
    cost += 0.15 * (ms - cost);
    share = gap > 1.6 / read.fps ? Math.max(0.3, share * 0.9) : Math.min(1, share * 1.02);
    return Math.min(read.fastest, Math.max(read.slowest, paceFor(cost, read) * share));
  };
}

/** The lines of a body over the video, for the rider to see that it was found. */
const LINES = Object.freeze([[11, 12], [11, 23], [12, 24], [23, 24], [11, 13], [13, 15], [12, 14], [14, 16], [23, 25], [25, 27],
  [24, 26], [26, 28], [27, 31], [28, 32], [7, 8]]);
function drawBody(g, points, colour) {
  const { width, height } = g.canvas;
  g.clearRect(0, 0, width, height);
  if (!points) return;
  const at = (i) => [points[i].x * width, points[i].y * height];
  const seen = (i) => points[i].v >= 0.4;
  g.save();
  g.lineWidth = Math.max(3, height / 110);
  g.lineCap = 'round';
  g.strokeStyle = colour;
  g.beginPath();
  for (const [a, b] of LINES) {
    if (!seen(a) || !seen(b)) continue;
    g.moveTo(...at(a));
    g.lineTo(...at(b));
  }
  g.stroke();
  g.restore();
}

/**
 * @param {Blob} file a video @param {{ signal: AbortSignal, onStep: (step: string, part?: number|null, p?: object) => void,
 *   stage: HTMLElement, keep?: boolean, open?: (o: object) => Promise<object> }} o stage: where the video runs; keep: some
 *   pictures too, for the rider's AI (KEEP); open: another tracker (the tests)
 * @returns {Promise<{ width: number, height: number, frames: object[] }>} a film as js/film/track.js reads it; a kept
 *   picture is its frame's `still`, a function that unpacks it: () => Promise<ImageBitmap>
 */
export async function filmPoints(file, { signal, onStep, stage, keep = false, open = null }) {
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  let tracker = null;
  try {
    Object.assign(video, { muted: true, playsInline: true, preload: 'auto', src: url });
    video.setAttribute('aria-hidden', 'true');
    await once(video, ['loadedmetadata'], { signal, ms: READ.openMs });
    if (!(video.videoWidth > 0)) throw new FilmError('open', 'no picture');
    const start = open ?? await theTracker();
    for (let second = false; ; second = true) {
      tracker = await start({ signal, onStep });
      if (signal.aborted) throw new FilmError('open', 'stopped');
      try {
        return await follow(video, tracker, { signal, onStep, stage, keep });
      } catch (err) {
        if (err?.why !== 'again') throw err;
        if (second) throw new FilmError('device', err);
        tracker.close();
        tracker = null;
        const there = once(video, ['seeked'], { signal, ms: READ.openMs });
        video.currentTime = 0;
        await there;
      }
    }
  } finally {
    tracker?.close();
    video.removeAttribute('src');
    video.load();   // lets go of the file
    URL.revokeObjectURL(url);
  }
}

/**
 * Keeps pictures of a canvas, packed small. The canvas is copied at once; packing it takes a moment longer.
 * @param {HTMLCanvasElement} canvas @returns {() => (() => Promise<ImageBitmap>)|null} keep what it shows now; null: too
 *   many are being packed
 */
function keeper(canvas) {
  let waiting = 0;
  return () => {
    if (waiting >= KEEP.waiting) return null;
    waiting += 1;
    const packed = new Promise((resolve) => {
      canvas.toBlob((blob) => {
        waiting -= 1;
        resolve(blob);
      }, 'image/jpeg', KEEP.quality);
    });
    return async () => createImageBitmap(await packed);
  };
}

/** The part that finds a body in a picture, which loads what it needs with the first video. */
async function theTracker() {
  try {
    return (await import('./tracker.js')).openTracker;
  } catch (err) {
    throw new FilmError('load', err);
  }
}

async function follow(video, tracker, { signal, onStep, stage, keep }) {
  const [width, height] = smallSize(video.videoWidth, video.videoHeight);
  const paper = (w = width, high = height) => Object.assign(document.createElement('canvas'), { width: w, height: high });
  const canvas = paper();
  // A kept picture is the very one the tracker looks at: both come from this one look at the video. Asked for a picture
  // again later, by its time, a phone said "there" and handed over another one (4.4.0): the disc lay beside the face
  const sharp = keep ? paper(...smallSize(video.videoWidth, video.videoHeight, KEEP.side)).getContext('2d') : null;
  const kept = sharp && keeper(sharp.canvas);
  const g = canvas.getContext('2d');
  const lines = paper().getContext('2d');
  const dim = Object.assign(document.createElement('canvas'), { width: 32, height: 18 }).getContext('2d', { willReadFrequently: true });
  const colour = getComputedStyle(document.documentElement).getPropertyValue('--c-brand').trim() || '#19b5a5';
  lines.canvas.setAttribute('aria-hidden', 'true');
  stage.replaceChildren(video, lines.canvas);
  stage.hidden = false;
  const until = Math.min(READ.maxSec, Number.isFinite(video.duration) ? video.duration : READ.maxSec);
  const frames = [];
  const faster = pacer();
  let light = 0.5;
  let rate = 1;
  let last = -1;

  /** Look at the picture that is there now, if it is a new one. @param {number} sec its time in the video */
  const look = (sec) => {
    if (sec <= last + 0.55 / READ.fps || sec > until) return;
    const t0 = performance.now();
    if (sharp) sharp.drawImage(video, 0, 0, sharp.canvas.width, sharp.canvas.height);
    g.drawImage(sharp ? sharp.canvas : video, 0, 0, width, height);
    if (frames.length % READ.lightEvery === 0) light = brightness(dim, canvas);
    const ms = Math.round(sec * 1000);
    const seen = tracker.find(canvas, ms);
    // without points there is no telling where the face is, and somebody else's would show
    const still = kept && seen.points && !seen.others && frames.length % KEEP.every === 0 ? kept() : null;
    drawBody(lines, seen.points, colour);
    if (frames.length) rate = faster(performance.now() - t0, sec - last);   // the first one also wakes the model
    last = sec;
    frames.push({ t: ms, light, people: seen.people, others: seen.others, points: seen.points, world: seen.world, ...(still && { still }) });
    onStep('read', Number.isFinite(video.duration) ? sec / until : null);
  };

  if (await running(video, { look, until, signal, pace: () => rate })) return { width, height, frames };
  for (let sec = Math.max(0, last + 1 / READ.fps); sec < until; sec += 1 / READ.fps) {
    const there = once(video, ['seeked'], { signal, ms: READ.openMs });
    video.currentTime = sec;
    await there;
    if (video.currentTime < sec - 0.5 / READ.fps) break;   // past its end: the last picture again
    look(sec);
  }
  return { width, height, frames };
}

/** 0 (black) to 1 of a small copy of the picture. */
function brightness(g, canvas) {
  const { width, height } = g.canvas;
  g.drawImage(canvas, 0, 0, width, height);
  const { data } = g.getImageData(0, 0, width, height);
  let sum = 0;
  for (let i = 0; i < data.length; i += 4) sum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  return sum / (data.length / 4) / 255;
}

/**
 * Let the video run to its end and look at its pictures as they come.
 * @returns {Promise<boolean>} false: it does not run here, or no more pictures came
 */
async function running(video, { look, until, signal, pace }) {
  if (typeof video.requestVideoFrameCallback !== 'function') return false;
  return new Promise((resolve, reject) => {
    let heard = performance.now();
    let done = false;
    const end = (fn, v) => {
      if (done) return;
      done = true;
      clearInterval(watch);
      signal.removeEventListener('abort', stopped);
      video.pause();
      fn(v);
    };
    const stopped = () => end(reject, new FilmError('open', 'stopped'));
    // a page in the background gets no pictures: it waits, and goes on when the rider is back
    const watch = setInterval(() => {
      if (document.hidden) { heard = performance.now(); return; }
      if (video.ended || video.currentTime >= until) end(resolve, true);
      else if (video.paused) video.play().catch(() => end(resolve, false));
      else if (performance.now() - heard > READ.stallMs) end(resolve, false);
    }, 250);
    const next = () => video.requestVideoFrameCallback((now, meta) => {
      if (done) return;
      heard = performance.now();
      try {
        look(meta.mediaTime);
      } catch (err) {
        end(reject, err);
        return;
      }
      heard = performance.now();
      if (Math.abs(pace() - video.playbackRate) > 0.1) video.playbackRate = pace();
      if (meta.mediaTime >= until) end(resolve, true);
      else next();
    });
    signal.addEventListener('abort', stopped);
    next();
    video.play().catch(() => end(resolve, false));
  });
}

// The clips and pictures of the person who shows the exercises (4.22, ARCHITECTURE §10 D87, UX_SPEC §7.95): loading them, and
// keeping a clip in step with the figure's clock. js/ui/figure.js draws with it; which exercises have one: js/figure/mo.js.
// A clip is fetched whole and played from memory: it loops and jumps without the server, and there are no parts for sw.js to
// answer. sw.js keeps every file in a cache of its own; saveMo fills that ahead of time.

import { moFile, moFiles } from '../figure/mo.js';

export const MO_RULES = Object.freeze({
  keep: 6,           // clips kept in memory
  minRate: 0.0625,   // the slowest a browser plays; slower than that is a pause
  maxRate: 4,
  rateStep: 0.09,    // a smaller change of pace is not worth telling the browser
  jumpS: 0.3,        // further off than this: jump there; closer: a little faster or slower
  stillS: 0.04,      // a clip that stands still may be this far off
  againMs: 700,      // a clip that did not come is asked for once more after this
  showMs: 6000,      // a clip that is here and shows nothing after this never will
  misses: 4,         // loading ahead gives up after so many lost files in a row, each after a longer wait
  missMs: 3000,
});

/**
 * What a clip has to do so that it shows the moment the figure's clock is at.
 * @param {{ u: number, du: number, running: boolean, at: number, length: number }} now u: the phase it should show, in
 *   [0, 1); du: phases a second; at and length: the clip's moment and length in seconds
 * @returns {{ play: boolean, jump: number|null, rate: number|null }} jump: seconds to go to, or null; rate: null when it stands
 */
export function steer({ u, du, running, at, length }) {
  const to = Math.min(u * length, length - 0.01);
  let off = to - at;
  if (off > length / 2) off -= length;
  else if (off < -length / 2) off += length;
  if (!running || !(du > 0)) return { play: false, jump: Math.abs(off) > MO_RULES.stillS ? to : null, rate: null };
  const far = Math.abs(off) > MO_RULES.jumpS;
  const rate = du * length + (far ? 0 : off * 1.5);
  if (rate < MO_RULES.minRate) return { play: false, jump: far ? to : null, rate: null };
  return { play: true, jump: far ? to : null, rate: Math.max(MO_RULES.minRate, Math.min(MO_RULES.maxRate, Math.round(rate * 20) / 20)) };
}

const blobs = new Map();   // address → the clip, the latest last

const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/** A file, whole. Throws when it does not come or is empty. @param {string} url @returns {Promise<Blob>} */
async function fetchWhole(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const blob = await response.blob();
  if (!blob.size) throw new Error('empty');
  return blob;
}

async function clipBlob(url) {
  let blob = blobs.get(url);
  blobs.delete(url);
  // one lost connection is no reason for the simple figure: once more, a moment later
  blob ??= new Blob([await fetchWhole(url).catch(() => wait(MO_RULES.againMs).then(() => fetchWhole(url)))], { type: 'video/mp4' });
  blobs.set(url, blob);
  while (blobs.size > MO_RULES.keep) blobs.delete(blobs.keys().next().value);
  return blob;
}

/**
 * A clip or a held picture, ready to show. Rejects when it does not come or this browser cannot show it.
 * @param {Document} doc
 * @param {string} figId
 * @param {'clip'|'held'} kind
 * @returns {Promise<{ el: HTMLElement, draw: (u: number, du: number, running: boolean) => void, pause: () => void,
 *   stop: () => void }>}
 */
export async function openMo(doc, figId, kind) {
  if (kind === 'held') {
    const img = doc.createElement('img');
    img.alt = '';
    img.src = moFile(figId, 'end');
    await img.decode();
    return { el: img, draw() {}, pause() {}, stop() {} };
  }
  const url = URL.createObjectURL(await clipBlob(moFile(figId, 'clip')));
  const video = doc.createElement('video');
  const stop = () => {
    video.pause();
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  };
  // silent, inside the page, no player of the browser's own around it
  video.muted = true;
  for (const [k, v] of [['muted', ''], ['playsinline', ''], ['loop', ''], ['disablepictureinpicture', ''], ['disableremoteplayback', ''],
    ['preload', 'auto'], ['tabindex', '-1'], ['aria-hidden', 'true']]) video.setAttribute(k, v);
  let late = null;
  try {
    await new Promise((resolve, reject) => {
      late = setTimeout(() => reject(new Error('the clip shows nothing')), MO_RULES.showMs);
      video.addEventListener('loadeddata', resolve, { once: true });
      video.addEventListener('error', () => reject(new Error('the clip cannot be shown')), { once: true });
      video.src = url;
      video.load();
      // an iPhone loads no picture before a clip plays, and Android's WebView shows a play sign of its own until then
      video.play()?.catch((err) => { if (err?.name === 'NotAllowedError') reject(err); });
    });
    video.pause();
    video.currentTime = 0;
    if (!(video.duration > 0)) throw new Error('the clip has no length');
  } catch (err) {
    stop();
    throw err;
  } finally {
    clearTimeout(late);
  }
  const mo = {
    el: video,
    /** Called when the browser does not let the clip play (a phone that saves power). */
    onRefused: null,
    draw(u, du, running) {
      const next = steer({ u, du, running, at: video.currentTime, length: video.duration });
      if (next.jump !== null && !video.seeking) video.currentTime = next.jump;
      if (!next.play) {
        if (!video.paused) video.pause();
        return;
      }
      if (Math.abs(video.playbackRate - next.rate) > MO_RULES.rateStep) video.playbackRate = next.rate;
      if (video.paused) video.play().catch((err) => { if (err?.name === 'NotAllowedError') mo.onRefused?.(); });
    },
    pause() { video.pause(); },
    stop,
  };
  return mo;
}

/**
 * Whether loading every exercise ahead is welcome: not on mobile data, not with the phone's data saver on, and not where the
 * browser does not say (Safari, Firefox): there each workout loads its own. @param {any} [net]
 */
export const mayFill = (net = globalThis.navigator?.connection) => !!net && net.saveData !== true && net.type !== 'cellular';

/** The cache sw.js keeps the files in (its MO_CACHE). */
export const MO_CACHE = 'momentum-mo-1';

/**
 * Load files ahead, one after the other, so that they are there without internet: a workout's when it starts, all of them after
 * the app has started. What is there already is not asked for again; a lost file comes last, and where nothing is kept (no
 * room) the first one ends it.
 * @param {Iterable<string>} [figs] figure ids; all when left out
 * @param {{ still?: boolean }} [opts] still: the rider sees still pictures, so these instead of the clips
 * @returns {Promise<number>} how many came
 */
export async function saveMo(figs, { still = false } = {}) {
  let n = 0;
  try {
    if (!globalThis.caches || !globalThis.navigator?.serviceWorker?.controller) return 0;   // nobody there who keeps them
    const cache = await caches.open(MO_CACHE);
    const here = new Set((await cache.keys()).map((r) => r.url));
    const files = moFiles(figs, still).filter((file) => !here.has(new URL(file, globalThis.location.href).href));
    for (let i = 0, misses = 0; i < files.length; i += 1) {
      try {
        await fetchWhole(files[i]);
        if (!(await cache.match(files[i]))) break;
        n += 1;
        misses = 0;
      } catch {
        misses += 1;
        if (misses >= MO_RULES.misses) break;   // no internet: at the next start
        await wait(MO_RULES.missMs * misses);
        files.push(files[i]);
      }
    }
  } catch (err) {
    console.warn('[mo] nothing is loaded ahead', err);
  }
  return n;
}

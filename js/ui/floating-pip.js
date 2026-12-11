// Floating numbers (1.5, experimental; UX_SPEC §7.33, ARCHITECTURE §10 D29): the picture-in-picture side of
// js/ui/floating.js. Inside the rider's tap a 480 × 270 canvas is streamed (canvas.captureStream()) into a muted
// <video> in a hidden holder, and video.requestPictureInPicture() floats it over other apps. It redraws on recorder
// samples and bike / strap notifications as well as a 1 s timer — Chrome starves a hidden page's timers (D13), not its
// notifications — and closes when the ride ends, the rider closes the window, or Momentum moves to another window.
// Also builds the ride menu's row. Browser-only, but nothing runs at import time (Node imports it through
// live-sheets.js and app.js; tests/floating.test.mjs drives it with fakes).

import * as dom from './dom.js';
import { t } from './strings.js';
import {
  FLOAT_RULES, bikeStale, checkDue, drawFloat, floatEnds, floatFrame, floatMenuRow, floatPalette, floatSupport,
  rootTokenReader, shouldDraw,
} from './floating.js';

let session = null;           // the floating window of this page, or null
let pending = null;           // { cancelled, promise } while a start runs
let lastStop = null;          // why the last window closed (tests, debugging)
const watchers = new Set();   // ride-menu rows following on / off

const isActive = (state) => state === 'riding' || state === 'paused';

function safe(fn, ...args) {
  if (typeof fn !== 'function') return undefined;
  try {
    return fn(...args);
  } catch (err) {
    console.error('[floating] failed', err);
    return undefined;
  }
}

/**
 * Feature probes of this browser (UX §7.33): document.pictureInPictureEnabled, HTMLVideoElement#requestPictureInPicture
 * and HTMLCanvasElement#captureStream.
 * @param {object} [win] the browser globals (tests pass fakes)
 * @returns {{ ok: boolean, reason: null|'pip'|'capture' }}
 */
export function floatSupported(win = globalThis) {
  return floatSupport({
    pipEnabled: win?.document?.pictureInPictureEnabled === true,
    requestPip: typeof win?.HTMLVideoElement?.prototype?.requestPictureInPicture === 'function',
    captureStream: typeof win?.HTMLCanvasElement?.prototype?.captureStream === 'function',
  });
}

/** Whether the floating window is up. */
export function isFloating() {
  return session !== null;
}

/**
 * State for the ride menu, Diagnostics and tests.
 * @returns {{ active: boolean, starting: boolean, lastStop: string|null }}
 */
export function floatState() {
  return { active: session !== null, starting: pending !== null && !pending.cancelled, lastStop };
}

/**
 * Follow the window going up or down (the ride menu's row while the menu is open).
 * @param {(active: boolean) => void} fn
 * @returns {() => void} unsubscribe
 */
export function onFloatChange(fn) {
  watchers.add(fn);
  return () => { watchers.delete(fn); };
}

function notify() {
  for (const fn of [...watchers]) safe(fn, session !== null);
}

/**
 * Float the numbers (UX §7.33). Call it inside the rider's tap: picture-in-picture needs the gesture (Chrome keeps
 * it 5 s), and the start waits at most FLOAT_RULES.firstFrameMs for the video's first frame. Resolves true when the
 * window is up (or already was), false when this browser can't, no ride is active, the start was called off, or the
 * window didn't open (then the error toast float.failed).
 * @param {object} ctx app context: recorder, bike, hrm, settings, events, ui
 * @param {{ win?: object }} [deps] the browser globals (tests pass fakes)
 * @returns {Promise<boolean>}
 */
export function startFloating(ctx, { win = globalThis } = {}) {
  if (session) return Promise.resolve(true);
  if (pending && !pending.cancelled) return pending.promise;
  const job = { cancelled: false, promise: null };
  pending = job;
  job.promise = open(ctx, win, job).catch((err) => {
    console.error('[floating] start failed', err);
    return false;
  }).finally(() => {
    if (pending === job) pending = null;
    notify();
  });
  notify();
  return job.promise;
}

/**
 * Close the floating window — the menu's Stop, the end of the ride, Momentum moving to another window; the window's
 * own close arrives as leavepictureinpicture. Quiet (no toast). A start still running is called off.
 * @param {string} [reason] 'menu' | 'ride-end' | 'closed' | 'lock' | …
 * @returns {boolean} whether a window or a start was stopped
 */
export function stopFloating(reason = 'stop') {
  let stopped = false;
  if (pending && !pending.cancelled) {
    pending.cancelled = true;
    stopped = true;
  }
  const s = session;
  if (s) {
    session = null;
    s.dead = true;
    for (const off of s.offs.splice(0)) safe(off);
    safe(() => s.win.clearInterval?.(s.timer));
    safe(() => s.video.removeEventListener('leavepictureinpicture', s.onLeave));
    safe(() => s.video.removeEventListener('pause', s.onPause));
    exitPip(s);
    teardown(s);
    stopped = true;
  }
  if (stopped) {
    lastStop = reason;
    notify();
  }
  return stopped;
}

/**
 * The ride menu's row (UX §5.2.9, §7.33): a list-row button that floats the numbers inside its tap, reads "Stop
 * floating numbers" while the window is up or opening, and is disabled with the reason where the browser can't (the
 * reason stays readable: `.list-row--na`). The menu closes first, as for Lock screen. Marked `data-chooser`, so the
 * ride screen's full screen at the next tap (UX §7.11) leaves this tap alone: its requestFullscreen() would use up the
 * tap's user activation, and requestPictureInPicture() would then be refused.
 * @param {object} ctx app context
 * @param {{ close?: (reason?: string) => void, win?: object }} [opts]
 * @returns {{ row: HTMLButtonElement, sync: () => void, dispose: () => void }}
 */
export function floatingRow(ctx, { close = () => {}, win = globalThis } = {}) {
  const titleEl = dom.h('span', { class: 'list-row__title' });
  const subEl = dom.h('span', { class: 'list-row__sub' });
  const row = dom.h('button', { class: 'list-row', type: 'button', 'data-chooser': 'true' },
    dom.icon('external', 'list-row__ic'), dom.h('span', { class: 'list-row__main' }, titleEl, subEl));
  const busy = () => session !== null || (pending !== null && !pending.cancelled);
  const sync = () => {
    const r = floatMenuRow({ support: floatSupported(win), active: busy() });
    const title = t(r.title);
    const sub = r.sub ? t(r.sub) : '';
    if (titleEl.textContent !== title) titleEl.textContent = title;
    if (subEl.textContent !== sub) subEl.textContent = sub;
    subEl.hidden = !sub;
    row.disabled = r.disabled;
    row.classList.toggle('list-row--na', r.disabled);
  };
  row.addEventListener('click', () => {
    if (row.disabled) return;
    const on = busy();
    safe(close, 'floating');
    if (on) stopFloating('menu');
    else startFloating(ctx, { win });   // inside this tap: picture-in-picture needs the rider's gesture
  });
  const off = onFloatChange(sync);
  sync();
  return { row, sync, dispose: off };
}

// ---- the window ---------------------------------------------------------------------------------------------------

async function open(ctx, win, job) {
  const rec = ctx?.recorder;
  if (!floatSupported(win).ok || !win?.document?.body || !isActive(rec?.state)) return false;
  const s = shell(ctx, win);
  try {
    build(s);
    s.update('start', true);                                  // the first frame, now that the stream listens
    // one 2 s budget for play() and the first frame together, well inside the tap's 5 s of user activation
    const deadline = now(win) + FLOAT_RULES.firstFrameMs;
    await settle(safe(() => s.video.play()), FLOAT_RULES.firstFrameMs, win);
    await firstFrame(s.video, Math.max(0, deadline - now(win)), win);
    if (job.cancelled || !isActive(rec.state)) {
      teardown(s);
      return false;
    }
    await s.video.requestPictureInPicture();
    if (job.cancelled || !isActive(rec.state)) {
      exitPip(s);
      teardown(s);
      return false;
    }
  } catch (err) {
    console.warn('[floating] the floating window did not open', err);
    teardown(s);                                              // whatever build() got to: tracks stopped, holder gone
    if (!job.cancelled) toast(ctx, t('float.failed'), { kind: 'error' });
    return false;
  }
  session = s;
  listen(s);
  s.update('state', true);
  toast(ctx, t('float.on'));
  return true;
}

/** A window's state before anything is made: the ride's frozen big number and sources, the dark palette. */
function shell(ctx, win) {
  const doc = win.document;
  const rec = ctx.recorder;
  const s = {
    ctx, win, doc, canvas: null, g: null, stream: null, video: null, holder: null, dead: false, offs: [], timer: 0,
    onLeave: null, onPause: null, palette: floatPalette(tokenReader(doc)), hero: safe(() => rec.slots?.hero) ?? null,
    sources: safe(() => rec.sources) ?? {}, key: '', drawnAt: -Infinity, checkedAt: -Infinity, replayAt: -Infinity,
  };
  s.update = (trigger, force = false, stats = null) => update(s, trigger, force, stats);
  return s;
}

/** Canvas → stream → muted video, in a hidden holder at the end of <body> (out of flow, aria-hidden). */
function build(s) {
  const { doc } = s;
  const { width, height } = FLOAT_RULES;
  s.canvas = doc.createElement('canvas');
  s.canvas.width = width;
  s.canvas.height = height;
  s.g = s.canvas.getContext('2d', { alpha: false });
  if (!s.g) throw new Error('no 2d context');
  s.stream = s.canvas.captureStream();                     // no frame rate: one frame each time the canvas is drawn
  s.video = doc.createElement('video');
  s.video.muted = true;
  s.video.defaultMuted = true;
  s.video.playsInline = true;
  s.video.setAttribute('muted', '');
  s.video.setAttribute('playsinline', '');
  s.video.srcObject = s.stream;
  s.holder = doc.createElement('div');
  s.holder.className = 'float-src';
  s.holder.setAttribute('aria-hidden', 'true');
  s.holder.append(s.canvas, s.video);
  doc.body.append(s.holder);
}

/** The dark tokens from the stylesheet's :root rule (the colour-blind zone fills when chosen, 1.5 UX §7.35); the
 *  painted ones of <html> when it can't be read. */
function tokenReader(doc) {
  const fromSheet = safe(() => rootTokenReader(doc.styleSheets, { zones: doc.documentElement?.dataset?.zones ?? null }));
  if (fromSheet) return fromSheet;
  const cs = safe(() => doc.defaultView?.getComputedStyle?.(doc.documentElement));
  return (name) => cs?.getPropertyValue?.(name) ?? '';
}

function now(win) {
  return safe(() => win.performance?.now?.()) ?? Date.now();
}

function update(s, trigger, force = false, stats = null) {
  if (s.dead) return;
  const at = now(s.win);
  if (!force && !checkDue(trigger, at - s.checkedAt)) return;
  s.checkedAt = at;
  const { ctx } = s;
  let st = stats;
  if (!st) {
    try {
      st = ctx.recorder.stats();
    } catch (err) {
      console.error('[floating] stats failed', err);
      return;
    }
  }
  const frame = floatFrame(st, {
    units: ctx.settings?.units, sources: s.sources, hero: s.hero,
    metrics: ctx.settings?.display?.float ?? null,   // 3.15 (D58): the rider's numbers (a change shows at once)
    stale: bikeStale({ state: ctx.bike?.state ?? null, dataAgeSec: st?.dataAgeSec ?? null }),
  });
  if (!shouldDraw({ changed: frame.key !== s.key, sinceMs: at - s.drawnAt, force })) return;
  try {
    drawFloat(s.g, frame, s.palette);
  } catch (err) {
    console.error('[floating] draw failed', err);
    return;
  }
  s.key = frame.key;
  s.drawnAt = at;
}

/** Redraw on samples, state changes, notifications, settings (units) and a 1 s timer; close with the ride. */
function listen(s) {
  const { ctx, video, win } = s;
  const on = (src, type, fn) => {
    const off = safe(() => src?.on?.(type, fn));
    if (typeof off === 'function') s.offs.push(off);
  };
  on(ctx.recorder, 'sample', (p) => {
    let st = null;
    try { st = p?.stats ?? null; } catch { st = null; }
    s.update('sample', false, st);
  });
  on(ctx.recorder, 'state', (p) => {
    const state = typeof p === 'string' ? p : p?.state ?? ctx.recorder?.state ?? null;
    if (floatEnds(state)) stopFloating('ride-end');
    else s.update('state', true);
  });
  on(ctx.bike, 'data', () => s.update('data'));
  on(ctx.hrm, 'data', () => s.update('data'));
  on(ctx.events, 'settings', () => s.update('settings', true));
  s.timer = safe(() => win.setInterval(() => s.update('timer'), FLOAT_RULES.heartbeatMs)) ?? 0;
  s.onLeave = () => stopFloating('closed');
  // The window's own pause would freeze the numbers: play on (at most every 2 s, so it can't fight the browser).
  s.onPause = () => {
    const at = now(win);
    if (s.dead || at - s.replayAt < FLOAT_RULES.replayGapMs) return;
    s.replayAt = at;
    settle(safe(() => video.play()), FLOAT_RULES.firstFrameMs, win);
  };
  video.addEventListener('leavepictureinpicture', s.onLeave);
  video.addEventListener('pause', s.onPause);
}

function exitPip(s) {
  if (s.doc?.pictureInPictureElement !== s.video) return;
  const p = safe(() => s.doc.exitPictureInPicture?.());
  if (p && typeof p.catch === 'function') p.catch(() => {});
}

function teardown(s) {
  s.dead = true;
  for (const track of safe(() => s.stream?.getTracks?.()) ?? []) safe(() => track.stop());
  safe(() => s.video?.pause?.());
  safe(() => { if (s.video) s.video.srcObject = null; });
  safe(() => s.holder?.remove?.());
}

/** Resolve once `p` settles or after `ms`, never rejecting (play() of a muted stream should not hang the start). */
function settle(p, ms, win) {
  if (!p || typeof p.then !== 'function') return Promise.resolve();
  return new Promise((resolve) => {
    const timer = safe(() => win.setTimeout(resolve, ms));
    const done = () => {
      safe(() => win.clearTimeout(timer));
      resolve();
    };
    p.then(done, done);
  });
}

/** Resolve when the video knows its size (its first frame), or after `ms` — the request then says why it can't. */
function firstFrame(video, ms, win) {
  if ((video.readyState ?? 0) >= 1) return Promise.resolve();
  return new Promise((resolve) => {
    let timer = 0;
    const done = () => {
      safe(() => win.clearTimeout(timer));
      video.removeEventListener('loadedmetadata', done);
      resolve();
    };
    video.addEventListener('loadedmetadata', done);
    timer = safe(() => win.setTimeout(done, ms)) ?? 0;
  });
}

function toast(ctx, msg, opts) {
  const show = typeof ctx?.ui?.toast === 'function' ? ctx.ui.toast : dom.toast;
  safe(show, msg, opts);
}

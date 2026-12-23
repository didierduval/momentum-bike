// Exercise figures on screen (2.0 F4; ARCHITECTURE §10 D37, PLAN §8.1, UX_SPEC §7.39): mounts a figure of
// js/figure/poses.js into an element — moving in time with the reps (one cycle per rep at the exercise's tempo; holds
// still; a rest shows the next exercise's start pose), at most 30 fps, one moving figure at a time, stopped when the
// page is hidden or the figure is off-screen; start and end side by side under reduced motion or
// settings.display.figures 'still'. Theme tokens --c-fig, --c-fig-far, --c-stage and the brand gradient
// (css/figure.css); no text and no arrows in a picture. The clock (createFigureLoop) and the rep timeline
// (repTimeline) are DOM-free and Node-tested; copy is looked up when a figure mounts, never at import.
// 4.22 (D87, UX §7.95): with <html data-figures="person"> (js/app.js, settings.display.figureLook) a person shows the exercise
// in a clip or, held, in a picture (js/figure/mo.js, js/ui/mo-clip.js), on the same clock. The simple figure stands in
// until it has loaded, where it does not come, and for every exercise that has none.

import { t } from './strings.js';
import { figureById } from '../figure/poses.js';
import { moFile, moKind } from '../figure/mo.js';
import { defs, fit, frame, keyPhases, markup } from '../figure/rig.js';
import { openMo } from './mo-clip.js';

/** Frame pacing: at most 30 drawings a second (a 60 Hz screen draws every other frame); the loop of a figure
 * without a tempo lasts its definition's `dur` (else 3 s). */
export const FIGURE_RULES = Object.freeze({ maxFps: 30, slackMs: 3, defaultMs: 3000 });

const SVG_NS = 'http://www.w3.org/2000/svg';
const UID = '~uid~';
const mod1 = (v) => ((v % 1) + 1) % 1;
let seq = 0;
const nextUid = () => 'fgu' + (++seq);

const cache = new WeakMap(); // figure → { phases, vb }
function info(fig) {
  let c = cache.get(fig);
  if (!c) cache.set(fig, (c = { phases: keyPhases(fig), vb: fit(fig) }));
  return c;
}

/** 4.22: how long a clip may take before the simple figure moves in its place, until it is there. */
const PATIENCE_MS = 1200;
/** The event js/app.js sends when the setting (Person · Simple figure) changes. */
export const LOOK_EVENT = 'momentum:figures';

/** What the person has for a figure, if the rider wants the person: 'clip', 'held' or null. */
const personFor = (figId, doc = globalThis.document) => (doc?.documentElement?.dataset?.figures === 'person' ? moKind(figId) : null);

/**
 * The figure phases of a figure, its view box, and whether it holds still (one pose; 4.22: or the person shows it held).
 * @param {string} figId
 * @returns {{ start: number, end: number, clear: number, hold: boolean, first: 'down'|'up',
 *   vb: number[] }|null}
 */
export function figureInfo(figId) {
  const fig = figureById(figId);
  if (!fig) return null;
  const c = info(fig);
  return { ...c.phases, hold: c.phases.hold || personFor(figId) === 'held', vb: c.vb };
}

/**
 * Whether a tempo is a hold's (2.13.4): no lowering, no lift, a held time — a timed stretch or pose.
 * @param {unknown} tempo
 * @returns {boolean}
 */
export function isHoldTempo(tempo) {
  return !!tempo && typeof tempo === 'object' && tempo.down === 0 && tempo.up === 0 && tempo.hold > 0;
}

/**
 * A rep's timeline: the period and the figure phase u at a rep phase w in [0, 1). w = 0 is the moment the movement
 * leaves the start pose. With a tempo (seconds: down, up, hold), the move from the start pose to the end pose takes
 * the tempo phase the figure names (keyPhases().first: 'down' when the body lowers, 'up' when it rises or a band
 * stretches), the hold is spent at the end pose, the way back takes the other phase, and the authored pauses keep
 * their share of the moving time: one cycle = down + up + hold seconds, in step with the engine. Without a tempo the
 * authored timing plays over the definition's `dur`. A figure with one pose has no timeline (`hold`). 2.13.4: a hold's
 * tempo (no down, no up: a timed stretch or pose) with a figure that moves into its pose gets into it once — the
 * authored move from the start to the end pose, over its share of `dur` — then holds it for the rest of the set
 * (`once`); the exercise sheet passes no tempo for those, so it loops in, hold, out. 4.5: a figure whose loop is two reps
 * (the arms take turns) does the second one at w in [1, 2), and so on.
 * @param {object} fig a compiled figure (figureById)
 * @param {{ down: number, up: number, hold?: number }|null} [tempo]
 * @returns {{ hold: boolean, once?: boolean, reps: number, periodMs: number, uAt: (w: number) => number }} reps: in the
 *   figure's loop; periodMs: one rep's
 */
export function repTimeline(fig, tempo = null) {
  const ph = info(fig).phases;
  if (ph.hold) return { hold: true, reps: 1, periodMs: 0, uAt: () => 0 };
  const reps = fig.reps || 1;
  const [s0, s1, e0, e1] = [ph.s0, ph.s1, ph.e0, ph.e1].map((v) => v * reps), fS = s1 - s0, fE = e1 - e0;   // in parts of a rep
  if (isHoldTempo(tempo)) {
    const span = mod1(e0 - s1) || 1, end = mod1((e0 + e1) / 2);
    return { hold: false, once: true, reps, periodMs: span * (fig.dur > 0 ? fig.dur : FIGURE_RULES.defaultMs),
      uAt: (w) => (w >= 1 ? end : mod1(s1 + span * Math.max(0, w))) / reps };
  }
  const hold = tempo && Number.isFinite(tempo.hold) && tempo.hold > 0 ? tempo.hold : 0;
  const ok = tempo && [tempo.down, tempo.up].every((v) => Number.isFinite(v) && v >= 0) && tempo.down + tempo.up > 0;
  let segs, periodMs;
  if (ok) {
    const a = ph.first === 'up' ? tempo.up : tempo.down, b = ph.first === 'up' ? tempo.down : tempo.up;
    const move = a + b, k = 1 - fS - fE, T = move + hold;
    segs = [[k * a, s1, e0], [fE * move + hold, e0, e1], [k * b, e1, s0 + 1], [fS * move, s0 + 1, s1 + 1]]
      .map(([d, x, y]) => [d / T, x, y]);
    periodMs = T * 1000;
  } else {
    segs = [[e0 - s1, s1, e0], [fE, e0, e1], [s0 + 1 - e1, e1, s0 + 1], [fS, s0 + 1, s1 + 1]];
    periodMs = fig.dur > 0 ? fig.dur : FIGURE_RULES.defaultMs;
  }
  const inRep = (w) => {
    let r = mod1(w);
    for (const [d, x, y] of segs) {
      if (r < d) return x + ((y - x) * r) / d;
      r -= d;
    }
    return s1;
  };
  return { hold: false, reps, periodMs, uAt: reps > 1 ? (w) => mod1((Math.floor(w) + inRep(w)) / reps) : (w) => mod1(inRep(w)) };
}

/**
 * The animation clock of one figure, without the DOM (tests drive it with a fake clock). While it should move —
 * playing, the page visible, the figure on screen, not suspended by another moving figure, not in still mode and not
 * a one-pose figure — it draws on animation frames, at most `maxFps` times a second; otherwise it cancels its frame
 * request and keeps the rep phase where it stopped.
 * @param {{ timeline: ReturnType<typeof repTimeline>, draw: (u: number, w: number) => void, now?: () => number,
 *   raf?: (cb: (t: number) => void) => number, caf?: (id: number) => void, maxFps?: number, onStop?: () => void }} opts
 *   draw also gets the rep phase w (4.22); onStop: it stands still now (4.22: a clip has to be told)
 */
export function createFigureLoop({ timeline, draw, now = () => globalThis.performance.now(),
  raf = (cb) => globalThis.requestAnimationFrame(cb), caf = (id) => globalThis.cancelAnimationFrame(id),
  maxFps = FIGURE_RULES.maxFps, onStop = null }) {
  const gap = 1000 / maxFps - FIGURE_RULES.slackMs;
  const st = { playing: false, visible: true, onScreen: true, suspended: false, still: false };
  let tl = timeline, w = 0, t0 = 0, running = false, req = 0, last = -Infinity, dead = false;
  const should = () => !dead && st.playing && st.visible && st.onScreen && !st.suspended && !st.still && !tl.hold;
  const at = (time) => (running && tl.periodMs > 0 ? w + (time - t0) / tl.periodMs : w);
  const paint = (time) => {
    last = time;
    draw(tl.uAt(tl.hold ? 0 : at(time)), at(time));
  };
  const tick = (stamp) => {
    req = 0;
    if (!running) return;
    const time = Number.isFinite(stamp) ? stamp : now();
    if (time - last >= gap) paint(time);
    req = raf(tick);
  };
  const sync = () => {
    const want = should();
    if (want === running) return;
    const time = now();
    if (want) {
      t0 = time;
      running = true;
      req = raf(tick);
    } else {
      w = at(time);
      running = false;
      if (req) caf(req);
      req = 0;
      onStop?.();
    }
  };
  return {
    /** True while frames are requested. */
    get running() { return running; },
    /** The rep phase now, in [0, 1). */
    get phase() { return mod1(at(now())); },
    /** The loop's switches: playing, visible, onScreen, suspended, still. */
    set(key, on) {
      st[key] = !!on;
      sync();
    },
    /** Jump to a rep phase (0 = the movement starts) and draw it. */
    setPhase(p) {
      w = Number.isFinite(p) ? p : 0;
      t0 = now();
      paint(t0);
    },
    /** A new timeline (tempo), keeping the rep phase, and which of the loop's reps it is. */
    setTimeline(next) {
      const p = at(now());
      tl = next;
      w = mod1(p) + (tl.reps > 1 ? Math.floor(p) % tl.reps : 0);
      t0 = now();
      paint(t0);
      sync();
    },
    /** Draw the current phase now. */
    redraw() { paint(now()); },
    /** Stop for good. */
    stop() {
      dead = true;
      sync();
    },
  };
}

// One moving figure at a time (PLAN §8.1, UX §13.2): of the figures that want to move, the one drawn on top moves —
// the last in document order (a sheet's stage, in #overlay-root, follows the player's stage in #view), else the one
// that asked last — so a set that starts, or a figure mounted, under an open sheet waits; the others move again when
// it pauses or goes.
const movers = []; // [{ loop, el }], in the order they asked to move
const FOLLOWING = 4; // Node.DOCUMENT_POSITION_FOLLOWING
const over = (a, b) => (a.el && b.el && a.el !== b.el && a.el.isConnected && b.el.isConnected
  ? !!(b.el.compareDocumentPosition(a.el) & FOLLOWING) : movers.indexOf(a) > movers.indexOf(b));
function settle() {
  let top = null;
  for (const m of movers) if (!top || over(m, top)) top = m;
  for (const m of movers) m.loop.set('suspended', m !== top);
}
function claim(loop, el = null) {
  const i = movers.findIndex((m) => m.loop === loop);
  if (i >= 0) movers.splice(i, 1);
  movers.push({ loop, el });
  settle();
}
function release(loop) {
  const i = movers.findIndex((m) => m.loop === loop);
  if (i < 0) return;
  movers.splice(i, 1);
  settle();
}

/** The one-moving-figure rule mountFigure applies (exported for tests): claim(loop, el) asks to move — the figure
 * drawn on top (the last in document order, else the last to ask) moves, the others wait; release(loop) gives up. */
export const figureMotion = Object.freeze({ claim, release, get size() { return movers.length; } });

const svgOpen = (vb, cls, aria) => `<svg xmlns="${SVG_NS}" class="${cls}" viewBox="${vb[0]} ${-(vb[1] + vb[3])} ${vb[2]} ${vb[3]}"` +
  ` focusable="false" ${aria}>`;
const ariaOf = (name) => (name ? `role="img" aria-label="${String(name).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)}"` : 'aria-hidden="true"');
const reducedMotion = (win) => {
  try { return !!win?.matchMedia?.('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
};

/** The markup of one still frame, with its own gradient ids. */
function stillMarkup(fig, u, cls, aria) {
  const vb = info(fig).vb, uid = nextUid();
  return svgOpen(vb, cls, aria) + defs(uid, vb) + `<g>${markup(frame(fig, u, uid, vb))}</g></svg>`;
}

/**
 * @typedef {{ setTempo(tempo: { down: number, up: number, hold: number }|null): void, play(): void, pause(): void,
 *   setPhase(u: number): void, still(on: boolean): void, mirror(on: boolean): void, destroy(): void,
 *   readonly playing: boolean, readonly moving: boolean }} FigureHandle
 *   setPhase takes the rep phase (0 = the movement starts); mirror flips the picture (each side's second side).
 */

/**
 * Mount a figure into `el` (its contents are replaced). It shows the start pose until play(); under still mode
 * (`mode: 'still'`, still(true) or the phone's reduced motion) the start and end poses side by side, captioned Start
 * / End (a one-pose figure: Hold). The picture is `role="img"` named `label`, or "{name}: a figure shows the
 * movement." from `name`, or hidden from assistive tech when neither is given (a thumbnail beside its name).
 * @param {HTMLElement} el
 * @param {string} figId a figure id (the catalogue's `fig`)
 * @param {{ mode?: 'animated'|'still', tempo?: { down: number, up: number, hold: number }|null, playing?: boolean,
 *   label?: string, name?: string, mirror?: boolean, exclusive?: boolean }} [opts] exclusive: false lets it move
 *   beside another moving figure (dev pages)
 * @returns {FigureHandle}
 */
export function mountFigure(el, figId, { mode = 'animated', tempo = null, playing = false, label = '', name = '', mirror = false,
  exclusive = true } = {}) {
  const fig = figureById(figId);
  const doc = el.ownerDocument, win = doc.defaultView;
  const inert = { setTempo() {}, play() {}, pause() {}, setPhase() {}, still() {}, mirror() {}, destroy() {},
    get playing() { return false; }, get moving() { return false; } };
  if (!fig) {
    el.replaceChildren();
    return inert;
  }
  const { vb, phases } = info(fig), uid = nextUid();
  const aria = ariaOf(label || (name ? t('fig.aria', { name }) : ''));
  let still = mode === 'still' || reducedMotion(win), wantPlay = false, flipped = !!mirror, g = null, kids = null;
  // 4.22 the person: what there is for this figure, and the clip or picture once it has loaded (mo). `turn` counts what was
  // asked for, so a clip that comes after the figure has gone or changed is put away again.
  let person = personFor(figId, doc), mo = null, turn = 0, gone = false, pace = tempo;
  const held = { hold: true, reps: 1, periodMs: 0, uAt: () => phases.end };
  const lineOf = () => (person === 'held' ? held : repTimeline(fig, pace));
  let tl = lineOf();

  const draw = (u, w) => {
    if (still) return;
    if (mo) {
      const du = loop.running && tl.periodMs > 0 ? mod1(tl.uAt(w + 0.02) - u) / (0.02 * tl.periodMs / 1000) : 0;
      mo.draw(u, du, loop.running);
      return;
    }
    if (!g) return;
    try {
      const els = frame(fig, u, uid, vb);
      if (!kids || kids.length !== els.length) {
        g.innerHTML = markup(els);
        kids = [...g.children];
        return;
      }
      els.forEach((e, i) => {
        for (const k in e.a) {
          const v = String(e.a[k]);
          if (kids[i].getAttribute(k) !== v) kids[i].setAttribute(k, v);
        }
      });
    } catch {
      loop.stop(); // a broken pose draws nothing more rather than throwing on every frame
    }
  };
  const loop = createFigureLoop({ timeline: tl, draw, onStop: () => mo?.pause() });
  const flip = () => el.querySelectorAll('.fig').forEach((s) => s.classList.toggle('is-mirrored', flipped));
  const drawn = () => {   // the simple figure, moving
    el.innerHTML = svgOpen(vb, 'fig', aria) + defs(uid, vb) + '<g></g></svg>';
    g = el.querySelector('svg.fig > g');
    loop.redraw();
  };
  /** The person's box in the figure's place. */
  const stand = (...inside) => {
    g = null;
    kids = null;
    el.innerHTML = `<div class="fig fig-mo" ${aria}></div>`;
    el.firstElementChild.append(...inside);
    flip();
  };
  const askPerson = () => {
    const mine = (turn += 1);
    const out = () => gone || mine !== turn;
    const first = doc.createElement('img');   // the start pose while the clip loads
    first.alt = '';
    first.addEventListener('error', () => first.remove());
    if (person === 'clip') first.src = moFile(figId, 'start');
    stand(...(person === 'clip' ? [first] : []));
    const late = setTimeout(() => {
      if (out() || mo) return;
      drawn();
      flip();
    }, PATIENCE_MS);
    openMo(doc, figId, person).then((ready) => {
      clearTimeout(late);
      if (out()) {
        ready.stop();
        return;
      }
      mo = ready;
      mo.onRefused = () => { if (!out()) noPerson(); };
      stand(mo.el);
      loop.redraw();
    }).catch(() => {
      clearTimeout(late);
      if (!out()) noPerson();
    });
  };
  /** It does not come, or may not play: the simple figure (a held one in its pose), until this figure is mounted again. */
  const noPerson = () => {
    putAway();
    if (person === 'clip') person = null;
    drawn();
    flip();
  };
  const putAway = () => {
    turn += 1;
    mo?.stop();
    mo = null;
  };
  const render = () => {
    g = null;
    kids = null;
    putAway();
    if (still) {
      const poses = phases.hold ? [[0, 'fig.hold']] : [[phases.start, 'fig.start'], [phases.end, 'fig.end']];
      const items = poses.map(([u, key]) => `<div class="fig-still__pose">${stillMarkup(fig, u, 'fig', 'aria-hidden="true"')}` +
        `<span class="fig-still__cap">${t(key)}</span></div>`);
      const chev = `<svg xmlns="${SVG_NS}" class="fig-still__chev" viewBox="0 0 16 16" focusable="false" aria-hidden="true">` +
        '<path d="M6 3.5 10.5 8 6 12.5"/></svg>';
      const one = person ? person === 'held' : phases.hold;
      if (person === 'held' && items.length > 1) items.shift();
      el.innerHTML = `<div class="fig-still${one ? ' fig-still--hold' : ''}" ${aria}>${items.join(chev)}</div>`;
      if (person) {
        el.querySelectorAll('svg.fig').forEach((svg, i) => svg.replaceWith(photo(figId, i || one ? 'end' : 'start', svg)));
        if (one) el.querySelector('.fig-still__cap').textContent = t('fig.hold');
      }
    } else if (person) askPerson();
    else drawn();
    flip();
  };

  el.classList.add('fig-host');
  render();
  loop.set('visible', !doc.hidden);
  loop.set('still', still);
  const onVisibility = () => loop.set('visible', !doc.hidden);
  doc.addEventListener('visibilitychange', onVisibility);
  let io = null;
  if (typeof win?.IntersectionObserver === 'function') {
    io = new win.IntersectionObserver((entries) => {
      const e = entries[entries.length - 1];
      if (e) loop.set('onScreen', e.isIntersecting);
    });
    io.observe(el);
  }
  let mql = null, stillAsked = mode === 'still'; // stillAsked: the app's own choice (mode, then still(on))
  const onMotion = () => handle.still(stillAsked); // the phone's setting changed: the app's choice still stands
  try {
    mql = win?.matchMedia?.('(prefers-reduced-motion: reduce)') ?? null;
    mql?.addEventListener?.('change', onMotion);
  } catch {
    mql = null;
  }
  const moves = () => wantPlay && !still && !tl.hold;

  const onLook = () => {   // Person · Simple figure, changed while this one is on the screen
    if (personFor(figId, doc) === person) return;
    person = personFor(figId, doc);
    tl = lineOf();
    loop.setTimeline(tl);
    render();
    if (exclusive) { if (moves()) claim(loop, el); else release(loop); }
  };
  win?.addEventListener?.(LOOK_EVENT, onLook);

  const handle = {
    setTempo(next) {
      pace = next;
      tl = lineOf();
      loop.setTimeline(tl);
      if (exclusive) { if (moves()) claim(loop, el); else release(loop); }
    },
    play() {
      wantPlay = true;
      if (exclusive && moves()) claim(loop, el);
      loop.set('playing', true);
    },
    pause() {
      wantPlay = false;
      loop.set('playing', false);
      if (exclusive) release(loop);
    },
    setPhase(p) { loop.setPhase(p); },
    still(on) {
      stillAsked = !!on;
      const next = stillAsked || reducedMotion(win);
      if (next === still) return;
      still = next;
      loop.set('still', still);
      render();
      if (exclusive) { if (moves()) claim(loop, el); else release(loop); }
    },
    mirror(on) {
      flipped = !!on;
      flip();
    },
    destroy() {
      wantPlay = false;
      gone = true;
      loop.stop();
      putAway();
      release(loop);
      win?.removeEventListener?.(LOOK_EVENT, onLook);
      doc.removeEventListener('visibilitychange', onVisibility);
      io?.disconnect();
      mql?.removeEventListener?.('change', onMotion);
      el.classList.remove('fig-host');
      el.replaceChildren();
    },
    get playing() { return wantPlay; },
    get moving() { return loop.running; },
  };
  if (playing) handle.play();
  return handle;
}

/** 4.22: one of the person's pictures; `drawn`, the simple figure, takes its place when it does not come. */
function photo(figId, what, drawn, label = '') {
  const img = drawn.ownerDocument.createElement('img');
  img.className = drawn.getAttribute('class');
  img.classList.add('fig--photo');
  img.alt = label;
  img.decoding = 'async';
  img.draggable = false;
  img.addEventListener('error', () => {
    drawn.classList.toggle('is-mirrored', img.classList.contains('is-mirrored'));
    img.replaceWith(drawn);
  }, { once: true });
  img.src = moFile(figId, what);
  return img;
}

const thumbs = new Map(); // `${figId}|${u}` → markup with UID placeholders

/**
 * A still picture of a figure (a thumbnail: the catalogue's tiles, the workout page's rows, the next-up card), its
 * markup cached by id and pose; each call returns a new element with its own gradient ids. Hidden from assistive tech
 * unless a label is given.
 * @param {string} figId
 * @param {{ pose?: 'start'|'end'|'clear'|number, size?: number, label?: string, mirror?: boolean }} [opts]
 *   pose: the start pose (what a rest shows), the end pose, the clearest one (the end, or the hold) or a phase u
 * @returns {Element|null} an SVG, or (4.22) the person's picture
 */
export function stillFigure(figId, { pose = 'clear', size, label = '', mirror = false } = {}) {
  const fig = figureById(figId), doc = globalThis.document;
  if (!fig || !doc) return null;
  const { phases, vb } = info(fig);
  const u = typeof pose === 'number' && Number.isFinite(pose) ? mod1(pose) : pose === 'start' ? phases.start
    : pose === 'end' ? phases.end : phases.clear;
  const key = `${figId}|${u}`;
  let body = thumbs.get(key);
  if (!body) thumbs.set(key, (body = defs(UID, vb) + `<g>${markup(frame(fig, u, UID, vb))}</g>`));
  const tpl = doc.createElement('template');
  tpl.innerHTML = svgOpen(vb, 'fig fig--still', ariaOf(label)) + body.split(UID).join(nextUid()) + '</svg>';
  const svg = tpl.content.firstElementChild;
  if (size > 0) {
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
  }
  if (mirror) svg.classList.add('is-mirrored');
  const person = typeof pose === 'number' ? null : personFor(figId, doc);
  if (!person) return svg;
  const img = photo(figId, pose === 'clear' ? 'tile' : pose === 'start' && person === 'clip' ? 'start' : 'end', svg, label);
  if (size > 0) img.width = img.height = size;
  return img;
}

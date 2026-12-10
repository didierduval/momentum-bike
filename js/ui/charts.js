// Canvas charts of UX_SPEC §10 — live trend, live lanes, ride chart, power curve, fitness & form, minutes per
// week — plus the SVG ring (§10.11). Canvas 2D, devicePixelRatio-aware, sized by ResizeObserver, drawn in
// requestAnimationFrame with the colours of the UX §2.1 custom properties read once per draw (a theme change on
// <html data-theme> redraws every live chart, 1.2). Every factory returns { update(data), destroy() }
// (CONTRACT_CHANGES §8.4). CSS (app.css §12) sizes `.chart__canvas`; only
// the lane charts set an inline height (sum of the visible lanes, so toggled-off lanes collapse). Charts
// find-or-create .chart__empty / .chart__readout / .chart__legend in their `.chart` container and put
// role="img" + the aria-label summary on that container (on the canvas itself when there is none).

import { t } from './strings.js';
import { UI_LOCALE, fmtDuration, fmtMinutes, isNum, sayDuration } from '../core/format.js';

const LIVE_MS = 1000;       // live charts never draw more than once per second (UX §10)
const WHOLE_MS = 5000;      // live lanes, "Whole ride": full redraw every 5 s
const HIDE_MS = 2000;       // the scrub readout hides 2 s after release
const XAXIS = 16;           // x-axis label row
const HEAD = 14;            // lane header row: label left, value right
const TICK_CLEAR = 4;       // pause ticks keep this far from the top lane's label and value
const GAP = 4;              // space under each lane
const FALLBACK = '#808080'; // used only when a token is missing (stylesheet not loaded)
const SVGNS = 'http://www.w3.org/2000/svg';
const LANE_H = {
  live: { power: 96, hr: 48, cadence: 48, level: 28 },
  ride: { power: 104, hr: 48, cadence: 48, level: 32 },
};

// ---- small helpers ---------------------------------------------------------------------------------------

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const arr = (v) => (Array.isArray(v) ? v : []);
const hasData = (values) => arr(values).some(isNum);
const round = (v) => (isNum(v) ? Math.round(v) : null);

/** Mean of the numbers in values[a, b), or null when there are none (nulls are gaps, never zeros). */
function meanRange(values, a, b) {
  let sum = 0;
  let n = 0;
  for (let i = Math.max(0, a); i < Math.min(b, values.length); i += 1) {
    if (isNum(values[i])) { sum += values[i]; n += 1; }
  }
  return n ? sum / n : null;
}

/** Last number in values[a, b), or null. */
function lastRange(values, a, b) {
  for (let i = Math.min(b, values.length) - 1; i >= Math.max(0, a); i -= 1) if (isNum(values[i])) return values[i];
  return null;
}

function extent(values, a = 0, b = values.length) {
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = Math.max(0, a); i < Math.min(b, values.length); i += 1) {
    const v = values[i];
    if (isNum(v)) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  }
  return hi === -Infinity ? null : { lo, hi };
}

/** Index into zones (powerZones / hrZones shape: lower-inclusive `min` in W or bpm), or -1. */
function zoneIndex(value, zones) {
  if (!isNum(value) || !Array.isArray(zones) || !zones.length) return -1;
  for (let i = zones.length - 1; i > 0; i -= 1) if (value >= zones[i].min) return i;
  return 0;
}

/** Zone number holding the most samples, or null. */
function mostlyZone(values, zones) {
  if (!Array.isArray(zones) || !zones.length) return null;
  const secs = zones.map(() => 0);
  for (const v of arr(values)) { const i = zoneIndex(v, zones); if (i >= 0) secs[i] += 1; }
  const best = secs.indexOf(Math.max(...secs));
  return secs[best] > 0 ? zones[best].zone : null;
}

/** Drops the parts of a composed string that came out as '--' (values this chart does not have). */
function dropMissing(text, sep) {
  return String(text).split(sep).filter((part) => !part.includes('--')).join(sep);
}

/** Step for axis ticks: `base` multiples, at most `most` ticks up to max. */
function tickStep(max, base, most) {
  return base * Math.max(1, Math.ceil(max / base / most));
}

let dayFmt = null;
let monthFmt = null;

/** Epoch ms of a 'YYYY-MM-DD' (local midnight) or epoch-ms date, else null. */
function toMs(date) {
  if (isNum(date)) return date;
  const m = typeof date === 'string' ? /^(\d{4})-(\d{2})-(\d{2})/.exec(date) : null;
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime() : null;
}

/** "16 Nov" in the device locale (Intl), '--' when unknown. */
function dayLabel(date) {
  const ms = toMs(date);
  if (ms === null) return '--';
  dayFmt ??= new Intl.DateTimeFormat(UI_LOCALE, { day: 'numeric', month: 'short' });
  return dayFmt.format(ms);
}

function monthLabel(ms) {
  monthFmt ??= new Intl.DateTimeFormat(UI_LOCALE, { month: 'short' });
  return monthFmt.format(ms);
}

/** Power-curve tick label: 5 s · 30 s · 1 min · 5 min · 20 min · 1 h · 2 h. */
function tickLabel(sec) {
  return sec < 60 ? `${sec} s` : fmtMinutes(sec);
}

/** Readout window name: the best-efforts names where they exist ("5 min"), else seconds / minutes. */
function windowLabel(sec) {
  const key = `bests.window.${sec}`;
  const text = t(key);
  if (text !== key) return text;
  return sec < 60 || sec % 60 ? `${sec} s` : fmtMinutes(sec);
}

// ---- drawing primitives ----------------------------------------------------------------------------------

/** Colour resolver for one draw: CSS custom property → computed value (cached for this draw). */
function palette(el) {
  const cs = getComputedStyle(el);
  const cache = new Map();
  const get = (name) => {
    if (!cache.has(name)) cache.set(name, cs.getPropertyValue(name).trim() || FALLBACK);
    return cache.get(name);
  };
  return { get, font: cs.getPropertyValue('--font').trim() || 'sans-serif' };
}

/** Text in a token colour (never a series colour, UX §10); returns its width. */
function label(ctx, pal, str, x, y, { size = 11, weight = 400, color = '--c-text-3', align = 'left',
  baseline = 'alphabetic', spacing = '0px' } = {}) {
  ctx.font = `${weight} ${size}px ${pal.font}`;
  if ('letterSpacing' in ctx) ctx.letterSpacing = spacing;
  ctx.fillStyle = pal.get(color);
  ctx.textAlign = align;
  ctx.textBaseline = baseline;
  ctx.fillText(str, x, y);
  const width = ctx.measureText(str).width;
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
  return width;
}

function textWidth(ctx, pal, str, size = 11, weight = 400) {
  ctx.font = `${weight} ${size}px ${pal.font}`;
  return ctx.measureText(str).width;
}

/** Horizontal 1 px line (solid, or dashed when `dash` is given) at y, snapped to the pixel grid. */
function hline(ctx, x0, x1, y, color, { alpha = 1, dash = null, width = 1 } = {}) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  if (dash) ctx.setLineDash(dash);
  const yy = Math.round(y) + (width % 2 ? 0.5 : 0);
  ctx.beginPath();
  ctx.moveTo(x0, yy);
  ctx.lineTo(x1, yy);
  ctx.stroke();
  ctx.restore();
}

/** Rectangle with rounded top corners (bars and columns). */
function topRounded(ctx, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, w / 2, h));
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, [rr, rr, 0, 0]);
  else ctx.rect(x, y, w, h);
}

/** Polyline through points; null points break the line (no interpolation across gaps). */
function polyline(ctx, pts, color, width, { dash = null, alpha = 1 } = {}) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = width;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (dash) ctx.setLineDash(dash);
  ctx.beginPath();
  let open = false;
  pts.forEach((p, i) => {
    if (!p) { open = false; return; }
    if (open) { ctx.lineTo(p.x, p.y); return; }
    ctx.moveTo(p.x, p.y);
    open = true;
    if (!pts[i + 1]) ctx.arc(p.x, p.y, width / 2, 0, Math.PI * 2);   // isolated sample: a dot
  });
  ctx.stroke();
  ctx.restore();
}

/** Filled area under a polyline down to `base` (washes); null points split the area. */
function wash(ctx, pts, base, color, alpha) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  let run = [];
  const flush = () => {
    if (run.length > 1) {
      ctx.beginPath();
      ctx.moveTo(run[0].x, base);
      run.forEach((p) => ctx.lineTo(p.x, p.y));
      ctx.lineTo(run[run.length - 1].x, base);
      ctx.closePath();
      ctx.fill();
    }
    run = [];
  };
  pts.forEach((p) => (p ? run.push(p) : flush()));
  flush();
  ctx.restore();
}

/** Dot with a ring in the card surface colour (end dots, PR points). */
function ringDot(ctx, pal, x, y, r, color) {
  ctx.beginPath();
  ctx.arc(x, y, r + 2, 0, Math.PI * 2);
  ctx.fillStyle = pal.get('--c-surface-1');
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
}

/** Vertical 1 px text-1 scrub hairline. */
function hairline(ctx, pal, x, y0, y1) {
  ctx.save();
  ctx.strokeStyle = pal.get('--c-text-1');
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(Math.round(x) + 0.5, y0);
  ctx.lineTo(Math.round(x) + 0.5, y1);
  ctx.stroke();
  ctx.restore();
}

/** Index of the item whose x is nearest to px. */
function nearest(xs, px) {
  let best = -1;
  let dist = Infinity;
  xs.forEach((x, i) => {
    if (isNum(x) && Math.abs(x - px) < dist) { dist = Math.abs(x - px); best = i; }
  });
  return best;
}

// ---- theme changes (1.2, ARCHITECTURE §10 D18) ------------------------------------------------------------

/** Redraw callbacks of the live charts; one observer of <html data-theme> calls them when the theme changes. */
const themed = new Set();
let themeObserver = null;

/** Redraw `fn` whenever <html data-theme> changes (colours are read per draw); returns the unsubscribe. 1.5: also when
 *  <html data-zones> changes (the colour-blind zone colours, UX §7.35). */
function onThemeChange(fn) {
  themed.add(fn);
  if (!themeObserver && typeof MutationObserver === 'function' && typeof document !== 'undefined') {
    themeObserver = new MutationObserver(() => { for (const redraw of themed) redraw(); });
    themeObserver.observe(document.documentElement,
      { attributes: true, attributeFilter: ['data-theme', 'data-zones', 'data-accent'] });
  }
  return () => themed.delete(fn);
}

// ---- chart shell: sizing, scheduling, scrub, container parts ---------------------------------------------

/**
 * Plumbing shared by every canvas chart.
 * @param {HTMLCanvasElement} canvas
 * @param {{ kind: string, interval?: () => number, scrub?: boolean, onReadoutClick?: () => void,
 *   draw: (env: object) => ({ readout?: { text: string, x: number }|null, empty?: string|null }|void) }} spec
 */
function shell(canvas, spec) {
  const ctx = canvas.getContext('2d');
  const box = canvas.closest('.chart');
  const s = { cssW: 0, cssH: 0, devW: 0, devH: 0, raf: 0, timer: 0, hide: 0, last: -Infinity, dead: false,
    pressed: false, scrubX: null, empty: undefined, readout: false, legend: '' };
  const created = [];
  const offs = [];
  const on = (el, type, fn) => { el.addEventListener(type, fn); offs.push(() => el.removeEventListener(type, fn)); };

  canvas.classList.add('chart__canvas');
  if (!canvas.dataset.chart && !box?.dataset.chart) canvas.dataset.chart = spec.kind;

  let ro = null;
  if (typeof ResizeObserver === 'function') {
    ro = new ResizeObserver((entries) => {
      const e = entries[entries.length - 1];
      const dev = e.devicePixelContentBoxSize?.[0];
      s.cssW = e.contentRect.width;
      s.cssH = e.contentRect.height;
      s.devW = dev ? dev.inlineSize : 0;
      s.devH = dev ? dev.blockSize : 0;
      now();
    });
    try { ro.observe(canvas, { box: 'device-pixel-content-box' }); } catch { ro.observe(canvas); }
  }
  offs.push(onThemeChange(() => now()));

  /** Backing store = CSS size × devicePixelRatio; false while the canvas has no size (hidden page). */
  function backing() {
    if (!ro || !s.cssW) {
      const r = canvas.getBoundingClientRect();
      s.cssW = r.width;
      s.cssH = r.height;
      s.devW = 0;
      s.devH = 0;
    }
    if (s.cssW < 1 || s.cssH < 1) return false;
    const dpr = window.devicePixelRatio || 1;
    const pw = s.devW || Math.round(s.cssW * dpr);
    const ph = s.devH || Math.round(s.cssH * dpr);
    if (canvas.width !== pw) canvas.width = pw;
    if (canvas.height !== ph) canvas.height = ph;
    ctx.setTransform(pw / s.cssW, 0, 0, ph / s.cssH, 0, 0);
    return true;
  }

  function frame() {
    s.raf = 0;
    if (s.dead || !backing()) return;
    const pal = palette(canvas);
    ctx.clearRect(0, 0, s.cssW, s.cssH);
    let out = {};
    try {
      ctx.save();
      out = spec.draw({ ctx, w: s.cssW, h: s.cssH, pal, scrubX: s.scrubX }) || {};
    } catch (err) {
      console.error(`charts: ${spec.kind} draw failed`, err);   // never an uncaught error inside rAF
    } finally {
      ctx.restore();
    }
    showEmpty(out.empty ?? null, pal);
    showReadout(out.readout ?? null);
    s.last = performance.now();
  }

  /** Draw on the next frame, but not sooner than spec.interval() after the last draw (live charts). */
  function request() {
    if (s.dead || s.raf || s.timer) return;
    const wait = s.last + (spec.interval ? spec.interval() : 0) - performance.now();
    if (wait <= 0) { s.raf = requestAnimationFrame(frame); return; }
    s.timer = setTimeout(() => {
      s.timer = 0;
      if (!s.dead && !s.raf) s.raf = requestAnimationFrame(frame);
    }, wait);
  }

  /** Draw on the next frame regardless of the interval (resize, user toggles, scrub). */
  function now() {
    if (s.dead) return;
    if (s.timer) { clearTimeout(s.timer); s.timer = 0; }
    if (!s.raf) s.raf = requestAnimationFrame(frame);
  }

  /** A direct child of the .chart container with this class, created (hidden) when missing. */
  function part(cls) {
    if (!box) return null;
    let el = [...box.children].find((c) => c.classList.contains(cls));
    if (!el) {
      el = document.createElement('div');
      el.className = cls;
      display(el, false);
      box.appendChild(el);
      created.push(el);
    }
    return el;
  }

  function display(el, visible) {
    el.hidden = !visible;
    el.style.display = visible ? '' : 'none';
  }

  function showEmpty(text, pal) {
    if (!box) {
      if (text) label(ctx, pal, text, s.cssW / 2, s.cssH / 2, { size: 14, align: 'center', baseline: 'middle' });
      return;
    }
    if (text === s.empty) return;
    s.empty = text;
    const el = part('chart__empty');
    if (text) el.textContent = text;
    display(el, Boolean(text));
  }

  function showReadout(r) {
    if (!r && !s.readout) return;
    const el = part('chart__readout');
    if (!el) return;
    s.readout = Boolean(r);
    if (!r) { display(el, false); return; }
    if (el.textContent !== r.text) el.textContent = r.text;
    display(el, true);
    // Centre on the hairline (app.css translates the card by -50 %), kept inside the container.
    const cb = canvas.getBoundingClientRect();
    const bb = box.getBoundingClientRect();
    const half = el.offsetWidth / 2;
    const centre = cb.left - bb.left - box.clientLeft + r.x;
    el.style.left = `${Math.round(clamp(centre, half + 6, Math.max(half + 6, box.clientWidth - half - 6)))}px`;
  }

  if (spec.scrub) {
    canvas.style.touchAction = 'pan-y';
    const pos = (e) => e.clientX - canvas.getBoundingClientRect().left;
    on(canvas, 'pointerdown', (e) => {
      if (e.button > 0) return;
      s.pressed = true;
      clearTimeout(s.hide);
      try { canvas.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
      s.scrubX = pos(e);
      now();
    });
    on(canvas, 'pointermove', (e) => {
      if (!s.pressed) return;
      s.scrubX = pos(e);
      now();
    });
    const release = () => {
      if (!s.pressed) return;
      s.pressed = false;
      clearTimeout(s.hide);
      s.hide = setTimeout(() => { s.scrubX = null; now(); }, HIDE_MS);
    };
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((type) => on(canvas, type, release));
    if (spec.onReadoutClick && box) on(part('chart__readout'), 'click', spec.onReadoutClick);
  }

  /** role="img" + summary on the .chart container (UX §4.9), else on the canvas. */
  function aria(text) {
    const el = box || canvas;
    if (el.getAttribute('role') !== 'img') el.setAttribute('role', 'img');
    if (text && el.getAttribute('aria-label') !== text) el.setAttribute('aria-label', text);
  }

  /** Legend items: [{ label, series (app.css data-series), dash }]; fewer than two series → hidden. */
  function legend(items) {
    const el = items.length > 1 || s.legend ? part('chart__legend') : null;
    if (!el) return;
    const sig = JSON.stringify(items);
    if (s.legend === sig) return;
    s.legend = sig;
    el.replaceChildren(...items.map((it) => {
      const row = document.createElement('span');
      row.className = it.dash ? 'legend-item legend-item--dash' : 'legend-item';
      row.dataset.series = it.series;
      row.textContent = it.label;
      return row;
    }));
    display(el, items.length > 1);
  }

  /** Inline CSS height (lane charts only: toggled-off lanes collapse). */
  function setHeight(px) {
    const v = `${Math.round(px)}px`;
    if (canvas.style.height !== v) canvas.style.height = v;
  }

  function destroy() {
    if (s.dead) return;
    s.dead = true;
    ro?.disconnect();
    cancelAnimationFrame(s.raf);
    clearTimeout(s.timer);
    clearTimeout(s.hide);
    offs.forEach((off) => off());
    created.forEach((el) => el.remove());
  }

  return { request, now, aria, legend, setHeight, destroy, get dead() { return s.dead; } };
}

/** Accepts { streams, laps, … } or a bare Streams object. */
function rideInput(d) {
  if (!d || typeof d !== 'object') return {};
  return Array.isArray(d.power) || Array.isArray(d.t) ? { streams: d } : d;
}

/** Target band (zone rides): white 8 % fill with 1 px dashed white-50 % edges (text-1 = the app's white). */
function drawBand(ctx, pal, target, x0, x1, y) {
  if (!target || !isNum(target.highW) || target.highW <= 0) return;
  const lo = isNum(target.lowW) && target.lowW > 0 ? target.lowW : 0;
  const white = pal.get('--c-text-1');
  const top = y(target.highW);
  const bot = y(lo);
  ctx.save();
  ctx.globalAlpha = 0.08;
  ctx.fillStyle = white;
  ctx.fillRect(x0, top, x1 - x0, bot - top);
  ctx.restore();
  hline(ctx, x0, x1, top, white, { alpha: 0.5, dash: [4, 3] });
  if (lo > 0) hline(ctx, x0, x1, bot, white, { alpha: 0.5, dash: [4, 3] });
}

/** FTP: 1 px dashed text-2 at 60 % with "FTP" (10 px text-3) at the right end. */
function ftpLine(ctx, pal, x0, x1, y) {
  hline(ctx, x0, x1, y, pal.get('--c-text-2'), { alpha: 0.6, dash: [4, 3] });
  label(ctx, pal, t('chart.ftp'), x1 - 2, y - 3, { size: 10, align: 'right' });
}

/** Zone-coloured mark (85 % opacity), or text-2 at 60 % without zones. */
function zoneFill(ctx, pal, value, zones) {
  const zi = zoneIndex(value, zones);
  ctx.globalAlpha = zi >= 0 ? 0.85 : 0.6;
  ctx.fillStyle = zi >= 0 ? pal.get(zones[zi].color || `--pz${zi + 1}`) : pal.get('--c-text-2');
}

/** Valid zones array (metrics.powerZones / hrZones) or null; FTP > 0 or null. */
const zonesOf = (z) => (Array.isArray(z) && z.length ? z : null);
const ftpOf = (f) => (isNum(f) && f > 0 ? f : null);

// ---- 10.1 live trend --------------------------------------------------------------------------------------

/**
 * Head room that keeps the bars clear of the HTML `.trend__label` when app.css lays the canvas under it
 * (portrait: canvas inset 8 px; landscape: the label sits above the canvas → 0). Minimum 2 px.
 */
function labelClearance(canvas) {
  const siblings = canvas.parentElement ? [...canvas.parentElement.children] : [];
  const lab = siblings.find((el) => el.classList.contains('trend__label'));
  if (!lab) return 2;
  const c = canvas.getBoundingClientRect();
  const l = lab.getBoundingClientRect();
  return l.height && l.bottom > c.top && l.top < c.bottom ? Math.ceil(l.bottom - c.top) + 3 : 2;
}

/**
 * Live power trend (UX §10.1): the last 600 s of moving time as 120 bars of 5-s means coloured by zone, FTP
 * line and target band. y = 0 … max(1.5 × FTP, window peak) (no FTP: 300 W), growing at once and shrinking by at
 * most 10 % per minute. Redraws only when a bin completes, at most once per second; under 5 s → blank canvas.
 * Not interactive. (A full 120-bar redraw replaces §10.1's bitmap shift: bins are fractional device pixels
 * wide, so a drawImage shift would blur them, and 120 rectangles cost far less than a millisecond.)
 * @param {HTMLCanvasElement} canvas
 * @param {(number|null)[]|{ power: (number|null)[], target?: { lowW: number, highW: number }|null }} data
 *   streams.power (1 Hz moving-time samples; the whole ride is fine) or { power, target }
 * @param {{ zones?: object[]|null, ftp?: number|null, target?: object|null, ariaLabel?: string }} [opts]
 *   zones = metrics.powerZones(ftp); target = metrics.targetBand(goal.zone, ftp) on zone rides
 * @returns {{ update(data): void, destroy(): void }}
 */
export function trend(canvas, data, opts = {}) {
  const BIN = 5;
  const BINS = 120;
  const zones = zonesOf(opts.zones);
  const ftp = ftpOf(opts.ftp);
  const st = { bins: [], done: -1, yMax: null, seen: 0, target: opts.target ?? null };
  const chart = shell(canvas, { kind: 'trend', interval: () => LIVE_MS, draw });
  chart.aria(opts.ariaLabel || t('chart.trend'));

  function rescale(n) {
    const peak = Math.max(0, ...st.bins.filter(isNum));
    const want = Math.max(ftp ? 1.5 * ftp : 300, peak);
    const dt = Math.max(0, n - st.seen);   // moving seconds since the last rescale (0 while paused)
    st.seen = n;
    st.yMax = st.yMax === null || want >= st.yMax ? want : Math.max(want, st.yMax * 0.9 ** (dt / 60));
  }

  function update(d) {
    if (chart.dead) return;
    const power = Array.isArray(d) ? d : arr(d?.power);
    let changed = false;
    if (d && !Array.isArray(d) && 'target' in d && d.target !== st.target) {
      st.target = d.target ?? null;
      changed = true;
    }
    const done = Math.floor(power.length / BIN);
    if (done !== st.done) {
      st.done = done;
      st.bins = [];
      for (let k = Math.max(0, done - BINS); k < done; k += 1) st.bins.push(meanRange(power, k * BIN, (k + 1) * BIN));
      rescale(power.length);
      changed = true;
    }
    if (changed) chart.request();
  }

  function draw({ ctx, w, h, pal }) {
    const n = st.bins.length;
    if (!n) return {};
    const top = Math.min(h / 2, labelClearance(canvas));
    const y = (v) => h - (clamp(v, 0, st.yMax) / st.yMax) * (h - top);
    drawBand(ctx, pal, st.target, 0, w, y);
    const slot = w / BINS;
    st.bins.forEach((v, i) => {
      if (!isNum(v) || v <= 0) return;
      zoneFill(ctx, pal, v, zones);
      topRounded(ctx, (BINS - n + i) * slot, y(v), Math.max(1, slot - 1), h - y(v), 1);
      ctx.fill();
    });
    ctx.globalAlpha = 1;
    if (ftp) ftpLine(ctx, pal, 0, w, y(ftp));
    return {};
  }

  update(data);
  return { update, destroy: chart.destroy };
}

// ---- 10.2 live lanes and 10.3 ride chart -------------------------------------------------------------------

const LANE_TITLE = { power: 'chart.lanes.power', hr: 'chart.lanes.hr', cadence: 'chart.lanes.cadence',
  level: 'chart.lanes.level' };
const LANE_UNIT = { power: 'unit.w', hr: 'unit.bpm', cadence: 'unit.rpm', level: null };
const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

function sampleCount(s) {
  return Math.max(0, ...['t', 'power', 'cadence', 'hr', 'resistance'].map((k) => arr(s?.[k]).length));
}

/** Visible lanes top to bottom: [{ key, values, h }]. No power → cadence takes the power lane's place. */
function laneSet(st, live, opts) {
  const s = st.streams || {};
  const H = live ? LANE_H.live : LANE_H.ride;
  const show = st.show || {};
  const cadence = arr(s.cadence);
  const hasPower = live ? opts.power !== false : hasData(s.power);
  const lanes = [hasPower ? { key: 'power', values: arr(s.power), h: H.power }
    : { key: 'cadence', values: cadence, h: H.power }];
  if (show.hr !== false && (live || hasData(s.hr))) lanes.push({ key: 'hr', values: arr(s.hr), h: H.hr });
  if (hasPower && show.cadence !== false && (live || hasData(cadence))) {
    lanes.push({ key: 'cadence', values: cadence, h: H.cadence });
  }
  if (show.level !== false && hasData(s.resistance)) {
    lanes.push({ key: 'level', values: arr(s.resistance), h: H.level });
  }
  return lanes;
}

/** Laps as sample spans (only when there are at least two laps). */
function lapSpans(laps, n) {
  const list = arr(laps);
  if (list.length < 2) return [];
  return list.map((lap, i) => ({
    i,
    a: clamp(isNum(lap?.startIdx) ? lap.startIdx : 0, 0, n),
    e: clamp(isNum(lap?.endIdx) ? lap.endIdx : n, 0, n),
  }));
}

/** Power lane: zone-coloured columns, FTP line, target band; ride chart adds 100 W gridlines + labels. */
function powerLane(ctx, pal, vals, bins, g) {
  const peak = Math.max(0, ...vals.filter(isNum));
  let yMax = Math.max(peak * 1.05, g.ftp ? g.ftp * 1.3 : 0, isNum(g.target?.highW) ? g.target.highW : 0, 100);
  const step = tickStep(yMax, 100, 4);
  if (g.axis) yMax = Math.ceil(yMax / step) * step;
  const y = (v) => g.bot - (clamp(v, 0, yMax) / yMax) * (g.bot - g.top);
  if (g.axis) {
    for (let v = step; v <= yMax; v += step) {
      hline(ctx, g.left, g.right, y(v), pal.get('--c-grid'));
      label(ctx, pal, String(v), g.left - 4, y(v), { align: 'right', baseline: 'middle' });
    }
  }
  drawBand(ctx, pal, g.target, g.left, g.right, y);
  bins.forEach((bn, i) => {
    const v = vals[i];
    if (!isNum(v) || v <= 0) return;
    zoneFill(ctx, pal, v, g.zones);
    topRounded(ctx, bn.x0, y(v), Math.max(1, bn.x1 - bn.x0 - 1), g.bot - y(v), 1);
    ctx.fill();
  });
  ctx.globalAlpha = 1;
  if (g.ftp) ftpLine(ctx, pal, g.left, g.right, y(g.ftp));
}

/** Heart rate (y = [min − 5, max + 5] in tens) or cadence (40–120 rpm, extended): 2 px line, gaps kept. */
function lineLane(ctx, pal, lane, vals, bins, g) {
  const ext = extent(lane.values, g.from, g.n);
  const hr = lane.key === 'hr';
  const tens = (v, fn) => fn(v / 10) * 10;
  const lo = hr ? (ext ? tens(ext.lo - 5, Math.floor) : 60) : Math.min(40, ext ? tens(ext.lo, Math.floor) : 40);
  const hi = hr ? (ext ? tens(ext.hi + 5, Math.ceil) : 180) : Math.max(120, ext ? tens(ext.hi, Math.ceil) : 120);
  const y = (v) => g.bot - ((v - lo) / (hi - lo)) * (g.bot - g.top);
  const pts = bins.map((bn, i) => (isNum(vals[i]) ? { x: (bn.x0 + bn.x1) / 2, y: y(vals[i]) } : null));
  polyline(ctx, pts, pal.get(hr ? '--c-hr' : '--c-cadence'), 2);
}

/** Level: 2 px step line, y = 1 … N (N = the knob's levels or the highest level seen). */
function levelLane(ctx, pal, vals, bins, g) {
  const ext = extent(vals);
  const top = Math.max(isNum(g.levels) ? g.levels : 16, ext ? ext.hi : 2, 2);
  const y = (v) => g.bot - ((clamp(v, 1, top) - 1) / (top - 1)) * (g.bot - g.top);
  ctx.save();
  ctx.strokeStyle = pal.get('--c-level');
  ctx.lineWidth = 2;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  let joined = false;
  bins.forEach((bn, i) => {
    if (!isNum(vals[i])) { joined = false; return; }
    const yy = y(vals[i]);
    if (joined) ctx.lineTo(bn.x0, yy);
    else ctx.moveTo(bn.x0, yy);
    ctx.lineTo(bn.x1, yy);
    joined = true;
  });
  ctx.stroke();
  ctx.restore();
}

/** Header value: live → the current value; ride chart → the average ("avg 168 W"). */
function laneValue(lane, live, n) {
  const unit = LANE_UNIT[lane.key] ? ` ${t(LANE_UNIT[lane.key])}` : '';
  if (live) {
    const v = lastRange(lane.values, 0, n);
    return isNum(v) ? `${Math.round(v)}${unit}` : '';
  }
  const vals = lane.key === 'cadence' ? lane.values.map((v) => (isNum(v) && v > 0 ? v : null)) : lane.values;
  const avg = meanRange(vals, 0, n);
  if (!isNum(avg)) return '';
  return `${t('tile.avg', { n: lane.key === 'level' ? avg.toFixed(1) : String(Math.round(avg)) })}${unit}`;
}

/** Lane label (10 / 700 uppercase text-2) left, value (12 / 700 text-1) right; returns their extents. */
function laneHeader(ctx, pal, lane, value, y0, left, right) {
  const lw = label(ctx, pal, t(LANE_TITLE[lane.key]).toUpperCase(), left, y0 + 10,
    { size: 10, weight: 700, color: '--c-text-2', spacing: '0.08em' });
  const vw = value
    ? label(ctx, pal, value, right, y0 + 11, { size: 12, weight: 700, color: '--c-text-1', align: 'right' })
    : 0;
  return { labelLeft: left, labelRight: left + lw, valueLeft: right - vw };
}

function lapShade(ctx, pal, spans, x, left, right, bottom) {
  ctx.fillStyle = pal.get('--c-lap-shade');
  spans.forEach((sp) => {
    const xa = clamp(x(sp.a), left, right);
    const xe = clamp(x(sp.e), left, right);
    if (sp.i % 2 === 1 && xe > xa) ctx.fillRect(xa, 0, xe - xa, bottom);
  });
}

/** Lap numbers (10 px text-3) in the top lane's header row, where they clear its label and value. */
function lapNumbers(ctx, pal, spans, x, left, right, head) {
  spans.forEach((sp) => {
    const xa = clamp(x(sp.a), left, right);
    const xe = clamp(x(sp.e), left, right);
    const str = String(sp.i + 1);
    const tw = textWidth(ctx, pal, str, 10);
    const cx = (xa + xe) / 2;
    if (xe - xa < tw + 4 || cx - tw / 2 < head.labelRight + 6 || cx + tw / 2 > head.valueLeft - 6) return;
    label(ctx, pal, str, cx, 10, { size: 10, align: 'center' });
  });
}

/**
 * x of each pause tick (a pause is a > 1.5 s step in `times`). Ticks that would touch the top lane's label or value
 * (`head`, from laneHeader) are left out: right after "POWER" a tick reads as an apostrophe ("POWER'").
 * @param {(number|null)[]} times streams.t
 * @param {number} from first sample shown
 * @param {number} n samples
 * @param {(i: number) => number} x sample index → x
 * @param {{ labelLeft: number, labelRight: number, valueLeft: number }|null} [head]
 * @returns {number[]}
 */
export function pauseTickXs(times, from, n, x, head = null) {
  const ts = arr(times);
  const out = [];
  for (let i = Math.max(1, from); i < Math.min(n, ts.length); i += 1) {
    if (!(isNum(ts[i]) && isNum(ts[i - 1]) && ts[i] - ts[i - 1] > 1.5)) continue;
    const px = x(i);
    if (head && ((px >= head.labelLeft - TICK_CLEAR && px <= head.labelRight + TICK_CLEAR)
      || px >= head.valueLeft - TICK_CLEAR)) continue;
    out.push(px);
  }
  return out;
}

/** Pauses are not drawn (moving-time axis): a 4 px text-3 tick at the top edge marks each one. */
function pauseTicks(ctx, pal, times, from, n, x, head) {
  ctx.fillStyle = pal.get('--c-text-3');
  for (const px of pauseTickXs(times, from, n, x, head)) ctx.fillRect(px - 0.75, 0, 1.5, 4);
}

/** Best-effort window: white 12 % across the lanes and a 2 px white bracket above the power lane. */
function highlight(ctx, pal, hl, x, left, right, bottom) {
  if (!hl) return;
  const xa = clamp(x(hl.start), left, right);
  const xe = clamp(x(hl.end), left, right);
  if (xe - xa < 1) return;
  const white = pal.get('--c-text-1');
  ctx.save();
  ctx.globalAlpha = 0.12;
  ctx.fillStyle = white;
  ctx.fillRect(xa, HEAD, xe - xa, bottom - HEAD - GAP);
  ctx.globalAlpha = 1;
  ctx.strokeStyle = white;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(xa + 1, HEAD);
  ctx.lineTo(xa + 1, HEAD - 5);
  ctx.lineTo(xe - 1, HEAD - 5);
  ctx.lineTo(xe - 1, HEAD);
  ctx.stroke();
  ctx.restore();
}

/** Moving-time labels every 5 / 10 / 15 / 30 min, whichever gives 4–7 labels. */
function xAxis(ctx, pal, n, x, right, top) {
  const step = [300, 600, 900, 1800].find((s) => n / s >= 4 && n / s < 8)
    ?? (n < 1200 ? 300 : 1800 * Math.ceil(n / 1800 / 7));
  for (let s = step; s <= n; s += step) {
    const str = fmtDuration(s);
    const edge = x(s) + textWidth(ctx, pal, str) / 2 > right;
    label(ctx, pal, str, edge ? right : x(s), top + 12, { align: edge ? 'right' : 'center' });
  }
}

function drawLanes({ ctx, w, pal, scrubX }, st, live, opts) {
  const s = st.streams || {};
  const n = sampleCount(s);
  if (n < (live ? 10 : 1)) return { empty: live ? t('graph.empty') : null };
  const zones = zonesOf(opts.zones);
  const lanes = laneSet(st, live, opts);
  const last10 = live && st.window === 'last10';
  const left = live ? 0 : 30;
  const plotW = Math.max(1, w - left);
  const span = last10 ? 600 : n;
  const from = last10 ? Math.max(0, n - 600) : 0;
  const x = (i) => left + ((i - (last10 ? n - 600 : 0)) / span) * plotW;
  const b = Math.max(live ? 1 : 10, Math.ceil(span / (plotW / 3)));   // ≥ 2 px columns + 1 px gap
  const bins = [];
  for (let k = Math.floor(from / b); k * b < n; k += 1) {
    bins.push({ a: k * b, e: Math.min((k + 1) * b, n), x0: x(Math.max(k * b, from)), x1: x(Math.min((k + 1) * b, n)) });
  }
  const bottom = lanes.reduce((sum, l) => sum + l.h, 0);
  const spans = lapSpans(st.laps, n);
  lapShade(ctx, pal, spans, x, left, w, bottom);
  highlight(ctx, pal, st.highlight, x, left, w, bottom);
  const g = { left, right: w, zones, ftp: ftpOf(opts.ftp), target: st.target, axis: !live, from, n,
    levels: opts.levels };
  let y0 = 0;
  let head = null;
  lanes.forEach((lane) => {
    const pick = lane.key === 'level' ? lastRange : meanRange;
    const vals = bins.map((bn) => pick(lane.values, bn.a, bn.e));
    const geo = { ...g, top: y0 + HEAD, bot: y0 + lane.h - GAP };
    if (lane.key === 'power') powerLane(ctx, pal, vals, bins, geo);
    else if (lane.key === 'level') levelLane(ctx, pal, vals, bins, geo);
    else lineLane(ctx, pal, lane, vals, bins, geo);
    const hd = laneHeader(ctx, pal, lane, laneValue(lane, live, n), y0, left, w);
    head ??= hd;
    y0 += lane.h;
  });
  lapNumbers(ctx, pal, spans, x, left, w, head);
  pauseTicks(ctx, pal, s.t, from, n, x, head);
  if (!live) xAxis(ctx, pal, n, x, w, bottom);
  if (live || scrubX === null || !bins.length) return {};
  const bn = bins[nearest(bins.map((it) => (it.x0 + it.x1) / 2), scrubX)];
  const cx = (bn.x0 + bn.x1) / 2;
  hairline(ctx, pal, cx, 0, bottom - GAP);
  const at = (key) => {
    const lane = lanes.find((l) => l.key === key);
    return lane ? round((key === 'level' ? lastRange : meanRange)(lane.values, bn.a, bn.e)) : null;
  };
  const watts = at('power');
  const zi = zoneIndex(watts, zones);
  const text = t('chart.readout.ride', { time: fmtDuration(Math.floor((bn.a + bn.e) / 2)), watts,
    z: zi >= 0 ? zones[zi].zone : null, bpm: at('hr'), rpm: at('cadence'), level: at('level') });
  return { readout: { text, x: cx } };
}

/** "Power over 32 minutes, average 168 watts, mostly zone 3" (parts without data left out). */
function rideAria(streams, zones) {
  const s = streams || {};
  const n = sampleCount(s);
  if (!n) return '';
  const duration = sayDuration(n);
  if (!hasData(s.power)) return `${t('chart.lanes.cadence')}, ${duration}`;
  const params = { duration, avg: round(meanRange(arr(s.power), 0, n)), z: mostlyZone(s.power, zones) };
  return dropMissing(t('chart.aria.ride', params), ', ');
}

function laneChart(canvas, data, opts, live) {
  const st = { streams: null, laps: [], window: 'whole', show: {}, target: opts.target ?? null, highlight: null,
    ariaAt: -Infinity };
  const chart = shell(canvas, {
    kind: live ? 'lanes' : 'ride',
    scrub: !live,
    interval: () => (!live ? 0 : st.window === 'last10' ? LIVE_MS : WHOLE_MS),
    draw: (env) => drawLanes(env, st, live, opts),
  });

  function setHighlight(hl) {
    const ok = hl && isNum(hl.start) && isNum(hl.end) && hl.end > hl.start;
    st.highlight = ok ? { start: hl.start, end: hl.end } : null;
    if (ok && typeof canvas.scrollIntoView === 'function') {
      canvas.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
    }
  }

  function refreshAria(force) {
    if (opts.ariaLabel) { chart.aria(opts.ariaLabel); return; }
    const at = performance.now();
    if (live && !force && at - st.ariaAt < 5000) return;   // live summaries refresh at most every 5 s
    st.ariaAt = at;
    chart.aria(rideAria(st.streams, zonesOf(opts.zones)));
  }

  function update(d) {
    if (chart.dead) return;
    const input = rideInput(d);
    let urgent = !live;
    if ('streams' in input) st.streams = input.streams || null;
    if ('laps' in input) st.laps = arr(input.laps);
    if ('target' in input) st.target = input.target ?? null;
    if ('window' in input) {
      const win = input.window === 'last10' ? 'last10' : 'whole';
      urgent ||= win !== st.window;
      st.window = win;
    }
    if (input.show && typeof input.show === 'object') {
      const next = { ...st.show, ...input.show };
      urgent ||= JSON.stringify(next) !== JSON.stringify(st.show);
      st.show = next;
    }
    if ('highlight' in input) setHighlight(input.highlight);
    chart.setHeight(laneSet(st, live, opts).reduce((sum, l) => sum + l.h, 0) + (live ? 0 : XAXIS));
    refreshAria(urgent);
    if (urgent) chart.now();
    else chart.request();
  }

  update(data);
  return { update, destroy: chart.destroy };
}

/**
 * Live lanes (UX §10.2, Graph page): Power (zone columns, FTP line, target band) · Heart rate · Cadence · Level
 * on one moving-time axis, alternate laps shaded, pauses ticked. "Last 10 min" redraws at most every second,
 * "Whole ride" every 5 s; window / lane toggles redraw at once and collapse their lane (the canvas height is
 * the sum of the visible lanes: 96 + 48 + 48 + 28). Fewer than 10 samples → `.chart__empty` "The graph fills
 * in as you ride." Not interactive.
 * @param {HTMLCanvasElement} canvas
 * @param {{ streams: object, laps?: object[], window?: 'whole'|'last10',
 *   show?: { hr?: boolean, cadence?: boolean, level?: boolean }, target?: { lowW: number, highW: number }|null }} data
 *   Streams of the contract (power, cadence, hr, resistance, t) and recorder laps; update() takes any subset
 * @param {{ zones?: object[]|null, ftp?: number|null, levels?: number, power?: boolean, target?: object|null,
 *   ariaLabel?: string }} [opts] power: false when the ride has no power source (cadence takes the big lane);
 *   pass show.hr = false when no heart-rate source exists (its toggle chip is not rendered)
 * @returns {{ update(data): void, destroy(): void }}
 */
export function lanes(canvas, data, opts = {}) {
  return laneChart(canvas, data, opts, true);
}

/**
 * Ride chart (UX §10.3, summary and detail): the lanes of §10.2 over the whole ride (Power 104, HR 48, Cadence
 * 48, Level 32 + a 16 px moving-time axis), 10-s bins (wider when needed for ≥ 2 px columns), power y labels
 * every 100 W, lap shading and numbers, best-effort highlight, touch-scrub readout "31:14 · 229 W · Z4 ·
 * 161 bpm · 92 rpm · level 9". Lanes without data are left out; no power → cadence takes the power lane.
 * @param {HTMLCanvasElement} canvas
 * @param {{ streams: object, laps?: object[], show?: { hr?: boolean, cadence?: boolean, level?: boolean },
 *   highlight?: { start: number, end: number }|null }} data highlight = sample indices [start, end) of a
 *   best-effort window (scrolls the chart into view); update() takes any subset
 * @param {{ zones?: object[]|null, ftp?: number|null, levels?: number, ariaLabel?: string }} [opts]
 *   zones / ftp = the ride's frozen FTP (summary.ftp); levels = ride.levels
 * @returns {{ update(data): void, destroy(): void }}
 */
export function rideChart(canvas, data, opts = {}) {
  return laneChart(canvas, data, opts, false);
}

// ---- 10.6 power curve -------------------------------------------------------------------------------------

/** Ticks 5 s · 30 s · 1 min · 5 min · 20 min · 1 h · 2 h, in label priority (30 s yields on narrow cards). */
const CURVE_TICK_ORDER = [5, 60, 300, 1200, 3600, 7200, 30];

/** Curve points with sec ≥ 1 and watts > 0, sorted by duration. */
function curvePoints(points) {
  return arr(points).filter((p) => p && isNum(p.sec) && p.sec >= 1 && isNum(p.watts) && p.watts > 0)
    .sort((a, b) => a.sec - b.sec);
}

const wattsAt = (points, sec) => round(points.find((p) => p.sec === sec)?.watts);

/**
 * Power curve (UX §10.6): log x from 1 s to the ride length (Progress: 2 h), watts 0 … 1.1 × max with 100 W
 * gridlines. Summary / detail: this ride (2 px text-1 + 8 % wash) vs the all-time best excluding it (2 px
 * --c-curve-90, dashed 4 / 3) with brand PR dots where this ride is higher. Progress: all time vs last 90 days.
 * Legend when both series exist; touch scrub → "5 min · 231 W · 19 Nov"; tapping that readout calls
 * opts.onOpen(point) when the point names a ride. No power → `.chart__empty` "Power records need power data."
 * @param {HTMLCanvasElement} canvas
 * @param {{ main: object[], ref?: object[] }|object[]} series points { sec, watts, date?, rideId? } (the
 *   summary.curve shape; date = epoch ms or 'YYYY-MM-DD'); main = this ride (summary) or all-time bests
 *   (Progress), ref = the comparison curve
 * @param {{ mode?: 'ride'|'progress', maxSec?: number, onOpen?: (point: object) => void, ariaLabel?: string }} [opts]
 *   maxSec = the ride's moving time (end of the x axis on the summary)
 * @returns {{ update(series): void, destroy(): void }}
 */
export function powerCurve(canvas, series, opts = {}) {
  const progress = opts.mode === 'progress';
  const st = { main: [], ref: [], point: null };
  const chart = shell(canvas, {
    kind: 'curve',
    scrub: true,
    draw,
    onReadoutClick: () => {
      if (st.point?.rideId && typeof opts.onOpen === 'function') opts.onOpen(st.point);
    },
  });

  function update(d) {
    if (chart.dead) return;
    const sr = Array.isArray(d) ? { main: d } : d || {};
    st.main = curvePoints(sr.main);
    st.ref = curvePoints(sr.ref);
    const items = [{ label: t(progress ? 'prog.curve.all' : 'prog.curve.ride'), series: 'power' }];
    if (st.ref.length) {
      items.push({ label: t(progress ? 'prog.curve.90' : 'prog.curve.all'), series: 'curve-90', dash: true });
    }
    chart.legend(st.main.length ? items : []);
    const aria = st.main.length
      ? dropMissing(t('chart.aria.curve', { w5: wattsAt(st.main, 300), w20: wattsAt(st.main, 1200) }), ', ')
      : t('chart.empty.power');
    chart.aria(opts.ariaLabel || aria);
    chart.now();
  }

  function axes(ctx, pal, g) {
    const step = tickStep(g.yMax, 100, 4);
    for (let v = step; v < g.yMax; v += step) {
      hline(ctx, g.L, g.R, g.y(v), pal.get('--c-grid'));
      label(ctx, pal, String(v), g.L - 4, g.y(v), { align: 'right', baseline: 'middle' });
    }
    hline(ctx, g.L, g.R, g.B, pal.get('--c-axis'));
    const placed = [];
    CURVE_TICK_ORDER.filter((s) => s <= g.xMax).forEach((s) => {
      const str = tickLabel(s);
      const tw = textWidth(ctx, pal, str);
      const cx = clamp(g.x(s), tw / 2, g.w - tw / 2);
      const [a, b] = [cx - tw / 2 - 3, cx + tw / 2 + 3];
      if (placed.some(([pa, pb]) => a < pb && b > pa)) return;   // a colliding tick yields (30 s goes first)
      placed.push([a, b]);
      ctx.fillStyle = pal.get('--c-grid');
      ctx.fillRect(Math.round(g.x(s)), g.T, 1, g.B - g.T);
      label(ctx, pal, str, cx, g.h - 3, { align: 'center' });
    });
  }

  function draw({ ctx, w, h, pal, scrubX }) {
    if (!st.main.length) { st.point = null; return { empty: t('chart.empty.power') }; }
    const rideEnd = Math.max(isNum(opts.maxSec) ? opts.maxSec : 0, ...st.main.map((p) => p.sec));
    const xMax = Math.max(60, progress ? Math.max(7200, ...st.main.map((p) => p.sec)) : rideEnd);
    const main = st.main.filter((p) => p.sec <= xMax);
    const ref = st.ref.filter((p) => p.sec <= xMax);
    const L = 32;
    const R = w - 8;
    const T = 8;
    const B = h - XAXIS;
    const x = (sec) => L + (Math.log(sec) / Math.log(xMax)) * (R - L);
    const yMax = 1.1 * Math.max(...main.map((p) => p.watts), ...ref.map((p) => p.watts));
    const y = (v) => B - (v / yMax) * (B - T);
    axes(ctx, pal, { L, R, T, B, w, h, x, y, xMax, yMax });
    const pts = (list) => list.map((p) => ({ x: x(p.sec), y: y(p.watts) }));
    wash(ctx, pts(main), B, pal.get('--c-text-1'), 0.08);
    polyline(ctx, pts(ref), pal.get('--c-curve-90'), 2, { dash: [4, 3] });
    polyline(ctx, pts(main), pal.get('--c-text-1'), 2);
    if (!progress) {
      main.forEach((p) => {
        const best = ref.find((q) => q.sec === p.sec);
        if (best && p.watts > best.watts) ringDot(ctx, pal, x(p.sec), y(p.watts), 4, pal.get('--c-brand'));
      });
    }
    if (scrubX === null) { st.point = null; return {}; }
    const p = main[nearest(main.map((q) => x(q.sec)), scrubX)];
    st.point = p;
    hairline(ctx, pal, x(p.sec), T, B);
    const date = p.date === undefined || p.date === null ? null : dayLabel(p.date);
    const text = t('chart.readout.curve', { window: windowLabel(p.sec), watts: Math.round(p.watts), date });
    return { readout: { text: dropMissing(text, ' · '), x: x(p.sec) } };
  }

  update(series);
  return { update, destroy: chart.destroy };
}

// ---- 10.7 fitness and form --------------------------------------------------------------------------------

/** Month starts: a 1 px gridline through the fitness panel and the month name (11 px text-3) under the chart. */
function monthMarks(ctx, pal, rows, xc, slot, g) {
  let lastRight = -Infinity;
  rows.forEach((r, i) => {
    const ms = toMs(r.date);
    if (ms === null || new Date(ms).getDate() !== 1) return;
    const x0 = Math.round(xc(i) - slot / 2);
    ctx.fillStyle = pal.get('--c-grid');
    ctx.fillRect(x0, g.T, 1, g.base - g.T);
    const str = monthLabel(ms);
    const tw = textWidth(ctx, pal, str);
    if (x0 + 2 < lastRight + 6 || x0 + 2 + tw > g.R) return;
    lastRight = x0 + 2 + tw;
    label(ctx, pal, str, x0 + 2, g.h - 3);
  });
}

/** End dots (6 px, 2 px surface ring) with their values (11 px text-2) in the right gutter, kept apart. */
function endLabels(ctx, pal, last, ctlPt, atlPt, R) {
  ringDot(ctx, pal, atlPt.x, atlPt.y, 3, pal.get('--c-atl'));
  ringDot(ctx, pal, ctlPt.x, ctlPt.y, 3, pal.get('--c-ctl'));
  let yc = ctlPt.y;
  let ya = atlPt.y;
  if (Math.abs(yc - ya) < 12) {
    const mid = (yc + ya) / 2;
    const ctlUp = yc <= ya;
    yc = mid + (ctlUp ? -6 : 6);
    ya = mid + (ctlUp ? 6 : -6);
  }
  const opt = { color: '--c-text-2', baseline: 'middle' };
  label(ctx, pal, String(Math.round(last.ctl)), R + 8, yc, opt);
  label(ctx, pal, String(Math.round(last.atl)), R + 8, ya, opt);
}

/**
 * Fitness and form (UX §10.7), last 90 days. Panel 1: fitness (2.5 px --c-ctl + 10 % wash) and fatigue (1.6 px
 * --c-atl) with end dots and end labels; panel 2: daily form columns around a zero line (--c-axis), positive
 * --c-form-pos, negative --c-form-neg; month names at month starts; scrub "12 Nov · Fitness 21 · Fatigue 34 ·
 * Form −9". The panels split the canvas height app.css gives (minus the 16 px label row) 100 : 40.
 * @param {HTMLCanvasElement} canvas
 * @param {{ date: string|number, ctl: number, atl: number, tsb: number|null }[]} series
 *   metrics.trainingLoad() rows, oldest first; the last row is today
 * @param {{ days?: number, ariaLabel?: string }} [opts]
 * @returns {{ update(series): void, destroy(): void }}
 */
export function fitness(canvas, series, opts = {}) {
  const days = isNum(opts.days) && opts.days > 0 ? Math.round(opts.days) : 90;
  const st = { rows: [] };
  const chart = shell(canvas, { kind: 'fitness', scrub: true, draw });

  function update(d) {
    if (chart.dead) return;
    st.rows = arr(d).filter((r) => r && isNum(r.ctl) && isNum(r.atl)).slice(-days);
    const last = st.rows[st.rows.length - 1];
    if (opts.ariaLabel || last) {
      const params = last ? { ctl: round(last.ctl), atl: round(last.atl), tsb: { signed: round(last.tsb) } } : {};
      chart.aria(opts.ariaLabel || dropMissing(t('chart.aria.fitness', params), ', '));
    }
    chart.now();
  }

  function form(ctx, pal, rows, xc, slot, f0, f1, R) {
    const mid = (f0 + f1) / 2;
    const half = (f1 - f0) / 2;
    const top = Math.max(10, ...rows.map((r) => (isNum(r.tsb) ? Math.abs(r.tsb) : 0)));
    const cw = Math.max(1, slot - 1);
    rows.forEach((r, i) => {
      if (!isNum(r.tsb) || r.tsb === 0) return;
      const hh = (Math.abs(r.tsb) / top) * half;
      ctx.fillStyle = pal.get(r.tsb > 0 ? '--c-form-pos' : '--c-form-neg');
      ctx.fillRect(xc(i) - cw / 2, r.tsb > 0 ? mid - hh : mid, cw, hh);
    });
    hline(ctx, 0, R, mid, pal.get('--c-axis'));
  }

  function draw({ ctx, w, h, pal, scrubX }) {
    const rows = st.rows;
    const n = rows.length;
    if (!n) return {};
    const R = w - 30;
    const avail = h - XAXIS;
    const p1 = Math.round((avail * 100) / 140);
    const T = 8;
    const base = p1 - 4;
    const slot = R / n;
    const xc = (i) => slot * (i + 0.5);
    const top = 1.15 * Math.max(10, ...rows.map((r) => Math.max(r.ctl, r.atl)));
    const y = (v) => base - (clamp(v, 0, top) / top) * (base - T);
    monthMarks(ctx, pal, rows, xc, slot, { T, base, R, h });
    hline(ctx, 0, R, base, pal.get('--c-grid'));
    const ctl = rows.map((r, i) => ({ x: xc(i), y: y(r.ctl) }));
    const atl = rows.map((r, i) => ({ x: xc(i), y: y(r.atl) }));
    wash(ctx, ctl, base, pal.get('--c-ctl'), 0.1);
    polyline(ctx, atl, pal.get('--c-atl'), 1.6);
    polyline(ctx, ctl, pal.get('--c-ctl'), 2.5);
    endLabels(ctx, pal, rows[n - 1], ctl[n - 1], atl[n - 1], R);
    form(ctx, pal, rows, xc, slot, p1 + 2, avail - 2, R);
    if (scrubX === null) return {};
    const i = clamp(Math.floor(scrubX / slot), 0, n - 1);
    hairline(ctx, pal, xc(i), T, avail);
    const r = rows[i];
    const text = t('chart.readout.fitness', { date: dayLabel(r.date), ctl: round(r.ctl), atl: round(r.atl),
      tsb: { signed: round(r.tsb) } });
    return { readout: { text: dropMissing(text, ' · '), x: xc(i) } };
  }

  update(series);
  return { update, destroy: chart.destroy };
}

// ---- 10.8 minutes per week --------------------------------------------------------------------------------

const positive = (v) => (isNum(v) && v > 0 ? v : 0);

/**
 * Whole minutes of a week as the readout and aria label say them: floored, like the weekly ring, History's week
 * header and format.fmtMinutes (an 82:35 week reads 82 everywhere, not 83 on this chart; stats-5).
 * @param {number|null} minutes
 * @returns {number|null}
 */
export function weekMinutes(minutes) {
  return isNum(minutes) ? Math.floor(Math.max(0, minutes) + 1e-9) : null;
}

function normWeek(wk) {
  const zm = arr(wk.zoneMinutes).map(positive);
  const zoned = zm.reduce((a, v) => a + v, 0);
  const strength = positive(wk.strengthMinutes);   // 2.0: workouts' minutes, the hatched segment on top
  const minutes = Math.max(positive(wk.minutes), zoned + strength);
  return { start: wk.start, minutes, zm, strength, none: minutes - zoned - strength,
    rides: isNum(wk.rides) ? wk.rides : null, activities: isNum(wk.activities) ? wk.activities : null,
    current: wk.current === true };
}

/**
 * Minutes per week's readout for one week of the chart (normWeek): "Week of 16 Nov · 162 min · 4 rides"; once the
 * chart holds another kind than rides (2.0, `mixed`) "Week of 16 Nov · 63 min · 5 activities · strength 12 min". Each
 * " · " part keeps its spaces (no-break), so a readout too long for one line — a phone in portrait, a long language —
 * wraps between its parts, never inside "12 min" (css/strength-log.css gives this chart's readout two lines).
 * @param {{ start: number|string, minutes: number, strength?: number, rides?: number|null,
 *   activities?: number|null }} wk
 * @param {{ mixed?: boolean }} [opts]
 * @returns {string}
 */
export function volumeReadout(wk, { mixed = false } = {}) {
  const text = mixed
    ? t('chart.readout.volumeMixed', { date: dayLabel(wk.start), minutes: weekMinutes(wk.minutes),
      activities: isNum(wk.activities) ? t('hist.count.activities', { n: wk.activities }) : null,
      strength: wk.strength > 0 ? weekMinutes(wk.strength) : null })
    : t('chart.readout.volume', { date: dayLabel(wk.start), minutes: weekMinutes(wk.minutes),
      rides: isNum(wk.rides) ? t('unit.rides', { n: wk.rides }) : null });
  return dropMissing(text, ' · ').split(' · ').map((part) => part.replace(/ /g, '\u00a0')).join(' · ');
}

/** 2.0: the strength segment — a 45° hatch of 2 px lines in --c-strength (the seven zone hues are taken). */
function hatch(ctx, pal, x, y0, w, h) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y0, w, h);
  ctx.clip();
  ctx.strokeStyle = pal.get('--c-strength');
  if (w < 6) {   // a 52-week column (4 px): too narrow for the hatch to read, so a lighter fill of the same token
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = pal.get('--c-strength');
    ctx.fillRect(x, y0, w, h);
  } else {
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let d = -h; d < w + h; d += 5) {
      ctx.moveTo(x + d, y0 + h);
      ctx.lineTo(x + d + h, y0);
    }
    ctx.stroke();
  }
  ctx.restore();
}

/** One stacked column: no-zone minutes lowest, then Z1 … Z7, then (2.0) the hatched strength minutes; 4 px rounded
 *  top; current week outlined. */
function weekColumn(ctx, pal, wk, x, cw, r, y, base, current) {
  if (wk.minutes > 0) {
    const top = y(wk.minutes);
    ctx.save();
    topRounded(ctx, x, top, cw, base - top, r);
    ctx.clip();
    let acc = 0;
    [[wk.none, '--c-no-zone'], ...wk.zm.map((v, z) => [v, `--pz${z + 1}`])].forEach(([v, color]) => {
      if (v <= 0) return;
      ctx.fillStyle = pal.get(color);
      ctx.fillRect(x, y(acc + v), cw, y(acc) - y(acc + v));
      acc += v;
    });
    if (wk.strength > 0) hatch(ctx, pal, x, y(acc + wk.strength), cw, y(acc) - y(acc + wk.strength));
    ctx.restore();
  }
  if (!current) return;
  ctx.save();
  ctx.strokeStyle = pal.get('--c-text-1');
  ctx.lineWidth = 1.5;
  if (wk.minutes > 0) {
    const top = y(wk.minutes);
    topRounded(ctx, x - 0.75, top - 0.75, cw + 1.5, base - top + 0.75, r + 0.75);
  } else {
    ctx.beginPath();
    ctx.moveTo(x, base - 0.75);
    ctx.lineTo(x + cw, base - 0.75);
  }
  ctx.stroke();
  ctx.restore();
}

/**
 * Minutes per week (UX §10.8): 12 (or 52) columns ≤ 16 px wide (52: 4 px) with 4 px rounded tops, stacked
 * bottom-up by minutes per power zone (minutes without zone data lowest, --c-no-zone); dashed goal line with
 * "Goal 150"; the current (partial) week outlined in text-1; x labels every 4 weeks; y ticks every 60 min;
 * tap → "Week of 16 Nov · 162 min · 4 rides". 2.0 (PLAN §4.8): a week's workout minutes (`strengthMinutes`) stack
 * on top as a hatched Strength segment, with a legend (Rides · Strength); once a week holds another kind than rides
 * the readout and the aria text count activities ("Week of 16 Nov · 63 min · 5 activities · strength 12 min").
 * @param {HTMLCanvasElement} canvas
 * @param {{ start: number|string, minutes: number, zoneMinutes?: number[]|null, strengthMinutes?: number,
 *   rides?: number, activities?: number, current?: boolean }[]|{ weeks: object[], goal?: number|null }} weeks oldest
 *   first; start = the week's Monday (epoch ms or 'YYYY-MM-DD'); minutes = the week's weekly-goal minutes;
 *   zoneMinutes = rides' minutes per power zone Z1…Z7; the week with current: true (default: the last one) is
 *   outlined
 * @param {{ goal?: number|null, ariaLabel?: string }} [opts] goal = settings.goals.weeklyMinutes
 * @returns {{ update(weeks): void, destroy(): void }}
 */
export function volume(canvas, weeks, opts = {}) {
  const st = { weeks: [], goal: positive(opts.goal), mixed: false };
  const chart = shell(canvas, { kind: 'volume', scrub: true, draw });

  function update(d) {
    if (chart.dead) return;
    if (d && !Array.isArray(d) && 'goal' in d) st.goal = positive(d.goal);
    st.weeks = (Array.isArray(d) ? d : arr(d?.weeks)).filter((wk) => wk && typeof wk === 'object').map(normWeek);
    const strength = st.weeks.some((wk) => wk.strength > 0);
    st.mixed = strength || st.weeks.some((wk) => wk.activities !== null && wk.rides !== null && wk.activities > wk.rides);
    chart.legend(strength ? [{ label: t('chart.legend.rides'), series: 'zones' },
      { label: t('chart.legend.strength'), series: 'strength' }] : []);
    const cur = st.weeks.find((wk) => wk.current) ?? st.weeks[st.weeks.length - 1];
    const aria = st.mixed
      ? t('chart.aria.volumeMixed', { weeks: st.weeks.length, minutes: cur ? weekMinutes(cur.minutes) : null,
        strength: cur ? weekMinutes(cur.strength) : null })
      : t('chart.aria.volume', { weeks: st.weeks.length, minutes: cur ? weekMinutes(cur.minutes) : null });
    chart.aria(opts.ariaLabel || dropMissing(aria, ', '));
    chart.now();
  }

  function weekLabels(ctx, pal, list, xc, slot, w, h) {
    const n = list.length;
    const widest = textWidth(ctx, pal, dayLabel(list[n - 1].start)) + 8;
    const every = 4 * Math.max(1, Math.ceil(widest / (slot * 4)));
    let lastLeft = Infinity;
    for (let i = n - 1; i >= 0; i -= every) {
      const str = dayLabel(list[i].start);
      const tw = textWidth(ctx, pal, str);
      const cx = clamp(xc(i), tw / 2, w - tw / 2);
      if (str === '--' || cx + tw / 2 > lastLeft - 4) continue;
      lastLeft = cx - tw / 2;
      label(ctx, pal, str, cx, h - 3, { align: 'center' });
    }
  }

  function draw({ ctx, w, h, pal, scrubX }) {
    const list = st.weeks;
    const n = list.length;
    if (!n) return {};
    const goalText = st.goal ? t('chart.goal', { goal: Math.round(st.goal) }) : '';
    const L = 28;
    const R = w - (goalText ? textWidth(ctx, pal, goalText) + 10 : 4);
    const T = 8;
    const B = h - XAXIS;
    const want = Math.max(60, ...list.map((wk) => wk.minutes * 1.1), st.goal * 1.15);
    const step = tickStep(want, 60, 4);
    const yMax = Math.ceil(want / step) * step;
    const y = (v) => B - (clamp(v, 0, yMax) / yMax) * (B - T);
    for (let v = step; v <= yMax; v += step) {
      hline(ctx, L, R, y(v), pal.get('--c-grid'));
      label(ctx, pal, String(v), L - 4, y(v), { align: 'right', baseline: 'middle' });
    }
    hline(ctx, L, R, B, pal.get('--c-axis'));
    const slot = (R - L) / n;
    const cw = Math.min(n > 20 ? 4 : 16, slot * 0.7);
    const xc = (i) => L + slot * (i + 0.5);
    const flagged = list.findIndex((wk) => wk.current);
    const current = flagged >= 0 ? flagged : n - 1;
    list.forEach((wk, i) => weekColumn(ctx, pal, wk, xc(i) - cw / 2, cw, Math.min(4, cw / 2), y, B, i === current));
    if (st.goal) {
      hline(ctx, L, R, y(st.goal), pal.get('--c-text-2'), { alpha: 0.7, dash: [4, 3] });
      label(ctx, pal, goalText, R + 6, y(st.goal), { baseline: 'middle' });
    }
    weekLabels(ctx, pal, list, xc, slot, w, h);
    if (scrubX === null) return {};
    const i = clamp(Math.floor((scrubX - L) / slot), 0, n - 1);
    const wk = list[i];
    hairline(ctx, pal, xc(i), T, B);
    return { readout: { text: volumeReadout(wk, { mixed: st.mixed }), x: xc(i) } };
  }

  update(weeks);
  return { update, destroy: chart.destroy };
}

// ---- 10.11 rings (SVG) ------------------------------------------------------------------------------------

/**
 * Progress ring (UX §4.5 / §10.11): the §4.5 markup `<svg class="ring__svg" viewBox="0 0 100 100"
 * aria-hidden="true">` with `circle.ring__track` and `circle.ring__val` (r = 45). app.css draws it: surface-3
 * track, brand-gradient arc (#g-ring) with round caps from 12 o'clock clockwise, dash offset from `--p`, the
 * first-paint sweep (--t-ring, --ease-out; 1 ms under reduced motion) and `.ring--done`. update(p) sets `--p`
 * on the svg (0…1; over 1 keeps the full ring, no second lap) — it then wins over a `--p` on the `.ring`
 * wrapper. Call update(p) before inserting `el` so the first paint sweeps; later updates jump.
 * @param {number} [size] outer size in px (52, 64, 120, 128, 132)
 * @param {number} [stroke] stroke width in px (6, 7, 10, 10, 11)
 * @returns {{ el: SVGSVGElement, update(p: number): void, destroy(): void }}
 */
export function ringSvg(size = 120, stroke = 10) {
  const px = isNum(size) && size > 0 ? size : 120;
  const sw = ((isNum(stroke) && stroke > 0 ? stroke : 10) / px) * 100;   // stroke width in viewBox units
  const svg = document.createElementNS(SVGNS, 'svg');
  const set = (el, attrs) => Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, String(v)));
  set(svg, { class: 'ring__svg', viewBox: '0 0 100 100', width: px, height: px, 'aria-hidden': 'true',
    focusable: 'false' });
  svg.style.setProperty('--ring-sw', sw.toFixed(3));   // same values as app.css .ring--52 … .ring--132
  ['ring__track', 'ring__val'].forEach((cls) => {
    const c = document.createElementNS(SVGNS, 'circle');
    set(c, { class: cls, cx: 50, cy: 50, r: 45 });
    svg.appendChild(c);
  });
  let dead = false;

  function update(p) {
    if (dead) return;
    svg.style.setProperty('--p', String(isNum(p) ? clamp(p, 0, 1) : 0));
  }

  function destroy() {
    dead = true;
    svg.remove();
  }

  return { el: svg, update, destroy };
}

// ---- 1.4: shared with charts that live in their own module (js/ui/year-chart.js, UX §7.31) ------------------------
// The shell (sizing, scheduling, palette() at every draw, the redraw on a data-theme change, scrub, the .chart parts)
// and the drawing primitives, so such a chart draws and behaves exactly like the ones above. D54: the weight graph
// (js/ui/weight-chart.js) draws its trend and dots with polyline() and ringDot().
export { shell, label, textWidth, hline, topRounded, hairline, polyline, ringDot };

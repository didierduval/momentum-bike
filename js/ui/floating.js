// Floating numbers (1.5, experimental; UX_SPEC §7.33, ARCHITECTURE §10 D29): what the floating window shows and how
// it is drawn — the support check and the ride menu's row, the five numbers (moving time, power, cadence, heart rate,
// distance) with their labels, units, est. tags, zones and tones, the 480 × 270 layout, the number fit, the redraw
// rule, the dark palette read from the stylesheet's :root tokens and the drawing itself on an injected canvas 2D
// context. Pure: no DOM, no globals, no clock; js/ui/floating-pip.js owns the picture-in-picture side
// (tests/floating.test.mjs).

import { DASH, isNum, fmtDuration, fmtInt, distance as fmtDistance, speed as fmtSpeed } from '../core/format.js';
import { t, zoneShort } from './strings.js';
import { FLOAT_CHOICES, FLOAT_MAX, validateFloat } from '../core/screen-config.js';   // 3.15 (D58): the rider's numbers

/** Sizes and timings of the floating window (UX §7.33). */
export const FLOAT_RULES = Object.freeze({
  width: 480,           // canvas px: the video is 16:9, so the window opens 16:9
  height: 270,
  minGapMs: 250,        // a changed number is drawn at most 4 times a second …
  heartbeatMs: 1000,    // … and the window at least once a second while samples, notifications or the timer run
  staleSec: 3,          // bike data older than this: power and cadence in text-3, as the live tiles (UX §5.2.8)
  firstFrameMs: 2000,   // the start waits this long for the video's first frame before asking for the window
  replayGapMs: 2000,    // a pause of the video (the window's own control) is undone at most this often
});

/** The numbers the window shows, in the order of floatOrder() for the automatic TEB6 screen. */
export const FLOAT_METRICS = Object.freeze(['time', 'power', 'cadence', 'heartRate', 'distance']);

/** Ride-screen big numbers the window can put beside the clock; any other (speed, the time) keeps power there. */
const SECOND = new Set(['power', 'cadence', 'heartRate', 'distance']);
const REST = Object.freeze(['power', 'cadence', 'heartRate', 'distance']);
/** Big cells use the hero words (UX §5.2.4), small cells the small tiles' (UX §5.2.4: "BPM", "KM" / "MI"). 3.15: the
 *  other numbers the rider may float use their tiles' words in both. */
const BIG_LABELS = Object.freeze({ time: 'hero.time', power: 'hero.power', cadence: 'hero.cadence', heartRate: 'hero.hr',
  distance: 'hero.distance', speed: 'hero.speed', kcal: 'tile.kcal', level: 'tile.level', avgPower: 'tile.avgPower',
  avgSpeed: 'tile.avgSpeed', avgHeartRate: 'tile.avgBpm' });
const SMALL_LABELS = Object.freeze({ power: 'hero.power', cadence: 'tile.cadence', heartRate: 'tile.bpm', speed: 'tile.speed',
  kcal: 'tile.kcal', level: 'tile.level', avgPower: 'tile.avgPower', avgSpeed: 'tile.avgSpeed', avgHeartRate: 'tile.avgBpm' });
/** Live bike values that go stale with the bike's silence (distance and the clock are totals, HR has its own 5 s). */
const BIKE_LIVE = new Set(['power', 'cadence']);

/**
 * Whether this browser can float the numbers (UX §7.33): video picture-in-picture (document.pictureInPictureEnabled
 * and HTMLVideoElement#requestPictureInPicture) fed by HTMLCanvasElement#captureStream.
 * @param {{ pipEnabled?: boolean, requestPip?: boolean, captureStream?: boolean }} [env] feature probes (true = there)
 * @returns {{ ok: boolean, reason: null|'pip'|'capture' }}
 */
export function floatSupport({ pipEnabled = false, requestPip = false, captureStream = false } = {}) {
  if (pipEnabled !== true || requestPip !== true) return { ok: false, reason: 'pip' };
  if (captureStream !== true) return { ok: false, reason: 'capture' };
  return { ok: true, reason: null };
}

/**
 * The ride menu's row (UX §5.2.9, §7.33): "Floating numbers (experimental)" with a line saying what it does; "Stop
 * floating numbers" while the window is up or opening (stopping always works); disabled with the reason where the
 * browser can't.
 * @param {{ support?: { ok: boolean }|null, active?: boolean }} [s]
 * @returns {{ title: string, sub: string|null, disabled: boolean }} strings keys
 */
export function floatMenuRow({ support = null, active = false } = {}) {
  if (active === true) return { title: 'float.stop', sub: null, disabled: false };
  if (support?.ok !== true) return { title: 'float.menu', sub: 'float.na', disabled: true };
  return { title: 'float.menu', sub: 'float.sub', disabled: false };
}

/**
 * The cells in drawing order: the moving time, then the ride screen's big number when it is power, cadence, heart
 * rate or distance (else power), then the other three of power · cadence · heart rate · distance. 3.15 (D58): the
 * rider's own numbers instead, when Settings › Bike rides › Floating numbers lists them (1–6, in their order).
 * @param {string|null} hero recorder.slots.hero (frozen at the ride's start)
 * @param {unknown} [chosen] settings.display.float
 * @returns {string[]} the metric keys; floatGeometry() says which cells are big
 */
export function floatOrder(hero, chosen = null) {
  const own = validateFloat(chosen);
  if (own) return own;
  const second = SECOND.has(hero) ? hero : 'power';
  return ['time', second, ...REST.filter((m) => m !== second)];
}

/** How many of `n` cells go in the top row, the big one (3.15): 1–2 all, 6 three by three, else two. */
export function topCount(n) {
  if (n <= 2) return Math.max(0, n);
  return n >= 6 ? 3 : 2;
}

/**
 * Whether the bike's live values are stale (the live tiles' rule, UX §5.2.8): the bike not connected, or its last
 * notification more than FLOAT_RULES.staleSec ago.
 * @param {{ state?: string|null, dataAgeSec?: number|null }} s hub state and LiveStats.dataAgeSec
 * @returns {boolean}
 */
export function bikeStale({ state = null, dataAgeSec = null } = {}) {
  if (state !== 'connected') return true;
  return isNum(dataAgeSec) && dataAgeSec > FLOAT_RULES.staleSec;
}

/** "Z3" on a zone fill, or null without a zone (the HR tile's .ztag text, UX §4.3). */
function zoneTag(z, kind) {
  if (!Number.isInteger(z) || z < 1) return null;
  const text = zoneShort(z, kind).split(' ')[0];
  return text ? { kind: kind === 'hr' ? 'h' : 'p', n: z, text } : null;
}

/** A cell's number, unit and zone: the hero's and tiles' formats (UX §5.2.4, D6). */
function cellValue(key, s, units) {
  const spd = (v) => {
    const d = fmtSpeed(v, units);
    return { num: d.value, unit: d.unit, zone: null };
  };
  switch (key) {
    case 'time': return { num: fmtDuration(s.movingSec), unit: '', zone: null };
    case 'cadence': return { num: fmtInt(s.cadence), unit: t('unit.rpm'), zone: null };
    case 'heartRate': return { num: fmtInt(s.heartRate), unit: t('unit.bpm'), zone: zoneTag(s.hrZone, 'hr') };
    case 'distance': {
      const d = fmtDistance(s.distanceM, units, { decimals: 1 });
      return { num: d.value, unit: d.unit, zone: null };
    }
    // 3.15 (D58): the other ride-screen numbers the rider may float
    case 'speed': return spd(s.speed);
    case 'avgSpeed': return spd(s.avgSpeed);
    case 'avgPower': return { num: fmtInt(s.avgPower), unit: t('unit.w'), zone: null };
    case 'avgHeartRate': return { num: fmtInt(s.avgHr), unit: t('unit.bpm'), zone: null };
    case 'kcal': return { num: fmtInt(s.kcal), unit: t('unit.kcal'), zone: null };
    case 'level': return { num: fmtInt(s.level), unit: isNum(s.levels) ? `/${fmtInt(s.levels)}` : '', zone: null };
    default: return { num: fmtInt(s.power3s ?? s.power ?? null), unit: t('unit.w'), zone: zoneTag(s.powerZone, 'power') };
  }
}

function labelKey(key, big, units) {
  if (big || key === 'time') return BIG_LABELS[key] ?? 'hero.power';
  if (key === 'distance') return units === 'imperial' ? 'tile.mi' : 'tile.km';
  return SMALL_LABELS[key] ?? 'hero.power';
}

/** "est." as on the live screen: power from the estimate, distance and speed from virtual speed (UX §6, D7). */
function estimated(key, sources) {
  if (key === 'power' || key === 'avgPower') return sources?.power === 'estimate';
  if (key === 'distance' || key === 'speed' || key === 'avgSpeed') return sources?.speed === 'virtual';
  return false;
}

/**
 * The five cells (UX §7.33), as the live screen shows them: 3-s power, whole rpm and bpm, the moving time like the
 * header clock, the distance with one decimal in the rider's units; "--" without a value. Big cells (the clock and
 * the one beside it) carry the hero's words and a unit, small cells the small tiles' words ("BPM", "KM" / "MI") and no
 * unit. est. on estimated power and on virtual-speed distance; zone tags only while riding and with a value (the HR
 * tile's rule: the zone tracker can hold the last zone for a second after the reading is gone, and "-- Z3" would
 * read as a zone without a number). Tone: 'missing' (text-3) for "--", 'frozen' (text-2) while paused, 'stale'
 * (text-3) for power and cadence when the bike is silent, else 'live' (text-1). While paused the clock's label reads
 * "Paused" (flag 'paused': warn colour and a pause mark).
 * 3.15 (D58): `metrics` — the rider's numbers (settings.display.float); the top row's cells are big (topCount()).
 * @param {object|null} st LiveStats (recorder.stats())
 * @param {{ units?: string, sources?: object|null, hero?: string|null, stale?: boolean, metrics?: unknown }} [env]
 * @returns {{ key: string, big: boolean, label: string, num: string, unit: string, est: boolean,
 *   zone: { kind: 'p'|'h', n: number, text: string }|null, tone: 'live'|'frozen'|'stale'|'missing',
 *   flag: 'paused'|null }[]}
 */
export function floatCells(st, env = {}) {
  const s = st ?? {};
  const units = env.units === 'imperial' ? 'imperial' : 'metric';
  const paused = s.state === 'paused';
  const order = floatOrder(env.hero ?? null, env.metrics ?? null);
  const top = topCount(order.length);
  return order.map((key, i) => {
    const big = i < top;
    const v = cellValue(key, s, units);
    const tone = v.num === DASH ? 'missing'
      : paused ? 'frozen'
        : env.stale === true && BIKE_LIVE.has(key) ? 'stale' : 'live';
    const flag = key === 'time' && paused ? 'paused' : null;
    return {
      key, big, label: t(flag ? 'hero.paused' : labelKey(key, big, units)), num: v.num, unit: big ? v.unit : '',
      est: estimated(key, env.sources), zone: paused || v.num === DASH ? null : v.zone, tone, flag,
    };
  });
}

/**
 * What to draw now: the cells plus a key that changes only when something drawn changes (the redraw rule compares
 * it, so an unchanged window is not redrawn more than once a second).
 * @param {object|null} st LiveStats
 * @param {Parameters<typeof floatCells>[1]} [env]
 * @returns {{ cells: ReturnType<typeof floatCells>, paused: boolean, key: string }}
 */
export function floatFrame(st, env = {}) {
  const cells = floatCells(st, env);
  const paused = (st ?? {}).state === 'paused';
  const key = JSON.stringify([paused, cells.map((c) => [c.key, c.label, c.num, c.unit, c.est, c.zone?.kind ?? null,
    c.zone?.text ?? null, c.tone, c.flag])]);
  return { cells, paused, key };
}

/**
 * The window's layout (UX §7.33): 8 px margins and gaps; a top row (56 % of the height) of two big cells — the clock
 * a little wider (54 %), since "23:41" is longer than "172 W" — and a bottom row of three equal small cells. 3.15
 * (D58): for `count` numbers (1–6) — 1 or 2 fill the window (two side by side), 3–5 put two big cells over 1–3 small
 * ones, 6 three over three; a row's cells share it equally, except the two big cells over small ones (54 % / 46 %).
 * @param {number} [width]
 * @param {number} [height]
 * @param {number} [count] how many numbers (default 5, as before 3.15)
 * @returns {{ pad: number, gap: number, cells: { x: number, y: number, w: number, h: number, big: boolean }[] }}
 */
export function floatGeometry(width = FLOAT_RULES.width, height = FLOAT_RULES.height, count = 5) {
  const pad = 8;
  const gap = 8;
  const n = Math.min(FLOAT_MAX, Math.max(1, Math.round(Number(count) || 5)));
  const inner = width - 2 * pad;
  const top = topCount(n);
  const bottom = n - top;
  const topH = bottom ? Math.round((height - 2 * pad - gap) * 0.56) : height - 2 * pad;
  const botY = pad + topH + gap;
  const botH = height - pad - botY;
  const row = (k, y, h, big, split = null) => {
    if (split && k === 2) {
      const leftW = Math.round((inner - gap) * split);
      return [{ x: pad, y, w: leftW, h, big }, { x: pad + leftW + gap, y, w: inner - gap - leftW, h, big }];
    }
    const w = (inner - (k - 1) * gap) / k;
    return Array.from({ length: k }, (_, i) => ({ x: pad + i * (w + gap), y, w, h, big }));
  };
  const cells = [...row(top, pad, topH, true, bottom ? 0.54 : null), ...(bottom ? row(bottom, botY, botH, false) : [])];
  return { pad, gap, cells };
}

/** The numbers a window can float, in the editor's order (screen-config FLOAT_CHOICES). */
export const FLOAT_KEYS = FLOAT_CHOICES;

/**
 * Insets, label size, largest numeral and corner radius of a big or a small cell. 3.15: a taller cell (one or two
 * numbers fill the window) lets its number grow with it.
 * @param {boolean} big
 * @param {number} [h] the cell's height (canvas px)
 */
export function cellMetrics(big, h = 0) {
  const m = big
    ? { inX: 16, inTop: 12, inBottom: 14, labelPx: 17, numMax: 120, radius: 18 }
    : { inX: 12, inTop: 11, inBottom: 11, labelPx: 15, numMax: 88, radius: 16 };
  if (big && h > 160) {
    m.labelPx = 20;
    m.numMax = Math.min(220, Math.floor((h - m.inTop - m.labelPx - m.inBottom - 8) / 0.74));
  }
  return m;
}

/** A unit's size and its gap after the number (the hero's 28 px unit beside a 132 px numeral, UX §4.6). */
export const unitPx = (px) => Math.max(14, Math.round(px * 0.3));
export const unitGap = (px) => Math.round(px * 0.06);

/**
 * The number fit (UX §4.6 fit rule, for a canvas): the largest size ≤ maxPx at which the number and its unit fit
 * maxWidth, never below minPx. `measure(text, px, kind)` returns a width at a size (kind 'num' or 'unit').
 * @param {{ num: string, unit?: string, maxPx: number, maxWidth: number,
 *   measure: (text: string, px: number, kind: 'num'|'unit') => number, minPx?: number }} s
 * @returns {number} px
 */
export function fitSize({ num, unit = '', maxPx, maxWidth, measure, minPx = 12 }) {
  const total = (px) => measure(String(num), px, 'num') + (unit ? unitGap(px) + measure(unit, unitPx(px), 'unit') : 0);
  let px = Math.floor(maxPx);
  const w = total(px);
  if (w > maxWidth && w > 0) px = Math.floor(px * (maxWidth / w));
  for (let k = 0; k < 8 && px > minPx && total(px) > maxWidth; k += 1) px -= 1;
  return Math.max(minPx, Math.min(Math.floor(maxPx), px));
}

/**
 * The redraw rule (UX §7.33): always when forced (start, state, settings); otherwise a changed frame at most every
 * FLOAT_RULES.minGapMs, and any frame once FLOAT_RULES.heartbeatMs has passed since the last one.
 * @param {{ changed?: boolean, sinceMs?: number, force?: boolean }} s
 * @returns {boolean}
 */
export function shouldDraw({ changed = false, sinceMs = Infinity, force = false } = {}) {
  if (force === true) return true;
  if (!(sinceMs < FLOAT_RULES.heartbeatMs)) return true;
  return changed === true && sinceMs >= FLOAT_RULES.minGapMs;
}

/**
 * Whether a trigger reads the ride again: samples, state and settings changes always; bike and strap notifications
 * (several a second) and the timer at most every FLOAT_RULES.minGapMs.
 * @param {'start'|'sample'|'state'|'settings'|'data'|'timer'|string} trigger
 * @param {number} sinceCheckMs time since the last read
 * @returns {boolean}
 */
export function checkDue(trigger, sinceCheckMs) {
  if (trigger !== 'data' && trigger !== 'timer') return true;
  return !(sinceCheckMs < FLOAT_RULES.minGapMs);
}

/**
 * Whether the window closes for this recorder state: the ride ended (idle or finished; saved, discarded or
 * auto-finished alike).
 * @param {string|null} state
 * @returns {boolean}
 */
export function floatEnds(state) {
  return state !== 'riding' && state !== 'paused';
}

/** The design tokens the window paints with (the dark :root block of UX §2.1; the font of §2.1 too). */
export const FLOAT_TOKENS = Object.freeze({
  bg: '--c-bg', cell: '--c-surface-1', text1: '--c-text-1', text2: '--c-text-2', text3: '--c-text-3',
  est: '--c-est', estSoft: '--c-est-soft', warn: '--c-warn', onZone: '--c-on-zone', font: '--font',
  p1: '--pz1', p2: '--pz2', p3: '--pz3', p4: '--pz4', p5: '--pz5', p6: '--pz6', p7: '--pz7',
  h1: '--hz1', h2: '--hz2', h3: '--hz3', h4: '--hz4', h5: '--hz5',
});

/**
 * The palette from a token reader (`read('--c-bg')` → '#0A0C10'): each FLOAT_TOKENS value, trimmed ('' when missing;
 * the font falls back to sans-serif). No colour is written here: they all come from css/app.css.
 * @param {(name: string) => string} read
 * @returns {Readonly<Record<keyof typeof FLOAT_TOKENS, string>>}
 */
export function floatPalette(read) {
  const out = {};
  for (const [name, token] of Object.entries(FLOAT_TOKENS)) {
    let v = '';
    try { v = String(read?.(token) ?? '').trim(); } catch { v = ''; }
    out[name] = v;
  }
  if (!out.font) out.font = 'sans-serif';
  return Object.freeze(out);
}

/**
 * A reader of the dark tokens: the first top-level `:root` style rule that defines --c-bg (UX §2.1 — the light theme
 * lives in `:root[data-theme="light"]`), so the window keeps the app's dark style in both themes, like the toast.
 * Sheets that can't be read (another origin) are skipped. With `zones: 'cb'` (Settings › App › Zone colours, 1.5
 * UX §7.35) the zone tokens come from the dark `html[data-zones="cb"]` rule first, so the window follows that palette.
 * @param {Iterable<{ cssRules?: Iterable<{ selectorText?: string, style?: { getPropertyValue(n: string): string } }> }>|null} sheets
 *   document.styleSheets
 * @param {{ zones?: string|null }} [opts] `<html data-zones>`
 * @returns {((name: string) => string)|null} null when no such rule is found
 */
export function rootTokenReader(sheets, { zones = null } = {}) {
  let root = null;
  let cb = null;
  for (const sheet of sheets ?? []) {
    let rules = null;
    try { rules = sheet?.cssRules ?? null; } catch { rules = null; }
    for (const rule of rules ?? []) {
      const style = rule?.style;
      if (typeof style?.getPropertyValue !== 'function') continue;
      if (!root && rule?.selectorText === ':root' && String(style.getPropertyValue('--c-bg') ?? '').trim()) root = style;
      else if (!cb && rule?.selectorText === 'html[data-zones="cb"]') cb = style;
    }
  }
  if (!root) return null;
  const over = zones === 'cb' ? cb : null;
  return (name) => {
    const v = over ? String(over.getPropertyValue(name) ?? '').trim() : '';
    return v || String(root.getPropertyValue(name) ?? '');
  };
}

// ---- drawing ----------------------------------------------------------------------------------------------------

const TONE = Object.freeze({ live: 'text1', frozen: 'text2', stale: 'text3', missing: 'text3' });

/** Width of `text` at `px` (numbers bold and a little tight like the ride numerals, units semibold, labels spaced). */
function measurer(g, font) {
  return (text, px, kind) => {
    setFont(g, font, px, kind);
    return g.measureText(String(text)).width;
  };
}

function setFont(g, font, px, kind) {
  const weight = kind === 'unit' ? 600 : kind === 'zone' ? 800 : 700;
  g.font = `${weight} ${px}px ${font}`;
  const spacing = kind === 'num' ? -0.02 * px : kind === 'label' ? 0.08 * px : 0;
  g.letterSpacing = `${spacing.toFixed(2)}px`;
}

function box(g, x, y, w, h, r, fill) {
  g.fillStyle = fill;
  g.beginPath();
  if (typeof g.roundRect === 'function') g.roundRect(x, y, w, h, r);
  else g.rect(x, y, w, h);
  g.fill();
}

/** A tag (est. or zone) on a label row: its box and centred text; returns its width. */
function tag(g, { text, x, midY, px, font, kind, fill, ink, right = false }) {
  setFont(g, font, px, kind);
  const w = Math.ceil(g.measureText(text).width) + 2 * (kind === 'zone' ? 7 : 6);
  const h = px + 6;
  const left = right ? x - w : x;
  box(g, left, Math.round(midY - h / 2), w, h, 6, fill);
  g.fillStyle = ink;
  g.textBaseline = 'middle';
  g.textAlign = 'center';
  g.fillText(text, left + w / 2, midY);
  g.textAlign = 'left';
  return w;
}

/** The label row's size: the cell's label size, smaller (≥ 11 px) when label and tags don't fit, the zone tag last. */
function labelLayout(g, c, m, font, avail) {
  const est = c.est ? t('common.est') : '';
  const text = String(c.label).toUpperCase();
  const width = (px, withZone) => {
    const lw = measurer(g, font)(text, px, 'label');
    const ew = est ? 8 + measurer(g, font)(est, px - 3, 'est') + 12 : 0;
    const zw = withZone && c.zone ? 8 + measurer(g, font)(c.zone.text, px - 2, 'zone') + 14 : 0;
    const pw = c.flag === 'paused' ? 18 : 0;
    return lw + ew + zw + pw;
  };
  for (const withZone of [true, false]) {
    for (let px = m.labelPx; px >= 11; px -= 1) {
      if (width(px, withZone) <= avail) return { px, text, est, zone: withZone ? c.zone : null };
    }
  }
  return { px: 11, text, est, zone: null };
}

function drawCell(g, c, r, p, font, numPx) {
  const m = cellMetrics(r.big, r.h);
  box(g, r.x, r.y, r.w, r.h, m.radius, p.cell);
  const left = r.x + m.inX;
  const right = r.x + r.w - m.inX;
  const lab = labelLayout(g, c, m, font, right - left);
  const midY = r.y + m.inTop + m.labelPx / 2;
  let x = left;
  if (c.flag === 'paused') {               // the pause mark before "PAUSED" (two bars, the i-pause glyph)
    const bh = lab.px - 3;
    g.fillStyle = p.warn;
    g.fillRect(x, Math.round(midY - bh / 2), 4, bh);
    g.fillRect(x + 8, Math.round(midY - bh / 2), 4, bh);
    x += 18;
  }
  setFont(g, font, lab.px, 'label');
  g.fillStyle = c.flag === 'paused' ? p.warn : p.text2;
  g.textBaseline = 'middle';
  g.fillText(lab.text, x, midY);
  x += g.measureText(lab.text).width + 8;
  if (lab.est) tag(g, { text: lab.est, x, midY, px: lab.px - 3, font, kind: 'est', fill: p.estSoft, ink: p.est });
  if (lab.zone) {
    tag(g, { text: lab.zone.text, x: right, midY, px: lab.px - 2, font, kind: 'zone', fill: p[`${lab.zone.kind}${lab.zone.n}`],
      ink: p.onZone, right: true });
  }
  const base = r.y + r.h - m.inBottom;
  setFont(g, font, numPx, 'num');
  g.fillStyle = p[TONE[c.tone] ?? 'text1'];
  g.textBaseline = 'alphabetic';
  g.fillText(c.num, left, base);
  if (c.unit) {
    const w = g.measureText(c.num).width;
    setFont(g, font, unitPx(numPx), 'unit');
    g.fillStyle = p.text2;
    g.fillText(c.unit, left + w + unitGap(numPx), base);
  }
}

/**
 * Draw a frame on a canvas 2D context (UX §7.33): the page colour, five rounded cells on surface-1, each with its
 * label row (text-2 words, uppercase like every short label; the est. tag in est on est-soft; the zone tag "Z3" in
 * on-zone on the zone fill, right-aligned) and its number (text-1 live, text-2 frozen, text-3 stale or "--") with the
 * unit in text-2. The numbers of a row share one size — the smaller fit — so a row reads evenly; it changes only when
 * a number gets longer or shorter. Returns the two row sizes.
 * @param {CanvasRenderingContext2D} g
 * @param {{ cells: ReturnType<typeof floatCells> }} frame floatFrame()
 * @param {ReturnType<typeof floatPalette>} palette
 * @param {{ width?: number, height?: number }} [size]
 * @returns {{ big: number|null, small: number|null }}
 */
export function drawFloat(g, frame, palette, { width = FLOAT_RULES.width, height = FLOAT_RULES.height } = {}) {
  const p = palette ?? floatPalette(() => '');
  const font = p.font || 'sans-serif';
  const geo = floatGeometry(width, height, frame?.cells?.length ?? 5);
  const boxes = (frame?.cells ?? []).map((c, i) => ({ c, r: geo.cells[i] })).filter((b) => b.r);
  const sizes = { big: Infinity, small: Infinity };
  const measure = measurer(g, font);
  for (const { c, r } of boxes) {
    const m = cellMetrics(r.big, r.h);
    const px = fitSize({ num: c.num, unit: c.unit, maxPx: m.numMax, maxWidth: r.w - 2 * m.inX, measure });
    const row = r.big ? 'big' : 'small';
    sizes[row] = Math.min(sizes[row], px);
  }
  g.save?.();
  g.textAlign = 'left';
  g.fillStyle = p.bg;
  g.fillRect(0, 0, width, height);
  for (const { c, r } of boxes) drawCell(g, c, r, p, font, sizes[r.big ? 'big' : 'small']);
  g.letterSpacing = '0px';
  g.restore?.();
  return { big: Number.isFinite(sizes.big) ? sizes.big : null, small: Number.isFinite(sizes.small) ? sizes.small : null };
}

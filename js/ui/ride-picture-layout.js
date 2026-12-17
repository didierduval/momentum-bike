// Ride picture (1.4, UX §7.32, ARCHITECTURE §10 D28), the pure part: what goes on the 1080 × 1350 PNG a rider
// shares from the post-ride summary or a ride's ⋯ menu, and where. pictureModel() picks the content — the ride name
// and date, the big numbers in the rider's units (est. where estimated), the celebration or the demo mark, the power
// line or the zone bar; pictureLayout() fits the text and turns it into draw items in canvas pixels. No DOM:
// js/ui/ride-picture.js measures the text with the canvas, draws the items and shares the PNG. One fixed look, the
// dark theme's tokens (PICTURE_COLORS, held to css/app.css by tests/ride-picture.test.mjs), whatever theme is shown.

import { DASH, DATE_LOCALE, distance, fmtClock, fmtDuration, fmtInt, isNum } from '../core/format.js';
import { isDemoRide, largestRemainder, powerZones, zoneOf } from '../ride/metrics.js';
import { t, zoneShort } from './strings.js';
import { HR_CARD_MIN_SEC, celebrationModel, displayName, hrSeconds, rideEstimates } from './views/detail.js';

const W = 1080;
const H = 1350;
const M = 72;                 // outer margin
const CW = W - 2 * M;         // content width, 936
const ASC = 0.74;             // figure and capital height of the system sans (Roboto: 0.71) as a share of the size
const DESC = 0.24;            // descender depth below the baseline
const ELLIPSIS = '…';

/** Picture size and margin (canvas px) and the type metrics the layout assumes (UX §7.32). */
export const PICTURE = Object.freeze({ width: W, height: H, margin: M, ascent: ASC, descent: DESC });

/** Columns of the power line (fewer on a ride shorter than that many seconds). */
export const POWER_COLUMNS = 120;
/** The power line needs this many seconds with power; otherwise the zone bar (UX §7.32). */
export const MIN_POWER_SAMPLES = 60;

/**
 * The picture's dark look with the Sunset accent: the dark theme's tokens (UX §2.1, css/app.css :root) — the default
 * palette (1.4–3.7.0 its only one); 3.7.1 pictureColors() gives the light one and the accents'. The washes are the two
 * stops at a low alpha (decorative).
 */
export const PICTURE_COLORS = Object.freeze({
  bg: '#0A0C10',                          // --c-bg
  surface1: '#14171E',                    // --c-surface-1: the cards
  surface3: '#262B37',                    // --c-surface-3: the demo mark, the logo's ring track
  line: 'rgb(255 255 255 / .07)',         // --c-line: card hairlines, the divider in the numbers card
  text1: '#F3F5F9',                       // --c-text-1: name, numbers, wordmark
  text2: '#A8AFBD',                       // --c-text-2: units, labels, tagline
  onBrand: '#1A0711',                     // --c-on-brand: words and icon on the sunset
  brandA: '#FF8A4C',                      // --c-brand-a: sunset start
  brandB: '#FF2E93',                      // --c-brand-b: sunset end
  brandText: '#FF7DB2',                   // --c-brand-text: the date overline
  est: '#FFC56B',                         // --c-est: the "est." tag
  estSoft: 'rgb(255 176 32 / .12)',       // --c-est-soft
  power: Object.freeze(['#8A94A6', '#3D8BFF', '#2FD37A', '#FFD23F', '#FF8A2A', '#FF4A4A', '#B15CFF']), // --pz1…7
  hr: Object.freeze(['#8A94A6', '#3D8BFF', '#2FD37A', '#FF8A2A', '#FF4A4A']),                         // --hz1…5
  neutral: 'rgb(168 175 189 / .6)',       // text-2 at 60 %: power columns without zones (no FTP), as the live trend
  glowB: 'rgb(255 46 147 / .16)',         // brand-b wash, top right
  glowA: 'rgb(255 138 76 / .10)',         // brand-a wash, bottom left
});

/**
 * 3.7.1 (UX §7.32): the picture in the light theme — its tokens (UX §2.1.1, css/app.css :root[data-theme="light"]); the
 * washes are the two stops at 12 % and 8 %, and the columns without zones are text-2 at 70 % (60 % is under 3:1 on
 * white).
 */
export const PICTURE_COLORS_LIGHT = Object.freeze({
  bg: '#F2F4F7',                          // --c-bg
  surface1: '#FFFFFF',                    // --c-surface-1: the cards
  surface3: '#E1E5EB',                    // --c-surface-3: the demo mark, the logo's ring track
  line: 'rgb(17 20 27 / .09)',            // --c-line
  text1: '#11141B',                       // --c-text-1
  text2: '#4A5160',                       // --c-text-2
  onBrand: '#1A0711',                     // --c-on-brand
  brandA: '#D85424',                      // --c-brand-a: the deeper sunset
  brandB: '#F0207F',                      // --c-brand-b
  brandText: '#B8124F',                   // --c-brand-text
  est: '#7A4700',                         // --c-est
  estSoft: 'rgb(255 176 32 / .18)',       // --c-est-soft
  power: Object.freeze(['#808A9C', '#3A84F2', '#1F9D55', '#B07F00', '#DB6511', '#F23F3F', '#B15CFF']), // --pz1…7
  hr: Object.freeze(['#808A9C', '#3A84F2', '#1F9D55', '#DB6511', '#F23F3F']),                         // --hz1…5
  neutral: 'rgb(74 81 96 / .7)',          // text-2 at 70 %
  glowB: 'rgb(240 32 127 / .12)',         // brand-b wash, top right
  glowA: 'rgb(216 84 36 / .08)',          // brand-a wash, bottom left
});

/** 3.7.1: each accent's two stops, its words and the words on its gradient — dark, then light (css/app.css 1d). */
const PICTURE_ACCENTS = Object.freeze({
  ocean: Object.freeze([['#38D3F2', '#4C7DFF', '#94B6FF', '#04122B'], ['#087A9A', '#2F5BE8', '#1F45C2', '#FFFFFF']]),
  violet: Object.freeze([['#D684FF', '#8061FF', '#C7A9FF', '#170730'], ['#A146D6', '#6B3FE0', '#5729C2', '#FFFFFF']]),
  mint: Object.freeze([['#7DF2C6', '#20BCD4', '#80E8D3', '#03201B'], ['#0C8064', '#0B7896', '#076956', '#FFFFFF']]),
  lime: Object.freeze([['#E6F65A', '#7FDB3D', '#C4F08C', '#132004'], ['#527A0A', '#2F7F1C', '#356A0D', '#FFFFFF']]),
  graphite: Object.freeze([['#F3F5F9', '#A8AFBD', '#E3E7EE', '#0A0C10'], ['#4A5263', '#11141B', '#2B303B', '#FFFFFF']]),
});

/** 3.7.2: the colour-blind friendly zone fills (UX §7.35, css/app.css 1c) — dark, then light. */
const PICTURE_ZONES_CB = Object.freeze([
  Object.freeze({ power: Object.freeze(['#8F9399', '#3F87D5', '#33CFA8', '#FCE115', '#E1903F', '#D6465A', '#A88AF3']),
    hr: Object.freeze(['#8F9399', '#3F87D5', '#33CFA8', '#E1903F', '#D6465A']) }),
  Object.freeze({ power: Object.freeze(['#848A93', '#2D5AB1', '#009C7E', '#B48400', '#9C4503', '#ED4E66', '#9C6CF0']),
    hr: Object.freeze(['#848A93', '#2D5AB1', '#009C7E', '#9C4503', '#ED4E66']) }),
]);

const triplet = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(' ');

/**
 * 3.7.1 (UX §7.32, §7.66): the picture's palette for the look the app shows — the dark or the light tokens, with the
 * accent's two stops, its words and the words on its gradient (the washes come from the stops); 3.7.2 and its zone
 * colours ('cb': the colour-blind friendly fills of that theme). The dark Sunset with the standard zones is
 * PICTURE_COLORS itself; an unknown theme, accent or zone palette falls back to dark, Sunset and standard.
 * @param {{ theme?: string, accent?: string, zones?: string }} [look]
 * @returns {typeof PICTURE_COLORS}
 */
export function pictureColors({ theme = 'dark', accent = 'sunset', zones = 'standard' } = {}) {
  const light = theme === 'light';
  const base = light ? PICTURE_COLORS_LIGHT : PICTURE_COLORS;
  const own = Object.hasOwn(PICTURE_ACCENTS, accent) ? PICTURE_ACCENTS[accent][light ? 1 : 0] : null;
  const cb = zones === 'cb' ? PICTURE_ZONES_CB[light ? 1 : 0] : null;
  if (!own && !cb) return base;
  const out = { ...base };
  if (own) {
    const [brandA, brandB, brandText, onBrand] = own;
    Object.assign(out, {
      brandA, brandB, brandText, onBrand,
      glowB: `rgb(${triplet(brandB)} / ${light ? '.12' : '.16'})`,
      glowA: `rgb(${triplet(brandA)} / ${light ? '.08' : '.10'})`,
    });
  }
  if (cb) Object.assign(out, { power: cb.power, hr: cb.hr });
  return Object.freeze(out);
}

/** 3.7.1: a palette as pictureColors() makes them. */
export function isPicturePalette(colors) {
  return !!colors && typeof colors === 'object' && typeof colors.bg === 'string' && Array.isArray(colors.power);
}

/** 3.7.1: the palette of the layout under way (withPictureColors); the helpers below read it. */
let C = PICTURE_COLORS;

/**
 * 3.7.1: lay a picture out in `colors` — pictureLayout() and js/ui/share-picture-layout.js listPictureLayout() run
 * through it; the dark Sunset comes back afterwards, even when the layout throws. Layouts are synchronous, so nothing
 * else runs in between.
 * @template T
 * @param {object} colors pictureColors()
 * @param {(colors: typeof PICTURE_COLORS) => T} layout
 * @returns {T}
 */
export function withPictureColors(colors, layout) {
  const keep = C;
  C = isPicturePalette(colors) ? colors : PICTURE_COLORS;
  try {
    return layout(C);
  } finally {
    C = keep;
  }
}

/** Font of an item: size in px, weight, tracking in em (the letter spacing is tracking × size). */
const font = (size, weight, tracking = 0) => ({ size, weight, tracking });
const upper = (s) => String(s ?? '').toLocaleUpperCase(DATE_LOCALE);
const glyphs = (s) => Array.from(String(s ?? ''));
const pad2 = (n) => String(n).padStart(2, '0');

// ---- what goes on the picture ------------------------------------------------------------------------------------

function validDate(ms) {
  if (!isNum(ms)) return null;
  const d = new Date(ms);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * "momentum-ride-2026-11-25.png": the ride's local start date (today's when the ride has none).
 * @param {number|null} startedAt epoch ms
 * @param {number} [now]
 */
export function pictureFileName(startedAt, now = Date.now()) {
  const d = validDate(startedAt) ?? validDate(now) ?? new Date(0);
  return t('picture.file', { date: `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}` });
}

/**
 * The date line, always with the year (a picture travels): "Wed 25 Nov 2026 · 18:12" — day words in DATE_LOCALE,
 * the clock in the phone's 12 / 24-hour format. '' without a valid start.
 * @param {number|null} startedAt epoch ms
 */
export function pictureWhen(startedAt) {
  const d = validDate(startedAt);
  if (!d) return '';
  const parts = new Intl.DateTimeFormat(DATE_LOCALE,
    { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).formatToParts(d);
  const pick = (type) => parts.find((p) => p.type === type)?.value;
  const day = [pick('weekday'), pick('day'), pick('month'), pick('year')].filter(Boolean).join(' ');
  return t('picture.when', { day, time: fmtClock(startedAt) });
}

const stat = (key, value, unit, est = false) => ({
  key, value, unit: value === DASH ? '' : unit, label: t(`label.${key}`), est: est === true,
});

/**
 * The big numbers, in this order: moving time, distance, average power, average heart rate, calories. A number the
 * ride doesn't have is left out (no distance or power at 0, heart rate only with the summary's Heart rate card,
 * ≥ 60 s of readings); `est` follows the app's est. rule (estimated power, virtual speed, calories from estimated
 * power). Values as the summary shows them, units in the rider's setting.
 * @param {object} ride
 * @param {'metric'|'imperial'} [units]
 * @returns {{ key: string, value: string, unit: string, label: string, est: boolean }[]}
 */
export function pictureStats(ride, units = 'metric', { hr = true } = {}) {
  const s = ride?.summary ?? {};
  const est = rideEstimates(ride);
  const out = [stat('movingTime', fmtDuration(s.movingSec), '')];
  if (isNum(s.distanceM) && s.distanceM > 0) {
    const d = distance(s.distanceM, units);
    out.push(stat('distance', d.value, t(`unit.${d.unit}`), est.distance));
  }
  if (isNum(s.avgPower) && s.avgPower > 0) out.push(stat('avgPower', fmtInt(s.avgPower), t('unit.w'), est.power));
  if (hr && isNum(s.avgHr) && s.avgHr > 0 && hrSeconds(s) >= HR_CARD_MIN_SEC) {   // 2.10.3: hr false leaves it out
    out.push(stat('avgHr', fmtInt(s.avgHr), t('unit.bpm')));
  }
  if (isNum(s.kcal) && s.kcal > 0) out.push(stat('kcal', fmtInt(s.kcal), t('unit.kcal'), est.kcal));
  return out;
}

/**
 * The line under the name: the summary's celebration (UX §5.4.1) on the sunset — "New personal best · 20-min power ·
 * 196 W est." — or, for a demo ride, the plain "Demo ride" mark (a simulated ride is never passed off as real); null
 * for a plain header.
 * @param {object} ride
 * @param {'metric'|'imperial'} [units]
 * @returns {{ kind: string, icon: string|null, text: string, brand: boolean } | null}
 */
export function pictureHighlight(ride, units = 'metric') {
  if (isDemoRide(ride)) return { kind: 'demo', icon: null, text: t('picture.demo'), brand: false };
  const cel = celebrationModel(ride, { units });
  if (cel.level === 'plain' || !cel.over) return null;
  return { kind: cel.level, icon: cel.icon, brand: true,
    text: t('picture.highlight', { over: cel.over, title: cel.title, est: cel.est ? t('common.est') : null }) };
}

/**
 * The power line's columns: `count` equal slices of the ride's 1 Hz power (fewer on a shorter ride), each the mean
 * of its valid seconds (0–2000 W; coasting zeros count, as in the average) with its power zone; a slice without a
 * valid second is null (a gap).
 * @param {(number|null)[]} power streams.power
 * @param {{ count?: number, zones?: object[]|null }} [opts] zones: metrics.powerZones(ftp)
 * @returns {({ watts: number, zone: number|null } | null)[]}
 */
export function powerColumns(power, { count = POWER_COLUMNS, zones = null } = {}) {
  const vals = Array.isArray(power) ? power : [];
  const n = Math.min(Math.max(0, Math.floor(count)), vals.length);
  const out = [];
  for (let i = 0; i < n; i += 1) {
    const from = Math.floor((i * vals.length) / n);
    const to = Math.floor(((i + 1) * vals.length) / n);
    let sum = 0;
    let k = 0;
    for (let j = from; j < to; j += 1) {
      const v = vals[j];
      if (isNum(v) && v >= 0 && v <= 2000) {
        sum += v;
        k += 1;
      }
    }
    out.push(k ? { watts: sum / k, zone: Array.isArray(zones) ? zoneOf(sum / k, zones) : null } : null);
  }
  return out;
}

/**
 * The zone bar: time in power zones (else heart-rate zones) as shares of the ride in zone order, zones under 1 %
 * dropped (as the zone-mix strip, UX §10.5), and a legend of the zones holding ≥ 10 %, the three largest, in zone
 * order: "Z2 Endurance · 45 %" (largest-remainder percentages). Null without zone data.
 * @param {object} summary
 * @param {{ hr?: boolean }} [opts] hr false (4.17.1): no heart-rate zones either
 * @returns {{ zoneKind: 'power'|'hr', segments: { zone: number, share: number }[],
 *   legend: { zone: number, text: string }[] } | null}
 */
export function zoneSegments(summary, { hr = true } = {}) {
  for (const [zoneKind, key] of [['power', 'powerZoneSecs'], ['hr', 'hrZoneSecs']]) {
    const secs = zoneKind === 'hr' && !hr ? null : summary?.[key];
    if (!Array.isArray(secs) || !secs.length) continue;
    const vals = secs.map((v) => (isNum(v) && v > 0 ? v : 0));
    const total = vals.reduce((a, b) => a + b, 0);
    if (total <= 0) continue;
    const pcts = largestRemainder(vals);
    const shares = vals.map((sec, i) => ({ zone: i + 1, share: sec / total, pct: pcts[i] }));
    const segments = shares.filter((z) => z.share >= 0.01).map(({ zone, share }) => ({ zone, share }));
    const legend = shares.filter((z) => z.share >= 0.1).sort((a, b) => b.share - a.share || a.zone - b.zone)
      .slice(0, 3).sort((a, b) => a.zone - b.zone)
      .map((z) => ({ zone: z.zone, text: t('picture.zone', { zone: zoneShort(z.zone, zoneKind), pct: z.pct }) }));
    return { zoneKind, segments, legend };
  }
  return null;
}

/**
 * The small chart: the power line when the streams have ≥ MIN_POWER_SAMPLES seconds of power — columns in the zone
 * colours of the FTP the ride was recorded with (neutral without one) and the zone bar's legend of its main power
 * zones, so the colours have names — else the zone bar, else nothing. The power line carries the ride's zone bar as
 * `fallback`: pictureLayout() draws it when the power line has no room (a two-line name over a highlight).
 * @param {object} ride
 * @param {object|null} streams
 * @returns {{ kind: 'power', columns: object[], peak: number, zoned: boolean, legend: object[],
 *   fallback: { kind: 'zones', zoneKind: string, segments: object[], legend: object[] } | null }
 *   | { kind: 'zones', zoneKind: string, segments: object[], legend: object[] } | null}
 */
export function pictureChart(ride, streams, { hr = true } = {}) {
  const zoneBar = () => {
    const zones = zoneSegments(ride?.summary, { hr });
    return zones ? { kind: 'zones', ...zones } : null;
  };
  const power = Array.isArray(streams?.power) ? streams.power : [];
  if (power.filter((v) => isNum(v) && v > 0 && v <= 2000).length >= MIN_POWER_SAMPLES) {
    const ftp = ride?.summary?.ftp;
    const zones = powerZones(isNum(ftp) && ftp > 0 ? ftp : null);
    const columns = powerColumns(power, { zones });
    const peak = columns.reduce((m, c) => Math.max(m, c?.watts ?? 0), 0);
    const zoned = Array.isArray(zones);
    const legend = zoned ? zoneSegments({ powerZoneSecs: ride?.summary?.powerZoneSecs })?.legend ?? [] : [];
    if (peak > 0) return { kind: 'power', columns, peak, zoned, legend, fallback: zoneBar() };
  }
  return zoneBar();
}

/**
 * Everything the picture of a ride shows (UX §7.32), as display strings — never the rider's own name, which is not
 * part of a ride. `title` is the share title (the ride name), `fileName` the download name.
 * @param {object} ride
 * @param {object|null} streams
 * @param {{ units?: 'metric'|'imperial', now?: number }} [opts]
 */
export function pictureModel(ride, streams, { units = 'metric', now = Date.now(), hr = true } = {}) {
  const u = units === 'imperial' ? 'imperial' : 'metric';
  const name = displayName(ride);
  return {
    name,
    when: pictureWhen(ride?.startedAt),
    stats: pictureStats(ride, u, { hr }),   // 2.10.3 Share what you did: the heart rate only when ticked
    highlight: pictureHighlight(ride, u),
    chart: pictureChart(ride, streams, { hr }),
    demo: isDemoRide(ride),
    title: name,
    fileName: pictureFileName(ride?.startedAt, now),
  };
}

// ---- text fitting ------------------------------------------------------------------------------------------------

/**
 * `text` cut with "…" to fit `maxWidth` (whole characters: a cut never splits a surrogate pair).
 * @param {string} text
 * @param {(text: string, font: { size: number, weight: number, tracking: number }) => number} measure px width
 * @param {{ size: number, weight: number, tracking: number }} f
 * @param {number} maxWidth
 */
export function ellipsize(text, measure, f, maxWidth) {
  const s = String(text ?? '');
  if (measure(s, f) <= maxWidth) return s;
  const cs = glyphs(s);
  let lo = 0;
  let hi = cs.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (measure(`${cs.slice(0, mid).join('').trimEnd()}${ELLIPSIS}`, f) <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return `${cs.slice(0, lo).join('').trimEnd()}${ELLIPSIS}`;
}

/**
 * Greedy word wrap of `text` (runs of white space are one space) on lines no wider than `maxWidth`; a word wider than
 * a line is cut between characters.
 * @returns {string[]}
 */
export function wrapWords(text, measure, f, maxWidth) {
  const words = String(text ?? '').trim().split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (measure(next, f) <= maxWidth) {
      line = next;
      continue;
    }
    if (line) lines.push(line);
    let rest = glyphs(word);
    while (rest.length > 1 && measure(rest.join(''), f) > maxWidth) {
      let n = rest.length - 1;
      while (n > 1 && measure(rest.slice(0, n).join(''), f) > maxWidth) n -= 1;
      lines.push(rest.slice(0, n).join(''));
      rest = rest.slice(n);
    }
    line = rest.join('');
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * The largest size from `max` down to `min` (in `step`s) at which `text` takes at most `maxLines` lines of
 * `maxWidth` with every word whole (`fits`); else, at `min`, the text wrapped anyway with its last line cut by "…".
 * @param {string} text
 * @param {Function} measure see ellipsize()
 * @param {{ maxWidth: number, max: number, min: number, step?: number, maxLines?: number, weight?: number,
 *   tracking?: number }} opts
 * @returns {{ size: number, lines: string[], fits: boolean }}
 */
export function fitText(text, measure, { maxWidth, max, min, step = 2, maxLines = 1, weight = 400, tracking = 0 }) {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!s) return { size: max, lines: [], fits: true };
  const words = s.split(' ');
  for (let size = max; size >= min; size -= step) {
    const f = font(size, weight, tracking);
    if (!words.every((w) => measure(w, f) <= maxWidth)) continue;
    const lines = wrapWords(s, measure, f, maxWidth);
    if (lines.length <= maxLines) return { size, lines, fits: true };
  }
  const f = font(min, weight, tracking);
  const lines = wrapWords(s, measure, f, maxWidth);
  if (lines.length > maxLines) {
    const head = lines.slice(0, Math.max(0, maxLines - 1));
    const tail = ellipsize(lines.slice(head.length).join(' '), measure, f, maxWidth);
    return { size: min, lines: [...head, tail], fits: false };
  }
  return { size: min, lines, fits: false };
}

/**
 * The largest size from `max` down to `min` (in `step`s) at which `widthAt(size)` ≤ `maxWidth`; `min` when none.
 * @param {(size: number) => number} widthAt
 * @param {number} maxWidth
 * @param {{ max: number, min: number, step?: number }} range
 */
export function fitSize(widthAt, maxWidth, { max, min, step = 2 }) {
  for (let size = max; size >= min; size -= step) if (widthAt(size) <= maxWidth) return size;
  return min;
}

// ---- layout --------------------------------------------------------------------------------------------------------

/** Type of the picture (UX §7.32): size px · weight · tracking em; the title and the numbers shrink to fit. */
export const PICTURE_TYPE = Object.freeze({
  date: font(28, 700, 0.1),
  title: Object.freeze({ weight: 800, tracking: -0.015, one: [96, 72], two: [72, 56], lineHeight: 1.08 }),
  highlight: font(30, 700),
  heroValue: Object.freeze({ weight: 800, tracking: -0.03, max: 136, min: 72, unit: 0.36 }),
  heroLabel: font(24, 700, 0.08),
  rowValue: Object.freeze({ weight: 800, tracking: -0.03, max: 80, min: 44, unit: 0.45 }),
  rowLabel: font(22, 700, 0.08),
  est: font(22, 700),
  chartLabel: font(24, 700, 0.1),
  legend: font(26, 600),
  wordmark: font(44, 800, -0.015),
  tagline: font(26, 500),
});

const TY = PICTURE_TYPE;
const CARD_PAD = 44;          // numbers card padding
const CHART_PAD = 36;         // chart card padding
const COL_GAP = 32;           // between number columns
const BLOCK_GAP = 32;         // between the two cards
const LOGO = 72;              // logo square in the footer
const PILL_H = 68;            // highlight pill
const EST_H = 34;             // est. tag
const LEGEND_ROW = 44;        // one row of the zone legend
const ZONE_BAR = 56;          // height of the zone bar
const PLOT_MIN = 96;          // the power columns need this much height, else the zone bar stands in for them
const CHART_MAX = 440;

/**
 * Where everything goes on the 1080 × 1350 picture, as draw items in paint order — `rect` (x, y, w, h, r, fill
 * colour or 'brand' for the sunset, optional stroke), `bar` (a column with rounded top), `text` (x, y = baseline,
 * size, weight, tracking, colour, align), `glow` (radial wash), `logo` and `icon` (a sprite icon name) — plus the
 * named boxes of each block (`header`, `title`, `highlight`, `stats`, `chart`, `footer`) for the tests. The header
 * stacks from the top margin, the footer sits on the bottom margin and the two cards are centred between them; the
 * power line takes the height left (at most a 440 px card), and when less than 96 px of plot would remain its zone
 * bar (`fallback`) stands in for it — even the tallest header and numbers leave room for that, so a ride with a
 * chart always shows one.
 * @param {ReturnType<typeof pictureModel>} model
 * @param {(text: string, font: { size: number, weight: number, tracking: number }) => number} measure px width
 * @returns {{ items: object[], boxes: Record<string, { x: number, y: number, w: number, h: number }> }}
 */
function rideLayout(model, measure) {
  const items = [];
  const boxes = {};
  const text = (str, x, y, f, color, align = 'left') => {
    items.push({ kind: 'text', text: str, x, y, size: f.size, weight: f.weight, tracking: f.tracking, color, align });
  };
  pictureBackdrop(items);

  // ---- header: date, name, highlight
  let y = M;
  const date = ellipsize(upper(model.when), measure, TY.date, CW);
  if (date) {
    text(date, M, y + Math.round(TY.date.size * ASC), TY.date, C.brandText);
    y += Math.round(TY.date.size * (ASC + DESC)) + 24;
  }
  const fitTitle = (lines, [max, min]) => fitText(model.name, measure,
    { maxWidth: CW, max, min, step: 4, maxLines: lines, weight: TY.title.weight, tracking: TY.title.tracking });
  let title = fitTitle(1, TY.title.one);
  if (!title.fits) title = fitTitle(2, TY.title.two);
  const tf = font(title.size, TY.title.weight, TY.title.tracking);
  const lineH = Math.round(title.size * TY.title.lineHeight);
  const titleTop = y;
  title.lines.forEach((line, i) => text(line, M, titleTop + Math.round(title.size * ASC) + i * lineH, tf, C.text1));
  y = titleTop + (title.lines.length - 1) * lineH + Math.round(title.size * (ASC + DESC));
  boxes.title = { x: M, y: titleTop, w: CW, h: y - titleTop };
  if (model.highlight?.text) {
    y += 30;
    boxes.highlight = highlightPill(model.highlight, M, y, measure, items, text);
    y += PILL_H;
  }
  boxes.header = { x: M, y: M, w: CW, h: y - M };

  // ---- footer: logo, wordmark, tagline (on the bottom margin)
  boxes.footer = pictureFooter(items, text, measure);
  const footerTop = boxes.footer.y;

  // ---- the numbers card and the chart card, centred between header and footer
  const regionTop = y + 48;
  const regionBottom = footerTop - 48;
  const stats = statsCard(model.stats, measure);
  let chart = model.chart?.kind === 'power' || model.chart?.kind === 'zones' ? model.chart : null;
  let chartH = 0;
  if (chart) {
    const room = regionBottom - regionTop - stats.h - BLOCK_GAP;
    const need = (c) => chartHeight(c, measure, c.kind === 'power' ? PLOT_MIN : ZONE_BAR);
    // A two-line name over a highlight leaves the least room: the 56 px zone bar stands in for the power line.
    if (chart.kind === 'power' && room < need(chart)) chart = chart.fallback?.kind === 'zones' ? chart.fallback : null;
    if (chart && room < need(chart)) chart = null;
    if (chart) chartH = chart.kind === 'power' ? Math.min(CHART_MAX, room) : need(chart);   // the line takes the room
  }
  const groupH = stats.h + (chart ? BLOCK_GAP + chartH : 0);
  const top = regionTop + Math.max(0, Math.round((regionBottom - regionTop - groupH) / 2));
  stats.place(top, items, text);
  boxes.stats = { x: M, y: top, w: CW, h: stats.h };
  if (chart) {
    const chartTop = top + stats.h + BLOCK_GAP;
    chartCard(chart, chartTop, chartH, measure, items, text);
    boxes.chart = { x: M, y: chartTop, w: CW, h: chartH };
  }
  return { items, boxes };
}

/**
 * The ride picture's draw items in `colors` (3.7.1: pictureColors(), the look the app shows; default the dark Sunset).
 * @param {ReturnType<typeof pictureModel>} model
 * @param {(text: string, font: object) => number} measure
 * @param {object} [colors]
 */
export function pictureLayout(model, measure, colors = PICTURE_COLORS) {
  return withPictureColors(colors, () => rideLayout(model, measure));
}

/** The background of every picture (2.3.3: shared with js/ui/share-picture-layout.js): the bg and the two washes. */
export function pictureBackdrop(items) {
  items.push({ kind: 'rect', x: 0, y: 0, w: W, h: H, r: 0, fill: C.bg });
  items.push({ kind: 'glow', x: W - 60, y: 40, r: 820, color: C.glowB });
  items.push({ kind: 'glow', x: 40, y: H - 60, r: 760, color: C.glowA });
}

/**
 * The footer of every picture on the bottom margin: logo, wordmark and tagline (cut, or left out when no room).
 * @returns {{ x: number, y: number, w: number, h: number }} its box
 */
export function pictureFooter(items, text, measure) {
  const footerTop = H - M - LOGO;
  const mid = footerTop + LOGO / 2;
  items.push({ kind: 'logo', x: M, y: footerTop, size: LOGO });
  const wordX = M + LOGO + 20;
  const word = t('app.name');
  text(word, wordX, Math.round(mid + (TY.wordmark.size * ASC) / 2), TY.wordmark, C.text1);
  const tagRoom = W - M - (wordX + measure(word, TY.wordmark) + 32);
  const tagline = ellipsize(t('app.tagline'), measure, TY.tagline, Math.max(0, tagRoom));
  if (tagline && tagline !== ELLIPSIS) {   // a tagline cut to nothing is left out
    text(tagline, W - M, Math.round(mid + (TY.tagline.size * ASC) / 2), TY.tagline, C.text2, 'right');
  }
  return { x: M, y: footerTop, w: CW, h: LOGO };
}

/** The highlight pill at (x, y): the sunset with on-brand words (celebration) or surface-3 with text-2 (demo). */
function highlightPill(hl, x, y, measure, items, text) {
  const f = TY.highlight;
  const icon = hl.icon ? 34 : 0;
  const padX = 28;
  const inner = CW - 2 * padX - (icon ? icon + 14 : 0);
  const label = ellipsize(hl.text, measure, f, inner);
  const w = Math.min(CW, Math.ceil(2 * padX + (icon ? icon + 14 : 0) + measure(label, f)));
  items.push({ kind: 'rect', x, y, w, h: PILL_H, r: PILL_H / 2, fill: hl.brand ? 'brand' : C.surface3 });
  const color = hl.brand ? C.onBrand : C.text2;
  if (icon) items.push({ kind: 'icon', name: hl.icon, x: x + padX, y: y + (PILL_H - icon) / 2, size: icon, color });
  text(label, x + padX + (icon ? icon + 14 : 0), Math.round(y + PILL_H / 2 + (f.size * ASC) / 2), f, color);
  return { x, y, w, h: PILL_H };
}

/** One number: value and unit on a baseline, its label under it, the est. tag after the label. */
function statItem(s, x, valueBase, vf, uf, lf, measure, items, text) {
  text(s.value, x, valueBase, vf, C.text1);
  if (s.unit) text(s.unit, x + measure(s.value, vf) + Math.round(vf.size * 0.1), valueBase, uf, C.text2);
  const labelBase = valueBase + 26 + Math.round(lf.size * ASC);
  const label = upper(s.label);
  text(label, x, labelBase, lf, C.text2);
  if (s.est) {
    const tagX = x + measure(label, lf) + 14;
    const tagW = Math.ceil(measure(t('common.est'), TY.est)) + 24;
    const tagY = Math.round(labelBase - (lf.size * ASC) / 2 - EST_H / 2);
    items.push({ kind: 'rect', x: tagX, y: tagY, w: tagW, h: EST_H, r: 10, fill: C.estSoft });
    text(t('common.est'), tagX + 12, Math.round(tagY + EST_H / 2 + (TY.est.size * ASC) / 2), TY.est, C.est);
  }
}

/** Width of a number with its unit (and of its label with the est. tag), at a value size. */
function statWidth(s, size, spec, lf, measure) {
  const vf = font(size, spec.weight, spec.tracking);
  const uf = font(Math.round(size * spec.unit), 700);
  const value = measure(s.value, vf) + (s.unit ? Math.round(size * 0.1) + measure(s.unit, uf) : 0);
  const label = measure(upper(s.label), lf) + (s.est ? 14 + measure(t('common.est'), TY.est) + 24 : 0);
  return Math.max(value, label);
}

/**
 * The numbers card: the first two numbers big (the hero row), the rest under a hairline in two or three columns;
 * each row's numbers share one size, the largest at which every one fits its column.
 */
function statsCard(stats, measure) {
  const list = Array.isArray(stats) ? stats : [];
  const hero = list.slice(0, 2);
  const rest = list.slice(2);
  const inner = CW - 2 * CARD_PAD;
  // Three numbers share a row in thirds; one or two sit in the hero row's halves (a lone number takes the width).
  const cols = (n) => (n >= 3 ? 3 : list.length === 1 ? 1 : 2);
  const colW = (n) => (inner - (n - 1) * COL_GAP) / n;
  const sizeOf = (row, spec, lf) => {
    const w = colW(cols(row.length));
    return fitSize((size) => Math.max(0, ...row.map((s) => statWidth(s, size, spec, lf, measure))), w,
      { max: spec.max, min: spec.min, step: 4 });
  };
  const heroSize = sizeOf(hero, TY.heroValue, TY.heroLabel);
  const rowSize = rest.length ? sizeOf(rest, TY.rowValue, TY.rowLabel) : 0;
  const rowH = (size, lf) => Math.round(size * ASC) + 26 + Math.round(lf.size * (ASC + DESC));
  const heroH = rowH(heroSize, TY.heroLabel);
  const restH = rest.length ? 36 + 2 + 36 + rowH(rowSize, TY.rowLabel) : 0;
  const h = CARD_PAD + heroH + restH + CARD_PAD;
  const place = (top, items, text) => {
    items.push({ kind: 'rect', x: M, y: top, w: CW, h, r: 40, fill: C.surface1, stroke: C.line });
    const row = (list2, spec, lf, size, rowTop) => {
      const n = cols(list2.length);
      const vf = font(size, spec.weight, spec.tracking);
      const uf = font(Math.round(size * spec.unit), 700);
      list2.forEach((s, i) => statItem(s, M + CARD_PAD + i * (colW(n) + COL_GAP), rowTop + Math.round(size * ASC),
        vf, uf, lf, measure, items, text));
    };
    row(hero, TY.heroValue, TY.heroLabel, heroSize, top + CARD_PAD);
    if (rest.length) {
      const lineY = top + CARD_PAD + heroH + 36;
      items.push({ kind: 'rect', x: M + CARD_PAD, y: lineY, w: inner, h: 2, r: 0, fill: C.line });
      row(rest, TY.rowValue, TY.rowLabel, rowSize, lineY + 2 + 36);
    }
  };
  return { h, place };
}

/** Height of the chart card's label row and the space under it. */
const chartHead = () => Math.round(TY.chartLabel.size * (ASC + DESC)) + 24;

/** Height of the legend under the plot (rows, and the gap above them); 0 without a legend. */
const legendHeight = (rows) => (rows.length ? 20 + rows.length * LEGEND_ROW : 0);

/** Card height for a plot of `plotH`: padding, label row, plot, legend, padding. */
function chartHeight(chart, measure, plotH) {
  return CHART_PAD + chartHead() + plotH + legendHeight(legendRows(chart.legend, measure)) + CHART_PAD;
}

/** Legend entries (22 px swatch + 12 + text, 36 apart) laid out in rows that fit the plot width. */
function legendRows(legend, measure) {
  const plotW = CW - 2 * CHART_PAD;
  const rows = [];
  let row = [];
  let x = 0;
  for (const entry of Array.isArray(legend) ? legend : []) {
    const text = ellipsize(entry.text, measure, TY.legend, plotW - 34);
    const w = 34 + measure(text, TY.legend);
    if (row.length && x + w > plotW) {
      rows.push(row);
      row = [];
      x = 0;
    }
    row.push({ zone: entry.zone, text, x, w });
    x += w + 36;
  }
  if (row.length) rows.push(row);
  return rows;
}

/**
 * The chart card: "POWER" over the zone-coloured power columns, or "TIME IN ZONES" (and "POWER" / "HEART RATE" on
 * the right) over the zone bar; under either, the legend of the main zones.
 */
function chartCard(chart, top, h, measure, items, text) {
  items.push({ kind: 'rect', x: M, y: top, w: CW, h, r: 40, fill: C.surface1, stroke: C.line });
  const lf = TY.chartLabel;
  const labelBase = top + CHART_PAD + Math.round(lf.size * ASC);
  const plotX = M + CHART_PAD;
  const plotW = CW - 2 * CHART_PAD;
  const plotTop = top + CHART_PAD + chartHead();
  const rows = legendRows(chart.legend, measure);
  const plotBottom = top + h - CHART_PAD - legendHeight(rows);
  const colors = chart.kind === 'zones' && chart.zoneKind === 'hr' ? C.hr : C.power;
  if (chart.kind === 'power') {
    text(upper(t('chart.lanes.power')), plotX, labelBase, lf, C.text2);
    const plotH = plotBottom - plotTop;
    const n = chart.columns.length;
    const slot = plotW / Math.max(1, n);
    const gap = Math.min(4, Math.max(1.5, slot * 0.28));
    const barW = Math.max(1, slot - gap);
    const scale = chart.peak * 1.08;
    chart.columns.forEach((c, i) => {
      if (!c || !(c.watts > 0)) return;
      const bh = Math.min(plotH, Math.max(4, Math.round((c.watts / scale) * plotH)));
      const color = chart.zoned && c.zone ? colors[c.zone - 1] : C.neutral;
      items.push({ kind: 'bar', x: plotX + i * slot + gap / 2, y: plotBottom - bh, w: barW, h: bh,
        r: Math.min(3, barW / 2), fill: color });
    });
  } else {
    text(upper(t('label.timeInZones')), plotX, labelBase, lf, C.text2);
    text(upper(t(chart.zoneKind === 'hr' ? 'graph.zonesHr' : 'graph.zonesPower')), plotX + plotW, labelBase, lf,
      C.text2, 'right');
    const gaps = 6 * Math.max(0, chart.segments.length - 1);
    const total = chart.segments.reduce((a, s) => a + s.share, 0) || 1;
    let x = plotX;
    for (const s of chart.segments) {
      const w = ((plotW - gaps) * s.share) / total;
      items.push({ kind: 'rect', x, y: plotTop, w, h: ZONE_BAR, r: Math.min(12, w / 2), fill: colors[s.zone - 1] });
      x += w + 6;
    }
  }
  let rowTop = plotBottom + 20;
  for (const row of rows) {
    for (const e of row) {
      items.push({ kind: 'rect', x: plotX + e.x, y: rowTop + 11, w: 22, h: 22, r: 6, fill: colors[e.zone - 1] });
      text(e.text, plotX + e.x + 34, rowTop + 22 + Math.round((TY.legend.size * ASC) / 2), TY.legend, C.text1);
    }
    rowTop += LEGEND_ROW;
  }
}

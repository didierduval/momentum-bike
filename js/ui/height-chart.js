// The growth chart (4.0, docs/health/height.md): one person's heights on the curves of the CDC 2000 growth charts, 2 to 20
// years — seven quiet lines (3, 10, 25, 50, 75, 90 and 97 of 100 are shorter) with their number at the right end, the
// middle half and the whole band as soft washes, the heights as one line with dots. A tap picks the nearest height; the
// page says it in words under the chart. Drawn on js/ui/charts.js's shell, so it reads the theme's colours at every draw
// and sizes itself. Returns { update(data), destroy() }.

import { hairline, hline, label, polyline, ringDot, shell } from './charts.js';
import { CHART_MONTHS, LINES, linePoints } from '../core/height.js';
import { CM_PER_IN } from './weight-sheets.js';

const XAXIS = 18;       // the ages under the plot
const LEFT = 30;        // the heights on the left
const RIGHT = 20;       // the lines' numbers on the right
const TOP = 10;
const STEPS_CM = [5, 10, 20, 50];
const STEPS_IN = [2, 3, 6, 12, 24];

/**
 * The ages the chart shows (pure), in months on whole years: 'all' 2–20 years, or 'recent' — the 3 years up to the latest
 * height and a little ahead, at least 4 years wide. @param {number[]} months the heights' ages
 * @param {'recent'|'all'} mode
 */
export function chartWindow(months, mode) {
  const { min, max } = CHART_MONTHS;
  const inside = months.filter((m) => m >= min && m <= max);
  if (mode === 'all' || !inside.length) return { from: min, to: max };
  const last = Math.max(...inside);
  const end = Math.min(max, Math.ceil((last + 6) / 12) * 12);
  const from = Math.max(min, Math.min(end - 48, Math.floor((last - 36) / 12) * 12));
  return { from, to: Math.min(max, Math.max(end, from + 48)) };
}

/** The heights on the left (pure): { v (cm), text } — whole steps of cm, or of inches written 5′6″. */
export function heightTicks(lo, hi, units, most = 6) {
  const k = units === 'imperial' ? CM_PER_IN : 1;
  const steps = units === 'imperial' ? STEPS_IN : STEPS_CM;
  const step = steps.find((s) => (hi - lo) / k / s <= most) ?? steps.at(-1);
  const out = [];
  for (let n = Math.ceil(lo / k / step) * step; n * k <= hi; n += step) {
    out.push({ v: n * k, text: k === 1 ? String(n) : `${Math.floor(n / 12)}′${n % 12}″` });
  }
  return out;
}

/**
 * @param {HTMLCanvasElement} canvas
 * @param {{ sex: 'm'|'f', points: { id: string, months: number, cm: number }[], from: number, to: number, units: string,
 *   selected?: string|null, aria: string, onPick?: (id: string) => void }} data points: inside from–to, oldest first
 */
export function heightChart(canvas, data) {
  let d = data;
  let spots = [];   // where the heights were drawn, for a tap
  const chart = shell(canvas, { kind: 'height', draw });
  const onClick = (e) => {
    const r = canvas.getBoundingClientRect();
    const [x, y] = [e.clientX - r.left, e.clientY - r.top];
    let best = null;
    for (const s of spots) {
      const away = Math.hypot(s.x - x, (s.y - y) / 2);
      if (!best || away < best.away) best = { id: s.id, away };
    }
    if (best) d.onPick?.(best.id);
  };
  canvas.addEventListener('click', onClick);

  function draw({ ctx, w, h, pal }) {
    const L = LEFT;
    const R = w - RIGHT;
    const B = h - XAXIS;
    const lines = LINES.map((line) => ({ ...line, pts: linePoints(d.sex, line.z, { from: d.from, to: d.to }) }));
    const all = [...lines[0].pts, ...lines.at(-1).pts, ...d.points].map((p) => p.cm);
    const lo = Math.min(...all) - 2;
    const hi = Math.max(...all) + 2;
    const x = (m) => L + ((m - d.from) / (d.to - d.from)) * (R - L);
    const y = (cm) => B - ((cm - lo) / (hi - lo)) * (B - TOP);
    const fam = pal.get('--fam');
    const at = (line) => line.pts.map((p) => ({ x: x(p.months), y: y(p.cm) }));
    const band = (a, b, alpha) => {
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = fam;
      ctx.beginPath();
      [...at(a), ...at(b).reverse()].forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };
    for (const tick of heightTicks(lo, hi, d.units)) {
      hline(ctx, L, R, y(tick.v), pal.get('--c-grid'));
      label(ctx, pal, tick.text, L - 5, y(tick.v), { align: 'right', baseline: 'middle' });
    }
    band(lines[0], lines.at(-1), 0.07);
    band(lines[2], lines[4], 0.09);
    for (const line of lines) {
      const mid = line.p === 50;
      polyline(ctx, at(line), pal.get('--c-text-3'), mid ? 1.5 : 1, { alpha: mid ? 0.95 : 0.5 });
      label(ctx, pal, String(line.p), R + 4, y(line.pts.at(-1).cm), { size: 10, weight: mid ? 700 : 400, baseline: 'middle' });
    }
    hline(ctx, L, R, B, pal.get('--c-axis'));
    const years = (d.to - d.from) / 12;
    const step = [1, 2, 3, 6].find((s) => ((R - L) / years) * s >= 24) ?? 6;
    for (let a = d.from / 12; a <= d.to / 12; a += step) label(ctx, pal, String(a), x(a * 12), h - 3, { align: 'center' });
    spots = d.points.map((p) => ({ id: p.id, x: x(p.months), y: y(p.cm) }));
    const on = spots.find((s) => s.id === d.selected);
    if (on) hairline(ctx, pal, on.x, TOP, B);
    if (spots.length > 1) polyline(ctx, spots, fam, 2.5);
    const r = spots.length > 24 ? 2.5 : 4;
    for (const s of spots) if (s !== on) ringDot(ctx, pal, s.x, s.y, r, fam);
    if (on) ringDot(ctx, pal, on.x, on.y, 6.5, fam);
    return {};
  }

  const update = (next) => {
    d = next;
    chart.aria(d.aria);
    chart.now();
  };
  update(data);
  return { update, destroy() { canvas.removeEventListener('click', onClick); chart.destroy(); } };
}

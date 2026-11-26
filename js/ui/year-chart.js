// Distance per month (1.4 year in review, UX §7.31, ARCHITECTURE §10 D27): twelve columns, January first, in the
// rider's distance unit — --c-volume, the best month in --c-brand with its distance above it, the running month
// outlined in text-1 (a partial month, like the current week of §10.8), months not begun yet without a column — on a
// "nice" y scale (1 · 2 · 2.5 · 5 × 10ⁿ, at most 5 gridlines) with narrow month letters under it; tap or drag →
// hairline + readout. Drawn with js/ui/charts.js's shell, so it reads palette() at every draw, redraws when
// <html data-theme> changes and sizes itself like every §10 chart. Returns { update(data), destroy() }.

import { hairline, hline, label, shell, textWidth, topRounded } from './charts.js';

const XAXIS = 16;       // month-letter row under the plot (as charts.js)
const TOP = 24;         // room above the top gridline: the unit word and the best month's value
const BAR_MAX = 18;     // column width cap, px
const BAR_MIN_H = 2;    // a month with a little distance still shows a stub
const NICE = [1, 2, 2.5, 5, 10];
/** At most this many gridlines (120 px of plot in the 160 px chart: ≥ 24 px apart). */
export const MAX_TICKS = 5;

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * The "nice" step at or above `raw`: 1, 2, 2.5 or 5 × 10ⁿ (raw ≤ 0 or not a number → 1).
 * @param {number} raw
 * @returns {number}
 */
export function niceStep(raw) {
  if (!isNum(raw) || raw <= 0) return 1;
  const exp = Math.floor(Math.log10(raw));
  const base = 10 ** exp;
  const f = raw / base;
  const pick = NICE.find((n) => n >= f - 1e-9) ?? 10;
  return Number((pick * base).toPrecision(12));
}

/**
 * The y scale for a highest month `max`: 10 % headroom, the smallest nice step giving at most `most` gridlines, the
 * top line and the tick values (0 excluded: the axis is drawn there). 212 km → 50, 100 … 250.
 * @param {number} max highest value, in display units
 * @param {number} [most]
 * @returns {{ step: number, top: number, ticks: number[] }}
 */
export function axisTicks(max, most = MAX_TICKS) {
  const want = isNum(max) && max > 0 ? max * 1.1 : 1;
  const step = niceStep(want / Math.max(1, Math.floor(most)));
  const count = Math.max(1, Math.ceil(want / step - 1e-9));
  const ticks = Array.from({ length: count }, (_, i) => Number(((i + 1) * step).toPrecision(12)));
  return { step, top: ticks[ticks.length - 1], ticks };
}

/**
 * Tick label: whole numbers plain ("150"), others with up to 2 decimals ("2.5", "0.25").
 * @param {number} v
 * @returns {string}
 */
export function tickText(v) {
  return isNum(v) ? String(Number(v.toFixed(2))) : '';
}

/**
 * The month a scrub at x points at: its slot, kept to the months that have begun (`last` = the last of them).
 * @param {number} x px from the canvas's left edge
 * @param {{ left: number, slot: number, last: number }} g
 * @returns {number}
 */
export function scrubIndex(x, { left, slot, last }) {
  if (!isNum(x) || !isNum(slot) || slot <= 0) return 0;
  return clamp(Math.floor((x - left) / slot), 0, Math.max(0, last));
}

/** One column: 4 px rounded top; the current month outlined (a 1.5 px base line when it has no distance yet). */
function column(ctx, pal, m, x, cw, top, base, best) {
  const r = Math.min(4, cw / 2);
  if (top < base) {
    topRounded(ctx, x, top, cw, base - top, r);
    ctx.fillStyle = pal.get(best ? '--c-brand' : '--c-volume');
    ctx.fill();
  }
  if (!m.current) return;
  ctx.save();
  ctx.strokeStyle = pal.get('--c-text-1');
  ctx.lineWidth = 1.5;
  if (top < base) {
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
 * Distance per month (UX §7.31).
 * @param {HTMLCanvasElement} canvas inside its `<figure class="chart" data-chart="months">`
 * @param {{ months: { letter: string, value: number|null, readout: string, future?: boolean, current?: boolean }[],
 *   best?: number|null, bestLabel?: string, unit?: string, aria?: string, empty?: string|null }} data value in display
 *   units (km or mi); best = index of the best month; empty = text shown instead of the columns (no distance)
 * @returns {{ update(data): void, destroy(): void }}
 */
export function monthChart(canvas, data) {
  const st = { months: [], best: null, bestLabel: '', unit: '', empty: null };
  const chart = shell(canvas, { kind: 'months', scrub: true, draw });

  function update(d) {
    if (chart.dead) return;
    st.months = (Array.isArray(d?.months) ? d.months : []).filter((m) => m && typeof m === 'object').slice(0, 12);
    st.best = Number.isInteger(d?.best) && d.best >= 0 && d.best < st.months.length ? d.best : null;
    st.bestLabel = typeof d?.bestLabel === 'string' ? d.bestLabel : '';
    st.unit = typeof d?.unit === 'string' ? d.unit : '';
    st.empty = typeof d?.empty === 'string' && d.empty ? d.empty : null;
    chart.aria(typeof d?.aria === 'string' ? d.aria : '');
    chart.now();
  }

  function draw({ ctx, w, h, pal, scrubX }) {
    const list = st.months;
    const n = list.length;
    if (!n || st.empty) return { empty: st.empty };
    const values = list.map((m) => (!m.future && isNum(m.value) && m.value > 0 ? m.value : 0));
    const ax = axisTicks(Math.max(...values));
    const labels = ax.ticks.map(tickText);
    const L = Math.ceil(Math.max(14, ...labels.map((s) => textWidth(ctx, pal, s)), textWidth(ctx, pal, st.unit))) + 8;
    const R = w - 2;
    const B = h - XAXIS;
    const y = (v) => B - (clamp(v, 0, ax.top) / ax.top) * (B - TOP);
    ax.ticks.forEach((v, i) => {
      hline(ctx, L, R, y(v), pal.get('--c-grid'));
      label(ctx, pal, labels[i], L - 6, y(v), { align: 'right', baseline: 'middle' });
    });
    hline(ctx, L, R, B, pal.get('--c-axis'));
    if (st.unit) label(ctx, pal, st.unit, L - 6, 11, { align: 'right' });
    const slot = (R - L) / n;
    const cw = clamp(slot * 0.62, 2, BAR_MAX);
    const xc = (i) => L + slot * (i + 0.5);
    const tops = values.map((v) => (v > 0 ? Math.min(y(v), B - BAR_MIN_H) : B));
    list.forEach((m, i) => {
      column(ctx, pal, m, xc(i) - cw / 2, cw, tops[i], B, i === st.best);
      label(ctx, pal, String(m.letter ?? ''), xc(i), h - 3, { align: 'center' });
    });
    if (st.best !== null && st.bestLabel && values[st.best] > 0) {
      const tw = textWidth(ctx, pal, st.bestLabel);
      label(ctx, pal, st.bestLabel, clamp(xc(st.best), tw / 2, w - tw / 2), tops[st.best] - 4,
        { align: 'center', color: '--c-text-2' });
    }
    if (scrubX === null) return {};
    let last = n - 1;
    while (last > 0 && list[last].future) last -= 1;
    const i = scrubIndex(scrubX, { left: L, slot, last });
    hairline(ctx, pal, xc(i), TOP, B);
    return { readout: { text: String(list[i].readout ?? ''), x: xc(i) } };
  }

  update(data);
  return { update, destroy: chart.destroy };
}

// The weight graph (UX §7.68, §10; ARCHITECTURE §10 D54): the weigh-ins as small dots, the 7-day trend as the accent
// line with an end dot, the goal as a dashed line with its value, and the healthy band (BMI 18.5–24.9 for the height)
// as a soft green band; or BMI over time with the category limits (18.5 · 25 · 30) and the same band. Values arrive
// in the rider's unit (kg or lb; BMI has none). 4.7 (D70): also one body measurement or body fat over time, the values
// themselves as the line, in the page's own colour. Nice y steps labelled in the right gutter, four dates under the plot;
// tap or drag → hairline and readout. Drawn on js/ui/charts.js's shell, so it reads the colours at every draw, redraws
// on a theme or accent change and sizes itself like every §10 chart. Returns { update(data), destroy() }.

import { hairline, hline, label, polyline, ringDot, shell, textWidth } from './charts.js';
import { t } from './strings.js';
import { UI_LOCALE, decimal, isNum } from '../core/format.js';

const XAXIS = 16;        // date row under the plot (as charts.js)
const GUTTER = 38;       // y labels on the right
const TOP = 10;
const DAY = 86_400_000;
const NICE = [0.1, 0.2, 0.25, 0.5, 1, 2, 2.5, 5, 10, 20, 25, 50, 100];
/** BMI's category limits drawn as faint lines on the BMI graph. */
export const BMI_LINES = Object.freeze([18.5, 25, 30]);

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * The y range and its steps (pure): the values (and the goal) with a margin, at least `minSpan` wide, on steps of
 * NICE at most `maxTicks` lines.
 * @param {number[]} values
 * @param {{ minSpan?: number, maxTicks?: number }} [opts]
 * @returns {{ lo: number, hi: number, step: number, ticks: number[] }|null}
 */
export function yScale(values, { minSpan = 2, maxTicks = 5 } = {}) {
  const v = values.filter(isNum);
  if (!v.length) return null;
  let lo = Math.min(...v);
  let hi = Math.max(...v);
  const pad = Math.max((hi - lo) * 0.12, minSpan / 4);
  lo -= pad;
  hi += pad;
  if (hi - lo < minSpan) {
    const mid = (hi + lo) / 2;
    lo = mid - minSpan / 2;
    hi = mid + minSpan / 2;
  }
  const step = NICE.find((s) => (hi - lo) / s <= maxTicks) ?? NICE[NICE.length - 1];
  const ticks = [];
  for (let y = Math.ceil(lo / step) * step; y <= hi + 1e-9; y += step) ticks.push(Math.round(y * 1000) / 1000);
  return { lo, hi, step, ticks };
}

/** A date under the graph: "7 Dec" over up to 4 months, else "Dec 26" (month and year). */
export function tickDate(ms, spanDays) {
  const opts = spanDays <= 120 ? { day: 'numeric', month: 'short' } : { month: 'short', year: '2-digit' };
  return new Intl.DateTimeFormat(UI_LOCALE, opts).format(new Date(ms));
}

/** A y label, exact and short: "75", "77.5", "0.25" (the decimal sign of the language). */
export const tickLabel = (v) => decimal(String(Math.round(v * 100) / 100));

/**
 * @param {HTMLCanvasElement} canvas
 * @param {{ mode: 'weight'|'bmi'|'measure', points: { at: number, v: number, avg?: number }[], from: number, to: number,
 *   goal?: number|null, band?: { lo: number, hi: number }|null, unit?: string, aria?: string, label?: string,
 *   empty?: string, read?: (p: { at: number, v: number }) => string }} data 'measure' (4.7): points without a trend, and the
 *   words that differ: the line's `label`, a range without a value (`empty`), a point (`read`)
 * @returns {{ update(data): void, destroy(): void }}
 */
export function weightChart(canvas, data) {
  const st = { d: null };
  const chart = shell(canvas, { kind: 'weight', scrub: true, draw });

  function update(d) {
    if (chart.dead) return;
    st.d = d && Array.isArray(d.points) ? d : null;
    if (st.d?.aria) chart.aria(st.d.aria);
    const bmi = st.d?.mode === 'bmi';
    const measure = st.d?.mode === 'measure';
    chart.legend(st.d && st.d.points.length ? [
      measure ? { label: st.d.label, series: 'measure' } : { label: t(bmi ? 'wgt.chart.bmi' : 'wgt.chart.weighIns'), series: 'weigh' },
      !measure && { label: t('wgt.chart.trend'), series: 'trend' },
      !bmi && isNum(st.d.goal) && { label: t('wgt.chart.goal'), series: 'goal', dash: true },
      st.d.band && { label: t('wgt.chart.healthy'), series: 'healthy' },
    ].filter(Boolean) : []);
    chart.now();
  }

  function draw({ ctx, w, h, pal, scrubX }) {
    const d = st.d;
    if (!d || !d.points.length) return { empty: d?.empty ?? t('wgt.chart.empty') };
    const bmi = d.mode === 'bmi';
    const measure = d.mode === 'measure';
    const L = 0;
    const R = w - GUTTER;
    const B = h - XAXIS;
    const vals = d.points.flatMap((p) => [p.v, p.avg]);
    if (!bmi && isNum(d.goal)) vals.push(d.goal);
    const sc = yScale(vals, { minSpan: bmi ? 1 : 2 });
    const y = (v) => B - ((v - sc.lo) / (sc.hi - sc.lo)) * (B - TOP);
    const span = Math.max(DAY, d.to - d.from);
    const x = (at) => L + clamp((at - d.from) / span, 0, 1) * (R - L);
    // the healthy band, clipped to the plot
    if (d.band) {
      const top = clamp(y(d.band.hi), TOP, B);
      const bot = clamp(y(d.band.lo), TOP, B);
      if (bot - top > 0.5) {
        ctx.save();
        ctx.globalAlpha = 0.12;
        ctx.fillStyle = pal.get('--c-ok');
        ctx.fillRect(L, top, R - L, bot - top);
        ctx.restore();
      }
    }
    for (const v of sc.ticks) {
      const yy = y(v);
      if (yy < TOP - 1 || yy > B + 1) continue;
      hline(ctx, L, R, yy, pal.get('--c-grid'));
      label(ctx, pal, tickLabel(v), R + 6, yy, { baseline: 'middle' });
    }
    if (bmi) {
      for (const v of BMI_LINES) {
        const yy = y(v);
        if (yy <= TOP || yy >= B) continue;
        hline(ctx, L, R, yy, pal.get('--c-axis'), { dash: [2, 3] });
      }
    }
    hline(ctx, L, R, B, pal.get('--c-axis'));
    // four dates under the plot
    const days = span / DAY;
    for (let k = 0; k < 4; k += 1) {
      const at = d.from + (span * k) / 3;
      const str = tickDate(at, days);
      const align = k === 0 ? 'left' : k === 3 ? 'right' : 'center';
      label(ctx, pal, str, k === 3 ? R : x(at), h - 3, { align });
    }
    // the goal: a dashed line with its value at the right end
    if (!bmi && isNum(d.goal)) {
      const gy = y(d.goal);
      if (gy >= TOP && gy <= B) {
        hline(ctx, L, R, gy, pal.get('--c-text-1'), { dash: [5, 4], alpha: 0.7 });
        const str = t('wgt.chart.goalAt', { v: decimal(d.goal.toFixed(1)) });
        const tw = textWidth(ctx, pal, str, 11, 600);
        label(ctx, pal, str, Math.max(L + 2, R - tw - 4), gy - 4, { weight: 600, color: '--c-text-2' });
      }
    }
    // the weigh-ins, then the trend over them; a measurement has no trend: its line runs through its own values
    const color = pal.get(measure ? '--fam' : '--c-brand');
    ctx.save();
    ctx.fillStyle = measure ? color : pal.get('--c-text-3');
    for (const p of d.points) {
      ctx.beginPath();
      ctx.arc(x(p.at), y(p.v), measure ? 3 : 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    const trend = d.points.map((p) => ({ x: x(p.at), y: y(measure ? p.v : p.avg) }));
    polyline(ctx, trend, color, 2.5);
    const end = trend[trend.length - 1];
    ringDot(ctx, pal, end.x, end.y, measure ? 4 : 3, color);
    if (scrubX === null) return {};
    let best = 0;
    trend.forEach((p, i) => { if (Math.abs(p.x - scrubX) < Math.abs(trend[best].x - scrubX)) best = i; });
    const p = d.points[best];
    hairline(ctx, pal, trend[best].x, TOP, B);
    const unit = d.unit ? ` ${d.unit}` : '';
    const text = measure ? d.read(p) : bmi
      ? t('wgt.chart.readBmi', { date: tickDate(p.at, 0), v: decimal(p.v.toFixed(1)) })
      : t('wgt.chart.read', { date: tickDate(p.at, 0), v: `${decimal(p.v.toFixed(1))}${unit}`,
        avg: `${decimal(p.avg.toFixed(1))}${unit}` });
    return { readout: { text, x: trend[best].x } };
  }

  update(data);
  return { update, destroy: chart.destroy };
}

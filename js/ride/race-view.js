// 2.15.0 the race as a picture (UX §7.58): a lap race (the lap in progress against the last or the fastest lap) or a
// ride race (against a past ride) drawn three ways, the rider's choice (settings.ride.raceView): a running track whose
// one lap is the raced lap (or ride, or race distance) with your dot and the other's dot, two bars, or the gap over
// the lap / ride. This module is the maths (pure): where each one is, the gap line, the track's shape.

import { isNum } from '../core/format.js';
import { distanceAt, usableTrack } from './ghost.js';
import { RACE_VIEWS } from '../core/settings.js';   // the pictures, in the order a tap goes through them

export { RACE_VIEWS };

/** The next picture (an unknown one starts at the track). */
export function nextRaceView(view) {
  return RACE_VIEWS[(RACE_VIEWS.indexOf(view) + 1) % RACE_VIEWS.length];
}

/**
 * Where the race stands for the picture, at your moving time in it: your distance and the other's (m), each as a share
 * of the whole (the raced lap's distance, the race distance or the past ride's distance: 1 = one lap of the track),
 * the gap (m, + = you ahead) and the gap over time (≤ `points` points [moving s, m]). Null without a usable other.
 * @param {{ dist: number[], sec: number, end: number }|null} ghost the raced lap's / ride's track (lapTrack, movingTrack)
 * @param {{ dist: number[], sec: number, end: number }|null} mine yours
 * @param {{ distanceM?: number|null, points?: number }} [opts] distanceM: a race over a set distance
 * @returns {{ total: number, youM: number, ghostM: number, you: number, ghost: number, gapM: number, sec: number,
 *   series: Array<[number, number]> } | null}
 */
export function raceFigureModel(ghost, mine, { distanceM = null, points = 90 } = {}) {
  if (!usableTrack(ghost) || !mine || !isNum(mine.sec)) return null;
  const total = isNum(distanceM) && distanceM > 0 ? distanceM : ghost.end;
  const sec = Math.max(0, mine.sec);
  const youM = distanceAt(mine, sec);
  const ghostM = distanceAt(ghost, sec);
  const step = Math.max(1, Math.ceil(sec / Math.max(2, points)));
  const series = [];
  for (let s = 0; s < sec; s += step) series.push([s, distanceAt(mine, s) - distanceAt(ghost, s)]);
  series.push([sec, youM - ghostM]);
  return { total, youM, ghostM, you: youM / total, ghost: ghostM / total, gapM: youM - ghostM, sec, series };
}

/**
 * The running track's shape in a w × h box: two straights joined by two half circles, `lane` wide.
 * @param {number} w
 * @param {number} h
 * @param {number} [lane]
 * @returns {{ cx: number, cy: number, r: number, l: number, perimeter: number }}
 */
export function stadium(w, h, lane = 12) {
  const r = Math.max(4, (h - lane) / 2);
  const l = Math.max(0, w - lane - 2 * r);
  return { cx: w / 2, cy: h / 2, r, l, perimeter: 2 * l + 2 * Math.PI * r };
}

/**
 * A point at share `f` of one lap (0 = the start line at the left end of the home straight, the bottom one), run
 * counter-clockwise as on an athletics track: along the bottom straight, up the right bend, back along the top, down
 * the left bend. Shares above 1 stay at the line (a lap ahead is said in words).
 * @param {number} f
 * @param {ReturnType<typeof stadium>} s
 * @returns {{ x: number, y: number }}
 */
export function stadiumPoint(f, s) {
  let d = Math.min(1, Math.max(0, isNum(f) ? f : 0)) * s.perimeter;
  const left = s.cx - s.l / 2;
  const right = s.cx + s.l / 2;
  const arc = Math.PI * s.r;
  if (d <= s.l) return { x: left + d, y: s.cy + s.r };
  d -= s.l;
  if (d <= arc) {
    const a = Math.PI / 2 - d / s.r;
    return { x: right + s.r * Math.cos(a), y: s.cy + s.r * Math.sin(a) };
  }
  d -= arc;
  if (d <= s.l) return { x: right - d, y: s.cy - s.r };
  d -= s.l;
  const a = -Math.PI / 2 - Math.min(d, arc) / s.r;
  return { x: left + s.r * Math.cos(a), y: s.cy + s.r * Math.sin(a) };
}

/** SVG path data of the track's centre line (one closed lap). */
export function stadiumPath(s) {
  const left = s.cx - s.l / 2;
  const right = s.cx + s.l / 2;
  const top = s.cy - s.r;
  const bottom = s.cy + s.r;
  const r = s.r;
  return `M${left} ${bottom}H${right}A${r} ${r} 0 0 0 ${right} ${top}H${left}A${r} ${r} 0 0 0 ${left} ${bottom}Z`;
}

/**
 * SVG path data of a share of the lap from the start line (your coloured part of the track), as a polyline that
 * follows the bends.
 * @param {number} f
 * @param {ReturnType<typeof stadium>} s
 * @param {number} [steps]
 */
export function stadiumArc(f, s, steps = 48) {
  const end = Math.min(1, Math.max(0, isNum(f) ? f : 0));
  if (end <= 0) return '';
  const pts = [];
  const n = Math.max(2, Math.ceil(steps * end));
  for (let i = 0; i <= n; i += 1) {
    const p = stadiumPoint((end * i) / n, s);
    pts.push(`${i ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`);
  }
  return pts.join('');
}

/**
 * The gap line in a w × h box: the path of the gap over time, the zero line's height and the scale (± `max` m, at
 * least 10 m, so a level race stays flat in the middle).
 * @param {Array<[number, number]>} series raceFigureModel().series
 * @param {number} w
 * @param {number} h
 * @param {number} [pad]
 * @returns {{ d: string, zeroY: number, max: number }}
 */
export function gapPath(series, w, h, pad = 6) {
  const list = Array.isArray(series) ? series.filter((p) => isNum(p?.[0]) && isNum(p?.[1])) : [];
  const max = Math.max(10, ...list.map((p) => Math.abs(p[1])));
  const zeroY = h / 2;
  if (!list.length) return { d: '', zeroY, max };
  const last = list[list.length - 1][0] || 1;
  const x = (s) => pad + ((w - 2 * pad) * s) / last;
  const y = (m) => zeroY - ((h / 2 - pad) * m) / max;
  const d = list.map((p, i) => `${i ? 'L' : 'M'}${x(p[0]).toFixed(1)} ${y(p[1]).toFixed(1)}`).join('');
  return { d, zeroY, max };
}

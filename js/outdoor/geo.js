// Outdoor geometry (2.13.0, ARCHITECTURE §10 D43; pure, no browser APIs): distance between two GPS points, the
// sports and their speed rules, the GPS filter that turns raw fixes into distance (accuracy gate, jitter anchor,
// impossible jumps), the climb counter with hysteresis, the route drawn as an SVG path (no map tiles), and the
// privacy trim that hides the first and last 200 m of a route in a file that leaves the phone.

/** Mean Earth radius in metres (IUGG). */
export const EARTH_R = 6371008.8;

/** The outdoor sports, in picker order. */
export const SPORTS = Object.freeze(['walk', 'run', 'ride']);

/** Metres in one split unit: a kilometre, or a mile in imperial units. */
export const UNIT_M = Object.freeze({ metric: 1000, imperial: 1609.344 });

/**
 * The GPS rules. `maxAccM`: a fix less precise than this adds no distance. `jitter`: a move counts once it leaves a
 * circle of half the two fixes' accuracy, between `minM` and `maxM` metres (standing still adds nothing). `maxSpeed`:
 * a jump faster than this (m/s) is dropped, unless `trustAfter` jumps in a row agree (then the anchor moves, adding
 * nothing). `stopSpeed` / `stopSec`: slower than this for that long is an automatic pause; `goSpeed` resumes.
 */
export const GEO_RULES = Object.freeze({
  maxAccM: 35,
  jitter: Object.freeze({ minM: 3, maxM: 15 }),
  trustAfter: 3,
  maxSpeed: Object.freeze({ walk: 4, run: 9, ride: 25 }),
  stopSpeed: Object.freeze({ walk: 0.3, run: 0.6, ride: 1.0 }),
  goSpeed: Object.freeze({ walk: 0.6, run: 1.2, ride: 2.0 }),
  stopSec: 10,
  climbStepM: 5,
  trimM: 200,
});

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const rad = (d) => (d * Math.PI) / 180;

/** @param {unknown} s @returns {'walk'|'run'|'ride'} the sport, 'walk' for anything else */
export const sportOf = (s) => (SPORTS.includes(s) ? s : 'walk');

/**
 * Great-circle distance in metres (haversine).
 * @param {{ lat: number, lon: number }} a @param {{ lat: number, lon: number }} b
 * @returns {number}
 */
export function distanceM(a, b) {
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * A usable fix: finite latitude and longitude in range and a timestamp.
 * @param {unknown} f
 * @returns {boolean}
 */
export function validFix(f) {
  return !!f && typeof f === 'object' && isNum(f.lat) && isNum(f.lon) && Math.abs(f.lat) <= 90
    && Math.abs(f.lon) <= 180 && isNum(f.t) && !(f.lat === 0 && f.lon === 0);
}

/**
 * The GPS filter: feed raw fixes in time order, get the metres each one adds. Keeps an anchor (the last point that
 * counted), so a phone standing still adds nothing however its fixes wander.
 */
export class GpsTrack {
  /** @param {{ sport?: string }} [opts] */
  constructor({ sport = 'walk' } = {}) {
    this.sport = sportOf(sport);
    this.anchor = null;
    this.rejects = 0;
  }

  /**
   * One fix. Returns { addM, point, kind }: kind 'first' (the first good fix, a new anchor), 'move' (addM > 0),
   * 'still' (inside the jitter circle), 'weak' (accuracy too poor), 'jump' (too fast, dropped), 'reset' (several
   * jumps agreed: the anchor moves, nothing added), 'bad' (not a fix).
   * @param {{ t: number, lat: number, lon: number, acc?: number }} fix
   * @returns {{ addM: number, point: object|null, kind: string }}
   */
  add(fix) {
    if (!validFix(fix)) return { addM: 0, point: null, kind: 'bad' };
    const acc = isNum(fix.acc) && fix.acc >= 0 ? fix.acc : GEO_RULES.maxAccM;
    if (acc > GEO_RULES.maxAccM) return { addM: 0, point: null, kind: 'weak' };
    const point = { t: fix.t, lat: fix.lat, lon: fix.lon, acc };
    if (!this.anchor) {
      this.anchor = point;
      return { addM: 0, point, kind: 'first' };
    }
    const d = distanceM(this.anchor, point);
    const circle = Math.min(GEO_RULES.jitter.maxM, Math.max(GEO_RULES.jitter.minM, (acc + this.anchor.acc) / 2));
    if (d < circle) return { addM: 0, point, kind: 'still' };
    const dt = Math.max(0.001, (point.t - this.anchor.t) / 1000);
    if (d / dt > GEO_RULES.maxSpeed[this.sport]) {
      this.rejects += 1;
      if (this.rejects < GEO_RULES.trustAfter) return { addM: 0, point: null, kind: 'jump' };
      this.rejects = 0;
      this.anchor = point;
      return { addM: 0, point, kind: 'reset' };
    }
    this.rejects = 0;
    this.anchor = point;
    return { addM: d, point, kind: 'move' };
  }

  /** Forget the anchor (after a long gap the next fix starts again). */
  reset() {
    this.anchor = null;
    this.rejects = 0;
  }
}

/**
 * Climb counter with hysteresis: altitude must move `climbStepM` from the last turning point before it counts, so
 * GPS altitude noise adds nothing on flat ground.
 */
export class Climb {
  constructor() {
    this.base = null;
    this.up = 0;
  }

  /** @param {number|null|undefined} alt metres @returns {number} total climb so far */
  add(alt) {
    if (!isNum(alt)) return this.up;
    if (this.base === null) this.base = alt;
    else if (alt - this.base >= GEO_RULES.climbStepM) {
      this.up += alt - this.base;
      this.base = alt;
    } else if (this.base - alt >= GEO_RULES.climbStepM) this.base = alt;
    return this.up;
  }
}

/**
 * The route's box: { minLat, maxLat, minLon, maxLon } of the points with a position, or null.
 * @param {number[]} lat @param {number[]} lon
 */
export function routeBox(lat, lon) {
  let box = null;
  const n = Math.min(lat?.length ?? 0, lon?.length ?? 0);
  for (let i = 0; i < n; i++) {
    if (!isNum(lat[i]) || !isNum(lon[i])) continue;
    if (!box) box = { minLat: lat[i], maxLat: lat[i], minLon: lon[i], maxLon: lon[i] };
    else {
      box.minLat = Math.min(box.minLat, lat[i]);
      box.maxLat = Math.max(box.maxLat, lat[i]);
      box.minLon = Math.min(box.minLon, lon[i]);
      box.maxLon = Math.max(box.maxLon, lon[i]);
    }
  }
  return box;
}

/**
 * The route as SVG path data in a W × H box with `pad` pixels around it, north up, east right, true proportions
 * (longitude shrunk by cos(latitude)). A gap (null position) lifts the pen. At most `maxPoints` points are drawn.
 * Returns { d, start, end } (start / end: [x, y] or null); d is '' without two positions.
 * @param {number[]} lat @param {number[]} lon @param {{ w: number, h: number, pad?: number, maxPoints?: number }} box
 */
export function routePath(lat, lon, { w, h, pad = 16, maxPoints = 1500 }) {
  const b = routeBox(lat, lon);
  const out = { d: '', start: null, end: null };
  if (!b || !(w > 2 * pad) || !(h > 2 * pad)) return out;
  const k = Math.cos(rad((b.minLat + b.maxLat) / 2));
  const spanX = Math.max((b.maxLon - b.minLon) * k, 1e-9);
  const spanY = Math.max(b.maxLat - b.minLat, 1e-9);
  const scale = Math.min((w - 2 * pad) / spanX, (h - 2 * pad) / spanY);
  const offX = (w - spanX * scale) / 2;
  const offY = (h - spanY * scale) / 2;
  const n = Math.min(lat.length, lon.length);
  const stride = Math.max(1, Math.ceil(n / maxPoints));
  const parts = [];
  let pen = false;
  let last = null;
  for (let i = 0; i < n; i++) {
    const keep = i % stride === 0 || i === n - 1;
    if (!isNum(lat[i]) || !isNum(lon[i])) {
      pen = false;
      continue;
    }
    if (!keep) continue;
    const x = offX + (lon[i] - b.minLon) * k * scale;
    const y = h - offY - (lat[i] - b.minLat) * scale;
    const p = `${x.toFixed(1)} ${y.toFixed(1)}`;
    parts.push(`${pen ? 'L' : 'M'}${p}`);
    pen = true;
    if (!out.start) out.start = [Number(x.toFixed(1)), Number(y.toFixed(1))];
    last = [Number(x.toFixed(1)), Number(y.toFixed(1))];
  }
  out.end = last;
  out.d = parts.length >= 2 ? parts.join(' ') : '';
  return out;
}

/**
 * The sample range kept when the first and last `trimM` metres are hidden: { from, to } (inclusive indexes into the
 * streams), or null when the route is too short to keep anything. `dist` is the cumulative distance stream.
 * @param {(number|null)[]} dist @param {number} [trimM]
 */
export function trimRange(dist, trimM = GEO_RULES.trimM) {
  const n = Array.isArray(dist) ? dist.length : 0;
  if (!n) return null;
  if (!(trimM > 0)) return { from: 0, to: n - 1 };
  let total = 0;
  for (const v of dist) if (isNum(v)) total = Math.max(total, v);
  if (total <= 2 * trimM) return null;
  let from = 0;
  while (from < n && !(isNum(dist[from]) && dist[from] >= trimM)) from++;
  let to = n - 1;
  while (to > from && !(isNum(dist[to]) && dist[to] <= total - trimM)) to--;
  return to > from ? { from, to } : null;
}

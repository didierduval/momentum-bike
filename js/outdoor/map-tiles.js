// Map tile maths for the route map (2.13.5, UX §7.54, ARCHITECTURE §10 D44; pure, no browser APIs). The map is
// OpenStreetMap's standard tiles (256 px squares, Web Mercator, zoom 0 = the whole world in one tile) placed by
// ../ui/route-map.js under the route line: world pixels, the tiles that cover a view, the zoom that fits a route, and
// the route as SVG path data in pixels. No library: Momentum stays dependency-free.

/** Tile size in CSS pixels. */
export const TILE = 256;

/** The zooms the map allows (OpenStreetMap's standard layer serves 0–19). */
export const ZOOM = Object.freeze({ min: 3, max: 18, walk: 16, run: 16, ride: 15 });

/** OpenStreetMap's standard tile server (tile usage policy: light use, its attribution shown, no bulk download). */
export const TILE_HOST = 'https://tile.openstreetmap.org';

/** The attribution the tiles need, linked to the copyright page. */
export const ATTRIBUTION = Object.freeze({ text: '© OpenStreetMap', href: 'https://www.openstreetmap.org/copyright' });

const MAX_LAT = 85.0511287798;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** @param {number} z @returns {number} the world's width in pixels at zoom z */
export const worldSize = (z) => TILE * 2 ** z;

/**
 * Web Mercator: latitude / longitude → world pixels at zoom z (x east, y south, 0 at 180° W / 85° N).
 * @param {number} lat @param {number} lon @param {number} z
 * @returns {{ x: number, y: number }}
 */
export function project(lat, lon, z) {
  const size = worldSize(z);
  const s = Math.sin((clamp(lat, -MAX_LAT, MAX_LAT) * Math.PI) / 180);
  return {
    x: ((lon + 180) / 360) * size,
    y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * size,
  };
}

/**
 * World pixels at zoom z → latitude / longitude.
 * @param {number} x @param {number} y @param {number} z
 * @returns {{ lat: number, lon: number }}
 */
export function unproject(x, y, z) {
  const size = worldSize(z);
  const n = Math.PI - (2 * Math.PI * y) / size;
  return { lat: (180 / Math.PI) * Math.atan(Math.sinh(n)), lon: (x / size) * 360 - 180 };
}

/**
 * A tile's address on the server; x wraps around the world, y outside it gives null.
 * @param {number} z @param {number} x @param {number} y
 * @returns {string|null}
 */
export function tileUrl(z, x, y) {
  const n = 2 ** z;
  if (!Number.isInteger(z) || y < 0 || y >= n) return null;
  return `${TILE_HOST}/${z}/${((x % n) + n) % n}/${y}.png`;
}

/**
 * The tiles that cover a view of w × h pixels whose top-left corner is world pixel (left, top) at zoom z.
 * @param {number} left @param {number} top @param {number} w @param {number} h @param {number} z
 * @returns {{ key: string, x: number, y: number, url: string }[]} x / y: tile column and row (x not wrapped)
 */
export function tilesFor(left, top, w, h, z) {
  const out = [];
  if (![left, top, w, h].every(isNum) || w <= 0 || h <= 0) return out;
  const x0 = Math.floor(left / TILE);
  const x1 = Math.floor((left + w - 1) / TILE);
  const y0 = Math.max(0, Math.floor(top / TILE));
  const y1 = Math.min(2 ** z - 1, Math.floor((top + h - 1) / TILE));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const url = tileUrl(z, x, y);
      if (url) out.push({ key: `${z}/${x}/${y}`, x, y, url });
    }
  }
  return out;
}

/**
 * The route's box { minLat, maxLat, minLon, maxLon }, or null without a position.
 * @param {(number|null)[]} lat @param {(number|null)[]} lon
 */
export function latLonBox(lat, lon) {
  let box = null;
  const n = Math.min(lat?.length ?? 0, lon?.length ?? 0);
  for (let i = 0; i < n; i++) {
    const a = lat[i];
    const o = lon[i];
    if (!isNum(a) || !isNum(o)) continue;
    if (!box) box = { minLat: a, maxLat: a, minLon: o, maxLon: o };
    else {
      if (a < box.minLat) box.minLat = a;
      if (a > box.maxLat) box.maxLat = a;
      if (o < box.minLon) box.minLon = o;
      if (o > box.maxLon) box.maxLon = o;
    }
  }
  return box;
}

/**
 * The view that shows the whole box in w × h pixels with `pad` pixels around it: the largest zoom where it fits
 * (at most `max`), and its centre in world pixels at that zoom.
 * @param {{ minLat: number, maxLat: number, minLon: number, maxLon: number }} box
 * @param {number} w @param {number} h @param {{ pad?: number, min?: number, max?: number }} [opts]
 * @returns {{ z: number, cx: number, cy: number }|null}
 */
export function fitView(box, w, h, { pad = 24, min = ZOOM.min, max = ZOOM.max } = {}) {
  if (!box || !(w > 0) || !(h > 0)) return null;
  const aw = Math.max(1, w - 2 * pad);
  const ah = Math.max(1, h - 2 * pad);
  let z = max;
  for (; z > min; z--) {
    const a = project(box.maxLat, box.minLon, z);
    const b = project(box.minLat, box.maxLon, z);
    if (b.x - a.x <= aw && b.y - a.y <= ah) break;
  }
  const a = project(box.maxLat, box.minLon, z);
  const b = project(box.minLat, box.maxLon, z);
  return { z, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
}

/**
 * Projects a route once per zoom and adds only the new points after that (the live map grows by a point a second).
 */
export class ProjectedRoute {
  constructor() {
    this.z = null;
    this.x = [];
    this.y = [];
  }

  /**
   * @param {(number|null)[]} lat @param {(number|null)[]} lon @param {number} z
   * @returns {{ x: (number|null)[], y: (number|null)[] }} world pixels, null where there is no position
   */
  update(lat, lon, z) {
    const n = Math.min(lat?.length ?? 0, lon?.length ?? 0);
    if (z !== this.z || n < this.x.length) {
      this.z = z;
      this.x = [];
      this.y = [];
    }
    for (let i = this.x.length; i < n; i++) {
      if (isNum(lat[i]) && isNum(lon[i])) {
        const p = project(lat[i], lon[i], z);
        this.x.push(p.x);
        this.y.push(p.y);
      } else {
        this.x.push(null);
        this.y.push(null);
      }
    }
    return { x: this.x, y: this.y };
  }
}

/**
 * SVG path data for projected points, shifted by (ox, oy): 'M' at the start and after a gap (null), 'L' between;
 * points closer than `minStep` pixels to the last one drawn are skipped (the last point is always drawn).
 * @param {{ x: (number|null)[], y: (number|null)[] }} pts @param {number} ox @param {number} oy
 * @param {{ minStep?: number }} [opts]
 * @returns {{ d: string, start: [number, number]|null, end: [number, number]|null }}
 */
export function pathData(pts, ox, oy, { minStep = 1.5 } = {}) {
  const out = { d: '', start: null, end: null };
  const n = Math.min(pts?.x?.length ?? 0, pts?.y?.length ?? 0);
  const parts = [];
  let pen = false;
  let lx = 0;
  let ly = 0;
  let drawn = 0;
  for (let i = 0; i < n; i++) {
    const px = pts.x[i];
    const py = pts.y[i];
    if (px === null || py === null) {
      pen = false;
      continue;
    }
    const x = px - ox;
    const y = py - oy;
    const last = i === n - 1;
    if (pen && !last && Math.abs(x - lx) < minStep && Math.abs(y - ly) < minStep) continue;
    parts.push(`${pen ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`);
    pen = true;
    lx = x;
    ly = y;
    drawn += 1;
    if (!out.start) out.start = [Number(x.toFixed(1)), Number(y.toFixed(1))];
    out.end = [Number(x.toFixed(1)), Number(y.toFixed(1))];
  }
  out.d = drawn >= 2 ? parts.join(' ') : '';
  return out;
}

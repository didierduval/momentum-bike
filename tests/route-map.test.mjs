// The route map's tile maths (2.13.5, D44): js/outdoor/map-tiles.js is pure, so it runs here as it does in the page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ATTRIBUTION, ProjectedRoute, TILE, ZOOM, fitView, latLonBox, pathData, project, tileUrl, tilesFor, unproject,
} from '../js/outdoor/map-tiles.js';

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} ≈ ${b}`);

test('project / unproject: the world corners, the centre, and back again', () => {
  const c = project(0, 0, 0);
  near(c.x, 128);
  near(c.y, 128);
  const nw = project(85.0511287798, -180, 1);
  near(nw.x, 0);
  near(nw.y, 0, 1e-3);
  for (const [lat, lon, z] of [[48.8566, 2.3522, 16], [-33.86, 151.21, 12], [60.17, 24.94, 18]]) {
    const p = project(lat, lon, z);
    const back = unproject(p.x, p.y, z);
    near(back.lat, lat, 1e-9);
    near(back.lon, lon, 1e-9);
  }
});

test('tile addresses: OpenStreetMap standard tiles, x wraps, y outside the world has none', () => {
  assert.equal(tileUrl(0, 0, 0), 'https://tile.openstreetmap.org/0/0/0.png');
  assert.equal(tileUrl(2, -1, 1), 'https://tile.openstreetmap.org/2/3/1.png');
  assert.equal(tileUrl(2, 4, 1), 'https://tile.openstreetmap.org/2/0/1.png');
  assert.equal(tileUrl(2, 0, 4), null);
  assert.equal(tileUrl(2, 0, -1), null);
  assert.match(ATTRIBUTION.text, /OpenStreetMap/);
  assert.equal(ATTRIBUTION.href, 'https://www.openstreetmap.org/copyright');
});

test('tilesFor: the tiles that cover a view, and only those', () => {
  const tiles = tilesFor(0, 0, TILE, TILE, 5);
  assert.deepEqual(tiles.map((x) => x.key), ['5/0/0']);
  const four = tilesFor(100, 100, TILE, TILE, 5);
  assert.deepEqual(four.map((x) => x.key).sort(), ['5/0/0', '5/0/1', '5/1/0', '5/1/1']);
  // a 375 × 600 view needs 3 columns × 4 rows at most
  assert.ok(tilesFor(1000, 1000, 375, 600, 10).length <= 12);
  assert.deepEqual(tilesFor(0, -300, TILE, TILE, 3), [], 'above the world');
  assert.deepEqual(tilesFor(0, 0, 0, 100, 3), []);
});

test('fitView: the largest zoom where the route fits, centred on it', () => {
  // about 1.2 km north–south in Paris
  const box = latLonBox([48.85, 48.855, null, 48.861], [2.35, 2.351, null, 2.352]);
  assert.deepEqual(box, { minLat: 48.85, maxLat: 48.861, minLon: 2.35, maxLon: 2.352 });
  const v = fitView(box, 375, 280, { pad: 28 });
  assert.ok(v.z >= ZOOM.min && v.z <= ZOOM.max);
  const a = project(box.maxLat, box.minLon, v.z);
  const b = project(box.minLat, box.maxLon, v.z);
  assert.ok(b.y - a.y <= 280 - 56, 'fits at its zoom');
  const a1 = project(box.maxLat, box.minLon, v.z + 1);
  const b1 = project(box.minLat, box.maxLon, v.z + 1);
  assert.ok(b1.y - a1.y > 280 - 56 || b1.x - a1.x > 375 - 56, 'one zoom more would not fit');
  near(v.cx, (a.x + b.x) / 2);
  assert.equal(fitView(null, 100, 100), null);
  assert.equal(fitView(box, 0, 100), null);
  // one point: the top zoom allowed
  assert.equal(fitView(latLonBox([48.85], [2.35]), 300, 300, { max: 17 }).z, 17);
});

test('ProjectedRoute projects only the new points, and starts again on a new zoom or a shorter route', () => {
  const r = new ProjectedRoute();
  const lat = [48.85, null, 48.851];
  const lon = [2.35, null, 2.351];
  const p1 = r.update(lat, lon, 16);
  assert.equal(p1.x.length, 3);
  assert.equal(p1.x[1], null);
  const first = p1.x[0];
  lat.push(48.852);
  lon.push(2.352);
  const p2 = r.update(lat, lon, 16);
  assert.equal(p2.x.length, 4);
  assert.equal(p2.x[0], first, 'kept, not projected again');
  const p3 = r.update(lat, lon, 15);
  near(p3.x[0], first / 2, 1e-6);
  const p4 = r.update([48.85], [2.35], 15);
  assert.equal(p4.x.length, 1);
});

test('pathData: M after a gap, L between, tiny steps skipped, the last point always drawn', () => {
  const pts = { x: [10, 10.5, 20, null, 40, 50], y: [10, 10.2, 20, null, 40, 50] };
  const p = pathData(pts, 0, 0);
  assert.equal(p.d, 'M10.0 10.0 L20.0 20.0 M40.0 40.0 L50.0 50.0');
  assert.deepEqual(p.start, [10, 10]);
  assert.deepEqual(p.end, [50, 50]);
  const shifted = pathData({ x: [110, 120], y: [210, 230] }, 100, 200);
  assert.equal(shifted.d, 'M10.0 10.0 L20.0 30.0');
  assert.equal(pathData({ x: [5], y: [5] }, 0, 0).d, '', 'one point is no line');
  assert.equal(pathData(null, 0, 0).d, '');
});

test('wiring: both maps use route-map.js; the live view and the activity page create it; the sw precaches it', async () => {
  const { readFile } = await import('node:fs/promises');
  const read = (p) => readFile(new URL(`../${p}`, import.meta.url), 'utf8');
  const [live, detail, sw, run, css] = await Promise.all([read('js/ui/views/outdoor.js'),
    read('js/ui/views/outdoor-detail.js'), read('sw.js'), read('js/ui/outdoor-run.js'), read('css/outdoor.css')]);
  assert.match(live, /createRouteMap\(this\.ctx, \{ mode: 'live'/);
  assert.match(detail, /createRouteMap\(this\.ctx, \{ mode: 'static'/);
  assert.match(detail, /createRouteMap\(this\.ctx, \{ mode: 'full'/);
  assert.match(sw, /'\.\/js\/outdoor\/map-tiles\.js'/);
  assert.match(sw, /'\.\/js\/ui\/route-map\.js'/);
  assert.match(sw, /if \(url\.origin !== self\.location\.origin\) return;/, 'tiles pass the service worker by');
  assert.match(run, /export function outdoorTrack\(\)/);
  assert.match(css, /\.rmap__attr/);
});

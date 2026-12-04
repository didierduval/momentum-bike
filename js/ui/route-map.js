// The route map (2.13.5, UX §7.54, ARCHITECTURE §10 D44; browser-only): OpenStreetMap tiles under the route line,
// with no library. Three uses: 'live' (the live screen's Map view: follows where you are, drag to look around, "Back
// to where you are"), 'static' (the activity page: the whole route, tap to open it big) and 'full' (that big map in a
// sheet: drag, pinch, wheel, + and −). A pane holds the tiles and an SVG line, placed in world pixels from an origin
// fixed until the zoom changes, so a drag only moves the pane and adds the tiles that come into view. "Line only"
// (kept in localStorage) asks OpenStreetMap for nothing: the line then sits on the plain ground, as before 2.13.5.
// Tile maths: ../outdoor/map-tiles.js. Dark theme: the tiles are inverted by CSS (css/outdoor.css).

import { t } from './strings.js';
import {
  ATTRIBUTION, ProjectedRoute, TILE, ZOOM, fitView, latLonBox, pathData, project, tilesFor,
} from '../outdoor/map-tiles.js';

const TILES_KEY = 'momentum.mapTiles';
const SVG_NS = 'http://www.w3.org/2000/svg';
const MARGIN = 64;             // tiles are fetched this far past the view's edges, so a short drag shows no hole
const DRAG_PX = 4;             // a pointer that moves less is a tap
const WHEEL_GAP_MS = 250;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/** @returns {boolean} whether the map pictures are on (the default) */
export function mapTilesOn() {
  try { return globalThis.localStorage?.getItem(TILES_KEY) !== 'off'; } catch { return true; }
}

function saveTiles(on) {
  try { globalThis.localStorage?.setItem(TILES_KEY, on ? 'on' : 'off'); } catch { /* private mode */ }
}

/** Metres per CSS pixel at a latitude and zoom (Web Mercator). */
export function metresPerPixel(lat, z) {
  return (40075016.686 * Math.cos((lat * Math.PI) / 180)) / (TILE * 2 ** z);
}

function svg(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}

/**
 * A route map.
 * @param {object} ctx the app context (dom.h, dom.icon)
 * @param {{ mode?: 'live'|'static'|'full', sport?: string, label?: string, onOpen?: () => void }} [opts]
 */
export function createRouteMap(ctx, { mode = 'static', sport = 'walk', label = '', onOpen = null } = {}) {
  const { h } = ctx.dom;
  const icon = (name, cls) => ctx.dom.icon(name, cls);
  const interactive = mode !== 'static';
  const st = {
    z: ZOOM[sport] ?? ZOOM.walk, cx: null, cy: null, w: 0, h: 0, ox: 0, oy: 0, oz: null,
    tiles: new Map(), loaded: 0, failed: 0, tilesOn: mapTilesOn(),
    lat: [], lon: [], n: -1, proj: new ProjectedRoute(), here: null,
    follow: mode === 'live', fitPending: mode !== 'live', alive: true,
    pointers: new Map(), drag: null, pinch: null, lastWheel: 0, moved: false,
  };

  const tileLayer = h('div', { class: 'rmap__tiles' });
  const line = svg('path', { class: 'rmap__line' });
  const start = svg('circle', { class: 'rmap__start', r: 6 });
  const end = svg('circle', { class: 'rmap__end', r: 6 });
  const accCircle = svg('circle', { class: 'rmap__acc', r: 0 });
  const hereDot = svg('circle', { class: 'rmap__here', r: 8 });
  const layer = svg('svg', { class: 'rmap__svg', width: 1, height: 1, 'aria-hidden': 'true' });
  layer.append(line, start, end, accCircle, hereDot);
  const pane = h('div', { class: 'rmap__pane' }, tileLayer, layer);
  const msg = h('p', { class: 'rmap__msg', hidden: true });
  const btn = (name, aria, fn, fk) => h('button', { class: 'rmap__btn', type: 'button', 'aria-label': aria,
    title: aria, dataset: { fk }, onClick: (e) => { e.stopPropagation(); fn(); } }, icon(name));
  const tilesBtn = btn('map', t('map.tiles'), () => setTiles(!st.tilesOn), 'map-tiles');
  const ctl = h('div', { class: 'rmap__ctl' },
    interactive ? btn('plus', t('map.zoomIn'), () => zoomBy(1), 'zoom-in') : null,
    interactive ? btn('minus', t('map.zoomOut'), () => zoomBy(-1), 'zoom-out') : null,
    tilesBtn,
    mode === 'static' && onOpen ? btn('fullscreen', t('map.open'), () => onOpen(), 'map-open') : null);
  const locate = mode === 'live'
    ? h('button', { class: 'btn rmap__locate', type: 'button', hidden: true, dataset: { fk: 'locate' },
      onClick: (e) => { e.stopPropagation(); setFollow(true); } }, icon('locate'), h('span', null, t('map.locate')))
    : null;
  const attr = h('a', { class: 'rmap__attr', href: ATTRIBUTION.href, target: '_blank', rel: 'noopener',
    onClick: (e) => e.stopPropagation() }, ATTRIBUTION.text);
  const el = h('div', { class: ['rmap', `rmap--${mode}`], role: 'group', 'aria-label': label || t('out.routeAria'),
    dataset: { tiles: st.tilesOn ? 'on' : 'off' } }, pane, msg, ctl, locate, attr);

  // ---- drawing ----

  function setMsg(text) {
    msg.textContent = text || '';
    msg.hidden = !text;
  }

  function resetOrigin() {
    st.ox = Math.round(st.cx - st.w / 2);
    st.oy = Math.round(st.cy - st.h / 2);
    st.oz = st.z;
    for (const img of st.tiles.values()) img.remove();
    st.tiles.clear();
    st.loaded = 0;
    st.failed = 0;
    drawRoute(true);
  }

  function drawTiles() {
    if (!st.tilesOn) {
      if (st.tiles.size) {
        for (const img of st.tiles.values()) img.remove();
        st.tiles.clear();
      }
      return;
    }
    const left = st.cx - st.w / 2 - MARGIN;
    const top = st.cy - st.h / 2 - MARGIN;
    const want = tilesFor(left, top, st.w + 2 * MARGIN, st.h + 2 * MARGIN, st.z);
    const keep = new Set();
    for (const tl of want) {
      keep.add(tl.key);
      if (st.tiles.has(tl.key)) continue;
      const img = h('img', { class: 'rmap__tile', alt: '', draggable: 'false', decoding: 'async',
        width: String(TILE), height: String(TILE) });
      img.style.left = `${tl.x * TILE - st.ox}px`;
      img.style.top = `${tl.y * TILE - st.oy}px`;
      img.addEventListener('load', () => {
        img.classList.add('is-in');
        st.loaded += 1;
        if (msg.dataset.kind === 'offline') setMsg('');
      }, { once: true });
      img.addEventListener('error', () => {
        img.hidden = true;
        st.failed += 1;
        if (!st.loaded && st.failed >= 2) {
          msg.dataset.kind = 'offline';
          setMsg(t('map.offline'));
        }
      }, { once: true });
      img.src = tl.url;
      st.tiles.set(tl.key, img);
      tileLayer.append(img);
    }
    for (const [key, img] of st.tiles) {
      if (!keep.has(key)) {
        img.remove();
        st.tiles.delete(key);
      }
    }
  }

  function drawRoute(force = false) {
    const n = Math.min(st.lat.length, st.lon.length);
    if (!force && n === st.n) return;
    st.n = n;
    const p = pathData(st.proj.update(st.lat, st.lon, st.z), st.ox, st.oy);
    line.setAttribute('d', p.d);
    const dot = (c, pt, show) => {
      c.style.display = show && pt ? '' : 'none';
      if (pt) {
        c.setAttribute('cx', pt[0]);
        c.setAttribute('cy', pt[1]);
      }
    };
    dot(start, p.start, !!p.d);
    dot(end, p.end, !!p.d && mode !== 'live');
  }

  function drawHere() {
    const f = st.here;
    const show = mode === 'live' && f && isNum(f.lat) && isNum(f.lon) && st.oz !== null;
    hereDot.style.display = show ? '' : 'none';
    accCircle.style.display = show ? '' : 'none';
    if (!show) return;
    const p = project(f.lat, f.lon, st.z);
    const x = (p.x - st.ox).toFixed(1);
    const y = (p.y - st.oy).toFixed(1);
    hereDot.setAttribute('cx', x);
    hereDot.setAttribute('cy', y);
    accCircle.setAttribute('cx', x);
    accCircle.setAttribute('cy', y);
    accCircle.setAttribute('r', isNum(f.acc) ? Math.min(400, f.acc / metresPerPixel(f.lat, st.z)).toFixed(1) : '0');
  }

  function placePane(scale = null) {
    const tx = st.ox - (st.cx - st.w / 2);
    const ty = st.oy - (st.cy - st.h / 2);
    if (!scale) {
      pane.style.transform = `translate(${tx}px, ${ty}px)`;
      return;
    }
    const { s, m, m0 } = scale;
    pane.style.transform = `translate(${m.x}px, ${m.y}px) scale(${s}) translate(${-m0.x}px, ${-m0.y}px) `
      + `translate(${tx}px, ${ty}px)`;
  }

  function render() {
    if (!st.alive || !st.w || !st.h) return;
    if (st.fitPending && fit()) return;
    if (st.cx === null) {
      if (mode === 'live') setMsg(t('out.gps.searching'));
      return;
    }
    if (msg.dataset.kind !== 'offline') setMsg('');
    if (st.oz !== st.z) resetOrigin();
    placePane();
    drawTiles();
    drawRoute();
    drawHere();
  }

  // ---- view changes ----

  /** Show the whole route; returns true when it did (it needs a size and a position). */
  function fit() {
    const box = latLonBox(st.lat, st.lon);
    const v = box && fitView(box, st.w, st.h, { pad: 56, max: 17 });   // clear of the 44 px buttons
    if (!v) return false;
    st.fitPending = false;
    st.z = v.z;
    st.cx = v.cx;
    st.cy = v.cy;
    st.oz = null;
    render();
    return true;
  }

  function zoomAt(d, vx, vy) {
    const z = Math.min(ZOOM.max, Math.max(ZOOM.min, st.z + d));
    if (z === st.z || st.cx === null) return;
    const f = 2 ** (z - st.z);
    const wx = st.cx - st.w / 2 + vx;
    const wy = st.cy - st.h / 2 + vy;
    st.cx = wx * f - vx + st.w / 2;
    st.cy = wy * f - vy + st.h / 2;
    st.z = z;
    render();
  }

  function zoomBy(d) {
    if (st.follow && st.here) {
      st.z = Math.min(ZOOM.max, Math.max(ZOOM.min, st.z + d));
      centerOnHere();
      render();
      return;
    }
    zoomAt(d, st.w / 2, st.h / 2);
  }

  function centerOnHere() {
    if (!st.here) return;
    const p = project(st.here.lat, st.here.lon, st.z);
    st.cx = p.x;
    st.cy = p.y;
  }

  function setFollow(on) {
    st.follow = on;
    if (locate) locate.hidden = on || !st.here;
    if (on) {
      centerOnHere();
      render();
    }
  }

  function setTiles(on) {
    st.tilesOn = on;
    saveTiles(on);
    el.dataset.tiles = on ? 'on' : 'off';
    tilesBtn.setAttribute('aria-pressed', String(on));
    if (!on && msg.dataset.kind === 'offline') {
      delete msg.dataset.kind;
      setMsg('');
    }
    render();
  }
  tilesBtn.setAttribute('aria-pressed', String(st.tilesOn));

  // ---- pointers: drag, pinch, wheel (live and full); a tap opens the big map (static) ----

  const pt = (e) => {
    const r = el.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  function onDown(e) {
    if (e.button !== undefined && e.button !== 0) return;
    if (e.target.closest?.('button, a')) return;
    st.pointers.set(e.pointerId, pt(e));
    el.setPointerCapture?.(e.pointerId);
    if (st.pointers.size === 1) {
      st.drag = { ...pt(e), x0: pt(e).x, y0: pt(e).y };
      st.moved = false;
    } else if (st.pointers.size === 2 && st.cx !== null) {
      const [a, b] = [...st.pointers.values()];
      st.drag = null;
      st.pinch = { d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, m0: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, s: 1,
        m: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
    }
  }

  function onMove(e) {
    if (!st.pointers.has(e.pointerId)) return;
    const p = pt(e);
    st.pointers.set(e.pointerId, p);
    if (st.pinch && st.pointers.size >= 2) {
      const [a, b] = [...st.pointers.values()];
      st.pinch.s = Math.min(8, Math.max(0.125, Math.hypot(a.x - b.x, a.y - b.y) / st.pinch.d0));
      st.pinch.m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      st.moved = true;
      placePane(st.pinch);
      return;
    }
    if (!st.drag || st.cx === null) return;
    const dx = p.x - st.drag.x;
    const dy = p.y - st.drag.y;
    if (!st.moved && Math.hypot(p.x - st.drag.x0, p.y - st.drag.y0) < DRAG_PX) return;
    if (!st.moved && st.follow) setFollow(false);
    st.moved = true;
    st.drag.x = p.x;
    st.drag.y = p.y;
    st.cx -= dx;
    st.cy -= dy;
    render();
  }

  function endPinch() {
    const { s, m, m0 } = st.pinch;
    st.pinch = null;
    const d = Math.round(Math.log2(s));
    const z = Math.min(ZOOM.max, Math.max(ZOOM.min, st.z + d));
    const f = 2 ** (z - st.z);
    const vx = (st.w / 2 - m.x) / s + m0.x;   // the view's centre now, in the view as it was
    const vy = (st.h / 2 - m.y) / s + m0.y;
    st.cx = (st.cx - st.w / 2 + vx) * f;
    st.cy = (st.cy - st.h / 2 + vy) * f;
    st.z = z;
    if (st.follow) setFollow(false);
    placePane();
    render();
  }

  function onUp(e) {
    if (!st.pointers.has(e.pointerId)) return;
    st.pointers.delete(e.pointerId);
    if (st.pinch && st.pointers.size < 2) {
      endPinch();
      const rest = [...st.pointers.values()][0];
      st.drag = rest ? { ...rest, x0: rest.x, y0: rest.y } : null;
      return;
    }
    if (!st.pointers.size) st.drag = null;
  }

  function onWheel(e) {
    e.preventDefault();
    const now = Date.now();
    if (now - st.lastWheel < WHEEL_GAP_MS || !e.deltaY) return;
    st.lastWheel = now;
    if (st.follow) setFollow(false);
    const p = pt(e);
    zoomAt(e.deltaY < 0 ? 1 : -1, p.x, p.y);
  }

  if (interactive) {
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onUp);
    el.addEventListener('wheel', onWheel, { passive: false });
  } else if (onOpen) {
    el.addEventListener('click', () => onOpen());
    el.classList.add('rmap--tap');
  }

  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => {
    const w = el.clientWidth;
    const hh = el.clientHeight;
    if (w === st.w && hh === st.h) return;
    st.w = w;
    st.h = hh;
    st.oz = null;
    render();
  }) : null;
  ro?.observe(el);

  return {
    el,
    /** The route so far (the same arrays may grow: only new points are projected). */
    setRoute(lat, lon) {
      st.lat = Array.isArray(lat) ? lat : [];
      st.lon = Array.isArray(lon) ? lon : [];
      render();
    },
    /** Where you are now (live): { lat, lon, acc } or null. */
    setHere(fix) {
      st.here = fix && isNum(fix.lat) && isNum(fix.lon) ? fix : null;
      if (locate) locate.hidden = st.follow || !st.here;
      if (st.follow && st.here) centerOnHere();
      render();
    },
    fit() { st.fitPending = true; render(); },
    destroy() {
      st.alive = false;
      ro?.disconnect();
      for (const img of st.tiles.values()) img.removeAttribute('src');
      st.tiles.clear();
    },
  };
}

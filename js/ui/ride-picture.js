// Ride picture (1.4, UX §7.32, ARCHITECTURE §10 D28), the browser part: draws the layout of ride-picture-layout.js
// on a 1080 × 1350 canvas (Canvas 2D and the system font, no libraries), encodes it as a PNG and hands it to the
// phone's share sheet (Web Share with a file, where navigator.canShare allows it), else downloads
// momentum-ride-YYYY-MM-DD.png and says so in a toast. js/ui/views/detail.js imports it on the tap: "Share picture"
// in the summary's share sheet and in a ride's ⋯ menu. Nothing runs at import time, so Node tests deliverPicture()
// with a fake navigator.

import { PICTURE, PICTURE_COLORS, isPicturePalette, pictureColors, pictureLayout, pictureModel }
  from './ride-picture-layout.js';
import { listPictureLayout } from './share-picture-layout.js';
import { t } from './strings.js';

/** --font of UX §2.1, used when the stylesheet can't be read. */
const FALLBACK_FONT = 'Roboto, "Noto Sans", system-ui, -apple-system, "Segoe UI", "Helvetica Neue", Arial, sans-serif';

let busy = false;

/**
 * "Share picture": draw the ride's picture in the rider's units and share it, or download it. One at a time: a tap
 * while a picture is on its way does nothing. Rejects when the picture can't be made (the view shows its error toast).
 * @param {object} ctx app context (settings.units, ui.toast)
 * @param {object} ride
 * @param {object|null} streams
 * @param {{ hr?: boolean, nav?: Navigator, doc?: Document }} [env] hr (4.17.1): with the heart rate, only when the rider said so
 * @returns {Promise<'shared'|'cancelled'|'downloaded'|'busy'>}
 */
export async function shareRidePicture(ctx, ride, streams, { hr = false, ...env } = {}) {
  const units = ctx?.settings?.units === 'imperial' ? 'imperial' : 'metric';
  return sharePicture(ctx, () => pictureModel(ride, streams, { units, hr }), pictureLayout, env);
}

/**
 * 2.3.3: share the picture of a workout or of a challenge's standings (js/ui/share-picture-layout.js), the same way.
 * @param {object} ctx
 * @param {() => object} makeModel workoutPictureModel() or standingsPictureModel(), called inside the tap
 * @param {{ nav?: Navigator, doc?: Document }} [env]
 * @returns {Promise<'shared'|'cancelled'|'downloaded'|'busy'>}
 */
export function shareListPicture(ctx, makeModel, env = {}) {
  return sharePicture(ctx, makeModel, listPictureLayout, env);
}

/**
 * 3.7.1 (UX §7.32): the palette of the look the app shows — <html data-theme> (Match phone already resolved),
 * data-accent and (3.7.2) data-zones, else the settings; a document without them gives the dark Sunset.
 * @param {object} [ctx]
 * @param {Document} [doc]
 * @returns {typeof PICTURE_COLORS}
 */
export function pictureColorsFor(ctx, doc = globalThis.document) {
  const set = doc?.documentElement?.dataset ?? {};
  return pictureColors({ theme: set.theme === 'light' ? 'light' : 'dark',
    accent: set.accent || ctx?.settings?.display?.accent || 'sunset',
    zones: (set.zones || ctx?.settings?.display?.zoneColors) === 'cb' ? 'cb' : 'standard' });
}

async function sharePicture(ctx, makeModel, layout, env) {
  const { nav = globalThis.navigator, doc = globalThis.document } = env;
  if (busy) return 'busy';
  busy = true;
  try {
    const model = makeModel();
    const blob = await pictureBlob(renderPicture(model, doc, layout, pictureColorsFor(ctx, doc)));
    return await deliverPicture(blob, {
      fileName: model.fileName, title: model.title, nav,
      download: (b, name) => downloadBlob(b, name, doc), toast: (msg) => ctx?.ui?.toast?.(msg),
    });
  } finally {
    busy = false;
  }
}

/**
 * Hand the PNG over: Web Share with the file when `nav.canShare({ files })` allows it (Chrome on Android) — the rider
 * closing the share sheet (AbortError) is no error and nothing more happens — else, or when sharing fails another way
 * (e.g. the tap's activation ran out), a download of `fileName` and the toast "Picture saved to Downloads."
 * @param {Blob} blob image/png
 * @param {{ fileName: string, title: string, nav?: object, download: (blob: Blob, name: string) => void,
 *   toast: (msg: string) => void }} opts
 * @returns {Promise<'shared'|'cancelled'|'downloaded'>}
 */
export async function deliverPicture(blob, { fileName, title, nav, download, toast }) {
  const file = typeof File === 'function' ? new File([blob], fileName, { type: 'image/png' }) : null;
  let canShare = false;
  try {
    canShare = !!file && typeof nav?.share === 'function' && nav.canShare?.({ files: [file] }) === true;
  } catch {
    canShare = false;
  }
  if (canShare) {
    try {
      await nav.share({ files: [file], title });
      return 'shared';
    } catch (err) {
      if (err?.name === 'AbortError') return 'cancelled';
    }
  }
  download(blob, fileName);
  toast(t('picture.saved'));
  return 'downloaded';
}

/**
 * Draw `model` on a new 1080 × 1350 canvas (the layout measured with this canvas, so the text fits as drawn).
 * @param {ReturnType<typeof pictureModel>} model
 * @param {Document} [doc]
 * @param {Function} [layout] pictureLayout (a ride) or listPictureLayout (2.3.3: a workout, a challenge's standings)
 * @param {object} [colors] 3.7.1: the palette, pictureColorsFor() (default the dark Sunset)
 * @returns {HTMLCanvasElement}
 */
export function renderPicture(model, doc = globalThis.document, layout = pictureLayout, colors = PICTURE_COLORS) {
  const P = isPicturePalette(colors) ? colors : PICTURE_COLORS;
  const canvas = doc.createElement('canvas');
  canvas.width = PICTURE.width;
  canvas.height = PICTURE.height;
  const g = canvas.getContext('2d');
  const family = fontFamily(doc);
  const measure = (text, f) => {
    setFont(g, f, family);
    return g.measureText(text).width;
  };
  const { items } = layout(model, measure, P);
  for (const item of items) drawItem(g, item, family, doc, P);
  return canvas;
}

/** The canvas as a PNG Blob. */
export function pictureBlob(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('picture: the PNG could not be made'))),
      'image/png');
  });
}

// ---- drawing -------------------------------------------------------------------------------------------------------

/** The app's --font (the same in both themes), so the picture uses the system sans the app shows. */
function fontFamily(doc) {
  try {
    const value = globalThis.getComputedStyle?.(doc.documentElement).getPropertyValue('--font').trim();
    return value || FALLBACK_FONT;
  } catch {
    return FALLBACK_FONT;
  }
}

function setFont(g, f, family) {
  g.font = `${f.weight} ${f.size}px ${family}`;
  if ('letterSpacing' in g) g.letterSpacing = `${(f.tracking ?? 0) * f.size}px`;   // Chrome 99+; else no tracking
}

function drawItem(g, item, family, doc, P = PICTURE_COLORS) {
  switch (item.kind) {
    case 'rect': {
      roundRect(g, item.x, item.y, item.w, item.h, item.r);
      g.fillStyle = item.fill === 'brand' ? sunset(g, item.x, item.y, item.w, item.h, P) : item.fill;
      g.fill();
      if (item.stroke) {
        roundRect(g, item.x + 1, item.y + 1, item.w - 2, item.h - 2, Math.max(0, item.r - 1));
        g.lineWidth = 2;
        g.strokeStyle = item.stroke;
        g.stroke();
      }
      return;
    }
    case 'bar':
      topRounded(g, item.x, item.y, item.w, item.h, item.r);
      g.fillStyle = item.fill;
      g.fill();
      return;
    case 'text':
      setFont(g, item, family);
      g.fillStyle = item.color;
      g.textAlign = item.align === 'right' ? 'right' : 'left';
      g.textBaseline = 'alphabetic';
      g.fillText(item.text, item.x, item.y);
      return;
    case 'glow': {
      const grad = g.createRadialGradient(item.x, item.y, 0, item.x, item.y, item.r);
      grad.addColorStop(0, item.color);
      grad.addColorStop(1, 'rgb(0 0 0 / 0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, PICTURE.width, PICTURE.height);
      return;
    }
    case 'logo':
      drawLogo(g, item.x, item.y, item.size, P);
      return;
    case 'icon':
      drawIcon(g, item, doc);
      break;
    default:
      break;   // an unknown kind draws nothing
  }
}

/** The accent's gradient across a box (Sunset until 3.7.1), start colour top left (as --g-brand's 135°). */
function sunset(g, x, y, w, h, P = PICTURE_COLORS) {
  const grad = g.createLinearGradient(x, y, x + w, y + h);
  grad.addColorStop(0, P.brandA);
  grad.addColorStop(1, P.brandB);
  return grad;
}

function roundRect(g, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r || 0, w / 2, h / 2));
  g.beginPath();
  g.moveTo(x + rr, y);
  g.arcTo(x + w, y, x + w, y + h, rr);
  g.arcTo(x + w, y + h, x, y + h, rr);
  g.arcTo(x, y + h, x, y, rr);
  g.arcTo(x, y, x + w, y, rr);
  g.closePath();
}

/** A column with rounded top corners and a flat foot. */
function topRounded(g, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r || 0, w / 2, h));
  g.beginPath();
  g.moveTo(x, y + h);
  g.lineTo(x, y + rr);
  g.arcTo(x, y, x + rr, y, rr);
  g.arcTo(x + w, y, x + w, y + rr, rr);
  g.lineTo(x + w, y + h);
  g.closePath();
}

/**
 * The app icon of UX §11.2 at (x, y), `size` px square: near-black rounded square, the 80 % ring in the sunset on its
 * surface-3 track from 12 o'clock, the light chevron (drawn in its 512-unit grid).
 */
function drawLogo(g, x, y, size, C = PICTURE_COLORS) {
  const k = size / 512;
  g.save();
  g.translate(x, y);
  g.scale(k, k);
  roundRect(g, 0, 0, 512, 512, 112);
  g.fillStyle = C.bg;
  g.fill();
  g.lineWidth = 2 / k;
  g.strokeStyle = C.line;
  g.stroke();
  g.lineWidth = 44;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.beginPath();
  g.arc(256, 256, 150, 0, Math.PI * 2);
  g.strokeStyle = C.surface3;
  g.stroke();
  const start = -Math.PI / 2;
  let ring;
  if (typeof g.createConicGradient === 'function') {
    ring = g.createConicGradient(start, 256, 256);
    ring.addColorStop(0, C.brandA);
    ring.addColorStop(0.8, C.brandB);
    ring.addColorStop(1, C.brandB);
  } else {
    ring = g.createLinearGradient(0, 0, 512, 512);
    ring.addColorStop(0, C.brandA);
    ring.addColorStop(1, C.brandB);
  }
  g.beginPath();
  g.arc(256, 256, 150, start, start + Math.PI * 2 * 0.8);
  g.strokeStyle = ring;
  g.stroke();
  g.beginPath();
  g.moveTo(228, 184);
  g.lineTo(300, 256);
  g.lineTo(228, 328);
  g.strokeStyle = C.text1;
  g.stroke();
  g.restore();
}

/** A sprite icon (`<symbol id="i-…">` of index.html, UX §11.1) drawn in its 24-unit grid; nothing if it's missing. */
function drawIcon(g, { name, x, y, size, color }, doc) {
  const symbol = doc?.getElementById?.(`i-${name}`);
  if (!symbol || typeof Path2D !== 'function') return;
  const k = size / 24;
  g.save();
  g.translate(x, y);
  g.scale(k, k);
  g.lineWidth = 2;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.strokeStyle = color;
  g.fillStyle = color;
  for (const el of symbol.children) {
    const path = shapePath(el);
    if (!path) continue;
    const fill = el.getAttribute('fill');
    if (fill && fill !== 'none') g.fill(path);
    if (el.getAttribute('stroke') !== 'none') g.stroke(path);
  }
  g.restore();
}

function shapePath(el) {
  const n = (name) => Number(el.getAttribute(name) ?? 0) || 0;
  const p = new Path2D();
  switch (el.tagName.toLowerCase()) {
    case 'path':
      return new Path2D(el.getAttribute('d') ?? '');
    case 'circle':
      p.arc(n('cx'), n('cy'), n('r'), 0, Math.PI * 2);
      return p;
    case 'rect':
      if (typeof p.roundRect === 'function') p.roundRect(n('x'), n('y'), n('width'), n('height'), n('rx'));
      else p.rect(n('x'), n('y'), n('width'), n('height'));
      return p;
    default:
      return null;
  }
}

/** Save the PNG as a download (an object URL on a hidden <a download>, as the app's other exports). */
function downloadBlob(blob, name, doc) {
  const url = URL.createObjectURL(blob);
  const a = doc.createElement('a');
  a.href = url;
  a.download = name;
  a.hidden = true;
  doc.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

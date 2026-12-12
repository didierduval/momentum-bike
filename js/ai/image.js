// A photo made ready to send (4.0, docs/health/coach.md): turned the right way up, at most 1,200 px on its long side, and
// drawn anew as a JPEG — which leaves behind everything a camera writes into a file (the place, the time, the phone).
// A photo that cannot be drawn is not sent at all.

import { AiError } from './http.js';

export const PHOTO = Object.freeze({ side: 1200, quality: 0.82, type: 'image/jpeg' });

/** The size it is drawn at. @param {number} w @param {number} h */
export function photoSize(w, h) {
  const k = Math.min(1, PHOTO.side / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

/** @param {Uint8Array} bytes */
export function base64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** @param {Blob} blob @returns {Promise<{ data: string, type: string }>} */
export async function shrink(blob) {
  let bitmap = null;
  try {
    bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
    const { w, h } = photoSize(bitmap.width, bitmap.height);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const g = canvas.getContext('2d');
    g.fillStyle = '#fff';   // a see-through picture gets a white ground
    g.fillRect(0, 0, w, h);
    g.drawImage(bitmap, 0, 0, w, h);
    const out = await new Promise((resolve) => { canvas.toBlob(resolve, PHOTO.type, PHOTO.quality); });
    if (!out) throw new Error('no picture');
    return { data: base64(new Uint8Array(await out.arrayBuffer())), type: PHOTO.type };
  } catch {
    throw new AiError('unreadable', 'photo');
  } finally {
    bitmap?.close?.();
  }
}

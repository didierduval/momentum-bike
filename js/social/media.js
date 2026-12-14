// One picture or one short video for a share (4.12.0, ARCHITECTURE §10 D76), made ready on this device. Both are drawn anew —
// a picture as a JPEG of at most 1,280 px, a video as at most 15 seconds without sound — which leaves behind everything a
// camera writes into a file: the place, the time, the phone. Where a browser cannot draw a video anew, a file that is
// already short and small goes with its place and date wiped out (cleanMp4); anything else is refused.

import { SOCIAL_LIMITS } from '../core/social.js';
import { SocialError } from './error.js';

/** @param {number} w @param {number} h @param {number} most the long side @param {number} [step] a video's sizes are even */
export function fitSize(w, h, most, step = 1) {
  const k = Math.min(1, most / Math.max(w, h, 1));
  return { w: Math.max(step, Math.round((w * k) / step) * step), h: Math.max(step, Math.round((h * k) / step) * step) };
}

/** @param {Blob} file @returns {Promise<{ blob: Blob, ext: 'jpg', type: 'image' }>} */
export async function picture(file) {
  let bitmap = null;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const { w, h } = fitSize(bitmap.width, bitmap.height, SOCIAL_LIMITS.picturePx);
    const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
    const g = canvas.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, w, h);
    g.drawImage(bitmap, 0, 0, w, h);
    const blob = await new Promise((ok) => { canvas.toBlob(ok, 'image/jpeg', 0.82); });
    if (!blob) throw new Error('no picture');
    return { blob, ext: 'jpg', type: 'image' };
  } catch (err) {
    throw new SocialError('picture', err);
  } finally {
    bitmap?.close?.();
  }
}

// ---- videos ----------------------------------------------------------------------------------------------------------

const VIDEO_TYPES = ['video/mp4;codecs=avc1.42E01E', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];

/** The kind of video this browser can write from a canvas, or null. */
export function videoType(Rec = globalThis.MediaRecorder, proto = globalThis.HTMLCanvasElement?.prototype) {
  if (typeof Rec !== 'function' || typeof proto?.captureStream !== 'function') return null;
  return VIDEO_TYPES.find((x) => Rec.isTypeSupported?.(x)) ?? null;
}

const event = (el, name, ms) => new Promise((ok, no) => {
  const end = () => { clearTimeout(timer); el.removeEventListener(name, yes); el.removeEventListener('error', bad); };
  const yes = () => { end(); ok(); };
  const bad = () => { end(); no(new Error(`video: ${name}`)); };
  const timer = setTimeout(bad, ms);
  el.addEventListener(name, yes);
  el.addEventListener('error', bad);
});

/**
 * The first 15 seconds, without sound. Drawing it anew takes as long as it plays; `onPart` tells how far it is.
 * @param {Blob} file @param {{ onPart?: (part: number) => void, signal?: AbortSignal }} [opts]
 * @returns {Promise<{ blob: Blob, ext: 'mp4'|'webm', type: 'video', cut: boolean }>} cut: it was longer
 */
export async function video(file, { onPart = () => {}, signal = null } = {}) {
  const url = URL.createObjectURL(file);
  const el = Object.assign(document.createElement('video'), { muted: true, playsInline: true, preload: 'auto', src: url });
  try {
    if (el.readyState < 2) await event(el, 'loadeddata', 15_000);
    const long = Number.isFinite(el.duration) ? el.duration : SOCIAL_LIMITS.videoSec;
    const sec = Math.min(long, SOCIAL_LIMITS.videoSec);
    const cut = long > SOCIAL_LIMITS.videoSec + 0.5;
    const type = videoType();
    if (type) return { ...(await redraw(el, sec, type, onPart, signal)), cut };
    if (cut) throw new SocialError('long-video');
    return { blob: await cleanMp4(file), ext: 'mp4', type: 'video', cut };
  } catch (err) {
    if (err instanceof SocialError || err?.name === 'AbortError') throw err;
    throw new SocialError('video', err);
  } finally {
    el.removeAttribute('src');
    el.load();
    URL.revokeObjectURL(url);
  }
}

async function redraw(el, sec, type, onPart, signal) {
  const { w, h } = fitSize(el.videoWidth, el.videoHeight, SOCIAL_LIMITS.videoPx, 2);
  if (!(w > 2)) throw new Error('no video track');
  const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
  const g = canvas.getContext('2d');
  g.drawImage(el, 0, 0, w, h);
  const stream = canvas.captureStream(30);
  // 15 s at 2.4 Mbit/s are 4.5 MB: well under the 8 MB a file may have
  const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 2_400_000 });
  const parts = [];
  rec.ondataavailable = (e) => { if (e.data?.size) parts.push(e.data); };
  const stopped = new Promise((ok) => { rec.onstop = ok; });
  let raf = 0;
  try {
    rec.start(500);
    await el.play();
    await new Promise((ok, no) => {
      const late = setTimeout(ok, (sec + 8) * 1000);   // a video that stalls ends with what there is
      const done = (fn, v) => { clearTimeout(late); fn(v); };
      const draw = () => {
        if (signal?.aborted) return done(no, new DOMException('stopped', 'AbortError'));
        g.drawImage(el, 0, 0, w, h);
        onPart(Math.min(1, el.currentTime / sec));
        if (el.ended || el.currentTime >= sec) return done(ok);
        raf = requestAnimationFrame(draw);
        return undefined;
      };
      draw();
    });
  } finally {
    cancelAnimationFrame(raf);
    el.pause();
    if (rec.state !== 'inactive') rec.stop();
    await stopped;
    for (const tr of stream.getTracks()) tr.stop();
  }
  const ext = type.startsWith('video/mp4') ? 'mp4' : 'webm';
  const blob = new Blob(parts, { type: `video/${ext}` });
  if (!blob.size || blob.size > SOCIAL_LIMITS.fileBytes) throw new SocialError(blob.size ? 'big' : 'video');
  return { blob, ext, type: 'video' };
}

/**
 * An MP4 or MOV with its notes wiped out, for a browser that cannot draw a video anew: every 'udta' and 'meta' box of the
 * film's description (where phones write the place and the model) becomes an empty 'free' box of the same length, and the
 * times in its headers go to zero, so the rest of the file stays where it is.
 * @param {Blob} file @returns {Promise<Blob>}
 */
export async function cleanMp4(file) {
  if (file.size > SOCIAL_LIMITS.fileBytes) throw new SocialError('big');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const view = new DataView(bytes.buffer);
  const name = (at) => String.fromCharCode(...bytes.subarray(at, at + 4));
  if (bytes.length < 16 || name(4) !== 'ftyp') throw new SocialError('video');
  const FREE = [0x66, 0x72, 0x65, 0x65];
  const walk = (from, to) => {
    for (let at = from; at + 8 <= to;) {
      let size = view.getUint32(at);
      const kind = name(at + 4);
      let head = 8;
      if (size === 1) { size = Number(view.getBigUint64(at + 8)); head = 16; }
      if (size === 0) size = to - at;
      if (size < head || at + size > to) return;
      if (kind === 'udta' || kind === 'meta' || kind === 'uuid') {
        bytes.set(FREE, at + 4);
        bytes.fill(0, at + head, at + size);
      } else if (kind === 'moov' || kind === 'trak' || kind === 'mdia') {
        walk(at + head, at + size);
      } else if (kind === 'mvhd' || kind === 'tkhd' || kind === 'mdhd') {
        bytes.fill(0, at + head + 4, at + head + 4 + (bytes[at + head] === 1 ? 16 : 8));
      }
      at += size;
    }
  };
  walk(0, bytes.length);
  return new Blob([bytes], { type: 'video/mp4' });
}

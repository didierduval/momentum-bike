// One picture of a filmed exercise for the rider's AI (4.4, ARCHITECTURE §10 D67): up to three moments of one rep side by
// side, the body with a little room around it and a grey disc over the face. It is made while the video is at hand, and
// only when the rider's own AI key is set up; it stays in memory, is shown before anything is sent (js/ui/film-ai.js) and
// is never stored. The disc is larger than a head and lies where the tracker found the face, so the rider looks first.
// When somebody else was seen in the film there is no such picture: that face would show. The tracker does not see somebody
// more than about twice as far away, so the sheet asks to look for that as well.

import { median, pixelsPerMetre, POINTS } from './track.js';

/** side, high: the picture at most, px; gap: between two moments; room: around the body, metres (a dumbbell in the hand);
 * head: the disc's radius, metres (a head's is 0.12); cover: its colour. */
export const STRIP = Object.freeze({ side: 1200, high: 640, gap: 8, room: 0.35, head: 0.18, cover: '#6b7280', quality: 0.85 });

/** The points 0–10 are the face's: nose, eyes, ears, mouth. */
const FACE = 11;

/** The pictures with a body, and which of them is nearest to a time. */
function nearestSeen(film, ms) {
  const seen = film.frames.filter((f) => f.points?.length === POINTS && f.world?.length === POINTS);
  let i = 0;
  for (let k = 1; k < seen.length; k += 1) if (Math.abs(seen[k].t - ms) < Math.abs(seen[i].t - ms)) i = k;
  return { seen, i };
}

/**
 * The disc that covers the face at one moment, in pixels of the film's pictures.
 * @param {{ width: number, height: number, frames: object[] }} film js/film/camera.js filmPoints()
 * @param {number} ms @returns {{ x: number, y: number, r: number }}
 */
export function faceDisc(film, ms) {
  const { width: W, height: H } = film;
  const { seen, i } = nearestSeen(film, ms);
  // the middle one of its points: one that was found in the wrong place does not move the disc
  const centre = (f) => [median(f.points.slice(0, FACE).map((p) => p.x)) * W, median(f.points.slice(0, FACE).map((p) => p.y)) * H];
  const away = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const c = centre(seen[i]);
  const widest = Math.max(...seen[i].points.slice(0, FACE).map((p) => away([p.x * W, p.y * H], c)));
  // the video may stop a picture earlier or later: what the head moves in that time is covered too
  const moved = Math.max(0, ...[seen[i - 1], seen[i + 1]].filter((f) => f && Math.abs(f.t - seen[i].t) < 300).map((f) => away(centre(f), c)));
  const metre = pixelsPerMetre(seen[i], W, H);
  return { x: c[0], y: c[1], r: Math.max(metre > 0 ? STRIP.head * metre : 0.1 * H, 1.7 * widest) + moved };
}

/**
 * The part of the picture that is shown: the body at all the moments, with some room, and nothing more of the place.
 * @param {{ width: number, height: number, frames: object[] }} film @param {number[]} at ms
 * @returns {{ x: number, y: number, w: number, h: number }} pixels of the film's pictures
 */
export function bodyBox(film, at) {
  const { width: W, height: H } = film;
  const xs = [];
  const ys = [];
  const metres = [];
  for (const ms of at) {
    const { seen, i } = nearestSeen(film, ms);
    for (const p of seen[i].points) {
      if ((p.v ?? 1) < 0.3) continue;
      xs.push(p.x * W);
      ys.push(p.y * H);
    }
    metres.push(pixelsPerMetre(seen[i], W, H));
    const disc = faceDisc(film, ms);
    xs.push(disc.x - disc.r, disc.x + disc.r);
    ys.push(disc.y - disc.r, disc.y + disc.r);
  }
  const room = STRIP.room * (Math.max(...metres.filter(Number.isFinite), 0) || H / 4);
  const x = Math.max(0, Math.min(...xs) - room);
  const y = Math.max(0, Math.min(...ys) - room);
  return { x, y, w: Math.min(W, Math.max(...xs) + room) - x, h: Math.min(H, Math.max(...ys) + room) - y };
}

/**
 * Whether nobody else was seen around these moments: only the face of the body that was followed is covered. One wrong find
 * somewhere else in the film is no person.
 * @param {{ frames: { t: number, others?: number }[] }} film @param {number[]} at ms
 */
export function isAlone(film, at) {
  const more = film.frames.filter((f) => f.others > 0);
  return more.length < 3 && !more.some((f) => at.some((ms) => Math.abs(f.t - ms) <= 500));
}

/**
 * @param {{ at: (ms: number) => Promise<CanvasImageSource & { width: number, videoWidth?: number }> }} pictures the video's, by
 *   their time (js/film/camera.js videoPictures())
 * @param {{ width: number, height: number, frames: object[] }} film @param {number[]} at js/film/index.js understand()
 * @returns {Promise<Blob>} a JPEG
 */
export async function stillStrip(pictures, film, at) {
  if (!isAlone(film, at)) throw new Error('film: somebody else is in it');
  const box = bodyBox(film, at);
  const n = at.length;
  const scale = Math.min((STRIP.side - STRIP.gap * (n - 1)) / n / box.w, STRIP.high / box.h);
  const w = Math.max(2, Math.round(box.w * scale));
  const high = Math.max(2, Math.round(box.h * scale));
  const canvas = Object.assign(document.createElement('canvas'), { width: n * w + (n - 1) * STRIP.gap, height: high });
  const g = canvas.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, canvas.width, high);
  for (let i = 0; i < n; i += 1) {
    const picture = await pictures.at(at[i]);
    const k = (picture.videoWidth || picture.width) / film.width;   // the video is larger than what the tracker looked at
    const disc = faceDisc(film, at[i]);
    const x = i * (w + STRIP.gap);
    g.save();
    g.beginPath();
    g.rect(x, 0, w, high);
    g.clip();
    g.drawImage(picture, box.x * k, box.y * k, box.w * k, box.h * k, x, 0, w, high);
    g.fillStyle = STRIP.cover;
    g.beginPath();
    g.arc(x + (disc.x - box.x) * scale, (disc.y - box.y) * scale, disc.r * scale, 0, 2 * Math.PI);
    g.fill();
    g.restore();
  }
  const blob = await new Promise((resolve) => { canvas.toBlob(resolve, 'image/jpeg', STRIP.quality); });
  if (!blob) throw new Error('film: no picture');
  return blob;
}

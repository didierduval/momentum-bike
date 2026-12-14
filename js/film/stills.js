// Pictures of a filmed exercise for the rider's AI (4.4, ARCHITECTURE §10 D67): up to nine moments of one rep, the body with
// a little room around it and a grey disc over the face. The rider chooses which of them go (4.5, js/ui/film-ai.js), and
// those are sent as one picture. Each is the very picture the tracker looked at while the video was read (js/film/camera.js
// KEEP), so the disc lies where the face is in that one. They are made only when the rider's own AI key is set up, stay in
// memory and are never stored. The disc is larger than a head; the rider looks first all the same.
// When somebody else was seen in the film there are none: that face would show. The tracker does not see somebody more than
// about twice as far away, so the sheet asks to look for that as well.

import { median, pixelsPerMetre, POINTS } from './track.js';

/** side: the width of the picture that is sent, px; high: of one moment in it, at most; gap: between two; wide: a body lying
 * down, wider than high by so much, has two in a row, others three; room: around the body, metres (a dumbbell in the hand);
 * head: the disc's radius, metres (a head's is 0.12); cover: its colour. */
export const STRIP = Object.freeze({ side: 1200, high: 640, gap: 8, wide: 1.1, room: 0.35, head: 0.18, cover: '#6b7280', quality: 0.85 });

/** most: pictures to choose from; apart: ms from one to the next at least. A pose that is held looks the same all the time.
 * edge: a picture so many ms before the rep or after it still shows its first pose, or its last. */
export const CHOICE = Object.freeze({ rep: Object.freeze({ most: 9, apart: 90 }), held: Object.freeze({ most: 3, apart: 1000 }), edge: 80 });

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
  // in a quick movement the tracker sees the head a little early or late: what it moves from picture to picture is covered too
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
 * The pictures the rider can choose from, in the film's order: the ones that show the movement best, then always the one
 * farthest from those that are there already.
 * @param {{ frames: object[] }} film its kept pictures are the frames with `still`
 * @param {{ at: number[], span: [number, number], held: boolean }} found js/film/index.js understand()
 * @returns {{ frame: object, on: boolean }[]} on: one of the best, chosen from the start
 */
export function choiceOf(film, { at, span, held }) {
  const kept = film.frames.filter((f) => f.still && f.t >= span[0] - CHOICE.edge && f.t <= span[1] + CHOICE.edge && isAlone(film, [f.t]));
  if (!kept.length) return [];
  const { most, apart } = held ? CHOICE.held : CHOICE.rep;
  const best = new Set(at.map((ms) => kept.reduce((a, b) => (Math.abs(b.t - ms) < Math.abs(a.t - ms) ? b : a))));
  const picked = [...best];
  const away = (f) => Math.min(...picked.map((p) => Math.abs(p.t - f.t)));
  while (picked.length < most) {
    const next = kept.reduce((a, b) => (away(b) > away(a) ? b : a));
    if (away(next) < apart) break;
    picked.push(next);
  }
  return picked.sort((a, b) => a.t - b.t).map((frame) => ({ frame, on: best.has(frame) }));
}

/**
 * Those pictures, cut to the body and with the face covered.
 * @param {{ width: number, height: number, frames: object[] }} film @param {object} found js/film/index.js understand()
 * @returns {Promise<{ cells: { canvas: HTMLCanvasElement, on: boolean }[], across: number, note: string }|null>} on: goes to the
 *   AI, the rider's choice; across: how many in a row; note: what the rider adds in words (both js/ui/film-ai.js); null: none
 */
export async function stillsOf(film, found) {
  const choice = choiceOf(film, found);
  if (!choice.length) return null;
  const box = bodyBox(film, choice.map((c) => c.frame.t));   // the same for all: what moves in them is the body
  const across = box.w > STRIP.wide * box.h ? 2 : 3;
  const scale = Math.min((STRIP.side - STRIP.gap * (across - 1)) / across / box.w, STRIP.high / box.h);
  const [width, height] = [box.w, box.h].map((v) => Math.max(2, Math.round(v * scale)));
  const cells = [];
  for (const { frame, on } of choice) {
    const picture = await frame.still();
    const k = picture.width / film.width;   // it is larger than what the tracker looked at
    const disc = faceDisc(film, frame.t);
    const canvas = Object.assign(document.createElement('canvas'), { width, height });
    const g = canvas.getContext('2d', { willReadFrequently: true });   // not on the graphics chip, where it can be lost
    g.drawImage(picture, box.x * k, box.y * k, box.w * k, box.h * k, 0, 0, width, height);
    picture.close?.();
    g.fillStyle = STRIP.cover;
    g.beginPath();
    g.arc((disc.x - box.x) * scale, (disc.y - box.y) * scale, disc.r * scale, 0, 2 * Math.PI);
    g.fill();
    cells.push({ canvas, on });
  }
  return { cells, across, note: '' };
}

/**
 * The chosen ones as one picture: side by side, row by row.
 * @param {{ cells: { canvas: HTMLCanvasElement, on: boolean }[], across: number }} stills stillsOf() @returns {Promise<Blob>} a JPEG
 */
export async function stripOf({ cells, across }) {
  const on = cells.filter((c) => c.on).map((c) => c.canvas);
  const [w, high] = [on[0].width + STRIP.gap, on[0].height + STRIP.gap];
  const canvas = Object.assign(document.createElement('canvas'),
    { width: Math.min(on.length, across) * w - STRIP.gap, height: Math.ceil(on.length / across) * high - STRIP.gap });
  const g = canvas.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, canvas.width, canvas.height);
  on.forEach((cell, i) => g.drawImage(cell, (i % across) * w, Math.floor(i / across) * high));
  const blob = await new Promise((resolve) => { canvas.toBlob(resolve, 'image/jpeg', STRIP.quality); });
  if (!blob) throw new Error('film: no picture');
  return blob;
}

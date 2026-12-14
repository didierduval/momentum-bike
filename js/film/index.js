// "Film it" (4.4, ARCHITECTURE §10 D67): from the points a pose model found in a film to the rider's own exercise. One call,
// understand(film): clean the points, find the reps or the held pose, lay the reps over one another, turn the body side on
// or front on, fit the figure to it, keep its few poses, measure the tempo, see whether one side works, and find the
// catalogue exercise it looks like. Everything happens on the device and nothing in here knows what is right or safe: it
// copies a movement. Pure maths: no DOM, no camera, no model (js/film/camera.js and js/film/tracker.js bring the points).

import { checkMove } from '../core/moves.js';
import { figureOfMove, focusFor, moveFigure } from '../figure/move.js';
import { figureById } from '../figure/poses.js';
import { keyPhases } from '../figure/rig.js';
import { exerciseById } from '../core/exercises.js';
import { at3, cleanTrack, median, POINTS } from './track.js';
import { cleanRep, findReps, heldPose } from './reps.js';
import { armsOf, bodyFrames, overOf, viewOf } from './body.js';
import { fewPoses, fitBody } from './build.js';
import { elbowOf, MATCH, nearest, sidesOf } from './match.js';

/** Why a film gives no exercise; each has its own words on the page (copy keys film.no.<why>). */
export const WHY = Object.freeze(['nobody', 'two', 'dark', 'short', 'feet', 'head', 'far', 'norep', 'figure']);

/** inside: the share of the pictures feet and head must be in; far: a body smaller than this share of the picture's height
 * says too little; holdSec: a rep that waits this long at its far end is a held pose; quickMs: faster ones go by time;
 * lift: the most a body is put higher so that no hand dips into the floor (units); straight, bent: an exercise whose elbows
 * bend less, or more, than this has straight arms, or bent ones (degrees). */
export const FILM = Object.freeze({ inside: 0.7, far: 0.28, dark: 0.16, holdSec: 8, quickMs: 1200, apart: 17.5, later: 15, lift: 3,
  straight: 20, bent: 40 });

const no = (why) => ({ ok: false, why });

/**
 * What a film shows.
 * @param {object} film js/film/track.js cleanTrack()
 * @param {{ drawn?: Record<string, 'L'|'R'> }} [o] drawn: the side the catalogue's each-side figures work (strength-live.js
 *   DRAWN_SIDES; not listed: the right one)
 * @returns {{ ok: true, move: object, held: boolean, mode: 'reps'|'time', tempo: { down: number, up: number, hold: number },
 *   perSide: boolean, reps: number, close: boolean, like: { id: string, d: number, swap: boolean }[], at: number[],
 *   span: [number, number] }|{ ok: false, why: string }}
 *   move: the checked movement (js/core/moves.js); reps: how many the film shows (0: a hold); like: the nearest three of
 *   the catalogue; close: whether the first one really looks like it; at: the film's times, ms, that show it best: the
 *   start, half way and the far end of one rep, three parts of a movement that has several, or the middle of a hold; span:
 *   from when to when that rep, or the still part of that hold, goes (both for js/film/stills.js)
 */
export function understand(film, { drawn = {} } = {}) {
  const track = cleanTrack(film);
  if (!track.ok) return no(track.why);
  const found = findReps(track);
  const [from, to] = found.kind === 'reps' ? [found.reps[0][0], found.reps[found.reps.length - 1][1]]
    : found.kind === 'hold' ? [found.from, found.to] : [0, track.n - 1];
  const inside = (bit) => {
    let n = 0;
    for (let f = from; f <= to; f += 1) if (track.inside[f] & bit) n += 1;
    return n / (to - from + 1);
  };
  if (inside(1) < FILM.inside) return no('feet');
  if (inside(2) < FILM.inside) return no('head');
  if (found.kind === 'none') {
    if (track.tall < FILM.far) return no('far');
    return no(median((film.frames ?? []).map((f) => f.light ?? 0.5)) < FILM.dark ? 'dark' : 'norep');
  }

  let held = found.kind === 'hold';
  let rep = held ? { R: heldPose(track, found.from, found.to), K: 0, ms: 3000 } : cleanRep(track, found.reps);
  let pace = null;
  let parts = [0.5];   // of one rep or of the hold: what shows it best
  let all = held ? [0.25, 0.75] : [0, 1];   // and the part of it there are pictures of: a hold's without its ends
  if (!held) {
    if (found.turns) {
      rep = fromFarEnd(rep);
      parts = [0, 0.25, 0.5].map((p) => (rep.from + p) % 1);
    } else {
      const apart = apartOf(found.reps, track);
      pace = paceOf(rep, apart);
      // several parts: it leaves the start pose slowly and comes back slowly, so half of what lies between two reps is movement
      if (!pace) rep.ms = (rep.ms + Math.max(rep.ms, Math.min(apart * 1000, 1.25 * rep.ms))) / 2;
      const end = pace ? (pace.end[0] + pace.end[1]) / 2 / rep.K : 0;
      parts = pace ? [0, pace.half / rep.K, end] : momentsOf(rep);
      if (pace?.hold >= FILM.holdSec) {
        all = pace.end.map((k) => k / rep.K);
        rep = { R: middleOf(rep.R, ...pace.end), K: 0, ms: 3000 };
        held = true;
        parts = [end];
      }
    }
  }
  const [a, b] = found.kind === 'reps' ? found.reps[(found.reps.length - 1) >> 1] : [from, to];
  const when = (p) => Math.round(track.t0 + ((a + p * (b - a)) * 1000) / track.fps);
  const v = viewOf(rep.R, rep.K);
  const frames = bodyFrames(rep.R, rep.K, v, sureOf(track, from, to));
  const like = nearest(frames, { view: v.view, held });
  const close = like[0].d <= MATCH.close;
  const first = exerciseById(like[0].id);

  // one side: the body does not do the same with both, now or half a loop later
  const sides = sidesOf(frames, v.view);
  const both = found.turns === true || (sides.now > FILM.apart && sides.later < FILM.later);
  const perSide = !both && (close ? first.perSide : sides.now > FILM.apart);
  const side = perSide ? sideOf(frames, like[0], close, drawn) : null;

  const cross = v.view === 'front' && !held && !found.turns && !perSide ? overOf(track, found, rep, frames) : null;
  const elbow = elbowOf(like[0].id);
  const fit = fitBody(held ? frames : frames.slice(0, rep.K), { view: v.view, trunkLen: trunkOf(track), arms: armsOf(rep.R, rep.K, v, track.away),
    likely: like[0].d <= MATCH.kin && elbow < FILM.straight ? 'straight' : close && elbow > FILM.bent ? 'bent' : null, cross });
  const { move: raw } = fewPoses(fit, { ms: rep.ms, ...(found.turns ? { rest: 0 } : {}) });
  const focus = close ? focusLike(first, like[0].swap) : focusFor(first.area, side);
  // a hand that dips into the floor on its way from one pose to the next: the body goes up a little, or the hand is no
  // longer laid flat, rather than no figure
  let move = null;
  for (const form of [raw, loose(raw)]) {
    for (let up = 0; up <= FILM.lift && !figureOfMove(move); up += 1) move = checkMove({ ...lifted(form, up), fo: focus, ...(side ? { sd: side } : {}) });
  }
  if (!figureOfMove(move)) return no('figure');
  const tempo = held ? { down: 0, up: 0, hold: 3 } : tempoOf(move, pace, rep.ms, found.turns === true);
  const loop = (tempo.down + tempo.up + tempo.hold) * 1000;
  const mode = held ? 'time' : close ? first.mode : loop <= FILM.quickMs ? 'time' : 'reps';
  return { ok: true, move, held, mode, tempo, perSide, reps: held ? 0 : found.reps.length, close, like, at: parts.map(when), span: all.map(when) };
}

/** How well each point was seen over a part of the film. */
function sureOf(track, from, to) {
  return Array.from({ length: POINTS }, (_, i) => median(Array.from({ length: to - from + 1 }, (__, k) => track.V[(from + k) * POINTS + i])));
}

/** A movement with the body (or the point it is held by) and its hands a little higher. */
function lifted(raw, by) {
  const up = (v) => (Array.isArray(v) ? v.map(up) : v + by);
  return by ? { ...raw, c: Object.fromEntries(Object.entries(raw.c).map(([k, v]) => [k, /^(y|py|ay[NF])$/.test(k) ? up(v) : v])) } : raw;
}

/** A movement whose hands go on from the forearms: none lies flat. */
function loose(raw) {
  const { h, ...move } = raw;
  const { haN, haF, ...c } = raw.c;
  return { ...move, c };
}

/** The length of the trunk seen straight: what it is in most of the film (a bent or turned one looks shorter). */
function trunkOf(track) {
  const all = [];
  for (let f = 0; f < track.n; f += 4) {
    const d = [0, 1].map((k) => (track.P[at3(f, 11, k)] + track.P[at3(f, 12, k)] - track.P[at3(f, 23, k)] - track.P[at3(f, 24, k)]) / 2);
    all.push(Math.hypot(d[0], d[1]));
  }
  all.sort((a, b) => a - b);
  return Math.min(33, all[Math.floor((all.length - 1) * 0.8)]);
}

/** How far the body is from its pose at one phase, the start, in every phase (units, over the points that tell a pose). */
function awayOf({ R, K }, o = 0) {
  const parts = [7, 8, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];
  return Array.from({ length: K + 1 }, (_, k) => Math.sqrt(parts.reduce((s, i) => s
    + (R[at3(k, i, 0)] - R[at3(o, i, 0)]) ** 2 + (R[at3(k, i, 1)] - R[at3(o, i, 1)]) ** 2 + 0.25 * (R[at3(k, i, 2)] - R[at3(o, i, 2)]) ** 2, 0)));
}

/** Three moments that tell a movement of several parts: the start, the pose farthest from it, and the one farthest from both. */
function momentsOf(rep) {
  const largest = (d) => d.indexOf(Math.max(...d));
  const a = awayOf(rep);
  const one = largest(a);
  const two = largest(awayOf(rep, one).map((v, k) => Math.min(v, a[k])));
  return [0, Math.min(one, two), Math.max(one, two)].map((k) => k / rep.K);
}

/** The limbs by their ends (the middle of two points is written as a pair) and how much each counts: its length. */
const LIMBS = Object.freeze([[[23, 24], [11, 12], 33], [23, 25, 24], [24, 26, 24], [25, 27, 24], [26, 28, 24], [11, 13, 17], [12, 14, 17],
  [13, 15, 15], [14, 16, 15]]);

/** How far the limbs have turned from their pose at one phase, the start, in every phase. Joints turn evenly where points
 * do not: a knee that begins to bend hardly lowers the hip yet. */
function turnOf({ R, K }, o = 0) {
  const at = (k, p, d) => (Array.isArray(p) ? (R[at3(k, p[0], d)] + R[at3(k, p[1], d)]) / 2 : R[at3(k, p, d)]);
  const way = (k, [a, b]) => {
    const v = [0, 1, 2].map((d) => (at(k, b, d) - at(k, a, d)) * (d === 2 ? 0.5 : 1));   // the depth is a guess
    const n = Math.hypot(...v) || 1;
    return v.map((x) => x / n);
  };
  const start = LIMBS.map((l) => way(o, l));
  return Array.from({ length: K + 1 }, (_, k) => Math.sqrt(LIMBS.reduce((s, l, i) => {
    const v = way(k, l);
    return s + (l[2] * Math.acos(Math.max(-1, Math.min(1, v[0] * start[i][0] + v[1] * start[i][1] + v[2] * start[i][2])))) ** 2;
  }, 0)));
}

/** The seconds from the start of a rep to the next one's. */
const apartOf = (reps, track) => (reps.length < 2 ? 0
  : median(reps.slice(1).map((r, i) => r[0] - reps[i][0])) / track.fps);

/** From a fifth to four fifths of the way is this share of one that sets off and arrives softly; and the app's figures
 * rest a little at both ends, so of the seconds a pace gives a way they move about five sixths. */
const WAY = 2.35;
const REST = 1.2;
/** A shorter wait at the far end, seconds, is the turn itself: the tracker stops a moment before the body does. */
const TURN = 0.75;
/** Reps that follow each other in less than this, seconds, are a quick movement without a rest to speak of. */
const QUICK = 2;
/** Limbs that turn less than this (units: the angle times the length) say too little: then the points' way counts. */
const LITTLE = 12;
/** A pose this far from the one at the far end is another one (a share of the whole way, and at least so many units: a
 * small movement in a shaky film trembles that much), and once so much of the time out there goes by in other ones, the
 * movement has several parts. */
const OTHER = 0.5;
const APART = 30;
const PARTLY = 0.3;

/**
 * The pace of a clean rep, seconds: out to the far end, the wait there, and back. A movement sets off and arrives
 * slowly, so its ends are hard to see: the time from a fifth to four fifths of the way says how long it takes.
 * @param {{ R: Float64Array, K: number, ms: number }} rep @param {number} apart seconds from one rep to the next
 * @returns {{ out: number, hold: number, back: number, half: number, end: [number, number] }|null} half: the phase half way
 *   there; end: the phases at the far end. null: a movement of several parts (a burpee: down, out, in, up) has no one far
 *   end; it keeps the time its poses have in the loop
 */
function paceOf(rep, apart) {
  let far = turnOf;
  if (Math.max(...far(rep)) < LITTLE) far = awayOf;   // hardly any limb turns: the back does the work
  const d = far(rep);
  const top = Math.max(...d);
  const up = (q) => { const k = d.findIndex((v) => v >= q * top); return k < 1 ? 0 : k - (d[k] - q * top) / Math.max(1e-6, d[k] - d[k - 1]); };
  const down = (q) => { let k = rep.K; while (k > 0 && d[k] < q * top) k -= 1; return k >= rep.K ? rep.K : k + (d[k] - q * top) / Math.max(1e-6, d[k] - d[k + 1]); };
  const there = far(rep, d.indexOf(top)).slice(Math.ceil(up(0.8)), Math.floor(down(0.8)) + 1);
  if (there.filter((v) => v > Math.max(OTHER * top, APART)).length > PARTLY * there.length) return null;
  const sec = rep.ms / 1000 / rep.K;
  let out = WAY * (up(0.8) - up(0.2)) * sec;
  let back = WAY * (down(0.2) - down(0.8)) * sec;
  let hold = (down(0.5) - up(0.5)) * sec - (out + back) / 2;
  if (hold < TURN) hold = 0;
  out *= REST;
  back *= REST;
  const all = out + back + hold;
  const most = Math.max(rep.ms / 1000, Math.min(apart, 1.25 * (rep.ms / 1000)));
  // a quick movement: one rep follows the other, so they last as long as they are apart
  if (all > most || (most < QUICK && all > 0)) [out, back, hold] = [out, back, hold].map((v) => (v * most) / all);
  return { out, hold, back, half: up(0.5), end: [Math.ceil(up(0.93)), Math.floor(down(0.93))] };
}

/** Seconds as somebody would say them: halves, tenths for what is quicker than a second. */
const tidy = (s) => (s < 0.95 ? Math.max(0.3, Math.round(s * 10) / 10) : Math.min(10, Math.round(s * 2) / 2));

/** The pace as a tempo: which way is down and which is up, the figure says; without a pace its own far end divides the loop.
 * @param {object} move @param {ReturnType<typeof paceOf>} pace @param {number} ms the loop @param {boolean} turns right and left in turn */
function tempoOf(move, pace, ms, turns) {
  const fig = moveFigure(figureOfMove(move));
  const ph = keyPhases(fig);
  const out = (ph.e0 - ph.s1) * (fig.reps ?? 1);   // the share of a rep
  let [a, b, hold] = pace ? [pace.out, pace.back, pace.hold] : [out * (ms / 1000), (1 - out) * (ms / 1000), 0];
  if (turns && Math.abs(a - b) < 0.35 * (a + b)) a = b = (a + b) / 2;   // the same for each side
  [a, b] = [tidy(a), tidy(b)];
  hold = hold ? Math.round(hold * 2) / 2 : 0;
  return ph.first === 'up' ? { down: b, up: a, hold } : { down: a, up: b, hold };
}

/** The middle of every point over some phases, as one pose. */
function middleOf(R, from, to) {
  const out = new Float64Array(POINTS * 3);
  for (let i = 0; i < POINTS * 3; i += 1) {
    const all = [];
    for (let k = from; k <= Math.max(from, to); k += 1) all.push(R[k * POINTS * 3 + i]);
    out[i] = median(all);
  }
  return out;
}

/** Right and left in turn: the loop starts at the far end of one side, so the other side's is its other end. */
function fromFarEnd(rep) {
  const { R, K } = rep;
  const d = awayOf(rep);
  const quarter = Math.round(K / 4);
  let mid = quarter;
  for (let k = quarter; k <= K - quarter; k += 1) if (d[k] < d[mid]) mid = k;
  let top = 0;
  for (let k = 0; k <= mid; k += 1) if (d[k] > d[top]) top = k;
  const size = POINTS * 3;
  const out = new Float64Array(R.length);
  for (let k = 0; k <= K; k += 1) out.set(R.subarray(((k + top) % K) * size, (((k + top) % K) + 1) * size), k * size);
  return { ...rep, R: out, from: top / K };
}

/** Which of the figure's sides works, 'R' the near one: as the nearest exercise draws it, else the one that moves more. */
function sideOf(frames, like, close, drawn) {
  const swap = (s, on) => (on ? (s === 'R' ? 'L' : 'R') : s);
  if (close) return swap(drawn[exerciseById(like.id).fig] ?? 'R', like.swap);
  const way = (s) => ['elbow', 'wrist', 'knee', 'ankle'].reduce((sum, j) => sum + [0, 1, 2].reduce((q, d) => {
    const all = frames.map((f) => f[s][j][d] - f.hip[d]);
    return q + Math.max(...all) - Math.min(...all);
  }, 0), 0);
  return way('F') > way('N') * 1.15 ? 'L' : 'R';
}

/** The parts the nearest exercise's figure shows in colour, sides exchanged when the film did. */
function focusLike(x, swap) {
  const turn = { N: 'F', F: 'N' };
  return (figureById(x.fig)?.focus ?? []).map((s) => (swap && turn[s.slice(-1)] ? s.slice(0, -1) + turn[s.slice(-1)] : s));
}

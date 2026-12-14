// A filmed movement as data (4.4, ARCHITECTURE §10 D67). What "Film it" makes of a film is kept with the rider's own
// exercise as a few numbers, `move`: up to thirteen poses and when each is reached. This file says what such a movement
// may hold and checks one that comes from a link, a backup or the cloud: unknown fields go, every number has to be in its
// range. js/figure/move.js makes the figure of it (and draws the nearest catalogue figure when it cannot).
// A workout, a past session and a draft carry copies of an exercise from their own day; ownMoves() is told what the
// rider's library holds now, and asItIsNow() gives a copy the movement of today. Pure: no DOM, no figure, no clock.
//
// The format, flat so that it lives inside every stored copy of an exercise (strength.js keeps six levels):
//   { v: 1, view: 'side'|'front', d: ms a loop, t: [0, … < 1], c: { channel: number | number[] }, p?: pinned point,
//     h?: which hands are flat, fo?: [parts in colour], mat?: 1, sd?: 'R'|'L' the side it works, bx?: [x, y] a bench,
//     alt?: 1 (4.5) the arms take turns: the next rep is done with the left one's way for the right one and the other way round }
// A channel is one number (the same in every pose) or one number for each time in `t`. Lengths are the rig's units (a
// standing figure is 99 tall), angles are degrees.

/** What a movement may hold: floor and reach are for the figure (js/figure/move.js). */
export const MOVE_RULES = Object.freeze({ maxKeys: 13, minMs: 400, maxMs: 20000, floor: 2.5, reach: 8, chars: 3200 });

const ANGLE = Object.freeze([-400, 760]);
const PLACE = Object.freeze([-260, 260]);
const TILT = Object.freeze([-185, 185]);
/** The near and the far side of the figure. */
export const N_F = Object.freeze(['N', 'F']);

/** Every channel and its range, in the order they are written (the same movement is always the same text). x, y the hip;
 * tr, sp, nk, tw the trunk, its bend, the neck, the twist; px, py the pinned point; hr what the head rests on; then for
 * each side the angles of thigh, shin, foot, upper arm, forearm and hand, the places of an ankle (l) and a wrist (a) that
 * are held, and how far hip, knee, shoulder and elbow lean toward the viewer. */
export const CHANNELS = Object.freeze(Object.fromEntries([
  ['x', PLACE], ['y', PLACE], ['tr', ANGLE], ['sp', Object.freeze([-45, 75])], ['nk', Object.freeze([-60, 60])],
  ['tw', Object.freeze([-90, 90])], ['px', PLACE], ['py', PLACE], ['hr', Object.freeze([0, 40])],
  ...N_F.flatMap((s) => [...['th', 'sh', 'ft', 'ua', 'fa', 'ha'].map((k) => [k + s, ANGLE]),
    ...['lx', 'ly', 'ax', 'ay'].map((k) => [k + s, PLACE]), ...['t1', 't2', 'u1', 'u2'].map((k) => [k + s, TILT])]),
]));

const PINS = Object.freeze(['heelN', 'heelF', 'toeCN', 'toeCF', 'kneeN', 'kneeF', 'elbowN', 'elbowF', 'wristN', 'wristF',
  'chestLow', 'butt', 'pelvisC']);
const PARTS = Object.freeze(['thigh', 'shin', 'foot', 'uarm', 'farm', 'hand'].flatMap((s) => [s, `${s}N`, `${s}F`])
  .concat(['pelvis', 'chest', 'waist', 'neck', 'head']));
const HANDS = Object.freeze(['flat', 'flatN', 'flatF']);

const isObj = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const tenth = (v) => Math.round(v * 10) / 10 + 0;

const seen = new Map();   // what was checked, by its text: the movement, or null (own exercises are read over and over)

/**
 * A movement as it may be stored, or null when anything about it is not right.
 * @param {unknown} raw
 * @returns {object|null} frozen, and the same object for the same movement
 */
export function checkMove(raw) {
  if (!isObj(raw)) return null;
  let text;
  try { text = JSON.stringify(raw); } catch { return null; }
  if (typeof text !== 'string' || text.length > 4 * MOVE_RULES.chars) return null;
  if (!seen.has(text)) {
    if (seen.size >= 400) seen.delete(seen.keys().next().value);
    seen.set(text, frozen(checked(raw)));
  }
  return seen.get(text);
}

/** Plain data that nobody can change any more. */
function frozen(v) {
  if (v && typeof v === 'object') Object.values(Object.freeze(v)).forEach(frozen);
  return v;
}

function checked(raw) {
  if (raw.v !== 1 || (raw.view !== 'side' && raw.view !== 'front') || !isObj(raw.c) || !Array.isArray(raw.t)) return null;
  const n = raw.t.length;
  if (n < 1 || n > MOVE_RULES.maxKeys || raw.t[0] !== 0) return null;
  if (!raw.t.every((u, i) => isNum(u) && u >= 0 && u < 1 && (!i || u > raw.t[i - 1]))) return null;
  if (!isNum(raw.d) || raw.d < MOVE_RULES.minMs || raw.d > MOVE_RULES.maxMs) return null;
  const c = {};
  for (const [k, [lo, hi]] of Object.entries(CHANNELS)) {
    if (!Object.hasOwn(raw.c, k)) continue;
    const v = raw.c[k];
    const ok = (x) => isNum(x) && x >= lo && x <= hi;
    if (Array.isArray(v)) {
      if (v.length !== n || !v.every(ok)) return null;
      const list = v.map(tenth);
      c[k] = list.every((x) => x === list[0]) ? list[0] : list;
    } else if (ok(v)) c[k] = tenth(v);
    else return null;
  }
  for (const s of N_F) {   // a limb is held by its end or turned by its angles; both halves of either have to be there
    for (const [a, b] of [[`lx${s}`, `ly${s}`], [`ax${s}`, `ay${s}`], [`th${s}`, `sh${s}`], [`ua${s}`, `fa${s}`]]) {
      if (Object.hasOwn(c, a) !== Object.hasOwn(c, b)) return null;
    }
    if (!Object.hasOwn(c, `lx${s}`) && !Object.hasOwn(c, `th${s}`)) return null;
    if (!Object.hasOwn(c, `ax${s}`) && !Object.hasOwn(c, `ua${s}`)) return null;
  }
  if (!Object.hasOwn(c, 'tr')) return null;
  const pinned = PINS.includes(raw.p);
  if (pinned ? !(Object.hasOwn(c, 'px') && Object.hasOwn(c, 'py')) : !(Object.hasOwn(c, 'x') && Object.hasOwn(c, 'y'))) return null;
  if (!pinned) { delete c.px; delete c.py; }
  const move = { v: 1, view: raw.view, d: Math.round(raw.d), t: raw.t.map((u) => Math.round(u * 1000) / 1000), c,
    ...(pinned ? { p: raw.p } : {}), ...(HANDS.includes(raw.h) ? { h: raw.h } : {}) };
  if (!move.t.every((u, i) => u < 1 && (!i || u > move.t[i - 1]))) return null;
  const fo = Array.isArray(raw.fo) ? [...new Set(raw.fo.filter((s) => PARTS.includes(s)))].slice(0, 4) : [];
  if (fo.length) move.fo = fo;
  if (raw.mat === 1) move.mat = 1;
  if (raw.sd === 'L' || raw.sd === 'R') move.sd = raw.sd;
  if (raw.alt === 1 && raw.view === 'front' && n > 1 && N_F.every((s) => Object.hasOwn(c, `ua${s}`))) move.alt = 1;
  if (Array.isArray(raw.bx) && raw.bx.length === 2 && isNum(raw.bx[0]) && Math.abs(raw.bx[0]) <= 200 && isNum(raw.bx[1])
    && raw.bx[1] >= 8 && raw.bx[1] <= 60) move.bx = raw.bx.map(tenth);
  return JSON.stringify(move).length > MOVE_RULES.chars ? null : move;
}

// ---- the exercise and its copies ---------------------------------------------------------------------------------------

let now = new Map();   // an own exercise's id → what the library has of it now: { fig, move, tempo }

/**
 * Tell what the rider's own exercises are now (js/app.js, every time the library is read or written): a workout, a past
 * session or a draft carries a copy from its own day, and it has to show the movement of today. Only exercises that were
 * filmed count, also those whose film was taken away again (`move: null`).
 * @param {unknown} exercises kv 'library'.exercises
 */
export function ownMoves(exercises) {
  now = new Map((Array.isArray(exercises) ? exercises : [])
    .filter((x) => isObj(x) && typeof x.id === 'string' && (x.move === null || checkMove(x.move)))
    .map((x) => [x.id, { fig: typeof x.fig === 'string' ? x.fig : null, move: checkMove(x.move), tempo: isObj(x.tempo) ? x.tempo : null }]));
}

/**
 * An exercise with the movement it has now: a copy of one of the rider's own as the library has it, anything else as it
 * is. @template {object|null|undefined} T @param {T} x a catalogue or own exercise @returns {T}
 */
export const asItIsNow = (x) => (now.has(x?.id) ? { ...x, ...now.get(x.id) } : x);

/**
 * The seconds of a rep as an exercise is done: the catalogue's, or what the film showed (and the rider set).
 * @param {{ id?: string, tempo?: object }|null|undefined} x @returns {{ down: number, up: number, hold: number }|null}
 */
export function paceOf(x) {
  const { tempo } = asItIsNow(x) ?? {};
  return isObj(tempo) ? tempo : null;
}

/**
 * An own exercise that comes back from another device: a version before 4.4 drops the movement and the pace when the
 * rider saves the exercise there, and everything else it says counts. So where the row says nothing of a movement, this
 * device keeps the one it has; a row that says `null` means it: the film was taken away.
 * @param {object} next the exercise as it arrives @param {object|null|undefined} mine the one this device has
 * @returns {object} `next`, or a copy of it with the movement and the pace
 */
export function keepFilmed(next, mine) {
  if (!isObj(next) || !isObj(mine) || Object.hasOwn(next, 'move') || !Object.hasOwn(mine, 'move')) return next;
  return { ...next, ...(mine.tempo && !next.tempo ? { tempo: mine.tempo } : {}), move: mine.move };
}

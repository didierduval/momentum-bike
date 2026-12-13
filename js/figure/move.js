// A filmed movement as a figure (4.4, ARCHITECTURE §10 D67). What "Film it" makes of a film is kept with the rider's own
// exercise as a few numbers, `move`: up to thirteen poses and when each is reached. This file says what such a movement may
// hold, checks one that comes from a link, a backup or the cloud (strictly: every number in its range, the figure must
// really be drawable), turns it into a figure of the rig, and gives it an id made from its own numbers. Film an exercise
// again and the id is another one, so no picture of the old movement can stay anywhere; the same movement in a copy (a
// workout, a past session) has the same id and is one figure. Pure: no DOM, no timers.
//
// The format, flat so that it lives inside every stored copy of an exercise (strength.js keeps six levels):
//   { v: 1, view: 'side'|'front', d: ms a loop, t: [0, … < 1], c: { channel: number | number[] }, p?: pinned point,
//     h?: which hands are flat, fo?: [focus segments], mat?: 1, sd?: 'R'|'L' the side it works, bx?: [x, y] a bench }
// A channel is one number (the same in every pose) or one number for each time in `t`.

import { define, ex, outline, solve, norm } from './rig.js';

export const MAT_H = 1.6;

/** What a movement may hold. */
export const MOVE_RULES = Object.freeze({ maxKeys: 13, minMs: 400, maxMs: 20000, floor: 2.5, reach: 8, chars: 3200 });

const ANGLE = [-400, 760];
const PLACE = [-260, 260];
const TILT = [-185, 185];
const N_F = ['N', 'F'];
/** Every channel: its range and where it goes in a pose of the rig (js/figure/rig.js Pose). */
const CHANNELS = Object.freeze(Object.fromEntries([
  ['x', PLACE, (q, v) => { q.x = v; }],
  ['y', PLACE, (q, v) => { q.y = v; }],
  ['tr', ANGLE, (q, v) => { q.trunk = v; }],
  ['sp', [-45, 75], (q, v) => { q.spine = v; }],
  ['nk', [-60, 60], (q, v) => { q.neck = v; }],
  ['tw', [-90, 90], (q, v) => { q.twist = v; }],
  ['px', PLACE, (q, v) => { q.pin[1] = v; }],
  ['py', PLACE, (q, v) => { q.pin[2] = v; }],
  ['hr', [0, 40], (q, v) => { q.headRest = v; }],
  ...N_F.flatMap((s) => [
    [`th${s}`, ANGLE, (q, v) => { q.abs[`thigh${s}`] = v; }],
    [`sh${s}`, ANGLE, (q, v) => { q.abs[`shin${s}`] = v; }],
    [`ft${s}`, ANGLE, (q, v) => { q.abs[`foot${s}`] = v; }],
    [`ua${s}`, ANGLE, (q, v) => { q.abs[`uarm${s}`] = v; }],
    [`fa${s}`, ANGLE, (q, v) => { q.abs[`farm${s}`] = v; }],
    [`ha${s}`, ANGLE, (q, v) => { q.abs[`hand${s}`] = v; }],
    [`lx${s}`, PLACE, (q, v) => { (q.ik[`leg${s}`] ||= [0, 0])[0] = v; }],
    [`ly${s}`, PLACE, (q, v) => { (q.ik[`leg${s}`] ||= [0, 0])[1] = v; }],
    [`ax${s}`, PLACE, (q, v) => { (q.ik[`arm${s}`] ||= [0, 0])[0] = v; }],
    [`ay${s}`, PLACE, (q, v) => { (q.ik[`arm${s}`] ||= [0, 0])[1] = v; }],
    [`t1${s}`, TILT, (q, v) => { q.fwd[`hip${s}`] = v; }],
    [`t2${s}`, TILT, (q, v) => { q.fwd[`knee${s}`] = v; }],
    [`u1${s}`, TILT, (q, v) => { q.fwd[`sh${s}`] = v; }],
    [`u2${s}`, TILT, (q, v) => { q.fwd[`el${s}`] = v; }],
  ]),
].map(([k, range, set]) => [k, Object.freeze({ range: Object.freeze(range), set })])));

const PINS = Object.freeze(['heelN', 'heelF', 'toeCN', 'toeCF', 'kneeN', 'kneeF', 'elbowN', 'elbowF', 'wristN', 'wristF', 'chestLow', 'butt', 'pelvisC']);
const FOCUS = Object.freeze(['thigh', 'shin', 'foot', 'uarm', 'farm', 'hand'].flatMap((s) => [s, `${s}N`, `${s}F`]).concat(['pelvis', 'chest', 'waist', 'neck', 'head']));
const HANDS = Object.freeze(['flat', 'flatN', 'flatF']);

const isObj = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const tenth = (v) => Math.round(v * 10) / 10 + 0;

/**
 * A pose in the rig's words from channel values.
 * @param {{ c: object, p?: string, h?: string }} move @param {number} i which of a channel's numbers
 * @returns {import('./rig.js').Pose}
 */
export function poseAt(move, i) {
  const q = { abs: {}, ik: {}, fwd: {} };
  if (move.p) q.pin = [move.p, 0, 0];
  if (move.h === 'flat') q.hands = 'flat';
  if (move.h === 'flatN') q.handsN = 'flat';
  if (move.h === 'flatF') q.handsF = 'flat';
  for (const k of Object.keys(move.c)) CHANNELS[k].set(q, typeof move.c[k] === 'number' ? move.c[k] : move.c[k][i]);
  return q;
}

/** The surface a movement is done on: the floor, or a mat lying on it. */
export const floorOf = (move) => (move.mat ? MAT_H : 0);

/** The lowest point of a solved body. */
const lowest = (sol, fig) => outline(sol, fig).reduce((m, [, y, r]) => Math.min(m, y - r), Infinity);

/**
 * A movement as a pose definition of the rig: its keys and the props that go with it (the floor and a shadow under the
 * feet, or a mat under a body that lies or kneels).
 * @param {object} move a checked movement @param {string} id
 * @returns {import('./rig.js').PoseDef}
 */
export function moveDef(move, id) {
  const keys = move.t.map((u, i) => [u, poseAt(move, i)]);
  const bare = { id, view: move.view, keys, focus: [] };
  const sols = keys.map(([, q]) => solve(norm(q), move.view));
  const ground = floorOf(move);
  let lo = Infinity;
  let hi = -Infinity;
  for (const sol of sols) {
    for (const [x, y, r] of outline(sol, bare)) {
      if (y - r > ground + (move.mat ? 12 : 6)) continue;
      lo = Math.min(lo, x - r);
      hi = Math.max(hi, x + r);
    }
  }
  if (!(hi > lo)) { lo = -10; hi = 14; }
  const props = [{ type: 'floor' }];
  if (move.mat) props.push({ type: 'mat', x0: tenth(lo - 9), x1: tenth(hi + 9), h: MAT_H });
  else props.push({ type: 'shadow', at: tenth((lo + hi) / 2), rx: tenth(Math.min(48, Math.max(12, (hi - lo) / 2 + 6))) });
  if (move.bx) props.push({ type: 'bench', x0: tenth(move.bx[0] - 12), x1: tenth(move.bx[0] + 12), y: move.bx[1] });
  return { id, ...(move.view === 'front' ? { view: 'front' } : {}), dur: move.d, focus: [...(move.fo ?? [])], props, keys };
}

/** A short hash of a movement's numbers. */
function hash(text) {
  let a = 0x811c9dc5;
  let b = 0x1b873593;
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ (c + (a & 255)), 0x85ebca6b) >>> 0;
  }
  return a.toString(36) + b.toString(36);
}

/** The id of a movement's figure: made from its content. @param {object} move a checked movement @returns {string} */
export const moveId = (move) => `mv-${hash(JSON.stringify(move))}`;

/**
 * A movement as it may be stored, or null when anything about it is not right: unknown fields go, every number has to be
 * in its range, and the figure has to solve: no point that is not a number, nobody under the floor, every hand and foot
 * that is held in place within reach.
 * @param {unknown} raw
 * @returns {object|null}
 */
export function checkMove(raw) {
  if (!isObj(raw) || raw.v !== 1 || (raw.view !== 'side' && raw.view !== 'front') || !isObj(raw.c) || !Array.isArray(raw.t)) return null;
  const n = raw.t.length;
  if (n < 1 || n > MOVE_RULES.maxKeys || raw.t[0] !== 0) return null;
  if (!raw.t.every((u, i) => isNum(u) && u >= 0 && u < 1 && (!i || u > raw.t[i - 1]))) return null;
  if (!isNum(raw.d) || raw.d < MOVE_RULES.minMs || raw.d > MOVE_RULES.maxMs) return null;
  const c = {};
  for (const k of Object.keys(CHANNELS)) {   // in this order, so the same movement always has the same id
    if (!Object.hasOwn(raw.c, k)) continue;
    const v = raw.c[k];
    const { range: [lo, hi] } = CHANNELS[k];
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
  const fo = Array.isArray(raw.fo) ? [...new Set(raw.fo.filter((s) => FOCUS.includes(s)))].slice(0, 4) : [];
  if (fo.length) move.fo = fo;
  if (raw.mat === 1) move.mat = 1;
  if (raw.sd === 'L' || raw.sd === 'R') move.sd = raw.sd;
  if (Array.isArray(raw.bx) && raw.bx.length === 2 && isNum(raw.bx[0]) && Math.abs(raw.bx[0]) <= 200 && isNum(raw.bx[1]) && raw.bx[1] >= 8 && raw.bx[1] <= 60) {
    move.bx = raw.bx.map(tenth);
  }
  if (JSON.stringify(move).length > MOVE_RULES.chars) return null;
  return drawable(move) ? move : null;
}

/** Whether the movement's figure can be drawn at every phase: numbers, reach and the floor. */
function drawable(move) {
  try {
    const keep = ex['mv-check'];
    const fig = define(moveDef(move, 'mv-check'));
    if (keep) ex['mv-check'] = keep; else delete ex['mv-check'];
    const ground = floorOf(move);
    for (let i = 0; i < 24; i += 1) {
      const sol = fig.solve(i / 24);
      for (const p of Object.values(sol.P)) if (!isNum(p[0]) || !isNum(p[1]) || Math.abs(p[0]) > 320 || Math.abs(p[1]) > 320) return false;
      if (lowest(sol, fig) < ground - MOVE_RULES.floor) return false;
      for (const [limb, at] of Object.entries(sol.q.ik)) {
        const end = sol.P[(limb.startsWith('arm') ? 'wrist' : 'ankle') + limb.slice(-1)];
        if (Math.hypot(end[0] - at[0], end[1] - at[1]) > MOVE_RULES.reach) return false;
      }
    }
    return true;
  } catch { return false; }
}

const known = new Map();   // the checked movement object (or its JSON) → figure id
const byObject = new WeakMap();

/**
 * The figure of a movement, defined once.
 * @param {unknown} move @returns {string|null} its figure id, or null when the movement is not one
 */
export function figureOfMove(move) {
  if (!isObj(move)) return null;
  if (byObject.has(move)) return byObject.get(move);
  let text;
  try { text = JSON.stringify(move); } catch { return null; }
  if (!known.has(text)) {
    const good = checkMove(move);
    const id = good ? moveId(good) : null;
    if (id && !ex[id]) define(moveDef(good, id));
    if (id) sides.set(id, good.sd ?? null);
    known.set(text, id);
  }
  const id = known.get(text);
  byObject.set(move, id);
  return id;
}
const sides = new Map();

/** The side a filmed figure works as it is drawn ('R' the near one), or null: both alike. @param {string} id */
export const moveSide = (id) => sides.get(id) ?? null;

/** A filmed figure by its id, once its movement was seen. @param {string} id @returns {object|null} */
export const moveFigure = (id) => (typeof id === 'string' && id.startsWith('mv-') && Object.hasOwn(ex, id) ? ex[id] : null);

/**
 * The figure to draw for an exercise: its own filmed movement, else the catalogue figure it names.
 * @param {{ fig?: string|null, move?: unknown }|null|undefined} x a catalogue or own exercise
 * @returns {string|null}
 */
export const figureOf = (x) => (x?.move ? figureOfMove(x.move) : null) ?? x?.fig ?? null;

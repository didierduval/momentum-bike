// A filmed movement as a figure (4.4, ARCHITECTURE §10 D67): turns the checked numbers of js/core/moves.js into a figure of
// the rig, draws it only when that works (no point that is not a number, nobody under the floor, every hand and foot that
// is held in place within reach), and gives it an id made from its own numbers. Film an exercise again and the id is
// another one, so no picture of the old movement can stay anywhere; the same movement in a copy (a workout, a past
// session) has the same id and is one figure. figureOf() answers the one question of every page that draws an exercise:
// which figure. Pure: no DOM, no timers.

import { define, ex, outline, solve, norm } from './rig.js';
import { asItIsNow, checkMove, MOVE_RULES, N_F } from '../core/moves.js';

export const MAT_H = 1.6;

/** Where every channel goes in a pose of the rig (js/figure/rig.js Pose); their ranges: js/core/moves.js CHANNELS. */
export const SETTERS = Object.freeze(Object.fromEntries([
  ['x', (q, v) => { q.x = v; }],
  ['y', (q, v) => { q.y = v; }],
  ['tr', (q, v) => { q.trunk = v; }],
  ['sp', (q, v) => { q.spine = v; }],
  ['nk', (q, v) => { q.neck = v; }],
  ['tw', (q, v) => { q.twist = v; }],
  ['px', (q, v) => { q.pin[1] = v; }],
  ['py', (q, v) => { q.pin[2] = v; }],
  ['hr', (q, v) => { q.headRest = v; }],
  ...N_F.flatMap((s) => [
    ...[['th', 'thigh'], ['sh', 'shin'], ['ft', 'foot'], ['ua', 'uarm'], ['fa', 'farm'], ['ha', 'hand']]
      .map(([k, part]) => [k + s, (q, v) => { q.abs[part + s] = v; }]),
    ...[['lx', 'leg', 0], ['ly', 'leg', 1], ['ax', 'arm', 0], ['ay', 'arm', 1]]
      .map(([k, limb, i]) => [k + s, (q, v) => { (q.ik[limb + s] ||= [0, 0])[i] = v; }]),
    ...[['t1', 'hip'], ['t2', 'knee'], ['u1', 'sh'], ['u2', 'el']].map(([k, joint]) => [k + s, (q, v) => { q.fwd[joint + s] = v; }]),
  ]),
]));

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
  for (const k of Object.keys(move.c)) SETTERS[k](q, typeof move.c[k] === 'number' ? move.c[k] : move.c[k][i]);
  return q;
}

/**
 * A movement with the arms exchanged, as in a mirror (front view); the rest of the body stays.
 * @template {{ c: object }} T @param {T} move @returns {T}
 */
export function armsExchanged(move) {
  const c = { ...move.c };
  const each = (v, fn) => (Array.isArray(v) ? v.map(fn) : fn(v));
  const mid = (v) => (Array.isArray(v) ? (Math.min(...v) + Math.max(...v)) / 2 : v);
  for (const [s, o] of [['N', 'F'], ['F', 'N']]) {
    for (const k of ['ua', 'fa', 'ha', 'u1', 'u2']) {
      const [mine, other] = [move.c[k + s], move.c[k + o]];
      if (other === undefined) { delete c[k + s]; continue; }
      if (k.startsWith('u') && k !== 'ua') { c[k + s] = other; continue; }   // toward the viewer is the same for both
      // 180 less the other one's angle, in the turn where the arm's own angles are: it goes on from one rep to the next
      const turn = 360 * Math.round((mid(mine ?? 0) - (180 - mid(other))) / 360);
      c[k + s] = each(other, (a) => 180 - a + turn);
    }
  }
  return { ...move, c };
}

/** The surface a movement is done on: the floor, or a mat lying on it. */
export const floorOf = (move) => (move.mat ? MAT_H : 0);

/** The lowest point of a solved body. */
const lowest = (sol, fig) => outline(sol, fig).reduce((m, [, y, r]) => Math.min(m, y - r), Infinity);

/**
 * A movement as a pose definition of the rig: its keys and the props that go with it (the floor and a shadow under the
 * feet, or a mat under a body that lies or kneels). When the arms take turns the loop is two reps.
 * @param {object} move a checked movement @param {string} id
 * @returns {import('./rig.js').PoseDef}
 */
export function moveDef(move, id) {
  const turned = move.alt ? armsExchanged(move) : null;
  const keys = turned ? [...move.t.map((u, i) => [u / 2, poseAt(move, i)]), ...move.t.map((u, i) => [(1 + u) / 2, poseAt(turned, i)])]
    : move.t.map((u, i) => [u, poseAt(move, i)]);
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
  return { id, ...(move.view === 'front' ? { view: 'front', higherOver: true } : {}), dur: move.d, ...(turned ? { reps: 2 } : {}),
    focus: [...(move.fo ?? [])], props, keys };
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

/** Whether the movement's figure can be drawn at every phase: numbers, reach and the floor. */
function drawable(fig, move) {
  const ground = floorOf(move);
  const n = 24 * (fig.reps ?? 1);
  for (let i = 0; i < n; i += 1) {
    const sol = fig.solve(i / n);
    for (const p of Object.values(sol.P)) if (!isNum(p[0]) || !isNum(p[1]) || Math.abs(p[0]) > 320 || Math.abs(p[1]) > 320) return false;
    if (lowest(sol, fig) < ground - MOVE_RULES.floor) return false;
    for (const [limb, at] of Object.entries(sol.q.ik)) {
      const end = sol.P[(limb.startsWith('arm') ? 'wrist' : 'ankle') + limb.slice(-1)];
      if (Math.hypot(end[0] - at[0], end[1] - at[1]) > MOVE_RULES.reach) return false;
    }
  }
  return true;
}

const ids = new WeakMap();   // a checked movement → its figure's id, or null when it cannot be drawn
const sides = new Map();     // a figure's id → the side it works

/**
 * The figure of a movement, defined once.
 * @param {unknown} move @returns {string|null} its figure id, or null when the movement is none or cannot be drawn
 */
export function figureOfMove(move) {
  const good = checkMove(move);
  if (!good) return null;
  if (!ids.has(good)) {
    const id = moveId(good);
    let ok = false;
    try { ok = drawable(ex[id] ?? define(moveDef(good, id)), good); } catch { /* a figure that does not solve */ }
    if (ok) sides.set(id, good.sd ?? null);
    else delete ex[id];
    ids.set(good, ok ? id : null);
  }
  return ids.get(good);
}

/** The side a filmed figure works as it is drawn ('R' the near one), or null: both alike. @param {string} id */
export const moveSide = (id) => sides.get(id) ?? null;

/** A filmed figure by its id, once its movement was seen. @param {string} id @returns {object|null} */
export const moveFigure = (id) => (typeof id === 'string' && id.startsWith('mv-') && Object.hasOwn(ex, id) ? ex[id] : null);

/**
 * The figure to draw for an exercise: its filmed movement (a copy's: the one the rider's library has now), else the
 * catalogue figure it names.
 * @param {{ id?: string, fig?: string|null, move?: unknown }|null|undefined} x a catalogue or own exercise
 * @returns {string|null}
 */
export function figureOf(x) {
  const it = asItIsNow(x);
  return (it?.move ? figureOfMove(it.move) : null) ?? (typeof it?.fig === 'string' && it.fig ? it.fig : null);
}

const PARTS_OF = Object.freeze({ legs: ['thigh', 'shin'], glutes: ['pelvis', 'thigh'], chest: ['chest', 'uarm'], back: ['chest'],
  shoulders: ['uarm', 'chest'], arms: ['uarm', 'farm'], core: ['waist', 'pelvis'], full: ['thigh', 'chest'], cardio: ['thigh'],
  mobility: ['pelvis', 'waist'], neck: ['neck', 'head'], hips: ['pelvis', 'thigh'], knees: ['thigh', 'shin'], ankles: ['shin', 'foot'] });

/**
 * The parts of a figure to colour for the areas an exercise works.
 * @param {string[]} area js/core/exercises.js AREAS, the main one first @param {'L'|'R'|null} [side] the side it works
 * @returns {string[]}
 */
export function focusFor(area, side = null) {
  const out = [];
  for (const a of (Array.isArray(area) ? area : []).slice(0, 2)) {
    for (const p of PARTS_OF[a] ?? []) {
      const one = side && /^(thigh|shin|foot|uarm|farm)$/.test(p) ? p + (side === 'R' ? 'N' : 'F') : p;
      if (!out.includes(one)) out.push(one);
    }
  }
  return out.slice(0, 4);
}

// The figure registry (2.0 F4; ARCHITECTURE §10 D37, PLAN §3.13): every pose file's definitions compiled once by the
// rig (js/figure/rig.js define()) and looked up by figure id — the catalogue's `fig`. One pose file per figure helper,
// each exporting `POSES`, a frozen array of PoseDef (rig.js), so helpers never share a file. Pure: the first lookup
// compiles; nothing touches the DOM.
// S0 STUB: the final export names; F4 adds the front view and the props, the figure helpers fill their files.

import { define } from './rig.js';
import { POSES as PROTO } from './poses-proto.js';
import { POSES as FLOOR } from './poses-floor.js';
import { POSES as MOVING } from './poses-moving.js';
import { POSES as BAND } from './poses-band.js';
import { POSES as FRONT } from './poses-front.js';

/** Every pose definition of 2.0, in registry order (2.1 adds its four files). */
export const POSE_DEFS = Object.freeze([...PROTO, ...FLOOR, ...MOVING, ...BAND, ...FRONT]);

let compiled = null;

function all() {
  if (!compiled) compiled = new Map(POSE_DEFS.map((def) => [def.id, define(def)]));
  return compiled;
}

/** The ids of every figure. @returns {string[]} */
export function figureIds() {
  return [...all().keys()];
}

/**
 * The compiled figure of an id (rig.define()), or null.
 * @param {unknown} id
 * @returns {object|null}
 */
export function figureById(id) {
  return all().get(id) ?? null;
}

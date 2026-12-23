// The figure registry (2.0 F4; ARCHITECTURE §10 D37, PLAN §3.13, CONTRACT_CHANGES §5.14): every pose file's
// definitions compiled once by the rig (js/figure/rig.js define()) and looked up by figure id — the catalogue's `fig`
// (a figure's id is its exercise's id). One pose file per figure helper, each exporting `POSES`, a frozen array of
// PoseDef (rig.js), so helpers never share a file; their form checks are tests/figure-checks-<pack>.mjs. Pure: the
// first lookup compiles; nothing touches the DOM. A new pose file is imported here and added to POSE_DEFS. 4.4: a figure
// the rider filmed (id 'mv-…', js/figure/move.js) is found here too, so whatever draws by id draws it; figureIds() stays
// the catalogue's.

import { define } from './rig.js';
import { moveFigure } from './move.js';
import { POSES as PROTO } from './poses-proto.js';
import { POSES as FLOOR } from './poses-floor.js';
import { POSES as MOVING } from './poses-moving.js';
import { POSES as BAND } from './poses-band.js';
import { POSES as FRONT } from './poses-front.js';
// 2.1 (S0): one pose file per figure helper — H1 stretches, H2 standing and mini-band, H3 mini-band and dumbbells,
// H4 dumbbells (the frozen list of their figures: tests/exercises-2-1.mjs)
import { POSES as STRETCH } from './poses-stretch.js';
import { POSES as STANDING } from './poses-standing.js';
import { POSES as WEIGHTS } from './poses-weights.js';
import { POSES as DUMBBELL } from './poses-dumbbell.js';
// 2.8: the 22 more exercises, a pose file per group of four (tests/figure-checks-2-8.mjs checks them)
import { POSES as A28 } from './poses-2-8-a.js';
import { POSES as B28 } from './poses-2-8-b.js';
import { POSES as C28 } from './poses-2-8-c.js';
import { POSES as D28 } from './poses-2-8-d.js';
import { POSES as E28 } from './poses-2-8-e.js';
import { POSES as F28 } from './poses-2-8-f.js';
// 2.12: stretches, yoga and Pilates, a pose file per group (tests/figure-checks-2-12.mjs checks them)
import { POSES as A212 } from './poses-2-12-a.js';
import { POSES as B212 } from './poses-2-12-b.js';
import { POSES as C212 } from './poses-2-12-c.js';
import { POSES as D212 } from './poses-2-12-d.js';
import { POSES as E212 } from './poses-2-12-e.js';
// 4.20: mobility, two yoga flows, strength on the knees and the mat (tests/figure-checks-4-20.mjs checks them)
import { POSES as A420 } from './poses-4-20-a.js';
import { POSES as B420 } from './poses-4-20-b.js';
import { POSES as C420 } from './poses-4-20-c.js';
import { POSES as D420 } from './poses-4-20-d.js';

/** Every pose definition of 2.0, 2.1, 2.8, 2.12 and 4.20, in registry order. */
export const POSE_DEFS = Object.freeze([...PROTO, ...FLOOR, ...MOVING, ...BAND, ...FRONT,
  ...STRETCH, ...STANDING, ...WEIGHTS, ...DUMBBELL, ...A28, ...B28, ...C28, ...D28, ...E28, ...F28,
  ...A212, ...B212, ...C212, ...D212, ...E212,
  ...A420, ...B420, ...C420, ...D420]);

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
 * The compiled figure of an id (rig.define()): the catalogue's, else one the rider filmed, else null.
 * @param {unknown} id
 * @returns {object|null}
 */
export function figureById(id) {
  return all().get(id) ?? moveFigure(id);
}

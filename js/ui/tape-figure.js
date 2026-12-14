// Where the tape goes (4.7, UX_SPEC §7.79): a person standing, seen from the front, drawn by the exercises' own rig
// (js/figure/rig.js, ARCHITECTURE §10 D37), with a line across one place. The sheet "Measure" shows it beside the words for
// the field in use; the words say the same, so a screen reader skips the picture. Colours: css/figure.css, css/measures.css.

import { h } from './dom.js';
import { FRONT_ORDER, frame, norm, solve } from '../figure/rig.js';

const BOX = Object.freeze([-34, -5, 68, 112]);   // left, bottom, width, height in the rig's units, y up
const STAND = norm({ y: 51.5, hip: 5, sh: 36, el: 4, abs: { foot: 0 } });
const BODY = { view: 'front', solve: () => solve(STAND, 'front'), order: [...FRONT_ORDER] };

/** Each place: the middle of its line, half its length, and the direction of the limb it runs across (null: level). */
function tapesOf({ P, A }) {
  const between = (a, b, k) => [0, 1].map((i) => P[a][i] + (P[b][i] - P[a][i]) * k);
  return {
    neck: [between('sho', 'head', 0.28), 5.4, null],
    chest: [P.chestC, 11.6, null],
    waist: [P.waist, 9.6, null],
    hips: [P.hip, 11, null],
    arm: [between('shoF', 'elbowF', 0.5), 4.6, A.uarmF],   // F: on the right of the picture
    thigh: [between('hipF', 'kneeF', 0.5), 6, A.thighF],
    calf: [between('kneeF', 'ankleF', 0.3), 4.9, A.shinF],
  };
}

/**
 * The line across a place as a path, bent like a tape around a body.
 * @param {string} place one of PLACES (js/core/measures.js)
 */
export function tapeLine(place) {
  const [[x, y], half, limb] = tapesOf(BODY.solve())[place];
  const a = ((limb ?? -90) * Math.PI) / 180;   // down the body: along the limb, or straight down
  const [dx, dy] = [Math.cos(a), Math.sin(a)];
  const at = (across, down) => `${(x - dy * across + dx * down).toFixed(1)} ${(-(y + dx * across + dy * down)).toFixed(1)}`;
  return `M${at(-half, -half * 0.08)}Q${at(0, half * 0.36)} ${at(half, -half * 0.08)}`;
}

/** The picture for one place. @param {string} place one of PLACES */
export function tapeFigure(place) {
  const [left, bottom, width, height] = BOX;
  const line = tapeLine(place);
  return h('svg', { class: 'fig msr-fig', viewBox: `${left} ${-(bottom + height)} ${width} ${height}`, 'aria-hidden': 'true', focusable: 'false' },
    frame(BODY, 0, '', BOX).filter((e) => e.a.d).map((e) => h(e.t, e.a)),
    h('path', { class: 'msr-fig__gap', d: line }), h('path', { class: 'msr-fig__tape', d: line }));
}

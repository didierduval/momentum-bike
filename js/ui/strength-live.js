// The player's logic (2.0 H8; UX_SPEC §5.16, PLAN §4.7): the 250 ms loop that reads ctx.strength.stats() and the pure
// view model the player screen (views/train.js, H7) draws — what the stage shows, the overline, the target and "next"
// lines, the Done block, the buttons and their accessible names; #sr-live gets events, never countdown seconds. Copy:
// the H8 block of js/i18n/en.js (`sp.*`); loads only through format.fmtLoad.
// S0 STUB: the final export names and shapes; H8 writes them and tests/strength-ui-logic.test.mjs.

/**
 * @typedef {{
 *   phase: string|null, overline: string, title: string, big: string|null, target: string, next: string|null,
 *   done: { label: string, enabled: boolean }|null, buttons: { id: string, label: string, aria: string }[],
 *   stageLabel: string, announce: string|null,
 * }} PlayerModel
 */

/**
 * The view model of one frame.
 * @param {object|null} stats StrengthStats (js/train/strength-run.js)
 * @param {{ units?: 'metric'|'imperial', width?: number, height?: number, landscape?: boolean,
 *   nameOf?: (ex: string) => string }} [opts]
 * @returns {PlayerModel}
 */
export function playerModel(stats, opts = {}) {
  void stats; void opts;
  return { phase: null, overline: '', title: '', big: null, target: '', next: null, done: null, buttons: [],
    stageLabel: '', announce: null };
}

/**
 * "12 reps · Red · Medium", "0:40 each side": a set's target.
 * @param {object|null} target @param {{ units?: 'metric'|'imperial', mode?: string, side?: string|null }} [opts]
 * @returns {string}
 */
export function targetText(target, opts = {}) {
  void target; void opts;
  return '';
}

/**
 * "Next: Push-up · 10 reps": what comes after this step.
 * @param {object|null} next @param {{ units?: 'metric'|'imperial', nameOf?: (ex: string) => string }} [opts]
 * @returns {string}
 */
export function nextText(next, opts = {}) {
  void next; void opts;
  return '';
}

/**
 * The player's frame loop: calls `onFrame(stats)` every 250 ms while visible (it never ticks the engine: app.js does).
 * @param {{ engine: { stats(): object }, onFrame: (stats: object) => void, everyMs?: number }} opts
 * @returns {{ start(): void, stop(): void }}
 */
export function createPlayerLoop({ engine, onFrame, everyMs = 250 }) {
  void engine; void onFrame; void everyMs;
  return { start() {}, stop() {} };
}

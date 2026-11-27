// Exercise figures on screen (2.0 F4; ARCHITECTURE §10 D37, PLAN §8.1): mounts a figure of js/figure/poses.js into an
// element — moving in time with the reps (one cycle per rep at the exercise's tempo; holds still; a rest shows the next
// exercise's start pose), at most 30 fps, one moving figure at a time, stopped when hidden or off-screen; start and end
// side by side under reduced motion or settings.display.figures 'still'. Theme tokens --c-fig, --c-fig-far,
// --c-stage and the brand gradient (css/figure.css); no text, no arrows. Still thumbnails are cached.
// S0 STUB: the final export names and shapes; F4 writes the player (the prototype's mount loop) and the stills.

/**
 * @typedef {{ setTempo(tempo: { down: number, up: number, hold: number }): void, play(): void, pause(): void,
 *   setPhase(u: number): void, still(on: boolean): void, destroy(): void }} FigureHandle
 */

/**
 * Mount a figure into `el` (its contents are replaced).
 * @param {HTMLElement} el
 * @param {string} figId a figure id (the catalogue's `fig`)
 * @param {{ mode?: 'animated'|'still', tempo?: { down: number, up: number, hold: number }|null, playing?: boolean,
 *   label?: string }} [opts] label: the stage's accessible name (F4's `fig.*` copy)
 * @returns {FigureHandle}
 */
export function mountFigure(el, figId, { mode = 'animated', tempo = null, playing = false } = {}) {
  void el; void figId; void mode; void tempo; void playing;
  return { setTempo() {}, play() {}, pause() {}, setPhase() {}, still() {}, destroy() {} };
}

/**
 * A still picture of a figure (a thumbnail: the catalogue's tiles, the workout page's rows), cached by id and pose.
 * @param {string} figId
 * @param {{ pose?: 'start'|'end'|'clear', size?: number, label?: string }} [opts]
 * @returns {SVGElement|null}
 */
export function stillFigure(figId, { pose = 'clear' } = {}) {
  void figId; void pose;
  return null;
}

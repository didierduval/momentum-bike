// The train controller, ctx.train (2.0 H5: one-part runs; 2.4 H1: sessions; ARCHITECTURE §10 D36, D45, PLAN §3.11):
// starts every strength workout as a one-part run (js/train/run-cursor.js) on the strength engine (ctx.strength, a
// js/train/strength-run.js StrengthRecorder), pins '#/train', saves through app.js persistStrength and recovers a run
// from kv 'activeStrength'. 2.4 adds bike parts (recorder.setGoal; at the end it gives back the newest of the goal it
// found at the start and any goals.ride saved meanwhile) and the transition cards. Browser module, created by app.js.
// S0 STUB: the final export name and the ctx.train shape; H5 writes it.

/**
 * @typedef {{
 *   active: boolean, run: object|null, part: object|null, phase: 'ready'|'part'|'transition'|'done'|null,
 *   count: number,
 *   start(def: { workout: object, from?: string|null } | { parts: object[], name?: string|null }, opts?: object): boolean,
 *   beginPart(): void, nextPart(): void, skipPart(): void, end(): void,
 *   partSaved(record: object): void, restore(snap: object): boolean, armedBike: boolean,
 * }} TrainController  ctx.train (2.0 uses start({ workout, from }), end(), restore(); 2.4 the parts)
 */

/**
 * The controller app.js puts on ctx.train.
 * @param {object} ctx the app context (ctx.strength, ctx.library, ctx.router, ctx.saveSettings …)
 * @param {{ persist?: (result: object) => Promise<object|null>, now?: () => number }} [deps]
 * @returns {TrainController}
 */
export function createTrainController(ctx, { persist = null, now = Date.now } = {}) {
  void ctx; void persist; void now;
  return {
    active: false, run: null, part: null, phase: null, count: 0, armedBike: false,
    start() { return false; },
    beginPart() {}, nextPart() {}, skipPart() {}, end() {},
    partSaved() {},
    restore() { return false; },
  };
}

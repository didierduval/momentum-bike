// Cues of a strength workout (2.0 F3; ARCHITECTURE §10 D35, PLAN §3.12): from the engine's events and its stats,
// keys and typed params for the voice (`sp.say.*`, js/i18n/en.js block F3, with `.short` / `.min` forms) and the
// tones — the 3-2-1, "rest", "next", "done"; reps are never counted aloud; nothing plays while the page is hidden and
// a cue processed more than 2.5 s late plays nothing. Delivered by js/ui/strength-audio.js through workout-audio.js's
// deliverCue. Pure: an Emitter with an injected clock, state() / restore() for the snapshot.
// S0 STUB: the final class, method names and shapes; F3 writes the bodies and tests/strength-cues.test.mjs.

import { Emitter } from '../core/emitter.js';

/** The cue rules (seconds). */
export const STRENGTH_CUE_RULES = Object.freeze({ staleSec: 2.5, countdown: Object.freeze([3, 2, 1]) });

/**
 * @typedef {{ kind: string, at: number, tone: string|null,
 *   say: { key: string, params: object, short?: string, min?: string }|null }} StrengthCue  emitted as 'cue'
 */

export class StrengthCues extends Emitter {
  #now;

  /** @param {{ now?: () => number }} [opts] */
  constructor({ now = Date.now } = {}) {
    super();
    this.#now = now;
  }

  /**
   * @param {{ voice?: boolean, sounds?: boolean, units?: 'metric'|'imperial', spoken?: boolean }} [cfg]
   */
  configure(cfg = {}) { void cfg; }

  /**
   * An engine event ('state', 'step', 'set', 'away', 'complete', …). @param {string} type @param {object} payload
   * @returns {StrengthCue[]} the cues it produced (also emitted)
   */
  onEvent(type, payload) {
    void type; void payload;
    return [];
  }

  /**
   * The 250 ms stats (the countdown). @param {object} stats StrengthStats @returns {StrengthCue[]}
   */
  onTick(stats) {
    void stats;
    return [];
  }

  /** What a snapshot keeps. @returns {object} */
  state() { return { v: 1, at: this.#now() }; }

  /** @param {object} st */
  restore(st) { void st; }

  reset() {}
}

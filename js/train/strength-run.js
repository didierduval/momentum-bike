// The strength engine (2.0 F3; ARCHITECTURE §10 D35, PLAN §3.12): StrengthRecorder, shaped like RideRecorder — an
// Emitter, an injected clock, no timers of its own — ticked by js/app.js every 250 ms (and by a strap's
// notifications). States idle · running · paused · finished; phases prep · work · rest · switch · await · complete.
// THE AWAY RULE: while the page is hidden (setHidden(true, now)) or a second is processed more than 2.5 s late, no
// work step ever starts by itself — it waits in 'await'; get-ready, rests and side switches run on, and a timed set
// already running ends on time, logged `away: true` (never a PR). setHidden(false, now) first processes the pending
// seconds under the hidden rule. Snapshots ('momentum-strength' v1) restore paused. Pure: no DOM, no timers.
// S0 STUB: the final class, method names and shapes; F3 writes the engine, tests/strength-rig.mjs and its tests.

import { Emitter } from '../core/emitter.js';

/** The engine's rules (seconds unless named otherwise; PLAN §3.12). */
export const STRENGTH_RULES = Object.freeze({
  lateSec: 2.5, switchSec: 5, leadInSec: 3, restExtraSec: 60, repIdleSec: 300, repIdleCountSec: 120,
  repAutoExtraSec: 5, awayToastSec: 10, stillThereSec: 600, autoFinishPausedSec: 3600,
  hrGate: Object.freeze([30, 240]),
});

/** Snapshot kind and version (kv 'activeStrength', PLAN §3.9). */
export const STRENGTH_SNAPSHOT_KIND = 'momentum-strength';
export const STRENGTH_SNAPSHOT_VERSION = 1;

/** Every event the engine emits. */
export const STRENGTH_EVENTS = Object.freeze(['state', 'step', 'set', 'away', 'complete', 'long-pause', 'idle']);

/**
 * @typedef {{
 *   state: 'idle'|'running'|'paused'|'finished', phase: 'prep'|'work'|'rest'|'switch'|'await'|'complete'|null,
 *   reason: string|null, index: number, count: number, workIndex: number, workCount: number, doneSets: number,
 *   step: { kind: string, ex: string|null, mode: string|null, target: object|null, set: number, sets: number,
 *     round: number, rounds: number, side: null|'L'|'R', blockKind: string, restKind: string|null, auto: boolean }|null,
 *   remainingSec: number|null, elapsedSec: number, clockSec: number, workSec: number, restSec: number,
 *   pausedSec: number, plannedWorkSec: number, doneWorkSec: number,
 *   next: { ex: string, mode: string, target: object, set: number, sets: number, round: number }|null,
 *   hr: { bpm: number, zone: number|null }|null, hidden: boolean,
 *   away: { gapSec: number, waiting: boolean }|null, undo: { until: number }|null, at: number,
 * }} StrengthStats  what the player reads every 250 ms
 */

function idleStats(at) {
  return {
    state: 'idle', phase: null, reason: null, index: 0, count: 0, workIndex: 0, workCount: 0, doneSets: 0, step: null,
    remainingSec: null, elapsedSec: 0, clockSec: 0, workSec: 0, restSec: 0, pausedSec: 0, plannedWorkSec: 0,
    doneWorkSec: 0, next: null, hr: null, hidden: false, away: null, undo: null, at,
  };
}

export class StrengthRecorder extends Emitter {
  #now;

  /** @param {{ now?: () => number }} [opts] */
  constructor({ now = Date.now } = {}) {
    super();
    this.#now = now;
  }

  /** @returns {'idle'|'running'|'paused'|'finished'} */
  get state() { return 'idle'; }

  /**
   * Load a workout (idle only): expands its steps (strength.expandSteps) with the defaults (settings.strength).
   * @param {object} workout a StrengthWorkout
   * @param {{ equipment?: object|null, defaults?: object, prev?: Record<string, object[]> }} [opts]
   * @returns {boolean} false when not idle or nothing to play
   */
  load(workout, { equipment = null, defaults = {}, prev = {} } = {}) {
    void workout; void equipment; void defaults; void prev;
    return false;
  }

  /** Start the loaded workout (get-ready first). */
  start() {}

  /** Pause (manual; 'idle' after 300 s without a tap). @param {string} [reason] */
  pause(reason = 'manual') { void reason; }

  /** Resume; a timed set gets a 3-2-1 first. */
  resume() {}

  /**
   * Done on a rep set (reps default to the target), or Done early on a timed set.
   * @param {{ reps?: number, sec?: number, kg?: number|null, band?: object|null }} [what]
   */
  completeSet(what = {}) { void what; }

  /** Start a work step waiting in 'await' (the waiting screen's Start). */
  go() {}

  /** Work → 'skipped' (drops its own rest); a rest, get-ready or side switch → ends now. */
  skip() {}

  /** Within 6 s of skipping a work set: back to that set, as it was. */
  undoSkip() {}

  /** The remaining sets of this exercise. */
  skipExercise() {}

  /** A rest → the set just done; a work step → the previous work set; a timed set more than 3 s in → restart it. */
  back() {}

  /** ±15 on the current rest, kept to 0…600 s. @param {number} sec */
  addRest(sec) { void sec; }

  /**
   * The rest / waiting screen's "what you did" row (done: false = skipped).
   * @param {{ reps?: number, sec?: number, kg?: number|null, band?: object|null, done?: boolean }} what
   */
  fixLast(what) { void what; }

  /**
   * The away rule: true on hidden, freeze and pagehide; false on visible and resume (first processes the pending
   * seconds as hidden).
   * @param {boolean} hidden
   * @param {number} now epoch ms
   */
  setHidden(hidden, now) { void hidden; void now; }

  /**
   * A strap reading, gated 30–240 bpm, kept at 1 Hz on the session clock (readings while hidden are kept).
   * @param {number} bpm
   * @param {number} at epoch ms
   */
  ingestHr(bpm, at) { void bpm; void at; }

  /** Process every whole second whose end has passed (D5 cursor). @param {number} [now] */
  tick(now = this.#now()) { void now; }

  /** @returns {StrengthStats} */
  stats() { return idleStats(this.#now()); }

  /**
   * Finish: the record and its streams, or null when no set is done ("Nothing to save yet").
   * @param {{ autoFinished?: boolean, kind?: 'strength'|'cardio' }} [opts]
   * @returns {{ record: object, streams: object|null }|null}
   */
  finish({ autoFinished = false, kind = 'strength' } = {}) {
    void autoFinished; void kind;
    return null;
  }

  /** Drop the workout without saving. */
  discard() {}

  /** The snapshot for kv 'activeStrength' (PLAN §3.9), or null when idle. @returns {object|null} */
  snapshot() { return null; }

  /**
   * Restore a snapshot, always paused (reason 'restore'): a rest keeps its remaining time, a timed set comes back
   * in 'await' with its full time, an open rep set comes back open.
   * @param {object} snap
   * @param {{ now?: number }} [opts]
   * @returns {boolean}
   */
  loadSnapshot(snap, { now } = {}) {
    void snap; void now;
    return false;
  }

  /**
   * A recorder restored from a snapshot, or null when it is unusable.
   * @param {object} snap
   * @param {{ now?: () => number }} [opts]
   * @returns {StrengthRecorder|null}
   */
  static restore(snap, { now = Date.now } = {}) {
    const rec = new StrengthRecorder({ now });
    return rec.loadSnapshot(snap, { now: now() }) ? rec : null;
  }
}

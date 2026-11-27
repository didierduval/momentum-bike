// The run cursor (2.0 F3: one-part runs; 2.4 F1: sessions of 2–8 parts; ARCHITECTURE §10 D36, D45, PLAN §3.6):
// which part of a run is on, its phase (ready · part · transition · done), the results of the parts done (record id,
// status), the id copied into every part's record ('run-' + base-36 of the start) and the snapshot kv 'activeCombo'
// holds in 2.4. js/ui/train-controller.js drives it; every function is pure and returns a new cursor.
// S0 STUB: the final export names and shapes; F3 writes the bodies and tests/run-cursor.test.mjs.

/** Snapshot kind and version. */
export const RUN_KIND = 'momentum-combo';
export const RUN_VERSION = 1;

/** The phases, in order. */
export const RUN_PHASES = Object.freeze(['ready', 'part', 'transition', 'done']);

/**
 * @typedef {{ kind: 'bike', goal: object } | { kind: 'strength', workout: object }} RunPart
 * @typedef {{ index: number, kind: string, recordId: string|null, status: 'done'|'skipped'|'stopped' }} PartResult
 * @typedef {{
 *   kind: 'momentum-combo', v: number, savedAt: number|null, id: string,
 *   def: { parts: RunPart[], name?: string|null, id?: string|null },
 *   index: number, count: number, phase: 'ready'|'part'|'transition'|'done', partReady: boolean,
 *   results: PartResult[], startedAt: number, idleGoal: object|null, idleGoalAt: number|null,
 * }} RunCursor
 */

/**
 * A run id: 'run-' + base-36 of the start.
 * @param {number} startedAt epoch ms
 * @returns {string}
 */
export function newRunId(startedAt) {
  return `run-${Math.max(0, Math.floor(Number(startedAt) || 0)).toString(36)}`;
}

/**
 * A new run of one strength workout (2.0) or of a session's parts (2.4), in phase 'ready'.
 * @param {{ parts: RunPart[], name?: string|null, id?: string|null }} def
 * @param {{ now: number, idleGoal?: object|null }} opts
 * @returns {RunCursor}
 */
export function startRun(def, { now, idleGoal = null }) {
  const parts = Array.isArray(def?.parts) ? def.parts : [];
  return {
    kind: RUN_KIND, v: RUN_VERSION, savedAt: null, id: newRunId(now), def: { ...def, parts },
    index: 0, count: parts.length, phase: 'ready', partReady: false, results: [], startedAt: now,
    idleGoal, idleGoalAt: idleGoal ? now : null,
  };
}

/** Phase 'part' for the current part. @param {RunCursor} cursor @returns {RunCursor} */
export function beginPart(cursor) {
  return cursor;
}

/**
 * The current part ended: its result, then 'transition' (another part follows) or 'done'.
 * @param {RunCursor} cursor
 * @param {{ recordId: string|null, status: 'done'|'skipped'|'stopped' }} result
 * @returns {RunCursor}
 */
export function partDone(cursor, result) {
  void result;
  return cursor;
}

/** Skip the current part. @param {RunCursor} cursor @returns {RunCursor} */
export function skipPart(cursor) {
  return cursor;
}

/** End the run where it is (the parts saved stay). @param {RunCursor} cursor @returns {RunCursor} */
export function stopRun(cursor) {
  return cursor;
}

/**
 * A cursor read back from storage, or null when it is unusable.
 * @param {unknown} snap
 * @returns {RunCursor|null}
 */
export function restoreRun(snap) {
  void snap;
  return null;
}

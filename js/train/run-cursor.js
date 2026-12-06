// The run cursor (2.0 F3: one-part runs; 2.4 F1: sessions of 2–8 parts; ARCHITECTURE §10 D36, D45, PLAN §3.6,
// CONTRACT_CHANGES §5.13): which part of a run is on, its phase (ready · part · transition · done), the results of the
// parts done (record id, status), the id copied into every part's record ('run-' + base-36 of the start) and the
// snapshot kv 'activeCombo' holds in 2.4. js/ui/train-controller.js drives it. Every function is pure: it never changes
// the cursor it is given and returns a new one (or that same cursor when the step does not apply).
// Phases: 'ready' (before a part: the get-ready of a one-part run, the transition card's Start in 2.4) → beginPart →
// 'part' → partDone / skipPart → 'transition' (index on the next part) … → 'done' (index = count). stopRun ends the
// run where it is; restoreRun reads a stored cursor back.

/** Snapshot kind and version. */
export const RUN_KIND = 'momentum-combo';
export const RUN_VERSION = 1;

/** The phases, in order. */
export const RUN_PHASES = Object.freeze(['ready', 'part', 'transition', 'done']);

/** The statuses a part can end with. */
export const PART_STATUSES = Object.freeze(['done', 'skipped', 'stopped']);

/** The kinds of part (2.0 runs strength parts; bike parts arrive with sessions in 2.4; 2.16.0 outdoor parts). */
export const PART_KINDS = Object.freeze(['strength', 'bike', 'outdoor']);

/** Parts in one run (PLAN §2-A #40: a session has 2–8; a single workout is a one-part run). */
export const RUN_MAX_PARTS = 8;

/**
 * @typedef {{ kind: 'bike', goal: object } | { kind: 'strength', workout: object }
 *   | { kind: 'outdoor', sport: string, sec: number }} RunPart
 * @typedef {{ index: number, kind: string, recordId: string|null, status: 'done'|'skipped'|'stopped' }} PartResult
 * @typedef {{
 *   kind: 'momentum-combo', v: number, savedAt: number|null, id: string,
 *   def: { parts: RunPart[], name?: string|null, id?: string|null },
 *   index: number, count: number, phase: 'ready'|'part'|'transition'|'done', partReady: boolean,
 *   results: PartResult[], startedAt: number, idleGoal: object|null, idleGoalAt: number|null,
 * }} RunCursor
 */

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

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

/** The part the cursor is on (the next one during a transition), or null. @param {RunCursor} cursor */
export function currentPart(cursor) {
  if (!isObj(cursor) || cursor.phase === 'done') return null;
  return cursor.def?.parts?.[cursor.index] ?? null;
}

/**
 * Phase 'part' for the current part (from 'ready' or 'transition'). 2.4.2: with `now`, `partAt` remembers when the
 * part began (a session's records are matched to their part by it).
 * @param {RunCursor} cursor
 * @param {{ now?: number }} [opts]
 * @returns {RunCursor}
 */
export function beginPart(cursor, { now } = {}) {
  if (!isObj(cursor) || (cursor.phase !== 'ready' && cursor.phase !== 'transition')) return cursor;
  if (cursor.index >= cursor.count) return cursor;
  return { ...cursor, phase: 'part', partReady: false, ...(isNum(now) ? { partAt: now } : {}) };
}

/** The result of the current part, then the next part's transition, or the end. */
function advance(cursor, result) {
  const results = [...cursor.results, result];
  const index = cursor.index + 1;
  return index < cursor.count
    ? { ...cursor, results, index, phase: 'transition', partReady: false }
    : { ...cursor, results, index: cursor.count, phase: 'done', partReady: false };
}

function kindOfPart(cursor, index) {
  const k = cursor.def?.parts?.[index]?.kind;
  return typeof k === 'string' ? k : 'strength';
}

/**
 * The current part ended: its result, then 'transition' (another part follows) or 'done'.
 * @param {RunCursor} cursor
 * @param {{ recordId: string|null, status: 'done'|'skipped'|'stopped' }} result
 * @returns {RunCursor}
 */
export function partDone(cursor, result) {
  if (!isObj(cursor) || cursor.phase !== 'part') return cursor;
  const status = PART_STATUSES.includes(result?.status) ? result.status : 'done';
  const recordId = typeof result?.recordId === 'string' && result.recordId ? result.recordId : null;
  return advance(cursor, { index: cursor.index, kind: kindOfPart(cursor, cursor.index), recordId, status });
}

/** Skip the current part (before it starts or while it runs). @param {RunCursor} cursor @returns {RunCursor} */
export function skipPart(cursor) {
  if (!isObj(cursor) || !['ready', 'part', 'transition'].includes(cursor.phase) || cursor.index >= cursor.count) {
    return cursor;
  }
  return advance(cursor, { index: cursor.index, kind: kindOfPart(cursor, cursor.index), recordId: null,
    status: 'skipped' });
}

/**
 * End the run where it is (the parts saved stay): a part that was running is 'stopped'; the parts after it get no
 * result (count minus the results is what was never reached).
 * @param {RunCursor} cursor
 * @param {{ recordId?: string|null }} [opts] the record a stopped part was saved as, if any
 * @returns {RunCursor}
 */
export function stopRun(cursor, { recordId = null } = {}) {
  if (!isObj(cursor) || cursor.phase === 'done') return cursor;
  const results = [...cursor.results];
  if (cursor.phase === 'part') {
    results.push({ index: cursor.index, kind: kindOfPart(cursor, cursor.index),
      recordId: typeof recordId === 'string' && recordId ? recordId : null, status: 'stopped' });
  }
  return { ...cursor, results, index: cursor.count, phase: 'done', partReady: false };
}

/**
 * The cursor stamped for storage (kv 'activeCombo').
 * @param {RunCursor} cursor
 * @param {number} now epoch ms
 * @returns {RunCursor}
 */
export function snapshotRun(cursor, now) {
  return isObj(cursor) ? { ...cursor, savedAt: isNum(now) ? now : null } : cursor;
}

function cleanResult(r, count) {
  if (!isObj(r) || !Number.isInteger(r.index) || r.index < 0 || r.index >= count) return null;
  if (!PART_STATUSES.includes(r.status)) return null;
  return {
    index: r.index, kind: typeof r.kind === 'string' && r.kind ? r.kind : 'strength',
    recordId: typeof r.recordId === 'string' && r.recordId ? r.recordId : null, status: r.status,
  };
}

/**
 * A cursor read back from storage, or null when it is unusable (another kind or version, no parts, a broken index or
 * phase). Unknown keys are dropped; results are kept in order, one per part.
 * @param {unknown} snap
 * @returns {RunCursor|null}
 */
export function restoreRun(snap) {
  if (!isObj(snap) || snap.kind !== RUN_KIND || snap.v !== RUN_VERSION) return null;
  if (typeof snap.id !== 'string' || !/^run-[0-9a-z]{1,12}$/.test(snap.id)) return null;
  if (!isNum(snap.startedAt) || !isObj(snap.def) || !Array.isArray(snap.def.parts)) return null;
  const parts = snap.def.parts.filter((p) => isObj(p) && PART_KINDS.includes(p.kind));
  if (parts.length === 0 || parts.length !== snap.def.parts.length || parts.length > RUN_MAX_PARTS) return null;
  const count = parts.length;
  if (snap.count !== undefined && snap.count !== count) return null;
  const phase = RUN_PHASES.includes(snap.phase) ? snap.phase : null;
  if (!phase) return null;
  const index = Number.isInteger(snap.index) ? snap.index : -1;
  if (phase === 'done' ? index !== count : index < 0 || index >= count) return null;
  const results = [];
  for (const r of Array.isArray(snap.results) ? snap.results : []) {
    const c = cleanResult(r, count);
    if (c && !results.some((x) => x.index === c.index)) results.push(c);
  }
  results.sort((a, b) => a.index - b.index);
  if (results.some((r) => r.index >= index && phase !== 'done')) return null;
  const def = { ...snap.def, parts };
  return {
    kind: RUN_KIND, v: RUN_VERSION, savedAt: isNum(snap.savedAt) ? snap.savedAt : null, id: snap.id, def,
    index, count, phase, partReady: snap.partReady === true && phase === 'part', results,
    startedAt: snap.startedAt, idleGoal: isObj(snap.idleGoal) ? snap.idleGoal : null,
    idleGoalAt: isObj(snap.idleGoal) && isNum(snap.idleGoalAt) ? snap.idleGoalAt : null,
    ...(isNum(snap.partAt) ? { partAt: snap.partAt } : {}),
  };
}

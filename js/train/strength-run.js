// The strength engine (2.0 F3; ARCHITECTURE §10 D35, PLAN §3.12, CONTRACT_CHANGES §5.13): StrengthRecorder, shaped like
// RideRecorder — an Emitter with the same outbox (events are delivered once the call that caused them has finished
// changing state), an injected clock, no timers of its own — ticked by js/app.js every 250 ms (and by a strap's
// notifications). States idle · running · paused · finished; phases prep · work · rest · switch · await · complete.
// The session clock counts wall-clock seconds while running, each processed once with the D5 cursor (a whole second
// whose end has passed), so a throttled or frozen page catches up exactly.
// THE AWAY RULE: no work step ever starts by itself while the page is hidden (setHidden(true, now)) or when the second
// that would start it is processed more than 2.5 s late — it waits in 'await'. Get-ready, rests and side switches run
// on, and a timed set already running ends at its planned end, logged `away: true` (never a PR). setHidden(false, now)
// first processes the pending seconds under the hidden rule, then clears the flag; a waiting rep set (Wait for Done)
// then starts from the return, a waiting timed set (or a rep set that ends on its own) needs go(). No decision depends
// on when a tick arrives, so Chrome's throttled ticks, a strap's ticks and no ticks at all give the same result.
// Snapshots ('momentum-strength' v1) restore paused. Pure: no DOM, no timers, no copy (events carry ids and numbers).

import { Emitter } from '../core/emitter.js';
import { expandSteps } from '../core/strength.js';
import { exerciseById } from '../core/exercises.js';
import { effectiveHrZoneMethod, effectiveMaxHr } from '../core/settings.js';
import { hrZones, zoneOf } from '../ride/metrics.js';
import { summarizeStrength } from './strength-summary.js';

/** The engine's rules (seconds unless named otherwise; PLAN §3.12). */
export const STRENGTH_RULES = Object.freeze({
  lateSec: 2.5, switchSec: 5, leadInSec: 3, restExtraSec: 60, repIdleSec: 300, repIdleCountSec: 120,
  repAutoExtraSec: 5, awayToastSec: 10, stillThereSec: 600, autoFinishPausedSec: 3600,
  hrGate: Object.freeze([30, 240]),
  // 2.0 F3 additions (CONTRACT_CHANGES §5.13)
  undoSec: 6,             // Skip on a work set can be undone this long (wall clock)
  restartAfterSec: 3,     // Back in a timed set more than this far in restarts it
  countdownMinSec: 5,     // a get-ready, rest or switch at least this long ends in a 3-2-1 (no lead-in after it)
  restMaxSec: 600,        // ±15 s keeps a rest's time left within 0…600 s
  repSecDefault: 3,       // seconds per rep when an exercise has no tempo (the estimate's rule)
  hrFreshSec: 5,          // a strap reading older than this is not shown or recorded
  repsMax: 200,           // the "what you did" row's reps
});

/** Snapshot kind and version (kv 'activeStrength', PLAN §3.9). */
export const STRENGTH_SNAPSHOT_KIND = 'momentum-strength';
export const STRENGTH_SNAPSHOT_VERSION = 1;

/** Every event the engine emits. */
export const STRENGTH_EVENTS = Object.freeze(['state', 'step', 'set', 'away', 'complete', 'long-pause', 'idle']);

/** The engine's phases (stats().phase while a workout is loaded and started). */
export const STRENGTH_PHASES = Object.freeze(['prep', 'work', 'rest', 'switch', 'await', 'complete']);

/**
 * @typedef {{
 *   i: number, kind: 'prep'|'work'|'rest'|'switch', ex: string|null, mode: 'reps'|'time'|null,
 *   target: { reps: number|null, sec: number|null, kg: number|null, band: object|null }|null,
 *   set: number, sets: number, round: number, rounds: number, side: null|'L'|'R', block: number,
 *   blockKind: string, restKind: string|null, auto: boolean, sec: number|null, prev: object|null, last: boolean,
 *   first: boolean, lastSet: boolean, roundStart: boolean, exNo: number|null, flow?: true,
 * }} StepView  a step as stats() and the events describe it (auto: a rep set that ends on its own; flow: a rest between two
 *   stretches, yoga poses or Pilates moves)
 * @typedef {{
 *   state: 'idle'|'running'|'paused'|'finished', phase: 'prep'|'work'|'rest'|'switch'|'await'|'complete'|null,
 *   reason: string|null, index: number, count: number, workIndex: number, workCount: number, doneSets: number,
 *   step: StepView|null, remainingSec: number|null, elapsedSec: number, clockSec: number, workSec: number,
 *   restSec: number, pausedSec: number, plannedWorkSec: number, doneWorkSec: number, next: StepView|null,
 *   hr: { bpm: number, zone: number|null }|null, hidden: boolean,
 *   away: { gapSec: number, waiting: boolean, setsEnded: number, restsDone: number }|null,
 *   undo: { until: number }|null, at: number,
 *   activeSec: number, phaseSec: number|null, phaseElapsedSec: number, leadInSec: number,
 *   wait: 'start'|'done'|null, waitCause: 'away'|'autoNext'|'restore'|null, last: object|null,
 *   exerciseLeft: number, exNo: number|null, exCount: number, leftSec: number, canBack: boolean, seq: number,
 *   tickAt: number|null, startedAt: number|null, pausedAt: number|null, autoNext: boolean, repSets: 'tap'|'auto',
 * }} StrengthStats  what the player reads every 250 ms (the first line is PLAN §3.12's; the rest CONTRACT_CHANGES
 *   §5.13's additions)
 */

const R = STRENGTH_RULES;
/** 3.6: a timed set's time left, as − / + leave it (an hour). */
const TIMED_MAX_SEC = 3600;
const SEC = 1000;
const LATE_MS = R.lateSec * SEC;
const UNDO_MS = R.undoSec * SEC;
const HR_FRESH_MS = R.hrFreshSec * SEC;
const KINDS = ['prep', 'work', 'rest', 'switch'];
const COUNTDOWNS = ['prep', 'rest', 'switch'];
const DONE = ['done', 'partial'];
const STATUSES = ['done', 'partial', 'skipped'];
const WAITS = ['start', 'done'];
const CAUSES = ['away', 'autoNext', 'restore'];
const MODES = ['tap', 'auto', 'time'];
const OWN_REST = [null, 'set', 'next'];   // the rest a skipped set takes with it (a round or block rest stays)

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const num = (v) => (isNum(v) ? v : null);
const posInt = (v) => (isNum(v) && v > 0 ? Math.round(v) : null);
const nonNeg = (v) => (isNum(v) && v >= 0 ? v : 0);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const oneOf = (v, list, fallback) => (list.includes(v) ? v : fallback);
const json = (v) => (v === undefined ? null : JSON.parse(JSON.stringify(v)));

// ---- steps --------------------------------------------------------------------------------------------------------

function cleanBand(band) {
  if (!isObj(band)) return null;
  const level = posInt(band.level);
  return level === null ? null : { ...json(band), level: clamp(level, 1, 5) };
}

function cleanTarget(raw, mode, sec) {
  const t = isObj(raw) ? raw : {};
  return {
    reps: mode === 'reps' ? posInt(t.reps) : null,
    sec: mode === 'time' ? posInt(t.sec) ?? posInt(sec) : null,
    kg: isNum(t.kg) && t.kg >= 0 ? t.kg : null,
    band: cleanBand(t.band),
    // a pair of dumbbells ("2 × 8 kg" through fmtLoad; the volume counts both), kept when the expansion says so
    ...(typeof t.pair === 'boolean' ? { pair: t.pair } : {}),
  };
}

function cleanStep(s) {
  if (!isObj(s) || !KINDS.includes(s.kind)) return null;
  const common = {
    block: Math.max(0, Math.round(num(s.block) ?? 0)),
    blockKind: typeof s.blockKind === 'string' ? s.blockKind : 'main',
    round: posInt(s.round) ?? 1,
    rounds: posInt(s.rounds) ?? 1,
    set: posInt(s.set) ?? 1,
    sets: posInt(s.sets) ?? 1,
  };
  if (s.kind !== 'work') {
    const sec = posInt(s.sec);
    if (s.kind === 'rest' && sec === null) return null;   // a rest of 0:00 never shows (straight on)
    return {
      kind: s.kind, sec: s.kind === 'switch' ? sec ?? R.switchSec : sec ?? 0, ex: null, mode: null, target: null,
      side: null, restKind: s.kind === 'rest' && typeof s.restKind === 'string' ? s.restKind : null, prev: null,
      last: false, ...common,
      // 2.6.0: an EMOM's rest lasts what is left of its minute
      ...(s.kind === 'rest' && posInt(s.fill) ? { fill: posInt(s.fill) } : {}),
      ...(s.kind === 'rest' && s.flow === true ? { flow: true } : {}),   // 4.17.0: between two stretches, yoga poses or Pilates moves
    };
  }
  if (typeof s.ex !== 'string' || !s.ex) return null;
  const mode = s.mode === 'time' ? 'time' : 'reps';
  const target = cleanTarget(s.target, mode, s.sec);
  if (mode === 'time' && target.sec === null) return null;
  if (mode === 'reps' && target.reps === null) target.reps = 1;
  return {
    kind: 'work', ex: s.ex, mode, sec: posInt(s.sec), target,
    side: s.side === 'L' || s.side === 'R' ? s.side : null, restKind: null,
    prev: isObj(s.prev) || Array.isArray(s.prev) ? json(s.prev) : null, last: s.last === true, ...common,
    // the expansion's index of the item in its block (strength.expandSteps); normalizeSteps numbers the others
    item: Number.isInteger(s.item) && s.item >= 0 ? s.item : null,
    ...(s.alone === true ? { alone: true } : {}),   // 4.17.0: a rep set that ends on its own whatever repSets says
    // 2.6.0: an EMOM's minute (slot, its number of its count), an AMRAP's time (cap, seconds)
    ...(s.slot === true ? { slot: true, slotNo: posInt(s.slotNo) ?? 1, slotCount: posInt(s.slotCount) ?? 1 } : {}),
    ...(posInt(s.cap) ? { cap: posInt(s.cap) } : {}),
  };
}

const sameSet = (a, b) => a.ex === b.ex && a.block === b.block && a.round === b.round && a.set === b.set;

/**
 * The engine's own copy of expandSteps()'s queue (CONTRACT_CHANGES §5.13): invalid steps and 0:00 rests dropped, a
 * get-ready step first (its length is the run's prepSec, 0 = none), a 5 s switch between the two sides of every
 * per-side set (between rep sides it only plays while rep sets end on their own: `repPair`), the items of each block
 * numbered (`item`: the expansion's index in the block when it gives one, else counted in order; `exNo`) and the
 * first work step of every round after the first marked (`roundStart`).
 * @param {unknown} raw
 * @returns {object[]}
 */
export function normalizeSteps(raw) {
  const list = [];
  for (const s of Array.isArray(raw) ? raw : []) {
    const step = cleanStep(s);
    if (!step) continue;
    if (step.kind === 'prep' && list.length > 0) continue;   // get-ready only comes first
    if (step.kind === 'switch') {
      const prev = list[list.length - 1];
      if (!prev || prev.kind !== 'work' || prev.side !== 'L') continue;   // a switch sits between two sides
    }
    if (step.kind === 'work' && step.side === 'R') {
      const prev = list[list.length - 1];
      if (prev?.kind === 'work' && prev.side === 'L' && sameSet(prev, step)) {
        list.push({ kind: 'switch', sec: R.switchSec, ex: null, mode: null, target: null, side: null, restKind: null,
          prev: null, last: false, block: step.block, blockKind: step.blockKind, round: step.round, rounds: step.rounds,
          set: step.set, sets: step.sets });
      }
    }
    list.push(step);
  }
  if (list[0]?.kind !== 'prep') {
    const first = list[0];
    list.unshift({ kind: 'prep', sec: 0, ex: null, mode: null, target: null, side: null, restKind: null, prev: null,
      last: false, block: first?.block ?? 0, blockKind: first?.blockKind ?? 'main', round: 1, rounds: 1, set: 1,
      sets: 1 });
  }
  // a switch whose next step is not the same set's right side is dropped
  const out = list.filter((s, k) => {
    if (s.kind !== 'switch') return true;
    const a = list[k - 1];
    const b = list[k + 1];
    return a?.kind === 'work' && b?.kind === 'work' && a.side === 'L' && b.side === 'R' && sameSet(a, b);
  });
  const blockItems = new Map();
  let lastKey = null;
  let item = -1;
  out.forEach((s, i) => {
    const given = s.kind === 'work' && Number.isInteger(s.item) ? s.item : null;
    s.i = i;
    s.repPair = false;
    s.roundStart = false;
    s.item = null;
    // 4.17.0: between two sides that always end alone it always plays
    if (s.kind === 'switch') s.repPair = out[i - 1].mode === 'reps' && out[i + 1].mode === 'reps' && !out[i - 1].alone;
    if (s.kind !== 'work') return;
    const key = `${s.block}:${s.round}`;
    if (key !== lastKey) {
      item = -1;
      if (s.round > 1) s.roundStart = true;
      lastKey = key;
    }
    if (s.side !== 'R' && (s.set === 1 || item < 0)) item += 1;
    s.item = given ?? Math.max(0, item);
    blockItems.set(s.block, Math.max(blockItems.get(s.block) ?? 0, s.item + 1));
  });
  const offsets = new Map();
  let total = 0;
  for (const b of [...blockItems.keys()].sort((x, y) => x - y)) {
    offsets.set(b, total);
    total += blockItems.get(b);
  }
  for (const s of out) s.exNo = s.kind === 'work' ? offsets.get(s.block) + s.item + 1 : null;
  return out;
}

function exCountOf(steps) {
  return steps.reduce((m, s) => (s.kind === 'work' ? Math.max(m, s.exNo ?? 0) : m), 0);
}

function cleanOptions(o) {
  const d = isObj(o) ? o : {};
  const prep = num(d.prepSec);
  const sw = num(d.switchSec);
  return {
    prepSec: prep === null ? 10 : clamp(Math.round(prep), 0, 60),
    autoNext: d.autoNext !== false,
    repSets: d.repSets === 'auto' ? 'auto' : 'tap',
    switchSec: sw === null || sw <= 0 ? R.switchSec : clamp(Math.round(sw), 3, 30),   // 3.4 the pause between two sides
  };
}

function emptyTime() {
  return { clockSec: 0, prepSec: 0, switchSec: 0, restSec: 0, excessSec: 0, idleExcessSec: 0, pausedSec: 0 };
}

function emptyPos() {
  return {
    index: 0, phase: null, phaseSec: null, remaining: null, elapsed: 0, leadIn: 0, workDone: 0, t0: null,
    wait: null, cause: null, mode: null, idleRun: 0, dropped: [], sets: [], log: [], seg: null,
    // rest or waiting no set's `rest` holds ({ taken, plan }): the set logged next keeps it as restBefore
    before: null,
  };
}

// ---- the recorder ---------------------------------------------------------------------------------------------------

/**
 * Strength recorder: load() a workout, start(), call tick() every 250 ms, setHidden() from the page's visibility, read
 * stats(). Events (delivered once the call that caused them has finished changing state):
 * 'state' { state, prev, reason, at, hidden } (reason 'start' · 'manual' · 'idle' · 'restore' · 'finish' ·
 *   'auto-finish' · 'discard' · 'load') ·
 * 'step' { index, phase, step, next, leadIn, started, cont, by, wait, cause, state, hidden, seq, at } (a step or phase
 *   begins; `started`: the work's own time begins now — `cont`: it goes on after a pause's or an Undo's 3-2-1; `by`
 *   'auto' · 'user' · 'return') ·
 * 'set' { set, at, fixed?, removed? } · 'away' { gapSec, hidden, restsDone, setsEnded, waiting, at } (once per hidden
 *   spell, at its end, and once per visible stall) · 'complete' { at, clockSec, activeSec, workSec, hidden } ·
 * 'long-pause' { sec, at } (600 and 3600 s into a pause: app.js finishes the workout at 3600) · 'idle' { at, phase }.
 */
export class StrengthRecorder extends Emitter {
  #now;
  #expand;
  #tempoOf;
  #summarize;
  #state = 'idle';
  #hidden = false;
  #run = null;
  #spell = null;        // the open away spell: { since, hidden, restsDone, setsEnded }
  #away = null;         // what the waiting screen shows after an away
  #undo = null;         // { until, pos } — Skip on a work set, undone within 6 s
  #hrBuf = [];          // strap readings not yet sampled, oldest first: [{ at, bpm }]
  #hrLast = null;       // the newest strap reading
  #zones = null;
  #idx = null;          // the run's derived numbers and its step views (#index)
  #workAdj = null;      // 3.6 { run, index, to }: the timed set − / + changed last, and the length it was given
  #outbox = [];
  #flushing = false;

  /**
   * @param {{ now?: () => number, expand?: Function, tempoOf?: (ex: string, workout: object|null) => object|null,
   *   summarize?: Function }} [opts] now: the clock (epoch ms); expand: strength.expandSteps (tests inject their own);
   *   tempoOf: the seconds per rep phase of an exercise (default: the catalogue's tempo, or your own exercise's); summarize:
   *   strength-summary.summarizeStrength
   */
  constructor({ now = Date.now, expand = expandSteps, tempoOf = null, summarize = summarizeStrength } = {}) {
    super();
    this.#now = typeof now === 'function' ? now : Date.now;
    this.#expand = typeof expand === 'function' ? expand : expandSteps;
    this.#tempoOf = typeof tempoOf === 'function' ? tempoOf : (ex, w) => (exerciseById(ex)
      ?? (Array.isArray(w?.exercises) ? w.exercises.find((x) => x?.id === ex) : null))?.tempo ?? null;
    this.#summarize = typeof summarize === 'function' ? summarize : summarizeStrength;
  }

  // ---- read-only state --------------------------------------------------------------------------------------------

  /** @returns {'idle'|'running'|'paused'|'finished'} */
  get state() { return this.#state; }

  /** Whether the page is hidden as far as the engine knows (setHidden). */
  get hidden() { return this.#hidden; }

  /** Epoch ms of the Start tap, null before. */
  get startedAt() { return this.#run?.startedAt ?? null; }

  /** The workout loaded (a copy), or null. */
  get workout() { return this.#run ? json(this.#run.workout) : null; }

  /** The engine's queue (a copy; CONTRACT_CHANGES §5.13), [] when nothing is loaded. */
  get steps() { return this.#run ? json(this.#run.steps) : []; }

  /** The set entries so far (copies, in step order). */
  get sets() { return this.#run ? json(this.#run.pos.sets) : []; }

  /** The run's options { prepSec, autoNext, repSets, switchSec }. */
  get options() { return this.#run ? { ...this.#run.opts } : cleanOptions({}); }

  // ---- loading and the clock --------------------------------------------------------------------------------------

  /**
   * Load a workout (not while one runs): expands its steps (strength.expandSteps) with the defaults (settings.strength).
   * @param {object} workout a StrengthWorkout
   * @param {{ equipment?: object|null, defaults?: object, prev?: Record<string, object[]>, profile?: object|null }}
   *   [opts] profile: settings.profile (heart-rate zones, the summary's calories)
   * @returns {boolean} false when a workout runs or there is nothing to play
   */
  load(workout, { equipment = null, defaults = {}, prev = {}, profile = null } = {}) {
    if (this.#isActive() || !isObj(workout)) return false;
    const opts = cleanOptions(defaults);
    let raw;
    try {
      // the expansion gets every default the caller passed (restSetSec …), with these three as the engine reads them
      raw = this.#expand(workout, { equipment, defaults: { ...(isObj(defaults) ? defaults : {}), ...opts }, prev });
    } catch (err) {
      console.error('[strength] expanding the workout failed', err);
      return false;
    }
    const steps = normalizeSteps(raw);
    if (!steps.some((s) => s.kind === 'work')) return false;
    const prevState = this.#state;
    this.#clear();
    this.#run = {
      workout: json(workout), steps, profile: isObj(profile) ? json(profile) : null, opts,
      expandedRepSets: opts.repSets, exCount: exCountOf(steps), startedAt: null, cursor: null, completeAt: null,
      seq: 0, pos: emptyPos(), time: emptyTime(), pause: null, hr: { t: [], hr: [] },
    };
    this.#zones = null;
    if (prevState !== 'idle') {
      this.#fire('state', { state: 'idle', prev: prevState, reason: 'load', at: this.#clock(), hidden: this.#hidden });
    }
    this.#flush();
    return true;
  }

  /**
   * Change the run's options while it is loaded or running (the Workout options sheet; CONTRACT_CHANGES §5.13):
   * `autoNext` from now on, `repSets` from the next rep set (one already running keeps its way), `prepSec` while the
   * get-ready has not ended; 3.4 `switchSec` from the next switch between two sides (one under way takes it now).
   * @param {{ autoNext?: boolean, repSets?: 'tap'|'auto', prepSec?: number, switchSec?: number }} patch
   * @returns {boolean}
   */
  setOptions(patch = {}) {
    const run = this.#run;
    if (!run || !isObj(patch) || this.#state === 'finished') return false;
    this.#advanceTo(this.#clock());
    const o = run.opts;
    const p = run.pos;
    this.#idx?.desc.clear();   // the step views show the options
    if (typeof patch.autoNext === 'boolean') o.autoNext = patch.autoNext;
    if (patch.repSets === 'tap' || patch.repSets === 'auto') {
      o.repSets = patch.repSets;
      if (p.phase === 'await' && p.wait === 'start') {
        p.mode = this.#modeOf(run.steps[p.index]);
        p.phaseSec = p.mode === 'tap' ? null : this.#durationOf(run.steps[p.index]);
        p.remaining = p.phaseSec;
      }
    }
    if (isNum(patch.prepSec) && patch.prepSec >= 0) {
      o.prepSec = clamp(Math.round(patch.prepSec), 0, 60);
      if (p.phase === 'prep' && this.#isActive()) {
        p.phaseSec = o.prepSec;
        p.remaining = Math.max(0, o.prepSec - p.elapsed);
        if (p.remaining === 0) this.#enter(p.index + 1, run.cursor, { by: 'user' });
      }
    }
    if (isNum(patch.switchSec) && patch.switchSec > 0) {   // 3.4
      o.switchSec = clamp(Math.round(patch.switchSec), 3, 30);
      run.steps.forEach((s, k) => { if (s.kind === 'switch' && k >= p.index) s.sec = o.switchSec; });
      this.#idx = null;   // the planned lengths changed
      if (p.phase === 'switch' && this.#isActive()) {
        p.phaseSec = o.switchSec;
        p.remaining = Math.max(0, o.switchSec - p.elapsed);
        if (p.remaining === 0) this.#enter(p.index + 1, run.cursor, { by: 'user' });
      }
    }
    // a timed set that only waited for "Move on by itself" goes once it is back on
    if (o.autoNext && this.#state === 'running' && p.phase === 'await' && p.wait === 'start' && p.cause === 'autoNext'
      && !this.#hidden) {
      this.#beginWork(p.index, run.cursor, { leadIn: R.leadInSec, by: 'user' });
    }
    this.#flush();
    return true;
  }

  /** Start the loaded workout (get-ready first). @returns {boolean} */
  start() {
    const run = this.#run;
    if (!run || this.#state !== 'idle' || run.startedAt !== null) return false;
    const now = this.#clock();
    run.startedAt = now;
    run.cursor = now;
    this.#state = 'running';
    this.#fire('state', { state: 'running', prev: 'idle', reason: 'start', at: now, hidden: this.#hidden });
    this.#enter(0, now, { by: 'user' });
    this.#flush();
    return true;
  }

  /** Pause (manual; 'idle' after 300 s without a tap). @param {string} [reason] @returns {boolean} */
  pause(reason = 'manual') {
    this.#advanceTo(this.#clock());
    const ok = this.#state === 'running' && this.#run.pos.phase !== 'complete';   // a complete workout has no clock
    if (ok) this.#pauseAt(this.#run.cursor, oneOf(reason, ['manual', 'idle'], 'manual'));
    this.#flush();
    return ok;
  }

  /** Resume; a timed set (or a rep set that ends on its own) gets a 3-2-1 first. @returns {boolean} */
  resume() {
    this.#advanceTo(this.#clock());
    const run = this.#run;
    if (this.#state !== 'paused') {
      this.#flush();
      return false;
    }
    const from = run.pause.reason;
    // a workout that became complete during the pause (Skip this exercise on the paused sheet) was paused until then;
    // one restored complete (the app closed on its "Workout done") ended at completeAt: no pause after that
    run.time.pausedSec += this.#pauseSoFar();
    run.pause = null;
    this.#state = 'running';
    const p = run.pos;
    p.idleRun = 0;
    this.#fire('state', { state: 'running', prev: 'paused', reason: 'manual', from, at: run.cursor,
      hidden: this.#hidden });
    if (p.phase === 'work' && p.mode !== 'tap') {
      if (this.#hidden) this.#toAwait('away', run.cursor);
      else {
        p.leadIn = R.leadInSec;
        run.seq += 1;
        this.#fireStep(run.cursor, { by: 'user' });
      }
    } else if (p.phase === 'await' && p.wait === 'start' && p.cause === 'autoNext' && run.opts.autoNext) {
      this.#beginWork(p.index, run.cursor, { leadIn: R.leadInSec, by: 'user' });   // the option came back on meanwhile
    }
    this.#flush();
    return true;
  }

  // ---- the rider's taps -------------------------------------------------------------------------------------------

  /**
   * Done on a rep set (reps default to the target), or Done early on a timed set (the seconds held); during a lead-in
   * it starts the set now; on a timed set that waits after its time ("Time · tap Done") it moves on.
   * @param {{ reps?: number, sec?: number, kg?: number|null, band?: object|null }} [what]
   * @returns {boolean}
   */
  completeSet(what = {}) {
    this.#advanceTo(this.#clock());
    const run = this.#run;
    const w = isObj(what) ? what : {};
    let ok = false;
    if (this.#state === 'running') {
      const p = run.pos;
      const step = run.steps[p.index];
      if (p.phase === 'work' && p.leadIn > 0) {
        p.leadIn = 0;
        if (this.#hidden) this.#toAwait('away', run.cursor);
        else this.#workStarted(run.cursor, 'user');
        ok = true;
      } else if (p.phase === 'work') {
        const entry = step.mode === 'time' ? this.#timedEntry(step, w) : this.#repEntry(step, w);
        const logged = this.#logWork({ ...entry, away: false, at: run.cursor });
        this.#carryLoad(logged, w);
        this.#enter(p.index + 1, run.cursor, { by: 'user' });
        ok = true;
      } else if (p.phase === 'await' && p.wait === 'done') {
        const entry = this.#entryOf(p.index);
        if (entry && (w.sec !== undefined || w.kg !== undefined || w.band !== undefined)) {
          this.#applyFix(entry, { sec: w.sec, kg: w.kg, band: w.band });
          this.#fire('set', { set: json(entry), at: run.cursor, fixed: true });
        }
        this.#enter(p.index + 1, run.cursor, { by: 'user' });
        ok = true;
      } else if (p.phase === 'await' && p.wait === 'start') {
        ok = this.#go();
      }
    }
    if (ok) this.#touched();
    this.#flush();
    return ok;
  }

  /** Start a work step waiting in 'await' (the waiting screen's Start). @returns {boolean} */
  go() {
    this.#advanceTo(this.#clock());
    const ok = this.#state === 'running' && this.#go();
    if (ok) this.#touched();
    this.#flush();
    return ok;
  }

  /**
   * Work → 'skipped' (drops its own rest; a round or block rest still comes; Undo for 6 s); a rest, get-ready or side
   * switch → ends now (a set after it gets its 3-2-1; 4.17.0 atOnce: the rest counted already); a timed set that waits
   * after its time → moves on.
   * @param {{ atOnce?: boolean }} [how]
   * @returns {boolean}
   */
  skip({ atOnce = false } = {}) {
    const now = this.#clock();
    this.#advanceTo(now);
    const run = this.#run;
    let ok = false;
    if (this.#state === 'running') {
      const p = run.pos;
      if (COUNTDOWNS.includes(p.phase)) {
        this.#enter(p.index + 1, run.cursor, { by: 'user', fromCountdown: atOnce === true });
        ok = true;
      } else if (p.phase === 'await' && p.wait === 'done') {
        this.#enter(p.index + 1, run.cursor, { by: 'user' });
        ok = true;
      } else if (p.phase === 'work' || p.phase === 'await') {
        const before = json(p);
        this.#dropOwnRest(p.index);
        this.#logSkipped(p.index, run.cursor);
        this.#enter(p.index + 1, run.cursor, { by: 'user' });
        this.#touched();
        this.#undo = { until: now + UNDO_MS, pos: before };
        this.#flush();
        return true;
      }
    }
    if (ok) this.#touched();
    this.#flush();
    return ok;
  }

  /** Within 6 s of skipping a work set: back to that set, as it was. @returns {boolean} */
  undoSkip() {
    const now = this.#clock();
    this.#advanceTo(now);
    const u = this.#undo;
    const run = this.#run;
    if (!u || now > u.until || !this.#isActive()) {
      this.#flush();
      return false;
    }
    this.#undo = null;
    let lostPlan = 0;
    for (const entry of run.pos.sets) {
      if (u.pos.sets.some((e) => e.i === entry.i)) continue;
      lostPlan += nonNeg(entry.restPlan);
      this.#fire('set', { set: json(entry), at: run.cursor, removed: true });
    }
    // the rest taken since the skip was held by the sets the Undo takes away: the set logged next keeps it
    const lost = heldRest(run.pos) - heldRest(u.pos);
    if (run.pos.seg?.owner === null) lostPlan += nonNeg(run.pos.seg.plan);
    run.pos = u.pos;
    if (lost > 0) this.#holdBefore(lost, lostPlan);
    run.seq += 1;
    this.#leaveComplete();   // an Undo from the end: the skipped set is back
    const p = run.pos;
    if (this.#state === 'running' && p.phase === 'work' && p.mode !== 'tap' && p.t0 !== null) {
      if (this.#hidden) this.#toAwait('away', run.cursor);
      else p.leadIn = R.leadInSec;   // a 3-2-1 before the set goes on
    }
    p.idleRun = 0;
    this.#away = null;
    this.#fireStep(run.cursor, { by: 'user' });
    this.#flush();
    return true;
  }

  /**
   * The remaining sets of this exercise in its block — every round (the paused sheet's "Skip this exercise"; Undo for
   * 6 s like Skip): the current work step (or, during a get-ready, rest or switch, the next one) and the later work
   * steps of the same exercise, each logged as skipped with its own rest dropped.
   * @returns {number} the sets skipped (a per-side set counts once)
   */
  skipExercise() {
    const now = this.#clock();
    this.#advanceTo(now);
    const run = this.#run;
    if (!this.#isActive()) {
      this.#flush();
      return 0;
    }
    const p = run.pos;
    const target = this.#exerciseTarget();
    if (!target) {
      this.#flush();
      return 0;
    }
    const before = json(p);
    const keys = new Set();
    for (const j of target.steps) {
      const s = run.steps[j];
      keys.add(`${s.round}:${s.set}`);
      this.#dropOwnRest(j);
      this.#logSkipped(j, run.cursor);
      if (j !== p.index) this.#drop(j);
    }
    if (target.current) this.#enter(p.index + 1, run.cursor, { by: 'user' });
    this.#touched();
    this.#undo = { until: now + UNDO_MS, pos: before };
    this.#flush();
    return keys.size;
  }

  /**
   * Back: a rest (or a switch) → the set just done; a work step → the previous work set; a timed set more than 3 s
   * in (or one waiting after its time) → restart it. Disabled on the first set.
   * @returns {boolean}
   */
  back() {
    this.#advanceTo(this.#clock());
    const run = this.#run;
    let ok = false;
    if (this.#state === 'running') {
      const p = run.pos;
      if (p.phase === 'work' && p.mode !== 'tap' && p.leadIn === 0 && p.workDone > R.restartAfterSec) {
        this.#beginWork(p.index, run.cursor, { leadIn: R.leadInSec, by: 'user' });
        ok = true;
      } else if (p.phase === 'await' && p.wait === 'done') {
        this.#unlog(p.index, run.cursor);
        this.#beginWork(p.index, run.cursor, { leadIn: R.leadInSec, by: 'user' });
        ok = true;
      } else {
        const k = this.#backTarget();
        if (k >= 0) {
          this.#unlog(k, run.cursor);
          this.#undrop(k);
          this.#undropOwnRest(k);
          // a wait no set holds (a set waiting for Start after a restore, or after a lead-in that ended while away)
          // stays rest: the set logged next keeps it (restBefore), as the rest of the set taken back does
          this.#segClose();
          this.#leaveComplete();   // Back from the end: the workout is not complete any more
          const mode = this.#modeOf(run.steps[k]);
          this.#beginWork(k, run.cursor, { leadIn: mode === 'tap' ? 0 : R.leadInSec, by: 'user' });
          ok = true;
        }
      }
    }
    if (ok) this.#touched();
    this.#flush();
    return ok;
  }

  /**
   * ±15 on the current rest, its time left kept to 0…600 s; −15 with 15 s or less left ends the rest.
   * @param {number} sec
   * @returns {boolean}
   */
  addRest(sec) {
    this.#advanceTo(this.#clock());
    const run = this.#run;
    let ok = false;
    const d = isNum(sec) ? Math.round(sec) : 0;
    if (this.#state === 'running' && run.pos.phase === 'rest' && d !== 0) {
      const p = run.pos;
      if (d < 0 && p.remaining <= -d) {
        this.#enter(p.index + 1, run.cursor, { by: 'user' });
      } else {
        const next = clamp(p.remaining + d, 0, R.restMaxSec);
        const applied = next - p.remaining;
        p.remaining = next;
        p.phaseSec += applied;
        if (p.seg) {
          p.seg.plan = Math.max(0, p.seg.plan + applied);
          const owner = p.seg.owner === null ? null : this.#entryOf(p.seg.owner);
          if (owner) owner.restPlan = p.seg.plan;
        }
        if (next === 0) this.#enter(p.index + 1, run.cursor, { by: 'user' });
      }
      ok = true;
    }
    this.#flush();
    return ok;
  }

  /**
   * 3.4: what keepRest() would do now — the rest showing was planned `from` s (its step), ±15 s made it `to` s, and
   * `count` later rests are planned `from` s too — or null (no rest running, not changed, an EMOM's minute, or no
   * later rest like it).
   * @returns {{ from: number, to: number, count: number }|null}
   */
  restKeep() {
    const run = this.#run;
    const p = run?.pos;
    if (!run || this.#state !== 'running' || p.phase !== 'rest') return null;
    const step = run.steps[p.index];
    const from = step?.kind === 'rest' && !step.fill ? step.sec : null;
    const to = isNum(p.phaseSec) ? Math.round(p.phaseSec) : null;
    if (!isNum(from) || !isNum(to) || to <= 0 || to === from) return null;
    let count = 0;
    for (let k = p.index + 1; k < run.steps.length; k += 1) {
      const s = run.steps[k];
      if (s.kind === 'rest' && !s.fill && s.sec === from) count += 1;
    }
    return count > 0 ? { from, to, count } : null;
  }

  /**
   * 3.4 "Keep it": the rest showing, changed with −15 s / +15 s, sets the rest of the workout — every later rest
   * planned as long as this one was (restKeep's `from`) now lasts its new length, and so does this rest's own step,
   * so a further change asks again. The steps travel in the snapshot, so a resumed workout keeps it.
   * @returns {number} the later rests changed (0: nothing to keep)
   */
  keepRest() {
    this.#advanceTo(this.#clock());
    const run = this.#run;
    const k = this.restKeep();
    let n = 0;
    if (k) {
      const p = run.pos;
      for (let j = p.index + 1; j < run.steps.length; j += 1) {
        const s = run.steps[j];
        if (s.kind === 'rest' && !s.fill && s.sec === k.from) {
          s.sec = k.to;
          n += 1;
        }
      }
      run.steps[p.index].sec = k.to;
      this.#idx = null;   // the planned lengths changed (time left)
    }
    this.#flush();
    return n;
  }

  /**
   * 3.6 (ARCHITECTURE §10 D52): ±N s on the timed set under way, as addRest() on a rest — its time left kept to
   * 1…3600 s and its planned length (phaseSec, the countdown's ring) following; −N with N s or less left ends it as
   * Done early does (the seconds held). The set's step keeps its planned seconds (workKeep()'s `from`). Not in an
   * EMOM, whose minute holds the set and its rest.
   * @param {number} sec
   * @returns {boolean}
   */
  addWork(sec) {
    this.#advanceTo(this.#clock());
    const run = this.#run;
    const p = run?.pos;
    let ok = false;
    const d = isNum(sec) ? Math.round(sec) : 0;
    if (this.#state === 'running' && p.phase === 'work' && p.mode === 'time' && !(p.leadIn > 0) && p.t0 !== null
      && d !== 0 && !run.steps[p.index]?.slot) {
      if (d < 0 && p.remaining <= -d) {   // ends now, as Done early (the seconds held)
        const step = run.steps[p.index];
        const logged = this.#logWork({ ...this.#timedEntry(step, {}), away: false, at: run.cursor });
        this.#carryLoad(logged, {});
        this.#enter(p.index + 1, run.cursor, { by: 'user' });
        this.#touched();
      } else {   // as addRest(): the countdown and its ring follow at the next frame
        const next = clamp(p.remaining + d, 1, TIMED_MAX_SEC);
        p.phaseSec += next - p.remaining;
        p.remaining = next;
        this.#workAdj = { run, index: p.index, to: Math.round(p.phaseSec) };
      }
      ok = true;
    }
    this.#flush();
    return ok;
  }

  /**
   * 3.6: what keepWork() would do now — the timed set under way (or, in the rest after it, the set just done) was
   * planned `from` s (its step), − / + made it `to` s, and `count` later timed sets of the same exercise are planned
   * `from` s too — or null. The question waits for the rest: during a plank the hands are busy.
   * @returns {{ from: number, to: number, count: number, ex: string, index: number }|null}
   */
  workKeep() {
    const run = this.#run;
    const p = run?.pos;
    if (!run || this.#state !== 'running') return null;
    let i = -1;
    let to = null;
    if (p.phase === 'work' && p.mode === 'time') {
      i = p.index;
      to = p.phaseSec;
    } else if (p.phase === 'rest') {   // the set just done (the other side of it may stand between)
      const a = this.#workAdj;
      const set = a && a.run === run && a.index < p.index ? run.steps[a.index] : null;
      const sameSet = (s) => s.kind !== 'work' || (s.block === set.block && s.item === set.item
        && s.round === set.round && s.set === set.set);
      if (set && run.steps.slice(a.index + 1, p.index).every(sameSet)) {
        i = a.index;
        to = a.to;
      }
    }
    const step = run.steps[i];
    const from = step?.kind === 'work' && step.mode === 'time' && isNum(step.target?.sec) ? step.target.sec : null;
    const len = isNum(to) ? Math.round(to) : null;
    if (!isNum(from) || !isNum(len) || len <= 0 || len === from) return null;
    let count = 0;   // the sets still to come
    for (let k = p.index + 1; k < run.steps.length; k += 1) {
      const s = run.steps[k];
      if (s.kind === 'work' && s.ex === step.ex && s.mode === 'time' && s.target?.sec === from) count += 1;
    }
    return count > 0 ? { from, to: len, count, ex: step.ex, index: i } : null;
  }

  /**
   * 3.6 "Keep it": the timed set changed with − / + sets the next ones — every later timed set of that exercise
   * planned as long as this one was now lasts its new length. A set under way takes it too (a further change asks
   * again); a set already done keeps what it was planned. The steps travel in the snapshot, so a resumed workout
   * keeps it.
   * @returns {number} the later sets changed (0: nothing to keep)
   */
  keepWork() {
    this.#advanceTo(this.#clock());
    const run = this.#run;
    const k = this.workKeep();
    let n = 0;
    if (k) {
      for (let j = run.pos.index + 1; j < run.steps.length; j += 1) {
        const s = run.steps[j];
        if (s.kind === 'work' && s.ex === k.ex && s.mode === 'time' && s.target?.sec === k.from) {
          s.target = { ...s.target, sec: k.to };
          n += 1;
        }
      }
      if (k.index === run.pos.index) run.steps[k.index].target = { ...run.steps[k.index].target, sec: k.to };
      this.#workAdj = null;
      this.#idx = null;   // the planned lengths changed (time left)
    }
    this.#flush();
    return n;
  }

  /**
   * The rest / waiting screen's "what you did" row, on the set logged last (done: false or 0 reps = skipped). A changed
   * weight or band carries to the later sets of that exercise in this workout.
   * @param {{ reps?: number, sec?: number, kg?: number|null, band?: object|null, done?: boolean }} what
   * @returns {object|null} the set as it is now
   */
  fixLast(what) {
    this.#advanceTo(this.#clock());
    const run = this.#run;
    const p = run?.pos;
    const entry = p && this.#isActive() ? this.#entryOf(p.log[p.log.length - 1]) : null;
    if (!entry || !isObj(what)) {
      this.#flush();
      return null;
    }
    this.#applyFix(entry, what);
    this.#carryLoad(entry, what);
    this.#fire('set', { set: json(entry), at: run.cursor, fixed: true });
    this.#flush();
    return json(entry);
  }

  /**
   * The away rule: true on hidden, freeze and pagehide; false on visible and resume (the pending seconds are processed
   * as hidden first).
   * @param {boolean} hidden
   * @param {number} [now] epoch ms
   */
  setHidden(hidden, now = this.#clock()) {
    const h = hidden === true;
    const at = isNum(now) ? now : this.#clock();
    this.#advanceTo(at);
    if (h && !this.#hidden) {
      this.#hidden = true;
      this.#spell = { since: at, hidden: true, restsDone: 0, setsEnded: 0 };
    } else if (!h && this.#hidden) {
      this.#hidden = false;
      this.#returned(at);
    }
    this.#flush();
  }

  /**
   * A strap reading, gated 30–240 bpm, kept at 1 Hz on the session clock (readings while hidden are kept).
   * @param {number} bpm
   * @param {number} [at] epoch ms (a stamp in the future counts as received now)
   */
  ingestHr(bpm, at) {
    const v = Number(bpm);
    if (!isNum(v) || v < R.hrGate[0] || v > R.hrGate[1]) return;
    const now = this.#clock();
    const t = isNum(at) ? Math.min(at, now) : now;
    const r = { at: t, bpm: Math.round(v) };
    let k = this.#hrBuf.length;
    while (k > 0 && this.#hrBuf[k - 1].at > t) k -= 1;
    this.#hrBuf.splice(k, 0, r);
    if (this.#hrBuf.length > 600) this.#hrBuf.splice(0, this.#hrBuf.length - 600);
    if (!this.#hrLast || t >= this.#hrLast.at) this.#hrLast = r;
  }

  /**
   * Process every whole second whose end has passed (D5 cursor).
   * @param {number} [now] epoch ms
   * @returns {number} seconds processed
   */
  tick(now = this.#clock()) {
    const n = this.#advanceTo(isNum(now) ? now : this.#clock());
    this.#flush();
    return n;
  }

  // ---- outputs ----------------------------------------------------------------------------------------------------

  /** @returns {StrengthStats} */
  stats() {
    const now = this.#clock();
    const run = this.#run;
    if (!run) return this.#idleStats(now);
    const p = run.pos;
    const t = run.time;
    const idx = this.#index();
    const started = run.startedAt !== null;
    const paused = this.#state === 'paused';
    const pausedSec = t.pausedSec + (paused ? this.#pauseSoFar() : 0);
    const nextWork = started ? this.#nextWorkIndex(COUNTDOWNS.includes(p.phase) ? p.index : p.index + 1)
      : this.#nextWorkIndex(0);
    const posWork = p.phase === 'work' || p.phase === 'await' ? p.index : nextWork;
    const timed = p.phase === 'work' || COUNTDOWNS.includes(p.phase) || (p.phase === 'await' && p.wait === 'start');
    const current = started && p.phase !== 'complete' ? this.#describe(p.index, p.mode) : null;
    const next = this.#describe(nextWork);
    const lastEntry = this.#entryOf(p.log[p.log.length - 1]);
    const endAt = run.completeAt ?? run.cursor;
    let doneSets = 0;
    for (const e of p.sets) if (DONE.includes(e.status)) doneSets += 1;
    return {
      state: this.#state,
      phase: started ? p.phase : null,
      reason: paused ? run.pause.reason : null,
      index: p.index,
      count: run.steps.length,
      workIndex: posWork < 0 ? idx.work.length : idx.ordinal[posWork],
      workCount: idx.work.length,
      doneSets,
      step: current,
      remainingSec: started && timed ? p.remaining : null,
      elapsedSec: started ? Math.max(0, Math.round((endAt - run.startedAt) / SEC)) : 0,
      clockSec: t.clockSec,
      workSec: this.#workSecLive(),
      restSec: t.restSec,
      pausedSec,
      plannedWorkSec: idx.total,
      doneWorkSec: this.#doneWork(),
      next,
      hr: this.#hrNow(now),
      hidden: this.#hidden,
      away: this.#away ? { ...this.#away } : null,
      undo: this.#undo && now <= this.#undo.until ? { until: this.#undo.until } : null,
      at: now,
      activeSec: Math.max(0, t.clockSec - t.excessSec - t.idleExcessSec),
      phaseSec: started ? p.phaseSec : null,
      phaseElapsedSec: p.elapsed,
      leadInSec: p.leadIn,
      wait: p.wait,
      waitCause: p.cause,
      last: lastEntry ? copyEntry(lastEntry) : null,
      exerciseLeft: this.#exerciseTarget()?.sets ?? 0,
      exNo: current?.exNo ?? next?.exNo ?? null,
      exCount: run.exCount,
      leftSec: started ? this.#leftSec() : this.#leftFrom(0),
      // 2.6.0: an AMRAP's time left (null outside one, or before its first set began)
      capLeftSec: (() => {
        const s = run.steps[p.index];
        return s?.cap && p.capBlock === s.block && isNum(p.capAt) ? Math.max(0, s.cap - (t.clockSec - p.capAt)) : null;
      })(),
      canBack: this.#canBack(),
      seq: run.seq,
      tickAt: run.cursor,
      startedAt: run.startedAt,
      pausedAt: paused ? run.pause.at : null,
      autoNext: run.opts.autoNext,
      repSets: run.opts.repSets,
    };
  }

  /**
   * Finish: the record and its streams, or null when no set is done ("Nothing to save yet"). A trailing pause is not
   * part of the workout (endedAt = the pause's start); an open set is not logged, though its counted work seconds are
   * work (`openWorkSec`). The run carries the clock's explicit totals (the stats() the player read: clock, active,
   * work, rest, get-ready, switch, elapsed and paused seconds), which the summary uses and the record keeps
   * (`strength.totals`), so the saved summary is the live one.
   * @param {{ autoFinished?: boolean, kind?: 'strength'|'cardio', profile?: object|null,
   *   metOf?: (ex: string) => number|null }} [opts]
   * @returns {{ record: object, streams: object|null, snapshot: object, run: object }|null} snapshot: before the
   *   finish (a save error restores it); run: what summarizeStrength was given
   */
  finish({ autoFinished = false, kind = 'strength', profile = undefined, metOf = undefined } = {}) {
    const now = this.#clock();
    this.#advanceTo(now);
    const run = this.#run;
    if (!this.#isActive() || !run.pos.sets.some((e) => DONE.includes(e.status))) {
      this.#flush();
      return null;
    }
    const snapshot = this.snapshot();
    const prev = this.#state;
    const p = run.pos;
    const t = run.time;
    const endedAt = run.completeAt ?? (prev === 'paused' ? run.pause.at : run.cursor);
    // a pause before the end is part of the workout (it became complete while paused); one after it is not
    const pausedSec = t.pausedSec + (prev === 'paused' ? Math.max(0, (endedAt - run.pause.at) / SEC) : 0);
    // an open set is not logged, but the work seconds it counted are work, as the player showed them
    const openWorkSec = p.phase === 'work' && p.leadIn === 0 ? p.workDone : 0;
    const workSec = this.#workSecLive();
    this.#segClose();
    const sets = json(p.sets);
    const hr = run.hr.t.length ? json(run.hr) : null;
    // the explicit totals are the clock's — the very numbers stats() gave the player — and summarizeStrength uses them
    // (time in a set before Skip, a rest abandoned by Back and an open set count as they were counted live)
    const input = {
      startedAt: run.startedAt, endedAt, pausedSec, workout: json(run.workout), steps: json(run.steps),
      sets, hr, elapsedSec: Math.max(0, Math.round((endedAt - run.startedAt) / SEC)), clockSec: t.clockSec,
      workSec, openWorkSec,
      restSec: t.restSec, activeSec: Math.max(0, t.clockSec - t.excessSec - t.idleExcessSec), prepSec: t.prepSec,
      switchSec: t.switchSec, autoFinished: autoFinished === true, kind: kind === 'cardio' ? 'cardio' : 'strength',
    };
    const prof = profile !== undefined ? profile : run.profile;
    let summary = null;
    try {
      summary = this.#summarize(input, { profile: prof ?? null, rpe: null, ...(metOf ? { metOf } : {}) });
    } catch (err) {
      console.error('[strength] summary failed', err);
    }
    // cross-kind code reads summary.movingSec and workSec: without a usable summary, the engine's own totals
    if (!isObj(summary)) summary = fallbackSummary(input);
    const record = buildRecord(input, summary, { autoFinished: autoFinished === true });
    this.#state = 'finished';
    this.#undo = null;
    this.#away = null;
    this.#fire('state', { state: 'finished', prev, reason: autoFinished ? 'auto-finish' : 'finish', at: now,
      hidden: this.#hidden });
    this.#flush();
    return { record, streams: hr ? { t: [...hr.t], hr: [...hr.hr] } : null, snapshot, run: input };
  }

  /** Drop the workout without saving. @returns {object|null} the snapshot before the discard (Undo) */
  discard() {
    this.#advanceTo(this.#clock());
    if (!this.#isActive()) {
      this.#flush();
      return null;
    }
    const snap = this.snapshot();
    const prev = this.#state;
    this.#clear();
    this.#fire('state', { state: 'idle', prev, reason: 'discard', at: this.#clock(), hidden: this.#hidden });
    this.#flush();
    return snap;
  }

  /**
   * The snapshot for kv 'activeStrength' (PLAN §3.9; a pure read — tick() first for an up-to-date one), or null when no
   * workout runs. JSON-safe.
   * @returns {object|null}
   */
  snapshot() {
    const run = this.#run;
    if (!run || !this.#isActive()) return null;
    const p = run.pos;
    const t = run.time;
    return {
      kind: STRENGTH_SNAPSHOT_KIND, v: STRENGTH_SNAPSHOT_VERSION, savedAt: this.#clock(),
      state: this.#state, startedAt: run.startedAt, cursorSec: Math.round((run.cursor - run.startedAt) / SEC),
      workout: json(run.workout), steps: json(run.steps), profile: json(run.profile),
      autoNext: run.opts.autoNext, repSets: run.opts.repSets, prepSec: run.opts.prepSec, switchSec: run.opts.switchSec,
      expandedRepSets: run.expandedRepSets,
      index: p.index, phase: p.phase, phaseSec: p.phaseSec, phaseElapsedSec: p.elapsed, remainingSec: p.remaining,
      leadInSec: p.leadIn, workDoneSec: p.workDone, t0: p.t0, wait: p.wait, waitCause: p.cause, mode: p.mode,
      idleRunSec: p.idleRun, dropped: [...p.dropped], sets: json(p.sets),
      log: [...p.log], seg: p.seg ? { ...p.seg } : null, before: p.before ? { ...p.before } : null,
      clockSec: t.clockSec, pausedSec: t.pausedSec, time: { ...t },
      pausedAt: run.pause?.at ?? null, pauseReason: run.pause?.reason ?? null, completeAt: run.completeAt,
      seq: run.seq, hidden: this.#hidden, awaySince: this.#spell?.since ?? null, hr: json(run.hr),
      slotAt: p.slotAt ?? null, capAt: p.capAt ?? null, capBlock: p.capBlock ?? null,   // 2.6.0
    };
  }

  /**
   * Restore a snapshot, always paused (reason 'restore'): a rest keeps its remaining time, a timed set (or a rep set
   * that ends on its own) comes back in 'await' with its full time, an open rep set comes back open. The time between
   * the snapshot and now is part of the pause; the pause clock (long-pause events) restarts now.
   * @param {object} snap
   * @param {{ now?: number }} [opts]
   * @returns {boolean}
   */
  loadSnapshot(snap, { now } = {}) {
    const at = isNum(now) ? now : this.#clock();
    const run = runFromSnapshot(snap, at);
    if (!run) return false;
    const prev = this.#state;
    this.#clear();
    this.#run = run;
    this.#state = 'paused';
    this.#zones = null;
    this.#fire('state', { state: 'paused', prev, reason: 'restore', restored: true, at, hidden: this.#hidden });
    this.#flush();
    return true;
  }

  /**
   * A recorder restored from a snapshot, or null when it is unusable.
   * @param {object} snap
   * @param {{ now?: () => number, expand?: Function, tempoOf?: Function, summarize?: Function }} [opts]
   * @returns {StrengthRecorder|null}
   */
  static restore(snap, { now = Date.now, ...rest } = {}) {
    const rec = new StrengthRecorder({ now, ...rest });
    return rec.loadSnapshot(snap, { now: now() }) ? rec : null;
  }

  // ---- private: plumbing ------------------------------------------------------------------------------------------

  #clock() {
    const t = this.#now();
    return isNum(t) ? t : Date.now();
  }

  #isActive() {
    return this.#state === 'running' || this.#state === 'paused';
  }

  #fire(type, payload) {
    this.#outbox.push([type, payload]);
  }

  /** Deliver queued events in order; a nested call (from a listener) leaves them to the running loop. */
  #flush() {
    if (this.#flushing) return;
    this.#flushing = true;
    try {
      while (this.#outbox.length) {
        const [type, payload] = this.#outbox.shift();
        this.emit(type, payload);
      }
    } finally {
      this.#flushing = false;
    }
  }

  #clear() {
    this.#run = null;
    this.#state = 'idle';
    this.#undo = null;
    this.#away = null;
    this.#zones = null;
    this.#idx = null;
    if (!this.#hidden) this.#spell = null;
  }

  #idleStats(at) {
    return {
      state: this.#state, phase: null, reason: null, index: 0, count: 0, workIndex: 0, workCount: 0, doneSets: 0,
      step: null, remainingSec: null, elapsedSec: 0, clockSec: 0, workSec: 0, restSec: 0, pausedSec: 0,
      plannedWorkSec: 0, doneWorkSec: 0, next: null, hr: this.#hrNow(at), hidden: this.#hidden, away: null, undo: null,
      at, activeSec: 0, phaseSec: null, phaseElapsedSec: 0, leadInSec: 0, wait: null, waitCause: null, last: null,
      exerciseLeft: 0, exNo: null, exCount: 0, leftSec: 0, canBack: false, seq: 0, tickAt: null, startedAt: null,
      pausedAt: null, autoNext: true, repSets: 'tap',
    };
  }

  /**
   * The seconds of the pause in force that belong to the workout: up to now, or up to the end when the workout
   * became complete during it (a pause that began after the end, as in a restored "Workout done", counts 0).
   */
  #pauseSoFar() {
    const run = this.#run;
    if (!run?.pause) return 0;
    const until = run.completeAt === null ? run.cursor : Math.min(run.cursor, run.completeAt);
    return Math.max(0, (until - run.pause.at) / SEC);
  }

  /**
   * Back or an Undo takes a complete workout back to a set: its clock stood still since the end, so that time counts
   * as paused (running; while paused the pause in force already holds it).
   */
  #leaveComplete() {
    const run = this.#run;
    if (run.completeAt === null) return;
    if (this.#state === 'running') run.time.pausedSec += Math.max(0, (run.cursor - run.completeAt) / SEC);
    run.completeAt = null;
  }

  /** Any tap on the run: the idle clock restarts, the waiting screen and an old Undo are gone. */
  #touched() {
    if (this.#run) this.#run.pos.idleRun = 0;
    this.#away = null;
    this.#undo = null;
  }

  // ---- private: steps ---------------------------------------------------------------------------------------------

  #modeOf(step) {
    if (!step || step.kind !== 'work') return null;
    if (step.mode === 'time') return 'time';
    return step.alone || this.#run.opts.repSets === 'auto' ? 'auto' : 'tap';
  }

  #repSec(ex) {
    let tempo = null;
    try {
      tempo = this.#tempoOf(ex, this.#run?.workout ?? null);
    } catch {
      tempo = null;
    }
    if (!isObj(tempo)) return R.repSecDefault;
    const s = nonNeg(tempo.down) + nonNeg(tempo.up) + nonNeg(tempo.hold);
    return s > 0 ? s : R.repSecDefault;
  }

  /**
   * The run's derived numbers, built once per run (load, restore): planned work per step (seconds, or reps × tempo),
   * how long a rep set that ends on its own runs (its expanded seconds, else reps × tempo + 5 s), the work steps in
   * order, prefix sums of planned work, suffix sums of planned lengths for either way of running rep sets, the next work
   * step of the same exercise in its block, and a cache of the step views stats() and the events hand out.
   */
  #index() {
    const run = this.#run;
    if (this.#idx && this.#idx.run === run) return this.#idx;
    const steps = run.steps;
    const n = steps.length;
    const planned = new Array(n).fill(0);
    const autoDur = new Array(n).fill(0);
    const ordinal = new Array(n + 1).fill(0);
    const work = [];
    for (let i = 0; i < n; i += 1) {
      const s = steps[i];
      ordinal[i] = work.length;
      if (s.kind !== 'work') continue;
      work.push(i);
      if (s.mode === 'time') {
        planned[i] = s.target.sec;
        autoDur[i] = s.target.sec;
        continue;
      }
      const perRep = this.#repSec(s.ex);
      planned[i] = Math.round(s.target.reps * perRep);
      autoDur[i] = (s.alone || run.expandedRepSets === 'auto') && isNum(s.sec) && s.sec > 0 ? s.sec
        : Math.max(1, Math.round(s.target.reps * perRep)) + R.repAutoExtraSec;
    }
    ordinal[n] = work.length;
    const prefix = new Array(n + 1).fill(0);
    for (let i = 0; i < n; i += 1) prefix[i + 1] = prefix[i] + planned[i];
    /** A step's planned length (the get-ready at 0 is the run's prepSec, added apart). */
    const dur = (i, auto) => {
      const s = steps[i];
      if (s.kind === 'work') return s.mode === 'time' ? s.target.sec : auto || s.alone ? autoDur[i] : planned[i];
      if (s.kind === 'prep') return i === 0 ? 0 : s.sec;
      if (s.kind === 'switch') return s.repPair && !auto ? 0 : s.sec || R.switchSec;
      return s.sec;
    };
    const suffix = { tap: new Array(n + 1).fill(0), auto: new Array(n + 1).fill(0) };
    for (let i = n - 1; i >= 0; i -= 1) {
      suffix.tap[i] = suffix.tap[i + 1] + dur(i, false);
      suffix.auto[i] = suffix.auto[i + 1] + dur(i, true);
    }
    const sameNext = new Array(n).fill(-1);
    const seen = new Map();
    for (let k = work.length - 1; k >= 0; k -= 1) {
      const i = work[k];
      const key = `${steps[i].block}|${steps[i].ex}`;
      sameNext[i] = seen.get(key) ?? -1;
      seen.set(key, i);
    }
    this.#idx = {
      run, planned, autoDur, ordinal, work, prefix, total: prefix[n], suffix, dur, sameNext, desc: new Map(),
    };
    return this.#idx;
  }

  /** How long a timed or auto-ending work step runs: its seconds, or reps × tempo + 5 s. */
  #durationOf(step) {
    if (step.mode === 'time') return step.target.sec;
    return this.#index().autoDur[step.i];
  }

  #countdownSec(step) {
    if (step.kind === 'prep') return step.i === 0 ? this.#run.opts.prepSec : step.sec;
    if (step.kind === 'switch') return step.sec || R.switchSec;
    // 2.6.0: an EMOM's rest is what is left of the minute that began with its set (1 s at least)
    const p = this.#run.pos;
    if (step.fill && isNum(p.slotAt)) return Math.max(1, step.fill - (this.#run.time.clockSec - p.slotAt));
    return step.sec;
  }

  /** A step the queue goes past: dropped, a get-ready of 0, a switch between rep sides while rep sets wait for Done. */
  #passedOver(j) {
    const run = this.#run;
    const s = run.steps[j];
    if (!s || run.pos.dropped.includes(j)) return true;
    if (s.kind === 'prep') return this.#countdownSec(s) <= 0;
    if (s.kind === 'switch') return s.repPair && run.opts.repSets !== 'auto';
    return false;
  }

  #nextPlayable(from) {
    const steps = this.#run.steps;
    for (let j = Math.max(0, from); j < steps.length; j += 1) if (!this.#passedOver(j)) return j;
    return -1;
  }

  #nextWorkIndex(from) {
    const steps = this.#run.steps;
    for (let j = Math.max(0, from); j < steps.length; j += 1) {
      if (steps[j].kind === 'work' && !this.#run.pos.dropped.includes(j)) return j;
    }
    return -1;
  }

  /**
   * A step as stats() and the events show it (StepView, frozen and cached: read it, never change it). `mode`: the way
   * the current work step runs ('tap' · 'auto' · 'time'), when it already began; else the run's options decide.
   */
  #describe(i, mode = null) {
    const run = this.#run;
    const s = run.steps[i];
    if (!s) return null;
    const idx = this.#index();
    const m = s.kind === 'work' ? mode ?? this.#modeOf(s) : null;
    const key = `${i}:${m}`;
    const hit = s.fill ? null : idx.desc.get(key);   // 2.6.0: an EMOM rest's length changes with its minute
    if (hit) return hit;
    const base = {
      i, kind: s.kind, ex: s.ex, mode: s.mode, target: s.target ? json(s.target) : null, set: s.set, sets: s.sets,
      round: s.round, rounds: s.rounds, side: s.side, block: s.block, blockKind: s.blockKind, restKind: s.restKind,
      auto: false, sec: null, prev: s.prev ? json(s.prev) : null, last: s.last === true, first: false,
      lastSet: false, roundStart: s.roundStart === true, exNo: s.exNo ?? null,
      slotNo: s.slotNo ?? null, slotCount: s.slotCount ?? null, cap: s.cap ?? null,   // 2.6.0
      ...(s.flow ? { flow: true } : {}),   // 4.17.0
    };
    const view = s.kind !== 'work' ? { ...base, sec: this.#countdownSec(s) } : {
      ...base, auto: m === 'auto', sec: m === 'tap' ? null : this.#durationOf(s), first: s.set === 1,
      lastSet: s.sets > 1 && s.set === s.sets,
    };
    deepFreeze(view);
    if (!s.fill) idx.desc.set(key, view);
    return view;
  }

  #entryOf(i) {
    if (!isNum(i)) return null;
    return this.#run?.pos.sets.find((e) => e.i === i) ?? null;
  }

  #drop(j) {
    const d = this.#run.pos.dropped;
    if (!d.includes(j)) d.push(j);
  }

  #undrop(j) {
    const p = this.#run.pos;
    p.dropped = p.dropped.filter((x) => x !== j);
  }

  /** The steps after work step k up to the next work step that belong to it: a set's or an exercise's rest, a switch. */
  #dropOwnRest(k) {
    const steps = this.#run.steps;
    for (let j = k + 1; j < steps.length && steps[j].kind !== 'work'; j += 1) {
      const s = steps[j];
      if (s.kind === 'switch' || (s.kind === 'rest' && OWN_REST.includes(s.restKind))) this.#drop(j);
    }
  }

  /** A set done again (Back) gets its own rest back. */
  #undropOwnRest(k) {
    const steps = this.#run.steps;
    for (let j = k + 1; j < steps.length && steps[j].kind !== 'work'; j += 1) this.#undrop(j);
  }

  /**
   * What "Skip this exercise" takes: { steps, sets, current } or null — the current work step (or, during a get-ready,
   * rest or switch, the next one) and the later work steps of the same exercise in its block, every round.
   */
  #exerciseTarget() {
    const run = this.#run;
    if (!run || run.startedAt === null) return null;
    const p = run.pos;
    if (p.phase === 'complete' || !p.phase) return null;
    const idx = this.#index();
    let first;
    let current = false;
    if (p.phase === 'work' || (p.phase === 'await' && p.wait === 'start')) {
      first = p.index;
      current = true;
    } else if (p.phase === 'await') {
      first = idx.sameNext[p.index];   // a set waiting for Done after its time: the later sets
    } else {
      first = this.#nextWorkIndex(p.index + 1);
    }
    if (first < 0 || run.steps[first]?.kind !== 'work') return null;
    const list = [];
    const keys = new Set();
    for (let j = first; j >= 0; j = idx.sameNext[j]) {
      if (p.dropped.includes(j) || (j !== p.index && this.#entryOf(j))) continue;
      list.push(j);
      keys.add(`${run.steps[j].round}:${run.steps[j].set}`);
    }
    return list.length ? { steps: list, sets: keys.size, current } : null;
  }

  /** The work step Back goes to: before a work step, or the last one up to a get-ready, rest, switch or the end. */
  #backTarget() {
    const run = this.#run;
    const p = run.pos;
    if (p.phase === 'prep' || !p.phase) return -1;
    const idx = this.#index();
    const n = run.steps.length;
    const before = p.phase === 'work' || p.phase === 'await' ? idx.ordinal[p.index]
      : idx.ordinal[Math.min(p.index + 1, n)];
    return before > 0 ? idx.work[before - 1] : -1;
  }

  #canBack() {
    const run = this.#run;
    if (this.#state !== 'running') return false;
    const p = run.pos;
    if (p.phase === 'work' && p.mode !== 'tap' && p.leadIn === 0 && p.workDone > R.restartAfterSec) return true;
    if (p.phase === 'await' && p.wait === 'done') return true;
    return this.#backTarget() >= 0;
  }

  // ---- private: entering steps ------------------------------------------------------------------------------------

  /** Enter the first playable step at or after `from` (none left: complete). */
  #enter(from, at, ctx = {}) {
    const i = this.#nextPlayable(from);
    if (i < 0) {
      this.#complete(at);
      return;
    }
    const step = this.#run.steps[i];
    if (step.kind === 'work') this.#enterWork(i, at, ctx);
    else this.#enterCountdown(i, at);
  }

  #enterCountdown(i, at) {
    const run = this.#run;
    const p = run.pos;
    const step = run.steps[i];
    const sec = this.#countdownSec(step);
    Object.assign(p, {
      index: i, phase: step.kind, phaseSec: sec, remaining: sec, elapsed: 0, leadIn: 0, workDone: 0, t0: null,
      wait: null, cause: null, mode: null, idleRun: 0,
    });
    if (step.kind === 'rest' && !p.seg) p.seg = { owner: null, taken: 0, plan: sec, excess: 0 };
    run.seq += 1;
    this.#fireStep(at, { by: 'auto' });
  }

  /**
   * The start decision of a work step (the away rule and "Move on by itself"). With "Move on by itself" off a timed
   * set waits for Start only after a rest that ended by itself (`afterRest`); after the get-ready, a side switch or
   * another set it starts by itself (UX §7.37).
   */
  #enterWork(i, at, { by = 'auto', away = false, fromCountdown = false, afterRest = false } = {}) {
    const run = this.#run;
    const mode = this.#modeOf(run.steps[i]);
    const auto = by === 'auto';
    if (this.#hidden || (auto && away)) {
      this.#enterAwait(i, at, 'away', mode);
      return;
    }
    if (auto && afterRest && mode === 'time' && !run.opts.autoNext) {
      this.#enterAwait(i, at, 'autoNext', mode);
      return;
    }
    this.#beginWork(i, at, { leadIn: mode !== 'tap' && !fromCountdown ? R.leadInSec : 0, by });
  }

  #enterAwait(i, at, cause, mode) {
    const run = this.#run;
    const p = run.pos;
    const dur = mode === 'tap' ? null : this.#durationOf(run.steps[i]);
    Object.assign(p, {
      index: i, phase: 'await', phaseSec: dur, remaining: dur, elapsed: 0, leadIn: 0, workDone: 0, t0: null,
      wait: 'start', cause, mode, idleRun: 0,
    });
    if (!p.seg) p.seg = { owner: null, taken: 0, plan: 0, excess: 0 };
    run.seq += 1;
    this.#fireStep(at, { by: 'auto' });
  }

  /** A work step begins (its rest segment ends); with no lead-in its own time begins at once. */
  #beginWork(i, at, { leadIn = 0, by = 'auto' } = {}) {
    const run = this.#run;
    const p = run.pos;
    const step = run.steps[i];
    const mode = this.#modeOf(step);
    if (this.#hidden) {
      // the away rule holds for every way into a work step: while hidden it waits (the rest before it goes on)
      this.#enterAwait(i, at, 'away', mode);
      return;
    }
    this.#segClose();
    // 2.6.0: an EMOM's minute begins with its set (its left side); an AMRAP's time with its first set
    if (step.slot && step.side !== 'R') p.slotAt = run.time.clockSec;
    if (step.cap && p.capBlock !== step.block) Object.assign(p, { capBlock: step.block, capAt: run.time.clockSec });
    const dur = mode === 'tap' ? null : this.#durationOf(step);
    Object.assign(p, {
      index: i, phase: 'work', phaseSec: dur, remaining: dur, elapsed: 0, leadIn: mode === 'tap' ? 0 : leadIn,
      workDone: 0, t0: null, wait: null, cause: null, mode, idleRun: 0,
    });
    run.seq += 1;
    if (p.leadIn > 0) this.#fireStep(at, { by });
    else this.#workStarted(at, by);
  }

  /** The work's own time begins (or, after a pause's or an Undo's 3-2-1, goes on: `cont`). */
  #workStarted(at, by) {
    const run = this.#run;
    const p = run.pos;
    if (p.t0 !== null) {
      this.#fireStep(at, { by, started: true, cont: true });
      return;
    }
    p.t0 = run.time.clockSec;
    this.#fireStep(at, { by, started: true });
  }

  /** The current work step stops and waits for Start (it was not running yet, or the page went away first). */
  #toAwait(cause, at) {
    const run = this.#run;
    const p = run.pos;
    const dur = p.mode === 'tap' ? null : this.#durationOf(run.steps[p.index]);
    Object.assign(p, {
      phase: 'await', phaseSec: dur, remaining: dur, elapsed: 0, leadIn: 0, workDone: 0, t0: null, wait: 'start',
      cause, idleRun: 0,
    });
    if (!p.seg) p.seg = { owner: null, taken: 0, plan: 0, excess: 0 };
    run.seq += 1;
    this.#fireStep(at, { by: 'auto' });
  }

  #go() {
    const run = this.#run;
    const p = run.pos;
    if (this.#hidden || p.phase !== 'await') return false;
    if (p.wait === 'done') {
      this.#enter(p.index + 1, run.cursor, { by: 'user' });
      return true;
    }
    const mode = this.#modeOf(run.steps[p.index]);
    this.#beginWork(p.index, run.cursor, { leadIn: mode === 'tap' ? 0 : R.leadInSec, by: 'user' });
    return true;
  }

  #complete(at) {
    const run = this.#run;
    const p = run.pos;
    Object.assign(p, {
      index: run.steps.length, phase: 'complete', phaseSec: null, remaining: null, elapsed: 0, leadIn: 0,
      workDone: 0, t0: null, wait: null, cause: null, mode: null, idleRun: 0,
    });
    run.completeAt = at;
    run.seq += 1;
    this.#fireStep(at, { by: 'auto' });
    const t = run.time;
    this.#fire('complete', { at, clockSec: t.clockSec, activeSec: Math.max(0, t.clockSec - t.excessSec - t.idleExcessSec),
      workSec: this.#workSecLive(), hidden: this.#hidden });
  }

  #fireStep(at, { by = 'auto', started = false, cont = false } = {}) {
    const run = this.#run;
    const p = run.pos;
    const step = p.phase === 'complete' ? null : this.#describe(p.index, p.mode);
    this.#fire('step', {
      index: p.index, phase: p.phase, step,
      next: this.#describe(this.#nextWorkIndex(COUNTDOWNS.includes(p.phase) ? p.index : p.index + 1)),
      leadIn: p.leadIn, started, cont, by, wait: p.wait, cause: p.cause, state: this.#state, hidden: this.#hidden,
      seq: run.seq, at,
    });
  }

  // ---- private: sets ----------------------------------------------------------------------------------------------

  #repEntry(step, w) {
    const reps = isNum(w.reps) ? clamp(Math.round(w.reps), 0, R.repsMax) : step.target.reps;
    return {
      status: reps > 0 ? 'done' : 'skipped', reps, sec: this.#run.pos.workDone,
      kg: w.kg !== undefined ? num(w.kg) : step.target.kg,
      band: w.band !== undefined ? cleanBand(w.band) : step.target.band,
    };
  }

  #timedEntry(step, w) {
    const held = this.#run.pos.workDone;
    const sec = isNum(w.sec) ? clamp(Math.round(w.sec), 0, held) : held;
    return {
      status: sec <= 0 ? 'skipped' : sec >= step.target.sec ? 'done' : 'partial', reps: null, sec,
      kg: w.kg !== undefined ? num(w.kg) : step.target.kg,
      band: w.band !== undefined ? cleanBand(w.band) : step.target.band,
    };
  }

  /**
   * Log the current work step (or step `i`): the entry replaces any earlier one of that step; its rest begins. The
   * current step's entry also takes the rest or waiting before it that no earlier set holds (`restBefore`).
   */
  #logWork({ status, reps, sec, kg, band, away, at }, i = this.#run.pos.index) {
    const run = this.#run;
    const p = run.pos;
    const step = run.steps[i];
    const now = run.time.clockSec;
    const entry = {
      i, ex: step.ex, block: step.block, item: step.item ?? null, round: step.round, set: step.set, sets: step.sets,
      side: step.side, mode: step.mode, target: json(step.target), reps: step.mode === 'reps' ? reps ?? null : null,
      sec: Math.max(0, Math.round(sec ?? 0)), kg: kg ?? null, band: band ?? null, status, away: away === true,
      t0: i === p.index && p.t0 !== null ? p.t0 : now, t1: now, rest: 0, restPlan: null,
    };
    if (step.mode === 'time' && entry.reps !== null) entry.reps = null;
    const k = p.sets.findIndex((e) => e.i === i);
    if (k >= 0) {
      const [old] = p.sets.splice(k, 1);
      if (p.seg?.owner === i) p.seg = null;
      this.#holdRestOf(old);   // whatever rest the replaced entry held stays counted
    }
    let at2 = p.sets.length;
    while (at2 > 0 && p.sets[at2 - 1].i > i) at2 -= 1;
    p.sets.splice(at2, 0, entry);
    p.log = p.log.filter((x) => x !== i);
    if (i === p.index) {
      // the "what you did" row edits the set logged last: the one the rider was on, never a later set that "Skip this
      // exercise" logged as skipped ahead of time
      p.log.push(i);
      this.#segClose();   // a step skipped while it waited ends the rest before it
      this.#giveBefore(entry);
      this.#segOpen(i);
    }
    this.#fire('set', { set: json(entry), at });
    return entry;
  }

  #logSkipped(i, at) {
    const p = this.#run.pos;
    const step = this.#run.steps[i];
    return this.#logWork({ status: 'skipped', reps: step.mode === 'reps' ? 0 : null, sec: 0, kg: step.target.kg,
      band: step.target.band, away: false, at }, i);
  }

  #unlog(i, at) {
    const p = this.#run.pos;
    const k = p.sets.findIndex((e) => e.i === i);
    if (k < 0) return;
    const [entry] = p.sets.splice(k, 1);
    p.log = p.log.filter((x) => x !== i);
    if (p.seg?.owner === i) p.seg = null;   // its rest so far is the entry's `rest` (kept up to date every second)
    this.#holdRestOf(entry);   // Back: the rest it held is abandoned, not undone — the set logged next keeps it
    this.#fire('set', { set: json(entry), at, removed: true });
  }

  #applyFix(entry, what) {
    const w = isObj(what) ? what : {};
    if (entry.mode === 'reps') {
      if (isNum(w.reps)) entry.reps = clamp(Math.round(w.reps), 0, R.repsMax);
      if (w.done === false) entry.reps = 0;
      if (w.done === true && !(entry.reps > 0)) entry.reps = entry.target.reps;
      entry.status = entry.reps > 0 ? 'done' : 'skipped';
    } else {
      if (isNum(w.sec)) entry.sec = clamp(Math.round(w.sec), 0, 3600);
      if (w.done === false) entry.sec = 0;
      if (w.done === true && !(entry.sec > 0)) entry.sec = entry.target.sec;
      entry.status = entry.sec <= 0 ? 'skipped' : entry.sec >= entry.target.sec ? 'done' : 'partial';
    }
    if (w.kg !== undefined) entry.kg = num(w.kg);
    if (w.band !== undefined) entry.band = cleanBand(w.band);
  }

  /** A changed weight or band carries to the later sets of the same exercise that are not logged yet. */
  #carryLoad(entry, what) {
    const w = isObj(what) ? what : {};
    if (w.kg === undefined && w.band === undefined) return;
    const run = this.#run;
    this.#idx?.desc.clear();   // the step views show the targets
    for (const s of run.steps) {
      if (s.kind !== 'work' || s.ex !== entry.ex || s.i <= entry.i || this.#entryOf(s.i)) continue;
      if (w.kg !== undefined) s.target.kg = num(w.kg);
      if (w.band !== undefined) s.target.band = cleanBand(w.band);
    }
  }

  // ---- private: rest segments (each rest counts up to its plan + 60 s of active time) -------------------------------

  /** The rest after work step i begins: its plan is the planned rests up to the next work step. */
  #segOpen(i) {
    const run = this.#run;
    let plan = 0;
    for (let j = i + 1; j < run.steps.length && run.steps[j].kind !== 'work'; j += 1) {
      if (run.steps[j].kind === 'rest' && !this.#passedOver(j)) plan += run.steps[j].sec;
    }
    run.pos.seg = { owner: i, taken: 0, plan, excess: 0 };
  }

  #segClose() {
    const p = this.#run.pos;
    const seg = p.seg;
    p.seg = null;
    if (!seg) return;
    const entry = seg.owner === null ? null : this.#entryOf(seg.owner);
    if (entry) {
      entry.rest = seg.taken;
      entry.restPlan = seg.plan;
      return;
    }
    // a rest or a wait no set holds (waiting after the get-ready, a rest whose set is gone): the next set keeps it
    this.#holdBefore(seg.taken, seg.plan);
  }

  /** Rest seconds no set holds (with their plan; 0 for a wait in 'await'), kept for the set logged next. */
  #holdBefore(taken, plan) {
    const p = this.#run.pos;
    if (!(taken > 0)) return;
    p.before = { taken: nonNeg(p.before?.taken) + taken, plan: nonNeg(p.before?.plan) + nonNeg(plan) };
  }

  /** The rest a removed entry held (after it, and before it) goes to the set logged next. */
  #holdRestOf(entry) {
    if (!entry) return;
    this.#holdBefore(nonNeg(entry.restBefore), nonNeg(entry.restBeforePlan));
    this.#holdBefore(nonNeg(entry.rest), nonNeg(entry.restPlan));
  }

  /** The set logged on the current step takes the rest held for it: `restBefore` (seconds), `restBeforePlan`. */
  #giveBefore(entry) {
    const p = this.#run.pos;
    const b = p.before;
    p.before = null;
    if (!b || !(b.taken > 0)) return;
    entry.restBefore = Math.round(b.taken);
    entry.restBeforePlan = Math.round(nonNeg(b.plan));
  }

  #restSecond() {
    const run = this.#run;
    const t = run.time;
    const p = run.pos;
    t.restSec += 1;
    if (!p.seg) p.seg = { owner: null, taken: 0, plan: 0, excess: 0 };
    const seg = p.seg;
    seg.taken += 1;
    if (seg.taken > seg.plan + R.restExtraSec) {
      seg.excess += 1;
      t.excessSec += 1;
    }
    const entry = seg.owner === null ? null : this.#entryOf(seg.owner);
    if (entry) {
      entry.rest = seg.taken;   // the set's rest so far (the snapshot and the "what you did" row read it)
      entry.restPlan = seg.plan;
    }
  }

  // ---- private: the clock -----------------------------------------------------------------------------------------

  /** Process every whole second whose end has passed. A visible stall counts as an away spell of its own. */
  #advanceTo(now) {
    const run = this.#run;
    if (!run || !this.#isActive() || !isNum(now)) return 0;
    const stall = !this.#hidden && this.#state === 'running' && run.pos.phase !== 'complete'
      && now - run.cursor > LATE_MS + SEC;
    if (stall) this.#spell = { since: run.cursor, hidden: false, restsDone: 0, setsEnded: 0 };
    let n = 0;
    while (run.cursor + SEC <= now) {
      if (this.#state === 'paused') {
        this.#pausedUntil(now);
        break;
      }
      if (this.#state !== 'running') break;
      if (run.pos.phase === 'complete') {
        run.cursor += Math.floor((now - run.cursor) / SEC) * SEC;
        break;
      }
      run.cursor += SEC;
      this.#second(run.cursor, now);
      n += 1;
    }
    if (stall) this.#stallEnded();
    this.#pruneHr();
    return n;
  }

  /** Seconds while paused: only the pause clock moves (bulk; the 10-minute and 60-minute marks fire once each). */
  #pausedUntil(now) {
    const run = this.#run;
    const k = Math.floor((now - run.cursor) / SEC);
    if (k <= 0) return;
    const pause = run.pause;
    const from = Math.round((run.cursor - pause.clockFrom) / SEC);
    run.cursor += k * SEC;
    for (const mark of [R.stillThereSec, R.autoFinishPausedSec]) {
      if (from < mark && from + k >= mark && !pause.fired.includes(mark)) {
        pause.fired.push(mark);
        this.#fire('long-pause', { sec: mark, at: pause.clockFrom + mark * SEC });
      }
    }
  }

  /**
   * One running second ending at e: it belongs to the phase it began in; what ends with it happens at e. `away`: the
   * page is hidden, or this second is processed more than 2.5 s after it ended (the away rule decides on it alone).
   */
  #second(e, now) {
    const run = this.#run;
    const p = run.pos;
    const t = run.time;
    const away = this.#hidden || now - e > LATE_MS;
    t.clockSec += 1;
    this.#sampleHr(e);
    if (this.#capUp()) {   // 2.6.0: an AMRAP's time is up — on to what follows it
      this.#endCap(e, away);
      return;
    }
    switch (p.phase) {
      case 'prep':
        t.prepSec += 1;
        this.#countdownSecond(e, away);
        break;
      case 'switch':
        t.switchSec += 1;
        this.#countdownSecond(e, away);
        break;
      case 'rest':
        this.#restSecond();
        this.#countdownSecond(e, away);
        break;
      case 'await':
        this.#restSecond();
        p.elapsed += 1;
        p.idleRun += 1;
        if (p.idleRun >= R.repIdleSec) this.#idlePause(e);
        // a rep set (Wait for Done) that waited only because nobody could see it (a visible stall) starts at the end of
        // the first second the rider can see
        else if (!away && p.wait === 'start' && p.mode === 'tap' && p.cause === 'away') {
          this.#beginWork(p.index, e, { leadIn: 0, by: 'return' });
        }
        break;
      case 'work':
        this.#workSecond(e, away);
        break;
      default:
        break;
    }
  }

  /** 2.6.0: the step on is an AMRAP's and its time is up. */
  #capUp() {
    const run = this.#run;
    const p = run.pos;
    const step = run.steps[p.index];
    return !!step?.cap && p.capBlock === step.block && isNum(p.capAt) && p.phase !== 'complete'
      && run.time.clockSec - p.capAt >= step.cap;
  }

  /** 2.6.0: an AMRAP ends: a timed set under way is kept as far as it went, an open rep set is not; then what follows
   * the block (its rest before the next block, or the end). */
  #endCap(e, away) {
    const run = this.#run;
    const p = run.pos;
    const step = run.steps[p.index];
    if (p.phase === 'work' && p.mode !== 'tap' && p.leadIn <= 0 && p.workDone > 0) {
      this.#logWork({ status: 'partial', reps: step.mode === 'reps' ? step.target.reps : null, sec: p.workDone,
        kg: step.target.kg, band: step.target.band, away, at: e });
    }
    let last = p.index;
    run.steps.forEach((s, j) => { if (s.kind === 'work' && s.block === step.block && j > last) last = j; });
    p.capAt = null;
    p.capBlock = step.block;
    this.#enter(last + 1, e, { by: 'auto', away, fromCountdown: false });
  }

  #countdownSecond(e, away) {
    const p = this.#run.pos;
    p.elapsed += 1;
    p.remaining -= 1;
    if (p.remaining > 0) return;
    if (away && this.#spell) this.#spell.restsDone += 1;
    const fromCountdown = p.phaseSec >= R.countdownMinSec;
    this.#enter(p.index + 1, e, { by: 'auto', away, fromCountdown, afterRest: p.phase === 'rest' });
  }

  #workSecond(e, away) {
    const run = this.#run;
    const p = run.pos;
    const t = run.time;
    if (p.leadIn > 0) {
      t.prepSec += 1;
      p.leadIn -= 1;
      if (p.leadIn > 0) return;
      if (away) this.#toAwait('away', e);   // nothing new starts while away, even after its lead-in
      else this.#workStarted(e, 'auto');
      return;
    }
    p.workDone += 1;
    p.elapsed += 1;
    if (p.mode === 'tap') {
      p.idleRun += 1;
      if (p.idleRun >= R.repIdleSec) {
        const cut = Math.min(p.workDone, R.repIdleSec - R.repIdleCountSec);
        p.workDone -= cut;
        t.idleExcessSec += cut;
        this.#idlePause(e);
      }
      return;
    }
    p.remaining -= 1;
    if (p.remaining > 0) return;
    const step = run.steps[p.index];
    if (away && this.#spell) this.#spell.setsEnded += 1;
    this.#logWork({ status: 'done', reps: step.mode === 'reps' ? step.target.reps : null, sec: p.workDone,
      kg: step.target.kg, band: step.target.band, away, at: e });
    if (p.mode === 'time' && !run.opts.autoNext && !away) {
      Object.assign(p, { phase: 'await', wait: 'done', cause: 'autoNext', idleRun: 0, remaining: 0, elapsed: 0 });
      run.seq += 1;
      this.#fireStep(e, { by: 'auto' });
      return;
    }
    this.#enter(p.index + 1, e, { by: 'auto', away, fromCountdown: false });
  }

  #pauseAt(at, reason) {
    const run = this.#run;
    run.pause = { at, reason, clockFrom: at, fired: [] };
    this.#state = 'paused';
    this.#fire('state', { state: 'paused', prev: 'running', reason, at, hidden: this.#hidden });
  }

  /** 300 s without a tap on an open rep set, or in 'await': the workout pauses (reason 'idle'). */
  #idlePause(e) {
    const phase = this.#run.pos.phase;
    this.#pauseAt(e, 'idle');
    this.#fire('idle', { at: e, phase });
  }

  /** Back from a hidden spell: a waiting rep set (Wait for Done) starts now; 'away' tells what happened meanwhile. */
  #returned(at) {
    const spell = this.#spell;
    this.#spell = null;
    const run = this.#run;
    if (!run || !this.#isActive() || !spell) return;
    const p = run.pos;
    if (this.#state === 'running' && p.phase === 'await' && p.wait === 'start' && p.mode === 'tap'
      && p.cause === 'away') {
      this.#beginWork(p.index, run.cursor, { leadIn: 0, by: 'return' });
    }
    this.#reportAway(spell, at, true);
  }

  /** A visible stall is reported on the engine's own second grid (the tick that ends it may come at any moment). */
  #stallEnded() {
    const spell = this.#spell;
    this.#spell = null;
    if (spell) this.#reportAway(spell, this.#run.cursor, false);
  }

  #reportAway(spell, at, hidden) {
    const p = this.#run.pos;
    const gapSec = Math.max(0, Math.round((at - spell.since) / SEC));
    const waiting = p.phase === 'await' && p.wait === 'start';
    this.#fire('away', { gapSec, hidden, restsDone: spell.restsDone, setsEnded: spell.setsEnded, waiting, at });
    if (waiting || spell.setsEnded > 0 || spell.restsDone > 0) {
      this.#away = { gapSec, waiting, setsEnded: spell.setsEnded, restsDone: spell.restsDone, at };
    }
  }

  // ---- private: heart rate ----------------------------------------------------------------------------------------

  #sampleHr(e) {
    const buf = this.#hrBuf;
    let k = -1;
    for (let j = 0; j < buf.length && buf[j].at < e; j += 1) k = j;
    if (k < 0) return;
    const r = buf[k];
    if (k > 0) buf.splice(0, k);
    if (e - r.at > HR_FRESH_MS) return;
    const run = this.#run;
    run.hr.t.push(run.time.clockSec - 1);
    run.hr.hr.push(r.bpm);
  }

  #pruneHr() {
    const run = this.#run;
    const keepFrom = (run?.cursor ?? this.#clock()) - HR_FRESH_MS;
    const buf = this.#hrBuf;
    let k = 0;
    while (k < buf.length - 1 && buf[k + 1].at <= keepFrom) k += 1;
    if (k > 0) buf.splice(0, k);
  }

  #hrNow(now) {
    const r = this.#hrLast;
    if (!r || now - r.at > HR_FRESH_MS || r.at > now) return null;
    return { bpm: r.bpm, zone: this.#zoneOf(r.bpm, now) };
  }

  #zoneOf(bpm, now) {
    const profile = this.#run?.profile;
    if (!isObj(profile)) return null;
    if (!this.#zones) {
      this.#zones = hrZones(effectiveMaxHr(profile, this.#run.startedAt ?? now), profile.restHr ?? null, effectiveHrZoneMethod(profile)) ?? [];
    }
    return this.#zones.length ? zoneOf(bpm, this.#zones) : null;
  }

  // ---- private: totals --------------------------------------------------------------------------------------------

  #workSecLive() {
    const p = this.#run.pos;
    let logged = 0;
    for (const e of p.sets) if (DONE.includes(e.status)) logged += nonNeg(e.sec);
    return logged + (p.phase === 'work' && p.leadIn === 0 ? p.workDone : 0);
  }

  /** The planned work behind the position (whatever became of it) and the current set's part: the header ring. */
  #doneWork() {
    const run = this.#run;
    const p = run.pos;
    if (run.startedAt === null) return 0;
    const idx = this.#index();
    const n = run.steps.length;
    let sum = idx.prefix[Math.min(p.index, n)];
    if (p.index < n && run.steps[p.index].kind === 'work') {
      if (p.phase === 'work') sum += Math.min(p.workDone, idx.planned[p.index]);
      else if (p.phase === 'await' && p.wait === 'done') sum += idx.planned[p.index];
    }
    return sum;
  }

  /** The planned lengths of the steps still to play from `from` on (a get-ready of the run's prepSec at 0). */
  #leftFrom(from) {
    const run = this.#run;
    const idx = this.#index();
    const auto = run.opts.repSets === 'auto';
    const n = run.steps.length;
    let sum = (auto ? idx.suffix.auto : idx.suffix.tap)[Math.min(Math.max(0, from), n)];
    for (const j of run.pos.dropped) if (j >= from) sum -= idx.dur(j, auto);
    if (from <= 0) sum += run.opts.prepSec;
    return sum;
  }

  #leftSec() {
    const run = this.#run;
    const p = run.pos;
    if (p.phase === 'complete') return 0;
    const idx = this.#index();
    let now = 0;
    if (COUNTDOWNS.includes(p.phase)) now = nonNeg(p.remaining);
    else if (p.phase === 'work') {
      now = p.leadIn + (p.mode === 'tap' ? Math.max(0, idx.planned[p.index] - p.workDone) : nonNeg(p.remaining));
    } else if (p.phase === 'await' && p.wait === 'start') {
      now = p.mode === 'tap' ? idx.planned[p.index] : this.#durationOf(run.steps[p.index]);
    }
    return now + this.#leftFrom(p.index + 1);
  }
}

/**
 * The rest seconds a position holds: every set's `rest` and `restBefore`, the rest kept for the next set, and an open
 * segment no set holds (an open segment of a logged set is already in its entry's `rest`).
 */
function heldRest(pos) {
  let n = nonNeg(pos?.before?.taken);
  for (const e of pos?.sets ?? []) n += nonNeg(e.rest) + nonNeg(e.restBefore);
  const seg = pos?.seg;
  if (seg && (seg.owner === null || !pos.sets.some((e) => e.i === seg.owner))) n += nonNeg(seg.taken);
  return n;
}

/** A set entry's copy (the record, stats().last). */
function copyEntry(e) {
  return {
    ...e, target: e.target ? { ...e.target, band: e.target.band ? { ...e.target.band } : null } : null,
    band: e.band ? { ...e.band } : null,
  };
}

function deepFreeze(v) {
  if (v && typeof v === 'object' && !Object.isFrozen(v)) {
    Object.freeze(v);
    for (const x of Object.values(v)) deepFreeze(x);
  }
  return v;
}

// ---- the record -----------------------------------------------------------------------------------------------------

/** A summary from the engine's totals alone (no calories, no load): only when summarizeStrength gave none. */
function fallbackSummary(input) {
  const done = input.sets.filter((e) => DONE.includes(e.status));
  return {
    elapsedSec: input.elapsedSec, movingSec: input.activeSec, pausedSec: input.pausedSec, workSec: input.workSec,
    restSec: input.restSec, sets: done.length, reps: done.reduce((a, e) => a + nonNeg(e.reps), 0), volumeKg: null,
    kcal: null, avgHr: null, maxHr: null, hrCoverage: null, hrZoneSecs: null, load: null, loadSource: null,
    weightKg: null, profileMaxHr: null, distanceM: null,
  };
}

/**
 * The clock's totals a strength record keeps (`strength.totals`), so its summary can be rebuilt from the record with
 * the numbers the player showed: elapsed, clock, paused, active, work, rest, get-ready and lead-in, switch seconds,
 * and the work seconds of an open set that was not logged.
 */
function totalsOf(input) {
  const keys = ['elapsedSec', 'clockSec', 'pausedSec', 'activeSec', 'workSec', 'restSec', 'prepSec', 'switchSec',
    'openWorkSec'];
  return Object.fromEntries(keys.map((k) => [k, Math.max(0, Math.round(nonNeg(input[k])))]));
}

/**
 * The saved record (PLAN §3.1): id 's' + startedAt — one workout, one id: app.js persistStrength keeps it as it is (no
 * "+1 ms on a collision"), so a workout saved twice (a crash after the write, then recovery's Save) stays one record —
 * schema 3, the sets as run and the clock's totals.
 */
function buildRecord(input, summary, { autoFinished }) {
  const s = isObj(summary) ? summary : {};
  const kind = input.kind;
  const record = {
    id: `s${input.startedAt}`, kind, schema: 3, startedAt: input.startedAt, endedAt: input.endedAt, name: null,
    notes: '', rpe: null, source: 'timer', device: null,
    // the formula the summary used when it says (summarizeStrength's kcalSource), else a strap's average means Keytel
    sources: { hr: input.hr ? 'strap' : null,
      kcal: s.kcalSource === 'hr' || s.kcalSource === 'met' ? s.kcalSource
        : input.hr && isNum(s.avgHr) && isNum(s.kcal) ? 'hr' : 'met' },
    summary: json(s),
    goal: null, combo: null, plan: null, laps: [], achievements: [], autoFinished,
  };
  if (kind === 'cardio') {
    const plannedSec = input.steps.filter((x) => x.kind === 'work').reduce((a, x) => a + (x.target?.sec ?? 0), 0);
    record.cardio = { v: 1, plannedSec, goal: null };
  } else {
    record.strength = { v: 1, workout: input.workout, sets: input.sets, totals: totalsOf(input) };
  }
  return record;
}

// ---- snapshots --------------------------------------------------------------------------------------------------------

function cleanEntry(e, steps) {
  if (!isObj(e) || !Number.isInteger(e.i) || e.i < 0 || e.i >= steps.length || steps[e.i].kind !== 'work') return null;
  const step = steps[e.i];
  const out = {
    i: e.i, ex: step.ex, block: step.block, item: step.item ?? null, round: step.round, set: step.set, sets: step.sets,
    side: step.side, mode: step.mode, target: isObj(e.target) ? json(e.target) : json(step.target),
    reps: step.mode === 'reps' && isNum(e.reps) && e.reps >= 0 ? Math.min(R.repsMax, Math.round(e.reps)) : null,
    sec: isNum(e.sec) ? Math.max(0, Math.round(e.sec)) : 0, kg: num(e.kg), band: cleanBand(e.band),
    status: oneOf(e.status, STATUSES, 'done'), away: e.away === true, t0: nonNeg(e.t0), t1: nonNeg(e.t1),
    rest: nonNeg(e.rest), restPlan: isNum(e.restPlan) ? Math.max(0, e.restPlan) : null,
  };
  if (isNum(e.restBefore) && e.restBefore > 0) {
    out.restBefore = Math.round(e.restBefore);
    out.restBeforePlan = Math.round(nonNeg(e.restBeforePlan));
  }
  return out;
}

function cleanSeg(seg, steps) {
  if (!isObj(seg)) return null;
  const owner = Number.isInteger(seg.owner) && seg.owner >= 0 && seg.owner < steps.length ? seg.owner : null;
  return { owner, taken: nonNeg(seg.taken), plan: nonNeg(seg.plan), excess: nonNeg(seg.excess) };
}

/** The rest a snapshot kept for the next set ({ taken, plan }), or null. */
function cleanBefore(b) {
  return isObj(b) && isNum(b.taken) && b.taken > 0 ? { taken: b.taken, plan: nonNeg(b.plan) } : null;
}

/** A run continuing a snapshot, paused at `now`; null when the snapshot is unusable. */
function runFromSnapshot(snap, now) {
  if (!isObj(snap) || snap.kind !== STRENGTH_SNAPSHOT_KIND || snap.v !== STRENGTH_SNAPSHOT_VERSION) return null;
  if (!isNum(snap.startedAt) || !Array.isArray(snap.steps)) return null;
  const steps = normalizeSteps(snap.steps);
  if (steps.length !== snap.steps.length || !steps.some((s) => s.kind === 'work')) return null;
  // keep any load carried forward
  steps.forEach((s, k) => {
    const raw = snap.steps[k];
    if (s.kind === 'work' && isObj(raw?.target)) s.target = cleanTarget(raw.target, s.mode, raw.sec);
  });
  const opts = cleanOptions({ prepSec: snap.prepSec, autoNext: snap.autoNext, repSets: snap.repSets, switchSec: snap.switchSec });
  const startedAt = snap.startedAt;
  const cursorSec = Math.max(0, Math.round(num(snap.cursorSec) ?? 0));
  const snapCursor = startedAt + cursorSec * SEC;
  const cursor = now > snapCursor ? snapCursor + Math.floor((now - snapCursor) / SEC) * SEC : snapCursor;
  const phase = oneOf(snap.phase, STRENGTH_PHASES, null);
  if (!phase) return null;
  const index = Number.isInteger(snap.index) ? snap.index : -1;
  if (phase === 'complete' ? index !== steps.length : index < 0 || index >= steps.length) return null;
  const step = steps[index];
  if (phase !== 'complete') {
    const wantWork = phase === 'work' || phase === 'await';
    if (wantWork !== (step.kind === 'work') || (!wantWork && step.kind !== phase)) return null;
  }
  const sets = (Array.isArray(snap.sets) ? snap.sets : []).map((e) => cleanEntry(e, steps)).filter(Boolean)
    .sort((a, b) => a.i - b.i).filter((e, k, list) => k === 0 || list[k - 1].i !== e.i);
  const time = isObj(snap.time) ? snap.time : {};
  const run = {
    workout: isObj(snap.workout) ? json(snap.workout) : {}, steps,
    profile: isObj(snap.profile) ? json(snap.profile) : null,
    opts, expandedRepSets: snap.expandedRepSets === 'auto' ? 'auto' : 'tap', exCount: exCountOf(steps), startedAt,
    cursor, completeAt: phase === 'complete' ? num(snap.completeAt) ?? snapCursor : null,
    seq: Math.max(0, Math.round(num(snap.seq) ?? 0)) + 1,
    pos: {
      ...emptyPos(), index, phase,
      phaseSec: num(snap.phaseSec), remaining: num(snap.remainingSec), elapsed: nonNeg(snap.phaseElapsedSec),
      leadIn: 0, workDone: nonNeg(snap.workDoneSec), t0: isNum(snap.t0) ? snap.t0 : null,
      wait: oneOf(snap.wait, WAITS, null), cause: oneOf(snap.waitCause, CAUSES, null),
      mode: oneOf(snap.mode, MODES, null),
      idleRun: 0,
      dropped: (Array.isArray(snap.dropped) ? snap.dropped : [])
        .filter((j) => Number.isInteger(j) && j >= 0 && j < steps.length),
      sets,
      log: (Array.isArray(snap.log) ? snap.log : []).filter((i) => sets.some((e) => e.i === i)),
      seg: cleanSeg(snap.seg, steps),
      before: cleanBefore(snap.before),
      // 2.6.0: an EMOM's minute and an AMRAP's time go on from where they were
      slotAt: isNum(snap.slotAt) ? snap.slotAt : null, capAt: isNum(snap.capAt) ? snap.capAt : null,
      capBlock: Number.isInteger(snap.capBlock) ? snap.capBlock : null,
    },
    time: {
      clockSec: nonNeg(time.clockSec ?? snap.clockSec), prepSec: nonNeg(time.prepSec), switchSec: nonNeg(time.switchSec),
      restSec: nonNeg(time.restSec), excessSec: nonNeg(time.excessSec), idleExcessSec: nonNeg(time.idleExcessSec),
      pausedSec: nonNeg(time.pausedSec ?? snap.pausedSec),
    },
    pause: null,
    hr: { t: [], hr: [] },
  };
  if (isObj(snap.hr) && Array.isArray(snap.hr.t) && Array.isArray(snap.hr.hr)) {
    const n = Math.min(snap.hr.t.length, snap.hr.hr.length);
    for (let k = 0; k < n; k += 1) {
      if (isNum(snap.hr.t[k]) && isNum(snap.hr.hr[k])) {
        run.hr.t.push(snap.hr.t[k]);
        run.hr.hr.push(snap.hr.hr[k]);
      }
    }
  }
  const p = run.pos;
  for (const e of sets) if (!p.log.includes(e.i)) p.log.unshift(e.i);
  if (phase === 'work' || phase === 'await') {
    p.mode = step.mode === 'time' ? 'time'
      : (step.alone || opts.repSets === 'auto') && phase === 'await' ? 'auto' : p.mode ?? 'tap';
  }
  const duration = (s) => {
    if (s.mode === 'time') return s.target.sec;
    if ((s.alone || run.expandedRepSets === 'auto') && isNum(s.sec) && s.sec > 0) return s.sec;
    return null;
  };
  if (phase === 'work' && p.mode !== 'tap') {
    // a timed set (or a rep set that ends on its own) is redone: nobody knows whether the rider held through the gap
    const dur = duration(step) ?? (isNum(p.phaseSec) && p.phaseSec > 0 ? p.phaseSec : null);
    Object.assign(p, { phase: 'await', wait: 'start', cause: 'restore', workDone: 0, t0: null, elapsed: 0,
      phaseSec: dur, remaining: dur });
    if (!p.seg) p.seg = { owner: null, taken: 0, plan: 0, excess: 0 };
  } else if (phase === 'work') {
    Object.assign(p, { mode: 'tap', phaseSec: null, remaining: null, wait: null, cause: null });
    if (p.t0 === null) p.t0 = Math.max(0, run.time.clockSec - p.workDone);
  } else if (phase === 'await') {
    if (!p.wait) p.wait = 'start';
    if (!p.cause) p.cause = 'restore';
    if (p.wait === 'done' && !sets.some((e) => e.i === index)) p.wait = 'start';
    if (p.wait === 'start') {
      const dur = p.mode === 'tap' ? null : duration(step) ?? p.phaseSec;
      Object.assign(p, { workDone: 0, t0: null, phaseSec: dur, remaining: dur });
    }
  } else if (COUNTDOWNS.includes(phase)) {
    const sec = step.kind === 'prep' && index === 0 ? opts.prepSec
      : step.kind === 'switch' ? step.sec || R.switchSec : step.sec;
    const phaseSec = isNum(p.phaseSec) && p.phaseSec >= 0 ? p.phaseSec : sec;
    const remaining = isNum(p.remaining) ? clamp(Math.round(p.remaining), 0, Math.max(phaseSec, R.restMaxSec)) : phaseSec;
    Object.assign(p, { phaseSec, remaining: Math.max(1, remaining), wait: null, cause: null, mode: null, workDone: 0 });
  } else {
    Object.assign(p, { phaseSec: null, remaining: null, wait: null, cause: null, mode: null, workDone: 0 });
  }
  const pausedAt = snap.state === 'paused' && isNum(snap.pausedAt) && snap.pausedAt <= snapCursor ? snap.pausedAt
    : snapCursor;
  run.pause = { at: pausedAt, reason: 'restore', clockFrom: cursor, fired: [] };
  return run;
}

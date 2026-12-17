// The train controller, ctx.train (2.0 H5: one-part runs; 2.4 H1: sessions; ARCHITECTURE §10 D36, D45, PLAN §3.11):
// starts every strength workout as a one-part run (js/train/run-cursor.js) on the strength engine (ctx.strength, a
// js/train/strength-run.js StrengthRecorder) and opens the player (#/train, pinned by app.js while the engine runs or
// is paused); saves it through app.js persistStrength — after the last step and its 1.2 s "Workout done", on the
// player's Hold to finish or Finish and save, and on its own after 60 min paused; discards it with a 10 s Undo; and
// puts it back from kv 'activeStrength' (crash recovery's "Pick up where you left off?", whose sheet is here, and the
// Undo). The player calls ctx.train.finish() and ctx.train.discard(), never ctx.strength.finish() / discard() itself,
// so every end is saved or undoable. 2.4 adds bike parts (recorder.setGoal; at the end it gives back the newest of the
// goal it found at the start and any goals.ride saved meanwhile) and the transition cards. Browser module: nothing runs
// at import time; created by app.js build(); the pure helpers are exported for tests/train-flow.test.mjs.

import { isNum, fmtClock, fmtDayLabel, fmtDuration } from '../core/format.js';
import { resolveLoads } from '../core/strength.js';
import { STRENGTH_RULES } from '../train/strength-run.js';
import { beginPart, partDone, startRun } from '../train/run-cursor.js';
import { lastSets } from '../train/strength-records.js';
import { lastLoads, paceOf } from '../train/strength-progress.js';   // 2.5.0 "0:12 ahead of last time" (UX §7.48); 4.18.0 its weights
import { STRINGS, t } from './strings.js';
import { trackHistoryGestures } from './back-guard.js';

/** The controller's timings (PLAN §4.7, §3.11). */
export const TRAIN_RULES = Object.freeze({
  doneHoldMs: 1200,                    // "Workout done" stays this long after the last step, then the workout is saved
  recoveryStaleMs: 6 * 3600 * 1000,    // no Resume after 6 h (the same rule as the ride's sheet, RECOVERY_STALE_MS)
  maxRetries: 20,                      // Try again after a failed save, at most this often in one finish()
});

/** What app.js persistStrength() answers when the save failed and the rider chose Try again (the workout is back). */
export const RETRY = 'retry';

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const live = (e) => e?.state === 'running' || e?.state === 'paused';

function guard(fn, fallback = null, label = 'train') {
  try {
    const out = fn();
    return out === undefined ? fallback : out;
  } catch (err) {
    console.error(`[${label}] failed`, err);
    return fallback;
  }
}

// ---- pure helpers -----------------------------------------------------------------------------------------------

/**
 * A strength workout's name as the rider sees it: an own workout's typed name, a library workout's `sw.<id>.name`,
 * else "Workout".
 * @param {object|null} workout StrengthWorkout
 * @returns {string}
 */
export function workoutName(workout) {
  const typed = typeof workout?.name === 'string' ? workout.name.trim() : '';
  if (typed) return typed;
  const key = typeof workout?.id === 'string' && workout.id ? `sw.${workout.id}.name` : null;
  return key && typeof STRINGS[key] === 'string' ? t(key) : t('run.workout');
}

/**
 * The exercise ids a workout uses, in order, each once ("Last time" is looked up for them).
 * @param {object|null} workout StrengthWorkout
 * @returns {string[]}
 */
export function workoutExerciseIds(workout) {
  const ids = [];
  for (const block of Array.isArray(workout?.blocks) ? workout.blocks : []) {
    for (const item of Array.isArray(block?.items) ? block.items : []) {
      if (typeof item?.ex === 'string' && item.ex && !ids.includes(item.ex)) ids.push(item.ex);
    }
  }
  return ids;
}

/**
 * "Exercise {n} of {count}" from the expanded steps of a snapshot, numbered as the player numbers them: the engine's
 * own steps carry `exNo` (js/train/strength-run.js normalizeSteps: the items of a round in order, so a circuit of 3
 * rounds of 6 has 6, and an exercise that comes twice in a round counts twice), and n is the one of the step at
 * `index`, or of the next work step after it (the last one when none is left). Steps without `exNo` count the work
 * steps' distinct (block, exercise) pairs instead.
 * @param {object[]|null} steps expanded steps (the engine's, from kv 'activeStrength')
 * @param {number} [index] the step the workout is in
 * @returns {{ n: number, count: number }}
 */
export function exerciseProgress(steps, index = 0) {
  const list = Array.isArray(steps) ? steps : [];
  const at = Number.isInteger(index) && index >= 0 ? index : 0;
  const work = list.filter((s) => isObj(s) && s.kind === 'work');
  if (work.length && work.every((s) => Number.isInteger(s.exNo) && s.exNo > 0)) {
    const count = Math.max(...work.map((s) => s.exNo));
    const here = list.slice(at).find((s) => isObj(s) && s.kind === 'work');
    return { n: here ? here.exNo : count, count };
  }
  const order = [];
  let current = null;
  list.forEach((s, i) => {
    if (!isObj(s) || s.kind !== 'work' || typeof s.ex !== 'string') return;
    const key = `${isNum(s.block) ? s.block : 0}|${s.ex}`;
    if (!order.includes(key)) order.push(key);
    if (current === null && i >= at) current = key;
  });
  const count = order.length;
  if (!count) return { n: 0, count: 0 };
  return { n: current === null ? count : order.indexOf(current) + 1, count };
}

/** "Today" / "Yesterday" from format.fmtDayLabel() inside a sentence (as js/ui/sheets.js inlineDay; 3.6.1: in the
 * app's language too). */
function inlineDay(label) {
  const days = ['Today', 'Yesterday', t('day.today'), t('day.yesterday')];
  return days.includes(label) ? label.toLowerCase() : label;
}

/**
 * Crash-recovery copy of an unfinished workout (UX §5.16, §9.23.1): "Unfinished workout from today, 18:12 —
 * Core 10 · exercise 3 of 5 · 4:10."; stale (no Resume) when saved more than 6 h ago.
 * @param {object|null} snap kv 'activeStrength' (StrengthRecorder snapshot + cues)
 * @param {{ now?: number }} [opts]
 * @returns {{ body: string, stale: boolean }}
 */
export function strengthRecoveryText(snap, { now = Date.now() } = {}) {
  const s = isObj(snap) ? snap : {};
  const { n, count } = exerciseProgress(s.steps, s.index);
  const body = t('run.recover.body', {
    day: inlineDay(fmtDayLabel(s.startedAt, now)),
    clock: fmtClock(s.startedAt),
    name: workoutName(s.workout),
    n,
    count,
    time: fmtDuration(isNum(s.clockSec) && s.clockSec >= 0 ? s.clockSec : null),
  });
  const savedAt = isNum(s.savedAt) ? s.savedAt : s.startedAt;
  return { body, stale: !isNum(savedAt) || now - savedAt > TRAIN_RULES.recoveryStaleMs };
}

// ---- the recovery sheet (browser) -------------------------------------------------------------------------------

/**
 * "Pick up where you left off?" for an unfinished workout (UX §5.16, PLAN §4.7): Resume workout (paused; not after
 * 6 h) · Save workout · Discard (confirmed). Not dismissible.
 * @param {object} ctx app context (ctx.dom, ctx.ui)
 * @param {object} snap kv 'activeStrength'
 * @param {{ now?: number }} [opts]
 * @returns {Promise<'resume'|'save'|'discard'> & { close(): void }}
 */
export function openStrengthRecovery(ctx, snap, { now = Date.now() } = {}) {
  const { h, icon } = ctx.dom;
  const sheet = ctx.ui?.sheet ?? ctx.dom.sheet;
  const confirm = ctx.ui?.confirm ?? ctx.dom.confirm;
  let close = () => {};
  const promise = new Promise((resolve) => {
    const { body, stale } = strengthRecoveryText(snap, { now });
    let answered = false;
    const answer = (choice) => {
      if (answered) return;
      answered = true;
      close('done');
      resolve(choice);
    };
    const button = (cls, label, onClick, ic) => h('button', { class: cls, type: 'button', onClick }, ic, label);
    const resume = !stale && button('btn btn--primary btn--xl', t('run.recover.resume'), () => answer('resume'),
      icon('play', 'ic--fill'));
    const save = button(['btn btn--xl', stale && 'btn--primary'], t('run.recover.save'), () => answer('save'),
      icon('check'));
    const discard = button('btn btn--danger btn--xl', t('recover.discard'), async () => {
      const ok = await confirm({ title: t('run.recover.discardConfirm'), okText: t('recover.discard'),
        cancelText: t('common.cancel'), danger: true });
      if (ok) answer('discard');
    }, icon('trash'));
    close = sheet(h('p', { class: 'sheet__lead' }, body), {
      title: t('recover.title'),
      dismissible: false,
      cls: 'sheet--recovery',
      actions: [resume, save, discard],
      initialFocus: resume || save,
    });
  });
  promise.close = () => close();
  return promise;
}

// ---- the controller ---------------------------------------------------------------------------------------------

/**
 * @typedef {{
 *   readonly active: boolean, readonly run: object|null, readonly part: object|null,
 *   readonly phase: 'ready'|'part'|'transition'|'done'|null, readonly count: number, readonly armedBike: boolean,
 *   readonly saving: boolean,
 *   start(def: { workout: object, from?: string|null }, opts?: object): boolean,
 *   finish(opts?: { autoFinished?: boolean }): Promise<string|null>,
 *   discard(): Promise<boolean>, undoDiscard(): boolean,
 *   restore(snap: object): boolean, askRecovery(snap: object): Promise<'resume'|'save'|'discard'>,
 *   end(): void, beginPart(): void, nextPart(): void, skipPart(): void, partSaved(record: object): void,
 * }} TrainController  ctx.train (2.0: one-part runs; 2.4 the parts)
 */

/**
 * The controller app.js puts on ctx.train.
 * - lastLoads(id) — 4.18.0: what the rider used in this workout last time (strength-progress.lastLoads); start() plays
 *   a ready-made workout with it, and its page and a copy of it show the same.
 * - start({ workout, from }) — inside the Start tap: refused while any activity runs; unlocks audio; loads the engine
 *   with the workout as it will be run (strength.resolveLoads against My equipment, so record.strength.workout holds
 *   the rider's own bands and weights), My equipment, settings.strength, "Last time" (lastSets before now) and the
 *   rider's profile (a strap's live zone); starts it (get ready first); asks for full screen when display.fullscreen
 *   is on; opens #/train. → true when the workout runs.
 * - finish({ autoFinished }) — the engine's result through deps.persist (app.js persistStrength: achievements, the
 *   save, 'ride-saved', the summary). → the record id, or null: no set done (the engine says "nothing to save" and the
 *   workout goes on), or the save failed and the rider chose Not now (the workout is back, paused). A failed save
 *   whose dialog says Try again is tried again here (persist answers RETRY).
 * - discard() — the engine's workout dropped, kv 'activeStrength' cleared, #/workouts, the toast "Workout discarded"
 *   with Undo (undoDiscard(): back, paused, on the player).
 * - restore(snap) — crash recovery's Resume (and the Undo): the engine back from a snapshot, paused, on the player.
 * - askRecovery(snap) — the "Pick up where you left off?" sheet.
 * - end() — 2.0: forgets a run whose engine no longer runs (a live workout ends only through finish() or discard());
 *   2.4: ends a session. beginPart / nextPart / skipPart / partSaved: 2.4 (sessions), no-ops in 2.0.
 * The controller listens to the engine: 'complete' → finish() once "Workout done" has shown (1.2 s) — and the same
 * when a workout put back on its "Workout done" (crash recovery, a failed save) is resumed —, 'long-pause' at 60 min →
 * finish({ autoFinished: true }) (a workout without a done set is discarded, with a toast), 'state' idle behind its
 * back → the run ends.
 * @param {object} ctx the app context (ctx.strength, ctx.library, ctx.settings, ctx.router, ctx.ui, ctx.dom,
 *   ctx.feedback, ctx.activity())
 * @param {{
 *   persist?: (result: object, opts: { snapshot: object|null, autoFinished: boolean }) => Promise<string|null|'retry'>,
 *   now?: () => number, snapshot?: () => object|null, restore?: (snap: object) => boolean,
 *   clearSnapshot?: () => Promise<void>, records?: () => object[], prepare?: () => void,
 *   timers?: { setTimeout: Function, clearTimeout: Function },
 * }} [deps] now: the engine's clock; snapshot: the kv 'activeStrength' object now (engine + cues); restore: put a
 *   snapshot back into the engine and the cues (else ctx.strength.loadSnapshot); clearSnapshot: delete kv
 *   'activeStrength'; records: the stored records (newest first) for "Last time"; prepare: called at each start
 *   before the engine loads (app.js: the cues' reset and the ?fast clock)
 * @returns {TrainController}
 */
export function createTrainController(ctx, {
  persist = null, now = Date.now, snapshot = null, restore = null, clearSnapshot = null, records = null,
  prepare = null, timers = globalThis,
} = {}) {
  const engine = () => ctx?.strength ?? null;
  let run = null;           // the run cursor (one part in 2.0); kept, phase 'done', after the end
  let saving = null;        // the finish() in flight
  let starting = false;     // start() / restore() is loading the engine: its 'state' events are ours
  let doneTimer = 0;
  let undo = null;          // { snap } of the last discarded workout (its toast's Undo)
  let fullscreen = false;   // start() asked for full screen (left again at the end)
  let pace = null;          // 2.5.0: last time's set ends of this workout (strength-progress.paceOf), or null

  const later = (fn, ms) => timers?.setTimeout?.(fn, ms) ?? 0;
  const cancel = (id) => { if (id) timers?.clearTimeout?.(id); };
  const otherActivity = () => typeof ctx?.activity === 'function' && ctx.activity() !== null;
  const toast = (...args) => (ctx?.ui?.toast ?? ctx?.dom?.toast)?.(...args);

  function begin(workout, startedAt, from) {
    const def = { parts: [{ kind: 'strength', workout }], name: null, id: workout?.id ?? null, from };
    run = beginPart(startRun(def, { now: startedAt }));
    undo = null;
  }

  function stopDoneTimer() {
    cancel(doneTimer);
    doneTimer = 0;
  }

  function enterFullscreen() {
    const doc = globalThis.document;
    if (ctx?.settings?.display?.fullscreen !== true || !doc || doc.fullscreenElement || doc.fullscreenEnabled === false) {
      return;
    }
    const req = doc.documentElement?.requestFullscreen;
    if (typeof req !== 'function') return;
    try {
      fullscreen = true;
      req.call(doc.documentElement)?.catch?.(() => { fullscreen = false; });
    } catch {
      fullscreen = false;
    }
  }

  function leaveFullscreen() {
    const doc = globalThis.document;
    if (fullscreen && doc?.fullscreenElement) doc.exitFullscreen?.()?.catch?.(() => {});
    fullscreen = false;
  }

  /** The run is over (saved, discarded, or gone behind our back). */
  function finishRun(recordId = null, status = 'done') {
    stopDoneTimer();
    if (run) run = guard(() => partDone(run, { recordId, status }), run);
    if (run) run = { ...run, phase: 'done' };
    leaveFullscreen();
  }

  /** 4.18.0: the weights and bands used last time in this workout, per exercise ({} without an earlier one). */
  function usedIn(id, before = now()) {
    return guard(() => lastLoads(records?.() ?? [], id, { before }), {}) ?? {};
  }

  function start(def = {}, opts = {}) {
    const e = engine();
    const workout = def?.workout;
    if (!e || !isObj(workout) || saving || ctl.active || live(e) || otherActivity()) return false;
    guard(() => ctx.feedback?.unlock?.());   // inside the Start tap: the get-ready voice and tones may play
    guard(() => prepare?.());
    const t0 = now();
    const prev = guard(() => lastSets(records?.() ?? [], workoutExerciseIds(workout), { before: t0 }), {}) ?? {};
    // 2.9.1: the workout itself, so last time must have the same shape and the rider must set the pace somewhere
    pace = guard(() => paceOf(records?.() ?? [], workout, { before: t0, repSets: ctx.settings?.strength?.repSets }),
      null);
    const equipment = guard(() => ctx.library?.get?.()?.equipment ?? null, null);
    // the plan as run (PLAN §3.1, record.strength.workout): its loads resolved against My equipment — a band level
    // turned into the rider's own band, a weight hint into his nearest dumbbell — else the workout as it is; 4.18.0: a
    // ready-made one starts with what he used in it last time
    const planned = guard(() => resolveLoads(workout, { equipment, used: usedIn(workout.id, t0) }), null) ?? workout;
    begin(workout, t0, typeof def?.from === 'string' ? def.from : null);
    let ok = false;
    starting = true;
    try {
      ok = e.load(planned, {
        equipment,
        defaults: { ...(ctx.settings?.strength ?? {}) },
        prev,
        // the rider's profile: the live heart-rate zone of a strap and the engine's own summary (kept in the snapshot)
        profile: isObj(ctx.settings?.profile) ? { ...ctx.settings.profile } : null,
      }) === true;
      if (ok) {
        e.start();
        ok = live(e);
      }
    } catch (err) {
      console.error('[train] start failed', err);
      ok = false;
    } finally {
      starting = false;
    }
    if (!ok) {
      run = null;
      return false;
    }
    enterFullscreen();
    ctx.router?.go?.('#/train', opts?.nav);   // 4.16.1: a session's next part takes its summary's place
    return true;
  }

  function finish({ autoFinished = false } = {}) {
    if (saving) return saving;
    const e = engine();
    if (!e || !live(e) || typeof persist !== 'function') return Promise.resolve(null);
    stopDoneTimer();
    const auto = autoFinished === true;
    saving = (async () => {
      for (let round = 0; round < TRAIN_RULES.maxRetries; round += 1) {
        const snap = guard(() => snapshot?.() ?? null, null);
        const result = e.finish({ autoFinished: auto });
        if (!result) return null;   // no set done: nothing to save yet, the workout goes on
        const out = await persist(result, { snapshot: snap, autoFinished: auto });
        if (typeof out === 'string' && out && out !== RETRY) {
          finishRun(out, 'done');
          return out;
        }
        if (out === RETRY && live(e)) continue;   // put back paused, and the rider chose Try again
        if (!live(e)) finishRun(null, 'stopped');   // not saved, not put back: kv 'activeStrength' keeps it
        return null;
      }
      return null;
    })().catch((err) => {
      console.error('[train] finish failed', err);
      return null;
    }).finally(() => {
      saving = null;
    });
    return saving;
  }

  async function drop({ toastKey, undoable }) {
    const e = engine();
    if (!e || !live(e) || saving) return false;
    stopDoneTimer();
    const snap = undoable ? guard(() => snapshot?.() ?? null, null) : null;
    guard(() => e.discard());
    finishRun(null, 'stopped');
    const entry = snap ? { snap } : null;
    undo = entry;
    try {
      await clearSnapshot?.();
    } catch (err) {
      console.warn('[train] could not clear the workout snapshot', err);
    }
    // The player's Back guard takes its entry off as the engine stops (createBackGuard release()), and the router
    // waits for that pop before it replaces the player's entry.
    // 4.0 (D61): started on Today → back to Today, as after a finished workout
    ctx.router?.go?.(run?.def?.from === '#/today' ? '#/today' : '#/workouts', { replace: true });
    toast(t(toastKey), entry ? { action: { label: t('common.undo'), onClick: () => undoDiscard(entry) } } : {});
    return true;
  }

  function discard() {
    return drop({ toastKey: 'run.discard.toast', undoable: true });
  }

  function undoDiscard(entry = undo) {
    if (!entry || entry !== undo || otherActivity()) return false;
    undo = null;
    return restoreRun(entry.snap);
  }

  function restoreRun(snap) {
    const e = engine();
    if (!e || !isObj(snap) || saving || ctl.active || live(e) || otherActivity()) return false;
    const before = run;
    begin(isObj(snap.workout) ? snap.workout : null, isNum(snap.startedAt) ? snap.startedAt : now(), null);
    pace = guard(() => paceOf(records?.() ?? [], isObj(snap.workout) ? snap.workout : null,
      { before: isNum(snap.startedAt) ? snap.startedAt : now(), repSets: ctx.settings?.strength?.repSets }), null);
    let ok = false;
    starting = true;
    try {
      ok = (typeof restore === 'function' ? restore(snap) : e.loadSnapshot(snap, { now: now() })) === true && live(e);
    } catch (err) {
      console.error('[train] restore failed', err);
      ok = false;
    } finally {
      starting = false;
    }
    if (!ok) {
      run = before;
      return false;
    }
    ctx.router?.go?.('#/train');
    return true;
  }

  async function autoFinish() {
    const e = engine();
    if (!e || !live(e) || saving) return null;
    const done = guard(() => e.stats?.()?.doneSets, 0);
    if (!(isNum(done) && done > 0)) {
      await drop({ toastKey: 'run.autoFinish.nothing', undoable: false });
      return null;
    }
    return finish({ autoFinished: true });
  }

  /**
   * "Workout done" shows for 1.2 s, then the workout is saved (unless it left its last step meanwhile: Back). 4.17.1: with
   * every set skipped there is nothing to save, and no button there ends it: it is discarded, with Undo.
   */
  function holdThenSave() {
    stopDoneTimer();
    doneTimer = later(() => {
      doneTimer = 0;
      const e = engine();
      if (!live(e) || saving || guard(() => e.stats?.()?.phase, null) !== 'complete') return;
      if (guard(() => e.stats().doneSets, null) === 0) discard();
      else finish();
    }, TRAIN_RULES.doneHoldMs);
  }

  // ---- the engine's events ----
  const e0 = engine();
  if (typeof e0?.on === 'function') {
    e0.on('complete', () => holdThenSave());
    e0.on('long-pause', (p) => {
      if (isNum(p?.sec) && p.sec >= STRENGTH_RULES.autoFinishPausedSec) autoFinish();
    });
    e0.on('state', (p) => {
      if (starting || saving || !ctl.active) return;
      if (p?.state === 'idle' && !live(engine())) {
        finishRun(null, 'stopped');   // discarded behind our back
      } else if (p?.state === 'running' && !doneTimer && guard(() => engine()?.stats?.()?.phase, null) === 'complete') {
        // resumed on its "Workout done" — put back by crash recovery (the app closed before the save; a workout that
        // ended while the screen was off) or by a failed save: nothing is left to play and the engine says 'complete'
        // only once, so it is saved as the end of its last step would have been
        holdThenSave();
      }
    });
  }

  trackHistoryGestures();   // the Start tap that opens the player counts for the player's Back guard

  const ctl = {
    get active() { return run !== null && run.phase !== 'done'; },
    get run() { return run; },
    get part() { return run && Array.isArray(run.def?.parts) ? run.def.parts[run.index] ?? null : null; },
    get phase() { return run?.phase ?? null; },
    get count() { return run?.count ?? 0; },
    get armedBike() { return false; },
    /** 2.5.0: last time's pace of the workout running (the player's "0:12 ahead"), or null. */
    get pace() { return run && run.phase !== 'done' ? pace : null; },
    get saving() { return saving !== null; },
    lastLoads: (id) => usedIn(id),
    start,
    finish,
    discard,
    undoDiscard: () => undoDiscard(),
    restore: restoreRun,
    askRecovery: (snap) => openStrengthRecovery(ctx, snap, { now: Date.now() }),
    end() {
      if (!live(engine()) && ctl.active && !saving) finishRun(null, 'stopped');
    },
    beginPart() {},
    nextPart() {},
    skipPart() {},
    partSaved() {},
  };
  return ctl;
}

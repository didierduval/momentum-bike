// Test rig for js/train/strength-run.js (not a test file itself; 2.0 F3, PLAN §1.1, §3.12): a StrengthRecorder on a fake
// clock, driven the way app.js drives it — tick() every 250 ms with jitter while the page is visible, visible stalls
// (no tick at all for a few seconds), and hidden spells in three regimes: Chrome's throttled timer (about one tick a
// second, one a minute after five minutes hidden), a chest strap's notifications (a reading and a tick about once a
// second, with jitter) and a frozen page (no tick at all). A deterministic "rider" taps the way a person would, from
// what the player shows (whole-second counters), so runs that differ only in their ticks must end the same.
// Used by tests/strength-run.test.mjs and tests/strength-cues.test.mjs.

import { STRENGTH_EVENTS, StrengthRecorder } from '../js/train/strength-run.js';

/** Friday 27 Nov 2026, 17:00:00.137 UTC — not a whole second, so the engine's own second grid is what counts. */
export const T0 = Date.UTC(2026, 10, 27, 17, 0, 0) + 137;

/** 3 s a rep (down 2, up 1), the estimate's rule. */
export const TEMPO = Object.freeze({ down: 2, up: 1, hold: 0 });

/** A seeded random generator (mulberry32): () → [0, 1). */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The test expander: PLAN §3.4's rule on a compact workout (what strength.expandSteps does for the app). Items:
 * { ex, mode: 'reps'|'time', reps, sec, sets, restSec, perSide, kg, band }; blocks: { kind, rounds, roundRestSec, items }.
 * @param {{ blocks: object[] }} workout
 * @param {{ defaults?: { prepSec?: number, repSets?: 'tap'|'auto' } }} [opts]
 * @returns {object[]}
 */
export function expandWorkout(workout, { defaults = {} } = {}) {
  const prepSec = defaults.prepSec ?? 10;
  const repSets = defaults.repSets === 'auto' ? 'auto' : 'tap';
  const blocks = workout?.blocks ?? [];
  const steps = [];
  const base = { ex: null, mode: null, target: null, set: 1, sets: 1, round: 1, rounds: 1, side: null, restKind: null,
    leadInSec: 0, prev: null, last: false };
  const push = (s) => steps.push({ ...base, ...s, i: steps.length });
  if (prepSec > 0) push({ kind: 'prep', sec: prepSec, block: 0, blockKind: blocks[0]?.kind ?? 'main' });
  blocks.forEach((b, block) => {
    const blockKind = b.kind ?? 'main';
    if (block > 0) push({ kind: 'rest', sec: 15, restKind: 'block', block, blockKind });
    const rounds = b.rounds ?? 1;
    for (let round = 1; round <= rounds; round += 1) {
      b.items.forEach((it, k) => {
        const sets = it.sets ?? 1;
        for (let set = 1; set <= sets; set += 1) {
          for (const side of it.perSide ? ['L', 'R'] : [null]) {
            if (side === 'R' && (it.mode === 'time' || repSets === 'auto')) {
              push({ kind: 'switch', sec: 5, set, sets, round, rounds, block, blockKind });
            }
            const sec = it.mode === 'time' ? it.sec : repSets === 'auto' ? it.reps * 3 + 5 : null;
            push({ kind: 'work', ex: it.ex, mode: it.mode, sec, set, sets, round, rounds, side, block, blockKind,
              target: { reps: it.mode === 'reps' ? it.reps : null, sec: it.mode === 'time' ? it.sec : null,
                kg: it.kg ?? null, band: it.band ?? null } });
          }
          const lastSet = set === sets;
          const lastItem = k === b.items.length - 1;
          let rest = null;
          if (!lastSet) rest = { sec: it.restSec ?? 0, restKind: 'set' };
          else if (!lastItem) rest = { sec: it.restSec ?? 0, restKind: 'next' };
          else if (round < rounds) rest = { sec: b.roundRestSec ?? 0, restKind: 'round' };
          if (rest && rest.sec > 0) push({ kind: 'rest', ...rest, set, sets, round, rounds, block, blockKind });
        }
      });
    }
  });
  steps.forEach((s, i) => {
    const before = steps[i - 1];
    if (s.kind === 'work' && (s.mode === 'time' || repSets === 'auto')) {
      s.leadInSec = before && (before.kind === 'rest' || before.kind === 'prep') && before.sec >= 5 ? 0 : 3;
    }
  });
  const lastWork = steps.findLastIndex((s) => s.kind === 'work');
  if (lastWork >= 0) steps[lastWork].last = true;
  return steps;
}

/** A one-block workout of items (Sets: rounds 1; a circuit: rounds N). */
export const workoutOf = (items, { rounds = 1, roundRestSec = 60, kind = 'main' } = {}) => ({
  id: 'st-test', name: null, blocks: [{ kind, rounds, roundRestSec, items }],
});

/**
 * A recorder wired like app.js (the test expander, 3 s a rep), every event recorded as { type, p, at }.
 * @param {{ workout?: object, steps?: object[], defaults?: object, profile?: object|null, start?: number,
 *   load?: boolean, summarize?: Function }} [opts] steps: a queue played as it is (no expansion)
 */
export function rig({ workout = null, steps = null, defaults = {}, profile = null, start = T0, load = true,
  summarize = undefined } = {}) {
  const clock = { now: start };
  const summaries = [];
  const rec = new StrengthRecorder({
    now: () => clock.now,
    expand: steps ? () => steps : (w, o) => expandWorkout(w, o),
    tempoOf: () => TEMPO,
    summarize: summarize ?? ((run) => {
      summaries.push(run);
      return { elapsedSec: run.elapsedSec, movingSec: run.activeSec, pausedSec: run.pausedSec, workSec: run.workSec,
        restSec: run.restSec, sets: run.sets.filter((e) => e.status !== 'skipped').length };
    }),
  });
  const events = [];
  for (const type of STRENGTH_EVENTS) rec.on(type, (p) => events.push({ type, p, at: clock.now }));
  if (load) rec.load(workout ?? workoutOf([{ ex: 'push-up', mode: 'reps', reps: 10, sets: 2, restSec: 30 }]), { defaults, profile });
  const r = {
    rec, clock, events, summaries,
    get now() { return clock.now; },
    of(type) { return events.filter((e) => e.type === type).map((e) => e.p); },
    clear() { events.length = 0; },
    /** Advance the clock by `sec` seconds, ticking every 250 ms (no jitter, visible). */
    run(sec, opts = {}) { return drive(r, sec, opts); },
    stats() { return rec.stats(); },
    /** Move the clock by `ms` without ticking (a stall or a frozen page). */
    wait(ms) { clock.now += ms; },
  };
  return r;
}

/**
 * Drive the recorder for `sec` seconds the way the browser would.
 * @param {ReturnType<typeof rig>} r
 * @param {number} sec
 * @param {{ tickMs?: number, jitterMs?: number, rand?: () => number,
 *   hidden?: { from: number, to: number, regime: 'throttled'|'strap'|'frozen' }[],
 *   stalls?: { from: number, to: number }[], strap?: { bpm: number }|null,
 *   rider?: ((rec: StrengthRecorder, stats: object) => void)|null,
 *   actions?: { at: number, fn: (rec: StrengthRecorder) => void }[] }} [opts] times in seconds from now;
 *   the rider acts after every visible tick; actions run at their exact times (visible)
 */
export function drive(r, sec, { tickMs = 250, jitterMs = 0, rand = Math.random, hidden = [], stalls = [],
  strap = null, rider = null, actions = [] } = {}) {
  const { rec, clock } = r;
  const t0 = clock.now;
  const end = t0 + Math.round(sec * 1000);
  const jit = () => (jitterMs ? (rand() * 2 - 1) * jitterMs : 0);
  const boundaries = [];
  for (const h of hidden) {
    boundaries.push({ at: t0 + h.from * 1000, fn: () => rec.setHidden(true, clock.now), kind: 'hide', h });
    boundaries.push({ at: t0 + h.to * 1000, fn: () => rec.setHidden(false, clock.now), kind: 'show', h });
  }
  for (const s of stalls) {
    boundaries.push({ at: t0 + s.from * 1000, kind: 'stall', s });
    boundaries.push({ at: t0 + s.to * 1000, kind: 'unstall', s });
  }
  for (const a of actions) boundaries.push({ at: t0 + a.at * 1000, fn: () => a.fn(rec), kind: 'action' });
  boundaries.sort((a, b) => a.at - b.at);
  let spell = null;          // the hidden spell in force
  let spellFrom = 0;
  let stalled = false;
  const nextTickAfter = (t) => {
    if (stalled) return Infinity;
    if (!spell) return t + Math.max(20, tickMs + jit());
    if (spell.regime === 'throttled') {
      const step = t - spellFrom >= 300_000 ? 60_000 : 1000;   // Chrome's intensive throttling after 5 minutes
      return t + Math.max(20, step + jit() * (step / 1000));
    }
    return Infinity;
  };
  // a strap notifies about once a second (with jitter) whenever the page can receive anything: not while stalled or
  // frozen; in the 'strap' regime it is the only thing that ticks a hidden page
  const strapOn = () => (strap !== null || spell?.regime === 'strap') && !stalled && spell?.regime !== 'frozen';
  const nextStrapAfter = (t) => (strapOn() ? t + Math.max(50, 1000 + jit() * 2) : Infinity);
  let nextTick = nextTickAfter(t0);
  let nextStrap = nextStrapAfter(t0);
  let b = 0;
  for (;;) {
    const nb = b < boundaries.length ? boundaries[b].at : Infinity;
    const t = Math.min(nextTick, nextStrap, nb);
    if (t > end || t === Infinity) break;
    clock.now = t;
    if (t === nb) {
      const ev = boundaries[b];
      b += 1;
      if (ev.kind === 'hide') {
        spell = ev.h;
        spellFrom = t;
      } else if (ev.kind === 'show') {
        spell = null;
      } else if (ev.kind === 'stall') {
        stalled = true;
      } else if (ev.kind === 'unstall') {
        stalled = false;
      }
      ev.fn?.();
      if (ev.kind === 'show' || ev.kind === 'hide' || ev.kind === 'stall' || ev.kind === 'unstall') {
        nextTick = nextTickAfter(t);
        nextStrap = nextStrapAfter(t);
      }
      continue;
    }
    if (t === nextStrap) {
      rec.ingestHr(strap?.bpm ?? 120, t);
      rec.tick(t);
      nextStrap = nextStrapAfter(t);
      if (!spell && !stalled && rider) rider(rec, rec.stats());
      continue;
    }
    rec.tick(t);
    nextTick = nextTickAfter(t);
    if (!spell && !stalled && rider) rider(rec, rec.stats());
  }
  clock.now = end;
  if (!spell && !stalled) {
    rec.tick(end);
    if (rider) rider(rec, rec.stats());
  }
}

/**
 * A rider who taps from what the player shows: Done after `repSec` seconds of a rep set (Wait for Done), Start
 * `awaitSec` seconds after a step waits, Done `doneSec` seconds after a timed set's time is up ("Move on by itself"
 * off), Resume `resumeSec` seconds after an idle pause; optionally Done early in timed sets after `earlySec`.
 */
export function makeRider({ repSec = 12, awaitSec = 2, doneSec = 1, resumeSec = 2, earlySec = null } = {}) {
  let pausedSeen = null;
  return (rec) => {
    const s = rec.stats();
    if (s.state === 'paused') {
      if (s.reason !== 'idle') return;
      pausedSeen ??= s.pausedSec;
      if (s.pausedSec - pausedSeen >= resumeSec) {
        pausedSeen = null;
        rec.resume();
      }
      return;
    }
    pausedSeen = null;
    if (s.state !== 'running') return;
    if (s.phase === 'work' && s.leadInSec === 0 && s.step?.mode === 'reps' && !s.step.auto
      && s.phaseElapsedSec >= repSec) rec.completeSet();
    else if (s.phase === 'work' && s.leadInSec === 0 && s.step?.mode === 'time' && earlySec !== null
      && s.phaseElapsedSec >= earlySec) rec.completeSet();
    else if (s.phase === 'await' && s.wait === 'start' && s.phaseElapsedSec >= awaitSec) rec.go();
    else if (s.phase === 'await' && s.wait === 'done' && s.phaseElapsedSec >= doneSec) rec.completeSet();
  };
}

/** Fails on any NaN or undefined inside `value`. */
export function assertClean(assert, value, path = 'value') {
  if (value === undefined) assert.fail(`${path} is undefined`);
  if (typeof value === 'number') assert.ok(Number.isFinite(value), `${path} is ${value}`);
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) assertClean(assert, v, `${path}.${k}`);
  }
}

/** The events of a run without the ones a strap's readings or the tick timing may change (for comparisons). */
export function eventLog(events) {
  return events.map(({ type, p }) => ({ type, p }));
}

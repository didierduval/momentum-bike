// Cues of a strength workout (2.0 F3; ARCHITECTURE §10 D35, PLAN §3.12, §4.7, UX_SPEC §7.37, §9.24): from the engine's
// events and its stats, keys and typed params for the voice (`sp.say.*`, js/i18n/en.js block F3, with `.short` /
// `.min` forms) and the tones — the 3-2-1, a set's start, "switch sides", "rest", halfway and 10 s left, "done",
// paused / resumed; reps are never counted aloud; nothing plays while the page is hidden and a cue processed more than
// 2.5 s late plays nothing. Delivered by js/ui/strength-audio.js (playTone, feedback.say and feedback.vibrate, dom.announce). Pure: an
// Emitter with an injected clock, no DOM, no English (strings.speech() renders the keys); state() / restore() for the
// snapshot, so a restored workout replays nothing.

import { Emitter } from '../core/emitter.js';
import { STRINGS } from '../i18n/en.js';

/** The cue rules (seconds unless named otherwise; PLAN §4.7, UX §7.37). */
export const STRENGTH_CUE_RULES = Object.freeze({
  staleSec: 2.5, countdown: Object.freeze([3, 2, 1]),
  // 2.0 F3 additions (CONTRACT_CHANGES §5.13)
  countdownMinSec: 5,     // a get-ready, rest or switch shorter than this has no 3-2-1 (the next timed set has a lead-in)
  halfMinSec: 30,         // "Halfway." and "10 seconds." only in timed sets at least this long
  tenSec: 10,
  fitMarginSec: 3.5,      // a line said at a rest's or get-ready's start must end this long before it ends (3-2-1 + 0.5)
  fitEndSec: 0.5,         // … or, when it is too short for a 3-2-1, this long before it ends
  stepHaptic: Object.freeze([40, 60, 40]),
  doneHaptic: Object.freeze([80, 60, 80]),
  tapHaptic: Object.freeze([10]),
});

/** What a cue is (its `kind`). */
export const STRENGTH_CUE_KINDS = Object.freeze(['ready', 'count', 'start', 'switch', 'rest', 'half', 'ten', 'done',
  'paused', 'resumed', 'idle']);

/**
 * @typedef {{ key: string, params: object, short?: string, min?: string, fitSec?: number|null }} CueLine
 *   a voice line: its key and typed params (strings.speech), and the keys of its shorter forms; fitSec: the seconds
 *   it has before the next 3-2-1 (null: no limit) — the player says the longest form that fits (15 characters a second)
 * @typedef {{ kind: string, at: number, tone: string|null, say: CueLine|null, haptic: number[]|null,
 *   announce: { key: string, params: object }|null }} StrengthCue  emitted as 'cue'; tone: 'count' · 'step' · 'go' ·
 *   'rest' · 'done' · 'pause' · 'resume'; announce: the #sr-live line (never countdown seconds)
 */

const C = STRENGTH_CUE_RULES;
const STALE_MS = C.staleSec * 1000;
const COUNTDOWNS = ['prep', 'rest', 'switch'];

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * A spoken length as a typed param: { sec } ("45 seconds", "2 minutes"), or minutes and seconds in two parts
 * ("1 minute 30 seconds", `sp.say.duration`).
 * @param {number} sec
 * @returns {object|null}
 */
export function spokenTime(sec) {
  if (!isNum(sec) || sec < 0) return null;
  const s = Math.round(sec);
  if (s < 60 || s % 60 === 0 || s >= 3600) return { sec: s };
  const whole = Math.floor(s / 60) * 60;
  return { key: 'sp.say.duration', params: { minutes: { sec: whole }, seconds: { sec: s - whole } } };
}

/**
 * The spoken name of an exercise: your own exercise's typed name (from the workout it runs in), else the catalogue's
 * voice form `ex.<id>.voice` when the dictionary has one ("push-ups"), else `ex.<id>.name`.
 * @param {string} ex
 * @param {object|null} [workout]
 * @returns {string|{ key: string }|null}
 */
export function spokenName(ex, workout = null) {
  if (typeof ex !== 'string' || !ex) return null;
  const own = Array.isArray(workout?.exercises) ? workout.exercises.find((x) => isObj(x) && x.id === ex) : null;
  if (own && typeof own.name === 'string' && own.name.trim()) return own.name.trim();
  const voice = `ex.${ex}.voice`;
  return { key: typeof STRINGS[voice] === 'string' ? voice : `ex.${ex}.name` };
}

/** The spoken count of reps: "12 reps", "1 rep". */
const repCount = (n) => ({ key: 'sp.say.count.reps', params: { n } });

/**
 * The seconds a line said as a get-ready or a rest begins may take: up to 0.5 s before its 3-2-1 (one of 5 s or more
 * ends in it), else up to 0.5 s before it ends (whatever comes next, a lead-in or a start line, comes after it).
 * @param {number} sec the countdown's length
 * @returns {number}
 */
function fitFor(sec) {
  const s = isNum(sec) ? sec : 0;
  return Math.max(0, s - (s >= C.countdownMinSec ? C.fitMarginSec : C.fitEndSec));
}

export class StrengthCues extends Emitter {
  #now;
  #cfg = { sounds: true, voice: true, vibration: true, units: 'metric', workout: null, nameOf: null };
  #marks = new Set();      // countdown beeps, halfway and 10 s already played
  #lastPhase = null;       // the phase before the current one (a right side after a switch, or straight after Done)
  #lastStart = null;       // { i, side } of the last work step whose time began

  /** @param {{ now?: () => number }} [opts] injected clock (epoch ms) */
  constructor({ now = Date.now } = {}) {
    super();
    this.#now = typeof now === 'function' ? now : Date.now;
  }

  /**
   * What the cues carry: sounds (tones), voice (spoken lines; `spoken` is the same switch), vibration; `workout` (to
   * name your own exercises) or `nameOf(ex)` (a typed name of your own). Every switch defaults on: the player can
   * also leave them on here and follow Sounds, Spoken updates and Vibration when it delivers.
   * @param {{ voice?: boolean, spoken?: boolean, sounds?: boolean, vibration?: boolean, units?: 'metric'|'imperial',
   *   workout?: object|null, nameOf?: (ex: string) => (string|object|null) }} [cfg]
   */
  configure(cfg = {}) {
    const c = isObj(cfg) ? cfg : {};
    const voice = typeof c.voice === 'boolean' ? c.voice : typeof c.spoken === 'boolean' ? c.spoken : this.#cfg.voice;
    this.#cfg = {
      sounds: typeof c.sounds === 'boolean' ? c.sounds : this.#cfg.sounds,
      voice,
      vibration: typeof c.vibration === 'boolean' ? c.vibration : this.#cfg.vibration,
      units: c.units === 'imperial' ? 'imperial' : c.units === 'metric' ? 'metric' : this.#cfg.units,
      workout: c.workout !== undefined ? (isObj(c.workout) ? c.workout : null) : this.#cfg.workout,
      nameOf: c.nameOf !== undefined ? (typeof c.nameOf === 'function' ? c.nameOf : null) : this.#cfg.nameOf,
    };
  }

  /**
   * An engine event ('state', 'step', 'complete', …).
   * @param {string} type
   * @param {object} payload
   * @returns {StrengthCue[]} the cues it produced (also emitted as 'cue')
   */
  onEvent(type, payload) {
    const p = isObj(payload) ? payload : {};
    let cues = [];
    if (type === 'step') cues = this.#step(p);
    else if (type === 'complete') cues = this.#fresh(p) ? [this.#done(p)] : [];
    else if (type === 'state') cues = this.#state(p);
    return this.#out(cues);
  }

  /**
   * The 250 ms stats (StrengthStats): the 3-2-1 at the end of a get-ready, rest or switch of 5 s or more and in a
   * lead-in, halfway and 10 s left in a timed set of 30 s or more — each once.
   * @param {object} stats
   * @returns {StrengthCue[]}
   */
  onTick(stats) {
    const s = isObj(stats) ? stats : null;
    if (!s || s.state !== 'running' || s.hidden === true) return [];
    if (isNum(s.tickAt) && this.#now() - s.tickAt > STALE_MS) return [];
    const at = isNum(s.tickAt) ? s.tickAt : this.#now();
    const cues = [];
    const once = (key, make) => {
      if (this.#marks.has(key)) return;
      this.#marks.add(key);
      cues.push(make());
    };
    if (s.phase === 'work' && s.leadInSec > 0 && C.countdown.includes(s.leadInSec)) {
      once(`c:${s.seq}:L${s.leadInSec}`, () => this.#cue('count', at, { tone: 'count' }));
    } else if (COUNTDOWNS.includes(s.phase) && isNum(s.phaseSec) && s.phaseSec >= C.countdownMinSec
      && C.countdown.includes(s.remainingSec)) {
      // keyed by the countdown's whole too: +15 s in its last seconds (or a new Get ready) gives a new 3-2-1
      once(`c:${s.seq}:${s.phaseSec}:${s.remainingSec}`, () => this.#cue('count', at, { tone: 'count' }));
    } else if (s.phase === 'work' && s.leadInSec === 0 && s.step?.mode === 'time' && isNum(s.phaseSec)
      && s.phaseSec >= C.halfMinSec && isNum(s.remainingSec)) {
      const i = s.step.i;
      if (s.remainingSec === Math.floor(s.phaseSec / 2)) {
        once(`m:${i}:half`, () => this.#cue('half', at, { say: { key: 'sp.say.half', params: {} } }));
      } else if (s.remainingSec === C.tenSec) {
        once(`m:${i}:ten`, () => this.#cue('ten', at, { say: { key: 'sp.say.ten', params: {} } }));
      }
    }
    return this.#out(cues);
  }

  /** What a snapshot keeps (the cues already played). @returns {object} */
  state() {
    return { v: 1, at: this.#now(), marks: [...this.#marks].slice(-200), lastPhase: this.#lastPhase,
      lastStart: this.#lastStart ? { ...this.#lastStart } : null };
  }

  /** @param {object} st a state() result */
  restore(st) {
    if (!isObj(st) || st.v !== 1) return;
    this.#marks = new Set((Array.isArray(st.marks) ? st.marks : []).filter((k) => typeof k === 'string'));
    this.#lastPhase = typeof st.lastPhase === 'string' ? st.lastPhase : null;
    const ls = st.lastStart;
    this.#lastStart = isObj(ls) && Number.isInteger(ls.i)
      ? { i: ls.i, side: ls.side === 'L' || ls.side === 'R' ? ls.side : null } : null;
  }

  /** Forget the cues played (a new workout). */
  reset() {
    this.#marks.clear();
    this.#lastPhase = null;
    this.#lastStart = null;
  }

  // ---- private ----------------------------------------------------------------------------------------------------

  #fresh(p) {
    return p.hidden !== true && (!isNum(p.at) || this.#now() - p.at <= STALE_MS);
  }

  #name(ex) {
    if (this.#cfg.nameOf) {
      try {
        const n = this.#cfg.nameOf(ex);
        if (n !== null && n !== undefined && n !== '') return n;
      } catch { /* the default below */ }
    }
    return spokenName(ex, this.#cfg.workout);
  }

  #cue(kind, at, { tone = null, say = null, haptic = null, announce = false } = {}) {
    const c = this.#cfg;
    return {
      kind, at,
      tone: c.sounds ? tone : null,
      say: c.voice && say ? say : null,
      haptic: c.vibration && haptic ? [...haptic] : null,
      announce: announce && say ? { key: say.key, params: say.params } : null,
    };
  }

  #out(cues) {
    for (const cue of cues) this.emit('cue', cue);
    return cues;
  }

  #step(p) {
    const phase = p.phase;
    const prevPhase = this.#lastPhase;
    const prevStart = this.#lastStart;
    if (phase !== 'work' || p.started === true) this.#lastPhase = phase;
    const step = isObj(p.step) ? p.step : null;
    if (phase === 'work' && p.started === true && p.cont !== true && step) {
      for (const k of [...this.#marks]) if (k.startsWith(`m:${step.i}:`)) this.#marks.delete(k);
      this.#lastStart = { i: step.i, side: step.side };
    }
    if (!this.#fresh(p) || p.state === 'paused') return [];
    const at = isNum(p.at) ? p.at : this.#now();
    const next = isObj(p.next) ? p.next : null;
    if (phase === 'prep' && step && step.sec > 0 && next) {
      return [this.#cue('ready', at, { say: this.#readyLine(next, step.sec) })];
    }
    if (phase === 'rest' && step) {
      return [this.#cue('rest', at, { tone: 'rest', say: this.#restLine(step.sec, next), announce: true })];
    }
    if (phase === 'switch') {
      return [this.#cue('switch', at, { tone: 'step', haptic: C.stepHaptic, say: { key: 'sp.say.switch', params: {} },
        announce: true })];
    }
    if (phase === 'work' && p.started === true && step) {
      if (p.cont === true) return [this.#cue('start', at, { tone: 'go' })];   // a set going on after a pause
      const fromLeft = prevStart?.side === 'L' && prevStart.i < step.i && step.i - prevStart.i <= 2;
      if (step.side === 'R' && fromLeft && prevPhase !== 'switch') {
        // a rep set's right side follows Done on the left at once
        return [this.#cue('switch', at, { tone: 'step', haptic: C.stepHaptic, say: { key: 'sp.say.switch', params: {} },
          announce: true })];
      }
      const tone = step.mode === 'reps' && !step.auto ? 'step' : 'go';
      return [this.#cue('start', at, { tone, haptic: C.stepHaptic, say: this.#startLine(step), announce: true })];
    }
    return [];
  }

  #lead(step) {
    if (step.side === 'R') return null;
    if (step.roundStart && step.round > 1) {
      return { key: 'sp.say.round', params: { round: step.round, rounds: step.rounds } };
    }
    if (step.lastSet) return { key: 'sp.say.last', params: {} };
    return null;
  }

  #startLine(step) {
    const name = this.#name(step.ex);
    const lead = this.#lead(step);
    if (step.mode === 'time') {
      return { key: 'sp.say.time', params: { lead, name, time: spokenTime(step.target?.sec ?? step.sec) },
        short: 'sp.say.time.short', min: 'sp.say.time.min', fitSec: null };
    }
    const reps = step.target?.reps ?? null;
    if (step.set > 1 && !step.lastSet) {
      return { key: 'sp.say.reps', params: { lead, set: step.set, sets: step.sets, name, reps },
        short: 'sp.say.reps.short', min: 'sp.say.reps.min', fitSec: null };
    }
    return { key: 'sp.say.repsFirst', params: { lead, name, reps: repCount(reps) },
      short: 'sp.say.repsFirst.short', min: 'sp.say.repsFirst.min', fitSec: null };
  }

  #readyLine(next, sec) {
    const target = next.mode === 'time' ? spokenTime(next.target?.sec ?? next.sec) : repCount(next.target?.reps ?? null);
    return { key: 'sp.say.ready', params: { name: this.#name(next.ex), target }, short: 'sp.say.ready.short',
      min: 'sp.say.ready.min', fitSec: fitFor(sec) };
  }

  #restLine(sec, next) {
    const fitSec = fitFor(sec);
    if (!next) return { key: 'sp.say.restOnly', params: { time: spokenTime(sec) }, fitSec };
    const target = next.mode === 'time' ? spokenTime(next.target?.sec ?? next.sec) : next.target?.reps ?? null;
    return { key: 'sp.say.rest', params: { time: spokenTime(sec), name: this.#name(next.ex), target },
      short: 'sp.say.rest.short', min: 'sp.say.rest.min', fitSec };
  }

  #done(p) {
    // the workout's length in whole minutes ("Workout done. 24 minutes."), seconds only under a minute
    const time = isNum(p.clockSec) && p.clockSec >= 0 ? { sec: Math.round(p.clockSec) } : null;
    const say = { key: 'sp.say.done', params: { time }, short: 'sp.say.done.short', fitSec: null };
    const at = isNum(p.at) ? p.at : this.#now();
    return this.#cue('done', at, { tone: 'done', haptic: C.doneHaptic, say, announce: true });
  }

  #state(p) {
    if (!this.#fresh(p)) return [];
    const at = isNum(p.at) ? p.at : this.#now();
    if (p.state === 'paused' && p.prev === 'running' && p.reason === 'manual') {
      return [this.#cue('paused', at, { tone: 'pause', haptic: C.tapHaptic, say: { key: 'sp.say.paused', params: {} },
        announce: true })];
    }
    if (p.state === 'paused' && p.prev === 'running' && p.reason === 'idle') {
      return [this.#cue('idle', at, { tone: 'pause', say: { key: 'sp.say.idle', params: {} }, announce: true })];
    }
    if (p.state === 'running' && p.prev === 'paused') {
      return [this.#cue('resumed', at, { tone: 'resume', haptic: C.tapHaptic, say: { key: 'sp.say.resumed', params: {} },
        announce: true })];
    }
    return [];
  }
}

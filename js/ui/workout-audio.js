// Guided workouts — sound and delivery (1.3, UX §7.24, §8): the countdown beeps, the step-change and workout-done
// tones and the optional pedalling beat (a metronome tick per pedal revolution at the middle of the step's cadence
// range, scheduled ahead on the Web Audio clock by a 25 ms look-ahead timer), plus the delivery of the cues of
// js/ride/workout-cues.js: speech (high priority), vibration, toast and #sr-live. Its own AudioContext, so the beat
// never fights feedback.js's idle suspend. The tones follow Sounds, speech Spoken updates, vibration Vibration; the beat
// has its own switch (settings.feedback.beat). Nothing plays while the page is hidden; nothing touches window /
// document at import time, so Node imports the pure helpers (tests/guided-workouts-ui.test.mjs).

import { isNum } from '../core/format.js';
import { WorkoutCues } from '../ride/workout-cues.js';
import { speech, t } from './strings.js';

/** Timing of the beat and the tones (UX §7.24; tests assert them). */
export const BEAT_RULES = Object.freeze({
  lookAheadMs: 25,          // the scheduler wakes this often …
  horizonSec: 0.12,         // … and queues every tick due within this long (A Tale of Two Clocks)
  leadSec: 0.05,            // a new run of ticks starts this far ahead, never in the past
  minRpm: 30,               // the cadence range of a step (WORKOUT_LIMITS.cadence)
  maxRpm: 160,
  maxQueued: 8,             // ticks queued at once (a guard; 160 rpm queues at most 1 in 120 ms)
  idleSuspendMs: 20000,     // the AudioContext sleeps after this long without a sound (battery)
});

const B = BEAT_RULES;
const SILENT = 0.0001;
const ATTACK_S = 0.008;

function tone(f, at, on, { rel = 80, gain = 0.13, type = 'sine' } = {}) {
  return Object.freeze({ f, at, on, rel, gain, type });
}

/**
 * The workout's own sounds (UX §8): `count` a short pip at 3, 2 and 1 s left · `step` a rising 660 → 990 Hz pair (a
 * new step: unlike the lap's 880 Hz and the coach's 2 × 990 Hz) · `done` a C-E-G-C run · `beat` the metronome tick, a
 * 1320 Hz triangle blip of about 40 ms. 2.0 strength workouts (PLAN §4.7, UX §7.37; js/ui/strength-audio.js): `go` a
 * 990 Hz, 150 ms tone (a timed set starts) · `rest` a falling 784 → 523 Hz pair · `pause` 660 Hz · `resume` a rising
 * 660 → 880 Hz pair. Times in ms.
 */
export const WORKOUT_TONES = Object.freeze({
  count: Object.freeze([tone(880, 0, 60, { rel: 60 })]),
  step: Object.freeze([tone(660, 0, 90), tone(990, 100, 150, { rel: 120 })]),
  done: Object.freeze([523, 659, 784, 1047].map((f, i) => tone(f, i * 110, i === 3 ? 260 : 90, { gain: 0.12 }))),
  beat: Object.freeze([tone(1320, 0, 12, { rel: 30, gain: 0.11, type: 'triangle' })]),
  go: Object.freeze([tone(990, 0, 150, { rel: 120 })]),
  rest: Object.freeze([tone(784, 0, 90), tone(523, 100, 150, { rel: 120 })]),
  pause: Object.freeze([tone(660, 0, 140)]),
  resume: Object.freeze([tone(660, 0, 80), tone(880, 90, 110, { rel: 120 })]),
});

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// ---- pure helpers ----------------------------------------------------------------------------------------------

/**
 * The beat's tempo for a step: the middle of its cadence range in whole rpm, or null without a target.
 * @param {[number, number]|null} cadence
 * @returns {number|null}
 */
export function beatRpm(cadence) {
  if (!Array.isArray(cadence) || !isNum(cadence[0]) || !isNum(cadence[1])) return null;
  return clamp(Math.round((cadence[0] + cadence[1]) / 2), B.minRpm, B.maxRpm);
}

/**
 * Seconds between two ticks: one per pedal revolution.
 * @param {number|null} rpm
 * @returns {number|null}
 */
export function beatInterval(rpm) {
  return isNum(rpm) && rpm > 0 ? 60 / rpm : null;
}

/**
 * The ticks to queue now on the audio clock: from `next` while each is due within `horizon` of `now` (seconds,
 * AudioContext.currentTime), and the tick after them. No `next` yet: the first tick `lead` ahead. A `next` the clock has
 * already passed (the timer ran late) skips the missed ticks — never a late burst.
 * @param {{ next: number|null, interval: number, now: number, horizon?: number, lead?: number }} s
 * @returns {{ times: number[], next: number|null }}
 */
export function beatsDue({ next, interval, now, horizon = B.horizonSec, lead = B.leadSec }) {
  if (!isNum(interval) || interval <= 0 || !isNum(now)) return { times: [], next: null };
  let n = isNum(next) ? next : now + lead;
  if (n < now) n += Math.ceil((now - n) / interval - 1e-9) * interval;
  const times = [];
  while (n < now + horizon && times.length < B.maxQueued) {
    times.push(n);
    n += interval;
  }
  return { times, next: n };
}

/**
 * The next tick after a tempo change (a new step): one new interval after the last tick queued, but at least `lead`
 * ahead of `now` — so the beat keeps its phase and never stutters.
 * @param {{ last: number|null, interval: number, now: number, lead?: number }} s
 * @returns {number|null}
 */
export function retimeBeat({ last, interval, now, lead = B.leadSec }) {
  if (!isNum(interval) || interval <= 0 || !isNum(now)) return null;
  return Math.max(isNum(last) ? last + interval : now + lead, now + lead);
}

/**
 * Whether the beat plays, and at what tempo (UX §7.24): its switch on, the ride riding (not paused), the page visible,
 * the workout running (not done) and the step with a cadence target.
 * @param {{ on: boolean, state: string, hidden: boolean, workout: object|null }} s workout = LiveStats.workout
 * @returns {{ play: boolean, rpm: number|null }}
 */
export function beatPlan({ on = false, state = 'idle', hidden = false, workout = null } = {}) {
  const rpm = beatRpm(workout?.step?.cadence ?? null);
  const play = on === true && state === 'riding' && hidden !== true && !!workout && workout.done !== true && rpm !== null;
  return { play, rpm: play ? rpm : null };
}

// ---- browser plumbing --------------------------------------------------------------------------------------------

const audio = { ctx: null, out: null, idle: 0 };

function pageHidden() {
  return globalThis.document?.visibilityState === 'hidden';
}

/** Chrome lets an AudioContext start only after the page had a tap (sticky activation); before that nothing plays. */
function activated() {
  const ua = globalThis.navigator?.userActivation;
  return !ua || ua.hasBeenActive === true;
}

function context() {
  if (audio.ctx && audio.ctx.state !== 'closed') return audio.ctx;
  const AC = globalThis.AudioContext ?? globalThis.webkitAudioContext;
  if (typeof AC !== 'function' || !activated()) return null;
  try {
    const ctx = new AC({ latencyHint: 'interactive' });
    const out = ctx.createGain();
    out.gain.value = 1;
    out.connect(ctx.destination);
    Object.assign(audio, { ctx, out });
    return ctx;
  } catch {
    audio.ctx = null;
    return null;
  }
}

function wake(ctx) {
  clearTimeout(audio.idle);
  audio.idle = 0;
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
}

function idleLater() {
  clearTimeout(audio.idle);
  audio.idle = setTimeout(() => {
    if (beat.running) return;
    if (audio.ctx?.state === 'running') audio.ctx.suspend().catch(() => {});
  }, B.idleSuspendMs);
}

/** Queue `tones` from audio time `t0` (seconds). */
function schedule(ctx, tones, t0) {
  for (const n of tones) {
    const start = t0 + n.at / 1000;
    const hold = start + Math.max(ATTACK_S, n.on / 1000);
    const end = hold + n.rel / 1000;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = n.type;
    osc.frequency.setValueAtTime(n.f, start);
    env.gain.setValueAtTime(SILENT, start);
    env.gain.linearRampToValueAtTime(n.gain, start + ATTACK_S);
    env.gain.setValueAtTime(n.gain, hold);
    env.gain.exponentialRampToValueAtTime(SILENT, end);
    osc.connect(env).connect(audio.out);
    osc.onended = () => {
      try {
        osc.disconnect();
        env.disconnect();
      } catch { /* already gone */ }
    };
    osc.start(start);
    osc.stop(end + 0.02);
  }
}

/**
 * Play one of WORKOUT_TONES now (silent while the page is hidden or before the first tap). A context that has to wake
 * up first plays it only when that takes under 400 ms (a late countdown pip would be wrong).
 * @param {'count'|'step'|'done'|'go'|'rest'|'pause'|'resume'} kind
 * @returns {boolean} whether it is playing or about to
 */
export function playTone(kind) {
  const tones = WORKOUT_TONES[kind];
  if (!tones || kind === 'beat' || pageHidden()) return false;
  const ctx = context();
  if (!ctx) return false;
  try {
    if (ctx.state === 'running') {
      schedule(ctx, tones, ctx.currentTime + 0.01);
      idleLater();
      return true;
    }
    const askedAt = Date.now();
    ctx.resume().then(() => {
      if (ctx.state !== 'running' || Date.now() - askedAt > 400 || pageHidden()) return;
      schedule(ctx, tones, ctx.currentTime + 0.01);
      idleLater();
    }).catch(() => {});
    return true;
  } catch {
    return false;
  }
}

/** The pedalling beat: set({ play, rpm }) starts, retimes or stops it. */
const beat = {
  running: false,
  timer: 0,
  rpm: null,
  next: null,
  last: null,
  ticks: 0,
  set({ play, rpm }) {
    if (!play || pageHidden()) {
      this.stop();
      return;
    }
    const ctx = context();
    if (!ctx) return;
    if (this.running && rpm !== this.rpm) {
      this.rpm = rpm;
      this.next = retimeBeat({ last: this.last, interval: beatInterval(rpm), now: ctx.currentTime });
      return;
    }
    if (this.running) return;
    this.running = true;
    this.rpm = rpm;
    this.next = null;
    this.last = null;
    wake(ctx);
    this.timer = setInterval(() => this.pump(), B.lookAheadMs);
    this.pump();
  },
  pump() {
    const ctx = audio.ctx;
    if (!this.running || !ctx) return;
    if (ctx.state !== 'running') {
      ctx.resume().catch(() => {});
      return;
    }
    const { times, next } = beatsDue({ next: this.next, interval: beatInterval(this.rpm), now: ctx.currentTime });
    for (const at of times) schedule(ctx, WORKOUT_TONES.beat, at);
    if (times.length) this.last = times[times.length - 1];
    this.next = next;
    this.ticks += times.length;
  },
  stop() {
    if (!this.running) return;
    this.running = false;
    clearInterval(this.timer);
    this.timer = 0;
    this.rpm = null;
    this.next = null;
    this.last = null;
    idleLater();
  },
};

/**
 * What the beat is doing (Diagnostics, tests in the browser): { running, rpm, ticks } — ticks queued since the page
 * loaded.
 */
export function beatStatus() {
  return { running: beat.running, rpm: beat.rpm, ticks: beat.ticks };
}

/**
 * Wire the workout's feedback to the recorder (js/app.js, once): the cues of each step, countdown and the end, and the
 * pedalling beat, which follows the step, the ride state, the page's visibility and its switch.
 * @param {{ recorder: object, ctx: object, feedback: object, dom: object }} deps feedback = js/ui/feedback.js
 *   (say, vibrate), dom = js/ui/dom.js (toast, announce)
 * @returns {() => void} dispose
 */
export function startWorkoutFeedback({ recorder, ctx, feedback, dom }) {
  const cues = new WorkoutCues();
  const offs = [];
  const settings = () => ctx?.settings ?? {};
  const on = (emitter, type, fn) => {
    const off = typeof emitter?.on === 'function' ? emitter.on(type, fn) : null;
    if (typeof off === 'function') offs.push(off);
  };
  const safe = (fn) => {
    try { fn(); } catch (err) { console.error('[workout] feedback failed', err); }
  };

  const deliver = (cue) => {
    if (!cue) return;
    const units = settings().units === 'imperial' ? 'imperial' : 'metric';
    if (cue.sound && settings().feedback?.sounds !== false) playTone(cue.sound);
    if (cue.speech) {
      const text = speech(cue.speech.key, { units, ...cue.speech.params });
      if (text) feedback?.say?.(text, { priority: 'high' });
    }
    if (cue.haptic && !pageHidden()) feedback?.vibrate?.(cue.haptic);   // muted with the page, like the sounds (§7.11)
    if (cue.toast) dom?.toast?.(t(cue.toast.key, { units, ...cue.toast.params }), { kind: cue.toast.kind ?? 'cue' });
    if (cue.announce) {
      const text = speech(cue.announce.key, { units, ...cue.announce.params }) || t(cue.announce.key, cue.announce.params);
      if (text) dom?.announce?.(text);
    }
  };

  const syncBeat = () => safe(() => {
    const active = recorder.state === 'riding' || recorder.state === 'paused';
    const workout = active ? recorder.stats()?.workout ?? null : null;
    beat.set(beatPlan({ on: settings().feedback?.beat === true, state: recorder.state, hidden: pageHidden(), workout }));
  });

  on(recorder, 'workout-step', (p) => safe(() => {
    deliver(cues.step(p));
    syncBeat();
  }));
  on(recorder, 'workout-done', (p) => safe(() => {
    deliver(cues.done(p));
    syncBeat();
  }));
  on(recorder, 'sample', (p) => safe(() => {
    if (recorder.goal?.type === 'workout') deliver(cues.sample(p?.stats ?? null));
  }));
  on(recorder, 'state', (p) => {
    if (p?.state === 'idle' || p?.state === 'finished') cues.reset();
    syncBeat();
  });
  on(ctx?.events, 'settings', syncBeat);
  const doc = globalThis.document;
  // a ride that started without a tap (a bike reconnected at launch) gets its beat at the page's first tap
  const onTap = () => { if (!beat.running && recorder.goal?.type === 'workout') syncBeat(); };
  if (typeof doc?.addEventListener === 'function') {
    doc.addEventListener('visibilitychange', syncBeat);
    doc.addEventListener('pointerup', onTap, { capture: true, passive: true });
    offs.push(() => doc.removeEventListener('visibilitychange', syncBeat),
      () => doc.removeEventListener('pointerup', onTap, { capture: true }));
  }
  return () => {
    for (const off of offs.splice(0)) {
      try { off(); } catch { /* gone */ }
    }
    beat.stop();
  };
}

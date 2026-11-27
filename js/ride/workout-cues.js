// Guided workouts — cues (1.3, UX §7.24, §8): what the rider hears, feels and is told when a step starts, in the last
// 3 seconds of a step and when the workout is done. Pure: an injected clock, no DOM, no English (payloads carry
// strings.js keys and typed params). js/ui/workout-audio.js plays them with the rider's Sounds, Spoken updates and
// Vibration choices; nothing plays while the page is hidden, and a second the page processes late (catching up after
// it was frozen) plays nothing, so a burst of old steps never talks over the present.

import { isNum, sayDuration } from '../core/format.js';

/** Timings of the workout cues (UX §7.24, §8; tests assert them). */
export const WORKOUT_CUE_RULES = Object.freeze({
  countdownFrom: 3,                      // one short beep at 3, 2 and 1 s left in every step
  staleMs: 2500,                         // a second or a step processed this late cues nothing
  stepHaptic: Object.freeze([40, 60, 40]),
  doneHaptic: Object.freeze([80, 60, 80]),
});

const C = WORKOUT_CUE_RULES;

/**
 * Spoken length of a step: "2 minutes", "20 seconds", "1 minute 45 seconds" (format.sayDuration words).
 * @param {number} sec
 * @returns {string}
 */
export function sayStepTime(sec) {
  if (!isNum(sec) || sec <= 0) return '';
  const s = Math.round(sec);
  if (s < 60 || s % 60 === 0 || s >= 3600) return sayDuration(s);
  const whole = Math.floor(s / 60) * 60;
  return `${sayDuration(whole)} ${sayDuration(s - whole)}`;
}

/**
 * The spoken line of a step (UX §9.15 `wo.say.step`): "Work, 2 minutes. Knob 12. 60 to 70 RPM." — the knob and the
 * cadence only when the step has them.
 * @param {{ kind: string, sec: number, level: number|null, cadence: [number, number]|null }} step
 * @returns {{ key: string, params: object }}
 */
export function stepSpeech(step) {
  const cad = Array.isArray(step?.cadence) ? step.cadence : null;
  return {
    key: 'wo.say.step',
    params: {
      kind: { key: `wo.kind.${step?.kind ?? 'work'}` },
      time: sayStepTime(step?.sec),
      level: isNum(step?.level) ? step.level : null,
      low: cad ? cad[0] : null,
      high: cad ? cad[1] : null,
    },
  };
}

/**
 * Cue payloads: { kind: 'workout-step'|'workout-count'|'workout-done', sound: 'step'|'count'|'done'|null,
 * speech: { key, params }|null (spoken with high priority), haptic: number[]|null, toast: { key, params, kind }|null,
 * announce: { key, params }|null (the #sr-live text, said like the speech) }.
 */
export class WorkoutCues {
  #now;
  #counted = null;   // "<step index>:<seconds left>" of the last countdown beep

  /** @param {{ now?: () => number }} [opts] injected clock (epoch ms) */
  constructor({ now = Date.now } = {}) {
    this.#now = typeof now === 'function' ? now : Date.now;
  }

  #fresh(at) {
    return !isNum(at) || this.#now() - at <= C.staleMs;
  }

  /**
   * A step started (recorder 'workout-step'): its line, the step sound and a short vibration — the first step at the
   * ride start keeps quiet but for its line (the ride's start sound plays).
   * @param {{ index: number, step: object, at?: number }} p
   * @returns {object|null}
   */
  step(p) {
    if (!p?.step || !this.#fresh(p.at)) return null;
    const first = p.index === 0;
    const line = stepSpeech(p.step);
    return { kind: 'workout-step', sound: first ? null : 'step', speech: line, haptic: first ? null : [...C.stepHaptic],
      toast: null, announce: line };
  }

  /**
   * The workout ended (recorder 'workout-done'): the done sound, "Workout done.", a cue toast and the announcement.
   * @param {{ at?: number }} p
   * @returns {object|null}
   */
  done(p) {
    if (!this.#fresh(p?.at)) return null;
    return { kind: 'workout-done', sound: 'done', speech: { key: 'wo.say.done', params: {} }, haptic: [...C.doneHaptic],
      toast: { key: 'wo.cue.done', params: {}, kind: 'cue' }, announce: { key: 'wo.sr.done', params: {} } };
  }

  /**
   * A recorded second (recorder 'sample' stats): a short beep when 3, 2 or 1 s of the step are left, once each.
   * @param {object|null} stats LiveStats (stats.workout from the recorder)
   * @returns {object|null}
   */
  sample(stats) {
    const w = stats?.workout;
    if (!w || w.done || stats.state !== 'riding') return null;
    const left = w.remainingSec;
    if (!isNum(left) || left < 1 || left > C.countdownFrom) return null;
    const key = `${w.index}:${left}`;
    if (key === this.#counted) return null;
    this.#counted = key;
    if (!this.#fresh(w.at)) return null;
    return { kind: 'workout-count', sound: 'count', speech: null, haptic: null, toast: null, announce: null };
  }

  /** Forget the countdown memory (a new ride). */
  reset() {
    this.#counted = null;
  }
}

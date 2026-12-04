// Step counter from the phone's motion sensor (2.13.0, D43; pure: the view feeds it devicemotion samples). Chrome
// gives motion sensors to a visible page only, so it counts steps only while Momentum is on screen, during an outdoor
// walk or run. Method: the length of the acceleration vector (gravity included), a slow average as the gravity
// baseline, a light low-pass, then one step per swing above `hi` and back below `lo`, at least `minGapMs` apart.
// Steps count only in a run of `startSteps` regular steps, so a shake or a bump adds nothing.

/** Step detection rules (m/s², ms). */
export const STEP_RULES = Object.freeze({
  hi: 1.2,             // swing above the baseline that arms a step
  lo: -0.6,            // swing below the baseline that completes it
  minGapMs: 250,       // at most 4 steps a second (240 a minute)
  maxGapMs: 2000,      // a longer gap breaks the run of steps
  startSteps: 4,       // steps in a row before any of them count
  baseAlpha: 0.02,     // gravity baseline (slow average)
  smoothAlpha: 0.35,   // low-pass on the signal
  cadenceWindowMs: 10_000,
});

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/** Counts steps from motion samples. */
export class StepCounter {
  constructor() {
    this.steps = 0;
    this.base = null;
    this.smooth = 0;
    this.armed = false;
    this.lastStep = null;
    this.pending = 0;
    this.recent = [];
  }

  /**
   * One motion sample.
   * @param {number} t time in ms
   * @param {number} x @param {number} y @param {number} z acceleration including gravity, m/s²
   * @returns {number} the step total
   */
  add(t, x, y, z) {
    if (!isNum(t) || !isNum(x) || !isNum(y) || !isNum(z)) return this.steps;
    const mag = Math.sqrt(x * x + y * y + z * z);
    if (this.base === null) {
      this.base = mag;
      return this.steps;
    }
    this.base += STEP_RULES.baseAlpha * (mag - this.base);
    this.smooth += STEP_RULES.smoothAlpha * (mag - this.base - this.smooth);
    if (!this.armed && this.smooth > STEP_RULES.hi) this.armed = true;
    else if (this.armed && this.smooth < STEP_RULES.lo) {
      this.armed = false;
      this.#step(t);
    }
    return this.steps;
  }

  #step(t) {
    const gap = this.lastStep === null ? null : t - this.lastStep;
    if (gap !== null && gap < STEP_RULES.minGapMs) return;
    if (gap === null || gap > STEP_RULES.maxGapMs) this.pending = 0;
    this.lastStep = t;
    if (this.pending < STEP_RULES.startSteps - 1) {
      this.pending += 1;
      return;
    }
    if (this.pending === STEP_RULES.startSteps - 1) {
      this.steps += this.pending;   // the run is real: its first steps count too
      for (let i = 0; i < this.pending; i++) this.recent.push(t);
      this.pending = STEP_RULES.startSteps;
    }
    this.steps += 1;
    this.recent.push(t);
    const cut = t - STEP_RULES.cadenceWindowMs;
    while (this.recent.length && this.recent[0] < cut) this.recent.shift();
  }

  /**
   * Steps per minute over the last 10 s, 0 when stopped.
   * @param {number} now ms
   * @returns {number}
   */
  cadence(now) {
    if (this.lastStep === null || now - this.lastStep > STEP_RULES.maxGapMs) return 0;
    const cut = now - STEP_RULES.cadenceWindowMs;
    const n = this.recent.filter((v) => v >= cut).length;
    return n < 2 ? 0 : Math.round((n * 60_000) / STEP_RULES.cadenceWindowMs);
  }
}

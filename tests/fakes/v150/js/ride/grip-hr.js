// Grip heart rate from the bike's console (1.2, UX §7.22, ARCHITECTURE §10 D19). Pure: no clock, no DOM.
// The TEB6 console (FitShow module) starts every new grip contact at a default of 72 bpm (the first 1 Hz sample may
// already read 75) and counts up in steps of exactly 3 bpm, about one step every 2 s, until it meets the measured
// pulse — 10 to 42 s in real rides, longer for a high pulse; a contact too short to measure stays at 72. None of
// that is a measurement, so a contact is "measuring" until the count-up stops: the first change that is not +3, or
// a value held for 4 s (the console's 72 only once it has moved off it). A contact that starts above 78 bpm has no
// count-up. A new contact begins after the console's "no contact", after 3 s without a reading unless the values go
// on counting up, or when a counted value falls at once by more than two steps to 78 or less (a quick re-grip).

export const GRIP_WARMUP = Object.freeze({
  defaultBpm: 72,   // the console's value at the start of every contact
  startMax: 78,     // bpm: a contact starting above this is settled at once (no count-up)
  step: 3,          // bpm: the console's count-up step
  holdMs: 4000,     // a value held this long = the measured pulse (the default 72: only after it moved)
  gapMs: 3000,      // no grip reading for this long = possibly let go (a new contact unless still counting up)
  dropSteps: 2,     // a counted value falling by more than this many steps at once to ≤ startMax = a quick re-grip
});

/**
 * One grip contact after another: push() every valid grip reading (30–240 bpm), release() when the console says
 * the grips were let go. push() returns the value to use, or null while the console is still counting up.
 */
export class GripHrFilter {
  #state = 'none';            // 'none' (no contact) | 'measuring' | 'settled'
  #last = null;               // measuring: the count-up's latest value · settled: the latest value
  #changedAt = 0;             // measuring: when it reached that value
  #moved = false;             // measuring: the count-up has stepped at least once
  #lastAt = -Infinity;        // the latest reading

  /**
   * @param {number} bpm a valid grip reading
   * @param {number} at its time, ms
   * @returns {number|null} the reading, or null while the contact is measuring
   */
  push(bpm, at) {
    const W = GRIP_WARMUP;
    const gap = at - this.#lastAt > W.gapMs;
    this.#lastAt = Math.max(this.#lastAt, at);
    if (this.#state === 'measuring' && gap) {
      // no reading for a while (a lost link, a slow console): the same count-up if the value went on climbing in steps
      const d = bpm - this.#last;
      if (!(d >= 0 && d % W.step === 0)) this.#state = 'none';
    } else if (this.#state === 'settled') {
      // fell at once into the console's start range: a quick re-grip, counting up again
      if (bpm <= W.startMax && this.#last - bpm > W.dropSteps * W.step) return this.#begin(bpm, at);
      if (gap) this.#state = 'none';
    }
    if (this.#state === 'none') return bpm > W.startMax ? this.#settle(bpm) : this.#begin(bpm, at);
    if (this.#state === 'settled') return this.#settle(bpm);
    const d = bpm - this.#last;
    if (d === 0) {
      const held = at - this.#changedAt >= W.holdMs;
      return held && (this.#moved || bpm !== W.defaultBpm) ? this.#settle(bpm) : null;
    }
    // +3 (or +6: two steps between two 1 Hz samples), or any number of steps across a gap: still counting up
    if (d > 0 && d % W.step === 0 && (d <= 2 * W.step || gap)) {
      this.#last = bpm;
      this.#changedAt = at;
      this.#moved = true;
      return null;
    }
    return this.#settle(bpm);
  }

  /** The console reported "no contact" (0 bpm): the next reading starts a new contact. */
  release() {
    this.#state = 'none';
  }

  /**
   * True while a contact is measuring and its latest reading is at most `freshMs` old at `now`.
   * @param {number} now ms
   * @param {number} freshMs
   */
  measuring(now, freshMs) {
    return this.#state === 'measuring' && now - this.#lastAt <= freshMs;
  }

  /** @returns {'none'|'measuring'|'settled'} */
  get state() {
    return this.#state;
  }

  #begin(bpm, at) {
    this.#state = 'measuring';
    this.#last = bpm;
    this.#changedAt = at;
    this.#moved = false;
    return null;
  }

  #settle(bpm) {
    this.#state = 'settled';
    this.#last = bpm;
    return bpm;
  }
}

/**
 * A saved 1 Hz heart-rate stream with each contact's count-up removed (the same rules as GripHrFilter; a second
 * without a value means the grips were free, as the recorder stores no value after 5 s without a reading). Rides
 * recorded before 1.2 kept a value 5 s after letting go, so a quick re-grip shows as a sudden fall to the console's
 * start — the drop rule catches it.
 * @param {Array<number|null>} hr
 * @param {number[]} t seconds of the ride clock, one per sample
 * @returns {{ hr: Array<number|null>, removed: number }} a new array; removed = the seconds that lost their value
 */
export function cleanGripHr(hr, t) {
  const filter = new GripHrFilter();
  const out = [];
  let removed = 0;
  for (let i = 0; i < (Array.isArray(hr) ? hr.length : 0); i += 1) {
    const v = hr[i];
    if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) {
      filter.release();
      out.push(v ?? null);
      continue;
    }
    const at = Number.isFinite(t?.[i]) ? t[i] * 1000 : i * 1000;
    const kept = filter.push(v, at);
    if (kept === null) removed += 1;
    out.push(kept);
  }
  return { hr: out, removed };
}

// Grip heart rate from the bike's console (1.2, UX §7.22, ARCHITECTURE §10 D19). Pure: no clock, no DOM.
// The TEB6 console (FitShow module) starts every new grip contact at a default of 72 bpm (the first 1 Hz sample may
// already read 75) and counts up in steps of exactly 3 bpm, about one step every 2 s, until it meets the measured
// pulse — 10 to 42 s in real rides; a contact too short to measure stays at 72. None of that is a
// measurement, so a contact is "measuring" until the count-up stops: the first change that is not +3, or a value
// held for 4 s once it has moved off its start. A contact that starts above 78 bpm has no count-up.

export const GRIP_WARMUP = Object.freeze({
  startMax: 78,     // bpm: a contact starting above this is settled at once (no count-up)
  step: 3,          // bpm: the console's count-up step
  holdMs: 4000,     // a value held this long after the count-up moved = the measured pulse
  maxMs: 60000,     // a contact is never "measuring" for longer than this
  gapMs: 3000,      // no grip reading for this long = the grips were let go (the next reading is a new contact)
});

/**
 * One grip contact after another: push() every valid grip reading (30–240 bpm), release() when the console says
 * the grips were let go. push() returns the value to use, or null while the console is still counting up.
 */
export class GripHrFilter {
  #state = 'none';            // 'none' (no contact) | 'measuring' | 'settled'
  #last = null;               // the count-up's latest value
  #changedAt = 0;             // when it reached that value
  #startAt = 0;               // when the contact started
  #moved = false;             // the count-up has stepped at least once
  #lastAt = -Infinity;        // the latest reading

  /**
   * @param {number} bpm a valid grip reading
   * @param {number} at its time, ms
   * @returns {number|null} the reading, or null while the contact is measuring
   */
  push(bpm, at) {
    if (this.#state !== 'none' && at - this.#lastAt > GRIP_WARMUP.gapMs) this.#state = 'none';
    this.#lastAt = Math.max(this.#lastAt, at);
    if (this.#state === 'none') {
      if (bpm > GRIP_WARMUP.startMax) {
        this.#state = 'settled';
        return bpm;
      }
      this.#state = 'measuring';
      this.#last = bpm;
      this.#changedAt = at;
      this.#startAt = at;
      this.#moved = false;
      return null;
    }
    if (this.#state === 'settled') return bpm;
    if (bpm === this.#last) {
      if (this.#moved && at - this.#changedAt >= GRIP_WARMUP.holdMs) return this.#settle(bpm);
    } else if (bpm - this.#last === GRIP_WARMUP.step) {
      this.#last = bpm;
      this.#changedAt = at;
      this.#moved = true;
    } else {
      return this.#settle(bpm);
    }
    return at - this.#startAt >= GRIP_WARMUP.maxMs ? this.#settle(bpm) : null;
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

  #settle(bpm) {
    this.#state = 'settled';
    return bpm;
  }
}

/**
 * A saved 1 Hz heart-rate stream with each contact's count-up removed (the same rules as GripHrFilter; a second
 * without a value means the grips were free, as the recorder stores no value after 5 s without a reading).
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

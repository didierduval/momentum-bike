// Grip heart rate from the bike's console (1.2, UX §7.22, ARCHITECTURE §10 D19). Pure: no clock, no DOM.
// The TEB6 console (FitShow module) does not show the pulse it measures straight away: from the start of a contact it
// moves its number towards it in steps of 2 or 3 bpm, about one every 2 s — up from its default of 72 (the first 1 Hz
// sample may already read 75), but also from other values, and down as well, sometimes back and forth before it
// climbs. That can take most of a minute; a contact too short to measure stays where it started.
// None of it is a measurement, so a contact is "measuring" until the console's number changes by 1 bpm (the pulse
// itself: a moving console never steps by 1), holds one value for 4 s after it moved, or holds its first value for
// 8 s (never the console's 72), or jumps by more than two steps. 2.10.6 (D19): before, only a count-up from 72 in +3
// steps was measuring, so a contact starting above 78, a step down, or a 2-bpm step let the rest of the count through.
// A new contact begins after the console's "no contact", after 3 s without a reading, or when a value falls at once by
// more than two steps (a quick re-grip: the console starts again lower).

export const GRIP_WARMUP = Object.freeze({
  defaultBpm: 72,     // the console's value at the start of a contact: held alone, it is never a pulse
  step: 3,            // bpm: the console's largest step
  minStep: 2,         // bpm: its smallest one — a change of 1 bpm is the measured pulse
  holdMs: 4000,       // a value held this long once the console moved = the measured pulse
  firstHoldMs: 8000,  // a contact's first value held this long (not 72) = the measured pulse
  gapMs: 3000,        // no grip reading for this long = possibly let go: a new contact
  dropSteps: 2,       // a value falling by more than this many steps at once = a quick re-grip
});

/** 2.10.6 (D19): the saved-ride cleanup's version — rides cleaned (or recorded) with these rules carry it. */
export const GRIP_CLEAN_VERSION = 2;

/**
 * The cleanup mark a ride or streams record carries: 0 none, 1 the 1.2 rules (`gripHrClean: true`), 2 these.
 * @param {unknown} mark
 * @returns {number}
 */
export function gripCleanLevel(mark) {
  if (mark === true) return 1;
  return typeof mark === 'number' && Number.isInteger(mark) && mark > 0 ? mark : 0;
}

/**
 * One grip contact after another: push() every valid grip reading (30–240 bpm), release() when the console says
 * the grips were let go. push() returns the value to use, or null while the console is still moving towards it.
 */
export class GripHrFilter {
  #state = 'none';            // 'none' (no contact) | 'measuring' | 'settled'
  #last = null;               // measuring: the console's latest value · settled: the latest value
  #changedAt = 0;             // measuring: when it reached that value
  #moved = false;             // measuring: the console's number has changed at least once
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
    if (this.#state === 'settled') {
      // fell at once by more than two steps: a quick re-grip, the console starts again
      if (this.#last - bpm > W.dropSteps * W.step) return this.#begin(bpm, at);
      if (gap) this.#state = 'none';
    }
    // a new contact, or a lost link in the middle of one: measuring again from this value
    if (this.#state === 'none' || (this.#state === 'measuring' && gap)) return this.#begin(bpm, at);
    if (this.#state === 'settled') return this.#settle(bpm);
    const d = bpm - this.#last;
    if (d === 0) {
      const held = at - this.#changedAt;
      const done = this.#moved ? held >= W.holdMs : bpm !== W.defaultBpm && held >= W.firstHoldMs;
      return done ? this.#settle(bpm) : null;
    }
    const size = Math.abs(d);
    // a step of 2 or 3 either way (or two of them between two 1 Hz samples): the console still moving
    if (size >= W.minStep && size <= 2 * W.step) {
      this.#last = bpm;
      this.#changedAt = at;
      this.#moved = true;
      return null;
    }
    if (d < -W.dropSteps * W.step) return this.#begin(bpm, at);   // fell at once: a re-grip, starting again
    return this.#settle(bpm);                                       // 1 bpm, or a jump up: the pulse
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
 * A saved 1 Hz heart-rate stream with each contact's warm-up removed (the same rules as GripHrFilter; a second
 * without a value means the grips were free, as the recorder stores no value after 5 s without a reading). Rides
 * recorded before 1.2 kept a value 5 s after letting go, so a quick re-grip shows as a sudden fall — the drop rule
 * catches it.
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

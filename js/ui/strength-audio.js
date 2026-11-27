// The player's sound and voice (2.0 H8; UX_SPEC §5.16, PLAN §4.7): StrengthCues (js/train/strength-cues.js) delivered
// through workout-audio.js's exported deliverCue / playTone — tones, vibration, and (Spoken updates on) the longest
// voice line that fits before the next 3-2-1 (≤ (rest − 3.5 s) × 15 characters; `.short` and `.min` forms). Nothing
// plays while the page is hidden.
// S0 STUB: the final export names; H8 writes them.

/**
 * Wire a workout's cues to the speakers: returns a stop function.
 * @param {{ engine: object, cues: object, ctx: object }} deps
 * @returns {() => void}
 */
export function startStrengthFeedback({ engine, cues, ctx }) {
  void engine; void cues; void ctx;
  return () => {};
}

/**
 * The longest form of a voice cue that fits in `sec` seconds of speech (15 characters a second), or ''.
 * @param {{ say?: { key: string, params?: object, short?: string, min?: string }|null }} cue
 * @param {number} sec
 * @returns {string}
 */
export function fitVoiceLine(cue, sec) {
  void cue; void sec;
  return '';
}

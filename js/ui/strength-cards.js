// Strength on Progress (2.0 H10; UX_SPEC §5.17, PLAN §4.8): the strength cards after Totals — the Workouts and Reps
// rows, the week's strength, exercise records once there are some — drawn into the slot views/progress.js gives
// them (its one-line hook), which stays empty (and takes no room) when there is nothing to show. Styles
// css/strength-log.css; copy the H10 block of js/i18n/en.js.
// S0 STUB: the final export name and signature; H10 writes the cards.

/**
 * Fill (or leave empty) Progress's strength slot.
 * @param {HTMLElement} el the slot (div.strength-slot), re-made on every Progress render
 * @param {object} ctx app context
 * @param {{ records?: object[], now?: number }} [opts] the records Progress already loaded
 * @returns {() => void} cleanup, called before the next render and when Progress unmounts
 */
export function mountStrengthCards(el, ctx, { records = [], now = Date.now() } = {}) {
  void el; void ctx; void records; void now;
  return () => {};
}

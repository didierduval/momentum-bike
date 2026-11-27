// What's new (2.0 H9; UX_SPEC §9.27, PLAN §4.10): a one-time card on Ride home — "New: workouts with your body weight
// and bands" + Open Workouts — after the 1.1 cards, never during a ride, closable, remembered per release in
// localStorage 'momentum.ui'. ride-home.js gives it a slot that follows the cards (its one-line hook); the card fills
// the slot or leaves it empty (css: an empty slot takes no room).
// S0 STUB: the final export names and shapes; H9 writes the card.

/**
 * Fill (or leave empty) the what's-new slot of Ride home.
 * @param {HTMLElement} el the slot (div.whats-new-slot)
 * @param {object} ctx app context
 * @returns {() => void} cleanup (listeners, timers), called when Ride home unmounts
 */
export function mountWhatsNew(el, ctx) {
  void el; void ctx;
  return () => {};
}

/**
 * Whether the card of a release is still due: not dismissed, no ride or workout running.
 * @param {{ ui?: object|null, release: string, active?: boolean }} input ui: the 'momentum.ui' memory
 * @returns {boolean}
 */
export function whatsNewDue({ ui = null, release, active = false }) {
  void ui; void release; void active;
  return false;
}

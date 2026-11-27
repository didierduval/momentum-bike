// Back guards for live screens (2.0 H5; UX_SPEC §7.11, ARCHITECTURE §10 D36): Android's Back (a CloseWatcher) and
// the browser's Back (a guard history entry, pushed only after a user activation that came after the last Back —
// Chrome's history-manipulation intervention) open the screen's own "Leave?" sheet instead of leaving. H5 moves
// isActivationEvent, gestureTracker and trackHistoryGestures here from js/ui/views/ride-live.js (which re-exports
// them, so tests/review-ride-ui.test.mjs keeps its imports) and adds createBackGuard for the live ride and the player.
// S0 STUB: the final export names and shapes with inert bodies — nothing imports this file before H5 fills it.

/**
 * Whether an input event grants a user activation (keydown except Esc; pointerup, touchend, mousedown).
 * @param {{ type: string, key?: string }|null} ev
 * @param {{ isActive: boolean }|null} [userActivation]
 * @returns {boolean}
 */
export function isActivationEvent(ev, userActivation = null) {
  void ev; void userActivation;
  return false;
}

/**
 * Follow activations and the browser's own Backs.
 * @param {object} [win]
 * @param {{ isActivation?: (ev: object) => boolean }} [opts]
 * @returns {{ pushAllowed(): boolean, dispose(): void }}
 */
export function gestureTracker(win = globalThis, { isActivation = isActivationEvent } = {}) {
  void win; void isActivation;
  return { pushAllowed: () => false, dispose() {} };
}

/**
 * The page-wide tracker, started on first use.
 * @returns {{ pushAllowed(): boolean, dispose(): void }|null}
 */
export function trackHistoryGestures() {
  return null;
}

/**
 * A Back guard for one live screen: `onBack` runs instead of leaving, until released.
 * @param {{ href: string, onBack: () => void, key?: string }} opts href: the screen's hash ('#/train', '#/ride')
 * @returns {{ arm(): void, release(): void, dispose(): void }}
 */
export function createBackGuard(opts) {
  void opts;
  return { arm() {}, release() {}, dispose() {} };
}

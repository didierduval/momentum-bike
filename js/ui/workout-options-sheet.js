// The Workout options sheet (2.0 H7; UX_SPEC §5.16, PLAN §2-A #53, §4.7): Get ready · Move on by itself · Rep sets ·
// Spoken updates · Moving pictures — settings.strength and display.figures, saved at once. Opened from the get-ready
// screen, the player's ⋯ and the Workouts tab's ⋯; from 2.1 its row builders also make Settings › Strength. Copy: the
// H8 block of js/i18n/en.js.
// S0 STUB: the final export names; H7 builds the sheet.

/**
 * Open the sheet.
 * @param {object} ctx app context (ctx.ui.sheet, ctx.settings, ctx.saveSettings)
 * @returns {() => void} close
 */
export function openWorkoutOptions(ctx) {
  void ctx;
  return () => {};
}

/**
 * The sheet's rows, for the sheet itself and (2.1) Settings › Strength.
 * @param {object} ctx
 * @returns {HTMLElement[]}
 */
export function workoutOptionRows(ctx) {
  void ctx;
  return [];
}

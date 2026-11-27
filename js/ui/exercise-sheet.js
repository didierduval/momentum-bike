// The exercise sheet (2.0 H9; UX_SPEC §5.14, PLAN §4.3): a 280 px stage with the moving figure (js/ui/figure.js) and
// its pause button, the name, tags, USUAL dose, HOW TO (three tips), EASIER AND HARDER (open in the same sheet), YOUR
// RECORDS once done, the safety line "Start light. Stop if anything hurts." and a footer by context. Opened from a
// catalogue tile, a workout-page row, the player's ⋯ ("How to do this exercise"), the editor's and picker's ⓘ (2.1);
// deep link #/workouts?ex=<id>. Styles css/workouts.css.
// S0 STUB: the final export name and signature; H9 builds the sheet.

/**
 * Open the sheet of one exercise.
 * @param {object} ctx app context
 * @param {string} id a catalogue id or 'cx-…'
 * @param {{ context?: 'catalogue'|'workout'|'player'|'picker'|'editor' }} [opts] decides the footer
 * @returns {() => void} close
 */
export function openExerciseSheet(ctx, id, { context = 'catalogue' } = {}) {
  void ctx; void id; void context;
  return () => {};
}

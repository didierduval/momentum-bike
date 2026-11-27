// Your own exercises (2.1 H5; UX_SPEC §5.15, PLAN §3.2, §4.4): the sheet that makes or edits one (.sheet--myex: Name
// ≤ 40, Equipment, Measure, Each side, "Looks like" — 10 suggested catalogue figures and More… — Areas, Tips 3 × ≤ 80)
// and the list "Your own exercises" from the Workouts tab's ⋯ (at most 50; one used in a workout cannot be deleted:
// "Used in Upper body 20 and Legs 15. Remove it there first."). Saved in kv 'library'.exercises through
// ctx.library.update(fn); typed text, never translated; an own exercise borrows a catalogue figure. Copy: `myex.*`
// (the H5 block of js/i18n/en.js); styles css/editor.css.
// S0 STUB: the final export names and signatures; H5 builds the sheets.

/**
 * Make a new exercise (id null) or edit one of yours.
 * @param {object} ctx app context (ctx.library)
 * @param {{ id?: string|null, onSaved?: (exercise: object) => void }} [opts] id: 'cx-…'; onSaved: the picker adds it
 * @returns {() => void} close
 */
export function openMyExerciseSheet(ctx, { id = null, onSaved } = {}) {
  void ctx; void id; void onSaved;
  return () => {};
}

/**
 * The list of your own exercises (the Workouts tab's ⋯ "Your own exercises"): edit, delete (when no workout uses
 * it), "+ New exercise".
 * @param {object} ctx
 * @returns {() => void} close
 */
export function openMyExercises(ctx) {
  void ctx;
  return () => {};
}

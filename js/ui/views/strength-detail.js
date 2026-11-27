// The strength summary and detail (2.0 H10; UX_SPEC §5.17, PLAN §4.8): #/ride/<id>?new=1 and #/ride/<id> for every
// record that is not a ride — detail.js hands them over by kind (its one-line hook). What you did (sets, reps, time,
// the volume through fmtLoad), last time's numbers, new bests (`ex:` PR keys), "How did it feel?" (the summary is saved
// first), the exercises with their sets, heart rate with a strap, notes, rename, delete with Undo. Styles
// css/strength-log.css; copy the H10 block of js/i18n/en.js.
// S0 STUB: the final export names and signatures; H10 builds both pages. Until then the detail shell stays as drawn.

/**
 * Draw the summary of a just-saved workout (#/ride/<id>?new=1) into `el`.
 * @param {HTMLElement} el the #view outlet
 * @param {object} record a strength record (or another non-ride kind)
 * @param {object} ctx app context
 * @returns {() => void} cleanup, called when the view unmounts
 */
export function renderStrengthSummary(el, record, ctx) {
  void el; void record; void ctx;
  return () => {};
}

/**
 * Draw the detail of a workout (#/ride/<id>) into `el`.
 * @param {HTMLElement} el the #view outlet
 * @param {object} record
 * @param {object} ctx
 * @returns {() => void} cleanup
 */
export function renderStrengthDetail(el, record, ctx) {
  void el; void record; void ctx;
  return () => {};
}

// The repair pass (2.0 H4; ARCHITECTURE §10 D32, PLAN §1.8, §3.11): an older app's "Recalculate all rides" rewrites
// a workout's summary as if it were a ride (its sets survive in `strength`). At start-up, in the background after
// cleanSavedGripHr(), js/app.js runs this pass: every strength record whose summary disagrees with its sets
// (strength-summary.needsRepair) gets its summary rebuilt (summarizeStrength) and is written back once.
// S0 STUB: the final export name and signature; H4 writes it.

/**
 * Rebuild the strength summaries an older app rewrote.
 * @param {object} ctx app context (ctx.db, ctx.settings, ctx.events)
 * @returns {Promise<{ repaired: number }>}
 */
export async function repairStrengthRecords(ctx) {
  void ctx;
  return { repaired: 0 };
}

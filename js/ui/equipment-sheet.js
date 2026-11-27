// My equipment (2.1 H5; UX_SPEC §5.15, PLAN §3.3, §4.4, ARCHITECTURE §10 D33): the sheet (.sheet--equipment) opened
// from Settings › Strength (2.1 H6's row), the Workouts tab's ⋯ and the catalogue's ⋯ — switches Mat · Chair or bench ·
// Door anchor; BANDS and MINI-BANDS rows (a drawn colour dot, "Red · Medium · 15–35 lb", edit and delete; "+ Add a
// band": 9 colour chips, 5 strengths, an optional label); DUMBBELLS and KETTLEBELLS chips (+ Other…, "I have them in
// pairs"). Every change saves at once through ctx.library.update(fn) (js/core/library.js validateEquipment); the 2.0
// chips' answers are kept. Copy: `equipSheet.*` (the H5 block of js/i18n/en.js), the names `equip.*` and `band.*`
// (F1's); weights through format.fmtLoad, never a literal unit. Styles css/editor.css.
// S0 STUB: the final export names and signatures; H5 builds the sheet.

/**
 * Open the sheet.
 * @param {object} ctx app context (ctx.library, ctx.settings for the units)
 * @param {{ onClose?: () => void }} [opts]
 * @returns {() => void} close
 */
export function openEquipmentSheet(ctx, { onClose } = {}) {
  void ctx; void onClose;
  return () => {};
}

/**
 * The value of the My equipment row (Settings › Strength) and of the sheet's openers: "3 bands · 4 dumbbells", or
 * "Body weight only" when nothing is listed.
 * @param {object|null} equipment kv 'library'.equipment (validateEquipment)
 * @returns {string}
 */
export function equipmentRowValue(equipment) {
  void equipment;
  return '';
}

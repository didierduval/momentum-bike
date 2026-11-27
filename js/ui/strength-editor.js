// The strength editor's sheets (2.1 H5; UX_SPEC §5.15, PLAN §4.6): the format chooser ("How should it run?": Circuit ·
// Sets · Intervals · Superset as radio cards, then Continue), a block's ⋯ menu (Change format · Duplicate · Move up ·
// Move down · Delete block), the dose sheet (titled with the exercise: Measure, Sets, Reps or Time, Each side, Weight
// or Band, Rest after each set, "Last time"; Done, and Replace · Duplicate · Remove) and the picker ("Add exercise",
// full height: the catalogue's search, chips and "Only what I have", an ⓘ per row opening the exercise sheet, "Your own
// exercise" last). Each sheet hands its result back through a callback; the draft itself lives in
// js/ui/views/edit.js (js/core/strength-draft.js). Copy: the H5 block of js/i18n/en.js (`sed.*`, `picker.*`,
// `blockmenu.*`); loads through format.fmtLoad; form controls from js/ui/controls.js; styles css/editor.css.
// S0 STUB: the final export names and signatures; H5 builds the sheets.

/**
 * "How should it run?" — the format of a new workout (or Change format of a block).
 * @param {object} ctx app context
 * @param {{ value?: 'circuit'|'sets'|'intervals'|'superset', onChoose?: (format: string) => void }} [opts] value:
 *   the card checked first
 * @returns {() => void} close
 */
export function openFormatChooser(ctx, { value = 'circuit', onChoose } = {}) {
  void ctx; void value; void onChoose;
  return () => {};
}

/**
 * A block's ⋯ menu.
 * @param {object} ctx
 * @param {{ index: number, count: number, kind?: 'warmup'|'main'|'cooldown',
 *   onAction?: (action: 'format'|'duplicate'|'up'|'down'|'delete') => void }} opts index / count: its place among
 *   the main blocks (Move up / Move down show where they can move)
 * @returns {() => void} close
 */
export function openBlockMenu(ctx, { index, count, kind = 'main', onAction } = {}) {
  void ctx; void index; void count; void kind; void onAction;
  return () => {};
}

/**
 * The dose sheet of one exercise in a block; every change applies at once.
 * @param {object} ctx
 * @param {{ item: import('../core/strength.js').StrengthItem, format: string, prev?: object|null,
 *   onChange?: (patch: object) => void, onAction?: (action: 'replace'|'duplicate'|'remove') => void }} opts
 *   format: its block's (a circuit says "Set by the rounds: 3"); prev: "Last time" (strength-records.lastSets)
 * @returns {() => void} close
 */
export function openDoseSheet(ctx, { item, format, prev = null, onChange, onAction } = {}) {
  void ctx; void item; void format; void prev; void onChange; void onAction;
  return () => {};
}

/**
 * The exercise picker ("Add exercise"): a tap adds the exercise and announces "Added Push-up.".
 * @param {object} ctx
 * @param {{ format?: string, onPick?: (exerciseId: string) => void }} [opts] format: the block's, for the default dose
 * @returns {() => void} close
 */
export function openPicker(ctx, { format = 'circuit', onPick } = {}) {
  void ctx; void format; void onPick;
  return () => {};
}

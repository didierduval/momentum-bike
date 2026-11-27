// The Workouts tab's model (2.0 H9; UX_SPEC §5.13–5.14, PLAN §4.2–4.3): pure lists, filters and search for the tab,
// its sub-lists and the exercise catalogue — rows with their meta ("About 20 min · 6 exercises · band"), equipment and
// area chips (OR within a row), the accent-blind search in the UI language, sorted by Intl.Collator. Returns keys and
// typed params or plain data; views/workouts.js draws it. Pure: no DOM, no clock (callers pass `now`).
// S0 STUB: the final export names and shapes; H9 writes them and tests/workouts-ui.test.mjs.

/**
 * Text folded for matching: lower case, accents and marks removed ("Pompes inclinées" → "pompes inclinees").
 * @param {unknown} text
 * @returns {string}
 */
export function foldText(text) {
  return String(text ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

/**
 * The tab's sections and rows (My workouts, Library, Exercises, Plans).
 * @param {{ settings?: object, library?: object, records?: object[], now?: number }} input
 * @returns {{ sections: object[] }}
 */
export function workoutsModel(input) {
  void input;
  return { sections: [] };
}

/**
 * The catalogue's tiles after the filters and the search.
 * @param {object[]} exercises
 * @param {{ query?: string, equip?: string[], areas?: string[], nameOf?: (x: object) => string, locale?: string }} [opts]
 * @returns {object[]}
 */
export function exerciseTiles(exercises, opts = {}) {
  void opts;
  return Array.isArray(exercises) ? [...exercises] : [];
}

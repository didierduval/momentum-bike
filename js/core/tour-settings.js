// What the walkthrough keeps (4.10, ARCHITECTURE §10 D74): the rider's choices and what has been seen — settings.tour, each
// field synced on its own, so that a second device does not begin again. Pure and import-free (js/core/settings.js reads it
// while it loads).

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const timeOrNull = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.round(v) : null);

export const TOUR_DEFAULTS = Object.freeze({
  button: true,     // the [?] at the head of every page
  hint: true,       // its soft glow until it was tapped once
  full: true,       // a page's tour with every step; false: only the main ones
  first: null,      // the first tour: 'due' once the setup has closed, 'done' when it was seen or left; null: has the app already
  seen: null,       // when the [?] was tapped first (ms)
  hintFrom: null,   // when the glow was first shown (ms)
});

/** The glow ends by itself after so many days. */
export const HINT_DAYS = 7;

/** @param {unknown} raw @returns {typeof TOUR_DEFAULTS} */
export function validateTour(raw) {
  const s = isObj(raw) ? raw : {};
  return {
    button: s.button !== false,
    hint: s.hint !== false,
    full: s.full !== false,
    first: ['due', 'done'].includes(s.first) ? s.first : null,
    seen: timeOrNull(s.seen),
    hintFrom: timeOrNull(s.hintFrom),
  };
}

/** Whether the [?] glows now. @param {typeof TOUR_DEFAULTS} tour @param {number} now */
export const hintOn = (tour, now) => !!tour && tour.button && tour.hint && tour.seen === null
  && (tour.hintFrom === null || now - tour.hintFrom < HINT_DAYS * 86_400_000);

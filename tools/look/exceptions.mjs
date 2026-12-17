// What check.mjs may overlook, and why. Keep it short: a new line needs a reason that a reader believes. check.mjs says
// when a line takes nothing away any more; then it goes.

/** @type {{ sel: string, kinds: ('sideways'|'outside'|'hidden'|'cut'|'wide')[], why: string }[]} */
export const EXCEPTIONS = [
  { sel: '.rhead__sub', kinds: ['cut'], why: 'the small line under the ride\'s clock ends in "…": its ring beside it says the same, the clock matters' },
];

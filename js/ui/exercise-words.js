// What an exercise can be found by besides its name (4.6, ARCHITECTURE §10 D69): what it trains, what it needs and its kind,
// as the app calls them and as people do ("legs", "abs", "band"), its other names ("press-up") and its English name. The
// catalogue, the picker and the search of the whole app read them here, so that all three find the same exercises. The
// words are js/core/search-words.js; nothing of this is shown.

import { styleOf } from '../core/exercises.js';
import { LANG } from '../core/format.js';
import { fold, ready } from '../core/search.js';
import { AREA_WORDS, EQUIP_WORDS, EXERCISE_WORDS, PATTERN_WORDS, STYLE_WORDS, wordsOf } from '../core/search-words.js';
import { STRINGS as EN } from '../i18n/en.js';   // the English names, in every language
import { STRINGS, t } from './strings.js';

/** Folded once per exercise: the search runs at every letter typed. */
const known = new WeakMap();

const list = (v) => (Array.isArray(v) ? v : []);

/**
 * An exercise's other words, folded, for exercises.searchExercises({ wordsOf }).
 * @param {object} x a catalogue entry or one of the rider's own
 * @returns {import('../core/search.js').SearchText} alias: its other names; words: what it trains, needs and is
 */
export function exerciseWords(x) {
  const before = known.get(x);
  if (before) return before;
  const own = wordsOf(EXERCISE_WORDS, x.id, LANG);
  const words = [t('wt.exercises')];
  const far = [...own.far];
  for (const [label, table, id] of [
    ...list(x.area).map((a) => [`exc.area.${a}`, AREA_WORDS, a]),
    ...[x.equip, ...list(x.equipAlt), ...list(x.props)].map((k) => [`equip.${k}`, EQUIP_WORDS, k]),
    [`exc.style.${styleOf(x)}`, STYLE_WORDS, styleOf(x)],
    ['', PATTERN_WORDS, x.pattern],
  ]) {
    const more = wordsOf(table, id, LANG);
    if (STRINGS[label]) words.push(t(label), EN[label]);
    words.push(...more.near);
    far.push(...more.far);
  }
  // a word of the name the rider gave is as good as another name: "arm" finds their "Arm circles" before all that trains the arms
  const given = x.id.startsWith('cx-') ? fold(x.name).split(' ').filter((w) => w.length > 2) : [];
  const out = ready({ alias: [EN[`ex.${x.id}.name`] ?? '', ...own.near, ...given], words, far });
  known.set(x, out);
  return out;
}

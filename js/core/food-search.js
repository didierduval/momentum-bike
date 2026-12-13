// Looking up a food (4.0): the built-in list's lines as foods, and the order of what a few typed letters find — the
// language's own name first, then the other languages and other words; accents, capitals, œ and ß make no difference. Pure.

const LANGS = Object.freeze(['en', 'fr', 'de']);

/** Letters as they are compared: lower case, no accents, œ → oe, ß → ss, anything else than a letter or digit a space. */
export function fold(text) {
  return String(text ?? '').toLowerCase().replace(/œ/g, 'oe').replace(/æ/g, 'ae').replace(/ß/g, 'ss')
    .normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

const AMOUNT_RE = /^(\d+(?:\.\d+)?)([pm]?)$/;
const numOrNull = (s) => (s === '' || s === undefined ? null : Number(s));

/**
 * One line of js/core/food-list.js as a Food (js/core/food.js) with its names, or null.
 * @param {string} line @param {'en'|'fr'|'de'} lang
 */
export function parseFoodLine(line, lang) {
  const p = line.split(';');
  if (p.length !== 13) return null;
  const size = AMOUNT_RE.exec(p[1]);
  const kcal = numOrNull(p[6]);
  if (!size || kcal === null || !Number.isFinite(kcal)) return null;
  const amount = Number(size[1]);
  const piece = size[2] === 'p';
  const unit = size[2] === 'm' ? 'ml' : 'g';
  const names = { en: p[2], fr: p[3], de: p[4] };
  const own = LANGS.includes(lang) ? lang : 'en';
  return {
    src: 'list', ref: p[0], name: names[own] || names.en, per: 100, unit,
    n: { kcal, protein: numOrNull(p[7]), carbs: numOrNull(p[8]), fat: numOrNull(p[9]), fiber: numOrNull(p[10]),
      sugar: numOrNull(p[11]), salt: numOrNull(p[12]) },
    each: piece ? { unit: 'piece', amount } : { unit: 'portion', amount },
    usual: piece ? { amount: 1, unit: 'piece' } : { amount, unit },
    est: p[0].startsWith('r'),
    words: [...LANGS.filter((l) => l !== own).map((l) => names[l]), p[5]].filter(Boolean).join(' '),
  };
}

/** The whole list in a language. @param {string} text FOOD_LIST @param {string} lang */
export const parseFoodList = (text, lang) => text.split('\n').filter(Boolean).map((l) => parseFoodLine(l, lang)).filter(Boolean);

/** Word endings of a plural or a case, longest first ("eggs", "Eier", "Tomaten", "gâteaux"). */
const ENDINGS = Object.freeze(['en', 'er', 'es', 's', 'x', 'n', 'e']);

/** A folded word as typed and without its ending ("eier" → "eier", "ei"); words of 4 letters and more. */
function forms(w) {
  if (w.length < 4) return [w];
  const end = ENDINGS.find((x) => w.endsWith(x));
  return end ? [w, w.slice(0, -end.length)] : [w];
}

/** How well one typed word fits a folded text: 3 its start, 2 a word's start, 1.5 a word's end (Spiegelei), 1 inside, 0 not. */
function wordFit(q, text) {
  const at = text.indexOf(q);
  if (at < 0) return 0;
  if (at === 0) return 3;
  if (text.includes(` ${q}`)) return 2;
  return q.length >= 2 && `${text} `.includes(`${q} `) ? 1.5 : q.length >= 3 ? 1 : 0;
}

/**
 * How well a typed text fits a food: 0 not at all; more for its name in the language than for other words, for an exact
 * name than for a start, for a start than for the inside of a word. Every typed word must fit.
 * @param {string} query folded @param {{ name: string, words?: string, main?: string }} food with folded texts; main: the
 *   word that says what it is ("rice" in "White rice, cooked"; "gâteau" in "Gâteau au yaourt")
 */
export function foodScore(query, { name, words = '', main = '' }) {
  if (!query) return 0;
  if (name === query) return 1000;
  let score = 0;
  for (const typed of query.split(' ')) {
    const tries = forms(typed);
    // a shortened word must start a word ("ei" is in too many)
    const best = (text) => Math.max(wordFit(typed, text), ...tries.slice(1).map((w) => (wordFit(w, text) >= 2 ? wordFit(w, text) - 0.2 : 0)));
    const own = best(name);
    const other = own ? 0 : best(words);
    if (!own && !other) return 0;
    score += own ? own * 100 : other * 25;
  }
  const first = query.split(' ')[0];
  const same = (w) => forms(w).some((x) => forms(first).includes(x));
  const at = name.split(' ').findIndex(same);
  // a whole word: what the food is, then its first word, then another ("egg" in "Boiled egg" before "eggplant")
  if (main && same(main)) score += at === 0 ? 80 : 170;
  else if (at >= 0) score += at === 0 ? 60 : 110;
  return score / query.split(' ').length;
}

/** The word that says what a food is: the first in French, else the last, of its name before a comma or a bracket. */
function mainWord(name, lang) {
  const head = fold(name.split(/[,(]/)[0]).split(' ');
  return lang === 'fr' ? head[0] : head.at(-1);
}

/**
 * The foods a typed text finds, best first; of equals, the order they came in (so what is eaten often stays ahead).
 * `boost` per food (own foods, foods logged before) lifts it. @template T
 * @param {string} query @param {T[]} foods with name, brand, words, boost
 * @param {{ lang?: string, limit?: number }} [opts] @returns {T[]}
 */
export function searchFoods(query, foods, { lang = 'en', limit = 40 } = {}) {
  const q = fold(query);
  if (!q) return [];
  const hits = [];
  foods.forEach((food, i) => {
    const score = foodScore(q, { name: fold(food.name), words: fold(`${food.brand ?? ''} ${food.words ?? ''}`),
      main: mainWord(food.name, lang) });
    if (score > 0) hits.push({ food, i, score: score + (food.boost ?? 0) });
  });
  return hits.sort((a, b) => b.score - a.score || a.i - b.i).slice(0, limit).map((x) => x.food);
}

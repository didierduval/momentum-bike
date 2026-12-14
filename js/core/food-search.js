// Looking up a food (4.0): the built-in list's lines as foods, and the order of what a few typed letters find — the
// language's own name first, then the other languages and other words. The rules of the search itself (accents, capitals,
// plurals; since 4.6 a wrong letter where nothing fits) are the whole app's: js/core/search.js. Pure.

import { fitScore, fold } from './search.js';

export { fold };

const LANGS = Object.freeze(['en', 'fr', 'de']);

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

/** The word that says what a food is: the first in French, else the last, of its name before a comma or a bracket. */
function mainWord(name, lang) {
  const head = fold(name.split(/[,(]/)[0]).split(' ');
  return lang === 'fr' ? head[0] : head.at(-1);
}

/**
 * The foods a typed text finds, best first; of equals, the order they came in (so what is eaten often stays ahead).
 * `boost` per food (own foods, foods logged before) lifts it. Where nothing fits as typed, a wrong letter is forgiven
 * ("bananna") and words written together are one ("icecream"). @template T
 * @param {string} query @param {T[]} foods with name, brand, words, boost
 * @param {{ lang?: string, limit?: number }} [opts] @returns {T[]}
 */
export function searchFoods(query, foods, { lang = 'en', limit = 40 } = {}) {
  const q = fold(query);
  if (!q) return [];
  const find = (how) => {
    const hits = [];
    foods.forEach((food, i) => {
      const score = fitScore(q, { name: fold(food.name), words: fold(`${food.brand ?? ''} ${food.words ?? ''}`),
        main: mainWord(food.name, lang) }, how);
      if (score > 0) hits.push({ food, i, score: score + (food.boost ?? 0) });
    });
    return hits.sort((a, b) => b.score - a.score || a.i - b.i).slice(0, limit).map((x) => x.food);
  };
  const found = find();
  return found.length ? found : find({ joined: true, typos: new Map() });
}

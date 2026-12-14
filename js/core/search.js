// Finding things by a few typed letters (4.6, ARCHITECTURE §10 D69): one set of rules for every search of the app — foods
// (js/core/food-search.js), exercises (js/core/exercises.js), the settings and the search of the whole app
// (js/ui/search.js). Accents, capitals, parts of words and the order of the words make no difference, a plural finds the
// singular, "pushup" is "push-up"; and where nothing fits as typed, one wrong letter is forgiven. Pure: no DOM, no
// storage, no request — what is typed stays here.

/** Letters as they are compared: lower case, no accents, œ → oe, ß → ss, anything else than a letter or digit a space; the
 * invisible marks where a long word may break ("Einstel-lungen") count as nothing. */
export function fold(text) {
  return String(text ?? '').replace(/[\u00AD\u200B-\u200D\u2060]/g, '').toLowerCase()
    .replace(/œ/g, 'oe').replace(/æ/g, 'ae').replace(/ß/g, 'ss')
    .normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

/** Word endings of a plural or a case, longest first ("eggs", "Eier", "Tomaten", "gâteaux"). */
const ENDINGS = Object.freeze(['en', 'er', 'es', 's', 'x', 'n', 'e']);

/** A folded word as typed and without its ending ("eier" → "eier", "ei"); words of 4 letters and more. */
export function forms(w) {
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

/** A word without its ending fits one that is it, or has another ending ("jambes": "jambe"; not "water": "watts"): 3 the
 * text's first word, 2 a later one. Two letters are a whole word ("eier": "ei"; "ups": "up"). */
function stemFit(stem, text) {
  const at = text.split(' ').findIndex((w) => w.startsWith(stem)
    && (w.length === stem.length || (stem.length > 2 && ENDINGS.includes(w.slice(stem.length)))));
  return at < 0 ? 0 : at === 0 ? 3 : 2;
}

/** Words written together: "pushup" fits "knee push up" where a word starts. One letter ("l'eau") is no word here. */
const JOINED_MIN = 4;
const solid = (text) => text.split(' ').filter((w) => w.length > 1);
const together = (text) => text.replace(/ /g, '');
function joinedFit(q, text) {
  if (q.length < JOINED_MIN) return 0;
  const words = solid(text);
  const twice = q.at(-1) === q.at(-2);   // a letter typed twice ("squatt") is no beginning of the next word ("squat thrust")
  for (let i = 0; i < words.length - 1; i += 1) {
    let one = '';
    for (let j = i; j < words.length && one.length < q.length - (twice ? 1 : 0); j += 1) one += words[j];
    if (one.startsWith(q)) return i === 0 ? 3 : 2;
  }
  return 0;
}

/**
 * How many letters make two words differ — wrong, missing, too many, or two next to each other swapped —, up to `max`
 * (more: max + 1).
 * @param {string} a @param {string} b @param {number} [max]
 */
export function wrongLetters(a, b, max = 2) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before = [];
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const swap = i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1] ? before[j - 2] + 1 : Infinity;
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1), swap);
    }
    if (Math.min(...next) > max) return max + 1;
    [before, row] = [row, next];
  }
  return Math.min(row[b.length], max + 1);
}

const TWO_WRONG_FROM = 9;    // a long word ("Nahrungsergänzung") may hold two
const START_FROM = 5;        // from five letters on, the beginning of a longer word may hold one, from six one too many

/** One typed form against one word of a text: 1.4 the word with a wrong letter, 0.9 the beginning of a longer one, 0 neither. */
function typoWord(q, w) {
  if (w.length < 3 || (q.length <= 4 && q[0] !== w[0])) return 0;
  if (q.length === 3) {
    const missing = w.length === 4 && wrongLetters(q, w, 1) === 1;
    return missing || (w.length === 3 && [...q].sort().join('') === [...w].sort().join('')) ? 1.4 : 0;
  }
  const max = q.length >= TWO_WRONG_FROM ? 2 : 1;
  if (wrongLetters(q, w, max) <= max) return 1.4;
  return q.length >= START_FROM && w.length > q.length && q[0] === w[0]
    && (q.length > START_FROM ? [-1, 0, 1] : [0, 1]).some((d) => wrongLetters(q, w.slice(0, q.length + d), 1) <= 1) ? 0.9 : 0;   // "music": no "muscles"
}

/**
 * A typed word with a wrong letter: 1.4 one of the text's words, 0.9 the beginning of one, 0 neither. Short words are
 * too much alike ("arm", "art"): three letters only with one missing or two swapped, up to four the first must be right.
 * Numbers are never guessed.
 * @param {string} typed @param {string} text @param {Map<string, number>} seen words compared before: many things share them
 */
function typoFit(typed, text, seen) {
  if (typed.length < 3 || /\d/.test(typed)) return 0;
  let best = 0;
  for (const w of text.split(' ')) {
    const key = `${typed} ${w}`;
    let fit = seen.get(key);
    if (fit === undefined) {
      // a missing ending on top of a wrong letter only in a longer word ("dumbells": "dumbbell")
      fit = Math.max(0, ...(typed.length >= 6 ? forms(typed) : [typed]).map((q) => typoWord(q, w)));
      seen.set(key, fit);
    }
    best = Math.max(best, fit);
  }
  return best;
}

/**
 * @typedef {object} SearchText  what a thing can be found by; every text folded (ready())
 * @property {string} name what it is called on the screen
 * @property {readonly string[]} [alias] its other names: an exact one is nearly as good as the name
 * @property {string|readonly string[]} [words] what it is about, worth less: what an exercise trains, the page a setting is on
 * @property {readonly string[]} [far] its names in the other languages: asked where nothing else fits
 * @property {string} [help] its explanation: comes last, and only where one of its words begins
 * @property {string} [main] the word that says what it is ("rice" in "White rice, cooked"; "gâteau" in "Gâteau au yaourt")
 * @property {string} [all] alias and words in one, with and without the spaces: what is not in it cannot fit (ready())
 */

/** Texts as written → folded, ready for fitScore(). @param {SearchText} text @returns {SearchText} */
export function ready({ name = '', alias = [], words = [], far = [], help = '' }) {
  const all = (list) => [...new Set([list].flat().map(fold))].filter(Boolean);
  const folded = fold(name);
  const out = { name: folded, alias: all(alias).filter((x) => x !== folded), words: all(words), far: all(far), help: fold(help) };
  const texts = [...out.alias, ...out.words];
  return { ...out, all: `${texts.join('|')}|${texts.map((x) => solid(x).join('')).join('|')}` };
}

const NAME = 100;
const ALIAS = 60;
const WORDS = 25;
const HELP = 10;
// a word that is a whole entry of those lists was meant ("Rücken", more than the end of "Schulterdrücken")
const WHOLE_ALIAS = 290;
const WHOLE_WORD = 175;
/** Below this only a word about the thing fits (the tab it is under): nothing to lift it for. */
const LIFT_FROM = 100;
const EMPTY = Object.freeze([]);
const asList = (x) => (Array.isArray(x) ? x : x ? [x] : EMPTY);

/**
 * How well a typed text fits a thing: 0 not at all; more for its name than for other words, for an exact name than for
 * a start, for a start than for the inside of a word. Every typed word must fit.
 * @param {string} query folded @param {SearchText} text
 * @param {{ joined?: boolean, typos?: Map<string, number>|null, far?: boolean, help?: boolean }} [how] joined: words written
 *   together, the words in their order, whole phrases; typos: a wrong letter where a word does not fit as typed (the map
 *   keeps what was compared); far: the other languages count too; help: the explanation does
 */
export function fitScore(query, text, { joined = false, typos = null, far = false, help = false } = {}) {
  if (!query) return 0;
  const { name, main = '' } = text;
  if (name === query) return 1000;
  const typed = query.split(' ');
  const shorter = typed.map((q) => (joined && q.length === 3 && q.endsWith('s') ? q.slice(0, 2) : forms(q)[1] ?? ''));
  if (text.all !== undefined && !typos && !far && !help) {   // quickly past what cannot fit
    const glued = solid(name).join('');
    if (typed.some((q, i) => !name.includes(shorter[i] || q) && !text.all.includes(shorter[i] || q) && !glued.includes(shorter[i] || q))) return 0;
  }
  const also = asList(text.alias);
  const about = far ? [...asList(text.words), ...asList(text.far)] : asList(text.words);
  const one = together(query);
  const phrase = joined && one.length >= JOINED_MIN;
  if (phrase && together(name) === one) return 990;
  const fit = (i, where) => {
    const [q, short] = [typed[i], shorter[i]];
    // a shortened word must start a word ("ei" is in too many)
    const start = (f) => (f >= 2 ? f - 0.2 : 0);
    // and so must one of up to three letters, but in a food's name ("son" is in "maison", "eau" in "nouveau")
    const whole = wordFit(q, where);
    let best = Math.max(joined && q.length <= 3 && whole < 2 ? 0 : whole, short ? start(joined ? stemFit(short, where) : wordFit(short, where)) : 0);
    if (joined && best < 2) best = Math.max(best, joinedFit(q, where), short ? start(joinedFit(short, where)) : 0);
    return best || (typos ? typoFit(q, where, typos) : 0);
  };
  // the inside of a word counts in a name ("stütz" in "Liegestütz"); in a list of words about it, it is chance
  const most = (i, texts, worth, whole) => {
    let best = 0;
    for (const x of texts) {
      if (joined && x === typed[i]) return whole;
      const f = fit(i, x);
      if (f > best && !(joined && f === 1)) best = f;
    }
    return best * worth;
  };
  if (joined) {   // word for word another name, or what it is about: those whose own name holds it too come first
    const is = (x) => x === query || (phrase && together(x) === one);
    const called = also.some(is) ? 800 : about.some(is) ? 500 : 0;
    if (called) return called + (typed.reduce((sum, _, i) => sum + fit(i, name), 0) / typed.length) * 40;
  } else if (also.includes(query)) return 800;
  let score = 0;
  for (let i = 0; i < typed.length; i += 1) {
    const best = Math.max(fit(i, name) * NAME, most(i, also, ALIAS, WHOLE_ALIAS), most(i, about, WORDS, WHOLE_WORD))
      || (help && ` ${text.help ?? ''}`.includes(` ${typed[i]}`) ? HELP : 0);
    if (!best) return 0;
    score += best;
  }
  const same = (w) => forms(w).some((x) => forms(typed[0]).includes(x));
  const at = name.split(' ').findIndex(same);
  // a whole word: what the thing is, then its first word, then another ("egg" in "Boiled egg" before "eggplant")
  if (main && same(main)) score += at === 0 ? 80 : 170;
  else if (at >= 0) score += at === 0 ? 60 : 110;
  score /= typed.length;
  // the words in the order they were typed ("rest ti" → "Rest time")
  if (joined && typed.length > 1) score += name.startsWith(query) ? 40 : also.some((x) => x.startsWith(query)) ? 30 : 0;
  return score;
}

/** Words that say nothing about what is looked for ("how do I turn off the sounds"): left out once they stand in the way. */
const FILLERS = new Set(('a an the of to in on off my me i for with and or how do does can is are it at this that what where turn '
  + 'switch change set find show open want need '
  + 'le la les l un une des de du d et ou au aux en dans sur pour avec mon ma mes je comment est c qu que quel quelle mettre '
  + 'changer activer desactiver regler modifier trouver afficher voir couper '
  + 'der die das den dem ein eine einen einem und oder im am an auf aus zu zum zur mit fur mein meine meinen ich wie kann ist wo '
  + 'was andern einstellen einschalten ausschalten abschalten finden zeigen offnen').split(' '));

/** A number, with its unit behind it: "30 min", "60 seconds", "12 fois", "10 Wiederholungen". */
const UNITS = 'km|mi|m|min|sec|s|h|kg|g|lbs?|ml|cl|l|w|x|fois|mal|reps?|repetitions?|wiederholung(?:en)?|secondes?|seconds?|sekunden?|minutes?|minuten?'
  + '|hours?|heures?|stunden?|lit(?:re|er)s?|(?:kilo)?met(?:re|er)s?|kilos?|miles?|meilen?|watts?';
const NUMBERS = new RegExp(`(^| )\\d\\S*(?: (?:${UNITS}))?(?= |$)`, 'g');

/** What fits without them comes after what has every word ("my exercises": the rider's own before all of them). */
const WITHOUT_SMALL = 0.75;

/** A folded query without its small words; all of them small: as it is. @param {string} query */
export function withoutFillers(query) {
  const rest = query.split(' ').filter((w) => !FILLERS.has(w));
  return rest.length ? rest.join(' ') : query;
}

/**
 * What a typed text finds, best first; of equals, the order they came in. The small words of a question may be missing;
 * where nothing fits, the other languages are asked, then one wrong letter is forgiven; what only its explanation speaks
 * of comes last. Where nothing has all the words, what fits without the numbers ("run 5 km": running), else what has the
 * most of them ("delete my account": the account's page).
 * @template T
 * @param {string} query as typed @param {readonly T[]} items
 * @param {{ textOf?: (item: T) => SearchText, boostOf?: (item: T) => number, limit?: number }} [opts] textOf: folded texts
 *   (the item's own `text`); boostOf: lifts a thing that is found by one of its names; below 0 it always counts
 * @returns {{ item: T, score: number }[]}
 */
export function search(query, items, { textOf = (x) => x.text, boostOf = (x) => x.boost ?? 0, limit = Infinity } = {}) {
  const all = fold(query);
  if (!all) return [];
  const short = withoutFillers(all);
  const found = new Map();   // the item's place → its score
  const find = (q, how, worth = 1) => items.forEach((item, i) => {
    const score = fitScore(q, textOf(item), how) * worth;
    if (score > (found.get(i) ?? 0)) found.set(i, score);
  });
  find(all, { joined: true });
  if (short !== all) find(short, { joined: true }, WITHOUT_SMALL);
  if (!found.size) find(short, { joined: true, far: true });
  if (![...found.keys()].some((i) => asTyped(short, textOf(items[i])))) find(short, { joined: true, typos: new Map() });
  const told = items.map((item, i) => ({ i, score: found.has(i) ? 0 : fitScore(short, textOf(item), { joined: true, help: true }) }))
    .filter((x) => x.score > 0);
  if (!found.size && !told.length) {
    const plain = short.replace(NUMBERS, '').trim();
    if (plain && plain !== short) return search(plain, items, { textOf, boostOf, limit });
    const words = [...new Set(short.split(' '))].filter((w) => w.length >= PART_MIN);
    const best = words.length > 1 ? mostWords(words, items, textOf) : [];
    for (const [i, score] of best) found.set(i, score);
  }
  const order = (hits) => hits.sort((a, b) => b.score - a.score || a.i - b.i).map(({ i, score }) => ({ item: items[i], score }));
  const lift = (score, boost) => score + (boost > 0 && score < LIFT_FROM ? 0 : boost);
  const hits = order([...found].map(([i, score]) => ({ i, score: lift(score, boostOf(items[i])) })));
  return [...hits, ...order(told)].slice(0, limit);
}

/**
 * Whether every typed word begins a word of the thing as it was typed, or is several of its words written together. Where
 * it fits nothing but by a missing ending, the inside of a longer word or a piece of the next one, a letter may be wrong
 * all the same: "trin" is in "hamstring", and Train was meant.
 * @param {string} query folded @param {SearchText} text
 */
function asTyped(query, text) {
  const texts = [text.name, ...asList(text.alias), ...asList(text.words), ...asList(text.far)].map((x) => x.split(' '));
  const run = (q, words, i) => {
    let one = words[i];
    if (one.startsWith(q)) return true;
    for (let j = i + 1; one.length < q.length && j < words.length; j += 1) one += words[j];
    return one === q;
  };
  return query.split(' ').every((q) => texts.some((words) => words.some((_, i) => run(q, words, i))));
}

/** A word that counts where only some of them fit. */
const PART_MIN = 3;

/** The things that have the most of these words, each as typed, else in another language, else with a wrong letter.
 * @returns {[number, number][]} the item's place and its score */
function mostWords(words, items, textOf) {
  const got = new Map();   // the item's place → how many of the words, and their scores
  for (const word of words) {
    for (const how of [{ joined: true }, { joined: true, far: true }, { joined: true, typos: new Map() }]) {
      const hits = items.map((item, i) => [i, fitScore(word, textOf(item), how)]).filter(([, score]) => score > 0);
      for (const [i, score] of hits) got.set(i, { n: (got.get(i)?.n ?? 0) + 1, sum: (got.get(i)?.sum ?? 0) + score });
      if (hits.length) break;
    }
  }
  const most = Math.max(0, ...[...got.values()].map((x) => x.n));
  return [...got].filter(([, x]) => x.n === most).map(([i, x]) => [i, x.sum / words.length]);
}

// Dev-only pseudo-locale "qps" (2.0, ARCHITECTURE §10 D40, PLAN §6.1). js/ui/strings.js loads this file only for
// `?lang=qps` on a dev host (localhost, 127.0.0.1, [::1], *.localhost, *.test); it is never precached and never linked
// from the app. Every displayed template is stretched — up to 10 characters doubled, up to 20 by 60 %, longer ones by
// 35 %, as German one- and two-word labels grow — its letters accented and the whole wrapped in ⟦ ⟧ ([ ] are the
// engine's optional parts), so a headless run shows clipped labels at German lengths and any text built outside t()
// stays plain. The engine's syntax ({placeholders}, [ ], **) and unit words (km, W, bpm …) are left as they are.
// Pure: tests/i18n-keys.test.mjs runs it in Node.

/** The stretch rule and the marks (PLAN §6.1). */
export const PSEUDO_RULES = Object.freeze({
  short: 10, medium: 20,                     // literal characters
  growShort: 2, growMedium: 1.6, growLong: 1.35,
  open: '⟦', close: '⟧', filler: 'ẋ',
});

const ACCENTS = Object.freeze({
  a: 'á', b: 'ƀ', c: 'ç', d: 'ď', e: 'é', f: 'ƒ', g: 'ĝ', h: 'ĥ', i: 'í', j: 'ĵ', k: 'ķ', l: 'ľ', m: 'ḿ',
  n: 'ñ', o: 'ó', p: 'ṕ', q: 'ʠ', r: 'ŕ', s: 'š', t: 'ť', u: 'ú', v: 'ṽ', w: 'ŵ', x: 'ẋ', y: 'ý', z: 'ž',
  A: 'Á', B: 'Ɓ', C: 'Ç', D: 'Ď', E: 'É', F: 'Ƒ', G: 'Ĝ', H: 'Ĥ', I: 'Í', J: 'Ĵ', K: 'Ķ', L: 'Ľ', M: 'Ḿ',
  N: 'Ñ', O: 'Ó', P: 'Ṕ', Q: 'Ǫ', R: 'Ŕ', S: 'Š', T: 'Ť', U: 'Ú', V: 'Ṽ', W: 'Ŵ', X: 'Ẋ', Y: 'Ý', Z: 'Ž',
});

/** The template engine's own syntax (js/ui/strings.js TOKEN_RE): kept byte for byte. */
const SYNTAX = /\{[A-Za-z0-9_]+\}|\*\*|\[|\]/g;
/** Unit and symbol words the formatters and the imperial swap rely on: never accented. */
const UNIT_WORD = /^(?:km\/h|km|mi|mph|kg|lb|W\/kg|W|kJ|kcal|rpm|bpm|min|h|s|TSS|NP|FTP|eFTP|IF|VI|EF|HR|PR|Z[1-7])$/;
const WORD = /[A-Za-z]+(?:\/[A-Za-z]+)?/g;

const accentWord = (w) => (UNIT_WORD.test(w) ? w : Array.from(w, (c) => ACCENTS[c] ?? c).join(''));

/**
 * How many characters a text of `length` literal characters grows to (PLAN §6.1).
 * @param {number} length
 * @returns {number}
 */
export function pseudoLength(length) {
  const r = PSEUDO_RULES;
  const n = Math.max(0, Math.floor(Number(length) || 0));
  const grow = n <= r.short ? r.growShort : n <= r.medium ? r.growMedium : r.growLong;
  return Math.round(n * grow);
}

/**
 * The pseudo-locale form of one template: literal text accented and stretched, syntax untouched, ⟦ … ⟧ around it.
 * An empty template stays empty (an intentionally silent string such as `cue.pause`).
 * @param {string} template
 * @param {string} [_key] the string's key (unused: every key is treated alike)
 * @returns {string}
 */
export function pseudo(template, _key = '') {
  if (typeof template !== 'string' || template === '') return template;
  let out = '';
  let literal = 0;
  let last = 0;
  const text = (s) => {
    literal += Array.from(s).length;
    out += s.replace(WORD, accentWord);
  };
  for (const m of template.matchAll(SYNTAX)) {
    if (m.index > last) text(template.slice(last, m.index));
    out += m[0];
    last = m.index + m[0].length;
  }
  if (last < template.length) text(template.slice(last));
  const extra = Math.max(0, pseudoLength(literal) - literal);
  return `${PSEUDO_RULES.open}${out}${PSEUDO_RULES.filler.repeat(extra)}${PSEUDO_RULES.close}`;
}

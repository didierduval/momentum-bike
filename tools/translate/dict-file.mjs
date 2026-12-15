// The dictionary files as text (the translation page, tools/translate/): js/i18n/en.js, de.js and fr.js hold one
// `'key': 'text',` line per string, grouped under `//` comments. This module finds each entry's line and the exact
// span of its quoted text, and writes new texts back into those spans only, so every comment, blank line, trailing
// remark, quote style and LF line ending stays as it was. Pure and dependency-free: the page (browser) and the Node
// scripts (apply.mjs, serve.mjs, build-context.mjs) share it.

const ENTRY_RE = /^(\s*)'([^'\\]+)':(\s*)/;

/**
 * Decode one JavaScript string literal body (without its quotes).
 * @param {string} body
 * @returns {string}
 */
export function decodeBody(body) {
  return body.replace(/\\(u\{[0-9A-Fa-f]+\}|u[0-9A-Fa-f]{4}|x[0-9A-Fa-f]{2}|[\s\S])/g, (_, e) => {
    if (e[0] === 'u' && e[1] === '{') return String.fromCodePoint(parseInt(e.slice(2, -1), 16));
    if (e[0] === 'u' && e.length === 5) return String.fromCharCode(parseInt(e.slice(1), 16));
    if (e[0] === 'x' && e.length === 3) return String.fromCharCode(parseInt(e.slice(1), 16));
    return { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', v: '\v', 0: '\0' }[e] ?? e;
  });
}

/** Length of the quoted literal that starts at s[i] (a quote), or -1. */
function literalEnd(s, i) {
  const q = s[i];
  for (let j = i + 1; j < s.length; j++) {
    if (s[j] === '\\') { j++; continue; }
    if (s[j] === q) return j + 1;
  }
  return -1;
}

/**
 * Every entry of a dictionary file: key, 1-based line, the literal's span within the line, its text, and the comment
 * block (section heading) it sits under.
 * @param {string} src the file's text
 * @returns {{ entries: { key: string, line: number, from: number, to: number, quote: string, value: string,
 *   section: string, note: string }[], problems: string[] }}
 */
export function scanDictionary(src) {
  const lines = String(src).split('\n');
  const entries = [];
  const problems = [];
  let section = '';
  let pendingComments = [];
  lines.forEach((text, i) => {
    const trimmed = text.trim();
    if (trimmed.startsWith('//')) {
      pendingComments.push(trimmed.replace(/^\/\/\s?/, ''));
      return;
    }
    if (!trimmed) { pendingComments = pendingComments.length ? pendingComments : []; return; }
    const m = text.match(ENTRY_RE);
    if (!m) { pendingComments = []; return; }
    if (pendingComments.length) {
      section = pendingComments.join(' ').replace(/\s+/g, ' ').trim();
      pendingComments = [];
    }
    const from = m[0].length;
    const quote = text[from];
    const end = quote === "'" || quote === '"' ? literalEnd(text, from) : -1;
    if (end < 0) { problems.push(`line ${i + 1}: ${m[2]} has no one-line quoted text`); return; }
    const rest = text.slice(end);
    if (!/^,?\s*(\/\/.*)?$/.test(rest)) { problems.push(`line ${i + 1}: ${m[2]} is not a plain 'key': 'text', line`); return; }
    const note = (rest.match(/\/\/\s?(.*)$/) ?? [])[1] ?? '';
    entries.push({ key: m[2], line: i + 1, from, to: end, quote, value: decodeBody(text.slice(from + 1, end - 1)), section, note });
  });
  return { entries, problems };
}

/** Characters that never go into a file as themselves: invisible or easily lost ones. */
const ALWAYS_ESCAPE = /[\u0000-\u001F\u007F-\u009F\u00AD\u200B-\u200F\u2028\u2029\u2060-\u2064\uFEFF]/;

/**
 * A JavaScript literal for a text: the given quote style, and the characters the old literal wrote as \uXXXX written
 * that way again (French keeps "\u202F" where it had it); everything else as itself.
 * @param {string} value
 * @param {{ quote?: string, like?: string }} [opts] like: the old literal body, whose escapes are kept
 */
export function encodeLiteral(value, { quote = "'", like = '' } = {}) {
  const kept = new Set();
  for (const m of String(like).matchAll(/\\u([0-9A-Fa-f]{4})/g)) kept.add(String.fromCharCode(parseInt(m[1], 16)));
  let out = '';
  for (const ch of String(value)) {
    if (ch === '\\') out += '\\\\';
    else if (ch === quote) out += `\\${quote}`;
    else if (ch === '\n') out += '\\n';
    else if (kept.has(ch) || ALWAYS_ESCAPE.test(ch)) out += `\\u${ch.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`;
    else out += ch;
  }
  return quote + out + quote;
}

/**
 * The file with new texts for some keys. Only the quoted text of those lines changes; a key the file lacks is
 * reported, never added (the order of keys is en.js's, and the tests hold every file to it).
 * @param {string} src
 * @param {Record<string, string>} changes key → new text
 * @returns {{ text: string, changed: string[], missing: string[], same: string[] }}
 */
export function applyChanges(src, changes) {
  const lines = String(src).split('\n');
  const { entries } = scanDictionary(src);
  const byKey = new Map(entries.map((e) => [e.key, e]));
  const changed = [];
  const missing = [];
  const same = [];
  for (const [key, value] of Object.entries(changes ?? {})) {
    if (typeof value !== 'string') continue;
    const e = byKey.get(key);
    if (!e) { missing.push(key); continue; }
    if (e.value === value) { same.push(key); continue; }
    const text = lines[e.line - 1];
    const body = text.slice(e.from + 1, e.to - 1);
    lines[e.line - 1] = text.slice(0, e.from) + encodeLiteral(value, { quote: e.quote, like: body }) + text.slice(e.to);
    changed.push(key);
  }
  return { text: lines.join('\n'), changed, missing, same };
}

/** {placeholders} of a text, sorted, as one string ("min,n"). */
export const placeholders = (s) => [...String(s).matchAll(/\{([A-Za-z0-9_]+)\}/g)].map((m) => m[1]).sort().join(',');

/** Counts of [ ] and ** in a text, as one string. */
export const marks = (s) => {
  const c = (re) => (String(s).match(re) ?? []).length;
  return `${c(/\[/g)}/${c(/\]/g)}/${c(/\*\*/g)}`;
};

/** What is wrong with a German or French text next to its English one ('' when nothing); a `.one` may add {n}. */
export function textProblem(key, text, en) {
  const extraN = key.endsWith('.one') && placeholders(text) === placeholders(`${en}{n}`);
  if (placeholders(text) !== placeholders(en) && !extraN) {
    const have = new Set(placeholders(text).split(',').filter(Boolean));
    const need = new Set(placeholders(en).split(',').filter(Boolean));
    const lost = [...need].filter((x) => !have.has(x)).map((x) => `{${x}}`);
    const added = [...have].filter((x) => !need.has(x)).map((x) => `{${x}}`);
    return [lost.length ? `${lost.join(' ')} missing` : '', added.length ? `${added.join(' ')} is not in the English` : '']
      .filter(Boolean).join(', ') || 'a {placeholder} appears a different number of times than in the English';
  }
  if (marks(text) !== marks(en)) return 'the [ ] or ** marks differ from the English';
  return '';
}

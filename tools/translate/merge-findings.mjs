// Turns the findings of a language check into tools/translate/suggestions.json, the suggestions the translation page
// shows next to each text. A finding is one JSON line: { key, lang, now, new, why, kind, level, by? } (now: the text
// the check saw; new: the suggested text). Each is checked against the dictionaries: the key exists, the suggestion
// keeps the English {placeholders}, [ ] and ** (else it is left out and listed), French and German typography is set
// right, and a text that changed since the check is marked "stale". The same suggestion twice is kept once.
//   node tools/translate/merge-findings.mjs <folder of *.jsonl> [--questions <file.json>]

import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { marks, placeholders } from './dict-file.mjs';
import { ROOT, readDictionary, textProblem } from './save.mjs';
import { fixTypography } from './typography.mjs';

const args = process.argv.slice(2);
const dir = args.find((a) => !a.startsWith('--'));
if (!dir) {
  console.error('Usage: node tools/translate/merge-findings.mjs <folder of *.jsonl> [--questions <file.json>]');
  process.exit(2);
}
const qi = args.indexOf('--questions');
const questions = qi >= 0 ? JSON.parse(readFileSync(args[qi + 1], 'utf8')) : [];

const dict = { en: readDictionary(ROOT, 'en'), de: readDictionary(ROOT, 'de'), fr: readDictionary(ROOT, 'fr') };
const KINDS = new Set(['literal', 'word', 'term', 'register', 'english', 'grammar', 'typo', 'punctuation', 'length',
  'unclear', 'placeholder', 'style']);
const LEVELS = ['must', 'should', 'could'];
const items = [];
const left = [];
const seen = new Map();

for (const name of readdirSync(dir).filter((f) => f.endsWith('.jsonl')).sort()) {
  readFileSync(join(dir, name), 'utf8').split('\n').forEach((line, i) => {
    if (!line.trim()) return;
    let f;
    try { f = JSON.parse(line); } catch { left.push(`${name}:${i + 1}: not JSON`); return; }
    const lang = f.lang;
    if (!dict[lang]?.has(f.key)) { left.push(`${name}:${i + 1}: ${lang} ${f.key}: no such key`); return; }
    if (typeof f.new !== 'string' || !f.new.trim()) { left.push(`${name}:${i + 1}: ${f.key}: no suggestion`); return; }
    const next = lang === 'en' ? f.new.trim() : fixTypography(lang, f.new.trim());
    const file = dict[lang].get(f.key);
    if (next === file) return;   // the file already says it
    if (lang === 'en') {
      if (placeholders(next) !== placeholders(file) || marks(next) !== marks(file)) {
        left.push(`${name}:${i + 1}: en ${f.key}: changes the placeholders or marks: ${next}`);
        return;
      }
    } else {
      const problem = textProblem(f.key, next, dict.en.get(f.key));
      if (problem) { left.push(`${name}:${i + 1}: ${lang} ${f.key}: ${problem}: ${next}`); return; }
    }
    const id = `${lang}:${f.key}`;
    const twin = items.find((x) => x.id.startsWith(`${id}#`) && x.new === next);
    if (twin) return;
    const n = (seen.get(id) ?? 0) + 1;
    seen.set(id, n);
    items.push({
      id: `${id}#${n}`,
      key: f.key,
      lang,
      now: typeof f.now === 'string' ? f.now : file,
      new: next,
      why: String(f.why ?? '').trim(),
      kind: KINDS.has(f.kind) ? f.kind : 'style',
      level: LEVELS.includes(f.level) ? f.level : 'should',
      by: f.by === 'rider' ? 'rider' : 'check',
      ...(typeof f.now === 'string' && f.now !== file ? { stale: true } : {}),
    });
  });
}

const order = new Map([...dict.en.keys()].map((k, i) => [k, i]));
items.sort((a, b) => order.get(a.key) - order.get(b.key) || a.lang.localeCompare(b.lang) || a.id.localeCompare(b.id));
const count = (lang, level) => items.filter((x) => x.lang === lang && (!level || x.level === level)).length;
const counts = Object.fromEntries(['de', 'fr', 'en'].map((l) => [l, Object.fromEntries([['all', count(l)], ...LEVELS.map((v) => [v, count(l, v)])])]));
writeFileSync(join(ROOT, 'tools/translate/suggestions.json'),
  `${JSON.stringify({ made: new Date().toISOString().slice(0, 10), counts, questions, items }, null, 0).replace(/\},\{"id"/g, '},\n{"id"')}\n`);
console.log(`suggestions.json: ${items.length} suggestions`, JSON.stringify(counts));
if (left.length) console.log(`Left out (${left.length}):\n  ${left.join('\n  ')}`);

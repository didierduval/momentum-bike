// Saving the translation page's changes into js/i18n/en.js, de.js and fr.js (tools/translate/). A change set is what
// the page downloads or posts: { kind: 'momentum-texts', v: 1, changes: [{ lang, key, from, to }] }. Each change is
// checked before it is written: the key exists, the file still has the text the change started `from` (else it is a
// conflict and stays out, unless forced), and a German or French text keeps the English {placeholders}, [ ] and **.
// French and German typography is set right on the way (the tests hold the files to it). An English change also
// updates docs/UX_SPEC.md where the spec quotes the old text word for word (the copy-deck tests compare the two).
// Only the quoted text of the changed lines is rewritten: comments, order, quotes and LF line endings stay.

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyChanges, scanDictionary, textProblem } from './dict-file.mjs';
export { textProblem };
import { fixTypography } from './typography.mjs';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const LANGS = ['en', 'de', 'fr'];
const dictPath = (root, lang) => join(root, 'js', 'i18n', `${lang}.js`);

/** The texts of one dictionary file, key → text. */
export function readDictionary(root, lang) {
  return new Map(scanDictionary(readFileSync(dictPath(root, lang), 'utf8')).entries.map((e) => [e.key, e.value]));
}

/**
 * Apply a change set to the dictionary files (and the spec). Nothing is written when `dryRun`.
 * @param {{ changes?: { lang: string, key: string, from?: string, to: string }[] }} set
 * @param {{ root?: string, force?: boolean, dryRun?: boolean }} [opts]
 */
export function saveChanges(set, { root = ROOT, force = false, dryRun = false } = {}) {
  const report = { saved: [], same: [], conflicts: [], refused: [], spec: [], files: [] };
  const changes = Array.isArray(set?.changes) ? set.changes : [];
  const current = Object.fromEntries(LANGS.map((l) => [l, readDictionary(root, l)]));
  const wanted = { en: {}, de: {}, fr: {} };
  for (const c of changes) {
    if (!LANGS.includes(c?.lang) || typeof c.key !== 'string' || typeof c.to !== 'string') continue;
    const now = current[c.lang].get(c.key);
    if (now === undefined) { report.refused.push({ ...c, why: 'no such key' }); continue; }
    const to = c.lang === 'en' ? c.to : fixTypography(c.lang, c.to);
    if (now === to) { report.same.push(c); continue; }
    if (typeof c.from === 'string' && c.from !== now && !force) {
      report.conflicts.push({ ...c, now, why: 'the file changed since this text was edited' });
      continue;
    }
    wanted[c.lang][c.key] = to;
  }
  // English first: German and French are checked against the English they will stand next to.
  const en = new Map(current.en);
  for (const [k, v] of Object.entries(wanted.en)) en.set(k, v);
  for (const lang of ['de', 'fr']) {
    for (const [k, v] of Object.entries(wanted[lang])) {
      const problem = textProblem(k, v, en.get(k));
      if (problem) { report.refused.push({ lang, key: k, to: v, why: problem }); delete wanted[lang][k]; }
    }
  }
  for (const [k, v] of Object.entries(wanted.en)) {
    for (const lang of ['de', 'fr']) {
      const other = wanted[lang][k] ?? current[lang].get(k);
      const problem = textProblem(k, other, v);
      if (problem) report.spec.push({ key: k, note: `${lang.toUpperCase()} must follow the new English: ${problem}` });
    }
  }
  for (const lang of LANGS) {
    const keys = Object.keys(wanted[lang]);
    if (!keys.length) continue;
    const path = dictPath(root, lang);
    const src = readFileSync(path, 'utf8');
    const { text, changed } = applyChanges(src, wanted[lang]);
    for (const key of changed) report.saved.push({ lang, key, from: current[lang].get(key), to: wanted[lang][key] });
    if (!dryRun) writeFileSync(path, text);
    report.files.push(`js/i18n/${lang}.js`);
  }
  const enChanges = Object.entries(wanted.en);
  if (enChanges.length) {
    const specPath = join(root, 'docs', 'UX_SPEC.md');
    let spec = readFileSync(specPath, 'utf8');
    const strip = (s) => s.replace(/\[|\]|\*\*/g, '');
    for (const [key, to] of enChanges) {
      const from = current.en.get(key);
      let n = 0;
      for (const [a, b] of [[from, to], [strip(from), strip(to)]]) {
        if (n || a.length < 8 || a === b || !spec.includes(a)) continue;
        n = spec.split(a).length - 1;
        spec = spec.split(a).join(b);
      }
      report.spec.push({ key, note: n ? `UX_SPEC.md: ${n} place${n > 1 ? 's' : ''} updated` : 'not quoted in UX_SPEC.md (or too short to change safely)' });
    }
    if (!dryRun) writeFileSync(specPath, spec);
    if (!report.files.includes('docs/UX_SPEC.md')) report.files.push('docs/UX_SPEC.md');
  }
  return report;
}

/** The report in a few lines of plain text. */
export function reportText(r) {
  const lines = [`Saved ${r.saved.length} text${r.saved.length === 1 ? '' : 's'}`
    + (r.same.length ? `, ${r.same.length} already so` : '') + (r.files.length ? ` (${r.files.join(', ')})` : '') + '.'];
  for (const c of r.conflicts) lines.push(`Not saved, changed meanwhile: ${c.lang} ${c.key} (the file now says "${c.now}")`);
  for (const c of r.refused) lines.push(`Not saved: ${c.lang} ${c.key}: ${c.why}`);
  for (const s of r.spec) lines.push(`${s.key}: ${s.note}`);
  return lines.join('\n');
}

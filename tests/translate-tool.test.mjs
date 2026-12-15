// The translation page (tools/translate/) and translate mode (dev/translate-mode.js), 4.16: a tool for the rider and a
// reviewer, not an app feature. These tests keep its promises: it reads every text of the three dictionaries, writes
// a change into exactly one line (layout, comments, escapes and LF kept), refuses what would break the app, fixes
// French and German typography, and stays out of the app unless the address asks for it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

import { applyChanges, encodeLiteral, scanDictionary, textProblem } from '../tools/translate/dict-file.mjs';
import { fixTypography } from '../tools/translate/typography.mjs';
import { ROOT, saveChanges } from '../tools/translate/save.mjs';
import { setOverlay, t, translateModeWanted } from '../js/ui/strings.js';
import { RELEASES } from '../js/ui/release-log.js';

const LANGS = ['en', 'de', 'fr'];
const src = (lang) => readFileSync(join(ROOT, 'js', 'i18n', `${lang}.js`), 'utf8');
const mod = async (lang) => (await import(`../js/i18n/${lang}.js`)).STRINGS;

test('the page reads every text of the three dictionaries, as the app sees them', async () => {
  for (const lang of LANGS) {
    const { entries, problems } = scanDictionary(src(lang));
    const strings = await mod(lang);
    assert.deepEqual(problems, [], `${lang}.js: lines the page cannot read`);
    assert.equal(entries.length, Object.keys(strings).length, `${lang}.js: every key`);
    for (const e of entries) assert.equal(e.value, strings[e.key], `${lang} ${e.key}`);
  }
});

test('a change rewrites one line only, and changing it back gives the same file', () => {
  for (const lang of LANGS) {
    const file = src(lang);
    const { entries } = scanDictionary(file);
    const picks = [entries[0], entries[Math.floor(entries.length / 2)], entries.at(-1),
      entries.find((e) => /\\u/.test(file.slice(e.from, e.to))) ?? entries[1]];
    for (const e of picks) {
      const changed = applyChanges(file, { [e.key]: `${e.value} X` });
      assert.deepEqual(changed.changed, [e.key]);
      const before = file.split('\n');
      const after = changed.text.split('\n');
      assert.equal(after.length, before.length, 'no line added or lost');
      assert.deepEqual(after.map((l, i) => (l === before[i] ? null : i)).filter((i) => i !== null), [e.line - 1],
        `${lang} ${e.key}: only its own line`);
      const back = applyChanges(changed.text, { [e.key]: e.value });
      assert.equal(back.text, file, `${lang} ${e.key}: same bytes after changing it back`);
    }
    const odd = applyChanges(file, { [entries[0].key]: 'a\'b "c" \\ d' });
    assert.equal(scanDictionary(odd.text).entries[0].value, 'a\'b "c" \\ d', 'quotes and backslashes survive');
    assert.ok(!odd.text.includes('\r'), 'LF stays');
  }
});

test('written texts keep their escapes, and invisible characters are always escaped', () => {
  assert.equal(encodeLiteral('it\u2019s', { like: "'it\\u2019s'" }), "'it\\u2019s'");
  assert.equal(encodeLiteral('soft\u00ADhyphen'), "'soft\\u00ADhyphen'");
  assert.equal(encodeLiteral("l'eau"), "'l\\'eau'");
  const { entries } = scanDictionary(`export const STRINGS = Object.freeze({\n  'a.b': 'x\\'y', // note\n});\n`);
  assert.deepEqual(entries.map((e) => [e.key, e.value, e.note]), [['a.b', "x'y", 'note']]);
});

test('French and German typography: the files are right, and common slips are fixed', () => {
  for (const lang of ['de', 'fr']) {
    for (const e of scanDictionary(src(lang)).entries) {
      assert.equal(fixTypography(lang, e.value), e.value, `${lang} ${e.key} would change`);
    }
  }
  assert.equal(fixTypography('fr', 'Prêt? Oui : 20 % "top" l\'eau'), 'Prêt\u202F? Oui\u00A0: 20\u00A0% \u00AB\u202Ftop\u202F\u00BB l\u2019eau');
  assert.equal(fixTypography('fr', 'Voir https://x.fr/a?b=1'), 'Voir https://x.fr/a?b=1');
  assert.equal(fixTypography('de', 'Tippe "Start"'), 'Tippe \u201EStart\u201C');
});

test('a lost placeholder or a broken [optional] part is caught before it reaches a file', () => {
  assert.equal(textProblem('unit.days', 'Tage', '{n} days'), '{n} missing');
  assert.equal(textProblem('k', '{n} {x}', '{n}'), '{x} is not in the English');
  assert.equal(textProblem('unit.days', '{n} Tage', '{n} days'), '');
  assert.equal(textProblem('x.one', '{n} jour', 'one day'), '', 'a .one text may add {n}');
  assert.ok(textProblem('x', 'a [b', 'a [b]'), 'brackets must match the English');
});

test('saving works on a copy: right lines, typography, conflicts and unknown keys refused, UX_SPEC kept in step', () => {
  const dir = mkdtempSync(join(tmpdir(), 'momentum-translate-'));
  try {
    mkdirSync(join(dir, 'docs'));
    cpSync(join(ROOT, 'js', 'i18n'), join(dir, 'js', 'i18n'), { recursive: true });
    cpSync(join(ROOT, 'docs', 'UX_SPEC.md'), join(dir, 'docs', 'UX_SPEC.md'));
    const fr = scanDictionary(readFileSync(join(dir, 'js', 'i18n', 'fr.js'), 'utf8')).entries;
    const en = scanDictionary(readFileSync(join(dir, 'js', 'i18n', 'en.js'), 'utf8')).entries;
    const frPlain = fr.find((e) => !/[{}[\]*]/.test(e.value) && e.value.length > 5);
    const enQuoted = en.find((e) => e.value.length >= 20 && !/[{}[\]*]/.test(e.value)
      && readFileSync(join(dir, 'docs', 'UX_SPEC.md'), 'utf8').includes(e.value));
    const r = saveChanges({ kind: 'momentum-texts', v: 1, changes: [
      { lang: 'fr', key: frPlain.key, from: frPlain.value, to: 'Prêt? On y va !' },
      { lang: 'en', key: enQuoted.key, from: enQuoted.value, to: `${enQuoted.value} Now.` },
      { lang: 'de', key: 'common.done', from: 'not what the file says', to: 'Fertig!' },
      { lang: 'de', key: 'no.such.key', to: 'x' },
    ] }, { root: dir });
    const frNow = scanDictionary(readFileSync(join(dir, 'js', 'i18n', 'fr.js'), 'utf8')).entries.find((e) => e.key === frPlain.key);
    assert.equal(frNow.value, 'Prêt\u202F? On y va\u202F!', 'saved with French typography');
    assert.ok(readFileSync(join(dir, 'docs', 'UX_SPEC.md'), 'utf8').includes(`${enQuoted.value} Now.`), 'UX_SPEC follows');
    const deNow = scanDictionary(readFileSync(join(dir, 'js', 'i18n', 'de.js'), 'utf8')).entries;
    assert.notEqual(deNow.find((e) => e.key === 'common.done').value, 'Fertig!', 'a conflict is refused');
    assert.ok(r.conflicts.some((c) => c.key === 'common.done'));
    assert.ok(r.refused.some((c) => c.key === 'no.such.key' && c.why === 'no such key'));
    for (const lang of LANGS) assert.ok(!readFileSync(join(dir, 'js', 'i18n', `${lang}.js`), 'utf8').includes('\r'), `${lang}.js stays LF`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('every suggestion names a real key and keeps its placeholders', async () => {
  const sug = JSON.parse(readFileSync(join(ROOT, 'tools', 'translate', 'suggestions.json'), 'utf8'));
  const en = await mod('en');
  assert.ok(sug.items.length > 0);
  for (const s of sug.items) {
    assert.ok(LANGS.includes(s.lang), s.id);
    assert.ok(Object.hasOwn(en, s.key), `${s.id}: no such key`);
    assert.ok(['must', 'should', 'could'].includes(s.level), s.id);
    assert.equal(textProblem(s.key, s.new, s.lang === 'en' ? en[s.key] : en[s.key]), '', `${s.id} would break a placeholder`);
  }
  const ctx = JSON.parse(readFileSync(join(ROOT, 'tools', 'translate', 'context.json'), 'utf8'));
  assert.ok(Array.isArray(ctx.files) && ctx.files.length > 50 && ctx.uses && typeof ctx.uses === 'object');
});

test('translate mode only with ?translate=1, remembered in the tab until ?translate=0', () => {
  const memory = new Map();
  const store = { getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, v), removeItem: (k) => memory.delete(k) };
  assert.equal(translateModeWanted({ search: '' }, store), false);
  assert.equal(translateModeWanted({ search: '?demo=1' }, store), false);
  assert.equal(translateModeWanted({ search: '?translate=1' }, store), true);
  assert.equal(translateModeWanted({ search: '' }, store), true, 'remembered');
  assert.equal(translateModeWanted({ search: '?translate=0' }, store), false);
  assert.equal(translateModeWanted({ search: '' }, store), false, 'and forgotten');
  assert.equal(translateModeWanted(undefined, undefined), false, 'no page, no mode');
});

test('texts laid over the dictionary show at once, and go away with the overlay', () => {
  const before = t('app.tagline');
  const over = { 'app.tagline': 'Changed by the reviewer' };
  setOverlay(over);
  try {
    assert.equal(t('app.tagline'), 'Changed by the reviewer');
    over['app.tagline'] = 'Changed again';
    assert.equal(t('app.tagline'), 'Changed again', 'read live');
  } finally {
    setOverlay(null);
  }
  assert.equal(t('app.tagline'), before);
});

test('the tool stays out of the app: no menu links to it, nothing of it in the offline copy', () => {
  const sw = readFileSync(join(ROOT, 'sw.js'), 'utf8');
  assert.ok(!/translate-mode|tools\/translate/.test(sw), 'sw.js does not cache the tool');
  const strings = readFileSync(join(ROOT, 'js', 'ui', 'strings.js'), 'utf8');
  assert.match(strings, /if \(translateModeWanted\(\)\) \{\s*try \{\s*await \(await import\('\.\.\/\.\.\/dev\/translate-mode\.js'\)\)/,
    'loaded only behind the flag');
  const out = execFileSync('git', ['grep', '-l', '-e', 'tools/translate', '-e', 'translate-mode', '--', 'js', 'index.html', 'css'],
    { cwd: ROOT, encoding: 'utf8' }).trim().split('\n').filter(Boolean);
  assert.deepEqual(out, ['js/ui/strings.js'], 'only strings.js knows of it');
});

test('the one-file copy for a reviewer holds the page, the texts and the suggestions', () => {
  const dir = mkdtempSync(join(tmpdir(), 'momentum-bundle-'));
  try {
    const file = join(dir, 'review.html');
    execFileSync(process.execPath, [join(ROOT, 'tools', 'translate', 'bundle.mjs'), '--view', 'en,de', file], { encoding: 'utf8' });
    const html = readFileSync(file, 'utf8');
    assert.match(html, /globalThis\.TRANSLATE_DATA = \{"view":"en,de","files":/);
    assert.match(html, /<script type="importmap">\{"imports":\{"\.\/dict-file\.mjs":"data:text\/javascript;base64,/);
    assert.ok(!html.includes('src="page.js"') && !html.includes('href="page.css"'), 'nothing left to fetch');
    const scripts = html.split('<script').length - 1;
    assert.equal(html.split('</script>').length - 1, scripts, 'no script ends early');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('4.16.0, the newest release: its three lines in the three languages and UX_SPEC, the numbers; the Android app 1.8.0', async () => {
  assert.deepEqual(RELEASES[0], { v: '4.16.0', day: '2026-12-15', lines: 3 });
  assert.equal(RELEASES[1].v, '4.15.0');
  const [EN, FR, DE] = await Promise.all(['en', 'fr', 'de'].map(mod));
  for (const D of [EN, FR, DE]) {
    for (const n of [1, 2, 3]) assert.ok(D[`rel.r4160.${n}`], `line ${n}`);
    assert.equal(D['rel.r4160.4'], undefined, 'three lines');
  }
  const ux = readFileSync(join(ROOT, 'docs', 'UX_SPEC.md'), 'utf8');
  for (const k of ['rel.r4160.1', 'rel.r4160.2', 'rel.r4160.3']) {
    assert.ok(ux.includes(`| \`${k}\` | ${EN[k]} | ${FR[k]} | ${DE[k]} |`), `UX §9.81 ${k}`);
  }
  assert.match(readFileSync(join(ROOT, 'js', 'app.js'), 'utf8'), /APP_VERSION = '4\.16\.0'/);
  assert.match(readFileSync(join(ROOT, 'sw.js'), 'utf8'), /const VERSION = '4\.16\.0'/);
  assert.match(readFileSync(join(ROOT, 'android', 'app', 'build.gradle.kts'), 'utf8'), /versionCode = 10\n\s+versionName = "1\.8\.0"/);
});

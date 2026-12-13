// French and German (2.2, UX_SPEC §7.41, ARCHITECTURE §10 D41): js/i18n/fr.js and de.js hold every key of en.js, in
// its order, with the same {placeholders}, [optional parts] and **bold** (a French `.one` may add {n}, since French
// counts 0 as singular); the typography rules of each language; CLDR plurals; the language choice; the English
// fallback when a dictionary does not load. Run: npm test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';
import { STRINGS, isOneIn, loadDictionary, pickStrings, t } from '../js/ui/strings.js';
import { LANG, DATE_LOCALE, UI_LOCALE } from '../js/core/format.js';
import { LANGS, LANG_KEY, LOCALE_TAG, bootLang, phoneLang, resolveLang } from '../js/i18n/locale.js';
import { OPTIONS, mergeSettings, patchSettings } from '../js/core/settings.js';

const DICTS = { fr: FR, de: DE };
const ph = (s) => [...s.matchAll(/\{([A-Za-z0-9_]+)\}/g)].map((m) => m[1]).sort().join(',');
const count = (s, re) => (s.match(re) ?? []).length;

for (const [lang, D] of Object.entries(DICTS)) {
  test(`${lang}.js: every key of en.js in its order, no other key, every value a string`, () => {
    assert.deepEqual(Object.keys(D), Object.keys(EN));
    for (const [k, v] of Object.entries(D)) assert.equal(typeof v, 'string', k);
  });

  test(`${lang}.js: the same placeholders, [optional parts] and **bold** as English`, () => {
    const bad = [];
    for (const [k, en] of Object.entries(EN)) {
      const v = D[k];
      const extraN = lang === 'fr' && k.endsWith('.one') && ph(v) === ph(`${en}{n}`);
      if ((ph(v) !== ph(en) && !extraN) || count(v, /\[/g) !== count(en, /\[/g) || count(v, /\]/g) !== count(en, /\]/g)
        || count(v, /\*\*/g) !== count(en, /\*\*/g)) bad.push(`${k}: ${v}`);
    }
    assert.deepEqual(bad, []);
  });

  test(`${lang}.js is data only: no import, no Intl, one export`, () => {
    const src = readFileSync(new URL(`../js/i18n/${lang}.js`, import.meta.url), 'utf8');
    const code = src.split('\n').filter((l) => !/^\s*\/\//.test(l))
      .map((l) => l.replace(/'(?:\\.|[^'\\])*'/g, "''")).join('\n');
    assert.doesNotMatch(code, /^\s*import\b/m);
    assert.doesNotMatch(code, /\bIntl\b|\bdocument\b|\bwindow\b|\bnavigator\b/);
    assert.equal(code.match(/^export /gm).length, 1);
    assert.ok(Object.isFrozen(D));
    assert.doesNotMatch(src, /\r/, 'LF line endings');
  });

  test(`${lang}.js: the language names stay in their own language, the app name stays Momentum`, () => {
    assert.equal(D['set.lang.en'], 'English');
    assert.equal(D['set.lang.fr'], 'Français');
    assert.equal(D['set.lang.de'], 'Deutsch');
    assert.equal(D['app.name'], 'Momentum');
  });
}

test('fr.js typography: U+202F before ; ! ? and inside « », U+00A0 before : and %, no plain space there', () => {
  const bad = [];
  for (const [k, v] of Object.entries(FR)) {
    const s = v.replace(/https?:\/\/\S+/g, '');
    if (/ [;!?:%]/.test(s)) bad.push(`${k}: plain space before punctuation`);
    if (/[^\s\u202F({\]][;!?](?=\s|$)/.test(s)) bad.push(`${k}: ; ! ? without U+202F`);
    if (/\u00A0[;!?]|\u202F[:%]/.test(s)) bad.push(`${k}: wrong space kind`);
    if (/«(?!\u202F)|(?<!\u202F)»/.test(s)) bad.push(`${k}: « » without U+202F`);
    if (/[“”"]/.test(s)) bad.push(`${k}: English quotes`);
  }
  assert.deepEqual(bad, []);
  assert.equal(FR['goalSheet.howLong'], 'Combien de temps\u202F?');
});

test('de.js style: „…“ quotes, du, "Weiter" for Skip rest, never "Pause beenden" or "Fitnessband"', () => {
  const bad = [];
  for (const [k, v] of Object.entries(DE)) {
    if (/[«»"”‘]/.test(v)) bad.push(`${k}: quotes`);
    if (count(v, /„/g) !== count(v, /“/g)) bad.push(`${k}: unpaired „“`);
    if (/Pause beenden|Fitnessband|\bSie (?:können|haben|müssen)\b/.test(v)) bad.push(`${k}: wording`);
  }
  assert.deepEqual(bad, []);
  assert.equal(DE['sp.ctl.skipRest'], 'Weiter');
  assert.equal(DE['sp.ctl.pause'], 'Pausieren');
  assert.equal(DE['sp.safety'], 'Fang leicht an. Hör auf, wenn etwas wehtut.');
  assert.equal(FR['sp.safety'], 'Commence en douceur. Arrête si ça fait mal.');
  assert.equal(FR['sp.ctl.skipRest'], 'Passer le repos');
});

test('glossary: the tabs and the activity words in each language', () => {
  assert.deepEqual(['tab.ride', 'tab.workouts', 'tab.history', 'tab.progress', 'tab.settings'].map((k) => FR[k]),
    ['Vélo', 'Séances', 'Historique', 'Progrès', 'Réglages']);
  assert.deepEqual(['tab.ride', 'tab.workouts', 'tab.history', 'tab.progress', 'tab.settings'].map((k) => DE[k]),
    ['Bike', 'Workouts', 'Verlauf', 'Fortschritt', 'Optionen']);
  assert.equal(FR['set.title'], 'Réglages');
  assert.equal(DE['set.title'], 'Einstellungen');
  assert.equal(FR['equip.band'], 'Élastique');
  assert.equal(DE['equip.none'], 'Eigengewicht');
});

test('plurals: English 1 only; French 0, 1 and 1.5 singular (Intl.PluralRules); German 1 only', () => {
  for (const [n, one] of [[1, true], ['1', true], [0, false], [2, false], [1.5, false]]) assert.equal(isOneIn('en', n), one, `en ${n}`);
  for (const [n, one] of [[0, true], [1, true], [1.5, true], ['0', true], ['1,5', true], [2, false], ['2', false],
    [undefined, false], ['', false]]) assert.equal(isOneIn('fr', n), one, `fr ${n}`);
  for (const [n, one] of [[1, true], ['1', true], [0, false], [1.5, false], [2, false]]) assert.equal(isOneIn('de', n), one, `de ${n}`);
});

test('fr.js: a .one form whose English twin counts {n} writes {n}, never a literal 1 (0 takes it too)', () => {
  const bad = [];
  for (const k of Object.keys(EN)) {
    if (!k.endsWith('.one') || !/\{n\}/.test(EN[k.slice(0, -4)] ?? '')) continue;
    if (/(^|[^\d{.,])1(?![\d,.])/.test(FR[k])) bad.push(`${k}: ${FR[k]}`);
  }
  assert.deepEqual(bad, []);
});

test('fallback: English for English, a failed import or a bad module; only known string keys are laid over', async () => {
  assert.equal(await loadDictionary('en'), null);
  assert.equal(await loadDictionary('xx'), null);
  const warn = console.warn;
  console.warn = () => {};
  try {
    assert.equal(await loadDictionary('fr', () => Promise.reject(new Error('offline'))), null);
  } finally {
    console.warn = warn;
  }
  assert.equal(await loadDictionary('de', async () => ({})), null);
  assert.equal(await loadDictionary('fr'), FR);
  assert.deepEqual(pickStrings({ a: 'A', b: 'B', c: 'C' }, { a: 'x', b: null, z: 'y', c: 3 }), { a: 'x' });
  // Node runs in English: the engine's dictionary is en.js itself
  assert.equal(LANG, 'en');
  assert.equal(STRINGS, EN);
  assert.equal(DATE_LOCALE, 'en-GB');
  assert.equal(UI_LOCALE, undefined);
  assert.equal(t('set.lang.title'), 'Language');
});

test('the language choice: the phone\'s first language when French or German, else English; Node is English', () => {
  assert.deepEqual(LANGS, ['en', 'fr', 'de']);
  assert.equal(LANG_KEY, 'momentum.lang');
  assert.deepEqual({ ...LOCALE_TAG }, { en: 'en-GB', fr: 'fr-FR', de: 'de-DE' });
  assert.equal(phoneLang(['de-CH', 'en']), 'de');
  assert.equal(phoneLang(['fr_FR']), 'fr');
  assert.equal(phoneLang(['en-US', 'fr']), 'en');
  assert.equal(phoneLang(['it-IT']), 'en');
  assert.equal(phoneLang([]), 'en');
  assert.equal(resolveLang('auto', ['fr-BE']), 'fr');
  assert.equal(resolveLang('en', ['fr-BE']), 'en');
  assert.equal(resolveLang('de', ['en-GB']), 'de');
  assert.equal(resolveLang('xx', ['de']), 'de');
  assert.equal(bootLang(), 'en');
  assert.deepEqual(OPTIONS.language, ['auto', 'en', 'fr', 'de']);
  assert.equal(mergeSettings({}).language, 'auto');
  assert.equal(mergeSettings({ language: 'fr' }).language, 'fr');
  assert.equal(mergeSettings({ language: 'it' }).language, 'auto');
});

test('4.0.1 another language starts the app again only once the choice is written (the reload used to overtake it)', async () => {
  const src = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const body = /\nfunction saveSettings\(patch\) \{\n[\s\S]*?\n\}\n/.exec(src)?.[0];
  assert.ok(body, 'saveSettings() in js/app.js');
  assert.equal((src.match(/langOf\([^)]*\) !== format\.LANG/g) ?? []).length, 1, 'the one place that reloads for a language');
  const settle = async () => { for (let i = 0; i < 12; i += 1) await null; };
  /** app.js's own saveSettings() on an English phone, with a disk whose writes end when the test says so. */
  const bench = (settings) => {
    const log = [];
    const disk = [];
    const ctx = { settings: mergeSettings(settings), events: { emit() {} }, db: { kv: { set: (key, v) => new Promise((ok, no) => {
      disk.push({ ok: () => { log.push(`written ${v.language} ${v.display.theme}`); ok(); }, no });
    }) } } };
    const save = new Function('ctx', 'patchSettings', 'applySettings', 'idleGoalFollows', 'rideActive', 'langOf', 'format', 'location',
      `let settingsChain = Promise.resolve(); const dead = false; const settingsUnread = false; ${body} return saveSettings;`)(
      ctx, patchSettings, () => {}, () => false, () => false, (choice) => resolveLang(choice, ['en-GB']), { LANG: 'en' }, { reload: () => log.push('reload') });
    const next = async (end = 'ok') => { await settle(); disk.shift()?.[end](new Error('full')); await settle(); };
    return { save, log, next };
  };
  const a = bench({});
  a.save({ language: 'de' });
  a.save({ display: { theme: 'light' } });   // asked for before the first one is on the disk: it is written too
  await settle();
  assert.deepEqual(a.log, [], 'nothing written yet: no reload');
  await a.next();
  assert.deepEqual(a.log, ['written de dark']);
  await a.next();
  assert.deepEqual(a.log, ['written de dark', 'written de light', 'reload']);
  // the language this launch is in already, under another name: written, no reload
  const b = bench({});
  b.save({ language: 'en' });
  await b.next();
  assert.deepEqual(b.log, ['written en dark']);
  // a full disk: the mirror holds the choice, so the app still starts again in it
  const warn = console.warn;
  console.warn = () => {};
  try {
    const c = bench({});
    c.save({ language: 'fr' });
    await c.next('no');
    assert.deepEqual(c.log, ['reload']);
  } finally {
    console.warn = warn;
  }
});

test('sw.js precaches both dictionaries and locale.js; index.html sets <html lang> from the mirror', () => {
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  for (const f of ['./js/i18n/fr.js', './js/i18n/de.js', './js/i18n/locale.js']) assert.ok(sw.includes(`'${f}'`), f);
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /localStorage\.getItem\('momentum\.lang'\)/);
  assert.match(html, /document\.documentElement\.lang = /);
});

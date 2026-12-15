// 4.13.0 (ARCHITECTURE §10 D77, UX §7.85): Momentum on a tablet — the tab bar a rail on the left, pages that use the width,
// sheets as dialogs in the middle. All of it is css/tablet.css inside one query, so a phone and a phone on its side are drawn
// as before; these tests hold that line, the few hooks the stylesheet needs in the pages, and 4.13.0's line in What's new
// (the newest release's pins moved on to tests/consent-4-14.test.mjs). Run: node --test tests/tablet-4-13.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { RELEASES } from '../js/ui/release-log.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const noComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const TABLET = '@media (min-width: 768px) and (min-height: 521px)';
const PHONE_ON_ITS_SIDE = '(orientation: landscape) and (max-height: 520px) and (min-width: 700px)';

/** Every .js file under a folder, read. */
const scripts = (dir) => readdirSync(new URL(`../${dir}/`, import.meta.url), { withFileTypes: true }).flatMap((e) => (e.isDirectory()
  ? scripts(`${dir}/${e.name}`) : e.name.endsWith('.js') ? [read(`${dir}/${e.name}`)] : []));

test('css/tablet.css: every rule inside the one tablet query, so phones are drawn exactly as before', () => {
  const css = noComments(read('css/tablet.css')).trim();
  assert.ok(css.startsWith(`${TABLET} {`), 'the file is one @media block');
  let depth = 0;
  let end = -1;
  for (let i = 0; i < css.length; i += 1) {
    if (css[i] === '{') depth += 1;
    else if (css[i] === '}' && (depth -= 1) === 0) {
      end = i;
      break;
    }
  }
  assert.equal(end, css.length - 1, 'nothing after the block closes');
  // a phone is at most 430 px wide; a phone on its side at most 520 px tall (css/app.css §14), and its query is still there
  assert.ok(read('css/app.css').includes(PHONE_ON_ITS_SIDE));
  assert.ok(768 > 430 && 521 > 520);
  assert.doesNotMatch(css, /env\(|https?:|!important/);
  // Today's two columns from 800 px wide only: below, a column would be narrower than a 360 px phone's page (Up next's name)
  const today = css.indexOf('.page__body.dayp {');
  assert.ok(today > css.indexOf('@media (min-width: 800px) {') && css.indexOf('@media (min-width: 800px) {') > 0);
  assert.equal(css.split('.page__body.dayp {').length, 2, 'Today becomes a grid in one place');
});

test('css/tablet.css is linked last (it wins over css/app.css §14 at the same weight) and works offline', () => {
  const html = read('index.html');
  const sheets = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)">/g)].map((m) => m[1]);
  assert.equal(sheets.at(-1), 'css/tablet.css');
  assert.equal(sheets.filter((s) => s === 'css/tablet.css').length, 1);
  assert.ok(read('sw.js').includes("'./css/tablet.css'"));
});

test('every class the tablet layout names exists in the pages or their stylesheets', () => {
  const css = noComments(read('css/tablet.css'));
  const names = new Set([...css.replace(/\{[^{}]*\}/g, '{}').matchAll(/\.([a-z][a-z0-9_-]*)/g)].map((m) => m[1]));
  assert.ok(names.size > 40);
  const elsewhere = [scripts('js').join('\n'), read('index.html'),
    ...readdirSync(new URL('../css/', import.meta.url)).filter((f) => f.endsWith('.css') && f !== 'tablet.css').map((f) => read(`css/${f}`))].join('\n');
  for (const name of names) assert.ok(elsewhere.includes(name), `.${name}`);
});

test('the hooks the pages give it: Vitamins\' day in one wrapper that draws nothing on a phone; Train\'s own page; Progress\'s weeks', () => {
  assert.match(read('js/ui/views/supplements.js'), /h\('div', \{ class: 'supp-today' \}, hero\(m\), parts\(ctx, m\), low\(ctx, m\)\)/);
  const supp = noComments(read('css/supplements.css'));
  assert.match(supp, /^\.supp-today \{ display: contents; \}$/m, 'outside any query: a phone sees the cards as before');
  assert.match(supp, /^\.supp-today > \* \{ margin-block: 0; \}$/m, 'spaced as the page\'s own cards (.tracker > *)');
  assert.match(read('js/ui/views/workouts.js'), /this\.body\.className = hub \? 'page__body wt-body wt-body--hub' : 'page__body wt-body';/);
  const history = read('js/ui/views/history.js');
  for (const c of ["'page__body prog'", "'stack prog-weeks'", "'prog-more'"]) assert.ok(history.includes(c), c);
});

test('no script asks the tablet query: the layout is the stylesheet\'s alone, the same in Chrome, the Android app and Safari', () => {
  for (const code of scripts('js')) assert.doesNotMatch(code, /min-width:\s*768px|min-height:\s*521px/);
});

test('4.13.0: its line, just before 4.14.0 (the newest release\'s pins: tests/consent-4-14.test.mjs); the Android app stays 1.7.0', () => {
  const i = RELEASES.findIndex((r) => r.v === '4.13.0');
  assert.deepEqual(RELEASES[i], { v: '4.13.0', day: '2026-12-15', lines: 1 });
  assert.equal(RELEASES[i + 1].v, '4.12.1');
  assert.ok(Number(read('android/app/build.gradle.kts').match(/versionCode = (\d+)/)[1]) >= 9, 'no new app needed: 1.7.0 or later');
  for (const D of [EN, FR, DE]) {
    assert.ok(D['rel.r4130.1'], 'rel.r4130.1');
    assert.equal(D['rel.r4130.2'], undefined);
  }
});

test('UX §9.78 has the line word for word', () => {
  const ux = read('docs/UX_SPEC.md');
  const row = `| \`rel.r4130.1\` | ${[EN, FR, DE].map((D) => D['rel.r4130.1']).join(' | ')} |`;
  assert.ok(ux.includes(`\n${row}\n`), row);
});

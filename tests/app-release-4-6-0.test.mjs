// 4.6.0, the search (ARCHITECTURE §10 D69; UX §7.78, §9.70): its lines in What's new say what is true, the docs have the
// words of the app, and the newest release's pins — RELEASES[0], APP_VERSION, sw.js VERSION and the APK's number (move them
// on at the next release, as they moved here from app-release-4-4-0.test.mjs). The search itself is tested in
// search-4-6, search-index-4-6, search-settings-4-6 and search-ui-4-6.test.mjs. Run: node --test tests/app-release-4-6-0.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { STRINGS as DE } from '../js/i18n/de.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { RELEASES } from '../js/ui/release-log.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('4.6.0, the newest release: its lines, and the numbers; the Android app stays 1.7.0', () => {
  assert.deepEqual(RELEASES[0], { v: '4.6.0', day: RELEASES[0].day, lines: 3 });
  assert.deepEqual(RELEASES.slice(0, 4).map((r) => r.v), ['4.6.0', '4.5.1', '4.5.0', '4.4.0'], 'and it comes right after 4.5.1, whose line stays');
  assert.match(read('js/app.js'), /APP_VERSION = '4\.6\.0'/);
  assert.match(read('sw.js'), /const VERSION = '4\.6\.0'/);
  assert.match(read('android/app/build.gradle.kts'), /versionCode = 9\n\s+versionName = "1\.7\.0"/);
  for (const d of [EN, FR, DE]) {
    assert.ok(d['rel.r460.2'].includes(d['set.app.theme']), 'the setting of the example by its own name');
    assert.ok(d['rel.r460.2'].includes(d['find.try.3']), 'and the words the search itself gives to try');
    assert.equal(d['rel.r460.4'], undefined);
  }
  // the examples with a wrong letter find what the line says: tests/search-index-4-6.test.mjs (the words people use)
  const index = read('tests/search-index-4-6.test.mjs');
  for (const [d, word] of [[EN, 'gobelt'], [FR, 'rapels'], [DE, 'Kniebeugge']]) {
    assert.ok(d['rel.r460.2'].includes(word) && index.includes(`${word}: '`), word);
  }
});

test('UX §9.70: every text of the search, word for word, in the three languages', () => {
  const ux = read('docs/UX_SPEC.md');
  const at = ux.indexOf('### 9.70 4.6: search');
  const part = ux.slice(at, ux.indexOf('\n### ', at));
  const rows = [...part.matchAll(/^\| `([^`]+)` \| (.*) \| (.*) \| (.*) \|$/gm)].map(([, key, ...texts]) => [key, texts]);
  const keys = Object.keys(EN).filter((k) => k.startsWith('find.') || k.startsWith('rel.r460.'));
  assert.deepEqual(rows.map(([key]) => key).sort(), keys.sort());
  for (const [key, texts] of rows) assert.deepEqual(texts, [EN[key], FR[key], DE[key]], key);
});

test('docs: the decision, the page of the spec, the new files and the table of the two shells', () => {
  const arch = read('docs/ARCHITECTURE.md');
  assert.match(arch, /^- \*\*D69 /m);
  assert.match(read('docs/UX_SPEC.md'), /^### 7\.78 /m);
  for (const file of ['js/core/search.js', 'search-words.js', 'js/ui/search.js', 'search-index.js', 'settings-map.js', 'find-field.js', 'find-key.js',
    'exercise-words.js', 'add-to-workout.js', 'css/search.css']) assert.ok(arch.slice(0, arch.indexOf('## 4. Core')).includes(file), `${file} in §3`);
  assert.match(arch.slice(arch.indexOf('### 11.6')), /^\| The search \(4\.6\) \| yes \| same \|/m);
});

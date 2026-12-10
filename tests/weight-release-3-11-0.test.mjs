// 3.11.0: the release of weight control (ARCHITECTURE §10 D54, UX §7.68), its weight log syncing with the account
// (§12.3). The newest release's pins: RELEASES[0], APP_VERSION, sw.js VERSION and the APK's number, unchanged here (move
// them on at the next release, as they moved here from accounts-release-3-10-0.test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RELEASES } from '../js/ui/release-log.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('3.11.0: the release, its two lines in three languages, the versions', () => {
  assert.deepEqual(RELEASES[0], { v: '3.11.0', day: '2026-12-10', lines: 2 });
  for (const d of [EN, FR, DE]) {
    assert.ok(d['rel.r3110.1'].startsWith(`${d['tab.progress']} › ${d['wgt.short']}`), 'the page by its own words');
    assert.ok(d['rel.r3110.2'].startsWith(`${d['tab.settings']} › ${d['set.group.profile']}`));
    assert.equal(d['rel.r3110.3'], undefined);
  }
  assert.match(read('android/app/build.gradle.kts'), /versionCode = 3\n\s+versionName = "1\.2\.0"/);
  assert.match(read('js/app.js'), /export const APP_VERSION = '3\.11\.0';/);
  assert.match(read('sw.js'), /const VERSION = '3\.11\.0';/);
});

test('3.11.0: the weight log is one of the stores that sync (stage 3\'s registry)', () => {
  assert.match(read('js/app.js'), /sources: \[weightSource\(weights\)\]/);
  assert.match(read('js/app.js'), /import \{ createWeightStore, weightSource \} from '\.\/data\/weight-store\.js';/);
});

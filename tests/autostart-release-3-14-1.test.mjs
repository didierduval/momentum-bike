// 3.14.1: Settings › Bike rides › Start automatically when I pedal (ARCHITECTURE §10 D56; UX §5.7, §7.70): ask first,
// ask and wait for a tap, or start without asking, and after how many seconds. The newest release's pins: RELEASES[0],
// APP_VERSION, sw.js VERSION and the APK's number, unchanged here (move them on at the next release, as they moved here
// from sessions-release-3-14-0.test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RELEASES } from '../js/ui/release-log.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('3.14.1: the release, its line in three languages, the versions', () => {
  assert.deepEqual(RELEASES[0], { v: '3.14.1', day: '2026-12-11', lines: 1 });
  for (const d of [EN, FR, DE]) {
    assert.ok(d['rel.r3141.1'].startsWith(`${d['tab.settings']} › ${d['set.group.ride']} › ${d['set.riding.autoStart']}`),
      'the setting by its own words');
    assert.equal(d['rel.r3141.2'], undefined);
  }
  assert.ok(!EN['rel.r3140.1'].includes('Settings'), '3.14.0\'s line stays as it was published');
  // the Android app loads the live site: nothing new in it, its number stays
  assert.match(read('android/app/build.gradle.kts'), /versionCode = 4\n\s+versionName = "1\.3\.0"/);
  assert.match(read('js/app.js'), /export const APP_VERSION = '3\.14\.1';/);
  assert.match(read('sw.js'), /const VERSION = '3\.14\.1';/);
});

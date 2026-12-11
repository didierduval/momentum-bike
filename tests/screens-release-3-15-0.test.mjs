// 3.15.0: your screens your way (ARCHITECTURE §10 D58; UX §7.72, §5.7): the ride screen's pages and tiles, the
// floating numbers, the notification numbers, the reminder's words and, in the Android app 1.4.0, the home-screen
// widget's parts. The newest release's pins: RELEASES[0], APP_VERSION, sw.js VERSION and the APK's number (move them
// on at the next release, as they moved here from autostart-release-3-14-1.test.mjs and native-text-size.test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RELEASES } from '../js/ui/release-log.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('3.15.0: the release, its three lines in three languages, the versions', () => {
  assert.deepEqual(RELEASES[0], { v: '3.15.0', day: '2026-12-11', lines: 3 });
  for (const d of [EN, FR, DE]) {
    assert.ok(d['rel.r3150.1'].startsWith(`${d['tab.settings']} › ${d['set.group.ride']} › ${d['set.riding.layout']}`),
      'the setting by its own words');
    assert.ok(d['rel.r3150.2'].includes(d['scr.float.title']) && d['rel.r3150.2'].includes(d['scr.notify.title']));
    assert.ok(d['rel.r3150.3'].includes('1.4.0'), 'the widget needs the new app');
    assert.equal(d['rel.r3150.4'], undefined);
  }
  assert.match(read('js/app.js'), /export const APP_VERSION = '3\.15\.0';/);
  assert.match(read('sw.js'), /const VERSION = '3\.15\.0';/);
  for (const file of ['./js/core/screen-config.js', './js/ui/screen-sheets.js']) {
    assert.ok(read('sw.js').includes(`'${file}',`), file);
  }
  // the Android app 1.4.0: the widget's parts and its setup screen (§11.7)
  assert.match(read('android/app/build.gradle.kts'), /versionCode = 6\n\s+versionName = "1\.4\.0"/);
});

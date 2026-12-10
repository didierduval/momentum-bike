// 3.12.0: the release of the Android app's phone extras (ARCHITECTURE §11.7: Health Connect, the weight log both ways,
// floating numbers, the widget, reminders with the app closed) as app 1.3.0. The newest release's pins: RELEASES[0],
// APP_VERSION, sw.js VERSION and the APK's number (move them on at the next release, as they moved here from
// weight-release-3-11-0.test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RELEASES } from '../js/ui/release-log.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('3.12.0: the release, its two lines in three languages, the versions', () => {
  assert.deepEqual(RELEASES[0], { v: '3.12.0', day: '2026-12-10', lines: 2 });
  for (const d of [EN, FR, DE]) {
    const [one, two] = [d['rel.r3120.1'], d['rel.r3120.2']];
    assert.ok(one.includes('Android (1.3.0)'));
    assert.ok(one.includes(`${d['set.data.health']} (${d['tab.settings']} › ${d['set.group.general']})`), 'the row by its own words');
    assert.ok(one.includes(`${d['tab.progress']} › ${d['wgt.short']}`));
    assert.ok(two.includes(`${d['tab.settings']} › ${d['set.group.goals']} › ${d['set.goals.reminders']} › ${d['remind.here']}`));
    assert.equal(d['rel.r3120.3'], undefined);
  }
  assert.match(read('android/app/build.gradle.kts'), /versionCode = 4\n\s+versionName = "1\.3\.0"/);
  assert.match(read('js/app.js'), /export const APP_VERSION = '3\.12\.0';/);
  assert.match(read('sw.js'), /const VERSION = '3\.12\.0';/);
});

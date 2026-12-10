// 3.13.0: the release of the machines (ARCHITECTURE §10 D55, UX §7.69): a treadmill, a rower and a cross-trainer over
// FTMS, belt control. The newest release's pins: RELEASES[0], APP_VERSION, sw.js VERSION and the APK's number, unchanged
// here (move them on at the next release, as they moved here from phone-extras-release-3-12-0.test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RELEASES } from '../js/ui/release-log.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('3.13.0: the release, its two lines in three languages, the versions', () => {
  assert.deepEqual(RELEASES[0], { v: '3.13.0', day: '2026-12-10', lines: 2 });
  for (const d of [EN, FR, DE]) {
    assert.ok(d['rel.r3130.1'].startsWith(`${d['tab.train']} › ${d['train.kind.machines']}`), 'the tile by its own words');
    assert.ok(d['rel.r3130.1'].includes('FTMS'));
    assert.ok(d['rel.r3130.2'].includes(d['mach.belt.stop']), 'the Stop belt button by its label');
    assert.equal(d['rel.r3130.3'], undefined);
  }
  assert.match(read('android/app/build.gradle.kts'), /versionCode = 4\n\s+versionName = "1\.3\.0"/);
  assert.match(read('js/app.js'), /export const APP_VERSION = '3\.13\.0';/);
  assert.match(read('sw.js'), /const VERSION = '3\.13\.0';/);
});

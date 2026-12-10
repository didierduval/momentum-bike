// 3.14.0: the release of what the rider asked after Thursday's ride (ARCHITECTURE §10 D56, D57; UX §7.70, §7.71,
// §7.55, §5.2.10): pedalling asks what to record, finished activities join a session, the tiles name their mode, the
// workout bar's steps to come are empty boxes. The newest release's pins: RELEASES[0], APP_VERSION, sw.js VERSION and
// the APK's number, unchanged here (move them on at the next release, as they moved here from
// machines-release-3-13-0.test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RELEASES } from '../js/ui/release-log.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('3.14.0: the release, its three lines in three languages, the versions', () => {
  assert.deepEqual(RELEASES[0], { v: '3.14.0', day: '2026-12-11', lines: 3 });
  for (const d of [EN, FR, DE]) {
    assert.ok(d['rel.r3140.1'].includes(d['auto.notNow']), 'Not now by its label');
    assert.ok(d['rel.r3140.2'].startsWith(`${d['join.title']}`), 'the sheet by its title');
    assert.ok(d['rel.r3140.2'].includes(d['join.out']), 'Take out of the session by its label');
    assert.ok(d['rel.r3140.2'].includes(d['tab.progress']));
    assert.ok(d['rel.r3140.3'].includes(d['tile.mm.speed.avg30']), 'a tile name as the tile shows it');
    assert.equal(d['rel.r3140.4'], undefined);
  }
  // the Android app loads the live site: nothing new in it, its number stays
  assert.match(read('android/app/build.gradle.kts'), /versionCode = 4\n\s+versionName = "1\.3\.0"/);
  assert.match(read('js/app.js'), /export const APP_VERSION = '3\.14\.0';/);
  assert.match(read('sw.js'), /const VERSION = '3\.14\.0';/);
  for (const file of ['./js/ui/auto-start.js', './js/ui/session-join.js']) assert.ok(read('sw.js').includes(`'${file}',`), file);
});

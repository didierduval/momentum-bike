// 4.4.0 with the Android app 1.7.0 ("Film it": ARCHITECTURE §10 D67, §11.3; UX §7.77): the app's camera takes the film —
// what the page asks of the app, what an app before 1.7.0 gets, and what the Kotlin side must keep. The film itself, the
// form and the AI's words are tested in film*.test.mjs. The newest release's pins: RELEASES[0], APP_VERSION, sw.js VERSION
// and the APK's number (move them on at the next release, as they moved here from app-release-4-3-0.test.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { createPhone } from '../js/native/phone.js';
import { READ } from '../js/film/camera.js';
import { RELEASES } from '../js/ui/release-log.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const KOTLIN = 'android/app/src/main/java/io/github/didierduval/momentum/';

test('the film the app took goes when the page is done with it; an app before 1.7.0 is asked nothing', async () => {
  const asked = [];
  const app = (features) => createPhone({ ready: Promise.resolve({ features }), on() {}, call: async (op) => {
    asked.push(op);
    return null;
  } });
  const now = app(['camera', 'film']);
  const before = app(['camera']);
  await new Promise((done) => { setImmediate(done); });
  assert.equal(now.has('film'), true);
  assert.equal(before.has('film'), false, 'its page shows the one button that chooses a video');
  await before.filmDone();
  assert.deepEqual(asked, []);
  await now.filmDone();
  assert.deepEqual(asked, ['app.filmDone']);
  const sheet = read('js/ui/film-sheet.js');
  assert.match(sheet, /\(!ctx\.native \|\| ctx\.phone\?\.canFilm\?\.\(\) === true\)/, 'the camera: Chrome on a phone, or an app that can');
  assert.match(sheet, /onClose: \(\) => \{\s+run\?\.abort\(\);\s+ctx\.phone\?\.filmDone\?\.\(\);/, 'and the film goes with the sheet');
});

test('Kotlin: the camera app fills a file of Momentum’s own, as long as the page looks at, and without a permission', () => {
  // ACTION_VIDEO_CAPTURE, like the photo's, asks for CAMERA only in an app whose manifest names it
  assert.doesNotMatch(read('android/app/src/main/AndroidManifest.xml'), /permission\.(CAMERA|RECORD_AUDIO)/);
  const main = read(`${KOTLIN}MainActivity.kt`);
  assert.match(main, /if \(films && params\.isCaptureEnabled\) bridge\.platform\.newFilm\(\) else null/);
  assert.match(main, /take\(MediaStore\.ACTION_VIDEO_CAPTURE, film\)\.putExtra\(MediaStore\.EXTRA_DURATION_LIMIT, FILM_SECONDS\)/);
  assert.equal(Number(/FILM_SECONDS = (\d+)/.exec(main)[1]), READ.maxSec, 'no longer than the page looks at');
  assert.match(main, /photoTaken\(film, code == RESULT_OK\) \?: FileChooserParams\.parseResult\(code, data\)/,
    'a camera app that kept the film where it wanted says where');
  const platform = read(`${KOTLIN}Platform.kt`);
  assert.match(platform, /"app\.filmDone" -> background\(call\) \{\s+photos\(\)\.listFiles \{ file -> file\.name\.startsWith\(FILM\) \}\?\.forEach \{ it\.delete\(\) \}/,
    'the films only: a photo for the AI stays');
  assert.match(platform, /"\$FILM\$\{System\.currentTimeMillis\(\)\}\.mp4"/);
  assert.match(read(`${KOTLIN}Phone.kt`), /fun features\(\) = listOf\([^)]*"camera", "film"\)/);
});

// ---- the release -------------------------------------------------------------------------------------------------------------

test('4.5.1, the newest release, 4.5.0 and 4.4.0: their lines, and the app’s number', () => {
  assert.deepEqual(RELEASES.slice(0, 3), [{ v: '4.5.1', day: '2026-12-14', lines: 1 }, { v: '4.5.0', day: '2026-12-14', lines: 3 },
    { v: '4.4.0', day: '2026-12-14', lines: 3 }]);
  assert.match(read('js/app.js'), /APP_VERSION = '4\.5\.1'/);
  assert.match(read('sw.js'), /const VERSION = '4\.5\.1'/);
  assert.match(read('android/app/build.gradle.kts'), /versionCode = 9\n\s+versionName = "1\.7\.0"/);
  for (const d of [EN, FR, DE]) {
    const way = ['today.tab.train', 'train.create', 'cr.new', 'train.create.exercise'].map((k) => d[k]).join(' › ');
    assert.ok(d['rel.r440.1'].startsWith(d['film.it']), 'the button by its own name');
    assert.ok(d['rel.r440.1'].includes(way), `the way there by its own names: ${way}`);
    assert.ok(d['rel.r440.3'].includes('1.7.0'), 'the camera needs the new app');
    assert.equal(d['rel.r440.4'], undefined);
    assert.ok(d['rel.r450.1'].startsWith(d['film.it']), '4.5 names the button as well');
    assert.equal(d['rel.r450.4'], undefined);
    assert.equal(typeof d['rel.r451.1'], 'string');
    assert.equal(d['rel.r451.2'], undefined);
  }
});

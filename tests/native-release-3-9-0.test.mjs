// 3.9.0: the release of the Android app's live notification (ARCHITECTURE §11.5); the notification itself:
// native-live.test.mjs. The newest release's pins: RELEASES[0], APP_VERSION, sw.js VERSION (move them on at the next
// release, as they moved here from native-release-3-8-0.test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RELEASES } from '../js/ui/release-log.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('3.9.0: the release, its line in three languages, the docs, the versions', () => {
  assert.deepEqual(RELEASES[0], { v: '3.9.0', day: '2026-12-09', lines: 1 });
  for (const d of [EN, FR, DE]) {
    assert.equal(typeof d['rel.r390.1'], 'string');
    assert.ok(d['rel.r390.1'].includes('Android') && d['rel.r390.1'].includes('Chrome'));
    assert.equal(d['rel.r390.2'], undefined);
  }
  assert.ok(FR['rel.r390.1'].includes('Pause et Terminer') && DE['rel.r390.1'].includes('Pausieren und Beenden'),
    'the buttons by the words the notification shows');
  assert.ok(!/[^ ][:;!?]/.test(FR['rel.r390.1'].replace(/https?:/g, '')), 'French: a no-break space before : ; ! ?');
  const arch = read('docs/ARCHITECTURE.md');
  assert.ok(arch.includes('\n## 11. The Android app (3.8.0, 3.9.0)\n'));
  assert.ok(arch.includes('\n### 11.5 Recording with the screen off (3.9.0)\n'));
  assert.match(read('android/app/build.gradle.kts'), /versionCode = 2\n\s+versionName = "1\.1\.0"/);
  assert.match(read('js/app.js'), /export const APP_VERSION = '3\.9\.0';/);
  assert.match(read('sw.js'), /const VERSION = '3\.9\.0';/);
});

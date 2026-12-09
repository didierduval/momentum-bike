// 3.8.0: the release of the Android app's web half (ARCHITECTURE §11); the bridge itself: native-app.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RELEASES } from '../js/ui/release-log.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('3.8.0: the release, its line in three languages, the docs, the versions', () => {
  assert.deepEqual(RELEASES[0], { v: '3.8.0', day: '2026-12-09', lines: 1 });
  for (const d of [EN, FR, DE]) {
    assert.equal(typeof d['rel.r380.1'], 'string');
    assert.ok(d['rel.r380.1'].includes('Android') && d['rel.r380.1'].includes('Chrome'));
    assert.equal(d['rel.r380.2'], undefined);
  }
  assert.ok(FR['rel.r380.1'].includes('ceinture') && DE['rel.r380.1'].includes('Gurt'), 'the strap by its own name');
  const arch = read('docs/ARCHITECTURE.md');
  assert.ok(arch.includes('\n## 11. The Android app (3.8.0)\n'));
  assert.ok(arch.includes('`textZoom = 100`'));
  assert.match(read('js/app.js'), /^import '\.\/native\/install\.js';/m, 'the bridge is the first import');
  assert.match(read('js/app.js'), /export const APP_VERSION = '3\.8\.0';/);
  assert.match(read('sw.js'), /const VERSION = '3\.8\.0';/);
});

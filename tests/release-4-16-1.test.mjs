// 4.16.1 "Fast, and nothing in the way" (ARCHITECTURE §10 D80, UX §7.88, §9.82): the newest release's pins. What it changed is
// tested by tests/a-{shell,log,list,live,next}-4-16-1.test.mjs. Run: node --test tests/release-4-16-1.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RELEASES } from '../js/ui/release-log.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

test('4.16.1, the newest release: its three lines, the numbers; the Android app stays 1.8.0', () => {
  assert.deepEqual(RELEASES[0], { v: '4.16.1', day: '2026-12-17', lines: 3 });
  assert.equal(RELEASES[1].v, '4.16.0');
  for (const D of [EN, FR, DE]) {
    for (const n of [1, 2, 3]) assert.ok(D[`rel.r4161.${n}`], `line ${n}`);
    assert.equal(D['rel.r4161.4'], undefined, 'three lines');
  }
  assert.match(read('js/app.js'), /APP_VERSION = '4\.16\.1'/);
  assert.match(read('sw.js'), /const VERSION = '4\.16\.1'/);
  assert.match(read('android/app/build.gradle.kts'), /versionCode = 10\n\s+versionName = "1\.8\.0"/);
});

test('its lines call things by their own names, and word for word as UX_SPEC §9.82', () => {
  const ux = read('docs/UX_SPEC.md');
  for (const n of [1, 2, 3]) {
    const k = `rel.r4161.${n}`;
    assert.ok(ux.includes(`| \`${k}\` | ${EN[k]} | ${FR[k]} | ${DE[k]} |`), `UX §9.82 ${k}`);
  }
  for (const D of [EN, FR, DE]) {
    for (const label of ['out.pause', 'out.finish']) assert.ok(D['rel.r4161.2'].includes(D[label]), D[label]);
    assert.ok(D['rel.r4161.3'].includes(D['common.undo']), D['common.undo']);
  }
});

test('D80 and UX §7.88 say what changed and why, with the start as measured', () => {
  const ux = read('docs/UX_SPEC.md');
  const arch = read('docs/ARCHITECTURE.md');
  assert.match(ux, /### 7\.88 Fast, and nothing in the way \(4\.16\.1, ARCHITECTURE §10 D80\)/);
  const d80 = arch.slice(arch.indexOf('- **D80 '), arch.indexOf('## 11. The Android app'));
  assert.ok(d80.includes('4,055 ms before, 440 ms after'));
  for (const f of ['js/app.js', 'sw.js', 'js/ui/dom.js', 'js/ui/combo-run.js']) assert.doesNotMatch(read(f), /\r/, `${f}: LF`);
  for (const [name, file] of [['fromShell', 'sw.js'], ['withoutOpening', 'js/app.js'], ['openHere', 'js/app.js'], ['pageHeights', 'js/ui/dom.js'],
    ['keyboardRoom', 'js/ui/dom.js'], ['createDoneButton', 'js/ui/combo-run.js'], ['goalStatus', 'js/core/weight.js']]) {
    assert.ok(d80.includes(`${name}()`) && read(file).includes(`function ${name}(`), `${name} in ${file}`);
  }
});

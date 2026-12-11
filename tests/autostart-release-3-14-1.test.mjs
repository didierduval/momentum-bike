// 3.14.1: Settings › Bike rides › Start automatically when I pedal (ARCHITECTURE §10 D56; UX §5.7, §7.70): ask first,
// ask and wait for a tap, or start without asking, and after how many seconds. Its pins (RELEASES[0], APP_VERSION and
// sw.js VERSION) moved on to screens-release-3-15-0.test.mjs with 3.15.0.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RELEASES } from '../js/ui/release-log.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';

test('3.14.1: the release, its line in three languages, the versions', () => {
  assert.deepEqual(RELEASES.find((r) => r.v === '3.14.1'), { v: '3.14.1', day: '2026-12-11', lines: 1 });
  for (const d of [EN, FR, DE]) {
    assert.ok(d['rel.r3141.1'].startsWith(`${d['tab.settings']} › ${d['set.group.ride']} › ${d['set.riding.autoStart']}`),
      'the setting by its own words');
    assert.equal(d['rel.r3141.2'], undefined);
  }
  assert.ok(!EN['rel.r3140.1'].includes('Settings'), '3.14.0\'s line stays as it was published');
});

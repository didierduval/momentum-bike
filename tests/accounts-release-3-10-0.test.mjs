// 3.10.0: the release of accounts and cloud sync (ARCHITECTURE §12, UX §7.67) and of the app's 1.2.0 (full screen, the
// app icon's Start ride). The newest release's pins (RELEASES[0], APP_VERSION, sw.js VERSION, the APK's number) moved
// on to weight-release-3-11-0.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RELEASES } from '../js/ui/release-log.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('3.10.0: the release, its two lines in three languages', () => {
  assert.deepEqual(RELEASES.find((r) => r.v === '3.10.0'), { v: '3.10.0', day: '2026-12-10', lines: 2 });
  for (const d of [EN, FR, DE]) {
    assert.ok(d['rel.r3100.1'].includes('Google') && d['rel.r3100.1'].includes('Chrome'));
    assert.ok(d['rel.r3100.1'].includes(`${d['tab.settings']} › ${d['set.group.account']}`), 'the page by its own words');
    assert.ok(d['rel.r3100.2'].includes('Android (1.2.0)'));
    assert.equal(d['rel.r3100.3'], undefined);
  }
  for (const [d, label] of [[EN, 'Start ride'], [FR, 'Démarrer'], [DE, 'Fahrt starten']]) {
    assert.ok(d['rel.r3100.2'].includes(label), 'the shortcut by its label on the phone');
  }
  assert.match(read('android/app/src/main/res/values/strings.xml'), /<string name="shortcut_ride">Start ride</);
});

test('3.10.0: with an account, the privacy lines no longer say the data never leaves the phone', () => {
  for (const d of [EN, FR, DE]) {
    for (const k of ['set.privacy', 'set.app.about.help', 'app.promise']) {
      assert.doesNotMatch(d[k], /never leaves|ne quittent jamais|verlassen nie|on this phone\.$|ce téléphone\.$|diesem Handy\.$/, k);
    }
  }
  assert.ok(EN['set.privacy'].includes('unless you sync it'));
});

// 3.12.0: the release of the Android app's phone extras (ARCHITECTURE §11.7: Health Connect, the weight log both ways,
// floating numbers, the widget, reminders with the app closed) as app 1.3.0. The newest release's pins (RELEASES[0],
// APP_VERSION, sw.js VERSION, the APK's number) moved on to machines-release-3-13-0.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RELEASES } from '../js/ui/release-log.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('3.12.0: the release, its two lines in three languages', () => {
  assert.deepEqual(RELEASES.find((r) => r.v === '3.12.0'), { v: '3.12.0', day: '2026-12-10', lines: 2 });
  for (const d of [EN, FR, DE]) {
    const [one, two] = [d['rel.r3120.1'], d['rel.r3120.2']];
    assert.ok(one.includes('Android (1.3.0)'));
    assert.ok(one.includes(`${d['set.data.health']} (${d['tab.settings']} › ${d['set.group.general']})`), 'the row by its own words');
    assert.ok(one.includes(`${d['tab.progress']} › ${d['wgt.short']}`));
    assert.ok(two.includes(`${d['tab.settings']} › ${d['set.group.goals']} › ${d['set.goals.reminders']} › ${d['remind.here']}`));
    assert.equal(d['rel.r3120.3'], undefined);
  }
  assert.ok(EN['rel.r3120.2'].includes(`with ${EN['ready.start']}, `), 'the widget\'s button by its own label');
  assert.ok(FR['rel.r3120.2'].includes(`avec ${FR['ready.start']}, `));
  assert.ok(DE['rel.r3120.2'].includes(`„${DE['ready.start']}“`));
});

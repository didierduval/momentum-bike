// 2.3.1: the release log (Settings › Help & about › What's new) and Momentum without the bike (PLAN §1.4 H3).

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RELEASES, releaseKeys, releaseTime } from '../js/ui/release-log.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';
import { mergeSettings } from '../js/core/settings.js';
import { finishPatch } from '../js/ui/views/onboarding.js';
import * as app from '../js/app.js';

test('the release log: newest first, this version on top, every line in every language', () => {
  const app = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  const version = app.match(/APP_VERSION = '([\d.]+)'/)[1];
  assert.equal(RELEASES[0].v, version, 'a release adds its entry');
  const times = RELEASES.map(releaseTime);
  for (let i = 1; i < times.length; i += 1) assert.ok(times[i] <= times[i - 1], RELEASES[i].v);
  assert.equal(new Set(RELEASES.map((r) => r.v)).size, RELEASES.length);
  for (const r of RELEASES) {
    assert.ok(r.lines >= 1 && r.lines <= 3, r.v);
    for (const key of releaseKeys(r)) {
      for (const [lang, D] of [['en', EN], ['fr', FR], ['de', DE]]) assert.equal(typeof D[key], 'string', `${lang} ${key}`);
    }
  }
  assert.deepEqual(releaseKeys({ v: '2.3.1', lines: 2 }), ['rel.r231.1', 'rel.r231.2']);
});

test('without the bike: the setting, the same tabs (3.0; 3.5 four), Train first, and the welcome button', () => {
  assert.equal(mergeSettings({}).activities.bike, true, 'a bike unless switched off');
  assert.equal(mergeSettings({ activities: { bike: false } }).activities.bike, false);
  assert.equal(mergeSettings({ activities: { bike: 'no' } }).activities.bike, true);
  const off = mergeSettings({ activities: { bike: false } });
  assert.deepEqual(app.tabsFor(off).map((x) => x.id), ['train', 'create', 'progress', 'settings'], '3.5: the same four tabs');
  assert.equal(app.tabsFor(mergeSettings({})), app.TABS);
  assert.equal(app.defaultRoute(off), '#/workouts');
  assert.equal(app.defaultRoute(null), '#/workouts', '3.0 (D46): Train is the start page with the bike too');
  assert.equal(app.usesBike(undefined), true);
  assert.deepEqual(finishPatch({ profileDone: false, weeklyMinutes: 90, noBike: true }),
    { onboarded: true, profileSkipped: true, goals: { weeklyMinutes: 90 }, activities: { bike: false } });
  assert.equal(finishPatch({ profileDone: true }).activities, undefined);
});

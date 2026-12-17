// 2.3.1: the release log (Settings › Help & about › What's new) and Momentum without the bike (PLAN §1.4 H3).
// 4.17.0: everything that holds for the newest release is here and reads RELEASES[0]: a release moves no test any more.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RELEASES, releaseKeys, releaseTime } from '../js/ui/release-log.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';
import { mergeSettings } from '../js/core/settings.js';
import { SETUP_STEPS } from '../js/core/setup.js';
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

test('the newest release: one version in the app and its worker, no line too many, its texts as UX_SPEC §9 has them', () => {
  const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  const [newest] = RELEASES;
  assert.equal(/const VERSION = '([\d.]+)'/.exec(read('sw.js'))[1], newest.v, 'sw.js');
  assert.match(newest.day, /^20\d\d-\d\d-\d\d$/);
  const ux = read('docs/UX_SPEC.md');
  for (const k of releaseKeys(newest)) assert.ok(ux.includes(`| \`${k}\` | ${EN[k]} | ${FR[k]} | ${DE[k]} |`), `UX_SPEC has no row for ${k}`);
  const [after] = releaseKeys({ v: newest.v, lines: newest.lines + 1 }).slice(-1);
  for (const D of [EN, FR, DE]) assert.equal(D[after], undefined, `${after}: release-log.js says ${newest.lines} lines`);
});

// the Android app has its own number, raised only with a new APK (android/): the one place that pins it
test('the Android app is 1.8.1', () => {
  const gradle = readFileSync(new URL('../android/app/build.gradle.kts', import.meta.url), 'utf8');
  assert.match(gradle, /versionCode = 11\r?\n\s+versionName = "1\.8\.1"/);
});

test('without the bike: the setting, the same tabs (4.0 five), Today first; the first start asks nothing about it', () => {
  assert.equal(mergeSettings({}).activities.bike, true, 'a bike unless switched off');
  assert.equal(mergeSettings({ activities: { bike: false } }).activities.bike, false);
  assert.equal(mergeSettings({ activities: { bike: 'no' } }).activities.bike, true);
  const off = mergeSettings({ activities: { bike: false } });
  assert.deepEqual(app.tabsFor(off).map((x) => x.id), ['today', 'train', 'nutrition', 'body', 'friends'], '4.0: the same five tabs (4.15: Friends)');
  assert.equal(app.tabsFor(mergeSettings({})), app.TABS);
  assert.equal(app.defaultRoute(off), '#/today');
  assert.equal(app.defaultRoute(null), '#/today', '4.0 (D61): Today is the start page with the bike too');
  assert.equal(app.usesBike(undefined), true);
  assert.ok(!SETUP_STEPS.some((s) => /bike|connect|demo/.test(s)), '4.0.1 (D63), 4.9 (D72): no screen about a bike');
});

// 4.15 (ARCHITECTURE §10 D79, UX §7.87): Friends in the bar, Progress on Today — the fifth tab by the age, the tab the bar
// lights, Back from Progress, the Progress tile, the walkthrough's step, the search's paths, and the newest release's pins.
// Everybody here is made up. Run: node --test tests/friends-tab-4-15.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as app from '../js/app.js';
import { friendsTab } from '../js/core/main-tabs.js';
import { TODAY_TILES } from '../js/core/health-settings.js';
import { FIRST_TOUR } from '../js/core/tours.js';
import { TAB_PAGES, tabOfFeature } from '../js/ui/search-index.js';
import { FEATURES } from '../js/core/feature-map.js';
import { TILES } from '../js/ui/tiles/index.js';
import { RELEASES } from '../js/ui/release-log.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const NOW = new Date(2026, 11, 15, 12).getTime();
const ADULT = { profile: { birthDate: '1990-05-01' } };
const TEEN = { profile: { birthDate: '2009-06-01' } };   // 17
const CHILD = { profile: { birthDate: '2012-02-03' } };   // 14

test('the fifth tab: Friends from 16 and while the age is not known, Progress under 16', () => {
  for (const s of [ADULT, TEEN, {}, null]) assert.equal(friendsTab(s, NOW), true);
  assert.equal(friendsTab(CHILD, NOW), false);
  assert.deepEqual(app.tabsFor(ADULT).map((x) => x.id), ['today', 'train', 'nutrition', 'body', 'friends']);
  assert.deepEqual(app.tabsFor(CHILD).map((x) => x.id), ['today', 'train', 'nutrition', 'body', 'progress']);
  assert.deepEqual(app.TABS.slice(0, 4), app.TABS_YOUNG.slice(0, 4));
  assert.ok(Object.isFrozen(app.TABS_YOUNG) && app.TABS_YOUNG.every(Object.isFrozen));
});

test('the bar lights Today on Progress and its pages beside Friends, Progress under 16; Back from Progress goes to Today', () => {
  for (const route of ['progress', 'detail', 'stats', 'badges', 'year', 'history']) {
    assert.equal(app.tabFor(route), '#/progress', `${route}: owned by Progress`);
    assert.equal(app.litTab(route, null, ADULT), '#/today', route);
    assert.equal(app.litTab(route, null, CHILD), '#/progress', route);
  }
  assert.equal(app.litTab('friends', null, ADULT), '#/friends');
  assert.equal(app.litTab('food', null, ADULT), '#/food');
  assert.equal(app.litTab('settings', null, ADULT), null);
  assert.equal(app.parentHash({ route: 'progress', query: {} }), '#/today');
  assert.equal(app.parentHash({ route: 'progress', query: { type: 'ride' } }), '#/progress');
  assert.equal(app.parentHash({ route: 'friends', query: { tab: 'people' } }), '#/friends');
});

test('the Progress tile: in Move right after the week, the month\'s minutes towards gold, the next medal, a check at gold', () => {
  assert.deepEqual(TODAY_TILES.slice(0, 2), ['week', 'progress']);
  const tile = TILES.progress;
  assert.equal(tile.group, 'move');
  assert.equal(tile.href, '#/progress');
  const empty = tile.data({ settings: {} }, { now: NOW, records: [] });
  assert.equal(empty.value, '0');
  assert.equal(empty.share, 0);
  assert.equal(empty.done, false);
  assert.match(empty.sub, /bronze/);
  const ride = (day, min) => ({ id: `r${day}`, startedAt: new Date(2026, 11, day, 18).getTime(), source: 'bike',
    summary: { movingSec: min * 60, distanceM: 5000 } });
  const lots = tile.data({ settings: {} }, { now: NOW, records: [ride(2, 400), ride(9, 300)] });   // the starter's gold is 600
  assert.equal(lots.value, '700');
  assert.equal(lots.share, 1);
  assert.equal(lots.done, true);
  assert.equal(tile.data({ settings: {} }, { now: NOW, records: null }).value, '0', 'records not read yet');
});

test('the first walkthrough: the Friends tab after Body; under 16 the Progress tab instead; seven steps at most', () => {
  const at = FIRST_TOUR.findIndex((s) => s.id === 'friends');
  assert.equal(FIRST_TOUR[at - 1].id, 'body');
  assert.deepEqual([FIRST_TOUR[at].page, FIRST_TOUR[at].at], ['today', ['#tabs a[href="#/friends"]']]);
  const young = FIRST_TOUR[at + 1];
  assert.deepEqual([young.id, young.page, young.instead, young.at], ['progress', 'today', 'friends', ['#tabs a[href="#/progress"]']]);
  assert.ok(FIRST_TOUR.filter((s) => !s.instead).length <= 7);
});

test('the search says Friends › for friends\' places, Progress › for Progress\'s', () => {
  assert.deepEqual(TAB_PAGES.friends, { href: '#/friends', label: 'soc.title' });
  for (const f of FEATURES.filter((x) => x.group === 'friends')) assert.equal(tabOfFeature(f), 'friends', f.id);
  assert.equal(tabOfFeature(FEATURES.find((x) => x.id === 'history')), 'progress');
});

test('index.html: Progress and Friends both in the bar (one is hidden); the count\'s style; the Friends page is a tab\'s page', () => {
  const nav = read('index.html').split('<nav id="tabs"')[1].split('</nav>')[0];
  assert.deepEqual([...nav.matchAll(/href="(#\/[a-z]+)"/g)].map((m) => m[1]).slice(-2), ['#/progress', '#/friends']);
  assert.match(read('css/social.css'), /\.tab__count \{/);
  const friends = read('js/ui/views/friends.js');
  assert.match(friends, /pageHead\(ctx, \{ title: t\('soc.title'\)/);
  assert.doesNotMatch(friends, /common\.back/, 'no back arrow on a tab\'s page');
  assert.match(read('js/ui/views/history.js'), /friendsTab\(this\.ctx\.settings\)/);
});

test('4.15.0, the newest release: its line, the numbers, the new files offline; the Android app stays 1.7.0', () => {
  assert.deepEqual(RELEASES[0], { v: '4.15.0', day: '2026-12-15', lines: 1 });
  assert.equal(RELEASES[1].v, '4.14.0');
  for (const D of [EN, FR, DE]) {
    assert.ok(D['rel.r4150.1'] && D['tour.first.friends'] && D['tour.first.friends.s']);
    assert.equal(D['rel.r4150.2'], undefined);
  }
  const ux = read('docs/UX_SPEC.md');
  assert.ok(ux.includes(`| \`rel.r4150.1\` | ${EN['rel.r4150.1']} | ${FR['rel.r4150.1']} | ${DE['rel.r4150.1']} |`), 'UX §9.80');
  assert.match(read('js/app.js'), /APP_VERSION = '4\.15\.0'/);
  assert.match(read('sw.js'), /const VERSION = '4\.15\.0'/);
  for (const f of ['js/core/main-tabs.js', 'js/ui/tiles/progress-tile.js']) {
    assert.ok(read('sw.js').includes(`'./${f}'`), `${f}: in the precache`);
    assert.doesNotMatch(read(f), /\r/, `${f}: LF`);
  }
  assert.match(read('android/app/build.gradle.kts'), /versionCode = 9\n\s+versionName = "1\.7\.0"/);
});

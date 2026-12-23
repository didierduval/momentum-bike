// Unit tests for the pure helpers of js/app.js (route parsing, the active-ride redirect rule, history depth, snapshot
// cadence, the short-ride rule, the resume window, cue rendering and announcements, connection cue kinds, wake / lock
// policy, dev flags) plus sw.js run in a sandbox (precache list vs the files on disk, install / activate / fetch
// behaviour, own-cache cleanup, version; 1.0.1: downloads as <path>?v=<VERSION> stored under the plain URLs, a stale
// CDN edge, all-or-nothing storing) and manifest.webmanifest against CONTRACT_CHANGES §10. Run: npm test.
import { STRINGS as EN_DICT } from '../js/i18n/en.js';
import { STRINGS as FR_DICT } from '../js/i18n/fr.js';
import { STRINGS as DE_DICT } from '../js/i18n/de.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import * as app from '../js/app.js';
import { t } from '../js/ui/strings.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

// ---- routes ---------------------------------------------------------------------------------------------------------

test('parseRoute: every route of UX §3.2', () => {
  const cases = [
    // 4.0 (D61): the bare address opens Today (3.0: Train, #/workouts); #/ride is the Bike page
    ['', { route: 'today', view: 'today', id: null, query: {}, unknown: false }],
    ['#', { route: 'today', view: 'today', id: null, query: {}, unknown: false }],
    ['#/', { route: 'today', view: 'today', id: null, query: {}, unknown: false }],
    ['#/water?add=1', { route: 'water', view: 'water', id: null, query: { add: '1' }, unknown: false }],
    ['#/ride', { route: 'ride', view: 'ride', id: null, query: {}, unknown: false }],
    ['#/ride?go=1', { route: 'ride', view: 'ride', id: null, query: { go: '1' }, unknown: false }],
    ['#/ride/r1700000000000', { route: 'detail', view: 'detail', id: 'r1700000000000', query: {}, unknown: false }],
    ['#/ride/r17?new=1', { route: 'summary', view: 'detail', id: 'r17', query: { new: '1' }, unknown: false }],
    ['#/ride/r17?new=0', { route: 'detail', view: 'detail', id: 'r17', query: { new: '0' }, unknown: false }],
    ['#/history', { route: 'history', view: 'history', id: null, query: {}, unknown: false }],
    ['#/progress', { route: 'progress', view: 'progress', id: null, query: {}, unknown: false }],
    ['#/settings', { route: 'settings', view: 'settings', id: null, query: {}, unknown: false }],
    ['#/diagnostics', { route: 'diagnostics', view: 'diagnostics', id: null, query: {}, unknown: false }],
    ['#history', { route: 'history', view: 'history', id: null, query: {}, unknown: false }],
    ['#/stats', { route: 'stats', view: 'stats', id: null, query: {}, unknown: false }],   // 3.0: the stats pages
    ['#/stats?only=records', { route: 'stats', view: 'stats', id: null, query: { only: 'records' }, unknown: false }],
  ];
  for (const [hash, want] of cases) assert.deepEqual(app.parseRoute(hash), want, hash);
});

test('parseRoute: unknown hashes, encoded ids and hostile query keys', () => {
  for (const hash of ['#/nope', '#/history/extra', '#/ride/a/b', '#/ride/%E0%A4%A']) {
    const r = app.parseRoute(hash);
    assert.equal(r.route, 'today', hash);   // 4.0: unknown → Today
    assert.equal(r.unknown, true, hash);
    assert.deepEqual(r.query, {}, hash);
  }
  assert.equal(app.parseRoute('#/ride/a%20b').id, 'a b');
  const r = app.parseRoute('#/ride?__proto__=x&go=1&go=2');
  assert.deepEqual(r.query, { go: '1' });
  assert.equal(Object.getPrototypeOf(r.query), Object.prototype);
  assert.equal(app.parseRoute(null).route, 'today');
});

test('routeHash: canonical round trip', () => {
  for (const hash of ['#/ride', '#/ride?go=1', '#/ride/r17', '#/ride/r17?new=1', '#/history', '#/progress',
    '#/settings', '#/diagnostics', '#/workouts', '#/stats', '#/stats?only=fitness', '#/today', '#/food', '#/water?add=1',
    '#/fasting', '#/supplements', '#/measures', '#/height', '#/coach']) {
    assert.equal(app.routeHash(app.parseRoute(hash)), hash);
  }
  assert.equal(app.routeHash(app.parseRoute('')), '#/today');   // 4.0 (D61): Today
  assert.equal(app.routeHash(app.parseRoute('#/nope?x=1')), '#/today');
  assert.equal(app.routeHash(app.parseRoute('#/ride/a%20b')), '#/ride/a%20b');
  assert.equal(app.routeHash(null), '#/today');
});

test('sameRoute compares view, id and query (order-insensitive)', () => {
  const p = app.parseRoute;
  assert.equal(app.sameRoute(p('#/ride/r1'), p('#/ride/r1')), true);
  assert.equal(app.sameRoute(p('#/ride/r1'), p('#/ride/r1?new=1')), false);
  assert.equal(app.sameRoute(p('#/ride/r1'), p('#/ride/r2')), false);
  assert.equal(app.sameRoute(p('#/ride?a=1&b=2'), p('#/ride?b=2&a=1')), true);
  assert.equal(app.sameRoute(p('#/ride?go=1'), p('#/ride')), false);
  assert.equal(app.sameRoute(null, p('#/ride')), false);
});

test('redirectFor: an active ride pins every route except the ride and diagnostics', () => {
  const p = app.parseRoute;
  for (const hash of ['#/history', '#/progress', '#/settings', '#/ride/r1', '#/ride/r1?new=1', '#/stats']) {
    assert.equal(app.redirectFor(p(hash), { rideActive: true }), '#/ride', hash);
  }
  for (const hash of ['#/progress', '#/settings', '#/ride/r1', '#/ride/r1?new=1', '#/stats', '#/workouts', '#/ride']) {
    assert.equal(app.redirectFor(p(hash), { rideActive: false }), null, hash);
  }
  // 3.0 (D46): History is part of the Progress tab — its address goes there, its filter with it
  assert.equal(app.redirectFor(p('#/history'), { rideActive: false }), '#/progress');
  assert.equal(app.redirectFor(p('#/history?type=rides')), '#/progress?type=rides');
  assert.equal(app.redirectFor(p('#/ride'), { rideActive: true }), null);
  // 3.10: the Start ride shortcut during a ride: the live ride as it is (the same route, so it is not mounted again)
  assert.equal(app.redirectFor(p('#/ride?go=1'), { rideActive: true }), '#/ride');
  assert.equal(app.sameRoute(p(app.redirectFor(p('#/ride?go=1'), { rideActive: true })), p('#/ride')), true);
  assert.equal(app.redirectFor(p('#/ride?go=1'), { pin: '#/train' }), '#/train');
  assert.equal(app.redirectFor(p('#/ride?go=1'), { rideActive: false }), null, 'nothing live: the ride home');
  assert.equal(app.redirectFor(p('#/diagnostics'), { rideActive: true }), null);
  assert.equal(app.redirectFor(p('#/what'), { rideActive: false }), '#/today');
  assert.equal(app.redirectFor(null), '#/today');
});

test('tabFor and parentHash', () => {
  assert.equal(app.tabFor('ride'), '#/workouts', '3.0: the Bike page belongs to Train');
  assert.equal(app.tabFor('detail'), '#/progress', '3.0: a ride belongs to Progress');
  assert.equal(app.tabFor('stats'), '#/progress');
  assert.equal(app.tabFor('history'), '#/progress');
  assert.equal(app.tabFor('diagnostics'), null, '4.0: Settings is the gear, no tab');
  for (const r of ['food', 'water', 'fasting', 'supplements']) assert.equal(app.tabFor(r), '#/food', r);
  for (const r of ['weight', 'measures', 'height']) assert.equal(app.tabFor(r), '#/weight', r);
  for (const r of ['today', 'coach']) assert.equal(app.tabFor(r), '#/today', r);
  assert.equal(app.tabFor('summary'), null);
  assert.equal(app.tabFor('toString'), null);
  const p = app.parseRoute;
  assert.equal(app.parentHash(p('#/ride/r1')), '#/progress');
  assert.equal(app.parentHash(p('#/stats?only=records')), '#/progress');
  assert.equal(app.parentHash(p('#/diagnostics')), '#/settings?section=devices');   // 2.1: its page of the hub
  assert.equal(app.parentHash(p('#/diagnostics'), { rideActive: true }), '#/ride');
  assert.equal(app.parentHash(p('#/ride/r1?new=1')), '#/ride', 'a summary goes back to the Bike page');
  assert.equal(app.parentHash(p('#/ride')), '#/workouts', '3.0: the Bike page goes back to Train');
  assert.equal(app.parentHash(null), '#/workouts');
  assert.equal(app.parentHash(p('#/water?add=1')), '#/water', '4.0: a tracker\'s sheet goes back to its page');
  for (const hash of ['#/water', '#/weight', '#/measures', '#/height', '#/coach', '#/settings']) assert.equal(app.parentHash(p(hash)), '#/today', hash);
});

// ---- 2.0 routes and tabs (UX §3.2, §3.5, PLAN §3.11, §4.1, ARCHITECTURE §10 D36, D39) ---------------------------------

test('2.0 routes: #/workouts (+ its sub-lists), the two-segment #/workout/<id>, #/train', () => {
  const p = app.parseRoute;
  assert.deepEqual(p('#/workouts'), { route: 'workouts', view: 'workouts', id: null, query: {}, unknown: false });
  assert.deepEqual(p('#/workouts?section=exercises'),
    { route: 'workouts', view: 'workouts', id: null, query: { section: 'exercises' }, unknown: false });
  assert.deepEqual(p('#/workouts?ex=push-up'), { route: 'workouts', view: 'workouts', id: null, query: { ex: 'push-up' },
    unknown: false });
  assert.deepEqual(p('#/workout/st-7min'), { route: 'workout', view: 'workout', id: 'st-7min', query: {}, unknown: false });
  assert.deepEqual(p('#/train'), { route: 'train', view: 'train', id: null, query: {}, unknown: false });
  for (const hash of ['#/workout', '#/workout/a/b', '#/workouts/x', '#/train/x', '#/workout/%E0%A4%A']) {
    assert.equal(p(hash).unknown, true, hash);
  }
  for (const hash of ['#/workouts', '#/workouts?section=mine', '#/workout/st-7min', '#/workout/sw-l3k9q2', '#/train']) {
    assert.equal(app.routeHash(p(hash)), hash);
  }
  assert.equal(app.routeHash(p('#/workout/a%20b')), '#/workout/a%20b');
  for (const r of ['workouts', 'workout', 'train']) assert.ok(app.ROUTES.includes(r), r);
  assert.equal(app.tabFor('workouts'), '#/workouts');
  assert.equal(app.tabFor('workout'), '#/workouts');
  assert.equal(app.tabFor('train'), null);
  assert.equal(app.parentHash(p('#/workout/st-7min')), '#/workouts');
  assert.equal(app.parentHash(p('#/workouts?section=exercises')), '#/workouts', 'a sub-list goes to the tab\'s root');
  assert.equal(app.parentHash(p('#/workouts')), '#/workouts', '3.0: the start page itself');
  assert.equal(app.parentHash(p('#/train')), '#/workouts');
  assert.equal(app.parentHash(p('#/workout/st-7min'), { pin: '#/train' }), '#/train');
});

test('2.0 pins: pinRoute, activityKind, and redirectFor / parentHash with a pin (rideActive stays an alias)', () => {
  assert.equal(app.pinRoute({ rideState: 'riding' }), '#/ride');
  assert.equal(app.pinRoute({ rideState: 'paused', strengthState: 'running' }), '#/ride');
  assert.equal(app.pinRoute({ strengthState: 'running' }), '#/train');
  assert.equal(app.pinRoute({ strengthState: 'paused' }), '#/train');
  assert.equal(app.pinRoute({ comboPhase: 'part', partKind: 'bike' }), '#/ride', '2.4: an armed bike part');
  assert.equal(app.pinRoute({ comboPhase: 'transition' }), '#/train');
  assert.equal(app.pinRoute({ comboPhase: 'ready' }), '#/train');
  for (const s of [{}, { rideState: 'idle' }, { rideState: 'finished', strengthState: 'finished' }, { comboPhase: 'done' }]) {
    assert.equal(app.pinRoute(s), null, JSON.stringify(s));
  }
  assert.equal(app.pinRoute(), null);
  assert.equal(app.activityKind({ rideState: 'riding' }), 'ride');
  assert.equal(app.activityKind({ strengthState: 'paused' }), 'strength');
  assert.equal(app.activityKind({ comboActive: true }), 'combo');
  assert.equal(app.activityKind({ rideState: 'idle', strengthState: 'idle' }), null);
  assert.equal(app.activityKind(), null);
  const p = app.parseRoute;
  for (const hash of ['#/history', '#/ride', '#/workouts', '#/workout/st-7min', '#/ride/r1', '#/settings']) {
    assert.equal(app.redirectFor(p(hash), { pin: '#/train' }), '#/train', hash);
  }
  assert.equal(app.redirectFor(p('#/train'), { pin: '#/train' }), null);
  assert.equal(app.redirectFor(p('#/diagnostics'), { pin: '#/train' }), null);
  assert.equal(app.redirectFor(p('#/train'), { rideActive: true }), '#/ride');
  assert.equal(app.redirectFor(p('#/train'), { pin: null }), null, 'no pin: the player shows whatever it has');
  assert.equal(app.redirectFor(p('#/workouts'), { pin: '#/ride' }), '#/ride');
  assert.equal(app.parentHash(p('#/diagnostics'), { pin: '#/train' }), '#/train');
});

test('4.0 tabs: Today · Train · Nutrition · Body · Friends (4.15; under 16 Progress) — TABS, tabsFor, index.html, labels and icons', () => {
  assert.deepEqual(app.TABS.map((x) => x.href), ['#/today', '#/workouts', '#/food', '#/weight', '#/friends']);
  assert.deepEqual(app.TABS.map((x) => x.label), ['today.tab.today', 'today.tab.train', 'today.tab.nutrition', 'today.tab.body',
    'soc.title']);
  assert.equal(app.tabsFor({}), app.TABS, '3.0: the same tabs with or without the bike');
  assert.equal(app.tabsFor(null), app.TABS);
  assert.deepEqual(app.tabsFor({ activities: { bike: false } }), app.TABS);
  assert.equal(app.defaultRoute({}), '#/today');
  assert.equal(app.defaultRoute({ activities: { bike: false } }), '#/today');
  assert.ok(Object.isFrozen(app.TABS) && app.TABS.every(Object.isFrozen));
  const index = readFileSync(join(ROOT, 'index.html'), 'utf8');
  const nav = index.slice(index.indexOf('<nav id="tabs"'), index.indexOf('</nav>'));
  const links = [...nav.matchAll(/<a class="tab" href="(#\/[a-z]+)"[^>]*>\s*<span class="tab__ic"><svg class="ic" aria-hidden="true"><use href="#i-([a-z-]+)"\/><\/svg><\/span>\s*<span class="tab__label">([^<]+)<\/span><\/a>/g)];
  const bar = [...app.TABS_YOUNG, app.TABS[4]];   // 4.15 (D79): Progress and Friends, one of them hidden
  assert.deepEqual(links.map((m) => m[1]), bar.map((x) => x.href), 'index.html holds the six links in order');
  assert.deepEqual(links.map((m) => m[2]), bar.map((x) => x.icon));
  assert.deepEqual(links.map((m) => m[3]), bar.map((x) => t(x.label)), 'first paint = the tab.* copy');
  for (const name of ['dumbbell', 'kettlebell', 'band', 'stretch', 'skip-forward', 'skip-back', 'search', ...app.TABS.map((x) => x.icon)]) {
    assert.match(index, new RegExp(`<symbol id="i-${name}" viewBox="0 0 24 24">`), name);
  }
  // 4.0: each 64 px cell at 320 px holds its label: 11 px text, about 11 characters (css/health.css)
  for (const dict of [EN_DICT, FR_DICT, DE_DICT]) {
    for (const tab of bar) assert.ok(dict[tab.label].length <= 11, `${tab.label}: ${dict[tab.label]}`);
  }
});

// ---- 2.1 routes (UX §3.2, §5.15, §7.40, PLAN §4.1, §5, ARCHITECTURE §10 D39) -----------------------------------------

test('2.1 routes: the two-segment #/edit/<id> — no tab, the bar hidden, Back to its workout page or the Workouts tab', () => {
  const p = app.parseRoute;
  assert.deepEqual(p('#/edit/sw-l3k9q2'), { route: 'edit', view: 'edit', id: 'sw-l3k9q2', query: {}, unknown: false });
  assert.deepEqual(p('#/edit/new?kind=strength&t=circuit'),
    { route: 'edit', view: 'edit', id: 'new', query: { kind: 'strength', t: 'circuit' }, unknown: false });
  for (const hash of ['#/edit', '#/edit/a/b', '#/edit/%E0%A4%A']) assert.equal(p(hash).unknown, true, hash);
  for (const hash of ['#/edit/sw-l3k9q2', '#/edit/new?kind=strength&t=sets', '#/edit/new?kind=strength&t=circuit&from=st-legs']) {
    assert.equal(app.routeHash(p(hash)), hash);
  }
  assert.equal(app.routeHash(p('#/edit/a%20b')), '#/edit/a%20b');
  assert.ok(app.ROUTES.includes('edit'));
  assert.equal(app.tabFor('edit'), null, 'no tab is current in the editor');
  assert.equal(app.parentHash(p('#/edit/sw-l3k9q2')), '#/workout/sw-l3k9q2', 'Back: its workout page');
  assert.equal(app.parentHash(p('#/edit/new?kind=strength&t=circuit')), '#/workouts', 'a new workout: the tab');
  assert.equal(app.parentHash(p('#/edit/new?kind=strength&t=sets&from=st-legs')), '#/workout/st-legs',
    '"Copy to my workouts": the library workout it copies');
  assert.equal(app.parentHash(p('#/edit/sw-l3k9q2'), { pin: '#/train' }), '#/train', 'a live workout pins');
  assert.equal(app.redirectFor(p('#/edit/sw-l3k9q2'), { pin: '#/train' }), '#/train');
  assert.equal(app.redirectFor(p('#/edit/sw-l3k9q2'), { rideActive: true }), '#/ride');
  assert.equal(app.redirectFor(p('#/edit/sw-l3k9q2')), null);
  assert.equal(app.tabTap(p('#/edit/sw-l3k9q2'), '#/workouts'), 'go');
  // the bar hides on the route, like #/train (css/app.css, outside its comments)
  const css = readFileSync(join(ROOT, 'css', 'app.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.match(css, /\nhtml\[data-route="edit"\] \.tabbar \{ display: none; \}/);
});

test('2.1 Settings hub routes: every page\'s parent is the hub, #/diagnostics goes back to Bike & heart-rate strap', () => {
  const p = app.parseRoute;
  for (const key of ['profile', 'goals', 'ride', 'strength', 'general', 'appearance', 'sound', 'devices', 'data',
    'about', 'you', 'riding', 'alerts', 'bike', 'strap', 'app']) {   // the ten pages and the 1.x aliases (PLAN §5)
    const r = p(`#/settings?section=${key}`);
    assert.equal(r.route, 'settings', key);
    assert.equal(app.parentHash(r), '#/settings', key);
    assert.equal(app.tabFor(r.route), null, '4.0: no tab');
  }
  assert.equal(app.parentHash(p('#/settings?open=ftp')), '#/settings', 'a deep link\'s page too');
  assert.equal(app.parentHash(p('#/settings')), '#/today', 'the hub itself goes to the start page');
  assert.equal(app.tabTap(p('#/settings'), '#/settings'), 'scroll');
  assert.equal(app.parentHash(p('#/diagnostics')), '#/settings?section=devices');
  assert.equal(app.parentHash(p('#/settings?section=goals'), { pin: '#/ride' }), '#/ride', 'a live ride pins');
  assert.equal(app.routeHash(p('#/settings?section=devices')), '#/settings?section=devices');
});

test('2.0 tab taps (D39): the tab\'s root scrolls to the top; a sub-page or query of it, or another tab, goes there', () => {
  const p = app.parseRoute;
  assert.equal(app.tabTap(p('#/workouts'), '#/workouts'), 'scroll');
  assert.equal(app.tabTap(p('#/workouts?section=exercises'), '#/workouts'), 'go');
  assert.equal(app.tabTap(p('#/workout/st-7min'), '#/workouts'), 'go');
  assert.equal(app.tabTap(p('#/history'), '#/history'), 'scroll');
  assert.equal(app.tabTap(p('#/ride/r1'), '#/history'), 'go');
  assert.equal(app.tabTap(p('#/badges'), '#/progress'), 'go');
  assert.equal(app.tabTap(p('#/settings'), '#/progress'), 'go');
  assert.equal(app.tabTap(null, '#/ride'), 'go');
});

test('history depth: stamped entries, fresh entries and foreign (overlay / guard) entries', () => {
  assert.equal(app.nextDepth({ mDepth: 3 }, 7), 3);
  assert.equal(app.nextDepth(null, 2), 3);
  assert.equal(app.nextDepth(undefined, -4), 1);
  assert.equal(app.nextDepth({ overlay: 'ov-1' }, 2), 2);
  assert.equal(app.isForeignState({ overlay: 'ov-1' }), true);
  assert.equal(app.isForeignState({ guard: true }), true);
  assert.equal(app.isForeignState({ mDepth: 0 }), false);
  assert.equal(app.isForeignState(null), false);
});

// ---- ride rules -------------------------------------------------------------------------------------------------------

test('rideAttr maps the recorder state to <html data-ride>', () => {
  assert.equal(app.rideAttr('riding'), 'riding');
  assert.equal(app.rideAttr('paused'), 'paused');
  assert.equal(app.rideAttr('finished'), 'idle');
  assert.equal(app.rideAttr('idle'), 'idle');
  assert.equal(app.rideAttr(undefined), 'idle');
});

test('isShortRide: moving < 60 s or distance < 200 m (UX §5.3 item 3)', () => {
  assert.equal(app.isShortRide({ movingSec: 59, distanceM: 5000 }), true);
  assert.equal(app.isShortRide({ movingSec: 60, distanceM: 200 }), false);
  assert.equal(app.isShortRide({ movingSec: 600, distanceM: 199.9 }), true);
  assert.equal(app.isShortRide({ movingSec: 600, distanceM: null }), false);
  assert.equal(app.isShortRide({ movingSec: null, distanceM: 1000 }), true);
  assert.equal(app.isShortRide(null), true);
  assert.deepEqual(app.SHORT_RIDE, { movingSec: 60, distanceM: 200 });
});

test('snapshotDue: every 5 s (D8), at once when never written or the clock went back', () => {
  assert.equal(app.TIMING.snapshotMs, 5000);
  assert.equal(app.TIMING.tickMs, 250);
  assert.equal(app.snapshotDue(10_000, 0), true);
  assert.equal(app.snapshotDue(10_000, null), true);
  assert.equal(app.snapshotDue(10_000, 6000), false);
  assert.equal(app.snapshotDue(11_000, 6000), true);
  assert.equal(app.snapshotDue(5000, 6000), true);
  assert.equal(app.snapshotDue(NaN, 6000), false);
});

test('resumeLeftMs: the 300 s Resume-ride window', () => {
  assert.equal(app.resumeLeftMs(1_000_000, 1_000_000), 300_000);
  assert.equal(app.resumeLeftMs(1_000_000, 1_000_000 + 9_000), 291_000);
  assert.equal(app.resumeLeftMs(1_000_000, 1_000_000 + 300_000), 0);
  assert.equal(app.resumeLeftMs(1_000_000, 900_000), 300_000);
  assert.equal(app.resumeLeftMs(null, 1), 0);
});

const ride = (id, startedAt, movingSec, source = 'bike') => ({ id, startedAt, source, summary: { movingSec } });

test('weekBaseSec: moving seconds of the ISO week of the start, demo rides and the ride itself excluded', () => {
  const wed = new Date(2026, 10, 25, 18, 0).getTime();   // Wednesday 25 Nov 2026
  const rides = [
    ride('a', new Date(2026, 10, 23, 7, 0).getTime(), 1200),         // Monday, same week
    ride('b', new Date(2026, 10, 22, 20, 0).getTime(), 3000),        // Sunday before: previous week
    ride('c', new Date(2026, 10, 24, 12, 0).getTime(), 600, 'sim'),  // demo
    ride('d', new Date(2026, 10, 25, 7, 0).getTime(), 900),
    ride(`r${wed}`, wed, 450),
    { id: 'x', startedAt: 'bad' },
    null,
  ];
  assert.equal(app.weekBaseSec(rides, wed, { excludeId: `r${wed}` }), 2100);
  assert.equal(app.weekBaseSec(rides, wed), 2550);
  assert.equal(app.weekBaseSec(null, wed), 0);
  assert.equal(app.weekBaseSec(rides, null), 0);
});

test('cueConfigFor: ride context for CueEngine.configure()', () => {
  const start = new Date(2026, 10, 25, 18, 0).getTime();
  const settings = { units: 'imperial', feedback: { voiceEvery: 'km' }, goals: { weeklyMinutes: 30 } };
  const rides = [ride('a', new Date(2026, 10, 23, 7, 0).getTime(), 1800)];
  const snap = { startedAt: start, goal: { type: 'time', value: 1800, zone: null }, ftp: 200, source: 'bike',
    sources: { power: 'estimate' } };
  assert.deepEqual(app.cueConfigFor(snap, settings, rides), {
    goal: { type: 'time', value: 1800, zone: null }, ftp: 200, units: 'imperial', voiceEvery: 'km',
    weekBaseSec: 1800, weeklyGoalSec: 1800, weekMetAtStart: true, demo: false, estimated: true,
  });
  const demo = app.cueConfigFor({ ...snap, source: 'sim', sources: { power: 'bike' } }, {}, [], start);
  assert.equal(demo.demo, true);
  assert.equal(demo.estimated, false);
  assert.equal(demo.units, 'metric');
  assert.equal(demo.weeklyGoalSec, 9000);
  assert.equal(demo.weekMetAtStart, false);
  const none = app.cueConfigFor(null, null, null, start);
  assert.equal(none.goal, null);
  assert.equal(none.ftp, null);
});

// ---- connections, wake lock, touch lock --------------------------------------------------------------------------------

test('bikeCueFor: connected / back / lost / quiet', () => {
  const f = app.bikeCueFor;
  assert.equal(f({ was: 'connecting', state: 'connected', intent: 'user' }), 'bike-connected');
  assert.equal(f({ was: 'connecting', state: 'connected', intent: 'user', rideActive: true }), 'bike-back');
  assert.equal(f({ was: 'reconnecting', state: 'connected' }), 'bike-back');
  assert.equal(f({ was: 'connecting', state: 'connected', intent: null }), 'bike-back');
  assert.equal(f({ was: 'connecting', state: 'connected', intent: 'quiet' }), null);
  assert.equal(f({ was: 'connected', state: 'reconnecting' }), 'bike-lost');
  assert.equal(f({ was: 'connected', state: 'disconnected' }), null);
  assert.equal(f({ was: 'connected', state: 'connected' }), null);
  assert.equal(f({ was: 'idle', state: 'requesting', intent: 'user' }), null);
  assert.equal(f(), null);
});

test('strapCueFor: automatic drops and returns only', () => {
  assert.equal(app.strapCueFor('connected', 'reconnecting'), 'strap-lost');
  assert.equal(app.strapCueFor('reconnecting', 'connected'), 'strap-back');
  assert.equal(app.strapCueFor('connecting', 'connected'), null);
  assert.equal(app.strapCueFor('connected', 'disconnected'), null);
});

test('wantWakeLock follows UX §7.11', () => {
  const base = { keepAwake: true, rideActive: false, bikeConnected: false, route: 'ride' };
  assert.equal(app.wantWakeLock(base), false);
  assert.equal(app.wantWakeLock({ ...base, rideActive: true, route: 'diagnostics' }), true);
  assert.equal(app.wantWakeLock({ ...base, bikeConnected: true }), true);
  assert.equal(app.wantWakeLock({ ...base, bikeConnected: true, route: 'history' }), false);
  assert.equal(app.wantWakeLock({ ...base, keepAwake: false, rideActive: true }), false);
});

test('lockEngaged: only while riding (a pause suspends it)', () => {
  assert.equal(app.lockEngaged(true, 'riding'), true);
  assert.equal(app.lockEngaged(true, 'paused'), false);
  assert.equal(app.lockEngaged(false, 'riding'), false);
  assert.equal(app.lockEngaged(true, 'finished'), false);
});

// ---- cues -----------------------------------------------------------------------------------------------------------------

test('cueToastText renders the toast key with the rider units', () => {
  const lapCue = { kind: 'lap', toast: { key: 'cue.lap', params: { n: 2, time: { sec: 600 }, watts: 172,
    delta: { signed: 6 }, rpm: 85, bpm: 141 }, kind: 'lap' } };
  assert.equal(app.cueToastText(lapCue, t), 'Lap 2 · 10:00 · 172 W (+6) · 85 rpm · 141 bpm');
  assert.equal(app.cueToastText({ kind: 'last', toast: { key: 'cue.lastKm', params: { n: 1 } } }, t, 'imperial'),
    '1 mi to go.');
  assert.equal(app.cueToastText({ kind: 'connected', toast: { key: 'toast.connected', params: {} } }, t),
    'Connected — start pedalling');
  assert.equal(app.cueToastText({ kind: 'pause', toast: null }, t), null);
  assert.equal(app.cueToastText({ kind: 'x', toast: { key: 'no.such.key' } }, t), null);
  assert.equal(app.cueToastText(null, t), null);
});

test('cueAnnouncement: #sr-live events only (UX §9.13)', () => {
  const a = (cue) => app.cueAnnouncement(cue, t);
  assert.equal(a({ kind: 'start' }), 'Ride started');
  assert.equal(a({ kind: 'pause', reason: 'auto' }), 'Ride paused automatically');
  assert.equal(a({ kind: 'pause', reason: 'manual' }), 'Ride paused');
  assert.equal(a({ kind: 'resume' }), 'Ride resumed');
  assert.equal(a({ kind: 'lap', toast: { params: { n: 2, time: { sec: 600 }, watts: 172 } } }),
    'Lap 3 started. Last lap 10:00, 172 watts.');
  assert.equal(a({ kind: 'lap', toast: { params: { n: 1 } } }), 'Lap 2 started.');
  assert.equal(a({ kind: 'bike-lost' }), 'Bike disconnected. Your ride is safe.');
  assert.equal(a({ kind: 'bike-back' }), 'Bike reconnected');
  assert.equal(a({ kind: 'goal' }), 'Goal complete');
  assert.equal(a({ kind: 'saved' }), 'Ride saved');
  assert.equal(a({ kind: 'pr', toast: { params: { window: { key: 'cue.window.300' }, watts: 231.4 } } }),
    'New personal best: 5-min, 231 W');
  assert.equal(a({ kind: 'pr', toast: { params: {} } }), null);
  for (const kind of ['half', 'last', 'week', 'above', 'below', 'nudge', 'periodic', 'connected', 'strap-lost']) {
    assert.equal(a({ kind }), null, kind);
  }
  assert.equal(a(null), null);
});

test('validSnapshot', () => {
  assert.equal(app.validSnapshot({ startedAt: 1, streams: { t: [] } }), true);
  assert.equal(app.validSnapshot({ startedAt: 1 }), false);
  assert.equal(app.validSnapshot({ streams: { t: [] } }), false);
  assert.equal(app.validSnapshot('x'), false);
  assert.equal(app.validSnapshot(null), false);
});

test('resumeCarry: keeps a typed name and notes, never the automatic name', () => {
  const auto = (startedAt, goal) => (goal?.type === 'zone' ? 'Tempo ride' : 'Night ride');
  const ride = { startedAt: 1000, goal: null, name: 'Night ride', notes: '' };
  assert.equal(app.resumeCarry(ride, auto), null);
  assert.deepEqual(app.resumeCarry({ ...ride, name: 'Hill reps' }, auto), { startedAt: 1000, name: 'Hill reps', notes: null });
  assert.deepEqual(app.resumeCarry({ ...ride, notes: 'legs ok' }, auto), { startedAt: 1000, name: null, notes: 'legs ok' });
  assert.equal(app.resumeCarry({ ...ride, name: 'Tempo ride', goal: { type: 'zone', zone: 3 } }, auto), null);
  assert.equal(app.resumeCarry({ ...ride, name: '   ', notes: '  ' }, auto), null);
  assert.equal(app.resumeCarry(null, auto), null);
  assert.equal(app.resumeCarry({ name: 'X' }, auto), null);
});

// ---- flags --------------------------------------------------------------------------------------------------------------

test('parseFlags: dev flags on dev hosts only, ?demo=1 anywhere', () => {
  assert.deepEqual(app.parseFlags('?nolock=1&db=dev-history&demo=1&sw=1', 'localhost'),
    { dev: true, nolock: true, db: 'dev-history', demo: true, sw: true });
  assert.deepEqual(app.parseFlags('?nolock=1&db=dev-history&demo=1&sw=1', 'user.github.io'),
    { dev: false, nolock: false, db: null, demo: true, sw: false });
  assert.equal(app.parseFlags('?db=../x', '127.0.0.1').db, null);
  assert.equal(app.parseFlags(`?db=${'a'.repeat(65)}`, 'localhost').db, null);
  assert.equal(app.parseFlags('', 'app.localhost').dev, true);
  assert.equal(app.parseFlags(undefined, undefined).dev, false);
  assert.equal(app.isDevHost('[::1]'), true);
  assert.equal(app.isDevHost('localhost.example.com'), false);
});

test('lockNameFor: one window per database (D3)', () => {
  assert.equal(app.LOCK_NAME, 'momentum-main');
  assert.equal(app.lockNameFor(null), 'momentum-main');
  assert.equal(app.lockNameFor('dev-a'), 'momentum-main:dev-a');
});

// ---- sw.js (run in a sandbox) -----------------------------------------------------------------------------------------

const SW_SOURCE = readFileSync(join(ROOT, 'sw.js'), 'utf8');
const SW_LOCATION = 'https://example.test/app/sw.js';

class FakeRequest {
  constructor(url, init = {}) {
    this.url = String(url);
    this.cache = init.cache ?? 'default';
    this.method = init.method ?? 'GET';
    this.mode = init.mode ?? 'cors';
  }
}

/**
 * A fake Response; reading its body (or a clone's) to the end calls `drained` once — the download is complete. A body
 * reads once (bodyUsed), as in a browser: Cache.put refuses a used one.
 */
const response = (body, { status = 200, type = 'basic', drained = null } = {}) => {
  let done = false;
  let used = false;
  const finish = () => { if (!done) { done = true; drained?.(); } };
  return {
    body, status, ok: status >= 200 && status < 300, type,
    get bodyUsed() { return used; },
    clone() { return response(body, { status, type, drained: finish }); },
    async arrayBuffer() {
      if (used) throw new TypeError('Body has already been used');
      used = true;
      finish();
      return new TextEncoder().encode(String(body)).buffer;
    },
  };
};

/**
 * Runs sw.js with fake self / caches / fetch; files: path under the scope → body (missing → 404). serve(url) may
 * answer instead (a URL object → body string, or undefined for the files map); failPutAt: the nth cache.put rejects.
 * sockets: an HTTP/1.1-style limit of open downloads — a download keeps its connection until its body is read to the
 * end, and a fetch beyond the limit waits for a free one.
 */
function loadSw({ files = {}, cacheNames = [], online = true, serve = null, failPutAt = 0, sockets = Infinity } = {}) {
  const listeners = {};
  const stores = new Map(cacheNames.map((name) => [name, new Map()]));
  const deleted = [];
  const fetched = [];
  const waits = [];   // 4.3.2: the pauses before the install asks again (they pass at once here)
  let puts = 0;
  let open = 0;
  const waiting = [];
  const release = () => { open -= 1; waiting.shift()?.(); };
  const connection = () => {   // a slot is taken at once (all downloads start in the same tick)
    if (open < sockets) { open += 1; return Promise.resolve(); }
    return new Promise((resolve) => waiting.push(() => { open += 1; resolve(); }));
  };
  const store = (name) => {
    if (!stores.has(name)) stores.set(name, new Map());
    return stores.get(name);
  };
  const keyOf = (req, ignoreSearch) => {
    const url = new URL(typeof req === 'string' ? req : req.url);
    if (ignoreSearch) url.search = '';
    return url.href;
  };
  const caches = {
    async open(name) {
      const m = store(name);
      return {
        async put(req, res) {
          puts += 1;
          if (puts === failPutAt) throw new Error('QuotaExceededError');
          if (res?.bodyUsed) throw new TypeError('Cache.put: the response body is already used');
          await res?.arrayBuffer?.();   // the cache reads the body, as a browser does
          m.set(keyOf(req), res);
        },
        async match(req) { return m.get(keyOf(req))?.clone(); },   // 4.22
      };
    },
    async keys() { return [...stores.keys()]; },
    async delete(name) { deleted.push(name); return stores.delete(name); },
    async match(req, opts = {}) {
      const names = opts.cacheName ? [opts.cacheName] : [...stores.keys()];
      for (const name of names) {
        const m = stores.get(name);
        if (!m) continue;
        for (const [key, res] of m) if (keyOf(key, opts.ignoreSearch) === keyOf(req, opts.ignoreSearch)) return res;
      }
      return undefined;
    },
  };
  const fetch = async (req) => {
    const url = new URL(typeof req === 'string' ? req : req.url);
    fetched.push({ url: url.href, cache: req.cache });
    if (!online) throw new TypeError('Failed to fetch');
    await connection();
    const custom = serve ? serve(url) : undefined;
    if (custom === null) { release(); throw new TypeError('Failed to fetch'); }   // 4.3.2: the connection is lost
    if (typeof custom === 'number') return response('busy', { status: custom, drained: release });
    if (typeof custom === 'string') return response(custom, { drained: release });
    const rel = url.pathname.replace(/^\/app\//, '');
    return Object.hasOwn(files, rel) ? response(files[rel], { drained: release })
      : response('not found', { status: 404, drained: release });
  };
  const self = {
    location: new URL(SW_LOCATION),
    addEventListener: (type, fn) => { listeners[type] = fn; },
    skipWaiting() { self.skipped = (self.skipped ?? 0) + 1; },
    clients: { claim: async () => { self.claimed = true; } },
  };
  const pause = (fn, ms) => { waits.push(ms); setImmediate(fn); };
  const Response = { error: () => ({ type: 'error', ok: false, status: 0 }) };
  const context = vm.createContext({ self, caches, fetch, Request: FakeRequest, Response, URL, setTimeout: pause, console: { warn() {}, log() {} } });
  vm.runInContext(SW_SOURCE, context, { filename: 'sw.js' });
  const get = (name) => vm.runInContext(name, context);
  return { listeners, stores, deleted, fetched, waits, self, get };
}

/** Dispatch a fake event; resolves with what waitUntil / respondWith received. */
async function dispatch(sw, type, extra = {}) {
  let waited = null;
  let responded = null;
  const event = { ...extra, waitUntil(p) { waited = p; }, respondWith(p) { responded = p; } };
  sw.listeners[type](event);
  return { waited: waited && (await waited.then(() => 'ok', (err) => err)), responded: responded && (await responded) };
}

const sw = loadSw();
const PRECACHE = Array.from(sw.get('PRECACHE'));
const CORE_FILES = Array.from(sw.get('CORE_FILES'));

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) out.push(...walk(rel));
    else out.push(rel);
  }
  return out;
}

test('sw.js: version and cache name match the app (D3)', () => {
  assert.equal(sw.get('VERSION'), app.APP_VERSION);
  assert.equal(sw.get('CACHE_PREFIX'), 'momentum-shell-');
  assert.equal(sw.get('CACHE_NAME'), `momentum-shell-${app.APP_VERSION}`);
  assert.equal(new Set(PRECACHE).size, PRECACHE.length, 'no duplicate precache entries');
  for (const core of CORE_FILES) assert.ok(PRECACHE.includes(core), core);
});

test('sw.js: every shell file on disk is precached', () => {
  const onDisk = [
    ...walk('js').filter((f) => f.endsWith('.js')),
    ...walk('css').filter((f) => f.endsWith('.css')),
    ...walk('assets/icons'),
    'index.html',
    'manifest.webmanifest',
  ];
  const missing = onDisk.filter((f) => !PRECACHE.includes(`./${f}`));
  assert.deepEqual(missing, [], 'add these to PRECACHE in sw.js');
  assert.ok(PRECACHE.includes('./'));
});

// Case-sensitive (GitHub Pages serves from Linux; existsSync on Windows ignores case): compare with the real names.
const onDiskExact = (rel) => {
  const parts = rel.split('/');
  let dir = ROOT;
  for (const part of parts) {
    let names;
    try {
      names = readdirSync(dir);
    } catch {
      return false;
    }
    if (!names.includes(part)) return false;
    dir = join(dir, part);
  }
  return true;
};

test('sw.js: every precache entry exists on disk (exact case)', () => {
  const notOnDisk = PRECACHE.filter((p) => p !== './' && !onDiskExact(p.slice(2)));
  assert.deepEqual(notOnDisk, []);
  assert.equal(existsSync(join(ROOT, 'index.html')), true);
});

test('sw.js: install precaches every shell file with cache "reload"', async () => {
  const files = Object.fromEntries(PRECACHE.filter((p) => p !== './').map((p) => [p.slice(2), `body of ${p}`]));
  files[''] = 'index';
  const s = loadSw({ files });
  const { waited } = await dispatch(s, 'install');
  assert.equal(waited, 'ok');
  assert.ok(s.fetched.every((f) => f.cache === 'reload'));
  assert.equal(s.fetched.length, PRECACHE.length);
  const cache = s.stores.get(`momentum-shell-${app.APP_VERSION}`);
  assert.equal(cache.size, PRECACHE.length);
  assert.ok(cache.has('https://example.test/app/js/app.js'));
  assert.ok(cache.has('https://example.test/app/js/ride/recorder.js'));
});

const SHELL_FILES = () => {
  const files = Object.fromEntries(PRECACHE.filter((p) => p !== './').map((p) => [p.slice(2), `body of ${p}`]));
  files[''] = 'index';
  return files;
};

test('sw.js (1.0.1): the install downloads <path>?v=<VERSION> with cache "reload" and caches the plain URLs', async () => {
  const s = loadSw({ files: SHELL_FILES() });
  assert.equal((await dispatch(s, 'install')).waited, 'ok');
  assert.equal(s.fetched.length, PRECACHE.length);
  for (const f of s.fetched) {
    const url = new URL(f.url);
    assert.equal(f.cache, 'reload', f.url);
    assert.equal(url.search, `?v=${app.APP_VERSION}`, f.url);
  }
  const fetchedPaths = s.fetched.map((f) => new URL(f.url).pathname).sort();
  assert.deepEqual(fetchedPaths, PRECACHE.map((p) => new URL(p, SW_LOCATION).pathname).sort());
  const keys = [...s.stores.get(`momentum-shell-${app.APP_VERSION}`).keys()];
  assert.equal(keys.length, PRECACHE.length);
  assert.ok(keys.every((k) => new URL(k).search === ''), 'stored under the plain URLs');
  assert.ok(keys.includes('https://example.test/app/'));
  assert.ok(keys.includes('https://example.test/app/index.html'));
  assert.equal(s.get('versionedUrl')('./js/app.js'), `https://example.test/app/js/app.js?v=${app.APP_VERSION}`);
  assert.equal(s.get('versionedUrl')('./', '9.9.9'), 'https://example.test/app/?v=9.9.9');
});

test('sw.js (1.2): the install completes over HTTP/1.1 — each download is read to the end as it arrives', async () => {
  // 6 connections per host: with every body left unread until all had arrived, download 7 never started (a hang)
  const s = loadSw({ files: SHELL_FILES(), sockets: 6 });
  let timer;
  const timeout = new Promise((resolve) => { timer = setTimeout(() => resolve('hung'), 1500); });
  const result = await Promise.race([dispatch(s, 'install').then((r) => r.waited), timeout]);
  clearTimeout(timer);
  assert.equal(result, 'ok', 'the install must not hang');
  assert.equal(s.fetched.length, PRECACHE.length);
  const cache = s.stores.get(`momentum-shell-${app.APP_VERSION}`);
  assert.equal(cache.size, PRECACHE.length);
  assert.equal(cache.get('https://example.test/app/js/app.js').body, 'body of ./js/app.js', 'the response itself is kept');
  assert.match(SW_SOURCE, /= await response\.clone\(\)\.arrayBuffer\(\);\n/, 'a copy is read; the response stays whole for the cache');
});

test('sw.js (4.3.1): an empty file with "200 OK" fails the install, so the version that is there stays', async () => {
  // GitHub Pages, 13 Dec 2026: every tenth file came as "200 OK" with nothing in it, also index.html
  const old = 'momentum-shell-4.3.0', current = `momentum-shell-${app.APP_VERSION}`;
  for (const empty of ['index.html', 'js/core/food.js', 'assets/icons/icon-192.png']) {
    const s = loadSw({ files: { ...SHELL_FILES(), [empty]: '' }, cacheNames: [old] });
    const { waited } = await dispatch(s, 'install');
    assert.notEqual(waited, 'ok', empty);
    assert.ok(String(waited?.message).includes(empty), `${empty} is named: ${waited?.message}`);
    assert.deepEqual([...s.stores.keys()], [old], 'nothing is stored');
    assert.equal(s.stores.has(current), false);
  }
  const none = PRECACHE.filter((p) => p !== './' && !readFileSync(join(ROOT, p.slice(2))).length);
  assert.deepEqual(none, [], 'no shell file is empty by itself, or no update would ever install');
});

test('sw.js (4.3.2): files that did not arrive whole are asked for again, those alone, each time at a URL of their own', async () => {
  // what the first tries give: null = the connection is lost, a number = that status, '' = "200 OK" with nothing in it
  const first = { 'js/core/food.js': [null], 'index.html': ['', null, ''], 'css/app.css': [503, ''], 'assets/icons/icon-192.png': [null] };
  const left = structuredClone(first);
  for (const sockets of [Infinity, 6]) {
    const s = loadSw({ files: SHELL_FILES(), sockets, serve: (url) => left[url.pathname.slice('/app/'.length)]?.shift() });
    assert.equal((await dispatch(s, 'install')).waited, 'ok');
    assert.deepEqual(s.waits, [1000, 4000, 10_000]);
    const asked = (rel) => s.fetched.filter((f) => new URL(f.url).pathname === `/app/${rel}`);
    for (const [rel, bad] of Object.entries(first)) {
      assert.deepEqual(asked(rel).map((f) => new URL(f.url).search),
        ['', '&again=1', '&again=2', '&again=3'].slice(0, bad.length + 1).map((x) => `?v=${app.APP_VERSION}${x}`), rel);
      assert.ok(asked(rel).every((f) => f.cache === 'reload'), rel);
    }
    assert.equal(s.fetched.length, PRECACHE.length + 7, 'the other files are asked for once');
    const cache = s.stores.get(`momentum-shell-${app.APP_VERSION}`);
    assert.equal(cache.size, PRECACHE.length);
    assert.ok([...cache.keys()].every((k) => new URL(k).search === ''), 'stored under the plain URLs');
    for (const rel of Object.keys(first)) assert.equal(cache.get(`https://example.test/app/${rel}`).body, `body of ./${rel}`);
    Object.assign(left, structuredClone(first));
  }
  const well = loadSw({ files: SHELL_FILES() });
  await dispatch(well, 'install');
  assert.deepEqual(well.waits, [], 'nothing missing, nothing waited for');
});

test('sw.js (4.3.2): a file still missing after the third new try fails the install; the version that is there stays', async () => {
  const old = 'momentum-shell-4.3.1';
  for (const bad of [null, 404, '']) {
    const s = loadSw({ files: SHELL_FILES(), cacheNames: [old], serve: (url) => (url.pathname === '/app/js/core/day.js' ? bad : undefined) });
    const { waited } = await dispatch(s, 'install');
    assert.equal(waited?.message, '[sw] app shell incomplete: ./js/core/day.js');
    assert.equal(s.fetched.length, PRECACHE.length + 3);
    assert.deepEqual([...s.stores.keys()], [old]);
  }
});

test('sw.js (4.3.1): an empty file the page asks for is passed on, never kept', async () => {
  const s = loadSw({ files: { 'js/new-module.js': '' } });
  const r = await dispatch(s, 'fetch', { request: new FakeRequest('https://example.test/app/js/new-module.js') });
  assert.equal(r.responded.body, '');
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(s.stores.get(`momentum-shell-${app.APP_VERSION}`)?.size ?? 0, 0);
});

test('sw.js (1.0.1): a CDN edge still serving the old version on plain URLs never reaches the new cache', async () => {
  // right after a deploy: plain URLs answer from the edge's copy of the previous version, ?v=<new> URLs from GitHub
  const fresh = `?v=${app.APP_VERSION}`;
  const s = loadSw({ serve: (url) => `${url.search === fresh ? 'NEW' : 'OLD'} ${url.pathname}` });
  assert.equal((await dispatch(s, 'install')).waited, 'ok');
  const cache = s.stores.get(`momentum-shell-${app.APP_VERSION}`);
  assert.equal(cache.size, PRECACHE.length);
  const bodies = [...cache.values()].map((r) => r.body);
  assert.deepEqual(bodies.filter((b) => !b.startsWith('NEW ')), [], 'only new bytes');
  // the pages that the cache then serves are the new ones, whatever query the page asks with
  const req = (url, init) => new FakeRequest(url, init);
  const offline = loadSw({ online: false, cacheNames: [`momentum-shell-${app.APP_VERSION}`] });
  for (const [k, v] of cache) offline.stores.get(`momentum-shell-${app.APP_VERSION}`).set(k, v);
  let r = await dispatch(offline, 'fetch', { request: req('https://example.test/app/?go=1', { mode: 'navigate' }) });
  assert.equal(r.responded.body, 'NEW /app/index.html');
  r = await dispatch(offline, 'fetch', { request: req('https://example.test/app/css/app.css?r=1') });
  assert.equal(r.responded.body, 'NEW /app/css/app.css', 'the index.html CSS retry (?r=1) is served from the cache');
  r = await dispatch(offline, 'fetch', { request: req('https://example.test/app/js/ui/strings.js') });
  assert.equal(r.responded.body, 'NEW /app/js/ui/strings.js');
});

test('sw.js (1.0.1): all or nothing — storing that fails part-way leaves no cache of this version behind', async () => {
  const s = loadSw({ files: SHELL_FILES(), failPutAt: 10 });
  const { waited } = await dispatch(s, 'install');
  assert.notEqual(waited, 'ok');
  assert.match(String(waited?.message), /Quota/);
  assert.equal(s.stores.has(`momentum-shell-${app.APP_VERSION}`), false, 'the half-filled cache is deleted');
  // a cache of this version that already existed (a worker of the same version uses it) is never deleted
  const current = `momentum-shell-${app.APP_VERSION}`;
  const again = loadSw({ files: SHELL_FILES(), failPutAt: 3, cacheNames: [current, 'momentum-shell-0.9.0'] });
  again.stores.get(current).set('https://example.test/app/index.html', response('kept'));
  assert.notEqual((await dispatch(again, 'install')).waited, 'ok');
  assert.equal(again.stores.has(current), true);
  assert.deepEqual(again.deleted, []);
});

test('sw.js: install fails when any shell file is missing — no partial cache (pwa-2)', async () => {
  for (const missing of ['./js/ride/recorder.js', './js/ui/sheets.js', './assets/icons/icon-192.png']) {
    const files = Object.fromEntries(PRECACHE.filter((p) => p !== './' && p !== missing)
      .map((p) => [p.slice(2), `body of ${p}`]));
    files[''] = 'index';
    const s = loadSw({ files });
    const { waited } = await dispatch(s, 'install');
    assert.notEqual(waited, 'ok', missing);
    assert.match(String(waited?.message), new RegExp(missing.slice(2).replace(/[.]/g, '\\.')), missing);
    assert.equal(s.stores.has(`momentum-shell-${app.APP_VERSION}`), false, `${missing}: nothing cached`);
  }
});

test('sw.js: install fails when a core file is missing (the old worker stays)', async () => {
  const s = loadSw({ files: { 'index.html': 'x', '': 'x', 'css/app.css': 'x', 'manifest.webmanifest': 'x' } });
  const { waited } = await dispatch(s, 'install');
  assert.notEqual(waited, 'ok');
  assert.equal(typeof waited?.message, 'string');   // an Error from the sandbox realm
  assert.match(waited.message, /js\/app\.js/);
});

test('sw.js: activate deletes only its own older caches, then claims', async () => {
  const current = `momentum-shell-${app.APP_VERSION}`;
  const s = loadSw({ cacheNames: ['momentum-shell-0.9.0', current, 'other-app-v3', 'momentum-ui', 'workbox-precache'] });
  const { waited } = await dispatch(s, 'activate');
  assert.equal(waited, 'ok');
  assert.deepEqual(s.deleted, ['momentum-shell-0.9.0']);
  assert.equal(s.self.claimed, true);
  assert.deepEqual(Array.from(s.get('cachesToDelete')(['momentum-shell-a', current, 'x'], current)),
    ['momentum-shell-a']);
  assert.deepEqual(Array.from(s.get('cachesToDelete')(null)), []);
});

test('sw.js (4.17.1): taken while a newer version installs or waits, it leaves that one its files; the next activate clears up', async () => {
  const names = ['momentum-shell-0.9.0', `momentum-shell-${app.APP_VERSION}`, 'momentum-shell-99.0.0', 'momentum-shell-part'];
  for (const registration of [{ installing: {} }, { waiting: {} }]) {
    const s = loadSw({ cacheNames: names });
    s.self.registration = registration;
    assert.equal((await dispatch(s, 'activate')).waited, 'ok');
    assert.deepEqual(s.deleted, []);
    assert.equal(s.self.claimed, true);
    s.self.registration = { installing: null, waiting: null };
    await dispatch(s, 'activate');
    assert.deepEqual(s.deleted, [names[0], names[2], names[3]]);
  }
});

test('sw.js: SKIP_WAITING message (string or { type })', () => {
  const s = loadSw();
  s.listeners.message({ data: 'SKIP_WAITING' });
  s.listeners.message({ data: { type: 'SKIP_WAITING' } });
  s.listeners.message({ data: { type: 'OTHER' } });
  s.listeners.message({ data: null });
  assert.equal(s.self.skipped, 2);
});

test('sw.js: an exercise clip is kept from its first use, in a cache a new version leaves alone (4.22, D87)', async () => {
  const CLIP = '\0\0\0\x0cftypisom\0\0\0\x09mdat!', PICTURE = 'RIFF\x04\0\0\0WEBP';   // both say how long they are
  let cut = 1;
  const s = loadSw({ files: { 'assets/mo/push-up.mp4': CLIP, 'assets/mo/squat.webp': PICTURE, 'assets/mo/plank.webp': '', 'assets/mo/superman.mp4': CLIP.slice(0, -1),
    'assets/mo/cobra-b.webp': `${PICTURE.slice(0, -1)}` }, cacheNames: ['momentum-shell-4.21.0'],
  serve: (url) => (url.pathname.endsWith('squat.webp') && cut-- > 0 ? PICTURE.slice(0, -2) : undefined) });
  const get = async (rel, headers = null) => (await dispatch(s, 'fetch', { request: { url: new URL(rel, SW_LOCATION).href, method: 'GET', mode: 'cors', headers } })).responded;
  const text = async (r) => new TextDecoder().decode(await r.arrayBuffer());
  assert.equal(await text(await get('assets/mo/push-up.mp4')), CLIP);
  assert.equal(await text(await get('assets/mo/push-up.mp4')), CLIP);
  assert.equal(s.fetched.length, 1, 'the second time from the cache');
  assert.deepEqual([...s.stores.get('momentum-mo-1').keys()], [new URL('assets/mo/push-up.mp4', SW_LOCATION).href]);
  for (const file of ['plank.webp', 'superman.mp4', 'cobra-b.webp']) assert.equal((await get(`assets/mo/${file}`)).type, 'error', `${file} is empty or cut`);
  assert.equal((await get('assets/mo/none.webp')).status, 404);
  assert.equal(s.stores.get('momentum-mo-1').size, 1);
  const before = s.fetched.length;
  assert.equal(await text(await get('assets/mo/squat.webp')), PICTURE, 'cut the first time: asked again, past the browser\'s copy');
  assert.deepEqual(s.fetched.slice(before).map((f) => f.cache), [undefined, 'reload']);
  assert.equal(s.stores.get('momentum-mo-1').size, 2);
  assert.equal(await get('assets/mo/push-up.mp4', new Map([['range', 'bytes=0-']])), null, 'part of a file: the browser asks itself');
  await dispatch(s, 'activate');
  assert.deepEqual(s.deleted, ['momentum-shell-4.21.0']);
  assert.ok(s.stores.has('momentum-mo-1'));
});

test('sw.js: navigations get the cached shell, other GETs cache-first, the rest passes through', async () => {
  const current = `momentum-shell-${app.APP_VERSION}`;
  const s = loadSw({ online: false, cacheNames: [current] });
  const cache = s.stores.get(current);
  cache.set('https://example.test/app/index.html', response('shell'));
  cache.set('https://example.test/app/js/app.js', response('app.js'));
  const req = (url, init) => new FakeRequest(url, init);

  let r = await dispatch(s, 'fetch', { request: req('https://example.test/app/?demo=1', { mode: 'navigate' }) });
  assert.equal(r.responded.body, 'shell');
  r = await dispatch(s, 'fetch', { request: req('https://example.test/app/index.html', { mode: 'navigate' }) });
  assert.equal(r.responded.body, 'shell');
  r = await dispatch(s, 'fetch', { request: req('https://example.test/app/dev/kitchen-sink.html', { mode: 'navigate' }) });
  assert.equal(r.responded.body, 'shell', 'offline: other pages fall back to the shell');
  r = await dispatch(s, 'fetch', { request: req('https://example.test/app/js/app.js?retry=1') });
  assert.equal(r.responded.body, 'app.js');
  for (const request of [
    req('https://example.test/app/js/app.js', { method: 'POST' }),
    req('https://cdn.example.org/x.js'),
    req('https://example.test/other-app/index.html', { mode: 'navigate' }),
  ]) {
    r = await dispatch(s, 'fetch', { request });
    assert.equal(r.responded, null, request.url);
  }
});

test('sw.js: a cache miss goes to the network and app files are cached for next time', async () => {
  const s = loadSw({ files: { 'js/new-module.js': 'fresh', 'docs/x.md': 'doc' } });
  const current = `momentum-shell-${app.APP_VERSION}`;
  let r = await dispatch(s, 'fetch', { request: new FakeRequest('https://example.test/app/js/new-module.js') });
  assert.equal(r.responded.body, 'fresh');
  r = await dispatch(s, 'fetch', { request: new FakeRequest('https://example.test/app/docs/x.md') });
  assert.equal(r.responded.body, 'doc');
  await new Promise((resolve) => setTimeout(resolve, 0));
  const cache = s.stores.get(current);
  assert.ok(cache.has('https://example.test/app/js/new-module.js'));
  assert.ok(!cache.has('https://example.test/app/docs/x.md'));
});

// ---- manifest ---------------------------------------------------------------------------------------------------------------

test('manifest.webmanifest is exactly CONTRACT_CHANGES §10 and its icons exist', () => {
  const manifest = JSON.parse(readFileSync(join(ROOT, 'manifest.webmanifest'), 'utf8'));
  assert.deepEqual(manifest, {
    id: 'momentum',
    name: 'Momentum',
    short_name: 'Momentum',
    description: 'Your health in one app: rides and workouts, food, water, fasting, vitamins, weight and height.',
    start_url: './',
    scope: './',
    display: 'standalone',
    launch_handler: { client_mode: ['focus-existing', 'auto'] },   // 2.3.3: a link goes to the open app
    background_color: '#0A0C10',
    theme_color: '#0A0C10',
    icons: [
      { src: 'assets/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: 'assets/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: 'assets/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      { src: 'assets/icons/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
    ],
    shortcuts: [
      { name: 'Start ride', url: './#/ride?go=1', icons: [{ src: 'assets/icons/icon-192.png', sizes: '192x192' }] },
      { name: 'Add a glass of water', short_name: 'Add water', url: './#/do/water',
        icons: [{ src: 'assets/icons/icon-192.png', sizes: '192x192' }] },
      { name: 'Start or end the fast', short_name: 'Fasting', url: './#/do/fasting',
        icons: [{ src: 'assets/icons/icon-192.png', sizes: '192x192' }] },
      { name: 'Log your weight', short_name: 'Weigh-in', url: './#/do/weight',
        icons: [{ src: 'assets/icons/icon-192.png', sizes: '192x192' }] },
      { name: 'Scan a food\'s barcode', short_name: 'Scan food', url: './#/do/scan',
        icons: [{ src: 'assets/icons/icon-192.png', sizes: '192x192' }] },
      { name: 'Search Momentum', short_name: 'Search', url: './#/do/search',
        icons: [{ src: 'assets/icons/icon-192.png', sizes: '192x192' }] },
    ],   // 4.16: the actions of the app's shortcuts, by the same links (#/do/<action>, js/core/app-links.js)
  });
  assert.equal('orientation' in manifest, false);
  for (const icon of [...manifest.icons, ...manifest.shortcuts.flatMap((s) => s.icons)]) {
    assert.ok(existsSync(join(ROOT, icon.src)), icon.src);
    assert.ok(PRECACHE.includes(`./${icon.src}`), icon.src);
  }
});

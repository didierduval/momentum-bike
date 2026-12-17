// Momentum service worker (ARCHITECTURE §3, CONTRACT_CHANGES §10, UX §5.10, lead decision D3): precaches the app
// shell into the versioned cache momentum-shell-<VERSION> — all or nothing, so a half-cached update never replaces a
// complete one — answers app navigations with the cached index.html, serves every other same-origin GET cache-first,
// deletes only its own older momentum-shell-* caches on activate (other apps share a github.io origin) and activates
// a waiting update on SKIP_WAITING.
// 1.0.1: the install fetches every file as <path>?v=<VERSION> with cache: 'reload' and stores it under the plain URL
// (every lookup ignores the query), so a CDN edge still holding the previous version's plain URLs right after a
// deploy can never mix old files into the new cache. VERSION must therefore change with every deploy.
// 1.1: a tap on an interval-alert notification focuses the open Momentum window, or opens one (notificationclick).
// 1.2: each download is read to the end as it arrives, so the install also completes over HTTP/1.1 (see precache).
// 4.3.1: an empty file is a failed download, also with "200 OK": GitHub Pages sent some on 13 Dec 2026 (see precache).
// 4.3.2: a file that did not arrive whole is asked for again, that file alone, before the install gives up (see precache).
// VERSION must equal APP_VERSION in js/app.js and PRECACHE must list every shell file (tests/app-logic.test.mjs).

const VERSION = '4.17.0';
const CACHE_PREFIX = 'momentum-shell-';
const CACHE_NAME = `${CACHE_PREFIX}${VERSION}`;

/** The page, its stylesheet and the entry module (listed first in an install failure). Every PRECACHE file counts. */
const CORE_FILES = ['./', './index.html', './css/app.css', './js/app.js', './manifest.webmanifest'];

/** The whole app shell, relative to this file (= the scope). Every module, views included. */
const PRECACHE = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/app.css',
  './css/workouts.css',            // 2.0 per-feature stylesheets (merge rule 3), linked after css/app.css
  './css/player.css',
  './css/figure.css',
  './css/strength-log.css',
  './css/editor.css',              // 2.1 the strength editor, My equipment, your own exercises
  './css/hub.css',                 // 2.1 the Settings hub
  './css/outdoor.css',             // 2.13.0 outdoor recording (D43)
  './css/weight.css',              // D54 weight control
  './css/machines.css',            // 3.13 machines (D55)
  './css/health.css',              // 4.0 the health app (D59–D62): Today, the trackers' shared parts, then one each
  './css/food.css',
  './css/water.css',
  './css/fasting.css',
  './css/supplements.css',
  './css/measures.css',
  './css/height.css',
  './css/coach.css',
  './css/search.css',              // 4.6 the search (D69)
  './css/setup.css',               // 4.9 the setup (D72)
  './css/tour.css',                // 4.10 the walkthrough (D74)
  './css/levels.css',              // 4.11 the plans (D75)
  './css/social.css',              // 4.12 friends (D76)
  './css/tablet.css',              // 4.13 tablets (D77): linked last
  './js/app.js',
  './js/core/calendar.js',
  './js/core/challenge.js',
  './js/core/emitter.js',
  './js/core/format.js',
  './js/core/settings.js',
  './js/core/screen-config.js',
  './js/core/workouts.js',
  './js/core/workout-draft.js',
  './js/core/plans.js',
  './js/native/install.js',        // 3.8.0 the Android app's bridge (ARCHITECTURE §11): idle in a browser
  './js/native/bridge.js',
  './js/native/bluetooth.js',
  './js/native/platform.js',
  './js/native/live.js',           // 3.9.0 the live notification (ARCHITECTURE §11.5)
  './js/cloud/config.js',          // 3.10 accounts and cloud sync (ARCHITECTURE §12)
  './js/cloud/auth.js',
  './js/cloud/sync.js',
  './js/cloud/google.js',
  './js/cloud/consent.js',         // 4.14 consent for health data on the server (D78)
  './js/ui/account.js',
  './js/native/health.js',         // the Android app's phone extras (ARCHITECTURE §11.7): Health Connect,
  './js/native/phone.js',          // the widget and the phone's reminders,
  './js/native/pip.js',            // floating numbers in Android's picture-in-picture
  './js/native/health-weights.js', // the weight log and Health Connect (3.12)
  './js/native/health-logs.js',    // 4.3: the heights, drinks and foods, too
  './js/ui/phone-extras.js',
  './js/ui/phone-reminders.js',   // 4.1: the trackers' reminders the Android app posts itself
  './js/ui/reminder-actions.js',   // the reminders' buttons, done through the stores (docs/reminders.md)
  './js/ui/all-reminders.js',   // Settings › General › Reminders
  './js/ble/base.js',
  './js/ble/bike.js',
  './js/ble/gatt-queue.js',
  './js/ble/hrm.js',
  './js/ble/hub.js',
  './js/ble/sim.js',
  './js/ble/uuids.js',
  './js/ble/protocols/bytes.js',
  './js/ble/protocols/cps.js',
  './js/ble/protocols/csc.js',
  './js/ble/protocols/fitshow.js',
  './js/ble/protocols/ftms.js',
  './js/ble/protocols/hrs.js',
  './js/ride/alerts.js',
  './js/ride/coach.js',
  './js/ride/compare.js',
  './js/ride/ghost.js',
  './js/ride/badges.js',
  './js/ride/grip-hr.js',
  './js/ride/hr-trend.js',
  './js/ride/cues.js',
  './js/ride/insights.js',
  './js/ride/metrics.js',
  './js/ride/power-model.js',
  './js/ride/recorder.js',
  './js/ride/tile-modes.js',
  './js/ride/race-view.js',
  './js/core/lap-rule.js',
  './js/ride/lap-edit.js',
  './js/ride/scenic.js',
  './js/ride/slots.js',
  './js/ride/sources.js',
  './js/ride/workout-run.js',     // 1.3 guided workouts: the live engine
  './js/ride/workout-cues.js',    // 1.3 guided workouts: step, countdown and done cues
  './js/ride/year-review.js',      // 1.4 year in review
  './js/data/db.js',
  './js/data/export.js',
  './js/ui/charts.js',
  './js/ui/dom.js',
  './js/ui/feedback.js',
  './js/ui/floating.js',          // 1.5 floating numbers (UX §7.33, ARCHITECTURE §10 D29)
  './js/ui/floating-pip.js',
  './js/ui/ride-alert.js',
  './js/ui/race.js',
  './js/ui/strings.js',
  './js/ui/sheets.js',
  './js/ui/live-sheets.js',
  './js/ui/lap-page.js',
  './js/ui/lap-rule-sheet.js',
  './js/ui/race-figure.js',
  './js/ui/home-cards.js',
  './js/ui/hub-cards.js',          // 3.0 Train's app-wide cards (D46)
  './js/core/outdoor-workouts.js',  // 3.1 outdoor workouts (D47)
  './js/outdoor/outdoor-records.js',
  './js/ui/outdoor-workout-words.js',
  './js/ui/outdoor-workout-sheets.js',
  './js/core/ready-sessions.js',    // 3.2 (D48)
  './js/ui/do-again.js',
  './js/ui/coach-card.js',
  './js/ui/reminders.js',
  './js/ui/plan-calendar.js',
  './js/ui/workout-audio.js',     // 1.3 guided workouts: tones, the pedalling beat, cue delivery
  './js/ui/workout-panel.js',     // 1.3 guided workouts: the live panel
  './js/ui/workout-picker.js',    // 1.3 guided workouts: Today's ride, the Workouts sheet, the summary card
  './js/ui/workout-editor.js',
  './js/ui/training-plan.js',
  './js/ui/challenge.js',
  './js/ui/badges.js',
  './js/ui/year-chart.js',         // 1.4 year in review
  './js/ui/views/year.js',         // 1.4 year in review
  './js/core/weight.js',           // D54 weight control: the log, BMI, the trend, the goal, energy, the waist
  './js/data/weight-store.js',
  './js/ui/weight-sheets.js',
  './js/ui/weight-chart.js',
  './js/ui/views/weight.js',
  './js/ui/ride-picture.js',          // 1.4 ride picture (UX §7.32, D28)
  './js/ui/ride-picture-layout.js',
  './js/ui/scenic.js',          // 1.5 scenic video rides (D30): the sheet, the chip, the Video page
  './js/ui/scenic-player.js',   // 1.5: the YouTube player (its API itself is never cached: it comes from YouTube)
  './js/ui/views/ride.js',
  './js/ui/views/ride-home.js',
  './js/ui/views/ride-live.js',
  './js/ui/views/detail.js',
  './js/ui/views/history.js',
  './js/ui/views/progress.js',
  './js/ui/views/settings.js',
  './js/ui/views/diagnostics.js',
  './js/ui/views/badges.js',
  // 2.0 First home workouts (PLAN §3.13): the dictionary, the counting policy, the strength model and engine, the
  // figures, the player, the Workouts tab and the log screens (dev/pseudo-locale.js is dev-only, never cached)
  './js/i18n/en.js',
  './js/i18n/fr.js',
  './js/i18n/de.js',
  './js/i18n/locale.js',
  './js/core/activity.js',
  './js/core/exercises.js',
  './js/core/strength-library.js',
  './js/core/strength.js',
  './js/core/library.js',
  './js/train/strength-summary.js',
  './js/train/strength-records.js',
  './js/train/strength-run.js',
  './js/train/strength-cues.js',
  './js/train/run-cursor.js',
  './js/figure/rig.js',
  './js/figure/move.js',           // 4.4 a movement the rider filmed, as a figure (D67)
  './js/figure/poses.js',
  './js/figure/poses-proto.js',
  './js/figure/poses-floor.js',
  './js/figure/poses-moving.js',
  './js/figure/poses-band.js',
  './js/figure/poses-front.js',
  './js/data/strength-repair.js',
  './js/ui/figure.js',
  './js/ui/back-guard.js',
  './js/ui/train-controller.js',
  './js/ui/workout-options-sheet.js',
  './js/ui/strength-live.js',
  './js/ui/strength-audio.js',
  './js/ui/workouts-model.js',
  './js/ui/exercise-sheet.js',
  './js/ui/whats-new.js',
  './js/ui/strength-cards.js',
  './js/ui/views/workouts.js',
  './js/ui/views/create.js',   // 3.5 (D51) the Create tab
  './js/ui/views/workout.js',
  './js/ui/views/train.js',
  './js/ui/views/strength-detail.js',
  // 2.1 Your own workouts and a tidy Settings (PLAN §3.13): the editor and its model, My equipment, your own
  // exercises, the shared form controls, strength days and the four pose files of the 2.1 figures
  './js/core/strength-draft.js',
  './js/train/strength-week.js',
  './js/figure/poses-stretch.js',
  './js/figure/poses-standing.js',
  './js/figure/poses-weights.js',
  './js/figure/poses-dumbbell.js',
  './js/figure/poses-2-8-a.js',
  './js/figure/poses-2-8-b.js',
  './js/figure/poses-2-8-c.js',
  './js/figure/poses-2-8-d.js',
  './js/figure/poses-2-8-e.js',
  './js/figure/poses-2-8-f.js',
  './js/figure/poses-2-12-a.js',
  './js/figure/poses-2-12-b.js',
  './js/figure/poses-2-12-c.js',
  './js/figure/poses-2-12-d.js',
  './js/figure/poses-2-12-e.js',
  './js/ui/controls.js',
  './js/ui/strength-editor.js',
  './js/ui/equipment-sheet.js',
  './js/ui/my-exercise-sheet.js',
  './js/ui/views/edit.js',
  // 2.3 Share a workout (PLAN §1.4, §7): the codec, the envelope and the share, add and paste sheets
  './js/core/share-code.js',
  './js/core/share-model.js',
  './js/ui/share.js',
  // 2.3.1 the release log (Settings › Help & info › What's new)
  './js/ui/release-log.js',
  // 2.3.2 Challenges with friends (PLAN §7.5): the rules, the sheets and a challenge's page
  './js/core/friend-challenge.js',
  './js/ui/friend-challenge.js',
  './js/ui/views/challenge.js',
  // 2.3.3 links to the open app, QR codes and share pictures
  './js/core/share-handoff.js',
  './js/core/qr.js',
  './js/ui/qr-sheet.js',
  './js/ui/share-picture-layout.js',
  // 2.3.5 Check for updates (Settings › Help & about)
  './js/core/app-update.js',
  // 2.4.0 Up next, 2.4.1 My plans
  './js/core/my-plans.js',
  './js/core/moves.js',            // 4.4 Film it (D67): the movement's rules, then film → figure
  './js/ui/film-sheet.js',
  './js/ui/film-ai.js',
  './js/film/index.js',
  './js/film/track.js',
  './js/film/reps.js',
  './js/film/body.js',
  './js/film/solve.js',
  './js/film/build.js',
  './js/film/match.js',
  './js/film/camera.js',
  './js/film/tracker.js',
  './js/film/stills.js',
  './js/core/ready-plans.js',
  './js/ui/up-next.js',
  './js/ui/views/my-plan.js',
  './js/outdoor/geo.js',          // 2.13.0 outdoor recording (D43): pure GPS maths, steps, recorder, files
  './js/outdoor/steps.js',
  './js/outdoor/outdoor-recorder.js',
  './js/outdoor/outdoor-export.js',
  './js/outdoor/map-tiles.js',     // 2.13.5 route map (D44): tile maths; the tiles themselves are never cached here
  './js/ui/outdoor-format.js',
  './js/ui/outdoor-run.js',
  './js/ui/route-map.js',
  './js/ui/views/outdoor.js',
  './js/ui/views/outdoor-detail.js',
  './js/ble/protocols/rsc.js',     // 3.13 machines (D55): a running footpod, FTMS control, the machine, the demo
  './js/ble/ftms-control.js',
  './js/ble/machine.js',
  './js/ble/sim-machines.js',
  './js/machine/machine-recorder.js',
  './js/ui/machine-format.js',
  './js/ui/machine-run.js',
  './js/ui/machine-tabs.js',        // 4.0.1 the bike is one of the Machines (D63)
  './js/ui/views/machine.js',
  './js/ui/views/machine-detail.js',
  './js/core/combo.js',
  './js/ui/combo-run.js',
  './js/ui/auto-start.js',
  './js/ui/session-join.js',
  './js/ui/screen-sheets.js',
  // 4.16 widgets and shortcuts (ARCHITECTURE §11.7): action links, the widgets' contents, Settings › Shortcuts
  './js/core/app-links.js',
  './js/ui/app-links-run.js',
  './js/ui/glance.js',
  './js/ui/shortcuts-sheet.js',
  './js/ui/views/combo.js',
  './js/train/strength-progress.js',
  './assets/icons/icon.svg',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/icon-maskable-512.png',
  './assets/icons/favicon-32.png',
  './assets/icons/apple-touch-icon.png',
  // 4.0 the health app (ARCHITECTURE §10 D59–D62, docs/health/): the base — days, logs, settings, the Today page
  './js/core/day.js',
  './js/core/log-entry.js',
  './js/core/health-logs.js',
  './js/core/health-settings.js',
  './js/core/health-age.js',
  './js/core/feature-map.js',
  './js/core/health-week.js',
  './js/data/log-store.js',
  './js/data/health-stores.js',
  './js/ui/page-head.js',
  './js/ui/health-week.js',
  './js/ui/sub-tabs.js',
  './js/ui/tile.js',
  './js/ui/tracker-view.js',
  './js/ui/tracker-parts.js',
  './js/ui/tiles/index.js',
  './js/ui/tiles/weight-tile.js',
  './js/ui/views/today.js',
  // 4.0 food
  './js/core/food.js',
  './js/core/food-settings.js',
  './js/core/food-goal.js',
  './js/core/food-list.js',
  './js/core/food-off.js',
  './js/core/food-search.js',
  './js/ui/food-ai.js',
  './js/ui/food-goal-sheet.js',
  './js/ui/food-mine.js',
  './js/ui/food-online.js',
  './js/ui/food-scan.js',
  './js/ui/food-sheets.js',
  './js/ui/food-words.js',
  './js/ui/tiles/food-tile.js',
  './js/ui/views/food.js',
  // 4.0 water
  './js/core/water.js',
  './js/core/water-settings.js',
  './js/core/tracker-calendar.js',
  './js/ui/tracker-reminders.js',
  './js/ui/water-sheets.js',
  './js/ui/water-words.js',
  './js/ui/tiles/water-tile.js',
  './js/ui/views/water.js',
  // 4.0 fasting
  './js/core/fasting.js',
  './js/core/fasting-settings.js',
  './js/ui/tiles/fasting-tile.js',
  './js/ui/fasting-sheets.js',
  './js/ui/views/fasting.js',
  // 4.0 supplements
  './js/core/supplements.js',
  './js/core/supplements-settings.js',
  './js/core/nutrients.js',
  './js/ui/supplements-sheets.js',
  './js/ui/supplements-words.js',
  './js/ui/tiles/supplements-tile.js',
  './js/ui/views/supplements.js',
  // 4.10 the walkthrough (D74)
  './js/core/tours.js',
  './js/core/tour-settings.js',
  './js/ui/tour.js',
  // 4.9 the setup (D72) and blood results
  './js/core/setup.js',
  './js/core/setup-week.js',
  './js/core/setup-settings.js',
  './js/core/ai-week.js',
  './js/core/labs.js',
  './js/ui/views/setup.js',
  './js/ui/setup-steps.js',
  './js/ui/setup-plan.js',
  './js/ui/setup-parts.js',
  './js/ui/setup-words.js',
  './js/ui/setup-ai.js',
  './js/ui/setup-save.js',
  './js/ui/labs-sheets.js',
  // 4.7 measures
  './js/core/measures.js',
  './js/core/body-fat.js',
  './js/ui/measures-sheets.js',
  './js/ui/tape-figure.js',
  './js/ui/tiles/measures-tile.js',
  './js/ui/views/measures.js',
  // 4.0 height
  './js/core/height.js',
  './js/core/height-settings.js',
  './js/core/growth-tables.js',
  './js/ui/height-chart.js',
  './js/ui/height-sheets.js',
  './js/ui/tiles/height-tile.js',
  './js/ui/views/height.js',
  // 4.0 coach (AI)
  './js/core/ai-chat.js',
  './js/core/ai-models.js',
  './js/core/ai-questions.js',
  './js/core/ai-schemas.js',
  './js/core/ai-settings.js',
  './js/core/ai-summary.js',
  './js/core/ai-workout.js',
  './js/core/ai-exercise.js',
  './js/ai/claude.js',
  './js/ai/client.js',
  './js/ai/gemini.js',
  './js/ai/http.js',
  './js/ai/image.js',
  './js/ai/index.js',
  './js/ai/jobs.js',
  './js/ai/prompts.js',
  './js/ai/summary-text.js',
  './js/ui/ai-maker.js',
  './js/ui/ai-parts.js',
  './js/ui/ai-review.js',
  './js/ui/ai-send-sheet.js',
  './js/ui/ai-settings-sheet.js',
  './js/ui/tiles/coach-tile.js',
  './js/ui/views/coach.js',
  // 4.12 friends (D76)
  './js/core/social.js', './js/core/social-settings.js',
  './js/social/index.js', './js/social/demo.js', './js/social/server.js', './js/social/error.js', './js/social/media.js',
  './js/ui/social-parts.js', './js/ui/social-sheets.js', './js/ui/social-share.js', './js/ui/social-cheer.js', './js/ui/tiles/friends-tile.js',
  './js/ui/views/friends.js',
  './js/core/main-tabs.js', './js/ui/tiles/progress-tile.js',   // 4.15 Friends in the bar (D79)
  // 4.6 the search of the whole app (D69): the rules, the words, what can be found, the sheet
  './js/core/search.js',
  './js/core/search-words.js',
  './js/ui/search.js',
  './js/ui/search-index.js',
  './js/ui/settings-map.js',
  './js/ui/exercise-words.js',
  './js/ui/find-field.js',
  './js/ui/find-key.js',
  './js/ui/form-guard.js',
  './js/ui/add-to-workout.js',
  // 4.11 the plans (D75): the one truth, its rules, the mock-up shop, the test and its gate
  './config/plans.json',
  './js/core/levels.js',
  './js/shop/index.js',
  './js/shop/mock.js',
  './js/ui/levels.js',
  './js/ui/level-test.js',
  './js/ui/level-gate.js',
  './js/ui/level-sheets.js',
  './js/ui/views/plan.js',
];

/** The waits before the install asks again for the files that did not arrive whole (4.3.2); after the last it gives up. */
const ASK_AGAIN_MS = [1000, 4000, 10_000];

/**
 * 4.11 (D75): folders beside the app, under its address but not of it: the admin page and the website. All of them comes from
 * the network, never from the app's cache, and offline they get no app page in their place.
 */
const OTHER_PAGES = ['admin', 'site'];
/** The plans file: the newest from the network, the shell's copy when nobody answers within this time. */
const FRESH_DIR = 'config/';
const FRESH_MS = 3000;

/** Whether a path under the scope belongs to another page. */
const isOther = (rel) => OTHER_PAGES.some((dir) => rel === dir || rel.startsWith(`${dir}/`));

/** Same-origin responses under these folders are added to the cache when they were missing from it. */
const RUNTIME_DIRS = ['js/', 'css/', 'assets/'];

/**
 * Cache names the activate step deletes: ours (momentum-shell-*) except the current one. Never another app's.
 * @param {string[]} names caches.keys()
 * @param {string} [current]
 * @returns {string[]}
 */
function cachesToDelete(names, current = CACHE_NAME) {
  return (Array.isArray(names) ? names : [])
    .filter((name) => typeof name === 'string' && name.startsWith(CACHE_PREFIX) && name !== current);
}

/** Absolute URL of a shell path ('./js/app.js') under this worker's folder. */
function shellUrl(path) {
  return new URL(path, self.location.href).href;
}

/**
 * The URL the install downloads a shell path from: the plain URL plus ?v=<VERSION>. A CDN caches every distinct URL
 * on its own, so this one cannot be answered from a copy of the previous version (the plain URL can, for minutes).
 * Asked for again (4.3.2) a file gets a URL of its own each time (&again=1): the CDN keeps an empty answer for minutes too.
 */
function versionedUrl(path, version = VERSION, again = 0) {
  const url = new URL(path, self.location.href);
  url.searchParams.set('v', version);
  if (again) url.searchParams.set('again', String(again));
  return url.href;
}

/** Path of `url` relative to the scope folder, or null when it lies outside it. */
function scopeRelative(url) {
  const base = new URL('./', self.location.href).pathname;
  return url.pathname.startsWith(base) ? url.pathname.slice(base.length) : null;
}

self.addEventListener('install', (event) => {
  event.waitUntil(precache());
});

/**
 * One shell file, whole. Throws when nobody answers, on an error status, when the body breaks off and when there is
 * nothing in it (4.3.1): no shell file is empty, and a stored empty index.html is a blank page until the next version,
 * with no boot watchdog in it to repair anything.
 */
async function download(path, again) {
  const response = await fetch(new Request(versionedUrl(path, VERSION, again), { cache: 'reload' }));
  if (!response || !response.ok) throw new Error(`HTTP ${response ? response.status : 'error'}`);
  // 1.2: read a copy of the body to the end now (the response keeps it buffered for cache.put), so each download
  // finishes at once. Unread, every body held its connection until all were in: over HTTP/1.1 (6 connections
  // per host) the other downloads then never started and the install hung.
  const body = await response.clone().arrayBuffer();
  if (!body.byteLength) throw new Error('empty');
  return response;
}

/**
 * Install: download every shell file (<path>?v=<VERSION>, cache: 'reload' so the browser's HTTP cache is skipped
 * too), then cache them under their plain URLs. Files that did not arrive whole are asked for again, those alone
 * (4.3.2: one connection lost among the hundreds of downloads used to throw all of them away). One still missing after
 * the last try fails the install, so the old, complete worker and cache stay; the next update check starts over. A
 * partial cache would activate later and leave an offline launch with a module graph that cannot load (a blank
 * screen). A cache this install created is deleted again when storing fails part-way (never one that was already there).
 */
async function precache() {
  const fetched = new Map();   // plain URL → its response
  let missing = PRECACHE;
  for (let again = 0; ; again += 1) {
    const failed = [];
    await Promise.all(missing.map(async (path) => {
      try {
        fetched.set(shellUrl(path), await download(path, again));
      } catch (err) {
        failed.push(path);
        console.warn(`[sw] could not precache ${path}`, err);
      }
    }));
    missing = failed;
    if (!missing.length || again === ASK_AGAIN_MS.length) break;
    await new Promise((resolve) => setTimeout(resolve, ASK_AGAIN_MS[again]));
  }
  if (missing.length) {
    const core = missing.filter((path) => CORE_FILES.includes(path));
    const rest = missing.filter((path) => !CORE_FILES.includes(path));
    throw new Error(`[sw] app shell incomplete: ${[...core, ...rest].join(', ')}`);
  }
  const existed = (await caches.keys()).includes(CACHE_NAME);
  const cache = await caches.open(CACHE_NAME);
  try {
    await Promise.all([...fetched].map(([url, response]) => cache.put(url, response)));
  } catch (err) {
    if (!existed) await caches.delete(CACHE_NAME).catch(() => {});
    throw err;
  }
}

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(cachesToDelete(names).map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  const data = event.data;
  if (data === 'SKIP_WAITING' || (data && data.type === 'SKIP_WAITING')) self.skipWaiting();
});

// 1.1 interval alerts (UX §7.19, ARCHITECTURE §10 D15): a tap on the phone notification brings Momentum back.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(focusMomentum());
});

/**
 * Focus an open Momentum window (only pages under this scope: other apps share a github.io origin), else open the
 * scope. Never a second window next to an open one (the one-window lock would refuse it).
 */
async function focusMomentum() {
  const scope = new URL('./', self.location.href).href;
  const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  const mine = windows.filter((c) => typeof c.url === 'string' && c.url.startsWith(scope));
  const win = mine.find((c) => c.focused) ?? mine.find((c) => c.visibilityState === 'visible') ?? mine[0];
  if (win) {
    try { await win.focus(); } catch (err) { console.warn('[sw] could not focus Momentum', err); }
    return;
  }
  if (self.clients.openWindow) await self.clients.openWindow(scope);
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  const rel = scopeRelative(url);
  if (rel === null || isOther(rel)) return;   // 4.11: the browser fetches it itself
  if (rel.startsWith(FRESH_DIR)) {
    event.respondWith(networkFirst(request));
    return;
  }
  if (request.mode === 'navigate') {
    event.respondWith(navigation(request, rel));
    return;
  }
  event.respondWith(cacheFirst(request, rel));
});

/** The app page (scope root or index.html, any query / hash) comes from the cache; other pages network first. */
async function navigation(request, rel) {
  if (rel === '' || rel === 'index.html') {
    const shell = await cachedShell();
    if (shell) return shell;
    return fetch(request);
  }
  try {
    return await fetch(request);
  } catch (err) {
    const shell = await cachedShell();
    if (shell) return shell;
    throw err;
  }
}

/** Newest first, the shell's copy when the network does not answer in time, with nothing or with an error. Nothing is stored. */
async function networkFirst(request) {
  const cached = await fromShell(request);
  const fresh = fetch(request).then(async (response) => {
    if (!response?.ok || !(await response.clone().arrayBuffer()).byteLength) throw new Error('no file');   // 4.3.1: never an empty one
    return response;
  });
  if (!cached) return fresh;
  const late = new Promise((resolve) => setTimeout(resolve, FRESH_MS, cached));
  return Promise.race([fresh.catch(() => cached), late]);
}

async function cachedShell() {
  for (const path of ['./index.html', './']) {
    const hit = await caches.match(shellUrl(path), { cacheName: CACHE_NAME });
    if (hit) return hit;
  }
  return null;
}

/**
 * 4.16.1: a file of the shell by its exact address, a direct lookup; only when that finds nothing (a ?retry= of a module)
 * without its query. With ignoreSearch Chromium opens every entry of the cache for each file: seconds at a start on a phone.
 */
async function fromShell(request) {
  return await caches.match(request, { cacheName: CACHE_NAME })
    ?? caches.match(request, { cacheName: CACHE_NAME, ignoreSearch: true });
}

async function cacheFirst(request, rel) {
  const cached = await fromShell(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response && response.ok && response.type === 'basic' && RUNTIME_DIRS.some((dir) => rel.startsWith(dir))) {
    const copy = response.clone();
    copy.clone().arrayBuffer().then(async (body) => {
      if (body.byteLength) await (await caches.open(CACHE_NAME)).put(request, copy);   // 4.3.1: never an empty one
    }).catch(() => {});
  }
  return response;
}

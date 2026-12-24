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
// 4.17.1: an update downloads only what changed. HASHES says what is in each file: one that is the same in the old cache is
// copied from there, and one that came empty, cut or from the old version is known by it and asked for again (see precache).
// VERSION must equal APP_VERSION in js/app.js and PRECACHE must list every shell file (tests/app-logic.test.mjs).

const VERSION = '4.22.0';
const CACHE_PREFIX = 'momentum-shell-';
const CACHE_NAME = `${CACHE_PREFIX}${VERSION}`;
/** 4.17.1: good downloads of an update that is not complete yet, for the next try. Goes with the older caches. */
const PART_CACHE = `${CACHE_PREFIX}part`;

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
  './js/figure/mo.js',             // 4.22 which exercises the person shows (D87)
  './js/figure/move.js',           // 4.4 a movement the rider filmed, as a figure (D67)
  './js/figure/poses.js',
  './js/figure/poses-proto.js',
  './js/figure/poses-floor.js',
  './js/figure/poses-moving.js',
  './js/figure/poses-band.js',
  './js/figure/poses-front.js',
  './js/data/strength-repair.js',
  './js/ui/figure.js',
  './js/ui/mo-clip.js',            // 4.22 the person's clips (D87)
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
  './js/figure/poses-4-20-a.js',
  './js/figure/poses-4-20-b.js',
  './js/figure/poses-4-20-c.js',
  './js/figure/poses-4-20-d.js',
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
  // 4.19.0 an activity added by hand (D84): its rules, the sheet, its words
  './js/core/hand.js',
  './js/ui/hand-sheet.js',
  './js/ui/hand-words.js',
  // 4.21.0 food and weight in one line (D86): the Food card's last row, the number the log suggests
  './js/core/food-back.js',
  './js/core/food-log-goal.js',
];

/**
 * 4.17.1: what is in each PRECACHE file, in that order: the start of its SHA-256 (hashOf), '-' for one that may change without
 * a release (FRESH_DIR). It stands in this file and not in one of its own, of which a browser may keep an old copy for
 * minutes. Written by `node tools/release/hashes.mjs`, never by hand; npm test says when it has to run again.
 */
// hashes: begin
const HASHES = `
aXBC9bPzklwp aXBC9bPzklwp +WUN9XoJI3A2 Z7yqOB4TfUCc rOQDPnALJWeN J+6HF0JFHmPm rVeD4J19wkzS bTQQTB8ysm7K
1Q4c/E9zotie YU8AdD9jr9EF 1xhyfIwDPV5P eeU6aPolPotU G6JPdxedeFCo lxYGVrpYfvPZ q2LzR+k+Pv6n 6E1KocUrYq05
5jljjhoMENlZ gl3reK37a9uZ krKw/fZdofA5 UKAqYP1uoCUy FxnHtgUCTznw qq42aSVTX5C6 cWgGNdBG6sMJ 6GoAvG9Tcu/7
XQ8OlkxRyBmR gLu1We5xjmVa 5vpTaoL+zroO 4hdpQ8yfBjRT 0GnjyN5eoiip KPYa6g3gDfiT i5gojte0CGaa 3/FBvKqaGjHR
hdIQPavSSMd9 GD5FqV7bVU3x FssrQWjuqW+b dLZLhTLWT/xS xwCuJy9kHCkS tJ4lty1lvbeZ kqjsbYCkEIKS pM8v9TQwB4Rc
rG7qg109VTjm AmmmqobEMmIL +iIhte5z2MUJ sHJQIghMTyjL VJ3BPDU1+8j8 YGIFGay+HQ9W QE2Oy+jJ73kq mVWSyWitO+Bd
lTr8j9UqnfAn 0eFKhg5hcHT2 ZIdebsC36nrv l7SQEmp7bX+D 52c4JCMS2sVB WvNJc5SYJncr nbTCGMdIBtK/ EAXHOEvZms3z
nKXWajo/e7Ek fZ60/AAp6eGb wUJrF6/9F3fN it1dbk4hMaX+ ASZ+aN5qWOv6 5akfFGgWzQkD WM/EZLU8CVWE zPIsEc8d/Uyx
gwPuz20x4aug vjGvl4FnbEL8 vHNsC31L67m7 9OS9wEx372rV AIBGttpCuh0n V/HfNs8h1EaE Kt+8pV9SiPvo 4J+gDFyWcbHq
+6NNGBHkIZC9 eVk6Np0XmWtt efYBZCvlXEEF Rb3ihOEHpC51 /OC5NFtvW820 vEkAk0q5tEex RUPRkyEKCLIO eHq+HDsdR4HV
SJUgH6CjUZA7 Scym+xg9Tkcx 0JqSkWi9Ej/6 1hELa2n5AbqO GrJ/lWf1FmHc 9M+EPQIIlIT8 LqHhZCzqS/d2 qaWBTIDG1Z+s
j7E2TauYxDUv zob0LQP5+GLf GFC+/JHy58IH Ytm663fKVRUM GBTrhDeg2Rxp gYWVSIcqsfhy 3+LNQi77IxXN iVmT3IROiOf4
WnuqdSOSzXel xlFugCWk/ffo 2e+Cti4BzXdb Qm/mgQkjHN6d cOlZDv5+KgUs 62N+zkAqlPBU Wn/k+lE3uNA/ NzICUjbcakgZ
NzyT3FEPbMGu M/OcK2n/hJww qplVT5RtvUSq nDadSSHPfZeT GYhjp2MdTVOR UZ8FES6BjDw6 ZUdkUPc4R+fx tHs6qdYDvE1h
ELemLHXSzdVN Tu9+LWQtRi66 fQvZYMo89y27 1mlE7V0mmABJ oyWi5W9ej4b0 SB2h1LyPtsTo ir669qWgKp56 8acV+P6kmFus
PP+ENgJISeAe hE8p1gAFq5yE GPZeU6ImIcwF cond932F0ntw 0fge5dU33ttp 6rFmMyxq2xi2 olQAGEbnR9Vr E7KN8JsJfPqR
NHck8m+iCdSL a7/y8o8DEDs/ wFksPFk3cybV 88CSLSC+ML8M SYyhCsk8Lvez q2aoqXEyPBGO dkK8MvvjEtuc qmAyvC+zH9Lx
7gjOIo9SgoHe rW6ghcv5xdgy H22JTiKwUJ+K St/KpD5wJVHU KUd1jaMqX9Ho gTHLCYPoQa18 3PzGsWLnE8L7 lTacrBpuiQoo
JK409n5qiVgX fQu2VUmCcRFV RO75jusmO8eh VAuDtM0HwO7H NK1sBqjX2h9N Gy/jt7EAZ5yI FPEILoX5n2vS IO8D0WZurgXs
chNNS+ekNajw xEn3vUKFxsuM V5B/g9jPOVPs ftxHGTzHfM4M v40Zc5t8i/7K XcuAIJ9pIzM0 Ex24dzOtn4L9 eTklGUidX3Hk
2EnvDcdcLPtO 9b1qkQUry4hp dbVxXJp+bbDG NZh/wlGoU5Ti D8KWY8LTL7hI 6qRCgiZC1l45 aTXtykkgx/ho PpNVnzmrGrod
2pTctIMjMv7H GZkWtutY/v/A 3NEN+mdA1A5W RD0CrJALBc4S +0Xk/0LZPrU7 HAA/xtKz6eqA hKVPwXlhjX+S bfky+iOJo550
bTyZ/ONFg22h l95AWwATYnx4 xAjMwENCz8oG ozAU5nDCiF6o fmUxpc22xgz5 BoCn+pDRdoxx XH84Q7gpyZdh Gbe5/ObKld0c
aWmsky4vEUBx GEn1Mnq7KLxD jjp1YqRVKXfY 7eIPgNmq26Ob mJrV1HcA6OTb eKQ1ZdHQqkKS 7CY/dGL9OdbP VpM0DIV04cwD
//6fi53HJZk7 ZquYOjuhwe4Y IG8oOIggesAz E9ztLC1uDPjP jMN25/Q9+KaQ pVn06HnheYuZ YZZTXytH/YLC /uo4L1VQi3Dm
1v94Bu2CyCTi /8QVOI4D3hm4 Uatzjxwb4tlI CcZAWJqohCnH dYXOgq/PSnTy 9Tq80Ip/8P4q jbPwaLKSXWPZ kZXjT8dGtffF
bUWfhhkUSqS9 7Mr1SjNqjLea 7ozGilJfYVC8 Iy4FNc5nFFML 4yODt5P7p5Lw cCn5qJM4HHrz Lz5fOPD+Ia+R 8itAiRuxX38a
n2Qv2pGTL5k4 94yZA1agPuMl Uluy3bt1J05u fZEeHVJR3FHr ry+3F1zNuG6P A1Hnl3s9Jhp9 LYYdHLztUnXk 7ZFM2bjd22S4
w/L1nHthr6G8 vQIsZUVbxoqd oNIXusVcFxnu tAYuqXADvZVi aaqjco3hbVWg 23Qf/Y/2S758 Gc7emSZfciXY iEVfwK42+sAN
rIWmtg8H+2fG ZqTYlQgNDRjV pvMY7/LCJfrS tWL8zOCIrIdU 5Psjwsq3+PeO vKYkwQ030cYH JEv6PzXd4fA2 DLC4skkpZJH3
ZHlZCQG3X8AF 8TQzXEoB+F1+ dy0CToP1G1h1 2Bd1sWfQV6ku 4NDMSyammDxv 3NqowclBy+1f zlkFPndt+Jne pws3fY7U6U3Y
N7GXZd6ISpoh cYpjsqS1N6e9 Tt+4UoKuzYu9 kp1bMA3KuhAb Jv/g61D7g6N9 ul2d4hk2+Mkz ikhQvw/1qyfc J0I3MFd5o25w
EPOHkNFkkOEL iZDg7J/Ne9rd SF8XMneSIi7C WuIdHaoVdckY 88IeYCiVSDmB FGVRxcpDCtHn nxMpv+f92zA5 22AR1ALSGIt3
IMx5Gn5pb7E0 iGzE0KSFv2pg 6H3JYJiTpAwq 6s+Y6ztYd/DM stQj3RVa+HyH cAzJ55ep3N8p GqTZ5u11XZJS Zh5tcTS9qiMU
OHbSJqvCbahs +IAidTZFjwHF KBgi5m4nd7Ux 11JXBPgu1fVE unt3oE8oO5ox kCrqeJrPhnzs 5giQ5VLtRrwu tS82OGM0/SV0
Yx3nF1IzXSsp TSbXHeOo8vkx D+K4N4lHUfpB uJx7axlWrknY pfmBivvhDIyJ lS0dB4sB0op6 b45xFoRLEhaY et5xoYF8sy5y
YxAsOK8Ps3cz grmmyV2Yc90T 4yBLhLoN6DoF DGhG5fepUyqm fHCd5+39qIRv HhrHV1tSY5qT zpv4Io8GexXc xIyk3dJIsmMi
vO2FnAf4onFP aGhh4wihzG50 Dp6rcoGvQSq3 DekFIAtJM671 BFWO9D6F1K15 rIptWtOchxte hWNsc0ULXm33 TkiK9oJ4kzQK
b+YztOiem7BZ PACM+dZUHfgy CFwfJVAj94Mj VEQJafm6jasV OrxiTRfsFWen jk3eWGe8mCPo cOXvaFb17ZsV kLqSqZIMVsV9
rsvaqh1KgIGe AowH5J0pCTk5 X4IlU7yYWtaZ SjM5yOwNr54b Lpen6nyOCarn u27pyuin+X99 ZSxvOX4Q5qBK jDCdTpxOLOYW
2vK5NlhJlm+s IlKKcusrWJ3/ PdXn0QkALGwN tHioaibwTFcY nOnLqwe48yPe FTSWbSodaBm1 7N9R89BeFNNx ORgi/36odr7L
mAYd5KONOix7 ImKjwggemsnE IKECUGytURJJ h0hkTt/LYU3B pOIxtLBuNfX8 MOMvYiWYPSvZ Qn6dT4j/a5su GQdpbccviR5N
tNgTBPdWI2Te hD+D/uyw3a0o YtPTZHSl0H8P 6TITFS6xQC8Q gIWii7zg4W63 +ZbEsKKo9tEv 4A/mEYUY2hHj dL22CSUUlVgB
62ylY7ygKZJf esuI62amn6Z2 cnmFP/laLnOo NcmMUhV0v2sk fc69zRCHcWI1 lAI1vJU3ekP6 nbL6i6/RtraU sD5tpjc9tPq1
bBzHJFlW1qg2 5YvcvR9TWzqw 6a2WmsNGCeWI Dju8izsvxcRi g+C2wEDL6sdj TcesZJkLN5nd 1DQf0fFt8+oG vuCd8TcREZ83
dj71TK9f9ywV ckgCTQRPt28S EQS0x6o0mgD/ O8GFgWI1kcaU Mk3YX/4uh7FT IVwLLEHL0eww js0ho/CTFxAF f/fOWVd2ioAz
6TJp4hqaAxDF SvBAw+Os7xI0 tO04jqGJD569 Zqq79Lqf+1/T 8/PhQxOqAT+U ytwoEO4o46MK taX8vbOXGLWW PILMwDgeDZyo
W+VrrhIq2zdG 4CvsT6GjAfSa q/cc3/0uJd8S 9du8xNYlMkot FF2TbdfNVIDU l2wOjTVGAyib UAwh1+Z1CQXW C+0ykKiF0mYe
CXCBUvuQnLcs CKjy1seAjvth FexoiiyqVsLp A9vtZiV4GleX 6rAemPgx8LPv KPPmkj4jLi5F rmTP94iXDWMp +jPnjl7Piyw9
tWwlZ5ssDWep gCE13JiupeDu Fd4p6dXyACAF Sru8ht++Yr2X j11MoPYsyRKh OFPdu/ADqyvY o376iavSm8Wo EHiPJiHINao+
pE0FwhP1S67O LUyZotGC8+ei f95pSl0SxFk6 xCuP6Vz1Elnm SkhBhVjaeN8f +czoHCOHZ6By jEvfatrrSdej tKfSrgMXC09Y
- CLaKBALto6Z5 9abPMxc4Y6no d7ArBZc5fHir EaBtkztBnXfI Ud0q/XDlPQGd xA/XxwqBw4gf BGXjQYDlsnBM
PdLRuQsRYjsZ qNa5MGUK0vOT egJ2y6lSQIVe flmMTj5JvY6f Bs3dJNRgumb4 yr07PeLAOZpo
`.trim().split(/\s+/);
// hashes: end

/** On this computer files change without a new list: there every install downloads everything, as before 4.17.1. */
const LOCAL = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])$/;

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

/**
 * 4.22 (D87): the clips and pictures of the exercises (js/figure/mo.js). They are many and change hardly ever, so they are no
 * part of the shell: each is kept from its first use on, in a cache that stays when a new version comes.
 */
const MO_DIR = 'assets/mo/';
const MO_CACHE = 'momentum-mo-1';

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

/** The start of a file's SHA-256, as tools/release/hashes.mjs writes it. @param {ArrayBuffer} body */
async function hashOf(body) {
  return btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256', body)).subarray(0, 9)));
}

/** Path → hash of every file that has one; null where the list is of no use. Throws when this browser cannot make a hash. */
async function listedHashes() {
  if (LOCAL.test(self.location.hostname) || HASHES.length !== PRECACHE.length) return null;
  await hashOf(new ArrayBuffer(0));
  return new Map(PRECACHE.map((path, i) => [path, HASHES[i]]).filter(([, hash]) => hash !== '-'));
}

/**
 * The files that are here already, in the cache of the old version or among the downloads of a try that was not finished.
 * @param {Map<string, string>} hashes @returns {Promise<Map<string, Response>>} plain URL → its response
 */
async function filesHere(hashes) {
  const names = (await caches.keys()).filter((name) => name.startsWith(CACHE_PREFIX));
  const stores = await Promise.all(names.map((name) => caches.open(name)));
  const found = new Map();
  await Promise.all([...hashes].map(async ([path, hash]) => {
    const url = shellUrl(path);
    for (const store of stores) {
      try {
        const hit = await store.match(url);
        if (hit && await hashOf(await hit.clone().arrayBuffer()) === hash) {
          found.set(url, hit);
          return;
        }
      } catch {
        // not readable: downloaded then
      }
    }
  }));
  return found;
}

/**
 * One shell file, whole. Throws when nobody answers, on an error status, when the body breaks off and when there is
 * nothing in it (4.3.1): no shell file is empty, and a stored empty index.html is a blank page until the next version,
 * with no boot watchdog in it to repair anything. 4.17.1: and when it is not the file of this version (`hash`): half of
 * it, or the old one from a server that has not changed yet.
 */
async function download(path, again, hash = null) {
  const response = await fetch(new Request(versionedUrl(path, VERSION, again), { cache: 'reload' }));
  if (!response || !response.ok) throw new Error(`HTTP ${response ? response.status : 'error'}`);
  // 1.2: read a copy of the body to the end now (the response keeps it buffered for cache.put), so each download
  // finishes at once. Unread, every body held its connection until all were in: over HTTP/1.1 (6 connections
  // per host) the other downloads then never started and the install hung.
  const body = await response.clone().arrayBuffer();
  if (!body.byteLength) throw new Error('empty');
  if (hash && await hashOf(body).catch(() => hash) !== hash) throw new Error('not the file of this version');
  return response;
}

/**
 * Install: the shell of this version, whole, or nothing. 4.17.1: with the list of hashes only the files that are not here
 * yet are downloaded. Whatever goes wrong in that, but a file that does not come, ends in the plain download of everything,
 * as before 4.17.1: never an app that cannot update.
 */
async function precache() {
  const hashes = await listedHashes().catch(() => null);
  if (hashes) {
    try {
      await install(hashes);
      return;
    } catch (err) {
      if (err?.incomplete) throw err;
      console.warn('[sw] everything is downloaded instead', err);
      await caches.delete(PART_CACHE).catch(() => {});   // room for it
    }
  }
  await install(null, hashes);
}

/**
 * Download every shell file (<path>?v=<VERSION>, cache: 'reload' so the browser's HTTP cache is skipped
 * too), then cache them under their plain URLs. Files that did not arrive whole are asked for again, those alone
 * (4.3.2: one connection lost among the hundreds of downloads used to throw all of them away). One still missing after
 * the last try fails the install, so the old, complete worker and cache stay; the next update check starts over. A
 * partial cache would activate later and leave an offline launch with a module graph that cannot load (a blank
 * screen). A cache this install created is deleted again when storing fails part-way (never one that was already there).
 * 4.17.1: with `hashes` the files that are here already are not downloaded, and each one that is stands in PART_CACHE until
 * all are there: the next try goes on from it.
 * @param {Map<string, string>|null} hashes path → what is in it; null: copy nothing, download all (a dev host, a fault)
 * @param {Map<string, string>|null} [check] what each download has to be (after a fault still the list)
 */
async function install(hashes, check = hashes) {
  const fetched = hashes ? await filesHere(hashes) : new Map();   // plain URL → its response
  let missing = PRECACHE.filter((path) => !fetched.has(shellUrl(path)));
  const part = hashes && missing.length ? await caches.open(PART_CACHE) : null;
  for (let again = 0; ; again += 1) {
    const failed = [];
    await Promise.all(missing.map(async (path) => {
      try {
        const hash = check?.get(path) ?? null;
        const response = await download(path, again, hash);
        if (part && hash) await part.put(shellUrl(path), response.clone()).catch(() => {});
        fetched.set(shellUrl(path), response);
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
    throw Object.assign(new Error(`[sw] app shell incomplete: ${[...core, ...rest].join(', ')}`), { incomplete: true });
  }
  const existed = (await caches.keys()).includes(CACHE_NAME);
  const cache = await caches.open(CACHE_NAME);
  try {
    await Promise.all([...fetched].map(([url, response]) => cache.put(url, response)));
  } catch (err) {
    if (!existed) await caches.delete(CACHE_NAME).catch(() => {});
    throw err;
  }
  await caches.delete(PART_CACHE).catch(() => {});
}

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    // 4.17.1: while a newer version installs or waits nothing is deleted, or its files would go too; its activate clears up
    const newer = self.registration?.installing || self.registration?.waiting;
    const names = newer ? [] : await caches.keys();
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
  if (rel.startsWith(MO_DIR)) {
    if (!request.headers?.has?.('range')) event.respondWith(kept(request));   // the app asks for whole files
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

/** 4.22: a clip or picture of an exercise, from its own cache; the first time from the network, kept if it is whole. */
async function kept(request) {
  const cache = await caches.open(MO_CACHE).catch(() => null);
  const here = await cache?.match(request).catch(() => null);
  if (here) return here;
  let response = await fetch(request);
  if (response?.ok && !await isWhole(response)) response = await fetch(new Request(request.url, { cache: 'reload' }));   // past the browser's own copy
  if (!response?.ok) return response;
  if (!await isWhole(response)) return Response.error();   // never an empty or a cut one: it would stay for good
  await cache?.put(request, response.clone()).catch(() => {});   // no room: shown, not kept
  return response;
}

/** A webp says its length at its start; the boxes of an mp4 say theirs, and together they are the file. */
async function isWhole(response) {
  const body = await response.clone().arrayBuffer(), n = body.byteLength, view = new DataView(body);
  if (n < 12) return false;
  if (view.getUint32(0) === 0x52494646) return view.getUint32(4, true) + 8 === n;   // "RIFF"
  let at = 0;
  for (let size; at + 8 <= n; at += size) if ((size = view.getUint32(at)) < 8) return false;
  return at === n;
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

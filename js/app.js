// Momentum bootstrap and wiring (ARCHITECTURE §9, CONTRACT_CHANGES §8.1–8.2 and §9 steps 0–12, lead decisions D3,
// D5, D8): the shared ctx, the hash router (lazy views with a friendly placeholder, active-ride pin, overlay-aware
// Back, <html data-route / data-ride / data-lock>), BLE → recorder → cue wiring, 250 ms ticks, wake lock, crash-safety
// snapshots, the finish / discard / resume pipelines, crash recovery, the first start, the one-window Web Lock, the
// service-worker update flow, install capture, the theme (1.2, D18: <html data-theme>, the status-bar colour and the
// localStorage mirror index.html paints from) and D13 (letting go of the bike in the background or on an unused
// computer, so another phone or computer can connect). Pure helpers are exported for tests (app-logic, release);
// nothing runs on import outside a browser. Dev hosts: ?nolock=1, ?db=<name>, ?sw=1 (no SW on localhost without it);
// ?demo=1. 2.0 (S0): the routes of the Workouts tab, a workout page and the player (#/workouts, #/workout/<id>,
// #/train), the five tabs (TABS, tabsFor, tabTap) and the pure pinRoute() / activityKind() of PLAN §3.11.
// 2.0 (H5, ARCHITECTURE §10 D35, D36): the live strength workout — ctx.strength (the engine, ticked here like the
// recorder), ctx.train (js/ui/train-controller.js), ctx.library (kv 'library'), ctx.activity(); rideActive() split
// into the bike-only rideActive() and activityActive() / liveKind() (PLAN §3.11's 22 + 22 call sites); the away rule's
// setHidden() from the visibility, freeze, resume and pagehide handlers; kv 'activeStrength' snapshots, the recovery
// chain ride → strength, persistStrength, the wake lock for any workout, no ride during a workout, the update toast
// after it, ?fast=<n> on dev hosts (the engine's clock n times faster) and the strength repair pass at start-up.
// 2.1 (S0; 2.1 has no app.js owner): the strength editor's route (#/edit/<id>, two segments, no tab, the tab bar hidden)
// and the parents of the Settings hub's pages (→ #/settings) and of #/diagnostics (→ #/settings?section=devices).

import './native/install.js';   // 3.8.0 first: inside the Android app, Web Bluetooth and the rest (ARCHITECTURE §11)
import { nativeApp } from './native/install.js';   // 3.9.0 the app's bridge, for the live notification
import { createLiveService, noteValues } from './native/live.js';   // 3.9.0 (ARCHITECTURE §11.5)
import { startPhoneExtras } from './ui/phone-extras.js';   // Health Connect, widget, reminders (ARCHITECTURE §11.7)
import { Emitter } from './core/emitter.js';
import * as format from './core/format.js';
import { goalSec, isRide } from './core/activity.js';
import { LIBRARY_KV, LIBRARY_LIMITS, LIBRARY_VERSION, validateLibrary } from './core/library.js';
import { profileWeightFromLog } from './core/weight.js';   // D54 weight control: the latest weigh-in is the weight
import { createWeightStore, weightSource } from './data/weight-store.js';
import { profileHeightFromLog } from './core/height.js';   // 4.0: a measured height is the profile's
import { createHealthStores } from './data/health-stores.js';   // 4.0 (D59): ctx.health, the health trackers' logs
import { createAi } from './ai/index.js';   // 4.0 (D62): ctx.ai, the rider's own AI key (Claude or Gemini)
import {
  ACCENT_KEY, OPTIONS, THEME_COLOR, THEME_KEY, mergeSettings, numScale, patchSettings, resolveTheme,
} from './core/settings.js';
import { BikeConnection } from './ble/bike.js';
import { BikeHub } from './ble/hub.js';
import { HeartRateMonitor } from './ble/hrm.js';
import { SimulatedBike } from './ble/sim.js';
import { AlertTracker, HrAlertTracker, alertConfig } from './ride/alerts.js';
import { CueEngine } from './ride/cues.js';
import * as metrics from './ride/metrics.js';
import { RideRecorder } from './ride/recorder.js';
import { STRENGTH_EVENTS, STRENGTH_SNAPSHOT_KIND, STRENGTH_SNAPSHOT_VERSION, StrengthRecorder } from './train/strength-run.js';
import { StrengthCues } from './train/strength-cues.js';
import { CLOUD, cloudReady } from './cloud/config.js';   // 3.10 accounts and cloud sync (ARCHITECTURE §12)
import { createAuth } from './cloud/auth.js';
import { createSync } from './cloud/sync.js';
import { createConsent } from './cloud/consent.js';   // 4.14 consent for health data on the server (D78)
import { strengthAchievements } from './train/strength-records.js';
import { summarizeStrength } from './train/strength-summary.js';
import * as dbModule from './data/db.js';
import * as exporter from './data/export.js';
import { repairStrengthRecords } from './data/strength-repair.js';   // 2.0 (D32, PLAN §1.8): the repair pass
import * as charts from './ui/charts.js';
import * as dom from './ui/dom.js';
import * as feedback from './ui/feedback.js';
import { initRace, raceRecordFor, raceRecoveryDiscarded } from './ui/race.js';   // 1.4 race your past self (D24)
import * as rideAlert from './ui/ride-alert.js';
import * as strings from './ui/strings.js';
import { SETUP_GUARD_KEY, TOUR_GUARD_KEY } from './ui/back-guard.js';
import { startWorkoutFeedback } from './ui/workout-audio.js';   // 1.3 guided workouts (UX §7.24)
import { formsUnsaved, whenFormsClose } from './ui/form-guard.js';   // 4.17.0 no reload over a form with changes
import { planRideResumed, planRideSaved } from './ui/training-plan.js';   // 1.3 training plans (UX §7.26, D22)
import { setOwnPlanSources } from './core/plans.js';   // 3.3 your own training plans (D49)
import { ownMoves } from './core/moves.js';   // 4.4 the movements the rider filmed (D67)
import { stopFloating } from './ui/floating-pip.js';   // 1.5 floating numbers (UX §7.33, D29): closed on lock loss
import { startStrengthFeedback } from './ui/strength-audio.js';   // 2.0 a workout's tones and voice (H8)
import { RETRY, createTrainController, workoutName } from './ui/train-controller.js';   // 2.0 ctx.train (D36)
import { createComboRunner } from './ui/combo-run.js';   // 2.4.2 Sessions, ctx.combo (D45)
import { wireAutoStart } from './ui/auto-start.js';   // 3.14 pedalling asks what to start (D56)
import { LANG_KEY, resolveLang } from './i18n/locale.js';   // 2.2 the UI language's mirror (UX §7.41)
import { dayKey } from './core/day.js';   // 4.16.1: the 'day' event
import { helloAction, helloInHash, shareInHash } from './core/share-code.js';   // 2.3 share links (D42); 2.10.2 hello
import { isFindKey } from './ui/find-key.js';   // 4.6 the search of the whole app (D69)
import { wireLevels } from './ui/level-test.js';   // 4.11 the plans: Free, Plus, Pro, Family (D75)
import { newerVersion } from './core/app-update.js';   // 2.3.5: Check for updates
import { onOutdoor, outdoorState, outdoorStats, pauseOutdoor, recoverOutdoor, resumeOutdoor } from './ui/outdoor-run.js';   // 2.13.0 outdoor recording (D43)
import { createSocial, socialCloud } from './social/index.js';   // 4.12 (D76)
import { friendsTab } from './core/main-tabs.js';   // 4.15 (D79)
import { sharedKindOf } from './core/exercises.js';
import { startCheers } from './ui/social-cheer.js';
import { machineState, machineStats, machineType, onMachine, pauseMachine, recoverMachine, resumeMachine } from './ui/machine-run.js';   // 3.13 machines (D55)
import { handoffChannelName, isRepeat, keptShare, launchRide, launchShare, listenForShares, sendToHolder }
  from './core/share-handoff.js';   // 2.3.3 links to the open app; 2.3.4 a link kept across an update
import { landingOf, linkHash, linkInUrl, parseLink, sameLaunch } from './core/app-links.js';   // 4.16 shortcuts, widgets

// ---- constants ---------------------------------------------------------------------------------------------------

/** App version shown in Settings; sw.js VERSION must be the same string (tests assert it). */
export const APP_VERSION = '4.22.2';

/** Web Lock that keeps Momentum to one live window (UX §3.1, D3). */
export const LOCK_NAME = 'momentum-main';

/** Timings in ms. */
export const TIMING = Object.freeze({
  tickMs: 250,              // D5: recorder.tick() cadence
  cueTickMs: 1000,          // cues.onTick(recorder.stats())
  snapshotMs: 5000,         // D8: crash-safety snapshot while a ride is active
  resumeWindowMs: 300_000,  // kv 'lastFinished' / "Resume ride" (UX §5.3 item 6)
  demoPedalMs: 2000,        // UX §7.16: the demo rider starts pedalling after 2 s
  levelSaveMs: 600,         // settings.bike.level is persisted this long after the last change
  stealSettleMs: 500,       // after "Use here": time for the other window to flush its snapshot
  historySettleMs: 200,     // router.go() waits this long for an overlay / guard history.back() to land
  transitionGuardMs: 600,   // a view transition whose update callback has not run by then (no frames) swaps anyway
  updateAfterFormMs: 11_000, // 4.17.0 a form closed: "Saved" or its Undo first, then the update it held back
  updateCheckMs: 3_600_000, // look for a new service worker at most hourly (on return to the page)
  backgroundReleaseMs: 30_000, // D13, a computer: hidden this long with no ride → let go of the bike and the strap
  phoneBackgroundReleaseMs: 180_000, // D13 (L1), a phone or tablet: the same after 3 min (the screen goes dark first)
  idleReleaseMs: 180_000,   // D13, computers only: visible, no ride, no tap / key / wheel / pedalling this long → same
  gestureEndMs: 1000,       // D13: after an idle release a tap reconnects once it ended (its click), at the latest then
});

/** Short-ride rule (UX §5.3 item 3, §7.5): moving time < 60 s or distance < 200 m. */
export const SHORT_RIDE = Object.freeze({ movingSec: 60, distanceM: 200 });

/** Every data-route value (UX §3.1). */
export const ROUTES = Object.freeze(['ride', 'history', 'detail', 'summary', 'progress', 'settings', 'diagnostics',
  'badges', 'year',   // 1.4 badges (UX §5.6.1), year in review (UX §7.31): sub-pages of Progress
  'workouts', 'workout', 'train',   // 2.0 the Workouts tab, a workout page, the player (UX §3.2, D36, D39)
  'edit',   // 2.1 the strength editor, #/edit/<id> (UX §3.2, §5.15; 2.4 the session builder)
  'challenge',   // 2.3.2 a challenge with friends, #/challenge/<id> (UX §9.30)
  'myplan',   // 2.4.1 a plan of your own, #/myplan/<id> (UX §7.46)
  'combo',   // 2.4.2 a session, #/combo/<id> (UX §7.47)
  'outdoor',   // 2.13.0 a walk, run or ride outside, #/outdoor (UX §7.53, D43)
  'machine',   // 3.13 a treadmill, rower or cross-trainer, #/machine (UX §7.69, D55)
  'stats',   // 3.0 (D46): the detailed Progress cards, #/stats?only=<section>
  'create',   // 3.5 (D51): the Create tab, #/create — everything you make or change
  'weight',   // D54 weight control, #/weight (UX §7.68); 4.0: the Body tab's first page
  // 4.0 the health app (D61): the start page; Nutrition's pages; Body's (4.7: the measurements, D70); the AI coach
  'today', 'food', 'water', 'fasting', 'supplements', 'measures', 'height', 'coach',
  'plan',   // 4.11 (D75): the plan somebody has, #/plan (UX §7.83)
  'friends']);   // 4.12 (D76): the feed, the people, the challenges, the groups

const VIEW_MODULES = Object.freeze({
  ride: './ui/views/ride.js',
  detail: './ui/views/detail.js',
  history: './ui/views/history.js',
  // 3.0 (D46): the Progress tab is History and Progress in one page (views/history.js); the cards that were on the
  // Progress page are its "stats" pages (views/progress.js, #/stats?only=<section>)
  progress: './ui/views/history.js',
  stats: './ui/views/progress.js',
  settings: './ui/views/settings.js',
  diagnostics: './ui/views/diagnostics.js',
  badges: './ui/views/badges.js',   // 1.4 badges (UX §5.6.1, D26)
  year: './ui/views/year.js',   // 1.4 year in review (UX §7.31): a Progress sub-page
  workouts: './ui/views/workouts.js',   // 2.0 the Workouts tab (UX §5.13, D39)
  workout: './ui/views/workout.js',   // 2.0 a workout page, #/workout/<id> (UX §5.13)
  train: './ui/views/train.js',   // 2.0 the player, #/train (UX §5.16, D36)
  edit: './ui/views/edit.js',   // 2.1 the strength editor, #/edit/<id> (UX §5.15, D34)
  challenge: './ui/views/challenge.js',   // 2.3.2 a challenge's page, #/challenge/<id> (UX §9.30)
  myplan: './ui/views/my-plan.js',   // 2.4.1 a plan of your own, #/myplan/<id> (UX §7.46)
  combo: './ui/views/combo.js',   // 2.4.2 a session, #/combo/<id> (UX §7.47)
  outdoor: './ui/views/outdoor.js',   // 2.13.0 outdoor recording, #/outdoor (UX §7.53, D43)
  machine: './ui/views/machine.js',   // 3.13 machines, #/machine (UX §7.69, D55)
  create: './ui/views/create.js',   // 3.5 (D51): the Create tab — views/workouts.js in its "make" mode
  weight: './ui/views/weight.js',   // D54 weight control (UX §7.68); 4.0: the Body tab's first page
  today: './ui/views/today.js',   // 4.0 (D61): the start page
  food: './ui/views/food.js',
  water: './ui/views/water.js',
  fasting: './ui/views/fasting.js',
  supplements: './ui/views/supplements.js',
  measures: './ui/views/measures.js',   // 4.7 body measurements and body fat (D70)
  height: './ui/views/height.js',
  coach: './ui/views/coach.js',
  plan: './ui/views/plan.js',   // 4.11 the plans (D75)
  friends: './ui/views/friends.js',   // 4.12 (D76)
});
/** 4.22: this long after the start the exercises' clips are loaded ahead. */
const PICTURES_AFTER_MS = 15_000;
const LAZY_MODULES = Object.freeze({
  sheets: './ui/sheets.js',
  liveSheets: './ui/live-sheets.js',
  setup: './ui/views/setup.js',   // 4.9 (D72): the first start, and "Set up my goals"
  search: './ui/search.js',   // 4.6 (D69): ready before the first tap, so the keyboard opens with it
  tour: './ui/tour.js',   // 4.10 (D74): the walkthrough
});
const SIMPLE_ROUTES = new Set(['history', 'progress', 'stats', 'settings', 'diagnostics',
  'badges', 'year',   // 1.4 badges, year in review (#/year)
  'workouts', 'train',   // 2.0 the Workouts tab, the player (#/workout/<id> has two segments, like #/ride/<id>)
  'outdoor',   // 2.13.0 outdoor recording (D43)
  'machine',   // 3.13 machines (D55)
  'create',   // 3.5 (D51) the Create tab
  'weight',   // D54 weight control (#/weight)
  'today', 'food', 'water', 'fasting', 'supplements', 'measures', 'height', 'coach',   // 4.0 (D61)
  'plan',   // 4.11 (D75)
  'friends']);   // 4.12 (D76)
const TAB_OF = Object.freeze({
  // 3.0 (D46): the Bike page (#/ride) belongs to Train; a ride's page and the stats pages to Progress
  ride: '#/workouts', history: '#/progress', detail: '#/progress', progress: '#/progress',
  plan: null,   // 4.11 (D75): a page of Settings
  settings: null, diagnostics: null,   // 4.0 (D61): Settings left the bar (the gear on every tab's first page)
  stats: '#/progress', summary: null,
  badges: '#/progress',   // 1.4 badges: the Progress tab stays current on its sub-page
  year: '#/progress',   // 1.4 year in review: the Progress tab stays current
  workouts: '#/workouts', workout: '#/workouts',   // 2.0 the Workouts tab and its workout pages (D39)
  train: null,   // 2.0 the player: no tab (the bar is hidden there)
  edit: null,   // 2.1 the strength editor: no tab (the bar is hidden there)
  // 4.0 (D61): Create is a page of Train (3.5's tab), and what you make with it — your plans, sessions, challenges
  challenge: '#/workouts',   // 2.3.2 a challenge's page
  myplan: '#/workouts',   // 2.4.1 a plan of your own
  combo: '#/workouts',   // 2.4.2 a session
  outdoor: null,   // 2.13.0 outdoor recording: no tab (the bar is hidden there)
  machine: '#/workouts',   // 3.13 machines; 4.0.1 (D63): Train's, as the Bike page (the bar is hidden in a session)
  create: '#/workouts',   // 3.5 (D51) Create and its pages; 4.0: under Train
  today: '#/today', coach: '#/today',   // 4.0 (D61)
  food: '#/food', water: '#/food', fasting: '#/food', supplements: '#/food',   // Nutrition
  weight: '#/weight', measures: '#/weight', height: '#/weight',   // Body
  friends: '#/friends',   // 4.12 (D76); 4.15 (D79): a tab
});
/**
 * The tab bar, in order (UX §3.5, ARCHITECTURE §10 D61): Today · Train · Nutrition · Body · Friends (4.15, D79; under 16:
 * Progress, TABS_YOUNG, and Progress is a page of Today for everybody else). Today is the start
 * page: the whole day at a glance and every feature (js/ui/views/today.js). Train holds what you start (#/workouts) and,
 * a tap further, what you make (#/create); Nutrition food, water, fasting and supplements (#/food, with sub-tabs); Body
 * weight, measurements and height (#/weight); Progress the history and the stats. Settings is the gear on every tab's first page.
 * `label` is the copy key of the tab's name, `icon` its sprite symbol; index.html holds the same five links. (2.x had
 * Ride · Workouts · History · Progress · Settings; 3.0 Train · Progress · Settings; 3.5 Train · Create · Progress ·
 * Settings.)
 */
export const TABS = Object.freeze([
  Object.freeze({ id: 'today', href: '#/today', icon: 'home', label: 'today.tab.today' }),
  Object.freeze({ id: 'train', href: '#/workouts', icon: 'activity', label: 'today.tab.train' }),
  Object.freeze({ id: 'nutrition', href: '#/food', icon: 'apple', label: 'today.tab.nutrition' }),
  Object.freeze({ id: 'body', href: '#/weight', icon: 'body', label: 'today.tab.body' }),
  Object.freeze({ id: 'friends', href: '#/friends', icon: 'users', label: 'soc.title' }),   // 4.15 (D79)
]);
/** 4.15 (D79): the bar of who is under 16 — Progress where Friends would be. */
export const TABS_YOUNG = Object.freeze([...TABS.slice(0, 4),
  Object.freeze({ id: 'progress', href: '#/progress', icon: 'progress', label: 'tab.progress' })]);
const RECORDER_CUE_EVENTS = Object.freeze(['lap', 'autopause', 'autoresume', 'nudge', 'target', 'pr']);
/** 2.0 (PLAN §3.9): the crash-safety snapshot of a live strength workout (per device, never in a backup). */
export const STRENGTH_KV = 'activeStrength';
/** Engine events worth a snapshot at once (D8 extended; the 5 s timer covers the rest). */
const STRENGTH_SNAPSHOT_EVENTS = Object.freeze(['step', 'set', 'away']);
const STEAL_KEY = 'momentum.steal';
const SHARE_KEY = 'momentum.share';   // 2.3 (D42): a share link's code for this tab until its add sheet opens
const EMPTY_GOAL = Object.freeze({ type: 'free', value: null, zone: null });
// D13: the devices Momentum lets go of, the states that hold one, and those of a chooser or a connect in progress
const RELEASE_DEVICES = Object.freeze(['bike', 'hrm']);
const HELD_STATES = new Set(['connected', 'reconnecting']);
const BUSY_STATES = new Set(['requesting', 'connecting']);
const MOBILE_UA_RE = /Android|iPhone|iPad|iPod|Mobile|Silk|Kindle/i;
// D13 (L8): a key press of a modifier alone is not use (Alt as Alt+Tab starts must not take the bike back)
const MODIFIER_KEYS = new Set(['Alt', 'AltGraph', 'Control', 'Meta', 'OS', 'Shift']);
const USE_EVENTS = new Set(['pointerdown', 'keydown', 'wheel', 'touchstart']);
/** Diagnostics wording of a release (BleDevice.disconnect({ reason }): "Let go of the bike: <reason>"). */
const RELEASE_LOG = Object.freeze({
  background: 'Momentum in the background',
  idle: `unused for ${TIMING.idleReleaseMs / 60_000} minutes`,
});

const isNum = format.isNum;
const t = strings.t;

// ---- pure helpers (exported for tests) ---------------------------------------------------------------------------

/**
 * True on local development hosts: localhost, 127.0.0.1, [::1] and *.localhost.
 * @param {string} hostname
 */
export function isDevHost(hostname) {
  const name = String(hostname ?? '').toLowerCase();
  return name === 'localhost' || name === '127.0.0.1' || name === '[::1]' || name === '::1'
    || name.endsWith('.localhost');
}

/**
 * URL flags. ?nolock=1, ?db=<name> (letters, digits, '-', '_'; ≤ 64) and ?sw=1 count on dev hosts only; ?demo=1
 * everywhere (a shareable demo link).
 * @param {string} search location.search
 * @param {string} hostname location.hostname
 * @returns {{ dev: boolean, nolock: boolean, db: string|null, demo: boolean, sw: boolean }}
 */
export function parseFlags(search, hostname) {
  let q;
  try {
    q = new URLSearchParams(search ?? '');
  } catch {
    q = new URLSearchParams();
  }
  const dev = isDevHost(hostname);
  const db = q.get('db');
  return {
    dev,
    nolock: dev && q.get('nolock') === '1',
    db: dev && typeof db === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(db) ? db : null,
    demo: q.get('demo') === '1',
    sw: dev && q.get('sw') === '1',
  };
}

/**
 * Web Lock name: 'momentum-main' for the real database, 'momentum-main:<db>' for a separate dev database.
 * @param {string|null} dbName
 */
export function lockNameFor(dbName) {
  return dbName ? `${LOCK_NAME}:${dbName}` : LOCK_NAME;
}

function safeDecode(s) {
  try {
    return decodeURIComponent(s);
  } catch {
    return null;
  }
}

/**
 * Parse a location hash ('#/ride/r123?new=1'). `route` is the data-route value, `view` the module key (detail and
 * summary share detail.js); an unknown hash parses as the ride route with `unknown: true` (the router replaces it).
 * @param {string} hash
 * @returns {{ route: string, view: string, id: string|null, query: Record<string, string>, unknown: boolean }}
 */
export function parseRoute(hash) {
  let raw = String(hash ?? '').trim();
  if (raw.startsWith('#')) raw = raw.slice(1);
  const qi = raw.indexOf('?');
  const path = qi === -1 ? raw : raw.slice(0, qi);
  const query = {};
  if (qi !== -1) {
    for (const [k, v] of new URLSearchParams(raw.slice(qi + 1))) {
      if (k !== '__proto__' && !Object.hasOwn(query, k)) query[k] = v;
    }
  }
  const segs = path.split('/').filter(Boolean);
  const out = (route, view, id = null, unknown = false) => ({ route, view, id, query: unknown ? {} : query, unknown });
  if (segs.length === 0) return out('today', 'today');   // 4.0 (D61): the bare address opens Today (3.0: Train)
  if (segs[0] === 'ride' && segs.length === 1) return out('ride', 'ride');
  if (segs[0] === 'ride' && segs.length === 2) {
    const id = safeDecode(segs[1]);
    if (id) return out(query.new === '1' ? 'summary' : 'detail', 'detail', id);
  }
  if (segs[0] === 'workout' && segs.length === 2) {   // 2.0: a workout page, #/workout/<id> (UX §3.2)
    const id = safeDecode(segs[1]);
    if (id) return out('workout', 'workout', id);
  }
  if (segs[0] === 'edit' && segs.length === 2) {   // 2.1: the strength editor, #/edit/<id> or #/edit/new?… (UX §3.2)
    const id = safeDecode(segs[1]);
    if (id) return out('edit', 'edit', id);
  }
  if (segs[0] === 'challenge' && segs.length === 2) {   // 2.3.2: a challenge's page, #/challenge/<id> (UX §9.30)
    const id = safeDecode(segs[1]);
    if (id) return out('challenge', 'challenge', id);
  }
  if (segs[0] === 'myplan' && segs.length === 2) {   // 2.4.1: a plan of your own, #/myplan/<id> (UX §7.46)
    const id = safeDecode(segs[1]);
    if (id) return out('myplan', 'myplan', id);
  }
  if (segs[0] === 'combo' && segs.length === 2) {   // 2.4.2: a session, #/combo/<id> (UX §7.47)
    const id = safeDecode(segs[1]);
    if (id) return out('combo', 'combo', id);
  }
  if (SIMPLE_ROUTES.has(segs[0]) && segs.length === 1) return out(segs[0], segs[0]);
  return out('today', 'today', null, true);   // 4.0: unknown → Today
}

/**
 * Canonical hash of a parsed route ('#/ride/r1?new=1'); unknown routes give '#/today' (4.0: the start page).
 * @param {{ route: string, view: string, id?: string|null, query?: object, unknown?: boolean }} r
 */
export function routeHash(r) {
  let path = '#/today';
  if (!r || r.unknown) return path;
  if (r.route === 'ride' && !r.id) path = '#/ride';
  if (r.view === 'detail' && r.id) path = `#/ride/${encodeURIComponent(r.id)}`;
  else if (r.view === 'workout' && r.id) path = `#/workout/${encodeURIComponent(r.id)}`;
  else if (r.view === 'edit' && r.id) path = `#/edit/${encodeURIComponent(r.id)}`;
  else if (r.view === 'challenge' && r.id) path = `#/challenge/${encodeURIComponent(r.id)}`;
  else if (r.view === 'myplan' && r.id) path = `#/myplan/${encodeURIComponent(r.id)}`;
  else if (r.view === 'combo' && r.id) path = `#/combo/${encodeURIComponent(r.id)}`;
  else if (SIMPLE_ROUTES.has(r.route)) path = `#/${r.route}`;
  const query = new URLSearchParams(Object.entries(r.query ?? {})).toString();
  return query ? `${path}?${query}` : path;
}

/** Same view, id and query (a re-render is not needed). */
export function sameRoute(a, b) {
  if (!a || !b || a.route !== b.route || a.view !== b.view || (a.id ?? null) !== (b.id ?? null)) return false;
  const qa = Object.entries(a.query ?? {}).sort();
  const qb = Object.entries(b.query ?? {}).sort();
  return qa.length === qb.length && qa.every(([k, v], i) => qb[i][0] === k && qb[i][1] === v);
}

/**
 * 4.16.1: what an address asks its page to open once (a sheet, the scanner; 4.17.1 `pick`, a planned ride to choose), with the
 * meal it is for and the search's "again".
 */
const OPENS_ONCE = Object.freeze(['add', 'scan', 'meal', 'end', 'start', 'open', 'pick', 'again']);
/** 4.17.1: the same in Settings: what its `open` opens, and the page that stays under it (settings.js OPEN_PAGES). */
export const SETTINGS_OPENS = Object.freeze({ ftp: 'ride', weight: 'profile', age: 'profile', weekly: 'goals', height: 'profile',
  widget: 'general', reminders: 'general', shortcuts: 'general' });

/**
 * 4.16.1: the route that stays once its page has been told to open something: without those words. Kept in the address
 * they opened the sheet again on Back and on a reload, and the same reminder or shortcut tapped again was no new address.
 * The trackers, the coach, Friends, the Bike page (its race and video sheets) and 4.17.1 a plan of your own (its entry
 * sheet), Settings too (the page its sheet opens over stays); any other route comes back as it is.
 * @param {{ route: string, query?: Record<string, string> }} r
 */
export function withoutOpening(r) {
  const query = r?.query ?? {};
  if (r?.route === 'settings' && Object.hasOwn(SETTINGS_OPENS, query.open)) {
    const { open, again, ...rest } = query;
    return { ...r, query: { section: SETTINGS_OPENS[open], ...rest } };
  }
  if (!(HEALTH_PAGES.has(r?.route) || r?.route === 'ride' || r?.route === 'myplan') || !OPENS_ONCE.some((k) => Object.hasOwn(query, k))) return r;
  return { ...r, query: Object.fromEntries(Object.entries(query).filter(([k]) => !OPENS_ONCE.includes(k))) };
}

/** The live route that pins the router (pinRoute()): the given `pin`, else '#/ride' for `rideActive: true`. */
const pinOf = (pin, rideActive) => (typeof pin === 'string' && pin ? pin : rideActive ? '#/ride' : null);

/**
 * Redirect rule (UX §3.2): unknown hashes → '#/today' (4.0; 3.0 '#/workouts', 2.x '#/ride'); while an activity is live (2.0:
 * `pin` = pinRoute(); 1.x: `rideActive: true` = pin '#/ride') every route except the pinned one and diagnostics → the
 * pin. 3.0 (D46): '#/history' is the Progress tab now → '#/progress' with its query (a `type` filter stays). Null =
 * show the route.
 * @param {{ route: string, unknown?: boolean, query?: object }} r
 * @param {{ rideActive?: boolean, pin?: string|null }} [opts]
 * @returns {string|null}
 */
export function redirectFor(r, { rideActive = false, pin = null } = {}) {
  if (!r || r.unknown) return '#/today';
  const at = pinOf(pin, rideActive);
  if (at && r.route !== parseRoute(at).route && r.route !== 'diagnostics') return at;
  // 3.10: the Start ride shortcut (?go=1) while something is live: the live screen as it is, not mounted again
  // 4.17.1: nor does the app's Up next widget choose another ride then
  if (at && (r.query?.go !== undefined || r.query?.pick !== undefined) && routeHash(r) !== at) return at;
  if (r.route === 'history') return routeHash({ route: 'progress', view: 'progress', query: r.query ?? {} });
  return null;
}

/**
 * Tab (href) that is current for a route: a ride's page → Progress, badges → Progress (1.4), a workout's page and
 * Create → Train (4.0, D61), a tracker → its group's tab, Settings, summary, train and edit (2.1) → none.
 * @param {string} route
 * @param {Record<string, string>|null} [query]
 */
export function tabFor(route, query = null) {
  return Object.hasOwn(TAB_OF, route) ? TAB_OF[route] : null;
}

/**
 * 4.15 (D79): the tab the bar lights for a route — tabFor(), or Today where this rider's bar has no such tab (Progress's
 * pages beside Friends: Progress is a page of Today then).
 * @param {string} route @param {Record<string, string>|null} query @param {object|null|undefined} settings
 */
export function litTab(route, query, settings) {
  const tab = tabFor(route, query);
  return tab && !tabsFor(settings).some((x) => x.href === tab) ? '#/today' : tab;
}

/**
 * Where router.back() goes when there is no earlier in-app history entry: the pin while an activity is live, else
 * the route's parent — a sub-page or a sub-list (a query) of a tab goes to the tab's root. 2.1: the editor goes to
 * its workout page (a new workout: to its `from` workout's page, else #/workouts), #/diagnostics to the Bike &
 * heart-rate strap page of the Settings hub.
 * @param {{ route: string, id?: string|null, query?: Record<string, string> }} r
 * @param {{ rideActive?: boolean, pin?: string|null }} [opts]
 */
export function parentHash(r, { rideActive = false, pin = null } = {}) {
  const at = pinOf(pin, rideActive);
  if (at) return at;
  if (r?.route === 'detail' || r?.route === 'stats' || r?.route === 'history') return '#/progress';   // 3.0 (D46)
  if (r?.route === 'outdoor' || r?.route === 'machine') return '#/workouts';   // 2.13.0 (D43), 3.13 (D55)
  if (r?.route === 'plan') return '#/settings';   // 4.11 (D75)
  if (r?.route === 'diagnostics') return '#/settings?section=devices';   // 2.1: its page of the hub (D39)
  if (r?.route === 'badges') return '#/progress';   // 1.4 badges: its back button without history goes to Progress
  if (r?.route === 'year') return '#/progress';   // 1.4 year in review
  if (r?.route === 'progress') return Object.keys(r.query ?? {}).length ? '#/progress' : '#/today';   // 4.15 (D79)
  // 4.0 (D61): a tracker's own address with a query (its add or settings sheet) → its page; its page → Today
  if (HEALTH_PAGES.has(r?.route)) return Object.keys(r.query ?? {}).length ? `#/${r.route}` : '#/today';
  if (r?.route === 'settings' && !Object.keys(r.query ?? {}).length) return '#/today';   // the gear's page
  if (r?.route === 'create' && !Object.keys(r.query ?? {}).length) return '#/workouts';   // a page of Train
  // 3.5 (D51): your plans, your sessions, a challenge and Create's pages → Create
  if (r?.route === 'challenge' || r?.route === 'myplan' || r?.route === 'combo') return '#/create';
  if (r?.route === 'create' && Object.keys(r.query ?? {}).length) return '#/create';   // a page of Create → Create
  if (r?.route === 'workout' && r.query?.from === 'create') return '#/create';
  if (r?.route === 'workout' || r?.route === 'train') return '#/workouts';   // 2.0
  if (r?.route === 'workouts' && Object.keys(r.query ?? {}).length) return '#/workouts';   // a sub-list → the tab
  if (r?.route === 'edit') {   // 2.1 (UX §3.2): #/edit/<id> → its workout page; #/edit/new?…&from=<id> → that one's
    const id = r.id === 'new' ? r.query?.from : r.id;
    return typeof id === 'string' && id ? `#/workout/${encodeURIComponent(id)}` : '#/workouts';
  }
  if (r?.route === 'settings' && Object.keys(r.query ?? {}).length) return '#/settings';   // 2.1: a page → the hub
  if (r?.route === 'summary') return '#/ride';   // a ride's summary → the Bike page
  return '#/workouts';   // 3.0 (D46): the Bike page and the rest → Train
}

/** 4.0 (D61): Nutrition's and Body's pages and the coach. */
const HEALTH_PAGES = new Set(['food', 'water', 'fasting', 'supplements', 'weight', 'measures', 'height', 'coach',
  'friends']);   // 4.12 (D76): Back goes from the people to the feed, from there to Today

/**
 * Which live route pins the router (2.0, PLAN §3.11, ARCHITECTURE §10 D36): a ride riding or paused → '#/ride'; a
 * strength workout running or paused → '#/train'; a session (2.4) waiting on an armed bike part → '#/ride', between
 * parts → '#/train'; else null.
 * @param {{ rideState?: string|null, strengthState?: string|null, comboPhase?: string|null, partKind?: string|null }} [s]
 * @returns {'#/ride'|'#/train'|null}
 */
export function pinRoute({ rideState = null, strengthState = null, comboPhase = null, partKind = null } = {}) {
  if (rideState === 'riding' || rideState === 'paused') return '#/ride';
  if (strengthState === 'running' || strengthState === 'paused') return '#/train';
  if (comboPhase === 'part' && partKind === 'bike') return '#/ride';
  if (comboPhase === 'ready' || comboPhase === 'transition') return '#/train';
  return null;
}

/**
 * The live activity (2.0, PLAN §3.11): 'ride' (riding or paused), 'strength' (running or paused), 'combo' (2.4: a
 * session between or around its parts), else null — what the wake lock, the unload guard, the D13 release, the
 * snapshots, the recovery chain and the update deferral ask.
 * @param {{ rideState?: string|null, strengthState?: string|null, comboActive?: boolean }} [s]
 * @returns {'ride'|'strength'|'combo'|null}
 */
export function activityKind({ rideState = null, strengthState = null, comboActive = false } = {}) {
  if (rideState === 'riding' || rideState === 'paused') return 'ride';
  if (strengthState === 'running' || strengthState === 'paused') return 'strength';
  return comboActive === true ? 'combo' : null;
}

/**
 * The tabs to show (UX §3.5, D39): all five in 2.0; 2.3 (D44) left out the Ride tab without the bike. 3.0 (D46): the
 * same tabs with or without the bike (the bike is a tile of Train, hidden without it).
 * @param {object|null|undefined} settings
 * @returns {readonly { id: string, href: string, icon: string, label: string }[]}
 */
export function tabsFor(settings) {
  return friendsTab(settings) ? TABS : TABS_YOUNG;   // 4.15 (D79); since 3.0 the same with or without the bike
}

/**
 * Whether the rider uses an exercise bike (settings.activities.bike; true unless switched off).
 * @param {object|null|undefined} settings
 */
export function usesBike(settings) {
  return settings?.activities?.bike !== false;
}

/**
 * The route a bare or unknown address opens: Today (4.0, D61), with or without the bike (3.0: Train; 2.x: Ride).
 * @param {object|null|undefined} [settings]
 */
export function defaultRoute(settings) {
  return '#/today';
}

/**
 * What a tap on a tab does (UX §3.5, D39): on the tab's own root page it scrolls that page to the top ('scroll');
 * anywhere else — a sub-page or a query of that tab, another tab — it goes to the tab's root ('go').
 * @param {{ route: string, view?: string, id?: string|null, query?: object }|null} current the route shown
 * @param {string} href the tab's link ('#/workouts')
 * @returns {'scroll'|'go'}
 */
export function tabTap(current, href) {
  return current && sameRoute(current, parseRoute(href)) ? 'scroll' : 'go';
}

/**
 * In-app history depth after a hashchange: a stamped entry carries its depth, a fresh entry (state null, e.g. a
 * link click) is one deeper, someone else's entry (an overlay or the live-ride guard) leaves it unchanged.
 * @param {any} state history.state
 * @param {number} depth
 */
export function nextDepth(state, depth) {
  const d = isNum(depth) && depth > 0 ? depth : 0;
  if (state && typeof state === 'object' && isNum(state.mDepth)) return state.mDepth;
  return state === null || state === undefined ? d + 1 : d;
}

/** A history entry pushed by someone else (dom.js overlays, the live-ride guard). */
export function isForeignState(state) {
  return state !== null && typeof state === 'object' && !isNum(state.mDepth);
}

/**
 * History state the router writes. With `overGuard`, replacing the live ride's guard entry ({ rideGuard }) marks the
 * new entry `overRide: true`: the summary that took the guard's place sits right above the entry the ride started
 * from, so its Done steps back to it instead of leaving two #/ride entries (one dead Back; lifecycle-2).
 * @param {any} replacedState history.state of the entry being replaced
 * @param {number} depth
 * @param {{ overGuard?: boolean }} [opts]
 * @returns {{ mDepth: number, overRide?: true }}
 */
export function routerState(replacedState, depth, { overGuard = false } = {}) {
  const st = { mDepth: isNum(depth) && depth > 0 ? depth : 0 };
  const wasGuard = overGuard && replacedState !== null && typeof replacedState === 'object' && !!replacedState.rideGuard;
  return wasGuard ? { ...st, overRide: true } : st;
}

/**
 * 4.16.1: how many entries lie between the one shown (its history.state, its in-app depth) and the one at depth `at`.
 * A ride's summary that took the guard's place (overRide) has the depth of the #/ride entry right below it: one more.
 * 0: that entry is not below this one (a new page life, or the summary took its place).
 * @param {any} state @param {number} depth @param {any} at
 * @returns {number}
 */
export function stepsBackTo(state, depth, at) {
  if (!isNum(depth) || !isNum(at) || at < 0) return 0;
  return Math.max(0, depth - at + (state?.overRide === true ? 1 : 0));
}

/**
 * 4.17.0: where the rider is on the page in `root`: how far it is scrolled, and what finds the control with the focus
 * again (its data-fk, a link's address). Null without a page.
 * @param {HTMLElement|null} root the view's outlet
 * @returns {{ top: number, sel: string|null }|null}
 */
export function pagePlace(root) {
  const page = root?.querySelector('.page');
  if (!page) return null;
  const el = document.activeElement;
  const inside = el && el !== page && page.contains(el);
  const fk = inside ? el.dataset?.fk : null;
  const href = inside && !fk && el.tagName === 'A' ? el.getAttribute('href') : null;
  return { top: page.scrollTop,
    sel: fk ? `[data-fk="${CSS.escape(fk)}"]` : href ? `a[href="${CSS.escape(href)}"]` : null };
}

const PLACE_WAIT_MS = 1500;   // a page that reads its lists first has all its cards within this

/**
 * 4.17.0: puts a page drawn anew back to its pagePlace(): at once, and again at each redraw while its lists and cards
 * come in, until the rider touches it. The focus only moves from the page itself.
 * @param {HTMLElement} root the view's outlet
 * @param {{ top: number, sel: string|null }} at
 * @returns {() => void} stop
 */
export function putBack(root, at) {
  let held = null;
  const put = () => {
    const page = root.querySelector('.page');
    if (!page) return;
    if (page !== held) {   // a card that comes in above must not move the page on: the place already counts it
      held = page;
      page.style.overflowAnchor = 'none';
    }
    if (Math.abs(page.scrollTop - at.top) > 1) page.scrollTop = at.top;
    const el = document.activeElement;
    if (at.sel && (!el || el === root || el === document.body)) page.querySelector(at.sel)?.focus({ preventScroll: true });
  };
  const hands = ['pointerdown', 'wheel', 'keydown'];
  const seen = new MutationObserver(put);
  const stop = () => {
    seen.disconnect();
    clearTimeout(timer);
    for (const type of hands) window.removeEventListener(type, stop, true);
    if (held) held.style.overflowAnchor = '';
  };
  const timer = setTimeout(stop, PLACE_WAIT_MS);
  for (const type of hands) window.addEventListener(type, stop, true);
  seen.observe(root, { childList: true, subtree: true });
  put();
  return stop;
}

/**
 * 1.3 (ARCHITECTURE §10 D20, D21): whether a settings patch sets the ride goal (`goals.ride`), so that
 * saveSettings() hands it to the idle recorder too. Starting a workout from Settings, a plan or the coach pick saves
 * the goal there; without this, a Today chip tapped earlier (ctx.setGoal → the recorder's own idle goal) would win.
 * @param {unknown} patch
 * @returns {boolean}
 */
export function setsRideGoal(patch) {
  return patch !== null && typeof patch === 'object' && patch.goals !== null && typeof patch.goals === 'object'
    && Object.hasOwn(patch.goals, 'ride');
}

/** <html data-ride>: recorder state mapped to idle | riding | paused (finished → idle). */
export function rideAttr(state) {
  return state === 'riding' || state === 'paused' ? state : 'idle';
}

/**
 * 1.3 (ARCHITECTURE §10 D20, D22): whether a settings patch must also set the recorder's next-ride goal — it sets
 * `goals.ride` while no ride is active. The recorder's idle goal (set by ctx.setGoal, e.g. a goal chip) otherwise wins
 * over settings until the next ride starts, so `saveSettings({ goals: { ride: workoutGoal(w) } })` would not reach it.
 * @param {object|null} patch
 * @param {{ rideActive?: boolean }} [opts]
 * @returns {boolean}
 */
export function syncsNextGoal(patch, { rideActive: active = false } = {}) {
  return idleGoalFollows(patch, active);
}

/**
 * Short-ride rule: moving time < 60 s, or a known distance < 200 m (bikes without distance: time only).
 * @param {{ movingSec?: number|null, distanceM?: number|null }} stats
 */
export function isShortRide(stats) {
  const moving = isNum(stats?.movingSec) ? stats.movingSec : 0;
  if (moving < SHORT_RIDE.movingSec) return true;
  return isNum(stats?.distanceM) && stats.distanceM < SHORT_RIDE.distanceM;
}

/**
 * Periodic snapshot due (D8: every 5 s while a ride is active; a clock that went backwards writes at once).
 * @param {number} now
 * @param {number|null} lastAt epoch ms of the last write (0 / null: never)
 * @param {number} [everyMs]
 */
export function snapshotDue(now, lastAt, everyMs = TIMING.snapshotMs) {
  if (!isNum(now)) return false;
  if (!isNum(lastAt) || lastAt <= 0 || now < lastAt) return true;
  return now - lastAt >= everyMs;
}

/**
 * Milliseconds left in the 5-minute "Resume ride" window (0 when expired or unknown).
 * @param {number} finishedAt
 * @param {number} now
 * @param {number} [windowMs]
 */
export function resumeLeftMs(finishedAt, now, windowMs = TIMING.resumeWindowMs) {
  if (!isNum(finishedAt) || !isNum(now)) return 0;
  const age = Math.max(0, now - finishedAt);
  return age >= windowMs ? 0 : windowMs - age;
}

/**
 * The weekly-goal seconds of the records started in the ISO week of `at` (the base of a ride's live `week` cue): each
 * record's activity.goalSec() — a ride's moving time, a workout's work time (R2 option c, PLAN §3.10); demo records
 * and the ride itself count nothing.
 * @param {object[]} rides every stored record (rides, workouts, …)
 * @param {number} at epoch ms (the ride start)
 * @param {{ excludeId?: string|null }} [opts] the ride itself, when it is already stored
 */
export function weekBaseSec(rides, at, { excludeId = null } = {}) {
  if (!isNum(at)) return 0;
  const monday = metrics.isoWeekStart(at);
  let sec = 0;
  for (const r of Array.isArray(rides) ? rides : []) {
    if (!r || r.id === excludeId || metrics.isDemoRide(r) || !isNum(r.startedAt)) continue;
    if (metrics.isoWeekStart(r.startedAt) !== monday) continue;
    sec += goalSec(r);
  }
  return sec;
}

/**
 * CueEngine.configure() input for a ride from its (recorder) snapshot and the current settings.
 * @param {object|null} snap recorder snapshot (goal, ftp, source, sources, startedAt)
 * @param {object} settings
 * @param {object[]} rides stored rides (for the weekly goal)
 * @param {number} [now]
 */
export function cueConfigFor(snap, settings, rides, now = Date.now()) {
  const s = settings ?? {};
  const startedAt = isNum(snap?.startedAt) ? snap.startedAt : now;
  const weekly = isNum(s.goals?.weeklyMinutes) && s.goals.weeklyMinutes > 0 ? s.goals.weeklyMinutes : 150;
  const base = weekBaseSec(rides, startedAt, { excludeId: `r${startedAt}` });
  return {
    goal: snap?.goal ?? null,
    ftp: isNum(snap?.ftp) ? snap.ftp : null,
    units: s.units === 'imperial' ? 'imperial' : 'metric',
    voiceEvery: s.feedback?.voiceEvery ?? '5min',
    weekBaseSec: base,
    weeklyGoalSec: weekly * 60,
    weekMetAtStart: Math.floor(base / 60) >= weekly,
    demo: snap?.source === 'sim',
    estimated: snap?.sources?.power !== 'bike',
  };
}

/**
 * Connection cue for a bike state change: 'bike-connected' after a user-started connect while no ride is active,
 * 'bike-back' after any other (automatic, silent, mid-ride) reconnect, 'bike-lost' on a drop; nothing for a quiet
 * connect (the demo bike restarted under a restored ride or at launch).
 * @param {{ was: string, state: string, intent?: 'user'|'quiet'|null, rideActive?: boolean }} change
 * @returns {'bike-connected'|'bike-back'|'bike-lost'|null}
 */
export function bikeCueFor({ was, state, intent = null, rideActive = false } = {}) {
  if (state === 'connected' && was !== 'connected') {
    if (intent === 'quiet') return null;
    return intent === 'user' && !rideActive ? 'bike-connected' : 'bike-back';
  }
  if (was === 'connected' && state === 'reconnecting') return 'bike-lost';
  return null;
}

/**
 * Strap cue for a heart-rate monitor state change (automatic drops and returns only).
 * @param {string} was
 * @param {string} state
 * @returns {'strap-lost'|'strap-back'|null}
 */
export function strapCueFor(was, state) {
  if (was === 'connected' && state === 'reconnecting') return 'strap-lost';
  if (was === 'reconnecting' && state === 'connected') return 'strap-back';
  return null;
}

/**
 * Screen wake lock wanted (UX §7.11): a strength workout (or, 2.4, a session) always holds it, whatever the Keep
 * screen on setting says (2.0, D36: its timers run only while the page runs); otherwise the setting on, and a ride is
 * active or the bike is connected on #/ride. `rideActive: true` is the 1.x spelling of `activity: 'ride'`.
 * @param {{ keepAwake: boolean, rideActive?: boolean, activity?: 'ride'|'strength'|'combo'|null,
 *   bikeConnected: boolean, route: string|null }} s
 */
export function wantWakeLock({ keepAwake, rideActive = false, activity = null, bikeConnected, route }) {
  if (activity === 'strength' || activity === 'combo') return true;
  if (keepAwake === false) return false;
  return rideActive === true || activity === 'ride' || (bikeConnected === true && route === 'ride');
}

/**
 * Touch lock engaged (UX §7.10): asked for and riding; a pause suspends it, the end of the ride clears it.
 * @param {boolean} wanted
 * @param {string} recorderState
 */
export function lockEngaged(wanted, recorderState) {
  return wanted === true && recorderState === 'riding';
}

/**
 * 1.3 (ARCHITECTURE §10 D20): whether a settings patch carries a ride goal the recorder's next ride must take — any
 * `goals.ride` saved while no ride is active (ctx.saveSettings({ goals: { ride: workoutGoal(w) } }) from Settings, a
 * plan or the coach pick; ctx.setGoal() saves its own goal the same way). During a ride only ctx.setGoal() changes it.
 * @param {object|null} patch
 * @param {boolean} rideActive
 */
export function idleGoalFollows(patch, rideActive) {
  return !rideActive && setsRideGoal(patch);
}

/**
 * Toast text of a cue (strings.t with the rider's units), or null when the cue has no toast.
 * @param {object} cue CueEngine 'cue' payload
 * @param {(key: string, params?: object) => string} tr strings.t
 * @param {'metric'|'imperial'} [units]
 */
export function cueToastText(cue, tr, units = 'metric') {
  const key = cue?.toast?.key;
  if (typeof key !== 'string' || !key) return null;
  const text = tr(key, { units, ...(cue.toast.params ?? {}) });
  return typeof text === 'string' && text !== '' && text !== key ? text : null;
}

/**
 * #sr-live announcement of a cue (UX §9.13, §12: events only), or null.
 * @param {object} cue
 * @param {(key: string, params?: object) => string} tr strings.t
 */
export function cueAnnouncement(cue, tr) {
  if (!cue || typeof cue.kind !== 'string') return null;
  const p = cue.toast?.params ?? {};
  switch (cue.kind) {
    case 'start': return tr('sr.started');
    case 'pause': return tr(cue.reason === 'auto' ? 'sr.autoPaused' : 'sr.paused');
    case 'resume': return tr('sr.resumed');
    case 'lap': return tr('sr.lap', { n: isNum(p.n) ? p.n + 1 : null, time: p.time ?? null, watts: p.watts ?? null });
    case 'bike-lost': return tr('sr.bikeLost');
    case 'bike-back': return tr('sr.bikeBack');
    case 'goal': return tr('sr.goal');
    case 'saved': return tr('sr.saved');
    case 'pr': {
      const record = typeof p.window?.key === 'string' ? tr(p.window.key) : null;
      const value = isNum(p.watts) ? `${Math.round(p.watts)} ${tr('unit.w')}` : null;
      return record && value ? tr('sr.pr', { record, value }) : null;
    }
    default: return null;
  }
}

/** An effort rating worth keeping (a whole 1–10, the summary chips' 2 · 4 · 6 · 8 · 10 included), else null. */
function carriedRpe(v) {
  return Number.isInteger(v) && v >= 1 && v <= 10 ? v : null;
}

/**
 * What "Resume ride" keeps from the deleted ride for its next save: a name the rider typed (not the automatic one),
 * notes and the effort rating ("How did it feel?", ux-4). Null when there is nothing to keep.
 * @param {object|null} ride the stored ride being resumed
 * @param {(startedAt: number, goal: object|null) => string} autoName format.rideName
 * @returns {{ startedAt: number, name: string|null, notes: string|null, rpe?: number }|null}
 */
export function resumeCarry(ride, autoName) {
  if (!ride || !isNum(ride.startedAt)) return null;
  const name = typeof ride.name === 'string' && ride.name.trim() && ride.name !== autoName(ride.startedAt, ride.goal ?? null)
    ? ride.name : null;
  const notes = typeof ride.notes === 'string' && ride.notes.trim() ? ride.notes : null;
  const rpe = carriedRpe(ride.rpe);
  if (!name && !notes && rpe === null) return null;
  return { startedAt: ride.startedAt, name, notes, ...(rpe !== null ? { rpe } : {}) };
}

/**
 * Put what "Resume ride" kept back on the re-finished ride (changed in place): name, notes and the effort rating.
 * A rating also gives a ride without a power TSS its RPE load, as rating it on the summary does (detail.js rpePatch).
 * @param {object} ride recorder.finish().ride
 * @param {{ name?: string|null, notes?: string|null, rpe?: number }|null} kept resumeCarry()
 * @returns {object} the ride
 */
export function applyCarry(ride, kept) {
  if (!ride || !kept) return ride;
  if (kept.name) ride.name = kept.name;
  if (kept.notes) ride.notes = kept.notes;
  const rpe = carriedRpe(kept.rpe);
  if (rpe === null) return ride;
  ride.rpe = rpe;
  const s = ride.summary;
  if (s && typeof s === 'object' && !isNum(s.tss)) {
    const load = metrics.rpeLoad(rpe, s.movingSec);
    ride.summary = { ...s, load, loadSource: load === null ? null : 'rpe' };
  }
  return ride;
}

/**
 * Warning toast for a crash-safety snapshot that did not reach storage (data-1), or null when the home banner already
 * says storage is unavailable (ctx.dbError).
 * @param {{ code?: string }|null} err the DbError of the write
 * @param {{ dbError?: string|null }} [opts]
 * @returns {'snapshot.quota'|'snapshot.failed'|null}
 */
export function snapshotWarningKey(err, { dbError = null } = {}) {
  if (!err || dbError) return null;
  return err.code === 'quota' ? 'snapshot.quota' : 'snapshot.failed';
}

/**
 * The save-error dialog (UX §5.3 item 5) after rides.put failed. While the ride is still protected (its crash-safety
 * snapshot is on the phone) it says "The ride is safe until then" with Try again as the main button; when it is not,
 * the body says so and Export as file becomes the main button (Try again is still offered).
 * @param {boolean} protectedNow
 * @returns {{ body: string, okText: string, cancelText: string, okIs: 'retry'|'export', focus: 'ok'|'cancel' }}
 */
export function saveErrorDialog(protectedNow) {
  return protectedNow
    ? { body: 'saveErr.body', okText: 'saveErr.retry', cancelText: 'saveErr.export', okIs: 'retry', focus: 'cancel' }
    : { body: 'saveErr.bodyUnsafe', okText: 'saveErr.export', cancelText: 'saveErr.retry', okIs: 'export', focus: 'ok' };
}

/**
 * Ask for storage protection at launch (pwa-3): only in the installed app (display-mode standalone), where Chromium
 * grants it silently; a browser tab already asked after the first saved ride, and other browsers may show a prompt.
 * @param {{ installed: boolean, chromium: boolean, dbError?: string|null }} s
 */
export function persistOnLaunch({ installed, chromium, dbError: storageError = null }) {
  return installed === true && chromium === true && !storageError;
}

/** 4.17.1 The logs whose first entry asks for storage protection, as the first ride does. */
const PERSIST_LOGS = Object.freeze(['weights', 'water', 'food', 'fasts', 'doses', 'heights', 'measures']);

/**
 * 4.17.1 Whether a health log's change is an entry that asks the browser to protect the storage: one added here (not read,
 * not from another device), and the log's first one where the browser may show a question (Chromium never does).
 * @param {{ entries?: unknown[] }|null} next @param {{ prev?: { entries?: unknown[] }, loaded?: boolean, synced?: boolean }} p
 * @param {boolean} chromium
 */
export function persistOnEntry(next, p, chromium) {
  const was = p?.prev?.entries?.length ?? 0;
  return !p?.loaded && !p?.synced && (next?.entries?.length ?? 0) > was && (chromium === true || was === 0);
}

/** A stored recorder snapshot that can be resumed or saved. */
export function validSnapshot(snap) {
  return !!snap && typeof snap === 'object' && isNum(snap.startedAt) && !!snap.streams
    && Array.isArray(snap.streams.t);
}

/**
 * A computer, not a phone or tablet (D13 R2: only computers let go of the bike after TIMING.idleReleaseMs unused, and
 * after TIMING.backgroundReleaseMs in the background; phones and tablets after TIMING.phoneBackgroundReleaseMs):
 * UA client hints don't say mobile nor platform Android (Chrome's desktop-site mode keeps the platform, L7), the user
 * agent names no phone or tablet, and it is not a touch screen without any fine pointer.
 * @param {{ uaDataMobile?: boolean, uaDataPlatform?: string, userAgent?: string, coarsePointer?: boolean,
 *   finePointer?: boolean }} env navigator.userAgentData.mobile, navigator.userAgentData.platform,
 *   navigator.userAgent, (any-pointer: coarse), (any-pointer: fine)
 * @returns {boolean}
 */
export function isComputer({ uaDataMobile, uaDataPlatform, userAgent, coarsePointer, finePointer } = {}) {
  if (uaDataMobile === true) return false;
  if (typeof uaDataPlatform === 'string' && uaDataPlatform.trim().toLowerCase() === 'android') return false;
  if (MOBILE_UA_RE.test(String(userAgent ?? ''))) return false;
  return !(coarsePointer === true && finePointer !== true);
}

/**
 * How long Momentum waits in the background, with no ride, before it lets go (D13 R1, L1): 30 s on a computer, 3 min
 * on a phone or tablet, whose screen often goes dark before the first pedal stroke (auto-start must still work then).
 * @param {boolean} computer isComputer()
 * @returns {number} ms
 */
export function backgroundGraceMs(computer) {
  return computer === true ? TIMING.backgroundReleaseMs : TIMING.phoneBackgroundReleaseMs;
}

/**
 * Start of the current spell "hidden with no ride" (D13 L2), from which the background grace counts: kept while it
 * lasts, now when it begins (the page hidden, or a ride ending while hidden), null while visible or riding. 2.0
 * (D36): any live activity counts as a ride here (`active`: a workout keeps the strap, a session's next bike part the
 * bike); `rideActive` stays the 1.x spelling.
 * @param {number|null} since the previous value
 * @param {{ hidden: boolean, rideActive?: boolean, active?: boolean, now: number }} s
 * @returns {number|null} epoch ms
 */
export function hiddenSpell(since, { hidden, rideActive, active = false, now } = {}) {
  if (hidden !== true || rideActive === true || active === true) return null;
  return isNum(since) ? since : isNum(now) ? now : null;
}

/**
 * The background grace has passed (D13 L2): checked on every bike and strap notification, connection change, tick,
 * 'resume' and visibility change as well as by a timer, because Chrome can starve a hidden page's timers.
 * @param {{ since: number|null, now: number, computer: boolean }} s since: hiddenSpell()
 * @returns {boolean}
 */
export function backgroundDue({ since, now, computer } = {}) {
  if (!isNum(since) || !isNum(now)) return false;
  return now - since >= backgroundGraceMs(computer);
}

/**
 * A page event that is use of an unattended computer (D13 R2, L8): pointerdown, touchstart, wheel, and a keydown other
 * than a modifier alone (Alt, AltGraph, Control, Meta, OS, Shift — Alt+Tab starts with Alt).
 * @param {{ type?: string, key?: string }} e
 * @returns {boolean}
 */
export function isUseEvent(e) {
  const type = e?.type;
  if (!USE_EVENTS.has(type)) return false;
  return type !== 'keydown' || !MODIFIER_KEYS.has(e.key);
}

/**
 * A bike Reading that is pedalling, so use (D13 R2, L8): cadence or power above 0 from the real bike — never the
 * simulator (the demo rider pedals on its own).
 * @param {object|null} reading
 * @param {{ real: boolean }} s real: the reading came from the real BikeConnection (hub.source === realBike)
 * @returns {boolean}
 */
export function isPedalUse(reading, { real } = {}) {
  return real === true && (reading?.cadence > 0 || reading?.power > 0);
}

/**
 * 1.1 interval alerts (D15): a bike notification also processes the ride's due seconds (recorder.tick()) while the
 * page is hidden during a ride. Chrome can starve a hidden page's 250 ms tick for minutes (D13 L2) while notifications
 * are not timer tasks, so the samples — and the phone notifications of interval alerts — stay on time. 2.0 (D35, D36):
 * a bike or strap notification ticks the live activity whatever it is (`activity`: the recorder during a ride, the
 * strength engine during a workout, whose away rule makes those ticks change nothing that matters); `rideActive: true`
 * is the 1.x spelling of `activity: 'ride'`.
 * @param {{ hidden: boolean, activity?: 'ride'|'strength'|'combo'|null, rideActive?: boolean }} s
 * @returns {boolean}
 */
export function tickOnSensorData({ hidden, activity = null, rideActive = false } = {}) {
  const live = activity === 'ride' || activity === 'strength' || activity === 'combo' || rideActive === true;
  return hidden === true && live;
}

/** The 1.1 name of tickOnSensorData (tests/alerts.test.mjs imports it). */
export const tickOnBikeData = tickOnSensorData;

/**
 * What Momentum lets go of now (D13 R3, R5, UX §7.18): the real bike and the strap while they are connected or
 * reconnecting. Nothing during a ride (riding or paused), and nothing while a chooser is open or a connection is being
 * made on either device ('requesting', 'connecting': `busy` names it, so the caller looks again later). The demo bike
 * is never an input: `bike` is the state of the real BikeConnection, which rests while the simulator runs. 2.0
 * (D36): nothing during any live activity either (`active`: a workout records the strap's heart rate); `rideActive`
 * stays the 1.x spelling.
 * @param {{ bike?: string, hrm?: string, rideActive?: boolean, active?: boolean }} s states of the real
 *   BikeConnection and the strap
 * @returns {{ release: ('bike'|'hrm')[], busy: ('bike'|'hrm')[] }}
 */
export function releasePlan({ bike = 'idle', hrm = 'idle', rideActive = false, active = false } = {}) {
  if (rideActive === true || active === true) return { release: [], busy: [] };
  const states = { bike, hrm };
  const busy = RELEASE_DEVICES.filter((d) => BUSY_STATES.has(states[d]));
  if (busy.length) return { release: [], busy };
  return { release: RELEASE_DEVICES.filter((d) => HELD_STATES.has(states[d])), busy: [] };
}

/**
 * What to take back after a release (D13 R4, R5), one silent attempt each, never the chooser: on 'visible' the
 * devices let go of for 'background', on 'activity' (a tap, click or key press) those let go of for 'idle', on 'ride'
 * (a ride became active) every one. `how`: 'reconnect' — reconnect() on the BluetoothDevice still held — or 'known'
 * — reconnectKnown() with the saved id. The real bike is not taken back while the demo bike is in the hub.
 * @param {{ released?: { bike?: string|null, hrm?: string|null }, trigger: 'visible'|'activity'|'ride',
 *   demo?: boolean, canReconnect?: { bike?: boolean, hrm?: boolean } }} s
 * @returns {{ which: 'bike'|'hrm', how: 'reconnect'|'known' }[]}
 */
export function reconnectPlan({ released = {}, trigger, demo = false, canReconnect = {} } = {}) {
  const reason = trigger === 'visible' ? 'background' : trigger === 'activity' ? 'idle' : null;
  if (!reason && trigger !== 'ride') return [];
  return RELEASE_DEVICES
    .filter((which) => {
      const why = released?.[which] ?? null;
      return (why === 'background' || why === 'idle') && (trigger === 'ride' || why === reason)
        && !(which === 'bike' && demo === true);
    })
    .map((which) => ({ which, how: canReconnect?.[which] === true ? 'reconnect' : 'known' }));
}

/**
 * 1.3 (ARCHITECTURE §10 D20, D23): whether a settings patch also gives the recorder the next ride's goal — it holds
 * `goals.ride` and no ride is active. A Today chip or the goal sheet goes through setGoal(), which gives the recorder
 * a next-ride goal of its own; a workout started by saving `goals.ride` straight into settings (a card, a list) must
 * then replace it, or the next ride would still take the chip's goal.
 * @param {unknown} patch a ctx.saveSettings() patch
 * @param {boolean} rideActive a ride is riding or paused (a paused ride's goal changes only through setGoal())
 * @returns {boolean}
 */
export function patchSetsNextGoal(patch, rideActive) {
  return idleGoalFollows(patch, rideActive === true);   // one rule with setsRideGoal / syncsNextGoal (1.3 merge)
}

// ---- 2.0: the live activity (ARCHITECTURE §10 D35, D36; PLAN §3.9–3.12) ---------------------------------------------

/**
 * <html data-player>: 'active' while a strength workout (2.4: or a session) is live — the tab bar hides — else 'idle'.
 * @param {'ride'|'strength'|'combo'|null} kind liveKind()
 * @returns {'active'|'idle'}
 */
export function playerAttr(kind) {
  return kind === 'strength' || kind === 'combo' ? 'active' : 'idle';
}

/**
 * The player with nothing to play (no workout running, paused or being saved, no session): a stale #/train entry of
 * the history (Back after a workout, a reload before crash recovery asks) shows the Workouts tab instead. Applied by
 * the router after redirectFor(); null = show the route.
 * @param {{ route: string }|null} r
 * @param {{ active?: boolean }} [s] active: an activity is live or ctx.train holds a run
 * @returns {'#/workouts'|null}
 */
export function idleTrainRedirect(r, { active = false } = {}) {
  return r?.route === 'train' && active !== true ? '#/workouts' : null;
}

/**
 * The away rule's input from a page-lifecycle event (D35, PLAN §3.11): whether the strength engine must treat the page
 * as hidden now — true on 'freeze' and 'pagehide'; the page's own visibility on 'visibilitychange', 'resume' and
 * 'pageshow' (a frozen tab may be resumed while still in the background, which is still away); null for other events.
 * @param {string} type the event's type
 * @param {string} visibilityState document.visibilityState
 * @returns {boolean|null}
 */
export function awayFor(type, visibilityState) {
  switch (type) {
    case 'freeze':
    case 'pagehide':
      return true;
    case 'visibilitychange':
    case 'resume':
    case 'pageshow':
      return visibilityState !== 'visible';
    default:
      return null;
  }
}

/**
 * ?fast=<n> on a dev host (2–20; the release checks use 10): the strength engine's clock runs n times faster, for
 * headless checks of whole workouts. 1 everywhere else (parseFlags() keeps its 1.x shape).
 * @param {string} search location.search
 * @param {string} hostname location.hostname
 * @returns {number}
 */
export function fastFactor(search, hostname) {
  if (!isDevHost(hostname)) return 1;
  let raw = null;
  try {
    raw = new URLSearchParams(search ?? '').get('fast');
  } catch {
    raw = null;
  }
  if (typeof raw !== 'string' || !/^\d{1,2}$/.test(raw)) return 1;
  const n = Number(raw);
  return n >= 2 && n <= 20 ? n : 1;
}

/**
 * The strength engine's clock: `realNow` itself, or with a factor above 1 a clock that runs that much faster from
 * its last rebase() (each workout's start, so the record's start is still the real time).
 * @param {number} [factor] fastFactor()
 * @param {() => number} [realNow]
 * @returns {{ factor: number, now: () => number, rebase: () => void }}
 */
export function fastClock(factor = 1, realNow = Date.now) {
  const f = isNum(factor) && factor > 1 ? factor : 1;
  let base = realNow();
  return {
    factor: f,
    now: () => (f === 1 ? realNow() : base + (realNow() - base) * f),
    rebase() { base = realNow(); },
  };
}

/**
 * The page side of the away rule and of the engine's clock (D35, D36; PLAN §3.11), as app.js runs it: a
 * page-lifecycle event tells the engine whether the page is hidden (awayFor()); tick() processes its due seconds and
 * gives the cues the 250 ms stats (every timer tick, and while hidden every strap or bike notification); a strap
 * reading becomes the engine's heart rate; snapshot() is kv 'activeStrength' (the engine's snapshot with the cues'
 * memory) and restore() its way back, paused, with the page's visibility. Whatever ticks a hidden page gets — Chrome's
 * throttled timer, a strap, none at all — the engine hears hidden first, and visible again before it processes the
 * seconds of the return. Exported for tests (tests/app-activity.test.mjs drives it with a fake engine).
 * @param {{ engine: object|null, cues?: object|null, now?: () => number }} deps
 */
export function strengthPlumbing({ engine, cues = null, now = Date.now } = {}) {
  const live = () => engine?.state === 'running' || engine?.state === 'paused';
  const call = (fn, label) => {
    try {
      return fn();
    } catch (err) {
      console.error(`[app] strength ${label} failed`, err);
      return undefined;
    }
  };
  return {
    /** @returns {boolean|null} what the engine was told (null: nothing) */
    page(type, visibilityState) {
      const hidden = awayFor(type, visibilityState);
      if (hidden === null || typeof engine?.setHidden !== 'function') return null;
      call(() => engine.setHidden(hidden, now()), 'setHidden');
      return hidden;
    },
    /** @returns {boolean} the engine was ticked */
    tick() {
      if (!live()) return false;
      call(() => engine.tick(now()), 'tick');
      call(() => cues?.onTick?.(engine.stats()), 'cues');
      return true;
    },
    /** @returns {boolean} the reading went to the engine */
    heartRate(bpm) {
      if (!live() || !isNum(bpm)) return false;
      call(() => engine.ingestHr(bpm, now()), 'heart rate');
      return true;
    },
    /** @returns {object|null} kv 'activeStrength' now, or null when no workout runs */
    snapshot() {
      if (!live()) return null;
      const snap = call(() => {
        engine.tick(now());
        return engine.snapshot();
      }, 'snapshot');
      if (!snap || typeof snap !== 'object') return null;
      return { ...snap, cues: call(() => cues?.state?.() ?? null, 'cues') ?? null };
    },
    /** @returns {boolean} the engine runs the snapshot again (paused) */
    restore(snap, visibilityState) {
      if (!snap || typeof snap !== 'object' || live()) return false;
      call(() => cues?.restore?.(snap.cues ?? null), 'cues');
      const ok = call(() => engine.loadSnapshot(snap, { now: now() }), 'restore') === true;
      if (ok) call(() => engine.setHidden(visibilityState !== 'visible', now()), 'setHidden');
      return ok;
    },
  };
}

/**
 * A kv 'activeStrength' snapshot worth offering back (PLAN §3.9): this app's kind and version, a start, the workout
 * as run and its expanded steps.
 * @param {unknown} snap
 * @returns {boolean}
 */
export function validStrengthSnapshot(snap) {
  return !!snap && typeof snap === 'object' && snap.kind === STRENGTH_SNAPSHOT_KIND
    && snap.v === STRENGTH_SNAPSHOT_VERSION && isNum(snap.startedAt) && !!snap.workout
    && typeof snap.workout === 'object' && Array.isArray(snap.steps);
}

/**
 * The crash-recovery chain (PLAN §3.11): the unfinished activities to offer, in order — a ride (kv 'activeRide'), then
 * a strength workout (kv 'activeStrength'; 2.4 adds a session's kv 'activeCombo') — and the stored keys whose
 * snapshot is unusable (dropped without a word).
 * @param {{ ride?: unknown, strength?: unknown }} stored what kv holds
 * @returns {{ order: ('ride'|'strength')[], drop: string[] }}
 */
export function recoveryChain({ ride = null, strength = null } = {}) {
  const order = [];
  const drop = [];
  if (ride) {
    if (validSnapshot(ride)) order.push('ride');
    else drop.push('activeRide');
  }
  if (strength) {
    if (validStrengthSnapshot(strength)) order.push('strength');
    else drop.push(STRENGTH_KV);
  }
  return { order, drop };
}

/**
 * Complete a finished workout's record before it is stored (changed in place): an id ('s' + startedAt) and a kind
 * when the engine left none, the summary derived again with the rider's profile (the engine has none: calories from
 * the weight or the strap, the heart-rate zones), the heart-rate and calorie sources, and the strap that gave the
 * readings. A record without its sets keeps the engine's summary.
 * @param {object} record StrengthRecorder.finish().record
 * @param {{ t?: number[], hr?: (number|null)[] }|null} streams
 * @param {{ profile?: object|null, device?: { name: string|null, protocol: string }|null,
 *   summarize?: (record: object, opts: object) => object }} [opts]
 * @returns {object} the record
 */
export function completeStrengthRecord(record, streams, { profile = null, device = null,
  summarize = summarizeStrength } = {}) {
  if (!record || typeof record !== 'object') return record;
  if ((typeof record.id !== 'string' || !record.id) && isNum(record.startedAt)) record.id = `s${record.startedAt}`;
  if (typeof record.kind !== 'string' || !record.kind) record.kind = 'strength';
  const strap = Array.isArray(streams?.hr) && streams.hr.some((v) => isNum(v) && v > 0);
  let summary = null;
  if (Array.isArray(record.strength?.sets)) {
    try {
      summary = summarize(record, { profile, streams });
    } catch (err) {
      console.error('[app] strength summary failed', err);
    }
  }
  const old = record.summary && typeof record.summary === 'object' ? record.summary : {};
  if (summary && typeof summary === 'object') record.summary = { ...old, ...summary };
  const sources = record.sources && typeof record.sources === 'object' ? record.sources : {};
  record.sources = { ...sources, hr: strap ? 'strap' : sources.hr ?? null,
    kcal: summary?.kcalSource ?? sources.kcal ?? null };
  if (strap && !record.device && device) record.device = { ...device };
  return record;
}

/**
 * A finished workout's achievements (PLAN §3.10, §3.11): its exercise PRs against the earlier records
 * (js/train/strength-records.js keeps to strength, never away or demo sets), then the week and streak achievements,
 * which count every kind (js/ride/insights.js). The record itself is never one of the earlier ones.
 * @param {object} record
 * @param {object[]} earlier every stored record
 * @param {object} settings
 * @param {{ now?: number, prs?: Function, all?: Function }} [opts] prs: strengthAchievements; all: metrics.achievements
 * @returns {object[]}
 */
export function strengthAchievementsFor(record, earlier, settings, { now = Date.now(), prs = strengthAchievements,
  all = metrics.achievements } = {}) {
  const prev = (Array.isArray(earlier) ? earlier : []).filter((r) => r && r.id !== record?.id);
  const out = [];
  try {
    out.push(...(prs(record, prev) ?? []));
  } catch (err) {
    console.error('[app] exercise PRs failed', err);
  }
  try {
    out.push(...(all(record, prev, settings, { now }) ?? []).filter((a) => a?.type === 'week' || a?.type === 'streak'));
  } catch (err) {
    console.error('[app] week and streak achievements failed', err);
  }
  return out;
}

/**
 * A finished ride's achievements (PLAN §3.10: ride PRs count rides; week and streak every kind): PRs and the goal
 * against the earlier rides, the week and streak achievements against every earlier record — one call when every
 * earlier record is a ride (1.x histories: unchanged).
 * @param {object} ride
 * @param {object[]} earlier every stored record
 * @param {object} settings
 * @param {{ now?: number, all?: Function }} [opts] all: metrics.achievements
 * @returns {object[]}
 */
export function rideAchievementsFor(ride, earlier, settings, { now = Date.now(), all = metrics.achievements } = {}) {
  const prev = Array.isArray(earlier) ? earlier : [];
  const rides = prev.filter(isRide);
  if (rides.length === prev.length) return all(ride, prev, settings, { now });
  const mixed = (a) => a?.type === 'week' || a?.type === 'streak';
  return [...all(ride, rides, settings, { now }).filter((a) => !mixed(a)),
    ...all(ride, prev, settings, { now }).filter(mixed)];
}

const utf8Bytes = (text) => new TextEncoder().encode(text).length;

/**
 * ctx.library (D33, PLAN §3.7): the kv 'library' record — My equipment (2.0), own exercises and workouts (2.1),
 * challenges (2.3), sessions (2.4). load() reads and validates it (at start-up and after a restore); get() is that
 * validated copy, to be read, never changed in place; update(fn) is a serialized read-modify-write — the stored record
 * read again, fn(copy) changes the copy or returns the next library, which is validated, stamped (v, updatedAt), kept
 * within 512 KB, written, then emitted as 'library' { library, prev }. It rejects, leaving everything as it was, for
 * a library saved by a newer Momentum (read-only, err.code 'readonly'), one over 512 KB ('too-big'), a throwing fn or
 * a failed write.
 * @param {{ kv: { get: (key: string, fallback: any) => Promise<any>, set: (key: string, value: any) => Promise<any> },
 *   emit?: (type: string, payload: object) => void, validate?: (raw: unknown) => object, now?: () => number }} deps
 * @returns {{ get(): object, load(): Promise<object>, update(fn: (lib: object) => object|void): Promise<object> }}
 */
export function createLibraryStore({ kv, emit = () => {}, validate = validateLibrary, now = Date.now } = {}) {
  let lib = validate(null);
  let isRead = false;   // 4.17.1 `lib` is what is stored; false until a read worked
  const set = (next) => {
    lib = next;
    ownMoves(lib?.exercises);   // 4.4: the filmed movements of today, for the copies in workouts and past sessions
  };
  let chain = Promise.resolve();
  const queue = (job) => {
    const run = chain.then(job);
    chain = run.catch(() => {});
    return run;
  };
  const fail = (code, message) => Object.assign(new Error(message), { code });
  const reread = async () => {
    set(validate(await kv.get(LIBRARY_KV, null)));
    isRead = true;
    return lib;
  };
  return {
    get: () => lib,
    loaded: () => isRead,   // 4.17.1 false: not read (yet), so nothing missing in it is a deletion (js/cloud/sync.js)
    load: () => queue(() => {
      isRead = false;
      return reread().catch((err) => {
        console.warn('[app] library not readable', err);
        return lib;
      });
    }),
    update: (fn) => queue(async () => {
      await reread().catch((err) => {   // 4.0: what cannot be read is never written over
        throw Object.assign(fail('unread', 'the library is not readable'), { cause: err });
      });
      if (lib?.readOnly === true) throw fail('readonly', 'the library was saved by a newer Momentum');
      const draft = structuredClone(lib);
      const out = await fn(draft);
      const next = validate({ ...(out && typeof out === 'object' ? out : draft), v: LIBRARY_VERSION, updatedAt: now() });
      if (utf8Bytes(JSON.stringify(next)) > LIBRARY_LIMITS.bytes) throw fail('too-big', 'the library would pass 512 KB');
      await kv.set(LIBRARY_KV, next);
      const prev = lib;
      set(next);
      try {
        emit('library', { library: next, prev });
      } catch (err) {
        console.error('[app] library event failed', err);
      }
      return next;
    }),
  };
}

// ---- runtime state (browser only) --------------------------------------------------------------------------------

let ctx = null;
let flags = { dev: false, nolock: false, db: null, demo: false, sw: false };
let realBike = null;
let sim = null;
let hub = null;
let hrm = null;
let recorder = null;
let cues = null;
let alerts = null;                // 1.1 interval alerts (AlertTracker, UX §7.19, D15)
let hrAlerts = null;              // 2.11.0 the heart-rate alert (HrAlertTracker)
let strength = null;              // 2.0 the strength engine (StrengthRecorder = ctx.strength, D35), ticked like recorder
let strengthCues = null;          // 2.0 its cues (keys + typed params), fed here, delivered by ui/strength-audio.js
let away = null;                  // 2.0 strengthPlumbing(): the away rule's page side, the engine's ticks, snapshots
let strengthClock = fastClock(1); // 2.0 the engine's clock: Date.now, or ?fast=<n> on a dev host
let strengthWas = false;          // the engine was running or paused at its last 'state' event
let live = null;                  // 3.9.0 the Android app's live notification (js/native/live.js); inert in a browser
let dbError = null;
let settingsUnread = false;        // the stored settings could not be read at launch: this session never writes over them
let started = false;
let dead = false;                 // the window lock went to another window: no timers, no storage writes
let rideCache = [];               // stored rides (newest first), refreshed with ctx.records
let connectIntent = null;         // 'user' while a tapped connect runs, 'quiet' for a silent demo start
let bikeWas = 'idle';
let strapWas = 'idle';
let finishing = null;             // the running finishRide() promise
let undoDiscard = null;           // { snapshot, cueState } of the last discarded ride
let carry = null;                 // resumeCarry() of the ride taken back by "Resume ride", for its next save
let persistAsked = false;         // the first-save storage toast was shown in this page's life
let pendingLevel = null;
let lastSnapshotAt = 0;
let lastCueTickAt = 0;
let snapshotChain = Promise.resolve();
let snapshotQueued = false;
// Whether the last crash-safety snapshot reached storage (data-1): a full disk must not fail silently.
const snapshotHealth = { ok: true, error: null, lastOkAt: 0, warnedFor: null };
let settingsChain = Promise.resolve();
let unloadGuard = false;
const lockState = { wanted: false, engaged: false };
const wakeState = { sentinel: null, busy: false, toastFor: null, refused: false };   // refused: no retry until reset
const timers = { tick: 0, demo: 0, level: 0, lastFinished: 0, background: 0, idle: 0 };
// D13: why Momentum let go of each device (null | 'background' | 'idle'), the hidden spell, a computer's idle clock
const released = { bike: null, hrm: null };
const bg = { since: null };                     // hiddenSpell(): start of "hidden with no ride" (null: visible / ride)
const idle = { lastAt: 0, returning: false };   // lastAt: last tap, click, key, wheel or pedalling (or page shown)
let computer = false;                           // isComputer(): only computers let go after TIMING.idleReleaseMs
let releasing = false;                          // release() runs: its own 'state' events must not release again
let checkQueued = false;                        // a checkBackground() microtask is pending
// 2.3.5: check() looks for a newer version now (Settings › Help & about); version: the waiting one's, once known
const update = { available: false, version: null, apply: () => applyUpdate(), check: () => checkForUpdate() };
const install = { canPrompt: false, installed: false, prompt: () => promptInstall() };
let deferredInstall = null;
let swReg = null;
let updateAsked = false;
let updateOffered = false;
let reloading = false;
let lastUpdateCheck = 0;

const IS_BROWSER = typeof window !== 'undefined' && typeof document !== 'undefined';
const rootEl = () => document.documentElement;
const viewEl = () => document.getElementById('view');
const tabsEl = () => document.getElementById('tabs');
const rideActive = () => recorder?.state === 'riding' || recorder?.state === 'paused';
const workoutRideActive = () => rideActive() && recorder.goal?.type === 'workout';   // 1.3 guided workouts
// 2.0 (PLAN §3.11, D36): the live activity. rideActive() stays the bike's (its 22 bike-only call sites); the 22 that
// any activity concerns ask activityActive() or liveKind() (not named activityKind: that is the exported pure helper).
const strengthActive = () => strength?.state === 'running' || strength?.state === 'paused';
const comboActive = () => ctx?.train?.active === true && ctx.train.count > 1;   // 2.4: a session's multi-part run
const activityActive = () => rideActive() || strengthActive() || comboActive();
const liveKind = () => activityKind({ rideState: recorder?.state ?? null, strengthState: strength?.state ?? null,
  comboActive: comboActive() });
// 2.13.0 (D43): a live outdoor run pins #/outdoor; it is not a liveKind() (its own wake lock, snapshot and recorder).
// 3.13 (D55): a live machine session is held the same way (outdoorLive() covers it) and pins #/machine.
const machineLive = () => machineState() !== null;
const outdoorLive = () => outdoorState() !== null || machineLive();
const livePin = () => (machineLive() ? '#/machine' : outdoorLive() ? '#/outdoor' : pinRoute({ rideState: recorder?.state ?? null,
  strengthState: strength?.state ?? null, comboPhase: comboActive() ? ctx.train.phase : null,
  partKind: comboActive() ? ctx.train.part?.kind ?? null : null }));
const strengthNow = () => strengthClock.now();
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const reducedMotion = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;

function safe(fn, label = 'callback') {
  try {
    return fn();
  } catch (err) {
    console.error(`[app] ${label} failed`, err);
    return undefined;
  }
}

// ---- boot: window lock, settings, ctx, launch sequence (CONTRACT_CHANGES §9 steps 0, 1, 8) ------------------------

async function boot() {
  flags = parseFlags(location.search, location.hostname);
  startTheme();
  captureHello('#/today');   // 2.10.2: a "Share Momentum" link (#/hi?l=fr), before the router (4.0: to Today)
  shareWaiting = captureShare('#/today') || storedShare() !== null;   // 2.3: before the lock and the router
  captureLink();   // 4.16: a shortcut's or a widget's link (#/do/…): its page first, the action once the app is ready
  watchLaunches();   // 2.3.3: links handed to this window by the manifest's launch_handler
  captureInstall();
  let steal = false;
  try {
    steal = sessionStorage.getItem(STEAL_KEY) === '1';
    sessionStorage.removeItem(STEAL_KEY);
  } catch {
    steal = false;
  }
  const lock = await acquireLock({ steal });
  if (lock === 'busy') {
    lockBusy = true;
    // 2.3.3: a link opened here while another window holds the lock goes to that window ("Sent to Momentum")
    if (shareWaiting && await handOffShare(takeShare())) return;
    renderWindowState(false);
    return;
  }
  if (lock === 'granted') hearShares();
  if (steal) await delay(TIMING.stealSettleMs);
  await start();
}

// ---- 4.16 action links: the app's shortcuts and widgets, Chrome's shortcuts (js/core/app-links.js) ----------------

let pendingLink = null;   // { action, at } taken from the address, until the app is ready to do it
let lastLink = null;      // { hash, at }: the last one taken, so Chrome's launch queue does not do the first launch's again
const LINK_SETTLE_MS = 350;   // the link's page shows first, then its action (a sheet over it, a toast on it)

/**
 * An action link in the address (`#/do/water?at=…`): its page put in its place (also in the Back stack), the action
 * kept until the app is ready. A link whose tap time was already taken here (sent twice, a reload) only shows its page.
 * @returns {boolean} whether there is one to do
 */
function captureLink() {
  const link = parseLink(location.hash);
  if (!link) return false;
  const landing = landingOf(link.action, { bike: usesBike(ctx?.settings) }) ?? (current ? routeHash(current) : '#/today');
  history.replaceState(history.state, '', `${location.pathname}${location.search}${landing}`);
  return keepLink(link);
}

function keepLink(link) {
  if (link.at !== null && linkSeen(link.at)) return false;
  pendingLink = link;
  lastLink = { hash: linkHash(link.action), at: Date.now() };
  return true;
}

/** Chrome's launch queue: the link's page, then its action. @param {{ action: string, at: number|null }} link */
function takeLink(link) {
  if (!keepLink(link)) return;
  const landing = landingOf(link.action, { bike: usesBike(ctx?.settings) });
  if (landing) go(landing);
  runPendingLink();
}

/** A tap time this window has taken already (sessionStorage), marked now. @param {number} at */
function linkSeen(at) {
  const key = 'momentum.linksSeen';
  let seen = [];
  try { seen = JSON.parse(sessionStorage.getItem(key) ?? '[]'); } catch { /* none yet */ }
  if (!Array.isArray(seen)) seen = [];
  if (seen.includes(at)) return true;
  try { sessionStorage.setItem(key, JSON.stringify([...seen, at].slice(-30))); } catch { /* private mode */ }
  return false;
}

/**
 * Do the waiting link's action on its page: never before the app is ready nor during the first start; during a live
 * ride, workout or (4.17.1) activity outside only a glass of water (the rest waits for nothing: the live screen stays).
 */
async function runPendingLink() {
  const link = pendingLink;
  if (!link || !shareReady || dead || !ctx || !routerOn) return;
  pendingLink = null;
  if (!ctx.settings?.onboarded) return;
  if (link.action !== 'water' && (activityActive() || outdoorLive() || ctx.train?.active === true)) return;
  await delay(LINK_SETTLE_MS);
  if (dead) return;
  try {
    const mod = await import('./ui/app-links-run.js');
    await mod.runLink(ctx, link, { openFind: () => openFind() });
  } catch (err) {
    console.warn('[app] link not done', err);
  }
}

// ---- 2.3 share links (ARCHITECTURE §10 D42, PLAN §7.3) ------------------------------------------------------------

let pendingShare = null;   // { code, v } taken from the address bar, until its add sheet opens
let pendingHello = null;   // 2.10.2: the language of a "Share Momentum" link ('en' | 'fr' | 'de'), until it is used
let shareWaiting = false;  // a link waits (here or in this tab's sessionStorage)
let shareOpening = false;  // 4.17.1: it was taken and its sheet is on its way: no walkthrough, no question under it
let shareReady = false;    // recovery and the first start are done: an add sheet may open
let lockBusy = false;      // 2.3.3: another window holds the lock (this one shows "Use here" or "Sent to Momentum")
let lastShare = null;      // 2.3.3: { code, at } of the last code taken, so one tap seen twice opens one sheet
let shareChannel = null;   // 2.3.3: the lock holder's BroadcastChannel('momentum-share')

/**
 * A share link in the address bar (`#/add?z=…&v=1`): its code kept for this tab, and the address put back to
 * `fallback` (the route that was showing), so the link never stays in the address bar or the Back stack.
 * @param {string} fallback
 * @returns {boolean} whether there was one
 */
function captureShare(fallback) {
  const found = shareInHash(location.hash);
  if (!found) return false;
  if (found.code) keepShare(found);
  history.replaceState(history.state, '', `${location.pathname}${location.search}${fallback}`);
  return !!found.code;
}

/**
 * 2.10.2: a "Share Momentum" link in the address bar (`#/hi?l=fr`): its language kept, the address put back to
 * `fallback`. @param {string} fallback @returns {boolean} whether there was one
 */
function captureHello(fallback) {
  const lang = helloInHash(location.hash);
  if (!lang) return false;
  pendingHello = lang;
  history.replaceState(history.state, '', `${location.pathname}${location.search}${fallback}`);
  return true;
}

/**
 * 2.10.2: use a "Share Momentum" link's language. A phone that never chose one ("Phone language") takes it at once
 * (`early`: before the first start, so the welcome is already in it; the app reloads in it); one that chose another is
 * asked once the app is ready — never during a ride or a workout (the link is dropped then), never switched by itself.
 * @param {{ early?: boolean }} [opts]
 */
async function useHello({ early = false } = {}) {
  const lang = pendingHello;
  if (!lang || dead || !ctx) return;
  const action = helloAction(lang, { setting: ctx.settings?.language, current: format.LANG });
  if (action === 'set') {
    pendingHello = null;
    await ctx.saveSettings({ language: lang });   // saveSettings() reloads in it when it is another one
    return;
  }
  if (action !== 'offer') {
    pendingHello = null;
    return;
  }
  if (early) return;   // asked once the app is ready
  pendingHello = null;
  if (activityActive() || outdoorLive() || ctx.train?.active === true) return;
  const name = t(`set.lang.${lang}`);
  const ok = await ctx.ui?.confirm?.({ title: t('hello.offer.title', { lang: name }), body: t('hello.offer.body', { lang: name }),
    okText: t('hello.offer.ok', { lang: name }), cancelText: t('hello.offer.keep') });
  if (ok && !dead) await ctx.saveSettings({ language: lang });
}

/** Keep a code for this tab (memory and sessionStorage) until its add sheet opens; the newest replaces it. */
function keepShare({ code, v }) {
  pendingShare = { code, v };
  lastShare = { code, at: Date.now() };
  try {
    sessionStorage.setItem(SHARE_KEY, JSON.stringify({ ...pendingShare, at: Date.now() }));
  } catch { /* this tab keeps it in memory */ }
}

/**
 * 2.3.3: the launch queue. A link tapped while Momentum is installed and open comes here (focus-existing) instead of
 * a new page; the first launch's own link comes here too, already taken by boot() (isRepeat). In a window without the
 * lock it goes on to the lock holder.
 */
function watchLaunches() {
  const queue = globalThis.window?.launchQueue;
  if (typeof queue?.setConsumer !== 'function') return;
  queue.setConsumer((params) => {
    if (launchRide(params?.targetURL)) {   // 3.10: Start ride while Momentum is open: the ride screen, as in the app
      go('#/ride?go=1');
      return;
    }
    const link = linkInUrl(params?.targetURL);   // 4.16: a shortcut while Momentum is open (its first launch: done)
    if (link) {
      if (!sameLaunch(lastLink, linkHash(link.action), Date.now())) takeLink(link);
      return;
    }
    const share = launchShare(params?.targetURL);
    if (!share || isRepeat(lastShare, share.code, Date.now())) return;
    if (lockBusy || dead) {
      lastShare = { code: share.code, at: Date.now() };
      handOffShare(share).then((sent) => {
        if (!sent) {   // nobody took it: this tab keeps it, and "Use here" opens it
          keepShare(share);
          shareWaiting = true;
        }
      });
      return;
    }
    keepShare(share);
    shareWaiting = true;
    openPendingShare();
  });
}

/**
 * 2.3.3: post a code to the window holding the lock; when it takes it, this window says "Sent to Momentum — switch
 * to the app." (no "Use here"). False when there is no code, no channel or no answer.
 * @param {{ code: string, v: number }|null} share
 */
async function handOffShare(share) {
  if (!share?.code || typeof globalThis.BroadcastChannel !== 'function') return false;
  let channel = null;
  try {
    channel = new BroadcastChannel(handoffChannelName(flags.db));
    const sent = await sendToHolder(channel, share);
    if (sent) renderShareSent();
    return sent;
  } catch (err) {
    console.warn('[app] link not handed over', err);
    return false;
  } finally {
    channel?.close();
  }
}

/** 2.3.3: the lock holder hears links opened in other windows and opens them as its own (when nothing is in the way). */
function hearShares() {
  if (shareChannel || typeof globalThis.BroadcastChannel !== 'function') return;
  try {
    shareChannel = new BroadcastChannel(handoffChannelName(flags.db));
  } catch {
    return;
  }
  listenForShares(shareChannel, (share) => {
    if (dead) return;
    keepShare(share);
    shareWaiting = true;
    openPendingShare();
  });
}

/**
 * The code this tab keeps (dropped after 7 days), or null. 2.3.4: a link this version could not read waits for the
 * next version (the update reloads the page, and the preview opens then).
 */
function storedShare() {
  let storage = null;
  try {
    storage = sessionStorage;
  } catch { /* none */ }
  return keptShare(storage, { appVersion: APP_VERSION, now: Date.now() });
}

/** The waiting share, taken (memory and sessionStorage cleared). */
function takeShare() {
  const share = pendingShare ?? storedShare();
  pendingShare = null;
  shareWaiting = false;
  try {
    sessionStorage.removeItem(SHARE_KEY);
  } catch { /* gone */ }
  return share;
}

/**
 * Open the add sheet of a waiting link — never during recovery, the first start, a ride or a workout (it waits, and the
 * next route change after them opens it).
 */
async function openPendingShare() {
  if (!shareWaiting || !shareReady || dead || !ctx || !routerOn || !ctx.settings?.onboarded) return;
  if (activityActive() || outdoorLive() || ctx.train?.active === true) return;
  const share = takeShare();
  if (!share) return;
  shareOpening = true;
  try {
    const mod = await import('./ui/share.js');
    await mod.openAddSheet(ctx, share);
  } catch (err) {
    console.warn('[app] shared link not opened', err);
  } finally {
    shareOpening = false;
  }
}

/**
 * Step 0: hold the Web Lock for the page life ('granted'), or learn that another window has it ('busy').
 * 'skipped' with ?nolock=1 or without navigator.locks. Losing it later (stolen) runs onLockLost().
 */
function acquireLock({ steal = false } = {}) {
  const locks = globalThis.navigator?.locks;
  if (flags.nolock || typeof locks?.request !== 'function') return Promise.resolve('skipped');
  return new Promise((resolve) => {
    let granted = false;
    const opts = steal ? { steal: true } : { ifAvailable: true };
    locks.request(lockNameFor(flags.db), opts, (lock) => {
      if (!lock) {
        resolve('busy');
        return null;
      }
      granted = true;
      resolve('granted');
      return new Promise(() => {});   // released only when the page goes away (or the lock is stolen)
    }).catch((err) => {
      if (granted) onLockLost(err);
      else resolve('busy');
    });
  });
}

async function start() {
  if (started) return;
  started = true;
  try {
    loadView(parseRoute(location.hash).view);   // 4.17.1: asked for first; the router takes it from here (startRouter)
    const db = openDatabase();
    const settings = await loadSettings(db);
    build(db, settings);
    wire();
    startLive();
    wireFind();   // 4.6 (D69)
    wireLevels(ctx, { live: () => activityActive() || outdoorLive(), tabs: tabsEl });   // 4.11 (D75): before the first view
    if (flags.dev) globalThis.__momentum = ctx;
    applySettings(ctx.settings, null);
    registerServiceWorker();
    if (!settings.onboarded) loadModule('setup');
    await loadLastFinished();
    await ctx.library.load();   // 2.0 (D33): kv 'library' before the router (the Workouts tab, the player's equipment)
    await ctx.weights.load();   // D54: the weight log (its event sets the profile weight from the latest weigh-in)
    await ctx.health.load();   // 4.0 (D59): the health trackers' logs, before the router (Today reads them)
    await ctx.ai.load();   // 4.0 (D62): whether this device holds an AI key
    await refreshRecords();
    cleanSavedGripHr();   // 1.2 (D19): in the background, once per saved grip ride
    repairStrength();     // 2.0 (D32, PLAN §1.8): in the background, the workouts an older app recalculated
    await ctx.cloud.auth.load();   // 3.10 (§12): this device's session, then sync (its first round a moment later)
    await ctx.cloud.consent.load();   // 4.14 (D78): what this device knows of the account's consent
    ctx.events.on('cloud', (st) => { if (st?.consent === 'ask') askConsent(); });   // asked once, at a free moment
    ctx.cloud.sync.start();
    await ctx.social.load();   // 4.12 (D76): what this device knows of the friends' page; it asks nothing
    startCheers(ctx, { what: trainsNow });
    startTimers();
    startRouter();
    loadOverlays();
    await ctx.combo?.load?.();   // 2.4.2: before crash recovery, so a recovered part is still the session's
    await runCrashRecovery();
    await useHello({ early: true });   // 2.10.2: a phone without a language takes the link's before the welcome
    const setup = await runFirstStart();
    shareReady = true;
    openFindNow();
    useHello();   // 2.10.2: one with another language is asked
    openPendingShare();   // 2.3: a link that opened the app (also on a phone that has just been through welcome)
    runPendingLink();   // 4.16: a shortcut's or a widget's action
    connectOnLaunch();
    beginTour(setup);   // 4.10 (D74): the first tour, right after the setup
    // Installed (standalone) launch: ask again for storage protection. Chromium grants or declines it silently (other
    // browsers may prompt, so only there); requestPersistence() returns at once when it is already granted.
    if (persistOnLaunch({ installed: install.installed, chromium: !!globalThis.navigator?.userAgentData, dbError })) {
      askPersistence('launch');
    }
  } catch (err) {
    console.error('[app] start failed', err);
    renderFatal();
  }
}

/** ctx.db: the db.js namespace, bound to a separate database with ?db=<name>. */
function openDatabase() {
  const own = flags.db ? dbModule.createDb({ name: flags.db, track: true }) : null;
  return { ...dbModule, ...(own ?? {}), name: own?.name ?? dbModule.DB_NAME };
}

async function loadSettings(db) {
  let stored = null;
  try {
    await db.openDb();
    stored = await db.kv.get('settings', null);
  } catch (err) {
    dbError = err?.code ?? 'failed';
    settingsUnread = true;
    console.warn('[app] storage unavailable; settings and rides will not be kept', err);
  }
  const settings = mergeSettings(stored);
  if (stored && !dbError && stored.version !== settings.version) {
    db.kv.set('settings', settings).catch((err) => console.warn('[app] settings migration not saved', err));
  }
  return settings;
}

// ---- ctx ----------------------------------------------------------------------------------------------------------

function build(db, settings) {
  const getSettings = () => (ctx ? ctx.settings : settings);
  realBike = new BikeConnection({ wheelCircumferenceMm: settings.bike?.wheelMm });
  hub = new BikeHub(realBike);
  hrm = new HeartRateMonitor();
  recorder = new RideRecorder({ getSettings });
  cues = new CueEngine();
  alerts = new AlertTracker();
  hrAlerts = new HrAlertTracker();
  // 2.0 (D35, D36): the strength engine and its cues share one clock (?fast=<n> on a dev host runs it n times faster)
  strengthClock = fastClock(fastFactor(location.search, location.hostname));
  strength = new StrengthRecorder({ now: strengthNow });
  strengthCues = new StrengthCues({ now: strengthNow });
  away = strengthPlumbing({ engine: strength, cues: strengthCues, now: strengthNow });
  const library = createLibraryStore({ kv: db.kv, emit: (type, payload) => ctx?.events.emit(type, payload) });
  // D54 weight control: the weight log (kv 'weights'), its own store; its 'weights' event sets the profile weight
  const weights = createWeightStore({ kv: db.kv, emit: (type, payload) => ctx?.events.emit(type, payload) });
  // 4.0 (D59): water, food, fasts, supplements, doses, heights, measures… — a log each, with its own event
  const health = createHealthStores({ kv: db.kv, emit: (type, payload) => ctx?.events.emit(type, payload) });
  feedback.configure({ getSettings });
  ctx = {
    settings,
    saveSettings,
    bike: hub,
    hrm,
    recorder,
    cues,
    db,
    exporter,
    metrics,
    format,
    strings,
    charts,
    dom,
    feedback,
    ui: {
      toast: dom.toast,
      confirm: dom.confirm,
      sheet: dom.sheet,
      banner: dom.banner,
      holdButton: dom.holdButton,
      explain: (metricKey, opts = {}) => lazyOverlay('liveSheets', (m) => m.openExplain?.(ctx, metricKey, opts)),
      knobPicker: (opts = {}) => lazyOverlay('liveSheets', (m) => m.openKnobPicker?.(ctx, opts)),
      search: (opts = {}) => openFind(opts),   // 4.6 (D69): the search of the whole app
      lock: {
        get on() { return lockState.engaged; },
        set: (on) => setLock(on),
      },
    },
    router: {
      go: (hash, opts) => go(hash, opts),
      back: () => back(),
      place: () => place(),   // 4.16.1: where a session begins, and back to it
      backTo: (at) => backTo(at),
      get current() {
        return current ? { route: current.route, id: current.id, query: { ...current.query } } : null;
      },
    },
    events: new Emitter(),
    records: emptyRecords(),
    install,
    wake: { held: false, refused: false },
    lastFinished: null,
    version: APP_VERSION,
    update,                       // extension: { available, apply() } for the Settings update banner
    dbError,                      // extension: null | 'unavailable' | 'blocked' | 'failed' (private mode banner)
    released: {                   // extension (D13): why Momentum let go of each device, for the home card's line
      get bike() { return released.bike; },   // null | 'background' | 'idle'
      get hrm() { return released.hrm; },
      idleMin: TIMING.idleReleaseMs / 60_000,
    },
    connectBike,
    reconnectBike,
    disconnectBike,
    forgetBike,
    connectHrm,
    disconnectHrm,
    startDemo,
    stopDemo,
    startRide,
    pauseRide,
    resumeRide,
    lap,
    setLevel,
    setGoal,
    finishRide,
    discardRide,
    resumeLastRide,
    // 2.0 (D33, D35, D36): the strength engine, the library, the live activity; ctx.train below (it reads ctx)
    strength,
    library,
    weights,   // D54: ctx.weights — get(), load(), update(fn); the weight page and Settings › Profile › Weight
    health,   // 4.0 (D59): ctx.health.water, .food, .myfoods, .fasts, .supplements, .doses, .people, .heights, .measures
    ai: createAi({ getSettings, kv: db.kv, emit: (type, payload) => ctx?.events.emit(type, payload) }),   // 4.0 (D62)
    activity: () => liveKind(),
    openSetup,   // 4.9 (D72): "Set up my goals"
    tour: { open: openTour, can: canFind, show: showTourPage },   // 4.10 (D74): the walkthrough
  };
  // 3.3 (D49): planById() and the plan rides find your own training plans and bike workouts, always the current lists
  setOwnPlanSources({ plans: () => ctx?.library?.get()?.rideplans, workouts: () => ctx?.settings?.training?.custom });
  ctx.train = createTrainController(ctx, {
    persist: persistStrength,
    now: strengthNow,
    snapshot: () => away.snapshot(),
    restore: (snap) => restoreStrength(snap),
    clearSnapshot: () => clearActiveStrength(),
    records: () => rideCache,
    prepare: () => {
      strengthClock.rebase();   // ?fast: the record starts at the real time
      safe(() => strengthCues.reset(), 'strength cues');
      configureStrengthCues();
    },
  });
  ctx.combo = createComboRunner(ctx);   // 2.4.2 Sessions: the cursor in kv 'activeCombo' (D45)
  // 3.10 (ARCHITECTURE §12): the account of this device and the sync of its data; Settings › Account shows both
  // 4.12 (D76): a stand-in on this computer takes the place of both while its page is tried out
  const friendsCloud = socialCloud(CLOUD, { dev: flags.dev, search: location.search });
  const auth = createAuth({ config: friendsCloud.url ? friendsCloud : CLOUD, kv: db.kv, onChange: (user) => {
    if (!ctx?.cloud) return;
    ctx.cloud.sync.signedIn(user);
    ctx.social?.signedIn(user);   // 4.12 (D76)
    ctx.events.emit('cloud', ctx.cloud.sync.status());
  } });
  // 4.14 (D78): the account's consent to keep health data on the server; every sync round asks it first
  const consent = createConsent({ auth, kv: db.kv, onChange: () => {
    if (ctx?.cloud) ctx.events.emit('cloud', ctx.cloud.sync.status());
  } });
  const sync = createSync({ db, auth, library, events: ctx.events, busy: () => liveKind() != null || outdoorLive(),
    settings: { get: () => ctx.settings, save: (patch) => saveSettings(patch) }, consent,
    sources: [weightSource(weights), ...health.sources()] });   // 3.11 the weight log (D54), 4.0 the health logs (D59)
  ctx.cloud = { auth, sync, consent, config: CLOUD, ready: cloudReady(CLOUD) };
  // 4.12 (D76): friends, shares, cheers and challenges — made-up friends on this device, or the server's
  ctx.social = createSocial({ kv: db.kv, auth, config: friendsCloud, events: ctx.events, t, getSettings: () => ctx.settings,
    saveSettings: (patch) => saveSettings(patch) });
  ctx.events.on('social', () => syncFriendsCount());   // 4.15 (D79): the count on the Friends tab
  ctx.native = nativeApp;   // the Android app's bridge (null in a browser): its native Google sign-in
}

function emptyRecords() {
  return { records: metrics.records([], { now: Date.now() }), bests: null, nonDemoCount: 0 };
}

/**
 * Persist a settings patch: settings.patchSettings → ctx.settings (replaced) → 'settings' event → kv (in order).
 * @param {object} patch
 * @returns {Promise<object>} the new Settings (also when storage failed: it then lives in memory only)
 */
function saveSettings(patch) {
  const prev = ctx.settings;
  const next = patchSettings(prev, patch);
  ctx.settings = next;
  applySettings(next, prev);
  // 1.3 (D20, D21, D22): a ride goal saved straight to settings (a workout started from Settings, a plan, the coach
  // pick) is the next ride's goal — the recorder's idle goal follows it, as ctx.setGoal() does, also after a Today chip
  if (idleGoalFollows(patch, rideActive())) safe(() => recorder?.setGoal(next.goals.ride), 'idle goal');
  ctx.events.emit('settings', { settings: next, prev, patch });
  const write = settingsChain
    .then(() => (dead || settingsUnread ? undefined : ctx.db.kv.set('settings', next)))
    .catch((err) => console.warn('[app] settings not saved', err));
  settingsChain = write;
  // 2.2 (UX §7.41): a change to another language than this launch's starts the app again in it (Settings refuses it during
  // an activity) — 4.0.1: once every save asked for so far is written; the reload used to overtake the write, and the
  // choice was gone at the next start
  if (prev.language !== next.language && langOf(next.language) !== format.LANG) {
    write.then(() => settingsChain).then(() => location.reload());
  }
  return write.then(() => next);
}

function applySettings(next, prev) {
  const html = rootEl();
  html.style.setProperty('--num-scale', String(numScale(next.display)));
  html.dataset.numSize = next.display?.numberSize ?? 'm';
  if (!prev || prev.display?.theme !== next.display?.theme) applyTheme(next.display?.theme ?? 'dark');
  if (!prev || prev.language !== next.language) mirrorLanguage(next.language ?? 'auto');   // the reload: saveSettings()
  applyAccent(next.display?.accent);   // 3.7 (UX §7.66, ARCHITECTURE §10 D53): <html data-accent> and its mirror
  // 4.22 (D87): who shows the exercises; js/ui/figure.js reads it, and a figure on the screen changes at once
  const look = next.display?.figureLook === 'simple' ? 'simple' : 'person';
  if (html.dataset.figures !== look) {
    html.dataset.figures = look;
    globalThis.dispatchEvent?.(new Event('momentum:figures'));
  }
  // 1.5 zone colours (UX §7.35, ARCHITECTURE §10 D31): <html data-zones> picks the zone palette; set only on a change,
  // because charts.js redraws every live chart when it changes (as for data-theme)
  const zones = next.display?.zoneColors === 'cb' ? 'cb' : 'standard';
  if (html.dataset.zones !== zones) html.dataset.zones = zones;
  if (!prev) return;
  if (routerOn && friendsTab(prev) !== friendsTab(next)) syncTabs();   // 4.15 (D79): Friends or Progress, by the age
  if (usesBike(prev) !== usesBike(next) && routerOn) {   // 2.3.1: the Ride tab comes and goes with the bike
    syncTabs();
    if (!usesBike(next) && current?.route === 'ride' && !rideActive()) go(defaultRoute(next), { replace: true });
  }
  if (rideActive() && (prev.units !== next.units || prev.feedback?.voiceEvery !== next.feedback?.voiceEvery)) {
    cues.configure({ units: next.units, voiceEvery: next.feedback?.voiceEvery });
  }
  if (prev.display?.keepAwake !== next.display?.keepAwake) retryWake();
  if (prev.feedback?.voice && !next.feedback?.voice) safe(() => feedback.hush(), 'hush');
}

// ---- theme (1.2, ARCHITECTURE §10 D18, UX §7.23) -------------------------------------------------------------------

const PREFERS_LIGHT = '(prefers-color-scheme: light)';
/** settings.display.theme being painted; until the settings load, the one index.html's inline script painted. */
let themeSetting = 'dark';

/** The language a choice ('auto' | 'en' | 'fr' | 'de') stands for on this phone. */
function langOf(choice) {
  return resolveLang(choice ?? 'auto', globalThis.navigator?.languages ?? []);
}

/** Settings loaded or changed (2.2, UX §7.41): the `momentum.lang` mirror the next launch reads before any string is drawn. */
function mirrorLanguage(choice) {
  try {
    if (localStorage.getItem(LANG_KEY) !== choice) localStorage.setItem(LANG_KEY, choice);
  } catch {
    // storage blocked: every launch starts in the phone's language, then follows this one after a change
  }
}

/** Boot: take over from index.html's inline script (its setting, the mirror); Match phone follows the phone live. */
function startTheme() {
  try {
    rootEl().lang = format.LANG;
  } catch {
    // no document
  }
  try {
    themeSetting = localStorage.getItem(THEME_KEY) ?? 'dark';
  } catch {
    themeSetting = 'dark';   // storage blocked: the inline script painted dark too
  }
  try {
    globalThis.matchMedia?.(PREFERS_LIGHT)?.addEventListener?.('change', () => safe(paintTheme, 'theme'));
  } catch (err) {
    console.warn('[app] the phone theme cannot be followed', err);
  }
}

/** Settings loaded or changed: paint display.theme and keep the localStorage mirror the next launch paints from. */
function applyTheme(setting) {
  themeSetting = setting;
  try {
    if (localStorage.getItem(THEME_KEY) !== setting) localStorage.setItem(THEME_KEY, setting);
  } catch {
    // storage blocked: the next launch paints dark first, then this theme once the settings load
  }
  paintTheme();
}

/** <html data-theme> = the resolved theme; the status-bar colour (theme-color) and the color-scheme meta follow. */
function paintTheme() {
  const theme = resolveTheme(themeSetting, globalThis.matchMedia?.(PREFERS_LIGHT)?.matches === true);
  const html = rootEl();
  if (html.dataset.theme !== theme) html.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOR[theme]);
  document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', theme);
}

/**
 * 3.7: <html data-accent> = display.accent (css/app.css section 1d swaps the brand tokens; set only on a change,
 * because charts.js redraws every live chart when it changes), and the mirror index.html paints the next launch from.
 */
function applyAccent(setting) {
  const accent = OPTIONS.accent.includes(setting) ? setting : 'sunset';
  const html = rootEl();
  if (html.dataset.accent !== accent) html.dataset.accent = accent;
  try {
    if (localStorage.getItem(ACCENT_KEY) !== accent) localStorage.setItem(ACCENT_KEY, accent);
  } catch {
    // storage blocked: the next launch paints the Sunset first, then this accent once the settings load
  }
}

// ---- wiring (CONTRACT_CHANGES §9 steps 2–6) ----------------------------------------------------------------------

function wire() {
  hub.on('data', (reading) => {
    recorder.ingest(reading);
    if (isPedalUse(reading, { real: hub.source === realBike })) idle.lastAt = Date.now();   // D13: pedalling is use
    // D15: a starved hidden page still records its seconds on time, so interval alerts notify on time (2.0: and a
    // workout's rests run on; the away rule keeps any new work step waiting)
    if (tickOnSensorData({ hidden: document.visibilityState === 'hidden', activity: liveKind() })) tickLive();
    checkBackground();   // D13 L2: notifications are not timer tasks, so a starved hidden page still lets go
  });
  hub.on('info', (payload) => recorder.setCapabilities(payload?.capabilities ?? null, hub.info));
  hub.on('state', onBikeState);
  hrm.on('data', (reading) => {
    recorder.ingest(reading);
    away.heartRate(reading?.heartRate);   // 2.0: the strap's heart rate into a workout (gated by the engine)
    if (tickOnSensorData({ hidden: document.visibilityState === 'hidden', activity: liveKind() })) tickLive();
    checkBackground();
  });
  hrm.on('state', onStrapState);
  recorder.setCapabilities(hub.capabilities, hub.info);
  recorder.setBikeConnected(hub.state === 'connected');
  bikeWas = hub.state;
  strapWas = hrm.state;

  recorder.on('state', onRideState);
  recorder.on('sample', (payload) => cues.onSample(payload));
  for (const type of RECORDER_CUE_EVENTS) recorder.on(type, (payload) => cues.onEvent(type, payload));
  recorder.on('lap', () => requestSnapshot());
  recorder.on('autostart', () => go('#/ride'));
  // 3.14 (D56, UX §7.70): pedalling asks what to start first — the session part, today's session, a ride — and starts
  // it by itself after 10 s (js/ui/auto-start.js)
  wireAutoStart(ctx, { recorder, records: () => rideCache, unlock: () => feedback.unlock() });
  recorder.on('long-pause', onLongPause);
  cues.on('cue', onCue);
  recorder.on('sample', onAlertSample);
  // 1.3 guided workouts (UX §7.24, D20): the demo bike follows a step's knob level, a step is worth a snapshot (D8),
  // and the step / countdown / done cues and the pedalling beat (js/ui/workout-audio.js)
  recorder.on('workout-step', () => {
    if (sim) sim.setLevel(recorder.level);
    requestSnapshot();
  });
  recorder.on('workout-done', () => requestSnapshot());
  startWorkoutFeedback({ recorder, ctx, feedback, dom });
  initRace(ctx);   // 1.4 (UX §7.28, D24): the ghost loads at ride start; lead lines; goals.race cleared once used

  // 2.0 (D35, D36): the strength engine. Its 'state' first (pins, wake lock, auto-start suppression…), then every
  // event into the cues (keys + typed params, as the recorder's into the CueEngine), which ui/strength-audio.js
  // delivers (tones, vibration, the voice); a step, a set and an away are worth a snapshot at once (D8).
  strength.on('state', onStrengthState);
  for (const type of STRENGTH_EVENTS) strength.on(type, (payload) => safe(() => strengthCues.onEvent(type, payload), 'strength cue'));
  for (const type of STRENGTH_SNAPSHOT_EVENTS) strength.on(type, () => requestSnapshot());
  safe(() => startStrengthFeedback({ engine: strength, cues: strengthCues, ctx }), 'strength feedback');

  const ev = ctx.events;
  ev.on('settings', () => { if (strengthActive()) configureStrengthCues(); });   // units, sounds, voice mid-workout
  ev.on('ride-saved', () => refreshRecords());
  // 1.3 training plans (UX §7.26, ARCHITECTURE §10 D22): a saved ride may complete the plan's ride of the moment;
  // "Resume ride" takes it back until the ride is saved again
  ev.on('ride-saved', (p) => safe(() => planRideSaved(ctx, p?.ride), 'plan'));
  ev.on('ride-resumed', () => safe(() => planRideResumed(ctx), 'plan'));
  ev.on('ride-updated', (p) => {
    refreshRecords();
    // a restore (History: restored; Settings: reason 'restore') can bring back rides saved before 1.2 (D19)
    if (p?.restored === true || p?.reason === 'restore') cleanSavedGripHr();
    // 2.0: … and workouts an older app recalculated (D32), and a library (D33)
    if (p?.restored === true || p?.reason === 'restore') {
      repairStrength();
      ctx.library.load();
      ctx.weights.load();   // D54: read again after the restored settings, so the latest weigh-in sets the weight
      ctx.health.load();
    }
  });
  // D54 weight control: the latest weigh-in is the profile weight (calories, W/kg); an empty log changes nothing
  ev.on('weights', (p) => {
    const kg = profileWeightFromLog(p?.weights, ctx.settings?.profile?.weightKg);
    if (kg !== null) saveSettings({ profile: { weightKg: kg } });
  });
  // 4.0: the rider's own latest height is the profile height (BMI, calories); without one, the height before comes back
  ev.on('heights', (p) => {
    if (p?.loaded || p?.synced) return;   // only read, or changed on another device: its profile syncs by itself
    const own = ctx.settings.health.height;
    const next = profileHeightFromLog(p?.heights?.entries, p?.prev?.entries, ctx.settings.profile, own.kept);
    if (next) saveSettings({ ...(next.profile && { profile: next.profile }), health: { height: { ...own, kept: next.kept } } });
  });
  // 4.17.1: who only logs health is protected like a rider: asked once in this page's life, without a word on screen
  let entryAsked = false;
  for (const name of PERSIST_LOGS) {
    ev.on(name, (p) => {
      if (entryAsked || !persistOnEntry(p?.[name], p, !!globalThis.navigator?.userAgentData)) return;
      entryAsked = true;
      askPersistence('first-entry');
    });
  }
  ev.on('ride-deleted', (p) => {
    // payloads: 'id' | { id, ride } (detail, history) | { ids: [...] } (Settings › Delete demo rides)
    const ids = typeof p === 'string' ? [p] : Array.isArray(p?.ids) ? p.ids : [p?.id ?? p?.ride?.id ?? null];
    if (ctx.lastFinished && ids.includes(ctx.lastFinished.rideId)) clearLastFinished();
    refreshRecords();
  });

  document.addEventListener('visibilitychange', onVisibility);
  document.addEventListener('freeze', onFreeze);
  document.addEventListener('resume', () => {
    syncAway('resume');   // D35: unfrozen — hidden still, or back (the page's own visibility)
    syncRelease();        // D13 L2: unfrozen, still hidden: due by now?
  });
  document.addEventListener('fullscreenchange', onFullscreenChange);
  window.addEventListener('pagehide', () => {
    syncAway('pagehide');   // D35: away before the last snapshot
    writeSnapshot();
    flushLevelSave();
  });
  window.addEventListener('pageshow', () => syncAway('pageshow'));   // D35: back from the back-forward cache

  // D13 R2: on a computer, a tap, click, key or wheel is use (pedalling too, above); phones never let go while shown
  computer = isComputer(deviceEnv());
  idle.lastAt = Date.now();
  if (computer) {
    for (const type of USE_EVENTS) document.addEventListener(type, onActivity, { capture: true, passive: true });
  }
  syncRelease();   // a page opened in the background lets go after its grace too
}

/** isComputer() input from this browser: UA client hints, the user agent and the pointer media queries. */
function deviceEnv() {
  const nav = globalThis.navigator;
  const mq = (query) => globalThis.matchMedia?.(query).matches === true;
  return { uaDataMobile: nav?.userAgentData?.mobile, uaDataPlatform: nav?.userAgentData?.platform,
    userAgent: nav?.userAgent ?? '', coarsePointer: mq('(any-pointer: coarse)'),
    finePointer: mq('(any-pointer: fine)') };
}

function onBikeState(state) {
  const was = bikeWas;
  bikeWas = state;
  recorder.setBikeConnected(state === 'connected');
  const kind = bikeCueFor({ was, state, intent: connectIntent, rideActive: rideActive() });
  if (state === 'connected') rememberDevice('bike');
  if (['connected', 'error', 'disconnected'].includes(state)) connectIntent = null;
  if (kind) cues.onEvent(kind, kind === 'bike-connected' ? { fromTap: true } : {});
  syncWake();
  syncRelease();
}

function onStrapState(state) {
  const was = strapWas;
  strapWas = state;
  recorder.setHrmConnected(state === 'connected');
  if (state === 'connected') rememberDevice('hrm');
  const kind = strapCueFor(was, state);
  if (kind) cues.onEvent(kind);
  syncRelease();
}

/** Save settings.bike / settings.hrm { lastId, lastName } of a real device once it is connected. */
function rememberDevice(which) {
  const source = which === 'bike' ? hub : hrm;
  if (which === 'bike' && (hub.isSim || sim)) return;
  const info = source.info ?? {};
  if (source.state !== 'connected' || typeof info.id !== 'string' || !info.id) return;
  const saved = ctx.settings[which] ?? {};
  const name = typeof info.name === 'string' && info.name ? info.name : saved.lastName ?? null;
  if (saved.lastId === info.id && saved.lastName === name) return;
  saveSettings({ [which]: { lastId: info.id, lastName: name } });
}

function onRideState(p) {
  const state = p?.state;
  const active = state === 'riding' || state === 'paused';
  rootEl().dataset.ride = rideAttr(state);
  hub.setRetryForever(active);
  if (state === 'riding' && p.prev !== 'riding' && p.prev !== 'paused') onRideStart();
  cues.onEvent('state', p);
  applyLock();
  syncWake();
  syncUnloadGuard(activityActive());
  live?.sync();   // 3.9.0 the app's live notification
  // D13 R5: nothing stays let go of during a ride (after this event: the reconnect emits states of its own)
  if (active && (released.bike || released.hrm)) queueMicrotask(() => reconnectReleased('ride'));
  syncRelease();   // a ride cancels the release timers; its end arms them again (hidden: the grace starts now, L2)
  if (state === 'paused') requestSnapshot();
  if (active) {
    if (current && redirectFor(current, { rideActive: true })) go('#/ride');
  } else {
    maybeOfferUpdate();
  }
}

/** A new ride (auto-start or Start ride): records for live PRs, cue context, the old resume window ends. */
function onRideStart() {
  clearLastFinished();
  // 2.14.1: the laps set for this ride on Ride home are the ride's own now (frozen in it); the next ride starts
  // from Settings › Bike rides › Auto lap again
  if (ctx.settings?.ride?.lapNext) {
    Promise.resolve().then(() => ctx.saveSettings({ ride: { lapNext: null } })).catch((err) => console.error('[app] lap rule', err));
  }
  undoDiscard = null;
  carry = null;
  recorder.setRecords(ctx.records?.bests ?? null);
  const snap = safe(() => recorder.snapshot(), 'snapshot') ?? null;
  cues.configure(cueConfigFor(snap, ctx.settings, rideCache));
  lastSnapshotAt = 0;
  wakeState.refused = false;   // a new ride asks for the wake lock again (onRideState syncs it next)
}

function onLongPause(p) {
  if (!(p?.minutes >= 60)) return;   // the 10-minute "Still riding?" card is the live view's
  setTimeout(() => {
    if (!dead && recorder.state === 'paused') finishRide({ autoFinished: true });
  }, 0);
}

// ---- the live strength workout (2.0, ARCHITECTURE §10 D35, D36; PLAN §3.11) -----------------------------------------

/**
 * The engine's state: <html data-player>, auto-start suppressed (reason 'strength') while a workout runs or is
 * paused — pedalling next to the bike during a plank never starts a ride —, the wake lock, the unload guard, the D13
 * release timers, a snapshot on pause, the #/train pin; once a workout is discarded, the update toast it held back (a
 * finished one is offered it by persistStrength once it is saved; the 'idle' of a new workout loading offers nothing).
 */
function onStrengthState(p) {
  const active = strengthActive();
  if (active && !strengthWas) onStrengthBegin();
  strengthWas = active;
  rootEl().dataset.player = playerAttr(liveKind());
  recorder.suppressAutoStart('strength', active);
  syncWake();
  syncUnloadGuard(activityActive());
  live?.sync();
  syncRelease();   // a workout holds the strap and the bike like a ride; its end arms the release timers again
  if (p?.state === 'paused') requestSnapshot();
  if (active) {
    const pin = livePin();
    // 4.16.1: from a summary only a session starts a workout: its next part takes the summary's place
    if (current && pin && redirectFor(current, { pin })) go(pin, current.route === 'summary' ? { replace: true, fromSummary: true } : {});
  } else if (p?.state === 'idle' && p?.reason !== 'load') {
    maybeOfferUpdate();
  }
}

/** A workout started or came back (crash recovery, Undo, a failed save): the last ride's 5-minute Resume window ends,
 * the first snapshot is due at once, the wake lock is asked for again. */
function onStrengthBegin() {
  clearLastFinished();
  lastSnapshotAt = 0;
  wakeState.refused = false;
}

/** The cues follow the rider's units, sounds and voice (Spoken updates), at each start and on a settings change. */
function configureStrengthCues() {
  const s = ctx.settings;
  const voice = s.feedback?.voice === true;
  safe(() => strengthCues.configure({ units: s.units === 'imperial' ? 'imperial' : 'metric',
    sounds: s.feedback?.sounds !== false, voice, spoken: voice }), 'strength cues');
}

/** A bike or strap notification while hidden (D15, D35): the live activity processes its due seconds. */
function tickLive() {
  const kind = liveKind();
  if (kind === 'ride') safe(() => recorder.tick(), 'recorder.tick');
  else if (kind === 'strength') away.tick();
}

// ---- the Android app's live notification (3.9.0, ARCHITECTURE §11.5) ---------------------------------------------

/** Inside the Android app: the notification follows the live activity (a no-op in a browser). */
function startLive() {
  // 3.15: back on screen, an alert's notification has done its job (the page itself never looked hidden)
  live = createLiveService(nativeApp, { read: liveNow, act: liveAct, t, onShown: () => rideAlert.closeAlerts() });
  ctx.phone = startPhoneExtras(ctx, nativeApp);   // null in a browser
  onOutdoor(() => live?.sync());   // an outdoor activity's start, pause and end (its ticks too: cheap)
  onMachine(() => live?.sync());   // 3.13: a machine session's too
}

/** 4.12 (D76): what friends who may see it are told while an activity runs: its kind and its time, never a place. */
function trainsNow() {
  if (!ctx || dead) return null;
  if (machineLive()) return { what: machineType(), sec: machineStats()?.movingSec ?? 0 };
  if (outdoorLive()) return { what: outdoorStats()?.sport ?? 'walk', sec: outdoorStats()?.movingSec ?? 0 };
  const kind = liveKind();
  if (kind === 'ride') return sim && ctx.social.mode === 'real' ? null : { what: 'bike', sec: recorder.stats().movingSec ?? 0 };   // a ride on the demo bike is told to no real friend
  if (kind === 'strength') return { what: sharedKindOf(strength.workout), sec: strength.stats().clockSec ?? 0 };
  return kind === 'combo' ? { what: 'session', sec: 0 } : null;
}

/**
 * What is live now, in the numbers its own screen shows (js/native/live.js liveNotice); null when nothing is.
 * @returns {import('./native/live.js').LiveNow|null}
 */
function liveNow() {
  if (!ctx || dead) return null;
  const units = ctx.settings.units === 'imperial' ? 'imperial' : 'metric';
  const strap = hrm?.state === 'connected';
  const numbers = ctx.settings.display?.notify;   // 3.15 (D58): the numbers the rider wants in the notification
  if (machineLive()) {   // 3.13 (D55): the machine's time, distance, watts and heart rate
    const s = machineStats();
    return { kind: 'machine', paused: machineState() === 'paused', name: t(`mach.type.${machineType()}`),
      timeSec: s?.movingSec ?? null, hr: s?.hr ?? null, power: s?.power ?? null, distanceM: s?.distanceM ?? null,
      speedKmh: s?.speedKmh ?? null, kcal: s?.kcal ?? null, numbers, units, bluetooth: true };
  }
  if (outdoorLive()) {
    const s = outdoorStats();
    return { kind: 'outdoor', paused: outdoorState() === 'paused', name: s?.sport ? t(`out.sport.${s.sport}`) : null,
      timeSec: s?.movingSec ?? null, hr: s?.hr ?? null, distanceM: s?.distanceM ?? null, speedKmh: s?.speedKmh ?? null,
      kcal: s?.kcal ?? null, numbers, units, bluetooth: strap, gps: true };
  }
  const kind = liveKind();
  if (kind === 'ride') {
    const s = recorder.stats();
    return { kind, paused: s.state === 'paused', name: s.workout?.name ?? null, timeSec: s.movingSec,
      power: s.power, hr: s.heartRate, cadence: s.cadence, distanceM: s.distanceM, speedKmh: s.speed ?? null,
      kcal: s.kcal ?? null, numbers, units, bluetooth: strap || realBike?.state === 'connected' };
  }
  if (kind === 'strength') {
    const s = strength.stats();
    return { kind, paused: s.state === 'paused', name: workoutName(strength.workout), timeSec: s.clockSec,
      hr: s.hr?.bpm ?? null, numbers, units, bluetooth: strap };
  }
  if (kind === 'combo') {   // a session between its parts
    return { kind: 'session', paused: false, pausable: false, name: ctx.train?.run?.name ?? null, bluetooth: strap };
  }
  return null;
}

/**
 * The notification's buttons: Pause and Resume act at once; End pauses too and opens the activity's own screen, where
 * Finish is (the app comes to the front for it).
 * @param {'pause'|'resume'|'end'} action
 */
function liveAct(action) {
  if (!ctx || dead) return;
  if (machineLive()) {   // 3.13: Pause also stops a belt under belt control
    if (action === 'resume') resumeMachine();
    else pauseMachine();
  } else if (outdoorLive()) {
    if (action === 'resume') resumeOutdoor();
    else pauseOutdoor();
  } else if (liveKind() === 'ride') {
    if (action === 'resume') resumeRide();
    else if (recorder.state === 'riding') pauseRide();
  } else if (strengthActive()) {
    if (action === 'resume') safe(() => strength.resume(), 'strength.resume');
    else if (strength.state === 'running') safe(() => strength.pause('manual'), 'strength.pause');
  }
  if (action === 'end') {
    const pin = livePin();
    if (pin) go(pin);
  }
}

/** D35: tell the engine whether the page is away now (visibilitychange, freeze, resume, pagehide, pageshow). */
function syncAway(type) {
  if (!dead && away) away.page(type, document.visibilityState);
}

/** A snapshot back into the engine — crash recovery's Resume, the Undo, a failed save —, paused, with its cues. */
function restoreStrength(snap) {
  if (dead || activityActive()) return false;
  const ok = away.restore(snap, document.visibilityState);
  if (ok) configureStrengthCues();
  return ok;
}

let dropLinkToast = null;   // 4.17.1: "Connected" or "Bike reconnected", gone once the Bike page opens

function onCue(cue) {
  if (dead || !cue) return;
  safe(() => feedback.handleCue(cue), 'cue feedback');
  const text = cueToastText(cue, t, ctx.settings.units);
  // 4.17.1: with no ride on, the Bike page's card shows the bike is there: a toast on that page lay on Start ride
  const linked = (cue.kind === 'connected' || cue.kind === 'bike-back') && !activityActive();
  if (text && linked && current?.route === 'ride') dom.announce(text);
  else if (text) {
    const drop = dom.toast(text, { kind: cue.toast?.kind ?? 'cue' });
    if (linked) dropLinkToast = drop;
  }
  const sr = cueAnnouncement(cue, t);
  if (sr) dom.announce(sr);
}

/** 1.1 interval alerts (UX §7.19, D15): every sample against the settings now; demo rides alert too. */
function onAlertSample(payload) {
  if (dead) return;
  const cfg = alertConfig(ctx.settings);
  const alert = safe(() => alerts.step(payload, cfg), 'alerts.step');
  // 3.15 (D58): a notification also says the rider's notification numbers as they are ("Now 180 W · 142 bpm"); in
  // the app it also comes while Momentum is off screen, as the ride keeps the page shown (live.js away())
  const now = () => noteValues(liveNow(), ctx.settings.display?.notify, t);
  const away = live?.away?.() === true;
  if (alert) safe(() => rideAlert.deliverAlert(alert, ctx, { now, away }), 'alert delivery');
  const hr = safe(() => hrAlerts.step(payload, cfg), 'hrAlerts.step');   // 2.11.0
  if (hr) safe(() => rideAlert.deliverAlert(hr, ctx, { now, away }), 'hr alert delivery');
}

function onVisibility() {
  if (dead) return;
  syncAway('visibilitychange');   // D35: hidden → no new work step starts by itself; shown → the engine catches up first
  if (document.visibilityState === 'hidden') {
    writeSnapshot();
    flushLevelSave();
    syncRelease();                // D13 R1, L1: no ride → let go of the bike after 30 s (computer) / 3 min (phone)
    return;
  }
  checkDay();                     // 4.16.1: before the first tap of the morning
  idle.lastAt = Date.now();       // D13: back on the page, the idle count of a computer starts again
  syncRelease();
  reconnectReleased('visible');   // D13 R4: take back what the background let go of, without the chooser
  retryWake();
  if (swReg && Date.now() - lastUpdateCheck > TIMING.updateCheckMs) {
    lastUpdateCheck = Date.now();
    swReg.update().catch(() => {});
  }
}

/** 'freeze' (D8, D13 R1): flush the ride or the workout (away first, D35); with no activity, let go of the bike at
 * once (a frozen page runs no timers). */
function onFreeze() {
  syncAway('freeze');
  writeSnapshot();
  if (!dead && ctx && !activityActive() && !outdoorLive()) release('background');
}

// ---- letting go of the bike (ARCHITECTURE §10 D13, UX §7.18) -------------------------------------------------------

/**
 * Follow the page, ride and connection state (on every visibility, ride and connection change, and 'resume'). The
 * hidden spell (bg.since, hiddenSpell()) starts when the page is hidden with no ride — or when a ride ends while it
 * is hidden — and the release comes once it lasted backgroundGraceMs(): checked here and on every notification and
 * tick (checkBackground), with one timer as the fallback, armed only while something can be let go of. A computer,
 * visible, no ride, a device held or connecting: let go TIMING.idleReleaseMs after the last activity — one timeout,
 * re-armed from the last activity when it fires (activity itself only moves idle.lastAt).
 */
function syncRelease() {
  if (!ctx || dead) return;
  const hidden = document.visibilityState === 'hidden';
  const riding = activityActive() || outdoorLive();   // 2.0 (D36): a workout holds the strap; 2.13.0 an outdoor run too
  bg.since = hiddenSpell(bg.since, { hidden, active: riding, now: Date.now() });
  checkBackground();   // decides in a microtask; a release then calls here again for the timers
  const now = Date.now();
  const holding = releasePlan({ bike: realBike.state, hrm: hrm.state, active: riding }).release.length > 0;
  if (bg.since === null || !holding) {   // shown, a ride, nothing held, or a chooser / connect runs (its end calls here)
    clearTimeout(timers.background);
    timers.background = 0;
  } else if (!timers.background) {
    timers.background = setTimeout(onBackgroundTimer, Math.max(0, bg.since + backgroundGraceMs(computer) - now));
  }
  const watch = computer && !hidden && !riding
    && [realBike.state, hrm.state].some((s) => HELD_STATES.has(s) || BUSY_STATES.has(s));
  if (!watch) {
    clearTimeout(timers.idle);
    timers.idle = 0;
  } else if (!timers.idle) {
    timers.idle = setTimeout(onIdleTimer, Math.max(0, idle.lastAt + TIMING.idleReleaseMs - now));
  }
}

/**
 * Let go when the page has been hidden with no ride for its grace (D13 R1, L1, L2). Cheap: it runs on every bike and
 * strap notification, connection change and tick. It decides in a microtask (never throttled), once the 'state' or
 * 'data' event being delivered has reached every listener: a release inside that emit would hand later listeners the
 * device's 'disconnected' before the event itself.
 */
function checkBackground() {
  if (checkQueued || bg.since === null) return;
  checkQueued = true;
  queueMicrotask(() => {
    checkQueued = false;
    if (!ctx || dead || releasing || bg.since === null) return;
    if (!HELD_STATES.has(realBike.state) && !HELD_STATES.has(hrm.state)) return;
    if (document.visibilityState !== 'hidden' || activityActive() || outdoorLive()) return;
    if (backgroundDue({ since: bg.since, now: Date.now(), computer })) release('background');
  });
}

function onBackgroundTimer() {
  timers.background = 0;
  syncRelease();   // releases when due; not due yet (the wall clock moved) → armed again for what is left
}

function onIdleTimer() {
  timers.idle = 0;
  if (dead || !computer || document.visibilityState !== 'visible' || activityActive()) return;
  const left = idle.lastAt + TIMING.idleReleaseMs - Date.now();
  if (left > 0) {
    timers.idle = setTimeout(onIdleTimer, left);   // used since it was armed: count from the last activity
    return;
  }
  if (release('idle')) timers.idle = setTimeout(onIdleTimer, TIMING.idleReleaseMs);   // a chooser or a connect
}

/**
 * Let go of the real bike and the strap (releasePlan) — a disconnect whose diagnostics line names the reason; the
 * held BluetoothDevice stays, so they come back without the chooser. Silent: no toast, sound or announcement.
 * @param {'background'|'idle'} reason
 * @returns {boolean} a chooser is open or a connect runs: nothing was released, look again later
 */
function release(reason) {
  if (!ctx || dead || releasing) return false;
  const plan = releasePlan({ bike: realBike.state, hrm: hrm.state, active: activityActive() || outdoorLive() });
  releasing = true;
  try {
    for (const which of plan.release) released[which] = reason;   // before the 'state' events: the home card reads it
    for (const which of plan.release) {
      const device = which === 'bike' ? realBike : hrm;
      device.disconnect({ reason: RELEASE_LOG[reason] }).catch(() => {});
    }
  } finally {
    releasing = false;
  }
  return plan.busy.length > 0;
}

/**
 * Take back what was let go of (reconnectPlan), once each and without the chooser: reconnect() on the held device
 * (the bike through the hub), else reconnectKnown() with the saved id. Quiet (L3): nobody saw the bike go, so no
 * toast, sound, voice or announcement when it is back; the card shows the usual "Reconnecting to ‘X’…" steps. A
 * failure leaves the normal resting card (Try again); no new loop.
 * @param {'visible'|'activity'|'ride'} trigger
 */
function reconnectReleased(trigger) {
  if (!ctx || dead) return;
  const plan = reconnectPlan({ released, trigger, demo: hub.source !== realBike,
    canReconnect: { bike: realBike.canReconnect, hrm: hrm.canReconnect } });
  for (const { which, how } of plan) {
    released[which] = null;
    if (which === 'bike') {
      const id = ctx.settings.bike?.lastId ?? null;
      if (how === 'reconnect') quietly(() => hub.reconnect());
      else if (id) quietly(() => hub.reconnectKnown(id));
    } else if (how === 'reconnect') {
      hrm.reconnect().catch(() => false);   // the strap has no cue for disconnected → connected
    } else if (ctx.settings.hrm?.lastId) {
      hrm.reconnectKnown(ctx.settings.hrm.lastId).catch(() => false);
    }
  }
}

/**
 * Run a bike connect with the quiet intent (bikeCueFor: no cue when it connects). A tap meanwhile (Reconnect, Choose
 * another bike) makes the intent the rider's; whatever is left is cleared when the attempt settles.
 * @param {() => Promise<boolean>} run
 */
function quietly(run) {
  connectIntent = 'quiet';
  return Promise.resolve(run()).catch(() => false).finally(() => {
    if (connectIntent === 'quiet') connectIntent = null;
  });
}

/**
 * A tap, click, key or wheel on the page (computers; capture, passive; isUseEvent: a modifier key alone is not use):
 * the idle count starts again. After an idle release the next tap, click or key press takes the devices back — once
 * that gesture has ended (its click), so the click still reaches its button: one that connects (Reconnect, Choose
 * another bike, Demo ride) clears the flags itself, and a bike card rebuilt under the pointer would swallow it. A page
 * hidden by then (Ctrl+T, Ctrl+Tab) takes nothing back; the next use on the page does.
 * @param {Event} e
 */
function onActivity(e) {
  if (dead || !isUseEvent(e)) return;
  idle.lastAt = Date.now();
  if (e.type === 'wheel' || idle.returning || (released.bike !== 'idle' && released.hrm !== 'idle')) return;
  idle.returning = true;
  const ends = ['click', 'keyup', 'pointercancel', 'touchcancel'];
  let fallback = 0;
  const done = () => {
    if (!idle.returning) return;
    idle.returning = false;
    clearTimeout(fallback);
    for (const type of ends) document.removeEventListener(type, done, true);
    setTimeout(() => {   // after the click's own handlers
      if (!dead && document.visibilityState === 'visible') reconnectReleased('activity');
    }, 0);
  };
  for (const type of ends) document.addEventListener(type, done, true);
  fallback = setTimeout(done, TIMING.gestureEndMs);
}

/** Leaving full screen by the system gesture during a ride or a workout turns the remembered switch off (UX §7.11). */
function onFullscreenChange() {
  if (dead || document.fullscreenElement || !activityActive()) return;
  if (ctx.settings.display?.fullscreen) saveSettings({ display: { fullscreen: false } });
}

// ---- timers (D5: tick every 250 ms; cues 1 Hz; D8 snapshots every 5 s) --------------------------------------------

function startTimers() {
  clearInterval(timers.tick);
  checkDay();
  timers.tick = setInterval(onTick, TIMING.tickMs);
}

function stopTimers() {
  clearInterval(timers.tick);
  for (const key of ['demo', 'level', 'lastFinished', 'background', 'idle']) clearTimeout(timers[key]);
}

let dayNow = null;   // the local day as last seen (core/day.js dayKey)

/** 4.16.1: 'day' once when the local day is another one (midnight, the morning after): the open page draws itself anew. */
function checkDay() {
  const day = dayKey(Date.now());
  if (day === dayNow) return;
  const first = dayNow === null;
  dayNow = day;
  if (!first) ctx.events.emit('day', { day });
}

function onTick() {
  if (dead) return;
  const now = Date.now();
  checkDay();
  safe(() => recorder.tick(), 'recorder.tick');
  away.tick();   // 2.0 (D35): a workout's due seconds and its cues' 3-2-1 (nothing while no workout runs)
  if (now - lastCueTickAt >= TIMING.cueTickMs - 25) {
    lastCueTickAt = now;
    safe(() => cues.onTick(recorder.stats()), 'cues.onTick');
  }
  if (activityActive() && snapshotDue(now, lastSnapshotAt)) writeSnapshot();
  if (bg.since !== null) checkBackground();   // D13 L2: hidden with no ride; a throttled tick is one more chance
}

// ---- crash-safety snapshots (D8, CONTRACT_CHANGES §3.5) -----------------------------------------------------------

/** Snapshot soon (after the recorder event being delivered has finished). */
function requestSnapshot() {
  if (snapshotQueued) return;
  snapshotQueued = true;
  queueMicrotask(() => {
    snapshotQueued = false;
    writeSnapshot();
  });
}

/**
 * Write kv 'activeRide' = { ...recorder.snapshot(), cues: cues.state() } while a ride is active — 2.0: kv
 * 'activeStrength' = { ...strength.snapshot(), cues: strengthCues.state() } while a workout is (PLAN §3.9, §3.11) —;
 * writes are chained so they land in order (the finish pipelines wait for them before they clear the key).
 * @returns {Promise<void>}
 */
function writeSnapshot() {
  if (dead || !recorder || !activityActive()) return snapshotChain;
  if (strengthActive()) return writeStrengthSnapshot();
  if (!rideActive()) return snapshotChain;   // 2.4: a session between its parts writes kv 'activeCombo' instead
  lastSnapshotAt = Date.now();
  let data = null;
  try {
    recorder.tick();
    const snap = recorder.snapshot();
    if (snap) data = { ...snap, cues: cues.state(), ...(carryFor(snap.startedAt) ? { carry } : {}) };
  } catch (err) {
    console.error('[app] snapshot failed', err);
  }
  if (!data) return snapshotChain;
  snapshotChain = snapshotChain
    .then(() => ctx.db.kv.set('activeRide', data))
    .then(() => safe(() => noteSnapshot(null), 'snapshot note'),
      (err) => safe(() => noteSnapshot(err ?? new Error('snapshot failed')), 'snapshot note'));   // never rejects
  return snapshotChain;
}

/** 2.0: kv 'activeStrength' now (the same chain as the ride's, so the writes and the clearing keep their order). */
function writeStrengthSnapshot() {
  lastSnapshotAt = Date.now();
  const data = away.snapshot();
  if (!data) return snapshotChain;
  snapshotChain = snapshotChain
    .then(() => ctx.db.kv.set(STRENGTH_KV, data))
    .then(() => safe(() => noteSnapshot(null), 'snapshot note'),
      (err) => safe(() => noteSnapshot(err ?? new Error('snapshot failed')), 'snapshot note'));   // never rejects
  return snapshotChain;
}

/** Whose snapshot a warning is about: the ride's start, or the workout's run (one warning each). */
function snapshotOwner() {
  return strengthActive() ? `strength:${ctx?.train?.run?.id ?? ''}` : recorder?.startedAt ?? null;
}

/**
 * Record how a snapshot write went (D8 keeps retrying every 5 s either way); the first failure of a ride (2.0: of a
 * workout, in its own words) shows one warning, unless the home banner already says that storage is unavailable
 * (ctx.dbError).
 * @param {any} err null on success
 */
function noteSnapshot(err) {
  if (!err) {
    snapshotHealth.ok = true;
    snapshotHealth.error = null;
    snapshotHealth.lastOkAt = Date.now();
    return;
  }
  console.warn('[app] ride snapshot not saved', err);
  snapshotHealth.ok = false;
  snapshotHealth.error = err;
  const key = snapshotWarningKey(err, { dbError: ctx?.dbError ?? dbError });
  const owner = snapshotOwner();
  if (!key || dead || !activityActive() || snapshotHealth.warnedFor === owner) return;
  snapshotHealth.warnedFor = owner;
  dom.toast(t(strengthActive() ? `run.${key}` : key), { kind: 'warn' });
}

/** The carried name / notes / rating when they belong to the ride that started at `startedAt`. */
function carryFor(startedAt) {
  return carry && isNum(startedAt) && carry.startedAt === startedAt ? carry : null;
}

/** Carry kept in a stored snapshot (crash recovery of a resumed ride), validated. */
function carryOf(snap) {
  const c = snap?.carry;
  if (!c || typeof c !== 'object' || c.startedAt !== snap.startedAt) return null;
  const text = (v) => (typeof v === 'string' && v.trim() ? v : null);
  const rpe = carriedRpe(c.rpe);
  if (!text(c.name) && !text(c.notes) && rpe === null) return null;
  return { startedAt: c.startedAt, name: text(c.name), notes: text(c.notes), ...(rpe !== null ? { rpe } : {}) };
}

async function clearActiveRide() {
  await snapshotChain;
  if (dead) return;
  await ctx.db.kv.delete('activeRide').catch((err) => console.warn('[app] could not clear activeRide', err));
}

/** 2.0: the workout is saved or discarded — its crash-safety snapshot goes, after the writes still on their way. */
async function clearActiveStrength() {
  await snapshotChain;
  if (dead) return;
  await ctx.db.kv.delete(STRENGTH_KV).catch((err) => console.warn('[app] could not clear activeStrength', err));
}

// ---- touch lock, wake lock, unload guard (UX §7.10, §7.11) -------------------------------------------------------

function setLock(on) {
  const before = lockState.engaged;
  lockState.wanted = on === true && rideActive();
  applyLock();
  if (lockState.engaged !== before) dom.announce(t(lockState.engaged ? 'sr.locked' : 'sr.unlocked'));
}

function applyLock() {
  if (!rideActive()) lockState.wanted = false;
  const next = lockEngaged(lockState.wanted, recorder?.state);
  if (next === lockState.engaged) return;
  lockState.engaged = next;
  rootEl().dataset.lock = next ? 'on' : 'off';
  ctx.events.emit('lock', { on: next, wanted: lockState.wanted });
}

function setWake(held, refused) {
  if (ctx.wake.held === held && ctx.wake.refused === refused) return;
  ctx.wake.held = held;
  ctx.wake.refused = refused;
  ctx.events.emit('wake', { ...ctx.wake });
}

function syncWake() {
  if (!ctx || dead) return;
  const want = wantWakeLock({
    keepAwake: ctx.settings.display?.keepAwake !== false,
    activity: liveKind(),   // 2.0 (D36): a workout always holds it
    bikeConnected: hub.state === 'connected',
    route: current?.route ?? null,
  });
  if (!want) {
    releaseWake();
    return;
  }
  if (document.visibilityState !== 'visible' || wakeState.sentinel || wakeState.busy) return;
  if (wakeState.refused) {
    wakeRefusedToast();
    return;
  }
  const api = globalThis.navigator?.wakeLock;
  if (typeof api?.request !== 'function') {
    wakeState.refused = true;
    setWake(false, true);
    wakeRefusedToast();
    return;
  }
  wakeState.busy = true;
  api.request('screen').then((sentinel) => {
    wakeState.busy = false;
    if (dead || !wantWakeNow()) {
      sentinel.release().catch(() => {});
      return;
    }
    wakeState.sentinel = sentinel;
    sentinel.addEventListener('release', () => {
      if (wakeState.sentinel !== sentinel) return;
      wakeState.sentinel = null;
      setWake(false, false);
    });
    setWake(true, false);
  }).catch((err) => {
    wakeState.busy = false;
    wakeState.refused = true;
    console.warn('[app] screen wake lock refused', err);
    setWake(false, true);
    wakeRefusedToast();
  });
}

/** Ask for the wake lock again (page visible again, a new ride, the setting changed). */
function retryWake() {
  wakeState.refused = false;
  syncWake();
}

function wantWakeNow() {
  return wantWakeLock({
    keepAwake: ctx.settings.display?.keepAwake !== false, activity: liveKind(),
    bikeConnected: hub.state === 'connected', route: current?.route ?? null,
  });
}

function releaseWake() {
  const sentinel = wakeState.sentinel;
  wakeState.sentinel = null;
  if (sentinel) sentinel.release().catch(() => {});
  if (ctx?.wake.held) setWake(false, ctx.wake.refused);
}

/** UX §5.12: "Screen may turn off…" once per ride; 2.0: once per workout, in its words (PLAN §4.7). */
function wakeRefusedToast() {
  const kind = liveKind();
  if (!kind || document.visibilityState !== 'visible') return;
  const workout = kind === 'strength';
  const key = workout ? `strength:${ctx.train?.run?.id ?? ''}` : recorder.startedAt;
  if (wakeState.toastFor === key) return;
  wakeState.toastFor = key;
  dom.toast(t(workout ? 'run.wake' : 'toast.wake'), { kind: 'warn' });
}

function onBeforeUnload(e) {
  if (dead || !activityActive()) return;
  e.preventDefault();
  e.returnValue = '';
}

function syncUnloadGuard(on) {
  if (on === unloadGuard) return;
  unloadGuard = on;
  if (on) window.addEventListener('beforeunload', onBeforeUnload);
  else window.removeEventListener('beforeunload', onBeforeUnload);
}

// ---- router (CONTRACT_CHANGES §8.1, UX §3.2) ----------------------------------------------------------------------

let current = null;           // parsed route being shown
let mounted = null;           // { view, r, depth, failed? }
let pendingSwap = null;       // { r } of a swap waiting for its view-transition callback (not mounted yet)
let swapSeq = 0;
let routerOn = false;
let renderSeq = 0;
let goSeq = 0;
let leaving = null;           // 4.16.1: the step back from a ride's summary, until it has landed (go, fromSummary)
let depth = 0;                // in-app history entries below the current one
// 4.17.0: the place on each page (pagePlace() and its address) by its entry's depth, for Back and Forward
const places = new Map();
// 'entry': Back or Forward led to this page; 'same': the same page, another filter; 'below': it takes the place of a page
// opened from it (an activity that was deleted)
let returning = null;
let stopPutBack = null;
const moduleCache = new Map();    // key → import promise (resolves to the module or null)
const loadedModules = new Map();  // key → module, once loaded (synchronous openers)
const retryNext = new Set();      // keys whose next import bypasses the failed module-map entry

function startRouter() {
  const st = history.state;
  depth = isNum(st?.mDepth) ? st.mDepth : 0;
  // 4.9: a reload in the middle of the setup: a first start goes on with its history entries, else they go
  const steps = isNum(st?.[SETUP_GUARD_KEY]) ? st[SETUP_GUARD_KEY] : 0;
  history.replaceState({ mDepth: depth, ...(steps ? { [SETUP_GUARD_KEY]: steps } : {}),
    ...(st?.overRide === true ? { overRide: true } : {}) }, '', routeHash(parseRoute(location.hash)));   // 4.16.1: a ride's summary stays one
  if (steps && ctx.settings.onboarded) history.go(-steps);
  if (isNum(st?.[TOUR_GUARD_KEY])) history.go(-st[TOUR_GUARD_KEY]);   // 4.10: a reload in the middle of a walkthrough ends it
  routerOn = true;
  window.addEventListener('hashchange', onHashChange);
  tabsEl()?.addEventListener('click', onTabClick);
  syncTabs();
  render();
}

function onHashChange() {
  if (!routerOn) return;
  if (captureLink()) runPendingLink();   // 4.16: a shortcut or a widget while Momentum is open (the app sets the hash)
  if (captureHello(current ? routeHash(current) : '#/today')) useHello();   // 2.10.2, while Momentum is open
  if (captureShare(current ? routeHash(current) : '#/today')) {   // 2.3: a link tapped while Momentum is open
    shareWaiting = true;
    openPendingShare();
  }
  const st = history.state;
  if ((st === null || st === undefined) && opensHere(parseRoute(location.hash)) && !document.getElementById('overlay-root')?.childElementCount) {
    openHere(location.hash);
    return;
  }
  depth = nextDepth(st, depth);
  returning = isNum(st?.mDepth) ? 'entry' : null;
  if (st === null || st === undefined) history.replaceState({ mDepth: depth }, '');
  render();
}

/** 4.16.1: whether a route is the page shown now, asked to open something on it. */
function opensHere(r) {
  const bare = withoutOpening(r);
  return bare !== r && !pendingSwap && !livePin() && sameRoute(bare, mounted?.r);
}

/**
 * 4.16.1: a reminder or a shortcut for the page that is there already. The browser has made a history entry for it; that
 * one goes again and the page's own asks instead, else every tap would leave a Back that does nothing.
 */
function openHere(hash) {
  let ran = false;
  const ask = () => {
    if (ran) return;
    ran = true;
    window.removeEventListener('popstate', ask);
    setTimeout(() => go(hash, { replace: true }), 0);   // after the hashchange of the step back
  };
  window.addEventListener('popstate', ask);
  setTimeout(ask, TIMING.historySettleMs);
  history.back();
}

/**
 * Navigate. While someone else's history entry is on top (a closing overlay or the live-ride guard may be
 * rewinding it), wait up to 200 ms for that history.back() to land first, so it cannot undo this navigation.
 * @param {string} hash
 * @param {{ replace?: boolean, overGuard?: boolean, fromSummary?: boolean }} [opts] overGuard: mark a replaced live-ride
 *   guard entry (routerState), so the summary's Done can step back instead of stacking another #/ride; fromSummary
 *   (4.16.1, with replace): the next part of a session takes the place of the summary, and of the #/ride entry right
 *   below a ride's summary, so a session is one entry however many parts it has
 */
function go(hash, { replace = false, overGuard = false, fromSummary = false } = {}) {
  if (!routerOn) return;
  const seq = ++goSeq;
  const st = history.state;
  if (fromSummary && replace && (leaving || st?.overRide === true)) {   // a workout's start asks twice: one step back
    if (!leaving) {
      leaving = waitForHistory(st).finally(() => { leaving = null; });
      history.back();
    }
    leaving.then(() => {
      if (seq === goSeq) navigate(hash, true);
    });
    return;
  }
  if (!isForeignState(st)) {
    navigate(hash, replace, overGuard);
    return;
  }
  waitForHistory(st).then(() => {
    if (seq === goSeq) navigate(hash, replace, overGuard);
  });
}

function navigate(hash, replace, overGuard = false) {
  if (!routerOn || dead) return;
  let target = routeHash(parseRoute(hash));
  const list = replace ? places.get(depth - 1)?.hash : null;
  if (target === '#/history' && list?.startsWith('#/progress?')) target = list;   // 4.17.0: the list with its filter
  if (routeHash(parseRoute(location.hash)) !== target) {
    returning = !replace ? null : staysOnPage(parseRoute(target)) ? 'same' : 'below';
    if (replace || opensHere(parseRoute(target))) {   // 4.16.1: a sheet of the page shown is no step of its own
      history.replaceState(routerState(history.state, depth, { overGuard }), '', target);
    } else {
      depth += 1;
      history.pushState({ mDepth: depth }, '', target);
    }
  }
  render();
}

/** 4.17.0: whether a route is the page shown with another filter: it stays where it is scrolled to. */
function staysOnPage(r) {
  const shown = mounted?.r;
  return !!shown && r.route === shown.route && (r.id ?? null) === (shown.id ?? null) && withoutOpening(r) === r;
}

function waitForHistory(observed) {
  const print = (s) => {
    try {
      return `${location.href}|${JSON.stringify(s)}`;
    } catch {
      return `${location.href}|?`;
    }
  };
  const before = print(observed);
  const startedAt = Date.now();
  return new Promise((resolve) => {
    const poll = () => {
      if (print(history.state) !== before || Date.now() - startedAt >= TIMING.historySettleMs) resolve();
      else setTimeout(poll, 16);
    };
    setTimeout(poll, 0);
  });
}

/** Back button of drill-down views: the previous in-app entry, else the parent route (overlay entries pop first). */
function back() {
  if (!routerOn) return;
  if (isForeignState(history.state) || depth > 0) {
    history.back();
    return;
  }
  go(parentHash(current, { pin: livePin() }), { replace: true });
}

/** 4.16.1: the page shown, to come back to with backTo(): { hash, depth }. */
function place() {
  return { hash: routeHash(current ?? parseRoute(location.hash)), depth };
}

/**
 * 4.16.1: back to a place() of before, over every entry since. Where it is gone (a reload in the middle of a ride counts
 * from 0 again) its page takes the place of the entry the step back landed on, or of this one.
 */
function backTo(at) {
  if (!routerOn) return;
  const st = history.state;
  const steps = isForeignState(st) ? 0 : stepsBackTo(st, depth, at.depth);
  if (steps === 0) {
    go(at.hash, { replace: true });
    return;
  }
  const seq = ++goSeq;
  waitForHistory(st).then(() => { if (seq === goSeq) navigate(at.hash, true); });
  history.go(-steps);
}

async function render() {
  if (!routerOn || dead) return;
  let r = parseRoute(location.hash);
  // 2.0 (D36): the live activity's pin (#/ride, #/train); a player with nothing to play shows the Workouts tab
  let redirect = redirectFor(r, { pin: livePin() })
    ?? idleTrainRedirect(r, { active: activityActive() || ctx.train?.active === true });
  // 2.3.1 (H3): without the bike the bare #/ride (and an unknown address) opens Workouts; #/ride/<id> still opens
  if (!usesBike(ctx.settings) && liveKind() !== 'ride' && parseRoute(redirect ?? location.hash).route === 'ride') {
    redirect = defaultRoute(ctx.settings);
  }
  if (redirect) {
    history.replaceState({ mDepth: depth }, '', redirect);
    r = parseRoute(redirect);
  }
  current = r;
  recorder.suppressAutoStart('summary', r.route === 'summary');
  syncWake();
  // Compare with the route on its way in (a swap still waiting for its transition callback), not only the mounted
  // one: otherwise a quick A → B → A leaves B on screen while the hash says A.
  const shown = pendingSwap?.r ?? mounted?.r ?? null;
  if (shown && sameRoute(shown, r)) {
    renderSeq += 1;                   // and drop a render for another route still loading its module
    if (!pendingSwap) mounted.depth = depth;
    return;
  }
  closeFind?.('done');                // 4.6: the search, and what it opened, go with the page they stand on
  const seq = ++renderSeq;
  const mod = await loadView(r.view);
  if (seq !== renderSeq || dead || !routerOn) return;
  swapView(mod, r);
  if (shareWaiting) openPendingShare();   // 2.3: a link that waited for a ride or a workout to end
}

function loadView(view) {
  const path = VIEW_MODULES[view] ?? VIEW_MODULES.ride;
  return importModule(`view:${view}`, path, (m) => typeof m?.default?.mount === 'function');
}

/**
 * 4.17.1: the sheets, the search and the walkthrough are read as soon as the first page stands there, not before it (they
 * bring every exercise figure along), and at the latest with the first touch: the search has to be ready when its button
 * is let go, so that the keyboard opens with the tap.
 */
function loadOverlays() {
  setTimeout(() => { void fillPictures(); }, PICTURES_AFTER_MS);
  let ran = false;
  const run = () => {
    if (ran) return;
    ran = true;
    window.removeEventListener('pointerdown', run, true);
    for (const name of Object.keys(LAZY_MODULES)) if (name !== 'setup') loadModule(name);
  };
  window.addEventListener('pointerdown', run, true);
  // its module is there already (loadView at the start), so this is the moment after the first page is drawn
  Promise.resolve(current && loadView(current.view)).then(() => { requestAnimationFrame(() => setTimeout(run, 0)); });
  setTimeout(run, 1000);   // a page that is not drawn (a window in the background) still gets them
}

/** 4.22 (D87): the exercises' clips and pictures one by one, long after the start and not on mobile data: there offline too. */
async function fillPictures() {
  if (ctx.settings?.display?.figureLook === 'simple') return;
  const mo = await importModule('mo', './ui/mo-clip.js', (m) => typeof m?.saveMo === 'function');
  const still = ctx.settings?.display?.figures === 'still' || matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (mo?.mayFill()) await mo.saveMo(undefined, { still });
}

/** Lazy modules (sheets, live sheets, the setup); a failure resolves to null. */
function loadModule(name) {
  return importModule(name, LAZY_MODULES[name], (m) => !!m);
}

function importModule(key, path, ok) {
  if (!path) return Promise.resolve(null);
  const retry = retryNext.delete(key);
  if (!retry && moduleCache.has(key)) return moduleCache.get(key);
  const url = retry ? `${path}?retry=${Date.now()}` : path;
  const p = import(url).then((m) => (ok(m) ? m : null)).catch((err) => {
    console.warn(`[app] ${path} did not load`, err);
    return null;
  }).then((m) => {
    if (m) {
      loadedModules.set(key, m);
    } else {
      moduleCache.delete(key);
      retryNext.add(key);
    }
    return m;
  });
  moduleCache.set(key, p);
  return p;
}

function swapView(mod, r) {
  const seq = ++swapSeq;
  let ran = false;
  pendingSwap = { r };
  const swap = () => {
    if (ran) return;
    ran = true;
    if (seq !== swapSeq || dead) return;   // a newer swap replaced this one before it ran (or the window lock went)
    pendingSwap = null;
    const root = viewEl();
    stopPutBack?.();
    const left = mounted && !mounted.failed ? pagePlace(root) : null;
    if (left) places.set(mounted.depth, { ...left, hash: routeHash(mounted.r) });
    if (mounted) safe(() => mounted.view.unmount?.(), 'view unmount');
    mounted = null;
    dom.clear(root);
    setRouteAttrs(r);
    const view = mod?.default;
    // 4.16.1: before the page opens its sheet, which puts a history entry of its own on top
    const stays = withoutOpening(r);
    if (stays !== r && sameRoute(current, r)) {
      history.replaceState(history.state, '', routeHash(stays));
      current = stays;
    }
    if (view) {
      try {
        view.mount(root, ctx, { id: r.id, query: { ...r.query } });
        mounted = { view, r: stays, depth };
      } catch (err) {
        console.error(`[app] the ${r.view} view failed to mount`, err);
        safe(() => view.unmount?.(), 'view unmount');
        dom.clear(root);
      }
    }
    if (!mounted) {
      renderViewError(root, r);
      mounted = { view: { unmount() {} }, r: stays, depth, failed: true };
    }
    root.focus({ preventScroll: true });
    const before = places.get(returning === 'below' ? depth - 1 : depth);
    const at = returning === 'same' ? left : returning && before?.hash === routeHash(stays) ? before : null;
    returning = null;
    stopPutBack = at && (at.top > 0 || at.sel) ? putBack(root, at) : null;
  };
  const animate = typeof document.startViewTransition === 'function' && mounted && !mounted.failed
    && !reducedMotion() && document.visibilityState === 'visible';
  if (animate) {
    try {
      const vt = document.startViewTransition(swap);
      // A transition skipped by a newer one rejects these promises ("Transition was skipped"): expected, not an error.
      for (const p of [vt?.ready, vt?.finished, vt?.updateCallbackDone]) p?.catch?.(() => {});
      // Without rendering frames (a hidden pane, a busy page) the transition stalls, and its overlay swallows taps:
      // skip it and swap anyway (swap() runs once; a finished transition ignores skipTransition()).
      setTimeout(() => {
        safe(() => vt?.skipTransition?.(), 'skipTransition');
        swap();
      }, TIMING.transitionGuardMs);
      return;
    } catch {
      // fall through: swap at once
    }
  }
  swap();
}

function setRouteAttrs(r) {
  rootEl().dataset.route = r.route;
  if (r.route === 'ride' && dropLinkToast) {
    dropLinkToast();
    dropLinkToast = null;
  }
  const want = litTab(r.route, r.query, ctx?.settings);
  for (const a of tabsEl()?.querySelectorAll('a.tab') ?? []) {
    if (a.getAttribute('href') === want) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
}

/**
 * Tabs navigate through the router; a tap on the current tab's root scrolls its page to the top, from a sub-page or
 * a query of that tab it returns to the root (UX §3.5, D39: tabTap()).
 */
function onTabClick(e) {
  const a = e.target?.closest?.('a.tab');
  const href = a?.getAttribute('href');
  if (!href?.startsWith('#/') || e.defaultPrevented || e.button !== 0) return;
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  if (tabTap(current, href) === 'scroll') {
    const page = viewEl()?.querySelector('.page');
    page?.scrollTo({ top: 0, behavior: reducedMotion() ? 'auto' : 'smooth' });
    return;
  }
  go(href);
}

/**
 * The tab bar as tabsFor() wants it (2.0, D39): each link's label from its `tab.*` key (so the pseudo-locale and,
 * from 2.2, the languages reach it), links not wanted hidden (2.3: no Ride tab without the bike), --tabs = the cells.
 */
function syncTabs() {
  const nav = tabsEl();
  if (!nav) return;
  const wanted = tabsFor(ctx?.settings);
  let cells = 0;
  for (const a of nav.querySelectorAll('a.tab')) {
    const tab = wanted.find((x) => x.href === a.getAttribute('href'));
    a.hidden = !tab;
    if (!tab) continue;
    cells += 1;
    const label = a.querySelector('.tab__label');
    const text = t(tab.label);
    if (label && label.textContent !== text) label.textContent = text;
  }
  nav.style.setProperty('--tabs', String(cells));
  nav.classList.remove('is-waiting');   // 4.16.1: index.html's own English links are not shown before this
  if (current) setRouteAttrs(current);   // 4.15 (D79): Progress's pages light Today or Progress, by the bar
  syncFriendsCount();
}

/**
 * 4.15 (D79): on the Friends tab, how many ask (to be friends, to follow, to join a challenge), as the server last
 * said — nothing is asked for it. The words for a screen reader are in the link.
 */
function syncFriendsCount() {
  const a = tabsEl()?.querySelector('a.tab[href="#/friends"]');
  if (!a) return;
  const n = ctx?.social?.mode === 'off' ? 0 : Math.max(0, Math.floor(Number(ctx?.social?.me?.asks) || 0));
  let badge = a.querySelector('.tab__count');
  if (!n) {
    badge?.remove();
    return;
  }
  if (!badge) {
    badge = h('span', { class: 'tab__count' }, h('span', { class: 'u-num', 'aria-hidden': 'true' }), h('span', { class: 'u-sr' }));
    a.querySelector('.tab__ic')?.append(badge);
  }
  const shown = n > 99 ? '99+' : format.fmtInt(n);
  const [num, sr] = badge.children;
  if (num.textContent !== shown) num.textContent = shown;
  const said = t('soc.asks.n', { n: format.fmtInt(n) });
  if (sr.textContent !== said) sr.textContent = said;
}

function renderViewError(root, r) {
  const retry = h('button', {
    class: 'btn btn--primary btn--xl', type: 'button',
    onClick: () => {
      retryNext.add(`view:${r.view}`);
      moduleCache.delete(`view:${r.view}`);
      mounted = null;
      render();
    },
  }, t('common.tryAgain'));
  root.append(h('div', { class: 'empty', role: 'alert' },
    h('div', { class: 'empty__art' }, dom.icon('warning', 'ic--lg')),
    h('h1', { class: 'empty__title' }, t('err.generic')),
    h('div', { class: 'empty__actions' }, retry)));
}

/** A lazily loaded overlay opener; returns close() at once even while the module is still loading. */
function lazyOverlay(name, open) {
  let closed = false;
  let close = null;
  const run = (m) => {
    if (closed || !m) return;
    const res = safe(() => open(m), `${name} overlay`);
    close = typeof res === 'function' ? res : null;
  };
  const loaded = loadedModules.get(name);
  if (loaded) run(loaded);
  else loadModule(name).then(run);
  return (...args) => {
    closed = true;
    if (close) safe(() => close(...args), `${name} close`);
  };
}

// ---- 4.6 the search of the whole app (ARCHITECTURE §10 D69, UX §7.78) ---------------------------------------------

/** Pages without the search: the player, the editor with what is not saved yet, the page right after an activity. */
const NO_FIND = new Set(['train', 'edit', 'summary']);
let closeFind = null;

/** Whether the search may open: never over anything that runs, nor before the welcome pages are done. */
const canFind = () => routerOn && !dead && shareReady && !livePin() && !NO_FIND.has(current?.route);

/** 4.17.1: the search was asked for before the start was done (a tap right after the first page): { opts, hash }. */
let findWaits = null;

function openFind(opts) {
  if (!canFind()) {
    if (routerOn && !dead && !shareReady) findWaits = { opts, hash: location.hash };   // openFindNow() at the end of start()
    return () => {};
  }
  closeFind = lazyOverlay('search', (m) => m.openSearch(ctx, opts));
  return closeFind;
}

/** 4.17.1: the search tapped a moment too early opens now, when the rider is still there and nothing else is on its way. */
function openFindNow() {
  const asked = findWaits;
  findWaits = null;
  if (asked && asked.hash === location.hash && !shareWaiting && !pendingLink && !document.querySelector('#overlay-root > *')) openFind(asked.opts);
}

/** "/" and Ctrl+K open it on a computer (not from a sheet: that may hold something not saved), and whatever starts by
 * itself meanwhile — a ride as one pedals, a treadmill — has the screen: the search goes, and what was opened from it. */
function wireFind() {
  window.addEventListener('keydown', (e) => {
    if (!isFindKey(e) || !canFind() || document.querySelector('#overlay-root > *')) return;
    e.preventDefault();
    openFind();
  });
  const yieldToLive = () => { if (closeFind && livePin()) closeFind('done'); };
  recorder.on('state', yieldToLive);
  strength.on('state', yieldToLive);
  onOutdoor(yieldToLive);
  onMachine(yieldToLive);
}

// ---- connections and the demo bike (CONTRACT_CHANGES §2.2, UX §7.16) ---------------------------------------------

/**
 * Open the bike chooser. Call synchronously at the top of the tap handler (requestDevice needs the gesture).
 * Leaves the demo first (not during a ride).
 * @param {{ acceptAll?: boolean }} [opts]
 * @returns {Promise<boolean>}
 */
function connectBike({ acceptAll = false } = {}) {
  feedback.unlock();
  released.bike = null;   // D13 R4: the rider takes over (also in the functions below)
  if (sim && !rideActive()) stopDemo();
  connectIntent = 'user';
  return hub.connect({ acceptAll: acceptAll === true }).finally(() => {
    connectIntent = null;   // the 'connected' state (and its cue) comes before the promise settles
  });
}

/**
 * Reconnect the held device without the chooser ("Reconnect", "Reconnect now"; always this mid-ride). When no device
 * is held (a real-bike ride restored after a reload) it opens the chooser instead, so call it synchronously in the tap.
 */
function reconnectBike() {
  feedback.unlock();
  released.bike = null;
  connectIntent = 'user';
  const run = hub.canReconnect || hub.isSim ? hub.reconnect() : hub.connect();
  return Promise.resolve(run).finally(() => {
    connectIntent = null;
  });
}

/** User disconnect (no auto-reconnect); in demo mode this leaves the demo. */
function disconnectBike() {
  connectIntent = null;
  released.bike = null;
  if (sim) {
    if (!rideActive()) stopDemo();
    return Promise.resolve();
  }
  return hub.disconnect();
}

/**
 * "Forget this bike": the real BikeConnection (also while the demo bike is in the hub) disconnects and lets go of its
 * device, so the next connection needs the chooser. The caller clears settings.bike. Not during a real-bike ride.
 * @returns {Promise<void>}
 */
function forgetBike() {
  if (rideActive() && !sim) return Promise.resolve();
  released.bike = null;
  return realBike.forget();
}

/** Open the heart-rate strap chooser (call synchronously in the tap). @returns {Promise<boolean>} */
function connectHrm() {
  feedback.unlock();
  released.hrm = null;
  return hrm.connect();
}

/** @returns {Promise<void>} */
function disconnectHrm() {
  released.hrm = null;
  return hrm.disconnect();
}

/**
 * Use the simulated TEB6 (a real bike is disconnected first); autoPedal → the rider pedals after 2 s.
 * @param {{ autoPedal?: boolean, intent?: 'user'|'silent' }} [opts] intent 'silent': no "Connected" toast
 * @returns {boolean} false during a real ride
 */
function startDemo({ autoPedal = true, intent = 'user' } = {}) {
  if (rideActive() && !sim) return false;
  if (intent === 'user') feedback.unlock();
  released.bike = null;
  if (!sim) {
    if (!['idle', 'disconnected', 'error'].includes(realBike.state)) realBike.disconnect();
    sim = new SimulatedBike({ profile: 'teb6' });
    sim.setLevel(recorder.level);
    hub.use(sim);
    if (!ctx.settings.bike?.demo) saveSettings({ bike: { demo: true } });
  }
  const bike = sim;
  if (bike.state !== 'connected') connectIntent = intent === 'user' ? 'user' : 'quiet';
  bike.connect();
  if (autoPedal) {
    clearTimeout(timers.demo);
    timers.demo = setTimeout(() => {
      if (sim === bike) bike.setAutoPedal(true);
    }, TIMING.demoPedalMs);
  }
  return true;
}

/**
 * Leave the demo: the simulator disconnects and the real BikeConnection is back in the hub, resting.
 * @param {{ force?: boolean }} [opts] force: also during a ride (internal: restoring a real ride)
 * @returns {boolean}
 */
function stopDemo({ force = false } = {}) {
  if (!sim || (rideActive() && !force)) return false;
  released.bike = null;
  clearTimeout(timers.demo);
  const bike = sim;
  sim = null;
  bike.disconnect();
  hub.use(realBike);
  if (ctx.settings.bike?.demo) saveSettings({ bike: { demo: false } });
  return true;
}

/**
 * Launch: silent reconnects (getDevices, when available), or the demo bike (?demo=1, or remembered). Leaves alone a
 * demo already started by a restored demo ride.
 */
function connectOnLaunch() {
  if (dead) return;
  if (!usesBike(ctx.settings) && !rideActive()) {   // 2.3.1: workouts only: only the chest strap reconnects
    const strap = ctx.settings.hrm?.lastId;
    if (strap && hrm.state !== 'connected') hrm.reconnectKnown(strap).catch(() => false);
    return;
  }
  if (sim) {
    // the demo already runs (a restored demo ride)
  } else if (rideActive()) {
    reconnectKnownBike();
  } else if (flags.demo) {
    startDemo({ autoPedal: true });
  } else if (ctx.settings.bike?.demo) {
    startDemo({ autoPedal: false, intent: 'silent' });
  } else {
    reconnectKnownBike();
  }
  const strapId = ctx.settings.hrm?.lastId;
  if (strapId && hrm.state !== 'connected') hrm.reconnectKnown(strapId).catch(() => false);
}

function reconnectKnownBike() {
  const id = ctx.settings.bike?.lastId;
  if (id && !hub.isSim && hub.state !== 'connected') hub.reconnectKnown(id).catch(() => false);
}

// ---- ride actions ---------------------------------------------------------------------------------------------------

/** "Start ride" (also clears the lock-out); 2.0 (D36): never while a workout runs. @returns {boolean} */
function startRide() {
  if (strengthActive() || comboActive()) return false;
  feedback.unlock();
  flushLevelSave();   // 1.3: a workout resolves against the usual level, so a level set just now counts (UX §7.24)
  return recorder.start();
}

/** @returns {boolean} */
function pauseRide() {
  return recorder.pause('manual');
}

/** @returns {boolean} */
function resumeRide() {
  feedback.unlock();
  sim?.resumePedalling();   // demo: Resume after "Stop pedalling" pedals again, never a dead end
  return recorder.resume();
}

/** Lap button (the recorder's lap payload carries manual: true). @returns {object|null} */
function lap() {
  return recorder.lap();
}

/**
 * Knob level: recorder (from this second), the demo bike, settings.bike.level (debounced), a snapshot (D8).
 * @param {number} level
 * @returns {number} the level in use
 */
function setLevel(level) {
  const used = recorder.setLevel(level);
  if (sim) sim.setLevel(used);
  // 1.3 guided workouts (UX §7.24): the knob changes of a workout ride never move the usual level its steps are set on
  if (isNum(used) && ctx.settings.bike?.level !== used && !workoutRideActive()) {
    pendingLevel = used;
    clearTimeout(timers.level);
    timers.level = setTimeout(flushLevelSave, TIMING.levelSaveMs);
  }
  if (rideActive()) requestSnapshot();
  return used;
}

function flushLevelSave() {
  clearTimeout(timers.level);
  timers.level = 0;
  const level = pendingLevel;
  pendingLevel = null;
  if (level !== null && !dead && ctx.settings.bike?.level !== level) saveSettings({ bike: { level } });
}

/**
 * Ride goal: the next ride's (idle) or the paused ride's (recorder.setGoal), remembered in settings.goals.ride.
 * @param {object|null} goal RideGoal
 * @returns {boolean} false while riding (the recorder refuses; the choice is still remembered)
 */
function setGoal(goal) {
  const ok = recorder.setGoal(goal);
  const chosen = ok ? recorder.goal : goal;
  saveSettings({ goals: { ride: chosen ?? { ...EMPTY_GOAL } } });
  if (ok && rideActive()) {
    cues.configure({ goal: recorder.goal });
    requestSnapshot();
  }
  return ok;
}

// ---- finish, discard, resume (CONTRACT_CHANGES §9.7, UX §5.3, §7.5) ------------------------------------------------

/**
 * Finish the active ride: short-ride rule (dialog; silent with autoFinished) → recorder.finish() → achievements →
 * rides.put(ride, streams) → kv 'lastFinished' (5-minute Resume ride) → clear 'activeRide' → records → summary.
 * @param {{ autoFinished?: boolean }} [opts] autoFinished: 60 min paused
 * @returns {Promise<string|null>} the saved ride id, or null (discarded, nothing to finish, save failed)
 */
function finishRide({ autoFinished = false } = {}) {
  if (finishing) return finishing;
  if (!rideActive()) return Promise.resolve(null);
  finishing = finishFlow({ autoFinished: autoFinished === true }).catch((err) => {
    console.error('[app] finish failed', err);
    dom.toast(t('err.generic'), { kind: 'error' });
    return null;
  }).finally(() => {
    finishing = null;
  });
  return finishing;
}

async function finishFlow({ autoFinished, skipShortRule = false }) {
  recorder.tick();
  if (!skipShortRule && isShortRide(recorder.stats())) {
    if (autoFinished) {
      await discardFlow({ toastKey: 'autoFinish.short' });
      return null;
    }
    const moving = recorder.stats().movingSec;
    const choice = await confirmChoice({
      title: t('short.title', { time: { sec: isNum(moving) ? moving : 0 } }),
      okText: t('short.discard'), cancelText: t('short.save'), danger: true,
    });
    if (!rideActive()) return null;
    if (choice === 'ok') {
      await discardFlow({});
      return null;
    }
  }
  const cueState = cues.state();
  const result = recorder.finish({ autoFinished });
  if (!result) return null;
  return persistRide(result, { cueState, autoFinished, resumable: true, restoreOnError: true });
}

/**
 * Save a finished ride (shared by finishRide and the crash-recovery "Save ride").
 * @param {{ ride: object, streams: object, snapshot: object|null }} result recorder.finish()
 * @param {{ cueState?: object|null, autoFinished?: boolean, resumable?: boolean, restoreOnError?: boolean }} opts
 * @returns {Promise<string|null>}
 */
async function persistRide(result, { cueState = null, autoFinished = false, resumable = true, restoreOnError = true }) {
  const { ride, streams, snapshot } = result;
  let earlier = rideCache;
  try {
    earlier = await ctx.db.rides.list();
  } catch {
    earlier = rideCache;
  }
  // "Resume ride" took this ride back: keep the typed name, notes and effort rating (first: a rating can set the load)
  const kept = carryFor(ride.startedAt);
  applyCarry(ride, kept);
  // 2.0 (PLAN §3.10): ride PRs against rides only; the week and streak achievements count every kind
  ride.achievements = safe(() => rideAchievementsFor(ride, earlier, ctx.settings, { now: Date.now() }),
    'achievements') ?? [];
  const race = await raceRecordFor(ctx, ride, streams);   // 1.4 race your past self: the result on the record
  if (race) ride.race = race;
  safe(() => ctx.combo?.tag(ride), 'session');   // 2.4.2: a session's bike part gets its `combo` link
  try {
    if (dead) throw new Error('window lock lost');
    await ctx.db.rides.put(ride, streams);
  } catch (err) {
    return onSaveError(err, result, { cueState, autoFinished, resumable, restoreOnError });
  }
  if (kept) carry = null;
  const finishedAt = Date.now();
  if (resumable && snapshot && !ride.combo) {   // 2.4.2: a session's part has no Resume window
    const entry = { snapshot: { ...snapshot, cues: cueState }, rideId: ride.id, finishedAt };
    await ctx.db.kv.set('lastFinished', entry).catch((err) => console.warn('[app] resume window not saved', err));
    setLastFinished({ rideId: ride.id, finishedAt });
  } else {
    clearLastFinished();
  }
  await clearActiveRide();
  cues.onEvent('saved', { movingSec: ride.summary?.movingSec ?? null });
  ctx.events.emit('ride-saved', { id: ride.id, ride, kind: 'ride' });
  if (!earlier.length && !persistAsked) {   // first save ever (not again when "Resume ride" took the only ride back)
    persistAsked = true;
    askPersistence('first-save');
    dom.toast(t('persist.toast'));
  }
  go(`#/ride/${encodeURIComponent(ride.id)}?new=1`, { replace: true, overGuard: true });
  return ride.id;
}

/**
 * Save failed (quota / IndexedDB): the ride is put back (paused) until a save succeeds, and its crash-safety snapshot
 * is written again. Only when that write lands does the dialog promise "The ride is safe until then"; otherwise it
 * says the ride is not on the phone and offers Export as file first (data-1).
 */
async function onSaveError(err, result, opts) {
  console.error('[app] saving the ride failed', err);
  if (opts.restoreOnError && result.snapshot && !rideActive()) {
    cues.restore(opts.cueState);
    recorder.loadSnapshot(result.snapshot, { pauseReason: 'manual' });
    configureCues(result.snapshot);
  }
  // Crash-recovery "Save ride" (restoreOnError false): its snapshot was just read from storage and is still there.
  let protectedNow = !opts.restoreOnError;
  if (opts.restoreOnError && rideActive()) {
    snapshotHealth.warnedFor = recorder.startedAt;   // the dialog below says it; no extra toast
    await writeSnapshot();
    protectedNow = snapshotHealth.ok;
  }
  const plan = saveErrorDialog(protectedNow);
  const choice = await confirmChoice({
    title: t('saveErr.title'), body: t(plan.body), okText: t(plan.okText), cancelText: t(plan.cancelText),
    focus: plan.focus,
  });
  const exported = plan.okIs === 'export' ? choice === 'ok' : choice === 'cancel';
  const retry = plan.okIs === 'retry' ? choice === 'ok' : choice === 'cancel';
  if (exported) downloadTcx(result.ride, result.streams);
  if (!retry) return null;
  if (!opts.restoreOnError) return persistRide(result, opts);   // crash-recovery save: retry the same record
  return rideActive() ? finishFlow({ autoFinished: opts.autoFinished, skipShortRule: true }) : null;
}

/**
 * 2.0: save a finished workout (ctx.train.finish(), crash recovery's "Save workout"; PLAN §3.11): the record completed
 * with the rider's profile and the strap → its exercise PRs and the week / streak achievements → rides.put(record,
 * streams) → kv 'activeStrength' cleared → 'ride-saved' { id, ride, kind: 'strength' } → the summary
 * (#/ride/<id>?new=1), and the update toast a workout held back. The first save ever asks for persistent storage, as
 * a ride's does. The id is 's' + startedAt, so the same workout saved again (a crash after the write) stays one
 * record. A failed save puts a live workout back on the player, paused, from `snapshot`, and asks Try again / Not now.
 * @param {{ record: object, streams: object|null }} result StrengthRecorder.finish()
 * @param {{ snapshot?: object|null, autoFinished?: boolean, restoreOnError?: boolean }} [opts] snapshot: kv
 *   'activeStrength' just before finish(); restoreOnError false: crash recovery (its snapshot is still stored)
 * @returns {Promise<string|null>} the record id; RETRY: the workout is back and the controller finishes it again
 */
async function persistStrength(result, { snapshot = null, restoreOnError = true } = {}) {
  const record = result?.record;
  if (!record || typeof record !== 'object') return null;
  const streams = result.streams ?? null;
  let earlier = rideCache;
  try {
    earlier = await ctx.db.rides.list();
  } catch {
    earlier = rideCache;
  }
  completeStrengthRecord(record, streams, { profile: ctx.settings.profile ?? null, device: strapDevice() });
  record.achievements = strengthAchievementsFor(record, earlier, ctx.settings, { now: Date.now() });
  safe(() => ctx.combo?.tag(record), 'session');   // 2.4.2: a session's strength part gets its `combo` link
  try {
    if (dead) throw new Error('window lock lost');
    await ctx.db.rides.put(record, streams);
  } catch (err) {
    return onStrengthSaveError(err, result, { snapshot, restoreOnError });
  }
  await clearActiveStrength();
  ctx.events.emit('ride-saved', { id: record.id, ride: record, kind: 'strength' });
  let firstSave = false;
  if (!earlier.length && !persistAsked) {   // first save ever
    persistAsked = true;
    firstSave = true;
    askPersistence('first-save');
    dom.toast(t('run.persist.toast'));
  }
  go(`#/ride/${encodeURIComponent(record.id)}?new=1`, { replace: true, overGuard: true });
  // the update toast the workout held back, now that it is saved — never over the first save's toast (one toast at a
  // time: it would replace it), so then it waits for the next chance (a later end; Settings shows it meanwhile)
  if (!firstSave) maybeOfferUpdate();
  return record.id;
}

/**
 * A workout's save failed (quota / IndexedDB). A live one goes back on the player, paused, and its snapshot is
 * written again; only when that write lands does the dialog say "The workout is safe until then". Try again: the
 * controller finishes it again (RETRY) — or, when nothing could be put back (crash recovery, a failed restore), the
 * same record is saved again. Not now: it stays paused on the player (or, from crash recovery, in kv for the next
 * launch).
 */
async function onStrengthSaveError(err, result, { snapshot, restoreOnError }) {
  console.error('[app] saving the workout failed', err);
  if (dead) return null;   // the window lock went: the workout's last snapshot is the other window's to offer
  const back = restoreOnError && !!snapshot && !activityActive() && restoreStrength(snapshot);
  let protectedNow = !restoreOnError;   // crash recovery: the snapshot it read is still stored
  if (back) {
    snapshotHealth.warnedFor = snapshotOwner();   // the dialog below says it; no extra toast
    await writeSnapshot();
    protectedNow = snapshotHealth.ok;
  }
  const choice = await confirmChoice({
    title: t('run.saveErr.title'), body: t(protectedNow ? 'run.saveErr.body' : 'run.saveErr.bodyUnsafe'),
    okText: t('saveErr.retry'), cancelText: t('common.notNow'), focus: 'ok',
  });
  if (choice !== 'ok' || dead) return null;
  if (back) return strengthActive() ? RETRY : null;
  return persistStrength(result, { snapshot: null, restoreOnError });
}

/** The strap a workout's heart rate came from (record.device), as a ride names its bike. */
function strapDevice() {
  const name = hrm?.info?.name ?? ctx.settings.hrm?.lastName ?? null;
  return { name: typeof name === 'string' && name ? name : null, protocol: 'hrs' };
}

/**
 * Discard the active ride (⋯ › Discard ride, after the live view's confirm): home + "Ride discarded" with Undo
 * (10 s), which restores the snapshot paused (manual).
 * @returns {Promise<void>}
 */
async function discardRide() {
  await discardFlow({});
}

async function discardFlow({ toastKey = 'discard.toast' }) {
  if (!rideActive()) return;
  const cueState = cues.state();
  const snapshot = recorder.discard();
  if (!snapshot) return;
  const entry = { snapshot, cueState };
  undoDiscard = entry;
  await clearActiveRide();
  go('#/ride');
  dom.toast(t(toastKey), {
    action: {
      label: t('common.undo'),
      onClick: () => {
        if (undoDiscard !== entry || rideActive()) return;
        undoDiscard = null;
        restoreRide(entry.snapshot, entry.cueState);
      },
    },
  });
}

/**
 * Summary "Resume ride" (≤ 5 min after the save): delete the saved ride + streams, restore paused (manual), live.
 * @returns {Promise<boolean>}
 */
async function resumeLastRide() {
  if (activityActive() || dead) return false;
  let entry = null;
  try {
    entry = await ctx.db.kv.get('lastFinished', null);
  } catch {
    entry = null;
  }
  if (!entry || !validSnapshot(entry.snapshot) || resumeLeftMs(entry.finishedAt, Date.now()) <= 0) {
    clearLastFinished();
    return false;
  }
  let removed = null;
  try {
    removed = await ctx.db.rides.delete(entry.rideId);
  } catch (err) {
    console.error('[app] resume: could not delete the saved ride', err);
    dom.toast(t('err.generic'), { kind: 'error' });
    return false;
  }
  clearLastFinished();
  carry = resumeCarry(removed?.ride ?? null, format.rideName);
  if (!restoreRide(entry.snapshot, entry.snapshot.cues)) return false;
  ctx.events.emit('ride-deleted', { id: entry.rideId, resumed: true, kind: 'ride' });
  ctx.events.emit('ride-resumed', { id: entry.rideId });
  dom.toast(t('resume.toast'));
  return true;
}

/**
 * Continue a ride from a snapshot, paused (manual): the matching bike (a demo ride restarts the demo bike, a real one
 * leaves it), cue memory, cue context, snapshot, live route.
 * @returns {boolean}
 */
function restoreRide(snapshot, cueState) {
  if (!validSnapshot(snapshot) || activityActive()) return false;
  if (snapshot.source === 'sim') {
    if (!sim) startDemo({ autoPedal: false, intent: 'silent' });
  } else {
    if (sim) stopDemo({ force: true });
    if (ctx.settings.bike?.demo) saveSettings({ bike: { demo: false } });
  }
  cues.restore(cueState ?? null);
  if (!recorder.loadSnapshot(snapshot, { pauseReason: 'manual' })) return false;
  configureCues(snapshot);
  requestSnapshot();
  go('#/ride');
  return true;
}

function configureCues(snap) {
  cues.configure(cueConfigFor(snap, ctx.settings, rideCache));
}

/**
 * dom.confirm() that also tells the cancel button apart from a dismissal (Back, Esc, scrim).
 * @returns {Promise<'ok'|'cancel'|'dismiss'>}
 */
function confirmChoice(opts) {
  const answer = dom.confirm(opts);
  const dialogs = document.querySelectorAll('#overlay-root .dialog');
  const cancel = dialogs[dialogs.length - 1]?.querySelector('.dialog__actions .btn');
  let cancelled = false;
  cancel?.addEventListener('click', () => { cancelled = true; }, { capture: true, once: true });
  return answer.then((ok) => (ok ? 'ok' : cancelled ? 'cancel' : 'dismiss'));
}

function downloadTcx(ride, streams) {
  try {
    const text = exporter.toTCX(ride, streams);
    const blob = new Blob([text], { type: exporter.EXPORT_MIME.tcx });
    const url = URL.createObjectURL(blob);
    const a = h('a', { href: url, download: exporter.rideFileName(ride, 'tcx'), hidden: true });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
    dom.toast(t('export.saved'));
  } catch (err) {
    console.error('[app] TCX export failed', err);
    dom.toast(t('err.generic'), { kind: 'error' });
  }
}

// ---- crash recovery and the first start (CONTRACT_CHANGES §9 steps 4, 8; UX §5.9, §5.11, §7.81) ---------------------

/**
 * Crash recovery, before the first start (PLAN §3.11): the chain ride → strength (→ a session, 2.4). An unfinished ride
 * (kv 'activeRide') gets today's sheet; else — or once that ride is saved or discarded — an unfinished workout (kv
 * 'activeStrength') gets "Pick up where you left off?". Unusable snapshots go without a word; auto-start waits
 * (reason 'recovery') while a sheet is open.
 */
async function runCrashRecovery() {
  let stored = null;
  try {
    stored = { ride: await ctx.db.kv.get('activeRide', null), strength: await ctx.db.kv.get(STRENGTH_KV, null) };
  } catch {
    return;
  }
  if (activityActive() || dead) return;
  const chain = recoveryChain(stored);
  for (const key of chain.drop) ctx.db.kv.delete(key).catch(() => {});
  for (const kind of chain.order) {
    if (activityActive() || dead) return;   // a ride resumed: its workout snapshot waits for the next launch
    if (kind === 'ride') await recoverRide(stored.ride);
    else await recoverStrength(stored.strength);
  }
  // 2.13.0 (D43): an unfinished outdoor run comes back paused on #/outdoor (Resume or Finish there)
  if (!activityActive() && !dead && await recoverOutdoor(ctx)) go('#/outdoor', { replace: true, overGuard: true });
  // 3.13 (D55): an unfinished machine session comes back paused on #/machine (connect the machine, Resume or Finish)
  else if (!activityActive() && !dead && await recoverMachine(ctx)) go('#/machine', { replace: true, overGuard: true });
}

/** Today's sheet for an unfinished ride: Resume (paused) · Save · Discard. */
async function recoverRide(snap) {
  recorder.suppressAutoStart('recovery', true);
  try {
    const choice = await askRecovery(snap);
    if (dead) return;
    carry = carryOf(snap);
    if (choice === 'resume') {
      restoreRide(snap, snap.cues);
    } else if (choice === 'save') {
      const result = RideRecorder.restore(snap, { getSettings: () => ctx.settings }).finish();
      if (result) await persistRide(result, { resumable: false, restoreOnError: false });
      else await clearActiveRide();
    } else if (choice === 'discard') {
      await clearActiveRide();
      raceRecoveryDiscarded(ctx);   // 1.4: the race chosen for the discarded ride is used up (UX §7.28)
    }
  } catch (err) {
    console.error('[app] crash recovery failed', err);
  } finally {
    recorder.suppressAutoStart('recovery', false);
  }
}

/**
 * 2.0: "Pick up where you left off?" for an unfinished workout (PLAN §4.7): Resume workout (paused, on the player;
 * not after 6 h) · Save workout (what was done, saved now) · Discard.
 */
async function recoverStrength(snap) {
  recorder.suppressAutoStart('recovery', true);
  try {
    const choice = await ctx.train.askRecovery(snap);
    if (dead) return;
    if (choice === 'resume') {
      if (!ctx.train.restore(snap)) dom.toast(t('run.recover.failed'), { kind: 'error' });
    } else if (choice === 'save') {
      const rec = StrengthRecorder.restore(snap, { now: strengthNow });
      const result = rec ? safe(() => rec.finish(), 'workout recovery') ?? null : null;
      if (result) {
        await persistStrength(result, { restoreOnError: false });
      } else {
        await clearActiveStrength();   // unusable, or no set done: nothing to keep
        dom.toast(t(rec ? 'run.recover.nothing' : 'err.generic'), { kind: rec ? 'info' : 'error' });
      }
    } else if (choice === 'discard') {
      await clearActiveStrength();
    }
  } catch (err) {
    console.error('[app] workout recovery failed', err);
  } finally {
    recorder.suppressAutoStart('recovery', false);
  }
}

async function askRecovery(snap) {
  const mod = await loadModule('sheets');
  if (typeof mod?.openCrashRecovery === 'function') {
    try {
      return await mod.openCrashRecovery(ctx, snap);
    } catch (err) {
      console.error('[app] crash-recovery sheet failed', err);
    }
  }
  return fallbackRecovery(snap);
}

/** Minimal recovery sheet, used only when js/ui/sheets.js cannot be loaded. */
function fallbackRecovery(snap) {
  return new Promise((resolve) => {
    let close = () => {};
    const pick = (choice) => {
      close();
      resolve(choice);
    };
    const preview = snap.preview ?? {};
    const body = h('p', { class: 'sheet__lead' }, t('recover.body', {
      day: format.fmtDayLabel(snap.startedAt), clock: format.fmtClock(snap.startedAt),
      time: { sec: isNum(preview.movingSec) ? preview.movingSec : 0 },
      distance: isNum(preview.distanceM) ? { m: preview.distanceM } : null,
      kcal: isNum(preview.kcal) ? Math.round(preview.kcal) : null, units: ctx.settings.units,
    }));
    const actions = [
      h('button', { class: 'btn btn--primary btn--xl', type: 'button', onClick: () => pick('resume') },
        t('recover.resume')),
      h('button', { class: 'btn', type: 'button', onClick: () => pick('save') }, t('recover.save')),
      h('button', {
        class: 'btn btn--danger', type: 'button',
        onClick: async () => {
          const ok = await dom.confirm({ title: t('recover.discardConfirm'), okText: t('recover.discard'), danger: true });
          if (ok) pick('discard');
        },
      }, t('recover.discard')),
    ];
    close = dom.sheet(body, { title: t('recover.title'), dismissible: false, actions, cls: 'sheet--recovery' });
  });
}

/**
 * 4.9 (D72): the setup — the first start, and later "Set up my goals" (Settings, Today, the search), never over something
 * live. @param {{ first?: boolean, sent?: Promise<object>|null }} [opts] sent (4.17.1): what a waiting link holds @returns {Promise<string|null>} how it closed; null: it did not open
 */
async function openSetup({ first = false, sent = null } = {}) {
  if (dead || (!first && (liveKind() != null || outdoorLive()))) return null;
  const mod = await loadModule('setup');
  if (typeof mod?.open !== 'function') {
    if (!first) dom.toast(t('err.generic'), { kind: 'error' });
    return null;
  }
  recorder.suppressAutoStart('setup', true);
  try {
    return await mod.open(ctx, { first, sent });
  } catch (err) {
    console.error('[app] setup failed', err);
    return null;
  } finally {
    recorder.suppressAutoStart('setup', false);
  }
}

async function runFirstStart() {
  if (dead || ctx.settings.onboarded) return null;
  const share = shareWaiting ? pendingShare ?? storedShare() : null;   // 4.17.1: it only looks; openPendingShare() takes it
  return openSetup({ first: true, sent: share && import('./ui/share.js').then((m) => m.whatWaits(share)) });
}

// ---- 4.10 the walkthrough (ARCHITECTURE §10 D74, UX §7.82) --------------------------------------------------------

const FIRST_TOUR_MS = 450;       // Today is seen for a moment first
const FIRST_TOUR_TRIES = 40;     // a sheet in front of it may be read for so many half seconds
let tourOn = false;

/** @param {{ first?: boolean, page?: string }} [o] the first tour, or a page's (the [?]; with 'today' the whole app's) */
function openTour({ first = false, page = 'today' } = {}) {
  if (tourOn || !canFind()) return;
  const save = (patch) => ctx.saveSettings({ tour: patch }).catch((err) => console.warn('[app] walkthrough not kept', err));
  if (!first && ctx.settings.tour.seen === null) save({ seen: Date.now() });
  lazyOverlay('tour', (m) => {
    tourOn = true;
    recorder.suppressAutoStart('tour', true);
    return m.open(ctx, { first, page, onClose: () => {
      tourOn = false;
      recorder.suppressAutoStart('tour', false);
      if (first) save({ first: 'done', hintFrom: ctx.settings.tour.hintFrom ?? Date.now() });
    } });
  });
}

/** The walkthrough goes to another page: it takes the place of its own history entry, so Back keeps its steps. */
function showTourPage(hash) {
  if (!isNum(history.state?.[TOUR_GUARD_KEY])) {
    go(hash);
    return;
  }
  history.replaceState(history.state, '', hash);
  render();
}

/**
 * Once at launch: who comes from the setup gets the first tour, as soon as Today stands there alone; left out by a share or a
 * tap, it comes with the next start. Who had the app already only sees the [?] glow, from now on for a week.
 * @param {string|null} setup how the setup closed
 */
async function beginTour(setup) {
  const { tour } = ctx.settings;
  try {
    if (setup === 'saved' || setup === 'later') await ctx.saveSettings({ tour: { first: 'due' } });
    else if (tour.first !== 'due' && tour.hintFrom === null && ctx.settings.onboarded) await ctx.saveSettings({ tour: { hintFrom: Date.now() } });
  } catch (err) {
    console.warn('[app] walkthrough not kept', err);
  }
  if (ctx.settings.tour.first !== 'due') return;
  await new Promise((resolve) => { setTimeout(resolve, FIRST_TOUR_MS); });
  for (let i = 0; i < FIRST_TOUR_TRIES && !dead && current?.route === 'today'; i += 1) {
    if (canFind() && !shareWaiting && !shareOpening && !document.querySelector('#overlay-root > *')) {
      openTour({ first: true });
      return;
    }
    await new Promise((resolve) => { setTimeout(resolve, 500); });
  }
}

// ---- 4.14 consent for health data on the server (ARCHITECTURE §10 D78, UX §7.86) -------------------------------------

const CONSENT_WAIT_MS = 2000;   // how often a free moment is looked for
let consentAsking = false;
let consentAsked = false;

/** Nothing runs and nothing stands in front of the page: the walkthrough's and the search's rule, and no sheet open. */
const consentFree = () => canFind() && !tourOn && !shareWaiting && !shareOpening && !activityActive() && !outdoorLive()
  && ctx.train?.active !== true && !document.querySelector('#overlay-root > *');

/**
 * Who was signed in before 4.14 is asked once: a sync round found the account without a decision (js/cloud/consent.js),
 * and nothing syncs until it is answered. The consent sheet opens at the first free moment, at most once a launch;
 * closed without an answer, the next start asks again (Settings › Account can answer it too).
 */
async function askConsent() {
  if (consentAsking || consentAsked || dead || !ctx?.cloud?.consent) return;
  consentAsking = true;
  try {
    for (;;) {
      if (dead || ctx.cloud.consent.state() !== 'ask' || !ctx.cloud.auth.user()) return;
      if (consentFree()) break;
      await new Promise((resolve) => { setTimeout(resolve, CONSENT_WAIT_MS); });
    }
    consentAsked = true;
    const { openConsentSheet } = await import('./ui/account.js');
    await openConsentSheet(ctx, { native: ctx.native ?? null, ask: true });
  } catch (err) {
    console.warn('[app] consent not asked', err);
  } finally {
    consentAsking = false;
  }
}

// ---- records and the resume window (CONTRACT_CHANGES §8.2, §9 step 10) --------------------------------------------

let recordsRun = null;
let recordsAgain = false;

/** Refresh ctx.records (and the stored-ride cache) from the database; concurrent calls coalesce. */
function refreshRecords() {
  if (!ctx || dead) return Promise.resolve(ctx?.records ?? null);
  if (recordsRun) {
    recordsAgain = true;
    return recordsRun;
  }
  recordsRun = (async () => {
    do {
      recordsAgain = false;
      let rides;
      try {
        rides = await ctx.db.rides.list();
      } catch (err) {
        if (!dbError) console.warn('[app] rides not readable', err);
        break;
      }
      rideCache = rides;   // every kind (the weekly goal's base, "Last time")
      const bike = rides.filter(isRide);   // 2.0 (PLAN §3.10): the records and the live bests are rides only
      ctx.records = {
        records: metrics.records(bike, { now: Date.now() }),
        bests: metrics.liveBests(bike),
        nonDemoCount: bike.filter((r) => !metrics.isDemoRide(r)).length,
      };
      if (!rideActive()) recorder.setRecords(ctx.records.bests);
      ctx.events.emit('records', ctx.records);
    } while (recordsAgain && !dead);
    return ctx.records;
  })().finally(() => {
    recordsRun = null;
  });
  return recordsRun;
}

let gripCleanRun = null;
let gripCleanAgain = false;

/**
 * 1.2 (UX §7.22, ARCHITECTURE §10 D19): saved grip-heart-rate rides lose the console's count-up, once each (the
 * cleaned ride and its streams carry gripHrClean; every ride recorded since 1.2 carries it from the start). Runs in
 * the background at start-up and after a restore — a restore during a run gets one more run. Each ride is re-read
 * and written in one transaction (rides.rewrite), so an edit, a delete or a restore landing meanwhile is never
 * undone; one failing ride doesn't stop the others; a window that lost the one-window lock stops. Open views reload
 * on the 'ride-updated' it emits.
 * @returns {Promise<number>} rides cleaned
 */
function cleanSavedGripHr() {
  if (gripCleanRun) {
    gripCleanAgain = true;
    return gripCleanRun;
  }
  gripCleanRun = (async () => {
    let count = 0;
    do {
      gripCleanAgain = false;
      try {
        count += await metrics.cleanSavedGripRides(ctx.db, {
          stop: () => dead,
          onError: (err, id) => console.warn('[app] grip heart-rate cleanup', id, err),
        });
      } catch (err) {
        console.warn('[app] grip heart-rate cleanup', err);
        break;
      }
    } while (gripCleanAgain && !dead);
    if (count && !dead) ctx.events.emit('ride-updated', { all: true, count, reason: 'grip-hr' });
    return count;
  })().finally(() => {
    gripCleanRun = null;
  });
  return gripCleanRun;
}

let repairRun = null;
let repairAgain = false;

/**
 * 2.0 (ARCHITECTURE §10 D32, PLAN §1.8): rebuild the strength summaries an older app's "Recalculate all rides"
 * rewrote (js/data/strength-repair.js, which writes each record once and says so with its own 'ride-updated'), in
 * the background at start-up and after a restore — a restore during a run gets one more run, as the grip clean-up.
 * Like the grip clean-up, a window that lost the one-window lock stops writing (`stop`), and one record that fails is
 * logged while the others go on (`onError`).
 * @returns {Promise<number>} records repaired
 */
function repairStrength() {
  if (repairRun) {
    repairAgain = true;
    return repairRun;
  }
  repairRun = (async () => {
    let repaired = 0;
    do {
      repairAgain = false;
      try {
        const res = await repairStrengthRecords(ctx, {
          stop: () => dead,
          onError: (err, id) => console.warn('[app] strength repair', id, err),
        });
        if (isNum(res?.repaired)) repaired += res.repaired;
      } catch (err) {
        console.warn('[app] strength repair', err);
        break;
      }
    } while (repairAgain && !dead);
    return repaired;
  })().finally(() => {
    repairRun = null;
  });
  return repairRun;
}

async function loadLastFinished() {
  let entry = null;
  try {
    entry = await ctx.db.kv.get('lastFinished', null);
  } catch {
    return;
  }
  if (!entry) return;
  if (resumeLeftMs(entry.finishedAt, Date.now()) > 0 && typeof entry.rideId === 'string') {
    setLastFinished({ rideId: entry.rideId, finishedAt: entry.finishedAt });
  } else {
    ctx.db.kv.delete('lastFinished').catch(() => {});
  }
}

function setLastFinished({ rideId, finishedAt }) {
  clearTimeout(timers.lastFinished);
  ctx.lastFinished = { rideId, finishedAt };
  timers.lastFinished = setTimeout(() => {
    if (ctx.lastFinished?.rideId === rideId) clearLastFinished();
  }, resumeLeftMs(finishedAt, Date.now()) + 50);
}

function clearLastFinished() {
  clearTimeout(timers.lastFinished);
  const had = ctx.lastFinished !== null;
  ctx.lastFinished = null;
  if (had && !dead) ctx.db.kv.delete('lastFinished').catch(() => {});
}

// ---- service worker and install (UX §5.10) -------------------------------------------------------------------------

function registerServiceWorker() {
  const container = globalThis.navigator?.serviceWorker;
  if (!container) return;
  if (flags.dev && !flags.sw) {
    // localhost: a cache-first worker would serve stale modules to every tab of the dev server
    container.getRegistrations?.().then((regs) => regs.forEach((reg) => reg.unregister())).catch(() => {});
    return;
  }
  container.addEventListener('controllerchange', () => {
    if (updateAsked && !reloading && !activityActive()) {
      reloading = true;
      location.reload();
    }
  });
  whenFormsClose(() => {
    if (update.available && !updateOffered) setTimeout(maybeOfferUpdate, TIMING.updateAfterFormMs);
  });
  container.register('./sw.js').then((reg) => {
    swReg = reg;
    lastUpdateCheck = Date.now();
    if (reg.waiting && container.controller) onUpdateWaiting();
    reg.addEventListener('updatefound', () => {
      const worker = reg.installing;
      worker?.addEventListener('statechange', () => {
        if (worker.state === 'installed' && container.controller) onUpdateWaiting();
      });
    });
  }).catch((err) => console.warn('[app] service worker not registered', err));
}

function onUpdateWaiting() {
  if (update.available) return;
  update.available = true;
  waitingVersion().then((v) => {   // 2.3.5: "Update now (2.3.x)"
    if (!v || update.version === v) return;
    update.version = v;
    ctx?.events.emit('sw-update', { available: true, apply: update.apply, version: v });
  });
  ctx.events.emit('sw-update', { available: true, apply: update.apply });
  maybeOfferUpdate();
}

/** "A new version of Momentum is ready." — never during a ride or a workout (offered once it is saved or gone). */
function maybeOfferUpdate() {
  if (outdoorLive()) return;   // 2.13.0 (D43): never during an outdoor run either
  if (!update.available || updateOffered || activityActive() || dead || formsUnsaved()) return;
  updateOffered = true;
  dom.toast(t('update.toast'), { action: { label: t('update.reload'), onClick: () => applyUpdate() } });
}

/** 2.3.5: the waiting version, from the shell caches (sw.js names its cache momentum-shell-<VERSION>), or null. */
async function waitingVersion() {
  try {
    return newerVersion(await caches.keys(), APP_VERSION);
  } catch {
    return null;
  }
}

/**
 * 2.3.5: Check for updates. Asks the browser for a newer sw.js now and waits for a new version to install.
 * @returns {Promise<'ready'|'latest'|'offline'|'error'>} ready: a newer version waits (the button becomes Update now)
 */
async function checkForUpdate() {
  if (update.available) return 'ready';
  const offline = () => globalThis.navigator?.onLine === false;
  if (offline()) return 'offline';
  const container = globalThis.navigator?.serviceWorker;
  const reg = swReg ?? await container?.getRegistration?.().catch(() => null);
  if (!reg || typeof reg.update !== 'function') return 'error';
  try {
    lastUpdateCheck = Date.now();
    await reg.update();
  } catch (err) {
    console.warn('[app] update check failed', err);
    return offline() ? 'offline' : 'error';
  }
  const worker = reg.installing;
  if (worker) {
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, 60_000);   // a slow install: the check says it couldn't finish
      const done = () => {
        if (worker.state === 'installing') return;
        clearTimeout(timer);
        worker.removeEventListener('statechange', done);
        resolve();
      };
      worker.addEventListener('statechange', done);
      done();
    });
  }
  if (reg.waiting && container?.controller) {
    onUpdateWaiting();
    update.version ??= await waitingVersion();
    return 'ready';
  }
  // 4.3.2: a newer version that did not arrive whole is refused (redundant); this one is not the latest then
  return reg.installing || worker?.state === 'redundant' ? 'error' : 'latest';
}

/** Activate the waiting worker; the page reloads once it takes control. Never mid-activity. @returns {boolean} */
function applyUpdate() {
  if (strengthActive() && !dead) {   // 2.0: a Reload tapped mid-workout waits; the toast comes again at its end
    updateOffered = false;
    dom.toast(t('run.update.later'));
  }
  if (activityActive() || dead) return false;
  if (outdoorLive()) return false;   // 2.13.0 (D43): an outdoor run is never reloaded
  if (formsUnsaved()) {   // 4.17.0: offered again once the form is closed
    updateOffered = false;
    return false;
  }
  const waiting = swReg?.waiting;
  updateAsked = true;
  if (waiting) waiting.postMessage({ type: 'SKIP_WAITING' });
  else if (update.available && !reloading) {
    reloading = true;
    location.reload();
  }
  return true;
}

function captureInstall() {
  install.installed = globalThis.matchMedia?.('(display-mode: standalone)').matches === true
    || globalThis.navigator?.standalone === true;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstall = e;
    install.canPrompt = true;
    ctx?.events.emit('install-available', { canPrompt: true });
  });
  window.addEventListener('appinstalled', () => {
    deferredInstall = null;
    install.canPrompt = false;
    install.installed = true;
    if (!ctx) return;
    askPersistence('installed');   // BRIEF §3.10: an installed app is granted storage protection (silently in Chrome)
    ctx.events.emit('installed', { installed: true });
    dom.toast(t('install.done'));
  });
}

/**
 * Ask the browser to protect the ride database from eviction (pwa-3). Chrome decides silently from its own heuristics
 * (installed, bookmarked, engagement), so it is asked again once the app is installed — the first-save request
 * usually comes from a browser tab and is declined.
 * @param {'first-save'|'first-entry'|'installed'|'launch'} why
 * @returns {Promise<boolean>} protected
 */
function askPersistence(why) {
  if (!ctx || dead || dbError) return Promise.resolve(false);
  return Promise.resolve()
    .then(() => ctx.db.requestPersistence())
    .then((ok) => {
      if (!ok) console.info(`[app] storage not protected yet (${why})`);
      return ok === true;
    })
    .catch(() => false);
}

/** @returns {Promise<'accepted'|'dismissed'>} */
async function promptInstall() {
  const e = deferredInstall;
  if (!e) return 'dismissed';
  deferredInstall = null;
  install.canPrompt = false;
  try {
    await e.prompt();
    const choice = await e.userChoice;
    return choice?.outcome === 'accepted' ? 'accepted' : 'dismissed';
  } catch {
    return 'dismissed';
  }
}

// ---- one live window (UX §3.1) ----------------------------------------------------------------------------------------

/** Another window took the lock: flush the ride, let go of Bluetooth, stop everything, show "Use here". */
async function onLockLost(err) {
  if (dead) return;
  console.warn('[app] Momentum moved to another window', err);
  ctx?.cloud?.sync?.stop();   // 3.10: only the window holding the lock syncs (its notes and its library are the live ones)
  shareChannel?.close();   // 2.3.3: links go to the new holder
  shareChannel = null;
  const flushed = writeSnapshot();
  flushLevelSave();
  dead = true;
  stopTimers();
  syncUnloadGuard(false);
  live?.dispose();   // 3.9.0: the other window's page owns the live notification now
  live = null;
  releaseWake();
  await flushed.catch(() => {});
  safe(() => feedback.hush(), 'hush');
  safe(() => stopFloating('lock'), 'floating');   // 1.5 (UX §7.33): the ride moved, its floating window goes too
  for (const device of [sim, realBike, hrm]) device?.disconnect().catch(() => {});
  safe(() => dom.closeAll('lock'), 'closeAll');
  routerOn = false;
  swapSeq += 1;                       // a swap still waiting for its transition callback must not mount
  pendingSwap = null;
  if (mounted) safe(() => mounted.view.unmount?.(), 'view unmount');
  mounted = null;
  // overlays outside dom.js's stack (the setup) and toasts go too, so "Use here" is reachable
  for (const id of ['overlay-root', 'toast-root']) dom.clear(document.getElementById(id));
  for (const el of [viewEl(), tabsEl()]) if (el) el.inert = false;
  renderWindowState(true);
}

/** 2.3.3: this window passed a link to the window holding the lock (no "Use here": it could take a ride's lock). */
function renderShareSent() {
  const root = viewEl();
  if (!root) return;
  dom.clear(root);
  Object.assign(rootEl().dataset, { route: 'ride', ride: 'idle', lock: 'off', player: 'idle' });
  const tabs = tabsEl();
  if (tabs) tabs.hidden = true;
  root.append(h('div', { class: 'empty', role: 'status', dataset: { fk: 'share-sent' } },
    h('div', { class: 'empty__art' }, dom.icon('check', 'ic--lg')),
    h('h1', { class: 'empty__title' }, t('handoff.sent')),
    h('p', { class: 'empty__body' }, t('handoff.body'))));
}

function renderWindowState(lost) {
  const root = viewEl();
  if (!root) return;
  dom.clear(root);
  Object.assign(rootEl().dataset, { route: 'ride', ride: 'idle', lock: 'off', player: 'idle' });
  const tabs = tabsEl();
  if (tabs) tabs.hidden = true;
  const use = h('button', {
    class: 'btn btn--primary btn--xl', type: 'button',
    onClick: () => useHere(lost, use),
  }, t('window.use'));
  root.append(h('div', { class: 'empty' },
    h('div', { class: 'empty__art' }, dom.icon('external', 'ic--lg')),
    h('h1', { class: 'empty__title' }, t('window.title')),
    h('p', { class: 'empty__body' }, t('window.body')),
    h('div', { class: 'empty__actions' }, use)));
}

async function useHere(lost, button) {
  button.disabled = true;
  if (lost) {
    try {
      sessionStorage.setItem(STEAL_KEY, '1');
    } catch {
      // without sessionStorage the reloaded page shows "Use here" once more
    }
    location.reload();
    return;
  }
  const res = await acquireLock({ steal: true });
  if (res === 'busy') {
    button.disabled = false;
    return;
  }
  lockBusy = false;
  if (res === 'granted') hearShares();   // 2.3.3
  const tabs = tabsEl();
  if (tabs) tabs.hidden = false;
  dom.clear(viewEl());
  await delay(TIMING.stealSettleMs);
  await start();
}

function renderFatal() {
  const root = viewEl();
  if (!root) return;
  dom.clear(root);
  root.append(h('div', { class: 'empty', role: 'alert' },
    h('div', { class: 'empty__art' }, dom.icon('warning', 'ic--lg')),
    h('h1', { class: 'empty__title' }, t('err.generic')),
    h('div', { class: 'empty__actions' }, h('button', {
      class: 'btn btn--primary btn--xl', type: 'button', onClick: () => location.reload(),
    }, t('common.tryAgain')))));
}

function h(...args) {
  return dom.h(...args);
}

// ---- auto boot (browsers only; Node imports this module for the pure helpers) --------------------------------------

if (IS_BROWSER) {
  window.__momentumBooted = true;   // index.html's boot watchdog: every module of the app loaded and ran
  boot().catch((err) => {
    console.error('[app] boot failed', err);
    renderFatal();
  });
}

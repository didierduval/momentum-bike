# Bike app — architecture & module contracts

A plain HTML/CSS/JavaScript Progressive Web App that connects to a BLE exercise bike with
Web Bluetooth (Chrome on Android), shows live stats, records rides and keeps everything in
IndexedDB on the phone. **No frameworks, no build step, no dependencies, no backend.** (4.4: one exception, the body
tracker of Film it, in a folder of its own: `vendor/`, §10 D67.)

This file is the contract every module is written against. If a module needs something that is
not here, add it to the module *and* note it in its header comment — never silently change a
shape that another module consumes.

**Contract v2 — read order and precedence (highest first):**
1. **§10 Lead decisions** at the end of this file (binding overrides).
2. [`CONTRACT_CHANGES.md`](CONTRACT_CHANGES.md) — v2 additions/changes required by the UX (binding).
3. [`UX_SPEC.md`](UX_SPEC.md) — screens, components, copy, interaction rules.
4. §1–9 of this file.
5. [`research/BRIEF.md`](research/BRIEF.md) — protocol, platform and metrics research (reference, with test vectors).

---

## 1. Ground rules

- ES2022 modules, loaded natively (`<script type="module" src="js/app.js">`). Relative import
  paths **with** the `.js` extension. No bare imports, no CDN code. Code that others wrote lives in `vendor/` only, with its
  licence, its version and what was changed in it, and only the one module that needs it knows it is there (§10 D67).
- All URLs relative (`./`), so the app works under a sub-path (e.g. GitHub Pages
  `https://<user>.github.io/<repo>/`).
- **Pure modules** (`js/core/*`, `js/ble/protocols/*`, `js/ble/uuids.js`, `js/ble/sim.js`,
  `js/ride/*`, `js/data/export.js`; 2.0: the folders `js/i18n/*`, `js/train/*`, `js/figure/*`; 4.4: `js/film/*` but for
  camera.js, stills.js and tracker.js, D67) must not touch
  `window`, `document`, `navigator`, `indexedDB`, `localStorage` at import time or inside their logic (inject
  clocks/timers when needed). They are unit-tested in Node 24 with `node --test tests/`. `js/core` never imports
  `js/ride`, `js/train`, `js/figure` or `js/film` (§10 D32).
- Browser-only modules: `js/ble/bike.js`, `js/ble/hrm.js`, `js/ble/hub.js`, `js/data/db.js`,
  `js/ui/**`, `js/app.js`, `sw.js`.
- Style: 2-space indent, semicolons, single quotes, JSDoc on exported functions/classes,
  small functions, no clever metaprogramming. Every file starts with a 2–6 line header comment
  saying what it does.
- Robustness first: no uncaught promise rejections, every BLE call guarded with a timeout, no
  `NaN`/`undefined` ever displayed or stored (use `null` for "no value", UI shows `--`).

## 2. Canonical units (internal)

| Quantity | Unit | Notes |
|---|---|---|
| time | seconds (`number`) | timestamps are epoch **ms** (`Date.now()`) |
| power | W | |
| cadence | rpm | |
| speed | km/h | |
| distance | m | |
| heart rate | bpm | |
| energy | kcal, kJ | kJ = mechanical work, kcal = metabolic estimate |
| resistance | level as reported by the bike (may be fractional) | |
| grade | % | |
| weight / height | kg / cm | |

Missing value = `null`. Imperial conversion happens **only** in `js/core/format.js`.

## 3. Folder layout

```
index.html              app shell (tab bar, view outlet, overlay roots); loads css/app.css + js/app.js
manifest.webmanifest    PWA manifest (relative start_url/scope)
sw.js                   service worker: versioned cache-first app shell + update flow
assets/mo/              4.22: the clips and pictures of the person (§10 D87), made by tools/mo/pack.py; in no precache
assets/icons/           icon-192.png, icon-512.png, icon-maskable-512.png, icon.svg
css/app.css             design tokens + components + view styles (sectioned)
css/tablet.css          4.13: tablets, from 768 × 521 px: the rail, pages in the width, sheets as dialogs; linked last (§10 D77)
js/app.js               bootstrap & wiring (context, router, timers, wake lock, SW, recovery)
js/native/              3.8.0: inside the Android app only, Web Bluetooth and the platform APIs over the app's bridge (§11)
android/                3.8.0: the Android app (Kotlin): a WebView on the site plus the native half of the bridge (§11)
js/cloud/               3.10: accounts and cloud sync, plain fetch to Supabase: config, auth, sync, Google's button (§12)
supabase/schema.sql     3.10: the cloud's one table, its row-level security, the newest-write trigger, account deletion (§12)
js/ui/account.js        3.10: Settings › Account's sign-in sheet and the texts of its rows (§12, UX §7.67)
js/core/calendar.js     ride reminders: next start, Google Calendar link, .ics file (pure, §10 D17)
js/core/challenge.js    monthly challenge: each month's bronze / silver / gold from the history, every activity's minutes (pure, §10 D25)
js/core/emitter.js      tiny event emitter
js/core/format.js       number/time/unit formatting (pure)
js/core/weight.js       weight control: the log's record, BMI, the trend and pace, the goal, energy, the waist (pure, §10 D54)
js/core/settings.js     default settings, deep-merge, validation (pure)
js/core/day.js          4.0: local calendar days — keys, sums per day, streaks, clock changes (pure, §10 D59)
js/core/log-entry.js, health-logs.js, health-settings.js, health-age.js  4.0: what every log entry has, the list of logs,
                        settings.health, under 18 (pure, §10 D59, D60)
js/core/{water,food,fasting,supplements,height}*.js  4.0: each tracker's rules and settings (pure, docs/health/)
js/core/food-{goal,list,search,off}.js  4.0: the day's calorie goal; the foods in the app (made by tools/make-food-list.mjs);
                        the search; what Open Food Facts answers (pure, docs/health/food.md)
js/core/food-back.js, js/core/food-log-goal.js  4.21.0: the Food card's last row, the average beside the weight's pace; the
                        number the food log and the weigh-ins suggest for the calorie goal (pure, §10 D86); 4.23.0: `logStatus()`,
                        what the goal sheet says of the log from the first day, `logAsked()`, whom the log can answer (§10 D88)
js/core/growth-tables.js  4.0: the CDC growth curves, 2 to 20 years (data, docs/health/height.md)
js/core/measures.js, body-fat.js  4.7: body measurements, the waists of two logs read as one; body fat worked out from the
                        waist, the weight, the height and the age (pure, §10 D70, docs/health/measures.md)
js/ui/measures-sheets.js, tape-figure.js  4.7: the sheet that takes the measurements, with the figure rig's person who shows
                        where the tape goes; body fat in words for every page (§10 D70)
js/core/setup.js, setup-week.js, setup-settings.js  4.9: the setup's rules — answers, person, plan, what saving writes; the
                        training week; what is kept (pure, §10 D72, docs/health/setup.md)
js/ui/views/setup.js, js/ui/setup-*.js  4.9: its frame, the questions, "Your plan", saving, the AI's week, shared parts and words
                        (css/setup.css, UX §7.81, §10 D72)
js/core/ai-week.js      4.9: a training week from an AI: the question's schema, the answer's check (pure, §10 D72)
js/core/labs.js, js/ui/labs-sheets.js  4.9: blood results: the log's record; their sheet and their place on the Vitamins page
                        (§10 D72)
js/core/tracker-calendar.js, js/ui/tracker-reminders.js  4.0: a tracker's reminders as calendar events, one sheet for all;
                        4.1: in the Android app the switch for its own comes first
js/ui/phone-reminders.js  4.1: the trackers' reminders the Android app posts itself: what each says and when (§10 D64);
                        4.2: the weigh-in's and the height's too (D65)
js/core/feature-map.js  4.0: every place of the app, by group, with its address (pure, §10 D61)
js/data/log-store.js    4.0: one health log's store and its cloud sync source (§10 D59)
js/data/health-stores.js  4.0: ctx.health, all of them
js/ai/                  4.0: the AI door (ctx.ai): Claude or Gemini with the rider's own key (§10 D62)
js/core/ai-*.js         4.0: what the AI gets and gives — the summary, schemas and limits, models and cost, workouts, the
                        chat (pure, §10 D62)
js/ui/food-*.js, js/ui/ai-*.js  4.0: the sheets of the food tracker and of the coach
js/ui/views/today.js    4.0: the Today page; js/ui/tile.js and js/ui/tiles/ its tiles (§10 D61)
js/ui/tracker-view.js, tracker-parts.js, page-head.js, sub-tabs.js  4.0: a tracker's page and its parts (§10 D61)
js/ui/machine-tabs.js   4.0.1: Machines, one category — the row Bike · Treadmill · Rower · Cross-trainer, the machine shown
                        last (§10 D63)
js/core/health-week.js, js/ui/health-week.js  4.0: Progress › Health, the trackers' week at a glance (§10 D61)
docs/health/            4.0: the trackers' contract (README.md) and a page each: what it does, decisions, sources
js/core/screen-config.js 3.15: the ride screen's pages, floating and notification numbers, the widget — choices and
                        their checks (pure, §10 D58)
js/core/activity.js     2.0: kinds of activity record and the counting policy (pure, §10 D32)
js/i18n/en.js           2.0: the English dictionary, re-exported by js/ui/strings.js (data, §10 D40)
js/train/               2.0: the strength engine, its cues, the run cursor, summaries and records (pure, §10 D35, D38)
js/train/strength-week.js  2.1: strength days — the week's count, when the goal shows, the goal reached (pure, §10 D38)
js/figure/              2.0: the figure rig and one pose file per figure helper (pure, §10 D37); 4.4: move.js, a filmed
                        movement as a figure, and which figure an exercise has (D67)
js/figure/mo.js         4.22: which exercises the person shows, and where the files are (pure, §10 D87); js/ui/mo-clip.js loads them
                        and keeps a clip on the figure's clock
js/film/                4.4: Film it — from a video to the movement of an exercise (pure but for the video, the model and
                        the pictures for the AI, §10 D67)
js/core/moves.js        4.4: a filmed movement as data: its format, its check, the copies in workouts (pure, §10 D67)
js/ui/film-sheet.js, film-ai.js  4.4: the sheet that films and the one that asks the rider's AI (§10 D67)
dev/film-mock.js        4.4: made-up films of the catalogue's figures, for the tests and localhost (§10 D67)
js/core/search.js, search-words.js  4.6: the rules of every search of the app, and the words people use for its things in
                        three languages (pure, §10 D69)
js/ui/search.js, search-index.js  4.6: the sheet of the search (css/search.css), and everything it can find (§10 D69)
config/plans.json       4.11: the plans: levels, prices, features, trial, promotions, partners (§10 D75)
js/core/levels.js       4.11: its rules, pure: checkPlans(), allows(), offerFor(), standing(); the training plans are js/core/plans.js
js/shop/                4.11: the shop's interface and the mock-up behind it (§13)
js/ui/levels.js, level-*.js, views/plan.js  4.11: ctx.levels, the test, the gate, the sheet, the page #/plan (css/levels.css)
admin/                  4.11: the page that sets up the plans; not part of the app's shell
js/ui/settings-map.js   4.6: Settings as data — its pages, their rows, each one's name and when it shows (§10 D39, D69)
js/ui/find-field.js, find-key.js  4.6: the one search field; the keys that open the search (§10 D69)
js/ui/exercise-words.js, add-to-workout.js  4.6: what an exercise is found by; "Add to a workout…", for the catalogue and
                        the search (§10 D69)
vendor/mediapipe-pose/  4.4: the body tracker of Film it, by Google (Apache-2.0), 25 MB, loaded with the first video by
                        js/film/tracker.js; tools/make-tracker.mjs makes it from the originals (§10 D67)
js/ble/uuids.js         service/characteristic UUID constants, OPTIONAL_SERVICES
js/ble/gatt-queue.js    serialized GATT operation queue with timeouts
js/ble/protocols/ftms.js  FTMS parsers + command encoders (pure)
js/ble/protocols/cps.js   Cycling Power parsers + crank cadence calculator (pure)
js/ble/protocols/csc.js   Cycling Speed & Cadence parsers + calculators (pure)
js/ble/protocols/hrs.js   Heart Rate parser (pure)
js/ble/protocols/fitshow.js  FitShow proprietary protocol (pure) — only if research says it's needed
js/ble/bike.js          BikeConnection (Web Bluetooth, protocol detection, control, reconnect)
js/ble/hrm.js           HeartRateMonitor (Web Bluetooth)
js/ble/sim.js           SimulatedBike — same interface as BikeConnection (demo + tests)
js/ble/hub.js           BikeHub — facade forwarding events/methods of the active source
js/ble/machine.js       3.13: MachineConnection — a treadmill, rower or cross-trainer over FTMS, a footpod over RSC (§10 D55)
js/ble/ftms-control.js  3.13: a machine's FTMS control point — Request Control once, one command at a time, Stop first (§10 D55)
js/ble/sim-machines.js  3.13: the demo machines — a fake Web Bluetooth that speaks real FTMS bytes (pure, §10 D55)
js/ble/protocols/rsc.js   3.13: Running Speed and Cadence parser (pure)
js/machine/machine-recorder.js  3.13: a machine session's recorder — seconds, counters, splits, kcal, the record (pure, §10 D55)
js/ui/machine-run.js    3.13: the live machine session, belt control, wake lock, snapshot; views/machine.js,
                        views/machine-detail.js and machine-format.js draw it (§10 D55)
js/ride/recorder.js     RideRecorder state machine, 1 Hz sampling, auto start/pause, laps
js/core/workouts.js     the workout model: steps, library, resolve, stepAt (pure, §10 D20)
js/ride/workout-run.js  guided workouts' live engine: the run of a ride's workout, its lap plan (pure, §10 D20)
js/ride/workout-cues.js guided workouts' step, countdown and done cues (pure, §10 D20)
js/core/workout-draft.js  your own workouts: the editor's model — drafts, step edits, checks, the list (pure, §10 D21)
js/core/strength-draft.js  2.1: the strength editor's model — drafts, edits, Undo, totals, Save's checks (pure, §10 D34)
js/core/plans.js        training plans: the plans, their calendar, today's ride, rides that count (pure, §10 D22)
js/ride/grip-hr.js      grip heart rate: the console's count-up at each contact is not a reading (pure, §10 D19)
js/ride/compare.js      against your last ride like this: the similar ride and the differences (pure, 4.17.0)
js/ride/ghost.js        race your past self: tracks over moving time, gaps, ghost choice, result, copy (pure, §10 D24)
js/ride/metrics.js      all stats math (pure)
js/ride/coach.js        the coach pick: today's ride from the recent rides and the weekly goal (pure, §10 D23)
js/ride/badges.js       badges from the ride history: which ride earned each, the next one (pure, 1.4, §10 D26)
js/ride/year-review.js  1.4 year in review: a calendar year's totals, months, best month, longest ride and streak (pure, §10 D27)
js/ride/scenic.js       scenic video rides: YouTube link, recent videos, playback rate, play / pause (pure, §10 D30)
js/data/db.js           IndexedDB persistence
js/data/export.js       TCX / CSV / JSON backup builders (pure)
js/data/weight-store.js the weight log's store, kv 'weights' (ctx.weights, §10 D54)
js/ui/dom.js            h() element builder, toast, confirm dialog, bottom sheet, hold-button
js/ui/charts.js         canvas charts (time series, bars, power curve, sparkline, ring)
js/ui/feedback.js       beeps (Web Audio), vibration (3.15: a cue's buzz the app's own, a tap's the page's), speech
js/ui/floating.js       1.5 floating numbers: what the floating window shows and how it is drawn (pure, §10 D29)
js/ui/floating-pip.js   1.5 floating numbers: the picture-in-picture window and the ride menu's row (§10 D29)
js/ui/screen-sheets.js  3.15: the order lists and sheets of the ride screen's pages, floating numbers, notification
                        numbers and the widget (§10 D58)
js/ui/reminders.js      Settings › Goals › Ride reminders: row value + sheet (§10 D17)
js/ui/workout-panel.js  the live ride's workout panel (§10 D20)
js/ui/workout-picker.js Today's ride workout chip, the Workouts sheet, the summary's workout card (§10 D20)
js/ui/auto-start.js     3.14: what pedalling starts — the question, its choices (a session's bike part, today's plan, a
                        ride), Not now (§10 D56)
js/ui/session-join.js   3.14: Add to a session / Take out of the session — the sheet, the write, Undo (§10 D57)
js/ui/workout-audio.js  workout tones, the pedalling beat (Web Audio look-ahead), workout cue delivery (§10 D20)
js/ui/workout-editor.js My bike workouts (Workouts › My workouts; 1.3–2.0 Settings › Goals): the list, library and
                        editor sheets (§10 D21)
js/ui/training-plan.js  training plans: the plan sheet and the value of Workouts › Plans (1.3–2.0 Settings › Goals);
                        Ride home's "Today's plan" card (§10 D22)
js/ui/coach-card.js     Ride home's coach pick card: words, kv memory, placement (§10 D23)
js/ui/race.js           race your past self: the ride's ghost, lead lines, result, home chip / sheet, live chip (§10 D24)
js/ui/challenge.js      monthly challenge: the Progress card, Create's row, the summary header and the strip cards (§10 D25)
js/ui/ride-picture-layout.js  ride picture: what goes on it, text fitting, layout as draw items (pure, §10 D28)
js/ui/ride-picture.js   ride picture: draws the PNG on a canvas, shares or downloads it (§10 D28)
js/ui/scenic.js         scenic video rides: the Today card's chip, the video sheet, the live Video page (§10 D30)
js/ui/scenic-player.js  the YouTube IFrame Player API: loader + YT.Player wrapper (§10 D30)
js/ui/badges.js         badge words, the Progress card, the summary's badge header and cards (1.4, §10 D26)
js/ui/views/badges.js   the Badges page, #/badges (1.4, §10 D26)
js/ui/year-chart.js     1.4 year in review: the distance-per-month chart, on charts.js's shell (§10 D27)
js/ui/weight-chart.js   the weight page's graph (weight or BMI, trend, goal, healthy band), on charts.js's shell (§10 D54); 4.7:
                        one place or body fat over time, for the Measurements page (D70)
js/ui/weight-sheets.js  the weigh-in, goal and date-of-birth sheets and the weight page's unit words (§10 D54)
js/ui/views/weight.js   the weight page, #/weight, a Progress sub-page; css/weight.css (§10 D54)
js/core/social.js, social-settings.js  4.12: friends: who sees what, what a card may hold, age, routes as drawings, a challenge's
                        numbers and table (pure, §10 D76)
js/social/*.js          4.12: ctx.social: index (off, demo or real), demo (made-up people on this device), server (the
                        `soc_*` functions and the files), media (pictures and videos made small and without a place), error
js/ui/social-*.js, js/ui/views/friends.js, css/social.css  4.12: the friends' page, its sheets, the share row, the cheers (UX §7.84)
supabase/social-*.sql   4.12: the server part of friends, and what takes it back (docs/social/README.md)
tools/social-*.mjs      4.12: that server on one's own computer, for the tests and for trying (Docker)
js/ui/views/*.js        ride, history, detail, progress, settings, diagnostics, setup (4.9, §10 D72); 1.4: year (#/year, §10 D27);
                        2.0: workouts, workout, train, strength-detail (§10 D36, D38, D39); 2.1: edit (§10 D34)
js/ui/controls.js       2.1: the form controls — stepper, segments, switch, choices, number field (views/settings.js
                        re-exports them, §10 D39)
js/ui/strength-editor.js  2.1: the editor's sheets — format chooser, block menu, dose sheet, picker (§10 D34)
js/ui/equipment-sheet.js  2.1: My equipment — props, bands, mini-bands, weights; Settings › Strength's row (§10 D33)
js/ui/my-exercise-sheet.js  2.1: your own exercises — the list and the sheet (§10 D34)
js/ui/form-guard.js     4.17: forms with changes — the question before they close, the drafts kept in the tab (§10 D81)
tests/*.test.mjs        node:test unit tests
tools/serve.mjs         local static server (node tools/serve.mjs 5173)
tools/look/             4.17: the app in a Chrome of its own with made-up data; check.mjs: does every screen fit 320 x 648 in
                        three languages (README.md there)
tools/release/          4.17: the checks of a published version: an update, the files, a first start (README.md there)
docs/                   ARCHITECTURE.md (this), CONTRACT_CHANGES.md, UX_SPEC.md, research/BRIEF.md, design/
```

## 4. Core

### `js/core/emitter.js`
```js
export class Emitter {
  on(type, fn)      // returns an unsubscribe function
  off(type, fn)
  once(type, fn)    // returns an unsubscribe function
  emit(type, payload)  // listeners called synchronously; a throwing listener is caught + console.error'd
}
```

### `js/core/format.js` (pure)
```js
fmtDuration(sec, {forceHours=false})   // 75 → "1:15", 3725 → "1:02:05", null → "--"
fmtClock(epochMs)                       // locale time "18:05"
fmtDate(epochMs, style='medium')        // locale date via Intl
fmtInt(n), fmtDec(n, digits=1)          // null/NaN → "--"
distance(m, units) → { value: string, unit: 'km'|'mi' }   // also 'm' when < 1000 m metric? (keep km with 2 decimals)
speed(kmh, units) → { value, unit: 'km/h'|'mph' }
weight(kg, units) → { value, unit: 'kg'|'lb' }
pace? (not needed)
```

### `js/core/settings.js` (pure)
```js
export const DEFAULT_SETTINGS = {
  version: 1,
  onboarded: false,
  units: 'metric',                         // 'metric' | 'imperial'
  theme: 'dark',                           // 'dark' | 'light' | 'system'
  profile: { name: '', weightKg: 75, heightCm: 175, birthYear: null, sex: null, // 'male'|'female'|null
             ftp: null, maxHr: null, restHr: null },
  ride: { autoStart: true, autoPause: true, autoLapKm: 0, autoLapMin: 0 },
  feedback: { sounds: true, haptics: true, voice: false, voiceEvery: 'km' },    // 'km' | '5min' | 'lap'
  display: { keepAwake: true, primary: 'power' },                               // 'power'|'speed'|'cadence'|'hr'
  bike: { lastId: null, lastName: null, speedSource: 'auto',   // 'auto'|'bike'|'power'
          calorieSource: 'auto',                               // 'auto'|'bike'|'power'|'hr'
          powerScale: 1.0, wheelMm: 2105 },
  hrm: { lastId: null, lastName: null },
};
export function mergeSettings(saved) → Settings      // deep-merge onto defaults, drop unknown keys, clamp/validate
export function effectiveMaxHr(profile, nowYear) → number|null   // maxHr, else 208 - 0.7*age (Tanaka) when birthYear known
```

## 5. Bluetooth layer

### Reading — the only data shape that leaves the BLE layer
```js
/** @typedef {{ source: 'bike'|'hrm', at: number,            // epoch ms when received
 *   power?: number, cadence?: number, speed?: number,          // instantaneous
 *   distance?: number, energy?: number,                        // device cumulative counters (may reset!)
 *   resistance?: number, heartRate?: number, elapsed?: number, met?: number,
 *   rr?: number[],                                             // RR intervals in ms
 *   hrContact?: 0 }} Reading */                                // 1.2: the grips were let go (once, §10 D19)
```
Only fields the device actually sent are present (FTMS fields absent from a notification are
*absent*, not 0). Each notification is emitted immediately as a partial Reading (records split
over several notifications are **not** merged in the BLE layer — the recorder merges per field
with timestamps; see §10 D11).

### Capabilities
```js
/** @typedef {{ power: boolean, cadence: boolean, speed: boolean, distance: boolean,
 *   energy: boolean, heartRate: boolean, resistance: boolean,
 *   resistanceControl: null | { min: number, max: number, step: number },
 *   powerControl: null | { min: number, max: number, step: number },
 *   simulation: boolean }} Capabilities */
```
Start with what the protocol/feature characteristic declares, then **learn** from data (e.g.
`power` flips true the first time a power field arrives).

### `BikeConnection` (`js/ble/bike.js`) and `SimulatedBike` (`js/ble/sim.js`) — same interface
```js
class BikeConnection extends Emitter {
  static isSupported()            // !!navigator.bluetooth && isSecureContext
  state        // 'idle'|'requesting'|'connecting'|'connected'|'reconnecting'|'disconnected'|'error'
  info         // { id, name, protocol: 'ftms'|'cps'|'csc'|'fitshow'|'sim'|null,
               //   manufacturer?, model?, firmware?, battery? }
  capabilities // Capabilities
  lastError    // string|null — human-readable
  async connect({ acceptAll = false } = {})   // MUST be called from a user gesture (opens chooser)
  async reconnectKnown(id)        // silent reconnect via navigator.bluetooth.getDevices() if available → boolean
  async disconnect()              // user-initiated: no auto-reconnect afterwards
  // Control (resolve true on success, false/throw-free when unsupported or rejected):
  async setResistance(level), async setTargetPower(watts), async setSimulation({ grade, windSpeed, crr, cw }),
  async startWorkout(), async pauseWorkout(), async stopWorkout()   // FTMS start/resume, pause, stop (no-op if unsupported)
  getLog()                        // diagnostics ring buffer (max 500): { seq, at, kind: 'info'|'rx'|'tx'|'error', text,
                                  //   uuid?, hex?, count?, lastAt? } — `count` (≥ 2) identical notifications folded
                                  //   into one entry, the first at `at`, the last at `lastAt`
  getGattTree()                   // [{ uuid, name, characteristics: [{ uuid, name, properties: string[] }] }]
}
// events: 'state' (state string), 'data' (Reading), 'info' ({info, capabilities}),
//         'log' (entry; a repeat emits the updated entry, same seq), 'machine-status' ({ code, name, ... } from
//         FTMS 0x2ADA), 'error' (message)
```
Behaviour:
- `connect()`: `requestDevice` with filters (services FTMS / CPS / CSC / FitShow, name prefixes
  from research) + the full `OPTIONAL_SERVICES` list; `acceptAll` variant for the "show all
  devices" fallback. Then connect GATT → discover → choose protocol (priority from research,
  default FTMS > FitShow > CPS > CSC) → read features/ranges → subscribe → emit `info` → state
  `connected`.
- All GATT operations go through one `GattQueue` (never concurrent). Each op has a timeout.
- Unexpected `gattserverdisconnected` → state `reconnecting`, retry with backoff (1, 2, 4, 8,
  then every 10 s) for up to 5 min, re-subscribing everything; then `disconnected`.
- Save `{lastId, lastName}` via the app (listen to `info`), not inside this module.
- FTMS control: Request Control once per connection (again if the bike answers "control not
  permitted"), Control Point responses awaited via indication with timeout.

### `HeartRateMonitor` (`js/ble/hrm.js`)
Same lifecycle API subset: `state, info, connect(), reconnectKnown(id), disconnect()`, events
`state`, `data` (Reading with `source: 'hrm'`, `heartRate`, `rr?`), `info`, `log`.

### `SimulatedBike` (`js/ble/sim.js`, pure — timers injectable)
Implements the BikeConnection interface with `protocol: 'sim'`, full capabilities incl.
resistance/power control, emits readings at ~1 Hz with realistic cadence noise, power from
resistance × cadence (or ERG target), physics speed, cumulative distance/energy, and a lagging
heart-rate model. `sim.setRider({ cadence })` lets tests/UI simulate stopping (cadence 0).
Constructor: `new SimulatedBike({ setInterval, clearInterval, now, random })` (defaults to
globals).

### `BikeHub` (`js/ble/hub.js`)
```js
class BikeHub extends Emitter {
  use(source)         // swap active source (BikeConnection | SimulatedBike); re-forwards its events;
                      // emits 'source' then a synthetic 'state' + 'info' for the new source
  get source(), get state(), get info(), get capabilities(), get isSim()
  // proxies: connect, reconnectKnown, disconnect, setResistance, setTargetPower, setSimulation,
  //          startWorkout, pauseWorkout, stopWorkout, getLog, getGattTree
}
```
Views only ever talk to `ctx.bike` (a BikeHub) — they never hold a raw source.

3.13 (stage 5, §10 D55): treadmills, rowers and cross-trainers are `MachineConnection`s (js/ble/machine.js, kind 'machine',
on the same BleDevice base and its reconnect), held by js/ui/machine-run.js — never by the BikeHub. Their Readings carry
`source: 'machine'` and, beyond the fields above, `incline` (%), `pace500` (s per 500 m), `strokes` (a counter).

## 6. Ride layer

### Streams (stored columnar, one entry per recorded second of *moving* time)
```js
/** @typedef {{ t: number[],            // seconds since ride start (wall clock; gaps = pauses)
 *   power: (number|null)[], cadence: (number|null)[], speed: (number|null)[],
 *   hr: (number|null)[], distance: number[],   // cumulative ride metres
 *   kcal: number[],                            // cumulative ride kcal
 *   resistance: (number|null)[] }} Streams */
```

### `RideRecorder` (`js/ride/recorder.js`, pure)
```js
class RideRecorder extends Emitter {
  constructor({ now = Date.now, getSettings })   // getSettings() → current Settings
  state          // 'idle'|'riding'|'paused'|'finished'
  pauseReason    // null|'manual'|'auto'|'disconnect'
  startedAt      // epoch ms | null
  live           // { power, cadence, speed, heartRate, resistance } — instantaneous, stale→0/null
  streams, laps  // laps: [{ index, startIdx, endIdx|null, startT }]
  ingest(reading)         // feed every Reading from bike + hrm (HR: hrm preferred over bike)
  setBikeConnected(bool)  // disconnect while riding → pause('disconnect'); reconnect + pedalling → auto-resume
  tick()                  // call every ~1 s (app timer). Appends samples to catch up with wall clock
                          // (fills gaps after throttling), handles auto-start/pause/resume/lap.
  start(), pause(reason='manual'), resume(), lap()
  finish() → { ride, streams }   // ride = Ride (see §7) not yet saved; state → 'finished'
  discard(), reset()
  stats() → LiveStats     // metrics.summarize(streams, profile) + instantaneous + lap info
  snapshot() → object; static restore(obj, opts) → RideRecorder   // crash recovery
}
// events: 'state' ({state, reason}), 'sample' ({index, stats}), 'lap' (lap),
//         'autostart', 'autopause', 'autoresume'; 3.14 (D56): 'autostart-ask' ({since, dueAt, mode}),
//         'autostart-due' ({since}), 'autostart-drop' ({reason})
```
Rules:
- Staleness: a bike field not refreshed for 3 s → power/cadence/speed read as 0; HR null after 5 s.
- Auto-start (setting): idle + bike connected + cadence > 0 or power > 0 → `start()` (2 s; `askFirst: false`). 3.14
  (D56, the app's recorder): after 4 s it asks ('autostart-ask'), after 10 s it is due ('autostart-due') and starts
  from the first pedalling second; 3 s still drops the question; Not now (`cancelAutoStart`) holds it off as the end
  of a ride does (`stats().notNow`). Since 3.14.1 the seconds and the mode come from settings.ride (`autoStartPlan`): 2–30 s
  before the question, 3–30 s to answer; 'tap' is never due, 'start' is due at once.
- Auto-pause (setting): riding + cadence = 0 and power = 0 (speed ≤ 1 km/h) for 3 s → pause('auto');
  paused('auto' or 'disconnect') + pedalling → resume. Manual pause needs manual resume.
- Distance: speed source (settings.bike.speedSource) `bike` → device distance counter deltas
  when present (reset-safe: a decrease means counter reset), else integrate speed; `power` →
  integrate `metrics.virtualSpeedKmh(power)`; `auto` → bike speed if the bike reports a speed
  that is > 0 while pedalling, else virtual speed.
- Calories (settings.bike.calorieSource): `bike` → device energy counter deltas; `power` →
  `metrics.kcalFromWork`; `hr` → `metrics.kcalFromHr`; `auto` → power if available, else hr,
  else bike counter.
- Power scale: multiply incoming power by `settings.bike.powerScale`.

### `js/ride/metrics.js` (pure) — single source of truth for numbers
```js
summarize(streams, profile) → Summary
normalizedPower(power[]) → number|null      // 30 s rolling mean, 4th-power mean, 4th root; null if < 30 samples
bestEfforts(values[], windows=[5,60,300,1200,3600]) → { [sec]: number|null }
powerCurve(power[]) → [{ sec, watts }]      // log-spaced durations 1 s … ride length
powerZones(ftp) → [{ zone, name, min, max, color }]   // Coggan 7 zones
hrZones(maxHr, restHr, method='max') → [{ zone, name, min, max, color }]   // 5 zones; 'hrr' = Karvonen
zoneOf(value, zones) → zone number | null
timeInZones(values[], zones) → seconds[]
kcalFromWork(kj, efficiency=0.24) → kcal
kcalFromHr({ hr, seconds, weightKg, age, sex }) → kcal   // Keytel 2005
virtualSpeedKmh(watts, { massKg, crr=0.005, cda=0.40, rho=1.225, eff=0.97 }) → km/h
dailyLoad(rides) → [{ date, tss }]; trainingLoad(rides, days) → [{ date, ctl, atl, tsb }]
periodTotals(rides, 'week'|'month') → [{ start, rides, seconds, distance, kcal, kj, tss }]
records(rides) → { bestPower: { [sec]: { watts, rideId, date } }, longestRide, farthestRide, … }
streak(rides, today) → { days, weeks }
```
`Summary` (all numbers or null):
```js
{ elapsedSec, movingSec, distanceM, kcal, kj,
  avgPower, maxPower, np, intensity, tss, vi, avgWkg, ef, decoupling,
  avgCadence /* zeros excluded */, maxCadence, strokes,
  avgSpeed /* moving */, maxSpeed,
  avgHr, maxHr,
  avgResistance, maxResistance,
  powerZoneSecs: number[7] | null, hrZoneSecs: number[5] | null,
  best: { power: { 5, 60, 300, 1200, 3600 }, hr: { 60, 300, 1200 } },
  ftp, weightKg, maxHr }   // profile values used, so old rides stay interpretable
```
`LiveStats` = `Summary` + `{ power, power3s, power30s, cadence, speed, heartRate, resistance,
powerZone, hrZone, lap: { index, elapsedSec, movingSec, distanceM, avgPower, avgCadence, avgSpeed,
avgHr, kcal }, prevLap: same | null }`.

## 7. Data layer

### Ride (IndexedDB `rides` store, keyPath `id`, index `startedAt`)
```js
{ id: 'r' + startedAt, startedAt, endedAt, name, notes: '', rpe: null /* 1–10 */,
  source: 'bike'|'sim', device: { name, protocol },
  summary: Summary, laps: [{ index, startIdx, endIdx, summary: Summary }],
  schema: 1 }
```
Streams live in a separate `streams` store (key = ride id) so the history list never loads them. Since 4.17.1 a finished ride
stores power to 0.1 W and the running calories to 0.01 kcal; its summaries are worked out before that.

### `js/data/db.js`
```js
openDb()                                   // DB 'momentum-bike' (§10 D3), version 1, stores: rides, streams, kv
rides.put(ride), rides.get(id), rides.list() /* newest first, no streams */, rides.delete(id) /* + streams */
                                           // 4.17.1: list() reads once for everybody, until something writes to `rides`:
                                           // the array is the caller's own, its records are shared and never changed
streams.put(id, streams), streams.get(id)
kv.get(key, fallback), kv.set(key, value)  // 'settings', 'activeRide' (recorder snapshot)
exportBackup() → { app: 'bike', schema: 1, exportedAt, settings, rides, streams }
importBackup(obj, { mode: 'merge'|'replace' }) → { added, skipped }
requestPersistence() → boolean, estimate() → { usage, quota }
```

### `js/data/export.js` (pure)
`toTCX(ride, streams)` (Garmin TCX with HR, cadence, speed, watts via the TPX extension,
distance), `toCSV(ride, streams)`, `backupFileName(date)`, `rideFileName(ride, ext)`.

## 8. UI layer

- `index.html` holds the shell only: a `<main id="view">`, a bottom `<nav id="tabs">`
  (Ride · History · Progress · Settings), `#overlay-root` for sheets/dialogs, `#toast-root`.
- Router: hash based — `#/ride` (default), `#/history`, `#/ride/<id>` (detail; `?new=1` right
  after finishing), `#/progress`, `#/settings`, `#/diagnostics`; 1.4: `#/year` (year in review, §10 D27).
- View module contract:
```js
export default {
  id: 'ride',
  mount(root, ctx, params) { /* render into root, subscribe, start timers */ },
  unmount() { /* remove every listener / timer / ResizeObserver */ },
};
```
- `ctx` (built in `app.js`):
```js
{ settings,               // live Settings object (read-only for views)
  saveSettings(patch),    // deep-merge + persist + emits ctx.events 'settings'
  bike,                   // BikeHub
  hrm,                    // HeartRateMonitor
  recorder,               // RideRecorder
  db,                     // js/data/db.js namespace
  metrics, format,        // module namespaces
  ui: { toast(msg, {kind, action}), confirm({ title, body, okText, cancelText, danger }) → Promise<bool>,
        sheet(contentEl, { title }) → close() },
  feedback,               // { beep(kind), vibrate(pattern), tapBuzz(pattern) (3.15), say(text) }
  router: { go(hash), back() },
  events,                 // Emitter: 'settings', 'ride-saved', 'ride-deleted', 'sw-update'
  useSimulator(on),       // swap bike source
}
```
- Live views update at most 4×/s, write `textContent` on cached nodes, never rebuild the DOM per tick.
- Charts are `<canvas>`, devicePixelRatio-aware, redraw via `requestAnimationFrame`, sized with
  `ResizeObserver`, colours read from CSS custom properties.

## 9. App wiring (`js/app.js`)

1. Load settings (`kv 'settings'` → `mergeSettings`), apply theme, register SW.
2. Build `BikeHub` with a `BikeConnection` (or `SimulatedBike` if `?demo` / chosen in UI), the
   `HeartRateMonitor` and the `RideRecorder`; wire `hub 'data'` + `hrm 'data'` → `recorder.ingest`,
   hub `state` → `recorder.setBikeConnected`.
3. 1 Hz `setInterval` → `recorder.tick()`; every 10 s while riding/paused → `kv.set('activeRide', snapshot)`.
4. Screen Wake Lock while a ride is active (or bike connected, if setting) — re-acquired on
   `visibilitychange`. `beforeunload` warning while a ride is active.
5. On start: unfinished `activeRide` → dialog *Resume / Save / Discard*. Previously paired bike
   → try `reconnectKnown` silently.
6. On finish: save ride + streams, clear `activeRide`, route to `#/ride/<id>?new=1`.
7. First launch (`!settings.onboarded`) → the setup over the app (4.9, §10 D72; `ctx.openSetup()` opens it again later).
8. 2.0: a strength workout runs on the same plumbing — `ctx.strength` ticked beside the recorder, the page's
   visibility told to it (the away rule), `kv 'activeStrength'` snapshots, the recovery chain ride → strength,
   `persistStrength`, `ctx.train` / `ctx.library` / `ctx.activity()` (§10 D35, D36).

## 10. Lead decisions — binding overrides (v2)

These override `CONTRACT_CHANGES.md` and `UX_SPEC.md` wherever they conflict.

- **D1 Provisional FTP.** When `profile.ftp` is null the app uses a provisional FTP
  = 2.0 W/kg × `profile.weightKg`, rounded to 5 W (75 kg → 150 W). New pure helper in
  `js/core/settings.js`: `effectiveFtp(profile) → { watts, provisional: boolean }` (null only if
  weight is missing). The recorder freezes `ftp` and `ftpProvisional` at ride start; zones, %FTP,
  IF, TSS/load, targets and recipes therefore work from the very first ride. `Summary` gains
  `ftpProvisional: boolean`. UI shows "provisional" next to FTP in Settings and in the summary's
  FTP line; the FTP-suggestion card (UX §7.13) still offers the eFTP ("Your FTP is a starting
  guess — here's one from your riding"). UX "no FTP" states stay in code but are practically
  unreachable.
- **D2 Speed fallback.** Speed sources are `'bike' | 'cadence' | 'virtual'`. `resolveSources`:
  `settings.bike.speedSource === 'power'` → `'virtual'`; else `caps.speed` → `'bike'`; else
  `caps.cadence` → `'cadence'` (cadence × **0.258** km/h, the TEB family's fixed console ratio, so it
  matches the console); else `'virtual'` when power exists; else `null`. Exported constant
  `CADENCE_SPEED_RATIO = 0.258`.
- **D3 Storage names (shared github.io origin).** IndexedDB name **`momentum-bike`**; Web Lock
  `momentum-main`; localStorage key `momentum.ui`; service-worker cache prefix `momentum-shell-`
  (delete only our own old caches); backup `app: 'momentum'` (import also accepts `'bike'`).
- **D4 No resistance control in v1.** No resistance/ERG/slope UI. `sources.level` is always
  `'manual'` in v1 (the rider enters the knob level, even on a controllable bike). The BLE layer
  keeps `setResistance`/`setTargetPower`/… for a later version.
- **D5 Timeline (research BRIEF §4.1).** Ticks are whole seconds since t0, derived from
  `Date.now()`. The app calls `recorder.tick()` every **250 ms**; the recorder processes every tick
  whose end has passed (catch-up after throttling or a frozen page). Per field it uses the latest
  valid value received at or before the tick's end that is fresh — ≤ 3 s old for cadence, speed and
  power, ≤ 5 s for HR — else `null`; keep a raw reading buffer of the last 120 s so late-processed
  ticks use values from their own window. Null cadence counts as "stopped", so a frozen-page gap
  turns into auto-paused time by the normal auto-pause rule. Validity gates: power < 0 → 0, > 2000 →
  null; cadence > 200 → null; speed > 80 → null; HR outside 30–240 → null. Device counters
  (distance, energy): delta with wrap detection (uint16/uint24 near max) and reset detection
  (negative delta → new baseline, Δ = 0); reject jumps > 30 m per second; the first reading after
  each (re)connect (`reading.first`) is a baseline only.
- **D6 Averages, energy, display.** Average power includes zeros; average cadence and HR exclude
  zeros/nulls; average speed = distance ÷ moving time; moving time = active ticks with cadence ≥ 1 rpm.
  kcal from work uses gross efficiency **0.22**: kcal = kJ ÷ (4.184 × 0.22). The displayed power is a
  3 s rolling mean (smoothing never changes stored/charted data). Display precision per research
  BRIEF §4.13 (whole W/rpm/bpm/kcal/kJ, speed 1 dp, km 2 dp, IF/VI/EF 2 dp, W/kg 1 dp live and 2 dp
  in summaries).
- **D7 Power model.** Exactly `CONTRACT_CHANGES.md` §4.2 (QZ baseline B(c) × geometric level factor
  0.60…1.80 × calibration) with its test vectors — **not** the BRIEF's k16 table (tamer at high
  levels; QZ's reporter found its high levels overestimated). Rides store
  `powerModel: 'qz-baseline-geo-v1'`.
- **D8 Crash-safety snapshots** every **5 s** while a ride is active (not 10 s), plus on pause, lap,
  level change, `visibilitychange` → hidden, `freeze` and `pagehide`.
- **D9 BLE additions.** `CONTRACT_CHANGES.md` §2 (`lastErrorCode`, `reconnectAttempt`,
  `nextRetryAt`, `lastDataAt`, `canReconnect`, `reconnect()`, `setRetryForever()`, `'retry'` event,
  `reading.first`, HR filter 30–240, simulator profiles + `dropConnection`) is binding and is
  layered on top of the existing BLE modules.
- **D10 Copy and locale.** All UI strings live in `js/ui/strings.js` (English). Numbers use `.` as
  the decimal separator (`js/core/format.js`); dates/times use `Intl`: date words with the day-first
  `DATE_LOCALE` ('en-GB', UX §6), clock times with the device locale. (2.0, D40: the dictionary itself moved to
  `js/i18n/en.js`; `js/ui/strings.js` is the engine and re-exports it.)
- **D11 Partial readings.** See §5: notifications are emitted immediately; no More-Data merging.
- **D12 Tests.** `npm test` stays green. Every pure module has unit tests, including the vectors in
  `CONTRACT_CHANGES.md` §4.2 and research BRIEF §4.14 items 1–5, 8 (GE 0.22: 720 kJ → 782 kcal), 12.
- **D13 Momentum holds the bike only while it's in use (1.0.1).** A Bluetooth bike (and a strap) accepts one
  connection at a time, so a Momentum tab left open on a computer, or the app left in the background on a phone,
  silently blocks every other phone, computer or app. `js/app.js` lets go of the **real** bike (`realBike`, never the
  `SimulatedBike`) and the strap while they are `connected` or `reconnecting` — never during a ride (riding or
  paused: a ride starting cancels the timers), never while a chooser is open or a connection is being made on either
  device (`requesting`, `connecting`; looked at again when it ends) — the pure `releasePlan()`:
  (1) **background** — the page hidden with no ride for `backgroundGraceMs()`: `TIMING.backgroundReleaseMs` = 30 s on
  a computer, `TIMING.phoneBackgroundReleaseMs` = 3 min on a phone or tablet (its screen often goes dark before the
  first pedal stroke, and within those 3 min auto-start must work exactly as in 1.0.0); the `freeze` event releases at
  once (a frozen page records nothing anyway). The grace counts from the start of the spell "hidden with no ride"
  (the pure `hiddenSpell()`: the page hidden, or a ride ending while it is hidden) and is checked (`backgroundDue()`)
  on every bike and strap notification, connection change, tick, `resume` and `visibilitychange`, with one timer only
  as the fallback: Chrome can starve a hidden page's timers for minutes (after a ride recorded in the background its
  timer budget is spent), while notifications are not timer tasks. Becoming visible ends the spell.
  (2) **idle**, on a computer only — the pure `isComputer({ uaDataMobile, uaDataPlatform, userAgent, coarsePointer,
  finePointer })`: client hints neither mobile nor platform `Android` (Chrome's desktop-site mode keeps it), no
  Android / iPhone / iPad / iPod / Mobile / Silk / Kindle in the user agent, not a coarse pointer without a fine one —
  when the page is visible with no ride and no use for `TIMING.idleReleaseMs` = 3 min. Use = `pointerdown`,
  `keydown` (not a modifier alone: Alt, AltGraph, Control, Meta, OS, Shift — Alt+Tab must not take the bike back),
  `wheel`, `touchstart` on the document (capture, passive; the pure `isUseEvent()`), a Reading **from the real bike**
  with cadence or power > 0 (never the simulator; `isPedalUse()`), and the page becoming visible; one timeout
  re-armed from the last use, no polling.
  A release is `disconnect({ reason })` (base.js: only the diagnostics line changes; the held `BluetoothDevice`
  stays, so `canReconnect` stays true; `disconnect()`, `disconnect(null)` and any other argument are the 1.0.0
  disconnect), with no toast, sound or announcement; the app remembers why per device (`ctx.released`).
  **Coming back** — the page visible again after a background release, the next tap, click or key press on the
  still-visible page (once its click has run) after an idle release, or a ride starting after either — reconnects
  each released device once without the chooser (the pure `reconnectPlan()`: `hub.reconnect()` / `hrm.reconnect()`
  on the held device, else `reconnectKnown()` with the saved id). It is **quiet**: the bike connect runs with the
  quiet connect intent, so no toast, sound, voice or announcement ("Bike reconnected" would report a drop nobody
  saw). The card is **honest**: while that reconnect runs it shows the usual "Reconnecting to ‘X’…" steps, never the
  "asleep, we'll reconnect on our own" card; otherwise the normal Not connected card with Reconnect (and
  `bike.releasedIdle` after an idle release); a failure shows its inline error with Try again — no new loop.
  Connecting, reconnecting, disconnecting, forgetting, starting or leaving the demo, or a ride starting clears the
  remembered reason. **Known limits** (no rule of their own): a phone left on the Ride screen with the bike
  connected keeps holding it while the wake lock keeps its screen on; the console's own ~4-minute sleep bounds it
  (the link drops, the wake lock — held only while the bike is connected — is released, the screen goes dark, then
  the phone grace lets go and stops the reconnect loop). A hidden page whose timers are starved and that receives no
  notification lets go at the latest at that drop (a connection change). On a computer a Momentum tab hidden for
  more than 30 s before the first pedal stroke records nothing until it is shown again (it reconnects at once and
  auto-start works again). The copy of `err.gatt`, `err.timeout`, `help.2` and `help.4` says the bike talks to one
  device at a time and that Momentum needs no Android pairing (Forget or Unpair behind the gear next to the bike in
  Android's Bluetooth settings). UX §7.18, §5.1.3; CONTRACT_CHANGES §2.4.
- **D14 Customise ride screen (1.0.1).** The rider chooses what the six slots of the live Main page show (the owner
  rides for duration, distance and heart rate and does not care about power). `settings.display.layout` is `null`
  (**automatic**: exactly the 1.0.0 screen — the default for new and existing riders) or `{ hero, b1, b2, s1, s2, s3 }`,
  validated by `validateLayout()` in `js/core/settings.js`: each slot holds a metric it may show or `null` (automatic
  for that slot); an unknown or disallowed value, or a repeat, becomes `null`; no choice left → `null`. Tiles may hold
  heartRate, avgHeartRate, distance, time (the moving time the header clock shows), speed, avgSpeed, cadence, level,
  power, avgPower, kcal; the hero heartRate, time, distance, speed, cadence or power. `patchSettings` replaces the
  layout whole; backups and restore carry it like every other setting. `display.primary` also takes `time` and
  `distance`. `slots.assignSlots({ sources, capabilities, primary, layout })` (both recorder call sites pass
  `settings.display.layout`; frozen at ride start as before): a chosen metric is used when this ride can show it
  (power / avgPower need a power source, speed / avgSpeed a speed source, cadence the cadence capability, the others
  always); every other slot falls back to the automatic rule around the hero, skipping metrics already placed (its own
  automatic metric, else one the choices displaced, else the first metric not shown yet) — never a metric twice; a
  null layout gives the 1.0.0 result (a distance hero puts speed, else avgPower, else time in s2). Slot keys `time` and
  `avgHeartRate` map to the `movingTime` / `avgHr` explanation and All-numbers keys (`statKey()`).
  **Live view** (`js/ui/views/ride-live.js`): time and distance heroes are neutral (no bar, no pill, empty foot; the
  time formatted like the header clock, the distance with 1 decimal and km / mi), tiles for time, avg speed and avg
  heart rate (labels "Time", "Avg speed", "Avg BPM"); est. tags, the missing heart-rate reason, stale styling, the fit
  rule and accessible names follow the metric in any slot; the level tile's − / + work in any slot (a small slot puts
  them side by side under the number). Landscape (only CSS reads it, decided once at mount): a tile showing
  the time or the distance is hidden because the left column shows both, the others fill the cells next to the hero
  in slot order (`landscapeCells()`: 4 cells as in 1.0.0, 3 with the last across the row, or 5 with three narrower
  ones below), and the short-stop banner stops short of the level tile's column wherever it is (full width without
  one). Without a level tile the knob stays adjustable from the paused sheet's knob row and the home card.
  **Settings › Riding › Ride screen** (value Automatic / Custom; it replaces the "Big number" row) opens "Customise ride
  screen": a schematic of the six slots showing what the next ride would show on the connected (or this session's
  last) bike — every metric counts as available until a bike has reported its capabilities — a per-slot picker in the
  same sheet (unavailable metrics disabled with a short reason; picking a metric another slot shows swaps the two,
  `swapLayout()`; the first pick saves the arrangement shown, so nothing else moves), "Reset to automatic" and
  "Changes apply to your next ride." The long-press "Make this the big number" also offers the ride time and the
  distance; with a custom layout it swaps the metric into the hero slot, without one it sets `display.primary`
  (`makeBigPatch()` in `js/ui/live-sheets.js`). UX §5.2.2–5.2.4, §5.7.1, §7.8; CONTRACT_CHANGES §1.1–1.2, §5.2.
- **D15 Interval alerts (1.1).** The rider wants an alert — on screen and / or by sound — every n minutes of ride time
  and / or every n km (mi), apart from auto lap (unchanged). **Settings** `settings.alerts` = `{ timeOn, timeMin,
  distanceOn, distanceM, screen, sound, voice, vibrate, notify }` (defaults false, 10, false, null, true, true, false,
  true, false; `timeMin` whole minutes 1–120; `distanceM` metres clamped to 500–100 000, `null` = 1 km, or 1 mi in
  imperial, until the rider picks one; the steppers' ranges are `LIMITS.alertTimeMin` / `alertDistanceKm` (0.5–100) /
  `alertDistanceMi` (0.5–60), step 0.5) — validated by `mergeSettings`, carried by backups like every setting.
  **New module boundary:** `js/ride/alerts.js` (pure, tests/alerts.test.mjs) holds `alertConfig(settings)` (canonical
  units, read at every sample so a change applies at once), the boundary maths `alertCrossing(prev, cur, cfg)` (the
  latest multiple of each interval, counted from the ride start, with prev < k × interval ≤ cur),
  `AlertTracker.step(sample, cfg)` (one alert per boundary, never while paused — a paused sample leaves the last
  riding one as the reference, so a boundary the Pause tap's own processing reached alerts on the resume; time and
  distance due within `ALERT_RULES.combineSec` = 3 s of moving time give one combined alert — by looking ahead, or
  as an `update` of the last alert when also within 3 s of ride time (`elapsedSec`: never after a pause); a ride
  joined mid-way starts from its next sample, so nothing is stored with the ride or the snapshot),
  `alertPlan(cfg, { hidden, away, buzz, permission, update, test })`, `alertCopy(alert)` (string keys and typed params, no
  English) and the Settings distance-stepper helpers. `js/ui/ride-alert.js` (browser) delivers:
  `deliverAlert(alert, ctx)` — the `.alert-banner` and `.alert-flash` in `#toast-root`, `feedback.play('alert')`,
  `vibrate([180, 90, 180])` and `say()` with `{ force: true }` (the alert's own switches override `settings.feedback`;
  `play()` gained `lateMs`, so the alert's sound may start up to 1.5 s after waking the audio instead of being dropped
  at 400 ms), the `#sr-live` announcement — and `notifyPermission()`, `requestNotifyPermission()` (inside the Settings
  tap), `tryAlert(ctx)`. `js/app.js` subscribes the tracker to every recorder `'sample'` (demo rides included) and
  hands an alert to `deliverAlert`; while the page is hidden during a ride, every bike notification also calls
  `recorder.tick()` (`tickOnBikeData()`): Chrome can starve a hidden page's 250 ms tick for minutes (D13 L2) but not
  its notifications, so the seconds — and the alerts — stay on time (the recorder processes each second once, D5).
  **New browser API: notifications.** Only while the page is hidden, with `notify` on and `Notification.permission`
  granted: `registration.showNotification('Momentum', { body, tag: 'momentum-alert', renotify, icon })` on the
  service-worker registration (Chrome on Android has no page-level `new Notification()`; without a registration —
  localhost without `?sw=1` — there is none); an update replaces a notification still shown quietly; back on the page
  they are closed. `sw.js` handles `notificationclick`: close it, focus an open window under its own scope
  (`clients.matchAll({ type: 'window', includeUncontrolled: true })`, never another app of the shared github.io
  origin), else `clients.openWindow(scope)`. A page Chrome has frozen alerts when it runs again: late, never early.
  UX §7.19, §5.7, §8, §9.5, §9.10, §9.13; CONTRACT_CHANGES §1.1–1.2.
- **D16 Last week's recap and the backup reminder (1.1).** Two cards on Ride home (under the greeting; after the bike
  card while it is connecting, connected or asleep, so Start ride stays on screen) and the reminder's banner at the top
  of Settings › Your data. Their rules and copy are the new module `js/ui/home-cards.js` (pure but for
  `readCardMemory(db)`; Node-tested, `tests/home-cards.test.mjs`; precached in `sw.js`): `lastWeekRecap(rides, { now,
  weeklyMinutes })` — the last ISO week with the §7.14 maths Progress and History use (`isoWeekStart`, `rideTotals`,
  `weekProgress`), the average heart rate weighted by moving time, and `recapTrend()` against the week before —
  `recapVisible()`, `recapCopy()`, `backupReminder({ rides, lastBackupAt, laterAt, now, rideActive })` (never backed up
  and ≥ 3 non-demo rides, or ≥ 30 calendar days old with a non-demo ride since; not for 7 days after "Later"; never
  during a ride; 4.17.1: `healthDays`, `synced` from `healthForBackup(ctx)`: 7 days with a health entry count as the 3 rides do,
  and never while sync works), `backupCopy()` and `readCardMemory(db)`; `ride-home.js` and `settings.js` only build the DOM. The
  dismissals are per-device kv records, not settings, so a backup never carries them: `kv 'recapClosed'` = the recapped
  week's Monday as 'YYYY-MM-DD' (closed for that week only) and `kv 'backupLaterAt'` = the epoch ms of the "Later" tap
  (one snooze for the card and the banner). The last backup date stays `settings.data.lastBackupAt`. "Back up now" runs
  Settings' own backup, now the exported `backupAllRides(ctx)` of `js/ui/views/settings.js` (its "Back up all rides" row
  calls it too; Ride home imports it on the tap): the .json download,
  `data.lastBackupAt` = now, the "Backup saved to Downloads." toast — the 'settings' event then takes the card and the
  banner away. No new browser API. UX §5.1.1, §5.7, §7.20.
- **D17 Ride reminders through the calendar (1.1).** A web app can't reliably wake itself up to notify (a closed page
  runs no code; there is no push server), so Momentum never reminds by itself: Settings › Goals › Ride reminders hands
  one weekly event to the rider's calendar. Two new modules. **`js/core/calendar.js`** (pure: no DOM, no clock, no
  copy; `now` and the strings.js texts are passed in): `nextStart()` (the first chosen weekday at the time still ahead
  of `now`, local time), `weeklyRule()`, `reminderEvent()` (floating `YYYYMMDDTHHMMSS` start, end 30 min later,
  `FREQ=WEEKLY;BYDAY=…` Monday first), `googleCalendarUrl()` (`calendar.google.com/calendar/render?action=TEMPLATE`
  with text, dates, recur, details, every value `encodeURIComponent`-ed, no `ctz`), `icsText()` (RFC 5545 VCALENDAR /
  VEVENT / VALARM at the start; CRLF, `foldLine()` at 75 UTF-8 octets, `escapeText()`), `appUrl()` (the page's folder
  without query, hash or credentials). **`js/ui/reminders.js`**: the row value (`remindersValueText()`, DATE_LOCALE
  day names, device clock format) and the sheet; `js/ui/views/settings.js` only adds the row and passes its
  `openSheet` / `save` / `downloadText`. New browser use: `window.open(url, '_blank', 'noopener')` inside the tap (a
  new tab); the .ics goes out like a backup (Blob + `<a download>`). `settings.goals.reminders` = `{ days: ['MO', …],
  time: 'HH:MM' }` (default `{ days: [], time: '18:00' }`, `validateReminders()` / `reminderTime()` in
  `js/core/settings.js`; arrays replace whole in `patchSettings`), saved only when either button is used, so the row
  shows what a calendar was given, or set back to no day (Off) when the rider clears every day and closes the sheet
  (`reminderOffChoice()`). Times are floating (no TZID, no `Z`, no time zone in the link), and nothing
  personal goes out: title, times, rule, alarm text and the app's address only. UX §5.7, §5.7.2, §7.21;
  CONTRACT_CHANGES §1.1–1.2.
- **D18 Light theme (1.2).** The rider wants a theme that reads in a bright room. **Setting**
  `settings.display.theme` = `'dark' | 'light' | 'system'` (shown as Dark · Light · Match phone in Settings › App ›
  Theme, a list sheet); default `'dark'`, so existing riders see no change; anything else → `'dark'` in `mergeSettings`;
  backups carry it like every setting. It replaces the v1 placeholder top-level `theme`, which 1.1 accepted only as
  `'dark'` and which is now dropped on load. **Resolution:** the pure `resolveTheme(setting, prefersLight)` in
  `js/core/settings.js` gives the painted theme (`'system'` asks `matchMedia('(prefers-color-scheme: light)')`);
  `<html data-theme="dark|light">` holds it and the CSS keys only off that attribute, never off the media query.
  **No flash at start:** the settings live in IndexedDB and load after the first paint, so `js/app.js` keeps a
  `localStorage` mirror, `momentum.theme` (`THEME_KEY`: the plain setting string, a second per-device key beside D3's
  `momentum.ui`), written when the settings load and whenever the theme changes, and removed by "Delete all data"; a
  tiny inline `<script id="theme-boot">` at the top of `index.html`'s `<head>` (before the watchdog, the stylesheet and
  the entry module) reads it — every access in try/catch; missing, unknown or blocked → dark — and sets `data-theme`,
  `<meta name="theme-color">` (`THEME_COLOR`: each theme's `--c-bg`, `#0A0C10` / `#F2F4F7`) and
  `<meta name="color-scheme">` before the first frame. `js/app.js` takes over first thing in `boot()` (before the window
  lock, so a window showing "open in another window" still follows the phone): it repaints on every settings load and
  theme change and, with Match phone, on the media query's `change` event. **Styles:** `css/app.css` section 1b (UX
  §2.1.1) — `:root[data-theme="light"]` redefines every colour, elevation and wash token and sets `color-scheme: light`,
  then six rules a token swap cannot say (the toast keeps its dark surface and text, the switch's on thumb is white,
  the rings' `#g-ring` stops, the landscape goal badge's white check, `data-zone="none"`; the setup icon's shadow is in
  css/setup.css). Five new tokens name colours that rules
  used to write out — `--c-tint-rgb`, `--g-accent`, `--c-flame` / `--c-flame-soft`, `--c-danger-rgb`, `--e-3-side` —
  with the old values, so the dark theme does not change. Light zone fills sit at luminance .23–.25, so
  `--c-on-zone` (#0A0C10) stays the text on every fill in both themes. Charts read the token colours at every draw;
  `js/ui/charts.js` redraws every live chart when `data-theme` changes (one MutationObserver for all of them). The
  manifest's `background_color` / `theme_color` stay `#0A0C10`: they are static and only paint the installed app's
  splash. Every light text pair is ≥ 4.5:1 and every graphic ≥ 3:1, computed from `css/app.css` by
  `tests/theme.test.mjs`, which also holds UX §2.3.1 to the computed numbers and runs the inline script in a sandbox.
  No new module; no new browser API beyond `localStorage` and the media query's `change` event. UX §2.1.1, §2.3.1,
  §5.7, §7.23; CONTRACT_CHANGES §1.1–1.2, §1.4–1.6, §8.1.
- **D19 Grip heart rate without the console's count-up (1.2).** Real rides showed the TEB6 console starting every
  grip contact at a default of 72 bpm and counting up in +3 bpm steps (about one every 2 s) until it meets the pulse,
  10 to 42 s later (longer for a high pulse), whatever the rider's real heart rate; a third of an hour's grip
  readings could be that count-up. Momentum used to record it as-is. **New pure module `js/ride/grip-hr.js`**
  (tests/grip-hr.test.mjs), `GRIP_WARMUP` + `GripHrFilter`: a contact starting at ≤ 78 bpm is *measuring* while each
  change is +3 (+6 between two 1 Hz samples; any number of steps across a gap of more than 3 s, as after a lost link)
  and counts from the first other change, or from a value held 4 s — the console's 72 only once it has moved off it,
  so a contact stuck at 72 never counts; a contact starting above 78 counts at once; a new contact starts after the
  console's release, after a gap that breaks the count-up, or when a counted value falls at once by more than two
  steps to 78 or less (a quick re-grip). `cleanGripHr()` applies the same rules to saved 1 Hz streams. **Recorder:** every bike
  `heartRate` goes through the filter in `ingest()` before it is buffered, so the count-up is not shown, recorded,
  averaged, zoned or spoken; `stats().hrMeasuring` tells the HR tile to say "Reading…" (`hrMissingKey`); a Bluetooth
  reconnect keeps the filter's state (the console's contact does not restart). A strap is never filtered. **Release:**
  `bike.js` sends the first 0x2A37 "no contact" (contact bit off or 0 bpm) after a value once as `Reading.hrContact = 0`
  (the FTMS HR field's 0 never counts: some modules keep it at 0 while 0x2A37 reads); the recorder then ends the grip
  value at once (a null entry in its grip buffer) instead of holding it 5 s. **Saved rides:** `metrics.cleanRideGripHr()`
  — non-demo `sources.hr === 'grips'` rides whose ride and streams records both lack `gripHrClean`: the count-up
  seconds lose their value and only the heart-rate figures of the ride and its laps are summarized again with the
  profile stored in its summary (power, distance, kcal and load untouched); both records get `gripHrClean: true` (the
  streams mark survives a writer working from an older copy of the ride, such as Recalculate all; cleaning twice
  could take a real low value for a count-up). `metrics.cleanSavedGripRides(db)` runs it per ride through the new
  `db.rides.rewrite(id, fn)` (ride + streams re-read and written in one strict transaction, so an edit, delete or
  restore landing meanwhile is never undone); one failing ride doesn't stop the others. `app.js` runs it in the
  background at start-up and after a restore (a restore during a run gets one more run), stops in a window that lost
  the one-window lock, and emits `'ride-updated' { all: true, reason: 'grip-hr' }`. Rides recorded since 1.2 carry
  `gripHrClean`; a crash-recovery snapshot carries it too, so a ride interrupted under 1.1 is saved unmarked and cleaned
  by the next run. The demo bike's teb6 grips copy the console. UX §7.22; CONTRACT_CHANGES §2.1, §4 (ride record and
  streams), §3.1 (snapshot), the stats shape. **2.10.6** (the rider: "still displays transition values"; real rides
  showed why): the console also starts from other values than 72, steps by 2 as well as 3, goes down too and
  sometimes back and forth first. New rules: every contact is measuring from its first value; a step of 2–3 (or up to
  6 between two samples) either way keeps it measuring; it settles on a change of 1 bpm, a jump up, a value held 4 s
  once it moved, or a first value held 8 s (never 72); any fall of more than 6 at once starts a new count (not only to
  78 or less). `startMax` is gone. The mark is versioned: `GRIP_CLEAN_VERSION` 2 (`gripCleanLevel`: true = 1), so rides
  cleaned or recorded with 1.2's rules are cleaned once more; new rides carry 2. `RideRecorder({ gripWarmup: false })`
  (and `restore`) skips the filter — for tests that are not about the grips only.
- **D20 Workouts: one shared model (1.3).** Guided workouts, your own workouts, training plans and the coach pick
  all work on the same **Workout** (`js/core/workouts.js`, pure, no copy: library names and notes are the strings.js
  keys `wo.<id>.name|note`, resolved with the `t` passed in): steps with a kind, seconds, a knob level or an offset
  from the rider's usual level, and a cadence range (CONTRACT_CHANGES §1.1). The TEB6's knob can't be read or set, so
  a step only says where to put it: the 11 library workouts (`LIBRARY`) use offsets so they suit every rider, your own
  workouts may use absolute levels, and `resolveWorkout(w, { base, levels })` turns offsets into levels against
  `settings.bike.level` when a ride starts. `stepAt(w, movingSec)` says where a ride is in it (step, countdown,
  next, done); `validateWorkout`/`validateStep` clamp everything; `workoutGoal(w)` makes the ride goal
  `{ type: 'workout', value, zone: null, workout }` that every 1.3 feature uses to start a workout (`goals.ride`,
  validated by `validateRideGoal`; the recorder's `cleanGoal` keeps the workout; goal progress counts its moving
  time; the ride is named after it); `steadyWorkout`, `step` and `repeat` build plan sessions. Your own workouts
  and the plan you follow live in `settings.training` (so backups carry them): `validateTraining`,
  `validatePlanState`. UX §7.24–§7.27, §9.15.
  **The live engine (guided workouts, 1.3).** New pure module `js/ride/workout-run.js` (tests/guided-workouts.test.mjs):
  `workoutLapStarts(w)` (a lap per step of ≥ 60 s; shorter steps in a row share one when they add up to 60 s, else join
  the step after them), `createRun(w, { moving })`, `advanceRun(run, moving)` (one recorded second → `{ step, lap, done,
  split }`), `runView(run)` (LiveStats.workout: step, countdown, next, done). **Recorder hooks** (small, marked 1.3): at
  `#begin` — and when a paused ride is given a workout goal — `#startWorkout()` resolves the goal's workout against
  `settings.bike.level` and the frozen knob scale, stores it resolved on the ride goal (snapshot, ride record, summary)
  and starts its run at the ride's moving time; `loadSnapshot()` rebuilds the run from the restored streams (no event,
  the snapshot's level kept). Each committed second goes through `#workoutSecond()` instead of `#checkAutoLap()` (Auto
  lap waits in a workout ride): a new step sets `#level` to the step's level (manual mode only; −/+ win until the next
  step) and fires **'workout-step'** `{ index, count, step, next, level, at }`; a step that starts a lap closes it
  (`#closeLap(…, workout = true)`: the 'lap' payload gains `workout: true`); the end fires **'workout-done'** `{ count,
  totalSec, at }`; 60 s of moving time after the end the rest of the ride becomes a lap from the end (`#splitAfterWorkout`,
  retroactive, so a ride finished sooner keeps no 0:05 lap). `stats().workout` = `runView()` while a ride is active.
  `cleanGoal()` validates a workout up to the largest knob (32 levels), so a resolved 24-level workout survives a snapshot,
  and gives the goal the workout's own length as its value (as `validateRideGoal` does), so the ring ends with the steps.
  The engine counts moving seconds itself (the recorder's `isMoving`, D6), O(1) per second. **Cues:** new pure module
  `js/ride/workout-cues.js` (`WorkoutCues`: step / countdown 3-2-1 / done payloads with strings.js keys; anything
  processed > 2.5 s late is silent) and the browser module `js/ui/workout-audio.js`: its own AudioContext (so the beat
  never meets feedback.js's idle suspend) for the tones and the **pedalling beat** — a look-ahead scheduler (a 25 ms
  `setInterval` queueing ticks 120 ms ahead on `AudioContext.currentTime`; pure `beatsDue` / `retimeBeat` / `beatPlan`),
  one tick per revolution at the middle of the step's cadence range, only while riding, visible, in a step with a target,
  switch `settings.feedback.beat` (new boolean, default false) — and `startWorkoutFeedback({ recorder, ctx, feedback,
  dom })`, wired once by app.js (speech through `feedback.say(…, { priority: 'high' })`, `feedback.vibrate`, `dom.toast`,
  `dom.announce`). `CueEngine` counts a 'lap' with `workout: true` without cueing it. **App hooks:** 'workout-step' → the
  demo bike's level + a snapshot (D8); `setLevel()` does not save `settings.bike.level` during a workout ride (the usual
  level the steps are built on never drifts); `startRide()` flushes a pending level save first; `saveSettings()` hands a
  `goals.ride` saved straight to settings to the idle recorder (`idleGoalFollows()`), so a workout started from Settings,
  a plan or the coach pick is the next ride's goal even after a Today's ride chip set one. **UI:** `js/ui/workout-panel.js`
  (the live panel in its own `.ride--workout` grid row, on every page; ride-live.js mounts it), `js/ui/workout-picker.js`
  (Today's ride option and "Workout…" chip — ride-home.js hooks —, the Workouts sheet, the summary / detail card —
  detail.js hook), `goalText()` names a workout goal. No new browser API beyond Web Audio scheduling. UX §5.1.5,
  §5.2.10, §5.4.2, §7.24, §8, §9.15; CONTRACT_CHANGES §1.1–1.2, §3.1, §3.4, §5.3.
- **D21 Your own workouts (1.3).** The rider builds rides in steps and keeps them (Settings › Goals › My workouts).
  **New module boundary:** `js/core/workout-draft.js` (pure, `tests/workout-draft.test.mjs`) is the editor's model on
  D20's Workout — drafts (`blankDraft`; `draftOf`, offsets worked out and levels kept on the rider's knob;
  `libraryCopy`, "Copy of Pyramid" with absolute levels from `settings.bike.level`), step edits that never change their
  input (`addStep`, `setStep`, `moveStep`, `duplicateStep`, `deleteStep` / `restoreStep` for Undo, `repeatSteps` with
  the 60-step and 4-hour checks), the stepper grids (`durationStep`: 10 s below 2 min, 30 s below 10 min, 1 min above,
  10 s … 60 min; `parseDuration`; `cadenceStep` / `typedCadence`: 5 rpm, 30–160, low ≤ high; `levelStep`,
  `knobLevel`), `totals`, `isDirty`, the Save checks as strings.js keys (`saveErrors`), `toWorkout` (`validateWorkout`
  with the rider's knob, source `'custom'`), `idFor` (`newWorkoutId`, unique in the list) and the list of
  `settings.training.custom` (`putWorkout`, `removeWorkout` / `restoreWorkout`, `duplicateWorkout`, `isFull` at 30,
  `uniqueName`, `cleanName`). **`js/ui/workout-editor.js`** (browser; its text helpers are Node-tested too) builds the
  sheets: one base sheet (`base: true`, so the step and repeat sheets open above it, like the ride menu above the
  paused sheet) with the list, library and editor views. `views/settings.js` only adds the row, the
  `?open=workouts` deep link and a call that closes the sheets when the view goes. Saving is
  `ctx.saveSettings({ training: { custom } })` (the array replaces the old one); Ride is
  `ctx.setGoal(workoutGoal(w))` then `#/ride`. **Leaving with unsaved changes:** `dom.sheet()` has no veto, so a close
  by the rider (Back, Esc, scrim, drag) with a changed draft asks first (`wo.my.leave.*`) and reopens the same nodes on
  Keep editing (view, draft, scroll, focus); a close by the app (a ride starting, the view going) keeps the draft in
  module memory for the next visit (4.17.0: and in the tab's sessionStorage, so a reload brings it back, D81) and closes a question of the sheet still open (leave or delete) as Cancel. The step
  and repeat sheets point at steps by their place, so the step-delete Undo (the toast stays usable above them) closes
  such a sheet before it puts the step back. **Two fixes to the shared model** found on the way: (1) without the
  rider's knob (settings, the recorder) `validateStep` / `validateWorkout` clamped levels to 16, so level 18 of a
  20-level knob was lost on save; they now keep levels up to `WORKOUT_LIMITS.levels` = 32 (Settings › Knob levels'
  top) and `resolveWorkout()` fits a ride to the knob. (2) A goal saved straight into settings (`ctx.saveSettings({
  goals: { ride } })`, D20's way to start a workout from anywhere) lost to a Today chip tapped earlier in the page
  life (the recorder's own idle goal, set by `ctx.setGoal`); `saveSettings()` now hands such a goal to the idle
  recorder as well (`setsRideGoal(patch)` in `js/app.js`). No new setting, no new browser API. UX §5.7, §7.25, §9.16;
  CONTRACT_CHANGES §1.1.
- **D22 Training plans (1.3).** The rider wants "a 4–8 week plan, such as 'ride 45 minutes non-stop', that schedules
  workouts for you". **New pure module `js/core/plans.js`** (no DOM, no clock, no copy: `now` and strings.js `t` come
  in; tests/plans.test.mjs; precached): `PLANS` — four built-in plans of 3 rides a week (Get started 4 weeks, Ride 45
  minutes non-stop 6, Build stamina to an hour 8, Get faster 6), each ride a library workout by id or a steady / easy
  ride built with D20's `steadyWorkout()`; `sessionWorkout(plan, week, n, t)` gives a ride's Workout with source
  `'plan'` and the id `plan-<planId>-w<week>s<n>`, so a saved ride's `goal.workout.id` says which ride of which plan it
  rode (`sessionOfWorkout`), and the session key `'w<week>s<n>'` is what `settings.training.plan.done` / `.skipped`
  hold. **Calendar:** `newPlanState()` stores the first day as noon of that local day; `plannedDays()` puts the k-th
  ride on the k-th riding day (BYDAY) from it; `planStatus(plan, state, { now, rides })` — local days at noon, DST-safe —
  gives every ride's status and due day: the next ride is the first neither done nor skipped, today's ride is the next
  one once its planned day has come (a missed ride carries over; riding early or late counts the same), one plan ride a
  day (from `rides`: a ride of today that completed one), the later rides on the riding days after it, finished when
  every ride is done or skipped. **Done:** `rideSession(ride)` — a non-demo ride (`source !== 'sim'`) whose goal is a
  plan ride's workout with ≥ 90 % of its moving time (`PLAN_RULES.donePct`); `afterRideSaved()` marks it done and, when
  the next ride's goal was that ride, moves the goal to the next ride (`nextPlanGoal`, free once finished);
  `afterSkip()` likewise, and `afterUndoSkip()` puts the plan back (unless it changed since) and the goal only while it
  is still the one the skip set; `afterResume()` (`planAfterResume()`) gives a ride back when "Resume ride" takes the
  saved ride back, and moves a next ride's goal the save had moved on back to it (in `goals.ride`: the ride is paused).
  **`js/ui/training-plan.js`** (pure helpers unit-tested, then the DOM): `planRowValue()`, `planCardModel()`,
  `buildPlanCard()`, `openPlanSheet()` (the plans → one plan with its first day and riding days → the plan page with
  Ride this / Skip this ride / Stop the plan; a finished plan offers another) and the actions, which set the next ride's
  goal through `ctx.setGoal` (the recorder's idle goal and `goals.ride` in one call, during the save that follows a
  finished ride too) and save `training.plan` whole. **Hooks** (small, commented): `js/app.js`
  `'ride-saved'` → `planRideSaved(ctx, ride)` (plan, goal, toast) and `'ride-resumed'` → `planRideResumed(ctx)`;
  `ride-home.js` places the card with the recap and the backup reminder (D16's `cardsAnchor` rule, `moveCards`);
  `views/settings.js` adds the Goals row. No new setting (D20's `training.plan`), no new browser API, no new kv record.
  **Fix to D20's entry point:** the recorder's idle goal (set by `ctx.setGoal`, e.g. a goal chip on Ride home) used to
  win over `settings.goals.ride` until the next ride, so `saveSettings({ goals: { ride: workoutGoal(w) } })` alone
  never reached the next ride once a chip had been tapped; `saveSettings()` in `js/app.js` now also calls
  `recorder.setGoal()` when a patch sets `goals.ride` outside a ride (`syncsNextGoal()`, tested).
  UX §5.1.1, §5.7, §7.26, §8, §9.17; CONTRACT_CHANGES §1.1, §8.2, §9 step 14.
- **D23 Coach pick (1.3).** The rider asked for the home screen to suggest today's ride — easy, steady or harder — from
  the recent rides and what is left of the weekly goal. **New pure module `js/ride/coach.js`** (tests/coach.test.mjs;
  precached), in the ride layer beside the insights it reuses: `coachPick({ rides, settings, now, t })` →
  `{ level: 'easy'|'steady'|'hard', workout, reason: { key, params } }` — a library Workout (D20; names through the
  `t` passed in) or, to catch up on the week, a `steadyWorkout` of 35–60 min (source 'library', id `coach-steady-<n>`,
  not one of LIBRARY's 11), and a `coach.why.*` key with its params (no English in the module). Seven rules, first match
  wins (UX §7.27, constants `COACH_RULES`): no ride → Easy spin; a hard ride yesterday or form < −20 → Easy spin, or
  Recovery ride after two hard days, a hard day with a load ≥ 150 or form < −30; fewer than 3 rides → Steady 30; the
  last ride ≥ 7 days ago → Steady 30; ≤ 3 days left in the week and 30 < `perDay` ≤ 60 → a steady ride of those
  minutes; fresh (form > +5, or no hard ride on the last two days and form ≥ −10) → the next hard library workout
  after the last one ridden (`HARD_ROTATION`, LIBRARY order); otherwise Steady 30 / Cadence builder in turn
  (`STEADY_ROTATION`) or the catch-up ride. `rideIsHard(ride)`: the rider's RPE when rated (≥ 6), else a hard workout
  ridden for ≥ half its length, intensity ≥ 0.85 as shown, load ≥ 100, ≥ 5 min in Z5–7 or ≥ 20 min in Z4–7. It reuses
  `trainingLoad` (form = the TSB Progress shows, only past Progress's 28-day baseline), `weekProgress` (the week card's
  minutes, days left and per-day need), `rideLoad`, `localDayKey` and `isDemoRide` (demo rides never count), with local
  calendar days (DST-safe). `coachHidden({ pick, rides, settings, now, hiddenDay, rideActive, nextGoal })` says why the
  card is not shown ('ride', 'plan' — `settings.training.plan` set, the plan's card takes the place —, 'noBike' — no
  bike connected yet (`settings.bike.lastName` unset) and no ride, so "Find my bike" keeps its place —, 'notToday',
  'done' — today has ≥ 10 min of non-demo riding —, 'taken' — the pick is already the next ride's goal —, 'none') or
  null. **`js/ui/coach-card.js`** (precached): `coachCopy()`, `readCoachMemory(db)`, `COACH_KV` and
  `createCoachCard(ctx, { after, rideActive, nextGoal, swap, drop })`, which builds, places, swaps and drops the
  `.coach` card; `ride-home.js` only hooks it in — rendered with the 1.1 cards (`renderCards`, and once the rides are
  loaded), placed after them (`after: cards.backup ?? cards.recap ?? cardsAnchor()`), moved with them (`moveCards`),
  handing the focus on with ride-home's own `swapEl` / `dropCard` — so it follows D16's placement rule. "Ride this" =
  `ctx.setGoal(workoutGoal(workout))` (the recorder takes it and `goals.ride` is saved) + a toast; "Not today" =
  `kv 'coachHiddenDay'` = the local day as 'YYYY-MM-DD', a per-device record like D16's, never in a backup. No setting,
  no new browser API. **Shared fix (D20):** a workout started by saving `goals.ride` straight into settings never
  reached the next ride once a Today chip or the goal sheet had set a goal in the same page life — `recorder.setGoal()`
  while idle keeps a next-ride goal of its own, and that one won at ride start. `saveSettings()` in `js/app.js` now
  hands a `goals.ride` patch to `recorder.setGoal()` while no ride is riding or paused (the pure
  `patchSetsNextGoal(patch, rideActive)`; tests/goal-sync.test.mjs), before the 'settings' event, so every 1.3 start
  works however the goal is saved. UX §4.10, §5.1.1, §7.27, §9.18; CONTRACT_CHANGES §5.5, §9.
- **D24 Race your past self (1.4).** The rider wants to "pick an earlier ride, or your best ride of the same length,
  and see live whether you're ahead or behind". **Setting** `settings.goals.race` = `{ rideId, distanceM }` | null
  (`validateRace()` in `js/core/settings.js`: an id of 1–128 characters; `distanceM` null for "an earlier ride", else
  1–100 km in metres; anything else → null; `patchSettings` replaces it whole), independent of `goals.ride`; it is the
  next ride's only and is cleared once that ride is saved or discarded. **New module boundary:** `js/ride/ghost.js`
  (pure, `tests/ghost.test.mjs`): `movingTrack(streams)` — a ride's distance after each moving second, with the moving
  rule of `metrics.summarize()` (D6: cadence ≥ 1 rpm, else power, else speed), so pauses count for neither side —
  `distanceAt()`, `timeAt()` (the first moving time a distance was reached, interpolated), `cutTrack()` (the best ride
  as far as the line, where it waits), `raceStatus(ghost, mine, race)` (phase racing / stopped / done, `gapM`,
  `gapSec`), `raceResult()` (the record below), the sheet's choices (`raceDistances()`, `recentGhosts()`,
  `canBeGhost()`: never a demo ride, never one without a distance), `splitTimes()` / `splitsEntry()` / `splitsFresh()`
  / `bestOverDistance()` (the fastest earlier ride to 5 / 10 / 20 / 30 km or mi; ties keep the earlier), `armedRace()`
  (a deleted ghost = no race), `LeadTracker` (one line when the lead changes hands: a 10 m margin, not in the first
  minute, at most one a minute, none after the end) and the copy as keys with typed params (`raceChipModel()`,
  `raceResultCopy()`; no English). `js/ui/race.js` (browser): `initRace(ctx)` (app.js, once) follows the recorder — a
  ride becoming active is armed with `goals.race` (a ride taken back by Undo or "Resume ride" with the race it had),
  its ghost read with `ctx.db.rides.get` + `ctx.db.streams.get` (`tests/race.test.mjs` with fakes); every recorder
  `'sample'` may give a lead line (`feedback.say`, which honours Spoken updates and the hidden page, and `#sr-live`);
  `'ride-saved'` (not the `restored` Undo of a deletion), a `'discard'` state and crash recovery's Discard
  (`raceRecoveryDiscarded(ctx)`, app.js) clear `goals.race` when the ride took it from there and it still names that
  race; the used ride's race, lead and end are kept for its comeback (Undo, "Resume ride": same start), and
  `'ride-resumed'` without one ("Resume ride" after a reload) drops the race the ride took from the setting.
  `raceRecordFor(ctx, ride, streams)` — awaited in app.js's save pipeline before `rides.put` — gives the ride record
  `race: { rideId, distanceM, gapM, gapSec, complete }` (a crash-recovery save loads the ghost then). The views only
  add small hooks: Ride home's `raceToday()` (the "Race…" chip at the end of Today's ride's chips, the status line)
  and `openRaceSheet()`; the live view's `createRaceChip(ctx, heroEl)` (in the hero's foot or top row, never a new
  row) and `raceExplainValue()`; the detail view's `raceResultCard()` and the ⋯ menu's `raceThisRide()`. **Best
  times** need the candidates' streams: read one at a time the first time (longest first) and cached per device in
  `kv 'raceSplits'`, `{ v: 1, rides: { [id]: { d, n, s } } }` (summary distance and moving time as the fingerprint,
  split seconds by whole metres), pruned to the rides that exist; not a setting, never in a backup. No new browser
  API. UX §5.1.5, §5.2.4, §5.4.2–5.4.3, §7.28, §8, §9.3.1; CONTRACT_CHANGES §1.1–1.2, §6.1–6.2.
- **D25 Monthly challenge (1.4).** The rider wants a goal per month with bronze, silver and gold ("December: 200 km").
  **4.0.2: it counts the active minutes of every activity** (the rider's yes, 13 Dec 2026), not the kilometres of rides:
  the one measure every kind has, by the weekly goal's rule (`activity.goalSec`, D38), so there is one answer to "what
  counts". **Nothing is stored and there is no setting:** every month's challenge is a pure function of the history, so
  backups, restores, deletions and the pages need nothing new, no shape of a record, the settings or the database
  changes — and past months are worked out in minutes as well, so an earlier medal can change. **Module boundary:
  `js/core/challenge.js`** (pure: no DOM, no clock, no copy; tests/challenge.test.mjs; precached) — `monthStart()` /
  `monthKey()` / `daysLeft()` (local months built from dates, DST-safe), `roundGold()` (average × 1.25 rounded up to 10 /
  25 / 50 while ≤ 100 / ≤ 500 / above, at least 60), `roundTo5()`, `challengeTargets(base)` (silver 75 %, bronze 50 % of
  gold; no base → the 200 / 400 / 600 min starter), `levelOf()`, `nextLevel()`, `monthSeconds(records)` (goal seconds per
  local month and the month of the first record that has any), `monthChallenge(records, monthMs)` (the three months
  before, whole months with Momentum only: the first activity's month is partial and is left out with the ones before
  it; each adds its whole minutes, as shown), `challengeOverview(records, { now })` (this month and the six before it, from the first activity's month on) and
  `activityChallenge(record, records)` (the levels one activity crossed, from the activities of its month that started
  before it — the same answer at any later time). It imports only core.
  **`js/ui/challenge.js`** writes the words and the DOM: `challengeCardModel()` and `challengeCard(ctx, records, now)`
  for Progress (one line in `progress.js`'s card list, right after the weekly goal; the long-press explanation comes from
  the view's own `[data-metric]` handler), `challengeRows()` (Create's rows), `challengeCelebration()` /
  `challengeHeader()` (a ride's summary header in `celebrationModel()`'s shape; it replaces only a streak or plain header
  — PR › goal › weekly goal › challenge › streak › plain — while `insights.celebration()` and the stored
  `ride.achievements` stay as they are), `challengeAchievement()` / `withChallengeCard()` (the strip card after PR, goal
  and weekly goals: `detail.js`, `strength-detail.js`) and `challengeStrip()` (the strip of a walk, a run or a machine
  session: `outdoor-detail.js`, `machine-detail.js`). The medal colours reuse the zone fills Z5 / Z1 / Z4 (no new token).
  No new browser API. UX §5.4.1, §5.4.2, §5.6, §7.29; CONTRACT_CHANGES §5.6.
- **D26 Badges (1.4).** The rider wants "milestones you've earned and the next one to aim for, such as 10, 50 or 100
  rides, 100, 500 or 1,000 km, hours ridden, and streaks". **Nothing is stored:** badges are a pure function of the ride
  history, worked out each time Progress, the Badges page or a summary / ride detail renders, so a deleted, restored,
  merged or recalculated ride, or a change of units, moves them with no migration, no backup field, no setting and no
  kv record. **New module boundary**, three modules, all precached: **`js/ride/badges.js`** (pure, no copy) sits beside
  `insights.js` because it is history maths on the same rules — it imports `isDemoRide`, `localDayKey` and `streak()`
  from `metrics.js`, and `js/core` never imports `js/ride` — with `BADGE_GROUPS` (rides 10–1000, distance 100–10 000 km
  or mi for imperial riders, moving time 10–500 h, streaks 3–100 days, longest ride 30–120 min: 30 badges),
  `STREAK_DAY_SEC` (600, the §7.14 day), `badgeBoard(rides, { units, now })` — one pass over the non-demo rides, oldest
  first: running totals of rides, distance in the rider's unit and moving time, streak days (a day counts once its
  rides reach 10 min; the ride that takes it there extends the run ending the day before), the best single moving time;
  every threshold goes to the ride that crossed it, with that ride's `startedAt`; the next badge per group with its
  progress (the current streak from `metrics.streak()`, grace included); the latest badge — and
  `badgesOfRide(rides, rideId, { units })`. Its streak runs equal `metrics.streak().bestDays` and
  `records().longestStreak` (tested on random histories). **`js/ui/badges.js`**: names, progress lines, `DATE_LOCALE`
  dates and numbers, the models of the page, the Progress card and the summary (header and achievement cards in the
  shapes of `celebrationModel()` / `achievementCards()`), the medal and the Progress card's DOM. **`js/ui/views/badges.js`**:
  the `#/badges` view. **Hooks:** `js/app.js` adds the route (`ROUTES`, `VIEW_MODULES`, `SIMPLE_ROUTES`, `TAB_OF` →
  Progress, `parentHash` → `#/progress`; the active-ride pin covers it); `progress.js` one card after the streaks;
  `detail.js` the badge cards after the stored achievements and the Badge header when the summary's would be Plain.
  `index.html` gains `i-medal` and `i-stopwatch`. No new browser API. UX §5.4.1, §5.4.2, §5.6, §5.6.1, §7.30, §9.9.1,
  §11.1; CONTRACT_CHANGES §5.7, §8.1, §8.6.
- **D27 Year in review (1.4).** The rider wants the year's total km and hours, the best month, the longest ride and the
  longest streak: "2026 so far" until 31 December, "2026 in review" from 1 January. **New pure module
  `js/ride/year-review.js`** (tests/year-review.test.mjs; precached), the history maths beside insights.js: no DOM,
  no clock (`now` is passed), no copy. A year is [1 January 00:00, next 1 January 00:00) in local time
  (`yearBounds()`, `new Date(y, 0, 1)`: DST-safe; years outside 1970–9999 are refused, since `new Date()` reads 0–99
  as 19xx); a ride belongs to the year, month and day it started in; demo rides never count. `yearReview(rides, year,
  { now })` reuses Progress's own sums so the numbers agree everywhere: `rideTotals()` for the totals and each month
  (the Totals table's "This year" column) and `records()` on the year's rides for the longest ride (Records' rule:
  whole seconds, ties → the earlier ride) and the longest ride streak (§7.14, days with ≥ 10 min; days outside the year
  are simply not in the list, so a New Year streak splits); `bestMonth()` = the most distance to the 10 m, then the
  more whole moving seconds, then the earlier month. `reviewYears()` (years with a counted activity of any kind — 4.17.0,
  a ride until then —, newest first, never after this year) and `cardYear()` (January → last year when it has one, else the
  newest year with one) pick the years. 4.17.0: the Totals table adds up every kind's distance, the page of a year with
  rides the rides' alone; a year without one shows every kind's, its activities, and neither chart nor ride highlights.
  **UI:** `js/ui/views/year.js` is both the Progress card's builder (`yearCard(ctx, rides, now)`, the one hook line in
  progress.js, between the streaks and Fitness & form) and the new view of the new route **`#/year`** (`data-route
  "year"`, a simple route in app.js's ROUTES / VIEW_MODULES / SIMPLE_ROUTES, Progress tab current, parent `#/progress`
  for Back, pinned to `#/ride` during a ride like every page but Diagnostics). Its pure `yearCardModel()` /
  `yearPageModel()` write the words (strings.js block "1.4 Year in review"); the year shown is kept in a module-level
  `yearMemory` for the session (the card's tap and the chips set it; never stored, no URL parameter), so Back from a
  ride opened on the page returns to that year. **Chart:** `js/ui/year-chart.js` (`monthChart()`, precached) draws the
  twelve months on charts.js's `shell()` and primitives, which charts.js now also exports (one commented `export { … }`
  line: `shell`, `label`, `textWidth`, `hline`, `topRounded`, `hairline`), so it reads `palette()` at every draw,
  redraws on a `data-theme` change (D18) and scrubs like every §10 chart. CSS: one commented block after Progress's.
  No new setting, no stored data, no new browser API. UX §3.1–3.2, §4.10, §5.6, §7.31, §9.9; CONTRACT_CHANGES §5.8,
  §8.1, §8.4, §8.6.
- **D28 Ride picture to share (1.4).** The rider wants "a summary image of a ride to send by WhatsApp or another app".
  **New module boundary:** `js/ui/ride-picture-layout.js` (pure: no DOM, `tests/ride-picture.test.mjs`) decides what
  goes on the 1080 × 1350 picture and where — `pictureModel(ride, streams, { units })`: the ride's display name,
  `pictureWhen()` (DATE_LOCALE day words with the year, the phone's clock), `pictureStats()` (moving time, distance,
  average power, average heart rate behind the Heart rate card's 60 s gate, calories; est. from `rideEstimates()`),
  `pictureHighlight()` (the summary's `celebrationModel()`, or the "Demo ride" mark), `pictureChart()`
  (`powerColumns()` of the streams' power with ≥ 60 s of it, else `zoneSegments()` of the summary, each with a legend of
  its main zones; the zone bar stands in for a power line without room) and `pictureFileName()` — then `fitText()` /
  `wrapWords()` / `ellipsize()` / `fitSize()` on an injected `measure(text, font)`, and `pictureLayout(model,
  measure)`, which returns draw items (`rect`, `bar`, `text`, `glow`, `logo`, `icon`) in canvas pixels plus every
  block's box. It imports the summary's pure helpers from
  `js/ui/views/detail.js`, so the wording and the est. rule have one source. `js/ui/ride-picture.js` (browser) measures
  with and draws on a 1080 × 1350 canvas, encodes it with `toBlob('image/png')` and hands it over with
  `deliverPicture()`. Both are precached. **Entry points:** `detail.js` adds "Share picture" (`i-image`, new in the
  sprite) as the first row of the summary's share sheet and after Rename in the ride ⋯ menu, and loads
  `ride-picture.js` with `import()` on that tap (4.17.1: on Share in a sheet with a heart-rate switch, off, when the ride has
  one; until then the heart rate was always on the picture): no static import, so no import cycle with the layout module and no cost
  before the first picture. **New browser APIs:** Canvas 2D drawing and PNG encoding (`toBlob`; `createConicGradient`
  for the logo's ring and `letterSpacing` where Chrome has them, plain fallbacks elsewhere; `Path2D` for the sprite
  icons, read from `index.html`'s `<symbol>`s), and Web Share with a file: `navigator.canShare({ files })`, then
  `navigator.share({ files: [new File([png], name, { type: 'image/png' })], title })`. `AbortError` (the rider closed
  the share sheet) is silent; no file sharing, or any other failure → the `<a download>` fallback (an object URL, as the
  TCX and CSV exports) with the toast `picture.saved`. **One fixed look:** `PICTURE_COLORS` are the dark theme's tokens
  whatever `data-theme` says, because the picture is for other people's chats; the test holds them to `css/app.css`
  `:root` and computes their contrast (UX §7.32). Nothing personal is drawn (no profile name, weight, age, FTP or
  device), and nothing is stored: no setting, no ride field, no kv key. UX §5.4.2, §5.4.3, §7.32, §9.7, §11.1;
  CONTRACT_CHANGES §8.7.
- **D29 Floating numbers (1.5, experimental).** The rider wants the ride's numbers in a small window over a
  full-screen video. **New browser APIs: video Picture-in-Picture and canvas capture.** Chrome on Android has no
  Document Picture-in-Picture, so Momentum uses video picture-in-picture everywhere — one path, the same on the phone
  and on a computer (Document PiP on desktop is left out on purpose). **New module boundary:** the pure
  `js/ui/floating.js` (tests/floating.test.mjs) decides what is drawn — `floatSupport()`
  (`document.pictureInPictureEnabled`, `HTMLVideoElement#requestPictureInPicture`, `HTMLCanvasElement#captureStream`),
  `floatMenuRow()`, `floatOrder()` (the moving time, then the ride's frozen hero when it is power, cadence, heart rate
  or distance, else power, then the other three), `floatCells()` / `floatFrame()` (the live screen's formats, est.
  tags, zone tags, tones; a key that changes only when something drawn changes), `floatGeometry()` (480 × 270),
  `fitSize()`, `shouldDraw()` / `checkDue()` (a change at most every 250 ms, a frame at least every second;
  notifications read the ride at most every 250 ms), `floatEnds()`, `bikeStale()`, `floatPalette()` /
  `rootTokenReader()` (the dark tokens of the first `:root` rule defining `--c-bg`, read through the CSSOM, so the
  window keeps the dark style in both themes — like the toast — with no colour in code; with `<html data-zones="cb">`
  the zone tokens of the dark `html[data-zones="cb"]` rule first, so it follows D31's palette; the computed style of `<html>`
  when the stylesheet can't be read) and `drawFloat()` on an injected 2D context. `js/ui/floating-pip.js` (browser;
  nothing at import time) is the thin wrapper: inside the rider's tap on the ride menu's row (marked `data-chooser`,
  so the live view's full screen at the next tap, UX §7.11, leaves the tap's activation to it) it builds the canvas,
  `captureStream()` (no frame rate: a frame per drawing), a muted inline `<video>` playing that stream in a hidden
  `.float-src` holder at the end of `<body>`, waits ≤ 2 s for the first frame (`loadedmetadata`) and calls
  `requestPictureInPicture()` (it needs the tap's transient activation, 5 s in Chrome). It redraws on recorder
  `'sample'` and `'state'`, hub and strap `'data'`, ctx `'settings'` and a 1 s timer — not on timers alone: Chrome
  starves a hidden page's timers (D13 L2) while notifications keep coming and, during a ride, `tickOnBikeData()` (D15)
  turns them into samples. It stops on the end of the ride (recorder state neither riding nor paused),
  `leavepictureinpicture` (the window's close, back-to-tab or expand), the menu's Stop, and `onLockLost()` in
  `js/app.js`; a `pause` from the window's controls is undone (at most every 2 s). Stopping removes every listener and
  the timer, stops the stream's track and removes the holder; a start still running is called off. No setting and
  nothing stored (a floating window only opens from a tap, so there is nothing to remember). Hooks in shared code: the
  row in `openRideMenu()` (`js/ui/live-sheets.js`, after Full screen), the `stopFloating('lock')` line in
  `onLockLost()`, both modules in `sw.js` PRECACHE, the `float.*` strings and one CSS block (`.float-src`,
  `.list-row--na`). What Android does with it is not known yet and is written down in UX §7.33 and Appendix B. UX
  §4.4, §4.10, §5.2.9, §7.33, §8, §9.3; CONTRACT_CHANGES §5.9, §8.6.
- **D31 Colour-blind zone colours (1.5).** The light theme came with "an optional colour-blind palette for the zones"
  (feature 24). **Setting** `settings.display.zoneColors` = `'standard' | 'cb'` (`OPTIONS.zoneColors`; Settings › App ›
  Zone colours, a list sheet like Theme, its row previewing Z1–Z7 with a `.zmix` strip); default `'standard'`, anything
  else → `'standard'` in `mergeSettings`; backups carry it. **Painting:** `applySettings()` in `js/app.js` keeps
  `<html data-zones="standard|cb">` in step — when the settings load (before the router starts) and on every change,
  written only when the value changes — with no localStorage mirror or inline script: the shell shows no zone colour
  before the settings load. **Styles:** `css/app.css` section 1c, verbatim in UX §7.35: `html[data-zones="cb"]` and
  `html[data-theme="light"][data-zones="cb"]` redefine every `--pz*` / `--hz*` token with its `-rgb` and `-on`
  companions, and `--c-no-zone` (it sits under Z1 in the minutes-per-week columns and right after the last zone with
  time in a zone-mix strip, so next to any zone); their specificity (0,1,1) / (0,2,1)
  sits above `:root` / `:root[data-theme="light"]`, so they work under either theme without touching the token blocks.
  The palette is the Okabe–Ito hues in the standard zone order, with lightness steps where a dichromat would merge two
  neighbours. With #0A0C10 text every light-theme fill would be pinned to L* 51–59, too narrow to separate yellow,
  orange and red for deuteranopia, so the light palette puts white text on two deep fills (Z2, Z5): in this palette
  `--zone-on` comes from each zone's `--pz*-on` / `--hz*-on` (twelve mapping rules; the standard palettes keep
  `--c-on-zone`) and `.zone-pill__n` is an outline in the text colour. **Charts:** the `data-theme` MutationObserver of
  `js/ui/charts.js` (D18) also watches `data-zones` (`attributeFilter: ['data-theme', 'data-zones']`), so every live
  chart redraws with the new tokens. Anything else that draws zone colours reads the tokens, never their values, and
  another document that shows them (a picture-in-picture window, say) copies `data-theme` and `data-zones` from the
  main `<html>`. **Check:** `tests/zones.test.mjs` simulates protanopia, deuteranopia and tritanopia at full severity
  (Machado et al. 2009; Viénot et al. 1999 / Brettel et al. 1997, linear sRGB) and holds every pair of neighbours (and
  HR Z3 / Z4, and no zone next to each zone) ≥ 15 ΔE00 apart, plus the §2.3 contrast rules, in both themes; UX §7.35
  prints its tables digit for digit. No new module, no new browser API. UX §2.2, §3.1, §4.3, §5.7, §7.35, §9.10;
  CONTRACT_CHANGES §1.1–1.2, §8.1.
- **D30 Scenic video rides (1.5).** The rider wants "a YouTube cycling video that speeds up and slows down with your
  pedalling" (it needs internet and YouTube may show ads), from any YouTube link. **New external API: the YouTube IFrame
  Player API.** `js/ui/scenic-player.js` (browser, nothing at import time; window, document and YT injectable for tests)
  loads `https://www.youtube.com/iframe_api` with a `<script id="yt-iframe-api">` — only when a live ride has a video,
  once per page, again after a failure; it rejects with code 'offline' when `navigator.onLine` is false (or the script
  fails offline) and 'failed' on a script error or no `onYouTubeIframeAPIReady` within 15 s (a callback already there
  is still called) — and wraps `YT.Player` (host `https://www.youtube-nocookie.com`, the privacy-enhanced mode;
  `controls: 0, disablekb: 1, fs: 0, iv_load_policy: 3, playsinline: 1, rel: 0, mute: 1`, `origin`, `start` after a
  rebuild of the live view) in play / pause / setRate / setVolume / mute / unmute / cue / seek and guarded getters
  (state, rate, rates, time, the undocumented `getVideoData().title` — `title(id)` only while its `video_id` is that
  video, as it lags a `cue()`); a call before onReady, after destroy or that throws does nothing. The Video page gives
  the player itself `PLAYER_TIMEOUT_MS` (30 s) to be ready once the API is there, then shows "YouTube didn't load" (or
  the offline message); a player ready later still plays. YouTube receives what any embedded player sends — the video
  id, the page's origin as the referrer, the player's own traffic — and nothing else: no title look-ups (oEmbed), no
  thumbnails, no ride data. The
  service worker never caches another origin; index.html's boot watchdog ignores the script's failure (it has an id).
  YouTube's embed rules are kept: a player viewport of at least 200 × 200 px (CSS; no room → no player and the video
  waits), nothing drawn over the playing video (toasts and the alert banner move below it), its own ad controls.
  **New module boundary:** `js/ride/scenic.js` (pure, `tests/scenic.test.mjs`): `parseVideoLink()`, the recent list
  (`withVideo`, `withoutVideo`, `withTitle`, `videoListing`), `videoWanted()`, the video speed in both units
  (`refRange`, `refShown`, `refStored`), `rateFor()` / `snapRate()` (the nearest offered rate, a 0.03 hysteresis) /
  `RateGovernor` (at most one change per 2 s, re-sent when the player reports another rate), `pedalling()` /
  `shouldPlay()`, `videoVolume()` (30 % while `speechSynthesis` speaks), `statusOf()`, `ScenicController.step()` (per
  render: play / pause command, rate, volume and status from LiveStats speed, cadence and power, the recorder state and
  pause reason, the page's visibility and the player's state), `hudMetrics()`, `errorKind()` / `messageFor()`.
  `js/ui/scenic.js`: the Today card's "Video…" chip (`videoChip`, `videoChipKey`), the video sheet (`openVideoSheet`, from
  Ride home and from the ride menu) and the live Video page (`createVideoPage`: the screen, the status line, the Sound
  chip, four tiles made by ride-live.js's own `createTile`, the controller fed by the live view's render, a memo that
  keeps the position and the Sound choice through a rebuild of the view during the ride). **Settings** `settings.scenic`
  = `{ videoId, recent, refKmh }` (`validateScenic()`, `isVideoId()`, `SCENIC_LIMITS` in `js/core/settings.js`; `recent`
  is replaced whole by a patch, like any array); backups carry it. **Hooks:** ride-home.js appends the chip to the
  Today card's chip row (its cache key includes `videoChipKey`); ride-live.js puts the Video page first when
  `videoWanted()` (`mainAt` shifts its page indexes; the page's tiles join the view's tile list), calls `video.update()`
  in `render()`, destroys it with the view, and rebuilds itself (`remount`, passed to `createLiveView`) when a settings
  change adds or drops the page; live-sheets.js adds the "Scenic video" row to the ride menu (a dynamic import of
  `js/ui/scenic.js`). UX §3.7, §3.14, §5.1.5–5.1.6, §5.2.9, 5.2.11, §7.34, §9.19; CONTRACT_CHANGES §1.1–1.2.
- **D32 Activities beyond the bike (2.0).** Strength (and from 2.4 timed cardio) records live in the existing `rides`
  store with a `kind`; a record without `kind` is a ride, so every 1.x record and every pinned bike test stays as it
  is. `DB_VERSION` stays 1, the backup schema stays 2 and `SETTINGS_VERSION` stays 2: a version bump is a one-way door
  (a rolled-back 1.5.0 would get `VersionError` and run with no storage). Strength records have id `'s' + startedAt`,
  schema 3, `name: null` for an automatic name, `goal: null`, the sets as the source of truth and a common `summary`
  for cross-kind code (`movingSec` = active time, `workSec` = work time). **New module boundary:** the pure
  `js/core/activity.js` (`kindOf`, `isRide`, `isStrength`, `isDemo`, `counted`, `activeSec`, `goalSec`, `comboKey`,
  `countedFor`; also `isCountedWorkout`, `strengthSetCount`, `streakDayKeys`, `strengthDayKeys` and the `SCOPES` table
  of every number), written by 2.0's S0, is applied inside the pure aggregators, never in view hooks pinned by
  source-text tests, following the build plan's counting table (§3.10; CONTRACT_CHANGES §5.10), which also lists every
  `db.rides.list()` caller with its owner. `goalSec()` follows the rider's answer to R2 (option c, 27 Nov 2026): the
  weekly minutes count a ride's moving time and a workout's work time — rests never count. Guards:
  `metrics.recomputeRide()` leaves other kinds unchanged and both recalculation loops skip them (Settings'
  `recalcAllRides()` since the 2.0 scaffold); the grip clean-up touches rides only; `race.js` and `planRideSaved`
  ignore other kinds; TCX, ride CSV and the ride picture are ride-only. `'ride-saved'`, `'ride-deleted'` and
  `'ride-updated'` stay store-level events for every kind with `kind` in the payload. `db.js checkRide` is kind-aware
  (unknown kinds are kept and counted in all-kinds rows only). A background repair pass rebuilds strength summaries an
  older app's "Recalculate all rides" rewrote; the rollback is rehearsed and has a runbook (build plan §1.8).
- **D33 Your library (2.0).** My equipment (the first-visit chips in 2.0, the details in 2.1), own exercises and
  strength workouts (2.1), challenges and friends' results (2.3) and sessions (2.4) live in one kv record `'library'`
  `{ v: 1, exercises, workouts, combos, challenges, equipment, updatedAt }`, never in settings (an older app's
  `mergeSettings` would drop them). **New module boundary:** the pure `js/core/library.js` (CONTRACT_CHANGES §5.12)
  validates — never throws, a fresh object, unknown keys and `__proto__` dropped, the first item of each id, caps
  50 / 50 / 20 / 40; workouts are validated as strength workouts (D34), while own exercises, combos and challenges are
  kept as plain data until the release that uses them validates them, so an older app that writes its equipment keeps
  a newer app's exercises, sessions and challenges as they are (a release that changes the workout model raises `v`);
  a newer `v` is read with this app's rules and marked `readOnly`, the stored record staying untouched (writes
  refused, a backup copies the stored record) — merges (Restore › Merge: by id, the phone's items
  first and kept, then the file's new ids up to the caps; equipment field by field: kinds, props and weights joined
  (a full weight list keeps the phone's), bands by id with the phone's first; a newer library on either side is not
  merged) and resolves equipment
  (`nearestBand`, `nearestWeight`: the closest, the lighter on a tie). Bands are `b1`…`b8`, mini-bands `m1`…`m6`, with a
  level 1–5 (`BAND_LEVELS`: extra light … extra heavy) and a colour of `BAND_COLOURS` (copy keys `band.level.*`,
  `band.color.*`), never kilograms; dumbbells (≤ 12, 0.5–50 kg) and kettlebells (≤ 8, 2–48 kg) are stored to 0.01 kg so
  pound values survive. Writes go through `ctx.library.update(fn)` (serialized read-modify-write, `libraryBytes()` ≤
  512 KB) and emit `'library'`. Backups add an optional top-level `library` at schema 2, which 1.5.0 ignores while
  still restoring every record; Replace replaces the library only when the file carries one. Bike workouts and the
  plan stay in `settings.training` (D20–D22).
  **The vocabulary (F1):** My equipment's `kinds` and `props` are the catalogue's `EQUIPMENT` and `PROPS` words
  (`js/core/exercises.js`; their names `equip.<kind>` and, inside a line, `equip.short.<kind>`), and a band's colour
  and level are the copy keys `band.color.<colour>` (yellow, red, green, blue, black, purple, orange, grey, pink) and
  `band.level.1`–`5` (Extra light to Extra heavy): a band reads "Red · Medium", never kilograms.
- **D34 Exercises and strength workouts (2.0; completed in 2.1).** **New module boundary:** `js/core/exercises.js`
  holds the catalogue (20 in 2.0, 36 in 2.1, 48 in 2.2, 58 in 2.5) with stable ids (a frozen list in tests), equipment,
  props, areas, pattern, default mode, each-side flag, load kind, default dose, tempo, MET, easier and harder ids and a
  figure id; names, tips and voice forms are copy keys (`ex.<id>.name`, `.cue.1–3`, `.voice`), never stored or shared
  as text. The pure `js/core/strength.js` (CONTRACT_CHANGES §5.11) holds the model — item `{ ex, mode, reps | sec,
  sets, restSec, load, perSide }`, block `{ kind: warmup | main | cooldown, format: circuit | sets | intervals |
  superset, rounds, roundRestSec, items }`, workout `{ id, name, note, lang, source, intensity, blocks, exercises }` —
  and the limits of the build plan §2-A #28 (an optional warm-up, 1–4 main blocks, an optional cool-down; ≤ 12
  exercises a block, ≤ 40 in all; sets 1–10, reps 1–100, time 0:05–10:00, rests 0:00–10:00, rounds 1–20; ≤ 300 work
  steps and ≤ 3 h, the block that crosses a limit keeping the rounds, then the exercises, then the sets that fit),
  with clamp-and-drop validation (an exercise id is checked by its form, so a newer app's exercise keeps its place).
  The format only presets the editor: **one expansion rule** — `expandSteps()` — plays all four: get-ready first, then
  per block, round, exercise, set and side a work step and the item's rest; the rest after a round's last exercise is
  the round rest; a block ends in a 15 s block rest when another block follows (a cool-down too) and in nothing at the
  end; a rest of 0 s is none; each side is two work steps (left, right) with a 5 s switch for a timed set (and for a
  rep set that ends on its own, which lasts reps × tempo + 5 s); a timed work step gets a 3 s lead-in unless a rest
  or a get-ready of ≥ 5 s comes right before it. Loads resolve there (`itemTarget`, `resolveLoads`: a library or plan
  weight hint, or from 4.18.0 what he used in that workout last time (`lastLoads()`), snaps to the rider's nearest
  weight; his own and shared workouts keep theirs; a band id or level becomes
  his band, or the level alone when he lists none) and `prev` (`lastSets()`, D38) fills "Last time". `estimateSec()` =
  get-ready + Σ work (reps × tempo — 3 s a rep when unknown — or seconds, per side) + Σ rests + 5 s per timed side
  switch, shown in whole minutes (UX §5.2's example: 508 s → "About 8 min"); `workoutTotals()` counts each side as a set,
  as each is logged. `js/core/strength-library.js` holds the ten library workouts `st-*` (4 in 2.0), each checked
  against `estimateSec`; `js/core/strength-draft.js` (2.1) is the editor's model. Dumbbell pairs count twice in volume;
  own exercises borrow a catalogue figure. The rules for the rider: UX §7.36.
  **The content (F1):** `js/core/exercises.js` holds the catalogue — 20
  exercises in 2.0 (36 in 2.1, 48 in 2.2, 58 in 2.5) whose ids are the build plan's §8.4 list, frozen per release in
  `tests/exercises.test.mjs` — with equipment, props, areas, pattern, default mode, each-side flag, load kind, a
  default dose and its usual range, a tempo (seconds per rep phase: the figure's cycle, the estimate and rep sets that
  end on their own), a MET from the 2011 Compendium of Physical Activities (its code beside each value; kcal from it is
  always "est."), easier and harder ids (a later batch's id shows once it exists) and a figure id, which is the
  exercise's own id and the figure helpers' pose id. Names, three tips (≤ 70 characters each) and the spoken plural are
  copy keys (`ex.<id>.name`, `.cue.1–3`, `.voice`), never stored or shared as text, and the search folds accents and
  case in the UI language and sorts with `Intl.Collator`. `js/core/strength-library.js` holds the library workouts
  `st-*` (4 in 2.0: 7-minute circuit, Full body circuit, Core 10, Band upper body; 6 more in 2.1; 2.12's Full stretch
  after a ride, 2.13's Yoga flow and Pilates core, 4.20's Morning mobility), built only from the
  catalogue, named by `sw.<id>.name|note` keys, band exercises carrying band-level hints (1–5) and weight exercises kg
  hints (a pair when each hand holds one), both resolved against My equipment, each minute figure the model's estimate
  (8, 16, 10, 23, 19, 22, 30, 14, 4, 6, 13, 15, 15 and 5 min), checked by the same test. 2.12: each exercise has a kind,
  `styleOf()` — strength, stretch (its pattern), mobility (4.20), yoga or Pilates (listed by id) — and the area chips gain the neck, the
  hips, the knees and the ankles. 2.13.1: "stretch afterwards" — `stretchesAfter()` names 2–3 stretches per strength
  exercise (by id; your own by its areas; a ride `RIDE_AFTER`) and `gatherStretches()` collects them legs first, used by
  the editor's cool-down (strength-draft `stretchSuggestions`, `addStretches`) and a session's last part (combo
  `sessionStretches`, `stretchWorkout`, saved as a workout of yours). 2.13.4: the stretches' and yoga poses' figures
  move from where you begin into the held pose (keys INTO: start, move, the pose 0.4–0.85, back); with a hold's tempo
  (no down, no up) `repTimeline` gets in once and holds (`once`) in the player, the exercise sheet passes no tempo so
  it loops, and `isHold()` reads the tempo first ("Longest hold").
- **D35 The strength engine (2.0).** **New module boundary:** the pure `js/train/strength-run.js` `StrengthRecorder`
  (states idle, running, paused, finished; phases prep, work, rest, switch, await, complete), shaped like `RideRecorder`
  (an `Emitter` with the same outbox, an injected clock, no timers of its own), ticked by app.js every 250 ms (and by a
  strap's notifications, which change nothing below). Its session clock counts wall-clock seconds while running,
  processed one whole second at a time with the D5 cursor; a tap takes effect on the second it falls in and every event
  is stamped on that grid, so a run's result depends on its seconds and its taps only, never on when ticks arrive. It
  plays its own normalized copy of `expandSteps()`'s queue (a get-ready first; a 5 s switch between the sides of every
  per-side set, between rep sides only while rep sets end on their own) with two live options, `autoNext` (Move on by
  itself) and `repSets` (a rep set waits for Done, or ends after reps × tempo + 5 s, as a stretch, mobility, yoga or Pilates one always does: 4.17.0). Rests and timed sets move on by
  themselves (with `autoNext` off a timed set waits at 0:00 for Done, and one after a rest that ran out waits for Start —
  never after the get-ready or a side switch); a timed set
  gets a 3-2-1 lead-in inside it when no countdown of 5 s or more came first; 300 s without a tap on an open rep set
  pauses the workout and counts 120 s. **The away rule:** the engine never starts a work step by itself while the page
  is hidden (`setHidden(true, now)`, called by app.js from its visibility, freeze, resume and pagehide handlers) nor when
  the second that would start it is processed more than 2.5 s late; the step waits in `await` instead (a lead-in that
  ends while away too). While away, get-ready, rests and side switches run on time and a timed set already running ends
  at its planned end, logged with its planned time and marked `away` (it never sets a PR and can be fixed on the waiting
  screen). `setHidden(false, now)` first processes every pending second under the hidden rule: a waiting rep set (Wait
  for Done) then starts from the return, a waiting timed set — or a rep set that ends on its own — needs Start; `'away'`
  reports each spell once. So the outcome does not depend on which ticks a hidden page gets (Chrome's throttled timer, a
  strap, or none when frozen): `tests/strength-rig.mjs` drives all three, and a 200-seed property test with random jitter
  and spells finds the same sets, state and events. Waiting in `await` counts as rest, and 300 s of it pauses the workout
  like an idle rep set. Active time counts each rest up to its plan (with the rider's ±15 s) + 60 s and never counts
  pauses; work time is the done and partial sets' seconds (the weekly minutes, R2). The saved record keeps the clock's
  totals (`strength.totals`), so a summary rebuilt later — on save, in the set editor, by the repair pass — gives the
  numbers the player showed (the per-set formula is the fallback for records without them); 60 min paused emits `'long-pause'`
  at 3600 s and app.js saves (`autoFinished`; the trailing pause is not part of the workout). Skip on a work set drops its
  own rest and can be undone for 6 s; Back redoes the set just done or the previous one, and restarts a timed set more
  than 3 s in. Snapshots (`'momentum-strength'` v1, the queue inside) restore paused: a rest keeps its remaining time, a
  timed set is redone, an open rep set stays open, and the time the app was gone is part of the pause.
  `js/train/strength-cues.js` turns the events and stats into keys and typed params (`sp.say.*` with `.short` / `.min`
  and the seconds a line may take), tones and vibration — a 3-2-1 only before countdowns of 5 s or more and in lead-ins,
  reps never counted aloud, nothing while hidden, nothing whose moment passed more than 2.5 s ago — delivered by
  `js/ui/strength-audio.js` through `workout-audio.js`; `js/train/run-cursor.js` is the pure run cursor (one part in 2.0,
  sessions in 2.4). `RideRecorder` is not touched. Contract: CONTRACT_CHANGES §5.13; behaviour: UX_SPEC §7.37.
- **D36 Live activity plumbing (2.0).** Live strength runs in its own pinned route `#/train` (`views/train.js`, tab
  bar hidden; `views/ride.js` unchanged). `js/app.js` splits `rideActive()` into `rideActive()` (22 bike call sites)
  and `activityActive()` / `liveKind()` (22 call sites: route pin, parent hash, wake lock, unload guard, D13 release,
  hidden ticks, snapshots, recovery, SW-update deferral, full screen), as the build plan's §3.11 classifies them
  (`tests/app-activity.test.mjs` checks each); the pure helpers keep their old boolean inputs as aliases
  (`wantWakeLock`, `releasePlan`, `hiddenSpell`; `tickOnBikeData` stays exported beside `tickOnSensorData`), so the
  1.x tests pass unchanged. The scaffold's router tables (`#/workouts`, `#/workout/<id>`, `#/train`, `TAB_OF`) and the
  pure `pinRoute()`, `activityKind()`, `tabsFor()`, `tabTap()` are used as they are: `redirectFor` and `parentHash`
  get the pin `pinRoute()` decides (`#/ride` or `#/train`), a `#/train` with nothing to play (a stale history entry)
  shows `#/workouts`, and `<html data-player>` is `active` while a workout runs or is paused. A workout always holds
  the screen wake lock, whatever Keep screen on says (a refused one gets its own toast, once per workout); D13 never
  lets go of the strap or the bike during any activity; auto-start is suppressed with reason `'strength'` (pedalling
  next to the bike during a plank never starts a ride, and `startRide()` and every ride restore refuse during a
  workout); the update toast waits until the workout is saved or gone — not merely finished, its save still on its
  way, and never over the first save's own toast (a Reload tapped mid-workout says so, and the toast comes back at its
  end). **The away rule's page side** (D35): app.js tells the engine `setHidden(hidden, now)` from its
  visibilitychange handler (first thing, both ways), freeze and pagehide (hidden), resume and pageshow (the page's own
  visibility: a tab unfrozen in the background is still away) — through the exported `strengthPlumbing()` and
  `awayFor()`; the 250 ms tick and, while hidden, every bike or strap notification (`tickOnSensorData`) tick the live
  activity, so the engine hears "hidden" before any hidden tick and "visible" before the seconds of the return, and
  the outcome is the same with Chrome's throttled timer, a strap's ticks or none. Strap readings go to the engine's
  `ingestHr`. Snapshots: `kv 'activeStrength'` = `{ ...strength.snapshot(), cues: strengthCues.state() }` every 5 s
  and at once on a step, a set, an away, a pause, hidden, freeze and pagehide, on the ride's write chain. Crash
  recovery chains ride → strength (→ combo in 2.4): "Pick up where you left off?" — Resume workout (paused, on the
  player; not after 6 h) · Save workout · Discard. `persistStrength()` completes the record (the summary derived again
  by `summarizeStrength` with the rider's profile as it is at the save; the strap as `device`; `sources`),
  adds `strengthAchievements` and the all-kinds `week` / `streak` achievements, saves, clears `activeStrength`, emits
  `'ride-saved' { id, ride, kind: 'strength' }` (a ride's now carries `kind: 'ride'`) and opens the summary; a failed
  save puts the workout back on the player, paused, with Try again · Not now. A ride's PRs and goal count rides only,
  its week and streak every kind; `refreshRecords()` keeps the records and live bests to rides; `weekBaseSec()` sums
  `activity.goalSec()`. **New module boundary:** one `TrainController` (`js/ui/train-controller.js`, `ctx.train`)
  starts every strength workout as a one-part run — `start({ workout, from })` inside the Start tap: refused during
  any activity, audio unlocked, full screen when set, the engine loaded with My equipment, `settings.strength`,
  `lastSets()`, `lastLoads()` (4.18.0; the workout page and a copy read it as `ctx.train.lastLoads(id)`) and the
  rider's profile (a strap's live zone) — and saves it 1.2 s after its last step (the player's
  "Workout done"; the same when a workout put back on its "Workout done" by crash recovery or a failed save is
  resumed, since the engine says `'complete'` once), on `finish()` (Hold to finish, Finish and save) and after 60 min
  paused (a workout with no done set is then discarded with a word), discards it
  with a 10 s Undo, and restores it (`restore(snap)`, the recovery sheet `askRecovery(snap)`); the player calls
  `ctx.train.finish()` and `ctx.train.discard()`, never the engine's own, so every end is saved or undoable. app.js
  feeds every engine event and every tick's stats to the pure `StrengthCues`, as it feeds the recorder's to the
  `CueEngine`; `startStrengthFeedback()` (`js/ui/strength-audio.js`, wired once) only delivers them. `ctx.library` is a
  serialized read-modify-write store over `kv 'library'` (validated, ≤ 512 KB, read-only when a newer app saved it)
  that emits `'library'`; `ctx.activity()` names the live kind; `ctx.strength` is the engine. The Back-guard helpers
  move to `js/ui/back-guard.js` (re-exported by `ride-live.js`, whose live ride keeps its own guard steps), with
  `createBackGuard({ href, onBack })` for the player: `arm()` while the workout is live, `release()` when it stops on
  the player (its `{ trainGuard }` entry comes off), `dispose()` at unmount. `?fast=<n>` (dev hosts only, 2–20; checks
  use 10) runs the engine's clock n times faster for headless checks. The repair pass (`repairStrengthRecords`) runs in
  the background after `cleanSavedGripHr()` and again after a restore, which also reloads the library; like the grip
  clean-up it stops in a window that lost the one-window lock.
- **D37 Exercise figures (2.0; optional art 2.5).** Every exercise is illustrated by our own animated SVG figure. **New
  module boundary:** the pure `js/figure/rig.js` (forward kinematics, two-bone IK, pins, periodic monotone cubic keys,
  tapered capsule paths, props; the prototype's, its pose format `PoseDef` frozen at the 2.0 scaffold) and the pose
  files under `js/figure/` (one per figure helper, each a frozen array of definitions, registered by
  `js/figure/poses.js`; a figure's id is its exercise's id), drawn by `js/ui/figure.js` in theme tokens (body
  `--c-fig`, far limbs `--c-fig-far`, a knockout in `--c-stage`, prime movers and equipment in the brand gradient,
  props in a quiet `--c-outline` tint; no text, no arrows). The rig draws side views (the prototype's 3/4-ish
  mannequin, byte-identical since the scaffold) and, from 2.0, **front views** (frontal-plane angles mirrored per
  side, `fwd` tilting a segment toward the viewer, drawn foreshortened) and a **torso twist** that foreshortens the
  shoulder line (side view: it opens toward the chest's facing, for world's greatest stretch, Russian twist and
  bicycle crunch; front view: it narrows), with three new props (chair, wall, bench). `keyPhases()` reads a figure's
  start pose (key 0, what a rest shows), its end pose and whether its first move is the tempo's `down` or `up`, so
  the player plays one cycle per rep at the exercise's tempo (`down + up + hold` seconds, the hold at the end pose),
  holds stay still, ≤ 30 fps, one moving figure at a time (the one drawn on top, last in document order: a sheet's
  figure over the player's, even when a set starts under the sheet), and stops when the page is hidden or the figure
  off-screen; start and end side by side under reduced motion or `display.figures: 'still'`. Form checks per pose
  live in tests (`tests/figure-checks.mjs`, the harness, and one `tests/figure-checks-<pack>.mjs` per helper);
  `dev/figure-lab.html` is the authoring page (contact sheet in
  both themes, scrub bar, live checks, the Gemini pilot's pose guides). Budget: the plan's "rig ≤ 24 KB raw" was the
  prototype's size; with the front view and the twist the rig is 38 KB raw (27 KB without comments), 13.6 KB gzip,
  and the rig, the screen module and the five prototyped figures 22 KB gzip; at ≈ 0.4 KB gzip a figure, all 58 will
  be ≈ 44 KB gzip (≈ 1.6 % of the shell) rather than the plan's ≈ 20 KB. Each definition stays ≤ 1 KB (2.1: the burpee's four phases alone may use 1,400 characters), and
  `tests/figure.test.mjs` holds the rig to 15 KB gzip and the screen module to 8.5 KB (4.22; 7 before the person, D87). ExerciseDB, Gym visual, DAREBEE,
  free-exercise-db images and Lottie are not used. An
  optional Gemini art set (start and end WebP frames cross-faded) may replace the drawing per exercise after a pilot
  the rider approves; it is served from its own cache `momentum-art-<v>` (with `assets/art/` out of the shell's
  runtime cache), never precached, and credited in About.
- **D38 Strength in the log, goals and progress (2.0; strength days 2.1).** The weekly minutes count what R2 decided
  (27 Nov 2026, option c): a ride's moving time plus a workout's work time (`activity.goalSec`), never its rests; the
  day streak counts a day with ≥ 10 min of that time, a day's records summed, or a counted workout (a non-demo strength
  record with ≥ 3 done sets, any pattern), and the goal streak, the longest streak (Records, the year page) and the
  streak badges follow the same days; training load and form (with their 28-day baseline), time and calories count
  every kind; ride counts, distance, power, eFTP, live bests and their 3-ride gate, the Records card and ride PRs, the
  races, bike plans, the non-streak badges, TCX and CSV and every recalculation count rides only (until 4.0.1 the monthly
  challenge too: it counted km; since 4.0.2 it adds up the weekly minutes' time, D25); demo records never count and an unknown kind only in the all-kinds rows (through
  `summary.movingSec`, `kcal`, `load`) — the table of the build plan §3.10, UX §7.38. The rules are applied inside the
  pure aggregators (`insights` weekProgress, streak, records, achievements, dailyLoad / recordLoad, rideTotals /
  periodTotals; `badges`, `year-review`, `coach`, `ghost`, `challenge`, `plans`, `home-cards`), which take every
  record, so a list of rides gives exactly the 1.x numbers and no view hook pinned by a source-text test changes; the
  totals add `activities` (a session once), `workouts`, `sets`, `reps`, `volumeKg`, `rideSec`, `goalSec` and
  `strengthGoalSec` (the chart's segment), `streak()` adds `withWorkouts` (the zero lines' "Ride or work out today")
  and a day of `weekProgress()` its `workout` mark. The strength summary is derived by `js/train/strength-summary.js`
  (MET × weight × active hours, or Keytel from a strap, always "est."; load from the rider's effort rating as
  session-RPE `100 × h × (RPE/10)²`, else estimated from the workout's intensity, `loadSource 'est'`). PRs are keyed
  `ex:<id>:reps|hold|kg|band` (strictly greater, ties keep the earlier, demo and away sets never), achievements are
  attached at save (`insights.achievements()` gives a workout its week and streak ones, `strengthAchievements()` its
  exercise PRs), and `lastSets()` gives "last time" values to the player, the editor and the summary. The summary is
  saved first, then asks "How did it feel?". History gets kind rows, All · Rides · Workouts chips and calendar marks by
  shape; Progress gets a strength segment in Minutes per week and Workouts and Reps rows in Totals. **The log screens
  (H10):** `views/detail.js` hands every non-ride record, with its streams and the history, to
  `views/strength-detail.js` (summary and detail; pure helpers for every shown value, tests/strength-log.test.mjs); a
  rating rebuilds only the load with `summarizeStrength(record, { rpe })` (a cleared rating gives back the `'est'` load),
  the set editor derives the summary again with the profile and the streams and re-runs `strengthAchievements()`
  (keeping the week and streak achievements); a ride's insight and "Apply to earlier rides" stay rides only. History
  keeps its filter in the route (`#/history?type=rides|workouts`), counts the month card and the week header through
  `rideTotals()` (`activities`, `workouts`, `reps`) and restores the library through `db.restoredLibrary()` and
  `ctx.library.update()`, never writing back a newer one; Progress's chart weeks are `goalSec` (the ring's minutes)
  split into `zoneSecs`, `noZoneSecs` and `strengthGoalSec` (the hatch, `charts.volume()`), its bike cards' "Ride 3
  times" gate counts rides, and `js/ui/strength-cards.js` draws the strength card after Totals. No copy attributes
  the mixed weekly minutes to WHO; WHO is cited for what it says (150–300 minutes of moderate aerobic activity,
  strength on 2 or more days). Backups carry everything: records of every kind and the library, at schema 2, which
  1.5.0 restores (tests/backup-compat.test.mjs runs 1.5.0's own code); the repair pass (`js/data/strength-repair.js`)
  rebuilds a workout summary an older app's "Recalculate all rides" rewrote. **2.1:** `goals.strengthDays` (0–7,
  default 2, shown once a strength record exists, 0 = off) with the strength-day rule of the build plan §2-A #31; the
  week card and Progress show it ("Strength · 1 of 2 days"). The setting is in place since the 2.1 scaffold
  (`js/core/settings.js`, CONTRACT_CHANGES §1.7). **2.1 amendment (H7) — new module boundary:**
  `js/train/strength-week.js`, pure (no DOM, no clock, no copy), built on `activity.strengthDayKeys`, which keeps the
  rule and its numbers (`COUNTING.strengthDaySets`, `NON_STRENGTH_PATTERNS`, `DONE_STATUSES`): a strength day is a local
  day whose non-demo strength records hold, added up, ≥ 3 done sets of exercises whose pattern — an own exercise's as
  copied into the record, else the catalogue's; an unknown one counts — is not stretch or cardio (4.19.0, D84: or a day
  with strength added by hand of at least 10 minutes, `COUNTING.streakDaySec`). It exports
  `STRENGTH_DAY_RULE`, `isStrengthDay(dayRecords)`, `strengthDaysThisWeek(records, { now, goal })` → `{ days, goal,
  met, dayKeys }` over the ride week (`insights.isoWeekStart`: Monday to Sunday, local, DST-safe; records started after
  `now` left out; never `met` with the goal off), `strengthGoalShown(records, goal)` (a goal above 0 and a non-demo
  strength record or, 4.19.0, strength added by hand: the rule of the week card, Progress and the summary — Settings › Goals' row shows once a strength
  workout exists whatever the goal, so Off stays reachable) and `reachedStrengthGoal(records, record, { goal })`: the
  record's own week as it stood when the record started (the records started before it, a tie on the start to the
  smaller id, and the record as passed rather than its stored copy) has the goal with it and one day fewer without it.
  A goal is read as Settings validates it (a whole 0–7, else 2). **The screens:** the week card's line is
  `weekModel().strength` in `views/ride-home.js` (under the week's own lines, compact card too) and Progress's
  `strengthGoalLine()` in `views/progress.js` (4.17.0: "1/2" beside a dumbbell, these words for screen readers): "Strength · 1 of 2 days", met "Strength
  · 2 of 2 days · done"; a long-press on either opens `explain('counting')`, "How workouts count" (the weekly
  minutes, the counted workout that keeps the day streak, the strength day, WHO's 2 days), which the Workouts tab's ⋯
  row opens too. The summary model (`views/strength-detail.js`) takes `strengthGoal` — what `reachedStrengthGoal`
  answers from the history the page already holds, never stored, so a restore, a deletion or the set editor changes it
  — into `strengthCelebration()` (priority 3a, after the weekly goal and before a streak: "STRENGTH GOAL · 2 of 2 days
  · Done with 3 days to spare") and `strengthAchCards()` (its card, whatever wins the header): once a week, and the
  same when the summary opens again. Copy UX §9.25.1; tests `tests/strength-week.test.mjs`.
- **D39 Navigation: the Workouts tab (2.0) and the Settings hub (2.1).** A fifth tab **Workouts** (`#/workouts`,
  between Ride and History, `i-dumbbell`; the scaffold's index.html cells, labels from the `tab.*` keys within a 64 px
  budget, `.tabbar` columns from `--tabs`, a 348 px landscape rail) holds every piece of workout content: the strength
  workouts and the exercises (2.0), the bike library, My bike workouts and the training plans (listed from 2.0 and
  opening today's sheets — the D20 Workouts sheet at a workout's steps, the D21 My workouts sheet, the D22 plan sheet —
  while their Settings rows stayed until 2.1), own workouts (2.1), challenges and "Add a shared workout or challenge"
  (2.3), sessions (2.4). **New module boundary (2.0):** the views `js/ui/views/workouts.js` (the tab; sub-lists
  through `?section=mine | library | exercises | plans`, `&kind=strength | bike`, `?ex=<id>` the exercise sheet over
  any of them) and `js/ui/views/workout.js` (`#/workout/<id>`, the page before you start), the browser modules
  `js/ui/exercise-sheet.js` (`openExerciseSheet(ctx, id, { context })`, also opened by the player) and
  `js/ui/whats-new.js` (Ride home's once-per-release card, and the first visit's "What do you have at home?" chips,
  which write My equipment's `kinds` and `props` through `ctx.library.update(fn)`), and the pure
  `js/ui/workouts-model.js`: rows and their meta, filters, the doses from `itemTarget()`, the estimate from
  `estimateSec()` and the counts from `workoutTotals()`, "last done" and an exercise's records from the stored
  records (strength only, never demo; a set that ended while away is never a record, and the last time is
  `lastSets()`, the player's), all as copy keys with typed params. The catalogue's search is
  `exercises.searchExercises()` — one matcher for the tab and 2.1's picker (4.6: the app's one engine, D69). A workout
  starts only through `ctx.train.start({ workout, from })`, which refuses while another activity runs (the view says
  so). The tab has no primary in 2.0 (2.4's Up next brings it). In 2.0 the workout options live in a sheet (the tab's ⋯
  menu opens it). A tap on the current tab returns from a sub-page or a query to the tab's root (`tabTap()`), and Back
  without history goes to the tab's root (`parentHash()`). **The Settings hub (2.1).** Settings is a hub of nine rows —
  Profile · Goals · Bike rides · Strength · General · Sound, voice & alerts · Bike & heart-rate strap · Backup & data ·
  Help & about (personal → activities → app-wide → devices and data → about), each with a summary line
  (`hubSummaries()`: the page's two or three most telling values; Backup & data's turns into a warning while a backup is
  due) — and each page is `#/settings?section=<key>` of the same view, `views/settings.js` (parseRoute and routeHash
  unchanged; the router mounts the view again for each page). The pages are data: `PAGE_LISTS` holds each page's rows by
  id, in order, with the sub-headings Ride alerts (Interval alerts before 2.11.0) and Heart-rate strap, and the view
  builds a page from it, so the tests check the structure the rider sees: at most 11 rows a page (how many there are: UX §7.40; the Android app's
  General › Health Connect, §11.7; 2.2 adds General › Language; 2.3.1 I use an exercise bike and What's new; 2.10.2
  Share Momentum; 2.11.0 Heart-rate alert; 3.2 General › Activities; 3.4 Strength › Switch sides; 3.6 Strength › − and +
  buttons; 3.7 the Appearance page: Accent colour, with Theme and Zone colours from General; 3.10 the Account page,
  first: Sign in, Sync, Sign out, Delete account, §12; 3.15 Bike rides › Floating numbers, General › Notification
  numbers and, in the app, Home-screen widget, D58; 4.3 in the app General › Also share, D66; 4.9 Goals › Set up my goals, D72; 4.10 the Walkthrough page, D74; 4.14 Account › Health data on the server, D78; General › Reminders, docs/reminders.md; 4.16 in the app General › Shortcuts, §11.7), every row of 1.5 on
  exactly one page except My workouts and Training plan, which moved to the Workouts tab (the Goals page says so for two
  releases), plus Height, Strength days a week (shown once a strength workout exists, whatever the goal, so Off stays
  reachable), Pedalling beat and the Strength page: Rest between sets, Weight steps, My equipment and the Workout
  options sheet's Get ready, Move on by itself, Rep sets and Moving pictures, built from `workoutOptionSpecs()` so both
  places show the same settings in the same words. The page has one rest: an exercise has one rest, after each set and
  before the next exercise (D34), so 2.0's `strength.restMoveSec` stays in the settings without a row until a Sets block
  can hold a rest of its own before the next exercise (the 2.1 integration took out a Rest between exercises row that
  changed nothing). A row lives on the page of the activity it is about. Every settings path and every row's string key
  is unchanged (some texts are new, the build plan §4.13; Full screen gets its own `set.general.fullscreen`, and the
  four 1.x group titles without a page are gone). The 1.x `section` values (`you`, `riding`, `alerts`, `bike`, `strap`,
  `app`) and `open` values (`ftp`, `weight`, `age`, `weekly`; `workouts` → `#/workouts?section=mine`) are aliases kept
  forever (`settingsRoute()`), and the URL stays as it came. `parentHash()` of a page is `#/settings` and of
  `#/diagnostics` `#/settings?section=devices`; a tap on the Settings tab returns from a page to the hub, which gives
  the focus back to that page's row. The update banner sits on the hub, the backup reminder on Backup & data; a page
  loads the records and the storage estimate only when it shows them. The view asks two other 2.1 modules through
  injected defaults (`HUB_DEPS`: H7's `strengthGoalShown()`, H5's `equipmentRowValue()` and `openEquipmentSheet()`), so
  its tests never depend on their answers (UX §5.7, §7.40). **New module boundary (2.1):** `js/ui/controls.js` holds the
  form controls — the number stepper (with a `format` and a `parse` for the m:ss rest and a 0 that reads Off), the
  segmented control, the switch, choice cards, the number field, the debounced save and their pure number helpers, plus
  `parseClockText()`; `views/settings.js` re-exports the 13 under their 1.x names for diagnostics.js and
  the tests, and new code imports them from controls.js. The editor's route `#/edit/<id>` (no tab, the bar hidden, Back
  to its workout page) is in place since the scaffold; the editor itself is D34's.
- **D40 Copy as data (2.0).** The English dictionary moves verbatim to `js/i18n/en.js`; `js/ui/strings.js` becomes the
  engine and re-exports it as `STRINGS`, so its importers and the copy-deck tests are unchanged and UX §9 stays the
  English master. All new code follows the build plan's i18n-ready rules (§1.0): every visible text is a key with its
  UX §9 line; pure modules return keys and typed params, never English; every "{n} …" template has its `.one` twin
  and no sentence holds two counts; numbers only through `format.js` helpers and loads only through `fmtLoad` (never
  a literal "kg" or "lb" in a template: the imperial swap would relabel it unconverted); dates only through the
  `DATE_LOCALE` helpers; voice lines take typed params rendered by `strings.speech()`; records store ids, never names;
  no copy and no `Intl` formatter built at import time; no icon glyphs in copy (● ■ ▲ ★ ✓ ↑ ↓ ✕ are drawn). A dev-only
  pseudo-locale (`?lang=qps` on localhost, 127.0.0.1, [::1], `*.localhost` or `*.test`: `dev/pseudo-locale.js`,
  never precached, loaded by strings.js before the first string is drawn) stretches and marks every displayed string —
  short labels the most, as German does — so text built outside `t()` shows up in headless checks. Copy is added in
  per-package blocks at the end of the `STRINGS` literal, each owning its namespaces (the list at their head), and
  `tests/i18n-keys.test.mjs` refuses a key written twice, a key outside its owner's block and a literal kg / lb in a
  block.
- **D41 Languages (2.2; amends D10).** Momentum speaks English, French (*tu*) and German (*du*). `js/i18n/fr.js` and
  `js/i18n/de.js` hold every key of `en.js` in its order, with the same placeholders, optional parts and bold
  (`tests/i18n.test.mjs`: parity, typography, plurals, fallback). The choice is `settings.language` ('auto' | 'en' |
  'fr' | 'de'; 'auto' = the phone's first language when French or German, else English), mirrored by `js/app.js` in
  localStorage `momentum.lang`; a change to another language reloads the page from `saveSettings()`, after every queued
  settings write (4.0.1: on a phone the reload used to win, and the choice was gone at the next start); `js/i18n/locale.js` reads the mirror synchronously, so `format.js` fixes its locale at
  import (`LANG`, `DATE_LOCALE` 'fr-FR' / 'de-DE', the decimal comma, a no-break space before %) and `strings.js`
  loads the dictionary with a top-level dynamic `import()` before the router starts. Lookup is active language →
  English → key: the dictionary is laid over a frozen copy of the English one; a failed import keeps English. Plurals
  go through `Intl.PluralRules`, made on first use (French: 0 and 1 singular, so a French `.one` writes `{n}`).
  `format.setTranslator()` lets the day words, auto ride names and spoken durations and distances follow the
  language. A language change saves the setting and reloads; Settings refuses it during a ride or a workout. Spoken
  cues pick a voice of the UI language (local voices first); with voices but none in that language, the Language row
  says how to add one. Diagnostics internals and TCX notes stay English. Node (the tests) always runs in English.
- **D42 Heart-rate features (2.11.0).** Once the grip heart rate could be trusted (2.10.6, D19), the rider asked for
  them. **Zone ride:** a zone goal may carry `by: 'hr'` (`validateRideGoal` keeps it; a power zone keeps the 1.x shape
  without `by`). The recorder's band is then `metrics.hrTargetBand(zone, hrZones(maxHr, restHr, method))` in bpm, and
  `#updateTarget` uses this second's heart rate with a margin of 2 % of max HR; a second without a heart rate counts
  nothing and changes no state. On the automatic screen (`display.layout` null) the ride freezes its slots with
  primary 'hr', so heart rate is the hero. `stats().target` is `{ zone, by: 'hr', lowBpm, highBpm }` (no chart band). The live
  chip says bpm under the heart-rate or the power hero ("Waiting for heart rate" without one); the drift toasts say
  bpm (zone 5 has no top, zone 1 no bottom); the goal sheet's Zone tab has Power · Heart rate (heart rate only without
  power on the bike; without an age or a max HR it asks for one); auto names "Light heart-rate ride". **Alert:**
  `settings.alerts.hrOn / hrBpm` (100–220, 160); `HrAlertTracker` alerts once the heart rate stays above the limit for
  5 samples while riding, again only after it came 5 bpm below; played by `deliverAlert` like the interval alerts
  (Alert with), copy `alert.hr.*`. Settings › Sound, voice & alerts › Heart-rate alert (65 rows); the sub-heading is
  now Ride alerts. **Trend:** `js/ride/hr-trend.js` — per ride, from its streams, the seconds with a heart rate (≥ 120),
  their average and the average power in those seconds; the Progress card shows the last 28 days' average, a bar per
  week for 8 weeks, and the effort per heartbeat (power ÷ heart rate, time-weighted) of the last 28 days against the
  28 before (2 rides each; ±2 % is "about the same"). Grip rides work: only seconds with a heart rate count. No card
  without such a ride. UX §7.52, §9.46.
- **D43 Outdoor walks, runs and rides (2.13.0).** The tracking study of 4 Dec 2026 found GPS recording possible in a
  web page only while it is visible: Chrome freezes a hidden page after about a minute and Android limits background
  location to native apps with a foreground service. So the activity records with the screen on and says so.
  **New pure folder `js/outdoor/`** (Node-tested like js/ride): `geo.js` (haversine distance, the sports, GEO_RULES,
  the `GpsTrack` filter — fixes over 35 m accuracy add nothing, a jitter anchor of half the two accuracies clamped to
  3–15 m, jumps over the sport's top speed dropped unless 3 agree —, `Climb` with 5 m hysteresis, `routePath()` for
  the SVG line, `trimRange()` for the 200 m privacy trim), `steps.js` (`StepCounter` on devicemotion magnitude, at
  most 4 steps a second, counted only in runs of 4), `outdoor-recorder.js` (`OutdoorRecorder`: whole seconds since
  the start, a second moving when the last 10 s reached the stop speed or the steps 60 a minute; more than 15 s at once
  is a frozen-page gap whose seconds count when the next fix shows movement, the distance joining the two points
  (4.17.1: so is more than 15 s without a usable fix on a running page, but for the seconds the step counter showed no steps; the
  seconds are shared evenly over the metres, across km marks; a first fix after the gap that is by its own time from before it is left
  out; finished while paused, the record ends where the pause began);
  km or mile splits; kcal from heart rate when it covers half the moving time, else `kcalFromDistance`;
  snapshot / restore; `finish()` → `{ record, streams }`), `outdoor-export.js` (GPX 1.1 with Garmin's
  TrackPointExtension, TCX, `hideEnds` on by default). **The record:** id `'o' + startedAt`, `kind: 'outdoor'`,
  `source: 'gps'`, `outdoor: { v: 1, sport, units, splits[{ n, sec, m, hr, part? }], gaps[{ fromSec, toSec, m,
  moving }] }`, `summary` (movingSec, elapsedSec, distanceM, avgSpeedKmh, maxSpeedKmh, paceSecKm, climbM, avgHr,
  maxHr, kcal, kcalSource, steps, avgCadence), `sources: { hr, steps }`; streams `t, lat, lon, alt, distance, speed,
  hr, cadence` (moving seconds only; empty columns left out). `activity.js`: KINDS gains `'outdoor'`, `isOutdoor`;
  workSec and goalSec count its moving time like timed cardio; every rides-only scope (distance, records, power…)
  leaves it out. **Browser side:** `js/ui/outdoor-run.js` keeps the one live run across view mounts (GPS watch with
  high accuracy, its own screen wake lock, devicemotion, the strap's 'data', a 500 ms tick, kv `activeOutdoor` every
  5 s, on pause, hidden and pagehide; save emits 'ride-saved' with kind 'outdoor'). It is not a liveKind(): app.js's
  `outdoorLive()` pins the router to `#/outdoor` (livePin), holds the strap and bike as an activity does (D13), keeps
  service-worker updates back, and crash recovery restores a run paused on `#/outdoor`. Views: `views/outdoor.js`
  (`#/outdoor`, a SIMPLE_ROUTE with no tab), `views/outdoor-detail.js` (views/detail.js hands it `kind: 'outdoor'`
  records), `js/ui/outdoor-format.js` (names, History's row, pace). No map tiles (no dependency, nothing sent;
  2.13.5 adds them, D44); Strava by file (its OAuth needs a client secret: a later "own Strava key" button can call
  Strava from the page, whose token and upload endpoints allow any origin). UX §7.53, §9.48.
- **D44 The route map (2.13.5; amends D43).** The rider asked for the route on a map, live and after. Still no
  library: `js/outdoor/map-tiles.js` (pure, Node-tested: Web Mercator `project` / `unproject`, `tilesFor()` the
  256 px tiles covering a view, `fitView()` the largest zoom that fits a box, `ProjectedRoute` projecting only the new
  points at a zoom, `pathData()` with pen lifts at gaps and sub-pixel steps skipped) and `js/ui/route-map.js`
  (`createRouteMap(ctx, { mode: 'live'|'static'|'full' })`: a pane of `<img>` tiles and an SVG line placed in world
  pixels from an origin kept until the zoom changes, so a drag only moves the pane by a transform and adds the tiles
  coming into view; pointer drag, two-pointer pinch snapped to a whole zoom at the end, wheel, + / −; live follows
  the latest fix and stops on a drag; static fits the route and opens 'full' in a sheet). Tiles:
  `https://tile.openstreetmap.org/{z}/{x}/{y}.png` with the "© OpenStreetMap" credit, as the OSM tile usage policy
  asks of light use (one rider; the browser sends the page's origin as Referer). The service worker does not touch
  them (cross-origin requests pass through; the browser's HTTP cache keeps them as the server says); nothing is
  prefetched. "Line only" (localStorage `momentum.mapTiles` = 'off') fetches nothing. The live view reads
  `outdoorTrack()` (the recorder's `s.lat` / `s.lon`) and `gpsStatus().fix` (now with lat / lon) at each tick; the
  Numbers · Map choice is `momentum.outdoorView`. If Momentum ever had many riders, the tile host would move to a
  provider with a key (the URL is one constant). UX §7.54, §9.52.
- **D46 Train is the start page; History and Progress are one page (3.0; amends D39).** The rider asked on 8 Dec 2026
  for a relayout now that Momentum is multi-purpose. Three tabs (`TABS`: Train `#/workouts` · Progress `#/progress` ·
  Settings), the same without the bike; `parseRoute('')` and unknown addresses give `#/workouts`, `redirectFor()`
  sends `#/history` to `#/progress` (query kept), `parentHash()` sends the Bike page and tab roots to `#/workouts`.
  Train (`views/workouts.js`) takes Ride home's app-wide cards (`js/ui/hub-cards.js`: what's new, recap, backup
  reminder, install, the week card) and orders the rider's hierarchy: Today → Plans and challenges (this month's
  challenges as rows, `challenge.js` `challengeRows`; friend challenges, `friend-challenge.js` `friendChallengeRows`)
  → Sessions (▶ on each row) → Workouts in two families (Cardio: Bike, Outside; Body: the four `exercises.STYLES`,
  each a page `?section=<kind>` that merges the 2.x Library, Exercises and My workouts of that kind,
  `workouts-model.js` `workoutsOfKind`). Ride home becomes the Bike page (`#/ride`, its tab Train): a top bar, no
  greeting, no Up next. Progress is `views/history.js` with `progress.js` cards at its top (`mountProgressCards`) and
  links to the stats pages (`#/stats?only=<section>`, `progress.js` `STAT_SECTIONS`; the route `stats`). The History
  filter gains Outside (`HISTORY_TYPES` all · rides · outdoor · workouts; Workouts leaves outdoor out). Nothing in the
  data changes. UX §3.5, §7.59, §9.53.
- **D47 Outdoor workouts (3.1).** A walk, run or ride outside in steps (`js/core/outdoor-workouts.js`, pure): a step
  is an effort (five, worded by sport), a time or a distance and at most one target (a heart-rate zone; a pace on foot,
  a speed on a bike). Yours in kv 'library'.outdoor (a new collection, ≤ 30, merged by id on restore); seven ready-made.
  The recorder gains `activeSec` (seconds not paused) as the workout clock; `advanceSteps()` moves the steps with it
  and the distance, logging each step's time and distance; `outdoor-run.js` speaks, chimes and buzzes a new step,
  nudges once per step after 20 s off target, keeps the steps in the snapshot and writes `outdoor.workout` into the
  record. A session's outdoor part may carry `wid`; a plan's WHAT may be `{ type: 'outdoor', id }` (validateWeekItem,
  item value 'o:<id>'; done when an outdoor record followed it that day). Outside records are `js/outdoor/
  outdoor-records.js` (from summaries and splits) on `#/stats?only=outdoor`. 3.1.1: share kind 'o' (share-model.js
  outdoorEnvelope / sharedOutdoorWorkout: a ready-made one by id, yours as name, sport and steps, `myo-` ids guarded),
  and the pool `d.y` of a plan or session envelope (entries `{ t: 'y', i }`, parts `{ t: 'o', …, i }`). UX §7.60, §9.54.
- **D48 Planned days, Do it again, ready-made sessions, Activities, the families' colours (3.2).** The week strips mark
  the days My plans hold something on (`up-next.js` `plannedWeek()`; weekModel's `planned`). Train's Do it again
  (`js/ui/do-again.js`: the last three different activities from the records, started again with one tap). Ready-made
  sessions (`js/core/ready-sessions.js`, 'rs-…' ids, started as they are or copied with `newCombo`). `settings.
  activities` holds every kind (`ACTIVITY_KINDS`: bike, outdoor, strength, stretch, mobility (4.20), yoga, pilates; `activityOn()`), set
  in Settings › General › Activities (66 rows); a kind off leaves Train, the kind chips, Add part and Do it again,
  never the history. One colour per family (cardio: the brand's; body: blue) through `[data-fam]`; History's calendar
  draws an outdoor or timed-cardio day as a disc (`calendarCells().cardio`). UX §7.61, §9.55.
- **D49 Your own training plans (3.3).** The rider asked to edit the 1.3 training plans (D22). Built-in plans stay as
  they are; Edit copies one into a plan of yours, or New training plan starts one. Yours live in kv 'library'
  `rideplans` (a new collection, ≤ 20, merged by id on restore, so backups carry them; `validateRidePlan`): a 'tp-…' id
  (base-36 time, never a built-in's, short enough for the session workout id 'plan-tp-…-w12s7'), a name, 1–12 weeks of
  1–7 rides — `{ kind: 'easy'|'steady', min }` (5–120), `{ kind: 'library', id }` or `{ kind: 'mine', id, min }`
  (settings.training.custom by id; deleted, it rides steady for `min`) — and `from` (the built-in plan copied).
  `planById()` finds them through `setOwnPlanSources()` (getters set once by js/app.js: the library and the settings),
  so planStatus, sessionWorkout, newPlanState, the ride-saved and Skip rules, Ride home's card, Train's plan row and
  Settings › Goals work on them unchanged; `planName()` / `planShortName()` / `planDesc()` give their own name.
  `planShape().perWeek` is the most rides any week has, and `sessionDays()` lays out the sessions week by week (equal
  to `plannedDays()` for the built-in plans). The editor's draft keeps each ride's old session key: `draftToPlan()`
  returns the plan and old key → new key, `stateAfterEdit()` moves the done and skipped marks with their rides (and
  to a copy that takes over the built-in plan you follow), `goalAfterEdit()` the next ride's goal. `steadyWorkout()`
  splits a main part over an hour into equal steps of an hour at most. Links to built-in plans are unchanged. 3.3.1:
  a plan of yours travels as share kind 'p' without `lib` (share-model.js `ridePlanEnvelope` / `sharedRidePlan`):
  `n`, weeks `w` of ['e'|'s', min] · ['l', id] · ['x', i] and your bike workouts in it once each in `x` (as kind 'b'
  writes them); the friend's copy gets a new 'tp-' id and its bike workouts new 'my-' ids. 3.3.0 and older answer
  'version'. UX §7.62, §9.56.
- **D50 Workouts and sessions (3.4).** From the rider's latest circuit and stretches. The player names the side of an
  each-side exercise on its card (strength-live `sideTag`: 'L' | 'R' on a set done one side at a time, 'alt' on one
  played as one set). The pause between two sides is `settings.strength.switchSec` (5 · 10 · 15 · 20 s, default 5 —
  additive, SETTINGS_VERSION stays 2): the expansion writes it into each switch step's `sec`, the engine's options
  carry it (`setOptions({ switchSec })` updates the switches still to come, the snapshot keeps it). After −15 s / +15 s
  the engine's `restKeep()` says whether later rests share this rest's planned length; `keepRest()` gives them (and
  this rest's step) the new length — steps travel in the snapshot, so a resumed workout keeps it. The rest's next-up
  picture is a moving figure (figure.js's one-moving-figure rule: the stage's is paused in a rest) and a button for a
  large one. A finished session shares what was done: a 'ses' result (`x`: `k`, `t`, `ms`, `kc`, `ps` [place 0–7,
  r|w|o, moving s, distance m or null]) on the session's own 's' link; validateDone and the privacy guard check it;
  an older app drops it and offers the session. UX §7.63, §9.57.
- **D51 Train and Create (3.5).** The rider asked for a leaner start page and for the line between starting and making.
  A fourth tab, Create (`#/create`, `views/create.js`), is `views/workouts.js` in its 'make' mode; Train
  (`#/workouts`) is its 'do' mode (`viewModule(mode)`). `TABS` = Train · Create · Progress · Settings; `TAB_OF` puts
  `myplan`, `combo`, `challenge` and `create` under Create and `tabFor(route, query)` a workout's page opened with
  `from=create`; `parentHash` follows. Train's root: the date, one notice (`hub-cards.js` `place: 'train'`: backup,
  else what's new, else install), the week card in numbers (`weekModel()`; 4.17.0: its flame counts `weeks`), Today (`up-next.js`
  `buildToday`; `onPick` tells the page what it shows; 4.17.0: a later day's line opens the thing itself, no longer its plan, D81), Start tiles, session chips and Do it again chips
  (`do-again.js` `chips`). Create's root: + New (an outdoor workout too), ⋯, plans and challenges, sessions, the kinds,
  exercises. A kind's page reads the mode: ▶ rows on Train (4.17.0: and, for the body kinds, one quiet New workout at the end); editor rows, New workout and models (+ opens
  `#/edit/new?kind=strength&from=<id>`) on Create; `?section=outdoor` (SECTIONS) lists the outdoor workouts on
  Create. Last week's recap moved to Progress (`history.js`, `hub-cards.js` `place: 'progress'`). What's new: release
  '3.5', a slim line (`whats-new.js`). Fixes: `workout.js` no longer hands `false` to replaceChildren; `train.js`
  shows `keepOn` only while the screen lock holds. 3.5.1 (K1, G1): the Strength page's `kitLine()` (My equipment,
  `equipmentRowValue`, its sheet) and `onlyMinePill()` replace 2.0's card and the switch row on the kind pages;
  Progress's `SUMMARY_CARDS` = ftpSuggest, goal (the goal card carries a pencil and the streaks' line; `streaks` moved
  to `STAT_SECTIONS.records`; 4.17.0: goal, hrLine — the week in one line, the heart-rate trend in a sentence), `statLinks()` gives each link `icon` and `short` for the grid, and this week's `wkbars`
  went. 3.5.2 (P2, X1): playerModel's `timerLine` (a 'timed' phase: the target and `pl.last`), drawn under the
  countdown (`.sp-timer__line`) while the card's target and last lines stay hidden; + New › Exercise calls
  `openMyExerciseSheet` (the editor) instead of the list. UX §7.64, §9.58.
- **D52 − and + on a timed set (3.6).** The rider, mid-plank, wanted to change the time. The engine's `addWork(sec)`
  mirrors `addRest`: on a timed set counting down (not in its lead-in, not in an EMOM minute) it moves `pos.remaining`
  by `sec` (kept to 1…3600 s) and `phaseSec` with it, so the countdown, its bar and the time left follow; a − with that
  much or less left logs the set as Done early does (`#timedEntry`, the seconds held) and moves on. It remembers the set
  it changed (`#workAdj`, this run only, not in the snapshot): `workKeep()` offers `{ from, to, count }` (later timed
  sets of that exercise planned `from` s) during the set and in the rest right after it (the other side of the set may
  stand between); `keepWork()` gives those steps' `target.sec` the new length, and the set under way too (a set done
  keeps its plan) — the steps travel in the snapshot, the saved workout is untouched. playerModel's `timed` ({ minus,
  plus, keep }, a 'timed' phase) and the rest's `keep`, which asks the set's question (action 'keepWork') when the rest
  has none of its own; both use `adjustSec`, the new `settings.strength.adjustSec` (1–60 s, whole seconds, default 15 —
  additive, SETTINGS_VERSION stays 2; the words `pl.minus` "−{n} s" and `pl.minusAria` with a `.one` form). The
  setting is a Workout options row of a new kind, 'stepper' (controls.js `numStepper`, each step saved), and Settings ›
  Strength's row (68 rows). UX §7.65, §9.59.
- **D53 Appearance: the accent colour (3.7).** The rider asked for an app customisation section with the accent colour
  "and more if you see the need". A tenth Settings page, Appearance (after General), gathers what sets the look: Theme
  and Zone colours, moved from General unchanged, and Accent colour, `settings.display.accent` ('sunset' — the default,
  the colours until now — | 'ocean' | 'violet' | 'mint' | 'lime' | 'graphite'; `OPTIONS.accent`; additive, anything
  else → 'sunset', SETTINGS_VERSION stays 2). The CSS was already all tokens, so an accent is a rule per accent and
  theme in css/app.css section 1d (`:root[data-accent]`, `:root[data-theme="light"][data-accent]`) that swaps the
  brand tokens (stops, solid, triplet, text, soft, wash, glow, words on the gradient) — the token blocks of §2.1 stay
  as they are, Sunset needs no rule — plus the dark toast's, #g-ring's stops in both themes, a dark switch thumb on
  the four light dark-theme tracks, and the swatches. index.html's theme script sets `<html data-accent>` before the
  first paint from the localStorage mirror `momentum.accent` (`ACCENT_KEY`; js/app.js `applyAccent()` keeps both in
  step; Delete all removes it); charts.js redraws on `data-accent` as on `data-theme`. 3.7.1: the share pictures follow both —
  `pictureColors({ theme, accent })` (js/ui/ride-picture-layout.js; PICTURE_COLORS stays the dark Sunset default,
  PICTURE_COLORS_LIGHT the light tokens) from `<html data-theme>` and `data-accent` at share time; the layouts read
  the palette through `withPictureColors()`, the renderer takes it as an argument.
  3.7.2: the zone palette too — `zones: 'cb'` (from `<html data-zones>`) swaps the power and heart-rate fills for the
  colour-blind ones of that theme. General's hub line names the units and the language instead of
  the theme. 69 rows. UX §7.66, §9.60.

- **D54 Weight control.** The rider asked for weight tracking with a real date of birth, height, BMI, graphs and targets,
  on both versions. The weight log is its own record, kv **'weights'** `{ v: 1, updatedAt, entries }` (js/core/weight.js
  `validateWeights`: each entry `{ id, at, kg|null, waistCm|null }`, at least one of the two, ids unique, oldest first, at
  most 5 000; a newer `v` is shown, never written), kept by **js/data/weight-store.js** (`createWeightStore`: get, load,
  update — serialized read-modify-write — emitting **'weights'** `{ weights, prev }`), ctx.weights. Its own store, not
  settings: it grows, and cloud sync takes it as a source (3.11, `weightSource`), its entries one by one by id. js/app.js sets
  `profile.weightKg` from the latest weigh-in on every 'weights' event (`profileWeightFromLog`), so the rest of the app
  keeps reading the profile. The backup carries `weights` when the log has entries (export.js `buildBackup`); a
  restore merges by id or replaces (`restoredWeights`, `writeRestoredWeights`) after the settings. Settings, additive
  (SETTINGS_VERSION stays 2): `profile.birthDate` ('YYYY-MM-DD' or null; `birthYear` follows it, a year alone is kept
  as it is), `profile.lifestyle` ('sit' | 'mixed' | 'feet'), `goals.weight` (`validateWeightGoal`: `{ kg, by: 'date' |
  'rate', date, rateKg, fromKg, fromAt }` or null) and `goals.weighIn` (the reminders' shape). **`ageOn(profile, when)`**
  is the one age rule: the exact age on that day from the date of birth, else the birth-year age; a `when` under 10 000
  is a year (the 1.x callers). effectiveMaxHr, maxHrSource, the recorder, the strength summary, outdoor recording and
  Settings take it at the activity's start. The maths are pure (js/core/weight.js): BMI and the WHO categories, the
  healthy range, the 7-day trend, the pace (least squares over 28 days), the projection, the goal's status and safe
  pace (1 % a week), Mifflin–St Jeor and the week's counted workouts, the waist-to-height bands, the graph's data. The
  page is js/ui/views/weight.js (#/weight, a Progress sub-page), its sheets and unit words js/ui/weight-sheets.js, its
  graph js/ui/weight-chart.js on charts.js's shell; css/weight.css. reminders.js's sheet takes a spec (RIDE_REMINDERS
  or WEIGH_IN). Nothing new on the native side: the date and time fields, the .ics file and the calendar link use what
  §11.6 already lists. UX §7.68, §9.62.
- **D55 Machines: treadmill, rower, cross-trainer (3.13).** The rider wanted machines after the bike: a treadmill,
  then a rower. **Generic by type, not by brand:** FTMS Treadmill Data 0x2ACD, Rower Data 0x2AD1 and Cross Trainer Data
  0x2ACE (js/ble/protocols/ftms.js `parseTreadmillData`, `parseRowerData`, `…ToReading`; a treadmill's pace field is
  one byte or two, decided by the frame's length; a rower's stroke rate is in halves), and for a treadmill without FTMS a
  running footpod's RSC 0x2A53 (protocols/rsc.js, read only). Brand adapters only for closed protocols, none yet; they
  are JS, so one version serves Chrome and the Android app. `MachineConnection` (js/ble/machine.js) is a BleDevice of
  kind 'machine' and of one type ('treadmill' | 'rower' | 'crosstrainer'): requestDevice filters on FTMS (and RSC for a
  treadmill); setup takes the type's data characteristic, else fails with `found` naming what the device sends
  ('rower', 'bike'…) for the page's words; capabilities say what it measures and, for a treadmill, `speedControl` /
  `inclineControl` from the Feature's target bits and the Supported Speed / Inclination ranges, `control` when the
  control point can be written and indicates. The Android bridge needs nothing: Ble.kt reports every primary service and
  js/native/bluetooth.js keeps the ones the page asked for (filters + optionalServices), so FTMS and RSC pass through
  (§11.2, §11.6). **Belt control** (js/ble/ftms-control.js `FtmsControl`): subscribe to the control point's
  indications once, Request Control once per link, then one command at a time, each with its answer (5 s; two
  timeouts in a row switch control off for the link); `stopBelt()` (Stop 0x08 01) is urgent — it cancels what waits and
  goes first. It is the rider's choice per phone, off until switched on (localStorage `momentum.machine.belt`:
  `{ on, topKmh }`, the top speed 3–20 km/h, 10 at first); the app never asks for more than the top speed or the
  machine's range; Pause pauses (else stops) the belt, Finish and Discard stop it first, whatever speed it reads
  (4.17.1: one just started counts down before it moves); Resume never starts it.
  The page shows the target the app asked for; a target the machine reports (Machine Status 0x05 / 0x06) is taken,
  except within 3 s of the app's own ask (its echo: quick taps would step back).
  The machine's status (0x2ADA) tells the page a stop by the user or by the safety key. **Recording**
  (js/machine/machine-recorder.js `MachineRecorder`, pure): one second at a time of wall clock while running, only
  moving seconds stored (treadmill: speed > 0.3 km/h; rower, cross-trainer: strokes or steps or watts); the machine's
  counters (distance, energy, strokes) taken as deltas (a drop is a reset, a jump is capped at 12 m/s), else distance
  from speed and strokes from the rate; climb from incline × distance; kcal the machine's when it counts them, else
  ACSM walking / running for a treadmill (weight, speed, grade), else the work in watts at 24 %; splits per km or mile,
  per 500 m on a rower. Too short to keep: under a minute, or under 100 m when the machine counts metres (a rower
  that sends only strokes and watts is kept after a minute). **The record:** kind 'machine' in the rides store, `id 'm<startedAt>'`, `source` 'machine' |
  'sim' (the demo never counts), `device` { name, protocol }, `machine` { v: 1, type, units, splits, belt: { control,
  topKmh } | null }, `summary` { movingSec, elapsedSec, distanceM, avgSpeedKmh, maxSpeedKmh, paceSecKm, pace500Sec,
  climbM, avgIncline, maxIncline, avgPower, maxPower, avgCadence, maxCadence, strokes, avgHr, maxHr, kcal, kcalSource },
  `sources.hr`; streams t, speed, incline, power, cadence, hr, distance (empty ones left out). js/core/activity.js:
  KINDS gains 'machine', `isMachine`; workSec and goalSec count its moving time as cardio's and outdoor's. History
  lists it under All and Workouts (its own name and icon, cardio on the calendar); its page is views/machine-detail.js
  (#/ride/<id>). **The live session** (js/ui/machine-run.js): one machine and one session across the view's mounts, a
  tick every 500 ms, the screen wake lock, the strap's heart rate first, the snapshot in kv `activeMachine` every 5 s
  and when hidden (recoverMachine() at launch brings it back paused on #/machine); a session starts with Start or by
  itself when the machine moves while #/machine is open, never during a ride, a workout or an outdoor run. app.js:
  route #/machine (no tab), `outdoorLive()` covers a machine session too (it pins #/machine, keeps the strap, blocks a
  reload), the live notification shows it (kind 'machine', with its watts; keepShown). **Demo machines**
  (js/ble/sim-machines.js, pure): `demoBluetooth(type)` is a fake `navigator.bluetooth` with one device whose FTMS
  service sends real frames every second (a treadmill program that runs until the app takes control, a rower's pieces,
  a cross-trainer's steps) and answers the control point as a treadmill does, so the demo walks the real parsers and
  the real control path. Settings › Diagnostics merges the machine's Bluetooth log (lines marked "Machine") with the
  bike's and the strap's, for as long as machine-run.js holds the connection (until Disconnect). Train's Machines tile and Settings › General › Activities' "Machines" switch
  (`activities.machines`, on by default). UX §7.69, §9.63.
- **D56 Pedalling asks what to start (3.14; amends the auto-start rule of §6).** The rider found auto-start too quick —
  a turn of the pedals started a ride — and it started a plain ride when a bike + circuit + stretching session was
  planned. **The recorder** (js/ride/recorder.js, pure; `askFirst`, true in the app, false in the test rig and for
  2.x snapshots' replays): 4 s of pedalling (`askAfterSamples`) while idle raises the question (event 'autostart-ask'
  {since, dueAt}); 10 s (`askWaitSec` + the 4) makes it due ('autostart-due' {since}): the listeners set what to record
  (a goal, a session part), then `confirmAutoStart()` begins the ride at `since`, the first pedalling second, and
  replays the seconds held, so nothing is lost and the ride is the one a 2-s start would have recorded. 3 s without
  pedalling (`askDropSec`), the bike going, Auto-start switched off, a reset or a restored snapshot drop the question
  ('autostart-drop' {reason}); Start ride while asking starts it at `since` too. Not now (`cancelAutoStart()`) is the
  lock-out of a finished ride (no start until 10 s of stillness) and says so: `stats().notNow`, the Ready card's "Not
  recording". A page frozen in the background and catching up (ticks in a burst) ends the same: a 3rd still second
  after due starts the ride there, so a burst and a steady run record identical streams (tests/auto-start-ask). **The
  question** (js/ui/auto-start.js, a bottom sheet without history, opened from app.js `wireAutoStart`): the first
  choice is big and fills over the 6 s left, then starts by itself; the choices, by `startChoices` (pure): the running
  session's bike part when it is next (armed: nothing to set), else today's first plan item — a session whose first
  part is the bike (`ctx.combo.start(combo, { at: since })`, so its part's `partAt` is the ride's first second and
  `partTag` tags it), a bike workout or a ride length (`ctx.setGoal`) when the Bike page's goal is free — else a ride
  with the Bike page's goal; then "Just a ride" and up to 2 other sessions that start with the bike (the one beginning
  with the Bike page's workout first, then the most recent). Big targets, no typing; Not now, the scrim, Back or
  Escape all mean Not now. The ride screen comes when it starts ('autostart' → #/ride, as before). **The Android app**
  needs nothing new: the question is the page's, and the ride it starts is a ride as any, so the screen-off recording
  (§11.5) and the live notification take it from 'state' riding; with the screen off and no one to answer, the
  question starts the first choice after 10 s as the 2-s rule would have.

  **The settings (3.14.1)** came after the rider asked to make it configurable. Settings › Bike rides › Start automatically
  when I pedal became a sheet; it was a switch. It holds three fields of `ride` next to `autoStart`:
  - `autoStartMode`: 'ask' (the above), 'tap' (the question, never due: nothing starts by itself, nor with the screen
    off) or 'start' (due at once: no sheet, the first choice starts);
  - `autoStartSec`: 2–30 s of pedalling before the question, default 4;
  - `autoStartWaitSec`: 3–30 s to answer, default 6.

  `autoStartPlan(ride)` (js/core/settings.js) reads them for the recorder, the sheet, the row's line and the Ready
  card. The recorder reads them when it asks and keeps them for that question; 'autostart-ask' says the mode, and
  dueAt is null for 'tap'. It keeps the last 30 ticks (`LIMITS.autoStartSec.max`), so the ride still begins at the
  first pedalling second. The fields sync as any field of `ride` (§12.3); `askAfterSamples` and `askWaitSec` stay the
  rules' defaults. UX §7.70, §9.64.
- **D57 Activities combined into a session after the fact (3.14).** The rider rode, then did a circuit and stretches
  recorded as a session of two, and wanted the ride in that session. A record's session is its `combo` link {id, index,
  count, name, sid?} (2.4.2), so combining is writing links: js/core/combo.js (pure) `joinOptions(records, record)` —
  the sessions with a part within 6 hours (`JOIN_NEAR_MS`), nearest first, never the running one, its own or a full
  one (8 parts), and the activities on their own within 6 hours (no link, or the last part left of a session);
  `joinPlan(records, { ids, runId | name })` — every part numbered by start time and `count` the parts there are, an
  existing session's name and plan id (`sid`) kept, a new session's id `run-` + its first start in base 36 (one ms on
  while taken); `leavePlan(records, id)` — the link goes, the rest renumbered, one part left is a plain record again.
  js/data/db.js `rides.updateAll(fn)` writes the patches `fn(every record)` returns in one read-write transaction and
  notes each record changed for sync (§12.3), so a joined session is one session on the other devices and offline
  it waits like any edit. js/ui/session-join.js: the sheet (sessions within 6 hours: a tap joins; "New session with…":
  a switch per activity, a name, Make the session), Take out of the session, a toast with Undo (the old links written
  back the same way), and 'ride-updated' { ids, all: true, reason: 'session' } — Progress regroups, the pages reload,
  sync schedules a push, Health Connect is untouched (nothing it holds changed). The rows: Progress's row menu (a
  session's part rows too) and each activity page's ⋯ (combo-run.js `sessionMenuItem`, `sessionMenuRow`). A planned
  session stays done (its `sid` kept); records, streams and summaries are untouched. UX §7.71, §9.64.
- **D58 Your screens your way (3.15).** The rider asked to choose what the ride screen's pages, the app's widget, the
  notifications and the floating numbers show. js/core/screen-config.js (pure) holds the choices and their checks;
  each is a setting, so it syncs field by field like the others (§12.3) and a backup carries it: `display.layout`
  accepts `'none'` in a tile slot (a tile the rider hid: `assignSlots` leaves it empty and never fills it, `swapLayout`
  never swaps a hiding; ride-live.js gives its row's room to the others — an empty tile of 1.0, nothing left for the
  bike to show, keeps its place); `display.tileStart` {metric: mode} — the mode a tile that averages starts each ride
  on (a tap lasts for that ride, stored with its `startedAt`: 2.14.0's taps lasted across rides); `display.pages`
  {off, now, ride, lapsMini, graphWindow, graphLanes, graphZones, lapStats, lapTable} — the pages after Main (hidden
  ones skipped by the pager, the swipe hint only before All numbers) and their numbers, each list the shown items in
  order (null: the usual); `display.float` (null: automatic, else 1–6 numbers; floating.js `floatOrder`,
  `floatGeometry(w, h, n)`); `display.notify` (0–4 numbers; live.js `noteValues`, the live notification's line and
  an alert notification's "Now …" line); `display.widget` (the widget's parts); `goals.remindText` (the workout
  reminder's own words). Every list keeps the shown items in order and the hidden ones in their usual order after
  them (screen-sheets.js `listEditor`: ↑ ↓ and a switch), so one editor serves All numbers, the lap card, the floating
  and the notification numbers. The sheets: Settings › Bike rides › Ride screen (its pages first, then the 1.0
  schematic for Main) and › Floating numbers; Settings › General › Notification numbers and, in the app 1.4.0 on
  (`widgetParts` in hello's features), › Home-screen widget. The outdoor and machine screens have their own tiles
  (views/outdoor.js, views/machine.js) and stay as they are. Chrome has no Document picture-in-picture worth it here:
  it is desktop-only (Chrome 116+), and the rider rides with a phone; the video picture-in-picture both sides share
  stays. UX §7.72.
- **D59 One store for every health tracker (4.0).** The rider asked for water, food, vitamins, fasting and height
  beside the weight: the app becomes the one place for a person's health. The weight log's way (D54), made general:
  **js/data/log-store.js** keeps a log as one kv record `log.<name>` `{ v, updatedAt, entries }`, each entry checked by its
  tracker's own pure `clean(entry)` (js/core/health-logs.js `HEALTH_LOGS`: name, cloud kind, clean, length), oldest
  first, frozen, its object kept while it does not change (an add checks one entry, whatever the log's length); writes
  run one after the other and emit the log's own event `{ [name]: next, prev }`; `put`, `remove` (returns the entry: put it
  back to undo), `update`, `restore`. A log of a newer format is shown and never written. **What could not be read is never
  written over**: when the read at start-up failed, the next change reads the log again first and is refused (`err.code
  'unread'`, told as `loaded`) if that fails too; before, it would have replaced the whole log with the one new entry. The
  weight log and the library (older than 4.0) follow the same rule now, and a session that could not read the settings
  writes none. **js/data/health-stores.js**
  makes them all: `ctx.health.water`, `.food`, `.myfoods`, `.fasts`, `.supplements`, `.doses`, `.people`, `.heights`.
  Days are local days (js/core/day.js: keys 'YYYY-MM-DD', clock changes are one day). Settings: `settings.health.<tracker>`, one
  value each, checked by its tracker's import-free `<tracker>-settings.js`, and `settings.health.tiles` (Today's order
  and what is off). **Sync** (§12.3): an entry per doc, so two devices that log at the same time both keep their entries; the
  backup carries `health` (a log without entries is left out) and Restore merges by id or replaces, and then says that the
  health logs go too. Changes that came from another device say `synced` in their event. The profile follows the rider's own
  latest height (`profileHeightFromLog` on 'heights'), as its weight follows the latest weigh-in; the height before the first
  one is kept in `settings.health.height.kept` and comes back when they are gone. Tests:
  tests/health-base-4-0.test.mjs, tests/cloud-sync.test.mjs. docs/health/README.md is the trackers' contract.
- **D60 Under 18 (4.0).** The height tracker is for teenagers, so children's data and eyes come into the app. `isMinor(settings,
  now)` (js/core/health-age.js, the profile's date of birth, D54's `ageOn`): no calorie goal and no energy estimate (both
  formulas are made for adults and ask too little of a body that grows: a 14-year-old who mostly sits would get about
  1,560 kcal), no "lose weight" wording, no fasting plan longer than a night (12:12), no EFSA level for supplements, water
  by age, no AI (the providers ask for 18 or older), growth charts instead of adult BMI classes. For everyone: numbers inform
  and never scold, calorie goals have a floor, and a plain line sends to a doctor where health decides. Without a date of
  birth the rider counts as an adult, but the AI asks. With only the year, 18 still counts as under 18 (`adultBmi`, the one
  rule for all pages: the birthday may be to come) and the pages offer to give the date (`of18`). **Nothing is worked out
  from a height nobody gave**: setup never asks for one, so the 175 cm of the defaults count only once the rider has typed or
  saved a height (`profile.heightSet`, `knownHeight()`); until then BMI, energy and calorie goals ask for it. Momentum gives
  no medical advice.
- **D61 Today, five tabs, a map of every place (4.0).** The rider asked for a main page that leads to every category, the
  best grouping, everything within two to three taps. **Tabs** (js/app.js `TABS`): Today (`#/today`, the start page
  and where a bare or unknown address goes) · Train (`#/workouts`) · Nutrition (`#/food`; sub-tabs Food, Water,
  Fasting, Vitamins) · Body (`#/weight`; Weight, Measurements (4.7), Height) · Progress. Settings left the bar: the same button at the top right of every
  tab's first page (js/ui/page-head.js `pageHead`), its page with a back arrow; Create is a page of Train (its door says
  "Create" since 4.17.0), `#/create` keeps its address. **js/core/feature-map.js** names every place once — its group, icon, label,
  address — for Today's All features, the sub-tabs (js/ui/sub-tabs.js) and the test of the three-tap rule. **Today**
  (js/ui/views/today.js): Up next with its Start and the week as two short rows (js/ui/up-next.js `where: 'today'`,
  js/ui/hub-cards.js `place: 'today'`), then a tile per tracker (js/ui/tile.js, js/ui/tiles/): the number that matters,
  a line, a bar towards the goal and a round button that logs without leaving the page. The rider chooses the tiles and
  their order; a group stands where its first tile is; a tile with nothing to say for this rider (Height for an adult
  on their own) is not shown. The one-line notices (backup, what's new, install) are Today's. **A tracker's page** is
  js/ui/tracker-view.js `trackerView` with the parts of js/ui/tracker-parts.js, so all read alike: the day, the big ring and
  its quick buttons, the day's log, the last days, what it means, its settings; adding is a sheet, Undo instead of
  "Are you sure?". `#/<tracker>?add=1` opens its add sheet, `?open=settings` its settings (tiles, reminders and widgets
  use them). css/health.css holds the shared styles and each tracker's colour (`.fam-<id>`: `--fam`, `--fam-bg`).
  **Progress › Health** (js/core/health-week.js, js/ui/health-week.js): a week at a glance, a row per tracker used, its
  seven days as dots (reached, partly, nothing, not due), ‹ › to look back, so habits that go together are seen together.
  Food counts the days logged, never the calories: a day over the goal is no failure.
- **D62 The AI coach: the rider's own key, on their device, asked by a tap (4.0).** The rider wanted AI features and offered a
  Google or Claude key. Neither sign-in can be used by another app, an API key can: so each rider brings their own, Claude
  (first choice) or Gemini, and the page talks to that service directly — no server, no bill and no health data for us.
  **js/ai/index.js** is the only door (`ctx.ai`): `ready()`, `meal()`, `label()`, `chat()`, `review()`, `workout()`, errors as
  `err.code`; js/ai/client.js speaks to either service (claude.js, gemini.js), js/ai/prompts.js holds the instructions. The
  key is the kv record `ai`, the chat and the last reviews `aiCoach`: this device only — not in settings, the cloud, a backup,
  a log or an error. **What goes out** is js/core/ai-summary.js `summarize()`, numbers only (the trackers' own goals and
  sums, never a name, a date of birth, a place, or a word the rider typed), shown line by line in "What I send" with a
  switch per part; up to four earlier questions and answers go along, and that page says so. **What comes back is data**: it must fit its schema and possible limits (js/core/ai-schemas.js), is shown
  as plain text, and nothing is saved from it without a tap. Workouts are made from the app's own exercises only
  (js/core/ai-workout.js). Adults only, a monthly limit from our own estimate of the cost, no medical advice. On localhost
  `?ai=mock` answers without a key (dev/ai-mock.js, not in the released app's list). docs/health/coach.md: every
  decision, the terms and prices read, what is not checked yet.
- **D63 The bike is one machine among others (4.0.1).** The rider: the app began as a bike's, its scope is bigger now.
  Two things follow. **The first start** (UX §5.9; a longer one since 4.9, D72) asks nothing about a bike: no demo ride, no
  Connect bike, no "I don't have an exercise bike" (every kind is on, Settings switches it off), no FTP; a
  stored one is left alone. **Machines is one category** (js/ui/machine-tabs.js, UX §7.73): the two pages stay two routes
  and two views — `#/ride` with everything a ride needs, `#/machine` —, because links, the router's pins, plans and
  sessions name them; what the rider sees as one is the tile, the title, the row, the Activities switch and Progress's
  filter. `machinesOf(settings)` is the list, `machinesPlace(settings)` where the tile goes, `machineTabs()` the row (it
  replaces the history entry). `settings.activities` keeps `bike` and `machines` apart, so nothing is migrated and an
  older app reads the same settings; ACTIVITY_ROWS (js/ui/views/settings.js) puts both behind one switch. In the feature
  map they are one entry. `rideTotals()` gains `distanceAll`, every kind's metres, for what adds up a list of all kinds
  (Progress's month and weeks, Monday's recap); `distance` stays the rides' for the ride stats, the year and the badges.
  4.0.2 takes the same step for the monthly challenge, which was the bike's: every activity's minutes (D25).
- **D64 The app reminds by itself, reads barcodes and takes photos (4.1, app 1.5.0).** Three things 4.0 needed and app 1.4.0
  could not do (§11.6). Chrome keeps its way for each; an app before 1.5.0 keeps working as it did, as its hello lists none
  of the features `reminders`, `scan` and `camera`.
  **Reminders by name.** The app held one reminder, the workouts'. Now it keeps any number, each by the page's own name for it:
  `water`, `supplements`, `fast-end`, `fast-start`. *The page decides, the app keeps*: js/ui/phone-reminders.js
  `phoneReminder()` works out from the settings and the logs what one says, when it rings and which page a tap opens, and
  sends it whole, again whenever that changes. *Why*: the rules are in the web code once, for both shells and with tests,
  and a new reminder needs no new APK. *Else*: the rules in Kotlin too, twice the work and an APK for each change.
  **Quiet when there is nothing to remind of.** The app rings with Momentum closed, when no page can decide, so every time
  carries the moment before which it stays quiet, as of the last change: midnight once the day's water is drunk or nothing
  of the list is open at that time, a running fast's goal for the next start. *Else*: always ring; a reminder for what is
  done gets switched off soon.
  **On or off belongs to the phone, the times to the account.** The switch is kept in the app, so a second phone does not
  ring too; the times are settings and lists, and sync. Water is the exception (4.2: the weigh-in and the height too): its
  switch going off also clears the times, as its page then says "Off", so it stops on every phone. Settings or a log that
  could not be read change nothing (`known()`): an empty list must not take the alarms away.
  **The workouts' reminder stays apart**, with its own call, storage and alarm as in 1.4.0, so an update keeps it and an
  older page still finds it.
  **Late, unless Android allows on time.** Android 14 gives apps no exact alarms unless the rider says so. Each reminder then
  has two inexact alarms: one within 10 minutes, and one that also comes while the phone lies still, within the hour. The sheet
  says so and its **Send them on time** opens Android's page for it. Opening the app in between loses none: one that has
  come up to an hour ago and not rung yet stays, unless what it is for is done by then.
  **Barcodes**: Google's code scanner, a screen of Play services with its own camera, opens over the app and hands back the
  number. *Why*: no camera permission, hardly any size, and the app never sees a picture. *Else*: the camera for the page, but
  Android's WebView has no barcode reader; or a reader of our own with the camera permission. The number can always be typed.
  **Photos**: the phone's camera app, opened by the page's own file field; no permission either.
  **Left out** (until 4.3, D66): Health Connect for water, food and height. Water and food need permissions that phones with Health
  Connect on would have to be asked for again, and new words on that screen in three languages: no small addition.
- **D65 The app reminds of the weigh-in and of measuring a height (4.2, web only).** D64's door, used for the first time without
  an APK: app 1.5.0 takes any name, so `weigh-in` and `height` are two more rules in js/ui/phone-reminders.js, and a switch in
  the sheets that were there (`phoneSwitches()`, UX §7.75). Chrome and an older app keep the calendar, and their sheets now say
  what the app can do.
  **The weigh-in** rings on the days and at the time of `goals.weighIn`, quiet until tomorrow once there is a weight with
  today's date; a waist alone is no weigh-in.
  **The height** is the first reminder months away. The app's times look 14 days ahead, so it gets one moment (`at`), and the
  rhythm stays with the page: `settings.health.height.remind` `{ day, time }` is the first one, `nextRemindAt()`
  (js/core/height.js) the next from it, every 3 months on that day of the month (a shorter month: its last day). A time is
  passed over when everyone who grows was measured in the 30 days before it. The page sends the next one whenever it starts;
  a rider who does not open Momentum for 3 months after one has rung gets no second. *Else*: a rhythm in the app, with an APK;
  a tracker opened by nobody for 3 months is not worth it.
  The notification says whose turn it is as little as the calendar event does: no name.
- **D66 Drinks, foods and the rider's height in Health Connect (4.3, app 1.6.0).** The weight log's link (§11.7) for three more
  logs, in js/native/health-logs.js: each change of a log is compared with the log before it, and what is new, changed or gone
  goes after it. *Why a file of its own*: these logs are one kind of store (D59), so one function serves all three; the
  weigh-ins keep theirs, with its rules for scales.
  **Drinks and foods go there only.** Reading would count twice: a glass logged in Momentum and in a watch's app is one
  glass, two glasses logged minutes apart are two, and nothing in the data tells these cases apart. A weigh-in does not have this
  problem, as the same weight twice changes nothing. *Else*: read what one chosen app writes; a setting hardly anyone
  would find, for an app the rider could simply go on using.
  **A food is one record**, with its name and its meal, not one record per meal. *Why*: its id makes a change and a deletion
  simple, and other apps add up a meal by themselves. A nutrient nobody gave stays out (null), as 0 would say there is
  none. Salt goes as sodium (salt ÷ 2.5).
  **The height goes both ways, the rider's own only.** Another person's height never goes: Health Connect holds one
  person's data. One that turns out to be a child's is taken out again. From other apps only the newest one of the last 30
  days is looked at, and taken in two cases: Momentum knows no height yet, or the rider still grows (under 20) and it is
  later than the last one here and at least 0.5 cm different. *Why so strict*: apps mostly share the height typed into
  their profile once, often rounded, and BMI and calories hang on it. *Else*: the newest always wins; then a rounded 180
  would replace a measured 178.4.
  **Asked again, and nothing lost.** Where Health Connect was on before the update, the switch stays on and sends what it did.
  A row under it, *Also share: water, food*, opens Android's question for what is missing; a no takes nothing away. The app
  says what it can ask for (`asks` in `health.status`), so the page offers nothing to an older app and the next kind of
  data needs no new row. *Else*: ask by itself at the first start; a question nobody expects gets a no, and after two
  Android does not show it any more. When that has happened the row says where to allow it.
  **From then on.** What was logged before is not sent, as with rides; changed, it is. Delete all data leaves Health Connect as
  it is, as for rides and weigh-ins. A height typed in Settings › Profile is no measurement with a day, so it is not sent.
- **D67 Film it: an exercise of the rider's own from a video of them (4.4, app 1.7.0).** The rider: the app should make new
  exercises by filming somebody doing one, understand it, animate it and fill in its words and numbers. Until now an own
  exercise (D34) borrowed a catalogue figure; a filmed one has its own.
  **Two halves.** *The movement*: a model finds the joints in each picture, then plain maths makes the figure, all on the
  device. *Words and numbers*: from the catalogue exercise that moves most alike, or, by a tap, from the rider's own AI
  (D62). *Why*: it works without a key, and no video leaves the phone. *Else*: stills to the AI alone, which needs a key and
  can only guess the angles and the pace.
  **New module boundary: js/film/**, pure but for camera.js (the video), tracker.js (the model) and the drawing in stills.js.
  `understand(film)` in index.js is the one call: a film is `{ width, height, frames: [{ t, people, light, points, world }] }`
  with 33 points a picture, and out comes the movement, its pace, reps or a hold, each side and the exercises it looks
  like, or the reason why not. In between: track.js (one steady body: left, right, up and down from the picture, depth from
  the model), reps.js, body.js (which way it stands), build.js and solve.js (the figure), match.js. js/core never imports it.
  Nobody is filmed for a test: dev/film-mock.js turns the 88 catalogue figures into made-up films.
  **A rep is what comes back.** The body leaves a pose, goes somewhere and comes back to that pose, and does so again in the
  same way. Nothing is assumed about speed, breaks or direction, so walking in, lying down before and getting up after fall
  away by themselves. Between two reps the body waits in that pose or does the other side; when it does something else
  there, it was only a part of a longer rep (a flow: arms up, bow, squat, bow, arms up). Reps that are alike are laid over one
  another, and the middle of them is the clean one. *Else*: the best single rep; its wobbles would stay in the figure for
  good. Still for long enough is a hold.
  **A straight arm stays straight** (4.5). An arm that points at the phone looks short, its hand large and far up or down, and
  a little bend of the elbow looks like a lot; the tracker sees only about half of how far it points. The first real video,
  arms swinging in front of the body, therefore came out with bent forearms. Now track.js undoes the perspective, and body.js
  asks for the arm as a whole: the hand is on the line from the phone through its place in the picture, as far from the
  shoulder as the arm is long. One that hardly bends and points well out of the picture becomes one line, which may swing past
  the viewer to the other side. An arm that really bends and an elbow that comes toward the phone cannot always be told
  apart, so the nearest exercise has a say: where it keeps its arms straight a little more bend is let through, where it
  bends them none is. *Else*: believe the points; or straighten every arm, and a punch would lose its elbow.
  **Where the arms cross, one goes over, and it may be the other one's turn next** (4.5, the rider: "i switch which one goes
  over after each rep"). The middle of such reps has both arms level. The depth says nothing, but two arms cannot be in one
  place, so the one that goes over has the higher hand: body.js compares the hands' heights rep by rep, what every rep does
  alike and what every other one does the other way round, and takes only what is clearly more than the film's trembling. The
  figure lifts one hand and lowers the other there, and draws the higher arm over the lower one. Taking turns is one word
  in the movement, `alt: 1`: the loop is two reps, the second with the arms exchanged, while the tempo, the pictures and
  everything that counts stay one rep's. *Else*: two reps as two sets of poses, for which 13 are too few; and an older app
  would refuse it, while this word it only drops, and shows the first rep over and over.
  **The film gives directions, the mannequin keeps its own lengths.** This thigh points there, this heel stays on its spot;
  solve.js finds the pose that fits both best. *Else*: the rider's own proportions; the figures would look like different
  people. No model sees how a back bends, so its curve is guessed from the hips and the head, and the page says so.
  **Stored as numbers.** `move` on the exercise, the format in js/core/moves.js: at most 13 poses, a limb an angle or a spot
  that is held, at most 3,200 characters, about 900 in a link. It also comes from links, backups and the cloud: every
  number has its range, and js/figure/move.js draws it only when the figure solves (nobody under the floor, hands and feet
  within reach). Otherwise the movement goes and the exercise stays. A film is not refused for a hand that dips into the
  floor between two poses: the body goes up by at most 3 units (5 cm) first.
  **`fig` stays a catalogue figure**, the nearest one: older versions of the app and older links read it.
  **The figure's id is made of its numbers** (`mv-…`). Filmed again it is another one, so no old picture can show anywhere;
  the same movement in a copy is one figure. Every place that draws asks `figureOf(exercise)`: the movement the library has
  now, else the copy's own (a shared workout, a deleted exercise), else `fig`. Workouts and past sessions carry copies from
  their own day, so app.js tells `ownMoves()` at every change of the library.
  **An older app on a second device** drops `move` when it saves that exercise, and sync would spread the loss. So a film
  taken away on purpose is `move: null`, and a row without the key comes from an app that does not know it: this device
  keeps its movement and pace and gives them back to the account (`keepFilmed`, `isFilmLost`). *Else*: raise the library's
  version; the older app would then refuse to change anything in it.
  **A link too long** for the limit (8,192 characters) goes without the movements: the workout works, with the nearest figures.
  **The pace is the exercise's own too**: `tempo { down, up, hold }`, up to 10 s a way and 60 s held, for the moving figure, the
  estimate and sets that end on their own. The page calls it There, Hold and Back: which way is down depends on the movement.
  A movement of several parts (a burpee: down, out, in, up) has no one far end to wait at: it keeps the time its parts have.
  Reps of under 2 s follow each other without a rest (4.5), so together the three numbers are as long as they are apart.
  **Who decides what.** Measured: the movement, its pace, reps or seconds, each side. From the nearest exercise, when it is
  really alike (the joints 10 cm apart or less on average): name, movement, areas, dose, equipment, tips. When it is not:
  movement, areas and dose only, marked as not the same, and the movement's word as a name. What the rider chose already is
  never overwritten, and only Save stores anything. An exercise that is saved already brings its words along: a new film
  changes the figure, its pace and the sides and leaves them alone, while the AI, asked for a name and tips, takes their
  place, all but what the rider changed on this visit (4.5.1). *Else*: what was saved counts as chosen for good, as until
  4.5.0; the rider paid for an answer that changed nothing. The name gets a number ("Push-up 2"), because the app has that exercise
  already. *Else*: the same name twice in every list, or an empty field the rider has to fill before they can save. Right and
  left in turn are one loop with both sides; one side alone is an exercise for each side, drawn from the side that works.
  **The app copies, it does not judge.** It never says whether a movement is done well or is safe; the page says that too.
  **The body tracker is Google's** MediaPipe Pose Landmarker, the only code in the app that others wrote; the rider said yes
  to it on 13 December 2026. It finds 33 points of a body in each picture, on the device. *Else*: one of our own is out of
  reach, and an AI sees single pictures only. It has a folder of its own, vendor/mediapipe-pose/, whose README says which
  version, under which licence and what was changed. It comes with the first video somebody chooses, 25 MB, once; the help
  says so before, on a device that does not have it yet. The service worker does not know it.
  **It reported to Google** about once a minute while it ran (the kind of task, its version, how many pictures, how long they
  took; no picture and no point of the body), with no switch for it. Nothing leaves without a tap, so tools/make-tracker.mjs
  takes that part out, which the licence allows. Looked at twice: in the source (tests/film-tracker.test.mjs: no address, no
  way of sending, no clock, and the engine can call nothing that reaches a network), and in the browser, with a rule that
  stops and writes down every outside address: the original reached for Google's log after a minute, our copy not once in 80
  seconds and 1,487 pictures, nor when it was closed, nor while sixteen videos were read.
  **Its files count only when size and checksum are right**, and its code runs from the very bytes that were checked: half a
  file, an empty one (4.3.1) or another version's is asked for again. They stay in a cache of their own, `momentum-film`,
  which js/film/tracker.js keeps and sw.js leaves alone with every release; a second video needs no internet.
  **It looks for two bodies, though one is filmed.** Then it says when somebody else is there, and gives every picture as it
  sees it: asked for one it evens its points out, and its mistakes with them, so that they cannot be put right any more.
  Followed is the largest body, later the one nearest to where it was; somebody who looks less than 60 % as tall is farther
  back and does not count. But then there are no pictures for the AI: only the followed face would be covered. Somebody more
  than about twice as far away as the one who films is not seen at all, not even in the cut-out picture itself; that is why
  the rider sees it first, and the words there say what to look for.
  **What it gets wrong, the maths puts right**, fitted to what it saw of the 88 figures drawn as a clothed person. How far a
  point is from the phone is often 10 to 20 cm off: that direction counts a quarter. A limb behind the body is a guess, a
  fair one: it is used, but it does not say where the floor is or that a hand is planted, and counts less where both sides
  do the same. Left and right change places for up to half a second: they are put back where both sides are seen to jump,
  measured against how fast they were moving, so quick legs stay as they are. It sees a turn a moment early, so a wait under
  0.75 s is none.
  **The graphics chip does the work**, two to three times as fast as the processor, which takes over where the chip cannot.
  Both take the pictures in through WebGL. A browser may take that away in the middle of a video (an app in the background),
  and the tracker then says nothing: it sees nobody any more. So js/film/tracker.js asks for itself after every picture,
  and the video is read again from its start, once, on the processor. A device without WebGL is told that it cannot do this.
  **What stays hard**: quick legs in turn filmed from the side (high knees), where nothing in the points tells which leg is
  which; a body that turns over on the floor; lying on the side, where the figure may come out facing the other way.
  **The video stays on the device.** It is read from the file, shown while it is read, at most 90 s of it, and let go when the
  sheet closes; the points go too. The page says what is so and no more: a phone's camera app may keep its own copy.
  **The AI gets the pictures the rider chooses** (4.5, stills.js): up to nine of one rep, or three of a hold, the body with a
  little room around it and a grey disc, larger than a head, where the face was found. The ones that show the movement best
  are chosen at the start, up to three, of a hold one; at least one has to be. They go side by side as one JPEG: the AI sees
  their order, and it is paid for one. They are shown before anything is sent, with the very lines that go along, and never
  stored. It answers with a name, the kind of movement, equipment, areas, a dose and three tips, checked like every answer
  (js/core/ai-exercise.js), and never touches what was measured. *Why not the whole video's pictures*: what comes before and
  after the movement, such as a hand that starts the camera, was taken for a part of it.
  **They are the very pictures the tracker looked at** (camera.js): while the video is read, every other one with exactly one
  body in it is kept as a small JPEG, in memory and with a key only; the ones to choose from stay as long as the form is open.
  4.4.0 went back in the video for them, and the rider's phone then said "there" and handed over the picture it had, one from
  the start. *Else*: wait longer after the jump; no browser says when the new picture is really there.
  **What the rider writes along** (4.5) is up to 300 characters in a tag of its own (`exerciseTurn`, js/ai/prompts.js): it
  counts more than what the pictures seem to show, and changes none of the rules or the shape of the answer.
  **The camera** is a file field, as for a photo (§11.3): no camera permission, and the phone's own camera app with its
  zoom and its countdown. *Else*: a camera inside the page with a live check of the distance; nicer, but the app would need
  the permission. Once the rider has tried it, that is the first thing to look at again.
  **Measured**, in parts of the body's height, the joints on average over a rep. *Made-up films* of the 88 figures: all give
  an exercise, 0.7 % away from the original in the middle of all, 3.9 % at worst (the burpee); 86 find themselves again, the
  other two their twins. With trembling points, gaps and a body turned 20° away from the camera, 786 of 792 films give one.
  *The real tracker* on the same 88, drawn as a clothed person in a room: all give an exercise, 80 find themselves first and
  86 among the first three; 1.7 % away in the middle of all, 4.6 % or less for nine of ten. Seven are more than 5 % off, two
  of them only because they face the other way. Each number of the pace is 0.2 s off on average, and for one exercise in ten
  one of them is a second off. *Real video files* of that drawn person, read in the browser as the app does it: sixteen,
  upright and lengthwise, one nearly dark, one with somebody farther back: the right exercise first for thirteen, the right
  reason why not for three (two people, nobody, feet out of the picture). *A real person's video*: one, the rider's own, on 14
  December 2026; what it showed to be wrong is what 4.5 puts right. It is not kept, and no number of it is written down.
- **D69 One search for the whole app (4.6, web only).** The rider: "add a search for the exercises, but also for the
  settings and global search for all features/exercise/settings of the app reacheable from everywhere". The app had
  grown to some 25 places, 88 exercises and 80 settings, and only who knew where a thing lives found it.
  **A sheet over the page, not a page.** The magnifier in the head of every page (js/ui/page-head.js: `pageHead`,
  `barActions`), "/" and Ctrl+K open js/ui/search.js over the page the rider is on. *Why*: a sheet has one entry in the
  history, so Back, Escape and Android's key return to exactly where one was, half-typed things and scroll place
  included, and the tabs need no sixth place. *Else*: a route `#/search`; coming back would build the page below anew.
  **Where there is none**: while a ride, a workout, a machine or an outdoor session runs, in the player, in a workout
  that is not saved yet, on the page right after an activity, and before the welcome pages are done. A live activity
  pins its own page, so no result could open, and a search must never hide or end it; what starts by itself meanwhile
  (pedalling) closes an open search and what was opened from it (`keep()`), and so does another page below it (a tapped
  reminder), as a page's own sheets go with their page. Diagnostics, the one other page a ride lets one open, hides its
  magnifier then.
  **One engine, js/core/search.js**, pure. `fold()` makes accents, capitals, œ, ß and the invisible marks of a break
  alike; `fitScore()` says how well typed words fit a thing: its name first, then its other names, then what it is
  about, then its explanation. `search()` asks in steps, and each only where the one before found nothing better: as
  typed (parts, any order, a plural, "pushup"), without the small words of a question, in the other languages, with one
  wrong letter, without a number and its unit, with most of the words. The foods (food-search.js) keep the order they had
  and gain the wrong letter; `searchExercises()` and Settings use the same. *Why rules of our own and no library, index
  file or AI*: it is a few hundred things, 1 to 20 ms a letter on a computer, it works offline, and what is typed stays on
  the device.
  **The words people use** stand in js/core/search-words.js, English, French and German side by side: "dark mode" finds
  Theme, "BMI" Weight, "calories" Food. An exercise gets its words from its body areas, equipment, kind and movement
  (exercise-words.js), so a new one is found by "legs" or "band" without a line. English names are known in every
  language. Each word of a name the rider gave counts as another name: "arm" finds their "Arm circles" before everything
  that trains the arms.
  **The index is read, not written** (js/ui/search-index.js): the places from feature-map.js, the exercises from the
  catalogue and the library, the settings from js/ui/settings-map.js. That file is Settings' own list of pages and rows,
  moved out of views/settings.js (which builds its pages from it) together with each row's name and when it shows. Three
  short lists stand in the index itself, for what is declared nowhere: pages that are no feature, "New …", and the
  trackers' own settings (`?open=`). Tests fail when something of the app is missing, is not the first of its group by
  its own name in each language, leads nowhere, or is called or hidden otherwise on its page than the search says.
  *Else*: a list kept by hand, wrong with the next release.
  **A tap leads to the thing itself.** `#/settings?section=…&row=…` brings the row to the middle of its page, marked for
  a moment and with the focus on its control; `?open=` a tracker's sheet, on `#/ride` the race's or the scenic video's;
  `#/machine?show=…` a machine. An exercise opens over the results, as one looks at several. The router does nothing for
  the address it is at, so the same one again gets `&again=1` (`freshHash()`); since 4.16.1 an address that opens a sheet of a
  tracker or the Bike page is always a new one (D80).
  **The app's rules hold.** Of an activity switched off the page is found, says "Off" and leads to the switch; its
  ready-made workouts are left out and its exercises come last. Under 18 there is no coach, no calorie goal and none of
  the words for losing weight, long fasts or photos of meals (`ADULT_WORDS`; docs/health/README.md §5). What only the
  Android app has is found only there. A setting that another one switches on says so and leads to that one.
  **Order**: the group with the best result first; a page of the app before a setting or an exercise that merely shares
  the word. **Kept**: the ids of the last five results opened, on this device (`momentum.ui`, neither synced nor in a
  backup), never what was typed.
  **The exercise field was there and nobody came across it**: it stood inside the catalogue and the picker. It is now
  the first thing under the head of Train, Create, each kind's page and the catalogue. It is drawn once and never again,
  or the phone's keyboard would close with every letter. While something is typed, rows take the place of the tiles
  (five in sight above the keyboard, not one), every kind is looked through, the page's own first, and Only what I have
  does not count: each row names what it needs. *Else*: keep the filters; then "goblet" finds nothing for who switched
  that on weeks ago.
- **D70 Body measurements, and body fat estimated from them (4.7).** The rider: measure chest, waist and arm, "to determine more
  accurate fat level and bmi". BMI cannot get more accurate, it knows only the weight and the height; so the page says what
  it adds. The user's view, the equation, its sources and every choice: docs/health/measures.md.
  **The log** `measures` (kind `measure`, 5 000 entries): `{ id, at, waistCm, chestCm, armCm, hipsCm, thighCm, calfCm, neckCm }`,
  null where no tape went, at least one value (`cleanMeasure`). Store, cloud sync, backup and restore are D59's.
  **Waists live in two logs and are read as one.** A weigh-in keeps its optional waist (D54): `waistsOf(weights, measures)`
  (js/core/measures.js) puts both in order of time, and the pages, the sheets' pale last value and the coach's summary ask it;
  `latestWaist()` of weight.js is gone, so that nothing reads half of them. *Why not move the old ones*: a Momentum that has
  not been updated on another device still reads and writes the weight log, and a copy would come back as a second waist.
  **Body fat is worked out, never stored** (js/core/body-fat.js): `bodyFat({ profile, weights, measures, now })` gives every
  page the same state — under 18, no waist yet, what is missing, numbers that do not fit together, or the newest estimate
  with its change and the series for the graph. The fat mass of Lee and others (2017), equation 2: waist, weight, height and
  age. One equation always: the one with arm, calf and thigh is hardly better, and changing between two would make jumps that
  no body made. Each waist takes the weigh-in nearest to it within 30 days, the newest one else the current weight.
  **The page** (js/ui/views/measures.js, `#/measures`, UX §7.79) is the Body tab's third; the waist card moved there from the
  Weight page, which keeps one row to it and whose BMI card says what BMI alone cannot (`caseText`). The graph is
  js/ui/weight-chart.js with a mode for one series, the bar of the words `scaleBar()` (js/ui/tracker-parts.js), which the BMI card
  uses too.
  **Under 18** (D60) there is no estimate anywhere, nor later from a waist of that time. *Else*: show it with a warning; but a
  number is what stays in the mind.
  **In the search** (D69) the tape and the waist lead here, no longer to Weight; the words for body fat stand in `ADULT_WORDS`.
  A part of the body alone ("chest", "arm") keeps its exercises first: that is what is asked for more often.
- **D72 The setup: from a few answers to a plan that is ready (4.9).** The rider: "most of the information/goals must be asked for
  new users … after the first screens, all the goals and setting should be ready to go". The user's view, the review of the old
  first start, the table of every goal and the question that fills it, the rules and their sources: docs/health/setup.md; the
  screens: UX §7.81.
  **Answers → person → plan → changes, all pure** (js/core/setup.js). `cleanAnswers()` is the only shape of the answers,
  `personFrom()` works out what they mean (age, level, limits, what is missing), `makePlan()` gives a row for everything that
  would be set, each with `now`, `next`, `on` and a reason, and `setupChanges()` says what saving writes. The pages only show
  the rows. *Why*: the last screen is always worked out anew from the answers, so going back and changing one can never leave an
  old value behind, and a made-up person is a test of three lines. What is only suggested is therefore no answer: `target` has null
  for a goal weight or a pace that nobody tapped, and `targetOf()` fills it in, for its page and for the plan alike. The page comes
  after "Your day", because the pace needs to know how much somebody moves (`paceEats()`).
  **The week** (js/core/setup-week.js) comes from tables: a mix per main goal and number of days, two whole-body workouts whose
  slots take the first exercise allowed, outdoor workouts in steps. What hurts, pregnancy, a gentle plan, age and equipment only
  shorten the lists. `ROUNDS_MAX` caps rounds and sets by level (3 · 4 · 5, two in a gentle plan and for a beginner's first two
  weeks), an AI's workouts included; `strengthWorkout()` fills the time left with more exercises. The result is what the app has
  anyway: own workouts, outdoor workouts and a plan in My plans (js/core/my-plans.js), each through its own check; a workout that is
  there already is used again. *Else*: a kind of "program" of its own, which would need its own editor, its own Up next and its own
  sync.
  **Saving** (js/ui/setup-save.js): the library first, in one update that is taken whole or not at all; then all settings in one
  save; then the logs, each on its own; then the reminders. If the settings cannot be saved the library goes back. An update that
  fills a list of the library to its end changes nothing and the plan says so.
  **What is kept**: `settings.health.setup` (js/core/setup-settings.js; D59's one value per tracker, so synced and in the
  backup) has what no other setting has — the goals in their order, how often, how well known, days, minutes, likes, work, sleep,
  diet, the plan it made (null once a new one was turned down), the weekly goal it worked out (`weekly`, null while the rider's own
  stands), and two yes or no: `gentle`, and `leftOut`, that exercises were left out. Never why, nor which. The draft is the kv
  record `setup`: no sync, no backup; a first start goes on with it for ever, one begun again for 24 hours.
  **The frame** (js/ui/views/setup.js) lies over the app like the old first start and loads only when it is needed: at launch
  for somebody who has not been through it, else on the tap. Back is the browser's: `createStepGuard()` (js/ui/back-guard.js)
  keeps as many entries in the history as there are questions behind. *Why not one entry*: Chrome takes an entry that a page adds
  without a tap for a trap and skips it, so the second Back in a row would leave the app; and the Android app knows nothing but
  the history. The router leaves these entries alone through a reload (`startRouter()`).
  **Who is new**: `settings.onboarded`, as before. It is synced, so a sign-in on the first screen closes the setup by itself when
  the account's copy comes. "Look around first" sets it too, with the basics (`saveBasics()`), so that D60 holds from the start.
  **Existing users** are never asked by themselves: a row in Settings › Goals, the search, one card on Today until it is closed.
  Their row starts off where it would replace something of their own (a weekly goal, active plans, a goal weight); it starts on
  where it protects (no deficit and no fasting in a gentle plan). A weekly goal that still equals `weekly` is the setup's own: it
  goes along with a new week.
  **The second time** `startAnswers()` gives the answers anew from what the app knows, and `weekChanged()` compares with them: the same,
  and the setup's own plan is active → the week row has `stays` and is off. `leftOut` without an answer to the care question makes the
  person `unsure`: no new week by itself, `weekQuestion()` gives null, the card asks. *Why not keep the places that hurt*: they are
  health data in the cloud copy and in every backup for a question of two taps. `planSpares()` checks the running plan against what is
  said now, so a week that strains it does not go on unseen.
  **The AI's week** is one more job behind D62's door (`ctx.ai.week`): `weekQuestion()` makes the lines that are shown and sent,
  js/core/ai-week.js the schema and the check. Only its accepted answer goes into the answers, raw, and is checked again at every
  change, so a day or a limit changed later holds for it too.
  **Blood results** are a tenth log, `labs` (js/core/labs.js; D59), shown on the Vitamins page. Nothing else reads it: no summary
  for the AI, no link, no picture. tests/setup-4-9.test.mjs holds that.
  **New in the trackers**: `settings.health.food.goalOff`, no calorie goal (`dayGoal().off`).
  *Not done*: reading a report from a photo; machines in a plan, which plans cannot hold yet.
- **D73 The phone's strips: four names, and nothing inside the Android app (4.9.1).** The phone check of 4.9.0: in the app every
  page had an empty band above and below, 91 of 648 CSS px together on the rider's Pixel. *Cause*: the app keeps the page
  between the status and navigation bars by its root's padding (§11.1), and from version 136 on the WebView hands the same
  numbers to the page, as `env(safe-area-inset-*)`, which the page's layout adds. *Fixed on both sides.* **The page**:
  css/app.css names the strips (`--safe-top`, `--safe-right`, `--safe-bottom`, `--safe-left`), every stylesheet takes them from
  there and none from env() itself, and `:root[data-shell="android"]` sets them to 0; index.html sets `data-shell` before the
  first paint when `MomentumNative` is there. So every app that is installed already is right with the web release, without a
  new APK. **The app**, from its next APK on: `goEdgeToEdge()` hands on as zero what its padding took. *Why zero and not
  consumed* (Android's guide on insets in a WebView says the same): consumed ones do not reach the WebView, which then keeps
  the numbers it had. *Why both*: either is enough, but the page's covers the apps that are out there, and the app's any page
  that does not know. The keyboard was not counted twice: measured in 4.9.0, the page ends where the keyboard begins.
  tests/app-strips-4-9-1.test.mjs holds both sides.
- **D74 The walkthrough: one table, one overlay, on the real page (4.10).** The rider: after the first start a tour of the most
  important features, "callable at any time" from a button left of Settings on each page, there "a bit more intensive", a hint
  to tap it, and settings for it. *One table*, js/core/tours.js (pure): fifteen pages in the order of the whole tour, each with
  its steps (`id`, `icon`, `at`), and `FIRST_TOUR`, seven steps over three pages. A step is a line there and two texts,
  `tour.<page>.<id>` and `.s`. *One engine*, js/ui/tour.js (loaded when asked for): it shows the real page, scrolls the step's
  element into sight, lights it and puts a bubble beside it (`placeBubble`, pure: right or left where the screen is wide, else
  below, else above). *Why the real page and no pictures*: it is always the app as this person has it, in their colours and
  language, with nothing to redraw when a page changes. **What is not there is skipped**: an element that does not come within
  a moment (nothing logged yet, a tile switched off, an activity off) is left out and the bar counts only the rest; `instead`
  names the step one stands in for. Under 18 the steps marked `adult` and the coach's page are out (D60). **It never traps**:
  Back, ✕ and Esc; every step has a history entry of its own (`createStepGuard`, as the setup), so Back goes one step back and
  from the first one closes. Changing pages replaces that entry's address, so that after the tour Back goes where it went
  before. The page behind is `inert`, the focus is on the bubble's title. A ride, a workout or a page that comes by itself
  closes it, and `canFind()` (D69) says where it may open. **Who sees what**: the first tour starts by itself only after
  the setup has closed in this version (`tour.first: 'due'`, kept, so that a closed app shows it at the next start; `'done'`
  once seen or left). Whoever has the app already gets only the soft glow of the [?], until the first tap and for seven days at
  most (`tour.seen`, `tour.hintFrom`). All of it is `settings.tour` (js/core/tour-settings.js), synced field by field (§12), so
  a second device does not begin again. The [?] stands on the pages that have steps and nowhere else: `tourButton(ctx)` in
  js/ui/page-head.js asks the table. tests/tour-4-10.test.mjs holds pages, words, elements and places.
- **D75 The plans: one file, one gate, a test on this device (4.11).** The rider asked for subscription levels whose features can be
  set, with promotions, partners and codes, and for now without paying: "just a mockup so i can test the app for different plans".
  **The one truth** is config/plans.json: the levels with rank, price and people, every feature with its group, symbol, names and the
  lowest level that has it, `limit` (how many below that level), `always` (never behind a level), `adult` (D60: not shown under 18),
  `soon` (not in the app yet), the trial, the promotions, the partners. js/core/levels.js (pure) reads it for the app, admin/ and the
  website alike: `checkPlans()` says what is wrong in words, `allows()`, `offerFor()` (the lowest price of a promotion and a partner, never
  both), `standing()`, `stepDown()`. An id the file does not have is open, so a new feature is never shut by accident.
  *Why not js/core/plans.js*: those are the training plans.
  **Never behind a level**: own data with its export, import and deletion, safety and the health notes, whatever is running,
  accessibility, privacy. `always` marks them, and checkPlans() refuses a file that moves one.
  **Nobody loses anything.** Without a test `ctx.levels.on` is false, `allows()` says yes to everything, and neither the file nor the
  gate is loaded. After a step down what was made stays and works, also more workouts than Free may have; only new ones wait.
  **The gate** (js/ui/level-gate.js) is one table and one listener, not a question in every view: TARGETS names, for each feature, the
  `data-fk` its buttons have anyway; a click in the capture phase that hits one opens the sheet, a generated stylesheet draws the crowns,
  so whatever a view draws later has them, and `ctx.router.go` covers the addresses that make something new. A new page says it
  itself with `data-feat="friends.videos"`. *Why*: no view knows about levels, so none can forget them, and a level changed in the file needs no
  code. *What it is not*: a lock. It is a page's own script in the reader's hands; real ones are checked on a server (§13).
  **The test** is in localStorage (`momentum.level`), never in the settings, a backup or the cloud: another device is not in a test because
  this one is. `momentum.plans.try` is the whole file admin/ gave this browser; a `storage` event lets an open Momentum follow at once.
  **The shop** (js/shop/index.js) is an interface of five functions, whoever takes the money; today `mock`. The order shows what stores
  and law ask for beside the button: plan, full price, period, renewal, how to end it.
  **admin/** is a page of its own: plain, public, without a secret, because it can change nothing but its own browser and a file that is
  saved by hand and goes through the repository like any other. English only: it is the owner's. `admin/` and `site/` are not the app's:
  sw.js leaves them to the browser, and fetches `config/` from the network first (3 s, then the shell's copy).
  **Links** `#/plan?code=…&ref=…` (`planLink()`, js/core/qr.js draws them) bring a code and a partner's id, kept on the device; nothing
  counts them yet, because that takes a server. UX §7.83, §9.76. tests/plans-4-11, plans-gate-4-11, plans-admin-4-11.
- **D76 Friends (4.12).** The rider: "friends; followed by/follow; share … with (private, my friends, my followers, etc, public),
  all configurable; motivate someone during a workout …; create challenges (privates, close groups, publics); comments/ reactions/
  pictures/ videos". UX §7.84; the server, its set-up and the stores' rules: docs/social/README.md.
  **Nothing by itself.** Every default of sharing by itself is "only me" (`settings.health.social`); a share made by hand opens on
  Friends, because its button says "Share with friends", and leaves only with the tap on Share. Until somebody takes part `ctx.social.mode` is
  `'off'`: no request, no tile, no row on a finished activity. *Else*: friends as a default, as others do; a surprise with one's health.
  **One interface, two sides.** `ctx.social` (js/social/index.js) answers from a demo with made-up people on this device
  (js/social/demo.js: they react, comment and cheer within seconds) or from the server (js/social/server.js). The real side is offered
  once `soc_version` answers; till then the page says "soon". *Why*: the app part can be tried, shown to a store's reviewer and
  published before the server is set up. *Else*: wait for the server, or a page that fails. The demo keeps its own
  choices and leaves nothing behind. A copy on localhost asks no server unless its address names one (`socialCloud`).
  **What is shared is a small card**, made for it (`sessionCard`, `cardOk`; the server's `social.card_ok`), never a log: no field
  exists for weight, food, fasting, vitamins, blood, measurements, pain, pulse or a place. A goal goes as a percentage. A route is a
  drawing without its place and its ends, and only when chosen. Pictures are drawn anew (1,280 px, no place in them); videos up to
  15 s, anew and without sound where the browser can (MediaRecorder), else with their boxes of place and date blanked (`cleanMp4`).
  **The rules live in the database**, not in the app: 19 tables with row-level security and no right at all (4.12.1: no policy
  either, nobody reads a table), functions `soc_*` that check who asks, what and how often; one function says who sees a share
  (`social.sees`), one whose name is told. *Else*: rules in the
  app, which anybody with the public key goes around; or tables written through policies alone, where the limits against
  floods have no place. tests/social-server.test.mjs runs each rule as stranger, follower, friend, blocked and signed-out on a real
  Postgres (`MOMENTUM_PG=docker`). It found one hole before anybody used it: with no code at all a stranger could join a private
  challenge (`code = null` is neither true nor false); it is closed and has its test.
  **Age.** Under 16 the app shows no friends' page and the server lets nobody in; at 16 and 17 friends only, not found, nothing
  public, whatever was chosen. The server keeps no date of birth; per account the 16th and 18th birthdays of the first answer,
  also when it was too young (4.12.1), so another year typed later changes nothing (a wrong one is put right by hand).
  **No photos of people**: 16 animals on 8 colours. *Why*: friendlier, no face of a child on a server, less to look after.
  **Block, report, leave.** Blocking works both ways and is told to nobody. A report hides the thing at once for who reports; three
  different people's hide it for all until somebody looks. Leave (and Delete account) deletes the files first, then every row;
  Delete account stops with a message when the files cannot go (4.12.1: Supabase deletes no account that still owns files).
  **Cheers** (js/ui/social-cheer.js): while a ride or a workout runs, friends who may see it are told its kind and minutes once a
  minute, and cheers are asked for every 20 s; the bubble takes no taps. *Why no push*: it needs a Firebase and an Apple account,
  keys and a library in the app (docs/social/README.md §7). Demo-bike rides are not told to real friends.
  **Challenges** are numbers from the history (`challengeValue`), sent by each phone; a cheater cheats alone. The table shows medals
  for three and to everybody else the distance to the next one. No calories, no weight. 2.3.2's challenges by link stay as
  they were, under the same tab: they need no account.
  **Place.** No sixth tab and no icon in the header: a group in All features, the tile for who takes part, the search. Feature ids `friends`,
  `feed`, `cheers`, `groups`, `public-challenges`, `social-media`; `data-feat` marks what a plan may ask for (D75).
  *Not done*: push, checking pictures and words by machine, a page for who looks after reports (SQL for now).
  **4.12.1, after an outside review of the rules** (its holes each have a test "hole: …" in tests/social-server.test.mjs).
  *A person id of its own* (`soc_accounts.id`): no answer and no file's name holds an account id, so a share, a list or a picture
  tells nothing that leads to the account. *Only functions read*: the four tables 4.12.0 let be read under a policy gave the
  rule twice, and a second way around it. *What outlives Leave* stays with the account in `soc_accounts`: blocks (with only what
  the blocker knew of the other then), the limits' counts, the age answer, a hidden share's mark (the next shares start hidden
  until somebody looked). *Closed out* by a hash of the Google identity, no row on the account. *A code that names nothing* is an
  answer ("gone"), not an error, so that the guess counts against the limit (an error took the count back with it). *A group's
  challenge and a group's shares* are for who is in the group, the author too. *An odd share* (a newer kind, a broken card) is
  drawn plain and never empties a page. Accepted risks: docs/social/README.md §9.
  **Server rules of round 3 (`soc_version` 3, no new app), after a second review.** Blocking ends both ways what one has in
  the other's things too (comments, group, challenge); a group's challenges go with their owner. *A report is confirmed by a
  person*: three reports hold that one share, and only a confirmed report makes the author's next shares (and changed old ones)
  wait. *Same-moment caps*: comments wait for each other on the share (200 a share, 20 a person), reports of one thing are
  counted one after the other. *Age under 18 and closing out follow the person*, by hashes of each sign-in (`soc_ages` until
  the 18th birthday, `soc_out` with the account's own mark), so a new account or another sign-in changes nothing. A comment
  written at 16 or 17 never opens to strangers; who leaves leaves no name in block lists; a card's name is cleaned as every
  text; a text over four times its length is refused before it is read.
  **Round 4 (still `soc_version` 3, no new app), after a third review.** A share made at 16 or 17 is marked `young` like such
  a comment and stays for friends after the 18th birthday. `age_again` is refused while the person takes part. A change of a
  share waits for a report of it at the same moment (`for update`) and never takes a hold back. Once the age answer is kept,
  every later refusal of `soc_join` (name, handle, taken) is an answer, so a failed first try keeps the age. Lists of more than
  300 people or 50 groups are refused first.
- **D77 Tablets (4.13).** The tablet check of 15 Dec 2026: every page worked at 820 × 1180 and 1180 × 820, but as one phone-wide
  column (600 px, §14's "wide") with empty space on both sides. UX §7.85.
  **One stylesheet, one query.** `css/tablet.css` holds every rule inside `@media (min-width: 768px) and (min-height: 521px)` and
  is linked last, so it wins over css/app.css §14's centred column at the same weight. *Why*: a phone (at most 430 px wide) and a
  phone on its side (at most 520 px tall, §14) can never match it, so they are drawn as before; tests/tablet-4-13.test.mjs holds
  the file to that one block, and 28 pages at 390 × 844, 320 × 640 and 844 × 390 had the same boxes as 4.12.1 (but for the
  running fast's clock). *Else*: tablet rules spread through every stylesheet, each with its own query, and a phone one edit away
  from a change.
  **The stylesheet alone.** No script asks the query. The rail is the tab bar turned, as on a phone on its side; the sheets are
  the same overlays (js/ui/dom.js unchanged: `isSideSheet()` stays the phone on its side's). So Chrome, the Android app (the live
  site, no new APK) and Safari on an iPad get one layout. The Android app's page zoom follows Android's font size (§11.1): a very
  large font lays a tablet out narrower, under 768 px as a phone, as Chrome zoomed in.
  **Two columns where a page is a stack of cards**, one wider column (720 px) where it is a list or a form. A grid where the halves
  are known: Today's groups (from 800 px wide, where a column is at least a 360 px phone's page: at 768 px Up next's German
  name broke inside the word); a tracker's day on the left (sticky from 640 px tall), the rest on the right; Progress's summary
  left and weeks right, the infinite list's sentinel at the bottom of its column. Columns (`columns: 2`) where the cards only
  flow: Train, Create, the Bike page, the stats, the year. Three hooks in the pages, none drawn on a phone: Vitamins' day cards
  in one `.supp-today` (`display: contents` there), Train's own page `.wt-body--hub` (its body also draws the kinds' pages and
  the exercises), Progress's `.prog`, `.prog-weeks`, `.prog-more`. *Else*: two columns everywhere (a list of settings cut in two),
  or views of their own per size (twice the pages to keep).
  **Sheets as dialogs in the middle** (at most 600 px wide): a bottom sheet across a tablet is a long way for the eye and the
  thumb. The live ride keeps its 520 × 920 px cockpit; the player lays itself out by its own frame (js/ui/views/train.js).
- **D78 Consent for health data on the server (4.14).** The website's privacy page (15 Dec 2026) says health data is kept on the
  server only with consent (GDPR art. 9); until 4.14 a Google sign-in synced everything without asking. UX §7.86; how: §12.5.
  **One tick and a link, no long text.** Every way into the sign-in sheet stays off until "I agree that my health data is kept on
  the server." is ticked; its link opens the privacy page at its part on sync. Who was signed in before is asked once, in one
  sheet; Settings › Account has the switch to take it back. *Else*: a page of terms nobody reads, or consent per kind of data,
  which one sync of everything cannot honour.
  **The decision belongs to the account**: Supabase Auth's user metadata keeps `health_consent` `{ v, given, withdrawn }` (ISO
  times, the later decides; `v` is the version of the line and page agreed to, so a new text can ask again). *Why*: every
  device follows one decision, with its day, and nothing new is needed on the server (`PUT /auth/v1/user` merges `data` into
  the metadata; a Google sign-in merges only Google's own keys). *Else*: a table (SQL to run by hand), or the device alone
  (another device would go on syncing).
  **Taken back, or No when asked, the account's copy is deleted** (`DELETE /rest/v1/items?user_id=eq.<id>`, under the "own
  rows" policy of 3.10) by each device that learns of it, once for each withdrawal, so that a round still running elsewhere leaves
  nothing behind. Each device keeps its own data and forgets the account's cursor: consent given again joins afresh (§12.3).
  *Why*: without consent there is no ground to keep health data (art. 7(3), 9 and 17(1)(b)). *Else*: only stop syncing and
  keep the copy, which the page would then have to say.
  **Limits.** A tab or app still on 4.12.1 knows nothing of it and syncs until it updates (at its next start), unless the
  server's rule below is in. Something deleted on one device while sync was off comes back from a device that still has it
  when sync is on again.
  **The server checks it too** (`supabase/consent.sql`, run by hand once 4.14 is live and the account has said Keep syncing;
  the rider's yes). Two restrictive policies on `items`: a row is added or changed only for an account whose consent is
  given, read from `auth.users` as `consentState()` reads it (`consent.given()`, security definer, in a schema the API does
  not offer); reading and deleting stay, so a withdrawal can still delete the copy. A device on 4.12.1, or a round still
  running elsewhere, then writes nothing after a withdrawal: its round fails and its changes wait. *Why* `auth.users`: the
  token's `user_metadata` can be an hour old after a withdrawal. *Else*: the token (late), or the clients alone (an old one
  knows nothing). `supabase/consent-undo.sql` takes it back; tests/consent-server.test.mjs runs both on a real Postgres.
- **D79 Friends in the bar, Progress on Today (4.15).** The rider (15 Dec 2026): friends are the best marketing, so they need to
  be much more visible, perhaps a tab of their own; maybe Progress could go into Today. Of three proposals (A: Progress into
  Today, Friends takes its tab; B: Food and Body as one Health tab; C: keep the bar, friends everywhere else) the rider chose A.
  UX §7.87. **The fifth tab is Friends where friends may be shown** (`js/core/main-tabs.js` `friendsTab()`: from 16, or while
  the age is not known), **else Progress** (`TABS_YOUNG`). *Why*: a feed brings people back each day and a count on the tab
  asks for an answer; Progress's charts are looked at now and then. *Else*: a sixth tab (too narrow at 320 px), or Friends
  only on Today (missed, as the rider found).
  **Progress stays one page, now under Today**: `#/progress` keeps its address, sub-pages and search paths; `tabFor()` still
  says which tab owns a route, and `litTab()` lights Today when the bar has no such tab. Its door on Today is a tile of Move
  (`js/ui/tiles/progress-tile.js`) with what the week card lacks, the month's challenge. *Else*: Progress's cards spread over
  Today, which would make it a long page.
  **The count** is `ctx.social.me.asks`, what the server said last; it asks nothing of its own (D76's "nothing is asked for
  somebody who did nothing"). No app change for Android: the bar is the page's own (parity table).
- **D80 Fast, and nothing in the way (4.16.1).** The review of 17 Dec 2026 looked at the whole app at the rider's size (a page of
  320 × 648 px); its first release takes away what hurt every day. UX §7.88.
  **The start: the exact address first.** `cacheFirst()` and `networkFirst()` of `sw.js` looked every file up with
  `ignoreSearch`, for which Chromium opens each of the cache's 409 entries, for every file. `fromShell()` asks for the exact
  address, a direct lookup, and only when that finds nothing (a module's `?retry=`) again without the query. Measured on the
  Pixel 9 Pro XL, cold start to the last module, median of the last four of five: 4,055 ms before, 440 ms after. *Else*,
  measured the same way: static routes (`addRoutes`) 422 ms, `modulepreload` on top of the exact lookup 392 ms, the whole shell
  as one stored pack 516 ms. So no routes (a second list of what the worker serves, for 20 ms) and no bundle (slower, and the
  build step this app does not have).
  **The tab bar waits**: index.html's own bar is English and has six links; `.is-waiting` hides them until `syncTabs()` has put
  the rider's in. The bar's place never moves.
  **An address asks its page once.** The router mounts the page with the whole query, and just before that takes `add`, `scan`,
  `meal`, `end`, `start`, `open` and `again` out of the address, `current` and the mounted route (`withoutOpening()` in js/app.js;
  the trackers, the coach, Friends, the Bike page, from 4.17.1 a plan of your own). *Why before*: the sheet puts a history entry of its own on top, and cleaning
  afterwards would change that one. So the same reminder or shortcut is always a new address, and Back and a reload open
  nothing. One for the page already shown replaces its history entry (`openHere()`). 4.17.1: Settings' `open` too: the page
  its sheet stands on stays in the address (`SETTINGS_OPENS`, the same as settings.js `OPEN_PAGES`).
  **A new day is an event.** app.js sends `day` `{ day }` once when the local day changes, looked at in the tick and when the page
  becomes visible; a page that shows today draws itself anew on it, as on `settings`. What a tap writes works out its day at
  the tap. *Else*: a `settings` event in disguise (sync and the reminders listen to that one), or mounting the page again, which
  would close sheets and lose what is being typed.
  **A sheet owns the bottom of the window**: while one is open, toasts stand at the top; an interval alert keeps its place. **The
  keyboard is one state**: Chrome lays it over the page, the Android app makes the page shorter, and both set `data-keyboard`. In
  the app it is a page 120 px or more shorter at the same width while a text field has the focus (`pageHeights()`,
  `keyboardRoom()`'s `before`). Number fields select their number on focus, and `onEnter` saves after the range check.
  **What the rider looks for comes first.** The list of activities shows the name, time, distance and heart rate; estimated
  watts stay on the ride's page, measured ones keep their column. The running month is compared with the same days and time of the
  month before, with no line while there is nothing to compare. The bike card is the first of the Bike page while the bike is
  connecting, connected or asleep; the plan card and the coach pick follow it.
  **The screens in use follow the width.** On a phone a tile's number is fitted beside its unit only, and the rest's ring gives
  way to its two buttons. A walk and a machine keep Pause and Finish in a bar at the bottom of the window. A running rep set
  names its load, and a weight changed in the sheet is kept however the rider closes it.
  **A session is one step of the history.** Between two parts the summary's fixed button starts the next one, in all three
  summaries through one helper (`createDoneButton()`, js/ui/combo-run.js); the part takes the summary's place (`go()` with
  `fromSummary`), and the last Done goes back to where the session began (`ctx.router.place()` and `backTo()`, kept in
  sessionStorage `momentum.sessionFrom`).
  **A weight goal never turns round**: passed, seen from its start weight, it is reached. A start weight that the weigh-ins around it contradict gives way to them. `goalStatus()` is the only place of this
  rule; `weightGap()` and the setup ask it.
  **Replace is honest**: signed in with consent given, its sheet says that the deletions reach every device and the account, and a
  backup file is saved first. When the file cannot be built, nothing is deleted. *Else*: keeping the deletions on the phone, against
  which the next sync would bring everything back.
- **D81 Every day easier (4.17.0).** The second release of the review of 17 Dec 2026: less on each page than before, nothing new to
  learn, the words of the app as they are. UX §7.89. **The rider's five answers (17 Dec 2026), all yes**: Progress puts the calendar and
  the activities near the top and the weekly goal in one line; "against your last ride like this" replaces the table of best
  watts on a ride's page; the flame counts weeks with the goal reached, not days in a row; a tap on "Tomorrow: Walk" opens
  the walk, not the plan; the year page works for somebody who never rode the bike.
  **Progress has one order** (amends D46, D51, D61): last week's recap, the week in one line, the heart-rate trend as a sentence, the
  filter right above what it filters, the calendar, the list; the health week and the stats tiles after the first two weeks of
  the list (`WEEKS_FIRST`), on a tablet in the left column. The FTP suggestion is on Fitness only. The sentence says how many
  fewer (or more) heartbeats the same effort takes, none at 0 %; its place is kept while the rides are read.
  **Watts lead only when the bike measured them.** Otherwise a ride's page starts with time, distance and heart rate, Records
  with the longest and the farthest ride, and `js/ride/compare.js` names the differences to the newest similar ride of the last 60
  days (the same workout and within 20 % of the time, so one stopped early never meets a full one; without a workout within 10 %),
  never a verdict; demo rides are not compared.
  **Any counted activity gives a year its review** (amends D27); the Totals add up every kind's distance.
  **Back and Forward return a page to its place.** The router keeps, per history entry, how far the page was scrolled and the
  control with the focus (`pagePlace()`), and puts both back while the page still fills, 1.5 s at most or until the rider
  touches it (`putBack()`). A tab or a link opens a page at its top; another filter of the same page keeps the place. No page has
  a scroll memory of its own. *Else*: once after the first redraw, which cards that come in later moved on.
  **The second tap of a double tap lands on nothing**: after a tap closed a sheet, its scrim takes taps for 350 ms more; after Back,
  Esc or a swipe the page takes them at once. The water tile takes the next glass after 300 ms, the other tiles after 600.
  **The flame counts weeks** in a row with the goal reached, on Today, Train, Progress and the widgets; a rest day loses nothing.
  This week counts once its goal is met. The pages after an activity do the same (`streakShown()`): days in a row are
  celebrated there only as a record, the longest so far; all others stay under Records and Badges. The evening reminder about a
  streak is retired: the page takes one that is on out of the app (`RETIRED`, js/ui/phone-reminders.js).
  **A fast knows its plan.** One that is due offers its planned start; more than 3 hours late, the tile asks instead of starting one
  now. Food above 5 kcal from an hour after the start asks on the Food page and in the add sheet whether the fast ended then, and
  names its time (`fastingLine()`). A timer older than 36 hours counts nowhere. The tile and the widget name the hour of the goal
  without a day. The last meal again is in the add sheet, too.
  **Nothing is worked out from a weight nobody gave** on the Weight page and in the goal sheet; the calorie goal still says which
  weight it counts with. A weigh-in has Undo. Under 18 the tile says nothing about weight to lose.
  **Stretches, yoga poses and Pilates moves flow** (`repsEndAlone()`, js/core/exercises.js): their rep sets always end on their own,
  whatever `strength.repSets` says, and a rest under 10 s between two of them (`flow: true` on its step) shows the next one and
  "Starts in" instead of a ring. *Beside a strength exercise every rest keeps its screen*, as the row "what you did" must stay
  in reach there (the rider's wish of 2.10.6). The page after a workout says nothing twice.
  **The Up next row opens what it names** (`pageOfItem()`, js/ui/up-next.js; amends D51). App 1.8.0's widget opens Train, whose line does it.
  **A page has one name everywhere**: Create and Progress, also in All features and the search; the old names are still found. Train's
  pages of the body kinds may start a new workout (softens D51).
  **A form with changes is never thrown away without a question** (`openForm()`, `guardForm()`, js/ui/form-guard.js; amends D21). Drafts of
  a bike workout, a training plan and an own exercise live in sessionStorage `momentum.formDrafts`, four at most, for 6 hours, and
  come back when the form is opened; an update waits for an open form with changes. Deleting a workout names the sessions and
  plans it is in. *Else*: kept in the library, where a half-made workout would sync and show up in lists.
  **The workshop.** `tools/look` checks before a push that every screen fits 320 × 648 in three languages, `tools/release` checks a
  published version after it; `tests/start-budget.test.mjs` holds the start's files, bytes and ride reads; the number of Settings rows
  stands in UX §7.40 and the newest release's pins in `tests/release-log.test.mjs`, one place each.
- **D82 Solid underneath (4.17.1, app 1.8.1).** The third release of the review of 17 Dec 2026: repairs, no new page, no new
  setting. UX §7.90.
  **Every ride is read once** for the whole app and kept until something writes to the rides store. `run()` in js/data/db.js is
  the only way to a transaction and drops the kept list before and after every such write, also one that fails, so no writer
  can forget it. Each caller of `rides.list()` gets an array of its own; the records in it are shared and never changed
  (tools/look/check.mjs hands them out frozen). `dateFormat()` makes each Intl formatter once and drops them when the time zone changes.
  **The first page comes before everything else**: `start()` asks for its module first; the sheets, the search and the walkthrough
  are loaded once that page is drawn, at the first touch or after 1 s, whichever is first. The search has to be there at
  the first tap, because the keyboard opens only inside it.
  **An update fetches only what changed.** `sw.js` holds a hash of every file (`node tools/release/hashes.mjs`, always the last
  step of a release; a test fails until it has run). A file with the same content is copied from the cache of the version before, the others
  are downloaded, and each one is checked, so half a file or an old one counts as not arrived. Good downloads wait in
  `momentum-shell-part` for the next try. `config/` has no hash, because it may go out without a release. All or nothing stays, and
  anything unexpected ends in the full download. A version taken while a newer one installs or waits deletes no cache; the newer one's
  activate does. *Else*: a list in a file of its own, which a browser may hold ten minutes too long.
  **Sync heals itself** (amends D78; §12.3, §12.5). The same account again keeps the notes of what was changed and deleted
  meanwhile; a device that missed a withdrawal starts afresh in the same round; what could not be read is never sent as deleted;
  a row the server refuses waits a day and stops nothing.
  **One rule for a restore** (`settingsComeBack()`): a Merge brings the file's settings only onto a phone not in use yet, rides or
  health. What an older file does not know stays. **The backup reminder** (amends D16) counts days with a health entry and is quiet while sync
  works. The first health entry asks for storage protection, as the first ride does.
  **More than 15 s without a usable position is a gap**, whether or not the page ran, except for seconds the step counter saw no
  steps. Its time is shared evenly over its metres, across the kilometre marks. A recording finished while paused ends where the
  pause began. A session part claims only its own workout, within 6 hours. Pause and Discard command the belt whatever speed it reads.
  **An address that comes in is no Back**: a `popstate` without a state is a new address, so no live screen asks whether to end. On
  a live screen, outside and machines too, a link does nothing but log water, and `#/ride?pick=` chooses nothing. In a browser links to the fast and the vitamins only
  open their page (`PAGE_ONLY`). Settings' `open`, a plan's `add` and the Bike page's `pick` leave the address before they act (D80).
  **The welcome names what a waiting link holds** (amends D72, D74): See it first, the questions second, and the walkthrough waits until the
  link's sheet is closed. Names out of a link are cleaned and cut at 40 characters. Reminders whose calendar file was not taken
  go back to what they were. The ride picture has no heart rate unless it is switched on (amends D28).
  **Add to my week** opens `#/myplan/<id>?add=<item>`; `#/myplan/new` is a week kept only with its first Save. A workout's exercises are
  its rows, as the player numbers them. The player keeps the focus on its main control (`nextFocus()`). A weight goal already
  passed starts afresh when it is set again (`goalStart()`; amends D54).
  **App 1.8.1** (§11.7) takes a reminder's notification and its Later away once the page sends it again with its thing done
  (`RemindTimes.settled`, no new field). The Up next widget opens what it names (`items.next.open`, only addresses that
  `GlanceModel.openable` takes; `href` stays Train for app 1.8.0). The widgets pick a running fast's line by the clock. Web 4.17.1 works with
  app 1.8.0, and app 1.8.1 with web 4.17.0.
- **D83 Weights remembered, a missed workout once more (4.18.0).** The fourth release of the review of 17 Dec 2026: two things
  the rider had to do by hand, no new page, no new setting, the app stays 1.8.1. UX §7.91.
  **A ready-made workout starts with the weights of last time** (`lastLoads()`, js/train/strength-progress.js; `resolveLoads()`):
  per exercise the weight or band most of its sets were done with in the newest workout of the same id; My equipment keeps the last word. One
  place works it out, so the page, the player and the record say the same weight (the voice names none). What others see (a shared workout, the
  coach's suggestions) keeps the built-in one. *Else*: the heaviest set, which would start too heavy again after a step down; the
  exercise's weight from any workout, which would carry a heavy squat into a light circuit.
  **Heavier only with the rider's yes** (amends the "Next time" of 2.5.0): in an own workout the repetitions go up first and, at
  the top of the exercise's usual range, the weight, with the repetitions back at its bottom; in a ready-made one, whose repetitions
  are built in, the weight after two good runs in a row, two exercises at a time at most, the smallest steps first. Never more than half as
  heavy again, never under 16, nor after a workout rated very hard, nor for stretches, holds, bands, ladders, AMRAP and EMOM. The
  yes is kept in that workout's record (`strength.next`): it syncs, is in the backup and goes with the record. *Else*: taken
  by itself, which would ask everybody who has found their weight to step back again every second time.
  **A missed workout is offered once more** (`upNext().open`, js/core/my-plans.js; UX §7.46) on a day with nothing planned and nothing
  done, for two days, not when it comes again tomorrow, when the plan was changed since or when that workout was begun at all. It is worked out each time and
  stored nowhere; the widgets, the search's line and the reminders keep to the plan. "A missed day moves nothing" and "Never guilt" stay.
- **D84 An activity added by hand (4.19.0).** Sport the app cannot see (a swim, a football match, a walk without the phone) left
  the week, the flame and the month saying less than was done. One sheet adds it: what it was, how long, when (UX §7.92). No new
  page, no new setting, the app stays 1.8.1.
  **An ordinary record**: kind `cardio` with `source: 'hand'` and a `sport` (ride, walk, run, swim, football, strength,
  other), its minutes in `summary.movingSec`, an id of its own from the moment it was made (`isHand()`, `handSport()`,
  js/core/activity.js; js/core/hand.js). Every version since 2.0 knows the kind and counts its minutes, and sync, the backup and a
  restore keep it whole. *Else*: a kind of its own, which a device not yet updated counts as nothing; kind `strength`, which
  counts the work time of sets it does not have; kind `outdoor`, which opens the page of a route.
  **It counts where minutes and days count**: the week, the flame, days in a row, the month and its medal, the calendar, the year,
  the rider's own streak badges. It adds nothing to rides, kilometres, records, counted workouts and calories. Two things on
  purpose. Strength of 10 minutes or more makes its day a strength day (`strengthDayKeys()`), and any strength by hand shows
  the strength-days goal as a recorded workout does (`strengthGoalShown()`). And an entry answers what was planned for its
  day, by its sport and however long (`handAnswers()`, js/core/my-plans.js): a ride a planned ride, a bike workout or an outdoor
  ride, a walk or a run an outdoor workout of that sport, strength a strength workout; a swim, football and "other" nothing,
  and nothing a session. So Up next stops offering what was done without the phone. An entry of the day before belongs first to
  what that day had planned for its sport; an entry of a later day closes an earlier missed item of its sport, as any later ride
  closes a missed planned ride.
  **It stays out of what is sent**: never to Health Connect, where it would arrive as an indoor bike session
  (`healthSession()` answers null, js/native/health.js), and never to friends: `countsForFriends()` (js/core/activity.js) is
  the one rule for cards, challenge numbers, the week's share, the badges offered and challenges by link, so every number that
  goes to friends is worked out as if the entry were not there, and the rider's own numbers may differ from them. A typed hour
  cannot be checked by anybody. It joins no session (js/core/combo.js): a session can be shared by picture and link. It does not
  raise the day's water goal either: added afterwards it would take back a day already reached (`workoutSecByDay()`,
  js/core/water.js). It is no "workout done before" for the player's first hints, and the coach is told the sport and that it
  was added by hand. *Else*: counting it among friends, which turns a challenge into typing.
  **Limits**: a start not after now and at most 31 days back (`HAND.backDays`), 5 to 600 minutes. An entry in the month before
  changes that month's medal and the targets after it, as the challenge's rule says. A device not yet updated calls it
  "Activity", counts it for friends, can put it into a session and, when it is renamed there, writes it to Health Connect; when
  two devices change one entry the newer one wins (§12.4).
- **D85 Mobility, a fifth kind, and 24 exercises (4.20.0).** The rider sent nine short videos of morning routines: 33 moves, nine of
  them in the app already. Thirteen of the others are neither a held stretch nor strength: a joint led gently through its range,
  again and again. UX §7.93, §9.87. The app stays 1.8.1, the server as it is.
  **A kind, not a chip under Stretch** (`STYLES`, `STYLE_OF` by id, as yoga and Pilates): Stretch means a held pose everywhere — its figures
  get in once and hold, "stretch afterwards" picks from it, its help says so. *Else*: a second meaning of Stretch in twenty
  places. Its moves keep the pattern `stretch`, so they never make a strength day and carry no weight; the body area
  `mobility` stays the stretches' own and shows for none of them.
  **What others see is stretching** (`sharedKindOf()`, js/core/exercises.js): the friends' server takes a fixed list of kinds, and Health Connect has
  no type for it. Mapping it on this side needs no new server rule, and an older Momentum of a friend shows it right.
  **Both sides in one set.** Arm swings, twists, sweeps and marching change sides by themselves, so none of them is done "each side"; their figure's
  second half is its first one mirrored (checked). Three of them hold two repetitions in a loop (`reps: 2`, until now only a filmed
  exercise's), so a second of the tempo stays a second.
  **The head bows toward the viewer** (`fwd.neck`, js/figure/rig.js, front view only): neck rolls go over the chest and never back, and
  a flat picture had no way to show a bowed head. Without it every figure is drawn byte for byte as before.
  **Pelvic floor** is a goal, not a kind: such a workout can be made from what is there now. It waits for the rider's wish.
- **D86 Food and weight in one line, and a number from the log (4.21.0).** The Food page showed the average of what was eaten
  and, under it, a button to the weight trend: two facts that belong together stood on two pages, and the goal sheet's own note
  ("Your weight over some weeks shows best whether it fits") left the sum to the person. Two parts, no new page, no new setting,
  the app stays 1.8.1 (UX §7.94).
  **One window**: the 28 local days before today, for the line's average, for the suggestion's food and for its weigh-ins
  (today's food and today's weigh-in are not in the sum). The card's average took 30 days before.
  **The line** (`lookBack()`, js/core/food-back.js): the card "Last 7 days" ends with one row, "1640 kcal a day on average,
  weight −0.4 kg a week", and under it the days it counts; the row is the way to the weight page that the button was. Two
  facts, no advice, no colour. The weight part is the weight page's own pace (`weightPace()`), so two pages never say two
  numbers, and it shows only for an adult (under 18 the card never puts weight beside food, D60), with the calorie goal not
  switched off (who wants no goal, or was given none by the setup, gets the average alone), from weigh-ins at least 14 days
  apart, the latest at most 7 days old: both facts must be about the same weeks, while the weight page keeps a pace for 21
  days. *Else*: a pace of its own from fewer days, which says 0.2 kg a week or more for a weight that stands still in half
  of the cases.
  **The number from the log** (`logGoal()`, js/core/food-log-goal.js; the card in js/ui/food-goal-sheet.js): what was eaten
  a day, less what the weight's change says was stored or taken (`KCAL_PER_KG`), is what the body used; with the weight
  goal's gap as the formula path takes it, that is a goal from the person's own numbers. The sheet offers it in one card under
  the segment. "Use it" writes it as the own number (`goalKcal`), Undo in the same card writes back what was there.
  **Nothing new is stored**: a device still on 4.20.0 keeps the number, the day's goal keeps its one rule everywhere
  (docs/health/README.md §4), and the person sees the number and can change it. An own number is the whole day, the same
  every day, so the sum keeps the workouts in and the card says so. *Else*: a measured everyday need in a field of its own
  with each day's workouts on top, which a device not yet updated drops on its next save, which needs an end as the weight
  changes, and with which "At rest" and "Everyday life" in the sheet no longer add up to the goal.
  **Its guards**, each as strict as what the rider was told or stricter: an adult whose age and height are known (the formula
  must exist: the number is held to it); not when the setup noted a condition (`setup.gentle`), not with the goal switched
  off, not under a healthy weight for the height; food on 20 of the 28 days, where a day under half of the middle logged day
  is not one of the 20; a weigh-in on 8 of the 28 days, one a day (the first), 21 days or more between the first and the
  last; never more than 15 % from the formula's day (its base plus an average day's workouts), rounded to 50 inside that
  band; silent when the sum is more than 30 % off (a log that misses half of the food, a weight moved by water); never under
  the floor (1,200 / 1,500, D60's neighbours in docs/health/README.md §5) with an average day's workouts on top, which is
  where the formula's own day stops too.
  **What a sceptic's numbers changed before the release** (a made-up world of 62 kinds of people and tens of thousands
  of random months, run against the first rule; `LOG_GOAL` holds every number): (1) *Two readings of a day with little food.*
  A day under half of the middle day may be a day not logged to its end or a fast day, and leaving such days out told
  somebody who fasts two days a week to eat about 530 kcal more. Both means are kept, and the one that asks for the smaller change
  from the goal in use counts; with the goal in use between them the card is silent. (2) *A look two weeks back.* The same
  sum on the 28 days that ended 14 days earlier, brought to today's workouts, must have asked for the same side by 100 kcal
  or more, when those days have enough food and weigh-ins; nothing is stored for it. A new scale, another weigh-in time and
  water bend the weight's line for some weeks only: cards 300 kcal or more too low after a scale that shows 1 kg more fell
  from 44 of 100 months to under 2 when the change lies in the last two weeks and there are 6 weeks of logs (about 15 of 100
  when it lies three weeks back, in both sums; still about a third in the first 5 weeks of logging, when there is no earlier
  sum to ask), noise cards for somebody whose goal is exactly right from 18 of 100 months to almost none, and somebody who
  taps "Use it" every time is offered a new number about once in 90 days, not ten times. (3) *200 kcal, not 100,* from
  the day in use before there is a word: the sum itself is not surer than that. (4) *The words follow the step.* "About"
  less than 50 kcal from what the log asks for; "less" only for a step down from the day in use and "more" only for a step up, so
  the card never names a number on the other side of the goal in use than the log points to. (5) *Today's weigh-in is not
  in it*, as today's food is not: the small line never counts 29 days in 4 weeks.
  *Else*: one mean and a limit on the days left out, which silences every log with a weekly fast day; a stored "last
  offer" to stop the card from returning, which is a new field that older versions drop.
  **What the independent check changed** (three checkers on the joined release, the night before it went live): (1) *The
  sheet knows whether it knows the workouts.* By its link (`#/food?open=settings`, the search's "Calorie goal") the page
  opened the sheet in the same moment in which it began to read the rides; the sheet kept that empty list and worked its
  card out without the workouts, under the words "Your workouts are in it". The page now opens the sheet once the rides are
  read, and the sheet takes "not known" (`records: null`, also when the read fails) and then shows no card; the day itself
  is worked out without them, as before. (2) *"Use it" asks the rule again* and takes the number only if the log still gives
  it: a sheet left open over midnight draws its card again instead. (3) *What's new* says "can offer", names the 3 weeks
  the weigh-ins must span and what the 15 % is measured from. A second check, of these repairs, found that by the link the
  sheet could open over the next page when the person left in the last moment before the rides were read: the page now
  also asks whether the address is still its own. The rule itself gave the same answers as a reference
  written from its description alone, in 34,000 made-up months.
  **What it is worth** (the same made-up months): with a full log and a weigh-in every morning a card shows in about 4 of
  10 months; 9 of 10 cards are within about 150 kcal of the right number, and 99 of 100 are closer than the goal in use.
  What stays: a log that misses a fifth of the food every day reads about 360 kcal low, 1 card in 20 more than 600 (and
  fits that log as long as the person keeps logging that way), and weight that rises for weeks without being fat (water
  that stays, muscle, a pregnancy) reads as eating too much: a card in 7 of 10 months while it lasts, about 320 kcal low in
  the middle, 300 or more low in 4 of 10 months; a change of scale about three weeks back gives such a card in about 15 of
  100 months. All of them stop at the band and the floor. Nothing
  is written without the tap; no toast, no reminder, no card on another page. It stays an offer.
- **D87 A person shows the exercises (4.22.0).** The rider compared the simple figures with drawn pictures and clips of a person and chose
  the person for the whole app. All 112 have one: 83 a moving clip, 29 held ones a picture. UX §7.95. The
  app stays 1.8.1, the server as it is.
  **Where they come from.** The first and the last picture of each movement were made in Google's Gemini from guides drawn by our own
  rig, so the pose is the figure's; the clip between them too. Each was looked at by eye against the figure. The way back is
  the same clip backwards, and the loop is cut to the figure's own speed and pauses: **the moment t of a clip that lasts D is the
  figure's phase u = t / D**. That one rule joins the two worlds; everything else about a figure stays as it was.
  **One clock** (js/ui/figure.js). The figure's clock goes on driving: tempo, pause, one moving figure at a time, hidden page, off the
  screen, both sides. For the person it draws nothing but tells the clip where it should be (`steer()`, js/ui/mo-clip.js):
  the clip plays a little faster or slower to stay with it, jumps when it is more than 0.3 s off, and stands when
  the clock stands. *Else*: the clip's own pace, which drifts from the beeps and the count within one set.
  **Played from memory.** A clip is fetched whole (110 KB on average, 320 KB at most) and played as a blob. *Else*: a video element
  that asks the worker for parts of a file (Range), which a cache does not answer by itself, and a loop that stutters.
  **A cache of its own** (`momentum-mo-1`, sw.js `kept()`): 12 MB would make every update slow and a first start fail on a weak
  connection, and none of it changes from release to release. So no file of `assets/mo/` is in PRECACHE; each is kept from
  its first use on, and the cache stays when a new version comes. The price: **a file made anew needs a new address**, `REV`
  in js/figure/mo.js (first used in 4.22.1: two clips made anew). And because a file stays for good, only a whole one is kept: a webp says its length, an mp4's boxes add
  up to theirs (GitHub Pages has sent cut files). A cut one is asked for again past the browser's own copy.
  `saveMo()` fills it ahead: a workout's files when it starts, all of them 15 s after the start, the start and end pictures
  instead of the clips when the rider sees still ones. A lost file comes last, four misses in a row end it, and so does the first
  file that is not kept (no room), so nothing is downloaded anew at every start.
  **A clip plays for a moment before it is shown**, then stands at 0: an iPhone loads no picture of a video before it plays,
  and Android's WebView shows a play sign of its own until then.
  **The simple figure stays**, whole: it stands in while a clip loads or when it does not come, for exercises without one, for filmed ones
  (D67), under "Shown by: Simple figure", and it alone shows the working muscles. So no exercise ever depends on a file that
  may not come.
  **A light card in the dark theme.** The clips have a white ground, multiplied onto the card. Cutting the ground out would need a video
  with transparency, which Safari plays only in another format, or a filter that also eats the white socks.
  **The setting is an attribute** (`<html data-figures>`), as the accent and the zone colours are: `stillFigure()` is called from
  twelve places that have no settings at hand.
  **In the repository** 14 MB of files that never change are cheaper than a second host. `tools/mo/pack.py` makes them from the
  masters and writes the list in js/figure/mo.js.
- **D88 The calorie goal is named an estimate (4.23.0).** The number from the log (D86) needs about 4 weeks of logging, and until
  then the sheet said nothing about it. The rider: 4 weeks are long, so the app must show an estimate from the first day and let
  people know that the log can say more after 4 weeks. The estimate was on the screen already: it is the worked-out goal. It
  now has its name, and the goal sheet says what the log must hold and counts what it holds. No new setting, no new number, the
  app stays 1.8.1. UX §7.96, docs/health/food.md decision 9b.
  **One pure function beside the rule** (`logStatus()`, js/core/food-log-goal.js). `logGoal()` and `LOG_GOAL` answer as in 4.21.0. Its
  first steps moved into three private helpers that both functions call: whom the rule speaks to at all (`asked()`), what the 28 days
  before today hold (`read()`), and whether that is enough (`enough()`). So the counts on the screen are the rule's own and can never
  differ from it. *Else*: a plain count of days with food, which reads "enough" while the rule says no: a day with less than half of
  the usual food is not one of its 20.
  **Five answers.** `null`: nobody to speak to (under 18, no goal, a condition noted in the setup, no age or height, under a healthy
  weight), or the 4 weeks hold enough and the rides and workouts are not known. `count`: they hold too little; the days of food,
  the days with a weigh-in and the days between the first and the last, as they are, with no "of 20" and no cap. `offer`: `logGoal()`
  has a number, and D86's card shows alone. `fits`: no offer, and both readings of the days with little food are believed and less than
  200 kcal from the goal in use. `none`: every other case, in one neutral sentence. *Else*: an answer for each reason; but "never under
  1200" tells somebody that their log asks for less, and nobody is told what the app thinks of them.
  **No number and no direction from the log before the rule's own thresholds.** A log with gaps reads low, more days do not average
  that away, and the app cannot see the gaps. In made-up people who leave out a fifth of their food, a blend of formula and
  log is 300 kcal or more too low for 33 of 100 on day 14, 54 on day 21 and 61 on day 28; the formula alone for 12. A word about the
  direction on day 21 names the wrong side for 21 of 100 of those who would read it. The decision rests on this. That a blend is
  no closer with a full log is *not* shown: how far real needs lie from the formula was assumed (a spread of 10 %), not found, and
  the comparison turns with it. So no figure of accuracy stands on the screen; the sheet's own note, "real needs differ by 10% or
  more", stays.
  **What it holds, not how long it took.** The first answer comes on day 22 at the earliest, on day 23 with a weigh-in every
  morning, and for many on no fixed day: with food on 5 days of 7 and 2 weigh-ins a week half have it by day 34, with exactly one weigh-in
  a week nobody ever has. So the box names what the last 4 weeks must hold, names no day, and says "can". The words "accurate",
  "exact" and "measured" are not used: the log's number is closer than the formula only for a full log.
  **On the Food page** two things stand under the goal: the word "an estimate" at every worked-out goal, and, for those the log can
  ever answer (`logAsked()`), "4 weeks of logging can check it". Neither reads the food log, so the page opened at every meal shows
  the same each day. *Else*: the counts there too, which would flip on that page and press people to log.
  **Not stored and not shown elsewhere, on purpose.** The state is worked out each time the sheet draws; it can change from one day to the
  next, and back. Nothing of it is saved, synced, shown to friends or given to the coach, and there is nothing on Today, in a widget,
  a reminder or a toast. The box has no button and writes nothing; only D86's "Use it" and Undo write. A log that could not be
  read (its store's `loaded()` is false) gives no box: "food on 0 days" would be false.
  **What stays open**: nobody real has logged 4 weeks with it yet, and on about 8 of 100 days the answer is another one than the day before.

## 11. The Android app (3.8.0, 3.9.0)

Stage 1 of the native apps (the rider's evaluation of 2026-12-09): today's app as a real Android app whose bike and
strap reconnect by themselves. Stage 2 (3.9.0, §11.5): a ride keeps recording with the screen off or the app in the
background, with a live notification. Stage 4 (3.12.0, §11.7): Health Connect, floating numbers, a home-screen widget and
reminders with the app closed. App 1.5.0 (4.1, D64): the trackers' reminders, barcodes and photos. App 1.6.0 (4.3, D66):
drinks and foods to Health Connect. App 1.7.0 (4.4, D67): the camera for a film of an exercise. Not yet: the Play Store,
iOS.

### 11.1 Shape

- `android/` is a Gradle project (AGP 8.7.3, Kotlin 2.0.21, compileSdk and targetSdk 35, minSdk 26 = Android 8;
  libraries: androidx.webkit and androidx.core; Health Connect's client, Kotlin coroutines and, 1.5.0, Google's code scanner
  for §11.7). One activity, `MainActivity`, shows the live site
  `https://didierduval.github.io/momentum-bike/` in a WebView, edge to edge (the root's padding keeps the page clear of
  the system bars, the camera and the keyboard, so the page adds nothing for them: D73), zoomed by Android's font size (below):
  a web release reaches the app at once and
  the service worker keeps it working offline (a first launch without internet shows a native Try again). Links to
  other sites open the browser; Back goes back in the page and, on its first page, sends the app to the background
  (a ride keeps going). Momentum links open the app once Android has verified them: that needs
  `https://didierduval.github.io/.well-known/assetlinks.json`, i.e. a user-site repository (not made yet; the file
  is ready in `android/well-known/assetlinks.json`, android/README.md says where it goes; until then Android's app
  settings can turn "Open supported links" on).
- **Text size (app 1.3.1, `PageZoom.kt`).** Android's font size (Settings › Display › Font size) zooms the whole page,
  text, icons and gaps together, the way Chrome's page zoom does: `WebView.setInitialScale(zoom × density × 100)` (it
  counts physical pixels) on a page with `width=device-width` and no wide viewport (WebView's default) lays the page out
  `zoom` times narrower and shows it `zoom` times bigger (Blink's `PageScaleConstraintsSet::AdjustForAndroidWebViewQuirks`
  divides the layout width by that initial scale). So media queries, `vw` / `dvh`, `getBoundingClientRect` and the fit
  rule (UX §4.6) all work in a smaller page of CSS pixels, as in Chrome, and a fitted number stays in its box.
  `textZoom = 100`: WebView's own text zoom grows the text alone, which pushed the fitted ride numbers out of their
  boxes before 1.3.1. The zoom is the font scale from 100 % to 200 %, as far as the page keeps 320 × 360 CSS px of the
  window without its system bars (the keyboard never counts): narrower, the ride screen loses its right column;
  shorter, the power tile loses its zone pill and the workout player its Pause row. A font size under 100 % leaves
  100 %. On the rider's Pixel (448 dp wide, font 150 %) that is 140 % upright and a little over 100 % turned.
  `onConfigurationChanged` (the activity stays: `configChanges` has `fontScale` and `density`) applies a change without
  a reload, so a ride keeps going; turning the phone, split screen and picture-in-picture (100 %) work it out again.
  Checked on that Pixel (11 Dec, debug build): the page is 320 × 648 CSS px at scale 1.4, the ride screen and Train
  fit, and Floating numbers took the same page to 100 % and back to 140 % without a reload. What Chrome does (Chromium's
  source, Dec 2026): its page zoom is its own setting (⋮ › Zoom, Settings › Accessibility › Default zoom), which the
  font size does not set (HostZoomMap's adjustment for the OS font scale ships off); the font size reaches a page only
  through text autosizing, which Momentum's `text-size-adjust: 100%` turns off. The rider's Chrome showed the site at
  133 %; the app shows it a little bigger there, as far as the 320 CSS px floor allows. Limits: in the page's full
  screen (Full screen while riding) Blink holds the page scale at 1, so the page shows at 100 % there; canvases (the
  charts) keep `devicePixelRatio` and are drawn up to the zoom, a little soft.
- The bridge: `WebViewCompat.addWebMessageListener` puts a `MomentumNative` object into pages of Momentum's origin
  only (debug builds also `http://localhost:5173`, reached on the phone with `adb reverse tcp:5173 tcp:5173` and opened
  with `adb shell am start -n io.github.didierduval.momentum/.MainActivity --es url 'http://localhost:5173/?sw=1'`; `?sw=1` turns the
  dev server's offline cache on, otherwise an unplugged phone cannot load the pages it has not opened yet).
  Messages are JSON text. A request `{ id, op, args }` gets one reply `{ id, ok: true, result }` or
  `{ id, ok: false, error: { name, message } }`, rejected on the web side as a DOMException of that name and text.
  Events `{ event, … }` go to the page that said `hello` last; `hello` (protocol 1, app version, Android version,
  notification permission) also closes what an earlier page left open: Bluetooth links, speech, the screen kept on.
- `js/native/install.js` is the first import of js/app.js: with `MomentumNative` it installs `navigator.bluetooth`
  (`js/native/bluetooth.js`) and the rest (`js/native/platform.js`); in a browser it does nothing. The rest of the web
  app does not know it runs in the app, except that it counts as installed (no Install card).

### 11.2 Bluetooth

- The app's half (`Ble.kt`): `ble.requestDevice` shows the app's own chooser (Web Bluetooth filter semantics, devices
  listed as heard, strongest first; it asks for "Nearby devices" on Android 12+ or location on 8–11, and offers to
  turn Bluetooth on); `ble.getDevices` and `ble.forget`: a picked device is remembered with the services the page asked
  for, so js/ble/base.js's silent reconnect (`reconnectKnown()`, behind a flag in Chrome) works; `ble.watch` /
  `ble.unwatch`: a scan for that address, its first advertisement is the event `ble.advert` and ends it (15 s at
  most); `ble.connect`: an LE link and service discovery, answered with the GATT table (services, characteristics with
  `handle` = Android's instance id and their properties); `ble.disconnect`; `ble.read`, `ble.write`, `ble.notify`
  (the CCCD, notify preferred over indicate). One operation at a time per device (Android's rule), 10 s each; a
  connect gets 25 s (base.js gives up first). Events: `ble.value { id, handle, bytes }`, `ble.disconnected { id }`
  (a link that was up dropped), `ble.advert { id, rssi }`.
- The web half (`js/native/bluetooth.js`) behaves like Chrome on Android as tests/fakes/fake-bluetooth.mjs models it,
  so js/ble/* runs unchanged: one object per device; one tree of service and characteristic objects per connection
  (older ones fail with "GATT Characteristic no longer exists."); only the services the page asked for;
  `characteristicvaluechanged` after reads too; `disconnect()` fires `gattserverdisconnected` at once and cancels a
  pending connect with AbortError; a drop fails the operations in flight with "GATT Server disconnected while
  performing a GATT operation.". tests/native-app.test.mjs runs js/ble/hrm.js on it (pick, drop and reconnect,
  silent reconnect through getDevices()).
- Errors the UI reads: Bluetooth off → "Bluetooth adapter is off." (base.js BT_OFF_RE: the 'bt-off' copy, at connect
  too, where Chrome only says "Connection attempt failed."); the permission refused → NotFoundError "Bluetooth
  permission has been denied." (code 'permission'); Cancel → Chrome's "User cancelled the requestDevice() chooser.".

### 11.3 Files, sharing, speech, alerts, screen

- Downloads: a click on an `<a download>` with a blob: or data: link (from code or a tap) goes to the app in 768 KB
  pieces (`app.fileBegin`, `app.fileAppend`…) and is saved to Downloads with a toast (`app.saveFile`; MediaStore on
  Android 10+, the Downloads folder with the storage permission on 8–9). A calendar file (.ics) opens in the calendar
  app instead (`app.openFile`), or is saved when no app opens it.
- `navigator.share` / `canShare` with any files (`app.share`: the share sheet), `navigator.clipboard.writeText`.
- `speechSynthesis` and `SpeechSynthesisUtterance` on Android's text-to-speech: the installed voices (lang as a BCP 47
  tag), a queue, `start` / `end` / `error` per utterance, `cancel()` → `interrupted` for the one speaking and
  `canceled` for the rest, a watchdog so `speaking` never sticks.
- The interval alert's notification: `Notification.permission` / `requestPermission()` (POST_NOTIFICATIONS on
  Android 13+) and `registration.showNotification()` / `getNotifications()`: one notification per tag on the channel
  "Alerts"; a tap opens the app.
- `navigator.wakeLock` keeps the screen on (FLAG_KEEP_SCREEN_ON) and, like Chrome, lets go when the page is hidden;
  `storage.persist()` → true (an app's storage is not evicted); `matchMedia('(display-mode: standalone)')` → true;
  `window.open` to another site → the browser; `<meta name="theme-color">` → the colour behind the status and
  navigation bars, with light or dark icons.
- The WebView's own: geolocation (with the app's location prompt), the file picker (Restore, imports; any file type),
  vibration (the VIBRATE permission), IndexedDB and the service worker.
- **A photo from the camera (1.5.0)**: a file field for images with `capture` (js/ui/tracker-parts.js `photoButtons`) opens the
  phone's camera app, which fills a file in the app's cache (`Platform.newPhoto`, handed over by the FileProvider); without
  `capture` the picker shows photos only. No camera permission: Android asks for it only in an app whose manifest names
  CAMERA, so ours must never name it (tests/app-release-4-1-0.test.mjs). A photo goes when the next one is taken (not when the
  camera opens: going back leaves the page the one it has) and when a page starts. hello lists `camera`, and the page then
  shows both buttons, as Chrome does; with an older app it keeps the one that chooses.
- **A film of an exercise (1.7.0, D67)**: the same with a field for videos (js/ui/film-sheet.js): the camera app fills
  `film-….mp4` in the same folder (`Platform.newFilm`), at most 90 s, as long as the page looks at; a camera app that keeps it
  elsewhere says where, and the page gets that one. The film goes as soon as the sheet closes (`app.filmDone`), and when a
  page starts. No permission either. hello lists `film` (tests/app-release-4-4-0.test.mjs).

### 11.4 Build, sign, install

- Build in `android/` with JDK 17 (`JAVA_HOME`): `gradlew assembleDebug` or `gradlew assembleRelease`
  (android/README.md). On this PC Claude's shell needs `JAVA_TOOL_OPTIONS=-Djdk.net.unixdomain.tmpdir=C:\no-such-dir`
  (Java's Unix-socket pipe fails there with "Unable to establish loopback connection"; this forces its TCP fallback).
- One signing key for every build: `~/.momentum-android/momentum-release.jks` with `signing.properties`, outside the
  repository. Android installs an update only with the same key, and an uninstall deletes the app's data (the rides):
  the folder must be kept safe.
- The app and the Chrome app have separate storage: moving over is Backup in Chrome, then Restore in the app, once.
- 3.9.0 is the APK's versionName 1.1.0 (versionCode 2); 3.8.0 was 1.0.0 (1). An APK from before 3.9.0 still runs the
  newest web app: its hello has no `live` feature, so the page never asks for the notification. App 1.3.1
  (versionCode 5, after web 3.14.0) changes the app alone: Android's font size as the page's zoom (§11.1). App 1.5.0
  (versionCode 7) goes with web 4.1.0; with an older page it offers nothing new, as that never asks for it. Its scanner library
  adds one permission, `ACCESS_NETWORK_STATE` (granted at install, no question), and 0.3 MB. App 1.7.0 (versionCode 9) goes
  with web 4.4.0.
- `gradlew testDebugUnitTest` (1.5.0) runs what needs no phone: when a reminder rings next (`RemindTimes.kt`).

### 11.5 Recording with the screen off (3.9.0)

- **The page keeps recording; nothing is recorded twice.** A workout's steps, the bike's resistance, laps, alerts
  and the voice all live in the web app, and a recorder in Kotlin would have to repeat them. What stopped a ride in
  the app was Android, not the page: a background app is frozen within seconds (the cached-app freezer) and the
  processor sleeps with the screen off. So while something is live, the app runs a foreground service, and the page
  goes on as with the screen on.
- **`LiveService`** (`Live.kt`) runs while a bike ride (free or a workout), an outdoor walk, run or ride, a strength
  workout or a session between its parts is live, with a partial wake lock (`Momentum:live`; 12 h at most, a safety
  net). Type `connectedDevice` for the bike and the strap (Android 14+ wants "Nearby devices" granted: the bike's
  pairing asked for it), plus `location` for an outdoor activity's GPS (the location permission granted). A workout
  with neither still runs as `connectedDevice` when Nearby devices is granted (Android checks the permission only; to
  explain in a Play review). Not `health`: it needs "Physical activity" or a body-sensor permission for nothing here.
  The service always calls `startForeground()` before it may stop (Android ends an app whose service stops before
  that); `stopWithTask`: swiping Momentum away from Recents ends it with the page (crash recovery offers the ride).
- **`AppWebView.keepShown`**: during a bike ride or an outdoor activity the WebView does not hear that its window went
  away (`onWindowVisibilityChanged`). Chromium would otherwise treat the page as hidden, and in the app a hidden page
  stops outright (stop in background; seen on the Pixel: not even DevTools got an answer until the app came back); a
  workout's countdown, the demo bike, the resistance steps and the voice would stop with it. The page stays `visible`
  (no visibilitychange, so no hidden-page work either: D13's release does not apply during a ride anyway), and nothing
  is drawn (`requestAnimationFrame` waits for the screen). A strength workout keeps the away rule (D35): its page is
  hidden as before, so it holds still while away and its notification keeps the time it went away with; the service
  only keeps it alive (no freezing, no kill). The WebView's renderer keeps the default priority policy (important,
  also when not visible), so it lives as long as the app. Since the page cannot tell it is off screen, 1.4.0 (3.15)
  says so: `live.shown { shown }` (Live.onShown / onHidden, from MainActivity.onStart / onStop) feeds live.js's
  `away()`. A ride's interval or heart-rate alert while Momentum is off screen (the screen off, another app in front)
  then still plays in the page as set, and also posts its notification, with the "Now …" line: `alertPlan`'s `away`,
  `silent` when the page plays a sound or the voice itself (app.notify's `silent`: a group that lets only its
  summary alert, with no summary, as NotificationCompat's setSilent does). A vibration counts only as the app's own
  (`buzz`: app.vibrate, §11.6 "Vibration for cues and alerts"): Android takes the WebView's for touch feedback
  (`usage: TOUCH`), dropped when that is off, as on the rider's Pixel (1.4.0's phone check), and then the
  notification's own buzz is the only one. Back on screen, `onShown` closes it (ride-alert.js `closeAlerts`), as a page shown again does in Chrome.
  Before 1.4.0 such an alert never reached the notification in the app.
- **The bridge**: `live.show { title, text, paused, pausable, pause, resume, end, keepShown, bluetooth, gps }` starts
  the service or posts new words and answers `{ running }` (false: Android refused — no permission for any type, or
  the app is not on screen: Android refuses a foreground service to an app in the background, so the app asks only
  between onStart and onStop, and a ride that went live in the background, by pedalling, gets it the moment Momentum
  comes on screen (`Live.onShown`); the page asks again on its next tick too);
  `live.stop`. The events `live.action { action: 'pause'|'resume'|'end' }` and, 1.4.0, `live.shown { shown }`
  (above). hello lists `live` among its `features`;
  hello (a new page) and the app's end (onDestroy, the page's process gone) stop the service.
- **The notification** (channel "Rides and workouts", low importance: no sound): the title "Ride · 12:34" (a
  workout's name, an outdoor activity's sport; "· paused"), the values "182 W · 134 bpm · 87 rpm · 12.40 km" (power
  and cadence on a bike ride only), public on the lock screen, shown at once (`FOREGROUND_SERVICE_IMMEDIATE`),
  category workout, posted again when the page's words change (once a second at most: the time). Pause and Resume (a
  PendingIntent to the service) act at once; End (a PendingIntent to the activity, so the lock screen asks to unlock
  first) pauses and opens the activity's own screen (`livePin()`), where Finish is one hold away: a tap in a pocket
  never ends a ride. POST_NOTIFICATIONS is asked once, the first time something is live (Android 13+); asked means
  answered (Allow, or Don't allow: Android then gives a rationale): a question Android cancelled because Momentum had
  left the screen, or one swiped away, is asked again next time. Without it the service still runs and shows only in
  Android's list of active apps.
- **The web half**: `js/native/live.js` — `liveNotice(now, t)` (pure) and `createLiveService(bridge, { read, act, t })`:
  `live.show` on a change, then every second while something is live and the words changed, `live.stop` once nothing
  is. app.js `liveNow()` reads the numbers each screen shows (a ride's moving time and live values, an outdoor
  activity's moving time, a workout's clock); `liveAct()` pauses or resumes the live activity, and End goes to its
  pin; it syncs on the ride's and the workout's state changes and on outdoor updates (onOutdoor), then on its own
  tick. Tests: tests/native-live.test.mjs.

### 11.6 Keeping the app and Chrome in step (the rider's rule)

One web app, two shells: a feature is written once in the web code and reaches Chrome and the Android app with the
same release. A new feature goes to both whenever the platform allows it and it makes sense there. A difference is
allowed only when one side cannot do it (or it makes no sense there), and it is written down below with its reason;
a difference that can be closed is a gap, with when it closes. tests/parity.test.mjs holds the list: every
`navigator` member the web code reads, a watched set of other browser features (notifications, speech, full screen,
picture-in-picture, downloads…), every op and event of the native bridge, and the manifest's app features, each
pointing to its row here. Anything new fails that test until its other side is decided. A release that changes
either side is tried on both: Chrome on the phone and the app's debug build (android/README.md).

| Feature | Chrome | Android app | How, or why not |
|---|---|---|---|
| Bluetooth bikes and straps | Web Bluetooth | bridge | js/native/bluetooth.js over Ble.kt (§11.2) |
| Bluetooth machines (treadmill, rower, cross-trainer) | Web Bluetooth | bridge | the same path: the bridge passes every service the page asks for, so FTMS and RSC need nothing new (D55) |
| Reconnect by itself | only with a Chrome flag | yes | Chrome keeps getDevices() and watchAdvertisements() behind chrome://flags; the app remembers the devices picked (§11.2) |
| Save and open files | downloads | bridge | 768 KB pieces to Downloads; a calendar file opens the calendar (§11.3). The app says whether the file was written (4.17.1: a failed backup stops Replace); Chrome never tells |
| Share | share sheet | bridge | app.share, files included |
| Copy | clipboard | bridge | app.clipboard |
| Spoken cues | speech | bridge | Android's text-to-speech (tts.*) |
| Alert notifications | notifications | bridge | the channel "Alerts" (app.notify); the permission comes through Notification.permission. Chrome notifies from a hidden page; the app, whose ride keeps the page shown, when Momentum is off screen (1.4.0: live.shown, `silent` while the page sounds the alert itself; §11.5) |
| Screen stays on | wake lock | bridge | FLAG_KEEP_SCREEN_ON (app.screenOn) |
| Storage kept | persist() | bridge | an app's storage is never evicted |
| Installed look | installed app | bridge | display-mode standalone, the theme colour behind the system bars, no Install card |
| Clear of the status bar, the camera and the gesture bar | the page leaves the room (`--safe-*`) | the app does, the page adds none (4.9.1) | both at once left an empty band above and below every page (D73) |
| Other sites and mail links | a new tab | bridge | the browser or the mail app (app.open) |
| Location for outdoor activities | yes | same | the app asks Android for location |
| Vibration, sounds, offline, updates and the rest | yes | same | the WebView's own: a tap's vibration, audio, service worker, IndexedDB, languages, the file picker |
| Vibration for cues and alerts | the page's own | the app's own (app.vibrate, 1.4.0) | Android takes a page's vibration for touch feedback, dropped when the phone has that off: the rider's Pixel drops every one, alerts and workout cues included. The app's counts as a notification's, so cues, alerts and events buzz as the phone's notifications do; a tap's buzz stays the page's on both sides (feedback.js `tapBuzz`; a tapped connect's, a manual pause's or resume's cue included: `TAP_CUES`). Chrome cannot choose (3.15) |
| Recording with the screen off, live notification | no | yes | Chrome cannot keep a page running with the screen off; it keeps the screen on instead (§11.5) |
| Full screen while riding | yes | yes | the WebView's full screen through WebChromeClient.onShowCustomView, the system bars hidden; Back leaves it (app 1.2.0) |
| Shortcuts on the app icon | yes, fixed | yes | 4.16: Chrome's are the manifest's six (Start ride `#/ride?go=1`, then water, the fast, weight, scan, search by their action links `#/do/<action>`, §11.7; 4.17.1 the fast's opens its page, where one more tap starts or ends it): in English, as a manifest has one language, in its order, as many as the phone shows; a web app can neither change them nor put one on the home screen by itself. The app's are the rider's choice (Settings › General › Shortcuts, the row only in the app), in the app's language (shortcuts.set), and any of them goes on the home screen from there (shortcuts.pin); the same links. With Momentum already open, Chrome takes them from the launch queue (launchRide, linkInUrl) and the app sets the hash, never a page load, and a live activity stays on screen as it is (redirectFor). App 1.2.0's manifest Start ride (res/xml/shortcuts.xml) is off: its label followed the phone's language |
| Accounts and sync | Google's button, or a code by email | Android's sign-in sheet | Google refuses its sign-in page inside an app's web view, so the app signs in with Credential Manager (auth.google, Auth.kt) and hands the page the same ID token; sync itself is the web code's on both (§12) |
| The keyboard under a sheet (4.0, 4.16.1) | it lies over the page: the sheet moves up | the page gets shorter: nothing to lift | one state for both, `data-keyboard` (`keyboardRoom`, `pageHeights` in js/ui/dom.js, D80) |
| Friends in the bar, Progress on Today (4.15) | yes | same | the page's own on both sides (D79) |
| Consent for health data on the server (4.14) | the sheets and the switch | same | the page's own on both sides (D78). The privacy link: a new tab in Chrome, the browser in the app (app.open), because a page of this site would open inside the app |
| Momentum links open the app | yes, when installed | gap | verified links need assetlinks.json on a didierduval.github.io site: the file is ready (android/well-known/), the repository waits for the rider's OK |
| Floating numbers | yes | bridge | Chrome: video picture-in-picture; the app: Android's picture-in-picture of the activity, which shows the same picture (pip.*, js/native/pip.js, §11.7) |
| Which floating numbers, how many (3.15) | yes | yes | the page draws the window, so `display.float` reaches both; Chrome's Document picture-in-picture (any page in the window) is desktop-only (Chrome 116+), not on a phone: not worth it (D58) |
| Notification numbers (3.15) | an alert's notification | the live notification and an alert's | `display.notify`: the app's live notification line (live.js `noteValues`, no native change) and, on both sides, an alert notification's "Now …" line; Chrome has no live notification (row above) |
| Reminders when the app is closed | no | yes | the workouts': Chrome cannot schedule a notification, so its reminders go through a calendar (the app offers that too); the app posts them itself with Android alarms (remind.get, remind.set, §11.7) |
| Health Connect | no | yes | a browser has no way into Android's health data; the app writes rides and workouts as exercise sessions (never an activity added by hand, 4.19: `healthSession` answers null for it, D84), the weight log's weigh-ins and the rider's own height both ways, and (4.3 with app 1.6.0) drinks and foods, written only (health.*, §11.7, D66). An older app has all but drinks and foods, and the page offers it only what it can do |
| Home-screen widget | no | yes | a web app cannot put a widget on Android's home screen; the app's shows the week's minutes against the goal and Start ride (widget.update, §11.7); 1.4.0: the parts the rider chooses (Settings › General, the row only in the app), with a setup screen (D58); 4.16: three more (one thing at a glance, today, quick starts) from the same payload (`glance`), each with its own setup screen; their buttons are the action links Chrome's shortcuts use |
| Food, water, fasting, vitamins, height, Today, the AI coach (4.0) | yes | same | the page's own on both sides: the logs in IndexedDB and the cloud (D59), the pages (D61), plain `fetch` to Open Food Facts and the AI provider (D62) |
| Body measurements and body fat (4.7) | yes | same | the page's own on both sides: a log like the others (D59) and arithmetic on the device (D70). Nothing goes to Health Connect now: an estimate is no measurement, and any new kind there needs an app version of its own |
| Barcode on packaged food (4.0) | the camera reads it, where the browser has BarcodeDetector; else the number typed | Google's scanner (scan.code, 1.5.0); else the number typed | the WebView has no barcode reader and the app gives no page the camera, so Google's own scanner opens over the app and hands back the number: no camera permission (§11.7). An app before 1.5.0 or a phone without Google Play services: the number, its field ready at once |
| A photo for the AI (4.0) | on a phone two buttons: take one, or choose one | the same (1.5.0) | a file field on both (§11.3). Chrome on Android opens the camera or the gallery, never both, hence two buttons (`photoButtons`, js/ui/tracker-parts.js), and the app does the same; an app before 1.5.0 has the one that chooses. The AI's answer comes by plain `fetch` (D62) |
| A film of an exercise (4.4) | on a phone two buttons: film now, or choose a video | the same (1.7.0) | a file field on both, as for a photo (§11.3). The app's camera fills a file in the app's own folder, deleted as soon as the page is done with it (app.filmDone); Chrome's may leave the video in the gallery, and the page says so. An app before 1.7.0 has the button that chooses. Following the body, the figure and the words are the page's own on both (D67) |
| The walkthrough (4.10) | yes | same | the page's own on both sides (D74): Back closes it or goes one step back on both, and no browser feature is needed that Safari lacks |
| The setup, blood results (4.9) | yes | same | the page's own on both sides (D72). Its reminders go the way of each side: the app posts them and asks once for the permission, Chrome gets one calendar file at the end. Back goes one question back on both: the questions are entries in the history, the only thing the app's Back knows |
| The plans and admin/ (4.11) | yes | same | the page's own on both sides (D75): the test is in localStorage, which admin/ shares with the app. A file is saved by a download in a browser and copied as text in the app, whose bridge belongs to the app's page. Real buying will differ: each store wants its own (§13) |
| Friends: shares, cheers, challenges (4.12) | yes | same | the page's own on both sides: plain `fetch` to the server, a file field for pictures and videos, the QR code drawn by the page, a link through the share sheet (D76). A cheer's buzz goes through the app there (row "Vibration for cues and alerts"). With the screen off the app keeps the ride's page awake, so cheers still sound; Chrome shows them when the screen is on again. Neither rings while Momentum is closed: that needs push (docs/social/README.md §7) |
| A short video for friends (4.12) | recorded anew by MediaRecorder from a canvas, without sound | same | the WebView has both. A browser without them (an older iPhone) sends the film itself with its place and date blanked (`cleanMp4`, js/social/media.js); an iPhone's Safari and WKWebView write MP4, Chrome and the WebView MP4 or WebM, and both play each other's MP4; a WebM from an older Chrome plays on newer iPhones only |
| The search (4.6) | yes | same | the page's own on both sides. "/" and Ctrl+K need a keyboard. What only the app has (the widget, Health Connect) is found only there (D69) |
| The person in the exercises (4.22) | yes | same | the page's own on both sides (D87): a silent video from memory, which the WebView plays without a tap (`mediaPlaybackRequiresUserGesture` is off). Loading ahead asks `navigator.connection` whether this is mobile data; Android's WebView has it too, a browser without it (Safari, Firefox) loads only each workout's own clips |
| An activity added by hand (4.19) | yes | same | the page's own on both sides: a sheet, a record like every other and the counting on the device, so the web release alone brings it (D84). It needs no bridge call of its own: Health Connect gets none of them (the row above), and what goes to friends leaves them out |
| Reminders for the weigh-in (D54) and the height (4.0) | a calendar | its own (4.2 with app 1.5.0), or a calendar | as in the next row: by name, so the web release alone brought them (D65) |
| Reminders for a fast (before it starts, the window's opening, forgotten) and the week | a calendar for the fast's start and the window's opening; none for the rest | its own (app 1.5.0) | by name as in the next row, so the web release brings them (docs/reminders.md). A forgotten fast and the week's summary follow the logs and records, which a calendar cannot know: Chrome has none of them |
| Buttons in reminders, Later and quiet hours | no | yes (an app that lists `remindActions`) | Chrome cannot post a reminder at all while Momentum is closed (no scheduled notifications without a push server, which Momentum does not have). In the app: Add a glass and Taken are done in the background, kept by the app and done by the page through the logs' stores when it runs (remind.actions, remind.done, the event remind.action); End the fast opens its sheet; Later posts it again; quiet hours move a reminder to their end (remind.prefs). The fast's timer in the notifications needs `fastTimer` (docs/reminders.md) |
| Reminders for water, vitamins and fasting (4.0) | a calendar | its own (1.5.0), or a calendar | Chrome cannot schedule a notification, so it keeps the calendar and its sheets say what the app can do; the app keeps each reminder by its name and posts it with Momentum closed (remind.list, remind.put, remind.exact, §11.7). An app before 1.5.0: the calendar |
| Text size | Chrome's page zoom (⋮ › Zoom, Settings › Accessibility) | Android's font size as the page's zoom | both zoom the whole page, so fitted numbers stay in their boxes; the app's is setInitialScale with textZoom = 100, up to where the page keeps 320 × 360 CSS px, and 100 % in the page's full screen (§11.1, app 1.3.1) |

### 11.7 Phone extras (3.12.0)

What only an Android app can do, plus the floating numbers the WebView could not open. The app's half: `Phone.kt`
(routes `health.*`, `pip.*`, `widget.*`, `remind.*`, `scan.*`), `HealthConnect.kt`, `Pip.kt`, `Widget.kt`, `Reminders.kt`
(with `RemindTimes.kt`), `Scanner.kt`; the
page's: `js/native/health.js`, `js/native/pip.js`, `js/native/phone.js` (pure payloads and the calls) and
`js/ui/phone-extras.js`, which wires them to the app's events and is `ctx.phone` (null in a browser), with
`js/ui/phone-reminders.js` (4.1) for the trackers' reminders. hello's
`features` lists `health`, `widget`, `remind` (1.4.0 also `widgetParts`, 1.5.0 also `reminders` and `camera`, 1.7.0 also
`film`; with docs/reminders.md `remindActions` and `fastTimer`) and, when the
phone has picture-in-picture, `pip`, with Google Play services (1.5.0) `scan`; an app from before has
none of them, and the page then offers nothing of this. Tests: tests/native-phone.test.mjs, tests/app-release-4-1-0.test.mjs,
tests/app-release-4-2-0.test.mjs, tests/app-release-4-3-0.test.mjs, tests/reminders-more.test.mjs.

- **Health Connect.** Settings › General › Health Connect, a switch shown in the app only (`APP_ONLY_ROWS`), is the
  only place that asks for its permissions (Health Connect's own screen: on Android 14 and later through Android's
  runtime permission request, as AndroidX's contract intent needs an ActivityResultRegistry the plain MainActivity
  lacks; on 13 and earlier through Health Connect's contract): write exercise, heart rate, power, active
  calories, distance; read and write weight and height; 1.6.0: write hydration and nutrition. On sticks only with exercise granted; off stops sending and
  leaves the permissions (Health Connect's settings take them back). Without Health Connect (Android 8–13 without its
  app) the row offers the Play Store. Each saved ride or workout, not a demo and (4.19.0, D84) not an activity added by
  hand, is `health.writeSession { id, version,
  sport, start, end, title, notes, hr, power, kcal, distanceM }`: an exercise session (a bike ride is stationary
  biking; an outdoor walk, run or ride, strength, stretches (4.20: mobility goes as one), yoga and Pilates their own types; 3.13's machines running
  on a treadmill, a rowing machine and an elliptical) with heart rate, power (bike rides, rowers, cross-trainers), active
  calories and distance (not strength) as records of their own. Each has the client id
  `<ride id>-<part>` and the save time as its version, so a renamed ride or a cleaned heart rate replaces its copy
  instead of adding one; a deleted ride is `health.deleteSession { id }`, also one deleted on another device when a
  sync takes it away (3.13). Rides saved before the switch went on are
  not sent. `health.read { type: 'weight'|'height', since, until, limit }` (newest first, `{ time, value, id, source,
  mine }` in kg or cm) and `health.write { type, value, time, id, version }` link the weight log (D54; 3.12,
  js/native/health-weights.js): a weigh-in added or changed in Momentum is written with the log's id, so writing it
  again replaces it; at start and whenever the app comes back to the front, the last 30 days' weigh-ins of other apps (a
  smart scale's) come into the log once each as `hc-<record id>`, never written back, and one deleted in Momentum stays
  deleted (its id is kept on the phone, localStorage `momentum.health.weights`); another app's within 15 min and
  0.05 kg of a log entry (its copy of one) is skipped and kept out the same way (3.13). `health.remove { type, ids }`
  takes the log's own weigh-ins out again when they leave the log: deleted here, on another device (sync) or by a
  Replace restore (3.13; Delete all leaves Health Connect alone, as for rides). The store's load writes nothing (its
  event says `loaded`); a restore or a first sync writes its newest 50. `HealthRationaleActivity` is the privacy text Health
  Connect links to: whatever Momentum asks for must be named in it, in three languages (a test looks). It keeps clear of the
  status bar by itself (`fitsSystemWindows`): from Android 15 on a window draws behind it, and until app 1.6.0 half the title
  was covered. The client is connect-client 1.1.0-beta01: 1.1.0 wants compileSdk 36 and a newer AGP.
- **Heights, drinks and foods in Health Connect (4.3, D66; js/native/health-logs.js).** The same rules, for three logs of
  `ctx.health`: `logChanges(next, prev)` compares two states of a log (the same object: unchanged), one change is sent after
  the other, and right after the start the app is asked first what is allowed. The rider's own heights go through
  `health.write`, so an app from 1.3.0 on has them; one height comes in at the start, when the app comes back to the front and
  once the log is read (`heightFromHealth()`; its id is kept in localStorage `momentum.health.heights`). Drinks and foods
  need app 1.6.0: `health.writeLog { type: 'water'|'food', entries }` → `{ written }`, an entry of `{ id, version, at, ml }`
  or `{ id, version, at, name, meal, kcal, protein, carbs, fat, fiber, sugar, sodium }` (g, null: not known), and
  `health.remove` for both. `HealthRecords.kt` makes the library's records: intervals of one second, as Health Connect wants
  an end after the start, and never later than now. One it does not accept is left out alone.
  `health.status` also has `asks`, what this app can ask for, beside `granted`; `healthMore()` is the difference, and
  `health.enable` asks for it. After each look at the status phone-extras.js emits `health-connect`, so Settings follows
  what was changed in Android's settings. Tests: tests/app-release-4-3-0.test.mjs, and on the computer
  `HealthRecordsTest.kt` with the library's own limits.
- **Floating numbers.** js/ui/floating-pip.js runs unchanged: js/native/pip.js gives the WebView the video
  picture-in-picture API it lacks (`document.pictureInPictureEnabled` once hello lists `pip`,
  `requestPictureInPicture()`, `exitPictureInPicture()`, `pictureInPictureElement`, the enter and leave events).
  Floating puts the picture (480 × 270) over the whole page and asks `pip.enter { width, height }`: the activity goes
  into Android's picture-in-picture, a 16:9 window showing just that picture, while the ride goes on recording (§11.5).
  Back to full screen or the window closed: `pip.change { on: false }` → leavepictureinpicture, the picture goes back
  and the page shows again. The ride's end closes the window (`pip.exit`: the app goes to the background, as when the
  rider closes it). A phone without picture-in-picture has no `pip`: the ride menu has no Floating numbers, as in a
  browser without it.
- **Home-screen widget.** "This week" (3 × 2, resizable): the week's minutes, "of 150 min", a bar and Start ride, in
  the accent colour (Android 12+). The page sends `widget.update { minutes, goal, weekEnds, title, goalText, start,
  accent }` when it starts, after a ride or workout is saved, changed or deleted, and after a settings change (once
  per 600 ms) — the Train page's own numbers (weekProgress), in the app's language — and the app keeps the last one
  for every widget placed (`{ placed }`). From Monday 00:00 (`weekEnds`) it shows 0 until the next numbers; Android
  redraws it hourly. A tap opens the app; Start ride opens `#/ride?go=1`, the manifest shortcut's page, in the same
  document when the app is open (a live ride is not reloaded). With the bike off (Activities) there is no button.
  1.4.0 (3.15, D58): hello lists `widgetParts`, and Settings › General › Home-screen widget picks the parts
  (`display.widget`): the payload adds `items` (the parts, top to bottom) and the lines `strength`, `streak` (with
  `streakEnds`), `next` (with `nextEnds`; phone-extras.js works it out from the plans, as Train's Up next, and
  redraws on 'library') and `last`; `start` is '' without Start. Widget.kt shows the week and Start, then as many
  lines as the widget's height fits (`onAppWidgetOptionsChanged`), and hides a line whose end has come. The fit
  counts the layout's text at the phone's own font size (`linesFit`: Paint's font box at `applyDimension(SP)`, which
  follows Android 14's curve), the gaps in dp: a line is ~24 dp at 100 % and ~36 dp at 150 %, where fixed dp let two
  lines push Start out of the rider's widget (1.4.0's phone check).
  An older page sends no `items`: the week and Start, as before. 1.4.0's `WidgetSetup` (`android:configure`) answered
  OK at once, drew the widget and opened the app at `#/settings?open=widget` (`WIDGET_SETUP`, by its hash when the app
  is open); 4.16 makes it a screen of its own (below), whose button for the lines still opens that page.
- **Widgets and shortcuts (4.16).** Three widgets beside "This week" (Glance.kt): *at a glance* (2 × 2: one Today
  tracker, as water, the fast, food, vitamins, weight, measurements, height, or the week, the streak, the month's
  challenge, what is planned next; its value, line, bar and button), *today* (4 × 2: a row per tracker, each with the
  + of its Today tile) and *quick starts* (4 × 1: up to five actions). When hello lists `glance`, the page adds
  `glance { v, lang, items, links }` to `widget.update` (js/ui/glance.js), also after every log a tile shows and every
  30 minutes while it is open: an item is a Today tile's own data (value, unit, line, share of its goal, the words of
  its +) with its page, its end (`ends`) and whether its value stays after it (`keep`: a weight does, a day's water
  shows a dash); a running fast adds `fast { at, goalH }`, a live clock on the widget. Each widget keeps its own
  settings (`GlanceModel.Config`: what it shows, its button, its look: like the phone, dark or light; Momentum's accent
  or, Android 12+, the phone's colours), chosen in `WidgetSetup`, a native screen in the app's language
  (`Links.inAppLanguage`) that comes when a widget is placed and again from a touch and hold
  (`widgetFeatures="reconfigurable"`); the week's has it too. Every text is one line, sized to the widget's width at
  the phone's font size (`fitSp`), so a word never breaks ("Démarrer" did). A button opens the app with an *action
  link* (Links.kt: `momentum:do/<action>` → `#/do/<action>?at=<ms>`, stamped when it arrives; opened again from
  Recents, an old tap is not done twice). The page (js/core/app-links.js, js/ui/app-links-run.js) goes to the
  action's page and does what that page's own button does: a tile's + through the tile's own stores, with Undo, so
  Today, sync and Health Connect stay right; nothing else writes the rider's data. A link older than 10 minutes, seen
  before, or before the first setup only opens the app; during a live ride, workout or activity outside only water is
  done and the live screen stays, with nothing over it (4.17.1: a `popstate` without a state is a new address, no Back).
  In a browser `fasting` and `supplements` only open their page (4.17.1, `PAGE_ONLY`): any web page can hold a link, and
  one tap on it must not start a fast or tick a medicine. Water stays one tap there: harmless, and with Undo. The app icon's shortcuts are the rider's choice (`display.shortcuts`, Settings › General ›
  Shortcuts, at most 8; launchers show about 4): `shortcuts.set { items, words }` publishes them in the app's language
  (ids `do_<action>`) and relabels copies on the home screen; `shortcuts.pin` asks Android to add one there. App
  1.2.0's manifest shortcut is off (`android:enabled="false"`): its label followed the phone's language, and Android
  keeps its id "ride" for a copy pinned before, which turns grey and says where to add it again. The icons come from
  index.html's sprite (tools/make-action-icons.py).
- **The widgets know more (app 1.8.1, web 4.17.1).** *What is planned* opens itself: `items.next.open` is its own address
  (`addressOfItem()`, js/ui/up-next.js: `#/workout/<id>`, `#/combo/<id>`, `#/outdoor?w=<id>`, and for a ride `#/ride?pick=b:<id>`
  or `r:<seconds>`, where the Bike page makes it the next ride, says so and drops the word from its address; during a live ride
  or workout nothing is chosen). It never starts anything. `href` stays `#/workouts`, all that app 1.8.0 reads, and the app opens
  Train too when there is no `open` (a page from before), when it is none of these addresses (`GlanceModel.openable`, the link
  `momentum:open/…`) and once the day's end has come. *A running fast* sends `fast.after` beside `sub`, its line for after the
  goal; the app picks by the clock (`GlanceModel.fastLine`), and an inexact alarm that does not wake the phone
  (`setWindow`, RTC, 10 minutes) redraws the one-thing widgets at the goal. In a row of the Today widget it counts in a
  Chronometer, 13 sp down to 10 beside its name; too narrow for the seconds, it is hours and minutes as text
  (`GlanceModel.rowClockSp`). *A new day*: the button of the vitamins and of what was planned is the general one again
  (`nextDayButton`), as the page works out what a tap does; it named yesterday's pill, or was gone after a day with every
  dose taken.
- **Reminders with the app closed.** In the app, Settings › Goals › Workout reminders' first button is "Remind me on
  this phone", above Google Calendar and the calendar file: it saves the days and time like they do and calls
  `remind.set { on, days, time, title, text }` → `{ on, days, time, next, exact, notify }`. An alarm (AlarmManager)
  posts "Time for Momentum" on the channel "Reminders" (a tap opens the app) and sets the next one. 3.15: `text` is
  the rider's Reminder text (`goals.remindText`), else "Time to move"; the calendars take it as the event's title. The channel is
  high importance, so the reminder pops up on screen like the alerts: the first one, quiet (an icon and a sound), went
  unnoticed in the Pixel test, and as Android keeps a channel's importance once made, the new one has its own id
  (`reminders-v2`) and the old `reminders` goes (3.12 test builds only). It is exact when
  Android allows ("Alarms & reminders", usually off on Android 14+), else within 10 minutes. A reboot, an app update,
  a new time or time zone set it again (`ReminderReceiver`). Changed days or time move it; no days turn it off. The
  notification permission is asked when it goes on (Android 13+); refused, a toast says so. A plan's day reminders
  stay with the calendar. The words are the page's, and the app says them as they came: the page notes their language
  (localStorage `momentum.remindLang`), and its first start in another one sends them again (4.1; until then the old
  language stayed until the next change in Settings).
- **The trackers' reminders, each by its name (1.5.0, 4.1, D64).** Water and Vitamins have one switch, "Remind me on this
  phone", Fasting has two, for a fast's goal and for the next start (UX §7.74); 4.2: one each for the weigh-in and the height
  (D65, UX §7.75).
  `remind.put { name, on, ask, channel, title, text, hash, at, slots: [{ time, days, until, quiet }] }`
  keeps one whole, or takes it away (`on: false`, its notification too); the answer, also of `remind.list`, is
  `{ exact, notify, items: [{ name, next }] }`: what Android allows and the reminders that are on. `slots` ring on their
  weekdays up to a last day (`until`), never before `quiet` (epoch ms); `at` is one moment. Only the rider's own tap asks for
  the notification permission (`ask`); the alarm is set whatever the answer.
  The page sends a reminder that is on again at its start (so a new language reaches it too), when it comes back on screen,
  and 0.4 s after the settings, a log it follows or the day's workouts changed, but only if it came out different. Each has
  a channel of its own, `reminder-<name>`, named in the app's language, so Android's settings can silence one; and one
  notification, the newest. It says no more than that it is time: no name of a supplement on the lock screen. A tap
  opens the page it came with (`hash`, checked against Momentum's routes) as the widget does, by the hash when the app is
  open, so a live ride goes on (the ride's own guard asks, as for Back). When Android had ended the app in the background but
  kept its place among the recent apps, it starts over with its first intent and the tap follows before the page is there:
  then the page loads at the tapped address, and the first intent is not answered a second time (`MainActivity`, `pageThere`;
  1.5.0, also for Start ride and the widget's setup, which opened Today then).
  `RemindTimes.next` finds the next moment (14 days ahead, on the phone's clock; an hour the clocks skip moves on).
  **On time**: with exact alarms allowed, one alarm. Without, two: `setWindow` within 10 minutes, which Android holds back
  while the phone lies still (Doze), and `setAndAllowWhileIdle`, which comes then too. The moment they stand for is kept, the
  first to come posts and moves it on, so the other finds nothing due. `remind.exact` opens Android's "Alarms & reminders"
  for Momentum. This goes for the workouts' reminder too. All alarms are set again after a restart, an update, a new time or time
  zone, when exact alarms are allowed, and at each start of the app, as Android drops them when an app is force-stopped or
  exact alarms are taken back. Setting them again keeps a time that came up to an hour ago and has not rung yet
  (`RemindTimes.from`), unless the page has made it quiet meanwhile; what was missed longer ago, with the phone off, say, is
  not posted late.
  The workouts' reminder has no name; its storage, its alarm (request code 30, no data) and its notification are 1.4.0's.
  Delete all data stops every one.
  **Done meanwhile (app 1.8.1)**: a reminder sent again with its thing done takes its notification and a Later away
  (`RemindTimes.settled`). There is no field for it: `quiet` beyond the moment the notification stands for says so, or no time
  of today that is still open; `at` once it has come is never done (a fast past its goal still runs), nor is the fast's timer.
- **More reminders, buttons, Later, quiet hours, the fast's timer (docs/reminders.md).** Four more names need no new app:
  `fast-soon` (30 minutes before the eating window closes), `fast-forgot` (36 hours after a fast started),
  `week` (4.17.0: `streak` is gone; the page takes one that is on out of the app, `RETIRED`), and `fast-end` also rings when the window opens without a running fast. The app that says `remindActions` in
  hello also shows the page's buttons (`actions`, two at most): one with `hash` opens that page as a tap does (End the
  fast: its end sheet); one with `id` (`water.add`, `supp.done`) is kept by the app with its moment and the time its
  reminder stood for (`due`), the notification goes, and the page does it through the logs' stores (`remind.actions` →
  `{ items }`, `remind.done { seqs }` → `{ left }`, the event `remind.action` when the page is there;
  `js/ui/reminder-actions.js`), so sync and Today follow. Later and quiet hours are the app's: `remind.prefs { quiet,
  later, laterLabel }`, also in the list's answer as `prefs`; Later is a broadcast that sets an alarm (request code 34,
  `later:<name>`, `_` for the workouts') and posts the reminder again as it is then; quiet hours move a ring to their end
  (`RemindTimes.afterQuiet`, which also finds one due up to a day before that ends after now; 1.8.1: at the very minute they
  end, the ring stands for the reminder due then, not for one of the night moved there). `fastTimer`: a reminder
  with `timer: { since }` is an ongoing, quiet notification (its channel IMPORTANCE_LOW) with Android's chronometer and End;
  `timer: null` takes it away; it has no alarm, and it is shown again at each start, restart and update. Settings ›
  General › Reminders (`js/ui/all-reminders.js`) is the one place for them all.
- **Barcodes (1.5.0, 4.1, D64).** `scan.code` → `{ code, loading }`: Google's code scanner (`play-services-code-scanner`) for
  EAN-13, EAN-8 and UPC-A. The barcode sheet opens it at once, and again with its button; `code` null: the rider went
  back (Android's Back reaches the app as the library's error `INTERNAL`, 13; a camera that does not work has its own
  numbers). Play services fetches the scanner once; until it is there the answer is `loading: true`, and the sheet says to type
  the number meanwhile. The picture is read on the phone, and Google gets neither it nor the number; its library does send
  usage data (docs/health/food.md), which the sheet says, as Google's terms ask.

## 12. Accounts and cloud sync (3.10)

Sign in once and every device of the account holds the same activities, library and settings: Chrome on the phone and
the laptop, the Android app, later iOS. No SDK and no build step: plain `fetch` to Supabase (Postgres with row-level
security, Central EU / Frankfurt), the same web code on every device. IndexedDB stays the truth on each device: the app
works offline as before and syncs when it can.

### 12.1 The server

- **`supabase/schema.sql`**, run once in the project's SQL editor: one table, `public.items (user_id, kind, id, data
  jsonb, deleted, updated_at bigint, device, changed_at)`, primary key (user_id, kind, id). Row-level security: a
  signed-in person reads and writes only their own rows (`auth.uid() = user_id`); `anon` gets nothing. A trigger keeps
  the newest write (the larger `updated_at`, the device's time of the change; on a tie the larger device id) and stamps
  `changed_at = clock_timestamp()`. `delete_my_account()` (security definer) deletes the person's rows and the user.
  4.14: **`supabase/consent.sql`** adds that a row is written only with the account's consent (§12.5, D78).
- **`js/cloud/config.js`**: the project URL, its publishable key and the Google web client id. All three are public
  by design (every copy of the page carries them); what keeps data private is row-level security. No secret is in the
  repository: no service-role or secret key, no database password, no Google client secret
  (tests/cloud-auth.test.mjs checks the cloud files).
- The project is "momentum" (ref `urunpkdgzehguruwrfyl`). Google Cloud project `momentum-517221` holds two OAuth
  clients: a Web client (JavaScript origins: the site, `http://localhost:5173` and `http://localhost`; no redirect URI,
  its secret unused) and an Android client (the package and the signing key's SHA-1, §11.4). Supabase's Google
  provider takes the web client id and no secret.

### 12.2 Signing in (`js/cloud/auth.js`, `js/cloud/google.js`, `js/ui/account.js`)

- **Google.** In Chrome: Google's own button (Google Identity Services, loaded when the sign-in sheet opens, FedCM)
  hands over an ID token. In the app: Android's sign-in sheet (Credential Manager, bridge op `auth.google`, `Auth.kt`;
  hello's features say `auth`), because Google refuses its sign-in page inside an app's web view. Either way the page
  makes a fresh nonce, gives Google its SHA-256 (hex) and sends Supabase the token with the raw nonce
  (`/auth/v1/token?grant_type=id_token`).
- **A code by email** (`/auth/v1/otp`, then `/auth/v1/verify` with type `email`) is written and tested but off
  (`CLOUD.emailCodes = false`): Supabase's built-in mailer sends only a link, and its template can change only once the
  project sends through its own SMTP. Turning it on: an SMTP sender in Supabase, `{{ .Token }}` in the "Magic link"
  template, then `emailCodes: true`.
- **The session** (access and refresh tokens, expiry, the user's id and email) lives in kv `account` on this device
  only: never in a backup; Settings › Delete all data removes it. The access token is refreshed two minutes before it
  runs out, one refresh for every call waiting; a refused refresh signs out (the account was deleted elsewhere). A 401
  refreshes once and tries again.
- **Settings › Account**, the hub's first page (UX §7.67): Sign in, or the email once signed in; Sync (its state, Sync
  now); Sign out (this device keeps its data; the cloud keeps it too); Delete account (a danger confirm: every row and
  the user go; each device keeps its own copy and signs out). 4.14: the switch for consent (§12.5); the sign-in sheet's
  ways in stay off until its tick is set.

### 12.3 Sync (`js/cloud/sync.js`, `js/data/db.js`)

- **What syncs.** Every record of the `rides` store (rides, workouts, outdoor activities, sessions: every kind) and its
  `streams`; each library item (`lib.<list>:<id>`, a challenge by its `def.id`) and the equipment (`lib.equipment:all`);
  each settings field (`settings:<section>.<field>`), the bike workouts item by item (`settings.training.custom:<id>`):
  a doc per field, so a save that touches one field (the plan's progress after a ride) never carries another back. **What stays on each device:** the language, the settings version, the
  strap section, the bike's Bluetooth id and name and the demo switch, the last backup date, live activities and the
  other kv records (per-device memories).
- **Notes.** The app's database notes every ride and streams write in the write's own transaction (kv `sync`,
  `dirty[key] = time`; `createDb({ track: true })`, which tests' databases are not). Library items and settings
  sections are noted from the 'library' and 'settings' events (before and after compared by canonical hash), in one
  queue a round waits for. A row written from the cloud is no change of this device's (`applying`).
- **Several records in one write** (3.14, D57): `rides.updateAll` notes each record it changes as `rides.update` does
  (a session joined or taken apart rewrites every part's `combo` link); tests/cloud-sync.test.mjs syncs one both ways.
- **Derived changes.** `rides.rewrite` (Recalculate all rides, Apply to earlier rides, the grip heart-rate cleanup,
  the strength repair) re-reads each ride in its own transaction and notes the change as derived (`markChanged(…, {
  derived: true })`: `derived[key]` = the pull cursor it was made at, and only where nothing is noted yet). Before a
  push, the account's copy of each derived key is read (`select=kind,id,updated_at,device,changed_at`): one from this
  device, or from another device at or before that cursor, was the copy it was made from, so the row goes one step
  past it (`updated_at + 1`: a change made elsewhere meanwhile still wins); one another device changed later yields:
  the note goes and the account's copy is fetched here (a ride and its streams together). So a recalculation on an
  old copy never brings back a ride deleted elsewhere or undoes a rename; that ride keeps the other device's figures
  until the next recalculation.
- **Held rows.** A doc row that wins but does not land (a list at its cap, the library at 512 KB, a save that fails)
  is kept in `held` and fetched again after every pull, until it lands or the account's copy is gone; the cursor goes
  on past it. Settings › Account counts them ("2 items from your account couldn't be added here: a list is full, or
  Momentum needs an update.").
- **What could not be read** (4.17.1). A log, the weight log or the library whose read failed at this start (`loaded()` is false;
  a source's `unread`) is not an empty one: nothing of it is sent, least of all as deleted, its notes wait for a start that reads
  it, and rows that come in for it read it again first or are held.
- **What the server refuses** (4.17.1). Text goes without what jsonb cannot keep (U+0000, half an emoji: `sendable()`, in one
  place, js/core's cleaners stay as they are). A request answered with 400 or 422 goes row by row: the rows that pass are
  settled, a refused one keeps its note and waits in `refused` for its next change or a day (then it goes on its own). Settings ›
  Account counts them ("2 items weren't accepted by your account. They stay on this device."). The pull goes on. After 20 refusals
  in one round the push stops and the round counts as failed. 401, 403, 429, 5xx and no network end the round as ever.
- **A round** (4 s after a change, 2.5 s after the start, back on screen after a minute away, back online, every 10
  minutes on screen, Sync now; never during a live ride, workout, session or outdoor activity; 4.14: only with the
  account's consent, §12.5): push every note — the
  current value, or a tombstone (`deleted`) — at most 100 rows and about 1.5 MB a request, `Prefer:
  resolution=merge-duplicates, return=representation`; a row the server kept out (it held a newer change) is fetched
  back at once. Each answered request settles its own notes, so a first sync cut off halfway goes on from the next
  request. Then pull the other devices' rows changed since the cursor less two minutes (`changed_at=gte`,
  `device=neq.<me>`, 100 a page), take each row that wins (nothing noted here, or a weak note: the remote row; else the
  newer time, then the larger device id — the server's rule) and differs from what is here, and emit 'ride-updated' {
  ids, all: true, reason: 'sync' } so the views reload.
- **Another account** than the one this device synced with does not sync at all (state error `other-account`): none
  of this device's data goes to it and none of its comes here; Sign out and the first account again, or Delete account
  (forgetAccount), lets it join. Only the window holding the one-window lock syncs (onLockLost stops it), and a call
  that hangs gives up after a minute (CALL_TIMEOUT_MS).
- **Joining an account** (the first sign-in on this device, after Delete account, or consent given again, §12.5): the device takes a new
  id, and every record and every doc not at its default gets a weak note (time 0), which the server inserts only where
  the account has nothing (`resolution=ignore-duplicates`): the account's copy wins, what only this device has is
  added. Docs at their default (an untouched settings section, no equipment) are not offered, so a fresh laptop signing
  in first cannot overwrite the phone's weight, FTP and equipment. 4.17.1: the account this device had left (`was`: consent taken
  back, then given again) is joined the same way, but the notes that carry a time stay: what was deleted or changed here
  meanwhile holds on every device. A derived change's note is weak like the rest.
- **Signed out**, changes keep their notes and times: the same account again goes on from there; another account joins
  afresh. After Delete account, `forgetAccount()` makes the next sign-in a join.
- **Sources.** What syncs as docs comes from a registry: `librarySource` and `settingsSource` are built in, and a
  later store registers its own with `createSync({ sources })`, a `SyncSource` (js/cloud/sync.js): its name (its change
  event too, emitted as `{ [name]: next, prev }`), the kinds it owns (never another source's), its value as docs,
  `get`, `apply(rows)` (the remote rows that won, deletions included) and its `empty` value, which a joining device
  does not offer. The weight log joins this way (3.11): `weightSource` (js/data/weight-store.js), kv `weights`, an entry
  per doc, kind `weight`; tests/cloud-sync.test.mjs syncs it between devices. 4.0's health logs join through `logSource`
  (js/data/log-store.js), one source a log (D59). Rides and streams are not sources: js/data/db.js notes their
  writes in their own transaction, and a new IndexedDB store would be noted there the same way.
- **New kinds (4.0).** A device on an older version skips rows of kinds it does not know, and its cursor goes past them.
  So the sync record keeps the list of what this Momentum takes (`words`: the sources' kinds, the settings sections; none:
  3.15's). A round that finds new words fetches those kinds once from the start (`learn()`: `kind=in.(…)`, `id=like.<section>.*`)
  before its usual pull; a device without a cursor gets everything in its first pull anyway.
- **Tests:** tests/cloud-sync.test.mjs runs devices of one account against a fake PostgREST with the trigger and
  row-level security (rides and streams both ways, deletions, the newer change, joining, defaults, the library, the
  settings field by field, derived changes, held rows, an upload cut off, offline, pages, accounts);
  tests/cloud-auth.test.mjs the sign-in calls and the session.

### 12.4 Limits

- Supabase's free plan: 500 MB of database (a ride's streams are tens of KB; a row is capped at 8 MB). A project
  without requests for a week pauses; sync then says "The cloud isn't answering. It tries again soon." until it is
  restored.
- Google's consent screen stays in Testing until the site has a privacy-policy page: until then only the Google
  accounts listed as test users can sign in with Google.
- The newest change wins by the device's clock: a phone whose clock is far off can win when it should not. The
  fetch-back keeps every device on the server's choice.
- A ride is one doc: an edit made on a copy that has not pulled another device's edit of the same ride replaces it
  (the newer time wins). Derived changes are kept from this; two people editing one ride offline are not.
- Two narrow races are left: a local edit made while a round takes the same key can be overwritten, and a token
  refresh in flight during Sign out can sign the device back in.

### 12.5 Consent for health data (4.14, `js/cloud/consent.js`, D78)

- **Where it is kept.** The account: `user_metadata.health_consent` `{ v, given, withdrawn }` (ISO times; given after the last
  withdrawal → 'given', else 'withdrawn'; nothing, or `v` below `CONSENT_VERSION` → 'ask'). This device: kv `consent`
  `{ user, rec, sent, cleared }` — whose, the decision known here, whether the account has it, the withdrawal this device has
  acted on. Never in a backup; Settings › Delete all data removes it. 'unknown' until the first round has asked the account.
- **Deciding.** The sign-in sheet's tick gives consent for the account that signs in; the consent sheet and Settings ›
  Account give it or take it back for the one signed in. Each step is later than the last (also on a clock that went back),
  is kept here at once (`sent: false`) and goes up with the next round.
- **Every round starts with `consent.check(user)`**: `GET /auth/v1/user`; a decision of this device later than the
  account's goes up (`PUT /auth/v1/user` `{ data: { health_consent } }`); then the account's decision is kept here. 'given':
  the round goes on. Otherwise the state is `paused`: nothing is pushed or pulled and changes keep their notes. Taken back and
  not yet acted on here: `DELETE /rest/v1/items?user_id=eq.<id>`, `forgetAccount()` (no cursor, no base: the next consent
  joins afresh), then `cleared`. 4.17.1: given again before this device heard that it had been taken back (`missed`): the account was
  emptied without it, so it starts afresh, too, and joins in the same round; else it would take for synced what is not there any
  more. For that a decision that goes up keeps a later withdrawal of the account in it (the sign-in sheet's tick on a device that has not heard of it). A failed call is an ordinary failed round, tried again.
- **Asking who was signed in before** (js/app.js): when the status says 'ask', once a start, as soon as nothing else is open
  (no ride, workout, outdoor activity, tour, shared link or sheet), the consent sheet. Closed without an answer: it asks at
  the next start; sync waits meanwhile.
- **Settings › Account**: the switch (row `consent`, settings map and search), the email row's line, the Sync row only while
  consent lets sync run (`consentSyncs`). The status of `sync.status()` carries `consent`.
- **The server's rule** (`supabase/consent.sql`, D78; not in before the rider's yes): `items` refuses an insert or update
  (also both upserts) with 42501 unless `consent.given()` says so: `user_metadata.health_consent` read from `auth.users`,
  `v` a whole number from 1 on, `given` later than `withdrawn`, times only in the app's form, to the millisecond. A value of
  that form which is no time (31 February) refuses; only a hand-made one can be like that. Select and delete stay as in
  3.10. A refused push is an ordinary failed round: the notes stay.
- **Tests:** tests/consent-4-14.test.mjs: the decisions, the copy, the round's gate against a fake server with
  `/auth/v1/user` and DELETE, two devices, the sheets in a fake page, the Settings rows, the words.
  tests/consent-server.test.mjs: the server's rule on a real Postgres (MOMENTUM_PG=docker, as for the friends), each decision
  read as the app reads it.

## 13. Selling the plans: what comes next (4.11)

Nothing is sold yet (D75). This is what the interface in js/shop/ was made for, as of December 2026. Not legal advice; the rules
change, so each is read again before a shop is built.

### 13.1 The stores

- **App Store.** What unlocks something in an iPhone or iPad app is sold as an in-app purchase (review guideline 3.1.1), and own codes may not
  unlock it: there the field Code goes away (`ownCodes: false`) and Apple's offer codes take its place. What was bought on the web may be
  used in the app when the app sells it too (3.1.3(b)). Links out to a web shop are allowed in some countries only, with Apple's
  permission. A button to restore purchases is needed, a trial is one offer per customer and group, an account made in the app can be
  deleted in it, and an app that is only a website is refused (4.2).
- **Google Play.** Play's billing for what is used in the app; other ways depend on the country and on signing up for them. A trial lasts 3
  days or more, promo codes are Play's own, and the settings need a way to manage and cancel. A subscription is not shared through
  Google's family group: a Family plan needs own accounts and invitations, on both stores the same.
- **Both** want beside the button: the plan, the full price as the largest one, the period, that it renews, what a trial costs afterwards,
  how to cancel, the terms and the privacy policy.
- **The web, in the EU.** A seller's name and address, terms, 14 days to withdraw with a button for it, and for customers in Germany a
  button to cancel that needs no sign-in (§ 312k BGB). A payment provider that is the seller of record takes care of the taxes.

Product ids are the same everywhere: `momentum.<level>.<month|year>` (`productId()`).

### 13.2 When it is real

1. **Who has what is decided on the server.** Each shop tells the server about a purchase, a renewal, an end; a table `entitlements` (one row a
   person: level, until, shop) is written by the server alone and read by its owner. The app keeps the last answer for a few days
   offline. js/ui/levels.js takes it in place of `momentum.level`; the gate stays as it is, for the eyes.
2. **admin/ becomes a real admin page** with a table `plans` in the database: everybody may read it, and only the owner's account may write it
   (a row-level rule on the account's id, as D50's tables have). The page then needs the sign-in that the app has, **Save the file**
   becomes **Publish**, and the app reads the table first and config/plans.json when it cannot. The page itself stays public: the rule in the database
   protects it, never a hidden address or a password in the page.
3. **Partners** are counted by the server: `ref` goes with a purchase, once. On the stores that is their own offers or campaign links.
4. **The AI.** Today each person uses their own key, so it costs Momentum nothing, and a plan asks for the comfort around it. With a key of
   Momentum's own every question costs money: it goes through a server that holds the key, knows the level and counts, with a fair number a month and
   person (also in a Family), said before it is bought; who has an own key may go on using it.
5. **Under 18** (D60): no offer aimed at them, a parent buys, and what is for adults is not in their comparison.

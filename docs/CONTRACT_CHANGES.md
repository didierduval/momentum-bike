# Contract changes required by the Momentum UX (v1)

Companion to `docs/UX_SPEC.md`. Everything here **extends** `docs/ARCHITECTURE.md`; items marked **CHANGED**
alter an existing shape or default, **NEW** items are additive, **REMOVED** items disappear. Module owners fold these
into `ARCHITECTURE.md` when they implement them (same rule as the contract: never silently change a shape another
module consumes). UX section references (`UX §x`) point into `docs/UX_SPEC.md`.

Ground rules unchanged: ES2022 modules, no dependencies, pure modules stay DOM-free and are unit-tested with
`node --test`, `null` = no value, internal units canonical (W, rpm, km/h, m, bpm, kcal, kJ, s, epoch ms).

---

## 0. Summary

| Area | Change |
|---|---|
| Settings | v2 object: goals, knob levels / last level, power source + calibration %, speed / calorie source values, auto-lock, number size, full screen, demo flag, FTP source / date, HR-zone method, onboarding-skip flag, backup / FTP-dismiss memory. `powerScale` **REMOVED** (migrated). Dark theme only. 1.0.1 (D14): `display.layout` (the rider's Main-page slots, null = automatic) and `display.primary` time / distance. 1.2 (D18): `display.theme` dark / light / system replaces the top-level `theme`; localStorage mirror `momentum.theme`. 1.4 (D24): `goals.race` (the next ride's past self to race). 1.5 (D31): `display.zoneColors` standard / cb (the colour-blind zone colours, `<html data-zones>`); 1.5 (D30): `scenic` — the YouTube video of the next ride, the last five videos, the video speed. |
| BLE | `lastErrorCode` (also set by failed reconnect attempts, e.g. `bt-off`), a 20 s connect budget with 3 quick retries, retry countdown (`reconnectAttempt`, `nextRetryAt`, `'retry'` event), `lastDataAt`, `canReconnect` + `reconnect()` (no chooser), `setRetryForever()` while a ride is active, heart-rate plausibility filter (0 = no reading); `SimulatedBike` profiles (`teb6` default, `smart`) and demo-rider controls. |
| Recorder | sources + slots + FTP / calibration / levels frozen at start, manual level, goals, target-zone state and on-target time, auto-start / pause / resume sample rules with back-fill and rollback (no visible clock rewind), lock-out, suppression, nudge, long-pause events, live PR events, `finish()` / `discard()` return snapshots, richer `LiveStats` and snapshot. |
| Metrics | zones with plain labels, zone hysteresis, `estimatePower`, `cadenceForPower`, `powerRecipe`, `targetBand`, `goalProgress`, `eftp`, `weekProgress`, `streak`, `rpeLoad`, `formLabel`, `records`, `achievements`, `celebration`, `insights`, `largestRemainder`, `recomputeRide`, extra `Summary` fields. |
| New pure modules | `js/ride/sources.js`, `js/ride/slots.js` (1.0.1: `assignSlots(…, layout)`, `swapLayout`, D14), `js/ride/cues.js` (CueEngine, with `onTick` and a restorable state), `js/ui/strings.js` (with `.one` plurals); 1.4 (D24): `js/ride/ghost.js` (race your past self); 1.4 (D25): `js/core/challenge.js`, the monthly challenge from the ride history (§5.6; nothing stored). |
| App | one live window (Web Lock `momentum-main`), service-worker cache cleanup limited to its own prefix; 1.0.1 (D13): lets go of the bike and the strap in the background or on an unused computer (`disconnect({ reason })`, `ctx.released`, §2.4, §9 step 13). |
| Data | Ride record schema 2 (`goal`, `sources`, `calibrationPct`, `levels`, `achievements`, `autoFinished`), `rides.update()`, `kv 'lastFinished'`, backup `app: 'momentum'`. 1.4 (D24): the ride record's `race` result, `kv 'raceSplits'`. |
| UI / ctx | `ctx.cues`, `ctx.records`, `ctx.install`, `ctx.wake`, `ctx.ui.{banner, holdButton, explain, knobPicker, lock}`, toast / sheet / confirm options, `resumeLastRide()`, `startDemo()`, new events; router guards; `<html data-*>` attributes; view split (`ride-home`, `ride-live`, shared `sheets.js`). |
| Manifest | name Momentum, `id`, colours `#0A0C10`, `shortcuts` "Start ride" (4.16: and five action links), no `orientation`. |
| Badges (1.4, D26) | NEW pure `js/ride/badges.js` (§5.7): badges worked out from the ride history, nothing stored (no setting, kv record or ride field); `js/ui/badges.js` (copy, Progress card, summary header and cards); route `#/badges` (`data-route="badges"`, §8.1) with `views/badges.js` (§8.6). |
| Year in review (1.4, D27) | new pure `js/ride/year-review.js` (§5.8), route `#/year` / `data-route="year"` (§8.1), charts.js shares its shell and primitives (§8.4), `js/ui/views/year.js` + `js/ui/year-chart.js` (§8.6). No setting, no stored data. |
| Ride picture (1.4, D28) | `js/ui/ride-picture-layout.js` (pure model, fitting and layout) + `js/ui/ride-picture.js` (canvas, PNG, Web Share or download); nothing stored (§8.7). |
| Floating numbers (1.5, ARCHITECTURE §10 D29) | No setting and nothing stored. New modules `js/ui/floating.js` (pure, §5.9) and `js/ui/floating-pip.js` (browser, §8.6); strings `float.*`; CSS `.float-src`, `.list-row--na`. |
| The plans (4.11, ARCHITECTURE §10 D75) | `ctx.levels` (js/ui/levels.js: `on`, `allows(id, have)`, `standing()`, `offer()`, `test()`, `stop()`), `ctx.endLevelTest()`, the event `levels`, route `#/plan` (`data-route="plan"`), localStorage `momentum.level`, `momentum.plans.try`, `momentum.plans.draft` (admin/). No setting, no stored data of the rider. A page marks what belongs to a level with `data-feat="<id>"`. |

---

## 1. Settings (`js/core/settings.js`)

### 1.1 `DEFAULT_SETTINGS` (v2)
```js
export const DEFAULT_SETTINGS = {
  version: 2,                                   // CHANGED (was 1)
  onboarded: false,
  profileSkipped: false,                        // NEW  onboarding skipped → first summary shows the profile nudge
  units: 'metric',                              //      'metric' | 'imperial'
  language: 'auto',                             // 2.2  'auto' | 'en' | 'fr' | 'de' (mirror: localStorage momentum.lang)
  activities: { bike: true, outdoor: true, strength: true, stretch: true, mobility: true /* 4.20 */, yoga: true, pilates: true },
                                                // 2.3.1 bike false = workouts only (PLAN §1.4 H3); 3.2 every kind:
                                                //      off hides it on Train and in the pickers (D48)
                                                // REMOVED 1.2 (ARCHITECTURE §10 D18): top-level theme (v1 accepted
                                                //      only 'dark'); the theme is display.theme
  profile: {
    name: '', weightKg: 75, heightCm: 175, birthYear: null, sex: null,   // sex: 'male'|'female'|null
    birthDate: null, lifestyle: 'sit',          // NEW D54: 'YYYY-MM-DD' (birthYear follows it); 'sit'|'mixed'|'feet'
    ftp: null,
    ftpSource: null,                            // NEW  'user' | 'suggested' | null
    ftpSetAt: null,                             // NEW  epoch ms of the last FTP change
    maxHr: null, restHr: null,
    hrZoneMethod: 'max',                        // NEW  'max' (% of max HR) | 'hrr' (heart-rate reserve)
  },
  goals: {                                      // NEW
    weeklyMinutes: 150,
    ride: { type: 'free', value: null, zone: null },   // last-used ride goal, see 1.3
    reminders: { days: [], time: '18:00' },     // NEW 1.1 (ARCHITECTURE §10 D17) ride reminders last sent to a
                                                //      calendar: BYDAY codes Monday first, 'HH:MM'; no day = off
    race: null,                                 // NEW 1.4 (ARCHITECTURE §10 D24) the next ride's past self to race:
                                                //      { rideId, distanceM } — distanceM null = "an earlier ride", else
                                                //      "your best over" that many metres; cleared once that ride is
                                                //      saved or discarded; independent of goals.ride (UX §7.28)
    strengthDays: 2,                            // NEW 2.1 (ARCHITECTURE §10 D38) strength days a week, 0–7, 0 = off
                                                //      (§1.7)
    week: [null, null, null, null, null, null, null],   // NEW 2.4 My week (§1.8): Monday first, each day null or
                                                //      { type: 'strength'|'bike', id } or { type: 'ride', sec }
    remindText: '',                             // NEW 3.15 (ARCHITECTURE §10 D58) the workout reminder's own words
                                                //      ('' = "Time to move"): calendar event, phone reminder
  },
  ride: {
    autoStart: true, autoPause: true,
    autoLapKm: 0, autoLapMin: 0,                //      autoLapKm may be fractional (5 mi = 8.04672)
    autoLock: false,                            // NEW  lock after 10 s without a touch while riding (UX §7.10)
  },
  feedback: {
    sounds: true, haptics: true, voice: false,
    voiceEvery: '5min',                         // CHANGED default (was 'km'); 'km' | '5min' | 'lap'
    beat: false,                                // NEW 1.3 guided workouts: the pedalling beat (UX §7.24), switched on
                                                //      the workout panel (2.1: also Settings › Bike rides); its own
                                                //      switch (plays with sounds off too)
  },
  alerts: {                                     // NEW 1.1 interval alerts (ARCHITECTURE §10 D15, UX §7.19)
    timeOn: false, timeMin: 10,                 //      every timeMin minutes of moving time
    distanceOn: false, distanceM: null,         //      every distanceM metres; null = 1 km (1 mi in imperial)
    screen: true, sound: true, voice: false, vibrate: true,   // the alert's own ways (override feedback.*)
    notify: false,                              //      phone notification while the page is hidden
    timeLap: false, distanceLap: false,         // NEW 2.10.0 the alert also starts a new lap
    hrOn: false, hrBpm: 160,                    // NEW 2.11.0 heart-rate alert: above hrBpm (100–220) for 5 s
  },
  display: {
    keepAwake: true,
    primary: 'power',                           //      'power' | 'cadence' | 'hr' | 'speed' | 'time' | 'distance'
                                                //      (1.0.1: time and distance, set by "Make this the big number")
    numberSize: 'm',                            // NEW  's' | 'm' | 'l'  → --num-scale .9 / 1 / 1.1
    fullscreen: false,                          // NEW  remembered ride full-screen switch; applied at the next tap
                                                //      on the live ride (requestFullscreen needs a gesture)
    layout: null,                               // NEW 1.0.1 (ARCHITECTURE §10 D14) null = automatic, or the rider's
                                                //      { hero, b1, b2, s1, s2, s3 } (metric key | null each; §5.2)
    theme: 'dark',                              // NEW 1.2 (ARCHITECTURE §10 D18) 'dark' | 'light' | 'system' (Match
                                                //      phone); <html data-theme> holds the resolved one (UX §7.23)
    zoneColors: 'standard',                     // NEW 1.5 (ARCHITECTURE §10 D31) 'standard' | 'cb' (Colour-blind
                                                //      friendly); <html data-zones> holds it (UX §7.35)
    figures: 'animated',                        // NEW 2.0 (ARCHITECTURE §10 D37) 'animated' | 'still' (start and end
                                                //      side by side)
    figureLook: 'person',                       // NEW 4.22 (ARCHITECTURE §10 D87) 'person' | 'simple' (who shows an
                                                //      exercise); <html data-figures> holds it
    accent: 'sunset',                           // NEW 3.7 (ARCHITECTURE §10 D53) 'sunset' | 'ocean' | 'violet' | 'mint' |
                                                //      'lime' | 'graphite' (Settings › Appearance); <html data-accent>
    tileStart: {},                              // NEW 3.15 (ARCHITECTURE §10 D58, js/core/screen-config.js) the mode a
                                                //      Main tile that averages starts each ride on: { metric: mode }
    pages: { off: [], now: null, ride: null, lapsMini: true, graphWindow: 'whole',   // NEW 3.15 (D58) the ride
      graphLanes: ['hr', 'cadence', 'level'], graphZones: 'auto', lapStats: null,    //      screen's pages after Main:
      lapTable: true },                         //      hidden ones, their numbers in order (null = the usual)
    float: null,                                // NEW 3.15 (D58) the floating numbers: null = automatic, or 1–6 keys
    notify: ['power', 'heartRate', 'cadence', 'distance'],   // NEW 3.15 (D58) the notifications' numbers, 0–4
    widget: ['week', 'start'],                  // NEW 3.15 (D58) the Android widget's parts, top to bottom (1–6)
    shortcuts: null,                            // NEW 4.16 the Android app icon's shortcuts: null = the default
                                                //      (Start ride or Workout, Add water, Fasting, Search), or 0–8
                                                //      actions of js/core/app-links.js in order (ARCHITECTURE §11.7)
  },
  bike: {
    lastId: null, lastName: null,
    levels: 16,                                 // NEW  knob clicks (resistance levels)
    level: 8,                                   // NEW  last knob level; the next ride starts here
    powerSource: 'auto',                        // NEW  'auto' | 'estimate' | 'bike'
    powerCalibration: 100,                      // NEW  percent applied to the estimate (replaces powerScale)
    speedSource: 'bike',                        // CHANGED values 'bike' | 'power' (default 'bike')
    calorieSource: 'power',                     // CHANGED values 'power' | 'hr' | 'bike' (default 'power')
    wheelMm: 2105,
    demo: false,                                // NEW  demo bike selected
  },
  hrm: { lastId: null, lastName: null },
  data: {                                       // NEW
    lastBackupAt: null,                         //      epoch ms
    ftpDismissedW: null,                        //      eFTP watts the user said "Not now" to
  },
  training: {                                   // 1.3 (ARCHITECTURE §10 D20)
    custom: [],                                 //      your own workouts: Workout[] (≤ 30, validateTraining)
    plan: null,                                 //      the plan you follow: { id, startedAt, days, done, skipped }
  },                                            //      (validatePlanState; patchSettings replaces it whole)
  scenic: { videoId: null, recent: [], refKmh: 25 },   // NEW 1.5 (ARCHITECTURE §10 D30) scenic video rides: the
                                                //      YouTube video of the next ride (an 11-character id | null), the
                                                //      last five used ({ id, title }, newest first), the video speed:
                                                //      the km/h at which the video plays at 1× (UX §7.34)
  strength: {                                   // NEW 2.0 strength workouts (ARCHITECTURE §10 D35; additive keys:
                                                //      SETTINGS_VERSION stays 2, an older app drops them harmlessly)
    prepSec: 10,                                //      the get-ready countdown: 0 (off) | 5 | 10 | 15 s
    autoNext: true,                             //      timed sets and rests move on by themselves (off: tap)
    repSets: 'tap',                             //      'tap' (a rep set waits for Done) | 'auto' (it ends after about
                                                //      the time its reps take: reps × tempo + 5 s)
    restSetSec: 60,                             //      a new item's rest between sets (s; used from 2.1: a new Sets
                                                //      exercise's rest after each set, the last one included, §5.15)
    restMoveSec: 90,                            //      a new item's rest before the next exercise (s; kept, but
                                                //      unused and without a Settings row since 2.1: a StrengthItem
                                                //      has one rest, after each set and before the next exercise,
                                                //      §5.11, §5.15; for a later rest of its own before the next)
    weightStep: 1,                              //      the editor's weight step in kg: 0.5 | 1 | 2.5 (imperial shows
                                                //      1 | 2.5 | 5 lb, OPTIONS.weightStepLb; used from 2.1)
    switchSec: 5,                               //      3.4: the pause between two sides: 5 | 10 | 15 | 20 s (D50)
    adjustSec: 15,                              //      3.6: the seconds of the player's − and +: 1–60 s (D52)
  },
};
// REMOVED: bike.powerScale
```
1.3 workouts (`js/core/workouts.js`, D20): a **Workout** is `{ id, name, note, intensity: 'easy'|'steady'|'hard',
source: 'library'|'custom'|'plan', steps }` and each **step** `{ kind: 'warmup'|'work'|'rest'|'cooldown', sec,
level, offset, cadence }` — `sec` 10–3600, an absolute knob `level` (1…levels) or an `offset` from the rider's usual
level (−10…+10; a level wins), `cadence` `[low, high]` rpm (30–160) or null; 1–60 steps, ≤ 4 h. The ride goal
type `'workout'` is `{ type: 'workout', value: total seconds, zone: null, workout }` (`goals.ride`, and so the
ride record's `goal`); `validateRideGoal` validates the workout (unusable → a free ride). A plan session key is
`'w<week>s<session>'`, e.g. `'w2s3'`. 1.3 guided workouts (UX §7.24): when a ride starts, the recorder stores the
workout **resolved** on the ride goal (every step an absolute `level`, `offset: null`, clamped to the bike's knob), so
the snapshot, the ride record and its summary hold the levels ridden; `goals.ride` keeps the workout as chosen. The
recorder, like `validateRideGoal`, takes a workout goal's `value` from its workout (`workoutSec`), whatever it was given.
1.3 your own workouts (My bike workouts, UX §7.25, ARCHITECTURE §10 D21): `training.custom` holds what
the editor saves — source `'custom'`, an id `'my-<base-36 time>'` (`newWorkoutId`, unique in the list), every step with
an absolute `level` (1…`bike.levels`) or `null` ("your choice") and never an `offset`, `cadence` a range or `null`;
intensity `'steady'` for a new workout, a library copy's own otherwise; in the rider's order, at most 30. Validating
without the rider's knob (`mergeSettings`, the recorder's goal) keeps a level up to `WORKOUT_LIMITS.levels` (32, the
top of Knob levels) — it was 16 — and a ride resolves it against `bike.levels`. A settings patch that sets `goals.ride`
also becomes the idle recorder's next goal (`setsRideGoal(patch)`, `js/app.js` `saveSettings`), so a goal saved there
wins over a Today chip tapped earlier.

1.3 training plans (`js/core/plans.js`, ARCHITECTURE §10 D22, UX §7.26) — what `training.plan` holds:
`{ id, startedAt, days, done, skipped }` with `id` one of `PLANS` (`'get-started' | 'ride-45' | 'stamina-60' |
'get-faster'`; an unknown id reads as no plan), `startedAt` = **noon of the plan's first day** in local time (the day
the rider chose, not the moment of the tap; `newPlanState()`), `days` = the riding days (the sheet saves exactly as
many as the plan's rides a week; scheduling copes with any number), `done` / `skipped` = session keys. A plan ride's
workout (a ride goal's `workout`, so also the saved ride's `goal.workout`) has `source: 'plan'` and the id
`'plan-<planId>-w<week>s<n>'` (e.g. `'plan-ride-45-w2s1'`), which is how a saved ride is matched to its session. No new
settings key, kv record or ride field.

### 1.2 Validation (`mergeSettings`) — clamp or reset to default, never throw

| Key | Type | Valid | Invalid → |
|---|---|---|---|
| `units` | enum | metric, imperial | default |
| `profile.weightKg` | number | 30–250 | clamp |
| `profile.heightCm` | number | 120–230 | clamp |
| `profile.name` | string | trimmed, ≤ 30 characters | truncate |
| `profile.birthYear` | int or null | currentYear − 100 … currentYear − 10 (age 10–100, as in the UX) | null |
| `profile.birthDate` (D54) | 'YYYY-MM-DD' or null | a real calendar day whose year fits `birthYear`'s range; when set, `birthYear` is its year | null (a year alone is never given a day) |
| `profile.lifestyle` (D54) | enum | sit, mixed, feet (`OPTIONS.lifestyle`) | 'sit' |
| `profile.sex` | enum or null | male, female | null |
| `profile.ftp` | int or null | 50–600 | null |
| `profile.ftpSource` | enum or null | user, suggested | null |
| `profile.maxHr` | int or null | 120–230 | null |
| `profile.restHr` | int or null | 30–100 | null |
| `profile.hrZoneMethod` | enum | max, hrr (`hrr` requires `restHr`, else stored but resolved as `max`) | 'max' |
| `goals.weeklyMinutes` | int | 30–1200, step 10 | clamp + round |
| `goals.weight` (D54) | null or `{ kg, by, date, rateKg, fromKg, fromAt }` | `kg` 30–250; `by` date (a 'YYYY-MM-DD' `date`) or rate (`rateKg` 0.1–1.5 a week); `fromKg`, `fromAt` where it started. `validateWeightGoal()` | null; anything unsound → null |
| `goals.weighIn` (D54) | `{ days, time }` | as `goals.reminders` | `{ days: [], time: '07:30' }` |
| `goals.remindText` (3.15, D58) | string | one line, trimmed, control characters out, at most 60 characters (`cleanRemindText`) | '' |
| `goals.ride` | object | see 1.3 | `{ type: 'free', value: null, zone: null }` |
| `goals.race` (1.4, D24) | null or `{ rideId, distanceM }` | `rideId` a string of 1–128 characters; `distanceM` null, or 1 000–100 000 m (to the millimetre); extra keys dropped; `patchSettings` replaces it whole | null (no race). `validateRace()` |
| `goals.reminders` | `{ days, time }` | `days`: any of MO, TU, WE, TH, FR, SA, SU (`OPTIONS.reminderDays`), stored Monday first, each once; `time`: 'HH:MM' 00:00–23:59 ('H:MM' and seconds accepted) | unknown days dropped (not an array → none); time → '18:00'. `validateReminders()` |
| `ride.autoLapMin` | int | 0, 5, 10 | 0 |
| `ride.autoLapKm` | number | 0, 5, 10, 8.04672, 16.09344 | 0 |
| `feedback.voiceEvery` | enum | km, 5min, lap | '5min' |
| `alerts.timeMin` (1.1, D15) | int | 1–120, step 1 | clamp + round (not a number → 10) |
| `alerts.distanceM` (1.1, D15) | number or null | 500–100 000 m, to the millimetre | clamp; not a number → null |
| `alerts.timeOn`, `.distanceOn`, `.screen`, `.sound`, `.voice`, `.vibrate`, `.notify` (1.1, D15) | boolean | true, false | default |
| `display.primary` | enum | power, cadence, hr, speed, time, distance | 'power' |
| `display.layout` | null or `{ hero, b1, b2, s1, s2, s3 }` | each slot: a metric it may hold (`OPTIONS.layoutHero` for the hero: heartRate, time, distance, speed, cadence, power; `OPTIONS.layoutTile` for b1–s3: heartRate, avgHeartRate, distance, time, speed, avgSpeed, cadence, level, power, avgPower, kcal) or null; no metric twice | that slot null (also a repeat: the later slot); no slot left → null. `validateLayout()`; `patchSettings` replaces it whole |
| `display.numberSize` | enum | s, m, l | 'm' |
| `display.theme` (1.2, D18) | enum | dark, light, system (`OPTIONS.theme`, Settings order) | 'dark' |
| `display.zoneColors` (1.5, D31) | enum | standard, cb (`OPTIONS.zoneColors`, Settings order) | 'standard' |
| `display.accent` (3.7, D53) | enum | sunset, ocean, violet, mint, lime, graphite (`OPTIONS.accent`, Settings order) | 'sunset' |
| `display.layout` tile slots (3.15, D58) | `'none'` too | a tile the rider hid (never the hero; repeats allowed) | — |
| `display.tileStart` (3.15, D58) | `{ metric: mode }` | metric of `MODE_METRICS`, mode of now, avg30, lap, lastLap, ride; the tile's own mode is dropped; replaced whole by `patchSettings` | `{}` |
| `display.pages` (3.15, D58) | object | `off` ⊂ numbers, graph, laps; `now` / `ride` / `lapStats` null or the known keys in order, each once; `lapsMini`, `lapTable` boolean; `graphWindow` whole, last10; `graphLanes` ⊂ hr, cadence, level; `graphZones` auto, power, hr, off; replaced whole by `patchSettings` | the usual (`DEFAULT_PAGES`) |
| `display.float` (3.15, D58) | null or keys | 1–6 of `FLOAT_CHOICES`, in order, each once; none valid → null | null |
| `display.notify` (3.15, D58) | keys | 0–4 of `NOTE_CHOICES`, in order, each once; not a list → the default | power, heartRate, cadence, distance |
| `display.widget` (3.15, D58) | keys | 1–6 of `WIDGET_ITEMS`, kept in that order; none valid or not a list → the default | week, start |
| `bike.levels` | int | 4–32 | 16 |
| `bike.level` | int | 1 … `bike.levels` | clamp |
| `bike.powerSource` | enum | auto, estimate, bike | 'auto' |
| `bike.powerCalibration` | int | 50–200, step 5 | clamp + round to 5 |
| `bike.speedSource` | enum | bike, power | 'bike' |
| `bike.calorieSource` | enum | power, hr, bike | 'power' |
| every boolean (`onboarded`, `profileSkipped`, `ride.*` switches, `feedback.sounds/haptics/voice/beat`, `display.keepAwake`, `display.fullscreen`, `bike.demo`) | boolean | true, false | default |
| epoch fields (`profile.ftpSetAt`, `data.lastBackupAt`) | number or null | finite, > 0 | null |
| `data.ftpDismissedW` | int or null | 50–600 | null |
| `bike.lastId`, `bike.lastName`, `hrm.lastId`, `hrm.lastName` | string or null | ≤ 128 characters | null |
| `scenic.videoId` (1.5, D30) | string or null | a YouTube video id: 11 characters of A–Z a–z 0–9 - _ (`isVideoId()`) | null |
| `scenic.recent` (1.5, D30) | array of `{ id, title }` | at most 5 (`SCENIC_LIMITS.recent`), distinct video ids, stored order (newest first); `title` trimmed to 100 characters (code points), or null | an entry that is not a plain object or whose id is no video id is dropped, so is a repeat (the later one) and the sixth and later; '' or a non-string title → null; not an array → []. `patchSettings` replaces it whole. `validateScenic()` |
| `scenic.refKmh` (1.5, D30) | number | 15–35 km/h (`SCENIC_LIMITS.refKmh`), to the 0.001 (an imperial step is 1.609344 km/h) | clamp; not a number → 25 |
| `display.figures` (2.0, D37) | enum | animated, still (`OPTIONS.figures`) | 'animated' |
| `display.figureLook` (4.22, D87) | enum | person, simple (`OPTIONS.figureLook`) | 'person' |
| `strength.prepSec` (2.0) | enum | 0, 5, 10, 15 (`OPTIONS.prepSec`) | 10 |
| `strength.autoNext` (2.0) | boolean | true, false | true |
| `strength.repSets` (2.0) | enum | tap, auto (`OPTIONS.repSets`) | 'tap' |
| `strength.restSetSec`, `strength.restMoveSec` (2.0) | int | 0–300 s, step 15 (`LIMITS.restSetSec`, `LIMITS.restMoveSec`; an item's own rest may go to 600) | clamp + round; not a number → 60 / 90 |
| `strength.weightStep` (2.0) | enum | 0.5, 1, 2.5 kg (`OPTIONS.weightStep`; imperial shows `OPTIONS.weightStepLb` 1, 2.5, 5 lb, index for index) | 1. The group: `validateStrengthSettings()`; extra keys dropped, never throws |
| `strength.switchSec` (3.4, D50) | enum | 5, 10, 15, 20 s (`OPTIONS.switchSec`) | 5 |
| `strength.adjustSec` (3.6, D52) | int | 1–60 s, whole seconds (`LIMITS.adjustSec`) | 15; clamp + round, not a number → 15 |
| `goals.strengthDays` (2.1, D38) | int | 0–7 (`LIMITS.strengthDays`; 0 = off), rounded first like the other integer settings | 2 (§1.7) |
| `goals.week` (2.4) | array of 7 | Monday first; each day null or `{ type: 'strength'\|'bike', id }` (id a–z 0–9 '-', ≤ 40) or `{ type: 'ride', sec }` (300–14 400 s, step 300, clamped and rounded) | anything else on a day → null; not an array → seven nulls; extra days and keys dropped. `patchSettings` replaces it whole. `validateWeek()` (§1.8) |

### 1.3 Ride goal shape (stored in settings and on the ride)
```js
/** @typedef {{ type: 'free'|'time'|'distance'|'kcal'|'zone',
 *   value: number|null,   // time & zone: seconds of moving time; distance: metres; kcal: kcal; free: null
 *   zone: 1|2|3|4|5|null  // only for type 'zone'
 * }} RideGoal */
```
Ranges: time 300–14 400 s (step 300); distance 1 000–321 869 m (1–200 km or mi, whole units of the rider's setting);
kcal 50–2 000 (step 50); zone duration 600–7 200 s (step 300, default 1 800).
The strength-days goal `goals.strengthDays` (NEW 2.1), which the build plan files under this number, is no ride goal:
see §1.7.

### 1.4 Migration v1 → v2 (inside `mergeSettings`)
- `bike.powerScale` (if present) → `bike.powerCalibration = clamp(round5(powerScale × 100))`, then dropped.
- `bike.speedSource: 'auto'` → `'bike'`; `bike.calorieSource: 'auto'` → `'power'`.
- `theme` other than `'dark'` → `'dark'` (1.2: the top-level `theme` is dropped and `display.theme` takes its default,
  `'dark'`, so a v1 light or system theme still ends up dark). Missing objects (`goals`, `data`) take defaults.
  `version = 2`.

### 1.5 Helpers (pure, `settings.js`)
```js
effectiveMaxHr(profile, nowYear) → number|null        // unchanged: maxHr, else round(208 − 0.7 × age)
maxHrSource(profile) → 'user'|'age'|null              // NEW for "max HR 182 (from age)" copy
ageFromBirthYear(birthYear, nowYear) → number|null    // NEW
ageOn(profile, when) → number|null                     // NEW D54: the exact age on `when` (ms) from birthDate, else the
                                                       //   birth-year age; a `when` under 10 000 is a year
numScale(display) → .9 | 1 | 1.1                      // NEW
resolveTheme(setting, prefersLight) → 'dark'|'light'  // NEW 1.2 (D18): 'light' → light, 'system' → prefersLight, else dark
THEME_KEY = 'momentum.theme'                          // NEW 1.2: the localStorage mirror (§1.6)
THEME_COLOR = { dark: '#0A0C10', light: '#F2F4F7' }   // NEW 1.2: <meta name="theme-color"> = each theme's --c-bg
```

### 1.6 Per-device UI memory (not settings)
`localStorage` key `momentum.ui` (JSON, every access in try/catch; absence is fine): `{ cmLevel: bool, swipeHints:
number, installDismissedAt: epochMs|null }`. 2.0 adds `kitClosed` (epoch ms: the first visit's "What do you have at
home?" card closed) and `whatsNew: { '<release>': epochMs }` (UX §5.13, §9.27); 2.1 adds `onlyMine` (bool: "Only what
I have", UX §5.15). Every writer (`ride-home.js` `writeUi()`, `whats-new.js` `writeUiMemory()`) merges into the
record, never replaces it.

`localStorage` key `momentum.theme` (NEW 1.2, ARCHITECTURE §10 D18; `THEME_KEY`): a plain-string mirror of
`settings.display.theme` (`'dark' | 'light' | 'system'`), written by `js/app.js` when the settings load and whenever
the theme changes, read by `index.html`'s inline `<script id="theme-boot">` to paint the theme before IndexedDB has
answered (UX §7.23). Every access in try/catch; missing, unknown or unreadable → dark. Not a setting: backups carry
`display.theme`, never this key; "Delete all data" removes it with `momentum.ui`.

`localStorage` key `momentum.accent` (NEW 3.7, ARCHITECTURE §10 D53; `ACCENT_KEY`): the same kind of mirror for
`settings.display.accent`, written by `js/app.js` (`applyAccent()`), read by the same inline script to set
`<html data-accent>` before the first paint (UX §7.66); missing, unknown or unreadable → no attribute (Sunset). Backups
carry `display.accent`, never this key; "Delete all data" removes it.

### 1.7 `goals.strengthDays` (NEW 2.1, ARCHITECTURE §10 D38)
The strength-days goal: how many **strength days** a week the rider aims for — a local day with at least 3 done sets
of strength exercises (patterns other than stretch and cardio; the rule of the build plan §2-A #31, counted by
`js/train/strength-week.js`). An integer 0–7, **default 2** (WHO advises strength exercises on 2 or more days a week);
0 = off. `mergeSettings` rounds a number and keeps it when it lies in 0–7; anything else (out of range, a string,
missing) becomes 2 — a 2.0 settings object therefore gets 2 and `SETTINGS_VERSION` stays 2 (an additive key, like
2.0's `strength` group; an older app's `mergeSettings` drops it harmlessly at its next save). `patchSettings` sets it
like any number and keeps the other goals. Shown (Settings › Goals, the week card, Progress) only once a strength
workout exists, so a rider who never does strength sees nothing new (UX §9.25.1, §9.26). (The build plan numbered
this section §1.3, which is the ride goal shape since 1.0.)

### 1.8 `goals.week` (2.4.0) and My plans (2.4.1, UX §7.46)
2.4.0's week: seven days, Monday first, each `null` or one item — `{ type: 'strength', id }` (a built-in `st-…` or
your own `sw-…`), `{ type: 'bike', id }` (the library's or `training.custom`), or `{ type: 'ride', sec }`
(`validateWeekItem()`, `validateWeek()`). **2.4.1** moves a non-empty week once into a plan named "My week" (one
weekly entry per item, from this week's Monday; `js/core/my-plans.js` weekToPlan) and clears it; the key stays (seven
nulls) so an older app reads it.

My plans live in kv 'library' `plans` (≤ 20, merged by id like the other lists; `validatePlan`):
```js
MyPlan = { id: 'mp-…', name: string (≤ 40), paused: boolean, entries: Entry[] (≤ 30), createdAt, updatedAt }
Entry  = { id: 'e1'…, what: WeekItem, rule: Rule }
Rule   = { start: 'YYYY-MM-DD', freq: 'once'|'day'|'week'|'month'|'year', every: 1–99,
           days: ['MO', …] (week: at least one; [] otherwise), monthBy: 'date'|'weekday',
           end: 'never'|'on'|'after', until: 'YYYY-MM-DD'|null (not before start), count: 1–999|null }
```
Days count as UTC day numbers of the keys (no time zone); "today" is the local day of `now`. A plan's entry whose
workout is gone, or that needs the bike while `activities.bike` is false, is kept but left out of Up next. Shared as
kind `m`: `d = { n, e: [{ t: 's'|'w'|'r'|'b'|'x', id?, i?, s?, r: [start, freq, every, 'MO,TH', monthBy, end, until,
count] }], w?: [kind-w bodies], x?: [kind-b bodies] }` (`myPlanEnvelope`, `sharedMyPlan`; the privacy guard checks
every inline body as its own kind).

### 1.9 Sessions (2.4.2, UX §7.47)
Sessions live in kv 'library' `combos` (≤ 20, merged by id like the other lists; 2.0–2.4.1 kept this list as plain
data, 2.4.2 validates it with `validateCombo` in `js/core/combo.js`):
```js
Combo = { id: 'cm-…', name: string (≤ 40), parts: WeekItem[] (≤ 8; 2 or more to start), createdAt, updatedAt }
```
A part is a WHAT of §1.8 (`validateWeekItem`): `{ type: 'strength', id }`, `{ type: 'bike', id }` or
`{ type: 'ride', sec }`, stored by id (a workout changed later runs as it is then; one deleted later blocks Start).
**2.4.3:** a WHAT can also be `{ type: 'session', id: 'cm-…' }` — a My plans entry (never a session's part; an older
app drops such an entry). The plan's lookups gain `session(id)`; the entry is done when the day's records hold one
run (`combo.id`) with that `combo.sid` and all `count` parts.

**Sharing (2.4.4).** A session travels as kind `s`: `d = { n, e: [{ t: 's'|'w'|'r'|'b'|'x', id?, i?, s? }], w?, x? }`
(a plan's entries without `r`; `comboEnvelope`, `sharedCombo`). A plan (kind `m`) carries its sessions as
`d.c = [{ n, e }]` (their parts index the plan's `w` and `x`) and entries `{ t: 'c', i, r }`; an older app leaves those
entries out. The privacy guard checks both shapes; a session's own id never travels.

### 1.10 New formats (2.6.0, UX §7.49)
`StrengthBlock.format` adds `'emom'` and `'amrap'` (items one set, no rest; AMRAP's `capSec` 60–3600 s, default 600,
and its `rounds` set by the app: as many as fit 120 work steps, ≤ 40). `StrengthItem.ladder` (Sets, reps): 2–10 reps
values, `sets` its length, `reps` its first (what an older app plays). Expanded steps: EMOM work steps carry
`slot`, `slotNo`, `slotCount` and its rests `restKind: 'minute'`, `fill: 60` (the engine rests what is left of the
minute); AMRAP work steps carry `cap` (the engine ends the block when its time is up; `stats().capLeftSec`). The
strength snapshot keeps `slotAt`, `capAt`, `capBlock`. A shared workout carries the new formats and ladders as they are
stored; an older app reads them as a circuit or sets.

**The record's part link.** Each part of a run is saved as its own record (a ride, a strength workout) with
```js
record.combo = { id: 'run-…', index: 0…count-1, count: 2–8, name: string,   // the run's id, not the session's
                 sid: 'cm-…' }                                                 // 2.4.3: the session's id
```
set by `ctx.combo.tag(record)` in `persistRide` / `persistStrength` just before the write, when the run cursor is on
that part (phase 'part', the record's kind matches, started once the part began). `activity.comboKey` /
`activityCount` count a run once; History groups its parts (`groupSessions`). There is no parent record.

**The cursor** (`kv 'activeCombo'`, per device, never backed up): `js/train/run-cursor.js`'s RunCursor (kind
`'momentum-combo'`, v 1) with `def = { id: 'cm-…', name, parts: [{ kind: 'bike', item, workout?, goal, name } |
{ kind: 'strength', item, workout, name }] }`, `idleGoal` (the goal to give back) and, from 2.4.2, `partAt` (when the
current part began; kept by `restoreRun`). Written at each step, deleted at the end.

---

## 2. Bluetooth layer

### 2.1 `BikeConnection` / `SimulatedBike` / `BikeHub` additions
```js
class BikeConnection extends Emitter {
  // NEW members
  lastErrorCode     // null | 'cancelled' | 'permission' | 'permission-location' | 'bt-off' | 'gatt' | 'timeout'
                    //      | 'unsupported' | 'no-service'   (lastError keeps the human text for Diagnostics)
  reconnectAttempt  // number, 0 when connected
  nextRetryAt       // epoch ms | null — drives "Next try in 4 s"
  lastDataAt        // epoch ms of the last notification | null
  get canReconnect()// true when a BluetoothDevice object from this page life is held (no chooser needed)
  async reconnect() // NEW device.gatt.connect() + full re-discovery + re-subscribe; no chooser, no gesture → boolean
  setRetryForever(on) // NEW true while a ride is active: after the 1, 2, 4, 8 s backoff keep retrying every 10 s
                      //     with no 5-min limit; false (default) → contract behaviour (give up after 5 min)
}
// NEW event: 'retry' ({ attempt, nextRetryAt, errorCode })   // errorCode = lastErrorCode of the failed attempt
```
Behaviour additions:
- `connect()`: a **20 s budget** starts when the chooser closes and covers GATT connect + discovery + subscribe. A
  GATT attempt that fails fast (an error, not a hang) is retried silently, 1 s apart, up to **3** times inside the
  budget → then `lastErrorCode = 'gatt'`; running out of budget (Android can hang ~30 s on an absent device, so each
  attempt's own timeout is `min(BLE_TIMING.connectTimeout, budget left)`) → `'timeout'`. Chooser cancel →
  `'cancelled'` (not an error state in the UI). This replaces base.js's "one retry" for user-started connects.
- Reconnect attempts (backoff loop, `reconnect()`, `reconnectKnown()`) also set `lastErrorCode` from the failure
  (`bt-off` when the error text says the adapter is off or unavailable; `gatt` / `timeout` otherwise) and clear it on
  success; the UX shows the "Bluetooth is off" paused variant from it (UX §7.5).
- Error mapping (Blink messages, see research `webbt.md` §4.6): `NotFoundError` + "cancelled" → cancelled;
  `NotFoundError` + "permission to scan" → permission (Android < 12 → permission-location); "adapter not available" →
  bt-off; `SecurityError` gesture → retried by the next tap (no code); `NetworkError` / `NotSupportedError` → gatt.
- The **first notification after every (re)connect** is still emitted but flagged `reading.first = true` so the
  recorder can ignore it for auto-start (contract `Reading` gets the optional boolean `first`).
- `capabilities.heartRate` becomes true when the FTMS flags announce an HR field **or** the 0x180D service exists
  (learned, as today). `capabilities.resistance` stays informational: the UX never uses a reported resistance on a
  bike without `resistanceControl` (manual knob).
- Heart rate (already in `bike.js`, now contract): a value outside 30–240 bpm — including the 0 that Toputure
  consoles send while the grips are released — is dropped (the `Reading` has no `heartRate`); a fresh 0x180D value
  (≤ 5 s old) wins over the FTMS field. The recorder therefore never sees a fake 0 bpm.
- Grip release (1.2, D19): the first 0x2A37 "no contact" (contact bit off, or 0 bpm) after a valid grip value goes
  out once as a `Reading` `{ source: 'bike', at, hrContact: 0 }`; the zeros that follow are not data. The FTMS HR
  field's 0 is never a release (some modules keep it at 0 while 0x2A37 reads). The recorder ends the grip value at
  once and treats the next one as a new contact; the demo bike's teb6 grips send it too.
- `setResistance(level)` resolves `true` when the control point accepts; the UI confirms through the reported
  resistance (UX §7.9).
- Diagnostics log (1.0.1, `BleDevice` in `js/ble/base.js`, so the strap too): `getLog()` entries are `{ seq, at,
  kind, text, uuid?, hex?, count?, lastAt? }` (`seq` per device, never reused). Repeats of a notification (same
  characteristic, bytes and decoded text) fold into one entry: `count` (≥ 2) identical notifications, the first at
  `at`, the last at `lastAt`; a repeat emits `'log'` with the updated entry (same `seq`). Any other entry (info, read,
  write, error) ends every run (UX §5.8).

`BikeHub` proxies the new members (`lastErrorCode`, `reconnectAttempt`, `nextRetryAt`, `lastDataAt`,
`canReconnect`, `reconnect()`, `setRetryForever()`) and forwards `'retry'`.

### 2.2 `SimulatedBike` (`js/ble/sim.js`)
```js
new SimulatedBike({ profile = 'teb6', setInterval, clearInterval, now, random })   // CHANGED (profile)
// profile 'teb6' (demo default): info { name: 'Demo bike', protocol: 'sim' }
//   capabilities { power: true /* firmware ≈ cadence ÷ 5 W, meaningless */, cadence: true, speed: true,
//     distance: true, energy: true, heartRate: true, resistance: false,
//     resistanceControl: null, powerControl: null, simulation: false }
//   speed = cadence × 0.258 km/h; HR only while holdGrips is true
// profile 'smart': the contract's full-capability simulator (resistance / power control) for tests
sim.setRider({ cadence, holdGrips })   // CHANGED (holdGrips added); cadence 0 = stopped
sim.dropConnection(ms = 8000)         // NEW emits 'reconnecting' then 'connected' (tests the signal UI)
```
The demo starts with cadence 0; `ctx.startDemo({ autoPedal: true })` sets 85 rpm after 2 s (UX §7.16). Starting the
demo disconnects a connected real bike (user-initiated, no auto-reconnect); leaving it puts the real
`BikeConnection` back in the hub in its resting state (`canReconnect` keeps any device object it held).

### 2.3 `HeartRateMonitor`
NEW `lastDataAt`; NEW `canReconnect` / `reconnect()` with the same meaning as the bike.

### 2.4 Letting go of a device nobody uses (1.0.1, ARCHITECTURE §10 D13, UX §7.18)
```js
// BleDevice (js/ble/base.js), so BikeConnection and HeartRateMonitor:
async disconnect(opts)              // CHANGED optional { reason } — why the app let go of the device. It only changes
                                    // the diagnostics line: "Let go of the bike: Momentum in the background" /
                                    // "Let go of the heart-rate monitor: unused for 3 minutes" instead of
                                    // "Disconnected by user". Everything else is disconnect() as before: state
                                    // 'disconnected', lastErrorCode null, nothing reconnects by itself, and the
                                    // held BluetoothDevice stays (canReconnect true, reconnect() needs no chooser).
                                    // opts undefined, null or any non-object: exactly the 1.0.0 disconnect() (it
                                    // never throws, so the teardown always runs).
```
`BikeHub.disconnect()` and `SimulatedBike.disconnect()` take no reason: the app releases the real `BikeConnection`
directly, and the simulator is never released.

---

## 3. Ride layer — `RideRecorder` (`js/ride/recorder.js`, pure)

### 3.1 New members and methods
```js
class RideRecorder extends Emitter {
  // NEW state
  sources        // frozen at start: { power, speed, kcal, hr, level } (see §5.1)
  slots          // frozen at start: { hero, b1, b2, s1, s2, s3 } (see §5.2)
  goal           // RideGoal | null
  level          // current knob level (manual) or last reported resistance (control)
  pausedAt       // epoch ms of the first stopped sample of the current pause | null
  lastPedalAt    // epoch ms of the last pedalling sample | null
  targetState    // 'in' | 'above' | 'below' | null (zone rides)
  get autoStartBlocked()   // true while the lock-out is armed or any suppression reason is active

  // NEW methods
  setCapabilities(caps)            // app wires hub 'info'
  setHrmConnected(bool)
  setLevel(level)                  // clamp 1…levels; applies from the current second (streams.resistance);
                                   // allowed idle, riding and paused (incl. the short-stop phase);
                                   // ignored in 'control' mode (the reported resistance is recorded instead)
  setGoal(goal)                    // allowed idle or paused; moving time / distance / kcal so far count toward the
                                   // new goal; a new or changed zone resets targetState and counts onTargetSec from
                                   // now (earlier on-target seconds of another zone are dropped)
  suppressAutoStart(reason, on)    // reason: 'setup' (4.9; 'onboarding' before) | 'recovery' | 'summary' | 'strength'
  setRecords(bests)                // { 60, 300, 1200, 3600 } previous all-time bests in W, or null when the rider
                                   // has < 3 earlier non-demo rides (live PRs off)
  finish() → { ride, streams, snapshot }   // CHANGED snapshot = pre-finish snapshot (Resume ride)
  discard() → snapshot                     // CHANGED returns the pre-discard snapshot (Undo)
  static restore(snapshot, { now, getSettings, pauseReason = 'manual' })   // CHANGED restores into 'paused'
}
```
1.3 guided workouts (UX §7.24, ARCHITECTURE §10 D20 — the live engine `js/ride/workout-run.js`): a ride whose goal is
a workout follows it on its moving time. NEW events (in `RECORDER_EVENTS`): **'workout-step'** `{ index, count, step,
next, level, at }` — a step starts (also the first, at the ride start, and the current one when a paused ride is given a
workout); `#level` was just set to the step's level (manual mode; `null` levels leave it) — and **'workout-done'**
`{ count, totalSec, at }`; `at` = epoch ms of the second that caused it. CHANGED 'lap' payload: a lap the workout closes
carries `workout: true` (a step of ≥ 60 s, a run of short steps, or the rest of the ride a minute after the end, closed
retroactively at the end). Auto lap waits during a workout ride. A restored ride rebuilds its workout run from its
streams: no event, the snapshot's level kept; nothing new in the snapshot.

### 3.2 Rules (constants exported as `RECORDER_RULES` for tests)

| Rule | Value |
|---|---|
| Pedalling | fresh cadence ≥ 10 rpm (no cadence capability: power ≥ 10 W) |
| Stopped | cadence < 5 rpm and (power source `bike` → bike power ≤ 5 W); no cadence capability: power ≤ 5 W and speed ≤ 1 km/h |
| Auto-start | idle, bike connected, `!autoStartBlocked`, 2 consecutive pedalling samples (readings with `first: true` ignored) → `start()`; the 2 samples are back-filled; emits `'autostart'` |
| Lock-out | armed by `finish()`, `discard()` and auto-finish; cleared after 10 consecutive non-pedalling seconds (or no bike data) or by `start()`; emits `'lockout'` ({ active }) |
| Auto-pause | riding, 3 consecutive stopped samples → `pause('auto')`; the 3 samples are removed from the streams (paused time); `pausedAt` = first stopped sample; emits `'autopause'` |
| Auto-resume | paused with reason `auto` or `disconnect`, bike connected, 2 consecutive pedalling samples → `resume()` with back-fill; emits `'autoresume'` |
| Manual pause | no auto-resume; 3 s of pedalling → `'nudge'` ({ kind: 'pedalling-while-paused' }) once per pause |
| Disconnect | `setBikeConnected(false)` while riding → `pause('disconnect')` |
| Long pause | `'long-pause'` ({ minutes: 10 }) at 10 min paused, ({ minutes: 60 }) at 60 min — the app then auto-finishes |
| Auto-lap | every `autoLapMin` × 60 s of moving time or `autoLapKm` × 1000 m of distance (whichever is set) |
| Zone tracker | 3-s power (HR hero: HR); change after 2 samples in the new zone or > 2 % of FTP (max HR) beyond the edge |
| Target state | band from `metrics.targetBand(goal.zone, ftp)`; on-target sample = 3-s power in [low, high); leave `in` after 10 samples outside the band ± 3 % FTP; back to `in` after 3 samples inside; emits `'target'` ({ state }); Zone 1 (low = 0) can only be `in` or `above` |
| Frozen at start | `sources`, `slots`, FTP, weight, max HR, `calibrationPct`, `levels`, auto-lap / auto-pause settings (stored on the ride or in the snapshot); changes to them apply to the next ride. Units, sounds, voice, haptics and full screen apply at once |
| Display moving time | `LiveStats.movingSec` excludes the 1–2 trailing stopped samples that a pending auto-pause may still remove, so the UI clock never jumps back (UX §7.3) |
| Live PR | when a rolling best (60, 300, 1200, 3600 s) first exceeds `bests[w]` in this ride → `'pr'` ({ window, watts, prev }); once per window per ride |

### 3.3 Per-sample values
- **Power:** `sources.power === 'estimate'` → `metrics.estimatePower(cadence, level, { levels, calibrationPct })`;
  `'bike'` → the reading's power; `null` → `null`. The result is what `streams.power` stores.
- **Level:** `streams.resistance` stores the manual level (manual mode) or the reported resistance (control mode).
- **Speed / distance:** `sources.speed === 'bike'` → the contract's bike rules; `'virtual'` →
  `metrics.virtualSpeedKmh(power, { massKg: weightKg + 9 })` integrated.
- **Calories:** `sources.kcal` (UX §7.15): `'power'` → `kcalFromWork` per second; `'hr'` → `kcalFromHr` when the HR
  is valid, else the power formula for that second; `'bike'` → device counter deltas.
- **Heart rate:** strap (hrm) preferred over the bike (contract); `LiveStats.hrSource` says which.

### 3.4 `LiveStats` additions (all numbers or `null`)
```js
{ ...Summary, ...contractLiveFields,              // contract: power, power3s, power30s, cadence, speed, heartRate,
                                                  //           resistance, powerZone, hrZone, lap, prevLap
  movingSec, elapsedSec, pauseSec,                // NEW pauseSec = current pause length (0 when riding)
  wkg, pctFtp, hrPctMax,                          // NEW from power3s / heartRate
  level, levels,                                  // NEW
  revolutions,                                    // NEW
  best: { 60, 300, 1200, 3600 },                  // NEW live rolling bests this ride (W | null)
  onTargetSec, targetState,                       // NEW zone rides
  target: { zone, lowW, highW, recipe } | null,   // NEW recipe = metrics.powerRecipe(...)
  goal: GoalProgress | null,                      // NEW metrics.goalProgress(goal, stats)
  hrSource: 'strap'|'grips'|null, hrStale: bool,  // NEW
  hrMeasuring: bool,                              // 1.2: grips held, the console still counting up (no value yet)
  hrSeenThisRide: bool,                           // NEW false until the first valid HR of this ride → the UI says
                                                  //     "No reading from the grips — try a strap" after 120 s moving
  dataAgeSec,                                     // NEW seconds since the last bike reading
  pauseKind: 'short'|'sheet'|null,                // NEW 'short' while auto-paused < 10 s, 'sheet' after (manual and
                                                  //     disconnect pauses are 'sheet' at once); drives banner vs sheet
  lapCount,                                       // NEW
  workout }                                       // NEW 1.3 (UX §7.24) null, or while a workout ride is active
                                                  //     { id, name, steps (resolved), index, count, step, next, sec,
                                                  //     totalSec, startSec, stepSec, remainingSec, done, afterSec, at }
                                                  //     on the workout's own moving seconds (= the header clock)
```
`powerZone` / `hrZone` are the hysteresis-stable zones (CHANGED meaning: previously raw).

### 3.5 Snapshot additions
`goal, level, sources, slots, ftp, calibrationPct, levels, pausedAt, lastPedalAt, onTargetSec, targetState,
zoneTracker state, bests, lockout, laps, hrSeenThisRide` (everything needed so `restore()` continues identically).
`app.js` stores `kv 'activeRide'` / `kv 'lastFinished'` as `{ ...recorder.snapshot(), cues: cues.state() }`, so
halfway / final-stretch / goal cues are not replayed after Resume ride or crash recovery.

---

## 4. `js/ride/metrics.js` additions (pure; may re-export from `js/ride/power-model.js` and `js/ride/insights.js`)

### 4.1 Zones
```js
export const POWER_ZONES = [   // lower-inclusive fraction of FTP
  { zone: 1, lo: 0,    name: 'Recovery',  label: 'very easy' },
  { zone: 2, lo: 0.55, name: 'Endurance', label: 'all-day pace' },
  { zone: 3, lo: 0.75, name: 'Tempo',     label: 'comfortably hard' },
  { zone: 4, lo: 0.90, name: 'Threshold', label: 'hard, steady breathing' },
  { zone: 5, lo: 1.05, name: 'VO2 max',   label: 'very hard, minutes only' },
  { zone: 6, lo: 1.20, name: 'Anaerobic', label: 'brief, hard bursts' },
  { zone: 7, lo: 1.50, name: 'Sprint',    label: 'all-out, seconds only' } ];
export const HR_ZONES = [      // lower-inclusive fraction of max HR (or of the reserve with 'hrr')
  { zone: 1, lo: 0,    name: 'Very light', label: 'easy, relaxed' },
  { zone: 2, lo: 0.60, name: 'Light',      label: 'easy, you can chat' },
  { zone: 3, lo: 0.70, name: 'Moderate',   label: 'steady, short sentences' },
  { zone: 4, lo: 0.80, name: 'Hard',       label: 'hard, only a few words' },
  { zone: 5, lo: 0.90, name: 'Maximum',    label: 'all-out' } ];
export const TARGET_BANDS = { 1: [0, 0.55], 2: [0.55, 0.75], 3: [0.75, 0.90], 4: [0.90, 1.05], 5: [1.05, 1.20] };
// = the zone bounds (binding decision); zones 6–7 are not targets.

powerZones(ftp) → [{ zone, name, label, min, max, color }]   // CHANGED label added; min/max in W (Z7 max Infinity)
hrZones(maxHr, restHr, method = 'max') → same shape          // CHANGED label added; 'hrr' = rest + k(max − rest)
createZoneTracker({ need = 2, marginRatio = 0.02 }) → { update(value, zones, ref) → zone|null, state, reset() }
                                                              // NEW ref = FTP (power) or max HR (HR)
targetBand(zone, ftp) → { lowW, highW, midW } | null          // NEW from TARGET_BANDS
```

### 4.2 Power model (estimated power for manual-knob bikes)
```js
// B(c) = 0.01243107769·c² + 1.145964912·c − 23.50977444        (c in rpm)
// k(L) = 0.6 · 3^((L − 1)/(N − 1))                              (N-level knob; N = 16 → 0.60 … 1.80)
// P    = max(0, B(c) · k(L) · calibrationPct / 100)             (W; rounding only at display)
levelFactor(level, levels = 16) → number
estimatePower(cadenceRpm, level, { levels = 16, calibrationPct = 100 } = {}) → number|null   // null if cadence null
cadenceForPower(watts, level, { levels = 16, calibrationPct = 100 } = {}) → number|null      // inverse of B·k·cal:
//   c = (−b + √(b² − 4a(c0 − W/(k·cal)))) / (2a), a = 0.01243107769, b = 1.145964912, c0 = −23.50977444,
//   k = levelFactor(level, levels), cal = calibrationPct / 100;  watts ≤ 0 → null
powerRecipe({ lowW, highW }, { levels = 16, calibrationPct = 100, currentLevel, minRpm = 50, maxRpm = 110 })
  → { suggestedLevel,                                    // level whose P(80 rpm) is closest to (lowW+highW)/2; ties → lower
      suggested: { level, lowRpm, highRpm, feasible },   // at suggestedLevel
      current:   { level, lowRpm, highRpm, feasible } }  // at currentLevel
//   lowRpm  = lowW ≤ 0 ? minRpm : max(ceil(cadenceForPower(lowW, level)), minRpm)
//   highRpm = min(floor(cadenceForPower(highW, level)), maxRpm)
//   feasible = highRpm − lowRpm ≥ 2   (a band at least 3 rpm wide; UI hides the cadence chip when false)
```
Test vectors (N = 16, calibration 100 % unless stated): k(1) = 0.6000, k(8) = 1.0019, k(16) = 1.8000 ·
B(80) = 147.73 · estimatePower(80, 8) = 148.00 · (90, 8) = 180.65 · (60, 1) = 54.00 · (100, 16) = 387.72 ·
(85, 12) = 219.85 · (80, 8, cal 120) = 177.60 · (70, 4, cal 80) = 70.33 · (15, 8) = 0 · (0, 8) = 0 ·
cadenceForPower(150, 9) = 77.233 · (180, 9) = 85.998 · (150, 8) = 80.635 · (180, 8) = 89.807 ·
powerRecipe({ lowW: 150, highW: 180 }, { currentLevel: 8 }) → suggestedLevel 9 (P(80) = 159.25 vs 171.35 at level 10),
suggested 78–85 rpm, current 81–89 rpm · powerRecipe({ lowW: 262.5, highW: 300 }, { currentLevel: 8 }) (FTP 250, Z5)
→ suggestedLevel 16 with 80–85 rpm; current raw 112.3–121.5 → lowRpm 113, highRpm 110 → feasible false ·
powerRecipe({ lowW: 110, highW: 150 }, { currentLevel: 8 }) (FTP 200, Z2) → suggestedLevel 6 (74–87 rpm), current
68–80 rpm · powerRecipe({ lowW: 0, highW: 110 }, { currentLevel: 8 }) (FTP 200, Z1) → suggestedLevel 1 (P(80) =
88.64), suggested 50–90 rpm (raw high 90.89), current 50–67 rpm (raw high 67.26) · powerRecipe({ lowW: 0, highW: 66 },
{ currentLevel: 8 }) (FTP 120, Z1) → suggestedLevel 1, suggested 50–67 rpm (raw high 67.33); current raw high 50.42 →
50–50 → feasible false.

### 4.3 Goals, weeks, streaks, FTP, load
```js
goalProgress(goal, stats) → { pct /*0…∞*/, done, remaining, over, unit: 's'|'m'|'kcal'|null } | null
//   time/zone: movingSec vs value; distance: distanceM vs value; kcal: kcal vs value; free → null
eftp(rides, { now, days = 90 }) → { watts, best20, rideId, date } | null
//   watts = round(0.95 × best 20-min power) over non-demo rides started within `days`
weekProgress(rides, weeklyMinutes, now, { extraSec = 0 } = {})
  → { minutes, goal, pct, remaining, daysLeft /*incl. today*/, perDay, met,
      days: [{ date: 'YYYY-MM-DD', minutes, done, today, future }] }      // ISO week, local time, non-demo;
                                                                          // done = minutes ≥ 10 (the streak rule)
streak(rides, now, { minMinutes = 10, weeklyMinutes } = {})
  → { days, bestDays, todayCounted, weeks, bestWeeks, thisWeekMet }       // CHANGED (was { days, weeks })
rpeLoad(rpe, movingSec) → number          // 100 × (movingSec / 3600) × (rpe / 10)²; rpe null → null
dailyLoad(rides) → [{ date, load, source: 'power'|'rpe' }]   // CHANGED uses summary.tss, else rpeLoad; skips demo
trainingLoad(rides, days, now) → [{ date, ctl, atl, tsb, ramp }]
//   CHANGED: k = 1 − e^(−1/τ), τ 42 / 7; tsb = previous day's ctl − atl; ramp = ctl − ctl 7 days earlier
formLabel(tsb) → 'fresh' (tsb > 5) | 'balanced' (−10 ≤ tsb ≤ 5) | 'building' (−30 ≤ tsb < −10) | 'overreaching' (tsb < −30)
```

### 4.4 Records, achievements, celebration, insights
```js
export const BEST_WINDOWS = [5, 60, 300, 1200, 3600];
records(rides, { scope = 'all' /*'all'|'year'|'90d'*/, now }) →            // CHANGED shape; demo excluded
  { power: { [sec]: { watts, wkg, rideId, date } | null },
    longestRide: { sec, rideId, date } | null, farthestRide: { m, rideId, date } | null,
    mostKj: { kj, rideId, date } | null, highestLoad: { load, rideId, date } | null,
    longestStreak: { days, endDate } | null }
achievements(ride, previousRides, settings, { now })
  → [{ type: 'pr'|'goal'|'week'|'streak', key, value, prev, delta, rank /*1|2|3|null*/ }]
//   PR keys in priority order: power3600, power1200, power300, longestRide, farthestRide, power60, power5;
//   a PR needs ≥ 1 earlier non-demo ride covering the window; strictly greater; ties keep the earlier record.
//   goal: goal reached; week: the week went from < goal to ≥ goal with this ride;
//   streak milestones: days 3, 7, 14, 21, 30, 50, 100 · weeks 2, 4, 8, 12, 26, 52. Demo rides → [].
//   4.17.0 streakShown(a): whether the activity's page shows a streak: weeks; days only as the longest so far
celebration(achievements, { isDemo }) → { level: 'pr'|'goal'|'week'|'streak'|'plain', achievement|null }
insights(summary, { ftp, isFirst, isDemo, hasPr, week /* weekProgress() */ })
  → { title: 'demo'|'good-start'|'strong'|'easy'|'nice',
      zones: [zoneA, zoneB?] | null,           // zones with ≥ 10 % of the ride, by time; one if ≥ 70 %
      push: '5min'|'1min'|null,                // best 5 min ≥ 1.05 FTP, else best 1 min ≥ 1.20 FTP
      recovery: 'easy'|'fresh'|'tomorrow'|'rest'|null,   // load < 25 · < 150 · 150–300 · > 300
                                               // (load < 25 at intensity ≥ 0.76 → 'fresh'; title never 'easy' then)
      fallback: 'no-ftp'|'no-power'|null,
      week: { minutes, goal, met, remaining } }
//   Returns codes, not English; js/ui/strings.js composes the sentences (UX §9.7).
largestRemainder(values) → int[]               // percentages summing to 100
```
**2.0 (ARCHITECTURE §10 D32, D38; UX §7.38): every kind of record, counted inside.** The aggregators above (and those
of §5.5–5.8) take every saved record and apply `js/core/activity.js` (§5.10) themselves; a list of rides gives the 1.x
results unchanged. `rule` (an option where the weekly minutes matter) is one of `activity.WEEKLY_RULES`, default
`WEEKLY_RULE` = 'work' (R2 = c).
```js
isDemoRide === activity.isDemo                          // re-exported: one demo rule for every kind
weekProgress(records, weeklyMinutes, now, { extraSec, minMinutes, rule })   // minutes = Σ activity.goalSec()
  → { …as above, days: [{ date, minutes, done, today, future, workout }] }  // done: ≥ minMinutes or a counted workout
                                                                            // workout: the day has a counted workout
streak(records, now, { minMinutes, weeklyMinutes, rule })
  → { …as above, withWorkouts }                         // days: activity.streakDayKeys; weeks: goal minutes
                                                        // withWorkouts: a workout exists and keeps the streak
recordLoad(record) → { load, source: 'power'|'rpe'|'est' } | null   // NEW: a ride's rideLoad(); any other kind its
                                                                    //   summary.load ('rpe' once rated, else 'est')
dailyLoad(records) → [{ date, load, source: 'power'|'rpe', estimated }]   // every kind (recordLoad); estimated also
                                                                          //   when a workout's load is an estimate
rideTotals(records, range) · periodTotals(records, period, opts) → { start, key,
  rides, distance, kj, tss, zoneSecs, noZoneSecs, rideSec,      // rides only
  seconds, kcal, load, activities,                              // every kind (seconds: active time; a session once)
  workouts, sets, reps, volumeKg,                               // strength (workouts: counted workouts)
  goalSec, strengthGoalSec }                                    // the weekly minutes rule; its strength part
records(records, { scope, now, rule })                  // rides only, but longestStreak: the day-streak days
effortRanks(ride, records) · eftp · liveBests           // rides only (other kinds: no efforts, no gate count)
achievements(record, previousRecords, settings, { rule })   // ride PRs vs rides; week and streak over every kind;
                                                            //   any other kind: its week and streak ones only
```
Also rides only, the other kinds ignored: `coach.rideIsHard` and the coach's bike rules (its form and week catch-up
count every kind and the weekly minutes), `ghost.canBeGhost` / `recentGhosts` / `raceDistances` / `bestOverDistance` / `armedRace`,
`plans.rideSession` (so `planStatus` and `planAfterRide`), `race.js` (`'ride-saved'` of another kind keeps
`goals.race`; `raceRecordFor` → null), `training-plan.planRideSaved` (→ false), `metrics.recomputeRide` (any other kind
comes back unchanged, the same objects), `cleanRideGripHr` / `cleanSavedGripRides` (skipped). `badges.badgeBoard` /
`badgesOfRide`: rides, distance, time and longest from rides, the streak group from the day-streak days (a workout's
id can earn one). `year-review`: `yearRecords(records, year)` NEW (every kind), `yearRides` rides only, `reviewYears`
years with a ride; `yearReview()` adds `rideSec` (and per month), its `movingSec` and `kcal` count every kind,
`bestMonth` ties on the rides' moving time. `home-cards.lastWeekRecap()` adds `workouts`; its minutes are the weekly
minutes, `movingSec` every kind; a week with workouts but no ride has a recap; `backupReminder` counts every kind.

### 4.5 `Summary` additions (stored on the ride; old rides may lack them → treat as null)
```js
{ ...contractSummary,
  pausedSec, revolutions,
  avgLevel, maxLevel, levelSecs /* { [level]: sec } */,
  onTargetSec,                     // zone rides
  hrCoverage,                      // 0–1 share of moving seconds with a valid HR
  load, loadSource: 'power'|'rpe'|null,       // tss (power) or rpeLoad
  curve: [{ sec, watts }],         // ≤ 30 log-spaced points: 1,2,3,5,8,10,15,20,30,45,60,90,120,180,300,480,600,
                                   // 900,1200,1800,2700,3600,5400,7200 s (only ≤ ride length)
}
// best.power keeps the contract windows { 5, 60, 300, 1200, 3600 }.
recomputeRide(ride, streams, settings) → { ride, streams }
//   NEW: when ride.sources.power === 'estimate', re-estimates streams.power from cadence + resistance (level) with
//   the current calibration and the ride's own `levels` (the recorded levels were picked on that scale); then
//   summarize() with the current FTP / weight / max HR; updates ride.calibrationPct; achievements unchanged.
//   Demo rides are recomputed too but stay excluded everywhere.
```

---

## 5. New pure modules

### 5.1 `js/ride/sources.js`
```js
resolveSources(settings, capabilities, { hrmConnected }) →
  { power: 'estimate'|'bike'|null,      // UX §7.15: auto → bike if resistanceControl && caps.power,
                                        //   else estimate if caps.cadence, else bike if caps.power, else null
    speed: 'bike'|'virtual'|null,       // 'bike' needs caps.speed, else virtual when power exists
    kcal: 'power'|'hr'|'bike'|null,     // chosen source with its fallback chain
    hr: 'strap'|'grips'|null,
    level: 'manual'|'control' }         // control when capabilities.resistanceControl is non-null
```

### 5.2 `js/ride/slots.js`
```js
assignSlots({ sources, capabilities, primary, layout }) → { hero, b1, b2, s1, s2, s3 }   // slot metric keys
// CHANGED 1.0.1 (ARCHITECTURE §10 D14): `layout` = settings.display.layout; the recorder passes it at both call sites
// (ride start and the idle preview getter). Keys: UX §6 data-metric keys plus `time` (moving time; data-metric
// 'movingTime') and `avgHeartRate` (data-metric 'avgHr'); statKey() / slotMetricFor() map between them.
// layout null — exactly the 1.0.0 result:
//   hero: primary if available, else power → cadence → heartRate → speed (primary may now be time or distance)
//   b1, b2: first two available of [cadence, level, speed, avgPower] ≠ hero (level always available)
//   s1, s2, s3: [heartRate, distance, kcal]; if hero is heartRate, s1 = speed (else avgPower); s2 is distance (a
//   distance hero: speed, else avgPower, else time)
//   TEB6 → { hero: 'power', b1: 'cadence', b2: 'level', s1: 'heartRate', s2: 'distance', s3: 'kcal' }
// layout { hero, b1, …, s3 } (validateLayout()): each chosen metric when available on this ride (power / avgPower
//   need a power source, speed / avgSpeed a speed source, cadence caps.cadence; heartRate, avgHeartRate, level,
//   distance, kcal, time always); an automatic hero = primary, else power → cadence → heartRate → speed → time →
//   distance, skipping metrics the tiles hold; every other open slot: its metric in the automatic arrangement around
//   that hero if not placed yet, else the first automatic metric the choices displaced, else the first unplaced of
//   [heartRate, distance, time, kcal, level, cadence, speed, power, avgHeartRate, avgSpeed, avgPower]. Never a metric
//   twice; with a custom layout no slot is null.
slotAvailability(sources, capabilities) → { power, avgPower, cadence, speed, avgSpeed, heartRate, avgHeartRate,
  level, distance, kcal, time }                 // CHANGED 1.0.1: avgSpeed, avgHeartRate, time added
swapLayout(layout, slot, metric) → layout       // NEW 1.0.1: `slot` shows `metric`; the slot that showed it takes this
                                                //   slot's old metric, or null when it may not hold it
statKey(metric), slotMetricFor(key), slotAllows(slot, metric), SLOT_KEYS, TILE_SLOTS, HERO_METRICS, TILE_METRICS
```

### 5.3 `js/ride/cues.js` — `CueEngine` (rate limits live here, testable)
```js
class CueEngine extends Emitter {
  constructor({ now = Date.now })
  configure({ goal, ftp, units, voiceEvery, weekBaseSec, weeklyGoalSec, weekMetAtStart })
  onSample(stats)              // once per recorder 'sample'
  onTick(stats)                // every second from the app's 1 Hz timer, in every recorder state (samples stop while
                               // paused): fires the delayed auto-pause cue when stats.pauseKind turns 'sheet' and
                               // releases coach cues that were waiting for the 60 s spacing
  onEvent(type, payload)       // recorder: 'state','lap','autopause','autoresume','nudge','target','pr';
                               // app: 'bike-connected','bike-lost','bike-back','strap-lost','strap-back','saved'
  state() → object             // once-per-ride flags + last-fired times (app.js stores it beside the recorder
                               // snapshot, §3.5)
  restore(state)
  reset()
}
// emits 'cue' { kind, toast: { key, params, kind: 'cue'|'lap'|'warn' } | null,
//               speech: { key, params } | null,
//               sound: 'connected'|'start'|'pause'|'pause-manual'|'resume'|'lap'|'coach'|'goal'|'pr'|'lost'|'back'
//                      |'strap'|'nudge'|'saved'|null,
//               haptic: number|number[]|null }
// kinds: connected, start, pause (payload reason auto|manual), resume, lap, half, last, goal, week, above, below,
//        pr, bike-lost, bike-back, strap-lost, strap-back, nudge, periodic, saved
// UI-local feedback (not cues): error sound, hold / level / long-press / locked-touch haptics → feedback.* directly.
// Rules (UX §8): coach cues (half, last, above/below, pr, week) not in the first 60 s and ≥ 60 s apart; a blocked
// half / last / week cue waits ≤ 60 s then is dropped, a blocked above / below / pr cue is dropped at once;
// any kind ≤ 1 per 30 s except lap; half / last / goal once per ride; week once per ISO week; pr 1 / min.
// 'pause' (reason auto) fires only when pauseKind becomes 'sheet' (short stops are silent); 'resume' fires only
// after a manual pause or a 'sheet' pause; 'half' is skipped when 'last' would come at or before halfway
// (time goals ≤ 10 min, distance goals ≤ 2 km / 2 mi); there is no hold-complete sound — 'saved' plays after the
// save succeeded.
```
1.3 guided workouts: a 'lap' with `workout: true` is counted (the numbers and delta of a later lap) but not cued — the
workout's own cues say it. Those come from the pure `WorkoutCues` of `js/ride/workout-cues.js` (`step(p)` for
'workout-step', `done(p)` for 'workout-done', `sample(stats)` for the 3-2-1 countdown; payloads `{ kind, sound, speech,
haptic, toast, announce }` with strings.js keys; nothing for a second processed more than 2.5 s late) delivered by
`js/ui/workout-audio.js` `startWorkoutFeedback()` (UX §7.24, §8).

### 5.4 `js/ui/strings.js`
```js
export const STRINGS = { 'home.greet.morning': 'Good morning', … }   // every key of UX §9
export function t(key, params = {}) → string                         // {placeholder} substitution; missing → key;
                                                                     // uses key + '.one' when params.n === 1 and
                                                                     // that key exists (UX §9 plural rule)
export function zoneFull(z, kind) / zoneShort(z, kind) / zoneDescriptor(z, kind)
export function insightText(insights, summary, settings) → { title, sentence, weekLine }
export function speech(key, params) → string                         // "about" for estimated values, unit words
```
Pure (no DOM) so it can be unit-tested; the only place English text lives.
2.0 (ARCHITECTURE §10 D40): the dictionary moved verbatim to `js/i18n/en.js` (data only; 2.x copy in per-package
blocks, each key once: `tests/i18n-keys.test.mjs`); `strings.js` imports and re-exports it as `STRINGS`, so the API
above is unchanged. Added: `setPseudoLocale(fn | null)` and `pseudoLocaleWanted(location)` — the dev-only `?lang=qps`
pseudo-locale (`dev/pseudo-locale.js`), which t() and tParts() apply to every template and speech() never.

### 5.5 `js/ride/coach.js` — the coach pick (NEW 1.3, ARCHITECTURE §10 D23, UX §7.27)
```js
coachPick({ rides, settings, now, t }) →        // rides: saved rides (non-demo used); settings.goals.weeklyMinutes;
  { level: 'easy'|'steady'|'hard',              // t: strings.js t() for the library names
    workout: Workout,                           // a libraryWorkout(id, t), or (catching up on the week) a
                                                //   steadyWorkout of 35–60 min: source 'library', id 'coach-steady-<n>',
                                                //   name t('coach.wo.steady', { n }), note t('coach.wo.steadyNote', { n })
    reason: { key: 'coach.why.<rule>', params } }   // first | hardYesterday | hardDays | tired | new | back |
                                                //   week ({ min: minutes left, n: days left }) | fresh | rested | steady
rideIsHard(ride) → boolean                      // RPE ≥ 6 when rated; else a hard workout ridden ≥ ½, IF ≥ 0.85 as
                                                //   shown, load ≥ 100, ≥ 300 s in Z5–7 or ≥ 1200 s in Z4–7
coachHidden({ pick, rides, settings, now, hiddenDay, rideActive, nextGoal })
  → 'ride'|'plan'|'noBike'|'notToday'|'done'|'taken'|'none'|null   // null = Ride home shows the card
COACH_RULES, HARD_ROTATION, STEADY_ROTATION    // the numbers of UX §7.27; the hard / steady workout turns
```
`js/ui/coach-card.js` (NEW): `coachCopy(pick) → { pick, why, name } | null`, `readCoachMemory(db) → { hiddenDay }`,
`COACH_KV = { hiddenDay: 'coachHiddenDay' }`, `createCoachCard(ctx, { after, rideActive, nextGoal, swap, drop })
→ { render(rides?), move(), destroy(), el }`. **kv** `'coachHiddenDay'` (NEW): the local day 'YYYY-MM-DD' "Not today"
was tapped on — per device, not a setting, never in a backup (like `'recapClosed'` and `'backupLaterAt'`, D16).

### 5.6 `js/core/challenge.js` (NEW 1.4, ARCHITECTURE §10 D25, UX §7.29)
Pure; reads saved records (4.0.2: every kind, through `activity.goalSec`) and returns numbers and level codes —
**nothing is stored** (no setting, no record, database or backup field changes). Amounts are in **minutes** (until 4.0.1
in km or mi); a level is `'bronze' | 'silver' | 'gold'`, no medal is `null`.
```js
CHALLENGE_RULES = { months: 3, factor: 1.25, silver: 0.75, bronze: 0.5, roundTo: 5,
  steps: [{ upTo: 100, step: 10 }, { upTo: 500, step: 25 }, { upTo: Infinity, step: 50 }], minGold: 60, history: 6,
  fallback: { bronze: 200, silver: 400, gold: 600 } }
LEVELS = ['bronze', 'silver', 'gold']
monthStart(ms, n = 0) → epoch ms   // local 1st 00:00, moved n months; monthKey(ms) → 'YYYY-MM' | null
daysLeft(now) → int                // today included: 1 on the last day
roundGold(raw) → int;  roundTo5(x) → int;  levelOf(value, targets) → level | null
nextLevel(level) → level | null    // null → 'bronze' … 'gold' → null
challengeTargets(base) → { bronze, silver, gold, fallback: boolean }   // base null / 0 → the starter levels
monthSeconds(records) → { byMonth: Map<'YYYY-MM', seconds>, firstMonth: epoch ms | null }   // goalSec, non-demo only
monthChallenge(records, monthMs, { totals }) →   // whole months only: not the first activity's month nor earlier
  { start, end, key, months /* months averaged, 0–3 */, base /* minutes | null */,
    targets: { bronze, silver, gold, fallback }, minutes, level }
challengeOverview(records, { now, history = 6 }) →
  { current: monthChallenge() + { daysLeft }, past: monthChallenge()[] /* oldest first, from the first month on */ }
activityChallenge(record, records) →   // any kind
  { start, key, targets, before, after /* the month's minutes without / with this record */, from: level | null,
    to: level, crossed: level[] /* e.g. ['bronze', 'silver'] */ } | null   // null: demo, no minutes, no new level
```
`js/ui/challenge.js` (UI, pure models + small DOM builders): `challengeCardModel(records, { now })` → the Progress
card's strings and numbers (`title`, `sub`, `value`, `p` (0–1), `bar`, `level`, `next`, `levels[]` with `amount`, `pos`
(0–1) and `reached`, `history[]` with `short`, `level`, `word`, `sr`); `challengeCard(ctx, records, now)` →
`<section class="card chal">`; `challengeRows(records, { now })` → Create's rows (`id` 'minutes' | 'workouts');
`challengeCelebration(activityChallenge())` → `{ level: 'challenge', icon: 'clock', over, title, est: false, line }`
(a ride's summary header, `detail.celebrationModel()`'s shape; `level` gains the value `'challenge'` there only —
`insights.celebration()` is unchanged); `challengeHeader(cel, ride, records)` (that header in place of a streak or plain
one); `challengeAchievement(activityChallenge())` → `{ type: 'challenge', icon, k, v, est, d }`,
`withChallengeCard(cards, record, records)` (the strip card after PR, goal and the week's goals) and
`challengeStrip(ctx, record, records)` → `<div class="ach">` | null (a page with no other achievements).

### 5.7 `js/ride/badges.js` (NEW 1.4, ARCHITECTURE §10 D26, UX §7.30) — pure, nothing stored
```js
BADGE_GROUPS → [{ id, counts, thresholds }]   // page order, frozen; 30 badges (BADGE_TOTAL)
//   rides    'rides'    10 25 50 100 250 500 1000
//   distance 'distance' 100 250 500 1000 2500 5000 10000      km, or mi for imperial riders (the same numbers)
//   time     'hours'    10 25 50 100 250 500                  hours of moving time
//   streak   'days'     3 7 14 30 60 100                      days in a row (UX §7.14: a day = ≥ 10 min, rides summed)
//   longest  'minutes'  30 60 90 120                          the longest single ride's moving time
BADGE_GROUP_IDS → ['rides', 'distance', 'time', 'streak', 'longest'];  BADGE_TOTAL → 30;  STREAK_DAY_SEC → 600
badgeBoard(rides, { units = 'metric', now = Date.now() } = {}) →
  { groups: [{ id, thresholds,
               value,                                   // progress: rides · km or mi · hours · the CURRENT ride streak
                                                        //   (metrics.streak(rides, now).days) · longest ride in min
               earned: [{ threshold, rideId, date }],  // date = startedAt of the ride that crossed it; smallest first
               next: { threshold, value, fraction /* 0–1 */ } | null }],   // null: every badge of the group earned
    earned /* count */, total: 30,
    latest: { group, threshold, rideId, date } | null }   // newest ride; one ride: first group, then its biggest
badgesOfRide(rides, rideId, { units = 'metric' } = {}) →
  [{ group, thresholds /* all it crossed */, threshold /* the biggest */, next: number|null,
     nextEarned /* a later ride earned `next` since */, date }]   // page order
// Non-demo rides with a numeric startedAt only (junk skipped), oldest first, id as the tie-break; a ride without
// numbers still counts as a ride. Comparisons in canonical units (m, s) with a 1e-6 tolerance for float sums.
```
`js/ui/badges.js` (1.4, not pure-only: two DOM builders work through `ctx.dom`): `BADGE_ICONS` (rides `bike`,
distance `route`, time `clock`, streak `flame`, longest `stopwatch`), `BADGE_ICON` (`medal`), `BADGES_HASH`,
`badgeNumber(n)`, `badgeLabel(group, threshold, units)`, `badgeProgress(group, value, threshold, units)`,
`badgeDate(ms, now)`, `badgePageModel(rides, { units, now })`, `badgesCardModel(rides, { units, now })`,
`rideBadgeWins(ride, rides, settings)` → `[{ group, icon, label, next /* string | null */ }]`,
`badgeCelebration(wins)` → the shape of detail.js `celebrationModel()` with `level: 'badge'` (or null),
`badgeAchCards(wins)` → the shape of `achievementCards()` with `type: 'badge'`, `medal(dom, icon, next)`,
`badgesCard(ctx, rides, settings, now)`.

### 5.8 `js/ride/year-review.js` (NEW 1.4, ARCHITECTURE §10 D27, UX §7.31)
```js
YEAR_RANGE = { min: 1970, max: 9999 }; REVIEW_MONTH = 0 /* January */; TIE_METRES = 10
isReviewYear(year) → boolean
yearBounds(year) → { from, to } | null        // local midnight of 1 Jan and of the next 1 Jan: the year is [from, to)
yearOf(ms) → number | null                    // local calendar year
yearIsOver(year, now) → boolean               // now ≥ next 1 January ("so far" → "in review")
yearRides(rides, year) → Ride[]               // non-demo rides started in the year, oldest first
reviewYears(rides, { now }) → number[]        // years with non-demo rides, newest first, never after now's year
cardYear(rides, { now }) → number | null      // January: last year if it has rides; else the newest year with rides
bestMonth(months) → { month, rides, distanceM, movingSec } | null   // distance to 10 m → whole seconds → earlier month
yearReview(rides, year, { now }) →
  { year, from, to, final /* year over */, current /* holds now */,
    rides, distanceM, movingSec, kcal,                                 // = rideTotals(rides, { from, to })
    months: [{ month /* 0–11 */, from, to, rides, distanceM, movingSec, kcal, future, current }],   // January first
    bestMonth: { month, rides, distanceM, movingSec } | null,
    longestRide: { rideId, startedAt, movingSec, distanceM /* null without */ } | null,   // records().longestRide
    longestStreak: { days, from: 'YYYY-MM-DD', to: 'YYYY-MM-DD' } | null,                // inside the year (§7.14)
    demoRides } | null                                                 // null for anything but a review year
```
Pure (no DOM, no clock, no copy). Reads only saved rides (`rides.list()` shape: summary, source, startedAt, id).

### 5.9 `js/ui/floating.js` (NEW 1.5, ARCHITECTURE §10 D29, UX §7.33)
```js
FLOAT_RULES = { width: 480, height: 270, minGapMs: 250, heartbeatMs: 1000, staleSec: 3, firstFrameMs: 2000,
                replayGapMs: 2000 }
FLOAT_METRICS = ['time', 'power', 'cadence', 'heartRate', 'distance']
floatSupport({ pipEnabled, requestPip, captureStream }) → { ok, reason: null | 'pip' | 'capture' }
floatMenuRow({ support, active }) → { title: 'float.menu' | 'float.stop', sub: 'float.sub' | 'float.na' | null, disabled }
floatOrder(hero) → ['time', hero ∈ {power, cadence, heartRate, distance} ? hero : 'power', …the other three]
floatCells(stats, { units, sources, hero, stale }) →
  [{ key, big, label, num, unit, est, zone: { kind: 'p'|'h', n, text: 'Z3' } | null,
     tone: 'live'|'frozen'|'stale'|'missing', flag: 'paused' | null }]       // 5 cells, big = the first two
floatFrame(stats, env) → { cells, paused, key }                   // key: a string of everything drawn
floatGeometry(width, height) → { pad: 8, gap: 8, cells: [{ x, y, w, h, big }] }
cellMetrics(big) → { inX, inTop, inBottom, labelPx, numMax, radius };  unitPx(px), unitGap(px)
fitSize({ num, unit, maxPx, maxWidth, measure, minPx = 12 }) → px
shouldDraw({ changed, sinceMs, force }) → bool;  checkDue(trigger, sinceCheckMs) → bool
floatEnds(state) → bool;  bikeStale({ state, dataAgeSec }) → bool
FLOAT_TOKENS = { bg: '--c-bg', cell: '--c-surface-1', text1…text3, est, estSoft, warn, onZone, font, p1…p7, h1…h5 }
floatPalette(read) → frozen { [name]: value }                     // read('--c-bg') → '#0A0C10'
rootTokenReader(document.styleSheets, { zones }) → (name) => value | null   // the first :root rule defining --c-bg
                                                  // (dark); zones 'cb': zone tokens from html[data-zones="cb"] first
drawFloat(g2d, frame, palette, { width, height }) → { big: px, small: px }
```
Nothing is stored: no setting, no ride field, no kv record, no localStorage key.

### 5.10 `js/core/activity.js` — kinds and the counting policy (NEW 2.0, ARCHITECTURE §10 D32, D38)
Pure, written by the 2.0 scaffold (`tests/activity.test.mjs`); the aggregators apply it inside (2.0 H4), never the
view hooks that source-text tests pin. `js/core` code: no js/ride, js/train or js/figure import.
```js
KINDS = ['ride', 'strength', 'cardio']           // any other string is an unknown kind: kept, all-kinds rows only
COUNTING = { workoutSets: 3, strengthDaySets: 3, streakDaySec: 600 }
NON_STRENGTH_PATTERNS = ['stretch', 'cardio']    DONE_STATUSES = ['done', 'partial']
WEEKLY_RULES = ['work', 'active', 'rides']       // R2 (c) · (a) · (b)
WEEKLY_RULE = 'work'                             // the rider's answer (27 Nov 2026): rests never count
SCOPES = { weeklyMinutes: 'goal', dayStreak: 'goal', load: 'all', time: 'all', rides: 'rides', distance: 'rides',
  workoutCount: 'strength', exercisePrs: 'strength', strengthDays: 'strengthDay', workoutsFilter: 'workouts', … }
kindOf(r) → 'ride' (no kind) | its kind | 'unknown' | null (no record)
isRide(r) · isStrength(r) · isCardio(r) · isWorkout(r) (every non-ride kind) · isKnownKind(r) · isDemo(r) (source 'sim')
counted(r) → a record, not demo, finite startedAt
activeSec(r) → summary.movingSec ≥ 0 (a workout's ACTIVE time)   workSec(r) → a workout's summary.workSec; rides, cardio: movingSec
goalSec(r, { rule = WEEKLY_RULE }) → what r adds to the weekly goal: ride moving time; workout work time ('work'),
  active time ('active') or 0 ('rides'); cardio moving time (0 under 'rides'); unknown kinds, demo: 0
doneSets(r) · isCountedWorkout(r) (non-demo strength, ≥ 3 done sets, any pattern)
patternOf(exerciseId, record) → the record's own exercise, else the catalogue (js/core/exercises.js), else null
strengthSetCount(r, { patternOf }) → done sets whose pattern is not stretch or cardio (an unknown pattern counts)
countsIn(r, scopeOrNumber, { rule }) · countedFor(records, policy, { rule }) → the counted records of a scope / number
comboKey(r) → r.combo.id ?? r.id   activityCount(records) → a session counts once
dayKeyOf(ms) → local 'YYYY-MM-DD'
streakDayKeys(records, { minSec = 600, rule, now }) → days with ≥ 600 s of goal time, summed, or a counted workout
strengthDayKeys(records, { minSets = 3, now, patternOf }) → days with ≥ 3 done sets of strength exercises
```
The policy, number by number (the build plan §3.10 has the owner of every `db.rides.list()` caller): weekly minutes,
the day streak, the goal streak and the monthly challenge (4.0.2) → 'goal' (rides' moving time + workouts' work time; a
counted workout keeps the day streak); training load, time, calories, the History list, calendar and month card, the backup reminder, the install
card → 'all' (unknown kinds through `summary.movingSec`, `kcal`, `load`); ride counts, distance, speed, power, FTP,
the Records card and ride PRs, live bests, the 3-ride gates, the zone colours of Minutes per week, races, the ride
badges, the ride picture, TCX / CSV, recalculation, the grip clean-up, bike plans and Ride
home's last-ride line → 'rides'; the Workouts count, sets, reps, volume, exercise PRs, "last time", strength badges and
the monthly workouts challenge → 'strength'; strength days and Up next → 'strengthDay'; the History / Progress
"Workouts" filter → 'workouts'. Demo records never count anywhere.

### 5.11 `js/core/exercises.js` and `js/core/strength.js` — exercises and the strength model (NEW 2.0, D34)
*The catalogue part (`js/core/exercises.js`, `js/core/strength-library.js`): written by F1.*

**The model — `js/core/strength.js`** (pure, `tests/strength-model.test.mjs`; imports `exercises.js` for tempo and
equipment kind and `library.js` for `nearestBand` / `nearestWeight`, which imports it back: neither uses the other's
exports at import time). Units: seconds, kg (per dumbbell), band levels.
```js
StrengthItem   { ex, mode: 'reps'|'time', reps: 1–100|null, sec: 5–600|null, sets: 1–10, restSec: 0–600,
                 load: null | { kg: 0.5–200 (0.01 kg), pair } | { band: 'b1'…'b8'|'m1'…'m6', bandLevel? } | { bandLevel: 1–5 },
                 perSide }
StrengthBlock  { kind: 'warmup'|'main'|'cooldown', format: 'circuit'|'sets'|'intervals'|'superset', rounds: 1–20,
                 roundRestSec: 0–600, items: StrengthItem[1–12] }
StrengthWorkout { id: STRENGTH_ID_RE, name: 1–40 | null (library 'st-…' only), note ≤ 200, lang, source:
                 'library'|'custom'|'shared'|'plan', intensity: 'easy'|'steady'|'hard', blocks, exercises: own copies }
SetTarget      { reps, sec, kg, band: { level, colour|null } | null, pair }   // colour null: a level hint, no band of his
StrengthStep   { i, kind: 'prep'|'work'|'rest'|'switch', sec|null, ex, mode, target,   // ex/mode/target: work, switch
                 set, sets, round, rounds, side: null|'L'|'R', block, blockKind, item, restKind: null|'set'|'next'|'round'|'block',
                 auto, leadInSec: 0|3, prev, last }
STRENGTH_LIMITS { mainBlocks {1,4}, itemsPerBlock 12, items 40, sets {1,10}, reps {1,100}, sec {5,600}, restSec {0,600},
                 rounds {1,20}, roundRestSec {0,600}, blockRestSec 15, switchSec 5, leadInSec 3, workSteps 300,
                 totalSec 10800, nameLength 40, noteLength 200, kg {0.5,200}, bandLevel {1,5}, tempoSec 3,
                 repAutoExtraSec 5, leadInAfterSec 5 }
BLOCK_KINDS · BLOCK_FORMATS · ITEM_MODES · INTENSITIES · WORKOUT_SOURCES · STEP_KINDS · REST_KINDS · STRENGTH_ID_RE
STEP_DEFAULTS = { prepSec: 10, autoNext: true, repSets: 'tap' }          // = DEFAULT_SETTINGS.strength (pinned)
validateItem(raw) → StrengthItem | null          validateBlock(raw) → StrengthBlock | null
validateStrengthWorkout(raw, { exerciseKnown = null, tempoOf = null }) → StrengthWorkout | null
expandSteps(workout, { equipment, defaults: settings.strength, prev: lastSets(…), tempoOf }) → StrengthStep[]
restAfter(workout, { block, round, item, set, side }) → { kind, sec } | null
itemTarget(item, { equipment, workout }) → SetTarget
resolveLoads(workout, { equipment, used /* 4.18.0 */ }) → StrengthWorkout | null
isReadyMade(workout) · weightKinds(ex, workout) → kinds, in the order tried · resolveKg(item, kg, equipment, workout)   // 4.18.0
heavierWeight(ex, kg, { equipment, workout }) → kg | null      // 4.18.0: the next one he owns, at most 1.5 times as heavy
kindOfWeight(ex, kg, { equipment, workout }) → kind | null     // 4.19.0: of the exercise's kinds switched on, the first whose list holds kg (0.01 kg); heavierWeight and the rest's chips use it
estimateSec(workout, { defaults, tempoOf }) → s     estimateMinutes(sec) → whole minutes (nearest; 0 = "under 1 min")
workoutTotals(workout, { tempoOf }) → { exercises, sets, workSec, restSec, switchSec }
newStrengthId(now, taken) → 'sw-' + base-36 (+1 ms until free)
```
- **Validation** never throws and builds fresh objects (unknown keys and `__proto__` dropped): numbers rounded and
  clamped; an item without its reps (or seconds) or with an id not of the form `STRENGTH_ID_RE` is dropped (a newer
  app's exercise keeps its place unless `exerciseKnown` is passed); a mode is inferred from reps / sec; sets default 1,
  rests 0; a block without an item is dropped; the first warm-up, the first four main blocks and the first cool-down
  are kept, in that order; a workout without a main block, an id, or (not `st-…`) a name is null; then ≤ 40 items in
  all, ≤ 300 work steps and ≤ 3 h of blocks (the estimate without get-ready), the block that crosses keeping the
  rounds, then the items, then the first item's sets that fit, later blocks dropped. Validating twice changes nothing.
  Formats are not enforced (a circuit item with 3 sets plays 3 sets a round): they preset the editor only.
- **`expandSteps`** — the build plan §3.4 rule as UX §7.36 tells it: `prep` (settings' get-ready; none at 0 s, 0–60 s
  kept); per block, round, item, set and side a `work` step; then the rest after the set (`restAfter`): `set` (more
  sets: the item's rest), `next` (the next item: the item's rest), `round` (the round's last item when a round
  follows: the block's round rest), `block` (the block's last set when a block follows: 15 s), none at the end or
  after a left side or for 0 s. Each side: `work L`, `work R`, with a 5 s `switch` (side `'R'`, the set's target) for
  a timed set and, under `repSets: 'auto'`, for a rep set (4.17.0: always for a rep set of a stretch, a yoga pose or a
  Pilates move, `exercises.repsEndAlone`: its work step carries `alone: true` and `auto: true`; a rest between two exercises of these kinds carries `flow: true`). Work `sec`: a timed set's seconds; an auto rep set's reps ×
  tempo + 5 (`auto: true`); an open rep set `null`. `leadInSec` 3 on a timed or auto work step unless the step before is
  a `rest` or `prep` of ≥ 5 s. Rest and prep steps carry the place (block, round, item, set) of the set they follow
  (prep: the first set's), no exercise. `target` per `itemTarget`; `prev` = the earlier set with the same place among
  that exercise's sets on that side (all of them when none was on that side), else the last; `last` on the final work
  step. Not a valid workout → `[]`.
- **Loads** (`itemTarget`, `resolveLoads`): a library or plan workout's `{ kg }` snaps to the rider's nearest dumbbell
  (or kettlebell, by the exercise's `equip` / `equipAlt`; 2.1: an exercise that takes either tries first the kind the
  workout's other exercises use, so Kettlebell 15's goblet squat takes a kettlebell) when he lists any, the lighter on
  a tie, else stays; an own or shared workout's weight is kept; a band: his band of that id, else his nearest to
  `bandLevel` (mini-bands for an `m…` id or a mini-band exercise), else `{ level, colour: null }`; nothing known → body
  weight. 4.18.0: `used` (`strength-progress.lastLoads(records, workoutId, { before })`: per exercise `{ kg }` or
  `{ band: { level, colour } }`) takes the place of a library or plan workout's hint: kept when he owns it in any kind
  the exercise takes (`itemTarget` keeps such a weight, too, so a resolved workout resolves to itself), else snapped the same way;
  `ctx.train.lastLoads(id)` gives it. `resolveLoads` writes the result back as loads (`{ band: id, bandLevel }`) — the workout a record keeps ("the
  plan as run").
- **Estimate** = get-ready + Σ work (reps × (down + up + hold) of `tempoOf(ex)`, else the catalogue's, else 3 s; or
  seconds; per side) + Σ rests (as expanded) + 5 s per timed side switch, whatever `repSets` says; no lead-ins.
  4.17.0: a rep set that always ends alone adds its 5 s, and its side switch.
  `workoutTotals` counts each side as one set (each is logged); `estimateSec = prepSec + workSec + restSec + switchSec`.

**The numbers of a done workout — `js/train/strength-summary.js`, `js/train/strength-records.js`** (pure,
`tests/strength-summary.test.mjs`, `tests/strength-records.test.mjs`; record shape §6.1).
```js
summarizeStrength(runOrRecord, { profile = settings.profile, rpe, metOf = null, streams = null }) → StrengthSummary
  // rpe: 1–10 = that rating; null = none (a cleared rating → the 'est' load); left out = the record's own rpe
  // { elapsedSec, movingSec, pausedSec, workSec, restSec, sets, reps, volumeKg, kcal, kcalSource: 'met'|'hr'|null,
  //   avgHr, maxHr, hrCoverage, hrZoneSecs, load, loadSource: 'rpe'|'est', weightKg, profileMaxHr, distanceM: null }
SUMMARY_RULES = { restExtraSec: 60, hrMinReadings: 60, hrMinCoverage: 0.5, hrGate: [30, 240] }
INTENSITY_RPE = { easy: 3, steady: 5, hard: 7 }    INTENSITY_MET = { easy: 2.8, steady: 3.8, hard: 8.0 }
metKcal(met, weightKg, sec) → kcal | null          keytelKcal({ avgHr, weightKg, age, sex, sec, heightCm }) → kcal | null
pairOf(set, workout) → boolean                     needsRepair(record) → boolean
PR_MEASURES = ['reps', 'hold', 'kg', 'band']       prKey(ex, measure) → 'ex:<ex>:<measure>'   parsePrKey(key) → { ex, measure } | null
strengthAchievements(record, earlier) → [{ type: 'pr', key, value, prev, delta, rank: 1, reps? (kg), colour? (band) }]
lastSets(records, exerciseIds, { before = Infinity }) → { [ex]: [{ recordId, at, set, sets, round, side, mode, reps,
  sec, kg, band, pair, status, away }] }
```
- **`summarizeStrength`** reads `run` = the engine's result `{ startedAt, endedAt, pausedSec, workout, sets, hr }` or a
  saved record (`strength.workout`, `strength.sets`, `rpe`, `summary.pausedSec`, `summary.weightKg`) — the same numbers
  either way, from the record's own fields only. Sets count done when their status is in `activity.DONE_STATUSES`.
  `workSec` = Σ the done sets' `sec` (their span `t1 − t0` without one); `restSec` = Σ every set's `rest` and
  `restBefore`; `movingSec` = workSec + Σ min(rest, plan + 60) + Σ min(restBefore, `restBeforePlan` (default 0) + 60)
  + the running time no set or rest holds (get-ready, switches: the session clock to the end of the last set or rest,
  minus the sets' spans and the rests), ≤ elapsedSec — the plan is the set's `restPlan` when stored, else
  `restAfter()` of the workout (found by `set.item`, else by `ex` in its block). A set's optional `restBefore` holds
  the rest or waiting before it that no earlier set's `rest` holds — waiting in `await` to start the first set (the
  page hidden during get-ready, or "Move on by itself" off) — with `restBeforePlan` its plan (0 for a wait); without
  it that wait would count in full as running time. Skipped sets and the idle part of a rep set count nothing.
  **The clock's totals come first** (2.0 I1): when the run (`run.totals`, or the record's `strength.totals`) carries
  them as numbers, `elapsedSec`, `movingSec`, `pausedSec` and `restSec` are the clock's, and `workSec` = the done sets'
  seconds + `openWorkSec` (so a set fixed later in the set editor still changes it); the per-set formula above is the
  fallback for records without totals. `needsRepair` also accepts a summary rebuilt from the sets alone, so a record
  repaired without totals is not rewritten at every start.
  `pausedSec`: given, else wall − session clock; `elapsedSec`: wall, else clock + paused. `reps`: Σ the done rep sets';
  `volumeKg`: Σ reps × kg × 2 for a pair (`pairOf`: the set's `pair`, its target's, else its item's load), null
  without weights. `kcal`: Keytel (`power-model.kcalFromHr`, an unknown sex averaging the equations) on the average
  of the gated readings × active time when ≥ 60 readings cover ≥ half the clock and age and weight are known
  (`'hr'`), else MET × weight × active hours with the done sets' MET (`metOf`, the catalogue's, an own exercise's)
  weighted by work seconds, `INTENSITY_MET` when none is known (`'met'`); null without a weight. `load` = 100 ×
  active h × (RPE/10)² — the rating (`rpe` when given, else the record's) as `'rpe'`, else
  `INTENSITY_RPE` as `'est'`. Heart rate: average, maximum, coverage of the session clock, seconds per zone
  (`metrics.hrZones` from `profileMaxHr` — the rider's, else Tanaka — and the resting rate under `'hrr'`).
- **`needsRepair`**: a non-demo strength record of `strength.v` 1 with a sets list whose summary is missing or whose
  `sets`, `reps`, `workSec` or `movingSec` differ from `summarizeStrength(record)` (1 s tolerance) — the trace of an older
  app's "Recalculate all rides"; rebuilding with `summarizeStrength(record, { profile, streams })` makes it false.
- **PRs** (`strengthAchievements`): against non-demo strength records started earlier (not itself); done sets only,
  never `away`; `reps` — the most in one set that beats every earlier set at the same or a lighter load (kg and band
  level; none = 0); `hold` — the longest timed set (whole s); `kg` — the heaviest weight for ≥ 1 rep (0.01 kg; `reps`:
  the most at it); `band` — the highest band level of a set that met its target (`colour`). Strictly greater, a tie
  keeps the earlier, the first time sets none (an earlier value is needed). Order: PR_MEASURES, then the exercise's
  first set in the record.
- **`lastSets`**: per id, the done sets of the newest counted strength record started before `before` that has it, in
  order, as fresh copies (`at` = that workout's start); an id never done is left out.

**The catalogue and the library (F1).** Two pure data modules with no import (`tests/exercises.test.mjs`); names,
tips, spoken forms and the library's names and notes are copy keys (UX_SPEC §9.20), never stored or shared as text.
```js
// js/core/exercises.js
EQUIPMENT = ['none', 'band', 'miniband', 'dumbbell', 'kettlebell']   PROPS = ['mat', 'chair', 'wall', 'door', 'bench', 'towel']
AREAS = ['legs', 'glutes', 'chest', 'back', 'shoulders', 'arms', 'core', 'full', 'cardio', 'mobility']
PATTERNS = ['squat', 'hinge', 'lunge', 'push', 'pull', 'press', 'plank', 'carry', 'jump', 'core', 'stretch', 'cardio']
CATALOGUE      // frozen all the way down: the 2.0 block (20, the build plan's §8.4 order), then the 2.1 block
               //   (16, in the same order)
  { id, equip, equipAlt, props, area, pattern, mode: 'reps' | 'time', perSide, load: 'body' | 'band' | 'weight',
    dose: { sets, reps | null, sec | null, restSec, range: [low, high] },   // range: the usual reps (or seconds) a set
    tempo: { down, up, hold },   // seconds a rep: figure cycle, estimate, auto rep sets; a hold { 0, 0, 3 }, cardio
                                 //   { 0.5, 0.5, 0 } (≈ 1 Hz); `up` the lift, pull or press, `down` its return
    met,                         // 2011 Compendium of Physical Activities (code below); kcal from it is always "est."
    easier, harder,              // §8.4 ids or null; a later release's id shows once that exercise exists
    fig, view: 'side' | 'front', // fig = the exercise's own id: the figure helpers' pose id (js/figure/poses*.js)
    since: '2.0' | '2.1' }
exerciseById(id) → the frozen entry | null
searchExercises(query, { exercises = CATALOGUE, nameOf, locale = 'en' }) → a new array of the same entries: every
  word of the query in the name (accents, case, spaces and dashes ignored: "epaule", "pushup", "band press"), sorted
  by Intl.Collator(locale, base, numeric) then id; nameOf(x) is the displayed name (t(`ex.${id}.name`)), by default
  an own exercise's typed name, else the id; never throws (a failing nameOf falls back, a bad locale reads 'en')
validateOwnExercise(raw) → OwnExercise | null   // 2.1 (own exercises; PLAN §3.2, §4.4): clamp and drop, never throw;
  null without a `cx-…` id or a name (1–40 characters, cleaned as library.js cleans it); lang a tag, else 'en'; equip
  from EQUIPMENT, else 'none', and load follows it; props and area known values once; pattern, else the "Looks like"
  figure's, else 'core'; mode 'reps' | 'time'; dose { sets 1–10 (3), reps 1–100 (10) | sec 5–600 (30), the other null,
  restSec 0–600 (60) }; fig a catalogue figure, else the pattern's first, else 'bodyweight-squat'; tips three lines of
  ≤ 80; note ≤ 200 (line breaks kept); unknown fields dropped. 4.4 (ARCHITECTURE §10 D67), both optional: tempo { down,
  up 0–10 s, hold 0–60 s, tenths, a whole rep ≥ 0.4 s }; move, the filmed movement as core/moves.js checkMove() lets it
  pass, or null (its film was taken away); anything else is no key at all, so another device keeps the one it has
// js/core/strength-library.js
STRENGTH_LIBRARY   // frozen: StrengthWorkout { id: 'st-…', name: null, note: '', lang: 'en', source: 'library',
                   //   intensity, blocks: [one main block; Kettlebell 15 has two, intervals then sets], exercises: [] } — every
                   //   item with all eight fields; a library item's load is a band level for a band or mini-band
                   //   exercise and a kg hint ({ kg, pair }) for a weight exercise
strengthWorkoutById(id) → the frozen workout | null
```

| Id | Kit (equip · props) | Areas · pattern | Mode · usual dose (default, range, rest) | Tempo | MET · code | Easier · harder | View |
|---|---|---|---|---|---|---|---|
| bodyweight-squat | none | legs, glutes · squat | reps · 3 × 12 (12–15), 60 s | 2-1-0 | 3.8 · 02022 | — · jump-squat | side |
| reverse-lunge | none | legs, glutes · lunge | reps each side · 3 × 8 (8–10), 60 s | 2-1-0 | 3.8 · 02022 | bodyweight-squat · split-squat | side |
| glute-bridge | none · mat | glutes, legs · hinge | reps · 3 × 12 (12–15), 45 s | 1-1-1 | 3.5 · 02030 | — · single-leg-glute-bridge | side |
| wall-sit | none · wall | legs, glutes · squat | time · 3 × 30 s (30–45), 45 s | 0-0-3 | 3.5 · 02030 | — · — | side |
| push-up | none · mat | chest, arms · push | reps · 3 × 10 (6–12), 60 s | 2-1-0 | 3.8 · 02022 | knee-push-up · pike-push-up | side |
| knee-push-up | none · mat | chest, arms · push | reps · 3 × 10 (8–15), 60 s | 2-1-0 | 3.5 · 02030 | incline-push-up · push-up | side |
| bench-dip | none · chair | arms · push | reps · 3 × 10 (8–12), 60 s | 2-1-0 | 3.8 · 02022 | — · — | side |
| plank | none · mat | core · plank | time · 3 × 30 s (20–45), 30 s | 0-0-3 | 3.5 · 02030 | dead-bug · mountain-climber | side |
| side-plank | none · mat | core · plank | time each side · 2 × 20 s (20–30), 30 s | 0-0-3 | 3.5 · 02030 | plank · — | front |
| dead-bug | none · mat | core · core | reps each side · 3 × 8, 45 s | 2-2-0 | 2.8 · 02024 | — · plank | side |
| bird-dog | none · mat | core, back · core | reps each side · 3 × 8, 45 s | 1-1-2 | 3.5 · 02030 | — · plank | side |
| crunch | none · mat | core · core | reps · 3 × 15 (12–20), 45 s | 2-1-0 | 2.8 · 02024 | — · bicycle-crunch | side |
| mountain-climber | none · mat | core, cardio · cardio | time · 3 × 30 s (20–40), 20 s | 0.5-0.5-0 | 8.0 · 02020 | plank · burpee | side |
| jumping-jack | none | full, cardio · cardio | time · 3 × 30 s (30–45), 15 s | 0.5-0.5-0 | 8.0 · 02020 | — · burpee | front |
| high-knees | none | cardio · cardio | time · 4 × 20 s (20–30), 30 s | 0.5-0.5-0 | 8.0 · 12025 | — · burpee | side |
| band-pull-apart | band | back, shoulders · pull | reps · 3 × 15 (15–20), 45 s | 2-1-0 | 3.5 · 02054 | — · — | front |
| banded-row | band · door | back · pull | reps · 3 × 12 (12–15), 60 s | 2-1-0 | 3.5 · 02054 | — · one-arm-dumbbell-row | side |
| band-chest-press | band · door | chest · push | reps · 3 × 12 (10–15), 60 s | 2-1-0 | 3.5 · 02054 | — · dumbbell-floor-press | side |
| band-overhead-press | band | shoulders · press | reps · 3 × 10 (10–12), 60 s | 2-1-0 | 3.5 · 02054 | — · standing-dumbbell-press | side |
| band-bicep-curl | band | arms · pull | reps · 3 × 12 (12–15), 45 s | 2-1-0 | 3.5 · 02054 | — · bicep-curl | side |
| calf-raise | none | legs, ankles · squat | reps · 3 × 15 (15–20), 30 s | 2-1-1 | 3.5 · 02030 | — · — | side |
| burpee | none | full, cardio · cardio | reps · 3 × 8 (6–10), 60 s | 1-2-0 | 8.0 · 02020 | mountain-climber · — | side |
| cat-cow-stretch | none · mat | mobility, back · stretch | reps · 1 × 8 (8–10), 15 s | 3-3-0 | 2.3 · 02101 | — · — | side |
| worlds-greatest-stretch | none · mat | mobility, legs, back, hips · stretch | reps each side · 1 × 4 (4–5), 15 s | 2-2-2 | 2.3 · 02101 | kneeling-hip-flexor-stretch · — | side |
| kneeling-hip-flexor-stretch | none · mat | mobility, legs, hips · stretch | time each side · 2 × 30 s (30–45), 15 s | 0-0-3 | 2.3 · 02101 | — · worlds-greatest-stretch | side |
| hamstring-stretch | none · mat | mobility, legs · stretch | time each side · 2 × 30 s (30–45), 15 s | 0-0-3 | 2.3 · 02101 | — · — | side |
| banded-squat | band | legs, glutes · squat | reps · 3 × 12 (12–15), 60 s | 2-1-0 | 3.5 · 02054 | bodyweight-squat · goblet-squat | side |
| banded-glute-bridge | miniband · mat | glutes, legs · hinge | reps · 3 × 15, 45 s | 1-1-2 | 3.5 · 02054 | glute-bridge · — | side |
| banded-lateral-walk | miniband | glutes, legs · squat | reps each side · 2 × 10 (10–12), 45 s | 1-1-0 | 3.5 · 02054 | — · — | front |
| goblet-squat | dumbbell or kettlebell | legs, glutes · squat | reps · 3 × 10 (8–12), 60 s | 2-1-0 | 5.0 · 02052 | banded-squat · — | side |
| dumbbell-romanian-deadlift | dumbbell | legs, glutes · hinge | reps · 3 × 10 (8–12), 90 s | 2-1-0 | 3.5 · 02054 | glute-bridge · kettlebell-swing | side |
| one-arm-dumbbell-row | dumbbell · chair | back · pull | reps each side · 3 × 10 (8–12), 60 s | 2-1-0 | 3.5 · 02054 | banded-row · — | side |
| dumbbell-floor-press | dumbbell · mat | chest, arms · push | reps · 3 × 10 (8–12), 60 s | 2-1-0 | 3.5 · 02054 | band-chest-press · — | side |
| standing-dumbbell-press | dumbbell | shoulders · press | reps · 3 × 8 (8–10), 60 s | 2-1-0 | 3.5 · 02054 | band-overhead-press · — | side |
| bicep-curl | dumbbell | arms · pull | reps · 3 × 10 (10–12), 45 s | 2-1-0 | 3.5 · 02054 | band-bicep-curl · — | side |
| kettlebell-swing | kettlebell | glutes, legs, cardio · hinge | reps · 5 × 10 (10–15), 45 s | 1-1-0 | 8.0 · 02040 | dumbbell-romanian-deadlift · — | side |
| superman | none · mat | back, glutes · core | reps · 3 × 10, 45 s | 1-1-2 | 3.5 · 02030 | bird-dog · — | side |
| prone-y-raise | none · mat | back, shoulders · pull | reps · 3 × 10, 45 s | 2-1-1 | 3.5 · 02030 | — · banded-face-pull | side |
| lateral-lunge | none | legs, glutes · lunge | reps each side · 3 × 8, 45 s | 2-1-0 | 3.8 · 02022 | bodyweight-squat · — | front |
| single-leg-glute-bridge | none · mat | glutes, legs · hinge | reps each side · 3 × 8 (8–10), 45 s | 1-1-1 | 3.5 · 02030 | glute-bridge · — | side |
| jump-squat | none | legs, glutes, cardio · jump | reps · 3 × 8 (8–10), 60 s | 2-1-0 | 8.0 · 02020 | bodyweight-squat · — | side |
| incline-push-up | none · bench | chest, arms · push | reps · 3 × 10 (8–15), 60 s | 2-1-0 | 3.5 · 02030 | — · knee-push-up | side |
| pike-push-up | none · mat | shoulders, arms · press | reps · 3 × 8 (6–10), 60 s | 2-1-0 | 3.8 · 02022 | push-up · — | side |
| bicycle-crunch | none · mat | core · core | reps each side · 3 × 12 (10–15), 45 s | 1-1-1 | 2.8 · 02024 | crunch · — | side |
| russian-twist | none · mat | core · core | reps each side · 3 × 12 (10–15), 45 s | 1-1-1 | 2.8 · 02024 | — · — | side |
| lying-leg-raise | none · mat | core · core | reps · 3 × 10 (8–12), 45 s | 2-1-0 | 2.8 · 02024 | dead-bug · — | side |
| banded-face-pull | band · door | shoulders, back · pull | reps · 3 × 12 (12–15), 45 s | 2-1-1 | 3.5 · 02054 | prone-y-raise · — | side |
| band-triceps-extension | band · door | arms · push | reps · 3 × 12 (12–15), 45 s | 2-1-0 | 3.5 · 02054 | bench-dip · dumbbell-overhead-tricep-extension | side |
| donkey-kick | none · mat | glutes · hinge | reps each side · 3 × 12, 30 s | 1-1-1 | 3.5 · 02030 | glute-bridge · — | side |
| banded-lat-pulldown | band · door | back · pull | reps · 3 × 12 (12–15), 60 s | 2-1-0 | 3.5 · 02054 | — · — | front |
| banded-pallof-press | band · door | core · core | reps each side · 3 × 10, 45 s | 1-1-2 | 3.5 · 02054 | plank · — | front |
| split-squat | dumbbell | legs, glutes · lunge | reps each side · 3 × 8 (8–10), 60 s | 2-1-0 | 3.5 · 02054 | reverse-lunge · — | side |
| single-leg-romanian-deadlift | dumbbell or kettlebell | legs, glutes · hinge | reps each side · 3 × 8 (6–8), 60 s | 2-1-0 | 3.5 · 02054 | dumbbell-romanian-deadlift · — | side |
| lateral-raise | dumbbell | shoulders · press | reps · 3 × 12 (10–15), 45 s | 2-1-0 | 3.5 · 02054 | — · — | front |
| dumbbell-overhead-tricep-extension | dumbbell | arms · push | reps · 3 × 10 (10–12), 45 s | 2-1-0 | 3.5 · 02054 | band-triceps-extension · — | side |
| farmer-carry | dumbbell or kettlebell | full, core · carry | time · 3 × 30 s (30–45), 60 s | 0.5-0.5-0 | 3.5 · 02054 | — · — | side |
| kettlebell-deadlift | kettlebell | legs, glutes · hinge | reps · 3 × 10 (10–12), 60 s | 2-1-0 | 3.5 · 02054 | — · kettlebell-swing | side |
| dumbbell-thruster | dumbbell | full, legs, shoulders · squat | reps · 3 × 8 (8–10), 60 s | 2-1-0 | 5.0 · 02052 | goblet-squat · — | side |
| standing-quad-stretch | none | mobility, legs, knees · stretch | time each side · 2 × 30 s (30–45), 15 s | 0-0-3 | 2.3 · 02101 | — · — | side |
| seated-hamstring-stretch | none · mat | mobility, legs, knees · stretch | time each side · 2 × 30 s (30–45), 15 s | 0-0-3 | 2.3 · 02101 | hamstring-stretch · — | side |
| it-band-stretch | none | mobility, legs, knees, hips · stretch | time each side · 2 × 30 s (30–45), 15 s | 0-0-3 | 2.3 · 02101 | — · — | front |
| side-lunge-stretch | none | mobility, legs, hips · stretch | time each side · 2 × 30 s (30–45), 15 s | 0-0-3 | 2.3 · 02101 | — · — | front |
| figure-four-stretch | none · mat | mobility, glutes, hips · stretch | time each side · 2 × 30 s (30–45), 15 s | 0-0-3 | 2.3 · 02101 | — · — | side |
| wall-calf-stretch | none · wall | mobility, legs, ankles · stretch | time each side · 2 × 30 s (30–45), 15 s | 0-0-3 | 2.3 · 02101 | — · — | side |
| bent-knee-calf-stretch | none · wall | mobility, legs, ankles · stretch | time each side · 2 × 30 s (30–45), 15 s | 0-0-3 | 2.3 · 02101 | — · — | side |
| knee-to-wall-stretch | none · mat, wall | mobility, ankles, knees · stretch | time each side · 2 × 30 s (30–45), 15 s | 0-0-3 | 2.3 · 02101 | — · — | side |
| kneeling-shin-stretch | none · mat | mobility, ankles, legs · stretch | time · 2 × 30 s (30–45), 15 s | 0-0-3 | 2.3 · 02101 | — · — | side |
| knees-to-chest | none · mat | mobility, back, glutes · stretch | time · 2 × 30 s (30–45), 15 s | 0-0-3 | 2.3 · 02101 | — · — | side |
| lying-spinal-twist | none · mat | mobility, back, hips · stretch | time each side · 2 × 30 s (30–45), 15 s | 0-0-3 | 2.3 · 02101 | — · — | side |
| upper-back-stretch | none | mobility, back, shoulders · stretch | time · 2 × 30 s (30–45), 15 s | 0-0-3 | 2.3 · 02101 | — · — | side |
| neck-side-stretch | none | mobility, neck · stretch | time each side · 2 × 30 s (30–45), 15 s | 0-0-3 | 2.3 · 02101 | — · — | front |
| wall-chest-stretch | none · wall | mobility, chest, shoulders · stretch | time each side · 2 × 30 s (30–45), 15 s | 0-0-3 | 2.3 · 02101 | — · — | side |
| downward-dog | none · mat | mobility, legs, ankles, shoulders · stretch | time · 2 × 30 s (30–60), 15 s | 0-0-3 | 2.5 · 02150 | — · — | side |
| childs-pose | none · mat | mobility, back, hips · stretch | time · 2 × 30 s (30–60), 15 s | 0-0-3 | 2.5 · 02150 | — · — | side |
| cobra | none · mat | mobility, back, chest · stretch | time · 2 × 30 s (30–60), 15 s | 0-0-3 | 2.5 · 02150 | — · — | side |
| chair-pose | none | mobility, legs, glutes · stretch | time · 2 × 30 s (30–60), 15 s | 0-0-3 | 2.5 · 02150 | — · — | side |
| warrior-two | none | mobility, legs, hips · stretch | time each side · 2 × 30 s (30–60), 15 s | 0-0-3 | 2.5 · 02150 | — · — | front |
| triangle-pose | none | mobility, legs, hips · stretch | time each side · 2 × 30 s (30–60), 15 s | 0-0-3 | 2.5 · 02150 | — · — | front |
| tree-pose | none | mobility, legs, ankles · stretch | time each side · 2 × 30 s (30–60), 15 s | 0-0-3 | 2.5 · 02150 | — · — | front |
| seated-forward-fold | none · mat | mobility, legs, back · stretch | time · 2 × 30 s (30–60), 15 s | 0-0-3 | 2.5 · 02150 | — · — | side |
| the-hundred | none · mat | core · core | time · 1 × 60 s (30–100), 30 s | 0.5-0.5-0 | 3.0 · 02105 | — · — | side |
| roll-up | none · mat | core, back · core | reps · 2 × 6 (5–8), 30 s | 3-3-0 | 3.0 · 02105 | — · — | side |
| single-leg-stretch | none · mat | core · core | reps each side · 2 × 8 (8–10), 30 s | 1-1-1 | 3.0 · 02105 | — · — | side |
| double-leg-stretch | none · mat | core · core | reps · 2 × 8 (6–10), 30 s | 2-1-1 | 3.0 · 02105 | — · — | side |
| teaser | none · mat | core · core | time · 3 × 20 s (10–30), 30 s | 0-0-3 | 3.0 · 02105 | — · — | side |
| swimming | none · mat | back, glutes, core · core | time · 2 × 30 s (20–40), 30 s | 0.5-0.5-0 | 3.0 · 02105 | — · — | side |
| side-lying-leg-lift | none · mat | glutes, hips · hinge | reps each side · 2 × 12 (10–15), 30 s | 1.5-1.5-0 | 3.0 · 02105 | — · — | front |
| spine-stretch-forward | none · mat | mobility, back, legs · stretch | time · 2 × 30 s (30–45), 15 s | 0-0-3 | 3.0 · 02105 | — · — | side |
| body-bounce | none | mobility, ankles, full · stretch | time · 1 × 30 s (30–60), 15 s | 0.5-0.5-0 | 2.8 · 02024 | — · — | side |
| body-wave | none | mobility, back, hips · stretch | time · 1 × 30 s (30–60), 15 s | 2-2-0 | 2.8 · 02024 | — · — | side |
| arm-swing | none | mobility, shoulders · stretch | time · 1 × 30 s (30–60), 15 s | 1-1-0 | 2.3 · 02101 | — · — | side |
| loose-arm-twist | none | mobility, back, shoulders · stretch | time · 1 × 30 s (30–60), 15 s | 1-1-0 | 2.3 · 02101 | — · — | front |
| trunk-twist | none | mobility, back, core · stretch | time · 1 × 30 s (30–60), 15 s | 1-1-0 | 2.3 · 02101 | — · — | front |
| golf-swing | none | mobility, back, shoulders · stretch | time · 1 × 30 s (30–60), 15 s | 1-1-0 | 2.8 · 02024 | — · — | front |
| march-and-clap | none | mobility, hips, full · stretch | time · 1 × 30 s (30–60), 15 s | 0.5-0.5-0 | 3.5 · 02030 | — · high-knees | front |
| squat-arm-circle | none | mobility, hips, legs · stretch | time · 1 × 30 s (30–60), 15 s | 2-2-0 | 3.5 · 02030 | — · — | front |
| side-lunge-sweep | none | mobility, hips, legs · stretch | time · 1 × 30 s (30–60), 15 s | 1.5-1.5-0 | 3.5 · 02030 | — · lateral-lunge | front |
| horse-stance | none | mobility, hips, legs · stretch | time · 1 × 30 s (30–60), 15 s | 0-0-3 | 3.5 · 02030 | — · — | front |
| deep-squat-reach | none | mobility, hips, back, ankles · stretch | time · 1 × 30 s (30–60), 15 s | 2-2-0 | 2.3 · 02101 | — · — | side |
| neck-roll | none | mobility, neck · stretch | time · 1 × 30 s (30–60), 15 s | 2.5-2.5-0 | 2.3 · 02101 | — · — | front |
| knee-opener | none · mat | mobility, hips · stretch | time · 1 × 30 s (30–60), 15 s | 1.5-1.5-0 | 2.3 · 02101 | — · — | front |
| childs-pose-to-cobra | none · mat | mobility, back, hips · stretch | reps · 1 × 6 (5–8), 15 s | 3-3-0 | 2.5 · 02150 | — · down-dog-to-up-dog | side |
| down-dog-to-up-dog | none · mat | mobility, back, legs, shoulders · stretch | reps · 1 × 6 (5–8), 15 s | 3-3-0 | 2.5 · 02150 | childs-pose-to-cobra · — | side |
| close-knee-push-up | none · mat | arms, chest · push | reps · 3 × 8 (6–12), 60 s | 2-1-0 | 3.5 · 02030 | knee-push-up · kneeling-triceps-press | side |
| kneeling-triceps-press | none · mat | arms · push | reps · 3 × 8 (6–12), 60 s | 2-1-0 | 3.5 · 02030 | close-knee-push-up · — | side |
| knee-pike-push-up | none · mat | shoulders, arms · press | reps · 3 × 8 (6–12), 60 s | 2-1-0 | 3.5 · 02030 | — · pike-push-up | side |
| knee-dive-push-up | none · mat | chest, shoulders, arms · push | reps · 3 × 6 (5–10), 60 s | 2-2-0 | 3.5 · 02030 | knee-push-up · — | side |
| crab-hip-lift | none · mat | glutes, shoulders, core · hinge | reps · 3 × 10 (8–15), 45 s | 1-1-1 | 3.5 · 02030 | glute-bridge · — | side |
| kneeling-sit-back | none · mat | legs, glutes · squat | reps · 3 × 10 (8–15), 45 s | 2-1-0 | 3.5 · 02030 | — · bodyweight-squat | side |
| seated-knee-tuck | none · mat | core · core | reps · 3 × 10 (8–15), 45 s | 2-1-0 | 2.8 · 02024 | — · lying-leg-raise | side |
| plank-hip-dip | none · mat | core, shoulders · plank | reps · 3 × 10 (8–15), 45 s | 2-1-0 | 3.5 · 02030 | plank · — | side |
| lying-toe-taps | none · mat | core · core | reps each side · 3 × 8 (8–12), 45 s | 2-1-0 | 2.8 · 02024 | — · dead-bug | side |

Compendium 2011 codes: 02020 calisthenics, vigorous (8.0) · 02022 calisthenics, moderate (3.8) · 02024 calisthenics,
light (2.8) · 02030 calisthenics, light or moderate, general, going up and down from the floor (3.5) · 02054 resistance
training, multiple exercises, 8–15 repetitions (3.5) · 12025 jogging, in place (8.0) · 02040 circuit training,
including kettlebells, vigorous (8.0) · 02052 resistance training, squats (5.0) · 02101 stretching, mild (2.3). The
cardio pattern (mountain climber, jumping jack, high knees, burpee) and the stretch pattern (cat-cow, world's greatest
stretch, kneeling hip flexor stretch, hamstring stretch) never make a strength day (CONTRACT_CHANGES §5.10).

The library of 2.0 and 2.1 (the build plan §3.5; R3: the fourth is Band upper body). Each minute figure is the estimate of the
build plan §3.4 (`estimateSec`) with the default settings — get-ready 0:10, rep sets on Wait for Done — rounded to whole
minutes; `tests/exercises.test.mjs` computes it and compares it with `estimateSec` and with this table.

| Id | Name | Block | Items (rest after each) | Estimate |
|---|---|---|---|---|
| `st-7min` | 7-minute circuit · hard | circuit, 1 round | jumping-jack, wall-sit, push-up, crunch, reverse-lunge (alternating), bodyweight-squat, bench-dip, plank, high-knees, glute-bridge, knee-push-up 0:30 each; side-plank 0:15 each side; 0:10 between | 485 s → 8 min |
| `st-full-body` | Full body circuit · steady | circuit, 3 rounds, 1:00 between rounds | bodyweight-squat 12 · push-up 10 · reverse-lunge 8 each side · glute-bridge 12 · plank 0:30 · mountain-climber 0:30; 0:15 between | 985 s → 16 min |
| `st-core-10` | Core 10 · steady | circuit, 2 rounds, 1:00 between rounds | dead-bug 0:40 · plank 0:40 · bird-dog 0:40 (both alternating) · side-plank 0:20 each side · mountain-climber 0:30; 0:15 between | 580 s → 10 min |
| `st-band-upper` | Band upper body · steady | sets, 1 round | band-pull-apart 3 × 15 (band level 2, 0:45) · banded-row 3 × 12 (3, 1:00) · band-chest-press 3 × 12 (3, 1:00) · band-overhead-press 3 × 10 (2, 1:00) · band-bicep-curl 2 × 12 (2, 0:45) · plank 2 × 0:30 (0:30) | 1,378 s → 23 min |
| `st-legs` | Legs and glutes · steady | sets, 1 round | bodyweight-squat 3 × 15 (0:45) · reverse-lunge 3 × 8 each side (0:45) · glute-bridge 3 × 15 (0:45) · wall-sit 2 × 0:40 (0:30) · calf-raise 2 × 20 (0:30) | 1,159 s → 19 min |
| `st-band-lower` | Band lower body · steady | sets, 1 round | banded-squat 3 × 12 (band level 4, 1:00) · banded-glute-bridge 3 × 15 (band level 3, 0:45) · banded-lateral-walk 3 × 10 each side (band level 2, 0:45) · reverse-lunge 3 × 8 each side (1:00) · calf-raise 2 × 15 (0:30) | 1,342 s → 22 min |
| `st-dumbbell` | Dumbbell full body · hard | sets, 1 round | goblet-squat 3 × 10 (12 kg, 1:15) · one-arm-dumbbell-row 3 × 10 each side (10 kg, 1:15) · dumbbell-floor-press 3 × 10 (2 × 8 kg, 1:15) · dumbbell-romanian-deadlift 3 × 10 (2 × 10 kg, 1:15) · standing-dumbbell-press 3 × 8 (2 × 6 kg, 1:15) · bicep-curl 2 × 12 (2 × 6 kg, 1:15) | 1,804 s → 30 min |
| `st-kettlebell` | Kettlebell 15 · hard | intervals, 10 rounds, 0:40 between rounds; then sets, 1 round | kettlebell-swing 0:20 (12 kg); then goblet-squat 3 × 10 (12 kg, 1:15) | 825 s → 14 min |
| `st-warmup` | Warm-up before riding · easy | circuit, 1 round | jumping-jack 0:30 · cat-cow-stretch 0:45 · worlds-greatest-stretch 4 each side · glute-bridge 10 · bodyweight-squat 10; 0:10 between | 233 s → 4 min |
| `st-stretch` | Stretch after riding · easy | circuit, 1 round | cat-cow-stretch 1:00 · kneeling-hip-flexor-stretch 0:40 each side · hamstring-stretch 0:40 each side · worlds-greatest-stretch 5 each side · glute-bridge 10; 0:10 between | 370 s → 6 min |
| `st-stretch-ride` | Full stretch after a ride · easy | circuit, 1 round | standing-quad-stretch, kneeling-hip-flexor-stretch, seated-hamstring-stretch, wall-calf-stretch, bent-knee-calf-stretch, it-band-stretch, figure-four-stretch 0:30 each side · knees-to-chest 0:45 · lying-spinal-twist, wall-chest-stretch 0:30 each side · neck-side-stretch 0:20 each side; 0:10 between | 785 s → 13 min |
| `st-yoga-flow` | Yoga flow · easy | circuit, 1 round | cat-cow-stretch 10 · childs-pose 1:00 · downward-dog 1:00 · cobra 0:45 · chair-pose 0:45 · warrior-two, triangle-pose, tree-pose 1:00 each side · seated-forward-fold 1:30 · childs-pose 1:30; 0:05 between | 880 s → 15 min |
| `st-pilates-core` | Pilates core · steady | circuit, 2 rounds | the-hundred 0:50 · roll-up 6 · single-leg-stretch 8 each side · double-leg-stretch 8 · swimming 0:30 · side-lying-leg-lift 10 each side · teaser 0:20 · spine-stretch-forward 0:30; 0:15 between, 1:00 between rounds | 892 s → 15 min |
| `st-morning-mobility` | Morning mobility · easy | circuit, 1 round | body-bounce, neck-roll, arm-swing, loose-arm-twist, golf-swing, body-wave, squat-arm-circle, side-lunge-sweep, march-and-clap 0:30 each; 0:05 between | 320 s → 5 min |

Copy keys (block F1 of `js/i18n/en.js`, UX_SPEC §9.20): `ex.<id>.name`, `ex.<id>.cue.1` … `.cue.3` (one sentence ≤ 70
characters with a full stop), `ex.<id>.voice` (the spoken plural, "push-ups"); `sw.<id>.name` (≤ 40) and `.note`
(≤ 200, never a minute figure); `equip.<kind>` (chips, tags: "Body weight") and `equip.short.<kind>` (inside a line:
"body weight") for every EQUIPMENT and PROPS kind; `band.color.<colour>` for yellow, red, green, blue, black, purple,
orange, grey, pink; `band.level.1` … `.5` (Extra light · Light · Medium · Heavy · Extra heavy); `exc.area.<area>` for
every AREAS entry (`mobility` reads "Stretch").

### 5.12 `js/core/library.js` — your library (NEW 2.0, D33)
Pure (`tests/library.test.mjs`); imports `exercises.js` (`EQUIPMENT`, `PROPS`) and `strength.js`
(`validateStrengthWorkout`). The kv record is written by `ctx.library` (js/app.js, H5), backed up and restored by js/data
(H4).
```js
LIBRARY_VERSION = 1     LIBRARY_KV = 'library'
LIBRARY_LIMITS = { exercises: 50, workouts: 50, combos: 20, challenges: 40, plans: 20, bands: 8, minibands: 6, dumbbells: 12,
  kettlebells: 8, bytes: 524288, labelLength: 24, bandLevel: { min: 1, max: 5 }, dumbbellKg: { min: 0.5, max: 50 },
  kettlebellKg: { min: 2, max: 48 } }
BAND_COLOURS = ['yellow', 'red', 'green', 'blue', 'black', 'purple', 'orange', 'grey', 'pink']   // band.color.<c>
BAND_LEVELS = [1, 2, 3, 4, 5]                                                                    // band.level.<n>
Library   { v, exercises, workouts, combos, challenges, plans (2.4.1, §1.8), equipment, updatedAt, readOnly? }
Equipment { kinds: EQUIPMENT[], props: PROPS[], bands: Band[], minibands: Band[], dumbbells: kg[], pairs, kettlebells: kg[] }
Band      { id: 'b1'…'b8' | 'm1'…'m6', level: 1–5, colour: BAND_COLOURS | null, label: ≤ 24 }
emptyLibrary(now = null) → Library        emptyEquipment() → Equipment
validateLibrary(raw) → Library            validateEquipment(raw) → Equipment
mergeLibrary(phone, incoming) → Library   libraryBytes(lib) → UTF-8 bytes of the JSON (Infinity when not JSON)
nearestBand(equipment, level, { mini = false }) → Band (a copy) | null
nearestWeight(equipment, kg, { kind = 'dumbbell' | 'kettlebell' }) → kg | null
```
- **`validateLibrary`** never throws (absent or garbage → `emptyLibrary()`); a fresh object with the seven keys; each
  list keeps the first item of each id (a challenge entry's id is `def.id`) up to its cap: workouts through
  `validateStrengthWorkout` (§5.11); own exercises (`cx-…` with a name, cleaned to ≤ 40), combos and challenges as
  plain JSON data (unsafe keys dropped, non-JSON values null), validated in detail by the release that uses them, so
  an older app keeps a newer app's items (a release that changes the strength workout model must raise
  `LIBRARY_VERSION`, since workouts are validated with this release's model); `updatedAt` a positive number or null.
  A finite `v` above 1: the same read,
  `v` kept, `readOnly: true` — the stored record must stay untouched: `ctx.library.update()` refuses to write, and a
  backup copies the kv record itself, not this view. Validating twice changes nothing.
- **`validateEquipment`**: kinds and props once each in `EQUIPMENT` / `PROPS` order ('none' dropped beside a real
  kind); bands and mini-bands in the rider's order, dropped without a valid id, with an id seen before or without a
  level (rounded, clamped 1–5), colour of `BAND_COLOURS` else null, label cleaned to ≤ 24; dumbbells 0.5–50 kg and
  kettlebells 2–48 kg clamped, to 0.01 kg (pounds survive), once each, lightest first, capped; `pairs` default true.
- **`mergeLibrary`** (Restore › Merge): both sides validated; a `readOnly` side → the phone's library as it is;
  otherwise each list = the phone's items, then the file's new ids, capped (the phone's are never pushed out);
  equipment: kinds, props, dumbbells and kettlebells joined (then validated; a full weight list keeps the phone's
  weights, the file's fill the room left), bands and mini-bands by id with the phone's first, `pairs` the phone's
  unless it lists no dumbbells; `updatedAt` the later. Replace (not here) takes the
  file's library only when the file carries one.
- **`nearestBand` / `nearestWeight`**: the same level or weight, else the closest, the lighter on a tie, the first
  listed among equal bands; null when the rider lists none (the exercise then runs as body weight with a note) or the
  level / kg is not a number.

### 5.13 `js/train/strength-run.js`, `strength-cues.js`, `run-cursor.js` — the strength engine (NEW 2.0, D35)
Pure (no DOM, timers, storage or copy; clocks injected), tested by `tests/strength-run.test.mjs`,
`tests/strength-cues.test.mjs` and `tests/run-cursor.test.mjs` on the rig `tests/strength-rig.mjs`. The behaviour is
UX_SPEC §7.37, the voice §9.24.
```js
// ---- js/train/strength-run.js -------------------------------------------------------------------------------------
STRENGTH_RULES = { lateSec: 2.5, switchSec: 5, leadInSec: 3, restExtraSec: 60, repIdleSec: 300, repIdleCountSec: 120,
  repAutoExtraSec: 5, awayToastSec: 10, stillThereSec: 600, autoFinishPausedSec: 3600, hrGate: [30, 240],
  undoSec: 6, restartAfterSec: 3, countdownMinSec: 5, restMaxSec: 600, repSecDefault: 3, hrFreshSec: 5, repsMax: 200 }
STRENGTH_SNAPSHOT_KIND = 'momentum-strength'   STRENGTH_SNAPSHOT_VERSION = 1
STRENGTH_EVENTS = ['state', 'step', 'set', 'away', 'complete', 'long-pause', 'idle']
STRENGTH_PHASES = ['prep', 'work', 'rest', 'switch', 'await', 'complete']
normalizeSteps(raw) → Step[]                     // the engine's own copy of expandSteps()'s queue (below)
new StrengthRecorder({ now = Date.now, expand = strength.expandSteps,
  tempoOf = (ex, workout) => exerciseById(ex)?.tempo, summarize = summarizeStrength })
  .state · .hidden · .startedAt · .workout · .steps · .sets · .options          // copies, read only
  load(workout, { equipment, defaults, prev, profile }) → bool   // not while one runs; defaults = settings.strength
                                                   // (prepSec, autoNext, repSets); profile = settings.profile (NEW:
                                                   // heart-rate zones, the summary's calories)
  setOptions({ autoNext, repSets, prepSec }) → bool              // NEW: the Workout options sheet during a workout
  start() · pause(reason = 'manual') · resume() → bool
  completeSet({ reps, sec, kg, band }) → bool    // Done / Done early / "tap to end now"; in a lead-in: start now;
                                                 // waiting at 0:00: move on; waiting for Start: go()
  go() → bool                                    // the waiting screen's Start (a 3-2-1 first for timed sets)
  skip() → bool · undoSkip() → bool              // Undo within 6 s (wall clock); any other tap ends it
  skipExercise() → number                        // sets skipped (a per-side set counts once); Undo as skip()
  back() → bool · addRest(sec) → bool · fixLast({ reps, sec, kg, band, done }) → Set | null
  setHidden(hidden, now) · ingestHr(bpm, at) · tick(now) → seconds processed
  stats() → StrengthStats                        // frozen step views inside: read, never change
  finish({ autoFinished, kind, profile, metOf }) → { record, streams, snapshot, run } | null   // null: no done set
  discard() → snapshot | null · snapshot() → object | null · loadSnapshot(snap, { now }) → bool
  static restore(snap, { now, ...the constructor's options }) → StrengthRecorder | null
```
- **The queue** (`normalizeSteps`, kept in the snapshot): `expandSteps()`'s steps (PLAN §3.4; F2) with invalid steps
  and 0:00 rests dropped; a `prep` step always first (its length is the run's `prepSec`, 0 = passed over); a `switch`
  (5 s) between the `L` and `R` work steps of every per-side set — between rep sides it carries `repPair: true` and plays
  only while `repSets` is `'auto'` (4.17.0: not when the two sides are `alone`, then it always plays); each work step numbered `item` (its item in the block) and `exNo` (1-based across
  blocks, "Exercise 3 of 8"), the first work step of rounds after the first marked `roundStart`. The engine decides the
  lead-ins itself (a timed or auto-ending set gets 3 s unless a countdown of 5 s or more ran out just before it; Start,
  Resume, Undo and Back always give one), so `leadInSec` from the expansion is not used, and a rep set's `sec` is used as
  its auto length only when it was expanded under `'auto'` (else reps × tempo + 5 s, 3 s a rep without a tempo).
- **Events** (all stamped `at` on the engine's second grid; `hidden` = the engine's flag when it fired):
  `'state' { state, prev, reason, at, hidden }` (reason `'start'` ·
  `'manual'` · `'idle'` · `'restore'` (`restored: true`) · `'finish'` · `'auto-finish'` · `'discard'` · `'load'`; a
  resume adds `from`, the pause's reason) · `'step' { index, phase, step, next, leadIn, started, cont, by, wait, cause,
  state, hidden, seq, at }` — a step or phase begins; `started` the set's own time begins now (`cont`: it goes on after a
  pause's or an Undo's 3-2-1); `by` `'auto'` · `'user'` · `'return'`; `wait` `'start'` · `'done'`; `cause` `'away'` ·
  `'autoNext'` · `'restore'` · `'set' { set, at, fixed?, removed? }` · `'away' { gapSec, hidden, restsDone, setsEnded,
  waiting, at }` — once per hidden spell (at its end; `hidden` there says the spell was a hidden one, not a stall) and
  once per visible stall · `'complete' { at, clockSec, activeSec, workSec, hidden }` · `'long-pause' { sec, at }` at
  600 and 3600 s of a pause (app.js saves at 3600 with
  `finish({ autoFinished: true })`) · `'idle' { at, phase }` with the idle pause.
- **StrengthStats** — PLAN §3.12's fields: `state, phase, reason` (the pause's), `index, count, workIndex, workCount,
  doneSets, step, remainingSec, elapsedSec` (wall seconds since the start, to the end once complete), `clockSec` (the
  workout clock, pauses excluded), `workSec` (done and partial sets + the set running), `restSec` (rest taken, waiting
  included), `pausedSec, plannedWorkSec, doneWorkSec` (the header ring: planned work behind the position + the current
  set's part), `next` (the next work step), `hr { bpm, zone } | null, hidden, away { gapSec, waiting, setsEnded,
  restsDone, at } | null` (the waiting screen's, until the next tap), `undo { until } | null, at` — and these additions:
  `activeSec` (clock − rest beyond plan + 60 s − the idle cut), `phaseSec` (the current countdown's or timed set's
  whole, with ±15 s: the ring), `phaseElapsedSec, leadInSec, wait, waitCause, last` (the set logged last: the "what you
  did" row), `exerciseLeft` ("Skip this exercise (n sets left)"), `exNo, exCount, leftSec` ("about 11 min left"),
  `canBack, seq` (counts phase entries: cue memory), `tickAt` (the cursor: a cue's freshness), `startedAt, pausedAt,
  autoNext, repSets`. A step view: `{ i, kind, ex, mode, target { reps, sec, kg, band, pair? }, set, sets, round, rounds,
  side, block, blockKind, restKind, auto` (a rep set that ends on its own), `sec` (a countdown's or timed / auto set's
  length; null for Wait for Done), `prev, last, first, lastSet, roundStart, exNo }` — `target.pair` (two dumbbells:
  `fmtLoad(kg, units, { pair })`) is kept whenever the expansion gives it, also in the set entries and the snapshot.
  `last` is the set the rider was on: "Skip this exercise" logs the later sets as skipped without making them the "what
  you did" row's. `clockSec + pausedSec = elapsedSec` always: a pause during which the workout became complete counts
  up to the end, and Back or an Undo from the end counts the time it stood complete as paused.
- **A set entry** (the record's `strength.sets`, in step order; a step done again replaces its entry): `{ i, ex, item,
  block, round, set, sets, side, mode, target, reps, sec, kg, band, status: 'done' | 'partial' | 'skipped', away, t0,
  t1, rest, restPlan, restBefore?, restBeforePlan? }` — `item` the expansion's index of the set's item in its block (a
  set finds its workout item by it), `sec` the work seconds counted (a timed set's planned time when it ran out; the
  idle cut applied), `t0` / `t1` session-clock seconds, `rest` the rest taken after it (rests and waiting, up to the
  next set), `restPlan` that rest's plan with ±15 s (NEW beside PLAN §3.1: active time caps `rest` at `restPlan` +
  60 s); `restBefore` / `restBeforePlan` (2.0 I1, only when there is one) a rest or wait before the set that no earlier
  set's `rest` holds and its plan — the wait after a hidden get-ready (plan 0), a rest an Undo or Back took away (its
  plan), and Back also keeps a wait no set holds.
- **"Move on by itself" off** (`autoNext: false`; 2.0 I1) waits for Start only before a timed set that follows a rest
  that ran out by itself; after the get-ready or a side switch the timed set starts by itself (UX §7.37). A timed set
  still waits for Done at 0:00 ("Time · tap Done").
- **finish()** advances first; with no done or partial set it returns null and changes nothing. Else the record of PLAN
  §3.1: `id: 's' + startedAt` (one workout, one id: persistStrength keeps it as it is, no "+1 ms", so a workout saved
  twice — a crash after the write, then recovery's Save — stays one record), `kind`, `schema: 3`, `endedAt` (the pause's
  start when paused — a trailing pause is not saved — the completion when complete, else the last second), `name: null,
  notes: '', rpe: null, source: 'timer', device: null` (app.js sets the strap's), `sources { hr: 'strap' | null, kcal }`
  (`kcal`: the summary's `kcalSource` when it says 'met' or 'hr', else 'hr' with a strap's average and calories, else
  'met'),
  `summary` = `summarize(run, { profile, rpe: null, metOf })`, `strength { v: 1, workout, sets, totals }` (or `cardio
  { v: 1, plannedSec, goal: null }` for kind `'cardio'`, 2.4), `goal: null, combo: null, plan: null, laps: [],
  achievements: [], autoFinished`; `streams { t, hr }` with a strap (session-clock seconds, one reading a second, a
  reading serving 5 s), else null; `snapshot` from before the finish; `run` = what `summarize` got: `{ startedAt,
  endedAt, pausedSec, workout, steps, sets, hr, elapsedSec, clockSec, workSec, restSec, activeSec, prepSec, switchSec,
  openWorkSec, autoFinished, kind }`. An open set is not logged, but its counted seconds are (`openWorkSec`, included in
  `workSec`). **`strength.totals`** (2.0 I1) keeps the clock's explicit totals `{ elapsedSec, clockSec, pausedSec,
  activeSec, workSec, restSec, prepSec, switchSec, openWorkSec }` (whole seconds), so the summary rebuilt from the
  record later (app.js completeStrengthRecord, the set editor, the repair pass) gives the numbers the player showed.
- **snapshot()** (a pure read; tick first) → `{ kind, v, savedAt, state, startedAt, cursorSec, workout, steps, profile,
  autoNext, repSets, prepSec, expandedRepSets, index, phase, phaseSec, phaseElapsedSec, remainingSec, leadInSec,
  workDoneSec, t0, wait, waitCause, mode, idleRunSec, dropped, sets, log, seg, clockSec, pausedSec, time,
  pausedAt, pauseReason, completeAt, seq, hidden, awaySince, hr, before }` (JSON-safe; app.js adds `cues` and, in 2.4,
  `combo`; `before` the pending `restBefore` the next logged set will carry, so crash recovery keeps it).
  **loadSnapshot()** validates and cleans it (null-safe; junk sets dropped) and always restores paused, reason
  `'restore'`: a rest keeps its time left, a timed or auto-ending set comes back waiting for Start with its full time, an
  open rep set comes back open; the time between the snapshot and `now` is part of the pause (`pausedAt` = where the
  snapshot stopped), the 10- and 60-minute marks count from the restore, `hidden` starts false.
```js
// ---- js/train/strength-cues.js ------------------------------------------------------------------------------------
STRENGTH_CUE_RULES = { staleSec: 2.5, countdown: [3, 2, 1], countdownMinSec: 5, halfMinSec: 30, tenSec: 10,
  fitMarginSec: 3.5, fitEndSec: 0.5, stepHaptic: [40, 60, 40], doneHaptic: [80, 60, 80], tapHaptic: [10] }
STRENGTH_CUE_KINDS = ['ready', 'count', 'start', 'switch', 'rest', 'half', 'ten', 'done', 'paused', 'resumed', 'idle']
spokenTime(sec) → { sec } | { key: 'sp.say.duration', params: { minutes, seconds } } | null
spokenName(ex, workout) → typed name | { key: 'ex.<id>.voice' } (when en.js has it) | { key: 'ex.<id>.name' }
new StrengthCues({ now })                        // an Emitter: every cue is also emitted as 'cue'
  configure({ voice | spoken, sounds, vibration, units, workout, nameOf })   // switches default on
  onEvent(type, payload) → StrengthCue[]         // the engine's 'step', 'complete', 'state'
  onTick(stats) → StrengthCue[]                  // the 250 ms stats: 3-2-1, halfway, 10 s left
  state() → { v: 1, at, marks, lastPhase, lastStart }    restore(state)    reset()
StrengthCue = { kind, at, tone: 'count' | 'step' | 'go' | 'rest' | 'done' | 'pause' | 'resume' | null,
  say: { key, params, short?, min?, fitSec } | null, haptic: number[] | null, announce: { key, params } | null }
```
- Nothing while hidden (`payload.hidden`, `stats.hidden`), nothing whose `at` (or `stats.tickAt`) is more than 2.5 s
  old, no start line while paused. `say` is null with the voice off, `tone` with sounds off, `haptic` with vibration
  off; `announce` (#sr-live) stays — screen readers do not follow the voice. `fitSec` = a rest's or get-ready's length −
  3.5 s (`fitMarginSec`: its 3-2-1 and 0.5 s), or − 0.5 s (`fitEndSec`) for one under 5 s, which has no 3-2-1 (null: no
  limit); js/ui/strength-audio.js says the longest of `key`, `short`, `min` that fits at 15 characters a second. The
  3-2-1 marks are keyed by the countdown's whole (`phaseSec`), so +15 s in a rest's last seconds plays a new 3-2-1. Tones
  `go`, `rest`, `pause` and `resume` are new for `workout-audio.js` (PLAN §4.7: 990 Hz; 784 → 523 Hz; 660; 660 → 880 Hz).
```js
// ---- js/train/run-cursor.js ---------------------------------------------------------------------------------------
RUN_KIND = 'momentum-combo'  RUN_VERSION = 1  RUN_PHASES = ['ready', 'part', 'transition', 'done']
PART_STATUSES = ['done', 'skipped', 'stopped']  PART_KINDS = ['strength', 'bike']  RUN_MAX_PARTS = 8
newRunId(startedAt) → 'run-<base36>'    startRun(def, { now, idleGoal }) → RunCursor (phase 'ready')
currentPart(cursor) → part | null       beginPart(cursor) → 'part' (from ready or transition)
partDone(cursor, { recordId, status }) → 'transition' (index on the next part) | 'done' (index = count)
skipPart(cursor) · stopRun(cursor, { recordId }) (a running part 'stopped'; later parts get no result)
snapshotRun(cursor, now) → { ...cursor, savedAt }    restoreRun(snap) → RunCursor | null
```
Every run-cursor function is pure: it returns a new cursor, or the same one when the step does not apply.

### 5.14 `js/figure/rig.js`, `poses*.js`, `js/ui/figure.js` — exercise figures (NEW 2.0, D37)
The rig is the prototype's, its pose format (`PoseDef`) frozen at the 2.0 scaffold; F4 added the front view, the
twist, three props and `keyPhases()` without changing a side-view drawing (a test pins the bytes). `js/figure/*` is
pure (no DOM, no copy, imports only itself); `js/ui/figure.js` is the browser side.
```js
// js/figure/rig.js — the pose format, documented in full in the file (JSDoc PoseDef, Pose)
PoseDef = { id, view?: 'side' | 'front', dur? /* ms a rep */, base?, keys: [[u, Pose], …] /* key 0 = the start pose */,
  focus?, far?, farArm?, props?, order?, minH?, box?, mass?,             // POSE_FIELDS; no copy, no form checks
  reps? /* 4.5: 2 = the loop is two reps, the second one's keys 0.5 later, its arms exchanged */,
  higherOver? /* 4.5, front view: of two arms that cross the one with the higher hand is drawn on top */ }
  // both are set by js/figure/move.js for filmed movements only (`alt: 1` in js/core/moves.js; ARCHITECTURE §10 D67)
Pose channels: x y trunk spine neck pin hands(N|F) · hip knee ankle sh el wr (+N/F) · abs.<seg>(N|F) · ik.arm|leg(N|F)
  · headRest · NEW twist (thorax about the spine, default 0) · NEW fwd.hip|knee|sh|el(N|F) (a tilt out of the
  picture toward the viewer — front view: forward, side view: sideways — drawn foreshortened)
side view (default): faces +x, + = flexion; N = the near side (the figure's right), F drawn lighter and shifted
front view: faces the viewer, N = its right (image left), F = its left; hip / sh = abduction (+ away from the
  midline), knee = knee out (+), el / wr turn the way sh raises, spine / neck lateral, ankle / abs.foot = the foot's
  pitch; IK bends knees and elbows outward; both sides in the body tone, unshifted (far default [0, 0])
twist: side view + brings the near shoulder forward (the shoulder line opens toward the chest's facing, the far arm's
  shift × cos twist); front view: the shoulders close in by cos twist
B (proportions) · FOOT · NEW FRONT = { hipW 4.6, rHip, waistW, rWaist, chestW, rChest, shoW 9.5, rSho, toeOut 15 }
DEFAULT_ORDER · NEW FRONT_ORDER (legs behind the pelvis, both arms in front)
PROPS: floor · shadow { at, rx?, ry? } · mat { x0, x1, h } · post { x, y } · band { from, to, rest, far?, w? } ·
  kettlebell { hand?, tilt? } · dumbbell { hand?, far?, grip? /* 2.1: 'end' draws the plate end-on, a disc on the fist
  (the curl's palms up) */ } · band ends (2.1): a point name, a world point, or [a, b, f, y?] — f of the way from point
  a to point b, then y to the left of a → b (the mini-band across the thigh) · NEW chair { x /* seat's front edge */, y = 25, d = 24,
  back = -1 | 1 | 0 } · NEW wall { x /* its face */, side = -1 | 1 } · NEW bench { x0, x1, y = 24 }   (+ z: a layer)
merge(a, b) · norm(pose) · solve(q, view = 'side') → { P, A, T /* tilts */, J, q, view }   // every view: hipN/F, shoN/F
define(def) → figure { …def, pose(u), solve(u), order }      // registers in ex[id]; def not changed
checkPoseDef(def) → string[]                                 // + an unknown prop
NEW keyPhases(fig) → { start, end, clear, hold, s0, s1, e0, e1, first: 'down' | 'up' }   // from the keys: the start
  // plateau, the farthest pose's plateau; first = the tempo phase of the move start → end ('up' when a band
  // stretches or the hips, shoulders and near hand rise); of a loop of two reps (4.5) the first one's, 0 to 0.5
NEW outline(sol, fig) → [x, y, r, part][]                    // the circles the body's shapes are hulls of (checks)
fit(fig) → [left, bottom, width, height] · frame(fig, u, uid, vb) → [{ t, a }] · markup(els) · defs(uid, vb)
svg(id, u, label) · ankleFromHeel(x, y, a) · util { at, loc, angTo, dist, wrap, track, cs, sn }

// js/figure/poses.js and the pose files (one per figure helper, each `export const POSES` = frozen PoseDef[])
POSE_DEFS (proto, floor, moving, band, front; 2.1 stretch, standing, weights, dumbbell) · figureIds() → string[]
  · figureById(id) → figure | null
poses-proto.js: bodyweight-squat, push-up, glute-bridge, banded-row, kettlebell-swing (figure id = exercise id)

// js/ui/figure.js
FIGURE_RULES = { maxFps: 30, slackMs: 3, defaultMs: 3000 }
mountFigure(el, figId, { mode = 'animated' | 'still', tempo = { down, up, hold } | null, playing = false, label,
  name /* → fig.aria */, mirror = false, exclusive = true }) →
  { setTempo(tempo|null), play(), pause(), setPhase(p /* rep phase, 0 = the move starts */), still(on), mirror(on),
    destroy(), playing /* asked */, moving /* frames running */ }
stillFigure(figId, { pose = 'clear' | 'start' | 'end' | u, size, label, mirror }) → SVGElement | null
figureInfo(figId) → { start, end, clear, hold, first, s0, s1, e0, e1, vb } | null
repTimeline(fig, tempo|null) → { hold, reps, periodMs, uAt(w) }   // pure: one rep = down + up + hold s; start → end takes
  // tempo[first], the hold sits at the end pose, the authored pauses keep their share; null → dur, authored timing
  // 4.5: reps = the loop's (1, or 2 when the arms take turns); periodMs is one rep's; w in [1, 2) is the second rep
createFigureLoop({ timeline, draw, now, raf, caf, maxFps }) → { running, phase, set(key, on), setPhase, setTimeline,
  redraw, stop }     // keys: playing visible onScreen suspended still; ≤ maxFps; frames only while all allow
figureMotion = { claim(loop, el?), release(loop), size }     // one moving figure at a time: of those that claimed,
  // the one drawn on top moves (its el last in document order: a sheet over the player; else the newest claim)

// tests/figure-checks.mjs (shared harness; each helper's tests/figure-checks-<pack>.mjs exports CHECKS)
checkFigure(fig, spec) → [{ name, value, ok, want }] · failures(rows) · CHECKS { [figure id]: spec }
spec: floorY · ground 'always'|'once'|false · fixed · feetFixed · balance · spine · bodyLine · bandTaut · rise ·
  ranges · measures · <name>: { at, <measure>: [lo, hi] | true } · all: {…}
SAMPLES 120 · TOL { bone .05, drift .3, floor .4, reach .3, pathChars 2048 /* knockout copies aside */ } · RANGES
  { side, front } · MEASURES
RIG_TEST_POSES · RIG_TEST_CHECKS (the rig's own front-view, twist, chair, wall and bench poses)
```
Nothing is stored: no setting beyond `display.figures` (§1.1), no record field, no kv record. The figures never travel
in a link or a file; own exercises borrow a catalogue figure (2.1). Copy: `fig.aria`, `fig.start`, `fig.end`,
`fig.hold` (UX §9.20.1), looked up when a figure mounts.

### 5.15 `js/core/strength-draft.js` — the strength editor's model (NEW 2.1, ARCHITECTURE §10 D34; UX §5.15, §7.36.1)
Pure (no DOM, no clock: `now` is passed in; no copy: problems are keys with typed params), tested by
`tests/strength-draft.test.mjs`; imports `strength.js`, `exercises.js`, `library.js` (the cap), `format.js` and
`settings.js` (`OPTIONS.weightStep*`). Its views are `js/ui/views/edit.js` and `js/ui/strength-editor.js` (§8.8). The
pattern is the 1.3 bike editor's `js/core/workout-draft.js`. The 2.1 scaffold's 26 exports keep their names and arity;
the builder added the options and exports marked NEW.
```js
StrengthDraft { id: 'sw-…' | null, name, note, intensity, blocks: DraftBlock[], exercises: OwnExercise[],
                from: 'st-…' | null /* Copy to my workouts */, seq }
DraftBlock    StrengthBlock + { key, restSec /* its rows' Rest */, workSec /* an intervals block's Work */ }
DraftItem     StrengthItem + { key }          // keys stay while a block or an exercise moves (focus, Undo)
Removed       { kind: 'block' | 'item', block, index, value, key?, format?, main? }   // main NEW: a deleted main
                                              //   block's place among the main blocks
SaveProblem   { key: 'sed.err.*' | 'sed.full', params?, focus: 'name' | 'list' | 'save' | { block } }
FORMAT_PRESETS = { circuit: { rounds: 3, restSec: 15, roundRestSec: 60 }, sets: { rounds: 1, sets: 3 },
                   intervals: { rounds: 8, workSec: 20, restSec: 10 }, superset: { rounds: 3, roundRestSec: 60 } }
EASY_BLOCK_PRESET = { rounds: 1, restSec: 10, roundRestSec: 0 }            // NEW: a warm-up's or cool-down's circuit
EDITOR_LIMITS = { workouts: 50, defaultRestSec: 60, defaultWorkSec: 30, timeGrid }   // NEW
cleanName(v) · uniqueName(name, taken)                                      // NEW: Save's cleaning; " 2", " 3" …
newDraft(format, { defaults }) · draftOf(workout, { defaults /* NEW */ })
copyOf(workout, { name, taken, defaults /* NEW */, equipment, used /* 4.18.0 */ })   // id null, `from` its id, a unique name
newItem(exercise, { format, defaults, block /* NEW: its rest and work time */ }) → StrengthItem
canAddBlock(draft, kind) · canAddItem(draft, block)                         // NEW
addBlock(draft, { kind, format, defaults }) · setBlock(draft, block, patch, { defaults /* NEW */ })
moveBlock(draft, block, dir) · duplicateBlock(draft, block)
deleteBlock(draft, block) → { draft, removed } · restoreBlock(draft, removed)
addItem(draft, block, item) · setItem(draft, block, index, patch) · moveItem(draft, block, index, dir)
replaceItem(draft, block, index, exercise, { defaults })                    // NEW: the dose sheet's Replace
duplicateItem(draft, block, index) · deleteItem(…) → { draft, removed } · restoreItem(draft, removed)
appendExercise(draft, exercise, { defaults }) · withOwnExercise(draft, exercise) · blockNumber(draft, block)   // NEW
draftTotals(draft, { defaults, tempoOf }) → { sec, exercises, sets } · isDirty(draft, start)
saveErrors(draft, { isNew, count, defaults }) → { ok, problems: SaveProblem[] } · toWorkout(draft, { id, lang })
idFor(draft, list, now) · isFull(list) · putWorkout(list, workout) · removeWorkout(list, id) → { list, removed, index }
restoreWorkout(list, removed, index) → list | null                          // null: it cannot go back
timeStep(sec, dir, { min, max }) · parseTime(text, { min, max }) → { sec, message }        // NEW
weightStep(kg, dir, { step, units })                                        // NEW
```
- **Edits** return a new draft and never change their input; one that cannot apply (a full block or workout, a fifth
  main block, a second warm-up, an end reached) returns the draft itself. Limits: `STRENGTH_LIMITS` (§5.11) — 12
  exercises a block, 40 in all, 1–4 main blocks, an optional warm-up first and cool-down last.
- **A new exercise's dose** (the build plan §4.6): one set in a circuit, intervals or superset block; in Sets its usual
  sets and Settings › Strength's rest between sets (`settings.strength.restSetSec`, else 60 s; `restMoveSec` has no
  use and no Settings row, §1.1); an intervals block times it by its Work and Rest; a superset runs its exercises back to back. A
  warm-up or cool-down starts as `EASY_BLOCK_PRESET`. Change format keeps the exercises and presets their dose again.
- **Undo** (10 s): `restoreItem` finds the exercise's block by its key, wherever it moved, and fits it to the block's
  format as it is now; `restoreBlock` puts a main block back at its place among the main blocks (`removed.main`),
  whatever warm-up came or went. An intervals block of one exercise read back by `draftOf` takes its Rest from
  `roundRestSec`, the rest between intervals.
- **Totals and Save:** `draftTotals` is `strength.estimateSec`'s sum with the rider's get-ready, never clamped (a draft
  past 3 h says how long it is); `isDirty` compares what Save would store; `saveErrors` checks, in focus order, a name,
  an exercise, no empty block, ≤ 40 exercises, ≤ 300 sets as played, ≤ 3 h and room for a new workout (50);
  `toWorkout` goes through `validateStrengthWorkout` (source `'custom'`, empty blocks left out, the own exercises it
  uses copied in). `putWorkout` keeps an edited workout in its place and puts a new one first.
- **Steppers:** `timeStep` 5 s below 1:00, 15 s to 5:00, 30 s above; `parseTime` reads "1:30" or seconds and says
  `valid.high` / `valid.low`; `weightStep` moves one Weight step (`settings.strength.weightStep`; imperial on the pound
  grid `OPTIONS.weightStepLb`), 0.5–200 kg, to 0.01 kg.

### 5.16 `js/train/strength-week.js` — strength days (NEW 2.1, ARCHITECTURE §10 D38; UX §9.25.1)
Pure (no DOM, no clock: `now` is passed in; no copy), tested by `tests/strength-week.test.mjs`. It never counts sets
itself: `activity.strengthDayKeys` (§5.10) holds the rule and its numbers. Imports `core/activity.js`,
`core/settings.js` (the goal's default and limits) and `ride/metrics.js` (`isoWeekStart`).
```js
STRENGTH_DAY_RULE = { minSets: COUNTING.strengthDaySets /* 3 */, notPatterns: NON_STRENGTH_PATTERNS }
StrengthWeek { days, goal, met, dayKeys /* 'YYYY-MM-DD', Monday first */ }
PatternOf (exerciseId, record) → pattern | null                // activity.patternOf by default
isStrengthDay(dayRecords, { patternOf }) → boolean
strengthDaysThisWeek(records, { now, goal = 2, patternOf }) → StrengthWeek
strengthGoalShown(records, goal) → boolean
reachedStrengthGoal(records, record, { goal = 2, patternOf }) → StrengthWeek | null
```
- **A strength day** (the build plan §2-A #31, §3.10): a local day whose non-demo strength records hold, added up, at
  least 3 done or partial sets of exercises whose pattern — an own exercise's as copied into the record, else the
  catalogue's; an unknown one counts — is not stretch or cardio.
- **The week** holds `now`: Monday 00:00 to the next Monday 00:00, local (`insights.isoWeekStart`; calendar days, so a
  clock change moves nothing); records started after `now` are left out. `met` needs a goal above 0. A goal is read as
  `mergeSettings` stores `goals.strengthDays` (§1.7): a number rounded and kept in 0–7, anything else 2.
- **`strengthGoalShown`**: a goal above 0 and at least one non-demo strength record (4.19.0, D84: or strength added
  by hand) — the rule of the week card,
  Progress and the summary. Settings › Goals' Strength days row asks it with a goal of 1 (`strengthDaysRowShown`), so it
  shows once a strength workout exists whatever the goal and Off stays reachable.
- **`reachedStrengthGoal`**: the record's own week as it stood when the record started — the records started before
  it (a tie on the start to the smaller id) and the record as passed (its stored copy left out, so the set editor's
  changes count) — has the goal with the record and not without it; null otherwise, for a demo, another kind or the
  goal off. So the STRENGTH GOAL header comes once a week, on the workout that made it, and says the same when the
  summary opens again.
- Read by `views/ride-home.js` (`weekModel().strength`), `views/progress.js` (`strengthGoalLine()`),
  `views/strength-detail.js` (`strengthCelebration`, `strengthAchCards`) and `views/settings.js` (through `HUB_DEPS`).
  Nothing is stored: no setting beyond `goals.strengthDays`, no record field, no kv record.

---

## 6. Data layer

### 6.1 Ride record (schema 2)
```js
{ id, startedAt, endedAt, name, notes: '', rpe: null /* 1–10; chips write 2/4/6/8/10 */,
  source: 'bike'|'sim', device: { name, protocol },
  summary: Summary, laps: [{ index, startIdx, endIdx, summary }],
  goal: RideGoal | null,                                         // NEW
  sources: { power, speed, kcal, hr, level },                    // NEW (resolveSources at start; hr may become
                                                                 //      'mixed' if both strap and grips were used)
  calibrationPct: 100, levels: 16,                               // NEW power-model inputs (for recompute)
  achievements: [Achievement],                                   // NEW computed at save, never recomputed
  autoFinished: false,                                           // NEW true when saved after 60 min paused
  race: { rideId, distanceM, gapM, gapSec, complete },          // NEW 1.4 (D24, UX §7.28) only on a ride that raced
                                                                 //      its past self: the ghost ride, the race
                                                                 //      distance (null = an earlier ride), the gaps at
                                                                 //      the ride's end (m and s, 0.1; > 0 = ahead; gapSec
                                                                 //      may be null), complete = the race had an end
                                                                 //      (the ghost stopped first, or the line was
                                                                 //      reached). Computed at save, never recomputed.
  gripHrClean: true,                                             // 1.2: heart rate without the console's grip
                                                                 //      count-up (set on every ride recorded since
                                                                 //      1.2; older grip rides get it from the
                                                                 //      one-time cleanup, D19). Absent = not cleaned.
  schema: 2 }                                                    // CHANGED
```
Auto-name at save: `format.rideName(startedAt, goal)`.
1.2 (D19): the cleanup also marks the ride's **streams** record `gripHrClean: true` (extra keys of a streams record
are kept by `assertStreams`, the backup, slicing and re-estimation), and skips a ride when either record is marked —
a writer working from an older copy of the ride (Recalculate all) cannot make it clean twice. `recorder.snapshot()`
carries `gripHrClean` (a 1.1 snapshot has none, so a ride saved from it stays unmarked and gets cleaned).
`db.rides.rewrite(id, fn)`: re-reads a ride and its streams and stores what the synchronous `fn(ride, streams)`
returns (`{ ride, streams? }`, or null for nothing) in one strict read-write transaction; null when the ride is gone.

**2.0 — record kinds (ARCHITECTURE §10 D32, D38; the build plan §3.1).** The `rides` store holds every kind of
activity record: `kind` absent (or `'ride'`) is a ride — every 1.x record, unchanged, schema 2; `'strength'` a
strength workout (schema 3, below); `'cardio'` timed cardio (2.4); any other string a newer app's kind, kept as it is
and counted in the all-kinds numbers only (§5.10). No version bump anywhere (DB 1, backup schema 2, settings 2).
```js
{ id: 's' + startedAt /* one workout, one id (no +1 ms) */, kind: 'strength', schema: 3, startedAt, endedAt,
  name: null /* automatic: a library name by id, else "Evening workout"; a rename stores the typed text */,
  notes: '', rpe: null /* the five effort chips 2/4/6/8/10 */, source: 'timer' /* 'sim': demo data only */,
  device: null | { name, protocol: 'hrs' }, sources: { hr: 'strap' | null, kcal: 'met' | 'hr' },
  summary: { elapsedSec, movingSec /* ACTIVE time: work + get-ready + switches + Σ min(rest, plan + 60 s) */,
    pausedSec, workSec /* work steps only: the weekly minutes */, restSec, sets, reps, volumeKg /* null w/o weights */,
    kcal, avgHr, maxHr, hrCoverage, hrZoneSecs, load, loadSource /* 'rpe' | 'est' */, weightKg, profileMaxHr,
    distanceM: null },
  strength: { v: 1, workout: StrengthWorkout /* as run, frozen */,
    sets: [{ i, ex, item, block, round, set, sets, side, mode, target: { reps, sec, kg, band }, reps, sec, kg, band,
      status: 'done' | 'skipped' | 'partial', away, t0, t1, rest, restPlan, restBefore?, restBeforePlan? }],
    totals: { elapsedSec, clockSec, pausedSec, activeSec, workSec, restSec, prepSec, switchSec, openWorkSec }
      /* 2.0 I1: the clock's, the summary rebuilt from them (§5.11) */,
    next? /* 4.18.0: { [ex]: kg }, heavier weights accepted for the next start ("Use next time" on a ready-made workout).
      Only finite numbers above 0 are read; dropped when the sets are edited or the workout is rated Very hard; never in a
      shared link; an older app ignores it */,
    used? /* 4.19.0: { rows, was, now }, what "Use next time" did to one of your OWN workouts: the card's rows it applied
      (strength-progress.nextRows), the library's workout as it was before and as it was written. Read by the record's
      own page alone (the summary and the history): a rating or corrected sets that change the rows put `was` back where
      the library's workout still equals `now` (strength-progress.sameData: by value, whatever the key order; backFrom:
      never a heavier weight), then the field leaves the record; it leaves, too, when the workout was changed since.
      Kept by a set edit, never read for the next start (lastLoads reads `next` only), never written for a ready-made
      workout, never in a shared link; an older app ignores it */ },
  goal: null /* never a bike workout goal */, combo: null /* 2.4 */, plan: null /* 2.4 */,
  laps: [], achievements: [ /* { type: 'pr', key: 'ex:<id>:reps|hold|kg|band', value, prev }, week, streak */ ],
  autoFinished: false }
```
A strap's heart rate goes in the `streams` store under the record id (`{ t, hr }`, existing channels). The summary is
always derived from the sets (`strength-summary.summarizeStrength`); `js/data/strength-repair.js`
`repairStrengthRecords(ctx, { stop, onError })` rebuilds, once each and through `rides.rewrite`, any non-demo strength
record of format `v` 1 whose summary disagrees with its sets (`needsRepair` — what 1.5.0's "Recalculate all rides"
leaves behind), and emits `'ride-updated' { ids: null, all: true, count, reason: 'strength-repair' }` when it repaired
any. A record of a newer strength format (`strength.v` > 1) is shown from its summary and never rewritten.
`'ride-saved'`, `'ride-deleted'` and `'ride-updated'` fire for every kind, with `kind` in the payload.

**4.19.0 — an activity added by hand (ARCHITECTURE §10 D84, UX §7.92).** A record of kind `'cardio'` that the sheet
"Add an activity" makes (`js/ui/hand-sheet.js`), not a recorder:
```js
{ id: 'h<ms at the moment it is saved>',   // never from the chosen day and time; taken already: one more, until free
  kind: 'cardio', sport: 'ride' | 'walk' | 'run' | 'swim' | 'football' | 'strength' | 'other', source: 'hand',
  startedAt, endedAt /* startedAt + minutes × 60 000 */, name: null /* Rename gives one */, laps: [],
  summary: { movingSec, elapsedSec /* both: minutes × 60 */ } }
```
Nothing else: no `strength`, no sets, no streams, no calories, no heart rate, no `achievements`, no `combo`. A name and
notes come later through `rides.update`, as for every record. `js/core/activity.js`: `HAND_SPORTS`, `isHand(record)`
(`source === 'hand'`) and `handSport(record)` (a sport this app does not know reads as `'other'`). `js/core/hand.js`
(pure) holds its rules: `HAND` `{ min: 5, max: 600, step: 5, start: 30 /* minutes */, backDays: 31 }`,
`handId(now, records)`, `handRecord(fields, { now, records })`, `handPatch(record, fields)` — a change rewrites `sport`,
`startedAt`, `endedAt`, `summary.movingSec` and `summary.elapsedSec`, and nothing else —, `handUndo(stored, before)`,
`handFields(record)`, `lastHand(records)`, `handStart({ now, minutes, day })`, `handFirstDay(now)` and
`handProblem(fields, { now, own })`, the key of the message to show or null; `fields` is `{ sport, minutes, at }`.
Events: a new one sends `'ride-saved' { id, ride, kind: 'cardio' }`; a change and its Undo
`'ride-updated' { id, ride, reason: 'hand' }` (the reason makes its open page read it again); Undo of a new one, and
Delete, `'ride-deleted' { id, ride }`; Undo of Delete `'ride-saved' { id, ride, restored: true }`. `js/core/combo.js`:
`sessionMenuRow()` gives null for it, and `joinOptions()` and `joinPlan()` leave it out: it joins no session.

### 6.2 `js/data/db.js`
```js
rides.update(id, patch) → Ride              // NEW shallow merge for name, notes, rpe (and recompute results).
                                             //     When rpe changes and summary.tss is null, the caller also sets
                                             //     summary.load = metrics.rpeLoad(rpe, movingSec), loadSource 'rpe'.
rides.putMany(rides)                         // NEW one transaction (recalculate all, restore)
kv keys: 'settings', 'activeRide', 'lastFinished' /* NEW { snapshot, rideId, finishedAt } kept 300 s */,
         'raceSplits' /* NEW 1.4 (D24) per-device cache of best-over-distance split times:
                         { v: 1, rides: { [rideId]: { d: summary distance (0.1 m), n: summary moving s,
                         s: { '5000': s, '8047': s, … } } } } — stale when d or n differ; never in a backup */
exportBackup() → { app: 'momentum', schema: 2, exportedAt, settings, rides, streams }   // CHANGED app id
importBackup(obj, { mode }) → { added, skipped }   // CHANGED accepts app 'momentum' or 'bike', schema 1 or 2;
                                                   //   anything else throws a typed error 'not-a-backup'
```
Unchanged: DB name `'momentum-bike'`, stores, `requestPersistence()`, `estimate()`.

**2.0 — kv keys and the backup's library (ARCHITECTURE §10 D32, D33; the build plan §3.7, §3.9).**
```js
kv keys (2.0): 'library'        /* your library: { v: 1, exercises, workouts, combos, challenges, equipment,
                                   updatedAt } — written only through ctx.library.update(), backed up */
               'activeStrength' /* the running workout's snapshot { kind: 'momentum-strength', v: 1, … };
                                   per device, never in a backup (nor 'activeRide', 'lastFinished', 'raceSplits',
                                   the cards' memory) */
exportBackup() → { app: 'momentum', schema: 2, exportedAt, settings, rides /* every kind */, streams,
                   library? /* kv 'library' as stored; no key when the phone has none */ }
validateBackup(obj) → { …, library: object | null }       // the file's library (shape checked only), else null
importBackup(input, { mode }) → { added, skipped, invalid, settings, exportedAt, library }
                                                         // the library is NOT written (as settings): the caller
                                                         //   applies it through ctx.library.update()
restoredLibrary(phone, library, mode) → Library | null   // NEW pure: 'replace' → the file's (validateLibrary);
                                                         //   'merge' → mergeLibrary(phone, file) (by id, phone wins);
                                                         //   null = leave the phone's (no library in the file, or
                                                         //   a library saved by a newer app on either side — a
                                                         //   `v` above LIBRARY_VERSION, readOnly: never rewritten,
                                                         //   since this app's read of it drops what it does not
                                                         //   know; the file keeps the newer library)
```
`checkRide` is kind-aware: the common rules of every kind (and of 1.5.0, so a 2.0 backup restores there — 1.5.0
keeps every record and ignores `library`) — a string id, a start before 2200, a summary object, `laps` defaulting to
[]; a strength record's `strength.sets` is kept a list of set objects (anything else dropped; no part at all →
`{ v: 1, workout: null, sets: [] }`), a newer format (`strength.v` > 1) and any other kind pass untouched; nothing with
the common fields is ever dropped. Replace removes the phone's records of every kind; Merge keeps the phone's by id.

### 6.3 `js/data/export.js`
`backupFileName(date)` → `momentum-backup-YYYY-MM-DD.json` (CHANGED). `toCSV` adds columns `level` and
`power_source`. `toTCX` writes `<Notes>Power estimated from cadence × knob level by Momentum.</Notes>` on the
activity when `ride.sources.power === 'estimate'` (plus the ride's own notes after it). `rideFileName(ride, ext)` →
`momentum-YYYY-MM-DD-HHmm-<slug>.<ext>`.
2.0 (D32, D33): `toTCX` and `toCSV` are for rides only — any other kind of record throws a TypeError ("rides only"),
and `isRideExport(record)` (NEW) says whether a record can go out as TCX or ride CSV, for the menus that offer them;
`buildBackup({ …, library })` adds a top-level `library` when it is an object (no key otherwise), schema still 2.

---

## 7. `js/core/format.js` additions
```js
fmtSigned(n, digits = 0) → '+9' | '−7'                 // true minus U+2212
distance(m, units, { decimals } = {})                  // CHANGED optional fixed decimals (1 in small tiles)
fmtMinutes(sec) → '1 h 38 min' | '32 min'
fmtCountdown(sec) → '4:51'
fmtRange(a, b) → '150–179'                             // en dash
weekRangeLabel(mondayMs) → '23–29 Nov'
monthLabel(ms) → 'November 2026'
greetingKey(nowMs) → 'morning'|'afternoon'|'evening'|'night'
rideName(startedAt, goal) → 'Evening ride' | 'Tempo ride'
sayDuration(sec) → '20 minutes' | '1 hour 5 minutes';  sayDistance(m, units) → '10.4 kilometres'
fmtLoad(kg, units, { pair } = {}) → '8 kg' | '17.6 lb' | '2 × 8 kg' | '--'   // NEW 2.0 (D40): every load in the copy
```

---

## 8. UI layer

### 8.1 Shell and router
- `index.html` adds the icon sprite (UX §11.1, incl. `#g-ring`), `#sr-live`, and `<html data-ride data-route
  data-lock>`; `app.js` keeps them current. 1.2 (D18): `<html data-theme="dark|light">` (the painted theme, UX §7.23),
  set before the first paint by the inline `<script id="theme-boot">` — the first script of the `<head>`, right after
  the theme-color and color-scheme metas it updates — from the `momentum.theme` mirror (§1.6), then by `app.js`.
  1.5 (D31): `<html data-zones="standard|cb">` (the zone colours, UX §7.35), set by `app.js` when the settings load or
  change (no mirror: nothing shows a zone colour before the settings load). 4.9.1 (D73): `<html data-shell="android">`, set by
  the same inline script when `window.MomentumNative` is there, and never in a browser: css/app.css sets `--safe-*` to 0 for it.
- Boot watchdog (1.0.1): an inline script in the `<head>` of `index.html`, before the stylesheet and the entry
  module, shows "Momentum couldn't start" with Reload (it first unregisters this app's service worker and deletes only
  its `momentum-shell-*` caches; offline it only reloads; UX §5.12) when `js/app.js` or a module it imports
  can't be downloaded, a module of this app fails to load (a SyntaxError, e.g. two versions mixed), no start signal
  arrives 10 s after `load` while the page is visible, or `css/app.css` fails twice (one retry as `css/app.css?r=1`).
  The signal: `window.__momentumBooted = true`, the first statement of the `if (IS_BROWSER)` block in `js/app.js`.
- Router: parses query strings (`?new=1`, `?go=1`); `data-route` = `ride|history|detail|summary|progress|settings|
  diagnostics|badges` (`#/badges` 1.4, D26: a sub-page of Progress — Progress tab current, back → `#/progress`); **while a ride is active every route except `#/diagnostics` is replaced by `#/ride`**; overlays push
  `{ overlay: id }` history states (same hash) so Back closes them; the live view pushes a guard state (UX §7.11).
- NEW 1.4 (D27): `#/year` → `data-route="year"`, view `js/ui/views/year.js`; the Progress tab stays current
  (`tabFor('year')` = `#/progress`) and `parentHash()` of `year` is `#/progress`. No query: the year shown is the view's
  session memory (`yearMemory`, set by the Progress card and the year chips).
- NEW 2.0 (D36, D39; UX §3.2, §3.5): `#/workouts` (`?section=…`, `?ex=<id>`; view `js/ui/views/workouts.js`, the
  Workouts tab), `#/workout/<id>` (two segments like `#/ride/<id>`; `views/workout.js`, Workouts tab current) and
  `#/train` (`views/train.js`, no tab, the bar hidden); `<html data-player="idle|active">`. Pure helpers: `TABS`,
  `tabsFor(settings)` (five tabs; 2.3 four without the bike), `tabTap(current, href)` ('scroll' on the tab's root, else
  'go': a tap returns from a sub-page or query to the root), `pinRoute({ rideState, strengthState, comboPhase,
  partKind })` ('#/ride' | '#/train' | null) and `activityKind({ rideState, strengthState, comboActive })`;
  `redirectFor(r, { pin })` and `parentHash(r, { pin })` take the pin (`{ rideActive: true }` stays an alias of pin
  '#/ride'); `parentHash` of `workout` and `train` is `#/workouts`, of a Workouts sub-list `#/workouts`.
- NEW 2.1 (D34, D39; UX §3.2, §5.15, §7.40): `#/edit/<id>` → `data-route="edit"`, view `js/ui/views/edit.js` (two
  segments like `#/workout/<id>`; `#/edit/new?kind=strength&t=<format>` starts a new workout, `&from=<id>` copies one,
  `&add=<exercise id>` adds that exercise at the end of the last main block, and `#/edit/st-…` is a copy of that
  library workout: `editRoute()`, §8.8), no current tab (`tabFor('edit')` = null) and the tab bar hidden
  (`html[data-route="edit"] .tabbar`); `parentHash` of `edit` is its workout page `#/workout/<id>` (a new one:
  `#/workout/<from>`, else `#/workouts`), of a Settings page (`#/settings` with a query) `#/settings`, and of
  `diagnostics` **CHANGED** to `#/settings?section=devices` (was `#/settings`). The empty My workouts line of the
  Workouts sheet links `WORKOUTS_MINE` = `#/workouts?section=mine` (`js/ui/workout-picker.js`; was `SETTINGS_GOALS` =
  `#/settings?section=goals`).

### 8.2 `ctx` additions
```js
ctx.cues                      // NEW CueEngine
ctx.records                   // NEW { records, bests /* for setRecords */, nonDemoCount } — refreshed on
                              //     'ride-saved' | 'ride-deleted' | 'ride-updated'
ctx.install                   // NEW { canPrompt, installed, prompt() → Promise<'accepted'|'dismissed'> }
ctx.wake                      // NEW { held, refused }
ctx.lastFinished              // NEW { rideId, finishedAt } | null
ctx.saveSettings(patch)       // 1.3 (ARCHITECTURE §10 D22): a patch setting goals.ride outside a ride also sets the
                              //     recorder's next-ride goal (syncsNextGoal), so it wins over an earlier ctx.setGoal
ctx.resumeLastRide() → Promise<boolean>     // NEW delete saved ride + streams, restore paused (manual)
ctx.startDemo({ autoPedal = false })        // NEW hub.use(new SimulatedBike({ profile: 'teb6' })), settings.bike.demo
ctx.stopDemo()                              // NEW
ctx.ui.toast(msg, { kind = 'info' /*'info'|'lap'|'cue'|'warn'|'error'*/, action /*{ label, onClick }*/, duration })
                                            // CHANGED kinds + duration (defaults UX §3.10)
ctx.ui.sheet(contentEl, { title, sub, dismissible = true, base = false, onClose }) → close()
                                            // CHANGED dismissible; base: true keeps this sheet open under one more
                                            // sheet (the paused sheet, UX §3.8); otherwise a new sheet replaces it
ctx.ui.confirm({ title, body, okText, cancelText, danger, focus = 'cancel' }) → Promise<bool>   // CHANGED focus
ctx.ui.banner(container, { kind, icon, text, actions }) → remove()                     // NEW
ctx.ui.holdButton(button, { ms = 1200, onDone, confirm /* {title, body, okText} */ }) → dispose()   // NEW
ctx.ui.explain(metricKey, { getValue, estimated, context })                           // NEW (UX §9.6 content)
ctx.ui.knobPicker({ level, levels, control, onPick })                                 // NEW
ctx.ui.lock                   // NEW { on, set(bool) } — mirrors <html data-lock>
ctx.released                  // NEW (1.0.1, D13) { bike, hrm, idleMin } — read-only: why Momentum let go of each
                              //     device, null | 'background' | 'idle' (home card line `bike.releasedIdle` with
                              //     {min} = idleMin = TIMING.idleReleaseMs in minutes)
// NEW events on ctx.events: 'ride-updated', 'ride-resumed', 'install-available', 'installed', 'lock'
```

### 8.3 `js/ui/dom.js` additions
`fitNumber(el)` (UX §4.6 fit rule; hero, tiles, level number, landscape clock) · `longPress(el, { ms = 500,
tolerancePx = 10, onFire })` · `holdButton` · `trapFocus(container)` · `announce(text)` (writes `#sr-live`) ·
`swallowWhenLocked(root, allowEl)` (capture-phase lock) · `idleTimer(root, ms, onIdle)` (touch-idle timer for the
auto-lock, UX §7.10).

### 8.4 `js/ui/charts.js`
`trend(canvas, data, opts)` · `lanes(canvas, data, opts)` · `rideChart(canvas, data, opts)` ·
`powerCurve(canvas, series, opts)` · `fitness(canvas, series, opts)` · `volume(canvas, weeks, opts)` · `ringSvg(size,
stroke)`; each returns `{ update(data), destroy() }` (UX §10).
NEW 1.4 (D27): charts.js also exports `shell(canvas, { kind, scrub, draw })` (sizing, scheduling, `palette()` at every
draw, the redraw on a `data-theme` change, scrub, `.chart` parts; returns `{ now, aria, legend, destroy, … }`) and the
primitives `label`, `textWidth`, `hline`, `topRounded`, `hairline`, for charts that live in their own module:
`js/ui/year-chart.js` `monthChart(canvas, { months: [{ letter, value /* display units */, readout, future, current }],
best, bestLabel, unit, aria, empty })` → `{ update(data), destroy() }` (UX §7.31), with the pure `niceStep()`,
`axisTicks()`, `tickText()`, `scrubIndex()`.

### 8.5 `js/ui/feedback.js`
`unlock()` (call inside the first Connect / Start / Demo / Get started tap) · `play(soundKind)` · `vibrate(pattern)`
· `say(text, { priority })` · `handleCue(cue)` (plays sound / haptic / speech per settings; silent when the page is
hidden; drops speech queued > 5 s).

### 8.6 View modules and responsibilities

| Module | Owns | UX |
|---|---|---|
| `views/ride.js` | `#/ride`; switches home ↔ live on recorder state; back guard; `?go=1` | §5.1–5.2 |
| `views/ride-home.js` | greeting, week card, today card, install card, bike card states | §5.1 |
| `views/ride-live.js` | live grid, pages, header, controls, paused sheet, lock, ride sheets | §5.2 |
| `views/detail.js` | summary (`?new=1`) and ride detail | §5.3–5.4 |
| `views/history.js` | month card, week groups, rows, backup / restore | §5.5 |
| `views/progress.js` | all Progress cards | §5.6 |
| `views/badges.js` (1.4) | `#/badges`: count, lead, a card per badge group (earned badges → their ride, the next one); Back from a badge's ride returns to the same place (4.17.0: the router's, `pagePlace()` / `putBack()` in app.js) | §5.6.1, §7.30 |
| `ui/badges.js` (1.4) | badge copy and models, the Progress Badges card, the summary's Badge header and cards | §5.4.1, §5.6, §7.30 |
| `views/year.js` (1.4) | the Progress year card (`yearCard()`), the `#/year` page, their pure models | §7.31 |
| `views/settings.js` | 2.1 (D39): the hub `#/settings` (nine rows, `hubSummaries()`) and its nine pages `?section=<key>` (`PAGE_LISTS`, the 1.x `section` / `open` aliases of `settingsRoute()`), their rows and value sheets (the rest sheet's typed time: `parseRestText()`); re-exports 13 of `ui/controls.js`'s exports under their 1.x names | §5.7, §7.40 |
| `ui/controls.js` (2.1) | the form controls: number stepper (`format`, `parse` with the stepper's limits and step, `inputmode`, `describedBy`; a parse message may carry params), segmented control, switch, choice cards, number field, field error (`show(key, params)`), `uid`, `debounced`, and the pure number helpers with `parseClockText()` (m:ss) | §4.4, §5.7 |
| `views/edit.js` (2.1) | `#/edit/<id>`: the strength editor (the page, Save, the leave question); its sheets in `ui/strength-editor.js`, My equipment in `ui/equipment-sheet.js`, your own exercises in `ui/my-exercise-sheet.js` (§8.8) | §5.15, §7.36.1 |
| `views/diagnostics.js` | diagnostics | §5.8 |
| `views/setup.js` (4.9; `views/onboarding.js` before) | the setup over the app (`open(ctx, { first })`, not a route; `ctx.openSetup()`) | §5.9, §7.81 |
| `ui/sheets.js` | shared sheets: goal, knob picker, explain, HR strap, bike not listed, connection, demo, ride menu, crash recovery | §5.1.6, §5.2.9, §5.11 |
| `ui/training-plan.js` | 1.3 (D22): the plan sheet and its row value (2.1: Workouts › Plans; 1.3–2.0: Settings › Goals › Training plan), Ride home's "Today's plan" card, the 'ride-saved' / 'ride-resumed' plan hooks | §5.1.1, §5.13, §7.26 |
| `ui/floating-pip.js` (1.5, D29) | the floating window: `floatSupported(win)`, `isFloating()`, `floatState()` → `{ active, starting, lastStop }`, `onFloatChange(fn)` → off, `startFloating(ctx, { win })` → Promise<bool> (inside a tap), `stopFloating(reason)` → bool, `floatingRow(ctx, { close })` → `{ row, sync, dispose }` (the ride menu's row) | §5.2.9, §7.33 |
| `ui/strings.js` | all copy | §9 |
| `ui/race.js` (1.4, D24) | race your past self: the ride's ghost and lead lines, the saved result, Ride home's chip / line / sheet, the live chip, the result card, "Race this ride" | §5.1.5, §5.2.4, §5.4.2, §7.28 |
| `ui/challenge.js` (1.4, D25) | the monthly challenge's Progress card, summary header and strip card (hooked from `views/progress.js` and `views/detail.js`) | §5.4.1, §5.6, §7.29 |
| `ui/scenic.js` (1.5, D30) | the Today card's "Video…" chip, the video sheet, the live Video page (with `ui/scenic-player.js`, the YouTube player) | §5.1.5–5.1.6, §5.2.11, §7.34 |

### 8.7 Ride picture (NEW 1.4, ARCHITECTURE §10 D28, UX §7.32)
```js
// js/ui/ride-picture-layout.js (pure)
pictureModel(ride, streams, { units = 'metric', now = Date.now() }) → {
  name: string,                       // ride display name (named, else format.rideName)
  when: string,                       // "Wed 25 Nov 2026 · 18:12" (DATE_LOCALE words + phone clock), '' without a start
  stats: [{ key, value, unit, label, est }],   // key: movingTime | distance | avgPower | avgHr | kcal, in that order;
                                      //   missing ones left out; strings as shown ("32:10", "15.42", "km", "Distance")
  highlight: { kind: 'pr'|'goal'|'week'|'streak'|'demo', icon: string|null, text: string, brand: boolean } | null,
  chart: { kind: 'power', columns: ({ watts, zone: number|null } | null)[], peak: number, zoned: boolean,
           legend: [{ zone, text }],                        // ≥ MIN_POWER_SAMPLES (60) s of power, POWER_COLUMNS (120)
           fallback: { kind: 'zones', … } | null }          // the zone bar, drawn when the line has no room
       | { kind: 'zones', zoneKind: 'power'|'hr', segments: [{ zone, share }], legend: [{ zone, text }] }
       | null,
  demo: boolean,                      // source 'sim'
  title: string,                      // share title (= name)
  fileName: string,                   // "momentum-ride-YYYY-MM-DD.png", local start date (today's without one)
}
pictureLayout(model, measure /* (text, { size, weight, tracking }) → px */) →
  { items: [ { kind: 'rect', x, y, w, h, r, fill /* colour | 'brand' */, stroke? }
           | { kind: 'bar', x, y, w, h, r, fill }   /* a column with rounded top */
           | { kind: 'text', text, x, y /* baseline */, size, weight, tracking, color, align: 'left'|'right' }
           | { kind: 'glow', x, y, r, color } | { kind: 'logo', x, y, size }
           | { kind: 'icon', name, x, y, size, color } ],
    boxes: { header, title, highlight?, stats, chart?, footer } }      // { x, y, w, h } in canvas px
fitText(text, measure, { maxWidth, max, min, step, maxLines, weight, tracking }) → { size, lines, fits }
wrapWords(text, measure, font, maxWidth) → string[]; ellipsize(text, measure, font, maxWidth) → string;
fitSize(widthAt, maxWidth, { max, min, step }) → number
pictureWhen(ms), pictureFileName(ms, now), pictureStats(ride, units), pictureHighlight(ride, units),
powerColumns(power, { count, zones }), zoneSegments(summary), pictureChart(ride, streams)
PICTURE = { width: 1080, height: 1350, margin: 72, ascent: .74, descent: .24 }; PICTURE_COLORS (the dark tokens of
UX §2.1); PICTURE_TYPE (sizes, weights, tracking); POWER_COLUMNS = 120; MIN_POWER_SAMPLES = 60

// js/ui/ride-picture.js (browser; nothing runs at import time)
shareRidePicture(ctx, ride, streams) → Promise<'shared'|'cancelled'|'downloaded'|'busy'>   // rejects if no picture
deliverPicture(blob, { fileName, title, nav, download, toast }) → Promise<'shared'|'cancelled'|'downloaded'>
renderPicture(model, doc) → HTMLCanvasElement; pictureBlob(canvas) → Promise<Blob /* image/png */>
```
Nothing new is stored: no setting, no ride or streams field, no kv key. `detail.js` imports `ride-picture.js` on the
tap (`import()`), never statically.

### 8.8 The editor, your own exercises and My equipment (NEW 2.1, ARCHITECTURE §10 D33, D34; UX §5.15, §7.36.1)
Browser modules over the pure model of §5.15 (nothing runs at import time); copy is the H5 block of `js/i18n/en.js`
(UX §9.22), styles `css/editor.css`, form controls `ui/controls.js`. `tests/editor-ui.test.mjs` tests the pure helpers
and reads the views' wiring from their sources.
```js
// js/ui/views/edit.js — #/edit/<id> (§8.1)
editRoute(id, query) → { isNew, id, format, from, add, key }   // id 'new' | 'sw-…' | 'st-…' (a copy of it); key:
                                                                 //   the address a parked draft belongs to
EDIT_GUARD_KEY = 'editGuard'                                     // the back guard's history-state key
// js/ui/strength-editor.js — the editor's sheets: each returns close() and answers through its callbacks
openFormatChooser(ctx, { value, onChoose, action: 'continue' | 'done', title })
openBlockMenu(ctx, { index, count, kind, onAction /* 'format' | 'duplicate' | 'up' | 'down' | 'delete' */, title,
  canDuplicate, canDelete })
openDoseSheet(ctx, { item, format, prev, onChange, onAction /* 'replace' | 'duplicate' | 'remove' */, getItem,
  exercise, name, rounds, equipment, units, weightStepKg, canDuplicate, onClose })      // a base sheet
openPicker(ctx, { format, onPick /* (exerciseId, exercise) */, exercises, equipment, onlyMine, onOnlyMine, title })
valueStepper(o) · countStepper(o) · timeStepper(o) · formatChoices(o)   // the block rows' compact steppers
formatKeys · bandWords · lastTimeValue · weightChoices · loadKind · BUILT_KEYS · say(line)   // pure; say → #sr-live
// js/ui/equipment-sheet.js — My equipment: kv 'library'.equipment through ctx.library.update(fn)
openEquipmentSheet(ctx, { onClose }) → close                     // a base sheet
equipmentRowValue(equipment) → '3 bands · 4 dumbbells' | 'Body weight only'   // Settings › Strength's row
WEIGHT_CHIPS · BAND_LABEL_MAX (20) · chipKg · weightChips · toggleWeight · setKind · setProp · hasProp · nextBandId
  · putBand · removeBand · restoreBand · freeColour            // pure rules
// js/ui/my-exercise-sheet.js — your own exercises: kv 'library'.exercises through exercises.validateOwnExercise
openMyExerciseSheet(ctx, { id, onSaved }) → close · openMyExercises(ctx) → close   // the list: a base sheet
LOOKS_LIKE · EQUIP_CHOICES · MYEX_LIMITS { exercises: 50, name: 40, tip: 80, tips: 3 } · looksLikeOptions
  · equipChoiceOf · newOwnId(now, taken) /* 'cx-…' */ · formOf · exerciseFromForm · workoutsUsing · namesValue
  · refreshCopies · filmedForm(form, found, { kept, tips }) · savedFields(x) · wordedForm(form, words, { kept }) · paceStep   // pure rules; 4.4
```
**2.0 modules that 2.1 changes:**
- `js/ui/workouts-model.js` (pure): `workoutEquipment(workout)` also returns `needs`, each exercise's choices —
  `[kind]` or `[kind, ...equipAlt]`; a choice adds no kind when the workout needs one of its kinds anyway, so
  Kettlebell 15 needs only a kettlebell. `missingEquipment()` and `workoutFits()` accept any of an exercise's choices,
  and a chair and a bench stand in for each other. `strengthRow(workout, { defaults, equipment })` also returns
  `needs` (its "needs dumbbells" tag) and `own`; `workoutsModel()` lists your strength workouts (kv
  `'library'.workouts`) first in My workouts. NEW: `equipmentAnswered(equipment)`, `ownedKinds(equipment)`,
  `exerciseFits(x, equipment)`, `workoutFits(eq, equipment)`, `needsTag(eq, equipment)` → `{ key: 'equipSheet.needs',
  params }` | null, `ownExerciseList(library)` (each read through `validateOwnExercise`).
- `js/ui/exercise-sheet.js`: `openExerciseSheet(ctx, id, { context, onClose, onAdd, onAddTo })` — `context` also
  `'picker'` and `'editor'`, and it decides the footer: the picker's primary Add to workout (`onAdd(id)`, the exercise
  shown, then the sheet closes) or the catalogue's Add to a workout… (`onAddTo(id)`); an own exercise (`cx-…`) is read
  through `validateOwnExercise`.
- `js/ui/views/workouts.js`: `NEW_STRENGTH = '#/edit/new?kind=strength'` and `onlyMineOn(ui, equipment)` ("Only what
  I have": the rider's choice on this phone, else on once My equipment says anything); the view's `openNew()` ([+]
  New: Strength workout or Bike workout) and `openAddTo(exId, { onDismiss })` (Add to a workout…: a new strength
  workout or one of yours, `#/edit/<id>?add=<exId>`; `onDismiss` when the sheet goes without a choice, so a
  deep-linked `?ex=` keeps its address until then).
- `js/ui/views/workout.js`: the top bar's ⋯ (your own: Edit, Duplicate, Delete with a 10 s Undo; a library workout:
  Copy to my workouts) and `historySettled(win)`.

Stored: nothing beyond kv `'library'` (workouts, exercises, equipment; §5.12) and the per-device `momentum.ui`
`onlyMine` (§1.6).

---

## 9. App wiring changes (`js/app.js`)
0. Request the Web Lock `momentum-main` (`ifAvailable: true`, held for the page life; UX §3.1). Not granted → render
   only the "open in another window" empty state with "Use here" (`steal: true`) and stop. Lock lost later (the
   promise rejects with `AbortError`) → flush the recorder snapshot, `bike.disconnect()`, `hrm.disconnect()`, render
   the same state. No `navigator.locks` → skip.
1. Load settings (v2 migration) → apply `--num-scale` → register SW → capture `beforeinstallprompt` / `appinstalled`
   into `ctx.install`.
2. Wire `hub 'info'` → `recorder.setCapabilities`; `hrm 'state'` → `recorder.setHrmConnected`; recorder
   `'state'` → `<html data-ride>`, `bike.setRetryForever(active)`, wake-lock policy (UX §7.11), lock suspension.
3. Recorder `'autostart'` → `router.go('#/ride')`; CueEngine fed from recorder `'sample'` and events, plus
   `cues.onTick(recorder.stats())` from the same 1 Hz timer that calls `recorder.tick()`; cues → toast +
   `feedback.handleCue` + `dom.announce`. On restore / Resume ride → `cues.restore(snapshot.cues)`.
4. Suppress auto-start while the setup, crash recovery or the summary route is open
   (`recorder.suppressAutoStart`).
5. Snapshots: every 10 s while active, and on pause, lap, level change, `visibilitychange` → hidden, `freeze`;
   stored as `{ ...recorder.snapshot(), cues: cues.state() }` (§3.5).
6. `'long-pause'` 60 → auto-finish (short-ride rule applied silently, UX §7.5).
7. Finish pipeline: `finish()` → `metrics.achievements` → save ride + streams → `kv 'lastFinished'` (300 s) → clear
   `activeRide` → `ctx.records` refresh → route `#/ride/<id>?new=1`; first save ever → `storage.persist()`.
8. On launch: crash-recovery dialog (before the setup) → the setup if `!onboarded` → silent `reconnectKnown`
   (getDevices, when available).
9. SW update offers are deferred while a ride is active (UX §5.10).
10. Records cache → `recorder.setRecords(bests)` at each ride start (null when fewer than 3 earlier non-demo rides).
11. `display.fullscreen` on → the live view calls `requestFullscreen()` inside the next tap on the ride screen (never
    from an auto-start, nor from a tap on a `data-chooser` control, which opens the Bluetooth chooser — 1.5: or
    floats the numbers, UX §7.33);
    `fullscreenchange` keeps the setting in sync (UX §7.11).
12. Auto-lock: while riding with `ride.autoLock` on, `dom.idleTimer(rideRoot, 10000, () => ctx.ui.lock.set(true))`;
    pausing suspends the lock, finishing clears it (UX §7.10).
13. Letting go (1.0.1, ARCHITECTURE §10 D13, UX §7.18): with no ride active, `realBike` and `hrm` (connected or
    reconnecting) get `disconnect({ reason })` once the page has been hidden with no ride (`hiddenSpell()`, from the
    hide or from a ride ending while hidden) for `backgroundGraceMs()` — 30 s on a computer
    (`TIMING.backgroundReleaseMs`), 3 min on a phone or tablet (`TIMING.phoneBackgroundReleaseMs`) — checked
    (`backgroundDue()`) on every bike and strap notification, connection change, tick, `resume` and
    `visibilitychange`, with one timer as the fallback; at once on `freeze`; and — computers only (`isComputer()`,
    client hints platform `Android` included) — after 3 min visible without use (`TIMING.idleReleaseMs`;
    `isUseEvent()`: tap, wheel, key other than a modifier alone; `isPedalUse()`: real-bike pedalling, never the
    simulator); never while a chooser or a connect runs (`releasePlan()`). Visible again / the next tap, click or key
    press on the visible page / a ride starting → one reconnect each without the chooser (`reconnectPlan()`), the bike
    with the quiet connect intent (no cue).
14. Training plans (1.3, ARCHITECTURE §10 D22, UX §7.26): `'ride-saved'` → `planRideSaved(ctx, ride)` of
    `js/ui/training-plan.js` — a non-demo ride with ≥ 90 % of a plan ride's workout marks its session done
    (`training.plan` replaced whole), moves the next ride's goal on through `setGoal` when it was that ride, and toasts;
    `'ride-resumed'` → `planRideResumed(ctx)` — the session of the ride "Resume ride" took back is not done until it is
    saved again, and a next ride's goal that the save had moved on goes back to it (`goals.ride` only, by
    `saveSettings`: the resumed ride is paused and keeps its own goal). Both inside `safe()`.
15. The next ride's goal (1.3, ARCHITECTURE §10 D20–D23): `saveSettings(patch)` with `goals.ride` while no ride is
    riding or paused also calls `recorder.setGoal(next.goals.ride)` (inside `safe()`), after `applySettings` and before
    the 'settings' event — a workout started by saving `goals.ride` wins over a goal a Today chip gave the recorder.
    The four 1.3 features each found this; the merge keeps one rule, `setsRideGoal(patch)` with no ride active
    (`idleGoalFollows`; `syncsNextGoal` and `patchSetsNextGoal` are the same rule under the names their tests use).

---

## 10. Manifest (`manifest.webmanifest`)
```json
{
  "id": "momentum",
  "name": "Momentum",
  "short_name": "Momentum",
  "description": "Your health in one app: rides and workouts, food, water, fasting, vitamins, weight and height.",
  "start_url": "./",
  "scope": "./",
  "display": "standalone",
  "launch_handler": { "client_mode": ["focus-existing", "auto"] },
  "background_color": "#0A0C10",
  "theme_color": "#0A0C10",
  "icons": [
    { "src": "assets/icons/icon-192.png", "sizes": "192x192", "type": "image/png", "purpose": "any" },
    { "src": "assets/icons/icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "any" },
    { "src": "assets/icons/icon-maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable" },
    { "src": "assets/icons/icon.svg", "sizes": "any", "type": "image/svg+xml", "purpose": "any" }
  ],
  "shortcuts": [
    { "name": "Start ride", "url": "./#/ride?go=1", "icons": [ { "src": "assets/icons/icon-192.png", "sizes": "192x192" } ] },
    { "name": "Add a glass of water", "short_name": "Add water", "url": "./#/do/water", "icons": [ … ] },
    { "name": "Start or end the fast", "short_name": "Fasting", "url": "./#/do/fasting", "icons": [ … ] },
    { "name": "Log your weight", "short_name": "Weigh-in", "url": "./#/do/weight", "icons": [ … ] },
    { "name": "Scan a food's barcode", "short_name": "Scan food", "url": "./#/do/scan", "icons": [ … ] },
    { "name": "Search Momentum", "short_name": "Search", "url": "./#/do/search", "icons": [ … ] }
  ]
}
```
(4.16: every shortcut's `icons` is the 192 px icon above. The action links `#/do/<action>` are the Android app's too,
ARCHITECTURE §11.7: the page does the action with its own stores; 4.17.1: in a browser the fast's only opens its page. A manifest is one language, English; Chrome shows
as many as its platform has room for, in this order.)
No `orientation` member (respect the phone's rotation lock). `launch_handler` (2.3.3, PLAN §7.3): a share link
tapped while Momentum is installed and open goes to the open window through `window.launchQueue` (no reload, the bike
stays connected); a window without the Web Lock posts it on `BroadcastChannel('momentum-share')` to the holder
(`js/core/share-handoff.js`). The colours stay `#0A0C10` in both themes (1.2, D18):
the manifest is static and only paints the installed splash; the page sets its own theme-color (UX §7.23). Service-worker cache prefix `momentum-shell-`; the
install (1.0.1) fetches each precached file as `<file>?v=<VERSION>` with `cache: 'reload'` and stores it under the
plain URL (lookups ignore the query), so `VERSION` must change with every deploy; since 1.2 it reads each download
to the end as it arrives (a `clone()` drained with `arrayBuffer()`), because unread bodies held their connections
and the install hung over HTTP/1.1 (6 connections per host; GitHub Pages' HTTP/2 hid it); an empty body is a failed
download, also with "200 OK" (4.3.1), and a file that did not arrive whole is asked for again, that file alone, after 1,
4 and 10 s as `<file>?v=<VERSION>&again=<n>` (4.3.2; a CDN keeps a bad answer per URL) before the install fails and the
version that is there stays; since 4.17.1 `sw.js` carries a hash of every file (`HASHES`, written by
`node tools/release/hashes.mjs`, checked by `npm test`): a file whose content is the same in an older `momentum-shell-*` cache is
copied from there and only the others are downloaded, a file that is not the one of this version counts as not arrived, and
good downloads wait in `momentum-shell-part` for the next try (deleted once the version is complete, and by `activate`). Files
under `config/` have no hash and are always downloaded; on `localhost`, and when anything in this fails, everything is; the `activate` step deletes
**only** caches whose name starts with `momentum-shell-` and is not the current version (on a shared origin such as
`<user>.github.io` other apps' caches live next to ours).

---

## 11. Unit tests to add
- `settings`: v1 → v2 migration, clamping table §1.2 (incl. booleans, birth-year range, name length).
- `metrics`: power-model vectors §4.2, recipe vectors (incl. Zone 1 with lowW 0 and the 3-rpm feasibility rule),
  zone tracker hysteresis, `targetBand` (Z1 low = 0), `goalProgress`,
  `weekProgress` (ISO week across a DST change), `streak` (grace until midnight), `eftp`, `rpeLoad`,
  `trainingLoad` (k = 1 − e^(−1/τ), TSB from yesterday), `formLabel` edges, `records` (demo excluded, ties),
  `achievements` priority, `insights` codes, `largestRemainder`.
- `recorder`: auto-start back-fill and first-notification ignore, auto-pause rollback of 3 samples with
  `movingSec` never decreasing between two `stats()` calls, `pauseKind` short → sheet at 10 s, auto-resume, manual
  nudge, lock-out clearing after 10 s, long-pause events, live PR once per window, `setGoal` zone change resets
  on-target, `hrSeenThisRide`, snapshot round-trip.
- `slots`, `sources`, `cues` (rate limits, delayed vs dropped coach cues, silent short stops, halfway skipped on
  short goals, state / restore), `strings` (every key used by views exists; `.one` plural selection).
- BLE: heart rate 0 / out-of-range dropped, 0x180D precedence, the 20 s connect budget with 3 fast retries,
  `lastErrorCode` set by failed reconnect attempts.
- Letting go (D13, `tests/release.test.mjs`): `isComputer` (client-hint platform included), the background grace
  (`backgroundGraceMs`, `hiddenSpell`, `backgroundDue`: phone 2 min held / 3 min released, computer 30 s, a ride
  ending while hidden), `isUseEvent` / `isPedalUse`, `releasePlan` / `reconnectPlan` for every state, reason and
  trigger (rides, demo, chooser open, strap), `disconnect({ reason })` keeping `canReconnect` and naming the reason
  in the log, `disconnect(null)` and other arguments as the plain disconnect, `reconnect()` without the chooser
  afterwards and without a cue, the honest card (never "asleep" after a release), the home card's idle line.
- Light theme (D18, `tests/theme.test.mjs`): `display.theme` defaults, validation, patching and the backup round trip;
  `resolveTheme`; the light token block defines every colour, elevation and wash token of the dark `:root` (both blocks
  verbatim in UX §2.1 / §2.1.1); the light contrast pairs computed from the CSS (text ≥ 4.5:1, parts ≥ 3:1, UX §2.3.1
  digit for digit); `index.html`'s inline theme script in a sandbox (every mirror value, no storage, no matchMedia).
- Training plans (D22, `tests/plans.test.mjs`): every built-in plan's rides validate as plan workouts (4–8 weeks of 3
  rides, ids, names), the calendar (first day, chosen days, plan weeks, DST weeks in Berlin and New York), today's ride
  (carry-over, riding early, done / skipped, one plan ride a day, the end), completion (90 %, demo rides and other
  workouts ignored, a ride recorded by the recorder rig), the next ride's goal moving on, the app hooks and the actions
  on a fake ctx (Undo, Stop), the card, row and sheet helpers, the copy in UX §9.17 and the wiring.
- Race your past self (D24, `tests/ghost.test.mjs`): moving tracks (the summary's moving seconds), ahead / behind and
  the time gap, a crossing and the lead lines (margin, first minute, once a minute), the ghost ending first, pauses,
  imperial, a ghost without a distance stream, a deleted or demo ghost, best-over-distance selection and the line, the
  stored result and its copy; `goals.race` validation in `tests/settings.test.mjs`; the lifecycle of `js/ui/race.js`
  (armed at the ride's start, cleared by a save or a discard, back with Undo and "Resume ride" — none for a ride that
  had none, no second end toast or lead line, none after a reload — a race chosen meanwhile kept, the crash-recovery
  save and Discard, a deleted ghost) in `tests/race.test.mjs`; the chip's CSS (no clipped descenders, the end's
  context rule) in `tests/ghost.test.mjs`.
- Monthly challenge (D25, `tests/challenge.test.mjs`, time zone pinned to Berlin): local month boundaries around
  midnight and the DST changes, `daysLeft`, `roundGold` steps and boundaries (no float bump), the targets (silver /
  bronze rounding, distinct levels for every base, the starter levels), 4.0.2: every kind's minutes, the same as the
  weekly goal's, months before the first activity, demos, past months, an activity crossing one or two levels (and later
  ones, other months and demos never counting before it), the Progress card's copy, the numbers as shown (rounded down,
  never a level early), the summary header's priority, the strip's order and every kind's page, the copy in UX §9 and
  the hooks.
- Badges (D26, `tests/badges.test.mjs`): the thresholds; the ride that crossed each badge and its date (rides,
  distance metric and imperial, time, longest ride with several badges at once, streak days with rides summed and the
  DST change); the streak runs against `metrics.streak()` / `records()` on random histories; demo rides, no rides and
  junk input; the next badge (the current streak's grace) and the latest; the names, progress lines, numbers and dates;
  the page, Progress-card and summary models; Back from a badge's ride returning to the same place on the page
  (4.17.0: the router's, `tests/b-shell-4-17-0.test.mjs`); the route, the Progress and summary hooks, the precache, the icons, the CSS block (tokens only) and
  the §9.9.1 copy.
- Year in review (D27, `tests/year-review.test.mjs`): year boundaries in local time (DST, 31 Dec 23:59 / 1 Jan
  00:00), months, totals = rideTotals, an empty year, demo rides, imperial, ties (best month, longest ride, streak),
  the streak inside the year (New Year split), `cardYear` in and after January, titles, grouping, dates, the card and
  page models, the page on a minimal DOM (no stray text where the demo note is missing, the chips kept in place), the
  chart scale and scrub, the `#/year` route and the Progress / precache hooks.
- Ride picture (D28, `tests/ride-picture.test.mjs`): `pictureModel` and its parts (numbers in both unit systems, the
  est. rule, left-out numbers, the highlight and the demo mark, power columns, zone segments and legends, the file name,
  never the profile name), text fitting, the layout (inside the frame and margins, blocks in order, columns that never
  overlap, a chart on every ride that has one — the zone bar standing in when a two-line name over a highlight leaves
  the power line no room), the palette against `css/app.css` and its contrast as UX §7.32 prints it, `deliverPicture`
  (share, cancel, failure, download), the copy and the entry points.
- Colour-blind zone colours (D31, `tests/zones.test.mjs`): `display.zoneColors` defaults, validation, patching and the
  backup round trip; both "cb" blocks of `css/app.css` name every `--pz*` / `--hz*` token (with matching `-rgb` and
  `-on`) and `--c-no-zone`, HR zones reuse the power fills, the `--zone-on` mapping and the outlined inner pill, section
  1c verbatim in UX §7.35; CIEDE2000 (Sharma's test data) and the dichromacy simulations (Machado 2009; Viénot 1999 /
  Brettel 1997); every pair of neighbouring zones, and no zone next to each zone (also along real `zmixModel` strips),
  ≥ 15 ΔE00 apart for protanopia, deuteranopia and tritanopia in both themes, the §2.3 contrast rules, UX §7.35's
  tables digit for digit; the app.js / charts.js / Settings wiring.
- Scenic video rides (D30, `tests/scenic.test.mjs`): `parseVideoLink` (every link form, a link inside brackets / quotes
  / before a full stop, `embed/videoseries`, the two errors), `isVideoId`,
  `settings.scenic` defaults / validation / patching / backup round trip, the recent list helpers, the video speed in
  both units, `snapRate` (nearest, ends, ties, hysteresis), `RateGovernor` (2 s), `pedalling` / `shouldPlay`,
  `videoVolume`, `statusOf`, `ScenicController` (play at the speed's rate, pause at once on a stop or a tap's pause,
  play again on pedalling during an automatic pause, commands re-sent after 2 s, no room for the player, sound and
  ducking), `hudMetrics`, `errorKind` / `messageFor`, the YouTube loader and player wrapper with fakes (`title(id)` of
  the asked video only), the video sheet on DOM fakes (a pick and No video close the sheet before they save, Remove,
  the link messages, the speed in both units), the copy (UX §9.19 word for word) and the wiring (hooks, precache, docs,
  the CSS block, focus after the sheet and after a rebuilt live view, the player's 30 s ready timeout).
- Customise ride screen (D14, `tests/customise.test.mjs`): `assignSlots` with layouts (chosen metrics, unavailable
  ones falling back, never a repeat, null layout = the 1.0.0 result for every source / capability / primary),
  `validateLayout` and `display.primary` time / distance, `patchSettings` replacing the layout whole, the backup round
  trip, `swapLayout` and the editor's `layoutOptions` / `layoutAfterPick` / `layoutBike`, `makeBigPatch`, the new
  heroes and tiles (`heroValue`, `tileValue`) and the landscape cells (`landscapeCells`).
- Floating numbers (1.5, D29, `tests/floating.test.mjs`): `floatSupport`, the menu row, `floatOrder` for every big
  number, `floatCells` (formats, units, imperial, est., zones, paused / stale / missing tones), the frame key, the
  layout, `fitSize`, the redraw rules, the palette from the dark `:root` tokens, `drawFloat` on a recording 2D context,
  and `js/ui/floating-pip.js` on fake browser globals (the start, redraws from samples and notifications without
  timers, the four ways it stops, a refused request, unsupported browsers, a start called off), plus copy and wiring.

# Bike app — architecture & module contracts

A plain HTML/CSS/JavaScript Progressive Web App that connects to a BLE exercise bike with
Web Bluetooth (Chrome on Android), shows live stats, records rides and keeps everything in
IndexedDB on the phone. **No frameworks, no build step, no dependencies, no backend.**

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
  paths **with** the `.js` extension. No bare imports, no CDN code.
- All URLs relative (`./`), so the app works under a sub-path (e.g. GitHub Pages
  `https://<user>.github.io/<repo>/`).
- **Pure modules** (`js/core/*`, `js/ble/protocols/*`, `js/ble/uuids.js`, `js/ble/sim.js`,
  `js/ride/*`, `js/data/export.js`) must not touch `window`, `document`, `navigator`,
  `indexedDB`, `localStorage` at import time or inside their logic (inject clocks/timers when
  needed). They are unit-tested in Node 24 with `node --test tests/`.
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
assets/icons/           icon-192.png, icon-512.png, icon-maskable-512.png, icon.svg
css/app.css             design tokens + components + view styles (sectioned)
js/app.js               bootstrap & wiring (context, router, timers, wake lock, SW, recovery)
js/core/emitter.js      tiny event emitter
js/core/format.js       number/time/unit formatting (pure)
js/core/settings.js     default settings, deep-merge, validation (pure)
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
js/ride/recorder.js     RideRecorder state machine, 1 Hz sampling, auto start/pause, laps
js/ride/metrics.js      all stats math (pure)
js/data/db.js           IndexedDB persistence
js/data/export.js       TCX / CSV / JSON backup builders (pure)
js/ui/dom.js            h() element builder, toast, confirm dialog, bottom sheet, hold-button
js/ui/charts.js         canvas charts (time series, bars, power curve, sparkline, ring)
js/ui/feedback.js       beeps (Web Audio), vibration, speech
js/ui/views/*.js        ride, history, detail, progress, settings, diagnostics, onboarding
tests/*.test.mjs        node:test unit tests
tools/serve.mjs         local static server (node tools/serve.mjs 5173)
docs/                   ARCHITECTURE.md (this), UX_SPEC.md, PROTOCOLS.md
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
 *   rr?: number[] }} Reading */                                // RR intervals in ms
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
  getLog()                        // diagnostics ring buffer (max 500): { at, kind: 'info'|'rx'|'tx'|'error', text, uuid?, hex? }
  getGattTree()                   // [{ uuid, name, characteristics: [{ uuid, name, properties: string[] }] }]
}
// events: 'state' (state string), 'data' (Reading), 'info' ({info, capabilities}),
//         'log' (entry), 'machine-status' ({ code, name, ... } from FTMS 0x2ADA), 'error' (message)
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
//         'autostart', 'autopause', 'autoresume'
```
Rules:
- Staleness: a bike field not refreshed for 3 s → power/cadence/speed read as 0; HR null after 5 s.
- Auto-start (setting): idle + bike connected + cadence > 0 or power > 0 → `start()`.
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
Streams live in a separate `streams` store (key = ride id) so the history list never loads them.

### `js/data/db.js`
```js
openDb()                                   // DB 'momentum-bike' (§10 D3), version 1, stores: rides, streams, kv
rides.put(ride), rides.get(id), rides.list() /* newest first, no streams */, rides.delete(id) /* + streams */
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
  after finishing), `#/progress`, `#/settings`, `#/diagnostics`.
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
  feedback,               // { beep(kind), vibrate(pattern), say(text) }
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
7. First launch (`!settings.onboarded`) → onboarding overlay.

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
  the decimal separator (`js/core/format.js`); dates/times use `Intl` with the device locale.
- **D11 Partial readings.** See §5: notifications are emitted immediately; no More-Data merging.
- **D12 Tests.** `npm test` stays green. Every pure module has unit tests, including the vectors in
  `CONTRACT_CHANGES.md` §4.2 and research BRIEF §4.14 items 1–5, 8 (GE 0.22: 720 kJ → 782 kcal), 12.

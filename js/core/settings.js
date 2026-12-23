// Settings v2: frozen defaults, validation + v1 → v2 migration (mergeSettings), ride-goal validation, the
// derived profile helpers (effective FTP / max HR), the theme resolution (1.2), the scenic video settings (1.5) and
// the strength workout options (2.0: `strength`, `display.figures`; additive, SETTINGS_VERSION stays 2, PLAN §3.8) and
// the strength-days goal (2.1: `goals.strengthDays`, additive too). Weight control (UX §7.68, ARCHITECTURE §10 D54):
// the date of birth (`profile.birthDate`; `birthYear` follows it), `profile.lifestyle`, `goals.weight` and
// `goals.weighIn` — additive as well; ageOn() is the one age rule.
// Pure: no DOM, no storage — app.js persists the object through js/data/db.js (kv 'settings').
// Rules: docs/CONTRACT_CHANGES.md §1 (defaults, validation table, goal shape, migration, helpers) and
// docs/ARCHITECTURE.md §10 D1 (provisional FTP). mergeSettings() never throws and never returns NaN.

import { KM_PER_MI } from './format.js';
import { cleanLapRule } from './lap-rule.js';   // 2.14.1 the next ride's own laps (settings.ride.lapNext)
import { WORKOUT_LIMITS, validateWorkout, workoutSec } from './workouts.js';
import { HEALTH_DEFAULTS, validateHealth } from './health-settings.js';   // 4.0 (D59): the health trackers
import { TOUR_DEFAULTS, validateTour } from './tour-settings.js';   // 4.10 (D74): the walkthrough
import {
  DEFAULT_PAGES, HIDDEN_TILE, NOTE_DEFAULT, WIDGET_DEFAULT, cleanRemindText, validateFloat, validateNotify,
  validatePages, validateTileStart, validateWidget,
} from './screen-config.js';   // 3.15 (D58): what the ride screen's pages, notifications, widget and floating numbers show
import { validateShortcuts } from './app-links.js';   // 4.16: the Android app's shortcuts

/** Schema version written by mergeSettings(). */
export const SETTINGS_VERSION = 2;

/** W/kg behind the provisional FTP used while `profile.ftp` is null (§10 D1: 75 kg → 150 W). */
export const PROVISIONAL_FTP_WKG = 2.0;

const M_PER_MI = KM_PER_MI * 1000;
const EPS = 1e-6;
const NUM_SCALE = { s: 0.9, m: 1, l: 1.1 };

/**
 * @typedef {{ type: 'free'|'time'|'distance'|'kcal'|'zone'|'workout',
 *   value: number|null,   // time & zone: seconds of moving time; distance: metres; kcal: kcal; workout: its total
 *                         // seconds; free: null
 *   zone: 1|2|3|4|5|null, // only for type 'zone'
 *   by?: 'hr',            // 2.11.0: a zone goal in heart-rate zones (left out: power zones)
 *   workout?: import('./workouts.js').Workout,  // only for type 'workout' (1.3, UX §7.24, ARCHITECTURE §10 D20)
 * }} RideGoal
 * @typedef {object} Settings  the v2 shape of DEFAULT_SETTINGS (CONTRACT_CHANGES §1.1)
 */

/** Defaults (CONTRACT_CHANGES §1.1). Deep-frozen: use mergeSettings() or deepClone() for a mutable copy. */
export const DEFAULT_SETTINGS = deepFreeze({
  version: 2,
  onboarded: false,
  profileSkipped: false,
  units: 'metric',
  // 2.2 (UX §7.41): the UI language — 'auto' follows the phone (French or German, else English); mirrored into
  // localStorage `momentum.lang` by js/app.js for the next launch's first paint (js/i18n/locale.js)
  language: 'auto',
  // 2.3.1 (PLAN §1.4 H3): bike false = Momentum for workouts only (no Ride tab, no bike connection at launch);
  // 3.2 (D48): every kind of activity — off hides it on Train and in the pickers (the history keeps it)
  activities: { bike: true, outdoor: true, machines: true, strength: true, stretch: true, mobility: true, yoga: true, pilates: true },
  profile: {
    name: '', weightKg: 75, heightCm: 175, birthYear: null, sex: null,
    ftp: null, ftpSource: null, ftpSetAt: null,
    maxHr: null, restHr: null, hrZoneMethod: 'max',
    // weight control (D54): the date of birth 'YYYY-MM-DD' (null: only the year is known, or nothing; a 1.x–3.x
    // birthYear is never given a day), and the everyday activity behind the daily energy estimate
    birthDate: null, lifestyle: 'sit',
    heightSet: false,   // 4.0 (D60): the rider gave the height; setup never asks for it, so the default says nothing
  },
  goals: {
    weeklyMinutes: 150, ride: { type: 'free', value: null, zone: null },
    reminders: { days: [], time: '18:00' },        // ride reminders last sent to a calendar (UX §7.21, §10 D17)
    race: null,                                    // 1.4 race your past self: { rideId, distanceM } (UX §7.28, D24)
    strengthDays: 2,                               // 2.1 strength days a week, 0–7, 0 = off (PLAN §3.8, D38)
    // 2.4.0 My week: Monday first, each day null or an item; 2.4.1 moves it once into a plan of kv 'library'.plans
    // (js/core/my-plans.js weekToPlan) and clears it
    week: [null, null, null, null, null, null, null],
    // weight control (D54): the goal weight (null, or validateWeightGoal's shape) and the weigh-in reminder last sent
    // to a calendar (as `reminders`)
    weight: null,
    weighIn: { days: [], time: '07:30' },
    remindText: '',   // 3.15 (D58): the workout reminder's own words ('' = "Time to move")
  },
  // 2.10.0: lapRace 'off' | 'last' | 'fastest' — the lap in progress races the last or the fastest lap of the ride
  // 3.14.1 (D56): how pedalling starts a ride — autoStartMode 'ask' | 'tap' | 'start', after autoStartSec pedalling
  // seconds; 'ask' starts by itself autoStartWaitSec later (autoStartPlan)
  ride: { autoStart: true, autoStartMode: 'ask', autoStartSec: 4, autoStartWaitSec: 6, autoPause: true, autoLapKm: 0,
    autoLapMin: 0, autoLock: false, lapRace: 'off', lapNext: null, raceView: 'track' },
  // 1.3 guided workouts (UX §7.24): beat — the optional pedalling beat at a step's target cadence (the workout panel)
  feedback: { sounds: true, haptics: true, voice: false, voiceEvery: '5min', beat: false },
  // 1.1 interval alerts (ARCHITECTURE §10 D15): distanceM null = 1 km (1 mi in imperial) until the rider picks one
  // 2.10.0: timeLap / distanceLap — that alert also starts a new lap
  alerts: { timeOn: false, timeMin: 10, distanceOn: false, distanceM: null, screen: true, sound: true, voice: false,
    vibrate: true, notify: false, timeLap: false, distanceLap: false, hrOn: false, hrBpm: 160 },   // 2.11.0: hrOn, hrBpm
  // 1.2 (ARCHITECTURE §10 D18): theme 'dark' | 'light' | 'system' (follows the phone); it replaces 1.1's top-level
  // `theme`, which could only be 'dark'. 1.5 (D31): zoneColors 'standard' | 'cb' (the colour-blind zone palette).
  // 2.0 (D37): figures 'animated' | 'still' — the exercise pictures (still: start and end side by side)
  // 4.22 (D87): figureLook 'person' | 'simple' — who shows an exercise: the person in clips, or the simple figure
  // 3.15 (D58, js/core/screen-config.js): tileStart — how each Main tile that averages starts a ride; pages — the
  // pages after Main and their numbers; float — the floating numbers (null: automatic); notify — the numbers in the
  // phone's notifications; widget — the Android home-screen widget's parts; 4.16 shortcuts — the app icon's
  // shortcuts (js/core/app-links.js; null: the default)
  display: { keepAwake: true, primary: 'power', numberSize: 'm', fullscreen: false, layout: null, theme: 'dark',
    zoneColors: 'standard', figures: 'animated', figureLook: 'person', accent: 'sunset',   // 3.7 accent: Settings › Appearance (D53)
    tileStart: {}, pages: DEFAULT_PAGES, float: null, notify: NOTE_DEFAULT, widget: WIDGET_DEFAULT, shortcuts: null },
  bike: {
    lastId: null, lastName: null, levels: 16, level: 8,
    powerSource: 'auto', powerCalibration: 100, speedSource: 'bike', calorieSource: 'power',
    wheelMm: 2105, demo: false,
  },
  hrm: { lastId: null, lastName: null },
  data: { lastBackupAt: null, ftpDismissedW: null },
  // 1.3 workouts (ARCHITECTURE §10 D20): your own workouts (≤ 30, validateWorkout) and the training plan you follow
  // (null, or validatePlanState: which plan, from when, on which days, which sessions are done or skipped)
  training: { custom: [], plan: null },
  // 1.5 scenic video rides (UX §7.34, ARCHITECTURE §10 D30): the YouTube video of the next ride (null = none), the
  // last five videos used ({ id, title }, newest first) and the video speed: the km/h at which it plays at 1×
  scenic: { videoId: null, recent: [], refKmh: 25 },
  // 2.0 strength workouts (PLAN §3.8, §2-A #29, #52; ARCHITECTURE §10 D35): the get-ready countdown (s), whether
  // timed sets and rests move on by themselves, whether a rep set waits for Done ('tap') or ends after about the time
  // its reps take ('auto'), the default rests of a new item (s; used from 2.1) and the editor's weight step (kg,
  // shown as 1 · 2.5 · 5 lb in imperial; used from 2.1)
  // 3.6: adjustSec — the seconds the player's − and + take off or give to a rest or a timed set
  strength: { prepSec: 10, autoNext: true, repSets: 'tap', restSetSec: 60, restMoveSec: 90, weightStep: 1, switchSec: 5,
    adjustSec: 15 },
  // 4.0 the health trackers (ARCHITECTURE §10 D59): the Today page's tiles and one value per tracker
  // (js/core/health-settings.js and each tracker's *-settings.js)
  health: HEALTH_DEFAULTS,
  tour: TOUR_DEFAULTS,   // 4.10 (D74): the walkthrough
});

/** Numeric ranges of CONTRACT_CHANGES §1.2 (also meant for the Settings / onboarding steppers). */
export const LIMITS = deepFreeze({
  weightKg: { min: 30, max: 250 },
  heightCm: { min: 120, max: 230 },
  age: { min: 10, max: 100 },                      // birthYear range = nowYear − 100 … nowYear − 10
  ftp: { min: 50, max: 600 },                      // also data.ftpDismissedW
  maxHr: { min: 120, max: 230 },
  restHr: { min: 30, max: 100 },
  weeklyMinutes: { min: 30, max: 1200, step: 10 },
  strengthDays: { min: 0, max: 7 },                // 2.1 goals.strengthDays: whole days a week, 0 = off
  levels: { min: 4, max: 32 },
  powerCalibration: { min: 50, max: 200, step: 5 },
  nameLength: 30,
  deviceStringLength: 128,
  autoLapMin: [0, 5, 10],
  autoLapKm: [0, 5, 10, 8.04672, 16.09344],        // 5 / 10 km or 5 / 10 mi
  // Settings › Alerts (1.1, D15): the steppers; the distance is stored in metres (0.5 km … 100 km)
  alertTimeMin: { min: 1, max: 120, step: 1 },
  alertHrBpm: { min: 100, max: 220, step: 1 },   // 2.11.0: "Heart rate above" (settings.alerts.hrBpm)
  alertDistanceKm: { min: 0.5, max: 100, step: 0.5 },
  alertDistanceMi: { min: 0.5, max: 60, step: 0.5 },
  alertDistanceM: { min: 500, max: 100000 },
  raceDistanceM: { min: 1000, max: 100000 },      // 1.4 goals.race.distanceM (the sheet offers 5 km … 30 mi)
  // 2.0 strength (PLAN §3.8): the default rests, 0:00–5:00 in 15 s steps (an item's own rest may go to 10:00)
  restSetSec: { min: 0, max: 300, step: 15 },
  adjustSec: { min: 1, max: 60, step: 1 },          // 3.6 strength.adjustSec: the player's − and + (s)
  waistCm: { min: 40, max: 200 },                  // weight control (D54): a waist measurement
  // 4.7 (D70): the tape measure's other places
  chestCm: { min: 50, max: 200 },
  armCm: { min: 12, max: 80 },
  hipsCm: { min: 50, max: 200 },
  thighCm: { min: 25, max: 120 },
  calfCm: { min: 15, max: 80 },
  neckCm: { min: 20, max: 80 },
  weightRateKg: { min: 0.1, max: 1.5 },            // weight control: a goal's pace, kg a week
  restMoveSec: { min: 0, max: 300, step: 15 },
  // 3.14.1 (D56) Settings › Bike rides › Start automatically when I pedal: whole seconds of pedalling before the question
  // (or the start), and the time to answer before it starts by itself
  autoStartSec: { min: 2, max: 30, step: 1 },
  autoStartWaitSec: { min: 3, max: 30, step: 1 },
});

/** Ride-goal ranges (CONTRACT_CHANGES §1.3). Distance counts whole km or mi (the rider's units). */
export const GOAL_LIMITS = deepFreeze({
  time: { min: 300, max: 14400, step: 300 },
  distance: { min: 1, max: 200, step: 1 },
  kcal: { min: 50, max: 2000, step: 50 },
  zone: { min: 600, max: 7200, step: 300, default: 1800 },
  zones: [1, 2, 3, 4, 5],
});

/** Allowed values of every enum setting (CONTRACT_CHANGES §1.2). */
export const OPTIONS = deepFreeze({
  units: ['metric', 'imperial'],
  language: ['auto', 'en', 'fr', 'de'],            // language (2.2), in Settings order after the phone's
  theme: ['dark', 'light', 'system'],              // display.theme (1.2, D18), in Settings order
  zoneColors: ['standard', 'cb'],                  // display.zoneColors (1.5, D31): Standard · Colour-blind friendly
  accent: ['sunset', 'ocean', 'violet', 'mint', 'lime', 'graphite'],   // display.accent (3.7, D53), in Settings order
  sex: ['male', 'female'],
  lifestyle: ['sit', 'mixed', 'feet'],             // profile.lifestyle (D54): mostly sitting · some · on your feet
  weightGoalBy: ['date', 'rate'],                  // goals.weight.by (D54): by a date, or at a pace
  ftpSource: ['user', 'suggested'],
  hrZoneMethod: ['max', 'hrr'],
  goalType: ['free', 'time', 'distance', 'kcal', 'zone', 'workout'],
  // goals.reminders.days (UX §7.21): RFC 5545 BYDAY codes, Monday first — the order stored, shown and written
  reminderDays: ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'],
  voiceEvery: ['km', '5min', 'lap'],
  primary: ['power', 'cadence', 'hr', 'speed', 'time', 'distance'],
  // display.layout (ARCHITECTURE §10 D14): what each slot of the live Main page may hold, in picker order
  layoutHero: ['heartRate', 'time', 'distance', 'speed', 'cadence', 'power'],
  layoutTile: ['heartRate', 'avgHeartRate', 'distance', 'time', 'speed', 'avgSpeed', 'cadence', 'level', 'power',
    'avgPower', 'kcal'],
  numberSize: ['s', 'm', 'l'],
  powerSource: ['auto', 'estimate', 'bike'],
  speedSource: ['bike', 'power'],
  calorieSource: ['power', 'hr', 'bike'],
  // 2.0 strength workouts (PLAN §3.8), in the order the workout options sheet shows them
  prepSec: [0, 5, 10, 15],                         // strength.prepSec: Off · 5 · 10 · 15 s
  switchSec: [5, 10, 15, 20],                      // 3.4 strength.switchSec: the pause between two sides
  repSets: ['tap', 'auto'],                        // strength.repSets: Wait for Done · End on their own
  weightStep: [0.5, 1, 2.5],                       // strength.weightStep, stored in kg…
  weightStepLb: [1, 2.5, 5],                       // …and what imperial shows for each, index for index
  figures: ['animated', 'still'],                  // display.figures: Moving · Still
  figureLook: ['person', 'simple'],                // 4.22 display.figureLook: Person · Simple figure (D87)
  // 2.4 goals.week (My week, UX §7.46): a strength workout, a ride goal (minutes) or a bike workout
  weekItem: ['strength', 'ride', 'bike'],
});

/** Slots of the live Main page (UX §5.2.3): the hero, two medium tiles, three small tiles. */
export const LAYOUT_SLOTS = Object.freeze(['hero', 'b1', 'b2', 's1', 's2', 's3']);

// ---- merge, validate, migrate ------------------------------------------------------------

/**
 * Validate stored settings against the v2 schema: merge onto the defaults, drop unknown keys, clamp or
 * reset invalid values (CONTRACT_CHANGES §1.2) and migrate v1 objects (§1.4). A value of the wrong type
 * takes the default. Never throws.
 * @param {unknown} saved stored settings in any shape (null / garbage → defaults)
 * @param {{ nowYear?: number }} [opts] nowYear: year for the birth-year range (default: the current year)
 * @returns {Settings} a fresh, mutable object
 */
export function mergeSettings(saved, opts) {
  try {
    return buildSettings(asObject(saved), validYear(opts?.nowYear));
  } catch {
    return deepClone(DEFAULT_SETTINGS);
  }
}

/**
 * Apply a partial update (what `ctx.saveSettings(patch)` needs) and re-validate. Plain objects merge key by
 * key, anything else replaces; `goals.ride` (a RideGoal is one value) and `goals.race` (1.4) are replaced whole.
 * Never throws.
 * @param {unknown} current current settings
 * @param {unknown} patch e.g. `{ profile: { ftp: 186, ftpSource: 'suggested', ftpSetAt: now } }`
 * @param {{ nowYear?: number }} [opts]
 * @returns {Settings}
 */
export function patchSettings(current, patch, opts) {
  try {
    const p = asObject(patch);
    const merged = mergeDeep(deepClone(asObject(current)), p);
    if (isPlainObject(p.goals) && Object.hasOwn(p.goals, 'ride')) merged.goals.ride = deepClone(p.goals.ride);
    if (isPlainObject(p.goals) && Object.hasOwn(p.goals, 'race')) merged.goals.race = deepClone(p.goals.race);
    if (isPlainObject(p.goals) && Object.hasOwn(p.goals, 'weight')) merged.goals.weight = deepClone(p.goals.weight);
    if (isPlainObject(p.ride) && Object.hasOwn(p.ride, 'lapNext')) merged.ride.lapNext = deepClone(p.ride.lapNext);   // one value
    if (isPlainObject(p.display) && Object.hasOwn(p.display, 'layout')) {
      merged.display.layout = deepClone(p.display.layout);   // a layout is one value, replaced whole
    }
    for (const key of ['tileStart', 'pages']) {   // 3.15 (D58): one value each, replaced whole
      if (isPlainObject(p.display) && Object.hasOwn(p.display, key)) merged.display[key] = deepClone(p.display[key]);
    }
    if (isPlainObject(p.training) && Object.hasOwn(p.training, 'plan')) {
      merged.training.plan = deepClone(p.training.plan);     // a plan state is one value, replaced whole
    }
    return mergeSettings(merged, opts);
  } catch {
    return mergeSettings(current, opts);
  }
}

function buildSettings(src, nowYear) {
  const D = DEFAULT_SETTINGS;
  const units = oneOf(src.units, OPTIONS.units, D.units);
  return {
    version: SETTINGS_VERSION,
    onboarded: bool(src.onboarded, D.onboarded),
    profileSkipped: bool(src.profileSkipped, D.profileSkipped),
    units,
    language: oneOf(src.language, OPTIONS.language, D.language),
    activities: Object.fromEntries(ACTIVITY_KINDS.map((k) => [k, bool(asObject(src.activities)[k], D.activities[k])])),
    profile: buildProfile(asObject(src.profile), nowYear),
    goals: buildGoals(asObject(src.goals), units),
    ride: buildRide(asObject(src.ride)),
    feedback: buildFeedback(asObject(src.feedback)),
    alerts: buildAlerts(asObject(src.alerts)),
    display: buildDisplay(asObject(src.display)),
    bike: buildBike(asObject(src.bike), isLegacy(src)),
    hrm: buildDevice(asObject(src.hrm)),
    data: buildData(asObject(src.data)),
    training: validateTraining(src.training),
    scenic: validateScenic(src.scenic),   // 1.5 scenic video rides (D30)
    strength: validateStrengthSettings(src.strength),   // 2.0 strength workouts (PLAN §3.8)
    health: validateHealth(src.health),   // 4.0 the health trackers and the Today page (D59)
    tour: validateTour(src.tour),   // 4.10 the walkthrough (D74)
  };
}

function buildProfile(p, nowYear) {
  const D = DEFAULT_SETTINGS.profile;
  const ftp = intOrNull(p.ftp, LIMITS.ftp);
  const years = { min: nowYear - LIMITS.age.max, max: nowYear - LIMITS.age.min };
  const birthDate = birthDateOrNull(p.birthDate, years);
  return {
    name: cleanName(p.name),
    weightKg: clampOr(p.weightKg, LIMITS.weightKg, D.weightKg),
    heightCm: clampOr(p.heightCm, LIMITS.heightCm, D.heightCm),
    heightSet: bool(p.heightSet, D.heightSet),
    // D54: a date of birth sets the year; without one the year stands alone (never given a day)
    birthYear: birthDate ? Number(birthDate.slice(0, 4)) : intOrNull(p.birthYear, years),
    birthDate,
    lifestyle: oneOf(p.lifestyle, OPTIONS.lifestyle, D.lifestyle),
    sex: oneOf(p.sex, OPTIONS.sex, null),
    ftp,
    ftpSource: ftp === null ? null : oneOf(p.ftpSource, OPTIONS.ftpSource, null),   // no FTP → no source
    ftpSetAt: epochOrNull(p.ftpSetAt),
    maxHr: intOrNull(p.maxHr, LIMITS.maxHr),
    restHr: intOrNull(p.restHr, LIMITS.restHr),
    hrZoneMethod: oneOf(p.hrZoneMethod, OPTIONS.hrZoneMethod, D.hrZoneMethod),   // 'hrr' kept without restHr
  };
}

function buildGoals(g, units) {
  const D = DEFAULT_SETTINGS.goals;
  return {
    weeklyMinutes: stepClampOr(g.weeklyMinutes, LIMITS.weeklyMinutes, D.weeklyMinutes),
    ride: validateRideGoal(g.ride, units),
    reminders: validateReminders(g.reminders),
    race: validateRace(g.race),
    // 2.1 (PLAN §3.8): a whole number of days 0–7 (rounded first, like the other integer settings); else the default
    strengthDays: intOrNull(g.strengthDays, LIMITS.strengthDays) ?? D.strengthDays,
    week: validateWeek(g.week),   // 2.4 My week
    weight: validateWeightGoal(g.weight),   // D54 weight control
    weighIn: validateReminders(g.weighIn, D.weighIn.time),
    remindText: cleanRemindText(g.remindText),   // 3.15 (D58)
  };
}

/**
 * A date of birth 'YYYY-MM-DD' (D54): a real calendar date whose year lies in `years` (the birth-year range, ages
 * 10–100), else null. Never throws.
 * @param {unknown} v
 * @param {{ min: number, max: number }} years
 * @returns {string|null}
 */
export function birthDateOrNull(v, years) {
  const d = parseIsoDate(v);
  if (!d || d.y < years.min || d.y > years.max) return null;
  return v;
}

/**
 * A plain calendar date 'YYYY-MM-DD' as numbers, or null when it is not one (a 30 February, another shape).
 * @param {unknown} v
 * @returns {{ y: number, m: number, d: number }|null}
 */
export function parseIsoDate(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const y = Number(v.slice(0, 4));
  const m = Number(v.slice(5, 7));
  const d = Number(v.slice(8, 10));
  const at = new Date(Date.UTC(y, m - 1, d));
  if (at.getUTCFullYear() !== y || at.getUTCMonth() !== m - 1 || at.getUTCDate() !== d) return null;
  return { y, m, d };
}

/**
 * Validate `goals.weight` (D54): `{ kg, by: 'date', date: 'YYYY-MM-DD', rateKg: null, fromKg, fromAt }` or
 * `{ kg, by: 'rate', date: null, rateKg, fromKg, fromAt }` — the goal weight (30–250 kg), reached by a date or at a pace
 * (0.1–1.5 kg a week), and where it started (the weight and the time the goal was set, for its progress bar; null
 * when unknown). Anything else is null (no goal). Never throws.
 * @param {unknown} goal
 * @returns {{ kg: number, by: 'date'|'rate', date: string|null, rateKg: number|null, fromKg: number|null,
 *   fromAt: number|null }|null}
 */
export function validateWeightGoal(goal) {
  try {
    if (!isPlainObject(goal) || !isNum(goal.kg)) return null;
    const lim = LIMITS.weightKg;
    if (goal.kg < lim.min || goal.kg > lim.max) return null;
    const by = oneOf(goal.by, OPTIONS.weightGoalBy, null);
    const date = by === 'date' ? (parseIsoDate(goal.date) ? goal.date : null) : null;
    const rate = by === 'rate' && isNum(goal.rateKg) ? goal.rateKg : null;
    const rateLim = LIMITS.weightRateKg;
    if (!by || (by === 'date' && !date) || (by === 'rate' && (rate === null || rate < rateLim.min - EPS
      || rate > rateLim.max + EPS))) return null;
    const fromKg = isNum(goal.fromKg) && goal.fromKg >= lim.min && goal.fromKg <= lim.max ? goal.fromKg : null;
    return { kg: Math.round(goal.kg * 1000) / 1000, by, date, rateKg: rate === null ? null : Math.round(rate * 1000) / 1000,
      fromKg, fromAt: epochOrNull(goal.fromAt) };
  } catch {
    return null;
  }
}

const WEEK_ID_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;

/**
 * Validate `goals.week` (2.4 My week, UX §7.46, CONTRACT_CHANGES §1.8): seven days, Monday first, each null (nothing
 * planned) or one item — `{ type: 'strength', id }` (a built-in or your own strength workout), `{ type: 'bike', id }`
 * (a bike workout) or `{ type: 'ride', sec }` (a ride goal of 300–14 400 s, step 300, as GOAL_LIMITS.time). Ids follow
 * the workout id rule (a–z, 0–9, '-', ≤ 40); whether the workout still exists is checked where the week is read
 * (js/core/my-week.js), so a deleted one just drops out. Not an array → seven nulls; extra days and keys dropped.
 * Never throws.
 * @param {unknown} week
 * @returns {(null|{ type: 'strength'|'bike', id: string }|{ type: 'ride', sec: number })[]}
 */
export function validateWeek(week) {
  try {
    const src = Array.isArray(week) ? week : [];
    return Array.from({ length: 7 }, (_, i) => validateWeekItem(src[i]));
  } catch {
    return [null, null, null, null, null, null, null];
  }
}

/**
 * One planned item (a My week day, 2.4.1 a My plans entry's WHAT): `{ type: 'strength'|'bike', id }`,
 * `{ type: 'ride', sec }` (300–14 400 s, step 300) or, from 2.4.3, `{ type: 'session', id }` (a session of
 * kv 'library'.combos; a session's own parts never are one: js/core/combo.js); 3.1 (D47) `{ type: 'outdoor', id }`, an
 * outdoor workout (yours or a ready-made one; a session's outdoor part is another shape, combo.js); anything else null.
 * Never throws.
 * @param {unknown} x
 * @returns {null|{ type: 'strength'|'bike'|'session'|'outdoor', id: string }|{ type: 'ride', sec: number }}
 */
export function validateWeekItem(x) {
  if (!isPlainObject(x)) return null;
  if ((x.type === 'strength' || x.type === 'bike' || x.type === 'session' || x.type === 'outdoor')
    && typeof x.id === 'string'
    && WEEK_ID_RE.test(x.id)) {
    return { type: x.type, id: x.id };
  }
  if (x.type === 'ride' && isNum(x.sec)) {
    const lim = GOAL_LIMITS.time;
    const sec = Math.round(Math.min(lim.max, Math.max(lim.min, x.sec)) / lim.step) * lim.step;
    return { type: 'ride', sec };
  }
  return null;
}

/**
 * Validate `goals.race` (1.4 race your past self, UX §7.28, ARCHITECTURE §10 D24): null (no race) or `{ rideId,
 * distanceM }` — the ghost ride's id (a string of 1–128 characters) and, for "your best over a distance", the race
 * distance in metres (1 000–100 000, to the millimetre), else null ("an earlier ride"). A bad id or a distance that is
 * neither null nor in range → no race. Extra keys are dropped. It is independent of `goals.ride` (a race combines with
 * any goal) and is used by the next ride only. Never throws.
 * @param {unknown} race
 * @returns {{ rideId: string, distanceM: number|null } | null}
 */
export function validateRace(race) {
  try {
    if (!isPlainObject(race)) return null;
    const id = race.rideId;
    if (typeof id !== 'string' || !id || id.length > LIMITS.deviceStringLength) return null;
    const d = race.distanceM;
    const lim = LIMITS.raceDistanceM;
    if (d === null || d === undefined) return { rideId: id, distanceM: null };
    if (!isNum(d) || d < lim.min || d > lim.max) return null;
    return { rideId: id, distanceM: Math.round(d * 1000) / 1000 };
  } catch {
    return null;
  }
}

/**
 * Validate `goals.reminders` (UX §7.21, ARCHITECTURE §10 D17): the chosen weekdays as BYDAY codes in Monday-first
 * order, each once (unknown values dropped; not an array → none), and the time as 'HH:MM' (anything else → 18:00).
 * No days means the reminders are off. Never throws. D54: `goals.weighIn` (the weigh-in reminder) has the same shape,
 * with 07:30 as its fallback time.
 * @param {unknown} reminders
 * @param {string} [fallbackTime] the time when `reminders` has none
 * @returns {{ days: string[], time: string }}
 */
export function validateReminders(reminders, fallbackTime = DEFAULT_SETTINGS.goals.reminders.time) {
  try {
    const r = asObject(reminders);
    const chosen = new Set(Array.isArray(r.days) ? r.days : []);
    return {
      days: OPTIONS.reminderDays.filter((d) => chosen.has(d)),
      time: reminderTime(r.time) ?? fallbackTime,
    };
  } catch {
    return { days: [], time: fallbackTime };
  }
}

/**
 * Validate `settings.training` (1.3, ARCHITECTURE §10 D20): `custom` — your own workouts (validateWorkout, source
 * 'custom', unique ids, at most WORKOUT_LIMITS.custom, the first ones kept) — and `plan` (validatePlanState).
 * @param {unknown} training
 * @returns {{ custom: import('./workouts.js').Workout[], plan: object|null }}
 */
export function validateTraining(training) {
  const t = isPlainObject(training) ? training : {};
  const seen = new Set();
  const custom = [];
  for (const w of Array.isArray(t.custom) ? t.custom : []) {
    const v = validateWorkout(w);
    if (!v || seen.has(v.id) || custom.length >= WORKOUT_LIMITS.custom) continue;
    seen.add(v.id);
    custom.push({ ...v, source: 'custom' });
  }
  return { custom, plan: validatePlanState(t.plan) };
}

const PLAN_ID_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
const PLAN_KEY_RE = /^w\d{1,2}s\d{1,2}$/;

/**
 * Validate the training plan you follow (1.3, UX §7.26): `{ id, startedAt, days, done, skipped }` — the plan's id
 * (a–z, 0–9, '-'), when you started it (epoch ms), your riding days as BYDAY codes (Monday first, at least one), and
 * the sessions done or skipped as plan session keys ('w2s3': week 2, session 3; unique, ≤ 200 each). Anything
 * unusable → null (no plan).
 * @param {unknown} plan
 * @returns {{ id: string, startedAt: number, days: string[], done: string[], skipped: string[] }|null}
 */
export function validatePlanState(plan) {
  if (!isPlainObject(plan)) return null;
  const id = typeof plan.id === 'string' && PLAN_ID_RE.test(plan.id) ? plan.id : null;
  const startedAt = epochOrNull(plan.startedAt);
  const want = new Set(Array.isArray(plan.days) ? plan.days : []);
  const days = OPTIONS.reminderDays.filter((d) => want.has(d));
  if (!id || startedAt === null || !days.length) return null;
  const keys = (list) => [...new Set((Array.isArray(list) ? list : [])
    .filter((k) => typeof k === 'string' && PLAN_KEY_RE.test(k)))].slice(0, 200);
  return { id, startedAt, days, done: keys(plan.done), skipped: keys(plan.skipped) };
}

/**
 * A reminder time as 'HH:MM' (24-hour, 00:00–23:59). 'H:MM' gets its leading zero and seconds are dropped
 * ('18:00:00', which an <input type="time"> may give). Anything else → null.
 * @param {unknown} v
 * @returns {string|null}
 */
export function reminderTime(v) {
  const m = typeof v === 'string' ? /^(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d{1,3})?)?$/.exec(v.trim()) : null;
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  return `${m[1].padStart(2, '0')}:${m[2]}`;
}

/** 2.10.0: what the lap in progress races (settings.ride.lapRace). */
export const LAP_RACES = Object.freeze(['off', 'last', 'fastest']);

/** 2.15.0: how a race is drawn (settings.ride.raceView): the running track, two bars, or the gap line. */
export const RACE_VIEWS = Object.freeze(['track', 'bars', 'gap']);

/**
 * 3.14.1 (D56, UX §7.70): what pedalling does with nothing recording (settings.ride.autoStartMode) — 'ask' the question,
 * and the first choice by itself if nobody answers; 'tap' the question, and nothing without a tap; 'start' the first
 * choice at once, no question.
 */
export const AUTO_START_MODES = Object.freeze(['ask', 'tap', 'start']);

/**
 * 3.14.1 (D56): how pedalling starts a ride, from settings.ride (anything else → the defaults): `on`, the `mode`, the
 * pedalling seconds before the question or the start (`afterSec`) and the seconds after the question before the
 * first choice starts by itself (`waitSec`: 0 for 'start', Infinity for 'tap').
 * @param {unknown} ride
 * @returns {{ on: boolean, mode: 'ask'|'tap'|'start', afterSec: number, waitSec: number }}
 */
export function autoStartPlan(ride) {
  const r = isPlainObject(ride) ? ride : {};
  const D = DEFAULT_SETTINGS.ride;
  const mode = oneOf(r.autoStartMode, AUTO_START_MODES, D.autoStartMode);
  const wait = stepClampOr(r.autoStartWaitSec, LIMITS.autoStartWaitSec, D.autoStartWaitSec);
  return {
    on: r.autoStart !== false,
    mode,
    afterSec: stepClampOr(r.autoStartSec, LIMITS.autoStartSec, D.autoStartSec),
    waitSec: mode === 'start' ? 0 : mode === 'tap' ? Infinity : wait,
  };
}

function buildRide(r) {
  const D = DEFAULT_SETTINGS.ride;
  return {
    autoStart: bool(r.autoStart, D.autoStart),
    autoStartMode: oneOf(r.autoStartMode, AUTO_START_MODES, D.autoStartMode),   // 3.14.1 (D56)
    autoStartSec: stepClampOr(r.autoStartSec, LIMITS.autoStartSec, D.autoStartSec),
    autoStartWaitSec: stepClampOr(r.autoStartWaitSec, LIMITS.autoStartWaitSec, D.autoStartWaitSec),
    autoPause: bool(r.autoPause, D.autoPause),
    autoLapKm: listed(r.autoLapKm, LIMITS.autoLapKm, D.autoLapKm),
    autoLapMin: listed(r.autoLapMin, LIMITS.autoLapMin, D.autoLapMin),
    autoLock: bool(r.autoLock, D.autoLock),
    lapRace: oneOf(r.lapRace, LAP_RACES, D.lapRace),
    lapNext: cleanLapRule(r.lapNext),   // 2.14.1: null, or { km, min } for the next ride only
    raceView: oneOf(r.raceView, RACE_VIEWS, D.raceView),   // 2.15.0 how the race is drawn
  };
}

function buildFeedback(f) {
  const D = DEFAULT_SETTINGS.feedback;
  return {
    sounds: bool(f.sounds, D.sounds),
    haptics: bool(f.haptics, D.haptics),
    voice: bool(f.voice, D.voice),
    voiceEvery: oneOf(f.voiceEvery, OPTIONS.voiceEvery, D.voiceEvery),
    beat: bool(f.beat, D.beat),   // 1.3 guided workouts: the pedalling beat (UX §7.24)
  };
}

/** Interval alerts (1.1, D15): whole minutes 1–120; metres clamped to 500–100 000 (null: not chosen yet). */
function buildAlerts(a) {
  const D = DEFAULT_SETTINGS.alerts;
  const m = LIMITS.alertDistanceM;
  return {
    timeOn: bool(a.timeOn, D.timeOn),
    timeMin: stepClampOr(a.timeMin, LIMITS.alertTimeMin, D.timeMin),
    distanceOn: bool(a.distanceOn, D.distanceOn),
    distanceM: isNum(a.distanceM) ? Math.round(clamp(a.distanceM, m.min, m.max) * 1000) / 1000 : null,
    screen: bool(a.screen, D.screen),
    sound: bool(a.sound, D.sound),
    voice: bool(a.voice, D.voice),
    vibrate: bool(a.vibrate, D.vibrate),
    notify: bool(a.notify, D.notify),
    timeLap: bool(a.timeLap, D.timeLap),
    distanceLap: bool(a.distanceLap, D.distanceLap),
    hrOn: bool(a.hrOn, D.hrOn),
    hrBpm: stepClampOr(a.hrBpm, LIMITS.alertHrBpm, D.hrBpm),
  };
}

function buildDisplay(d) {
  const D = DEFAULT_SETTINGS.display;
  return {
    keepAwake: bool(d.keepAwake, D.keepAwake),
    primary: oneOf(d.primary, OPTIONS.primary, D.primary),
    numberSize: oneOf(d.numberSize, OPTIONS.numberSize, D.numberSize),
    fullscreen: bool(d.fullscreen, D.fullscreen),
    layout: validateLayout(d.layout),
    theme: oneOf(d.theme, OPTIONS.theme, D.theme),
    zoneColors: oneOf(d.zoneColors, OPTIONS.zoneColors, D.zoneColors),   // 1.5 (UX §7.35): anything else → standard
    figures: oneOf(d.figures, OPTIONS.figures, D.figures),               // 2.0 (D37): anything else → animated
    figureLook: oneOf(d.figureLook, OPTIONS.figureLook, D.figureLook),   // 4.22 (D87): anything else → person
    accent: oneOf(d.accent, OPTIONS.accent, D.accent),                   // 3.7 (D53): anything else → sunset
    tileStart: validateTileStart(d.tileStart),                           // 3.15 (D58)
    pages: validatePages(d.pages),
    float: validateFloat(d.float),
    notify: validateNotify(d.notify),
    widget: validateWidget(d.widget),
    shortcuts: validateShortcuts(d.shortcuts),   // 4.16
  };
}

/**
 * Validate `display.layout` (ARCHITECTURE §10 D14): null (automatic) or `{ hero, b1, b2, s1, s2, s3 }`, each a metric
 * key the slot may hold (OPTIONS.layoutHero / layoutTile) or null (automatic for that slot); 3.15 (D58): a tile slot
 * may also be 'none' (hidden; several may be). An unknown or disallowed value, or a metric already chosen for an
 * earlier slot (hero, b1, b2, s1, s2, s3 order), becomes null; a layout with no choice left is null. Never throws.
 * @param {unknown} layout
 * @returns {{ hero: string|null, b1: string|null, b2: string|null, s1: string|null, s2: string|null,
 *   s3: string|null } | null}
 */
export function validateLayout(layout) {
  try {
    if (!isPlainObject(layout)) return null;
    const out = {};
    const seen = new Set();
    let hidden = 0;
    for (const slot of LAYOUT_SLOTS) {
      const v = layout[slot];
      if (slot !== 'hero' && v === HIDDEN_TILE) {
        out[slot] = HIDDEN_TILE;
        hidden += 1;
        continue;
      }
      const allowed = slot === 'hero' ? OPTIONS.layoutHero : OPTIONS.layoutTile;
      const ok = typeof v === 'string' && allowed.includes(v) && !seen.has(v);
      out[slot] = ok ? v : null;
      if (ok) seen.add(v);
    }
    return seen.size || hidden ? out : null;
  } catch {
    return null;
  }
}

function buildBike(b, legacy) {
  const D = DEFAULT_SETTINGS.bike;
  const levels = intOrNull(b.levels, LIMITS.levels) ?? D.levels;
  return {
    ...buildDevice(b),
    levels,
    level: clamp(Math.round(isNum(b.level) ? b.level : D.level), 1, levels),
    powerSource: oneOf(b.powerSource, OPTIONS.powerSource, D.powerSource),
    powerCalibration: calibrationOf(b, legacy),
    speedSource: oneOf(b.speedSource === 'auto' ? 'bike' : b.speedSource, OPTIONS.speedSource, D.speedSource),
    calorieSource: oneOf(b.calorieSource === 'auto' ? 'power' : b.calorieSource, OPTIONS.calorieSource,
      D.calorieSource),
    wheelMm: isNum(b.wheelMm) && b.wheelMm > 0 ? b.wheelMm : D.wheelMm,
    demo: bool(b.demo, D.demo),
  };
}

/** v1 `powerScale` (a factor) becomes the v2 percentage, rounded to 5 and clamped (§1.4). */
function calibrationOf(b, legacy) {
  const lim = LIMITS.powerCalibration;
  if (legacy && isNum(b.powerScale)) return stepClamp(b.powerScale * 100, lim);
  return stepClampOr(b.powerCalibration, lim, DEFAULT_SETTINGS.bike.powerCalibration);
}

function buildDevice(d) {
  return { lastId: deviceString(d.lastId), lastName: deviceString(d.lastName) };
}

function buildData(d) {
  return { lastBackupAt: epochOrNull(d.lastBackupAt), ftpDismissedW: intOrNull(d.ftpDismissedW, LIMITS.ftp) };
}

function isLegacy(src) {
  return !(isNum(src.version) && src.version >= SETTINGS_VERSION);
}

// ---- ride goal ------------------------------------------------------------------------------

/**
 * Normalise a ride goal (CONTRACT_CHANGES §1.3). Values snap to their step and clamp to the range; a
 * distance snaps to whole km or mi of `units`. Unknown type, missing / non-positive value or a bad zone
 * → the free goal; a zone goal without a duration gets 1800 s. Extra keys are dropped. Never throws.
 * @param {unknown} goal
 * @param {'metric'|'imperial'} [units]
 * @returns {RideGoal}
 */
export function validateRideGoal(goal, units = 'metric') {
  const g = asObject(goal);
  switch (g.type) {
    case 'time': return steppedGoal('time', g.value, GOAL_LIMITS.time);
    case 'kcal': return steppedGoal('kcal', g.value, GOAL_LIMITS.kcal);
    case 'distance': return distanceGoal(g.value, units);
    case 'zone': return zoneGoal(g);
    case 'workout': return workoutRideGoal(g);
    default: return freeGoal();
  }
}

function freeGoal() {
  return { type: 'free', value: null, zone: null };
}

function steppedGoal(type, value, lim) {
  if (!isNum(value) || value <= 0) return freeGoal();
  return { type, value: stepClamp(value, lim), zone: null };
}

function distanceGoal(value, units) {
  if (!isNum(value) || value <= 0) return freeGoal();
  const unitM = units === 'imperial' ? M_PER_MI : 1000;
  const lim = GOAL_LIMITS.distance;
  const count = clamp(Math.round(value / unitM), lim.min, lim.max);
  return { type: 'distance', value: Math.round(count * unitM * 1000) / 1000, zone: null };
}

function workoutRideGoal(g) {
  const workout = validateWorkout(g.workout);
  return workout ? { type: 'workout', value: workoutSec(workout), zone: null, workout } : freeGoal();
}

function zoneGoal(g) {
  if (!GOAL_LIMITS.zones.includes(g.zone)) return freeGoal();
  const lim = GOAL_LIMITS.zone;
  const value = isNum(g.value) && g.value > 0 ? stepClamp(g.value, lim) : lim.default;
  // 2.11.0: `by: 'hr'` rides a heart-rate zone; a power zone keeps the 1.x shape (no `by`)
  return g.by === 'hr' ? { type: 'zone', value, zone: g.zone, by: 'hr' } : { type: 'zone', value, zone: g.zone };
}

// ---- derived profile values (§1.5, §10 D1) -----------------------------------------------

/**
 * FTP to compute with: the rider's own, else the provisional 2.0 W/kg × weight rounded to 5 W
 * (kept within 50–600 W). Null only when there is no usable weight either.
 * @param {object|null|undefined} profile settings.profile (or a profile frozen on a ride)
 * @returns {{ watts: number, provisional: boolean } | null}
 */
export function effectiveFtp(profile) {
  const p = asObject(profile);
  if (isNum(p.ftp) && p.ftp > 0) return { watts: Math.round(p.ftp), provisional: false };
  if (!isNum(p.weightKg) || p.weightKg <= 0) return null;
  const watts = clamp(roundTo(PROVISIONAL_FTP_WKG * p.weightKg, 5), LIMITS.ftp.min, LIMITS.ftp.max);
  return { watts, provisional: true };
}

/**
 * The one age rule (D54): the age on a day, from the date of birth when the profile has one (a birthday later in
 * that year not reached yet), else from the birth year alone (that year minus the birth year: the day is unknown).
 * `when` is a time (ms since 1970, local calendar) or, as the 1.x–3.x helpers took it, a calendar year — a year
 * gives the birth-year age even with a date of birth (the day of that year is not known).
 * @param {object|null|undefined} profile settings.profile (birthDate, birthYear)
 * @param {number} [when] ms, or a year (< 10 000); default now
 * @returns {number|null} null when unknown or not born yet
 */
export function ageOn(profile, when = Date.now()) {
  const p = asObject(profile);
  if (!isNum(when)) return null;
  if (when < 10000) return ageFromBirthYear(p.birthYear, when);
  const at = new Date(when);
  const born = parseIsoDate(p.birthDate);
  if (!born) return ageFromBirthYear(p.birthYear, at.getFullYear());
  const m = at.getMonth() + 1;
  const before = m < born.m || (m === born.m && at.getDate() < born.d);
  const age = at.getFullYear() - born.y - (before ? 1 : 0);
  return age >= 0 ? age : null;
}

/**
 * The rider's height in cm, or null while nobody gave it (4.0, D60): setup does not ask for a height, so the default
 * counts only once the rider has set it (`heightSet`). BMI, energy and calorie goals are never worked out from a guess.
 * @param {object|null|undefined} profile settings.profile
 * @returns {number|null}
 */
export function knownHeight(profile) {
  const p = asObject(profile);
  if (!isNum(p.heightCm)) return null;
  return p.heightSet === true || p.heightCm !== DEFAULT_SETTINGS.profile.heightCm ? p.heightCm : null;
}

/**
 * Age from a birth year (birthday unknown, so simply nowYear − birthYear).
 * @param {number|null} birthYear
 * @param {number} [nowYear] defaults to the current year
 * @returns {number|null} null when unknown or in the future
 */
export function ageFromBirthYear(birthYear, nowYear = currentYear()) {
  if (!isNum(birthYear) || !isNum(nowYear)) return null;
  const age = Math.round(nowYear) - Math.round(birthYear);
  return age >= 0 ? age : null;
}

/** 3.2 (D48): the kinds of activity the rider may switch off (settings.activities), in Train's order (3.13: machines; 4.20: mobility). */
export const ACTIVITY_KINDS = Object.freeze(['bike', 'outdoor', 'machines', 'strength', 'stretch', 'mobility', 'yoga', 'pilates']);

/**
 * Whether the rider does a kind of activity (settings.activities[kind], true unless switched off).
 * @param {object|null|undefined} settings
 * @param {string} kind one of ACTIVITY_KINDS
 */
export function activityOn(settings, kind) {
  return settings?.activities?.[kind] !== false;
}

/**
 * Max heart rate to compute with: the rider's own, else Tanaka round(208 − 0.7 × age).
 * @param {object|null|undefined} profile
 * @param {number} [when] a time (ms) or a year, as ageOn(); default now
 * @returns {number|null} null when neither max HR nor birth year is known
 */
export function effectiveMaxHr(profile, when = Date.now()) {
  const p = asObject(profile);
  if (isNum(p.maxHr) && p.maxHr > 0) return Math.round(p.maxHr);
  const age = ageOn(p, when);
  return age === null ? null : Math.round(208 - 0.7 * age);
}

/**
 * Where effectiveMaxHr() comes from, for the "max HR 182 (from age)" copy.
 * @param {object|null|undefined} profile
 * @param {number} [when] a time (ms) or a year, as ageOn()
 * @returns {'user'|'age'|null}
 */
export function maxHrSource(profile, when = Date.now()) {
  const p = asObject(profile);
  if (isNum(p.maxHr) && p.maxHr > 0) return 'user';
  return ageOn(p, when) === null ? null : 'age';
}

/**
 * Heart-rate zone method actually used: 'hrr' needs a resting HR, otherwise 'max' (§1.2).
 * @param {object|null|undefined} profile
 * @returns {'max'|'hrr'}
 */
export function effectiveHrZoneMethod(profile) {
  const p = asObject(profile);
  return p.hrZoneMethod === 'hrr' && isNum(p.restHr) && p.restHr > 0 ? 'hrr' : 'max';
}

/**
 * `--num-scale` for the ride numbers: s → 0.9, m → 1, l → 1.1 (anything else → 1).
 * @param {object|null|undefined} display settings.display
 * @returns {number}
 */
export function numScale(display) {
  const size = asObject(display).numberSize;
  return typeof size === 'string' && Object.hasOwn(NUM_SCALE, size) ? NUM_SCALE[size] : 1;
}

// ---- scenic video rides (1.5, ARCHITECTURE §10 D30, UX §7.34) ------------------------------------------------

/** `settings.scenic` limits: the video speed in km/h, how many recent videos are kept, a title's length. */
export const SCENIC_LIMITS = deepFreeze({ refKmh: { min: 15, max: 35 }, recent: 5, titleLength: 100 });

const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;

/**
 * Whether `v` is a YouTube video id: exactly 11 characters of A–Z, a–z, 0–9, '-' and '_'.
 * @param {unknown} v
 * @returns {boolean}
 */
export function isVideoId(v) {
  return typeof v === 'string' && VIDEO_ID_RE.test(v);
}

/**
 * Validate `settings.scenic` (UX §7.34, ARCHITECTURE §10 D30): `videoId` a video id or null; `recent` at most five
 * `{ id, title }` with distinct video ids, in the stored order (newest first), titles trimmed to 100 characters or
 * null (entries that are not plain objects, or whose id is not a video id, are dropped; not an array → none);
 * `refKmh` clamped to 15–35 km/h, to the metre per hour (an imperial step is 1.609344 km/h), not a number → 25.
 * Never throws.
 * @param {unknown} scenic
 * @returns {{ videoId: string|null, recent: { id: string, title: string|null }[], refKmh: number }}
 */
export function validateScenic(scenic) {
  try {
    const s = asObject(scenic);
    const lim = SCENIC_LIMITS;
    const recent = [];
    const seen = new Set();
    for (const item of Array.isArray(s.recent) ? s.recent : []) {
      const e = asObject(item);
      if (!isVideoId(e.id) || seen.has(e.id)) continue;
      seen.add(e.id);
      recent.push({ id: e.id, title: cleanTitle(e.title) });
      if (recent.length >= lim.recent) break;
    }
    return {
      videoId: isVideoId(s.videoId) ? s.videoId : null,
      recent,
      refKmh: isNum(s.refKmh) ? Math.round(clamp(s.refKmh, lim.refKmh.min, lim.refKmh.max) * 1000) / 1000
        : DEFAULT_SETTINGS.scenic.refKmh,
    };
  } catch {
    return deepClone(DEFAULT_SETTINGS.scenic);
  }
}

/** A video title as stored: trimmed, at most 100 characters (code points), '' or not a string → null. */
function cleanTitle(v) {
  if (typeof v !== 'string') return null;
  const title = Array.from(v.trim()).slice(0, SCENIC_LIMITS.titleLength).join('').trim();
  return title || null;
}

// ---- strength workouts (2.0, PLAN §3.8, ARCHITECTURE §10 D35) ---------------------------------------------------

/**
 * Validate `settings.strength` (PLAN §3.8): `prepSec` one of 0, 5, 10, 15 (else 10); `autoNext` a boolean (else true);
 * `repSets` 'tap' (wait for Done) or 'auto' (end after about the time the reps take; else 'tap'); `restSetSec` and
 * `restMoveSec` clamped to 0–300 s and rounded to 15 s (not a number → 60 / 90); `weightStep` one of 0.5, 1, 2.5 kg
 * (else 1; imperial shows 1, 2.5, 5 lb, OPTIONS.weightStepLb); 3.4 `switchSec` one of 5, 10, 15, 20 s (else 5); 3.6
 * `adjustSec` 1–60 s, whole seconds (else 15). Extra keys are dropped. Never throws.
 * @param {unknown} strength
 * @returns {{ prepSec: number, autoNext: boolean, repSets: 'tap'|'auto', restSetSec: number, restMoveSec: number,
 *   weightStep: number, switchSec: number, adjustSec: number }}
 */
export function validateStrengthSettings(strength) {
  try {
    const s = asObject(strength);
    const D = DEFAULT_SETTINGS.strength;
    return {
      prepSec: oneOf(s.prepSec, OPTIONS.prepSec, D.prepSec),
      autoNext: bool(s.autoNext, D.autoNext),
      repSets: oneOf(s.repSets, OPTIONS.repSets, D.repSets),
      restSetSec: stepClampOr(s.restSetSec, LIMITS.restSetSec, D.restSetSec),
      restMoveSec: stepClampOr(s.restMoveSec, LIMITS.restMoveSec, D.restMoveSec),
      weightStep: listed(s.weightStep, OPTIONS.weightStep, D.weightStep),
      switchSec: oneOf(s.switchSec, OPTIONS.switchSec, D.switchSec),   // 3.4
      adjustSec: stepClampOr(s.adjustSec, LIMITS.adjustSec, D.adjustSec),   // 3.6
    };
  } catch {
    return deepClone(DEFAULT_SETTINGS.strength);
  }
}

// ---- theme (1.2, ARCHITECTURE §10 D18, UX §7.23) ------------------------------------------------------------

/**
 * localStorage key of the theme mirror: settings.display.theme as a plain string, kept by js/app.js so that
 * index.html's inline script can paint the right theme before IndexedDB has answered (CONTRACT_CHANGES §1.6).
 */
export const THEME_KEY = 'momentum.theme';

/** 3.7 (UX §7.66, ARCHITECTURE §10 D53): localStorage mirror of `display.accent`, which index.html's theme script reads
 *  to paint the accent before the first frame (as THEME_KEY the theme). Not a setting: backups carry display.accent. */
export const ACCENT_KEY = 'momentum.accent';

/** `<meta name="theme-color">` (Android's status bar) of each painted theme: that theme's --c-bg (UX §7.23). */
export const THEME_COLOR = deepFreeze({ dark: '#0A0C10', light: '#F2F4F7' });

/**
 * The theme to paint for a `display.theme` setting: 'light' → 'light'; 'system' (Match phone) → the phone's choice,
 * `prefersLight` being `matchMedia('(prefers-color-scheme: light)').matches`; anything else → 'dark'.
 * @param {unknown} setting
 * @param {unknown} prefersLight
 * @returns {'dark'|'light'}
 */
export function resolveTheme(setting, prefersLight) {
  if (setting === 'light') return 'light';
  return setting === 'system' && prefersLight === true ? 'light' : 'dark';
}

// ---- plain-data helpers -----------------------------------------------------------------------

/**
 * Deep copy of JSON-like data (plain objects, arrays, primitives). Other objects are shared as-is.
 * The copy is never frozen, so it is safe to use on DEFAULT_SETTINGS.
 * @template T
 * @param {T} value
 * @returns {T}
 */
export function deepClone(value) {
  if (Array.isArray(value)) return value.map(deepClone);
  if (!isPlainObject(value)) return value;
  const out = {};
  for (const [key, v] of Object.entries(value)) setOwn(out, key, deepClone(v));
  return out;
}

function mergeDeep(base, patch) {
  for (const [key, v] of Object.entries(patch)) {
    const both = Object.hasOwn(base, key) && isPlainObject(base[key]) && isPlainObject(v);
    setOwn(base, key, both ? mergeDeep(base[key], v) : deepClone(v));
  }
  return base;
}

/** Plain assignment, except a "__proto__" key stays an own data property (no prototype change). */
function setOwn(obj, key, value) {
  if (key === '__proto__') {
    Object.defineProperty(obj, key, { value, enumerable: true, writable: true, configurable: true });
  } else {
    obj[key] = value;
  }
}

function deepFreeze(obj) {
  for (const v of Object.values(obj)) if (v !== null && typeof v === 'object') deepFreeze(v);
  return Object.freeze(obj);
}

// ---- validators --------------------------------------------------------------------------------

function isNum(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function isPlainObject(v) {
  if (v === null || typeof v !== 'object') return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

function asObject(v) {
  return isPlainObject(v) ? v : {};
}

function currentYear() {
  return new Date().getFullYear();
}

function validYear(y) {
  return isNum(y) ? Math.round(y) : currentYear();
}

function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}

function roundTo(v, step) {
  return Math.round(v / step) * step;
}

function bool(v, fallback) {
  return typeof v === 'boolean' ? v : fallback;
}

function oneOf(v, list, fallback) {
  return list.includes(v) ? v : fallback;
}

/** A number equal (± 1e-6) to one of `list` → that list value, else the fallback. */
function listed(v, list, fallback) {
  if (!isNum(v)) return fallback;
  return list.find((x) => Math.abs(x - v) < EPS) ?? fallback;
}

function clampOr(v, { min, max }, fallback) {
  return isNum(v) ? clamp(v, min, max) : fallback;
}

function stepClamp(v, { min, max, step }) {
  return clamp(roundTo(v, step), min, max);
}

function stepClampOr(v, lim, fallback) {
  return isNum(v) ? stepClamp(v, lim) : fallback;
}

/** Rounded to an integer; outside [min, max] → null. */
function intOrNull(v, { min, max }) {
  if (!isNum(v)) return null;
  const n = Math.round(v);
  return n >= min && n <= max ? n : null;
}

function epochOrNull(v) {
  return isNum(v) && v > 0 ? v : null;
}

function deviceString(v) {
  return typeof v === 'string' && Array.from(v).length <= LIMITS.deviceStringLength ? v : null;
}

/** Trimmed, at most 30 characters (code points, so an emoji is never cut in half). */
function cleanName(v) {
  if (typeof v !== 'string') return DEFAULT_SETTINGS.profile.name;
  return Array.from(v.trim()).slice(0, LIMITS.nameLength).join('').trim();
}

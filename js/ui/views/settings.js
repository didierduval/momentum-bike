// Settings view (#/settings, UX_SPEC §5.7, §7.40, ARCHITECTURE §10 D39). 2.1: a hub of nine rows — Profile · Goals ·
// Bike rides · Strength · General · Sound, voice & alerts · Bike & heart-rate strap · Backup & data · Help & about,
// each with its summary line — and each page at #/settings?section=<key> with its own top bar (Back goes to the hub:
// app.js parentHash). Every row of 1.5 lives on exactly one page (PAGE_LISTS; My workouts and Training plan moved to
// the Workouts tab, and the Goals page says so); the 1.x `section` and `open` values stay as aliases forever
// (settingsRoute). Each row has its control (switch in place, segmented control in a stacked row, or a value sheet)
// and help text. Every change saves at once through ctx.saveSettings (validated by core/settings.js); there are no
// Save buttons. Also exports the pure helpers of tests/settings-view-logic.test.mjs and tests/settings-hub.test.mjs,
// and re-exports the form controls (moved to js/ui/controls.js in 2.1) for onboarding.js, diagnostics.js and the
// tests. All copy lives in js/i18n/en.js (D10, D40).

import { announce, h, icon } from '../dom.js';
import { ACTIVITY_KINDS, activityOn } from '../../core/settings.js';   // 3.2 (E8) the activities you do
import { notifyPermission, requestNotifyPermission, tryAlert } from '../ride-alert.js';
import { t } from '../strings.js';
import { phoneLang } from '../../i18n/locale.js';
import { openRemindersSheet, remindersValueText } from '../reminders.js';
import { healthMore, healthRow } from '../../native/health.js';   // the Android app's Health Connect rows (§11.7)
import { WORKOUTS_MINE } from '../workout-picker.js';
import { workoutOptionPatch, workoutOptionSpecs } from '../workout-options-sheet.js';   // 2.0 H7's rows (UX §5.16.10)
import { equipmentRowValue, openEquipmentSheet } from '../equipment-sheet.js';   // 2.1 H5: My equipment
import { strengthGoalShown } from '../../train/strength-week.js';   // 2.1 H7: the strength-days rule (D38)
import { HUB_PAGES, PAGE_KEYS, PAGE_LISTS, pageHash, pageRows, strengthDaysRowShown } from '../settings-map.js';   // 4.6: pages and rows (D69)
import { openReleaseLog } from '../release-log.js';   // 2.3.1: Help & info › What's new
import { updateRowModel } from '../../core/app-update.js';   // 2.3.5: Check for updates
import { consentRowText, syncStatusText } from '../account.js';   // 3.10 Settings › Account (the sign-in sheet loads when opened)
import { consentSyncs } from '../../cloud/consent.js';   // 4.14 (D78)
import { DASH, LANG, decimal, isNum, fmtDuration, fmtInt, fmtDayLabel, fmtLoad, kgToLb, lbToKg } from '../../core/format.js';
import { isRide, isWorkout } from '../../core/activity.js';   // 2.0: "Recalculate all rides" touches rides only (D32)
import {
  ACCENT_KEY, AUTO_START_MODES, LIMITS, OPTIONS, THEME_KEY, autoStartPlan, effectiveFtp, effectiveHrZoneMethod,
  effectiveMaxHr, knownHeight, maxHrSource, ageOn, mergeSettings,
} from '../../core/settings.js';
import { LEVEL_KEY } from '../levels.js';   // 4.11 the plans (D75)
import { autoStartLine } from '../auto-start.js';   // 3.14.1 (D56): Bike rides › Start automatically when I pedal
import { alertDistanceCount, alertDistanceFromView, alertDistanceView } from '../../ride/alerts.js';
import { eftp, estimatePower, isDemoRide, recomputeRide, suggestFtp } from '../../ride/metrics.js';
import {
  HERO_METRICS, SLOT_KEYS, TILE_METRICS, assignSlots, slotAllows, slotAvailability, swapLayout,
} from '../../ride/slots.js';
import { resolveSources } from '../../ride/sources.js';
import { modeNameKey } from '../../ride/tile-modes.js';
import {
  HIDDEN_TILE, MODE_METRICS, PAGE_KEYS as SCREEN_PAGES, TILE_MODES, homeModeOf, pagesAreDefault, validateTileStart,
} from '../../core/screen-config.js';   // 3.15 (D58): Ride screen, Floating numbers, Notifications, widget
import { shortcutsOf } from '../../core/app-links.js';   // 4.16: General › Shortcuts
import {
  floatValue, notifyValue, openFloatSheet, openNotifySheet, openWidgetSheet, pageEditor, pageValue, widgetValue,
} from '../screen-sheets.js';
import { EXPORT_MIME, backupFileName, toBackupText } from '../../data/export.js';
import { parseBackup, writeRestoredLibrary } from '../../data/db.js';
import { writeRestoredWeights } from '../../data/weight-store.js';
import { birthValueText, feetInchesText, heightWords, openBirthDateSheet, openWeighInSheet,
  parseFeetInches } from '../weight-sheets.js';   // D54 weight control: Profile's Weight, Height, Date of birth
import { CARD_KV, backupCopy, backupReminder, healthForBackup, readCardMemory } from '../home-cards.js';
import {
  choiceGroup, debounced, fieldError, numStepper, numberField, parseClockText, segControl, snapValue, stepperText,
  switchControl, uid,
} from '../controls.js';
import { barActions, searchButton, tourButton } from '../page-head.js';   // 4.6 (D69): the magnifier; 4.10 (D74): the [?]
import { hintOn } from '../../core/tour-settings.js';
import { findField, nothingFound } from '../find-field.js';   // 4.6: a field on top of the hub
import { foundRow, openFound } from '../search.js';
import { findIn, settingsIndex } from '../search-index.js';

// 2.1: the form controls live in js/ui/controls.js; their 1.x importers keep importing them from here.
export {
  uid, fieldError, numStepper, segControl, switchControl, choiceGroup, numberField, debounced, stepValue, snapValue,
  stepperText, rangeMessageKey, parseNumberText,
} from '../controls.js';

// 4.6: the pages and their rows as lists live in js/ui/settings-map.js (the search reads them too).
export { HUB_PAGES, PAGE_KEYS, PAGE_LISTS, pageHash, pageRows, strengthDaysRowShown } from '../settings-map.js';

const LAP_KM = Object.freeze({
  metric: Object.freeze({ '5km': 5, '10km': 10 }),
  imperial: Object.freeze({ '5km': 8.04672, '10km': 16.09344 }),   // 5 / 10 mi (CONTRACT_CHANGES §1.2)
});
const IMPERIAL_REGIONS = new Set(['US', 'LR', 'MM']);
const CM_PER_IN = 2.54;

/** Auto-lap choices of the list sheet, in order (UX §5.7). */
export const AUTO_LAP_OPTIONS = Object.freeze(['off', '5min', '10min', '5km', '10km']);

// ---- the hub and its pages (2.1, PLAN §5, UX §5.7, §7.40) -------------------------------------------------------

/**
 * 4.0.1 (D63): the rows of Activities, in Train's order, with the settings.activities each one switches: the bike is one
 * of the Machines ("I use an exercise bike" in Bike & heart-rate strap still switches it alone).
 */
export const ACTIVITY_ROWS = Object.freeze([['machines', ['bike', 'machines']],
  ...ACTIVITY_KINDS.filter((k) => k !== 'bike' && k !== 'machines').map((k) => [k, [k]])]
  .map(([id, kinds]) => Object.freeze({ id, kinds: Object.freeze(kinds) })));

/**
 * 3.2 (E8): General › Activities' value — "All", "None", or the ones you do ("Machines, Outside, Strength").
 * @param {object|null|undefined} activities settings.activities
 */
export function activitiesValueText(activities) {
  const on = ACTIVITY_ROWS.filter((row) => row.kinds.some((k) => activities?.[k] !== false));
  if (on.length === ACTIVITY_ROWS.length) return t('act.all');
  if (!on.length) return t('act.none');
  return on.map((row) => t(`act.${row.id}`)).join(', ');
}

/** The 1.x one-page Settings' `section` values that are not a page's key, and their page (kept forever). */
export const SECTION_ALIASES = Object.freeze({
  you: 'profile', riding: 'ride', alerts: 'sound', bike: 'devices', strap: 'devices', app: 'general',
});

/** The `open` values of 1.x links (the value sheets they open) and the page each opens on. */
export const OPEN_PAGES = Object.freeze({ ftp: 'ride', weight: 'profile', age: 'profile', weekly: 'goals',
  height: 'profile',   // D54: ?open=height (the weight page's BMI card); ?open=age opens the date of birth
  widget: 'general',   // 3.15 (D58): the Android widget's configure screen opens General › Home-screen widget
  reminders: 'general',   // every reminder in one place (docs/reminders.md): General › Reminders
  shortcuts: 'general' });   // 4.16: the app's shortcuts

/** Rows only the Android app shows (ARCHITECTURE §11.7): hidden in a browser. */
export const APP_ONLY_ROWS = Object.freeze(['health', 'healthMore', 'widget', 'shortcuts']);   // 3.15: the home-screen widget; 4.16 shortcuts

/** At most this many rows on a page (PLAN §5). */
export const MAX_PAGE_ROWS = 11;

/**
 * The page a `section` value opens: a page's own key, or its 1.x alias; null for anything else (the hub).
 * @param {unknown} section
 * @returns {string|null}
 */
export function pageOf(section) {
  if (typeof section !== 'string') return null;
  if (PAGE_KEYS.includes(section)) return section;
  return Object.hasOwn(SECTION_ALIASES, section) ? SECTION_ALIASES[section] : null;
}

/**
 * What a #/settings route shows (deep links kept forever, PLAN §5): `?section=` a page (its key or a 1.x alias),
 * `?open=ftp | weight | age | weekly` that sheet over its page (over the `section` page when both are given),
 * `?open=workouts` → the Workouts tab's My workouts (`redirect`). Anything else: the hub.
 * @param {Record<string, string>|null|undefined} query
 * @returns {{ page: string|null, open: string|null, redirect: string|null }}
 */
export function settingsRoute(query) {
  const q = query && typeof query === 'object' ? query : {};
  if (q.open === 'workouts') return { page: null, open: null, redirect: WORKOUTS_MINE };
  const open = typeof q.open === 'string' && Object.hasOwn(OPEN_PAGES, q.open) ? q.open : null;
  return { page: pageOf(q.section) ?? (open ? OPEN_PAGES[open] : null), open, redirect: null };
}

/**
 * 4.6 (D69): the row of a page the search led to (`?section=general&row=theme`), or null.
 * @param {Record<string, string>|null|undefined} query @param {string|null} page
 */
export function wantedRow(query, page) {
  const row = query?.row;
  return page !== null && typeof row === 'string' && pageRows(page).includes(row) ? row : null;
}

/** What the view asks two other 2.1 modules (H7's strength-days rule, H5's equipment line and sheet); tests pass
 *  their own to view.mount(…, deps) and to the pure helpers below. */
export const HUB_DEPS = Object.freeze({ strengthGoalShown, equipmentRowValue, openEquipmentSheet });

/**
 * The Strength days value: "2 days", "1 day", or "Off" for 0.
 * @param {number} n settings.goals.strengthDays
 * @returns {string}
 */
export function strengthDaysText(n) {
  return isNum(n) && n > 0 ? t('unit.days', { n }) : t('common.off');
}

/**
 * The Backup everything row's counts, said by kind (PLAN §3.10: all kinds): "12 rides · 3 workouts", "12 rides",
 * "3 workouts"; '' with no record (or records not loaded yet).
 * @param {object[]|null} records
 * @returns {string}
 */
export function backupCountsText(records) {
  if (!Array.isArray(records)) return '';
  const rides = records.filter(isRide).length;
  const workouts = records.filter(isWorkout).length;
  const r = { key: 'unit.rides', params: { n: rides } };
  const w = { key: 'set.data.workouts', params: { n: workouts } };
  if (rides && workouts) return t('set.data.backup.counts', { rides: r, workouts: w });
  if (rides) return t(r.key, r.params);
  return workouts ? t(w.key, w.params) : '';
}

/**
 * Height in the rider's units for a stepper: whole cm (120–230), or whole inches (48–90) in imperial.
 * @param {number} cm settings.profile.heightCm
 * @param {'metric'|'imperial'} [units]
 * @returns {{ value: number, unit: string, min: number, max: number, step: number, decimals: number }}
 */
export function heightView(cm, units = 'metric') {
  const lim = LIMITS.heightCm;
  const v = isNum(cm) ? cm : 175;
  if (units === 'imperial') {
    return { value: Math.round(v / CM_PER_IN), unit: t('set.you.height.in'), min: Math.ceil(lim.min / CM_PER_IN),
      max: Math.floor(lim.max / CM_PER_IN), step: 1, decimals: 0 };
  }
  return { value: Math.round(v), unit: t('set.you.height.cm'), min: lim.min, max: lim.max, step: 1, decimals: 0 };
}

/**
 * Stepper height back to cm (inches to a tenth of a cm).
 * @param {number} value cm or in
 * @param {'metric'|'imperial'} [units]
 * @returns {number|null}
 */
export function heightFromView(value, units = 'metric') {
  if (!isNum(value)) return null;
  return units === 'imperial' ? Math.round(value * CM_PER_IN * 10) / 10 : value;
}

/**
 * Height for a row value: "175 cm"; D54: "5 ft 10 in" in imperial.
 * @param {number} cm
 * @param {'metric'|'imperial'} [units]
 */
export function heightText(cm, units = 'metric') {
  if (units === 'imperial') return heightWords(heightFromView(heightView(cm, units).value, units), units);
  const v = heightView(cm, units);
  return `${stepperText(v.value)} ${v.unit}`;
}

/**
 * A Weight steps choice as shown (stored in kg): "0.5 kg" · "1 kg" · "2.5 kg", in imperial the lb step of the same
 * place, "1 lb" · "2.5 lb" · "5 lb" (OPTIONS.weightStepLb), always through fmtLoad.
 * @param {number} kg one of OPTIONS.weightStep
 * @param {'metric'|'imperial'} [units]
 * @returns {string}
 */
export function weightStepLabel(kg, units = 'metric') {
  if (units !== 'imperial') return fmtLoad(kg, 'metric');
  const i = OPTIONS.weightStep.indexOf(kg);
  return i < 0 ? fmtLoad(kg, 'imperial') : fmtLoad(lbToKg(OPTIONS.weightStepLb[i]), 'imperial');
}

/**
 * A typed Rest between sets (2.1 fix C-settings, UX §5.7): "1:30", or a number of seconds ("90"), as the sheet's hint
 * says (parseClockText), kept in range (`valid.high` past 5:00), then put on the 15 s grid — the nearest step, but a
 * rest above 0 never becomes 0:00 (a typed "2" is 0:15, not no rest). A time that had to move says so: the message
 * `set.strength.rest.step` with its `{ step }`, so a typed value never changes silently.
 * @param {string|null} text
 * @param {{ min: number, max: number, step: number }} [limits] LIMITS.restSetSec
 * @returns {{ value: number|null, raw: number|null, message: string|null, params: object|null }}
 */
export function parseRestText(text, limits = LIMITS.restSetSec) {
  const res = parseClockText(text, limits);
  if (res.value === null || res.message) return { ...res, params: null };   // unreadable, or kept at an end
  const step = isNum(limits?.step) && limits.step > 0 ? limits.step : 1;
  let value = snapValue(res.value, limits);
  if (value <= 0 && res.value > 0) value = Math.min(step, limits.max);
  if (value === res.value) return { ...res, params: null };
  return { value, raw: res.raw, message: 'set.strength.rest.step', params: { step: { sec: step } } };
}

/**
 * The hub's summary lines (PLAN §5, UX §5.7): the two or three most telling values of each page. Backup & data's
 * is a warning while a backup is due (the reminder's rule, UX §7.20; it sits one level deeper, on the page) — once
 * the records are loaded and, `dueReady` (default true), the reminder's "Later" is read: until then a "Later" given
 * this week is not known, and the line would flash the warning on every visit.
 * @param {{ settings: object, records?: object[]|null, equipment?: object|null,
 *   bike?: { name?: string|null, status?: string }, version?: string|null, updateReady?: boolean,
 *   laterAt?: number|null, dueReady?: boolean, rideActive?: boolean, now?: number, nowYear?: number,
 *   backup?: { healthDays: number, synced: boolean } }} s backup: healthForBackup()'s (4.17.1)
 * @param {{ strengthGoalShown?: Function, equipmentRowValue?: Function }} [deps]
 * @returns {Record<string, { text: string, warn: boolean }>}
 */
export function hubSummaries(s, deps = HUB_DEPS) {
  const set = mergeSettings(s?.settings);
  const units = set.units;
  const now = isNum(s?.now) ? s.now : Date.now();
  const nowYear = isNum(s?.nowYear) ? s.nowYear : new Date(now).getFullYear();
  const records = Array.isArray(s?.records) ? s.records : null;
  const p = set.profile;
  // D54: the exact age from the date of birth (a year-only `nowYear` keeps the birth-year rule)
  const age = isNum(s?.nowYear) && !isNum(s?.now) ? ageOn(p, nowYear) : ageOn(p, now);
  const goal = set.goals.strengthDays;
  let goalOn = false;
  try {
    goalOn = records !== null && (deps?.strengthGoalShown ?? strengthGoalShown)(records, goal) === true;
  } catch (err) {
    console.error('[settings] strengthGoalShown', err);
  }
  let kit = '';
  try {
    kit = (deps?.equipmentRowValue ?? equipmentRowValue)(s?.equipment ?? null) || '';
  } catch (err) {
    console.error('[settings] equipmentRowValue', err);
  }
  const at = set.data.lastBackupAt;
  const due = records !== null && s?.dueReady !== false && !!backupReminder({ rides: records, lastBackupAt: at,
    laterAt: s?.laterAt ?? null, now, rideActive: s?.rideActive === true, ...s?.backup });
  const ok = (text) => ({ text, warn: false });
  const who = s?.account?.user ?? null;
  return {
    // 3.10: who is signed in, or the invitation (a sync that keeps failing shows as a warning)
    account: who ? { text: who.email || t('acc.you'), warn: s?.account?.state === 'error' || s?.account?.consent === 'ask' }
      : ok(t('acc.sum.off')),
    profile: ok(t('set.sum.profile', { name: p.name || null, weight: weightText(p.weightKg, units),
      age: age === null ? null : { key: 'set.sum.age', params: { n: age } } })),
    goals: ok(t('set.sum.goals', { minutes: fmtInt(set.goals.weeklyMinutes),
      days: goalOn ? { key: 'set.sum.strengthDays', params: { n: goal } } : null })),
    ride: ok(t('set.sum.ride', { ftp: ftpValueText(p) })),
    strength: ok(t('set.sum.strength', { set: { sec: set.strength.restSetSec }, equipment: kit || null })),
    // 3.7: General names its units and language; Appearance its theme and accent
    general: ok(t('set.sum.general', { units: { key: units === 'imperial' ? 'set.sum.imperial' : 'set.sum.metric' },
      language: { key: `set.lang.${set.language === 'auto' ? phoneLang(globalThis.navigator?.languages ?? [])
        : set.language}` } })),
    appearance: ok(t('set.appearance.sum', { theme: { key: `set.app.theme.${set.display.theme}` },
      accent: { key: `set.accent.${set.display.accent}` } })),
    sound: ok(t('set.sum.sound', { sounds: { key: set.feedback.sounds ? 'set.sum.soundsOn' : 'set.sum.soundsOff' },
      voice: { key: set.feedback.voice ? 'set.sum.voiceOn' : 'set.sum.voiceOff' } })),
    devices: ok(t('set.sum.devices', { bike: s?.bike?.name || null,
      state: s?.bike?.status || t('set.bike.device.none') })),
    data: due ? { text: t('set.sum.backupDue', { date: isNum(at) ? fmtDayLabel(at, now) : null }), warn: true }
      : ok(isNum(at) ? t('set.backup.last', { date: fmtDayLabel(at, now) }) : t('set.backup.never')),
    tour: ok(t(set.tour.button ? 'tour.set.on' : 'tour.set.off')),
    about: ok(t(s?.updateReady ? 'set.app.version.updateReady' : 'set.app.version.upToDate',
      { v: s?.version || DASH })),
  };
}

// ---- pure helpers (unit-tested) --------------------------------------------------------------------------------

/**
 * Storage size for Settings › Storage: 2_400_000 → "2.4 MB", 640_000 → "640 KB", 12 → "12 B" (1000-based).
 * @param {number|null} bytes
 * @returns {string}
 */
export function formatBytes(bytes) {
  if (!isNum(bytes) || bytes < 0) return DASH;
  if (bytes < 1000) return `${Math.round(bytes)} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = bytes / 1000;
  let i = 0;
  for (;;) {
    const shown = v < 100 ? Math.round(v * 10) / 10 : Math.round(v);
    if (shown < 1000 || i === units.length - 1) return `${decimal(shown)} ${units[i]}`;
    v /= 1000;
    i += 1;
  }
}

/**
 * Weight in the rider's units for a stepper: kg (step 0.5, 1 decimal) or whole lb (step 1).
 * @param {number} kg
 * @param {'metric'|'imperial'} [units]
 * @returns {{ value: number, unit: string, min: number, max: number, step: number, decimals: number }}
 */
export function weightView(kg, units = 'metric') {
  const lim = LIMITS.weightKg;
  const w = isNum(kg) ? kg : 75;
  if (units === 'imperial') {
    return { value: Math.round(kgToLb(w)), unit: t('unit.lb'), min: Math.ceil(kgToLb(lim.min)),
      max: Math.floor(kgToLb(lim.max)), step: 1, decimals: 0 };
  }
  return { value: Number(w.toFixed(1)), unit: t('unit.kg'), min: lim.min, max: lim.max, step: 0.5, decimals: 1 };
}

/**
 * Stepper weight back to kg.
 * @param {number} value kg or lb
 * @param {'metric'|'imperial'} [units]
 * @returns {number|null}
 */
export function weightFromView(value, units = 'metric') {
  if (!isNum(value)) return null;
  return units === 'imperial' ? lbToKg(value) : value;
}

/**
 * Weight for a row value: "75 kg", "75.5 kg", "165 lb".
 * @param {number} kg
 * @param {'metric'|'imperial'} [units]
 */
export function weightText(kg, units = 'metric') {
  const v = weightView(kg, units);
  return `${decimal(stepperText(v.value, v.decimals))} ${v.unit}`;   // 4.17.0: 76,3 in French and German
}

/**
 * Which auto-lap choice the ride settings hold ('off' | '5min' | '10min' | '5km' | '10km'; mi count as km).
 * @param {{ autoLapMin?: number, autoLapKm?: number }|null} ride settings.ride
 * @returns {string}
 */
export function autoLapOption(ride) {
  const r = ride ?? {};
  if (r.autoLapMin === 5) return '5min';
  if (r.autoLapMin === 10) return '10min';
  const km = r.autoLapKm;
  if (near(km, 5) || near(km, LAP_KM.imperial['5km'])) return '5km';
  if (near(km, 10) || near(km, LAP_KM.imperial['10km'])) return '10km';
  return 'off';
}

/**
 * settings.ride patch for an auto-lap choice; distances follow the units (5 km or 5 mi = 8.04672 km).
 * @param {string} option one of AUTO_LAP_OPTIONS
 * @param {'metric'|'imperial'} [units]
 * @returns {{ autoLapMin: number, autoLapKm: number }}
 */
export function autoLapPatch(option, units = 'metric') {
  const table = LAP_KM[units === 'imperial' ? 'imperial' : 'metric'];
  if (option === '5min') return { autoLapMin: 5, autoLapKm: 0 };
  if (option === '10min') return { autoLapMin: 10, autoLapKm: 0 };
  if (option === '5km' || option === '10km') return { autoLapMin: 0, autoLapKm: table[option] };
  return { autoLapMin: 0, autoLapKm: 0 };
}

/**
 * Auto-lap distance after a units change, so "every 5 km" becomes "every 5 mi" and back.
 * @param {number} km current settings.ride.autoLapKm
 * @param {'metric'|'imperial'} units the new units
 * @returns {number}
 */
export function convertAutoLapKm(km, units) {
  const option = autoLapOption({ autoLapKm: km });
  if (option === '5km' || option === '10km') return autoLapPatch(option, units).autoLapKm;
  return isNum(km) ? km : 0;
}

/**
 * Units preset from the device locale (UX §5.7: imperial for en-US; also Liberia and Myanmar).
 * @param {string|null} lang BCP 47 tag, e.g. navigator.language
 * @returns {'metric'|'imperial'}
 */
export function localeUnits(lang) {
  const parts = String(lang ?? '').split(/[-_]/).slice(1);
  return parts.some((p) => /^[A-Za-z]{2}$/.test(p) && IMPERIAL_REGIONS.has(p.toUpperCase())) ? 'imperial' : 'metric';
}

/**
 * FTP row value: "200 W", or "150 W · provisional" for the D1 starting guess; "Not set" without a weight.
 * @param {object} profile settings.profile
 * @returns {string}
 */
export function ftpValueText(profile) {
  const ftp = effectiveFtp(profile);
  if (!ftp) return t('common.notSet');
  const w = `${fmtInt(ftp.watts)} ${t('unit.w')}`;
  return ftp.provisional ? `${w} · ${t('ftp.provisional')}` : w;
}

/**
 * Max-heart-rate row value: "190 bpm", "182 bpm · from age" or "Not set".
 * @param {object} profile
 * @param {number} [when] a time (ms; D54: the exact age from the date of birth) or a year
 * @returns {string}
 */
export function maxHrValueText(profile, when) {
  const n = effectiveMaxHr(profile, when);
  if (n === null) return t('common.notSet');
  const v = `${fmtInt(n)} ${t('unit.bpm')}`;
  return maxHrSource(profile, when) === 'age' ? `${v} · ${t('dq.from.age')}` : v;
}

/**
 * The calibration example "90 rpm at level 8 → {w} W" (UX §5.7) for a calibration and knob size.
 * @param {number} calibrationPct
 * @param {number} [levels]
 * @returns {number|null}
 */
export function calibrationExampleW(calibrationPct, levels = 16) {
  const w = estimatePower(90, 8, { levels, calibrationPct });
  return isNum(w) ? Math.round(w) : null;
}

/**
 * The FTP suggestion for the FTP sheet (UX §7.13 without the "Not now" memory: the rider opened the sheet),
 * or null.
 * @param {object[]} rides
 * @param {object} profile settings.profile
 * @param {number} [now]
 * @returns {{ watts: number, best20: number, date: number, provisional: boolean, current: number|null }|null}
 */
export function ftpSuggestion(rides, profile, now = Date.now()) {
  const est = eftp(Array.isArray(rides) ? rides : [], { now });
  if (!est) return null;
  const ftp = effectiveFtp(profile);
  const provisional = ftp?.provisional === true;
  const watts = suggestFtp(est, { ftp: provisional ? null : ftp?.watts ?? null, provisional });
  return watts === null ? null : { watts, best20: est.best20, date: est.date, provisional, current: ftp?.watts ?? null };
}

/**
 * Whether a restore also brings back the backup's profile and settings (shared by Settings and History › Restore):
 * always with Replace; with Merge only on a phone without real rides yet (a new phone, or one with demo rides
 * only), since that is the "move to a new phone" case. Unknown rides (null: the list could not be read) keep
 * this phone's settings. 4.17.1: so does somebody who only logs health.
 * @param {'merge'|'replace'} mode
 * @param {object[]|null} ridesBefore the rides on this phone before the import
 * @param {boolean} [healthBefore] healthInUse() before the import
 * @returns {boolean}
 */
export function shouldRestoreSettings(mode, ridesBefore, healthBefore = false) {
  if (mode === 'replace') return true;
  if (!Array.isArray(ridesBefore) || healthBefore) return false;
  return !ridesBefore.some((r) => r && !isDemoRide(r));
}

/** 4.17.1 The health logs only somebody who uses the app fills… */
const DIARY_LOGS = Object.freeze(['water', 'food', 'myfoods', 'fasts', 'doses', 'people', 'measures']);

/**
 * 4.17.1 Whether this phone's health logs are in use: an entry in one of DIARY_LOGS, or more than one weigh-in or
 * height (the setup of a new phone writes one of each by itself), not counting what Health Connect brought. A log that
 * could not be read counts as used.
 * @param {{ health?: object, weights?: object }} ctx
 */
export function healthInUse(ctx) {
  const unread = (store) => store?.loaded?.() === false;
  const typed = (entries) => (entries ?? []).filter((e) => !String(e?.id).startsWith('hc-')).length;
  return DIARY_LOGS.some((name) => unread(ctx?.health?.[name]) || (ctx?.health?.[name]?.entries().length ?? 0) > 0)
    || unread(ctx?.weights) || typed(ctx?.weights?.get()?.entries) > 1
    || unread(ctx?.health?.heights) || typed(ctx?.health?.heights?.entries()) > 1;
}

/**
 * 4.17.1 The one rule of Settings' and History's restore, asked before the import: whether the backup's profile and
 * settings come back too (shouldRestoreSettings). @param {object} ctx @param {'merge'|'replace'} mode
 */
export async function settingsComeBack(ctx, mode) {
  if (mode === 'replace') return true;
  let rides = null;
  try {
    rides = await ctx.db.rides.list();
  } catch (err) {
    console.warn('[restore] rides not readable', err);
  }
  return shouldRestoreSettings(mode, rides, healthInUse(ctx));
}

/**
 * The "Restored: …" toast key: whether the backup's profile and settings came back too, or this phone's were kept.
 * @param {{ restored: boolean, hadSettings: boolean }} s
 * @returns {'restore.done'|'restore.doneSettings'|'restore.doneKept'}
 */
export function restoreToastKey({ restored, hadSettings }) {
  if (!hadSettings) return 'restore.done';
  return restored ? 'restore.doneSettings' : 'restore.doneKept';
}

/**
 * 4.17.1 What a backup holds, for the restore sheet: "12 activities · 1121 health entries" (the weigh-ins count as
 * health entries); a file without activities names the health entries alone. @param {object} backup parseBackup()'s
 */
export function backupHolds(backup) {
  const rides = backup?.rides?.length ?? 0;
  const entries = [backup?.weights, ...Object.values(backup?.health ?? {})]
    .reduce((sum, log) => sum + (Array.isArray(log?.entries) ? log.entries.length : 0), 0);
  const part = (key, n) => t(key, { n });
  return [(rides > 0 || !entries) && part('restore.holds.activities', rides), entries > 0 && part('restore.holds.health', entries)]
    .filter(Boolean).join(' · ');
}

/** Whether a backup brings health logs (4.0): toBackup() leaves out the ones without an entry. */
const bringsHealth = (backup) => Boolean(backup?.health || backup?.weights);

/**
 * What "Replace" deletes first, in words: the health logs too when the file brings its own (4.0: one from before them
 * leaves this phone's as they are). Shared by Settings and History › Restore.
 * 4.16.1: with an account that syncs, the deletions reach it and every device, and the words say so.
 * @param {{ health?: object|null, weights?: object|null }} backup parseBackup()'s
 * 4.17.1: with sync switched off they reach the other devices once it is on again, and the words say that.
 * @param {boolean|'later'} [account] restoreReachesAccount()'s
 */
export const replaceWarnKey = (backup, account = false) => `restore.replaceWarn${
  account === 'later' ? '.later' : account ? '.account' : ''}${bringsHealth(backup) ? '.health' : ''}`;

/**
 * 4.16.1: somebody is signed in and has given consent: what "Replace" deletes here goes everywhere. 4.17.1 'later':
 * consent is taken back, and what is deleted meanwhile goes everywhere when it is given again (js/cloud/sync.js join()).
 * @param {object} ctx @returns {boolean|'later'}
 */
export const restoreReachesAccount = (ctx) => {
  const state = ctx?.cloud?.auth?.user?.() ? ctx.cloud.consent?.state?.() : null;
  return state === 'withdrawn' ? 'later' : state === 'given';
};

/**
 * The whole "Restored: …" toast; it names the health logs when the file brought some. Shared the same way.
 * @param {{ added: number, skipped: number, settings?: object|null, health?: object|null, weights?: object|null }} res
 *   importBackup()'s result
 * @param {boolean} restored the backup's profile and settings came back too
 */
export function restoreToast(res, restored) {
  const said = t(restoreToastKey({ restored, hadSettings: !!res.settings }), { added: res.added, skipped: res.skipped });
  return bringsHealth(res) ? `${said} ${t('restore.doneHealth')}` : said;
}

/**
 * Settings to apply after a restore that brings settings back (shouldRestoreSettings): the backup's settings,
 * keeping what belongs to this phone (paired bike and strap, demo switch, last backup when set) and staying onboarded.
 * A phone without a last backup takes the file's own date (the settings inside a file are from before that backup, so
 * their date is the backup before it, or none), so the backup reminder (UX §7.20) counts from the file just restored.
 * 4.17.1: what an older file does not know (the fields of `health`, the date of birth, the everyday activity) stays as it
 * is on this phone, not back at its default; sharing with friends is this phone's always, and what the AI
 * does not get is what either says. Everything else missing in a file goes to its default, as ever.
 * Shared by Settings and History › Restore.
 * @param {object} current settings now
 * @param {object|null} backupSettings settings from the backup file
 * @param {number|null} [exportedAt] the file's exportedAt (importBackup returns it)
 * @returns {object|null} a full Settings object, or null when the backup carries none
 */
export function restoredSettings(current, backupSettings, exportedAt = null) {
  if (!backupSettings || typeof backupSettings !== 'object' || Array.isArray(backupSettings)) return null;
  const restored = mergeSettings(backupSettings);
  const cur = mergeSettings(current);
  const fileAt = Number.isFinite(exportedAt) && exportedAt > 0 ? exportedAt : null;
  const file = Object(backupSettings.health);
  const { health } = mergeSettings({ health: Object.fromEntries(Object.entries(cur.health).map(([k, v]) => [k, { ...v, ...Object(file[k]) }])) });
  const known = Object(backupSettings.profile);
  const profile = { ...restored.profile,
    ...Object.fromEntries(['birthDate', 'lifestyle'].filter((k) => !Object.hasOwn(known, k)).map((k) => [k, cur.profile[k]])) };
  if (profile.birthDate) profile.birthYear = Number(profile.birthDate.slice(0, 4));
  return {
    ...restored,
    onboarded: true,
    profile,
    health: { ...health, social: cur.health.social,
      ai: { ...health.ai, off: [...new Set([...cur.health.ai.off, ...health.ai.off])] } },
    bike: { ...restored.bike, lastId: cur.bike.lastId, lastName: cur.bike.lastName, demo: cur.bike.demo },
    hrm: { ...cur.hrm },
    data: { ...restored.data, lastBackupAt: cur.data.lastBackupAt ?? fileAt ?? restored.data.lastBackupAt },
  };
}

/**
 * 2.0 (ARCHITECTURE §10 D33): the library a restore leaves on this phone (My equipment, and from 2.1 the own
 * workouts and exercises), written through ctx.library.update() only when db.restoredLibrary() gives one — the file's
 * with Replace, both merged with Merge (the phone's item wins). A file without a library, or a library saved by a
 * newer Momentum on either side, leaves the phone's exactly as stored: nothing is written back. A failed write is
 * logged; the restored rides and workouts stand. One implementation with History's restore: db.writeRestoredLibrary.
 * @param {object} ctx app context (ctx.library: { get(), update(fn) })
 * @param {{ library?: object|null }|null} res what db.importBackup() answered
 * @param {'merge'|'replace'} mode
 * @returns {Promise<object|null>} the library written, or null when the phone's was left as it is
 */
export async function restoreLibrary(ctx, res, mode) {
  return writeRestoredLibrary(ctx?.library, res?.library, mode);
}

/**
 * Calibration sheet › "Apply to earlier rides": put the sheet's calibration into ctx.settings at once
 * (ctx.saveSettings replaces ctx.settings synchronously; only its storage write lands later), so the
 * recalculation started right after reads the new value instead of the previous one.
 * @param {{ settings: object, saveSettings: (patch: object) => any }} ctx
 * @param {number} pct calibration in %
 * @returns {boolean} false when it was already in use (or not a number)
 */
export function applyCalibrationNow(ctx, pct) {
  if (!isNum(pct) || ctx?.settings?.bike?.powerCalibration === pct) return false;
  try {
    Promise.resolve(ctx.saveSettings({ bike: { powerCalibration: pct } }))
      .catch((err) => console.error('[settings] calibration not saved', err));
  } catch (err) {
    console.error('[settings] calibration not saved', err);
    return false;
  }
  return true;
}

/**
 * Whether the "type DELETE" field holds the confirmation word (trimmed, any case).
 * @param {string|null} text
 * @param {string} [word]
 */
export function isDeleteConfirmText(text, word = t('set.deleteAllType')) {
  return String(text ?? '').trim().toUpperCase() === String(word).toUpperCase();
}

/**
 * Ids of the demo rides in a ride list.
 * @param {object[]} rides
 * @returns {string[]}
 */
export function demoRideIds(rides) {
  return (Array.isArray(rides) ? rides : []).filter((r) => r && isDemoRide(r)).map((r) => r.id);
}

/**
 * "Recalculate all rides" (UX §5.7 / §5.4.3): metrics.recomputeRide() for every ride with streams, each re-read and
 * written back in its own transaction (rides.rewrite; changed streams too), so an edit, a deletion or a synced change
 * landing meanwhile is kept, and the change syncs as derived (§12.3: it never undoes a change made on another device).
 * Rides without streams are left alone; a ride that cannot be read or written is skipped.
 * @param {{ rides: { list: Function, rewrite: Function } }} db
 * @param {object} settings current settings
 * @param {{ recompute?: Function }} [opts]
 * @returns {Promise<string[]>} ids of the rides that were updated
 */
export async function recalcAllRides(db, settings, { recompute = recomputeRide } = {}) {
  const list = await db.rides.list();
  const updated = [];
  for (const ride of Array.isArray(list) ? list : []) {
    if (!isRide(ride)) continue;   // 2.0: a workout's summary comes from its sets, never from a ride recalculation
    let out = null;
    try {
      out = await db.rides.rewrite(ride.id, (fresh, streams) => {
        if (!isRide(fresh) || !streams || !Array.isArray(streams.t) || streams.t.length === 0) return null;
        const res = recompute(fresh, streams, settings);
        if (!res?.ride) return null;
        return res.streams && res.streams !== streams ? { ride: res.ride, streams: res.streams } : { ride: res.ride };
      });
    } catch {
      out = null;
    }
    if (out?.ride) updated.push(out.ride.id);
  }
  return updated;
}

// ---- Customise ride screen (ARCHITECTURE §10 D14, UX §5.7.1) ---------------------------------------------------

/** Icons of the slot metrics (as on the ride screen's tiles). */
export const LAYOUT_ICONS = Object.freeze({ heartRate: 'heart', avgHeartRate: 'heart', distance: 'route', time: 'clock',
  speed: 'speed', avgSpeed: 'speed', cadence: 'cadence', level: 'level', power: 'power', avgPower: 'power',
  kcal: 'flame' });

/** Why a metric is greyed out in the picker: what the bike would have to send. */
const LAYOUT_WHY = Object.freeze({ power: 'layout.why.power', avgPower: 'layout.why.power', speed: 'layout.why.speed',
  avgSpeed: 'layout.why.speed', cadence: 'layout.why.cadence' });

const CAP_FLAGS = Object.freeze(['power', 'cadence', 'speed', 'distance', 'energy', 'heartRate']);

/**
 * The bike the editor previews (D14): the connected — or this session's last — bike, with the sources a ride would
 * resolve from its capabilities. Until a bike has reported any capability this session nothing is known, so every
 * metric counts as available (a ride still falls back per slot when it starts).
 * @param {object} settings
 * @param {object|null} capabilities ctx.bike.capabilities
 * @param {{ hrmConnected?: boolean }} [opts]
 * @returns {{ known: boolean, sources: object, capabilities: object, has: Record<string, boolean> }}
 */
export function layoutBike(settings, capabilities, { hrmConnected = false } = {}) {
  const c = capabilities && typeof capabilities === 'object' ? capabilities : null;
  const known = !!c && CAP_FLAGS.some((k) => c[k] === true);
  const sources = known ? resolveSources(settings, c, { hrmConnected }) : { power: 'estimate', speed: 'cadence' };
  const caps = known ? c : { cadence: true };
  return { known, sources, capabilities: caps, has: slotAvailability(sources, caps) };
}

/**
 * The six slots the next ride would show on this bike, from the saved layout (the editor's schematic).
 * @param {object} settings
 * @param {{ sources: object, capabilities: object }} bike layoutBike()
 * @returns {Record<string, string|null>}
 */
export function layoutShown(settings, bike) {
  const display = settings?.display ?? {};
  const out = assignSlots({ sources: bike?.sources, capabilities: bike?.capabilities, primary: display.primary,
    layout: display.layout ?? null });
  // 3.15 (D58): a tile the rider hid reads 'none', so a pick elsewhere keeps it hidden
  for (const slot of SLOT_KEYS) if (display.layout?.[slot] === HIDDEN_TILE) out[slot] = HIDDEN_TILE;
  return out;
}

/**
 * One slot's picker (D14): every metric the slot may hold, in order — the one it shows checked; one this bike cannot
 * show disabled with a short reason (`why`, a strings key); one shown in another slot names it: `swap` when picking
 * swaps the two, `from` when that slot turns automatic instead (a tile's metric never moves into the big number).
 * @param {string} slot 'hero' | 'b1' … 's3'
 * @param {Record<string, string|null>} shown layoutShown()
 * @param {Record<string, boolean>} has layoutBike().has
 * @returns {{ metric: string, checked: boolean, disabled: boolean, why: string|null, swap: string|null,
 *   from: string|null }[]}
 */
export function layoutOptions(slot, shown, has) {
  const list = slot === 'hero' ? HERO_METRICS : [HIDDEN_TILE, ...TILE_METRICS];   // 3.15: a tile may show nothing
  return list.map((metric) => {
    if (metric === HIDDEN_TILE) {
      return { metric, checked: shown?.[slot] === HIDDEN_TILE, disabled: false, why: null, swap: null, from: null };
    }
    const disabled = has?.[metric] !== true;
    const other = disabled ? null : SLOT_KEYS.find((s) => s !== slot && shown?.[s] === metric) ?? null;
    // 3.15: into a hidden tile a number moves (the tile it leaves goes empty)
    const swaps = other !== null && shown?.[slot] !== HIDDEN_TILE && slotAllows(other, shown?.[slot] ?? null);
    return { metric, checked: shown?.[slot] === metric, disabled, why: disabled ? LAYOUT_WHY[metric] ?? null : null,
      swap: swaps ? other : null, from: other !== null && !swaps ? other : null };
  });
}

/**
 * The layout saved when the rider picks `metric` for `slot`: the arrangement on the schematic with that pick, swapped
 * with the slot that showed it (swapLayout()). The result is always a custom layout.
 * @param {Record<string, string|null>} shown layoutShown()
 * @param {string} slot
 * @param {string} metric
 */
export function layoutAfterPick(shown, slot, metric) {
  return swapLayout(shown, slot, metric);
}

function near(a, b) {
  return isNum(a) && Math.abs(a - b) < 1e-6;
}

const setText = (el, text) => {
  const s = text === null || text === undefined ? '' : String(text);
  if (el.textContent !== s) el.textContent = s;
};

/**
 * Save `text` as a file download (Blob + <a download>); the URL is revoked later.
 * @param {string} text
 * @param {string} name file name
 * @param {string} mime
 * @returns {Promise<unknown>|null} 4.17.1: the Android app's word on the save (it rejects when the file could not be
 *   written, js/native/platform.js); null in a browser, which never tells
 */
export function downloadText(text, name, mime) {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = h('a', { href: url, download: name, hidden: true });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return a.saving ?? null;
}

/**
 * Back up everything: Settings › Backup & data › "Back up everything", and "Back up now" on the backup reminder (Ride
 * home and the Backup & data banner, UX §7.20). The backup as a .json download, its date in settings.data.lastBackupAt
 * (which ends the reminder), then the toast "Backup saved to Downloads." Rejects when the backup could not be built, or
 * (4.17.1, in the Android app, which knows) not be saved; the caller shows the error. The name is 1.x's (Ride home and tests/home-cards.test.mjs call it).
 * @param {{ db: { exportBackup: Function }, saveSettings: (patch: object) => any, ui: { toast: Function } }} ctx
 * @param {{ now?: number, save?: (text: string, name: string, mime: string) => unknown }} [opts] save: the download
 * @returns {Promise<void>}
 */
export async function backupAllRides(ctx, { now = Date.now(), save = downloadText } = {}) {
  const data = await ctx.db.exportBackup({ now });
  await save(toBackupText(data), backupFileName(now, 'json'), EXPORT_MIME.json);
  try {
    await ctx.saveSettings({ data: { lastBackupAt: now } });
  } catch (err) {
    console.warn('[settings] last backup date not saved', err);   // the file is saved either way
  }
  ctx.ui.toast(t('backup.saved'));
}

/**
 * Settings › General › Zone colours (1.5, UX §5.7, §7.35): puts a decorative `.zmix` strip of power zones Z1–Z7 under
 * the row's text. The strip uses the zone tokens, so it always shows the palette in use and changes with a pick.
 * @param {HTMLElement} row a `.list-row`
 * @returns {HTMLElement} the same row
 */
export function withZoneStrip(row) {
  const strip = h('span', { class: 'zmix', 'aria-hidden': 'true' },
    [1, 2, 3, 4, 5, 6, 7].map((z) => h('i', { class: 'zmix__seg', dataset: { zone: `p${z}` } })));
  row.querySelector('.list-row__main')?.append(strip);
  return row;
}

// ---- the view ---------------------------------------------------------------------------------------------------

let active = null;
/** 4.6: what was typed on the hub when one of its results was opened, for the way back to it (this history entry). */
let leftFind = null;   // { text, id, depth }
const entryDepth = () => globalThis.history?.state?.mDepth ?? null;
const FOUND_MARK_MS = 2600;   // how long the setting the search led to is marked
const FOUND_SAY_MS = 700;     // the number of results is said once the typing rests (screen readers)

/** Settings route module (UX §5.7): the hub, or one of its pages. */
const view = {
  id: 'settings',
  /**
   * @param {HTMLElement} root
   * @param {object} ctx app context
   * @param {{ id?: string|null, query?: Record<string, string> }} [params] query.section / query.open (settingsRoute)
   * @param {typeof HUB_DEPS} [deps] the 2.1 modules the view asks (tests pass their own)
   */
  mount(root, ctx, params, deps = HUB_DEPS) {
    active?.destroy();
    active = createSettings(root, ctx, params ?? {}, { ...HUB_DEPS, ...deps });
  },
  unmount() {
    active?.destroy();
    active = null;
  },
};
export default view;

const RIDE_ACTIVE = new Set(['riding', 'paused']);

function createSettings(root, ctx, params, deps) {
  const route = settingsRoute(params?.query);
  const page = route.page;   // null: the hub
  const offs = [];
  const updaters = [];
  const timers = new Set();
  const closers = new Set();
  const groups = {};
  const pageRowEls = {};
  let wanted = wantedRow(params?.query, page);   // 4.6: in sight and marked as soon as it shows
  const state = {
    disposed: false, rides: null, storage: null, storageLoaded: false, updateReady: false, updatePayload: null,
    updateCheck: 'idle',   // 2.3.5: 'idle' | 'checking' | 'latest' | 'offline' | 'error'
    busy: new Set(),
  };
  let closeSheet = null;
  let removeBanner = null;

  const S = () => ctx.settings;
  const rideActive = () => RIDE_ACTIVE.has(ctx.recorder?.state);
  const later = (fn, ms) => {
    const id = setTimeout(() => {
      timers.delete(id);
      if (!state.disposed) fn();
    }, ms);
    timers.add(id);
  };
  const track = (close) => {
    if (typeof close === 'function') closers.add(close);
    return close;
  };
  const toastError = (err) => {
    if (err) console.error('[settings]', err);
    ctx.ui.toast(t('err.generic'), { kind: 'error' });
  };
  const save = (patch) => Promise.resolve()
    .then(() => ctx.saveSettings(patch))
    .catch((err) => {
      toastError(err);
      return null;
    });
  const refresh = () => {
    if (state.disposed) return;
    for (const fn of updaters) {
      try { fn(); } catch (err) { console.error('[settings] row update failed', err); }
    }
    syncBanner();
    showWanted();
  };
  const library = () => {
    try { return ctx.library?.get?.() ?? null; } catch { return null; }
  };

  // ---- sheets ----
  const openSheet = (content, opts = {}) => {
    let close = null;
    close = ctx.ui.sheet(content, {
      ...opts,
      onClose: (reason) => {
        if (closeSheet === close) closeSheet = null;
        try { opts.onClose?.(reason); } catch (err) { console.error('[settings] sheet close', err); }
      },
    });
    closeSheet = close;
    return close;
  };
  const withSheets = (fn) => import('../sheets.js')
    .then((mod) => { if (!state.disposed) fn(mod); })
    .catch(toastError);

  // ---- row builders ----
  const addRow = (row) => {
    updaters.push(row.update);
    return row.el;
  };

  /** `.list-row__value` with an optional leading check icon ("Installed", "protected"). */
  const valueSlot = () => {
    const text = h('span', null);
    const ic = icon('check');
    const el = h('span', { class: 'list-row__value' }, text);
    return {
      el,
      set(value, withIcon) {
        setText(text, value);
        if (withIcon && !ic.isConnected) el.prepend(ic);
        else if (!withIcon) ic.remove();
        el.hidden = !value && !withIcon;
      },
    };
  };

  /** Button row (value sheet, navigation, action): render() → { title, sub, note, value, valueIcon, warn, hidden }. */
  const navRow = ({ ic, danger = false, chevron = true, onClick, render }) => {
    const titleEl = h('span', { class: 'list-row__title' });
    const subEl = h('span', { class: 'list-row__sub' });
    const noteEl = h('span', { class: 'list-row__sub' });
    const value = valueSlot();
    const el = h('button', { class: ['list-row', danger && 'list-row--danger'], type: 'button' },
      ic ? icon(ic, 'list-row__ic') : null, h('span', { class: 'list-row__main' }, titleEl, subEl, noteEl), value.el,
      chevron ? icon('chevron-right', 'list-row__chev') : null);
    el.addEventListener('click', (e) => {
      if (el.getAttribute('aria-busy') === 'true') return;
      onClick?.(e, el);
    });
    const update = () => {
      const r = render();
      el.hidden = !!r.hidden;
      if (r.hidden) return;
      setText(titleEl, r.title);
      setText(subEl, r.sub);
      subEl.hidden = !r.sub;
      subEl.classList.toggle('is-warn', !!r.warn);
      setText(noteEl, r.note);
      noteEl.hidden = !r.note;
      value.set(r.value, !!r.valueIcon);
      el.classList.toggle('list-row--long', !!r.sub && String(r.value ?? '').length > 11);   // 4.17.0: under the help
      el.disabled = !!r.disabled;
    };
    return addRow({ el, update });
  };

  /** Row holding a switch; the whole row toggles it. render() → { title, sub, checked, warn, disabled, hidden }. */
  const switchRow = ({ ic, render, onToggle }) => {
    const titleEl = h('span', { class: 'list-row__title' });
    const subEl = h('span', { class: 'list-row__sub', id: uid('sub') });
    const sw = switchControl({ label: '', describedBy: subEl.id, onToggle });
    const el = h('div', { class: 'list-row list-row--static' }, ic ? icon(ic, 'list-row__ic') : null,
      h('span', { class: 'list-row__main' }, titleEl, subEl), sw.el);
    el.addEventListener('click', (e) => { if (!sw.el.contains(e.target)) sw.el.click(); });
    const update = () => {
      const r = render();
      el.hidden = !!r.hidden;
      if (r.hidden) return;
      setText(titleEl, r.title);
      sw.el.setAttribute('aria-label', r.title);
      setText(subEl, r.sub);
      subEl.hidden = !r.sub;
      subEl.classList.toggle('is-warn', !!r.warn);
      sw.set(r.checked);
      sw.setDisabled(r.disabled);
    };
    return addRow({ el, update });
  };

  /** Stacked row with a segmented control (UX §4.4 `--stack`). render() → { value, sub, warn, disabled, hidden }. */
  const segRow = ({ title, options, render, onPick }) => {
    const titleId = uid('seg');
    const subEl = h('span', { class: 'list-row__sub' });
    const warnEl = h('span', { class: 'list-row__sub is-warn' });
    const seg = segControl({ labelledBy: titleId, options, value: null, onPick });
    const titleEl = h('span', { class: 'list-row__title', id: titleId }, title);
    const el = h('div', { class: 'list-row list-row--static list-row--stack' },
      h('span', { class: 'list-row__main' }, titleEl, subEl, warnEl), seg.el);
    const update = () => {
      const r = render();
      el.hidden = !!r.hidden;
      if (r.hidden) return;
      if (r.title) setText(titleEl, r.title);
      setText(subEl, r.sub);
      subEl.hidden = !r.sub;
      setText(warnEl, r.warn);
      warnEl.hidden = !r.warn;
      seg.set(r.value);
      for (const opt of options) {
        seg.setDisabled(opt.value, !!r.disabled?.includes(opt.value));
        if (r.labels?.[opt.value]) seg.setLabel(opt.value, r.labels[opt.value]);
      }
    };
    return addRow({ el, update });
  };

  /**
   * 3.7 (UX §7.66): Appearance › Accent colour — six swatches, three a line, each the accent's gradient over its name
   * (aria-pressed, as a .seg's buttons); a tap saves, and app.js recolours the app at once (<html data-accent>).
   */
  const accentRow = () => {
    const titleId = uid('acc');
    const subId = uid('acc');
    const btns = OPTIONS.accent.map((id) => {
      const b = h('button', { class: 'swatch', type: 'button', dataset: { accent: id }, aria: { pressed: 'false' },
        'aria-describedby': subId }, h('span', { class: 'swatch__dot', 'aria-hidden': 'true' }, icon('check')),
      h('span', { class: 'swatch__name' }, t(`set.accent.${id}`)));
      b.addEventListener('click', () => {
        if (b.getAttribute('aria-pressed') !== 'true') save({ display: { accent: id } });
      });
      return b;
    });
    const el = h('div', { class: 'list-row list-row--static list-row--stack', dataset: { row: 'accent' } },
      h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title', id: titleId }, t('set.accent')),
        h('span', { class: 'list-row__sub', id: subId }, t('set.accent.help'))),
      h('div', { class: 'swatches', role: 'group', 'aria-labelledby': titleId }, btns));
    const update = () => {
      const on = S().display.accent;
      for (const b of btns) b.setAttribute('aria-pressed', String(b.dataset.accent === on));
    };
    return addRow({ el, update });
  };

  /** Static row (value, optional text action). render() → { title, sub, value, valueIcon, action, hidden }. */
  const staticRow = ({ ic, render }) => {
    const titleEl = h('span', { class: 'list-row__title' });
    const subEl = h('span', { class: 'list-row__sub' });
    const value = valueSlot();
    const actionBtn = h('button', { class: 'btn btn--text', type: 'button' });
    let action = null;
    actionBtn.addEventListener('click', () => action?.onClick?.());
    if (render.fk) actionBtn.dataset.fk = render.fk;
    const el = h('div', { class: 'list-row list-row--static' }, ic ? icon(ic, 'list-row__ic') : null,
      h('span', { class: 'list-row__main' }, titleEl, subEl), value.el, actionBtn);
    const update = () => {
      const r = render();
      el.hidden = !!r.hidden;
      if (r.hidden) return;
      setText(titleEl, r.title);
      setText(subEl, r.sub);
      subEl.hidden = !r.sub;
      value.set(r.value, !!r.valueIcon);
      action = r.action ?? null;
      actionBtn.hidden = !action;
      actionBtn.disabled = !!action?.disabled;   // 2.3.5: Check for updates during a ride or a workout
      if (action) setText(actionBtn, action.label);
    };
    return addRow({ el, update });
  };

  /** Busy row: blocks repeat taps (`.is-busy`), aria-busy, and a spinner at the end of the row. */
  const setBusy = (el, on) => {
    if (!el) return;
    el.classList.toggle('is-busy', on);
    el.setAttribute('aria-busy', String(on));
    const spin = el.querySelector(':scope > .spinner');
    if (on && !spin) el.append(h('span', { class: 'spinner', 'aria-hidden': 'true' }));
    else if (!on) spin?.remove();
  };

  /** Keep exactly one of two alternative rows in the list (no hidden first row, so no stray hairline). */
  const eitherRow = (a, b, pickB) => {
    updaters.push(() => {
      const [show, hide] = pickB() ? [b, a] : [a, b];
      if (!hide.isConnected) return;
      if (hide.dataset.row) show.dataset.row = hide.dataset.row;
      hide.replaceWith(show);
    });
    return a;
  };

  // ---- value sheets ----
  // A stepper sheet: its lead, the stepper, an optional hint under it (how to type the value: the rest sheet), and the
  // field's message line; the value and its typing field are described by the hint and the message (2.1 fix).
  const openStepperSheet = (spec) => {
    const labelId = uid('stp');
    const err = fieldError();
    const hint = spec.hint ? h('p', { class: 'field__hint', id: uid('hint') }, spec.hint) : null;
    const saver = debounced((v) => spec.onSave(v));
    const stepper = numStepper({
      value: spec.value, min: spec.min, max: spec.max, step: spec.step ?? 1, decimals: spec.decimals ?? 0,
      snap: !!spec.snap, unit: spec.unit ?? '', labelledBy: labelId, format: spec.format ?? null,
      parse: spec.parse ?? null, inputmode: spec.inputmode ?? null,
      describedBy: [hint?.id, err.el.id].filter(Boolean).join(' '),
      onChange: (v) => {
        saver.push(v);
        spec.onLive?.(v);
      },
      onMessage: (key, params) => err.show(key, params),
    });
    const label = h('span', { class: 'field__label u-sr', id: labelId }, spec.title);
    const content = [
      spec.lead ? h('p', { class: 'sheet__lead' }, spec.lead) : null,
      h('div', { class: 'field' }, label, stepper.el, hint, err.el),
      spec.extra ? spec.extra(stepper) : null,
    ];
    const actions = spec.clear ? h('button', { class: 'btn btn--text', type: 'button', onClick: () => {
      saver.cancel();
      spec.clear.onClear();
      closeSheet?.();
    } }, spec.clear.label) : spec.confirm ? h('button', { class: 'btn btn--primary btn--xl', type: 'button', dataset: { fk: 'stepper-save' },
      onClick: () => {
        stepper.commit();
        saver.push(stepper.value);   // saved when the sheet closes, also unchanged
        closeSheet?.();
      } }, icon('check'), t('common.save')) : null;
    openSheet(content, {
      title: spec.title, actions, initialFocus: stepper.valueEl,
      onClose: () => {
        stepper.commit();
        saver.flush();
        stepper.destroy();
        spec.onClose?.();
      },
    });
  };

  const openListSheet = ({ title, lead, options, value, onPick }) => {
    let chosen = null;
    const rows = options.map((opt) => {
      const on = opt.value === value;
      const btn = h('button', { class: 'list-row', type: 'button', role: 'radio', aria: { checked: String(on) } },
        h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, opt.label)),
        h('span', { class: 'list-row__value' }, on ? icon('check') : null));
      btn.addEventListener('click', () => {
        if (opt.value !== value) onPick(opt.value);
        closeSheet?.();
      });
      if (on) chosen = btn;
      return btn;
    });
    openSheet([lead ? h('p', { class: 'sheet__lead' }, lead) : null,
      h('div', { class: 'list', role: 'radiogroup', 'aria-label': title }, rows)],
    { title, initialFocus: chosen ?? undefined });
  };

  const openNameSheet = () => {
    const id = uid('name');
    const input = h('input', { class: 'input', id, type: 'text', value: S().profile.name ?? '',
      maxlength: String(LIMITS.nameLength), autocomplete: 'given-name', enterkeyhint: 'done',
      'aria-describedby': `${id}-hint` });
    const saver = debounced((v) => save({ profile: { name: v } }));
    input.addEventListener('input', () => saver.push(input.value));
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      closeSheet?.();
    });
    openSheet(h('div', { class: 'field' }, h('label', { class: 'field__label', for: id }, t('set.you.name')), input,
      h('p', { class: 'field__hint', id: `${id}-hint` }, t('set.you.name.help'))), {
      title: t('set.you.name'), initialFocus: input,
      onClose: () => saver.flush(),
    });
  };

  // D54: the weight is a weigh-in — it goes into the weight log, whose latest entry is the profile weight
  const openWeightSheet = () => openWeighInSheet(ctx, { openSheet });

  /**
   * 2.1 (PLAN §5): Profile › Height gives the existing profile.heightCm a row (cm, or inches in imperial). D54: in
   * imperial the stepper shows feet and inches ("5 ft 10 in") and reads "5'10", "5 10" or a number of inches.
   */
  const openHeightSheet = () => {
    const units = S().units;
    const v = heightView(S().profile.heightCm, units);
    const feet = units === 'imperial'
      ? { unit: '', format: (val) => feetInchesText(val), parse: (text, lim) => parseFeetInches(text, lim), inputmode: 'text' }
      : {};
    openStepperSheet({
      title: t('set.you.height'), lead: t('set.you.height.help'), ...v, ...feet,
      onSave: (val) => save({ profile: { heightCm: heightFromView(val, units), heightSet: true } }),
      confirm: knownHeight(S().profile) === null,   // 4.0: nobody gave it yet — the height shown may well be right
    });
  };

  // D54: Profile › Date of birth (the exact age; the year follows the date)
  const openAgeSheet = () => openBirthDateSheet(ctx, { save, openSheet });

  const openRestHrSheet = () => {
    const p = S().profile;
    openStepperSheet({
      title: t('set.you.restHr'), lead: t('set.you.restHr.help'), value: p.restHr ?? 60, ...LIMITS.restHr,
      unit: t('unit.bpm'),
      onSave: (val) => save({ profile: { restHr: val } }),
      clear: p.restHr === null ? null : { label: t('common.notSet'), onClear: () => save({ profile: { restHr: null } }) },
    });
  };

  const openWeeklySheet = () => {
    openStepperSheet({
      title: t('set.goals.weekly'), lead: t('set.goals.weekly.help'), value: S().goals.weeklyMinutes,
      ...LIMITS.weeklyMinutes, snap: true, unit: t('unit.min'),
      onSave: (val) => save({ goals: { weeklyMinutes: val } }),
    });
  };

  /** 3.2 (E8, D48): General › Activities — a switch per kind (4.0.1: Machines' switches the bike too, ACTIVITY_ROWS). */
  const openActivitiesSheet = () => {
    const rows = ACTIVITY_ROWS.map(({ id, kinds }) => {
      const isOn = () => kinds.some((k) => activityOn(S(), k));
      const sw = h('button', { class: 'switch', type: 'button', role: 'switch', 'aria-checked': String(isOn()),
        'aria-label': t(`act.${id}`), dataset: { fk: `act-${id}` }, onClick: () => {
          const on = !isOn();
          sw.setAttribute('aria-checked', String(on));
          save({ activities: Object.fromEntries(kinds.map((k) => [k, on])) });
        } }, h('span', { class: 'switch__thumb' }));
      const row = h('div', { class: 'list-row list-row--static' },
        h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, t(`act.${id}`))), sw);
      row.addEventListener('click', (e) => { if (!sw.contains(e.target)) sw.click(); });
      return row;
    });
    openSheet(h('div', { class: 'act-sheet' }, h('p', { class: 'set-lead' }, t('act.lead')), h('div', { class: 'list' }, rows)),
      { title: t('set.activities') });
  };

  /** 2.1 (PLAN §5, D38): Goals › Strength days a week, 0–7; 0 reads "Off". */
  const openStrengthDaysSheet = () => {
    openStepperSheet({
      title: t('set.goals.strengthDays'), lead: t('set.goals.strengthDays.help'), value: S().goals.strengthDays,
      ...LIMITS.strengthDays, format: strengthDaysText,
      onSave: (val) => save({ goals: { strengthDays: val } }),
    });
  };

  /** 2.1 (PLAN §5): Strength › Rest between sets, the rest a new Sets exercise starts with — after each set and before
   *  the next exercise — 0:00–5:00 in 15 s steps (m:ss). 2.1 fix C-settings: typed on a keyboard that has ':'
   *  ("1:30"), or a number of seconds ("90"), as the hint under the stepper says; a time off the grid says so. */
  const openRestSheet = () => {
    openStepperSheet({
      title: t('set.strength.restSet'), lead: t('set.strength.restSet.help'),
      value: S().strength.restSetSec, ...LIMITS.restSetSec, snap: true, format: fmtDuration, parse: parseRestText,
      inputmode: 'text', hint: t('set.strength.rest.typed', { clock: { sec: 90 }, seconds: 90 }),
      onSave: (val) => save({ strength: { restSetSec: val } }),
    });
  };

  /** 3.6 (D52): Strength › − and + buttons — the seconds the player's − and + take off or give, 1–60. */
  const openAdjustSheet = () => {
    openStepperSheet({
      title: t('play.adjust'), lead: t('play.adjust.help'), value: S().strength.adjustSec, ...LIMITS.adjustSec,
      unit: 's', onSave: (val) => save({ strength: { adjustSec: val } }),
    });
  };

  const openLevelsSheet = () => {
    openStepperSheet({
      title: t('set.bike.levels'), lead: t('set.bike.levels.help'), value: S().bike.levels, ...LIMITS.levels,
      onSave: (val) => save({ bike: { levels: val } }),
    });
  };

  const openCalibrationSheet = () => {
    const start = S().bike.powerCalibration;
    let current = start;
    const example = h('p', { class: 'dq' }, icon('info'), h('span', null, ''));
    const showExample = (pct) => setText(example.lastChild,
      t('set.cal.example', { w: calibrationExampleW(pct, S().bike.levels) }));
    showExample(start);
    const applyBtn = h('button', { class: 'btn btn--sm', type: 'button' }, icon('refresh'), t('set.bike.calibration.apply'));
    applyBtn.addEventListener('click', () => {
      // closeSheet() commits a value still being typed (onLive sets `current`) and flushes the debounced save, but
      // that save lands a microtask later: apply the value now, so the recalculation reads the new calibration.
      closeSheet?.();
      applyCalibrationNow(ctx, current);
      runRecalc();
    });
    openStepperSheet({
      title: t('set.bike.calibration'), value: start, ...LIMITS.powerCalibration, snap: true, unit: '%',
      onLive: (v) => {
        current = v;
        showExample(v);
      },
      onSave: (val) => save({ bike: { powerCalibration: val } }),
      extra: () => h('div', { class: 'stack' }, example,
        h('p', { class: 'field__hint' }, t('set.cal.note')), h('div', { class: 'row' }, applyBtn)),
      onClose: () => { if (current !== start) refresh(); },
    });
  };

  const openMaxHrSheet = () => {
    const p = S().profile;
    const fromAge = effectiveMaxHr({ ...p, maxHr: null }, Date.now());
    const saver = debounced((v) => save({ profile: { maxHr: v } }));
    const field = numberField({ label: t('set.you.maxHr'), value: p.maxHr ?? fromAge ?? 180, limits: LIMITS.maxHr,
      onValid: (v) => saver.push(v) });
    const choices = choiceGroup({
      label: t('set.you.maxHr'), value: p.maxHr !== null ? 'known' : 'age',
      options: [
        { value: 'age', title: t('set.you.maxHr.age', { n: fromAge }),
          sub: fromAge === null ? `${t('set.you.age')} · ${t('common.notSet')}` : undefined },
        { value: 'known', title: t('set.you.maxHr.known'), field: field.el },
      ],
      onPick: (v) => {
        if (v === 'age') {
          saver.cancel();
          save({ profile: { maxHr: null } });
        } else {
          field.commit();
          field.focus();
        }
      },
    });
    openSheet([h('p', { class: 'sheet__lead' }, t('set.you.maxHr.help')), choices.el], {
      title: t('set.you.maxHr'),
      onClose: () => saver.flush(),
    });
  };

  const openFtpSheet = () => {
    const p = S().profile;
    const startFtp = p.ftp;
    let target = startFtp;
    const eff = effectiveFtp(p);
    const saver = debounced((w) => {
      target = w;
      save({ profile: { ftp: w, ftpSource: 'user', ftpSetAt: Date.now() } });
    });
    const field = numberField({ label: t('set.you.ftp'), value: p.ftp ?? eff?.watts ?? null, limits: LIMITS.ftp,
      onValid: (w) => saver.push(w) });
    const provisionalNote = h('p', { class: 'field__hint' }, t('explain.ftp.howProvisional'));
    const suggestSlot = h('div', { class: 'stack' });
    const syncNote = (mode) => { provisionalNote.hidden = mode !== 'auto'; };
    const choices = choiceGroup({
      label: t('set.you.ftp'), value: p.ftp !== null ? 'know' : 'auto',
      options: [
        { value: 'know', title: t('set.ftp.know'), sub: t('onb.2.ftpKnowSub'), field: field.el },
        { value: 'auto', title: t('set.ftp.auto'), sub: t('set.ftp.autoSub') },
      ],
      onPick: (mode) => {
        syncNote(mode);
        if (mode === 'auto') {
          saver.cancel();
          target = null;
          save({ profile: { ftp: null, ftpSource: null, ftpSetAt: Date.now() } });
        } else {
          field.commit();
          field.focus();
        }
      },
    });
    syncNote(choices.value);
    openSheet([h('p', { class: 'sheet__lead' }, t('set.you.ftp.help')),
      h('div', { class: 'stack' }, choices.el, provisionalNote, suggestSlot)], {
      title: t('set.you.ftp'),
      onClose: () => {
        saver.flush();
        if (target !== startFtp) ftpChangedToast();
      },
    });
    const sheetClose = closeSheet;
    loadRides().then((rides) => {
      if (state.disposed || closeSheet !== sheetClose) return;
      const sug = ftpSuggestion(rides, S().profile);
      if (!sug) return;
      const text = sug.provisional ? t('ftp.suggest.provisional')
        : t('ftp.suggest.progress', { best: fmtInt(sug.best20), date: fmtDayLabel(sug.date), ftp: sug.watts,
          current: sug.current });
      const use = h('button', { class: 'btn btn--sm', type: 'button' }, t('ftp.use', { ftp: sug.watts }));
      const card = h('section', { class: 'card card--accent ftp-suggest' }, h('p', null, text), h('div', { class: 'row' }, use));
      use.addEventListener('click', () => {
        saver.cancel();
        target = sug.watts;
        save({ profile: { ftp: sug.watts, ftpSource: 'suggested', ftpSetAt: Date.now() } });
        field.set(sug.watts);
        choices.set('know');
        syncNote('know');
        card.remove();
      });
      suggestSlot.append(card);
    }).catch(() => {});
  };

  const ftpChangedToast = () => {
    ctx.ui.toast(t('ftp.applied'), { action: { label: t('ftp.applyEarlier'), onClick: () => runRecalc() } });
  };

  const openBikeSheet = () => {
    const bike = ctx.bike;
    const sim = bike?.isSim === true;
    const st = sim ? 'idle' : bike?.state;
    const name = (!sim && bike?.info?.name) || S().bike.lastName;
    const connected = st === 'connected';
    const actions = [];
    const btn = (cls, label, onClick, ic) => {
      const b = h('button', { class: cls, type: 'button' }, ic ? icon(ic) : null, label);
      b.addEventListener('click', onClick);
      actions.push(b);
    };
    if (sim) {
      if (!rideActive()) btn('btn btn--primary btn--xl', t('demo.leave'), () => { closeSheet?.(); ctx.stopDemo(); });
    } else if (!connected) {
      if (name && bike?.canReconnect) {
        btn('btn btn--primary btn--xl', t('bike.reconnect'), () => { ctx.reconnectBike(); closeSheet?.(); }, 'bluetooth');
      } else {
        btn('btn btn--primary btn--xl', t(name ? 'bike.connect' : 'bike.find'),
          () => { ctx.connectBike(); closeSheet?.(); }, 'bluetooth');   // connectBike() first: the chooser needs the tap
      }
    } else if (!rideActive()) {
      btn('btn btn--ghost', t('bike.disconnect'), () => { ctx.disconnectBike(); closeSheet?.(); });
    }
    if (name && !rideActive()) btn('btn btn--text btn--danger', t('set.bike.forget'), () => forgetBike(name));
    btn('btn btn--text', t('bike.notListed'), () => withSheets((m) => m.openBikeNotListedSheet(ctx)));
    const status = rowStatusText();
    const body = h('div', { class: 'list' }, h('div', { class: 'list-row list-row--static' },
      h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, t('conn.status'))),
      h('span', { class: 'list-row__value' }, status)));
    openSheet(body, { title: name || t('bike.yourBike'), actions });
  };

  const forgetBike = async (name) => {
    closeSheet?.();
    const ok = await ctx.ui.confirm({ title: t('set.bike.forget'), body: t('set.bike.forgetConfirm', { name }),
      okText: t('set.bike.forget'), danger: true });
    if (!ok || state.disposed) return;
    if (ctx.forgetBike) {
      // the real bike lets go of its device too (also while the demo runs): the next connection uses the chooser
      try { await ctx.forgetBike(); } catch (err) { console.error('[settings] forget', err); }
    } else if (!ctx.bike?.isSim && ctx.bike?.state !== 'idle' && ctx.bike?.state !== 'disconnected') {
      try { await ctx.disconnectBike(); } catch (err) { console.error('[settings] disconnect', err); }
    }
    await save({ bike: { lastId: null, lastName: null } });
  };

  /**
   * 3.14.1 (D56, UX §7.70) Bike rides › Start automatically when I pedal: Ask first · Ask, and wait for my tap · Start
   * without asking · Off (`.choice` rows, saved at once), then the pedalling seconds before the question — or the
   * start — and, for Ask first, the seconds to answer (steppers, saved as they change).
   */
  const openAutoStartSheet = () => {
    const ride = S().ride;
    const plan = autoStartPlan(ride);
    const stepperField = (labelKey, value, limits, saveSec) => {
      const saver = debounced(saveSec);
      const label = h('span', { class: 'field__label', id: uid('as') }, t(labelKey));
      const stepper = numStepper({ value, ...limits, unit: 's', labelledBy: label.id, onChange: (v) => saver.push(v) });
      return { el: h('div', { class: 'field as-set__field' }, label, stepper.el), label, stepper, saver };
    };
    const after = stepperField('set.riding.autoStart.after', plan.afterSec, LIMITS.autoStartSec,
      (v) => save({ ride: { autoStartSec: v } }));
    const wait = stepperField('set.riding.autoStart.wait', ride.autoStartWaitSec, LIMITS.autoStartWaitSec,
      (v) => save({ ride: { autoStartWaitSec: v } }));
    const show = (v) => {
      after.el.hidden = v === 'off';
      wait.el.hidden = v !== 'ask';
      setText(after.label, t(v === 'start' ? 'set.riding.autoStart.afterStart' : 'set.riding.autoStart.after'));
    };
    const value = plan.on ? plan.mode : 'off';
    const choices = choiceGroup({
      label: t('set.riding.autoStart'), value,
      options: [...AUTO_START_MODES, 'off'].map((v) => ({ value: v, title: t(`set.riding.autoStart.${v}`),
        sub: t(`set.riding.autoStart.${v}.sub`) })),
      onPick: (v) => {
        show(v);
        save({ ride: v === 'off' ? { autoStart: false } : { autoStart: true, autoStartMode: v } });
      },
    });
    show(value);
    openSheet([h('p', { class: 'sheet__lead' }, t('set.riding.autoStart.help')),
      h('div', { class: 'stack as-set' }, choices.el, after.el, wait.el)], {
      title: t('set.riding.autoStart'),
      onClose: () => {
        for (const f of [after, wait]) {
          f.stepper.commit();
          f.saver.flush();
          f.stepper.destroy();
        }
      },
    });
  };

  const openAutoLapSheet = () => {
    const units = S().units;
    openListSheet({
      title: t('set.riding.autoLap'), value: autoLapOption(S().ride),
      options: AUTO_LAP_OPTIONS.map((v) => ({ value: v, label: t(`set.riding.autoLap.${v}`, { units }) })),
      onPick: (v) => save({ ride: autoLapPatch(v, units) }),
    });
  };

  /** Settings › General › Language (2.2, UX §7.41): the phone's · English · Français · Deutsch, a list sheet like Theme;
   *  app.js reloads in the new language. Refused during a ride or a workout (a reload would cut it). */
  const langLabel = (v) => (v === 'auto'
    ? t('set.lang.auto', { lang: t(`set.lang.${phoneLang(globalThis.navigator?.languages ?? [])}`) })
    : t(`set.lang.${v}`));
  const langBusy = () => rideActive() || document.documentElement.dataset.player === 'active';
  const openLanguageSheet = () => {
    if (langBusy()) {
      ctx.ui.toast(t('set.lang.busy'));
      return;
    }
    openListSheet({
      title: t('set.lang.title'), lead: t('set.lang.lead'), value: S().language,
      options: OPTIONS.language.map((v) => ({ value: v, label: langLabel(v) })),
      onPick: (v) => save({ language: v }),
    });
  };
  /** The hint under the Language row when the phone has voices but none in this language (spoken cues need one). */
  const noVoiceHint = () => {
    try {
      const list = globalThis.speechSynthesis?.getVoices?.() ?? [];
      const base = LANG;
      if (base === 'en' || !list.length) return null;
      return list.some((v) => String(v?.lang ?? '').toLowerCase().startsWith(base)) ? null : t('set.lang.noVoice');
    } catch {
      return null;
    }
  };

  /** Settings › General › Theme (1.2, UX §5.7, §7.23): Dark · Light · Match phone; the pick saves and paints at once. */
  const openThemeSheet = () => openListSheet({
    title: t('set.app.theme'), value: S().display.theme,
    options: OPTIONS.theme.map((v) => ({ value: v, label: t(`set.app.theme.${v}`) })),
    onPick: (v) => save({ display: { theme: v } }),
  });

  /** Settings › General › Zone colours (1.5, UX §5.7, §7.35): Standard · Colour-blind friendly, a list sheet like
   *  Theme with the help text as its lead; app.js paints the pick at once. */
  const openZoneColorsSheet = () => openListSheet({
    title: t('set.app.zoneColors'), lead: t('set.app.zoneColors.help'), value: S().display.zoneColors,
    options: OPTIONS.zoneColors.map((v) => ({ value: v, label: t(`set.app.zoneColors.${v}`) })),
    onPick: (v) => save({ display: { zoneColors: v } }),
  });

  /** Settings › Strength › My equipment (2.1 H5's sheet); the row's line follows the library ('library' events). */
  const openEquipment = () => {
    let close = null;
    close = track(deps.openEquipmentSheet(ctx, { onClose: () => {
      closers.delete(close);
      refresh();
    } }));
  };

  /** Settings › Strength › Rep sets (2.0 H7's row of the Workout options sheet): Wait for Done · End on their own, a
   *  list sheet like Theme (the choices are phrases, too long for a segment) with the row's help as its lead. */
  const openRepSetsSheet = () => {
    const spec = optionSpec('repSets');
    openListSheet({ title: spec.title, lead: spec.sub, value: spec.value, options: spec.options,
      onPick: (v) => saveOption('repSets', v) });
  };

  /** Customise ride screen (D14, UX §5.7.1): the schematic of the Main page; a tap on a slot shows its picker in the
   *  same sheet; a pick saves at once (swapping with the slot that showed the metric) and returns to the schematic.
   *  3.15 (D58, UX §7.72): the sheet opens on the ride screen's pages — Main (the schematic; a tile may show nothing,
   *  and a tile that averages starts on the mode chosen here), All numbers, Graph and Laps (screen-sheets.js) — and
   *  Reset to default resets the view it is on (on the pages' list: all of them). */
  const openLayoutSheet = () => {
    const sheetOffs = [];
    const viewHead = (titleKey, onBack) => {
      const back = h('button', { class: 'btn btn--text layout-pick__back', type: 'button' }, icon('chevron-left'),
        t('common.back'));
      back.addEventListener('click', onBack);
      return { back, el: h('div', { class: 'layout-pick__head' }, back, h('h3', { class: 'layout-pick__title' }, t(titleKey))) };
    };
    // the pages' list
    const pageRows = {};
    const listView = h('div', { class: 'scr-pages' }, h('p', { class: 'sheet__lead' }, t('scr.lead')),
      h('div', { class: 'list' }, ['main', ...SCREEN_PAGES].map((page) => {
        const value = h('span', { class: 'list-row__value' });
        const btn = h('button', { class: 'list-row', type: 'button', dataset: { page } },
          h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' },
            t(page === 'main' ? 'scr.page.main' : `page.${page}`))), value, icon('chevron-right', 'list-row__chev'));
        btn.addEventListener('click', () => showView(page));
        pageRows[page] = { btn, value };
        return btn;
      })), h('p', { class: 'field__hint' }, t('set.applyNext')));
    const lead = h('p', { class: 'sheet__lead' }, t('layout.lead'));
    const mapEl = h('div', { class: 'layout-map', role: 'group', 'aria-label': t('set.riding.layout') });
    const note = h('p', { class: 'field__hint' }, t('set.applyNext'));
    const mainHead = viewHead('scr.page.main', () => showView('list', 'main'));
    const mapView = h('div', { class: 'layout-ed__map', hidden: true }, mainHead.el, lead, mapEl, note);
    const pickTitle = h('h3', { class: 'layout-pick__title', id: uid('pick') });
    const backBtn = h('button', { class: 'btn btn--text layout-pick__back', type: 'button' }, icon('chevron-left'),
      t('common.back'));
    const pickList = h('div', { class: 'list', role: 'radiogroup', 'aria-labelledby': pickTitle.id });
    const modeTitle = h('h3', { class: 'overline scr-page__head', id: uid('mode') });
    const modeList = h('div', { class: 'list', role: 'radiogroup', 'aria-labelledby': modeTitle.id });
    const modeBox = h('div', { class: 'scr-modes', hidden: true }, modeTitle, modeList);
    const pickView = h('div', { class: 'layout-pick', hidden: true },
      h('div', { class: 'layout-pick__head' }, backBtn, pickTitle), modeBox, pickList);
    const resetBtn = h('button', { class: 'btn btn--ghost', type: 'button' }, icon('refresh'), t('layout.reset'));
    const editors = Object.fromEntries(SCREEN_PAGES.map((page) => {
      const ed = pageEditor(page, { S, save });
      const head = viewHead(`page.${page}`, () => showView('list', page));
      return [page, { ed, head, el: h('div', { class: 'scr-view', hidden: true, dataset: { view: page } }, head.el, ed.el) }];
    }));
    const slotBtns = Object.fromEntries(SLOT_KEYS.map((slot) => {
      const btn = h('button', { class: `layout-map__slot layout-map__slot--${slot}`, type: 'button', dataset: { slot } });
      btn.addEventListener('click', () => showPicker(slot));
      mapEl.append(btn);
      return [slot, btn];
    }));
    let view = 'list';
    let editing = null;
    let busy = false;
    const bike = () => layoutBike(S(), ctx.bike?.capabilities ?? null, { hrmConnected: ctx.hrm?.state === 'connected' });
    const metricName = (m) => t(m === HIDDEN_TILE ? 'scr.tile.none' : `layout.metric.${m}`);
    const mainIsDefault = () => !S().display.layout && !Object.keys(validateTileStart(S().display.tileStart)).length;
    const pageIsDefault = (page) => {
      const p = S().display.pages ?? {};
      if (p.off?.includes(page)) return false;
      if (page === 'numbers') return p.now == null && p.ride == null && p.lapsMini !== false;
      if (page === 'graph') return pagesAreDefault({ graphWindow: p.graphWindow, graphLanes: p.graphLanes, graphZones: p.graphZones });
      return p.lapStats == null && p.lapTable !== false;
    };
    const DEFAULT_PART = { numbers: { now: null, ride: null, lapsMini: true },
      graph: { graphWindow: 'whole', graphLanes: ['hr', 'cadence', 'level'], graphZones: 'auto' },
      laps: { lapStats: null, lapTable: true } };

    const renderList = () => {
      pageRows.main.value.textContent = t(mainIsDefault() ? 'set.riding.layout.auto' : 'set.riding.layout.custom');
      for (const page of SCREEN_PAGES) pageRows[page].value.textContent = pageValue(S(), page);
    };

    const renderMap = () => {
      const shown = layoutShown(S(), bike());
      for (const slot of SLOT_KEYS) {
        const m = shown[slot];
        const btn = slotBtns[slot];
        const name = m ? metricName(m) : DASH;
        const kind = slot === 'hero' ? h('span', { class: 'layout-map__kind' }, t('layout.slot.hero')) : null;
        const ic = m === HIDDEN_TILE ? 'close' : LAYOUT_ICONS[m] ?? 'info';   // 3.15: a tile that shows nothing
        btn.replaceChildren(...[kind, h('span', { class: 'layout-map__name' }, m ? icon(ic) : null,
          h('span', null, name))].filter(Boolean));
        btn.classList.toggle('is-hidden', m === HIDDEN_TILE);
        btn.setAttribute('aria-label', t('sr.layoutSlot', { slot: t(`layout.slot.${slot}`), metric: name }));
      }
    };

    const renderReset = () => {
      resetBtn.hidden = view === 'pick';
      resetBtn.disabled = view === 'list' ? mainIsDefault() && pagesAreDefault(S().display.pages)
        : view === 'main' ? mainIsDefault() : !SCREEN_PAGES.includes(view) || pageIsDefault(view);
    };

    /** One view of the sheet at a time: the list, Main's schematic, a page's editor (the picker: showPicker). */
    function showView(next, focusPage = null) {
      view = next;
      editing = null;
      listView.hidden = next !== 'list';
      mapView.hidden = next !== 'main';
      pickView.hidden = true;
      for (const page of SCREEN_PAGES) editors[page].el.hidden = next !== page;
      if (next === 'list') {
        renderList();
        if (focusPage) pageRows[focusPage]?.btn.focus();
      } else if (next === 'main') {
        renderMap();
        mainHead.back.focus();
      } else {
        editors[next].ed.render();
        editors[next].head.back.focus();
      }
      renderReset();
      listView.closest('.sheet__body')?.scrollTo?.({ top: 0 });
    }

    const showMap = (focusSlot = null) => {
      view = 'main';
      editing = null;
      pickView.hidden = true;
      mapView.hidden = false;
      renderMap();
      renderReset();
      if (focusSlot) slotBtns[focusSlot]?.focus();
    };

    const pick = (slot, metric) => {
      if (busy) return;
      busy = true;
      const next = layoutAfterPick(layoutShown(S(), bike()), slot, metric);
      save({ display: { layout: next } }).finally(() => {
        busy = false;
        if (!state.disposed && editing === slot) showMap(slot);
      });
    };

    /** 3.15 (D58): how a tile showing `metric` starts each ride — its five modes, named as the tile names them. */
    const renderModes = (slot, metric) => {
      const on = MODE_METRICS.includes(metric);
      modeBox.hidden = !on;
      if (!on) return;
      const chosen = validateTileStart(S().display.tileStart)[metric] ?? homeModeOf(metric);
      modeTitle.textContent = t('scr.tile.starts');
      modeList.replaceChildren(...TILE_MODES.map((mode) => {
        const checked = mode === chosen;
        const row = h('button', { class: 'list-row', type: 'button', role: 'radio', aria: { checked: String(checked) },
          dataset: { mode } }, h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' },
          t(modeNameKey(metric, mode)))), h('span', { class: 'list-row__value' }, checked ? icon('check') : null));
        row.addEventListener('click', () => {
          if (checked || busy) return;
          busy = true;
          const next = { ...validateTileStart(S().display.tileStart) };
          if (mode === homeModeOf(metric)) delete next[metric];
          else next[metric] = mode;
          save({ display: { tileStart: next } }).finally(() => {
            busy = false;
            if (state.disposed || editing !== slot) return;
            renderModes(slot, metric);
            modeList.querySelector(`[data-mode="${mode}"]`)?.focus();
            renderReset();
          });
        });
        return row;
      }));
    };

    /** @param {string} slot @param {string|null} [focusMetric] keep focus on this row (a re-render), else the checked one */
    function showPicker(slot, focusMetric = null) {
      const again = editing === slot && focusMetric !== null;
      editing = slot;
      view = 'pick';
      const b = bike();
      const shown = layoutShown(S(), b);
      setText(pickTitle, t(`layout.slot.${slot}`));
      renderModes(slot, shown[slot]);
      let checkedRow = null;
      let firstRow = null;
      const rows = layoutOptions(slot, shown, b.has).map((o) => {
        const sub = o.metric === HIDDEN_TILE ? t('scr.tile.noneSub')
          : o.disabled ? (o.why ? t(o.why) : '')
            : o.swap ? t('layout.swap', { slot: t(`layout.slot.${o.swap}`) })
              : o.from ? t('layout.from', { slot: t(`layout.slot.${o.from}`) }) : '';
        const row = h('button', { class: 'list-row', type: 'button', role: 'radio', aria: { checked: String(o.checked) },
          disabled: o.disabled, dataset: { metric: o.metric } },
        icon(o.metric === HIDDEN_TILE ? 'close' : LAYOUT_ICONS[o.metric] ?? 'info', 'list-row__ic'),
        h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, metricName(o.metric)),
          sub ? h('span', { class: 'list-row__sub' }, sub) : null),
        h('span', { class: 'list-row__value' }, o.checked ? icon('check') : null));
        row.addEventListener('click', () => {
          if (o.checked) showMap(slot);
          else pick(slot, o.metric);
        });
        if (o.checked) checkedRow = row;
        if (!o.disabled) firstRow ??= row;
        return row;
      });
      pickList.replaceChildren(...rows);
      mapView.hidden = true;
      renderReset();
      pickView.hidden = false;
      if (again) {
        const same = rows.find((r) => r.dataset.metric === focusMetric && !r.disabled);
        if (same) same.focus();
        return;
      }
      pickView.closest('.sheet__body')?.scrollTo?.({ top: 0 });
      (checkedRow ?? firstRow ?? backBtn).focus();
    }

    backBtn.addEventListener('click', () => showMap(editing));
    resetBtn.addEventListener('click', () => {
      if (busy || resetBtn.disabled) return;
      busy = true;
      const pages = S().display.pages ?? {};
      const patch = view === 'list' ? { display: { layout: null, tileStart: {}, pages: null } }
        : view === 'main' ? { display: { layout: null, tileStart: {} } }
          : { display: { pages: { ...pages, ...DEFAULT_PART[view], off: (pages.off ?? []).filter((k) => k !== view) } } };
      const at = view;
      save(patch).finally(() => {
        busy = false;
        if (state.disposed) return;
        if (at === 'main') showMap('hero');
        else showView(at);
      });
    });
    const sync = () => {   // settings or the bike changed elsewhere: redraw in place, focus stays where it was
      if (state.disposed) return;
      const focused = pickList.contains(globalThis.document?.activeElement) ? globalThis.document.activeElement : null;
      if (editing) showPicker(editing, focused?.dataset?.metric ?? '');
      else if (view === 'main') renderMap();
      else if (view === 'list') renderList();
      renderReset();
    };
    for (const [emitter, type] of [[ctx.events, 'settings'], [ctx.bike, 'info'], [ctx.bike, 'source']]) {
      if (typeof emitter?.on === 'function') sheetOffs.push(emitter.on(type, () => { if (!busy) sync(); }));
    }
    renderList();
    renderReset();
    openSheet([listView, mapView, pickView, ...SCREEN_PAGES.map((page) => editors[page].el)], {
      title: t('layout.title'), cls: 'sheet--layout', actions: resetBtn, initialFocus: pageRows.main.btn,
      onClose: () => { for (const off of sheetOffs.splice(0)) off?.(); },
    });
  };

  /** Every reminder in one place (docs/reminders.md): General › Reminders, also ?open=reminders. */
  const openAllReminders = () => import('../all-reminders.js')
    .then((mod) => { if (!state.disposed) closeSheet = mod.openAllReminders(ctx); })
    .catch(toastError);
  let remindersCount = null;   // the row's value: how many this phone posts, once all-reminders.js is loaded
  const allRemindersValue = () => {
    if (!ctx.phone) return '';
    if (remindersCount === null) {
      remindersCount = 0;
      import('../all-reminders.js').then((mod) => {
        remindersCount = mod.remindersOn;
        if (!state.disposed) refresh();
      }).catch(() => {});
    }
    const n = typeof remindersCount === 'function' ? remindersCount(ctx) : 0;
    return n ? t('rem.title.on', { n }) : '';
  };
  /** 3.15 (D58): General › Home-screen widget — also what the widget's configure screen opens (?open=widget). */
  const openWidget = () => openWidgetSheet({ openSheet, save, S });
  /** 4.16: General › Shortcuts — the app icon's menu, and one on the home screen (the app only). */
  const openShortcuts = async () => {
    const { openShortcutsSheet } = await import('../shortcuts-sheet.js');
    openShortcutsSheet(ctx, { openSheet });
  };

  const openTextSheet = (title, text) => openSheet(h('p', { class: 'sheet__lead' }, text), { title });

  const openAboutSheet = () => {
    openSheet(h('div', { class: 'stack' },
      h('p', null, h('b', null, `${t('app.name')} ${ctx.version ?? ''}`.trim())),
      h('p', { class: 'sheet__lead' }, t('app.tagline')),
      h('p', null, t('app.promise')),
      h('p', { class: 'dq' }, icon('shield'), h('span', null, t('set.privacy'))),
      h('p', { class: 'dq' }, icon('map'), h('span', null, t('map.privacy')))), { title: t('set.about') });
  };

  // ---- data actions ----
  const loadRides = async () => {
    if (state.rides) return state.rides;
    try {
      state.rides = await ctx.db.rides.list();
    } catch (err) {
      console.error('[settings] rides.list', err);
      state.rides = [];
    }
    return state.rides;
  };
  const reloadRides = () => {
    state.rides = null;
    loadRides().then(refresh);
  };

  const loadStorage = () => {
    Promise.resolve()
      .then(() => ctx.db.estimate())
      .then((est) => { state.storage = est ?? null; })
      .catch(() => { state.storage = null; })
      .finally(() => {
        state.storageLoaded = true;
        refresh();
      });
  };

  const runRecalc = async (rowEl = rows.recalc) => {
    if (state.busy.has('recalc')) return;
    state.busy.add('recalc');
    setBusy(rowEl, true);
    try {
      const ids = await recalcAllRides(ctx.db, S());
      ctx.events?.emit?.('ride-updated', { ids, reason: 'recalculate' });
      if (!state.disposed) reloadRides();
      ctx.ui.toast(t('set.recalcDone', { n: ids.length }));
    } catch (err) {
      toastError(err);
    } finally {
      state.busy.delete('recalc');
      setBusy(rowEl, false);
    }
  };

  const confirmRecalc = async () => {
    const ok = await ctx.ui.confirm({ title: t('set.recalc'), body: t('set.recalcConfirm'), okText: t('set.recalc') });
    if (ok && !state.disposed) runRecalc();
  };

  const backup = async (e, rowEl) => {
    if (state.busy.has('backup')) return;
    state.busy.add('backup');
    setBusy(rowEl, true);
    try {
      await backupAllRides(ctx);
    } catch (err) {
      toastError(err);
    } finally {
      state.busy.delete('backup');
      setBusy(rowEl, false);
    }
  };

  const filePicker = h('input', { type: 'file', accept: '.json,.txt,application/json,text/plain', hidden: true,
    tabindex: '-1', 'aria-hidden': 'true' });
  filePicker.addEventListener('change', async () => {
    const file = filePicker.files?.[0];
    filePicker.value = '';
    if (!file || state.disposed) return;
    let text = '';
    try {
      text = await file.text();
    } catch (err) {
      toastError(err);
      return;
    }
    let checked;
    try {
      checked = (ctx.db.parseBackup ?? parseBackup)(text);
    } catch {
      // 2.9.2, the wrong door: a shared workout, plan or session file picked here opens as its link would
      const shared = await import('../../core/share-code.js')
        .then((m) => (file.size <= m.SHARE_CAPS.file ? m.readShareFile(text).codes : [])).catch(() => []);
      if (shared.length && !state.disposed) {
        ctx.ui.toast(t('share.file.notBackup'), { kind: 'warn', action: { label: t('share.paste.show'),
          onClick: () => import('../share.js').then((m) => m.openAddSheet(ctx, shared[0]))
            .catch((err) => console.warn('[restore] share not loaded', err)) } });
        return;
      }
      ctx.ui.toast(t('restore.bad'), { kind: 'error' });
      return;
    }
    if (!state.disposed) openRestoreSheet(text, checked);
  });

  const openRestoreSheet = (text, checked) => {
    let mode = 'merge';
    const warn = h('p', { class: 'field__error', hidden: true }, icon('warning'),
      t(replaceWarnKey(checked, restoreReachesAccount(ctx))));
    const seg = segControl({ label: t('hist.restore'), value: mode,
      options: [{ value: 'merge', label: t('restore.merge') }, { value: 'replace', label: t('restore.replace') }],
      onPick: (v) => {
        mode = v;
        warn.hidden = v !== 'replace';
      } });
    const go = h('button', { class: 'btn btn--primary btn--xl', type: 'button' }, icon('upload'), t('restore.go'));
    go.addEventListener('click', async () => {
      if (go.classList.contains('is-busy')) return;
      go.classList.add('is-busy');
      try {
        // what is on this phone before the import decides whether a Merge also brings the settings back
        const withSettings = await settingsComeBack(ctx, mode);
        if (mode === 'replace') await backupAllRides(ctx);   // 4.16.1: a file to go back to first; without it nothing is deleted
        const res = await ctx.db.importBackup(text, { mode });
        await restoreLibrary(ctx, res, mode);   // 2.0: importBackup returns the file's library and never writes it
        await writeRestoredWeights(ctx.weights, res.weights, mode);   // D54: the weight log, the same way
        await ctx.health?.restore?.(res.health, mode);   // 4.0 (D59): the health trackers' logs
        const next = withSettings ? restoredSettings(S(), res.settings, res.exportedAt) : null;
        if (next) await save(next);
        ctx.events?.emit?.('ride-updated', { ids: null, reason: 'restore' });
        closeSheet?.();
        ctx.ui.toast(restoreToast(res, !!next));
        if (!state.disposed) reloadRides();
      } catch (err) {
        go.classList.remove('is-busy');
        if (err?.code === 'not-a-backup') ctx.ui.toast(t('restore.bad'), { kind: 'error' });
        else toastError(err);
      }
    });
    openSheet(h('div', null, h('p', { class: 'sheet__lead' }, backupHolds(checked)),
      h('div', { class: 'field' }, seg.el, warn)), { title: t('restore.title'), actions: go });
  };

  const deleteDemoRides = async (e, rowEl) => {
    const rides = await loadRides();
    const ids = demoRideIds(rides);
    if (!ids.length || state.disposed) return;
    const ok = await ctx.ui.confirm({ title: t('set.demoDeleteConfirm', { n: ids.length }),
      okText: t('set.demoDelete'), danger: true });
    if (!ok || state.disposed) return;
    setBusy(rowEl, true);
    try {
      await ctx.db.rides.deleteMany(ids);
      ctx.events?.emit?.('ride-deleted', { ids, reason: 'demo' });
      reloadRides();
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(rowEl, false);
    }
  };

  const deleteAll = async () => {
    const ok = await ctx.ui.confirm({ title: t('set.deleteAll'), body: t('set.deleteAll1'), okText: t('set.deleteAll'),
      danger: true });
    if (!ok || state.disposed) return;
    const id = uid('del');
    const input = h('input', { class: 'input', id, type: 'text', autocomplete: 'off', autocapitalize: 'characters',
      spellcheck: 'false', enterkeyhint: 'done' });
    const go = h('button', { class: 'btn btn--danger btn--block', type: 'button', disabled: true }, icon('trash'),
      t('set.deleteAll'));
    input.addEventListener('input', () => { go.disabled = !isDeleteConfirmText(input.value); });
    go.addEventListener('click', async () => {
      if (!isDeleteConfirmText(input.value) || go.classList.contains('is-busy')) return;
      go.classList.add('is-busy');
      try {
        await ctx.db.clearAll();
        await ctx.phone?.stopReminders?.();   // 4.1: the Android app's own reminders
        try {
          globalThis.localStorage?.removeItem('momentum.ui');
          globalThis.localStorage?.removeItem(THEME_KEY);   // the theme mirror: the reload paints the default (dark)
          globalThis.localStorage?.removeItem(ACCENT_KEY);   // 3.7: the accent's, so the reload paints the Sunset
          ctx.levels?.stop();   // 4.11 (D75): a plan being tested
          globalThis.localStorage?.removeItem(LEVEL_KEY);
        } catch { /* per-device memory is optional */ }
        globalThis.location.reload();
      } catch (err) {
        go.classList.remove('is-busy');
        toastError(err);
      }
    });
    openSheet(h('div', { class: 'field' }, h('label', { class: 'field__label', for: id }, t('set.deleteAll2')), input),
      { title: t('set.deleteAll'), actions: go, initialFocus: input });
  };

  const playTest = () => {
    const fb = ctx.feedback;
    try {
      fb?.unlock?.();
      fb?.play?.('start', { force: true });
    } catch (err) {
      console.error('[settings] test sound', err);
    }
    later(() => fb?.say?.(t('set.testVoice'), { force: true }), 260);
  };

  // ---- Interval alerts (1.1, UX §7.19, ARCHITECTURE §10 D15) ----
  const ALERT_WAYS = ['screen', 'sound', 'voice', 'vibrate'];
  const alertValue = (kind) => {
    const a = S().alerts;
    // 2.10.0: "Every 10 min · new lap" when that alert also starts a lap
    const lap = (v) => ((kind === 'time' ? a.timeLap : a.distanceLap) ? `${v} · ${t('set.alerts.lap.short')}` : v);
    if (kind === 'time') return a.timeOn ? lap(t('set.alerts.time.every', { n: a.timeMin })) : t('common.off');
    if (!a.distanceOn) return t('common.off');
    return lap(t('set.alerts.distance.every', { n: alertDistanceCount(a.distanceM, units()), units: units() }));
  };
  const alertWays = () => {
    const on = ALERT_WAYS.filter((k) => S().alerts[k]).map((k) => t(`set.alerts.with.${k}`));
    return on.length ? on.join(' · ') : t('common.off');
  };
  /** A switch row inside a sheet; the whole row toggles it. */
  const sheetSwitch = (title, checked, onToggle) => {
    const sw = switchControl({ label: title, checked, onToggle });
    const row = h('div', { class: 'list-row list-row--static' },
      h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, title)), sw.el);
    row.addEventListener('click', (e) => { if (!sw.el.contains(e.target)) sw.el.click(); });
    return { row, sw };
  };
  /** Time or distance alert: the on / off switch and its interval stepper (dimmed while off; metres stored). */
  const openAlertSheet = (kind) => {
    const time = kind === 'time';
    const a = S().alerts;
    const u = units();
    const onKey = time ? 'timeOn' : 'distanceOn';
    const title = t(time ? 'set.alerts.time' : 'set.alerts.distance');
    const dist = alertDistanceView(a.distanceM, u);
    const spec = time ? { value: a.timeMin, ...LIMITS.alertTimeMin, decimals: 0, unit: t('unit.min') }
      : { ...dist, unit: t(`unit.${dist.unit}`) };
    const labelId = uid('alr');
    const err = fieldError();
    const saver = debounced((v) => save({ alerts: time ? { timeMin: v }
      : { distanceM: alertDistanceFromView(v, u) } }));
    const stepper = numStepper({ value: spec.value, min: spec.min, max: spec.max, step: spec.step,
      decimals: spec.decimals, unit: spec.unit, labelledBy: labelId, onChange: (v) => saver.push(v),
      onMessage: (key) => err.show(key) });
    // 2.10.0: "Also start a new lap" (off by default), dimmed with the stepper while the alert is off
    const lapKey = time ? 'timeLap' : 'distanceLap';
    const lapSw = sheetSwitch(t('set.alerts.lap.title'), a[lapKey] === true, (on) => save({ alerts: { [lapKey]: on } }));
    lapSw.row.dataset.fk = 'alert-lap';
    const dim = (on) => {
      for (const b of stepper.el.querySelectorAll('button')) b.disabled = !on;
      lapSw.row.classList.toggle('is-dim', !on);
    };
    const toggle = sheetSwitch(title, a[onKey], (on) => {
      dim(on);
      save({ alerts: { [onKey]: on } });
    });
    dim(a[onKey]);
    openSheet([
      h('p', { class: 'sheet__lead' }, t(time ? 'set.alerts.time.help' : 'set.alerts.distance.help')),
      h('div', { class: 'stack' }, h('div', { class: 'list' }, toggle.row),
        h('div', { class: 'field' }, h('span', { class: 'field__label', id: labelId }, t('set.alerts.every')),
          stepper.el, err.el),
        h('div', { class: 'list' }, lapSw.row),
        h('p', { class: 'field__hint' }, t('set.alerts.lap.help'))),
    ], {
      title, initialFocus: toggle.sw.el,
      onClose: () => {
        stepper.commit();
        saver.flush();
        stepper.destroy();
      },
    });
  };
  /** 2.11.0: the heart-rate alert — its switch and the limit in bpm (dimmed while off). */
  const openHrAlertSheet = () => {
    const a = S().alerts;
    const title = t('set.alerts.hr.title');
    const labelId = uid('alr');
    const err = fieldError();
    const saver = debounced((v) => save({ alerts: { hrBpm: v } }));
    const stepper = numStepper({ value: a.hrBpm, ...LIMITS.alertHrBpm, decimals: 0, unit: t('unit.bpm'),
      labelledBy: labelId, onChange: (v) => saver.push(v), onMessage: (key) => err.show(key) });
    const dim = (on) => { for (const b of stepper.el.querySelectorAll('button')) b.disabled = !on; };
    const toggle = sheetSwitch(title, a.hrOn === true, (on) => {
      dim(on);
      save({ alerts: { hrOn: on } });
    });
    toggle.row.dataset.fk = 'alert-hr';
    dim(a.hrOn === true);
    openSheet([
      h('p', { class: 'sheet__lead' }, t('set.alerts.hr.help')),
      h('div', { class: 'stack' }, h('div', { class: 'list' }, toggle.row),
        h('div', { class: 'field' }, h('span', { class: 'field__label', id: labelId }, t('set.alerts.hr.limit')),
          stepper.el, err.el),
        h('p', { class: 'field__hint' }, t('set.alerts.hr.hint'))),
    ], {
      title, initialFocus: toggle.sw.el,
      onClose: () => {
        stepper.commit();
        saver.flush();
        stepper.destroy();
      },
    });
  };
  /** Alert with: the alert's own four switches (they apply even when Sounds or Spoken updates are off). */
  const openAlertWaysSheet = () => {
    const ways = ALERT_WAYS.map((k) => sheetSwitch(t(`set.alerts.with.${k}`), S().alerts[k],
      (on) => save({ alerts: { [k]: on } })).row);
    openSheet([h('p', { class: 'sheet__lead' }, t('set.alerts.with.help')), h('div', { class: 'list' }, ways)],
      { title: t('set.alerts.with') });
  };
  const notifyRow = () => {
    const perm = notifyPermission();
    const title = t('set.alerts.notify');
    if (perm === 'unsupported') return { title, sub: t('set.alerts.notify.na'), checked: false, disabled: true };
    if (perm === 'denied') return { title, sub: t('set.alerts.notify.blocked'), warn: true, checked: false };
    return { title, sub: t('set.alerts.notify.help'), checked: S().alerts.notify && perm === 'granted' };
  };
  const toggleNotify = (on) => {
    if (!on) {
      save({ alerts: { notify: false } });
      return;
    }
    // asked inside this tap (Chrome needs it); refused or dismissed: the switch goes back off and the row says why
    requestNotifyPermission().then((perm) => {
      if (state.disposed) return;
      if (perm === 'granted') save({ alerts: { notify: true } });
      else refresh();
    });
  };
  // Health Connect (the app, §11.7): what its two rows share — busy: the app is asking; refused: it asked, and Android
  // still does not allow it (after two refusals Android opens no screen any more)
  const hc = { busy: false, refused: false };
  const healthParts = (what) => what.map((k) => t(`health.part.${k}`)).join(', ');
  /** @param {boolean} on @param {() => boolean} missing afterwards: whether what was asked for is still not allowed */
  const askHealth = (on, missing) => {
    Object.assign(hc, { busy: true, refused: false });
    refresh();
    Promise.resolve(ctx.phone?.health?.toggle(on)).finally(() => {
      Object.assign(hc, { busy: false, refused: on && missing() });
      refresh();
    });
  };
  const tryAlertNow = () => {
    let plan = null;
    try { plan = tryAlert(ctx); } catch (err) { console.error('[settings] try alert', err); }
    const played = plan && ['banner', 'sound', 'voice', 'vibrate', 'notify'].some((k) => plan[k]);
    if (plan && !played) ctx.ui.toast(t('set.alerts.try.none'));
  };

  const install = async () => {
    const inst = ctx.install;
    if (inst?.canPrompt && typeof inst.prompt === 'function') {
      try { await inst.prompt(); } catch (err) { console.error('[settings] install prompt', err); }
      refresh();
    } else {
      openTextSheet(t('set.app.install'), t('set.installManual'));
    }
  };

  // ---- update banner (UX §3.11, §5.10): on the hub ----
  const banner = h('div', { class: 'stack', hidden: true });
  const applyUpdate = () => {
    try {
      for (const holder of [state.updatePayload, ctx.update]) {
        if (typeof holder?.apply === 'function') {
          holder.apply();
          return;
        }
      }
      const sw = globalThis.navigator?.serviceWorker;
      if (!sw?.getRegistration) {
        globalThis.location.reload();
        return;
      }
      sw.getRegistration().then((reg) => {
        if (!reg?.waiting) {
          globalThis.location.reload();
          return;
        }
        sw.addEventListener('controllerchange', () => globalThis.location.reload(), { once: true });
        reg.waiting.postMessage('SKIP_WAITING');
      }).catch(toastError);
    } catch (err) {
      toastError(err);
    }
  };
  const syncBanner = () => {
    const show = page === null && state.updateReady && !rideActive();
    if (show && !removeBanner) {
      removeBanner = ctx.ui.banner(banner, { kind: 'info', icon: 'refresh', text: t('set.updateReady'),
        actions: [{ label: t('set.reload'), onClick: applyUpdate }] });
    } else if (!show && removeBanner) {
      removeBanner();
      removeBanner = null;
    }
    banner.hidden = !show;
  };

  // ---- backup reminder (UX §7.20, D16): a banner at the top of Backup & data while a backup is due ----
  const reminder = { slot: h('div'), laterAt: null, loaded: false, key: '', remove: null };
  const syncReminder = () => {
    if (page !== 'data' || !reminder.loaded || !Array.isArray(state.rides)) return;   // unchanged while (re)loading
    const copy = backupCopy(backupReminder({ rides: state.rides, lastBackupAt: S().data.lastBackupAt,
      laterAt: reminder.laterAt, now: Date.now(), rideActive: rideActive(), ...healthForBackup(ctx) }));
    const key = copy ? JSON.stringify(copy) : '';
    if (key === reminder.key) return;
    reminder.key = key;
    const hadFocus = reminder.slot.contains(globalThis.document?.activeElement);
    reminder.remove?.();
    reminder.remove = null;
    if (copy) {
      const goBtn = h('button', { class: 'btn btn--primary btn--sm', type: 'button' }, t('backup.nudge.go'));
      goBtn.addEventListener('click', () => {
        goBtn.classList.add('is-busy');
        backup(null, null).finally(() => goBtn.classList.remove('is-busy'));
      });
      const laterBtn = h('button', { class: 'btn btn--ghost btn--sm', type: 'button' }, t('common.later'));
      laterBtn.addEventListener('click', putOffReminder);
      reminder.remove = ctx.ui.banner(reminder.slot, { kind: 'info', icon: 'download', cls: 'backup-banner',
        text: [h('b', null, copy.title), ' ', copy.body], actions: [goBtn, laterBtn] });
    }
    // Focus never drops to the page: into the new banner, or on to "Back up everything" once it went (backed up, Later).
    const next = hadFocus ? reminder.slot.querySelector('button') ?? groups.data?.querySelector('.list-row') : null;
    next?.focus({ preventScroll: true });
  };
  const putOffReminder = () => {
    const at = Date.now();
    reminder.laterAt = at;
    Promise.resolve().then(() => ctx.db.kv.set(CARD_KV.backupLaterAt, at))
      .catch((err) => console.warn('[settings] "Later" not saved', err));
    syncReminder();
    refresh();
  };
  updaters.push(syncReminder);

  // ---- row state helpers ----
  const bikeName = () => {
    const sim = ctx.bike?.isSim === true;
    return (!sim && ctx.bike?.info?.name) || S().bike.lastName || null;
  };
  const rowStatusText = () => {
    const bike = ctx.bike;
    const sim = bike?.isSim === true;
    const st = sim ? 'idle' : bike?.state;
    if (st === 'connected') return t('set.bike.device.connected');
    if (st === 'requesting' || st === 'connecting') return t('pill.connecting');
    if (st === 'reconnecting') return t('pill.reconnecting');
    return bikeName() ? t('set.bike.device.notConnected') : t('set.bike.device.none');
  };
  const manualKnob = () => !ctx.bike?.capabilities?.resistanceControl;
  const standalone = () => {
    if (ctx.install?.installed) return true;
    try { return globalThis.matchMedia?.('(display-mode: standalone)').matches === true; } catch { return false; }
  };
  const units = () => S().units;

  // ---- 2.0's Workout options rows, made again for Settings › Strength (UX §5.16.10: "the same rows") ----
  const optionSpec = (id) => workoutOptionSpecs(S()).find((s) => s.id === id);
  const saveOption = (id, value) => {
    const patch = workoutOptionPatch(id, value);
    if (patch) save(patch);   // Settings is never on screen during a workout (the player pins #/train)
  };
  const optionSegRow = (id) => {
    const first = optionSpec(id);
    return segRow({ title: first.title, options: first.options,
      render: () => {
        const spec = optionSpec(id);
        return { title: spec.title, value: spec.value, sub: spec.sub };
      },
      onPick: (v) => saveOption(id, v) });
  };

  // ---- the rows, by id (PAGE_LISTS) ----
  const rows = {};
  /** @type {Record<string, () => HTMLElement>} */
  // 3.10 Settings › Account (UX §7.67): who is signed in and what sync is doing (ctx.cloud, js/ui/account.js)
  const cloud = () => ctx.cloud ?? null;
  const cloudUser = () => cloud()?.auth?.user?.() ?? null;
  const signIn = () => import('../account.js').then((m) => m.openSignInSheet(ctx, { native: ctx.native ?? null,
    openSheet: (c, o) => track(openSheet(c, o)) })).catch(toastError);
  const syncNow = () => {
    const sync = cloud()?.sync;
    if (!sync) return;
    sync.now().catch(() => {});
    later(refresh, 50);
  };
  const signOut = async () => {
    const ok = await ctx.ui.confirm({ title: t('acc.signOut.title'), body: t('acc.signOut.body'),
      okText: t('acc.signOut') });
    if (!ok || state.disposed) return;
    try {
      await cloud()?.auth?.signOut();
      ctx.ui.toast(t('acc.signedOut'));
    } catch (err) {
      toastError(err);
    }
  };
  // 4.14 (D78, UX §7.86): the account's consent to keep health data on the server; nothing syncs without it
  const consentNow = () => cloud()?.consent?.state?.() ?? 'given';
  const turnOn = () => import('../account.js').then((m) => m.openConsentSheet(ctx, { native: ctx.native ?? null,
    openSheet: (c, o) => track(openSheet(c, o)) })).catch(toastError).finally(refresh);
  const turnOff = () => import('../account.js').then(async (m) => {
    if (await m.confirmStop(ctx) && !state.disposed) await m.stopSync(ctx);
  }).catch(toastError).finally(refresh);
  const deleteAccount = async () => {
    const ok = await ctx.ui.confirm({ title: t('acc.delete.title'), body: t('acc.delete.body'),
      okText: t('acc.delete'), danger: true });
    if (!ok || state.disposed) return;
    try {
      await ctx.social?.beforeAccountGoes();   // 4.12 (D76): shares and their files first, they need the account
      await cloud()?.auth?.deleteAccount();
      await cloud()?.sync?.forgetAccount?.();
      ctx.ui.toast(t('acc.deleted'));
    } catch (err) {
      const text = err?.code === 'files' ? t('soc.err.files') : (await import('../account.js')).signInErrorText(err);   // 4.12.1
      ctx.ui.toast(text ?? t('acc.err.failed'), { kind: 'error' });
    }
  };
  const ROW = {
    // 3.10 Account
    account: () => navRow({ ic: 'cloud', chevron: false, onClick: () => { if (!cloudUser()) signIn(); },
      render: () => {
        const user = cloudUser();
        if (!user) return { title: t('acc.row.signIn'), sub: t('acc.row.signIn.help') };
        const c = consentNow();   // 4.14: without consent nothing syncs
        return { title: user.email || t('acc.you'), sub: t(c === 'ask' ? 'acc.row.ask' : c === 'withdrawn' ? 'acc.row.off'
          : 'acc.row.signedIn') };
      } }),
    // 4.14 (D78): on, with its day; off takes consent back (a confirm), on opens the consent sheet (the tick)
    consent: () => switchRow({ ic: 'shield', render: () => {
      if (!cloudUser()) return { hidden: true, title: '' };
      return { title: t('acc.consent.row'), sub: consentRowText(consentNow(), cloud()?.consent?.record?.()),
        checked: consentNow() === 'given', warn: consentNow() === 'ask' };
    }, onToggle: (on) => (on ? turnOn() : turnOff()) }),
    syncNow: () => staticRow({ ic: 'refresh', render: Object.assign(() => {
      const st = cloud()?.sync?.status?.() ?? null;
      if (!cloudUser() || !consentSyncs(consentNow())) return { hidden: true, title: '' };
      return { title: t('acc.sync'), sub: syncStatusText(st), warn: st?.state === 'error',
        action: { label: t('acc.sync.now'), disabled: st?.state === 'syncing', onClick: syncNow } };
    }, { fk: 'acc-sync' }) }),
    signOut: () => navRow({ ic: 'close', chevron: false, onClick: signOut, render: () => ({ title: t('acc.signOut'),
      sub: t('acc.signOut.help'), hidden: !cloudUser() }) }),
    deleteAccount: () => navRow({ ic: 'trash', danger: true, chevron: false, onClick: deleteAccount,
      render: () => ({ title: t('acc.delete'), sub: t('acc.delete.help'), hidden: !cloudUser() }) }),
    // Profile
    name: () => navRow({ onClick: openNameSheet, render: () => ({ title: t('set.you.name'), sub: t('set.you.name.help'),
      value: S().profile.name || t('common.notSet') }) }),
    weight: () => navRow({ onClick: openWeightSheet, render: () => ({ title: t('set.you.weight'),
      sub: t('set.you.weight.help'), value: weightText(S().profile.weightKg, units()) }) }),
    height: () => navRow({ onClick: openHeightSheet, render: () => ({ title: t('set.you.height'),
      sub: t('set.you.height.help'), value: knownHeight(S().profile) === null ? t('common.notSet') : heightText(S().profile.heightCm, units()) }) }),
    age: () => navRow({ onClick: openAgeSheet, render: () => {   // D54: the date of birth, its age in the note
      const age = ageOn(S().profile, Date.now());
      return { title: t('set.you.born'), sub: t('set.you.born.help'), value: birthValueText(S().profile),
        note: age === null ? null : t('wgt.born.age', { n: age }) };
    } }),
    sex: () => segRow({ title: t('set.you.sex'),
      options: [{ value: 'female', label: t('set.you.sex.female') }, { value: 'male', label: t('set.you.sex.male') },
        { value: 'none', label: t('set.you.sex.none') }],
      render: () => ({ value: S().profile.sex ?? 'none', sub: t('set.you.sex.help') }),
      onPick: (v) => save({ profile: { sex: v === 'none' ? null : v } }) }),
    maxHr: () => navRow({ onClick: openMaxHrSheet, render: () => ({ title: t('set.you.maxHr'),
      sub: t('set.you.maxHr.help'), value: maxHrValueText(S().profile, Date.now()) }) }),
    restHr: () => navRow({ onClick: openRestHrSheet, render: () => {
      const r = S().profile.restHr;
      return { title: t('set.you.restHr'), sub: t('set.you.restHr.help'),
        value: r === null ? t('common.notSet') : `${fmtInt(r)} ${t('unit.bpm')}` };
    } }),
    hrZones: () => segRow({ title: t('set.you.hrZones'),
      options: [{ value: 'max', label: t('set.you.hrZones.max') }, { value: 'hrr', label: t('set.you.hrZones.hrr') }],
      render: () => ({ value: effectiveHrZoneMethod(S().profile), sub: t('set.you.hrZones.help'),
        disabled: S().profile.restHr === null ? ['hrr'] : [] }),
      onPick: (v) => save({ profile: { hrZoneMethod: v } }) }),
    // Goals
    setup: () => navRow({ onClick: () => ctx.openSetup?.(), render: () => ({ title: t('setup.again'), sub: t('setup.again.help') }) }),   // 4.9 (D72)
    weekly: () => navRow({ onClick: openWeeklySheet, render: () => ({ title: t('set.goals.weekly'),
      sub: t('set.goals.weekly.help'), value: `${fmtInt(S().goals.weeklyMinutes)} ${t('unit.min')}` }) }),
    // 2.1 (D38): shown once a strength workout exists, whatever the goal, so Off stays reachable
    strengthDays: () => navRow({ onClick: openStrengthDaysSheet, render: () => ({
      hidden: !strengthDaysRowShown(state.rides, { goalShown: deps.strengthGoalShown }),
      title: t('set.goals.strengthDays'), sub: t('set.goals.strengthDays.help'),
      value: strengthDaysText(S().goals.strengthDays) }) }),
    reminders: () => navRow({ onClick: () => openRemindersSheet(ctx, { openSheet, save, download: downloadText }),
      render: () => ({ title: t('set.goals.reminders'),
        sub: t(ctx.phone?.remindOn?.() ? 'set.goals.reminders.phone' : 'set.goals.reminders.help'),   // §11.7
        value: remindersValueText(S().goals.reminders) }) }),
    // 4.10 (D74): the walkthrough
    tourWhole: () => navRow({ onClick: () => ctx.tour?.open(), render: () => ({ title: t('tour.set.whole'), sub: t('tour.set.whole.help') }) }),
    tourFirst: () => navRow({ onClick: () => ctx.tour?.open({ first: true }), render: () => ({ title: t('tour.set.first'), sub: t('tour.set.first.help') }) }),
    tourFull: () => segRow({ title: t('tour.set.full'), options: [{ value: 'short', label: t('tour.set.full.short') }, { value: 'all', label: t('tour.set.full.all') }],
      render: () => ({ value: S().tour.full ? 'all' : 'short', sub: t('tour.set.full.help') }), onPick: (v) => save({ tour: { full: v === 'all' } }) }),
    tourButton: () => switchRow({ render: () => ({ title: t('tour.set.button'), sub: t('tour.set.button.help'), checked: S().tour.button }),
      onToggle: (on) => save({ tour: { button: on } }) }),
    tourHint: () => switchRow({ render: () => ({ hidden: !S().tour.button, title: t('tour.set.hint'), sub: t('tour.set.hint.help'), checked: hintOn(S().tour, Date.now()) }),
      onToggle: (on) => save({ tour: on ? { hint: true, seen: null, hintFrom: Date.now() } : { hint: false } }) }),
    // Bike rides
    ftp: () => navRow({ onClick: openFtpSheet, render: () => ({ title: t('set.you.ftp'), sub: t('set.you.ftp.help'),
      value: ftpValueText(S().profile) }) }),
    // 3.2 (E8, D48): the activities you do — off hides a kind on Train and in the pickers (History keeps it)
    activities: () => navRow({ onClick: openActivitiesSheet, render: () => ({ title: t('set.activities'), sub: t('set.activities.help'),
      value: activitiesValueText(S().activities) }) }),
    // 2.3.1 (H3): off = Momentum for workouts only (no Ride tab, no bike at launch)
    useBike: () => switchRow({ render: () => ({ title: t('set.nobike.row'), sub: t('set.nobike.row.help'),
      checked: S().activities?.bike !== false }), onToggle: (on) => save({ activities: { bike: on } }) }),
    // 3.14.1 (D56): a sheet — how pedalling starts a ride, and after how many seconds; the line says what is set
    autoStart: () => navRow({ onClick: openAutoStartSheet, render: () => ({ title: t('set.riding.autoStart'),
      sub: autoStartLine(S().ride) }) }),
    autoPause: () => switchRow({ render: () => ({ title: t('set.riding.autoPause'), sub: t('set.riding.autoPause.help'),
      checked: S().ride.autoPause }), onToggle: (on) => save({ ride: { autoPause: on } }) }),
    autoLap: () => navRow({ onClick: openAutoLapSheet, render: () => ({ title: t('set.riding.autoLap'),
      value: t(`set.riding.autoLap.${autoLapOption(S().ride)}`, { units: units() }) }) }),
    layout: () => navRow({ onClick: openLayoutSheet, render: () => ({ title: t('set.riding.layout'),
      sub: t('set.riding.layout.help'),
      value: t(S().display.layout || Object.keys(validateTileStart(S().display.tileStart)).length
        || !pagesAreDefault(S().display.pages) ? 'set.riding.layout.custom' : 'set.riding.layout.auto') }) }),
    // 3.15 (D58, UX §7.72): which numbers float, and how many
    float: () => navRow({ onClick: () => openFloatSheet({ openSheet, save, S }), render: () => ({
      title: t('scr.float.title'), sub: t('scr.float.row'), value: floatValue(S()) }) }),
    numberSize: () => segRow({ title: t('set.riding.numberSize'),
      options: ['s', 'm', 'l'].map((v) => ({ value: v, label: t(`set.riding.numberSize.${v}`) })),
      render: () => ({ value: S().display.numberSize, sub: t('set.riding.numberSize.help') }),
      onPick: (v) => save({ display: { numberSize: v } }) }),
    autoLock: () => switchRow({ render: () => ({ title: t('set.riding.autoLock'), sub: t('set.riding.autoLock.help'),
      checked: S().ride.autoLock }), onToggle: (on) => save({ ride: { autoLock: on } }) }),
    // 2.1 (PLAN §5): the existing feedback.beat gets a row, beside the rides it plays in
    beat: () => switchRow({ render: () => ({ title: t('set.riding.beat'), sub: t('set.riding.beat.help'),
      checked: S().feedback.beat }), onToggle: (on) => save({ feedback: { beat: on } }) }),
    keepAwake: () => switchRow({ render: () => {
      const on = S().display.keepAwake;
      return { title: t('set.riding.keepAwake'), checked: on, warn: !on,
        sub: on ? t('set.riding.keepAwake.help') : t('set.riding.keepAwake.helpOff') };
    }, onToggle: (on) => save({ display: { keepAwake: on } }) }),
    // Strength (2.1): Rest between sets, the Workout options rows, Weight steps, My equipment
    restSet: () => navRow({ onClick: openRestSheet, render: () => ({
      title: t('set.strength.restSet'), sub: t('set.strength.restSet.help'),
      value: fmtDuration(S().strength.restSetSec) }) }),
    prepSec: () => optionSegRow('prepSec'),
    switchSec: () => optionSegRow('switchSec'),   // 3.4
    adjustSec: () => navRow({ onClick: openAdjustSheet, render: () => ({ title: t('play.adjust'),   // 3.6
      sub: t('play.adjust.help'), value: t('wopt.prep.sec', { sec: S().strength.adjustSec }) }) }),
    autoNext: () => switchRow({ render: () => {
      const spec = optionSpec('autoNext');
      return { title: spec.title, sub: spec.sub, checked: spec.value };
    }, onToggle: (on) => saveOption('autoNext', on) }),
    repSets: () => navRow({ onClick: openRepSetsSheet, render: () => {
      const spec = optionSpec('repSets');
      return { title: spec.title, sub: spec.sub, value: spec.options.find((o) => o.value === spec.value)?.label };
    } }),
    weightStep: () => segRow({ title: t('set.strength.weightStep'),
      options: OPTIONS.weightStep.map((kg) => ({ value: kg, label: weightStepLabel(kg, units()) })),
      render: () => ({ value: S().strength.weightStep, sub: t('set.strength.weightStep.help'),
        labels: Object.fromEntries(OPTIONS.weightStep.map((kg) => [kg, weightStepLabel(kg, units())])) }),
      onPick: (kg) => save({ strength: { weightStep: kg } }) }),
    figureLook: () => optionSegRow('figureLook'),   // 4.22 (D87)
    figures: () => optionSegRow('figures'),
    equipment: () => navRow({ onClick: openEquipment, render: () => {
      let line = '';
      try {
        line = deps.equipmentRowValue(library()?.equipment ?? null) || '';
      } catch (err) {
        console.error('[settings] equipmentRowValue', err);
      }
      return { title: t('set.strength.equipment'), sub: line };
    } }),
    // General
    language: () => navRow({ onClick: openLanguageSheet, render: () => ({ title: t('set.lang.title'),
      sub: langLabel(S().language), note: noVoiceHint(), warn: false }) }),
    units: () => segRow({ title: t('set.you.units'),
      options: [{ value: 'metric', label: t('set.you.units.metric') },
        { value: 'imperial', label: t('set.you.units.imperial') }],
      render: () => ({ value: units() }),
      onPick: (u) => save({ units: u, ride: { autoLapKm: convertAutoLapKm(S().ride.autoLapKm, u) } }) }),
    // 1.2 light theme (UX §5.7, §7.23, ARCHITECTURE §10 D18): a list sheet, as "Match phone" would wrap in a
    // segment on a 360–412 px phone; app.js paints the pick at once
    theme: () => navRow({ onClick: openThemeSheet, render: () => ({ title: t('set.app.theme'),
      sub: t('set.app.theme.help'), value: t(`set.app.theme.${S().display.theme}`) }) }),
    // 1.5 zone colours (UX §5.7, §7.35): a list sheet like Theme; the row names the choice under its title (as a value
    // beside it, "Colour-blind friendly" would squeeze the title into a narrow column), then Z1–Z7 in the palette in
    // use
    zoneColors: () => withZoneStrip(navRow({ onClick: openZoneColorsSheet, render: () => ({ title: t('set.app.zoneColors'),
      sub: t(`set.app.zoneColors.${S().display.zoneColors}`) }) })),
    accent: () => accentRow(),   // 3.7 (UX §7.66, D53)
    // 3.15 (D58, UX §7.72): the numbers in the phone's notifications (the app's live one, the alerts' in both)
    notices: () => navRow({ onClick: () => openNotifySheet({ openSheet, save, S, inApp: !!ctx.phone }), render: () => ({
      title: t('scr.notify.title'), sub: t(ctx.phone ? 'scr.notify.rowApp' : 'scr.notify.row'), value: notifyValue(S()) }) }),
    // every reminder in one place (docs/reminders.md): its own sheet, in the app with quiet hours and Later
    allReminders: () => navRow({ onClick: openAllReminders, render: () => ({ title: t('rem.title'),
      sub: t(ctx.phone ? 'rem.title.helpApp' : 'rem.title.help'), value: allRemindersValue() }) }),
    // 3.15: the Android app's home-screen widget (APP_ONLY_ROWS: an app from before 3.15 or Chrome has none)
    widget: () => navRow({ onClick: openWidget, render: () => ({ hidden: !ctx.phone?.canWidget?.(),
      title: t('scr.widget.title'), sub: t('scr.widget.row'), value: widgetValue(S()) }) }),
    // 4.16: the app icon's shortcuts (APP_ONLY_ROWS: Chrome, or an app without shortcuts.set, has none)
    shortcuts: () => navRow({ onClick: openShortcuts, render: () => ({ hidden: !ctx.phone?.canShortcuts?.(),
      title: t('sc.title'), sub: t('sc.row'), value: t('sc.count', { n: shortcutsOf(S()).length }) }) }),
    fullscreen: () => switchRow({ render: () => ({ title: t('set.general.fullscreen'),
      sub: t('set.general.fullscreen.help'), checked: S().display.fullscreen }),
    onToggle: (on) => save({ display: { fullscreen: on } }) }),
    // Sound, voice & alerts
    sounds: () => switchRow({ render: () => ({ title: t('set.sound.sounds'), sub: t('set.sound.sounds.help'),
      checked: S().feedback.sounds }), onToggle: (on) => save({ feedback: { sounds: on } }) }),
    haptics: () => switchRow({ render: () => ({ title: t('set.sound.haptics'), sub: t('set.sound.haptics.help'),
      checked: S().feedback.haptics }), onToggle: (on) => save({ feedback: { haptics: on } }) }),
    voice: () => switchRow({ render: () => ({ title: t('set.sound.voice'), sub: t('set.sound.voice.help'),
      checked: S().feedback.voice }), onToggle: (on) => save({ feedback: { voice: on } }) }),
    voiceEvery: () => segRow({ title: t('set.sound.voiceEvery'),
      options: ['km', '5min', 'lap'].map((v) => ({ value: v, label: t(`set.sound.voiceEvery.${v}`) })),
      render: () => ({ hidden: !S().feedback.voice, value: S().feedback.voiceEvery,
        labels: { km: t('set.sound.voiceEvery.km', { units: units() }) } }),
      onPick: (v) => save({ feedback: { voiceEvery: v } }) }),
    test: () => navRow({ ic: 'volume', chevron: false, onClick: playTest,
      render: () => ({ title: t('set.sound.test') }) }),
    alertTime: () => navRow({ onClick: () => openAlertSheet('time'),
      render: () => ({ title: t('set.alerts.time'), value: alertValue('time') }) }),
    alertDistance: () => navRow({ onClick: () => openAlertSheet('distance'),
      render: () => ({ title: t('set.alerts.distance'), value: alertValue('distance') }) }),
    alertHr: () => navRow({ onClick: openHrAlertSheet,   // 2.11.0
      render: () => ({ title: t('set.alerts.hr.title'), value: S().alerts.hrOn
        ? t('set.alerts.hr.value', { n: S().alerts.hrBpm }) : t('common.off') }) }),
    alertWith: () => navRow({ onClick: openAlertWaysSheet,
      render: () => ({ title: t('set.alerts.with'), sub: alertWays() }) }),
    alertTry: () => navRow({ ic: 'volume', chevron: false, onClick: tryAlertNow,
      render: () => ({ title: t('set.alerts.try') }) }),
    notify: () => switchRow({ render: notifyRow, onToggle: toggleNotify }),
    // Bike & heart-rate strap
    bike: () => navRow({ ic: 'bike', onClick: openBikeSheet, render: () => ({ title: bikeName() || t('bike.yourBike'),
      sub: rowStatusText() }) }),
    levels: () => navRow({ onClick: openLevelsSheet, render: () => ({ title: t('set.bike.levels'),
      sub: t('set.bike.levels.help'), value: fmtInt(S().bike.levels) }) }),
    power: () => segRow({ title: t('set.bike.power'),
      options: ['auto', 'estimate', 'bike'].map((v) => ({ value: v, label: t(`set.bike.power.${v}`) })),
      render: () => ({ value: S().bike.powerSource, sub: t('set.bike.power.help'),
        warn: S().bike.powerSource === 'bike' && manualKnob() ? t('set.power.bikeWarn') : '' }),
      onPick: (v) => save({ bike: { powerSource: v } }) }),
    calibration: () => navRow({ onClick: openCalibrationSheet, render: () => ({ title: t('set.bike.calibration'),
      sub: t('set.bike.calibration.help', { w: calibrationExampleW(S().bike.powerCalibration, S().bike.levels) }),
      value: `${fmtInt(S().bike.powerCalibration)} %` }) }),
    speed: () => segRow({ title: t('set.bike.speed'),
      options: [{ value: 'bike', label: t('set.bike.speed.bike') },
        { value: 'power', label: t('set.bike.speed.power') }],
      render: () => ({ value: S().bike.speedSource, sub: t('set.bike.speed.help') }),
      onPick: (v) => save({ bike: { speedSource: v } }) }),
    kcal: () => segRow({ title: t('set.bike.kcal'),
      options: ['power', 'hr', 'bike'].map((v) => ({ value: v, label: t(`set.bike.kcal.${v}`) })),
      render: () => ({ value: S().bike.calorieSource, sub: t('set.bike.kcal.help') }),
      onPick: (v) => save({ bike: { calorieSource: v } }) }),
    demo: () => switchRow({ render: () => ({ title: t('set.bike.demo'), sub: t('set.bike.demo.help'),
      checked: ctx.bike?.isSim === true || (S().bike.demo && !ctx.bike?.source), disabled: rideActive() }),
    onToggle: (on) => {
      try {
        if (on) ctx.startDemo({ autoPedal: false });
        else ctx.stopDemo();
      } catch (err) {
        toastError(err);
      }
      later(refresh, 50);
    } }),
    notListed: () => navRow({ ic: 'help', onClick: () => withSheets((m) => m.openBikeNotListedSheet(ctx)),
      render: () => ({ title: t('set.app.help') }) }),
    diagnostics: () => navRow({ ic: 'diagnostics', onClick: () => ctx.router.go('#/diagnostics'),
      render: () => ({ title: t('set.bike.diagnostics'), sub: t('set.bike.diagnostics.help') }) }),
    strap: () => navRow({ ic: 'heart', onClick: () => withSheets((m) => m.openHrStrapSheet(ctx)), render: () => {
      const hrm = ctx.hrm;
      const name = (hrm?.state === 'connected' && hrm?.info?.name) || S().hrm.lastName || hrm?.info?.name;
      if (!name) return { title: t('set.strap.device.add'), sub: t('set.strap.help') };
      const on = hrm?.state === 'connected';
      return { title: name, sub: t(on ? 'set.strap.device.connected' : 'set.strap.device.notConnected') };
    } }),
    // Backup & data
    // the Android app only (ARCHITECTURE §11.7): Health Connect, whose permissions are asked for here and only here
    health: () => {
      ctx.phone?.health?.check().then(refresh);
      return switchRow({ ic: 'heart', render: () => {
        const r = healthRow(ctx.phone?.health?.status ?? null, hc);
        return { hidden: r.hidden, title: t('set.data.health'), sub: r.sub ? t(r.sub, { what: healthParts(r.what) }) : '',
          warn: r.warn, checked: r.checked, disabled: r.disabled };
      }, onToggle: (on) => askHealth(on, () => ctx.phone.health.status?.on !== true) });
    },
    // 4.3: what Health Connect could get too while it is on: drinks and foods, after the update to app 1.6.0
    healthMore: () => navRow({ ic: 'plus', chevron: false,
      onClick: () => askHealth(true, () => healthMore(ctx.phone.health.status).length > 0), render: () => {
        const what = healthMore(ctx.phone?.health?.status ?? null);
        return { hidden: !what.length, title: t('health.more', { what: healthParts(what) }), warn: hc.refused,
          sub: t(hc.refused ? 'health.blocked' : 'health.more.sub'), disabled: hc.busy };
      } }),
    backup: () => navRow({ ic: 'download', chevron: false, onClick: backup, render: () => {
      const at = S().data.lastBackupAt;
      return { title: t('set.data.backup'), sub: backupCountsText(state.rides),
        note: at ? t('set.data.backup.last', { date: fmtDayLabel(at) }) : t('set.data.backup.never') };
    } }),
    restore: () => navRow({ ic: 'upload', chevron: false, onClick: () => filePicker.click(),
      render: () => ({ title: t('set.data.restore') }) }),
    storage: () => staticRow({ render: () => {
      const est = state.storage;
      const known = isNum(est?.usage);
      if (!state.storageLoaded) return { title: t('set.data.storage'), value: DASH };
      if (!known && est?.persisted == null) return { title: t('set.data.storage'), sub: t('set.storage.na') };
      const size = known ? formatBytes(est.usage) : DASH;
      if (est?.persisted === true) {
        return { title: t('set.data.storage'), value: t('set.storage.ok', { size }), valueIcon: true };
      }
      const canPersist = typeof globalThis.navigator?.storage?.persist === 'function';
      return { title: t('set.data.storage'), value: t('set.storage.no', { size }),
        action: canPersist ? { label: t('set.storage.protect'), onClick: protect } : null };
    } }),
    recalc: () => (rows.recalc = navRow({ ic: 'refresh', chevron: false, onClick: confirmRecalc,
      render: () => ({ title: t('set.data.recalc'), sub: t('set.data.recalc.help') }) })),
    demoDelete: () => navRow({ ic: 'trash', danger: true, chevron: false, onClick: deleteDemoRides, render: () => ({
      title: t('set.data.demoDelete'), hidden: demoRideIds(state.rides).length === 0 }) }),
    deleteAll: () => navRow({ ic: 'trash', danger: true, chevron: false, onClick: deleteAll,
      render: () => ({ title: t('set.data.deleteAll'), sub: t('set.data.deleteAll.help') }) }),
    // Help & about
    install: () => eitherRow(
      navRow({ ic: 'install', chevron: false, onClick: install, render: () => ({ title: t('set.app.install'),
        sub: t('set.app.install.help') }) }),
      staticRow({ ic: 'install', render: () => ({ title: t('set.app.install'), value: t('set.app.install.installed'),
        valueIcon: true }) }),
      standalone),
    version: () => staticRow({ render: Object.assign(() => {   // 2.3.5: Check for updates · Update now (2.3.x)
      const m = updateRowModel({ version: ctx.version ?? DASH, ready: state.updateReady,
        newVersion: ctx.update?.version ?? state.updatePayload?.version ?? null, check: state.updateCheck,
        busy: ctx.activity?.() != null });
      return { title: t('set.app.version'), value: m.value.text ?? t(m.value.key, m.value.params),
        sub: m.sub ? t(m.sub.key, m.sub.params) : null,
        action: { label: t(m.action.key, m.action.params), disabled: m.action.disabled, onClick: updateNow } };
    }, { fk: 'set-update' }) }),
    releases: () => navRow({ ic: 'sparkle', onClick: () => openReleaseLog(ctx, openSheet),
      render: () => ({ title: t('set.rel.row'), sub: t('set.rel.row.help') }) }),
    // 2.10.2: Share Momentum, in the friend's language
    shareApp: () => navRow({ ic: 'share', onClick: () => import('../share.js').then((m) => m.openShareAppSheet(ctx))
      .catch((err) => console.warn('[settings] share not loaded', err)),
    render: () => ({ title: t('set.app.share.row'), sub: t('set.app.share.help') }) }),
    about: () => navRow({ ic: 'shield', onClick: openAboutSheet,
      render: () => ({ title: t('set.app.about'), sub: t('set.app.about.help') }) }),
  };

  /** 2.3.5: Check for updates, or Update now (the update message's way: the new version takes over and reloads). */
  async function updateNow() {
    if (ctx.activity?.() != null || state.updateCheck === 'checking') return;
    if (state.updateReady) {
      ctx.update?.apply?.();
      return;
    }
    state.updateCheck = 'checking';
    refresh();
    let result = 'error';
    try {
      result = (await ctx.update?.check?.()) ?? 'error';
    } catch (err) {
      console.warn('[settings] update check', err);
    }
    if (state.disposed) return;
    state.updateCheck = result === 'ready' ? 'idle' : result;
    if (result === 'ready') state.updateReady = true;
    refresh();
  }

  async function protect() {
    let ok = false;
    try {
      ok = (await ctx.db.requestPersistence()) === true;
    } catch (err) {
      console.error('[settings] persist', err);
    }
    if (state.disposed) return;
    // Chrome said no: say why and what helps (installing, unless it already is; backups either way)
    if (!ok) ctx.ui.toast(t(standalone() ? 'persist.deniedInstalled' : 'persist.denied'), { kind: 'warn' });
    loadStorage();
  }

  // ---- the hub ----
  const summaries = () => hubSummaries({
    account: ctx.cloud?.sync?.status?.() ?? null,   // 3.10
    settings: S(), records: state.rides, equipment: library()?.equipment ?? null,
    bike: { name: bikeName(), status: rowStatusText() }, version: ctx.version ?? null, updateReady: state.updateReady,
    laterAt: reminder.laterAt, dueReady: reminder.loaded, rideActive: rideActive(), backup: healthForBackup(ctx),
  }, deps);
  const hubRow = ({ key, icon: ic }) => {
    const sumText = h('span', null);
    const warnIc = icon('warning', 'hub-row__warn');
    const sumEl = h('span', { class: 'list-row__sub hub-row__sum' }, sumText);
    const el = h('button', { class: 'list-row hub-row', type: 'button', dataset: { page: key, fk: `hub-${key}` } },
      icon(ic, 'list-row__ic'),
      h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, t(`set.group.${key}`)), sumEl),
      icon('chevron-right', 'list-row__chev'));
    el.addEventListener('click', () => ctx.router.go(pageHash(key)));
    return { el, sumEl, sumText, warnIc };
  };
  /** 4.11 (D75): the plan, right under the account: its page is #/plan, not one of Settings' own. */
  const planRow = () => {
    const sub = h('span', { class: 'list-row__sub hub-row__sum' });
    updaters.push(() => setText(sub, ctx.levels?.on ? t('lvl.test') : t('lvl.open')));
    return h('button', { class: 'list-row hub-row', type: 'button', dataset: { page: 'plan', fk: 'hub-plan' }, onClick: () => ctx.router.go('#/plan') },
      icon('crown', 'list-row__ic'), h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, t('lvl.title')), sub),
      icon('chevron-right', 'list-row__chev'));
  };
  const buildHub = () => {
    const made = HUB_PAGES.map(hubRow);
    updaters.push(() => {
      const all = summaries();
      for (const [i, p] of HUB_PAGES.entries()) {
        const { sumEl, sumText, warnIc } = made[i];
        const s = all[p.key];
        setText(sumText, s.text);
        sumEl.classList.toggle('is-warn', s.warn);
        if (s.warn && !warnIc.isConnected) sumEl.prepend(warnIc);
        else if (!s.warn) warnIc.remove();
      }
    });
    const titleId = uid('hub');
    const list = h('section', { class: 'hub__rows', 'aria-labelledby': titleId },
      h('div', { class: 'list hub__list' }, [made[0].el, planRow(), made.slice(1).map((r) => r.el)]));
    return h('div', { class: 'page hub' },
      // 4.0 (D61): Settings left the tab bar: a page with a way back
      h('header', { class: 'page__head hub-head--back' }, h('button', { class: 'icon-btn', type: 'button',
        'aria-label': t('common.back'), onClick: () => ctx.router.back() }, icon('arrow-left')),
      h('h1', { class: 'page__title', id: titleId }, t('set.title')), h('div', { class: 'page__actions' }, searchButton(ctx), tourButton(ctx))),
      h('div', { class: 'page__body' }, hubFind(list), banner, list));
  };

  // ---- 4.6 (D69, UX §7.78): the search ----
  /** The field on top of the hub: while something is typed, the settings it finds stand in the place of the pages. */
  const hubFind = (list) => {
    const back = leftFind?.depth === entryDepth() ? leftFind : null;   // back from a setting it found
    leftFind = null;
    const out = h('div', { class: 'hub-find__out', hidden: true });
    let say = 0;
    const open = (item) => {
      leftFind = { text: field.input.value, id: item.id, depth: entryDepth() };
      openFound(ctx, item);
    };
    const draw = (text) => {
      const query = text.trim();
      list.hidden = query !== '';
      out.hidden = query === '';
      clearTimeout(say);
      if (!query) {
        out.replaceChildren();
        return;
      }
      const items = findIn(query, settingsIndex(ctx, { records: state.rides, inSettings: true })).groups.flatMap((g) => g.items);
      out.replaceChildren(items.length ? h('div', { class: 'list' }, items.map((item) => foundRow(item, open))) : nothingFound(query),
        h('button', { class: 'btn btn--ghost btn--block', type: 'button', dataset: { fk: 'set-find-all' },
          onClick: () => ctx.ui.search({ text: query }) }, icon('search'), t('find.everywhere')));
      say = setTimeout(() => {
        if (!state.disposed) announce(items.length ? t('find.count', { n: items.length }) : t('find.none', { query }));
      }, FOUND_SAY_MS);
    };
    const field = findField({ label: t('find.settings'), fk: 'set-find', value: back?.text ?? '', onInput: draw,
      onEnter: () => out.querySelector('.find-row')?.click() });
    offs.push(() => clearTimeout(say));
    if (back) {
      draw(back.text);
      later(() => [...out.querySelectorAll('.find-row')].find((el) => el.dataset.found === back.id)?.focus(), 0);
    }
    return h('div', { class: 'hub-find' }, field.el, out);
  };
  /** The row the search led to: in the middle of the page, marked for a moment, its control with the focus. */
  const showWanted = () => {
    const el = wanted ? pageRowEls[wanted] : null;
    if (!el || el.hidden) return;   // not there yet: a row that waits for what is recorded
    wanted = null;
    later(() => {   // after app.js focuses the page
      el.scrollIntoView?.({ block: 'center' });
      const control = /^(BUTTON|A)$/.test(el.tagName) ? el
        : el.querySelector('[aria-checked="true"]') ?? el.querySelector('button, input, select, a');
      control?.focus?.({ preventScroll: true });
      el.classList.add('is-found');
      later(() => el.classList.remove('is-found'), FOUND_MARK_MS);
    }, 0);
  };

  // ---- a page ----
  const buildPage = (key) => {
    const titleId = uid('page');
    const head = h('header', { class: 'topbar' },
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('common.back'),
        onClick: () => ctx.router.back() }, icon('arrow-left')),
      h('h1', { class: 'topbar__title', id: titleId, tabindex: '-1' }, t(`set.group.${key}`)),
      barActions(ctx));
    const sections = PAGE_LISTS[key].map(([heading, ids], i) => {
      const subId = heading ? uid('grp') : null;
      const list = h('div', { class: 'list' }, ids.map((id) => {
        const el = ROW[id]();
        el.dataset.row = id;   // the row's id in PAGE_LISTS (tests, headless checks)
        pageRowEls[id] = el;
        return el;
      }));
      const el = h('section', { class: 'hub-page__list', 'aria-labelledby': subId ?? titleId },
        heading ? h('h2', { class: 'list__title', id: subId }, t(heading)) : null, list);
      if (i === 0) groups[key] = el;
      return el;
    });
    const body = h('div', { class: 'page__body' }, sections);
    if (key === 'data') {
      groups.data.querySelector('.list').before(reminder.slot);   // the backup reminder sits above the rows
      body.append(filePicker);
    }
    return h('div', { class: ['page', 'hub-page', `hub-page--${key}`] }, head, body);
  };

  const content = page ? buildPage(page) : buildHub();
  root.replaceChildren(content);

  // ---- live updates ----
  const on = (emitter, type, fn) => {
    if (typeof emitter?.on === 'function') offs.push(emitter.on(type, fn));
  };
  const needsRides = page === null || page === 'goals' || page === 'data';
  for (const type of ['settings', 'installed', 'install-available', 'lock', 'library', 'cloud',
    'health-connect', 'reminders']) on(ctx.events, type, refresh);   // 4.3: back from Android's settings; reminders: General › Reminders
  for (const type of ['ride-saved', 'ride-deleted', 'ride-updated', 'ride-resumed']) {
    on(ctx.events, type, () => { if (needsRides) reloadRides(); else state.rides = null; });
  }
  on(ctx.events, 'sw-update', (payload) => {
    state.updateReady = true;
    state.updatePayload = payload ?? null;
    refresh();
  });
  for (const type of ['state', 'info', 'source']) on(ctx.bike, type, refresh);
  for (const type of ['state', 'info']) on(ctx.hrm, type, refresh);
  on(ctx.recorder, 'state', refresh);
  if (page === 'sound') {
    // The Phone notification row follows the permission when it changes outside this tap (Android settings).
    try {
      globalThis.navigator?.permissions?.query?.({ name: 'notifications' })?.then((status) => {
        if (state.disposed || typeof status?.addEventListener !== 'function') return;
        const onChange = () => refresh();
        status.addEventListener('change', onChange);
        offs.push(() => status.removeEventListener('change', onChange));
      }).catch(() => {});
    } catch { /* no Permissions API */ }
  }

  state.updateReady = ctx.update?.available === true;
  refresh();
  if (page === 'data') loadStorage();
  if (needsRides) reloadRides();
  if (page === null || page === 'data') {
    readCardMemory(ctx.db).then((mem) => {
      if (state.disposed) return;
      reminder.laterAt = mem.backupLaterAt;
      reminder.loaded = true;
      refresh();
    });
  }
  if (!state.updateReady) {
    try {
      globalThis.navigator?.serviceWorker?.getRegistration?.().then((reg) => {
        if (reg?.waiting && globalThis.navigator.serviceWorker.controller && !state.disposed) {
          state.updateReady = true;
          refresh();
        }
      }).catch(() => {});
    } catch { /* no service worker here */ }
  }

  // Deep links (settingsRoute): ?open=ftp | weight | age | weekly opens that sheet over its page; ?open=workouts
  // goes to the Workouts tab's My workouts (1.3's row moved there in 2.1).
  if (route.redirect) later(() => ctx.router.go(route.redirect, { replace: true }), 0);
  const opener = { ftp: openFtpSheet, weight: openWeightSheet, age: openAgeSheet, weekly: openWeeklySheet,
    height: openHeightSheet, widget: ctx.phone ? openWidget : null,   // 3.15: the widget only in the app
    reminders: openAllReminders,
    shortcuts: ctx.phone ? openShortcuts : null }[route.open];   // 4.16
  if (opener) later(opener, 0);

  return {
    destroy() {
      if (state.disposed) return;
      state.disposed = true;
      for (const off of offs) off();
      for (const id of timers) clearTimeout(id);
      timers.clear();
      closeSheet?.();
      closeSheet = null;
      for (const close of closers) {
        try { close(); } catch (err) { console.error('[settings] close', err); }
      }
      closers.clear();
      removeBanner?.();
      reminder.remove?.();
      content.remove();
    },
  };
}

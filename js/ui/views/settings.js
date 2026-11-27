// Settings view (#/settings, UX_SPEC §5.7): the You · Goals · Riding · Alerts · Sound & voice · Bike · Heart-rate strap
// · Your data · App groups in order, each row with its control (switch in place, segmented control in a stacked row,
// or a value sheet) and help text. Every change saves at once through ctx.saveSettings (validated by
// core/settings.js); there are no Save buttons. Also exports the form controls shared with onboarding.js (number
// stepper, segmented control, switch, choice cards, number field) and the pure helpers of
// tests/settings-view-logic.test.mjs. All copy lives in js/ui/strings.js (D10).

import { h, icon } from '../dom.js';
import { notifyPermission, requestNotifyPermission, tryAlert } from '../ride-alert.js';
import { t } from '../strings.js';
import { openRemindersSheet, remindersValueText } from '../reminders.js';
import { openMyWorkouts, workoutsValueText } from '../workout-editor.js';   // 1.3 My workouts (UX §7.25, D21)
import { openPlanSheet, planRowValue } from '../training-plan.js';   // 1.3 training plans (UX §5.7, §7.26, D22)
import { DASH, isNum, fmtInt, fmtDayLabel, kgToLb, lbToKg } from '../../core/format.js';
import { isRide } from '../../core/activity.js';   // 2.0: "Recalculate all rides" touches rides only (D32)
import {
  LIMITS, OPTIONS, THEME_KEY, effectiveFtp, effectiveHrZoneMethod, effectiveMaxHr, maxHrSource, ageFromBirthYear,
  mergeSettings,
} from '../../core/settings.js';
import { alertDistanceCount, alertDistanceFromView, alertDistanceView } from '../../ride/alerts.js';
import { eftp, estimatePower, isDemoRide, recomputeRide, suggestFtp } from '../../ride/metrics.js';
import {
  HERO_METRICS, SLOT_KEYS, TILE_METRICS, assignSlots, slotAllows, slotAvailability, swapLayout,
} from '../../ride/slots.js';
import { resolveSources } from '../../ride/sources.js';
import { EXPORT_MIME, backupFileName, toBackupText } from '../../data/export.js';
import { parseBackup, restoredLibrary } from '../../data/db.js';
import { CARD_KV, backupCopy, backupReminder, readCardMemory } from '../home-cards.js';

const SAVE_MS = 350;              // debounce of stepper / typing saves (flushed when the sheet closes)
const HOLD_DELAY_MS = 500;        // UX §4.4: press-and-hold repeats after 500 ms …
const HOLD_REPEAT_MS = 250;       // … at 4 / s
const CLICK_AFTER_POINTER_MS = 600;
const LAP_KM = Object.freeze({
  metric: Object.freeze({ '5km': 5, '10km': 10 }),
  imperial: Object.freeze({ '5km': 8.04672, '10km': 16.09344 }),   // 5 / 10 mi (CONTRACT_CHANGES §1.2)
});
const IMPERIAL_REGIONS = new Set(['US', 'LR', 'MM']);

/** Auto-lap choices of the list sheet, in order (UX §5.7). */
export const AUTO_LAP_OPTIONS = Object.freeze(['off', '5min', '10min', '5km', '10km']);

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
    if (shown < 1000 || i === units.length - 1) return `${String(shown)} ${units[i]}`;
    v /= 1000;
    i += 1;
  }
}

/**
 * Next stepper value: ± one step on the step grid (an off-grid value snaps to the next grid point in that
 * direction), clamped to [min, max]. 75 → 75.5 (step 0.5), 75.3 → 75.5 / 75, 250 + → 250.
 * @param {number|null} value
 * @param {number} dir +1 or −1
 * @param {{ min?: number, max?: number, step?: number }} [limits]
 * @returns {number}
 */
export function stepValue(value, dir, { min = -Infinity, max = Infinity, step = 1 } = {}) {
  const s = isNum(step) && step > 0 ? step : 1;
  if (!isNum(value)) return clamp(dir > 0 ? min : max, min, max);
  const q = value / s;
  const onGrid = Math.abs(q - Math.round(q)) < 1e-7;
  let next;
  if (dir > 0) next = onGrid ? (Math.round(q) + 1) * s : Math.ceil(q) * s;
  else next = onGrid ? (Math.round(q) - 1) * s : Math.floor(q) * s;
  return fine(clamp(next, min, max));
}

/**
 * Value snapped to the step grid and clamped (calibration 5 %, weekly goal 10 min).
 * @param {number} value
 * @param {{ min?: number, max?: number, step?: number }} [limits]
 * @returns {number}
 */
export function snapValue(value, { min = -Infinity, max = Infinity, step = 1 } = {}) {
  if (!isNum(value)) return value;
  const s = isNum(step) && step > 0 ? step : 1;
  return fine(clamp(Math.round(value / s) * s, min, max));
}

/**
 * Stepper / field text: whole numbers without decimals, else up to `decimals` (75 → "75", 75.5 → "75.5").
 * @param {number|null} value
 * @param {number} [decimals]
 * @returns {string}
 */
export function stepperText(value, decimals = 0) {
  if (!isNum(value)) return DASH;
  if (!(decimals > 0)) return String(Math.round(value));
  return String(Number(value.toFixed(decimals)));
}

/**
 * 'valid.high' / 'valid.low' when a value lies outside its hard range (UX §4.4, §5.9), else null.
 * @param {number|null} value
 * @param {{ min?: number, max?: number }} [limits]
 * @returns {'valid.high'|'valid.low'|null}
 */
export function rangeMessageKey(value, { min = -Infinity, max = Infinity } = {}) {
  if (!isNum(value)) return null;
  if (value > max) return 'valid.high';
  if (value < min) return 'valid.low';
  return null;
}

/**
 * Parse a typed number ("75,5" works too) and clamp it to the hard range. Empty or unreadable text → value null.
 * @param {string|null} text
 * @param {{ min?: number, max?: number, decimals?: number }} [opts]
 * @returns {{ value: number|null, raw: number|null, message: 'valid.high'|'valid.low'|null }}
 */
export function parseNumberText(text, { min = -Infinity, max = Infinity, decimals = 0 } = {}) {
  const s = String(text ?? '').trim().replace(',', '.');
  if (!/^[+]?(\d+\.?\d*|\.\d+)$/.test(s)) return { value: null, raw: null, message: null };
  const n = Number(s);
  if (!Number.isFinite(n)) return { value: null, raw: null, message: null };
  const raw = decimals > 0 ? Number(n.toFixed(decimals)) : Math.round(n);
  return { value: clamp(raw, min, max), raw, message: rangeMessageKey(raw, { min, max }) };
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
  return `${stepperText(v.value, v.decimals)} ${v.unit}`;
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
 * @param {number} [nowYear]
 * @returns {string}
 */
export function maxHrValueText(profile, nowYear) {
  const n = effectiveMaxHr(profile, nowYear);
  if (n === null) return t('common.notSet');
  const v = `${fmtInt(n)} ${t('unit.bpm')}`;
  return maxHrSource(profile, nowYear) === 'age' ? `${v} · ${t('dq.from.age')}` : v;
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
 * this phone's settings.
 * @param {'merge'|'replace'} mode
 * @param {object[]|null} ridesBefore the rides on this phone before the import
 * @returns {boolean}
 */
export function shouldRestoreSettings(mode, ridesBefore) {
  if (mode === 'replace') return true;
  if (!Array.isArray(ridesBefore)) return false;
  return !ridesBefore.some((r) => r && !isDemoRide(r));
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
 * Settings to apply after a restore that brings settings back (shouldRestoreSettings): the backup's settings,
 * keeping what belongs to this phone (paired bike and strap, demo switch, last backup when set) and staying onboarded.
 * A phone without a last backup takes the file's own date (the settings inside a file are from before that backup, so
 * their date is the backup before it, or none), so the backup reminder (UX §7.20) counts from the file just restored.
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
  return {
    ...restored,
    onboarded: true,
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
 * logged; the restored rides and workouts stand.
 * @param {object} ctx app context (ctx.library: { get(), update(fn) })
 * @param {{ library?: object|null }|null} res what db.importBackup() answered
 * @param {'merge'|'replace'} mode
 * @returns {Promise<object|null>} the library written, or null when the phone's was left as it is
 */
export async function restoreLibrary(ctx, res, mode) {
  const lib = ctx?.library;
  if (!res?.library || typeof lib?.get !== 'function' || typeof lib?.update !== 'function') return null;
  const next = restoredLibrary(lib.get(), res.library, mode);
  if (!next || typeof next !== 'object') return null;
  try {
    return await lib.update(() => next);
  } catch (err) {
    console.warn('[settings] the backup\'s library was not restored', err);
    return null;
  }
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
 * "Recalculate all rides" (UX §5.7 / §5.4.3): metrics.recomputeRide() for every ride with streams, written back
 * in one putMany (changed streams too). Rides without streams are left alone.
 * @param {{ rides: { list: Function, putMany: Function }, streams: { get: Function } }} db
 * @param {object} settings current settings
 * @param {{ recompute?: Function }} [opts]
 * @returns {Promise<string[]>} ids of the rides that were updated
 */
export async function recalcAllRides(db, settings, { recompute = recomputeRide } = {}) {
  const list = await db.rides.list();
  const updated = [];
  const streamsById = new Map();
  for (const ride of Array.isArray(list) ? list : []) {
    if (!isRide(ride)) continue;   // 2.0: a workout's summary comes from its sets, never from a ride recalculation
    let streams = null;
    try {
      streams = await db.streams.get(ride.id);
    } catch {
      streams = null;
    }
    if (!streams || !Array.isArray(streams.t) || streams.t.length === 0) continue;
    const res = recompute(ride, streams, settings);
    if (!res?.ride) continue;
    updated.push(res.ride);
    if (res.streams && res.streams !== streams) streamsById.set(ride.id, res.streams);
  }
  if (updated.length) await db.rides.putMany(updated, streamsById);
  return updated.map((r) => r.id);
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
  return assignSlots({ sources: bike?.sources, capabilities: bike?.capabilities, primary: display.primary,
    layout: display.layout ?? null });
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
  const list = slot === 'hero' ? HERO_METRICS : TILE_METRICS;
  return list.map((metric) => {
    const disabled = has?.[metric] !== true;
    const other = disabled ? null : SLOT_KEYS.find((s) => s !== slot && shown?.[s] === metric) ?? null;
    const swaps = other !== null && slotAllows(other, shown?.[slot] ?? null);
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

function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}

function fine(x) {
  return Math.round(x * 1e6) / 1e6;
}

function near(a, b) {
  return isNum(a) && Math.abs(a - b) < 1e-6;
}

// ---- shared form controls (also used by onboarding.js) ---------------------------------------------------------

let uidSeq = 0;

/** Unique element id for label / description wiring. @param {string} prefix */
export function uid(prefix = 'f') {
  uidSeq += 1;
  return `${prefix}-${uidSeq}`;
}

const setText = (el, text) => {
  const s = text === null || text === undefined ? '' : String(text);
  if (el.textContent !== s) el.textContent = s;
};

/**
 * Inline validation line (`.field__error`: warning icon + "That looks high — check it?").
 * @param {string} [id]
 * @returns {{ el: HTMLElement, show: (key: string|null) => void }}
 */
export function fieldError(id = uid('err')) {
  const text = h('span', null, '');
  const el = h('p', { class: 'field__error', id, hidden: true }, icon('warning'), text);
  return {
    el,
    show(key) {
      el.hidden = !key;
      setText(text, key ? t(key) : '');
    },
  };
}

/**
 * Number stepper (`.num-stepper`, UX §4.4): − · value · +. Tapping the value turns it into an `.input` for typing
 * (Enter / blur commits, out-of-range values are clamped and reported through onMessage); press-and-hold on − / +
 * repeats 4 / s after 500 ms.
 * @param {{ value: number, min: number, max: number, step?: number, decimals?: number, snap?: boolean,
 *   unit?: string, label?: string, labelledBy?: string, onChange?: (v: number) => void,
 *   onMessage?: (key: string|null) => void }} opts
 * @returns {{ el: HTMLElement, valueEl: HTMLElement, get value(): number, set: (v: number) => void,
 *   setUnit: (u: string) => void, setLimits: (l: object) => void, commit: () => void, destroy: () => void }}
 */
export function numStepper(opts) {
  const o = { step: 1, decimals: 0, snap: false, unit: '', label: '', ...opts };
  let value = clamp(isNum(o.value) ? o.value : o.min, o.min, o.max);
  let input = null;
  const hold = { timer: 0, repeat: 0, pointer: null, upAt: -Infinity };
  const numText = document.createTextNode('');
  const unitEl = h('span', { class: 'num-stepper__unit' }, o.unit);
  unitEl.hidden = !o.unit;
  const valueBtn = h('button', { class: 'num-stepper__value', type: 'button', 'aria-live': 'polite' }, numText, unitEl);
  const less = h('button', { class: 'num-stepper__btn', type: 'button', 'aria-label': t('stepper.less') }, icon('minus'));
  const more = h('button', { class: 'num-stepper__btn', type: 'button', 'aria-label': t('stepper.more') }, icon('plus'));
  const el = h('div', {
    class: 'num-stepper', role: 'group',
    'aria-label': o.labelledBy ? null : o.label || null, 'aria-labelledby': o.labelledBy || null,
  }, less, valueBtn, more);

  const render = () => {
    const text = stepperText(value, o.decimals);
    if (numText.data !== text) numText.data = text;
    less.setAttribute('aria-disabled', String(value <= o.min));
    more.setAttribute('aria-disabled', String(value >= o.max));
  };
  const change = (next) => {
    if (next === value) return false;
    value = next;
    render();
    o.onChange?.(value);
    return true;
  };
  const bump = (dir) => {
    o.onMessage?.(null);
    return change(stepValue(value, dir, o));
  };
  const stopHold = () => {
    clearTimeout(hold.timer);
    clearInterval(hold.repeat);
    hold.timer = 0;
    hold.repeat = 0;
    hold.pointer = null;
  };
  const onDown = (dir) => (e) => {
    if (!e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
    stopHold();
    hold.pointer = e.pointerId;
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* capture is optional */ }
    if (!bump(dir)) return;
    hold.timer = setTimeout(() => {
      hold.repeat = setInterval(() => { if (!bump(dir)) stopHold(); }, HOLD_REPEAT_MS);
    }, HOLD_DELAY_MS);
  };
  const onUp = (e) => {
    if (e.pointerId !== hold.pointer) return;
    stopHold();
    hold.upAt = performance.now();
  };
  // Keyboard / TalkBack activation arrives as a click without a pointer press; pointer presses stepped already.
  const onClick = (dir) => () => {
    if (performance.now() - hold.upAt < CLICK_AFTER_POINTER_MS) return;
    bump(dir);
  };
  const noMenu = (e) => e.preventDefault();
  const wire = [];
  for (const [btn, dir] of [[less, -1], [more, 1]]) {
    const list = [['pointerdown', onDown(dir)], ['pointerup', onUp], ['pointercancel', onUp],
      ['lostpointercapture', onUp], ['click', onClick(dir)], ['contextmenu', noMenu]];
    for (const [type, fn] of list) btn.addEventListener(type, fn);
    wire.push(() => { for (const [type, fn] of list) btn.removeEventListener(type, fn); });
  }

  const finishTyping = (commit) => {
    if (!input) return;
    const field = input;
    input = null;
    if (commit) {
      const res = parseNumberText(field.value, { min: o.min, max: o.max, decimals: o.decimals });
      if (res.value !== null) change(o.snap ? snapValue(res.value, o) : res.value);
      o.onMessage?.(res.message);
    }
    const hadFocus = document.activeElement === field;
    field.replaceWith(valueBtn);
    if (hadFocus) valueBtn.focus();
  };
  const startTyping = () => {
    if (input) return;
    input = h('input', {
      class: 'input', type: 'text', inputmode: o.decimals > 0 ? 'decimal' : 'numeric', autocomplete: 'off',
      enterkeyhint: 'done', value: stepperText(value, o.decimals),
      'aria-label': o.labelledBy ? null : o.label || null, 'aria-labelledby': o.labelledBy || null,
    });
    const field = input;
    field.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        finishTyping(true);
      }
    });
    field.addEventListener('blur', () => { if (input === field) finishTyping(true); });
    valueBtn.replaceWith(field);
    field.focus();
    field.select();
  };
  valueBtn.addEventListener('click', startTyping);
  render();

  return {
    el,
    valueEl: valueBtn,
    get value() { return value; },
    set(v) {
      if (!isNum(v)) return;
      value = clamp(v, o.min, o.max);
      render();
    },
    setUnit(u) {
      o.unit = u ?? '';
      setText(unitEl, o.unit);
      unitEl.hidden = !o.unit;
    },
    setLimits(l) {
      Object.assign(o, l);
      value = clamp(value, o.min, o.max);
      render();
    },
    commit() { finishTyping(true); },
    destroy() {
      stopHold();
      finishTyping(false);
      for (const off of wire) off();
      valueBtn.removeEventListener('click', startTyping);
    },
  };
}

/**
 * Segmented control (`.seg` + `.seg__btn` with aria-pressed).
 * @param {{ label?: string, labelledBy?: string, options: { value: any, label: string, disabled?: boolean }[],
 *   value: any, onPick?: (v: any) => void }} opts
 * @returns {{ el: HTMLElement, set: (v: any) => void, setDisabled: (v: any, off: boolean) => void,
 *   setLabel: (v: any, text: string) => void, get value(): any }}
 */
export function segControl({ label, labelledBy, options, value, onPick }) {
  let current = value;
  const btns = new Map();
  const el = h('div', { class: 'seg', role: 'group', 'aria-label': labelledBy ? null : label || null,
    'aria-labelledby': labelledBy || null });
  const set = (v) => {
    current = v;
    for (const [k, b] of btns) b.setAttribute('aria-pressed', String(k === v));
  };
  for (const opt of options) {
    const b = h('button', { class: 'seg__btn', type: 'button', aria: { pressed: String(opt.value === current) },
      disabled: !!opt.disabled }, opt.label);
    b.addEventListener('click', () => {
      if (b.disabled || opt.value === current) return;
      set(opt.value);
      onPick?.(opt.value);
    });
    btns.set(opt.value, b);
    el.append(b);
  }
  return {
    el,
    set,
    get value() { return current; },
    setDisabled(v, off) {
      const b = btns.get(v);
      if (b) b.disabled = !!off;
    },
    setLabel(v, text) {
      const b = btns.get(v);
      if (b) setText(b, text);
    },
  };
}

/**
 * Switch (`<button class="switch" role="switch" aria-checked>`).
 * @param {{ label: string, checked?: boolean, describedBy?: string, onToggle?: (on: boolean) => void }} opts
 * @returns {{ el: HTMLElement, set: (on: boolean) => void, setDisabled: (off: boolean) => void }}
 */
export function switchControl({ label, checked = false, describedBy, onToggle }) {
  const el = h('button', { class: 'switch', type: 'button', role: 'switch', aria: { checked: String(!!checked) },
    'aria-label': label, 'aria-describedby': describedBy || null }, h('span', { class: 'switch__thumb' }));
  el.addEventListener('click', () => {
    if (el.disabled) return;
    const next = el.getAttribute('aria-checked') !== 'true';
    el.setAttribute('aria-checked', String(next));
    onToggle?.(next);
  });
  return {
    el,
    set(on) { el.setAttribute('aria-checked', String(!!on)); },
    setDisabled(off) { el.disabled = !!off; },
  };
}

/**
 * Choice cards (`.choice`, role="radio" in a role="radiogroup"); a checked card shows its nested `.field`.
 * Arrow keys move the choice, Space / Enter pick it.
 * @param {{ label?: string, labelledBy?: string, value: any, onPick?: (v: any) => void,
 *   options: { value: any, title: string, sub?: string, field?: Node|null }[] }} opts
 * @returns {{ el: HTMLElement, set: (v: any) => void, get value(): any, setTitle: (v: any, s: string) => void }}
 */
export function choiceGroup({ label, labelledBy, options, value, onPick }) {
  const gid = uid('choice');
  let current = value;
  const items = options.map((opt, i) => {
    const titleId = `${gid}-${i}-t`;
    const subId = opt.sub ? `${gid}-${i}-s` : null;
    const title = h('span', { class: 'choice__title', id: titleId }, opt.title);
    const el = h('div', {
      class: 'choice', role: 'radio', aria: { checked: String(opt.value === current) },
      tabindex: opt.value === current ? '0' : '-1', 'aria-labelledby': titleId, 'aria-describedby': subId,
    }, h('span', { class: 'choice__radio', 'aria-hidden': 'true' }), title,
    opt.sub ? h('span', { class: 'choice__sub', id: subId }, opt.sub) : null, opt.field ?? null);
    return { opt, el, title };
  });
  const set = (v) => {
    current = v;
    for (const it of items) {
      const on = it.opt.value === v;
      it.el.setAttribute('aria-checked', String(on));
      it.el.tabIndex = on ? 0 : -1;
    }
  };
  const pick = (v) => {
    if (v === current) return;
    set(v);
    onPick?.(v);
  };
  items.forEach((it, i) => {
    it.el.addEventListener('click', () => pick(it.opt.value));
    it.el.addEventListener('keydown', (e) => {
      if (e.target !== it.el) return;                        // typing in the nested field
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        pick(it.opt.value);
        return;
      }
      const delta = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
      if (!delta) return;
      e.preventDefault();
      const next = items[(i + delta + items.length) % items.length];
      next.el.focus();
      pick(next.opt.value);
    });
  });
  const el = h('div', { class: 'stack', role: 'radiogroup', 'aria-label': labelledBy ? null : label || null,
    'aria-labelledby': labelledBy || null }, items.map((it) => it.el));
  return {
    el,
    set,
    get value() { return current; },
    setTitle(v, text) {
      const it = items.find((x) => x.opt.value === v);
      if (it) setText(it.title, text);
    },
  };
}

/**
 * Typed number field (`.field` > label + `.input` + `.field__error`). In-range input reports through onValid
 * as you type; commit() (blur, Enter) clamps an out-of-range value to the hard range and reports it.
 * @param {{ label: string, value?: number|string|null, limits: { min: number, max: number }, decimals?: number,
 *   placeholder?: string, onValid?: (v: number) => void, onMessage?: (key: string|null) => void }} opts
 * @returns {{ el: HTMLElement, input: HTMLInputElement, commit: () => number|null, focus: () => void,
 *   set: (v: number|null) => void }}
 */
export function numberField({ label, value = null, limits, decimals = 0, placeholder, onValid, onMessage }) {
  const id = uid('num');
  const err = fieldError(`${id}-err`);
  const input = h('input', {
    class: 'input', id, type: 'text', inputmode: decimals > 0 ? 'decimal' : 'numeric', autocomplete: 'off',
    enterkeyhint: 'done', value: isNum(value) ? stepperText(value, decimals) : (value ?? ''),
    placeholder: placeholder || null, 'aria-describedby': err.el.id,
  });
  const el = h('div', { class: 'field' }, h('label', { class: 'field__label', for: id }, label), input, err.el);
  const show = (key) => {
    err.show(key);
    input.setAttribute('aria-invalid', String(!!key));
    onMessage?.(key);
  };
  const check = (commit) => {
    const res = parseNumberText(input.value, { ...limits, decimals });
    show(res.message);
    if (res.value === null) return null;
    if (commit) {
      if (res.message) input.value = stepperText(res.value, decimals);
      onValid?.(res.value);
    } else if (!res.message) {
      onValid?.(res.value);
    }
    return res.value;
  };
  input.addEventListener('input', () => check(false));
  input.addEventListener('change', () => check(true));
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    check(true);
  });
  return {
    el,
    input,
    commit: () => check(true),
    focus: () => input.focus(),
    set(v) {
      input.value = isNum(v) ? stepperText(v, decimals) : '';
      show(null);
    },
  };
}

/**
 * Debounced call with the latest argument; flush() runs a pending call now, cancel() drops it.
 * @param {(v: any) => any} fn
 * @param {number} [ms]
 */
export function debounced(fn, ms = SAVE_MS) {
  let timer = 0;
  let pending = false;
  let last;
  const run = () => {
    clearTimeout(timer);
    if (!pending) return;
    pending = false;
    fn(last);
  };
  return {
    push(v) {
      last = v;
      pending = true;
      clearTimeout(timer);
      timer = setTimeout(run, ms);
    },
    flush: run,
    cancel() {
      clearTimeout(timer);
      pending = false;
    },
    get pending() { return pending; },
  };
}

/**
 * Save `text` as a file download (Blob + <a download>); the URL is revoked later.
 * @param {string} text
 * @param {string} name file name
 * @param {string} mime
 */
export function downloadText(text, name, mime) {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = h('a', { href: url, download: name, hidden: true });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/**
 * Back up all rides: Settings › Your data › "Back up all rides", and "Back up now" on the backup reminder (Ride home
 * and the Your data banner, UX §7.20). The backup as a .json download, its date in settings.data.lastBackupAt (which
 * ends the reminder), then the toast "Backup saved to Downloads." Rejects when the backup could not be built; the
 * caller shows the error.
 * @param {{ db: { exportBackup: Function }, saveSettings: (patch: object) => any, ui: { toast: Function } }} ctx
 * @param {{ now?: number, save?: (text: string, name: string, mime: string) => void }} [opts] save: the download
 * @returns {Promise<void>}
 */
export async function backupAllRides(ctx, { now = Date.now(), save = downloadText } = {}) {
  const data = await ctx.db.exportBackup({ now });
  save(toBackupText(data), backupFileName(now, 'json'), EXPORT_MIME.json);
  try {
    await ctx.saveSettings({ data: { lastBackupAt: now } });
  } catch (err) {
    console.warn('[settings] last backup date not saved', err);   // the file is saved either way
  }
  ctx.ui.toast(t('backup.saved'));
}

/**
 * Settings › App › Zone colours (1.5, UX §5.7, §7.35): puts a decorative `.zmix` strip of power zones Z1–Z7 under the
 * row's text. The strip uses the zone tokens, so it always shows the palette in use and changes with a pick.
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

/** Settings route module (UX §5.7). */
const view = {
  id: 'settings',
  /**
   * @param {HTMLElement} root
   * @param {object} ctx app context
   * @param {{ id?: string|null, query?: Record<string, string> }} [params] query.section scrolls to a group
   */
  mount(root, ctx, params) {
    active?.destroy();
    active = createSettings(root, ctx, params ?? {});
  },
  unmount() {
    active?.destroy();
    active = null;
  },
};
export default view;

const RIDE_ACTIVE = new Set(['riding', 'paused']);

function createSettings(root, ctx, params) {
  const offs = [];
  const updaters = [];
  const timers = new Set();
  const groups = {};
  const state = {
    disposed: false, rides: null, storage: null, storageLoaded: false, updateReady: false, updatePayload: null,
    busy: new Set(),
  };
  let closeSheet = null;
  let removeBanner = null;
  let closeWorkouts = null;   // 1.3: My workouts' sheets (js/ui/workout-editor.js), closed with the view

  const S = () => ctx.settings;
  const nowYear = () => new Date().getFullYear();
  const rideActive = () => RIDE_ACTIVE.has(ctx.recorder?.state);
  const later = (fn, ms) => {
    const id = setTimeout(() => {
      timers.delete(id);
      if (!state.disposed) fn();
    }, ms);
    timers.add(id);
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

  /** Button row (value sheet, navigation, action): render() → { title, sub, value, valueIcon, warn, hidden }. */
  const navRow = ({ ic, danger = false, chevron = true, onClick, render }) => {
    const titleEl = h('span', { class: 'list-row__title' });
    const subEl = h('span', { class: 'list-row__sub' });
    const value = valueSlot();
    const el = h('button', { class: ['list-row', danger && 'list-row--danger'], type: 'button' },
      ic ? icon(ic, 'list-row__ic') : null, h('span', { class: 'list-row__main' }, titleEl, subEl), value.el,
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
      value.set(r.value, !!r.valueIcon);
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

  /** Static row (value, optional text action). render() → { title, sub, value, valueIcon, action, hidden }. */
  const staticRow = ({ ic, render }) => {
    const titleEl = h('span', { class: 'list-row__title' });
    const subEl = h('span', { class: 'list-row__sub' });
    const value = valueSlot();
    const actionBtn = h('button', { class: 'btn btn--text', type: 'button' });
    let action = null;
    actionBtn.addEventListener('click', () => action?.onClick?.());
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
      if (action) setText(actionBtn, action.label);
    };
    return addRow({ el, update });
  };

  const group = (key, titleKey, rows) => {
    const titleId = uid('grp');
    const el = h('section', { 'aria-labelledby': titleId },
      h('h2', { class: 'list__title', id: titleId }, t(titleKey)), h('div', { class: 'list' }, rows));
    groups[key] = el;
    return el;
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
      if (hide.isConnected) hide.replaceWith(show);
    });
    return a;
  };

  // ---- value sheets ----
  const openStepperSheet = (spec) => {
    const labelId = uid('stp');
    const err = fieldError();
    const saver = debounced((v) => spec.onSave(v));
    const stepper = numStepper({
      value: spec.value, min: spec.min, max: spec.max, step: spec.step ?? 1, decimals: spec.decimals ?? 0,
      snap: !!spec.snap, unit: spec.unit ?? '', labelledBy: labelId,
      onChange: (v) => {
        saver.push(v);
        spec.onLive?.(v);
      },
      onMessage: (key) => err.show(key),
    });
    const label = h('span', { class: 'field__label u-sr', id: labelId }, spec.title);
    const content = [
      spec.lead ? h('p', { class: 'sheet__lead' }, spec.lead) : null,
      h('div', { class: 'field' }, label, stepper.el, err.el),
      spec.extra ? spec.extra(stepper) : null,
    ];
    const actions = spec.clear ? h('button', { class: 'btn btn--text', type: 'button', onClick: () => {
      saver.cancel();
      spec.clear.onClear();
      closeSheet?.();
    } }, spec.clear.label) : null;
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

  const openWeightSheet = () => {
    const units = S().units;
    const v = weightView(S().profile.weightKg, units);
    openStepperSheet({
      title: t('set.you.weight'), lead: t('set.you.weight.help'), ...v,
      onSave: (val) => save({ profile: { weightKg: weightFromView(val, units) } }),
    });
  };

  const openAgeSheet = () => {
    const p = S().profile;
    const age = ageFromBirthYear(p.birthYear, nowYear());
    openStepperSheet({
      title: t('set.you.age'), lead: t('set.you.age.help'), value: age ?? 45, ...LIMITS.age,
      onSave: (val) => save({ profile: { birthYear: nowYear() - val } }),
      clear: p.birthYear === null ? null : { label: t('common.notSet'), onClear: () => save({ profile: { birthYear: null } }) },
    });
  };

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
    const fromAge = effectiveMaxHr({ ...p, maxHr: null }, nowYear());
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

  const openAutoLapSheet = () => {
    const units = S().units;
    openListSheet({
      title: t('set.riding.autoLap'), value: autoLapOption(S().ride),
      options: AUTO_LAP_OPTIONS.map((v) => ({ value: v, label: t(`set.riding.autoLap.${v}`, { units }) })),
      onPick: (v) => save({ ride: autoLapPatch(v, units) }),
    });
  };

  /** Settings › App › Theme (1.2, UX §5.7, §7.23): Dark · Light · Match phone; the pick saves and paints at once. */
  const openThemeSheet = () => openListSheet({
    title: t('set.app.theme'), value: S().display.theme,
    options: OPTIONS.theme.map((v) => ({ value: v, label: t(`set.app.theme.${v}`) })),
    onPick: (v) => save({ display: { theme: v } }),
  });

  /** Settings › App › Zone colours (1.5, UX §5.7, §7.35): Standard · Colour-blind friendly, a list sheet like Theme
   *  with the help text as its lead; app.js paints the pick at once. */
  const openZoneColorsSheet = () => openListSheet({
    title: t('set.app.zoneColors'), lead: t('set.app.zoneColors.help'), value: S().display.zoneColors,
    options: OPTIONS.zoneColors.map((v) => ({ value: v, label: t(`set.app.zoneColors.${v}`) })),
    onPick: (v) => save({ display: { zoneColors: v } }),
  });

  /** Customise ride screen (D14, UX §5.7.1): the schematic of the Main page; a tap on a slot shows its picker in the
   *  same sheet; a pick saves at once (swapping with the slot that showed the metric) and returns to the schematic. */
  const openLayoutSheet = () => {
    const offs = [];
    const lead = h('p', { class: 'sheet__lead' }, t('layout.lead'));
    const mapEl = h('div', { class: 'layout-map', role: 'group', 'aria-label': t('set.riding.layout') });
    const note = h('p', { class: 'field__hint' }, t('set.applyNext'));
    const mapView = h('div', { class: 'layout-ed__map' }, lead, mapEl, note);
    const pickTitle = h('h3', { class: 'layout-pick__title', id: uid('pick') });
    const backBtn = h('button', { class: 'btn btn--text layout-pick__back', type: 'button' }, icon('chevron-left'),
      t('common.back'));
    const pickList = h('div', { class: 'list', role: 'radiogroup', 'aria-labelledby': pickTitle.id });
    const pickView = h('div', { class: 'layout-pick', hidden: true },
      h('div', { class: 'layout-pick__head' }, backBtn, pickTitle), pickList);
    const resetBtn = h('button', { class: 'btn btn--ghost', type: 'button' }, icon('refresh'), t('layout.reset'));
    const slotBtns = Object.fromEntries(SLOT_KEYS.map((slot) => {
      const btn = h('button', { class: `layout-map__slot layout-map__slot--${slot}`, type: 'button', dataset: { slot } });
      btn.addEventListener('click', () => showPicker(slot));
      mapEl.append(btn);
      return [slot, btn];
    }));
    let editing = null;
    let busy = false;
    const bike = () => layoutBike(S(), ctx.bike?.capabilities ?? null, { hrmConnected: ctx.hrm?.state === 'connected' });
    const metricName = (m) => t(`layout.metric.${m}`);

    const renderMap = () => {
      const shown = layoutShown(S(), bike());
      for (const slot of SLOT_KEYS) {
        const m = shown[slot];
        const btn = slotBtns[slot];
        const name = m ? metricName(m) : DASH;
        const kind = slot === 'hero' ? h('span', { class: 'layout-map__kind' }, t('layout.slot.hero')) : null;
        btn.replaceChildren(...[kind, h('span', { class: 'layout-map__name' }, m ? icon(LAYOUT_ICONS[m] ?? 'info') : null,
          h('span', null, name))].filter(Boolean));
        btn.setAttribute('aria-label', t('sr.layoutSlot', { slot: t(`layout.slot.${slot}`), metric: name }));
      }
      resetBtn.disabled = !S().display.layout;
    };

    const showMap = (focusSlot = null) => {
      editing = null;
      pickView.hidden = true;
      mapView.hidden = false;
      resetBtn.hidden = false;
      renderMap();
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

    /** @param {string} slot @param {string|null} [focusMetric] keep focus on this row (a re-render), else the checked one */
    function showPicker(slot, focusMetric = null) {
      const refresh = editing === slot && focusMetric !== null;
      editing = slot;
      const b = bike();
      const shown = layoutShown(S(), b);
      setText(pickTitle, t(`layout.slot.${slot}`));
      let checkedRow = null;
      let firstRow = null;
      const rows = layoutOptions(slot, shown, b.has).map((o) => {
        const sub = o.disabled ? (o.why ? t(o.why) : '')
          : o.swap ? t('layout.swap', { slot: t(`layout.slot.${o.swap}`) })
            : o.from ? t('layout.from', { slot: t(`layout.slot.${o.from}`) }) : '';
        const row = h('button', { class: 'list-row', type: 'button', role: 'radio', aria: { checked: String(o.checked) },
          disabled: o.disabled, dataset: { metric: o.metric } },
        icon(LAYOUT_ICONS[o.metric] ?? 'info', 'list-row__ic'),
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
      resetBtn.hidden = true;
      pickView.hidden = false;
      if (refresh) {
        const again = rows.find((r) => r.dataset.metric === focusMetric && !r.disabled);
        if (again) again.focus();
        return;
      }
      pickView.closest('.sheet__body')?.scrollTo?.({ top: 0 });
      (checkedRow ?? firstRow ?? backBtn).focus();
    }

    backBtn.addEventListener('click', () => showMap(editing));
    resetBtn.addEventListener('click', () => {
      if (busy || !S().display.layout) return;
      busy = true;
      save({ display: { layout: null } }).finally(() => {
        busy = false;
        if (!state.disposed) showMap();
        slotBtns.hero?.focus();
      });
    });
    const sync = () => {   // settings or the bike changed elsewhere: redraw in place, focus stays where it was
      if (state.disposed) return;
      const focused = pickList.contains(globalThis.document?.activeElement) ? globalThis.document.activeElement : null;
      if (editing) showPicker(editing, focused?.dataset?.metric ?? '');
      else renderMap();
    };
    for (const [emitter, type] of [[ctx.events, 'settings'], [ctx.bike, 'info'], [ctx.bike, 'source']]) {
      if (typeof emitter?.on === 'function') offs.push(emitter.on(type, () => { if (!busy) sync(); }));
    }
    renderMap();
    openSheet([mapView, pickView], {
      title: t('layout.title'), cls: 'sheet--layout', actions: resetBtn, initialFocus: slotBtns.hero,
      onClose: () => { for (const off of offs.splice(0)) off?.(); },
    });
  };

  const openTextSheet = (title, text) => openSheet(h('p', { class: 'sheet__lead' }, text), { title });

  const openAboutSheet = () => {
    openSheet(h('div', { class: 'stack' },
      h('p', null, h('b', null, `${t('app.name')} ${ctx.version ?? ''}`.trim())),
      h('p', { class: 'sheet__lead' }, t('app.tagline')),
      h('p', null, t('app.promise')),
      h('p', { class: 'dq' }, icon('shield'), h('span', null, t('set.privacy')))), { title: t('set.about') });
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
      ctx.ui.toast(t('restore.bad'), { kind: 'error' });
      return;
    }
    if (!state.disposed) openRestoreSheet(text, checked);
  });

  const openRestoreSheet = (text, checked) => {
    const n = checked.rides.length;
    let mode = 'merge';
    const warn = h('p', { class: 'field__error', hidden: true }, icon('warning'), t('restore.replaceWarn'));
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
        // the rides on this phone before the import decide whether a Merge also brings the settings back
        const before = mode === 'replace' ? [] : await ctx.db.rides.list().catch(() => null);
        const res = await ctx.db.importBackup(text, { mode });
        await restoreLibrary(ctx, res, mode);   // 2.0: importBackup returns the file's library and never writes it
        const next = shouldRestoreSettings(mode, before) ? restoredSettings(S(), res.settings, res.exportedAt) : null;
        if (next) await save(next);
        ctx.events?.emit?.('ride-updated', { ids: null, reason: 'restore' });
        closeSheet?.();
        const key = restoreToastKey({ restored: !!next, hadSettings: !!res.settings });
        ctx.ui.toast(t(key, { added: res.added, skipped: res.skipped }));
        if (!state.disposed) reloadRides();
      } catch (err) {
        go.classList.remove('is-busy');
        if (err?.code === 'not-a-backup') ctx.ui.toast(t('restore.bad'), { kind: 'error' });
        else toastError(err);
      }
    });
    openSheet(h('div', { class: 'field' }, seg.el, warn), { title: t('restore.title', { n }), actions: go });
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
        try {
          globalThis.localStorage?.removeItem('momentum.ui');
          globalThis.localStorage?.removeItem(THEME_KEY);   // the theme mirror: the reload paints the default (dark)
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

  // ---- Alerts (1.1 interval alerts, UX §7.19, ARCHITECTURE §10 D15) ----
  const ALERT_WAYS = ['screen', 'sound', 'voice', 'vibrate'];
  const alertValue = (kind) => {
    const a = S().alerts;
    if (kind === 'time') return a.timeOn ? t('set.alerts.time.every', { n: a.timeMin }) : t('common.off');
    if (!a.distanceOn) return t('common.off');
    return t('set.alerts.distance.every', { n: alertDistanceCount(a.distanceM, units()), units: units() });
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
    const dim = (on) => { for (const b of stepper.el.querySelectorAll('button')) b.disabled = !on; };
    const toggle = sheetSwitch(title, a[onKey], (on) => {
      dim(on);
      save({ alerts: { [onKey]: on } });
    });
    dim(a[onKey]);
    openSheet([
      h('p', { class: 'sheet__lead' }, t(time ? 'set.alerts.time.help' : 'set.alerts.distance.help')),
      h('div', { class: 'stack' }, h('div', { class: 'list' }, toggle.row),
        h('div', { class: 'field' }, h('span', { class: 'field__label', id: labelId }, t('set.alerts.every')),
          stepper.el, err.el)),
    ], {
      title, initialFocus: toggle.sw.el,
      onClose: () => {
        stepper.commit();
        saver.flush();
        stepper.destroy();
      },
    });
  };
  /** Alert with: the alert's own four switches (they apply even when Sound & voice is off). */
  const openAlertWaysSheet = () => {
    const rows = ALERT_WAYS.map((k) => sheetSwitch(t(`set.alerts.with.${k}`), S().alerts[k],
      (on) => save({ alerts: { [k]: on } })).row);
    openSheet([h('p', { class: 'sheet__lead' }, t('set.alerts.with.help')), h('div', { class: 'list' }, rows)],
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
  const tryAlertNow = () => {
    let plan = null;
    try { plan = tryAlert(ctx); } catch (err) { console.error('[settings] try alert', err); }
    const played = plan && ['banner', 'sound', 'voice', 'vibrate', 'notify'].some((k) => plan[k]);
    if (plan && !played) ctx.ui.toast(t('set.alerts.try.none'));
  };
  // The Phone notification row follows the permission when it changes outside this tap (Android settings).
  try {
    globalThis.navigator?.permissions?.query?.({ name: 'notifications' })?.then((status) => {
      if (state.disposed || typeof status?.addEventListener !== 'function') return;
      const onChange = () => refresh();
      status.addEventListener('change', onChange);
      offs.push(() => status.removeEventListener('change', onChange));
    }).catch(() => {});
  } catch { /* no Permissions API */ }

  const install = async () => {
    const inst = ctx.install;
    if (inst?.canPrompt && typeof inst.prompt === 'function') {
      try { await inst.prompt(); } catch (err) { console.error('[settings] install prompt', err); }
      refresh();
    } else {
      openTextSheet(t('set.app.install'), t('set.installManual'));
    }
  };

  // ---- update banner (UX §3.11, §5.10) ----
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
    const show = state.updateReady && !rideActive();
    if (show && !removeBanner) {
      removeBanner = ctx.ui.banner(banner, { kind: 'info', icon: 'refresh', text: t('set.updateReady'),
        actions: [{ label: t('set.reload'), onClick: applyUpdate }] });
    } else if (!show && removeBanner) {
      removeBanner();
      removeBanner = null;
    }
    banner.hidden = !show;
  };

  // ---- backup reminder (UX §7.20, D16): a banner at the top of Your data while a backup is due ----
  const reminder = { slot: h('div'), laterAt: null, loaded: false, key: '', remove: null };
  const syncReminder = () => {
    if (!reminder.loaded || !Array.isArray(state.rides)) return;   // unchanged while the rides (re)load
    const copy = backupCopy(backupReminder({ rides: state.rides, lastBackupAt: S().data.lastBackupAt,
      laterAt: reminder.laterAt, now: Date.now(), rideActive: rideActive() }));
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
    // Focus never drops to the page: into the new banner, or on to "Back up all rides" once it went (backed up, Later).
    const next = hadFocus ? reminder.slot.querySelector('button') ?? groups.data?.querySelector('.list-row') : null;
    next?.focus({ preventScroll: true });
  };
  const putOffReminder = () => {
    const at = Date.now();
    reminder.laterAt = at;
    Promise.resolve().then(() => ctx.db.kv.set(CARD_KV.backupLaterAt, at))
      .catch((err) => console.warn('[settings] "Later" not saved', err));
    syncReminder();
  };
  updaters.push(syncReminder);

  // ---- row state helpers ----
  const rowStatusText = () => {
    const bike = ctx.bike;
    const sim = bike?.isSim === true;
    const st = sim ? 'idle' : bike?.state;
    const name = (!sim && bike?.info?.name) || S().bike.lastName;
    if (st === 'connected') return t('set.bike.device.connected');
    if (st === 'requesting' || st === 'connecting') return t('pill.connecting');
    if (st === 'reconnecting') return t('pill.reconnecting');
    return name ? t('set.bike.device.notConnected') : t('set.bike.device.none');
  };
  const manualKnob = () => !ctx.bike?.capabilities?.resistanceControl;
  const standalone = () => {
    if (ctx.install?.installed) return true;
    try { return globalThis.matchMedia?.('(display-mode: standalone)').matches === true; } catch { return false; }
  };

  // ---- the page ----
  const rows = {};
  const units = () => S().units;
  const body = h('div', { class: 'page__body' }, banner,
    group('you', 'set.group.you', [
      navRow({ onClick: openNameSheet, render: () => ({ title: t('set.you.name'), sub: t('set.you.name.help'),
        value: S().profile.name || t('common.notSet') }) }),
      segRow({ title: t('set.you.units'),
        options: [{ value: 'metric', label: t('set.you.units.metric') },
          { value: 'imperial', label: t('set.you.units.imperial') }],
        render: () => ({ value: units() }),
        onPick: (u) => save({ units: u, ride: { autoLapKm: convertAutoLapKm(S().ride.autoLapKm, u) } }) }),
      navRow({ onClick: openWeightSheet, render: () => ({ title: t('set.you.weight'), sub: t('set.you.weight.help'),
        value: weightText(S().profile.weightKg, units()) }) }),
      navRow({ onClick: openAgeSheet, render: () => {
        const age = ageFromBirthYear(S().profile.birthYear, nowYear());
        return { title: t('set.you.age'), sub: t('set.you.age.help'), value: age === null ? t('common.notSet') : String(age) };
      } }),
      segRow({ title: t('set.you.sex'),
        options: [{ value: 'female', label: t('set.you.sex.female') }, { value: 'male', label: t('set.you.sex.male') },
          { value: 'none', label: t('set.you.sex.none') }],
        render: () => ({ value: S().profile.sex ?? 'none', sub: t('set.you.sex.help') }),
        onPick: (v) => save({ profile: { sex: v === 'none' ? null : v } }) }),
      navRow({ onClick: openMaxHrSheet, render: () => ({ title: t('set.you.maxHr'), sub: t('set.you.maxHr.help'),
        value: maxHrValueText(S().profile, nowYear()) }) }),
      navRow({ onClick: openRestHrSheet, render: () => {
        const r = S().profile.restHr;
        return { title: t('set.you.restHr'), sub: t('set.you.restHr.help'),
          value: r === null ? t('common.notSet') : `${fmtInt(r)} ${t('unit.bpm')}` };
      } }),
      segRow({ title: t('set.you.hrZones'),
        options: [{ value: 'max', label: t('set.you.hrZones.max') }, { value: 'hrr', label: t('set.you.hrZones.hrr') }],
        render: () => ({ value: effectiveHrZoneMethod(S().profile), sub: t('set.you.hrZones.help'),
          disabled: S().profile.restHr === null ? ['hrr'] : [] }),
        onPick: (v) => save({ profile: { hrZoneMethod: v } }) }),
      navRow({ onClick: openFtpSheet, render: () => ({ title: t('set.you.ftp'), sub: t('set.you.ftp.help'),
        value: ftpValueText(S().profile) }) }),
    ]),
    group('goals', 'set.group.goals', [
      navRow({ onClick: openWeeklySheet, render: () => ({ title: t('set.goals.weekly'), sub: t('set.goals.weekly.help'),
        value: `${fmtInt(S().goals.weeklyMinutes)} ${t('unit.min')}` }) }),
      navRow({ onClick: () => openRemindersSheet(ctx, { openSheet, save, download: downloadText }),
        render: () => ({ title: t('set.goals.reminders'), sub: t('set.goals.reminders.help'),
          value: remindersValueText(S().goals.reminders) }) }),
      // 1.3 your own workouts (UX §5.7, §7.25, ARCHITECTURE §10 D21)
      navRow({ onClick: () => { closeWorkouts = openMyWorkouts(ctx, { save }); },
        render: () => ({ title: t('set.goals.workouts'), sub: t('set.goals.workouts.help'),
          value: workoutsValueText(S().training?.custom) }) }),
      // 1.3 training plans (UX §5.7, §7.26, ARCHITECTURE §10 D22): the plans, or the plan you follow
      navRow({ onClick: () => openPlanSheet(ctx, { openSheet }), render: () => ({ title: t('set.goals.plan'),
        sub: t('set.goals.plan.help'), value: planRowValue(S().training.plan) }) }),
    ]),
    group('riding', 'set.group.riding', [
      switchRow({ render: () => ({ title: t('set.riding.autoStart'), sub: t('set.riding.autoStart.help'),
        checked: S().ride.autoStart }), onToggle: (on) => save({ ride: { autoStart: on } }) }),
      switchRow({ render: () => ({ title: t('set.riding.autoPause'), sub: t('set.riding.autoPause.help'),
        checked: S().ride.autoPause }), onToggle: (on) => save({ ride: { autoPause: on } }) }),
      navRow({ onClick: openAutoLapSheet, render: () => ({ title: t('set.riding.autoLap'),
        value: t(`set.riding.autoLap.${autoLapOption(S().ride)}`, { units: units() }) }) }),
      navRow({ onClick: openLayoutSheet, render: () => ({ title: t('set.riding.layout'), sub: t('set.riding.layout.help'),
        value: t(S().display.layout ? 'set.riding.layout.custom' : 'set.riding.layout.auto') }) }),
      segRow({ title: t('set.riding.numberSize'),
        options: ['s', 'm', 'l'].map((v) => ({ value: v, label: t(`set.riding.numberSize.${v}`) })),
        render: () => ({ value: S().display.numberSize, sub: t('set.riding.numberSize.help') }),
        onPick: (v) => save({ display: { numberSize: v } }) }),
      switchRow({ render: () => ({ title: t('menu.fullscreen'), checked: S().display.fullscreen }),
        onToggle: (on) => save({ display: { fullscreen: on } }) }),
      switchRow({ render: () => {
        const on = S().display.keepAwake;
        return { title: t('set.riding.keepAwake'), checked: on, warn: !on,
          sub: on ? t('set.riding.keepAwake.help') : t('set.riding.keepAwake.helpOff') };
      }, onToggle: (on) => save({ display: { keepAwake: on } }) }),
      switchRow({ render: () => ({ title: t('set.riding.autoLock'), sub: t('set.riding.autoLock.help'),
        checked: S().ride.autoLock }), onToggle: (on) => save({ ride: { autoLock: on } }) }),
    ]),
    group('alerts', 'set.group.alerts', [
      navRow({ onClick: () => openAlertSheet('time'),
        render: () => ({ title: t('set.alerts.time'), value: alertValue('time') }) }),
      navRow({ onClick: () => openAlertSheet('distance'),
        render: () => ({ title: t('set.alerts.distance'), value: alertValue('distance') }) }),
      navRow({ onClick: openAlertWaysSheet, render: () => ({ title: t('set.alerts.with'), sub: alertWays() }) }),
      switchRow({ render: notifyRow, onToggle: toggleNotify }),
      navRow({ ic: 'volume', chevron: false, onClick: tryAlertNow, render: () => ({ title: t('set.alerts.try') }) }),
    ]),
    group('sound', 'set.group.sound', [
      switchRow({ render: () => ({ title: t('set.sound.sounds'), checked: S().feedback.sounds }),
        onToggle: (on) => save({ feedback: { sounds: on } }) }),
      switchRow({ render: () => ({ title: t('set.sound.haptics'), sub: t('set.sound.haptics.help'),
        checked: S().feedback.haptics }), onToggle: (on) => save({ feedback: { haptics: on } }) }),
      switchRow({ render: () => ({ title: t('set.sound.voice'), sub: t('set.sound.voice.help'),
        checked: S().feedback.voice }), onToggle: (on) => save({ feedback: { voice: on } }) }),
      segRow({ title: t('set.sound.voiceEvery'),
        options: ['km', '5min', 'lap'].map((v) => ({ value: v, label: t(`set.sound.voiceEvery.${v}`) })),
        render: () => ({ hidden: !S().feedback.voice, value: S().feedback.voiceEvery,
          labels: { km: t('set.sound.voiceEvery.km', { units: units() }) } }),
        onPick: (v) => save({ feedback: { voiceEvery: v } }) }),
      navRow({ ic: 'volume', chevron: false, onClick: playTest, render: () => ({ title: t('set.sound.test') }) }),
    ]),
    group('bike', 'set.group.bike', [
      navRow({ ic: 'bike', onClick: openBikeSheet, render: () => {
        const sim = ctx.bike?.isSim === true;
        const name = (!sim && ctx.bike?.info?.name) || S().bike.lastName;
        return { title: name || t('bike.yourBike'), sub: rowStatusText() };
      } }),
      navRow({ onClick: openLevelsSheet, render: () => ({ title: t('set.bike.levels'), sub: t('set.bike.levels.help'),
        value: fmtInt(S().bike.levels) }) }),
      segRow({ title: t('set.bike.power'),
        options: ['auto', 'estimate', 'bike'].map((v) => ({ value: v, label: t(`set.bike.power.${v}`) })),
        render: () => ({ value: S().bike.powerSource, sub: t('set.bike.power.help'),
          warn: S().bike.powerSource === 'bike' && manualKnob() ? t('set.power.bikeWarn') : '' }),
        onPick: (v) => save({ bike: { powerSource: v } }) }),
      navRow({ onClick: openCalibrationSheet, render: () => ({ title: t('set.bike.calibration'),
        sub: t('set.bike.calibration.help', { w: calibrationExampleW(S().bike.powerCalibration, S().bike.levels) }),
        value: `${fmtInt(S().bike.powerCalibration)} %` }) }),
      segRow({ title: t('set.bike.speed'),
        options: [{ value: 'bike', label: t('set.bike.speed.bike') }, { value: 'power', label: t('set.bike.speed.power') }],
        render: () => ({ value: S().bike.speedSource, sub: t('set.bike.speed.help') }),
        onPick: (v) => save({ bike: { speedSource: v } }) }),
      segRow({ title: t('set.bike.kcal'),
        options: ['power', 'hr', 'bike'].map((v) => ({ value: v, label: t(`set.bike.kcal.${v}`) })),
        render: () => ({ value: S().bike.calorieSource, sub: t('set.bike.kcal.help') }),
        onPick: (v) => save({ bike: { calorieSource: v } }) }),
      switchRow({ render: () => ({ title: t('set.bike.demo'), sub: t('set.bike.demo.help'),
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
      navRow({ ic: 'diagnostics', onClick: () => ctx.router.go('#/diagnostics'),
        render: () => ({ title: t('set.bike.diagnostics'), sub: t('set.bike.diagnostics.help') }) }),
    ]),
    group('strap', 'set.group.strap', [
      navRow({ ic: 'heart', onClick: () => withSheets((m) => m.openHrStrapSheet(ctx)), render: () => {
        const hrm = ctx.hrm;
        const name = (hrm?.state === 'connected' && hrm?.info?.name) || S().hrm.lastName || hrm?.info?.name;
        if (!name) return { title: t('set.strap.device.add') };
        const on = hrm?.state === 'connected';
        return { title: name, sub: t(on ? 'set.strap.device.connected' : 'set.strap.device.notConnected') };
      } }),
    ]),
    group('data', 'set.group.data', [
      navRow({ ic: 'download', chevron: false, onClick: backup, render: () => {
        const at = S().data.lastBackupAt;
        return { title: t('set.data.backup'),
          sub: at ? t('set.data.backup.last', { date: fmtDayLabel(at) }) : t('set.data.backup.never') };
      } }),
      navRow({ ic: 'upload', chevron: false, onClick: () => filePicker.click(),
        render: () => ({ title: t('set.data.restore') }) }),
      staticRow({ render: () => {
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
      (rows.recalc = navRow({ ic: 'refresh', chevron: false, onClick: confirmRecalc,
        render: () => ({ title: t('set.data.recalc'), sub: t('set.data.recalc.help') }) })),
      navRow({ ic: 'trash', danger: true, chevron: false, onClick: deleteDemoRides, render: () => ({
        title: t('set.data.demoDelete'), hidden: demoRideIds(state.rides).length === 0 }) }),
      navRow({ ic: 'trash', danger: true, chevron: false, onClick: deleteAll,
        render: () => ({ title: t('set.data.deleteAll'), sub: t('set.data.deleteAll.help') }) }),
    ]),
    group('app', 'set.group.app', [
      // 1.2 light theme (UX §5.7, §7.23, ARCHITECTURE §10 D18): a list sheet, as "Match phone" would wrap in a
      // segment on a 360–412 px phone; app.js paints the pick at once
      navRow({ onClick: openThemeSheet, render: () => ({ title: t('set.app.theme'), sub: t('set.app.theme.help'),
        value: t(`set.app.theme.${S().display.theme}`) }) }),
      // 1.5 zone colours (UX §5.7, §7.35): a list sheet like Theme; the row names the choice under its title (as
      // a value beside it, "Colour-blind friendly" would squeeze the title into a narrow column), then Z1–Z7 in the
      // palette in use
      withZoneStrip(navRow({ onClick: openZoneColorsSheet, render: () => ({ title: t('set.app.zoneColors'),
        sub: t(`set.app.zoneColors.${S().display.zoneColors}`) }) })),
      eitherRow(
        navRow({ ic: 'install', chevron: false, onClick: install, render: () => ({ title: t('set.app.install'),
          sub: t('set.app.install.help') }) }),
        staticRow({ ic: 'install', render: () => ({ title: t('set.app.install'), value: t('set.app.install.installed'),
          valueIcon: true }) }),
        standalone),
      staticRow({ render: () => ({ title: t('set.app.version'),
        value: t(state.updateReady ? 'set.app.version.updateReady' : 'set.app.version.upToDate',
          { v: ctx.version ?? DASH }) }) }),
      navRow({ ic: 'help', onClick: () => withSheets((m) => m.openBikeNotListedSheet(ctx)),
        render: () => ({ title: t('set.app.help') }) }),
      navRow({ ic: 'shield', onClick: openAboutSheet,
        render: () => ({ title: t('set.app.about'), sub: t('set.app.about.help') }) }),
    ]),
    filePicker);
  groups.data.querySelector('.list').before(reminder.slot);   // the backup reminder sits above the Your data rows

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

  const page = h('div', { class: 'page' },
    h('header', { class: 'page__head' }, h('h1', { class: 'page__title' }, t('set.title'))), body);
  root.replaceChildren(page);

  // ---- live updates ----
  const on = (emitter, type, fn) => {
    if (typeof emitter?.on === 'function') offs.push(emitter.on(type, fn));
  };
  for (const type of ['settings', 'installed', 'install-available', 'lock']) on(ctx.events, type, refresh);
  for (const type of ['ride-saved', 'ride-deleted', 'ride-updated', 'ride-resumed']) on(ctx.events, type, reloadRides);
  on(ctx.events, 'sw-update', (payload) => {
    state.updateReady = true;
    state.updatePayload = payload ?? null;
    refresh();
  });
  for (const type of ['state', 'info', 'source']) on(ctx.bike, type, refresh);
  for (const type of ['state', 'info']) on(ctx.hrm, type, refresh);
  on(ctx.recorder, 'state', refresh);

  state.updateReady = ctx.update?.available === true;
  refresh();
  loadStorage();
  reloadRides();
  readCardMemory(ctx.db).then((mem) => {
    if (state.disposed) return;
    reminder.laterAt = mem.backupLaterAt;
    reminder.loaded = true;
    syncReminder();
  });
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

  // Deep links: #/settings?section=you scrolls to a group; ?open=ftp|weight|age|weekly opens that value sheet
  // (1.3: ?open=workouts opens My workouts).
  const query = params?.query ?? {};
  const section = query.section ?? params?.id;
  if (section && groups[section]) requestAnimationFrame(() => groups[section]?.scrollIntoView({ block: 'start' }));
  const opener = { ftp: openFtpSheet, weight: openWeightSheet, age: openAgeSheet, weekly: openWeeklySheet,
    workouts: () => { closeWorkouts = openMyWorkouts(ctx, { save }); } }[query.open];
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
      closeWorkouts?.();
      closeWorkouts = null;
      removeBanner?.();
      page.remove();
    },
  };
}

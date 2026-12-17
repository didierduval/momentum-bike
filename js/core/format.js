// Formatting helpers: numbers, durations, dates, units and spoken values (pure, no DOM).
// Every display formatter returns '--' for null / undefined / NaN / Infinity so the UI never shows "NaN";
// the speech helpers return '' instead so callers can drop the part. Internal units are canonical (km/h, m,
// kg — docs/ARCHITECTURE.md §2); conversion happens here only. Decimal separator is always '.', dates use
// Intl with the device locale (§10 D10); precision per §10 D6. 2.2 (UX §7.41): in French and German the decimal
// symbol is ',' and dates follow the UI language; the words below come through setTranslator() (strings.js). Ride names and speech words are the English
// copy of UX_SPEC §9.5 / §9.7 (CONTRACT_CHANGES §7 puts them here because ride names are stored data).

import { LOCALE_TAG, bootLang } from '../i18n/locale.js';

export const DASH = '--';
/** The UI language of this launch (2.2, js/i18n/locale.js): 'en' | 'fr' | 'de'. */
export const LANG = bootLang();
/** Date words follow the UI language: day-first 'en-GB' in English, else 'fr-FR' / 'de-DE' (UX §6, §7.41). */
export const DATE_LOCALE = LOCALE_TAG[LANG];
/** Locale of the device-formatted dates and clocks: the device's in English (as in 1.x), the UI language's else. */
export const UI_LOCALE = LANG === 'en' ? undefined : DATE_LOCALE;
const DECIMAL = LANG === 'en' ? '.' : ',';
const PCT = LANG === 'en' ? '%' : ' %';
/** A number written with the UI language's decimal symbol: "25.4" → "25,4" in French and German. */
export const decimal = (s) => (DECIMAL === '.' ? String(s) : String(s).replace('.', DECIMAL));
let tr = null;
/** strings.js hands its t() over in French and German, for the day words, ride names and spoken values here. */
export function setTranslator(fn) {
  tr = typeof fn === 'function' ? fn : null;
}
export const KM_PER_MI = 1.609344;
export const LB_PER_KG = 2.2046226218;
/** True minus sign (U+2212) for signed values. */
export const MINUS = '−';
/** En dash (U+2013) for ranges ("150–179"). */
export const EN_DASH = '–';

/** Decimals per displayed quantity (§10 D6, research BRIEF §4.13); keys are the UX `data-metric` names. */
export const PRECISION = Object.freeze({
  power: 0, np: 0, kj: 0, kcal: 0, tss: 0, cadence: 0, heartRate: 0, level: 0,
  speed: 1, avgLevel: 1, decoupling: 1, wkgLive: 1,
  distance: 2, wkg: 2, if: 2, vi: 2, ef: 2,
});

/** @param {unknown} v @returns {v is number} */
export const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/** Rounded integer, e.g. 187.6 → "188". */
export function fmtInt(n) {
  return isNum(n) ? String(Math.round(n)) : DASH;
}

/** Fixed decimals, e.g. fmtDec(32.456, 1) → "32.5". */
export function fmtDec(n, digits = 1) {
  return isNum(n) ? decimal(n.toFixed(digits)) : DASH;
}

/** Percentage from a ratio: 0.734 → "73%". */
export function fmtPct(ratio, digits = 0) {
  return isNum(ratio) ? `${decimal((ratio * 100).toFixed(digits))}${PCT}` : DASH;
}

/**
 * Signed number with a true minus sign: 9 → "+9", −7 → "−7" (U+2212). A value that rounds to zero
 * gets no sign: 0 → "0", −0.4 → "0".
 * @param {number|null} n
 * @param {number} [digits] decimals (0–6)
 */
export function fmtSigned(n, digits = 0) {
  if (!isNum(n)) return DASH;
  const abs = Math.abs(n).toFixed(safeDigits(digits));
  if (Number(abs) === 0) return decimal(abs);
  return (n < 0 ? MINUS : '+') + decimal(abs);
}

/**
 * Number range with an en dash and no spaces: (150, 179) → "150–179".
 * @param {number|null} a
 * @param {number|null} b
 * @param {number} [digits] decimals (0–6)
 */
export function fmtRange(a, b, digits = 0) {
  if (!isNum(a) || !isNum(b)) return DASH;
  const d = safeDigits(digits);
  return `${decimal(a.toFixed(d))}${EN_DASH}${decimal(b.toFixed(d))}`;
}

/**
 * Watts per kg: 2 decimals (summaries, records), 1 decimal live (§10 D6). 2.333 → "2.33" / "2.3".
 * @param {number|null} wkg
 * @param {{ live?: boolean }} [opts]
 */
export function fmtWkg(wkg, opts) {
  return fmtDec(wkg, opts?.live ? PRECISION.wkgLive : PRECISION.wkg);
}

/**
 * Clock-style duration: 5 → "0:05", 75 → "1:15", 3725 → "1:02:05".
 * @param {number|null} sec
 * @param {{ forceHours?: boolean }} [opts] forceHours: 75 → "0:01:15"
 */
export function fmtDuration(sec, { forceHours = false } = {}) {
  if (!isNum(sec) || sec < 0) return DASH;
  const s = Math.floor(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, '0');
  if (h > 0 || forceHours) return `${h}:${String(m).padStart(2, '0')}:${r}`;
  return `${m}:${r}`;
}

/** Compact duration for lists: 45 → "45s", 1500 → "25m", 3720 → "1h 02m". */
export function fmtHm(sec) {
  if (!isNum(sec) || sec < 0) return DASH;
  const s = Math.round(sec);
  if (s < 60) return `${s}s`;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`;
}

/**
 * Whole minutes, rounded down like the clock: 1920 → "32 min", 5880 → "1 h 38 min", 7200 → "2 h".
 * @param {number|null} sec
 */
export function fmtMinutes(sec) {
  if (!isNum(sec) || sec < 0) return DASH;
  const { h, m } = hoursMinutes(sec);
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

/**
 * Time left, rounded up so it shows 0:00 exactly when time is up: 290.2 → "4:51"; ≤ 0 → "0:00".
 * @param {number|null} sec
 */
export function fmtCountdown(sec) {
  if (!isNum(sec)) return DASH;
  return fmtDuration(Math.max(0, Math.ceil(sec)));
}

const dateFormats = new Map();
let formatsZone = '';
const WINTER = new Date(2026, 0, 1);
const SUMMER = new Date(2026, 6, 1);

/**
 * 4.17.1: the Intl.DateTimeFormat of a locale and its options, made once (making one takes longer than a hundred dates;
 * a log of 700 lines froze the Weight page). A formatter keeps the time zone it was made in, so a phone that travels
 * gets new ones: the zone is told by its offsets in winter and summer.
 * @param {string|undefined} locale undefined = the device's
 * @param {Intl.DateTimeFormatOptions} [opts]
 * @returns {Intl.DateTimeFormat}
 */
export function dateFormat(locale, opts = {}) {
  const zone = `${WINTER.getTimezoneOffset()} ${SUMMER.getTimezoneOffset()}`;
  if (zone !== formatsZone) {
    dateFormats.clear();
    formatsZone = zone;
  }
  const key = `${locale ?? ''} ${JSON.stringify(opts)}`;
  let fmt = dateFormats.get(key);
  if (!fmt) dateFormats.set(key, fmt = new Intl.DateTimeFormat(locale, opts));
  return fmt;
}

/** Locale short time, e.g. "18:05". */
export function fmtClock(epochMs) {
  const d = toDate(epochMs);
  return d ? dateFormat(UI_LOCALE, { timeStyle: 'short' }).format(d) : DASH;
}

/** Locale date, style 'short' | 'medium' | 'long' | 'full'. */
export function fmtDate(epochMs, style = 'medium') {
  const d = toDate(epochMs);
  return d ? dateFormat(UI_LOCALE, { dateStyle: style }).format(d) : DASH;
}

/** "Today" / "Yesterday" / weekday + day + month (e.g. "Mon 24 Nov"), relative to `now`. */
export function fmtDayLabel(epochMs, now = Date.now()) {
  if (!toDate(epochMs)) return DASH;
  const day = (t) => {
    const d = new Date(t);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  };
  const diffDays = Math.round((day(now) - day(epochMs)) / 86_400_000);
  if (diffDays === 0) return tr ? tr('day.today') : 'Today';
  if (diffDays === 1) return tr ? tr('day.yesterday') : 'Yesterday';
  const opts = { weekday: 'short', day: 'numeric', month: 'short' };
  if (new Date(epochMs).getFullYear() !== new Date(now).getFullYear()) opts.year = 'numeric';
  return dateFormat(UI_LOCALE, opts).format(new Date(epochMs));
}

// ---- calendar labels (device locale by default; pass `locale` to pin it) ------------------

/**
 * Week label, Monday to Sunday, never with a year: "23–29 Nov"; across months "30 Nov – 6 Dec" (en-GB).
 * Day order and month names follow the locale ("Nov 23–29" in en-US).
 * @param {number|null} mondayMs any time on the week's first day (local time)
 * @param {string} [locale] BCP 47 tag; default = device locale
 */
export function weekRangeLabel(mondayMs, locale) {
  const start = toDate(mondayMs);
  if (!start) return DASH;
  const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);   // DST-safe
  if (Number.isNaN(end.getTime())) return DASH;   // the Date range's last week has no Sunday: never a RangeError
  const fmt = dateFormat(locale, { day: 'numeric', month: 'short' });
  if (start.getMonth() !== end.getMonth()) return `${fmt.format(start)} ${EN_DASH} ${fmt.format(end)}`;
  const firstDay = fmt.formatToParts(start).find((p) => p.type === 'day')?.value ?? String(start.getDate());
  return fmt.formatToParts(end)
    .map((p) => (p.type === 'day' ? `${firstDay}${EN_DASH}${p.value}` : p.value))
    .join('');
}

/**
 * Month and year: "November 2026".
 * @param {number|null} ms
 * @param {string} [locale] BCP 47 tag; default = device locale
 */
export function monthLabel(ms, locale) {
  const d = toDate(ms);
  return d ? dateFormat(locale, { month: 'long', year: 'numeric' }).format(d) : DASH;
}

/**
 * Greeting slot by local hour (UX §5.1.1): 05–11 'morning', 12–16 'afternoon', 17–21 'evening', else
 * 'night' (shown as "Hello"; also for an invalid time).
 * @param {number} [nowMs]
 * @returns {'morning'|'afternoon'|'evening'|'night'}
 */
export function greetingKey(nowMs = Date.now()) {
  const d = toDate(nowMs);
  if (!d) return 'night';
  const h = d.getHours();
  if (h >= 5 && h < 12) return 'morning';
  if (h >= 12 && h < 17) return 'afternoon';
  if (h >= 17 && h < 22) return 'evening';
  return 'night';
}

const RIDE_ZONE_NAMES = ['Recovery', 'Endurance', 'Tempo', 'Threshold', 'VO2 max'];   // power zones 1–5
const RIDE_SLOT_NAMES = {
  morning: 'Morning ride', lunch: 'Lunch ride', afternoon: 'Afternoon ride',
  evening: 'Evening ride', night: 'Night ride',
};

/**
 * Auto name at save (UX §9.7): a zone goal → "Tempo ride"; otherwise by local start hour — 05–10 Morning,
 * 11–13 Lunch, 14–16 Afternoon, 17–21 Evening, else Night ride. Invalid start time → "Ride".
 * @param {number} startedAt epoch ms
 * @param {{ type?: string, zone?: number|null }|null} [goal] RideGoal
 */
export function rideName(startedAt, goal) {
  // 1.3 (UX §7.24): a workout ride is named after the workout
  const workoutName = goal?.type === 'workout' && typeof goal.workout?.name === 'string' ? goal.workout.name.trim() : '';
  if (workoutName) return workoutName;
  const zone = goal?.type === 'zone' && Number.isInteger(goal.zone) ? RIDE_ZONE_NAMES[goal.zone - 1] : null;
  // 2.11.0: a heart-rate zone ride ("Light heart-rate ride")
  if (zone && goal.by === 'hr' && tr) return tr('rideName.hr.zone', { zoneName: tr(`zone.hr.${goal.zone}.name`) });
  if (zone) return tr ? tr('rideName.zone', { zoneName: tr(`zone.power.${goal.zone}.name`) }) : `${zone} ride`;
  const d = toDate(startedAt);
  if (tr) return tr(d ? `rideName.${rideSlot(d.getHours())}` : 'rideName.ride');
  return d ? RIDE_SLOT_NAMES[rideSlot(d.getHours())] : 'Ride';
}

function rideSlot(h) {
  if (h >= 5 && h < 11) return 'morning';
  if (h >= 11 && h < 14) return 'lunch';
  if (h >= 14 && h < 17) return 'afternoon';
  if (h >= 17 && h < 22) return 'evening';
  return 'night';
}

// ---- spoken values (UX §9.5 voice formats) ---------------------------------------------

/**
 * Spoken duration, whole minutes rounded down: "20 minutes", "1 hour 5 minutes", "1 minute", "2 hours";
 * under a minute "45 seconds". Invalid → ''.
 * @param {number|null} sec
 */
export function sayDuration(sec) {
  if (!isNum(sec) || sec < 0) return '';
  if (sec < 60) return countWord(Math.floor(sec), 'second');
  const { h, m } = hoursMinutes(sec);
  if (h === 0) return countWord(m, 'minute');
  return m === 0 ? countWord(h, 'hour') : `${countWord(h, 'hour')} ${countWord(m, 'minute')}`;
}

/**
 * Spoken distance with 1 decimal ("10.0" is said "10"): "10.4 kilometres", "1 kilometre", "6.5 miles".
 * Invalid → ''.
 * @param {number|null} m metres
 * @param {'metric'|'imperial'} [units]
 */
export function sayDistance(m, units = 'metric') {
  if (!isNum(m) || m < 0) return '';
  const imperial = units === 'imperial';
  const value = Number((imperial ? mToMi(m) : m / 1000).toFixed(1));
  if (tr) return tr(imperial ? 'say.mile' : 'say.kilometre', { n: value });
  const word = imperial ? 'mile' : 'kilometre';
  return `${value} ${value === 1 ? word : `${word}s`}`;
}

// ---- unit conversions -------------------------------------------------------------------

export const kmhToMph = (kmh) => (isNum(kmh) ? kmh / KM_PER_MI : null);
export const mToMi = (m) => (isNum(m) ? m / 1000 / KM_PER_MI : null);
export const kgToLb = (kg) => (isNum(kg) ? kg * LB_PER_KG : null);
export const lbToKg = (lb) => (isNum(lb) ? lb / LB_PER_KG : null);

/**
 * Distance for display. Metric → km, imperial → mi; 2 decimals below 100, 1 decimal above — or exactly
 * `decimals` when given (0–3; small ride tiles use 1).
 * @param {number|null} m metres
 * @param {'metric'|'imperial'} units
 * @param {{ decimals?: number }} [opts]
 * @returns {{ value: string, unit: string }}
 */
export function distance(m, units = 'metric', opts = {}) {
  const unit = units === 'imperial' ? 'mi' : 'km';
  if (!isNum(m)) return { value: DASH, unit };
  const v = units === 'imperial' ? mToMi(m) : m / 1000;
  const decimals = opts?.decimals;
  if (Number.isInteger(decimals) && decimals >= 0 && decimals <= 3) return { value: decimal(v.toFixed(decimals)), unit };
  const two = v.toFixed(2);
  // Decide decimals on the *rounded* value so 99.999… shows "100.0", not "100.00".
  return { value: decimal(Math.abs(Number(two)) < 100 ? two : v.toFixed(1)), unit };
}

/** Speed for display with 1 decimal. @returns {{ value: string, unit: string }} */
export function speed(kmh, units = 'metric') {
  const unit = units === 'imperial' ? 'mph' : 'km/h';
  if (!isNum(kmh)) return { value: DASH, unit };
  return { value: decimal((units === 'imperial' ? kmhToMph(kmh) : kmh).toFixed(1)), unit };
}

/** Body weight for display with 1 decimal. @returns {{ value: string, unit: string }} */
export function weight(kg, units = 'metric') {
  const unit = units === 'imperial' ? 'lb' : 'kg';
  if (!isNum(kg)) return { value: DASH, unit };
  return { value: decimal((units === 'imperial' ? kgToLb(kg) : kg).toFixed(1)), unit };
}

/**
 * A training load for display (2.0, ARCHITECTURE §10 D40): kg in metric, lb in imperial, to one decimal with a whole
 * number shown whole ("8 kg", "2.5 kg", "17.6 lb"); a pair of dumbbells "2 × 8 kg". Every load in the copy goes
 * through here — never a literal "kg" or "lb" in a template, which the imperial swap would relabel unconverted.
 * '--' without a usable weight.
 * @param {number|null} kg stored in kg
 * @param {'metric'|'imperial'} [units]
 * @param {{ pair?: boolean }} [opts]
 * @returns {string}
 */
export function fmtLoad(kg, units = 'metric', { pair = false } = {}) {
  if (!isNum(kg) || kg < 0) return DASH;
  const imperial = units === 'imperial';
  const text = `${decimal(Number((imperial ? kgToLb(kg) : kg).toFixed(1)))} ${imperial ? 'lb' : 'kg'}`;
  return pair ? `2 × ${text}` : text;
}

// ---- internals ------------------------------------------------------------------------------

/** A valid Date for epoch ms, else null (so Intl never throws on a corrupt timestamp). */
function toDate(ms) {
  if (!isNum(ms)) return null;
  const d = new Date(ms);
  return Number.isNaN(d.getTime()) ? null : d;
}

function safeDigits(d) {
  return Number.isInteger(d) && d >= 0 && d <= 6 ? d : 0;
}

/** Whole hours and minutes of a duration, rounded down to the minute. */
function hoursMinutes(sec) {
  const min = Math.floor(sec / 60);
  return { h: Math.floor(min / 60), m: min % 60 };
}

function countWord(n, word) {
  if (tr) return tr(`say.${word}`, { n });
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

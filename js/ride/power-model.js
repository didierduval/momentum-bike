// Bike and body models (pure, no DOM): estimated power from cadence × knob level (CONTRACT_CHANGES §4.2,
// lead decision D7), the cadence "recipe" for a power band, cadence-derived and virtual speed (D2, research
// BRIEF §4.10) and energy (kcal from work with gross efficiency 0.22 per D6, Keytel 2005 from heart rate,
// BRIEF §4.4). Every function returns null — never NaN or undefined — when an input is missing.
// Re-exported by js/ride/metrics.js; import from there.

/** Power-model id stored on rides whose power was estimated (D7). */
export const POWER_MODEL_ID = 'qz-baseline-geo-v1';

/** TEB family console ratio: speed (km/h) = cadence (rpm) × 0.258 (D2). */
export const CADENCE_SPEED_RATIO = 0.258;

/** Gross efficiency used to turn mechanical work into food calories (D6). */
export const GROSS_EFFICIENCY = 0.22;

/** Standard gravity, m/s². */
export const GRAVITY = 9.80665;

const KJ_PER_KCAL = 4.184;
const DEFAULT_LEVELS = 16;
const EPS = 1e-9;

// QZ baseline B(c) = a·c² + b·c + c0 (W at the reference level), CONTRACT_CHANGES §4.2.
const QZ_A = 0.01243107769;
const QZ_B = 1.145964912;
const QZ_C0 = -23.50977444;

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const validLevels = (levels) => (isNum(levels) && levels >= 2 ? levels : DEFAULT_LEVELS);
const calFactor = (pct) => (isNum(pct) && pct > 0 ? pct / 100 : 1);

/**
 * QZ baseline power B(c) in W; negative below ~17 rpm (callers clamp with max(0, …)).
 * @param {number|null} cadenceRpm
 * @returns {number|null}
 */
export function baselinePower(cadenceRpm) {
  if (!isNum(cadenceRpm)) return null;
  return QZ_A * cadenceRpm * cadenceRpm + QZ_B * cadenceRpm + QZ_C0;
}

/**
 * Geometric knob-level factor k(L) = 0.6 · 3^((L − 1)/(N − 1)): 0.60 at level 1 … 1.80 at level N.
 * The level is clamped to 1…N; an invalid level count falls back to 16.
 * @param {number|null} level
 * @param {number} [levels=16]
 * @returns {number|null}
 */
export function levelFactor(level, levels = DEFAULT_LEVELS) {
  if (!isNum(level)) return null;
  const n = validLevels(levels);
  return 0.6 * 3 ** ((clamp(level, 1, n) - 1) / (n - 1));
}

/**
 * Estimated power P = max(0, B(c) · k(L) · calibrationPct / 100) in W (unrounded; round at display).
 * @param {number|null} cadenceRpm
 * @param {number|null} level knob level 1…levels
 * @param {{ levels?: number, calibrationPct?: number }} [opts]
 * @returns {number|null} null when cadence or level is missing
 */
export function estimatePower(cadenceRpm, level, { levels = DEFAULT_LEVELS, calibrationPct = 100 } = {}) {
  const base = baselinePower(cadenceRpm);
  const k = levelFactor(level, levels);
  if (base === null || k === null) return null;
  return Math.max(0, base * k * calFactor(calibrationPct));
}

/**
 * Cadence (rpm) at which the model gives `watts` at `level` — the inverse of B(c)·k·cal.
 * @param {number|null} watts
 * @param {number|null} level
 * @param {{ levels?: number, calibrationPct?: number }} [opts]
 * @returns {number|null} null when watts ≤ 0 or an input is missing
 */
export function cadenceForPower(watts, level, { levels = DEFAULT_LEVELS, calibrationPct = 100 } = {}) {
  const k = levelFactor(level, levels);
  if (!isNum(watts) || watts <= 0 || k === null) return null;
  const c = QZ_C0 - watts / (k * calFactor(calibrationPct));
  return (-QZ_B + Math.sqrt(QZ_B * QZ_B - 4 * QZ_A * c)) / (2 * QZ_A);
}

/** Cadence range for one level, rounded inward and clipped (UX §7.12). */
function recipeAt(band, level, opts) {
  const { minRpm, maxRpm } = opts;
  const lowRaw = band.lowW <= 0 ? null : cadenceForPower(band.lowW, level, opts);
  const highRaw = cadenceForPower(band.highW, level, opts);
  const lowRpm = lowRaw === null ? minRpm : Math.max(Math.ceil(lowRaw - EPS), minRpm);
  const highRpm = highRaw === null ? minRpm : Math.min(Math.floor(highRaw + EPS), maxRpm);
  return { level, lowRpm, highRpm, feasible: highRpm - lowRpm >= 2 };
}

/** Level whose estimated power at 80 rpm is closest to `targetW`; ties go to the lower level. */
function closestLevel(targetW, opts) {
  let best = 1;
  let bestDiff = Infinity;
  for (let level = 1; level <= validLevels(opts.levels); level += 1) {
    const diff = Math.abs(estimatePower(80, level, opts) - targetW);
    if (diff < bestDiff - EPS) {
      best = level;
      bestDiff = diff;
    }
  }
  return best;
}

/**
 * Bike recipe for a power band: the suggested knob level and the cadence range at that level and at the
 * current level. lowRpm = ⌈c(lowW)⌉ (minRpm when lowW ≤ 0, never below minRpm); highRpm = min(⌊c(highW)⌋, maxRpm);
 * feasible when highRpm − lowRpm ≥ 2 (a band at least 3 rpm wide).
 * @param {{ lowW: number, highW: number }} band e.g. targetBand(zone, ftp)
 * @param {{ levels?: number, calibrationPct?: number, currentLevel?: number|null, minRpm?: number, maxRpm?: number }} [opts]
 * @returns {{ suggestedLevel: number,
 *   suggested: { level: number, lowRpm: number, highRpm: number, feasible: boolean },
 *   current: { level: number, lowRpm: number, highRpm: number, feasible: boolean } | null } | null}
 */
export function powerRecipe(band, {
  levels = DEFAULT_LEVELS, calibrationPct = 100, currentLevel = null, minRpm = 50, maxRpm = 110,
} = {}) {
  if (!band || !isNum(band.lowW) || !isNum(band.highW)) return null;
  const opts = { levels: validLevels(levels), calibrationPct, minRpm, maxRpm };
  const suggestedLevel = closestLevel((band.lowW + band.highW) / 2, opts);
  return {
    suggestedLevel,
    suggested: recipeAt(band, suggestedLevel, opts),
    current: isNum(currentLevel) ? recipeAt(band, currentLevel, opts) : null,
  };
}

/**
 * Console-style speed from cadence (D2): cadence × 0.258 km/h.
 * @param {number|null} cadenceRpm
 * @returns {number|null} km/h
 */
export function cadenceSpeedKmh(cadenceRpm) {
  return isNum(cadenceRpm) ? Math.max(0, cadenceRpm) * CADENCE_SPEED_RATIO : null;
}

/**
 * Virtual (road-equivalent) speed: solves eff·P = (Crr·m·g + ½·ρ·CdA·v²)·v for v with Cardano's formula
 * (one real root). Parameters default to the contract values; invalid ones fall back to the defaults.
 * @param {number|null} watts
 * @param {{ massKg?: number, crr?: number, cda?: number, rho?: number, eff?: number }} [opts]
 *   massKg = rider + 9 kg bike (default 84)
 * @returns {number|null} km/h; 0 when watts ≤ 0
 */
export function virtualSpeedKmh(watts, { massKg = 84, crr = 0.005, cda = 0.40, rho = 1.225, eff = 0.97 } = {}) {
  if (!isNum(watts)) return null;
  if (watts <= 0) return 0;
  const pos = (v, d) => (isNum(v) && v > 0 ? v : d);
  const a = 0.5 * pos(rho, 1.225) * pos(cda, 0.40);
  const b = pos(massKg, 84) * GRAVITY * pos(crr, 0.005);
  const q = (pos(eff, 0.97) * watts) / a;
  const p = b / a;
  const delta = Math.sqrt((q / 2) ** 2 + (p / 3) ** 3);
  return (Math.cbrt(q / 2 + delta) + Math.cbrt(q / 2 - delta)) * 3.6;
}

/**
 * Food calories from mechanical work: kcal = kJ ÷ (4.184 × efficiency). 720 kJ → 782 kcal at 0.22.
 * @param {number|null} kj
 * @param {number} [efficiency=0.22]
 * @returns {number|null}
 */
export function kcalFromWork(kj, efficiency = GROSS_EFFICIENCY) {
  if (!isNum(kj)) return null;
  const ge = isNum(efficiency) && efficiency > 0 ? efficiency : GROSS_EFFICIENCY;
  return kj / (KJ_PER_KCAL * ge);
}

/**
 * Resting metabolic rate (Mifflin–St Jeor), kcal/day; unknown sex averages the two constants.
 * @param {{ weightKg: number, heightCm: number, age: number, sex?: 'male'|'female'|null }} p
 * @returns {number|null}
 */
export function restingKcalPerDay({ weightKg, heightCm, age, sex = null } = {}) {
  if (!isNum(weightKg) || !isNum(heightCm) || !isNum(age)) return null;
  const s = sex === 'male' ? 5 : sex === 'female' ? -161 : -78;
  return 10 * weightKg + 6.25 * heightCm - 5 * age + s;
}

/** Keytel 2005 energy expenditure in kJ/min (unknown sex averages the two equations, UX §7.15). */
function keytelKjPerMin(hr, weightKg, age, sex) {
  const male = -55.0969 + 0.6309 * hr + 0.1988 * weightKg + 0.2017 * age;
  const female = -20.4022 + 0.4472 * hr - 0.1263 * weightKg + 0.0740 * age;
  if (sex === 'male') return male;
  if (sex === 'female') return female;
  return (male + female) / 2;
}

/**
 * Calories from heart rate (Keytel 2005, includes resting energy). Below 90 bpm, where Keytel is not valid,
 * the resting rate (Mifflin–St Jeor) is used when heightCm is known.
 * @param {{ hr: number|null, seconds?: number, weightKg: number|null, age: number|null,
 *   sex?: 'male'|'female'|null, heightCm?: number|null }} p
 * @returns {number|null} kcal for `seconds`; null when HR (30–240 bpm), weight or age is missing
 */
export function kcalFromHr({ hr, seconds = 1, weightKg, age, sex = null, heightCm = null } = {}) {
  if (!isNum(hr) || hr < 30 || hr > 240 || !isNum(weightKg) || !isNum(age) || !isNum(seconds)) return null;
  if (hr < 90 && isNum(heightCm)) {
    return (restingKcalPerDay({ weightKg, heightCm, age, sex }) / 86400) * seconds;
  }
  return (Math.max(0, keytelKjPerMin(hr, weightKg, age, sex)) / KJ_PER_KCAL) * (seconds / 60);
}

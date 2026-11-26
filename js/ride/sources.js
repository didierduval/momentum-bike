// Ride data sources (pure): which power, speed, calorie and heart-rate source a ride uses, resolved from the
// settings and the bike's capabilities when the ride starts (CONTRACT_CHANGES §5.1, UX §7.15) with lead
// decisions D2 (speed 'bike' | 'cadence' | 'virtual') and D4 (level always 'manual' in v1). An explicit
// choice the bike cannot serve falls back to the next workable source instead of leaving the ride without.

import { ageFromBirthYear } from '../core/settings.js';

/** Fallback order per `bike.powerSource` value ('auto' has its own rule, see resolvePower). */
export const POWER_CHAINS = Object.freeze({
  estimate: Object.freeze(['estimate', 'bike']),
  bike: Object.freeze(['bike', 'estimate']),
});

/** Fallback order per `bike.calorieSource` value (UX §7.15). */
export const KCAL_CHAINS = Object.freeze({
  power: Object.freeze(['power', 'hr', 'bike']),
  hr: Object.freeze(['hr', 'power', 'bike']),
  bike: Object.freeze(['bike', 'power', 'hr']),
});

const isPos = (v) => typeof v === 'number' && Number.isFinite(v) && v > 0;
/** Objects pass, anything else (null, a string, a number) reads as {} — callers may hand over null capabilities. */
const asObj = (v) => (v && typeof v === 'object' ? v : {});

/**
 * Power source: 'estimate' (cadence × knob level model) needs cadence, 'bike' needs a power field.
 * auto → 'bike' when the bike has resistance control and sends power, else the estimate, else the bike's power.
 * @param {string} setting settings.bike.powerSource ('auto' | 'estimate' | 'bike')
 * @param {object} caps Capabilities
 * @returns {'estimate'|'bike'|null}
 */
export function resolvePower(setting, caps) {
  const c = asObj(caps);
  const can = { estimate: c.cadence === true, bike: c.power === true };
  const chain = POWER_CHAINS[setting];
  if (chain) return chain.find((s) => can[s]) ?? null;
  if (c.resistanceControl && can.bike) return 'bike';
  if (can.estimate) return 'estimate';
  return can.bike ? 'bike' : null;
}

/**
 * Speed source (D2): 'power' setting → virtual speed (when there is power); else the bike's speed field, else
 * cadence × 0.258 km/h (the TEB console ratio), else virtual speed when power exists, else none.
 * @param {string} setting settings.bike.speedSource ('bike' | 'power')
 * @param {object} caps Capabilities
 * @param {'estimate'|'bike'|null} power resolved power source
 * @returns {'bike'|'cadence'|'virtual'|null}
 */
export function resolveSpeed(setting, caps, power = null) {
  const c = asObj(caps);
  if (setting === 'power' && power !== null) return 'virtual';
  if (c.speed === true) return 'bike';
  if (c.cadence === true) return 'cadence';
  return power !== null ? 'virtual' : null;
}

/**
 * Calorie source: the chosen one when it works, else its fallback chain. 'power' needs a power source, 'hr'
 * (Keytel) a heart-rate source plus age and weight, 'bike' the bike's energy counter.
 * @param {string} setting settings.bike.calorieSource ('power' | 'hr' | 'bike')
 * @param {{ power: string|null, hr: string|null, energy: boolean, age: number|null, weightKg: number|null }} has
 * @returns {'power'|'hr'|'bike'|null}
 */
export function resolveKcal(setting, has) {
  const { power = null, hr = null, energy = false, age = null, weightKg = null } = asObj(has);
  const can = { power: power !== null, hr: hr !== null && isPos(age) && isPos(weightKg), bike: energy === true };
  const chain = KCAL_CHAINS[setting] ?? KCAL_CHAINS.power;
  return chain.find((s) => can[s]) ?? null;
}

/**
 * Sources for a ride (CONTRACT_CHANGES §5.1, D2, D4). The recorder freezes the result at ride start.
 * @param {object} settings Settings v2
 * @param {object} capabilities Capabilities (learned flags included)
 * @param {{ hrmConnected?: boolean, nowYear?: number }} [opts] nowYear: for the age (Keytel needs it)
 * @returns {{ power: 'estimate'|'bike'|null, speed: 'bike'|'cadence'|'virtual'|null,
 *   kcal: 'power'|'hr'|'bike'|null, hr: 'strap'|'grips'|null, level: 'manual' }}
 */
export function resolveSources(settings, capabilities, opts) {
  const { hrmConnected = false, nowYear } = asObj(opts);
  const caps = asObj(capabilities);
  const bike = asObj(asObj(settings).bike);
  const profile = asObj(asObj(settings).profile);
  const power = resolvePower(bike.powerSource, caps);
  const hr = hrmConnected === true ? 'strap' : caps.heartRate === true ? 'grips' : null;
  const age = ageFromBirthYear(profile.birthYear, nowYear ?? new Date().getFullYear());
  return {
    power,
    speed: resolveSpeed(bike.speedSource, caps, power),
    kcal: resolveKcal(bike.calorieSource, { power, hr, energy: caps.energy === true, age, weightKg: profile.weightKg }),
    hr,
    level: 'manual',   // D4: no resistance control in v1, even on a controllable bike
  };
}

// 2.14.1 the laps of one ride (UX §7.57). Settings › Bike rides › Auto lap is the rule of every ride. Before a ride
// (Ride home › the Laps line) and during it (the lap page) the rider may give this ride its own rule: off, every N km
// (or mi) or every N min, any value in half kilometres / miles or whole minutes. Before the ride it is
// settings.ride.lapNext — the next ride only: the app clears it once that ride starts, and the ride keeps it in its
// frozen config (and its snapshot). During the ride RideRecorder.setAutoLap() changes it. The laps still fall on
// marks counted from the ride start (2.13.6). Pure: no DOM.

import { KM_PER_MI, fmtDec, isNum } from './format.js';

/**
 * 2.13.6: what started a lap (stored on the lap it starts; lap 1 has none): a tap, the auto lap by distance or by
 * moving time, an alert that also starts a lap, or a workout step. (Here since 2.15.0; recorder.js re-exports it.)
 */
export const LAP_TRIGGERS = Object.freeze(['manual', 'distance', 'time', 'alert', 'step']);

/** The stepper's range: distance in the rider's unit (km or mi), time in minutes. */
export const LAP_RULE_LIMITS = Object.freeze({
  dist: Object.freeze({ min: 0.5, max: 100, step: 0.5 }),
  time: Object.freeze({ min: 1, max: 120, step: 1 }),
});

/**
 * A lap rule as stored: `{ km, min }` with at most one of them above 0 (both 0: no auto lap), or null (no rule of
 * its own). A distance wins over a time; values are capped (200 km, 180 min), minutes whole.
 * @param {unknown} raw
 * @returns {{ km: number, min: number } | null}
 */
export function cleanLapRule(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const km = isNum(raw.km) && raw.km > 0 ? Math.min(raw.km, 200) : 0;
  const min = isNum(raw.min) && raw.min > 0 ? Math.min(Math.max(1, Math.round(raw.min)), 180) : 0;
  return km > 0 ? { km, min: 0 } : { km: 0, min };
}

/** The rider's setting for every ride (settings.ride.autoLapKm / autoLapMin) as a rule. */
export function settingLapRule(settings) {
  const r = settings?.ride ?? {};
  return cleanLapRule({ km: r.autoLapKm, min: r.autoLapMin });
}

/** 2.14.2: a workout goal's own laps (a saved bike workout may keep a rule), else null. */
export function workoutLapRule(goal) {
  return goal?.type === 'workout' ? cleanLapRule(goal.workout?.lap) : null;
}

/**
 * The rule the next ride starts with: its own (settings.ride.lapNext: `own: true`, from 'ride'), else its workout's
 * (2.14.2, from 'workout'), else the rider's setting (from 'setting').
 * @param {object|null} settings
 * @param {object|null} [goal] the ride's goal (settings.goals.ride, or the recorder's)
 * @returns {{ km: number, min: number, own: boolean, from: 'ride'|'workout'|'setting' }}
 */
export function nextLapRule(settings, goal = null) {
  const own = cleanLapRule(settings?.ride?.lapNext);
  if (own) return { ...own, own: true, from: 'ride' };
  const wo = workoutLapRule(goal);
  if (wo) return { ...wo, own: false, from: 'workout' };
  return { ...settingLapRule(settings), own: false, from: 'setting' };
}

/**
 * What a ride's own rule falls back to ("Use the workout's laps" / "Use my setting"): its workout's rule, else the
 * setting.
 * @returns {{ rule: { km: number, min: number }, kind: 'workout'|'setting' }}
 */
export function baseLapRule(settings, goal = null) {
  const wo = workoutLapRule(goal);
  return wo ? { rule: wo, kind: 'workout' } : { rule: settingLapRule(settings), kind: 'setting' };
}

/** Two rules are the same (null = no auto lap). */
export function sameLapRule(a, b) {
  const x = cleanLapRule(a) ?? { km: 0, min: 0 };
  const y = cleanLapRule(b) ?? { km: 0, min: 0 };
  return Math.abs(x.km - y.km) < 1e-9 && x.min === y.min;
}

/** A rule's distance in the rider's unit, to the half (8.04672 km → 5 mi); below half a unit, to the tenth. */
export function lapDistIn(km, units = 'metric') {
  const v = units === 'imperial' ? km / KM_PER_MI : km;
  const half = Math.round(v * 2) / 2;
  return half > 0 ? half : Math.round(v * 10) / 10;
}

/** A distance typed in the rider's unit back to km (5 mi → 8.04672). */
export function lapDistKm(value, units = 'metric') {
  return units === 'imperial' ? value * KM_PER_MI : value;
}

/** A lap distance or time as its words write it: "5", "2.5" (a decimal comma in French and German). */
export function lapNum(v) {
  return Math.abs(v - Math.round(v)) < 1e-9 ? String(Math.round(v)) : fmtDec(v, 1);
}

/**
 * The first marks of a rule, in its own unit (km/mi or min), for "Laps start at 2.5, 5, 7.5 km …"; [] without auto
 * lap.
 * @param {{ km: number, min: number }} rule
 * @param {'metric'|'imperial'} [units]
 * @param {number} [count]
 * @returns {string[]}
 */
export function lapMarks(rule, units = 'metric', count = 3) {
  const r = cleanLapRule(rule);
  if (!r || (!r.km && !r.min)) return [];
  const step = r.km ? lapDistIn(r.km, units) : r.min;
  return Array.from({ length: count }, (_, i) => lapNum(step * (i + 1)));
}

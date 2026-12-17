// Weight control (UX §7.68, ARCHITECTURE §10 D54): the weight log's record (kv 'weights': weigh-ins with a date and a
// time, each a weight, a waist or both), BMI with the WHO categories and the healthy range for a height, the 7-day
// trend and its pace, the goal (by a date or at a pace: progress, the projected date, the safe-pace check), the
// energy estimate (Mifflin–St Jeor × everyday life, plus the workouts Momentum counted) and the waist-to-height ratio.
// Pure: no DOM, no storage, no clock of its own (callers pass `now`). Weights are kg, heights and waists cm
// (ARCHITECTURE §2); the rider's units are js/ui's business.

import { LIMITS, ageOn, knownHeight, parseIsoDate } from './settings.js';
import { isDemo } from './activity.js';
import { lbToKg } from './format.js';

/** The kv key of the weight log. */
export const WEIGHT_KV = 'weights';
/** The record's format; a newer one is kept and never rewritten (`readOnly`). */
export const WEIGHT_VERSION = 1;
/** At most this many entries (the newest kept): 13 years of daily weigh-ins; ids up to 40 characters. */
export const WEIGHT_LIMITS = Object.freeze({ entries: 5000, idLength: 40 });
/** Entry times end before 1 Jan 2200 (as the backup's records, js/data/db.js RIDE_TIME_MAX). */
export const ENTRY_TIME_MAX = Date.UTC(2200, 0, 1);
const DAY = 86_400_000;
const WEEK = 7 * DAY;
/** The trend line: the mean of the weigh-ins of the last 7 days at each weigh-in. */
export const TREND_DAYS = 7;
/** The pace and the projection read the weigh-ins of the last 4 weeks (at least 2 of them, 7 days apart). */
export const PACE_DAYS = 28;
export const PACE_MIN_SPAN_DAYS = 7;
/** A pace older than this (no weigh-in for 3 weeks) projects nothing. */
export const PACE_STALE_DAYS = 21;
/** A projection further away than this reads "not at this pace". */
export const PROJECT_MAX_DAYS = 3 * 365;
/** A safe pace: about 1 % of body weight a week (gentle warning above it). */
export const SAFE_WEEKLY = 0.01;
/** The paces offered for a goal, kg a week: round numbers in the rider's units (0.5, 1, 1.5 and 2 lb). */
export const PACES = Object.freeze({ metric: Object.freeze([0.25, 0.5, 0.75, 1]), imperial: Object.freeze([0.5, 1, 1.5, 2].map((lb) => lbToKg(lb))) });
/** About 7 700 kcal of energy per kg of body weight (the usual rule of thumb). */
export const KCAL_PER_KG = 7700;
/** Everyday life on top of the resting rate (profile.lifestyle): mostly sitting, some walking, on your feet. */
export const LIFESTYLE_FACTOR = Object.freeze({ sit: 1.2, mixed: 1.375, feet: 1.55 });
/** WHO adult BMI: the healthy band and the category limits (the value rounded to 0.1 first). */
export const BMI_HEALTHY = Object.freeze({ min: 18.5, max: 24.9 });
export const BMI_CATEGORIES = Object.freeze([
  Object.freeze({ key: 'under', below: 18.5 }),
  Object.freeze({ key: 'healthy', below: 25 }),
  Object.freeze({ key: 'over', below: 30 }),
  Object.freeze({ key: 'obese1', below: 35 }),
  Object.freeze({ key: 'obese2', below: 40 }),
  Object.freeze({ key: 'obese3', below: Infinity }),
]);
/** BMI's adult categories apply from 18; younger, BMI is read on age charts. */
export const ADULT_AGE = 18;
/** Waist-to-height ratio bands (NICE 2022): under 0.5 no raised risk, 0.5–0.59 raised, 0.6 and over high. */
export const WAIST_BANDS = Object.freeze({ raised: 0.5, high: 0.6 });
/** The graph's ranges, in the chips' order. */
export const WEIGHT_RANGES = Object.freeze([
  Object.freeze({ key: '30d', days: 30 }),
  Object.freeze({ key: '90d', days: 90 }),
  Object.freeze({ key: '1y', days: 365 }),
  Object.freeze({ key: 'all', days: null }),
]);

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const inRange = (v, { min, max }) => isNum(v) && v >= min && v <= max;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const round = (v, digits) => Math.round(v * 10 ** digits) / 10 ** digits;
const byTime = (a, b) => a.at - b.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

// ---- the record --------------------------------------------------------------------------------------------------

/**
 * One entry as stored, or null: a string id (≤ 40), a time in (0, ENTRY_TIME_MAX), and a weight (30–250 kg, kept to
 * the gram) and/or a waist (40–200 cm, to the millimetre) — at least one of them. Unknown fields are dropped.
 * @param {unknown} e
 * @returns {{ id: string, at: number, kg: number|null, waistCm: number|null }|null}
 */
export function cleanEntry(e) {
  if (!isObj(e) || typeof e.id !== 'string' || !e.id || e.id.length > WEIGHT_LIMITS.idLength) return null;
  if (!isNum(e.at) || e.at <= 0 || e.at >= ENTRY_TIME_MAX) return null;
  const kg = inRange(e.kg, LIMITS.weightKg) ? round(e.kg, 3) : null;
  const waistCm = inRange(e.waistCm, LIMITS.waistCm) ? round(e.waistCm, 1) : null;
  if (kg === null && waistCm === null) return null;
  return { id: e.id, at: Math.round(e.at), kg, waistCm };
}

/**
 * The weight log as this app reads it: `{ v: 1, updatedAt, entries }`, the entries cleaned (cleanEntry), each id once
 * (the first kept), oldest first, at most WEIGHT_LIMITS.entries (the newest). A record of a newer format keeps its `v`
 * and gets `readOnly: true`: the app shows it and never writes it. Never throws.
 * @param {unknown} raw kv 'weights'
 * @returns {{ v: number, updatedAt: number|null, entries: { id: string, at: number, kg: number|null,
 *   waistCm: number|null }[], readOnly?: true }}
 */
export function validateWeights(raw) {
  try {
    const src = isObj(raw) ? raw : {};
    const seen = new Set();
    const entries = [];
    for (const e of Array.isArray(src.entries) ? src.entries : []) {
      const x = cleanEntry(e);
      if (!x || seen.has(x.id)) continue;
      seen.add(x.id);
      entries.push(x);
    }
    entries.sort(byTime);
    const out = { v: WEIGHT_VERSION, updatedAt: isNum(src.updatedAt) && src.updatedAt > 0 ? src.updatedAt : null,
      entries: entries.slice(-WEIGHT_LIMITS.entries) };
    if (isNum(src.v) && src.v > WEIGHT_VERSION) return { ...out, v: src.v, readOnly: true };
    return out;
  } catch {
    return { v: WEIGHT_VERSION, updatedAt: null, entries: [] };
  }
}

/**
 * A new entry's id: 'w' + its time and four random characters (base 36), unique enough for one person's log and
 * stable across devices (cloud sync keys entries by it).
 * @param {number} at
 * @param {() => number} [rnd]
 */
export function entryId(at, rnd = Math.random) {
  const tail = Math.floor(clamp(rnd(), 0, 0.999999) * 36 ** 4).toString(36).padStart(4, '0');
  return `w${Math.round(isNum(at) ? Math.abs(at) : 0).toString(36)}${tail}`;
}

/**
 * The log with one entry added or replaced (same id), or removed (`entry` null with `removeId`) — the store's update
 * functions. Returns a new record; the input is not changed.
 * @param {object} rec validateWeights() output
 * @param {{ id: string, at: number, kg?: number|null, waistCm?: number|null }|null} entry
 * @param {string} [removeId]
 */
export function withEntry(rec, entry, removeId) {
  const list = (isObj(rec) && Array.isArray(rec.entries) ? rec.entries : []).filter((e) => e.id !== (entry?.id ?? removeId));
  const clean = entry ? cleanEntry(entry) : null;
  if (clean) list.push(clean);
  return validateWeights({ ...rec, entries: list });
}

/**
 * Restore (Settings › Restore, History): the log a backup leaves on the phone. 'replace' takes the file's; 'merge' keeps
 * the phone's entries and adds the file's other ids. A file without a log, or a newer log on either side, changes
 * nothing (null).
 * @param {unknown} phone kv 'weights'
 * @param {unknown} incoming the backup's `weights`
 * @param {'merge'|'replace'} [mode]
 * @returns {object|null} the log to store, or null
 */
export function restoredWeights(phone, incoming, mode = 'merge') {
  if (!isObj(incoming)) return null;
  const mine = validateWeights(phone);
  const file = validateWeights(incoming);
  if (mine.readOnly || file.readOnly) return null;
  if (mode === 'replace') return file;
  const have = new Set(mine.entries.map((e) => e.id));
  return validateWeights({ ...mine, entries: [...mine.entries, ...file.entries.filter((e) => !have.has(e.id))] });
}

/** The weigh-ins (entries with a weight), oldest first. @param {unknown} rec */
export function weighIns(rec) {
  return (isObj(rec) && Array.isArray(rec.entries) ? rec.entries : []).filter((e) => isNum(e?.kg) && isNum(e?.at));
}

/** The latest weigh-in, or null. @param {unknown} rec */
export function latestWeighIn(rec) {
  const list = weighIns(rec);
  return list.length ? list[list.length - 1] : null;
}

/**
 * The profile weight the log sets (D54: the latest weigh-in is the weight used for calories and W/kg): its kg when it
 * differs from `profileKg` by a gram or more, else null (nothing to save). An empty log sets nothing.
 * @param {unknown} rec
 * @param {unknown} profileKg settings.profile.weightKg
 * @returns {number|null}
 */
export function profileWeightFromLog(rec, profileKg) {
  const last = latestWeighIn(rec);
  if (!last) return null;
  return isNum(profileKg) && Math.abs(profileKg - last.kg) < 0.001 ? null : last.kg;
}

// ---- BMI ---------------------------------------------------------------------------------------------------------

/** BMI = kg / m², or null. @param {unknown} kg @param {unknown} heightCm @returns {number|null} */
export function bmiOf(kg, heightCm) {
  if (!isNum(kg) || !isNum(heightCm) || kg <= 0 || heightCm <= 0) return null;
  return kg / (heightCm / 100) ** 2;
}

/**
 * The WHO adult category of a BMI (rounded to 0.1 first, so the number shown and its word agree).
 * @param {unknown} bmi
 * @returns {'under'|'healthy'|'over'|'obese1'|'obese2'|'obese3'|null}
 */
export function bmiCategory(bmi) {
  if (!isNum(bmi) || bmi <= 0) return null;
  const v = round(bmi, 1);
  return BMI_CATEGORIES.find((c) => v < c.below).key;
}

/**
 * The healthy weight range for a height (BMI 18.5–24.9), in kg to 0.1, or null.
 * @param {unknown} heightCm
 * @returns {{ minKg: number, maxKg: number }|null}
 */
export function healthyRange(heightCm) {
  if (!isNum(heightCm) || heightCm <= 0) return null;
  const m2 = (heightCm / 100) ** 2;
  return { minKg: round(BMI_HEALTHY.min * m2, 1), maxKg: round(BMI_HEALTHY.max * m2, 1) };
}

/**
 * Whether BMI's adult categories apply: from 18, or when the age is unknown.
 * @param {object|null|undefined} profile settings.profile
 * @param {number} now
 */
export function adultBmi(profile, now) {
  const age = ageOn(profile, now);
  if (age === ADULT_AGE && !parseIsoDate(profile?.birthDate)) return false;   // from the year alone: may still be 17
  return age === null || age >= ADULT_AGE;
}

// ---- the trend and the pace --------------------------------------------------------------------------------------

/**
 * Each weigh-in with its trend value: the mean of the weigh-ins of the TREND_DAYS days up to it (that one included).
 * @param {unknown} rec
 * @param {number} [days]
 * @returns {{ id: string, at: number, kg: number, avg: number }[]} oldest first
 */
export function trendSeries(rec, days = TREND_DAYS) {
  const list = weighIns(rec);
  const span = days * DAY;
  const out = [];
  let lo = 0;
  let sum = 0;
  list.forEach((e, i) => {
    sum += e.kg;
    while (list[lo].at <= e.at - span) sum -= list[lo++].kg;
    out.push({ id: e.id, at: e.at, kg: e.kg, avg: sum / (i - lo + 1) });
  });
  return out;
}

/**
 * The pace of the weight: the least-squares line through the weigh-ins of the PACE_DAYS days up to the latest one —
 * kg a day and a week (negative: losing), and the line's weight at the latest weigh-in. Null with fewer than two
 * weigh-ins or under PACE_MIN_SPAN_DAYS between the first and the last of them.
 * @param {unknown} rec
 * @returns {{ perDay: number, perWeek: number, kg: number, at: number, n: number, days: number }|null}
 */
export function weightPace(rec) {
  const all = weighIns(rec);
  if (all.length < 2) return null;
  const end = all[all.length - 1].at;
  const list = all.filter((e) => e.at >= end - PACE_DAYS * DAY);
  const span = (end - list[0].at) / DAY;
  if (list.length < 2 || span < PACE_MIN_SPAN_DAYS) return null;
  const xs = list.map((e) => (e.at - end) / DAY);
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
  const my = list.reduce((a, e) => a + e.kg, 0) / list.length;
  let sxy = 0;
  let sxx = 0;
  xs.forEach((x, i) => {
    sxy += (x - mx) * (list[i].kg - my);
    sxx += (x - mx) ** 2;
  });
  if (sxx <= 0) return null;
  const perDay = sxy / sxx;
  return { perDay, perWeek: perDay * 7, kg: my + perDay * (0 - mx), at: end, n: list.length, days: Math.round(span) };
}

/**
 * When the pace reaches a weight: { at } (ms), { reached: true } when the trend is already there (4.16.1: or past it, in
 * the goal's direction `dir`), { passed: true } when that day is over already (the last weigh-ins are older than it), or
 * null — no pace, a pace older than PACE_STALE_DAYS, a pace heading away (or flat), or further than PROJECT_MAX_DAYS.
 * @param {ReturnType<typeof weightPace>} pace
 * @param {number} goalKg
 * @param {number} now
 * @param {'lose'|'gain'|null} [dir] goalStatus().dir
 * @returns {{ at: number }|{ reached: true }|{ passed: true }|null}
 */
export function projectedDate(pace, goalKg, now, dir = null) {
  if (!pace || !isNum(goalKg) || !isNum(now) || now - pace.at > PACE_STALE_DAYS * DAY) return null;
  const gap = goalKg - pace.kg;
  if (Math.abs(gap) < 0.05 || (dir === 'lose' && gap > 0) || (dir === 'gain' && gap < 0)) return { reached: true };
  if (pace.perDay === 0 || Math.sign(gap) !== Math.sign(pace.perDay)) return null;
  const days = gap / pace.perDay;
  if (days > PROJECT_MAX_DAYS) return null;
  const at = pace.at + days * DAY;
  return at < now ? { passed: true } : { at };
}

// ---- the goal ----------------------------------------------------------------------------------------------------

/**
 * The end of a 'YYYY-MM-DD' day in local time (ms), or null.
 * @param {unknown} iso
 */
export function dayEnd(iso) {
  const d = parseIsoDate(iso);
  return d ? new Date(d.y, d.m - 1, d.d, 23, 59, 59, 999).getTime() : null;
}

/** More than this from a goal's start weight, and this much more per week between the two, is no change of the body. */
const START_OFF_KG = 2;
const START_OFF_WEEKLY = 1.5;

/**
 * 4.16.1: the weight a goal that looks passed really started from. A goal set on an old weight or on a typo has a wrong
 * `fromKg`: when the weigh-in just before the goal was set, or the first one after it, lies on the other side of the
 * goal and too far off for the time between, that weigh-in is the start. 4.17.0: a goal set before any weight was given
 * starts at the first weigh-in.
 */
function realStart(goal, rec) {
  if (!isNum(goal.fromKg)) return isNum(goal.fromAt) ? weighIns(rec).find((e) => e.at >= goal.fromAt)?.kg ?? null : null;
  if (!isNum(goal.fromAt)) return goal.fromKg;
  const list = weighIns(rec);
  const before = list.filter((e) => e.at <= goal.fromAt).length;
  const real = [list[before - 1], list[before]].find((e) => e && (e.kg - goal.kg) * (goal.fromKg - goal.kg) < 0
    && Math.abs(e.kg - goal.fromKg) > START_OFF_KG + (START_OFF_WEEKLY * Math.abs(e.at - goal.fromAt)) / WEEK);
  return real ? real.kg : goal.fromKg;
}

/**
 * Where the goal stands (D54) from the latest weigh-in: the direction ('lose' | 'gain', 'reached' within 0.1 kg, or
 * 4.16.1 past it, seen from where it really started (realStart): a goal to lose never turns into one to gain), what
 * is left, the weekly pace it asks (a pace goal: its own; a date goal: what is left over the weeks left, null once the
 * date has passed: `late`), its target time (a pace goal: when that pace gets there), whether that pace is faster than
 * about 1 % of the weight a week (`tooFast`, with that safe pace in kg), the progress from the goal's start (0–1) and
 * the energy gap that pace means, kcal a day (KCAL_PER_KG).
 * @param {unknown} goal settings.goals.weight (validateWeightGoal's shape)
 * @param {unknown} rec the weight log
 * @param {number} now
 * @returns {null|{ kg: number, dir: 'lose'|'gain'|'reached', currentKg: number, leftKg: number, perWeek: number|null,
 *   byAt: number|null, late: boolean, tooFast: boolean, safeKg: number, progress: number, fromKg: number,
 *   kcalPerDay: number|null }}
 */
export function goalStatus(goal, rec, now) {
  const last = latestWeighIn(rec);
  if (!isObj(goal) || !isNum(goal.kg) || !last) return null;
  const cur = last.kg;
  const left = Math.abs(cur - goal.kg);
  // > 0: set to lose, < 0: to gain; a goal set where one was already is one to stay, and goes both ways
  const isPast = (from) => isNum(from) && Math.abs(from - goal.kg) >= 0.1 && (from - goal.kg) * (goal.kg - cur) > 0;
  const start = !isNum(goal.fromKg) || isPast(goal.fromKg) ? realStart(goal, rec) : goal.fromKg;
  const past = isPast(start);
  const dir = left < 0.1 || past ? 'reached' : goal.kg < cur ? 'lose' : 'gain';
  let perWeek = null;
  let byAt = null;
  let late = false;
  if (dir !== 'reached') {
    if (goal.by === 'rate' && isNum(goal.rateKg) && goal.rateKg > 0) {
      perWeek = goal.rateKg;
      byAt = now + (left / goal.rateKg) * WEEK;
    } else if (goal.by === 'date') {
      byAt = dayEnd(goal.date);
      if (byAt !== null && byAt > now) perWeek = left / ((byAt - now) / WEEK);
      else late = byAt !== null;
    }
  }
  const safeKg = SAFE_WEEKLY * cur;
  const fromKg = isNum(start) ? start : cur;
  const whole = fromKg - goal.kg;
  const progress = dir === 'reached' ? 1 : Math.abs(whole) < 1e-9 ? 0 : clamp((fromKg - cur) / whole, 0, 1);
  return {
    kg: goal.kg, dir, currentKg: cur, leftKg: left, perWeek, byAt, late,
    tooFast: perWeek !== null && perWeek > safeKg + 1e-9, safeKg, progress, fromKg,
    kcalPerDay: perWeek === null ? null : (perWeek * KCAL_PER_KG) / 7,
  };
}

/**
 * Where a goal starts when it is saved: at today's weight; one for the same weight keeps the start it had, so a new date
 * or pace never empties its bar. 4.17.1: a goal already passed starts afresh, else it stayed "reached" however often it
 * was set again.
 * @param {object|null} old settings.goals.weight until now @param {number} kg the goal weight
 * @param {unknown} rec the weight log @param {number|null} curKg today's weight @param {number} now
 * @returns {{ fromKg: number|null, fromAt: number }}
 */
export function goalStart(old, kg, rec, curKg, now) {
  const st = goalStatus(old, rec, now);
  const same = isObj(old) && Math.abs(old.kg - kg) < 0.01 && !(st?.dir === 'reached' && st.leftKg >= 0.1);
  return { fromKg: same && isNum(old.fromKg) ? old.fromKg : curKg, fromAt: same && isNum(old.fromAt) ? old.fromAt : now };
}

// ---- energy ------------------------------------------------------------------------------------------------------

/**
 * Resting energy (BMR), Mifflin–St Jeor, kcal a day: 10 × kg + 6.25 × cm − 5 × age + 5 (men) / −161 (women); an
 * unknown sex averages the two (−78), as js/ride/power-model.js restingKcalPerDay().
 * @param {{ kg: unknown, heightCm: unknown, age: unknown, sex?: unknown }} p
 * @returns {number|null}
 */
export function bmr({ kg, heightCm, age, sex = null } = {}) {
  if (!isNum(kg) || !isNum(heightCm) || !isNum(age) || kg <= 0 || heightCm <= 0 || age < 0) return null;
  const s = sex === 'male' ? 5 : sex === 'female' ? -161 : -78;
  return 10 * kg + 6.25 * heightCm - 5 * age + s;
}

/**
 * The calories of the workouts Momentum counted in the 7 days up to `now` (every kind, demo rides left out; each
 * record's own estimate, `summary.kcal`).
 * @param {unknown} records every activity record
 * @param {number} now
 * @returns {{ kcal: number, count: number }}
 */
export function weekWorkoutKcal(records, now) {
  let kcal = 0;
  let count = 0;
  for (const r of Array.isArray(records) ? records : []) {
    if (!isObj(r) || isDemo(r) || !isNum(r.startedAt) || r.startedAt > now || r.startedAt <= now - WEEK) continue;
    const k = r.summary?.kcal;
    if (isNum(k) && k > 0) {
      kcal += k;
      count += 1;
    }
  }
  return { kcal: Math.round(kcal), count };
}

/**
 * The daily energy estimate (D54): the resting rate (BMR), everyday life on top of it (BMR × the lifestyle factor),
 * the week's counted workouts spread over 7 days, and their sum. Null when the resting rate cannot be worked out (no
 * age: the date of birth or the year is missing; no height: nobody gave one).
 * @param {{ profile: object, kg: number|null, now: number, weekKcal?: number }} p
 * @returns {{ bmr: number, everyday: number, factor: number, workouts: number, total: number }|null}
 */
export function energyEstimate({ profile, kg, now, weekKcal = 0 }) {
  const p = isObj(profile) ? profile : {};
  const rest = bmr({ kg, heightCm: knownHeight(p), age: ageOn(p, now), sex: p.sex ?? null });
  if (rest === null) return null;
  const factor = LIFESTYLE_FACTOR[p.lifestyle] ?? LIFESTYLE_FACTOR.sit;
  const everyday = rest * factor;
  const workouts = isNum(weekKcal) && weekKcal > 0 ? weekKcal / 7 : 0;
  return { bmr: rest, everyday, factor, workouts, total: everyday + workouts };
}

// ---- the waist ---------------------------------------------------------------------------------------------------

/** Waist-to-height ratio, or null. @param {unknown} waistCm @param {unknown} heightCm */
export function waistRatio(waistCm, heightCm) {
  if (!isNum(waistCm) || !isNum(heightCm) || waistCm <= 0 || heightCm <= 0) return null;
  return waistCm / heightCm;
}

/**
 * The ratio's band (rounded to 0.01 first): 'ok' under 0.5, 'raised' to 0.59, 'high' from 0.6.
 * @param {unknown} ratio
 * @returns {'ok'|'raised'|'high'|null}
 */
export function waistBand(ratio) {
  if (!isNum(ratio) || ratio <= 0) return null;
  const r = round(ratio, 2);
  return r >= WAIST_BANDS.high ? 'high' : r >= WAIST_BANDS.raised ? 'raised' : 'ok';
}

// ---- the graph ---------------------------------------------------------------------------------------------------

/**
 * A range's start and end (ms) for values in the order of time: 'all' starts at the first one.
 * @param {{ at: number }[]} series @param {string} range a WEIGHT_RANGES key @param {number} now
 */
export function graphSpan(series, range, now) {
  const spec = WEIGHT_RANGES.find((r) => r.key === range) ?? WEIGHT_RANGES[1];
  const to = Math.max(now, series.at(-1)?.at ?? now);
  if (spec.days !== null) return { from: to - spec.days * DAY, to };
  return { from: series.length ? Math.min(series[0].at, to - DAY) : to - 30 * DAY, to };
}

/**
 * What the graph shows for a range (graphSpan): the weigh-ins in it with their trend (computed over the whole log, so the
 * first days of a range have a full week behind them) and BMI, the goal weight and the healthy band for the height (kg).
 * @param {unknown} rec
 * @param {{ range?: string, now: number, heightCm?: number|null, goalKg?: number|null }} opts
 * @returns {{ points: { at: number, kg: number, avg: number, bmi: number|null }[], from: number, to: number,
 *   goalKg: number|null, band: { minKg: number, maxKg: number }|null }}
 */
export function graphData(rec, { range = '90d', now, heightCm = null, goalKg = null }) {
  const series = trendSeries(rec);
  const { from, to } = graphSpan(series, range, now);
  const points = series.filter((p) => p.at >= from && p.at <= to)
    .map((p) => ({ at: p.at, kg: p.kg, avg: p.avg, bmi: bmiOf(p.kg, heightCm) }));
  return { points, from, to, goalKg: isNum(goalKg) ? goalKg : null, band: healthyRange(heightCm) };
}

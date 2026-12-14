// Body fat from a tape measure (4.7, ARCHITECTURE §10 D70, docs/health/measures.md): how much of the weight is fat,
// worked out from the age, the height, the weight and the waist, what that share means, and what BMI alone cannot tell.
// Never stored: a corrected height corrects every number. The equation: Lee DH, Keum N, Hu FB and others, British
// Journal of Nutrition 2017;118:858–866, Table 2, fat mass, equation 2 — 14,065 adults, whole-body scans (DXA). The
// limits: Potter AW and others, J Clin Endocrinol Metab 2025 (PubMed 38747476); the lower one is what people with a BMI
// of 18.5 have in the same scans: Heo M and others, Am J Clin Nutr 2012;95:594–602 (PubMed 22301924). For adults only:
// under 18 there is no estimate. Pure: no DOM, no storage, no clock (callers pass `now`).

import { DAY_MS } from './day.js';
import { CHANGE_DAYS, waistsOf } from './measures.js';
import { DEFAULT_SETTINGS, ageOn, knownHeight } from './settings.js';
import { adultBmi, bmiCategory, latestWeighIn, weighIns } from './weight.js';

/** kg of fat = start + age (years) + height (cm) + weight (kg) + waist (cm); `see`: the equation's own error, in kg. */
export const FAT_EQUATIONS = Object.freeze({
  male: Object.freeze({ start: -18.592, age: -0.009, height: -0.080, weight: 0.226, waist: 0.387, see: 2.60 }),
  female: Object.freeze({ start: 11.817, age: 0.041, height: -0.199, weight: 0.610, waist: 0.044, see: 2.44 }),
});
/** Where the healthy range, "raised" and "high" begin, in whole % of the weight. */
export const FAT_LIMITS = Object.freeze({
  male: Object.freeze({ ok: 12, raised: 25, high: 30 }),
  female: Object.freeze({ ok: 25, raised: 36, high: 42 }),
});
/** Outside of these the waist, the weight and the height do not belong to one body: no result. */
export const PCT_LIMITS = Object.freeze({ min: 3, max: 65 });
/** A waist's weight is the weigh-in nearest to it, at most this far away. */
export const NEAR_DAYS = 30;
/** Two estimates closer than this say nothing about a change. */
export const CHANGE_MIN_DAYS = 14;

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
/** A table's row for the profile's sex; null while it is not set. */
const forSex = (table, sex) => (sex === 'male' || sex === 'female' ? table[sex] : null);

/**
 * The estimate: { fatKg, restKg, pct, error } — `error` in whole points of %, for this weight; null when something is
 * missing or the result is none.
 * @param {{ sex: unknown, age: unknown, heightCm: unknown, kg: unknown, waistCm: unknown }} p
 */
export function fatOf({ sex, age, heightCm, kg, waistCm } = {}) {
  const q = forSex(FAT_EQUATIONS, sex);
  if (!q || ![age, heightCm, kg, waistCm].every(isNum) || kg <= 0) return null;
  const fatKg = q.start + q.age * age + q.height * heightCm + q.weight * kg + q.waist * waistCm;
  const pct = (fatKg / kg) * 100;
  if (!(pct >= PCT_LIMITS.min && pct <= PCT_LIMITS.max)) return null;
  return { fatKg, restKg: kg - fatKg, pct, error: Math.round((q.see / kg) * 100) };
}

/**
 * What a share of body fat means, from the whole number the page shows, so the two agree.
 * @param {unknown} pct @param {unknown} sex @returns {'low'|'ok'|'raised'|'high'|null}
 */
export function fatBand(pct, sex) {
  const lim = forSex(FAT_LIMITS, sex);
  if (!lim || !isNum(pct)) return null;
  const v = Math.round(pct);
  return v >= lim.high ? 'high' : v >= lim.raised ? 'raised' : v >= lim.ok ? 'ok' : 'low';
}

const gap = (a, b) => Math.abs(a - b);

/**
 * The weigh-in nearest to a moment, at most NEAR_DAYS away, or null.
 * @param {{ at: number, kg: number }[]} list weighIns(), oldest first @param {number} at
 */
export function weighInNear(list, at) {
  let i = 0;   // the first one not before `at`, found by halving: a daily log has thousands
  for (let end = list.length; i < end;) {
    const mid = (i + end) >> 1;
    if (list[mid].at < at) i = mid + 1;
    else end = mid;
  }
  return [list[i - 1], list[i]].filter((e) => e && gap(e.at, at) <= NEAR_DAYS * DAY_MS)
    .sort((a, b) => gap(a.at, at) - gap(b.at, at))[0] ?? null;
}

/**
 * The weight of today: { kg, at } of the latest weigh-in, else the profile's (`at` null). The app's start value is
 * nobody's weight, so it does not count (as a height nobody gave, knownHeight).
 */
export function currentWeight(weights, profile) {
  const last = latestWeighIn(weights);
  if (last) return { kg: last.kg, at: last.at };
  const kg = profile?.weightKg;
  return isNum(kg) && kg !== DEFAULT_SETTINGS.profile.weightKg ? { kg, at: null } : null;
}

/**
 * What changed since the first estimate of the last 90 days: { since, fatKg, restKg }; null while the two are less than
 * CHANGE_MIN_DAYS apart, or share one weight, or the newest has one of another time: a weight that stood still would show
 * every kilogram of fat less as one of "everything else" more.
 * @param {{ at: number, weighedAt: number|null, near: boolean, fatKg: number, restKg: number }[]} series @param {number} now
 */
export function fatChange(series, now) {
  const last = series.at(-1);
  const first = series.find((x) => x.at >= now - CHANGE_DAYS * DAY_MS);
  if (!last?.near || !first || first.weighedAt === last.weighedAt || last.at - first.at < CHANGE_MIN_DAYS * DAY_MS) return null;
  return { since: first.at, fatKg: last.fatKg - first.fatKg, restKg: last.restKg - first.restKg };
}

/**
 * Body fat as every page reads it. `state`: 'minor' (under 18: none) · 'empty' (no waist yet) · 'need' (a waist is there,
 * `missing` says what else, in the order to ask) · 'odd' (the newest waist, the weight and the height give no result:
 * `tried` holds the three) · 'ok' (`latest` is the newest estimate, `change` the last 90 days). `series`: one estimate per
 * waist that has a weigh-in near it, oldest first, with the age of its day; the newest waist takes the current weight when
 * none is near (`near` false).
 * @param {{ profile?: object, weights?: unknown, measures?: object[], now: number }} data
 * @returns {{ state: 'minor'|'empty'|'need'|'odd'|'ok', missing: ('sex'|'born'|'height'|'weight')[], latest: object|null,
 *   change: object|null, series: { id: string, at: number, waistCm: number, kg: number, weighedAt: number|null, near: boolean,
 *   fatKg: number, restKg: number, pct: number, error: number }[], tried?: { waistCm: number, kg: number, heightCm: number } }}
 */
export function bodyFat({ profile = {}, weights = null, measures = [], now }) {
  const none = (state, missing = []) => ({ state, missing, latest: null, change: null, series: [] });
  if (!adultBmi(profile, now)) return none('minor');
  const waists = waistsOf(weights, measures).filter((w) => adultBmi(profile, w.at));
  if (!waists.length) return none('empty');
  const heightCm = knownHeight(profile);
  const current = currentWeight(weights, profile);
  const missing = [!forSex(FAT_EQUATIONS, profile.sex) && 'sex', ageOn(profile, now) === null && 'born',
    heightCm === null && 'height', !current && 'weight'].filter(Boolean);
  if (missing.length) return none('need', missing);
  const weighed = weighIns(weights);
  const newest = waists.at(-1);
  const weightOf = (w) => {
    const near = weighInNear(weighed, w.at);
    return near ? { ...near, near: true } : w === newest ? { ...current, near: false } : null;
  };
  const all = waists.map((w) => {
    const weight = weightOf(w);
    const fat = weight && fatOf({ sex: profile.sex, age: ageOn(profile, w.at), heightCm, kg: weight.kg, waistCm: w.cm });
    return fat && { id: w.id, at: w.at, waistCm: w.cm, kg: weight.kg, weighedAt: weight.at, near: weight.near, ...fat };
  });
  const series = all.filter(Boolean);
  const latest = all.at(-1);
  if (latest) return { state: 'ok', missing: [], latest, change: fatChange(series, now), series };
  return { ...none('odd'), series, tried: { waistCm: newest.cm, kg: weightOf(newest).kg, heightCm } };
}

/**
 * What BMI alone cannot say: 'muscle' (BMI above the healthy range, body fat not) · 'hidden' (body fat above it, BMI not) ·
 * 'ok' (both in it) · 'raised' (both above it); null without one of the two, and where neither sentence fits (a low BMI
 * or low body fat).
 * @param {unknown} bmi @param {unknown} pct @param {unknown} sex @returns {'muscle'|'hidden'|'ok'|'raised'|null}
 */
export function bmiCase(bmi, pct, sex) {
  const cat = bmiCategory(bmi);
  const band = fatBand(pct, sex);
  if (!cat || !band || cat === 'under') return null;
  const above = band === 'raised' || band === 'high';
  if (cat !== 'healthy') return above ? 'raised' : 'muscle';
  return above ? 'hidden' : band === 'ok' ? 'ok' : null;
}

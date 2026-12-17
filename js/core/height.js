// Height and growth (4.0, docs/health/height.md): the people measured and their heights; ages; the growth charts' maths
// (CDC 2000, LMS: js/core/growth-tables.js) — where a height or a BMI stands among 100 boys or girls of the same age;
// how much and how fast someone grew; when a height asks to be checked; the estimate from the parents' heights; the
// year-by-year table. Pure: no DOM, no storage, no clock (callers pass times). Heights in cm, weights in kg, ages in
// months; the rider's units and all words are js/ui's business.

import { entryBase } from './log-entry.js';
import { LIMITS, ageOn, parseIsoDate } from './settings.js';
import { parentCm } from './height-settings.js';
import { BMI, STATURE, TABLE_MONTHS } from './growth-tables.js';

export const HEIGHT_LIMITS = Object.freeze({ cm: Object.freeze({ min: 40, max: 230 }) });
/** The person a height without one belongs to: the rider. */
export const ME = 'me';
/** The growth charts run from the 2nd to the 20th birthday. */
export const CHART_MONTHS = Object.freeze({ min: 24, max: 240 });
/** The lines of the chart: of 100 children, how many are shorter (with their z-scores). */
export const LINES = Object.freeze([
  { p: 3, z: -1.880794 }, { p: 10, z: -1.281552 }, { p: 25, z: -0.67449 }, { p: 50, z: 0 },
  { p: 75, z: 0.67449 }, { p: 90, z: 1.281552 }, { p: 97, z: 1.880794 }].map(Object.freeze));
/** Further out than about 1 of 100: worth showing to a doctor. */
export const FAR_Z = 2.326348;
/** A new measurement every 3 months is enough. */
export const RHYTHM_MONTHS = 3;

const DAY = 86_400_000;
const YEAR_DAYS = 365.25;
const MONTH_DAYS = YEAR_DAYS / 12;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const tenth = (v) => Math.round(v * 10) / 10;

// ---- people and heights ------------------------------------------------------------------------------------------

/**
 * A person as stored, or null: { id, at, name, sex, birthDate, motherCm, fatherCm } — the growing people of the family
 * besides the rider, whose name, sex and date of birth are the profile's. The parents' heights are null until someone
 * asks for the estimate. @param {unknown} e
 */
export function cleanPerson(e) {
  const base = entryBase(e);
  const name = base && typeof e.name === 'string' ? e.name.replace(/\s+/g, ' ').trim().slice(0, 30) : '';
  if (!name) return null;
  return { ...base, name, sex: e.sex === 'f' || e.sex === 'm' ? e.sex : null,
    birthDate: parseIsoDate(e.birthDate) ? e.birthDate : null, motherCm: parentCm(e.motherCm), fatherCm: parentCm(e.fatherCm) };
}

/** A height as stored, or null: { id, at, who, cm } — `who` a person's id or 'me'. @param {unknown} e */
export function cleanHeight(e) {
  const base = entryBase(e);
  const { min, max } = HEIGHT_LIMITS.cm;
  if (!base || typeof e.cm !== 'number' || !(e.cm >= min && e.cm <= max)) return null;
  return { ...base, who: typeof e.who === 'string' && e.who && e.who.length <= 40 ? e.who : ME, cm: tenth(e.cm) };
}

/** One person's heights, oldest first. @param {object[]} entries @param {string} [who] */
export const heightsOf = (entries, who = ME) => (Array.isArray(entries) ? entries : []).filter((e) => e.who === who);

/**
 * What a change of the heights does to the profile's height (js/app.js, on the 'heights' event), so BMI and calories
 * follow the rider's own newest height. The height the profile had before the first one is kept, and comes back when the
 * last one goes (Undo, deleted, given to someone else). A height set by hand in Settings since then stays, as it does
 * while a child's height is logged.
 * @param {object[]} entries @param {object[]} before the entries before this change
 * @param {{ heightCm?: number|null, heightSet?: boolean }} profile
 * @param {{ cm: number, set: boolean }|null} [kept] settings.health.height.kept
 * @returns {{ profile: { heightCm: number, heightSet: boolean }|null, kept: { cm: number, set: boolean }|null }|null}
 *   what to save; null: nothing
 */
export function profileHeightFromLog(entries, before, profile, kept = null) {
  const { min, max } = LIMITS.heightCm;
  const newest = (list) => heightsOf(list, ME).filter((e) => e.cm >= min && e.cm <= max).at(-1) ?? null;
  const last = newest(entries);
  const old = newest(before);
  if (last === old || (last && old && last.id === old.id && last.cm === old.cm)) return null;
  const to = (heightCm, heightSet = true) => (profile.heightCm === heightCm && (profile.heightSet === true) === heightSet ? null
    : { heightCm, heightSet });
  if (!old) return { profile: to(last.cm), kept: { cm: profile.heightCm, set: profile.heightSet === true } };
  if (last && last.at >= old.at) return { profile: to(last.cm), kept };
  const byHand = profile.heightCm !== old.cm;   // set in Settings after that height was logged
  if (last) return byHand ? null : { profile: to(last.cm), kept };
  return { profile: byHand || !kept ? null : to(kept.cm, kept.set), kept: null };
}

/** The most people a family has here. */
export const PEOPLE_MAX = 20;

/**
 * Who a height belongs to, the rider and the family in one shape.
 * @param {string|null} who 'me', a person's id, or null @param {object[]} people @param {object|null} settings
 * @returns {{ id: string, me: boolean, name: string|null, sex: 'm'|'f'|null, birthDate: string|null, birthYear: number|null,
 *   motherCm: number|null, fatherCm: number|null }} an unknown id is the rider
 */
export function personOf(who, people, settings) {
  const p = who && who !== ME ? (Array.isArray(people) ? people : []).find((x) => x.id === who) : null;
  if (p) return { id: p.id, me: false, name: p.name, sex: p.sex, birthDate: p.birthDate, birthYear: null, motherCm: p.motherCm, fatherCm: p.fatherCm };
  const prof = settings?.profile ?? {};
  const own = settings?.health?.height ?? {};
  return { id: ME, me: true, name: null, sex: prof.sex === 'male' ? 'm' : prof.sex === 'female' ? 'f' : null,
    birthDate: parseIsoDate(prof.birthDate) ? prof.birthDate : null, birthYear: isNum(prof.birthYear) ? prof.birthYear : null,
    motherCm: own.motherCm ?? null, fatherCm: own.fatherCm ?? null };
}

// ---- ages --------------------------------------------------------------------------------------------------------

/** Days from a birth date to the local day of a time, or null (also before the birth). */
function ageDays(birthDate, at) {
  const b = parseIsoDate(birthDate);
  if (!b || !isNum(at)) return null;
  const d = new Date(at);
  const n = Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(b.y, b.m - 1, b.d)) / DAY);
  return n >= 0 ? n : null;
}

/** The exact age in months (30.4375 days each), as the growth charts read it; null without a birth date. */
export function ageMonths(birthDate, at) {
  const days = ageDays(birthDate, at);
  return days === null ? null : days / MONTH_DAYS;
}

/** The age on the calendar: whole years and months. @returns {{ years: number, months: number }|null} */
export function ageParts(birthDate, at) {
  const b = parseIsoDate(birthDate);
  if (!b || ageDays(birthDate, at) === null) return null;
  const d = new Date(at);
  const n = (d.getFullYear() - b.y) * 12 + d.getMonth() + 1 - b.m - (d.getDate() < b.d ? 1 : 0);
  return { years: Math.floor(Math.max(0, n) / 12), months: Math.max(0, n) % 12 };
}

/** Whether someone is under 20, where the curves end: true, false, or null when their age is not known. */
export function isGrowing(person, at) {
  const m = ageMonths(person?.birthDate, at);
  if (m !== null) return m < CHART_MONTHS.max;
  const y = ageOn({ birthYear: person?.birthYear ?? null }, at);
  return y === null ? null : y < 20;
}

/** Whether someone's heights are followed, and worth a reminder: they still grow, or their age is not known and there are some. */
export function isFollowed(person, list, at) {
  const growing = isGrowing(person, at);
  return growing === true || (growing === null && list.length > 0);
}

// ---- the growth charts (LMS) -------------------------------------------------------------------------------------

const TABLES = { stature: STATURE, bmi: BMI };

/**
 * L, M and S at an age, between two months of the table in a straight line; null outside 24–240 months or without a sex.
 * @param {'stature'|'bmi'} kind @param {'m'|'f'|null} sex @param {number|null} months
 */
export function lmsAt(kind, sex, months) {
  const tab = TABLES[kind]?.[sex];
  if (!tab || !isNum(months) || months < CHART_MONTHS.min || months > CHART_MONTHS.max) return null;
  let i = months < 24.5 ? 0 : Math.min(TABLE_MONTHS.length - 2, Math.floor(months - 24.5) + 1);
  if (months < TABLE_MONTHS[i]) i -= 1;
  const part = (months - TABLE_MONTHS[i]) / (TABLE_MONTHS[i + 1] - TABLE_MONTHS[i]);
  const at = (xs) => xs[i] + (xs[i + 1] - xs[i]) * part;
  return { l: at(tab.l), m: at(tab.m), s: at(tab.s) };
}

/** A value's z-score: ((x/M)^L − 1) / (L·S), and ln(x/M) / S at L = 0 (the CDC's formula). */
export function zScore(x, lms) {
  if (!lms || !isNum(x) || x <= 0) return null;
  const { l, m, s } = lms;
  return Math.abs(l) < 1e-6 ? Math.log(x / m) / s : ((x / m) ** l - 1) / (l * s);
}

/** The value at a z-score: M·(1 + L·S·z)^(1/L), and M·e^(S·z) at L = 0. */
export function valueAt(z, lms) {
  if (!lms || !isNum(z)) return null;
  const { l, m, s } = lms;
  if (Math.abs(l) < 1e-6) return m * Math.exp(s * z);
  const base = 1 + l * s * z;
  return base > 0 ? m * base ** (1 / l) : null;
}

/** How many of 100 are below a z-score: the normal distribution (Abramowitz and Stegun 26.2.17, exact to 1e-5). */
export function percentOf(z) {
  if (!isNum(z)) return null;
  const x = Math.abs(z);
  const k = 1 / (1 + 0.2316419 * x);
  const tail = Math.exp(-x * x / 2) / Math.sqrt(2 * Math.PI)
    * k * (0.31938153 + k * (-0.356563782 + k * (1.781477937 + k * (-1.821255978 + k * 1.330274429))));
  return 100 * (z >= 0 ? 1 - tail : tail);
}

/** "About n of 100": a whole number from 1 to 99. @param {number|null} percent */
export const ofHundred = (percent) => (isNum(percent) ? Math.min(99, Math.max(1, Math.round(percent))) : null);

/** Where a height stands at the age it was measured. @returns {{ z: number, n: number, months: number }|null} */
export function heightRank(person, height) {
  const months = ageMonths(person?.birthDate, height?.at);
  const z = zScore(height?.cm, lmsAt('stature', person?.sex ?? null, months));
  return z === null ? null : { z, n: ofHundred(percentOf(z)), months };
}

/**
 * Where the BMI stands for the age (2–20 years): from the latest weight and the latest height, when they are at most
 * half a year apart — a growing body's older height would give a wrong BMI.
 * @param {object} person @param {{ at: number, kg: number }|null} weight @param {{ at: number, cm: number }|null} height
 * @returns {{ bmi: number, z: number, n: number, edge: boolean }|null} edge: outside the 3rd to the 97th line
 */
export function bmiRank(person, weight, height) {
  if (!isNum(weight?.kg) || !isNum(height?.cm) || Math.abs(weight.at - height.at) > 183 * DAY) return null;
  const bmi = weight.kg / (height.cm / 100) ** 2;
  const z = zScore(bmi, lmsAt('bmi', person?.sex ?? null, ageMonths(person?.birthDate, Math.max(weight.at, height.at))));
  return z === null ? null : { bmi, z, n: ofHundred(percentOf(z)), edge: Math.abs(z) > LINES.at(-1).z };
}

/**
 * A line of the chart as points between two ages. @param {'m'|'f'} sex @param {number} z
 * @param {{ from: number, to: number, step?: number }} o months
 */
export function linePoints(sex, z, { from, to, step = 3 }) {
  const out = [];
  for (let a = from; a < to; a += step) out.push({ months: a, cm: valueAt(z, lmsAt('stature', sex, a)) });
  out.push({ months: to, cm: valueAt(z, lmsAt('stature', sex, to)) });
  return out.filter((p) => p.cm !== null);
}

// ---- how much, how fast ------------------------------------------------------------------------------------------

const daysApart = (a, b) => (b.at - a.at) / DAY;
/** The one of `list` whose distance from `last` is nearest to `days`, within [min, max] days; or null. */
function nearest(list, last, days, min, max) {
  let best = null;
  for (const e of list) {
    const d = daysApart(e, last);
    if (d < min || d > max) continue;
    if (!best || Math.abs(d - days) < Math.abs(daysApart(best, last) - days)) best = e;
  }
  return best;
}

/** The change since the measurement before the latest. @param {object[]} list one person's, oldest first */
export function sinceLast(list) {
  const last = list.at(-1);
  const prev = list.at(-2);
  return last && prev ? { cm: tenth(last.cm - prev.cm), from: prev } : null;
}

/** The change over the last year: against the measurement nearest to 12 months before (10 to 14 months), or null. */
export function yearChange(list) {
  const last = list.at(-1);
  const from = last ? nearest(list, last, 365, 300, 430) : null;
  return from ? { cm: tenth(last.cm - from.cm), from } : null;
}

/**
 * The growth speed, cm a year: the latest height against the one nearest to a year before, at least half a year apart —
 * over less, the half centimetre a measurement may be off would weigh more than the growth. Null when there is none.
 */
export function growthSpeed(list) {
  const last = list.at(-1);
  const from = last ? nearest(list, last, 365, 170, 1100) : null;
  return from ? { perYear: tenth((last.cm - from.cm) / (daysApart(from, last) / YEAR_DAYS)), from } : null;
}

/**
 * The calm line "show it to a doctor": 'far' — the latest height is further out than about 1 of 100 — or 'cross' — it has
 * crossed two lines of the chart since a measurement 9 months to 3 years before; null otherwise.
 * @param {object} person @param {object[]} list @returns {{ kind: 'far' }|{ kind: 'cross', from: object }|null}
 */
export function growthNote(person, list) {
  const last = list.at(-1);
  const now = last ? heightRank(person, last) : null;
  if (!now) return null;
  if (Math.abs(now.z) > FAR_Z) return { kind: 'far' };
  const band = (z) => LINES.filter((l) => z >= l.z).length;
  for (const e of list) {
    const d = daysApart(e, last);
    if (d < 270 || d > 1100) continue;
    const then = heightRank(person, e);
    if (then && Math.abs(band(then.z) - band(now.z)) >= 2) return { kind: 'cross', from: e };
  }
  return null;
}

/**
 * Whether a height asks "really?" before it is saved: much less or much more than the one measured before (or after) it,
 * or far from any height of that age. Someone growing may gain 15 cm a year (a baby 30) and 2 cm on top; nobody loses more than 2 cm
 * (3 cm as an adult, over years).
 * @param {object[]} list the person's other heights @param {object} person @param {{ at: number, cm: number }} x
 * @returns {{ kind: 'less'|'more', cm: number, than: object }|{ kind: 'age' }|null}
 */
export function oddHeight(list, person, x) {
  const before = list.filter((e) => e.at <= x.at).at(-1) ?? null;
  const after = list.find((e) => e.at > x.at) ?? null;
  const adult = isGrowing(person, x.at) === false;
  const down = adult ? 3 : 2;
  const small = (ageMonths(person?.birthDate, x.at) ?? 999) < CHART_MONTHS.min;   // a baby's first years
  const up = (days) => (adult ? 3 : 2 + (small ? 30 : 15) * (days / YEAR_DAYS));
  for (const [a, b, than] of [[before, x, before], [x, after, after]]) {
    if (!than) continue;
    const gain = b.cm - a.cm;
    if (gain < -down - 1e-9 || gain > up(daysApart(a, b)) + 1e-9) {
      const diff = tenth(x.cm - than.cm);
      return { kind: diff < 0 ? 'less' : 'more', cm: Math.abs(diff), than };
    }
  }
  const z = before || after ? null : heightRank(person, x)?.z ?? null;
  return z !== null && Math.abs(z) > 4 ? { kind: 'age' } : null;
}

/**
 * Whether the rider's first own height is far from the profile's: nobody measured it here before, so someone else's
 * height was perhaps logged as theirs. @param {object} person the rider @param {{ at: number, cm: number }} x
 * @param {number|null} profileCm a height the rider gave (knownHeight()), or null
 */
export function farFromProfile(person, { at, cm }, profileCm) {
  if (!isNum(profileCm)) return false;
  return isGrowing(person, at) === false ? Math.abs(cm - profileCm) > 3 : cm < profileCm - 2 || cm > profileCm + 17;
}

/**
 * The adult height the parents' heights point to (Tanner's mid-parental height): their mean, 6.5 cm more for a boy and
 * less for a girl, ± 8.5 cm (about 95 of 100). @returns {{ cm: number, lo: number, hi: number }|null}
 */
export function parentEstimate({ sex, motherCm, fatherCm } = {}) {
  if ((sex !== 'm' && sex !== 'f') || !isNum(motherCm) || !isNum(fatherCm)) return null;
  const cm = tenth((motherCm + fatherCm + (sex === 'm' ? 13 : -13)) / 2);
  return { cm, lo: tenth(cm - 8.5), hi: tenth(cm + 8.5) };
}

/**
 * Year by year, newest first: the last height measured at each age, and the change from the row before it.
 * @returns {{ age: number, entry: object, change: number|null, years: number }[]} years: ages between the two rows
 */
export function yearRows(person, list) {
  const byAge = new Map();
  for (const e of list) {
    const a = ageParts(person?.birthDate, e.at);
    if (a) byAge.set(a.years, e);
  }
  const ages = [...byAge.keys()].sort((a, b) => a - b);
  return ages.map((age, i) => ({ age, entry: byAge.get(age), years: i ? age - ages[i - 1] : 0,
    change: i ? tenth(byAge.get(age).cm - byAge.get(ages[i - 1]).cm) : null })).reverse();
}

/** The day of the next measurement ('YYYY-MM-DD'): 3 months after the last one, tomorrow at the earliest; never after
 *  the 28th, so every third month has that day. @param {{ at: number }|null} last @param {number} now */
export function nextMeasureDay(last, now) {
  const n = new Date(now);
  const tomorrow = new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1);
  const l = new Date(last?.at ?? now);
  const due = new Date(l.getFullYear(), l.getMonth() + RHYTHM_MONTHS, Math.min(28, l.getDate()));
  const d = due > tomorrow ? due : tomorrow;
  if (d.getDate() > 28) d.setMonth(d.getMonth() + 1, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Someone measured in this many days before a time of the 3-month reminder needs no new height at it. */
export const MEASURED_DAYS = 30;

/**
 * When the phone's own 3-month reminder rings next (4.2, settings.health.height.remind { day, time }): at its time on its
 * first day, then every 3 months on that day of the month (a shorter month: its last day). A time waits for the next one
 * when everyone who is followed was measured shortly before it.
 * @param {object} settings @param {object[]} people @param {object[]} heights the logs @param {number} now
 * @returns {number|null} null: no reminder, or there is nobody to measure
 */
export const nextRemindAt = (settings, people, heights, now) => remindMoments(settings, people, heights, now).next;

/**
 * 4.17.1: the next time and the last one gone by that nobody has measured for yet (`open`, null: none), so that the app
 * leaves that one's notification where it is. @returns {{ next: number|null, open: number|null }}
 */
export function remindMoments(settings, people, heights, now) {
  const { remind } = settings.health.height;
  const lists = [ME, ...people.map((p) => p.id)].map((id) => ({ person: personOf(id, people, settings), list: heightsOf(heights, id) }))
    .filter(({ person, list }) => isFollowed(person, list, now)).map(({ list }) => list);
  if (!remind || !lists.length) return { next: null, open: null };
  const [y, m, d] = remind.day.split('-').map(Number);
  const [hour, minute] = remind.time.split(':').map(Number);
  const measured = (at) => lists.every((list) => at - (list.at(-1)?.at ?? 0) <= MEASURED_DAYS * DAY);
  let open = null;
  for (let month = m - 1; ; month += RHYTHM_MONTHS) {
    const days = new Date(y, month + 1, 0).getDate();
    const at = new Date(y, month, Math.min(d, days), hour, minute).getTime();
    if (at > now && !measured(at)) return { next: at, open };
    if (at <= now) open = measured(at) ? null : at;
  }
}

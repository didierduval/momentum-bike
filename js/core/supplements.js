// Vitamins and supplements (4.0, docs/health/supplements.md): the rider's list with its plan (times, weekdays, an end),
// the doses taken, what is due on a day, how regular, what is left of a pack, and what the list adds up to against
// EFSA's upper levels (js/core/nutrients.js). Pure: no DOM, no storage, no clock.

import { entryBase } from './log-entry.js';
import { dayKey, keyParts, shiftDay } from './day.js';
import { NUTRIENTS, inNutrientUnit, isSalt, nutrientOf } from './nutrients.js';

export const DOSE_UNITS = Object.freeze(['tablet', 'capsule', 'drop', 'ml', 'g', 'mg', 'µg', 'IU', 'scoop', 'spray']);
/** The parts of a day, in order: the time a part's chip stands for, and its first minute. */
export const DAY_PARTS = Object.freeze([
  Object.freeze({ id: 'morning', time: '08:00', from: 4 * 60 }),
  Object.freeze({ id: 'noon', time: '12:00', from: 11 * 60 }),
  Object.freeze({ id: 'evening', time: '18:00', from: 15 * 60 }),
  Object.freeze({ id: 'bed', time: '22:00', from: 21 * 60 }),
]);
export const SUPP_LIMITS = Object.freeze({ dose: 100_000, times: 6, note: 200, past: 40, stock: 10_000, per: 50 });
const FOODS = Object.freeze(['with', 'without']);
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const round2 = (v) => Math.round(v * 100) / 100;
const nameOf = (v, max = 60) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const num = (v, max) => (typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= max ? round2(v) : null);
/** A dose keeps four decimals: 0.025 mg is not 0.03. */
const round4 = (v) => Math.round(v * 1e4) / 1e4;
const cleanAmount = (v) => (typeof v === 'number' && v <= SUPP_LIMITS.dose && round4(v) > 0 ? round4(v) : null);

/**
 * A dose as typed, in any language: "1.000", "1,000", "1 000" and "1’000" are a thousand (three digits after a whole number
 * are a group), "0.025", "0,5" and "2.5" a fraction.
 * @param {unknown} text @returns {number|null|undefined} null: nothing typed; undefined: not readable, or no possible dose
 */
export function readDose(text) {
  const s = String(text ?? '').trim().replace(/[\s'’]+(?=\d{3}(?!\d))/g, '');
  if (!s) return null;
  const n = /^[1-9]\d{0,2}([.,]\d{3})+$/.test(s) ? Number(s.replace(/[.,]/g, ''))
    : /^(\d+([.,]\d*)?|[.,]\d+)$/.test(s) ? Number(s.replace(',', '.')) : NaN;
  return cleanAmount(n) ?? undefined;
}

const cleanTimes = (v) => [...new Set((Array.isArray(v) ? v : []).filter((x) => typeof x === 'string' && TIME_RE.test(x)))]
  .sort().slice(0, SUPP_LIMITS.times);
const cleanDays = (v) => {
  const days = Array.isArray(v) ? [...new Set(v.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort() : [];
  return days.length && days.length < 7 ? days : null;
};
const planOf = (v) => ({ times: cleanTimes(v.times), days: cleanDays(v.days), off: v.off === true });

function cleanStock(v) {
  if (!isObj(v) || typeof v.n !== 'number' || !(v.n >= 0 && v.n <= SUPP_LIMITS.stock)) return null;
  if (typeof v.at !== 'number' || !Number.isFinite(v.at) || v.at <= 0) return null;
  return { n: round2(v.n), at: Math.round(v.at), per: num(v.per, SUPP_LIMITS.per) ?? 1, pack: num(v.pack, SUPP_LIMITS.stock) };
}

/**
 * A supplement of the rider's list as stored, or null: { id, at, name, dose, unit, times, days, off, food, note, until,
 * stock, past } — `times` the times of day to take it ('08:00'; none: once, any time), `days` weekdays 0 (Sunday) – 6,
 * null every day, `off` put aside, `food` 'with' | 'without' | null, `until` the last day, `stock` { n: pills counted at
 * `at`, per: pills each time, pack: pills in a new pack }, `past` the plans before this one { until, times, days, off },
 * oldest first, so a day that is over keeps the plan it had. @param {unknown} e
 */
export function cleanSupplement(e) {
  const base = entryBase(e);
  const name = base ? nameOf(e.name) : '';
  if (!name) return null;
  const past = (Array.isArray(e.past) ? e.past : []).filter((p) => isObj(p) && keyParts(p.until))
    .map((p) => ({ until: p.until, ...planOf(p) })).sort((a, b) => (a.until < b.until ? -1 : 1)).slice(-SUPP_LIMITS.past);
  return { ...base, name, dose: cleanAmount(e.dose), unit: DOSE_UNITS.includes(e.unit) ? e.unit : 'tablet',
    ...planOf(e), food: FOODS.includes(e.food) ? e.food : null, note: nameOf(e.note, SUPP_LIMITS.note),
    until: keyParts(e.until) ? e.until : null, stock: cleanStock(e.stock), past };
}

/**
 * A dose as stored, or null: { id, at, sid, day, time, skipped } — `sid` the supplement, `day` and `time` the dose of the
 * plan it answers (time '' without one), `skipped` left out on purpose. @param {unknown} e
 */
export function cleanDose(e) {
  const base = entryBase(e);
  if (!base || typeof e.sid !== 'string' || !e.sid || e.sid.length > 40) return null;
  return { ...base, sid: e.sid, day: /^\d{4}-\d{2}-\d{2}$/.test(e.day ?? '') ? e.day : dayKey(base.at),
    time: typeof e.time === 'string' && TIME_RE.test(e.time) ? e.time : '', skipped: e.skipped === true };
}

/**
 * A dose's id: the same on every device for the same dose, so one taken on two phones stays one dose.
 * @param {string} sid @param {string} day @param {string} time @returns {string|undefined} undefined: too long (the store makes one)
 */
export function doseId(sid, day, time) {
  const id = `${sid}-${day.replaceAll('-', '')}-${time.replace(':', '') || 'any'}`;
  return id.length <= 40 ? id : undefined;
}

// ---- the plan and its days ------------------------------------------------------------------------------------------

/** The plan of a day: { times, days, off }. @param {object} sup @param {string} day */
export const planOn = (sup, day) => (sup.past ?? []).find((p) => day <= p.until) ?? sup;

/**
 * A changed supplement that keeps, for the days that are over, the plan it had until yesterday. One that had ended before
 * yesterday and goes on now had nothing due in between. @param {object} before as stored @param {object} after the new values
 * @param {string} today
 */
export function withPast(before, after, today) {
  const same = JSON.stringify(planOf(before)) === JSON.stringify(planOf(after));
  const yesterday = shiftDay(today, -1);
  const past = [...(before.past ?? [])];
  if (before.until && before.until < yesterday && (!after.until || after.until > before.until)) {
    if ((past.at(-1)?.until ?? '') < before.until) past.push({ until: before.until, ...planOf(before) });
    return { ...after, past: [...past, { until: yesterday, ...planOf(before), off: true }] };
  }
  if (!same && dayKey(before.at) <= yesterday && past.at(-1)?.until !== yesterday) past.push({ until: yesterday, ...planOf(before) });
  return { ...after, past };
}

const weekdayOf = (day) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d).getDay();
};

/** The times a supplement is due on a day ([''] once at any time, [] not that day). @param {object} sup @param {string} day */
export function timesOn(sup, day) {
  if (day < dayKey(sup.at) || (sup.until && day > sup.until)) return [];
  const plan = planOn(sup, day);
  if (plan.off || ((plan.days ?? null) !== null && !plan.days.includes(weekdayOf(day)))) return [];
  return plan.times.length ? plan.times : [''];
}

/** Any time sorts after every time of the day. */
const order = (time) => time || '~';

/**
 * A day's doses, by time (any time: last): { sup, time, dose } — `dose` the one taken (or skipped), else null. A dose
 * logged for a time the day's plan does not have answers its first open time, or stands on its own: what was taken stays
 * on its day, also when the supplement was put aside or planned anew later that day.
 * @param {object[]} list the supplements @param {object[]} doses @param {string} day 'YYYY-MM-DD'
 */
export function dosesOn(list, doses, day) {
  const mine = (Array.isArray(doses) ? doses : []).filter((x) => x.day === day);
  return (Array.isArray(list) ? list : []).flatMap((sup) => {
    const times = timesOn(sup, day);
    const own = mine.filter((x) => x.sid === sup.id);
    const spare = own.filter((x) => !times.includes(x.time));
    const rows = times.map((time) => ({ sup, time, dose: own.find((x) => x.time === time) ?? spare.shift() ?? null }));
    return [...rows, ...spare.map((dose) => ({ sup, time: dose.time, dose }))];
  }).sort((a, b) => (order(a.time) < order(b.time) ? -1 : order(a.time) > order(b.time) ? 1 : a.sup.at - b.sup.at));
}

/** The part of the day of a time: 'morning' | 'noon' | 'evening' | 'bed', 'any' without one. @param {string} time */
export function partOf(time) {
  if (!time) return 'any';
  const min = Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  return DAY_PARTS.filter((p) => min >= p.from).at(-1)?.id ?? 'bed';
}

/** A day's doses by the part of the day, in its order. @param {{ time: string }[]} due @returns {{ part: string, doses: object[] }[]} */
export function byPart(due) {
  return [...DAY_PARTS.map((p) => p.id), 'any'].map((part) => ({ part, doses: due.filter((d) => partOf(d.time) === part) }))
    .filter((g) => g.doses.length);
}

const minutesOf = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
/** Until this hour the evening before still counts for the one-tap button; from this time on is the evening. */
export const NIGHT_UNTIL = Object.freeze({ hour: 3, evening: '18:00' });
/** How long before its time the button offers a dose (minutes): a day's first, and one after a dose that is answered. */
export const EARLY_MIN = Object.freeze({ first: 180, again: 60 });

/**
 * What one tap may take now, so that it never logs a dose twice or the wrong one: of each supplement only the latest dose
 * whose time has come (an earlier one that was missed stays missed), or the next a little early once those before it are
 * answered. Until three at night the evening before goes first, and the new day waits.
 * @param {object[]} list @param {object[]} doses @param {number} now
 * @returns {{ day: string, due: object[], next: object|null, later: object|null }} day: whose doses these are; next: the one
 *   to take now; later: the next to come
 */
export function doseNow(list, doses, now) {
  const d = new Date(now);
  const at = d.getHours() * 60 + d.getMinutes();
  const today = dayKey(now);
  if (d.getHours() < NIGHT_UNTIL.hour) {
    const day = shiftDay(today, -1);
    const due = dosesOn(list, doses, day);
    const next = due.find((x) => !x.dose && (!x.time || (x.time >= NIGHT_UNTIL.evening && !due.some((y) => y.sup.id === x.sup.id && y.time > x.time))));
    if (next) return { day, due, next, later: null };
  }
  const due = dosesOn(list, doses, today);
  const ofSame = (x) => due.filter((y) => y.sup.id === x.sup.id && y !== x);
  const ready = (x) => {
    if (d.getHours() < NIGHT_UNTIL.hour) return false;
    if (!x.time) return true;
    if (minutesOf(x.time) <= at) return !ofSame(x).some((y) => y.time > x.time && minutesOf(y.time) <= at);
    const before = ofSame(x).filter((y) => y.time && y.time < x.time);
    return minutesOf(x.time) - at <= (before.length ? EARLY_MIN.again : EARLY_MIN.first) && before.every((y) => y.dose);
  };
  const open = due.filter((x) => !x.dose);
  return { day: today, due, next: open.find(ready) ?? null, later: open.find((x) => x.time && minutesOf(x.time) > at) ?? null };
}

/** A day in numbers: { due, taken, skipped, open }. @param {{ dose: object|null }[]} due */
export function countDay(due) {
  const taken = due.filter((d) => d.dose && !d.dose.skipped).length;
  const skipped = due.filter((d) => d.dose?.skipped).length;
  return { due: due.length, taken, skipped, open: due.length - taken - skipped };
}

/**
 * How regular over some days, per supplement and per day. Today counts only the doses answered so far (the rest of the
 * day is still to come), and so does the day it was added (its morning may have been over). @param {object[]} list @param {object[]} doses @param {string[]} keys @param {string} today
 * @returns {{ bySup: { sup: object, due: number, taken: number }[], days: { key: string, due: number, taken: number }[],
 *   due: number, taken: number }} bySup: those due at least once
 */
export function regularity(list, doses, keys, today) {
  const buckets = new Map(keys.map((k) => [k, []]));
  for (const d of Array.isArray(doses) ? doses : []) buckets.get(d.day)?.push(d);
  const per = new Map();
  const days = keys.map((key) => {
    const due = dosesOn(list, buckets.get(key), key).filter((d) => d.dose || (key !== today && key !== dayKey(d.sup.at)));
    for (const d of due) {
      const s = per.get(d.sup.id) ?? { sup: d.sup, due: 0, taken: 0 };
      s.due += 1;
      if (d.dose && !d.dose.skipped) s.taken += 1;
      per.set(d.sup.id, s);
    }
    const { due: n, taken } = countDay(due);
    return { key, due: n, taken };
  });
  const sum = (f) => days.reduce((a, d) => a + d[f], 0);
  return { bySup: [...per.values()].sort((a, b) => a.sup.at - b.sup.at), days, due: sum('due'), taken: sum('taken') };
}

// ---- the pack -------------------------------------------------------------------------------------------------------

/** Pills counted less the doses taken since; under zero when more were taken than counted. */
const stockRaw = (sup, doses) => round2(sup.stock.n - sup.stock.per
  * (Array.isArray(doses) ? doses : []).filter((d) => d.sid === sup.id && !d.skipped && d.at > sup.stock.at).length);

/** Pills left: those counted, less the doses taken since. Null without a stock. @param {object} sup @param {object[]} doses */
export const stockLeft = (sup, doses) => (sup.stock ? Math.max(0, stockRaw(sup, doses)) : null);

/**
 * The stock with a new pack in it. The count keeps its time, so a dose taken back later still returns its pill; only a
 * count that had run under zero (or would pass the limit) starts anew. @param {object} sup @param {object[]} doses
 * @param {number} pack pills in it @param {number} now
 */
export function withPack(sup, doses, pack, now) {
  const raw = sup.stock ? stockRaw(sup, doses) : -1;
  if (raw >= 0 && sup.stock.n + pack <= SUPP_LIMITS.stock) return { ...sup.stock, n: round2(sup.stock.n + pack), pack };
  return { n: round2(Math.max(0, raw) + pack), at: now, per: sup.stock?.per ?? 1, pack };
}

/**
 * For how many days the pack still holds every dose, today counted while something is open today (0: it does not hold
 * the next one).
 * @returns {number|null} null: no stock, put aside, the plan ends first, or more than a year
 */
export function stockDays(sup, doses, today) {
  let left = stockLeft(sup, doses);
  if (left === null || sup.off) return null;
  const out = left < sup.stock.per;
  let openToday = 0;
  for (let i = 0, day = today; i <= 366; i += 1, day = shiftDay(day, 1)) {
    const open = i === 0 ? dosesOn([sup], doses, day).filter((d) => !d.dose).length : timesOn(sup, day).length;
    if (i === 0) openToday = open;
    left -= open * sup.stock.per;
    if (left < -1e-9) return out ? 0 : Math.max(1, openToday ? i : i - 1);
  }
  return null;
}

/** The supplements whose pack runs low within some days: { sup, left, days }, the shortest first. */
export function lowStock(list, doses, today, within) {
  return (Array.isArray(list) ? list : []).map((sup) => ({ sup, left: stockLeft(sup, doses), days: stockDays(sup, doses, today) }))
    .filter((x) => x.days !== null && x.days <= within).sort((a, b) => a.days - b.days);
}

// ---- what the list adds up to --------------------------------------------------------------------------------------

/**
 * What the list brings a day, per nutrient, as the average over a week (EFSA's levels are for a chronic daily intake, so
 * a weekly dose counts a seventh). Only names that mean one nutrient, in a weight (or IU of vitamin D), and no salt by its
 * name: 50 mg of zinc gluconate hold 7 mg of zinc.
 * @param {object[]} list @param {string} day the plan of this day @returns {Map<string, number>} in the nutrient's unit
 */
export function dailyAmounts(list, day) {
  const out = new Map();
  for (const sup of Array.isArray(list) ? list : []) {
    const plan = planOn(sup, day);
    if (plan.off || (sup.until && day > sup.until)) continue;
    const id = nutrientOf(sup.name);
    const one = id && !isSalt(sup.name) ? inNutrientUnit(id, sup.dose, sup.unit) : null;
    if (one === null) continue;
    out.set(id, (out.get(id) ?? 0) + one * Math.max(1, plan.times.length) * ((plan.days?.length ?? 7) / 7));
  }
  return out;
}

/**
 * The nutrients whose sum passes the level EFSA gives for adults; none under 18 (no adult comparison for a child).
 * @param {object[]} list @param {string} day @param {{ minor?: boolean }} [who]
 * @returns {{ id: string, amount: number, upper: number, unit: string, safe: boolean }[]}
 */
export function aboveUpper(list, day, { minor = false } = {}) {
  if (minor) return [];
  return [...dailyAmounts(list, day)].map(([id, amount]) => ({ id, amount: Math.round(amount * 10) / 10,
    upper: NUTRIENTS[id].upper, unit: NUTRIENTS[id].unit, safe: NUTRIENTS[id].safe === true }))
    .filter((x) => x.upper !== null && x.amount > x.upper);
}

/** Whether a reminder already rings whenever another one would. */
const covers = (a, b) => a.time === b.time && (!a.until || (b.until !== null && b.until <= a.until))
  && (!a.days || (b.days !== null && b.days.every((d) => a.days.includes(d))));

/**
 * The reminders' slots: one per time, weekdays and end; a dose without a time at 08:00. A slot another one covers goes
 * into it (its event says no name, so one is enough). @param {object[]} list @param {string} today
 */
export function reminderSlots(list, today) {
  const out = new Map();
  for (const sup of Array.isArray(list) ? list : []) {
    if (sup.off || (sup.until && sup.until < today)) continue;
    for (const time of sup.times.length ? sup.times : [DAY_PARTS[0].time]) {
      const key = JSON.stringify([time, sup.days, sup.until]);
      const slot = out.get(key) ?? { time, days: sup.days, until: sup.until, names: [] };
      slot.names.push(sup.name);
      out.set(key, slot);
    }
  }
  const all = [...out.values()];
  return all.filter((x) => !all.some((y) => y !== x && covers(y, x))).map((x) => ({ ...x,
    names: all.filter((y) => covers(x, y)).flatMap((y) => y.names) })).sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0));
}

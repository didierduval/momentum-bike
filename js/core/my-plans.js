// My plans (2.4.1; UX_SPEC §7.46, §9.35, CONTRACT_CHANGES §1.8, §4.9): the rider's own plans, kept in kv 'library'
// `plans` (≤ 20). A plan has a name, an on/off switch (`paused`) and entries (≤ 30); an entry is WHAT — a strength
// workout (built-in or your own), a ride goal or a bike workout (settings.validateWeekItem) — and WHEN, a repeat rule
// as a calendar's custom recurrence: a start day, once or every N days / weeks (on chosen weekdays) / months (on the
// start's date, or on its "first Friday") / years, ending never, on a day or after N times. Up next reads every active
// plan: today's first item not done yet, else the next planned day (up to a year ahead), else one gentle suggestion
// (Core 10 from Thursday when the week has no strength day), else an invitation to make a plan. A missed day moves
// nothing; 4.18.0: on a free day what stayed undone in the last two is there to start once more (`open`). A workout deleted later just drops out; without the bike, ride and bike-workout entries drop out. 2.4.0's
// My week (settings.goals.week) becomes a plan named "My week" once (weekToPlan). Days are 'YYYY-MM-DD' calendar
// days; the rules count them as UTC day numbers (no clock, no time zone), and today is the local day of `now`.
// Pure: no DOM, no storage, no clock, no copy.

import { counted, dayKeyOf, handSport, isCountedWorkout, isHand, isOutdoor, isRide, strengthDayKeys } from './activity.js';
import { styleOfWorkout } from './exercises.js';   // 4.19.0: strength by hand answers a strength workout, never yoga
import { workoutSec } from './workouts.js';
import { OPTIONS, validateWeekItem } from './settings.js';
import { oneMoreRound } from './strength.js';   // 2.9.0: a ready-made plan's later weeks

/** Caps and ranges. */
export const MY_PLAN_LIMITS = Object.freeze({
  plans: 20, entries: 30, nameLength: 40,
  every: Object.freeze({ min: 1, max: 99 }),
  count: Object.freeze({ min: 1, max: 999 }),
  ahead: 366,                 // Up next looks this many days ahead
  more: 3,                    // 2.9.0: an entry's extra rounds (strength only)
  open: 2,                    // 4.18.0: a free day offers what was planned up to this many days ago
  years: Object.freeze({ min: 2000, max: 2100 }),
});

/** How often an entry repeats. */
export const FREQS = Object.freeze(['once', 'day', 'week', 'month', 'year']);

/** How a repeat ends. */
export const ENDS = Object.freeze(['never', 'on', 'after']);

/** Weekday codes, Monday first (as goals.reminders.days). */
export const DAY_CODES = OPTIONS.reminderDays;

/** The suggestion when nothing is planned and no strength workout has been done by Thursday. */
export const SUGGESTION_ID = 'st-core-10';

/** Monday 0 … Sunday 6: the suggestion comes from Thursday on. */
export const SUGGEST_FROM_DAY = 3;

/** The ride goals the entry sheet offers, in minutes. */
export const RIDE_MINUTES = Object.freeze([15, 20, 30, 45, 60, 90]);

/** A ride or a bike workout is done at 90 % of its time (as a plan's ride, PLAN_RULES.donePct). */
export const DONE_PCT = 0.9;

export const PLAN_ID_RE = /^mp-[a-z0-9][a-z0-9-]{0,36}$/;
const ENTRY_ID_RE = /^e[a-z0-9]{1,12}$/;
const KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86400000;
const BIDI_RE = /[‎‏‪-‮⁦-⁩]/g;

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const pad2 = (n) => String(n).padStart(2, '0');
const intIn = (v, { min, max }) => (isNum(v) && Number.isInteger(v) && v >= min && v <= max ? v : null);

// ---- days ---------------------------------------------------------------------------------------------------------

/**
 * A day key's day number (days since 1970-01-01), null for anything that is no real day of 2000–2100.
 * @param {unknown} key 'YYYY-MM-DD'
 * @returns {number|null}
 */
export function dayNum(key) {
  const m = typeof key === 'string' ? KEY_RE.exec(key) : null;
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (y < MY_PLAN_LIMITS.years.min || y > MY_PLAN_LIMITS.years.max) return null;
  const ms = Date.UTC(y, mo - 1, d);
  const back = new Date(ms);
  return back.getUTCMonth() === mo - 1 && back.getUTCDate() === d ? ms / DAY_MS : null;
}

/** The day key of a day number. @param {number} n */
export function keyOfNum(n) {
  const d = new Date(n * DAY_MS);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

/** Monday 0 … Sunday 6 of a day number (1970-01-01 was a Thursday). */
const wdOf = (n) => (((n + 3) % 7) + 7) % 7;

/** The weekday of a day key, Monday 0; null for no day. @param {string} key */
export function weekdayOfKey(key) {
  const n = dayNum(key);
  return n === null ? null : wdOf(n);
}

/** The local weekday of a time, Monday 0 … Sunday 6; null without a time. @param {number} ms */
export function weekdayOf(ms) {
  return isNum(ms) ? (new Date(ms).getDay() + 6) % 7 : null;
}

/** Local Monday 00:00 of the week holding `ms` (calendar days: DST-safe). @param {number} ms */
export function mondayOf(ms) {
  if (!isNum(ms)) return null;
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - weekdayOf(ms)).getTime();
}

/** Add `n` days to a day key. @param {string} key @param {number} n */
export function addDays(key, n) {
  const d = dayNum(key);
  return d === null ? null : keyOfNum(d + n);
}

const ymdOf = (n) => {
  const d = new Date(n * DAY_MS);
  return [d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()];
};

/** Which of its weekday in the month a day is: 1 for days 1–7, 2 for 8–14 … 5. */
export const nthOfMonth = (key) => {
  const n = dayNum(key);
  return n === null ? null : Math.ceil(ymdOf(n)[2] / 7);
};

// ---- rules ----------------------------------------------------------------------------------------------------------

/**
 * @typedef {{ start: string, freq: 'once'|'day'|'week'|'month'|'year', every: number, days: string[],
 *   monthBy: 'date'|'weekday', end: 'never'|'on'|'after', until: string|null, count: number|null }} Rule
 */

/**
 * Validate a repeat rule: a real start day (else null: no rule); `freq` one of FREQS ('once' otherwise); `every`
 * 1–99 (1 otherwise); `days` weekday codes for a weekly rule, Monday first, at least the start's weekday ([] for the
 * others); `monthBy` 'weekday' ("the first Friday") or 'date' ("day 5", the default; a month without that day is
 * skipped, as a calendar does); `end` 'on' with an `until` day not before the start, 'after' with a `count` of 1–999,
 * else 'never' (a one-off never has an end). Never throws.
 * @param {unknown} raw
 * @returns {Rule|null}
 */
export function validateRule(raw) {
  if (!isObj(raw)) return null;
  const s = dayNum(raw.start);
  if (s === null) return null;
  const freq = FREQS.includes(raw.freq) ? raw.freq : 'once';
  const every = intIn(raw.every, MY_PLAN_LIMITS.every) ?? 1;
  let days = [];
  if (freq === 'week') {
    const chosen = new Set(Array.isArray(raw.days) ? raw.days : []);
    days = DAY_CODES.filter((c) => chosen.has(c));
    if (!days.length) days = [DAY_CODES[wdOf(s)]];
  }
  const monthBy = freq === 'month' && raw.monthBy === 'weekday' ? 'weekday' : 'date';
  let end = freq !== 'once' && ENDS.includes(raw.end) ? raw.end : 'never';
  let until = null;
  let count = null;
  if (end === 'on') {
    const u = dayNum(raw.until);
    if (u === null || u < s) end = 'never';
    else until = raw.until;
  }
  if (end === 'after') {
    count = intIn(raw.count, MY_PLAN_LIMITS.count);
    if (count === null) end = 'never';
  }
  return { start: raw.start, freq, every, days, monthBy, end, until, count };
}

/** Whether day number `n` (not before the start `s`) is one of the rule's days, the end left aside. */
function matches(rule, n, s) {
  switch (rule.freq) {
    case 'once': return n === s;
    case 'day': return (n - s) % rule.every === 0;
    case 'week': {
      if (!rule.days.includes(DAY_CODES[wdOf(n)])) return false;
      const weeks = Math.round(((n - wdOf(n)) - (s - wdOf(s))) / 7);
      return weeks % rule.every === 0;
    }
    case 'month': {
      const [y, m, d] = ymdOf(n);
      const [ys, ms, ds] = ymdOf(s);
      const months = (y - ys) * 12 + (m - ms);
      if (months % rule.every !== 0) return false;
      if (rule.monthBy === 'weekday') return wdOf(n) === wdOf(s) && Math.ceil(d / 7) === Math.ceil(ds / 7);
      return d === ds;
    }
    case 'year': {
      const [y, m, d] = ymdOf(n);
      const [ys, ms, ds] = ymdOf(s);
      return (y - ys) % rule.every === 0 && m === ms && d === ds;
    }
    default: return false;
  }
}

/**
 * The days a rule falls on from `fromKey` to `toKey` (both included), at most `limit` of them, in order. A rule that
 * ends after N times counts its days from its start.
 * @param {Rule} rule validateRule()
 * @param {string} fromKey
 * @param {string} toKey
 * @param {{ limit?: number }} [opts]
 * @returns {string[]}
 */
export function ruleDays(rule, fromKey, toKey, { limit = Infinity } = {}) {
  const r = validateRule(rule);
  const from = dayNum(fromKey);
  const to = dayNum(toKey);
  if (!r || from === null || to === null || to < from) return [];
  const s = dayNum(r.start);
  const last = r.end === 'on' ? Math.min(to, dayNum(r.until)) : to;
  const out = [];
  let seen = 0;
  for (let n = r.end === 'after' ? s : Math.max(s, from); n <= last && out.length < limit; n += 1) {
    if (!matches(r, n, s)) continue;
    seen += 1;
    if (r.end === 'after' && seen > r.count) break;
    if (n >= from) out.push(keyOfNum(n));
    if (r.freq === 'once') break;
  }
  return out;
}

/** Whether a rule falls on a day. @param {Rule} rule @param {string} key */
export function occursOn(rule, key) {
  return ruleDays(rule, key, key, { limit: 1 }).length > 0;
}

// ---- plans ----------------------------------------------------------------------------------------------------------

/**
 * @typedef {{ type: 'strength'|'bike', id: string }|{ type: 'ride', sec: number }} WeekItem
 * @typedef {{ id: string, what: WeekItem, rule: Rule, more?: number }} Entry  more (2.9.0): a strength workout's extra
 *   rounds (1–3; oneMoreRound), as a ready-made plan's later weeks have them
 * @typedef {{ id: string, name: string, paused: boolean, entries: Entry[], createdAt: number|null,
 *   updatedAt: number|null }} MyPlan
 */

/** A name as a plan keeps it: controls and bidi overrides stripped, spaces collapsed, ≤ 40 characters. */
export function cleanPlanName(v) {
  if (typeof v !== 'string') return '';
  const s = v.replace(BIDI_RE, '').replace(/[\u0000-\u001F\u007F-\u009F]/g, ' ').replace(/\s+/g, ' ').trim();
  return Array.from(s).slice(0, MY_PLAN_LIMITS.nameLength).join('').trim();
}

/**
 * `name` cleaned, with " 2", " 3" … added while another plan has it (compared without case).
 * @param {string} name
 * @param {Iterable<string>} taken
 */
export function uniquePlanName(name, taken = []) {
  const used = new Set([...taken].map((n) => cleanPlanName(n).toLowerCase()));
  const base = cleanPlanName(name);
  if (!used.has(base.toLowerCase())) return base;
  for (let n = 2; n < 1000; n += 1) {
    const suffix = ` ${n}`;
    const c = `${Array.from(base).slice(0, MY_PLAN_LIMITS.nameLength - suffix.length).join('').trimEnd()}${suffix}`;
    if (!used.has(c.toLowerCase())) return c;
  }
  return base;
}

/**
 * Validate one plan (kv 'library'.plans): an 'mp-…' id (else null), its name, `paused`, its entries — each with an
 * 'e…' id seen once, a valid WHAT and a valid rule, at most 30 (others dropped) — and its times. Never throws.
 * @param {unknown} raw
 * @returns {MyPlan|null}
 */
export function validatePlan(raw) {
  try {
    if (!isObj(raw) || typeof raw.id !== 'string' || !PLAN_ID_RE.test(raw.id)) return null;
    const entries = [];
    const seen = new Set();
    for (const e of Array.isArray(raw.entries) ? raw.entries.slice(0, 4 * MY_PLAN_LIMITS.entries) : []) {
      if (entries.length >= MY_PLAN_LIMITS.entries) break;
      if (!isObj(e) || typeof e.id !== 'string' || !ENTRY_ID_RE.test(e.id) || seen.has(e.id)) continue;
      const what = validateWeekItem(e.what);
      const rule = validateRule(e.rule);
      if (!what || !rule) continue;
      seen.add(e.id);
      const more = what.type === 'strength' ? intIn(e.more, { min: 1, max: MY_PLAN_LIMITS.more }) : null;
      entries.push(more ? { id: e.id, what, rule, more } : { id: e.id, what, rule });
    }
    const time = (v) => (isNum(v) && v > 0 ? v : null);
    return { id: raw.id, name: cleanPlanName(raw.name), paused: raw.paused === true, entries,
      createdAt: time(raw.createdAt), updatedAt: time(raw.updatedAt) };
  } catch {
    return null;
  }
}

/** A new plan id: 'mp-' + base-36 of `now`, unique among `taken`. */
export function newPlanId(now, taken = []) {
  const used = new Set(taken);
  const base = `mp-${Math.max(0, Math.floor(isNum(now) ? now : 0)).toString(36)}`;
  let id = base;
  for (let n = 2; used.has(id); n += 1) id = `${base}-${n}`;
  return id;
}

/** A new entry id, unique in the plan: 'e1', 'e2' … */
export function newEntryId(entries = []) {
  const used = new Set((Array.isArray(entries) ? entries : []).map((e) => e?.id));
  let n = 1;
  while (used.has(`e${n}`)) n += 1;
  return `e${n}`;
}

/**
 * A new, empty plan.
 * @param {{ now: number, name: string, taken?: string[], names?: string[] }} opts taken: the plans' ids; names:
 *   their names (a new one never repeats one)
 * @returns {MyPlan}
 */
export function newPlan({ now, name, taken = [], names = [] }) {
  return { id: newPlanId(now, taken), name: uniquePlanName(name, names) || 'Plan', paused: false, entries: [],
    createdAt: now, updatedAt: now };
}

/**
 * A copy of a plan: a new id, the name given (made unique), the same entries, switched on.
 * @param {MyPlan} plan
 * @param {{ now: number, name: string, taken?: string[], names?: string[] }} opts
 * @returns {MyPlan|null}
 */
export function duplicatePlan(plan, { now, name, taken = [], names = [] }) {
  const p = validatePlan(plan);
  if (!p) return null;
  return { ...newPlan({ now, name, taken, names }), entries: structuredClone(p.entries) };
}

/**
 * The plans list with one plan put in (replacing the one of its id, else first), validated; unchanged when the
 * list is full and the plan is new.
 * @param {unknown[]} list kv 'library'.plans
 * @param {MyPlan} plan
 * @returns {{ list: MyPlan[], saved: boolean }}
 */
export function putPlan(list, plan) {
  const p = validatePlan(plan);
  const out = (Array.isArray(list) ? list : []).map(validatePlan).filter(Boolean);
  if (!p) return { list: out, saved: false };
  const i = out.findIndex((x) => x.id === p.id);
  if (i >= 0) out[i] = p;
  else if (out.length >= MY_PLAN_LIMITS.plans) return { list: out, saved: false };
  else out.unshift(p);
  return { list: out, saved: true };
}

/**
 * 2.4.0's My week as a plan: one weekly entry per different item, on the days it was planned, starting this week's
 * Monday (so today's item still shows). Null for an empty week.
 * @param {unknown} week settings.goals.week (seven days, Monday first)
 * @param {{ now: number, name: string, taken?: string[], names?: string[] }} opts
 * @returns {MyPlan|null}
 */
export function weekToPlan(week, { now, name, taken = [], names = [] }) {
  const days = Array.isArray(week) ? week.slice(0, 7) : [];
  const groups = new Map();
  days.forEach((raw, i) => {
    const item = validateWeekItem(raw);
    if (!item) return;
    const key = JSON.stringify(item);
    if (!groups.has(key)) groups.set(key, { what: item, days: [] });
    groups.get(key).days.push(DAY_CODES[i]);
  });
  if (!groups.size) return null;
  const start = dayKeyOf(mondayOf(now));
  const plan = newPlan({ now, name, taken, names });
  plan.entries = [...groups.values()].map((g, i) => ({ id: `e${i + 1}`, what: g.what,
    rule: validateRule({ start, freq: 'week', every: 1, days: g.days }) }));
  return validatePlan(plan);
}

// ---- items, done ----------------------------------------------------------------------------------------------------

/**
 * @typedef {{
 *   strength?: (id: string) => object|null,   // a strength workout by id: the built-in ones and your own
 *   bike?: (id: string) => object|null,       // a bike workout by id: the library's and your own
 *   session?: (id: string) => object|null,    // 2.4.3: a session by id (kv 'library'.combos)
 *   outdoor?: (id: string) => object|null,    // 3.1: an outdoor workout by id (yours, then the ready-made ones)
 *   bikeOn?: boolean,                         // settings.activities.bike !== false
 * }} Lookups
 * @typedef {WeekItem & { workout: object|null }} LiveItem  an item that still stands, with its workout (null for a ride)
 */

/**
 * One item as it stands now: null when its workout is gone, or it needs the bike and the rider has none.
 * @param {WeekItem|null} item
 * @param {Lookups} lookups
 * @param {number|null} [more] 2.9.0: the entry's extra rounds (a strength workout: oneMoreRound, `more` kept on it)
 * @returns {LiveItem|null}
 */
export function liveItem(item, { strength, bike, session, outdoor, bikeOn = true } = {}, more = null) {
  if (!isObj(item)) return null;
  if (item.type === 'strength') {
    const w = typeof strength === 'function' ? strength(item.id) : null;
    if (!w) return null;
    const n = intIn(more, { min: 1, max: MY_PLAN_LIMITS.more });
    return n ? { type: 'strength', id: item.id, workout: oneMoreRound(w, n), more: n }
      : { type: 'strength', id: item.id, workout: w };
  }
  if (item.type === 'session') {   // 2.4.3: a session (its `workout` is the session); with a bike part, needs the bike
    const c = typeof session === 'function' ? session(item.id) : null;
    if (!isObj(c) || !Array.isArray(c.parts) || !c.parts.length) return null;
    // 2.16.0: a walk, run or ride outside never needs the bike
    if (!bikeOn && c.parts.some((p) => p?.type !== 'strength' && p?.type !== 'outdoor')) return null;
    return { type: 'session', id: item.id, workout: c };
  }
  if (item.type === 'outdoor') {   // 3.1: an outdoor workout never needs the bike
    const w = typeof outdoor === 'function' ? outdoor(item.id) : null;
    return w ? { type: 'outdoor', id: item.id, workout: w } : null;
  }
  if (!bikeOn) return null;
  if (item.type === 'ride') return isNum(item.sec) && item.sec > 0 ? { type: 'ride', sec: item.sec, workout: null } : null;
  if (item.type === 'bike') {
    const w = typeof bike === 'function' ? bike(item.id) : null;
    return w ? { type: 'bike', id: item.id, workout: w } : null;
  }
  return null;
}

/**
 * 4.19.0 (D84, UX §7.46): whether an activity added by hand answers a planned item, by its sport alone and however
 * long it was: a ride answers a planned ride, a bike workout and an outdoor workout that is a ride; a walk or a run an
 * outdoor workout of that sport; strength a workout that is strength (never stretching, yoga or Pilates). A swim,
 * football and "other" answer nothing, and nothing by hand answers a session. Any other record: false.
 * @param {LiveItem|null} item
 * @param {unknown} r a record
 * @returns {boolean}
 */
export function handAnswers(item, r) {
  const sport = handSport(r);
  if (!sport || !isObj(item)) return false;
  switch (item.type) {
    case 'ride': case 'bike': return sport === 'ride';
    case 'outdoor': return (sport === 'ride' || sport === 'walk' || sport === 'run') && item.workout?.sport === sport;
    case 'strength': return sport === 'strength' && styleOfWorkout(item.workout) === 'strength';
    default: return false;
  }
}

/**
 * Whether an item was done on the local day of `now`: a strength workout by a counted workout of that id (≥ 3 done
 * sets, not a demo); a ride goal by rides adding up to 90 % of its time; a bike workout by a ride with that workout as
 * its goal and 90 % of its time ridden; 4.19.0: any of them by an activity added by hand that day (handAnswers).
 * Records started after `now` are left out.
 * @param {LiveItem|null} item
 * @param {readonly object[]} records
 * @param {number} now
 */
export function itemDone(item, records, now) {
  if (!item || !isNum(now)) return false;
  const day = dayKeyOf(now);
  const today = (Array.isArray(records) ? records : [])
    .filter((r) => counted(r) && r.startedAt <= now && dayKeyOf(r.startedAt) === day);
  if (today.some((r) => handAnswers(item, r))) return true;
  const moving = (r) => (isNum(r.summary?.movingSec) && r.summary.movingSec > 0 ? r.summary.movingSec : 0);
  if (item.type === 'strength') return today.some((r) => isCountedWorkout(r) && r.strength?.workout?.id === item.id);
  // 3.1: an outdoor workout by a walk, run or ride outside that followed it
  if (item.type === 'outdoor') return today.some((r) => r.kind === 'outdoor' && r.outdoor?.workout?.id === item.id);
  if (item.type === 'ride') return today.filter(isRide).reduce((sum, r) => sum + moving(r), 0) + 1e-6 >= item.sec * DONE_PCT;
  if (item.type === 'bike') {
    return today.some((r) => {
      if (!isRide(r) || r.goal?.type !== 'workout' || r.goal.workout?.id !== item.id) return false;
      const total = workoutSec(r.goal.workout);
      return !(total > 0) || moving(r) + 1e-6 >= total * DONE_PCT;
    });
  }
  if (item.type === 'session') {   // 2.4.3: one run of that session with every part saved today
    const runs = new Map();
    for (const r of today) {
      const c = r.combo;
      if (!isObj(c) || c.sid !== item.id || typeof c.id !== 'string' || !Number.isInteger(c.count)) continue;
      if (!runs.has(c.id)) runs.set(c.id, { count: c.count, parts: new Set() });
      runs.get(c.id).parts.add(c.index);
    }
    return [...runs.values()].some((run) => run.count > 0 && run.parts.size >= run.count);
  }
  return false;
}

/** Whether the week holding `now` has a strength day so far (activity.strengthDayKeys). */
export function strengthThisWeek(records, now, { patternOf } = {}) {
  const from = mondayOf(now);
  if (from === null) return false;
  const inWeek = (Array.isArray(records) ? records : []).filter((r) => isNum(r?.startedAt) && r.startedAt >= from);
  return strengthDayKeys(inWeek, patternOf ? { now, patternOf } : { now }).size > 0;
}

/** The active plans of a list, validated. */
const activePlans = (plans) => (Array.isArray(plans) ? plans : []).map(validatePlan).filter((p) => p && !p.paused);

/**
 * What the plans hold on one day, in plan order then entry order: [{ plan, entry, item }] (items that still stand).
 * @param {unknown[]} plans kv 'library'.plans
 * @param {string} key
 * @param {Lookups} lookups
 * @param {{ all?: boolean }} [opts] all: paused plans too
 */
export function itemsOn(plans, key, lookups, { all = false } = {}) {
  const list = all ? (Array.isArray(plans) ? plans : []).map(validatePlan).filter(Boolean) : activePlans(plans);
  const out = [];
  for (const plan of list) {
    for (const entry of plan.entries) {
      if (!occursOn(entry.rule, key)) continue;
      const item = liveItem(entry.what, lookups, entry.more);
      if (item) out.push({ plan, entry, item });
    }
  }
  return out;
}

/**
 * A plan's coming days from `fromKey`, up to a year ahead: [{ key, entry, item }] in day order, at most `limit`.
 * @param {MyPlan} plan
 * @param {string} fromKey
 * @param {Lookups} lookups
 * @param {{ limit?: number }} [opts]
 */
export function comingUp(plan, fromKey, lookups, { limit = 7 } = {}) {
  const p = validatePlan(plan);
  const to = addDays(fromKey, MY_PLAN_LIMITS.ahead);
  if (!p || !to) return [];
  const out = [];
  p.entries.forEach((entry, order) => {
    const item = liveItem(entry.what, lookups, entry.more);
    if (!item) return;
    for (const key of ruleDays(entry.rule, fromKey, to, { limit })) out.push({ key, order, entry, item });
  });
  out.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : a.order - b.order));
  return out.slice(0, limit).map(({ key, entry, item }) => ({ key, entry, item }));
}

/**
 * 4.18.0: whether a record answers a planned item, however little of it was done (who began it is not asked again): a
 * strength or outdoor workout by its id, a bike workout by a ride with it as its goal, a session by any part of it, a
 * planned ride by any ride, outside too. 4.19.0: an activity added by hand by its sport (handAnswers).
 */
function answers(item, r) {
  if (isHand(r)) return handAnswers(item, r);
  switch (item.type) {
    case 'strength': return r.strength?.workout?.id === item.id;
    case 'outdoor': return r.outdoor?.workout?.id === item.id;
    case 'bike': return isRide(r) && r.goal?.type === 'workout' && r.goal.workout?.id === item.id;
    case 'session': return r.combo?.sid === item.id;
    case 'ride': return isRide(r) || (isOutdoor(r) && r.outdoor?.sport === 'ride');
    default: return false;
  }
}

/**
 * 4.18.0 (UX §7.46): on a day with nothing planned and nothing done yet, what was planned yesterday, else the day
 * before, and not done since: the first such item, as { key, plan, entry, item }, else null. Done the day before its
 * day counts too, unless that activity belongs to that day's own plan. Left out: what is planned for tomorrow anyway,
 * and a plan changed after that day (its past days may never have been planned). Nothing is stored: it goes by itself.
 * 4.19.0: an activity added by hand goes by its sport, so it belongs to whatever its own day had planned for it.
 */
function openItem(plans, records, now, lookups) {
  const today = dayKeyOf(now);
  const past = (Array.isArray(records) ? records : []).filter((r) => counted(r) && r.startedAt <= now)
    .map((r) => ({ r, key: dayKeyOf(r.startedAt) }));
  if (past.some((x) => x.key === today)) return null;
  const tomorrow = new Set(itemsOn(plans, addDays(today, 1), lookups).map((x) => itemValue(x.entry.what)));
  for (let back = 1; back <= MY_PLAN_LIMITS.open; back += 1) {
    const key = addDays(today, -back);
    const early = addDays(key, -1);
    const before = itemsOn(plans, early, lookups);
    for (const x of itemsOn(plans, key, lookups)) {
      const value = itemValue(x.entry.what);
      if (tomorrow.has(value) || (x.plan.updatedAt !== null && dayKeyOf(x.plan.updatedAt) > key)) continue;
      // any ride does a planned ride, so the day before's goes to whatever it did there; so does one added by hand
      const own = x.item.type === 'ride' ? before : before.filter((b) => itemValue(b.entry.what) === value);
      const done = past.some(({ r, key: on }) => answers(x.item, r)
        && (on >= key || (on === early && !(isHand(r) ? before : own).some((b) => answers(b.item, r)))));
      if (!done) return { key, ...x };
    }
  }
  return null;
}

/**
 * @typedef {{ key: string, plan: MyPlan, entry: Entry, item: LiveItem }} OpenItem  4.18.0: see openItem()
 * @typedef {{ kind: 'today', day: number, key: string, plan: MyPlan, entry: Entry, item: LiveItem, more: number,
 *       open: null }
 *   | { kind: 'next', day: number, key: string, ahead: number, plan: MyPlan, entry: Entry, item: LiveItem,
 *       doneToday: boolean, open: OpenItem|null }
 *   | { kind: 'suggest', day: number, item: LiveItem, open: OpenItem|null }
 *   | { kind: 'plan', day: number, open: OpenItem|null }
 *   | { kind: 'none' }} UpNext  day: the weekday shown (Monday 0); ahead: days from today (1–366); more: today's
 *   other items not done yet
 */

/**
 * What Up next shows (UX §7.46): today's first item (across the active plans) not done yet; else the next planned
 * day up to a year ahead (`doneToday` when today had items, all done); with nothing planned, Core 10 from Thursday on
 * when the week has no strength day yet; else 'plan' (an invitation to make a plan). 4.18.0: `open` beside it, for the
 * card only: the widgets and their words read `kind` and keep to the plan's own days.
 * @param {{ plans: unknown[], records: readonly object[], now: number, lookups: Lookups, patternOf?: Function }} input
 * @returns {UpNext}
 */
export function upNext({ plans, records, now, lookups = {}, patternOf } = {}) {
  const day = weekdayOf(now);
  const today = isNum(now) ? dayKeyOf(now) : null;
  if (day === null || dayNum(today) === null) return { kind: 'none' };
  const todays = itemsOn(plans, today, lookups);
  const seen = new Set();   // the same workout or ride in two plans is one thing to do
  const left = todays.filter((x) => {
    const key = itemValue(x.entry.what);
    if (seen.has(key)) return false;
    seen.add(key);
    return !itemDone(x.item, records, now);
  });
  if (left.length) return { kind: 'today', day, key: today, ...left[0], more: left.length - 1, open: null };
  const open = todays.length ? null : openItem(plans, records, now, lookups);
  const from = addDays(today, 1);
  const to = addDays(today, MY_PLAN_LIMITS.ahead);
  let best = null;
  for (const plan of activePlans(plans)) {
    for (const entry of plan.entries) {
      const item = liveItem(entry.what, lookups, entry.more);
      const key = item ? ruleDays(entry.rule, from, to, { limit: 1 })[0] : null;
      if (key && (!best || key < best.key)) best = { key, plan, entry, item };
    }
  }
  if (best) {
    return { kind: 'next', day: weekdayOfKey(best.key), key: best.key, ahead: dayNum(best.key) - dayNum(today),
      plan: best.plan, entry: best.entry, item: best.item, doneToday: todays.length > 0, open };
  }
  if (day >= SUGGEST_FROM_DAY && !strengthThisWeek(records, now, { patternOf })) {
    const item = liveItem({ type: 'strength', id: SUGGESTION_ID }, lookups);
    if (item) return { kind: 'suggest', day, item, open };
  }
  return { kind: 'plan', day, open };
}

// ---- the entry sheet's values -------------------------------------------------------------------------------------

/** A WHAT as one string (the sheet's select values): 's:<id>', 'b:<id>', 'r:<sec>', 'c:<id>' (2.4.3 a session),
 * 'o:<id>' (3.1 an outdoor workout). */
export function itemValue(item) {
  if (!isObj(item)) return '';
  if (item.type === 'strength') return `s:${item.id}`;
  if (item.type === 'outdoor') return `o:${item.id}`;
  if (item.type === 'session') return `c:${item.id}`;
  if (item.type === 'bike') return `b:${item.id}`;
  if (item.type === 'ride' && isNum(item.sec)) return `r:${item.sec}`;
  return '';
}

/**
 * 4.17.0: what stops working when a workout is deleted: your sessions, plans and training plans it is in, each once.
 * @param {object|null|undefined} lib the library @param {'strength'|'bike'|'outdoor'} type @param {string} id
 * @returns {{ kind: 'combo'|'myplan'|'tp', name: string }[]} kind: the copy keys' prefix, for one without a name
 */
export function usedIn(lib, type, id) {
  const listOf = (v) => (Array.isArray(v) ? v : []);
  const is = (x) => x?.type === type && (type === 'outdoor' ? x.wid ?? x.id : x.id) === id;
  const of = (kind, items, has) => listOf(items).filter(has).map((x) => ({ kind, name: x.name ?? '' }));
  return [
    ...of('combo', lib?.combos, (c) => listOf(c?.parts).some(is)),
    ...of('myplan', lib?.plans, (p) => listOf(p?.entries).some((e) => is(e?.what))),
    ...(type === 'bike' ? of('tp', lib?.rideplans, (p) => listOf(p?.weeks).some((w) => listOf(w).some((r) => r?.kind === 'mine' && r.id === id))) : []),
  ];
}

/** The WHAT of a select value (itemValue's inverse), validated; null for '' or anything else. */
export function itemOfValue(value) {
  const m = /^([sbrco]):(.+)$/.exec(typeof value === 'string' ? value : '');
  if (!m) return null;
  if (m[1] === 's') return validateWeekItem({ type: 'strength', id: m[2] });
  if (m[1] === 'o') return validateWeekItem({ type: 'outdoor', id: m[2] });
  if (m[1] === 'c') return validateWeekItem({ type: 'session', id: m[2] });
  if (m[1] === 'b') return validateWeekItem({ type: 'bike', id: m[2] });
  return validateWeekItem({ type: 'ride', sec: Number(m[2]) });
}

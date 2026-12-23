// Sessions (2.4.2; a "combo" in code; ARCHITECTURE §10 D45, UX_SPEC §7.47, §9.36, CONTRACT_CHANGES §1.9): bike and
// strength in one go — "Ride 30 min, then Core 10". A session is a name and its parts, kept in kv 'library' `combos`
// (≤ 20). A part is a WHAT as My plans has it (settings.validateWeekItem): a strength workout (built-in or your own),
// a ride of N minutes or a bike workout — stored by id, so a workout changed later runs as it is then, and one deleted
// later shows "Workout not found". A session holds up to 8 parts and starts with 2 or more, every workout still there,
// at most 4 hours estimated, and — without the bike (settings.activities.bike false) — no bike part ("Needs the bike").
// 2.16.0: a part can also be a walk, run or ride outside, `{ type: 'outdoor', sport, sec }` (a session's own kind of
// part, not a My plans WHAT): the rider starts it on #/outdoor, the GPS record it saves is the part; `sec` is the time
// planned (5 min to 4 h, by 5 min, as a ride goal), said when reached, never a stop.
// Running it: each part is saved as its own record with `combo: { id, index, count, name }` (id 'run-…', the run's),
// so History shows the session once and activityCount counts it once; the cursor (js/train/run-cursor.js) is kept in
// kv 'activeCombo'. Also here: which saved record is the running part, the totals of "Session done", and History's
// grouping. Pure: no DOM, no storage, no clock, no copy.

import { isHand } from './activity.js';   // 4.19.0 (D84): an activity added by hand is never a part of a session
import { GOAL_LIMITS, validateWeekItem } from './settings.js';
import { cleanPlanName, uniquePlanName } from './my-plans.js';
import { estimateSec, validateStrengthWorkout } from './strength.js';
import { RIDE_AFTER, exerciseById, gatherStretches, stretchesAfter, styleOf } from './exercises.js';
import { workoutGoal, workoutSec } from './workouts.js';
import { SPORTS } from '../outdoor/geo.js';

/** Caps and ranges. */
export const COMBO_LIMITS = Object.freeze({
  combos: 20, parts: 8, minParts: 2, nameLength: 40,
  maxSec: 4 * 3600,          // a session lasts up to 4 hours (estimated)
  partSlackMs: 5000,         // a record started up to 5 s before its part began is still that part
  partStaleMs: 6 * 3600 * 1000,   // 4.17.1: one started more than 6 h after it is not (as a ride to resume, 6 h)
});

/** The ride lengths the part sheet offers, in minutes (a ride goal is 5 min or more, as everywhere). */
export const COMBO_RIDE_MINUTES = Object.freeze([5, 10, 15, 20, 30, 45, 60, 90]);

/** The kv key of the running session's cursor (per device, never backed up). */
export const COMBO_KV = 'activeCombo';

export const COMBO_ID_RE = /^cm-[a-z0-9][a-z0-9-]{0,36}$/;
const RUN_ID_RE = /^run-[0-9a-z]{1,12}$/;

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const pos = (v) => (isNum(v) && v > 0 ? v : 0);

/**
 * @typedef {import('./settings.js').WeekItem
 *   | { type: 'outdoor', sport: 'walk'|'run'|'ride', sec: number }} Part  { type: 'strength'|'bike', id } |
 *   { type: 'ride', sec } | 2.16.0 { type: 'outdoor', sport, sec }
 * @typedef {{ id: string, name: string, parts: Part[], createdAt: number|null, updatedAt: number|null }} Combo
 * @typedef {{
 *   strength?: (id: string) => object|null, bike?: (id: string) => object|null, bikeOn?: boolean,
 * }} Lookups  as js/core/my-plans.js's
 */

// ---- the session ----------------------------------------------------------------------------------------------------

/**
 * Validate an outdoor part (2.16.0): a sport of SPORTS and the time planned, rounded and kept within a ride goal's
 * range (5 min to 4 h, by 5 min); 3.1 (D47): `wid`, the outdoor workout it follows (an id; its sport is the part's);
 * null for anything else.
 * @param {unknown} x
 * @returns {{ type: 'outdoor', sport: 'walk'|'run'|'ride', sec: number, wid?: string }|null}
 */
export function validateOutdoorPart(x) {
  if (!isObj(x) || x.type !== 'outdoor' || !SPORTS.includes(x.sport) || !isNum(x.sec)) return null;
  const lim = GOAL_LIMITS.time;
  const sec = Math.round(Math.min(lim.max, Math.max(lim.min, x.sec)) / lim.step) * lim.step;
  const wid = typeof x.wid === 'string' && /^[a-z0-9][a-z0-9-]{0,39}$/.test(x.wid) ? x.wid : null;
  return wid ? { type: 'outdoor', sport: x.sport, sec, wid } : { type: 'outdoor', sport: x.sport, sec };
}

/**
 * Validate one part of a session: an outdoor part, else a WHAT of My plans that is not a session (no session inside
 * a session); null otherwise.
 * @param {unknown} x
 * @returns {Part|null}
 */
export function validatePart(x) {
  if (isObj(x) && x.type === 'outdoor') return validateOutdoorPart(x);
  const item = validateWeekItem(x);
  return item && item.type !== 'session' ? item : null;
}

/**
 * Validate one session (kv 'library'.combos): a 'cm-…' id (else null), its name (≤ 40 characters), its parts — each
 * a valid WHAT, at most 8 (later ones dropped) — and its times. Fewer than 2 parts is kept (the page saves as the
 * rider builds); it cannot start. Never throws.
 * @param {unknown} raw
 * @returns {Combo|null}
 */
export function validateCombo(raw) {
  try {
    if (!isObj(raw) || typeof raw.id !== 'string' || !COMBO_ID_RE.test(raw.id)) return null;
    const parts = [];
    for (const p of Array.isArray(raw.parts) ? raw.parts.slice(0, 4 * COMBO_LIMITS.parts) : []) {
      if (parts.length >= COMBO_LIMITS.parts) break;
      const item = validatePart(p);
      if (item) parts.push(item);
    }
    const time = (v) => (isNum(v) && v > 0 ? v : null);
    return { id: raw.id, name: cleanPlanName(raw.name), parts, createdAt: time(raw.createdAt),
      updatedAt: time(raw.updatedAt) };
  } catch {
    return null;
  }
}

/** A name as a session keeps it: controls and bidi overrides stripped, spaces collapsed, ≤ 40 characters. */
export const cleanComboName = cleanPlanName;

/** A new session id: 'cm-' + base-36 of `now`, unique among `taken`. */
export function newComboId(now, taken = []) {
  const used = new Set(taken);
  const base = `cm-${Math.max(0, Math.floor(isNum(now) ? now : 0)).toString(36)}`;
  let id = base;
  for (let n = 2; used.has(id); n += 1) id = `${base}-${n}`;
  return id;
}

/**
 * A new session, empty or with the parts given.
 * @param {{ now: number, name: string, parts?: Part[], taken?: string[], names?: string[] }} opts taken: the
 *   sessions' ids; names: their names (a new one never repeats one)
 * @returns {Combo}
 */
export function newCombo({ now, name, parts = [], taken = [], names = [] }) {
  return validateCombo({ id: newComboId(now, taken), name: uniquePlanName(name, names) || 'Session', parts,
    createdAt: now, updatedAt: now });
}

/**
 * A copy of a session: a new id, the name given (made unique), the same parts.
 * @param {Combo} combo
 * @param {{ now: number, name: string, taken?: string[], names?: string[] }} opts
 * @returns {Combo|null}
 */
export function duplicateCombo(combo, opts) {
  const c = validateCombo(combo);
  return c ? newCombo({ ...opts, parts: structuredClone(c.parts) }) : null;
}

/**
 * The sessions list with one session put in (replacing the one of its id, else first), validated; unchanged when
 * the list is full and the session is new.
 * @param {unknown[]} list kv 'library'.combos
 * @param {Combo} combo
 * @returns {{ list: Combo[], saved: boolean }}
 */
export function putCombo(list, combo) {
  const c = validateCombo(combo);
  const out = (Array.isArray(list) ? list : []).map(validateCombo).filter(Boolean);
  if (!c) return { list: out, saved: false };
  const i = out.findIndex((x) => x.id === c.id);
  if (i >= 0) out[i] = c;
  else if (out.length >= COMBO_LIMITS.combos) return { list: out, saved: false };
  else out.unshift(c);
  return { list: out, saved: true };
}

/**
 * A session with one part changed (2.17.0, the part sheet's Save and "Edit a copy"): part `index` becomes `part`
 * (validated; an index or a part that is not valid leaves the session as it was). `only`, when given, must be the
 * part now in that place (a part changed meanwhile is left alone).
 * @param {Combo} combo
 * @param {number} index
 * @param {Part} part
 * @param {{ only?: Part|null }} [opts]
 * @returns {{ combo: Combo, changed: boolean }}
 */
export function setPart(combo, index, part, { only = null } = {}) {
  const c = validateCombo(combo);
  const p = validatePart(part);
  if (!c || !p || !Number.isInteger(index) || index < 0 || index >= c.parts.length) return { combo: c ?? combo, changed: false };
  if (only && JSON.stringify(validatePart(only)) !== JSON.stringify(c.parts[index])) return { combo: c, changed: false };
  if (JSON.stringify(c.parts[index]) === JSON.stringify(p)) return { combo: c, changed: false };
  const parts = [...c.parts];
  parts[index] = p;
  return { combo: { ...c, parts }, changed: true };
}

/**
 * A part moved one place up (-1) or down (+1); the same list when it cannot move.
 * @param {Part[]} parts
 * @param {number} index
 * @param {-1|1} by
 * @returns {Part[]}
 */
export function movePart(parts, index, by) {
  const list = Array.isArray(parts) ? [...parts] : [];
  const to = index + by;
  if (!Number.isInteger(index) || index < 0 || index >= list.length || to < 0 || to >= list.length) return list;
  [list[index], list[to]] = [list[to], list[index]];
  return list;
}

// ---- parts as they stand now -----------------------------------------------------------------------------------------

/**
 * One part as it stands now: its workout (null for a ride or an outdoor part), what blocks it ('gone': its workout
 * was deleted; 'needsBike': a ride or bike workout without the bike) and its estimated seconds (null when blocked).
 * An outdoor part (2.16.0) never needs the bike; its estimate is the time planned.
 * @param {Part} part
 * @param {Lookups} lookups
 * @param {{ defaults?: object }} [opts] defaults: settings.strength (the estimate's get-ready and rests)
 * @returns {{ part: Part, kind: 'bike'|'strength'|'outdoor', workout: object|null, blocked: null|'gone'|'needsBike',
 *   sec: number|null }}
 */
export function livePart(part, { strength, bike, outdoor, bikeOn = true } = {}, { defaults = {} } = {}) {
  const p = validatePart(part);
  const kind = p?.type === 'strength' ? 'strength' : p?.type === 'outdoor' ? 'outdoor' : 'bike';
  if (!p) return { part, kind, workout: null, blocked: 'gone', sec: null };
  if (p.type === 'outdoor') {   // 3.1: with an outdoor workout, that workout (still there, else none: just go)
    const w = p.wid && typeof outdoor === 'function' ? outdoor(p.wid) : null;
    return { part: p, kind, workout: w ?? null, blocked: null, sec: p.sec };
  }
  if (p.type === 'strength') {
    const w = typeof strength === 'function' ? strength(p.id) : null;
    if (!w) return { part: p, kind, workout: null, blocked: 'gone', sec: null };
    let sec = 0;
    try {
      sec = pos(estimateSec(w, { defaults }));
    } catch {
      sec = 0;
    }
    return { part: p, kind, workout: w, blocked: null, sec };
  }
  if (!bikeOn) return { part: p, kind, workout: null, blocked: 'needsBike', sec: null };
  if (p.type === 'ride') return { part: p, kind, workout: null, blocked: null, sec: p.sec };
  const w = typeof bike === 'function' ? bike(p.id) : null;
  if (!w) return { part: p, kind, workout: null, blocked: 'gone', sec: null };
  return { part: p, kind, workout: w, blocked: null, sec: pos(workoutSec(w)) };
}

/**
 * A session's estimate and whether it can start: `sec` (the parts that stand, added up), `count`, and `why` — null
 * (it can start), 'needsBike' (a bike part without the bike), 'gone' (a workout no longer there), 'tooFew' (fewer
 * than 2 parts), 'tooLong' (more than 4 hours).
 * @param {Combo|null} combo
 * @param {Lookups} lookups
 * @param {{ defaults?: object }} [opts]
 * @returns {{ sec: number, count: number, why: null|'needsBike'|'gone'|'tooFew'|'tooLong', parts: object[] }}
 */
export function comboStatus(combo, lookups = {}, opts = {}) {
  const parts = (Array.isArray(combo?.parts) ? combo.parts : []).map((p) => livePart(p, lookups, opts));
  const sec = parts.reduce((sum, p) => sum + (p.sec ?? 0), 0);
  let why = null;
  if (parts.some((p) => p.blocked === 'needsBike')) why = 'needsBike';
  else if (parts.some((p) => p.blocked === 'gone')) why = 'gone';
  else if (parts.length < COMBO_LIMITS.minParts) why = 'tooFew';
  else if (sec > COMBO_LIMITS.maxSec) why = 'tooLong';
  return { sec, count: parts.length, why, parts };
}

// ---- stretch at the end (2.12.1) ----------------------------------------------------------------------------------

/** A strength workout's items, every block's. */
const itemsOf = (w) => (Array.isArray(w?.blocks) ? w.blocks.flatMap((b) => (Array.isArray(b?.items) ? b.items : [])) : []);
/** An item's exercise: the catalogue's, else the workout's own. */
const exOf = (it, w) => exerciseById(it?.ex) ?? (Array.isArray(w?.exercises) ? w.exercises.find((x) => x?.id === it?.ex) : null)
  ?? null;

/**
 * The stretches to suggest at the end of a session (2.12.1, "Add stretches at the end"): a ride or bike workout part
 * and (2.16.0) a walk, run or ride outside ask for exercises.RIDE_AFTER (legs, hips, lower back), a strength part for
 * what its exercises recommend (stretchesAfter), gathered legs first,
 * at most `max`. None when a strength part is mostly stretches already (the session stretches) or nothing asks.
 * @param {{ parts?: object[] }} status comboStatus()
 * @param {{ max?: number }} [opts]
 * @returns {string[]} stretch ids
 */
export function sessionStretches(status, { max = 8 } = {}) {
  const parts = Array.isArray(status?.parts) ? status.parts : [];
  const stretching = (w) => itemsOf(w).length > 0
    && itemsOf(w).filter((it) => exOf(it, w)?.pattern === 'stretch' && styleOf(exOf(it, w)) !== 'mobility').length * 2 >= itemsOf(w).length;   // 4.20: mobility moves warm up, they stretch nothing for long
  if (parts.some((p) => p?.kind === 'strength' && stretching(p.workout))) return [];
  const groups = parts.flatMap((p) => (p?.kind === 'strength'
    ? itemsOf(p.workout).map((it) => stretchesAfter(exOf(it, p.workout)))
    : p?.kind === 'bike' || p?.kind === 'outdoor' ? [RIDE_AFTER] : []));
  return gatherStretches(groups, { max });
}

/**
 * A strength workout of your own holding stretches (2.12.1): one circuit, each stretch at its usual hold (each side
 * for a one-sided one) or its reps, 0:10 between, easy; null when nothing valid is left.
 * @param {string[]} ids catalogue stretches
 * @param {{ id: string, name: string, note?: string, lang?: string }} opts
 * @returns {object|null} a StrengthWorkout (source 'custom')
 */
export function stretchWorkout(ids, { id, name, note = '', lang = 'en' } = {}) {
  const items = (Array.isArray(ids) ? ids : []).map((x) => exerciseById(x)).filter((x) => x?.pattern === 'stretch')
    .map((x) => ({ ex: x.id, mode: x.mode, reps: x.mode === 'reps' ? x.dose.reps : null,
      sec: x.mode === 'time' ? x.dose.sec : null, sets: 1, restSec: 10, load: null, perSide: x.perSide }));
  if (!items.length) return null;
  return validateStrengthWorkout({ id, name, note, lang, source: 'custom', intensity: 'easy',
    blocks: [{ kind: 'main', format: 'circuit', rounds: 1, roundRestSec: 0, items }], exercises: [] });
}

/**
 * The run definition of a session that can start (js/train/run-cursor.js startRun): a bike part's ride goal (a time
 * goal, or the bike workout's goal), a strength part's workout or (2.16.0) an outdoor part's sport and time, each with
 * its WHAT; null when it cannot start.
 * @param {Combo} combo
 * @param {Lookups} lookups
 * @param {{ defaults?: object }} [opts]
 * @returns {{ id: string, name: string, parts: object[] }|null}
 */
export function runDef(combo, lookups = {}, opts = {}) {
  const status = comboStatus(combo, lookups, opts);
  if (status.why) return null;
  const parts = status.parts.map((p) => {
    if (p.kind === 'strength') return { kind: 'strength', item: p.part, workout: p.workout };
    if (p.kind === 'outdoor') {
      return { kind: 'outdoor', item: p.part, workout: p.workout ?? null, sport: p.part.sport, sec: p.part.sec };
    }
    return { kind: 'bike', item: p.part, workout: p.workout,
      goal: p.part.type === 'ride' ? { type: 'time', value: p.part.sec, zone: null } : workoutGoal(p.workout) };
  });
  return { id: combo.id, name: combo.name, parts };
}

// ---- records of a run ----------------------------------------------------------------------------------------------

/** The record kind a part is saved as: a bike part a ride, a strength part a strength workout, an outdoor part
 * (2.16.0) an outdoor record (any of walk, run or ride: the rider may change it on the start page). */
const partMatches = (part, record) => {
  const kind = record?.kind ?? 'ride';
  if (part?.kind === 'strength') return kind === 'strength';
  if (part?.kind === 'outdoor') return kind === 'outdoor';
  return kind === 'ride';
};

/**
 * The `combo` field a record just finished gets when it is the running part: the cursor in phase 'part', the
 * record of the part's kind (a ride for a bike part, a strength workout for a strength part, an outdoor record for an
 * outdoor part), started once the part
 * began (5 s of slack). 4.17.1: at most 6 h after it began, and for a strength part only its own workout: a part begun
 * and left does not claim what is done days later. Null otherwise: a ride or workout done between parts stays outside the session.
 * @param {object|null} cursor the run cursor (kv 'activeCombo')
 * @param {object} record the record about to be saved
 * @returns {{ id: string, index: number, count: number, name: string }|null}
 */
export function partTag(cursor, record) {
  if (!isObj(cursor) || cursor.phase !== 'part' || !isObj(record) || !RUN_ID_RE.test(cursor.id ?? '')) return null;
  const part = cursor.def?.parts?.[cursor.index];
  if (!part || !partMatches(part, record)) return null;
  const from = isNum(cursor.partAt) ? cursor.partAt : cursor.startedAt;
  if (!isNum(record.startedAt) || (isNum(from) && record.startedAt < from - COMBO_LIMITS.partSlackMs)) return null;
  if (isNum(from) && record.startedAt > from + COMBO_LIMITS.partStaleMs) return null;
  const wid = part.kind === 'strength' ? part.workout?.id : null;
  if (wid && (record.strength?.workout?.id ?? wid) !== wid) return null;
  const name = typeof cursor.def?.name === 'string' ? cursor.def.name : '';
  const sid = typeof cursor.def?.id === 'string' && COMBO_ID_RE.test(cursor.def.id) ? cursor.def.id : null;
  return { id: cursor.id, index: cursor.index, count: cursor.count, name, ...(sid ? { sid } : {}) };
}

/**
 * Validate a record's `combo` field: `{ id: 'run-…', index, count, name, sid? }` (index < count ≤ 8; sid, 2.4.3: the
 * session's 'cm-…' id, which My plans checks a session entry by), else null.
 * @param {unknown} c
 */
export function validatePartLink(c) {
  if (!isObj(c) || typeof c.id !== 'string' || !RUN_ID_RE.test(c.id)) return null;
  if (!Number.isInteger(c.count) || c.count < 1 || c.count > COMBO_LIMITS.parts) return null;
  if (!Number.isInteger(c.index) || c.index < 0 || c.index >= c.count) return null;
  const out = { id: c.id, index: c.index, count: c.count, name: typeof c.name === 'string' ? cleanPlanName(c.name) : '' };
  if (typeof c.sid === 'string' && COMBO_ID_RE.test(c.sid)) out.sid = c.sid;
  return out;
}

/** Whether a session needs the bike: a ride or bike workout among its parts (strength and outdoor parts do not). */
export const comboNeedsBike = (combo) => (Array.isArray(combo?.parts) ? combo.parts : [])
  .some((p) => p?.type === 'ride' || p?.type === 'bike');

/**
 * The totals of a run's saved parts ("Session done"): parts saved, active seconds, kcal, km of the rides.
 * @param {readonly object[]} records
 * @param {string} runId
 * @returns {{ parts: number, sec: number, kcal: number, distanceM: number, records: object[] }}
 */
export function runTotals(records, runId) {
  const list = (Array.isArray(records) ? records : []).filter((r) => isObj(r) && r.combo?.id === runId && runId)
    .sort((a, b) => (a.combo.index - b.combo.index) || (a.startedAt - b.startedAt));
  return {
    parts: list.length,
    sec: list.reduce((s, r) => s + pos(r.summary?.movingSec), 0),
    kcal: Math.round(list.reduce((s, r) => s + pos(r.summary?.kcal), 0)),
    distanceM: list.reduce((s, r) => s + ((r.kind ?? 'ride') === 'ride' ? pos(r.summary?.distanceM) : 0), 0),
    records: list,
  };
}

/**
 * History's rows with each session's parts together (UX §7.47): records in their order (newest first), where the
 * parts of one run become one entry `{ combo, records }` at the place of its newest part, its parts in run order.
 * @param {readonly object[]} records
 * @returns {Array<object|{ combo: { id: string, name: string, count: number }, records: object[] }>}
 */
export function groupSessions(records) {
  const out = [];
  const groups = new Map();
  for (const r of Array.isArray(records) ? records : []) {
    const link = isObj(r) ? validatePartLink(r.combo) : null;
    if (!link) {
      out.push(r);
      continue;
    }
    let g = groups.get(link.id);
    if (!g) {
      g = { combo: { id: link.id, name: link.name, count: link.count }, records: [] };
      groups.set(link.id, g);
      out.push(g);
    }
    g.records.push(r);
  }
  for (const g of groups.values()) {
    g.records.sort((a, b) => (a.combo.index - b.combo.index) || (a.startedAt - b.startedAt));
  }
  // a run whose other parts were deleted shows as the plain row it is
  return out.map((x) => (x?.records && x.records.length === 1 ? x.records[0] : x));
}

// ---- 3.14 joining finished activities (ARCHITECTURE §10 D57, UX_SPEC §7.71) ---------------------------------------------
// "Add to a session": a finished ride, workout or outdoor record joins a session done near it in time, or makes a new
// one with other activities on their own near it; "Take out of the session" undoes that. Either way every part's
// `combo` link is written again — index by start time, count the parts there are — so Progress groups them exactly as
// a session recorded in one go. A session left with one part is a plain activity again (no link). The functions here
// only decide; js/ui/session-join.js writes the patches (db.rides.updateAll, one transaction, synced).

/** Activities of one session start at most 6 hours apart from the one being added. */
export const JOIN_NEAR_MS = 6 * 3600 * 1000;

const linkOf = (r) => (isObj(r) ? validatePartLink(r.combo) : null);
const byStart = (a, b) => (a.startedAt - b.startedAt) || String(a.id).localeCompare(String(b.id));
const sameLink = (a, b) => JSON.stringify(validatePartLink(a)) === JSON.stringify(validatePartLink(b));

/** Each run id with its records (any order). */
function runsOf(list) {
  const runs = new Map();
  for (const r of list) {
    const link = linkOf(r);
    if (!link) continue;
    if (!runs.has(link.id)) runs.set(link.id, []);
    runs.get(link.id).push(r);
  }
  return runs;
}

/** A record on its own: no session link, or the only part left of its session. */
const isLoose = (r, runs) => {
  const link = linkOf(r);
  return !link || (runs.get(link.id)?.length ?? 0) < 2;
};

/**
 * 4.19.0 (D84): what may join a session — a record on its own that was not added by hand (a session can be shared by
 * picture and link, and an activity added by hand goes to nobody).
 */
const canJoin = (r, runs) => isLoose(r, runs) && !isHand(r);

/**
 * What "Add to a session" offers for a record (pure): the sessions done near it, nearest first, and the activities on
 * their own near it, in time order. Never the session running now, a full session (8 parts) or the record's own.
 * 4.19.0 (D84): nothing for an activity added by hand, and none of them among the others: a session can be shared by
 * picture and link, and what was added by hand is shared with nobody.
 * @param {readonly object[]} records every record
 * @param {object} record the one to add
 * @param {{ activeRunId?: string|null, nearMs?: number }} [opts]
 * @returns {{ runs: { id: string, name: string, count: number, startedAt: number, records: object[] }[], loose: object[] }}
 */
export function joinOptions(records, record, { activeRunId = null, nearMs = JOIN_NEAR_MS } = {}) {
  const list = (Array.isArray(records) ? records : []).filter((r) => isObj(r) && isNum(r.startedAt));
  if (!isObj(record) || !isNum(record.startedAt) || isHand(record)) return { runs: [], loose: [] };
  const gap = (r) => Math.abs(r.startedAt - record.startedAt);
  const near = (r) => gap(r) <= nearMs;
  const runs = runsOf(list);
  const own = linkOf(record)?.id ?? null;
  const out = [];
  for (const [id, parts] of runs) {
    if (parts.length < 2 || id === own || id === activeRunId || parts.length >= COMBO_LIMITS.parts) continue;
    if (!parts.some(near)) continue;
    const sorted = [...parts].sort(byStart);
    out.push({ id, name: linkOf(sorted[0]).name, count: sorted.length, startedAt: sorted[0].startedAt, records: sorted,
      gap: Math.min(...sorted.map(gap)) });
  }
  out.sort((a, b) => a.gap - b.gap);
  const loose = list.filter((r) => r.id !== record.id && near(r) && canJoin(r, runs)
    && linkOf(r)?.id !== activeRunId).sort(byStart);
  return { runs: out.map(({ gap: _, ...run }) => run), loose };
}

/** A run id for a new session: 'run-' + its first start in base 36, one ms on until no record uses it. */
function freshRunId(startedAt, runs) {
  let ms = Math.max(0, Math.floor(startedAt));
  while (runs.has(`run-${ms.toString(36)}`)) ms += 1;
  return `run-${ms.toString(36)}`;
}

/**
 * The patches that join records into a session (pure): `runId` an existing session (its name and plan id kept), else a
 * new one named `name`. Every part numbered by start time, `count` the parts there are; at most 8, at least 2. Only
 * records on their own join, never one added by hand (4.19.0); nothing when the result would not be a session.
 * @param {readonly object[]} records every record
 * @param {{ ids: string[], runId?: string|null, name?: string }} opts
 * @returns {Array<[string, { combo: object }]>} [record id, patch] for every part whose link changes
 */
export function joinPlan(records, { ids = [], runId = null, name = '' } = {}) {
  const list = (Array.isArray(records) ? records : []).filter((r) => isObj(r) && typeof r.id === 'string' && isNum(r.startedAt));
  const runs = runsOf(list);
  const byId = new Map(list.map((r) => [r.id, r]));
  const adding = [...new Set(ids)].map((id) => byId.get(id)).filter((r) => r && canJoin(r, runs));
  const members = runId ? (runs.get(runId) ?? []) : [];
  if (!adding.length || (runId && members.length < 2)) return [];
  const all = [...members, ...adding.filter((r) => !members.includes(r))].sort(byStart);
  if (all.length < COMBO_LIMITS.minParts || all.length > COMBO_LIMITS.parts) return [];
  const head = runId ? linkOf([...members].sort(byStart)[0]) : null;
  const id = runId ?? freshRunId(all[0].startedAt, runs);
  const title = head ? head.name : cleanPlanName(typeof name === 'string' ? name : '');
  const sid = head?.sid ?? null;
  return all.map((r, index) => [r.id, { combo: { id, index, count: all.length, name: title, ...(sid ? { sid } : {}) } }])
    .filter(([rid, patch]) => !sameLink(byId.get(rid).combo, patch.combo));
}

/**
 * The patches that take a record out of its session (pure): its link goes, the other parts are numbered again; a
 * session left with one part is a plain activity again.
 * @param {readonly object[]} records every record
 * @param {string} id
 * @returns {Array<[string, { combo: object|null }]>}
 */
export function leavePlan(records, id) {
  const list = (Array.isArray(records) ? records : []).filter((r) => isObj(r) && typeof r.id === 'string' && isNum(r.startedAt));
  const record = list.find((r) => r.id === id);
  const link = linkOf(record);
  if (!link) return record?.combo ? [[id, { combo: null }]] : [];
  const rest = list.filter((r) => r.id !== id && linkOf(r)?.id === link.id).sort(byStart);
  const out = [[id, { combo: null }]];
  if (rest.length < COMBO_LIMITS.minParts) {
    for (const r of rest) out.push([r.id, { combo: null }]);
    return out;
  }
  rest.forEach((r, index) => {
    const next = { ...linkOf(r), index, count: rest.length };
    if (!sameLink(r.combo, next)) out.push([r.id, { combo: next }]);
  });
  return out;
}

/**
 * Which session row a finished record's menu shows (pure): 'out' for a part of a session, 'add' for an activity on its
 * own, null for a part of the session running now (its parts never move) and, 4.19.0, for an activity added by hand.
 * @param {object} record
 * @param {string|null} [activeRunId]
 * @returns {'add'|'out'|null}
 */
export function sessionMenuRow(record, activeRunId = null) {
  if (!isObj(record)) return null;
  const link = linkOf(record);
  if (link && link.id === activeRunId) return null;
  if (link && link.count >= COMBO_LIMITS.minParts) return 'out';
  return isHand(record) ? null : 'add';
}

// 4.19.0 (ARCHITECTURE §10 D84, UX §7.92): an activity added by hand — what its sheet may take (HAND), the record it
// makes, what a change rewrites, and what is wrong with what the sheet holds. The record is of kind 'cardio' with
// source 'hand' (js/core/activity.js isHand, handSport): only its time counts. The sheet itself: js/ui/hand-sheet.js.
// Pure: no DOM, no storage, no clock (callers pass `now`).

import { HAND_SPORTS, handSport, isHand } from './activity.js';

/**
 * The limits of an entry by hand. min, max, step and start are minutes (the stepper goes in steps of 5, a typed whole
 * number between is kept: 47 stays 47); backDays: the day lies at most so many days before today.
 */
export const HAND = Object.freeze({ min: 5, max: 600, step: 5, start: 30, backDays: 31 });

const MINUTE = 60_000;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const minutesOk = (m) => Number.isInteger(m) && m >= HAND.min && m <= HAND.max;

/** Local midnight of the day a moment lies in (DST-safe). */
function dayStart(ms) {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/**
 * The first day an entry may lie on: local midnight, HAND.backDays days before the day of `now`.
 * @param {number} now
 * @returns {number}
 */
export function handFirstDay(now) {
  const d = new Date(now);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - HAND.backDays).getTime();
}

/**
 * A free id for a new entry: 'h' and the moment it is made — never the chosen day and time, which two entries may
 * share (rides.put replaces a record of the same id without a word). Taken already: one more, until it is free.
 * @param {number} now the moment of saving
 * @param {unknown} [records] what the store holds
 * @returns {string}
 */
export function handId(now, records = []) {
  const taken = new Set((Array.isArray(records) ? records : []).map((r) => r?.id));
  let ms = Math.floor(now);
  while (taken.has(`h${ms}`)) ms += 1;
  return `h${ms}`;
}

/**
 * The record of a new entry: its whole shape (without a summary object, sync and restore would drop it; the minutes
 * count as summary.movingSec in seconds). No sets, no streams, no calories, no heart rate, no achievements.
 * @param {{ sport: string, minutes: number, at: number }} fields at: the start (ms)
 * @param {{ now: number, records?: unknown }} o now: the moment of saving; records: what the store holds (a free id)
 * @returns {object|null} null when a field is not one the sheet can give
 */
export function handRecord({ sport, minutes, at } = {}, { now, records = [] } = {}) {
  if (!HAND_SPORTS.includes(sport) || !minutesOk(minutes) || !isNum(at) || !isNum(now)) return null;
  return {
    id: handId(now, records), kind: 'cardio', sport, source: 'hand', startedAt: at, endedAt: at + minutes * MINUTE,
    name: null, laps: [], summary: { movingSec: minutes * 60, elapsedSec: minutes * 60 },
  };
}

/**
 * What a change rewrites, as a patch for rides.update(): the sport, the start, the end and the two times of the
 * summary. Nothing else: the id, the name given by Rename, the notes and every field other code added stay as they
 * are. A sport this app does not know (a newer one wrote it, the sheet shows it as "Other") is kept while "Other"
 * stays pressed.
 * @param {object} record the stored entry
 * @param {{ sport: string, minutes: number, at: number }} fields
 * @returns {{ sport: string, startedAt: number, endedAt: number, summary: object }|null} null as handRecord()
 */
export function handPatch(record, { sport, minutes, at } = {}) {
  if (!isHand(record) || !HAND_SPORTS.includes(sport) || !minutesOk(minutes) || !isNum(at)) return null;
  const own = typeof record.sport === 'string' && record.sport && handSport(record) === sport ? record.sport : sport;
  const summary = record.summary !== null && typeof record.summary === 'object' ? record.summary : {};
  return { sport: own, startedAt: at, endedAt: at + minutes * MINUTE,
    summary: { ...summary, movingSec: minutes * 60, elapsedSec: minutes * 60 } };
}

/**
 * What Undo of a change writes back, as a patch for the stored entry: the sport, the start, the end and the two
 * times as they were before it. Whatever else the entry got since (a name, a note) stays.
 * @param {object} stored the entry as the store holds it now
 * @param {object} before the entry as it was before the change
 * @returns {{ sport: string, startedAt: number, endedAt: number, summary: object }|null} null when one is no entry by hand
 */
export function handUndo(stored, before) {
  if (!isHand(stored) || !isHand(before)) return null;
  const summary = stored.summary !== null && typeof stored.summary === 'object' ? stored.summary : {};
  return { sport: before.sport, startedAt: before.startedAt, endedAt: before.endedAt,
    summary: { ...summary, movingSec: before.summary?.movingSec, elapsedSec: before.summary?.elapsedSec } };
}

/**
 * A stored entry with other fields: a new object, the stored one is not touched.
 * @param {object} record @param {{ sport: string, minutes: number, at: number }} fields
 * @returns {object|null} null as handPatch()
 */
export function handRewrite(record, fields) {
  const patch = handPatch(record, fields);
  return patch ? { ...record, ...patch } : null;
}

/**
 * The minutes of a stored entry as the stepper shows them: whole, inside the limits.
 * @param {object} record
 * @returns {number}
 */
export function handMinutes(record) {
  const sec = record?.summary?.movingSec;
  return isNum(sec) ? Math.min(HAND.max, Math.max(HAND.min, Math.round(sec / 60))) : HAND.start;
}

/**
 * What the sheet shows of a stored entry. @param {object} record
 * @returns {{ sport: string, minutes: number, at: number }|null} null for a record that was not added by hand
 */
export function handFields(record) {
  if (!isHand(record) || !isNum(record.startedAt)) return null;
  return { sport: handSport(record), minutes: handMinutes(record), at: record.startedAt };
}

/**
 * As the newest entry by hand was: the sport and the minutes of the one that started last (the first "by hand" row of
 * the list), which a new entry starts with — who adds football of 90 minutes every week finds it ready. Null without one.
 * @param {unknown} records
 * @returns {{ sport: string, minutes: number }|null}
 */
export function lastHand(records) {
  let last = null;
  for (const r of Array.isArray(records) ? records : []) {
    if (!isHand(r) || !isNum(r.startedAt)) continue;
    if (!last || r.startedAt > last.startedAt || (r.startedAt === last.startedAt && String(r.id) > String(last.id))) last = r;
  }
  return last ? { sport: handSport(last), minutes: handMinutes(last) } : null;
}

/**
 * The start a new entry opens with, a whole minute. Without a day, or for today: now less the minutes ("I have just
 * finished"). For another day of the calendar: that day, at the same time of day.
 * @param {{ now: number, minutes: number, day?: number|null }} o day: a moment of the calendar day the sheet opens for
 * @returns {number}
 */
export function handStart({ now, minutes, day = null }) {
  const at = Math.floor((now - minutes * MINUTE) / MINUTE) * MINUTE;
  if (!handDayGiven({ now, day })) return at;
  const [d, clock] = [new Date(day), new Date(at)];
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), clock.getHours(), clock.getMinutes()).getTime();
}

/**
 * Whether the sheet opens for a day of its own: then the minutes no longer move the start. Today counts as no day.
 * @param {{ now: number, day?: number|null }} o
 * @returns {boolean}
 */
export function handDayGiven({ now, day = null }) {
  return isNum(day) && dayStart(day) !== dayStart(now);
}

/**
 * What is wrong with what the sheet holds, as the key of its message, in the sheet's order from the top; null when it
 * can be saved. Nothing is put right without a word: a start after now is refused (the day and the time together; the
 * end may lie after now), and so is a day more than HAND.backDays days before today.
 * @param {{ sport: string|null, minutes: number, at: number|null }} fields at: the start; null: no day or no time
 * @param {{ now: number, own?: number|null }} o own: the start of the entry that is being changed — its own day stays
 *   allowed, however old it is
 * @returns {'hand.pick'|'valid.low'|'valid.high'|'wgt.sheet.noDate'|'hand.late'|'hand.old'|null}
 */
export function handProblem({ sport, minutes, at } = {}, { now, own = null } = {}) {
  if (!HAND_SPORTS.includes(sport)) return 'hand.pick';
  if (!minutesOk(minutes)) return minutes > HAND.max ? 'valid.high' : 'valid.low';
  if (!isNum(at)) return 'wgt.sheet.noDate';
  if (at > now) return 'hand.late';
  if (dayStart(at) < handFirstDay(now) && !(isNum(own) && dayStart(own) === dayStart(at))) return 'hand.old';
  return null;
}

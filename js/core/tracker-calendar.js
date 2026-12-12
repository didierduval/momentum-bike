// The health trackers' reminders as calendar events (4.0, docs/health/README.md §7): one time of the day, on every day or
// some weekdays, until an optional last day, as one repeating event with floating local times (so 08:00 stays 08:00 when
// the clocks change), for js/core/calendar.js's .ics file and Google Calendar link. Pure: `now` comes from the caller.

import { WEEK_DAYS, addMinutes, floatingStamp, nextStart, weeklyRule } from './calendar.js';

/** How long a reminder's event lasts (minutes). */
export const SLOT_MINUTES = 10;
/** Date#getDay() numbers as RFC 5545 codes. */
const CODES = Object.freeze(['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA']);

/** Weekday numbers (0 Sunday – 6; null: every day) as BYDAY codes, Monday first. @param {number[]|null} days */
export function dayCodes(days) {
  if (!Array.isArray(days)) return [...WEEK_DAYS];
  const want = new Set(days.map((d) => CODES[d]));
  return WEEK_DAYS.filter((c) => want.has(c));
}

/**
 * @param {{ time: string, days?: number[]|null, until?: string|null }} slot until: the last day 'YYYY-MM-DD'
 * @param {Date|number} now
 * @returns {{ start: string, end: string, rule: string }|null} null without a day left or a valid time
 */
export function slotEvent(slot, now) {
  const codes = dayCodes(slot?.days ?? null);
  const start = nextStart({ days: codes, time: slot?.time }, now);
  if (!start) return null;
  const last = slot.until ? slot.until.replaceAll('-', '') : null;
  const stamp = floatingStamp(start);
  if (last && stamp.slice(0, 8) > last) return null;
  const rule = codes.length === WEEK_DAYS.length ? 'FREQ=DAILY' : weeklyRule(codes);
  return { start: stamp, end: floatingStamp(addMinutes(start, SLOT_MINUTES)), rule: last ? `${rule};UNTIL=${last}T235959` : rule };
}

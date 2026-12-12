// Fasting (4.0): what a fast is, and how far the running one has come. Pure: no DOM, no storage, no clock.

import { entryBase } from './log-entry.js';
import { FAST_PLANS } from './fasting-settings.js';

const HOUR = 3_600_000;
/** A fast of more than this many hours is a forgotten timer. */
export const FAST_MAX_HOURS = 72;

/** The hours without food of a plan ('16:8' → 16), or null. @param {string} plan @param {number|null} [ownHours] */
export function planHours(plan, ownHours = null) {
  if (plan === 'own') return typeof ownHours === 'number' ? ownHours : null;
  return FAST_PLANS.includes(plan) ? Number(plan.split(':')[0]) : null;
}

/**
 * A fast as stored, or null: { id, at, end, goalH } — `at` its start, `end` null while it runs, `goalH` the hours
 * aimed for. @param {unknown} e
 */
export function cleanFast(e) {
  const base = entryBase(e);
  if (!base) return null;
  const end = typeof e.end === 'number' && e.end > base.at && e.end - base.at <= FAST_MAX_HOURS * HOUR ? Math.round(e.end) : null;
  if (end === null && e.end !== null && e.end !== undefined) return null;
  return { ...base, end, goalH: typeof e.goalH === 'number' && e.goalH >= 8 && e.goalH <= 48 ? Math.round(e.goalH * 2) / 2 : 14 };
}

/** The running fast (the latest without an end), or null. @param {object[]} entries */
export function runningFast(entries) {
  const list = Array.isArray(entries) ? entries : [];
  for (let i = list.length - 1; i >= 0; i -= 1) if (list[i].end === null) return list[i];
  return null;
}

/** Hours of a fast so far or in all. @param {{ at: number, end: number|null }} fast @param {number} now */
export const fastHours = (fast, now) => Math.max(0, ((fast.end ?? now) - fast.at) / HOUR);

// What the setup asked and no other setting keeps (4.9, ARCHITECTURE §10 D72, docs/health/setup.md): the goals in the
// rider's order, how training has been, the days and the minutes, what they like, their day, their way of eating, the
// plan and the weekly goal it made, and when the setup was finished — settings.health.setup, one value (one cloud doc),
// so that the setup opens with it the next time and on every device. Health answers (heart, pregnancy, medicine, pain …)
// are never here: only `gentle` says that the plan stays gentle and `leftOut` that exercises were left out, never which
// and never why. Pure and import-free, so js/core/settings.js can read it while it loads.

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const oneOf = (v, list) => (list.includes(v) ? v : null);
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const timeOf = (v) => (typeof v === 'string' && TIME_RE.test(v) ? v : null);

/** What a rider can want, in the screen's order. Under 18 there is nothing about weight (D60). */
export const SETUP_GOALS = Object.freeze(['lose', 'muscle', 'shape', 'restart', 'endurance', 'move', 'flex', 'gain']);
export const MINOR_GOALS = Object.freeze(['shape', 'muscle', 'endurance', 'restart', 'move', 'flex']);
/** Days a week with a workout so far; how well the rider knows training. */
export const SETUP_OFTEN = Object.freeze(['none', 'some', 'regular', 'daily']);
export const SETUP_KNOWN = Object.freeze(['new', 'some', 'well']);
/** Minutes a workout may take. */
export const SETUP_MINUTES = Object.freeze([10, 15, 20, 30, 45, 60]);
/** What a rider likes to do; each can stand in the training week. */
export const SETUP_LIKES = Object.freeze(['walk', 'run', 'ride', 'bike', 'strength', 'stretch', 'mobility', 'yoga', 'pilates']);
/** Weekdays, Monday first (as js/core/settings.js OPTIONS.reminderDays). */
export const SETUP_DAYS = Object.freeze(['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU']);
export const SETUP_WORK = Object.freeze(['fixed', 'shift', 'none']);
export const SETUP_DIETS = Object.freeze(['all', 'fish', 'veggie', 'vegan']);

export const SETUP_DEFAULTS = Object.freeze({
  at: null,                    // when the setup was finished last (ms); null: never
  goals: Object.freeze([]),    // SETUP_GOALS, the main one first
  often: null,                 // SETUP_OFTEN
  known: null,                 // SETUP_KNOWN
  days: Object.freeze([]),     // SETUP_DAYS
  minutes: null,               // SETUP_MINUTES
  likes: Object.freeze([]),    // SETUP_LIKES
  work: null,                  // { kind: 'fixed', from, to } | { kind: 'shift' } | { kind: 'none' }
  wake: null,                  // 'HH:MM'
  bed: null,
  diet: null,                  // SETUP_DIETS
  gentle: false,               // the plan stays gentle (an answer under "Anything to take care of?"); never the reason
  leftOut: false,              // an answer there left exercises out: the next setup asks again before it makes a new week
  plan: null,                  // the id of the plan the setup made last (kv 'library'.plans): a new week takes its place
  weekly: null,                // { minutes, strengthDays }: the weekly goal it worked out last; while that still stands it goes along with a new week
  card: true,                  // the card on Today that offers the setup; false: closed by the rider, or done
});

/** The kv record of a setup that is not finished: on this device only, gone when it is done. */
export const SETUP_KV = 'setup';
/** A setup begun again from Settings is offered again for this long; the first one waits for as long as it takes. */
export const DRAFT_HOURS = 24;
/** Whether that record still waits to be gone on with. @param {unknown} raw @param {number} now */
export const draftWaits = (raw, now) => isObj(raw) && typeof raw.at === 'number' && typeof raw.step === 'string'
  && (raw.again !== true || now - raw.at <= DRAFT_HOURS * 3_600_000);

const listOf = (v, all) => [...new Set((Array.isArray(v) ? v : []).filter((x) => all.includes(x)))];

/** Work as stored, or null. @param {unknown} v */
export function workOf(v) {
  if (!isObj(v) || !SETUP_WORK.includes(v.kind)) return null;
  if (v.kind !== 'fixed') return { kind: v.kind };
  const from = timeOf(v.from);
  const to = timeOf(v.to);
  return from && to && from !== to ? { kind: 'fixed', from, to } : null;
}

/** A weekly goal as stored, or null. It only tells whether the rider changed theirs since, so it needs no limits of its own. @param {unknown} v */
const weeklyOf = (v) => (isObj(v) && Number.isInteger(v.minutes) && Number.isInteger(v.strengthDays) ? { minutes: v.minutes, strengthDays: v.strengthDays } : null);

/** @param {unknown} raw @returns {typeof SETUP_DEFAULTS} */
export function validateSetupSettings(raw) {
  const s = isObj(raw) ? raw : {};
  return {
    at: typeof s.at === 'number' && Number.isFinite(s.at) && s.at > 0 ? Math.round(s.at) : null,
    goals: listOf(s.goals, SETUP_GOALS),
    often: oneOf(s.often, SETUP_OFTEN),
    known: oneOf(s.known, SETUP_KNOWN),
    days: SETUP_DAYS.filter((d) => Array.isArray(s.days) && s.days.includes(d)),
    minutes: oneOf(s.minutes, SETUP_MINUTES),
    likes: listOf(s.likes, SETUP_LIKES),
    work: workOf(s.work),
    wake: timeOf(s.wake),
    bed: timeOf(s.bed),
    diet: oneOf(s.diet, SETUP_DIETS),
    gentle: s.gentle === true,
    leftOut: s.leftOut === true,
    plan: typeof s.plan === 'string' && /^mp-[a-z0-9-]{1,40}$/.test(s.plan) ? s.plan : null,
    weekly: weeklyOf(s.weekly),
    card: s.card !== false,
  };
}

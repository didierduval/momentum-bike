// Settings of the fasting tracker (4.0): settings.health.fasting, one value (one cloud doc). Pure and import-free, so
// js/core/settings.js can read it while it loads.

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** The ready-made plans: hours without food : hours to eat. */
export const FAST_PLANS = Object.freeze(['12:12', '13:11', '14:10', '16:8', '18:6', '20:4']);
/** Hours without food a plan of the rider's own may have (never a whole day). */
export const OWN_HOURS = Object.freeze({ min: 10, max: 23, step: 0.5 });
/** The days of a week, Monday first (as js/core/calendar.js WEEK_DAYS). */
export const FAST_DAYS = Object.freeze(['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU']);

export const FASTING_DEFAULTS = Object.freeze({
  plan: '14:10',          // a FAST_PLANS key (gentle to start with), or 'own' with ownHours
  ownHours: null,         // hours without food of a plan of the rider's own (10–23)
  eatUntil: '20:00',      // the eating window's end, when the fast starts; its start follows from the plan's hours
  days: FAST_DAYS,        // the days with an eating window: the fast for a day ends on it
  noted: false,           // the safety notes were read (shown once, before the first plan or fast)
  sent: null,             // the reminders last handed to a calendar: { fast: 'HH:MM', eat: 'HH:MM', days }
});

/** 'HH:MM' of a time (seconds dropped), or null. @param {unknown} v */
export function clockOf(v) {
  const m = /^([01]\d|2[0-3]):([0-5]\d)(?::\d{2})?$/.exec(typeof v === 'string' ? v : '');
  return m ? `${m[1]}:${m[2]}` : null;
}

/** Known days, each once, Monday first. @param {unknown} v */
const daysOf = (v) => FAST_DAYS.filter((d) => Array.isArray(v) && v.includes(d));

/** @param {unknown} raw @returns {typeof FASTING_DEFAULTS} */
export function validateFastingSettings(raw) {
  const s = isObj(raw) ? raw : {};
  const ownHours = typeof s.ownHours === 'number' && s.ownHours >= OWN_HOURS.min && s.ownHours <= OWN_HOURS.max
    ? Math.round(s.ownHours * 2) / 2 : null;
  const plan = FAST_PLANS.includes(s.plan) || (s.plan === 'own' && ownHours !== null) ? s.plan : FASTING_DEFAULTS.plan;
  const days = daysOf(s.days);
  const sent = isObj(s.sent) && clockOf(s.sent.fast) && clockOf(s.sent.eat) && daysOf(s.sent.days).length
    ? { fast: clockOf(s.sent.fast), eat: clockOf(s.sent.eat), days: daysOf(s.sent.days) } : null;
  return { plan, ownHours, eatUntil: clockOf(s.eatUntil) ?? FASTING_DEFAULTS.eatUntil,
    days: days.length ? days : [...FAST_DAYS], noted: s.noted === true, sent };
}

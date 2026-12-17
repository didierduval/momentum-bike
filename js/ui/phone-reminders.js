// The trackers' reminders that the phone posts itself, with Momentum closed (4.1, app 1.5.0; ARCHITECTURE §11.7,
// docs/health/README.md §7): water, vitamins, the end of a fast and the start of the next one; 4.2: the weigh-in and the
// height every 3 months. Each is kept in the app under its name. In the Android app only; Chrome hands the same times to
// a calendar (tracker-reminders.js). Which ones are on is this phone's own business: the app remembers it and nothing of
// it syncs. When they ring follows the trackers' settings and logs, so a change there sends the reminder again
// (phone-extras.js calls refresh). What is done does not ring: no water once the day's goal is reached, no vitamins
// already taken or skipped, no start of a fast while one runs, no weigh-in twice a day.
// Reminders (docs/reminders.md): the eating window's opening when no timer runs, 30 minutes before a fast starts, a
// fast forgotten for 36 h and the week's summary — by name too, so app 1.5.0 has them. An app that
// lists 'remindActions' also gets buttons (Add a glass, Taken: done in the background, applied here through the stores by
// reminder-actions.js; End the fast: opens its sheet), Later and quiet hours (the app's own); 'fastTimer': the running
// fast's timer in the notifications.

import { t } from './strings.js';
import { dayKey, keyStart, ofDay, shiftDay } from '../core/day.js';
import { FORGOT_HOURS, fastingNow, shiftClock } from '../core/fasting.js';
import { FAST_DAYS } from '../core/fasting-settings.js';
import { isMinor } from '../core/health-age.js';
import { remindMoments } from '../core/height.js';
import { DAY_PARTS, dosesOn, reminderSlots } from '../core/supplements.js';
import { dayCodes } from '../core/tracker-calendar.js';
import { goalReached, remindTimes, totalMl, waterGoal, workoutSecByDay } from '../core/water.js';
import { latestWeighIn } from '../core/weight.js';
import { weekProgress } from '../ride/insights.js';
import { clockText, fastReminders, planName } from './fasting-sheets.js';
import { fluidText, quickAmounts } from './water-words.js';

/** A burst of changes (a synced log, a time being typed) sends a reminder once. */
export const SEND_DELAY_MS = 400;
const HOUR = 3_600_000;
/** The heads-up before the eating window closes (minutes). */
export const SOON_MIN = 30;
/** The week's summary: on Sunday, at this time. */
export const WEEK_TIME = '18:00';

/**
 * Each reminder's logs (ctx.health): until they are read nobody knows when it rings, so it stays as the app has it. The
 * weigh-in's days and time are settings; its log (ctx.weights) only says whether today's is done. The week reads
 * the saved records (RECORDS) instead.
 */
const LOGS = Object.freeze({ water: ['water'], supplements: ['supplements', 'doses'], 'fast-end': ['fasts'], 'fast-start': ['fasts'],
  'weigh-in': [], height: ['people', 'heights'], 'fast-soon': ['fasts'], 'fast-forgot': ['fasts'], 'fast-timer': ['fasts'],
  week: [] });
export const PHONE_REMINDERS = Object.freeze(Object.keys(LOGS));
/** 4.17.0: reminders that are no more (the evening a streak of days could end): the app drops one it still keeps. */
export const RETIRED = Object.freeze(['streak']);
/** The ones that need the saved rides and workouts. */
const RECORDS = new Set(['water', 'week']);
/** The ones only an app with the feature can show. */
export const NEEDS = Object.freeze({ 'fast-timer': 'fastTimer' });

const nextMidnight = (now) => keyStart(shiftDay(dayKey(now), 1));
const everyDay = (time, quiet) => ({ time, days: dayCodes(null), until: null, quiet });
/** One day only: its weekday, that day as the last one. @param {string} key 'YYYY-MM-DD' @param {string} time */
const oneDay = (key, time) => ({ time, days: [FAST_DAYS[(new Date(keyStart(key)).getDay() + 6) % 7]], until: key, quiet: 0 });
const toMin = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));
/** Weekdays one day earlier, Monday first: a time moved back over midnight rings the evening before. */
const dayBefore = (days) => FAST_DAYS.filter((d) => days.includes(FAST_DAYS[(FAST_DAYS.indexOf(d) + 1) % 7]));
/** Where the rider is with fasting now (js/core/fasting.js fastingNow). */
const fastNow = ({ settings, health }, now) => fastingNow(health.fasts.entries(), settings.health.fasting,
  { now, minor: isMinor(settings, now) });
/** End the fast: the end sheet, in the app (its time can be changed there, and Undo is at hand). */
const endButton = () => ({ label: t('rem.act.end'), hash: '#/fasting?end=1' });

const BUILD = {
  /** The times from the settings (null: the rider stopped them), quiet until tomorrow once the day's goal is reached. */
  water({ settings, health }, { now, sec, can }) {
    const { remind } = settings.health.water;
    if (!remind) return null;
    const drunk = totalMl(ofDay(health.water.entries(), dayKey(now)));
    const quiet = goalReached(drunk, waterGoal(settings, { now, sec })) ? nextMidnight(now) : 0;
    const ml = quickAmounts(settings)[0];
    return { channel: t('today.feat.water'), title: t('water.remind.event'), hash: '#/water',
      slots: remindTimes(remind).map((time) => everyDay(time, quiet)),
      ...(can.actions && { actions: [{ id: 'water.add', value: ml, label: t('rem.act.glass', { amount: fluidText(ml, settings.units) }) }] }) };
  },
  /**
   * The list's times, days and last days; a time is quiet until tomorrow when nothing is open at it today. 4.17.1: one that
   * is open today is quiet until today when nothing was open at it yesterday: quiet hours move last night's to this
   * morning, and after midnight the app could not know that it was taken.
   */
  supplements({ health }, { now, can }) {
    const list = health.supplements.entries();
    const openOn = (day) => new Set(dosesOn(list, health.doses.entries(), day).filter((d) => !d.dose)
      .map((d) => d.time || DAY_PARTS[0].time));   // any time of the day: rings with the morning's, as in a calendar
    const today = dayKey(now);
    const open = openOn(today);
    const before = openOn(shiftDay(today, -1));
    return { channel: t('today.feat.supplements'), title: t('supp.remind.event'), hash: '#/supplements',
      slots: reminderSlots(list, today).map(({ time, days, until }) => ({ time, days: dayCodes(days), until: until ?? null,
        quiet: !open.has(time) ? nextMidnight(now) : before.has(time) ? 0 : keyStart(today) })),
      ...(can.actions && { actions: [{ id: 'supp.done', label: t('rem.act.taken') }] }) };
  },
  /**
   * Once, when the fast that runs reaches its goal (the app leaves out a moment that is over); the next fast sets it again.
   * Without a running fast: when the eating window opens on the plan's days, but not on a day whose fast has ended.
   */
  'fast-end': (ctx, { now, can }) => {
    const st = fastNow(ctx, now);
    const base = { channel: t('rem.fast.eat'), title: t('fast.event.eat', { plan: planName(st.plan) }), hash: '#/fasting?end=1' };
    if (st.run) return { ...base, at: st.goalAt, ...(can.actions && { actions: [endButton()] }) };
    const last = ctx.health.fasts.entries().at(-1);
    const quiet = last?.end != null && dayKey(last.end) === dayKey(now) ? nextMidnight(now) : 0;
    return { ...base, at: null,
      slots: [{ time: st.plan.from, days: FAST_DAYS.filter((d) => ctx.settings.health.fasting.days.includes(d)), until: null, quiet }] };
  },
  /** When the eating window closes, on the plan's days; quiet while a fast runs towards its goal. */
  'fast-start': (ctx, { now }) => {
    const st = fastNow(ctx, now);
    const { days, time, title } = fastReminders(ctx.settings.health.fasting, st.plan, '').find((r) => r.id === 'fast');
    return { channel: t('fast.remind.start'), title, hash: '#/fasting?start=1',
      slots: [{ time, days, until: null, quiet: st.run ? st.goalAt : 0 }] };
  },
  /** 30 minutes before the eating window closes (the evening before, when that is over midnight); quiet as the start's. */
  'fast-soon': (ctx, { now }) => {
    const st = fastNow(ctx, now);
    const { days, time } = fastReminders(ctx.settings.health.fasting, st.plan, '').find((r) => r.id === 'fast');
    const soon = shiftClock(time, -SOON_MIN);
    return { channel: t('rem.ch.fastSoon'), title: t('rem.fast.soonTitle', { time: clockText(time) }), hash: '#/fasting',
      slots: [{ time: soon, days: toMin(soon) > toMin(time) ? dayBefore(days) : days, until: null, quiet: st.run ? st.goalAt : 0 }] };
  },
  /** A timer still running 36 h after its start was probably forgotten (the page's own word for it): once, then. */
  'fast-forgot': (ctx, { now }) => {
    const { run } = fastNow(ctx, now);
    return { channel: t('rem.ch.fastForgot'), title: t('rem.fast.forgotTitle'), text: t('rem.fast.forgotText', { h: FORGOT_HOURS }),
      hash: '#/fasting?end=1', at: run ? run.at + FORGOT_HOURS * HOUR : null };
  },
  /** The running fast's timer, a quiet notification that stays while it runs (app 'fastTimer'); none without a fast. */
  'fast-timer': (ctx, { now, can }) => {
    const st = fastNow(ctx, now);
    return { channel: t('rem.ch.fastTimer'), title: t('rem.fast.timerTitle', { plan: planName(st.plan) }),
      text: st.run ? t('rem.fast.timerText', { time: clockText(clockOf(st.goalAt)) }) : '', hash: '#/fasting',
      timer: st.run ? { since: st.run.at } : null, ...(can.actions && st.run && { actions: [endButton()] }) };
  },
  /** 4.2: the weight page's days and time (no day: the rider stopped it), quiet until tomorrow after a weigh-in today. */
  'weigh-in'({ settings, weights }, { now }) {
    const { days, time } = settings.goals.weighIn;
    if (!days.length) return null;
    const done = dayKey(latestWeighIn(weights?.get?.())?.at) === dayKey(now);
    return { channel: t('today.feat.weight'), title: t('wgt.remind.alarm'), hash: '#/weight',
      slots: [{ time, days, until: null, quiet: done ? nextMidnight(now) : 0 }] };
  },
  /**
   * 4.2: every 3 months for everyone who grows, with no name; the page works out the next time after each. 4.17.1: one gone
   * by with nobody measured stays as a time of its one day, never to ring again: app 1.8.1 then knows it is not done.
   */
  height({ settings, health }, { now }) {
    if (!settings.health.height.remind) return null;
    const { next, open } = remindMoments(settings, health.people.entries(), health.heights.entries(), now);
    return { channel: t('today.feat.height'), title: t('height.remind.alarm'), hash: '#/height',
      at: next, slots: open === null ? [] : [oneDay(dayKey(open), clockOf(open))] };
  },
  /** The week's minutes against the goal, on Sunday at 18:00: this week's, or next week's once this one has rung. */
  week({ settings }, { now, records }) {
    const today = dayKey(now);
    const sunday = shiftDay(today, (7 - new Date(now).getDay()) % 7);
    const key = sunday === today && clockOf(now) >= WEEK_TIME ? shiftDay(today, 7) : sunday;
    const w = weekProgress(records, settings.goals.weeklyMinutes, keyStart(key));
    return { channel: t('rem.ch.week'), title: t('rem.week.title'),
      text: t(w.met ? 'rem.week.met' : 'rem.week.left', { min: w.minutes, goal: w.goal, left: w.remaining }),
      hash: '#/progress', slots: [oneDay(key, WEEK_TIME)] };
  },
};

/** 'HH:MM' of a moment, local time. @param {number} ms */
function clockOf(ms) {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/**
 * One reminder as the app keeps it (remind.put without its switches); null: the rider stopped it.
 * @param {string} name a PHONE_REMINDERS name @param {{ settings: object, health: object, weights?: object }} ctx
 * @param {{ now: number, sec?: number, records?: object[], can?: { actions?: boolean } }} day sec: today's active time in
 *   workouts (water's goal); records: every saved record (the week); can.actions: the app shows buttons
 */
export function phoneReminder(name, ctx, { now, sec = 0, records = [], can = {} }) {
  const r = BUILD[name](ctx, { now, sec, records, can });
  return r && { name, text: '', at: null, slots: [], ...r };
}

/**
 * ctx.phone.reminders: the switches' side (tracker-reminders.js phoneSwitches) and the sending. Tells the event
 * 'reminders' when one went on or off, or Android's answer changed.
 * @param {object} ctx @param {ReturnType<typeof import('../native/phone.js').createPhone>} phone
 */
export function linkReminders(ctx, phone) {
  const sent = new Map();   // the reminders that are on here: what the app got last (JSON), null before that
  let android = { exact: true, notify: true };
  let prefs = null;   // the app's quiet hours and Later ('remindActions'), null without
  let timer = 0;
  let chain = Promise.resolve();
  const queue = (job) => {
    const run = chain.then(job);
    chain = run.catch((err) => console.warn('[phone] reminders', err));
    return run;
  };
  const can = () => ({ actions: phone.has('remindActions') });
  /** Whether this app can show it at all (the timer needs 'fastTimer'). */
  const shows = (name) => !NEEDS[name] || phone.has(NEEDS[name]);

  /** The app's answer: which are on, and what Android allows. @returns {object|null} null: there was none */
  const heard = (answer) => {
    if (!Array.isArray(answer?.items)) return null;
    const before = JSON.stringify([[...sent.keys()], android, prefs]);
    const names = PHONE_REMINDERS.filter((name) => answer.items.some((x) => x?.name === name));
    for (const name of PHONE_REMINDERS) {
      if (!names.includes(name)) sent.delete(name);
      else if (!sent.has(name)) sent.set(name, null);
    }
    android = { exact: answer.exact !== false, notify: answer.notify !== false };
    if (can().actions && answer.prefs) prefs = cleanPrefs(answer.prefs);
    if (JSON.stringify([[...sent.keys()], android, prefs]) !== before) ctx.events.emit('reminders', { ...android });
    return android;
  };

  const records = () => Promise.resolve(ctx.db?.rides?.list?.()).catch(() => null);
  const put = async (name, { ask = false } = {}) => {
    const now = Date.now();
    const list = RECORDS.has(name) ? await records() : [];
    if (!Array.isArray(list) && name !== 'water') return android;   // not read: the app keeps what it has
    const sec = name === 'water' ? workoutSecByDay(list).get(dayKey(now)) ?? 0 : 0;
    const r = phoneReminder(name, ctx, { now, sec, records: list ?? [], can: can() });
    if (!r) return heard(await phone.putReminder({ name, on: false }));   // stopped on another device
    const text = JSON.stringify(r);
    if (!ask && sent.get(name) === text) return android;   // the app has it like this already
    const answer = heard(await phone.putReminder({ ...r, on: true, ask }));
    if (answer) sent.set(name, text);
    return answer;
  };
  /** Settings or a log that could not be read say nothing about when it rings. */
  const known = (name) => !ctx.dbError && LOGS[name].every((log) => ctx.health[log].loaded());

  // the buttons tapped in the notifications (reminder-actions.js), done here once their logs are read
  let doing = null;
  let waiting = false;   // a tap waits for its log to be read
  const actions = () => {
    if (!can().actions || doing) return doing;
    doing = queue(async () => {
      const { applyActions } = await import('./reminder-actions.js');
      waiting = await applyActions(ctx, phone);
    }).finally(() => { doing = null; });
    return doing;
  };
  const words = () => ({ laterLabel: t('rem.act.later') });

  const refresh = () => {
    clearTimeout(timer);
    timer = setTimeout(() => queue(async () => {
      for (const name of [...sent.keys()]) if (known(name)) await put(name);
    }), SEND_DELAY_MS);
  };
  const check = () => queue(async () => {
    const list = await phone.reminders();
    for (const name of RETIRED) if (list?.items?.some?.((x) => x?.name === name)) await phone.putReminder({ name, on: false });
    const answer = heard(list);
    // the Later button's word follows the page's language
    if (answer && prefs && prefs.laterLabel !== words().laterLabel) heard(await phone.remindPrefs({ ...prefs, ...words() }));
  });

  check().then(() => { refresh(); actions(); });
  phone.onAction?.(() => actions());   // a button tapped while the page is there
  for (const log of ['water', 'supplements', 'doses']) ctx.events?.on?.(log, () => { if (waiting) actions(); });
  globalThis.document?.addEventListener?.('visibilitychange', () => {   // back from Android's settings, or on a new day
    if (globalThis.document.visibilityState === 'visible') check().then(() => { refresh(); actions(); });
  });

  return {
    /** Whether this phone posts the reminder. @param {string} name */
    on: (name) => sent.has(name),
    /** Whether this app can show it (the fast's timer: app 'fastTimer'). @param {string} name */
    shows,
    /** What Android allows: { exact: to the minute, notify: notifications at all }. */
    android: () => android,
    /** The app's quiet hours and Later: { quiet: { from, to }|null, later: minutes }; null: an app without them. */
    prefs: () => (can().actions ? prefs ?? cleanPrefs(null) : null),
    /** Change them. @param {{ quiet?: { from: string, to: string }|null, later?: number }} next @returns {Promise<object|null>} */
    setPrefs: (next) => queue(async () => heard(await phone.remindPrefs({ ...cleanPrefs({ ...prefs, ...next }), ...words() }))),
    /**
     * The rider's switch; the first time Android asks whether Momentum may notify.
     * @param {string} name @param {boolean} on @param {{ ask?: boolean }} [o] ask: 4.9, false: the setup has asked already
     * @returns {Promise<object|null>} null: the app did not take it
     */
    set: (name, on, { ask = true } = {}) => queue(async () => (on ? put(name, { ask }) : heard(await phone.putReminder({ name, on: false })))),
    /** Something they follow has changed. */
    refresh,
    /** Android's page for reminders to the minute. */
    askExact: () => phone.exactTimes(),
    /** Delete all data: every one goes. */
    clear() {
      clearTimeout(timer);
      const names = [...sent.keys()];
      sent.clear();
      return Promise.all(names.map((name) => phone.putReminder({ name, on: false })));
    },
  };
}

/** The quiet hours ('HH:MM' to 'HH:MM', or none) and Later's minutes (0: no button), as the app keeps them. */
export const LATER_CHOICES = Object.freeze([0, 10, 30, 60]);
const CLOCK_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
/** @param {unknown} raw @returns {{ quiet: { from: string, to: string }|null, later: number, laterLabel: string }} */
export function cleanPrefs(raw) {
  const q = raw?.quiet;
  const quiet = q && CLOCK_RE.test(q.from) && CLOCK_RE.test(q.to) && q.from !== q.to ? { from: q.from, to: q.to } : null;
  return { quiet, later: LATER_CHOICES.includes(raw?.later) ? raw.later : 30,
    laterLabel: typeof raw?.laterLabel === 'string' ? raw.laterLabel : '' };
}

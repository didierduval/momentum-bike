// The trackers' reminders that the phone posts itself, with Momentum closed (4.1, app 1.5.0; ARCHITECTURE §11.7,
// docs/health/README.md §7): water, vitamins, the end of a fast and the start of the next one; 4.2: the weigh-in and the
// height every 3 months. Each is kept in the app under its name. In the Android app only; Chrome hands the same times to
// a calendar (tracker-reminders.js). Which ones are on is this phone's own business: the app remembers it and nothing of
// it syncs. When they ring follows the trackers' settings and logs, so a change there sends the reminder again
// (phone-extras.js calls refresh). What is done does not ring: no water once the day's goal is reached, no vitamins
// already taken or skipped, no start of a fast while one runs, no weigh-in twice a day.

import { t } from './strings.js';
import { dayKey, keyStart, ofDay, shiftDay } from '../core/day.js';
import { fastingNow } from '../core/fasting.js';
import { isMinor } from '../core/health-age.js';
import { nextRemindAt } from '../core/height.js';
import { DAY_PARTS, dosesOn, reminderSlots } from '../core/supplements.js';
import { dayCodes } from '../core/tracker-calendar.js';
import { goalReached, remindTimes, totalMl, waterGoal, workoutSecByDay } from '../core/water.js';
import { latestWeighIn } from '../core/weight.js';
import { fastReminders, planName } from './fasting-sheets.js';

/** A burst of changes (a synced log, a time being typed) sends a reminder once. */
export const SEND_DELAY_MS = 400;

/**
 * Each reminder's logs (ctx.health): until they are read nobody knows when it rings, so it stays as the app has it. The
 * weigh-in's days and time are settings; its log (ctx.weights) only says whether today's is done.
 */
const LOGS = Object.freeze({ water: ['water'], supplements: ['supplements', 'doses'], 'fast-end': ['fasts'], 'fast-start': ['fasts'],
  'weigh-in': [], height: ['people', 'heights'] });
export const PHONE_REMINDERS = Object.freeze(Object.keys(LOGS));

const nextMidnight = (now) => keyStart(shiftDay(dayKey(now), 1));
const everyDay = (time, quiet) => ({ time, days: dayCodes(null), until: null, quiet });

const BUILD = {
  /** The times from the settings (null: the rider stopped them), quiet until tomorrow once the day's goal is reached. */
  water({ settings, health }, { now, sec }) {
    const { remind } = settings.health.water;
    if (!remind) return null;
    const drunk = totalMl(ofDay(health.water.entries(), dayKey(now)));
    const quiet = goalReached(drunk, waterGoal(settings, { now, sec })) ? nextMidnight(now) : 0;
    return { channel: t('today.feat.water'), title: t('water.remind.event'), hash: '#/water',
      slots: remindTimes(remind).map((time) => everyDay(time, quiet)) };
  },
  /** The list's times, days and last days; a time is quiet until tomorrow when nothing is open at it today. */
  supplements({ health }, { now }) {
    const list = health.supplements.entries();
    const open = new Set(dosesOn(list, health.doses.entries(), dayKey(now)).filter((d) => !d.dose)
      .map((d) => d.time || DAY_PARTS[0].time));   // any time of the day: rings with the morning's, as in a calendar
    return { channel: t('today.feat.supplements'), title: t('supp.remind.event'), hash: '#/supplements',
      slots: reminderSlots(list, dayKey(now)).map(({ time, days, until }) => ({ time, days: dayCodes(days), until: until ?? null,
        quiet: open.has(time) ? 0 : nextMidnight(now) })) };
  },
  /** Once, when the fast that runs reaches its goal (the app leaves out a moment that is over); the next fast sets it again. */
  'fast-end': ({ settings, health }, { now }) => {
    const st = fastingNow(health.fasts.entries(), settings.health.fasting, { now, minor: isMinor(settings, now) });
    return { channel: t('fast.remind.end'), title: t('fast.event.eat', { plan: planName(st.plan) }), hash: '#/fasting?end=1',
      at: st.run ? st.goalAt : null };
  },
  /** When the eating window closes, on the plan's days; quiet while a fast runs towards its goal. */
  'fast-start': ({ settings, health }, { now }) => {
    const s = settings.health.fasting;
    const st = fastingNow(health.fasts.entries(), s, { now, minor: isMinor(settings, now) });
    const { days, time, title } = fastReminders(s, st.plan, '').find((r) => r.id === 'fast');
    return { channel: t('fast.remind.start'), title, hash: '#/fasting?start=1',
      slots: [{ time, days, until: null, quiet: st.run ? st.goalAt : 0 }] };
  },
  /** 4.2: the weight page's days and time (no day: the rider stopped it), quiet until tomorrow after a weigh-in today. */
  'weigh-in'({ settings, weights }, { now }) {
    const { days, time } = settings.goals.weighIn;
    if (!days.length) return null;
    const done = dayKey(latestWeighIn(weights?.get?.())?.at) === dayKey(now);
    return { channel: t('today.feat.weight'), title: t('wgt.remind.alarm'), hash: '#/weight',
      slots: [{ time, days, until: null, quiet: done ? nextMidnight(now) : 0 }] };
  },
  /** 4.2: every 3 months for everyone who grows, with no name; the page works out the next time after each. */
  height({ settings, health }, { now }) {
    if (!settings.health.height.remind) return null;
    return { channel: t('today.feat.height'), title: t('height.remind.alarm'), hash: '#/height',
      at: nextRemindAt(settings, health.people.entries(), health.heights.entries(), now) };
  },
};

/**
 * One reminder as the app keeps it (remind.put without its switches); null: the rider stopped it.
 * @param {string} name a PHONE_REMINDERS name @param {{ settings: object, health: object, weights?: object }} ctx
 * @param {{ now: number, sec?: number }} day sec: today's active time in workouts (water's goal)
 */
export function phoneReminder(name, ctx, { now, sec = 0 }) {
  const r = BUILD[name](ctx, { now, sec });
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
  let timer = 0;
  let chain = Promise.resolve();
  const queue = (job) => {
    const run = chain.then(job);
    chain = run.catch((err) => console.warn('[phone] reminders', err));
    return run;
  };

  /** The app's answer: which are on, and what Android allows. @returns {object|null} null: there was none */
  const heard = (answer) => {
    if (!Array.isArray(answer?.items)) return null;
    const before = JSON.stringify([[...sent.keys()], android]);
    const names = PHONE_REMINDERS.filter((name) => answer.items.some((x) => x?.name === name));
    for (const name of PHONE_REMINDERS) {
      if (!names.includes(name)) sent.delete(name);
      else if (!sent.has(name)) sent.set(name, null);
    }
    android = { exact: answer.exact !== false, notify: answer.notify !== false };
    if (JSON.stringify([[...sent.keys()], android]) !== before) ctx.events.emit('reminders', { ...android });
    return android;
  };

  const workoutSec = async (now) => {
    const records = await Promise.resolve(ctx.db?.rides?.list?.()).catch(() => null);
    return workoutSecByDay(records).get(dayKey(now)) ?? 0;
  };
  const put = async (name, { ask = false } = {}) => {
    const now = Date.now();
    const r = phoneReminder(name, ctx, { now, sec: name === 'water' ? await workoutSec(now) : 0 });
    if (!r) return heard(await phone.putReminder({ name, on: false }));   // stopped on another device
    const text = JSON.stringify(r);
    if (!ask && sent.get(name) === text) return android;   // the app has it like this already
    const answer = heard(await phone.putReminder({ ...r, on: true, ask }));
    if (answer) sent.set(name, text);
    return answer;
  };
  /** Settings or a log that could not be read say nothing about when it rings. */
  const known = (name) => !ctx.dbError && LOGS[name].every((log) => ctx.health[log].loaded());

  const refresh = () => {
    clearTimeout(timer);
    timer = setTimeout(() => queue(async () => {
      for (const name of [...sent.keys()]) if (known(name)) await put(name);
    }), SEND_DELAY_MS);
  };
  const check = () => queue(async () => heard(await phone.reminders()));

  check().then(refresh);
  globalThis.document?.addEventListener?.('visibilitychange', () => {   // back from Android's settings, or on a new day
    if (globalThis.document.visibilityState === 'visible') check().then(refresh);
  });

  return {
    /** Whether this phone posts the reminder. @param {string} name */
    on: (name) => sent.has(name),
    /** What Android allows: { exact: to the minute, notify: notifications at all }. */
    android: () => android,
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

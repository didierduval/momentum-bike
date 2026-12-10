// The Android app's home-screen widget and its workout reminders, web half (ARCHITECTURE §11.7). The widget shows this
// week's minutes against the weekly goal — the Train page's own numbers (weekProgress), sent to the app whenever they
// may change — and a Start ride button. The reminders are Settings › Goals › Workout reminders: Chrome hands them to a
// calendar (js/core/calendar.js); the app can also post them itself, with the app closed, on the same days and at the
// same time. Pure payload builders first; createPhone() talks to the app (a no-op in a browser or an older app).

import { weekProgress } from '../ride/insights.js';
import { validateReminders } from '../core/settings.js';

/** Midnight that starts next Monday, local time: the widget shows 0 from then on until the app sends new numbers. */
export function nextWeekStart(now) {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + 7);
  return d.getTime();
}

/**
 * What the widget shows: { minutes, goal, weekEnds, title, goalText, start ('' without the bike: no button), accent }.
 * @param {object[]} records every saved record (any kind; demo records never count)
 * @param {object} settings
 * @param {{ now?: number, t: Function, accent?: string }} opts accent: the solid accent colour ('#RRGGBB')
 */
export function widgetWeek(records, settings, { now = Date.now(), t, accent = '' }) {
  const week = weekProgress(Array.isArray(records) ? records : [], settings?.goals?.weeklyMinutes, now);
  return {
    minutes: week.minutes,
    goal: week.goal,
    weekEnds: nextWeekStart(now),
    title: t('week.title'),
    goalText: t('widget.goal', { goal: week.goal }),
    start: settings?.activities?.bike === false ? '' : t('ready.start'),
    accent: /^#[0-9a-f]{6}$/i.test(String(accent).trim()) ? String(accent).trim() : '',
  };
}

/**
 * What remind.set gets: the saved days and time, on only with a day, and the notification's words.
 * @param {unknown} reminders settings.goals.reminders
 * @param {boolean} on the rider asked for reminders on this phone
 * @param {Function} t
 */
export function reminderAlarm(reminders, on, t) {
  const r = validateReminders(reminders);
  return { on: on === true && r.days.length > 0, days: r.days, time: r.time, title: t('remind.event.title'),
    text: t('remind.event.alarm') };
}

/**
 * @param {{ call: Function, ready: Promise<object> }|null} bridge
 * @returns {{ ready: Promise<void>, has: (feature: string) => boolean, widget: (week: object) => Promise<any>,
 *   remindState: () => Promise<object|null>, remind: (alarm: object) => Promise<object|null> }}
 */
export function createPhone(bridge) {
  const features = new Set();
  const ready = bridge
    ? bridge.ready.then((info) => {
      for (const f of Array.isArray(info?.features) ? info.features : []) features.add(f);
    }, () => {})
    : Promise.resolve();
  const quiet = (op) => (err) => {
    console.warn(`[phone] ${op} failed`, err);
    return null;
  };
  return {
    ready,
    has: (feature) => features.has(feature),
    async widget(week) {
      await ready;
      if (!features.has('widget')) return null;
      return bridge.call('widget.update', week).catch(quiet('widget.update'));
    },
    async remindState() {
      await ready;
      if (!features.has('remind')) return null;
      return bridge.call('remind.get').catch(quiet('remind.get'));
    },
    async remind(alarm) {
      await ready;
      if (!features.has('remind')) return null;
      return bridge.call('remind.set', alarm).catch(quiet('remind.set'));
    },
  };
}

// The Android app's phone extras, wired to the app's events (ARCHITECTURE §11.7): a saved ride or workout goes to
// Health Connect when it is on and redraws the home-screen widget; a deleted one leaves Health Connect (one deleted on
// another device too, when a sync takes it away: 3.13); a changed
// goal, language or accent redraws the widget; changed reminder days or time move the phone's own reminders, when
// they are on. ctx.phone is what Settings and the Workout reminders sheet use; null in a browser.

import { createHealth } from '../native/health.js';
import { linkWeights } from '../native/health-weights.js';
import { createPhone, reminderAlarm, widgetWeek } from '../native/phone.js';
import { t } from './strings.js';

const WIDGET_DELAY_MS = 600;   // a burst of saves and settings redraws the widget once

/**
 * @param {object} ctx the app context (events, db, settings)
 * @param {{ call: Function, on: Function, ready: Promise<object> }|null} bridge js/native/install.js nativeApp
 * @returns {object|null} ctx.phone
 */
export function startPhoneExtras(ctx, bridge) {
  if (!bridge || !ctx?.events) return null;
  const health = createHealth(bridge);
  // 3.12: the weight log (D54) and Health Connect, both ways (js/native/health-weights.js)
  const weighIns = ctx.weights ? linkWeights({ health, weights: ctx.weights,
    onWeights: (fn) => ctx.events.on('weights', fn) }) : null;
  const phone = createPhone(bridge);
  let remindOn = false;
  let timer = 0;

  const accent = () => {
    try {
      return globalThis.getComputedStyle(globalThis.document.documentElement).getPropertyValue('--c-brand').trim();
    } catch {
      return '';
    }
  };
  const drawWidget = () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const records = await ctx.db?.rides?.list?.().catch(() => null);
      if (Array.isArray(records)) phone.widget(widgetWeek(records, ctx.settings, { t, accent: accent() }));
    }, WIDGET_DELAY_MS);
  };
  const syncReminders = () => phone.remind(reminderAlarm(ctx.settings?.goals?.reminders, remindOn, t)).then((s) => {
    if (s) remindOn = s.on === true;
    return s;
  });
  const toHealth = async (record) => {
    if (!record?.id || health.status?.on !== true) return;
    const streams = await Promise.resolve(ctx.db?.streams?.get?.(record.id)).catch(() => null);
    await health.saved(record, streams ?? null);
  };

  /** The rides a sync changed that are no longer here (deleted on another device) leave Health Connect too. */
  const goneFromHealth = async (ids) => {
    if (!Array.isArray(ids) || health.status?.on !== true) return;
    for (const id of ids) {
      if (typeof id !== 'string') continue;
      const ride = await Promise.resolve(ctx.db?.rides?.get?.(id)).catch(() => undefined);
      if (ride === null) health.deleted(id);
    }
  };

  const ev = ctx.events;
  ev.on('ride-saved', (p) => {
    drawWidget();
    toHealth(p?.ride);
  });
  ev.on('ride-updated', (p) => {
    drawWidget();
    if (!p?.all) toHealth(p?.ride);   // renamed, notes, a cleaned heart rate: the new copy replaces the old one
    else if (p.reason === 'sync') goneFromHealth(p.ids);   // 3.13: deleted on another device
  });
  ev.on('ride-deleted', (p) => {
    drawWidget();
    if (typeof p?.id === 'string') health.deleted(p.id);
  });
  ev.on('settings', () => {
    drawWidget();
    if (remindOn) syncReminders();
  });

  health.check().then(() => weighIns?.pull());   // other apps' weigh-ins (a scale's) come into the log
  globalThis.document?.addEventListener?.('visibilitychange', () => {
    if (globalThis.document.visibilityState === 'visible') weighIns?.pull();
  });
  drawWidget();
  phone.remindState().then((s) => { remindOn = s?.on === true; });

  return {
    health,
    /** The app can post reminders itself (an app from before has no 'remind' feature). */
    canRemind: () => phone.has('remind'),
    remindOn: () => remindOn,
    /**
     * The sheet's "Remind me on this phone": on, with these days and time (the sheet saves them too).
     * @param {{ days: string[], time: string }} choice
     * @returns {Promise<object|null>} remind.get's state: notify false = notifications are off for Momentum
     */
    remindHere(choice) {
      remindOn = true;
      return phone.remind(reminderAlarm(choice, true, t)).then((s) => {
        if (s) remindOn = s.on === true;
        return s;
      });
    },
  };
}

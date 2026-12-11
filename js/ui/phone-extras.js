// The Android app's phone extras, wired to the app's events (ARCHITECTURE §11.7): a saved ride or workout goes to
// Health Connect when it is on and redraws the home-screen widget; a deleted one leaves Health Connect (one deleted on
// another device too, when a sync takes it away: 3.13); a changed
// goal, language, accent, widget choice or plan redraws the widget; changed reminder days or time move the phone's own reminders, when
// they are on; 3.15 (app 1.4.0) cues, alerts and events buzz as the app's own vibration (feedback.js setBuzzer).
// ctx.phone is what Settings and the Workout reminders sheet use; null in a browser.

import { createHealth } from '../native/health.js';
import { linkWeights } from '../native/health-weights.js';
import { createPhone, reminderAlarm, widgetWeek } from '../native/phone.js';
import { t } from './strings.js';
import { setBuzzer } from './feedback.js';
import { isDemo } from '../core/activity.js';
import { DATE_LOCALE } from '../core/format.js';
import { validateWidget } from '../core/screen-config.js';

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
  // 3.15 (D58): the widget's "Up next" line (your plans, as Train's Up next: today's first, else the next day's) and
  // its last activity; dates in full ("Thu 17 Dec"), so they stay true on the days the app does not run
  const nextLine = async (records, now) => {
    const [{ upNext }, un] = await Promise.all([import('../core/my-plans.js'), import('./up-next.js')]);
    const pick = upNext({ plans: un.plansOf(ctx), records, now, lookups: un.planLookups(ctx) });
    if ((pick?.kind !== 'today' && pick?.kind !== 'next') || !pick.item) return null;
    const [y, m, d] = String(pick.key).split('-').map(Number);
    return { text: t('widget.next', { day: un.shortDay(pick.key), name: un.itemName(pick.item) }),
      ends: new Date(y, m - 1, d + 1).getTime() };
  };
  const lastLine = async (records) => {
    let last = null;
    for (const r of records) {
      if (r && !isDemo(r) && Number.isFinite(r.startedAt) && (!last || r.startedAt > last.startedAt)) last = r;
    }
    if (!last) return '';
    const { recordName } = await import('./views/history.js');
    const day = new Intl.DateTimeFormat(DATE_LOCALE, { weekday: 'short', day: 'numeric', month: 'short' })
      .format(new Date(last.startedAt));
    return t('widget.last', { day, name: recordName(last) });
  };
  const quietly = (what) => (err) => {
    console.warn(`[phone] widget ${what} not worked out`, err);
    return null;
  };
  const drawWidget = () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const records = await ctx.db?.rides?.list?.().catch(() => null);
      if (!Array.isArray(records)) return;
      const items = validateWidget(ctx.settings?.display?.widget);
      const now = Date.now();
      const next = items.includes('next') ? await nextLine(records, now).catch(quietly('next')) : null;
      const last = items.includes('last') ? await lastLine(records).catch(quietly('last')) : '';
      phone.widget(widgetWeek(records, ctx.settings, { now, t, accent: accent(), next, last: last ?? '' }));
    }, WIDGET_DELAY_MS);
  };
  const syncReminders = () => phone.remind(reminderAlarm(ctx.settings?.goals?.reminders, remindOn, t,
    ctx.settings?.goals?.remindText)).then((s) => {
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
  ev.on('library', drawWidget);   // 3.15: a plan changed, so may the widget's Up next

  health.check().then(() => weighIns?.pull());   // other apps' weigh-ins (a scale's) come into the log
  globalThis.document?.addEventListener?.('visibilitychange', () => {
    if (globalThis.document.visibilityState === 'visible') weighIns?.pull();
  });
  drawWidget();
  phone.remindState().then((s) => { remindOn = s?.on === true; });
  // 3.15 (app 1.4.0): Android drops the page's own vibration when the phone has touch feedback off (the rider's
  // Pixel), so cues, alerts and events buzz as the app's own; a tap's stays the page's (feedback.js tapBuzz)
  phone.ready.then(() => { if (phone.has('vibrate')) setBuzzer((pattern) => phone.buzz(pattern)); });

  return {
    health,
    /** The app can post reminders itself (an app from before has no 'remind' feature). */
    canRemind: () => phone.has('remind'),
    /** 3.15 (D58): the app's widget shows the parts the rider chooses (app 1.4.0 on: 'widgetParts'). */
    canWidget: () => phone.has('widgetParts'),
    remindOn: () => remindOn,
    /**
     * The sheet's "Remind me on this phone": on, with these days and time (the sheet saves them too).
     * @param {{ days: string[], time: string }} choice
     * @returns {Promise<object|null>} remind.get's state: notify false = notifications are off for Momentum
     */
    remindHere(choice) {
      remindOn = true;
      return phone.remind(reminderAlarm(choice, true, t, ctx.settings?.goals?.remindText)).then((s) => {
        if (s) remindOn = s.on === true;
        return s;
      });
    },
  };
}

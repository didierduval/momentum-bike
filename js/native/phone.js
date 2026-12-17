// The Android app's home-screen widget and its reminders, web half (ARCHITECTURE §11.7). The widget shows this
// week's minutes against the weekly goal — the Train page's own numbers (weekProgress), sent to the app whenever they
// may change — and a Start ride button; from 3.15 (D58) the parts the rider chose (Settings › General › Home-screen
// widget): the week, strength days, the streak, the next planned workout, the last activity and Start. The reminders are Settings › Goals › Workout reminders: Chrome hands them to a
// calendar (js/core/calendar.js); the app can also post them itself, with the app closed, on the same days and at the
// same time. 4.1 (app 1.5.0): the trackers' reminders too, each by its name (js/ui/phone-reminders.js says what they are),
// and the barcode scanner. Pure payload builders first; createPhone() talks to the app (a no-op in a browser or an
// older app).

import { streak, weekProgress } from '../ride/insights.js';
import { validateReminders } from '../core/settings.js';
import { cleanRemindText, validateWidget } from '../core/screen-config.js';
import { fmtInt } from '../core/format.js';
import { strengthDaysThisWeek, strengthGoalShown } from '../train/strength-week.js';
import { LINK_ACTIONS, TILE_ACTIONS } from '../core/app-links.js';

/** Midnight that starts next Monday, local time: the widget shows 0 from then on until the app sends new numbers. */
export function nextWeekStart(now) {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + 7);
  return d.getTime();
}

/** Midnight that starts the day `days` after the day of `now`, local time. */
export function dayStart(now, days) {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + days);
  return d.getTime();
}

/** 4.17.0: the Monday by which the next week has to reach the goal, or the weeks in a row are over. @param {{ thisWeekMet: boolean }} st */
export const streakEnds = (st, now) => (st.thisWeekMet ? nextWeekStart(nextWeekStart(now)) : nextWeekStart(now));

/**
 * What the widget shows: { items, minutes, goal, weekEnds, title, goalText, strength, streak, streakEnds, next,
 * nextEnds, last, start ('' without the bike or without Start: no button), accent }. 3.15 (D58): `items` are the parts
 * the rider chose, top to bottom (the app shows those its size fits); a line is '' when it has nothing to say, and a
 * line with an end (epoch ms) goes once that time has come, should the app not have run since.
 * @param {object[]} records every saved record (any kind; demo records never count)
 * @param {object} settings
 * @param {{ now?: number, t: Function, accent?: string, next?: { text: string, ends: number }|null,
 *   last?: string }} opts accent: the solid accent colour ('#RRGGBB'); next: the next planned workout's line and
 *   the midnight that ends its day (phone-extras.js works it out from your plans); last: the last activity's line
 */
export function widgetWeek(records, settings, { now = Date.now(), t, accent = '', next = null, last = '' }) {
  const list = Array.isArray(records) ? records : [];
  const items = validateWidget(settings?.display?.widget);
  const wants = (k) => items.includes(k);
  const week = weekProgress(list, settings?.goals?.weeklyMinutes, now);
  const goalDays = settings?.goals?.strengthDays;
  const sw = wants('strength') && strengthGoalShown(list, goalDays) ? strengthDaysThisWeek(list, { now, goal: goalDays })
    : null;
  const st = wants('streak') ? streak(list, now, { weeklyMinutes: week.goal }) : null;
  return {
    items,
    minutes: week.minutes,
    goal: week.goal,
    weekEnds: nextWeekStart(now),
    title: t('week.title'),
    goalText: t('widget.goal', { goal: week.goal }),
    strength: sw ? t(sw.met ? 'week.strength.done' : 'week.strength.line', { days: fmtInt(sw.days), n: fmtInt(sw.goal) })
      : '',
    streak: st?.weeks ? t('cel.streak.weeks', { n: st.weeks }) : '',   // 4.17.0 (Q3): with the goal reached; short, the app cuts a long line
    streakEnds: st?.weeks ? streakEnds(st, now) : 0,
    next: wants('next') && typeof next?.text === 'string' ? next.text : '',
    nextEnds: wants('next') && Number.isFinite(next?.ends) ? next.ends : 0,
    last: wants('last') && typeof last === 'string' ? last : '',
    start: wants('start') && settings?.activities?.bike !== false ? t('ready.start') : '',
    accent: /^#[0-9a-f]{6}$/i.test(String(accent).trim()) ? String(accent).trim() : '',
  };
}

// ---- 4.16: the widgets' other contents and the app's shortcuts (js/ui/glance.js, js/core/app-links.js) ---------------

/** The widgets' tiles: Today's trackers (js/ui/tiles/), in the order the widgets' setup lists them. */
export const GLANCE_TILES = Object.freeze(['water', 'fasting', 'food', 'supplements', 'weight', 'measures', 'height']);

/** A body's value stays true after its day (the last weigh-in); the day's (water, food, vitamins) mean nothing then. */
const KEEPS = Object.freeze(['fasting', 'weight', 'measures', 'height']);

/** A widget's words: a string, at most `max` long, without soft hyphens (a widget's line never breaks). */
const text = (v, max) => (typeof v === 'string' ? v.replace(/\u00AD/g, '').slice(0, max) : '');

/**
 * One widget content as the app draws it: a Today tile's data (js/ui/tile.js TileData), or the week's, the streak's…
 * `act` is the action link its button does (a tile's own +: its id), `action` the button's words; `ends` (epoch ms)
 * is when its day is over: then a day's value shows a dash, a kept one stays without its line (`keep`).
 * @param {string} id @param {object} data
 * @param {{ title: string, href?: string, ends?: number, act?: string, action?: string }} o
 */
export function glanceItem(id, data, { title, href = '', ends = 0, act = null, action = null }) {
  const share = typeof data?.share === 'number' && Number.isFinite(data.share) ? Math.max(0, Math.min(1, data.share)) : null;
  const own = TILE_ACTIONS.includes(id) && typeof data?.action?.label === 'string';
  const link = act ?? (own ? id : '');
  return { title: text(title, 40), value: text(data?.value, 40), unit: text(data?.unit, 12), sub: text(data?.sub, 80),
    share, done: data?.done === true, act: LINK_ACTIONS.includes(link) ? link : '',
    action: text(action ?? (own ? data.action.label : ''), 40), href: text(data?.href ?? href, 60),
    ends: Number.isFinite(ends) ? ends : 0, keep: KEEPS.includes(id) };
}

/** The words of every action link: short (the menu, a pinned icon, a widget's button), long (the menu when it has room). */
export function linkWords(t) {
  return Object.fromEntries(LINK_ACTIONS.map((a) => [a, { short: t(`link.${a}`), long: t(`link.${a}.long`) }]));
}

/**
 * What shortcuts.set gets: the chosen actions in their order, with their words in the app's language.
 * @param {string[]} actions @param {Function} t
 */
export function shortcutItems(actions, t) {
  const words = linkWords(t);
  return (Array.isArray(actions) ? actions : []).filter((a) => LINK_ACTIONS.includes(a)).map((id) => ({ id, ...words[id] }));
}

/**
 * What remind.set gets: the saved days and time, on only with a day, and the notification's words.
 * @param {unknown} reminders settings.goals.reminders
 * @param {boolean} on the rider asked for reminders on this phone
 * @param {Function} t
 * @param {unknown} [words] settings.goals.remindText (3.15): the reminder's own words; '' = "Time to move"
 */
export function reminderAlarm(reminders, on, t, words = '') {
  const r = validateReminders(reminders);
  const own = cleanRemindText(words);   // 3.15 (D58): the rider's own words, else "Time to move"
  return { on: on === true && r.days.length > 0, days: r.days, time: r.time, title: t('remind.event.title'),
    text: own || t('remind.event.alarm') };
}

/**
 * @param {{ call: Function, ready: Promise<object> }|null} bridge
 * @returns {{ ready: Promise<void>, has: (feature: string) => boolean, widget: (week: object) => Promise<any>,
 *   remindState: () => Promise<object|null>, remind: (alarm: object) => Promise<object|null>,
 *   reminders: () => Promise<object|null>, putReminder: (reminder: object) => Promise<object|null>,
 *   exactTimes: () => Promise<any>, scan: () => Promise<{ code: string|null, loading: boolean }|null>,
 *   takeActions: () => Promise<object|null>, doneActions: (seqs: number[]) => Promise<any>,
 *   remindPrefs: (prefs: object) => Promise<object|null>, onAction: (fn: Function) => Function,
 *   buzz: (pattern: number[]) => Promise<any> }}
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
    /** 4.1 (app 1.5.0): the reminders it keeps by name: { exact, notify, items: [{ name, next }] }. */
    async reminders() {
      await ready;
      if (!features.has('reminders')) return null;
      return bridge.call('remind.list').catch(quiet('remind.list'));
    },
    /**
     * Keep one reminder by its name, whole, or take it away (`on: false`). @returns reminders()'s answer, null: not done
     * @param {{ name: string, on: boolean, ask?: boolean, channel?: string, title?: string, text?: string, hash?: string,
     *   at?: number|null, slots?: { time: string, days: string[], until: string|null, quiet: number }[] }} reminder
     */
    async putReminder(reminder) {
      await ready;
      if (!features.has('reminders')) return null;
      return bridge.call('remind.put', reminder).catch(quiet('remind.put'));
    },
    /** Android's page where the rider lets Momentum's reminders come to the minute. */
    async exactTimes() {
      await ready;
      if (!features.has('reminders')) return null;
      return bridge.call('remind.exact').catch(quiet('remind.exact'));
    },
    /**
     * The buttons tapped in reminders (app 'remindActions', reminder-actions.js), oldest first, not done yet: { items:
     * [{ seq, name, id, at, due, value }] }; null without the feature.
     */
    async takeActions() {
      await ready;
      if (!features.has('remindActions')) return null;
      return bridge.call('remind.actions').catch(quiet('remind.actions'));
    },
    /** These are done: the app forgets them. @param {number[]} seqs */
    async doneActions(seqs) {
      await ready;
      if (!features.has('remindActions')) return null;
      return bridge.call('remind.done', { seqs }).catch(quiet('remind.done'));
    },
    /**
     * The app's quiet hours and Later, with Later's word: reminders()'s answer, with `prefs`.
     * @param {{ quiet: { from: string, to: string }|null, later: number, laterLabel: string }} prefs
     */
    async remindPrefs(prefs) {
      await ready;
      if (!features.has('remindActions')) return null;
      return bridge.call('remind.prefs', prefs).catch(quiet('remind.prefs'));
    },
    /** A button was tapped while the page is there. @param {Function} fn @returns {Function} off */
    onAction(fn) {
      return bridge.on('remind.action', fn) ?? (() => {});
    },
    /** 4.1 (app 1.5.0): Google's barcode scanner over the app. code null: the rider went back; null: it did not work. */
    async scan() {
      await ready;
      if (!features.has('scan')) return null;
      return bridge.call('scan.code').catch(quiet('scan.code'));
    },
    /**
     * 3.15 (app 1.4.0): buzz as the app's own vibration (app.vibrate), which Android counts as a notification's, not
     * as touch feedback like the page's (feedback.js setBuzzer). Null without the feature (an app before 1.4.0).
     * @param {number[]} pattern ms, [on, off, on, …]
     */
    buzz(pattern) {
      if (!features.has('vibrate')) return Promise.resolve(null);
      return bridge.call('app.vibrate', { pattern }).catch(quiet('app.vibrate'));
    },
    /**
     * 4.16: the app icon's menu (as many as the phone shows) and the copies on the home screen, in the app's language.
     * @param {{ id: string, short: string, long: string }[]} items
     * @param {Record<string, { short: string, long: string }>} words every action's (the home screen's copies)
     * @returns {Promise<{ max: number, pin: boolean }|null>}
     */
    async shortcuts(items, words) {
      await ready;
      if (!features.has('shortcuts')) return null;
      return bridge.call('shortcuts.set', { items, words }).catch(quiet('shortcuts.set'));
    },
    /** 4.16: Android's own "Add to home screen" for one. @returns {Promise<{ asked: boolean }|null>} */
    async pinShortcut(item) {
      await ready;
      if (!features.has('shortcuts')) return null;
      return bridge.call('shortcuts.pin', item).catch(quiet('shortcuts.pin'));
    },
    /** 4.4 (app 1.7.0): the film the camera app took for "Film it" was looked at: the app deletes it. */
    filmDone() {
      if (!features.has('film')) return Promise.resolve(null);
      return bridge.call('app.filmDone', {}).catch(quiet('app.filmDone'));
    },
  };
}

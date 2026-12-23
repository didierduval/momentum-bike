// The settings as data (4.6, ARCHITECTURE §10 D69; the lists: 2.1, D39): the pages of Settings, the rows of each in order,
// and for every row its name, its explanation and when it shows. views/settings.js builds its pages from these lists; the
// search (js/ui/search-index.js) reads them to find every setting without loading that page. That each name here is the
// one the page shows, and that a row hidden here is hidden there: tests/search-settings-4-6.test.mjs.

import { STRINGS, t } from './strings.js';
import { healthMore, healthRow } from '../native/health.js';   // the Android app's Health Connect rows (§11.7)
import { isDemoRide } from '../ride/metrics.js';
import { strengthGoalShown } from '../train/strength-week.js';   // 2.1 H7: the strength-days rule (D38)
import { consentSyncs } from '../cloud/consent.js';   // 4.14 (D78): the Sync row only with the account's consent

/**
 * The ten pages, in the hub's order (personal → activities → app-wide → devices and data → about): each one's
 * `?section=` key and the icon of its hub row. A page's title is `set.group.<key>`, its summary line hubSummaries().
 */
export const HUB_PAGES = Object.freeze([
  Object.freeze({ key: 'account', icon: 'cloud' }),   // 3.10 (§12): sign in, sync, sign out, delete the account
  Object.freeze({ key: 'profile', icon: 'user' }),
  Object.freeze({ key: 'goals', icon: 'target' }),
  Object.freeze({ key: 'ride', icon: 'bike' }),
  Object.freeze({ key: 'strength', icon: 'dumbbell' }),
  Object.freeze({ key: 'general', icon: 'globe' }),
  Object.freeze({ key: 'appearance', icon: 'palette' }),   // 3.7 (D53): Theme, Accent colour, Zone colours
  Object.freeze({ key: 'sound', icon: 'volume' }),
  Object.freeze({ key: 'devices', icon: 'bluetooth' }),
  Object.freeze({ key: 'data', icon: 'download' }),
  Object.freeze({ key: 'tour', icon: 'help' }),   // 4.10 (D74): the walkthrough; its [?] is this icon
  Object.freeze({ key: 'about', icon: 'info' }),
]);

/** The `?section=` keys of the pages. */
export const PAGE_KEYS = Object.freeze(HUB_PAGES.map((p) => p.key));

/**
 * Every page's rows, in order, as lists: [sub-heading key or null, row ids]. The order inside a page: the rows
 * changed most first, then calibration, a test right after what it tests, a conditional row right under its switch,
 * destructive rows last. Every row of 1.5 is here once, except My workouts and Training plan (the Workouts tab);
 * 2.1 adds Height, Strength days, Pedalling beat, the Strength page and Full screen's own help. Strength has one rest
 * row: an exercise has one rest, after each set and before the next exercise, so a "Rest between exercises"
 * (`strength.restMoveSec`, kept in the settings) would change nothing (2.1 fix C-settings).
 */
export const PAGE_LISTS = Object.freeze({
  account: [[null, ['account', 'consent', 'syncNow', 'signOut', 'deleteAccount']]],   // 3.10 accounts and sync (UX §7.67), 4.14 consent
  profile: [[null, ['name', 'weight', 'height', 'age', 'sex', 'maxHr', 'restHr', 'hrZones']]],
  goals: [[null, ['setup', 'weekly', 'strengthDays', 'reminders']]],   // 4.9 (D72): Set up my goals
  // 3.15 (D58): Floating numbers, under Ride screen
  ride: [[null, ['ftp', 'autoStart', 'autoPause', 'autoLap', 'layout', 'float', 'numberSize', 'autoLock', 'beat',
    'keepAwake']]],
  strength: [[null, ['restSet', 'prepSec', 'switchSec', 'adjustSec', 'autoNext', 'repSets', 'weightStep', 'figureLook',
    'figures', 'equipment']]],   // 3.6 adjustSec: − and + buttons
  // 3.2 (E8) Activities; health: the app (§11.7), healthMore (4.3, D66): what it could share too; 3.15 (D58):
  // Notifications, and the app's Home-screen widget
  general: [[null, ['language', 'units', 'fullscreen', 'activities', 'notices', 'allReminders', 'widget', 'shortcuts', 'health', 'healthMore']]],   // allReminders: docs/reminders.md
  appearance: [[null, ['theme', 'accent', 'zoneColors']]],   // 3.7 (D53): Theme and Zone colours came from General
  sound: [[null, ['sounds', 'haptics', 'voice', 'voiceEvery', 'test']],
    ['set.group.alerts', ['alertTime', 'alertDistance', 'alertHr', 'alertWith', 'alertTry', 'notify']]],
  devices: [[null, ['useBike', 'bike', 'levels', 'power', 'calibration', 'speed', 'kcal', 'demo', 'notListed', 'diagnostics']],
    ['set.group.strap', ['strap']]],
  data: [[null, ['backup', 'restore', 'storage', 'recalc', 'demoDelete', 'deleteAll']]],
  tour: [[null, ['tourWhole', 'tourFirst', 'tourFull', 'tourButton', 'tourHint']]],   // 4.10 (D74)
  about: [[null, ['install', 'version', 'releases', 'shareApp', 'about']]],   // 2.10.2 Share Momentum
});

/**
 * A page's row ids, in order (its lists joined).
 * @param {string} page one of PAGE_KEYS
 * @returns {string[]}
 */
export function pageRows(page) {
  return Object.hasOwn(PAGE_LISTS, page) ? PAGE_LISTS[page].flatMap(([, rows]) => rows) : [];
}

/**
 * The hash of a page (its hub row's link). @param {string} page
 * @returns {string}
 */
export function pageHash(page) {
  return `#/settings?section=${encodeURIComponent(page)}`;
}

/**
 * Whether Settings › Goals shows the Strength days row: once a strength workout exists on this phone, whatever the
 * goal — H7's strengthGoalShown() asked as if the goal were on, so the row stays to turn an Off goal on again (the
 * week card, Progress and the summary hide the goal at 0). Null records (not loaded yet) hide it.
 * @param {object[]|null} records every record (db.rides.list())
 * @param {{ goalShown?: (records: object[], goal: number) => boolean }} [deps]
 * @returns {boolean}
 */
export function strengthDaysRowShown(records, { goalShown = strengthGoalShown } = {}) {
  if (!Array.isArray(records)) return false;
  try {
    return goalShown(records, 1) === true;
  } catch (err) {
    console.error('[settings] strengthGoalShown', err);
    return false;
  }
}

/** The hash of one setting: its page opens with the row in sight and marked (4.6). @param {string} page @param {string} row */
export const rowHash = (page, row) => `${pageHash(page)}&row=${encodeURIComponent(row)}`;

/** The page a row is on, or null. @param {string} row @returns {string|null} */
export const pageOfRow = (row) => PAGE_KEYS.find((page) => pageRows(page).includes(row)) ?? null;

/**
 * Each row's name: the copy key of its title. Three rows are called after something of the rider's once it is known — the
 * account's address, the bike, the strap —; the name here is the one they have before. `<key>.help` explains it.
 */
export const ROW_TITLES = Object.freeze({
  account: 'acc.row.signIn', consent: 'acc.consent.row', syncNow: 'acc.sync', signOut: 'acc.signOut', deleteAccount: 'acc.delete',
  name: 'set.you.name', weight: 'set.you.weight', height: 'set.you.height', age: 'set.you.born', sex: 'set.you.sex',
  maxHr: 'set.you.maxHr', restHr: 'set.you.restHr', hrZones: 'set.you.hrZones',
  setup: 'setup.again', weekly: 'set.goals.weekly', strengthDays: 'set.goals.strengthDays', reminders: 'set.goals.reminders',
  ftp: 'set.you.ftp', autoStart: 'set.riding.autoStart', autoPause: 'set.riding.autoPause', autoLap: 'set.riding.autoLap',
  layout: 'set.riding.layout', float: 'scr.float.title', numberSize: 'set.riding.numberSize', autoLock: 'set.riding.autoLock',
  beat: 'set.riding.beat', keepAwake: 'set.riding.keepAwake',
  restSet: 'set.strength.restSet', prepSec: 'wopt.prep', switchSec: 'play.switch', adjustSec: 'play.adjust',
  autoNext: 'wopt.autoNext', repSets: 'wopt.repSets', weightStep: 'set.strength.weightStep', figureLook: 'wopt.figureLook',
  figures: 'wopt.figures',
  equipment: 'set.strength.equipment',
  language: 'set.lang.title', units: 'set.you.units', fullscreen: 'set.general.fullscreen', activities: 'set.activities',
  notices: 'scr.notify.title', allReminders: 'rem.title', widget: 'scr.widget.title', shortcuts: 'sc.title', health: 'set.data.health', healthMore: 'health.more',
  theme: 'set.app.theme', accent: 'set.accent', zoneColors: 'set.app.zoneColors',
  sounds: 'set.sound.sounds', haptics: 'set.sound.haptics', voice: 'set.sound.voice', voiceEvery: 'set.sound.voiceEvery',
  test: 'set.sound.test', alertTime: 'set.alerts.time', alertDistance: 'set.alerts.distance', alertHr: 'set.alerts.hr.title',
  alertWith: 'set.alerts.with', alertTry: 'set.alerts.try', notify: 'set.alerts.notify',
  useBike: 'set.nobike.row', bike: 'bike.yourBike', levels: 'set.bike.levels', power: 'set.bike.power',
  calibration: 'set.bike.calibration', speed: 'set.bike.speed', kcal: 'set.bike.kcal', demo: 'set.bike.demo',
  notListed: 'set.app.help', diagnostics: 'set.bike.diagnostics', strap: 'set.strap.device.add',
  backup: 'set.data.backup', restore: 'set.data.restore', storage: 'set.data.storage', recalc: 'set.data.recalc',
  demoDelete: 'set.data.demoDelete', deleteAll: 'set.data.deleteAll',
  tourWhole: 'tour.set.whole', tourFirst: 'tour.set.first', tourFull: 'tour.set.full', tourButton: 'tour.set.button', tourHint: 'tour.set.hint',
  install: 'set.app.install', version: 'set.app.version', releases: 'set.rel.row', shareApp: 'set.app.share.row',
  about: 'set.app.about',
});

/** What Health Connect could get too, in words (the row's own name, 4.3). */
const moreParts = (ctx) => healthMore(ctx.phone?.health?.status ?? null).map((part) => t(`health.part.${part}`)).join(', ');

const signedIn = (ctx) => !!ctx.cloud?.auth?.user?.();
/** 4.14 (D78): the Sync row only while the account's consent lets sync run. */
const syncing = (ctx) => signedIn(ctx) && consentSyncs(ctx.cloud?.consent?.state?.() ?? 'given');

/** When a row shows; the others always do. `records`: every record, null while they are not read yet. */
const SHOWN = Object.freeze({
  consent: signedIn, syncNow: syncing, signOut: signedIn, deleteAccount: signedIn,
  strengthDays: (ctx, records) => strengthDaysRowShown(records),
  widget: (ctx) => !!ctx.phone?.canWidget?.(),
  shortcuts: (ctx) => !!ctx.phone?.canShortcuts?.(),   // 4.16
  health: (ctx) => !healthRow(ctx.phone?.health?.status ?? null).hidden,
  healthMore: (ctx) => moreParts(ctx) !== '',
  voiceEvery: (ctx) => ctx.settings?.feedback?.voice === true,
  tourHint: (ctx) => ctx.settings?.tour?.button !== false,
  demoDelete: (ctx, records) => Array.isArray(records) && records.some((r) => r && isDemoRide(r)),
});

/** A row that another one switches on: while that is off, the page shows only the switch. */
const SWITCHED_BY = Object.freeze({ voiceEvery: 'voice', tourHint: 'tourButton' });

/**
 * One setting as the page shows it now.
 * @param {string} id a row of PAGE_LISTS @param {object} ctx app context @param {object[]|null} [records]
 * @returns {{ id: string, page: string, name: string, label: string, help: string, shown: boolean, switch: string|null }}
 *   label: the name's copy key; switch: the row to turn on first, while it is off
 */
export function settingRow(id, ctx, records = null) {
  const key = ROW_TITLES[id];
  const shown = SHOWN[id]?.(ctx, records) ?? true;
  const name = id === 'healthMore' ? t(key, { what: moreParts(ctx) })
    : id === 'account' && signedIn(ctx) ? t('set.group.account') : t(key);
  const help = typeof STRINGS[`${key}.help`] === 'string' ? t(`${key}.help`, {}) : '';
  return { id, page: pageOfRow(id), name, label: key, help, shown, switch: shown ? null : SWITCHED_BY[id] ?? null };
}

// The walkthrough as data (4.10, ARCHITECTURE §10 D74, UX §7.82): the pages in the order of the whole tour, and for each the
// things worth a word. js/ui/tour.js shows them on the real page; js/ui/page-head.js puts the [?] on every page that has a
// line here. A new feature joins with one line and its two texts:
//
//   step('photo', 'camera', '[data-fk="photo"]')   →   'tour.food.photo' (its name) and 'tour.food.photo.s' (12 words at most)
//
// `at` is a CSS selector, or a list of them: the first one that is in sight counts. A step whose element is not there (nothing
// logged yet, switched off) is left out without a gap. Pure: tests/tour-4-10.test.mjs checks pages, texts and elements.

import { isMinor } from './health-age.js';
import { activityOn } from './settings.js';
import { ageGate, bornOf } from './social.js';

/**
 * @typedef {object} TourStep
 * @property {string} id its texts: tour.<page>.<id> and tour.<page>.<id>.s
 * @property {string} icon a sprite symbol
 * @property {readonly string[]} at CSS selectors, the best one first
 * @property {boolean} [more] only in the thorough tour
 * @property {boolean} [adult] not under 18 (D60)
 * @property {string} [instead] only while that other step of its page has no element
 *
 * @typedef {object} TourPage
 * @property {string} id
 * @property {string} icon
 * @property {string} label the copy key of its name
 * @property {string} hash its address
 * @property {readonly string[]} routes the router's names of it (without a ?section=)
 * @property {(settings: object, now: number) => boolean} [shown] whether the rider has this page (default: always)
 * @property {boolean} [own] only from its own [?], never on the way through the whole app
 * @property {readonly TourStep[]} steps
 */

const step = (id, icon, at, o = {}) => Object.freeze({ id, icon, at: Object.freeze([at].flat()), ...o });
const more = { more: true };
const adult = { adult: true };
const page = (id, icon, label, steps, o = {}) => Object.freeze({ id, icon, label, hash: `#/${id}`, routes: Object.freeze([id]), steps: Object.freeze(steps), ...o });
const on = (...kinds) => (settings) => kinds.some((kind) => activityOn(settings, kind));

const FIND = step('find', 'search', '[data-fk="find"]');

/** @type {readonly TourPage[]} */
export const TOUR_PAGES = Object.freeze([
  page('today', 'home', 'today.tab.today', [
    step('next', 'play', ['.dnext', '.tr-today']),
    step('week', 'calendar', '.dweek', more),
    step('eat', 'apple', '.dayp__group--eat'),
    step('body', 'body', '.dayp__group--body', more),
    step('all', 'map', '.launch'),
    step('tiles', 'edit', '[data-fk="tiles-edit"]'),
    FIND,
    step('settings', 'settings', '.head-gear'),
    step('tabs', 'activity', '#tabs', more),
  ]),
  page('train', 'activity', 'today.tab.train', [
    step('next', 'play', '.upnext-slot .tr-today'),
    step('kinds', 'dumbbell', '.tr-tiles'),
    step('find', 'search', '.wt-find'),
    step('sessions', 'route', '[aria-labelledby="tr-sessions"]', more),
    step('week', 'calendar', '.tr-week', more),
    step('create', 'plus', '[data-fk="create"]'),
  ], { hash: '#/workouts', routes: Object.freeze(['workouts']) }),
  page('create', 'calendar', 'tab.create', [
    step('plans', 'calendar', '[aria-labelledby="wt-plans"]'),
    step('combos', 'route', '[aria-labelledby="wt-combos"]'),
    step('kinds', 'dumbbell', '[aria-labelledby="wt-kinds"]'),
    step('exercises', 'stretch', '[aria-labelledby="wt-exercises"]'),
    step('new', 'plus', '[data-fk="new"]'),
  ]),
  page('machines', 'bike', 'train.kind.machines', [
    step('pick', 'bike', '.page > .subtabs'),
    step('connect', 'bluetooth', ['.bikecard', '.unsupported', '.mc .od-card']),
    step('goal', 'target', '.card.today'),
    step('laps', 'flag', '[data-fk="laps"]', more),
    step('workouts', 'workout', '.bikep-workouts'),
    step('belt', 'speed', '.mc-beltset', more),
  ], { hash: '#/ride', routes: Object.freeze(['ride', 'machine']), shown: on('bike', 'machines') }),
  page('outdoor', 'route', 'train.kind.outdoor', [
    step('sport', 'walk', '.od-sports'),
    step('workout', 'workout', '[data-fk="workout"]'),
    step('gps', 'pin', '.od-card', more),
    step('start', 'play', '[data-fk="start"]'),
  ], { shown: on('outdoor') }),
  page('food', 'food', 'today.feat.food', [
    step('day', 'calendar', '.trk-day', more),
    step('left', 'food', ['.food-hero__row', '.food-hero']),
    step('add', 'plus', '[data-fk="food-add"]'),
    step('meals', 'apple', '.food-meal', more),
    step('goal', 'target', '[data-fk="food-target"]', adult),
  ]),
  page('water', 'drop', 'today.feat.water', [
    step('ring', 'drop', '.trk-hero__ring'),
    step('quick', 'plus', '.trk-quick'),
    step('goal', 'target', '[data-fk="water-settings"]'),
    step('remind', 'clock', '[data-fk="water-remind"]'),
  ]),
  page('fasting', 'fasting', 'today.feat.fasting', [
    step('plan', 'clock', ['.fast-choose', '.fast-chip']),
    step('start', 'play', ['[data-fk="fast-start"]', '[data-fk="fast-end"]']),
    step('stages', 'ring', '.fast-stages', more),
    step('add', 'edit', '[data-fk="fast-add"]', more),
  ]),
  page('supplements', 'pill', 'today.feat.supplements', [
    step('doses', 'check', ['.supp-dose-row', '.supp-empty']),
    step('add', 'plus', '[data-fk="supp-add"]'),
    step('remind', 'clock', '[data-fk="supp-remind"]'),
    step('blood', 'drop', '[aria-labelledby="labs"]', { ...more, ...adult }),
  ]),
  page('weight', 'weight', 'today.feat.weight', [
    step('add', 'plus', ['[data-fk="weigh-now"]', '[data-fk="weigh-add"]']),
    step('graph', 'progress', '.wgt-graph'),
    step('goal', 'target', '.wgt-goal', adult),
    step('energy', 'flame', '.wgt-energy', { ...more, ...adult }),
    step('remind', 'clock', '[data-fk="weigh-remind"]', more),
  ]),
  page('measures', 'tape', 'today.feat.measures', [
    step('add', 'plus', '[data-fk="msr-add"]'),
    step('fat', 'body', '.msr-fat', adult),
    step('rows', 'progress', ['.msr-graph', '.msr-rows'], more),
  ]),
  page('height', 'height', 'today.feat.height', [
    step('who', 'user', '.hgt-who'),
    step('add', 'plus', '[data-fk="height-add"]'),
    step('chart', 'progress', '.hgt-chart'),
    step('parents', 'height', '[data-fk="height-parents"]', more),
  ]),
  page('progress', 'progress', 'tab.progress', [
    step('health', 'heart', '.hweek', more),
    step('stats', 'trophy', '.prog-stats'),
    step('month', 'calendar', '.month'),
    step('list', 'history', '.wk'),
    step('empty', 'dumbbell', '[data-fk="empty-train"]'),
    step('backup', 'download', '.page__actions [aria-haspopup="dialog"]:not([data-fk])', more),
  ], { routes: Object.freeze(['progress', 'history']) }),
  page('coach', 'sparkle', 'today.feat.coach', [
    step('setup', 'key', '.ai-setup'),
    step('ask', 'voice', '.ai-ask'),
    step('maker', 'dumbbell', '[data-fk="ai-maker"]'),
    step('reviews', 'calendar', '[data-fk="ai-reviews"]'),
    step('sent', 'shield', '[data-fk="ai-sent"]'),
  ], { shown: (settings, now) => !isMinor(settings, now) }),
  page('friends', 'users', 'soc.title', [   // 4.12 (D76): before anybody took part only the first one is there
    step('try', 'play', '[data-fk="demo-start"]'),
    step('me', 'user', '[data-fk="me"]'),
    step('live', 'megaphone', '[data-fk^="live-"]'),
    step('share', 'plus', '[data-fk="feed-share"]'),
    step('tabs', 'trophy', '.page > .subtabs'),
  ], { shown: (settings, now) => ageGate(bornOf(settings?.profile), now) !== 'no' }),
  page('settings', 'settings', 'set.title', [
    step('find', 'search', '.hub-find'),
    step('account', 'cloud', '[data-page="account"]'),
    step('goals', 'target', '[data-page="goals"]'),
    step('appearance', 'palette', '[data-page="appearance"]'),
    step('sound', 'volume', '[data-page="sound"]', more),
    step('devices', 'bluetooth', '[data-page="devices"]', more),
    step('data', 'download', '[data-page="data"]'),
    step('tour', 'help', '[data-page="tour"]'),
  ]),
  // 4.11 (D75): a test page for now, so the whole tour leads nobody to prices
  page('plan', 'crown', 'lvl.title', [
    step('now', 'crown', '.lvl-now'),
    step('compare', 'check', '[data-fk="lvl-compare"]'),
    step('try', 'user', '.lvl-as'),
    step('promo', 'tag', '.lvl-switch'),
    step('admin', 'settings', '[data-fk="lvl-admin"]', more),
    step('end', 'close', '[data-fk="lvl-end"]'),
  ], { own: true }),
]);

/**
 * The first tour, after the setup: seven steps on three pages. It stays on Today as long as it can and passes every page once,
 * so that nothing jumps to and fro. `week` and `kinds` stand in for `day` and `start` while nothing is planned, a tab of the bar
 * for tiles the rider switched off.
 */
export const FIRST_TOUR = Object.freeze([
  Object.freeze({ page: 'today', ...step('day', 'home', ['.dnext', '.tr-today']) }),
  Object.freeze({ page: 'today', ...step('week', 'calendar', '.dweek', { instead: 'day' }) }),
  Object.freeze({ page: 'today', ...step('eat', 'apple', ['.dayp__group--eat', '#tabs a[href="#/food"]']) }),
  Object.freeze({ page: 'today', ...step('body', 'body', ['.dayp__group--body', '#tabs a[href="#/weight"]']) }),
  Object.freeze({ page: 'today', ...step('friends', 'users', '#tabs a[href="#/friends"]') }),   // 4.15 (D79): from 16
  Object.freeze({ page: 'today', ...step('progress', 'progress', '#tabs a[href="#/progress"]', { instead: 'friends' }) }),   // under 16
  // 4.17.0: not a later day's line, which has no ▶: `kinds` then
  Object.freeze({ page: 'train', ...step('start', 'play', '.upnext-slot .tr-today:not(.tr-today--next)') }),
  Object.freeze({ page: 'train', ...step('kinds', 'dumbbell', '.tr-tiles', { instead: 'start' }) }),
  Object.freeze({ page: 'progress', ...step('find', 'search', ['[data-fk="find"]']) }),
  Object.freeze({ page: 'progress', ...step('help', 'help', ['[data-fk="tour"]']) }),
]);

/** A page by its name. @param {string} id @returns {TourPage|null} */
export const tourPage = (id) => TOUR_PAGES.find((p) => p.id === id) ?? null;

/** The page of a route: its first page only, never a section, a ride or a sheet's own address. @param {{ route: string, id?: string|null, query?: object }|null} r */
export function pageOfRoute(r) {
  if (!r || r.id || r.query?.section || r.query?.kind) return null;
  return TOUR_PAGES.find((p) => p.routes.includes(r.route)) ?? null;
}

/** Whether the rider has that page at all. @param {TourPage} p @param {object} settings @param {number} now */
const hasPage = (p, settings, now) => !p.shown || p.shown(settings, now);

/**
 * The steps of a page for this rider. Whether each has its element is the page's business (js/ui/tour.js).
 * @param {string} id @param {{ settings: object, now: number }} o @returns {readonly TourStep[]}
 */
export function stepsOf(id, { settings, now }) {
  const p = tourPage(id);
  if (!p || !hasPage(p, settings, now)) return [];
  const young = isMinor(settings, now);
  return p.steps.filter((s) => (!s.more || settings?.tour?.full !== false) && (!s.adult || !young));
}

/** The page after this one in the whole tour, or null at its end. @param {string} id @param {{ settings: object, now: number }} o */
export function pageAfter(id, { settings, now }) {
  const at = TOUR_PAGES.findIndex((p) => p.id === id);
  return at < 0 ? null : TOUR_PAGES.slice(at + 1).find((p) => !p.own && hasPage(p, settings, now)) ?? null;
}

/** The copy keys of a step: its name and its line. @param {string} id a page, or 'first' @param {{ id: string }} s */
export const stepKeys = (id, s) => [`tour.${id}.${s.id}`, `tour.${id}.${s.id}.s`];

// Every place of the app in one list (4.0, ARCHITECTURE §10 D61): its group, its name, its icon and its address. Today's
// "All features", the sub-tabs of Nutrition and Body, the search (4.6, js/ui/search-index.js) and the three-tap rule's test
// (tests/health-base-4-0.test.mjs) read it. And the links of the Progress page. Pure.

import { isDemo, isOutdoor, isRide, isStrength } from './activity.js';
import { activityOn } from './settings.js';
import { ageGate, bornOf } from './social.js';

/** The groups, in the order "All features" shows them; each name is the copy key `today.group.<id>`. */
export const FEATURE_GROUPS = Object.freeze(['move', 'eat', 'body', 'insight', 'friends', 'app']);   // 4.12 friends (D76)

const on = (kind) => (settings) => activityOn(settings, kind);
const social = (settings) => ageGate(bornOf(settings?.profile), Date.now()) !== 'no';

/**
 * @typedef {object} Feature
 * @property {string} id
 * @property {string} group a FEATURE_GROUPS id
 * @property {string} icon a sprite symbol
 * @property {string} label its copy key
 * @property {string} href its address
 * @property {boolean} [sub] a page of its tab's sub-tabs (Nutrition, Body)
 * @property {(settings: object) => boolean} [shown] whether the rider uses it (default: always)
 * @property {boolean} [search] found by the search only (4.12): a part of a page that is in the list itself
 */

/** @type {readonly Feature[]} */
export const FEATURES = Object.freeze([
  // 4.0.1 (D63): the bike, the treadmill, the rower and the cross-trainer are one place; it opens the machine shown last
  // (../ui/machine-tabs.js), the bike at first
  { id: 'machines', group: 'move', icon: 'bike', label: 'train.kind.machines', href: '#/ride',
    shown: (settings) => activityOn(settings, 'bike') || activityOn(settings, 'machines') },
  { id: 'outdoor', group: 'move', icon: 'route', label: 'train.kind.outdoor', href: '#/outdoor', shown: on('outdoor') },
  { id: 'strength', group: 'move', icon: 'dumbbell', label: 'today.feat.strength', href: '#/workouts?section=strength', shown: on('strength') },
  { id: 'stretch', group: 'move', icon: 'stretch', label: 'train.kind.stretch', href: '#/workouts?section=stretch', shown: on('stretch') },
  { id: 'mobility', group: 'move', icon: 'mobility', label: 'train.kind.mobility', href: '#/workouts?section=mobility', shown: on('mobility') },   // 4.20
  { id: 'yoga', group: 'move', icon: 'yoga', label: 'train.kind.yoga', href: '#/workouts?section=yoga', shown: on('yoga') },
  { id: 'pilates', group: 'move', icon: 'pilates', label: 'train.kind.pilates', href: '#/workouts?section=pilates', shown: on('pilates') },
  { id: 'create', group: 'move', icon: 'calendar', label: 'train.create', href: '#/create' },
  { id: 'food', group: 'eat', icon: 'food', label: 'today.feat.food', href: '#/food', sub: true },
  { id: 'water', group: 'eat', icon: 'drop', label: 'today.feat.water', href: '#/water', sub: true },
  { id: 'fasting', group: 'eat', icon: 'fasting', label: 'today.feat.fasting', href: '#/fasting', sub: true },
  { id: 'supplements', group: 'eat', icon: 'pill', label: 'today.feat.supplements', href: '#/supplements', sub: true },
  { id: 'weight', group: 'body', icon: 'weight', label: 'today.feat.weight', href: '#/weight', sub: true },
  { id: 'measures', group: 'body', icon: 'tape', label: 'today.feat.measures', href: '#/measures', sub: true },
  { id: 'height', group: 'body', icon: 'height', label: 'today.feat.height', href: '#/height', sub: true },
  { id: 'history', group: 'insight', icon: 'progress', label: 'prog.title', href: '#/progress' },
  { id: 'badges', group: 'insight', icon: 'medal', label: 'badge.title', href: '#/badges' },
  { id: 'challenges', group: 'insight', icon: 'trophy', label: 'today.feat.challenges', href: '#/stats?only=challenges' },
  { id: 'coach', group: 'insight', icon: 'sparkle', label: 'today.feat.coach', href: '#/coach' },
  // 4.12 (D76): the friends' page, four pages side by side; not under 16
  { id: 'feed', group: 'friends', icon: 'feed', label: 'soc.tab.feed', href: '#/friends', sub: true, shown: social },
  { id: 'friends', group: 'friends', icon: 'users', label: 'soc.tab.people', href: '#/friends?tab=people', sub: true, shown: social },
  { id: 'public-challenges', group: 'friends', icon: 'trophy', label: 'soc.tab.challenges', href: '#/friends?tab=challenges', sub: true, shown: social },
  { id: 'groups', group: 'friends', icon: 'group', label: 'soc.tab.groups', href: '#/friends?tab=groups', sub: true, shown: social },
  { id: 'cheers', group: 'friends', icon: 'megaphone', label: 'soc.me.cheers', href: '#/friends?open=me', search: true, shown: social },
  { id: 'social-media', group: 'friends', icon: 'video', label: 'soc.find.media', href: '#/friends?open=share', search: true, shown: social },
  { id: 'settings', group: 'app', icon: 'settings', label: 'today.feat.settings', href: '#/settings' },
  { id: 'account', group: 'app', icon: 'cloud', label: 'today.feat.account', href: '#/settings?section=account' },
  { id: 'tour', group: 'app', icon: 'help', label: 'today.feat.tour', href: '#/settings?section=tour' },   // 4.10 (D74)
].map(Object.freeze));

/** A group's places the rider uses. @param {string} group @param {object|null} [settings] @returns {Feature[]} */
export const featuresOf = (group, settings = null) => FEATURES.filter((f) => f.group === group && !f.search
  && (typeof f.shown !== 'function' || f.shown(settings)));

/** One place. @param {string} id @returns {Feature|null} */
export const featureById = (id) => FEATURES.find((f) => f.id === id) ?? null;

/**
 * 3.0 (D46): the links under the Progress tab's top cards — each stats page (#/stats?only=…), the badges, the
 * year and (D54) the weight page — with what each needs: a counted record for Records, a ride for Fitness and Heart rate, a strength workout
 * for Strength.
 * @param {object[]} records
 * @returns {{ id: string, href: string, label: string }[]}
 */
export function statLinks(records) {
  const list = (Array.isArray(records) ? records : []).filter((r) => !isDemo(r));
  const rides = list.some((r) => isRide(r));
  const strength = list.some((r) => isStrength(r));
  const outdoor = list.some((r) => isOutdoor(r));   // 3.1 Outside records
  return [
    // 3.5.1 (G1): each with its icon and its one word for the grid (`label` stays its name)
    list.length > 0 && { id: 'records', href: '#/stats?only=records', label: 'stats.records', icon: 'trophy', short: 'pg.records' },
    rides && { id: 'fitness', href: '#/stats?only=fitness', label: 'stats.fitness', icon: 'activity', short: 'pg.fitness' },
    rides && { id: 'heart', href: '#/stats?only=heart', label: 'stats.heart', icon: 'heart', short: 'pg.heart' },
    strength && { id: 'strength', href: '#/stats?only=strength', label: 'stats.strength', icon: 'dumbbell', short: 'pg.strength' },
    outdoor && { id: 'outdoor', href: '#/stats?only=outdoor', label: 'stats.outdoor', icon: 'route', short: 'pg.outdoor' },
    { id: 'challenges', href: '#/stats?only=challenges', label: 'stats.challenges', icon: 'flag', short: 'pg.challenges' },
    { id: 'badges', href: '#/badges', label: 'stats.badges', icon: 'medal', short: 'pg.badges' },
    { id: 'year', href: '#/year', label: 'stats.year', icon: 'calendar', short: 'pg.year' },
    // D54 weight control: always there (a weigh-in needs no ride)
    { id: 'weight', href: '#/weight', label: 'wgt.link', icon: 'weight', short: 'wgt.short' },
  ].filter(Boolean);
}

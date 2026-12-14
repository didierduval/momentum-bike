// Every place of the app in one list (4.0, ARCHITECTURE §10 D61): its group, its name, its icon and its address. Today's
// "All features", the sub-tabs of Nutrition and Body and the three-tap rule's test (tests/health-base-4-0.test.mjs) read
// it. Pure.

import { activityOn } from './settings.js';

/** The groups, in the order "All features" shows them; each name is the copy key `today.group.<id>`. */
export const FEATURE_GROUPS = Object.freeze(['move', 'eat', 'body', 'insight', 'app']);

const on = (kind) => (settings) => activityOn(settings, kind);

/**
 * @typedef {object} Feature
 * @property {string} id
 * @property {string} group a FEATURE_GROUPS id
 * @property {string} icon a sprite symbol
 * @property {string} label its copy key
 * @property {string} href its address
 * @property {boolean} [sub] a page of its tab's sub-tabs (Nutrition, Body)
 * @property {(settings: object) => boolean} [shown] whether the rider uses it (default: always)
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
  { id: 'yoga', group: 'move', icon: 'yoga', label: 'train.kind.yoga', href: '#/workouts?section=yoga', shown: on('yoga') },
  { id: 'pilates', group: 'move', icon: 'pilates', label: 'train.kind.pilates', href: '#/workouts?section=pilates', shown: on('pilates') },
  { id: 'create', group: 'move', icon: 'calendar', label: 'today.feat.plans', href: '#/create' },
  { id: 'food', group: 'eat', icon: 'food', label: 'today.feat.food', href: '#/food', sub: true },
  { id: 'water', group: 'eat', icon: 'drop', label: 'today.feat.water', href: '#/water', sub: true },
  { id: 'fasting', group: 'eat', icon: 'fasting', label: 'today.feat.fasting', href: '#/fasting', sub: true },
  { id: 'supplements', group: 'eat', icon: 'pill', label: 'today.feat.supplements', href: '#/supplements', sub: true },
  { id: 'weight', group: 'body', icon: 'weight', label: 'today.feat.weight', href: '#/weight', sub: true },
  { id: 'measures', group: 'body', icon: 'tape', label: 'today.feat.measures', href: '#/measures', sub: true },
  { id: 'height', group: 'body', icon: 'height', label: 'today.feat.height', href: '#/height', sub: true },
  { id: 'history', group: 'insight', icon: 'progress', label: 'today.feat.history', href: '#/progress' },
  { id: 'badges', group: 'insight', icon: 'medal', label: 'badge.title', href: '#/badges' },
  { id: 'challenges', group: 'insight', icon: 'trophy', label: 'today.feat.challenges', href: '#/stats?only=challenges' },
  { id: 'coach', group: 'insight', icon: 'sparkle', label: 'today.feat.coach', href: '#/coach' },
  { id: 'settings', group: 'app', icon: 'settings', label: 'today.feat.settings', href: '#/settings' },
  { id: 'account', group: 'app', icon: 'cloud', label: 'today.feat.account', href: '#/settings?section=account' },
].map(Object.freeze));

/** A group's places the rider uses. @param {string} group @param {object|null} [settings] @returns {Feature[]} */
export const featuresOf = (group, settings = null) => FEATURES.filter((f) => f.group === group
  && (typeof f.shown !== 'function' || f.shown(settings)));

/** One place. @param {string} id @returns {Feature|null} */
export const featureById = (id) => FEATURES.find((f) => f.id === id) ?? null;

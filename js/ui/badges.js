// Badges in words and on screen (UX §5.6.1, §7.30, ARCHITECTURE §10 D26): labels, progress lines and dates for the
// badge board of js/ride/badges.js; the models of the Badges page, of its card on Progress (progress.js's one hook) and
// of the summary's badge header and achievement cards (detail.js's hooks); the medal and the Progress card's DOM. The
// models are pure (tests/badges.test.mjs); the two DOM builders work through ctx.dom.
// 2.7.0 (UX §7.50): the strength groups' words (copy the 2.7 H1 block, `srew.`), the bike setting for when Workouts and
// Reps show, and the badges a workout earned for its summary's strip (strengthBadgeCards).

import { DATE_LOCALE, decimal, fmtDuration, isNum } from '../core/format.js';
import { badgeBoard, badgesOfRide } from '../ride/badges.js';
import { isDemoRide } from '../ride/metrics.js';
import { t } from './strings.js';

/** Icon of each badge group (UX §11.1); an earned badge shows it on the sunset medal, the next one on a dashed one. */
export const BADGE_ICONS = Object.freeze({
  rides: 'bike', distance: 'route', time: 'clock', streak: 'flame', longest: 'stopwatch',
  workouts: 'workout', reps: 'dumbbell', lifted: 'kettlebell', hold: 'stopwatch',   // 2.7.0
});

/** The 2.7.0 strength groups, whose words are in the `srew.` block. */
const STRENGTH = new Set(['workouts', 'reps', 'lifted', 'hold']);

/** Icon of "a badge" itself: the summary's medal and its achievement card. */
export const BADGE_ICON = 'medal';

/** The Badges page route. */
export const BADGES_HASH = '#/badges';

const GB_DAY = Object.freeze({ weekday: 'short', day: 'numeric', month: 'short' });

const unitsOf = (settings) => (settings?.units === 'imperial' ? 'imperial' : 'metric');
/** Whether the rider uses an exercise bike (settings.activities.bike, true unless switched off). */
const bikeOf = (settings) => settings?.activities?.bike !== false;

/**
 * A whole number as the app writes it (UX §6): no thousands separator below 10 000, the English grouping from 10 000
 * ("10,000"). Negative or invalid → '0'.
 * @param {number} n
 * @returns {string}
 */
export function badgeNumber(n) {
  const v = isNum(n) && n > 0 ? Math.floor(n) : 0;
  return v < 10000 ? String(v) : new Intl.NumberFormat(DATE_LOCALE, { maximumFractionDigits: 0 }).format(v);
}

/**
 * A badge's name (UX §9.9.1): "10 rides", "100 km" / "100 mi", "10 hours", "7-day streak", "30-minute ride",
 * "1-hour ride", "90-minute ride", "2-hour ride".
 * @param {string} group BADGE_GROUPS id
 * @param {number} threshold
 * @param {'metric'|'imperial'} [units]
 * @returns {string}
 */
export function badgeLabel(group, threshold, units = 'metric') {
  const n = badgeNumber(threshold);
  if (STRENGTH.has(group)) {   // 2.7.0: "10 workouts", "1000 reps", "5 t lifted" / "5 tons lifted", "2-minute hold"
    if (group === 'hold') return t('srew.badge.hold', { n: threshold / 60 });
    if (group === 'lifted' && units === 'imperial') return t('srew.badge.liftedUs', { n: threshold });
    return t(`srew.badge.${group}`, { n: group === 'reps' ? n : threshold });   // a number: the `.one` forms
  }
  if (group === 'longest') {   // whole hours read as hours: "1-hour ride", "2-hour ride"
    return threshold % 60 === 0 ? t('badge.longestHours', { n: badgeNumber(threshold / 60) })
      : t('badge.longest', { n });
  }
  if (group === 'distance') return t('badge.distance', { n, units });
  return Object.hasOwn(BADGE_ICONS, group) ? t(`badge.${group}`, { n }) : '';
}

/**
 * Progress toward the next badge (UX §7.30): "62 of 100 rides", "340 of 500 km", "6.3 of 10 hours", "2 of 7 days in a
 * row", "45 of 60 min in one ride". Values are rounded down (one decimal for hours below 10), so the line never reads
 * the badge's own number before it is earned.
 * @param {string} group
 * @param {number} value the group's progress value (badgeBoard)
 * @param {number} threshold the next badge
 * @param {'metric'|'imperial'} [units]
 * @returns {string}
 */
export function badgeProgress(group, value, threshold, units = 'metric') {
  const v = isNum(value) && value > 0 ? value : 0;
  if (STRENGTH.has(group)) {   // 2.7.0: "1:23 of 2:00 in one hold", "3.4 of 5 t lifted"
    if (group === 'hold') {
      return t('srew.progress.hold', { value: fmtDuration(Math.floor(v)), goal: fmtDuration(threshold) });
    }
    const shown = group === 'lifted' && v < 10 ? decimal((Math.floor(v * 10) / 10).toFixed(1).replace(/\.0$/, ''))
      : badgeNumber(v);
    const key = group === 'lifted' && units === 'imperial' ? 'liftedUs' : group;
    // 4.17.1: n (workouts, weight): a goal of one is singular
    return t(`srew.progress.${key}`, { value: shown, goal: badgeNumber(threshold), n: threshold });
  }
  const shown = group === 'time' && v < 10 ? (Math.floor(v * 10) / 10).toFixed(1).replace(/\.0$/, '') : badgeNumber(v);
  const goal = badgeNumber(threshold);
  return Object.hasOwn(BADGE_ICONS, group) ? t(`badge.progress.${group}`, { value: shown, goal, units }) : '';
}

/**
 * The date of the ride that earned a badge in the English UI's day-first words (UX §6, DATE_LOCALE): "Wed 18 Nov";
 * another year adds it ("Tue 25 Nov 2025").
 * @param {number} ms epoch ms
 * @param {number} [now]
 * @returns {string}
 */
export function badgeDate(ms, now = Date.now()) {
  if (!isNum(ms) || Number.isNaN(new Date(ms).getTime())) return '';
  const d = new Date(ms);
  const withYear = !isNum(now) || d.getFullYear() !== new Date(now).getFullYear();
  const opts = withYear ? { ...GB_DAY, year: 'numeric' } : GB_DAY;
  const parts = new Intl.DateTimeFormat(DATE_LOCALE, opts).formatToParts(d);
  const pick = (type) => parts.find((p) => p.type === type)?.value;
  return [pick('weekday'), pick('day'), pick('month'), withYear ? pick('year') : null].filter(Boolean).join(' ');
}

/**
 * Everything the Badges page shows (UX §5.6.1): the count, then per group (page order) its title and count, the
 * earned badges (label, date, the ride that earned it, an accessible name) and either the next badge with its
 * progress (fraction 0–1 for the bar) or the "every badge" line.
 * @param {object[]} rides saved rides
 * @param {{ units?: 'metric'|'imperial', now?: number }} [opts]
 */
export function badgePageModel(rides, { units = 'metric', now = Date.now(), bike = true } = {}) {
  const board = badgeBoard(rides, { units, now, bike });
  return {
    earned: board.earned,
    total: board.total,
    count: t('badge.count', { earned: board.earned, total: board.total }),
    groups: board.groups.map((g) => ({
      id: g.id,
      icon: BADGE_ICONS[g.id],
      title: t(STRENGTH.has(g.id) ? `srew.group.${g.id}` : `badge.group.${g.id}`),
      count: t('badge.group.count', { earned: g.earned.length, total: g.thresholds.length }),
      earned: g.earned.map((b) => {
        const label = badgeLabel(g.id, b.threshold, units);
        const date = badgeDate(b.date, now);
        return { threshold: b.threshold, label, date, rideId: b.rideId, aria: t('badge.tile', { badge: label, date }) };
      }),
      next: g.next ? {
        threshold: g.next.threshold, label: badgeLabel(g.id, g.next.threshold, units),
        progress: badgeProgress(g.id, g.next.value, g.next.threshold, units), fraction: g.next.fraction,
      } : null,
      done: g.next ? null : t('badge.allDone'),
    })),
  };
}

/**
 * The Badges card on Progress (UX §5.6, §7.30): the count and the latest badge ("50 rides" / "Latest badge · Wed 18
 * Nov"); before the first one, the next badge closest to done ("Next: 30-minute ride" / "25 of 30 min in one ride";
 * a tie goes to the first group in page order).
 * @param {object[]} rides
 * @param {{ units?: 'metric'|'imperial', now?: number }} [opts]
 * @returns {{ count: string, earned: boolean, group: string, icon: string, title: string, sub: string }}
 */
export function badgesCardModel(rides, { units = 'metric', now = Date.now(), bike = true } = {}) {
  const board = badgeBoard(rides, { units, now, bike });
  const count = t('badge.count', { earned: board.earned, total: board.total });
  const last = board.latest;
  if (last) {
    return { count, earned: true, group: last.group, icon: BADGE_ICONS[last.group],
      title: badgeLabel(last.group, last.threshold, units),
      sub: t('badge.card.latest', { date: badgeDate(last.date, now) }) };
  }
  // nothing earned yet, so every group has a next badge
  let best = board.groups[0];
  for (const g of board.groups) if (g.next.fraction > best.next.fraction) best = g;
  return { count, earned: false, group: best.id, icon: BADGE_ICONS[best.id],
    title: t('badge.card.next', { badge: badgeLabel(best.id, best.next.threshold, units) }),
    sub: badgeProgress(best.id, best.next.value, best.next.threshold, units) };
}

/**
 * The badges a ride earned (UX §7.30), one per group in page order — the biggest when it crossed several — with the
 * line about the next one: "Next: 100 rides", "The last badge in this group", or null when a later ride has earned
 * that next badge since (an older ride's detail). Demo rides earned none.
 * @param {object} ride
 * @param {object[]} rides the history (the ride is added when missing)
 * @param {object} [settings] for the units
 * @returns {{ group: string, icon: string, label: string, next: string|null }[]}
 */
export function rideBadgeWins(ride, rides, settings) {
  if (!ride || isDemoRide(ride) || !isNum(ride.startedAt)) return [];
  const list = Array.isArray(rides) ? rides.filter(Boolean) : [];
  const all = list.some((r) => r.id === ride.id) ? list : [...list, ride];
  const units = unitsOf(settings);
  const nextLine = (b) => {
    if (b.next === null) return t('badge.cel.last');
    return b.nextEarned ? null : t('badge.cel.next', { badge: badgeLabel(b.group, b.next, units) });
  };
  return badgesOfRide(all, ride.id, { units }).map((b) => ({
    group: b.group, icon: BADGE_ICONS[b.group], label: badgeLabel(b.group, b.threshold, units), next: nextLine(b),
  }));
}

/**
 * The summary's Badge header (UX §5.4.1, celebration styling): the medal, "New badge", the first badge the ride
 * earned and the line about the next one — the shape of detail.js celebrationModel().
 * @param {ReturnType<typeof rideBadgeWins>} wins
 * @returns {{ level: 'badge', icon: string, over: string, title: string, est: false, line: string|null } | null}
 */
export function badgeCelebration(wins) {
  const w = Array.isArray(wins) ? wins[0] : null;
  if (!w) return null;
  return { level: 'badge', icon: BADGE_ICON, over: t('badge.cel.over'), title: w.label, est: false, line: w.next };
}

/**
 * Achievement cards (UX §5.4.2 item 4) for the badges a ride earned, after the stored achievements: the shape of
 * detail.js achievementCards().
 * @param {ReturnType<typeof rideBadgeWins>} wins
 * @returns {{ type: 'badge', icon: string, k: string, v: string, est: false, d: string|null }[]}
 */
export function badgeAchCards(wins) {
  return (Array.isArray(wins) ? wins : []).map((w) => ({
    type: 'badge', icon: BADGE_ICON, k: t('badge.ach'), v: w.label, est: false, d: w.next,
  }));
}

// ---- DOM (thin) -----------------------------------------------------------------------------------------------

/**
 * A badge medal: the sunset disc with an on-brand icon, or (`next`) the dashed one of a badge still to earn.
 * Decorative: the words beside it carry the badge.
 * @param {{ h: Function, icon: Function }} dom ctx.dom
 * @param {string} iconName
 * @param {boolean} [next]
 * @returns {Element}
 */
export function medal(dom, iconName, next = false) {
  return dom.h('span', { class: ['medal', next && 'medal--next'], 'aria-hidden': 'true' }, dom.icon(iconName));
}

/**
 * The Badges card for Progress (UX §5.6): a `.card` with its title and count, and one button row that opens the
 * Badges page.
 * @param {object} ctx app context (dom, router)
 * @param {object[]} rides
 * @param {object} [settings]
 * @param {number} [now]
 * @returns {Element}
 */
export function badgesCard(ctx, rides, settings, now = Date.now()) {
  const { h, icon } = ctx.dom;
  const m = badgesCardModel(rides, { units: unitsOf(settings), now, bike: bikeOf(settings) });
  return h('section', { class: 'card badges-card' },
    h('header', { class: 'card__head' }, h('h2', { class: 'card__title' }, t('badge.title')),
      h('span', { class: 'badges-card__count' }, m.count)),
    h('button', { class: 'badges-card__open', type: 'button', onClick: () => ctx.router.go(BADGES_HASH) },
      medal(ctx.dom, m.icon, !m.earned),
      h('span', { class: 'badges-card__main' }, h('span', { class: 'badges-card__title' }, m.title),
        h('span', { class: 'badges-card__sub' }, m.sub)),
      icon('chevron-right', 'list-row__chev')));
}

/**
 * 2.7.0 (UX §7.50): the badges a workout earned — the strength groups and a streak — as achievement cards for its
 * summary's strip ("Badge earned" · "10 workouts" · "Next: 25 workouts"). A demo record, or one not counted, has none.
 * @param {object} record
 * @param {object[]} records the history (the record is added when missing)
 * @param {object} [settings]
 * @returns {{ type: 'badge', icon: string, k: string, v: string, est: false, d: string|null }[]}
 */
export function strengthBadgeCards(record, records, settings) {
  return badgeAchCards(rideBadgeWins(record, records, settings));
}

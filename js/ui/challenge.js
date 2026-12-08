// Monthly challenge on screen (1.4, UX_SPEC §5.4.1, §5.6, §7.29, ARCHITECTURE §10 D25): the Progress card — "December:
// 200 km", the bar with its bronze / silver / gold marks, the distance so far and the days left, the level reached and
// the last months' medals — and the post-ride summary's challenge header and achievement card. The maths live in
// js/core/challenge.js; the models below are pure (tests/challenge.test.mjs) and challengeCard() only builds the DOM.
// Hooks: views/progress.js (one card) and views/detail.js (the header and the achievement strip).
// 2.7.0 (UX §7.50, D25): the monthly workouts challenge — the same card in workouts ("December: 12 workouts", copy the
// 2.7 H1 block, `srew.chal.`), shown with or without the bike, and its achievement card in a workout's summary strip.

import { DATE_LOCALE, isNum } from '../core/format.js';
import { counted, isRide, isStrength } from '../core/activity.js';
import {
  LEVELS, challengeOverview, nextLevel, rideChallenge, workoutChallenge, workoutChallengeOverview,
} from '../core/challenge.js';
import { t } from './strings.js';

/** The summary headers a challenge level outranks (UX §5.4.1: PR › goal › weekly goal › challenge › streak › plain). */
const OUTRANKS = new Set(['streak', 'plain']);
/** Achievement cards that come before the challenge's in the strip (celebration order). */
const BEFORE_IN_STRIP = new Set(['pr', 'goal', 'week']);
const EPS = 1e-6;

const unitsOf = (units) => (units === 'imperial' ? 'imperial' : 'metric');
const monthFmt = new Intl.DateTimeFormat(DATE_LOCALE, { month: 'long' });
const shortFmt = new Intl.DateTimeFormat(DATE_LOCALE, { month: 'short' });
const monthYearFmt = new Intl.DateTimeFormat(DATE_LOCALE, { month: 'long', year: 'numeric' });

// ---- numbers as shown ---------------------------------------------------------------------------------------------

/**
 * A month's distance (km or mi) as the challenge shows it: rounded down — to 0.1 below 100, to whole units from 100 —
 * so the card never shows a level's distance before the level is reached ("99.9 km so far", never "100").
 * @param {number} v
 * @returns {number}
 */
export function shownDistance(v) {
  if (!isNum(v) || v <= 0) return 0;
  return v + EPS < 100 ? Math.floor((v + EPS) * 10) / 10 : Math.floor(v + EPS);
}

/**
 * Distance text without a unit: whole numbers bare ("30"), the rest with one decimal ("45.3").
 * @param {number} v
 * @returns {string}
 */
export function fmtShown(v) {
  const r = Math.round(v * 10) / 10;
  return Number.isInteger(r) ? String(r) : r.toFixed(1);
}

/**
 * What is left to a level from the distance shown: exact to 0.1 below 100, rounded up to whole units from 100, so
 * "120 km so far · 30 km to silver" add up and never fall short.
 * @param {number} target
 * @param {number} shown shownDistance()
 * @returns {number}
 */
export function leftTo(target, shown) {
  const left = Math.max(0, target - shown);
  return left >= 100 ? Math.ceil(left - EPS) : Math.round(left * 10) / 10;
}

const levelWord = (level) => (level ? t(`chal.level.${level}`) : t('chal.level.none'));

// ---- the Progress card --------------------------------------------------------------------------------------------

/**
 * Everything the Progress card shows (UX §5.6, §7.29), from the rides alone.
 * @param {object[]} rides
 * @param {{ now?: number, units?: 'metric'|'imperial' }} [opts]
 * @returns {{ unit: 'km'|'mi', gold: number, title: string, sub: string, value: number, p: number, bar: string,
 *   level: string|null, next: string, levels: { level: string, name: string, target: number, km: string,
 *   pos: number, reached: boolean, sr: string }[], history: { key: string, short: string, level: string|null,
 *   word: string, sr: string }[] }}
 */
export function challengeCardModel(rides, { now = Date.now(), units = 'metric' } = {}) {
  const u = unitsOf(units);
  const { current: c, past } = challengeOverview(rides, { now, units: u });
  const { gold } = c.targets;
  const value = shownDistance(c.distance);
  const reachedAt = LEVELS.indexOf(c.level);
  const next = nextLevel(c.level);
  const levels = LEVELS.map((level, i) => {
    const target = c.targets[level];
    const reached = i <= reachedAt;
    return { level, name: t(`chal.level.${level}`), target, km: t('chal.km', { n: target, units: u }),
      pos: target / gold, reached,
      sr: t(reached ? 'sr.chalLevelReached' : 'sr.chalLevel', { level: t(`chal.level.${level}`), target, units: u }) };
  });
  const history = past.map((m) => ({
    key: m.key, short: shortFmt.format(m.start), level: m.level,
    word: m.level ? t(`chal.level.${m.level}`) : t('chal.none'),
    sr: t('sr.chalMonth', { month: monthYearFmt.format(m.start), level: levelWord(m.level),
      value: fmtShown(shownDistance(m.distance)), gold: m.targets.gold, units: u }),
  }));
  return {
    unit: u === 'imperial' ? 'mi' : 'km', gold,
    title: t('chal.goal', { month: monthFmt.format(c.start), gold, units: u }),
    sub: t('chal.sub', { value: fmtShown(value), n: c.daysLeft, units: u }),
    value, p: Math.min(1, Math.max(0, c.distance / gold)),
    bar: t('sr.chalBar', { value: fmtShown(value), gold, units: u }),
    level: c.level,
    next: next ? t(`chal.next.${next}`, { left: fmtShown(leftTo(c.targets[next], value)), units: u })
      : t('chal.next.done'),
    levels, history,
  };
}

/**
 * The challenge card for Progress (UX §5.6): heading, the goal line (long-press / Enter explains it), the bar with
 * three marks, the level legend, the next-level line and the last months' medals (no such row in the first month).
 * @param {object} ctx app context (dom.h)
 * @param {object[]} rides
 * @param {object} settings
 * @param {number} [now]
 * @returns {HTMLElement|null} 2.7.0: null without a bike and without a counted ride (the workouts card is theirs)
 */
export function challengeCard(ctx, rides, settings, now = Date.now()) {
  const anyRide = (Array.isArray(rides) ? rides : []).some((r) => isRide(r) && counted(r));
  if (settings?.activities?.bike === false && !anyRide) return null;
  return cardDom(ctx, challengeCardModel(rides, { now, units: settings?.units }),
    { id: 'chal-title', title: t('chal.title'), metric: 'challenge' });
}

/** The DOM of a challenge card from its model (the km card's and, 2.7.0, the workouts card's). */
function cardDom(ctx, m, { id, title, metric }) {
  const { h } = ctx.dom;
  const hidden = (cls, text) => h('span', { class: cls, 'aria-hidden': 'true' }, text);   // the u-sr text says it
  const level = (l) => h('li', { class: ['chal__level', l.reached && 'is-reached'], dataset: { level: l.level } },
    hidden('chal__medal'), hidden('chal__name', l.name), hidden('chal__km', l.km), h('span', { class: 'u-sr' }, l.sr));
  const month = (c) => h('li', { class: 'chal__month', dataset: { level: c.level ?? 'none' } },
    hidden('chal__month-name', c.short), c.level ? hidden('chal__medal') : hidden('chal__dash', c.word),
    hidden('chal__month-level', c.level ? c.word : ''), h('span', { class: 'u-sr' }, c.sr));
  return h('section', { class: 'card chal', 'aria-labelledby': id, dataset: { chal: metric } },
    h('header', { class: 'card__head' }, h('h2', { class: 'card__title', id }, title)),
    h('div', { class: 'chal__top', tabindex: 0, dataset: { metric, value: m.valueText ?? String(m.gold), unit: m.unit } },
      h('span', { class: 'chal__big' }, m.title), h('span', { class: 'chal__sub' }, m.sub)),
    h('div', { class: 'chal__bar', role: 'img', 'aria-label': m.bar, style: { '--p': m.p } },
      h('span', { class: 'chal__fill' }),
      m.levels.map((l) => h('span', { class: 'chal__mark', dataset: { level: l.level }, style: { '--pos': l.pos } }))),
    h('ul', { class: 'chal__levels' }, m.levels.map(level)),
    h('p', { class: 'chal__next' }, m.next),
    m.history.length > 0 && h('div', { class: 'chal__history' },
      h('h3', { class: 'overline' }, t('chal.history')),
      h('ol', { class: 'chal__months' }, m.history.map(month))));
}

// ---- the post-ride summary (UX §5.4.1, §5.4.2) ------------------------------------------------------------------

/**
 * The summary header of a ride that reached a challenge level ("DECEMBER CHALLENGE · Silver reached"), in the shape
 * of detail.celebrationModel(); null when it reached none.
 * @param {ReturnType<typeof rideChallenge>} chal
 * @returns {{ level: 'challenge', icon: string, over: string, title: string, est: boolean, line: string } | null}
 */
export function challengeCelebration(chal) {
  if (!chal) return null;
  const units = unitsOf(chal.units);
  const value = shownDistance(chal.after);
  const next = nextLevel(chal.to);
  const line = next
    ? t(`cel.chal.sub.${next}`, { value: fmtShown(value), left: fmtShown(leftTo(chal.targets[next], value)), units })
    : t('cel.chal.sub.done', { value: fmtShown(value), units });
  return { level: 'challenge', icon: 'route', over: t('cel.chal.over', { month: monthFmt.format(chal.start) }),
    title: t('cel.chal.title', { level: t(`chal.level.${chal.to}`) }), est: false, line };
}

/**
 * The summary header with the challenge rule applied: a level reached on this ride replaces a streak or plain header
 * (never a PR, goal or weekly goal one); demo rides never reach one.
 * @param {object} cel detail.celebrationModel()
 * @param {object} ride
 * @param {object[]} rides
 * @param {'metric'|'imperial'} [units]
 * @returns {object}
 */
export function challengeHeader(cel, ride, rides, units = 'metric') {
  if (!OUTRANKS.has(cel?.level)) return cel;
  return challengeCelebration(rideChallenge(ride, rides, { units: unitsOf(units) })) ?? cel;
}

/**
 * The achievement card (UX §5.4.2 item 4) of a ride that reached a challenge level; null otherwise.
 * @param {ReturnType<typeof rideChallenge>} chal
 * @returns {{ type: 'challenge', icon: string, k: string, v: string, est: boolean, d: string } | null}
 */
export function challengeAchievement(chal) {
  if (!chal) return null;
  // the medal alone as the value: "Silver · 150 km" would wrap in the 146 px card
  return { type: 'challenge', icon: 'route', k: t('ach.chal', { month: monthFmt.format(chal.start) }),
    v: t(`chal.level.${chal.to}`), est: false,
    d: t('ach.chal.delta', { value: fmtShown(shownDistance(chal.after)), units: unitsOf(chal.units) }) };
}

/**
 * The achievement strip with the challenge card in its place (after PR, goal and weekly goal, before streaks).
 * @param {object[]} cards detail.achievementCards()
 * @param {object} ride
 * @param {object[]} rides
 * @param {'metric'|'imperial'} [units]
 * @returns {object[]}
 */
export function withChallengeCard(cards, ride, rides, units = 'metric') {
  const list = Array.isArray(cards) ? cards : [];
  const card = challengeAchievement(rideChallenge(ride, rides, { units: unitsOf(units) }));
  if (!card) return list;
  const at = list.findIndex((c) => !BEFORE_IN_STRIP.has(c?.type));
  return at < 0 ? [...list, card] : [...list.slice(0, at), card, ...list.slice(at)];
}

// ---- 2.7.0: the monthly workouts challenge (UX §7.50) ---------------------------------------------------------------

/**
 * Everything the workouts card shows, in the km card's shape (cardDom): "December: 12 workouts", "5 so far · 28 days
 * left", the marks, "3 more to bronze", the last months' medals.
 * @param {object[]} records every saved record
 * @param {{ now?: number }} [opts]
 */
export function workoutChallengeCardModel(records, { now = Date.now() } = {}) {
  const { current: c, past } = workoutChallengeOverview(records, { now });
  const { gold } = c.targets;
  const reachedAt = LEVELS.indexOf(c.level);
  const next = nextLevel(c.level);
  const levels = LEVELS.map((level, i) => {
    const target = c.targets[level];
    const reached = i <= reachedAt;
    const name = t(`chal.level.${level}`);
    return { level, name, target, km: t('srew.chal.n', { n: target }), pos: target / gold, reached,
      sr: t(reached ? 'srew.sr.levelReached' : 'srew.sr.level', { level: name, target }) };
  });
  const history = past.map((m) => ({
    key: m.key, short: shortFmt.format(m.start), level: m.level,
    word: m.level ? t(`chal.level.${m.level}`) : t('chal.none'),
    sr: t('srew.sr.month', { month: monthYearFmt.format(m.start), level: levelWord(m.level), value: m.count,
      gold: m.targets.gold }),
  }));
  return {
    unit: '', valueText: t('srew.chal.n', { n: gold }), gold,
    title: t('srew.chal.goal', { month: monthFmt.format(c.start), gold }),
    sub: t('srew.chal.sub', { value: c.count, n: c.daysLeft }),
    value: c.count, p: Math.min(1, Math.max(0, c.count / gold)),
    bar: t('srew.sr.bar', { value: c.count, gold }),
    level: c.level,
    next: next ? t(`srew.chal.next.${next}`, { left: Math.max(0, c.targets[next] - c.count) }) : t('chal.next.done'),
    levels, history,
  };
}

/**
 * Whether Progress shows the workouts challenge: with no bike, or once a non-demo strength workout exists.
 * @param {object[]} records
 * @param {object} [settings]
 * @returns {boolean}
 */
export function workoutChallengeShown(records, settings) {
  if (settings?.activities?.bike === false) return true;
  return (Array.isArray(records) ? records : []).some((r) => isStrength(r) && counted(r));
}

/**
 * The workouts challenge card for Progress (UX §7.50), next to the km card; null when not shown.
 * @param {object} ctx app context (dom.h)
 * @param {object[]} records
 * @param {object} settings
 * @param {number} [now]
 * @returns {HTMLElement|null}
 */
export function workoutChallengeCard(ctx, records, settings, now = Date.now()) {
  if (!workoutChallengeShown(records, settings)) return null;
  return cardDom(ctx, workoutChallengeCardModel(records, { now }),
    { id: 'chal-workouts-title', title: t('srew.chal.title'), metric: 'workoutChallenge' });
}

/**
 * 3.0 (D46, UX §7.59): this month's challenges as rows of Train's "Plans and challenges" — the km challenge (with the
 * bike, or once a counted ride exists, as its Progress card) and the workouts challenge (workoutChallengeShown): the
 * card's goal line, its "so far" line and the bar's share. Their cards are one tap away (#/stats?only=challenges).
 * @param {object[]} records every saved record
 * @param {object} [settings]
 * @param {{ now?: number }} [opts]
 * @returns {{ id: 'km'|'workouts', title: string, sub: string, p: number, bar: string }[]}
 */
export function challengeRows(records, settings, { now = Date.now() } = {}) {
  const list = Array.isArray(records) ? records : [];
  const out = [];
  const anyRide = list.some((r) => isRide(r) && counted(r));
  if (settings?.activities?.bike !== false || anyRide) {
    const m = challengeCardModel(list, { now, units: settings?.units });
    out.push({ id: 'km', title: m.title, sub: m.sub, p: m.p, bar: m.bar });
  }
  if (workoutChallengeShown(list, settings)) {
    const m = workoutChallengeCardModel(list, { now });
    out.push({ id: 'workouts', title: m.title, sub: m.sub, p: m.p, bar: m.bar });
  }
  return out;
}

/**
 * The achievement card of a workout that reached a level of its month's workouts challenge ("December challenge" ·
 * "Silver" · "8 workouts so far"); null otherwise (demo, not counted, no new level).
 * @param {object} record
 * @param {object[]} records the history
 * @returns {{ type: 'challenge', icon: string, k: string, v: string, est: false, d: string } | null}
 */
export function workoutChallengeAchievement(record, records) {
  const chal = workoutChallenge(record, records);
  if (!chal) return null;
  return { type: 'challenge', icon: 'workout', k: t('ach.chal', { month: monthFmt.format(chal.start) }),
    v: t(`chal.level.${chal.to}`), est: false, d: t('srew.ach.delta', { n: chal.after }) };
}

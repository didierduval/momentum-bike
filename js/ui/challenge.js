// Monthly challenge on screen (1.4, UX_SPEC §5.4.1, §5.6, §7.29, ARCHITECTURE §10 D25): the Progress card — "December:
// 600 min", the bar with its bronze / silver / gold marks, the minutes so far and the days left, the level reached and
// the last months' medals — the ride summary's challenge header, and the achievement card of the activity that reached a
// level. The maths live in js/core/challenge.js; the models below are pure (tests/challenge.test.mjs) and challengeCard()
// only builds the DOM. 4.0.2: every activity counts, in minutes (until 4.0.1 the kilometres of rides, with a bike only),
// so the card is everybody's and a walk, a run, a machine session or a workout can reach a level too.
// Hooks: views/progress.js (one card), views/detail.js (the header and the achievement strip), strength-detail.js,
// outdoor-detail.js and machine-detail.js (the strip).
// 2.7.0 (UX §7.50, D25): the monthly workouts challenge — the same card in workouts ("December: 12 workouts", copy the
// 2.7 H1 block, `srew.chal.`), shown once there is a workout, and its achievement card in a workout's summary strip.

import { DATE_LOCALE, fmtInt, isNum } from '../core/format.js';
import { counted, isStrength } from '../core/activity.js';
import {
  LEVELS, activityChallenge, challengeOverview, nextLevel, workoutChallenge, workoutChallengeOverview,
} from '../core/challenge.js';
import { t } from './strings.js';

/** The summary headers a challenge level outranks (UX §5.4.1: PR › goal › weekly goal › challenge › streak › plain). */
const OUTRANKS = new Set(['streak', 'plain']);
/** Achievement cards that come before the challenge's in the strip (celebration order; 'strength' = the week's days). */
const BEFORE_IN_STRIP = new Set(['pr', 'goal', 'week', 'strength']);
const EPS = 1e-6;

const monthFmt = new Intl.DateTimeFormat(DATE_LOCALE, { month: 'long' });
const shortFmt = new Intl.DateTimeFormat(DATE_LOCALE, { month: 'short' });
const monthYearFmt = new Intl.DateTimeFormat(DATE_LOCALE, { month: 'long', year: 'numeric' });

// ---- numbers as shown ---------------------------------------------------------------------------------------------

/**
 * A month's minutes as the challenge shows them: whole, rounded down (as the weekly goal), so the card never shows a
 * level's minutes before the level is reached. What is left to a level is counted from this number: the two add up.
 * @param {number} v
 * @returns {number}
 */
export function shownMinutes(v) {
  return isNum(v) && v > 0 ? Math.floor(v + EPS) : 0;
}

const levelWord = (level) => (level ? t(`chal.level.${level}`) : t('chal.level.none'));

// ---- the Progress card --------------------------------------------------------------------------------------------

/**
 * Everything the Progress card shows (UX §5.6, §7.29), from the history alone.
 * @param {object[]} records every saved record
 * @param {{ now?: number }} [opts]
 * @returns {{ unit: string, gold: number, title: string, sub: string, value: number, p: number, bar: string,
 *   level: string|null, next: string, levels: { level: string, name: string, target: number, amount: string,
 *   pos: number, reached: boolean, sr: string }[], history: { key: string, short: string, level: string|null,
 *   word: string, sr: string }[] }}
 */
export function challengeCardModel(records, { now = Date.now() } = {}) {
  const { current: c, past } = challengeOverview(records, { now });
  const { gold } = c.targets;
  const value = shownMinutes(c.minutes);
  const reachedAt = LEVELS.indexOf(c.level);
  const next = nextLevel(c.level);
  const levels = LEVELS.map((level, i) => {
    const target = c.targets[level];
    const reached = i <= reachedAt;
    const name = t(`chal.level.${level}`);
    return { level, name, target, amount: t('chal.min', { n: fmtInt(target) }), pos: target / gold, reached,
      sr: t(reached ? 'sr.chalLevelReached' : 'sr.chalLevel', { level: name, target: fmtInt(target) }) };
  });
  const history = past.map((m) => ({
    key: m.key, short: shortFmt.format(m.start), level: m.level,
    word: m.level ? t(`chal.level.${m.level}`) : t('chal.none'),
    sr: t('sr.chalMonth', { month: monthYearFmt.format(m.start), level: levelWord(m.level),
      value: fmtInt(shownMinutes(m.minutes)), gold: fmtInt(m.targets.gold) }),
  }));
  return {
    unit: t('unit.min'), gold,
    title: t('chal.goal', { month: monthFmt.format(c.start), gold: fmtInt(gold) }),
    sub: t('chal.sub', { value: fmtInt(value), n: c.daysLeft }),
    value, p: Math.min(1, Math.max(0, c.minutes / gold)),
    bar: t('sr.chalBar', { value: fmtInt(value), gold: fmtInt(gold) }),
    level: c.level,
    next: next ? t(`chal.next.${next}`, { left: fmtInt(c.targets[next] - value) }) : t('chal.next.done'),
    levels, history,
  };
}

/**
 * The challenge card for Progress (UX §5.6): heading, the goal line (long-press / Enter explains it), the bar with
 * three marks, the level legend, the next-level line and the last months' medals (no such row in the first month).
 * @param {object} ctx app context (dom.h)
 * @param {object[]} records every saved record
 * @param {number} [now]
 * @returns {HTMLElement}
 */
export function challengeCard(ctx, records, now = Date.now()) {
  return cardDom(ctx, challengeCardModel(records, { now }),
    { id: 'chal-title', title: t('chal.title'), metric: 'challenge' });
}

/** The DOM of a challenge card from its model (the minutes card's and, 2.7.0, the workouts card's). */
function cardDom(ctx, m, { id, title, metric }) {
  const { h } = ctx.dom;
  const hidden = (cls, text) => h('span', { class: cls, 'aria-hidden': 'true' }, text);   // the u-sr text says it
  const level = (l) => h('li', { class: ['chal__level', l.reached && 'is-reached'], dataset: { level: l.level } },
    hidden('chal__medal'), hidden('chal__name', l.name), hidden('chal__amount', l.amount), h('span', { class: 'u-sr' }, l.sr));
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

// ---- after an activity (UX §5.4.1, §5.4.2) ------------------------------------------------------------------------

/**
 * The summary header of a ride that reached a challenge level ("DECEMBER CHALLENGE · Silver reached"), in the shape
 * of detail.celebrationModel(); null when it reached none.
 * @param {ReturnType<typeof activityChallenge>} chal
 * @returns {{ level: 'challenge', icon: string, over: string, title: string, est: boolean, line: string } | null}
 */
export function challengeCelebration(chal) {
  if (!chal) return null;
  const value = shownMinutes(chal.after);
  const next = nextLevel(chal.to);
  const line = next ? t(`cel.chal.sub.${next}`, { value: fmtInt(value), left: fmtInt(chal.targets[next] - value) })
    : t('cel.chal.sub.done', { value: fmtInt(value) });
  return { level: 'challenge', icon: 'clock', over: t('cel.chal.over', { month: monthFmt.format(chal.start) }),
    title: t('cel.chal.title', { level: t(`chal.level.${chal.to}`) }), est: false, line };
}

/**
 * The summary header with the challenge rule applied: a level reached on this ride replaces a streak or plain header
 * (never a PR, goal or weekly goal one); demo rides never reach one.
 * @param {object} cel detail.celebrationModel()
 * @param {object} ride
 * @param {object[]} records the history, every kind
 * @returns {object}
 */
export function challengeHeader(cel, ride, records) {
  if (!OUTRANKS.has(cel?.level)) return cel;
  return challengeCelebration(activityChallenge(ride, records)) ?? cel;
}

/**
 * The achievement card (UX §5.4.2 item 4) of an activity that reached a challenge level; null otherwise.
 * @param {ReturnType<typeof activityChallenge>} chal
 * @returns {{ type: 'challenge', icon: string, k: string, v: string, est: boolean, d: string } | null}
 */
export function challengeAchievement(chal) {
  if (!chal) return null;
  // the medal alone as the value: "Silver · 400 min" would wrap in the 146 px card
  return { type: 'challenge', icon: 'clock', k: t('ach.chal', { month: monthFmt.format(chal.start) }),
    v: t(`chal.level.${chal.to}`), est: false, d: t('ach.chal.delta', { value: fmtInt(shownMinutes(chal.after)) }) };
}

/**
 * The achievement strip with the challenge card in its place (after PR, goal and weekly goal, before streaks).
 * @param {object[]} cards detail.achievementCards(), or strength-detail's strengthAchCards()
 * @param {object} record any kind
 * @param {object[]} records the history, every kind
 * @returns {object[]}
 */
export function withChallengeCard(cards, record, records) {
  const list = Array.isArray(cards) ? cards : [];
  const card = challengeAchievement(activityChallenge(record, records));
  if (!card) return list;
  const at = list.findIndex((c) => !BEFORE_IN_STRIP.has(c?.type));
  return at < 0 ? [...list, card] : [...list.slice(0, at), card, ...list.slice(at)];
}

/**
 * The strip of an activity whose page has no other achievements — a walk, a run, a machine session (4.0.2): the
 * challenge level it reached; null when it reached none.
 * @param {object} ctx app context (dom.h, dom.icon)
 * @param {object} record
 * @param {object[]} records the history, every kind
 * @returns {HTMLElement|null}
 */
export function challengeStrip(ctx, record, records) {
  const c = challengeAchievement(activityChallenge(record, records));
  if (!c) return null;
  const { h, icon } = ctx.dom;
  return h('div', { class: 'ach', role: 'list' }, h('article', { class: 'card ach__card', role: 'listitem' },
    h('span', { class: 'ach__ic', 'aria-hidden': 'true' }, icon(c.icon)), h('span', { class: 'ach__k' }, c.k),
    h('span', { class: 'ach__v' }, c.v), h('span', { class: 'ach__d' }, c.d)));
}

// ---- 2.7.0: the monthly workouts challenge (UX §7.50) ---------------------------------------------------------------

/**
 * Everything the workouts card shows, in the minutes card's shape (cardDom): "December: 12 workouts", "5 so far · 28 days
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
    return { level, name, target, amount: t('srew.chal.n', { n: target }), pos: target / gold, reached,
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
 * Whether the workouts challenge is shown: once a non-demo strength workout exists (until 4.0.1 also without a bike,
 * when the other challenge was the bike's).
 * @param {object[]} records
 * @returns {boolean}
 */
export function workoutChallengeShown(records) {
  return (Array.isArray(records) ? records : []).some((r) => isStrength(r) && counted(r));
}

/**
 * The workouts challenge card for Progress (UX §7.50), after the minutes card; null when not shown.
 * @param {object} ctx app context (dom.h)
 * @param {object[]} records
 * @param {number} [now]
 * @returns {HTMLElement|null}
 */
export function workoutChallengeCard(ctx, records, now = Date.now()) {
  if (!workoutChallengeShown(records)) return null;
  return cardDom(ctx, workoutChallengeCardModel(records, { now }),
    { id: 'chal-workouts-title', title: t('srew.chal.title'), metric: 'workoutChallenge' });
}

/**
 * 3.0 (D46, UX §7.59): this month's challenges as rows of "Plans and challenges" (3.5: on Create) — the minutes of
 * every activity (4.0.2) and the workouts (workoutChallengeShown): the card's goal line, its "so far" line and the
 * bar's share. Their cards are one tap away (#/stats?only=challenges).
 * @param {object[]} records every saved record
 * @param {{ now?: number }} [opts]
 * @returns {{ id: 'minutes'|'workouts', title: string, sub: string, p: number, bar: string }[]}
 */
export function challengeRows(records, { now = Date.now() } = {}) {
  const list = Array.isArray(records) ? records : [];
  const row = (id, m) => ({ id, title: m.title, sub: m.sub, p: m.p, bar: m.bar });
  const out = [row('minutes', challengeCardModel(list, { now }))];
  if (workoutChallengeShown(list)) out.push(row('workouts', workoutChallengeCardModel(list, { now })));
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

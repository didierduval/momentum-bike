// Post-ride summary (#/ride/<id>?new=1) and ride detail (#/ride/<id>) of UX_SPEC §5.4: celebration, headline trio,
// achievements, insight, effort rating, FTP suggestion, Power / Heart rate / Cadence cards, ride chart, zones, time per
// level, best efforts (4.17.0: only with measured power), laps, power curve, notes, data sources, export, rename, recalculate, delete with Undo and the
// 5-minute "Resume ride" escape hatch. The exported pure helpers build every displayed value (unit-tested in
// tests/detail-logic.test.mjs); maths come from js/ride/metrics.js, copy from js/ui/strings.js, numbers from
// js/core/format.js. The view itself only talks to `ctx` (db, ui, router, events, charts, dom, exporter).
// 2.0 (PLAN §4.8): a record of any other kind (a workout) is drawn by views/strength-detail.js; a ride's "first ride"
// and its bests compare rides only, and "Apply to earlier rides" rewrites rides only.

import {
  DASH, EN_DASH, PRECISION, distance, fmtClock, fmtCountdown, fmtDec, fmtDuration, fmtInt, fmtSigned, fmtWkg,
  DATE_LOCALE, LANG, dateFormat, isNum, rideName, speed, weight,
} from '../../core/format.js';
import { effectiveFtp } from '../../core/settings.js';
import {
  BEST_WINDOWS, PR_KEYS, celebration, effortRanks, eftp, insights, isDemoRide, isoWeekStart, largestRemainder,
  powerZones, recomputeRide, rpeLoad, streakShown, suggestFtp, weekProgress,
} from '../../ride/metrics.js';
import { compareRide } from '../../ride/compare.js';   // 4.17.0 against your last ride like this
import { goalText, insightText, t, tList, tParts, zoneDescriptor, zoneShort } from '../strings.js';
import { workoutSummaryCard } from '../workout-picker.js';   // 1.3 guided workouts (UX §5.4.2 item 3b)
import { canRaceRide, raceResultCard, raceThisRide } from '../race.js';   // 1.4 race your past self (UX §7.28)
import { challengeHeader, withChallengeCard } from '../challenge.js';   // 1.4 monthly challenge (UX §5.4.1, §7.29)
import { badgeAchCards, badgeCelebration, rideBadgeWins } from '../badges.js';   // 1.4 badges (UX §7.30)
import { isHand, isRide } from '../../core/activity.js';   // 2.0: workouts (every non-ride kind) have their own pages (D32)
import { renderStrengthDetail, renderStrengthSummary } from './strength-detail.js';   // 2.0 (UX §5.17, H10)
import { renderOutdoorPage } from './outdoor-detail.js';   // 2.13.0 outdoor walks, runs and rides (UX §7.53, D43)
import { renderMachinePage } from './machine-detail.js';   // 3.13 treadmill, rower, cross-trainer (UX §7.69, D55)
import { createComboCard, createDoneButton, leaveSession, sessionMenuItem } from '../combo-run.js';   // 2.4.2 Sessions (UX §7.47); 3.14 (D57)
import { openLapPage } from '../lap-page.js';   // 2.14.0 the lap page (UX §7.56)
import { mergeSavedLap, resplitSavedLaps, setSavedLapTrigger } from '../../ride/lap-edit.js';
import { settingLapRule } from '../../core/lap-rule.js';   // 2.15.0 re-split a saved ride's laps
import { lapRuleText, openLapRuleSheet } from '../lap-rule-sheet.js';
import { barActions } from '../page-head.js';   // 4.6 (D69): the magnifier
import { friendsRow } from '../social-share.js';   // 4.12 (D76)

/** Effort-rating chips (UX §5.4.2 item 6): Easy · Moderate · Hard · Very hard · All out. */
export const RPE_VALUES = Object.freeze([2, 4, 6, 8, 10]);
/** "Ended too soon? Resume ride" window after finishing (UX §5.3 item 6). */
export const RESUME_WINDOW_MS = 300_000;
/** Rename input limit (UX §5.4.2 item 2). */
export const NAME_MAX = 40;
/** The Heart rate card needs this many seconds of heart-rate data (UX §5.4.2 item 12). */
export const HR_CARD_MIN_SEC = 60;
const NOTES_MAX = 2000;
const ACH_ORDER = Object.freeze({ pr: 0, goal: 1, week: 2, streak: 3 });
const ACH_ICONS = Object.freeze({ pr: 'trophy', goal: 'target', week: 'ring', streak: 'flame' });
const GB_DAY = Object.freeze({ weekday: 'short', day: 'numeric', month: 'short' });

// ---- pure helpers: route, dates, names ---------------------------------------------------------------------

/**
 * Whether the route query asks for the post-ride summary (`?new=1`). Accepts URLSearchParams, a query string or
 * a plain object.
 * @param {URLSearchParams|string|Record<string, any>|null|undefined} query
 */
export function isSummaryQuery(query) {
  if (!query) return false;
  let v;
  if (typeof query.get === 'function') v = query.get('new');
  else if (typeof query === 'string') v = new URLSearchParams(query.replace(/^\?/, '')).get('new');
  else v = query.new;
  return v === '1' || v === 1 || v === true || v === 'true';
}

/**
 * Day words in the English UI's day-first pattern (UX §6): "Wed 25 Nov"; another year adds it ("Tue 25 Nov 2025").
 * @param {number|null} ms epoch ms
 * @param {number} [now] epoch ms (decides whether the year is shown)
 */
export function dayLabel(ms, now = Date.now()) {
  if (!isNum(ms)) return DASH;
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return DASH;
  const withYear = !isNum(now) || d.getFullYear() !== new Date(now).getFullYear();
  const opts = withYear ? { ...GB_DAY, year: 'numeric' } : GB_DAY;
  if (LANG !== 'en') return dateFormat(DATE_LOCALE, opts).format(d);   // 2.2: "jeu. 3 déc.", "Do., 3. Dez."
  const parts = dateFormat('en-GB', opts).formatToParts(d);
  const pick = (type) => parts.find((p) => p.type === type)?.value;
  return [pick('weekday'), pick('day'), pick('month'), withYear ? pick('year') : null].filter(Boolean).join(' ');
}

/** "Wed 25 Nov, 18:12" (celebration sub-line, summary text); the clock follows the phone's 12 / 24-hour setting. */
export function dateTimeLabel(ms, now = Date.now()) {
  return isNum(ms) ? `${dayLabel(ms, now)}, ${fmtClock(ms)}` : DASH;
}

/** "Wed 25 Nov · 18:12–18:47" (ride detail, UX §5.4.3); without a valid end only the start time. */
export function timeSpanLabel(startMs, endMs, now = Date.now()) {
  if (!isNum(startMs)) return DASH;
  const day = dayLabel(startMs, now);
  if (!isNum(endMs) || endMs <= startMs) return `${day} · ${fmtClock(startMs)}`;
  return `${day} · ${fmtClock(startMs)}${EN_DASH}${fmtClock(endMs)}`;
}

/**
 * A typed ride name: whitespace collapsed, trimmed, at most NAME_MAX characters; empty → `fallback` (the auto name).
 * @param {unknown} text
 * @param {string} fallback
 */
export function cleanRideName(text, fallback) {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim();
  return s ? Array.from(s).slice(0, NAME_MAX).join('').trim() : fallback;
}

/** The ride's display name (stored name, else the auto name of format.rideName). */
export function displayName(ride) {
  const name = typeof ride?.name === 'string' ? ride.name.trim() : '';
  return name || rideName(ride?.startedAt, ride?.goal);
}

/**
 * "Toputure TEB6 · FTMS" (dq.device); the simulator's protocol is left out ("Demo bike"). Null without a name or
 * a protocol.
 * @param {{ name?: string|null, protocol?: string|null }|null} device
 */
export function deviceText(device) {
  const name = typeof device?.name === 'string' && device.name.trim() ? device.name.trim() : null;
  const raw = typeof device?.protocol === 'string' ? device.protocol.trim() : '';
  const protocol = raw && raw !== 'sim' ? raw.toUpperCase() : null;
  if (name && protocol) return t('dq.device', { name, protocol });
  return name ?? protocol;
}

// ---- pure helpers: what is estimated, headline values --------------------------------------------------------

/**
 * Which displayed values are estimates (UX §6 "est." rule): anything from estimated power (sources.power
 * 'estimate') or from virtual speed. Calories count as estimated when they come from estimated power (calories
 * 'power', or 'hr' with seconds that fell back to power).
 * @param {object} ride
 * @returns {{ power: boolean, speed: boolean, distance: boolean, kcal: boolean }}
 */
export function rideEstimates(ride) {
  const src = ride?.sources ?? {};
  const power = src.power === 'estimate';
  const virtual = src.speed === 'virtual';
  const coverage = ride?.summary?.hrCoverage;
  const kcal = power && (src.kcal === 'power' || (src.kcal === 'hr' && !(isNum(coverage) && coverage >= 1)));
  return { power, speed: virtual, distance: virtual, kcal };
}

/**
 * One displayed number: metric key (data-metric / explain key), label, value text, unit text, `est` (the value is
 * an estimate: screen-reader label and explain sheet) and `tag` (draw the est. tag on this label; a card whose
 * numbers all depend on estimated power carries one tag on its title instead, UX §6 rule c).
 */
function stat(metric, value, unit = '', extra = {}) {
  const out = { metric, label: t(`label.${metric}`), value, unit: value === DASH ? '' : unit, est: false, ...extra };
  if (!('tag' in extra)) out.tag = out.est;
  return out;
}

/** 4.17.0: watts lead a ride's page only when the bike measured them; else the heart rate does. */
export function powerMeasured(ride) {
  return isNum(ride?.summary?.avgPower) && !rideEstimates(ride).power;
}

/**
 * The summary trio (UX §5.4.2 item 3): Time (moving) · Distance · Calories; no distance → Avg power; no power
 * either → Avg heart rate. 4.17.0: without measured power the average heart rate takes the place of the calories, which
 * go into the line below (big3Kcal). `label` is the trio label ("Time", "km", "kcal"); `name` the full metric label.
 * @param {object} ride
 * @param {'metric'|'imperial'} [units]
 */
export function big3Items(ride, units = 'metric') {
  const s = ride?.summary ?? {};
  const est = rideEstimates(ride);
  const avgHr = () => stat('avgHr', fmtInt(s.avgHr), t('unit.bpm'), { label: t('sum.big3.avgHr') });
  const hrFirst = !powerMeasured(ride) && isNum(s.avgHr) && hrSeconds(s) >= HR_CARD_MIN_SEC;
  const items = [stat('movingTime', fmtDuration(s.movingSec), '', { label: t('sum.big3.time') })];
  if (isNum(s.distanceM)) {
    const d = distance(s.distanceM, units);
    items.push(stat('distance', d.value, t(`unit.${d.unit}`), { label: t(`unit.${d.unit}`), est: est.distance }));
  } else if (isNum(s.avgPower) && !hrFirst) {
    items.push(stat('avgPower', fmtInt(s.avgPower), t('unit.w'), { label: t('sum.big3.avgPower'), est: est.power }));
  } else {
    items.push(avgHr());
  }
  items.push(hrFirst && isNum(s.distanceM) ? avgHr()
    : stat('kcal', fmtInt(s.kcal), t('unit.kcal'), { label: t('sum.big3.kcal'), est: est.kcal }));
  return items.map((it) => ({ ...it, name: t(`label.${it.metric}`) }));
}

/** 4.17.0: the calories for the small line under the trio, when the heart rate has their place in it; else null. */
export function big3Kcal(ride) {
  const kcal = ride?.summary?.kcal;
  if (!isNum(kcal) || big3Items(ride).some((it) => it.metric === 'kcal')) return null;
  return stat('kcal', fmtInt(kcal), t('unit.kcal'), { est: rideEstimates(ride).kcal });
}

/**
 * 4.17.0 "Against Tue 8 Dec" (UX §5.4.2 item 3a): the signed differences to the last ride like this one (js/ride/compare.js),
 * without a colour or a verdict. A cell is a value with its unit, or the words for "the same"; null without such a ride.
 * @param {object} ride
 * @param {object[]} rides
 * @param {{ units?: 'metric'|'imperial', now?: number }} [opts]
 * @returns {{ id: string, title: string, cells: { key: string, value: string, unit: string }[], knob: string|null } | null}
 */
export function compareModel(ride, rides, { units = 'metric', now = Date.now() } = {}) {
  const c = compareRide(ride, rides);
  if (!c) return null;
  const at = c.ride.startedAt;
  const sameDay = new Date(at).toDateString() === new Date(ride.startedAt).toDateString();
  const cell = (key, n, digits, unit) => (Number(n.toFixed(digits)) === 0 ? { key, value: t(`sum.cmp.same.${key}`), unit: '' }
    : { key, value: fmtSigned(n, digits), unit });
  const cells = [cell('time', c.sec / 60, 0, t('unit.min'))];
  if (c.m !== null) {
    const { unit } = distance(0, units);
    cells.push(cell('distance', units === 'imperial' ? c.m / 1609.344 : c.m / 1000, 1, t(`unit.${unit}`)));
  }
  if (c.bpm !== null) cells.push(cell('hr', c.bpm, 0, t('unit.bpm')));
  return {
    id: c.ride.id,
    title: t('sum.cmp.title', { date: sameDay ? dateTimeLabel(at, now) : dayLabel(at, now) }),
    cells,
    knob: c.level && t('sum.cmp.knob', { now: fmtInt(c.level.now), then: fmtInt(c.level.then) }),
  };
}

/** "Elapsed 41:12 · paused 2:05" under the trio; null when nothing was paused. */
export function elapsedCaption(summary) {
  const paused = summary?.pausedSec;
  if (!isNum(paused) || paused < 1) return null;
  return t('sum.elapsedCaption', { elapsed: fmtDuration(summary.elapsedSec), paused: fmtDuration(paused) });
}

// ---- pure helpers: celebration and achievements --------------------------------------------------------------

/** Value text of a personal best: power "196 W", longest ride "32:10", farthest ride "15.42 km". */
function prText(key, value, units) {
  if (!isNum(value)) return DASH;
  if (key === 'longestRide') return fmtDuration(value);
  if (key === 'farthestRide') {
    const d = distance(value, units);
    return `${d.value} ${t(`unit.${d.unit}`)}`;
  }
  return `${fmtInt(value)} ${t('unit.w')}`;
}

/** Whether a PR value is an estimate (power PRs on estimated power, farthest ride on virtual speed). */
function prEstimated(key, est) {
  if (key === 'farthestRide') return est.distance;
  return key !== 'longestRide' && est.power;
}

/** "+2:14 over" amount of a goal ride (time / zone in m:ss, distance in km or mi, kcal); null when nothing is over. */
function goalOver(type, amount, units) {
  if (!isNum(amount)) return null;
  if (type === 'distance') {
    if (amount < 10) return null;
    const d = distance(amount, units);
    return `${d.value} ${t(`unit.${d.unit}`)}`;
  }
  if (type === 'kcal') return amount >= 0.5 ? `${fmtInt(amount)} ${t('unit.kcal')}` : null;
  return amount >= 1 ? fmtDuration(amount) : null;
}

const streakUnit = (a, n) => t(a.key === 'weeks' ? 'unit.weeks' : 'unit.days', { n });

/** Stored achievements that can be shown: a known type with a value; PRs with a known key; 4.17.0: streaks by streakShown(). */
function validAchievements(list) {
  return (Array.isArray(list) ? list : []).filter((a) => a && Object.hasOwn(ACH_ORDER, a.type) && isNum(a.value)
    && (a.type !== 'pr' || PR_KEYS.includes(a.key)) && (a.type !== 'streak' || streakShown(a)));
}

/**
 * The single summary header (UX §5.4.1): PR > goal > weekly goal > streak > plain; demo rides are plain with the
 * "Demo ride." title. Plain headers use `plainTitle` (the insight title) and carry no medal or confetti.
 * @param {object} ride
 * @param {{ units?: 'metric'|'imperial', plainTitle?: string }} [opts]
 * @returns {{ level: string, icon: string|null, over: string|null, title: string, est: boolean, line: string|null }}
 */
export function celebrationModel(ride, { units = 'metric', plainTitle = '' } = {}) {
  const demo = isDemoRide(ride);
  const { level, achievement: a } = celebration(validAchievements(ride?.achievements), { isDemo: demo });
  const est = rideEstimates(ride);
  const base = { level, icon: ACH_ICONS[level] ?? null, est: false, line: null };
  if (level === 'pr') {
    return { ...base, over: t('cel.pr.over'),
      title: t('cel.pr.title', { record: t(`record.${a.key}`), value: prText(a.key, a.value, units) }),
      est: prEstimated(a.key, est),
      line: isNum(a.delta) ? t('cel.pr.sub', { delta: prText(a.key, a.delta, units) }) : null };
  }
  if (level === 'goal') {
    const zone = a.key === 'zone';
    const over = goalOver(a.key, a.delta, units);
    const line = zone
      ? (isNum(a.onTargetSec) ? t('cel.goal.subZone', { time: fmtDuration(a.onTargetSec) }) : null)
      : (over ? t('cel.goal.sub', { amount: over }) : null);
    return { ...base, over: t('cel.goal.over'), title: goalText(ride?.goal, { units, style: 'title' }), line };
  }
  if (level === 'week') {
    const spare = isNum(a.spareDays) ? Math.max(0, Math.round(a.spareDays)) : 0;
    return { ...base, over: t('cel.week.over'), title: t('cel.week.title', { value: a.value, goal: a.goal }),
      line: spare > 0 ? t('cel.week.sub', { n: spare }) : t('cel.week.subLast') };
  }
  if (level === 'streak') {
    return { ...base, over: t('cel.streak.over'),
      title: t(a.key === 'weeks' ? 'cel.streak.weeks' : 'cel.streak.days', { n: a.value }),
      line: isNum(a.best) ? t('cel.streak.sub', { best: streakUnit(a, a.best) }) : null };
  }
  if (demo) return { ...base, over: null, title: t('cel.demo.title'), line: t('cel.demo.line') };
  return { ...base, over: null, title: plainTitle || t('ins.title.nice') };
}

/**
 * Achievement cards (UX §5.4.2 item 4) in celebration priority order (PRs by PR_KEYS, then goal, week, streak).
 * Demo rides have none.
 * @param {object} ride
 * @param {'metric'|'imperial'} [units]
 * @returns {{ type: string, icon: string, k: string, v: string, est: boolean, d: string|null }[]}
 */
export function achievementCards(ride, units = 'metric') {
  if (!ride || isDemoRide(ride)) return [];
  const est = rideEstimates(ride);
  const prIndex = (a) => (a.type === 'pr' ? PR_KEYS.indexOf(a.key) : 0);
  const list = validAchievements(ride.achievements)
    .sort((a, b) => ACH_ORDER[a.type] - ACH_ORDER[b.type] || prIndex(a) - prIndex(b));
  return list.map((a) => {
    const card = { type: a.type, icon: ACH_ICONS[a.type], est: false, d: null };
    if (a.type === 'pr') {
      return { ...card, k: t(`record.${a.key}`), v: prText(a.key, a.value, units), est: prEstimated(a.key, est),
        d: isNum(a.delta) ? t('ach.delta.best', { delta: prText(a.key, a.delta, units) }) : null };
    }
    if (a.type === 'goal') {
      const zone = a.key === 'zone';
      const over = goalOver(a.key, a.delta, units);
      const d = zone
        ? (isNum(a.onTargetSec) ? t('ach.delta.zone', { time: fmtDuration(a.onTargetSec), z: a.zone }) : null)
        : (over ? t('ach.delta.over', { amount: over }) : null);
      return { ...card, k: t('ach.goal'), v: goalText(ride.goal, { units, style: 'title' }), d };
    }
    if (a.type === 'week') {
      return { ...card, k: t('ach.week'), v: t('ach.week.value', { value: a.value, goal: a.goal }),
        d: t('ach.week.delta') };
    }
    return { ...card, k: t('ach.streak'), v: streakUnit(a, a.value),
      d: isNum(a.best) ? t('cel.streak.sub', { best: streakUnit(a, a.best) }) : null };
  });
}

/** Badges under the detail top bar (UX §5.4.3): 'pr', 'goal', 'demo' in that order. */
export function rideBadges(ride) {
  const list = Array.isArray(ride?.achievements) ? ride.achievements : [];
  const out = [];
  if (list.some((a) => a?.type === 'pr')) out.push('pr');
  if (list.some((a) => a?.type === 'goal')) out.push('goal');
  if (isDemoRide(ride)) out.push('demo');
  return out;
}

// ---- pure helpers: insight, effort rating, FTP suggestion, resume ---------------------------------------------

/**
 * Insight card text (UX §9.7) for a saved ride: metrics.insights() codes composed by strings.insightText(). The
 * load is the power TSS only (the insight is not recomputed after the effort rating); the week line only shows
 * while the ride's ISO week is the current one.
 * @param {object} ride
 * @param {object[]} rides every saved ride (this one included or not)
 * @param {object} settings
 * @param {number} [now]
 * @returns {{ title: string, sentence: string, sentenceParts: { text: string, bold: boolean }[], weekLine: string }}
 */
export function insightModel(ride, rides, settings, now = Date.now()) {
  const s = ride?.summary ?? {};
  const demo = isDemoRide(ride);
  const list = Array.isArray(rides) ? rides.filter(Boolean) : [];
  const all = ride && !list.some((r) => r.id === ride.id) ? [...list, ride] : list;
  // 2.0 (PLAN §3.10): "a first ride" compares rides only; the week line counts what the week card counts
  const earlier = all.filter((r) => r.id !== ride?.id && isRide(r) && !isDemoRide(r) && isNum(r.startedAt)
    && r.startedAt < ride?.startedAt);
  const hasPr = (Array.isArray(ride?.achievements) ? ride.achievements : []).some((a) => a?.type === 'pr'
    && PR_KEYS.includes(a.key));
  const sameWeek = isNum(ride?.startedAt) && isoWeekStart(ride.startedAt) === isoWeekStart(now);
  const week = sameWeek ? weekProgress(all, settings?.goals?.weeklyMinutes, now) : null;
  const codes = insights({ ...s, load: isNum(s.tss) ? s.tss : null },
    { isFirst: !demo && earlier.length === 0, isDemo: demo, hasPr, week });
  return insightText(codes, s, settings);
}

/** The word of a stored effort rating ("Hard"), '' when unset or not one of the chips. */
export function rpeWord(rpe) {
  return RPE_VALUES.includes(rpe) ? t(`rpe.${rpe}`) : '';
}

/**
 * rides.update() patch for an effort rating (null clears it). Without a power TSS the summary's load becomes the
 * RPE load (CONTRACT_CHANGES §6.2): 100 × hours × (rpe / 10)², loadSource 'rpe'.
 * @param {object} ride
 * @param {number|null} rpe
 */
export function rpePatch(ride, rpe) {
  const value = RPE_VALUES.includes(rpe) ? rpe : null;
  const patch = { rpe: value };
  const s = ride?.summary;
  if (s && typeof s === 'object' && !isNum(s.tss)) {
    const load = rpeLoad(value, s.movingSec);
    patch.summary = { ...s, load, loadSource: load === null ? null : 'rpe' };
  }
  return patch;
}

/**
 * FTP suggestion card (UX §7.13, D1) on the summary of the ride that produced the eFTP: shown when the eFTP was not
 * dismissed (±3 %) and the FTP is unset, provisional or ≥ 3 % away. Never applied automatically.
 * @param {object} ride
 * @param {object[]} rides every saved ride
 * @param {object} settings
 * @param {number} [now]
 * @returns {{ watts: number, best20: number, current: number|null, provisional: boolean, lines: string[],
 *   use: string } | null}
 */
export function ftpSuggestion(ride, rides, settings, now = Date.now()) {
  if (!ride || isDemoRide(ride)) return null;
  const list = Array.isArray(rides) ? rides.filter(Boolean) : [];
  const all = list.some((r) => r.id === ride.id) ? list : [...list, ride];
  const est = eftp(all, { now });
  if (!est || est.rideId !== ride.id) return null;
  const eff = effectiveFtp(settings?.profile);
  const provisional = eff?.provisional === true;
  const watts = suggestFtp(est, { ftp: eff?.watts ?? null, provisional,
    dismissedW: settings?.data?.ftpDismissedW ?? null });
  if (watts === null) return null;
  const lines = [];
  if (!eff) {
    lines.push(t('ftp.suggest.none', { ftp: watts }));
  } else {
    if (provisional) lines.push(t('ftp.suggest.provisional'));
    lines.push(t('ftp.suggest.ride', { best: Math.round(est.best20), ftp: watts, current: eff.watts }));
  }
  return { watts, best20: est.best20, current: eff?.watts ?? null, provisional, lines,
    use: t('ftp.use', { ftp: watts }) };
}

/** The one-time profile nudge (UX §5.4.2 item 8): onboarding's profile step was skipped and no age was given. */
export function showProfileNudge(settings) {
  return settings?.profileSkipped === true && !isNum(settings?.profile?.birthYear);
}

/**
 * Seconds left in the "Resume ride" window for this ride (0 when closed or for another ride).
 * @param {{ rideId: string, finishedAt: number }|null} lastFinished ctx.lastFinished
 * @param {string} rideId
 * @param {number} [now]
 */
export function resumeRemainingSec(lastFinished, rideId, now = Date.now()) {
  if (!lastFinished || lastFinished.rideId !== rideId || !isNum(lastFinished.finishedAt) || !isNum(now)) return 0;
  return Math.max(0, (lastFinished.finishedAt + RESUME_WINDOW_MS - now) / 1000);
}

// ---- pure helpers: stat cards ----------------------------------------------------------------------------------

/**
 * Power card (UX §5.4.2 item 9): row 1 Avg · NP · Max · IF, row 2 TSS · VI · kJ · W/kg (precision per D6).
 * Without a power TSS the load cell shows the RPE load with "from your effort rating".
 * @param {object} summary
 * @returns {object[][]} two rows of stat objects
 */
export function powerStats(summary) {
  const s = summary ?? {};
  const rpe = !isNum(s.tss) && s.loadSource === 'rpe' && isNum(s.load);
  return [
    [stat('avgPower', fmtInt(s.avgPower), t('unit.w')), stat('np', fmtInt(s.np), t('unit.w')),
      stat('maxPower', fmtInt(s.maxPower), t('unit.w')), stat('if', fmtDec(s.intensity, PRECISION.if))],
    [stat('tss', fmtInt(rpe ? s.load : s.tss), '', { foot: rpe ? t('sum.loadRpe') : null }),
      stat('vi', fmtDec(s.vi, PRECISION.vi)), stat('kj', fmtInt(s.kj), t('unit.kj')), stat('wkg', fmtWkg(s.avgWkg))],
  ];
}

/** Seconds of heart-rate data in a ride (coverage × moving time; old rides without coverage count as enough). */
export function hrSeconds(summary) {
  const s = summary ?? {};
  if (isNum(s.hrCoverage) && isNum(s.movingSec)) return s.hrCoverage * s.movingSec;
  return isNum(s.avgHr) ? Infinity : 0;
}

/**
 * Heart rate card (UX §5.4.2 item 12): Avg · Max · % of max (avg) · EF · HR drift; EF and drift only when the
 * summary has them (≥ 80 % coverage, drift ≥ 20 min) and tagged est. on estimated power.
 * @param {object} summary
 * @param {{ estimated?: boolean }} [opts]
 */
export function hrStats(summary, { estimated = false } = {}) {
  const s = summary ?? {};
  const out = [stat('avgHr', fmtInt(s.avgHr), t('unit.bpm')), stat('maxHr', fmtInt(s.maxHr), t('unit.bpm'))];
  if (isNum(s.avgHr) && isNum(s.profileMaxHr) && s.profileMaxHr > 0) {
    out.push(stat('hrPctMax', fmtInt((s.avgHr / s.profileMaxHr) * 100), '%'));
  }
  if (isNum(s.ef)) out.push(stat('ef', fmtDec(s.ef, PRECISION.ef), '', { est: estimated }));
  if (isNum(s.decoupling)) {
    out.push(stat('decoupling', fmtDec(s.decoupling, PRECISION.decoupling), '%', { est: estimated }));
  }
  return out;
}

/**
 * Cadence, speed & level card (UX §5.4.2 item 13) in spec order, as `.stats4` rows: [Avg cadence · Max cadence ·
 * Revolutions] then [Avg speed · Max speed · Avg level · Max level] — the long "Revolutions" label keeps an empty
 * column beside it. Only the groups the ride has data for; empty rows are dropped.
 * @param {object} summary
 * @param {{ units?: 'metric'|'imperial', virtual?: boolean }} [opts] virtual: speed is an estimate
 * @returns {object[][]}
 */
export function cadenceStats(summary, { units = 'metric', virtual = false } = {}) {
  const s = summary ?? {};
  const cadence = [];
  const rest = [];
  if (isNum(s.avgCadence) || isNum(s.maxCadence)) {
    cadence.push(stat('avgCadence', fmtInt(s.avgCadence), t('unit.rpm')),
      stat('maxCadence', fmtInt(s.maxCadence), t('unit.rpm')), stat('revolutions', fmtInt(s.revolutions)));
  }
  if (isNum(s.avgSpeed) || isNum(s.maxSpeed)) {
    const avg = speed(s.avgSpeed, units);
    const max = speed(s.maxSpeed, units);
    rest.push(stat('avgSpeed', avg.value, avg.unit, { est: virtual }),
      stat('maxSpeed', max.value, max.unit, { est: virtual }));
  }
  if (isNum(s.avgLevel)) {
    rest.push(stat('avgLevel', fmtDec(s.avgLevel, PRECISION.avgLevel)), stat('maxLevel', fmtInt(s.maxLevel)));
  }
  return [cadence, rest].filter((row) => row.length > 0);
}

/**
 * 2.10.3: whether a ride's result can be shared with a link — it followed a workout (kept on its goal) or it was a part
 * of a session still in your sessions.
 * @param {object|null} ride
 * @param {object|null} library kv 'library'
 */
export function canShareRideResult(ride, library) {
  if (!ride || typeof ride !== 'object') return false;
  const w = ride.goal?.type === 'workout' ? ride.goal.workout : null;
  if (w && typeof w === 'object' && typeof w.id === 'string') return true;
  const sid = ride.combo?.sid;
  return typeof sid === 'string' && (Array.isArray(library?.combos) ? library.combos : []).some((c) => c?.id === sid);
}

/**
 * Time per level rows (UX §10.12): one per used level, ascending, bar = share of moving time.
 * @param {Record<string, number>|null} levelSecs summary.levelSecs
 * @param {number|null} movingSec
 * @returns {{ level: number, name: string, time: string, p: number, label: string }[]}
 */
export function levelRows(levelSecs, movingSec) {
  if (!levelSecs || typeof levelSecs !== 'object') return [];
  const entries = Object.entries(levelSecs).map(([k, v]) => [Number(k), v])
    .filter(([level, sec]) => isNum(level) && isNum(sec) && sec > 0)
    .sort((a, b) => a[0] - b[0]);
  const used = entries.reduce((sum, [, sec]) => sum + sec, 0);
  const total = isNum(movingSec) && movingSec > 0 ? Math.max(movingSec, used) : used;
  return entries.map(([level, sec]) => {
    const n = Number.isInteger(level) ? level : Number(level.toFixed(1));
    const label = t('sum.timePerLevel', { n, time: fmtDuration(sec) });
    const cut = label.lastIndexOf(' · ');
    return { level, name: cut > 0 ? label.slice(0, cut) : label, time: fmtDuration(sec),
      p: total > 0 ? Math.min(1, sec / total) : 0, label };
  });
}

/**
 * Time-in-zone rows (UX §10.4): every zone in order with "Z3 Tempo", its descriptor, m:ss, a largest-remainder
 * percentage ("36 %") and the bar share; zones with 0 s are `empty`.
 * @param {(number|null)[]|null} secs summary.powerZoneSecs (7) or hrZoneSecs (5)
 * @param {'power'|'hr'} [kind]
 */
export function zoneRows(secs, kind = 'power') {
  if (!Array.isArray(secs) || !secs.length) return [];
  const vals = secs.map((v) => (isNum(v) && v > 0 ? v : 0));
  const total = vals.reduce((a, b) => a + b, 0);
  const pcts = largestRemainder(vals);
  const prefix = kind === 'hr' ? 'h' : 'p';
  return vals.map((sec, i) => ({
    zone: i + 1, key: `${prefix}${i + 1}`, name: zoneShort(i + 1, kind),
    desc: zoneDescriptor(i + 1, kind, { sentence: false }), sec, time: fmtDuration(sec), pct: `${pcts[i]} %`,
    p: total > 0 ? sec / total : 0, empty: sec <= 0,
  }));
}

/**
 * Best-efforts table rows (UX §5.4.2 item 14) from metrics.effortRanks(): only windows the ride covered.
 * @param {Record<number, { watts: number, wkg: number|null, rank: number|null, delta: number|null }|null>} ranks
 */
export function bestRows(ranks) {
  return BEST_WINDOWS.filter((sec) => isNum(ranks?.[sec]?.watts)).map((sec) => {
    const r = ranks[sec];
    return { sec, window: t(`bests.window.${sec}`), watts: fmtInt(r.watts), wkg: fmtWkg(r.wkg), rank: r.rank ?? null,
      rankText: r.rank ? t(`bests.rank.${r.rank}`) : '',
      vsBest: isNum(r.delta) ? t('bests.vsBest', { signed: fmtSigned(r.delta) }) : DASH };
  });
}

/**
 * Laps table rows (UX §5.4.2 item 15, ≥ 2 laps): # · Time · km · Avg W · NP · rpm · bpm · Δ W (neutral delta of
 * the average watts against the previous lap, in whole watts as shown).
 * @param {object[]} laps ride.laps
 * @param {'metric'|'imperial'} [units]
 */
export function lapRows(laps, units = 'metric') {
  const list = (Array.isArray(laps) ? laps : []).filter((lap) => lap && lap.summary && typeof lap.summary === 'object');
  if (list.length < 2) return [];
  return list.map((lap, i) => {
    const s = lap.summary;
    const prev = i > 0 ? list[i - 1].summary : null;
    const d = isNum(s.avgPower) && isNum(prev?.avgPower) ? Math.round(s.avgPower) - Math.round(prev.avgPower) : null;
    return {
      index: isNum(lap.index) ? lap.index : i + 1, time: fmtDuration(s.movingSec),
      distance: distance(s.distanceM, units).value, avgW: fmtInt(s.avgPower), np: fmtInt(s.np),
      rpm: fmtInt(s.avgCadence), bpm: fmtInt(s.avgHr),
      delta: d === null ? null : { text: fmtSigned(d), dir: d > 0 ? 'up' : d < 0 ? 'down' : null },
    };
  });
}

/**
 * All-time best power curve of the other non-demo rides (UX §10.6 reference line): the highest watts per duration
 * over their summary.curve points; ties keep the earlier ride. Points carry date and rideId.
 * @param {object[]} rides
 * @param {{ excludeId?: string|null }} [opts]
 * @returns {{ sec: number, watts: number, date: number, rideId: string }[]}
 */
export function bestCurve(rides, { excludeId = null } = {}) {
  const best = new Map();
  const list = (Array.isArray(rides) ? rides : []).filter((r) => r && r.id !== excludeId && !isDemoRide(r))
    .sort((a, b) => (a.startedAt ?? 0) - (b.startedAt ?? 0));
  for (const r of list) {
    for (const p of Array.isArray(r.summary?.curve) ? r.summary.curve : []) {
      if (!p || !isNum(p.sec) || p.sec < 1 || !isNum(p.watts) || p.watts <= 0) continue;
      const cur = best.get(p.sec);
      if (!cur || p.watts > cur.watts) best.set(p.sec, { sec: p.sec, watts: p.watts, date: r.startedAt, rideId: r.id });
    }
  }
  return [...best.values()].sort((a, b) => a.sec - b.sec);
}

const gatedWatts = (v) => (isNum(v) && v > 0 && v <= 2000 ? v : 0);

/**
 * Sample range [start, end) of the best `w`-second power window (nulls count as 0, as in the best efforts; the first
 * window wins ties), for the ride chart's best-effort highlight.
 * @param {(number|null)[]} power streams.power
 * @param {number} w seconds
 * @returns {{ start: number, end: number, watts: number } | null}
 */
export function bestWindow(power, w) {
  const vals = Array.isArray(power) ? power : [];
  if (!Number.isInteger(w) || w < 1 || w > vals.length) return null;
  let sum = 0;
  for (let i = 0; i < w; i += 1) sum += gatedWatts(vals[i]);
  let best = sum;
  let start = 0;
  for (let i = w; i < vals.length; i += 1) {
    sum += gatedWatts(vals[i]) - gatedWatts(vals[i - w]);
    if (sum > best + 1e-9) {
      best = sum;
      start = i - w + 1;
    }
  }
  return { start, end: start + w, watts: best / w };
}

// ---- pure helpers: data-quality lines, summary text ------------------------------------------------------------

/** "From the grips — 62 % of the ride had a reading" / "From your strap"; null without a heart-rate source. */
export function hrSourceLine(hr, coverage) {
  if (hr === 'strap') return t('dq.hrStrap');
  if (hr === 'grips' || hr === 'mixed') {
    return t('dq.hrGrips', { pct: isNum(coverage) ? Math.round(coverage * 100) : 0 });
  }
  return null;
}

/** The power data-quality line: estimate with its calibration, or the bike's figure; null without power. */
export function powerSourceLine(ride) {
  const p = ride?.sources?.power;
  if (p === 'estimate') {
    return t('dq.powerEst', { cal: isNum(ride?.calibrationPct) ? Math.round(ride.calibrationPct) : 100 });
  }
  if (p === 'bike') return t('dq.powerBike');
  return null;
}

/**
 * "About this data" source lines (UX §5.4.2 item 18): power, heart rate, speed, calories.
 * @param {object} ride
 * @returns {string[]}
 */
export function aboutLines(ride) {
  const src = ride?.sources ?? {};
  const out = [powerSourceLine(ride), hrSourceLine(src.hr, ride?.summary?.hrCoverage)];
  const speedKey = { bike: 'dq.speedBike', cadence: 'dq.speedCadence', virtual: 'dq.speedVirtual' }[src.speed];
  if (speedKey) out.push(t(speedKey));
  const fromKey = { power: 'nums.kcalFrom.power', hr: 'nums.kcalFrom.hr', bike: 'nums.kcalFrom.bike' }[src.kcal];
  if (fromKey) out.push(t('dq.kcal', { from: t(fromKey) }));
  return out.filter(Boolean);
}

/**
 * Profile snapshot of the ride, "FTP 175 W · 78.0 kg · max HR 182 (from age)", as segments so the view can put the
 * "provisional" tag (D1) right after the FTP; the max-HR part is left out when unknown. [] without any value.
 * @param {object} summary
 * @param {'metric'|'imperial'} [units]
 * @returns {({ text: string } | { tag: string })[]}
 */
export function profileParts(summary, units = 'metric') {
  const s = summary ?? {};
  const ftp = isNum(s.ftp) && s.ftp > 0 ? Math.round(s.ftp) : null;
  const kg = isNum(s.weightKg) && s.weightKg > 0 ? weight(s.weightKg, units) : null;
  const maxHr = isNum(s.profileMaxHr) && s.profileMaxHr > 0 ? Math.round(s.profileMaxHr) : null;
  const from = s.maxHrSource === 'user' ? t('dq.from.user') : s.maxHrSource === 'age' ? t('dq.from.age') : null;
  if (ftp === null && kg === null && maxHr === null) return [];
  const parts = tParts('dq.profile', { ftp, weight: kg ? `${kg.value} ${t(`unit.${kg.unit}`)}` : null, maxHr, from });
  const at = (name) => parts.findIndex((p) => p.param === name);
  let end = parts.length;
  if (maxHr === null && at('weight') >= 0) end = at('weight') + 1;
  else if (from === null && at('maxHr') >= 0) end = at('maxHr') + 1;
  const out = [];
  parts.slice(0, end).forEach((p, i, list) => {
    if (s.ftpProvisional === true && ftp !== null && i > 0 && list[i - 1].param === 'ftp' && !p.param) {
      const unit = p.text.match(/^\s*W/);
      if (unit) {
        out.push({ text: `${unit[0]} ` }, { tag: t('ftp.provisional') }, { text: p.text.slice(unit[0].length) });
        return;
      }
    }
    out.push({ text: p.text });
  });
  return out.filter((p) => p.tag || p.text);
}

/**
 * Plain text for "Copy summary text": name · date, then time · distance · kcal · avg W (est.) · avg bpm, then
 * the notes.
 * @param {object} ride
 * @param {'metric'|'imperial'} [units]
 * @param {number} [now]
 */
export function summaryText(ride, units = 'metric', now = Date.now()) {
  const s = ride?.summary ?? {};
  const est = rideEstimates(ride);
  const bits = [fmtDuration(s.movingSec)];
  if (isNum(s.distanceM)) {
    const d = distance(s.distanceM, units);
    bits.push(`${d.value} ${t(`unit.${d.unit}`)}`);
  }
  if (isNum(s.kcal)) bits.push(`${fmtInt(s.kcal)} ${t('unit.kcal')}`);
  if (isNum(s.avgPower)) bits.push(`${fmtInt(s.avgPower)} ${t('unit.w')}${est.power ? ` ${t('common.est')}` : ''}`);
  if (isNum(s.avgHr)) bits.push(`${fmtInt(s.avgHr)} ${t('unit.bpm')}`);
  const lines = [`${displayName(ride)} · ${dateTimeLabel(ride?.startedAt, now)}`, bits.join(' · ')];
  const notes = typeof ride?.notes === 'string' ? ride.notes.trim() : '';
  if (notes) lines.push(notes);
  return lines.join('\n');
}

// ---- the view ----------------------------------------------------------------------------------------------------

let active = null;

export default {
  id: 'detail',

  /**
   * @param {HTMLElement} root the #view outlet
   * @param {object} ctx app context (ARCHITECTURE §8, CONTRACT_CHANGES §8.2)
   * @param {{ id?: string, query?: any }} [params] ride id and route query (`new=1` → summary)
   */
  mount(root, ctx, params = {}) {
    active?.destroy();
    active = new DetailView(root, ctx, params ?? {});
  },

  /** Removes every listener, timer, observer, chart and overlay this view created. */
  unmount() {
    active?.destroy();
    active = null;
  },
};

const hasData = (col) => Array.isArray(col) && col.some(isNum);
const sampleCount = (streams) => (Array.isArray(streams?.t) ? streams.t.length : 0);

class DetailView {
  constructor(root, ctx, params) {
    this.root = root;
    this.ctx = ctx;
    this.h = ctx.dom.h;
    this.icon = ctx.dom.icon;
    this.id = params.id === undefined || params.id === null ? '' : String(params.id);
    this.isSummary = isSummaryQuery(params.query);
    this.alive = true;
    this.ride = null;
    this.streams = null;
    this.rides = [];
    this.charts = [];
    this.closers = new Set();
    this.infos = new WeakMap();
    this.files = null;
    this.idle = null;
    this.timer = 0;
    this.disposeLongPress = null;
    this.writes = Promise.resolve();
    this.notesDirty = false;
    this.notesEl = null;
    this.nameEls = [];
    this.highlightSec = null;
    this.showNudge = false;
    this.onHidden = () => { if (document.visibilityState === 'hidden') this.saveNotes(); };
    document.addEventListener('visibilitychange', this.onHidden);
    // "Apply to earlier rides" (FTP suggestion) rewrites every ride: show this one's new numbers (typed notes are
    // saved first, and the reload waits for that write).
    this.offUpdated = ctx.events?.on?.('ride-updated', (e) => {
      if (!e?.all || !this.alive || !this.ride) return;
      this.saveNotes();
      this.writes.then(() => { if (this.alive) this.load(); });
    });
    this.renderShell();
    this.load();
  }

  get units() {
    return this.ctx.settings?.units === 'imperial' ? 'imperial' : 'metric';
  }

  // ---- loading -------------------------------------------------------------------------------------------------

  async load() {
    let ride = null;
    let streams = null;
    let rides = [];
    try {
      [ride, streams, rides] = await Promise.all([this.ctx.db.rides.get(this.id), this.ctx.db.streams.get(this.id),
        this.ctx.db.rides.list().catch(() => [])]);
    } catch (err) {
      if (this.alive) this.renderError(err);
      return;
    }
    if (!this.alive) return;
    if (!ride) {
      this.ctx.router.go(this.isSummary ? '#/ride' : '#/history', { replace: true });
      return;
    }
    if (ride.kind === 'outdoor') {   // 2.13.0: an outdoor activity's page is views/outdoor-detail.js's (D43)
      if (typeof this.offKind === 'function') this.offKind();
      this.offKind = renderOutdoorPage(this.root, ride, this.ctx,
        { summary: this.isSummary, streams: sampleCount(streams) > 0 ? streams : null, records: rides });
      return;
    }
    if (ride.kind === 'machine') {   // 3.13: a machine session's page is views/machine-detail.js's (D55)
      if (typeof this.offKind === 'function') this.offKind();
      this.offKind = renderMachinePage(this.root, ride, this.ctx, { summary: this.isSummary, records: rides });
      return;
    }
    if (!isRide(ride)) {   // 2.0: a workout's summary or detail is views/strength-detail.js's (H10)
      if (typeof this.offKind === 'function') this.offKind();
      // 4.19.0 (D84): an activity added by hand has no summary page, whatever the address says
      this.offKind = (this.isSummary && !isHand(ride) ? renderStrengthSummary : renderStrengthDetail)(this.root, ride, this.ctx,
        { streams: sampleCount(streams) > 0 ? streams : null, records: Array.isArray(rides) ? rides : [] });
      return;
    }
    this.ride = ride;
    this.streams = sampleCount(streams) > 0 ? streams : null;
    this.rides = Array.isArray(rides) ? rides : [];
    if (this.isSummary && showProfileNudge(this.ctx.settings)) {
      this.showNudge = true;                                  // one-time: shown on this summary only
      this.ctx.saveSettings({ profileSkipped: false }).catch(() => {});
    }
    this.render();
  }

  // ---- rendering -----------------------------------------------------------------------------------------------

  renderShell() {
    const { h } = this;
    this.root.replaceChildren(h('div', { class: 'page' }, this.topbar(), h('div', { class: 'page__body' })));
  }

  renderError() {
    const { h, icon } = this;
    const retry = h('button', { class: 'btn btn--primary btn--xl', type: 'button',
      onClick: () => { this.renderShell(); this.load(); } }, t('common.tryAgain'));
    this.root.replaceChildren(h('div', { class: 'page' }, this.topbar(),
      h('div', { class: 'empty' }, h('div', { class: 'empty__art' }, icon('warning', 'ic--lg')),
        h('h2', { class: 'empty__title' }, t('err.generic')), h('div', { class: 'empty__actions' }, retry))));
  }

  render() {
    const { h } = this;
    const scroll = this.root.querySelector('.page')?.scrollTop ?? 0;
    this.teardownContent();
    const ride = this.ride;
    this.est = rideEstimates(ride);
    this.insight = insightModel(ride, this.rides, this.ctx.settings);
    this.cel = celebrationModel(ride, { units: this.units, plainTitle: this.insight.title });
    // 1.4: a monthly-challenge level reached on this ride outranks a streak or plain header (js/ui/challenge.js)
    this.cel = challengeHeader(this.cel, ride, this.rides);
    // 1.4 badges (UX §5.4.1, §7.30): the badges this ride earned — achievement cards, and the summary's header when
    // nothing else celebrates (worked out from the history, never stored)
    this.badgeWins = rideBadgeWins(ride, this.rides, this.ctx.settings);
    if (this.isSummary && this.cel.level === 'plain') this.cel = badgeCelebration(this.badgeWins) ?? this.cel;
    const plain = this.cel.level === 'plain';   // a Plain header already shows the insight title (UX §5.4.2 item 5)
    const sections = this.isSummary ? [
      this.celebrate(), this.comboSlot(), this.autoFinishedBanner(), this.big3(), friendsRow(this.ctx, ride), this.raceCard(), this.achStrip(), this.insightCard(plain),
      this.rpeCard(), this.stretchCard(), this.ftpCard(), this.nudgeCard(),
    ] : [this.detailHead(), this.big3(), friendsRow(this.ctx, ride), this.raceCard(), this.achStrip(), this.insightCard(false), this.rpeCard()];
    // 4.17.0: the heart rate and the chart first, and no table of best watts, unless the bike measured them
    sections.push(...(powerMeasured(ride)
      ? [this.powerCard(), this.chartCard(), this.zonesCard(), this.hrCard(), this.cadenceCard(), this.bestsCard()]
      : [this.hrCard(), this.chartCard(), this.powerCard(), this.zonesCard(), this.cadenceCard()]),
    this.lapsCard(), this.curveCard(), this.notesCard(), this.aboutCard(), this.footer());
    // 4.17.0 "Against Tue 8 Dec" right under the headline trio, then 1.3 "Pyramid · stopped at step 9 of 15"
    sections.splice(sections.findIndex((el) => el?.classList?.contains('big3')) + 1, 0, this.compareCard(),
      workoutSummaryCard(ride));
    const page = h('div', { class: 'page' }, this.topbar(), h('div', { class: 'page__body' }, sections),
      this.isSummary ? this.stickyCta() : null);
    this.root.replaceChildren(page);
    page.scrollTop = scroll;
    this.mountCharts();
    this.disposeLongPress = this.ctx.dom.longPress(page,   // 2.14.0: a long press on the laps table opens the lap page
      { selector: '[data-metric], [data-laps]', onFire: (el) => (el.dataset.laps ? this.openLaps() : this.explain(el)) });
    this.scheduleFiles();
    if (this.isSummary) this.startResumeTimer();
  }

  /** Destroy what one render created (charts, long-press, timers) before the next one. */
  teardownContent() {
    for (const chart of this.charts) {
      try { chart.destroy(); } catch { /* already gone */ }
    }
    this.charts = [];
    this.rideChart = null;
    this.disposeLongPress?.();
    this.disposeLongPress = null;
    clearInterval(this.timer);
    this.timer = 0;
    this.nameEls = [];
  }

  topbar() {
    const { h, icon } = this;
    if (this.isSummary) {
      // 2.0: the title waits for the record (a workout's summary says "Workout saved", views/strength-detail.js)
      return h('header', { class: 'topbar' },
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('common.close'), onClick: () => this.done() },
          icon('close')),
        h('span', { class: 'topbar__title' }, this.ride && icon('check'), this.ride && t('sum.saved')),
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('sum.share'), 'aria-haspopup': 'dialog',
          disabled: !this.ride, onClick: () => this.openShareSheet() }, icon('share')));
    }
    const name = h('span', null, this.ride ? displayName(this.ride) : '');
    if (this.ride) this.nameEls.push(name);
    return h('header', { class: 'topbar' },
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('common.back'), onClick: () => this.back() },
        icon('arrow-left')),
      h('h1', { class: 'topbar__title' }, name),
      barActions(this.ctx, h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('menu.title'), 'aria-haspopup': 'dialog',
        disabled: !this.ride, onClick: () => this.openMenu() }, icon('more'))));
  }

  estTag() {
    return this.h('span', { class: 'tag tag--est' }, t('common.est'));
  }

  /** A card with a `.card__head` title (+ est. tag) and its content. */
  card(title, { est = false, metric = null, cls = null } = {}, ...content) {
    const { h } = this;
    const head = h('h2', { class: 'card__title', dataset: metric ? { metric } : null, tabindex: metric ? '0' : null },
      title, est && this.estTag());
    return h('section', { class: ['card', cls] }, h('header', { class: 'card__head' }, head), ...content);
  }

  /**
   * A long-pressable number (UX §7.8): data-metric, focusable (Enter opens the explanation), group label
   * "Avg power, 171 W, estimated" (UX §12); `info` is kept for the explain sheet.
   */
  metricEl(tag, cls, info, ...children) {
    const label = info.name ?? info.label;
    const aria = info.value
      ? t('sr.tile', { label, value: info.value, unit: info.unit || null, est: info.est ? true : null })
      : label;
    const el = this.h(tag, { class: cls, dataset: { metric: info.metric }, tabindex: '0', role: 'group',
      'aria-label': aria }, ...children);
    this.infos.set(el, info);
    return el;
  }

  statEl(info) {
    const { h } = this;
    return this.metricEl('div', 'stat', info,
      h('div', { class: 'stat__val', 'aria-hidden': 'true' }, info.value,
        info.unit && h('span', { class: 'stat__unit' }, info.unit)),
      h('div', { class: 'stat__label', 'aria-hidden': 'true' }, info.label, info.tag && this.estTag()),
      info.foot && h('div', { class: 'nstat__foot', 'aria-hidden': 'true' }, info.foot));
  }

  dqLine(content) {
    return this.h('p', { class: 'dq' }, this.icon('info'), this.h('span', null, content));
  }

  // ---- summary header ------------------------------------------------------------------------------------------

  celebrate() {
    const { h, icon } = this;
    const m = this.cel;
    const plain = m.level === 'plain';
    return h('header', { class: ['celebrate', plain && 'celebrate--plain'] },
      !plain && h('div', { class: 'confetti', 'aria-hidden': 'true' }),
      !plain && m.icon && h('span', { class: 'celebrate__medal', 'aria-hidden': 'true' }, icon(m.icon)),
      m.over && h('p', { class: 'celebrate__over' }, m.over),
      h('h1', { class: 'celebrate__title' }, h('span', null, m.title), m.est && this.estTag()),
      m.line && h('p', { class: 'u-muted' }, m.line),
      this.nameLine());
  }

  /** Ride name + "Wed 25 Nov, 18:12" + rename button (`.celebrate__sub`). */
  nameLine() {
    const { h, icon } = this;
    const name = h('span', null, displayName(this.ride));
    this.nameEls.push(name);
    // One flex item for name + date, so the space before " · " is not trimmed at a flex-item edge.
    return h('p', { class: 'celebrate__sub' }, h('span', null, name, ` · ${dateTimeLabel(this.ride.startedAt)}`),
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('hist.row.sheet.rename'),
        'aria-haspopup': 'dialog', onClick: () => this.openRename() }, icon('edit')));
  }

  autoFinishedBanner() {
    if (this.ride.autoFinished !== true) return null;
    const slot = this.h('div');
    this.ctx.ui.banner(slot, { kind: 'info', icon: 'info', text: t('autoFinish.banner') });
    return slot;
  }

  detailHead() {
    const { h } = this;
    const badges = rideBadges(this.ride).map((b) => h('span', { class: `badge badge--${b}` }, t(`hist.${b}`)));
    const device = deviceText(this.ride.device);
    return h('div', { class: 'row row--wrap' },
      h('span', { class: 'u-muted u-num' }, timeSpanLabel(this.ride.startedAt, this.ride.endedAt)),
      device && h('span', { class: 'u-muted' }, device), badges);
  }

  big3() {
    const { h } = this;
    const text = elapsedCaption(this.ride.summary);
    let elapsed = null;
    if (text) {   // the caption reads as it is (elapsed and paused); long-press explains the elapsed time
      elapsed = h('span', { dataset: { metric: 'elapsed' }, tabindex: '0' }, text);
      this.infos.set(elapsed, { metric: 'elapsed', label: t('label.elapsed'),
        value: fmtDuration(this.ride.summary?.elapsedSec), unit: '', est: false });
    }
    const k = big3Kcal(this.ride);   // 4.17.0: here when the heart rate has its place above
    const kcal = k && this.metricEl('span', null, k, `${k.value} ${k.unit}`, k.tag && ' ', k.tag && this.estTag());
    const caption = (kcal || elapsed) && h('p', { class: 'big3__caption' }, kcal, kcal && elapsed && ' · ', elapsed);
    return h('div', { class: 'big3' },
      big3Items(this.ride, this.units).map((it) => this.metricEl('div', 'big3__item', it,
        h('div', { class: 'big3__val', 'aria-hidden': 'true' }, it.value),
        h('div', { class: 'big3__label', 'aria-hidden': 'true' }, it.label, it.tag && this.estTag()))),
      caption);
  }

  /** 4.17.0 "Against Tue 8 Dec": +2 min · +0.4 km · −3 bpm; a tap opens that ride. */
  compareCard() {
    const m = compareModel(this.ride, this.rides, { units: this.units });
    if (!m) return null;
    const { h, icon } = this;
    return h('button', { class: 'card cmp', type: 'button', dataset: { fk: 'sum-compare' },
      onClick: () => this.ctx.router.go(`#/ride/${encodeURIComponent(m.id)}`) },
    h('span', { class: 'cmp__title' }, h('span', null, m.title), icon('chevron-right')),
    h('span', { class: 'cmp__cells' }, m.cells.map((c) => h('span', { class: ['cmp__cell', !c.unit && 'cmp__cell--same'] }, c.value,
      c.unit && h('small', null, ` ${c.unit}`)))),
    m.knob && h('span', { class: 'cmp__knob' }, m.knob));
  }

  /** 1.4 race your past self (UX §5.4.2, §7.28): the result when this ride raced an earlier one (long-press explains). */
  raceCard() {
    const card = raceResultCard(this.ride, { rides: this.rides, streams: this.streams, units: this.units });
    if (card) this.infos.set(card.el, card.info);
    return card?.el ?? null;
  }

  /** 2.4.2 (UX §7.47): a session's part — "Next: Core 10 · Start", or "Session done" (one card, kept across renders). */
  comboSlot() {
    if (!this.record?.combo && !this.ride?.combo) return null;
    if (!this.comboCard) {
      this.comboCard = createComboCard(this.ctx, { where: 'summary', record: this.record ?? this.ride });
      this.closers.add(() => this.comboCard?.destroy());
    }
    return this.comboCard.el;
  }

  achStrip() {
    const { h, icon } = this;
    // 1.4: plus the monthly-challenge card, after PR, goal and weekly goal (js/ui/challenge.js), then the badges
    const cards = [...withChallengeCard(achievementCards(this.ride, this.units), this.ride, this.rides),
      ...badgeAchCards(this.badgeWins)];
    if (!cards.length) return null;
    return h('div', { class: 'ach', role: 'list' }, cards.map((c) => h('article',
      { class: 'card ach__card', role: 'listitem' },
      h('span', { class: 'ach__ic', 'aria-hidden': 'true' }, icon(c.icon)),
      h('span', { class: 'ach__k' }, c.k),
      h('span', { class: 'ach__v' }, c.v, c.est && this.estTag()),
      c.d && h('span', { class: 'ach__d' }, c.d))));
  }

  insightCard(hideTitle) {
    const { h, icon } = this;
    const ins = this.insight;
    const title = hideTitle ? '' : ins.title;
    if (!title && !ins.sentenceParts.length && !ins.weekLine) return null;
    return h('section', { class: 'card card--accent insight' },
      h('span', { class: 'insight__ic', 'aria-hidden': 'true' }, icon('sparkle')),
      title && h('h2', { class: 'insight__title' }, title),
      ins.sentenceParts.length > 0 && h('p', { class: 'insight__text' },
        ins.sentenceParts.map((p) => (p.bold ? h('b', null, p.text) : p.text))),
      ins.weekLine && h('p', { class: 'insight__text' }, ins.weekLine));
  }

  // ---- effort rating -------------------------------------------------------------------------------------------

  rpeCard() {
    const { h } = this;
    this.rpeChips = RPE_VALUES.map((v) => h('button', { class: 'chip', type: 'button', dataset: { rpe: v },
      aria: { pressed: String(this.ride.rpe === v) }, onClick: () => this.setRpe(v) }, t(`rpe.${v}`)));
    this.rpeCaption = h('p', { class: 'rpe__caption' }, rpeWord(this.ride.rpe));
    return this.card(t('rpe.title'), { metric: 'rpe' },
      h('div', { class: 'rpe', role: 'group', 'aria-label': t('rpe.title') }, this.rpeChips), this.rpeCaption);
  }

  syncRpe() {
    for (const chip of this.rpeChips ?? []) {
      chip.setAttribute('aria-pressed', String(Number(chip.dataset.rpe) === this.ride.rpe));
    }
    if (this.rpeCaption) this.rpeCaption.textContent = rpeWord(this.ride.rpe);
  }

  setRpe(value) {
    const before = this.ride;
    const patch = rpePatch(before, before.rpe === value ? null : value);
    this.ride = { ...before, ...patch };
    this.syncRpe();
    this.writeRide(patch).catch(() => {
      if (!this.alive) return;
      this.ride = { ...this.ride, rpe: before.rpe, summary: before.summary };
      this.syncRpe();
    });
  }

  // ---- FTP suggestion and the one-time profile nudge (summary only) --------------------------------------------

  ftpCard() {
    const { h } = this;
    const sug = ftpSuggestion(this.ride, this.rides, this.ctx.settings);
    if (!sug) return null;
    const card = h('section', { class: 'card card--accent ftp-suggest' }, sug.lines.map((line) => h('p', null, line)));
    card.append(h('div', { class: 'row' },
      h('button', { class: 'btn btn--sm', type: 'button', onClick: () => this.useFtp(sug, card) }, sug.use),
      h('button', { class: 'btn btn--text', type: 'button', onClick: () => this.dismissFtp(sug, card) },
        t('common.notNow'))));
    return card;
  }

  async useFtp(sug, card) {
    try {
      await this.ctx.saveSettings({ profile: { ftp: sug.watts, ftpSource: 'suggested', ftpSetAt: Date.now() } });
    } catch (err) {
      this.fail(err);
      return;
    }
    card.remove();
    const ctx = this.ctx;
    ctx.ui.toast(t('ftp.applied'), { action: { label: t('ftp.applyEarlier'), onClick: () => recalculateAll(ctx) } });
  }

  async dismissFtp(sug, card) {
    card.remove();
    try {
      await this.ctx.saveSettings({ data: { ftpDismissedW: sug.watts } });
    } catch (err) {
      this.fail(err);
    }
  }

  /**
   * 2.12.1 "Stretch afterwards" for a ride: after 20 minutes or more of riding (and not a session's part, whose own
   * stretches come at its end), Full stretch after a ride, one tap away.
   */
  stretchCard() {
    const moving = this.ride?.summary?.movingSec;
    if (typeof moving !== 'number' || !(moving >= 20 * 60) || this.record?.combo || this.ride?.combo) return null;
    const { h } = this;
    return h('section', { class: 'card stack sum-stretch', dataset: { fk: 'sum-stretch' } },
      h('h2', { class: 'card__title' }, t('after.ride.title')),
      h('p', null, t('after.ride.text', { name: t('sw.st-stretch-ride.name') })),
      h('div', { class: 'row' }, h('button', { class: 'btn btn--sm', type: 'button', dataset: { fk: 'sum-stretch-go' },
        onClick: () => this.ctx.router.go(`#/workout/${encodeURIComponent('st-stretch-ride')}`) },
      this.icon('play', 'ic--fill'), t('after.ride.go'))));
  }

  nudgeCard() {
    if (!this.showNudge) return null;
    const { h } = this;
    const card = h('section', { class: 'card stack' }, h('p', null, t('nudge.profile')));
    card.append(h('div', { class: 'row' },
      h('button', {
        class: 'btn btn--sm', type: 'button', onClick: () => this.ctx.router.go('#/settings?section=profile'),
      }, t('nudge.add')),
      h('button', { class: 'btn btn--text', type: 'button', onClick: () => { this.showNudge = false; card.remove(); } },
        t('common.later'))));
    return card;
  }

  // ---- stat cards ----------------------------------------------------------------------------------------------

  powerCard() {
    const { h } = this;
    const s = this.ride.summary ?? {};
    if (!isNum(s.avgPower)) return this.card(t('sum.card.power'), {}, this.dqLine(t('sum.noPower')));
    const rows = powerStats(s).map((row) => h('div', { class: 'stats4' },
      row.map((info) => this.statEl({ ...info, est: this.est.power, tag: false }))));   // one tag on the title
    const dq = powerSourceLine(this.ride);
    return this.card(t('sum.card.power'), { est: this.est.power }, rows, dq && this.dqLine(dq));
  }

  hrCard() {
    const { h } = this;
    const s = this.ride.summary ?? {};
    if (hrSeconds(s) < HR_CARD_MIN_SEC) return null;
    const dq = hrSourceLine(this.ride.sources?.hr, s.hrCoverage);
    return this.card(t('sum.card.hr'), {},
      h('div', { class: 'stats4' }, hrStats(s, { estimated: this.est.power }).map((info) => this.statEl(info))),
      dq && this.dqLine(dq));
  }

  cadenceCard() {
    const { h } = this;
    const s = this.ride.summary ?? {};
    const rows = cadenceStats(s, { units: this.units, virtual: this.est.speed });
    const levels = levelRows(s.levelSecs, s.movingSec);
    if (!rows.length && !levels.length) return null;
    const bars = levels.length > 0 && this.metricEl('div', 'lvlbars',
      { metric: 'timePerLevel', label: t('label.level'), value: '', unit: '' },
      levels.map((row) => h('div', { class: 'lvlbar', 'aria-label': row.label, role: 'img' },
        h('span', { class: 'lvlbar__name', 'aria-hidden': 'true' }, row.name),
        h('span', { class: 'lvlbar__track', 'aria-hidden': 'true' },
          h('i', { class: 'lvlbar__fill', style: { '--p': row.p.toFixed(4) } })),
        h('span', { class: 'lvlbar__time', 'aria-hidden': 'true' }, row.time))));
    return this.card(t('sum.card.cadence'), {}, h('div', { class: 'stack' },
      rows.length > 0 && h('div', null,
        rows.map((row) => h('div', { class: 'stats4' }, row.map((info) => this.statEl(info))))),
      bars));
  }

  // ---- ride chart ------------------------------------------------------------------------------------------------

  chartCard() {
    const { h } = this;
    const streams = this.streams;
    if (!streams) return null;
    const hasHr = hasData(streams.hr);
    const hasPower = hasData(streams.power);
    const hasCadence = hasData(streams.cadence);
    const hasLevel = hasData(streams.resistance);
    this.show = { hr: hasHr, cadence: hasPower && hasCadence,
      level: hasLevel && this.ride.sources?.level !== 'control' };
    const toggles = [['hr', hasHr], ['cadence', hasPower && hasCadence], ['level', hasLevel]]
      .filter(([, ok]) => ok)
      .map(([key]) => h('button', { class: 'chip', type: 'button', aria: { pressed: String(this.show[key]) },
        onClick: (e) => this.toggleLane(key, e.currentTarget) }, t(`graph.lane.${key}`)));
    this.rideCanvas = h('canvas', { class: 'chart__canvas' });
    const figure = h('figure', { class: 'chart', dataset: { chart: 'ride' } }, this.rideCanvas);
    return this.card(t('sum.card.chart'), {}, h('div', { class: 'stack' },
      toggles.length > 0 && h('div', { class: 'chips', role: 'group', 'aria-label': t('sum.card.chart') }, toggles),
      figure));
  }

  toggleLane(key, chip) {
    this.show = { ...this.show, [key]: !this.show[key] };
    chip.setAttribute('aria-pressed', String(this.show[key]));
    this.rideChart?.update({ show: { [key]: this.show[key] } });
  }

  // ---- zones -----------------------------------------------------------------------------------------------------

  zonesCard() {
    const { h } = this;
    const s = this.ride.summary ?? {};
    const power = zoneRows(s.powerZoneSecs, 'power');
    const hr = zoneRows(s.hrZoneSecs, 'hr');
    const hasPowerZones = power.some((r) => r.sec > 0);
    const hasHrZones = hr.some((r) => r.sec > 0);
    const noFtp = isNum(s.avgPower) && !hasPowerZones && !(isNum(s.ftp) && s.ftp > 0);
    const tabs = [];
    if (hasPowerZones || noFtp) tabs.push('power');
    if (hasHrZones) tabs.push('hr');
    if (!tabs.length) return null;
    this.zones = { power, hr, noFtp, tab: tabs[0] };
    this.zonesBody = h('div');
    this.zonesTitle = h('h2', { class: 'card__title' }, t('sum.card.zones'));
    const seg = tabs.length > 1 && h('div', { class: 'seg', role: 'group', 'aria-label': t('sum.card.zones') },
      tabs.map((tab) => h('button', { class: 'seg__btn', type: 'button', dataset: { tab },
        aria: { pressed: String(tab === this.zones.tab) }, onClick: () => this.showZones(tab) },
      t(tab === 'hr' ? 'graph.zonesHr' : 'graph.zonesPower'))));
    this.zonesSeg = seg || null;
    const card = h('section', { class: 'card' }, h('header', { class: 'card__head' }, this.zonesTitle),
      h('div', { class: 'stack' }, seg, this.zonesBody));
    this.showZones(this.zones.tab);
    return card;
  }

  showZones(tab) {
    const { h } = this;
    const z = this.zones;
    z.tab = tab;
    for (const btn of this.zonesSeg?.children ?? []) btn.setAttribute('aria-pressed', String(btn.dataset.tab === tab));
    const est = tab === 'power' && this.est.power;
    this.zonesTitle.replaceChildren(t('sum.card.zones'), ...(est ? [this.estTag()] : []));
    if (tab === 'power' && z.noFtp && !z.power.some((r) => r.sec > 0)) {
      this.zonesBody.replaceChildren(h('div', { class: 'stack' }, h('p', { class: 'u-muted' }, t('sum.noFtp')),
        h('div', null, h('button', { class: 'btn btn--sm', type: 'button',
          onClick: () => this.ctx.router.go('#/settings?open=ftp') }, t('sum.setFtp')))));
      return;
    }
    const rows = tab === 'hr' ? z.hr : z.power;
    const info = { metric: 'timeInZones', label: t('label.timeInZones'), value: '', unit: '', est };
    this.zonesBody.replaceChildren(this.metricEl('div', 'zone-bars', info, rows.map((r) => h('div', {
      class: ['zone-bar', r.empty && 'is-empty'] },
    h('i', { class: 'zone-bar__sw', dataset: { zone: r.key }, 'aria-hidden': 'true' }),
    h('span', { class: 'zone-bar__name' }, r.name, h('small', null, r.desc)),
    h('span', { class: 'zone-bar__track', 'aria-hidden': 'true' },
      h('i', { class: 'zone-bar__fill', dataset: { zone: r.key }, style: { '--p': r.p.toFixed(4) } })),
    h('span', { class: 'zone-bar__time' }, r.time),
    h('span', { class: 'zone-bar__pct' }, r.pct)))));
  }

  // ---- best efforts, laps, power curve ----------------------------------------------------------------------------

  bestsCard() {
    const { h } = this;
    const rows = bestRows(effortRanks(this.ride, this.rides));
    if (!rows.length) return null;
    const cols = tList('bests.col');
    const canHighlight = hasData(this.streams?.power);
    this.bestRowEls = new Map();
    const body = rows.map((r) => {
      // The whole row takes the tap; the window label is the keyboard / screen-reader button (aria-pressed).
      const label = canHighlight ? h('button', { type: 'button', class: 'u-num', aria: { pressed: 'false' } }, r.window)
        : r.window;
      const tr = h('tr', { dataset: { sec: r.sec }, onClick: canHighlight ? () => this.highlightBest(r.sec) : null },
        h('td', null, label), h('td', null, r.watts), h('td', null, r.wkg),
        h('td', null, r.rankText && h('span', { class: ['badge', r.rank === 1 && 'badge--pr'] }, r.rankText)),
        h('td', null, r.vsBest));
      this.bestRowEls.set(r.sec, tr);
      return tr;
    });
    const table = h('table', { class: 'table table--efforts' },
      h('thead', null, h('tr', null, cols.map((c) => h('th', { scope: 'col' }, c)))), h('tbody', null, body));
    const info = { metric: 'bestEfforts', label: t('bests.title'), value: '', unit: '', est: this.est.power };
    return this.card(t('sum.card.bests'), { est: this.est.power },
      this.metricEl('div', 'table-wrap', info, table));
  }

  /** Tap a best-effort row: highlight that window across the ride chart's lanes (tap again to clear). */
  highlightBest(sec) {
    const next = this.highlightSec === sec ? null : sec;
    const win = next === null ? null : bestWindow(this.streams?.power, sec);
    this.highlightSec = win ? next : null;
    for (const [s, tr] of this.bestRowEls ?? []) {
      const on = s === this.highlightSec;
      tr.classList.toggle('is-current', on);
      tr.querySelector('button')?.setAttribute('aria-pressed', String(on));
    }
    this.rideChart?.update({ highlight: win ? { start: win.start, end: win.end } : null });
  }

  lapsCard() {
    const { h, icon } = this;
    const rows = lapRows(this.ride.laps, this.units);
    if (!rows.length) return null;
    const cols = tList('sum.laps.col', { units: this.units });
    const has = (key) => rows.some((r) => r[key] !== DASH);
    const keys = ['index', 'time', 'distance', 'avgW', 'np', 'rpm', 'bpm', 'delta'];
    const shown = keys.map((key, i) => ({ key, title: cols[i] ?? '' })).filter(({ key }) => {
      if (key === 'distance') return has('distance');
      if (key === 'avgW' || key === 'delta') return has('avgW');
      if (key === 'np') return has('np');
      if (key === 'rpm') return has('rpm');
      if (key === 'bpm') return has('bpm');
      return true;
    });
    const cell = (row, key) => {
      if (key !== 'delta') return row[key];
      if (!row.delta) return DASH;
      return h('span', { class: ['delta', row.delta.dir && `delta--${row.delta.dir}`] },
        row.delta.dir && icon(row.delta.dir === 'up' ? 'arrow-up' : 'arrow-down'), row.delta.text);
    };
    const table = h('table', { class: 'table' },   // not --laps: its sticky page-coloured header is for the live page
      h('thead', null, h('tr', null, shown.map((c) => h('th', { scope: 'col' }, c.title)))),
      h('tbody', null, rows.map((row) => h('tr', null, shown.map((c) => h('td', null, cell(row, c.key)))))));
    // 2.14.0 the lap page: "All laps" (or a long press on the table) — what started each lap, delete, change it
    const all = h('button', { class: 'btn btn--ghost btn--sm card__more', type: 'button', onClick: () => this.openLaps() },
      t('lapPage.all'), icon('chevron-right'));
    return this.card(t('sum.card.laps'), {}, h('div', { class: 'table-wrap', dataset: { laps: '1' } }, table), all);
  }

  /** 2.14.0 the lap page after the ride: the saved laps; deleting one joins it to the one before (needs the streams). */
  openLaps() {
    openLapPage(this.ctx, {
      units: () => this.units,
      getLaps: () => this.ride?.laps ?? [],
      canDelete: !!this.streams,
      onDelete: (i) => this.saveLaps(mergeSavedLap(this.ride, this.streams, i)),
      onTrigger: (i, v) => this.saveLaps(setSavedLapTrigger(this.ride, i, v)),
      // 2.15.0: split the ride's laps again by a value picked in the laps sheet (asked first)
      resplit: { label: () => (this.streams ? t('lapPage.resplitSaved') : null), run: () => this.resplitLaps() },
    });
  }

  /** 2.15.0: pick a value, then split the saved ride's laps by it (after a question); resolves when done or dropped. */
  resplitLaps() {
    const setting = settingLapRule(this.ctx.settings);
    return new Promise((resolve) => {
      openLapRuleSheet(this.ctx, { rule: setting, setting, units: this.units, resplit: true, onPick: async (r) => {
        const laps = resplitSavedLaps(this.ride, this.streams, r);
        if (!laps) { resolve(false); return; }
        const ok = await this.confirm({ title: t('lapPage.resplitTitle'), okText: t('lapPage.resplitOk'),
          body: t('lapPage.resplitSavedBody', { n: laps.length, what: lapRuleText(r, this.units) }) });
        resolve(ok ? await this.saveLaps(laps) : false);
      } });
    });
  }

  /** Save edited laps on the ride and show them; false when nothing changed or the write failed (it says so). */
  async saveLaps(laps) {
    if (!laps || !this.alive) return false;
    try {
      const saved = await this.writeRide({ laps });
      if (!this.alive) return false;
      this.ride = saved ?? { ...this.ride, laps };
      this.rides = this.rides.map((r) => (r.id === this.ride.id ? this.ride : r));
      this.files = null;
      this.render();
      return true;
    } catch {
      return false;
    }
  }

  curveCard() {
    const { h } = this;
    const curve = this.ride.summary?.curve;
    if (!Array.isArray(curve) || !curve.some((p) => isNum(p?.watts) && p.watts > 0)) return null;
    this.curveCanvas = h('canvas', { class: 'chart__canvas' });
    return this.card(t('sum.card.curve'), { est: this.est.power, metric: 'powerCurve' },
      h('figure', { class: 'chart', dataset: { chart: 'curve' } }, this.curveCanvas));
  }

  mountCharts() {
    const { charts } = this.ctx;
    const s = this.ride.summary ?? {};
    const ftp = isNum(s.ftp) && s.ftp > 0 ? s.ftp : null;
    if (this.rideCanvas?.isConnected && this.streams) {
      this.rideChart = charts.rideChart(this.rideCanvas,
        { streams: this.streams, laps: this.ride.laps ?? [], show: { ...this.show } },
        { zones: powerZones(ftp), ftp, levels: isNum(this.ride.levels) ? this.ride.levels : 16 });
      this.charts.push(this.rideChart);
    }
    if (this.curveCanvas?.isConnected) {
      this.charts.push(charts.powerCurve(this.curveCanvas,
        { main: s.curve, ref: bestCurve(this.rides, { excludeId: this.ride.id }) },
        { mode: 'ride', maxSec: isNum(s.movingSec) ? s.movingSec : undefined }));
    }
    this.rideCanvas = null;
    this.curveCanvas = null;
  }

  // ---- notes, sources, footer --------------------------------------------------------------------------------------

  notesCard() {
    const { h } = this;
    const title = h('h2', { class: 'card__title', id: 'detail-notes-title' }, t('sum.card.notes'));
    this.notesEl = h('textarea', { class: 'input notes', placeholder: t('notes.placeholder'),
      maxlength: String(NOTES_MAX), rows: '3', 'aria-labelledby': 'detail-notes-title', value: this.ride.notes ?? '',
      onInput: () => { this.notesDirty = true; }, onBlur: () => this.saveNotes() });
    return h('section', { class: 'card' }, h('header', { class: 'card__head' }, title), this.notesEl);
  }

  saveNotes() {
    if (!this.notesDirty || !this.notesEl || !this.ride) return;
    this.notesDirty = false;
    const notes = this.notesEl.value.slice(0, NOTES_MAX);
    if (notes === (this.ride.notes ?? '')) return;
    this.ride = { ...this.ride, notes };
    this.files = null;                                       // the TCX carries the notes
    if (this.alive) this.scheduleFiles();
    this.writeRide({ notes }).catch(() => { this.notesDirty = true; });
  }

  aboutCard() {
    const { h } = this;
    const lines = aboutLines(this.ride).map((line) => this.dqLine(line));
    const profile = profileParts(this.ride.summary, this.units);
    if (profile.length) {
      lines.push(this.dqLine(profile.map((p) => (p.tag ? h('span', { class: 'tag' }, p.tag) : p.text))));
    }
    const device = deviceText(this.ride.device);
    if (device) lines.push(this.dqLine(device));
    if (!lines.length) return null;
    return this.card(t('sum.card.about'), {}, lines);
  }

  footer() {
    const { h, icon } = this;
    return h('div', { class: 'stack' },
      h('div', { class: 'grid' },
        h('button', { class: 'btn btn--ghost', type: 'button', onClick: () => this.exportTcx() }, icon('download'),
          t('hist.row.sheet.tcx')),
        this.streams && h('button', { class: 'btn btn--ghost', type: 'button', onClick: () => this.exportCsv() },
          icon('share'), t('hist.row.sheet.csv'))),
      h('button', { class: 'btn btn--danger btn--block', type: 'button', onClick: () => this.deleteRide() },
        icon('trash'), t('sum.delete')));
  }

  // ---- sticky Done bar and the resume window (summary) ------------------------------------------------------------

  stickyCta() {
    const { h } = this;
    this.resumeEl = h('button', { class: 'resume-link', type: 'button', hidden: true, onClick: () => this.resume() });
    if (!this.doneBtn) {   // 4.16.1: "Next: Core 10" between two parts of a session; one button, kept across renders
      this.doneBtn = createDoneButton(this.ctx, { record: this.record ?? this.ride, onDone: () => this.done() });
      this.closers.add(() => this.doneBtn?.destroy());
    }
    return h('div', { class: 'sticky-cta' }, this.resumeEl, this.doneBtn.el);
  }

  startResumeTimer() {
    clearInterval(this.timer);
    this.resumeText = null;
    if (this.tickResume()) this.timer = setInterval(() => this.tickResume(), 500);
  }

  /** Update the "Resume ride · 4:51" countdown; false once the window has closed. */
  tickResume() {
    const el = this.resumeEl;
    if (!el || !this.alive) return false;
    const left = resumeRemainingSec(this.ctx.lastFinished, this.ride.id, Date.now());
    if (left <= 0) {
      el.hidden = true;
      clearInterval(this.timer);
      this.timer = 0;
      return false;
    }
    const countdown = fmtCountdown(left);
    if (countdown !== this.resumeText) {
      this.resumeText = countdown;
      const { h } = this;
      el.replaceChildren(this.icon('refresh'),
        ...tParts('resume.link', { countdown }).map((p) => (p.bold ? h('b', null, p.text) : p.text)));
    }
    el.hidden = false;
    return true;
  }

  async resume() {
    if (this.resuming) return;
    this.resuming = true;
    this.resumeEl?.classList.add('is-busy');
    let ok = false;
    try {
      ok = await this.ctx.resumeLastRide();
    } catch {
      ok = false;
    }
    if (!this.alive) return;
    this.resuming = false;
    this.resumeEl?.classList.remove('is-busy');
    if (!ok && this.resumeEl) this.resumeEl.hidden = true;   // window gone (the app toasts real failures)
  }

  // ---- navigation ---------------------------------------------------------------------------------------------------

  done() {
    if (this.isSummary && leaveSession(this.ctx, this.record ?? this.ride)) return;   // 4.16.1
    // The summary took the live ride's Back-guard entry (app.js marks it overRide): the entry right below is the ride
    // home the ride started from, so step back to it. Replacing would leave two #/ride entries (a dead Back).
    const hist = globalThis.history;
    if (hist?.state?.overRide === true && this.isSummary) {
      hist.back();
      return;
    }
    this.ctx.router.go('#/ride', { replace: true });
  }

  back() {
    this.ctx.router.back();
  }

  // ---- sheets: share (summary), ⋯ menu (detail), rename ---------------------------------------------------------

  menuRow(iconName, label, onClick, { danger = false } = {}) {
    const { h, icon } = this;
    return h('button', { class: ['list-row', danger && 'list-row--danger'], type: 'button', onClick },
      icon(iconName, 'list-row__ic'),
      h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, label)));
  }

  openSheet(content, opts) {
    let close = null;
    const onClose = () => this.closers.delete(close);
    close = this.ctx.ui.sheet(content, { ...opts, onClose });
    this.closers.add(close);
    return close;
  }

  /** A menu sheet whose rows close it, then run their action (inside the same tap, so Web Share still works). */
  openMenuSheet(title, rows) {
    let close = () => {};
    const list = this.h('div', { class: 'list' }, rows.filter(Boolean).map(([iconName, label, fn, opts]) =>
      this.menuRow(iconName, label, () => { close(); fn(); }, opts)));
    close = this.openSheet(list, { title, cls: 'sheet--menu' });
  }

  openShareSheet() {
    if (!this.ride) return;
    this.openMenuSheet(t('sum.share'), [
      this.canShareDone() && ['share', t('done.action'), () => this.shareDone()],   // 2.10.3
      ['image', t('picture.share'), () => this.sharePicture()],   // 1.4 ride picture (UX §7.32)
      ['download', t('sum.export.tcx'), () => this.exportTcx()],
      this.streams && ['share', t('sum.export.csv'), () => this.exportCsv()],
      ['copy', t('sum.export.copy'), () => this.copySummary()],
    ]);
  }

  openMenu() {
    if (!this.ride) return;
    const session = sessionMenuItem(this.ctx, this.ride);   // 3.14 (D57): its page reloads on the 'ride-updated'
    this.openMenuSheet(displayName(this.ride), [
      ['edit', t('hist.row.sheet.rename'), () => this.openRename()],
      session && [session.icon, session.label, session.run],
      this.canShareDone() && ['share', t('done.action'), () => this.shareDone()],   // 2.10.3
      ['image', t('picture.share'), () => this.sharePicture()],   // 1.4 ride picture (UX §7.32)
      ['download', t('hist.row.sheet.tcx'), () => this.exportTcx()],
      this.streams && ['share', t('hist.row.sheet.csv'), () => this.exportCsv()],
      this.streams && ['refresh', t('detail.recalc'), () => this.recalculate()],
      canRaceRide(this.ride) && ['flag', t('race.this'), () => raceThisRide(this.ctx, this.ride)],   // 1.4
      ['trash', t('sum.delete'), () => this.deleteRide(), { danger: true }],
    ]);
  }

  openRename() {
    const { h } = this;
    const auto = rideName(this.ride.startedAt, this.ride.goal);
    const input = h('input', { class: 'input', type: 'text', maxlength: String(NAME_MAX), value: displayName(this.ride),
      placeholder: auto || t('rename.placeholder'), 'aria-label': t('rename.title'), autocomplete: 'off',
      enterkeyhint: 'done', spellcheck: 'false' });
    let close = () => {};
    const commit = () => {
      close();
      this.rename(cleanRideName(input.value, auto));
    };
    const form = h('form', { onSubmit: (e) => { e.preventDefault(); commit(); } }, input);
    const save = h('button', { class: 'btn btn--primary btn--xl', type: 'button', onClick: commit }, t('common.save'));
    close = this.openSheet(form, { title: t('rename.title'), actions: save, initialFocus: input });
    input.select?.();
  }

  rename(name) {
    if (!this.ride || name === this.ride.name) return;
    const before = this.ride.name;
    this.ride = { ...this.ride, name };
    this.files = null;                                       // file names carry the ride name
    this.scheduleFiles();
    for (const el of this.nameEls) el.textContent = name;
    this.writeRide({ name }).catch(() => {
      if (!this.alive) return;
      this.ride = { ...this.ride, name: before };
      for (const el of this.nameEls) el.textContent = displayName(this.ride);
    });
  }

  // ---- export -------------------------------------------------------------------------------------------------------

  /** Build the TCX / CSV text in idle time after the first paint, so a tap can hand files over at once. */
  scheduleFiles() {
    this.cancelIdle();
    const run = () => {
      this.idle = null;
      if (!this.alive) return;
      try { this.ensureFiles(); } catch { /* built again on tap */ }
    };
    if (typeof requestIdleCallback === 'function') {
      this.idle = { id: requestIdleCallback(run, { timeout: 2000 }), idle: true };
    } else {
      this.idle = { id: setTimeout(run, 400), idle: false };
    }
  }

  cancelIdle() {
    if (!this.idle) return;
    if (this.idle.idle) cancelIdleCallback(this.idle.id);
    else clearTimeout(this.idle.id);
    this.idle = null;
  }

  ensureFiles() {
    if (this.files) return this.files;
    const ex = this.ctx.exporter;
    const ride = this.ride;
    this.files = {
      tcx: { name: ex.rideFileName(ride, 'tcx'), type: ex.EXPORT_MIME.tcx, text: ex.toTCX(ride, this.streams) },
      csv: this.streams
        ? { name: ex.rideFileName(ride, 'csv'), type: ex.EXPORT_MIME.csv, text: ex.toCSV(ride, this.streams) }
        : null,
    };
    return this.files;
  }

  download(file) {
    const url = URL.createObjectURL(new Blob([file.text], { type: file.type }));
    const a = this.h('a', { href: url, download: file.name, hidden: true });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    this.ctx.ui.toast(t('export.saved'));
  }

  exportTcx() {
    try {
      this.download(this.ensureFiles().tcx);   // Web Share refuses .tcx: always a download
    } catch (err) {
      this.fail(err);
    }
  }

  exportCsv() {
    let f;
    try {
      f = this.ensureFiles().csv;
    } catch (err) {
      this.fail(err);
      return;
    }
    if (!f) return;
    const file = typeof File === 'function' ? new File([f.text], f.name, { type: f.type }) : null;
    const nav = globalThis.navigator;
    if (file && typeof nav?.share === 'function' && nav.canShare?.({ files: [file] })) {
      nav.share({ files: [file], title: displayName(this.ride) }).catch((err) => {
        if (err?.name !== 'AbortError') this.download(f);
      });
      return;
    }
    this.download(f);
  }

  /**
   * 1.4 "Share picture" (UX §7.32, ARCHITECTURE §10 D28): js/ui/ride-picture.js draws the ride's picture and shares
   * or downloads it. Loaded on the tap; the share call follows well within the tap's user activation, which Web
   * Share needs.
   */
  /** 2.10.3: a ride that followed a workout (kept on its goal), or a part of a session still in your sessions. */
  canShareDone() {
    return canShareRideResult(this.ride, this.ctx?.library?.get?.() ?? null);
  }

  /** Whether the ride has an average heart rate to show. */
  hasHr() {
    const s = this.ride?.summary ?? {};
    return isNum(s.avgHr) && s.avgHr > 0 && hrSeconds(s) >= HR_CARD_MIN_SEC;
  }

  /**
   * 2.10.3 Share what you did: the ride's picture and a link to add the workout it followed (or its session). The
   * average heart rate goes out only when ticked (the switch shows when the ride has one).
   */
  shareDone() {
    const { ctx, ride } = this;
    if (!ride) return;
    this.openHrSheet(t('done.action'), t('done.lead'), (hr) => import('../share.js').then((m) => m.shareDoneRide(ctx, ride, this.streams, { hr })));
  }

  /** The sheet before a share: its heart-rate switch, off, when the ride has one. share(hr) runs inside the tap on Share. */
  openHrSheet(title, lead, share) {
    const { h } = this;
    const hasHr = this.hasHr();
    const state = { hr: false };
    const sw = hasHr ? h('button', { class: 'switch', type: 'button', role: 'switch', 'aria-checked': 'false',
      'aria-label': t('done.hr'), dataset: { fk: 'done-hr' }, onClick: () => {
        state.hr = !state.hr;
        sw.setAttribute('aria-checked', String(state.hr));
      } }, h('span', { class: 'switch__thumb' })) : null;
    let close = () => {};
    const go = h('button', { class: 'btn btn--primary btn--xl', type: 'button', dataset: { fk: 'done-share' },
      onClick: () => {
        close('done');
        share(state.hr).catch((err) => this.fail(err));
      } }, t('share.action'));
    close = this.openSheet([
      lead && h('p', { class: 'sheet__lead' }, lead),
      sw && h('div', { class: 'list' }, h('div', { class: 'list-row list-row--static' },
        h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, t('done.hr'))), sw)),
    ].filter(Boolean), { title, cls: 'sheet--done', actions: go });
  }

  /** 1.4; 4.17.1: a ride with a heart rate asks first whether it goes along (off), any other is shared at once. */
  sharePicture() {
    const { ctx, ride, streams } = this;
    if (!ride) return;
    const share = (hr) => import('../ride-picture.js').then((m) => m.shareRidePicture(ctx, ride, streams, { hr }));
    if (this.hasHr()) this.openHrSheet(t('picture.share'), null, share);
    else share(false).catch((err) => this.fail(err));
  }

  copySummary() {
    const text = summaryText(this.ride, this.units);
    const clip = globalThis.navigator?.clipboard;
    if (typeof clip?.writeText !== 'function') {
      this.fail();
      return;
    }
    clip.writeText(text).then(() => this.ctx.ui.toast(t('sum.export.copied')), (err) => this.fail(err));
  }

  // ---- recalculate, delete ------------------------------------------------------------------------------------------

  async recalculate() {
    if (!this.streams) return;
    const ok = await this.confirm({ title: t('detail.recalc'), body: t('detail.recalcConfirm'),
      okText: t('detail.recalcOk') });
    if (!ok || !this.alive) return;
    let next;
    try {
      next = recomputeRide(this.ride, this.streams, this.ctx.settings);
      await this.ctx.db.rides.put(next.ride, next.streams);
    } catch (err) {
      this.fail(err);
      return;
    }
    this.ctx.events?.emit('ride-updated', { id: next.ride.id, ride: next.ride });
    if (!this.alive) return;
    this.ride = next.ride;
    this.streams = next.streams;
    this.files = null;
    this.rides = this.rides.map((r) => (r.id === next.ride.id ? next.ride : r));
    this.highlightSec = null;
    this.render();
    this.ctx.ui.toast(t('set.recalcDone', { n: 1 }));
  }

  async deleteRide() {
    const ok = await this.confirm({ title: t('sum.deleteConfirm'), okText: t('sum.delete'), danger: true });
    if (!ok || !this.alive) return;
    const ctx = this.ctx;
    const id = this.ride.id;
    let removed;
    try {
      removed = await ctx.db.rides.delete(id);
    } catch (err) {
      this.fail(err);
      return;
    }
    if (!removed?.ride) removed = { ride: this.ride, streams: this.streams };
    this.notesDirty = false;
    ctx.events?.emit('ride-deleted', { id, ride: removed.ride });
    const here = this.isSummary ? `#/ride/${id}?new=1` : `#/ride/${id}`;
    const to = this.isSummary ? '#/ride' : '#/history';
    await overlaysSettled();
    ctx.router.go(to, { replace: true });
    ctx.ui.toast(t('sum.deleted'),
      { action: { label: t('common.undo'), onClick: () => undoDelete(ctx, removed, to, here) } });
  }

  // ---- shared plumbing ----------------------------------------------------------------------------------------------

  /** ctx.ui.confirm; an answer that arrives after the view is gone is ignored by the callers (`alive`). */
  confirm(opts) {
    return this.ctx.ui.confirm(opts);
  }

  /** Queue a rides.update() (one write at a time) and announce it; rejects (after a toast) when it fails. */
  writeRide(patch) {
    const ctx = this.ctx;
    const id = this.id;
    const run = this.writes.then(() => ctx.db.rides.update(id, patch));
    this.writes = run.catch(() => {});
    return run.then((saved) => {
      if (saved) ctx.events?.emit('ride-updated', { id, ride: saved });
      return saved;
    }, (err) => {
      this.fail(err);
      throw err;
    });
  }

  /**
   * Long-press / Enter on a number → ctx.ui.explain (live-sheets.openExplain): the shown value, its est. flag, and
   * the ride as context, so {ftp}, {cal}, {weight}, {maxHr} and {n} are the ride's frozen values, not today's settings.
   */
  explain(el) {
    if (!this.ride) return;
    const info = this.infos.get(el) ?? { metric: el.dataset.metric, value: '', unit: '', est: false };
    const value = info.value && info.value !== DASH ? { value: info.value, unit: info.unit ?? '' } : null;
    const close = this.ctx.ui.explain?.(info.metric, { getValue: () => value, estimated: info.est === true,
      context: { ride: this.ride, summary: this.ride.summary ?? null } });
    if (typeof close === 'function') this.closers.add(close);
  }

  fail(err) {
    if (err) console.warn('[detail]', err);
    this.ctx.ui.toast(t('err.generic'), { kind: 'error' });
    this.ctx.feedback?.play?.('error');
  }

  destroy() {
    if (!this.alive) return;
    this.saveNotes();
    this.alive = false;
    document.removeEventListener('visibilitychange', this.onHidden);
    if (typeof this.offUpdated === 'function') this.offUpdated();
    if (typeof this.offKind === 'function') this.offKind();   // 2.0: a workout's page (views/strength-detail.js)
    this.cancelIdle();
    this.teardownContent();
    for (const close of [...this.closers]) {
      try { close('close'); } catch { /* already closed */ }
    }
    this.closers.clear();
    this.notesEl = null;
  }
}

// ---- actions that outlive the view (Undo toast, "Apply to earlier rides") ------------------------------------------

/** Resolve once no overlay history entry is on top (a closing dialog's history.back() has landed), max 1 s. */
function overlaysSettled() {
  const busy = () => Boolean(globalThis.history?.state?.overlay);
  if (!busy()) return Promise.resolve();
  return new Promise((resolve) => {
    const started = Date.now();
    const poll = () => (!busy() || Date.now() - started > 1000 ? resolve() : setTimeout(poll, 25));
    setTimeout(poll, 25);
  });
}

/**
 * Undo of "Delete ride": put the ride and its streams back (they came from rides.delete) and return to it when the
 * user is still on the page the delete sent them to.
 */
async function undoDelete(ctx, removed, from, back) {
  try {
    await ctx.db.rides.put(removed.ride, removed.streams ?? null);
  } catch {
    ctx.ui.toast(t('err.generic'), { kind: 'error' });
    return;
  }
  ctx.events?.emit('ride-saved', { id: removed.ride.id, ride: removed.ride, restored: true });
  if ((globalThis.location?.hash || '#/ride') === from) ctx.router.go(back);
}

/**
 * "Apply to earlier rides" after taking the FTP suggestion: metrics.recomputeRide() on every saved ride with the
 * current settings, each re-read and written in its own transaction (rides.rewrite: a change landing meanwhile is
 * kept, and the change syncs as derived, §12.3); streams are written back only when power was re-estimated. 2.0
 * (PLAN §3.10): rides only — a workout or any other kind of record is never rewritten.
 * @param {object} ctx app context
 * @returns {Promise<number>} rides updated
 */
export async function recalculateAll(ctx) {
  let done = 0;
  try {
    const list = (await ctx.db.rides.list()).filter(isRide);
    for (const ride of list) {
      const out = await ctx.db.rides.rewrite(ride.id, (fresh, streams) => {
        if (!isRide(fresh) || !sampleCount(streams)) return null;
        const next = recomputeRide(fresh, streams, ctx.settings);
        return fresh.sources?.power === 'estimate' ? { ride: next.ride, streams: next.streams } : { ride: next.ride };
      });
      if (out) done += 1;
    }
  } catch {
    ctx.ui.toast(t('err.generic'), { kind: 'error' });
    return done;
  }
  ctx.events?.emit('ride-updated', { all: true, count: done });
  ctx.ui.toast(t('set.recalcDone', { n: done }));
  return done;
}

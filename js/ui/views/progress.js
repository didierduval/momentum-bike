// Progress view (#/progress, UX_SPEC §5.6): FTP suggestion (never applied on its own), weekly goal in one line, ride
// and goal streaks, fitness & form (90-day chart, plain-language form word and advice), minutes per week
// (12 weeks | 1 year, stacked by power zone), power curve (all time vs last 90 days), records (all time | this year |
// 90 days), totals (month · year · all time) and the FTP card with its sheet. Demo rides never count. Pure
// helpers are exported for tests/history-logic.test.mjs; the view reaches the app only through `ctx`.
// 2.0 (PLAN §4.8, UX §5.6): workouts count as PLAN §3.10 says — the ring, the streaks' "Ride or work out" line, Minutes per week with its hatched Strength segment (the weekly-minutes rule, so a
// week's bar is the ring's minutes), Workouts and Reps in Totals, the strength card after it; the "Ride 3 times" gate
// of the bike cards counts rides only.
// 2.1 (H7, D38; UX §9.25.1): the goal card's strength days once a strength workout exists (strengthGoalLine,
// js/train/strength-week.js); its long-press explains how workouts count.
// 3.0 (ARCHITECTURE §10 D46, UX §7.59): History and Progress are one page, the Progress tab (views/history.js). This
// module draws its cards in two places: the top of that page (SUMMARY_CARDS — 4.17.0: the weekly goal in one line,
// the heart-rate trend in a sentence — through mountProgressCards()) and the stats pages, #/stats?only=<section>
// (STAT_SECTIONS: records, fitness, heart, strength, challenges; no `only`: every card, as the 2.x page).

import { DASH, distance, fmtDuration, fmtInt, fmtSigned, fmtWkg, isNum, speed } from '../../core/format.js';
import { countsIn, isRide, isStrength } from '../../core/activity.js';
import { LIMITS, effectiveFtp } from '../../core/settings.js';
import {
  BEST_WINDOWS, dailyLoad, eftp, formLabel, isDemoRide, periodTotals, records, rideTotals, streak,
  suggestFtp, trainingLoad, weekProgress,
} from '../../ride/metrics.js';
import { t } from '../strings.js';
import { challengeCard, workoutChallengeCard } from '../challenge.js';   // 1.4 monthly challenge (UX §7.29); 2.7.0 §7.50
import { badgesCard } from '../badges.js';   // 1.4 badges (UX §7.30): the card lives in its own module
import { clampStep, pressRepeat } from '../sheets.js';
import { bestCurve, dayLabel, recalculateAll, rideEstimates } from './detail.js';
import { addDays, monthStart, shortDistance } from './history.js';
import { yearCard } from './year.js';   // 1.4 year in review (UX §7.31)
import { mountStrengthCards } from '../strength-cards.js';   // 2.0 strength after Totals (UX §5.17, PLAN §4.8)
import { strengthDaysThisWeek, strengthGoalShown } from '../../train/strength-week.js';   // 2.1 strength days (D38)
import { HR_TREND_RULES, hrTrendModel, rideHrPoint } from '../../ride/hr-trend.js';   // 2.11.0 heart-rate trend
import { outdoorRecords } from '../../outdoor/outdoor-records.js';   // 3.1 Outside records (D47)
import { paceText, paceUnit } from '../outdoor-format.js';
import { barActions } from '../page-head.js';   // 4.6 (D69): the magnifier

/** 3.0 (D46): the cards at the top of the Progress tab. 4.17.0: the week in one line, and whether you get fitter. */
export const SUMMARY_CARDS = Object.freeze(['goal', 'hrLine']);

/** 3.0 (D46): the stats pages (#/stats?only=<section>) and their cards, in the 2.x page's order. */
export const STAT_SECTIONS = Object.freeze({
  records: Object.freeze(['records', 'streaks', 'totals']),   // 3.5.1 (G1): the streak cards, with your bests
  fitness: Object.freeze(['ftpSuggest', 'load', 'minutes', 'curve', 'ftp']),
  heart: Object.freeze(['hrTrend']),
  strength: Object.freeze(['strength']),
  challenges: Object.freeze(['challenge', 'workoutChallenge']),
  outdoor: Object.freeze(['outdoor']),   // 3.1 Outside records
});

/** Every card of the 2.x Progress page, in its order (#/stats with no section); `hrLine` is hrTrend in one line. */
export const ALL_CARDS = Object.freeze(['ftpSuggest', 'goal', 'challenge', 'workoutChallenge', 'streaks', 'badges', 'year',
  'load', 'minutes', 'hrTrend', 'curve', 'records', 'totals', 'strength', 'outdoor', 'ftp']);

/**
 * The section a #/stats address asks for: one of STAT_SECTIONS, else null (every card).
 * @param {Record<string, string>|null|undefined} query
 * @returns {string|null}
 */
export function statSection(query) {
  const only = query && typeof query === 'object' ? query.only : null;
  return typeof only === 'string' && Object.hasOwn(STAT_SECTIONS, only) ? only : null;
}

/** Minutes per week, power curve and records need this many non-demo rides (UX §5.6). */
export const MIN_RIDES = 3;
/** Fitness & form shows its chart once the first ride is this many days old (UX §5.6 item 4). */
export const BASELINE_DAYS = 28;
/** Records scope chips → metrics.records() scope. */
export const RECORD_SCOPES = Object.freeze({ all: 'all', year: 'year', 90: '90d' });
const DAY_MS = 86_400_000;
const NEW_MS = 7 * DAY_MS;          // .badge--new on records set in the last 7 days

// ---- pure helpers -----------------------------------------------------------------------------------------

/** Whole calendar days from the day of `a` to the day of `b` (DST-safe). */
function calendarDays(a, b) {
  const x = new Date(a);
  const y = new Date(b);
  return Math.round((Date.UTC(y.getFullYear(), y.getMonth(), y.getDate())
    - Date.UTC(x.getFullYear(), x.getMonth(), x.getDate())) / DAY_MS);
}

/**
 * Days until the fitness chart has its 28-day baseline: 28 − days since the first non-demo ride (no rides → 28);
 * 0 once there is enough history.
 * @param {object[]} rides
 * @param {number} [now]
 * @returns {number}
 */
export function baselineDaysLeft(rides, now = Date.now()) {
  const starts = (Array.isArray(rides) ? rides : [])
    .filter((r) => r && !isDemoRide(r) && isNum(r.startedAt) && r.startedAt <= now).map((r) => r.startedAt);
  if (!starts.length) return BASELINE_DAYS;
  return Math.max(0, BASELINE_DAYS - calendarDays(Math.min(...starts), now));
}

/**
 * The FTP suggestion card (UX §7.13, D1), or null: an eFTP from the last 90 days that metrics.suggestFtp() offers
 * (FTP unset or provisional, or ≥ 3 % away; not the dismissed value). lines = the card's sentences.
 * @param {object[]} rides
 * @param {object} settings
 * @param {number} [now]
 * @returns {{ watts: number, best20: number, rideId: string, date: number, current: number|null,
 *   provisional: boolean, lines: string[] } | null}
 */
export function ftpSuggestionModel(rides, settings, now = Date.now()) {
  const est = eftp(rides, { now });
  if (!est) return null;
  const eff = effectiveFtp(settings?.profile);
  const provisional = eff?.provisional === true;
  const watts = suggestFtp(est, { ftp: eff?.watts ?? null, provisional, dismissedW: settings?.data?.ftpDismissedW ?? null });
  if (watts === null) return null;
  const lines = [];
  if (!eff) {
    lines.push(t('ftp.suggest.none', { ftp: watts }));
  } else {
    if (provisional) lines.push(t('ftp.suggest.provisional'));
    lines.push(t('ftp.suggest.progress', { best: Math.round(est.best20), date: dayLabel(est.date, now), ftp: watts,
      current: eff.watts }));
  }
  return { watts, best20: est.best20, rideId: est.rideId, date: est.date, current: eff?.watts ?? null, provisional, lines };
}

/**
 * Weeks for the minutes-per-week chart (UX §10.8): `count` ISO weeks ending with this one (metrics.periodTotals,
 * non-demo); the last week is the current one. 2.0 (PLAN §3.10): a bar is the weekly-goal minutes — rides' moving
 * time and workouts' work time, what the ring counts (`goalSec`) — stacked as rides' minutes per power zone
 * (`zoneMinutes`), rides' minutes without zone data (`noZoneMinutes`) and the workouts' (`strengthMinutes`, the
 * hatched segment); `activities` counts every record (a session once) for the readout.
 * @param {object[]} rides every saved record, any kind
 * @param {number} now
 * @param {number} count 12 or 52
 */
export function volumeWeeks(rides, now, count) {
  const list = periodTotals(rides, 'week', { now, count });
  return list.map((w, i) => ({ start: w.start, minutes: w.goalSec / 60, zoneMinutes: w.zoneSecs.map((s) => s / 60),
    noZoneMinutes: w.noZoneSecs / 60, strengthMinutes: w.strengthGoalSec / 60, rides: w.rides,
    workouts: w.workouts, activities: w.activities, current: i === list.length - 1 }));
}

/**
 * How many records open the trend cards (2.0): non-demo rides for the bike cards (power curve, Records: "Ride 3
 * times"), records that count toward the weekly minutes for Minutes per week; `withWorkouts` — the history holds a
 * non-demo workout (the Totals rows, the strength card, "Ride or work out" in the gate line).
 * @param {object[]} records
 * @returns {{ rides: number, weekly: number, withWorkouts: boolean }}
 */
export function trendCounts(records) {
  const list = Array.isArray(records) ? records : [];
  return {
    rides: list.filter((r) => isRide(r) && !isDemoRide(r)).length,
    weekly: list.filter((r) => countsIn(r, 'weeklyMinutes')).length,
    withWorkouts: list.some((r) => isStrength(r) && !isDemoRide(r)),
  };
}

/**
 * The goal card's strength-days line (2.1 H7, D38; UX §9.25.1): "Strength · 1 of 2 days", met "Strength · 2 of 2 days
 * · done" — once a strength workout exists and settings.goals.strengthDays is above 0 (js/train/strength-week.js, the
 * ride week), else null. `days` and `goal` feed its long-press, "How workouts count".
 * @param {object[]} rides every record
 * @param {object} settings
 * @param {number} [now]
 * @returns {{ days: number, goal: number, met: boolean, text: string }|null}
 */
export function strengthGoalLine(rides, settings, now = Date.now()) {
  const goal = settings?.goals?.strengthDays;
  if (!strengthGoalShown(rides, goal)) return null;
  const w = strengthDaysThisWeek(rides, { now, goal });
  const text = t(w.met ? 'prog.goal.strength.done' : 'prog.goal.strength.line', { days: fmtInt(w.days), n: fmtInt(w.goal) });
  return { days: w.days, goal: w.goal, met: w.met, text };
}

/**
 * "4 days" → { num: '4', unit: 'days' }; "1 day" → { num: '1', unit: 'day' } (streak values with a smaller unit).
 * @param {string} text t('unit.days', { n }) and friends
 * @param {number} n
 */
export function countParts(text, n) {
  const s = String(n);
  return text.startsWith(s) ? { num: s, unit: text.slice(s.length).trim() } : { num: s, unit: text };
}

const keyMs = (key) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(key ?? ''));
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime() : null;
};

/**
 * Record rows (UX §5.6 item 7) from metrics.records(): best 5 s … 60 min (W, W/kg, date), longest and farthest ride,
 * most work, highest training load, longest ride streak. Rows without data are left out (UX §6); `est` follows the
 * "est." rule (power-based rows of estimated-power rides); `isNew` = set in the last 7 days.
 * @param {object} rec metrics.records() result
 * @param {object[]} rides the rides it was computed from
 * @param {{ units?: 'metric'|'imperial', now?: number }} [opts]
 * @returns {{ key: string, label: string, value: string, sub: string, rideId: string|null, est: boolean,
 *   isNew: boolean, power: boolean }[]}
 */
export function recordRows(rec, rides, { units = 'metric', now = Date.now() } = {}) {
  const byId = new Map((Array.isArray(rides) ? rides : []).map((r) => [r.id, r]));
  const est = (id) => rideEstimates(byId.get(id)).power;
  const fresh = (ms) => isNum(ms) && ms <= now && now - ms < NEW_MS;
  const row = (key, value, at, extra = {}) => ({
    key, label: t(`prog.rec.${key}`), value, sub: dayLabel(at.date, now), rideId: at.rideId ?? null, est: false,
    isNew: fresh(at.date), power: false, ...extra,
  });
  const rows = [];
  for (const w of BEST_WINDOWS) {
    const p = rec?.power?.[w];
    if (!p || !isNum(p.watts)) continue;
    const wkg = isNum(p.wkg) ? `${fmtWkg(p.wkg)} ${t('unit.wkg')}` : null;
    rows.push(row(`power${w}`, `${fmtInt(p.watts)} ${t('unit.w')}`, p, {
      sub: [wkg, dayLabel(p.date, now)].filter(Boolean).join(' · '), est: est(p.rideId), power: true,
    }));
  }
  if (rec?.longestRide) rows.push(row('longestRide', fmtDuration(rec.longestRide.sec), rec.longestRide));
  if (rec?.farthestRide) {
    const d = distance(rec.farthestRide.m, units);
    rows.push(row('farthestRide', `${d.value} ${d.unit}`, rec.farthestRide,
      { est: rideEstimates(byId.get(rec.farthestRide.rideId)).distance }));
  }
  if (rec?.mostKj) {
    rows.push(row('mostKj', `${fmtInt(rec.mostKj.kj)} ${t('unit.kj')}`, rec.mostKj, { est: est(rec.mostKj.rideId), power: true }));
  }
  if (rec?.highestLoad) {
    const ride = byId.get(rec.highestLoad.rideId);
    const fromPower = isNum(ride?.summary?.tss);
    rows.push(row('highestLoad', fmtInt(rec.highestLoad.load), rec.highestLoad,
      { est: fromPower && est(rec.highestLoad.rideId), power: fromPower }));
  }
  if (rec?.longestStreak) {
    const end = keyMs(rec.longestStreak.endDate);
    rows.push(row('longestStreak', t('unit.days', { n: rec.longestStreak.days }), { date: end, rideId: null }));
  }
  // 4.17.0: the ride a person remembers comes first; watts lead only once the bike has measured some
  if (rows.some((r) => r.power && !r.est)) return rows;
  const lead = ['longestRide', 'farthestRide', 'longestStreak'];
  return [...rows.filter((r) => lead.includes(r.key)), ...rows.filter((r) => !lead.includes(r.key))];
}

/**
 * Totals table columns (UX §5.6 item 8): this month, this year, all time (non-demo records). 2.0 (PLAN §3.10): time and
 * calories of every kind, rides, the counted workouts and their reps. 4.17.0: the distance of every kind, as the time
 * beside it; no column for this week, which Today, Train and the list show.
 * @param {object[]} rides every saved record, any kind
 * @param {number} [now]
 * @returns {{ label: string, rides: number, seconds: number, distance: number, kcal: number, workouts: number,
 *   reps: number }[]}
 */
export function totalsColumns(rides, now = Date.now()) {
  const year = new Date(new Date(now).getFullYear(), 0, 1).getTime();
  const pick = (label, range) => {
    const r = rideTotals(rides, range);
    return { label, rides: r.rides, seconds: r.seconds, distance: r.distanceAll, kcal: r.kcal, workouts: r.workouts,
      reps: r.reps };
  };
  return [
    pick('prog.totals.month', { from: monthStart(now), to: monthStart(now, 1) }),
    pick('prog.totals.year', { from: year, to: new Date(new Date(now).getFullYear() + 1, 0, 1).getTime() }),
    pick('prog.totals.all', {}),
  ];
}

/**
 * Compact time for the totals table (kitchen-sink mock-up): "2:07", "26:20" (h:mm) below 100 h, "131 h" above.
 * @param {number|null} sec moving seconds
 * @returns {string}
 */
export function totalsTime(sec) {
  if (!isNum(sec) || sec < 0) return DASH;
  const min = Math.floor(sec / 60);
  const h = Math.floor(min / 60);
  return h >= 100 ? `${h} h` : `${h}:${String(min % 60).padStart(2, '0')}`;
}

/**
 * A column label split at its last space ("This month" → ['This', 'month']) so a narrow phone shows it on two
 * lines; a single word stays whole.
 * @param {string} text
 * @returns {string[]}
 */
export function twoLines(text) {
  const s = String(text ?? '').trim();
  const at = s.lastIndexOf(' ');
  return at > 0 ? [s.slice(0, at), s.slice(at + 1)] : [s];
}

/**
 * The FTP card line (UX §5.6 item 9): "Set by you · Thu 12 Nov · 2.24 W/kg", "Suggested by Momentum · …", or the
 * provisional explanation (D1); value = effective FTP.
 * @param {object} settings
 * @param {number} [now]
 * @returns {{ watts: number|null, provisional: boolean, line: string, wkg: number|null }}
 */
export function ftpCardModel(settings, now = Date.now()) {
  const prof = settings?.profile ?? {};
  const eff = effectiveFtp(prof);
  if (!eff) return { watts: null, provisional: false, line: t('prog.ftp.none'), wkg: null };
  const wkg = isNum(prof.weightKg) && prof.weightKg > 0 ? eff.watts / prof.weightKg : null;
  let source;
  if (eff.provisional) {
    source = t('prog.ftp.provisional');
  } else {
    const key = prof.ftpSource === 'suggested' ? 'prog.ftp.suggested' : 'prog.ftp.user';
    source = isNum(prof.ftpSetAt) ? t(key, { date: dayLabel(prof.ftpSetAt, now) }) : t(key, { date: '' }).replace(/\s*·\s*$/, '');
  }
  const line = [source, wkg === null ? null : `${fmtWkg(wkg)} ${t('unit.wkg')}`].filter(Boolean).join(' · ');
  return { watts: eff.watts, provisional: eff.provisional, line, wkg };
}

/** "Apply to earlier rides" (toast action, outlives the view): confirm, then recalculate every ride. */
async function applyToEarlierRides(ctx) {
  const ok = await ctx.ui.confirm({ title: t('ftp.applyEarlier'), body: t('set.recalcConfirm'), okText: t('ftp.applyEarlier') });
  if (ok) await recalculateAll(ctx);
}

// ---- the view -----------------------------------------------------------------------------------------------

const memory = { range: '12w', scope: 'all' };

/** 2.11.0: each ride's heart-rate point (hr-trend.js), read from its streams once per version of the ride. */
const hrPoints = new Map();
const hrPointKey = (r) => `${r.id}|${r.endedAt ?? ''}|${r.gripHrClean ?? ''}|${r.summary?.avgHr ?? ''}`;

/** The rides the heart-rate trend reads: those with a heart rate in its weeks. */
export function hrTrendRides(rides, now = Date.now()) {
  const from = now - (HR_TREND_RULES.weeks + 1) * 7 * DAY_MS;
  return rides.filter((r) => isRide(r) && !isDemoRide(r) && isNum(r.summary?.avgHr) && r.startedAt >= from);
}

/** 4.17.0: whether these rides can say a change (hrTrendModel: 2 rides with effort in each 4-week span), before their streams are read. */
export function hrChangeLikely(list, now = Date.now()) {
  const span = HR_TREND_RULES.windowDays * DAY_MS;
  const rides = list.filter((r) => r.summary.avgPower > 0 && r.startedAt <= now);
  const recent = rides.filter((r) => r.startedAt > now - span).length;
  const before = rides.filter((r) => r.startedAt > now - 2 * span).length - recent;
  return Math.min(recent, before) >= HR_TREND_RULES.minRides;
}

/** A ride's point: from memory, else from its streams. */
async function hrPointOf(ctx, r) {
  const key = hrPointKey(r);
  if (hrPoints.has(key)) return hrPoints.get(key);
  let streams = null;
  try { streams = await ctx.db.streams.get(r.id); } catch (err) { console.warn('[progress] hr streams', err); }
  const p = rideHrPoint(r, streams);
  hrPoints.set(key, p);
  return p;
}

class ProgressView {
  /**
   * @param {HTMLElement} root
   * @param {object} ctx
   * @param {{ cards?: readonly string[]|null, embedded?: boolean, section?: string|null, records?: object[]|null }} [opts]
   *   3.0: the cards to draw (null: every card), embedded = inside the Progress tab's page (no page of its own), section = a
   *   stats page; 4.17.0 records = what that page has read: drawn at once, and drawn anew by that page
   */
  constructor(root, ctx, { cards = null, embedded = false, section = null, records = null } = {}) {
    this.root = root;
    this.ctx = ctx;
    this.cardIds = Array.isArray(cards) ? cards : ALL_CARDS;
    this.embedded = embedded === true;
    this.section = section;
    this.alive = true;
    this.rides = [];
    this.loaded = false;
    this.charts = [];
    this.offs = [];
    this.closers = new Set();
    this.build();
    const ev = records ? null : ctx.events;
    if (ev?.on) {
      for (const type of ['ride-saved', 'ride-deleted', 'ride-updated']) this.offs.push(ev.on(type, () => this.load()));
      for (const type of ['settings', 'day']) this.offs.push(ev.on(type, () => { if (this.loaded) this.render(); }));   // 4.16.1: 'day'
    }
    this.offs.push(ctx.dom.longPress(this.page, { selector: '[data-metric]', onFire: (el) => this.explain(el) }));
    if (records) {
      this.rides = records;
      this.render();
    } else this.load();
  }

  get h() { return this.ctx.dom.h; }

  icon(name, cls) { return this.ctx.dom.icon(name, cls); }

  build() {
    const { h } = this;
    if (this.embedded) {   // 3.0: the top of the Progress tab's page — a column of cards in its slot
      this.body = h('div', { class: 'prog-embed' });
      this.page = this.body;
      this.ctx.dom.clear(this.root);
      this.root.append(this.body);
      return;
    }
    this.body = h('div', { class: 'page__body' });
    // 3.0: a stats page (#/stats) has a top bar (Back · its name), under the Progress tab
    const head = h('header', { class: 'topbar' },
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('common.back'),
        onClick: () => this.ctx.router?.back?.() }, this.icon('arrow-left')),
      h('h1', { class: 'topbar__title', tabindex: '-1' }, t(`stats.title.${this.section ?? 'all'}`)),
      barActions(this.ctx));
    this.page = h('div', { class: 'page stats-page' }, head, this.body);
    this.ctx.dom.clear(this.root);
    this.root.append(this.page);
  }

  async load() {
    let rides = [];
    try {
      rides = await this.ctx.db.rides.list();
    } catch (err) {
      console.warn('[progress]', err);
    }
    if (!this.alive) return;
    this.rides = Array.isArray(rides) ? rides.filter((r) => r && isNum(r.startedAt)) : [];
    this.loaded = true;
    this.render();
  }

  render() {
    const top = this.page.scrollTop;
    this.destroyCharts();
    this.ctx.dom.clear(this.body);
    const now = Date.now();
    const settings = this.ctx.settings ?? {};
    const rides = this.rides;
    const counts = trendCounts(rides);   // 2.0: the bike cards' gate counts rides only
    const n = counts.rides;
    // 3.0 (D46): each card by its id, drawn only when this page (or the Progress tab's top) wants it
    const builders = {
      ftpSuggest: () => this.ftpSuggestCard(rides, settings, now),
      goal: () => this.goalCard(rides, settings, now),
      challenge: () => challengeCard(this.ctx, rides, now),   // 1.4 monthly challenge (UX §7.29), 4.0.2 every activity
      workoutChallenge: () => workoutChallengeCard(this.ctx, rides, now),   // 2.7.0 monthly workouts (§7.50)
      streaks: () => this.streaksCard(rides, settings, now),
      badges: () => badgesCard(this.ctx, rides, settings, now),   // 1.4 badges (UX §5.6, §7.30): opens #/badges
      year: () => yearCard(this.ctx, rides, now),   // 1.4 year in review → #/year (UX §7.31)
      load: () => this.loadCard(rides, now),
      minutes: () => this.minutesCard(rides, settings, now, counts.weekly, counts.withWorkouts),
      hrTrend: () => this.hrTrendCard(rides, now),   // 2.11.0 heart rate (UX §7.52): only with rides that have one
      hrLine: () => this.hrLine(rides, now),   // 4.17.0: its sentence alone, on the Progress tab
      curve: () => this.curveCard(rides, now, n),
      records: () => this.recordsCard(rides, settings, now, n),
      totals: () => this.totalsCard(rides, settings, now),
      strength: () => this.strengthSlot(rides, now),   // 2.0: the strength cards (js/ui/strength-cards.js) in a slot
      outdoor: () => this.outdoorCard(rides, settings, now),   // 3.1 Outside records
      ftp: () => this.ftpCard(settings, now),
    };
    const cards = this.cardIds.map((id) => builders[id]?.() ?? null).filter(Boolean);
    if (!cards.length && !this.embedded) cards.push(this.placeholder(t('stats.empty')));
    this.body.append(...cards);
    this.page.scrollTop = top;
  }

  // ---- cards ------------------------------------------------------------------------------------------------

  /** 2.0 (H10): a fresh slot each render for js/ui/strength-cards.js; empty, it takes no room (css/app.css). */
  strengthSlot(rides, now) {
    this.offStrength?.();
    this.offStrength = null;
    const el = this.h('div', { class: 'strength-slot' });
    try {
      const off = mountStrengthCards(el, this.ctx, { records: rides, now });
      if (typeof off === 'function') this.offStrength = off;
    } catch (err) {
      console.error('[progress] strength cards', err);
    }
    return el;
  }

  cardHead(title, est = false, action = null) {
    const { h } = this;
    return h('header', { class: 'card__head' },
      h('h2', { class: 'card__title' }, title, est && h('span', { class: 'tag tag--est' }, t('common.est'))), action);
  }

  placeholder(text) {
    return this.h('div', { class: 'placeholder' }, this.h('p', { class: 'placeholder__caption' }, text));
  }

  chips(options, current, label, onPick) {
    const { h } = this;
    const buttons = options.map(([id, key]) => h('button', { class: 'chip', type: 'button',
      'aria-pressed': String(id === current), onClick: () => {
        buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(options[i][0] === id)));
        onPick(id);
      } }, t(key)));
    return h('div', { class: 'chips', role: 'group', 'aria-label': label }, buttons);
  }

  ftpSuggestCard(rides, settings, now) {
    const m = ftpSuggestionModel(rides, settings, now);
    if (!m) return null;
    const { h } = this;
    return h('section', { class: 'card card--accent ftp-suggest' },
      m.lines.map((line) => h('p', null, line)),
      h('div', { class: 'row--wrap' },
        h('button', { class: 'btn btn--primary btn--sm', type: 'button', onClick: () => this.useFtp(m.watts, 'suggested') },
          t('ftp.use', { ftp: m.watts })),
        h('button', { class: 'btn btn--text', type: 'button', onClick: () => this.dismissFtp(m.watts) }, t('common.notNow'))));
  }

  /**
   * 4.17.0 (UX §5.6): the week in one line, as Today's — the ring, the minutes of the goal, the strength days, the weeks in a
   * row with the goal reached — and the pencil for the goal. The days are the calendar's, right below. A long-press on the
   * ring, the strength days or the weeks explains them.
   */
  goalCard(rides, settings, now) {
    const { h } = this;
    const wp = weekProgress(rides, settings.goals?.weeklyMinutes, now);
    const sl = strengthGoalLine(rides, settings, now);   // 2.1 (D38): once a workout exists
    const ring = this.ctx.charts.ringSvg(42, 5);
    ring.update(Math.min(1, wp.minutes / wp.goal));
    const { weeks } = streak(rides, now, { weeklyMinutes: settings.goals?.weeklyMinutes });
    const inRow = t('unit.weeks', { n: weeks });
    return h('section', { class: 'card goal' },
      h('div', { class: ['ring', 'goal__ring', wp.met && 'ring--done'], role: 'img', tabindex: 0,
        'aria-label': t(wp.met ? 'week.done' : 'week.compact', { value: wp.minutes, goal: wp.goal }),
        dataset: { metric: 'weeklyGoal', value: String(wp.minutes), unit: t('unit.min') } },
      ring.el, h('div', { class: 'ring__center' })),
      h('div', { class: 'tr-week__nums' },
        h('span', { class: 'tr-week__big', 'aria-hidden': 'true' }, h('b', { class: 'u-num' }, fmtInt(wp.minutes)),
          h('span', null, t('tr.weekGoal', { goal: fmtInt(wp.goal) }))),
        h('span', { class: 'tr-week__stats' },
          sl && h('span', { class: ['tr-week__stat', sl.met && 'is-met'], role: 'img', tabindex: 0, 'aria-label': sl.text,
            dataset: { metric: 'counting', value: fmtInt(sl.days), unit: t('week.strength.unit', { n: fmtInt(sl.goal) }) } },
          this.icon('dumbbell'), h('span', { class: 'u-num' }, `${fmtInt(sl.days)}/${fmtInt(sl.goal)}`)),
          weeks > 0 && h('span', { class: 'tr-week__stat tr-week__streak', role: 'img', tabindex: 0,
            'aria-label': t('streak.weeks', { n: weeks }),
            dataset: { metric: 'streak', value: fmtInt(weeks), unit: countParts(inRow, weeks).unit } },
          this.icon('flame'), h('span', { class: 'u-num' }, t('unit.wk', { n: fmtInt(weeks) }))))),
      h('button', { class: 'icon-btn goal__edit', type: 'button', 'aria-label': t('prog.goal.edit'),
        dataset: { fk: 'goal-edit' }, onClick: () => this.openGoalEditor() }, this.icon('edit')));
  }

  streaksCard(rides, settings, now) {
    const { h } = this;
    const st = streak(rides, now, { weeklyMinutes: settings.goals?.weeklyMinutes });
    // 2.0: "Ride or work out today to start one" once a workout keeps the streak (insights.streak().withWorkouts)
    const zero = t(st.withWorkouts ? 'prog.streak.zeroBoth' : 'prog.streak.zero');
    const cell = (ic, n, unitKey, labelKey, best) => {
      const cp = countParts(t(unitKey, { n }), n);
      return h('section', { class: 'card streak', tabindex: 0, dataset: { metric: 'streak', value: cp.num, unit: cp.unit } },
        h('span', { class: 'streak__ic' }, this.icon(ic)),
        h('span', { class: 'streak__val' }, cp.num, h('span', null, cp.unit)),
        h('span', { class: 'streak__label' }, t(labelKey)),
        h('span', { class: 'streak__best' }, n > 0 ? t('prog.streak.best', { value: best }) : zero));
    };
    return h('div', { class: 'streaks' },
      cell('flame', st.days, 'unit.days', 'prog.streak.ride', st.bestDays),
      cell('ring', st.weeks, 'unit.weeks', 'prog.streak.goal', st.bestWeeks));
  }

  loadCard(rides, now) {
    const { h } = this;
    const rows = trainingLoad(rides, 90, now);
    const last = rows[rows.length - 1] ?? null;
    const left = baselineDaysLeft(rides, now);
    const code = left === 0 ? formLabel(last?.tsb) : null;
    const from = rows[0]?.date ?? '';
    const est = dailyLoad(rides).some((d) => d.estimated && d.date >= from);
    const value = (metric, text, labelKey, series, extra = null) => h('div', {
      tabindex: 0, dataset: { metric, value: text, unit: '' },
    }, h('div', { class: 'load__val' }, text), h('div', { class: 'load__label', dataset: { series } }, t(labelKey)), extra);
    let chart;
    if (left > 0) {
      chart = this.placeholder(t('prog.baseline', { n: left }));
    } else {
      const canvas = h('canvas', { class: 'chart__canvas' });
      chart = h('figure', { class: 'chart', dataset: { chart: 'fitness' } }, canvas);
      this.charts.push(this.ctx.charts.fitness(canvas, rows));
    }
    return h('section', { class: 'card load' }, this.cardHead(t('prog.load.title'), est),
      h('div', { class: 'load__k' },
        value('fitness', fmtInt(last?.ctl), 'prog.fitness', 'ctl'),
        value('fatigue', fmtInt(last?.atl), 'prog.fatigue', 'atl'),
        value('form', fmtSigned(last?.tsb), 'prog.form', 'form',
          code && h('span', { class: 'form-word' }, t(`prog.form.${code}`)))),
      chart,
      h('p', { class: 'load__note' },
        left === 0 && isNum(last?.ramp) && h('b', null, t('prog.ramp', { signed: { signed: last.ramp } })),
        left === 0 && ' ', t('prog.loadNote')),
      code && h('p', { class: 'load__note' }, t(`prog.advice.${code}`)));
  }

  /** Minutes per week: 2.0 opens with 3 records that count toward the weekly minutes, rides or workouts. */
  minutesCard(rides, settings, now, n, withWorkouts = false) {
    const { h } = this;
    const head = this.cardHead(t('prog.minutes.title'));
    if (n < MIN_RIDES) {
      return h('section', { class: 'card' }, head, this.placeholder(t(withWorkouts ? 'prog.emptyBoth' : 'prog.empty')));
    }
    const weeksFor = (range) => volumeWeeks(rides, now, range === '1y' ? 52 : 12);
    const canvas = h('canvas', { class: 'chart__canvas' });
    const fig = h('figure', { class: 'chart', dataset: { chart: 'volume' } }, canvas);   // before the chart: it
    const chart = this.ctx.charts.volume(canvas, weeksFor(memory.range),                // finds its .chart box
      { goal: settings.goals?.weeklyMinutes });
    this.charts.push(chart);
    const chips = this.chips([['12w', 'prog.range.12w'], ['1y', 'prog.range.1y']], memory.range,
      t('prog.minutes.title'), (id) => {
        memory.range = id;
        chart.update(weeksFor(id));
      });
    return h('section', { class: 'card' }, head, h('div', { class: 'stack' }, chips, fig));
  }

  /**
   * 2.11.0 (UX §7.52): Heart rate — the last 4 weeks' average, a bar per week for 8 weeks, and the effort per heartbeat
   * against the 4 weeks before. No card without a ride with a heart rate in those weeks. The streams load once per ride.
   */
  hrTrendCard(rides, now) {
    const { h } = this;
    const list = hrTrendRides(rides, now);
    if (!list.length) return null;
    const est = list.some((r) => rideEstimates(r).power);
    const body = h('div', { class: 'hrtrend__body', 'aria-busy': 'true' });
    const section = h('section', { class: 'card hrtrend', dataset: { card: 'hr' } }, this.cardHead(t('prog.hr.title'), est),
      body);
    const fill = (points) => {
      if (!this.alive) return;
      body.removeAttribute('aria-busy');
      body.replaceChildren(...this.hrTrendBody(hrTrendModel(points.filter(Boolean), now), now));
    };
    const known = list.map((r) => hrPoints.get(hrPointKey(r)));
    if (known.every((p) => p !== undefined)) fill(known);
    else {
      Promise.all(list.map((r) => hrPointOf(this.ctx, r))).then(fill, (err) => console.warn('[progress] heart rate', err));
    }
    return section;
  }

  /**
   * 4.17.0 (UX §5.6): "5 % fewer heartbeats for the same effort", a line of the Progress tab that opens Heart; none when that
   * is 0 %. The streams of eight weeks of rides say it, so its place is kept while they are read, one ride after the other.
   */
  hrLine(rides, now) {
    const { h } = this;
    const list = hrTrendRides(rides, now);
    if (!hrChangeLikely(list, now)) return null;
    const text = h('span', { class: 'hrline__text' });
    const el = h('button', { class: 'card hrline', type: 'button', disabled: true, dataset: { fk: 'hr-line' },
      onClick: () => this.ctx.router.go('#/stats?only=heart') },
    this.icon('heart', 'hrline__ic'), text, this.icon('chevron-right', 'hrline__go'));
    const fill = (points) => {
      const n = hrTrendModel(points.filter(Boolean), now).change?.beats;
      if (!n) return false;
      text.textContent = t(n > 0 ? 'prog.hr.line.fewer' : 'prog.hr.line.more', { n: Math.abs(n) });
      el.disabled = false;
      return true;
    };
    const known = list.map((r) => hrPoints.get(hrPointKey(r)));
    if (known.every((p) => p !== undefined)) return fill(known) ? el : null;
    (async () => {
      const points = [];
      for (const r of list) {
        points.push(await hrPointOf(this.ctx, r));
        if (!this.alive) return;
      }
      if (!fill(points)) el.remove();
    })().catch((err) => console.warn('[progress] heart rate', err));
    return el;
  }

  /** The Heart rate card's inside: "118 bpm · average, last 4 weeks", the weekly bars, the effort per heartbeat. */
  hrTrendBody(m, now) {
    const { h } = this;
    const vals = m.weeks.map((w) => (isNum(w.avgHr) ? Math.round(w.avgHr) : null));
    const shown = vals.filter(isNum);
    const lo = shown.length ? Math.min(...shown) - 10 : 0;
    const hi = shown.length ? Math.max(...shown) : 1;
    const bars = m.weeks.map((w, i) => {
      const v = vals[i];
      const pct = v === null ? 0 : Math.max(8, Math.round(((v - lo) / Math.max(1, hi - lo)) * 100));
      return h('span', { class: ['hrtrend__bar', v === null && 'is-empty', i === vals.length - 1 && 'is-now'],
        style: { '--h': pct }, title: v === null ? '' : t('prog.hr.week', { day: dayLabel(w.start, now), bpm: v }) },
      v !== null && h('b', { class: 'hrtrend__n u-num' }, String(v)));
    });
    const aria = m.weeks.map((w, i) => (vals[i] === null ? null : t('prog.hr.week', { day: dayLabel(w.start, now),
      bpm: vals[i] }))).filter(Boolean).join('. ');
    const c = m.change;
    const change = c ? [h('p', { class: ['hrtrend__change', `is-${c.dir}`] },
      t('prog.hr.effort', { signed: { signed: c.pct } })), h('p', { class: 'hrtrend__note' }, t(`prog.hr.${c.dir}`))]
      : [h('p', { class: 'hrtrend__note' }, t('prog.hr.notYet'))];
    return [
      h('div', { class: 'hrtrend__top' }, h('b', { class: 'hrtrend__val u-num' }, m.avgHr === null ? DASH : String(m.avgHr)),
        h('span', { class: 'hrtrend__unit' }, t('unit.bpm')), h('span', { class: 'hrtrend__label' }, t('prog.hr.avg'))),
      h('div', { class: 'hrtrend__bars', role: 'img', 'aria-label': aria || t('prog.hr.avg') }, bars),
      h('div', { class: 'hrtrend__ends', 'aria-hidden': 'true' }, h('span', null, dayLabel(m.weeks[0].start, now)),
        h('span', null, t('prog.hr.thisWeek'))),
      ...change,
      h('p', { class: 'hrtrend__note' }, t('prog.hr.how')),
    ];
  }

  curveCard(rides, now, n) {
    const { h } = this;
    const est = n >= MIN_RIDES && rides.some((r) => !isDemoRide(r) && rideEstimates(r).power
      && Array.isArray(r.summary?.curve) && r.summary.curve.length > 0);
    const head = this.cardHead(t('prog.curve.title'), est);
    if (n < MIN_RIDES) return h('section', { class: 'card' }, head, this.placeholder(t('prog.empty')));
    const from = addDays(now, -89);
    const canvas = h('canvas', { class: 'chart__canvas' });
    const fig = h('figure', { class: 'chart', dataset: { chart: 'curve' } }, canvas);
    this.charts.push(this.ctx.charts.powerCurve(canvas, {
      main: bestCurve(rides), ref: bestCurve(rides.filter((r) => r.startedAt >= from)),
    }, { mode: 'progress', onOpen: (p) => this.openRide(p.rideId) }));
    return h('section', { class: 'card' }, head, fig);
  }

  recordsCard(rides, settings, now, n) {
    const { h } = this;
    const head = this.cardHead(t('prog.rec.title'));
    if (n < MIN_RIDES) return h('section', { class: 'card records' }, head, this.placeholder(t('prog.empty')));
    const list = h('div');
    const fill = () => {
      const rec = records(rides, { scope: RECORD_SCOPES[memory.scope] ?? 'all', now });
      const rows = recordRows(rec, rides, { units: settings.units, now });
      const anyPower = rides.some((r) => !isDemoRide(r) && isNum(r.summary?.avgPower));
      this.ctx.dom.clear(list);
      const nodes = [!anyPower && h('p', { class: 'dq' }, this.icon('info'), t('prog.noPower')),
        ...rows.map((r) => this.recordRow(r))].filter(Boolean);
      list.append(...nodes);
    };
    fill();
    const chips = this.chips([['all', 'prog.rec.all'], ['year', 'prog.rec.year'], ['90', 'prog.rec.90']], memory.scope,
      t('prog.rec.title'), (id) => {
        memory.scope = id;
        fill();
      });
    return h('section', { class: 'card records' }, head, h('div', { class: 'stack' }, chips, list));
  }

  /** 3.1 (D47): Outside records — per sport the longest, the best pace (a speed on a bike), the fastest split and 5 km. */
  outdoorCard(rides, settings, now) {
    const units = settings.units === 'imperial' ? 'imperial' : 'metric';
    const recs = outdoorRecords(rides, { units });
    const sports = Object.keys(recs);
    if (!sports.length) return null;
    const { h } = this;
    const per = units === 'imperial' ? 1609.344 : 1000;
    const row = (label, value, x) => this.recordRow({ label, sub: dayLabel(x.at, now), value, rideId: x.id });
    return h('section', { class: 'card records od-records' }, this.cardHead(t('stats.title.outdoor')),
      sports.map((sp) => {
        const e = recs[sp];
        const rows = [
          e.longest && row(t('ow.rec.longest'), `${distance(e.longest.m, units).value} ${distance(0, units).unit}`, e.longest),
          e.longestTime && row(t('ow.rec.longestTime'), fmtDuration(e.longestTime.sec), e.longestTime),
          e.bestPace && row(t('ow.rec.bestPace'), `${paceText((e.bestPace.sec * per) / 1000)} ${paceUnit(units)}`, e.bestPace),
          e.bestSpeed && row(t('ow.rec.bestSpeed'), `${speed(e.bestSpeed.kmh, units).value} ${speed(0, units).unit}`,
            e.bestSpeed),
          e.fastestSplit && row(t(units === 'imperial' ? 'ow.rec.fastestMi' : 'ow.rec.fastestKm'),
            fmtDuration(e.fastestSplit.sec), e.fastestSplit),
          e.fastest5k && row(t('ow.rec.fastest5k'), fmtDuration(e.fastest5k.sec), e.fastest5k),
        ].filter(Boolean);
        return h('div', { class: 'stack od-records__sport', dataset: { sport: sp } },
          h('h3', { class: 'overline' }, `${t(`out.kind.${sp}`)} · ${t('ow.rec.count', { n: e.count })}`), rows);
      }));
  }

  recordRow(r) {
    const { h } = this;
    const name = h('span', { class: 'record-row__name' }, r.label, h('span', { class: 'record-row__sub' }, r.sub));
    const val = h('span', { class: 'record-row__val' }, r.value,
      r.est && h('span', { class: 'tag tag--est' }, t('common.est')),
      r.isNew && h('span', { class: 'badge badge--new' }, t('prog.rec.new')));
    if (!r.rideId) return h('div', { class: 'record-row' }, name, val);
    return h('button', { class: 'record-row', type: 'button', onClick: () => this.openRide(r.rideId) }, name, val);
  }

  totalsCard(rides, settings, now) {
    const { h } = this;
    const units = settings.units;
    const cols = totalsColumns(rides, now);
    const unitOf = shortDistance(0, units).unit;
    const label = (key, unit = '') => h('td', null, t(key), unit && ' ', unit && h('span', { class: 'u-faint' }, unit));
    // 2.0 (PLAN §4.8): Workouts and Reps once the history holds a workout, and what Time and Calories include
    const strength = trendCounts(rides).withWorkouts;
    const rows = [
      rides.some((r) => isRide(r) && !isDemoRide(r)) && [label('prog.totals.rides'), (c) => fmtInt(c.rides)],
      strength && [label('prog.totals.workouts'), (c) => fmtInt(c.workouts)],
      [label('prog.totals.time'), (c) => totalsTime(c.seconds)],
      [label('prog.totals.distance', unitOf), (c) => shortDistance(c.distance, units).value],
      strength && [label('prog.totals.reps'), (c) => fmtInt(c.reps)],
      [label('prog.totals.kcal', t('unit.kcal')), (c) => fmtInt(c.kcal)],
    ].filter(Boolean);
    const head = (text) => twoLines(text).flatMap((part, i) => (i ? [h('br'), part] : [part]));
    return h('section', { class: 'card' }, this.cardHead(t('prog.totals')),
      h('div', { class: 'totals' }, h('table', { class: 'table table--totals' },
        h('thead', null, h('tr', null, h('th', { scope: 'col' }, t('prog.totals')),
          cols.map((c) => h('th', { scope: 'col', 'aria-label': t(c.label) }, head(t(c.label)))))),
        h('tbody', null, rows.map(([first, fn]) => h('tr', null, first, cols.map((c) => h('td', null, fn(c)))))))),
      strength && h('p', { class: 'dq totals__note' }, this.icon('info'), h('span', null, t('prog.totals.note'))));
  }

  ftpCard(settings, now) {
    const { h } = this;
    const m = ftpCardModel(settings, now);
    const value = m.watts === null ? DASH : `${m.watts} ${t('unit.w')}`;
    return h('section', { class: 'card ftp' },
      h('div', { tabindex: 0, dataset: { metric: 'ftp', value: m.watts === null ? '' : String(m.watts), unit: t('unit.w') } },
        h('span', { class: 'overline' }, t('prog.ftp.title')),
        h('b', null, value, m.provisional && ' ', m.provisional && h('span', { class: 'tag' }, t('ftp.provisional'))),
        h('span', null, m.line)),
      h('button', { class: 'btn btn--text card__action', type: 'button', onClick: () => this.openFtpSheet() },
        t('common.change')));
  }

  // ---- actions ----------------------------------------------------------------------------------------------

  openRide(id) {
    if (id) this.ctx.router.go(`#/ride/${encodeURIComponent(id)}`);
  }

  async useFtp(watts, source) {
    const ctx = this.ctx;
    try {
      await ctx.saveSettings({ profile: { ftp: watts, ftpSource: source, ftpSetAt: Date.now() } });
    } catch (err) {
      this.fail(err);
      return;
    }
    ctx.ui.toast(t('ftp.applied'), { action: { label: t('ftp.applyEarlier'), onClick: () => applyToEarlierRides(ctx) } });
  }

  async dismissFtp(watts) {
    try {
      await this.ctx.saveSettings({ data: { ftpDismissedW: watts } });
    } catch (err) {
      this.fail(err);
    }
  }

  explain(el) {
    const { metric, value = '', unit = '' } = el.dataset;
    const provisional = metric === 'ftp' && effectiveFtp(this.ctx.settings?.profile)?.provisional === true;
    const close = this.ctx.ui.explain?.(metric, {
      getValue: () => (value && value !== DASH ? { value, unit } : null),
      estimated: false,
      context: { kind: 'progress', provisional },
    });
    if (typeof close === 'function') this.closers.add(close);
  }

  /** Weekly goal stepper sheet (30–1200 min, step 10); the new goal is saved when the sheet closes. */
  openGoalEditor() {
    const { h } = this;
    const ctx = this.ctx;
    const range = LIMITS.weeklyMinutes;
    const start = clampStep(ctx.settings?.goals?.weeklyMinutes ?? 150, range);
    const unit = t('unit.min');
    let value = start;
    const num = h('span', null, String(value));
    const valueBtn = h('button', { class: 'num-stepper__value', type: 'button' }, num,
      h('span', { class: 'num-stepper__unit' }, unit));
    const minus = h('button', { class: 'num-stepper__btn', type: 'button', 'aria-label': `${fmtSigned(-range.step)} ${unit}` },
      this.icon('minus'));
    const plus = h('button', { class: 'num-stepper__btn', type: 'button', 'aria-label': `${fmtSigned(range.step)} ${unit}` },
      this.icon('plus'));
    const show = () => {
      num.textContent = String(value);
      valueBtn.setAttribute('aria-label', `${value} ${unit}`);
      minus.setAttribute('aria-disabled', String(value <= range.min));
      plus.setAttribute('aria-disabled', String(value >= range.max));
    };
    const set = (v) => {
      const next = clampStep(v, range);
      const changed = next !== value;
      value = next;
      show();
      return changed;
    };
    const edit = () => {
      const input = h('input', { class: 'input', type: 'text', inputmode: 'numeric', enterkeyhint: 'done',
        'aria-label': t('set.goals.weekly'), value: String(value) });
      let done = false;
      const finish = (apply) => {
        if (done) return;
        done = true;
        const v = Number(String(input.value).trim());
        input.replaceWith(valueBtn);
        if (apply && input.value.trim() !== '' && isNum(v)) set(v);
        valueBtn.focus({ preventScroll: true });
      };
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); finish(true); }
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); }
      });
      input.addEventListener('blur', () => finish(true));
      valueBtn.replaceWith(input);
      input.focus();
      input.select();
    };
    valueBtn.addEventListener('click', edit);
    const offs = [
      pressRepeat(minus, () => set(value - range.step) && value > range.min),
      pressRepeat(plus, () => set(value + range.step) && value < range.max),
    ];
    show();
    const doneBtn = h('button', { class: 'btn btn--primary btn--xl', type: 'button' }, t('common.done'));
    const close = this.sheet(h('div', null, h('p', { class: 'sheet__lead' }, t('set.goals.weekly.help')),
      h('div', { class: 'num-stepper', role: 'group', 'aria-label': t('set.goals.weekly') }, minus, valueBtn, plus)), {
      title: t('set.goals.weekly'),
      actions: doneBtn,
      onClose: () => {
        offs.forEach((off) => off());
        if (value !== start) {
          Promise.resolve(ctx.saveSettings({ goals: { weeklyMinutes: value } })).catch((err) => this.fail(err));
        }
      },
    });
    doneBtn.addEventListener('click', () => close());
  }

  /** FTP sheet (UX §5.7 row FTP): "I know my FTP" + watts, or "Not sure — work it out for me"; the latest eFTP. */
  openFtpSheet() {
    const { h } = this;
    const ctx = this.ctx;
    const prof = ctx.settings?.profile ?? {};
    const eff = effectiveFtp(prof);
    const lim = LIMITS.ftp;
    let mode = isNum(prof.ftp) ? 'know' : 'auto';
    const errId = `ftp-err-${Date.now().toString(36)}`;
    const input = h('input', { class: 'input', type: 'text', inputmode: 'numeric', enterkeyhint: 'done', autocomplete: 'off',
      value: isNum(prof.ftp) ? String(prof.ftp) : '', placeholder: eff ? String(eff.watts) : '',
      'aria-label': `${t('set.you.ftp')} (${t('unit.w')})`, 'aria-describedby': errId });
    const errText = h('span');
    const err = h('p', { class: 'field__error', id: errId, hidden: true }, this.icon('warning'), errText);
    const field = h('div', { class: 'field' }, h('div', { class: 'row' }, input, h('span', { class: 'u-muted' }, t('unit.w'))), err);
    const choice = (id, title, sub, extra = null) => h('div', { class: 'choice', role: 'radio', dataset: { choice: id } },
      h('span', { class: 'choice__radio' }), h('span', { class: 'choice__title' }, title),
      sub && h('span', { class: 'choice__sub' }, sub), extra);
    const choices = [choice('know', t('set.you.ftp.know'), null, field), choice('auto', t('set.you.ftp.auto'), t('set.ftp.autoSub'))];
    const select = (id, focus = false) => {
      mode = id;
      for (const c of choices) {
        const on = c.dataset.choice === id;
        c.setAttribute('aria-checked', String(on));
        c.tabIndex = on ? 0 : -1;
        if (on && focus) c.focus();
      }
      err.hidden = true;
      if (id === 'know' && focus) input.focus();
    };
    const group = h('div', { class: 'stack', role: 'radiogroup', 'aria-label': t('set.you.ftp') }, choices);
    group.addEventListener('click', (e) => {
      const c = e.target.closest('.choice');
      if (c && c.dataset.choice !== mode) select(c.dataset.choice, c.dataset.choice === 'know' && e.target === c);
    });
    group.addEventListener('keydown', (e) => {
      if (e.target === input) return;
      const i = choices.findIndex((c) => c.dataset.choice === mode);
      if (['ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft'].includes(e.key)) {
        e.preventDefault();
        const step = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1;
        select(choices[(i + step + choices.length) % choices.length].dataset.choice, true);
      } else if ((e.key === ' ' || e.key === 'Enter') && e.target.classList.contains('choice')) {
        e.preventDefault();
        select(e.target.dataset.choice, true);
      }
    });
    select(mode);
    const est = eftp(this.rides, { now: Date.now() });
    const suggestion = est && est.watts !== prof.ftp && h('div', { class: 'card card--accent ftp-suggest' },
      h('p', null, t('ftp.suggest.progress', { best: Math.round(est.best20), date: dayLabel(est.date), ftp: est.watts,
        current: eff?.watts ?? DASH })),
      h('div', { class: 'row--wrap' }, h('button', { class: 'btn btn--sm', type: 'button', onClick: () => {
        close();
        this.useFtp(est.watts, 'suggested');
      } }, t('ftp.use', { ftp: est.watts }))));
    const save = h('button', { class: 'btn btn--primary btn--xl', type: 'button' }, t('common.save'));
    const close = this.sheet(h('div', { class: 'stack' }, h('p', { class: 'sheet__lead' }, t('set.you.ftp.help')), group, suggestion),
      { title: t('set.you.ftp'), actions: save });
    const commit = () => {
      if (mode === 'auto') {
        close();
        if (isNum(prof.ftp)) this.saveFtp({ ftp: null, ftpSource: null, ftpSetAt: Date.now() });
        return;
      }
      const v = Math.round(Number(String(input.value).trim()));
      if (!isNum(v) || v < lim.min || v > lim.max) {
        errText.textContent = isNum(v) && v > lim.max ? t('valid.high') : t('valid.low');
        err.hidden = false;
        input.setAttribute('aria-invalid', 'true');
        input.focus();
        return;
      }
      close();
      if (v !== prof.ftp) this.saveFtp({ ftp: v, ftpSource: 'user', ftpSetAt: Date.now() });
    };
    save.addEventListener('click', commit);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        commit();
      }
    });
    input.addEventListener('input', () => {
      err.hidden = true;
      input.removeAttribute('aria-invalid');
    });
  }

  async saveFtp(profile) {
    const ctx = this.ctx;
    try {
      await ctx.saveSettings({ profile });
    } catch (err) {
      this.fail(err);
      return;
    }
    ctx.ui.toast(t('ftp.applied'), { action: { label: t('ftp.applyEarlier'), onClick: () => applyToEarlierRides(ctx) } });
  }

  // ---- plumbing ---------------------------------------------------------------------------------------------

  sheet(content, opts) {
    let close = () => {};
    const onClose = opts.onClose;
    close = this.ctx.ui.sheet(content, {
      ...opts,
      onClose: (reason) => {
        this.closers.delete(close);
        onClose?.(reason);
      },
    });
    this.closers.add(close);
    return close;
  }

  destroyCharts() {
    for (const c of this.charts.splice(0)) {
      try { c.destroy(); } catch { /* already gone */ }
    }
  }

  fail(err) {
    if (err) console.warn('[progress]', err);
    this.ctx.ui.toast(t('err.generic'), { kind: 'error' });
  }

  destroy() {
    if (!this.alive) return;
    this.alive = false;
    this.destroyCharts();
    try { this.offStrength?.(); } catch { /* already gone */ }
    for (const off of this.offs.splice(0)) {
      try { off?.(); } catch { /* already gone */ }
    }
    for (const close of [...this.closers]) {
      try { close('close'); } catch { /* already closed */ }
    }
    this.closers.clear();
    this.page.remove();
  }
}

let active = null;

/**
 * 3.0 (D46): draw some of these cards inside another page — the Progress tab's top (SUMMARY_CARDS).
 * @param {HTMLElement} el the slot
 * @param {object} ctx app context
 * @param {{ cards?: readonly string[], records?: object[]|null }} [opts] 4.17.0 records: the page's own list, so the cards
 *   have their height at once (the page mounts them anew when it changes)
 * @returns {() => void} cleanup
 */
export function mountProgressCards(el, ctx, { cards = SUMMARY_CARDS, records = null } = {}) {
  const view = new ProgressView(el, ctx, { cards, embedded: true, records });
  return () => view.destroy();
}

export default {
  id: 'progress',
  /**
   * The stats pages (3.0, #/stats?only=<section>; no section: every card).
   * @param {HTMLElement} root view outlet
   * @param {object} ctx app context
   * @param {{ query?: Record<string, string> }} [params]
   */
  mount(root, ctx, params = {}) {
    active?.destroy();
    const section = statSection(params?.query);
    active = new ProgressView(root, ctx, { cards: section ? STAT_SECTIONS[section] : ALL_CARDS, section });
  },
  unmount() {
    active?.destroy();
    active = null;
  },
};
